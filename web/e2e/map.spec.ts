import { expect, test } from '@playwright/test';
import { expectNoA11yViolations, screenshot, skipWelcome, waitForMap } from './helpers';

test.describe('Map screen', () => {
  test('first visit: pick priorities, see My match, pass axe', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'What matters to you?' })).toBeVisible();
    await waitForMap(page);
    await screenshot(page, 'map-welcome');
    await page.getByRole('button', { name: /^Schools$/ }).click();
    await page.getByRole('button', { name: /^Transit$/ }).click();
    await page.getByRole('button', { name: 'Show me' }).click();
    await expect(page.getByRole('radio', { name: /My match/ })).toHaveAttribute('aria-checked', 'true');
    await expect(page).toHaveURL(/layer=match/);
    await expect(page.getByRole('heading', { name: 'My priorities' })).toBeVisible();
    await expectNoA11yViolations(page);
    await screenshot(page, 'map');
  });

  test('search a neighbourhood and open its panel', async ({ page }) => {
    await skipWelcome(page);
    await page.goto('/');
    await waitForMap(page);
    await page.getByRole('combobox').fill('riverdale');
    await page.getByRole('option', { name: /South Riverdale/ }).click();
    const panel = page.getByRole('complementary');
    await expect(panel.getByRole('heading', { name: 'South Riverdale' })).toBeVisible();
    await expect(panel.getByText('Safety').first()).toBeVisible();
    await expect(page).toHaveURL(/a=tor_nbhd_070/);
    await expectNoA11yViolations(page);
    await screenshot(page, 'area-panel');
  });

  test('address search drops a pin and shows what is nearby', async ({ page }) => {
    await skipWelcome(page);
    await page.goto('/');
    await waitForMap(page);
    await page.getByRole('combobox').fill('100 queen st e');
    await page.getByRole('option', { name: /100 Queen St E/ }).click();
    await expect(page.getByRole('heading', { name: 'Near this address' })).toBeVisible();
    await expect(page).not.toHaveURL(/queen/i); // no address in the URL
  });

  test('Schools layer draws private schools as rings, and the pin panel lists them with a website for fees (D-180)', async ({ page }) => {
    await skipWelcome(page);
    // Zoomed into Toronto with the Schools layer: points draw from zoom 12.
    await page.goto('/?v=1&c=-79.4300,43.7250,14.00&layer=l03');
    await waitForMap(page);
    await page.waitForFunction(() => {
      const m = (window as unknown as { __atlasMap?: { getLayer: (id: string) => unknown; querySourceFeatures: (s: string, o: object) => { properties: { type?: string } }[] } }).__atlasMap;
      return !!m?.getLayer('pts-private') && m.querySourceFeatures('points', { sourceLayer: 'points' }).some((f) => f.properties.type === 'private_school');
    }, undefined, { timeout: 20_000 });
    await screenshot(page, 'schools-private');
    await page.getByRole('combobox').fill('100 queen st e');
    await page.getByRole('option', { name: /100 Queen St E/ }).click();
    const heading = page.getByRole('heading', { name: 'Private schools within 3 km' });
    await expect(heading).toBeVisible();
    await expect(page.getByText(/Ontario does not publish fees/)).toBeVisible();
    await expectNoA11yViolations(page);
    await heading.scrollIntoViewIfNeeded();
    await screenshot(page, 'nearby-private-schools');
  });

  test('failure path: geocoder down shows a notice and the map still works', async ({ page }) => {
    await skipWelcome(page);
    await page.goto('/');
    await waitForMap(page);
    await page.getByRole('combobox').fill('geocoder down');
    await expect(page.getByText(/unavailable/i).first()).toBeVisible();
    await page.getByRole('tab', { name: /Safety/ }).click();
    await expect(page.getByRole('radio', { name: /^Safety/ })).toHaveAttribute('aria-checked', 'true');
  });

  test('zoomed out shows districts ranked across the GTA; zooming in switches to neighbourhoods (D-176)', async ({ page }) => {
    await skipWelcome(page);
    await page.goto('/?v=1&layer=l08&c=-79.45,43.68,9');
    await waitForMap(page);
    await expect(page.getByText('Showing districts')).toBeVisible();
    await expect(page.getByTestId('legend-scope')).toHaveText(/ranked across the GTA/);
    await page.goto('/?v=1&layer=l08&c=-79.45,43.68,10.5');
    await waitForMap(page);
    await expect(page.getByText('Showing neighbourhoods')).toBeVisible();
    await expect(page.getByTestId('legend-scope')).toHaveText(/ranked within each city/);
    await page.screenshot({ path: '../.harness/screenshots/map-districts.png' });
  });

  test('area page link opens the map on that area; unknown slug shows not found', async ({ page }) => {
    await page.goto('/toronto/south-riverdale');
    await expect(page.getByRole('complementary').getByRole('heading', { name: 'South Riverdale' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'What matters to you?' })).toHaveCount(0);
    await page.goto('/toronto/no-such-place');
    await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
  });

  test('cost calculator and report a problem', async ({ page }) => {
    await skipWelcome(page);
    await page.goto('/?v=1&a=tor_nbhd_070');
    const panel = page.getByRole('complementary');
    await expect(panel.getByRole('heading', { name: 'South Riverdale' })).toBeVisible();
    // The calculator folds unless a Homes layer is on (D-177); open it.
    await panel.getByRole('button', { name: /^Costs|^Cost/ }).first().click();
    await panel.getByLabel(/price/i).first().fill('1,000,000');
    await expect(panel.getByText(/16,475/).first()).toBeVisible();
    await panel.getByRole('button', { name: 'Report a problem' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Send report' }).click();
    await expect(dialog.getByRole('alert').first()).toBeVisible(); // empty comment is rejected client-side
    await dialog.getByLabel('What looks wrong?').fill('The park count looks low for this neighbourhood.');
    await dialog.getByRole('button', { name: 'Send report' }).click();
    await expect(page.getByText(/Thanks\. We'll check this/)).toBeVisible();
  });

  test('dark theme renders and passes axe', async ({ page }) => {
    await skipWelcome(page);
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto('/?v=1&a=tor_nbhd_070');
    await waitForMap(page);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expectNoA11yViolations(page);
    await screenshot(page, 'map-dark');
  });
});
