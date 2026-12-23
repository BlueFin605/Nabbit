import { describe, expect, it } from 'vitest';
import {
  MAX_QUANTITY,
  addTogether,
  canAddTogether,
  findDuplicate,
  itemDisplayText,
  itemKey,
  notSentItemIds,
  parseQuantity,
  parseTags,
  parseUnit,
  resolveItemFields,
  type ListItem,
} from '../src/index';

const item = (over: Partial<ListItem> & { name: string }): ListItem => ({
  id: over.name,
  category: 'Other',
  checked: false,
  ...over,
});

describe('parseQuantity (BR1.1)', () => {
  it.each([1, 0.5, 480, MAX_QUANTITY])('accepts %s', (q) => {
    expect(parseQuantity(q)).toEqual({ ok: true, value: q });
  });
  it.each([0, -1, MAX_QUANTITY + 1, Number.NaN, Infinity, '6', true, {}])('refuses %s', (q) => {
    expect(parseQuantity(q).ok).toBe(false);
  });
});

describe('parseUnit (BR1.2)', () => {
  it('reads spellings as the standard unit', () => {
    expect(parseUnit('litre')).toEqual({ ok: true, value: 'l' });
    expect(parseUnit('Kilos')).toEqual({ ok: true, value: 'kg' });
    expect(parseUnit('teaspoon')).toEqual({ ok: true, value: 'tsp' });
    expect(parseUnit('piece')).toEqual({ ok: true, value: 'piece' });
  });
  it('refuses an unknown word, an empty string and a non-string', () => {
    expect(parseUnit('furlong').ok).toBe(false);
    expect(parseUnit('').ok).toBe(false);
    expect(parseUnit(3).ok).toBe(false);
  });
});

describe('parseTags (BR4.1)', () => {
  it('trims, keeps first-typed case and drops case duplicates', () => {
    expect(parseTags([' Party ', 'party', 'Quick'])).toEqual({ ok: true, value: ['Party', 'Quick'] });
  });
  it('refuses an empty tag, a 31 character tag and a non-string', () => {
    expect(parseTags(['  ']).ok).toBe(false);
    expect(parseTags(['x'.repeat(31)]).ok).toBe(false);
    expect(parseTags(['x'.repeat(30)]).ok).toBe(true);
    expect(parseTags([4]).ok).toBe(false);
  });
  it('refuses a sixth tag but counts case duplicates once', () => {
    expect(parseTags(['a', 'b', 'c', 'd', 'e', 'f']).ok).toBe(false);
    expect(parseTags(['a', 'b', 'c', 'd', 'e', 'E']).ok).toBe(true);
  });
  it('refuses a value that is not an array', () => {
    expect(parseTags('party').ok).toBe(false);
  });
});

describe('resolveItemFields (BR1.3, BR3.1, BR3.3, NFR9.7)', () => {
  it('leaves an item with none of the new fields alone (BR1.3)', () => {
    expect(resolveItemFields({}, {})).toEqual({ ok: true, value: {} });
  });
  it('keeps stored fields when the incoming ones are absent (older app save)', () => {
    const stored = { quantity: 2, unit: 'kg' as const, tags: ['party'] };
    expect(resolveItemFields(stored, {})).toEqual({ ok: true, value: stored });
  });
  it('clears with null and with an empty tag list', () => {
    const stored = { quantity: 2, unit: 'kg' as const, tags: ['party'] };
    expect(resolveItemFields(stored, { tags: [] })).toEqual({ ok: true, value: { quantity: 2, unit: 'kg' } });
    expect(resolveItemFields(stored, { tags: null })).toEqual({ ok: true, value: { quantity: 2, unit: 'kg' } });
  });
  it('clearing the quantity clears the unit with it', () => {
    expect(resolveItemFields({ quantity: 2, unit: 'kg' }, { quantity: null })).toEqual({ ok: true, value: {} });
  });
  it('sets values after validating them and reads the unit spelling', () => {
    expect(resolveItemFields({}, { quantity: 1.5, unit: 'litres', tags: ['A'] })).toEqual({
      ok: true,
      value: { quantity: 1.5, unit: 'l', tags: ['A'] },
    });
  });
  it('refuses a unit with no quantity, in the request or left by a clear', () => {
    expect(resolveItemFields({}, { unit: 'kg' }).ok).toBe(false);
    expect(resolveItemFields({ quantity: 2, unit: 'kg' }, { quantity: null, unit: 'kg' }).ok).toBe(false);
  });
  it('refuses a bad quantity, an unknown unit and a sixth tag', () => {
    expect(resolveItemFields({}, { quantity: 0 }).ok).toBe(false);
    expect(resolveItemFields({}, { quantity: 1, unit: 'furlong' }).ok).toBe(false);
    expect(resolveItemFields({}, { tags: ['a', 'b', 'c', 'd', 'e', 'f'] }).ok).toBe(false);
  });
});

describe('itemDisplayText (BR1.4)', () => {
  it('writes name, quantity and unit', () => {
    expect(itemDisplayText(item({ name: 'Flour', quantity: 480, unit: 'ml' }))).toBe('Flour 480 ml');
  });
  it('writes name and quantity when there is no unit', () => {
    expect(itemDisplayText(item({ name: 'Eggs', quantity: 6 }))).toBe('Eggs 6');
  });
  it('writes the name only when there is no quantity', () => {
    expect(itemDisplayText(item({ name: 'Salt' }))).toBe('Salt');
  });
  it('writes amounts the way recipes do (fractions, plurals)', () => {
    expect(itemDisplayText(item({ name: 'Milk', quantity: 1.5, unit: 'cup' }))).toBe('Milk 1½ cups');
  });
  it('writes a very small teaspoon amount as a plain number', () => {
    expect(itemDisplayText(item({ name: 'Salt', quantity: 0.1, unit: 'tsp' }))).toBe('Salt 0.1 tsp');
  });
});

describe('itemKey (BR5.1)', () => {
  it('trims, collapses spaces and ignores case', () => {
    expect(itemKey('  Whole   MILK ')).toBe('whole milk');
  });
});

describe('duplicates (BR2.1, BR2.2)', () => {
  const items = [
    item({ name: 'Flour', quantity: 100, unit: 'g' }),
    item({ name: 'Milk', checked: true }),
    item({ name: 'Rice' }),
  ];
  it('finds an unchecked item ignoring case and spacing', () => {
    expect(findDuplicate(items, '  flour ')?.id).toBe('Flour');
  });
  it('does not match a checked item', () => {
    expect(findDuplicate(items, 'milk')).toBeUndefined();
  });
  it('allows Add together for the same unit or both without a unit', () => {
    expect(canAddTogether({ quantity: 1, unit: 'g' }, { quantity: 2, unit: 'g' })).toBe(true);
    expect(canAddTogether({ quantity: 1 }, { quantity: 2 })).toBe(true);
  });
  it('refuses Add together for unlike units or a missing quantity', () => {
    expect(canAddTogether({ quantity: 1, unit: 'g' }, { quantity: 2, unit: 'kg' })).toBe(false);
    expect(canAddTogether({ quantity: 1, unit: 'g' }, { quantity: 2 })).toBe(false);
    expect(canAddTogether({}, { quantity: 2 })).toBe(false);
    expect(canAddTogether({ quantity: 1 }, {})).toBe(false);
  });
  it('sums quantities and re-checks the ceiling', () => {
    expect(addTogether({ quantity: 0.1 }, { quantity: 0.2 })).toEqual({ ok: true, value: 0.3 });
    expect(addTogether({ quantity: MAX_QUANTITY }, { quantity: 1 }).ok).toBe(false);
    expect(addTogether({ quantity: 1, unit: 'g' }, { quantity: 1, unit: 'kg' }).ok).toBe(false);
  });
});

describe('notSentItemIds (BR6.3)', () => {
  const items = [
    item({ id: 'a', name: 'Bread' }),
    item({ id: 'b', name: 'Eggs', checked: true }),
    item({ id: 'c', name: 'Butter spread' }),
  ];
  it('marks items still present, unchecked and with the same name', () => {
    expect(
      notSentItemIds(
        [
          { itemId: 'a', name: ' bread ' },
          { itemId: 'b', name: 'Eggs' },
          { itemId: 'c', name: 'Butter' },
          { itemId: 'gone', name: 'Jam' },
        ],
        items,
      ),
    ).toEqual(['a']);
  });
  it('answers an empty list when nothing is left off', () => {
    expect(notSentItemIds([], items)).toEqual([]);
  });
});
