import { describe, expect, it } from 'vitest';
import { SEARCH_ADDRESS, buildSearchLink } from '../src/link';

function searchText(link: string): string | null {
  return new URL(link).searchParams.get('q');
}

describe('search link builder (BR5.1)', () => {
  it('starts with the fixed search address for each supermarket', () => {
    expect(buildSearchLink('new-world', 'milk').startsWith(SEARCH_ADDRESS['new-world'])).toBe(true);
    expect(buildSearchLink('paknsave', 'milk').startsWith(SEARCH_ADDRESS['paknsave'])).toBe(true);
    expect(SEARCH_ADDRESS['new-world']).toMatch(/^https:\/\/www\.newworld\.co\.nz\//);
    expect(SEARCH_ADDRESS['paknsave']).toMatch(/^https:\/\/www\.paknsave\.co\.nz\//);
  });

  it('trims outer spaces and puts the name in the search text', () => {
    expect(searchText(buildSearchLink('new-world', '   free range eggs  '))).toBe('free range eggs');
  });

  it('round-trips names with spaces, quotes, symbols and non-English letters', () => {
    for (const name of ['whole milk', `Mum's "best" jam`, 'salt & pepper', '100% juice + pulp', 'pāua', 'crème fraîche', 'sushi 寿司', 'a/b?c=d#e', 'x%20y']) {
      for (const shop of ['new-world', 'paknsave'] as const) {
        expect(searchText(buildSearchLink(shop, name))).toBe(name);
      }
    }
  });

  it('leaves the address itself unchanged by whatever the name holds', () => {
    const link = buildSearchLink('paknsave', 'a&host=evil.example/#x');
    expect(new URL(link).origin).toBe(new URL(SEARCH_ADDRESS['paknsave']).origin);
    expect(new URL(link).searchParams.getAll('q')).toEqual(['a&host=evil.example/#x']);
  });

  it('makes no request, being a plain function of its inputs', () => {
    expect(buildSearchLink('new-world', 'milk')).toBe(buildSearchLink('new-world', 'milk'));
  });

  it('throws on a wrong call: an empty or blank name, an unknown supermarket', () => {
    expect(() => buildSearchLink('new-world', '')).toThrow();
    expect(() => buildSearchLink('new-world', '   ')).toThrow();
    expect(() => buildSearchLink('countdown' as never, 'milk')).toThrow();
    expect(() => buildSearchLink('paknsave', '\ud800')).toThrow();
  });
});
