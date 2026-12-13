import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, renameSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as claims from '../fix-dispatch-claim.mjs';
import * as dispatchIo from '../../operations/dispatch-lane-io.mjs';
import * as workers from '../../operations/worker-wrapper-launch.mjs';
import soakBreak from '../soak/breaks/stale-fix-claim-released-when-owner-gone.mjs';
import { heartbeat, lockDirFor } from '../../readiness/file-locks.mjs';
import { acquireFixClaim } from '../fix-procedure.mjs';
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
  lockRoot = mkdtempSync(join(tmpdir(), 'fix-claim-stale-'));
  recordEvent = vi.fn();
  claims.acquireFixDispatchClaim({ ...key, owner, sessionId: 'owner-session', lockRoot,
    nowMs: T0, nowIso: iso(T0), host: 'fixture-host', pid: null });
});

afterEach(() => { vi.restoreAllMocks(); rmSync(lockRoot, { recursive: true, force: true }); });

const read = () => claims.readFixDispatchClaim({ ...key, lockRoot });
function stamp(meta) {
  const entry = read();
  heartbeat(lockRoot, claims.fixDispatchResource(key), owner, entry.heartbeatAt, entry.pid, meta);
}
function refresh(options = {}) {
  return claims.refreshLiveFixDispatchClaims({ lockRoot, recordEvent,
    listAgentsAll: () => [other], hungInfoFor: () => ({ hung: false }),
    awaitingVerifyFor: null, idleRelease: { enabled: false }, prStateFor: () => 'OPEN',
    thisHost: 'fixture-host', hungThresholdMs: GRACE, prHeadFor: () => null,
    identity: () => ({ alive: 'unknown', reason: 'unreadable' }),
    alive: () => 'unknown', activityMsFor: () => null,
    monotonicNow: () => 0,
    nowMs: T0 + GRACE + 1, nowIso: () => iso(T0 + GRACE + 1), ...options });
}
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
    expect(sidecar()).toEqual({ owner, claimedAt: iso(T0), runnerPid: null, headSha: null, at: expect.any(String) });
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

// Only fixture state is read: no host process, checkout, remote or user-home probes.
const settle = () => new Promise(resolve => setImmediate(resolve));
const directory = (k = key, root = lockRoot) => lockDirFor(root, claims.fixDispatchResource(k));
const sidecarPath = (k = key, root = lockRoot) => join(directory(k, root), 'quarantined.json');
const sidecar = (k = key, root = lockRoot) => JSON.parse(readFileSync(sidecarPath(k, root), 'utf8'));
const lockBytes = (k = key, root = lockRoot) => readFileSync(join(directory(k, root), 'lock.json'), 'utf8');
const liveRows = (k = key) => [{ name: k.kind === 'fixing' ? 'fixer' : claims.fixDispatchSessionName(k),
  state: 'working', sessionId: 'owner-session', pid: 123 }];
function acquire(k = key, { root = lockRoot, at = T0, heldBy = owner } = {}) {
  const result = claims.acquireFixDispatchClaim({ ...k, owner: heldBy, sessionId: 'owner-session',
    lockRoot: root, nowMs: at, nowIso: iso(at), host: 'fixture-host', pid: null });
  expect(result.ok).toBe(true);
  if (k.kind === 'fixing') {
    const entry = claims.readFixDispatchClaim({ ...k, lockRoot: root });
    heartbeat(root, claims.fixDispatchResource(k), heldBy, entry.heartbeatAt, null, { ...entry.meta, who: 'fixer' });
  }
}
function resetClaim(k = key, options) {
  const entry = read();
  if (entry) claims.releaseFixDispatchClaim({ ...key, owner: entry.owner, lockRoot });
  acquire(k, options);
}
function siteOptions(site, k = key) {
  const row = liveRows(k)[0];
  if (site === 'S1') return { listAgentsAll: () => [{ ...row, name: 'another-name' }] };
  if (site === 'S2') return { listAgentsAll: () => [{ ...row, state: 'idle' }],
    nowMs: T0 + claims.MAX_FIX_DISPATCH_CLAIM_REFRESH_MS + 1 };
  if (site === 'S3') return { listAgentsAll: () => [{ ...row, state: 'done', sessionId: 'historical' }] };
  return { listAgentsAll: () => [row] };
}
// Closure is sampled after the heartbeat pass. Model a worker stopping during
// that read, rather than letting PR closure alone release a live worker.
function closureOptions(site, k = key, state = 'MERGED') {
  const options = siteOptions(site, k);
  const rows = options.listAgentsAll();
  if (site === 'S3') rows.push({ ...liveRows(k)[0], name: 'renamed-owner', state: 'stopped' });
  let stopped = false;
  return { ...options, listAgentsAll: () => rows,
    identity: () => ({ alive: stopped ? false : 'unknown', reason: stopped ? 'not-found' : 'unreadable' }),
    prStateFor: () => { stopped = true; return state; } };
}
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};

describe('quarantine sidecar and closed PR precedence', () => {
  it('audit fix round 1 renews later live claims before a competitor acquires during a slow PR read', async () => {
    claims.releaseFixDispatchClaim({ ...key, owner, lockRoot });
    const keys = [key, { ...key, pr: key.pr + 1 }];
    const at = T0 + GRACE + 1;
    for (const k of keys) {
      expect(claims.acquireFixDispatchClaim({ ...k, owner, sessionId: 'owner-session', lockRoot,
        nowMs: T0, nowIso: iso(T0), host: 'fixture-host', pid: null, leaseMinutes: 1 }).ok).toBe(true);
      const entry = claims.readFixDispatchClaim({ ...k, lockRoot });
      heartbeat(lockRoot, claims.fixDispatchResource(k), owner, iso(at - 59_000), null, entry.meta);
    }
    let elapsed = 0;
    let competitorKey;
    const attempts = [];
    const prStateFor = vi.fn(({ pr }) => {
      if (attempts.length === 0) {
        elapsed += 2_000;
        const later = keys.find(k => k.pr !== pr);
        competitorKey = later;
        attempts.push(claims.acquireFixDispatchClaim({ ...later, owner: 'competitor', lockRoot,
          host: 'fixture-host', pid: null, nowMs: at + elapsed, nowIso: iso(at + elapsed), leaseMinutes: 1 }));
      }
      return 'OPEN';
    });
    const result = refresh({ listAgentsAll: () => keys.flatMap(k => liveRows(k)),
      prStateFor, monotonicNow: () => elapsed, nowMs: at, nowIso: () => iso(at + elapsed) });
    await settle();
    expect(attempts).toEqual([{ ok: false, reason: 'held', heldBy: owner,
      lockRoot, resource: claims.fixDispatchResource(competitorKey) }]);
    expect(prStateFor).toHaveBeenCalledTimes(2);
    expect(result.refreshed).toHaveLength(2);
    expect(result.released).toBeUndefined();
    for (const k of keys) expect(claims.readFixDispatchClaim({ ...k, lockRoot }).owner).toBe(owner);
  });

  it.each(['fix', 'fixing'].flatMap(kind => ['CLOSED', 'MERGED'].map(state => [kind, state])))(
    'audit fix round 1 retains live %s claims on %s PRs', async (kind, state) => {
      const k = { ...key, kind };
      resetClaim(k);
      const options = { listAgentsAll: () => liveRows(k), identity: () => ({ alive: true }),
        prStateFor: () => state, monotonicNow: () => 0 };
      const result = refresh(options); await settle();
      refresh(options); await settle();
      expect(claims.readFixDispatchClaim({ ...k, lockRoot })?.owner).toBe(owner);
      expect(result.released).toBeUndefined();
      expect(result.refreshed).toEqual([{ ...k, headSha: null, owner }]);
      expect(recordEvent.mock.calls.map(([event]) => event.kind)).toEqual(['stale-claim-quarantined']);
    });

  it('audit fix round 1 bounds PR execution by the shortest renewed lease', async () => {
    claims.releaseFixDispatchClaim({ ...key, owner, lockRoot });
    const keys = [key, { ...key, pr: key.pr + 1 }];
    const at = T0 + GRACE + 1;
    for (const k of keys) {
      expect(claims.acquireFixDispatchClaim({ ...k, owner, sessionId: 'owner-session', lockRoot,
        nowMs: T0, nowIso: iso(T0), host: 'fixture-host', pid: null, leaseMinutes: 0.1 }).ok).toBe(true);
      const entry = claims.readFixDispatchClaim({ ...k, lockRoot });
      heartbeat(lockRoot, claims.fixDispatchResource(k), owner, iso(at - 5_000), null, entry.meta);
    }
    let elapsed = 0;
    const timeouts = [];
    const attempts = [];
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const previousExec = execFileSyncThrottled.getMockImplementation();
    execFileSyncThrottled.mockImplementation((_file, _args, options) => {
      const bounded = options.throttle.execOptions(options);
      timeouts.push(bounded.timeout);
      elapsed += bounded.timeout;
      for (const k of keys) attempts.push(claims.acquireFixDispatchClaim({ ...k, owner: 'competitor', lockRoot,
        host: 'fixture-host', pid: null, nowMs: at + elapsed, nowIso: iso(at + elapsed), leaseMinutes: 0.1 }).ok);
      throw Object.assign(new Error('timed out'), { code: 'ETIMEDOUT' });
    });
    let result;
    try {
      result = refresh({ listAgentsAll: () => keys.flatMap(k => liveRows(k)), prStateFor: claims.readPrState,
        monotonicNow: () => elapsed, nowMs: at, nowIso: () => iso(at + elapsed) });
    } finally { execFileSyncThrottled.mockImplementation(previousExec); }
    await settle();
    expect(timeouts).toEqual([5_000]);
    expect(attempts).toEqual([false, false]);
    expect(result.refreshed).toHaveLength(2);
    expect(result.released).toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/PR-state.*live-lease budget exhausted.*retained.*next sweep.*operator/));
    for (const k of keys) expect(claims.readFixDispatchClaim({ ...k, lockRoot }).owner).toBe(owner);
  });

  it.each(['fix', 'fixing'].flatMap(kind => ['CLOSED', 'MERGED'].map(state => [kind, state])))(
    'audit fix round 1 retains awaiting-verification %s claims on %s PRs', async (kind, state) => {
      const k = { ...key, kind };
      resetClaim(k);
      const identity = vi.fn(() => ({ alive: false, reason: 'not-found' }));
      const options = { listAgentsAll: () => liveRows(k).map(row => ({ ...row, state: 'done' })),
        awaitingVerifyFor: () => ({ awaiting: true }), identity,
        prStateFor: () => state, monotonicNow: () => 0 };
      const result = refresh(options); await settle();
      refresh(options); await settle();
      expect(claims.readFixDispatchClaim({ ...k, lockRoot })?.owner).toBe(owner);
      expect(result.released).toBeUndefined();
      expect(result.awaiting).toEqual([{ ...k, owner }]);
      expect(result.refreshed).toEqual([{ ...k, headSha: null, owner }]);
      expect(identity).not.toHaveBeenCalled();
      expect(recordEvent.mock.calls.map(([event]) => event.kind)).toEqual(['stale-claim-quarantined']);
    });

  it.each(['terminal', 'dead identity'])(
    'audit fix round 1 permits closure release at the ceiling only with %s worker proof', proof => {
      const options = { ...siteOptions('S2'), listAgentsAll: () => liveRows().map(row => ({
        ...row, state: proof === 'terminal' ? 'done' : 'working',
      })), identity: () => ({ alive: false, reason: 'not-found' }),
      prStateFor: () => 'MERGED', monotonicNow: () => 0 };
      expectRelease(refresh(options), 'pr-closed');
    });

  it('audit fix round 1 holds closure when awaiting-verification evidence throws at the ceiling', async () => {
    const options = { ...siteOptions('S2'), listAgentsAll: () => liveRows().map(row => ({ ...row, state: 'done' })),
      awaitingVerifyFor: () => { throw new Error('verification record unreadable'); },
      prStateFor: () => 'MERGED', monotonicNow: () => 0 };
    const result = refresh(options); await settle();
    expect(read()?.owner).toBe(owner);
    expect(result.released).toBeUndefined();
    expect(recordEvent.mock.calls.map(([event]) => event.kind)).toEqual(['stale-claim-quarantined']);
  });

  it('R2 a changed claim head re-emits once without reading the live head', async () => {
    const prHeadFor = vi.fn(() => 'live-head');
    const options = { ...siteOptions('S1'), prHeadFor };
    refresh(options); await settle();
    stamp({ ...read().meta, headSha: 'new-sha' });
    refresh(options); await settle();
    expect(recordEvent).toHaveBeenCalledTimes(2);
    expect(sidecar().headSha).toBe('new-sha');
    refresh(options); await settle();
    expect(recordEvent).toHaveBeenCalledTimes(2);
    expect(prHeadFor).not.toHaveBeenCalled();
  });

  it('R3 a new dispatch with a later claimedAt emits once again', async () => {
    refresh(siteOptions('S1')); await settle();
    claims.releaseFixDispatchClaim({ ...key, owner, lockRoot });
    acquire(key, { at: T0 + 1 });
    const options = { ...siteOptions('S1'), nowMs: T0 + GRACE + 2 };
    refresh(options); await settle();
    refresh(options); await settle();
    expect(recordEvent).toHaveBeenCalledTimes(2);
    expect(sidecar().claimedAt).toBe(iso(T0 + 1));
  });

  it('R4 ceiling quarantine emits once without rewriting lock.json', async () => {
    const k = { ...key, kind: 'fixing' };
    resetClaim(k);
    const before = lockBytes(k);
    const options = siteOptions('S2', k);
    refresh(options); await settle();
    refresh(options); await settle();
    expect(recordEvent).toHaveBeenCalledTimes(1);
    expect(sidecar(k).owner).toBe(owner);
    expect(lockBytes(k)).toBe(before);
  });

  it.each(['S1', 'S2', 'S3', 'S4'].flatMap(site => ['fix', 'fixing'].flatMap(kind =>
    (kind === 'fixing' ? ['MERGED'] : ['MERGED', 'CLOSED']).map(state => [site, kind, state]))))(
    'R5 releases at %s for %s on %s', (site, kind, state) => {
      const k = { ...key, kind };
      resetClaim(k);
      const result = refresh(closureOptions(site, k, state));
      expect(claims.readFixDispatchClaim({ ...k, lockRoot })).toBeNull();
      expect(result.released).toEqual([{ ...k, owner, reason: 'pr-closed' }]);
      expect(result.refreshed).toEqual([]);
      expect(result.awaiting).toBeUndefined();
      expect(recordEvent.mock.calls.map(([event]) => event)).toEqual([{
        kind: 'stale-claim-released', repo: k.repo, pr: k.pr, daemon: 'reconcile-fix-dispatch',
        detail: { kind, owner, reason: 'pr-closed' },
      }]);
    });

  it.each(['S1', 'S2', 'S3', 'S4'])('R5c retains CLOSED fixing at %s and emits once', async site => {
    const k = { ...key, kind: 'fixing' };
    resetClaim(k);
    const options = { ...siteOptions(site, k), prStateFor: () => 'CLOSED' };
    refresh(options); await settle();
    refresh(options); await settle();
    expect(claims.readFixDispatchClaim({ ...k, lockRoot })?.owner).toBe(owner);
    expect(recordEvent).toHaveBeenCalledTimes(1);
    expect(recordEvent.mock.calls[0][0].kind).toBe('stale-claim-quarantined');
  });

  it('R5d nameless session-gone precedes PR closure without reading state', () => {
    const prStateFor = vi.fn(() => 'MERGED');
    expectRelease(refresh({ prStateFor }), 'session-gone');
    expect(prStateFor).not.toHaveBeenCalled();
  });
  it.each(['MERGED', 'CLOSED', 'OPEN', null])('R5d nameless fixing on %s stays silent unless merged', state => {
    const k = { ...key, kind: 'fixing' };
    resetClaim(k);
    const result = refresh({ listAgentsAll: () => state === 'MERGED'
      ? [{ ...liveRows(k)[0], name: 'renamed-owner', state: 'stopped' }] : [other],
      prStateFor: () => state });
    if (state === 'MERGED') {
      expect(result.released).toEqual([{ ...k, owner, reason: 'pr-closed' }]);
      expect(claims.readFixDispatchClaim({ ...k, lockRoot })).toBeNull();
      expect(recordEvent.mock.calls.map(([event]) => event.kind)).toEqual(['stale-claim-released']);
    } else {
      expect(result.released).toBeUndefined();
      expect(claims.readFixDispatchClaim({ ...k, lockRoot })).not.toBeNull();
      expect(recordEvent).not.toHaveBeenCalled();
    }
  });
  it.each([true, false])('R5e runner liveness %s keeps runner precedence', live => {
    stamp({ ...read().meta, runnerPid: 123, host: 'fixture-host', runnerStart: 'start', runnerArgv: 'worker' });
    const prStateFor = vi.fn(() => 'MERGED');
    const result = refresh({ prStateFor, alive: () => live, identity: () => ({ alive: live }) });
    expect(prStateFor).not.toHaveBeenCalled();
    if (live) {
      expect(read()).not.toBeNull();
      expect(recordEvent).not.toHaveBeenCalled();
    } else {
      expectRelease(result, 'wrapped-runner-dead (pid 123 is gone)');
    }
  });

  it.each([
    ['null', () => null], ['throw', () => { throw new Error('timeout'); }],
    ['lowercase', () => 'closed'], ['empty', () => ''], ['object', () => ({})], ['unknown', () => 'DRAFT'],
  ])('R6 unknown PR state %s retains and quarantines once', async (_label, prStateFor) => {
    const options = { ...siteOptions('S1'), prStateFor };
    refresh(options); await settle(); refresh(options); await settle();
    expect(read()).not.toBeNull();
    expect(recordEvent).toHaveBeenCalledTimes(1);
    expect(sidecar().owner).toBe(owner);
  });

  it.each(['OPEN', 'CLOSED', 'MERGED', 'closed', '', {}, 'DRAFT', null])(
    'R6 readPrState accepts only an exact state: %s', state => {
      execFileSyncThrottled.mockReturnValueOnce(JSON.stringify({ state }));
      expect(claims.readPrState(key)).toBe(['OPEN', 'CLOSED', 'MERGED'].includes(state) ? state : null);
      expect(execFileSyncThrottled).toHaveBeenLastCalledWith('gh', [
        'pr', 'view', String(key.pr), '--repo', expect.any(String), '--json', 'state',
      ], { encoding: 'utf8', timeout: 30_000, maxBuffer: 1024 * 1024 });
    });
  it.each(['{broken', 'null', '[]'])('R6 malformed gh stdout %s fails closed', stdout => {
    execFileSyncThrottled.mockReturnValueOnce(stdout);
    expect(claims.readPrState(key)).toBeNull();
  });
  it('R6 gh errors and timeout fail closed', () => {
    execFileSyncThrottled.mockImplementationOnce(() => { throw Object.assign(new Error('timed out'), { code: 'ETIMEDOUT' }); });
    expect(claims.readPrState(key)).toBeNull();
  });

  it('R7 grace boundary and stamped claims still perform one closure read per sweep', async () => {
    const prStateFor = vi.fn(() => 'OPEN');
    const options = { ...siteOptions('S1'), prStateFor };
    refresh({ ...options, nowMs: T0 + GRACE - 1 });
    expect(prStateFor).not.toHaveBeenCalled();
    refresh({ ...options, nowMs: T0 + GRACE + 1 }); await settle();
    expect(prStateFor).toHaveBeenCalledTimes(1);
    refresh(options); await settle();
    expect(prStateFor).toHaveBeenCalledTimes(2);
    expect(recordEvent).toHaveBeenCalledTimes(1);
  });
  it('R7 different kinds on the same PR share one state read per sweep', async () => {
    const sibling = { ...key, kind: 'ci-heal' };
    acquire(sibling);
    const prStateFor = vi.fn(() => 'OPEN');
    refresh({ prStateFor, listAgentsAll: () => [...liveRows(), ...liveRows(sibling)] }); await settle();
    expect(prStateFor).toHaveBeenCalledTimes(1);
    expect(recordEvent).toHaveBeenCalledTimes(2);
  });
  it('audit F3 bounds slow PR reads across an oversized sweep and preserves every live lease', async () => {
    claims.releaseFixDispatchClaim({ ...key, owner, lockRoot });
    const keys = Array.from({ length: 24 }, (_, i) => ({ ...key, pr: key.pr + i }));
    const at = T0 + GRACE + 1;
    for (const k of keys) {
      expect(claims.acquireFixDispatchClaim({ ...k, owner, sessionId: 'owner-session', lockRoot,
        nowMs: T0, nowIso: iso(T0), host: 'fixture-host', pid: null, leaseMinutes: 1 }).ok).toBe(true);
      const entry = claims.readFixDispatchClaim({ ...k, lockRoot });
      heartbeat(lockRoot, claims.fixDispatchResource(k), owner, iso(at - 15_000), null, entry.meta);
    }
    let elapsed = 0;
    const timeouts = [];
    const expiredBounds = [];
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const previousExec = execFileSyncThrottled.getMockImplementation();
    execFileSyncThrottled.mockClear();
    execFileSyncThrottled.mockImplementation((_file, _args, options) => {
      // Admission consumes part of the shared budget before the child starts.
      elapsed += 1_000;
      const bounded = options.throttle?.execOptions(options) ?? options;
      timeouts.push(bounded.timeout);
      elapsed += bounded.timeout;
      if (options.throttle) {
        for (const probe of [() => options.throttle.execOptions(options), () => options.throttle.sleep(1)]) {
          try { probe(); expiredBounds.push(null); }
          catch (error) { expiredBounds.push(error.message); }
        }
      }
      throw Object.assign(new Error('timed out'), { code: 'ETIMEDOUT' });
    });
    let result;
    try {
      result = refresh({ listAgentsAll: () => keys.flatMap(k => liveRows(k)),
        prStateFor: claims.readPrState, monotonicNow: () => elapsed,
        nowMs: at, nowIso: () => iso(at + elapsed) });
    } finally { execFileSyncThrottled.mockImplementation(previousExec); }
    await settle();
    expect(timeouts).toEqual([29_000]);
    expect(expiredBounds).toEqual(['PR-state sweep budget exhausted', 'PR-state sweep budget exhausted']);
    expect(elapsed).toBe(30_000);
    expect(execFileSyncThrottled).toHaveBeenCalledTimes(1);
    expect(result.refreshed).toHaveLength(keys.length);
    expect(result.released).toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/PR-state.*budget.*exhausted.*retained.*next sweep.*operator/i));
    expect(recordEvent).toHaveBeenCalledTimes(keys.length);
    for (const k of keys) {
      expect(sidecar(k).owner).toBe(owner);
      expect(claims.acquireFixDispatchClaim({ ...k, owner: 'competitor', lockRoot, pid: null,
        nowMs: at + elapsed, leaseMinutes: 1 }).ok).toBe(false);
      expect(claims.readFixDispatchClaim({ ...k, lockRoot }).owner).toBe(owner);
    }
  });
  it('R7b OPEN to MERGED releases an already stamped claim', async () => {
    refresh(siteOptions('S1')); await settle();
    recordEvent.mockClear();
    expectRelease(refresh(closureOptions('S1')), 'pr-closed');
  });
  it.each(['unknown identity', 'awaiting verification', 'unbound terminal', 'live sibling'])(
    'renamed owner closure fails closed for %s evidence', async evidence => {
      const row = { ...liveRows()[0], name: 'renamed-owner' };
      if (evidence === 'awaiting verification') row.state = 'stopped';
      const rows = evidence === 'unbound terminal'
        ? [row, { ...row, sessionId: 'historical', state: 'stopped' }]
        : evidence === 'live sibling' ? [{ ...row, state: 'stopped' }, liveRows()[0]] : [row];
      const result = refresh({ listAgentsAll: () => rows, prStateFor: () => 'MERGED',
        awaitingVerifyFor: evidence === 'awaiting verification' ? () => ({ awaiting: true }) : null });
      await settle();
      expect(read()?.owner).toBe(owner);
      expect(result.released).toBeUndefined();
      expect(recordEvent.mock.calls.map(([event]) => event.kind)).toEqual(['stale-claim-quarantined']);
    });
  it('R7c replacement during PR read is never released or recorded', () => {
    refresh({ ...siteOptions('S1'), prStateFor: () => {
      claims.releaseFixDispatchClaim({ ...key, owner, lockRoot });
      acquire(key, { heldBy: 'replacement', at: T0 + 1 });
      return 'MERGED';
    } });
    expect(read().owner).toBe('replacement');
    expect(recordEvent).not.toHaveBeenCalled();
  });
  it.each(['replacement', 'runner metadata'])('R7d stamp race preserves %s lock bytes', async variant => {
    let expected;
    const stampFs = { writeFileSync, unlinkSync, renameSync: (from, to) => {
      if (variant === 'replacement') {
        const pending = readFileSync(from);
        claims.releaseFixDispatchClaim({ ...key, owner, lockRoot });
        acquire(key, { heldBy: 'replacement', at: T0 + 1 });
        writeFileSync(from, pending);
      } else stamp({ ...read().meta, runnerPid: 456, runnerStart: 'new-start' });
      expected = lockBytes();
      renameSync(from, to);
    } };
    refresh({ ...siteOptions('S1'), stampFs }); await settle();
    expect(lockBytes()).toBe(expected);
    expect(sidecar().owner).toBe(owner);
    if (variant === 'replacement') {
      const options = { ...siteOptions('S1'), nowMs: T0 + GRACE + 2 };
      refresh(options); await settle(); refresh(options); await settle();
      expect(recordEvent).toHaveBeenCalledTimes(2);
      expect(sidecar().owner).toBe('replacement');
    }
  });

  it.each([
    ['synchronous throw', () => { throw new Error('storage unavailable'); }],
    ['rejected Promise', () => Promise.reject(new Error('storage unavailable'))],
    ['resolved false', () => Promise.resolve(false)],
    ['returned false', () => false],
  ])('R7e recordEvent %s leaves no stamp and retries until success', async (_label, fail) => {
    recordEvent.mockImplementationOnce(fail).mockImplementation(() => true);
    refresh(siteOptions('S1')); await settle();
    expect(existsSync(sidecarPath())).toBe(false);
    refresh(siteOptions('S1')); await settle();
    expect(sidecar().owner).toBe(owner);
    refresh(siteOptions('S1')); await settle();
    expect(recordEvent).toHaveBeenCalledTimes(2);
  });
  it.each(['{bad', '{}', 'null', '[]', '{"owner":123}',
    JSON.stringify({ owner, claimedAt: iso(T0), runnerPid: {}, headSha: null }),
    JSON.stringify({ owner, claimedAt: iso(T0), runnerPid: null, headSha: 12 }),
  ])('R7f malformed sidecar %s is replaced after a successful emit', async text => {
    writeFileSync(sidecarPath(), text);
    refresh(siteOptions('S1')); await settle(); refresh(siteOptions('S1')); await settle();
    expect(recordEvent).toHaveBeenCalledTimes(1);
    expect(sidecar()).toMatchObject({ owner, claimedAt: iso(T0), runnerPid: null, headSha: null });
  });
  it('R7f2 string runnerPid stamps as-is and emits once over three settled sweeps', async () => {
    stamp({ ...read().meta, runnerPid: 'unreadable' });
    refresh(siteOptions('S1')); await settle();
    refresh(siteOptions('S1')); await settle();
    refresh(siteOptions('S1')); await settle();
    expect(recordEvent).toHaveBeenCalledTimes(1);
    expect(sidecar().runnerPid).toBe('unreadable');
  });
  it.each(['partial write', 'rename'])('R7g/h/i failed %s cleans temp files and permits the duplicate retry', async failure => {
    let failed = false;
    const stampFs = {
      unlinkSync,
      writeFileSync: (path, ...args) => {
        if (failure === 'partial write' && !failed) {
          failed = true; writeFileSync(path, '{partial'); throw new Error('disk-full');
        }
        writeFileSync(path, ...args);
      },
      renameSync: (...args) => {
        if (failure === 'rename' && !failed) { failed = true; throw new Error('rename-denied'); }
        renameSync(...args);
      },
    };
    const options = { ...siteOptions('S1'), stampFs };
    expect(() => refresh(options)).not.toThrow(); await settle();
    expect(existsSync(sidecarPath())).toBe(false);
    expect(readdirSync(directory()).filter(file => file.endsWith('.tmp'))).toEqual([]);
    refresh(options); await settle();
    expect(sidecar().owner).toBe(owner);
    expect(recordEvent).toHaveBeenCalledTimes(2);
    refresh(options); await settle();
    expect(recordEvent).toHaveBeenCalledTimes(2);
  });

  it.each(['PR', 'kind', 'root'])('R7j pending records do not suppress another %s', async axis => {
    const pending = [];
    recordEvent.mockImplementation(() => { const d = deferred(); pending.push(d); return d.promise; });
    const k = axis === 'PR' ? { ...key, pr: key.pr + 1 } : axis === 'kind' ? { ...key, kind: 'ci-heal' } : key;
    const root = axis === 'root' ? join(lockRoot, 'second-root') : lockRoot;
    acquire(k, { root });
    const options = { listAgentsAll: () => [...liveRows(), ...liveRows(k)] };
    refresh(options);
    if (axis === 'root') refresh({ ...options, lockRoot: root });
    expect(recordEvent).toHaveBeenCalledTimes(2);
    pending.forEach(d => d.resolve(true)); await settle();
    expect(sidecar().owner).toBe(owner);
    expect(sidecar(k, root).owner).toBe(owner);
  });
  it.each(['success', 'rejection'])('R7j overlapping sweeps share a pending record until %s settles', async outcome => {
    const d = deferred();
    recordEvent.mockReturnValueOnce(d.promise).mockReturnValue(true);
    let observedStamp = false;
    const stampFs = { writeFileSync, unlinkSync, renameSync: (from, to) => {
      renameSync(from, to);
      observedStamp = existsSync(to);
      refresh(siteOptions('S1'));
    } };
    const options = { ...siteOptions('S1'), stampFs };
    refresh(options); refresh(options);
    expect(recordEvent).toHaveBeenCalledTimes(1);
    expect(existsSync(sidecarPath())).toBe(false);
    if (outcome === 'success') d.resolve(true); else d.reject(new Error('unavailable'));
    await settle();
    expect(existsSync(sidecarPath())).toBe(outcome === 'success');
    if (outcome === 'success') expect(observedStamp).toBe(true);
    refresh(options); await settle();
    expect(recordEvent).toHaveBeenCalledTimes(outcome === 'success' ? 1 : 2);
  });
  it('audit F2 retries an unsettled record after a bounded wait without clearing the newer attempt', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const first = deferred();
    const retry = deferred();
    recordEvent.mockReturnValueOnce(first.promise).mockReturnValueOnce(retry.promise);
    try {
      refresh(siteOptions('S1')); refresh(siteOptions('S1'));
      expect(recordEvent).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(29_999);
      refresh(siteOptions('S1'));
      expect(recordEvent).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(1);
      refresh(siteOptions('S1'));
      expect(recordEvent).toHaveBeenCalledTimes(2);
      expect(existsSync(sidecarPath())).toBe(false);
      expect(read().owner).toBe(owner);
      first.reject(new Error('late failure'));
      await settle();
      refresh(siteOptions('S1'));
      expect(recordEvent).toHaveBeenCalledTimes(2);
      expect(existsSync(sidecarPath())).toBe(false);
      retry.resolve(undefined); // resolved non-false is the writer's success contract
      await settle();
      expect(sidecar().owner).toBe(owner);
      refresh(siteOptions('S1'));
      expect(recordEvent).toHaveBeenCalledTimes(2);
    } finally {
      first.resolve(false); retry.resolve(false);
      await settle();
      vi.clearAllTimers(); vi.useRealTimers();
    }
  });

  it.each(['CLOSED', 'MERGED'])('R8 %s fixing preserves live-lease exclusion or releases for merged', async state => {
    const k = { ...key, kind: 'fixing' };
    resetClaim(k);
    const at = T0 + GRACE + 1;
    const result = refresh(state === 'MERGED' ? closureOptions('S4', k, state)
      : { ...siteOptions('S4', k), prStateFor: () => state }); await settle();
    if (state === 'CLOSED') {
      expect(claims.readFixDispatchClaim({ ...k, lockRoot }).heartbeatAt).toBe(iso(at));
      expect(sidecar(k).owner).toBe(owner);
      refresh({ ...siteOptions('S4', k), prStateFor: () => 'OPEN', nowMs: at + 1 }); await settle();
      expect(recordEvent).toHaveBeenCalledTimes(1);
    } else expect(result.released).toEqual([{ ...k, owner, reason: 'pr-closed' }]);
    const competing = acquireFixClaim({ repo: key.repo, pr: key.pr, who: 'competitor', sessionId: 'other-session',
      lockRoot, nowMs: at + 2, host: 'fixture-host' });
    expect(competing.ok).toBe(state === 'MERGED');
    if (state === 'CLOSED') expect(claims.readFixDispatchClaim({ ...k, lockRoot }).owner).toBe(owner);
  });
  it('R8 expired ceiling fixing retains the unchanged TTL reclaim behavior', () => {
    const k = { ...key, kind: 'fixing' };
    resetClaim(k);
    const before = lockBytes(k);
    refresh({ ...siteOptions('S2', k), prStateFor: () => 'CLOSED', recordEvent: () => false });
    expect(lockBytes(k)).toBe(before);
    expect(acquireFixClaim({ repo: key.repo, pr: key.pr, who: 'competitor', sessionId: 'other-session',
      lockRoot, nowMs: T0 + claims.MAX_FIX_DISPATCH_CLAIM_REFRESH_MS + 2, host: 'fixture-host' }).ok).toBe(true);
  });

  it.each(['clearClaimIdleHead', 'idle-head', 'runner heartbeat', 'main heartbeat'])(
    'R9 %s preserves an existing sidecar', async writer => {
      refresh(siteOptions('S1')); await settle();
      const before = readFileSync(sidecarPath(), 'utf8');
      let options = siteOptions('S4');
      if (writer === 'clearClaimIdleHead') {
        stamp({ ...read().meta, idleHead: { sha: 'x', since: iso(T0) } });
        options = { ...siteOptions('S1'), nowMs: T0 + GRACE - 1 };
      } else if (writer === 'idle-head') {
        options = { listAgentsAll: () => liveRows().map(row => ({ ...row, state: 'idle' })),
          idleRelease: { enabled: true, idleMinutes: 30, sources: { idleMinutes: 'fixture' } },
          activityMsFor: () => T0 - 4 * GRACE, prHeadFor: () => 'idle-head' };
      } else if (writer === 'runner heartbeat') {
        stamp({ ...read().meta, runnerPid: 123, runnerStart: 'start', runnerArgv: 'worker' });
        options = { alive: () => true, identity: () => ({ alive: true }) };
      }
      refresh(options); await settle();
      expect(readFileSync(sidecarPath(), 'utf8')).toBe(before);
      expect(recordEvent).toHaveBeenCalledTimes(1);
      if (writer === 'clearClaimIdleHead') expect(read().meta.idleHead).toBeUndefined();
      if (writer === 'idle-head') expect(read().meta.idleHead.sha).toBe('idle-head');
      if (writer.includes('heartbeat')) expect(read().heartbeatAt).toBe(iso(T0 + GRACE + 1));
      refresh(options); await settle();
      expect(recordEvent).toHaveBeenCalledTimes(1);
    });
  it.each(['explicit release', 'releaseStale'])('R10 %s removes stamp and temp files before reacquire', async how => {
    refresh(siteOptions('S1')); await settle();
    writeFileSync(join(directory(), 'quarantined.json.fixture.tmp'), 'partial');
    if (how === 'explicit release') claims.releaseFixDispatchClaim({ ...key, owner, lockRoot });
    else refresh(closureOptions('S1'));
    expect(existsSync(directory())).toBe(false);
    acquire(key, { heldBy: 'fresh-owner', at: T0 + GRACE + 2 });
    expect(read().owner).toBe('fresh-owner');
  });
});
