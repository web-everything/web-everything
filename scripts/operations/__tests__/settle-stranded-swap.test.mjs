// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { buildVerdictComment } from '../../review-set-label.mjs';
import { buildLedgerEvent, buildVerdictRecord } from '../../lib/verdict-ledger.mjs';
vi.mock('../../lib/marker-authorship.mjs', () => ({
  isTrustedMarkerAuthor: c => c?.author?.login === 'fixture-bot',
  isOperatorAuthored: c => c?.author?.login === 'fixture-operator',
}));
import { proveAndSettle, settleStrandedSwap, main } from '../settle-stranded-swap.mjs';
import { newRunRecord } from '../run-record.mjs';
import { advance } from '../engine.mjs';
import { reviewRunEvidence, findResumableParkedRun } from '../../conveyor/review-referral-hold.mjs';
import { readDrainRedTeamEvidence, ABANDONED_REVIEW_AFTER_MS } from '../../lib/drain-red-team-evidence.mjs';
const head = 'a'.repeat(40);
const stagedAt = '2026-11-28T09:59:00.000Z';
const attempt = '2026-11-28T10:00:00.000Z';
const now = Date.parse(attempt) + ABANDONED_REVIEW_AFTER_MS;
const roots = [];
afterEach(() => { roots.splice(0).forEach(p => rmSync(p, { recursive: true, force: true })); });
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'settle-swap-')); roots.push(dir);
  const declaration = { steps: Array.from({ length: 14 }, (_, i) => ({ name: i === 12 ? 'record' : i === 13 ? 'ledgerEvents' : `step${i}` })) };
  const run = { ...newRunRecord({ id: 'review-pr-pr1-92f549da-9ab5-4cc4-8045-1be458d0de94', op: 'review-pr', input: { repo: 'fixture/repo', pr: 1 } }), cursor: 12,
    pending: { kind: 'effect', step: 'record', stepIndex: 12 }, verdict: { verdict: 'accept' },
    findings: { reduce: { referrals: [] }, confirm: 'accept', read: { repo: 'fixture/repo', pr: 1, netBasis: { rev: head } } },
    stepTimings: [{ step: 'read', stepIndex: 0, startedAt: '2026-11-28T09:00:00.000Z' },
      { step: 'advise', stepIndex: 10, startedAt: stagedAt, finishedAt: stagedAt, durationMs: 0 }],
    effects: [
      { stepIndex: 11, index: 0, type: 'review.write-up', status: 'applied', lastAttemptAt: stagedAt, payload: { body: 'Exact write-up.' } },
      { stepIndex: 12, index: 0, type: 'review.label-swap', status: 'pending', idempotent: false,
        error: null, unknownAttempts: 1, attempts: 1, lastAttemptAt: attempt,
        payload: { repo: 'fixture/repo', pr: 1, to: 'accepted', actor: 'fixture reviewer', channel: 'review-pr', reviewedHead: head, addLabel: 'review:accepted', removeLabels: ['review:pending'] } },
      { stepIndex: 12, index: 1, type: 'verdict-ledger.append', status: 'declared' },
      { stepIndex: 12, index: 2, type: 'review.notice', status: 'declared' },
    ].map(e => ({ ...e, key: `review-pr-pr1-92f549da-9ab5-4cc4-8045-1be458d0de94#${e.stepIndex}#${e.index}` })) };
  run.effects[0].payload.body = `Exact write-up.\nRun: ${run.id}\n**Decision:** \`accept\` — recorded by fixture reviewer`;
  const live = { pr: { state: 'OPEN', headRefOid: head, labels: [{ name: 'review:accepted' }, { name: 'other' }] },
    comments: [{ id: 'comment-1', author: { login: 'fixture-bot' }, createdAt: attempt,
      body: buildVerdictComment({ to: 'accepted', actor: 'fixture reviewer', channel: 'review-pr', headSha: head, body: run.effects[0].payload.body }) }] };
  live.ledger = { status: 'ok', rows: [
    buildVerdictRecord({ repo: 'fixture/repo', pr: 1, verdict: 'accepted', at: attempt, source: 'fixture', headSha: head }),
    { ...buildLedgerEvent({ repo: 'fixture/repo', pr: 1, type: 'review-run', headSha: head, phase: 'completed', posted: true, at: attempt, source: 'review-pr' }),
      id: `review-pr:${createHash('sha256').update(`${run.id}#13#0\nreview-run`).digest('hex')}` },
  ] };
  const store = { read: vi.fn(() => structuredClone(run)), write: vi.fn() };
  return { dir, run, live, declaration, now, store,
    readLedger: vi.fn(() => live.ledger), readPrState: vi.fn(() => live.pr), readComments: vi.fn(() => live.comments) };
}
async function apply(f, extra = {}) { return settleStrandedSwap({ ...f, runId: f.run.id, apply: true, ...extra }); }
it('proves exactly at quiet boundary, writes once, preserves counters and skips all sinks', async () => {
  const f = fixture(); const original = structuredClone(f.run);
  const result = await apply(f);
  expect(result.refusal).toBeUndefined(); expect(f.store.write).toHaveBeenCalledTimes(1); expect(f.store.write).toHaveBeenCalledWith(result.run);
  expect(f.run).toEqual(original);
  expect(result.run).toMatchObject({ pending: null, cursor: 14, settled: { ledgerWrites: 0,
    skippedEffects: ['review-pr-pr1-92f549da-9ab5-4cc4-8045-1be458d0de94#12#1', 'review-pr-pr1-92f549da-9ab5-4cc4-8045-1be458d0de94#12#2'], skippedSteps: ['ledgerEvents'] } });
  expect(result.run.effects[1]).toMatchObject({ status: 'applied', attempts: 1, unknownAttempts: 1,
    result: { reconciled: true, provedFromLiveState: true, settledBy: 'settle-stranded-swap',
      evidence: { head, comment: { id: 'comment-1', bodyMatched: true } } } });
  expect(result.run.effects.slice(2)).toEqual(original.effects.slice(2)); expect(result.run).not.toHaveProperty('outcome');
  expect(proveAndSettle(result.run, f.live, f).refusal).toBeTruthy();
  expect(advance(result.run, { registry: { get: () => f.declaration } })).toBe(result.run);
  const evidence = reviewRunEvidence(result.run);
  expect(evidence).not.toHaveProperty('retryableRecordEffect'); expect(evidence).not.toHaveProperty('ciHeldRecordRetry');
  expect(findResumableParkedRun({ number: 1, headRefOid: head, comments: [] }, [evidence], { repo: 'fixture/repo', now })).toBeNull();
  const drain = run => readDrainRedTeamEvidence({ repo: 'fixture/repo', pr: 1, head, runsDir: f.dir,
    env: { WE_SHARED_RUNS_DIR: join(f.dir, 'runs') }, list: () => [run.id], read: () => run,
    stat: () => ({ mtimeMs: now }), scanSettings: { file: {}, platform: {}, env: {}, log: () => {} },
    readScorecards: () => [], now, host: 'fixture-host', namespace: 'fixture-ns', isAlive: () => false, readPidStart: () => null });
  expect(drain(f.run).reason).toBe('review-unfinished');
  expect(drain(result.run)).toMatchObject({ loopPayload: result.run, scheduled: true, inFlight: false, recorded: false });
});
it.each([
  ['wrong operation', f => f.run.op = 'other'], ['resumeOf', f => f.run.resumeOf = {}],
  ['settled', f => f.run.settled = {}], ['cursor mismatch', f => f.run.cursor = 11],
  ['pending kind', f => f.run.pending.kind = 'confirm'], ['pending step', f => f.run.pending.step = 'other'],
  ['pending index', f => f.run.pending.stepIndex = 11], ['declaration step', f => f.declaration.steps[12].name = 'other'],
  ['later step', f => f.declaration.steps.push({ name: 'extra' })],
  ['missing effect', f => f.run.effects.pop()], ['extra effect', f => f.run.effects.push({ ...f.run.effects[3], index: 3 })],
  ['later effect', f => f.run.effects.push({ ...f.run.effects[3], stepIndex: 13 })],
  ['earlier unapplied', f => f.run.effects[0].status = 'pending'], ['empty write-up', f => f.run.effects[0].payload.body = ''],
  ['swap error', f => f.run.effects[1].error = 'failed'], ['changes target', f => f.run.effects[1].payload.to = 'changes'],
  ['wrong reviewed head', f => f.run.effects[1].payload.reviewedHead = 'b'.repeat(40)],
  ['idempotent swap', f => f.run.effects[1].idempotent = true], ['swap status', f => f.run.effects[1].status = 'applied'],
  ['ledger status', f => f.run.effects[2].status = 'applied'], ['notice type', f => f.run.effects[3].type = 'other'],
  ['changes verdict', f => f.run.verdict.verdict = 'changes'], ['confirm', f => f.run.findings.confirm = 'changes'],
  ['bad attempt', f => f.run.effects[1].lastAttemptAt = 'invalid'], ['not quiet', f => f.now--],
  ['closed PR', f => f.live.pr.state = 'CLOSED'], ['moved head', f => f.live.pr.headRefOid = 'b'.repeat(40)],
  ['missing label', f => f.live.pr.labels = []], ['removal present', f => f.live.pr.labels.push({ name: 'review:pending' })],
  ['zero comments', f => f.live.comments = []], ['two before body filter', f => f.live.comments.push({ ...f.live.comments[0], id: 'second', body: `<!-- reviewed-sha: ${head} -->` })],
  ['old comment', f => f.live.comments[0].createdAt = '2026-11-28T09:59:59Z'],
  ['untrusted', f => f.live.comments[0].author.login = 'stranger'], ['body mismatch', f => f.live.comments[0].body = `<!-- reviewed-sha: ${head} -->`],
  ['bad comment time', f => f.live.comments[0].createdAt = 'invalid'],
  ['operator veto', f => f.live.comments.push({ id: 'veto', author: { login: 'fixture-operator' }, body: 'Stop', createdAt: attempt })],
  ['bad read start', f => f.run.stepTimings[0].startedAt = 'invalid'],
  ['incomplete comments', f => f.readComments = () => ({ comments: f.live.comments, complete: false })],
  ['comment read throws', f => f.readComments = () => { throw Error('pagination missed'); }],
  ['PR read throws', f => f.readPrState = () => { throw Error('unreadable'); }],
  ['CAS changed', f => f.store.read.mockReturnValueOnce(structuredClone(f.run)).mockReturnValue({ ...f.run, changed: true })],
])('refuses %s with zero writes', async (_, mutate) => {
  const f = fixture(); mutate(f); const result = await apply(f);
  expect(result.refusal).toBeTruthy(); expect(f.store.write).not.toHaveBeenCalled();
});
it('allows prevention-outstanding and dry run never writes', async () => {
  const f = fixture(); f.run.verdict.verdict = 'prevention-outstanding';
  f.run.effects[0].payload.body = f.run.effects[0].payload.body.replace('`accept`', '`prevention-outstanding`');
  f.live.comments[0].body = buildVerdictComment({ ...f.run.effects[1].payload, headSha: head, body: f.run.effects[0].payload.body });
  expect((await apply(f, { apply: false })).run).toBeTruthy(); expect(f.store.write).not.toHaveBeenCalled();
});
it('CLI prints resolved directory, predicate and evidence; apply prints written record', async () => {
  const f = fixture(); const lines = [];
  const ports = { dir: f.dir, store: f.store, resolve: () => ({ declaration: f.declaration }),
    readLedger: f.readLedger, readPrState: f.readPrState, readComments: f.readComments, now: () => now, print: s => lines.push(s) };
  expect(await main(['--run=review-pr-pr1-92f549da-9ab5-4cc4-8045-1be458d0de94'], ports)).toBe(0);
  expect(lines.join('')).toContain(f.dir); expect(lines.join('')).toContain('proven'); expect(lines.join('')).toContain('comment-1');
  expect(f.store.write).not.toHaveBeenCalled();
  expect(await main(['--run=review-pr-pr1-92f549da-9ab5-4cc4-8045-1be458d0de94', '--apply'], ports)).toBe(0); expect(lines.join('')).toContain('settled');
  expect(await main(['--run=review-pr-pr1-92f549da-9ab5-4cc4-8045-1be458d0de94', '--unknown'], ports)).toBe(2);
});

it('settles when local write-up staging precedes the swap attempt and its posted comment', async () => {
  const f = fixture();
  f.live.comments[0].createdAt = '2026-11-28T10:00:10.000Z';
  expect(Date.parse(f.run.effects[0].lastAttemptAt)).toBeLessThan(Date.parse(f.run.effects[1].lastAttemptAt));
  expect(Date.parse(f.run.effects[1].lastAttemptAt)).toBeLessThan(Date.parse(f.live.comments[0].createdAt));
  const result = await apply(f);
  expect(result.refusal).toBeUndefined();
  expect(result.evidence).toMatchObject({ attemptAt: attempt, comment: { createdAt: f.live.comments[0].createdAt } });
  expect(f.store.write).toHaveBeenCalledTimes(1);
});
it('refuses a matching comment between local write-up staging and the swap attempt with zero writes', async () => {
  const f = fixture();
  f.live.comments[0].createdAt = '2026-11-28T09:59:30.000Z';
  expect(Date.parse(f.run.effects[0].lastAttemptAt)).toBeLessThan(Date.parse(f.live.comments[0].createdAt));
  expect(Date.parse(f.live.comments[0].createdAt)).toBeLessThan(Date.parse(f.run.effects[1].lastAttemptAt));
  const result = await apply(f);
  expect(result.refusal).toContain('expected exactly one trusted head/time comment');
  expect(f.store.write).not.toHaveBeenCalled();
});

it.each([
  ['missing reconciliation', f => f.live.ledger.rows.shift(), 'ledger reconciliation not proven'],
  ['missing review-run', f => f.live.ledger.rows.pop(), 'review-run bookkeeping not proven'],
  ['missing referral bookkeeping', f => { f.run.findings.reduce.referrals = [{ seat: 'security', original: { file: 'fixture.mjs', line: 1, claim: 'fixture defect' } }]; }, 'referral bookkeeping not proven'],
  ['unreadable ledger', f => f.live.ledger = { status: 'unreadable' }, 'ledger evidence unavailable'],
  ['ledger read throws', f => f.readLedger = () => { throw Error('fixture failure'); }, 'record or live read failed'],
  ...['review:changes', 'review:human', 'review:held-mechanical', 'red-team:blocked', 'red-team:pending'].map(label =>
    [`live hold ${label}`, f => f.live.pr.labels.push({ name: label }), 'live hold label present']),
  ['quoted write-up with different verdict', f => f.live.comments[0].body = `🔁 review — changes requested\n\n${f.live.comments[0].body}`, 'write-up body mismatch'],
  ['other run comment', f => f.live.comments[0].body = f.live.comments[0].body.replace(f.run.id, `${f.run.id}-other`), 'write-up body mismatch'],
])('audit: refuses %s with zero writes', async (_, mutate, reason) => {
  const f = fixture(); mutate(f);
  const result = await apply(f);
  expect(result.refusal).toContain(reason);
  expect(f.store.write).not.toHaveBeenCalled();
});
