import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { ELEVENTY_ORIGIN, WCAG_TAGS } from '../a11y/sitemap-routes';
import { foldPlugIds } from '../../scripts/lib/intents-plugs-fold-contracts.mjs';

test.use({ baseURL: ELEVENTY_ORIGIN });
const read = (path: string) => JSON.parse(readFileSync(resolve(path), 'utf8'));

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

test('every intent page skips no heading level and has one Description heading if it has a description', async ({ page }) => {
  const intents = readdirSync(resolve('src/_data/intents')).filter((file) => file.endsWith('.json'))
    .map((file) => read(`src/_data/intents/${file}`))
    .map(({ id, description }) => ({ id, expected: description?.trim() ? 1 : 0 }));
  expect(intents.length).toBeGreaterThan(0);
  await page.goto('/intents/');
  const problems = await page.evaluate(async (list) => {
    const found: string[] = [];
    for (const { id, expected } of list) {
      const response = await fetch(`/intents/${id}/`);
      if (!response.ok) { found.push(`${id}: status ${response.status}`); continue; }
      const built = new DOMParser().parseFromString(await response.text(), 'text/html');
      const headings = [...built.querySelectorAll('main :is(h1, h2, h3, h4, h5, h6)')];
      if (headings[0]?.localName !== 'h1') found.push(`${id}: does not start with an h1`);
      headings.reduce((before, heading) => {
        const level = Number(heading.localName[1]);
        if (level > before + 1) found.push(`${id}: h${before} to h${level} at "${heading.textContent?.trim()}"`);
        return level;
      }, 0);
      const named = headings.filter((heading) => heading.textContent?.trim() === 'Description').length;
      if (named !== expected) found.push(`${id}: ${named} Description headings, expected ${expected}`);
    }
    return found;
  }, intents);
  expect(problems).toEqual([]);
});

test('plugs catalog renders all ten current summaries', async ({ page }) => {
  await page.goto('/plugs/');
  for (const id of foldPlugIds) {
    const plug = read(`src/_data/plugs/${id}.json`);
    const card = page.locator('.plug-tile').filter({ has: page.locator(`a[href="/plugs/${id}/"]`) });
    await expect(card.locator('p')).toHaveText(plug.summary);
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
