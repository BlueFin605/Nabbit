import { isAllowedKey } from '../../core/native/secure-storage';
import type { SupermarketId } from './supermarket-port';

/**
 * The two stored values per supermarket and user (SD3). Keys are `supermarket.<userId>.<supermarket>.<name>`, where
 * <userId> is the Nabbit user's Cognito sub. A key the shell would refuse, or an unsafe or missing user id, gives
 * `null`: the caller shows the storage message and stores nothing (NFR3.4, NFR3.7).
 */

const SAFE_SEGMENT = /^[A-Za-z0-9_-]+$/;

function buildKey(userId: string | null | undefined, supermarket: SupermarketId, name: 'connection' | 'clearPending'): string | null {
  if (typeof userId !== 'string' || !SAFE_SEGMENT.test(userId)) return null;
  const key = `supermarket.${userId}.${supermarket}.${name}`;
  return isAllowedKey(key) ? key : null;
}

export function connectionKey(userId: string | null | undefined, supermarket: SupermarketId): string | null {
  return buildKey(userId, supermarket, 'connection');
}

export function clearPendingKey(userId: string | null | undefined, supermarket: SupermarketId): string | null {
  return buildKey(userId, supermarket, 'clearPending');
}
