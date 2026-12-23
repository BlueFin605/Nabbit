import { InjectionToken } from '@angular/core';
import type { SupermarketId } from '../../core/api/api.types';
import type { NativeRequestFn } from '../../core/native/native-request';

/**
 * The port between the connection service and the shared supermarket package (contract C3). The package has no
 * public entry yet and the web app does not depend on it, so this Unit codes against this small port instead:
 * the three calls the set-up needs, the outcome names C3 states, and one injection token whose default answers
 * "not supported" (the adapter-off case, D12). A later, separate step connects the real package to the token.
 * No supermarket reply shape is described here: only the outcome names and the values the contract names.
 */

export type { SupermarketId };

/** Every supermarket this Unit knows, in screen order (New World, then Pak'nSave). */
export const SUPERMARKETS: readonly SupermarketId[] = ['new-world', 'paknsave'];

/** The C3 failure names, plus the two sign-in answers the design table names (`refused`, `needs-code`). */
export const OUTCOME_NAMES = [
  'refused',
  'needs-code',
  'signed-out',
  'too-slow',
  'rate-limited',
  'unreachable',
  'changed',
  'not-supported',
] as const;

export type FailureName = (typeof OUTCOME_NAMES)[number];
export type OutcomeName = 'ok' | FailureName;

export type Outcome<T> = { outcome: 'ok'; value: T } | { outcome: FailureName };

export interface Store {
  storeId: string;
  storeName: string;
}

export interface Credentials {
  email: string;
  password: string;
}

/** The C3 request function shape (the shell's native request already has it). */
export type RequestFunction = NativeRequestFn;

export interface SupermarketAccessPort {
  /** False when the supermarket's adapter is switched off (D12). */
  isAvailable(supermarket: SupermarketId): boolean;
  /** Takes the plain request function. The token comes back here only. */
  signIn(supermarket: SupermarketId, request: RequestFunction, credentials: Credentials): Promise<Outcome<{ token: string }>>;
  /** Takes a token-carrying request function. */
  listStores(supermarket: SupermarketId, request: RequestFunction): Promise<Outcome<Store[]>>;
  setStore(supermarket: SupermarketId, request: RequestFunction, storeId: string): Promise<Outcome<Store>>;
  /** Makes the token-carrying request function from the plain one. How the token travels is the package's to decide. */
  carryToken(supermarket: SupermarketId, request: RequestFunction, token: string): RequestFunction;
}

const notSupported = { outcome: 'not-supported' } as const;

/** Default: every adapter is off. */
export const OFF_PORT: SupermarketAccessPort = {
  isAvailable: () => false,
  signIn: () => Promise.resolve(notSupported),
  listStores: () => Promise.resolve(notSupported),
  setStore: () => Promise.resolve(notSupported),
  carryToken: (_supermarket, request) => request,
};

export const SUPERMARKET_ACCESS = new InjectionToken<SupermarketAccessPort>('SUPERMARKET_ACCESS', {
  providedIn: 'root',
  factory: () => OFF_PORT,
});

export function supermarketLabel(supermarket: SupermarketId): string {
  return supermarket === 'new-world' ? 'New World' : "Pak'nSave";
}
