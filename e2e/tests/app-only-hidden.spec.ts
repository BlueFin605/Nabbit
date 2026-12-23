import { expect, test } from '../fixtures/api';

// AC1.1.4: the web version is unchanged. Nothing meant for the Android app shows in a browser.
test.describe('app-only items stay hidden in the web version', () => {
  test('the avatar menu has no "About the app" entry', async ({ page }) => {
    await page.goto('/recipes');
    await page.getByRole('button', { name: 'Account menu' }).click();
    await expect(page.getByRole('menuitem', { name: 'Sign out' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Help' })).toBeVisible();
    await expect(page.getByTestId('about-link')).toHaveCount(0);
    await expect(page.getByRole('menuitem', { name: 'About the app' })).toHaveCount(0);
  });

  test('no update dialog appears', async ({ page }) => {
    await page.goto('/recipes');
    await expect(page.getByRole('button', { name: 'Account menu' })).toBeVisible();
    await expect(page.getByTestId('update-dialog')).toHaveCount(0);
    await expect(page.getByText('A new version is ready')).toHaveCount(0);
    await expect(page.getByText('Install the new app file')).toHaveCount(0);
  });
});
