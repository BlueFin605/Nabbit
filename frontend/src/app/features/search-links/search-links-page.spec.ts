import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { buildSearchLink } from '@nabbit/supermarket-kit/src/link';
import type * as Link from '@nabbit/supermarket-kit/src/link';
import { ApiClient } from '../../core/api/api-client';
import { PLATFORM } from '../../core/native/native-tokens';
import { LAST_LIST_KEY } from '../lists/list-target';
import { READ_LIMIT_MS } from './list-read';
import { LIST_READ_CLOCK, SearchLinksPage } from './search-links-page';
import { FakeClock, FakeListApi, aList, anItem, manyItems } from './testing/search-links-fakes';

jest.mock('@nabbit/supermarket-kit/src/link', () => {
  const actual = jest.requireActual<typeof Link>('@nabbit/supermarket-kit/src/link');
  return { ...actual, buildSearchLink: jest.fn(actual.buildSearchLink) };
});

@Component({ template: '' })
class Elsewhere {}

async function open(url = '/lists/L1/shop', { isNativeApp = false } = {}) {
  const api = new FakeListApi();
  const clock = new FakeClock();
  TestBed.configureTestingModule({
    providers: [
      provideRouter(
        [
          { path: 'lists/:listId/shop', component: SearchLinksPage },
          { path: 'lists', component: Elsewhere },
          { path: 'android', component: Elsewhere },
        ],
        withComponentInputBinding(),
      ),
      { provide: ApiClient, useValue: { getList: api.getList } },
      { provide: LIST_READ_CLOCK, useValue: clock },
      { provide: PLATFORM, useValue: { isNativeApp, nativeVersion: '' } },
    ],
  });
  const harness = await RouterTestingHarness.create();
  await harness.navigateByUrl(url);
  const el = harness.routeNativeElement!;
  const stable = () => harness.fixture.whenStable();
  const byTestId = (id: string) => el.querySelector<HTMLElement>(`[data-testid="${id}"]`);
  const tap = async (id: string) => {
    byTestId(id)!.click();
    await stable();
  };
  const status = () => byTestId('search-links-status')!.textContent.trim();
  const links = () => [...el.querySelectorAll<HTMLAnchorElement>('[data-testid="search-link"]')];
  const answer = async (...args: Parameters<typeof aList>) => {
    api.answer(aList(...args));
    await stable();
  };
  return { api, clock, harness, el, stable, byTestId, tap, status, links, answer, router: TestBed.inject(Router) };
}

const items = [anItem('Milk', { quantity: 2, unit: 'l' }), anItem('Eggs', { checked: true }), anItem('Mac & cheese "family"')];

describe('SearchLinksPage', () => {
  beforeEach(() => {
    localStorage.clear();
    jest.mocked(buildSearchLink).mockClear();
  });

  it('announces the wait, then asks for a supermarket under one heading with the list name', async () => {
    const page = await open();
    expect(page.status()).toBe('Loading your list...');
    expect(page.byTestId('search-links-status')!.getAttribute('aria-live')).toBe('polite');
    await page.answer(items, { name: 'Weekend <b>shop</b>' });
    expect([...page.el.querySelectorAll('h1')].map((h) => h.textContent)).toEqual(['Shop Weekend <b>shop</b>']);
    expect(page.el.querySelector('b')).toBeNull();
    expect(page.byTestId('supermarket-new-world')).not.toBeNull();
    expect(page.links()).toEqual([]);
    expect(page.status()).toBe('1 checked item is not shown');
    expect(page.api.calls).toEqual(['L1']);
  });

  it('choosing shows a link per unchecked item and rewrites the address without reading again (NFR1.2)', async () => {
    const page = await open();
    await page.answer(items);
    const navigate = jest.spyOn(page.router, 'navigate');
    await page.tap('supermarket-new-world');
    expect(page.router.url).toBe('/lists/L1/shop?supermarket=new-world');
    expect(navigate.mock.calls[0][1]).toEqual(expect.objectContaining({ replaceUrl: true }));
    expect(page.links().map((a) => a.getAttribute('href'))).toEqual([
      'https://www.newworld.co.nz/shop/search?q=Milk',
      'https://www.newworld.co.nz/shop/search?q=Mac%20%26%20cheese%20%22family%22',
    ]);
    expect(page.links().every((a) => a.rel === 'noopener noreferrer' && a.target === '_blank')).toBe(true);
    expect(page.el.textContent).toContain('Milk 2 l');

    await page.tap('supermarket-new-world');
    await page.tap('supermarket-paknsave');
    expect(page.links()[0].getAttribute('href')).toBe('https://www.paknsave.co.nz/shop/search?q=Milk');
    expect(page.links()[0].getAttribute('aria-label')).toBe("Search Pak'nSave for Milk (opens in a new tab)");
    expect(page.api.calls).toEqual(['L1']);
  });

  it('opens with the supermarket in the address and ignores an unknown one', async () => {
    const page = await open('/lists/L1/shop?supermarket=paknsave');
    await page.answer(items);
    expect(page.links()).toHaveLength(2);
    await page.harness.navigateByUrl('/lists/L1/shop?supermarket=evil%3Cscript%3E');
    expect(page.links()).toEqual([]);
    expect(page.byTestId('supermarket-paknsave')!.getAttribute('aria-pressed')).toBe('false');
    expect(page.el.textContent).not.toContain('evil');
  });

  it.each([
    ['an empty list', [], 'This list is empty'],
    ['a list all checked off', [anItem('Eggs', { checked: true })], 'Everything on this list is checked off'],
  ])('says so for %s and offers Back to list, with no choice or links', async (_name, listItems, message) => {
    const page = await open('/lists/L1/shop?supermarket=new-world');
    await page.answer(listItems);
    expect(page.status()).toBe(message);
    expect(page.byTestId('back-to-list')).not.toBeNull();
    expect(page.byTestId('supermarket-new-world')).toBeNull();
    expect(page.byTestId('get-the-app')).toBeNull();
    expect(page.links()).toEqual([]);
  });

  it('gives up after 10 seconds and reads again once on Try again (NFR1.1, NFR9.1)', async () => {
    const page = await open();
    page.clock.advance(READ_LIMIT_MS);
    await page.stable();
    expect(page.status()).toBe("We couldn't load this list");
    expect(page.byTestId('back-to-lists')).not.toBeNull();
    const retry = page.byTestId('search-links-retry')!;
    retry.click();
    retry.click();
    await page.stable();
    expect(page.status()).toBe('Loading your list...');
    expect(page.api.calls).toEqual(['L1', 'L1']);
  });

  it("says it couldn't find the list on a 404 and does not remember it (NFR10.1)", async () => {
    const page = await open();
    page.api.fail(404);
    await page.stable();
    expect(page.status()).toBe("We couldn't find this list");
    expect(page.byTestId('search-links-retry')).toBeNull();
    await page.tap('back-to-lists');
    expect(page.router.url).toBe('/lists');
    expect(localStorage.getItem(LAST_LIST_KEY)).toBeNull();
  });

  it.each(['back-to-list', 'search-links-back'])('%s remembers this list and goes to the lists screen', async (id) => {
    const page = await open('/lists/L7/shop');
    await page.answer(items);
    await page.tap(id);
    expect(localStorage.getItem(LAST_LIST_KEY)).toBe('L7');
    expect(localStorage).toHaveLength(1);
    expect(page.router.url).toBe('/lists');
  });

  it('offers Get the app on the web, leading to the download page (AC6.2.3)', async () => {
    const page = await open();
    await page.answer(items);
    expect(page.byTestId('get-the-app')!.getAttribute('href')).toBe('/android');
    await page.tap('supermarket-new-world');
    await page.tap('get-the-app');
    expect(page.router.url).toBe('/android');
  });

  it('never offers Get the app inside the app', async () => {
    const page = await open('/lists/L1/shop?supermarket=new-world', { isNativeApp: true });
    await page.answer(items);
    expect(page.links()).toHaveLength(2);
    expect(page.byTestId('get-the-app-note')).toBeNull();
  });

  it('reads the new list when the address changes and drops the old answer (D1)', async () => {
    const page = await open();
    await page.harness.navigateByUrl('/lists/L2/shop');
    expect(page.api.calls).toEqual(['L1', 'L2']);
    expect(page.api.reads[0].dropped).toBe(true);
    page.api.answer(aList(items, { name: 'Old' }), 0);
    await page.stable();
    expect(page.status()).toBe('Loading your list...');
  });

  it('builds 500 links once per supermarket chosen and none on a redraw (NFR1.3)', async () => {
    const builder = jest.mocked(buildSearchLink);
    const page = await open('/lists/L1/shop?supermarket=new-world');
    await page.answer(manyItems(500));
    expect(page.links()).toHaveLength(500);
    expect(builder).toHaveBeenCalledTimes(500);
    page.harness.detectChanges();
    await page.harness.navigateByUrl('/lists/L1/shop?supermarket=new-world');
    expect(builder).toHaveBeenCalledTimes(500);
    await page.tap('supermarket-paknsave');
    expect(builder).toHaveBeenCalledTimes(1000);
  });

  it('reads in the order title, choice, rows, note, with no positive tab order (NFR7.4)', async () => {
    const page = await open('/lists/L1/shop?supermarket=new-world');
    await page.answer(items);
    const order = [...page.el.querySelectorAll('h1, [data-testid="supermarket-new-world"], [data-testid="search-link"], [data-testid="get-the-app"]')];
    expect(order.map((e) => e.getAttribute('data-testid') ?? 'h1')).toEqual([
      'h1',
      'supermarket-new-world',
      'search-link',
      'search-link',
      'get-the-app',
    ]);
    expect(page.el.querySelector('[tabindex]')).toBeNull();
  });
});
