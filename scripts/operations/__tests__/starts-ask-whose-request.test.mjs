/**
 * Reviews, red teams and repairs start only for requests from our own accounts: the shared check, the planner, and
 * each program's own start. Every account below is made up except our App's published number.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runDraftPromotionStep } from '../../conveyor/draft-promotion-loop.mjs';
import { fastPassOptions } from '../../lib/review-fast-pass-cli.mjs';
import { writeOpenPrSnapshot } from '../../conveyor/open-pr-snapshot.mjs';
import { readPrsFromFile } from '../../conveyor/open-pr-fetch.mjs';
import { requestOwner } from '../../lib/our-account.mjs';
import { readRequestOwner, defaultReadOwner } from '../../lib/request-owner-io.mjs';
import { ownerFromGhArgv } from '../../lib/github-app-installations.mjs';
import { planReconcile } from '../../conveyor/reconcile-core.mjs';
import { stampRequestOwner, runReconcilePass, defaultReadPrs, withRestAuthors } from '../../conveyor/reconcile-pass.mjs';
import { createReviewJobIo } from '../review-job.mjs';
import { makePrepReviewDeps } from '../../conveyor/prep-review-io.mjs';
import { watchStuckPrs } from '../../conveyor/stuck-pr-watch.mjs';
import { reverifyStaleReferrals } from '../../conveyor/referral-reverify.mjs';
import { dispatchFix, resumeBgSession } from '../../conveyor/reconcile-fix-dispatch.mjs';
import { dispatchCiHeal } from '../ci-heal-pr-dispatch.mjs';
import { dispatchReview } from '../review-dispatch.mjs';
import { runReviewJob } from '../review-job.mjs';
import { owedFilingsLine, reviewStartRefusal, reviewStartRefusalLines } from '../review-loop-cli.mjs';
import { createFileOutbox } from '../../lib/follow-up-outbox.mjs';
import { createLiveOwnerWatchIo } from '../../conveyor/pr-live-owner-watch-io.mjs';
import { dispatchInspection, noInspectionStarted } from '../../conveyor/stuck-pr-inspect-dispatch.mjs';
import { dispatchConvertAdvisory } from '../../conveyor/convert-advisory-dispatch.mjs';
import { reviewPreparePr } from '../../conveyor/prep-review.mjs';

// This suite is about the real answers, not the fixture ones from the test setup.
vi.unmock('../../lib/our-account.mjs');
vi.unmock('../../lib/request-owner-io.mjs');

const OURS = { id: 332649731, type: 'Bot' };
const OTHER = { id: 1, type: 'User' };
const pull = (user, head = 'o/r') => ({ user, head: { repo: { full_name: head } }, base: { repo: { full_name: 'o/r' } } });
const row = (number, author, extra = {}) => ({ number, headRefName: `lane/x-${number}`, headRefOid: 'a'.repeat(40),
  labels: [{ name: 'review:pending' }], comments: [], statusCheckRollup: [], isCrossRepository: false, author, ...extra });

describe('requestOwner', () => {
  it('decides by number, type and head repository', () => {
    expect(requestOwner(pull(OURS))).toBe('ours');
    expect(requestOwner(pull({ ...OTHER, login: 'web-everything' }))).toBe('not-ours');
    expect(requestOwner(pull({ ...OURS, type: 'User' }))).toBe('not-ours');
    expect(requestOwner(pull(OURS, 'stranger-x/r'))).toBe('not-ours');
    expect(requestOwner({ author: { __typename: 'Bot', databaseId: OURS.id }, isCrossRepository: false })).toBe('ours');
  });
  it('a missing fact is unknown, never ours and never a stranger', () => {
    expect(requestOwner(pull({ id: OURS.id }))).toBe('unknown');
    expect(requestOwner(pull({ type: 'Bot' }))).toBe('unknown');
    expect(requestOwner({ user: OURS })).toBe('unknown');
    expect(requestOwner({ author: { login: 'web-everything' }, isCrossRepository: false })).toBe('unknown');
    expect(requestOwner(null)).toBe('unknown');
  });
  it('the reader turns a failed read into unknown', () => {
    expect(readRequestOwner({ pr: 7, repo: 'o/r', exec: () => { throw new Error('502'); } })).toBe('unknown');
    expect(readRequestOwner({ pr: 7, repo: 'o/r', exec: () => JSON.stringify(pull(OURS)) })).toBe('ours');
  });
});

describe('the read names the repository', () => {
  const calls = (repo, origin) => {
    const seen = [];
    const exec = (file, args) => {
      seen.push([file, args]);
      if (file === 'git') return origin;
      return JSON.stringify(pull(OURS));
    };
    return { answer: readRequestOwner({ pr: 7, repo, exec }), gh: seen.filter(([f]) => f === 'gh').map(([, a]) => a) };
  };
  it.each(['plateau-app', 'plateauapp/plateau-app'])('a private repository named %s', (repo) => {
    const { gh } = calls(repo);
    expect(gh.map(ownerFromGhArgv)).toEqual(['plateauapp']);
  });
  it('without a repository it is read from the checkout origin, never left to gh', () => {
    const { gh } = calls(null, 'git@github.com:plateauapp/plateau-app.git\n');
    expect(gh.map(ownerFromGhArgv)).toEqual(['plateauapp']);
    expect(calls(null, 'not a remote')).toEqual({ answer: 'unknown', gh: [] });
  });
  it('the default reader of a launcher is the real read, also under test', () => {
    expect(defaultReadOwner()).toBe(readRequestOwner);
  });
});

describe('planner', () => {
  const plan = (prs) => planReconcile({ prs, agents: [], now: Date.parse('2026-12-28T12:00:00Z') });
  it('holds a request nobody answered for, with the reason, and plans the next one', () => {
    const bare = { ...row(1, undefined), isCrossRepository: undefined };
    const out = plan([bare, row(2, OURS)]);
    expect(out.refusals.filter(r => r.kind === 'not-our-request').map(r => [r.prNumber, r.owner]))
      .toEqual([[1, 'unknown']]);
    expect(out.refusals.find(r => r.prNumber === 1).why).toMatch(/^owner-unread/);
  });
  it.each([
    ['another account', row(1, OTHER)],
    ['a fork', row(1, OURS, { isCrossRepository: true })],
    ['an unread owner', row(1, OURS, { requestOwner: 'unknown' })],
    ['another account with a settled pause', row(1, OTHER, {
      referralHold: { kind: 'same-head', head: 'a'.repeat(40), count: 1, attemptsSinceWake: 1 },
      referralHoldAutoResolve: { outcome: 'resume', head: 'a'.repeat(40), why: 'every finding is ruled' } })],
  ])('orders and notes nothing for %s', (_name, pr) => {
    const out = plan([pr]);
    expect(out.dispatch).toEqual([]);
    expect(out.notes).toEqual([]);
    expect(out.refusals.map(r => r.kind)).toEqual(['not-our-request']);
  });
  it('plans ours as before', () => {
    expect(plan([row(1, OURS)]).refusals.map(r => r.kind)).not.toContain('not-our-request');
  });
  it('the reader stamps each row, reading the author only where the row lacks number and type', () => {
    const readRest = vi.fn(() => ({ json: { user: { login: 'stranger-x', ...OTHER } } }));
    const out = stampRequestOwner([row(9101, OURS), row(9102, { login: 'web-everything' })],
      { repo: 'o/stamp', readRest, readOnly: true });
    expect(out.map(r => r.requestOwner)).toEqual(['ours', 'not-ours']);
    expect(readRest).toHaveBeenCalledTimes(1);
  });
  it('an answer without number or type is read again on the next pass', () => {
    const readRest = vi.fn(() => ({ json: { user: { login: 'web-everything' } } }));
    for (let i = 0; i < 2; i++) {
      expect(stampRequestOwner([row(9103, undefined)], { repo: 'o/again', readRest, readOnly: true })[0].requestOwner).toBe('unknown');
    }
    expect(readRest).toHaveBeenCalledTimes(2);
  });
  it('more rows than one pass may read are all answered after the second pass', () => {
    const readRest = vi.fn(() => ({ json: { user: { login: 'stranger-x', ...OTHER } } }));
    const rows = Array.from({ length: 20 }, (_, i) => row(9301 + i, undefined));
    const pass = () => stampRequestOwner(rows, { repo: 'o/many', readRest, readOnly: true }).map(r => r.requestOwner);
    expect(pass().filter(o => o === 'unknown')).toHaveLength(4);
    expect(pass()).toEqual(rows.map(() => 'not-ours'));
    expect(readRest).toHaveBeenCalledTimes(20);
  });
  it('a remembered author without number or type is read again in the same pass', () => {
    const bare = { ...row(9104, undefined) };
    withRestAuthors([bare], { repo: 'o/old', readOnly: true, readRest: () => ({ json: { user: { login: 'stranger-x' } } }) });
    const readRest = vi.fn(() => ({ json: { user: { login: 'stranger-x', ...OTHER } } }));
    expect(stampRequestOwner([bare], { repo: 'o/old', readRest, readOnly: true })[0].requestOwner).toBe('not-ours');
    expect(readRest).toHaveBeenCalledTimes(1);
  });
  it('writes one needs-you item for a request that is not ours, and none for an unread one', () => {
    const publishNeedsYou = vi.fn();
    runReconcilePass({ repo: 'we', publishNeedsYou,
      readPrs: () => [row(1, OTHER), row(2, OURS, { requestOwner: 'unknown' })],
      readAgents: () => [], enrich: a => a, readRequiredChecks: () => ({ checks: [], source: 'test' }),
      readChecks: () => [], resolveMainSha: () => null, enrichMainRed: prs => ({ prs, mainRedWindows: [], mainLatestCheckRuns: [] }),
      stepLog: () => {} });
    expect(publishNeedsYou.mock.calls.map(([i]) => [i.pr, i.kind])).toEqual([[1, 'not-our-request']]);
  });
});

describe('the production wiring', () => {
  it('the production read stamps each row', () => {
    const out = defaultReadPrs({ repo: 'web-everything/web-everything', readOnly: true,
      stampOwner: true, readShared: () => [row(9201, undefined)], readRest: () => ({ json: { user: { login: 'stranger-x', ...OTHER } } }) });
    expect(out.map(r => r.requestOwner)).toEqual(['not-ours']);
  });
  it('the review job io reads the owner from GitHub', () => {
    const io = createReviewJobIo({ exec: () => JSON.stringify(pull(OTHER)) });
    expect(io.readRequestOwner({ pr: 12, repo: 'o/r' })).toBe('not-ours');
  });
  it('the card review io reads the owner from GitHub', () => {
    const deps = makePrepReviewDeps({ root: '/nowhere', exec: () => JSON.stringify(pull(OTHER)), provider: {} });
    expect(deps.readOwner({ pr: 12, repo: 'o/r' })).toBe('not-ours');
  });
  it('the stuck watch posts no comment for a request that is not ours', () => {
    const postComment = vi.fn(), dispatch = vi.fn();
    const out = watchStuckPrs({ repo: 'web-everything/web-everything', now: Date.parse('2026-12-28T12:00:00Z'),
      listPrs: () => [{ number: 12, headRefName: 'lane/x', headRefOid: 'a'.repeat(40), labels: [{ name: 'review:changes' }], comments: [], mergeable: 'MERGEABLE' }],
      listTimelineEvents: () => [{ event: 'labeled', createdAt: '2026-12-20T00:00:00Z' }], readAgents: () => [], enrich: a => a,
      countLiveInspections: () => 0, provider: { postComment }, dispatch, readOwner: () => 'not-ours' });
    expect(out.results.map(r => r.skipped)).toEqual(['not-our-request']);
    expect(postComment).not.toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalled();
  });
  it('the referral check starts no AI', async () => {
    const spawn = vi.fn(), readOwner = vi.fn(() => 'not-ours'), head = 'b'.repeat(40);
    const out = await reverifyStaleReferrals({ repo: 'o/r', prNumber: 12, head, dir: '/nowhere/never-written',
      pending: [{ key: 'k', raisedHeads: ['a'.repeat(40)] }], log: () => {}, spawn, readOwner });
    expect(out).toEqual({ proposed: [], kept: ['k'], skipped: [] });
    expect(readOwner).toHaveBeenCalled();
    expect(spawn).not.toHaveBeenCalled();
  });
});

describe('each program asks again at its start', () => {
  const planned = { pr: 12, itemNum: null, lane: 3, scope: [], headRefOid: 'a'.repeat(40) };
  const notOurs = () => 'not-ours';

  it('repair', () => {
    const spawnAgent = vi.fn();
    const out = dispatchFix(planned, { root: '/fixture/control', readOwner: notOurs, spawnAgent });
    expect(out).toMatchObject({ refused: true, notStarted: true, outcome: 'not-our-request' });
    expect(out.reason).toContain('our own accounts');
    expect(out.held).toBeUndefined();
    expect(spawnAgent).not.toHaveBeenCalled();
  });
  it('repair resume', () => {
    const acquireClaim = vi.fn(() => ({ ok: false }));
    expect(resumeBgSession(planned, { candidate: 'x', prompt: 'p', readOwner: notOurs, acquireClaim }).outcome).toBe('not-our-request');
    expect(acquireClaim).not.toHaveBeenCalled();
  });
  it('CI repair', async () => {
    const acquireClaim = vi.fn(() => ({ ok: false }));
    const out = await dispatchCiHeal(planned, { readOwner: notOurs, acquireClaim, sinks: {}, pollAttempts: () => [] });
    expect(out.reason).toBe('not-our-request');
    expect(acquireClaim).not.toHaveBeenCalled();
  });
  it('review session', () => {
    const spawnAgent = vi.fn();
    const head = 'a'.repeat(40);
    const out = dispatchReview({ pr: 12, repo: 'web-everything/web-everything', expectedHead: head,
      io: { liveHead: () => head }, readOwner: notOurs, spawnAgent, ciGate: () => ({ allowed: false }) });
    expect(out.skipped).toBe('not-our-request');
    expect(spawnAgent).not.toHaveBeenCalled();
  });
  it('a smoke sentinel skips the read only for a stubbed spawner with the smoke marker set', () => {
    const head = 'a'.repeat(40);
    const ask = (spawn, extra = { wrapReview: false }, pr = 900001) => {
      const readOwner = vi.fn(() => 'not-ours');
      try {
        dispatchReview({ pr, repo: 'web-everything/web-everything', expectedHead: head, ...extra,
          io: { liveHead: () => head }, readOwner, ciGate: () => ({ allowed: false }), checkStaleness: () => ({ fresh: true, behind: 0 }), ...(spawn ? { spawnAgent: spawn } : {}) });
      } catch { /* only whether the owner was read matters here */ }
      return readOwner.mock.calls.length;
    };
    try {
      expect(ask(vi.fn())).toBe(1); // no marker
      vi.stubEnv('WE_SMOKE_DRYRUN_ONLY', '');
      expect(ask()).toBe(1); // the real spawner
      expect(ask(vi.fn())).toBe(0);
      expect(ask(vi.fn(), { wrapReview: false }, 12)).toBe(1); // an ordinary request, whatever else is stubbed
      expect(ask(vi.fn(), { wrapReview: true })).toBe(1); // the wrapper that would start is the real one
      expect(ask(vi.fn(), { wrapReview: true, launchWrapped: vi.fn() })).toBe(0);
    } finally { vi.unstubAllEnvs(); }
  });
  it('the repair resume, repair and CI repair smoke exception needs the stubbed launcher', async () => {
    const sentinel = { ...planned, pr: 900001 };
    const direct = { executor: 'claude', mode: 'direct' };
    const asked = () => vi.fn(() => 'not-ours');
    try {
      vi.stubEnv('WE_SMOKE_DRYRUN_ONLY', '');
      let readOwner = asked();
      resumeBgSession(sentinel, { candidate: 'x', prompt: 'p', readOwner });
      expect(readOwner).toHaveBeenCalled();
      // The repair resume has no exception: a stubbed launcher asks too.
      readOwner = asked();
      resumeBgSession(sentinel, { candidate: 'x', prompt: 'p', readOwner, spawnAgent: vi.fn() });
      expect(readOwner).toHaveBeenCalled();
      for (const extra of [{}, { spawnAgent: vi.fn() }, { spawnAgent: vi.fn(), executorDecision: direct, wrapFix: true }]) {
        readOwner = asked();
        dispatchFix(sentinel, { root: '/fixture/control', readOwner, ...extra });
        expect(readOwner).toHaveBeenCalled();
      }
      // An ordinary request asks with the marker set and every launcher stubbed.
      const spawnAgent = vi.fn(), stubbed = { spawnAgent, executorDecision: direct, wrapFix: false };
      expect(dispatchFix(planned, { root: '/fixture/control', readOwner: asked(), ...stubbed }).outcome).toBe('not-our-request');
      expect(spawnAgent).not.toHaveBeenCalled();
      readOwner = asked();
      await dispatchCiHeal(sentinel, { readOwner, pollAttempts: () => [] });
      expect(readOwner).toHaveBeenCalled();
    } finally { vi.unstubAllEnvs(); }
  });
  it('the review command prints the owner refusal and owed filing count on stderr', () => {
    const dir = mkdtempSync(join(tmpdir(), 'review-refused-cli-'));
    try {
      const outbox = createFileOutbox(join(dir, 'follow-up-outbox'));
      outbox.owe({ repo: 'o/r', pr: 12, head: 'a'.repeat(40), part: 'p1' }, 'run-1');
      const before = outbox.list();
      // The child has no external executables: the owner read deterministically refuses unread evidence.
      const script = join(dirname(fileURLToPath(import.meta.url)), '../review-loop-cli.mjs');
      const child = spawnSync(process.execPath, [script, '--pr=12', '--repo=o/r', `--cwd=${dir}`], {
        encoding: 'utf8', timeout: 60_000, maxBuffer: 1024 * 1024,
        env: { PATH: dir, TMPDIR: dir, CONVEYOR_STATE_ROOT: dir, WE_COORDINATION_ROOT: dir,
          REVIEW_LOOP_CLI_DEBUG_LOG: join(dir, 'review-loop-cli-debug.log'),
          WE_DAEMON_JOBS_ROOT: join(dir, 'jobs'), WE_GH_THROTTLE_LOCK_ROOT: join(dir, 'locks'),
          WE_GH_THROTTLE_PERSONAL_ROUTE: '0', WE_GH_ETAG_CACHE: '0' },
      });
      expect(child.status, child.stderr).toBe(1);
      expect(child.stderr).toContain('review-loop: not started (owner-unread).');
      expect(child.stderr).toContain('follow-up outbox: 1 filing(s) still owed; a later review start that passes finishes them');
      expect(outbox.list()).toEqual(before);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }, 60_000);

  it('a refused review start says how many filings are owed and leaves them as they were', () => {
    const dir = mkdtempSync(join(tmpdir(), 'owed-'));
    try {
      const outbox = createFileOutbox(dir);
      expect(owedFilingsLine(outbox)).toBe('');
      outbox.owe({ repo: 'o/r', pr: 12, head: 'a'.repeat(40), part: 'p1' }, 'run-1');
      expect(reviewStartRefusalLines('error: request is not ours', outbox)).toEqual([
        'error: request is not ours',
        'follow-up outbox: 1 filing(s) still owed; a later review start that passes finishes them',
      ]);
      outbox.owe({ repo: 'o/r', pr: 13, head: 'a'.repeat(40), part: 'p1' }, 'run-2');
      const before = outbox.list();
      expect(owedFilingsLine(outbox)).toBe('follow-up outbox: 2 filing(s) still owed; a later review start that passes finishes them');
      expect(outbox.list()).toEqual(before);
    } finally { rmSync(dir, { recursive: true, force: true }); }
    expect(owedFilingsLine({ list: () => { throw new Error('x'); } }))
      .toBe('follow-up outbox: the number of owed filings could not be read');
  });
  it('a missing reader is a refusal, not a pass', async () => {
    const claim = vi.fn();
    expect(runReviewJob({ pr: 12, repo: 'web-everything/web-everything' }, { now: () => 0, log: () => {}, claim }))
      .toMatchObject({ refused: true, outcome: 'refused-owner-unread' });
    expect(claim).not.toHaveBeenCalled();
    const judge = vi.fn();
    expect(await reviewPreparePr(
      { number: 12, headRefName: 'lane/77-prepare-item-x', headRefOid: 'a'.repeat(40), labels: [], comments: [],
        files: ['backlog/77-x.md'], author: { login: 'web-everything', __typename: OURS.type, databaseId: OURS.id }, isCrossRepository: false },
      { repo: 'web-everything/web-everything', mode: 'label', judge })).toEqual({ skipped: 'owner-unread' });
    expect(judge).not.toHaveBeenCalled();
  });
  it('a resume checks the saved run that will be executed', () => {
    const readOwner = vi.fn(() => 'ours');
    const store = { read: () => ({ input: { pr: 12, repo: 'web-everything/web-everything' } }) };
    const ask = (...flags) => reviewStartRefusal(['--resume=r1', ...flags], { readOwner, store });
    expect(ask('--repo=other/repo')).toMatch(/resume-names-another-repository/);
    expect(ask('--pr=13')).toMatch(/resume-names-another-request/);
    expect(readOwner).not.toHaveBeenCalled();
    expect(ask('--pr=12', '--repo=we')).toBeNull();
    expect(readOwner.mock.calls.map(([a]) => [a.pr, a.repo])).toEqual([[12, 'web-everything/web-everything']]);
    expect(reviewStartRefusal(['--resume=r2', '--pr=12'], { readOwner, store: { read: () => null } })).toMatch(/owner-unread/);
  });
  it.each([
    [['--pr=12', '--pr=13'], 'pr'], [['--pr=', '--pr=13'], 'pr'], [['--pr=12', '--pr'], 'pr'],
    [['--pr=12', '--repo=we', '--repo=other/repo'], 'repo'], [['--resume=r1', '--resume=r2'], 'resume'],
  ])('a flag that names the request stands only once: %j', (argv, name) => {
    const readOwner = vi.fn(() => 'ours');
    const store = { read: () => ({ input: { pr: 12, repo: 'web-everything/web-everything' } }) };
    expect(reviewStartRefusal(argv, { readOwner, store })).toContain(`--${name} given more than once`);
    expect(readOwner).not.toHaveBeenCalled();
  });
  it.each([false, true])('review job (red team only: %s)', (redTeamOnly) => {
    const claim = vi.fn(() => ({ ok: false }));
    const io = { now: () => 0, log: () => {}, claim, readRequestOwner: notOurs };
    const out = runReviewJob({ pr: 12, repo: 'web-everything/web-everything', redTeamOnly }, io);
    expect(out).toMatchObject({ refused: true, outcome: 'refused-not-our-request' });
    expect(claim).not.toHaveBeenCalled();
  });
  it('review loop', () => {
    expect(reviewStartRefusal(['--pr=12'], { readOwner: notOurs })).toMatch(/not-our-request/);
    expect(reviewStartRefusal(['--resume=r1'], { readOwner: notOurs, store: { read: () => ({ input: { pr: 12 } }) } })).toMatch(/not started/);
    expect(reviewStartRefusal(['--pr=12'], { readOwner: () => 'ours' })).toBeNull();
  });
  it('inspection', () => {
    const spawnAgent = vi.fn();
    let thrown;
    try { dispatchInspection({ pr: 12, readOwner: notOurs, spawnAgent }); } catch (e) { thrown = e; }
    expect(thrown?.message).toMatch(/not-our-request/);
    expect(noInspectionStarted(thrown)).toBe(true);
    expect(spawnAgent).not.toHaveBeenCalled();
  });
  it('conversion', async () => {
    const runJudge = vi.fn();
    const out = await dispatchConvertAdvisory({ prNumber: 12 }, { repo: 'o/r', readOwner: notOurs, runJudge, comments: [], labels: [] });
    expect(out.skipped).toBe('not-our-request');
    expect(runJudge).not.toHaveBeenCalled();
  });
  it('card review', async () => {
    const judge = vi.fn();
    const out = await reviewPreparePr(
      { number: 12, headRefName: 'lane/77-prepare-item-x', headRefOid: 'a'.repeat(40), labels: [], comments: [],
        files: ['backlog/77-x.md'], author: { login: 'web-everything', __typename: OURS.type, databaseId: OURS.id }, isCrossRepository: false },
      { repo: 'web-everything/web-everything', mode: 'label', readOwner: notOurs, judge });
    expect(out).toEqual({ skipped: 'not-our-request' });
    expect(judge).not.toHaveBeenCalled();
  });
});

describe('an unread owner starts nothing, with each program\'s own reader', () => {
  const head = 'a'.repeat(40), slug = 'web-everything/web-everything';
  const planned = { pr: 12, itemNum: null, lane: 3, scope: [], headRefOid: head };
  // Neither gh nor git can be found: the real reader answers "unknown".
  beforeEach(() => { vi.stubEnv('PATH', '/nowhere'); });
  afterEach(() => { vi.unstubAllEnvs(); });

  it('repair', () => {
    const spawnAgent = vi.fn(), acquireClaim = vi.fn(() => ({ ok: false }));
    expect(dispatchFix(planned, { root: '/fixture/control', spawnAgent, acquireClaim }).outcome).toBe('owner-unread');
    expect(spawnAgent).not.toHaveBeenCalled();
    expect(acquireClaim).not.toHaveBeenCalled();
  });
  it('repair resume', () => {
    const spawnAgent = vi.fn(), acquireClaim = vi.fn(() => ({ ok: false }));
    expect(resumeBgSession(planned, { candidate: 'x', prompt: 'p', spawnAgent, acquireClaim }).outcome).toBe('owner-unread');
    expect(spawnAgent).not.toHaveBeenCalled();
    expect(acquireClaim).not.toHaveBeenCalled();
  });
  it('CI repair', async () => {
    const acquireClaim = vi.fn(() => ({ ok: false }));
    expect((await dispatchCiHeal(planned, { acquireClaim, sinks: {}, pollAttempts: () => [] })).reason).toBe('owner-unread');
    expect(acquireClaim).not.toHaveBeenCalled();
  });
  it('review session', () => {
    const spawnAgent = vi.fn();
    expect(dispatchReview({ pr: 12, repo: slug, expectedHead: head, io: { liveHead: () => head }, spawnAgent,
      ciGate: () => ({ allowed: false }) }).skipped).toBe('owner-unread');
    expect(spawnAgent).not.toHaveBeenCalled();
  });
  it('review loop', () => {
    expect(reviewStartRefusal(['--pr=12', `--repo=${slug}`])).toMatch(/owner-unread/);
  });
  it('inspection', () => {
    const spawnAgent = vi.fn();
    expect(() => dispatchInspection({ pr: 12, repo: slug, spawnAgent })).toThrow(/owner-unread/);
    expect(spawnAgent).not.toHaveBeenCalled();
  });
  it('conversion', async () => {
    const runJudge = vi.fn();
    expect((await dispatchConvertAdvisory({ prNumber: 12 }, { repo: 'o/r', runJudge, comments: [], labels: [] })).skipped).toBe('owner-unread');
    expect(runJudge).not.toHaveBeenCalled();
  });
  it('fast review pass hands the planner an unread owner', () => {
    const reconcile = vi.fn();
    fastPassOptions({ repo: 'o/r', options: {}, budget: { max: 3, left: 2, reserve: 0 }, log: () => {},
      io: { reconcile, auth: () => ({ paused: false }), capability: () => null } }).planOne({ pr: { number: 12 }, agents: [] });
    expect(reconcile.mock.calls[0][0].readPrs()[0].requestOwner).toBe('unknown');
  });
  it('stuck watch', () => {
    const postComment = vi.fn(), dispatch = vi.fn();
    const out = watchStuckPrs({ repo: slug, now: Date.parse('2026-12-28T12:00:00Z'),
      listPrs: () => [{ number: 12, headRefName: 'lane/x', headRefOid: head, labels: [{ name: 'review:changes' }], comments: [], mergeable: 'MERGEABLE' }],
      listTimelineEvents: () => [{ event: 'labeled', createdAt: '2026-12-20T00:00:00Z' }], readAgents: () => [], enrich: a => a,
      countLiveInspections: () => 0, provider: { postComment }, dispatch });
    expect(out.results.map(r => r.skipped)).toEqual(['owner-unread']);
    expect(postComment).not.toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalled();
  });
  it('referral check', async () => {
    const spawn = vi.fn();
    const out = await reverifyStaleReferrals({ repo: 'o/r', prNumber: 12, head: 'b'.repeat(40), dir: '/nowhere/never-written',
      pending: [{ key: 'k', raisedHeads: [head] }], log: () => {}, spawn });
    expect(out).toEqual({ proposed: [], kept: ['k'], skipped: [] });
    expect(spawn).not.toHaveBeenCalled();
  });
  it('draft promotion step', () => {
    const green = [{ name: 'test', status: 'completed', conclusion: 'success' }];
    const draft = { number: 7, state: 'OPEN', isDraft: true, headRefName: 'lane/held-fixture', headRefOid: head, baseRefName: 'main',
      labels: [], comments: [], body: 'Fixture', isCrossRepository: false, mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN', statusCheckRollup: green };
    const step = (extra) => {
      const ready = vi.fn();
      const out = runDraftPromotionStep({ repos: [slug], listDrafts: () => [draft], readHeadCheckState: () => ({ state: 'green' }),
        readPrView: () => draft, readAgents: () => [], readClaim: () => null, readRequiredChecks: () => ({ checks: ['test'] }),
        mergeGateSetting: { value: 'off' }, absentNotApplicable: [], readMergeGateVerdict: () => { throw new Error('unexpected'); },
        readFreeze: () => { throw new Error('unexpected'); }, ready, clearAwaiting: () => {}, now: () => 1800000000000, ...extra });
      return { ready, out };
    };
    const unread = step({});
    expect(unread.ready).not.toHaveBeenCalled();
    expect(unread.out.rows[0].why).toContain('owner-unread');
    // The same inputs with an answered owner reach the write, so the hold above is the owner check.
    expect(step({ readOwner: () => 'ours' }).ready).toHaveBeenCalledTimes(1);
  });
});

describe('the readers and starts a program brings itself', () => {
  const slug = 'web-everything/web-everything', head = 'a'.repeat(40);

  it('a CI repair of an ordinary request asks, with the smoke marker set and sinks handed in', async () => {
    vi.stubEnv('WE_SMOKE_DRYRUN_ONLY', '');
    try {
      const readOwner = vi.fn(() => 'not-ours'), acquireClaim = vi.fn(() => ({ ok: false }));
      const out = await dispatchCiHeal({ pr: 12, itemNum: null, lane: 3, scope: [], headRefOid: head },
        { readOwner, acquireClaim, sinks: {}, pollAttempts: () => [] });
      expect(out.reason).toBe('not-our-request');
      expect(readOwner).toHaveBeenCalled();
      expect(acquireClaim).not.toHaveBeenCalled();
    } finally { vi.unstubAllEnvs(); }
  });

  it('the live owner watch reads the owner of the row it observed, through its own GitHub reader', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'owner-watch-'));
    try {
      writeFileSync(join(dir, 'platform.json'), '{}');
      const reconcileFixDispatch = vi.fn(() => ({ dispatched: [] }));
      const readGhText = vi.fn((args) => {
        if (args[1] === '-X') return JSON.stringify(pull(OTHER));
        if (args[1] === 'graphql') return JSON.stringify({ data: { repository: { pullRequest: { comments: { totalCount: 0 } } } } });
        return '[]';
      });
      const io = await createLiveOwnerWatchIo({ home: dir, root: dir, env: { GH_REPO: slug, WE_LIVE_OWNER_WATCH_ACT: '1',
        WE_PLATFORM_PREFERENCES_FILE: join(dir, 'platform.json'), WE_COORDINATION_ROOT: join(dir, 'coordination'),
        WE_LIVE_OWNER_WATCH_DIR: join(dir, 'watch'), WE_NEEDS_YOU_FEED: join(dir, 'feed.jsonl'), WE_POLICY_CASCADE_LOG: '0' },
      adapters: { readGhText, reconcileFixDispatch, resolveLiveQueueBaseline: () => ({ slots: 1, backlogMinutes: 0, maxWaitMinutes: 30 }),
        buildFixThrottle: () => ({ tryAdmit: () => ({ admit: false }) }) } });
      await io.execute({ action: 'fix-dispatch', pr: { repo: slug, number: 12, headRefOid: head, labels: [] } });
      expect(reconcileFixDispatch.mock.calls[0][0].readPrs()[0].requestOwner).toBe('not-ours');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }, 60_000);
});

describe('the shared list file the runner hands to its passes', () => {
  // A listed row as `gh pr list` gives it (no author), with complete green checks so a review is owed.
  const listed = (number) => ({ ...row(number, undefined), isDraft: false, rowsComplete: true, rowsHead: 'a'.repeat(40),
    statusCheckRollup: [{ name: 'gate', status: 'COMPLETED', conclusion: 'SUCCESS' }] });
  const authors = { 9301: { login: 'web-everything', ...OURS }, 9302: { login: 'stranger-x', ...OTHER } };
  const plan = (prs) => runReconcilePass({ repo: 'we', readPrs: () => prs, publishNeedsYou: () => {},
    readAgents: () => [], enrich: a => a, readRequiredChecks: () => ({ checks: ['gate'], source: 'test' }),
    readChecks: () => [], resolveMainSha: () => null, enrichMainRed: p => ({ prs: p, mainRedWindows: [], mainLatestCheckRuns: [] }),
    stepLog: () => {} });
  const throughFile = (options) => {
    const dir = mkdtempSync(join(tmpdir(), 'snapshot-owner-'));
    try {
      const output = join(dir, 'prs.json');
      writeOpenPrSnapshot({ repo: 'o/snapshot', output }, { fetchOpenPrs: () => [listed(9301), listed(9302)], ...options });
      return readPrsFromFile(output);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  };
  const held = (out) => out.refusals.filter(r => r.kind === 'not-our-request').map(r => [r.prNumber, r.owner]);

  it('plans our request from the file and holds a stranger\'s', () => {
    const readRest = vi.fn((path) => ({ json: { user: authors[path.split('/').at(-1)] } }));
    const out = plan(throughFile({ stampOwner: true, readRest }));
    expect(held(out)).toEqual([[9302, 'not-ours']]);
    expect(out.dispatch.map(d => d.prNumber)).toEqual([9301]);
  });
  it('the command the runner starts names the owner on each row', () => {
    const dir = mkdtempSync(join(tmpdir(), 'snapshot-cli-'));
    try {
      writeFileSync(join(dir, 'gh'), `#!${process.execPath}
        const args = process.argv.slice(2), authors = ${JSON.stringify(authors)};
        const pull = args.map(a => /\\/pulls\\/(\\d+)$/.exec(a)).find(Boolean);
        process.stdout.write(JSON.stringify(args[0] === 'pr' && args[1] === 'list' ? ${JSON.stringify([listed(9301), listed(9302)])}
          : pull ? { user: authors[pull[1]] } : []));`, { mode: 0o700 });
      const output = join(dir, 'prs.json');
      const script = join(dirname(fileURLToPath(import.meta.url)), '../../conveyor/open-pr-snapshot.mjs');
      const child = spawnSync(process.execPath, [script,
        '--repo=o/snapshot-cli', `--output=${output}`], { encoding: 'utf8', timeout: 60_000,
        env: { PATH: dir, HOME: dir, TMPDIR: dir, WE_COORDINATION_ROOT: dir, WE_GH_THROTTLE_LOCK_ROOT: join(dir, 'locks'),
          WE_GH_THROTTLE_PERSONAL_ROUTE: '0', WE_GH_ETAG_CACHE: '0' } });
      expect(child.status, child.stderr).toBe(0);
      expect(readPrsFromFile(output).map(r => r.requestOwner)).toEqual(['ours', 'not-ours']);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }, 60_000);
  it('a list file that names no owner stays held', () => {
    const out = plan(throughFile({}));
    expect(held(out)).toEqual([[9301, 'unknown'], [9302, 'unknown']]);
    expect(out.dispatch).toEqual([]);
  });
});
