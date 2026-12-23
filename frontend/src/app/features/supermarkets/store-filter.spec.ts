import { filterStores } from './store-filter';

const stores = [
  { storeId: '1', storeName: 'New World Metro' },
  { storeId: '2', storeName: 'Pak n Save Lincoln' },
  { storeId: '3', storeName: 'NewWorld Ōtāhuhu' },
];

describe('filterStores', () => {
  it('returns every store for empty or blank text', () => {
    expect(filterStores(stores, '')).toEqual(stores);
    expect(filterStores(stores, '   ')).toEqual(stores);
  });

  it('ignores case', () => {
    expect(filterStores(stores, 'LINCOLN').map((s) => s.storeId)).toEqual(['2']);
  });

  it('ignores spacing on both sides', () => {
    expect(filterStores(stores, 'newworld').map((s) => s.storeId)).toEqual(['1', '3']);
    expect(filterStores(stores, ' new  world ').map((s) => s.storeId)).toEqual(['1', '3']);
  });

  it('returns an empty list when nothing matches and does not change the input', () => {
    const copy = [...stores];
    expect(filterStores(stores, 'zzz')).toEqual([]);
    expect(stores).toEqual(copy);
  });

  it('matches the name only, not the id', () => {
    expect(filterStores(stores, '2')).toEqual([]);
  });
});
