import { buildSearchLink } from '@nabbit/supermarket-kit/src/link';
import type * as Link from '@nabbit/supermarket-kit/src/link';
import { SUPERMARKET_CHOICES, buildRows, itemsToShop, parseSupermarket, screenState } from './search-links';
import { anItem, manyItems } from './testing/search-links-fakes';

jest.mock('@nabbit/supermarket-kit/src/link', () => {
  const actual = jest.requireActual<typeof Link>('@nabbit/supermarket-kit/src/link');
  return { ...actual, buildSearchLink: jest.fn(actual.buildSearchLink) };
});

const builder = jest.mocked(buildSearchLink);

const NEW_WORLD = 'https://www.newworld.co.nz/shop/search?q=';
const PAKNSAVE = 'https://www.paknsave.co.nz/shop/search?q=';

describe('parseSupermarket', () => {
  it('accepts exactly the two known ids', () => {
    expect(parseSupermarket('new-world')).toBe('new-world');
    expect(parseSupermarket('paknsave')).toBe('paknsave');
  });

  it.each([null, undefined, '', 'New-World', ' paknsave', 'woolworths', '__proto__', ['paknsave']])(
    'treats %p as none chosen (NFR3.7)',
    (value) => {
      expect(parseSupermarket(value)).toBeNull();
    },
  );
});

describe('itemsToShop', () => {
  it('keeps unchecked items in stored order and counts the checked ones left out', () => {
    const items = [anItem('b'), anItem('a', { checked: true }), anItem('c'), anItem('d', { checked: true })];
    const result = itemsToShop(items);
    expect(result.items.map((i) => i.name)).toEqual(['b', 'c']);
    expect(result.checkedCount).toBe(2);
  });
});

describe('screenState', () => {
  const some = [anItem('Milk')];
  const done = [anItem('Milk', { checked: true })];

  it.each([
    ['loading', some, 'paknsave', 'loading'],
    ['failed', some, 'paknsave', 'load-failed'],
    ['not-found', some, 'paknsave', 'not-found'],
    ['loaded', [], null, 'empty'],
    ['loaded', done, 'new-world', 'all-checked'],
    ['loaded', some, null, 'choose'],
    ['loaded', some, 'new-world', 'links'],
  ] as const)('%s with %j and supermarket %s is %s', (load, items, supermarket, state) => {
    expect(screenState(load, items, supermarket)).toBe(state);
  });
});

describe('buildRows', () => {
  beforeEach(() => builder.mockClear());

  it('shows the item as the list does and links only the trimmed name (D2, NFR3.2)', () => {
    const item = anItem('  Flour ', { id: 'f', quantity: 480, unit: 'ml', tags: ['Baking'], category: 'Pantry' });
    const [row] = buildRows('new-world', [item]);
    expect(row).toEqual({ itemId: 'f', name: '  Flour ', text: '  Flour  480 ml', link: `${NEW_WORLD}Flour` });
  });

  it('encodes quotes, ampersands, spaces and non-English letters exactly (AC6.2.2, NFR3.3)', () => {
    const rows = buildRows('paknsave', [anItem('Mac & cheese "family"'), anItem('Crème fraîche 牛乳')]);
    expect(rows.map((r) => r.link)).toEqual([
      `${PAKNSAVE}Mac%20%26%20cheese%20%22family%22`,
      `${PAKNSAVE}Cr%C3%A8me%20fra%C3%AEche%20%E7%89%9B%E4%B9%B3`,
    ]);
  });

  it('gives no link for a name that cannot be searched, without stopping the other rows', () => {
    const rows = buildRows('new-world', [anItem('   '), anItem('\uD800'), anItem('Milk')]);
    expect(rows.map((r) => r.link)).toEqual([null, null, `${NEW_WORLD}Milk`]);
  });

  it('keeps two rows for two items of the same name', () => {
    const rows = buildRows('new-world', [anItem('Milk', { id: 'a' }), anItem('Milk', { id: 'b' })]);
    expect(rows.map((r) => r.itemId)).toEqual(['a', 'b']);
  });

  it('gives no link for a supermarket that is not one of the two', () => {
    const rows = buildRows('woolworths' as never, [anItem('Milk')]);
    expect(rows[0].link).toBeNull();
  });

  it('builds 500 rows with one builder call each, and 500 more on a switch (NFR1.3)', () => {
    const items = manyItems(500);
    expect(buildRows('new-world', items)).toHaveLength(500);
    expect(builder).toHaveBeenCalledTimes(500);
    buildRows('paknsave', items);
    expect(builder).toHaveBeenCalledTimes(1000);
  });
});

describe('SUPERMARKET_CHOICES', () => {
  it('lists New World then Pak’nSave, each a known id', () => {
    expect(SUPERMARKET_CHOICES).toEqual([
      { id: 'new-world', label: 'New World' },
      { id: 'paknsave', label: "Pak'nSave" },
    ]);
  });
});
