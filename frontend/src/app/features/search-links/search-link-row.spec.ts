import { TestBed } from '@angular/core/testing';
import { SearchLinkRow } from './search-link-row';

const LINK = 'https://www.newworld.co.nz/shop/search?q=Milk';

async function setup(inputs: { text?: string; link?: string | null; itemName?: string } = {}) {
  const fixture = TestBed.createComponent(SearchLinkRow);
  const all = { text: 'Milk 2 l', link: LINK, supermarketLabel: 'New World', itemName: 'Milk', ...inputs };
  for (const [name, value] of Object.entries(all)) fixture.componentRef.setInput(name, value);
  await fixture.whenStable();
  const el = fixture.nativeElement as HTMLElement;
  return { el, anchor: el.querySelector<HTMLAnchorElement>('[data-testid="search-link"]') };
}

describe('SearchLinkRow', () => {
  it('shows the item and a Search link to the address it was given', async () => {
    const { el, anchor } = await setup();
    expect(el.querySelector('[data-testid="search-row-text"]')?.textContent).toBe('Milk 2 l');
    expect(anchor?.textContent?.trim()).toBe('Search');
    expect(anchor?.getAttribute('href')).toBe(LINK);
  });

  it('opens in a new tab with no opener and no referrer (NFR3.4)', async () => {
    const { anchor } = await setup();
    expect(anchor?.getAttribute('target')).toBe('_blank');
    expect(anchor?.getAttribute('rel')).toBe('noopener noreferrer');
  });

  it('names what the link opens (NFR7.2)', async () => {
    const { anchor } = await setup();
    expect(anchor?.getAttribute('aria-label')).toBe('Search New World for Milk (opens in a new tab)');
  });

  it('says it cannot search when there is no link, and offers none', async () => {
    const { el, anchor } = await setup({ link: null });
    expect(anchor).toBeNull();
    expect(el.textContent).toContain("Can't search for this name");
  });

  it('shows a hostile name as text and runs nothing (NFR3.5, D4)', async () => {
    const name = '<img src=x onerror="boom()"><script>boom()</script>';
    const { el, anchor } = await setup({ text: name, itemName: name });
    expect(el.querySelector('[data-testid="search-row-text"]')?.textContent).toBe(name);
    expect(el.querySelector('img, script')).toBeNull();
    expect(anchor?.getAttribute('aria-label')).toBe(`Search New World for ${name} (opens in a new tab)`);
  });

  it('keeps the whole of a long name in the page for a screen reader', async () => {
    const name = 'x'.repeat(400);
    const { el } = await setup({ text: name, itemName: name });
    expect(el.querySelector('[data-testid="search-row-text"]')?.textContent).toBe(name);
  });
});
