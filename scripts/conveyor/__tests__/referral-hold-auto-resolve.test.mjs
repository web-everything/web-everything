import { parseAdvisories, latestAdvisory, planAdvisoryRepairLabels } from '../../lib/advisory-labels.mjs';
import { buildReviewedShaMarker, CONVERTED_ADVISORY_NOTE_MARKER } from '../../lib/review-escalation.mjs';
import { ADVISORY_NOTE_MARKER } from '../advisory-round-count.mjs';
import { isReviewVerdictComment, verdictJudged, reviewedHeadsOf, BOUNCE_PREFIX } from '../mechanical-round-cap.mjs';
import * as holdApi from '../review-referral-hold.mjs';
import * as coreApi from '../reconcile-core.mjs';
import * as reviewApi from '../../operations/review-pr.mjs';
import * as juryApi from '../../lib/jury-core.mjs';
import { HEAD as ESC_HEAD, NOW as ESC_NOW, OLD_HEAD, REPO as ESC_REPO, SETTINGS, CAPTURED_OPTIONS,
  rawRun, advisory as renderedNote, comment as threadComment, pendingReferral, scenario } from '../soak/breaks/review-human-escalated-head-no-advisory.mjs';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { beforeEach } from 'vitest';
/**
 * stale-hold-resume (live 2026-10-21) — #5773, #5775 and #5800 sat "review paused: head … was already reviewed 1
 * time(s); it resumes on a new push or an explicit re-arm" although every referral finding on the live head already
 * carried a ruling. No push or re-arm was coming. The fixtures are the three live threads (and their review-run
 * projections) as captured at 2026-10-21T17:30Z.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildClearedFromMarker, parseReviewedSha } from '../../lib/review-escalation.mjs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { AUTO_POLICY_ACTOR, buildOperatorRulingComment, readReferralRecords,REFERRAL_SUPERSEDE_REASON } from '../../lib/jury-core.mjs';
import { liveReferralState } from '../../lib/referral-live-context.mjs';
import { openReferralFindings } from '../../operations/record-referral-ruling.mjs';
import {
  decideReferralHoldAutoResolve, enrichPrsWithReferralHoldAutoResolve, enrichPrsWithReferralHolds, resolveReferralHoldAutoResolve,
  GH_LIST_COMMENT_CAP, REFERRAL_HOLD_AUTO_RESOLVE_STANDARD, defaultReadComments,
  referralHoldSendBackBody,
} from '../review-referral-hold.mjs';
import { planReconcile as planReconcileWithTiming } from '../reconcile-core.mjs';

const planReconcile = options => planReconcileWithTiming({ reviewTiming: { startAfter: 'ci-green' }, fixTiming: { joinCiAndReview: false }, ...options });
const here = dirname(fileURLToPath(import.meta.url));
// The live per-role bot logins (plateau-*) come from the host's delivery settings, which a hermetic test run does not
// read; the legacy bot login stands in for them (both are the automation's own trusted identity).
const BOTS = new Set(['plateau-merger', 'plateau-reviewer', 'plateau-worker']);
const load = n => {
  const fx = JSON.parse(readFileSync(join(here, 'fixtures', `pr-${n}-stale-referral-hold.json`), 'utf8'));
  // R706: a drain carry record counts only when it cites the human clearance comment by id. The captured thread predates
  // the `cleared-from` marker and has no comment ids, so the loader adds both to the SAME two comments (the human
  // clear-human ceremony and the drain's carry record); every other byte of the capture is untouched.
  const sourceIndex = fx.comments.findIndex(c => c.author?.login === 'chalbert' && c.body.includes('cleared via the sanctioned path'));
  const carryIndex = fx.comments.findIndex(c => c.body.includes('human clearance carried forward'));
  return { ...fx, comments: fx.comments.map((c, i) => {
    const comment = BOTS.has(c.author?.login) ? { ...c, author: { login: 'web-everything' } } : c;
    if (i === sourceIndex) return { ...comment, id: 'IC_clearance_5773' };
    if (i === carryIndex) return { ...comment, body: `${comment.body}\n${buildClearedFromMarker('IC_clearance_5773')}` };
    return comment;
  }) };
};
const FX = { 5773: load(5773), 5775: load(5775), 5800: load(5800) };
const repo = 'web-everything/web-everything';
const noCards = () => false;
const asPr = (fx, comments = fx.comments) => ({
  rowsComplete: true, rowsHead: fx.headRefOid,
  number: fx.number, headRefOid: fx.headRefOid, body: fx.body, createdAt: fx.createdAt, isDraft: false, baseRefName: 'main',
  labels: fx.labels.map(name => ({ name })), comments,
  statusCheckRollup: [{ name: 'test', status: 'COMPLETED', conclusion: 'SUCCESS', workflowName: 'ci' }],
});
const decide = (pr, hold, o = {}) => decideReferralHoldAutoResolve(pr, hold, { repo, cardReadable: noCards, env: {}, ...o });
/** The daemon's enrichment chain for one PR: today's hold, then the auto-resolve step. */
const enrich = (fx, { comments, env = {}, cardReadable = noCards } = {}) => {
  const [held] = enrichPrsWithReferralHolds([asPr(fx, comments)], { repo, readRuns: () => fx.runs, now: Date.parse(fx.capturedAt), env });
  return enrichPrsWithReferralHoldAutoResolve([held], { repo, env, decide: (p, h) => decide(p, h, { env, cardReadable }) })[0];
};
const plan = pr => planReconcile({ repo: 'we', prs: [pr], agents: [], requiredChecks: ['test'], now: Date.parse('2026-10-21T17:30:00Z') });

/** An operator ruling comment on the live head (posted before the head's last review started, so it is no wake). */
function operatorRuling(fx, { key, runId, result, at, actor = 'chalbert', reason = 'operator: this must be fixed' }) {
  const body = buildOperatorRulingComment({ version: 1, repo, pr: fx.number, head: fx.headRefOid,
    rulings: [{ runId, key, result }], actor, channel: 'test', reason, at, clearerId: '' });
  return { author: { login: 'chalbert' }, authorAssociation: 'OWNER', body, createdAt: at };
}
const liveRecord = fx => readReferralRecords(fx.comments, { head: fx.headRefOid }).records.find(r => r.head === fx.headRefOid);

describe('live replays: each PR is paused today, and every live-head finding is ruled', () => {
  for (const n of [5773, 5775, 5800]) {
    it(`#${n}: before the fix the plan refuses review-referrals-pending (same-head) with nothing to resume it`, () => {
      const pr = enrich(FX[n], { env: { WE_REFERRAL_HOLD_AUTO_RESOLVE: '0' } });
      expect(pr.referralHold).toMatchObject({ kind: 'same-head', head: FX[n].headRefOid, count: 1 });
      expect(pr.referralHoldAutoResolve).toBeUndefined();
      const p = plan(pr);
      expect(p.dispatch).toEqual([]);
      expect(p.refusals.map(r => r.kind)).toEqual(['review-referrals-pending']);
      expect(p.refusals[0].why).toMatch(/already reviewed 1 time\(s\); it resumes on a new push or an explicit re-arm/);
      // The record-referral-ruling plan's reader agrees: nothing is open on the live head.
      const o = openReferralFindings({ comments: FX[n].comments, repo, pr: n, head: FX[n].headRefOid, body: FX[n].body, createdAt: FX[n].createdAt, cardReadable: noCards });
      expect(o.open).toEqual([]);
      expect(o.ruled.length).toBeGreaterThan(0);
    });
  }

  it('#5775 (all not-real on the live head) resumes: the pause becomes the human gate, no panel, no accept', () => {
    const pr = enrich(FX[5775]);
    expect(pr.referralHoldAutoResolve).toMatchObject({ outcome: 'resume', head: FX[5775].headRefOid, counts: { 'not-real': 1 } });
    const p = plan(pr);
    expect(p.dispatch).toEqual([]);
    expect(p.refusals).toHaveLength(1);
    const [row] = p.refusals;
    expect(row.kind).toBe('already-reviewed-head');
    expect(row.referralHold).toBeUndefined();
    expect(row.referralHoldAutoResolve).toMatchObject({ outcome: 'resume', next: 'human-review' });
    expect(row.why).toMatch(/^referral hold auto-resolved — every referral finding on head c5179f564 is ruled \(1 not-real\)/);
    expect(row.why).toMatch(/`review:human` kept/);
  });

  it('#5773 resumes: its policy blocks stand only on OLDER heads (088b72962, b85dc59a6), so they never count', () => {
    const fx = FX[5773];
    const o = openReferralFindings({ comments: fx.comments, repo, pr: 5773, head: fx.headRefOid, body: fx.body, createdAt: fx.createdAt, cardReadable: noCards });
    // The standing list (any head) carries the old operator/policy blocks …
    expect(o.ruled.some(r => r.standing.some(s => s.result === 'block' && s.source === 'operator'))).toBe(true);
    // … but the live head's own rulings are all not-real, so no block is sent back.
    const pr = enrich(fx);
    expect(pr.referralHoldAutoResolve).toMatchObject({ outcome: 'resume', counts: { 'not-real': 3 } });
  });

  afterEach(() => vi.unstubAllEnvs());

  // R711: the live thread's carry is a drain NUMBERING carry (the reviewed-diff changed), which counts only when
  // humanClearance.mechanicalCarry is trust-drain-record AND the record cites the human clearance (R706).
  it('#5773: its carried human clearance is final even though its one finished review left no advisory (mechanicalCarry=trust-drain-record)', () => {
    vi.stubEnv('WE_HUMAN_CLEARANCE_MECHANICAL_CARRY', 'trust-drain-record');
    const p = plan(enrich(FX[5773]));
    // Its live head also carries a trusted human clearance, which is final: the hold is resolved, but no further review
    // is dispatched for the head (already-reviewed-head), where the same fixture used to resume a review.
    expect(p.refusals.map(r => r.kind)).toEqual(['already-reviewed-head']);
    expect(p.dispatch).toEqual([]);
    expect(p.notes.filter(n => n.kind === 'referral-hold-auto-resolved')).toEqual([expect.objectContaining({
      prNumber: 5773, head: FX[5773].headRefOid, outcome: 'resume', next: 'advisory-review', counts: { 'not-real': 3 } })]);
  });

  it('#5773: under the default (mechanicalCarry=refuse) the numbering carry is not a clearance, so the head is not final', () => {
    const p = plan(enrich(FX[5773]));
    expect(p.refusals.map(r => r.kind)).not.toEqual(['already-reviewed-head']);
    expect(p.refusals.map(r => r.kind)).toEqual([]);
  });

  it('#5773: a resumed review that DIES before advise (no finished run, no advisory) is not resumed again', () => {
    const fx = FX[5773];
    const last = fx.runs.filter(r => r.head === fx.headRefOid).sort((x, y) => x.completedAt - y.completedAt).at(-1);
    const died = { id: `${last.id}-died`, repo, pr: 5773, head: fx.headRefOid, startedAt: last.completedAt + 60_000, completedAt: null,
      incomplete: true, parked: false, attempted: false, persistenceFailed: false, count: 0, pending: ['review-incomplete'], rulings: [] };
    const [held] = enrichPrsWithReferralHolds([asPr(fx)], { repo, readRuns: () => [...fx.runs, died], now: Date.parse(fx.capturedAt), env: {} });
    expect(held.referralHold).toMatchObject({ kind: 'same-head', count: 1, attemptsSinceWake: 2 });
    const [pr] = enrichPrsWithReferralHoldAutoResolve([held], { repo, env: {}, decide: (q, h) => decide(q, h) });
    const p = plan(pr);
    expect(p.dispatch).toEqual([]);
    expect(p.refusals[0].referralHoldAutoResolve).toMatchObject({ outcome: 'stay' });
  });

  it('#5773: a hold that cannot count attempts (a ledger-derived hold) is never resumed', () => {
    const pr = enrich(FX[5773]);
    const { attemptsSinceWake, ...ledgerShaped } = pr.referralHold;
    expect(attemptsSinceWake).toBe(1);
    const p = plan({ ...pr, referralHold: ledgerShaped });
    expect(p.dispatch).toEqual([]);
    expect(p.refusals[0].referralHoldAutoResolve).toMatchObject({ outcome: 'stay', why: expect.stringMatching(/ledger hold/) });
  });

  it('#5773: a SECOND finished review that still leaves no advisory keeps the pause (no panel per tick)', () => {
    const fx = FX[5773];
    const last = fx.runs.filter(r => r.head === fx.headRefOid).sort((x, y) => x.completedAt - y.completedAt).at(-1);
    const again = { ...last, id: `${last.id}-2`, startedAt: last.completedAt + 60_000, completedAt: last.completedAt + 600_000 };
    const [held] = enrichPrsWithReferralHolds([asPr(fx)], { repo, readRuns: () => [...fx.runs, again], now: Date.parse(fx.capturedAt), env: {} });
    expect(held.referralHold).toMatchObject({ kind: 'same-head', count: 2 });
    const [pr] = enrichPrsWithReferralHoldAutoResolve([held], { repo, env: {}, decide: (q, h) => decide(q, h) });
    const p = plan(pr);
    expect(p.dispatch).toEqual([]);
    expect(p.refusals.map(r => r.kind)).toEqual(['review-referrals-pending']);
    expect(p.refusals[0].referralHoldAutoResolve).toMatchObject({ outcome: 'stay', why: expect.stringMatching(/reviewed 2 time\(s\) and the PR still carries no advisory/) });
  });

  it('#5800 (one finding carried not-real from an earlier head, one ruled on the live head) resumes', () => {
    const pr = enrich(FX[5800]);
    expect(pr.referralHoldAutoResolve).toMatchObject({ outcome: 'resume', counts: { 'not-real': 2 } });
    expect(plan(pr).refusals.map(r => r.kind)).toEqual(['already-reviewed-head']);
  });
});

describe('send-back: a block ruling on the live head owes a fix, never a ruling', () => {
  const fx = FX[5775];
  const rec = liveRecord(fx);
  const key = rec.referrals[0].key;
  // Operator block on the live head at 10:58, after the operator's not-real (10:57) and before the 11:21 review.
  const block = operatorRuling(fx, { key, runId: rec.runId, result: 'block', at: '2026-10-21T10:58:00.000Z' });
  const at = fx.comments.findIndex(c => c.createdAt > '2026-10-21T10:58:00Z');
  const comments = [...fx.comments.slice(0, at), block, ...fx.comments.slice(at)];

  it('#5775 + an operator block on its live head: outcome send-back naming the blocked finding', () => {
    const pr = enrich(fx, { comments });
    expect(pr.referralHold).toMatchObject({ kind: 'same-head' });
    expect(pr.referralHoldAutoResolve).toMatchObject({ outcome: 'send-back', counts: { block: 1 } });
    expect(pr.referralHoldAutoResolve.blocked).toEqual([expect.objectContaining({ file: 'scripts/lib/git-identity.mjs', line: 241, actor: 'chalbert' })]);
    const body = referralHoldSendBackBody({ head: fx.headRefOid, blocked: pr.referralHoldAutoResolve.blocked });
    expect(body).toMatch(/^### Blocked referral findings \(operator ruling\)/);
    expect(body).toContain('`scripts/lib/git-identity.mjs:241`');
    expect(body).toContain(`on head \`${fx.headRefOid}\`. Fix each one, then push.`);
  });

  it('the plan sends it to a fixer and dispatches no review; the daemon sends it back exactly once', () => {
    const pr = enrich(fx, { comments });
    const p = plan(pr);
    // The planner's own block-ruled-referral fix already owns a live-head block whenever it can dispatch one.
    expect(p.dispatch.map(d => [d.kind, d.mode])).toEqual([['fix', 'block-ruled-referral']]);
  });

  it('when the plan refuses the review on the pause, the row carries the send-back and says so', () => {
    const pr = { ...enrich(fx, { comments }), blockRuledReferrals: [] };
    const p = plan(pr);
    const row = p.refusals.find(r => r.kind === 'review-referrals-pending');
    expect(row.referralHoldAutoResolve).toMatchObject({ outcome: 'send-back' });
    expect(row.why).toMatch(/\(auto-resolve: every referral finding on head c5179f564 is ruled \(1 block\); 1 block ruling\(s\) owe a fix; sending back to the fixer\)$/);
  });

  it('#5800 mixed (one block, one not-real on the live head): send-back names only the block', () => {
    const f = FX[5800];
    const r = liveRecord(f);
    const pr = asPr(f, [...f.comments, operatorRuling(f, { key: r.referrals[0].key, runId: r.runId, result: 'block', at: '2026-10-21T17:20:00.000Z' })]);
    const auto = decide(pr, { kind: 'same-head', head: f.headRefOid, count: 1 });
    expect(auto).toMatchObject({ outcome: 'send-back', counts: { block: 1, 'not-real': 1 } });
    expect(auto.blocked.map(b => b.key)).toEqual([r.referrals[0].key]);
  });
});

describe('complete long threads with ruled referral-kind holds', () => {
  const fx = FX[5775];
  const record = liveRecord(fx);
  const hold = { kind: 'referral', head: fx.headRefOid };
  const thread = result => [...fx.comments,
    operatorRuling(fx, { key: record.referrals[0].key, runId: record.runId, result, at: '2026-10-21T17:20:00.000Z' }),
    ...Array.from({ length: GH_LIST_COMMENT_CAP }, () => ({ body: 'Thread padding.', author: { login: 'untrusted-contributor' } }))];

  it.each([
    ['not-real', true, 'resume'],
    ['block', true, 'send-back'],
    ['not-real', undefined, 'stay'],
    ['not-real', false, 'stay'],
    ['not-real', 'true', 'stay'],
  ])('%s ruling with commentsComplete=%s yields %s', (result, commentsComplete, outcome) => {
    const comments = thread(result);
    expect(comments.length).toBeGreaterThanOrEqual(GH_LIST_COMMENT_CAP);
    const out = decide({ ...asPr(fx, comments), commentsComplete }, hold);
    expect(out).toMatchObject({ outcome });
    if (outcome === 'stay') expect(out.why).toMatch(/may be truncated; read the full thread/);
    else expect(out.counts).toEqual({ [result]: 1 });
  });

  it.each([
    ['full array', () => thread('not-real'), true],
    ['non-array read', () => null, false],
    ['failed read', () => { throw new Error('unreadable thread'); }, false],
  ])('enrichment of a capped snapshot marks completeness only for a %s', (_name, read, complete) => {
    const full = complete ? read() : null;
    const snapshot = thread('not-real').slice(0, GH_LIST_COMMENT_CAP);
    const readComments = vi.fn(complete ? () => ({ comments: full, complete: true }) : read);
    const [pr] = enrichPrsWithReferralHolds([asPr(fx, snapshot)], {
      repo, readRuns: () => fx.runs, now: Date.parse(fx.capturedAt), env: {}, readComments,
    });
    expect(readComments).toHaveBeenCalledTimes(1);
    expect(readComments).toHaveBeenCalledWith({ repo, number: fx.number });
    if (complete) {
      expect(pr.comments).toBe(full);
      expect(pr.comments.length).toBeGreaterThanOrEqual(GH_LIST_COMMENT_CAP);
      expect(pr.commentsComplete).toBe(true);
      expect(decide(pr, hold)).toMatchObject({ outcome: 'resume', counts: { 'not-real': 1 } });
    } else {
      expect(pr.comments).toBe(snapshot);
      expect(pr.commentsComplete).not.toBe(true);
      expect(decide(pr, hold)).toMatchObject({ outcome: 'stay', why: expect.stringMatching(/may be truncated/) });
    }
  });

  it('the default reader on a 100+ comment thread uses the verified reader, reads complete, and the hold resumes', () => {
    const full = thread('not-real');
    const verified = vi.fn(() => full);
    const read = defaultReadComments({ repo, number: fx.number }, verified);
    expect(verified).toHaveBeenCalledWith(fx.number, { repo });
    expect(read).toEqual({ comments: full, complete: true });
    const [pr] = enrichPrsWithReferralHolds([asPr(fx, full.slice(0, GH_LIST_COMMENT_CAP))], {
      repo, readRuns: () => fx.runs, now: Date.parse(fx.capturedAt), env: {}, readComments: a => defaultReadComments(a, verified),
    });
    expect(pr.commentsComplete).toBe(true);
    expect(decide(pr, hold)).toMatchObject({ outcome: 'resume' });
  });

  it('the default reader without completeness proof throws, so the capped snapshot stays incomplete and the hold stays', () => {
    const snapshot = thread('not-real').slice(0, GH_LIST_COMMENT_CAP);
    const unproven = () => { throw new Error('comment count mismatch'); };
    expect(() => defaultReadComments({ repo, number: fx.number }, unproven)).toThrow(/mismatch/);
    const [pr] = enrichPrsWithReferralHolds([asPr(fx, snapshot)], {
      repo, readRuns: () => fx.runs, now: Date.parse(fx.capturedAt), env: {}, readComments: a => defaultReadComments(a, unproven),
    });
    expect(pr.commentsComplete).not.toBe(true);
    expect(decide(pr, hold)).toMatchObject({ outcome: 'stay', why: expect.stringMatching(/may be truncated/) });
  });

  it('an explicit commentsComplete:false keeps the hold even for a short thread', () => {
    const comments = thread('not-real').slice(0, 1);
    expect(comments.length).toBeLessThan(GH_LIST_COMMENT_CAP);
    expect(decide({ ...asPr(fx, comments), commentsComplete: false }, hold))
      .toMatchObject({ outcome: 'stay', why: expect.stringMatching(/may be truncated/) });
  });

  it('a capped array read (or a reader reporting incomplete) stays incomplete, so the hold stays', () => {
    const snapshot = thread('not-real').slice(0, GH_LIST_COMMENT_CAP);
    for (const read of [() => snapshot, () => ({ comments: snapshot, complete: false }), () => ({ comments: snapshot })]) {
      const [pr] = enrichPrsWithReferralHolds([asPr(fx, snapshot)], {
        repo, readRuns: () => fx.runs, now: Date.parse(fx.capturedAt), env: {}, readComments: read,
      });
      expect(pr.commentsComplete).toBe(false);
      expect(decide(pr, hold)).toMatchObject({ outcome: 'stay', why: expect.stringMatching(/may be truncated/) });
    }
  });
});

describe('send-back prose is rendered as HTML text', () => {
  it.each([
    ['ordinary prose', '  Fix\n this\t finding.  ', 'Fix this finding.'],
    ['standard comment', '<!-- hidden -->', '&lt;!-- hidden --&gt;'],
    ['alternate comment ending', '<!-- hidden --!> visible', '&lt;!-- hidden --!&gt; visible'],
    ['standalone alternate comment ending', '--!>', '--!&gt;'],
    ['abrupt comment ending', '<!--> visible', '&lt;!--&gt; visible'],
    ['HTML and entities', '<b>Fix & verify &lt;input&gt;</b>', '&lt;b&gt;Fix &amp; verify &amp;lt;input&amp;gt;&lt;/b&gt;'],
  ])('escapes %s in both the summary and rationale', (_name, input, escaped) => {
    const body = referralHoldSendBackBody({ head: FX[5775].headRefOid,
      blocked: [{ file: 'example.mjs', line: 7, actor: 'reviewer', summary: input, rationale: input }] });
    expect(body).toContain(`1. \`example.mjs:7\` (reviewer) — ${escaped}\n   Rationale: ${escaped}`);
    expect(body).not.toMatch(/[<>]/);
  });
});

describe('same-head holds with no referral finding (#7012)', () => {
  const fx = FX[5775];
  const advisory = fx.comments.find(c => c.body.includes('ADVISORY REVIEW') && c.body.includes(fx.headRefOid));
  const comments = [advisory];
  const held = () => enrich({ ...fx, comments, runs: fx.runs.filter(r => r.head === fx.headRefOid).slice(0, 1),
    labels: ['review:human', 'advisory:accepted', 'red-team:clear'] });
  const recordComment = change => ({ ...advisory,
    body: `<!-- mandatory-referrals-v1: ${encodeURIComponent(JSON.stringify({ ...liveRecord(fx), ...change }))} -->` });
  const resolved = pr => enrichPrsWithReferralHoldAutoResolve([pr], { repo, env: {}, decide })[0];

  it('a current advisory and no referral record reaches already-reviewed-head instead of review-referrals-pending', () => {
    const pr = held();
    expect(readReferralRecords(pr.comments).records).toEqual([]);
    expect(pr.referralHold).toMatchObject({ kind: 'same-head', head: fx.headRefOid, count: 1 });
    expect(pr.referralHoldAutoResolve).toEqual({ outcome: 'resume', head: fx.headRefOid, findings: [], counts: {},
      why: `no referral finding exists on head ${fx.headRefOid.slice(0, 9)}; no ruling is owed` });
    const p = plan(pr);
    expect(p.dispatch).toEqual([]);
    expect(p.refusals.map(r => r.kind)).toEqual(['already-reviewed-head']);
    expect(pr.labels.map(l => l.name)).toContain('review:human');
  });


  it.each([
    ['missing comments', undefined, {}, /thread is unreadable/],
    ['non-array comments', {}, {}, /thread is unreadable/],
    ['comments at the list cap', Array.from({ length: GH_LIST_COMMENT_CAP }, () => advisory), {}, /may be truncated/, { commentsComplete: false }, 'thread-truncated'],
    ['comments above the list cap', Array.from({ length: GH_LIST_COMMENT_CAP + 1 }, () => advisory), {}, /may be truncated/, { commentsComplete: false }, 'thread-truncated'],
    ['malformed referral', [...comments, { ...advisory, body: '<!-- mandatory-referrals-v1: broken -->' }], {}, /malformed/],
    ['pending referral', [...comments, recordComment({ rulings: [], carried: [], superseded: [] })], {}, /no readable ruling/],
    ['referral-kind hold without records', comments, { kind: 'referral' }, /no referral record names/],
    ['same-head hold with no current advisory', [], {}, /no clean advisory accept/],
    ['same-head hold with a non-accept advisory outcome', [{ ...advisory, body: advisory.body.replace(/^\*\*Advisory outcome:\*\*\s*`?accept`?/im, '**Advisory outcome:** `pending-referral`') }], {}, /no clean advisory accept/],
    ['same-head hold with an advisory that states no outcome', [{ ...advisory, body: advisory.body.replace(/^\*\*Advisory outcome:\*\*.*$/im, '') }], {}, /no clean advisory accept/],
    ['same-head hold with an embedded accept then a real none outcome', [{ ...advisory, body: `${advisory.body}\n**Advisory outcome:** \`none\`` }], {}, /no clean advisory accept/],
    ['same-head hold with a newer outcome-less advisory', [advisory, { ...advisory, createdAt: '2999-01-01T00:00:00Z', body: advisory.body.replace(/^\*\*Advisory outcome:\*\*.*$/im, '') }], {}, /no clean advisory accept/],
    ['same-head hold with a newer malformed advisory note', [advisory, { ...advisory, createdAt: '2999-01-01T00:00:00Z', body: advisory.body.replace(/^Net basis:.*$/im, '') }], {}, /no clean advisory accept/],
    ['same-head hold with a second malformed outcome line', [{ ...advisory, body: `${advisory.body}\n**Advisory outcome:** \`123\`` }], {}, /no clean advisory accept/],
    ['same-head hold with a duplicate accept outcome line', [{ ...advisory, body: `${advisory.body}\n**Advisory outcome:** \`accept\`` }], {}, /no clean advisory accept/],
    ['one completed review with two attempts since wake stays paused', comments, { count: 1, attemptsSinceWake: 2 }, /no clean advisory accept/],
    ['two completed reviews with one attempt since wake stays paused', comments, { count: 2, attemptsSinceWake: 1 }, /no clean advisory accept/],
    ['same-head hold after two review attempts', comments, { count: 2, attemptsSinceWake: 2 }, /no clean advisory accept/],
    ['same-head hold whose review started after the advisory', comments, { reviewStartedAt: Date.parse('2999-01-01T00:00:00Z') }, /no clean advisory accept/],
    ['same-head hold that does not say when its review started', comments, { reviewStartedAt: null }, /no clean advisory accept/],
    ['same-head hold with an advisory older than the PR', comments, { }, /no clean advisory accept/, { createdAt: '2999-01-01T00:00:00Z' }],
    ['same-head hold with an unreadable comment on the thread', [advisory, { ...advisory, body: null }], {}, /no clean advisory accept/],
    ['same-head hold with a conflicting second Net basis line', [{ ...advisory, body: `${advisory.body}\nNet basis: \`${'1'.repeat(40)}..${'2'.repeat(40)}\`` }], {}, /no clean advisory accept/],
    ['same-head hold with a quoted advisory inside another comment', [{ ...advisory, body: `quoted example, not a review:\n\n${advisory.body}` }], {}, /no clean advisory accept/],
    ['same-head hold whose advisory note carries a fenced example', [{ ...advisory, body: `${advisory.body}\n\`\`\`\n**Advisory outcome:** \`accept\`\n\`\`\`` }], {}, /no clean advisory accept/],
    ['same-head hold whose advisory note carries a tilde-fenced example', [{ ...advisory, body: `${advisory.body}\n~~~\n**Advisory outcome:** \`accept\`\n~~~` }], {}, /no clean advisory accept/],
    ['same-head hold with a short-prefix advisory head', [{ ...advisory, body: advisory.body.replace(/(Net basis: `[a-f0-9]+\.\.)[a-f0-9]+`/i, '$1' + fx.headRefOid.slice(0, 1) + '`') }], {}, /no clean advisory accept/],
    ['same-head hold with a different full advisory head', [{ ...advisory, body: advisory.body.replace(fx.headRefOid, 'a'.repeat(40)) }], {}, /no clean advisory accept/],
    ['same-head hold with an untrusted advisory author', [{ ...advisory, author: { login: 'untrusted-contributor' }, authorAssociation: 'NONE' }], {}, /no clean advisory accept/],
    ['failed persistence', comments, { persistenceFailed: true }, /save failed/],
    ['no verdict', comments, { noVerdict: {} }, /no verdict ever landed/],
    ['ledger cause', comments, { cause: 'ledger-unreadable' }, /ledger cannot answer/],
    ['hold on another head', comments, { head: 'a'.repeat(40) }, /not on the live head/],
  ])('%s stays paused', (_name, thread, change, reason, prChange = {}, refusal = 'review-referrals-pending') => {
    const pr = held();
    // Mark full reads except the cap rows, which also pin the planner's earlier unmarked-page refusal.
    const out = resolved({ ...pr, comments: thread, commentsComplete: true, ...prChange, referralHold: { ...pr.referralHold, ...change } });
    expect(out.referralHoldAutoResolve).toMatchObject({ outcome: 'stay', why: expect.stringMatching(reason) });
    const p = plan(out);
    expect(p.dispatch).toEqual([]);
    expect(p.refusals.map(r => r.kind)).toEqual([refusal]);
  });

  it('a PR that is not review:human is not released by a no-finding advisory', () => {
    const pr = { ...held(), labels: [{ name: 'advisory:accepted' }] };
    expect(decide(pr, pr.referralHold)).toMatchObject({ outcome: 'stay', why: expect.stringMatching(/no clean advisory accept/) });
  });

  it('onClean=pause keeps a no-finding same-head hold', () => {
    const pr = held();
    const settings = { value: { enabled: true, onBlock: 'send-back', onClean: 'pause' }, sources: { onClean: 'env' } };
    expect(decide(pr, pr.referralHold, { settings })).toMatchObject({ outcome: 'stay', why: expect.stringMatching(/onClean=pause/) });
  });

  it('an unreadable live referral state keeps the hold', () => {
    const pr = held();
    Object.defineProperty(pr, 'body', { get() { throw new Error('thread read failed'); } });
    expect(decide(pr, pr.referralHold)).toMatchObject({ outcome: 'stay', why: expect.stringMatching(/state is unreadable/) });
  });

  it('re-derives the decision when a pending referral appears on the next pass', () => {
    const pr = held();
    expect(pr.referralHoldAutoResolve.outcome).toBe('resume');
    const next = resolved({ ...pr, comments: [...comments, recordComment({ rulings: [], carried: [], superseded: [] })] });
    expect(next.referralHoldAutoResolve.outcome).toBe('stay');
    expect(plan(next).refusals.map(r => r.kind)).toEqual(['review-referrals-pending']);
  });
});

describe('fail closed: anything unproven keeps the pause, and says why', () => {
  const fx = FX[5775];
  const pr = asPr(fx);
  const hold = { kind: 'same-head', head: fx.headRefOid, count: 1 };

  it('a pause on another head', () => {
    expect(decide(pr, { ...hold, head: 'a'.repeat(40) })).toMatchObject({ outcome: 'stay', why: 'the pause is not on the live head' });
  });
  it('a failed referral save (ledger-write-miss) or a no-verdict hold', () => {
    expect(decide(pr, { ...hold, persistenceFailed: true }).outcome).toBe('stay');
    expect(decide(pr, { ...hold, noVerdict: { exhausted: false } }).outcome).toBe('stay');
    expect(decide(pr, { ...hold, cause: 'ledger-unreadable' }).outcome).toBe('stay');
  });
  it('a ruling that is not readable on the thread never counts (a ledger-write-miss leaves the ledger row only)', () => {
    // The live-head record without its rulings, and no operator ruling comment: the thread proves no ruling.
    const strip = c => {
      const m = /<!-- mandatory-referrals-v1: (\S+) -->/.exec(c.body);
      if (!m) return c;
      const record = JSON.parse(decodeURIComponent(m[1]));
      if (record.head !== fx.headRefOid) return c;
      return { ...c, body: c.body.replace(m[1], encodeURIComponent(JSON.stringify({ ...record, rulings: [] }))) };
    };
    const comments = fx.comments.filter(c => !(c.author.login === 'chalbert' && c.body.startsWith('## Operator ruling'))).map(strip);
    expect(liveRecord({ ...fx, comments }).rulings).toEqual([]);
    const out = decide(asPr(fx, comments), hold);
    expect(out).toMatchObject({ outcome: 'stay', why: expect.stringMatching(/no readable ruling/) });
  });
  it('a malformed operator ruling on the live head', () => {
    const rec = liveRecord(fx);
    const good = operatorRuling(fx, { key: rec.referrals[0].key, runId: rec.runId, result: 'not-real', at: '2026-10-21T12:00:00.000Z' });
    // A truncated write: the trailer's payload no longer decodes, so the head it names is unknown.
    const bad = { ...good, body: good.body.replace(/: [A-Za-z0-9+/=]+ -->$/, ': e30tYnJva2Vu -->') };
    const out = decide(asPr(fx, [...fx.comments, bad]), hold);
    expect(out.outcome).toBe('stay');
  });
  it('records only on an older head, with no advisory on the live head, stay paused', () => {
    const f = FX[5800];
    const r = liveRecord(f);
    const other = '1'.repeat(40);
    const prOther = asPr({ ...f, headRefOid: other });
    expect(decide(prOther, { ...hold, head: other })).toMatchObject({ outcome: 'stay', why: expect.stringMatching(/no referral record names the live head/) });
    expect(r.head).toBe(f.headRefOid);
  });
  it('an operator carry the gate backs (source ruling on an older head) counts; the same ruling without the carry does not', () => {
    const f = FX[5800];
    const rec = liveRecord(f);
    const carry = rec.carried[0];
    const source = readReferralRecords(f.comments, { head: f.headRefOid }).records.find(r => r.head === carry.from.head && r.runId === carry.from.runId);
    expect(source).toBeTruthy();
    // The operator's not-real on the SOURCE head, and the carry rewritten as an operator-backed one (no rulingId).
    const opAt = '2026-10-21T15:45:00.000Z';
    const op = operatorRuling({ ...f, headRefOid: carry.from.head }, { key: carry.from.key, runId: carry.from.runId, result: 'not-real', at: opAt });
    const rewrite = (c, mutate) => {
      const m = /<!-- mandatory-referrals-v1: (\S+) -->/.exec(c.body);
      if (!m) return c;
      const record = JSON.parse(decodeURIComponent(m[1]));
      if (record.head !== f.headRefOid) return c;
      return { ...c, body: c.body.replace(m[1], encodeURIComponent(JSON.stringify(mutate(record)))) };
    };
    const at = f.comments.findIndex(c => c.createdAt > opAt);
    const base = [...f.comments.slice(0, at), op, ...f.comments.slice(at)];
    const withCarry = base.map(c => rewrite(c, r => ({ ...r, carried: r.carried.map(x => ({ ...x, from: { head: x.from.head, runId: x.from.runId, key: x.from.key } })) })));
    const hold = { kind: 'same-head', head: f.headRefOid, count: 1 };
    const gate = liveReferralState(asPr(f, withCarry), { repo, pr: 5800, cardReadable: noCards });
    expect(gate).toMatchObject({ pending: [], blocked: [], malformed: false });
    expect(decide(asPr(f, withCarry), hold)).toMatchObject({ outcome: 'resume', counts: { 'not-real': 2 } });
    // Without the carry entry, the older-head operator ruling proves nothing about the live head.
    const noCarry = base.map(c => rewrite(c, r => { const { carried, ...rest } = r; return rest; }));
    expect(decide(asPr(f, noCarry), hold).outcome).toBe('stay');
  });

  it('a carry whose live-head key differs from its source key still counts (the backing is keyed by the source)', () => {
    const f = FX[5800];
    const rec = liveRecord(f);
    const carry = rec.carried[0];
    const build = withUncountedCard => f.comments.map(c => {
      const m = /<!-- mandatory-referrals-v1: (\S+) -->/.exec(c.body);
      if (!m) return c;
      const record = JSON.parse(decodeURIComponent(m[1]));
      if (record.head !== f.headRefOid) return c;
      const ref = record.referrals.find(x => x.key === carry.key);
      const k = JSON.parse(ref.key); k[3] = `${k[3]}!`;
      const key = JSON.stringify(k);
      const referrals = record.referrals.map(x => (x.key === carry.key ? { ...x, key,
        finding: { ...x.finding, summary: `${x.finding.summary}!` }, ...(x.original ? { original: { ...x.original, summary: `${x.original.summary}!` } } : {}) } : x));
      const extraRulings = withUncountedCard ? [{ ...record.rulings[0], key, result: 'card', card: 'backlog/no-such-card.md',
        id: `${record.runId}:9`, rationale: 'uncounted: the card does not exist' }] : [];
      return { ...c, body: c.body.replace(m[1], encodeURIComponent(JSON.stringify({ ...record, referrals,
        rulings: [...record.rulings, ...extraRulings],
        carried: record.carried.map(x => (x.key === carry.key ? { ...x, key } : x)) }))) };
    });
    for (const withUncountedCard of [false]) {
      const comments = build(withUncountedCard);
      const gate = liveReferralState(asPr(f, comments), { repo, pr: 5800, cardReadable: noCards });
      expect(gate).toMatchObject({ pending: [], blocked: [], malformed: false });
      expect(decide(asPr(f, comments), { kind: 'same-head', head: f.headRefOid, count: 1 })).toMatchObject({ outcome: 'resume', counts: { 'not-real': 2 } });
    }
  });

  it('a superseded advisory duplicate the gate backs reads as the not-real that replaced it', () => {
    const rec = liveRecord(fx);
    const orig = rec.referrals[0];
    const ruling = rec.rulings.find(r => r.key === orig.key);
    const dupKey = JSON.stringify(['judgeAdvisory', orig.finding.file, orig.finding.line, `${orig.finding.summary} (duplicate wording)`]);
    const comments = fx.comments.map(c => {
      const m = /<!-- mandatory-referrals-v1: (\S+) -->/.exec(c.body);
      if (!m) return c;
      const record = JSON.parse(decodeURIComponent(m[1]));
      if (record.head !== fx.headRefOid) return c;
      const next = { ...record, referrals: [...record.referrals, { key: dupKey, seat: 'judgeAdvisory', finding: { ...orig.finding, summary: `${orig.finding.summary} (duplicate wording)` },
          original: { ...orig.original, summary: `${orig.finding.summary} (duplicate wording)` } }],
        superseded: [{ key: dupKey, reason: REFERRAL_SUPERSEDE_REASON, by: { runId: record.runId, key: orig.key, rulingId: ruling.id } }] };
      return { ...c, body: c.body.replace(m[1], encodeURIComponent(JSON.stringify(next))) };
    });
    const gate = liveReferralState(asPr(fx, comments), { repo, pr: 5775, cardReadable: noCards });
    expect(gate).toMatchObject({ pending: [], blocked: [], malformed: false });
    expect(liveRecord({ ...fx, comments }).referrals.map(r => r.key)).toContain(dupKey);
    expect(decide(asPr(fx, comments), hold)).toMatchObject({ outcome: 'resume', counts: { 'not-real': 2 } });
  });

  it('the kill switch turns it off', () => {
    expect(decide(pr, hold, { env: { WE_REFERRAL_HOLD_AUTO_RESOLVE: '0' } })).toBeNull();
  });
  it('a resume on a PR that is not review:human clears the hold and dispatches review even with a current advisory', () => {
    const p0 = enrich(fx);
    const pr = { ...p0, labels: [{ name: 'review:pending' }] };
    const p = plan(pr);
    expect(p.dispatch.map(d => d.kind)).toEqual(['review']);
    expect(p.refusals.some(r => r.kind === 'review-referrals-pending')).toBe(false);
    expect(p.notes.filter(n => n.kind === 'referral-hold-auto-resolved')).toEqual([expect.objectContaining({
      outcome: 'resume', next: 'review', head: fx.headRefOid,
    })]);
    expect(pr.labels).toEqual([{ name: 'review:pending' }]);
  });
});

describe('ruled parked heads: #5806-shaped pending and #5762-shaped human replays', () => {
  const fx = FX[5775];
  const rec = liveRecord(fx);
  const pending = options => ({ ...enrich(fx, options), labels: [{ name: 'review:pending' }] });
  const expectLabelsKept = (pr, p) => {
    const labels = pr.labels.map(l => l.name);
    for (const row of [...p.dispatch, ...p.refusals]) expect(row.labels).toEqual(labels);
    expect(p.dispatch.some(d => d.kind === 'accept')).toBe(false);
    expect(p.notes.some(n => /label/.test(n.kind))).toBe(false);
  };

  it('#5806-shaped: all not-real/card on the live head, one review and one attempt, re-arms review with no accept or label change', () => {
    const card = 'we:backlog/referral-follow-up.md';
    const cardReadable = ref => ref === card;
    const comments = fx.comments.map(c => {
      const m = /<!-- mandatory-referrals-v1: (\S+) -->/.exec(c.body);
      if (!m) return c;
      const record = JSON.parse(decodeURIComponent(m[1]));
      if (record.head !== fx.headRefOid) return c;
      const orig = record.referrals[0];
      const summary = `${orig.finding.summary} (second finding)`;
      const key = JSON.stringify([orig.seat, orig.finding.file, orig.finding.line, summary]);
      const second = { ...orig, key, finding: { ...orig.finding, summary }, original: { ...orig.original, summary } };
      return { ...c, body: c.body.replace(m[1], encodeURIComponent(JSON.stringify({ ...record,
        referrals: [...record.referrals, second], rulings: [...record.rulings,
          { ...record.rulings[0], id: `${record.runId}:9`, key, result: 'card', card }],
      }))) };
    });
    const pr = pending({ comments, cardReadable });
    expect(pr.referralHold).toMatchObject({ kind: 'same-head', head: fx.headRefOid, count: 1, attemptsSinceWake: 1 });
    expect(pr.referralHoldAutoResolve).toMatchObject({ outcome: 'resume', counts: { 'not-real': 1, card: 1 } });
    const p = plan(pr);
    expect(p.dispatch.map(d => d.kind)).toEqual(['review']);
    expect(p.refusals.some(r => r.kind === 'review-referrals-pending')).toBe(false);
    expect(p.notes).toContainEqual(expect.objectContaining({ kind: 'referral-hold-auto-resolved', outcome: 'resume', next: 'review' }));
    expectLabelsKept(pr, p);
    expect(pr.labels).toEqual([{ name: 'review:pending' }]);
  });

  it.each([
    ['two attempts', { attemptsSinceWake: 2 }, /head reviewed 2 time\(s\)/],
    ['two finished reviews', { count: 2, attemptsSinceWake: 2 }, /head reviewed 2 time\(s\)/],
    ['two finished reviews with an inconsistent attempt count', { count: 2 }, /head reviewed 1 time\(s\)/],
    ['unknown attempts', { attemptsSinceWake: undefined }, /ledger hold/],
  ])('#5806-shaped: %s stays paused with the bounds reason', (_name, change, reason) => {
    const pr = pending();
    pr.referralHold = { ...pr.referralHold, ...change };
    const p = plan(pr);
    expect(p.dispatch).toEqual([]);
    expect(p.refusals).toContainEqual(expect.objectContaining({ kind: 'review-referrals-pending',
      referralHoldAutoResolve: expect.objectContaining({ outcome: 'stay', why: expect.stringMatching(reason) }) }));
    expectLabelsKept(pr, p);
  });

  it.each([
    ['a different hold kind', { kind: 'referral' }],
    ['a different hold head', { head: 'a'.repeat(40) }],
    ['a no-verdict hold', { noVerdict: { exhausted: true } }],
  ])('#5806-shaped: %s cannot consume a resume', (_name, change) => {
    const pr = pending();
    pr.referralHold = { ...pr.referralHold, ...change };
    const p = plan(pr);
    expect(p.dispatch).toEqual([]);
    expect(p.refusals[0].kind).toBe('review-referrals-pending');
    expect(p.notes.some(n => n.kind === 'referral-hold-auto-resolved')).toBe(false);
    expectLabelsKept(pr, p);
  });

  it('#5806-shaped: a partial ruling with one pending finding keeps the hold', () => {
    const f = FX[5800];
    const comments = f.comments.map(c => {
      const m = /<!-- mandatory-referrals-v1: (\S+) -->/.exec(c.body);
      if (!m) return c;
      const record = JSON.parse(decodeURIComponent(m[1]));
      if (record.head !== f.headRefOid) return c;
      return { ...c, body: c.body.replace(m[1], encodeURIComponent(JSON.stringify({ ...record, rulings: [] }))) };
    });
    const pr = { ...enrich(f, { comments }), labels: [{ name: 'review:pending' }] };
    expect(liveReferralState(pr, { repo, pr: f.number, cardReadable: noCards }).pending).toHaveLength(1);
    expect(pr.referralHoldAutoResolve).toMatchObject({ outcome: 'stay', why: expect.stringMatching(/no readable ruling/) });
    const p = plan(pr);
    expect(p.dispatch).toEqual([]);
    expect(p.refusals[0].kind).toBe('review-referrals-pending');
    expectLabelsKept(pr, p);
  });

  it('#5762-shaped: review:human with a current advisory still refuses already-reviewed-head and keeps review:human', () => {
    const pr = enrich(fx);
    const p = plan(pr);
    expect(p.dispatch).toEqual([]);
    expect(p.refusals).toContainEqual(expect.objectContaining({ kind: 'already-reviewed-head',
      referralHoldAutoResolve: expect.objectContaining({ outcome: 'resume', next: 'human-review' }) }));
    expectLabelsKept(pr, p);
    expect(pr.labels).toEqual(fx.labels.map(name => ({ name })));
    expect(pr.labels).toContainEqual({ name: 'review:human' });
  });

  it('an operator ruling that replaces an earlier auto-policy ruling permits resume', () => {
    const subject = { key: rec.referrals[0].key, runId: rec.runId };
    const policy = operatorRuling(fx, { ...subject, result: 'block', actor: AUTO_POLICY_ACTOR, at: '2026-10-21T10:57:30.000Z' });
    const operator = operatorRuling(fx, { ...subject, result: 'not-real', at: '2026-10-21T10:58:00.000Z' });
    const pr = pending({ comments: [...fx.comments, policy, operator] });
    expect(pr.referralHoldAutoResolve).toMatchObject({ outcome: 'resume', counts: { 'not-real': 1 } });
    const p = plan(pr);
    expect(p.dispatch.map(d => d.kind)).toEqual(['review']);
    expectLabelsKept(pr, p);
  });

  it('#5806-shaped: an operator block still sends back to the fixer without acceptance or label changes', () => {
    const block = operatorRuling(fx, { key: rec.referrals[0].key, runId: rec.runId, result: 'block', at: '2026-10-21T10:58:00.000Z' });
    const pr = pending({ comments: [...fx.comments, block] });
    expect(pr.referralHoldAutoResolve).toMatchObject({ outcome: 'send-back', counts: { block: 1 } });
    const p = plan(pr);
    expect(p.dispatch.map(d => [d.kind, d.mode])).toEqual([['fix', 'block-ruled-referral']]);
    expectLabelsKept(pr, p);
  });
});

describe('policy: referralHoldAutoResolve is a setting (value and source logged), with a kill switch to the pause', () => {
  const fx = FX[5775];
  const hold = { kind: 'same-head', head: fx.headRefOid, count: 1 };
  it('standard: on, block → send-back, clean → resume; the tool file ships the same values', () => {
    expect(REFERRAL_HOLD_AUTO_RESOLVE_STANDARD).toEqual({ enabled: true, onBlock: 'send-back', onClean: 'resume' });
    const r = resolveReferralHoldAutoResolve({}, { log: () => {} });
    expect(r.value).toEqual({ enabled: true, onBlock: 'send-back', onClean: 'resume' });
    expect(Object.values(r.sources).every(v => ['standard', 'tool', 'platform'].includes(v))).toBe(true);
  });
  it('env beats the tool layer and is named as the source; invalid values are ignored', () => {
    const r = resolveReferralHoldAutoResolve({ WE_REFERRAL_HOLD_AUTO_RESOLVE: '0', WE_REFERRAL_HOLD_AUTO_RESOLVE_ON_BLOCK: 'pause',
      WE_REFERRAL_HOLD_AUTO_RESOLVE_ON_CLEAN: 'accept' }, { tool: { enabled: true, onBlock: 'send-back', onClean: 'resume' }, log: () => {} });
    expect(r.value).toEqual({ enabled: false, onBlock: 'pause', onClean: 'resume' });
    expect(r.sources).toMatchObject({ enabled: 'env', onBlock: 'env' });
    expect(r.sources.onClean).not.toBe('env');
  });
  it('a malformed (object) value in the tool layer never overrides a valid platform kill switch', () => {
    const { mkdtempSync, writeFileSync, rmSync } = require('node:fs');
    const { tmpdir } = require('node:os');
    const dir = mkdtempSync(join(tmpdir(), 'rhar-'));
    try {
      const file = join(dir, 'platform-preferences.json');
      writeFileSync(file, JSON.stringify({ referralHoldAutoResolve: { enabled: false, onClean: 'pause' } }));
      const r = resolveReferralHoldAutoResolve({ WE_PLATFORM_PREFERENCES_FILE: file },
        { tool: { enabled: { nested: true }, onClean: { nested: 'resume' } }, log: () => {} });
      expect(r.value).toMatchObject({ enabled: false, onClean: 'pause' });
      expect(r.sources).toMatchObject({ enabled: 'platform', onClean: 'platform' });
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('enabled=false is today\'s pause exactly: no answer, the plan refuses review-referrals-pending as before', () => {
    const settings = { value: { enabled: false, onBlock: 'send-back', onClean: 'resume' }, sources: { enabled: 'env' } };
    expect(decide(asPr(fx), hold, { settings })).toBeNull();
    const [held] = enrichPrsWithReferralHolds([asPr(fx)], { repo, readRuns: () => fx.runs, now: Date.parse(fx.capturedAt), env: {} });
    const [pr] = enrichPrsWithReferralHoldAutoResolve([held], { repo, settings, decide: (p, h, o) => decide(p, h, o) });
    expect(pr.referralHoldAutoResolve).toBeUndefined();
    expect(plan(pr).refusals.map(r => r.kind)).toEqual(['review-referrals-pending']);
  });
  it('onClean=pause keeps an all-not-real pause and says which setting and source did it', () => {
    const settings = { value: { enabled: true, onBlock: 'send-back', onClean: 'pause' }, sources: { onClean: 'tool' } };
    expect(decide(asPr(fx), hold, { settings })).toMatchObject({ outcome: 'stay',
      why: expect.stringMatching(/referralHoldAutoResolve\.onClean=pause \(source: tool\) keeps the pause/) });
  });
  it('onBlock=pause keeps a live-head block paused', () => {
    const rec = liveRecord(fx);
    const block = operatorRuling(fx, { key: rec.referrals[0].key, runId: rec.runId, result: 'block', at: '2026-10-21T10:58:00.000Z' });
    const settings = { value: { enabled: true, onBlock: 'pause', onClean: 'resume' }, sources: { onBlock: 'env' } };
    expect(decide(asPr(fx, [...fx.comments, block]), hold, { settings })).toMatchObject({ outcome: 'stay',
      why: expect.stringMatching(/onBlock=pause \(source: env\)/) });
  });
});

// Runtime policy reads use declared empty configuration in a private fixture, never checkout/host files.
const policyFixture = vi.hoisted(() => ({ root: null, file: null, unexpected: [] }));
vi.mock('node:fs', async original => {
  const fs = await original();
  return { ...fs, readFileSync(path, ...args) {
    if (!policyFixture.root) return fs.readFileSync(path, ...args);
    const name = String(path);
    if (name.startsWith(policyFixture.root + '/')) return fs.readFileSync(path, ...args);
    const configuration = name.includes('/scripts/') && name.endsWith('.json')
      || /\/\.claude\/(?:platform-preferences|operator-overrides)\.json$/.test(name);
    if (configuration) return fs.readFileSync(policyFixture.file, ...args);
    policyFixture.unexpected.push(name);
    throw Error('undeclared fixture read: ' + name);
  } };
});


vi.mock('node:child_process', async original => {
  const cp = await original();
  return { ...cp, ...Object.fromEntries(['exec', 'execSync', 'execFile', 'execFileSync', 'spawn', 'spawnSync'].map(method =>
    [method, (...args) => {
      if (!policyFixture.root) return cp[method](...args);
      policyFixture.unexpected.push(`child_process.${method}: ${String(args[0])}`);
      throw Error('fixture forbids external processes');
    }])) };
});

describe('positive human-race publication refusal (#7385)', () => {
  beforeEach(() => {
    policyFixture.root = mkdtempSync(join(tmpdir(), 'escalated-policy-'));
    policyFixture.cwd = vi.spyOn(process, 'cwd').mockReturnValue(policyFixture.root);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(ESC_NOW);
    policyFixture.file = join(policyFixture.root, 'policy.json');
    policyFixture.unexpected = [];
    writeFileSync(policyFixture.file, '{}');
  });
  afterEach(() => {
    const { root, unexpected } = policyFixture;
    policyFixture.root = null;
    policyFixture.cwd.mockRestore();
    vi.useRealTimers();
    rmSync(root, { recursive: true, force: true });
    expect(unexpected).toEqual([]);
  });

  const api = { hold: holdApi, core: coreApi, review: reviewApi, jury: juryApi };
  const run = options => rawRun(api, options);
  const note = (outcome = 'accept', head = ESC_HEAD, at) => renderedNote(api, outcome, head, at);
  const replay = options => scenario(api, options);

  const G = 'no referral record names the live head, and no clean advisory accept names the full live head';
  const refusalDiagnostic = `${G}; run ${run().id} read head ${ESC_HEAD.slice(0, 9)} without review:human and its verdict publication was refused by the human-ceremony gate; an operator re-arm runs the one owed advisory`;
  const missingAnchor = `${G}; no run record proves the head's review was refused by the human-ceremony gate, so it resumes on a new push or an explicit re-arm`;
  const counterFailure = n => `${G}; head reviewed ${n} time(s) and the PR still carries no advisory for it: the review's write-back fails`;
  const oldNote = () => note('accept', OLD_HEAD, '2026-11-24T08:21:00Z');
  const noReview = plan => expect(plan.dispatch.filter(r => r.kind === 'review')).toEqual([]);
  const stay = (options, why = G) => {
    const out = replay(options);
    expect(out.pr.referralHoldAutoResolve).toMatchObject({ outcome: 'stay', why });
    expect(out.pr.referralHoldAutoResolve.advisoryOwed).not.toBe(true);
    noReview(out.plan);
    return out;
  };
  const pure = (holdChange = {}, prChange = {}, settings = SETTINGS) => {
    const { pr } = replay();
    return holdApi.decideReferralHoldAutoResolve({ ...pr, ...prChange }, { ...pr.referralHold, ...holdChange },
      { repo: ESC_REPO, env: {}, settings, cardReadable: () => false });
  };

  it('#7385 shape: a positively anchored human-race head stays paused, names its refused run and the operator re-arm, and dispatches nothing', () => {
    const { pr, plan, attempts, roundCap } = replay(CAPTURED_OPTIONS);
    expect({ attempts, roundCap }).toEqual({ attempts: 1, roundCap: 5 });
    expect(pr.referralHold).toMatchObject({ count: 1, attemptsSinceWake: 1 });
    expect(pr.referralHold.publicationRefused).toEqual({ runId: run().id, head: ESC_HEAD, reason: 'human-race-record-refused' });
    expect(pr.referralHoldAutoResolve).toEqual({ outcome: 'stay', head: ESC_HEAD, why: refusalDiagnostic });
    expect(pr.referralHoldAutoResolve.advisoryOwed).toBeUndefined();
    expect(plan.dispatch).toEqual([]);
    expect(plan.refusals).toContainEqual(expect.objectContaining({ kind: 'review-referrals-pending',
      referralHoldAutoResolve: { outcome: 'stay', head: ESC_HEAD, why: refusalDiagnostic } }));
  });

  it.each(['accept', 'changes', 'pending-referral'])('after the advisory run the head is never re-reviewed: %s', outcome => {
    const comments = [note(outcome), ...(outcome === 'pending-referral' ? [pendingReferral(api)] : [])];
    expect(parseAdvisories(comments)[0].outcome).toBe(outcome);
    if (outcome === 'pending-referral') expect(readReferralRecords(comments).records).toHaveLength(1);
    const { pr, plan, attempts, roundCap } = replay({ runs: [run(), run({ id: 'review-pr-second', second: true, outcome })], comments,
      change: { labels: ['review:human', ...(outcome === 'accept' ? ['advisory:accepted'] : outcome === 'changes' ? ['advisory:changes'] : [])] } });
    expect({ attempts, roundCap }).toEqual({ attempts: 1, roundCap: 5 });
    if (outcome !== 'pending-referral') expect(pr.referralHold).toMatchObject({ count: 2, attemptsSinceWake: 2 });
    expect(pr.referralHoldAutoResolve).toMatchObject({ outcome: 'stay', why: expect.stringMatching(outcome === 'pending-referral' ? /still have no readable ruling/ : /no clean advisory accept/) });
    noReview(plan);
    if (outcome === 'changes') expect(plan.dispatch.every(r => r.kind === 'fix' && r.mode === 'advisory-fix')).toBe(true);
    else {
      expect(plan.dispatch).toEqual([]);
      expect(plan.refusals.map(r => r.kind)).toContain('review-referrals-pending');
    }
    if (outcome === 'accept') expect(coreApi.advisoryHeadMoveState(pr).owed).toBe(false);
  });

  it.each(['accept', 'changes', 'pending-referral'])('note posted but awaiting-advisory clear failed: no second review, and label repair clears it only for accept/changes (%s)', outcome => {
    const comments = [note(outcome), ...(outcome === 'pending-referral' ? [pendingReferral(api)] : [])];
    const { pr, plan } = replay({ runs: [run(), run({ id: 'review-pr-second', second: true, outcome })], comments,
      change: { labels: ['review:human', 'review:awaiting-advisory', ...(outcome === 'accept' ? ['advisory:accepted'] : outcome === 'changes' ? ['advisory:changes'] : [])] } });
    noReview(plan);
    const repair = planAdvisoryRepairLabels({ currentLabels: pr.labels, comments, headRefOid: ESC_HEAD });
    if (outcome === 'pending-referral') expect(repair).toEqual({ add: null, remove: [] });
    else expect(repair.remove).toContain('review:awaiting-advisory');
  });

  const malformedAnchors = [
    ['a: no pending', r => { delete r.pending; }],
    ['b: CI owner', r => { r.effects[2].error = 'CI still pending on reviewed head'; }],
    ['c: body-file owner', r => { Object.assign(r.effects[2], { status: 'pending', unknownAttempts: 0, error: '--body-file=gone is unreadable (ENOENT)' }); }],
    ['d: humanRequired', r => { r.findings.read.humanRequired = true; }],
    ['e: normalized human label', r => { r.findings.read.labels.push(' Review:Human '); }],
    ['f: non-string label', r => { r.findings.read.labels.push(null); }],
    ['f: sparse labels', r => { r.findings.read.labels.length++; }],
    ['g: resumed run', r => { r.resumeOf = {}; }],
    ['h: null effect', r => { r.effects.push(null); }],
    ['i: sparse effects', r => { r.effects.length++; }],
    ['j: throwing effects getter', r => { Object.defineProperty(r, 'effects', { get() { throw Error('unreadable effects'); } }); }],
    ['k: earlier applied advisory', r => { r.effects.push({ step: 'advise', type: 'review.advisory-note', status: 'applied' }); }],
    ['l: two failed swaps', r => { r.effects.push({ ...r.effects[2] }); }],
    ['m: outstanding other effect', r => { r.effects.push({ type: 'review.notice', status: 'pending' }); }],
    ['n: mixed-case head', r => { r.findings.read.netBasis.rev = ESC_HEAD.toUpperCase(); }],
    ['n: abbreviated head', r => { r.findings.read.netBasis.rev = ESC_HEAD.slice(0, 9); }],
    ['o: missing gate phrase', r => { r.effects[2].error = 'review-set-label.mjs refused before any write'; }],
    ['o: missing refusal phrase', r => { r.effects[2].error = 'gate-self: review:human is human-ceremony-only'; }],
    ['p: other head payload', r => { r.effects[2].payload.reviewedHead = OLD_HEAD; }],
    ['p: missing payload head', r => { delete r.effects[2].payload.reviewedHead; }],
    ['q: failed at stageVerdict', r => { r.effects[2].step = 'stageVerdict'; }],
    ['r: invalid run id', r => { r.id = '../escape'; }],
    ['missing labels', r => { delete r.findings.read.labels; }],
    ['non-array effects', r => { r.effects = {}; }],
    ['array effect', r => { r.effects.push([]); }],
  ];
  it.each(malformedAnchors)('human-race anchor absent or malformed keeps the same-head pause: %s', (name, mutate) => {
    const raw = run(); mutate(raw);
    const projected = holdApi.reviewRunEvidence(raw);
    expect(projected?.humanRaceRecordRefused).toBeUndefined();
    const { pr, plan } = replay({ runs: [raw] });
    expect(pr.referralHoldAutoResolve?.advisoryOwed).not.toBe(true);
    if (!/^[bcn]:/.test(name)) expect(pr.referralHoldAutoResolve).toMatchObject({ outcome: 'stay', why: missingAnchor });
    if (name.startsWith('n:')) expect(pr.referralHold).toBeNull();
    if (name.startsWith('b:')) expect(projected.ciHeldRecordRetry).toBeDefined();
    if (name.startsWith('c:')) expect(projected.retryableRecordEffect).toBe(true);
    if (!name.startsWith('n:')) noReview(plan);
  });

  it('anchor present but another release check fails: clean current-head accept keeps the original resume without advisoryOwed', () => {
    const { pr, plan } = replay({ comments: [note()] });
    expect(pr.referralHold).toMatchObject({ count: 1, attemptsSinceWake: 1 });
    expect(pr.referralHoldAutoResolve.outcome).toBe('resume');
    expect(pr.referralHoldAutoResolve.advisoryOwed).toBeUndefined();
    expect(plan.dispatch).toEqual([]);
    expect(plan.refusals.map(r => r.kind)).toContain('already-reviewed-head');
  });

  it.each([
    ['changes', () => [note('changes')]],
    ['outcome-less', () => [{ ...note(), body: note().body.replace(/^\*\*Advisory outcome:\*\*.*$/m, '') }]],
    ['fenced outcome', () => [{ ...note(), body: note().body.replace('**Advisory outcome:** `accept`', '```\n**Advisory outcome:** `accept`\n```') }]],
    ['duplicate outcome', () => [{ ...note(), body: note().body + '\n**Advisory outcome:** `accept`' }]],
    ['structured head without parseable advisory', () => [{ ...note(), body: note().body.replace(/^\*\*Verdict:\*\*.*$/m, '') }]],
    ['older head then newer other-head', () => [note('changes'), note('accept', OLD_HEAD, '2026-11-26T22:06:00Z')]],
    ['lone headless', () => [threadComment(`${ADVISORY_NOTE_MARKER}\nunpinned`)]],
    ['latest headless', () => [oldNote(), threadComment(`${ADVISORY_NOTE_MARKER}\nunpinned`)]],
    ['reviewed-sha', () => [threadComment(buildReviewedShaMarker(ESC_HEAD))]],
  ])('anchor present but another release check fails: %s', (_name, comments) => { stay({ comments: comments() }); });

  it.each([null, 42])('unreadable comment body %s stays at step 2 before unexplained labels, without throwing', body => {
    stay({ comments: [oldNote(), { body, author: { login: 'attacker' } }], change: { labels: ['review:human', 'advisory:accepted'] } });
  });
  it.each(['review:accepted', 'review:changes'])('conflicting verdict label %s refuses', label => {
    stay({ change: { labels: ['review:human', label] } });
  });
  it('absence of review:human refuses', () => {
    expect(pure({}, { labels: ['review:pending'] })).toMatchObject({ outcome: 'stay', why: G });
    const { pr } = replay();
    const changed = { ...pr, labels: ['review:pending'] };
    const { plan } = replay({ planOptions: { prs: [{ ...changed, referralHoldAutoResolve:
      holdApi.decideReferralHoldAutoResolve(changed, pr.referralHold, { repo: ESC_REPO, env: {}, settings: SETTINGS, cardReadable: () => false }) }] } });
    noReview(plan);
  });
  it('onClean has no effect on the anchored diagnostic stay; disabled gives null', () => {
    const settings = { value: { ...SETTINGS.value, onClean: 'pause' }, sources: { onClean: 'env' } };
    stay({ settings }, refusalDiagnostic);
    stay({ settings: SETTINGS }, refusalDiagnostic);
    expect(pure({}, {}, { value: { ...SETTINGS.value, enabled: false } })).toBeNull();
    expect(pure({ publicationRefused: undefined }, {}, settings).why).toBe(missingAnchor);
  });
  it.each([['advisory:accepted'], ['advisory:changes'], ['advisory:changes', 'advisory:accepted']])(
    'unexplained advisory label refuses with exact step 3 text: %j', (...labels) => {
      // it.each spreads an array row into arguments.
      const selected = labels.includes('advisory:accepted') ? 'advisory:accepted' : 'advisory:changes';
      stay({ comments: [], change: { labels: ['review:human', ...labels] } }, `${G}; ${selected} has no trusted parsed advisory; label repair or operator inspection is required`);
    });
  it.each([
    ['truncated', { commentsComplete: false }, /truncated/],
    ['pending referral', { comments: [pendingReferral(api)] }, /no readable ruling/],
    ['malformed referral', { comments: [threadComment('<!-- mandatory-referrals-v1: broken -->')] }, /malformed/],
  ])('existing incomplete-evidence stay: %s', (_name, change, why) => { stay({ change }, expect.stringMatching(why)); });

  it.each([
    ['untrusted reviewed-sha', () => [threadComment(buildReviewedShaMarker(ESC_HEAD))], true],
    ['untrusted head after trusted other', () => [threadComment(buildReviewedShaMarker(OLD_HEAD)), threadComment(buildReviewedShaMarker(ESC_HEAD))], true],
    ['untrusted other after trusted head', () => [threadComment(buildReviewedShaMarker(ESC_HEAD)), threadComment(buildReviewedShaMarker(OLD_HEAD))], false],
    ['untrusted headless after trusted headed', () => [oldNote(), threadComment(`${ADVISORY_NOTE_MARKER}\nunpinned`)], true],
  ])('trusted markers decide the diagnostic: %s', (_name, makeComments, anchorVisible) => {
    const comments = makeComments(); comments.at(-1).author = { login: 'attacker' };
    const { pr, plan } = replay({ comments });
    expect(pr.referralHoldAutoResolve).toEqual({ outcome: 'stay', head: ESC_HEAD, why: anchorVisible ? refusalDiagnostic : G });
    expect(plan.dispatch).toEqual([]);
  });

  const verdictNotes = () => [
    threadComment(`✅ review — accepted\n<!-- reviewed-sha: ${ESC_HEAD.slice(0, 9)} -->`),
    threadComment(`${BOUNCE_PREFIX}\n<!-- reviewed-sha: ${ESC_HEAD} -->`, '2026-11-25T20:00:00Z'),
    { ...note('changes'), body: note('changes').body.replace(ADVISORY_NOTE_MARKER, CONVERTED_ADVISORY_NOTE_MARKER) },
  ];
  it.each([0, 1, 2])('trusted review-verdict comment judging the head keeps the pause via f2 (%s)', index => {
    const c = verdictNotes()[index];
    expect(isReviewVerdictComment(c)).toBe(true);
    expect(verdictJudged(c, ESC_HEAD)).toBe(true);
    // Short accept stamps and converted notes are not parsed as a full reviewed-sha.
    if (index !== 1) expect(parseReviewedSha([c])).not.toBe(ESC_HEAD);
    const { pr } = stay({ comments: [c] });
    expect(coreApi.advisoryHeadMoveState(pr).owed).toBe(false);
  });
  it('an untrusted verdict naming the head is ignored', () => {
    const c = verdictNotes()[0]; c.author = { login: 'attacker' };
    const { pr, plan } = replay({ comments: [oldNote(), c] });
    expect(pr.referralHoldAutoResolve).toEqual({ outcome: 'stay', head: ESC_HEAD, why: refusalDiagnostic });
    expect(plan.dispatch).toEqual([]);
  });

  it.each([true, false])('counter failures take precedence over the anchor: newer counted attempt incomplete=%s', incomplete => {
    const { pr, plan } = replay({ runs: [run(), run({ id: 'review-pr-newer', second: true, incomplete })] });
    expect(pr.referralHold).toMatchObject({ count: incomplete ? 1 : 2, attemptsSinceWake: 2 });
    expect(pr.referralHold.publicationRefused).toBeUndefined();
    expect(pr.referralHoldAutoResolve).toMatchObject({ outcome: 'stay', why: counterFailure(2) });
    expect(plan.dispatch).toEqual([]);
  });
  it.each(['count', 'attemptsSinceWake'])('counter failures take precedence over anchor: missing, null or fractional %s', key => {
    for (const value of [undefined, null, 1.5]) {
      expect(pure({ [key]: value })).toMatchObject({ outcome: 'stay',
        why: `${G}; the pause does not say how many review attempts ran on this head (ledger hold), so the review is not resumed` });
    }
  });
  it.each([
    { head: OLD_HEAD, runId: 'review-pr-anchor', reason: 'human-race-record-refused' },
    { head: ESC_HEAD, runId: '', reason: 'human-race-record-refused' },
    { head: ESC_HEAD, runId: '../bad', reason: 'human-race-record-refused' },
    { head: ESC_HEAD, runId: 'review-pr-anchor', reason: 'other' },
  ])('head-bound anchor cannot be forged by an invalid hold (%j)', publicationRefused => {
    expect(pure({ publicationRefused })).toMatchObject({ outcome: 'stay', why: missingAnchor });
  });

  it.each(['pre-read', 'quota-only'])('an uncounted failure after the anchor never dispatches again: %s', kind => {
    const failed = run({ id: 'review-pr-uncounted', second: true, incomplete: true });
    if (kind === 'pre-read') delete failed.findings.read.netBasis;
    else {
      failed.seatTimings = [{ seat: 'judge', verdict: 'error', finishedAt: '2026-11-26T22:01:00Z' }];
      failed.telemetry = [{ step: 'judge', failureKind: 'provider-quota' }];
      expect(holdApi.reviewRunEvidence(failed)).toMatchObject({ incomplete: true, quotaOnly: true });
    }
    if (kind === 'pre-read') expect(holdApi.reviewRunEvidence(failed)).toBeNull();
    const { pr, plan } = replay({ runs: [run(), failed] });
    expect(pr.referralHold).toMatchObject({ count: 1, attemptsSinceWake: 1, publicationRefused: { runId: run().id } });
    expect(pr.referralHoldAutoResolve).toEqual({ outcome: 'stay', head: ESC_HEAD, why: refusalDiagnostic });
    expect(pr.referralHoldAutoResolve.advisoryOwed).toBeUndefined();
    expect(plan.dispatch).toEqual([]);
    expect(plan.refusals.map(row => row.kind)).toContain('review-referrals-pending');
  });
});
