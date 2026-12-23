import { product } from './testing/send-fakes';
import type { WriteAnswer } from './send-port';
import { itemCounts, recordInput, resultKind, savedItems, type SendEntry } from './write-result';

const answer = (a: Partial<WriteAnswer>): WriteAnswer => ({ outcome: 'ok', itemsSaved: 0, ...a });

const entries: SendEntry[] = [
  { product: product('a'), items: [{ itemId: '1', name: 'Milk' }, { itemId: '2', name: 'Trim milk' }] },
  { product: product('b'), items: [{ itemId: '3', name: 'Flour' }] },
];
const leftOff = [{ itemId: '4', name: 'Salt (to taste)' }];

describe('resultKind (the result table, in order)', () => {
  it('list-gone wins over everything else', () => {
    expect(resultKind(answer({ outcome: 'list-gone', listUnknown: true, savedListRef: 'r' }), 2)).toBe('list-gone');
  });

  it('listUnknown is Unknown, even when the answer says ok', () => {
    expect(resultKind(answer({ listUnknown: true, itemsSaved: 2 }), 2)).toBe('unknown');
    expect(resultKind(answer({ outcome: 'too-slow', listUnknown: true }), 2)).toBe('unknown');
  });

  it('ok with every product saved is All saved (D6)', () => {
    expect(resultKind(answer({ itemsSaved: 2, savedListRef: 'r' }), 2)).toBe('all-saved');
  });

  it('ok with fewer saved is Part saved, also when nothing was saved', () => {
    expect(resultKind(answer({ itemsSaved: 1, savedListRef: 'r' }), 2)).toBe('part-saved');
    expect(resultKind(answer({ itemsSaved: 0 }), 2)).toBe('part-saved');
  });

  it('a failure with a saved list reference after writing began is Part saved', () => {
    expect(resultKind(answer({ outcome: 'unreachable', savedListRef: 'r', writeStarted: true }), 2)).toBe('part-saved');
  });

  it('a failure without a reference after writing began is Unknown', () => {
    expect(resultKind(answer({ outcome: 'too-slow', writeStarted: true }), 2)).toBe('unknown');
  });

  it('a failure before writing began is Nothing begun, with or without a reference', () => {
    expect(resultKind(answer({ outcome: 'signed-out' }), 2)).toBe('nothing-begun');
    expect(resultKind(answer({ outcome: 'changed', savedListRef: 'r' }), 2)).toBe('nothing-begun');
    expect(resultKind(answer({ outcome: 'rate-limited', savedListRef: 'r', writeStarted: false }), 2)).toBe('nothing-begun');
  });
});

describe('counts and record contents', () => {
  it('counts list items, not products: two items sharing a product both count', () => {
    expect(itemCounts(entries, 1)).toEqual({ saved: 2, total: 3 });
    expect(itemCounts(entries, 2)).toEqual({ saved: 3, total: 3 });
  });

  it('keeps the saved count inside the products given', () => {
    expect(itemCounts(entries, 9)).toEqual({ saved: 3, total: 3 });
    expect(itemCounts(entries, -1)).toEqual({ saved: 0, total: 3 });
    expect(savedItems(entries, 0)).toEqual([]);
  });

  it('records every saved item as sent and the other unchecked items as left off', () => {
    expect(recordInput('new-world', 'ref-1', entries, leftOff, 2)).toEqual({
      supermarket: 'new-world',
      savedListRef: 'ref-1',
      itemsSent: ['1', '2', '3'],
      itemsLeftOff: [{ itemId: '4', name: 'Salt (to taste)' }],
    });
  });

  it('records the items of unsaved products as left off', () => {
    const record = recordInput('paknsave', null, entries, leftOff, 1);
    expect(record.itemsSent).toEqual(['1', '2']);
    expect(record.itemsLeftOff).toEqual([
      { itemId: '4', name: 'Salt (to taste)' },
      { itemId: '3', name: 'Flour' },
    ]);
    expect(record.savedListRef).toBeNull();
  });
});
