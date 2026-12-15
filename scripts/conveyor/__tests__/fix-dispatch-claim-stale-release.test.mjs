import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, renameSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as claims from '../fix-dispatch-claim.mjs';
import * as dispatchIo from '../../operations/dispatch-lane-io.mjs';
import * as workers from '../../operations/worker-wrapper-launch.mjs';
import soakBreak from '../soak/breaks/stale-fix-claim-released-when-owner-gone.mjs';
import { heartbeat, lockDirFor } from '../../readiness/file-locks.mjs';
import { execFileSyncThrottled } from '../../lib/gh-throttle.mjs';

vi.mock('../../lib/gh-throttle.mjs', async importOriginal => ({
  ...await importOriginal(),
  execFileSyncThrottled: vi.fn(() => { throw new Error('unexpected gh call'); }),
}));

const T0 = Date.parse('2026-11-20T12:00:00Z');
const GRACE = 30 * 60_000;
const iso = ms => new Date(ms).toISOString();
const key = { repo: 'we', pr: 7171, kind: 'fix' };
const owner = 'dispatcher-A';
const name = claims.fixDispatchSessionName(key);
const other = { name: 'advisory-7171', state: 'working', sessionId: 'unrelated-session', pid: 123 };
let lockRoot;
let recordEvent;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
  vi.setSystemTime(T0 + GRACE + 1);
  vi.mocked(execFileSyncThrottled).mockClear();
  lockRoot = mkdtempSync(join(tmpdir(), 'fix-claim-stale-'));
  recordEvent = vi.fn();
  claims.acquireFixDispatchClaim({ ...key, owner, sessionId: 'owner-session', lockRoot, host: 'test-host', pid: 101,
    nowMs: T0, nowIso: iso(T0) });
});
afterEach(async () => { await settle(); vi.useRealTimers(); vi.restoreAllMocks(); rmSync(lockRoot, { recursive: true, force: true }); });

const read = () => claims.readFixDispatchClaim({ ...key, lockRoot });
function stamp(meta) {
  const entry = read();
  heartbeat(lockRoot, claims.fixDispatchResource(key), owner, entry.heartbeatAt, entry.pid, meta);
}
function refresh(options = {}) {
  return claims.refreshLiveFixDispatchClaims({ lockRoot, recordEvent,
    listAgentsAll: () => [other], hungInfoFor: () => ({ hung: false }),
    awaitingVerifyFor: null, idleRelease: { enabled: false },
    identity: () => ({ alive: 'unknown', reason: 'unreadable' }),
    alive: () => 'unknown', activityMsFor: () => null,
    thisHost: 'test-host', hungThresholdMs: GRACE, prHeadFor: () => null,
    nowMs: T0 + GRACE + 1, nowIso: () => iso(T0 + GRACE + 1), ...options });
}

const settle = () => new Promise(resolve => setImmediate(resolve));
const directory = (claimKey = key, root = lockRoot) => lockDirFor(root, claims.fixDispatchResource(claimKey));
const sidecar = (claimKey = key, root = lockRoot) => join(directory(claimKey, root), 'quarantined.json');
const lockBytes = (claimKey = key, root = lockRoot) => readFileSync(join(directory(claimKey, root), 'lock.json'), 'utf8');
function acquire(claimKey = key, options = {}) {
  const result = claims.acquireFixDispatchClaim({ ...claimKey, owner, sessionId: 'owner-session', lockRoot,
    host: 'test-host', pid: 101, nowMs: T0, nowIso: iso(T0), ...options });
  expect(result.ok).toBe(true);
}
function siteOptions(site, claimKey = key) {
  if (site === 'S1') return { listAgentsAll: () => [{ ...other, sessionId: 'owner-session' }] };
  if (site === 'S2') return { nowMs: T0 + claims.MAX_FIX_DISPATCH_CLAIM_REFRESH_MS + 1,
    listAgentsAll: () => [{ name: 'fixer', state: 'idle', sessionId: 'owner-session' }] };
  const row = { name: claims.fixDispatchSessionName(claimKey), sessionId: 'owner-session',
    state: site === 'S3' ? 'done' : 'working', ...(site === 'S3' ? { sessionId: 'old-session' } : { pid: 123 }) };
  return { listAgentsAll: () => [row, { ...row }] };
}
function ceilingClaim() {
  const fixing = { ...key, kind: 'fixing' };
  expect(claims.releaseFixDispatchClaim({ ...key, owner, lockRoot }).released).toBe(true);
  acquire(fixing);
  const entry = claims.readFixDispatchClaim({ ...fixing, lockRoot });
  expect(heartbeat(lockRoot, claims.fixDispatchResource(fixing), owner, entry.heartbeatAt, entry.pid,
    { ...entry.meta, who: 'fixer' })).toBe(true);
  return fixing;
}

describe('quarantine sweep invariant I1', () => {
  it.each(['R1', 'R4'])('keeps the baseline probe counts and synchronous return for %s', async fixture => {
    if (fixture === 'R4') ceilingClaim();
    const prHeadFor = vi.fn(() => 'live-head');
    const identity = vi.fn(() => ({ alive: 'unknown' }));
    const awaitingVerifyFor = vi.fn(() => null);
    const result = refresh({ ...siteOptions(fixture === 'R1' ? 'S4' : 'S2'), prHeadFor, identity, awaitingVerifyFor });
    expect(result).not.toBeInstanceOf(Promise);
    expect(result).toEqual({ checked: 1, refreshed: fixture === 'R1' ? [{ ...key, headSha: null, owner }] : [] });
    expect([prHeadFor.mock.calls.length, identity.mock.calls.length, awaitingVerifyFor.mock.calls.length])
      .toEqual(fixture === 'R1' ? [0, 2, 2] : [0, 0, 0]);
    expect(execFileSyncThrottled).not.toHaveBeenCalled();
    await settle();
  });
});
function expectRelease(result, reason) {
  expect(read()).toBeNull();
  expect(result.released).toEqual([expect.objectContaining({ ...key, owner })]);
  expect(recordEvent).toHaveBeenCalledTimes(1);
  expect(recordEvent).toHaveBeenCalledWith({
    kind: 'stale-claim-released', repo: key.repo, pr: key.pr, daemon: 'reconcile-fix-dispatch',
    detail: { kind: key.kind, reason, owner },
  });
}

describe('stale fix claim release evidence', () => {
  it('exports STALE_GONE_GRACE_MS as thirty minutes', () => {
    expect(claims.STALE_GONE_GRACE_MS).toBe(GRACE);
  });

  it('stale fix claim is released when its owner run is provably gone: runnerPid dead', () => {
    stamp({ ...read().meta, runnerPid: 123 });
    const result = refresh({ alive: () => false });
    expectRelease(result, 'wrapped-runner-dead (pid 123 is gone)');
  });

  it('stale fix claim is released when its owner run is provably gone: readable listing lacks owner after grace', () => {
    // Absence requires no matching name or bound sessionId.
    expectRelease(refresh(), 'session-gone');
  });

  it('releases a provably absent owner even beyond the four-hour refresh ceiling', () => {
    expectRelease(refresh({ nowMs: T0 + claims.MAX_FIX_DISPATCH_CLAIM_REFRESH_MS + 1 }), 'session-gone');
  });

  it('fails closed for malformed runnerPid rather than assuming no runner', () => {
    stamp({ ...read().meta, runnerPid: 'unreadable' });
    const before = read();
    expect(refresh().released).toBeUndefined();
    expect(read()).toEqual(before);
    expect(recordEvent).not.toHaveBeenCalled();
  });

  it('retains a bound session under any name after grace', () => {
    const before = read();
    expect(refresh({ listAgentsAll: () => [{ ...other, sessionId: 'owner-session' }] }).released).toBeUndefined();
    expect(read()).toEqual(before);
    expect(recordEvent).toHaveBeenCalledWith(expect.objectContaining({ kind: 'stale-claim-quarantined' }));
  });

  it.each(['listing', 'row'])('fails closed on incomplete %s metadata', location => {
    const rows = [{ ...other }];
    Object.defineProperty(location === 'listing' ? rows : rows[0], 'incomplete', { value: [{ reason: 'unreadable' }] });
    const before = read();
    expect(refresh({ listAgentsAll: () => rows }).released).toBeUndefined();
    expect(read()).toEqual(before);
  });

  it.each(['wrapped', 'default', 'malformed default'])('preserves incomplete evidence from the %s default source', source => {
    const rows = [{ ...other }];
    Object.defineProperty(rows, 'incomplete', { value: [{ reason: 'torn record' }] });
    vi.spyOn(dispatchIo, 'defaultListAgents').mockReturnValue(source === 'malformed default' ? null : source === 'default' ? rows : [other]);
    vi.spyOn(workers, 'listWrappedWorkerAgents').mockReturnValue(source === 'wrapped' ? rows : []);
    const before = read();
    expect(refresh({ listAgentsAll: undefined }).released).toBeUndefined();
    expect(read()).toEqual(before);
    expect(dispatchIo.defaultListAgents).toHaveBeenCalledWith({ all: true, fresh: true });
  });

  it('requests fresh default evidence instead of cached absence', () => {
    vi.spyOn(dispatchIo, 'defaultListAgents').mockImplementation(options => options.fresh
      ? [{ ...other, sessionId: 'owner-session' }] : [other]);
    vi.spyOn(workers, 'listWrappedWorkerAgents').mockReturnValue([]);
    expect(refresh({ listAgentsAll: undefined }).released).toBeUndefined();
    expect(read()).not.toBeNull();
    expect(dispatchIo.defaultListAgents).toHaveBeenCalledWith({ all: true, fresh: true });
  });

  it('passes fresh through defaultListAgents to bypass the agents cache', () => {
    const exec = vi.fn().mockReturnValue(JSON.stringify([other]));
    const env = { WE_CLAUDE_AGENTS_CACHE_TTL_MS: '60000', CLAUDE_CONFIG_DIR: lockRoot };
    dispatchIo.defaultListAgents({ exec, env, fresh: true });
    exec.mockReturnValue(JSON.stringify([{ ...other, name: 'fresh-owner' }]));
    expect(dispatchIo.defaultListAgents({ exec, env, fresh: true })[0].name).toBe('fresh-owner');
    expect(exec).toHaveBeenCalledTimes(2);
  });

  it.each([GRACE - 1, GRACE])('retains an old claim with a heartbeat only %i ms old', age => {
    const entry = read();
    heartbeat(lockRoot, claims.fixDispatchResource(key), owner, iso(T0 + GRACE + 1 - age), entry.pid, entry.meta);
    const before = read();
    expect(refresh().released).toBeUndefined();
    expect(read()).toEqual(before);
  });

  it('retains an absent claim until its configured lease expires', () => {
    claims.releaseFixDispatchClaim({ ...key, owner, lockRoot });
    claims.acquireFixDispatchClaim({ ...key, owner, lockRoot, leaseMinutes: 90, nowMs: T0, nowIso: iso(T0) });
    expect(read().meta.leaseMinutes).toBe(90);
    expect(refresh({ nowMs: T0 + 90 * 60_000 }).released).toBeUndefined();
    expectRelease(refresh({ nowMs: T0 + 90 * 60_000 + 1 }), 'session-gone');
  });

  it.each(['unreadable', 0, -1])('fails closed on malformed configured lease %s', leaseMinutes => {
    stamp({ ...read().meta, leaseMinutes });
    const before = read();
    expect(refresh().released).toBeUndefined();
    expect(read()).toEqual(before);
  });

  it('fails closed on an unreadable last heartbeat', () => {
    const entry = read();
    heartbeat(lockRoot, claims.fixDispatchResource(key), owner, 'unreadable', entry.pid, entry.meta);
    const before = read();
    expect(refresh().released).toBeUndefined();
    expect(read()).toEqual(before);
  });

  it('retains fixing claims whose holders have no agent rows', () => {
    const fixing = { ...key, kind: 'fixing' };
    claims.releaseFixDispatchClaim({ ...key, owner, lockRoot });
    claims.acquireFixDispatchClaim({ ...fixing, owner, lockRoot, nowMs: T0, nowIso: iso(T0) });
    const entry = claims.readFixDispatchClaim({ ...fixing, lockRoot });
    heartbeat(lockRoot, claims.fixDispatchResource(fixing), owner, entry.heartbeatAt, entry.pid, { ...entry.meta, who: 'fixer' });
    expect(refresh().released).toBeUndefined();
    expect(claims.readFixDispatchClaim({ ...fixing, lockRoot })).not.toBeNull();
  });

  it('malformed runnerPid still allows a live session heartbeat', () => {
    stamp({ ...read().meta, runnerPid: 'unreadable' });
    expect(refresh({ listAgentsAll: () => [{ name, state: 'working', sessionId: 'owner-session' }] }).refreshed).toHaveLength(1);
    expect(read().heartbeatAt).toBe(iso(T0 + GRACE + 1));
  });

  it.each([false, true])('propagates listing diagnostics without releasing (default=%s)', useDefault => {
    const error = new Error('listing unavailable: wrapped store unreadable');
    const before = read();
    const fail = () => { throw error; };
    if (useDefault) {
      vi.spyOn(dispatchIo, 'defaultListAgents').mockReturnValue([other]);
      vi.spyOn(workers, 'listWrappedWorkerAgents').mockImplementation(fail);
    }
    expect(() => refresh({ listAgentsAll: useDefault ? undefined : fail })).toThrow(error);
    expect(read()).toEqual(before);
  });

  it('soak presence remains true when the exported behaviour regresses', () => {
    const moduleDir = join(lockRoot, 'scripts/conveyor');
    mkdirSync(moduleDir, { recursive: true });
    writeFileSync(join(moduleDir, 'fix-dispatch-claim.mjs'), `
      export const STALE_GONE_GRACE_MS = 1800000;
      export function refreshLiveFixDispatchClaims() { throw new Error('regression'); }
    `);
    expect(soakBreak.fixPresent(lockRoot)).toBe(true);
    writeFileSync(join(moduleDir, 'fix-dispatch-claim.mjs'), 'export const STALE_GONE_GRACE_MS = 1800000;');
    expect(soakBreak.fixPresent(lockRoot)).toBe(false);
  });

  it('records the release event for a dead runner identity', () => {
    stamp({ ...read().meta, runnerPid: 123, runnerStart: 'start', runnerArgv: 'worker' });
    expectRelease(refresh({ identity: () => ({ alive: false, reason: 'pid-reused' }) }),
      'runner-identity-dead (pid-reused)');
  });

  it('records the release event for a dead session identity', () => {
    expectRelease(refresh({
      listAgentsAll: () => [{ name, state: 'working', sessionId: 'owner-session', pid: 123 }],
      identity: () => ({ alive: false, reason: 'not-found' }),
    }), 'session-identity-dead (not-found)');
  });

  it.each(['done', 'stopped', 'failed'])('records the release event for a settled terminal row: %s', state => {
    expectRelease(refresh({ listAgentsAll: () => [{ name, state, sessionId: 'owner-session' }] }),
      'settled-terminal-row');
  });

  it.each([GRACE - 1, GRACE])('retains the claim unchanged during listing lag, age %i', age => {
    const before = read();
    expect(refresh({ nowMs: T0 + age }).released).toBeUndefined();
    expect(read()).toEqual(before);
    expect(recordEvent).not.toHaveBeenCalled();
  });

  it.each([
    ['empty listing', () => []],
    ['non-array listing', () => ({ agents: [other] })],
    ['null listing', () => null],
    ['incomplete agent row', () => [{}]],
    ['partially malformed listing', () => [other, null]],
  ])('fails closed with unknown evidence: %s', (_label, listAgentsAll) => {
    const before = read();
    expect(refresh({ listAgentsAll }).released).toBeUndefined();
    expect(read()).toEqual(before);
    expect(recordEvent).not.toHaveBeenCalled();
  });

  it.each([undefined, 'not-a-date'])('fails closed for unreadable claimedAt: %s', claimedAt => {
    const meta = { ...read().meta, claimedAt };
    if (claimedAt === undefined) delete meta.claimedAt;
    stamp(meta);
    const before = read();
    expect(refresh().released).toBeUndefined();
    expect(read()).toEqual(before);
    expect(recordEvent).not.toHaveBeenCalled();
  });

  it.each([
    ['live row', { name, state: 'working', sessionId: 'owner-session', pid: 123 }, { alive: true }],
    ['ambiguous row', { name, state: 'working', sessionId: 'different-session', pid: 123 }, { alive: false }],
    ['unknown identity', { name, state: 'working', sessionId: 'owner-session', pid: 123 }, { alive: 'unknown' }],
    ['missing pid', { name, state: 'working', sessionId: 'owner-session' }, null],
    ['historical terminal row', { name, state: 'done', sessionId: 'old-session' }, null],
  ])('retains and quarantines once per refresh when %s exists', async (_label, row, verdict) => {
    const before = read();
    const options = { listAgentsAll: () => [row, { ...row }], identity: () => verdict };
    expect(refresh(options).released).toBeUndefined();
    expect(read()).toMatchObject({ owner: before.owner, meta: before.meta });
    expect(recordEvent).toHaveBeenCalledTimes(1);
    expect(recordEvent).toHaveBeenLastCalledWith(expect.objectContaining({
      kind: 'stale-claim-quarantined', repo: key.repo, pr: key.pr, daemon: 'reconcile-fix-dispatch',
      detail: expect.objectContaining({ kind: key.kind, owner }),
    }));
    await settle();
    expect(JSON.parse(readFileSync(sidecar(), 'utf8'))).toEqual({
      owner, claimedAt: iso(T0), runnerPid: null, headSha: null, at: expect.any(String),
    });
    refresh(options);
    await settle();
    expect(recordEvent).toHaveBeenCalledTimes(1);
  });

  it('retains an unrelated advisory row during grace', () => {
    const before = read();
    expect(refresh({ nowMs: T0 + GRACE - 1 }).released).toBeUndefined();
    expect(read()).toEqual(before);
    expect(recordEvent).not.toHaveBeenCalled();
  });

  it('never releases a claim replaced during the listing probe', () => {
    refresh({ listAgentsAll: () => {
      claims.releaseFixDispatchClaim({ ...key, owner, lockRoot });
      claims.acquireFixDispatchClaim({ ...key, owner: 'dispatcher-B', lockRoot,
        nowMs: T0 + GRACE, nowIso: iso(T0 + GRACE) });
      return [other];
    } });
    expect(read().owner).toBe('dispatcher-B');
    expect(recordEvent).not.toHaveBeenCalled();
  });

  it('never releases a claim whose runner was stamped during the listing probe', () => {
    refresh({ listAgentsAll: () => {
      stamp({ ...read().meta, runnerPid: 123 });
      return [other];
    } });
    expect(read().meta.runnerPid).toBe(123);
    expect(recordEvent).not.toHaveBeenCalled();
  });

  it('retains the existing synchronous-listing contract for Promises', () => {
    const before = read();
    expect(() => refresh({ listAgentsAll: () => Promise.resolve([other]) })).toThrow(/synchronous/);
    expect(read()).toEqual(before);
  });

  it.each([
    ['synchronous error', () => { throw new Error('event store unavailable'); }],
    ['async rejection', () => Promise.reject(new Error('event store unavailable'))],
  ])('a release survives event storage failure: %s', async (_label, sink) => {
    expect(refresh({ recordEvent: sink }).released).toHaveLength(1);
    expect(read()).toBeNull();
    await new Promise(resolve => setImmediate(resolve));
  });
});

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
const stampIo = { writeFileSync, renameSync, unlinkSync };
const readSidecar = (claimKey = key, root = lockRoot) => JSON.parse(readFileSync(sidecar(claimKey, root), 'utf8'));
const tempFiles = () => readdirSync(directory()).filter(file => file.endsWith('.tmp'));

// All roots, process identities, probes and time are fixture-owned; no production IO is used.
describe('quarantine sidecar emit once', () => {
  it.each(['S1', 'S2', 'S3', 'S4'])('R2 re-emits for a changed acquired head at %s', async site => {
    const claimKey = site === 'S2' ? ceilingClaim() : key;
    const options = siteOptions(site);
    refresh(options);
    await settle();
    const entry = claims.readFixDispatchClaim({ ...claimKey, lockRoot });
    expect(heartbeat(lockRoot, claims.fixDispatchResource(claimKey), owner, entry.heartbeatAt, entry.pid,
      { ...entry.meta, headSha: 'new-sha' })).toBe(true);
    refresh(options);
    await settle();
    expect(recordEvent).toHaveBeenCalledTimes(2);
    expect(readSidecar(claimKey).headSha).toBe('new-sha');
    refresh(options);
    await settle();
    expect(recordEvent).toHaveBeenCalledTimes(2);
  });

  it('R3 a released and reacquired dispatch emits for its new claimedAt', async () => {
    refresh(siteOptions('S1'));
    await settle();
    expect(claims.releaseFixDispatchClaim({ ...key, owner, lockRoot }).released).toBe(true);
    acquire(key, { nowMs: T0 + 1, nowIso: iso(T0 + 1) });
    refresh({ ...siteOptions('S1'), nowMs: T0 + GRACE + 2 });
    await settle();
    expect(recordEvent).toHaveBeenCalledTimes(2);
    expect(readSidecar().claimedAt).toBe(iso(T0 + 1));
    refresh({ ...siteOptions('S1'), nowMs: T0 + GRACE + 2 });
    await settle();
    expect(recordEvent).toHaveBeenCalledTimes(2);
  });

  it('R4 retains and quarantines a fixing ceiling claim once without rewriting lock.json', async () => {
    const fixing = ceilingClaim();
    const before = lockBytes(fixing);
    refresh(siteOptions('S2'));
    await settle();
    refresh(siteOptions('S2'));
    await settle();
    expect(recordEvent).toHaveBeenCalledTimes(1);
    expect(readSidecar(fixing)).toEqual({ owner, claimedAt: iso(T0), runnerPid: null, headSha: null, at: expect.any(String) });
    expect(lockBytes(fixing)).toBe(before);
  });

  it.each(['replacement owner', 'new runner metadata'])('R7d a stamp race preserves %s lock bytes and the new identity emits', async race => {
    let racedBytes;
    const stampFs = { ...stampIo, renameSync: vi.fn((from, to) => {
      if (race === 'replacement owner') {
        const pendingStamp = readFileSync(from);
        rmSync(directory(), { recursive: true, force: true });
        acquire(key, { owner: 'dispatcher-B' });
        writeFileSync(from, pendingStamp);
      } else stamp({ ...read().meta, runnerPid: 'new-runner', headSha: 'runner-head' });
      racedBytes = lockBytes();
      renameSync(from, to);
    }) };
    refresh({ ...siteOptions('S1'), stampFs });
    await settle();
    expect(stampFs.renameSync).toHaveBeenCalledTimes(1);
    expect(lockBytes()).toBe(racedBytes);
    refresh(siteOptions('S1'));
    await settle();
    expect(recordEvent).toHaveBeenCalledTimes(2);
    expect(lockBytes()).toBe(racedBytes);
    expect(readSidecar()).toMatchObject(race === 'replacement owner'
      ? { owner: 'dispatcher-B' } : { runnerPid: 'new-runner', headSha: 'runner-head' });
    refresh(siteOptions('S1'));
    await settle();
    expect(recordEvent).toHaveBeenCalledTimes(2);
  });

  it.each(['throws', 'rejects', 'resolves false'])('R7e retries after recordEvent %s once without stamping failure', async failure => {
    recordEvent.mockImplementationOnce(() => {
      if (failure === 'throws') throw new Error('event-unavailable');
      return failure === 'rejects' ? Promise.reject(new Error('event-unavailable')) : Promise.resolve(false);
    }).mockResolvedValue(true);
    expect(() => refresh(siteOptions('S1'))).not.toThrow();
    await settle();
    expect(existsSync(sidecar())).toBe(false);
    refresh(siteOptions('S1'));
    await settle();
    expect(recordEvent).toHaveBeenCalledTimes(2);
    expect(readSidecar().owner).toBe(owner);
    refresh(siteOptions('S1'));
    await settle();
    expect(recordEvent).toHaveBeenCalledTimes(2);
  });

  it.each(['{bad', '{}', 'null', '[]',
    ...['owner', 'claimedAt', 'runnerPid', 'headSha', 'at'].map(field => JSON.stringify({
      owner, claimedAt: iso(T0), runnerPid: null, headSha: null, at: iso(T0), [field]: field === 'runnerPid' ? {} : 3,
    })),
  ])('R7f treats malformed sidecar %s as unstamped and retries once', async contents => {
    writeFileSync(sidecar(), contents);
    refresh(siteOptions('S1'));
    await settle();
    expect(readSidecar()).toEqual({ owner, claimedAt: iso(T0), runnerPid: null, headSha: null, at: expect.any(String) });
    refresh(siteOptions('S1'));
    await settle();
    expect(recordEvent).toHaveBeenCalledTimes(1);
    expect(read()).not.toBeNull();
  });

  it('R7f unreadable sidecar retains the claim and retries after storage is restored', async () => {
    mkdirSync(sidecar());
    refresh(siteOptions('S1'));
    await settle();
    expect(read()).not.toBeNull();
    expect(recordEvent).toHaveBeenCalledTimes(1);
    rmSync(sidecar(), { recursive: true });
    refresh(siteOptions('S1'));
    await settle();
    refresh(siteOptions('S1'));
    await settle();
    expect(recordEvent).toHaveBeenCalledTimes(2);
    expect(readSidecar().owner).toBe(owner);
  });

  it('R7f2 preserves a string runnerPid in the dedup identity', async () => {
    stamp({ ...read().meta, runnerPid: 'unreadable' });
    refresh(siteOptions('S1'));
    await settle();
    expect(readSidecar().runnerPid).toBe('unreadable');
    refresh(siteOptions('S1'));
    await settle();
    refresh(siteOptions('S1'));
    await settle();
    expect(recordEvent).toHaveBeenCalledTimes(1);
  });

  it.each(['partial write', 'rename'])('R7g R7h R7i cleans a failed %s and limits the duplicate window to the next success', async failure => {
    const stampFs = { ...stampIo };
    if (failure === 'partial write') stampFs.writeFileSync = vi.fn().mockImplementationOnce(path => {
      writeFileSync(path, '{partial');
      throw new Error('stamp-write-failed');
    }).mockImplementation(writeFileSync);
    else stampFs.renameSync = vi.fn().mockImplementationOnce(() => { throw new Error('stamp-rename-failed'); })
      .mockImplementation(renameSync);
    expect(() => refresh({ ...siteOptions('S1'), stampFs })).not.toThrow();
    await settle();
    expect(existsSync(sidecar())).toBe(false);
    expect(tempFiles()).toEqual([]);
    refresh({ ...siteOptions('S1'), stampFs });
    await settle();
    expect(recordEvent).toHaveBeenCalledTimes(2);
    expect(tempFiles()).toEqual([]);
    expect(readSidecar().owner).toBe(owner);
    refresh({ ...siteOptions('S1'), stampFs });
    await settle();
    expect(recordEvent).toHaveBeenCalledTimes(2);
  });

  it.each(['PR', 'kind', 'lock root'])('R7j scopes pending records to the claim directory across a different %s', async scope => {
    const pending = deferred();
    recordEvent.mockReturnValue(pending.promise);
    refresh(siteOptions('S1'));
    await settle();
    const secondKey = { ...key, ...(scope === 'PR' ? { pr: key.pr + 1 } : scope === 'kind' ? { kind: 'ci-heal' } : {}) };
    const secondRoot = scope === 'lock root' ? join(lockRoot, 'second-root') : lockRoot;
    acquire(secondKey, { lockRoot: secondRoot });
    refresh({ ...siteOptions('S1'), lockRoot: secondRoot });
    await settle();
    expect(recordEvent).toHaveBeenCalledTimes(2);
    expect(existsSync(sidecar())).toBe(false);
    expect(existsSync(sidecar(secondKey, secondRoot))).toBe(false);
    pending.resolve(true);
    await settle();
    expect(readSidecar()).toEqual(readSidecar(secondKey, secondRoot));
    refresh(siteOptions('S1'));
    await settle();
    refresh({ ...siteOptions('S1'), lockRoot: secondRoot });
    await settle();
    expect(recordEvent).toHaveBeenCalledTimes(2);
  });

  it.each(['success', 'rejection'])('R7j overlapping sweeps emit once and clear only after %s settlement', async outcome => {
    const pending = deferred();
    recordEvent.mockReturnValueOnce(pending.promise).mockResolvedValue(true);
    refresh(siteOptions('S1'));
    await settle();
    refresh(siteOptions('S1'));
    await settle();
    expect(recordEvent).toHaveBeenCalledTimes(1);
    expect(existsSync(sidecar())).toBe(false);
    if (outcome === 'success') pending.resolve(true);
    else pending.reject(new Error('event-unavailable'));
    await settle();
    expect(existsSync(sidecar())).toBe(outcome === 'success');
    refresh(siteOptions('S1'));
    await settle();
    expect(recordEvent).toHaveBeenCalledTimes(outcome === 'success' ? 1 : 2);
    expect(readSidecar().owner).toBe(owner);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('R7k expires a pending record at 30000 ms and a late rejection cannot clear its retry', async () => {
    const first = deferred();
    const second = deferred();
    recordEvent.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise).mockResolvedValue(true);
    const timer = vi.spyOn(globalThis, 'setTimeout');
    refresh(siteOptions('S1'));
    await settle();
    const unref = vi.spyOn(timer.mock.results[0].value, 'unref');
    // The fake timer exposes the same unref contract without holding a real process open.
    expect(timer.mock.results[0].value.hasRef()).toBe(false);
    vi.advanceTimersByTime(29_999);
    refresh(siteOptions('S1'));
    await settle();
    expect(recordEvent).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    refresh(siteOptions('S1'));
    await settle();
    expect(recordEvent).toHaveBeenCalledTimes(2);
    first.reject(new Error('late-event-failure'));
    await settle();
    refresh(siteOptions('S1'));
    await settle();
    expect(recordEvent).toHaveBeenCalledTimes(2);
    second.resolve(true);
    await settle();
    expect(readSidecar().owner).toBe(owner);
    refresh(siteOptions('S1'));
    await settle();
    expect(recordEvent).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
    unref.mockRestore();
  });

  it.each(['clearClaimIdleHead', 'idle-head path', 'runner heartbeat', 'main heartbeat'])('R9 preserves the sidecar under %s', async path => {
    refresh(siteOptions('S1'));
    await settle();
    const before = readFileSync(sidecar(), 'utf8');
    let options = siteOptions('S4');
    if (path === 'clearClaimIdleHead') {
      stamp({ ...read().meta, idleHead: { sha: 'old-head' } });
      options = siteOptions('S1');
    } else if (path === 'runner heartbeat') stamp({ ...read().meta, runnerPid: 123, runnerStart: 'start', runnerArgv: 'worker' });
    else if (path === 'idle-head path') options = {
      listAgentsAll: () => [{ name, state: 'idle', sessionId: 'owner-session' }],
      idleRelease: { enabled: true, idleMinutes: 30 },
      activityMsFor: () => T0 - 90 * 60_000, prHeadFor: () => 'idle-head',
    };
    refresh(options);
    await settle();
    if (path === 'clearClaimIdleHead') expect(read().meta).not.toHaveProperty('idleHead');
    else if (path === 'idle-head path') expect(read().meta.idleHead.sha).toBe('idle-head');
    else expect(read().heartbeatAt).toBe(iso(T0 + GRACE + 1));
    expect(readFileSync(sidecar(), 'utf8')).toBe(before);
    refresh(options);
    await settle();
    expect(readFileSync(sidecar(), 'utf8')).toBe(before);
    expect(recordEvent).toHaveBeenCalledTimes(1);
  });

  it.each(['releaseFixDispatchClaim', 'releaseStale'])('R10 %s removes sidecar and temporary files with the directory', async path => {
    refresh(siteOptions('S1'));
    await settle();
    expect(existsSync(sidecar())).toBe(true);
    writeFileSync(join(directory(), 'quarantined.json.fixture.tmp'), 'partial');
    if (path === 'releaseFixDispatchClaim') expect(claims.releaseFixDispatchClaim({ ...key, owner, lockRoot }).released).toBe(true);
    else expect(refresh().released).toHaveLength(1);
    await settle();
    expect(existsSync(directory())).toBe(false);
    acquire();
    expect(existsSync(sidecar())).toBe(false);
    expect(tempFiles()).toEqual([]);
  });
});
