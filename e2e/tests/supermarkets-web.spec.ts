import { expect, test } from '../fixtures/api';

// D11: the Supermarkets screens exist for the Android app only. In a browser they go to the home page and the
// avatar menu offers no entry. The app-only flows are covered by the component specs and a check on the phone.
test.describe('supermarket sign-in stays out of the web version', () => {
  test('the Supermarkets address goes to the home page', async ({ page }) => {
    await page.goto('/supermarkets');
    await expect(page).not.toHaveURL(/supermarkets/);
    await expect(page.getByRole('heading', { name: 'Supermarkets' })).toHaveCount(0);
  });

  test('the set-up address goes to the home page', async ({ page }) => {
    await page.goto('/supermarkets/new-world/setup');
    await expect(page).not.toHaveURL(/supermarkets/);
    await expect(page.getByTestId('setup-title')).toHaveCount(0);
  });

  test('the avatar menu has no Supermarkets entry', async ({ page }) => {
    await page.goto('/recipes');
    await page.getByRole('button', { name: 'Account menu' }).click();
    await expect(page.getByRole('menuitem', { name: 'Sign out' })).toBeVisible();
    await expect(page.getByTestId('supermarkets-link')).toHaveCount(0);
    await expect(page.getByRole('menuitem', { name: 'Supermarkets' })).toHaveCount(0);
  });
});
