import { expect, test } from '../fixtures/api';
import type { Locator, Page } from '@playwright/test';

// NFR7.1: add, edit, tag filter and the duplicate ask by keyboard alone. Nothing here clicks, fills or focuses a
// control directly: every control is reached with Tab, so one that the keyboard cannot reach fails the test.

const MAX_TABS = 60;

/** Press Tab until `target` holds focus. Fails when it is not in the tab order. */
async function tabTo(page: Page, target: Locator) {
  await expect(target).toBeVisible();
  for (let i = 0; i < MAX_TABS; i++) {
    if (await target.evaluate((el) => el === document.activeElement)) return;
    await page.keyboard.press('Tab');
  }
  await expect(target, 'reachable with Tab').toBeFocused();
}

/** Run `action` and wait for the change it starts to be saved. */
async function saved(page: Page, method: 'POST' | 'PATCH', action: () => Promise<void>) {
  const response = page.waitForResponse(
    (r) => r.request().method() === method && /\/lists\/[^/]+\/items(\/[^/]+)?$/.test(new URL(r.url()).pathname),
  );
  await action();
  const res = await response;
  expect(res.ok(), `${res.url()} -> ${res.status()}`).toBeTruthy();
  await res.finished();
}

/** Tab forwards and backwards inside an open dialog: focus must stay in it. */
async function expectFocusHeld(page: Page, dialog: Locator) {
  const focusInside = () => dialog.evaluate((el) => el.contains(document.activeElement));
  await expect.poll(focusInside, { message: 'focus moves into the dialog' }).toBe(true);
  for (const key of ['Tab', 'Shift+Tab']) {
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press(key);
      expect(await focusInside(), `focus stays in the dialog after ${key}`).toBe(true);
    }
  }
}

const rows = (page: Page) => page.locator('button.item');

test('add, edit, tag filter and the duplicate ask work by keyboard alone', async ({ page, api }) => {
  await api.reset();
  await page.goto('/lists');
  const quickAdd = page.getByRole('combobox', { name: 'Add item' });
  const addDetails = page.getByRole('button', { name: 'Add with details' });
  const dialog = page.getByRole('dialog');

  await test.step('add with quick add', async () => {
    await tabTo(page, quickAdd);
    await page.keyboard.type('Salt');
    await saved(page, 'POST', () => page.keyboard.press('Enter'));
    await expect(rows(page)).toHaveCount(1);
  });

  await test.step('add with the item form', async () => {
    await tabTo(page, addDetails);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog', { name: 'Add item' })).toBeVisible();
    await expect(dialog.getByRole('textbox', { name: 'Name' })).toBeFocused();
    await page.keyboard.type('Flour');
    await tabTo(page, dialog.getByRole('textbox', { name: 'Quantity' }));
    await page.keyboard.type('480');
    await tabTo(page, dialog.getByRole('combobox', { name: 'Unit' }));
    await page.keyboard.type('ml');
    await tabTo(page, dialog.getByRole('textbox', { name: 'New tag' }));
    await page.keyboard.type('Baking');
    await page.keyboard.press('Enter'); // adds the tag, keeps the form open
    await expect(dialog.getByRole('button', { name: 'Remove tag Baking' })).toBeVisible();
    await tabTo(page, dialog.getByRole('button', { name: 'Add', exact: true }));
    await saved(page, 'POST', () => page.keyboard.press('Enter'));
    await expect(dialog).toHaveCount(0);
    await expect(rows(page)).toHaveCount(2);
    await expect(addDetails).toBeFocused(); // focus returns to what opened the form
  });

  await test.step('edit an item', async () => {
    const edit = page.getByRole('button', { name: 'Edit Flour' });
    await tabTo(page, edit);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog', { name: 'Edit Flour' })).toBeVisible();
    await expectFocusHeld(page, dialog);
    const quantity = dialog.getByRole('textbox', { name: 'Quantity' });
    await tabTo(page, quantity);
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('500');
    await tabTo(page, dialog.getByRole('button', { name: 'Save' }));
    await saved(page, 'PATCH', () => page.keyboard.press('Enter'));
    await expect(dialog).toHaveCount(0);
    await expect(rows(page).filter({ hasText: 'Flour 500 ml' })).toHaveCount(1);
    await expect(edit).toBeFocused();
  });

  await test.step('filter by tag', async () => {
    const chip = page.getByRole('button', { name: 'Baking' });
    await tabTo(page, chip);
    await expect(chip).toHaveAttribute('aria-pressed', 'false');
    await page.keyboard.press('Space');
    await expect(chip).toHaveAttribute('aria-pressed', 'true');
    await expect(rows(page)).toHaveCount(1);
    await page.keyboard.press('Enter');
    await expect(chip).toHaveAttribute('aria-pressed', 'false');
    await expect(rows(page)).toHaveCount(2);
  });

  await test.step('duplicate ask from quick add: held focus, Escape, Separate row', async () => {
    await tabTo(page, quickAdd);
    await page.keyboard.type('salt');
    await page.keyboard.press('Enter');
    const ask = page.getByRole('dialog', { name: /is already on the list/i });
    await expect(ask).toBeVisible();
    await expectFocusHeld(page, ask);
    await page.keyboard.press('Escape'); // the same as Cancel: nothing changes
    await expect(dialog).toHaveCount(0);
    await expect(rows(page)).toHaveCount(2);
    await expect(quickAdd).toBeFocused();

    await page.keyboard.type('salt');
    await page.keyboard.press('Enter');
    await expect(ask).toBeVisible();
    await tabTo(page, ask.getByRole('button', { name: 'Separate row' }));
    await saved(page, 'POST', () => page.keyboard.press('Enter'));
    await expect(dialog).toHaveCount(0);
    await expect(rows(page)).toHaveCount(3);
    await expect(quickAdd).toBeFocused();
  });

  await test.step('duplicate ask from the item form: Add together', async () => {
    await tabTo(page, addDetails);
    await page.keyboard.press('Enter');
    await expect(dialog.getByRole('textbox', { name: 'Name' })).toBeFocused();
    await page.keyboard.type('Flour');
    await tabTo(page, dialog.getByRole('textbox', { name: 'Quantity' }));
    await page.keyboard.type('20');
    await tabTo(page, dialog.getByRole('combobox', { name: 'Unit' }));
    await page.keyboard.type('ml');
    await tabTo(page, dialog.getByRole('button', { name: 'Add', exact: true }));
    await page.keyboard.press('Enter');
    const ask = page.getByRole('dialog', { name: /is already on the list/i });
    await expect(ask).toBeVisible();
    await expectFocusHeld(page, ask);
    await tabTo(page, ask.getByRole('button', { name: 'Add together' }));
    await saved(page, 'POST', () => page.keyboard.press('Enter'));
    await expect(dialog).toHaveCount(0);
    await expect(rows(page).filter({ hasText: 'Flour 520 ml' })).toHaveCount(1);
    await expect(addDetails).toBeFocused(); // focus returns to where the person started
  });
});
