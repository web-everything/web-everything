/**
 * @file scripts/lib/__tests__/verify-since-last-green.test.mjs
 * @description #xgqwuq5 — `verify.selection: since-last-green`. A fix round on a PR whose earlier commit has a
 *   clean-tree default-gate green in the green ledger selects tests (and scopes check:standards) from
 *   `<green>..HEAD` only; a merge of main, a rebase, a missing or red ledger record, or a config change in the delta
 *   falls back to the whole-PR selection. The lane marker stays keyed to the exact HEAD it verified. Real git in a
 *   temp repo (the eligibility checks are git ancestry questions; a fake runner would only restate the code).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { resolveDefaultGate as resolveGate, matchRequestedDefaultGate, describeGate } from '../verify-lane-gate.mjs';
import * as gate from '../verify-lane-gate.mjs';
import { hardenLaneGitArgs, laneGitHardeningEnv } from '../lane-git-hardening.mjs';
import { decideSinceLastGreen, findLastGreenAncestor, LAST_GREEN_LOOKBACK } from '../../readiness/test-selection.mjs';
import { recordGreenLedger, hasGreenLedger, shouldRecordGreen, greenLedgerDir, greenLedgerWritable, verifyGateDecision, VERIFY_GREEN_LEDGER_ENV } from '../lane-verify.mjs';
import { validateVerifySettings, resolveVerifySettings } from '../verify-settings.mjs';
import { hostSaturation } from '../verify-ci-only.mjs';

// An idle host deterministically reproduces the old fixture's load-dependent failure,
// without letting a missed injection read the machine's process table or load.
vi.mock('../verify-ci-only.mjs', async (importOriginal) => ({
  ...await importOriginal(),
  hostSaturation: vi.fn(() => ({ known: true, saturated: false, reason: 'fixture idle host' })),
}));
// The gate also initializes a default config at import time; these tests supply
// fileConfig explicitly and must not load the checkout or platform preferences.
vi.mock('../verify-settings.mjs', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, loadVerifySettingsFile: () => actual.validateVerifySettings(null) };
});

const fileConfig = validateVerifySettings({ relatedMode: 'import-only', standards: 'always', skipLocalForCardOnly: false, relatedMaxTests: 0 });
// Broad deltas historically refuse local selection in this suite. Pin that policy
// input: real host capacity may legitimately permit a full-suite delta instead.
const resolveDefaultGate = (options) => resolveGate({
  saturation: () => ({ known: true, saturated: true, reason: 'fixture saturated host' }),
  ...options,
});

let repo;
let ledger;
let fixtureEnv;
const gitWith = (extra = {}) => (args) => execFileSync('git', args, {
  cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 10_000, maxBuffer: 1024 * 1024,
  env: { ...fixtureEnv, ...extra },
});
const git = (args) => gitWith()(args).trim();
const write = (path, text) => { mkdirSync(join(repo, path, '..'), { recursive: true }); writeFileSync(join(repo, path), text); };
const commit = (msg, files) => { for (const [p, t] of Object.entries(files)) write(p, t); git(['add', '-A']); git(['commit', '-q', '-m', msg]); return git(['rev-parse', 'HEAD']); };
const markGreen = (sha) => recordGreenLedger({ dir: ledger, sha, record: { status: 'green' } });
const hasGreen = (sha) => hasGreenLedger({ dir: ledger, sha });
const resolve = (env = {}) => resolveDefaultGate({ runGit: git, env: { WE_VERIFY_SELECTION: 'since-last-green', ...env }, fileConfig, hasGreen });
const resolveIdle = (env = {}, ports = {}) => gate.resolveDefaultGate({
  runGit: (args) => args[0] === 'remote' ? 'https://github.com/example/fixture.git' : git(args),
  env: { WE_VERIFY_SELECTION: 'since-last-green', ...env }, fileConfig, hasGreen,
  saturation: () => ({ known: true, saturated: false, reason: 'fixture idle' }),
  fileExists: (p) => existsSync(join(repo, p)), ...ports,
});

beforeEach(() => {
  vi.mocked(hostSaturation).mockClear();
  repo = mkdtempSync(join(tmpdir(), 'since-green-'));
  ledger = mkdtempSync(join(tmpdir(), 'since-green-ledger-'));
  fixtureEnv = {
    PATH: process.env.PATH, HOME: repo, TMPDIR: tmpdir(),
    GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(repo, 'gitconfig'),
    GIT_AUTHOR_DATE: '2026-01-01T00:00:00Z', GIT_COMMITTER_DATE: '2026-01-01T00:00:00Z',
  };
  git(['init', '-q', '--template=', '-b', 'main']);
  git(['config', 'user.email', 't@t']); git(['config', 'user.name', 't']); git(['config', 'commit.gpgsign', 'false']);
  commit('base', { 'scripts/lib/a.mjs': 'export const a = 1;\n', 'scripts/lib/b.mjs': 'export const b = 1;\n', 'README.md': '# r\n' });
  git(['update-ref', 'refs/remotes/origin/main', 'HEAD']);
  git(['checkout', '-q', '-b', 'pr']);
});
afterEach(() => { vi.unstubAllEnvs(); rmSync(repo, { recursive: true, force: true }); rmSync(ledger, { recursive: true, force: true }); });

describe('since-last-green selection (#xgqwuq5)', () => {
  it('a fixer-only commit after a green selects only the delta', () => {
    const green = commit('author', { 'scripts/lib/a.mjs': 'export const a = 2;\n' });
    markGreen(green);
    commit('fixer', { 'scripts/lib/b.mjs': 'export const b = 2;\n' });
    const gate = resolve();
    expect(gate.decision.selectionMode).toMatchObject({ mode: 'since-last-green', base: green });
    expect(gate.decision.changedFiles).toEqual(['scripts/lib/b.mjs']);
    expect(gate.command).toContain('scripts/lib/b.mjs');
    expect(gate.command).not.toContain('scripts/lib/a.mjs');
    expect(describeGate(gate).split('\n')[1]).toMatch(/selection mode: since-last-green — delta [0-9a-f]{8}\.\.HEAD only/);
    // The whole-PR setting still sees both commits.
    const pr = resolve({ WE_VERIFY_SELECTION: 'pr' });
    expect(pr.decision.selectionMode.mode).toBe('pr');
    expect(pr.decision.changedFiles).toEqual(['scripts/lib/a.mjs', 'scripts/lib/b.mjs']);
  });

  it('verify.selection=pr never looks for a green, and says so', () => {
    markGreen(commit('author', { 'scripts/lib/a.mjs': 'export const a = 2;\n' }));
    commit('fixer', { 'scripts/lib/b.mjs': 'export const b = 2;\n' });
    const gate = resolve({ WE_VERIFY_SELECTION: 'pr' });
    expect(gate.decision.selectionMode).toEqual({ mode: 'pr', reason: "verify.selection is 'pr'" });
    expect(describeGate(gate)).toContain("selection mode: pr — whole PR diff vs origin/main (verify.selection is 'pr')");
  });

  it('uncommitted fixer edits on top of the delta are part of the selection', () => {
    markGreen(commit('author', { 'scripts/lib/a.mjs': 'export const a = 2;\n' }));
    commit('fixer', { 'scripts/lib/b.mjs': 'export const b = 2;\n' });
    write('scripts/lib/c.mjs', 'export const c = 1;\n');
    expect(resolve().decision.changedFiles).toEqual(['scripts/lib/b.mjs', 'scripts/lib/c.mjs']);
  });

  it('picks the NEWEST green ancestor', () => {
    markGreen(commit('one', { 'scripts/lib/a.mjs': 'export const a = 2;\n' }));
    const second = commit('two', { 'scripts/lib/a.mjs': 'export const a = 3;\n' });
    markGreen(second);
    commit('three', { 'scripts/lib/b.mjs': 'export const b = 2;\n' });
    expect(findLastGreenAncestor({ runGit: git, hasGreen })).toBe(second);
  });

  it('falls back to the whole PR after a merge of main', () => {
    const green = commit('author', { 'scripts/lib/a.mjs': 'export const a = 2;\n' });
    markGreen(green);
    git(['checkout', '-q', 'main']);
    commit('main moved', { 'README.md': '# r2\n' });
    git(['update-ref', 'refs/remotes/origin/main', 'HEAD']);
    git(['checkout', '-q', 'pr']);
    git(['merge', '-q', '--no-edit', 'main']);
    commit('fixer', { 'scripts/lib/b.mjs': 'export const b = 2;\n' });
    const gate = resolve();
    expect(gate.decision.selectionMode.mode).toBe('pr');
    expect(gate.decision.selectionMode.reason).toMatch(/merge commit/);
    expect(gate.decision.changedFiles).toEqual(['scripts/lib/a.mjs', 'scripts/lib/b.mjs']);
    expect(describeGate(gate).split('\n')[1]).toMatch(/selection mode: pr — whole PR diff vs origin\/main \(fallback — /);
  });

  it('falls back after a rebase onto a newer main (the green is no longer an ancestor)', () => {
    markGreen(commit('author', { 'scripts/lib/a.mjs': 'export const a = 2;\n' }));
    git(['checkout', '-q', 'main']);
    commit('main moved', { 'README.md': '# r2\n' });
    git(['update-ref', 'refs/remotes/origin/main', 'HEAD']);
    git(['checkout', '-q', 'pr']);
    git(['rebase', '-q', 'main']);
    commit('fixer', { 'scripts/lib/b.mjs': 'export const b = 2;\n' });
    const gate = resolve();
    expect(gate.decision.selectionMode.mode).toBe('pr');
    expect(gate.decision.changedFiles).toEqual(['scripts/lib/a.mjs', 'scripts/lib/b.mjs']);
  });

  it('a green that is not an ancestor or whose merge-base moved is refused by the eligibility check itself', () => {
    const green = commit('author', { 'scripts/lib/a.mjs': 'export const a = 2;\n' });
    git(['checkout', '-q', 'main']);
    const other = commit('elsewhere', { 'README.md': '# r3\n' });
    git(['checkout', '-q', 'pr']);
    commit('fixer', { 'scripts/lib/b.mjs': 'export const b = 2;\n' });
    expect(decideSinceLastGreen({ runGit: git, greenSha: other })).toMatchObject({ eligible: false, reason: expect.stringMatching(/not an ancestor/) });
    expect(decideSinceLastGreen({ runGit: git, greenSha: green })).toMatchObject({ eligible: true });
    expect(decideSinceLastGreen({ runGit: git, greenSha: git(['rev-parse', 'HEAD']) })).toMatchObject({ eligible: false });
    expect(decideSinceLastGreen({ runGit: git, greenSha: null })).toMatchObject({ eligible: false });
  });

  it('falls back when there is no green record, or only a red one', () => {
    const author = commit('author', { 'scripts/lib/a.mjs': 'export const a = 2;\n' });
    commit('fixer', { 'scripts/lib/b.mjs': 'export const b = 2;\n' });
    expect(resolve().decision.selectionMode).toMatchObject({ mode: 'pr', reason: expect.stringMatching(/no green verify/) });
    writeFileSync(join(ledger, `${author}.json`), JSON.stringify({ sha: author, status: 'red' }));
    expect(resolve().decision.selectionMode.mode).toBe('pr');
    writeFileSync(join(ledger, `${author}.json`), '{torn');
    expect(resolve().decision.selectionMode.mode).toBe('pr');
  });

  it('a config/deps change in the delta falls back to the whole-PR rules (no silent narrowing)', () => {
    markGreen(commit('author', { 'scripts/lib/a.mjs': 'export const a = 2;\n' }));
    commit('fixer', { 'package.json': '{"name":"x"}\n' });
    const gate = resolve();
    expect(gate.decision.selectionMode.mode).toBe('pr');
    expect(gate.decision.selectionMode.reason).toMatch(/delta since [0-9a-f]{8} cannot use a selected run/);
    expect(gate.decision.changedFiles).toEqual(['package.json', 'scripts/lib/a.mjs']);
  });

  // Isolate outside input: host CPU/process saturation, which controls config/deps fallback selection.
  it.each([
    ['ordinary environment', {}],
    ['urgent-verify shard environment', {
      CI: 'true', GITHUB_ACTIONS: 'true', WE_VERIFY_SELECTION: 'pr', WE_DIFF_TEST_SELECTION: '0',
      WE_VERIFY_GREEN_LEDGER_DIR: 'unused-host-ledger', WE_STRIP_POOL_ROOT_FROM_CHILD: '1',
      LANE_POOL_ROOT: 'unused-host-pool',
    }],
  ])('config/deps fallback uses fixture saturation without probing the host (%s)', (_name, ambientEnv) => {
    for (const [key, value] of Object.entries(ambientEnv)) vi.stubEnv(key, value);
    markGreen(commit('author', { 'scripts/lib/a.mjs': 'export const a = 2;\n' }));
    commit('fixer', { 'package.json': '{"name":"x"}\n' });
    const gate = resolve();
    expect(hostSaturation).not.toHaveBeenCalled();
    expect(gate.decision.selectionMode.mode).toBe('pr');
    expect(gate.decision.mode).toBe('blocked');
    expect(gate.decision.changedFiles).toEqual(['package.json', 'scripts/lib/a.mjs']);
  });

  // Review round 1, finding 1: card-only is CI's WHOLE-PR definition, never the delta's. A fixer commit that touches
  // only a backlog card, on a PR that also carries code, must still run a real (delta) gate and never card-only-skip.
  describe('skipLocalForCardOnly (shipped value: true)', () => {
    const skipConfig = validateVerifySettings({ relatedMode: 'import-only', standards: 'always', skipLocalForCardOnly: true, relatedMaxTests: 0 });
    const resolveSkip = (env = {}) => resolveDefaultGate({ runGit: git, env: { WE_VERIFY_SELECTION: 'since-last-green', ...env }, fileConfig: skipConfig, hasGreen });
    it('a card-only fixer commit after a code green does NOT card-only-skip (the PR is not card-only)', () => {
      markGreen(commit('author', { 'scripts/lib/a.mjs': 'export const a = 2;\n' }));
      commit('fixer card', { 'backlog/zz9-card.md': '# card\n' });
      const gate = resolveSkip();
      expect(gate.decision.mode).not.toBe('card-only-skip');
      expect(gate.command).not.toContain('local gate skipped');
      expect(gate.decision.selectionMode).toMatchObject({ mode: 'since-last-green' });
      expect(gate.decision.changedFiles).toEqual(['backlog/zz9-card.md']);
    });
    it('a PR that is card-only as a whole still skips (whole-PR fallback, CI\'s definition)', () => {
      markGreen(commit('author card', { 'backlog/zz8-card.md': '# card\n' }));
      commit('fixer card', { 'backlog/zz9-card.md': '# card\n' });
      const gate = resolveSkip();
      expect(gate.decision.mode).toBe('card-only-skip');
      expect(gate.decision.selectionMode.mode).toBe('pr');
    });
  });

  // Review round 1, finding 3: every git query the eligibility check makes fails closed to the whole-PR selection.
  describe('falls back to whole-PR selection when any eligibility git query fails', () => {
    const wholePr = ['scripts/lib/a.mjs', 'scripts/lib/b.mjs'];
    const seed = () => {
      markGreen(commit('author', { 'scripts/lib/a.mjs': 'export const a = 2;\n' }));
      commit('fixer', { 'scripts/lib/b.mjs': 'export const b = 2;\n' });
    };
    const failing = (matches) => (args) => {
      if (matches(args)) throw new Error('injected git failure');
      return git(args);
    };
    const queries = [
      ['rev-parse HEAD', (a) => a[0] === 'rev-parse' && a[1] === 'HEAD', /could not check/],
      ['merge-base --is-ancestor', (a) => a[0] === 'merge-base' && a[1] === '--is-ancestor', /not an ancestor/],
      ['rev-list --merges', (a) => a[0] === 'rev-list' && a.includes('--merges'), /could not check/],
      ['merge-base origin/main <green>', (a) => a[0] === 'merge-base' && a[1] === 'origin/main' && a[2] !== 'HEAD', /could not check/],
      ['rev-list lookback', (a) => a[0] === 'rev-list' && !a.includes('--merges'), /no green verify/],
    ];
    it('the pinned merge-base query failing leaves no since-last-green selection (and no narrowed set)', () => {
      seed();
      const gate = resolveDefaultGate({ runGit: failing((a) => a[0] === 'merge-base' && a[1] === 'origin/main' && a[2] === 'HEAD'),
        env: { WE_VERIFY_SELECTION: 'since-last-green' }, fileConfig, hasGreen });
      expect(gate.decision.selectionMode.mode).toBe('pr');
      expect(gate.decision.changedFiles).toBeNull();
    });
    it('empty output from the merge-base queries is ineligible, not a match', () => {
      seed();
      const empty = (a) => (a[0] === 'merge-base' && a[1] === 'origin/main' && a[2] !== 'HEAD' ? '' : git(a));
      const gate = resolveDefaultGate({ runGit: empty, env: { WE_VERIFY_SELECTION: 'since-last-green' }, fileConfig, hasGreen });
      expect(gate.decision.selectionMode.mode).toBe('pr');
      expect(gate.decision.changedFiles).toEqual(wholePr);
    });
    it('a green older than the lookback window is not found (whole-PR selection)', () => {
      markGreen(commit('author', { 'scripts/lib/a.mjs': 'export const a = 2;\n' }));
      for (let i = 0; i < LAST_GREEN_LOOKBACK + 1; i++) commit(`fixer ${i}`, { 'scripts/lib/b.mjs': `export const b = ${i + 2};\n` });
      const gate = resolve();
      expect(gate.decision.selectionMode).toMatchObject({ mode: 'pr', reason: expect.stringMatching(/no green verify/) });
      expect(gate.decision.changedFiles).toEqual(wholePr);
    });
    it.each(queries)('%s', (_name, matches, reason) => {
      seed();
      const gate = resolveDefaultGate({ runGit: failing(matches), env: { WE_VERIFY_SELECTION: 'since-last-green' }, fileConfig, hasGreen });
      expect(gate.decision.selectionMode.mode).toBe('pr');
      expect(gate.decision.selectionMode.reason).toMatch(reason);
      expect(gate.decision.changedFiles).toEqual(wholePr);
    });
  });

  it('the dispatched child still recognizes an older requester\'s whole-PR stamp', () => {
    markGreen(commit('author', { 'scripts/lib/a.mjs': 'export const a = 2;\n' }));
    commit('fixer', { 'scripts/lib/b.mjs': 'export const b = 2;\n' });
    const ours = resolve();
    const requested = resolve({ WE_VERIFY_SELECTION: 'pr' });
    expect(ours.command).not.toBe(requested.command);
    const plan = matchRequestedDefaultGate({ gate: requested.command, env: { WE_VERIFY_SELECTION: 'since-last-green' }, resolved: ours,
      resolveUnder: (env) => resolveDefaultGate({ runGit: git, env, fileConfig, hasGreen }) });
    expect(plan?.command).toBe(requested.command);
    expect(plan.decision.selectionMode.mode).toBe('pr');
  });

  it('the marker binding is unchanged: a green for the earlier head never satisfies the gate for HEAD', () => {
    const green = commit('author', { 'scripts/lib/a.mjs': 'export const a = 2;\n' });
    const head = commit('fixer', { 'scripts/lib/b.mjs': 'export const b = 2;\n' });
    const nowMs = Date.parse('2026-01-01T00:00:00Z');
    const record = { sha: green, status: 'green', startedAt: new Date(nowMs).toISOString(), finishedAt: new Date(nowMs).toISOString(), exitCode: 0, suites: 'x' };
    expect(verifyGateDecision({ record, headSha: head, requireVerified: true, nowMs }).ok).toBe(false);
    expect(verifyGateDecision({ record: { ...record, sha: head }, headSha: head, requireVerified: true, nowMs }).ok).toBe(true);
  });
});

describe('full-delta fallback for branch-local deletions', () => {
  const op = 'scripts/operations/zz-op.mjs';
  const seed = (extra = {}) => {
    const green = commit('author', { [op]: 'export const op = 1;\n', 'scripts/lib/a.mjs': 'export const a = 2;\n', ...extra });
    markGreen(green);
    return green;
  };
  const remove = (...paths) => { git(['rm', '--', ...paths]); return commit('fixer', {}); };
  const expectFullDelta = (result) => {
    expect(result.decision.mode).toBe('full');
    expect(result.decision.selectionMode.mode).toBe('since-last-green');
    expect(result.command).toBe('npx vitest run && node scripts/check-standards.mjs');
  };

  it('a source file added and deleted inside the PR uses the whole-PR selection, not the full suite (idle host)', () => {
    const green = seed();
    remove(op);
    const result = resolveIdle();
    const pr = resolveIdle({ WE_VERIFY_SELECTION: 'pr' });
    expect(result.decision.mode).toBe('shrink');
    expect(result.decision.selectionMode).toMatchObject({ mode: 'pr', base: green, deltaFull: true });
    expect(result.decision.selectionMode.reason).toMatch(/^fallback — the delta since [0-9a-f]{8} needs the full suite only for source file\(s\) added and deleted inside this PR \(scripts\/operations\/zz-op\.mjs; absent in merge-base tree [0-9a-f]{8} and in the worktree\)/);
    expect(result.decision.changedFiles).toEqual(['scripts/lib/a.mjs']);
    expect(result.command).toBe(pr.command);
    const { selectionMode, ...decision } = result.decision;
    const { selectionMode: prMode, ...prDecision } = pr.decision;
    expect({ ...result, decision }).toEqual({ ...pr, decision: prDecision });
    expect(gate.describeGate(result).split('\n')[1]).toMatch(/selection mode: pr — whole PR diff vs origin\/main \(fallback — the delta since/);
  });

  it('a deletion of a file present on main keeps the full suite', () => {
    seed(); remove('scripts/lib/b.mjs'); expectFullDelta(resolveIdle());
  });
  it('a rename-copy then delete of a main file keeps the full suite', () => {
    seed({ 'scripts/lib/b2.mjs': readFileSync(join(repo, 'scripts/lib/b.mjs'), 'utf8') });
    remove('scripts/lib/b.mjs'); expectFullDelta(resolveIdle());
  });
  it('mixed branch-local and main deletions keep the full suite', () => {
    seed(); remove(op, 'scripts/lib/b.mjs'); expectFullDelta(resolveIdle());
  });
  it('a branch-local deletion alongside an R100 main-file rename keeps the full gate and refuses unreadable rename evidence', () => {
    const green = seed();
    git(['mv', 'scripts/lib/b.mjs', 'scripts/lib/b-renamed.mjs']);
    remove(op);
    expect(git(['diff', '--name-status', '--find-renames=100%', green])).toContain('R100\tscripts/lib/b.mjs\tscripts/lib/b-renamed.mjs');
    expect(git(['diff', '--name-only', '--diff-filter=D', green])).toBe(op);
    expectFullDelta(resolveIdle());
    const probe = ['diff', '--name-only', '--no-renames', '--diff-filter=D', git(['merge-base', 'origin/main', 'HEAD']), '--'];
    for (const evidence of [undefined, null, 'unreadable', new Error('probe failed')]) {
      const runGit = (args) => {
        if (JSON.stringify(args) === JSON.stringify(probe)) {
          if (evidence instanceof Error) throw evidence;
          return evidence;
        }
        return git(args);
      };
      expectFullDelta(resolveIdle({}, { runGit }));
    }
  });
  it('a trigger alongside a branch-local deletion keeps the full suite', () => {
    seed(); git(['rm', '--', op]); commit('fixer', { 'package.json': '{"name":"fixture"}\n' });
    expectFullDelta(resolveIdle());
  });
  it('a deletion recreated as an untracked file keeps the full suite', () => {
    seed(); remove(op); write(op, 'export const recreated = true;\n'); expectFullDelta(resolveIdle());
  });
  it('a deletion recreated as an ignored file keeps the full suite', () => {
    seed(); git(['rm', '--', op]); commit('fixer', { '.gitignore': `${op}\n` }); write(op, 'export const ignored = true;\n');
    expect(git(['ls-files', '--others', '--exclude-standard'])).toBe('');
    expectFullDelta(resolveIdle());
  });
  it('whole-PR membership independently rejects a forcing path', () => {
    seed(); remove(op); write(op, 'export const recreated = true;\n');
    expect(resolveIdle({ WE_VERIFY_SELECTION: 'pr' }).decision.changedFiles).toContain(op);
    expectFullDelta(resolveIdle({}, { fileExists: () => false }));
  });
  it('a whole-PR full result keeps the delta full', () => {
    seed({ 'package.json': '{"name":"fixture"}\n' }); remove(op); expectFullDelta(resolveIdle());
  });
  it('a whole-PR blocked result keeps the delta full', () => {
    seed(Object.fromEntries(Array.from({ length: 301 }, (_, i) => [`scripts/zz${i}.mjs`, `export const n = ${i};\n`])));
    remove(op);
    expect(resolveIdle({ WE_VERIFY_SELECTION: 'pr' }).decision.mode).toBe('blocked');
    expectFullDelta(resolveIdle());
  });
  it('a card-only whole PR still takes the existing card-only skip', () => {
    const green = commit('author', { [op]: 'export const op = 1;\n', 'backlog/zz-card.md': '# card\n' });
    markGreen(green); remove(op);
    const result = resolveIdle({}, { fileConfig: validateVerifySettings({ relatedMode: 'import-only', standards: 'always', skipLocalForCardOnly: true, relatedMaxTests: 0 }) });
    expect(result.decision.mode).toBe('card-only-skip');
    expect(result.decision.selectionMode.mode).toBe('pr');
  });
  it('the saturated host keeps the existing blocked fallback without deltaFull', () => {
    seed(); remove(op);
    const result = resolveIdle({}, { saturation: () => ({ known: true, saturated: true, reason: 'fixture busy' }) });
    expect(result.decision.mode).toBe('shrink');
    expect(result.decision.selectionMode).toMatchObject({ mode: 'pr', reason: expect.stringMatching(/^fallback — .*cannot use a selected run/) });
    expect(result.decision.selectionMode).not.toHaveProperty('deltaFull');
  });
  it('the reason lists at most five paths plus a (+N more) count', () => {
    const paths = Array.from({ length: 7 }, (_, i) => `scripts/operations/zz-${i}.mjs`);
    const green = commit('author', { 'scripts/lib/a.mjs': 'export const a = 2;\n', ...Object.fromEntries(paths.map(p => [p, 'export const op = 1;\n'])) });
    markGreen(green); remove(...paths);
    const result = resolveIdle();
    expect(result.decision.mode).toBe('shrink');
    expect(result.decision.selectionMode.reason).toContain(`(${paths.slice(0, 5).join(', ')} (+2 more); absent in merge-base tree`);
    for (const p of paths.slice(5)) expect(result.decision.selectionMode.reason).not.toContain(p);
  });
});

describe('deltaFullOnlyFromBranchLocalDeletions', () => {
  const mergeBase = 'a'.repeat(40);
  const input = (overrides = {}) => ({
    delta: { decision: { mode: 'full', triggerFiles: [], deletedSourceFiles: ['scripts/zz.mjs'] } },
    base: 'origin/main', runGit: vi.fn(args => args[0] === 'merge-base' ? mergeBase : ''),
    fileExists: vi.fn(() => false), ...overrides,
  });
  const decision = (values) => ({ decision: { mode: 'full', triggerFiles: [], deletedSourceFiles: ['a.mjs'], ...values } });
  const refuses = (options) => {
    expect(gate.deltaFullOnlyFromBranchLocalDeletions(options)).toEqual({ ok: false, reason: expect.any(String) });
  };
  it('accepts canonical absent paths with one pinned, literal tree probe', () => {
    const options = input({ delta: decision({ deletedSourceFiles: ['@scope/a+b-c_1.mjs'] }) });
    expect(gate.deltaFullOnlyFromBranchLocalDeletions(options)).toEqual({ ok: true, paths: ['@scope/a+b-c_1.mjs'], mergeBase });
    expect(options.runGit.mock.calls).toEqual([
      [['merge-base', 'origin/main', 'HEAD']],
      [['ls-tree', '-z', '--full-tree', '--name-only', mergeBase, '--', '@scope/a+b-c_1.mjs']],
      [['diff', '--name-only', '--no-renames', '--diff-filter=D', mergeBase, '--']],
    ]);
    expect(options.fileExists).toHaveBeenCalledTimes(1);
    expect(options.fileExists).toHaveBeenCalledWith('@scope/a+b-c_1.mjs');
  });
  it('refuses a non-full delta', () => {
    refuses(input({ delta: decision({ mode: 'shrink' }) }));
    refuses(input({ delta: null }));
  });
  it('refuses a non-empty or non-array triggerFiles', () => {
    for (const triggerFiles of [['package.json'], undefined, null, '']) refuses(input({ delta: decision({ triggerFiles }) }));
  });
  it('refuses an empty deletedSourceFiles', () => {
    for (const deletedSourceFiles of [[], undefined, null, 'a.mjs']) refuses(input({ delta: decision({ deletedSourceFiles }) }));
  });
  it('accepts 300 paths and refuses 301', () => {
    const paths = Array.from({ length: 300 }, (_, i) => `scripts/a${i}.mjs`);
    expect(gate.deltaFullOnlyFromBranchLocalDeletions(input({ delta: decision({ deletedSourceFiles: paths }) }))).toEqual({ ok: true, paths, mergeBase });
    const options = input({ delta: decision({ deletedSourceFiles: [...paths, 'scripts/extra.mjs'] }) });
    refuses(options);
    expect(options.runGit).not.toHaveBeenCalled();
    expect(options.fileExists).not.toHaveBeenCalled();
  });
  it('refuses sparse arrays and non-string slots', () => {
    for (const paths of [[, 'a.mjs'], ['a.mjs', 1], [null]]) refuses(input({ delta: decision({ deletedSourceFiles: paths }) }));
  });
  const invalidPaths = (paths) => {
    for (const p of paths) {
      const options = input({ delta: decision({ deletedSourceFiles: [p] }) });
      refuses(options);
      expect(options.runGit).not.toHaveBeenCalled();
      expect(options.fileExists).not.toHaveBeenCalled();
    }
  };
  it('refuses a leading hyphen in the first or a later segment', () => invalidPaths(['-a.mjs', 'dir/-a.mjs']));
  it('refuses control characters, CR/LF, NUL, leading and trailing whitespace', () => {
    invalidPaths(['a\x01.mjs', 'a\x1b.mjs', 'a\x7f.mjs', 'a\r.mjs', 'a\n.mjs', 'a\0.mjs', ' a.mjs', 'a.mjs ', 'a\t.mjs', 'a.mjs\n', 'a.mjs\r\n']);
  });
  it('refuses backslash, colon, leading or trailing slash, double slash, ./ and .. segments', () => {
    invalidPaths(['dir\\a.mjs', 'a:mjs', '/a.mjs', 'dir/', 'dir//a.mjs', './a.mjs', '../a.mjs', 'dir/./a.mjs', 'dir/../a.mjs', '.hidden/a.mjs', 'dir/.a.mjs', 'a?.mjs', 'a*.mjs']);
  });
  it('refuses non-ASCII (NFC and NFD forms)', () => invalidPaths(['é.mjs', 'e\u0301.mjs']));
  it('refuses a missing or non-hex merge-base', () => {
    for (const output of ['', 'bad', 'A'.repeat(40), 'a'.repeat(39), `${mergeBase}\n${mergeBase}`]) {
      const runGit = vi.fn(() => output);
      refuses(input({ runGit }));
      expect(runGit).toHaveBeenCalledTimes(1);
    }
    refuses(input({ runGit: () => { throw new Error('merge-base unreadable'); } }));
  });
  it('refuses when ls-tree throws', () => {
    for (const message of ['unreadable tree', 'ETIMEDOUT']) {
      const options = input({ runGit: args => { if (args[0] === 'merge-base') return mergeBase; throw new Error(message); } });
      refuses(options);
      expect(options.fileExists).not.toHaveBeenCalled();
    }
  });
  it('refuses ANY non-empty ls-tree output, even a single space or a name that is not an input path', () => {
    for (const output of [' ', '\n', 'other.mjs\0', 'scripts/zz.mjs\0', undefined, null]) {
      const options = input({ runGit: args => args[0] === 'merge-base' ? mergeBase : output });
      refuses(options);
      expect(options.fileExists).not.toHaveBeenCalled();
    }
  });
  it('refuses when fileExists is missing, throws, or reports the path present', () => {
    for (const fileExists of [undefined, () => { throw new Error('unreadable path'); }, () => true, () => undefined, () => null]) refuses(input({ fileExists }));
  });
  it("with a runner built like production, an absent path gives exactly '' and a present path refuses", () => {
    const runGit = args => execFileSync('git', hardenLaneGitArgs(args), {
      cwd: repo, encoding: 'utf8', env: laneGitHardeningEnv(fixtureEnv),
      stdio: ['ignore', 'pipe', 'pipe'], timeout: 10_000, maxBuffer: 1024 * 1024,
    }).trim();
    const mb = git(['merge-base', 'origin/main', 'HEAD']);
    expect(runGit(['ls-tree', '-z', '--full-tree', '--name-only', mb, '--', 'scripts/missing.mjs'])).toBe('');
    expect(gate.deltaFullOnlyFromBranchLocalDeletions(input({ delta: decision({ deletedSourceFiles: ['scripts/missing.mjs'] }), runGit }))).toEqual({ ok: true, paths: ['scripts/missing.mjs'], mergeBase: mb });
    refuses(input({ delta: decision({ deletedSourceFiles: ['scripts/lib/b.mjs'] }), runGit }));
  });
  it('refuses under GIT_LITERAL_PATHSPECS, GIT_GLOB_PATHSPECS and GIT_ICASE_PATHSPECS when the path exists', () => {
    for (const extra of [{ GIT_LITERAL_PATHSPECS: '1' }, { GIT_GLOB_PATHSPECS: '1' }, { GIT_ICASE_PATHSPECS: '1' }]) {
      refuses(input({ delta: decision({ deletedSourceFiles: ['scripts/lib/b.mjs'] }), runGit: gitWith(extra) }));
    }
  });
  it('explicitOverrideNeedsAffectedTests', () => {
    const changedFiles = ['scripts/lib/a.mjs'];
    for (const d of [{ mode: 'shrink', selectionMode: { deltaFull: true } }, { mode: 'blocked' }, { mode: 'full' }]) {
      expect(gate.explicitOverrideNeedsAffectedTests({ ...d, changedFiles })).toBe(true);
      expect(gate.explicitOverrideNeedsAffectedTests({ ...d, changedFiles: [] })).toBe(false);
      expect(gate.explicitOverrideNeedsAffectedTests({ ...d, changedFiles: null })).toBe(false);
    }
    expect(gate.explicitOverrideNeedsAffectedTests({ mode: 'shrink', changedFiles })).toBe(false);
    expect(gate.explicitOverrideNeedsAffectedTests(null)).toBe(false);
  });
});

describe('green ledger (#xgqwuq5)', () => {
  const sha = 'a'.repeat(40);
  it('round-trips a record and refuses non-sha keys', () => {
    expect(hasGreenLedger({ dir: ledger, sha })).toBe(false);
    expect(recordGreenLedger({ dir: ledger, sha, record: { status: 'green' } })).toBe(true);
    expect(hasGreenLedger({ dir: ledger, sha })).toBe(true);
    expect(JSON.parse(readFileSync(join(ledger, `${sha}.json`), 'utf8')).sha).toBe(sha);
    expect(recordGreenLedger({ dir: ledger, sha: '../evil', record: { status: 'green' } })).toBe(false);
    expect(hasGreenLedger({ dir: ledger, sha: '../evil' })).toBe(false);
  });
  it('records only a clean-tree default-gate green', () => {
    const ok = { status: 'green', defaultGate: true, admissionFallback: null, treeHash: 'h', cleanTree: true };
    expect(shouldRecordGreen(ok)).toBe(true);
    expect(shouldRecordGreen({ ...ok, status: 'red' })).toBe(false);
    expect(shouldRecordGreen({ ...ok, defaultGate: false })).toBe(false);
    expect(shouldRecordGreen({ ...ok, admissionFallback: 'whole-gate' })).toBe(false);
    expect(shouldRecordGreen({ ...ok, treeHash: null })).toBe(false);
    expect(shouldRecordGreen({ ...ok, cleanTree: false })).toBe(false);
    // A run that skipped its gate (card-only) vouches for nothing: it must never become a "last green".
    expect(shouldRecordGreen({ ...ok, skipped: 'card-only' })).toBe(false);
    expect(shouldRecordGreen({ ...ok, skipped: true })).toBe(false);
    // Records the pre-fix card-only path already wrote (shared coordination-root ledger) stop vouching on read.
    writeFileSync(join(ledger, `${sha}.json`), JSON.stringify({ sha, status: 'green', suites: "echo 'verify-lane: card-only diff - local gate skipped; CI runs the full check:standards'" }));
    expect(hasGreenLedger({ dir: ledger, sha })).toBe(false);
    writeFileSync(join(ledger, `${sha}.json`), JSON.stringify({ sha, status: 'green', skipped: 'card-only' }));
    expect(hasGreenLedger({ dir: ledger, sha })).toBe(false);
  });
  it('lives in the coordination root and is written only from pool lanes or an explicit override', () => {
    expect(greenLedgerDir({ env: {}, coordinationRoot: '/c' })).toBe(join('/c', 'verify-green'));
    expect(greenLedgerDir({ env: { [VERIFY_GREEN_LEDGER_ENV]: '/x' }, coordinationRoot: '/c' })).toBe('/x');
    expect(greenLedgerWritable({ repo: `${sep}w${sep}.lanes${sep}web-everything${sep}lane-3`, env: {} })).toBe(true);
    expect(greenLedgerWritable({ repo: `${sep}tmp${sep}fixture`, env: {} })).toBe(false);
    expect(greenLedgerWritable({ repo: `${sep}tmp${sep}fixture`, env: { [VERIFY_GREEN_LEDGER_ENV]: '/x' } })).toBe(true);
  });
});

describe('verify.selection setting (#xgqwuq5)', () => {
  it('defaults to since-last-green, accepts pr, ignores junk', () => {
    expect(resolveVerifySettings({ fileConfig: validateVerifySettings(null), env: {} }).values.selection).toBe('since-last-green');
    expect(resolveVerifySettings({ fileConfig: validateVerifySettings({ selection: 'pr' }), env: {} }).values.selection).toBe('pr');
    expect(resolveVerifySettings({ fileConfig: validateVerifySettings(null), env: { WE_VERIFY_SELECTION: 'pr' } }).values.selection).toBe('pr');
    expect(resolveVerifySettings({ fileConfig: validateVerifySettings({ selection: 'bogus' }), env: {} }).values.selection).toBe('since-last-green');
  });
});
