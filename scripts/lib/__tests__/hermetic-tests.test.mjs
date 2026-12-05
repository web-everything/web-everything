/** @file hermetic-tests.test.mjs — the hermetic-tests decision, shims, guard and declared settings (card xcu4cqf). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import nodeFs, { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, realpathSync } from 'node:fs';
import nodePromises from 'node:fs/promises';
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

describe('source-write guard (private fs and fixture checkout)', () => {
  let box; let repo; let temp; let file; let input; let fs; let promises; let seen; let state;
  beforeEach(() => {
    box = realpathSync(mkdtempSync(join(tmpdir(), 'source-write-')));
    repo = join(box, 'target', 'checkout'); temp = join(box, 'temp');
    mkdirSync(join(repo, 'scripts'), { recursive: true });
    mkdirSync(join(repo, 'skills-src')); mkdirSync(temp);
    file = join(repo, 'scripts', 'existing.txt'); input = join(temp, 'input.txt');
    writeFileSync(file, 'original'); writeFileSync(input, 'input');
    seen = [];
  });
  afterEach(() => rmSync(box, { recursive: true, force: true }));
  function guard({ settings = {}, enforce = true, enabled = true, osTemp = temp, privateFs = {}, privatePromises = {} } = {}) {
    fs = { ...nodeFs, ...privateFs }; promises = { ...nodePromises, ...privatePromises };
    state = installHermeticGuards({
      fs, fsPromises: promises, fetchHost: null, syncBuiltinESMExports: () => {},
      cwd: () => repo, tmpdir: () => osTemp,
      state: { ctx: buildGuardContext({ home: box, repoRoot: repo, settings: {
        ...SETTINGS, guardedRoots: [{ id: 'live-fixture', path: join(box, 'live') }],
        sourceWrites: { roots: ['scripts', 'skills-src'], ignoreSegments: ['node_modules', '__pycache__', 'target'] },
        ...settings,
      } }), enforce, enabled, onViolation: v => seen.push(v), testName: () => 'fixture case' },
    });
  }
  function snapshot(dir = box) {
    return nodeFs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name)).map(e => {
      const p = join(dir, e.name);
      return [e.name, e.isSymbolicLink() ? nodeFs.readlinkSync(p) : e.isDirectory() ? snapshot(p) : readFileSync(p, 'utf8')];
    });
  }
  function refused(call, kind = 'source-write.', message = /os\.tmpdir\(\)/) {
    const before = snapshot();
    expect(call).toThrow(message);
    expect(seen).toHaveLength(1);
    expect(seen[0].kind).toContain(kind);
    expect(snapshot()).toEqual(before);
  }
  it('a write under a source root of the checkout is a violation', () => {
    guard(); refused(() => fs.writeFileSync(file, 'changed'));
    expect(seen[0].target).toContain(file);
  });
  it('an ordinary temp path beside the fixture checkout is not flagged', () => {
    guard(); fs.writeFileSync(join(temp, 'ok.txt'), 'ok'); expect(seen).toEqual([]);
  });
  it.each(['sync', 'callback', 'promise'])('relative symlink target uses the link parent (%s)', async form => {
    const directory = join(temp, 'links'); mkdirSync(directory);
    const link = join(directory, 'alias');
    guard({ settings: { guardedRoots: [{ id: 'live-parent', path: join(box, 'target') }] } });
    if (form === 'sync') fs.symlinkSync('../input.txt', link);
    else if (form === 'callback') await new Promise((resolve, reject) => fs.symlink('../input.txt', link, error => error ? reject(error) : resolve()));
    else await promises.symlink('../input.txt', link);
    expect(nodeFs.readlinkSync(link)).toBe('../input.txt');
    expect(readFileSync(link, 'utf8')).toBe('input');
    expect(seen).toEqual([]);
  });
  it.each(['sync', 'callback', 'promise'])('relative symlink target into live state is refused (%s)', async form => {
    const link = join(temp, 'alias'); guard();
    if (form === 'promise') await expect(promises.symlink('../live/secret', link)).rejects.toThrow(/live-fixture/);
    else refused(() => form === 'sync' ? fs.symlinkSync('../live/secret', link)
      : fs.symlink('../live/secret', link, () => {}), 'fs.symlink', /live-fixture/);
    expect(seen).toHaveLength(1);
    expect(seen[0].target).toContain(join(box, 'live', 'secret'));
    expect(nodeFs.existsSync(link)).toBe(false);
  });
  it('a temp directory inside a root is exempt', () => {
    temp = join(repo, 'scripts', 'temp'); mkdirSync(temp); guard();
    fs.writeFileSync(join(temp, 'ok'), 'ok'); fs.mkdirSync(join(temp, 'new'));
    expect(seen).toEqual([]);
  });
  const functions = ['writeFile', 'appendFile', 'truncate', 'mkdtemp', 'mkdir', 'copyFile', 'cp', 'rename', 'symlink', 'link', 'open'];
  it.each(functions.flatMap(fn => ['sync', 'callback', 'promise'].map(form => ({ fn, form }))))(
    'source-write $fn $form', async ({ fn, form }) => {
      guard();
      const dest = join(repo, 'scripts', 'new');
      const args = {
        writeFile: [file, 'changed'], appendFile: [file, 'changed'], truncate: [file, 0],
        mkdtemp: [dest], mkdir: [dest, { recursive: true }], copyFile: [input, file], cp: [input, file],
        rename: [input, file], symlink: [input, dest], link: [input, dest], open: [file, 'w'],
      }[fn];
      const before = snapshot();
      const invoke = async () => {
        let result;
        if (form === 'sync') result = fs[fn + 'Sync'](...args);
        else if (form === 'promise') result = await promises[fn](...args);
        else result = await new Promise((resolve, reject) => fs[fn](...args, (error, value) => error ? reject(error) : resolve(value)));
        if (fn === 'open') {
          if (form === 'promise') await result.close(); else nodeFs.closeSync(result);
        }
      };
      await expect(invoke()).rejects.toMatchObject({ code: 'EHERMETIC' });
      expect(seen).toEqual([{ kind: 'source-write.' + fn + (form === 'sync' ? 'Sync' : ''), target: expect.any(String) }]);
      expect(snapshot()).toEqual(before);
    });
  it.each(['w', 'a', 'r+', nodeFs.constants.O_WRONLY, nodeFs.constants.O_RDWR | nodeFs.constants.O_CREAT])(
    'writing open flag %s is refused', flags => {
      guard(); refused(() => fs.openSync(file, flags));
    });
  it('reads, deletes and recursive mkdir of an existing directory are allowed', () => {
    guard();
    expect(fs.readFileSync(file, 'utf8')).toBe('original');
    const fd = fs.openSync(file, 'r'); nodeFs.closeSync(fd);
    fs.mkdirSync(join(repo, 'scripts'), { recursive: true });
    fs.unlinkSync(file); expect(seen).toEqual([]);
  });
  it.each(['scripts/node_modules', 'scripts/__pycache__', 'scripts/target', 'skills-src/target', 'src', 'scripts-extra'])(
    'writes in %s are allowed', dir => {
      mkdirSync(join(repo, dir), { recursive: true }); guard();
      fs.writeFileSync(join(repo, dir, 'ok'), 'ok'); expect(seen).toEqual([]);
    });
  it('a checkout under an ancestor named target stays protected', () => {
    guard(); refused(() => fs.writeFileSync(file, 'changed'));
  });
  it('copy source under a root with destination outside is not flagged', () => {
    guard(); fs.copyFileSync(file, join(temp, 'copy')); fs.cpSync(file, join(temp, 'cp'));
    expect(seen).toEqual([]);
  });
  it.each(['into', 'out of'])('rename %s a root is refused', direction => {
    guard(); refused(() => fs.renameSync(...(direction === 'into' ? [input, file] : [file, input])));
  });
  it.each(['writeFile', 'appendFile', 'truncate', 'open', 'copyFile', 'cp'])(
    'a link in temp pointing at a file under a root: %s', fn => {
      const link = join(temp, 'alias'); nodeFs.symlinkSync(file, link); guard();
      const args = fn === 'copyFile' || fn === 'cp' ? [input, link] : [link, fn === 'open' ? 'w' : fn === 'truncate' ? 0 : 'x'];
      refused(() => fs[fn + 'Sync'](...args));
    });
  it('a dangling link into a root is refused', () => {
    const link = join(temp, 'alias'); nodeFs.symlinkSync(join(repo, 'scripts', 'missing'), link);
    guard(); refused(() => fs.writeFileSync(link, 'x'));
  });
  it('a symlinked parent directory is resolved', () => {
    nodeFs.symlinkSync(join(repo, 'scripts'), join(temp, 'alias'));
    guard(); refused(() => fs.mkdirSync(join(temp, 'alias', 'new')));
  });
  it('a missing nested parent stays protected', () => {
    guard(); refused(() => fs.mkdirSync(join(repo, 'scripts', 'missing', 'nested'), { recursive: true }));
  });
  it('cp onto a symlink under a root is refused before any change', () => {
    const alias = join(repo, 'scripts', 'alias'); nodeFs.symlinkSync(input, alias);
    guard(); refused(() => fs.cpSync(input, alias, { force: true }));
  });
  it('recursive cp into the checkout root is refused before any change', () => {
    guard(); refused(() => fs.cpSync(temp, repo, { recursive: true }));
  });
  function recursiveCopyFixture() {
    const source = join(temp, 'source'); const destination = join(temp, 'destination');
    mkdirSync(join(source, 'subdir'), { recursive: true }); mkdirSync(destination);
    writeFileSync(join(source, 'subdir', 'existing.txt'), 'overwrite');
    writeFileSync(join(source, 'subdir', 'new.txt'), 'create');
    return { source, destination, options: { recursive: true, dereference: true } };
  }
  it('recursive cp refuses a nested destination symlink into a protected root', () => {
    const { source, destination, options } = recursiveCopyFixture();
    nodeFs.symlinkSync(join(repo, 'scripts'), join(destination, 'subdir'));
    guard();
    const before = snapshot();
    expect(() => fs.cpSync(source, destination, options)).toThrow(expect.objectContaining({ code: 'EHERMETIC' }));
    expect(seen).toEqual([{ kind: 'source-write.cpSync', target: expect.stringContaining(join(repo, 'scripts')) }]);
    expect(snapshot()).toEqual(before);
    expect(readFileSync(file, 'utf8')).toBe('original');
    expect(existsSync(join(repo, 'scripts', 'new.txt'))).toBe(false);
  });
  it.each(['callback', 'promise'])('recursive cp refuses a nested protected destination: %s', async form => {
    const { source, destination, options } = recursiveCopyFixture();
    nodeFs.symlinkSync(join(repo, 'scripts'), join(destination, 'subdir'));
    guard(); const before = snapshot();
    const copy = () => form === 'promise' ? promises.cp(source, destination, options)
      : new Promise((resolve, reject) => fs.cp(source, destination, options, error => error ? reject(error) : resolve()));
    await expect(copy()).rejects.toMatchObject({ code: 'EHERMETIC' });
    expect(seen).toEqual([{ kind: 'source-write.cp', target: expect.stringContaining(join(repo, 'scripts')) }]);
    expect(snapshot()).toEqual(before);
  });
  it('recursive cp with an ordinary destination is allowed', () => {
    const { source, destination, options } = recursiveCopyFixture();
    mkdirSync(join(destination, 'subdir'));
    guard(); fs.cpSync(source, destination, options);
    expect(readFileSync(join(destination, 'subdir', 'new.txt'), 'utf8')).toBe('create');
    expect(seen).toEqual([]);
  });
  it('recursive cp refuses unreadable destination evidence before copying', () => {
    const { source, destination, options } = recursiveCopyFixture();
    const copy = vi.fn();
    guard({ privateFs: { cpSync: copy, readdirSync: p => {
      if (p === destination) throw Object.assign(Error('fixture unreadable'), { code: 'EACCES' });
      return nodeFs.readdirSync(p);
    } } });
    refused(() => fs.cpSync(source, destination, options), 'source-write.cpSync', /source path unresolved.*EACCES.*os\.tmpdir\(\)/);
    expect(copy).not.toHaveBeenCalled();
  });
  it('recursive cp refuses oversized destination evidence before copying', () => {
    const { source, destination, options } = recursiveCopyFixture();
    const copy = vi.fn();
    guard({ privateFs: { cpSync: copy, readdirSync: p => p === destination
      ? Array.from({ length: 1025 }, (_, i) => 'entry-' + i) : nodeFs.readdirSync(p) } });
    refused(() => fs.cpSync(source, destination, options), 'source-write.cpSync', /destination.*1024.*os\.tmpdir\(\)/);
    expect(copy).not.toHaveBeenCalled();
  });
  it.each(['sync', 'callback', 'promise'].flatMap(form => [
    { evidence: 'non-array listing', listing: null, reason: 'listing malformed' },
    { evidence: 'empty entry name', listing: [''], reason: 'entry malformed' },
    { evidence: 'dot entry name', listing: ['.'], reason: 'entry malformed' },
    { evidence: 'parent entry name', listing: ['..'], reason: 'entry malformed' },
    { evidence: 'entry name with a path separator', listing: [join('nested', 'name')], reason: 'entry malformed' },
    { evidence: 'entry name with a NUL', listing: ['bad\0name'], reason: 'entry malformed' },
    { evidence: 'non-string entry name', listing: [42], reason: 'entry malformed' },
  ].map(test => ({ ...test, form }))))('cp $form refuses $evidence before copying', async ({ form, listing, reason }) => {
    const { source, destination, options } = recursiveCopyFixture();
    const copy = vi.fn();
    guard({ privateFs: { cpSync: copy, cp: copy,
      readdirSync: p => p === destination ? listing : nodeFs.readdirSync(p),
    }, privatePromises: { cp: copy } });
    const before = snapshot();
    const error = { code: 'EHERMETIC', message: expect.stringContaining(reason) };
    if (form === 'promise') await expect(promises.cp(source, destination, options)).rejects.toMatchObject(error);
    else expect(() => form === 'sync' ? fs.cpSync(source, destination, options)
      : fs.cp(source, destination, options, () => {})).toThrow(expect.objectContaining(error));
    expect(copy).not.toHaveBeenCalled();
    expect(seen).toEqual([{ kind: 'source-write.cp' + (form === 'sync' ? 'Sync' : ''),
      target: expect.stringContaining(reason) }]);
    expect(snapshot()).toEqual(before);
  });
  it('recursive cp refuses a destination directory cycle before copying', () => {
    const { source, destination, options } = recursiveCopyFixture();
    nodeFs.symlinkSync(destination, join(destination, 'cycle'));
    const copy = vi.fn(); guard({ privateFs: { cpSync: copy } });
    refused(() => fs.cpSync(source, destination, options), 'source-write.cpSync', /destination.*cycle.*os\.tmpdir\(\)/);
    expect(copy).not.toHaveBeenCalled();
  });
  it('recursive cp never reads a nested live-state destination', () => {
    const { source, destination, options } = recursiveCopyFixture();
    const live = join(box, 'live'); mkdirSync(live);
    nodeFs.symlinkSync(live, join(destination, 'subdir'));
    const reads = []; const copy = vi.fn();
    const readers = Object.fromEntries(['lstatSync', 'readlinkSync', 'statSync', 'readdirSync'].map(fn => [fn, p => {
      reads.push(p); return nodeFs[fn](p);
    }]));
    guard({ privateFs: { ...readers, cpSync: copy } });
    refused(() => fs.cpSync(source, destination, options), 'fs.', /live-fixture/);
    expect(copy).not.toHaveBeenCalled();
    expect(reads.some(p => p === live || p.startsWith(live + '/'))).toBe(false);
  });
  it('a link through an ignored directory ending in a protected path is flagged', () => {
    mkdirSync(join(repo, 'scripts', 'target'));
    const alias = join(repo, 'scripts', 'target', 'alias'); nodeFs.symlinkSync(file, alias);
    guard(); refused(() => fs.writeFileSync(alias, 'x'));
  });
  it('dot-dot after a symlink follows the filesystem', () => {
    mkdirSync(join(repo, 'scripts', 'nested'));
    nodeFs.symlinkSync(join(repo, 'scripts', 'nested'), join(temp, 'alias'));
    guard(); refused(() => fs.writeFileSync(join(temp, 'alias') + '/../existing.txt', 'x'));
  });
  it.each(['loop', 'hop limit', 'metadata error'])('unresolved source path: %s terminates and refuses', scenario => {
    const alias = join(temp, 'alias');
    if (scenario === 'loop') nodeFs.symlinkSync(alias, alias);
    if (scenario === 'hop limit') {
      for (let i = 0; i < 33; i++) nodeFs.symlinkSync(i === 32 ? input : join(temp, 'hop' + (i + 1)), join(temp, 'hop' + i));
    }
    guard({ privateFs: scenario === 'metadata error' ? {
      lstatSync: p => { if (p === alias) throw Object.assign(Error('unreadable'), { code: 'EACCES' }); return nodeFs.lstatSync(p); },
    } : {} });
    refused(() => fs.writeFileSync(scenario === 'hop limit' ? join(temp, 'hop0') : alias, 'x'), 'source-write.', /source path unresolved.*os\.tmpdir\(\)/);
  });
  it('missing component then dot-dot still resolves a later alias (audit :433)', () => {
    nodeFs.symlinkSync(join(repo, 'scripts'), join(repo, 'alias')); guard();
    refused(() => fs.mkdirSync(repo + '/missing/../alias/new', { recursive: true }));
  });
  it('mkdtemp treats dot-dot as a name prefix (audit :426)', () => {
    guard(); refused(() => fs.mkdtempSync(join(repo, 'scripts') + '/..'));
  });
  it('mkdtemp outside roots is allowed', () => {
    guard(); const p = fs.mkdtempSync(join(temp, 'x-'));
    expect(nodeFs.statSync(p).isDirectory()).toBe(true); expect(seen).toEqual([]);
  });
  it('lossy Buffer paths are unresolved (audit :416)', () => {
    guard(); refused(() => fs.writeFileSync(Buffer.concat([Buffer.from(temp + '/'), Buffer.from([0xff])]), 'x'),
      'source-write.', /source path unresolved.*os\.tmpdir\(\)/);
  });
  it.each(['Buffer', 'file URL', 'relative'])('%s paths are checked', form => {
    // The underlying private writer also uses the fixture cwd, including on the red run.
    guard({ privateFs: form === 'relative' ? { writeFileSync: (p, data) => writeFileSync(join(repo, p), data) } : {} });
    const p = form === 'Buffer' ? Buffer.from(file) : form === 'file URL' ? pathToFileURL(file) : 'scripts/existing.txt';
    refused(() => fs.writeFileSync(p, 'x'));
  });
  it('metadata never reads a live-state symlink target (audit :430)', () => {
    const live = join(box, 'live'); mkdirSync(live);
    nodeFs.symlinkSync(join(live, 'secret'), join(temp, 'alias'));
    const reads = [];
    const readers = Object.fromEntries(['lstatSync', 'readlinkSync', 'statSync', 'readdirSync'].map(fn => [fn, p => {
      reads.push(p); return nodeFs[fn](p);
    }]));
    guard({ privateFs: readers });
    refused(() => fs.writeFileSync(join(temp, 'alias'), 'x'), 'fs.', /live-fixture/);
    expect(reads.some(p => p === live || p.startsWith(live + '/'))).toBe(false);
  });
  it.each(['rename', 'cp'])('lexical symlink root remains protected for %s (audit :466)', fn => {
    rmSync(join(repo, 'scripts'), { recursive: true });
    const sibling = join(box, 'sibling'); mkdirSync(sibling);
    nodeFs.symlinkSync(sibling, join(repo, 'scripts')); guard();
    refused(() => fn === 'rename' ? fs.renameSync(join(repo, 'scripts'), join(temp, 'moved'))
      : fs.cpSync(input, join(repo, 'scripts'), { recursive: true }));
  });
  it('report mode records and does not throw', () => {
    guard({ enforce: false }); fs.writeFileSync(file, 'reported');
    expect(seen).toHaveLength(1); expect(readFileSync(file, 'utf8')).toBe('reported');
  });
  it('a disabled guard records nothing', () => {
    guard({ enabled: false }); fs.writeFileSync(file, 'disabled'); expect(seen).toEqual([]);
  });
  it('a settings object without sourceWrites leaves the rule off', () => {
    guard({ settings: { sourceWrites: undefined } }); fs.writeFileSync(file, 'legacy'); expect(seen).toEqual([]);
  });
});

describe('sourceWrites settings validation', () => {
  const valid = { roots: ['scripts', 'skills-src'], ignoreSegments: ['target'] };
  it.each([
    null, [], 'scripts', 1, {}, { roots: [] }, { roots: ['scripts'] },
    { ...valid, roots: null }, { ...valid, roots: 'scripts' },
    ...['', '.', '..', '/scripts', '../scripts', 'scripts/../x', 'scripts/./x', 'scripts\\x', 3].map(root => ({ ...valid, roots: [root] })),
    { ...valid, ignoreSegments: null }, { ...valid, ignoreSegments: 'target' },
    ...['', '.', '..', '/target', 'a/b', 'a\\b', 3].map(segment => ({ ...valid, ignoreSegments: [segment] })),
  ])('malformed sourceWrites refuses at load: %j', sourceWrites => {
    expect(() => parseHermeticSettings({ ...SETTINGS, sourceWrites })).toThrow(/sourceWrites/);
  });
  it('older settings without the block remain supported', () => {
    expect(parseHermeticSettings(SETTINGS)).toBe(SETTINGS);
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
      primaryCheckout: join(box, 'primary'),
      sourceWrites: { roots: ['scripts', 'skills-src'], ignoreSegments: ['node_modules', '__pycache__', 'target'] },
    }));
    const hooks = { beforeEach: [], afterEach: [], afterAll: [] };
    const fs = { ...nodeFs, readFileSync: () => 'bytes', existsSync: () => true, writeFileSync: () => undefined };
    setupHermeticTestFile({
      beforeEach: (fn) => hooks.beforeEach.push(fn), afterEach: (fn) => hooks.afterEach.push(fn), afterAll: (fn) => hooks.afterAll.push(fn),
      expect: { getState: () => ({ testPath: join(repo, testFile), currentTestName: 'case one' }) },
      repoRoot: repo, home: box, cwd: () => repo, tmpdir: () => join(box, 'os-temp'),
      ambient, violationsDir, afterSettle, guardFs: { fs, fsPromises: {}, fetchHost: null },
    });
    const run = (hook) => hooks[hook].forEach((fn) => fn());
    const logRow = (testId, kind, target) => {
      mkdirSync(violationsDir, { recursive: true });
      appendFileSync(join(violationsDir, VIOLATIONS_FILE), `${testId}\t${kind}\t${target}\n`);
    };
    return { fs, live, repo, run, logRow, violationsDir };
  }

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

  it('a swallowed source-write violation still fails through setupHermeticTestFile', () => {
    const h = harness(); h.run('beforeEach');
    try { h.fs.writeFileSync(join(h.repo, 'scripts', 'fixture'), 'x'); } catch { /* intentional swallow */ }
    expect(() => h.run('afterEach')).toThrow(/source-write\.writeFileSync.*[\s\S]*os\.tmpdir\(\)/);
  });
  it('a late source-write violation fails the file', () => {
    const h = harness(); h.run('beforeEach'); h.run('afterEach');
    expect(() => h.fs.writeFileSync(join(h.repo, 'scripts', 'late'), 'x')).toThrow(HermeticAccessError);
    expect(() => h.run('afterAll')).toThrow(/source-write/);
  });
  it('source-write debt records and does not fail', () => {
    const h = harness({ testFile: 'a/debt.test.mjs', debt: ['a/debt.test.mjs'] });
    const err = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    try {
      h.run('beforeEach'); h.fs.writeFileSync(join(h.repo, 'scripts', 'fixture'), 'x');
      expect(() => h.run('afterEach')).not.toThrow();
      expect(err.mock.calls.map(c => String(c[0])).join('')).toMatch(/\[hermetic-debt\].*source-write/);
    } finally { err.mockRestore(); }
  });
  it('a run with both a live read and a source write reports both', () => {
    const h = harness(); h.run('beforeEach');
    try { h.fs.readFileSync(join(h.live, 'state')); } catch { /* intentional */ }
    try { h.fs.writeFileSync(join(h.repo, 'scripts', 'fixture'), 'x'); } catch { /* intentional */ }
    expect(() => h.run('afterEach')).toThrow(/fs\.readFileSync[\s\S]*source-write\.writeFileSync[\s\S]*os\.tmpdir\(\)/);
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
  it('parse, and every live-suite test exists with a reason', () => {
    expect(settings.sourceWrites.roots).toEqual(['scripts', 'skills-src']);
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
