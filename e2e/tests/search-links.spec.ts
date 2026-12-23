import { expect, test } from '../fixtures/api';
import type { Page } from '@playwright/test';

/** Run `action` and wait for the add it starts to be saved, so the next screen reads the server's row. */
async function saved(page: Page, action: () => Promise<void>) {
  const response = page.waitForResponse(
    (r) => r.request().method() === 'POST' && /\/lists\/[^/]+\/items$/.test(new URL(r.url()).pathname),
  );
  await action();
  const res = await response;
  expect(res.ok(), `${res.url()} -> ${res.status()}`).toBeTruthy();
  await res.finished();
}

// AC6.2.1 to AC6.2.3 on the web. Search links are only read, never followed: no test visits a supermarket.
test.describe('search links for a shopping list', () => {
  test('Shop this list, choose a supermarket, check each link, go back, and Get the app', async ({ page, api }) => {
    await api.reset(); // the test starts with a cleared account
    await page.goto('/lists');
    const quickAdd = page.locator('input.quick-add');
    await expect(quickAdd).toBeVisible();
    await expect(page.getByTestId('shop-this-list')).toBeDisabled();
    for (const name of ['Milk', 'Mac & cheese "family"']) {
      await quickAdd.fill(name);
      await saved(page, () => quickAdd.press('Enter'));
      await expect(page.locator('button.item', { hasText: name })).toBeVisible();
    }

    await page.getByTestId('shop-this-list').click();
    await expect(page).toHaveURL(/\/lists\/[^/]+\/shop$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Shop Shopping' })).toBeVisible();
    await expect(page.getByTestId('search-link')).toHaveCount(0);

    await page.getByTestId('supermarket-new-world').click();
    await expect(page).toHaveURL(/\/shop\?supermarket=new-world$/);
    const links = page.getByTestId('search-link');
    await expect(links).toHaveCount(2);
    await expect(page.getByRole('link', { name: 'Search New World for Milk (opens in a new tab)' })).toHaveAttribute(
      'href',
      'https://www.newworld.co.nz/shop/search?q=Milk',
    );
    await expect(page.getByRole('link', { name: /Mac & cheese/ })).toHaveAttribute(
      'href',
      'https://www.newworld.co.nz/shop/search?q=Mac%20%26%20cheese%20%22family%22',
    );
    await expect(links.first()).toHaveAttribute('rel', 'noopener noreferrer');

    await page.getByTestId('back-to-list').click();
    await expect(page).toHaveURL(/\/lists$/);
    await expect(page.locator('button.item')).toHaveCount(2);

    await page.getByTestId('shop-this-list').click();
    await page.getByTestId('get-the-app').click();
    await expect(page).toHaveURL(/\/android$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Get Nabbit for Android' })).toBeVisible();
  });
});
