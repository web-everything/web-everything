// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as leaseIo from '../lib/lane-lease-io.mjs';
import { defaultRenewLease as fixHeartbeat } from '../operations/fix-run.mjs';
import { defaultRenewLease as pocHeartbeat } from '../operations/poc-land.mjs';

vi.mock('node:fs', async original => {
  const actual = await original();
  return { ...actual, writeSync: vi.fn(actual.writeSync) };
});
vi.mock('node:os', async original => ({
  ...await original(), hostname: () => 'heartbeat-fixture', homedir: () => process.env.TMPDIR,
}));
vi.mock('node:child_process', async original => {
  const forbidden = () => { throw new Error('heartbeat fixture forbids subprocesses'); };
  return { ...await original(), execSync: forbidden, execFileSync: forbidden,
    exec: forbidden, execFile: forbidden, spawn: forbidden, spawnSync: forbidden, fork: forbidden };
});
vi.mock('../operations/detached-dispatch.mjs', () => ({ REPO_ROOT: process.env.TMPDIR }));

const realFs = await vi.importActual('node:fs');
const { lockLaneLeaseMutation, releaseLaneLeaseMutation, renewLeaseMarker } = leaseIo;
const heartbeatTime = Date.parse('2026-11-30T12:00:02Z');
const renewTime = Date.parse('2026-11-30T12:00:01Z');
const holder = 'fixture-holder';
const initial = { holder, session: 'fixture-session', acquiredAt: '2026-11-30T11:00:00Z',
  renewedAt: '2026-11-30T11:59:00Z', ttlMinutes: 240, custom: 'original' };
let root, lanePath, file, lockPath, run;
const bytes = () => fs.readFileSync(file, 'utf8');
const marker = () => JSON.parse(bytes());
const seed = lease => fs.writeFileSync(file, `${JSON.stringify(lease, null, 2)}\n`);
const noLock = () => expect(fs.readdirSync(root)).toEqual(['lane-3']);
const renew = io => renewLeaseMarker(file, { session: holder }, { fs: realFs, now: () => renewTime, ...io });
const heartbeat = (writer, options = {}) => writer === 'fix-run'
  ? fixHeartbeat({ lanePath, holder, lockAttempts: 1, ...options })
  : pocHeartbeat({ cwd: lanePath, run, now: () => new Date(heartbeatTime), lockAttempts: 1, ...options });

// Observe the real write, without intercepting mutex release's separate rename.
function interceptWrite(writer, action) {
  if (writer === 'fix-run') {
    vi.mocked(fs.writeSync).mockImplementation((...args) => action(() => realFs.writeSync(...args)));
    return {};
  }
  return { fs: { writeFileSync: realFs.writeFileSync, rmSync: realFs.rmSync,
    renameSync: (from, to) => action(() => realFs.renameSync(from, to)) } };
}

beforeEach(() => {
  root = fs.mkdtempSync(join(tmpdir(), 'heartbeat-mutex-'));
  lanePath = join(root, 'lane-3');
  fs.mkdirSync(join(lanePath, '.git'), { recursive: true });
  file = join(lanePath, '.git', '.lane-lease');
  lockPath = join(root, '.lane-3.lease-mutation-lock');
  seed(initial);
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(heartbeatTime);
  // No host PID probes: fixture owners are live unless the test explicitly proves death.
  vi.spyOn(process, 'kill').mockImplementation(() => true);
  run = vi.fn((command, args, options) => {
    expect([command, args, options]).toEqual(['git', ['rev-parse', '--absolute-git-dir'], { cwd: lanePath }]);
    return { status: 0, stdout: `${join(lanePath, '.git')}\n` };
  });
});
afterEach(() => {
  vi.mocked(fs.writeSync).mockReset().mockImplementation(realFs.writeSync);
  vi.restoreAllMocks();
  vi.useRealTimers();
  fs.rmSync(root, { recursive: true, force: true });
});

describe.each(['fix-run', 'poc-land'])('%s heartbeat mutex', writer => {
  it(`order c: a ${writer} heartbeat inside renew's compare-to-rename window returns false and is not lost`, () => {
    let hb;
    const result = renew({ fs: { ...realFs, renameSync: (from, to) => {
      if (to === file) hb = heartbeat(writer);
      return realFs.renameSync(from, to);
    } } });
    expect(hb).toBe(false);
    expect(result.ok).toBe(true);
    expect(marker().renewedAt).toBe(new Date(renewTime).toISOString());
    noLock();
  });

  it(`order a: renew refuses while a ${writer} heartbeat holds the mutex`, () => {
    let result;
    const options = interceptWrite(writer, write => { result = renew(); return write(); });
    expect(heartbeat(writer, options)).toBe(true);
    expect(result).toMatchObject({ ok: false, reason: expect.stringMatching(/lock held/) });
    expect(marker()).toEqual({ ...initial, renewedAt: new Date(heartbeatTime).toISOString() });
    noLock();
  });

  it(`order b: renew refuses when a ${writer} heartbeat lands between its read and its lock`, () => {
    let hb, heartbeatBytes;
    const result = renew({ pause: stage => {
      if (stage === 'judged') { hb = heartbeat(writer); heartbeatBytes = bytes(); }
    } });
    expect(hb).toBe(true);
    expect(result).toMatchObject({ ok: false, reason: expect.stringMatching(/lease changed/) });
    expect(bytes()).toBe(heartbeatBytes);
    expect(marker()).toEqual({ ...initial, renewedAt: new Date(heartbeatTime).toISOString() });
    noLock();
  });

  it('returns false and leaves the marker byte-identical while a live owner holds the lock', () => {
    const lock = lockLaneLeaseMutation(file);
    const before = bytes(), owner = fs.readFileSync(join(lock, 'owner.json'), 'utf8');
    try {
      expect(heartbeat(writer)).toBe(false);
      expect(bytes()).toBe(before);
      expect(fs.readFileSync(join(lock, 'owner.json'), 'utf8')).toBe(owner);
    } finally { releaseLaneLeaseMutation(lock); }
    noLock();
  });

  it(`${writer} heartbeat takes the lock after a holder releases, re-reads the intervening marker, keeps its fields`, () => {
    const lock = lockLaneLeaseMutation(file);
    const intervening = { ...initial, custom: { intervening: true }, renewedAt: new Date(renewTime).toISOString() };
    const lockSleep = vi.fn(() => { seed(intervening); releaseLaneLeaseMutation(lock); });
    expect(heartbeat(writer, { lockAttempts: 3, lockSleep })).toBe(true);
    expect(lockSleep).toHaveBeenCalledTimes(1);
    expect(lockSleep).toHaveBeenCalledWith(100);
    expect(marker()).toEqual({ ...intervening, renewedAt: new Date(heartbeatTime).toISOString() });
    noLock();
  });

  it(`${writer} release failure after a write returns false, wrote exactly once, never retried`, () => {
    let writes = 0;
    const options = interceptWrite(writer, write => {
      writes++;
      const result = write();
      fs.mkdirSync(join(lockPath, '.reaping'));
      return result;
    });
    const lockSleep = vi.fn();
    try {
      expect(heartbeat(writer, { ...options, lockAttempts: 3, lockSleep })).toBe(false);
      expect(writes).toBe(1);
      expect(lockSleep).not.toHaveBeenCalled();
      expect(marker()).toEqual({ ...initial, renewedAt: new Date(heartbeatTime).toISOString() });
      expect(fs.existsSync(lockPath)).toBe(true);
      expect(fs.readdirSync(lockPath).sort()).toEqual(['.reaping', 'owner.json']);
    } finally {
      // The test created the stranded claim; only remove that fixture before releasing its owner.
      if (fs.existsSync(join(lockPath, '.reaping'))) fs.rmdirSync(join(lockPath, '.reaping'));
      if (fs.existsSync(lockPath)) releaseLaneLeaseMutation(lockPath);
    }
    noLock();
  });

  it('an ownerless lock is not reaped: heartbeat returns false and leaves it', () => {
    fs.mkdirSync(lockPath);
    const before = bytes(), lockSleep = vi.fn();
    expect(heartbeat(writer, { lockAttempts: 2, lockSleep })).toBe(false);
    expect(lockSleep).toHaveBeenCalledTimes(1);
    expect(bytes()).toBe(before);
    expect(fs.readdirSync(lockPath)).toEqual([]);
    expect(process.kill).not.toHaveBeenCalled();
  });

  it('a stranded .reaping claim blocks the heartbeat; it returns false and leaves it', () => {
    fs.mkdirSync(lockPath);
    fs.writeFileSync(join(lockPath, 'owner.json'), JSON.stringify({ pid: 424242, host: 'heartbeat-fixture', token: 'dead' }));
    fs.mkdirSync(join(lockPath, '.reaping'));
    vi.mocked(process.kill).mockImplementation(() => { throw Object.assign(new Error('fixture exited'), { code: 'ESRCH' }); });
    const before = bytes(), owner = fs.readFileSync(join(lockPath, 'owner.json'), 'utf8');
    expect(heartbeat(writer, { lockAttempts: 2, lockSleep: vi.fn() })).toBe(false);
    expect(bytes()).toBe(before);
    expect(fs.readFileSync(join(lockPath, 'owner.json'), 'utf8')).toBe(owner);
    expect(fs.readdirSync(lockPath).sort()).toEqual(['.reaping', 'owner.json']);
  });

  it.each(['missing', 'malformed'])('returns false for a %s marker and leaves no mutex or temp file', kind => {
    if (kind === 'missing') fs.unlinkSync(file);
    else fs.writeFileSync(file, '{bad json');
    expect(heartbeat(writer)).toBe(false);
    expect(fs.readdirSync(join(lanePath, '.git'))).toEqual(kind === 'missing' ? [] : ['.lane-lease']);
    if (kind === 'malformed') expect(bytes()).toBe('{bad json');
    noLock();
  });
});

describe('withLaneLeaseMutationRetry', () => {
  it('retry takes a lock released before attempt 3, runs action once, removes the lock', () => {
    const lock = lockLaneLeaseMutation(file);
    const action = vi.fn(() => 'done');
    const sleep = vi.fn(() => { if (sleep.mock.calls.length === 2) releaseLaneLeaseMutation(lock); });
    expect(leaseIo.withLaneLeaseMutationRetry(file, action, { attempts: 3, spacingMs: 7, sleep }))
      .toEqual({ locked: true, value: 'done' });
    expect(sleep.mock.calls).toEqual([[7], [7]]);
    expect(action).toHaveBeenCalledTimes(1);
    noLock();
  });

  it('exhaustion returns locked:false, never runs action, leaves the foreign lock', () => {
    const lock = lockLaneLeaseMutation(file);
    const owner = fs.readFileSync(join(lock, 'owner.json'), 'utf8');
    const action = vi.fn(), sleep = vi.fn();
    try {
      expect(leaseIo.withLaneLeaseMutationRetry(file, action, { attempts: 3, sleep })).toEqual({ locked: false });
      expect(action).not.toHaveBeenCalled();
      expect(sleep.mock.calls).toEqual([[100], [100]]);
      expect(fs.readFileSync(join(lock, 'owner.json'), 'utf8')).toBe(owner);
    } finally { releaseLaneLeaseMutation(lock); }
    noLock();
  });

  it('default contention stops after 20 attempts', () => {
    const lock = lockLaneLeaseMutation(file);
    const owner = fs.readFileSync(join(lock, 'owner.json'), 'utf8');
    const mkdirSync = vi.fn(realFs.mkdirSync), action = vi.fn(), sleep = vi.fn();
    try {
      expect(leaseIo.withLaneLeaseMutationRetry(file, action, { fs: { ...realFs, mkdirSync }, sleep }))
        .toEqual({ locked: false });
      expect(mkdirSync).toHaveBeenCalledTimes(20);
      expect(sleep.mock.calls).toEqual(Array.from({ length: 19 }, () => [100]));
      expect(action).not.toHaveBeenCalled();
      expect(fs.readFileSync(join(lock, 'owner.json'), 'utf8')).toBe(owner);
    } finally { releaseLaneLeaseMutation(lock); }
    noLock();
  });

  it('first-attempt success calls sleep zero times', () => {
    const sleep = vi.fn();
    expect(leaseIo.withLaneLeaseMutationRetry(file, () => 1, { sleep })).toEqual({ locked: true, value: 1 });
    expect(sleep).not.toHaveBeenCalled();
    noLock();
  });

  it('action returning false yields locked:true value:false and removes the lock', () => {
    expect(leaseIo.withLaneLeaseMutationRetry(file, () => false)).toEqual({ locked: true, value: false });
    noLock();
  });

  it.each([undefined, 'ELEASEMUTATIONLOCKED'])(
    'action throwing %s removes the lock and rethrows, without retry', code => {
      const error = Object.assign(new Error('action failed'), { code });
      const action = vi.fn(() => { throw error; }), sleep = vi.fn(), renameSync = vi.fn(realFs.renameSync);
      expect(() => leaseIo.withLaneLeaseMutationRetry(file, action, { sleep, fs: { ...realFs, renameSync } })).toThrow(error);
      expect(action).toHaveBeenCalledTimes(1);
      expect(sleep).not.toHaveBeenCalled();
      expect(renameSync).toHaveBeenCalledTimes(1);
      noLock();
    },
  );

  it('non-ELEASEMUTATIONLOCKED lock error is rethrown on the first attempt', () => {
    const error = Object.assign(new Error('denied'), { code: 'EACCES' });
    const mkdirSync = vi.fn(() => { throw error; }), action = vi.fn(), sleep = vi.fn();
    expect(() => leaseIo.withLaneLeaseMutationRetry(file, action, { fs: { ...realFs, mkdirSync }, sleep })).toThrow(error);
    expect(mkdirSync).toHaveBeenCalledTimes(1);
    expect(action).not.toHaveBeenCalled();
    expect(sleep).not.toHaveBeenCalled();
    noLock();
  });

  it.each([
    { attempts: 0 }, { attempts: 101 }, { attempts: 1.5 }, { attempts: NaN }, { attempts: '2' }, { attempts: null },
    { spacingMs: -1 }, { spacingMs: 1001 }, { spacingMs: 0.5 }, { spacingMs: Infinity }, { spacingMs: '0' }, { spacingMs: null },
  ])('invalid attempts or spacingMs throws TypeError before any mkdir: %j', options => {
    const mkdirSync = vi.fn(), action = vi.fn(), sleep = vi.fn();
    expect(leaseIo.withLaneLeaseMutationRetry).toBeTypeOf('function');
    expect(() => leaseIo.withLaneLeaseMutationRetry(file, action, { ...options, fs: { mkdirSync }, sleep })).toThrow(TypeError);
    expect(mkdirSync).not.toHaveBeenCalled();
    expect(action).not.toHaveBeenCalled();
    expect(sleep).not.toHaveBeenCalled();
  });

  it('accepts the maximum retry bounds with zero spacing and stops after exactly 100 attempts', () => {
    const lock = lockLaneLeaseMutation(file), action = vi.fn(), sleep = vi.fn();
    const mkdirSync = vi.fn(realFs.mkdirSync);
    try {
      expect(leaseIo.withLaneLeaseMutationRetry(file, action, { attempts: 100, spacingMs: 0, sleep, fs: { ...realFs, mkdirSync } }))
        .toEqual({ locked: false });
      expect(mkdirSync).toHaveBeenCalledTimes(100);
      expect(sleep).toHaveBeenCalledTimes(99);
      expect(sleep.mock.calls.every(args => args.length === 1 && args[0] === 0)).toBe(true);
      expect(action).not.toHaveBeenCalled();
    } finally { releaseLaneLeaseMutation(lock); }
    noLock();
  });

  it('a lock whose owner.json names a dead local pid is reaped and taken on the first attempt', () => {
    fs.mkdirSync(lockPath);
    fs.writeFileSync(join(lockPath, 'owner.json'), JSON.stringify({ pid: 424242, host: 'heartbeat-fixture', token: 'dead' }));
    vi.mocked(process.kill).mockImplementation(pid => {
      expect(pid).toBe(424242);
      throw Object.assign(new Error('fixture exited'), { code: 'ESRCH' });
    });
    const action = vi.fn(() => 'recovered'), sleep = vi.fn();
    expect(leaseIo.withLaneLeaseMutationRetry(file, action, { attempts: 1, sleep })).toEqual({ locked: true, value: 'recovered' });
    expect(action).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
    noLock();
  });
});
