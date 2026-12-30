import { beforeAll, afterAll, beforeEach, afterEach, describe, it, expect } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

// Runtime sources are copied as fixture inputs, never scanned for assertions. All execution, refs,
// process evidence, remote IO, clocks, home directories and pool state belong to this scratch tree.
const SOURCE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const NOW = 1796486400000;
let root, code, reference, origin, bin, preload, baseSha, head, sharedEnv;
let scratch, pool, lane, env, trace;
const git = (args, cwd = reference, input) => execFileSync('/usr/bin/git', [
  '-c', 'gc.auto=0', '-c', 'maintenance.auto=false', '-c', 'commit.gpgsign=false',
  '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', ...args,
], { cwd, input, env: sharedEnv, encoding: 'utf8', timeout: 15_000, maxBuffer: 2 * 1024 * 1024 }).trim();

function copyRuntime(target) {
  cpSync(join(SOURCE_ROOT, 'scripts'), join(target, 'scripts'), {
    recursive: true, filter: path => !path.split('/').includes('__tests__'),
  });
  cpSync(join(SOURCE_ROOT, 'skills-src'), join(target, 'skills-src'), {
    recursive: true, filter: path => !path.split('/').includes('__tests__'),
  });
  cpSync(join(SOURCE_ROOT, 'schemas'), join(target, 'schemas'), { recursive: true });
  writeFileSync(join(target, 'package.json'), '{"type":"module"}\n');
  symlinkSync(join(SOURCE_ROOT, 'node_modules'), join(target, 'node_modules'));
}

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'stale-tool-fixture-'));
  bin = join(root, 'bin');
  for (const dir of [bin, join(root, 'home'), join(root, 'tmp')]) mkdirSync(dir);
  preload = join(root, 'clock.cjs');
  writeFileSync(preload, `const RealDate = Date;
global.Date = class extends RealDate { constructor(...args) { super(...(args.length ? args : [${NOW}])); } static now() { return ${NOW}; } };
const os = require('node:os'); os.hostname = () => 'fixture-host'; os.homedir = () => process.env.HOME;
os.userInfo = () => ({ homedir: process.env.HOME, username: 'fixture' });
require('node:module').syncBuiltinESMExports();\n`);
  symlinkSync(process.execPath, join(bin, 'node'));
  symlinkSync('/bin/ls', join(bin, 'ls'));
  for (const name of ['gh', 'pgrep', 'ps', 'launchctl']) {
    writeFileSync(join(bin, name), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  }
  // No inherited host preferences, user Git config, credentials, daemon exemptions or Vitest skip.
  sharedEnv = { PATH: bin, HOME: join(root, 'home'), TMPDIR: join(root, 'tmp'),
    GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_ALLOW_PROTOCOL: 'file',
    GIT_AUTHOR_DATE: '2026-12-05T00:00:00Z', GIT_COMMITTER_DATE: '2026-12-05T00:00:00Z',
    GIT_CONFIG_COUNT: '2', GIT_CONFIG_KEY_0: 'gc.auto', GIT_CONFIG_VALUE_0: '0',
    GIT_CONFIG_KEY_1: 'maintenance.auto', GIT_CONFIG_VALUE_1: 'false',
    NODE_OPTIONS: `--require=${preload}`, NODE_NO_WARNINGS: '1', WE_TELEMETRY: '0',
    ...(process.env.DEVELOPER_DIR ? { DEVELOPER_DIR: process.env.DEVELOPER_DIR } : {}),
  };
  writeFileSync(join(bin, 'git'), `#!${process.execPath}
const fs = require('node:fs'), cp = require('node:child_process');
const args = process.argv.slice(2);
if (process.env.FIXTURE_TRACE) fs.appendFileSync(process.env.FIXTURE_TRACE, JSON.stringify({ cwd: process.cwd(), args }) + '\\n');
if (args.includes('rev-list') && args.includes('HEAD..refs/remotes/origin/main') && process.cwd() === process.env.FIXTURE_CODE) {
  if (process.env.FIXTURE_COUNT === 'timeout') Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 60000);
  if (process.env.FIXTURE_COUNT === 'unknown') process.exit(1);
}
// A healthy but slow git call, as on a loaded CI runner.
if (process.env.FIXTURE_SLOW_CHECKOUT_MS && args.includes('checkout')) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Number(process.env.FIXTURE_SLOW_CHECKOUT_MS));
if (process.env.FIXTURE_RESET_FAIL === '1' && args.includes('checkout') && args.includes('--no-overwrite-ignore')) process.exit(1);
if (args.includes('push')) { process.stderr.write('fixture refuses pushes'); process.exit(1); }
// Remote reads resolve only fixture-local origins; file-only transport is also pinned in the env.
if (args.some(a => ['fetch', 'ls-remote', 'clone'].includes(a))) {
  if (args.some(a => /^(?:https?:|ssh:|git@)/.test(a))) process.exit(97);
  if (args.includes('origin')) {
    const remote = cp.spawnSync('/usr/bin/git', ['config', '--get', 'remote.origin.url'], { encoding: 'utf8', timeout: 5000 });
    if (remote.status !== 0 || !remote.stdout.trim().startsWith(${JSON.stringify(root + '/')})) process.exit(98);
  }
}
const result = cp.spawnSync('/usr/bin/git', args, { stdio: 'inherit', timeout: 15000 });
if (result.error) { process.stderr.write(result.error.message); process.exit(99); }
process.exit(result.status ?? 1);\n`, { mode: 0o755 });
  reference = join(root, 'reference'); origin = join(root, 'origin.git'); code = join(root, 'code');
  mkdirSync(reference);
  git(['init', '--quiet', '--initial-branch=main'], reference);
  writeFileSync(join(reference, 'file.txt'), 'initial\n');
  writeFileSync(join(reference, '.gitignore'), 'scripts/\nskills-src/\nschemas/\nnode_modules/\npackage.json\n.env\n');
  git(['add', '.']); git(['commit', '--quiet', '-m', 'initial']);
  baseSha = git(['rev-parse', 'HEAD']);
  git(['clone', '--quiet', '--bare', reference, origin], root);
  git(['remote', 'add', 'origin', origin]);
  git(['update-ref', 'refs/remotes/origin/main', baseSha]);
  git(['clone', '--quiet', origin, code], root);
  const commits = Array.from({ length: 101 }, (_, i) =>
    `commit refs/remotes/origin/main\nmark :${i + 1}\ncommitter Fixture <fixture@example.invalid> ${Math.floor(NOW / 1000) + i} +0000\ndata 1\nc\nfrom ${i ? ':' + i : baseSha}\n\n`).join('');
  git(['fast-import', '--quiet'], code, commits);
  head = git(['rev-parse', '--short=10', 'HEAD'], code);
  expect(git(['rev-list', '--count', 'HEAD..refs/remotes/origin/main'], code)).toBe('101');
  copyRuntime(code); copyRuntime(reference);
}, 30_000);
afterAll(() => { if (root) rmSync(root, { recursive: true, force: true }); });
beforeEach(() => {
  scratch = mkdtempSync(join(root, 'case-')); pool = join(scratch, 'pool');
  lane = join(pool, 'web-everything', 'lane-1'); trace = join(scratch, 'git.jsonl');
  mkdirSync(dirname(lane), { recursive: true });
  git(['clone', '--quiet', origin, lane], scratch);
  env = { ...sharedEnv, LANE_POOL_ROOT: pool, LANE_POOL_AUTO_RECOVER: '0',
    WE_COORDINATION_ROOT: join(scratch, 'coord'), WE_DAEMON_STATE_DIR: join(scratch, 'daemon'),
    WE_GH_THROTTLE_LOCK_ROOT: join(scratch, 'gh'), WE_AWAIT_VERIFY_STORE: join(scratch, 'await'),
    WE_LANE_SALVAGE_DIR: join(scratch, 'salvage'), FIXTURE_TRACE: trace, FIXTURE_CODE: code,
  };
});
afterEach(() => { if (scratch) rmSync(scratch, { recursive: true, force: true }); });

const argsForPool = () => [`--origin=${origin}`, `--reference=${reference}`, '--name=web-everything', '--branch=main'];
function run(args, { checkout = code, cwd = reference, extraEnv = {} } = {}) {
  const child = spawnSync(process.execPath, [join(checkout, 'scripts/lane-pool.mjs'), ...args, ...argsForPool()], {
    cwd, env: { ...env, ...extraEnv }, encoding: 'utf8', timeout: 20_000, maxBuffer: 2 * 1024 * 1024,
  });
  expect(child.error).toBeUndefined();
  return { code: child.status, out: child.stdout, err: child.stderr };
}
const leasePath = () => join(lane, '.git', '.lane-lease');
function lease(extra = {}) {
  const value = { session: 'owner', holder: 'owner', acquiredAt: new Date(NOW).toISOString(), ttlMinutes: 240, ...extra };
  writeFileSync(leasePath(), JSON.stringify(value));
}
const warning = (cmd, checkout = code) => `STALE CHECKOUT: ${checkout} is at ${head}, 101 commits behind origin/main (limit 100). Run this from a lane at origin/main instead: node <any lane>/scripts/lane-pool.mjs ${cmd}. Store warnings from this run can just mean this old code does not know a newer key.`;
const expectWarning = (result, cmd) => expect(result.err.split('\n')[0]).toBe(warning(cmd));
const traced = () => existsSync(trace) ? readFileSync(trace, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : [];
// Snapshot bytes, including refs, lease marker and journal; filesystem timestamps are irrelevant.
function bytes(dir) {
  const entries = {};
  for (const name of readdirSync(dir).sort()) {
    const path = join(dir, name);
    entries[name] = statSync(path).isDirectory() ? bytes(path) : readFileSync(path).toString('base64');
  }
  return entries;
}

describe('lane-pool stale checkout guard', () => {
  it.each(['proof', 'operator-cli-fresh', 'run-fresh-land-human-only'])(
    "L1' stale acquire warns and leases (%s)", purpose => {
      const r = run(['acquire', `--purpose=${purpose}`, '--session=owner', '--lane=1', '--no-install', '--no-reap', '--json']);
      expect(r.code, r.err).toBe(0);
      expect(JSON.parse(readFileSync(leasePath(), 'utf8')).session).toBe('owner');
      expect(JSON.parse(r.out).path).toBe(lane);
      expectWarning(r, 'acquire');
    });
  it('L3 stale own-lease release warns and releases', () => {
    lease();
    const r = run(['release', '--lane=1', '--session=owner', '--json']);
    expectWarning(r, 'release'); expect(r.code, r.err).toBe(0);
    expect(JSON.parse(r.out).released).toBe(1); expect(existsSync(leasePath())).toBe(false);
  });
  it.each([
    ['foreign holder', 'foreign', null],
    ['held lane', 'held', 'held'],
    ['card salvage failed', 'cards', 'card-salvage-failed'],
    ['pinned reset refused', 'pinned', 'reset-failed'],
  ])('L3b-e stale release keeps the existing refusal: %s', (_name, kind, reason) => {
    lease(kind === 'held' ? { session: 'legacy-owner', holder: null, ownerSession: 'shared-owner' }
      : kind === 'pinned' ? { at: baseSha, branch: 'lane/target' } : {});
    const extraEnv = {};
    if (kind === 'held') {
      extraEnv.CLAUDE_CODE_SESSION_ID = 'shared-owner';
      writeFileSync(join(lane, '.git', '.fix-await-verify'), JSON.stringify({ v: 1, who: 'owner', pr: 1, sha: baseSha,
        requestedAt: new Date(NOW).toISOString(), attempt: 1 }));
    }
    if (kind === 'cards') {
      mkdirSync(join(lane, 'backlog'));
      writeFileSync(join(lane, 'backlog', '123-card.md'), '---\ntitle: Precious card\n---\n');
      // A file in place of the salvage root deterministically refuses the copy.
      writeFileSync(env.WE_LANE_SALVAGE_DIR, 'not a directory');
    }
    if (kind === 'pinned') extraEnv.FIXTURE_RESET_FAIL = '1';
    const releaseArgs = ['release', '--lane=1', `--session=${kind === 'held' || kind === 'foreign' ? 'caller' : 'owner'}`, '--json'];
    const before = bytes(lane);
    const fresh = run(releaseArgs, { extraEnv: { ...extraEnv, WE_DAEMON_MANAGED_CLONE: '1' } });
    const afterFresh = bytes(lane);
    const stale = run(releaseArgs, { extraEnv });
    expectWarning(stale, 'release');
    expect(stale.code).toBe(fresh.code);
    const f = JSON.parse(fresh.out), s = JSON.parse(stale.out);
    expect(s).toEqual(f); expect(s.released).toBe(0);
    if (reason) expect(s.kept).toEqual([expect.objectContaining({ lane: 1, reason })]);
    else expect(stale.err).toContain('not yours');
    expect(readFileSync(leasePath(), 'utf8')).toBe(Buffer.from(before['.git']['.lane-lease'], 'base64').toString());
    // Refusals can append a diagnostic journal once, but must preserve all lane work and refs.
    for (const snapshot of [before, afterFresh]) delete snapshot['.git']['.lane-journal.jsonl'];
    const afterStale = bytes(lane); delete afterStale['.git']['.lane-journal.jsonl'];
    expect(afterStale).toEqual(afterFresh); expect(afterFresh).toEqual(before);
  });
  it.each([
    ['--all-pools', '--session=owner'], ['--all-pools', '--item=1'], ['--lane=1', '--force'],
    ['--lane=1', '--discard'], ['--lane=1', '--session=owner', '--item=1'],
    ['--lane=1', '--lane=1', '--session=owner'], ['--lane=1', '--session'], ['--lane=1', '--session='],
    ['--lane=1', '--session=owner', '--session=owner'], ['--lane=1', '--session=owner', '--all'],
    ['--lane=1', '--session=owner', '--release-reserved'], ['--lane=1', '--session=owner', '--force='],
  ])('L3f stale non-own-lease release refuses without changing any pool byte (%j)', (...shape) => {
    lease(); writeFileSync(join(lane, 'precious.txt'), 'untouched');
    const before = bytes(pool);
    const r = run(['release', ...shape, '--json']);
    expectWarning(r, 'release'); expect(r.code).toBe(3); expect(r.out).toBe('');
    expect(bytes(pool)).toEqual(before);
  });
  it('L4 stale status warns with byte-identical stdout', () => {
    const fresh = run(['status', '--json'], { extraEnv: { WE_DAEMON_MANAGED_CLONE: '1' } });
    const stale = run(['status', '--json']);
    expectWarning(stale, 'status'); expect(stale.code).toBe(fresh.code); expect(stale.out).toBe(fresh.out);
    expect(JSON.parse(stale.out).lanes).toHaveLength(1);
  });
  it('L5 exactly 100 behind, an exempt lane and an unknown count run as today', () => {
    const tip = git(['rev-parse', 'refs/remotes/origin/main'], code);
    git(['update-ref', 'refs/remotes/origin/main', `${tip}~1`], code);
    let boundary;
    try { boundary = run(['status', '--json']); }
    finally { git(['update-ref', 'refs/remotes/origin/main', tip], code); }
    expect(boundary.code).toBe(0); expect(boundary.err).not.toContain('STALE CHECKOUT');
    const unknown = run(['status', '--json'], { extraEnv: { FIXTURE_COUNT: 'unknown' } });
    expect(unknown.code).toBe(0); expect(unknown.err).not.toContain('STALE CHECKOUT');
    copyRuntime(lane);
    // The lane has its own object database: make the ahead chain available without a remote operation.
    writeFileSync(join(lane, '.git', 'objects', 'info', 'alternates'), join(code, '.git', 'objects') + '\n');
    git(['update-ref', 'refs/remotes/origin/main', tip], lane);
    const control = run(['status', '--json'], { checkout: lane });
    expect(control.code, control.err).toBe(0); expect(control.err).not.toContain('STALE CHECKOUT');
    expect(traced().some(p => p.cwd === lane && p.args.includes('HEAD..refs/remotes/origin/main'))).toBe(false);
  });
  it('L6 flag wins, a larger limit permits acquire, and invalid env refuses', () => {
    const invalid = run(['acquire', '--lane=1'], { extraEnv: { WE_LANE_POOL_MAX_BEHIND: '0' } });
    expect(invalid.code).toBe(1); expect(invalid.err).toContain('--max-behind must be an integer ≥ 1');
    expect(existsSync(leasePath())).toBe(false);
    const r = run(['acquire', '--lane=1', '--session=owner', '--no-install', '--no-reap', '--max-behind=2000'],
      { extraEnv: { WE_LANE_POOL_MAX_BEHIND: 'invalid' } });
    expect(r.code, r.err).toBe(0); expect(r.err).not.toContain('STALE CHECKOUT'); expect(existsSync(leasePath())).toBe(true);
  });
  it.each(['path', 'list', 'map'])('L7 %s never probes tool distance', cmd => {
    const r = run([cmd, '--lane=1', ...(cmd === 'map' ? ['--item=1'] : [])], { extraEnv: { WE_LANE_POOL_MAX_BEHIND: '0' } });
    expect(r.code, r.err).toBe(0);
    expect(traced().some(p => p.args.includes('HEAD..refs/remotes/origin/main'))).toBe(false);
  });
  it('L8 probe timeout is unknown, attempted, bounded and still leases', () => {
    const start = performance.now();
    const r = run(['acquire', '--lane=1', '--session=owner', '--no-install', '--no-reap'],
      // The limit caps EVERY git call, so it leaves room for the healthy ones on a loaded runner.
      { extraEnv: { FIXTURE_COUNT: 'timeout', FIXTURE_SLOW_CHECKOUT_MS: '600', WE_CHILD_TIMEOUT_MS: '5000' } });
    expect(traced().some(p => p.cwd === code && p.args.includes('HEAD..refs/remotes/origin/main'))).toBe(true);
    // The probe hangs for 60s. Unbounded, it hits run()'s 20s timeout; ignoring the env limit, it takes its 15s cap.
    expect(performance.now() - start).toBeLessThan(15_000);
    expect(r.code, r.err).toBe(0); expect(r.err).not.toContain('STALE CHECKOUT'); expect(existsSync(leasePath())).toBe(true);
  });
  it('L9 measures the script checkout only, regardless of cwd and --repo', () => {
    const stale = run(['status', '--json', `--repo=${lane}`], { cwd: lane });
    expectWarning(stale, 'status'); expect(stale.code, stale.err).toBe(0);
    const fresh = run(['status', '--json', `--repo=${code}`], { checkout: reference, cwd: code });
    expect(fresh.code, fresh.err).toBe(0); expect(fresh.err).not.toContain('STALE CHECKOUT');
  });
  it('L10 validates scope and bound before exemptions, but other commands ignore the env', () => {
    const wrongScope = run(['path', '--lane=1', '--max-behind=5']);
    expect(wrongScope.code).toBe(1); expect(wrongScope.err).toContain('--max-behind applies to acquire, release and status only');
    expect(run(['path', '--lane=1'], { extraEnv: { WE_LANE_POOL_MAX_BEHIND: '0' } }).code).toBe(0);
    for (const extraEnv of [{ WE_DAEMON_MANAGED_CLONE: '1' }, { VITEST: 'true' }]) {
      const r = run(['status', '--max-behind=0'], { extraEnv });
      expect(r.code).toBe(1); expect(r.err).toContain('--max-behind must be an integer ≥ 1');
    }
    copyRuntime(lane);
    const r = run(['status', '--max-behind=0'], { checkout: lane });
    expect(r.code).toBe(1); expect(r.err).toContain('--max-behind must be an integer ≥ 1');
  });
  it('L10 help, unknown commands and existing flag validation precede the guard', () => {
    for (const [args, status, message] of [
      [['help', '--max-behind=0'], 0, 'usage:'], [['unknown', '--max-behind=0'], 1, 'unknown command:'],
      [['status', '--typo', '--max-behind=0'], 1, 'unrecognized flag(s):'],
      [['status', '--lane=0', '--max-behind=0'], 1, '--lane requires a lane number'],
    ]) {
      const r = run(args); expect(r.code).toBe(status); expect(r.err).toContain(message);
      expect(r.err).not.toContain('STALE CHECKOUT');
    }
    expect(traced().some(p => p.args.includes('HEAD..refs/remotes/origin/main'))).toBe(false);
  });
});
