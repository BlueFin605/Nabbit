import type { Store } from './supermarket-port';

const squash = (text: string): string => text.toLowerCase().replace(/\s+/g, '');

/** Narrows the store list by typed text on the phone, ignoring case and spacing (PD3). Matches names only. */
export function filterStores(stores: readonly Store[], text: string): Store[] {
  const needle = squash(text);
  if (!needle) return [...stores];
  return stores.filter((s) => squash(s.storeName).includes(needle));
}
