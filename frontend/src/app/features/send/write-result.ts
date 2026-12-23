/** Pure rules of a write: which result an answer is, what counts as saved and what is recorded. */
import type { SendRecordInput } from '../../core/api/api.types';
import type { Product, SupermarketId, WriteAnswer } from './send-port';

export interface SendItem {
  itemId: string;
  name: string;
}

/** One distinct product and the list items it covers. */
export interface SendEntry {
  product: Product;
  items: SendItem[];
}

export type ResultKind = 'all-saved' | 'part-saved' | 'unknown' | 'nothing-begun' | 'list-gone';

/** Each answer maps to exactly one result, tested in this order. Success only when every product was saved (D6). */
export function resultKind(answer: WriteAnswer, productCount: number): ResultKind {
  if (answer.outcome === 'list-gone') return 'list-gone';
  if (answer.listUnknown === true) return 'unknown';
  if (answer.outcome === 'ok') return answer.itemsSaved >= productCount ? 'all-saved' : 'part-saved';
  if (answer.writeStarted !== true) return 'nothing-begun';
  return answer.savedListRef ? 'part-saved' : 'unknown';
}

const savedProducts = (entries: readonly SendEntry[], itemsSaved: number): number => Math.min(Math.max(itemsSaved, 0), entries.length);

export function savedItems(entries: readonly SendEntry[], itemsSaved: number): SendItem[] {
  return entries.slice(0, savedProducts(entries, itemsSaved)).flatMap((e) => e.items);
}

export function unsavedItems(entries: readonly SendEntry[], itemsSaved: number): SendItem[] {
  return entries.slice(savedProducts(entries, itemsSaved)).flatMap((e) => e.items);
}

/** Counts shown to the user are list items, not products. */
export function itemCounts(entries: readonly SendEntry[], itemsSaved: number): { saved: number; total: number } {
  return {
    saved: savedItems(entries, itemsSaved).length,
    total: entries.reduce((n, e) => n + e.items.length, 0),
  };
}

/** Built from named fields only (SD3). */
export function recordInput(
  supermarket: SupermarketId,
  savedListRef: string | null,
  entries: readonly SendEntry[],
  leftOff: readonly SendItem[],
  itemsSaved: number,
): SendRecordInput {
  return {
    supermarket,
    savedListRef,
    itemsSent: savedItems(entries, itemsSaved).map((i) => i.itemId),
    itemsLeftOff: [...leftOff, ...unsavedItems(entries, itemsSaved)].map((i) => ({ itemId: i.itemId, name: i.name })),
  };
}
