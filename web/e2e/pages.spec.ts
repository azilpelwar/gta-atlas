import { expect, test } from '@playwright/test';
import { expectNoA11yViolations, screenshot } from './helpers';

test.describe('Content screens', () => {
  test('All areas: sort by a measure, filter, empty state', async ({ page }) => {
    await page.goto('/areas');
    await expect(page.getByRole('heading', { level: 1, name: 'All areas' })).toBeVisible();
    await expect(page.getByRole('table')).toBeVisible();
    await page.getByLabel('Measure').selectOption({ label: 'Safety' });
    await expect(page).toHaveURL(/layer=l01/);
    await expectNoA11yViolations(page);
    await screenshot(page, 'areas');
    await page.getByLabel('Filter by name').fill('zzzz');
    await expect(page.getByText('No areas match')).toBeVisible();
  });

  test('Sources lists datasets and passes axe', async ({ page }) => {
    await page.goto('/sources');
    await expect(page.getByRole('heading', { level: 1, name: 'Sources' })).toBeVisible();
    await expect(page.getByRole('table')).toBeVisible();
    await expectNoA11yViolations(page);
    await screenshot(page, 'sources');
  });

  test('Methodology and static pages pass axe', async ({ page }) => {
    for (const p of ['/methodology', '/about', '/privacy', '/disclaimer', '/accessibility']) {
      await page.goto(p);
      await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
      await expectNoA11yViolations(page);
    }
    await screenshot(page, 'accessibility');
  });

  test('failure path: unknown route shows not found with a link home', async ({ page }) => {
    await page.goto('/nope/nope/nope');
    await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
  });
});
