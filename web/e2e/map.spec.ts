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

  test('Child care layer names each centre on hover, opens its details on click, and the panel lists them (D-182, D-183)', async ({ page }) => {
    await skipWelcome(page);
    await page.goto('/?v=1&c=-79.4300,43.7250,14.00&layer=l23');
    await waitForMap(page);
    // Screen position of a rendered child care point.
    const at = await page.waitForFunction(() => {
      type F = { properties: { type?: string; name?: string }; geometry: { coordinates: [number, number] } };
      const m = (window as unknown as { __atlasMap?: { getLayer: (id: string) => unknown; queryRenderedFeatures: (o: object) => F[]; project: (c: [number, number]) => { x: number; y: number }; getCanvas: () => HTMLCanvasElement } }).__atlasMap;
      if (!m?.getLayer('pts-halo')) return null;
      const f = m.queryRenderedFeatures({ layers: ['pts-halo'] }).find((x) => x.properties.type === 'child_care');
      if (!f) return null;
      const p = m.project(f.geometry.coordinates);
      const r = m.getCanvas().getBoundingClientRect();
      return { x: r.left + p.x, y: r.top + p.y, name: f.properties.name ?? '' };
    }, undefined, { timeout: 20_000 }).then((h) => h.jsonValue() as Promise<{ x: number; y: number; name: string }>);
    await page.mouse.move(at.x, at.y);
    await expect(page.getByRole('tooltip')).toHaveText(`${at.name} · Child care centre`);
    await screenshot(page, 'childcare-hover');
    // Clicking the point opens its details card (D-183), not the area.
    await page.mouse.click(at.x, at.y);
    const card = page.getByRole('region', { name: at.name });
    await expect(card).toBeVisible();
    await expect(card.getByText('Licensed spaces')).toBeVisible();
    await expectNoA11yViolations(page);
    await screenshot(page, 'childcare-card');
    await page.keyboard.press('Escape');
    await expect(card).toBeHidden();
    // The area panel names the centres within 1 km, first in the open section.
    await page.getByRole('combobox').fill('annex');
    await page.getByRole('option', { name: /^Annex/ }).first().click();
    const panel = page.getByRole('complementary');
    const list = panel.getByRole('heading', { name: 'Child care centres within 1 km' });
    await expect(list).toBeVisible();
    await expect(panel.getByRole('heading', { name: 'Schools in and near this area' })).toBeVisible();
    await list.scrollIntoViewIfNeeded();
    await screenshot(page, 'childcare-panel');
  });

  test('Grocery layer: clicking a store shows its address and hours from OpenStreetMap (D-183)', async ({ page }) => {
    await skipWelcome(page);
    await page.goto('/?v=1&c=-79.4827,43.7290,14.00&layer=l16');
    await waitForMap(page);
    const at = await page.waitForFunction(() => {
      type F = { properties: { type?: string; name?: string }; geometry: { coordinates: [number, number] } };
      const m = (window as unknown as { __atlasMap?: { getLayer: (id: string) => unknown; queryRenderedFeatures: (o: object) => F[]; project: (c: [number, number]) => { x: number; y: number }; getCanvas: () => HTMLCanvasElement } }).__atlasMap;
      if (!m?.getLayer('pts-halo')) return null;
      const f = m.queryRenderedFeatures({ layers: ['pts-halo'] }).find((x) => / Market 1$/.test(x.properties.name ?? ''));
      if (!f) return null;
      const p = m.project(f.geometry.coordinates);
      const r = m.getCanvas().getBoundingClientRect();
      return { x: r.left + p.x, y: r.top + p.y, name: f.properties.name ?? '' };
    }, undefined, { timeout: 20_000 }).then((h) => h.jsonValue() as Promise<{ x: number; y: number; name: string }>);
    await page.mouse.click(at.x, at.y);
    const card = page.getByRole('region', { name: at.name });
    await expect(card.getByText('100 Fixture Street')).toBeVisible();
    await expect(card.getByText('Mo-Su 08:00-22:00')).toBeVisible();
    await screenshot(page, 'grocery-card');
    await card.getByRole('button', { name: 'Close place details' }).click();
    await expect(card).toBeHidden();
  });

  test('Parks layer: each park names itself with its size, and its card shows the size (D-184)', async ({ page }) => {
    await skipWelcome(page);
    await page.goto('/?v=1&c=-79.4720,43.7434,14.00&layer=l17');
    await waitForMap(page);
    const at = await page.waitForFunction(() => {
      type F = { properties: { type?: string; name?: string }; geometry: { coordinates: [number, number] } };
      const m = (window as unknown as { __atlasMap?: { getLayer: (id: string) => unknown; queryRenderedFeatures: (o: object) => F[]; project: (c: [number, number]) => { x: number; y: number }; getCanvas: () => HTMLCanvasElement } }).__atlasMap;
      if (!m?.getLayer('pts-halo')) return null;
      const f = m.queryRenderedFeatures({ layers: ['pts-halo'] }).find((x) => x.properties.type === 'park');
      if (!f) return null;
      const p = m.project(f.geometry.coordinates);
      const r = m.getCanvas().getBoundingClientRect();
      return { x: r.left + p.x, y: r.top + p.y, name: f.properties.name ?? '' };
    }, undefined, { timeout: 20_000 }).then((h) => h.jsonValue() as Promise<{ x: number; y: number; name: string }>);
    await page.mouse.move(at.x, at.y);
    await expect(page.getByRole('tooltip')).toHaveText(new RegExp(`^${at.name} · Park · [\\d.]+ ha$`));
    await page.mouse.click(at.x, at.y);
    const card = page.getByRole('region', { name: at.name });
    await expect(card.getByText('Size')).toBeVisible();
    await expectNoA11yViolations(page);
    await screenshot(page, 'park-card');
  });

  test('Everyday amenities layer draws pharmacies, and cafés from zoom 14 (D-184)', async ({ page }) => {
    await skipWelcome(page);
    await page.goto('/?v=1&c=-79.4300,43.6532,14.50&layer=l19');
    await waitForMap(page);
    await page.waitForFunction(() => {
      type F = { properties: { type?: string } };
      const m = (window as unknown as { __atlasMap?: { getLayer: (id: string) => unknown; queryRenderedFeatures: (o: object) => F[] } }).__atlasMap;
      if (!m?.getLayer('pts-cafe') || !m.getLayer('pts-halo')) return false;
      const types = new Set([...m.queryRenderedFeatures({ layers: ['pts-halo', 'pts-cafe'] })].map((f) => f.properties.type));
      return types.has('cafe') && types.has('pharmacy');
    }, undefined, { timeout: 20_000 });
    await screenshot(page, 'amenities');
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
