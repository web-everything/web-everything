/**
 * @file scripts/lib/repo-scan-tests.mjs
 * @description The REPO-SCANNING TEST manifest and its verify-time selection (#3887).
 *
 * WHY. `verify`'s default gate selects tests with `vitest related <changed files>`, i.e. tests that IMPORT a changed
 * file. A repo-scanning test (one that reads source files from disk to enforce a rule, e.g. "no hard-coded repo
 * slug") imports nothing, so it is never selected: a new file with a literal passed local verify and failed CI on
 * `multi-repo-checks.test.mjs` (PR #3887).
 *
 * THE FIX, WITHIN THE OPERATOR'S COST CONSTRAINT (no full suite — only the cost of checking the changed files).
 * Every scanning test is listed in {@link REPO_SCAN_TESTS} (the "mark"; a guard test fails when a new scanner is not
 * listed). When an added/changed/deleted file falls inside a scanner's reach, verify runs THAT scanner:
 *   - `scope: 'files'` — the test honours {@link SCAN_FILES_ENV} (a JSON array of changed repo-relative paths) and
 *     scans only those files, so the cost is the number of changed files, not the whole repo.
 *   - `scope: 'full'`  — the test genuinely cannot be scoped (it derives a whole-repo fact); it runs its full scan,
 *     but ONLY when a file inside its reach changed. Listed so the cost is visible and reviewable.
 * A scanner whose own inputs (its lib, data file, or the test itself) changed always runs FULL: the rule changed,
 * so every file must be re-judged.
 *
 * Pure: no fs, no child_process. `scopedScanFiles` reads only the env it is handed.
 */

import { isLintedScript } from './push-gate-lint.mjs';

/** Env var carrying the changed-file list (JSON array of repo-relative paths) a `scope: 'files'` scanner honours. */
export const SCAN_FILES_ENV = 'VERIFY_SCAN_FILES';

/**
 * Env var naming the directory a `scope: 'files'` scanner reads its sources from, instead of the live checkout. A test
 * that needs to prove the scanner catches a violating file points it at a throwaway tree, so the violation never
 * exists in the real tree where a concurrently running scanner (another vitest worker) could read it.
 */
export const SCAN_ROOT_ENV = 'VERIFY_SCAN_ROOT';

const SOURCE_EXT =/\.(mjs|cjs|js|ts|mts|cts)$/;
const inTree = (file, roots) => roots.some((r) => file.startsWith(`${r}/`));
const skipped = (file) => /(?:^|\/)(?:__tests__|__fixtures__|node_modules)(?:\/|$)/.test(file);

/**
 * @typedef {{test: string, scope: 'files'|'full', why: string, matches: (file: string) => boolean, inputs: string[]}} RepoScanTest
 * `matches` = does this changed path fall in the scanner's reach (a changed file the scanner would read).
 * `inputs`   = paths that define the scanner's RULE; a change to one runs the scanner full.
 */

/** @type {readonly RepoScanTest[]} */
export const REPO_SCAN_TESTS = Object.freeze([
  {
    test: 'scripts/ci/__tests__/ci-spec-light-tier.test.mjs', scope: 'files',
    why: 'pins the spec-tier workflow producer and full-CI reader interlock using a temporary workflow fixture',
    matches: (f) => f === '.github/workflows/ci.yml',
    inputs: ['scripts/ci/__tests__/ci-spec-light-tier.test.mjs'],
  },
  ...[
    'scripts/ci/__tests__/ci-fleet-key.test.mjs',
    'scripts/ci/__tests__/ci-timings-refresh-workflow.test.mjs',
    'scripts/__tests__/ci-fui-checkout-app-token.test.mjs',
    'scripts/ci/__tests__/pnpm-workflows.test.mjs',
  ].map(test => ({
    test, scope: 'full',
    why: 'Fleet-key, checkout-count, publication and install invariants require complete workflow evidence, including unchanged jobs and mutation fixtures',
    matches: f => test.includes('ci-timings-refresh-workflow')
      ? f === '.github/workflows/ci-timings-refresh.yml'
      : /^\.github\/workflows\/[^/]+\.ya?ml$/.test(f),
    inputs: [test],
  })),
  {
    test: 'scripts/ci/__tests__/fetch-main-history-limits.test.mjs', scope: 'full',
    why: 'every workflow that calls the history fetch needs a step limit a second attempt fits in, including a new workflow',
    matches: (f) => /^\.github\/workflows\/[^/]+\.ya?ml$/.test(f) || f === 'scripts/ci/fetch-main-history.sh',
    inputs: ['scripts/ci/__tests__/fetch-main-history-limits.test.mjs'],
  },
  {
    test: 'scripts/__tests__/deploy-security.test.mjs', scope: 'full',
    why: 'every outside action in every workflow and local action is named by id; local uses are followed across files, so a changed-file list would not show the whole path',
    matches: (f) => /^\.github\/(?:workflows|actions)\//.test(f) || /(?:^|\/)action\.ya?ml$/.test(f),
    inputs: ['scripts/__tests__/deploy-security.test.mjs'],
  },
  {
    test: 'scripts/ci/__tests__/locked-build.test.mjs', scope: 'full',
    why: 'no workflow builds pages beside a key or a write token, and deploy.yml and update-visual-baselines.yml run the locked build as written; reads every workflow and .nvmrc from disk',
    matches: (f) => /^\.github\/workflows\/[^/]+\.ya?ml$/.test(f) || f === '.nvmrc',
    inputs: ['scripts/ci/__tests__/locked-build.test.mjs', 'scripts/ci/locked-build.mjs', 'scripts/ci/copy-build-output.mjs'],
  },
  {
    test: 'scripts/lib/__tests__/could-let-somebody-in.test.mjs', scope: 'full',
    why: 'follows the imports of the deploy build, check-standards, the operations and the services from file to file, and looks for guard-like names and exports in every folder, so a changed-file list would not show the whole chain',
    matches: (f) => (/\.(?:[cm]?[jt]sx?|njk|html)$/.test(f) || /^src\/.*\.(?:md|liquid)$/.test(f)) && !skipped(f),
    inputs: ['scripts/lib/could-let-somebody-in.mjs','scripts/lib/__tests__/could-let-somebody-in.test.mjs'],
  },
  {
    test: 'scripts/conveyor/__tests__/planner-fact-cache-ttl.test.mjs', scope: 'files',
    why: 'pins review daemon cache construction using build-time source text in a temporary fixture',
    matches: (f) => f === 'skills-src/conveyor/review-daemon.mjs',
    inputs: ['scripts/conveyor/__tests__/planner-fact-cache-ttl.test.mjs'],
  },
  {
    test: 'scripts/__tests__/codex-start-guard-variables.test.mjs', scope: 'full',
    why: 'reads every guard and what it loads for the variables they read; a new one in any of those files has to be placed',
    matches: (f) => /^scripts\/(?:guard-[^/]*|backlog-guard|hooks\/run-pinned-guard|lib\/[^/]+|operations\/[^/]+|conveyor\/[^/]+)\.mjs$/.test(f),
    inputs: ['scripts/__tests__/codex-start-guard-variables.test.mjs', 'scripts/lib/codex-model-routing.mjs',
      'scripts/lib/codex-judge-spawn.mjs'],
  },
  {
    test: 'scripts/operations/__tests__/daemon-host-gate.test.mjs', scope: 'files',
    why: 'pins the live-only default guard and the gate cache opt-in boundary with temporary source fixtures',
    matches: (f) => ['scripts/lib/daemon-host-guard.mjs', 'scripts/operations/daemon-host-gate.mjs'].includes(f),
    inputs: ['scripts/operations/__tests__/daemon-host-gate.test.mjs'],
  },
  {
    test: 'scripts/__tests__/verify-lane.test.mjs', scope: 'files',
    why: 'pins unknown-subcommand refusal before target repository resolution',
    matches: (f) => f === 'scripts/verify-lane.mjs',
    inputs: ['scripts/__tests__/verify-lane.test.mjs'],
  },
  {
    test: 'scripts/conveyor/soak/__tests__/fixpresent-source.test.mjs',
    scope: 'files',
    why: 'pins the shrinking legacy fix-presence list against build-time break source fixtures',
    matches: (f) => f.startsWith('scripts/conveyor/soak/breaks/') && f.endsWith('.mjs'),
    inputs: ['scripts/conveyor/soak/fixpresent-grandfather.json', 'scripts/conveyor/soak/breaks-shape.mjs',
      'scripts/conveyor/soak/__tests__/fixpresent-source.test.mjs', 'scripts/push-gate-allowlist.json',
      'scripts/lib/push-gate-lint.mjs'],
  },
  {
    test: 'scripts/conveyor/soak/__tests__/fixpresent-lines.test.mjs',
    scope: 'full',
    why: 'every break reads source lines or markers anywhere under scripts/ and skills-src/ to recognise its repair; a changed-file list cannot say which break reads which file',
    // A marker is looked for in every tracked .mjs and .js file, wherever it is.
    matches: (f) => f === '.gitignore' || /\.(?:mjs|js)$/.test(f) || inTree(f, ['scripts', 'skills-src']),
    inputs: ['scripts/conveyor/soak/__tests__/fixpresent-lines.test.mjs'],
  },
  {
    test: 'scripts/lib/__tests__/drain-queue-safety-same-head-retry.test.mjs',
    scope: 'files',
    why: 'pins card-only shard evidence to the CI producer using workflow text in a temporary fixture',
    matches: (f) => f === '.github/workflows/ci.yml',
    inputs: ['scripts/lib/__tests__/drain-queue-safety-same-head-retry.test.mjs'],
  },
  {
    test: 'scripts/lib/__tests__/judge-spawn-probe-dir.test.mjs',
    scope: 'files',
    why: 'pins the juror dependency specifiers and repository identity policy using a temporary source fixture',
    matches: (f) => f === 'scripts/lib/judge-spawn.mjs',
    inputs: ['scripts/lib/__tests__/judge-spawn-probe-dir.test.mjs'],
  },
  {
    test: 'skills-src/conveyor/__tests__/launchd-templates.test.mjs',
    scope: 'full',
    why: 'template counts and required daemon names are whole-template-set invariants; scan all templates when a template or rule input changes',
    matches: (f) => /^skills-src\/conveyor\/(?:launchd\/)?com\.we\.[^/]+\.plist\.example$/.test(f),
    inputs: ['skills-src/conveyor/__tests__/launchd-templates.test.mjs', 'scripts/lib/privacy-terms.mjs',
      'scripts/settings/privacy-terms-allowlist.json', 'scripts/verify-settings.json', 'scripts/lib/node-heap-cap.mjs'],
  },
  {
    test: 'scripts/__tests__/review-set-label.accept-keeps-sendback.test.mjs',
    scope: 'files',
    why: 'pins the production pre-write refusal shape; runtime fixtures distinguish it from a post-comment refusal',
    matches: (f) => f === 'scripts/review-set-label.mjs',
    inputs: ['scripts/__tests__/review-set-label.accept-keeps-sendback.test.mjs', 'scripts/lib/repo-scan-tests.mjs'],
  },
  {
    test: 'scripts/__tests__/lane-pool-launch-lane-isolation.test.mjs',
    scope: 'files',
    why: 'pins launch-lane isolation and command wiring with extracted functions and private CLI fixtures',
    matches: (f) => f === 'scripts/lane-pool.mjs',
    inputs: ['scripts/lane-pool.mjs', 'docs/lane-pool-canonical-origin-spec.md'],
  },
  {
    test: 'scripts/__tests__/lane-pool-renew.test.mjs',
    scope: 'full',
    why: 'fixed-source mutex assertions inspect lane-pool marker mutations; real CLI renewal and recovery races exercise the shared implementation',
    matches: (f) => f === 'scripts/lane-pool.mjs',
    inputs: ['scripts/__tests__/lane-pool-renew.test.mjs', 'scripts/lib/lane-lease.mjs', 'scripts/lib/lane-lease-io.mjs'],
  },
  {
    test: 'scripts/conveyor/soak/__tests__/break-child-hermetic.test.mjs',
    scope: 'full',
    why: 'the real break child needs an isolated tracked runtime snapshot; reader and launcher changes must exercise both process boundaries',
    matches: (f) => ['scripts/conveyor/soak/run.mjs', 'scripts/conveyor/soak/red-green.mjs',
      'scripts/operations/review-job.mjs', 'scripts/lib/hermetic-tests.mjs', 'scripts/lib/under-test.cjs'].includes(f),
    inputs: ['scripts/conveyor/soak/__tests__/break-child-hermetic.test.mjs'],
  },
  {
    test: 'scripts/lib/__tests__/authorized-push.test.mjs',
    scope: 'files',
    why: 'joined pending exemption assumes authorized-push has no production importer; importer detection is exercised with an injected fixture tree',
    matches: (f) => f.startsWith('scripts/') && SOURCE_EXT.test(f) && !skipped(f) && !f.includes('/soak/'),
    inputs: ['scripts/lib/__tests__/authorized-push.test.mjs'],
  },
  {
    test: 'scripts/__tests__/pr-workflows-cancel-superseded.test.mjs',
    scope: 'files',
    why: 'retired runner labels are scoped to changed workflows; existing concurrency prefix invariants retain their whole-workflow check',
    matches: (f) => /^\.github\/workflows\/[^/]+\.ya?ml$/.test(f),
    inputs: ['scripts/__tests__/pr-workflows-cancel-superseded.test.mjs', 'scripts/lib/repo-scan-tests.mjs'],
  },
  {
    test: 'scripts/operations/__tests__/audit-nonconvergence.test.mjs',
    scope: 'files',
    why: 'keeps the explicitly invoked diagnostic free of production consumers and mutating adapters',
    matches: (f) => f.startsWith('scripts/') && /\.(mjs|cjs|js|ts)$/.test(f) && !skipped(f),
    inputs: ['scripts/operations/__tests__/audit-nonconvergence.test.mjs'],
  },
  {
    test: 'scripts/__tests__/push-gate-boundary.test.mjs',
    scope: 'files',
    why: 'pins raw-push site counts per tracked non-test script; rule or allowlist edits require the full inventory',
    matches: isLintedScript,
    inputs: ['scripts/lib/push-gate-lint.mjs', 'scripts/push-gate-allowlist.json', 'scripts/__tests__/push-gate-boundary.test.mjs'],
  },
  {
    test: 'scripts/__tests__/testing-notes-advisory.test.mjs',
    scope: 'full',
    why: 'validates incoming testing.md anchors across top-level agent docs and the complete topic directory; guide anchor changes can break unchanged callers, so the scan must keep both sides',
    matches: (f) => f === 'AGENTS.md' || /^docs\/agent\/[^/]+\.md$/.test(f)
      || f.startsWith('docs/agent/testing/') || f === 'scripts/check-standards.mjs',
    inputs: ['scripts/__tests__/testing-notes-advisory.test.mjs', 'scripts/__tests__/fixtures/testing-notes-main-links.json',
      'scripts/lib/testing-notes-advisory.mjs', 'scripts/lib/rules-loader.cjs'],
  },
  {
    test: 'scripts/__tests__/agent-launch-structure.test.mjs',
    scope: 'full',
    why: 'counts literal agent process launches under scripts and symlinked skills; a new launch site anywhere must be seen',
    matches: (f) => /\.mjs$/.test(f) && /^(scripts|skills-src)\//.test(f) && !/(?:^|\/)__tests__\//.test(f) && !/\.(test|spec)\./.test(f),
    inputs: ['scripts/__tests__/agent-launch-structure.test.mjs', 'scripts/lib/agent-launch-approved.json'],
  },
  {
    test: 'scripts/__tests__/capability-dispatch-only.test.mjs',
    scope: 'files',
    why: 'capability checks admit dispatch only; roster filtering and unapproved admission are forbidden per source file',
    matches: (f) => /\.(mjs|js|ts)$/.test(f) && !/(?:^|\/)(__tests__|node_modules)(?:\/|$)/.test(f)
      && !/\.(test|spec)\./.test(f)
      && (f === 'scripts/merge-ai-prs.mjs' || inTree(f, ['scripts/conveyor', 'skills-src/conveyor', 'scripts/operations'])),
    inputs: ['scripts/__tests__/capability-dispatch-only.test.mjs'],
  },
  {
    test: 'scripts/operations/__tests__/health-watch-lane-scan-boundary.test.mjs',
    scope: 'files',
    why: 'inventories health-watch and stale-state command/helper calls so new destructive lane actions require guard coverage',
    matches: (f) => ['scripts/conveyor/health-watch.mjs', 'scripts/operations/stale-state-io.mjs'].includes(f),
    inputs: ['scripts/operations/__tests__/health-watch-lane-scan-boundary.test.mjs'],
  },
  {
    test: 'scripts/lib/__tests__/constellation-ownership.test.mjs',
    scope: 'full',
    why: 'checks ownership coverage and CLI file/line totals against the complete tracked inventory; every repository path contributes, so changed-file scoping would lose the whole-repo assertions',
    matches: () => true,
    inputs: ['config/constellation-ownership.json', 'scripts/lib/constellation-ownership.mjs', 'scripts/lib/__tests__/constellation-ownership.test.mjs'],
  },
  {
    test: 'scripts/lib/__tests__/lane-git-diet.test.mjs',
    scope: 'files',
    why: 'every script naming an ops/* ref is a listed by-name reader or a known non-reader (lane fetches exclude ops/*)',
    matches: (f) => /\.mjs$/.test(f) && !skipped(f) && !/\.test\./.test(f) && inTree(f, ['scripts']),
    inputs: ['scripts/lib/lane-git-diet.mjs', 'scripts/lib/__tests__/lane-git-diet.test.mjs'],
  },
  {
    test: 'scripts/__tests__/lane-status-readers.test.mjs',
    scope: 'files',
    why: 'every script that reads a status through the shared lane git settings asks about nested repositories or is named with a reason',
    matches: (f) => /\.mjs$/.test(f) && !skipped(f) && !/\.test\./.test(f) && inTree(f, ['scripts']),
    inputs: ['scripts/lib/lane-git-hardening.mjs', 'scripts/__tests__/lane-status-readers.test.mjs'],
  },
  {
    test: 'scripts/conveyor/__tests__/pr-label-mirror.test.mjs',
    scope: 'full',
    why: 'enforces the ruling-needed reference allowlist: mirror reconciliation, verdict-swap removal, and readers',
    matches: (f) => /\.(?:[cm]?[jt]s|sh|bash|py)$/.test(f) && !f.includes('__tests__') && inTree(f, ['scripts']),
    inputs: ['scripts/conveyor/__tests__/pr-label-mirror.test.mjs'],
  },
  {
    test: 'scripts/lib/__tests__/exec-output-guard.test.mjs',
    scope: 'files',
    why: 'captured gh/git reads cannot exceed the per-file unbounded-output baseline',
    matches: (f) => /\.(mjs|js)$/.test(f) && !skipped(f) && !/\.test\./.test(f)
      && inTree(f, ['scripts', 'skills-src'])
      && !/^scripts\/lib\/(?:proc-read|exec-output-guard)\.mjs$/.test(f),
    inputs: ['scripts/lib/exec-output-guard.mjs', 'scripts/exec-output-baseline.json', 'scripts/lib/__tests__/exec-output-guard.test.mjs'],
  },
  {
    test: 'scripts/lib/__tests__/pr-comment-read-guard.test.mjs',
    scope: 'files',
    why: 'PR comment reads that bypass the full-thread helper (100-comment truncation) cannot exceed the per-file baseline',
    matches: (f) => /\.(mjs|js)$/.test(f) && !skipped(f) && !/\.test\./.test(f)
      && inTree(f, ['scripts', 'skills-src'])
      && !/^scripts\/(?:lib\/pr-comment-read-guard|conveyor\/pr-comments-complete)\.mjs$/.test(f),
    inputs: ['scripts/lib/pr-comment-read-guard.mjs', 'scripts/pr-comment-read-baseline.json', 'scripts/lib/__tests__/pr-comment-read-guard.test.mjs'],
  },
  {
    test: 'scripts/__tests__/multi-repo-checks.test.mjs',
    scope: 'files',
    why: 'every scanned source names its repo explicitly (gh --repo / no repo literal) — the #3887 case',
    matches: (f) => /\.(mjs|js|ts)$/.test(f) && !skipped(f) && !/\.test\./.test(f)
      && inTree(f, ['scripts/conveyor', 'scripts/operations', 'skills-src/conveyor', 'scripts/lib']),
    inputs: ['scripts/lib/multi-repo-scan.mjs', 'scripts/lib/we-only-checks.json', 'scripts/__tests__/multi-repo-checks.test.mjs'],
  },
  {
    test: 'scripts/lib/__tests__/login-decision-scan.test.mjs',
    scope: 'files',
    why: 'every line that compares a login is listed with a reason; our accounts are recognised by the account GitHub names',
    matches: (f) => /\.(mjs|cjs|js)$/.test(f) && !skipped(f) && !/\.(test|spec)\./.test(f) && inTree(f, ['scripts', 'skills-src']),
    inputs: ['scripts/lib/__tests__/login-decision-scan.test.mjs'],
  },
  {
    test: 'scripts/lib/__tests__/account-reader-sites.test.mjs',
    scope: 'full',
    why: 'every place that reads the account of a request, review or comment is listed; the table is of the whole repository',
    matches: (f) => /\.(mjs|cjs|js)$/.test(f) && !/\.(test|spec)\./.test(f) && inTree(f, ['scripts']),
    inputs: ['scripts/lib/__tests__/account-reader-sites.test.mjs'],
  },
  {
    test: 'scripts/lib/__tests__/no-search-backed-pr-list.test.mjs',
    scope: 'files',
    why: 'no pr/issue list call uses a search-backed label, search or author flag',
    matches: (f) => /\.(mjs|js)$/.test(f) && !skipped(f) && inTree(f, ['scripts', 'skills-src']),
    inputs: ['scripts/lib/no-search-backed-pr-list.mjs', 'scripts/lib/__tests__/no-search-backed-pr-list.test.mjs'],
  },
  {
    test: 'scripts/lib/__tests__/review-policy.conformance.test.mjs',
    scope: 'full',
    why: 'sweeps every source tree for vocabulary injection and DERIVES which files import review-core (a whole-repo fact: filesWalked / importers); not expressible per file',
    matches: (f) => SOURCE_EXT.test(f) && !skipped(f) && !f.startsWith('.'),
    inputs: ['scripts/lib/__tests__/review-policy.conformance.test.mjs'],
  },
  {
    test: 'scripts/lib/__tests__/permission-change.test.mjs',
    scope: 'full',
    why: 'pins SANDBOX_BEARING_FILES to every non-test script that spells a sandbox token (a whole-tree fact: a new sandbox-bearing script anywhere under scripts/ must update the fail-closed list)',
    matches: (f) => /\.(mjs|cjs|js|mts|ts|sh|bash|py)$/.test(f) && !skipped(f) && inTree(f, ['scripts']),
    inputs: ['scripts/lib/permission-change.mjs', 'scripts/lib/__tests__/permission-change.test.mjs'],
  },
  {
    test: 'scripts/__tests__/element-member-name-conformance.test.mjs',
    scope: 'full',
    why: 'no property or method of a block contract takes the name of a built-in element member with another type; reads the contracts from disk, so a contract change must re-run it',
    matches: (f) => /^src\/_data\/blocks\/[^/]+\.json$/.test(f),
    inputs: ['scripts/__tests__/element-member-name-conformance.test.mjs'],
  },
  {
    test: 'scripts/operations/__tests__/worker-result.test.mjs',
    scope: 'full',
    why: 'asserts the legacy outcome mapping is total over every `--outcome=` word in skills-src/**/*-brief*.md (item 117 S1); reads the briefs, so a brief change must re-run it',
    matches: (f) => /^skills-src\/.*-brief[^/]*\.md$/.test(f),
    inputs: ['scripts/operations/worker-result.mjs', 'schemas/worker-result.v1.json', 'scripts/operations/__tests__/worker-result.test.mjs'],
  },
  {
    test: 'scripts/__tests__/browser-test-folders.test.mjs',
    scope: 'full',
    why: 'every folder under tests/ and blocks/ with Playwright specs is run by CI or listed with a reason (a whole-tree fact); a spec or CI workflow change can break it',
    matches: (f) => f === '.github/workflows/ci.yml' || (f.endsWith('.spec.ts') && inTree(f, ['tests', 'blocks'])),
    inputs: ['scripts/__tests__/browser-test-folders.test.mjs'],
  },
  {
    test: 'scripts/__tests__/plug-summary-markup.test.mjs',
    scope: 'full',
    why: 'reads every plug record and its description page (markup allow-list, retirement wording), importing none of them',
    matches: (f) => inTree(f, ['src/_data/plugs', 'src/_includes/plug-descriptions']),
    inputs: ['scripts/__tests__/plug-summary-markup.test.mjs'],
  },
  {
    test: 'scripts/lib/__tests__/front-matter.test.mjs', scope: 'full',
    why: 'every script under scripts/, src/_data/ and eleventy/ reads front matter through one reader; a changed-file list would miss a script that stops doing so',
    matches: (f) => /^(?:scripts|src\/_data|eleventy)\/.*\.[cm]?[jt]s$/.test(f) && !skipped(f),
    inputs: ['scripts/lib/front-matter.cjs'],
  },
]);

/**
 * Repo-scanning tests that exist but are DELIBERATELY not run by the verify scanner step, each with the reason.
 * The guard test requires every detected scanner to be in {@link REPO_SCAN_TESTS} or here — so adding a scanner
 * forces a decision, and this list is the standing record of what verify still leaves to CI.
 * When a deferral relies on dependency selection, require a named contract test that exercises the real
 * related-test selector for every promised dependency, and cite that test in the reason.
 * @type {Readonly<Record<string, string>>}
 */
export const DEFERRED_SCAN_TESTS = Object.freeze({
  'scripts/lib/__tests__/lane-salvage-config.test.mjs': 'false positive: its readdirSync walk lists only the save store it made under mkdtemp, to check folder and file modes, never the live repo; imports lane-salvage.mjs, so vitest related selects it when the save changes',
  'scripts/ci/__tests__/shard-assign.test.mjs': 'repo scan: a tracked file with test cases can be anywhere, so no path scope is narrower than the source tree; the CI unit shards run it, as "the unit suite finds the inventory check that is deferred to its shards" in repo-scan-tests.test.mjs holds',
  'scripts/lib/__tests__/disk-floor.test.mjs':'fixed-source contract test: imports the three checked sources through ?raw and reads only temporary mirrors, never enumerates the repo; dependency selection is covered in-file by "selects disk-floor for every fixed-source contract dependency"',
  'scripts/readiness/__tests__/bundle-scan-tracked-sources-clean.test.mjs': 'fixed-source contract test: imports every checked source through ?raw and reads only temporary mirrors, never enumerates the repo; dependency selection is covered in-file by "selects bundle-scan-tracked-sources-clean for every source and scanner dependency"',
  'scripts/readiness/__tests__/heavy-admission-sandbox-preflight.test.mjs': 'false positive: readdirSync(join(root, ...)) lists only mkdtemp sandbox-preflight fixtures to assert tombstone cleanup and preservation; imports heavy-admission.mjs, so vitest related selects it when admission changes',
  'scripts/readiness/__tests__/heavy-admission.test.mjs': 'false positive: readdirSync(join(root, ...)) lists only temporary admission lock fixtures to assert reclaim stays inside the granted pool; imports heavy-admission.mjs and file-locks.mjs, so vitest related selects it when either implementation changes',
  'scripts/__tests__/lane-pool-acquire-branch-missing.test.mjs': 'fixed-source integration test: extracts named Git wrappers, liveRemoteBranchProbe and laneVerdictFingerprint from lane-pool.mjs; directory reads and git operations use private temporary repositories, never a repo-wide rule scan; CI runs it and verify selects it when the test itself changes',
  'scripts/conveyor/__tests__/stand-down.test.mjs': 'fixed-source contract test: reads the named fix-agent brief and stand-down module, never enumerates the repo; shell execution uses temporary fixture roots; CI runs it on every PR and verify runs it when the test itself changes',
  'scripts/operations/__tests__/direct-exec-tripwire.test.mjs': 'static tripwire: reads three named dispatch modules and walks scripts/ once for launch call sites; small and hermetic; CI runs it on every PR and verify runs it when the test file itself changes',
  'scripts/lib/__tests__/file-class-policy.test.mjs': 'one record-only check walks scripts/ to assert no other script imports the file-class engine; it loads the engine so vitest related selects it when the engine changes, and CI runs it on every PR',
  'scripts/lib/__tests__/settings-registry.test.mjs': 'false positive: git ls-files checks only the named generated settings-registry.md path is untracked; it does not enumerate the repo for a rule scan, and imports settings-registry.mjs so vitest related selects it when the generator changes',
  'scripts/lib/__tests__/deps-job-no-packages.test.mjs': 'walks the static import closure of deps-job.mjs; small hermetic parse; CI runs it on every PR and verify runs it when the test file itself changes',
  'scripts/conveyor/soak/breaks/gh-log-escape-sequences-block-ci-heal.soak.test.mjs': 'false positive: its readdirSync calls only list scripts/ to symlink a throwaway pre-fix tree under mkdtemp for the break replay; it asserts a planner outcome, never a repo rule; the soak lane runs it',
  'scripts/lib/__tests__/gh-ci-log.test.mjs': 'whole-tree structural check that every job-log reader under scripts/ and skills-src/ uses the shared gh-ci-log helper or is on its explicit deferred allowlist; it imports gh-ci-log.mjs so `vitest related` selects it when the helper changes, and CI runs it for any new bypass elsewhere',
  'scripts/lib/__tests__/daemon-host-guard.test.mjs': 'false positive: readdirSync(join(root, ...)) lists only mkdtemp host-identity fixtures to assert atomic publication and cleanup; imports daemon-host-guard.mjs, so vitest related already selects it when the guard changes',
  'scripts/operations/__tests__/daemon-preflight.test.mjs': 'false positive: readdirSync(join(root, ...)) lists only mkdtemp identity fixtures to assert read-only behavior; reads named checkout files without scanning the repo and imports daemon-preflight.mjs, so vitest related already selects it when preflight changes',
  'scripts/conveyor/__tests__/reconcile-pass-read-only.test.mjs': 'false positive: recursively snapshots only its mkdtemp cache fixture to assert zero writes, never the live repo; imports reconcile-pass.mjs, so vitest related already selects it when reconciliation changes',
  'scripts/readiness/__tests__/forge-cache-prune-running-record.test.mjs': 'false positive: its `snapshotBinding` readdir walk enumerates only the mkdtemp fixture tree it builds, never the live repo; a hermetic prune-record test, not a repo rule scanner',
  'scripts/__tests__/daemon-heavy-spawn-lint.test.mjs': 'repo scan: reads and TypeScript-parses every non-test .mjs under scripts/ (all subdirectories) plus skills-src/conveyor for unadmitted heavy child_process spawns; the lint helper is unit-tested hermetically and CI runs the full test',
  'scripts/readiness/__tests__/forge-r352-sample-secret-files.test.mjs': 'false positive: reads a fixed list of 14 named files plus a readdirSync of backlog/ only to locate four cards by number; not a repo-wide rule scanner',
  'scripts/readiness/__tests__/forge-exec-run.test.mjs': 'false positive: its `function walk(` is inside a string fixture and an in-memory snapshot checker; it enumerates only mkdtemp fixtures, never the live repo (also red on #6017)',
  'scripts/backlog/__tests__/number-at-birth-cli.test.mjs': 'false positive: readdirSync(join(root, ...)) enumerates only the mkdtempSync CLI fixture backlog, never the live repo; this is a hermetic CLI integration test, not a repo rule scanner',
  'scripts/__tests__/stdout-flush.test.mjs': 'its one-home drain-loop guard lives in a test the default vitest config excludes (runs under vitest.integration.config.ts with real child processes), so `vitest run <file>` cannot select it; CI runs it',
  'scripts/__tests__/check-standards.test.mjs': 'asserts over the real tracked tree via check-standards itself; the verify gate already runs `check:standards --local --files=<changed>`',
  'bun-trial/scripts/lib/__tests__/standards-sections.test.mjs': 'native bun:test copy of the entry below, run only by the bun trial (we:bun-trial/), never by vitest; vitest stays the gate',
  'scripts/lib/__tests__/constellation-boundary.test.mjs': 'one case counts the imports of the whole tree through the same function as check:standards, which runs it on every change; the other cases read only throwaway repositories',
  'scripts/lib/__tests__/standards-sections.test.mjs': 'runs check-standards itself and imports the section registry it pins (standards-sections.mjs), so `vitest related` already selects it when the registry changes; not a rule scan',
  'scripts/__tests__/check-standards-rules-backlog-integrity.test.mjs': 'walks backlog/ cards; a backlog/ change already runs check:standards UNSCOPED in the same gate',
  'scripts/__tests__/check-standards-rules-conformance-gates.test.mjs': 'classifies every tracked src/** path; the same rule runs in check:standards',
  'scripts/__tests__/check-backlog-item.test.mjs': 'reads one backlog dir to assert an id is absent; not a rule scan',
  'scripts/design-refs/__tests__/taxonomy.test.mjs': 'validates design-refs sidecar data under its own tree, selected by its own inputs',
  'scripts/lib/__tests__/decision-docket-real-cards.test.mjs': 'parses real backlog cards; a backlog/ change already runs check:standards UNSCOPED',
  'scripts/review-corpus/__tests__/gates.test.mjs': 'reads one named backlog card as a fixture; not a rule scan',
  'scripts/conveyor/__tests__/fix-procedure.test.mjs': 'walks skills-src markdown for `--repo` on fix-* commands; markdown-only reach, large file, follow-up',
  'scripts/lib/__tests__/daemon-rebuild.test.mjs': 'walks a throwaway git dir it created, not the repo',
  'scripts/lib/__tests__/raised-by.test.mjs': 'lists raised-by records in a throwaway fixture root, not the repo; imports raised-by.mjs and card-dedupe.mjs, so vitest related selects it when those implementations change',
  'scripts/lib/__tests__/collect-run-closure.test.mjs': 'walks an in-memory source map with injected readFile/exists callbacks, not the repo; imports skip-unrelated.mjs, so vitest related already selects it when that implementation changes',
  'scripts/operations/__tests__/unsized-kind-callers.test.mjs': 'greps scripts/ for a never-sized kind paired with a size (#x0h3pe4); cheap to run in CI, and every caller it guards also has its own wiring test',
  'scripts/lib/__tests__/settings-files.test.mjs': 'one test walks scripts/ to pin the direct readers of the legacy dispatch-settings.json to LEGACY_ONLY_READERS; it is a small walk, and it is also selected by `vitest related` whenever settings-files.mjs changes; a brand-new direct reader is caught by CI',
  'scripts/lib/__tests__/merge-queue-enqueue.test.mjs': 'one test greps scripts/ for any sender of the enqueue mutation other than merge-queue-enqueue.mjs (PR 4708); a small walk that is also selected by `vitest related` whenever merge-queue-enqueue.mjs changes, and a new sender elsewhere is caught by CI',
  'scripts/lib/__tests__/merge-owner-check.test.mjs': 'one test walks scripts/ and skills-src/ for a place that merges or enqueues without asking the merge owner command; a small walk, selected by `vitest related` when merge-owner-check.mjs changes, and a new sender elsewhere is caught by CI',
  'scripts/operations/__tests__/audit-verdict.test.mjs': 'two cases read tracked modules: the review authorization family and its direct imports, and the settings files every audit-floor module names; bounded walks that `vitest related` selects whenever the audit rubric modules change, and a new unprotected import or settings file in another module is caught by CI',
  'scripts/operations/__tests__/run.test.mjs':'lists a throwaway run directory, not the repo',
  'scripts/lib/__tests__/verify-retry-context.test.mjs': 'false positive: its git ls-files call is inside a probe script written into a mkdtemp repository, never run on the live repo',
  'scripts/conveyor/__tests__/review-referral-hold.test.mjs': 'false positive: lists backlog/ only to name one existing card for a fixture; not a rule over the cards',
  'scripts/operations/__tests__/review-loop-cli.test.mjs': 'lists a throwaway temp root, not the repo',
  'scripts/__tests__/review-set-label.approval-prevention-filing.test.mjs': 'lists a throwaway temp root, not the repo',
  'scripts/readiness/__tests__/forge-exec-run.test.mjs': 'false positive: its fake npm walks the mkdtemp work directory it executes in (readdirSync of a throwaway fixture tree), never the live repo; a hermetic runner test, not a repo rule scanner',
  'scripts/__tests__/check-standards-rules-registry-validators.test.mjs': 'repo scan: runs the registry rules over the real src/_data, reports/, src/*.njk and backlog/ files; the same rules run in check:standards',
  'scripts/__tests__/lane-verify-deferred.test.mjs': 'one case asks git grep which files under scripts/ name the deferred module; verify leaves it to CI\'s unit shards, and the measured choice always holds it',
  'scripts/__tests__/test-tmp-root.test.mjs': 'one case lists the vitest configs at the top of the repo and reads each; verify leaves it to CI\'s unit shards, and the measured choice always holds it',
  'scripts/__tests__/undeclared-deps.test.mjs': 'repo scan: reads the imports of every tracked source under scripts/ and src/; verify leaves it to CI\'s unit shards, and the measured choice always holds it',
  'scripts/conveyor/flows/__tests__/real-flows.test.mjs': 'checks the real flow files: that each place they cite exists, and the names of the backlog cards; verify leaves it to CI\'s unit shards, and the measured choice always holds it',
  'scripts/lib/__tests__/audit-path.test.mjs': 'two cases ask every tracked path for its plain form; they read names, no contents; verify leaves it to CI\'s unit shards, and the measured choice always holds it',
  'scripts/lib/__tests__/dispatch-bg-isolation.test.mjs': 'one case lists the top of scripts/ to link every file of it into a throwaway checkout; not a rule over those files; verify leaves it to CI\'s unit shards, and the measured choice always holds it',
  'scripts/lib/__tests__/dispatch-routing-policy.test.mjs': 'one case copies every module of scripts/lib into a throwaway folder and runs the routing there; not a rule over those files; verify leaves it to CI\'s unit shards, and the measured choice always holds it',
  'scripts/lib/__tests__/operation-io-fidelity.test.mjs': 'repo scan: one rule over the -io.mjs modules of scripts/operations and their tests; the same rule runs in check:standards',
  'scripts/lib/__tests__/output-mix.test.mjs': 'two cases class every path of the last commit; they read names, no contents; verify leaves it to CI\'s unit shards, and the measured choice always holds it',
  'scripts/lib/__tests__/static-selection-edges.test.mjs': 'one case builds the import graph of every tracked source; it is slow; verify leaves it to CI\'s unit shards, and the measured choice always holds it',
});

/**
 * Tests whose result depends on files that neither their imports nor a file name lead to: they walk the tree or a
 * folder of it, ask git for the tracked files, run a compiler or the standards check over them, or read records by a
 * name built at run time. Each belongs in every choice of affected tests, whatever changed, the slow ones too. The
 * measured choice holds them; verify's local gate does not run them all, because of what they cost.
 * @type {readonly string[]}
 */
export const WHOLE_REPO_TESTS = Object.freeze([
  ...['incomplete-results', 'page-address', 'rule-rows', 'schema', 'types']
    .map((name) => `conformance-vectors/__tests__/${name}.test.ts`),
  ...['backlog-normalize-scope', 'block-examples', 'block-summary-text']
    .map((name) => `src/_data/__tests__/${name}.test.ts`),
  'webcases/__tests__/requirementValidator.test.ts',
  ...['check-backlog-item', 'check-standards', 'check-standards-rules-backlog-integrity',
    'check-standards-rules-conformance-gates', 'check-standards-rules-lock-point-and-exports',
    'check-standards-rules-registry-validators', 'daemon-heavy-spawn-lint', 'gen-cem', 'held-cards-io',
    'intents-plugs-fold-acceptance', 'intents-plugs-fold-contracts', 'lane-verify-deferred', 'priority-order',
    'repo-scan-tests', 'stdout-flush', 'test-tmp-root', 'undeclared-deps']
    .map((name) => `scripts/__tests__/${name}.test.mjs`),
  'scripts/backlog/__tests__/backlog-guard-handnumber.test.mjs',
  ...['ci-secrets', 'coverage-reach', 'shard-assign', 'test-selection-measure-workflow']
    .map((name) => `scripts/ci/__tests__/${name}.test.mjs`),
  'scripts/conveyor/__tests__/fix-procedure.test.mjs',
  'scripts/conveyor/__tests__/stand-down-auto-proceed.test.mjs',
  'scripts/conveyor/flows/__tests__/real-flows.test.mjs',
  'scripts/design-refs/__tests__/taxonomy.test.mjs',
  ...['audit-path', 'codex-model-routing', 'constellation-boundary', 'decision-docket-real-cards',
    'delivery-flow-readers', 'deps-job-no-packages', 'dispatch-bg-isolation', 'dispatch-routing-policy',
    'file-class-policy', 'gh-ci-log', 'merge-gate-inventory', 'merge-owner-check', 'merge-queue-enqueue',
    'operation-io-fidelity', 'output-mix', 'review-log-claims', 'settings-files', 'standards-sections',
    'static-selection-edges', 'technical-configurator-url']
    .map((name) => `scripts/lib/__tests__/${name}.test.mjs`),
  ...['audit-verdict', 'direct-exec-tripwire', 'unsized-kind-callers']
    .map((name) => `scripts/operations/__tests__/${name}.test.mjs`),
]);

/** A soak test starts programs by their path, which no import shows. */
const SOAK_TEST = /^scripts\/conveyor\/soak\/.*\.soak\.test\.mjs$/;

/**
 * What a choice of affected tests holds besides what it reaches from the changed files: the whole-repo tests, the
 * scanners whose reach holds a changed file, and every soak test once anything under `scripts/` changed. It only adds.
 * Pure: `files` is the checkout's file list, and nothing outside it is named.
 * @param {{changedFiles: string[], files: string[]}} args
 * @returns {string[]}
 */
export function wholeRepoChoice({ changedFiles, files }) {
  if (!changedFiles.length) return [];
  const present = new Set(files);
  const { scoped, full, widened } = selectScanTests({ changedFiles, fileExists: (f) => present.has(f) });
  const soak = changedFiles.some((f) => f.startsWith('scripts/')) ? files.filter((f) => SOAK_TEST.test(f)) : [];
  return [...new Set([
    ...WHOLE_REPO_TESTS.filter((f) => present.has(f)),
    ...[...scoped, ...full, ...widened].map((e) => e.test),
    ...soak,
  ])].sort();
}

/** The marker every manifest test must carry in its own header so a reader of the test sees it is a verify scanner. */
export const SCAN_TEST_TAG = '@repo-scanning-test';

/**
 * Which scanners must run for this diff, and how. Pure.
 * @param {{changedFiles: string[]|null|undefined, fileExists?: (repoRelativePath: string) => boolean}} args
 *   repo-relative added/changed/deleted paths; `fileExists` says whether THIS checkout has the scanner test
 * @returns {{scoped: RepoScanTest[], full: RepoScanTest[], widened: RepoScanTest[], scopedFiles: string[]}}
 *   `scoped` run with {@link SCAN_FILES_ENV}=scopedFiles; `full` are `scope: 'full'` scanners (they ignore the env, so
 *   they share the scoped invocation and its vitest startup); `widened` are scopable scanners whose own rule/data
 *   changed, so they must run with NO scope, in their own invocation.
 */
export function selectScanTests({ changedFiles, fileExists = () => true }) {
  const files = Array.isArray(changedFiles) ? changedFiles : [];
  const scoped = [];
  const full = [];
  const widened = [];
  const scopedFiles = new Set();
  for (const entry of REPO_SCAN_TESTS) {
    // A sibling checkout (plateau-app, frontierui) or a fixture repo does not carry these tests: nothing to run there.
    if (!fileExists(entry.test)) continue;
    const reach = files.filter((f) => entry.matches(f));
    const inputChanged = files.some((f) => entry.inputs.includes(f));
    if (!reach.length && !inputChanged) continue;
    if (entry.scope === 'full') full.push(entry);
    else if (inputChanged) widened.push(entry);
    else { scoped.push(entry); reach.forEach((f) => scopedFiles.add(f)); }
  }
  return { scoped, full, widened, scopedFiles: [...scopedFiles].sort() };
}

/**
 * The scan scope a `scope: 'files'` test reads: `null` = scan everything (env unset), else the changed-file Set.
 * Malformed input throws — a scoped run must never silently widen or narrow to something the gate did not choose.
 * @param {Record<string, string|undefined>} [env]
 * @returns {Set<string>|null}
 */
export function scanScope(env = process.env) {
  const raw = env?.[SCAN_FILES_ENV];
  if (raw === undefined || raw === '') return null;
  const parsed = JSON.parse(raw);
  if (!Array.isArray(parsed) || parsed.some((p) => typeof p !== 'string')) throw new Error(`${SCAN_FILES_ENV} must be a JSON array of paths`);
  return new Set(parsed);
}

/** The directory a scanner reads sources from: {@link SCAN_ROOT_ENV} when set, else `defaultRoot` (the live checkout). */
export function scanRoot(defaultRoot, env = process.env) {
  const raw = env?.[SCAN_ROOT_ENV];
  return raw === undefined || raw === '' ? defaultRoot : raw;
}

/** Narrow `files` (repo-relative) to the scan scope; unchanged when the scope is `null` (full scan). */
export function scopedScanFiles(files, env = process.env) {
  const scope = scanScope(env);
  return scope ? files.filter((f) => scope.has(f)) : files;
}

/** Shell-quote for embedding in a gate command. */
function shellQuote(str) {
  return `'${String(str).replace(/'/g, `'\\''`)}'`;
}

/**
 * The gate commands (run in order after the related-tests half) for this diff. Empty when no scanner is in reach.
 * @param {{changedFiles: string[]|null|undefined, fileExists?: (repoRelativePath: string) => boolean}} args
 * @returns {string[]}
 */
export function scanCommands({ changedFiles, fileExists }) {
  const { scoped, full, widened, scopedFiles } = selectScanTests({ changedFiles, fileExists });
  const cmds = [];
  const together = [...scoped, ...full];
  if (together.length) {
    cmds.push(`${SCAN_FILES_ENV}=${shellQuote(JSON.stringify(scopedFiles))} npx vitest run ${together.map((e) => shellQuote(e.test)).join(' ')}`);
  }
  if (widened.length) cmds.push(`npx vitest run ${widened.map((e) => shellQuote(e.test)).join(' ')}`);
  return cmds;
}
