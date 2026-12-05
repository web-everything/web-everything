/** @file hermetic-tests.test.mjs — the hermetic-tests decision, shims, guard and declared settings (card xcu4cqf). */
import fsNative from 'node:fs';
import promisesNative from 'node:fs/promises';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, realpathSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { realHomedir, setupHermeticTestFile } from '../hermetic-tests-vitest.mjs';
import { makeGitOverlay } from '../hermetic-git-overlay.mjs';
import { laneGitHardeningEnv, scrubInheritedGitEnv } from '../lane-git-hardening.mjs';
import { assertRunnerFreshness, FRESHNESS_CACHE, FRESHNESS_REF } from '../../operations/runner-freshness.mjs';
import {
  DEBT_ENV, GH_FIXTURE_ENV, HERMETIC_ENV, HERMETIC_MODE_ENV, HermeticAccessError, LIVE_ACCESS_MESSAGE, LIVE_GITHUB_ENV_KEYS, REAL_REPOS_ENV, REPORT_FILE_ENV, TEST_ID_ENV, TEST_NAME_ENV,
  VIOLATIONS_DIR_ENV, VIOLATIONS_FILE, buildGuardContext, classifyFetchUrl, classifyFsPath, classifyGitArgs,
  fakeGhScript, fakeHomeEnv, hermeticDebtFiles, gitShimScript, gitTargetDir, urlToFsPath, hermeticMode, installHermeticGuards, isHermetic, liveSuiteFiles,
  loadHermeticSettings, parseHermeticSettings, parseViolationLog,
} from '../hermetic-tests.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
describe('Git overlay with scrubbed repository environment', () => {
  it('runs the real freshness fetch against the fixture after Git environment scrubbing', () => {
    const base = mkdtempSync(join(tmpdir(), "overlay ' $(inert)-"));
    const overlay = makeGitOverlay(ROOT, { base });
    try {
      const env = { ...process.env, ...overlay.env, LANE_POOL_ROOT: join(base, 'absent-pool'),
        WE_DAEMON_MANAGED_CLONE: '', WE_OPERATION_ALLOW_STALE: '' };
      const hardened = laneGitHardeningEnv(scrubInheritedGitEnv(env));
      expect(hardened.GIT_DIR).toBeUndefined();
      expect(hardened.GIT_WORK_TREE).toBeUndefined();
      const result = spawnSync('git', ['rev-parse', '--absolute-git-dir'], {
        cwd: ROOT, env: hardened, encoding: 'utf8', timeout: 5000,
      });
      expect(result.status, result.stderr).toBe(0);
      expect(realpathSync(result.stdout.trim())).toBe(realpathSync(overlay.gitDir));
      expect(assertRunnerFreshness({ declaration: { name: 'verify' },
        moduleUrl: pathToFileURL(join(ROOT, 'scripts/operations/run.mjs')).href }, { env }))
        .toEqual({ behind: 0, uncertainty: '' });
      // A fresh cache is written only in the overlay; the fetch used its local origin.
      expect(JSON.parse(readFileSync(join(overlay.gitDir, FRESHNESS_CACHE), 'utf8')))
        .toMatchObject({ remote: overlay.gitDir, ref: overlay.head });
    } finally { overlay.cleanup(); rmSync(base, { recursive: true, force: true }); }
  });

  it('does not fall back to real remote refs when the fixture ref is missing', () => {
    const overlay = makeGitOverlay(ROOT);
    try {
      rmSync(join(overlay.gitDir, FRESHNESS_REF));
      const result = spawnSync('git', ['rev-parse', '--verify', FRESHNESS_REF], {
        cwd: ROOT, env: laneGitHardeningEnv(scrubInheritedGitEnv({ ...process.env, ...overlay.env })),
        encoding: 'utf8', timeout: 5000,
      });
      expect(result.status).toBe(128);
      expect(result.stdout).toBe('');
    } finally { overlay.cleanup(); }
  });

  it('keeps the existing hermetic Git guard in the executable chain', () => {
    const overlay = makeGitOverlay(ROOT);
    try {
      const violations = join(overlay.gitDir, 'violations');
      const result = spawnSync('git', ['rev-parse', '--verify', FRESHNESS_REF], {
        cwd: ROOT, encoding: 'utf8', timeout: 5000,
        env: { ...process.env, ...overlay.env, [HERMETIC_ENV]: '1', [HERMETIC_MODE_ENV]: 'enforce',
          [DEBT_ENV]: '', [REAL_REPOS_ENV]: realpathSync(overlay.gitDir),
          [VIOLATIONS_DIR_ENV]: violations, [TEST_ID_ENV]: 'overlay-guard' },
      });
      expect(result.status).toBe(128);
      expect(parseViolationLog(readFileSync(join(violations, VIOLATIONS_FILE), 'utf8')))
        .toEqual([expect.objectContaining({ testId: 'overlay-guard', kind: 'git' })]);
    } finally { overlay.cleanup(); }
  });
});

const HOME = '/home/op';
const SETTINGS = {
  liveSuite: { schedule: { cron: '0 * * * *', intervalHours: 1 }, tests: [] },
  guardedRoots: [
    { id: 'conveyor-state', path: '~/.claude/daemon-self-sync-state' },
    { id: 'lane-pool', path: '~/workspace/.lanes' },
    { id: 'primary-backlog', path: '~/workspace/webeverything/backlog' },
  ],
  ambientRootEnv: ['CONVEYOR_STATE_ROOT'],
  siblingRepos: ['frontierui'],
};

describe('hermetic mode switch', () => {
  it('is ON unless explicitly "0"', () => {
    expect(isHermetic({})).toBe(true);
    expect(isHermetic({ [HERMETIC_ENV]: '1' })).toBe(true);
    expect(isHermetic({ [HERMETIC_ENV]: '0' })).toBe(false);
  });
  it('report mode is a local diagnostic only — CI always enforces', () => {
    expect(hermeticMode({})).toBe('enforce');
    expect(hermeticMode({ WE_HERMETIC_MODE: 'report' })).toBe('report');
    expect(hermeticMode({ WE_HERMETIC_MODE: 'report', CI: 'true' })).toBe('enforce');
    expect(hermeticMode({ WE_HERMETIC_MODE: 'report', GITHUB_ACTIONS: 'true' })).toBe('enforce');
  });
});

describe('fs classification', () => {
  const ctx = buildGuardContext({ home: HOME, repoRoot: `${HOME}/workspace/.lanes/web-everything/lane-2`, settings: SETTINGS, ambient: { CONVEYOR_STATE_ROOT: '/srv/state' } });
  it.each([
    [`${HOME}/.claude/daemon-self-sync-state/conveyor-state/queue.json`, 'conveyor-state'],
    [`${HOME}/workspace/.lanes/web-everything/lane-7/backlog/x.md`, 'lane-pool'],
    [`${HOME}/workspace/.lanes/web-everything/.free-lanes.json`, 'lane-pool'],
    [`${HOME}/workspace/webeverything/backlog/4382-x.md`, 'primary-backlog'],
    ['/srv/state/queue.json', 'env:CONVEYOR_STATE_ROOT'],
  ])('%s is live (%s)', (p, id) => {
    expect(classifyFsPath(p, ctx)).toMatchObject({ id });
  });
  it.each([
    `${HOME}/workspace/.lanes/web-everything/lane-2/backlog/4382-x.md`, // the checkout under test
    `${HOME}/workspace/.lanes/web-everything/frontierui/plugs/index.ts`, // its sibling repo
    `${HOME}/workspace/.lanes/web-everything/lane-7/node_modules/x/index.js`, // module resolution
    `${HOME}/.claude/daemon-self-sync-state-not/x`, // a prefix, not the dir
    '/tmp/we-vitest/x/daemon-state/queue.json',
  ])('%s is not live', (p) => {
    expect(classifyFsPath(p, ctx)).toBeNull();
  });
  it('the primary checkout under test is exempt from its own backlog guard', () => {
    const own = buildGuardContext({ home: HOME, repoRoot: `${HOME}/workspace/webeverything`, settings: SETTINGS });
    expect(classifyFsPath(`${HOME}/workspace/webeverything/backlog/4382-x.md`, own)).toBeNull();
  });
});

// One case table drives BOTH the JS rule and the generated sh shim, so they cannot drift.
const GIT_CASES = [
  [['ls-tree', '--name-only', 'origin/main', 'backlog/'], 'origin/main'],
  [['show', 'origin/main:backlog/4382-x.md'], 'origin/main:backlog/4382-x.md'],
  [['rev-list', 'HEAD..origin/main'], 'HEAD..origin/main'],
  [['fetch', '-q', 'origin', 'main'], 'fetch'],
  [['-C', '.', 'ls-remote', 'origin'], 'ls-remote'],
  [['rev-parse', '@{u}'], '@{u}'],
  [['log', 'refs/remotes/origin/main'], 'refs/remotes/origin/main'],
  [['-c', 'core.x=1', 'push', 'origin', 'HEAD'], 'push'],
  [['status', '--porcelain'], null],
  [['ls-files', '-z'], null],
  [['show', 'HEAD:backlog/x.md'], null],
  [['-c', 'origin/main=1', 'status'], null],
  [['commit', '-m', 'fix'], null],
  [['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'], null],
  [['ls-remote', '--heads', '/tmp/fixture/origin.git'], null],
  [['ls-remote', 'git@example.invalid:o/r.git'], null],
  [['ls-remote', 'https://github.com/o/r.git'], 'ls-remote'],
  [['fetch', '--quiet', '--end-of-options', 'origin', '+main:refs/remotes/origin/main'], '+main:refs/remotes/origin/main'],
];

describe('git remote-read classification', () => {
  it.each(GIT_CASES)('%j → %s', (args, hit) => {
    expect(classifyGitArgs(args)?.hit ?? null).toBe(hit);
  });
  it('resolves -C relative to cwd', () => {
    expect(gitTargetDir(['-C', 'sub', 'status'], '/r')).toBe('/r/sub');
    expect(gitTargetDir(['status'], '/r')).toBe('/r');
  });
  it('a --git-dir throwaway repo is the target, whatever the cwd', () => {
    expect(gitTargetDir(['--git-dir', '/tmp/a/.git', 'rev-parse', 'origin/main'], '/r')).toBe('/tmp/a/.git');
    expect(gitTargetDir(['--git-dir=/tmp/b', '-c', 'x=y', 'log', 'origin/main'], '/r')).toBe('/tmp/b');
    expect(gitTargetDir(['status'], '/r', { GIT_DIR: '/tmp/c' })).toBe('/tmp/c');
  });
  it('--work-tree never picks the repository: git still finds it from cwd / -C / --git-dir', () => {
    expect(gitTargetDir(['-C', 'sub', '--work-tree', 'w', 'status'], '/r')).toBe('/r/sub');
    expect(gitTargetDir(['--work-tree=/tmp/w', 'fetch', 'origin'], '/r')).toBe('/r');
    expect(gitTargetDir(['--work-tree', '/tmp/w', '--git-dir', '/tmp/g', 'status'], '/r')).toBe('/tmp/g');
  });
  it('a relative --git-dir / GIT_DIR resolves after every -C, in either order (git applies -C first)', () => {
    expect(gitTargetDir(['--git-dir=.git', '-C', '/real', 'status'], '/elsewhere')).toBe('/real/.git');
    expect(gitTargetDir(['-C', '/real', '--git-dir', '.git', 'status'], '/elsewhere')).toBe('/real/.git');
    expect(gitTargetDir(['-C', '/real', 'status'], '/elsewhere', { GIT_DIR: '.git' })).toBe('/real/.git');
  });
});

describe('fake home', () => {
  const settings = { fakeHome: { toolEnv: { npm_config_cache: '~/.npm', CARGO_HOME: '~/.cargo' } } };
  it('HOME moves to the fixture; present tool caches stay on the real home unless the caller set them', () => {
    const env = fakeHomeEnv({ realHome: '/home/op', fakeHome: '/tmp/f/home', settings, env: { CARGO_HOME: '/opt/cargo' }, exists: (p) => p === '/home/op/.npm' });
    expect(env).toEqual({ HOME: '/tmp/f/home', npm_config_cache: '/home/op/.npm' });
  });
  it('os.homedir() in this worker follows the per-file fake HOME, not the real home', async () => {
    const { homedir } = await import('node:os');
    expect(homedir()).toBe(process.env.HOME);
    expect(process.env.HOME).toMatch(/\/home$/);
  });
});

describe('module path', () => {
  it('survives the vite /@fs file-URL form a config module can be handed', () => {
    expect(urlToFsPath('file:///@fs/Users/x/repo/')).toBe('/Users/x/repo/');
    expect(urlToFsPath('file:///Users/x/repo/')).toBe('/Users/x/repo/');
  });
});

describe('fetch classification', () => {
  it('flags GitHub hosts only', () => {
    expect(classifyFetchUrl('https://api.github.com/repos/x')).toMatchObject({ host: 'api.github.com' });
    expect(classifyFetchUrl('https://raw.githubusercontent.com/x')).toBeTruthy();
    expect(classifyFetchUrl('http://127.0.0.1:4000/')).toBeNull();
    expect(classifyFetchUrl('not a url')).toBeNull();
  });
});

describe('shims (real sh processes)', () => {
  const box = () => realpathSync(mkdtempSync(join(tmpdir(), 'hermetic-shim-')));
  // A shim is written and exec'd moments later in a multi-threaded vitest worker. On Linux a sibling thread's
  // fork can briefly hold the just-written file open for writing, so exec fails ETXTBSY and the shim never runs
  // (main c12db238f: the multi-line test then read a violations.tsv nothing wrote). Retry that kernel race, and
  // fail loudly on any other spawn error instead of letting the assertions read a missing log.
  const spawnShim = (cmd, args, opts) => {
    let r;
    for (let attempt = 0; attempt < 20; attempt++) {
      r = spawnSync(cmd, args, opts);
      if (r.error?.code !== 'ETXTBSY') break;
      spawnSync('sleep', ['0.05']);
    }
    if (r.error) throw r.error;
    return r;
  };

  it('fake gh records the call against the running test and fails with the live-access message', () => {
    const dir = box();
    try {
      writeFileSync(join(dir, 'gh'), fakeGhScript()); chmodSync(join(dir, 'gh'), 0o755);
      const viol = join(dir, 'v');
      const r = spawnShim(join(dir, 'gh'), ['pr', 'list'], { encoding: 'utf8', env: { PATH: process.env.PATH, [VIOLATIONS_DIR_ENV]: viol, [TEST_ID_ENV]: 't1', [TEST_NAME_ENV]: 'a > b' } });
      expect(r.status).toBe(1);
      expect(r.stderr).toContain(LIVE_ACCESS_MESSAGE);
      expect(r.stderr).toContain('a > b');
      expect(parseViolationLog(readFileSync(join(viol, VIOLATIONS_FILE), 'utf8'))).toEqual([{ testId: 't1', kind: 'gh', target: 'gh pr list' }]);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('fake gh with the declared unauthenticated fixture fails like a logged-out gh and records nothing', () => {
    const dir = box();
    try {
      writeFileSync(join(dir, 'gh'), fakeGhScript()); chmodSync(join(dir, 'gh'), 0o755);
      const viol = join(dir, 'v');
      const r = spawnShim(join(dir, 'gh'), ['auth', 'status'], { encoding: 'utf8', env: { PATH: process.env.PATH, [VIOLATIONS_DIR_ENV]: viol, [GH_FIXTURE_ENV]: 'unauthenticated' } });
      expect(r.status).toBe(1);
      expect(r.stderr).toContain('gh auth login');
      expect(existsSync(join(viol, VIOLATIONS_FILE))).toBe(false);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('a multi-line gh argument is logged as ONE violation line', () => {
    const dir = box();
    try {
      writeFileSync(join(dir, 'gh'), fakeGhScript()); chmodSync(join(dir, 'gh'), 0o755);
      const viol = join(dir, 'v');
      const r = spawnShim(join(dir, 'gh'), ['api', 'graphql', '-f', 'query=query {\n  viewer\t{ login }\n}'], { encoding: 'utf8', env: { PATH: process.env.PATH, [VIOLATIONS_DIR_ENV]: viol, [TEST_ID_ENV]: 't2' } });
      expect(r.status).toBe(1);
      const rows = parseViolationLog(readFileSync(join(viol, VIOLATIONS_FILE), 'utf8'));
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ testId: 't2', kind: 'gh' });
      expect(rows[0].target).toContain('viewer');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('git shim: a --git-dir throwaway repo is not the real checkout, even when cwd is', () => {
    const dir = box();
    try {
      const realGit = join(dir, 'real-git');
      writeFileSync(realGit, '#!/bin/sh\necho PASSED-THROUGH\n'); chmodSync(realGit, 0o755);
      writeFileSync(join(dir, 'git'), gitShimScript({ realGit })); chmodSync(join(dir, 'git'), 0o755);
      const repo = join(dir, 'repo'); mkdirSync(repo);
      const other = join(dir, 'other'); mkdirSync(other);
      const env = { PATH: process.env.PATH, [REAL_REPOS_ENV]: repo, [VIOLATIONS_DIR_ENV]: join(dir, 'v') };
      const r = spawnShim(join(dir, 'git'), ['--git-dir', other, 'rev-parse', 'origin/main'], { cwd: repo, encoding: 'utf8', env });
      expect(r.stdout).toContain('PASSED-THROUGH');
      const r2 = spawnShim(join(dir, 'git'), [`--git-dir=${repo}`, 'rev-parse', 'origin/main'], { cwd: other, encoding: 'utf8', env });
      expect(r2.status).toBe(128);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  // `[label, build(repo, other) → {args, env}, cwd, refused?]` — ONE table drives the shim (real sh) AND the JS mirror
  // (gitTargetDir): the repository a command acts on is the real checkout exactly when the command is refused.
  const TARGET_CASES = [
    ['--work-tree <other> in the real checkout', (repo, other) => ({ args: ['--work-tree', other, 'rev-parse', 'origin/main'] }), 'repo', true],
    ['--work-tree=<other> in the real checkout', (repo, other) => ({ args: [`--work-tree=${other}`, 'fetch', 'origin'] }), 'repo', true],
    ['-C <repo> --work-tree <other> from elsewhere', (repo, other) => ({ args: ['-C', repo, '--work-tree', other, 'fetch', 'origin'] }), 'other', true],
    ['--work-tree=<repo> from elsewhere does not make the repo the target', (repo) => ({ args: [`--work-tree=${repo}`, 'rev-parse', 'origin/main'] }), 'other', false],
    ['relative --git-dir then -C <repo>', (repo) => ({ args: ['--git-dir=.git', '-C', repo, 'rev-parse', 'origin/main'] }), 'other', true],
    ['-C <repo> then relative --git-dir', (repo) => ({ args: ['-C', repo, '--git-dir', '.git', 'rev-parse', 'origin/main'] }), 'other', true],
    ['absolute GIT_DIR=<other> in the real checkout (a throwaway repo)', (repo, other) => ({ args: ['rev-parse', 'origin/main'], env: { GIT_DIR: join(other, '.git') } }), 'repo', false],
    ['absolute GIT_DIR=<repo> from elsewhere', (repo) => ({ args: ['rev-parse', 'origin/main'], env: { GIT_DIR: join(repo, '.git') } }), 'other', true],
    ['relative GIT_DIR with -C <other> from the real checkout (a throwaway repo)', (repo, other) => ({ args: ['-C', other, 'rev-parse', 'origin/main'], env: { GIT_DIR: '.git' } }), 'repo', false],
    ['relative GIT_DIR with -C <repo> from elsewhere', (repo) => ({ args: ['-C', repo, 'rev-parse', 'origin/main'], env: { GIT_DIR: '.git' } }), 'other', true],
    ['--git-dir=<a gitfile inside the repo> (cannot be cd-ed into: judged by its directory, not failed open)', (repo) => ({ args: ['--git-dir', join(repo, 'link', '.git'), 'rev-parse', 'origin/main'] }), 'other', true],
  ];
  const targetBox = () => {
    const dir = box();
    const repo = join(dir, 'repo'); mkdirSync(join(repo, '.git'), { recursive: true });
    mkdirSync(join(repo, 'link')); writeFileSync(join(repo, 'link', '.git'), `gitdir: ${join(repo, '.git')}\n`);
    const other = join(dir, 'other'); mkdirSync(join(other, '.git'), { recursive: true });
    return { dir, repo, other };
  };
  it.each(TARGET_CASES)('git shim target: %s', (_label, build, where, refused) => {
    const { dir, repo, other } = targetBox();
    try {
      const realGit = join(dir, 'real-git');
      writeFileSync(realGit, '#!/bin/sh\necho PASSED-THROUGH\n'); chmodSync(realGit, 0o755);
      writeFileSync(join(dir, 'git'), gitShimScript({ realGit })); chmodSync(join(dir, 'git'), 0o755);
      const { args, env: extra } = build(repo, other);
      const env = { PATH: process.env.PATH, [REAL_REPOS_ENV]: repo, [VIOLATIONS_DIR_ENV]: join(dir, 'v'), [TEST_ID_ENV]: 't5', ...extra };
      const r = spawnShim(join(dir, 'git'), args, { cwd: where === 'repo' ? repo : other, encoding: 'utf8', env });
      if (refused) expect(r.status).toBe(128);
      else expect(r.stdout).toContain('PASSED-THROUGH');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  it.each(TARGET_CASES)('gitTargetDir (the JS mirror) agrees with the shim: %s', (_label, build, where, refused) => {
    const repo = '/box/repo'; const other = '/box/other';
    const { args, env } = build(repo, other);
    const target = gitTargetDir(args, where === 'repo' ? repo : other, env);
    expect(target === repo || target.startsWith(`${repo}/`)).toBe(refused);
  });

  it.each([
    ['DEBT_ENV=1 (a hermeticDebt file)', { [DEBT_ENV]: '1' }],
    ['local report mode', { [HERMETIC_MODE_ENV]: 'report' }],
  ])('git shim: %s records the remote read in the real checkout but lets it through', (_label, extra) => {
    const dir = box();
    try {
      const realGit = join(dir, 'real-git');
      writeFileSync(realGit, '#!/bin/sh\necho PASSED-THROUGH\n'); chmodSync(realGit, 0o755);
      writeFileSync(join(dir, 'git'), gitShimScript({ realGit })); chmodSync(join(dir, 'git'), 0o755);
      const repo = join(dir, 'repo'); mkdirSync(repo);
      const viol = join(dir, 'v');
      const env = { PATH: process.env.PATH, [REAL_REPOS_ENV]: repo, [VIOLATIONS_DIR_ENV]: viol, [TEST_ID_ENV]: 't7', ...extra };
      const r = spawnShim(join(dir, 'git'), ['fetch', 'origin'], { cwd: repo, encoding: 'utf8', env });
      expect(r.status).toBe(0);
      expect(r.stdout).toContain('PASSED-THROUGH');
      expect(parseViolationLog(readFileSync(join(viol, VIOLATIONS_FILE), 'utf8'))[0]).toMatchObject({ testId: 't7', kind: 'git' });
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it.each(GIT_CASES)('git shim agrees with classifyGitArgs inside a real checkout: %j', (args, hit) => {
    const dir = box();
    try {
      const realGit = join(dir, 'real-git');
      writeFileSync(realGit, '#!/bin/sh\necho PASSED-THROUGH\n'); chmodSync(realGit, 0o755);
      writeFileSync(join(dir, 'git'), gitShimScript({ realGit })); chmodSync(join(dir, 'git'), 0o755);
      const repo = join(dir, 'repo'); mkdirSync(repo);
      const viol = join(dir, 'v');
      const env = { PATH: process.env.PATH, [REAL_REPOS_ENV]: `/nowhere:${repo}`, [VIOLATIONS_DIR_ENV]: viol, [TEST_ID_ENV]: 't9' };
      const r = spawnShim(join(dir, 'git'), args, { cwd: repo, encoding: 'utf8', env });
      if (hit) {
        expect(r.status).toBe(128);
        expect(r.stderr).toContain(LIVE_ACCESS_MESSAGE);
        expect(parseViolationLog(readFileSync(join(viol, VIOLATIONS_FILE), 'utf8'))[0]).toMatchObject({ testId: 't9', kind: 'git' });
      } else {
        expect(r.status).toBe(0);
        expect(r.stdout).toContain('PASSED-THROUGH');
      }
      // Outside every real checkout (a fixture repo in tmp) the same command always passes through.
      const elsewhere = spawnShim(join(dir, 'git'), args, { cwd: dir, encoding: 'utf8', env });
      expect(elsewhere.stdout).toContain('PASSED-THROUGH');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});

describe('in-process guard', () => {
  const stubFs = () => ({
    readFileSync: () => 'real-bytes', existsSync: () => true, writeFileSync: () => undefined, readFile: (p, cb) => cb(null, 'x'),
  });
  const ctx = buildGuardContext({ home: HOME, repoRoot: '/repo', settings: SETTINGS });

  it('enforce: a live read throws HermeticAccessError, existsSync answers false, both are recorded', async () => {
    const fs = stubFs(); const fsPromises = { readFile: async () => 'x' }; const host = { fetch: async () => 'net' };
    const seen = [];
    installHermeticGuards({ fs, fsPromises, syncBuiltinESMExports: () => {}, fetchHost: host, state: { ctx, enforce: true, enabled: true, onViolation: (v) => seen.push(v) } });
    expect(() => fs.readFileSync(`${HOME}/.claude/daemon-self-sync-state/q.json`)).toThrow(HermeticAccessError);
    expect(fs.existsSync(`${HOME}/workspace/.lanes/p/lane-9`)).toBe(false);
    await expect(fsPromises.readFile(`${HOME}/workspace/webeverything/backlog/a.md`)).rejects.toMatchObject({ code: 'EHERMETIC' });
    await expect(host.fetch('https://api.github.com/repos/a/b')).rejects.toThrow(LIVE_ACCESS_MESSAGE);
    expect(fs.readFileSync('/repo/backlog/a.md')).toBe('real-bytes');
    expect(await host.fetch('http://localhost/')).toBe('net');
    expect(seen.map((v) => v.kind)).toEqual(['fs.readFileSync', 'fs.existsSync', 'fs.readFile', 'fetch']);
  });

  it.each(['sync', 'callback', 'promise'])('symlink %s resolves relative targets from the link parent and guards both paths', async form => {
    const called = vi.fn(); const seen = [];
    const fs = { ...stubFs(), symlinkSync: called, symlink: called };
    const fsPromises = { symlink: called };
    installHermeticGuards({ fs, fsPromises, cwd: () => `${HOME}/workspace/.lanes/project/lane-1`,
      syncBuiltinESMExports: () => {}, fetchHost: null,
      state: { ctx, enforce: true, enabled: true, onViolation: v => seen.push(v) } });
    const invoke = (target, dest) => form === 'promise' ? fsPromises.symlink(target, dest)
      : form === 'callback' ? fs.symlink(target, dest, () => {}) : fs.symlinkSync(target, dest);
    await invoke('../skills-src', '/fixture/.claude/skills');
    expect(called).toHaveBeenCalledTimes(1);
    expect(seen).toEqual([]);
    const live = `${HOME}/.claude/daemon-self-sync-state`;
    for (const [target, dest] of [[live, '/fixture/link'], ['daemon-self-sync-state', `${HOME}/.claude/link`], ['../fixture', `${live}/link`]]) {
      if (form === 'promise') await expect(invoke(target, dest)).rejects.toMatchObject({ code: 'EHERMETIC' });
      else expect(() => invoke(target, dest)).toThrow(HermeticAccessError);
    }
    expect(called).toHaveBeenCalledTimes(1);
    expect(seen).toHaveLength(3);
  });

  it('report: records and lets the access through', () => {
    const fs = stubFs(); const seen = [];
    installHermeticGuards({ fs, fsPromises: {}, syncBuiltinESMExports: () => {}, fetchHost: null, state: { ctx, enforce: false, enabled: true, onViolation: (v) => seen.push(v) } });
    expect(fs.readFileSync(`${HOME}/.claude/daemon-self-sync-state/q.json`)).toBe('real-bytes');
    expect(seen).toHaveLength(1);
  });

  it('the real node:fs in this worker is guarded (named imports included)', () => {
    // vitest.setup.ts installed the guard. Proven by identity, not by touching a live path (that would be recorded
    // and fail this very test): the named-import binding IS the guard wrapper.
    expect(readFileSync.name).toBe('hermeticFs');
    expect(existsSync.name).toBe('existsSync');
    expect(String(existsSync)).toContain('check(');
  });
});

// The per-file lifecycle (setupHermeticTestFile): drives the REAL function with captured hook callbacks, a stub fs (so
// the worker's own guard is never re-pointed) and a throwaway checkout — see hermetic-tests-vitest.mjs#guardFs.
describe('setupHermeticTestFile lifecycle (beforeEach / afterEach / afterAll)', () => {
  const ENV_KEYS = [HERMETIC_MODE_ENV, DEBT_ENV, TEST_ID_ENV, TEST_NAME_ENV, REAL_REPOS_ENV, VIOLATIONS_DIR_ENV, 'CI', 'GITHUB_ACTIONS', ...LIVE_GITHUB_ENV_KEYS];
  let saved; let box; let seq = 0;
  beforeEach(() => {
    seq = 0;
    saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
    box = realpathSync(mkdtempSync(join(tmpdir(), 'hermetic-lifecycle-')));
  });
  afterEach(() => {
    for (const k of ENV_KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
    rmSync(box, { recursive: true, force: true });
  });

  /** A throwaway checkout + a live root beside it; returns the driven hooks and the stub fs. */
  function harness({ ambient = {}, testFile = 'a/some.test.mjs', debt = [], afterSettle } = {}) {
    const repo = join(box, `repo${seq += 1}`); const live = join(box, 'live'); const violationsDir = join(box, `viol${seq}`);
    mkdirSync(join(repo, 'scripts'), { recursive: true }); mkdirSync(live, { recursive: true });
    writeFileSync(join(repo, 'scripts', 'hermetic-tests.settings.json'), JSON.stringify({
      liveSuite: { schedule: { cron: '0 * * * *', intervalHours: 1 }, tests: [] },
      hermeticDebt: { files: debt.map((file) => ({ file, reason: 'declared debt for the lifecycle test' })) },
      guardedRoots: [{ id: 'live-root', path: live }],
      sourceWrites: { roots: ['scripts', 'skills-src'], ignoreSegments: [] },
      primaryCheckout: join(box, 'primary'),
    }));
    const hooks = { beforeEach: [], afterEach: [], afterAll: [] };
    const fs = { readFileSync: () => 'bytes', existsSync: () => true, writeFileSync: () => undefined };
    setupHermeticTestFile({
      beforeEach: (fn) => hooks.beforeEach.push(fn), afterEach: (fn) => hooks.afterEach.push(fn), afterAll: (fn) => hooks.afterAll.push(fn),
      expect: { getState: () => ({ testPath: join(repo, testFile), currentTestName: 'case one' }) },
      repoRoot: repo, ambient, violationsDir, afterSettle, guardFs: { fs, fsPromises: {}, fetchHost: null },
    });
    const run = (hook) => hooks[hook].forEach((fn) => fn());
    const logRow = (testId, kind, target) => {
      mkdirSync(violationsDir, { recursive: true });
      appendFileSync(join(violationsDir, VIOLATIONS_FILE), `${testId}\t${kind}\t${target}\n`);
    };
    return { fs, live, repo, run, logRow, violationsDir };
  }

  it('a swallowed source write still fails afterEach, and a late write fails the file', () => {
    const h = harness(); h.run('beforeEach');
    try { h.fs.writeFileSync(join(h.repo, 'scripts', 'bad'), 'bad'); } catch { /* swallowed */ }
    expect(() => h.run('afterEach')).toThrow(/source-write.*os.tmpdir/s);
    expect(() => h.fs.writeFileSync(join(h.repo, 'scripts', 'late'), 'bad')).toThrow(HermeticAccessError);
    expect(() => h.run('afterAll')).toThrow(/source-write/);
  });
  it('source writes in a hermeticDebt file record without failing', () => {
    const h = harness({ testFile: 'a/debt.test.mjs', debt: ['a/debt.test.mjs'] });
    const err = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    try {
      h.run('beforeEach'); h.fs.writeFileSync(join(h.repo, 'scripts', 'bad'), 'bad');
      expect(() => h.run('afterEach')).not.toThrow(); expect(err).toHaveBeenCalled();
    } finally { err.mockRestore(); }
  });
  it('a run with both a live read and a source write reports both', () => {
    const h = harness(); h.run('beforeEach');
    try { h.fs.readFileSync(join(h.live, 'q')); } catch { /* recorded */ }
    try { h.fs.writeFileSync(join(h.repo, 'scripts', 'bad'), 'bad'); } catch { /* recorded */ }
    expect(() => h.run('afterEach')).toThrow(/fs.readFileSync.*source-write.writeFileSync/s);
  });

  it('a clean test passes, and a failing one does not poison the next', () => {
    const h = harness();
    h.run('beforeEach');
    expect(() => h.run('afterEach')).not.toThrow();
    h.run('beforeEach');
    expect(() => h.fs.readFileSync(join(h.live, 'q.json'))).toThrow(HermeticAccessError);
    expect(() => h.run('afterEach')).toThrow(LIVE_ACCESS_MESSAGE);
    h.run('beforeEach');
    expect(() => h.run('afterEach')).not.toThrow();
    expect(() => h.run('afterAll')).not.toThrow();
  });

  it('a live read the code under test SWALLOWED still fails the test in afterEach', () => {
    const h = harness();
    h.run('beforeEach');
    let swallowed = 'not-run';
    try { h.fs.readFileSync(join(h.live, 'state.json')); } catch { swallowed = 'caught'; }
    expect(swallowed).toBe('caught');
    expect(() => h.run('afterEach')).toThrow(/fs\.readFileSync .*\(live-root\)/);
  });

  it('a child shim row for this test fails afterEach; an unattributed row is charged to the running test', () => {
    const h = harness();
    h.run('beforeEach');
    h.logRow(process.env[TEST_ID_ENV], 'gh', 'gh pr list');
    expect(() => h.run('afterEach')).toThrow(/gh gh pr list/);
    h.run('beforeEach');
    h.logRow('unattributed', 'git', 'git fetch origin (in /real)');
    expect(() => h.run('afterEach')).toThrow(/git git fetch origin/);
  });

  it('a row from a child that outlived its test fails the FILE in afterAll, not an unrelated test', () => {
    const h = harness();
    h.run('beforeEach');
    h.logRow('999-some-earlier-test', 'git', 'git fetch origin (in /real)');
    expect(() => h.run('afterEach')).not.toThrow();
    expect(() => h.run('afterAll')).toThrow(/outside any single test, or a child that outlived its test/);
    expect(existsSync(h.violationsDir)).toBe(false); // afterAll removes the shim log dir even when it fails the file
  });

  it('afterSettle runs AFTER the late rows are read, and still runs when settling fails the file', () => {
    // vitest.setup.ts removes the per-file tmp base (which holds the shim log) from here: if that ran first, a row
    // logged after the last afterEach would be deleted unread and the file would pass (hooks run in registration
    // order under vitest 1.x's default parallel sequence).
    const order = [];
    const h = harness({ afterSettle: () => { order.push(`cleanup:logDirExists=${existsSync(join(h.violationsDir, VIOLATIONS_FILE))}`); } });
    h.run('beforeEach'); h.run('afterEach');
    h.logRow('999-detached-child', 'gh', 'gh pr list');
    expect(() => h.run('afterAll')).toThrow(/outside any single test, or a child that outlived its test/);
    expect(order).toEqual(['cleanup:logDirExists=false']); // the log was read (and its dir dropped) before cleanup, which still ran after the throw
    const clean = harness({ afterSettle: () => order.push('clean-file') });
    clean.run('beforeEach'); clean.run('afterEach');
    expect(() => clean.run('afterAll')).not.toThrow();
    expect(order).toEqual(['cleanup:logDirExists=false', 'clean-file']);
  });

  it('an in-process access made after its test ended also fails in afterAll', () => {
    const h = harness();
    h.run('beforeEach'); h.run('afterEach');
    expect(() => h.fs.readFileSync(join(h.live, 'late.json'))).toThrow(HermeticAccessError);
    expect(() => h.run('afterAll')).toThrow(LIVE_ACCESS_MESSAGE);
  });

  it('debt mode (a file listed in hermeticDebt): recorded and printed, never failed, and the access is let through', () => {
    const h = harness({ testFile: 'a/debt.test.mjs', debt: ['a/debt.test.mjs'] });
    const err = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    try {
      h.run('beforeEach');
      expect(process.env[DEBT_ENV]).toBe('1');
      expect(h.fs.readFileSync(join(h.live, 'q.json'))).toBe('bytes');
      expect(() => h.run('afterEach')).not.toThrow();
      expect(err.mock.calls.map((c) => String(c[0])).join('')).toMatch(/\[hermetic-debt\].*1 live access/);
    } finally { err.mockRestore(); }
  });

  it('report mode (local only): appends JSON lines to the report file and does not fail', () => {
    delete process.env.CI; delete process.env.GITHUB_ACTIONS;
    const reportFile = join(box, 'out', 'report.jsonl');
    const h = harness({ ambient: { [HERMETIC_MODE_ENV]: 'report', [REPORT_FILE_ENV]: reportFile } });
    h.run('beforeEach');
    expect(h.fs.readFileSync(join(h.live, 'q.json'))).toBe('bytes');
    h.logRow(process.env[TEST_ID_ENV], 'gh', 'gh pr list');
    expect(() => h.run('afterEach')).not.toThrow();
    const rows = readFileSync(reportFile, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    expect(rows.map((r) => r.kind)).toEqual(['fs.readFileSync', 'gh']);
    expect(rows[0].test).toContain('case one');
  });

  it('CI always enforces, even if the launching env asked for report mode', () => {
    process.env.CI = 'true';
    const h = harness({ ambient: { [HERMETIC_MODE_ENV]: 'report' } });
    h.run('beforeEach');
    expect(() => h.fs.readFileSync(join(h.live, 'q.json'))).toThrow(HermeticAccessError);
    expect(() => h.run('afterEach')).toThrow(LIVE_ACCESS_MESSAGE);
  });

  // Through the REAL vitest hooks (vitest.setup.ts registered the same function on this file): `it.fails` passes only
  // when the test body OR its afterEach throws, and the bodies below swallow every error themselves, so these prove
  // the wiring end to end — a swallowed in-process read and a child `gh` call each fail the test that made them.
  // Skipped in a local `WE_HERMETIC_MODE=report` diagnostic run, where nothing is meant to throw.
  const enforcing = process.env[HERMETIC_MODE_ENV] !== 'report';
  it.skipIf(!enforcing).fails('real hooks: a swallowed in-process read of live state fails its own test (afterEach)', () => {
    try { readFileSync(join(realHomedir(), '.claude', 'jobs', 'x.json'), 'utf8'); } catch { /* swallowed on purpose */ }
  });
  it.skipIf(!enforcing).fails('real hooks: a child gh call fails its own test (afterEach), the shim being first on PATH', () => {
    spawnSync('gh', ['pr', 'list'], { encoding: 'utf8' });
  });
});

describe('declared settings', () => {
  const settings = loadHermeticSettings(ROOT);
  it('source writes protect scripts and skills-src', () => {
    expect(settings.sourceWrites.roots).toEqual(['scripts', 'skills-src']);
  });
  it('parse, and every live-suite test exists with a reason', () => {
    for (const f of liveSuiteFiles(settings)) expect(existsSync(join(ROOT, f)), f).toBe(true);
  });
  it('hermetic debt may only shrink: at most HERMETIC_DEBT_MAX files, each real, each with a reason, none live', () => {
    // Lower this number when you fix a debt file. Never raise it: a new live access is fixed, not listed.
    const HERMETIC_DEBT_MAX = 4;
    const debt = hermeticDebtFiles(settings);
    expect(debt.length).toBeLessThanOrEqual(HERMETIC_DEBT_MAX);
    for (const f of debt) {
      expect(existsSync(join(ROOT, f)), f).toBe(true);
      expect(liveSuiteFiles(settings), f).not.toContain(f);
    }
    expect(() => parseHermeticSettings({ ...settings, hermeticDebt: { files: [{ file: 'x.test.mjs' }] } })).toThrow(/hermeticDebt/);
  });
  it('a malformed allowlist fails closed', () => {
    expect(() => parseHermeticSettings({ liveSuite: { tests: [{ file: 'x' }] }, guardedRoots: [] })).toThrow(/reason/);
    expect(() => parseHermeticSettings({ guardedRoots: [] })).toThrow(/liveSuite/);
  });
  it('the scheduled workflow runs the live suite on the declared cron and never gates a PR', () => {
    const wf = readFileSync(join(ROOT, '.github/workflows/live-tests.yml'), 'utf8');
    expect(wf).toContain(`cron: '${settings.liveSuite.schedule.cron}'`);
    expect(wf).toContain('npm run test:live');
    expect(wf).not.toMatch(/^\s*pull_request/m);
    expect(wf).toContain(settings.liveSuite.issueLabel);
  });
  it('only the live config turns hermetic mode off; every blocking config excludes the live suite', () => {
    const live = readFileSync(join(ROOT, 'vitest.live.config.ts'), 'utf8');
    expect(live).toMatch(/WE_TEST_HERMETIC:\s*'0'/);
    for (const cfg of ['vitest.config.ts', 'vitest.integration.config.ts', 'vitest.soak.config.ts']) {
      const text = readFileSync(join(ROOT, cfg), 'utf8');
      expect(text, cfg).not.toMatch(/WE_TEST_HERMETIC:\s*'0'/);
      expect(text, cfg).toMatch(/WE_TEST_HERMETIC:\s*'1'/);
    }
    for (const cfg of ['vitest.config.ts', 'vitest.integration.config.ts']) {
      expect(readFileSync(join(ROOT, cfg), 'utf8'), cfg).toContain('liveSuiteFiles(');
    }
  });
});


describe('source tree writes', () => {
  let base; let repo; let source; let outside;
  beforeEach(() => {
    base = realpathSync(mkdtempSync(join(tmpdir(), 'source-write-')));
    repo = join(base, 'target', 'checkout');
    source = join(repo, 'scripts');
    outside = join(base, 'outside');
    mkdirSync(source, { recursive: true });
    mkdirSync(outside);
    writeFileSync(join(source, 'file'), 'original');
    writeFileSync(join(outside, 'file'), 'external');
  });
  afterEach(() => rmSync(base, { recursive: true, force: true }));
  function guard({ enforce = true, enabled = true, tempDir = base, settings = { ...SETTINGS,
    sourceWrites: { roots: ['scripts', 'skills-src'], ignoreSegments: ['node_modules', '__pycache__', 'target'] } }, fsOverrides = {} } = {}) {
    const fs = { ...fsNative, ...fsOverrides }; const fsPromises = { ...promisesNative }; const seen = [];
    const state = installHermeticGuards({ fs, fsPromises, fetchHost: null, syncBuiltinESMExports: () => {},
      cwd: () => repo, tempDir: () => tempDir,
      state: { ctx: buildGuardContext({ home: join(base, 'home'), repoRoot: repo, settings }),
        enforce, enabled, testName: () => 'fixture case', onViolation: v => seen.push(v) } });
    return { fs, fsPromises, seen, state };
  }
  function refused(g, fn) {
    expect(fn).toThrow(/source-write.*os.tmpdir/);
    expect(g.seen).toHaveLength(1);
    expect(g.seen[0].kind).toMatch(/^source-write\./);
    expect(readFileSync(join(source, 'file'), 'utf8')).toBe('original');
  }
  it('a write under a source root of the checkout is a violation', () => {
    const g = guard(); refused(g, () => g.fs.writeFileSync(join(source, 'file'), 'changed'));
  });
  it('an ordinary temp path beside the fixture checkout is not flagged', () => {
    const g = guard(); g.fs.writeFileSync(join(outside, 'new'), 'ok'); expect(g.seen).toEqual([]);
  });
  it('a temp directory inside a root is exempt', () => {
    const tempDir = join(source, 'temporary'); mkdirSync(tempDir);
    const g = guard({ tempDir }); g.fs.writeFileSync(join(tempDir, 'new'), 'ok'); expect(g.seen).toEqual([]);
  });
  const operations = {
    writeFile: (p) => [p, 'changed'], appendFile: (p) => [p, 'changed'], truncate: (p) => [p, 0],
    mkdir: (p) => [join(source, 'new')], mkdtemp: (p) => [join(source, 'new-')],
    copyFile: (p) => [join(outside, 'file'), p], cp: (p) => [join(outside, 'file'), p],
    rename: (p) => [p, join(outside, 'moved')], symlink: (p) => [join(outside, 'file'), join(source, 'new')],
    link: (p) => [join(outside, 'file'), join(source, 'new')], open: (p) => [p, 'w'],
  };
  for (const [fn, args] of Object.entries(operations)) {
    for (const form of ['sync', 'callback', 'promise']) {
      it(`source-write ${fn} ${form}`, async () => {
        const g = guard(); const before = fsNative.readdirSync(source);
        const argv = args(join(source, 'file'));
        if (form === 'promise') await expect(g.fsPromises[fn](...argv)).rejects.toMatchObject({ code: 'EHERMETIC' });
        else expect(() => g.fs[fn + (form === 'sync' ? 'Sync' : '')](...argv, ...(form === 'callback' ? [() => {}] : []))).toThrow(HermeticAccessError);
        expect(g.seen).toEqual([expect.objectContaining({ kind: `source-write.${fn}${form === 'sync' ? 'Sync' : ''}` })]);
        expect(fsNative.readdirSync(source)).toEqual(before);
        expect(readFileSync(join(source, 'file'), 'utf8')).toBe('original');
        expect(readFileSync(join(outside, 'file'), 'utf8')).toBe('external');
      });
    }
  }
  it.each(['w', 'a', 'r+', fsNative.constants.O_WRONLY, fsNative.constants.O_RDWR, fsNative.constants.O_CREAT])('writing open flag %s', flag => {
    const g = guard(); refused(g, () => g.fs.openSync(join(source, 'file'), flag));
  });
  it('reads and deletes under a root, and mkdir on an existing directory, are allowed', () => {
    const g = guard(); expect(g.fs.readFileSync(join(source, 'file'), 'utf8')).toBe('original');
    const fd = g.fs.openSync(join(source, 'file'), 'r'); fsNative.closeSync(fd);
    g.fs.mkdirSync(source, { recursive: true }); g.fs.unlinkSync(join(source, 'file')); expect(g.seen).toEqual([]);
  });
  it.each(['scripts-extra', 'other', 'scripts/node_modules', 'scripts/__pycache__', 'scripts/target'])('allows %s', rel => {
    const dest = join(repo, rel); mkdirSync(dest, { recursive: true });
    const g = guard(); g.fs.writeFileSync(join(dest, 'new'), 'ok'); expect(g.seen).toEqual([]);
  });
  it('a checkout under an ancestor named target stays protected', () => {
    const g = guard(); refused(g, () => g.fs.writeFileSync(join(source, 'file'), 'bad'));
  });
  it.each(['writeFileSync', 'appendFileSync', 'truncateSync', 'openSync', 'copyFileSync', 'cpSync'])('a link in temp pointing under a root: %s', fn => {
    const link = join(outside, 'alias'); fsNative.symlinkSync(join(source, 'file'), link);
    const g = guard(); const args = fn === 'copyFileSync' || fn === 'cpSync' ? [join(outside, 'file'), link] : [link, fn === 'openSync' ? 'w' : fn === 'truncateSync' ? 0 : 'bad'];
    refused(g, () => g.fs[fn](...args));
  });
  it('a dangling link into a root is protected', () => {
    const link = join(outside, 'alias'); fsNative.symlinkSync(join(source, 'missing'), link);
    const g = guard(); refused(g, () => g.fs.writeFileSync(link, 'bad')); expect(existsSync(join(source, 'missing'))).toBe(false);
  });
  it('a symlinked parent directory and a missing nested parent are protected', () => {
    fsNative.symlinkSync(source, join(outside, 'alias'));
    for (const path of [join(outside, 'alias', 'file'), join(source, 'missing', 'nested', 'file')]) {
      const g = guard(); refused(g, () => g.fs.writeFileSync(path, 'bad'));
    }
  });
  it('dot dot after a symlink follows the filesystem', () => {
    mkdirSync(join(source, 'dir')); fsNative.symlinkSync(join(source, 'dir'), join(outside, 'alias'));
    const g = guard(); refused(g, () => g.fs.writeFileSync(`${outside}/alias/../file`, 'bad'));
  });
  it('a link through an ignored directory ending in a protected path is flagged', () => {
    mkdirSync(join(source, 'target')); fsNative.symlinkSync(join(source, 'file'), join(source, 'target', 'alias'));
    const g = guard(); refused(g, () => g.fs.writeFileSync(join(source, 'target', 'alias'), 'bad'));
  });
  it('mkdtemp resolves a symlinked parent when the prefix ends in a separator', () => {
    const alias = join(outside, 'alias'); fsNative.symlinkSync(source, alias);
    const mkdtemp = vi.fn(); const g = guard({ fsOverrides: { mkdtempSync: mkdtemp } });
    refused(g, () => g.fs.mkdtempSync(`${alias}/`)); expect(mkdtemp).not.toHaveBeenCalled();
  });
  it('cp onto a symlink under a root is refused before any change', () => {
    fsNative.symlinkSync(join(outside, 'file'), join(source, 'alias'));
    const g = guard(); refused(g, () => g.fs.cpSync(join(outside, 'file'), join(source, 'alias')));
  });
  it('recursive cp into the checkout root is refused before any change', () => {
    const g = guard(); refused(g, () => g.fs.cpSync(outside, repo, { recursive: true })); expect(existsSync(join(repo, 'file'))).toBe(false);
  });
  it.each(['sync', 'callback', 'promise'])('recursive cp %s refuses destination descendant links into protected roots and preserves bytes', async form => {
    const input = join(outside, 'input'); const dest = join(outside, 'dest');
    mkdirSync(join(input, 'child'), { recursive: true }); mkdirSync(dest);
    writeFileSync(join(input, 'child', 'file'), 'overwrite');
    fsNative.symlinkSync(source, join(dest, 'child'));
    const g = guard(); const options = { recursive: true, dereference: true };
    if (form === 'promise') await expect(g.fsPromises.cp(input, dest, options)).rejects.toMatchObject({ code: 'EHERMETIC' });
    else refused(g, () => form === 'sync' ? g.fs.cpSync(input, dest, options) : g.fs.cp(input, dest, options, () => {}));
    expect(g.seen).toHaveLength(1);
    expect(g.seen[0].kind).toMatch(/^source-write\.cp/);
    expect(readFileSync(join(source, 'file'), 'utf8')).toBe('original');
  });
  it('recursive cp follows safe destination aliases to check deeper protected links', () => {
    const dest = join(outside, 'dest'); const aliasTarget = join(outside, 'alias-target');
    mkdirSync(dest); mkdirSync(aliasTarget);
    fsNative.symlinkSync(aliasTarget, join(dest, 'child'));
    fsNative.symlinkSync(source, join(aliasTarget, 'nested'));
    const cp = vi.fn(); const g = guard({ fsOverrides: { cpSync: cp } });
    refused(g, () => g.fs.cpSync(join(outside, 'file'), dest, { recursive: true, dereference: true }));
    expect(cp).not.toHaveBeenCalled();
  });
  it('recursive cp refuses unreadable destination descendants before invoking fs', () => {
    const dest = join(outside, 'dest'); mkdirSync(dest);
    const cp = vi.fn();
    const g = guard({ fsOverrides: { cpSync: cp, readdirSync: () => { throw Object.assign(new Error('denied'), { code: 'EACCES' }); } } });
    refused(g, () => g.fs.cpSync(outside, dest, { recursive: true }));
    expect(cp).not.toHaveBeenCalled();
  });
  it('recursive cp refuses live destination aliases before preflight readers traverse them', () => {
    const live = join(base, 'live'); mkdirSync(live);
    writeFileSync(join(live, 'state'), 'live bytes');
    for (const nested of [false, true]) {
      const dest = join(outside, nested ? 'nested-dest' : 'direct-dest');
      if (nested) mkdirSync(dest);
      fsNative.symlinkSync(live, nested ? join(dest, 'alias') : dest);
      const cp = vi.fn();
      const stat = vi.fn(p => fsNative.statSync(p));
      const readdir = vi.fn(p => fsNative.readdirSync(p));
      const g = guard({ settings: { ...SETTINGS,
        guardedRoots: [{ id: 'fixture-live', path: live }],
        sourceWrites: { roots: ['scripts', 'skills-src'], ignoreSegments: [] } },
      fsOverrides: { cpSync: cp, statSync: stat, readdirSync: readdir } });
      expect(() => g.fs.cpSync(outside, dest, { recursive: true })).toThrow(HermeticAccessError);
      expect(g.seen).toEqual([{ kind: 'fs.cpSync', target: `${live} (fixture-live)` }]);
      expect(stat.mock.calls.some(([p]) => p === live)).toBe(false);
      expect(readdir.mock.calls.some(([p]) => p === live)).toBe(false);
      expect(cp).not.toHaveBeenCalled();
      expect(readFileSync(join(live, 'state'), 'utf8')).toBe('live bytes');
    }
  });
  it('rename refuses either endpoint containing protected roots before invoking fs', () => {
    for (const ancestor of [repo, dirname(repo)]) {
      for (const args of [[ancestor, join(outside, 'moved')], [outside, ancestor]]) {
        const rename = vi.fn(); const g = guard({ fsOverrides: { renameSync: rename } });
        refused(g, () => g.fs.renameSync(...args));
        expect(g.seen[0]).toEqual({ kind: 'source-write.renameSync', target: ancestor });
        expect(rename).not.toHaveBeenCalled();
        expect(existsSync(source)).toBe(true);
      }
    }
  });
  it('recursive cp to an ordinary destination remains allowed', () => {
    const dest = join(outside, 'dest'); mkdirSync(dest);
    const g = guard(); g.fs.cpSync(source, dest, { recursive: true });
    expect(g.seen).toEqual([]);
    expect(readFileSync(join(dest, 'file'), 'utf8')).toBe('original');
  });
  it('cp into any ancestor including the filesystem root is refused before invoking fs', () => {
    for (const dest of [base, '/']) {
      const cp = vi.fn(); const g = guard({ fsOverrides: { cpSync: cp } });
      refused(g, () => g.fs.cpSync(outside, dest, { recursive: true })); expect(cp).not.toHaveBeenCalled();
    }
  });
  it('file writes follow a final link out of the root, while entry operations only resolve its parent', () => {
    const link = join(source, 'alias'); fsNative.symlinkSync(join(outside, 'file'), link);
    const g = guard(); g.fs.writeFileSync(link, 'allowed'); expect(g.seen).toEqual([]);
    expect(readFileSync(join(outside, 'file'), 'utf8')).toBe('allowed');
    refused(g, () => g.fs.renameSync(link, join(outside, 'moved')));
  });
  it('the checkout and temp directory are compared by physical path', () => {
    const alias = join(base, 'repo-alias'); fsNative.symlinkSync(repo, alias);
    const temp = join(source, 'temp'); mkdirSync(temp);
    const tempAlias = join(base, 'temp-alias'); fsNative.symlinkSync(temp, tempAlias);
    const g = guard({ tempDir: tempAlias });
    g.state.ctx.repo = alias;
    g.fs.writeFileSync(join(tempAlias, 'ok'), 'ok'); expect(g.seen).toEqual([]);
    refused(g, () => g.fs.writeFileSync(join(alias, 'scripts', 'file'), 'bad'));
  });
  it('copy source under a root with destination outside is not flagged', () => {
    const g = guard(); g.fs.copyFileSync(join(source, 'file'), join(outside, 'copy')); expect(g.seen).toEqual([]);
  });
  it('rename in both directions is refused', () => {
    const g = guard(); refused(g, () => g.fs.renameSync(join(outside, 'file'), join(source, 'file')));
  });
  it.each(['loop', 'hop limit', 'error'])('unresolved paths fail closed: %s', mode => {
    const path = join(outside, 'alias');
    if (mode === 'loop') fsNative.symlinkSync(path, path);
    if (mode === 'hop limit') {
      for (let i = 0; i < 34; i++) fsNative.symlinkSync(i === 33 ? join(outside, 'file') : `${path}${i + 1}`, `${path}${i}`);
      fsNative.symlinkSync(`${path}0`, path);
    }
    const g = guard({ fsOverrides: mode === 'error' ? { lstatSync: () => { throw Object.assign(new Error('denied'), { code: 'EACCES' }); } } : {} });
    refused(g, () => g.fs.writeFileSync(path, 'bad'));
  });
  it.each(['buffer', 'url', 'relative'])('checks %s paths with injected cwd', kind => {
    const p = join(source, 'file'); const write = vi.fn();
    const g = guard({ fsOverrides: kind === 'relative' ? { writeFileSync: write } : {} });
    refused(g, () => g.fs.writeFileSync(kind === 'buffer' ? Buffer.from(p) : kind === 'url' ? pathToFileURL(p) : 'scripts/file', 'bad'));
  });
  it('report mode records without throwing', () => {
    const g = guard({ enforce: false }); g.fs.writeFileSync(join(source, 'file'), 'report'); expect(g.seen).toHaveLength(1);
  });
  it('a disabled guard records nothing', () => {
    const g = guard({ enabled: false }); g.fs.writeFileSync(join(source, 'file'), 'off'); expect(g.seen).toEqual([]);
  });
  it('settings without sourceWrites leave the rule off', () => {
    const g = guard({ settings: SETTINGS }); g.fs.writeFileSync(join(source, 'file'), 'legacy'); expect(g.seen).toEqual([]);
  });
  it.each([null, [], 'bad', {}, { roots: [] }, { roots: ['scripts'] },
    ...[null, 'scripts', [null], [''], ['/scripts'], ['../scripts'], ['scripts/./x'], ['scripts/../x'], ['.'], ['..'], ['C:\\scripts'], [42], ['a\\..\\scripts']].map(roots => ({ roots, ignoreSegments: [] })),
    ...[null, 'target', [null], [''], ['.'], ['..'], ['a/b'], ['a\\b']].map(ignoreSegments => ({ roots: ['scripts'], ignoreSegments }))
  ].map(value => [value]))('malformed sourceWrites fails closed: %j', sourceWrites => {
    expect(() => parseHermeticSettings({ ...SETTINGS, sourceWrites })).toThrow(/sourceWrites/);
  });
});
