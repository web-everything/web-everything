/**
 * Card xbizuci — `review.speculativeRedTeam`: the review job starts the post-accept red team beside the review loop
 * and keeps it only when the review accepts. No real process, model, git or GitHub call: every effect is a fake.
 */
import { gqlAccount, restAccount } from '../../lib/__tests__/helpers/our-account-facts.mjs';
import { describe, it, expect, vi } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnKeepAlive } from '../../lib/test-keepalive.mjs';

import { createReviewJobIo, runReviewJob, settleSpeculativeRedTeam, settleSpeculativeSeats } from '../review-job.mjs';
import {
  speculateRedTeam, finishSpeculativeRedTeam, runRedTeam, buildRedTeamDiscardRow, reserveSeatCalls,
  RED_TEAM_DISCARD_DISPATCH_KIND, redTeamReadFingerprint, recordDiscardedRedTeam, ACTIVE_SEAT_PIDS, killActiveSeats,
} from '../review-extra-seats.mjs';
import { validateScorecard } from '../../conveyor/run-scorecard-store.mjs';
import { redTeamEnqueueHold } from '../../lib/drain-queue-safety.mjs';
import { readDrainRedTeamEvidence, recordRedTeamStatus } from '../../lib/drain-red-team-evidence.mjs';
import { newRunRecord, writeRun } from '../run-store.mjs';
import { renderRedTeamComment } from '../review-extra-seats.mjs';
import { liveResultGateState, parseRedTeamComment, redTeamGateMarker, redTeamResultId } from '../../lib/red-team-gate.mjs';
import { buildRoundExtensionComment } from '../../conveyor/round-extension-mark.mjs';

const REPO = 'web-everything/web-everything';
// Which results count (edit history, author) is held by rebase-verdict-carry.test.mjs; here every fixture result counts.
vi.mock('../../lib/red-team-result-counts.mjs', async original => ({ ...await original(), uncountedRedTeamResult: () => null }));
const REV = 'a'.repeat(40);
const NOW = Date.parse('2026-10-10T14:00:00Z');

const read = (rev = REV) => ({
  title: 'fix the thing', body: 'Claims: adds a guard.', diffText: 'diff --git a/x.mjs b/x.mjs\n+export const f = (n) => 10 / n;\n',
  netChangedFiles: ['x.mjs'], netBasis: { base: 'b'.repeat(40), rev },
});
const payload = (verdict, r = read()) => ({
  runId: 'review-pr-1', stopped: 'complete', verdict: { verdict, loop: { outcome: 'converged' } },
  findings: { read: r, judge: { findings: [] }, judgeSecurity: { findings: [] } },
});
/** Card xyyuvyz — the `review:human` advisory-accept shape (#4722): `needs-human` only because the human gate applies, panel all accept. */
const advisoryAccept = (r = read()) => {
  const lensVerdicts = { correctness: 'accept', security: 'accept', simplicity: 'accept' };
  const p = payload('needs-human', r);
  p.verdict = { ...p.verdict, loop: { outcome: 'escalated' }, humanRequired: true, lenses: Object.keys(lensVerdicts), lensVerdicts, findings: [], admittedFindings: [] };
  return p;
};

// ── the job ──────────────────────────────────────────────────────────────────────────────────────────────────────

const PASS = { status: 'speculated', rev: REV, callId: 'call-1', provider: 'codex', findings: [], timings: { startedAt: 0, readAt: 5, finishedAt: 50 } };

function jobIo({ verdict = 'accept', setting = { value: 'on', enabled: true, source: 'standard', invalid: [] }, spec = PASS, finish, over = {} } = {}) {
  const calls = [];
  const io = {
    root: '/daemon',
    now: (() => { let t = 1_000; return () => { t += 10; return t; }; })(),
    newActorId: () => 'actor',
    readPrevCompletion: () => null,
    report: () => {},
    readRequestOwner: () => 'ours',
    claim: () => ({ ok: true }),
    updateRecord: () => {},
    unclaim: () => {},
    redTeamStatus: () => {},
    prepareLane: () => ({ head: 'a'.repeat(40) }),
    acquireLane: () => ({ lanePath: '/lanes/lane-7' }),
    runLoop: (o) => { calls.push(['loop', o.readSink ?? null]); return { status: 0, stdout: JSON.stringify(payload(verdict)), stderr: '' }; },
    releaseLane: () => {},
    log: (l) => calls.push(['log', l]),
    runRedTeam: () => { calls.push(['sequential']); return { status: 'ran', foldedVerdict: 'accept', findings: [], comment: { status: 'posted' } }; },
    runRedTeamGate: () => { calls.push(['gate']); return { status: 'ok', outcome: 'advisory' }; },
    speculativeRedTeamSetting: () => setting,
    startSpeculativeRedTeam: (o) => { calls.push(['start', o.lanePath]); return { pid: 4242, readSink: '/jobs/sink.json', passFile: '/jobs/pass.json', startedAt: Date.now() }; },
    awaitSpeculativeRedTeam: () => { calls.push(['await']); return { spec, waitedMs: 3 }; },
    cancelSpeculativeRedTeam: () => { calls.push(['cancel']); return { spec, reserved: spec ? { callId: spec.callId } : null }; },
    finishSpeculativeRedTeam: (o) => { calls.push(['finish', o.loopPayload.verdict.verdict]); return finish ?? { status: 'ran', foldedVerdict: 'accept', findings: [], comment: { status: 'posted' } }; },
    recordDiscardedRedTeam: (o) => { calls.push(['discard-row', o.reason]); return { status: 'recorded' }; },
    cleanupSpeculativeRedTeam: () => calls.push(['cleanup']),
    ...over,
  };
  return { io, calls };
}
const kinds = (calls) => calls.filter((c) => c[0] !== 'log').map((c) => c[0]);

describe('runReviewJob under review.speculativeRedTeam', () => {
  const counters = calls => calls.filter(c => c[0] === 'log' && c[1].includes('speculative-red-team counters:')).map(c => c[1]);

  it.each(['usage limit', 'weekly limit', 'outage', 'queue cap', 'seat quota hold'])('skips speculation for a current infra block: %s', error => {
    const { io, calls } = jobIo({ over: {
      now: () => NOW,
      readPrevCompletion: () => ({ status: 'done', outcome: 'blocked-on-infra', label: error, sessionId: 'historical-job', updatedAt: new Date(NOW - 1000).toISOString() }),
      runLoop: () => ({ status: 1, stdout: JSON.stringify({ stopped: 'step-refused', error }), stderr: '' }),
    } });
    const out = runReviewJob({ pr: 10, repo: REPO, pid: 1 }, io);
    expect(out.outcome).toBe('blocked-on-infra');
    expect(kinds(calls)).not.toContain('start');
    expect(kinds(calls)).not.toContain('sequential');
    expect(out.redTeam).toBeUndefined();
    expect(counters(calls)).toEqual([expect.stringContaining('started=0 used=0 discarded-infra=0 discarded-parked=0 discarded-bounced=0 stale=0 skipped-infra=1')]);
  });

  it('starts beside the loop with a read sink and finishes with the jurors findings', () => {
    const p = payload('accept');
    p.findings.judge.findings = [{ summary: 'juror finding', file: 'x.mjs' }];
    let started = false;
    const { io, calls } = jobIo({ over: {
      runLoop: o => { expect(started).toBe(true); expect(o.readSink).toBe('/jobs/sink.json'); return { status: 0, stdout: JSON.stringify(p), stderr: '' }; },
      startSpeculativeRedTeam: o => { started = true; expect(o.loopPayload).toBeUndefined(); return { pid: 4242, readSink: '/jobs/sink.json', startedAt: Date.now() }; },
      finishSpeculativeRedTeam: o => { expect(o.loopPayload).toEqual(p); return { status: 'ran', foldedVerdict: 'accept' }; },
    } });
    const out = runReviewJob({ pr: 10, repo: REPO, pid: 1 }, io);
    expect(out.redTeamSpeculative.decision).toBe('finish');
    expect(counters(calls)).toEqual([expect.stringContaining('started=1 used=1 discarded-infra=0 discarded-parked=0 discarded-bounced=0 stale=0 skipped-infra=0')]);
  });

  it('fails closed on unreadable infra evidence, leaving the review itself running', () => {
    const { io, calls } = jobIo({ over: { reviewInfraBlock: () => { throw Error('unreadable'); } } });
    runReviewJob({ pr: 10, repo: REPO, pid: 1 }, io);
    expect(kinds(calls)).not.toContain('start');
    expect(kinds(calls)).toContain('loop');
    expect(counters(calls)).toEqual([expect.stringContaining('skipped-infra=1')]);
  });

  it.each(['usage limit', 'weekly limit', 'outage', 'queue cap', 'seat quota hold'])('discards and counts infra first discovered by the loop: %s', error => {
    const { io, calls } = jobIo({ over: {
      reviewInfraBlock: () => null,
      runLoop: () => ({ status: 1, stdout: JSON.stringify({ stopped: 'step-refused', error }), stderr: '' }),
    } });
    expect(runReviewJob({ pr: 10, repo: REPO, pid: 1 }, io).outcome).toBe('blocked-on-infra');
    expect(kinds(calls)).toEqual(['start', 'cancel', 'discard-row', 'cleanup']);
    expect(counters(calls)).toEqual([expect.stringContaining('started=1 used=0 discarded-infra=1 discarded-parked=0 discarded-bounced=0 stale=0 skipped-infra=0')]);
  });

  it.each([['parked', 'needs-human'], ['bounced', 'changes']])('counts discarded-%s', (outcome, verdict) => {
    const { io, calls } = jobIo({ verdict, over: {
      runLoop: () => ({ status: 0, stdout: JSON.stringify({ ...payload(verdict), stopped: outcome === 'parked' ? 'confirm' : 'complete' }), stderr: '' }),
    } });
    expect(runReviewJob({ pr: 10, repo: REPO, pid: 1 }, io).outcome).toBe(outcome);
    expect(counters(calls)).toEqual([expect.stringContaining(`discarded-${outcome}=1`)]);
  });

  it('counts a stale read and falls back to sequential completion', () => {
    const { io, calls } = jobIo({ finish: { status: 'stale', reason: 'different read' } });
    runReviewJob({ pr: 10, repo: REPO, pid: 1 }, io);
    expect(kinds(calls)).toContain('sequential');
    expect(counters(calls)).toEqual([expect.stringContaining('stale=1 skipped-infra=0')]);
  });

  it('uses the shared infra cooloff and resumes after expiry', () => {
    for (const expired of [false, true]) {
      const { io, calls } = jobIo({ over: {
        now: () => NOW,
        readPrevCompletion: () => ({ status: 'done', outcome: 'blocked-on-infra', label: 'lane-deferrals:3', updatedAt: new Date(NOW - (expired ? 24 * 60 * 60_000 : 1_000)).toISOString() }),
      } });
      runReviewJob({ pr: 10, repo: REPO, pid: 1 }, io);
      expect(kinds(calls).includes('start')).toBe(expired);
    }
  });

  it('the real infra reader reuses quota holds and queue admission and refuses unreadable state', () => {
    const make = overrides => createReviewJobIo({ env: {}, readSeatRecords: () => [],
      seatAvailable: p => p === 'codex', queueBaseline: () => ({ slots: 1, backlogMinutes: 0, maxWaitMinutes: 1000 }), ...overrides });
    expect(make({}).reviewInfraBlock()).toBeNull();
    const quota = provider => [{ provider, dispatchKind: 'review-seat', status: 'quota-exhausted', scoredAt: new Date().toISOString(), quotaResetsAt: new Date(Date.now() + 3600_000).toISOString() }];
    expect(make({ readSeatRecords: () => quota('claude') }).reviewInfraBlock()).toContain('quota exhausted');
    expect(make({ readSeatRecords: () => quota('codex') }).reviewInfraBlock()).toContain('quota-held');
    // The shared queue policy exempts review work; do not invent a second cap.
    expect(make({ queueBaseline: () => ({ slots: 1, backlogMinutes: 1000, maxWaitMinutes: 1 }) }).reviewInfraBlock()).toBeNull();
    expect(() => make({ queueBaseline: () => ({ bypassed: 'error' }) }).reviewInfraBlock()).toThrow('unreadable');
    expect(() => make({ readSeatRecords: () => null }).reviewInfraBlock()).toThrow('unreadable');
    expect(() => make({ queueBaseline: () => ({}) }).reviewInfraBlock()).toThrow('incomplete');
  });

  it('the actual carry comment releases queue admission without starting another review or red team', () => {
    const head = 'b'.repeat(40);
    const comments = [
      { author: { login: 'web-everything', ...gqlAccount('web-everything') }, body: `<!-- reviewed-sha: ${REV} -->` },
      { author: { login: 'web-everything', ...gqlAccount('web-everything') }, body: renderRedTeamComment({ pr: 10, rev: REV, findings: [], provider: 'codex', model: 'm', recheckStatus: 'ok', foldedVerdict: 'accept' }) },
    ];
    const { io, calls } = jobIo({ over: {
      carryAcrossRebaseSetting: () => ({ value: 'on', source: 'test' }),
      readCarryEvidence: () => ({ headSha: head, comments }),
      contributionPatchId: () => 'c'.repeat(40),
      restampVerdict: () => ({ ok: true }),
      postCarryComment: ({ body }) => comments.push({ user: { login: 'web-everything[bot]', ...restAccount('web-everything[bot]') }, body }),
    } });
    expect(runReviewJob({ pr: 10, repo: REPO, pid: 1 }, io).outcome).toBe('carried');
    expect(kinds(calls)).toEqual([]);
    expect(redTeamEnqueueHold({ loopPayload: payload('accept'), comments, pr: 10, head, env: {} })).toBeNull();
  });

  // PR #5482 operator ruling: a carry moves only the gate decisions made on the result it carries.
  it('a carry never moves an earlier same-head result\'s gate outcome onto the newer result it carries', () => {
    const head = 'b'.repeat(40);
    const degraded = summary => renderRedTeamComment({ pr: 10, rev: REV, provider: 'codex', model: 'm', recheckStatus: 'ok', foldedVerdict: 'changes',
      findings: [{ summary, category: 'edge-case', impactIfUnfixed: 'degraded', confirmedByRecheck: true }] });
    const bot = body => ({ author: { login: 'web-everything', ...gqlAccount('web-everything') }, body });
    const run = comments => {
      const { io } = jobIo({ over: {
        carryAcrossRebaseSetting: () => ({ value: 'on', source: 'test' }),
        readCarryEvidence: () => ({ headSha: head, comments }),
        contributionPatchId: () => 'c'.repeat(40),
        restampVerdict: () => ({ ok: true }),
        postCarryComment: ({ body }) => comments.push(bot(body)),
      } });
      expect(runReviewJob({ pr: 10, repo: REPO, pid: 1 }, io).outcome).toBe('carried');
      return [...liveResultGateState(comments, 10, head).outcomes];
    };
    const carded = bot(redTeamGateMarker(10, REV, 'card-queued'));
    expect(run([bot(`<!-- reviewed-sha: ${REV} -->`), bot(degraded('old')), carded, bot(degraded('new'))])).toEqual([]);
    expect(run([bot(`<!-- reviewed-sha: ${REV} -->`), bot(degraded('old')), carded])).toEqual(['card-queued']);
  });

  // Codex guard audit of the round-grant fix: one carry comment would flatten record order and lose a grant's position
  // between a round-cap and a later sent-back. The carry never moves a send-back step record at all, so it cannot.
  it('a send-back step record (round-cap, grant-backed sent-back) is never carried, so the grant position survives', () => {
    const head = 'b'.repeat(40);
    const broken = renderRedTeamComment({ pr: 10, rev: REV, provider: 'codex', model: 'm', recheckStatus: 'ok', foldedVerdict: 'changes',
      findings: [{ summary: 'break', category: 'edge-case', impactIfUnfixed: 'broken', file: 'x.mjs', line: 1, confirmedByRecheck: true }] });
    const bot = body => ({ author: { login: 'web-everything', ...gqlAccount('web-everything') }, body });
    const grant = { author: { login: 'chalbert', ...gqlAccount('chalbert') }, body: buildRoundExtensionComment({ repo: REPO, pr: 10, by: 1, actor: 'chalbert', channel: 'test', reason: 'Yes', at: '2026-10-19T00:00:00Z' }) };
    const id = redTeamResultId(parseRedTeamComment(broken));
    const base = [bot(`<!-- reviewed-sha: ${REV} -->`), bot(broken), bot(redTeamGateMarker(10, REV, 'round-cap', id)), grant];
    for (const comments of [base, [...base, bot(redTeamGateMarker(10, REV, 'sent-back', id))]]) {
      const posted = [];
      const { io } = jobIo({ over: {
        carryAcrossRebaseSetting: () => ({ value: 'on', source: 'test' }),
        readCarryEvidence: () => ({ headSha: head, comments }),
        contributionPatchId: () => 'c'.repeat(40),
        restampVerdict: () => ({ ok: true }),
        postCarryComment: a => posted.push(a),
      } });
      expect(runReviewJob({ pr: 10, repo: REPO, pid: 1 }, io).outcome).not.toBe('carried');
      expect(posted).toEqual([]);
    }
  });

  it.each([true, false])('records the pass as queued before the added seats and the dispatch, then finished (speculative=%s)', enabled => {
    const events = [];
    const { io } = jobIo({ setting: { enabled }, over: {
      redTeamStatus: row => events.push(row),
      runExtraSeats: () => { expect(events.map(row => row.status)).toEqual(['queued']); return { status: 'ran', seats: [] }; },
      finishSpeculativeRedTeam: () => { expect(events.map(row => row.status)).toEqual(['queued']); return { status: 'ran' }; },
      runRedTeam: () => { expect(events.map(row => row.status)).toEqual(['queued']); return { status: 'ran' }; },
    } });
    runReviewJob({ pr: 10, repo: REPO, pid: 1 }, io);
    expect(events.map(row => row.status)).toEqual(['queued', 'finished']);
    expect(events[0]).toMatchObject({ repo: REPO, pr: 10, loopPayload: { findings: { read: { netBasis: { rev: REV } } } } });
  });
  it.each([true, false])('holds enqueue at every step from the accept until a result is posted (speculative=%s)', enabled => {
    const root = mkdtempSync(join(tmpdir(), 'review-job-window-'));
    try {
      const runsDir = join(root, 'runs');
      const env = { WE_SHARED_RUNS_DIR: runsDir };
      const holds = [];
      const probe = step => {
        const evidence = readDrainRedTeamEvidence({ repo: REPO, pr: 10, head: REV, env, runsDir, readScorecards: () => [] });
        holds.push([step, redTeamEnqueueHold({ ...evidence, comments: [], pr: 10, head: REV, env })]);
      };
      const { io } = jobIo({ setting: { enabled }, over: {
        redTeamStatus: row => recordRedTeamStatus(row, { env }),
        // The loop persists its accepting run and applies the labels before the job sees its stdout.
        runLoop: () => {
          writeRun({ ...newRunRecord({ id: 'review-pr-1', op: 'review-pr', input: { repo: REPO, pr: 10 } }), ...payload('accept') }, runsDir);
          probe('labels applied');
          return { status: 0, stdout: JSON.stringify(payload('accept')), stderr: '' };
        },
        runExtraSeats: () => { probe('added seats'); return { status: 'ran', seats: [] }; },
        awaitSpeculativeRedTeam: () => { probe('speculative wait'); return { spec: PASS, waitedMs: 3 }; },
        finishSpeculativeRedTeam: () => { probe('speculative finish'); return { status: 'ran' }; },
        runRedTeam: () => { probe('sequential pass'); return { status: 'ran' }; },
      } });
      runReviewJob({ pr: 10, repo: REPO, pid: 1 }, io);
      expect(holds.length).toBeGreaterThanOrEqual(3);
      for (const [step, reason] of holds) expect([step, reason]).toEqual([step, expect.stringMatching(/no recorded result/)]);
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
  it('clears scheduling status when the review rejects and discards speculation', () => {
    const events = [];
    const { io } = jobIo({ verdict: 'changes', over: { redTeamStatus: row => events.push(row) } });
    runReviewJob({ pr: 10, repo: REPO, pid: 1 }, io);
    expect(events).toEqual([expect.objectContaining({ status: 'finished', result: 'not-owed' })]);
  });
  it('starts the red team BEFORE the loop, hands the loop the read sink, and logs the layer that set the setting', () => {
    const { io, calls } = jobIo();
    runReviewJob({ pr: 10, repo: REPO, pid: 1 }, io);
    expect(kinds(calls).slice(0, 2)).toEqual(['start', 'loop']);
    expect(calls.find((c) => c[0] === 'loop')[1]).toBe('/jobs/sink.json');
    expect(calls.some((c) => c[0] === 'log' && c[1].includes('review.speculativeRedTeam=on (standard)'))).toBe(true);
  });

  it('accept → the speculative pass is finished and IS the red team result; the gate runs after it; no sequential pass', () => {
    const { io, calls } = jobIo();
    const out = runReviewJob({ pr: 10, repo: REPO, pid: 1 }, io);
    expect(kinds(calls)).toEqual(['start', 'loop', 'await', 'finish', 'cleanup', 'gate']);
    expect(calls.find((c) => c[0] === 'finish')[1]).toBe('accept');
    expect(out.redTeam).toMatchObject({ status: 'ran', foldedVerdict: 'accept', comment: 'posted' });
    expect(out.redTeamSpeculative).toMatchObject({ decision: 'finish', waitedMs: 3 });
    expect(out.redTeamSpeculative.result).toBeUndefined();
    expect(out.redTeamGate).toMatchObject({ status: 'ok', outcome: 'advisory' });
  });

  it('accept → the recorded result equals what the sequential order records (same summary, same gate call)', () => {
    const same = { status: 'ran', foldedVerdict: 'changes', findings: [{ summary: 'f(0)', confirmedByRecheck: true }], confirmedMissCount: 1, comment: { status: 'posted' } };
    const spec = runReviewJob({ pr: 10, repo: REPO, pid: 1 }, jobIo({ finish: same }).io);
    const seq = jobIo({ setting: { value: 'off', enabled: false, source: 'env', invalid: [] }, over: { runRedTeam: () => same } });
    const sequential = runReviewJob({ pr: 10, repo: REPO, pid: 1 }, seq.io);
    expect(spec.redTeam).toEqual(sequential.redTeam);
    expect(spec.redTeamGate).toEqual(sequential.redTeamGate);
    expect(spec.verdict).toBe(sequential.verdict);
    expect(spec.outcome).toBe(sequential.outcome);
  });

  it('a review:human advisory accept → the speculative pass is finished (not discarded, no sequential pass) and the gate runs', () => {
    const { io, calls } = jobIo({ over: { runLoop: (o) => { calls.push(['loop', o.readSink ?? null]); return { status: 0, stdout: JSON.stringify(advisoryAccept()), stderr: '' }; } } });
    const out = runReviewJob({ pr: 10, repo: REPO, pid: 1 }, io);
    expect(kinds(calls)).toEqual(['start', 'loop', 'await', 'finish', 'cleanup', 'gate']);
    expect(calls.find((c) => c[0] === 'finish')[1]).toBe('needs-human');
    expect(out.redTeam).toMatchObject({ status: 'ran', foldedVerdict: 'accept' });
    expect(out.redTeamSpeculative).toMatchObject({ decision: 'finish' });
  });

  it('changes → the pass is called off and its spend recorded; nothing posted, no gate, no sequential pass', () => {
    const { io, calls } = jobIo({ verdict: 'changes' });
    const out = runReviewJob({ pr: 10, repo: REPO, pid: 1 }, io);
    expect(kinds(calls)).toEqual(['start', 'loop', 'cancel', 'discard-row', 'cleanup']);
    expect(calls.find((c) => c[0] === 'discard-row')[1]).toMatch(/verdict changes — not accept/);
    expect(out.redTeam).toBeUndefined();
    expect(out.redTeamGate).toBeUndefined();
    expect(out.redTeamSpeculative).toMatchObject({ decision: 'discard', passStatus: 'speculated', spend: { status: 'recorded' } });
    expect(out.verdict).toBe('changes');
  });

  it('a loop that printed no review (timeout) also discards', () => {
    const { io, calls } = jobIo({ over: { runLoop: () => ({ status: null, signal: 'SIGKILL', stdout: '', stderr: '', timedOut: true }) } });
    const out = runReviewJob({ pr: 10, repo: REPO, pid: 1 }, io);
    expect(kinds(calls)).toEqual(['start', 'cancel', 'discard-row', 'cleanup']);
    expect(out.redTeamSpeculative.decision).toBe('discard');
  });

  it('red-team failure: a speculative process that died is the same degraded result as a crashed sequential pass', () => {
    const { io, calls } = jobIo({ spec: null });
    const out = runReviewJob({ pr: 10, repo: REPO, pid: 1 }, io);
    expect(out.redTeam).toMatchObject({ status: 'error' });
    expect(out.redTeam.foldedVerdict).toBeUndefined();
    expect(kinds(calls)).toContain('gate');
    expect(kinds(calls)).not.toContain('sequential');
    const seqCrash = jobIo({ setting: { value: 'off', enabled: false, source: 'env', invalid: [] }, over: { runRedTeam: () => { throw new Error('boom'); } } });
    const seqOut = runReviewJob({ pr: 10, repo: REPO, pid: 1 }, seqCrash.io);
    expect(seqOut.redTeam.status).toBe(out.redTeam.status);
  });

  it('a speculative pass that errored is reported as that error (never a ratifying accept)', () => {
    const out = runReviewJob({ pr: 10, repo: REPO, pid: 1 }, jobIo({ spec: { status: 'error', reason: 'scratch failed' } }).io);
    expect(out.redTeam).toEqual({ status: 'error', reason: 'scratch failed' });
  });

  it('a speculation that made no call (skipped / prior row / no read) falls back to the sequential pass', () => {
    for (const status of ['skipped', 'prior-row', 'no-read']) {
      const { io, calls } = jobIo({ spec: { status, reason: 'x' } });
      runReviewJob({ pr: 10, repo: REPO, pid: 1 }, io);
      expect(kinds(calls)).toEqual(['start', 'loop', 'await', 'cleanup', 'sequential', 'gate']);
    }
  });

  it('a stale pass (it judged a different read) records its spend as discarded and runs the sequential pass', () => {
    const { io, calls } = jobIo({ finish: { status: 'stale', reason: 'different head' } });
    runReviewJob({ pr: 10, repo: REPO, pid: 1 }, io);
    expect(kinds(calls)).toEqual(['start', 'loop', 'await', 'finish', 'discard-row', 'cleanup', 'sequential', 'gate']);
  });

  it('accept, but the loop never wrote the read sink → called off at once and the sequential pass runs (never a red-team error)', () => {
    const { io, calls } = jobIo({ over: { speculativeReadSunk: () => false } });
    const out = runReviewJob({ pr: 10, repo: REPO, pid: 1 }, io);
    expect(kinds(calls)).toEqual(['start', 'loop', 'cancel', 'discard-row', 'cleanup', 'sequential', 'gate']);
    expect(out.redTeam.status).toBe('ran');
    expect(out.redTeamSpeculative).toMatchObject({ decision: 'sequential', passStatus: 'no-read' });
  });

  it('setting off → today\'s order: no speculative start, no sink, the red team after the review', () => {
    const { io, calls } = jobIo({ setting: { value: 'off', enabled: false, source: 'tool', invalid: [] } });
    runReviewJob({ pr: 10, repo: REPO, pid: 1 }, io);
    expect(kinds(calls)).toEqual(['loop', 'sequential', 'gate']);
    expect(calls.find((c) => c[0] === 'loop')[1]).toBeNull();
    expect(calls.some((c) => c[0] === 'log' && c[1].includes('review.speculativeRedTeam=off (tool)'))).toBe(true);
  });

  it('a failed start is the sequential order, never a failed review', () => {
    const { io, calls } = jobIo({ over: { startSpeculativeRedTeam: () => { throw new Error('spawn EAGAIN'); } } });
    const out = runReviewJob({ pr: 10, repo: REPO, pid: 1 }, io);
    expect(kinds(calls)).toEqual(['loop', 'sequential', 'gate']);
    expect(out.outcome).toBe('auto-cleared');
  });

  it('settleSpeculativeRedTeam reports the overlap: read and pass times relative to the start', () => {
    const { io } = jobIo();
    const spec = { pid: 1, startedAt: 1000, loopFinishedAt: 1300 };
    const pass = { ...PASS, timings: { startedAt: 1000, readAt: 1010, finishedAt: 1250 } };
    const r = settleSpeculativeRedTeam({ spec, accepted: true, out: { pr: 1, repo: REPO, sessionSlug: 's' }, input: { loopPayload: payload('accept') } },
      { ...io, awaitSpeculativeRedTeam: () => ({ spec: pass, waitedMs: 0 }) });
    expect(r.timings).toEqual({ readAfterMs: 10, finishedAfterMs: 250, loopFinishedAfterMs: 300 });
  });
});

// ── the two halves of the pass ───────────────────────────────────────────────────────────────────────────────────

const BREAK = { summary: 'f(0) returns Infinity', category: 'failing-input', file: 'x.mjs', line: 1, impactIfUnfixed: 'broken', failure_scenario: 'f(0)' };
const answer = (findings) => `\`\`\`json\n${JSON.stringify({ lenses: { 'red-team': { verdict: findings.length ? 'changes' : 'accept', findings } } })}\n\`\`\``;

function seatsIo(over = {}) {
  const rows = [];
  const posts = [];
  const ledger = {};
  const io = {
    now: () => NOW,
    newId: (() => { let n = 0; return () => `call-${++n}`; })(),
    log: () => {},
    readRecords: () => rows.slice(),
    reserveCalls: ({ provider, want, dailyCap, now }) => {
      const r = reserveSeatCalls({ ledger: ledger[provider] ?? null, records: [], want, dailyCap, now, newId: io.newId, provider });
      ledger[provider] = r.ledger;
      return r;
    },
    append: (row) => {
      const v = validateScorecard({ v: 1, scoredAt: new Date(NOW).toISOString(), ...row });
      if (!v.ok) throw new Error(v.errors.join('; '));
      rows.push(row);
    },
    cliAvailable: (p) => p === 'codex',
    makeScratch: () => '/tmp/scratch',
    removeScratch: () => {},
    writeFile: () => {},
    readHeadMessage: () => 'fix\n',
    runSeat: async () => ({ report: { lastMessage: answer([BREAK]), exitCode: 0 } }),
    runRecheck: async () => ({ checks: [{ index: 0, confirmed: true, reason: 'no zero check' }] }),
    logTrial: (r) => r,
    listComments: () => [],
    postComment: (o) => posts.push(o),
    ...over,
  };
  return { io, rows, posts };
}

describe('speculateRedTeam + finishSpeculativeRedTeam', () => {
  it('speculating writes nothing and posts nothing; finishing an accept records exactly what the sequential pass records', async () => {
    const a = seatsIo();
    const pass = await speculateRedTeam({ pr: 5, repo: REPO, lanePath: '/lane', read: read(), env: {}, resume: false }, a.io);
    expect(pass.status).toBe('speculated');
    expect(a.rows).toEqual([]);
    expect(a.posts).toEqual([]);
    const fin = await finishSpeculativeRedTeam({ pr: 5, repo: REPO, loopPayload: payload('accept'), pass: JSON.parse(JSON.stringify(pass)), env: {} }, a.io);

    const b = seatsIo();
    const seq = await runRedTeam({ pr: 5, repo: REPO, lanePath: '/lane', loopPayload: payload('accept'), env: {} }, b.io);
    const strip = (r) => ({ ...r, callId: undefined, seat: { ...r.seat, callId: undefined } });
    expect(strip(fin)).toEqual(strip(seq));
    expect(fin.foldedVerdict).toBe('changes');
    const norm = (rows) => rows.map((r) => ({ ...r, callId: undefined, redTeamCallId: undefined }));
    expect(norm(a.rows)).toEqual(norm(b.rows));
    expect(a.posts.map((p) => p.body)).toEqual(b.posts.map((p) => p.body));
  });

  it('a pass that judged a different read is stale (the job then runs the sequential pass)', async () => {
    const { io, rows, posts } = seatsIo();
    const pass = await speculateRedTeam({ pr: 5, repo: REPO, lanePath: '/lane', read: read(), env: {}, resume: false }, io);
    const r = await finishSpeculativeRedTeam({ pr: 5, repo: REPO, loopPayload: payload('accept', read('c'.repeat(40))), pass, env: {} }, io);
    expect(r.status).toBe('stale');
    expect(rows).toEqual([]);
    expect(posts).toEqual([]);
  });

  it.each([false, true])('marks juror overlap before folding without clearing a blocking red-team finding (duplicate=%s)', async duplicate => {
    const { io, posts } = seatsIo();
    const pass = await speculateRedTeam({ pr: 5, repo: REPO, lanePath: '/lane', read: read(), env: {}, resume: false }, io);
    const p = payload('accept');
    p.findings.judge.findings = [duplicate ? { ...BREAK } : { summary: 'a separate issue', file: 'other.mjs' }];
    const r = await finishSpeculativeRedTeam({ pr: 5, repo: REPO, loopPayload: p, pass, env: {} }, io);
    expect(r.status).toBe('ran');
    expect(r.findings[0].confirmedByClaude).toBe(duplicate);
    expect(r.seat.findings[0].confirmedByClaude).toBe(duplicate);
    expect(r.foldedVerdict).toBe('changes');
    expect(r.confirmedMissCount).toBe(1);
    expect(posts).toHaveLength(1);
  });

  it('uses a pass briefed with the final juror findings instead of declaring it stale', async () => {
    const { io, posts } = seatsIo();
    const p = payload('accept');
    p.findings.judge.findings = [{ summary: 'f(0) divides by zero', file: 'x.mjs' }];
    const pass = await speculateRedTeam({ pr: 5, repo: REPO, lanePath: '/lane', read: p.findings.read,
      claudeFindings: p.findings.judge.findings, env: {}, resume: false }, io);
    expect((await finishSpeculativeRedTeam({ pr: 5, repo: REPO, loopPayload: p, pass, env: {} }, io)).status).toBe('ran');
    expect(posts).toHaveLength(1);
    const different = payload('accept', read('c'.repeat(40)));
    different.findings.judge.findings = p.findings.judge.findings;
    expect((await finishSpeculativeRedTeam({ pr: 5, repo: REPO, loopPayload: different, pass, env: {} }, io)).status).toBe('stale');
  });

  it('finishing a non-accept is refused (not owed) — the speculative pass never posts on changes', async () => {
    const { io, posts } = seatsIo();
    const pass = await speculateRedTeam({ pr: 5, repo: REPO, lanePath: '/lane', read: read(), env: {}, resume: false }, io);
    expect((await finishSpeculativeRedTeam({ pr: 5, repo: REPO, loopPayload: payload('changes'), pass, env: {} }, io)).status).toBe('not-owed');
    expect(posts).toEqual([]);
  });

  it('a review:human advisory accept finishes the speculative pass and posts (card xyyuvyz, #4722) — same result as the sequential pass', async () => {
    const a = seatsIo();
    const pass = await speculateRedTeam({ pr: 5, repo: REPO, lanePath: '/lane', read: read(), env: {}, resume: false }, a.io);
    const fin = await finishSpeculativeRedTeam({ pr: 5, repo: REPO, loopPayload: advisoryAccept(), pass: JSON.parse(JSON.stringify(pass)), env: {} }, a.io);
    expect(fin.status).toBe('ran');
    expect(a.posts.length).toBe(1);

    const b = seatsIo();
    const seq = await runRedTeam({ pr: 5, repo: REPO, lanePath: '/lane', loopPayload: advisoryAccept(), env: {} }, b.io);
    const strip = (r) => ({ ...r, callId: undefined, seat: { ...r.seat, callId: undefined } });
    expect(strip(fin)).toEqual(strip(seq));
  });

  it('every red-team entry point reads the one gate: plain accept and advisory accept run, a non-accept is not owed', async () => {
    const owed = [['plain accept', () => payload('accept')], ['advisory accept', () => advisoryAccept()]];
    const refused = [['changes', () => payload('changes')], ['human gate, panel not accepting', () => {
      const p = advisoryAccept();
      p.verdict.lensVerdicts = { ...p.verdict.lensVerdicts, correctness: 'changes' };
      return p;
    }]];
    const entries = {
      runRedTeam: async (loopPayload, io) => runRedTeam({ pr: 5, repo: REPO, lanePath: '/lane', loopPayload, env: {} }, io),
      finishSpeculativeRedTeam: async (loopPayload, io) => {
        const pass = await speculateRedTeam({ pr: 5, repo: REPO, lanePath: '/lane', read: read(), env: {}, resume: false }, io);
        return finishSpeculativeRedTeam({ pr: 5, repo: REPO, loopPayload, pass, env: {} }, io);
      },
    };
    for (const [entry, run] of Object.entries(entries)) {
      for (const [name, make] of owed) {
        const { io, posts } = seatsIo();
        const r = await run(make(), io);
        expect([entry, name, r.status]).toEqual([entry, name, 'ran']);
        expect(posts.length).toBe(1);
      }
      for (const [name, make] of refused) {
        const { io, posts } = seatsIo();
        const r = await run(make(), io);
        expect([entry, name, r.status]).toEqual([entry, name, 'not-owed']);
        expect(posts).toEqual([]);
      }
    }
  });

  it('a prior clean row is reported, never resumed, by a speculative pass', async () => {
    const { io, posts } = seatsIo();
    await runRedTeam({ pr: 5, repo: REPO, lanePath: '/lane', loopPayload: payload('accept'), env: {} }, io);
    const before = posts.length;
    const pass = await speculateRedTeam({ pr: 5, repo: REPO, lanePath: '/lane', read: read(), env: {}, resume: false }, io);
    expect(pass.status).toBe('prior-row');
    expect(posts.length).toBe(before);
  });

  it('the discard row names the spend under its own kind; a pass killed mid-call is recorded from its reservation', async () => {
    const { io } = seatsIo();
    const pass = await speculateRedTeam({ pr: 5, repo: REPO, lanePath: '/lane', read: read(), env: {}, resume: false }, io);
    const row = buildRedTeamDiscardRow({ pr: 5, repo: REPO, pass, reason: 'changes', now: NOW });
    expect(row).toMatchObject({ dispatchKind: RED_TEAM_DISCARD_DISPATCH_KIND, pr: 5, rev: REV, provider: 'codex', completed: true, findingsCount: 1 });
    expect(buildRedTeamDiscardRow({ pr: 5, repo: REPO, reserved: { callId: 'c9', provider: 'codex', rev: REV }, reason: 'killed', now: NOW }))
      .toMatchObject({ callId: 'c9', completed: false });
    expect(buildRedTeamDiscardRow({ pr: 5, repo: REPO, reason: 'nothing', now: NOW })).toBeNull();
  });

  it('the discard row is one the scorecard store accepts (live: the first discard was refused by its validator)', async () => {
    const { io, rows } = seatsIo();
    const pass = await speculateRedTeam({ pr: 5, repo: REPO, lanePath: '/lane', read: read(), env: {}, resume: false }, io);
    expect(recordDiscardedRedTeam({ pr: 5, repo: REPO, pass, reason: 'changes' }, io)).toMatchObject({ status: 'recorded', completed: true });
    expect(recordDiscardedRedTeam({ pr: 5, repo: REPO, reserved: { callId: 'c9', provider: 'codex', model: 'm', rev: REV }, reason: 'killed' }, io)).toMatchObject({ status: 'recorded', completed: false });
    expect(rows.map((r) => r.dispatchKind)).toEqual([RED_TEAM_DISCARD_DISPATCH_KIND, RED_TEAM_DISCARD_DISPATCH_KIND]);
    expect(rows.every((r) => r.score === null && r.criteriaEvaluated === 0)).toBe(true);
  });

  it('a thrown-away pass keeps its finding text, in the row and in what the run records, also when the row fails', async () => {
    const { io, rows } = seatsIo();
    const pass = await speculateRedTeam({ pr: 5, repo: REPO, lanePath: '/lane', read: read(), env: {}, resume: false }, io);
    const text = [expect.objectContaining({ summary: pass.findings[0].summary, category: pass.findings[0].category })];
    expect(recordDiscardedRedTeam({ pr: 5, repo: REPO, pass, reason: 'parked' }, io).findings).toEqual(text);
    expect(rows[0].discardedFindings).toEqual(text);
    io.append = () => { throw new Error('disk full'); };
    expect(recordDiscardedRedTeam({ pr: 5, repo: REPO, pass, reason: 'parked' }, io)).toMatchObject({ status: 'error', findings: text });
  });

  it('the read fingerprint changes with the head, the diff, the title, the body or the file list', () => {
    const base = redTeamReadFingerprint(read());
    expect(redTeamReadFingerprint(read())).toBe(base);
    for (const tweak of [{ netBasis: { rev: 'c'.repeat(40) } }, { diffText: 'x' }, { title: 't' }, { body: 'b' }, { netChangedFiles: [] }]) {
      expect(redTeamReadFingerprint({ ...read(), ...tweak })).not.toBe(base);
    }
  });
});

// ── real processes: calling a pass off really stops it ───────────────────────────────────────────────────────────

const gone = (pid) => { try { process.kill(pid, 0); return false; } catch { return true; } };
const exited = (child) => new Promise((resolveExit) => { if (child.exitCode !== null || child.signalCode) resolveExit(); else child.once('exit', () => resolveExit()); });

describe('calling a speculative pass off kills real processes', () => {
  it('killActiveSeats kills a running seat CLI\'s own (detached) process group', async () => {
    const seat = spawnKeepAlive({ detached: true });
    ACTIVE_SEAT_PIDS.add(seat.pid);
    killActiveSeats('SIGKILL');
    await exited(seat);
    ACTIVE_SEAT_PIDS.delete(seat.pid);
    expect(gone(seat.pid)).toBe(true);
  });

  it('cancelSpeculativeRedTeam stops a real speculate process that is still waiting, and returns no spend', () => {
    const dir = mkdtempSync(join(tmpdir(), 'xbizuci-'));
    try {
      const io = createReviewJobIo({ dir, env: { ...process.env } });
      const h = io.startSpeculativeRedTeam({ pr: 1, repo: REPO, lanePath: dir, slug: 'cancel-test', waitMs: 60_000 });
      expect(h?.pid).toBeGreaterThan(0);
      expect(io.speculativeReadSunk(h)).toBe(false);
      expect(io.cancelSpeculativeRedTeam(h)).toEqual({ spec: null, reserved: null });
      // Our own detached child lingers as a zombie until this process reaps it; `ps` must not show it running.
      const stat = String(spawnSync('ps', ['-o', 'stat=', '-p', String(h.pid)], { encoding: 'utf8' }).stdout ?? '').trim();
      expect(stat === '' || stat.startsWith('Z')).toBe(true);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }, 60_000);
});

describe('durable run seat timing handoff', () => {
  it('hands extra seats and the speculative model-call times to the existing run writer', () => {
    const writes = [];
    const startedAt = new Date(NOW).toISOString();
    const finishedAt = new Date(NOW + 120000).toISOString();
    const spec = { ...PASS, startedAt, finishedAt, parsed: { 'red-team': { verdict: 'accept' } } };
    const extra = { seat: 'advisory', lens: 'simplicity', provider: 'codex', model: 'test', startedAt, finishedAt, seatVerdict: 'changes', findingsCount: 2 };
    const { io } = jobIo({ spec, over: {
      runExtraSeats: () => ({ status: 'ran', seats: [extra] }),
      recordSeatTimings: (id, rows) => writes.push({ id, rows }),
    } });
    runReviewJob({ pr: 5, repo: REPO }, io);
    const rows = writes.flatMap(w => w.rows);
    expect(writes.every(w => w.id === 'review-pr-1')).toBe(true);
    expect(rows).toContainEqual({ seat: 'advisory', lens: 'simplicity', provider: 'codex', model: 'test', startedAt, finishedAt, verdict: 'changes', findingsCount: 2 });
    expect(rows).toContainEqual({ seat: 'red-team', lens: 'red-team', provider: 'codex', model: null, startedAt, finishedAt, verdict: 'accept', findingsCount: 0 });
  });
});


describe('added seats concurrent evidence', () => {
  function seatsIo({ moved = false, enabled = true, verdict = 'accept', stopped = 'complete', extra = {} } = {}) {
    const { io, calls } = jobIo({ verdict, over: {
      speculativeRedTeamSetting: () => ({ enabled: false }),
      runRedTeam: undefined,
      liveHead: () => REV,
      concurrentSeatsSetting: () => ({ enabled, value: enabled, source: 'tool' }),
      startSpeculativeSeats: () => { calls.push(['seats-start']); return { readSink: '/jobs/seats-read', startedAt: Date.now() }; },
      runLoop: o => { calls.push(['loop']); expect(o.readSink).toBe(enabled ? '/jobs/seats-read' : null);
        return { status: 0, stdout: JSON.stringify({ ...payload(verdict, read(moved ? 'b'.repeat(40) : REV)), stopped }) }; },
      awaitSpeculativeSeats: () => { calls.push(['seats-await']); return { spec: PASS }; },
      finishSpeculativeSeats: o => { calls.push(['seats-finish']); expect(o.loopPayload.findings.read.netBasis.rev).toBe(REV); return { status: 'ran', seats: [] }; },
      cancelSpeculativeSeats: () => { calls.push(['seats-cancel']); return { spec: PASS }; },
      recordDiscardedSeats: () => { calls.push(['seats-discard']); return { status: 'recorded' }; },
      cleanupSpeculativeSeats: () => calls.push(['seats-cleanup']),
      runExtraSeats: () => { calls.push(['seats-sequential']); return { status: 'ran', seats: [] }; },
      ...extra,
    } });
    return { io, calls };
  }
  it('starts before the loop and uses matching evidence, logging counters and job timings', () => {
    const { io, calls } = seatsIo();
    const out = runReviewJob({ pr: 10, repo: REPO, pid: 1 }, io);
    expect(kinds(calls)).toEqual(['seats-start', 'loop', 'seats-await', 'seats-finish', 'seats-cleanup']);
    expect(out.extraSeats.status).toBe('ran');
    expect(out.timings).toMatchObject({ loopMs: expect.any(Number), seatsMs: expect.any(Number), seatsConcurrent: true });
    expect(calls).toContainEqual(['log', expect.stringContaining('seatsConcurrent counters: started=1 used=1 discarded=0')]);
  });
  it.each([
    ['head move', { moved: true }],
    ['failed pass', { extra: { awaitSpeculativeSeats: () => ({ spec: null }) } }],
    ['timed out pass', { extra: { awaitSpeculativeSeats: () => ({ spec: PASS, timedOut: true }) } }],
    ['missing final input', { stopped: 'step-refused' }],
    ['infra block', { extra: { runLoop: () => ({ status: 1, stdout: JSON.stringify({ stopped: 'step-refused', error: 'weekly limit' }) }) } }],
    ['final-head gate', { extra: { finalHeadSeatsSetting: () => ({ mode: 'on' }), liveHead: () => 'b'.repeat(40) } }],
  ])('discards on %s, records spend, and never applies or reruns evidence', (_label, options) => {
    const { io, calls } = seatsIo(options);
    const out = runReviewJob({ pr: 10, repo: REPO, pid: 1 }, io);
    expect(out.extraSeats.status).toBe('discarded');
    expect(kinds(calls)).toContain('seats-cancel');
    expect(kinds(calls)).toContain('seats-discard');
    expect(kinds(calls)).not.toContain('seats-finish');
    expect(kinds(calls)).not.toContain('seats-sequential');
    expect(kinds(calls)).toContain('seats-cleanup');
  });
  it.each(['off', 'shadow', 'on'])('discards unreadable live-head evidence even with final-head seats %s', mode => {
    const { io, calls } = seatsIo({ extra: { finalHeadSeatsSetting: () => ({ mode }), liveHead: () => { throw Error('unreadable'); } } });
    const out = runReviewJob({ pr: 10, repo: REPO, pid: 1 }, io);
    expect(out.extraSeats.status).toBe('discarded');
    expect(kinds(calls)).not.toContain('seats-finish');
    expect(kinds(calls)).not.toContain('seats-sequential');
  });
  it.each([
    ['moved', () => 'b'.repeat(40)],
    ['unreadable', () => null],
    ['read failed', () => { throw Error('unreadable'); }],
  ])('missing sink with %s live head runs no seats even with final-head seats off', (_label, liveHead) => {
    for (const noRead of [
      { speculativeSeatsReadSunk: () => false },
      { awaitSpeculativeSeats: () => ({ spec: { status: 'no-read' } }) },
    ]) {
      const { io, calls } = seatsIo({ extra: { ...noRead, liveHead, finalHeadSeatsSetting: () => ({ mode: 'off' }) } });
      const out = runReviewJob({ pr: 10, repo: REPO, pid: 1 }, io);
      expect(out.extraSeats).toMatchObject({ status: 'discarded', reason: expect.stringMatching(/unreadable/) });
      expect(kinds(calls)).not.toContain('seats-finish');
      expect(kinds(calls)).not.toContain('seats-sequential');
      expect(kinds(calls)).toContain('seats-cleanup');
    }
  });
  it.each([
    ['sink write failed', { speculativeSeatsReadSunk: () => false }],
    ['worker no-read', { awaitSpeculativeSeats: () => ({ spec: { status: 'no-read' } }) }],
    ['start failed', { startSpeculativeSeats: () => { throw Error('start failed'); },
      runLoop: () => ({ status: 0, stdout: JSON.stringify(payload('accept')) }) }],
  ])('falls back to sequential seats with valid loop input when %s', (_label, extra) => {
    const { io, calls } = seatsIo({ extra });
    expect(runReviewJob({ pr: 10, repo: REPO, pid: 1 }, io).extraSeats.status).toBe('ran');
    expect(kinds(calls).filter(k => k === 'seats-sequential')).toHaveLength(1);
    expect(kinds(calls)).not.toContain('seats-finish');
  });
  it.each(['off', 'shadow', 'on'])('bounce/park discards without replacement seats with final-head policy %s', mode => {
    for (const [verdict, stopped] of [['changes', 'complete'], ['needs-human', 'confirm']]) {
      const { io, calls } = seatsIo({ verdict, stopped, extra: { finalHeadSeatsSetting: () => ({ mode }) } });
      const out = runReviewJob({ pr: 10, repo: REPO, pid: 1 }, io);
      expect(out.outcome).toBe(verdict === 'changes' ? 'bounced' : 'parked');
      expect(out.extraSeats).toMatchObject({ status: 'discarded', spend: { status: 'recorded' } });
      expect(kinds(calls)).toContain('seats-cancel');
      expect(kinds(calls)).toContain('seats-discard');
      expect(kinds(calls)).not.toContain('seats-finish');
      expect(kinds(calls)).not.toContain('seats-sequential');
      expect(kinds(calls)).not.toContain('seats-await');
      expect(kinds(calls)).toContain('seats-cleanup');
      expect(calls).toContainEqual(['log', expect.stringContaining('added seats discarded — review')]);
    }
  });
  it.each([null, '', 'bad', 'b'.repeat(40)])('discards unknown or moved live head %s without fallback', liveHead => {
    const { io, calls } = seatsIo({ extra: { liveHead: () => liveHead } });
    expect(runReviewJob({ pr: 10, repo: REPO, pid: 1 }, io).extraSeats.status).toBe('discarded');
    expect(kinds(calls)).not.toContain('seats-finish');
    expect(kinds(calls)).not.toContain('seats-sequential');
  });
  it('off retains sequential order', () => {
    const { io, calls } = seatsIo({ enabled: false });
    const out = runReviewJob({ pr: 10, repo: REPO, pid: 1 }, io);
    expect(kinds(calls)).toEqual(['loop', 'seats-sequential']);
    expect(out.timings.seatsConcurrent).toBe(false);
  });
  it('a missing start hook retains sequential order', () => {
    const { io, calls } = seatsIo({ enabled: false, extra: { concurrentSeatsSetting: () => ({ enabled: true }), startSpeculativeSeats: undefined } });
    runReviewJob({ pr: 10, repo: REPO, pid: 1 }, io);
    expect(kinds(calls)).toEqual(['loop', 'seats-sequential']);
  });
  it('shares the red-team read sink while both workers run', () => {
    const { io } = seatsIo({ extra: {
      speculativeRedTeamSetting: () => ({ enabled: true }),
      startSpeculativeSeats: o => { expect(o.readSink).toBe('/jobs/sink.json'); return { readSink: o.readSink, startedAt: Date.now() }; },
      runLoop: o => { expect(o.readSink).toBe('/jobs/sink.json'); return { status: 0, stdout: JSON.stringify(payload('accept')) }; },
    } });
    expect(runReviewJob({ pr: 10, repo: REPO, pid: 1 }, io).extraSeats.status).toBe('ran');
  });
});


it('the extra-seats kill switch prevents a real concurrent worker start', () => {
  expect(createReviewJobIo({ env: { WE_REVIEW_EXTRA_SEATS: '0' } }).startSpeculativeSeats({})).toBeNull();
});


it('discard remains terminal when spend accounting fails', () => {
  let finished = false;
  const out = settleSpeculativeSeats({ spec: {}, out: { outcome: 'bounced' } }, {
    cancelSpeculativeSeats: () => ({ reserved: {} }),
    recordDiscardedSeats: () => { throw Error('store unavailable'); },
    finishSpeculativeSeats: () => { finished = true; },
  });
  expect(out).toMatchObject({ status: 'discarded', reason: 'review bounced', spend: { status: 'error' } });
  expect(finished).toBe(false);
});


describe('REDTEAM-RUNNING-NO-PROCESS discard head binding', () => {
  function discard({ pass = PASS, reserved = { rev: REV }, loop = { stopped: 'step-refused', error: 'effect-halted: drive-run:unknown' } } = {}) {
    const root = mkdtempSync(join(process.env.TMPDIR, 'discard-head-'));
    const writes = [], logs = [];
    try {
      const { io } = jobIo({ over: {
        root, now: () => NOW, acquireLane: () => ({ lanePath: join(root, 'lane-fixture') }),
        startSpeculativeRedTeam: () => ({ pid: 4242, readSink: join(root, 'read.json'), passFile: join(root, 'pass.json'), startedAt: NOW }),
        runLoop: () => ({ status: 1, stdout: JSON.stringify(loop), stderr: '' }),
        cancelSpeculativeRedTeam: () => ({ spec: pass, reserved }),
        redTeamStatus: input => writes.push(input), log: line => logs.push(line),
      } });
      const out = runReviewJob({ pr: 10, repo: REPO, pid: 1 }, io);
      return { out, writes, logs, lanePath: join(root, 'lane-fixture') };
    } finally { rmSync(root, { recursive: true, force: true }); }
  }
  it("a blocked-on-infra discard writes not-owed under the speculative pass's own head, never undefined", () => {
    const r = discard();
    expect(r.out.outcome).toBe('blocked-on-infra');
    expect(r.writes).toHaveLength(1);
    expect(r.writes[0]).toMatchObject({ status: 'finished', result: 'not-owed', loopPayload: { findings: { read: { netBasis: { rev: REV } } } } });
  });
  it('reservation head is used when the pass has none', () => {
    expect(discard({ pass: null }).writes[0]?.loopPayload?.findings?.read?.netBasis?.rev).toBe(REV);
  });
  it('pass head takes precedence over a different reservation head', () => {
    const passHead = 'c'.repeat(40), reservationHead = 'd'.repeat(40);
    const r = discard({ pass: { ...PASS, rev: passHead }, reserved: { rev: reservationHead } });
    expect(r.writes).toHaveLength(1);
    expect(r.writes[0].loopPayload.findings.read.netBasis.rev).toBe(passHead);
  });
  it('a malformed pass head falls back to the reservation head', () => {
    expect(discard({ pass: { ...PASS, rev: 'undefined' } }).writes[0]?.loopPayload?.findings?.read?.netBasis?.rev).toBe(REV);
  });
  it('no real head anywhere: no write and the log line', () => {
    const r = discard({ pass: null, reserved: { rev: 'bad' } });
    expect(r.writes).toEqual([]);
    expect(r.logs).toContain('red-team (speculative) discard status not written: no real head; the stall sweep settles it');
  });
  it('a real loop head is unchanged', () => {
    const loop = payload('changes', read('b'.repeat(40)));
    const r = discard({ loop });
    expect(r.writes).toEqual([{ pr: 10, repo: REPO, slug: 'review-10', lanePath: r.lanePath, loopPayload: loop, status: 'finished', result: 'not-owed' }]);
  });
});
