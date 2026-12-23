// The search-link builder (BR5.1): pure, makes no request, and is not affected by an adapter switch (BR4.6).

import type { SupermarketId } from './types';

/**
 * Each supermarket's search address, up to and including the search parameter.
 * Not yet checked against the real sites; the by-hand confirmation is recorded in the package SYSDOC.
 */
export const SEARCH_ADDRESS: Readonly<Record<SupermarketId, string>> = Object.freeze({
  'new-world': 'https://www.newworld.co.nz/shop/search?q=',
  paknsave: 'https://www.paknsave.co.nz/shop/search?q=',
});

/** Build a search link from the trimmed item name only. Throws on a wrong call (empty name, unknown supermarket). */
export function buildSearchLink(supermarket: SupermarketId, itemName: string): string {
  if (!Object.prototype.hasOwnProperty.call(SEARCH_ADDRESS, supermarket)) {
    throw new TypeError('buildSearchLink: unknown supermarket');
  }
  const name = typeof itemName === 'string' ? itemName.trim() : '';
  if (name === '') throw new TypeError('buildSearchLink: the item name is empty');
  let encoded: string;
  try {
    encoded = encodeURIComponent(name);
  } catch {
    throw new TypeError('buildSearchLink: the item name is not valid text');
  }
  return SEARCH_ADDRESS[supermarket] + encoded;
}
