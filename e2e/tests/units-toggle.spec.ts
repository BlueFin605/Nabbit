import type { Page } from '@playwright/test';
import { expect, test, seedIngredient } from '../fixtures/api';

// Units display mode: Metric, Imperial or As written (the default), chosen from the recipe Units button or the avatar
// menu, kept on this device, display only. This spec starts with nothing stored, so it sees the app default.

const RECIPE = {
  title: 'Bake Test',
  servings: 4,
  tags: [],
  steps: ['Bake at 180 C until golden.'],
  ingredients: [
    { ...seedIngredient('i-milk', 'milk', 240, 'ml'), original: '240 ml milk' },
    { ...seedIngredient('i-butter', 'butter', 500, 'g'), original: '500 g butter' },
  ],
};

const tab = (page: Page, name: 'Ingredients' | 'Instructions') => page.getByRole('tab', { name: new RegExp(`^${name}`) });
const unitsButton = (page: Page, label: string) => page.getByRole('button', { name: `Units, ${label}` });
const ingredients = (page: Page) => page.locator('ul.ingredients li');
const step = (page: Page) => page.locator('[data-testid="step"]').first();

test.describe('units display mode', () => {
  test('As written by default; Imperial by keyboard without a reload; kept on reload; avatar menu agrees; Metric by mouse', async ({ page, api }) => {
    const recipe = await api.seedCustom(RECIPE);
    await page.goto(`/recipes/${recipe.id}`);

    // Nothing stored: As written.
    const button = unitsButton(page, 'As written');
    await expect(button).toBeVisible();
    await expect(button).toHaveText('Units: As written');
    await expect(ingredients(page).nth(0)).toContainText('240 ml milk');
    await expect(ingredients(page).nth(1)).toContainText('500 g butter');
    await tab(page, 'Instructions').click();
    await expect(step(page)).toContainText('180 C');
    await tab(page, 'Ingredients').click();

    // Keyboard only: focus the button, open its menu (the checked item, As written, takes focus), move up to Imperial, choose it.
    await page.evaluate(() => Object.assign(window, { unitsToggleMarker: true }));
    await button.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menuitemradio', { name: 'As written' })).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(page.getByRole('menuitemradio', { name: 'Imperial' })).toBeFocused();
    await page.keyboard.press('Enter');

    // The recipe changed in place: imperial text, 355°F, and the page was not reloaded.
    await expect(unitsButton(page, 'Imperial')).toHaveText('Units: Imperial');
    await expect(ingredients(page).nth(0)).toContainText('1 cup milk');
    await expect(ingredients(page).nth(1)).toContainText('1 lb butter');
    await expect(unitsButton(page, 'Imperial')).toBeFocused();
    await tab(page, 'Instructions').click();
    await expect(step(page)).toContainText('355°F');
    await tab(page, 'Ingredients').click();
    // Wait until the choice is applied (the app remembers the open tab after the render), so the reload below does not race that write.
    await expect(tab(page, 'Ingredients')).toHaveAttribute('aria-selected', 'true');
    expect(await page.evaluate(() => 'unitsToggleMarker' in window)).toBe(true);

    // A reload keeps Imperial.
    await page.reload();
    await expect(unitsButton(page, 'Imperial')).toHaveText('Units: Imperial');
    await expect(ingredients(page).nth(0)).toContainText('1 cup milk');
    await expect(ingredients(page).nth(1)).toContainText('1 lb butter');

    // The avatar menu reads the same shared choice.
    await page.getByRole('button', { name: 'Account menu' }).click();
    await expect(page.locator('app-avatar-menu .units-row')).toHaveText(/Units: Imperial/);
    await page.keyboard.press('Escape');

    // Metric from the button, by mouse.
    await unitsButton(page, 'Imperial').click();
    await page.getByRole('menuitemradio', { name: 'Metric' }).click();
    await expect(unitsButton(page, 'Metric')).toHaveText('Units: Metric');
    await expect(ingredients(page).nth(0)).toContainText('240 ml milk');
    await expect(ingredients(page).nth(1)).toContainText('500 g butter');
  });

  // A long recipe: enough ingredients that the page scrolls on a phone.
  const LONG = {
    ...RECIPE,
    title: 'Long Bake',
    ingredients: Array.from({ length: 30 }, (_, n) => ({ ...seedIngredient(`i-${n}`, `item${n}`, 240, 'ml'), original: `240 ml item${n}` })),
    steps: Array.from({ length: 20 }, (_, n) => `Step ${n} bake at 180 C until golden.`),
  };

  test('U3-NFR5.1: a mode change leaves the scroll position and the focused control as they were', async ({ page, api }) => {
    const recipe = await api.seedCustom(LONG);
    await page.goto(`/recipes/${recipe.id}`);
    const button = unitsButton(page, 'As written');
    await expect(button).toBeVisible();
    await expect(ingredients(page)).toHaveCount(30);

    // Scroll down first, keeping the button on screen as it is for anyone who can press it (the browser scrolls a focused control into view when focus returns to it), then focus it and note both.
    const buttonTop = await button.evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
    const scrolledTo = Math.max(1, Math.round(buttonTop) - 100);
    await page.evaluate((y) => window.scrollTo(0, y), scrolledTo);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(scrolledTo);
    await button.focus();
    // Mark the focused element so the same element, not just a similar class list, can be recognised afterwards.
    const before = await page.evaluate(() => {
      document.activeElement?.setAttribute('data-focus-probe', 'before');
      return { y: window.scrollY, active: document.activeElement?.className ?? '' };
    });
    expect(before.active).toContain('units-button');

    await page.keyboard.press('Enter');
    await expect(page.getByRole('menuitemradio', { name: 'As written' })).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(page.getByRole('menuitemradio', { name: 'Imperial' })).toBeFocused();
    await page.keyboard.press('Enter');

    // Wait on the app's own state: the button now reads Imperial and the first line changed.
    await expect(unitsButton(page, 'Imperial')).toHaveText('Units: Imperial');
    await expect(ingredients(page).nth(0)).toContainText('1 cup item0');
    await expect(unitsButton(page, 'Imperial')).toBeFocused();
    const after = await page.evaluate(() => ({ y: window.scrollY, probe: document.activeElement?.getAttribute('data-focus-probe') ?? '' }));
    expect(after.y).toBe(before.y);
    expect(after.probe).toBe('before');
  });

  test('U3-NFR5.3: at 360px wide the controls row wraps inside the screen and the Units button is at least 44px high', async ({ page, api }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    const recipe = await api.seedCustom(RECIPE);
    await page.goto(`/recipes/${recipe.id}`);
    const button = unitsButton(page, 'As written');
    await expect(button).toBeVisible();

    const controls = page.locator('.controls');
    await expect(controls).toHaveCSS('flex-wrap', 'wrap');
    const row = await controls.boundingBox();
    const box = await button.boundingBox();
    expect(row).not.toBeNull();
    expect(box).not.toBeNull();
    expect(box!.height).toBeGreaterThanOrEqual(44);
    // Nothing in the row spills past the row's own edges, and the page itself does not scroll sideways.
    for (const child of await controls.locator(':scope > *').all()) {
      const b = await child.boundingBox();
      if (!b) continue;
      expect(b.x).toBeGreaterThanOrEqual(row!.x - 1);
      expect(b.x + b.width).toBeLessThanOrEqual(row!.x + row!.width + 1);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
});
