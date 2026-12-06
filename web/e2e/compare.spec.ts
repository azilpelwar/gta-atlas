import { expect, test } from '@playwright/test';
import { expectNoA11yViolations, screenshot, skipWelcome } from './helpers';

test.describe('Compare', () => {
  test('add two areas and compare them side by side', async ({ page }) => {
    await skipWelcome(page);
    await page.goto('/?v=1&a=tor_nbhd_070');
    const panel = page.getByRole('complementary');
    await panel.getByRole('button', { name: /compare/i }).click();
    await page.goto('/?v=1&a=tor_nbhd_073&cmp=tor_nbhd_070');
    await page.getByRole('complementary').getByRole('button', { name: /compare/i }).click();
    await page.getByRole('button', { name: /Compare 2/ }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText('South Riverdale').first()).toBeVisible();
    await expect(dialog.getByText('Moss Park').first()).toBeVisible();
    await expectNoA11yViolations(page);
    await screenshot(page, 'compare');
  });

  test('failure path: an invalid id in a shared link is dropped with a notice', async ({ page }) => {
    await skipWelcome(page);
    await page.goto('/?v=1&cmp=tor_nbhd_070,DROP%20TABLE');
    await expect(page.getByRole('status').filter({ hasText: /ignored|dropped|could not/i }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: /Compare 1/ })).toBeVisible();
  });
});
