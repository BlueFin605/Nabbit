import { describe, expect, it } from 'vitest';
import {
  addTogether,
  canAddTogether,
  findDuplicate,
  notSentItemIds,
  resolveItemFields,
  type ListItem,
} from '../src';

// NFR1.4: the pure item rules on a 500-item list run in under 50 ms (median of 20 runs) on a developer machine.
const SIZE = 500;
const RUNS = 20;
const LIMIT_MS = 50;

const items: ListItem[] = Array.from({ length: SIZE }, (_, i) => ({
  id: `id-${i}`,
  name: `Item  number ${i}`,
  category: 'Other',
  checked: false,
  quantity: i + 1,
  unit: 'ml',
  tags: ['Baking', 'Party'],
}));
const leftOff = items.map((i) => ({ itemId: i.id, name: i.name }));
// A whole-list save: each item comes back from the app, half without the new fields (an older app).
const incoming = items.map((i, n) => (n % 2 === 0 ? {} : { quantity: n + 2, unit: 'litre', tags: [' Fresh ', 'fresh', 'Bulk'] }));

function median(run: () => void): number {
  const times = Array.from({ length: RUNS }, () => {
    const start = performance.now();
    run();
    return performance.now() - start;
  }).sort((a, b) => a - b);
  return (times[RUNS / 2 - 1]! + times[RUNS / 2]!) / 2;
}

describe('item rules timing on a 500-item list (NFR1.4)', () => {
  it('checks, duplicate match, Add together, keep-or-clear merge and Not sent run in under 50 ms', () => {
    let merged = 0;
    let marked = 0;
    let sum: number | undefined;
    const ms = median(() => {
      // Quantity and tag checks, and the keep-or-clear merge, for every item of a whole-list save.
      const byId = new Map(items.map((i) => [i.id, i]));
      merged = items.filter((i, n) => resolveItemFields(byId.get(i.id)!, incoming[n]!).ok).length;
      // Duplicate matching against the whole list (the last item is the worst case), then Add together.
      const dup = findDuplicate(items, `item number ${SIZE - 1}`)!;
      const add = { quantity: 5, unit: 'ml' as const };
      const added = canAddTogether(dup, add) ? addTogether(dup, add) : undefined;
      sum = added?.ok ? added.value : undefined;
      marked = notSentItemIds(leftOff, items).length;
    });
    expect({ merged, marked, sum }).toEqual({ merged: SIZE, marked: SIZE, sum: SIZE + 5 });
    expect(ms).toBeLessThan(LIMIT_MS);
  });

  it('matches the largest batch add (500 names) against a 500-item list in under 50 ms', () => {
    const names = items.map((i) => i.name.toUpperCase());
    let found = 0;
    const ms = median(() => {
      found = names.filter((n) => findDuplicate(items, n) !== undefined).length;
    });
    expect(found).toBe(SIZE);
    expect(ms).toBeLessThan(LIMIT_MS);
  });
});
