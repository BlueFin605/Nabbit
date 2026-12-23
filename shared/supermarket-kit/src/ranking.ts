// Name bands, pack closeness, price, the cut to 5, and the one simplified-name search (BR2.1, BR2.2, BR2.5, BR2.6).
// Pure functions over already-normalised products; no request is made here except through the search function handed in.

import { ok } from './outcomes';
import { askedAmount, comparePacks, packDistance, parsePackSize } from './packsize';
import type { Pack } from './packsize';
import type { FailureOutcome, OkOutcome, Product, SearchResult } from './types';

/** At most this many ranked products come back (BR2.6, a chosen limit). */
export const MAX_ALTERNATIVES = 5;

/** A product as an adapter read it, before sponsored placements are dropped. */
export type Candidate = Omit<Product, 'sponsored'> & { sponsored: boolean };

export interface ItemQuery {
  itemName: string;
  quantity?: number;
  unit?: string;
}

function words(text: string): string[] {
  const found = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  return found.map((w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w));
}

/** 1 same name, 2 every word of the item, 3 some words, 0 none (not usable). Lower is better. */
export function nameBand(itemName: string, productName: string): 0 | 1 | 2 | 3 {
  const item = words(itemName);
  const product = words(productName);
  if (item.length === 0) return 0;
  if (item.join(' ') === product.join(' ')) return 1;
  const have = new Set(product);
  const hits = item.filter((w) => have.has(w)).length;
  if (hits === item.length) return 2;
  return hits > 0 ? 3 : 0;
}

/** Remove bracketed text and notes such as "to taste" or ", finely chopped" (BR2.5). */
export function simplifyName(name: string): string {
  return name
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/,.*$/, ' ')
    .replace(/\b(to taste|to serve|for serving|for garnish|optional)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function packKey(packSize: string | undefined): string {
  return (packSize ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
}

interface Scored {
  product: Product;
  index: number;
  band: number;
  pack: Pack | null;
  common: number;
}

/** Rank one search's results: drop adverts, band, closeness, price, supermarket order; keep the first 5. */
export function rankProducts(candidates: readonly Candidate[], query: ItemQuery): Product[] {
  const asked = askedAmount(query.quantity, query.unit);
  const usable: Scored[] = [];
  candidates.forEach((c, index) => {
    if (c.sponsored) return;
    const band = nameBand(query.itemName, c.name);
    if (band === 0) return;
    usable.push({ product: { ...c, sponsored: false }, index, band, pack: parsePackSize(c.packSize), common: 0 });
  });

  const counts = new Map<string, number>();
  for (const s of usable) {
    const key = packKey(s.product.packSize);
    if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  for (const s of usable) s.common = counts.get(packKey(s.product.packSize)) ?? 0;

  const useCloseness = asked !== null && usable.some((s) => packDistance(asked, s.pack) !== null);

  usable.sort((a, b) => {
    if (a.band !== b.band) return a.band - b.band;
    const byPack = useCloseness ? comparePacks(asked, a.pack, b.pack) : b.common - a.common;
    if (byPack !== 0) return byPack;
    const pa = a.product.priceCents;
    const pb = b.product.priceCents;
    if (pa !== pb) {
      if (pa === null) return 1;
      if (pb === null) return -1;
      return pa - pb;
    }
    return a.index - b.index;
  });

  return usable.slice(0, MAX_ALTERNATIVES).map((s) => s.product);
}

/**
 * Search, rank, and, when nothing usable comes back, search once more with the simplified name (BR2.5).
 * `search` does one request and answers the candidates or a failure outcome, which is passed straight back.
 */
export async function searchRanked(
  search: (term: string) => Promise<OkOutcome<Candidate[]> | FailureOutcome>,
  query: ItemQuery,
): Promise<OkOutcome<SearchResult> | FailureOutcome> {
  const first = await search(query.itemName);
  if (first.name !== 'ok') return first;
  let ranked = rankProducts(first.value, query);

  if (ranked.length === 0) {
    const simpler = simplifyName(query.itemName);
    if (simpler !== '' && words(simpler).join(' ') !== words(query.itemName).join(' ')) {
      const second = await search(simpler);
      if (second.name !== 'ok') return second;
      ranked = rankProducts(second.value, { ...query, itemName: simpler });
    }
  }
  return ok({ suggested: ranked[0] ?? null, alternatives: ranked });
}
