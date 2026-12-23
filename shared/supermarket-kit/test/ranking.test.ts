import { describe, expect, it } from 'vitest';
import { MAX_ALTERNATIVES, nameBand, rankProducts, searchRanked, simplifyName } from '../src/ranking';
import type { Candidate } from '../src/ranking';
import { changed, ok, tooSlow } from '../src/outcomes';

let counter = 0;
function make(name: string, packSize: string | undefined, priceCents: number | null, extra: Partial<Candidate> = {}): Candidate {
  counter += 1;
  return { supermarket: 'new-world', productId: `P${counter}`, name, packSize, priceCents, currency: 'NZD', sponsored: false, ...extra };
}
const ids = (list: { productId: string }[]) => list.map((p) => p.productId);

describe('name bands (BR2.2)', () => {
  it('band 1 is the same name, ignoring case, repeated spaces and a trailing plural s', () => {
    expect(nameBand('Free Range  Eggs', 'free range egg')).toBe(1);
    expect(nameBand('milk', 'MILK')).toBe(1);
  });

  it('band 2 has every word of the item, band 3 some, band 0 none', () => {
    expect(nameBand('whole milk', 'Anchor Blue Top Whole Milk 2 L')).toBe(2);
    expect(nameBand('whole milk', 'Anchor Milk Powder')).toBe(3);
    expect(nameBand('whole milk', 'Sourdough Bread')).toBe(0);
  });
});

describe('ranking', () => {
  it('drops sponsored products and returns only non-sponsored ones', () => {
    const ranked = rankProducts([make('Milk', '2 L', 100, { sponsored: true }), make('Milk', '2 L', 500)], { itemName: 'milk' });
    expect(ranked).toHaveLength(1);
    expect(ranked[0].sponsored).toBe(false);
    expect(ranked[0].priceCents).toBe(500);
  });

  it('puts a lower name band first, then pack, then price', () => {
    const exact = make('Whole Milk', '2 L', 900);
    const contains = make('Anchor Blue Top Whole Milk', '2 L', 300);
    const some = make('Milk Powder', '2 L', 100);
    const ranked = rankProducts([some, contains, exact], { itemName: 'whole milk' });
    expect(ids(ranked)).toEqual([exact.productId, contains.productId, some.productId]);
  });

  it('milk in 1, 2 and 3 L asked for 2 L suggests the 2 L pack', () => {
    const one = make('Milk', '1 L', 300);
    const two = make('Milk', '2 L', 600);
    const three = make('Milk', '3 L', 800);
    expect(ids(rankProducts([one, three, two], { itemName: 'milk', quantity: 2, unit: 'L' }))[0]).toBe(two.productId);
  });

  it('600 mL asked of 500 mL and 1 L picks 500 mL; 2 kg of flour of 1.5 kg and 3 kg picks 1.5 kg', () => {
    const half = make('Cream', '500 mL', 400);
    const litre = make('Cream', '1 L', 700);
    expect(ids(rankProducts([litre, half], { itemName: 'cream', quantity: 600, unit: 'mL' }))[0]).toBe(half.productId);
    const small = make('Flour', '1.5 kg', 500);
    const big = make('Flour', '3 kg', 900);
    expect(ids(rankProducts([big, small], { itemName: 'flour', quantity: 2, unit: 'kg' }))[0]).toBe(small.productId);
  });

  it('2 L asked of 1.5 L and 2.5 L is an exact tie and picks 2.5 L', () => {
    const a = make('Juice', '1.5 L', 300);
    const b = make('Juice', '2.5 L', 500);
    expect(ids(rankProducts([a, b], { itemName: 'juice', quantity: 2, unit: 'L' }))[0]).toBe(b.productId);
  });

  it('a count unit, no quantity or a different family falls back to the most common pack', () => {
    const odd = make('Rice', '5 kg', 100);
    const c1 = make('Rice', '1 kg', 400);
    const c2 = make('Rice', '1 kg', 500);
    expect(ids(rankProducts([odd, c1, c2], { itemName: 'rice', quantity: 2, unit: 'each' }))[0]).toBe(c1.productId);
    expect(ids(rankProducts([odd, c1, c2], { itemName: 'rice' }))[0]).toBe(c1.productId);
    // 2 L asked, packs are weights: not compared, so the most common pack leads.
    expect(ids(rankProducts([odd, c1, c2], { itemName: 'rice', quantity: 2, unit: 'L' }))[0]).toBe(c1.productId);
  });

  it('puts a pack that cannot be compared after one that can', () => {
    const noPack = make('Milk', undefined, 100);
    const withPack = make('Milk', '2 L', 900);
    expect(ids(rankProducts([noPack, withPack], { itemName: 'milk', quantity: 2, unit: 'L' }))).toEqual([withPack.productId, noPack.productId]);
  });

  it('orders by price ascending with null last, and keeps the supermarket order when everything ties', () => {
    const dear = make('Butter', '500 g', 900);
    const cheap = make('Butter', '500 g', 700);
    const unknown = make('Butter', '500 g', null);
    expect(ids(rankProducts([unknown, dear, cheap], { itemName: 'butter', quantity: 500, unit: 'g' }))).toEqual([cheap.productId, dear.productId, unknown.productId]);
    const t1 = make('Butter', '500 g', 700);
    const t2 = make('Butter', '500 g', 700);
    expect(ids(rankProducts([t1, t2], { itemName: 'butter' }))).toEqual([t1.productId, t2.productId]);
  });

  it('cuts to 5, and is the same when ranked twice or when non-tied products are shuffled', () => {
    const list = [1, 2, 3, 4, 5, 6, 7].map((n) => make('Eggs', '12 pack', 1000 + n * 10));
    const first = rankProducts(list, { itemName: 'eggs' });
    expect(first).toHaveLength(MAX_ALTERNATIVES);
    expect(ids(rankProducts(list, { itemName: 'eggs' }))).toEqual(ids(first));
    expect(ids(rankProducts([...list].reverse(), { itemName: 'eggs' }))).toEqual(ids(first));
  });

  it('gives an empty list when no product shares a word', () => {
    expect(rankProducts([make('Sourdough Bread', '700 g', 500)], { itemName: 'milk' })).toEqual([]);
  });
});

describe('simplified name (BR2.5)', () => {
  it('removes bracketed text and notes such as "to taste"', () => {
    expect(simplifyName('salt (fine) to taste')).toBe('salt');
    expect(simplifyName('Olive oil [extra virgin]')).toBe('Olive oil');
    expect(simplifyName('onion, finely chopped')).toBe('onion');
    expect(simplifyName('black   pepper')).toBe('black pepper');
  });
});

describe('searchRanked (BR2.5, BR2.6)', () => {
  it('suggests the first alternative from one search', async () => {
    const hit = make('Milk', '2 L', 500);
    const terms: string[] = [];
    const result = await searchRanked(async (term) => (terms.push(term), ok([hit])), { itemName: 'milk' });
    expect(result).toEqual({ name: 'ok', value: { suggested: { ...hit }, alternatives: [{ ...hit }] } });
    expect(terms).toEqual(['milk']);
  });

  it('searches once more with the simplified name when nothing is usable', async () => {
    const hit = make('Fine Salt', '500 g', 300);
    const terms: string[] = [];
    const result = await searchRanked(
      async (term) => (terms.push(term), ok(term === 'salt' ? [hit] : [])),
      { itemName: 'salt (fine) to taste' },
    );
    expect(terms).toEqual(['salt (fine) to taste', 'salt']);
    expect(result.name === 'ok' && result.value.suggested?.productId).toBe(hit.productId);
  });

  it('suggests nothing and raises no error when the second search finds nothing too', async () => {
    const result = await searchRanked(async () => ok([make('Bread', '700 g', 400)]), { itemName: 'salt (fine)' });
    expect(result).toEqual({ name: 'ok', value: { suggested: null, alternatives: [] } });
  });

  it('does not search a second time when the simplified name is the same', async () => {
    let calls = 0;
    await searchRanked(async () => (calls++, ok([])), { itemName: 'milk' });
    expect(calls).toBe(1);
  });

  it('passes a failure of either search straight back', async () => {
    expect(await searchRanked(async () => tooSlow(), { itemName: 'milk' })).toEqual({ name: 'too-slow' });
    let n = 0;
    const second = await searchRanked(async () => (++n === 1 ? ok([]) : changed('bad-shape')), { itemName: 'milk (2 L)' });
    expect(second).toEqual({ name: 'changed', detail: 'bad-shape' });
  });
});
