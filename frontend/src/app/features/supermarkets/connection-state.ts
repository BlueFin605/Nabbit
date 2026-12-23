/**
 * Reads the one stored `connection` value (D3) into Not set up, Ready or Sign-in expired. Pure. A damaged value or
 * one with a version this code does not know is Not set up and is flagged so the caller removes it (SD3).
 */

export const CONNECTION_VERSION = 1;

export interface StoredConnection {
  version: number;
  connectionId: string;
  /** Null when the sign-in has expired. */
  token: string | null;
  storeId: string;
  storeName: string;
  /** Null when no email is known. */
  email: string | null;
}

export type ParsedConnection =
  | { state: 'not-set-up'; remove: boolean }
  | { state: 'ready'; connection: StoredConnection }
  | { state: 'expired'; connection: StoredConnection };

const isText = (v: unknown): v is string => typeof v === 'string' && v.length > 0;

function readConnection(value: unknown): StoredConnection | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  if (v['version'] !== CONNECTION_VERSION) return null;
  const token = v['token'];
  const email = v['email'];
  if (!isText(v['connectionId']) || !isText(v['storeId']) || typeof v['storeName'] !== 'string') return null;
  if (token !== null && !isText(token)) return null;
  if (email !== null && typeof email !== 'string') return null;
  return {
    version: CONNECTION_VERSION,
    connectionId: v['connectionId'],
    token,
    storeId: v['storeId'],
    storeName: v['storeName'],
    email,
  };
}

export function parseConnection(raw: string | null): ParsedConnection {
  if (raw === null) return { state: 'not-set-up', remove: false };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { state: 'not-set-up', remove: true };
  }
  const connection = readConnection(parsed);
  if (!connection) return { state: 'not-set-up', remove: true };
  return connection.token === null ? { state: 'expired', connection } : { state: 'ready', connection };
}

export function serialiseConnection(connection: StoredConnection): string {
  return JSON.stringify(connection);
}

/** The same connection with the token removed (a "signed out" rewrite); store, email and id stay. */
export function withoutToken(connection: StoredConnection): StoredConnection {
  return { ...connection, token: null };
}

/** `clearPending` holds the word 1 while remembered choices are still to be cleared. */
export function isClearPending(raw: string | null): boolean {
  return raw === '1';
}
