import { expect, test, PANCAKES, type StepNode } from '../fixtures/api';
import type { Page } from '@playwright/test';

// Ingredients / Instructions tabs on the recipe page and the import preview. A switch is purely local, the tab is
// remembered per saved recipe (never for a preview), and the bar stays pinned while the page itself scrolls.

const tab = (page: Page, name: 'Ingredients' | 'Instructions') => page.getByRole('tab', { name: new RegExp(`^${name}`) });

const LONG_STEPS: StepNode[] = Array.from({ length: 40 }, (_, i) => `Step number ${i + 1}: stir the pot and keep it gentle for a while longer.`);

/** A pasted recipe long enough to scroll well past a phone viewport. */
const LONG_RECIPE = [
  'Very Long Stew',
  'Serves 6',
  '',
  'Ingredients',
  ...Array.from({ length: 6 }, (_, i) => `${i + 1} cup vegetable number ${i + 1}`),
  '',
  'Method',
  ...Array.from({ length: 40 }, (_, i) => `${i + 1}. Stir the pot for step number ${i + 1} and keep it gentle.`),
].join('\n');

async function pastePreview(page: Page, text: string) {
  await page.goto('/import');
  await page.getByLabel('Paste a link or recipe text').fill(text);
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(page.locator('app-import-action-bar.top')).toBeVisible();
  await expect(page.locator('app-recipe-view h1')).toBeVisible();
}

test.describe('recipe tabs', () => {
  test('switching tabs makes no network request and keeps the scale', async ({ page, api }) => {
    const recipe = await api.seedRecipe();
    await page.goto(`/recipes/${recipe.id}`);
    await expect(tab(page, 'Ingredients')).toHaveAttribute('aria-selected', 'true');
    await page.getByRole('button', { name: 'More servings' }).click();
    await expect(page.locator('.stepper output')).toHaveText('5');

    const requests: string[] = [];
    page.on('request', (r) => requests.push(r.url()));
    await tab(page, 'Instructions').click();
    await expect(page.locator('ol.steps li')).toHaveCount(2);
    await tab(page, 'Ingredients').click();
    await expect(page.locator('ul.ingredients li').first()).toBeVisible();
    await tab(page, 'Instructions').click();
    await expect(page.locator('.stepper output')).toHaveText('5');
    expect(requests).toEqual([]);
  });

  test('reopening a recipe opens on the tab it was left on', async ({ page, api }) => {
    const recipe = await api.seedRecipe();
    await page.goto(`/recipes/${recipe.id}`);
    await tab(page, 'Instructions').click();
    await expect(tab(page, 'Instructions')).toHaveAttribute('aria-selected', 'true');

    await page.goto('/recipes');
    await page.goto(`/recipes/${recipe.id}`);
    await expect(page.getByRole('heading', { level: 1, name: 'Fluffy Pancakes' })).toBeVisible();
    await expect(tab(page, 'Instructions')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('ol.steps li')).toHaveCount(2);
  });

  test('another recipe opens on Ingredients', async ({ page, api }) => {
    const first = await api.seedRecipe('First Recipe');
    const second = await api.seedRecipe('Second Recipe');
    await page.goto(`/recipes/${first.id}`);
    await tab(page, 'Instructions').click();
    await expect(tab(page, 'Instructions')).toHaveAttribute('aria-selected', 'true');

    await page.goto(`/recipes/${second.id}`);
    await expect(page.getByRole('heading', { level: 1, name: 'Second Recipe' })).toBeVisible();
    await expect(tab(page, 'Ingredients')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('ul.ingredients li').first()).toBeVisible();
  });

  test('the import preview always opens on Ingredients, with Save available on both tabs', async ({ page, api }) => {
    await pastePreview(page, PANCAKES);
    await expect(tab(page, 'Ingredients')).toHaveAttribute('aria-selected', 'true');
    await tab(page, 'Instructions').click();
    await expect(tab(page, 'Instructions')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('button.save')).toHaveCount(2);

    // Leave and preview again: nothing was remembered.
    await pastePreview(page, PANCAKES);
    await expect(tab(page, 'Ingredients')).toHaveAttribute('aria-selected', 'true');
    expect(await api.recipes()).toHaveLength(0);
  });

  test('keyboard: Right Arrow then Enter selects Instructions', async ({ page, api }) => {
    const recipe = await api.seedRecipe();
    await page.goto(`/recipes/${recipe.id}`);
    await tab(page, 'Ingredients').focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter');
    await expect(tab(page, 'Instructions')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('ol.steps li')).toHaveCount(2);
    await expect(tab(page, 'Instructions')).toBeFocused();
  });

  test.describe('at 390 px wide', () => {
    test.use({ viewport: { width: 390, height: 844 } });

    /** Scrolls the page to the very bottom and reports how far the page, and any inner box, scrolled. */
    const scrollToBottom = (page: Page) =>
      page.evaluate(() => {
        window.scrollTo(0, document.documentElement.scrollHeight);
        const inner = Array.from(document.querySelectorAll<HTMLElement>('*')).filter((e) => e !== document.documentElement && e.scrollTop > 0);
        return { page: window.scrollY, inner: inner.map((e) => e.tagName) };
      });

    test('the tab bar stays visible while the page scrolls past a long step list', async ({ page, api }) => {
      const recipe = await api.seedRecipe('Long Recipe', LONG_STEPS);
      await page.goto(`/recipes/${recipe.id}`);
      await tab(page, 'Instructions').click();
      await expect(page.locator('ol.steps li')).toHaveCount(40);

      const scrolled = await scrollToBottom(page);
      expect(scrolled.page, 'the page itself scrolls').toBeGreaterThan(400);
      expect(scrolled.inner, 'no panel is a scroll box of its own').toEqual([]);

      const bar = await page.getByRole('tablist').boundingBox();
      expect(bar).not.toBeNull();
      expect(bar!.y).toBeGreaterThanOrEqual(0);
      expect(bar!.y).toBeLessThan(120);
      await expect(tab(page, 'Ingredients')).toBeInViewport();
      await expect(tab(page, 'Instructions')).toBeInViewport();

      // Back to Ingredients from deep in the steps: the list starts right under the stuck bar.
      await tab(page, 'Ingredients').click();
      await expect(tab(page, 'Ingredients')).toHaveAttribute('aria-selected', 'true');
      await expect(page.locator('ul.ingredients li').first()).toBeInViewport();
      const first = await page.locator('ul.ingredients li').first().boundingBox();
      const barAfter = await page.getByRole('tablist').boundingBox();
      expect(first!.y).toBeGreaterThanOrEqual(barAfter!.y + barAfter!.height - 1);
    });

    test('in the import preview the tab bar sticks below the action bar, never under it', async ({ page }) => {
      await pastePreview(page, LONG_RECIPE);
      await tab(page, 'Instructions').click();
      await expect(page.locator('ol.steps li')).toHaveCount(40);

      const scrolled = await scrollToBottom(page);
      expect(scrolled.page, 'the page itself scrolls').toBeGreaterThan(400);
      expect(scrolled.inner).toEqual([]);

      const actions = await page.locator('app-import-action-bar.top').boundingBox();
      const bar = await page.getByRole('tablist').boundingBox();
      expect(actions).not.toBeNull();
      expect(bar).not.toBeNull();
      // The action bar is pinned in view, and the tab bar sits directly beneath it.
      expect(actions!.y).toBeGreaterThanOrEqual(0);
      expect(bar!.y).toBeGreaterThanOrEqual(actions!.y + actions!.height - 1);
      expect(bar!.y).toBeLessThan(actions!.y + actions!.height + 40);
      await expect(page.locator('app-import-action-bar.top button.save')).toBeInViewport();
      await expect(tab(page, 'Instructions')).toBeInViewport();
      const hit = await tab(page, 'Instructions').evaluate((el) => {
        const r = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
      });
      expect(hit).toBe(true);
    });
  });
});
