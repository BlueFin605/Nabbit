import { isAllowedKey } from '../../core/native/secure-storage';
import { connectionKey, clearPendingKey } from './storage-keys';

describe('storage-keys', () => {
  it('builds the connection and clearPending keys from the user id and supermarket', () => {
    expect(connectionKey('user-1', 'new-world')).toBe('supermarket.user-1.new-world.connection');
    expect(clearPendingKey('user-1', 'paknsave')).toBe('supermarket.user-1.paknsave.clearPending');
  });

  it('builds keys the shell accepts for a real-looking Cognito sub', () => {
    const sub = '1a2b3c4d-0000-4abc-8def-123456789abc';
    expect(isAllowedKey(connectionKey(sub, 'new-world') ?? '')).toBe(true);
    expect(isAllowedKey(clearPendingKey(sub, 'paknsave') ?? '')).toBe(true);
  });

  it('gives different keys to different users and to different supermarkets', () => {
    expect(connectionKey('u1', 'new-world')).not.toBe(connectionKey('u2', 'new-world'));
    expect(connectionKey('u1', 'new-world')).not.toBe(connectionKey('u1', 'paknsave'));
  });

  it('refuses an empty, missing or blank user id', () => {
    expect(connectionKey('', 'new-world')).toBeNull();
    expect(connectionKey('   ', 'new-world')).toBeNull();
    expect(connectionKey(null, 'new-world')).toBeNull();
    expect(connectionKey(undefined, 'paknsave')).toBeNull();
  });

  it('refuses a user id with a dot, a space, a slash or other unsafe characters', () => {
    for (const bad of ['a.b', 'a b', 'a/b', '../x', 'aé', 'a\nb', 'x.connection']) {
      expect(connectionKey(bad, 'new-world')).toBeNull();
      expect(clearPendingKey(bad, 'new-world')).toBeNull();
    }
  });
});
