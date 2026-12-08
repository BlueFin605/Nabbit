import { expect, test, PANCAKES, type StepNode } from '../fixtures/api';
import type { Locator, Page } from '@playwright/test';

// Step timers: a chip on each time in a step, start / pause / cancel, the finished banner, the running tray, the running
// count on the Instructions tab, and no overlap between the fixed banner and tray and the rest of the page. There is no
// fake clock in the app, so a short timer is made by writing a near `endsAt` into the stored timers and reloading.

const TIMERS_KEY = 'nabbit.timers.v1';
const STEPS: StepNode[] = ['Preheat the oven to 180°C.', 'Simmer for 20 minutes.', 'Bake 25–30 min.', 'Whisk for 30 seconds.'];

const tab = (page: Page, name: 'Ingredients' | 'Instructions') => page.getByRole('tab', { name: new RegExp(`^${name}`) });
/** The chip (or running timer) on a step: its `data-testid="step-timer"` element. */
const chipOf = (page: Page, step: number, nth = 0) => page.locator(`#step-${step}`).getByTestId('step-timer').nth(nth);
const countdown = async (chip: Locator): Promise<number> => {
  const text = (await chip.innerText()).replace(/\s+/g, ' ');
  const m = /(\d+):(\d\d)(?::(\d\d))?/.exec(text);
  if (!m) throw new Error(`no time in "${text}"`);
  return m[3] ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : Number(m[1]) * 60 + Number(m[2]);
};

async function openInstructions(page: Page, id: string) {
  await page.goto(`/recipes/${id}`);
  await tab(page, 'Instructions').click();
  await expect(page.locator('ol.steps li').first()).toBeVisible();
}

test.describe('step timers', () => {
  test('a chip appears on a step with a time, and not on a temperature', async ({ page, api }) => {
    const recipe = await api.seedRecipe('Timer Stew', STEPS);
    await openInstructions(page, recipe.id);

    await expect(page.getByTestId('step-timer')).toHaveCount(3);
    await expect(page.locator('#step-0').getByTestId('step-timer')).toHaveCount(0);
    await expect(chipOf(page, 1)).toContainText('⏱ 20:00');
    await expect(chipOf(page, 2)).toContainText('⏱ 25:00');
    await expect(chipOf(page, 2)).toContainText('(25–30 min)');
    await expect(chipOf(page, 3)).toContainText('⏱ 0:30');
    await expect(page.getByRole('button', { name: 'Start 20 minute timer' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Start 25 minute timer, recipe says 25 to 30 minutes' })).toBeVisible();

    // 48 px touch targets.
    const box = await chipOf(page, 1).boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(47.5);
    expect(box!.width).toBeGreaterThanOrEqual(47.5);

    // The saved recipe is untouched.
    const saved = await api.recipe(recipe.id);
    expect(saved.steps).toEqual(STEPS);
  });

  test('start with the keyboard, pause, resume and cancel', async ({ page, api }) => {
    const recipe = await api.seedRecipe('Timer Stew', STEPS);
    await openInstructions(page, recipe.id);
    const step = page.locator('#step-1');

    await chipOf(page, 1).focus();
    await page.keyboard.press('Enter');
    await expect(chipOf(page, 1)).toHaveAttribute('data-state', 'running');
    await expect(step.getByTestId('step-timer-pause')).toBeFocused();
    await expect.poll(() => countdown(chipOf(page, 1))).toBeLessThan(1200);

    await step.getByTestId('step-timer-pause').click();
    await expect(chipOf(page, 1)).toHaveAttribute('data-state', 'paused');
    await expect(step.getByTestId('step-timer-resume')).toBeFocused();
    const frozen = await countdown(chipOf(page, 1));
    await page.waitForTimeout(1500);
    expect(await countdown(chipOf(page, 1))).toBe(frozen);

    await step.getByTestId('step-timer-resume').click();
    await expect(chipOf(page, 1)).toHaveAttribute('data-state', 'running');
    await expect.poll(() => countdown(chipOf(page, 1))).toBeLessThan(frozen);

    await step.getByTestId('step-timer-cancel').click();
    await expect(chipOf(page, 1)).toHaveAttribute('data-state', 'offered');
    await expect(chipOf(page, 1)).toBeFocused();
    await expect(chipOf(page, 1)).toContainText('⏱ 20:00');

    await page.keyboard.press('Space');
    await expect(chipOf(page, 1)).toHaveAttribute('data-state', 'running');
  });

  test('finishing shows the banner, which stays until dismissed', async ({ page, api }) => {
    const recipe = await api.seedRecipe('Timer Stew', STEPS);
    await openInstructions(page, recipe.id);
    await chipOf(page, 1).click();
    await expect(chipOf(page, 1)).toHaveAttribute('data-state', 'running');

    // Make it end in 3 seconds, then reload so the service picks the stored time up.
    await page.evaluate((key) => {
      const list = JSON.parse(localStorage.getItem(key) ?? '[]') as { endsAt: number }[];
      list[0].endsAt = Date.now() + 3000;
      localStorage.setItem(key, JSON.stringify(list));
    }, TIMERS_KEY);
    await page.reload();
    await expect(chipOf(page, 1)).toHaveAttribute('data-state', 'running');
    await expect(page.getByTestId('timer-tray')).toBeVisible();

    const banner = page.getByTestId('timer-banner');
    await expect(banner).toBeVisible({ timeout: 10_000 });
    await expect(banner.getByTestId('timer-banner-row')).toHaveCount(1);
    await expect(banner).toContainText('Timer Stew: Simmer for 20 minutes. — done');
    await expect(chipOf(page, 1)).toHaveAttribute('data-state', 'finished');
    await expect(chipOf(page, 1)).toContainText('Done');
    await expect(page.getByTestId('timer-tray')).toHaveCount(0);

    // Still there after a reload: nothing alerts twice, and it stays until dismissed.
    await page.reload();
    await expect(page.getByTestId('timer-banner')).toContainText('Timer Stew: Simmer for 20 minutes.');

    await page.getByTestId('timer-banner-dismiss').click();
    await expect(page.getByTestId('timer-banner')).toHaveCount(0);
    await expect(chipOf(page, 1)).toHaveAttribute('data-state', 'offered');
    expect(await page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? '[]') as unknown[], TIMERS_KEY)).toEqual([]);
  });

  test('a timer survives a reload and keeps counting, and the tray opens the recipe at the step', async ({ page, api }) => {
    const recipe = await api.seedRecipe('Timer Stew', STEPS);
    await openInstructions(page, recipe.id);
    await chipOf(page, 1).click();
    await expect.poll(() => countdown(chipOf(page, 1))).toBeLessThan(1200);
    const before = await countdown(chipOf(page, 1));

    await page.reload();
    await expect(chipOf(page, 1)).toHaveAttribute('data-state', 'running');
    const after = await countdown(chipOf(page, 1));
    expect(after).toBeLessThanOrEqual(before);
    expect(after).toBeGreaterThan(before - 30);
    await page.waitForTimeout(1300);
    expect(await countdown(chipOf(page, 1))).toBeLessThan(after);

    // A paused timer is paused after a reload too.
    await page.locator('#step-1').getByTestId('step-timer-pause').click();
    const frozen = await countdown(chipOf(page, 1));
    await page.reload();
    await expect(chipOf(page, 1)).toHaveAttribute('data-state', 'paused');
    expect(await countdown(chipOf(page, 1))).toBe(frozen);
    await page.locator('#step-1').getByTestId('step-timer-resume').click();

    // On another page the tray is there; its row opens the recipe on Instructions at that step.
    await page.goto('/recipes');
    const tray = page.getByTestId('timer-tray');
    await expect(tray).toBeVisible();
    await expect(tray).toContainText('Timer Stew');
    await page.getByTestId('timer-tray-row').first().click();
    await expect(page).toHaveURL(new RegExp(`/recipes/${recipe.id}$`));
    await expect(tab(page, 'Instructions')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('#step-1')).toBeFocused();
    await expect(page.locator('#step-1')).toBeInViewport();
  });

  test('the running count shows on the Instructions tab while Ingredients is selected', async ({ page, api }) => {
    const recipe = await api.seedRecipe('Timer Stew', STEPS);
    await openInstructions(page, recipe.id);
    await chipOf(page, 1).click();
    await chipOf(page, 2).click();

    await tab(page, 'Ingredients').click();
    await expect(tab(page, 'Instructions')).toHaveText('Instructions · 2 timers');
    await tab(page, 'Instructions').click();
    await expect(tab(page, 'Instructions')).toHaveText('Instructions');

    await page.locator('#step-2').getByTestId('step-timer-cancel').click();
    await tab(page, 'Ingredients').click();
    await expect(tab(page, 'Instructions')).toHaveText('Instructions · 1 timer');
  });

  test.describe('no overlap with the banner and the tray (Pixel 7)', () => {
    const box = async (loc: Locator) => {
      const b = await loc.boundingBox();
      expect(b, 'element has a box').not.toBeNull();
      return b!;
    };
    const cssPx = (page: Page, name: string) =>
      page.evaluate((n) => parseFloat(getComputedStyle(document.documentElement).getPropertyValue(n)), name);

    test('three banner rows and an expanded tray, against every fixed or sticky element', async ({ page, api }) => {
      const steps: StepNode[] = Array.from({ length: 40 }, (_, i) => (i === 20 ? 'Simmer for 10 minutes, stirring now and then.' : `Step number ${i + 1}: stir the pot gently.`));
      const recipe = await api.seedRecipe('Long Stew', steps);
      await page.goto('/recipes');
      await expect(page.locator('.fab')).toBeVisible();

      // Four finished (alerted already) and four running timers.
      await page.evaluate(
        ({ key, id }) => {
          const now = Date.now();
          const base = (n: number, over: object) => ({
            timerKey: `${id}|${n}|0`,
            recipeId: id,
            stepPath: [n],
            durationIndex: 0,
            recipeTitle: 'Long Stew',
            stepText: n === 20 ? 'Simmer for 10 minutes, stirring now and then.' : `Step number ${n + 1}: stir the pot gently.`,
            durationSeconds: 3600,
            startedAt: now - 7_200_000,
            ...over,
          });
          const finished = [1, 2, 3, 4].map((n) => base(n, { status: 'finished', finishedAt: now - 8000 + n, alertedAt: now - 7000 + n }));
          const running = [20, 21, 22, 23].map((n) => base(n, { status: 'running', startedAt: now, endsAt: now + 3_600_000 }));
          localStorage.setItem(key, JSON.stringify([...finished, ...running]));
        },
        { key: TIMERS_KEY, id: recipe.id },
      );
      await page.reload();

      const banner = page.getByTestId('timer-banner');
      const tray = page.getByTestId('timer-tray');
      await expect(banner.getByTestId('timer-banner-row')).toHaveCount(3);
      await expect(banner).toContainText('+1 more');
      await expect(tray).toBeVisible();
      await page.getByTestId('timer-tray-toggle').click();
      await expect(page.getByTestId('timer-tray-row')).toHaveCount(4);

      const viewport = page.viewportSize()!;
      const topBar = await box(page.locator('.top-bar'));
      const nav = await box(page.locator('.bottom-nav'));
      const b = await box(banner);
      const t = await box(tray);

      // The two bars sit where the design puts them, and publish their measured heights.
      expect(b.y).toBeGreaterThanOrEqual(topBar.y + topBar.height - 1);
      expect(b.y).toBeLessThanOrEqual(topBar.y + topBar.height + 1);
      expect(Math.abs(t.y + t.height - nav.y)).toBeLessThanOrEqual(1);
      expect(t.height).toBeLessThanOrEqual(viewport.height / 2 + 1);
      expect(t.y).toBeGreaterThanOrEqual(b.y + b.height);
      expect(Math.abs((await cssPx(page, '--timer-banner-h')) - b.height)).toBeLessThanOrEqual(1);
      expect(Math.abs((await cssPx(page, '--timer-tray-h')) - t.height)).toBeLessThanOrEqual(1);

      // The app content area leaves room at both ends.
      const pad = await page.locator('main.content').evaluate((el) => {
        const s = getComputedStyle(el);
        return { top: parseFloat(s.paddingTop), bottom: parseFloat(s.paddingBottom) };
      });
      expect(pad.top).toBeGreaterThanOrEqual(b.height + 16 - 1);
      expect(pad.bottom).toBeGreaterThanOrEqual(t.height + 80 - 1);

      // The recipes floating action button rises above the tray.
      const fab = await box(page.locator('.fab'));
      expect(fab.y + fab.height).toBeLessThanOrEqual(t.y + 1);

      // The recipe tab bar sticks under the banner, not under it.
      await page.goto(`/recipes/${recipe.id}`);
      await tab(page, 'Instructions').click();
      await expect(page.locator('ol.steps li').first()).toBeVisible();
      await page.evaluate(() => window.scrollTo(0, 900));
      const bar = await box(page.getByRole('tablist'));
      const b2 = await box(page.getByTestId('timer-banner'));
      expect(bar.y).toBeGreaterThanOrEqual(b2.y + b2.height - 1);
      expect(bar.y).toBeLessThanOrEqual(b2.y + b2.height + 2);

      // The end of the page stays reachable above the tray.
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      const t2 = await box(page.getByTestId('timer-tray'));
      const actions = await box(page.locator('.actions'));
      expect(actions.y + actions.height).toBeLessThanOrEqual(t2.y + 1);

      // The tray row opens the recipe at that step, which lands below the banner and the tab bar (deep-link scroll target).
      await page.getByTestId('timer-tray-row').filter({ hasText: 'Simmer for 10 minutes' }).first().click();
      await expect(page.locator('#step-20')).toBeFocused();
      await expect.poll(async () => (await box(page.locator('#step-20'))).y).toBeGreaterThanOrEqual(0);
      const bar3 = await box(page.getByRole('tablist'));
      const step = await box(page.locator('#step-20'));
      const b3 = await box(page.getByTestId('timer-banner'));
      expect(step.y).toBeGreaterThanOrEqual(bar3.y + bar3.height - 1);
      expect(step.y).toBeGreaterThanOrEqual(b3.y + b3.height - 1);
      expect(step.y + step.height).toBeLessThanOrEqual(viewport.height);

      // A snackbar rises above the tray (Delete shows "Recipe deleted" with Undo).
      await page.getByRole('button', { name: 'Delete', exact: true }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
      const snack = page.locator('.mat-mdc-snack-bar-container');
      await expect(snack).toBeVisible();
      const s = await box(snack);
      const t4 = await box(page.getByTestId('timer-tray'));
      expect(s.y + s.height).toBeLessThanOrEqual(t4.y + 1);
    });

    test('the import preview action bar and the lists quick-add bar sit under the banner', async ({ page }) => {
      await page.goto('/lists');
      await page.getByRole('button', { name: '+ New list' }).click();
      await page.locator('input.name-input').fill('Weekly');
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await expect(page.locator('.quick')).toBeVisible();

      await page.evaluate((key) => {
        const now = Date.now();
        const rows = [1, 2, 3].map((n) => ({
          timerKey: `r-${n}|0|0`,
          recipeId: `r-${n}`,
          stepPath: [0],
          durationIndex: 0,
          recipeTitle: `Recipe ${n}`,
          stepText: `Wait ${n}`,
          durationSeconds: 60,
          startedAt: now - 120_000,
          status: 'finished',
          finishedAt: now - 5000,
          alertedAt: now - 4000,
        }));
        localStorage.setItem(key, JSON.stringify(rows));
      }, TIMERS_KEY);
      await page.reload();
      const banner = page.getByTestId('timer-banner');
      await expect(banner.getByTestId('timer-banner-row')).toHaveCount(3);
      const b = await box(banner);

      // Lists: the sticky quick-add bar pins below the banner when the page scrolls.
      await page.evaluate(() => {
        const filler = document.createElement('div');
        filler.style.height = '3000px';
        // Inside the bar's own container: a sticky bar only sticks while its container is in view.
        document.querySelector('.quick')!.parentElement!.appendChild(filler);
        window.scrollTo(0, 400);
      });
      const quick = await box(page.locator('.quick'));
      expect(quick.y).toBeGreaterThanOrEqual(b.y + b.height - 1);
      expect(quick.y).toBeLessThanOrEqual(b.y + b.height + 2);

      // Import preview: the sticky action bar pins below the banner, and the tab bar below that.
      await page.goto('/import');
      await page.getByLabel('Paste a link or recipe text').fill(PANCAKES);
      await page.getByRole('button', { name: 'Import', exact: true }).click();
      const actions = page.locator('app-import-action-bar.top');
      await expect(actions).toBeVisible();
      await tab(page, 'Instructions').click();
      await page.evaluate(() => {
        const filler = document.createElement('div');
        filler.style.height = '3000px';
        document.querySelector('app-import-action-bar.top')!.parentElement!.appendChild(filler);
        window.scrollTo(0, 500);
      });
      const b2 = await box(page.getByTestId('timer-banner'));
      const a = await box(actions);
      const bar = await box(page.getByRole('tablist'));
      expect(a.y).toBeGreaterThanOrEqual(b2.y + b2.height - 1);
      expect(a.y).toBeLessThanOrEqual(b2.y + b2.height + 2);
      expect(bar.y).toBeGreaterThanOrEqual(a.y + a.height - 1);
    });
  });
});
