/**
 * The owner check stands at every entrance: the stack carry, red-team recovery, the stand-down answer, both review
 * entry points, the seat workers, stored repair waits, the list read, the stuck watch and the bounded owner read.
 * Every account below is made up except our App's published number, and every test names its own owner facts.
 */
import { describe, it, expect, vi } from 'vitest';
import { mkdtempSync, mkdirSync, rmSync, existsSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runAwaitVerifyPass, runSalvagePhase, defaultAwaitVerifyIo } from '../../conveyor/await-verify-pass.mjs';
import { readAwaitVerifyRecord, writeAwaitVerifyRecord } from '../../conveyor/await-verify.mjs';
import { runSlotAwareAwaitPass } from '../../conveyor/await-verify-loop.mjs';
import { settleSpeculativeRedTeam } from '../review-job.mjs';
import { runWithRedTeamQueue } from '../../lib/red-team-dispatch-queue.mjs';
import { runRedTeamOnSkip, ownRequestsOnly } from '../../lib/review-red-team-on-skip.mjs';
import { runBacklogOnlyPrep } from '../../lib/red-team-backlog-only.mjs';
import { runReconcilePass, defaultReadPrs } from '../../conveyor/reconcile-pass.mjs';
import { runOperationCli } from '../cli-adapter.mjs';
import { runExtraSeatsCli, finishExtraSeats, recordDiscardedSeats, redTeamReadFingerprint } from '../review-extra-seats.mjs';
import { writeOpenPrSnapshot } from '../../conveyor/open-pr-snapshot.mjs';
import { watchStuckPrs } from '../../conveyor/stuck-pr-watch.mjs';
import { createLiveOwnerWatchIo } from '../../conveyor/pr-live-owner-watch-io.mjs';

// This suite is about the real answers, not the fixture ones from the test setup.
vi.unmock('../../lib/our-account.mjs');
vi.unmock('../../lib/request-owner-io.mjs');

const SLUG = 'web-everything/web-everything';
const HEAD = 'a'.repeat(40);
const OURS = { id: 332649731, type: 'Bot' };
const OTHER = { id: 1, type: 'User' };

describe('red-team recovery', () => {
  const row = (number, requestOwner) => ({ number, headRefOid: HEAD, state: 'OPEN', requestOwner, reviews: [], comments: [],
    labels: ['review:prep', 'red-team:pending'], netFiles: { ok: true, files: ['backlog/x.md'] } });

  it.each(['not-ours', 'unknown'])('a %s request reaches neither settlement nor publishing', (owner) => {
    const readHeadFiles = vi.fn(() => ({ ok: true, files: ['backlog/x.md'] }));
    const readComments = vi.fn(() => []);
    const publishCheck = vi.fn(() => ({ ok: true }));
    const lines = [];
    const out = runRedTeamOnSkip({ repo: SLUG, env: {}, plan: { refusals: [{ kind: 'already-reviewed-head', prNumber: 5, headSha: HEAD }] },
      rawPrs: [row(5, owner)], capacity: { lanes: 1 }, readComments, readHeadFiles, publishCheck, log: l => lines.push(l) });
    expect(out.rows).toEqual([]);
    expect(readComments).not.toHaveBeenCalled();
    expect(publishCheck).not.toHaveBeenCalled();
    expect(lines.filter(l => l.includes('recovery not run'))).toHaveLength(1);
  });

  it('leaves our own rows and plan exactly as they were', () => {
    const plan = { refusals: [] }, rawPrs = [row(5, 'ours'), { number: 6, author: OURS, isCrossRepository: false }];
    const out = ownRequestsOnly({ repo: SLUG, plan, rawPrs });
    expect(out.plan).toBe(plan);
    expect(out.rawPrs).toBe(rawPrs);
  });

  it.each(['not-ours', 'unknown'])('asks again right before writing; %s writes nothing', (owner) => {
    const publishCheck = vi.fn(() => ({ ok: true })), post = vi.fn(), syncLabels = vi.fn(), readOwner = vi.fn(() => owner);
    const rows = runBacklogOnlyPrep({ repo: SLUG, enabled: true, rawPrs: [row(5, 'ours')], readComments: () => [],
      readHeadFiles: () => ({ ok: true, files: ['backlog/x.md'] }), readLive: () => ({ headRefOid: HEAD, labels: ['review:prep', 'red-team:pending'] }),
      publishCheck, sealRefusal: () => null, post, syncLabels, readOwner });
    expect(readOwner).toHaveBeenCalledWith({ pr: 5, repo: SLUG });
    expect(rows[0].action).toBe('skip');
    expect(publishCheck).not.toHaveBeenCalled();
    expect(post).not.toHaveBeenCalled();
    expect(syncLabels).not.toHaveBeenCalled();
  });
});

describe('stand-down answer', () => {
  it('is offered only to a confirmed own request; the others stay in the list and are still refused', () => {
    const pr = (number, requestOwner) => ({ number, requestOwner, headRefName: `lane/x-${number}`, headRefOid: HEAD,
      labels: [], comments: [], statusCheckRollup: [] });
    const offered = [];
    const out = runReconcilePass({ repo: 'we', readPrs: () => [pr(1, 'ours'), pr(2, 'not-ours'), pr(3, 'unknown')],
      allowStandDownAutoProceed: true, enrichStandDownAutoProceed: (prs) => { offered.push(...prs.map(p => p.number)); return prs; },
      publishNeedsYou: () => {}, readAgents: () => [], enrich: a => a, readRequiredChecks: () => ({ checks: [], source: 'test' }),
      readChecks: () => [], resolveMainSha: () => null, enrichMainRed: prs => ({ prs, mainRedWindows: [], mainLatestCheckRuns: [] }),
      stepLog: () => {} });
    expect(offered).toEqual([1]);
    expect(out.refusals.filter(r => r.kind === 'not-our-request').map(r => r.prNumber)).toEqual([2, 3]);
  });
});

describe('review-pr through the operation runner', () => {
  const declaration = { name: 'review-pr', input: { pr: { type: 'number' }, repo: { type: 'string' } }, steps: [{ name: 'post', step: { kind: 'effect' } }] };
  it.each(['not-ours', 'unknown'])('a %s request starts no run and writes none, resumed or new', async (owner) => {
    const store = { write: vi.fn(), read: vi.fn(() => ({ id: 'r1', op: 'review-pr', input: { pr: 12, repo: SLUG } })) };
    const readOwner = vi.fn(() => owner);
    for (const argv of [['--pr=12', `--repo=${SLUG}`], ['--resume=r1']]) {
      const out = await runOperationCli({ declaration, argv, store, registry: {}, sinks: {}, newRunId: () => 'r2', readOwner });
      expect(out).toMatchObject({ code: 2, stopped: 'refused' });
      expect(out.lines.join('\n')).toContain('review-pr not started');
    }
    expect(readOwner.mock.calls.map(([a]) => [a.pr, a.repo])).toEqual([[12, SLUG], [12, SLUG]]);
    expect(store.write).not.toHaveBeenCalled();
  });
});

describe('seat workers', () => {
  const quiet = async (fn) => {
    const out = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const err = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    try { await fn(); return out.mock.calls.map(([s]) => String(s)).join(''); }
    finally { out.mockRestore(); err.mockRestore(); }
  };
  const SUBS = ['run', 'red-team', 'red-team-speculate', 'seats-speculate', 'seats-finish', 'red-team-finish', 'red-team-replay'];
  it.each(SUBS.flatMap(sub => [[sub, 'not-ours'], [sub, 'unknown']]))(
    '%s starts nothing when the answer is %s', async (sub, owner) => {
      const dir = mkdtempSync(join(tmpdir(), 'seat-owner-'));
      try {
        const out = join(dir, 'out.json'), readOwner = vi.fn(() => owner);
        const touched = new Proxy({}, { get: () => { throw new Error('a seat effect was reached'); } });
        const printed = await quiet(() => runExtraSeatsCli([sub, '--pr=12', `--repo=${SLUG}`, `--lane=${dir}`, `--loop-json=${out}`,
          `--read-sink=${join(dir, 'sink')}`, `--out=${out}`, `--pass=${out}`], { readOwner, seatsIo: touched, redTeamIo: touched }));
        const answer = JSON.parse(printed);
        expect(answer).toMatchObject({ status: 'skipped' });
        // Only an unread answer is put back for the next pass.
        expect(answer.deferredByGuard === true).toBe(owner === 'unknown');
        expect(readOwner).toHaveBeenCalledWith({ pr: 12, repo: SLUG });
        expect(existsSync(out)).toBe(sub.endsWith('-speculate'));
      } finally { rmSync(dir, { recursive: true, force: true }); }
    });
});

describe('stored repair waits', () => {
  const NOW = Date.parse('2026-12-28T12:00:00Z');
  const record = (over = {}) => ({ v: 1, sessionId: 's-1', who: 'fix-12', repo: SLUG, pr: 12, sha: HEAD, attempt: 1,
    requestedAt: new Date(NOW - 1000).toISOString(), lane: '/lanes/lane-5', ref: 'lane/x-12', kind: 'fix', ...over });
  function waits(first, { status = 'green', policy = null } = {}) {
    const store = new Map([[first.sessionId, first]]);
    const calls = { push: [], resume: [] };
    const io = {
      pushPolicy: () => policy,
      listRecords: () => [...store].map(([key, value]) => ({ key, record: value })),
      writeRecord: (value) => { store.set(value.sessionId, value); return { ok: true }; },
      clearRecord: (key) => { store.delete(key); },
      laneState: () => ({ head: HEAD, dirty: false, treeHash: 'f'.repeat(64) }),
      readMarker: () => ({ sha: HEAD, status, startedAt: new Date(NOW - 1000).toISOString(), treeHash: 'f'.repeat(64),
        exitCode: status === 'green' ? 0 : status === 'red' ? 1 : null }),
      rerequest: () => ({ ok: true }),
      push: (a) => { calls.push.push(a); return { ok: true }; },
      listSessions: () => [{ sessionId: 's-1', name: 'fix-12', state: 'done' }],
      resume: (a) => { calls.resume.push(a); return { resumed: true }; },
    };
    const pass = (readOwner) => runAwaitVerifyPass({ io, nowMs: NOW, ttlMs: 150 * 60_000, readOwner, loggedPolicyLine: { value: null } });
    return { store, calls, pass };
  }
  const ON = { pushBeforeGate: true, source: 'standard', invalid: [] };
  const CASES = [['a green wait', {}], ['a red wait', { status: 'red' }], ['an early push', { status: 'running', policy: ON }]];

  it.each(CASES)('%s that is not ours is cleared, with no push and no resume', async (_name, setup) => {
    const h = waits(record(), setup), readOwner = vi.fn(() => 'not-ours');
    const first = await h.pass(readOwner);
    await h.pass(readOwner);
    expect(h.calls).toEqual({ push: [], resume: [] });
    expect(h.store.size).toBe(0);
    expect(readOwner).toHaveBeenCalledTimes(1);
    expect(readOwner).toHaveBeenCalledWith({ pr: 12, repo: SLUG });
    expect(JSON.stringify(first.rows)).toContain('not-our-request');
  });

  it.each(CASES)('%s whose owner could not be read is kept, counts nothing, and is asked again', async (_name, setup) => {
    const h = waits(record({ resumeFailures: 1 }), setup), readOwner = vi.fn(() => 'unknown');
    for (const asked of [1, 2]) {
      const out = await h.pass(readOwner);
      expect(readOwner).toHaveBeenCalledTimes(asked);
      expect(h.calls).toEqual({ push: [], resume: [] });
      expect(h.store.get('s-1')).toMatchObject({ resumeFailures: 1 });
      expect(h.store.get('s-1').pushRetries).toBeUndefined();
      expect(h.store.get('s-1').earlyPush).toBeUndefined();
      expect(JSON.stringify(out.rows)).toContain('owner-unread');
    }
  });

  it.each([['a green wait', {}, 1, 1], ['a red wait', { status: 'red' }, 0, 1], ['an early push', { status: 'running', policy: ON }, 1, 0]])(
    '%s of ours goes on, asked once', async (_name, setup, pushes, resumes) => {
      const h = waits(record(), setup), readOwner = vi.fn(() => 'ours');
      await h.pass(readOwner);
      expect([h.calls.push.length, h.calls.resume.length]).toEqual([pushes, resumes]);
      expect(readOwner).toHaveBeenCalledTimes(1);
    });

  it.each(['delivery', 'prepare'])('a %s wait has no request, so nothing is asked', async (kind) => {
    const h = waits(record({ kind, pr: undefined, item: 42 })), readOwner = vi.fn(() => 'unknown');
    await h.pass(readOwner);
    expect(readOwner).not.toHaveBeenCalled();
    expect(h.calls.resume).toHaveLength(1);
  });
});

describe('a restart with only a saved push due', () => {
  const NOW = Date.parse('2026-12-28T12:00:00Z');
  const saved = () => ({ v: 1, repo: SLUG, pr: 12, ref: 'lane/x-12', sha: HEAD, who: 'fix-12', attempts: 0,
    savedAt: new Date(NOW - 60_000).toISOString(), nextAttemptAt: new Date(NOW - 1000).toISOString(), lastReason: 'x' });
  function restart() {
    const store = new Map([['k', saved()]]);
    const salvagePush = vi.fn(() => ({ ok: true }));
    const io = { listRecords: () => [], listSalvage: () => [...store].map(([key, record]) => ({ key, record })),
      writeSalvage: (record) => { store.set('k', record); return { ok: true }; }, clearSalvage: (key) => { store.delete(key); }, salvagePush };
    const pass = (readOwner) => runAwaitVerifyPass({ io, nowMs: NOW, readOwner, loggedPolicyLine: { value: null } });
    return { store, salvagePush, pass };
  }

  it('that is not ours is dropped, with no push', async () => {
    const h = restart(), readOwner = vi.fn(() => 'not-ours');
    const out = await h.pass(readOwner);
    expect(readOwner).toHaveBeenCalledWith({ pr: 12, repo: SLUG });
    expect(h.salvagePush).not.toHaveBeenCalled();
    expect(h.store.size).toBe(0);
    expect(JSON.stringify(out.rows)).toContain('not-our-request');
  });

  it('whose owner could not be read is kept, with no push and no attempt counted', async () => {
    const h = restart(), readOwner = vi.fn(() => 'unknown');
    const out = await h.pass(readOwner);
    await h.pass(readOwner);
    expect(readOwner).toHaveBeenCalledTimes(2);
    expect(h.salvagePush).not.toHaveBeenCalled();
    expect(h.store.get('k')).toEqual(saved());
    expect(JSON.stringify(out.rows)).toContain('owner-unread');
  });

  it('of ours is pushed', async () => {
    const h = restart();
    await h.pass(() => 'ours');
    expect(h.salvagePush).toHaveBeenCalledTimes(1);
  });

  it('is asked for when the caller hands in no reader', async () => {
    const h = restart(), readOwner = vi.fn(() => 'unknown');
    runSalvagePhase({ io: { listSalvage: () => [...h.store].map(([key, record]) => ({ key, record })), readOwner,
      writeSalvage: () => ({ ok: true }), clearSalvage: () => {}, salvagePush: h.salvagePush }, nowMs: NOW });
    expect(readOwner).toHaveBeenCalledTimes(1);
    expect(h.salvagePush).not.toHaveBeenCalled();
  });
});

describe('a stored wait that is not ours', () => {
  const NOW = Date.parse('2026-12-28T12:00:00Z');
  const record = () => ({ v: 1, sessionId: 's-1', who: 'fix-12', repo: SLUG, pr: 12, sha: HEAD, attempt: 1,
    requestedAt: new Date(NOW - 1000).toISOString(), lane: '/lanes/lane-5', ref: 'lane/x-12', kind: 'fix' });
  const newer = () => ({ ...record(), requestedAt: new Date(NOW).toISOString() });
  async function run({ remark, status = 'green' }) {
    let current = record();
    const clearRecord = vi.fn(), clearLaneRecordIf = vi.fn(), rerequest = vi.fn(() => ({ ok: true }));
    const writeRecord = vi.fn((value) => { current = value; return { ok: true }; });
    const io = {
      listRecords: () => [{ key: 's-1', record: current }],
      writeRecord,
      clearRecord, clearLaneRecordIf,
      clearStoredRecordIf: (_key, expected) => {
        if (JSON.stringify(expected) !== JSON.stringify(current)) return { cleared: false };
        current = null; return { cleared: true };
      },
      laneState: () => ({ head: HEAD, dirty: false, treeHash: 'f'.repeat(64) }),
      readMarker: () => ({ sha: HEAD, status, startedAt: new Date(NOW - 1000).toISOString(), treeHash: 'f'.repeat(64), exitCode: status === 'red' ? 1 : 0 }),
      rerequest, push: vi.fn(), listSessions: () => [{ sessionId: 's-1', name: 'fix-12', state: 'done' }], resume: vi.fn(),
    };
    const readOwner = () => { if (remark) current = newer(); return 'not-ours'; };
    await runAwaitVerifyPass({ io, nowMs: NOW, ttlMs: 150 * 60_000, readOwner, loggedPolicyLine: { value: null }, resumedUnclearable: new Set() });
    return { current, clearRecord, clearLaneRecordIf, writeRecord };
  }

  it('is removed only as it was read, the lane copy with it', async () => {
    const h = await run({ remark: false });
    expect(h.current).toBeNull();
    expect(h.clearLaneRecordIf).toHaveBeenCalledWith(record());
    expect(h.clearRecord).not.toHaveBeenCalled();
  });

  it('leaves a newer one, marked while the owner was read', async () => {
    const h = await run({ remark: true });
    expect(h.current).toEqual(newer());
    expect(h.clearLaneRecordIf).not.toHaveBeenCalled();
    expect(h.clearRecord).not.toHaveBeenCalled();
  });

  it('is removed in one pass after a red verdict saves pendingResume', async () => {
    const h = await run({ remark: false, status: 'red' });
    expect(h.writeRecord).toHaveBeenCalledTimes(1);
    const saved = h.writeRecord.mock.calls[0][0];
    expect(saved).toMatchObject({ pendingResume: { kind: 'red' } });
    expect(h.current).toBeNull();
    expect(h.clearLaneRecordIf).toHaveBeenCalledWith(saved);
    expect(h.clearRecord).not.toHaveBeenCalled();
  });
});

describe('the lane copy of a wait', () => {
  it('goes only while it is the record given', async () => {
    const pool = mkdtempSync(join(tmpdir(), 'lane-copy-'));
    try {
      const lane = join(pool, 'lane-5');
      mkdirSync(join(lane, '.git'), { recursive: true });
      const given = { v: 1, sessionId: 's-1', who: 'fix-12', repo: SLUG, pr: 12, sha: HEAD, attempt: 1,
        requestedAt: '2026-12-28T12:00:00.000Z', lane, ref: 'lane/x-12', kind: 'fix' };
      const io = await defaultAwaitVerifyIo({ dispatchIo: {}, stopSessionFn: () => {}, pushRefusalFn: () => ({}), readClaimFn: () => null, poolRoot: pool });
      expect(writeAwaitVerifyRecord({ cwd: lane, record: { ...given, requestedAt: '2026-12-28T12:00:01.000Z' } }).ok).toBe(true);
      io.clearLaneRecordIf(given);
      expect(readAwaitVerifyRecord(lane)).not.toBeNull();
      writeAwaitVerifyRecord({ cwd: lane, record: given });
      io.clearLaneRecordIf({ ...given, previousCi: { firstHeldAt: 1 } });
      expect(readAwaitVerifyRecord(lane)).toBeNull();
    } finally { rmSync(pool, { recursive: true, force: true }); }
  });
});

describe('a verify re-run', () => {
  const NOW = Date.parse('2026-12-28T12:00:00Z');
  const CASES = [
    { action: 'rerequest', saved: {}, marker: null },
    { action: 'load-rerun', saved: { loadRetry: { attempts: 0, waiting: true, since: new Date(NOW - 1000).toISOString() } },
      marker: { status: 'red', exitCode: 1, redCause: 'test-timeout', failureDetails: {
        tests: [{ file: 'a.test.mjs', name: 'slow', timeout: true }], summary: 'Error: Test timed out in 15000ms.', truncated: false,
      } } },
    { action: 'infra-fresh-verify', saved: { retries: 2, infraRetry: { attempts: 3 } }, marker: { status: 'infrastructure-failure' } },
    { action: 'infra-retry', saved: { retries: 2, infraRetry: { attempts: 1, scheduled: true, nextAttemptAt: new Date(NOW - 1).toISOString() } },
      marker: { status: 'infrastructure-failure' } },
  ];
  async function rerun({ saved, marker }, owner) {
    let current = { v: 1, sessionId: 's-1', who: 'fix-12', repo: SLUG, pr: 12, sha: HEAD, attempt: 1,
      requestedAt: new Date(NOW - 1000).toISOString(), lane: '/lanes/lane-5', ref: 'lane/x-12', kind: 'fix', ...structuredClone(saved) };
    const initial = structuredClone(current);
    const rerequest = vi.fn(() => ({ ok: true })), writeRecord = vi.fn(value => { current = value; return { ok: true }; });
    const readOwner = vi.fn(() => owner);
    const io = { listRecords: () => [{ key: 's-1', record: current }], writeRecord, clearRecord: () => { current = null; }, rerequest,
      laneState: () => ({ head: HEAD, dirty: false, treeHash: 'f'.repeat(64) }), loadHigh: () => false,
      readMarker: () => marker && ({ sha: HEAD, startedAt: new Date(NOW - 1000).toISOString(), treeHash: 'f'.repeat(64), ...marker }),
      listSessions: () => [] };
    const out = await runAwaitVerifyPass({ io, nowMs: NOW, ttlMs: 150 * 60_000, readOwner, loggedPolicyLine: { value: null },
      retryPolicy: { value: { infraRetry: { maxAttempts: 3, backoffMinutes: 15 }, loadRetry: { maxAttempts: 3 } }, sources: {} } });
    return { out, rerequest, writeRecord, readOwner, current, initial };
  }
  it.each(CASES.flatMap(test => ['not-ours', 'unknown'].map(owner => ({ ...test, owner }))))(
    '$action is not asked for a $owner request, and nothing is counted', async (test) => {
      const h = await rerun(test, test.owner);
      expect(h.out.rows[0].action).toBe(test.action);
      expect(h.out.rows[0].result).toContain(test.owner === 'unknown' ? 'owner-unread' : 'not-our-request');
      expect(h.readOwner).toHaveBeenCalledTimes(1);
      expect(h.readOwner).toHaveBeenCalledWith({ pr: 12, repo: SLUG });
      expect(h.rerequest).not.toHaveBeenCalled();
      expect(h.writeRecord).not.toHaveBeenCalled();
      expect(h.current).toEqual(test.owner === 'unknown' ? h.initial : null);
    });
  it.each(CASES)('$action is requested once for our request', async (test) => {
    const h = await rerun(test, 'ours');
    expect(h.out.rows[0].action).toBe(test.action);
    expect(h.readOwner).toHaveBeenCalledTimes(1);
    expect(h.readOwner).toHaveBeenCalledWith({ pr: 12, repo: SLUG });
    expect(h.rerequest).toHaveBeenCalledTimes(1);
    expect(h.rerequest).toHaveBeenCalledWith('/lanes/lane-5');
    expect(h.writeRecord).toHaveBeenCalledTimes(1);
  });
});

describe('slot admission', () => {
  const NOW = Date.parse('2026-12-28T12:00:00Z');
  const owed = (key, pr, age) => ({ v: 1, sessionId: key, who: `fix-${pr}`, repo: SLUG, pr, sha: HEAD, kind: 'fix', lane: `/lanes/lane-${pr}`,
    requestedAt: new Date(NOW - age).toISOString(), pendingResume: { kind: 'red' } });
  it('shares one owner answer across both phases and admission', async () => {
    const record = owed('shared-owner', 12, 1000);
    const io = { listRecords: () => [{ key: record.sessionId, record }] };
    const readOwner = vi.fn().mockReturnValueOnce('ours').mockReturnValue('unknown');
    const answers = [];
    const runPass = vi.fn(async ({ readOwner: ownerOf, allowResume }) => {
      answers.push({ allowResume, owner: ownerOf({ pr: record.pr, repo: record.repo }) });
      return { rows: [{ key: record.sessionId, pr: record.pr, action: 'resume', result: 'resume-paused' }] };
    });
    const out = await runSlotAwareAwaitPass({ io, runPass, allowResume: true, settings: { parkedReleasesSlot: true }, claims: [],
      nowMs: NOW, ttlMs: 150 * 60_000, cap: 1, log: () => {}, readOwner });
    expect(readOwner).toHaveBeenCalledTimes(1);
    expect(readOwner).toHaveBeenCalledWith({ pr: 12, repo: SLUG });
    expect(runPass).toHaveBeenCalledTimes(2);
    expect(answers).toEqual([{ allowResume: false, owner: 'ours' }, { allowResume: true, owner: 'ours' }]);
    expect(out.admitted).toEqual([record.sessionId]);
    expect(out.deferred).toEqual([]);
  });
  it.each(['unknown', 'not-ours'])('a %s request takes no slot, so the next one is woken', async (answer) => {
    const records = new Map([['a', owed('a', 1, 5000)], ['b', owed('b', 2, 1000)]]);
    const woken = [];
    const io = { listRecords: () => [...records].map(([key, record]) => ({ key, record })) };
    const runPass = async ({ io: ports, allowResume }) => {
      const rows = ports.listRecords().map(({ key, record }) => ({ key, pr: record.pr, action: 'resume', result: 'resume-paused' }));
      if (allowResume) woken.push(...rows.map(r => r.key));
      return { rows };
    };
    const out = await runSlotAwareAwaitPass({ io, runPass, allowResume: true, settings: { parkedReleasesSlot: true }, claims: [],
      nowMs: NOW, ttlMs: 150 * 60_000, cap: 1, log: () => {}, readOwner: ({ pr }) => (pr === 1 ? answer : 'ours') });
    expect(out.admitted).toEqual(['b']);
    expect(out.deferred).toEqual([]);
    expect(records.has('a')).toBe(true);
    // The unread one does not reach the waking pass; one that is not ours does, to be cleared there.
    expect(woken).toEqual(answer === 'unknown' ? ['b'] : ['b', 'a']);
  });
});

describe('seats-finish binds every saved call', () => {
  const rev = 'c'.repeat(40);
  const read = (over = {}) => ({ pr: 12, repo: SLUG, diffText: 'd', title: 't', body: 'b', netBasis: { rev }, ...over });
  const call = (over = {}) => ({ callId: 'c1', pr: 12, repo: SLUG, provider: 'codex', model: 'm', effort: 'high',
    seats: [{ seat: 'extra', lens: 'correctness', key: 'correctness' }], call: { status: 'ok' }, parsed: {}, ...over });
  async function finish(calls, loopRead = read()) {
    const append = vi.fn();
    const pass = { status: 'speculated', rev, readFingerprint: redTeamReadFingerprint(loopRead), calls };
    const out = await finishExtraSeats({ pr: 12, repo: SLUG, pass, loopPayload: { findings: { read: loopRead } }, env: {} },
      { append, log: () => {}, now: () => 0 });
    return { out, append };
  }
  it('writes the rows of the checked request', async () => {
    const { append } = await finish([call(), call({ callId: 'c2' })]);
    expect(append).toHaveBeenCalledTimes(2);
  });
  it.each([
    ['another number on a later call', [call(), call({ callId: 'c2', pr: 13 })], read()],
    ['another repository on a call', [call({ repo: 'someone/else' })], read()],
    ['another number in the loop input', [call()], read({ pr: 13 })],
    ['another repository in the loop input', [call()], read({ repo: 'someone/else' })],
    ['a loop input that names no request', [call()], read({ pr: undefined, repo: undefined })],
  ])('writes nothing for %s', async (_name, calls, loopRead) => {
    const { out, append } = await finish(calls, loopRead);
    expect(out).toMatchObject({ status: 'discarded', reason: expect.stringContaining('another request') });
    expect(append).not.toHaveBeenCalled();
  });
  it('a discarded pass writes its quota rows under the checked request only', () => {
    const rows = [];
    recordDiscardedSeats({ pr: 12, repo: SLUG, reason: 'x', pass: { status: 'speculated', rev,
      reservations: [{ callId: 'c1', provider: 'codex' }], calls: [call({ pr: 13, repo: 'someone/else' })] } },
    { append: (row) => rows.push(row), log: () => {}, now: () => 0 });
    expect(rows.length).toBe(2);
    expect(rows.map(r => [r.pr, r.repo])).toEqual([[12, SLUG], [12, SLUG]]);
  });
});

describe('a speculative red team whose finish is skipped', () => {
  it('preserves deferredByGuard when discarded-spend recording throws', () => {
    const pass = { status: 'speculated', rev: HEAD, callId: 'c1' };
    const result = { status: 'skipped', deferredByGuard: true, reason: 'owner-unread' };
    const recordDiscardedRedTeam = vi.fn(() => { throw new Error('spend unavailable'); });
    const cleanupSpeculativeRedTeam = vi.fn();
    const out = settleSpeculativeRedTeam({ spec: { startedAt: Date.now() }, accepted: true, input: { loopPayload: {} },
      out: { pr: 12, repo: SLUG, sessionSlug: 's' } }, { awaitSpeculativeRedTeam: () => ({ spec: pass }),
      finishSpeculativeRedTeam: () => result, recordDiscardedRedTeam, cleanupSpeculativeRedTeam, log: () => {} });
    expect(recordDiscardedRedTeam).toHaveBeenCalledTimes(1);
    expect(recordDiscardedRedTeam.mock.calls[0][0]).toMatchObject({ pr: 12, repo: SLUG, pass });
    expect(out.result).toBe(result);
    expect(out).toMatchObject({ decision: 'finish', spend: { status: 'error' } });
    expect(cleanupSpeculativeRedTeam).toHaveBeenCalledTimes(1);
  });
  it.each([['owner-unread', true], ['not-our-request', false]])('records the paid pass as discarded: %s', (why, deferred) => {
    const pass = { status: 'speculated', rev: HEAD, callId: 'c1' };
    const result = { status: 'skipped', ...(deferred ? { deferredByGuard: true } : {}), reason: why };
    const recordDiscardedRedTeam = vi.fn(() => ({ status: 'recorded' }));
    const out = settleSpeculativeRedTeam({ spec: { startedAt: Date.now() }, accepted: true, input: { loopPayload: {} },
      out: { pr: 12, repo: SLUG, sessionSlug: 's' } }, { awaitSpeculativeRedTeam: () => ({ spec: pass }),
      finishSpeculativeRedTeam: () => result, recordDiscardedRedTeam, cleanupSpeculativeRedTeam: () => {}, log: () => {} });
    expect(recordDiscardedRedTeam).toHaveBeenCalledTimes(1);
    expect(recordDiscardedRedTeam.mock.calls[0][0]).toMatchObject({ pr: 12, repo: SLUG, pass });
    expect(out).toMatchObject({ decision: 'finish', result, spend: { status: 'recorded' } });
  });
});

describe('the red-team queue on a partial list', () => {
  it('each live row keeps the owner stamp of its listed row', () => {
    const numbers = [1, 2, 3, 4];
    const live = numbers.map(number => ({ number, headRefOid: HEAD }));
    const queue = { confirmedBlocked: () => live, admit: () => numbers.map(pr => ({ pr })) };
    const run = vi.fn(() => ({ dispatched: [] }));
    runWithRedTeamQueue({ queue, repo: SLUG, inventoryComplete: false, run, capacity: { lanes: 4 },
      plan: { refusals: numbers.map(prNumber => ({ kind: 'already-reviewed-head', prNumber, headSha: HEAD })) },
      rawPrs: [{ number: 1, requestOwner: 'ours' }, { number: 2, requestOwner: 'not-ours' },
        { number: 3, requestOwner: 'unknown' }, { number: 4 }] });
    expect(run.mock.calls[0][0].rawPrs.map(row => [row.number, row.requestOwner]))
      .toEqual([[1, 'ours'], [2, 'not-ours'], [3, 'unknown'], [4, undefined]]);
  });
});

describe('the list read', () => {
  const rows = [{ number: 41, labels: [], comments: [], statusCheckRollup: [] }, { number: 43, labels: [], comments: [], statusCheckRollup: [] }];
  it('one unreadable author leaves that row unknown and keeps the rest', async () => {
    const { execFileSyncThrottled } = await import('../../lib/gh-throttle.mjs');
    const readRest = (path) => {
      if (path.endsWith('/41')) throw Object.assign(new Error('boom'), { stderr: 'HTTP 404' });
      return { json: { user: { login: 'stranger-x', ...OTHER } } };
    };
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const out = defaultReadPrs({ repo: 'o/one-unreadable', exec: execFileSyncThrottled, readCommits: () => [], readComments: () => [],
        readShared: () => rows, readRest, stampOwner: true, readOnly: true, retryOpts: { sleep: () => {}, persist: false, onEvent: () => {} } });
      expect(out.map(r => [r.number, Boolean(r.authorUnreadable), r.author?.login ?? null])).toEqual([[41, true, null], [43, false, 'stranger-x']]);
      expect(out[0].requestOwner).toBe('unknown');
    } finally { err.mockRestore(); }
  });
});

describe('the shared list file', () => {
  it('says so when the owner stamp is off', () => {
    const dir = mkdtempSync(join(tmpdir(), 'snapshot-flag-'));
    try {
      const log = vi.fn();
      writeOpenPrSnapshot({ repo: 'o/flag', output: join(dir, 'prs.json') }, { fetchOpenPrs: () => [], stampOwner: false, log });
      expect(log.mock.calls.map(([l]) => l).join('')).toContain('owner stamp is off');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});

describe('stuck watch cap', () => {
  it('requests that are not ours keep no place under the cap', () => {
    const stuck = (number, at) => ({ number, headRefName: `lane/x-${number}`, headRefOid: HEAD, labels: [{ name: 'review:changes' }],
      comments: [], mergeable: 'MERGEABLE', at });
    const listed = [stuck(1, '2026-12-01T00:00:00Z'), stuck(2, '2026-12-02T00:00:00Z'), stuck(3, '2026-12-03T00:00:00Z')];
    const dispatch = vi.fn(({ pr }) => ({ sessionSlug: `s-${pr}`, agentId: 'a' }));
    watchStuckPrs({ repo: SLUG, now: Date.parse('2026-12-28T12:00:00Z'), maxConcurrent: 1, listPrs: () => listed,
      listTimelineEvents: ({ number }) => [{ event: 'labeled', createdAt: listed[number - 1].at }], readAgents: () => [], enrich: a => a,
      countLiveInspections: () => 0, provider: { postComment: vi.fn() }, dispatch,
      readOwner: ({ pr }) => (pr === 3 ? 'ours' : 'not-ours') });
    expect(dispatch.mock.calls.map(([c]) => c.pr)).toEqual([3]);
  });

  it.each([['the free places are filled', 0, [1]], ['there is no free place', 1, []]])(
    'no owner is read once %s', (_name, live, read) => {
      const stuck = number => ({ number, headRefName: `lane/x-${number}`, headRefOid: HEAD, labels: [{ name: 'review:changes' }],
        comments: [], mergeable: 'MERGEABLE' });
      const readOwner = vi.fn(() => 'ours');
      watchStuckPrs({ repo: SLUG, now: Date.parse('2026-12-28T12:00:00Z'), maxConcurrent: 1, listPrs: () => [stuck(1), stuck(2), stuck(3)],
        listTimelineEvents: ({ number }) => [{ event: 'labeled', createdAt: `2026-12-0${number}T00:00:00Z` }], readAgents: () => [],
        enrich: a => a, countLiveInspections: () => live, provider: { postComment: vi.fn() },
        dispatch: ({ pr }) => ({ sessionSlug: `s-${pr}`, agentId: 'a' }), readOwner });
      expect(readOwner.mock.calls.map(([c]) => c.pr)).toEqual(read);
    });
});

describe('the live watch owner read', () => {
  const pr = { repo: SLUG, number: 863, headRefOid: HEAD };
  const ownerPath = `repos/${SLUG}/pulls/863`;
  /** The repair action's own planner read, `times` over, through the io's default owner reader. */
  async function reads(times, { later = false } = {}) {
    const dir = mkdtempSync(join(tmpdir(), 'live-owner-read-'));
    // No program can be found: a read that skipped the bounded reader fails here instead of leaving the host.
    vi.stubEnv('PATH', '');
    const readGhText = vi.fn(args => {
      if (args[3] === ownerPath) return JSON.stringify({ user: OURS, head: { repo: { full_name: SLUG } }, base: { repo: { full_name: SLUG } } });
      if (args[1] === 'graphql') return JSON.stringify({ data: { repository: { pullRequest: { comments: { totalCount: 0 } } } } });
      return '[]';
    });
    const seen = [];
    let clock;
    try {
      writeFileSync(join(dir, 'platform.json'), '{}');
      const env = { GH_REPO: SLUG, WE_PLATFORM_PREFERENCES_FILE: join(dir, 'platform.json'), WE_LIVE_OWNER_WATCH_ACT: '1',
        WE_COORDINATION_ROOT: join(dir, 'coordination'), WE_LIVE_OWNER_WATCH_DIR: join(dir, 'watch'),
        WE_NEEDS_YOU_FEED: join(dir, 'feed.jsonl'), WE_POLICY_CASCADE_LOG: '0' };
      const io = await createLiveOwnerWatchIo({ env, home: dir, root: dir, now: Date.now(), adapters: { readGhText,
        resolveLiveQueueBaseline: () => ({ slots: 1, backlogMinutes: 0, maxWaitMinutes: 30 }),
        buildFixThrottle: () => ({ tryAdmit: () => ({ admit: false }) }),
        reconcileFixDispatch: ({ readPrs }) => {
          if (later) clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 120_000);
          for (let i = 0; i < times; i++) seen.push(readPrs()[0].requestOwner);
          return { dispatched: [] };
        } } });
      await io.execute({ pr, action: 'fix-dispatch' });
      return { seen, calls: readGhText.mock.calls.map(([args]) => args) };
    } finally { clock?.mockRestore(); vi.unstubAllEnvs(); rmSync(dir, { recursive: true, force: true }); }
  }

  it('goes through the bounded reader', async () => {
    const out = await reads(1);
    expect(out.seen).toEqual(['ours']);
    expect(out.calls.filter(args => args[3] === ownerPath)).toHaveLength(1);
  }, 60_000);

  it('counts against the calls of the pass and stops when they are used up', async () => {
    const out = await reads(20);
    expect(out.calls).toHaveLength(16);
    expect(out.seen[0]).toBe('ours');
    expect(out.seen.at(-1)).toBe('unknown');
  }, 60_000);

  it('starts no read past the deadline of the pass', async () => {
    const out = await reads(2, { later: true });
    expect(out.seen).toEqual(['unknown', 'unknown']);
    expect(out.calls.filter(args => args[3] === ownerPath)).toHaveLength(0);
  }, 60_000);
});
