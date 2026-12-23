import { expect, test } from '../fixtures/api';
import type { Page } from '@playwright/test';

/** Run `action` and wait for the add it starts to be saved, so the next action sees the server's row. */
async function saved(page: Page, action: () => Promise<void>) {
  const response = page.waitForResponse(
    (r) => r.request().method() === 'POST' && /\/lists\/[^/]+\/items$/.test(new URL(r.url()).pathname),
  );
  await action();
  const res = await response;
  expect(res.ok(), `${res.url()} -> ${res.status()}`).toBeTruthy();
  await res.finished();
}

interface FormItem {
  name: string;
  quantity?: string;
  unit?: string;
  tag?: string;
}

/**
 * Add an item through the item form ("Add with details"). With `asks`, the name is already on the list, so the form
 * gives way to the duplicate ask and nothing is saved until that is answered.
 */
async function addWithDetails(page: Page, item: FormItem, { asks = false } = {}) {
  await page.getByTestId('add-details').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByTestId('item-name').fill(item.name);
  if (item.quantity) await dialog.getByTestId('item-quantity').fill(item.quantity);
  if (item.unit) await dialog.getByTestId('item-unit').fill(item.unit);
  if (item.tag) {
    await dialog.getByTestId('item-tag').fill(item.tag);
    await dialog.getByTestId('add-tag').click();
  }
  if (asks) {
    await dialog.getByTestId('item-save').click();
    await expect(dialog.filter({ has: page.getByTestId('item-name') })).toHaveCount(0);
    return;
  }
  await saved(page, () => dialog.getByTestId('item-save').click());
  await expect(dialog).toHaveCount(0);
}

const rows = (page: Page) => page.locator('button.item');

test.describe('list items: amounts, duplicates, tags and Undo', () => {
  test.beforeEach(async ({ page, api }) => {
    await api.reset(); // every test starts with a cleared account
    await page.goto('/lists');
    await expect(page.locator('input.quick-add')).toBeVisible();
  });

  test('add with an amount shows "Flour 480 ml" with its tag, and the form refuses a bad quantity', async ({ page }) => {
    await page.getByTestId('add-details').click();
    const dialog = page.getByRole('dialog');
    await dialog.getByTestId('item-name').fill('Flour');
    await dialog.getByTestId('item-quantity').fill('lots');
    await expect(dialog.getByText('Quantity must be a number')).toBeVisible();
    await expect(dialog.getByTestId('item-quantity')).toHaveValue('lots'); // typed text is kept
    await expect(dialog.getByTestId('item-save')).toBeDisabled();
    await dialog.getByTestId('item-quantity').fill('480');
    await dialog.getByTestId('item-unit').fill('ml');
    await dialog.getByTestId('item-tag').fill('Baking');
    await dialog.getByTestId('add-tag').click();
    await saved(page, () => dialog.getByTestId('item-save').click());
    await expect(dialog).toHaveCount(0);

    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first().locator('.label')).toHaveText('Flour 480 ml');
    await expect(rows(page).first().locator('.item-tags')).toHaveText('Baking');
  });

  test('a repeated name asks: Separate row adds a row, Add together adds the quantities, Cancel changes nothing', async ({ page }) => {
    await addWithDetails(page, { name: 'Flour', quantity: '480', unit: 'ml' });

    // Quick add of the same name (no amount): Separate row only, so Add together is not offered.
    await page.locator('input.quick-add').fill('flour');
    await page.locator('input.quick-add').press('Enter');
    const ask = page.getByRole('dialog');
    await expect(ask.getByText(/is already on the list/i)).toBeVisible();
    await expect(ask.getByTestId('ask-add-together')).toHaveCount(0);
    await ask.getByTestId('ask-cancel').click();
    await expect(ask).toHaveCount(0);
    await expect(rows(page)).toHaveCount(1);

    await page.locator('input.quick-add').fill('flour');
    await page.locator('input.quick-add').press('Enter');
    await saved(page, () => page.getByRole('dialog').getByTestId('ask-separate').click());
    await expect(ask).toHaveCount(0);
    await expect(rows(page)).toHaveCount(2);

    // Same unit: Add together sums onto the first row.
    await addWithDetails(page, { name: 'Flour', quantity: '20', unit: 'ml' }, { asks: true });
    await saved(page, () => page.getByRole('dialog').getByTestId('ask-add-together').click());
    await expect(ask).toHaveCount(0);
    await expect(rows(page)).toHaveCount(2);
    await expect(page.locator('button.item .label', { hasText: 'Flour 500 ml' })).toHaveCount(1);
  });

  test('the tag chips filter the list and a second press shows everything again', async ({ page }) => {
    await addWithDetails(page, { name: 'Flour', quantity: '480', unit: 'ml', tag: 'Baking' });
    await addWithDetails(page, { name: 'Crisps', tag: 'Party' });
    await addWithDetails(page, { name: 'Salt' });
    await expect(rows(page)).toHaveCount(3);

    const baking = page.getByRole('button', { name: 'Baking' });
    await baking.click();
    await expect(baking).toHaveAttribute('aria-pressed', 'true');
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first()).toContainText('Flour');
    await baking.click();
    await expect(rows(page)).toHaveCount(3);
  });

  test('delete then Undo brings back the whole item: name, amount and tags', async ({ page }) => {
    await addWithDetails(page, { name: 'Flour', quantity: '480', unit: 'ml', tag: 'Baking' });
    await expect(rows(page)).toHaveCount(1);
    await rows(page).first().dblclick();
    await expect(rows(page)).toHaveCount(0);
    await saved(page, () => page.getByRole('button', { name: 'Undo' }).click());
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first().locator('.label')).toHaveText('Flour 480 ml');
    await expect(rows(page).first().locator('.item-tags')).toHaveText('Baking');
  });
});
