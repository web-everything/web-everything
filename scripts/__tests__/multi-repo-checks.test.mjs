/**
 * @repo-scanning-test scope=files — verify (#3887) runs this with VERIFY_SCAN_FILES=<changed files> so only those
 * files are scanned; with the variable unset it scans every file (CI / `vitest run`). See scripts/lib/repo-scan-tests.mjs.
 */
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isScannedFile, SCAN_ROOTS, scanMultiRepo, validateAllowlist } from '../lib/multi-repo-scan.mjs';
import { scanRoot, scanScope } from '../lib/repo-scan-tests.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const read = (file) => readFileSync(resolve(root, file), 'utf8');
// Scoped (verify): scan only the changed files that still exist; a deleted file's allowlist entry is still judged
// (it is in the scope but not in `sources`, so validateAllowlist reports it missing). Unscoped: the whole tree.
// The sources come from `scanDir` (the live checkout unless VERIFY_SCAN_ROOT names a throwaway tree — the #3887
// regression test uses one so its violating file is never visible to a concurrent worker scanning the real tree).
const scope = scanScope();
const scanDir = scanRoot(root);
const readScanned = (file) => readFileSync(resolve(scanDir, file), 'utf8');
const sources = new Map((scope
  ? [...scope].filter((file) => isScannedFile(file) && existsSync(resolve(scanDir, file)))
  : SCAN_ROOTS.flatMap((dir) => readdirSync(resolve(scanDir, dir), { recursive: true }).map((name) => `${dir}/${name}`).filter(isScannedFile))
).map((file) => [file, readScanned(file)]));
const allowlist = JSON.parse(readScanned('scripts/lib/we-only-checks.json')).filter(({ file }) => !scope || scope.has(file));

it('keeps every scanned source repo-explicit or specifically allowlisted', () => {
  expect(validateAllowlist(allowlist, sources)).toEqual([]);
  const exempt = new Set(allowlist.map(({ file }) => file));
  const violations = [...sources].filter(([file]) => !exempt.has(file))
    .flatMap(([file, source]) => scanMultiRepo(source).map((finding) => ({ file, ...finding })));
  expect(violations).toEqual([]);
});

it.runIf(!scope || scope.has('scripts/conveyor/head-commit-date.mjs'))('head-date-requires-no-repo-exemption', () => {
  const file = 'scripts/conveyor/head-commit-date.mjs';
  const entries = JSON.parse(readScanned('scripts/lib/we-only-checks.json'));
  expect(entries.filter(entry => entry.file === file)).toEqual([]);
  expect(scanMultiRepo(sources.get(file))).toEqual([]);
  for (const other of ['scripts/conveyor/stand-down.mjs', 'scripts/conveyor/pr-comments-complete.mjs',
    'scripts/operations/pr-sweep-io.mjs', 'scripts/conveyor/stand-down-answer.mjs', 'scripts/conveyor/pr-stall-sweep.mjs']) {
    expect(entries.some(entry => entry.file === other), other).toBe(false);
  }
});

it('is included in test:unit without adding a standards gate', () => {
  // xaipsbs — test:unit runs through the heavy-admission wrapper; the command it wraps is still plain `vitest run`.
  expect(JSON.parse(read('package.json')).scripts['test:unit']).toBe('node scripts/readiness/heavy-admission.mjs run -- vitest run');
  expect(read('vitest.config.ts')).toContain("'scripts/**/__tests__/**/*.test.mjs'");
  expect(fileURLToPath(import.meta.url)).toMatch(/scripts\/__tests__\/multi-repo-checks\.test\.mjs$/);
});

describe('negative controls', () => {
  it.each([
    "exec('gh', ['pr','view',String(pr),'--json','state,mergedAt'], opts)",
    ...['execFileSync', 'execFileSyncThrottled', 'exec', 'spawn', 'spawnSync'].map((run) => `${run}('gh', ['pr', 'view', '1'])`),
    "runGhSync(['pr', 'view', '1'])",
    "const args = ['pr', 'view', '1']; execFileSync('gh', args)",
    "let args; args = ['pr', 'view', '1']; spawn('gh', args)",
    "runGhSync(['api', 'repos/{owner}/{repo}/pulls'])",
    'execSync(`gh api repos/{owner}/{repo}/pulls`)',
    "execSync('gh pr view 1')",
    'execSync(`gh pr view ${pr}`)',
    "const slug = 'frontier-ui/frontierui'",
    "execSync('gh pr view 1; gh pr view 2 --repo owner/repo')",
    "// args.push('--repo', repo)\nconst args = ['pr', 'view']; exec('gh', args)",
    "const args = ['pr', 'view']; function run(args) { exec('gh', args); } exec('gh', args)",
  ])('flags %s', (source) => expect(scanMultiRepo(source).length).toBeGreaterThan(0));
});

describe('explicit repository and non-executable controls', () => {
  it.each([
    "exec('gh', ['pr', 'view', '1', '--repo', repo])",
    "spawnSync('gh', ['pr', 'view', '1', '--repo=owner/repo'])",
    "runGhSync(['pr', 'view', '1', '-R', repo])",
    "const args = ['pr', 'view']; args.push('--repo', repo); exec('gh', args)",
    "const args = ['pr', 'view']; args.push(`--repo=${repo}`); exec('gh', args)",
    "const args = ['pr', 'view']; args.splice(1, 0, '--repo', repo); exec('gh', args)",
    "let args = ['pr', 'view']; args = [...args, '--repo', repo]; exec('gh', args)",
    "exec('gh', ['pr', 'view', ...repoArgs])",
    'runGhSync(["api", `repos/${repo}/pulls`])',
    'execSync(`gh api repos/${repo}/pulls`)',
    "execSync('gh pr view 1 --repo=owner/repo')",
    "execSync('gh pr view 1 -R owner/repo')",
    '// frontier-ui/frontierui\n/* plateauapp/plateau-app gh pr view 1 */',
    "const url = 'https://example.test'; // frontier-ui/frontierui",
    "throw new Error('gh pr view failed')",
    "const args = ['pr', 'view']; args.push('--repo', slug); function run(args) { exec('gh', args); }",
    "const build = (repo) => ['pr', 'merge', '1', ...(repo ? ['--repo', repo] : [])];",
  ])('accepts %s', (source) => expect(scanMultiRepo(source)).toEqual([]));
});

it('skips tests, fixtures and dependencies at any depth', () => {
  for (const file of ['scripts/lib/__tests__/x.mjs', 'scripts/conveyor/nested/__fixtures__/x.js',
    'scripts/operations/x.test.ts', 'skills-src/conveyor/node_modules/x.ts', 'scripts/review-runner.mjs']) {
    expect(isScannedFile(file)).toBe(false);
  }
  expect(isScannedFile('scripts/operations/nested/check.ts')).toBe(true);
});

it('rejects invalid, duplicate, placeholder and stale allowlist entries', () => {
  const file = 'scripts/lib/example.mjs';
  const reason = 'The systemd documentation link names the source host for the installed daemon.';
  const corpus = new Map([[file, "const repo = 'frontier-ui/frontierui'"]]);
  expect(validateAllowlist([{ file, reason }], corpus)).toEqual([]);
  for (const entry of [{ file: '', reason }, { file: 'scripts/outside.mjs', reason }, { file: 'scripts/lib/missing.mjs', reason },
    ...['TODO', 'n/a', 'legacy', 'because', 'scripts lib example mjs '.repeat(4)].map((text) => ({ file, reason: text.repeat(4) }))]) {
    expect(validateAllowlist([entry], corpus).length).toBeGreaterThan(0);
  }
  expect(validateAllowlist([{ file, reason }, { file, reason }], corpus).join()).toContain('duplicate');
  expect(validateAllowlist([{ file, reason }], new Map([[file, '// only a comment']])).join()).toContain('remove this entry');
});

it('does not let comments, unrelated scopes or later shell commands hide a violation', () => {
  expect(scanMultiRepo("execSync('gh pr view 1 --repo x/y && gh pr view 2')")).toHaveLength(1);
  expect(scanMultiRepo("execFileSync('sh', ['-c', 'gh pr view 1'])")).toHaveLength(1);
  expect(scanMultiRepo('const url = `repos/${repo /* frontier-ui/frontierui */}/pulls`;')).toEqual([]);
  expect(scanMultiRepo("runGhSync(['api', `repos/${'{owner}/{repo}'}/pulls`])")).toHaveLength(1);
  // gh-argv-shaped arrays are checked wherever they flow, so an unrecognised helper cannot hide a repo-less call.
  expect(scanMultiRepo("function f() { const args = ['pr', 'view']; } function g(args) { exec('gh', args); }")).toHaveLength(1);
  expect(scanMultiRepo("const r = run(['pr', 'list', '--state', 'open']);")).toHaveLength(1);
  expect(scanMultiRepo("const args = ['pr', 'view']; run(args);")).toHaveLength(1);
});


it('the timeout reservation soak uses a repository-neutral fixture and still exercises recovery', async () => {
  const file = 'scripts/conveyor/soak/breaks/timeout-retry-reservation-wedged-on-failed-observation.mjs';
  expect(scanMultiRepo(read(file))).toEqual([]);
  const { default: scenario } = await import('../conveyor/soak/breaks/timeout-retry-reservation-wedged-on-failed-observation.mjs');
  expect(scenario.judge(await scenario.run())).toEqual([]);
}, 30_000); // imports + runs a soak scenario: over the 5s default under CI coverage load (seen red on PR #3890)

it('the recovered CI soak resolves repository slugs without losing its cross-repository guard', async () => {
  const file = 'scripts/conveyor/soak/breaks/recovered-ci-auto-answer-boundaries.mjs';
  expect(scanMultiRepo(read(file))).toEqual([]);
  const { default: scenario } = await import('../conveyor/soak/breaks/recovered-ci-auto-answer-boundaries.mjs');
  const report = await scenario.run();
  expect(scenario.judge(report)).toEqual([]);
  expect(report.mainReads).toHaveLength(1);
  expect(report.crossRepoWrites).toEqual([]);
}, 30_000);

it('the red-team reserve soak uses a repository-neutral fixture and preserves first-tick capacity checks', async () => {
  const file = 'scripts/conveyor/soak/breaks/red-team-reserve-first-tick.mjs';
  expect(scanMultiRepo(read(file))).toEqual([]);
  const { default: scenario } = await import('../conveyor/soak/breaks/red-team-reserve-first-tick.mjs');
  expect(scenario.judge(await scenario.run())).toEqual([]);
}, 30_000);

it('the no-code-owed soak uses a repository-neutral fixture and still refuses exhausted overrides', async () => {
  const file = 'scripts/conveyor/soak/breaks/no-code-owed-exhausted-override.mjs';
  expect(scanMultiRepo(read(file))).toEqual([]);
  const { default: scenario } = await import('../conveyor/soak/breaks/no-code-owed-exhausted-override.mjs');
  expect(scenario.judge(await scenario.run())).toEqual([]);
}, 30_000);

it('the active-claim soak uses a repository-neutral writer and preserves repair-claim exclusion', async () => {
  const file = 'scripts/conveyor/soak/breaks/no-code-rearm-active-claim.mjs';
  expect(scanMultiRepo(read(file))).toEqual([]);
  const { default: scenario } = await import('../conveyor/soak/breaks/no-code-rearm-active-claim.mjs');
  expect(scenario.judge(await scenario.run())).toEqual([]);
}, 30_000);

it('the no-code rearm recovery soak uses a repository-neutral fixture and preserves replacement recovery', async () => {
  const file = 'scripts/conveyor/soak/breaks/no-code-rearm-recovery.mjs';
  expect(scanMultiRepo(read(file))).toEqual([]);
  const { default: scenario } = await import('../conveyor/soak/breaks/no-code-rearm-recovery.mjs');
  const report = await scenario.run();
  expect(scenario.judge(report)).toEqual([]);
  expect(report.cases.map(({ length }) => length)).toEqual([40, 9]);
  for (const result of report.cases) {
    expect(result).toMatchObject({ answers: 2, receipts: 2, writes: 2, confirms: 1 });
    expect(result.planned).not.toContain('fix');
  }
}, 30_000);

it('the orphan pagination soak resolves its repository and preserves incomplete-listing recovery', async () => {
  const file = 'scripts/conveyor/soak/breaks/orphan-guard-lists-past-200.mjs';
  expect(scanMultiRepo(read(file))).toEqual([]);
  const { default: scenario } = await import('../conveyor/soak/breaks/orphan-guard-lists-past-200.mjs');
  const report = await scenario.run({ root });
  expect(scenario.judge(report)).toEqual([]);
  expect(report.got).toEqual([201]);
}, 30_000);

it('the exit-ruling soak resolves its registered repository and preserves dispatch holds', async () => {
  const file = 'scripts/conveyor/soak/breaks/exit-ruling-holds-fix-review-dispatch.mjs';
  expect(scanMultiRepo(read(file))).toEqual([]);
  const { default: scenario } = await import('../conveyor/soak/breaks/exit-ruling-holds-fix-review-dispatch.mjs');
  expect(scenario.judge(await scenario.run())).toEqual([]);
}, 30_000);

it('the pending-overdue soak resolves its registered repository and preserves the cached-draft replay', async () => {
  const file = 'scripts/conveyor/soak/breaks/red-team-pending-overdue.mjs';
  expect(scanMultiRepo(read(file))).toEqual([]);
  const { default: scenario } = await import('../conveyor/soak/breaks/red-team-pending-overdue.mjs');
  expect(scenario.judge(await scenario.run())).toEqual([]);
}, 30_000);

it('the session-review-floor soak resolves its registered repository and preserves both reviewer tiers', async () => {
  const file = 'scripts/conveyor/soak/breaks/session-review-floor-lost-at-loop.mjs';
  expect(scanMultiRepo(read(file))).toEqual([]);
  const { default: scenario } = await import('../conveyor/soak/breaks/session-review-floor-lost-at-loop.mjs');
  const report = await scenario.run();
  expect(scenario.judge(report)).toEqual([]);
  expect(report.observations).toHaveLength(12);
  expect(report.observations.filter(row => row.endsWith(': opus'))).toHaveLength(8);
  expect(report.observations.filter(row => row.endsWith(': sonnet'))).toHaveLength(4);
}, 30_000);
