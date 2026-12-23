import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ApiClient } from '../../core/api/api-client';
import { Auth } from '../../core/auth/auth';
import type { SecureStorage } from '../../core/native/secure-storage';
import { NATIVE_BRIDGE } from '../../core/native/native-tokens';
import { AttemptGate } from './attempt-gate';
import { newConnectionId } from './connection-id';
import { parseConnection, serialiseConnection, withoutToken, isClearPending, CONNECTION_VERSION, type ParsedConnection, type StoredConnection } from './connection-state';
import { CLEAR_FAILED_MESSAGE, STORAGE_REMOVE_MESSAGE, STORAGE_SAVE_MESSAGE, describeOutcome, type OfferedAction } from './outcome-messages';
import { SerialQueue } from './serial-queue';
import { clearPendingKey, connectionKey } from './storage-keys';
import {
  SUPERMARKETS,
  SUPERMARKET_ACCESS,
  type Outcome,
  type RequestFunction,
  type Store,
  type SupermarketId,
} from './supermarket-port';
import { withOneRetry } from './with-one-retry';

/** Why a check could not finish: C3 outcome names (contract C5, amended by U5). */
export type UnavailableReason = 'unreachable' | 'too-slow' | 'rate-limited' | 'changed' | 'not-supported';

/** The connection answer (contract C5, amended by U5). The ready answer never carries a token. */
export type ConnectionAnswer =
  | { state: 'ready'; storeId: string; storeName: string; connectionId: string; request: RequestFunction }
  | { state: 'sign-in-needed' }
  | { state: 'not-set-up' }
  | { state: 'unavailable'; reason: UnavailableReason };

/** What the Supermarkets screen and the choice screen show for one supermarket; built from storage only (PD4). */
export interface ConnectionView {
  supermarket: SupermarketId;
  available: boolean;
  state: 'not-set-up' | 'ready' | 'expired';
  storeName: string | null;
  clearPending: boolean;
}

/** A failed action: a fixed message and the action to offer. `stale` means the answer was dropped (D7, D8); show nothing. */
export interface ActionFailure {
  ok: false;
  outcome: string;
  message: string;
  action: OfferedAction;
  stale: boolean;
}
export type ActionResult = { ok: true } | ActionFailure;
export type SetupMode = 'new' | 'store-only';
export type DisconnectResult =
  | { disconnected: true; choicesCleared: boolean; clearFailed: boolean }
  | { disconnected: false; message: string; ignored: boolean };

const STALE: ActionFailure = { ok: false, outcome: 'stale', message: '', action: 'close', stale: true };

function failure(outcome: string): ActionFailure {
  const d = describeOutcome(outcome);
  return { ok: false, outcome, message: d.message, action: d.action, stale: false };
}

function storageFailure(message: string): ActionFailure {
  return { ok: false, outcome: 'storage', message, action: 'try-again', stale: false };
}

/** What is held in memory between a successful sign-in and Done (SD5). Never leaves this service. */
interface Session {
  attempt: number;
  token: string;
  email: string;
}

const UNAVAILABLE_REASONS: readonly string[] = ['unreachable', 'too-slow', 'rate-limited', 'changed', 'not-supported'];

/** The pieces one supermarket's calls need: the phone's storage and request, and this user's two keys. */
interface Context {
  storage: SecureStorage;
  native: RequestFunction;
  connection: string;
  pending: string;
  queueKey: string;
}

/**
 * The only code that reads or writes storage, holds a token or a connectionId, or calls the shared package (SD2).
 * Pages receive view models and call methods; none of them ever sees a secret.
 */
@Injectable({ providedIn: 'root' })
export class ConnectionService {
  private readonly bridge = inject(NATIVE_BRIDGE);
  private readonly port = inject(SUPERMARKET_ACCESS);
  private readonly auth = inject(Auth);
  private readonly history = inject(ApiClient);
  private readonly queue = new SerialQueue();
  private readonly gate = new AttemptGate();
  private readonly sessions = new Map<SupermarketId, Session>();
  private readonly running = new Map<string, symbol>();

  // ---- shared internals -------------------------------------------------------------------------------------

  /** Null on the web (no bridge), for a signed-out Nabbit session, or when a key would be refused (SD6, PD8). */
  private context(supermarket: SupermarketId): Context | null {
    const bridge = this.bridge;
    if (!bridge) return null;
    const userId = this.auth.user()?.userId;
    const connection = connectionKey(userId, supermarket);
    const pending = clearPendingKey(userId, supermarket);
    if (!connection || !pending) return null;
    return { storage: bridge.secureStorage, native: bridge.nativeRequest, connection, pending, queueKey: `${userId ?? ''}:${supermarket}` };
  }

  private async read(ctx: Context): Promise<ParsedConnection> {
    let raw: string | null;
    try {
      raw = await ctx.storage.get(ctx.connection);
    } catch {
      return { state: 'not-set-up', remove: false };
    }
    return parseConnection(raw);
  }

  /** Reads, and removes a damaged or unknown-version value (SD3). */
  private async readAndTidy(ctx: Context): Promise<ParsedConnection> {
    const parsed = await this.read(ctx);
    if (parsed.state === 'not-set-up' && parsed.remove) {
      await ctx.storage.remove(ctx.connection).catch(() => undefined);
    }
    return parsed;
  }

  private async write(ctx: Context, connection: StoredConnection): Promise<boolean> {
    try {
      await ctx.storage.set(ctx.connection, serialiseConnection(connection));
      return true;
    } catch {
      return false;
    }
  }

  /** Calls a shared-package function; an exception becomes `changed` with no detail (SD10). */
  private async call<T>(fn: () => Promise<Outcome<T>>): Promise<Outcome<T>> {
    try {
      return await fn();
    } catch {
      return { outcome: 'changed' };
    }
  }

  // ---- read side --------------------------------------------------------------------------------------------

  /** W4: is it ready? One small read-only signed call, retried once after too-slow or unreachable (PD1, D5). */
  async getConnection(supermarket: SupermarketId): Promise<ConnectionAnswer> {
    const ctx = this.context(supermarket);
    if (!ctx) return { state: 'not-set-up' };
    if (!this.port.isAvailable(supermarket)) return { state: 'unavailable', reason: 'not-supported' };
    const parsed = await this.readAndTidy(ctx);
    if (parsed.state === 'not-set-up') return { state: 'not-set-up' };
    if (parsed.state === 'expired') return { state: 'sign-in-needed' };
    const { connection } = parsed;
    const token = connection.token;
    if (token === null) return { state: 'sign-in-needed' };

    const attempt = this.gate.begin(supermarket, 'check');
    const request = this.port.carryToken(supermarket, ctx.native, token);
    const outcome = await withOneRetry(
      () => this.call(() => this.port.listStores(supermarket, request)),
      () => this.gate.isCurrent(supermarket, 'check', attempt),
    );
    if (outcome.outcome === 'ok') {
      return { state: 'ready', storeId: connection.storeId, storeName: connection.storeName, connectionId: connection.connectionId, request };
    }
    if (outcome.outcome === 'signed-out') {
      await this.markSignedOut(supermarket, connection.connectionId);
      return { state: 'sign-in-needed' };
    }
    const reason = UNAVAILABLE_REASONS.includes(outcome.outcome) ? (outcome.outcome as UnavailableReason) : 'changed';
    return { state: 'unavailable', reason };
  }

  /**
   * Removes the stored token (the value is rewritten with a null token) only if the stored connectionId is still the
   * one given, so a late "signed out" from an old request cannot remove a newer sign-in (C5, SD18).
   */
  markSignedOut(supermarket: SupermarketId, connectionId: string): Promise<void> {
    const ctx = this.context(supermarket);
    if (!ctx) return Promise.resolve();
    return this.queue.run(ctx.queueKey, async () => {
      const parsed = await this.read(ctx);
      if (parsed.state !== 'ready' || parsed.connection.connectionId !== connectionId) return;
      await this.write(ctx, withoutToken(parsed.connection));
    });
  }

  /** S12 and S3 rows: from the phone's storage only; no request function is made (PD4). */
  async views(): Promise<ConnectionView[]> {
    return Promise.all(SUPERMARKETS.map((supermarket) => this.view(supermarket)));
  }

  /** False when the supermarket's adapter is switched off (D12). */
  isAvailable(supermarket: SupermarketId): boolean {
    return this.port.isAvailable(supermarket);
  }

  /** The stored email, to prefill the sign-in again form. Not a secret from the person who typed it (SD2). */
  async storedEmail(supermarket: SupermarketId): Promise<string | null> {
    const ctx = this.context(supermarket);
    if (!ctx) return null;
    const parsed = await this.read(ctx);
    return parsed.state === 'not-set-up' ? null : parsed.connection.email;
  }

  /** The current store, so Change store can mark it. */
  async currentStore(supermarket: SupermarketId): Promise<{ storeId: string; storeName: string } | null> {
    const ctx = this.context(supermarket);
    if (!ctx) return null;
    const parsed = await this.read(ctx);
    return parsed.state === 'not-set-up' ? null : { storeId: parsed.connection.storeId, storeName: parsed.connection.storeName };
  }

  // ---- write side -------------------------------------------------------------------------------------------

  /** Runs one action at a time per key; a second tap while it runs gets `busy` back at once (D7). */
  private async exclusive<T>(key: string, busy: T, fn: () => Promise<T>): Promise<T> {
    if (this.running.has(key)) return busy;
    const mine = Symbol(key);
    this.running.set(key, mine);
    try {
      return await fn();
    } finally {
      if (this.running.get(key) === mine) this.running.delete(key);
    }
  }

  /**
   * Leaving the set-up screen (or Back, Cancel): drops the token held in memory and makes any running set-up
   * answer stale (D8, NFR3.12). Nothing was stored, so nothing is removed.
   */
  leave(supermarket: SupermarketId): void {
    this.gate.invalidate(supermarket, 'setup');
    this.sessions.delete(supermarket);
    this.running.delete(`signIn:${supermarket}`);
    this.running.delete(`finish:${supermarket}`);
  }

  /**
   * W2: signs in with the plain request function. The password goes to the one call and is held no longer (D1).
   * On `ok` the token is held in memory only; nothing is stored on any answer (D3).
   */
  async signIn(supermarket: SupermarketId, email: string, password: string): Promise<ActionResult> {
    const ctx = this.context(supermarket);
    if (!ctx || !this.port.isAvailable(supermarket)) return failure('not-supported');
    return this.exclusive<ActionResult>(`signIn:${supermarket}`, STALE, async () => {
      this.sessions.delete(supermarket);
      const attempt = this.gate.begin(supermarket, 'setup');
      const trimmed = email.trim();
      const outcome = await this.call(() => this.port.signIn(supermarket, ctx.native, { email: trimmed, password }));
      if (!this.gate.isCurrent(supermarket, 'setup', attempt)) return STALE;
      if (outcome.outcome !== 'ok') return failure(outcome.outcome);
      this.sessions.set(supermarket, { attempt, token: outcome.value.token, email: trimmed });
      return { ok: true };
    });
  }

  /** W3: the store list, once per step 2. `session` uses the token held since sign-in, `stored` the stored one. */
  async loadStores(supermarket: SupermarketId, source: 'session' | 'stored'): Promise<{ ok: true; stores: Store[] } | ActionFailure> {
    const ctx = this.context(supermarket);
    if (!ctx || !this.port.isAvailable(supermarket)) return failure('not-supported');
    let token: string | null = null;
    let connectionId: string | null = null;
    const session = this.sessions.get(supermarket);
    if (source === 'session') {
      token = session?.token ?? null;
    } else {
      const parsed = await this.read(ctx);
      if (parsed.state === 'ready') {
        token = parsed.connection.token;
        connectionId = parsed.connection.connectionId;
      }
    }
    if (token === null) return failure('signed-out');
    const request = this.port.carryToken(supermarket, ctx.native, token);
    const outcome = await this.call(() => this.port.listStores(supermarket, request));
    if (source === 'session' && this.sessions.get(supermarket) !== session) return STALE;
    if (outcome.outcome === 'ok') return { ok: true, stores: outcome.value };
    if (outcome.outcome === 'signed-out' && connectionId !== null) await this.markSignedOut(supermarket, connectionId);
    return failure(outcome.outcome);
  }

  /**
   * W3 Done and W6 Done: sets the store on the supermarket account, then writes in one write. `new` replaces the
   * whole connection from the held sign-in (set-up, or sign-in again with a different account); `store-only`
   * keeps the stored token and connectionId and drops its write if the stored connectionId changed meanwhile.
   */
  finishSetup(supermarket: SupermarketId, mode: SetupMode, storeId: string): Promise<ActionResult> {
    const ctx = this.context(supermarket);
    if (!ctx || !this.port.isAvailable(supermarket)) return Promise.resolve(failure('not-supported'));
    return this.exclusive<ActionResult>(`finish:${supermarket}`, STALE, () =>
      mode === 'new' ? this.finishNew(ctx, supermarket, storeId) : this.finishStoreOnly(ctx, supermarket, storeId),
    );
  }

  private async finishNew(ctx: Context, supermarket: SupermarketId, storeId: string): Promise<ActionResult> {
    const session = this.sessions.get(supermarket);
    if (!session) return failure('signed-out');
    const request = this.port.carryToken(supermarket, ctx.native, session.token);
    const outcome = await this.call(() => this.port.setStore(supermarket, request, storeId));
    if (this.sessions.get(supermarket) !== session) return STALE;
    if (outcome.outcome !== 'ok') return failure(outcome.outcome);
    const store = outcome.value;
    const written = await this.queue.run(ctx.queueKey, () =>
      this.write(ctx, {
        version: CONNECTION_VERSION,
        connectionId: newConnectionId(),
        token: session.token,
        storeId: store.storeId,
        storeName: store.storeName,
        email: session.email,
      }),
    );
    if (!written) return storageFailure(STORAGE_SAVE_MESSAGE);
    if (this.sessions.get(supermarket) === session) this.sessions.delete(supermarket);
    return { ok: true };
  }

  private async finishStoreOnly(ctx: Context, supermarket: SupermarketId, storeId: string): Promise<ActionResult> {
    const attempt = this.gate.begin(supermarket, 'change-store');
    const before = await this.read(ctx);
    if (before.state !== 'ready' || before.connection.token === null) return failure('signed-out');
    const expectedId = before.connection.connectionId;
    const request = this.port.carryToken(supermarket, ctx.native, before.connection.token);
    const outcome = await this.call(() => this.port.setStore(supermarket, request, storeId));
    if (!this.gate.isCurrent(supermarket, 'change-store', attempt)) return STALE;
    if (outcome.outcome === 'signed-out') {
      await this.markSignedOut(supermarket, expectedId);
      return failure('signed-out');
    }
    if (outcome.outcome !== 'ok') return failure(outcome.outcome);
    const store = outcome.value;
    const result = await this.queue.run<'ok' | 'stale' | 'storage'>(ctx.queueKey, async () => {
      const now = await this.read(ctx);
      if (now.state !== 'ready' || now.connection.connectionId !== expectedId) return 'stale';
      return (await this.write(ctx, { ...now.connection, storeId: store.storeId, storeName: store.storeName })) ? 'ok' : 'storage';
    });
    if (result === 'stale') return STALE;
    if (result === 'storage') return storageFailure(STORAGE_SAVE_MESSAGE);
    return { ok: true };
  }

  /**
   * W5 step 4: after a successful sign-in again. The same email (ignoring case) rewrites the connection with the
   * new token and a new connectionId in one write. A different or unknown email needs step 2 first (D6).
   */
  afterSignInAgain(supermarket: SupermarketId): Promise<{ ok: true; needsStore: boolean } | ActionFailure> {
    const ctx = this.context(supermarket);
    const session = this.sessions.get(supermarket);
    if (!ctx) return Promise.resolve(failure('not-supported'));
    if (!session) return Promise.resolve(failure('signed-out'));
    return this.queue.run(ctx.queueKey, async () => {
      const parsed = await this.read(ctx);
      const stored = parsed.state === 'not-set-up' ? null : parsed.connection;
      if (!stored || stored.email === null || stored.email.toLowerCase() !== session.email.toLowerCase()) {
        return { ok: true as const, needsStore: true };
      }
      const written = await this.write(ctx, { ...stored, connectionId: newConnectionId(), token: session.token });
      if (!written) return storageFailure(STORAGE_SAVE_MESSAGE);
      if (this.sessions.get(supermarket) === session) this.sessions.delete(supermarket);
      return { ok: true as const, needsStore: false };
    });
  }

  /** W7 and D10: clearPending first when ticked, then remove the connection, then clear on the account. */
  async disconnect(supermarket: SupermarketId, clearChoices: boolean): Promise<DisconnectResult> {
    const ctx = this.context(supermarket);
    if (!ctx) return { disconnected: false, message: STORAGE_REMOVE_MESSAGE, ignored: false };
    return this.exclusive<DisconnectResult>(`disconnect:${supermarket}`, { disconnected: false, message: '', ignored: true }, async () => {
      this.gate.begin(supermarket, 'disconnect');
      if (clearChoices) {
        try {
          await ctx.storage.set(ctx.pending, '1');
        } catch {
          return { disconnected: false, message: STORAGE_SAVE_MESSAGE, ignored: false };
        }
      }
      try {
        await this.queue.run(ctx.queueKey, () => ctx.storage.remove(ctx.connection));
      } catch {
        if (clearChoices) await ctx.storage.remove(ctx.pending).catch(() => undefined);
        return { disconnected: false, message: STORAGE_REMOVE_MESSAGE, ignored: false };
      }
      this.leave(supermarket);
      if (!clearChoices) return { disconnected: true, choicesCleared: false, clearFailed: false };
      const cleared = await this.clearOnAccount(ctx, supermarket);
      return { disconnected: true, choicesCleared: cleared, clearFailed: !cleared };
    });
  }

  /** The one Nabbit call (C1), with the Nabbit sign-in and the supermarket name only; removes clearPending on success. */
  private async clearOnAccount(ctx: Context, supermarket: SupermarketId): Promise<boolean> {
    try {
      await firstValueFrom(this.history.clearChoices(supermarket), { defaultValue: undefined });
    } catch {
      return false;
    }
    await ctx.storage.remove(ctx.pending).catch(() => undefined);
    return true;
  }

  /** The Clear choices button: the same route again. */
  clearChoices(supermarket: SupermarketId): Promise<ActionResult> {
    const ctx = this.context(supermarket);
    if (!ctx) return Promise.resolve(storageFailure(STORAGE_REMOVE_MESSAGE));
    return this.exclusive<ActionResult>(`clear:${supermarket}`, STALE, async () => {
      if (await this.clearOnAccount(ctx, supermarket)) return { ok: true };
      return { ok: false, outcome: 'clear-failed', message: CLEAR_FAILED_MESSAGE, action: 'try-again', stale: false };
    });
  }

  private async view(supermarket: SupermarketId): Promise<ConnectionView> {
    const available = this.port.isAvailable(supermarket);
    const empty: ConnectionView = { supermarket, available, state: 'not-set-up', storeName: null, clearPending: false };
    const ctx = this.context(supermarket);
    if (!ctx) return empty;
    const parsed = await this.readAndTidy(ctx);
    const clearPending = await ctx.storage.get(ctx.pending).then(isClearPending, () => false);
    if (parsed.state === 'not-set-up') return { ...empty, clearPending };
    return { supermarket, available, state: parsed.state, storeName: parsed.connection.storeName, clearPending };
  }
}
