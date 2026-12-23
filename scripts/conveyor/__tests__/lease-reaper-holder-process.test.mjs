// @vitest-environment node
/**
 * @file scripts/conveyor/__tests__/lease-reaper-holder-process.test.mjs
 * @description A review job is a plain process: `claude agents` never lists it, so the reaper read every review longer
 *   than the listing grace window as "session-gone" and gave its lane away while the review was running. The lease now
 *   names the process that holds the lane (`acquire --holder-pid`), and the reaper keeps such a lease until that process
 *   is proven gone or the lease is older than its TTL.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import * as reaper from '../lease-reaper.mjs';
import { pidIdentity, pidStartTime } from '../../lib/pid-alive.mjs';
import { leaseBody } from '../../lib/lane-lease.mjs';
import { createReviewJobIo } from '../../operations/review-job.mjs';
import { spawnKeepAlive } from '../../lib/test-keepalive.mjs';

vi.mock('node:os', async (original) => ({ ...await original(), hostname: () => 'fixture-host' }));
vi.mock('../../lib/pid-alive.mjs', async (original) => {
  const actual = await original();
  return { ...actual, pidIdentity: vi.fn(actual.pidIdentity) };
});

const sourceRoot = fileURLToPath(new URL('../../../', import.meta.url));

const NOW = Date.parse('2026-12-22T21:51:43.000Z');
const START = 'Tue Dec 22 21:28:48 2026';
const PID = 424242;
const ago = (minutes) => new Date(NOW - minutes * 60_000).toISOString();
const reviewLease = (over = {}) => ({
  session: 'review-42', purpose: 'review-loop', acquiredAt: ago(23), ttlMinutes: 240, host: 'fixture-host', pid: 7,
  holderProcess: { pid: PID, start: START }, ...over,
});
const row = (stat = 'S', start = START) => `${stat} ${start} node scripts/operations/review-job.mjs run --pr=42\n`;
const gone = () => { throw Object.assign(new Error('ps'), { status: 1, stderr: '' }); };
const unreadable = () => { throw Object.assign(new Error('ps: denied'), { status: 1, stderr: 'ps: denied' }); };

/** The verdict of a whole reaper pass over one lease. Another session is listed, so the session axis is on. */
function verdict(lease, { ps = () => row(), pr = null } = {}) {
  const probe = vi.fn(ps);
  const signalsFor = reaper.buildLeaseSignalsFor({
    prStatesByRepo: new Map([['we', { byItem: new Map(), byPr: new Map(pr ? [['42', pr]] : []), detailsByItem: new Map() }]]),
    sessionStates: new Map([['conveyor-1', 'working']]), sessionPidAlive: new Map(), sessionAgents: [], wrapperPids: new Map(),
    nowMs: NOW, isPidAlive: () => { throw new Error('no wrapper to ask about'); },
    holderIdentity: (pid, o) => pidIdentity(pid, { ...o, exec: probe }),
  });
  const { reap, keep } = reaper.reapPlan([{ pool: 'p', lane: 1, dir: '/nowhere', lease, repoKey: 'we' }], { nowMs: NOW, signalsFor });
  expect(reap.length + keep.length).toBe(1);
  return { verdict: reap[0]?.reason ?? 'kept', probe };
}

describe('a running review keeps its lane', () => {
  it('23 minutes in, in no session listing, its process running: kept', () => {
    expect(verdict(reviewLease()).verdict).toBe('kept');
  });
  it.each(['merged', 'closed'])('its PR is %s but the review is still running: kept', (pr) => {
    expect(verdict(reviewLease(), { pr }).verdict).toBe('kept');
  });
  it.each([
    ['the process table cannot be read', reviewLease(), unreadable],
    ['the process table prints something else', reviewLease(), () => 'garbage'],
    ['no start time was stored', reviewLease({ holderProcess: { pid: PID, start: null } }), () => row()],
    ['the lease was written on another host', reviewLease({ host: 'another-host' }), gone],
    ['the process number is malformed', reviewLease({ holderProcess: { pid: 'x', start: START } }), gone],
    ['the process number is no safe integer', reviewLease({ holderProcess: { pid: 2 ** 53, start: START } }), gone],
    ['the process number is missing', reviewLease({ holderProcess: {} }), gone],
    ['the start time is an object', reviewLease({ holderProcess: { pid: PID, start: {} } }), () => row()],
    ['the start time is a number', reviewLease({ holderProcess: { pid: PID, start: 5 } }), () => row()],
    ['the start time is an empty text', reviewLease({ holderProcess: { pid: PID, start: '' } }), gone],
    ['the start time is no time', reviewLease({ holderProcess: { pid: PID, start: 'yesterday' } }), () => row()],
    ['the start time only looks like one', reviewLease({ holderProcess: { pid: PID, start: 'Foo Bar 99 99:99:99 2026' } }), () => row()],
  ])('in doubt it stays: %s', (_name, lease, ps) => {
    expect(verdict(lease, { ps }).verdict).toBe('kept');
  });
  it('in doubt it stays: the lookup itself throws', () => {
    expect(reaper.holderProcessAliveForLease(reviewLease(), { identity: () => { throw new Error('x'); } })).toBe(true);
  });
  it('the reaper uses the default identity reader when nothing else is passed in, as its main run does', async () => {
    const actual = await vi.importActual('../../lib/pid-alive.mjs');
    const probe = vi.fn(() => row('S', 'Tue Dec 22 21:40:00 2026'));
    pidIdentity.mockImplementation((pid, options) => actual.pidIdentity(pid, { ...options, exec: probe }));
    try {
      const signalsFor = reaper.buildLeaseSignalsFor({
        prStatesByRepo: new Map(), sessionStates: new Map([['conveyor-1', 'working']]), sessionPidAlive: new Map(),
        sessionAgents: [], wrapperPids: new Map(), nowMs: NOW,
      });
      const reason = (start) => {
        const lease = reviewLease({ holderProcess: { pid: PID, start } });
        return reaper.reapPlan([{ pool: 'p', lane: 1, dir: '/nowhere', lease, repoKey: 'we' }], { nowMs: NOW, signalsFor }).reap[0]?.reason ?? 'kept';
      };
      expect(reason('Tue Dec 22 21:40:00 2026')).toBe('kept');
      expect(reason(START)).toBe('session-gone'); // the same number, but another process
      expect(probe).toHaveBeenCalledTimes(2);
      expect(probe.mock.calls.every(([, args]) => args[1] === String(PID))).toBe(true);
    } finally { pidIdentity.mockImplementation(actual.pidIdentity); }
  });
});

describe('a finished review still gives its lane back', () => {
  it.each([
    ['the process is gone', gone],
    ['the process is a zombie', () => row('Z+')],
    ['another process has the number now', () => row('S', 'Tue Dec 22 21:40:00 2026')],
  ])('%s: ended as before', (_name, ps) => {
    expect(verdict(reviewLease(), { ps }).verdict).toBe('session-gone');
    expect(verdict(reviewLease(), { ps, pr: 'merged' }).verdict).toBe('pr-merged');
  });
  it('a dead process alone ends nothing: a lease younger than the listing grace window stays, as before', () => {
    expect(verdict(reviewLease({ acquiredAt: ago(5) }), { ps: gone }).verdict).toBe('kept');
  });
  it('the 4-hour limit still applies to a running process', () => {
    expect(verdict(reviewLease({ acquiredAt: ago(240) })).verdict).toBe('ttl-stale');
  });
});

describe('leases that name no process are judged as before', () => {
  const plain = (over) => { const { holderProcess, ...lease } = reviewLease(over); return lease; };
  it('no process is looked up, and the axes decide', () => {
    const old = verdict(plain());
    expect(old.verdict).toBe('session-gone');
    expect(old.probe).not.toHaveBeenCalled();
    expect(verdict(plain(), { pr: 'merged' }).verdict).toBe('pr-merged');
    expect(verdict(plain({ acquiredAt: ago(5) })).verdict).toBe('kept');
  });
  it('the lease text is unchanged without the new value', () => {
    expect(Object.keys(leaseBody({ session: 's', acquiredAt: ago(0) }))).not.toContain('holderProcess');
  });
});

describe('the review job names itself', () => {
  it('its lane request carries its own process number', () => {
    const spawnNode = vi.fn(() => ({ status: 1, stdout: '', stderr: 'no lane' }));
    const root = mkdtempSync(join(tmpdir(), 'holder-process-job-'));
    try {
      createReviewJobIo({ root, dir: root, env: {}, now: () => NOW, spawnNode, log: () => {} })
        .acquireLane({ laneRepo: root, slug: 'review-42', actorId: 'a', waitMs: 0 });
    } finally { rmSync(root, { recursive: true, force: true }); }
    expect(spawnNode).toHaveBeenCalledTimes(1);
    expect(spawnNode.mock.calls[0][1]).toContain(`--holder-pid=${process.pid}`);
  });
});

describe('from the real acquire command to the reaper, on a made-up pool', () => {
  let base, origin, reference, holder, env, script, preload;
  const git = (args, cwd = base) => execFileSync('git', args, { cwd, env, stdio: 'pipe', timeout: 10_000, maxBuffer: 1024 * 1024 });
  const lane = (n) => join(base, 'pool', 'holderproc', `lane-${n}`);
  const poolWith = (tools, ...args) => spawnSync(process.execPath, ['--import', pathToFileURL(preload).href, script, ...args,
    `--origin=${origin}`, `--reference=${reference}`, '--name=holderproc', '--branch=main', '--no-install', '--no-reset', '--no-reap', '--wait-ms=0'], {
    cwd: reference, encoding: 'utf8',
    timeout: 20_000, killSignal: 'SIGKILL', maxBuffer: 1024 * 1024,
    env: { ...env, PATH: [...tools, env.PATH].join(':') },
  });
  const pool = (...args) => poolWith([], ...args);
  const leaseOf = (n) => JSON.parse(readFileSync(join(lane(n), '.git', '.lane-lease'), 'utf8'));
  // The only native process observation is of this test's own disposable child. No host-wide ps lookup is allowed.
  const fixturePs = (file, args, options) => {
    expect(file).toBe('ps');
    expect(args.slice(0, 2)).toEqual(['-p', String(holder.pid)]);
    return execFileSync(file, args, { ...options, cwd: base, env: { ...env, LC_ALL: 'C', TZ: 'UTC' } });
  };
  const holderIdentity = (pid, options) => pidIdentity(pid, { ...options, exec: fixturePs });
  beforeAll(() => {
    base = mkdtempSync(join(tmpdir(), 'holder-process-pool-'));
    const runtime = join(base, 'runtime'), home = join(base, 'home'), temp = join(base, 'tmp'), bin = join(base, 'bin');
    for (const dir of [home, temp, bin]) mkdirSync(dir);
    // Versioned code is copied as the executable artifact; all operational reads use the disposable tree.
    for (const tree of ['scripts', 'skills-src', 'schemas']) cpSync(join(sourceRoot, tree), join(runtime, tree), {
      recursive: true, filter: path => !['__tests__', 'node_modules', '.cache'].includes(basename(path)),
    });
    symlinkSync(join(sourceRoot, 'node_modules'), join(runtime, 'node_modules'), 'dir');
    script = join(runtime, 'scripts/lane-pool.mjs');
    env = { PATH: `${bin}:${process.env.PATH}`, HOME: home, TMPDIR: temp, XDG_CONFIG_HOME: home,
      GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0', GIT_ALLOW_PROTOCOL: 'file',
      GIT_AUTHOR_NAME: 'Fixture', GIT_COMMITTER_NAME: 'Fixture', GIT_AUTHOR_EMAIL: 'fixture@example.test', GIT_COMMITTER_EMAIL: 'fixture@example.test',
      GIT_AUTHOR_DATE: '2026-12-22T21:00:00Z', GIT_COMMITTER_DATE: '2026-12-22T21:00:00Z',
      VITEST: 'true', WE_UNDER_TEST: '1', WE_DELIVERY_IDENTITY: 'none', WE_TELEMETRY: '0',
      WE_COORDINATION_ROOT: join(base, 'coord'), WE_GH_THROTTLE_LOCK_ROOT: join(base, 'gh-throttle'),
      WE_DAEMON_STATE_DIR: join(base, 'daemon-state'), WE_NEEDS_YOU_FEED: join(base, 'needs-you.jsonl'),
      WE_LANE_BACKUP_ROOT: join(base, 'backup'), LANE_POOL_ROOT: join(base, 'pool'), LANE_POOL_AUTO_RECOVER: '0',
      LANE_POOL_FREE_LIST_FILE: join(base, 'free.json'), WE_CHILD_TIMEOUT_MS: '10000', FIXTURE_HOME: home };
    writeFileSync(join(bin, 'gh'), '#!/bin/sh\necho fixture-gh-unavailable >&2\nexit 1\n', { mode: 0o755 });
    for (const tool of ['pgrep', 'launchctl']) writeFileSync(join(bin, tool), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
    holder = spawnKeepAlive({ cwd: base, env, maxLifetimeMs: 60_000 });
    expect(Number.isSafeInteger(holder.pid)).toBe(true);
    preload = join(base, 'io.mjs');
    writeFileSync(preload, `import os from 'node:os'; import cp from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
const RealDate = Date;
globalThis.Date = class extends RealDate { constructor(...args) { super(...(args.length ? args : [${NOW}])); } static now() { return ${NOW}; } };
os.hostname = () => 'fixture-host'; os.homedir = () => process.env.FIXTURE_HOME;
os.userInfo = () => ({ homedir: process.env.FIXTURE_HOME, username: 'fixture' });
const exec = cp.execFileSync;
cp.execFileSync = (file, args, options) => {
  if (['ps', 'pgrep', 'launchctl'].includes(file.split('/').at(-1)) && !(file === 'ps' && args[0] === '-p' && args[1] === '${holder.pid}')) {
    throw Object.assign(Error('fixture-process-unavailable'), { status: 1, stderr: 'fixture-process-unavailable' });
  }
  return exec(file, args, options);
}; syncBuiltinESMExports();`);
    origin = join(base, 'origin.git'); reference = join(base, 'reference');
    mkdirSync(reference);
    git(['init', '--quiet', '--initial-branch=main'], reference);
    writeFileSync(join(reference, 'file.txt'), 'v1\n');
    git(['add', 'file.txt'], reference);
    git(['-c', 'user.email=t', '-c', 'user.name=t', 'commit', '--quiet', '-m', 'v1'], reference);
    git(['clone', '--quiet', '--bare', reference, origin]);
    git(['remote', 'add', 'origin', origin], reference);
    mkdirSync(join(base, 'pool', 'holderproc'), { recursive: true });
    for (const n of [1, 2]) git(['clone', '--quiet', origin, lane(n)]);
  }, 60_000);
  afterAll(async () => {
    if (holder && holder.exitCode === null && holder.signalCode === null) {
      await new Promise((done) => { holder.once('exit', done); holder.kill('SIGKILL'); });
    }
    if (base) rmSync(base, { recursive: true, force: true });
  });

  it.each(['abc', '0', '9007199254740993', '9'.repeat(400)])('a bad process number is refused before a lane is taken: %s', (pid) => {
    const r = pool('acquire', '--lane=1', '--session=review-42', `--holder-pid=${pid}`);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/--holder-pid requires the process number/);
    expect(existsSync(join(lane(1), '.git', '.lane-lease'))).toBe(false);
  }, 30_000);

  it('a start time that cannot be read is stored as null, and the lane is still given', () => {
    const broken = join(base, 'broken-ps');
    mkdirSync(broken);
    writeFileSync(join(broken, 'ps'), '#!/bin/sh\necho denied >&2\nexit 1\n', { mode: 0o755 });
    const r = poolWith([broken], 'acquire', '--lane=1', '--session=review-41', '--adopt', `--holder-pid=${holder.pid}`);
    expect(r.status, r.stderr).toBe(0);
    expect(leaseOf(1).holderProcess).toEqual({ pid: holder.pid, start: null });
  }, 30_000);

  it('the lease names the process and its start time; it counts as running until it exits', async () => {
    const r = pool('acquire', '--lane=2', '--session=review-42', '--adopt', `--holder-pid=${holder.pid}`);
    expect(r.stderr).not.toMatch(/unknown flag/i);
    expect(r.status).toBe(0);
    const lease = leaseOf(2);
    const start = pidStartTime(holder.pid, fixturePs);
    expect(start).toEqual(expect.any(String));
    expect(lease.holderProcess).toEqual({ pid: holder.pid, start: start.replace(/\s+/g, ' ') });
    expect(reaper.holderProcessAliveForLease(lease, { host: 'fixture-host', identity: holderIdentity })).toBe(true);
    await new Promise((done) => { holder.once('exit', done); holder.kill('SIGKILL'); });
    expect(reaper.holderProcessAliveForLease(lease, { host: 'fixture-host', identity: holderIdentity })).toBe(false);
  }, 30_000);
});
