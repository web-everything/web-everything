/**
 * The owner check stands at every entrance: the stack carry, red-team recovery, the stand-down answer, both review
 * entry points, the seat workers, stored repair waits, the list read, the stuck watch and the bounded owner read.
 * Every account below is made up except our App's published number, and every test names its own owner facts.
 */
import { describe, it, expect, vi } from 'vitest';
import { mkdtempSync, rmSync, existsSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runAwaitVerifyPass } from '../../conveyor/await-verify-pass.mjs';
import { runWithRedTeamQueue } from '../../lib/red-team-dispatch-queue.mjs';
import { runRedTeamOnSkip, ownRequestsOnly } from '../../lib/review-red-team-on-skip.mjs';
import { runBacklogOnlyPrep } from '../../lib/red-team-backlog-only.mjs';
import { runReconcilePass, defaultReadPrs } from '../../conveyor/reconcile-pass.mjs';
import { runOperationCli } from '../cli-adapter.mjs';
import { runExtraSeatsCli } from '../review-extra-seats.mjs';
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
