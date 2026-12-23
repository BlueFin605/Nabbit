/**
 * C4 `secureStorage`: get, set and remove over the phone's encrypted storage. The plugin is handed in. The bridge
 * accepts a key only when it is `supermarket.` followed by one or more dot-separated segments of letters,
 * digits, `_` and `-` (so no empty segment, no path trick); every other key is refused before the plugin is
 * reached. The per-user key form `supermarket.<userId>.<supermarket>.*` is a convention kept by the supermarket
 * access unit; this check only guards the prefix (R-U3-1). Nothing is logged: the error names neither key nor value.
 */

export interface SecureStoragePlugin {
  get: (key: string) => Promise<string | null>;
  set: (key: string, value: string) => Promise<void>;
  remove: (key: string) => Promise<void>;
}

export interface SecureStorage {
  get: (key: string) => Promise<string | null>;
  set: (key: string, value: string) => Promise<void>;
  remove: (key: string) => Promise<void>;
}

const KEY_PATTERN = /^supermarket(\.[A-Za-z0-9_-]+)+$/;

export function isAllowedKey(key: string): boolean {
  return KEY_PATTERN.test(key);
}

function refuse(): Promise<never> {
  return Promise.reject(new Error('Storage key refused'));
}

export function createSecureStorage(plugin: SecureStoragePlugin): SecureStorage {
  return {
    get: (key) => (isAllowedKey(key) ? plugin.get(key) : refuse()),
    set: (key, value) => (isAllowedKey(key) ? plugin.set(key, value) : refuse()),
    remove: (key) => (isAllowedKey(key) ? plugin.remove(key) : refuse()),
  };
}
