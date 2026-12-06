import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const SHOTS = path.resolve(import.meta.dirname, '..', '..', '.harness', 'screenshots');

/** axe scan: no serious or critical violations. The WebGL canvas itself is not inspectable, so it is excluded. */
export async function expectNoA11yViolations(page: Page) {
  const res = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).exclude('.maplibregl-canvas').analyze();
  const bad = res.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  expect(bad.map((v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(', ')})`)).toEqual([]);
}

export async function screenshot(page: Page, name: string) {
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
}

/** Mark the welcome card as seen, so a test can start straight on the map. */
export async function skipWelcome(page: Page) {
  await page.addInitScript(() => localStorage.setItem('gta-atlas:prefs', JSON.stringify({ welcomed: true })));
}

/** Wait until the map has drawn our data layers. */
export async function waitForMap(page: Page) {
  await expect(page.locator('.maplibregl-canvas')).toBeVisible();
  await page.waitForFunction(() => {
    const m = (window as unknown as { __atlasMap?: { getLayer: (id: string) => unknown; loaded: () => boolean } }).__atlasMap;
    return !!m && !!(m.getLayer('data-fill-tor_nbhd') || m.getLayer('data-fill-ct'));
  }, undefined, { timeout: 20_000 });
}
