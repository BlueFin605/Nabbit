import { TestBed } from '@angular/core/testing';
import { ApiClient } from '../../core/api/api-client';
import { Auth } from '../../core/auth/auth';
import { NATIVE_BRIDGE } from '../../core/native/native-tokens';
import { CONNECTION_VERSION, parseConnection, serialiseConnection, type StoredConnection } from './connection-state';
import { ConnectionService } from './connection-service';
import { clearPendingKey, connectionKey } from './storage-keys';
import { SUPERMARKET_ACCESS, type SupermarketId } from './supermarket-port';
import { FAKE_USER, FakeHistory, FakePort, FakeStorage, fakeRequest } from './testing/supermarket-fakes';

const conn = (over: Partial<StoredConnection> = {}): StoredConnection => ({
  version: CONNECTION_VERSION,
  connectionId: 'id-1',
  token: 'stored-token-1',
  storeId: 'store-a',
  storeName: 'Store A',
  email: 'a@example.test',
  ...over,
});

describe('ConnectionService read side', () => {
  let storage: FakeStorage;
  let port: FakePort;
  let history: FakeHistory;
  let service: ConnectionService;

  function setup(opts: { bridge?: boolean; user?: string | null } = {}) {
    storage = new FakeStorage();
    port = new FakePort();
    history = new FakeHistory();
    const user = opts.user === undefined ? FAKE_USER : opts.user;
    TestBed.configureTestingModule({
      providers: [
        { provide: NATIVE_BRIDGE, useValue: opts.bridge === false ? null : { secureStorage: storage, nativeRequest: fakeRequest } },
        { provide: SUPERMARKET_ACCESS, useValue: port },
        { provide: Auth, useValue: { user: () => (user ? { userId: user, email: 'x', displayName: 'x' } : null) } },
        { provide: ApiClient, useValue: history },
      ],
    });
    service = TestBed.inject(ConnectionService);
  }

  const seed = (c: StoredConnection | string, sm: SupermarketId = 'new-world', user = FAKE_USER) =>
    storage.values.set(connectionKey(user, sm) ?? '', typeof c === 'string' ? c : serialiseConnection(c));
  const stored = (sm: SupermarketId = 'new-world') => parseConnection(storage.values.get(connectionKey(FAKE_USER, sm) ?? '') ?? null);

  it('answers not-set-up when nothing is stored, without calling the supermarket', async () => {
    setup();
    expect(await service.getConnection('new-world')).toEqual({ state: 'not-set-up' });
    expect(port.calls).toEqual([]);
  });

  it('answers sign-in-needed for a stored value with no token, without calling the supermarket', async () => {
    setup();
    seed(conn({ token: null }));
    expect(await service.getConnection('new-world')).toEqual({ state: 'sign-in-needed' });
    expect(port.calls).toEqual([]);
  });

  it('answers ready after one small read-only check, with the store, connectionId and a request function, and no token', async () => {
    setup();
    seed(conn());
    const answer = await service.getConnection('new-world');
    expect(port.calls).toEqual(['listStores new-world']);
    expect(port.carried).toEqual(['stored-token-1']);
    expect(answer.state).toBe('ready');
    if (answer.state !== 'ready') return;
    expect(answer.storeId).toBe('store-a');
    expect(answer.storeName).toBe('Store A');
    expect(answer.connectionId).toBe('id-1');
    expect(typeof answer.request).toBe('function');
    expect(Object.keys(answer).sort()).toEqual(['connectionId', 'request', 'state', 'storeId', 'storeName']);
    expect(port.calls.some((c) => c.startsWith('setStore'))).toBe(false);
  });

  it('retries the check once after too-slow and then answers ready', async () => {
    setup();
    seed(conn());
    port.listAnswers.push({ outcome: 'too-slow' });
    expect((await service.getConnection('new-world')).state).toBe('ready');
    expect(port.count('listStores')).toBe(2);
  });

  it('answers unavailable after two unreachable answers and leaves the stored token alone', async () => {
    setup();
    seed(conn());
    port.listAnswers.push({ outcome: 'unreachable' }, { outcome: 'unreachable' });
    expect(await service.getConnection('new-world')).toEqual({ state: 'unavailable', reason: 'unreachable' });
    expect(port.count('listStores')).toBe(2);
    expect(stored().state).toBe('ready');
  });

  it('answers unavailable without a retry for rate-limited and for changed', async () => {
    setup();
    seed(conn());
    port.listAnswers.push({ outcome: 'rate-limited' });
    expect(await service.getConnection('new-world')).toEqual({ state: 'unavailable', reason: 'rate-limited' });
    port.listAnswers.push({ outcome: 'changed' });
    expect(await service.getConnection('new-world')).toEqual({ state: 'unavailable', reason: 'changed' });
    expect(port.count('listStores')).toBe(2);
  });

  it('treats a sign-in-only outcome from the check, or an unknown one, as changed', async () => {
    setup();
    seed(conn());
    port.listAnswers.push({ outcome: 'refused' });
    expect(await service.getConnection('new-world')).toEqual({ state: 'unavailable', reason: 'changed' });
  });

  it('rewrites the connection with a null token on signed-out and answers sign-in-needed', async () => {
    setup();
    seed(conn());
    port.listAnswers.push({ outcome: 'signed-out' });
    expect(await service.getConnection('new-world')).toEqual({ state: 'sign-in-needed' });
    const after = stored();
    expect(after.state).toBe('expired');
    if (after.state === 'expired') expect(after.connection).toEqual(conn({ token: null }));
    expect(await service.getConnection('new-world')).toEqual({ state: 'sign-in-needed' });
  });

  it('answers unavailable not-supported when the adapter is off, with no check call', async () => {
    setup();
    seed(conn());
    port.available = false;
    expect(await service.getConnection('new-world')).toEqual({ state: 'unavailable', reason: 'not-supported' });
    expect(port.calls).toEqual([]);
  });

  it('turns a throwing port into unavailable changed with nothing stored or logged', async () => {
    setup();
    seed(conn());
    port.throwOnCall = true;
    expect(await service.getConnection('new-world')).toEqual({ state: 'unavailable', reason: 'changed' });
    expect(stored().state).toBe('ready');
  });

  it('answers everything as not set up when there is no bridge (the web), touching nothing', async () => {
    setup({ bridge: false });
    expect(await service.getConnection('paknsave')).toEqual({ state: 'not-set-up' });
    const views = await service.views();
    expect(views.map((v) => v.state)).toEqual(['not-set-up', 'not-set-up']);
    expect(port.calls).toEqual([]);
  });

  it('answers not set up for a signed-out Nabbit session and for another Nabbit user (per-user keys)', async () => {
    setup({ user: null });
    expect(await service.getConnection('new-world')).toEqual({ state: 'not-set-up' });
    TestBed.resetTestingModule();
    setup({ user: 'user-2' });
    seed(conn(), 'new-world', FAKE_USER);
    expect(await service.getConnection('new-world')).toEqual({ state: 'not-set-up' });
    expect((await service.views())[0].state).toBe('not-set-up');
  });

  it('removes a damaged or unknown-version value and answers not-set-up', async () => {
    setup();
    seed('{ not json');
    expect(await service.getConnection('new-world')).toEqual({ state: 'not-set-up' });
    expect(storage.values.has(connectionKey(FAKE_USER, 'new-world') ?? '')).toBe(false);
    seed(JSON.stringify({ ...conn(), version: 9 }), 'paknsave');
    expect((await service.views())[1].state).toBe('not-set-up');
    expect(storage.values.has(connectionKey(FAKE_USER, 'paknsave') ?? '')).toBe(false);
  });

  it('markSignedOut removes the token only when the connectionId is still the stored one', async () => {
    setup();
    seed(conn({ connectionId: 'new-id' }));
    await service.markSignedOut('new-world', 'old-id');
    expect(stored().state).toBe('ready');
    await service.markSignedOut('new-world', 'new-id');
    const after = stored();
    expect(after.state).toBe('expired');
    if (after.state === 'expired') expect(after.connection).toEqual(conn({ connectionId: 'new-id', token: null }));
  });

  it('markSignedOut does nothing when nothing is stored', async () => {
    setup();
    await service.markSignedOut('new-world', 'id-1');
    expect(storage.ops).toEqual([]);
  });

  it('builds the Supermarkets screen from storage only, in New World then Pak n Save order', async () => {
    setup();
    seed(conn());
    seed(conn({ token: null, storeName: 'Lincoln' }), 'paknsave');
    storage.values.set(clearPendingKey(FAKE_USER, 'paknsave') ?? '', '1');
    const views = await service.views();
    expect(views.map((v) => v.supermarket)).toEqual(['new-world', 'paknsave']);
    expect(views[0]).toEqual({ supermarket: 'new-world', available: true, state: 'ready', storeName: 'Store A', clearPending: false });
    expect(views[1]).toEqual({ supermarket: 'paknsave', available: true, state: 'expired', storeName: 'Lincoln', clearPending: true });
    expect(port.calls).toEqual([]);
    expect(JSON.stringify(views)).not.toContain('stored-token-1');
  });

  it('shows a supermarket whose adapter is off as unavailable', async () => {
    setup();
    port.available = false;
    expect((await service.views()).every((v) => !v.available)).toBe(true);
  });

  it('shows Not set up when storage cannot be read', async () => {
    setup();
    seed(conn());
    storage.failGet = true;
    expect((await service.views())[0].state).toBe('not-set-up');
  });
});
