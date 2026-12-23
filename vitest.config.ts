import { configDefaults, defineConfig } from 'vitest/config';
import { hermeticGitEnv, maxTestWorkers, weAlias } from './vitest.shared';
import { TRUST_CHAIN_TIER_FILES } from './scripts/lib/trust-chain-tier.mjs';
import { cacheEnabled as testCacheEnabled } from './scripts/lib/test-result-cache.mjs';
import { traceEnabled as testTraceEnabled } from './scripts/lib/test-cache-trace.mjs';
import ShadowReporter from './scripts/test-cache/shadow-reporter.mjs';
import { liveSuiteFiles, loadHermeticSettings } from './scripts/lib/hermetic-tests.mjs';

// Card xcu4cqf: the scheduled live suite's files (scripts/hermetic-tests.settings.json → liveSuite.tests) never run
// in a blocking suite. They run only in vitest.live.config.ts, on a schedule, as a non-blocking health signal.
const LIVE_SUITE = liveSuiteFiles(loadHermeticSettings());

export default defineConfig({
  // Mirror vite.config.mts so .tsx files (the shared mapping fixtures + conformance suites)
  // compile the JSX mirror dialect through the realigned renderer here exactly as they do in
  // the browser. esbuild only applies these to .tsx/.jsx, so plain .ts tests are unaffected.
  esbuild: {
    jsxFactory: 'jsx.createElement',
    jsxFragment: 'jsx.Fragment',
    jsxInject: `import jsx from '/blocks/renderers/jsx'`,
  },
  test: {
    globals: true,
    environment: 'happy-dom',
    // #3383 bugfix: default delivery-telemetry OFF for the whole run (`WE_TELEMETRY=0`) so wrapper tests
    // that invoke the real dispatch wrappers don't append fixture spans to the shared
    // `.operations/telemetry/*.jsonl` log — see `vitest.setup.ts`'s own header for the full story.
    // The same setup file also hands every test its own throwaway `WE_COORDINATION_ROOT` (#3901), which
    // `action-cli.test.mjs`/`action-records.test.mjs` rely on: their `createActionStore()` calls take no
    // explicit root, so without it they would write real attempts to `~/workspace/.operations/coordination`.
    // prepare-124 S3: the shadow tracer setup file goes FIRST so it snapshots env before vitest.setup.ts strips `WE_*`.
    // Retired tracing requires WE_TEST_CACHE_TRACE=1 plus the reporter's cache switches (observation only).
    setupFiles: [...(testTraceEnabled(process.env) ? ['./scripts/test-cache/trace-setup.mjs'] : []), './vitest.setup.ts'],
    // prepare-124 S2: SHADOW-ONLY test-result cache. The reporter never skips or changes a test; it records "would
    // skip" next to the real outcome in ~/.cache/we-vitest-results. Absent under CI / GITHUB_ACTIONS / WE_TEST_CACHE=0
    // (no reporter is even constructed). A CLI `--reporter=...` replaces this list, so such runs are not logged.
    reporters: ['default', ...(testCacheEnabled(process.env) ? [new ShadowReporter()] : [])],
    // tmp-leak fix: one private temp root per run, leak count reported + root removed at teardown
    // (scripts/lib/test-tmp-root.mjs; WE_TMP_LEAK_MODE / WE_TMP_LEAK_MAX).
    globalSetup: ['./vitest.globalSetup.mjs'],
    // Isolate spawned git from host config and skip inert sample-hook copies in throwaway repos.
    // See vitest.shared.ts#hermeticGitEnv.
    // WE_TEST_HERMETIC: hermetic by default (card xcu4cqf, see vitest.setup.ts) — written down so no config can
    // drift to live by omission; only vitest.live.config.ts says '0'.
    env: { ...hermeticGitEnv(), WE_TEST_HERMETIC: '1' },
    // #x1jcikc: cap this invocation's own worker count (see vitest.shared.ts#maxTestWorkers for the sizing
    // rationale) — otherwise the ~2000-file suite defaults to one thread per CPU core, which is how two
    // concurrently-admitted `test:unit` runs oversubscribe a 12-core host.
    pool: 'threads',
    poolOptions: {
      threads: {
        maxThreads: maxTestWorkers,
        minThreads: 1,
      },
    },
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      // #2082: the 80% bar governs the unit-tested STANDARDS/IMPL planes, not just blocks/. This mirrors
      // the tested standards planes in `test.include` below — every plane that ships real `*.ts` source
      // behind a unit suite. Deliberately EXCLUDED (own gates, not this rule): demos/ (the exercise apps
      // are forcing-functions, Playwright/conformance-gated), src/ (11ty templates), tools/ + scripts/
      // (build tooling, mostly .mjs). Measured 85% across this set (blocks-only was 85.45%); folding in
      // the UI/build planes craters it to ~68% and misrepresents the bar. Keep this list and the
      // `test.include` standards planes in lockstep when a new plane lands.
      // #2875: the ONE exception to the scripts/ exclusion is the TRUST-CHAIN TIER — the exact file list
      // `isTrustChainTier` names (scripts/lib/trust-chain-tier.mjs), spread in by path, never a scripts/ glob.
      // Before #2875 these files were not instrumented at all (0% measured, not "already at 80%"); they are
      // instrumented so the #2873 per-diff floor has coverage to attribute. They now count toward the
      // combined 80% bar like any other included file; this adds no tier-specific threshold.
      include: [
        ...TRUST_CHAIN_TIER_FILES,
        'blocks/**/*.ts',
        'capabilities/**/*.ts',
        'validity-merge/**/*.ts',
        'commitment-policy/**/*.ts',
        'error-summary/**/*.ts',
        'validator-resolution/**/*.ts',
        'capability-manifest/**/*.ts',
        'validation-generation/**/*.ts',
        'module-resolution/**/*.ts',
        'source-resolution/**/*.ts',
        'conformance-evidence/**/*.ts',
        'guard/**/*.ts',
        'reliability/**/*.ts',
        'intl/**/*.ts',
        'manifests/**/*.ts',
        'process/**/*.ts',
        'wrapper-conformance/**/*.ts',
        'conformance-vectors/**/*.ts',
        'webtheme/**/*.ts',
        'reproduction-parity/**/*.ts',
        'repro-bundle/**/*.ts',
        'explorer/**/*.ts',
        'webtraits/**/*.ts',
        'webcompliance/**/*.ts',
        'webcases/**/*.ts',
        'interaction-state/**/*.ts',
        'config/**/*.ts',
        'functions/**/*.ts',
      ],
      exclude: [
        'node_modules/**',
        'src/**',
        '_site/**',
        'coverage/**',
        '**/*.test.ts',
        '**/*.spec.ts',
        '**/__tests__/**',
        '**/__fixtures__/**',
        '**/index.ts', // Export/barrel files don't need coverage
        '.eleventy.js',
        'playwright.config.ts',
        'vitest.config.ts',
      ],
      thresholds: {
        lines: 80,
        functions: 80,
        branches: 80,
        statements: 80,
      },
    },
    include: [
      'design-systems/**/__tests__/**/*.test.ts', // Design-system token source contracts.
      'contracts/**/*.test.ts', // Declarative wire-contract conformance.
      // #1047: WE's plug tests relocated to FUI (the canonical impl home) when `we:plugs/` was deleted.
      'blocks/**/__tests__/**/*.test.{ts,tsx}',
      'src/**/__tests__/**/*.test.{ts,tsx}', // build-time data files (e.g. burndown accounting)
      'scripts/**/__tests__/**/*.test.mjs', // build/CI tooling (e.g. conformance auto-fix engine, #095)
      'scripts/ci-minutes/**/*.test.ts', // CI-minutes tracker (CI-MIN.S1.1)
      'scripts/lib/provider-capacity.test.mjs', // Co-located capacity routing regression suite.
      'scripts/lib/red-team-gate-catchup.test.mjs', // Co-located Gap 1 regression suite.
      'skills-src/**/__tests__/**/*.test.mjs', // skill-local mechanism modules (e.g. the conveyor headless runner, #2702)
      'tools/**/__tests__/**/*.test.{ts,tsx}', // build-time Vite plugins (e.g. the trait-enforcer codegen, #484)
      'capabilities/**/__tests__/**/*.test.{ts,tsx}', // capability provider + static build-matrix (#204)
      'validity-merge/**/__tests__/**/*.test.{ts,tsx}', // validity-merge strategy plane (#212)
      'commitment-policy/**/__tests__/**/*.test.{ts,tsx}', // commitment-policy strategy plane (#1112)
      'error-summary/**/__tests__/**/*.test.{ts,tsx}', // GOV.UK error-summary aggregation model (#1114)
      'validator-resolution/**/__tests__/**/*.test.{ts,tsx}', // async validator resolution plane (#214)
      'capability-manifest/**/__tests__/**/*.test.{ts,tsx}', // capability-manifest schema + semver scheme (#266)
      'validation-generation/**/__tests__/**/*.test.{ts,tsx}', // validation-generation intents + adapter registry (#304)
      'module-resolution/**/__tests__/**/*.test.{ts,tsx}', // module-resolution axis model + materializer (#274)
      'source-resolution/**/__tests__/**/*.test.{ts,tsx}', // source-anchor contract + resolver chain (#575)
      'conformance-evidence/**/__tests__/**/*.test.{ts,tsx}', // conformance-evidence manifest contract (#599)
      'guard/**/__tests__/**/*.test.{ts,tsx}', // guard protocol provider+predicate seam (#288/#289)
      'reliability/**/__tests__/**/*.test.{ts,tsx}', // error-recovery handler registry + trust-boundary guard (#1019/#1052)
      'intl/**/__tests__/**/*.test.{ts,tsx}', // Intl-formatting provider registry + native-first default (#1020/#1055)
      'manifests/**/__tests__/**/*.test.{ts,tsx}', // changelog-manifest reader — strictest-wins severity + migration integrity gate (#1021/#1058)
      'process/**/__tests__/**/*.test.{ts,tsx}', // self-driven artefact contract runtime — meta-schema registries + driving loop (#1026/#1071)
      'wrapper-conformance/**/__tests__/**/*.test.{ts,tsx}', // behavioral wrapper conformance vectors + runner (#891)
      'conformance-vectors/**/__tests__/**/*.test.{ts,tsx}', // behavioral conformance-vector schema + per-standard suites (#1016)
      // webtheme runtime + its token/scheme/palette tests were deleted with the runtime (#1910 — impl→
      // fui:webtheme, WE keeps contract + vectors per #1282). The reproduction-parity harness now resolves
      // the runtime via the `@frontierui/webtheme` alias below.
      'reproduction-parity/**/__tests__/**/*.test.{ts,tsx}', // reproduction-conformance harness + per-target gap lists (#1226/#1243)
      'repro-bundle/**/__tests__/**/*.test.{ts,tsx}', // repro-bundle contract — shape + validator/serializer/schema (#1664)
      'explorer/**/__tests__/**/*.test.{ts,tsx}', // explorer result interchange — SARIF-compatible shape + validator/projector (#1769)
      'webtraits/**/__tests__/**/*.test.{ts,tsx}', // intent-profile → trait build-time resolver (#776)
      'webcompliance/**/__tests__/**/*.test.{ts,tsx}', // webcompliance gate runner over the policy model (#437)
      'webcases/**/__tests__/**/*.test.{ts,tsx}', // webcases mock-vs-real drift check (#334)
      'interaction-state/**/__tests__/**/*.test.{ts,tsx}', // interaction-state model — dirty/touched/focused/submitted (#1110)
      'config/**/__tests__/**/*.test.{ts,tsx}', // webeverything.config author surface + per-dimension resolver (#1702)
      'demos/**/__tests__/**/*.test.{ts,tsx}', // exercise-app domain logic (e.g. loan permission scopes, #687)
      'tests/a11y/**/__tests__/**/*.test.ts', // pure a11y-gate helpers (e.g. sitemap scope-C derivation, #847) — Playwright owns the *.spec.ts lane
      'functions/**/__tests__/**/*.test.{ts,tsx}', // Cloudflare Pages Functions — phase-1 deploy gate (#1137)
    ],
    // These files all shell real `git init`/`clone`/`push` or spawn real `node` child processes per test
    // (proof-of-CLI-behavior fixtures, not pure-logic unit tests) and moved out to their own
    // `vitest.integration.config.ts` (`npm run test:integration:vitest`), reusing the split the repo already
    // draws for Playwright (`test:unit` vs `test:integration`). Two motivations, not one: (1) contention —
    // sharing the `threads` pool with these subprocess-heavy files inflated OTHER files' cost (e.g. the
    // gate-entrypoint-integration test went ~3s alone → ~51s under full-suite contention); (2) local
    // resource pressure under N concurrently-running lanes — `verify-lane.mjs`'s default gate (#3372) is
    // diff-driven and already skips unrelated tests, but ANY lane touching `scripts/` (a deny-by-default
    // sensitive surface) falls back to the full `npm run test:unit`, which no longer needs to re-prove real
    // git semantics locally — `verify-lane.mjs` is a pre-CI sanity check, not the authority; CI's required
    // `test` job (which now runs the integration config too) still verifies these on every push before merge.
    // See `vitest.integration.config.ts`'s header for the full file list and the pool assignment within it.
    exclude: [
      ...configDefaults.exclude,
      ...LIVE_SUITE,
      // Real-git matrices still exceed 120s after fixture sharing. Soak entry modules keep
      // their full coverage in the merge queue, alongside the other long-running regressions.
      'scripts/__tests__/lane-pool-release-unpushed-guard.test.mjs',
      'scripts/__tests__/lane-pool-git-diet.test.mjs',
      // R1063a: merge CLI process smoke belongs to the scheduled real-process tier.
      'scripts/__tests__/merge-ai-prs-*.real.test.mjs',
      // #3061 real-CLI regression proof (`check-standards.mjs`/`lane-review.mjs`, captured through a real
      // pipe — an in-process call can't reproduce the truncation bug this exists to catch). Measured at
      // 88.9s total, 2 of its tests alone at 48.4s/39.7s — the single most expensive file in the unit suite,
      // more than every git-fixture file above combined. Found via the CI slow-test report
      // (`scripts/dev/report-slow-tests.mjs`), not the original file-by-file audit that found the rest.
      'scripts/__tests__/stdout-flush.test.mjs',
      // #3417 — a real `cargo build --release` plus a real spawned `we-scan` binary (#3264 mechanics
      // qualifier: the whole claim is cross-language behavioral parity, which no stub can observe). Requires
      // the Rust toolchain; skips itself when `cargo` is absent rather than failing the default suite.
      'scripts/__tests__/rust-scan-stdout-flush-parity.test.mjs',
      'scripts/__tests__/rust-scan-secret-scrub-parity.test.mjs',
      'scripts/__tests__/rust-scan-locus-prefix-parity.test.mjs',
      'scripts/__tests__/rust-scan-citation-check-parity.test.mjs',
      'scripts/__tests__/gate-entrypoint-integration.test.mjs',
      // Real origin/author/clone fixtures with multiple rebuilds per test. CI shard 4 hit the 5s deadline;
      // keep the assertions and deadline in the blocking integration tier's serial fork instead.
      'scripts/lib/__tests__/daemon-rebuild-keep-established.test.mjs',
      // Same real-git rebuild pattern: skip-unrelated's paired existing/added-file cases timed out in shard 5.
      'scripts/lib/__tests__/daemon-rebuild-skip-unrelated.test.mjs',
      // Fallback's harness-backoff case also drives three real-git rebuilds and timed out in unit shard 7.
      'scripts/lib/__tests__/daemon-rebuild-fallback.test.mjs',
      // Dispatch smoke also rebuilds real-git candidates; three cases hit 5s in unit shard 9.
      'scripts/lib/__tests__/daemon-rebuild-smoke.test.mjs',
      'scripts/operations/__tests__/wake-cli.test.mjs',
      'scripts/__tests__/lane-pool-acquire-base.test.mjs',
      'scripts/__tests__/publish-secret-gate.test.mjs',
      'scripts/operations/__tests__/dispatch-spawn-live.test.mjs',
      'scripts/__tests__/lane-pool-reserve.test.mjs',
      'scripts/__tests__/lane-pool-cross-pool.test.mjs',
      'scripts/__tests__/lane-pool-reap-on-acquire.test.mjs',
      // #xkk4lv7 — same tier: real throwaway origin/reference/pool, real spawned `lane-pool.mjs acquire`
      // children, a fake `gh` on PATH — proves the branch-based item-resolution fallback in `deadLeasePlan`.
      'scripts/__tests__/lane-pool-reap-branch-fallback.test.mjs',
      'scripts/__tests__/lane-pool-siblings.test.mjs',
      'scripts/__tests__/lane-pool-acquirable.test.mjs',
      'scripts/__tests__/lane-pool-reap-on-list-acquirable.test.mjs',
      'scripts/__tests__/lane-pool-refresh-guard.test.mjs',
      'scripts/__tests__/lane-pool-release-ownership.test.mjs',
      'scripts/__tests__/lane-pool-item-map.test.mjs',
      'scripts/__tests__/lane-pool-release-item-map.test.mjs',
      'scripts/__tests__/lane-pool-ahead-provably-pushed-single-spawn.test.mjs',
      'scripts/__tests__/lane-pool-acquire-stale-origin.test.mjs',
      // #x3jmao3 — real throwaway origin + a genuine background OS process sleeping across the poll
      // boundary (proves the retry actually waits, not just that the flag parses); same shape as its
      // lane-pool-acquire-* siblings above, excluded from the default suite for the same reason.
      'scripts/__tests__/lane-pool-acquire-wait-ms.test.mjs',
      // #3383 — same tier: real throwaway origin/reference/filler clones, real `git cherry`/`ls-remote`, real
      // spawned `lane-pool.mjs` CLI invocations (list/provision/acquire).
      'scripts/__tests__/lane-pool-squash-merge-and-litter-acquirable.test.mjs',
      // #3383-perf — same tier, plus a real PATH-shimmed git-spawn-counting wrapper (like its #2920 sibling).
      'scripts/__tests__/lane-pool-ahead-patch-equivalent-bounded-spawn.test.mjs',
      // #xn432dz — same tier: real throwaway origin/pool, a PATH git shim, real spawned (incl. concurrent)
      // `lane-pool.mjs list --acquirable` children proving the lease-first skip, cache and single-flight lock.
      'scripts/__tests__/lane-pool-list-cache.test.mjs',
      // same tier: list --acquirable per-lane verdict memo (real throwaway origin/pool, a PATH git shim).
      'scripts/__tests__/lane-pool-verdict-memo.test.mjs',
      // #3383 — same tier: real throwaway origin/pool, a PATH git shim (incl. an injected per-call delay),
      // real spawned CONCURRENT `lane-pool.mjs acquire` children proving auto-pick now shares the same
      // single-flight scan/cache `list --acquirable` uses, and that its total time is bounded.
      'scripts/__tests__/lane-pool-acquire-shares-scan-cache.test.mjs',
      // #3383 (coordinator follow-up) — same tier: real throwaway origin/pool, a PATH git shim (a per-call
      // sleep), real spawned CONCURRENT `lane-pool.mjs acquire` children proving the scan's own timeout is
      // independent of any one caller's --wait-ms.
      'scripts/__tests__/lane-pool-acquire-scan-wait-decouple.test.mjs',
      // #xj2k2pp — same tier: real throwaway origin/pool, a PATH git shim (a per-call sleep), real spawned
      // CONCURRENT `lane-pool.mjs acquire` children proving the shared-scan LOCK WAIT (as opposed to the
      // scan's own budget, its `lane-pool-acquire-scan-wait-decouple.test.mjs` sibling above) is bounded by
      // the caller's own --wait-ms.
      'scripts/__tests__/lane-pool-acquire-lock-contention.test.mjs',
      // #x5n4zn3 — same tier: real throwaway origin/reference/pool, a PATH git shim (this one deliberately
      // HANGS, ignoring SIGTERM), a real spawned `lane-pool.mjs status` child.
      'scripts/__tests__/lane-pool-hung-git-bounded.test.mjs',
      // #4025 — same tier: real throwaway origin/reference/pool, real spawned `lane-pool.mjs trim`/`provision`
      // children.
      'scripts/__tests__/lane-pool-trim.test.mjs',
      'scripts/__tests__/lane-pool-borrowers.test.mjs', // same tier: real spawned `trim`/`remove` on a throwaway pool
      'scripts/__tests__/lane-pool-acquirable-growth-cap.test.mjs',
      // #3383 — same tier: real throwaway origin/reference/pool, real spawned `lane-pool.mjs` acquire/provision
      // children, a PATH git shim for the remote-probe-failure case (mirrors its growth-cap sibling above).
      'scripts/__tests__/lane-pool-acquire-growth.test.mjs',
      // #4122 — same tier: real throwaway origin/reference/pool, real spawned `lane-pool.mjs acquire`/
      // `provision` children, a PATH git shim tracing lane git calls (proof of the free-lane-list fast path).
      'scripts/__tests__/lane-pool-acquire-free-list.test.mjs',
      // Same tier: real throwaway origin/reference/pool and 10 real spawned `lane-pool.mjs` children (one 5-lane
      // provision per file, then acquire/release/trim). It once ran ~30 and stalled unit shards 4 and 8 to the job cap.
      'scripts/__tests__/lane-pool-free-list-event-refresh.test.mjs',
      // #x96v5hl — same `lane-pool-trim.test.mjs` barrier-plus-real-concurrent-spawn technique (a real
      // `release`/`acquire` child paused mid-run via an env-var test seam, a second real concurrent CLI child
      // racing into that exact window): proof of the release/reap and stale-reclaim TOCTOU fixes.
      'scripts/__tests__/lane-pool-release-reap-race.test.mjs',
      'scripts/__tests__/lane-pool-stale-reclaim-race.test.mjs',
      'scripts/operations/__tests__/backlog-ops-integration.test.mjs',
      'scripts/operations/__tests__/dispatch-lane-integration.test.mjs',
      'scripts/operations/__tests__/gate-health-integration.test.mjs',
      'scripts/operations/__tests__/mutation-check-integration.test.mjs',
      'scripts/operations/__tests__/record-verdict-integration.test.mjs',
      'scripts/operations/__tests__/stage-pr-view-integration.test.mjs',
      // #xu2krte — a real `withRealRepo` git-conflict fixture plus a real (fake, cost-nothing) `claude` CLI
      // spawn/list/stop round trip; same tier as the two files immediately above it.
      'scripts/conveyor/__tests__/parked-pr-conflict-dispatch-integration.test.mjs',
      // #x5n4zn3 — same tier: a real spawned node driver + a real hanging `gh` shim on `PATH`.
      'scripts/conveyor/__tests__/parked-pr-conflict-hung-gh-bounded.test.mjs',
      // #3383 — the stateful fake-GitHub's own proof: real bare origin/clone + real `execFileSync('gh', …)`,
      // same tier as the two files immediately above it.
      'scripts/conveyor/__tests__/fake-gh-state.test.mjs',
      // #xpc3krl — the #2949 fidelity qualifier against the REAL `gh` binary: needs the real, unauthenticated
      // subprocess boundary this file's own header describes, which `vitest.setup.ts`'s sandbox-by-default
      // (a fake `gh` on PATH) would otherwise mask. Moved to the integration tier, which opts out of that
      // sandbox.
      'scripts/operations/__tests__/route-pr-outcome-io-live.test.mjs',
      // #3383 (xitk240) — the rest of the daemon scenario simulator: real spawned sleepers/daemon hosts, real
      // bare origins and lane pools. They belong to the integration tier only (vitest.integration.config.ts);
      // running them in the unit suite too is what put fake-claude-sessions on CI shard 4 for PR #2623.
      'scripts/conveyor/__tests__/sim-clock.test.mjs',
      'scripts/conveyor/__tests__/sim-scenarios-smoke.test.mjs',
      'scripts/conveyor/__tests__/sim-scenario-*.test.mjs',
      'scripts/operations/__tests__/fake-claude-sessions.test.mjs',
    ],
  },
  resolve: {
    alias: weAlias,
  },
});
