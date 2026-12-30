import { defineConfig, devices } from '@playwright/test';

// Dedicated port for the deterministic interaction lane (tests/interaction/**) — off the dev ports
// (Vite :3000, 11ty :8080) so its static fixture server never collides with the user's running dev server.
const INTERACTION_PORT = Number(process.env.WE_INTERACTION_PORT) || 3137;

// #2167 (per #1997): the app dev-server ports are env-driven so a lane clone boots + probes its OWN pair,
// not main's 3000/8080. Defaults unchanged (WE's band); a lane's `.env.local` (scripts/lane-pool.mjs) sets
// these. The live-server specs read WE_ELEVENTY_PORT for their baseURL; the webServer health-check below
// probes the Vite port the same way, so `reuseExistingServer` matches the lane's own running pair.
const VITE_PORT = Number(process.env.WE_VITE_PORT) || 3000;

// When set (the CI interaction lane, #2070), skip booting the app dev server (Vite :3000 + 11ty :8080):
// the interaction project is self-contained against the static fixture server and never touches the live
// app. The live-server projects (a11y/content/smoke/visual) are not run in this mode. This lets CI gate
// the deterministic lane without a build-then-serve step (the live lanes CI-home under #800).
const INTERACTION_ONLY = !!process.env.WE_INTERACTION_ONLY;

// When set (the CI `visual` job, #2221), the docs site is ALREADY built and served externally on
// WE_ELEVENTY_PORT (:8080) — so skip booting the Vite :3000 dev server below. The visual specs pin their
// baseURL to :8080 (tests/visual/*.spec.ts) and never touch :3000, so `npm run dev` is dead weight; worse,
// in CI it never binds :3000 within the 120s timeout and fails the whole job. Same webServer[0] skip as
// INTERACTION_ONLY, named for the prebuilt-and-externally-served case.
const PREBUILT_SITE = !!process.env.WE_PREBUILT_SITE;

// #2236 — dedicated port for the FROZEN-FIXTURE visual-regression build
// (tests/visual/rendered-site-visual.spec.ts). Its own port, off the dev band (:3000/:8080) and the
// interaction lane's :3137, so the visual spec never touches the developer's live dev server at all — a
// backlog/*.md edit (which the live server always reflects) can then never shift a visual baseline. Boots
// a REAL `eleventy --serve` (not a static file server like tests/interaction/serve.mjs) because the visual
// targets are Eleventy-templated pages (home, backlog detail/list, capability-adapter) — `WE_VISUAL_FIXTURES=1`
// makes we:src/_data/backlog.js source the checked-in tests/visual/fixtures/backlog/ set instead of the
// live backlog/ directory (see that file's header comment for the full rationale).
const VISUAL_FIXTURE_PORT = Number(process.env.WE_VISUAL_FIXTURE_PORT) || 8099;

// #8775 — how the end of a reload is told apart when the account changes in place differs between engines. These cases
// of tests/interaction/router-example.spec.ts can run in WebKit too, on a machine that has it (CI has not):
//   WE_WEBKIT=1 WE_INTERACTION_ONLY=1 npx playwright test --project=interaction-webkit
// It is Playwright's build of the engine, not Safari itself.
const ROUTER_IN_WEBKIT = [
  '5. a whole new document is loaded when the reload is stopped',
  '5. a newer step that overtakes the reload goes on in the same document',
  '5. a whole new document is loaded when a step to another document overtakes the reload and brings none',
  'at a change of language alone the old content stays until the new is drawn',
  '1. a draft is saved once, for the account whose content is drawn',
  '3. a router that is taken out during the change does not hold it up',
];

export function literalTitlePattern(titles: readonly string[]): RegExp {
  // Encode UTF-16 code units so title text cannot contribute any regex syntax.
  // Splitting into code units also preserves astral characters and lone surrogates without a `u` flag.
  const alternatives = titles.map((title) =>
    title.split('').map((character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`).join(''),
  );
  return new RegExp(alternatives.join('|'));
}

export default defineConfig({
  testDir: './',
  testMatch: [
    'blocks/**/__tests__/**/*.spec.ts',
    'tests/a11y/**/*.spec.ts',
    'tests/content/**/*.spec.ts',
    'tests/smoke/**/*.spec.ts',
    'tests/visual/**/*.spec.ts',
    'tests/interaction/**/*.spec.ts',
  ],
  // The 11ty default build copies `.spec.ts` source files into `_site/`, where `testMatch` would
  // also match them — but their relative `../../../src/_data/*.json` imports resolve to nothing from
  // inside `_site/`, throwing at collection-time and blocking the whole run. Ignore the build output.
  // `_site-visual-fixtures/` is the #2236 fixture build's OWN output dir (below) — same reasoning applies.
  testIgnore: ['**/_site/**', '**/_site-visual-fixtures/**'],
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: 'html',
  use: {
    baseURL: 'http://localhost:3000',
    trace: 'on-first-retry',
  },
  // Deterministic-render hardening for the visual specs (#2237) — a `toHaveScreenshot` baseline is only a
  // pure function of the styles under test if the capture options are pinned config-side, not left to
  // each call site. `animations: 'disabled'` freezes CSS animations/transitions at their end state before
  // capture, and `maxDiffPixelRatio` keeps sub-pixel AA noise from flapping the gate — both apply only
  // where a test actually calls `toHaveScreenshot()` (tests/visual/rendered-site-visual.spec.ts today), so
  // this is a no-op for every other project/spec.
  expect: {
    toHaveScreenshot: {
      animations: 'disabled',
      maxDiffPixelRatio: 0.01,
      // Per-pixel color-difference tolerance (0–1). 0.2 is Playwright's own default — pinned literally
      // (like the viewport/deviceScaleFactor below) so a future @playwright/test release can't quietly
      // retune AA sensitivity out from under the committed baselines.
      threshold: 0.2,
    },
  },
  // Starts the servers E2E needs. Locally each REUSES an already-running instance (never killing the
  // user's server); in CI they boot fresh.
  // (The service-worker fixture lane was removed with the local `plugs/` tree in #1047 — no
  // `*.sw.spec.ts` specs and no `sw-fixtures/serve.mjs` remain, so its webServer + project are gone.)
  webServer: [
    // The app dev server (Vite :3000 + 11ty :8080) the live-server specs (a11y, content) hit.
    // Skipped in the interaction-only CI mode (WE_INTERACTION_ONLY) — that lane needs only the fixture
    // server below, so booting the app build would be dead weight (and not CI-safe without #800's build step).
    ...(INTERACTION_ONLY || PREBUILT_SITE
      ? []
      : [
          {
            command: 'npm run dev',
            url: `http://localhost:${VITE_PORT}`,
            reuseExistingServer: !process.env.CI,
            timeout: 120 * 1000,
          },
        ]),
    // The static fixture server for the deterministic interaction lane — serves the repo tree (so the
    // fixture loads the REAL shipped JS) on its own port. No app build, no live data.
    {
      command: `node tests/interaction/serve.mjs`,
      // Health-check a real 200 path — the server returns 404 for `/` (no index), which Playwright treats
      // as "not ready" and would time out on.
      url: `http://localhost:${INTERACTION_PORT}/tests/interaction/fixtures/backlog-priority.html`,
      reuseExistingServer: !process.env.CI,
      timeout: 30 * 1000,
      env: { WE_INTERACTION_PORT: String(INTERACTION_PORT) },
    },
    // The frozen-fixture Eleventy build+serve for tests/visual/rendered-site-visual.spec.ts (#2236) — an
    // ISOLATED docs server reading the checked-in tests/visual/fixtures/backlog/ set (WE_VISUAL_FIXTURES=1)
    // instead of live backlog/*.md, so a visual baseline only ever moves on a real style/layout change.
    // Skipped in the interaction-only CI mode (no visual project runs there, same rationale as webServer[0]
    // above). NOT gated on PREBUILT_SITE — that flag only concerns the LIVE :8080 site (still used by the
    // sibling tests/visual/fui-card-cross-origin-render.spec.ts, a live token-render check unrelated to
    // #2236's snapshot baselines), so this fixture server always boots for a visual run.
    // `--output=_site-visual-fixtures` is NOT optional: `eleventy --serve` defaults to `_site/`, the SAME
    // dir `npm run dev` (webServer[0]) and CI's live-site build (.github/workflows/ci.yml `visual` job)
    // write to — an isolated fixture build with no `--output` override would rebuild `_site/` out from
    // under the developer's running dev server (or, in CI, out from under the `npx serve _site` process
    // the sibling cross-origin spec depends on), corrupting the very isolation this fixture mode exists
    // to provide. A dedicated output dir is gitignored (`.gitignore`) and testIgnore'd (above).
    ...(INTERACTION_ONLY
      ? []
      : [
          {
            command: `npx @11ty/eleventy --serve --output=_site-visual-fixtures --port=${VISUAL_FIXTURE_PORT} --quiet`,
            url: `http://localhost:${VISUAL_FIXTURE_PORT}/`,
            reuseExistingServer: !process.env.CI,
            timeout: 120 * 1000,
            env: { WE_VISUAL_FIXTURES: '1' },
          },
        ]),
  ],
  projects: [
    {
      // Live-server specs against the running dev server (:3000 / :8080).
      name: 'chromium',
      testIgnore: ['**/_site/**', 'tests/interaction/**'],
      use: {
        ...devices['Desktop Chrome'],
        // Pin viewport + deviceScaleFactor explicitly (#2237) — `devices['Desktop Chrome']` already
        // resolves to these values today, but the visual specs' committed screenshot baselines
        // (tests/visual/) depend on them staying put; a literal pin means a future @playwright/test
        // release changing that device profile can never silently perturb a baseline out from under us.
        viewport: { width: 1280, height: 720 },
        deviceScaleFactor: 1,
        // Reduced-motion emulation (#2237) — belt-and-braces alongside the per-screenshot `animations:
        // 'disabled'` option above: forces any `@media (prefers-reduced-motion)` branch too, not just
        // the CSS animations/transitions Playwright can freeze at capture time. Shared project-wide
        // since it's a no-op for the non-visual (a11y/smoke/content) specs that also run here.
        reducedMotion: 'reduce',
      },
    },
    {
      // Deterministic client-side interaction specs against the fixture server — its own baseURL/port,
      // no dependency on the app build or live backlog data.
      name: 'interaction',
      testMatch: ['tests/interaction/**/*.spec.ts'],
      use: { ...devices['Desktop Chrome'], baseURL: `http://localhost:${INTERACTION_PORT}` },
    },
    ...(process.env.WE_WEBKIT
      ? [
          {
            name: 'interaction-webkit',
            testMatch: ['tests/interaction/router-example.spec.ts'],
            grep: literalTitlePattern(ROUTER_IN_WEBKIT),
            use: { ...devices['Desktop Safari'], baseURL: `http://localhost:${INTERACTION_PORT}` },
          },
        ]
      : []),
  ],
});
