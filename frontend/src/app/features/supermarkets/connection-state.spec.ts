import { CONNECTION_VERSION, isClearPending, parseConnection, serialiseConnection, withoutToken, type StoredConnection } from './connection-state';
import { newConnectionId } from './connection-id';

const stored = (over: Partial<StoredConnection> = {}): StoredConnection => ({
  version: CONNECTION_VERSION,
  connectionId: 'abc123',
  token: 'fake-token',
  storeId: 'S1',
  storeName: 'Store One',
  email: 'a@example.test',
  ...over,
});

describe('parseConnection', () => {
  it('reads no value as Not set up, nothing to remove', () => {
    expect(parseConnection(null)).toEqual({ state: 'not-set-up', remove: false });
  });

  it('reads a value with a token as Ready', () => {
    const r = parseConnection(serialiseConnection(stored()));
    expect(r.state).toBe('ready');
    if (r.state === 'ready') expect(r.connection).toEqual(stored());
  });

  it('reads a value with a null token as Sign-in expired and keeps store and email', () => {
    const r = parseConnection(serialiseConnection(stored({ token: null })));
    expect(r.state).toBe('expired');
    if (r.state === 'expired') {
      expect(r.connection.storeName).toBe('Store One');
      expect(r.connection.email).toBe('a@example.test');
    }
  });

  it('accepts a null email (the website route stores none)', () => {
    expect(parseConnection(serialiseConnection(stored({ email: null }))).state).toBe('ready');
  });

  it('treats damaged values as Not set up and flags them for removal', () => {
    for (const bad of ['', 'not json', '{', '[]', 'null', '42', '"x"']) {
      expect(parseConnection(bad)).toEqual({ state: 'not-set-up', remove: true });
    }
  });

  it('treats an unknown version as Not set up and flags it for removal', () => {
    expect(parseConnection(JSON.stringify({ ...stored(), version: 2 }))).toEqual({ state: 'not-set-up', remove: true });
  });

  it('treats a missing or wrongly typed field as Not set up and flags it for removal', () => {
    for (const patch of [{ connectionId: '' }, { connectionId: 5 }, { token: 5 }, { token: '' }, { storeId: '' }, { storeName: null }, { email: 5 }]) {
      expect(parseConnection(JSON.stringify({ ...stored(), ...patch }))).toEqual({ state: 'not-set-up', remove: true });
    }
    const noStore: Partial<StoredConnection> = stored();
    delete noStore.storeId;
    expect(parseConnection(JSON.stringify(noStore))).toEqual({ state: 'not-set-up', remove: true });
  });
});

describe('serialiseConnection and withoutToken', () => {
  it('round-trips one value', () => {
    expect(JSON.parse(serialiseConnection(stored()))).toEqual(stored());
  });

  it('withoutToken keeps everything else, including the connectionId', () => {
    expect(withoutToken(stored())).toEqual(stored({ token: null }));
  });
});

describe('isClearPending', () => {
  it('is true only for the stored word 1', () => {
    expect(isClearPending('1')).toBe(true);
    expect(isClearPending(null)).toBe(false);
    expect(isClearPending('0')).toBe(false);
    expect(isClearPending('')).toBe(false);
  });
});

describe('newConnectionId', () => {
  it('fills 16 bytes and writes 32 hex characters', () => {
    const seen: number[] = [];
    const id = newConnectionId((bytes) => {
      seen.push(bytes.length);
      bytes.forEach((_, i) => (bytes[i] = i * 17));
      return bytes;
    });
    expect(seen).toEqual([16]);
    expect(id).toBe('00112233445566778899aabbccddeeff');
  });

  it('pads small bytes and differs between calls with real randomness', () => {
    expect(newConnectionId((bytes) => bytes)).toBe('0'.repeat(32));
    expect(newConnectionId()).toMatch(/^[0-9a-f]{32}$/);
    expect(newConnectionId()).not.toBe(newConnectionId());
  });
});
