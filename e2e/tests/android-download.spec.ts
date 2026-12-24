import { expect, test } from '../fixtures/api';

// AC1.1.2, AC1.1.3: the public download page opens without sign-in and, because the local stack has no
// install file (the site answers its home page instead), shows its own message and a way to try again.
test.describe('Android download page', () => {
  test('shows the button, the three steps and the requirement line', async ({ page }) => {
    await page.goto('/android');
    await expect(page.getByRole('heading', { level: 1, name: 'Get Nabbit for Android' })).toBeVisible();
    await expect(page.getByTestId('android-download-button')).toBeVisible();
    await expect(page.getByTestId('android-steps').getByRole('listitem')).toHaveCount(3);
    await expect(page.getByText('Needs Android 7.0 or newer')).toBeVisible();
    await expect(page.getByText(/unofficial|unsafe/i)).toHaveCount(0);
  });

  test('says the download did not finish when the file is not there, and Try again is reachable by keyboard', async ({ page }) => {
    await page.goto('/android');
    await page.getByTestId('android-download-button').click();
    await expect(page.getByText("The download didn't finish")).toBeVisible();
    const retry = page.getByTestId('android-retry');
    await expect(retry).toBeVisible();
    await expect(retry).toBeFocused();
    // Keyboard: Enter on the focused button runs the check again and the message comes back.
    await page.keyboard.press('Enter');
    await expect(page.getByText("The download didn't finish")).toBeVisible();
    await expect(page.getByTestId('android-retry')).toBeVisible();
  });
});

test('a signed-in person reaches the download page from the account menu', async ({ page }) => {
  await page.goto('/recipes');
  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('menuitem', { name: 'Get the Android app' }).click();
  await expect(page).toHaveURL(/\/android$/);
});
