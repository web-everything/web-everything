import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { hostname, tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import * as claims from '../fix-dispatch-claim.mjs';
import { lockDirFor } from '../../readiness/file-locks.mjs';
import { dispatchFix, runReconcileFixDispatch } from '../reconcile-fix-dispatch.mjs';
import { dispatchCiHeal, runReconcileCiHealDispatch } from '../../operations/ci-heal-pr-dispatch.mjs';
import { fixLoopState, fixLoopDisposition } from '../fix-loop-ledger.mjs';
import { isPidAlive } from '../../lib/dispatch-throttle.mjs';
import { pidIdentity, pidIdentityStamp } from '../../lib/pid-alive.mjs';
import { spawnKeepAlive } from '../../lib/test-keepalive.mjs';

// Variants: null/partial stamps, legacy claims, renewed heartbeats, later launches under
// an older claim, both dispatch kinds, and the default reader rather than its injected seam.
it.each(['fix', 'ci-heal'].flatMap(kind => ['null', 'missing', 'argv-only'].map(stamp => [kind, stamp])))
('a recycled %s pid with a %s stamp neither blocks dispatch nor renews its claim', async (kind, stamp) => {
  const s = store({ kind });
  s.edit(e => { e.meta.runnerStart = null; e.meta.runnerArgv = null; });
  if (stamp === 'missing') s.edit(e => { delete e.meta.runnerStart; delete e.meta.runnerArgv; });
  if (stamp === 'argv-only') s.edit(e => { e.meta.runnerArgv = 'node'; });
  const identity = (pid, expectations) => pidIdentity(pid, { ...expectations,
    exec: () => 'S Thu Dec  3 00:12:52 2026 node unrelated-process' });
  expect(reader(s, { identity })({ repo: 'we', pr: PR })).toEqual({ live: false });
  const fix = launchIo(s, { readLiveRunner: reader(s, { identity }) });
  const heal = launchIo(s, { readLiveRunner: reader(s, { identity }), pollAttempts: () => [],
    routeHeal: () => null, sinks: { launch: vi.fn() } });
  expect(dispatchFix(planned(), fix).pr).toBe(PR);
  expect((await dispatchCiHeal(planned(), heal)).pr).toBe(PR);
  expect(fix.spawnBorrowed).toHaveBeenCalledOnce();
  expect(heal.sinks.launch).toHaveBeenCalledOnce();
  expect(sweep(s, { identity }).released).toContainEqual(expect.objectContaining({
    reason: 'runner-identity-dead (started-after-holder)',
  }));
});

it('a recycled legacy pid cannot block dispatch past the refresh ceiling', () => {
  const s = store();
  s.edit(e => { e.meta.runnerStart = null; e.meta.runnerArgv = null;
    e.meta.claimedAt = new Date(NOW - 5 * 3600_000).toISOString(); });
  const identity = (pid, expectations) => pidIdentity(pid, { ...expectations,
    exec: () => 'S Wed Dec  2 23:12:52 2026 node unrelated-process' });
  expect(reader(s, { identity })({ repo: 'we', pr: PR })).toEqual({ live: false });
  const before = s.bytes();
  expect(sweep(s, { identity }).refreshed).toEqual([]);
  expect(s.bytes()).toBe(before);
  const io = launchIo(s, { readLiveRunner: reader(s, { identity }) });
  expect(dispatchFix(planned(), io).pr).toBe(PR);
  expect(io.spawnBorrowed).toHaveBeenCalledOnce();
});

it('a late launch uses its stamp time, which heartbeats cannot move', () => {
  const s = store();
  s.edit(e => { e.meta.claimedAt = new Date(NOW - 3600_000).toISOString(); });
  expect(claims.stampBorrowedRunnerPid({ ...s.id, owner: OWNER, pid: PID,
    identityOf: () => ({ runnerStart: null, runnerArgv: null }), nowIso: new Date(NOW).toISOString() })).toBe(true);
  expect(s.read().meta.runnerStampedAt).toBe(new Date(NOW).toISOString());
  const identity = (pid, expectations) => pidIdentity(pid, { ...expectations,
    exec: () => 'S Wed Dec  2 23:12:52 2026 node actual-runner' });
  expect(reader(s, { identity })({ repo: 'we', pr: PR }).live).toBe(true);
  expect(sweep(s, { identity, nowIso: () => new Date(NOW + 3600_000).toISOString() }).refreshed).toHaveLength(1);
  expect(s.read().meta.runnerStampedAt).toBe(new Date(NOW).toISOString());
  const recycled = (pid, expectations) => pidIdentity(pid, { ...expectations,
    exec: () => 'S Wed Dec  2 23:22:52 2026 node unrelated-process' });
  expect(reader(s, { identity: recycled })({ repo: 'we', pr: PR })).toEqual({ live: false });
});

it('a new stamp for the same pid during a probe invalidates the sweep snapshot', () => {
  const s = store();
  const out = sweep(s, { identity: () => {
    expect(claims.stampBorrowedRunnerPid({ ...s.id, owner: OWNER, pid: PID,
      runnerStart: 'new-start', runnerArgv: 'node new-runner', nowIso: new Date(NOW + 1000).toISOString() })).toBe(true);
    return { alive: false, reason: 'started-after-holder' };
  } });
  expect(out.released ?? []).toEqual([]);
  expect(out.refreshed).toEqual([]);
  expect(s.read().meta).toMatchObject({ runnerPid: PID, runnerStart: 'new-start',
    runnerStampedAt: new Date(NOW + 1000).toISOString() });
});

it('a legacy exact birth stamp keeps a runner launched after claim acquisition', () => {
  const s = store();
  s.edit(e => { e.meta.claimedAt = new Date(NOW - 3600_000).toISOString();
    e.meta.runnerStart = 'Wed Dec 2 23:12:52 2026'; e.meta.runnerArgv = 'node actual-runner'; });
  const identity = (pid, expectations) => pidIdentity(pid, { ...expectations,
    exec: () => 'S Wed Dec  2 23:12:52 2026 node actual-runner' });
  expect(reader(s, { identity })({ repo: 'we', pr: PR }).live).toBe(true);
  expect(sweep(s, { identity }).refreshed).toHaveLength(1);
});

it('an unreadable identity with a null stamp retains the claim', () => {
  const s = store();
  s.edit(e => { e.meta.runnerStart = null; e.meta.runnerArgv = null; });
  const identity = (pid, expectations) => pidIdentity(pid, { ...expectations,
    exec: () => { throw Object.assign(Error('ps forbidden'), { code: 'EPERM' }); } });
  expect(reader(s, { identity })({ repo: 'we', pr: PR }).live).toBe(true);
  expect(sweep(s, { identity }).refreshed).toHaveLength(1);
});

it.each(['fix', 'ci-heal'])('default dispatch readers honor a persisted live %s runner', async kind => {
  const s = store({ kind });
  s.edit(e => { e.meta.host = hostname(); e.meta.runnerPid = process.pid;
    Object.assign(e.meta, pidIdentityStamp(process.pid));
    e.meta.claimedAt = new Date().toISOString(); });
  const before = s.bytes();
  const fix = launchIo(s), heal = launchIo(s, { pollAttempts: () => [], sinks: { launch: vi.fn() } });
  delete fix.readLiveRunner;
  delete heal.readLiveRunner;
  expect(dispatchFix(planned(), fix)).toMatchObject({ held: true, reason: 'fix-runner-live', heldBy: OWNER });
  expect(await dispatchCiHeal(planned(), heal)).toMatchObject({ held: true, reason: 'fix-runner-live', heldBy: OWNER });
  for (const io of [fix, heal]) for (const key of ['acquireClaim', 'spawnBorrowed', 'spawnAgent', 'stampRunner', 'postNotice']) {
    expect(io[key]).not.toHaveBeenCalled();
  }
  expect(heal.sinks.launch).not.toHaveBeenCalled();
  expect(s.bytes()).toBe(before);
});

// No fixture policy comes from this checkout or the operator's preferences.
vi.mock('../../lib/settings-files.mjs', async original => ({ ...await original(),
  readSettings: () => ({}), readDeclaredSettings: () => ({ settings: {}, owners: {}, duplicates: [], errors: [] }),
}));
vi.mock('../../lib/policy-cascade.mjs', async original => ({ ...await original(),
  readPlatformPreferences: () => ({ prefs: {} }),
}));

const NOW = Date.parse('2026-12-02T23:12:52Z');
const HOST = 'fixture-host';
const OWNER = `${HOST}:9999`;
const PR = 7770;
const PID = 7070;
const HEAD = '81d31fef4d2c6d70fd9306d663605f6b2868a7dd';
let root;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'one-live-runner-'));
  vi.spyOn(process, 'cwd').mockReturnValue(root);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { vi.restoreAllMocks(); rmSync(root, { recursive: true, force: true }); });

function store(over = {}) {
  const lockRoot = join(root, `claims-${over.kind ?? 'fix'}`);
  const id = { repo: 'we', pr: PR, kind: 'fix', lockRoot, ...over };
  const taken = claims.acquireFixDispatchClaim({ ...id, owner: OWNER, pid: 9999, host: HOST,
    nowMs: NOW, nowIso: new Date(NOW).toISOString() });
  expect(taken.ok).toBe(true);
  const path = join(lockDirFor(lockRoot, claims.fixDispatchResource(id)), 'lock.json');
  const read = () => claims.readFixDispatchClaim(id);
  const edit = fn => { const e = read(); fn(e); writeFileSync(path, JSON.stringify(e)); };
  edit(e => { e.meta.runnerPid = PID; e.meta.runnerStart = 'fixture-start'; e.meta.runnerArgv = 'node fixture-runner'; });
  return { id, path, read, edit, bytes: () => readFileSync(path, 'utf8') };
}
function reader(s, extra = {}) {
  return args => claims.readLiveFixRunner({ ...args, claimRoot: s.id.lockRoot, thisHost: HOST,
    alive: () => true, identity: () => ({ alive: true }), nowMs: NOW, ...extra });
}
function sweep(s, extra = {}) {
  return claims.refreshLiveFixDispatchClaims({ lockRoot: s.id.lockRoot, thisHost: HOST,
    alive: () => true, identity: () => ({ alive: true }), listAgentsAll: () => [],
    awaitingVerifyFor: null, hungInfoFor: () => null, hungThresholdMs: 30 * 60_000,
    idleRelease: { enabled: false }, prHeadFor: () => { throw Error('unexpected head read'); },
    recordEvent: vi.fn(), nowMs: NOW, nowIso: () => new Date(NOW + 1).toISOString(), ...extra });
}
function launchIo(s, extra = {}) {
  return { root, home: root, repo: 'we', claimRoot: s.id.lockRoot, claimOwner: OWNER,
    readFixClaim: () => null, readLiveRunner: reader(s),
    readBrief: () => '{{PR_NUM}} {{LANE_REF}} {{LANE}} {{SCOPE}} {{SESSION_SLUG}}',
    checkoutExists: () => true, readPackageJson: () => ({ scripts: { verify: 'verify' } }),
    executorDecision: { executor: 'codex', mode: 'direct', policyRoute: { provider: 'codex' } },
    fixSettings: { strongerModelFromRound: 0 }, loadLadder: () => null, readHistoryInputs: () => null,
    readPushHold: () => null, postNotice: vi.fn(), stampExecutor: vi.fn(),
    spawnBorrowed: vi.fn(() => `pid:${PID}`), spawnAgent: vi.fn(), stampRunner: vi.fn(),
    writeBorrowedPrompt: () => join(root, 'brief.md'), wrapFix: false,
    acquireClaim: vi.fn(() => ({ ok: true })), ...extra };
}
const planned = () => ({ pr: PR, itemNum: '580', lane: 49, laneRef: 'lane/580-repair',
  scope: ['we:scripts/fixture.mjs'], headRefOid: HEAD, labels: ['review:changes'] });
function passIo(extra = {}) {
  return { root, repo: 'we', now: NOW, clock: () => NOW, stepNow: () => NOW, stepLog: () => {},
    checkStaleness: () => ({ fresh: true, behind: 0 }),
    reconcile: () => ({ dispatch: [{ kind: 'fix', prNumber: PR, headRefName: 'lane/580-repair',
      headRefOid: HEAD, labels: ['review:changes'] }], refusals: [] }),
    findItemFn: () => ({ num: '580', scope: ['we:scripts/fixture.mjs'] }), loadItems: () => [],
    fetchItemlessDiffPaths: () => [], resolveFallbackScope: () => [], resolveCardScopeAtRef: () => [],
    pickFreeLanes: () => [49], listBuildClaims: () => [], listFixClaims: () => [],
    tryResume: vi.fn(() => ({ resumed: false })), tryResumeRound: vi.fn(() => ({ resumed: false })),
    postMark: vi.fn(), priorityShadow: null, netScope: null, prStack: null,
    readMainRedPriorityRecord: () => null, readPushHold: () => null,
    unsupportedPath: join(root, 'unsupported.json'), landingBlockedState: null,
    fixSettings: { strongerModelFromRound: 0, conflictFixExemptPerPass: 0, conflictFixesPerPass: 0 },
    dispatch: vi.fn(entry => ({ pr: entry.pr, lane: entry.lane })), ...extra };
}

describe('one liveness table', () => {
  const rows = [
    ...[0, -1, 1.5, '7', Number.MAX_SAFE_INTEGER + 1].map(pid => ({ name: `invalid pid ${pid}`, pid, row: 'R1', live: false,
      reason: `runner-pid-invalid (${pid})` })),
    { name: 'kernel gone', alive: false, row: 'R3', live: false, reason: `wrapped-runner-dead (pid ${PID} is gone)` },
    { name: 'borrowed kernel gone', alive: false, borrowed: true, row: 'R3', live: false, reason: `borrowed-runner-dead (pid ${PID} is gone)` },
    ...['gone', 'zombie', 'start-mismatch', 'argv-mismatch'].map(reason => ({ name: reason, identity: { alive: false, reason },
      row: 'R4', live: false, reason: `runner-identity-dead (${reason})` })),
    ...[true, null, 'unknown', 'throws'].map(identity => ({ name: `identity ${identity}`, identity, row: 'R5', live: true })),
    ...['other-host', undefined].flatMap(host => [
      { age: 600_000, live: true }, { age: 600_001, live: false }, { age: -1, live: true },
      { heartbeatAt: 'broken', live: false }, { heartbeatAt: undefined, live: false },
    ].map(edge => ({ name: `foreign ${host} ${JSON.stringify(edge)}`, host, ...edge, row: 'R2',
      ...(!edge.live ? { reason: `runner-ttl-expired (host ${host})` } : {}) }))),
  ];
  it.each(rows)('$name', edge => {
    const s = store();
    const rec = { pid: PID, host: HOST, runnerStart: 'fixture-start', runnerArgv: 'node fixture-runner',
      heartbeatAt: new Date(NOW).toISOString(), ttlMinutes: 10, borrowed: edge.borrowed };
    if ('pid' in edge) rec.pid = edge.pid;
    if ('host' in edge) rec.host = edge.host;
    if ('age' in edge) rec.heartbeatAt = new Date(NOW - edge.age).toISOString();
    if ('heartbeatAt' in edge) rec.heartbeatAt = edge.heartbeatAt;
    const alive = vi.fn(() => edge.alive ?? true);
    const identity = vi.fn(() => {
      if (edge.identity === 'throws') throw Error('ps unreadable');
      return typeof edge.identity === 'object' && edge.identity !== null ? edge.identity : { alive: edge.identity ?? null };
    });
    const opts = { thisHost: HOST, alive, identity, nowMs: NOW };
    expect(claims.runnerVerdict(rec, opts)).toMatchObject({ live: edge.live, row: edge.row,
      ...(edge.reason ? { reason: edge.reason } : {}) });
    expect(claims.runnerLiveness(rec, opts)).toBe(edge.live ? 'live' : 'dead');
    s.edit(e => { e.meta.runnerPid = rec.pid; e.meta.host = rec.host; e.meta.borrowed = rec.borrowed;
      // The unchanged lock parser requires a nonempty heartbeat to expose an entry. Both absent and
      // unparseable timestamps have infinite age in the table; persist that same age for the store paths.
      e.heartbeatAt = rec.heartbeatAt ?? 'missing-heartbeat'; });
    expect(reader(s, opts)({ repo: 'we', pr: PR }).live).toBe(edge.live);
    const bytes = s.bytes();
    const out = sweep(s, opts);
    // Non-integer metadata retains the existing session/TTL path; it cannot prove runner absence.
    const judged = Number.isInteger(rec.pid);
    expect(out.released ?? []).toEqual(judged && !edge.live ? [expect.objectContaining({ reason: edge.reason })] : []);
    expect(out.refreshed).toHaveLength(edge.live && rec.host === HOST ? 1 : 0);
    if (!judged || (edge.live && rec.host !== HOST)) expect(s.bytes()).toBe(bytes);
    if (edge.row === 'R1' || edge.row === 'R2') {
      expect(alive).not.toHaveBeenCalled(); expect(identity).not.toHaveBeenCalled();
    } else if (edge.row === 'R3') expect(identity).not.toHaveBeenCalled();
    else {
      expect(alive.mock.invocationCallOrder[0]).toBeLessThan(identity.mock.invocationCallOrder[0]);
      expect(identity).toHaveBeenCalledWith(PID, { expectStart: rec.runnerStart, expectArgv: rec.runnerArgv, startedBy: null });
    }
  });
});

it.each(['fix', 'ci-heal'])('readLiveFixRunner judges each stamped %s claim', kind => {
  const s = store({ kind });
  expect(reader(s)({ repo: 'we', pr: PR })).toMatchObject({ live: true, source: 'claim', kind, pid: PID, holder: OWNER, row: 'R5' });
  expect(reader(s, { alive: () => false })({ repo: 'we', pr: PR })).toEqual({ live: false });
  s.edit(e => { delete e.meta.runnerPid; });
  expect(reader(s)({ repo: 'we', pr: PR })).toEqual({ live: false });
});
it('a claude --bg claim (no runnerPid) is not judged here', () => {
  const s = store(); s.edit(e => { delete e.meta.runnerPid; });
  const alive = vi.fn(), identity = vi.fn();
  expect(reader(s, { alive, identity })({ repo: 'we', pr: PR })).toEqual({ live: false });
  expect(alive).not.toHaveBeenCalled(); expect(identity).not.toHaveBeenCalled();
});

it.each([
  ['another pid', PID + 1, HOST, false], ['unstamped', undefined, HOST, false],
  ['another host', PID, 'other-host', false], ['own stamp', PID, HOST, true],
])('a run releases only its own stamp: %s', (_name, pid, host, released) => {
  const s = store(); s.edit(e => { e.meta.runnerPid = pid; e.meta.host = host; });
  const before = s.bytes();
  const result = claims.releaseSessionFixDispatchClaims({ ...s.id, who: 'fix-7770', runnerPid: PID, host: HOST });
  expect(result.released).toHaveLength(released ? 1 : 0);
  if (!released) { expect(result.skipped).toContainEqual({ kind: 'fix', reason: 'runner-mismatch' }); expect(s.bytes()).toBe(before); }
  else expect(s.read()).toBeNull();
});
it('without a runnerPid argument release by session is unchanged', () => {
  const s = store();
  expect(claims.releaseSessionFixDispatchClaims({ ...s.id, who: 'fix-7770' }).released).toHaveLength(1);
});
it('a rewrite between read and rename is not deleted', () => {
  const s = store(); let rewritten;
  const result = claims.releaseSessionFixDispatchClaims({ ...s.id, who: 'fix-7770', runnerPid: PID, host: HOST,
    fsDeps: { rename: (from, to) => {
      if (from === lockDirFor(s.id.lockRoot, claims.fixDispatchResource(s.id))) {
        s.edit(e => { e.heartbeatAt = new Date(NOW + 1000).toISOString(); }); rewritten = s.bytes();
      }
      renameSync(from, to);
    } } });
  expect(result.released).toEqual([]); expect(s.bytes()).toBe(rewritten);
  expect(sweep(s, { alive: () => false }).released).toEqual([expect.objectContaining({ reason: `wrapped-runner-dead (pid ${PID} is gone)` })]);
});
it('nothing can re-stamp a claim while its releasing runner lives', async () => {
  const s = store(); const fix = launchIo(s), heal = launchIo(s, { pollAttempts: () => [], sinks: { launch: vi.fn() } });
  let fixResult, healResult;
  const out = claims.releaseSessionFixDispatchClaims({ ...s.id, who: 'fix-7770', runnerPid: PID, host: HOST,
    fsDeps: { rename: (from, to) => {
      fixResult = dispatchFix(planned(), fix);
      // dispatchCiHeal performs its admission reads synchronously before returning the promise.
      healResult = dispatchCiHeal(planned(), heal);
      renameSync(from, to);
    } } });
  expect(fixResult).toMatchObject({ held: true, reason: 'fix-runner-live' });
  expect(await healResult).toMatchObject({ held: true, reason: 'fix-runner-live' });
  for (const io of [fix, heal]) for (const key of ['acquireClaim', 'spawnBorrowed', 'stampRunner']) expect(io[key]).not.toHaveBeenCalled();
  expect(heal.sinks.launch).not.toHaveBeenCalled(); expect(out.released).toHaveLength(1); expect(s.read()).toBeNull();
});
it.each(['fix', 'ci-heal'])('dispatchFix holds while the stamped %s runner lives', kind => {
  const s = store({ kind }), io = launchIo(s), before = s.bytes();
  expect(dispatchFix(planned(), io)).toMatchObject({ held: true, reason: 'fix-runner-live', heldBy: OWNER });
  for (const key of ['acquireClaim', 'spawnBorrowed', 'stampRunner', 'postNotice']) expect(io[key]).not.toHaveBeenCalled();
  expect(s.bytes()).toBe(before);
});
it('the fix pass refuses before throttle, borrow, resume and lane pop', () => {
  const s = store(), lanes = [49];
  const io = passIo({ readLiveRunner: reader(s), pickFreeLanes: () => lanes,
    dispatchThrottle: { tryAdmit: vi.fn(() => ({ admit: true })) },
    borrowGate: { consider: vi.fn(), clear: vi.fn() }, queueAdmission: { tryAdmit: vi.fn(() => ({ admit: true })) } });
  expect(runReconcileFixDispatch(io).refusals).toContainEqual(expect.objectContaining({ pr: PR, kind: 'fix-runner-live' }));
  for (const fn of [io.dispatchThrottle.tryAdmit, io.borrowGate.consider, io.borrowGate.clear,
    io.queueAdmission.tryAdmit, io.tryResume, io.tryResumeRound, io.dispatch]) expect(fn).not.toHaveBeenCalled();
  expect(lanes).toEqual([49]);
  expect(runReconcileFixDispatch({ ...io, readLiveRunner: reader(s, { alive: () => false }) }).dispatched).toHaveLength(1);
});

it('seven planned passes, one launch', () => {
  const s = store(); s.edit(e => { delete e.meta.runnerPid; });
  const spawnBorrowed = vi.fn(() => `pid:${PID}`);
  const instants = ['22:39:39', '22:44:28', '22:50:30', '22:56:33', '23:02:30', '23:07:48', '23:12:52'];
  for (const [i, instant] of instants.entries()) {
    const nowMs = Date.parse(`2026-12-02T${instant}Z`), readLiveRunner = reader(s, { nowMs });
    const launch = launchIo(s, { readLiveRunner, spawnBorrowed,
      acquireClaim: args => claims.acquireFixDispatchClaim({ ...args, pid: 9999, host: HOST, nowMs }),
      stampRunner: args => claims.stampBorrowedRunnerPid({ ...args, runnerStart: 'fixture-start', runnerArgv: 'node fixture-runner',
        nowIso: new Date(nowMs).toISOString() }) });
    const result = runReconcileFixDispatch(passIo({ now: nowMs, readLiveRunner,
      dispatch: entry => dispatchFix(entry, launch) }));
    expect(result.dispatched).toHaveLength(i === 0 ? 1 : 0);
    if (i > 0) expect(result.refusals).toContainEqual(expect.objectContaining({ kind: 'fix-runner-live' }));
    expect(s.read().meta.runnerPid).toBe(PID);
  }
  expect(spawnBorrowed).toHaveBeenCalledOnce();
});
it('a crashed runner frees the PR on the next pass', () => {
  const s = store(), identity = vi.fn(() => ({ alive: true })), readLiveRunner = reader(s, { identity });
  const io = passIo({ readLiveRunner });
  expect(runReconcileFixDispatch(io).dispatched).toEqual([]);
  identity.mockReturnValue({ alive: false, reason: 'gone' });
  expect(runReconcileFixDispatch(io).dispatched).toHaveLength(1);
});
it('a runner stamped on another host is not judged by this host\'s pid table', () => {
  const s = store(); s.edit(e => { e.meta.host = 'other-host'; });
  const alive = vi.fn(() => false), identity = vi.fn(() => ({ alive: null }));
  const bytes = s.bytes();
  expect(sweep(s, { alive, identity }).refreshed).toEqual([]); expect(s.bytes()).toBe(bytes);
  const io = passIo({ readLiveRunner: reader(s, { alive, identity }) });
  expect(runReconcileFixDispatch(io).refusals).toContainEqual(expect.objectContaining({ kind: 'fix-runner-live' }));
  expect(alive).not.toHaveBeenCalled(); expect(identity).not.toHaveBeenCalled();
  expect(sweep(s, { alive, identity, nowMs: NOW + 600_001 }).released).toEqual([
    expect.objectContaining({ reason: 'runner-ttl-expired (host other-host)' })]);
  expect(runReconcileFixDispatch(io).dispatched).toHaveLength(1);
});
it.each([true, false])('a kept claim past the 4-hour ceiling still recovers (live=%s)', live => {
  const s = store(); s.edit(e => { e.meta.claimedAt = new Date(NOW - 5 * 3600_000).toISOString(); });
  const bytes = s.bytes();
  expect(sweep(s, { alive: () => live }).released ?? []).toEqual([]); expect(s.bytes()).toBe(bytes);
  expect(reader(s, { alive: () => live })({ repo: 'we', pr: PR }).live).toBe(live);
  if (live) return;
  const options = { ...s.id, owner: OWNER, pid: 9999, host: HOST, nowMs: NOW };
  expect(claims.acquireFixDispatchClaim({ ...options, owner: 'other:1' }).ok).toBe(false);
  const io = launchIo(s, { readLiveRunner: reader(s, { alive: () => false }),
    acquireClaim: vi.fn(args => claims.acquireFixDispatchClaim({ ...options, ...args })) });
  expect(dispatchFix(planned(), io).pr).toBe(PR); expect(io.spawnBorrowed).toHaveBeenCalledOnce();
  expect(io.acquireClaim.mock.results[0].value.reason).toBe('own');
  expect(claims.acquireFixDispatchClaim({ ...options, owner: 'other:1', nowMs: NOW + 600_001 }).reason).toBe('lease-expired');
});

it.each(['retry expiry', 'park', 'rearm', 'dispatch'])('repeated ci-heal passes while a runner lives touch nothing: %s', async next => {
  const s = store(), lanes = [49];
  const rows = Array.from({ length: next === 'park' ? 5 : next === 'rearm' ? 3 : 0 }, (_, i) => ({
    v: 1, repo: 'we', pr: PR, head: HEAD, kind: 'ci-heal', session: `ci-heal-7770-${i}`, build: 'old-fixture',
    at: new Date(NOW - (i + 1) * 60_000).toISOString(),
  }));
  const config = { maxSessions: 3, windowHours: 6, hold: true, rearmAfterMinutes: 120, redMainDiscount: 'off' };
  const fixLoop = { readRows: () => rows, readSessionLog: () => '', append: vi.fn(row => rows.push(row)),
    killed: () => false, currentBuild: () => 'fixture' };
  const counters = Object.fromEntries(['expireLost', 'salvage', 'postParkComment'].map(k => [k, vi.fn()]));
  counters.dispatch = vi.fn(entry => dispatchCiHeal(entry, launchIo(s, { pollAttempts: () => [], sinks: { launch: vi.fn() } })));
  const timeoutHold = vi.fn(() => next === 'retry expiry' ? { reason: 'retry-outcome-pending' } : null);
  const dispatchThrottle = { tryAdmit: vi.fn(() => ({ admit: true })) }, ciHealReserve = { tryAdmit: vi.fn() };
  const queueAdmission = { tryAdmit: vi.fn(() => ({ admit: true })) };
  const id = { rows, repo: 'we', pr: PR, head: HEAD, now: NOW, config };
  expect(fixLoopDisposition({ ...id, build: 'fixture' }).action).toBe(next === 'retry expiry' ? 'dispatch' : next);
  const before = fixLoopState(id).count;
  for (let i = 0; i < 3; i++) {
    const result = await runReconcileCiHealDispatch({ root, repo: 'we', now: () => NOW,
      checkStaleness: () => ({ fresh: true, behind: 0 }),
      reconcile: () => ({ dispatch: [{ kind: 'ci-heal', prNumber: PR, admission: { admitted: true },
        headRefName: 'lane/580-repair', headRefOid: HEAD }], refusals: [] }),
      readLiveRunner: reader(s), pickFreeLanes: () => lanes, unsupportedPath: join(root, 'unsupported.json'),
      flushOwed: () => ({}), pollAttempts: () => [], flushTimeouts: () => [], timeoutHold,
      resolveWorkUnit: () => ({ itemNum: '580', scope: ['we:scripts/fixture.mjs'] }), loadItems: () => [],
      dispatchThrottle, ciHealReserve, queueAdmission, fixLoop, fixConfig: config, currentBuild: () => 'fixture', ...counters });
    expect(result.refusals).toContainEqual(expect.objectContaining({ pr: PR, kind: 'fix-runner-live' }));
  }
  for (const fn of [...Object.values(counters), timeoutHold, dispatchThrottle.tryAdmit, ciHealReserve.tryAdmit,
    queueAdmission.tryAdmit, fixLoop.append]) expect(fn).not.toHaveBeenCalled();
  expect(lanes).toEqual([49]); expect(fixLoopState(id).count).toBe(before);
});

it('a real child runner blocks dispatch until it dies', async () => {
  const child = spawnKeepAlive({ anchorPid: process.pid, maxLifetimeMs: 60_000,
    postlude: 'process.stdout.write("ready\\n");', cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
  const exit = once(child, 'exit');
  onTestFinished(async () => { if (child.exitCode === null && child.signalCode === null) child.kill(); await exit; });
  await once(child.stdout, 'data');
  const s = store({ pr: 999001 });
  // Only the fixture child's pid is observable here. The ps port is injected: sandboxed hosts may forbid ps.
  // Kernel liveness is real, and the real identity parser checks this child's known start/argv stamp.
  const ownPs = (cmd, args) => {
    expect(cmd).toBe('ps'); expect(args.slice(0, 2)).toEqual(['-p', String(child.pid)]);
    if (!isPidAlive(child.pid)) throw Object.assign(Error('gone'), { status: 1 });
    return `S Wed Dec  2 23:12:52 2026 ${child.spawnargs.join(' ').replace(/\s+/g, ' ')}`;
  };
  const stamp = pidIdentityStamp(child.pid, ownPs);
  expect(stamp.runnerArgv).toContain('we-keepalive');
  s.edit(e => { e.meta.host = hostname(); e.meta.runnerPid = child.pid; Object.assign(e.meta, stamp); });
  const readLiveRunner = reader(s, { thisHost: hostname(), alive: isPidAlive,
    identity: (pid, expectations) => pidIdentity(pid, { ...expectations, exec: ownPs }) });
  const io = launchIo(s, { readLiveRunner }), entry = { ...planned(), pr: 999001 };
  expect(readLiveRunner({ repo: 'we', pr: 999001 }).live).toBe(true);
  expect(dispatchFix(entry, io)).toMatchObject({ held: true, reason: 'fix-runner-live' });
  expect(io.spawnBorrowed).not.toHaveBeenCalled();
  console.log(`L0: child ${child.pid}: fix-runner-live, zero spawns`);
  child.kill(); await exit;
  expect(readLiveRunner({ repo: 'we', pr: 999001 })).toEqual({ live: false });
  expect(dispatchFix(entry, io).pr).toBe(999001); expect(io.spawnBorrowed).toHaveBeenCalledOnce();
  console.log(`L0: child ${child.pid} exited: one launch`);
}, 10_000);
