// Rendered-site a11y gate for WE-docs (#770, ratified #763 Fork 1/2/3 = A/A/A).
//
// Runs @axe-core/playwright (the embeddable WCAG engine) over each gated route, filtered to WCAG 2.0/2.1
// A + AA tags — the rendered-DOM coverage (contrast, focus order, accessible names, computed current-state)
// that check:standards structurally cannot give (it skips the 11ty build and runs no browser —
// scripts/check-standards.mjs). Reuses the already-running dev server via playwright.config.ts `webServer`
// + baseURL :3000 (Vite proxying catalog routes → 11ty :8080); no new runner or server.
//
// Route set is AUTO-DERIVED from /sitemap.xml (#847, per #774 Fork-1=C/Fork-2=A): scope-C = every index
// surface + one representative detail page per path-prefix group. The hand-maintained allowlist (#770) is
// gone — a new published surface is gated without a hand-edit.
//
// Posture: warn → enforce ratchet (#763 Fork 2 = A). A route is build-blocking only when it is in
// ENFORCED_ROUTES or A11Y_ENFORCE=1 flips the whole lane; otherwise violations are reported
// (console.warn + a step annotation) and the test passes — advisory until the route is promoted.

import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {
  gatedRoutes,
  ENFORCED_ROUTES,
  WCAG_TAGS,
  deriveScopeCRoutes,
  fetchSitemapPaths,
  isDrainComplete,
  pendingWarnOnlyRoutes,
  ELEVENTY_ORIGIN,
  navigateGatedRoute,
} from './sitemap-routes';

// Hit the WE-docs origin directly (11ty :8080), not the Vite dev server (:3000) whose root serves the demo
// launcher shell rather than the docs home. The catalog routes proxy identically either way; pinning :8080
// keeps `/` the real docs home (#763: "WE-docs URLs (:8080 here, proxied via :3000)").
// #2167: env-ize the port off WE_ELEVENTY_PORT (as vite.config.mts reads, #1997) so a lane hits its OWN
// 11ty server, not main's :8080. Default unchanged. Single source of truth with the sitemap fetch:
// ELEVENTY_ORIGIN (sitemap-routes.ts) is the SAME env-driven origin the derived set is read from.
test.use({ baseURL: ELEVENTY_ORIGIN });

const ENFORCE_ALL = process.env.A11Y_ENFORCE === '1';

for (const path of gatedRoutes()) {
  const enforce = ENFORCE_ALL || ENFORCED_ROUTES.has(path);
  const route = { path };

  test(`WE-docs a11y · ${route.path} ${enforce ? '(enforced)' : '(warn-only)'}`, async ({ page }, testInfo) => {
    // An error page or a redirect target could pass axe. Warn-only routes fail here too.
    const problem = await navigateGatedRoute(page, route.path);
    expect(problem, problem ?? '').toBeNull();

    const { violations } = await new AxeBuilder({ page }).withTags([...WCAG_TAGS]).analyze();

    if (violations.length === 0) return;

    const summary = violations
      .map((v) => `  [${v.impact ?? 'n/a'}] ${v.id}: ${v.help} (${v.nodes.length} node(s)) — ${v.helpUrl}`)
      .join('\n');
    const message = `axe found ${violations.length} WCAG A/AA violation(s) on ${route.path}:\n${summary}`;

    await testInfo.attach(`axe-violations-${route.path.replace(/\W+/g, '_')}.json`, {
      body: JSON.stringify(violations, null, 2),
      contentType: 'application/json',
    });

    if (enforce) {
      expect(violations, message).toEqual([]);
    } else {
      // Warn-only rung of the ratchet: surface the violations without failing the build.
      console.warn(`⚠ [a11y warn-only] ${message}`);
      testInfo.annotations.push({ type: 'a11y-warn', description: message });
    }
  });
}

// Intercepted documents keep redirect prevention deterministic and independent of the live site's content.
for (const kind of ['http', 'query', 'meta', 'script', 'none'] as const) {
  test(`route guard refuses HTTP and browser redirects · ${kind}`, async ({ page }) => {
    const origin = 'http://route-guard.test';
    const target = kind === 'query' ? '/mission/?fallback=1' : '/other/';
    await page.route(`${origin}/**`, async (route) => {
      if (route.request().url() !== `${origin}/mission/`) {
        await route.fulfill({ contentType: 'text/html', body: '<h1>Redirect target</h1>' });
      } else if (kind === 'http' || kind === 'query') {
        await route.fulfill({ status: 302, headers: { location: target } });
      } else {
        const body = kind === 'meta'
          ? '<meta http-equiv="refresh" content="0;url=/other/">'
          : kind === 'script'
            ? '<script>location.replace("/other/")</script>'
            : '<h1>Mission</h1>';
        await route.fulfill({ contentType: 'text/html', body });
      }
    });
    expect(await navigateGatedRoute(page, '/mission/', origin)).toBe(
      kind === 'none' ? null : `/mission/ redirects to ${target}, so its own page was not checked.`,
    );
    expect(page.url()).toBe(`${origin}${kind === 'none' ? '/mission/' : target}`);
  });
}

// The scan above sees each page as it loads. Panes that stay hidden until a mode tab is used, and the
// active-tab colour that the selector script sets, are scanned here after the click. Same ratchet: the
// contrast result blocks only on an enforced route or with A11Y_ENFORCE=1. A missing tab or a pane that
// does not open fails on every route.
const MODE_PAGES = [
  { path: '/plugs/customattribute/', modes: ['unplugged', 'comparison'] },
  { path: '/blocks/action-button/', modes: ['jsx'] },
];

for (const { path, modes } of MODE_PAGES) {
  const enforce = ENFORCE_ALL || ENFORCED_ROUTES.has(path);

  test(`WE-docs a11y · ${path} mode tabs ${enforce ? '(enforced)' : '(warn-only)'}`, async ({ page }) => {
    await page.goto(path, { waitUntil: 'load' });

    for (const mode of modes) {
      const tabs = await page.locator(`.mode-tab[data-mode="${mode}"]`).all();
      expect(tabs.length, `${path} has a ${mode} tab`).toBeGreaterThan(0);
      for (const tab of tabs) await tab.click();
      // The click must work, or the scan below would see the first pane again.
      const panes = await page.locator(`[data-mode-content][data-mode="${mode}"]`).all();
      expect(panes.length, `${path} has one ${mode} pane for each tab`).toBe(tabs.length);
      for (const pane of panes) await expect(pane).toHaveCSS('display', 'block');

      const { violations } = await new AxeBuilder({ page })
        .include('.mode-selector-container')
        .withRules(['color-contrast'])
        .analyze();
      const message = `contrast on ${path} in ${mode} mode: ${violations.flatMap((v) => v.nodes.map((n) => n.target.join(' '))).join(', ')}`;

      if (enforce) {
        expect(violations, message).toEqual([]);
      } else if (violations.length) {
        console.warn(`⚠ [a11y warn-only] ${message}`);
        test.info().annotations.push({ type: 'a11y-warn', description: message });
      }
    }
  });
}

// #867 Fork-2 self-announcing drain trigger — the rider pulled FORWARD into the promotion spin-off #2378.
// When every derived scope-C route is enforced (no warn-only rung left), the ratchet has DRAINED and the
// #867 (b) endgame flip is due: invert to enforce-by-default with an explicit WARN_ROUTES opt-out, make a
// sitemap-fetch failure hard-fail, and rewrite the "FORCED INVARIANT (#774)" headers with the supersession
// lineage (that inversion is spin-off #5's job, NOT this test's). This meta-check is the forcing function:
// the whole (b) case rests on the milestone being NOTICED, and a red *enforced* lane already went unnoticed
// for a week — so once drained, FAIL the lane loudly with "drain complete — execute the #867 flip" rather
// than let the milestone rot. Until then it asserts the count of warn-only routes still to drain (green).
//
// Reads the freshly-DERIVED set directly (not gatedRoutes(), whose fetch-fail fallback == ENFORCED_ROUTES
// would look drained). No site at the origin yields an empty derived set → treated as NOT-drained
// (indeterminate); a site that answers badly makes the read throw. Neither can false-fire the trigger.
test('WE-docs a11y · #867 drain trigger — flip to enforce-by-default when the ratchet drains', async () => {
  const derived = deriveScopeCRoutes(fetchSitemapPaths());
  const pending = pendingWarnOnlyRoutes(derived);

  console.info(
    `[a11y drain] ${ENFORCED_ROUTES.size} enforced · ${derived.length} derived · ` +
      `${pending.length} warn-only remaining${pending.length ? `: ${pending.join(', ')}` : ''}`,
  );

  expect(
    isDrainComplete(derived),
    `drain complete — execute the #867 flip: all ${derived.length} derived scope-C route(s) are now ` +
      `enforced, so the a11y ratchet has drained. Invert the gate to enforce-by-default with an explicit ` +
      `WARN_ROUTES opt-out set, hard-fail on sitemap-fetch failure, and rewrite the "FORCED INVARIANT ` +
      `(#774)" headers with the supersession lineage — see backlog/867 Fork 2 (b) / spin-off #5.`,
  ).toBe(false);
});
