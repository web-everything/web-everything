import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { ELEVENTY_ORIGIN, WCAG_TAGS } from '../a11y/sitemap-routes';

test.use({ baseURL: ELEVENTY_ORIGIN });
const read = (path: string) => JSON.parse(readFileSync(resolve(path), 'utf8'));
const baseline = read('scripts/__tests__/fixtures/intents-plugs-fold-baseline.json');

for (const id of ['action', 'modal']) {
  test(`${id} research renders every imported system, component, insight and reference in order`, async ({ page }) => {
    await page.goto(`/intents/${id}/`);
    const heading = page.getByRole('heading', { name: 'Design System Research', exact: true });
    await expect(heading).toBeVisible();
    const rows = heading.locator('..').locator('table tbody tr');
    const entries = read(`src/_data/intents/${id}.json`).designSystemResearch;
    await expect(rows).toHaveCount(entries.length);
    for (const [index, entry] of entries.entries()) {
      const cells = rows.nth(index).locator('td');
      await expect(cells.nth(0).getByRole('link', { name: entry.system, exact: true })).toHaveAttribute('href', entry.reference);
      await expect(cells.nth(1)).toHaveText(entry.components.join(', '));
      await expect(cells.nth(2)).toHaveText(entry.keyInsight);
    }
  });
}

test('plugs catalog renders all ten current summaries', async ({ page }) => {
  await page.goto('/plugs/');
  for (const id of Object.keys(baseline.plugs)) {
    const plug = read(`src/_data/plugs/${id}.json`);
    const card = page.locator('.plug-tile').filter({ has: page.locator(`a[href="/plugs/${id}/"]`) });
    await expect(card).toContainText(plug.summary);
  }
});

for (const route of ['/intents/', '/intents/action/', '/intents/modal/', '/plugs/']) {
  test(`fold surface accessibility ${route}`, async ({ page }) => {
    await page.goto(route);
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page.getByRole('main')).toHaveCount(1);
    const { violations } = await new AxeBuilder({ page }).withTags([...WCAG_TAGS]).analyze();
    expect(violations).toEqual([]);
  });
}
