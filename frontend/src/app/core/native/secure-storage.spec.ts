import { createSecureStorage, isAllowedKey, type SecureStoragePlugin } from './secure-storage';

function fakePlugin(): SecureStoragePlugin & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    get: jest.fn((key: string) => Promise.resolve(data.get(key) ?? null)),
    set: jest.fn((key: string, value: string) => {
      data.set(key, value);
      return Promise.resolve();
    }),
    remove: jest.fn((key: string) => {
      data.delete(key);
      return Promise.resolve();
    }),
  };
}

describe('isAllowedKey (NFR3.1: only the supermarket. prefix)', () => {
  it.each(['supermarket.u1.newworld.token', 'supermarket.1b2c-3d.paknsave.store', 'supermarket.a'])(
    'accepts %s',
    (key) => expect(isAllowedKey(key)).toBe(true),
  );

  it.each([
    '',
    'token',
    'supermarket',
    'supermarket.',
    'supermarketX.a',
    'Supermarket.a.b',
    'xsupermarket.a.b',
    'supermarket..a',
    'supermarket.a..b',
    'supermarket.a.',
    'supermarket./../idToken',
    'supermarket.a/b',
    'supermarket.a\\b',
    'supermarket.a b',
    'supermarket.a\nb',
    'idToken',
  ])('refuses %j', (key) => expect(isAllowedKey(key)).toBe(false));
});

describe('createSecureStorage (C4 secureStorage)', () => {
  it('sets, gets and removes a supermarket key through the plugin', async () => {
    const plugin = fakePlugin();
    const store = createSecureStorage(plugin);
    await store.set('supermarket.u1.newworld.token', 'abc');
    expect(await store.get('supermarket.u1.newworld.token')).toBe('abc');
    await store.remove('supermarket.u1.newworld.token');
    expect(await store.get('supermarket.u1.newworld.token')).toBeNull();
  });

  it('keeps one user key apart from another user key', async () => {
    const store = createSecureStorage(fakePlugin());
    await store.set('supermarket.u1.newworld.token', 'one');
    await store.set('supermarket.u2.newworld.token', 'two');
    expect(await store.get('supermarket.u1.newworld.token')).toBe('one');
  });

  it.each(['token', 'supermarketX.a', '', 'supermarket.', 'supermarket./../x'])(
    'refuses a key outside supermarket.: %j, and never reaches the plugin',
    async (key) => {
      const plugin = fakePlugin();
      const store = createSecureStorage(plugin);
      await expect(store.get(key)).rejects.toThrow('Storage key refused');
      await expect(store.set(key, 'v')).rejects.toThrow('Storage key refused');
      await expect(store.remove(key)).rejects.toThrow('Storage key refused');
      expect(plugin.get).not.toHaveBeenCalled();
      expect(plugin.set).not.toHaveBeenCalled();
      expect(plugin.remove).not.toHaveBeenCalled();
    },
  );

  it('does not put the refused key or any value in the error', async () => {
    const store = createSecureStorage(fakePlugin());
    await expect(store.set('secret-key-name', 'secret-value')).rejects.toThrow(/^Storage key refused$/);
  });

  it('writes nothing to the console (NFR3.2)', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) =>
      jest.spyOn(console, m).mockImplementation(() => undefined),
    );
    const store = createSecureStorage(fakePlugin());
    await store.set('supermarket.u1.newworld.token', 'tok');
    await store.get('supermarket.u1.newworld.token');
    await store.set('bad', 'tok').catch(() => undefined);
    for (const s of spies) {
      expect(s).not.toHaveBeenCalled();
      s.mockRestore();
    }
  });
});
