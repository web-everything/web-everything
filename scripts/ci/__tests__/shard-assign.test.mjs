// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { appendFileSync, chmodSync, closeSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readSync, realpathSync, renameSync, rmSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import micromatch from 'micromatch';
import ts from 'typescript';
import yaml from 'js-yaml';
import { assignByTime, balanceRatio, predictedBalance, staleRatio, median, ambiguousFilters, timingsFromReports, parseShardArg, listUnitTestFiles, listTestFiles, loadTimings, assertTimingKeys, formatUpdatedTimings, REPO_ROOT, TIMINGS_FILE, readBounded, readCommitted } from '../shard-assign.mjs';
import { validateNoDuplicateManifestKeys } from '../../check-standards-rules.mjs';
import { listAllSoakFiles, shardFiles } from '../../conveyor/soak/shard-files.mjs';
import { classifyTests } from '../coverage-reach.mjs';
import { UNIT_COVERED_GROUPS, SOAK_GROUPS } from '../mq-result-reuse.mjs';

// Every call goes through to the real file system; `closeSync` and `realpathSync` are also recorded.
vi.mock('node:fs', async (importOriginal) => {
  const fs = await importOriginal();
  const closeSync = vi.fn(fs.closeSync);
  const realpathSync = vi.fn(fs.realpathSync);
  return { ...fs, closeSync, realpathSync, default: { ...fs, closeSync, realpathSync } };
});

beforeEach(() => {
  vi.stubEnv('GITHUB_ACTIONS', 'true');
  vi.stubEnv('GITHUB_WORKFLOW', 'Refresh CI test timings');
});
afterEach(() => vi.unstubAllEnvs());

describe('shard-assign — balance by measured time (card 11)', () => {
  const files = ['a', 'b', 'c', 'd', 'e', 'f'];
  const timings = { a: 60, b: 30, c: 30, d: 20, e: 10, f: 10 };

  it('puts every file in exactly one shard', () => {
    const shards = assignByTime(files, timings, 3);
    const flat = shards.flat();
    expect(flat.sort()).toEqual([...files].sort());
  });

  it('keeps shard loads within the heaviest single file of each other', () => {
    const shards = assignByTime(files, timings, 3);
    const loads = shards.map((s) => s.reduce((n, f) => n + timings[f], 0));
    expect(Math.max(...loads) - Math.min(...loads)).toBeLessThanOrEqual(Math.max(...Object.values(timings)));
    expect(Math.max(...loads)).toBe(60); // 160 total / 3 shards, the 60s file alone is the floor
  });

  it('is deterministic and independent of input order', () => {
    expect(assignByTime([...files].reverse(), timings, 3)).toEqual(assignByTime(files, timings, 3));
  });

  it('assigns an unknown file exactly once using its suite median', () => {
    const timings = { a: 9, b: 5, c: 1 };
    const files = ['a', 'b', 'c', 'new'];
    const shards = assignByTime(files, timings, 2);
    expect(median(Object.values(timings))).toBe(5);
    expect(shards).toEqual([['a', 'c'], ['b', 'new']]);
    expect(shards).toEqual(assignByTime(files, { ...timings, new: 5 }, 2));
    expect(shards.flat().filter(file => file === 'new')).toHaveLength(1);
    expect(shards.flat().sort()).toEqual([...files].sort());
  });

  it('more shards than files leaves extra shards empty, not erroring', () => {
    expect(assignByTime(['a'], { a: 1 }, 3).filter((s) => s.length === 0).length).toBe(2);
  });

  it('rejects a bad shard count', () => {
    expect(() => assignByTime(files, timings, 0)).toThrow();
  });
});

describe('shard-assign — the groups CI runs hold every real test file exactly once', () => {
  const once = (groups, files) => {
    expect(groups.every((group) => group.length > 0)).toBe(true);
    expect(groups.flat().sort()).toEqual([...files].sort());
  };

  it('unit: the covered groups and the group without coverage', async () => {
    const files = await listUnitTestFiles();
    // Use the real config through this runner's TS loader. Starting a second runner here makes its
    // CommonJS config loader probe host lane ancestors outside the hermetic checkout.
    const { default: config } = await import('../../../vitest.config.ts');
    const { covered, nocov } = await classifyTests(files, { include: config.test.coverage.include });
    const { unit } = loadTimings();
    once([...assignByTime(covered, unit, UNIT_COVERED_GROUPS), ...assignByTime(nocov, unit, 1)], files);
  }, 120_000);

  it('soak: the config the shards run under discovers every assigned file', async () => {
    // The runner hands the files to vitest as filters, so a file the config leaves out is silently not run.
    const discovered = new Set(await listTestFiles(REPO_ROOT, 'vitest.soak.config.ts'));
    expect(listAllSoakFiles().filter((file) => !discovered.has(file))).toEqual([]);
  }, 30_000);

  it('soak: every group', () => {
    once(Array.from({ length: SOAK_GROUPS }, (_, i) => shardFiles({ shard: i + 1, total: SOAK_GROUPS })), listAllSoakFiles());
  });
});

describe('shard-assign — a committed file is read at its own place only', () => {
  let root;
  beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'shard-place-')); });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('reads nothing when the file is not allowed', () => {
    const file = join(root, 'a.json');
    writeFileSync(file, '{}');
    const read = vi.fn(readSync);
    expect(readBounded(file, 100, read, () => false)).toBeUndefined();
    expect(read).not.toHaveBeenCalled();
    expect(readBounded(file, 100, read, () => true)).toBe('{}');
  });

  it('refuses a file whose folder is replaced while it is opened', () => {
    const [checkout, outside] = [join(root, 'checkout'), join(root, 'outside')];
    for (const folder of [checkout, outside]) mkdirSync(folder);
    writeFileSync(join(outside, 'a.json'), '"outside"');
    symlinkSync(outside, join(checkout, 'ci'));
    const real = realpathSync.getMockImplementation();
    realpathSync.mockImplementationOnce((path) => { // the outside file is open now; a real folder takes the link's place
      rmSync(join(checkout, 'ci'));
      mkdirSync(join(checkout, 'ci'));
      writeFileSync(join(checkout, 'ci', 'a.json'), '"inside"');
      return real(path);
    });
    expect(() => readCommitted(checkout, 'ci/a.json', JSON.parse)).toThrow('must be a readable regular file');
    expect(readCommitted(checkout, 'ci/a.json', JSON.parse)).toBe('inside');
  });

  it('reads the new content when the file is replaced while it is read', () => {
    writeFileSync(join(root, 'a.json'), '"old"');
    const real = realpathSync.getMockImplementation();
    realpathSync.mockImplementationOnce((path) => { // the old file is open now; a writer renames the new one over it
      writeFileSync(join(root, 'a.json.pending'), '"new"');
      renameSync(join(root, 'a.json.pending'), join(root, 'a.json'));
      return real(path);
    });
    expect(readCommitted(root, 'a.json', JSON.parse)).toBe('new');
  });

  it('says so, after a few tries, when the file is replaced every time', () => {
    writeFileSync(join(root, 'a.json'), '"old"');
    const real = realpathSync.getMockImplementation();
    let replaced = 0;
    realpathSync.mockImplementation((path) => {
      if (path === join(root, 'a.json')) {
        writeFileSync(join(root, 'a.json.pending'), `"${replaced += 1}"`);
        renameSync(join(root, 'a.json.pending'), path);
      }
      return real(path);
    });
    try {
      expect(() => readCommitted(root, 'a.json', JSON.parse)).toThrow('a.json: was replaced while it was read');
      expect(replaced).toBe(3);
    } finally {
      realpathSync.mockImplementation(real);
    }
  });

  it.each(['../outside/a.json', 'ci/../../outside/a.json', 'absolute'])('reads nothing by a name that leaves the checkout: %s', (given) => {
    const [checkout, outside] = [join(root, 'checkout'), join(root, 'outside')];
    for (const folder of [checkout, outside]) mkdirSync(folder);
    writeFileSync(join(outside, 'a.json'), '{}');
    const name = given === 'absolute' ? join(outside, 'a.json') : given;
    expect(() => readCommitted(checkout, name, JSON.parse)).toThrow('is not a file within the checkout');
    expect(() => loadTimings(join(outside, 'a.json'), checkout)).toThrow('is not a file within the checkout');
  });
});

describe('shard-assign — vitest substring-filter guard', () => {
  it('flags a filter that is a substring of another test path', () => {
    expect(ambiguousFilters(['x/a.test.ts'], ['x/a.test.ts', 'x/a.test.tsx'])).toEqual([['x/a.test.ts', 'x/a.test.tsx']]);
    expect(ambiguousFilters(['x/a.test.ts'], ['x/a.test.ts', 'x/b.test.ts'])).toEqual([]);
  });
});

describe('shard-assign — timings from vitest json reports', () => {
  it('rejects report filenames outside the checkout instead of storing parent-traversing keys', () => {
    const report = { testResults: [{ name: '/other-checkout/a.test.mjs', startTime: 0, endTime: 1000 }] };
    expect(() => timingsFromReports([report], '/repo')).toThrow(/repository-relative/);
  });

  it.each(['/absolute.test.mjs', '../outside.test.mjs', 'a/../../outside.test.mjs', 'C:/checkout/a.test.mjs', 'a\\b.test.mjs'])('rejects nonportable persisted timing key %s in the shared standards guard and writer', (key) => {
    const unit = { [key]: 1 };
    expect(() => assertTimingKeys({ unit })).toThrow(/repository-relative/);
    expect(() => formatUpdatedTimings({ unit: {}, soak: {} }, 'unit', unit)).toThrow(/repository-relative/);
    expect(() => assertTimingKeys({ soak: unit })).toThrow(/repository-relative/);
    expect(() => assertTimingKeys({ integration: unit })).toThrow(/repository-relative/);
  });

  it('maps absolute names to repo-relative seconds, keeping the largest sample', () => {
    const root = '/repo';
    const r1 = { testResults: [{ name: '/repo/a/x.test.mjs', startTime: 0, endTime: 2500 }] };
    const r2 = { testResults: [{ name: '/repo/a/x.test.mjs', startTime: 0, endTime: 1000 }, { name: '/repo/b.test.ts', startTime: 10, endTime: 510 }] };
    expect(timingsFromReports([r1, r2], root)).toEqual({ 'a/x.test.mjs': 2.5, 'b.test.ts': 0.5 });
  });

  it('parses --shard=i/N and rejects a bad index', () => {
    expect(parseShardArg(['--shard=2/4'])).toEqual({ shard: 2, total: 4 });
    expect(() => parseShardArg(['--shard=5/4'])).toThrow();
  });
});


/** Timed tests that no blocking suite finds and that no line of removed-tests.json accounts for. */
const unfoundTimed = (timings, suiteFiles, removed) =>
  Object.keys(timings).filter((file) => !suiteFiles.has(file) && !Object.hasOwn(removed, file));

const trackedFiles = (root) => execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  .split('\0').filter(Boolean);
const onDisk = (root, name) => lstatSync(join(root, name), { throwIfNoEntry: false });

/** Is a tracked file, or a folder of tracked files, at `path`? Case is ignored, so that every OS answers the same. */
function isStillThere(root, path, tracked) {
  const wanted = path.toLowerCase();
  return tracked.some((name) => {
    const lower = name.toLowerCase();
    return (lower === wanted || lower.startsWith(`${wanted}/`)) && onDisk(root, name) !== undefined;
  });
}

/** Why a line of removed-tests.json is refused. */
function removedTestProblems(removed, timings, suiteFiles, tracked, root = REPO_ROOT) {
  return Object.entries(removed).flatMap(([file, line]) => {
    try { assertTimingKeys({ unit: { [file]: 0 } }); } catch { return [`${file}: not a path inside the repository`]; }
    const { reason, replacedBy } = line ?? {};
    if (typeof reason !== 'string' || !reason.trim() || (replacedBy !== null && typeof replacedBy !== 'string')) {
      return [`${file}: the line needs "reason" and "replacedBy" (a test path, or null if the tested code is gone)`];
    }
    // Only while the file is still timed: a replacement may itself be moved or deleted later.
    if (Object.hasOwn(timings, file) && replacedBy !== null && !suiteFiles.has(replacedBy)) {
      return [`${file}: no blocking suite finds its replacement ${replacedBy}`];
    }
    return isStillThere(root, file, tracked) ? [`${file}: the file is still there; remove its line`] : [];
  });
}

const LIST_NAME = 'scripts/ci/removed-tests.json';
const LIST_LIMIT = 256 * 1024;

/** The list is read as a plain file of a bounded size, and a refusal to read it never quotes its content. */
function readRemovedTests(path, read = readSync) {
  const raw = readBounded(path, LIST_LIMIT, read);
  if (raw === undefined) throw new Error(`${LIST_NAME}: must be a readable regular file, not a link, of at most ${LIST_LIMIT} bytes`);
  let list;
  try { list = JSON.parse(raw); } catch { throw new Error(`${LIST_NAME}: is not valid JSON`); }
  if (validateNoDuplicateManifestKeys(raw, LIST_NAME).length) throw new Error(`${LIST_NAME}: has a duplicate key; keep one`);
  if (!list || typeof list !== 'object' || Array.isArray(list)) throw new Error(`${LIST_NAME}: must be one object, path to line`);
  return list;
}

/** The freshness check of one repository: its own list is read, strictly, then judged with its tracked files. */
const freshnessProblemsAt = (root, timings, suiteFiles, tracked = trackedFiles(root)) =>
  timingFreshnessProblems(timings, suiteFiles, readRemovedTests(join(root, LIST_NAME)), root, tracked);

// Keep the exception checks in the same call as the freshness check, including for committed data.
function timingFreshnessProblems(timings, suiteFiles, removed, root = REPO_ROOT, tracked) {
  return [
    ...unfoundTimed(timings, suiteFiles, removed).map(file => `${file}: no blocking suite finds this timed test and no removal entry accounts for it`),
    ...removedTestProblems(removed, timings, suiteFiles, tracked, root),
  ];
}

// A test file is one with a test name, or one with a line that declares a test case.
const TEST_NAME = /\.(?:test|spec)\.[cm]?[jt]sx?$/;
// A title that is not written out: a name, a member or call of it, or an expression that starts with one.
const NAMED_TITLE = /[A-Za-z_$][\w$]*(?:\??\.[\w$]+|\[[^\]\n]*\]|\([^()\n]*\))*(?:\s*(?:[+?]|[!=]==)[^\n]*?)?/.source;
// What makes it a case and not some other call of a function with this name: a callback follows.
const CALLBACK = /(?:\{[^{}\n]*\}\s*,\s*)?(?:async\b|function\b|\([^()\n]*\)\s*=>|[\w$]+\s*=>|[\w$.]+\s*\)\s*(?:;|$))/.source;
// Only the `vitest.` prefix is taken: with any prefix, a call such as `pattern.test('x')` would count.
const CASE_LINE = new RegExp(String.raw`^[ \t]*(?:vitest\s*\.\s*)?(?:describe|it|test)(?:\s*\.\s*\w+)*`
  + String.raw`(?:\s*\(\s*(?:['"\x60]|${NAMED_TITLE}\s*,\s*${CALLBACK})|(?<=\.(?:each|skipIf|runIf))\s*[(\x60])`, 'm');
const MAY_DECLARE_CASES = /\.[cm]?[jt]sx?$|(?:^|\/)__tests__\/|\.(?:test|spec|tests)\./;

function testFiles(tracked, root = REPO_ROOT) {
  return tracked.filter((file) => {
    const stat = onDisk(root, file);
    // A link with a test name is a test; a link is not read for its content.
    if (TEST_NAME.test(file)) return Boolean(stat?.isFile() || stat?.isSymbolicLink());
    // Markdown outside __tests__/ is text about tests, and a change of it alone does not run the unit job.
    const prose = /\.md$/i.test(file) && !/(?:^|\/)__tests__\//.test(file);
    return !prose && MAY_DECLARE_CASES.test(file) && Boolean(stat?.isFile())
      && CASE_LINE.test(readFileSync(join(root, file), 'utf8'));
  });
}

const TRIAL = 'copy from a Bun trial; no job or package script runs it';
const trial = (folder, names) => names.split(' ')
  .map((name) => ({ file: `bun-trial/scripts/${folder}__tests__/${name}.test.mjs`, reason: TRIAL }));

// Test files that no suite of CI runs, one file per entry. Each says why; an entry that is no longer true is
// refused. `via` names the file CI does run, which imports the entry's file.
const NOT_RUN = [
  ...trial('', 'capability-search daemon-overlay lane-drain-numbering operator-queue pr-land-delegation progress-board'),
  ...trial('conveyor/','await-verify-pass branch-drift ci-heal-mark duplicate-pr-watch health-watch-heavy-run health-watch '
    + 'lease-reaper open-pr-fetch-rest-live open-pr-fetch parked-pr-progress-watch queue-prune queue '
    + 'reconcile-pass-required-checks run-quality-record'),
  ...trial('lib/','daemon-rebuild-fallback daemon-rebuild-ready daemon-version-state gh-app-shim git-hook-surface '
    + 'github-app-auth-env judge-spawn lane-salvage nnn-collision-heal.wiring principle-surface red-cause-total red-cause '
    + 'related-test-selection required-status-checks standards-sections'),
  ...trial('operations/','action-cli card-batch-io dispatch-abort dispatch-path-isolation-and-executor docket-refresh '
    + 'judge-provider-selection minimal-context-provider operator-queue-health operator-queue-ruling-needed '
    + 'operator-queue-unsupported probation-build-run review-dispatch route-pr-outcome'),
  ...trial('readiness/','conveyor-state'),
  { file: 'bun-trial/scripts/conveyor/__tests__/pr-file-test-helpers.mjs', reason: 'helper of the Bun trial copies' },
  { file: 'blocks/__tests__/e2e/on-event.spec.ts', reason: 'browser spec run by hand; no CI job' },
  { file: 'blocks/__tests__/e2e/router-demo.spec.ts', reason: 'browser spec run by hand; no CI job' },
  { file: 'blocks/__tests__/e2e/router-empty-clone.spec.ts', reason: 'browser spec run by hand; no CI job' },
  { file: 'blocks/__tests__/e2e/source-toggle.spec.ts', reason: 'browser spec run by hand; no CI job' },
  { file: 'blocks/__tests__/e2e/text-interpolation.spec.ts', reason: 'browser spec run by hand; no CI job' },
  { file: 'tests/a11y/rendered-site-a11y.spec.ts', reason: 'browser spec run by hand; no CI job' },
  { file: 'tests/smoke/catalog-tile-integrity.spec.ts', reason: 'browser spec run by hand; no CI job' },
  { file: 'tests/smoke/rendered-site-smoke.spec.ts', reason: 'browser spec run by hand; no CI job' },
  { file: 'tests/visual/fui-card-cross-origin-render.spec.ts', reason: 'browser spec of the visual job, which is switched off' },
  { file: 'tests/visual/rendered-site-visual.spec.ts', reason: 'browser spec of the visual job, which is switched off' },
  { file: 'scripts/__tests__/merge-ai-prs-listing-dedupe.real.test.mjs', reason: 'excluded by vitest.config.ts for a scheduled tier that no workflow runs' },
  { file: 'scripts/__tests__/merge-ai-prs-prestage.real.test.mjs', reason: 'excluded by vitest.config.ts for a scheduled tier that no workflow runs' },
  { file: 'scripts/lib/capacity-planner.test.mjs', via: 'scripts/lib/__tests__/capacity-planner.test.mjs', reason: 'run by the test that imports it' },
  { file: 'scripts/__tests__/lane-pool-git-diet.test.mjs', via: 'scripts/conveyor/soak/breaks/lane-pool-git-diet.soak.test.mjs', reason: 'run by the soak test that imports it' },
  { file: 'scripts/__tests__/lane-pool-release-unpushed-guard.test.mjs', via: 'scripts/conveyor/soak/breaks/lane-pool-release-unpushed-guard.soak.test.mjs', reason: 'run by the soak test that imports it' },
  { file: 'tests/build/site-asset-size.test.mjs', reason: 'run with node --test by .github/workflows/ci.yml, step "Guard full-build asset sizes"' },
  { file: 'scripts/probes/codex-start-list-real-check.mjs', reason: 'run by hand with node --test: it needs a signed-in Codex, which CI does not have' },
  { file: 'scripts/conveyor/__tests__/pr-file-test-helpers.mjs', reason: 'helper of listed tests' },
  { file: 'scripts/conveyor/soak/define-break-test.mjs', reason: 'helper of the soak tests' },
  { file: 'scripts/lib/__tests__/verdict-ledger-store-conformance.mjs', reason: 'helper of listed tests' },
];

/** Require a side-effect import: runners may erase unused value bindings as well as types. */
function imports(root, from, file) {
  if (!onDisk(root, from)?.isFile()) return false;
  const source = ts.createSourceFile(from, readFileSync(join(root, from), 'utf8'), ts.ScriptTarget.Latest);
  // The parser recovers nodes from invalid input; those are not evidence of an executable module.
  if (source.parseDiagnostics.length) return false;
  return source.statements.some((node) => {
    if (!ts.isImportDeclaration(node) || !ts.isStringLiteral(node.moduleSpecifier)) return false;
    if (node.importClause) return false;
    const path = node.moduleSpecifier.text;
    return path.startsWith('.') && join(root, dirname(from), path) === join(root, file);
  });
}

/** What is wrong: a test file that no suite runs and no entry names, or an entry that no longer holds. */
function notRunProblems(files, run, entries, root = REPO_ROOT) {
  const left = files.filter((file) => !run.has(file));
  const problems = [];
  for (const { file, via, reason } of entries) {
    if (!reason?.trim()) problems.push(`${file}: its NOT_RUN entry needs a reason`);
    if (!left.includes(file)) problems.push(`${file}: gone, or a suite runs it now; remove its entry`);
    if (via !== undefined && !(run.has(via) && imports(root, via, file))) {
      problems.push(`${file}: its NOT_RUN entry says ${via} runs it, but no suite runs that file or it does not import this one`);
    }
  }
  const named = new Set(entries.map((entry) => entry.file));
  return [...problems, ...left.filter((file) => !named.has(file))
    .map((file) => `${file}: has tests but no suite of CI runs it; rename it, add it to a suite, or add an entry with a reason to NOT_RUN`)];
}

/** A Playwright config's own testDir, testMatch and testIgnore; like Playwright, a glob may match at any depth. */
async function browserTestFiles(files, configFile, root = REPO_ROOT, projectName = undefined) {
  const { default: base } = await import(/* @vite-ignore */ join(root, configFile));
  const project = projectName === undefined ? {} : base.projects?.find((each) => each.name === projectName);
  if (!project) throw new Error(`${configFile}: no project named ${projectName}`);
  // Like Playwright: a project's own testDir, testMatch and testIgnore replace the ones above it.
  const config = { ...base, ...project };
  const dir = relative(root, resolve(root, dirname(configFile), config.testDir));
  const prefix = dir ? `${dir}/` : '';
  const anyDepth = (globs) => [globs ?? []].flat().map((glob) => (glob.startsWith('**/') ? glob : `**/${glob}`));
  const [match, ignore] = [anyDepth(config.testMatch), anyDepth(config.testIgnore)];
  return files.filter((file) => file.startsWith(prefix)
    && micromatch.isMatch(file.slice(prefix.length), match) && !micromatch.isMatch(file.slice(prefix.length), ignore));
}

/** The browser specs CI runs: the content config, and of the main config only the interaction project. */
async function ciBrowserTestFiles(files) {
  return [
    ...await browserTestFiles(files, 'playwright.config.ts', REPO_ROOT, 'interaction'),
    ...await browserTestFiles(files, 'tests/content/playwright.config.ts'),
  ];
}

// Keep the inventory's discoveries linked to CI execution, including both unit groups.
// These are command contracts, not an interpreter for arbitrary shell or Actions expressions.
const CI_SUITE_STEPS = [
  { workflow: 'ci.yml', job: 'test-shard', step: 'covered', script: 'test:coverage:shard', array: true,
    command: 'node scripts/readiness/heavy-admission.mjs run -- vitest run --coverage --coverage.reporter=json --coverage.thresholds.lines=0 --coverage.thresholds.functions=0 --coverage.thresholds.branches=0 --coverage.thresholds.statements=0' },
  { workflow: 'ci.yml', job: 'test-shard', step: 'nocov', script: 'test:unit', array: true,
    command: 'node scripts/readiness/heavy-admission.mjs run -- vitest run' },
  { workflow: 'ci.yml', job: 'integration-part', step: 'suite', script: 'test:integration:vitest', array: true,
    command: 'node scripts/readiness/heavy-admission.mjs run -- vitest run --config vitest.integration.config.ts' },
  { workflow: 'ci.yml', job: 'soak-shard', step: 'suite', script: 'test:soak:shard', array: true,
    command: 'node scripts/readiness/heavy-admission.mjs run -- node scripts/conveyor/soak/run-shard.mjs' },
  { workflow: 'ci.yml', job: 'smoke', step: 'Interaction lane', script: 'test:interaction',
    command: 'node scripts/readiness/heavy-admission.mjs run -- playwright test --project=interaction' },
  { workflow: 'ci.yml', job: 'smoke', step: 'Rendered content and accessibility',
    command: 'node scripts/readiness/heavy-admission.mjs run -- node node_modules/@playwright/test/cli.js test --config=tests/content/playwright.config.ts' },
  { workflow: 'live-tests.yml', job: 'live', step: 'live', script: 'test:live',
    command: 'node scripts/readiness/heavy-admission.mjs run -- vitest run --config vitest.live.config.ts',
    run: 'npm run test:live -- --reporter=default 2>&1 | tee live-tests.log; exit ${PIPESTATUS[0]}' },
];

function ciWorkflows(root = REPO_ROOT) {
  return Object.fromEntries(['ci.yml', 'live-tests.yml'].map((file) =>
    [file, readCommitted(root, `.github/workflows/${file}`, (text) => yaml.safeLoad(text))]));
}

const ciScripts = (root = REPO_ROOT) => readCommitted(root, 'package.json', JSON.parse).scripts;

function ciWorkflowProblems(workflows = ciWorkflows(), scripts = ciScripts()) {
  const disabled = (condition) => condition === false || /^(?:false|\$\{\{\s*false\s*\}\})$/i.test(String(condition).trim());
  // Support the workflows' quoted arguments and one-level command substitutions. Unknown shell syntax fails closed.
  const shellText = /(?:[^()"'\\;|&<>`]|\\[^\r\n]|"(?:[^"\\`]|\\.)*"|'[^']*')/.source;
  const oneAssignment = new RegExp(`^test_args=\\((?:${shellText}|\\$\\(${shellText}*\\))*\\)$`);
  return CI_SUITE_STEPS.flatMap((suite) => {
    const job = workflows[suite.workflow]?.jobs?.[suite.job];
    const step = job?.steps?.find((step) => (step.id ?? step.name) === suite.step);
    const run = step?.run?.trim() ?? '';
    // Apart from its one assignment the array may only be expanded, never changed on the way to its invocation.
    // Keep comment-looking lines: a preceding backslash can make them executable shell text.
    const code = run.split('\n').map((line) => line.trim());
    const prefix = `test_args=(npm run ${suite.script} -- `;
    const assigned = code.findIndex((line) => line.startsWith(prefix));
    const otherUses = code.map((line, index) => index === assigned ? line.slice(prefix.length) : line)
      .join('\n').replace(/\$\{test_args\[[@*]\]\}/g, '');
    const hasCommand = suite.array
      ? assigned >= 0 && oneAssignment.test(code[assigned]) && !/\btest_args\b/.test(otherUses)
        && /^\s*timeout --kill-after=30s [24]0m "\$\{test_args\[@\]\}"(?:\s|$)/m.test(run)
      : run === (suite.run ?? (suite.script ? `npm run ${suite.script}` : suite.command));
    return job && step && !disabled(job.if) && !disabled(step.if) && hasCommand
      && (!suite.script || scripts?.[suite.script] === suite.command) ? []
      : [`${suite.workflow}:${suite.job}:${suite.step}: inventory suite needs its enabled CI command; restore the step and package script or update suite accounting`];
  });
}

describe('shard-assign — persisted unit timing freshness', () => {
  // Discovery is made once and shared by the two checks of the committed tree.
  let blocking;
  const blockingSuites = () => (blocking ??= Promise.all([listUnitTestFiles(), listTestFiles(REPO_ROOT, 'vitest.integration.config.ts')]));

  it('committed unit timing keys match tests discovered in a blocking suite', async () => {
    // A test may move to integration before the bot refresh drops its old unit timing.
    // Require actual suite discovery: deleted files and files excluded from both still fail,
    // unless the pull request that deleted the test says so in a valid line of removed-tests.json.
    const files = new Set((await blockingSuites()).flat());
    expect(freshnessProblemsAt(REPO_ROOT, loadTimings(TIMINGS_FILE, REPO_ROOT).unit, files),'If this pull request deletes or renames a timed test, '
      + 'add to scripts/ci/removed-tests.json: "<old path>": {"reason": "<one line>", '
      + '"replacedBy": "<test that now covers it>"}, with null instead if the tested code is gone.').toEqual([]);
  }, 30_000);

  it('every test file is run by a suite of CI or has an entry in NOT_RUN', async () => {
    expect(ciWorkflowProblems()).toEqual([]);
    const files = testFiles(trackedFiles(REPO_ROOT));
    const run = new Set([
      ...(await blockingSuites()).flat(),
      ...await listTestFiles(REPO_ROOT, 'vitest.live.config.ts'),
      ...listAllSoakFiles(), // what CI's soak shards run, not the wider include of vitest.soak.config.ts
      ...await ciBrowserTestFiles(files),
    ]);
    expect(files.length).toBeGreaterThan(0);
    expect(notRunProblems(files, run, NOT_RUN)).toEqual([]);
  }, 60_000);

  it('takes a file for a test by its name or by its test cases', () => {
    const root = mkdtempSync(join(tmpdir(), 'shard-kinds-'));
    try {
      const cases = "describe('x', () => {\n  it('y', () => {});\n});\n";
      // Files whose only cases come from `.each`, in the shapes the suites use.
      const each = {
        '__tests__/h.mjs': "it.each([false, true])('a %s', () => {});\n",
        '__tests__/i.mjs': "describe.each(['x', 'y'])('%s', () => {});\n",
        '__tests__/j.mjs': "  it.each([\n    ['a', 1],\n  ])('%s', () => {});\n",
        '__tests__/k.mjs': 'test.skip.each`\n  a\n`(\'$a\', () => {});\n',
      };
      // Cases declared only under a condition, under a name that is not a test name.
      const conditional = {
        '__tests__/s.mjs': "it.skipIf(process.env.OFF)('a', () => {});\n",
        '__tests__/r.mjs': "describe.runIf(process.env.ON)('a', () => {});\n",
      };
      // A test name is enough: here no line declares a case that the check can read.
      const computed = { 'computed.test.mjs': 'defineBreakTest(scenario);\n', 'empty.spec.ts': '', 'view.test.tsx': '', 'view.spec.jsx': '' };
      // A case is found wherever it stands, also far down a file.
      const far = { '__tests__/far.mjs': `${'const a = 1;\n'.repeat(5000)}${cases}` };
      const content = { ...each, ...conditional, ...computed, ...far };
      // Outside __tests__/ the path alone can make a file one that is read; `.md` inside a name ends nothing.
      const byPath = ['off/g.test.mjs.off', 'off/h.tests.off', 'off/x.md.test.off', 'off/i.spec.mjs.off', 'off/t.ts', 'off/u.jsx', 'off/v.tsx', '__tests__/far.mjs'];
      const tests = ['a.spec.mjs', '__tests__/b.mjs', '__tests__/c.tests.mjs', '__tests__/d.test.mjs.off', '__tests__/e.txt', 'off/f.mjs', ...byPath, ...Object.keys(content)];
      // Cases in a file that is not read, or that is prose; and a name that only starts like a test name.
      const unread = ['notes.md', 'off/notes.test.MD', 'off/archive.txt', 'my__tests__/x.test.md'];
      const others = ['helper.mjs', '__tests__/g.json', 'a.test.js.snap', ...unread];
      for (const dir of ['__tests__', 'off', 'my__tests__']) mkdirSync(join(root, dir));
      for (const file of [...tests, ...unread]) writeFileSync(join(root, file), content[file] ?? cases);
      writeFileSync(join(root, 'helper.mjs'), 'export const it = 1; // it(\'not a case\')\n');
      writeFileSync(join(root, '__tests__/g.json'), '{}');
      writeFileSync(join(root, 'a.test.js.snap'), '');
      expect(testFiles([...tests, ...others, 'gone.test.mjs'], root)).toEqual(tests);
      // A line in removed-tests.json does not make such a file run.
      expect(notRunProblems(tests, new Set(), [])).toEqual(tests.map((file) => expect.stringContaining(`${file}: has tests but no suite`)));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('sees a case whose title is not written out, and one under a condition', () => {
    for (const line of [
      'it(title, () => {});', "  test(c.name, async ({ page }) => {});", 'describe(cases[0].title, function () {});',
      "it(label('a'), body);", "it(mode === 'warn' ? 'warns, then continues' : 'fails', () => {});",
      "it(prefix + ' y', { timeout: 1 }, async () => {});", 'it.skip(\n  TITLE,\n  () => {},\n);',
      "it.skipIf(!shell)('y', () => {});", 'describe.runIf(ready)(title, () => {});',
      // Spacing that the language allows, and the runner reached through its name.
      "it ('a', () => {});", "test\t('a', () => {});", 'describe (title, () => {});', "it\n('a', () => {});",
      "test\n  .skip('a', () => {});", "it . only('a', () => {});", "it.each ([1])('%s', () => {});",
      "vitest.it('a', () => {});", "  vitest.test ('a', () => {});", "vitest.describe.skip('a', () => {});",
      // One line for each way a title or a callback may be written.
      'it("a", () => {});', 'it(c?.name, () => {});', "it(ready ? 'a' : 'b', () => {});",
      'it(title, { retry: 1 }, async () => {});', 'it(title, done => {});', 'it(title, run)',
      'it(_title, () => {});', 'it($title, () => {});', "vitest . it('a', () => {});",
    ]) expect(CASE_LINE.test(line), line).toBe(true);
    for (const line of [
      'test(fixture);', 'test({ root, git });', 'test(input, options) {', 'describe(node, { depth }) {',
      "test.use({ baseURL: 'x' });", 'test.beforeEach(async ({ page }) => {});', 'it.skipIfPresent(a);',
      "pattern.test('x');", "items ('x');", "vitest.fn('x');",
      'test(input, asyncRetries, 2);', 'test(input, functionName, 2);',
    ]) expect(CASE_LINE.test(line), line).toBe(false);
  });

  it('counts a link with a test name, and Markdown only inside __tests__', () => {
    const root = mkdtempSync(join(tmpdir(), 'shard-linked-'));
    try {
      mkdirSync(join(root, '__tests__'));
      for (const file of ['docs.test.md', '__tests__/a.md']) writeFileSync(join(root, file), "it('y', () => {});\n");
      symlinkSync('nowhere', join(root, 'a.test.mjs'));
      symlinkSync('nowhere', join(root, '__tests__/plain.mjs'));
      // A link to a file full of cases is not read; with a test name it counts by the name.
      writeFileSync(join(root, 'cases.txt'), "it('y', () => {});\n");
      symlinkSync('../cases.txt', join(root, '__tests__/alias.mjs'));
      symlinkSync('cases.txt', join(root, 'b.spec.mjs'));
      const tracked = ['docs.test.md', '__tests__/a.md', 'a.test.mjs', '__tests__/plain.mjs', '__tests__/alias.mjs', 'b.spec.mjs'];
      expect(testFiles(tracked, root)).toEqual(['__tests__/a.md', 'a.test.mjs', 'b.spec.mjs']);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('refuses a new file no suite runs and a stale entry, and passes a plain deletion', () => {
    const run = new Set(['tests/a.test.mjs']);
    const entries = [{ file: 'tests/off.test.mjs', reason: 'r' }];
    const files = ['tests/a.test.mjs', 'tests/off.test.mjs'];
    const check =(names, suites = run) => notRunProblems(names, suites, entries);
    expect(check(files)).toEqual([]);
    expect(check(files.slice(1))).toEqual([]);
    expect(check([...files, 'tests/new.test.mjs'])).toEqual([expect.stringContaining('tests/new.test.mjs: has tests')]);
    const stale = ['tests/off.test.mjs: gone, or a suite runs it now; remove its entry'];
    expect(check(files.filter((file) => file !== 'tests/off.test.mjs'))).toEqual(stale);
    expect(check(files, new Set([...run, 'tests/off.test.mjs']))).toEqual(stale);
    expect(notRunProblems(['tests/off.test.mjs'], run, [{ file: 'tests/off.test.mjs', reason: ' ' }]))
      .toEqual(['tests/off.test.mjs: its NOT_RUN entry needs a reason']);
    expect(notRunProblems(['tests/off.test.mjs'], run, [{ file: 'tests/off.test.mjs' }]))
      .toEqual(['tests/off.test.mjs: its NOT_RUN entry needs a reason']);
    // Every entry is judged, not only the first.
    expect(notRunProblems(files, run, [...entries, { file: 'tests/gone.test.mjs', reason: 'r' }]))
      .toEqual(['tests/gone.test.mjs: gone, or a suite runs it now; remove its entry']);
  });

  it('matches NOT_RUN paths case-sensitively', () => {
    const file = 'tests/Off.test.mjs';
    const entry = { file: 'tests/off.test.mjs', reason: 'not run' };
    expect(notRunProblems([file], new Set(), [entry])).toEqual([
      'tests/off.test.mjs: gone, or a suite runs it now; remove its entry',
      'tests/Off.test.mjs: has tests but no suite of CI runs it; rename it, add it to a suite, or add an entry with a reason to NOT_RUN',
    ]);
    expect(notRunProblems([file], new Set(), [{ ...entry, file }])).toEqual([]);
    // Suite selection also has to name the exact file.
    expect(notRunProblems([file], new Set([entry.file]), [])).toEqual([
      'tests/Off.test.mjs: has tests but no suite of CI runs it; rename it, add it to a suite, or add an entry with a reason to NOT_RUN',
    ]);
    expect(notRunProblems([file], new Set([file]), [])).toEqual([]);
  });

  it('names every file it leaves out, one by one', () => {
    for (const entry of NOT_RUN) expect(Object.keys(entry).filter((key) => key !== 'via').sort()).toEqual(['file', 'reason']);
    const named = NOT_RUN.filter((entry) => entry.via === undefined);
    for (const added of ['blocks/__tests__/unit/added.spec.ts', 'bun-trial/scripts/__tests__/added.test.mjs']) {
      expect(notRunProblems([...named.map((entry) => entry.file), added], new Set(), named))
        .toEqual([expect.stringContaining(`${added}: has tests but no suite`)]);
    }
  });

  it('asks that a via file is run and imports the entry’s file', () => {
    const root = mkdtempSync(join(tmpdir(), 'shard-via-'));
    try {
      mkdirSync(join(root, 'tests'));
      const entries = [{ file: 'lib.test.mjs', via: 'tests/lib.test.mjs', reason: 'r' }];
      const check = (run) => notRunProblems(['lib.test.mjs'], new Set(run), entries, root);
      const refused = [expect.stringContaining('lib.test.mjs: its NOT_RUN entry says tests/lib.test.mjs runs it')];
      writeFileSync(join(root, 'tests/lib.test.mjs'), "// The cases live next to the module.\nimport '../lib.test.mjs';\n");
      expect(check(['tests/lib.test.mjs'])).toEqual([]);
      expect(check([])).toEqual(refused);
      // A link is not read, even when it leads to a file that imports the entry's file.
      writeFileSync(join(root, 'tests/real.mjs'), "import '../lib.test.mjs';\n");
      rmSync(join(root, 'tests/lib.test.mjs'));
      symlinkSync('real.mjs', join(root, 'tests/lib.test.mjs'));
      expect(check(['tests/lib.test.mjs'])).toEqual(refused);
      rmSync(join(root, 'tests/lib.test.mjs'));
      // A comment sign inside a string or a line comment opens no block comment.
      writeFileSync(join(root, 'tests/lib.test.mjs'), "// all of src/**/*.mjs\nconst glob = 'a/**';\nimport '../lib.test.mjs';\n/* end */\n");
      expect(check(['tests/lib.test.mjs'])).toEqual([]);
      // Nor does one in any other kind of string, or in a comment that ends before the import.
      for (const content of [
        "const glob = \"a/**\";\nimport '../lib.test.mjs';\n/* end */\n", "const glob = `a/**`;\nimport '../lib.test.mjs';\n/* end */\n",
        "// see tests/* for more\nimport '../lib.test.mjs';\n/* end */\n", "/* a */\nimport '../lib.test.mjs';\n/* b */\n",
        "  import '../lib.test.mjs';\n",
        // An escaped quote does not end the string.
        "const a = 'it\\'s /*';\nimport '../lib.test.mjs';\n/* end */\n", "const a = \"say \\\" /*\";\nimport '../lib.test.mjs';\n/* end */\n",
        "const a = `tick \\` /*`;\nimport '../lib.test.mjs';\n/* end */\n",
      ]) {
        writeFileSync(join(root, 'tests/lib.test.mjs'), content);
        expect(check(['tests/lib.test.mjs']), content).toEqual([]);
      }
      for (const content of ["// import '../lib.test.mjs';\n", "/*\nimport '../lib.test.mjs';\n*/\n", "import '../other.test.mjs';\n",
        // Not an import line, not the word `import`, and not a relative path.
        "const text = \"import '../lib.test.mjs'\";\n", "importer('../lib.test.mjs');\n", "import 'x/../../lib.test.mjs';\n",
        // The same file name in another folder is another file.
        "import './lib.test.mjs';\n"]) {
        writeFileSync(join(root, 'tests/lib.test.mjs'), content);
        expect(check(['tests/lib.test.mjs'])).toEqual(refused);
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  describe('via import syntax', () => {
    const entry = { file: 'lib.test.mjs', via: 'tests/wrapper.test.ts', reason: 'run by wrapper' };
    const check = (content) => {
      const root = mkdtempSync(join(tmpdir(), 'shard-via-syntax-'));
      try {
        mkdirSync(join(root, 'tests'));
        writeFileSync(join(root, entry.via), content);
        return notRunProblems([entry.file], new Set([entry.via]), [entry], root);
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    };

    it('via imports survive the runner transformation', () => {
      const root = mkdtempSync(join(tmpdir(), 'shard-via-runner-'));
      try {
        symlinkSync(join(REPO_ROOT, 'node_modules'), join(root, 'node_modules'), 'dir');
        writeFileSync(join(root, 'package.json'), '{"type":"module"}');
        writeFileSync(join(root, 'tsconfig.json'), JSON.stringify({ extends: join(REPO_ROOT, 'tsconfig.json') }));
        writeFileSync(join(root, 'vitest.config.mts'), `import config from ${JSON.stringify(join(REPO_ROOT, 'vitest.config.ts'))};
export default { ...config, test: { ...config.test, root: ${JSON.stringify(root)}, include: ['*.test.ts'],
  setupFiles: [], globalSetup: [], environment: 'node', reporters: ['json'], pool: 'forks',
  poolOptions: { forks: { singleFork: true } } } };`);
        const forms = [
          ['side-effect', "import './cases-SUFFIX.ts';"],
          ['default', "import value from './cases-SUFFIX.ts';"],
          ['named', "import { value } from './cases-SUFFIX.ts';"],
          ['namespace', "import * as cases from './cases-SUFFIX.ts';"],
          ['mixed-type', "import { type Case, value } from './cases-SUFFIX.ts';"],
        ];
        for (const [name, template] of forms) {
          writeFileSync(join(root, `cases-${name}.ts`), `import { it } from 'vitest';
export default 1; export const value = 1; export type Case = string;
it('registered through ${name}', () => {});`);
          writeFileSync(join(root, `${name}.test.ts`), `${template.replace('SUFFIX', name)}
import { it } from 'vitest'; it('wrapper loaded', () => {});`);
        }
        const child = spawnSync(process.execPath, [join(REPO_ROOT, 'node_modules/vitest/vitest.mjs'), 'run',
          '--config', join(root, 'vitest.config.mts')], { cwd: root, encoding: 'utf8', timeout: 30_000, maxBuffer: 1024 * 1024 });
        expect(child.status, child.stdout + child.stderr).toBe(0);
        const report = JSON.parse(child.stdout);
        for (const [name] of forms) {
          const registered = report.testResults.find((file) => file.name === join(root, `${name}.test.ts`))
            .assertionResults.some((test) => test.title === `registered through ${name}`);
          expect(registered, name).toBe(name === 'side-effect');
          const problems = notRunProblems([`cases-${name}.ts`], new Set([`${name}.test.ts`]),
            [{ file: `cases-${name}.ts`, via: `${name}.test.ts`, reason: 'wrapper' }], root);
          expect(problems.length === 0, `${name}: via credit must imply test registration`).toBe(registered);
        }
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    }, 45_000);

    it.each([
      ['multiline template', "const text = `\nimport '../lib.test.mjs';\n`;"],
      ['tagged template', "const text = String.raw`\nimport '../lib.test.mjs';\n`;"],
      ['escaped backtick', "const text = `escaped \\`\nimport '../lib.test.mjs';\n`;"],
      ['nested template', "const text = `outer ${`inner\nimport '../lib.test.mjs';\n`} tail`;"],
      ['template tail after interpolation', "const text = `head ${1}\nimport '../lib.test.mjs';\n`;"],
      ['CR and Unicode separators', "const text = `\rimport '../lib.test.mjs';\u2028import '../lib.test.mjs';\u2029`;"],
      ['continued quoted string', 'const text = "continued\\\nimport \'../lib.test.mjs\';\\\n";'],
      ['uncalled dynamic import', "function later() {\nimport('../lib.test.mjs');\n}"],
      ['type-only declaration', "import type { Case } from '../lib.test.mjs';"],
      ['type-only specifier', "import { type Case } from '../lib.test.mjs';"],
      ['unused named value', "import {\n  value\n} from '../lib.test.mjs';"],
      ['unused default value', "import value from '../lib.test.mjs';"],
      ['unused namespace', "import * as cases from '../lib.test.mjs';"],
      ['mixed type and value', "import { type Case, value } from '../lib.test.mjs';"],
      ['empty binding', "import {} from '../lib.test.mjs';"],
      ['malformed source', "import '../lib.test.mjs';\nconst broken = `unterminated"],
    ])('rejects apparent imports in %s', (_, content) => {
      expect(check(content)).toEqual([
        'lib.test.mjs: its NOT_RUN entry says tests/wrapper.test.ts runs it, but no suite runs that file or it does not import this one',
      ]);
    });

    it.each([
      "const text = `\nimport '../other.test.mjs';\n`;\nimport '../lib.test.mjs';",
      "import '../lib\\u002etest.mjs';",
    ])('accepts a real static import: %s', (content) => {
      expect(check(content)).toEqual([]);
    });
  });

  it('counts only the browser specs that CI runs', async () => {
    const specs = ['tests/content/a.spec.ts', 'tests/interaction/a.spec.ts'];
    const others = ['blocks/x/__tests__/a.spec.ts', 'tests/a11y/a.spec.ts', 'tests/smoke/a.spec.ts', 'tests/visual/a.spec.ts'];
    expect((await ciBrowserTestFiles([...specs, ...others])).sort()).toEqual(specs);
  });

  describe('inventory suites have enabled workflow commands', () => {
    const scripts = ciScripts();
    it('links every counted suite to ci.yml or live-tests.yml and its package command', () => {
      expect(ciWorkflowProblems(ciWorkflows(), scripts)).toEqual([]);
    });

    it.each(CI_SUITE_STEPS.filter((suite) => suite.array))('rejects argument-array replacement on its declaration line ($script)', (suite) => {
      for (const suffix of ['; test_args=(true)', ' && unset test_args', '; true', ' && true', ' || true', '; (true)', ' other_args=(true)', ' > >(true)']) {
        const workflows = ciWorkflows();
        const step = workflows[suite.workflow].jobs[suite.job].steps.find((step) => (step.id ?? step.name) === suite.step);
        step.run = step.run.replace(/^(\s*test_args=\(.*)$/m, (assignment) => `${assignment}${suffix}`);
        expect(ciWorkflowProblems(workflows, scripts), suffix)
          .toEqual(expect.arrayContaining([expect.stringContaining(`${suite.workflow}:${suite.job}:${suite.step}:`)]));
      }
    });

    it.each(CI_SUITE_STEPS)('refuses missing, disabled or replaced execution for $workflow:$job:$step', (suite) => {
      const original = ciWorkflows();
      const mutations = [
        ['missing workflow', (workflows) => { delete workflows[suite.workflow]; }],
        ['missing job', (workflows) => { delete workflows[suite.workflow].jobs[suite.job]; }],
        ['missing step', (_workflows, job, step) => { job.steps.splice(job.steps.indexOf(step), 1); }],
        ['renamed step', (_workflows, _job, step) => { step.name = 'renamed'; step.id = 'renamed'; }],
        ['replaced command', (_workflows, _job, step) => { step.run = 'true'; }],
        ['commented command', (_workflows, _job, step) => { step.run = step.run.split('\n').map((line) => `# ${line}`).join('\n'); }],
        ...[false, 'false', '${{ false }}', '${{\n false\n}}'].flatMap((condition) => [
          [`disabled job ${JSON.stringify(condition)}`, (_workflows, job) => { job.if = condition; }],
          [`disabled step ${JSON.stringify(condition)}`, (_workflows, _job, step) => { step.if = condition; }],
        ]),
      ];
      if (suite.array) mutations.push(['unexecuted argument array', (_workflows, _job, step) => {
        step.run = step.run.replace(/^\s*timeout --kill-after=30s [24]0m "\$\{test_args\[@\]\}".*$/m, 'true');
      }]);
      if (suite.array) {
        for (const line of [
          'test_args=(true)',
          'test_args+=(--passWithNoTests x)',
          'unset test_args',
          'read -r -a test_args <<< true',
          'echo a\\\n#b; test_args=(true)',
          'echo a\\\n#b; test_args+=(--passWithNoTests x)',
          'echo a\\\n#b; unset test_args',
        ]) {
          mutations.push([`argument array changed by: ${line}`, (_workflows, _job, step) => {
            step.run = step.run.replace(/^(\s*test_args=\(.*)$/m, (assignment) => `${assignment}\n${line}`);
          }]);
        }
      }
      for (const [variant, mutate] of mutations) {
        const workflows = structuredClone(original);
        const job = workflows[suite.workflow].jobs[suite.job];
        const step = job.steps.find((step) => (step.id ?? step.name) === suite.step);
        mutate(workflows, job, step);
        expect(ciWorkflowProblems(workflows, scripts), variant)
          .toEqual(expect.arrayContaining([expect.stringContaining(`${suite.workflow}:${suite.job}:${suite.step}:`)]));
      }
      if (suite.script) {
        expect(ciWorkflowProblems(original, { ...scripts, [suite.script]: 'true' }))
          .toEqual(expect.arrayContaining([expect.stringContaining(`${suite.workflow}:${suite.job}:${suite.step}:`)]));
      }
    });

    it('refuses unreadable or malformed workflow evidence', () => {
      const root = mkdtempSync(join(tmpdir(), 'shard-workflows-'));
      try {
        expect(() => ciWorkflows(root)).toThrow(/ENOENT/);
        mkdirSync(join(root, '.github/workflows'), { recursive: true });
        writeFileSync(join(root, '.github/workflows/ci.yml'), 'jobs: [');
        expect(() => ciWorkflows(root)).toThrow();
        writeFileSync(join(root, '.github/workflows/ci.yml'), 'jobs: {}');
        expect(() => ciWorkflows(root)).toThrow(/ENOENT/); // live-tests.yml is required too.
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    });

    // A folder that holds both workflows and a package.json, all readable.
    const committed = (check) => {
      const root = mkdtempSync(join(tmpdir(), 'shard-committed-files-'));
      try {
        mkdirSync(join(root, '.github/workflows'), { recursive: true });
        for (const file of ['ci.yml', 'live-tests.yml']) writeFileSync(join(root, '.github/workflows', file), 'jobs: {}\n');
        writeFileSync(join(root, 'package.json'), '{"scripts":{"a":"b"}}');
        expect(Object.keys(ciWorkflows(root))).toEqual(['ci.yml', 'live-tests.yml']);
        expect(ciScripts(root)).toEqual({ a: 'b' });
        // A link on the way to the checkout itself is not one inside it.
        symlinkSync(root, join(root, 'alias'));
        expect(ciScripts(join(root, 'alias'))).toEqual({ a: 'b' });
        check(root);
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    };
    const refusal = (name) => `${name}: must be a readable regular file of at most 1048576 bytes, not a link and not in a linked folder`;
    const thrown = (read) => { try { read(); } catch (error) { return error; } throw new Error('nothing was thrown'); };

    // The timing list is read the same way as the other committed files.
    const TIMINGS = 'scripts/ci/test-timings.json';
    const timed = (root) => loadTimings(join(root, TIMINGS), root);
    const timingsAt = (root) => {
      mkdirSync(join(root, 'scripts/ci'), { recursive: true });
      writeFileSync(join(root, TIMINGS), '{"unit":{"a.test.mjs":1}}');
      expect(timed(root)).toEqual({ unit: { 'a.test.mjs': 1 }, soak: {}, integration: {} });
    };

    it.each(['scripts/ci/test-timings.json', 'scripts/ci', 'scripts'])('takes the timing list only at its own path (%s)', (link) => committed((root) => {
      timingsAt(root);
      renameSync(join(root, link), join(root, 'kept'));
      symlinkSync(join(root, 'kept'), join(root, link));
      expect(() => timed(root)).toThrow(new Error(refusal(TIMINGS)));
      // Without a folder to hold it to, only the file itself is looked at.
      if (link === TIMINGS) expect(() => loadTimings(join(root, TIMINGS))).toThrow(new Error(refusal('test-timings.json')));
      else expect(loadTimings(join(root, TIMINGS)).unit).toEqual({ 'a.test.mjs': 1 });
    }));

    it('takes a missing timing list as empty, and reports a bad one by its name', () => committed((root) => {
      const empty = { unit: {}, soak: {}, integration: {} };
      expect(timed(root)).toEqual(empty); // no scripts folder at all
      timingsAt(root);
      rmSync(join(root, TIMINGS));
      expect(timed(root)).toEqual(empty);
      symlinkSync('nowhere', join(root, TIMINGS));
      expect(() => timed(root)).toThrow(new Error(refusal(TIMINGS)));
      rmSync(join(root, TIMINGS));
      writeFileSync(join(root, TIMINGS), 'some-words');
      expect(thrown(() => timed(root)).message).toBe(`${TIMINGS}: cannot be parsed`);
    }));

    it.each([
      ['.github/workflows/ci.yml', '.github/workflows/ci.yml'],
      ['.github/workflows/live-tests.yml', '.github/workflows/live-tests.yml'],
      ['.github/workflows', '.github/workflows/ci.yml'],
      ['.github', '.github/workflows/ci.yml'],
      ['package.json', 'package.json'],
    ])('takes a committed file only at its own path (%s)', (link, named) => committed((root) => {
      renameSync(join(root, link), join(root, 'kept'));
      symlinkSync(join(root, 'kept'), join(root, link));
      expect(() => (named === 'package.json' ? ciScripts(root) : ciWorkflows(root))).toThrow(new Error(refusal(named)));
    }));

    it('takes a committed file only of its expected kind and size', () => committed((root) => {
      const file = join(root, '.github/workflows/ci.yml');
      const refused = new Error(refusal('.github/workflows/ci.yml'));
      writeFileSync(file, `jobs: {}\n#${' '.repeat(1024 * 1024)}`);
      expect(() => ciWorkflows(root)).toThrow(refused);
      rmSync(file);
      mkdirSync(file);
      expect(() => ciWorkflows(root)).toThrow(refused);
      rmSync(file, { recursive: true });
      execFileSync('mkfifo', [file]); // opening it must not wait for a writer
      expect(() => ciWorkflows(root)).toThrow(refused);
      rmSync(file);
      expect(() => ciWorkflows(root)).toThrow(new Error('.github/workflows/ci.yml: ENOENT, it is not there'));
      writeFileSync(file, 'jobs: {}\n');
      chmodSync(file, 0o000);
      if (process.getuid() !== 0) expect(() => ciWorkflows(root)).toThrow(refused);
    }));

    it.each([
      ['a file', (path) => writeFileSync(path, '')],
      ['a link to itself', (path) => symlinkSync('.github', path)],
      ['a link to nowhere', (path) => symlinkSync('nowhere', path)],
    ])('names only the committed file when a folder to it is %s', (_, put) => committed((root) => {
      rmSync(join(root, '.github'), { recursive: true });
      put(join(root, '.github'));
      expect(thrown(() => ciWorkflows(root)).message).toBe(refusal('.github/workflows/ci.yml'));
    }));

    it('reports a parse error by its place', () => committed((root) => {
      // Two documents in one file: the parser gives no line.
      writeFileSync(join(root, '.github/workflows/ci.yml'), 'some: words\n---\nmore: words\n');
      expect(thrown(() => ciWorkflows(root)).message).toBe('.github/workflows/ci.yml: cannot be parsed');
      for (const [content, line] of [['jobs: {}\nsome-words: [\n', 3], ['jobs: {}\nb: *somewords\n', 2]]) {
        writeFileSync(join(root, '.github/workflows/ci.yml'), content);
        const error = thrown(() => ciWorkflows(root));
        expect(error.message).toBe(`.github/workflows/ci.yml: cannot be parsed at line ${line}`);
        expect(error.cause).toBeUndefined();
      }
      writeFileSync(join(root, 'package.json'), 'some-words');
      const error = thrown(() => ciScripts(root));
      expect(error.message).toBe('package.json: cannot be parsed');
      expect(error.cause).toBeUndefined();
    }));
  });

  it('takes a named project by its own testDir, testMatch and testIgnore', async () => {
    const root = mkdtempSync(join(tmpdir(), 'shard-project-'));
    try {
      writeFileSync(join(root, 'playwright.config.mjs'),
        'export default { testDir: ".", testMatch: "**/*.spec.ts", testIgnore: "**/_site/**", projects: ['
        + '{ name: "own", testDir: "specs", testMatch: "*.spec.ts", testIgnore: "skipped.spec.ts" }, { name: "plain" }] };\n');
      const files = ['specs/run.spec.ts', 'specs/skipped.spec.ts', 'elsewhere/run.spec.ts'];
      expect(await browserTestFiles(files, 'playwright.config.mjs', root, 'own')).toEqual(['specs/run.spec.ts']);
      expect(await browserTestFiles(files, 'playwright.config.mjs', root, 'plain')).toEqual(files);
      await expect(browserTestFiles(files, 'playwright.config.mjs', root, 'gone')).rejects.toThrow('no project named gone');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('keeps of one folder only the files its config matches and does not ignore', async () => {
    const root = mkdtempSync(join(tmpdir(), 'shard-browser-'));
    try {
      writeFileSync(join(root, 'playwright.config.mjs'),
        'export default { testDir: "specs", testMatch: "*.spec.ts", testIgnore: ["skipped.spec.ts", "**/_site/**"] };\n');
      const kept = ['specs/run.spec.ts', 'specs/deep/run.spec.ts'];
      const left = ['specs/other.test.ts', 'specs/skipped.spec.ts', 'specs/deep/skipped.spec.ts', 'specs/_site/run.spec.ts', 'elsewhere/run.spec.ts', 'specs-old/run.spec.ts'];
      expect(await browserTestFiles([...kept, ...left], 'playwright.config.mjs', root)).toEqual(kept);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('does not take a path it cannot look up for an absent file', () => {
    const root = mkdtempSync(join(tmpdir(), 'shard-loop-'));
    try {
      symlinkSync('round', join(root, 'round'));
      const file = 'round/a.test.mjs';
      expect(() => isStillThere(root, file, [file])).toThrow(/ELOOP/);
      expect(() => testFiles([file], root)).toThrow(/ELOOP/);
      // Any other failed look-up stops the check too, and a link is there even when it leads nowhere.
      const long = `${'a'.repeat(300)}.test.mjs`;
      expect(() => isStillThere(root, long, [long])).toThrow(/ENAMETOOLONG/);
      expect(() => testFiles([long], root)).toThrow(/ENAMETOOLONG/);
      symlinkSync('nowhere', join(root, 'dangling'));
      expect(isStillThere(root, 'dangling', ['dangling'])).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('reads the list of a repository through the strict reader', () => {
    const root = mkdtempSync(join(tmpdir(), 'shard-committed-'));
    try {
      mkdirSync(join(root, 'scripts/ci'), { recursive: true });
      const list = join(root, 'scripts/ci/removed-tests.json');
      const check = () => freshnessProblemsAt(root, { 'tests/gone.test.mjs': 3 }, new Set(), []);
      const line = '"tests/gone.test.mjs": {"reason": "gone", "replacedBy": null}';
      writeFileSync(list, '{}');
      expect(check()).toEqual(['tests/gone.test.mjs: no blocking suite finds this timed test and no removal entry accounts for it']);
      writeFileSync(list, `{${line}}`);
      expect(check()).toEqual([]);
      // The tracked files it is given are judged in the folder it is given.
      writeFileSync(join(root, 'only-here.test.mjs'), '');
      writeFileSync(list, '{"only-here.test.mjs": {"reason": "gone", "replacedBy": null}}');
      expect(freshnessProblemsAt(root, {}, new Set(), ['only-here.test.mjs']))
        .toEqual(['only-here.test.mjs: the file is still there; remove its line']);
      // Left to itself it asks git for the tracked files, which this folder cannot answer.
      expect(() => freshnessProblemsAt(root, {}, new Set())).toThrow(/ls-files/);
      writeFileSync(list, `{${line}, ${line}}`);
      expect(check).toThrow(/duplicate key/);
      writeFileSync(join(root, 'elsewhere.json'), `{${line}}`);
      rmSync(list);
      symlinkSync(join(root, 'elsewhere.json'), list);
      expect(check).toThrow(/not a link/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('reports every unfound timing and every bad line, not only the first', () => {
    const bad = { reason: '', replacedBy: null };
    const lines = { 'tests/c.test.mjs': bad, 'tests/d.test.mjs': bad };
    expect(timingFreshnessProblems({ 'tests/a.test.mjs': 1, 'tests/b.test.mjs': 2 }, new Set(), lines, REPO_ROOT, [])).toEqual([
      expect.stringMatching(/^tests\/a\.test\.mjs: no blocking suite/),
      expect.stringMatching(/^tests\/b\.test\.mjs: no blocking suite/),
      expect.stringMatching(/^tests\/c\.test\.mjs: the line needs/),
      expect.stringMatching(/^tests\/d\.test\.mjs: the line needs/),
    ]);
  });

  it('timing discovery requires exact path case', () => {
    const file = 'tests/Timed.test.mjs';
    const timings = { [file]: 1 };
    const missing = [`${file}: no blocking suite finds this timed test and no removal entry accounts for it`];
    const check = (run, removed = {}) => timingFreshnessProblems(timings, new Set(run), removed, REPO_ROOT, []);
    expect(check(['tests/timed.test.mjs'])).toEqual(missing);
    expect(check([file])).toEqual([]);
    const line = { reason: 'tested code is gone', replacedBy: null };
    expect(check([], { 'tests/timed.test.mjs': line })).toEqual(missing);
    expect(check([], { [file]: line })).toEqual([]);
    const replacement = { [file]: { reason: 'moved', replacedBy: 'tests/New.test.mjs' } };
    expect(check(['tests/new.test.mjs'], replacement)).toEqual([
      `${file}: no blocking suite finds its replacement tests/New.test.mjs`,
    ]);
    expect(check(['tests/New.test.mjs'], replacement)).toEqual([]);
  });

  it('judges against this repository when no folder is given', () => {
    const line = { 'package.json': { reason: 'gone', replacedBy: null } };
    const there = ['package.json: the file is still there; remove its line'];
    expect(removedTestProblems(line, {}, new Set(), ['package.json'])).toEqual(there);
    expect(timingFreshnessProblems({}, new Set(), line, undefined, ['package.json'])).toEqual(there);
  });

  it('lists every tracked file, also when the names are over a megabyte', () => {
    const root = mkdtempSync(join(tmpdir(), 'shard-tracked-'));
    // Inside a git hook these point at the repository; this test writes an index, so they must be gone.
    const inherited = Object.entries(process.env).filter(([key]) => key.startsWith('GIT_'));
    for (const [key] of inherited) delete process.env[key];
    try {
      const git = (args, input) => execFileSync('git', args, { cwd: root, input, encoding: 'utf8' }).trim();
      git(['init', '-q']);
      const blob = git(['hash-object', '-w', '--stdin'], '');
      // The last name is one that git would quote in a plain listing.
      const names = [...Array.from({ length: 6000 }, (_, i) => `${'n'.repeat(200)}${String(i).padStart(4, '0')}`), 'é.test.mjs'];
      git(['update-index', '--index-info'], names.map((name) => `100644 ${blob}\t${name}\n`).join(''));
      expect(trackedFiles(root)).toEqual(names);
    } finally {
      Object.assign(process.env, Object.fromEntries(inherited));
      rmSync(root, { recursive: true, force: true });
    }
  }, 30_000);

  it('reads a list that shrinks to its new end, and closes it', () => {
    const root = mkdtempSync(join(tmpdir(), 'shard-shrinks-'));
    try {
      const path = join(root, 'list.json');
      writeFileSync(path, `{}${' '.repeat(100)}`);
      let reads = 0;
      const read = vi.fn((fd, ...args) => {
        if (++reads > 5) throw new Error('read past the end');
        if (reads === 1) truncateSync(path, 2);
        return readSync(fd, ...args);
      });
      vi.mocked(closeSync).mockClear();
      expect(readRemovedTests(path, read)).toEqual({});
      // The close itself is watched: a file number that was freed can be handed out again at any moment.
      expect(vi.mocked(closeSync).mock.calls).toEqual([[read.mock.calls[0][0]]]);
      expect(vi.mocked(closeSync).mock.invocationCallOrder[0]).toBeGreaterThan(read.mock.invocationCallOrder.at(-1));
      expect(new Set(read.mock.calls.map(([fd]) => fd)).size).toBe(1);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('reads no content of an oversized list, and never more than the limit', () => {
    const root = mkdtempSync(join(tmpdir(), 'shard-size-'));
    try {
      const path = join(root, 'list.json');
      const asked = [];
      const read = (...args) => { asked.push(args[3]); return readSync(...args); };
      expect(LIST_LIMIT).toBe(262_144);
      writeFileSync(path, `{}${' '.repeat(LIST_LIMIT - 1)}`);
      expect(() => readRemovedTests(path, read)).toThrow(new Error(`scripts/ci/removed-tests.json: must be a readable regular file, not a link, of at most ${LIST_LIMIT} bytes`));
      expect(asked).toEqual([]);
      // A file of exactly the limit, which grows while it is read in pieces.
      writeFileSync(path, `{${' '.repeat(LIST_LIMIT - 2)}}`);
      let total = 0;
      const pieces = (fd, buffer, offset, length, position) => {
        const got = readSync(fd, buffer, offset, Math.min(length, 100_000), position);
        if (!total) appendFileSync(path, 'more');
        total += got;
        return got;
      };
      expect(readRemovedTests(path, pieces)).toEqual({});
      expect(total).toBe(LIST_LIMIT);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('reads the list only as a plain bounded file, with a plain refusal', () => {
    const root = mkdtempSync(join(tmpdir(), 'shard-list-'));
    try {
      const at = (name, content) => { const path = join(root, name); writeFileSync(path, content); return path; };
      expect(readRemovedTests(at('good.json', '{}'))).toEqual({});
      symlinkSync(at('other.txt', 'words-of-another-file'), join(root, 'link.json'));
      mkdirSync(join(root, 'folder.json'));
      execFileSync('mkfifo', [join(root, 'pipe.json')]); // opening it must not wait for a writer
      for (const path of [join(root, 'link.json'), join(root, 'folder.json'), join(root, 'pipe.json'),join(root, 'absent.json'), at('big.json', ' '.repeat(LIST_LIMIT + 1))]) {
        expect(() => readRemovedTests(path)).toThrow(new Error(`scripts/ci/removed-tests.json: must be a readable regular file, not a link, of at most ${LIST_LIMIT} bytes`));
      }
      expect(() => readRemovedTests(at('bad.json', 'words-of-another-file'))).toThrow(/^scripts\/ci\/removed-tests\.json: is not valid JSON$/);
      for (const content of ['["words-of-another-file"]', 'null', '"words-of-another-file"']) {
        expect(() => readRemovedTests(at('shape.json', content)))
          .toThrow(new Error('scripts/ci/removed-tests.json: must be one object, path to line'));
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('refuses a list with a key that stands twice', () => {
    const root = mkdtempSync(join(tmpdir(), 'shard-twice-'));
    try {
      const path = join(root, 'list.json');
      for (const content of ['{"words-of-another-file.test.mjs": 1, "words-of-another-file.test.mjs": 2}', '{"a.test.mjs": 1, "a\\u002etest.mjs": 2}', '{"a.test.mjs": {"replacedBy": "words-of-another-file", "replacedBy": null}}']) {
        writeFileSync(path, content);
        expect(() => readRemovedTests(path)).toThrow(new Error('scripts/ci/removed-tests.json: has a duplicate key; keep one'));
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it.each([
    ['moved out of the suites', 'off/timed.test.mjs'],
    ['its test ending dropped', 'tests/timed.mjs'],
    ['given the browser ending', 'tests/timed.spec.mjs'],
    ['its test ending dropped inside __tests__', '__tests__/timed.mjs'],
    ['given an arbitrary name outside the suites', 'off/archive.txt'],
  ])('stays red for a timed test %s', async (_, renamed) => {
    const root = mkdtempSync(join(tmpdir(), 'shard-renamed-'));
    try {
      for (const dir of ['tests', 'off', '__tests__']) mkdirSync(join(root, dir));
      symlinkSync(join(REPO_ROOT, 'node_modules'), join(root, 'node_modules'), 'dir');
      writeFileSync(join(root, 'vitest.config.ts'), 'export default { test: { include: ["tests/*.test.mjs"] } };\n');
      writeFileSync(join(root, renamed), '');
      writeFileSync(join(root, 'tests/other.test.mjs'), '');
      const files = new Set(await listUnitTestFiles(root));
      const timings = { 'tests/timed.test.mjs': 3, 'tests/other.test.mjs': 1 };
      expect(timingFreshnessProblems(timings, files, {}, root)).toEqual([
        'tests/timed.test.mjs: no blocking suite finds this timed test and no removal entry accounts for it',
      ]);
      const removed = { 'tests/timed.test.mjs': { reason: 'renamed', replacedBy: renamed } };
      expect(timingFreshnessProblems(timings, files, removed, root))
        .toEqual([`tests/timed.test.mjs: no blocking suite finds its replacement ${renamed}`]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, 30_000);

  it('passes a deleted timed test with a discovered replacement, and fails it without a line', () => {
    const timings = { 'tests/gone.test.mjs': 3 };
    const line = { 'tests/gone.test.mjs': { reason: 'merged coverage', replacedBy: 'tests/new.test.mjs' } };
    const files = new Set(['tests/new.test.mjs']);
    expect(timingFreshnessProblems(timings, files, {})).toEqual([
      'tests/gone.test.mjs: no blocking suite finds this timed test and no removal entry accounts for it',
    ]);
    expect(timingFreshnessProblems(timings, files, line, REPO_ROOT, [])).toEqual([]);
  });

  // The bot retires a timing only after the deletion is on main, so null must pass while the test is still timed.
  it('passes a deleted timed test whose line says the tested code is gone', () => {
    const line = { 'tests/gone.test.mjs': { reason: 'the code it tested is gone', replacedBy: null } };
    expect(timingFreshnessProblems({ 'tests/gone.test.mjs': 3 }, new Set(), line, REPO_ROOT, [])).toEqual([]);
    // The line stays harmless after the bot has dropped the timing.
    expect(timingFreshnessProblems({}, new Set(), line, REPO_ROOT, [])).toEqual([]);
  });

  it('asks a blocking suite for a named replacement, only while the removed test is still timed', () => {
    const line = { 'tests/gone.test.mjs': { reason: 'merged', replacedBy: 'tests/new.test.mjs' } };
    const timed = { 'tests/gone.test.mjs': 3 };
    expect(timingFreshnessProblems(timed, new Set(['tests/new.test.mjs']), line, REPO_ROOT, [])).toEqual([]);
    expect(timingFreshnessProblems(timed, new Set(), line, REPO_ROOT, [])).toEqual(['tests/gone.test.mjs: no blocking suite finds its replacement tests/new.test.mjs']);
    expect(timingFreshnessProblems({}, new Set(), line, REPO_ROOT, [])).toEqual([]);
  });

  it('asks the list of tracked files, and follows no link to answer', () => {
    const root = mkdtempSync(join(tmpdir(), 'shard-tracked-'));
    try {
      symlinkSync('.', join(root, 'round'));
      writeFileSync(join(root, 'here.test.mjs'), '');
      expect(isStillThere(root, 'HERE.test.mjs', ['here.test.mjs'])).toBe(true);
      // On disk through the link, but not a tracked path.
      expect(isStillThere(root, 'round/round/here.test.mjs', ['here.test.mjs', 'round'])).toBe(false);
      expect(isStillThere(root, 'Round', ['round'])).toBe(true);
      expect(isStillThere(root, 'absent.test.mjs', ['absent.test.mjs'])).toBe(false);
      // A folder of tracked files is there; a path that only starts a folder's name is not.
      mkdirSync(join(root, 'tests'));
      writeFileSync(join(root, 'tests/here.test.mjs'), '');
      expect(isStillThere(root, 'Tests', ['tests/here.test.mjs'])).toBe(true);
      expect(isStillThere(root, 'test', ['tests/here.test.mjs'])).toBe(false);
      // Case is ignored on the tracked name too.
      writeFileSync(join(root, 'Upper.test.mjs'), '');
      expect(isStillThere(root, 'upper.test.mjs', ['Upper.test.mjs'])).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('refuses a line for a file that is there, without a reason, or outside the repository', () => {
    const root = mkdtempSync(join(tmpdir(), 'shard-removed-'));
    try {
      mkdirSync(join(root, 'tests'));
      writeFileSync(join(root, 'tests/here.test.mjs'), '');
      const problems = (file, line) => timingFreshnessProblems({}, new Set(), { [file]: line }, root, ['tests/here.test.mjs']);
      const gone = { reason: 'gone', replacedBy: null };
      for (const file of ['tests/here.test.mjs', 'Tests/Here.test.mjs']) {
        expect(problems(file, gone)).toEqual([`${file}: the file is still there; remove its line`]);
      }
      for (const line of [null, 'gone', { reason: '  ', replacedBy: null }, { replacedBy: null }, { reason: 'gone' }, { reason: 'gone', replacedBy: 1 }]) {
        expect(problems('tests/gone.test.mjs', line)).toEqual([expect.stringMatching(/^tests\/gone\.test\.mjs: the line needs "reason" and "replacedBy"/)]);
      }
      for (const file of ['../out.test.mjs', '/abs.test.mjs', 'tests/../../out.test.mjs']) {
        expect(problems(file, gone)).toEqual([`${file}: not a path inside the repository`]);
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('discovers migrated integration tests but rejects deleted or unassigned timing keys', async () => {
    const root = mkdtempSync(join(tmpdir(), 'shard-migration-'));
    try {
      mkdirSync(join(root, 'tests'));
      symlinkSync(join(REPO_ROOT, 'node_modules'), join(root, 'node_modules'), 'dir');
      for (const file of ['unit', 'moved', 'unassigned']) {
        writeFileSync(join(root, 'tests', `${file}.test.mjs`), 'throw new Error("discovery must not execute tests");\n');
      }
      writeFileSync(join(root, 'vitest.config.ts'), 'export default { test: { include: ["tests/*.test.mjs"], exclude: ["tests/moved.test.mjs", "tests/unassigned.test.mjs"] } };\n');
      writeFileSync(join(root, 'vitest.integration.config.ts'), 'export default { test: { include: ["tests/*.test.mjs"], exclude: ["tests/unit.test.mjs", "tests/unassigned.test.mjs"] } };\n');
      const unit = await listUnitTestFiles(root);
      const integration = await listTestFiles(root, 'vitest.integration.config.ts');
      expect(unit).toEqual(['tests/unit.test.mjs']);
      expect(integration).toEqual(['tests/moved.test.mjs']);
      const files = new Set([...unit, ...integration]);
      const timings = { 'tests/unit.test.mjs': 1, 'tests/moved.test.mjs': 2, 'tests/deleted.test.mjs': 3, 'tests/unassigned.test.mjs': 4 };
      expect(Object.keys(timings).filter(file => !files.has(file))).toEqual(['tests/deleted.test.mjs', 'tests/unassigned.test.mjs']);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, 30_000);

  it('discovery preserves include/exclude rules without executing tests, setupFiles or globalSetup', async () => {
    const root = mkdtempSync(join(tmpdir(), 'shard-discovery-'));
    try {
      const sentinels = join(root, 'sentinels');
      mkdirSync(sentinels);
      const touch = (name) => `import { writeFileSync } from 'node:fs';\nwriteFileSync(${JSON.stringify(join(sentinels, name))}, '');\n`;
      for (const dir of ['tests/deep', 'tests/skip', 'other']) mkdirSync(join(root, dir), { recursive: true });
      for (const [file, name] of [['tests/a.test.mjs', 'a'], ['tests/deep/b.test.mjs', 'b'], ['tests/skip/c.test.mjs', 'c'], ['other/d.test.mjs', 'd'], ['tests/helper.mjs', 'helper']]) {
        writeFileSync(join(root, file), touch(name));
      }
      writeFileSync(join(root, 'setup.mjs'), touch('setup'));
      writeFileSync(join(root, 'global.mjs'), `${touch('global')}export default () => {};\n`);
      writeFileSync(join(root, 'vitest.config.ts'), `export default { test: ${JSON.stringify({
        include: ['tests/**/*.test.mjs'], exclude: ['tests/skip/**'], setupFiles: ['./setup.mjs'], globalSetup: ['./global.mjs'],
      })} };\n`);
      symlinkSync(join(REPO_ROOT, 'node_modules'), join(root, 'node_modules'), 'dir');
      expect(await listUnitTestFiles(root)).toEqual(['tests/a.test.mjs', 'tests/deep/b.test.mjs']);
      expect(readdirSync(sentinels)).toEqual([]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, 30_000);
});


describe('integration timing persistence', () => {
  it('refuses to format more than the reader takes', () => {
    const unit = Object.fromEntries(Array.from({ length: 5000 }, (_, i) => [`${'é'.repeat(100)}-${i}.test.mjs`, 1]));
    expect(() => formatUpdatedTimings({}, 'unit', unit)).toThrow('more than the 1048576 bytes');
  });

  it.each(['unit', 'soak', 'integration'])('updating %s round-trips all three sections', (suite) => {
    const dir = mkdtempSync(join(tmpdir(), 'timing-roundtrip-'));
    try {
      const file = join(dir, 'timings.json');
      const original = { unit: { 'u.test.mjs': 1 }, soak: { 's.test.mjs': 2 }, integration: { 'i.test.mjs': 3 } };
      writeFileSync(file, formatUpdatedTimings(original, suite, { 'new.test.mjs': 4 }));
      expect(loadTimings(file)).toEqual({ ...original, [suite]: { 'new.test.mjs': 4 } });
      expect(loadTimings(join(dir, 'missing'))).toEqual({ unit: {}, soak: {}, integration: {} });
      writeFileSync(file, JSON.stringify({ unit: original.unit, soak: original.soak }));
      expect(loadTimings(file).integration).toEqual({}); // persisted pre-TT1 format
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('CLI --update --suite=integration writes timings and refuses assignment or an empty update', () => {
    const dir = mkdtempSync(join(tmpdir(), 'integration-update-'));
    try {
      const script = join(dir, 'shard-assign.mjs');
      const file = join(dir, 'test-timings.json');
      const report = join(dir, 'report.json');
      writeFileSync(script, readFileSync(new URL('../shard-assign.mjs', import.meta.url)));
      const original = { unit: { 'u.test.mjs': 1 }, soak: { 's.test.mjs': 2 }, integration: {} };
      writeFileSync(file, JSON.stringify(original));
      // The copied CLI resolves its root two directories above its location.
      writeFileSync(report, JSON.stringify({ testResults: [{ name: join(dir, 'i.test.mjs'), startTime: 0, endTime: 2500 }] }));
      for (const env of [
        { GITHUB_ACTIONS: 'false', GITHUB_WORKFLOW: 'Refresh CI test timings' },
        { GITHUB_ACTIONS: 'true', GITHUB_WORKFLOW: 'CI' },
        { GITHUB_ACTIONS: '', GITHUB_WORKFLOW: '' },
      ]) {
        const denied = spawnSync(process.execPath, [script, '--suite=integration', `--update=${report}`], {
          env: { ...process.env, ...env }, encoding: 'utf8', timeout: 5000,
        });
        expect(denied.status).toBe(2);
        expect(denied.stderr).toMatch(/bot owns.*test-timings.json.*ci-timings-refresh/);
        expect(loadTimings(file)).toEqual(original);
      }
      execFileSync(process.execPath, [script, '--suite=integration', `--update=${report}`], { timeout: 5000 });
      const updated = loadTimings(file);
      expect(updated.unit).toEqual(original.unit);
      expect(updated.soak).toEqual(original.soak);
      expect(Object.values(updated.integration)).toEqual([2.5]);
      for (const args of [[], ['--shard=1/2'], [`--update=${report}`, '--shard=1/2'], ['--update='], [`--update=${report}`, '--group=covered']]) {
        const result = spawnSync(process.execPath, [script, '--suite=integration', ...args], { encoding: 'utf8', timeout: 5000 });
        expect(result.status).toBe(2);
        expect(result.stderr).toMatch(/requires|forbids/);
      }
      expect(loadTimings(file)).toEqual(updated);
      writeFileSync(report, JSON.stringify({ testResults: [{ name: join(dir, 'i.test.mjs'), startTime: 5, endTime: 1 }] }));
      expect(spawnSync(process.execPath, [script, '--suite=integration', `--update=${report}`], { encoding: 'utf8', timeout: 5000 }).status).toBe(2);
      writeFileSync(report, '{}');
      const empty = spawnSync(process.execPath, [script, '--suite=integration', `--update=${report}`], { encoding: 'utf8', timeout: 5000 });
      expect(empty.status).toBe(2);
      expect(empty.stderr).toMatch(/refusing to overwrite/);
      expect(loadTimings(file)).toEqual(updated);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});

describe('shard balance metrics', () => {
  it('computes max/mean with median fallback for missing timings', () => {
    expect(balanceRatio([['a', 'missing'], ['b']], { a: 6, b: 2 })).toBeCloseTo(10 / 6);
    expect(() => balanceRatio([[], []], {})).toThrow(/positive shard loads/);
  });

  it('balances skewed synthetic timings within 1.2 using LPT', () => {
    const timings = { a: 100, b: 50, c: 40, d: 30, e: 20, f: 10, g: 10, h: 10 };
    expect(predictedBalance(Object.keys(timings), timings, 3)).toBeLessThanOrEqual(1.2);
  });

  it('detects drift in the old assignment while a fresh assignment stays balanced', () => {
    const old = { a: 1, b: 1, c: 1, d: 1 };
    const fresh = { a: 10, b: 1, c: 10, d: 1 };
    expect(staleRatio(Object.keys(old), old, fresh, 2)).toBeCloseTo(20 / 11);
    expect(predictedBalance(Object.keys(old), fresh, 2)).toBe(1);
  });

  it('refuses a balance check whose assignment leaves a shard empty', () => {
    const timings = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`t${i}`, 1]));
    expect(() => predictedBalance(Object.keys(timings), timings, 9)).toThrow(/empty/);
  });

  it('refuses a balance check with negative timings', () => {
    expect(() => predictedBalance(['a', 'b'], { a: 1, b: -1 }, 2)).toThrow(/negative/);
  });

  it('refuses a balance check without measurements', () => {
    expect(() => predictedBalance(['a', 'b'], {}, 2)).toThrow(/measured timings/);
  });

  it('refuses a balance check when any file is unmeasured, and passes a fully measured skewed set under 1.2', () => {
    expect(() => predictedBalance(['a', 'b', 'c'], { a: 1, b: 1 }, 2)).toThrow(/measured timings/);
    const timings = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`t${i}`, i % 7 === 0 ? 90 : 1 + (i % 5)]));
    expect(predictedBalance(Object.keys(timings), timings, 9)).toBeLessThanOrEqual(1.2);
  });
});
