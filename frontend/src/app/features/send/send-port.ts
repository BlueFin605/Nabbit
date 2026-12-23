import { InjectionToken } from '@angular/core';
import type { SupermarketId } from '../../core/api/api.types';
import type { NativeRequestFn } from '../../core/native/native-request';

/**
 * The port between the send flow and the shared supermarket package (contract C3): the adapter check, the search
 * for one item and the write of a saved list. The package does not hold the searches or the writer yet, so the flow
 * codes against this small port and its default answers "not available". Connecting the package is one provider
 * for the port. No supermarket reply shape is described here: only the values the contract names.
 */

export type { SupermarketId };

export type RequestFunction = NativeRequestFn;

export interface Product {
  productId: string;
  name: string;
  packSize?: string;
  /** Whole New Zealand cents, or null for "price unknown". */
  priceCents: number | null;
}

export interface SearchHit {
  suggested: Product | null;
  /** Ranked, at most five. */
  alternatives: Product[];
}

export type SendOutcomeName =
  | 'ok'
  | 'changed'
  | 'signed-out'
  | 'too-slow'
  | 'rate-limited'
  | 'unreachable'
  | 'list-gone'
  | 'not-supported'
  | 'refused'
  | 'needs-code';

export type SearchAnswer =
  | { outcome: 'ok'; value: SearchHit }
  | { outcome: Exclude<SendOutcomeName, 'ok' | 'list-gone'>; retryAfter?: number };

export interface WriteAnswer {
  outcome: SendOutcomeName;
  savedListRef?: string;
  /** How many of the given products, counted from the start, are on the list. */
  itemsSaved: number;
  writeStarted?: boolean;
  listUnknown?: boolean;
}

export type WriteMode = 'new' | { update: string };

export interface SendPort {
  isAvailable(supermarket: SupermarketId): boolean;
  /** Takes the signed request function from a ready connection. */
  searchProduct(
    supermarket: SupermarketId,
    request: RequestFunction,
    itemName: string,
    quantity?: number,
    unit?: string,
  ): Promise<SearchAnswer>;
  writeSavedList(
    supermarket: SupermarketId,
    request: RequestFunction,
    listName: string,
    products: Product[],
    mode: WriteMode,
  ): Promise<WriteAnswer>;
}

/** Default until the shared package is connected: nothing is available, nothing is sent. */
export const OFF_SEND_PORT: SendPort = {
  isAvailable: () => false,
  searchProduct: () => Promise.resolve({ outcome: 'not-supported' }),
  writeSavedList: () => Promise.resolve({ outcome: 'not-supported', itemsSaved: 0 }),
};

export const SEND_PORT = new InjectionToken<SendPort>('SEND_PORT', { providedIn: 'root', factory: () => OFF_SEND_PORT });
