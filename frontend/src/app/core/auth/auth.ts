import { Injectable, InjectionToken, computed, inject, signal } from '@angular/core';
import { CognitoUser, type CognitoUserSession } from 'amazon-cognito-identity-js';
import { environment } from '../../../environments/environment';
import { LAST_LIST_KEY } from '../../features/lists/list-target';
import { USER_POOL } from './cognito-config';
import { flowStorage } from './flow-storage';
import { buildLogoutUrl, handleOAuthCallback, redirectToLogin as cognitoRedirectToLogin } from './cognito-oauth';

export interface AuthUser {
  userId: string;
  email: string;
  displayName: string;
}

const ID_TOKEN_KEY = 'idToken';
const ACCESS_TOKEN_KEY = 'accessToken';
const RETURN_URL_KEY = 'auth_return_url';
const SIGNED_OUT_KEY = 'nabbit.signedOut';

/**
 * Hands an address to the browser: a full-page navigation on the web; the app provides a function that opens the
 * phone's browser instead. Injectable so tests can observe the Hosted UI redirects.
 */
export const BROWSER_NAVIGATE = new InjectionToken<(url: string) => unknown>('BROWSER_NAVIGATE', {
  providedIn: 'root',
  factory: () => (url: string) => window.location.assign(url),
});

const MOCK_USER: AuthUser = { userId: 'local-dev-user-id', email: 'dev@example.com', displayName: 'Local Dev User' };

const b64url = (o: object): string => btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/**
 * Unsigned JWT-shaped token for the disableAuth (local dev / e2e) mode. The local backend only decodes the
 * `sub` claim (it never verifies the signature), so a bare string would be rejected with 401.
 */
export function mockDevToken(sub: string = MOCK_USER.userId): string {
  return `${b64url({ alg: 'none', typ: 'JWT' })}.${b64url({ sub })}.dev`;
}

@Injectable({ providedIn: 'root' })
export class Auth {
  private readonly userPool = inject(USER_POOL);
  private readonly navigate = inject(BROWSER_NAVIGATE);

  private readonly _user = signal<AuthUser | null>(null);
  private readonly _isLoading = signal(true);
  private readonly _error = signal<string | null>(null);

  readonly user = this._user.asReadonly();
  readonly isAuthenticated = computed(() => this._user() !== null);
  readonly isLoading = this._isLoading.asReadonly();
  readonly error = this._error.asReadonly();

  private readonly _ready: Promise<void>;
  private _refreshInFlight: Promise<string | null> | null = null;

  constructor() {
    this._ready = this.bootstrap();
  }

  /** Resolves after the first bootstrap() settles (success or failure). */
  whenReady(): Promise<void> {
    return this._ready;
  }

  private async bootstrap(): Promise<void> {
    try {
      if (environment.disableAuth) {
        const token = mockDevToken();
        localStorage.setItem(ID_TOKEN_KEY, token);
        localStorage.setItem(ACCESS_TOKEN_KEY, token);
        this._user.set(MOCK_USER);
        return;
      }

      const cognitoUser = this.userPool.getCurrentUser();
      if (!cognitoUser) {
        this._user.set(null);
        return;
      }

      const session = await getSessionAsync(cognitoUser);
      if (!session.isValid()) {
        this.clearTokens();
        this._user.set(null);
        return;
      }

      this.persistSession(session);
      this._user.set(extractUser(session, cognitoUser));
    } catch (err: unknown) {
      this.clearTokens();
      this._user.set(null);
      this._error.set(errorMessage(err));
    } finally {
      this._isLoading.set(false);
    }
  }

  async completeOAuthCallback(code: string, state: string): Promise<void> {
    try {
      const result = await handleOAuthCallback(code, state);
      const username = readUsernameFromPayload(result.session);
      const cognitoUser = new CognitoUser({ Username: username, Pool: this.userPool });
      cognitoUser.setSignInUserSession(result.session);
      this.persistSession(result.session);
      this._user.set(extractUser(result.session, cognitoUser));
      this._error.set(null);
    } catch (err: unknown) {
      this.clearTokens();
      this._user.set(null);
      this._error.set(errorMessage(err));
      throw err;
    } finally {
      this._isLoading.set(false);
    }
  }

  /** Clears the Cognito session and all stored tokens. Idempotent; does not navigate. */
  signOut(): void {
    const cognitoUser = this.userPool.getCurrentUser();
    if (cognitoUser) cognitoUser.signOut();
    this.clearTokens();
    flowStorage().removeItem(RETURN_URL_KEY);
    // App only: the cached list choice is Nabbit data too, so it goes with the tokens (NFR10.2).
    if (environment.nativeApp) localStorage.removeItem(LAST_LIST_KEY);
    this._user.set(null);
  }

  /**
   * Explicit user sign-out: clears local state, then ends the Hosted UI session (otherwise its cookie would sign
   * the user straight back in). Returns true when the browser is being redirected to the Hosted UI logout, which
   * lands back on `{origin}/`; false in disableAuth mode (no redirect; the caller routes to /signin itself).
   */
  logout(): boolean {
    this.signOut();
    try {
      flowStorage().setItem(SIGNED_OUT_KEY, '1');
    } catch {
      /* storage unavailable: worst case the sign-in page auto-redirects */
    }
    if (environment.disableAuth) return false;
    // Local state is already cleared above, so a failed hand-off to the browser still leaves the user signed out.
    try {
      void Promise.resolve(this.navigate(buildLogoutUrl())).catch(() => undefined);
    } catch {
      /* the browser could not be opened; the user is signed out locally */
    }
    return true;
  }

  /** True once if the user just signed out explicitly (consumed on read), so /signin waits for a tap. */
  takeSignedOutFlag(): boolean {
    try {
      const v = flowStorage().getItem(SIGNED_OUT_KEY) === '1';
      flowStorage().removeItem(SIGNED_OUT_KEY);
      return v;
    } catch {
      return false;
    }
  }

  /** Remembers where the user was heading so the OAuth callback can send them back (e.g. a share-target URL). */
  rememberReturnUrl(url: string): void {
    flowStorage().setItem(RETURN_URL_KEY, url);
  }

  /** The remembered return URL, consumed on read; falls back to /recipes. */
  takeReturnUrl(): string {
    const url = flowStorage().getItem(RETURN_URL_KEY);
    flowStorage().removeItem(RETURN_URL_KEY);
    return url && url.startsWith('/') && !url.startsWith('//') && !url.startsWith('/callback') ? url : '/recipes';
  }

  redirectToLogin(): Promise<void> {
    if (environment.disableAuth) {
      // Dev / e2e: no Hosted UI; just restore the mock session.
      const token = mockDevToken();
      localStorage.setItem(ID_TOKEN_KEY, token);
      localStorage.setItem(ACCESS_TOKEN_KEY, token);
      this._user.set(MOCK_USER);
      return Promise.resolve();
    }
    return cognitoRedirectToLogin(this.navigate);
  }

  getIdToken(): string | null {
    return localStorage.getItem(ID_TOKEN_KEY);
  }

  getAccessToken(): string | null {
    return localStorage.getItem(ACCESS_TOKEN_KEY);
  }

  /** Single-flight session refresh; returns the fresh ID token or null if there is no valid session. */
  refreshIdToken(): Promise<string | null> {
    this._refreshInFlight ??= this.doRefresh().finally(() => {
      this._refreshInFlight = null;
    });
    return this._refreshInFlight;
  }

  private async doRefresh(): Promise<string | null> {
    if (environment.disableAuth) return localStorage.getItem(ID_TOKEN_KEY);
    const cognitoUser = this.userPool.getCurrentUser();
    if (!cognitoUser) return null;
    try {
      const session = await getSessionAsync(cognitoUser);
      if (!session.isValid()) return null;
      this.persistSession(session);
      return session.getIdToken().getJwtToken();
    } catch {
      return null;
    }
  }

  private persistSession(session: CognitoUserSession): void {
    localStorage.setItem(ID_TOKEN_KEY, session.getIdToken().getJwtToken());
    localStorage.setItem(ACCESS_TOKEN_KEY, session.getAccessToken().getJwtToken());
  }

  private clearTokens(): void {
    localStorage.removeItem(ID_TOKEN_KEY);
    localStorage.removeItem(ACCESS_TOKEN_KEY);
  }
}

function getSessionAsync(user: CognitoUser): Promise<CognitoUserSession> {
  return new Promise((resolve, reject) => {
    user.getSession((err: Error | null, session: CognitoUserSession | null) => {
      if (err) reject(err);
      else if (session) resolve(session);
      else reject(new Error('No session found'));
    });
  });
}

function extractUser(session: CognitoUserSession, cognitoUser: CognitoUser): AuthUser {
  const payload = session.getIdToken().payload as Record<string, unknown>;
  return {
    userId: asString(payload['sub'], ''),
    email: asString(payload['email'], cognitoUser.getUsername()),
    displayName: asString(payload['name'] ?? payload['cognito:username'], cognitoUser.getUsername()),
  };
}

function readUsernameFromPayload(session: CognitoUserSession): string {
  const payload = session.getIdToken().payload as Record<string, unknown>;
  return (
    asString(payload['cognito:username'], '') ||
    asString(payload['email'], '') ||
    asString(payload['sub'], '') ||
    'unknown'
  );
}

function asString(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value : fallback;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : 'Unknown error';
}
