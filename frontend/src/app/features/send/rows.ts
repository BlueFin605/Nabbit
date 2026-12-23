/** Pure rules of the review rows: their states, the remembered choice and the attempt guard. */
import { itemDisplayText, type ListItem } from '@nabbit/recipe-core';
import type { Product, SearchHit } from './send-port';
import type { SendEntry, SendItem } from './write-result';

export type RowState = 'searching' | 'matched' | 'none' | 'failed' | 'skipped';

export interface Row {
  id: string;
  name: string;
  /** The item as the list screen shows it. */
  label: string;
  quantity?: number;
  unit?: string;
  state: RowState;
  product: Product | null;
  alternatives: Product[];
  usedBefore: boolean;
  /** An answer is applied only for this attempt. */
  attempt: number;
  /** Searching again after Try again. */
  retrying: boolean;
  timedOut: boolean;
}

/** Only unchecked items get rows (D1). */
export function buildRows(items: readonly ListItem[]): Row[] {
  return items
    .filter((i) => !i.checked)
    .map((i) => ({
      id: i.id,
      name: i.name,
      label: itemDisplayText(i),
      quantity: i.quantity,
      unit: i.unit,
      state: 'searching',
      product: null,
      alternatives: [],
      usedBefore: false,
      attempt: 1,
      retrying: false,
      timedOut: false,
    }));
}

export function findProduct(hit: SearchHit, productId: string): Product | null {
  return [...(hit.suggested ? [hit.suggested] : []), ...hit.alternatives].find((p) => p.productId === productId) ?? null;
}

/** The remembered product when the search found it; otherwise the ordinary suggestion, and whether to look once more. */
export function pickSuggestion(
  hit: SearchHit,
  rememberedId: string | null,
): { product: Product | null; usedBefore: boolean; searchRemembered: boolean } {
  const remembered = rememberedId === null ? null : findProduct(hit, rememberedId);
  if (remembered) return { product: remembered, usedBefore: true, searchRemembered: false };
  return { product: hit.suggested, usedBefore: false, searchRemembered: rememberedId !== null };
}

const current = (row: Row, attempt: number): boolean => row.attempt === attempt && row.state === 'searching';

export function applyFound(row: Row, attempt: number, product: Product | null, usedBefore: boolean, alternatives: Product[]): Row {
  if (!current(row, attempt)) return row;
  return { ...row, state: product ? 'matched' : 'none', product, usedBefore, alternatives, retrying: false, timedOut: false };
}

export function applyFailed(row: Row, attempt: number, timedOut: boolean): Row {
  if (!current(row, attempt)) return row;
  return { ...row, state: 'failed', retrying: false, timedOut };
}

/** The user's own choice moves the attempt on, so no search still running can replace it (D3). */
export function chooseProduct(row: Row, product: Product): Row {
  return { ...row, state: 'matched', product, usedBefore: false, attempt: row.attempt + 1, retrying: false, timedOut: false };
}

export function skipRow(row: Row): Row {
  return row.state === 'matched' ? { ...row, state: 'skipped' } : row;
}

export function undoSkip(row: Row): Row {
  return row.state === 'skipped' ? { ...row, state: 'matched' } : row;
}

export function retryRow(row: Row): Row {
  if (row.state !== 'failed') return row;
  return { ...row, state: 'searching', attempt: row.attempt + 1, retrying: true, timedOut: false };
}

const asItem = (row: Row): SendItem => ({ itemId: row.id, name: row.name });

/** Each distinct product once, in row order (Q2). */
export function distinctEntries(rows: readonly Row[]): SendEntry[] {
  const entries = new Map<string, SendEntry>();
  for (const row of rows) {
    if (row.state !== 'matched' || !row.product) continue;
    const entry = entries.get(row.product.productId);
    if (entry) entry.items.push(asItem(row));
    else entries.set(row.product.productId, { product: row.product, items: [asItem(row)] });
  }
  return [...entries.values()];
}

/** Skipped, unmatched and failed rows. */
export function leftOffItems(rows: readonly Row[]): SendItem[] {
  return rows.filter((r) => r.state !== 'matched').map(asItem);
}

export function rowCounts(rows: readonly Row[]): { total: number; matched: number; leftOff: number; searching: number } {
  const matched = rows.filter((r) => r.state === 'matched').length;
  return { total: rows.length, matched, leftOff: rows.length - matched, searching: rows.filter((r) => r.state === 'searching').length };
}
