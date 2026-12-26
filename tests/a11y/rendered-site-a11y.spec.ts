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
// Posture: enforce by default (#867 Fork 2 (b), carried out by #2379). A violation fails the test on every
// route except those in WARN_ROUTES, where it is only reported; A11Y_ENFORCE=1 makes those fail the run too.

import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test, expect, type Page, type TestInfo } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { gatedRoutes, WCAG_TAGS, ELEVENTY_ORIGIN, navigateGatedRoute } from './sitemap-routes';
import { checkViolations, isEnforced, type Posture } from './page-violations';

// Hit the WE-docs origin directly (11ty :8080), not the Vite dev server (:3000) whose root serves the demo
// launcher shell rather than the docs home. The catalog routes proxy identically either way; pinning :8080
// keeps `/` the real docs home (#763: "WE-docs URLs (:8080 here, proxied via :3000)").
// #2167: env-ize the port off WE_ELEVENTY_PORT (as vite.config.mts reads, #1997) so a lane hits its OWN
// 11ty server, not main's :8080. Default unchanged. Single source of truth with the sitemap fetch:
// ELEVENTY_ORIGIN (sitemap-routes.ts) is the SAME env-driven origin the derived set is read from.
test.use({ baseURL: ELEVENTY_ORIGIN });

/** Scans the page that is open, as the route `path`. A violation throws, or is reported if the route opted out. */
async function scanPage(page: Page, path: string, testInfo: Pick<TestInfo, 'annotations' | 'attach'>, posture?: Posture): Promise<void> {
  const { violations } = await new AxeBuilder({ page }).withTags([...WCAG_TAGS]).analyze();
  if (violations.length === 0) return;

  const summary = violations
    .map((v) => `  [${v.impact ?? 'n/a'}] ${v.id}: ${v.help} (${v.nodes.length} node(s)) — ${v.helpUrl}`)
    .join('\n');
  await testInfo.attach(`axe-violations-${path.replace(/\W+/g, '_')}.json`, {
    body: JSON.stringify(violations, null, 2),
    contentType: 'application/json',
  });
  const message = `axe found ${violations.length} WCAG A/AA violation(s) on ${path}:\n${summary}`;
  checkViolations(path, violations, message, testInfo.annotations, posture);
}

for (const path of gatedRoutes()) {
  test(`WE-docs a11y · ${path} ${isEnforced(path) ? '(enforced)' : '(warn-only)'}`, async ({ page }, testInfo) => {
    // Playwright's 30 s are too few for the longest page: /research/ takes 24 to 27 s on a quiet machine.
    test.setTimeout(120_000);
    // An error page or a redirect target could pass axe. Warn-only routes fail here too.
    const problem = await navigateGatedRoute(page, path);
    expect(problem, problem ?? '').toBeNull();
    await scanPage(page, path, testInfo);
  });
}

// The route guard against a small server of its own, so the live site's content plays no part. A real server,
// not page.route: page.route does not see the request that follows a faked 302. Each path is one behaviour, and
// `to` is where it ends when that is not the page asked for, `loading` what is named as never arrived.
const GUARD_CASES: { name: string; body?: string; location?: string; to?: string; loading?: string }[] = [
  { name: 'http', location: '/other/', to: '/other/' },
  { name: 'query', location: '/query/?fallback=1', to: '/query/ with a query' },
  { name: 'meta', body: '<meta http-equiv="refresh" content="0;url=/other/">', to: '/other/' },
  { name: 'script', body: '<script>location.replace("/other/")</script>', to: '/other/' },
  { name: 'late-script', body: '<script>onload = () => setTimeout(() => location.replace("/other/"), 200)</script>', to: '/other/' },
  { name: 'fragment-other-path', body: '<script>location.replace("/other/#section")</script>', to: '/other/' },
  { name: 'fragment-other-query', body: '<script>history.replaceState(null, "", "?tab=1#section")</script>', to: '/fragment-other-query/ with a query' },
  { name: 'none', body: '<h1>Mission</h1>' },
  { name: 'own-fragment', body: '<script>location.hash = "section"</script>' },
  { name: 'open-connection', body: '<script>new EventSource("/never")</script>' },
  { name: 'hanging-module', body: '<script type="module">import("/never").catch(() => {});</script>', loading: '/never' },
  { name: 'event-source-and-hanging-module', body: '<script type="module">new EventSource("/never?events"); import("/never").catch(() => {});</script>', loading: '/never' },
  // Requests that are over must not be named: one that fails, one given up, one redirected, one from the cache.
  { name: 'ended-requests', body: `<script type="module">
    await fetch("/cut").catch(() => {});
    const stop = new AbortController();
    const given = fetch("/never?given-up", { signal: stop.signal }).catch(() => {});
    stop.abort();
    await given;
    await fetch("/moved").then((r) => r.text());
    await fetch("/kept").then((r) => r.text());
    await fetch("/kept").then((r) => r.text());
    fetch("/never?token=secret");
  </script>`, loading: '/never' },
  { name: 'endless-stream', body: '<script>fetch("/stream").then((r) => r.text())</script>', loading: '/stream' },
  // `load` comes a second after the last answer, so the network is quiet, for good, before this import starts.
  { name: 'import-after-quiet', body: '<script src="/busy.js"></script><script>onload = () => setTimeout(() => import("/never"), 100)</script>', loading: '/never' },
  // The same, and the module arrives 2 s later: it is waited for, not reported.
  { name: 'slow-import-after-quiet', body: '<script src="/busy.js"></script><script>onload = () => setTimeout(() => import("/slow.js"), 100)</script>' },
  // What the page before a redirect still had open is not waited for.
  { name: 'redirect-while-loading', body: '<script>fetch("/never"); setTimeout(() => location.replace("/other/"), 100)</script>', to: '/other/' },
  // Loaded as the site loads its components: an import() that `load` does not wait for.
  { name: 'late-failing-module', body: '<script type="module">import("/late-module.js").catch(() => {});</script>' },
];

// A page as the site has them, but for what its body plants.
const PLANTED_PAGES: Record<string, string> = {
  '/planted/': '<img src="data:image/gif;base64,R0lGODlhAQABAAAAACwAAAAAAQABAAA=">',
  '/clean/': '<img alt="A dot" src="data:image/gif;base64,R0lGODlhAQABAAAAACwAAAAAAQABAAA=">',
};

test.describe('route guard refuses HTTP and browser redirects', () => {
  let server: Server;
  let origin = '';

  test.beforeAll(async () => {
    server = createServer((request, response) => {
      const url = request.url ?? '';
      // Never answered: the page that asks keeps a connection open.
      if (url.split('?')[0] === '/never') return;
      if (url === '/cut') return void response.destroy();
      if (url === '/moved') return void response.writeHead(302, { location: '/kept' }).end();
      if (url === '/kept') return void response.writeHead(200, { 'cache-control': 'max-age=60' }).end('kept');
      // Holds the page back without asking for anything.
      if (url === '/busy.js') {
        return void response.writeHead(200, { 'content-type': 'text/javascript' }).end('const end = Date.now() + 1000; while (Date.now() < end);');
      }
      if (url === '/slow.js') {
        return void setTimeout(() => response.writeHead(200, { 'content-type': 'text/javascript' }).end(''), 2000);
      }
      // Answers, and then never ends.
      if (url === '/stream') return void response.writeHead(200, { 'content-type': 'text/plain' }).write('on and on');
      // A component module that arrives late and broken: the answer is cut off after 800 ms.
      if (url === '/late-module.js') {
        setTimeout(() => {
          response.writeHead(200, { 'content-type': 'text/javascript', 'content-length': '1000' });
          response.write('export', () => response.destroy());
        }, 800);
        return;
      }
      if (PLANTED_PAGES[url]) {
        return void response.writeHead(200, { 'content-type': 'text/html' })
          .end(`<!DOCTYPE html><html lang="en"><title>Planted</title><main><h1>Planted</h1>${PLANTED_PAGES[url]}</main></html>`);
      }
      const found = GUARD_CASES.find((one) => url === `/${one.name}/`);
      if (found?.location) {
        response.writeHead(302, { location: found.location }).end();
        return;
      }
      response.writeHead(200, { 'content-type': 'text/html' }).end(found?.body ?? '<h1>Redirect target</h1>');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  test.afterAll(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });

  // What the smoke gate counts as a broken page has to be in by the time the guard answers.
  test('route guard · waits for a module that fails after load', async ({ page }) => {
    const failed: string[] = [];
    page.on('requestfailed', (request) => failed.push(new URL(request.url()).pathname));
    expect(await navigateGatedRoute(page, '/late-failing-module/', origin)).toBeNull();
    expect(failed).toEqual(['/late-module.js']);
  });

  // The whole way of the site run once, with a page that has a violation: an image without a text alternative.
  test('a violation on a page fails the run, unless its route opted out', async ({ page }) => {
    const scan = async (path: string, posture: Posture) => {
      const report = { annotations: [] as TestInfo['annotations'], attached: [] as string[], attach: async (name: string) => void report.attached.push(name) };
      expect(await navigateGatedRoute(page, path, origin)).toBeNull();
      const failure = await scanPage(page, path, report, posture).then(() => null, (error: Error) => error.message);
      return { failure, reported: report.annotations.map(({ description }) => description), attached: report.attached };
    };
    const found = expect.stringMatching(/^axe found 1 WCAG A\/AA violation\(s\) on \/planted\/:\n {2}\[critical\] image-alt: /);
    const attached = ['axe-violations-_planted_.json'];
    const warnRoutes = new Set(['/planted/']);

    expect(await scan('/planted/', { enforceAll: false })).toEqual({ failure: found, reported: [], attached });
    expect(await scan('/planted/', { enforceAll: false, warnRoutes })).toEqual({ failure: null, reported: [found], attached });
    expect(await scan('/planted/', { enforceAll: true, warnRoutes })).toEqual({ failure: found, reported: [], attached });
    expect(await scan('/clean/', { enforceAll: true })).toEqual({ failure: null, reported: [], attached: [] });
  });

  for (const { name, to, loading } of GUARD_CASES) {
    test(`route guard · ${name}`, async ({ page }) => {
      const expected = to ? `/${name}/ redirects to ${to}, so its own page was not checked.`
        : loading ? `/${name}/ was still loading at the limit: ${origin}${loading}`
          : null;
      expect(await navigateGatedRoute(page, `/${name}/`, origin)).toBe(expected);
    });
  }
});

// The scan above sees each page as it loads. Panes that stay hidden until a mode tab is used, and the
// active-tab colour that the selector script sets, are scanned here after the click. The
// contrast violation fails the run unless the route is in WARN_ROUTES. A missing tab or a pane that
// does not open fails on every route.
const MODE_PAGES = [
  { path: '/plugs/customattribute/', modes: ['unplugged', 'comparison'] },
  { path: '/blocks/action-button/', modes: ['jsx'] },
];

for (const { path, modes } of MODE_PAGES) {
  test(`WE-docs a11y · ${path} mode tabs ${isEnforced(path) ? '(enforced)' : '(warn-only)'}`, async ({ page }) => {
    await page.goto(path, { waitUntil: 'load' });

    for (const mode of modes) {
      const tabs = await page.locator(`.mode-tab[data-mode="${mode}"]`).all();
      expect(tabs.length, `${path} has a ${mode} tab`).toBeGreaterThan(0);
      for (const tab of tabs) await tab.click();
      // The click must work, or the scan below would see the first pane again.
      const panes = await page.locator(`[data-mode-content][data-mode="${mode}"]`).all();
      expect(panes.length, `${path} has one ${mode} pane for each tab`).toBe(tabs.length);
      for (const pane of panes) {
        await expect(pane).toHaveCSS('display', 'block');
        // axe leaves out what `visibility: hidden` covers, and a pane left open is not the chosen one.
        await expect(pane).toBeVisible();
        const id = await pane.getAttribute('data-mode-content');
        const siblings = await page.locator(`[data-mode-content="${id}"]:not([data-mode="${mode}"])`).all();
        expect(siblings.length, `${path} has other panes beside ${mode}`).toBeGreaterThan(0);
        for (const sibling of siblings) await expect(sibling).toBeHidden();
      }

      // In each selector only the clicked tab is marked active: the scan below reads the colours that go with it.
      const selectors = await page.locator('.mode-selector-container', { has: page.locator(`.mode-tab[data-mode="${mode}"]`) }).all();
      for (const selector of selectors) {
        const active = selector.locator('.mode-tab.active');
        await expect(active).toHaveCount(1);
        await expect(active).toHaveAttribute('data-mode', mode);
      }

      const { violations } = await new AxeBuilder({ page })
        .include('.mode-selector-container')
        .withRules(['color-contrast'])
        .analyze();
      const message = `contrast on ${path} in ${mode} mode: ${violations.flatMap((v) => v.nodes.map((n) => n.target.join(' '))).join(', ')}`;
      checkViolations(path, violations, message, test.info().annotations);
    }
  });
}
