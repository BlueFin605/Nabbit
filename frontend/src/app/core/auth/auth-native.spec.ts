import { webcrypto } from 'node:crypto';
import { TextEncoder } from 'node:util';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../../environments/environment';
import { LAST_LIST_KEY } from '../../features/lists/list-target';
import { Auth, BROWSER_NAVIGATE } from './auth';
import { USER_POOL } from './cognito-config';
import { buildLogoutUrl, handleOAuthCallback } from './cognito-oauth';

const NATIVE = {
  scheme: 'com.bluefin605.nabbit',
  siteOrigin: 'https://nabbit.example.com',
  updateFolder: '/android/bundles/',
  logoutUri: 'com.bluefin605.nabbit://signout',
};

const originalCognito = { ...environment.cognito };
const originalDisableAuth = environment.disableAuth;

function setup(navigate: jest.Mock = jest.fn()) {
  TestBed.configureTestingModule({
    providers: [
      { provide: USER_POOL, useValue: { getCurrentUser: () => null } },
      { provide: BROWSER_NAVIGATE, useValue: navigate },
    ],
  });
  return { auth: TestBed.inject(Auth), navigate };
}

beforeAll(() => {
  Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
  if (!globalThis.TextEncoder) Object.assign(globalThis, { TextEncoder });
});

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  environment.disableAuth = false;
  environment.cognito = { ...originalCognito, redirectUri: `${NATIVE.scheme}://callback` };
  environment.nativeApp = { ...NATIVE };
});

afterEach(() => {
  delete environment.nativeApp;
  environment.cognito = { ...originalCognito };
  environment.disableAuth = originalDisableAuth;
  jest.restoreAllMocks();
});

describe('app sign-in (FR1.2.a, FR1.2.b)', () => {
  it('keeps the proof and state in localStorage, so a recreated web view loses nothing', async () => {
    const { auth, navigate } = setup();
    await auth.whenReady();
    await auth.redirectToLogin();
    expect(localStorage.getItem('oauth_state')).toBeTruthy();
    expect(localStorage.getItem('oauth_code_verifier')).toBeTruthy();
    expect(sessionStorage.getItem('oauth_state')).toBeNull();
    expect(sessionStorage.getItem('oauth_code_verifier')).toBeNull();
    expect(navigate).toHaveBeenCalledTimes(1);
  });

  it('hands the Hosted UI address to the open function with the custom link as the return address', async () => {
    const { auth, navigate } = setup();
    await auth.whenReady();
    await auth.redirectToLogin();
    const url = new URL((navigate.mock.calls as string[][])[0][0]);
    expect(url.pathname).toBe('/oauth2/authorize');
    expect(url.searchParams.get('redirect_uri')).toBe(`${NATIVE.scheme}://callback`);
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
  });

  it('removes the proof and state at the callback, even when the exchange then fails', async () => {
    const { auth } = setup();
    await auth.whenReady();
    await auth.redirectToLogin();
    const state = localStorage.getItem('oauth_state') as string;
    jest.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: false } as Response);
    await expect(handleOAuthCallback('code', state)).rejects.toMatchObject({ code: 'token_exchange_failed' });
    expect(localStorage.getItem('oauth_state')).toBeNull();
    expect(localStorage.getItem('oauth_code_verifier')).toBeNull();
  });

  it('refuses a callback with no stored proof, and sign-in can then start again (AC1.2.4)', async () => {
    const { auth, navigate } = setup();
    await auth.whenReady();
    await expect(handleOAuthCallback('code', 'state')).rejects.toMatchObject({ code: 'state_mismatch' });
    await expect(auth.completeOAuthCallback('code', 'state')).rejects.toBeDefined();
    expect(auth.isAuthenticated()).toBe(false);
    await auth.redirectToLogin();
    expect(navigate).toHaveBeenCalledTimes(1);
  });

  it('refuses a callback whose state differs from the stored one', async () => {
    const { auth } = setup();
    await auth.whenReady();
    await auth.redirectToLogin();
    await expect(handleOAuthCallback('code', 'someone-else')).rejects.toMatchObject({ code: 'state_mismatch' });
  });

  it('keeps the return address in localStorage and gives it back once', async () => {
    const { auth } = setup();
    await auth.whenReady();
    auth.rememberReturnUrl('/lists');
    expect(localStorage.getItem('auth_return_url')).toBe('/lists');
    expect(sessionStorage.getItem('auth_return_url')).toBeNull();
    expect(auth.takeReturnUrl()).toBe('/lists');
    expect(auth.takeReturnUrl()).toBe('/recipes');
  });
});

describe('app sign-out (FR1.2.a, NFR10.2)', () => {
  it('builds the Hosted UI sign-out address with the sign-out custom link', () => {
    const { domain, clientId } = environment.cognito;
    expect(buildLogoutUrl('https://localhost')).toBe(
      `https://${domain}/logout?client_id=${clientId}&logout_uri=${encodeURIComponent(NATIVE.logoutUri)}`,
    );
  });

  it('clears the tokens and the last-list id, flags the sign-out, then opens the sign-out address', async () => {
    const { auth, navigate } = setup();
    await auth.whenReady();
    localStorage.setItem('idToken', 'x');
    localStorage.setItem('accessToken', 'y');
    localStorage.setItem(LAST_LIST_KEY, 'list-1');
    expect(auth.logout()).toBe(true);
    expect(localStorage.getItem('idToken')).toBeNull();
    expect(localStorage.getItem('accessToken')).toBeNull();
    expect(localStorage.getItem(LAST_LIST_KEY)).toBeNull();
    expect(navigate).toHaveBeenCalledWith(buildLogoutUrl());
    expect(localStorage.getItem('nabbit.signedOut')).toBe('1');
    expect(auth.takeSignedOutFlag()).toBe(true);
    expect(auth.takeSignedOutFlag()).toBe(false);
  });

  it('still leaves the phone signed out when the browser hand-off throws', async () => {
    const navigate = jest.fn(() => {
      throw new Error('no browser');
    });
    const { auth } = setup(navigate);
    await auth.whenReady();
    localStorage.setItem('idToken', 'x');
    localStorage.setItem(LAST_LIST_KEY, 'list-1');
    expect(() => auth.logout()).not.toThrow();
    expect(localStorage.getItem('idToken')).toBeNull();
    expect(localStorage.getItem(LAST_LIST_KEY)).toBeNull();
  });

  it('still leaves the phone signed out when the browser hand-off rejects', async () => {
    const navigate = jest.fn().mockRejectedValue(new Error('no browser'));
    const { auth } = setup(navigate);
    await auth.whenReady();
    localStorage.setItem('idToken', 'x');
    expect(auth.logout()).toBe(true);
    await Promise.resolve();
    expect(localStorage.getItem('idToken')).toBeNull();
  });
});

describe('web build keeps its behaviour (NFR6.2)', () => {
  beforeEach(() => {
    delete environment.nativeApp;
    environment.cognito = { ...originalCognito };
  });

  it('keeps the proof and state in sessionStorage', async () => {
    const { auth, navigate } = setup();
    await auth.whenReady();
    await auth.redirectToLogin();
    expect(sessionStorage.getItem('oauth_state')).toBeTruthy();
    expect(localStorage.getItem('oauth_state')).toBeNull();
    expect(navigate).toHaveBeenCalledTimes(1);
  });

  it('uses the page origin as the sign-out return address', () => {
    expect(buildLogoutUrl('https://nabbit.example.com')).toContain(
      `logout_uri=${encodeURIComponent('https://nabbit.example.com/')}`,
    );
  });

  it('leaves the last-list id alone on sign-out and keeps flags in sessionStorage', async () => {
    const { auth } = setup();
    await auth.whenReady();
    localStorage.setItem(LAST_LIST_KEY, 'list-1');
    auth.logout();
    expect(localStorage.getItem(LAST_LIST_KEY)).toBe('list-1');
    expect(sessionStorage.getItem('nabbit.signedOut')).toBe('1');
  });
});
