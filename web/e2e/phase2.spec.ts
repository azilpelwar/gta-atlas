import { expect, test } from '@playwright/test';
import { expectNoA11yViolations, screenshot, skipWelcome, waitForMap } from './helpers';

test.describe('Phase 2: French and development applications', () => {
  test('?lang=fr shows the map in French, keeps lang in share links, and passes axe', async ({ page }) => {
    await page.goto('/?lang=fr');
    await expect(page.locator('html')).toHaveAttribute('lang', 'fr-CA');
    await expect(page.getByRole('heading', { name: "Qu'est-ce qui compte pour vous?" })).toBeVisible();
    await waitForMap(page);
    await page.getByRole('button', { name: 'Passer' }).click();
    await expect(page.getByRole('radio', { name: /Écoles/ })).toBeVisible();
    await page.goto('/?v=1&a=tor_nbhd_070&lang=fr');
    const panel = page.getByRole('complementary');
    await expect(panel.getByRole('heading', { name: 'South Riverdale' })).toBeVisible();
    await expect(panel.getByRole('button', { name: 'Comparer' })).toBeVisible();
    await expect(page).toHaveURL(/lang=fr/);
    await expectNoA11yViolations(page);
    await screenshot(page, 'p2-french');
  });

  test('the language switch goes back to English with the same area open', async ({ page }) => {
    await skipWelcome(page);
    await page.goto('/?v=1&a=tor_nbhd_070&lang=fr');
    await expect(page.getByRole('complementary').getByRole('button', { name: 'Comparer' })).toBeVisible();
    await page.getByRole('button', { name: 'Show the site in English' }).first().click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en-CA');
    await expect(page.getByRole('complementary').getByRole('button', { name: 'Compare' })).toBeVisible();
    await expect(page).not.toHaveURL(/lang=fr/);
  });

  test('development applications overlay turns on and the panel shows the 1 km count', async ({ page }) => {
    await skipWelcome(page);
    await page.goto('/?v=1&a=tor_nbhd_070');
    await waitForMap(page);
    await page.getByRole('button', { name: /^Overlays/ }).click();
    await page.getByRole('button', { name: /Development applications/ }).click();
    await expect(page).toHaveURL(/ov=dev_apps/);
    await page.waitForFunction(() => !!(window as unknown as { __atlasMap?: { getLayer: (id: string) => unknown } }).__atlasMap?.getLayer('ov-devapps'));
    await expect(page.getByRole('complementary').getByText('Active development applications within 1 km').first()).toBeVisible();
  });
});
