import { TestBed } from '@angular/core/testing';
import { ApiClient } from '../../core/api/api-client';
import { Auth } from '../../core/auth/auth';
import { NATIVE_BRIDGE } from '../../core/native/native-tokens';
import { CONNECTION_VERSION, parseConnection, serialiseConnection, type StoredConnection } from './connection-state';
import { ConnectionService } from './connection-service';
import { describeOutcome, STORAGE_REMOVE_MESSAGE, STORAGE_SAVE_MESSAGE } from './outcome-messages';
import { clearPendingKey, connectionKey } from './storage-keys';
import { SUPERMARKET_ACCESS, OUTCOME_NAMES, type SupermarketId } from './supermarket-port';
import { FAKE_USER, FakeHistory, FakePort, FakeStorage, deferred, fakeRequest } from './testing/supermarket-fakes';

const PASSWORD = 'fake-password-xyz';
const conn = (over: Partial<StoredConnection> = {}): StoredConnection => ({
  version: CONNECTION_VERSION,
  connectionId: 'id-1',
  token: 'stored-token-1',
  storeId: 'store-a',
  storeName: 'Store A',
  email: 'a@example.test',
  ...over,
});

describe('ConnectionService write side', () => {
  let storage: FakeStorage;
  let port: FakePort;
  let history: FakeHistory;
  let service: ConnectionService;

  function setup(opts: { bridge?: boolean } = {}) {
    storage = new FakeStorage();
    port = new FakePort();
    history = new FakeHistory();
    TestBed.configureTestingModule({
      providers: [
        { provide: NATIVE_BRIDGE, useValue: opts.bridge === false ? null : { secureStorage: storage, nativeRequest: fakeRequest } },
        { provide: SUPERMARKET_ACCESS, useValue: port },
        { provide: Auth, useValue: { user: () => ({ userId: FAKE_USER, email: 'x', displayName: 'x' }) } },
        { provide: ApiClient, useValue: history },
      ],
    });
    service = TestBed.inject(ConnectionService);
  }

  const cKey = (sm: SupermarketId = 'new-world') => connectionKey(FAKE_USER, sm) ?? '';
  const pKey = (sm: SupermarketId = 'new-world') => clearPendingKey(FAKE_USER, sm) ?? '';
  const seed = (c: StoredConnection, sm: SupermarketId = 'new-world') => storage.values.set(cKey(sm), serialiseConnection(c));
  const stored = (sm: SupermarketId = 'new-world') => parseConnection(storage.values.get(cKey(sm)) ?? null);
  const storedConn = (sm: SupermarketId = 'new-world'): StoredConnection | null => {
    const s = stored(sm);
    return s.state === 'not-set-up' ? null : s.connection;
  };

  describe('signIn (W2)', () => {
    beforeEach(() => setup());

    it('D1: gives the trimmed email and the password to the one call, stores nothing and returns no secret', async () => {
      const result = await service.signIn('new-world', '  a@example.test ', PASSWORD);
      expect(result).toEqual({ ok: true });
      expect(port.signInCredentials).toEqual([{ email: 'a@example.test', password: PASSWORD }]);
      expect(storage.ops).toEqual([]);
      expect(JSON.stringify(result)).not.toContain(PASSWORD);
      expect([...storage.values.values()].join('')).not.toContain(PASSWORD);
    });

    it('D3: keeps the token in memory only; nothing is stored before Done', async () => {
      await service.signIn('new-world', 'a@example.test', PASSWORD);
      const stores = await service.loadStores('new-world', 'session');
      expect(stores.ok).toBe(true);
      expect(port.carried).toEqual(['fake-token-1']);
      expect(storage.ops).toEqual([]);
    });

    it('D14, NFR4.1, NFR8.1: every failure outcome gives its fixed message and stores nothing', async () => {
      for (const name of OUTCOME_NAMES) {
        port.signInAnswers.push({ outcome: name });
        const result = await service.signIn('new-world', 'a@example.test', PASSWORD);
        expect(result.ok).toBe(false);
        if (result.ok) continue;
        const d = describeOutcome(name);
        expect(result.message).toBe(d.message);
        expect(result.action).toBe(d.action);
        expect(result.outcome).toBe(name);
        expect(JSON.stringify(result)).not.toContain(PASSWORD);
      }
      expect(storage.ops).toEqual([]);
    });

    it('treats an exception from the shared package as changed with no detail', async () => {
      port.throwOnCall = true;
      const result = await service.signIn('new-world', 'a@example.test', PASSWORD);
      expect(result).toMatchObject({ ok: false, outcome: 'changed', message: describeOutcome('changed').message });
    });

    it('D12: an adapter that is off answers not-supported and makes no call', async () => {
      port.available = false;
      const result = await service.signIn('new-world', 'a@example.test', PASSWORD);
      expect(result).toMatchObject({ ok: false, outcome: 'not-supported' });
      expect(port.calls).toEqual([]);
    });

    it('answers not-supported on the web (no bridge)', async () => {
      TestBed.resetTestingModule();
      setup({ bridge: false });
      expect(await service.signIn('new-world', 'a@example.test', PASSWORD)).toMatchObject({ ok: false, outcome: 'not-supported' });
      expect(port.calls).toEqual([]);
    });

    it('D7: a second tap while the first runs does nothing', async () => {
      const gate = deferred<void>();
      port.signInAnswers.push(async () => {
        await gate.promise;
        return { outcome: 'ok', value: { token: 'fake-token-1' } };
      });
      const first = service.signIn('new-world', 'a@example.test', PASSWORD);
      const second = await service.signIn('new-world', 'a@example.test', PASSWORD);
      expect(second).toMatchObject({ ok: false, stale: true });
      gate.resolve();
      expect(await first).toEqual({ ok: true });
      expect(port.count('signIn')).toBe(1);
    });

    it('D8, NFR3.12: leaving the screen before the answer arrives drops the answer and its token', async () => {
      const gate = deferred<void>();
      port.signInAnswers.push(async () => {
        await gate.promise;
        return { outcome: 'ok', value: { token: 'late-token' } };
      });
      const pending = service.signIn('new-world', 'a@example.test', PASSWORD);
      service.leave('new-world');
      gate.resolve();
      expect(await pending).toMatchObject({ ok: false, stale: true });
      expect(await service.loadStores('new-world', 'session')).toMatchObject({ ok: false, outcome: 'signed-out' });
      expect(port.carried).toEqual([]);
    });

    it('D8: an old answer arriving after a newer sign-in cannot replace the newer token', async () => {
      const gate = deferred<void>();
      port.signInAnswers.push(async () => {
        await gate.promise;
        return { outcome: 'ok', value: { token: 'old-token' } };
      });
      const old = service.signIn('new-world', 'a@example.test', PASSWORD);
      service.leave('new-world');
      port.signInAnswers.push({ outcome: 'ok', value: { token: 'newer-token' } });
      expect(await service.signIn('new-world', 'a@example.test', PASSWORD)).toEqual({ ok: true });
      gate.resolve();
      expect(await old).toMatchObject({ ok: false, stale: true });
      await service.loadStores('new-world', 'session');
      expect(port.carried).toEqual(['newer-token']);
    });

    it('NFR3.12: leaving, or a failed later sign-in, drops the held token', async () => {
      await service.signIn('new-world', 'a@example.test', PASSWORD);
      service.leave('new-world');
      expect(await service.loadStores('new-world', 'session')).toMatchObject({ ok: false, outcome: 'signed-out' });
      await service.signIn('new-world', 'a@example.test', PASSWORD);
      port.signInAnswers.push({ outcome: 'refused' });
      await service.signIn('new-world', 'a@example.test', PASSWORD);
      expect(await service.loadStores('new-world', 'session')).toMatchObject({ ok: false, outcome: 'signed-out' });
    });
  });

  describe('loadStores (W3)', () => {
    beforeEach(() => setup());

    it('lists the stores with the held token', async () => {
      await service.signIn('new-world', 'a@example.test', PASSWORD);
      const r = await service.loadStores('new-world', 'session');
      expect(r).toEqual({ ok: true, stores: port.defaultStores });
    });

    it('shows the fixed message for a failed list and keeps the token so Try again works', async () => {
      await service.signIn('new-world', 'a@example.test', PASSWORD);
      port.listAnswers.push({ outcome: 'unreachable' });
      expect(await service.loadStores('new-world', 'session')).toMatchObject({ ok: false, message: describeOutcome('unreachable').message });
      expect((await service.loadStores('new-world', 'session')).ok).toBe(true);
    });

    it('stored mode uses the stored token and, on signed-out, rewrites the connection with a null token', async () => {
      seed(conn());
      port.listAnswers.push({ outcome: 'signed-out' });
      const r = await service.loadStores('new-world', 'stored');
      expect(r).toMatchObject({ ok: false, outcome: 'signed-out', action: 'sign-in' });
      expect(port.carried).toEqual(['stored-token-1']);
      expect(stored().state).toBe('expired');
    });

    it('stored mode with nothing stored answers signed-out without a call', async () => {
      expect(await service.loadStores('new-world', 'stored')).toMatchObject({ ok: false, outcome: 'signed-out' });
      expect(port.calls).toEqual([]);
    });
  });

  describe('finishSetup new (W3, D3, D6)', () => {
    beforeEach(() => setup());

    it('sets the store first, then writes the whole connection in one write with a new connectionId', async () => {
      await service.signIn('new-world', ' a@example.test ', PASSWORD);
      const r = await service.finishSetup('new-world', 'new', 'store-b');
      expect(r).toEqual({ ok: true });
      expect(port.calls.slice(-1)).toEqual(['setStore new-world store-b']);
      expect(storage.ops).toEqual([`set ${cKey()}`]);
      const c = storedConn();
      expect(c).toMatchObject({ version: 1, token: 'fake-token-1', storeId: 'store-b', storeName: 'Store B', email: 'a@example.test' });
      expect(c?.connectionId).toMatch(/^[0-9a-f]{32}$/);
    });

    it('drops the in-memory token after the write (Done)', async () => {
      await service.signIn('new-world', 'a@example.test', PASSWORD);
      await service.finishSetup('new-world', 'new', 'store-a');
      expect(await service.finishSetup('new-world', 'new', 'store-a')).toMatchObject({ ok: false });
    });

    it('stores nothing when setStore answers anything else, keeps the token so the person can pick again', async () => {
      await service.signIn('new-world', 'a@example.test', PASSWORD);
      port.setStoreAnswers.push({ outcome: 'too-slow' });
      expect(await service.finishSetup('new-world', 'new', 'store-a')).toMatchObject({ ok: false, message: describeOutcome('too-slow').message });
      expect(storage.ops).toEqual([]);
      expect(await service.finishSetup('new-world', 'new', 'store-b')).toEqual({ ok: true });
      expect(storedConn()?.storeId).toBe('store-b');
    });

    it('says the storage message and stores nothing when the write fails, and the retry works', async () => {
      await service.signIn('new-world', 'a@example.test', PASSWORD);
      storage.failSetOnceFor = 'connection';
      expect(await service.finishSetup('new-world', 'new', 'store-a')).toMatchObject({ ok: false, outcome: 'storage', message: STORAGE_SAVE_MESSAGE });
      expect(storage.values.size).toBe(0);
      expect(await service.finishSetup('new-world', 'new', 'store-a')).toEqual({ ok: true });
    });

    it('fails with signed-out when there is no sign-in held', async () => {
      expect(await service.finishSetup('new-world', 'new', 'store-a')).toMatchObject({ ok: false, outcome: 'signed-out' });
      expect(port.calls).toEqual([]);
    });
  });

  describe('sign in again (W5, D6)', () => {
    beforeEach(() => setup());

    it('the same email (any case): rewrites with the new token and a new connectionId, store kept, one write', async () => {
      seed(conn({ token: null }));
      await service.signIn('new-world', 'A@Example.test', PASSWORD);
      expect(await service.afterSignInAgain('new-world')).toEqual({ ok: true, needsStore: false });
      expect(storage.ops).toEqual([`set ${cKey()}`]);
      const c = storedConn();
      expect(c).toMatchObject({ token: 'fake-token-1', storeId: 'store-a', storeName: 'Store A' });
      expect(c?.connectionId).not.toBe('id-1');
    });

    it('a different email: step 2 runs first, nothing changes, then the whole connection is replaced', async () => {
      seed(conn({ token: null }));
      await service.signIn('new-world', 'other@example.test', PASSWORD);
      expect(await service.afterSignInAgain('new-world')).toEqual({ ok: true, needsStore: true });
      expect(storedConn()).toEqual(conn({ token: null }));
      expect(await service.finishSetup('new-world', 'new', 'store-b')).toEqual({ ok: true });
      expect(storedConn()).toMatchObject({ email: 'other@example.test', storeId: 'store-b', token: 'fake-token-1' });
    });

    it('a different account that is cancelled leaves the old values as they were', async () => {
      seed(conn({ token: null }));
      await service.signIn('new-world', 'other@example.test', PASSWORD);
      await service.afterSignInAgain('new-world');
      service.leave('new-world');
      expect(storedConn()).toEqual(conn({ token: null }));
      expect(storage.ops).toEqual([]);
    });

    it('treats an unknown stored email as a different account', async () => {
      seed(conn({ token: null, email: null }));
      await service.signIn('new-world', 'a@example.test', PASSWORD);
      expect(await service.afterSignInAgain('new-world')).toEqual({ ok: true, needsStore: true });
    });

    it('SD18: a late signed-out for the old connection cannot remove the newer sign-in, in either order', async () => {
      for (const lateFirst of [true, false]) {
        seed(conn({ token: 'old-token' }));
        await service.signIn('new-world', 'a@example.test', PASSWORD);
        const jobs = lateFirst
          ? [service.markSignedOut('new-world', 'id-1'), service.afterSignInAgain('new-world')]
          : [service.afterSignInAgain('new-world'), service.markSignedOut('new-world', 'id-1')];
        await Promise.all(jobs);
        expect(storedConn()).toMatchObject({ token: 'fake-token-1' });
        expect(storedConn()?.connectionId).not.toBe('id-1');
      }
    });

    it('exposes the stored email and store as plain view data for the screens', async () => {
      seed(conn());
      expect(await service.storedEmail('new-world')).toBe('a@example.test');
      expect(await service.currentStore('new-world')).toEqual({ storeId: 'store-a', storeName: 'Store A' });
      expect(await service.currentStore('paknsave')).toBeNull();
    });
  });

  describe('change store (W6)', () => {
    beforeEach(() => setup());

    it('sets the store with the stored token and rewrites only the store, keeping token and connectionId, in one write', async () => {
      seed(conn());
      expect(await service.finishSetup('new-world', 'store-only', 'store-b')).toEqual({ ok: true });
      expect(port.carried).toEqual(['stored-token-1']);
      expect(storage.ops).toEqual([`set ${cKey()}`]);
      expect(storedConn()).toEqual(conn({ storeId: 'store-b', storeName: 'Store B' }));
    });

    it('when setStore answers anything else, shows the message and writes nothing', async () => {
      seed(conn());
      port.setStoreAnswers.push({ outcome: 'rate-limited' });
      expect(await service.finishSetup('new-world', 'store-only', 'store-b')).toMatchObject({ ok: false, message: describeOutcome('rate-limited').message });
      expect(storage.ops).toEqual([]);
    });

    it('signed-out from setStore rewrites the connection with a null token', async () => {
      seed(conn());
      port.setStoreAnswers.push({ outcome: 'signed-out' });
      expect(await service.finishSetup('new-world', 'store-only', 'store-b')).toMatchObject({ ok: false, outcome: 'signed-out' });
      expect(stored().state).toBe('expired');
    });

    it('review note: if the stored connectionId changed while setStore ran, the write is dropped', async () => {
      seed(conn());
      const gate = deferred<void>();
      port.setStoreAnswers.push(async () => {
        await gate.promise;
        return { outcome: 'ok', value: { storeId: 'store-b', storeName: 'Store B' } };
      });
      const pending = service.finishSetup('new-world', 'store-only', 'store-b');
      seed(conn({ connectionId: 'id-2', token: 'newer-token' }));
      gate.resolve();
      expect(await pending).toMatchObject({ ok: false, stale: true });
      expect(storedConn()).toEqual(conn({ connectionId: 'id-2', token: 'newer-token' }));
    });

    it('D7: a second Done while the first runs does nothing', async () => {
      seed(conn());
      const gate = deferred<void>();
      port.setStoreAnswers.push(async () => {
        await gate.promise;
        return { outcome: 'ok', value: { storeId: 'store-b', storeName: 'Store B' } };
      });
      const first = service.finishSetup('new-world', 'store-only', 'store-b');
      expect(await service.finishSetup('new-world', 'store-only', 'store-b')).toMatchObject({ ok: false, stale: true });
      gate.resolve();
      expect(await first).toEqual({ ok: true });
      expect(port.count('setStore')).toBe(1);
    });
  });

  describe('disconnect (W7, D10)', () => {
    beforeEach(() => setup());

    it('ticked: writes clearPending, removes the connection, clears on the account, then removes clearPending', async () => {
      seed(conn());
      let seenAtClear: { connection: boolean; pending: string | undefined } | null = null;
      history.onCall = () => {
        seenAtClear = { connection: storage.values.has(cKey()), pending: storage.values.get(pKey()) };
      };
      expect(await service.disconnect('new-world', true)).toEqual({ disconnected: true, choicesCleared: true, clearFailed: false });
      expect(storage.ops).toEqual([`set ${pKey()}`, `remove ${cKey()}`, `remove ${pKey()}`]);
      expect(seenAtClear).toEqual({ connection: false, pending: '1' });
      expect(history.calls).toEqual(['new-world']);
      expect(storage.values.size).toBe(0);
    });

    it('not ticked: removes only the connection and leaves the remembered choices', async () => {
      seed(conn());
      expect(await service.disconnect('new-world', false)).toEqual({ disconnected: true, choicesCleared: false, clearFailed: false });
      expect(storage.ops).toEqual([`remove ${cKey()}`]);
      expect(history.calls).toEqual([]);
    });

    it('a failed clear leaves clearPending, still disconnects and says so', async () => {
      seed(conn());
      history.fail = true;
      expect(await service.disconnect('new-world', true)).toEqual({ disconnected: true, choicesCleared: false, clearFailed: true });
      expect(storage.values.has(cKey())).toBe(false);
      expect(storage.values.get(pKey())).toBe('1');
    });

    it('a failed clearPending write stops Disconnect with the storage message and removes nothing', async () => {
      seed(conn());
      storage.failSetOnceFor = 'clearPending';
      expect(await service.disconnect('new-world', true)).toMatchObject({ disconnected: false, message: STORAGE_SAVE_MESSAGE });
      expect(storage.values.has(cKey())).toBe(true);
      expect(history.calls).toEqual([]);
    });

    it('a failed removal says so, keeps the row as it was, and does not leave a pending clear behind', async () => {
      seed(conn());
      storage.failRemoveOnceFor = 'connection';
      expect(await service.disconnect('new-world', true)).toMatchObject({ disconnected: false, message: STORAGE_REMOVE_MESSAGE });
      expect(storage.values.has(cKey())).toBe(true);
      expect(storage.values.has(pKey())).toBe(false);
      expect(history.calls).toEqual([]);
    });

    it('D7: a second tap while it runs does nothing', async () => {
      seed(conn());
      const [a, b] = await Promise.all([service.disconnect('new-world', true), service.disconnect('new-world', true)]);
      expect([a, b].filter((r) => r.disconnected).length).toBe(1);
      expect(history.calls).toEqual(['new-world']);
    });

    it('AC3.3.4: setting up again afterwards starts from nothing', async () => {
      seed(conn());
      await service.disconnect('new-world', false);
      expect(await service.getConnection('new-world')).toEqual({ state: 'not-set-up' });
      expect(await service.storedEmail('new-world')).toBeNull();
    });

    it('never touches the other supermarket', async () => {
      seed(conn());
      seed(conn({ storeName: 'Other' }), 'paknsave');
      await service.disconnect('new-world', true);
      expect(storedConn('paknsave')?.storeName).toBe('Other');
      expect(history.calls).toEqual(['new-world']);
    });

    it('drops a token held for that supermarket', async () => {
      seed(conn());
      await service.signIn('new-world', 'a@example.test', PASSWORD);
      await service.disconnect('new-world', false);
      expect(await service.loadStores('new-world', 'session')).toMatchObject({ ok: false, outcome: 'signed-out' });
    });
  });

  describe('clearChoices (W7 step 4)', () => {
    beforeEach(() => setup());

    it('calls the one Nabbit route with the supermarket name only and removes clearPending on success', async () => {
      storage.values.set(pKey(), '1');
      expect(await service.clearChoices('new-world')).toEqual({ ok: true });
      expect(history.calls).toEqual(['new-world']);
      expect(storage.values.has(pKey())).toBe(false);
    });

    it('keeps clearPending and gives the fixed message when the clear fails', async () => {
      storage.values.set(pKey(), '1');
      history.fail = true;
      expect(await service.clearChoices('new-world')).toMatchObject({ ok: false, message: 'Your remembered choices could not be cleared.' });
      expect(storage.values.get(pKey())).toBe('1');
    });

    it('a pending clear survives setting up again until a clear succeeds', async () => {
      storage.values.set(pKey(), '1');
      await service.signIn('new-world', 'a@example.test', PASSWORD);
      await service.finishSetup('new-world', 'new', 'store-a');
      expect((await service.views())[0].clearPending).toBe(true);
    });
  });
});
