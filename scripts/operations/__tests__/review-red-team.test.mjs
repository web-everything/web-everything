/**
 * x00g3tt — THE POST-ACCEPT RED TEAM: after Claude's review ACCEPTS, one non-Claude seat tries to break the change;
 * Claude re-checks its claims; a confirmed break is a miss for the accepting seat and the builder. No real codex,
 * agy, claude, git or GitHub process: every effect is a fake.
 */
import { gqlAccount } from '../../lib/__tests__/helpers/our-account-facts.mjs';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { assertLaneCwd, buildJudgeArgv, deriveSessionId } from '../../lib/judge-spawn.mjs';
import { classAction } from '../../lib/finding-class-policy.mjs';
import { normalizeFinding, foldRedTeamVerdict } from '../../lib/jury-core.mjs';
import { parseRedTeamComment, planRedTeamActions, redTeamResultId } from '../../lib/red-team-gate.mjs';
import { scrubPublish } from '../../lib/secret-scrub.mjs';
import { hadSecurityFinding } from '../../lib/review-security-history.mjs';
import { redTeamBrokePr } from '../../lib/review-red-team-policy.mjs';

import {
  createRedTeamIo, speculateRedTeam, completeRedTeam, finishSpeculativeRedTeam, runRedTeam, redTeamEnabled, redTeamMarker, redTeamCommentPosted, redTeamAlreadyRan, resolveBuilder,
  buildRedTeamTask, buildRecheckRequest, applyRecheck, buildMissRows, renderRedTeamComment, replayPayload,
  reserveSeatCalls, runExtraSeatsCli, RED_TEAM_EVIDENCE_LOCK_TRIES, RED_TEAM_PUBLICATION_HOLD_MS, RED_TEAM_ENV, EXTRA_SEATS_ENV, DAILY_CAP_ENV, PROVIDER_CAP_ENV, RED_TEAM_SEAT, RED_TEAM_MODELS,
  RED_TEAM_MISS_DISPATCH_KIND, ACCEPTING_SEAT_MODEL, DEFAULT_PROBE_INTERVAL_MS,
} from '../review-extra-seats.mjs';
import { runReviewJob, summarizeRedTeam } from '../review-job.mjs';
import { JUDGE_MODEL } from '../review-pr.mjs';
import { REVIEW_SEAT_DISPATCH_KIND } from '../../lib/provider-routing.mjs';
import { validateScorecard } from '../../conveyor/run-scorecard-store.mjs';
import { buildDelegationMarker } from '../../lib/delegation-marker.mjs';
import { resolveOperationRoute } from '../../lib/dispatch-routing-policy-io.mjs';
import { DEFAULT_ROUTING_POLICY, resolveOperationRoute as resolvePolicyRoute } from '../../lib/dispatch-routing-policy.mjs';
import { carbonNonShadowAllowed } from '../../lib/review-seat-settings.mjs';

vi.mock('../../lib/dispatch-routing-policy-io.mjs', async importOriginal => ({
  ...await importOriginal(),
  resolveOperationRoute: vi.fn(() => null),
}));

const REPO = 'web-everything/web-everything';
const NOW = Date.parse('2026-09-26T15:00:00Z');
const REV = 'a'.repeat(40);

const payload = (verdict, body = 'Claims: adds a guard.') => ({
  runId: 'review-pr-1', stopped: 'complete', verdict: { verdict },
  findings: {
    read: {
      title: 'fix the thing', body, diffText: 'diff --git a/x.mjs b/x.mjs\n+export const f = (n) => 10 / n;\n',
      netChangedFiles: ['x.mjs'], netBasis: { base: 'b'.repeat(40), rev: REV },
    },
    judge: { findings: [] },
    judgeSecurity: { findings: [] },
  },
});

const BREAK = { summary: 'f(0) returns Infinity instead of rejecting the zero divisor', category: 'failing-input', file: 'x.mjs', line: 1, impactIfUnfixed: 'broken', failure_scenario: 'f(0)' };
const HOLE = { summary: 'the guard trusts a caller-supplied path, so ../ escapes the checkout', category: 'security', file: 'x.mjs', line: 1, impactIfUnfixed: 'unrecoverable', failure_scenario: 'f("../../etc")' };
const answer = (findings) => `Tried hard.\n\n\`\`\`json\n${JSON.stringify({ lenses: { 'red-team': { verdict: findings.length ? 'changes' : 'accept', findings } } })}\n\`\`\``;
/** A direct-task report in whichever provider's shape the seat was routed to (codex: lastMessage; gemini: events). */
const report = (provider, text) => (provider === 'codex' ? { lastMessage: text, exitCode: 0 } : { events: { finalResponse: text } });
const seatSays = (findings) => async ({ provider }) => ({ report: report(provider, answer(findings)) });

function fakeIo(over = {}) {
  const calls = [];
  const rows = [];
  const trials = [];
  const ledgerBox = {};
  const io = {
    readRequestOwner: () => 'ours',
    readSeatSettings: () => ({ tool: {}, platform: {} }),
    now: () => NOW,
    newId: (() => { let n = 0; return () => `call-${++n}`; })(),
    log: (l) => calls.push(['log', l]),
    readRecords: () => [],
    reserveCalls: ({ provider, want, dailyCap, now }) => {
      const r = reserveSeatCalls({ ledger: ledgerBox[provider] ?? null, records: io.readRecords(), want, dailyCap, now, newId: io.newId, provider });
      ledgerBox[provider] = r.ledger;
      calls.push(['reserve', provider, want, r.callIds.length]);
      return r;
    },
    append: (row) => {
      const v = validateScorecard({ v: 1, scoredAt: new Date(NOW).toISOString(), ...row });
      if (!v.ok) throw new Error(v.errors.join('; '));
      rows.push(row);
    },
    cliAvailable: () => true,
    spendRedTeamRetry: () => true,
    makeScratch: (o) => { calls.push(['scratch', o]); return '/tmp/x00g3tt-scratch'; },
    removeScratch: (d) => calls.push(['rm', d]),
    writeFile: (p, t) => calls.push(['write', p, t]),
    readHeadMessage: (_dir, rev) => rev ? '' : 'fix: guard\n\nCo-Authored-By: Claude Opus 5.5 (1M context) <noreply@anthropic.com>\n',
    runSeat: async (o) => { calls.push(['seat', o]); return { report: report(o.provider, answer([BREAK])) }; },
    runRecheck: async (o) => { calls.push(['recheck', o]); return { checks: [{ index: 0, confirmed: true, reason: 'the diff divides by n with no zero check' }] }; },
    logTrial: (row) => { trials.push(row); return row; },
    listComments: () => { calls.push(['list']); return []; },
    postComment: (o) => calls.push(['post', o]),
    ...over,
  };
  return { io, calls, rows, trials };
}

describe('failed red-team executions (#6096)', () => {
  it.each(['quota', 'daily cap'])('a failed seat still defers another call under its %s', async limit => {
    const { io, rows, calls } = fakeIo({ cliAvailable: provider => provider === 'codex',
      runSeat: async () => limit === 'quota'
        ? { report: { quotaState: 'exhausted', quotaResetsAt: NOW + 60 * 60_000 }, error: 'quota exhausted' }
        : { report: null, error: 'provider unavailable' } });
    io.readRecords = () => rows;
    const append = io.append;
    io.append = row => append({ ...row, scoredAt: new Date(NOW).toISOString() });
    const input = { pr: 5, repo: REPO, loopPayload: payload('accept'),
      env: { WE_REVIEW_SEAT_CAP_CODEX: limit === 'daily cap' ? '1' : '100' } };
    expect((await runRedTeam(input, io)).status).toBe('failed');
    const result = await runRedTeam(input, io);
    expect(result).toMatchObject({ status: 'skipped', deferredByCap: true });
    expect(result.reason).toContain(limit === 'quota' ? 'quota exhausted' : 'daily-cap:');
    expect(calls.filter(call => call[0] === 'reserve')).toHaveLength(1);
    expect(rows).toHaveLength(1);
  });

  it.each([
    [{ report: null, error: 'provider unavailable' }, 'error', 'provider unavailable'],
    [{ report: null, timedOut: true }, 'timeout', 'seat call hit its wall'],
    [{ report: { quotaState: 'exhausted' }, error: 'quota exhausted' }, 'quota-exhausted', 'quota exhausted'],
  ])('returns failed with the seat reason and retains budget evidence: %s', async (run, status, reason) => {
    const redTeamStatus = vi.fn();
    const { io, rows, calls, trials } = fakeIo({ redTeamStatus, runSeat: async () => run });
    const result = await runRedTeam({ pr: 5, repo: REPO, loopPayload: payload('accept'), env: {} }, io);
    expect(result).toMatchObject({ status: 'failed', reason, foldedVerdict: 'needs-human', rowsWritten: 1 });
    expect(redTeamStatus).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'finished', result: 'failed' }));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status, error: reason, rev: REV });
    expect(result.findings).toEqual([]);
    expect(trials).toEqual([]);
    expect(calls.some(c => ['post', 'recheck'].includes(c[0]))).toBe(false);
  });
});

describe('a confirmed break is stored before anything relies on it', () => {
  const run = io => runRedTeam({ pr: 5, repo: REPO, loopPayload: payload('accept'), env: {} }, io);

  it('writes the evidence rows first and posts the comment after', async () => {
    const order = [];
    const { io } = fakeIo();
    const append = io.append;
    io.append = row => { append(row); order.push(row.dispatchKind); };
    io.postComment = () => order.push('comment');
    await run(io);
    expect(order).toContain(RED_TEAM_MISS_DISPATCH_KIND);
    expect(order.indexOf('comment')).toBe(order.length - 1);
  });

  it('a row that cannot be written still posts the confirmed break, which is then its record, and says so in the log', async () => {
    const posted = [];
    const { io, rows, calls } = fakeIo({ postComment: o => posted.push(o.body) });
    io.append = () => { throw new Error('the store is full'); };
    const result = await run(io);
    expect(rows).toHaveLength(0);
    expect(posted).toHaveLength(1);
    expect(posted[0]).toContain('1 confirmed');
    expect(result).toMatchObject({ rowsWritten: 0, confirmedMissCount: 1, foldedVerdict: 'changes' });
    expect(calls.filter(c => c[0] === 'log' && String(c[1]).includes('NOT written')).length).toBeGreaterThan(0);
  });
});

describe('speculative red-team repository isolation', () => {
  it.each([REPO, 'other/repo', undefined])('only a clean row from the target repository supersedes a pass: %s', async rowRepo => {
    const { io, calls, rows } = fakeIo();
    const loopPayload = payload('accept');
    const pass = await speculateRedTeam({ pr: 5, repo: REPO, read: loopPayload.findings.read, env: {}, resume: false }, io);
    expect(pass.status).toBe('speculated');
    io.readRecords = () => [{ dispatchKind: REVIEW_SEAT_DISPATCH_KIND, seat: 'red-team',
      pr: 5, repo: rowRepo, rev: REV, status: 'ok', callId: 'later-call' }];
    const result = await finishSpeculativeRedTeam({ pr: 5, repo: REPO, loopPayload, pass, env: {} }, io);
    expect(result.status).toBe(rowRepo === REPO ? 'superseded' : 'ran');
    expect(calls.filter(c => c[0] === 'post')).toHaveLength(rowRepo === REPO ? 0 : 1);
    expect(rows.filter(row => row.dispatchKind === REVIEW_SEAT_DISPATCH_KIND)).toHaveLength(rowRepo === REPO ? 0 : 1);
  });
});

describe('x00g3tt — the red team fires on ACCEPT only', () => {
  it('an accepted PR gets exactly one red-team dispatch to a non-Claude provider', async () => {
    const { io, calls } = fakeIo();
    const r = await runRedTeam({ pr: 5, repo: REPO, lanePath: '/lane', loopPayload: payload('accept'), env: {} }, io);
    const seats = calls.filter((c) => c[0] === 'seat');
    expect(seats).toHaveLength(1);
    expect(['codex', 'agy-claude', 'agy-gemini']).toContain(seats[0][1].provider);
    expect(seats[0][1]).toMatchObject({ model: RED_TEAM_MODELS[seats[0][1].provider].model, effort: 'high' });
    expect(r.status).toBe('ran');
  });

  it('card x6ov12s — a held-but-probe-due codex is still admitted to the red-team pass (both call sites wired)', async () => {
    // Same live-incident shape as review-extra-seats.test.mjs's runExtraSeats case: codex's last row would
    // still hold under the plain `quotaHold` reader (99% gauge, resetsAt days out); this call site must read
    // it through `quotaHoldOrProbe` too, so a full probe interval past that row's own `scoredAt` admits it.
    const heldRow = {
      dispatchKind: 'review-seat', provider: 'codex', status: 'ok',
      quotaUsedPercent: 99, quotaResetsAt: '2026-10-03T17:11:00-04:00', scoredAt: '2026-09-28T22:31:00-04:00',
    };
    const now = Date.parse(heldRow.scoredAt) + DEFAULT_PROBE_INTERVAL_MS;
    const { io, calls } = fakeIo({
      now: () => now,
      readRecords: () => [heldRow],
      // Only codex is a real candidate here — the other two providers' own CLI is unavailable, so this run's
      // ONE dispatch can only reach codex, and only if the red-team's own quotaHold(...) call site was swapped
      // to quotaHoldOrProbe(...) too. Left un-swapped (soak break), codex reads as held and NOTHING is available.
      cliAvailable: (p) => p === 'codex',
    });
    const r = await runRedTeam({ pr: 5, repo: REPO, lanePath: '/lane', loopPayload: payload('accept'), env: {} }, io);
    expect(r.status).toBe('ran');
    const seats = calls.filter((c) => c[0] === 'seat');
    expect(seats).toHaveLength(1);
    expect(seats[0][1].provider).toBe('codex');
  });

  it.each(['changes', 'needs-human', null])('a %s verdict gets NO red-team dispatch', async (verdict) => {
    const { io, calls } = fakeIo();
    const r = await runRedTeam({ pr: 5, repo: REPO, lanePath: '/lane', loopPayload: payload(verdict), env: {} }, io);
    expect(r.status).toBe('not-owed');
    expect(calls.some((c) => ['seat', 'reserve', 'scratch'].includes(c[0]))).toBe(false);
  });

  it('its own kill switch, and the added-seats one, each turn it off before anything is read', async () => {
    expect(redTeamEnabled({})).toBe(true);
    expect(redTeamEnabled({ [RED_TEAM_ENV]: '0' })).toBe(false);
    expect(redTeamEnabled({ [EXTRA_SEATS_ENV]: 'off' })).toBe(false);
    const { io, calls } = fakeIo({ readRecords: () => { throw new Error('must not read'); } });
    const r = await runRedTeam({ pr: 5, repo: REPO, lanePath: '/lane', loopPayload: payload('accept'), env: { [RED_TEAM_ENV]: '0' } }, io);
    expect(r.status).toBe('disabled');
    expect(calls).toEqual([]);
  });

  it('shares the added seats\' PER-PROVIDER cap: with every provider\'s day spent it launches nothing', async () => {
    const spentRow = (provider) => ({ dispatchKind: REVIEW_SEAT_DISPATCH_KIND, provider, callId: `old-${provider}`, scoredAt: new Date(NOW).toISOString(), status: 'ok' });
    const spent = ['codex', 'agy-claude', 'agy-gemini'].map(spentRow);
    const { io, calls } = fakeIo({ readRecords: () => spent });
    const env = { [PROVIDER_CAP_ENV.codex]: '1', [PROVIDER_CAP_ENV['agy-claude']]: '1', [PROVIDER_CAP_ENV['agy-gemini']]: '1' };
    const r = await runRedTeam({ pr: 5, repo: REPO, lanePath: '/lane', loopPayload: payload('accept'), env }, io);
    expect(r).toMatchObject({ status: 'skipped', reason: expect.stringMatching(/daily-cap/) });
    expect(calls.some((c) => c[0] === 'seat')).toBe(false);
  });

  it('card xn2wf9t — codex AT ITS OWN CAP still runs the red team, falling back to an antigravity backend (never "no seat")', async () => {
    const spent = [{ dispatchKind: REVIEW_SEAT_DISPATCH_KIND, provider: 'codex', callId: 'old-1', scoredAt: new Date(NOW).toISOString(), status: 'ok' }];
    const { io, calls } = fakeIo({ readRecords: () => spent });
    const r = await runRedTeam({ pr: 5, repo: REPO, lanePath: '/lane', loopPayload: payload('accept'), env: { [PROVIDER_CAP_ENV.codex]: '1' } }, io);
    expect(r.status).toBe('ran');
    expect(['agy-claude', 'agy-gemini']).toContain(r.provider);
    const seats = calls.filter((c) => c[0] === 'seat');
    expect(seats).toHaveLength(1);
    expect(seats[0][1].provider).not.toBe('codex');
  });

  it('never runs twice for the same head once a clean row exists', async () => {
    const prior = [{ dispatchKind: REVIEW_SEAT_DISPATCH_KIND, seat: 'red-team', pr: 5, repo: REPO, rev: REV, status: 'ok' }];
    expect(redTeamAlreadyRan(prior, 5, REV, REPO)).toBe(true);
    expect(redTeamAlreadyRan(prior, 5, 'c'.repeat(40), REPO)).toBe(false);
    // The pass finished (its comment is up), so nothing is owed. When the comment is missing, see the resume tests.
    const { io, calls } = fakeIo({ readRecords: () => prior, listComments: () => [{ body: redTeamMarker(5, REV), author: { login: 'web-everything', ...gqlAccount('web-everything') } }] });
    expect((await runRedTeam({ pr: 5, repo: REPO, lanePath: '/lane', loopPayload: payload('accept'), env: {} }, io)).status).toBe('already-ran');
    expect(calls.some((c) => c[0] === 'seat' || c[0] === 'post')).toBe(false);
  });

  it('skips a provider under a quota hold and a missing CLI, and says why when none is left', async () => {
    const { io } = fakeIo({ cliAvailable: () => false });
    const r = await runRedTeam({ pr: 5, repo: REPO, lanePath: '/lane', loopPayload: payload('accept'), env: {} }, io);
    expect(r).toMatchObject({ status: 'skipped', reason: expect.stringMatching(/CLI not found/) });
  });
});

describe('x00g3tt — evidence, Claude re-check and confirmed misses', () => {
  it('writes the red-team seat row plus one miss row per accepting seat and one for the builder', async () => {
    const { io, rows } = fakeIo();
    const r = await runRedTeam({ pr: 5, repo: REPO, lanePath: '/lane', loopPayload: payload('accept'), env: {} }, io);
    expect(r).toMatchObject({ confirmedMissCount: 1, foldedVerdict: 'changes', recheckStatus: 'ok', rowsWritten: 3 });
    const [seat, ...misses] = rows;
    expect(seat).toMatchObject({
      dispatchKind: REVIEW_SEAT_DISPATCH_KIND, seat: 'red-team', lens: 'red-team', taskType: 'review-lens:red-team',
      rev: REV, status: 'ok', seatVerdict: 'changes', confirmedMissCount: 1, foldedVerdict: 'changes', claudeVerdict: 'accept',
    });
    expect(seat.findings[0]).toMatchObject({ file: 'x.mjs', category: 'failing-input', confirmedByRecheck: true });
    expect(misses.map((m) => [m.dispatchKind, m.missRole, m.provider, m.model])).toEqual([
      [RED_TEAM_MISS_DISPATCH_KIND, 'accepting-review', 'claude', ACCEPTING_SEAT_MODEL],
      [RED_TEAM_MISS_DISPATCH_KIND, 'builder', 'claude', 'claude-opus-5.5'],
    ]);
    expect(misses[0]).toMatchObject({ claudeSeat: 'judge', taskType: 'red-team-miss:review-lens:correctness', outcome: null });
    // #4034 follow-up (card 4034b) — every row, seat AND both misses, stamps the loop's own net changed files.
    for (const r of rows) expect(r.changedFiles).toEqual(['x.mjs']);
  });

  it('the accepting-seat model matches review-pr\'s mandatory seats', () => {
    expect(ACCEPTING_SEAT_MODEL).toBe(JUDGE_MODEL);
  });

  it('pins the security miss model to the security request model', async () => {
    const { ACCEPTING_SECURITY_SEAT_MODEL } = await import('../review-extra-seats.mjs');
    const { SECURITY_JUDGE_MODEL } = await import('../review-pr.mjs');
    expect(ACCEPTING_SECURITY_SEAT_MODEL).toBe('opus');
    expect(ACCEPTING_SECURITY_SEAT_MODEL).toBe(SECURITY_JUDGE_MODEL);
  });

  it('stamps confirmed security misses Opus and correctness misses Sonnet', () => {
    const rows = buildMissRows({
      pr: 5, repo: REPO, rev: REV, runCallId: 'security-model-miss', redTeamProvider: 'codex', redTeamModel: 'm',
      builder: { provider: 'claude', model: 'claude-opus-5.5', source: 'co-authored-by' },
      confirmed: [{ ...HOLE, confirmedByRecheck: true }, { ...BREAK, confirmedByRecheck: true }],
    });
    expect(rows.filter(r => r.missRole === 'accepting-review').map(r => [r.claudeSeat, r.model])).toEqual([
      ['judgeSecurity', 'opus'], ['judge', 'sonnet'],
    ]);
  });

  it('a break Claude does NOT confirm records no miss, and the accept stands', async () => {
    const { io, rows, trials } = fakeIo({ runRecheck: async () => ({ checks: [{ index: 0, confirmed: false, reason: 'n is validated upstream' }] }) });
    const r = await runRedTeam({ pr: 5, repo: REPO, lanePath: '/lane', loopPayload: payload('accept'), env: {} }, io);
    expect(r).toMatchObject({ confirmedMissCount: 0, foldedVerdict: 'accept' });
    expect(rows).toHaveLength(1);
    expect(trials).toEqual([]);
  });

  it('a crashed re-check confirms nothing (a miss is never inferred)', async () => {
    const { io, rows } = fakeIo({ runRecheck: async () => { throw new Error('claude not logged in'); } });
    const r = await runRedTeam({ pr: 5, repo: REPO, lanePath: '/lane', loopPayload: payload('accept'), env: {} }, io);
    expect(r.recheckStatus).toBe('error');
    expect(r.comment.body).not.toContain('claude not logged in');
    expect(r.confirmedMissCount).toBe(0);
    expect(rows.filter((x) => x.dispatchKind === RED_TEAM_MISS_DISPATCH_KIND)).toEqual([]);
  });

  it('a security break counts against the security seat', async () => {
    const { io, rows } = fakeIo({
      runSeat: seatSays([BREAK, HOLE]),
      runRecheck: async () => ({ checks: [{ index: 0, confirmed: true, reason: 'y' }, { index: 1, confirmed: true, reason: 'y' }] }),
    });
    await runRedTeam({ pr: 5, repo: REPO, lanePath: '/lane', loopPayload: payload('accept'), env: {} }, io);
    const seats = rows.filter((x) => x.missRole === 'accepting-review').map((x) => [x.claudeSeat, x.missCount]);
    expect(seats).toEqual([['judge', 1], ['judgeSecurity', 1]]);
  });

  it('a clean pass skips the re-check and writes one row with the accept standing', async () => {
    const { io, rows, calls } = fakeIo({ runSeat: seatSays([]) });
    const r = await runRedTeam({ pr: 5, repo: REPO, lanePath: '/lane', loopPayload: payload('accept'), env: {} }, io);
    expect(r).toMatchObject({ foldedVerdict: 'accept', recheckStatus: 'not-needed' });
    expect(calls.some((c) => c[0] === 'recheck')).toBe(false);
    expect(rows).toHaveLength(1);
  });

  it('a timed-out red team records needs-human, posts nothing, confirms nothing', async () => {
    const { io, rows, calls } = fakeIo({ runSeat: async () => ({ report: null, timedOut: true }) });
    const r = await runRedTeam({ pr: 5, repo: REPO, lanePath: '/lane', loopPayload: payload('accept'), env: {} }, io);
    expect(r).toMatchObject({ foldedVerdict: 'needs-human', comment: { status: 'not-posted' } });
    expect(rows[0].status).toBe('timeout');
    expect(calls.some((c) => c[0] === 'post')).toBe(false);
  });

  it('a DELEGATED builder\'s confirmed miss also lands as its delegation trial (reworked, informative), once per PR', async () => {
    const body = `Claims: adds a guard.\n\n${buildDelegationMarker({ provider: 'codex', model: 'gpt-6-astra', taskType: 'bugfix' })}`;
    const { io, trials, rows } = fakeIo();
    const r = await runRedTeam({ pr: 5, repo: REPO, lanePath: '/lane', loopPayload: payload('accept', body), env: {} }, io);
    expect(r.delegationTrial).toBe('logged');
    expect(trials[0]).toMatchObject({ provider: 'codex', model: 'gpt-6-astra', taskType: 'bugfix', outcome: 'reworked', informative: true, verifiedBy: 'independent-claude', pr: 5 });
    // #4034 follow-up (card 4034b) — the builder's REWORKED delegation trial is exactly the row #4034's
    // critical-work rule reads for a miss; it must carry scope, not just the evidence rows.
    expect(trials[0].changedFiles).toEqual(['x.mjs']);
    expect(rows.at(-1)).toMatchObject({ missRole: 'builder', provider: 'codex', model: 'gpt-6-astra', taskType: 'red-team-miss:builder:bugfix' });
    const again = fakeIo({ readRecords: () => [{ dispatchKind: 'session-delegation', pr: 5, outcome: 'reworked' }] });
    expect((await runRedTeam({ pr: 5, repo: REPO, lanePath: '/lane', loopPayload: payload('accept', body), env: {} }, again.io)).delegationTrial).toBe('already-logged');
    expect(again.trials).toEqual([]);
  });

  it('resolveBuilder: marker, then the Claude co-author trailer, then unknown', () => {
    expect(resolveBuilder({ body: buildDelegationMarker({ provider: 'gemini', model: 'g3', taskType: 'doc-fix' }) })).toMatchObject({ provider: 'gemini', delegated: true });
    expect(resolveBuilder({ headMessage: 'x\n\nCo-Authored-By: Claude Sonnet 4.6 <noreply@anthropic.com>' })).toMatchObject({ provider: 'claude', model: 'claude-sonnet-4.6' });
    expect(resolveBuilder({})).toMatchObject({ provider: 'unknown', source: 'none' });
  });

  it('applyRecheck fails closed on missing or malformed answers', () => {
    const out = applyRecheck([BREAK, HOLE], { checks: [{ index: 1, confirmed: 'yes' }] });
    expect(out.map((f) => f.confirmedByRecheck)).toEqual([false, false]);
  });

  it('miss rows are valid scorecard rows', () => {
    const rows = buildMissRows({ pr: 5, repo: REPO, rev: REV, runCallId: 'c', redTeamProvider: 'codex', redTeamModel: 'm', builder: { provider: 'claude', model: 'claude-opus-5.5', taskType: null, source: 'co-authored-by' }, confirmed: [BREAK] });
    for (const r of rows) expect(validateScorecard(r).ok).toBe(true);
    expect(buildMissRows({ pr: 5, repo: REPO, rev: REV, confirmed: [], builder: {} })).toEqual([]);
  });

  it('miss rows stamp changedFiles when the caller supplies it, and null (never []) when it does not (#4034 follow-up)', () => {
    const withFiles = buildMissRows({ pr: 5, repo: REPO, rev: REV, runCallId: 'c', redTeamProvider: 'codex', redTeamModel: 'm', builder: { provider: 'claude', model: 'claude-opus-5.5', taskType: null, source: 'co-authored-by' }, confirmed: [BREAK], changedFiles: ['x.mjs'] });
    for (const r of withFiles) expect(r.changedFiles).toEqual(['x.mjs']);
    const withoutFiles = buildMissRows({ pr: 5, repo: REPO, rev: REV, runCallId: 'c', redTeamProvider: 'codex', redTeamModel: 'm', builder: { provider: 'claude', model: 'claude-opus-5.5', taskType: null, source: 'co-authored-by' }, confirmed: [BREAK] });
    for (const r of withoutFiles) expect(r.changedFiles).toBeNull();
  });

  it('resuming a red-team pass (a prior clean row already exists) carries the prior row\'s changedFiles forward, not a fresh diff', async () => {
    const prior = {
      dispatchKind: REVIEW_SEAT_DISPATCH_KIND, seat: RED_TEAM_SEAT.seat, status: 'ok',
      provider: 'agy-gemini', model: RED_TEAM_MODELS['agy-gemini'].model, callId: 'call-1', rev: REV,
      pr: 5, repo: REPO, findings: [{ ...BREAK, confirmedByRecheck: true }], builder: { provider: 'claude', model: 'claude-opus-5.5', source: 'co-authored-by' },
      recheckStatus: 'ok', foldedVerdict: 'changes', changedFiles: ['prior/scope.mjs'],
    };
    const { io, rows } = fakeIo({ readRecords: () => [prior] });
    await runRedTeam({ pr: 5, repo: REPO, lanePath: '/lane', loopPayload: payload('accept'), env: {} }, io);
    const misses = rows.filter((r) => r.dispatchKind === RED_TEAM_MISS_DISPATCH_KIND);
    expect(misses.length).toBeGreaterThan(0);
    for (const m of misses) expect(m.changedFiles).toEqual(['prior/scope.mjs']);
  });
});

describe('x00g3tt — the ONE advisory comment, deduped by a trusted marker', () => {
  it('posts once, starting with the marker, and reports advisory status', async () => {
    const { io, calls } = fakeIo();
    const r = await runRedTeam({ pr: 5, repo: REPO, lanePath: '/lane', loopPayload: payload('accept'), env: {} }, io);
    const posts = calls.filter((c) => c[0] === 'post');
    expect(posts).toHaveLength(1);
    expect(posts[0][1].body.startsWith(redTeamMarker(5, REV))).toBe(true);
    expect(posts[0][1].body).toMatch(/Advisory only/);
    expect(posts[0][1].body).toMatch(/\[\*\*confirmed\*\*\]/);
    expect(r.comment.status).toBe('posted');
  });

  it('a trusted marker already there dedups; a forged one from another login does not', async () => {
    const body = `${redTeamMarker(5, REV)}\nold`;
    expect(redTeamCommentPosted([{ body, author: { login: 'web-everything', ...gqlAccount('web-everything') } }], 5, REV)).toBe(true);
    expect(redTeamCommentPosted([{ body, author: { login: 'mallory' } }], 5, REV)).toBe(false);
    expect(redTeamCommentPosted([body], 5, REV)).toBe(false);
    const { io, calls } = fakeIo({ listComments: () => [{ body, author: { login: 'web-everything', ...gqlAccount('web-everything') } }] });
    expect((await runRedTeam({ pr: 5, repo: REPO, lanePath: '/lane', loopPayload: payload('accept'), env: {} }, io)).comment.status).toBe('deduped');
    expect(calls.some((c) => c[0] === 'post')).toBe(false);
  });

  it('replay (post:false) renders the comment and never lists or posts', async () => {
    const { io, calls } = fakeIo();
    const r = await runRedTeam({ pr: 5, repo: REPO, lanePath: '/lane', loopPayload: payload('accept'), env: {}, post: false }, io);
    expect(r.comment).toMatchObject({ status: 'not-posted', body: expect.stringContaining('Post-accept red team') });
    expect(calls.some((c) => c[0] === 'post' || c[0] === 'list')).toBe(false);
  });

  it('a clean pass says so', () => {
    const text = renderRedTeamComment({ pr: 5, rev: REV, provider: 'codex', model: 'm', findings: [], recheckStatus: 'not-needed', foldedVerdict: 'accept' });
    expect(text).toMatch(/no break found/);
  });

  it('the rendered marker for PR 5848 body outside the generated marker line is clean for the secret scrub', () => {
    const rev = 'bc0ffddd262712cf405cafbf7e8118b335c267ff';
    const body = renderRedTeamComment({ pr: 5848, rev, provider: 'codex', model: 'm', findings: [], recheckStatus: 'not-needed', foldedVerdict: 'accept' });
    const marker = body.split('\n')[0];
    expect(marker).toBe(redTeamMarker(5848, rev));
    expect(scrubPublish(body.slice(body.indexOf('\n') + 1))).toEqual([]);
  });
});

describe('x00g3tt — a clean seat row never strands an unfinished effect (PR #2735 review)', () => {
  const DELEGATED = `Claims: adds a guard.\n\n${buildDelegationMarker({ provider: 'codex', model: 'gpt-6-astra', taskType: 'bugfix' })}`;
  const run = (io, over = {}) => runRedTeam({ pr: 5, repo: REPO, lanePath: '/lane', loopPayload: payload('accept'), env: {}, ...over }, io);
  const trustedMarker = () => [{ body: `${redTeamMarker(5, REV)}\nold`, author: { login: 'web-everything', ...gqlAccount('web-everything') } }];

  it('resumes a completed zero-finding row for PR 5848 and posts its missing comment', async () => {
    const rev = 'bc0ffddd262712cf405cafbf7e8118b335c267ff';
    const prior = {
      dispatchKind: REVIEW_SEAT_DISPATCH_KIND, seat: RED_TEAM_SEAT.seat, status: 'ok',
      provider: 'codex', model: 'm', callId: 'call-1', rev, pr: 5848, repo: REPO,
      findings: [], findingsCount: 0, confirmedMissCount: 0, recheckStatus: 'not-needed', foldedVerdict: 'accept',
    };
    const p = payload('accept');
    p.findings.read.netBasis.rev = rev;
    const { io, calls } = fakeIo({ readRecords: () => [prior] });
    const r = await run(io, { pr: 5848, loopPayload: p, post: true });
    expect(r).toMatchObject({ status: 'resumed', comment: { status: 'posted' } });
    expect(r.comment.body.startsWith(redTeamMarker(5848, rev))).toBe(true);
    expect(calls.filter(c => c[0] === 'post')).toHaveLength(1);
  });

  it('a resumed comment containing a real secret is withheld and counts as failed', async () => {
    const secret = 'AKIA' + '1234567890ABCDEF';
    // Finding fields are scrubbed individually; the legacy model reaches the final body scrub.
    const prior = {
      dispatchKind: REVIEW_SEAT_DISPATCH_KIND, seat: RED_TEAM_SEAT.seat, status: 'ok',
      provider: 'codex', model: secret, callId: 'call-1', rev: REV, pr: 5, repo: REPO,
      findings: [], findingsCount: 0, confirmedMissCount: 0, recheckStatus: 'not-needed', foldedVerdict: 'accept',
    };
    const body = renderRedTeamComment(prior);
    expect(body).toContain(secret);
    expect(scrubPublish(body.split('\n')[0])).toEqual([]);
    expect(scrubPublish(body)).not.toEqual([]);
    const { io, calls } = fakeIo({ readRecords: () => [prior] });
    const r = await run(io, { post: true });
    expect(r).toMatchObject({ status: 'resumed', comment: { status: 'withheld' } });
    expect(r.reason).toContain('still failing');
    expect(r.status).not.toBe('already-ran');
    expect(calls.some(c => c[0] === 'post')).toBe(false);
  });

  it.each([
    ['a short text keeps a stored yes', 'f(0) returns Infinity', true, 'possible'],
    ['a stored no', 'f(0) returns Infinity', false, 'none'],
  ])('a resumed comment repeats the stored security answer: %s', async (_name, summary, stored, shown) => {
    const prior = {
      dispatchKind: REVIEW_SEAT_DISPATCH_KIND, seat: RED_TEAM_SEAT.seat, status: 'ok',
      provider: 'codex', model: 'm', callId: 'call-1', rev: REV, pr: 5, repo: REPO, recheckStatus: 'ok', foldedVerdict: 'accept',
      findingsCount: 1, findings: [{ ...BREAK, summary, couldBeSecurity: stored, confirmedByRecheck: false, filesRead: ['x.mjs'], recheckOutcome: 'not confirmed' }],
    };
    const { io } = fakeIo({ readRecords: () => [prior] });
    const r = await run(io);
    expect(r.status).toBe('resumed');
    expect(r.comment.body).toContain(`   - Security: ${shown}\n`);
  });

  const olderRow = (over = {}, finding = {}) => ({
    dispatchKind: REVIEW_SEAT_DISPATCH_KIND, seat: RED_TEAM_SEAT.seat, status: 'ok',
    provider: 'codex', model: 'm', callId: 'call-1', rev: REV, pr: 5, repo: REPO, recheckStatus: 'ok', foldedVerdict: 'accept',
    confirmedMissCount: 0, findingsCount: 1,
    findings: [{ ...BREAK, confirmedByRecheck: false, filesRead: ['x.mjs'], recheckOutcome: 'not confirmed', ...finding }], ...over,
  });

  it('a resumed older row without a stored security answer stays unsure', async () => {
    const prior = olderRow();
    const { io } = fakeIo({ readRecords: () => [prior] });
    const r = await run(io);
    expect(r.status).toBe('resumed');
    expect(r.comment.body).not.toContain('- Security:');
    expect(hadSecurityFinding([{ author: { login: 'web-everything' }, body: r.comment.body }])).toBe(true);
    expect(redTeamBrokePr([prior], 5, REPO)).toBe(true);
  });

  it('a resumed row that left findings out marks the kept ones as possible', async () => {
    const { io } = fakeIo({ readRecords: () => [olderRow({ droppedFindings: 1 }, { couldBeSecurity: false })] });
    expect((await run(io)).comment.body).toContain('   - Security: possible\n');
  });

  // The category and every other field are harmless; only one reviewer's class basis names security.
  const basis = (findingClass, classBasis) => ({ findingClass, classBasis });
  const PRINTED = 'the token is printed';
  it.each([
    ['the red team, with a re-check that gives no basis', basis('live-reproduced', PRINTED), {}],
    ['the re-check, whose stricter class wins', basis('theoretical-race', 'a rare order'), basis('live-reproduced', PRINTED)],
    ['the re-check, whose class ties', basis('live-reproduced', 'a rare order'), basis('live-reproduced', PRINTED)],
    ['the re-check, whose class is weaker', basis('live-reproduced', 'a rare order'), basis('theoretical-race', PRINTED)],
    ['the re-check, when the red team gave no basis', {}, basis('live-reproduced', PRINTED)],
    ['the red team, under a class nobody knows', basis('security-hole', 'a rare order'), {}],
  ])('a security word in the class basis of %s marks the stored finding', async (_name, own, checked) => {
    const { io, rows } = fakeIo({ runSeat: seatSays([{ ...BREAK, ...own }]),
      runRecheck: async () => ({ checks: [{ index: 0, confirmed: false, reason: 'not reproduced', filesRead: ['x.mjs'], ...checked }] }) });
    const r = await run(io);
    expect(rows[0].findings[0].couldBeSecurity).toBe(true);
    expect(r.comment.body).toContain('   - Security: possible\n');
  });

  it.each([[12, false], [13, true]])('%i findings: one past the bound still counts as security', async (count, counts) => {
    const whole = { ...BREAK, findingClass: 'live-reproduced', classBasis: 'read' };
    const found = Array.from({ length: count }, (_, i) => (i === 12 ? { ...whole, summary: 'the token is printed' } : whole));
    const { io, rows } = fakeIo({ runSeat: seatSays(found),
      runRecheck: async () => ({ checks: found.slice(0, 12).map((_f, index) => ({ index, confirmed: false, unverifiable: false,
        reason: 'relevant code refutes claim', filesRead: ['x.mjs'], findingClass: 'live-reproduced', classBasis: 'not reproduced' })) }) });
    const r = await run(io);
    expect(rows[0].findings).toHaveLength(12);
    expect(rows[0].droppedFindings).toBe(counts ? 1 : undefined);
    expect(rows[0].findings.every(f => f.couldBeSecurity === counts)).toBe(true);
    expect(r.comment.body).toContain(`   - Security: ${counts ? 'possible' : 'none'}\n`);
    expect(hadSecurityFinding([{ author: { login: 'web-everything' }, body: r.comment.body }])).toBe(counts);
    expect(redTeamBrokePr(rows, 5, REPO)).toBe(counts);
  });

  it('a failed comment post is retried on the next run, without re-running the model or spending a call', async () => {
    const first = fakeIo({ postComment: () => { throw new Error('gh: network unreachable'); } });
    expect((await run(first.io)).comment.status).toBe('error');
    const posted = [];
    const again = fakeIo({ readRecords: () => first.rows, postComment: (o) => posted.push(o) });
    const r = await run(again.io);
    expect(r.status).toBe('resumed');
    expect(r.comment.status).toBe('posted');
    expect(posted).toHaveLength(1);
    expect(posted[0].body.startsWith(redTeamMarker(5, REV))).toBe(true);
    expect(posted[0].body).toMatch(/\[\*\*confirmed\*\*\]/);
    expect(posted[0].body).toMatch(/Scenario: f\(0\)/);
    expect(again.calls.some((c) => c[0] === 'seat' || c[0] === 'reserve' || c[0] === 'recheck')).toBe(false);
    expect(again.rows).toEqual([]);
  });

  it('a miss row that failed to append is written on the next run — only the missing one', async () => {
    const first = fakeIo();
    const append = first.io.append;
    first.io.append = (row) => { if (row.missRole === 'builder') throw new Error('store: EIO'); append(row); };
    const r1 = await run(first.io);
    expect(r1.rowsWritten).toBe(2);
    const again = fakeIo({ readRecords: () => first.rows, listComments: trustedMarker });
    const r = await run(again.io);
    expect(r.status).toBe('resumed');
    expect(again.rows).toHaveLength(1);
    expect(again.rows[0]).toMatchObject({ dispatchKind: RED_TEAM_MISS_DISPATCH_KIND, missRole: 'builder', provider: 'claude', model: 'claude-opus-5.5', rev: REV, redTeamCallId: r1.callId });
    expect(again.calls.some((c) => c[0] === 'seat' || c[0] === 'post')).toBe(false);
  });

  it('a delegation trial that failed to log is logged on the next run', async () => {
    const first = fakeIo({ logTrial: () => { throw new Error('store: EIO'); } });
    expect((await run(first.io, { loopPayload: payload('accept', DELEGATED) })).delegationTrial).toMatch(/^error/);
    const again = fakeIo({ readRecords: () => first.rows, listComments: trustedMarker });
    const r = await run(again.io, { loopPayload: payload('accept', DELEGATED) });
    expect(r.delegationTrial).toBe('logged');
    expect(again.trials[0]).toMatchObject({ provider: 'codex', model: 'gpt-6-astra', taskType: 'bugfix', outcome: 'reworked', pr: 5 });
    expect(again.rows).toEqual([]);
  });

  it('once every effect is done a later run is already-ran and writes nothing', async () => {
    const first = fakeIo();
    await run(first.io, { loopPayload: payload('accept', DELEGATED) });
    const records = [...first.rows, { dispatchKind: 'session-delegation', pr: 5, outcome: 'reworked' }];
    const again = fakeIo({ readRecords: () => records, listComments: trustedMarker });
    expect((await run(again.io, { loopPayload: payload('accept', DELEGATED) })).status).toBe('already-ran');
    expect(again.rows).toEqual([]);
    expect(again.trials).toEqual([]);
    expect(again.calls.some((c) => c[0] === 'post' || c[0] === 'seat')).toBe(false);
  });
});

describe('x00g3tt — the replay never writes the shared store (PR #2735 review)', () => {
  const DELEGATED = `Claims.\n\n${buildDelegationMarker({ provider: 'codex', model: 'gpt-6-astra', taskType: 'bugfix' })}`;

  it('record:false writes no evidence row and logs no delegation trial, even on a confirmed break', async () => {
    const { io, rows, trials } = fakeIo();
    const r = await runRedTeam({ pr: 5, repo: REPO, lanePath: '/lane', loopPayload: payload('accept', DELEGATED), env: {}, post: false, record: false }, io);
    expect(r.confirmedMissCount).toBe(1);
    expect(rows).toEqual([]);
    expect(trials).toEqual([]);
    expect(r.rowsWritten).toBe(0);
    expect(r.delegationTrial).toMatch(/not recorded/);
  });

  it('a replay payload is never recorded, whatever the caller passed', async () => {
    const { io, rows, trials } = fakeIo();
    const p = replayPayload({ view: { title: 't', body: DELEGATED, headRefOid: REV, files: [] }, diffText: 'diff --git a/x b/x\n+x\n' });
    const r = await runRedTeam({ pr: 5, repo: REPO, lanePath: '/lane', loopPayload: p, env: {}, post: false }, io);
    expect(r.status).toBe('ran');
    expect(rows).toEqual([]);
    expect(trials).toEqual([]);
  });

  it('a replay does not mark the head as already-ran for the real post-accept run', async () => {
    const replay = fakeIo();
    await runRedTeam({ pr: 5, repo: REPO, lanePath: '/lane', loopPayload: payload('accept'), env: {}, post: false, record: false }, replay.io);
    const real = fakeIo({ readRecords: () => replay.rows });
    const r = await runRedTeam({ pr: 5, repo: REPO, lanePath: '/lane', loopPayload: payload('accept'), env: {} }, real.io);
    expect(r.status).toBe('ran');
    expect(real.calls.some((c) => c[0] === 'post')).toBe(true);
  });
});

describe('x00g3tt — briefs and replay input', () => {
  it('the red-team brief asks to BREAK an accepted change and names the answer key', () => {
    const t = buildRedTeamTask({ pr: 5, repo: REPO, title: 't', dir: '/d', diffFile: '/d/net.diff', bodyFile: '/d/b.md', changedFiles: ['x.mjs'], claudeFindings: [{ summary: 'known one' }] });
    expect(t).toMatch(/RED TEAM/);
    expect(t).toMatch(/ALREADY ACCEPTED/);
    expect(t).toMatch(/known one/);
    expect(t).toContain(`"${RED_TEAM_SEAT.key}"`);
    const inline = buildRedTeamTask({ pr: 5, repo: REPO, title: 't', inline: { diffText: 'DIFFBODY', body: 'B' } });
    expect(inline).toMatch(/cannot run commands/);
    expect(inline).toContain('DIFFBODY');
  });

  it('the re-check request carries every claim and the diff', () => {
    const q = buildRecheckRequest({ pr: 5, repo: REPO, title: 't', diffText: 'THE-DIFF', findings: [BREAK, HOLE] });
    expect(q.input).toContain('[0] (failing-input)');
    expect(q.input).toContain('[1] (security)');
    expect(q.input).toContain('THE-DIFF');
    expect(q.mandate).toMatch(/untrusted/);
  });

  it('replayPayload is an accept with the pinned head', () => {
    const p = replayPayload({ view: { title: 't', body: 'b', headRefOid: REV, files: [{ path: 'x.mjs' }] }, diffText: 'd' });
    expect(p).toMatchObject({ verdict: { verdict: 'accept' }, findings: { read: { netBasis: { rev: REV }, netChangedFiles: ['x.mjs'] } } });
  });
});

describe('x00g3tt — review-job: the red team is the post-accept hook, after the seats', () => {
  function jobIo(loop, over = {}) {
    const calls = [];
    const io = {
      root: '/daemon',
      now: (() => { let t = 1_000; return () => { t += 10; return t; }; })(),
      newActorId: () => 'actor',
      readPrevCompletion: () => null,
      report: (f) => calls.push(['report', f.status]),
      readRequestOwner: () => 'ours',
      claim: () => ({ ok: true }),
      updateRecord: () => {},
      unclaim: () => calls.push(['unclaim']),
      redTeamStatus: () => {},
      prepareLane: () => ({ head: 'a'.repeat(40) }),
      acquireLane: () => ({ lanePath: '/lanes/lane-7' }),
      runLoop: () => ({ status: 0, stdout: JSON.stringify(loop), stderr: '' }),
      releaseLane: () => calls.push(['release']),
      log: () => {},
      runExtraSeats: () => { calls.push(['seats']); return { status: 'ran', seats: [] }; },
      runRedTeam: (input) => { calls.push(['red-team', input]); return { status: 'ran', provider: 'codex', model: 'm', seat: { status: 'ok' }, findings: [{ summary: 's', confirmedByRecheck: true }], confirmedMissCount: 1, foldedVerdict: 'changes', recheckStatus: 'ok', comment: { status: 'posted' }, rowsWritten: 3 }; },
      ...over,
    };
    return { io, calls };
  }

  it('an accepted review runs the red team last, after release and the seats, and never changes the outcome', () => {
    const { io, calls } = jobIo(payload('accept'));
    const out = runReviewJob({ pr: 10, repo: REPO, pid: 99 }, io);
    expect(calls.map((c) => c[0])).toEqual(['report', 'report', 'release', 'unclaim', 'seats', 'red-team']);
    expect(calls.at(-1)[1]).toMatchObject({ pr: 10, repo: REPO, lanePath: '/lanes/lane-7' });
    expect(out).toMatchObject({ outcome: 'auto-cleared', verdict: 'accept', redTeam: { status: 'ran', confirmedMissCount: 1, comment: 'posted' } });
  });

  it('a bounced review never reaches the red team', () => {
    const { io, calls } = jobIo(payload('changes'));
    const out = runReviewJob({ pr: 10, repo: REPO, pid: 99 }, io);
    expect(calls.some((c) => c[0] === 'red-team')).toBe(false);
    expect(out.redTeam).toBeUndefined();
    expect(out.outcome).toBe('bounced');
  });

  it('a crashing red team is only a status', () => {
    const { io } = jobIo(payload('accept'), { runRedTeam: () => { throw new Error('boom'); } });
    const out = runReviewJob({ pr: 10, repo: REPO, pid: 99 }, io);
    expect(out.outcome).toBe('auto-cleared');
    expect(out.redTeam).toMatchObject({ status: 'error', reason: expect.stringMatching(/boom/) });
  });

  it('summarizeRedTeam keeps the essentials', () => {
    expect(summarizeRedTeam({ status: 'skipped', reason: 'daily-cap' })).toEqual({ status: 'skipped', reason: 'daily-cap' });
  });
});


describe('repo-grounded red-team re-check and card-only skips', () => {
  it.each(['codex', 'antigravity'])('rejects incompatible providers when repository reads are enabled: %s', async provider => {
    vi.mocked(resolveOperationRoute).mockReturnValue({ provider, model: 'test-model', effort: 'high' });
    const spawnRecheck = vi.fn(async () => ({ value: { checks: [] } }));
    try {
      const io = createRedTeamIo({ env: {}, spawnRecheck });
      const request = { pr: 5, lanePath: '/unused', rev: REV, readsRepo: true };
      await expect(io.runRecheck(request)).rejects.toThrow('repo re-check requires the Claude read-only tool allow-list');
      expect(spawnRecheck).not.toHaveBeenCalled();
      await expect(io.runRecheck({ ...request, readsRepo: false })).resolves.toEqual({ checks: [] });
      expect(spawnRecheck).toHaveBeenCalledTimes(1);
      expect(spawnRecheck.mock.calls[0][0]).not.toHaveProperty('allowedTools');
      expect(resolveOperationRoute).toHaveBeenCalledWith({ operation: 'review-recheck', available: ['claude', 'codex', 'antigravity'] });
    } finally { vi.mocked(resolveOperationRoute).mockReset().mockReturnValue(null); }
  });

  const unsafeFilesRead = [
    'AKIA' + '1234567890ABCDEF', 'src/AKIA' + '1234567890ABCDEF.mjs',
    '![x](https://evil.example/beacon)', '[x](https://evil.example/beacon)',
    '../outside', '/outside', 'a/../outside', 'a\\outside', 'a\nforged', 'a\rb', 'a\u2028b',
    '`file`', '"file"', '--option', '\uff0e\uff0e/outside', 'a\u200bb', 'a%2fb',
    'a\nb\n', 'a//b', './file', 'a/./b', '.git/config', 'a/'.repeat(301) + 'b',
  ];

  function evidenceStrings(value) {
    if (typeof value === 'string') return [value];
    if (value && typeof value === 'object') return Object.values(value).flatMap(evidenceStrings);
    return [];
  }

  it.each(unsafeFilesRead)('scrubs unsafe filesRead at the comment and evidence sinks: %j', async unsafe => {
    const { io, rows } = fakeIo({ runRecheck: async () => ({ checks: [{ index: 0, confirmed: false, reason: 'refuted', filesRead: [unsafe] }] }) });
    const result = await runRedTeam({ pr: 5, repo: REPO, loopPayload: payload('accept'), env: {} }, io);
    expect(rows).toHaveLength(1);
    expect(rows[0].findings[0]).toMatchObject({ file: BREAK.file, filesRead: [], recheckOutcome: 'unverifiable' });
    expect(result.comment.body).not.toContain(unsafe);
    // Inspect stored values: JSON property names include "file", and serialization escapes control characters.
    for (const value of evidenceStrings(rows)) expect(value).not.toContain(unsafe);
    // Direct rendering also covers retrying a legacy, unsanitized evidence row.
    const body = renderRedTeamComment({ pr: 5, rev: REV, findings: [{ ...BREAK, filesRead: [unsafe] }], recheckStatus: 'ok', foldedVerdict: 'accept' });
    expect(body).toContain('Files read: none');
    expect(body).not.toContain(unsafe);
  });

  it('scrubs filesRead when completing speculative evidence and retrying legacy rows', async () => {
    const first = fakeIo({ postComment: () => { throw new Error('offline'); } });
    const p = payload('accept');
    const pass = await speculateRedTeam({ pr: 5, repo: REPO, read: p.findings.read, env: {} }, first.io);
    const unsafe = 'AKIA' + '1234567890ABCDEF';
    pass.findings[0] = { ...pass.findings[0], confirmedByRecheck: false, recheckOutcome: 'not confirmed', filesRead: [unsafe] };
    await completeRedTeam({ pr: 5, repo: REPO, loopPayload: p, pass }, first.io);
    expect(first.rows[0].findings[0]).toMatchObject({ filesRead: [], recheckOutcome: 'unverifiable' });
    first.rows[0].findings[0].filesRead = [unsafe];
    first.rows[0].findings[0].recheckOutcome = 'not confirmed';
    const again = fakeIo({ readRecords: () => first.rows });
    const result = await runRedTeam({ pr: 5, repo: REPO, loopPayload: p, env: {} }, again.io);
    expect(result.comment.body).toContain('[unverifiable]');
    expect(result.comment.body).toContain('Files read: none');
    expect(result.comment.body).not.toContain(unsafe);
    expect(again.calls.some(c => c[0] === 'recheck')).toBe(false);
  });

  it('preserves safe relative filesRead and bounds evidence without truncating paths', () => {
    const filesRead = ['src/a-b.mjs', 'packages/@scope/a+b.mjs', 'docs/.hidden_file.md'];
    const [f] = applyRecheck([BREAK], { checks: [{ index: 0, confirmed: false, filesRead: [...filesRead, ...filesRead] }] });
    expect(f.filesRead).toEqual(filesRead);
    expect(f.recheckOutcome).toBe('not confirmed');
    const [bounded] = applyRecheck([BREAK], { checks: [{ index: 0, confirmed: false, filesRead: Array.from({ length: 101 }, (_, i) => `file-${i}.mjs`) }] });
    expect(bounded.filesRead).toHaveLength(100);
  });

  it.each(['summary', 'file', 'category', 'impactIfUnfixed', 'failure_scenario', 'recheckReason'])('scrubs model-controlled %s in rendered and stored findings', async field => {
    const { io, rows } = fakeIo();
    const p = payload('accept');
    const pass = await speculateRedTeam({ pr: 5, repo: REPO, read: p.findings.read, env: {} }, io);
    const secret = 'AKIA' + '1234567890ABCDEF';
    pass.findings[0][field] = secret;
    pass.parsed[RED_TEAM_SEAT.key].findings[0][field] = secret;
    const result = await completeRedTeam({ pr: 5, repo: REPO, loopPayload: p, pass }, io);
    expect(rows).toHaveLength(3); // Seat plus both accepting-review and builder miss rows.
    expect(JSON.stringify(rows)).not.toContain(secret);
    expect(result.comment.body).not.toContain(secret);
    const body = renderRedTeamComment({ pr: 5, rev: REV, findings: pass.findings, recheckStatus: 'ok', foldedVerdict: 'changes' });
    expect(body).not.toContain(secret);
  });

  it.each([true, false])('skips card-only probes before any reservation (speculative=%s)', async speculative => {
    const p = payload('accept');
    p.findings.read.netChangedFiles = ['backlog/123-card.md'];
    const { io, calls, rows } = fakeIo();
    const r = speculative
      ? await speculateRedTeam({ pr: 5, repo: REPO, lanePath: 'lane', read: p.findings.read, env: {} }, io)
      : await runRedTeam({ pr: 5, repo: REPO, lanePath: 'lane', loopPayload: p, env: {} }, io);
    expect(r).toEqual({ status: 'skipped', reason: 'red team skipped: card-only', policy: 'card-only' });
    expect(calls.every(c => c[0] === 'log')).toBe(true);
    expect(calls.some(c => c[1] === 'red team skipped: card-only')).toBe(true);
    expect(calls.find(c => c[0] === 'log')[1]).toMatch(/recheckReadsRepo=true.*standard.*skipCardOnly=true.*standard/);
    expect(rows).toEqual([]);
  });

  it.each([true, false])('includes rename sources before deciding to skip probes (speculative=%s)', async speculative => {
    for (const [files, renameSources, skipped] of [
      [['backlog/123-card.md'], ['scripts/x.mjs'], false],
      [['scripts/x.mjs'], ['backlog/123-card.md'], false],
      [['backlog/123-card.md'], ['backlog/122-card.md'], true],
      [['backlog/123-card.md'], ['backlog/122-card.md', 'scripts/x.mjs'], false],
      [['backlog/123-card.md'], 'scripts/x.mjs', false],
      [['backlog/123-card.md'], ['backlog/../scripts/x.mjs'], false],
      [[], ['backlog/122-card.md'], false],
    ]) {
      const p = payload('accept');
      p.findings.read.netChangedFiles = files;
      p.findings.read.netRenameSources = renameSources;
      const { io, calls, rows } = fakeIo();
      const result = speculative
        ? await speculateRedTeam({ pr: 5, repo: REPO, lanePath: 'lane', read: p.findings.read, env: {} }, io)
        : await runRedTeam({ pr: 5, repo: REPO, lanePath: 'lane', loopPayload: p, env: {} }, io);
      expect(result.status).toBe(skipped ? 'skipped' : speculative ? 'speculated' : 'ran');
      expect(calls.some(c => c[0] === 'recheck')).toBe(!skipped);
      if (skipped) {
        expect(result.reason).toBe('red team skipped: card-only');
        expect(calls.every(c => c[0] === 'log')).toBe(true);
        expect(rows).toEqual([]);
      }
    }
  });

  it.each([['backlog/123-card.md', 'code.mjs'], [], ['backlog/../code.mjs']])('does not skip a non-card or unknown diff: %j', async (...files) => {
    const p = payload('accept');
    p.findings.read.netChangedFiles = files;
    const { io, calls } = fakeIo();
    expect((await runRedTeam({ pr: 5, repo: REPO, lanePath: 'lane', loopPayload: p, env: {} }, io)).status).toBe('ran');
    const request = calls.find(c => c[0] === 'recheck')[1];
    expect(request).toMatchObject({ lanePath: 'lane', rev: REV, readsRepo: true });
    expect(request.mandate).toMatch(/open the cited files and their callers/);
    expect(request.mandate).toMatch(/filesRead/);
    expect(request.shape.properties.checks.items.required).toContain('filesRead');
  });

  it('rejects a speculative pass when rename sources change before completion', async () => {
    const p = payload('accept');
    p.findings.read.netChangedFiles = ['backlog/123-card.md'];
    p.findings.read.netRenameSources = ['scripts/x.mjs'];
    const { io, calls, rows } = fakeIo();
    const pass = await speculateRedTeam({ pr: 5, repo: REPO, read: p.findings.read, env: {} }, io);
    expect(pass.status).toBe('speculated');
    p.findings.read.netRenameSources = ['scripts/y.mjs'];
    expect(await finishSpeculativeRedTeam({ pr: 5, repo: REPO, loopPayload: p, pass, env: {} }, io)).toMatchObject({ status: 'stale' });
    expect(rows).toEqual([]);
    expect(calls.some(c => c[0] === 'post')).toBe(false);
  });

  it.each(['rename', 'copy'])('replay retains %s sources so code moved into backlog still probes', async kind => {
    const p = replayPayload({
      view: { title: 't', headRefOid: REV, files: [{ path: 'backlog/123-card.md' }] },
      diffText: `diff --git a/scripts/x.mjs b/backlog/123-card.md\nsimilarity index 100%\n${kind} from scripts/x.mjs\n${kind} to backlog/123-card.md\n`,
    });
    expect(p.findings.read.netRenameSources).toEqual(['scripts/x.mjs']);
    const { io, calls } = fakeIo();
    const result = await runRedTeam({ pr: 5, repo: REPO, loopPayload: p, env: {} }, io);
    expect(result.status).toBe('ran');
    expect(calls.some(c => c[0] === 'recheck')).toBe(true);
  });

  it('the env override may run card-only probes but may not remove repository tools (env only tightens)', async () => {
    const p = payload('accept');
    p.findings.read.netChangedFiles = ['backlog/123.md'];
    const { io, calls } = fakeIo();
    expect((await runRedTeam({ pr: 5, repo: REPO, lanePath: 'lane', loopPayload: p,
      env: { WE_RED_TEAM_SKIP_CARD_ONLY: 'false', WE_RED_TEAM_RECHECK_READS_REPO: '0' } }, io)).status).toBe('ran');
    expect(calls.find(c => c[0] === 'recheck')[1]).toMatchObject({ readsRepo: true });
    expect(calls.find(c => c[0] === 'log')[1]).toMatch(/recheckReadsRepo=true.*standard.*skipCardOnly=false.*env.*loosens/);
  });

  it.each(['opaqueCredential_123', 'read /home/user/.env\nopaqueCredential_123', 'x'.repeat(10000)])('withholds unrecognized re-check reasons at every publication sink (case %#)', async secret => {
    const first = fakeIo({
      runRecheck: async () => ({ checks: [{ index: 0, confirmed: true, reason: secret, filesRead: ['x.mjs'] }] }),
      postComment: () => { throw new Error('offline'); },
    });
    const p = payload('accept');
    const pass = await speculateRedTeam({ pr: 5, repo: REPO, read: p.findings.read, env: {} }, first.io);
    expect(pass.findings[0].recheckReason).toBe('reason withheld');
    // Completion also accepts passes persisted before the restricted reason vocabulary.
    pass.findings[0].recheckReason = secret;
    const result = await completeRedTeam({ pr: 5, repo: REPO, loopPayload: p, pass }, first.io);
    expect(result.comment.body).toContain('Re-check: reason withheld');
    for (const value of evidenceStrings(first.rows)) expect(value).not.toContain(secret);
    expect(renderRedTeamComment({ pr: 5, rev: REV, findings: [{ ...BREAK, recheckReason: secret }], recheckStatus: 'ok', foldedVerdict: 'accept' })).not.toContain(secret);
    first.rows[0].findings[0].recheckReason = secret;
    const retry = fakeIo({ readRecords: () => first.rows });
    const resumed = await runRedTeam({ pr: 5, repo: REPO, loopPayload: p, env: {} }, retry.io);
    expect(resumed.comment.body).toContain('Re-check: reason withheld');
    expect(resumed.comment.body).not.toContain(secret);
  });

  it.each(['demonstrated break', 'relevant code refutes claim', 'insufficient evidence'])('accepts only the declared re-check reason vocabulary: %s', reason => {
    const request = buildRecheckRequest({ pr: 5, repo: REPO, findings: [BREAK] });
    expect(request.shape.properties.checks.items.properties.reason.enum).toContain(reason);
    expect(applyRecheck([BREAK], { checks: [{ index: 0, confirmed: true, reason }] })[0].recheckReason).toBe(reason);
  });

  it('withholds raw juror errors and legacy re-check statuses from stored and public evidence', async () => {
    const secret = 'opaqueCredential_456';
    const first = fakeIo({
      runRecheck: async () => { throw new Error(secret); },
      postComment: () => { throw new Error('offline'); },
    });
    const p = payload('accept');
    const pass = await speculateRedTeam({ pr: 5, repo: REPO, read: p.findings.read, env: {} }, first.io);
    expect(pass.recheckStatus).toBe('error');
    pass.recheckStatus = `error: ${secret}`;
    const result = await completeRedTeam({ pr: 5, repo: REPO, loopPayload: p, pass }, first.io);
    expect(result.comment.body).toContain('re-check error');
    expect(result.comment.body).not.toContain(secret);
    expect(first.rows[0].recheckStatus).toBe('error');
    for (const value of evidenceStrings(first.rows)) expect(value).not.toContain(secret);
    expect(renderRedTeamComment({ pr: 5, rev: REV, findings: [BREAK], recheckStatus: secret, foldedVerdict: 'accept' })).not.toContain(secret);
    first.rows[0].recheckStatus = `error: ${secret}`;
    const retry = fakeIo({ readRecords: () => first.rows });
    const resumed = await runRedTeam({ pr: 5, repo: REPO, loopPayload: p, env: {} }, retry.io);
    expect(resumed.comment.body).toContain('re-check error');
    expect(resumed.comment.body).not.toContain(secret);
  });

  it.each([undefined, [], [''], ['../outside'], ['/outside']])('a negative without valid files read is unverifiable: %j', filesRead => {
    const [f] = applyRecheck([BREAK], { checks: [{ index: 0, confirmed: false, reason: 'needs caller context', filesRead }] });
    expect(f).toMatchObject({ confirmedByRecheck: false, recheckOutcome: 'unverifiable', filesRead: [] });
    const body = renderRedTeamComment({ pr: 5, rev: REV, findings: [f], recheckStatus: 'ok', foldedVerdict: 'accept' });
    expect(body).toContain('[unverifiable]');
    expect(body).not.toContain('[not confirmed]');
    expect(parseRedTeamComment(body).findings[0]).toMatchObject({ confirmed: false, recheckOutcome: 'unverifiable' });
  });

  it('distinguishes a grounded refutation from an unreadable claim', () => {
    const checks = [{ index: 0, confirmed: false, reason: 'caller guards n', filesRead: ['x.mjs', 'caller.mjs'] }];
    expect(applyRecheck([BREAK], { checks })[0].recheckOutcome).toBe('not confirmed');
    expect(applyRecheck([BREAK], { checks: [{ ...checks[0], unverifiable: true }] })[0].recheckOutcome).toBe('unverifiable');
  });

  it.each([false, true])('persists unverifiable on comment retry, including legacy rows (legacy=%s)', async legacy => {
    const first = fakeIo({ runRecheck: async () => ({ checks: [{ index: 0, confirmed: false, reason: 'no context', filesRead: [] }] }),
      postComment: () => { throw new Error('offline'); } });
    await runRedTeam({ pr: 5, repo: REPO, loopPayload: payload('accept'), env: {} }, first.io);
    if (legacy) {
      delete first.rows[0].findings[0].recheckOutcome;
      delete first.rows[0].findings[0].filesRead;
    }
    const again = fakeIo({ readRecords: () => first.rows });
    const result = await runRedTeam({ pr: 5, repo: REPO, loopPayload: payload('accept'), env: {} }, again.io);
    expect(result.comment.body).toContain('[unverifiable]');
    if (!legacy) expect(result.comment.body).toContain('Files read: none');
  });

  it.each([false, true])('the production re-check uses an independent pinned lane and cleans it (failure=%s)', async fail => {
    const root = mkdtempSync(join(tmpdir(), 'red-team-recheck-test-'));
    const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trim();
    let cwd;
    const full = { index: 0, confirmed: false, unverifiable: false, reason: 'relevant code refutes claim', findingClass: 'live-reproduced', classBasis: 'read' };
    try {
      git('init', '--quiet');
      git('config', 'user.name', 'Recheck Test');
      git('config', 'user.email', 'recheck@example.test');
      writeFileSync(join(root, 'caller.mjs'), 'export const guard = true;');
      git('add', '.');
      git('commit', '--quiet', '-m', 'reviewed head');
      const rev = git('rev-parse', 'HEAD');
      writeFileSync(join(root, 'caller.mjs'), 'export const guard = false;');
      git('commit', '--quiet', '-am', 'later unrelated head');
      const io = createRedTeamIo({ env: {}, spawnRecheck: async opts => {
        cwd = opts.cwd;
        assertLaneCwd(cwd, opts.allowedTools);
        expect(opts.allowedTools).toEqual(['Read', 'Glob', 'Grep']);
        const argv = buildJudgeArgv({ ...opts, sessionId: deriveSessionId(opts.runId) });
        expect(argv).toContain('--allowedTools');
        expect(argv).not.toContain('Bash');
        expect(execFileSync('git', ['-C', cwd, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()).toBe(rev);
        expect(readFileSync(join(cwd, 'caller.mjs'), 'utf8')).toBe('export const guard = true;');
        expect(existsSync(join(cwd, '.git', 'objects', 'info', 'alternates'))).toBe(false);
        symlinkSync(join(root, 'caller.mjs'), join(cwd, 'outside.mjs'));
        symlinkSync('caller.mjs', join(cwd, 'inside.mjs'));
        if (fail) throw new Error('recheck failed');
        return { value: { checks: [{ ...full, filesRead: ['caller.mjs', 'missing.mjs', 'outside.mjs', 'inside.mjs', '.git', '.git/config'] }] } };
      } });
      const request = { pr: 5, lanePath: root, rev, ...buildRecheckRequest({ pr: 5, repo: REPO, findings: [BREAK] }) };
      if (fail) await expect(io.runRecheck(request)).rejects.toThrow('recheck failed');
      else expect(await io.runRecheck(request)).toEqual({ checks: [{ ...full, filesRead: ['caller.mjs', 'inside.mjs'] }] });
      expect(existsSync(cwd)).toBe(false);
      expect(readFileSync(join(root, 'caller.mjs'), 'utf8')).toBe('export const guard = false;');
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
});

describe('red-team scheduling status', () => {
  it('records scheduling only after reserving a real pass, before the probe', async () => {
    const redTeamStatus = vi.fn();
    const { io } = fakeIo({ redTeamStatus, runSeat: async ({ provider }) => {
      expect(redTeamStatus).toHaveBeenCalledWith(expect.objectContaining({ status: 'running' }));
      return { report: report(provider, answer([])) };
    } });
    const p = payload('accept');
    await runRedTeam({ pr: 5, repo: REPO, loopPayload: p, env: {} }, io);
    expect(redTeamStatus).toHaveBeenCalledWith(expect.objectContaining({ status: 'finished', result: 'ran' }));
  });
  it('a card-only skip never schedules or publishes a pending status', async () => {
    const redTeamStatus = vi.fn();
    const { io } = fakeIo({ redTeamStatus });
    const p = payload('accept');
    p.findings.read.netChangedFiles = ['backlog/123-card.md'];
    const out = await runRedTeam({ pr: 5, repo: REPO, loopPayload: p, env: {} }, io);
    expect(out).toMatchObject({ status: 'skipped', reason: 'red team skipped: card-only' });
    expect(redTeamStatus).not.toHaveBeenCalled();
  });
});


it('reloads red-team routing each pass, preserves explicit zero, and restores Gemini default-off on clear', async () => {
  const { createRoutingPolicyReader } = await import('../../lib/dispatch-routing-policy-io.mjs');
  const { DEFAULT_ROUTING_POLICY, resolveOperationRoute: pureRoute } = await import('../../lib/dispatch-routing-policy.mjs');
  let overrides = { 'review-seat:red-team': { provider: 'agy-gemini', model: 'pro', disabledProviders: ['codex', 'agy-claude'] } };
  const reader = createRoutingPolicyReader({ read: () => JSON.stringify(DEFAULT_ROUTING_POLICY),
    preferences: () => ({ prefs: { routingOverrides: overrides }, errors: [] }), emit: () => true });
  resolveOperationRoute.mockImplementation(pureRoute);
  try {
    const env = { WE_REVIEW_SHADOW_AGY_PROMOTED: 'true' };
    const first = fakeIo({ readRoutingPolicy: reader });
    const pass = await speculateRedTeam({ pr: 5, repo: REPO, read: payload('accept').findings.read, env }, first.io);
    expect(pass.status).toBe('speculated');
    expect(first.calls.find(c => c[0] === 'seat')[1]).toMatchObject({ provider: 'agy-gemini', model: 'gemini-4-argon-high' });
    const capped = fakeIo({ readRoutingPolicy: reader });
    expect((await speculateRedTeam({ pr: 8, repo: REPO, read: payload('accept').findings.read,
      env: { WE_REVIEW_SEAT_CAP_AGY_GEMINI: '0' } }, capped.io)).status).toBe('skipped');
    expect(capped.calls.filter(c => c[0] === 'seat')).toHaveLength(0);
    overrides = {};
    const cleared = fakeIo({ readRoutingPolicy: reader, cliAvailable: p => p === 'agy-gemini' });
    const result = await speculateRedTeam({ pr: 6, repo: REPO, read: payload('accept').findings.read, env }, cleared.io);
    expect(result.status).toBe('skipped');
    expect(cleared.calls.filter(c => c[0] === 'seat')).toHaveLength(0);
    overrides = { 'review-seat:red-team': { enabledProviders: ['agy-gemini'], disabledProviders: ['codex', 'agy-claude'] } };
    const enabled = fakeIo({ readRoutingPolicy: reader });
    expect((await speculateRedTeam({ pr: 7, repo: REPO, read: payload('accept').findings.read, env }, enabled.io)).status).toBe('speculated');
    expect(enabled.calls.find(c => c[0] === 'seat')[1].provider).toBe('agy-gemini');
  } finally { resolveOperationRoute.mockReturnValue(null); }
});


describe('security classification policy transitions', () => {
  it.each([
    ['correctness-in-normal-use', 'security-reachable-today', {}],
    ['security-reachable-today', 'correctness-in-normal-use', { 'security-reachable-today': 'defer-card', allowSecurityDefer: true }],
  ])('retains security from either reviewer through persistence and replay after policy changes: %s → %s', async (original, rechecked, initialPolicy) => {
    const dir = mkdtempSync(join(tmpdir(), 'red-team-security-policy-'));
    const path = join(dir, 'operator.json');
    const previous = process.env.WE_PLATFORM_PREFERENCES_FILE;
    process.env.WE_PLATFORM_PREFERENCES_FILE = path;
    const save = findingClasses => writeFileSync(path, JSON.stringify({ findingClasses }));
    try {
      save(initialPolicy);
      const { io, rows } = fakeIo({
        runSeat: seatSays([{ ...BREAK, findingClass: original, classBasis: 'original evidence' }]),
        runRecheck: async () => ({ checks: [{ index: 0, confirmed: true, reason: 'demonstrated break',
          findingClass: rechecked, classBasis: 'independent evidence', filesRead: ['x.mjs'], unverifiable: false }] }),
      });
      const input = { pr: 5, repo: REPO, loopPayload: payload('accept'), env: { WE_PLATFORM_PREFERENCES_FILE: path } };
      expect((await runRedTeam(input, io)).status).toBe('ran');
      const stored = JSON.parse(JSON.stringify(rows.find(row => row.seat === 'red-team')));
      expect(stored.findings[0].findingClass).toBe('correctness-in-normal-use');
      const policy = { 'correctness-in-normal-use': 'defer-card', 'security-reachable-today': 'defer-card' };
      save(policy);
      io.readRecords = () => [stored];
      io.runSeat = io.runRecheck = () => { throw Error('replay must not call a model'); };
      const replay = await runRedTeam(input, io);
      expect(replay.status).toBe('resumed');
      expect(classAction(normalizeFinding(stored.findings[0]), policy)).toBe('fix-now');
      const parsed = parseRedTeamComment(replay.comment.body);
      expect(classAction(parsed.findings[0], policy)).toBe('fix-now');
      expect(foldRedTeamVerdict({ ran: true, findings: parsed.findings, findingClasses: policy })).toBe('changes');
      expect(classAction(parsed.findings[0], { 'correctness-in-normal-use': 'defer-card', allowSecurityDefer: true })).toBe('fix-now');
      expect(planRedTeamActions(parsed, { broken: 'send-back', findingClasses: policy }).sendBack).toHaveLength(1);
      const withoutSecurity = structuredClone(parsed);
      delete withoutSecurity.findings[0].securityReachableToday;
      expect(redTeamResultId(parsed)).not.toBe(redTeamResultId(withoutSecurity));
      expect(classAction(parsed.findings[0], { ...policy, allowSecurityDefer: true })).toBe('defer-card');
    } finally {
      if (previous === undefined) delete process.env.WE_PLATFORM_PREFERENCES_FILE;
      else process.env.WE_PLATFORM_PREFERENCES_FILE = previous;
      rmSync(dir, { recursive: true, force: true });
    }
  });
});


describe('R1077 builder company routing', () => {
  beforeEach(() => resolveOperationRoute.mockImplementation(resolvePolicyRoute));
  const input = body => ({ pr: 5, repo: REPO, lanePath: '/lane', read: payload('accept', body).findings.read, env: {} });
  const marker = provider => buildDelegationMarker({ provider, model: provider === 'codex' ? 'gpt-6.1-sol' : 'claude-sonnet-5-5', taskType: 'bugfix' });
  const policyIo = over => fakeIo({ readRoutingPolicy: () => structuredClone(DEFAULT_ROUTING_POLICY), readSeatSettings: () => ({ tool: {}, platform: {} }), ...over });

  it.each([['codex', 'codex', 'gpt-6.1-sol'], ['claude', 'codex', 'gpt-6.1-sol'], ['agy-claude', 'codex', 'gpt-6.1-sol']])('routes %s builders to %s/%s', async (builder, provider, model) => {
    const { io, calls } = policyIo();
    expect((await speculateRedTeam(input(marker(builder)), io)).status).toBe('speculated');
    expect(calls.find(c => c[0] === 'seat')[1]).toMatchObject({ provider, model });
  });

  it('routes a Codex builder to promoted Gemini when enabled through its live setting', async () => {
    const { io, calls } = policyIo({ readSeatSettings: () => ({ tool: { seatDailyCaps: { 'agy-gemini': 20 } }, platform: {} }) });
    const args = input(marker('codex'));
    args.env.WE_REVIEW_SHADOW_AGY_PROMOTED = 'true';
    expect((await speculateRedTeam(args, io)).status).toBe('speculated');
    expect(calls.find(c => c[0] === 'seat')[1].provider).toBe('agy-gemini');
  });

  it.each([undefined, 'false'])('falls back before reserving unpromoted Carbon despite a Gemini cap opt-in (promotion=%s)', async promoted => {
    const { io, calls } = policyIo({ readSeatSettings: () => ({ tool: { seatDailyCaps: { 'agy-gemini': 20 } }, platform: {} }) });
    const args = input(marker('codex'));
    args.env.WE_REVIEW_SHADOW_AGY_PROMOTED = promoted;
    expect(carbonNonShadowAllowed(RED_TEAM_MODELS['agy-gemini'].model, { env: args.env, log: io.log })).toBe(false);
    const runSeat = io.runSeat;
    io.runSeat = options => {
      expect(carbonNonShadowAllowed(options.model, { env: args.env, log: io.log })).toBe(true);
      return runSeat(options);
    };
    const result = await speculateRedTeam(args, io);
    expect(result.status).toBe('speculated');
    expect(calls.filter(c => c[0] === 'reserve').map(c => c[1])).toEqual(['codex']);
    expect(calls.find(c => c[0] === 'seat')[1]).toMatchObject({ provider: 'codex', model: RED_TEAM_MODELS.codex.model });
    expect(calls.some(c => c[0] === 'log' && /Carbon not promoted.*fallback/.test(c[1]))).toBe(true);
  });

  // Round-6 red team: a Carbon refusal must skip that ROUTE, not the whole provider, so an explicitly
  // configured same-provider fallback (Flash needs no promotion) still runs.
  it.each([['no builder marker', 'no marker'], ['a Codex builder', marker('codex')]])('falls back from unpromoted Carbon to the configured same-provider Flash route (%s)', async (_label, body) => {
    const policy = structuredClone(DEFAULT_ROUTING_POLICY);
    policy.operations['review-seat:red-team'] = { provider: 'agy-gemini', model: 'carbon', effort: { 'agy-gemini': 'high' },
      fallback: [{ provider: 'agy-gemini', model: 'flash', effort: 'high' }] };
    const { io, calls } = policyIo({ readRoutingPolicy: () => structuredClone(policy) });
    const args = input(body);
    args.env = { WE_REVIEW_SEAT_CAP_AGY_GEMINI: '20', WE_REVIEW_SHADOW_AGY_PROMOTED: 'false' };
    const result = await speculateRedTeam(args, io);
    expect(result.reason).toBeUndefined();
    expect(result.status).toBe('speculated');
    expect(calls.filter(c => c[0] === 'reserve').map(c => c[1])).toEqual(['agy-gemini']);
    expect(calls.find(c => c[0] === 'seat')[1]).toMatchObject({ provider: 'agy-gemini', model: 'gemini-3.8-flash' });
    expect(calls.some(c => c[0] === 'log' && /Carbon not promoted.*fallback route agy-gemini\/gemini-3\.8-flash/.test(c[1]))).toBe(true);
  });

  it('keeps the builder preference when walking past refused Carbon (Codex builder prefers agy-gemini/flash over codex)', async () => {
    const policy = structuredClone(DEFAULT_ROUTING_POLICY);
    policy.operations['review-seat:red-team'] = { provider: 'agy-gemini', model: 'carbon', effort: { 'agy-gemini': 'high', codex: 'high' },
      fallback: [{ provider: 'codex', model: 'sol', effort: 'high' }, { provider: 'agy-gemini', model: 'flash', effort: 'high' }] };
    const { io, calls } = policyIo({ readRoutingPolicy: () => structuredClone(policy) });
    const args = input(marker('codex'));
    args.env = { WE_REVIEW_SEAT_CAP_AGY_GEMINI: '20', WE_REVIEW_SHADOW_AGY_PROMOTED: 'false' };
    expect((await speculateRedTeam(args, io)).status).toBe('speculated');
    expect(calls.filter(c => c[0] === 'reserve').map(c => c[1])).toEqual(['agy-gemini']);
    expect(calls.find(c => c[0] === 'seat')[1]).toMatchObject({ provider: 'agy-gemini', model: 'gemini-3.8-flash' });
  });

  it('still skips when every configured route left is unpromoted Carbon', async () => {
    const policy = structuredClone(DEFAULT_ROUTING_POLICY);
    policy.operations['review-seat:red-team'] = { provider: 'agy-gemini', model: 'carbon', effort: { 'agy-gemini': 'high' }, fallback: [] };
    const { io, calls } = policyIo({ readRoutingPolicy: () => structuredClone(policy) });
    const args = input('no marker');
    args.env = { WE_REVIEW_SEAT_CAP_AGY_GEMINI: '20', WE_REVIEW_SHADOW_AGY_PROMOTED: 'false' };
    const result = await speculateRedTeam(args, io);
    expect(result.status).toBe('skipped');
    expect(calls.some(c => c[0] === 'reserve')).toBe(false);
    expect(result.reason).toMatch(/Carbon not promoted/);
  });

  it('uses the pinned head co-author stamp when the PR has no builder marker', async () => {
    const { io, calls } = policyIo({ readHeadMessage: vi.fn(() => 'Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>') });
    await speculateRedTeam(input('no marker'), io);
    expect(io.readHeadMessage).toHaveBeenCalledWith('/lane', REV);
    expect(calls.find(c => c[0] === 'seat')[1]).toMatchObject({ provider: 'codex', model: 'gpt-6.1-sol' });
  });

  it.each(['codex', 'claude'])('falls back and logs when the cross-company provider for %s is capped', async builder => {
    const preferred = builder === 'codex' ? 'agy-gemini' : 'codex';
    const { io, calls } = policyIo({ readRecords: () => [{ dispatchKind: REVIEW_SEAT_DISPATCH_KIND,
      provider: preferred, callId: 'spent', scoredAt: new Date(NOW).toISOString(), status: 'ok' }] });
    const args = input(marker(builder));
    args.env = { WE_REVIEW_SHADOW_AGY_PROMOTED: 'true', WE_REVIEW_SEAT_CAP_AGY_GEMINI: '20', [PROVIDER_CAP_ENV[preferred]]: '1' };
    expect((await speculateRedTeam(args, io)).status).toBe('speculated');
    expect(calls.find(c => c[0] === 'seat')[1].provider).toBe(preferred === 'codex' ? 'agy-gemini' : 'codex');
    expect(calls.some(c => c[0] === 'log' && /daily-cap.*fallback to/.test(c[1]))).toBe(true);
    if (builder === 'codex') expect(calls.some(c => c[0] === 'log' && /same-vendor codex fallback accepted/.test(c[1]))).toBe(true);
  });

  it('retries the other provider when the preferred reservation races with another caller', async () => {
    const { io, calls } = policyIo({ readSeatSettings: () => ({ tool: { seatDailyCaps: { 'agy-gemini': 20 } }, platform: {} }) });
    const reserve = io.reserveCalls;
    io.reserveCalls = o => o.provider === 'agy-gemini' ? { used: o.dailyCap, callIds: [] } : reserve(o);
    const args = input(marker('codex'));
    args.env.WE_REVIEW_SHADOW_AGY_PROMOTED = 'true';
    expect((await speculateRedTeam(args, io)).status).toBe('speculated');
    expect(calls.find(c => c[0] === 'seat')[1].provider).toBe('codex');
    expect(calls.some(c => c[0] === 'log' && /fallback to codex/.test(c[1]))).toBe(true);
  });

  it.each(['default', 'routing', 'environment', 'settings'])('falls back to Codex and logs same-vendor acceptance when Gemini is disabled by %s', async source => {
    const { io, calls } = policyIo(source === 'settings' ? {
      readSeatSettings: () => ({ tool: { seatDailyCaps: { 'agy-gemini': 0 } }, platform: {} }),
    } : {});
    if (source === 'routing') {
      io.readRoutingPolicy = () => {
        const policy = structuredClone(DEFAULT_ROUTING_POLICY);
        policy.operations['review-seat:red-team'].disabledProviders = ['agy-gemini'];
        return policy;
      };
    }
    const args = input(marker('codex'));
    if (source === 'environment') args.env.WE_REVIEW_SEAT_CAP_AGY_GEMINI = '0';
    expect((await speculateRedTeam(args, io)).status).toBe('speculated');
    expect(calls.find(c => c[0] === 'seat')[1]).toMatchObject({ provider: 'codex', model: 'gpt-6.1-sol' });
    expect(calls.some(c => c[0] === 'log' && /same-vendor codex fallback accepted/.test(c[1]))).toBe(true);
  });

  it.each(['codex', 'claude', 'unknown'])('uses and logs emergency agy-claude only when both ordinary providers are capped for %s', async builder => {
    const { io, calls } = policyIo({ readHeadMessage: () => '' });
    const args = input(builder === 'unknown' ? 'no marker' : marker(builder));
    args.env = { WE_REVIEW_SEAT_CAP_CODEX: '0', WE_REVIEW_SEAT_CAP_AGY_GEMINI: '0' };
    expect((await speculateRedTeam(args, io)).status).toBe('speculated');
    expect(calls.find(c => c[0] === 'seat')[1].provider).toBe('agy-claude');
    expect(calls.some(c => c[0] === 'log' && /emergency fallback to agy-claude/.test(c[1]))).toBe(true);
  });

  it('keeps the emergency seat when capped ordinary providers also lack their CLIs', async () => {
    const { io, calls } = policyIo({ cliAvailable: p => p === 'agy-claude' });
    const args = input(marker('codex'));
    args.env = { WE_REVIEW_SEAT_CAP_CODEX: '0', WE_REVIEW_SEAT_CAP_AGY_GEMINI: '0' };
    expect((await speculateRedTeam(args, io)).status).toBe('speculated');
    expect(calls.find(c => c[0] === 'seat')[1].provider).toBe('agy-claude');
  });

  it('uses emergency budget after both ordinary reservations race to their caps', async () => {
    const { io, calls } = policyIo();
    const reserve = io.reserveCalls;
    io.reserveCalls = o => o.provider !== 'agy-claude' ? { used: o.dailyCap, callIds: [] } : reserve(o);
    expect((await speculateRedTeam(input(marker('codex')), io)).status).toBe('speculated');
    expect(calls.find(c => c[0] === 'seat')[1].provider).toBe('agy-claude');
  });

  it('holds when even the emergency budget is exhausted', async () => {
    const { io, calls } = policyIo();
    const args = input(marker('codex'));
    args.env = { WE_REVIEW_SEAT_CAP_CODEX: '0', WE_REVIEW_SEAT_CAP_AGY_GEMINI: '0', WE_REVIEW_SEAT_CAP_AGY_CLAUDE: '0' };
    expect(await speculateRedTeam(args, io)).toMatchObject({ status: 'skipped', deferredByCap: true });
    expect(calls.some(c => c[0] === 'seat')).toBe(false);
  });

  it('does not use emergency agy-claude for a missing ordinary CLI with budget left', async () => {
    const { io, calls } = policyIo({ cliAvailable: p => p === 'agy-claude' });
    expect((await speculateRedTeam(input(marker('codex')), io)).status).toBe('skipped');
    expect(calls.some(c => c[0] === 'seat')).toBe(false);
  });

  it.each([true, false])('falls back and logs for a capped unknown-builder policy route with routeByBuilder=%s', async enabled => {
    const { io, calls } = policyIo({ readHeadMessage: () => '',
      readSeatSettings: () => ({ tool: { redTeam: { routeByBuilder: enabled } }, platform: {} }),
    });
    io.readRoutingPolicy = () => {
      const policy = structuredClone(DEFAULT_ROUTING_POLICY);
      policy.operations['review-seat:red-team'] = { provider: 'codex', model: 'astra', effort: 'high',
        fallback: [{ provider: 'agy-gemini', model: 'flash', effort: 'medium' }] };
      return policy;
    };
    const args = input('no marker');
    args.env.WE_REVIEW_SEAT_CAP_CODEX = '0';
    args.env.WE_REVIEW_SEAT_CAP_AGY_GEMINI = '20';
    expect((await speculateRedTeam(args, io)).status).toBe('speculated');
    expect(calls.find(c => c[0] === 'seat')[1].provider).toBe('agy-gemini');
    expect(calls.some(c => c[0] === 'log' && /fallback to agy-gemini/.test(c[1]))).toBe(true);
  });

  it('refuses invalid routing evidence even with an ordinary provider at cap', async () => {
    const { io, calls } = policyIo({ readHeadMessage: () => '' });
    resolveOperationRoute.mockImplementationOnce(() => { throw new Error('invalid routing evidence'); });
    const args = input('no marker');
    args.env.WE_REVIEW_SEAT_CAP_CODEX = '0';
    args.env.WE_REVIEW_SEAT_CAP_AGY_GEMINI = '20';
    expect(await speculateRedTeam(args, io)).toMatchObject({ status: 'skipped', reason: expect.stringContaining('invalid routing evidence') });
    expect(calls.some(c => c[0] === 'reserve' || c[0] === 'seat')).toBe(false);
  });

  it.each([['unknown', true], ['codex', false], ['claude', false]])('keeps existing routing for builder=%s, routeByBuilder=%s', async (builder, enabled) => {
    const { io, calls } = policyIo({ readHeadMessage: () => '', readSeatSettings: () => ({ platform: {}, tool: { redTeam: { routeByBuilder: enabled } } }) });
    resolveOperationRoute.mockReturnValueOnce({ provider: 'codex', model: 'gpt-6-astra', effort: 'high' });
    await speculateRedTeam(input(builder === 'unknown' ? 'no marker' : marker(builder)), io);
    expect(calls.find(c => c[0] === 'seat')[1]).toMatchObject({ provider: 'codex', model: 'gpt-6-astra' });
  });
});

describe('a red-team result is posted only on evidence read under the head lock', () => {
  const clean = { runSeat: seatSays([]), redTeamStatus: () => {} };
  const otherBreak = { dispatchKind: REVIEW_SEAT_DISPATCH_KIND, seat: 'red-team', pr: 5, repo: REPO, rev: REV, status: 'ok',
    callId: 'other-pass', confirmedMissCount: 1, findings: [{ ...BREAK, confirmedByRecheck: true }] };
  const run = io => runRedTeam({ pr: 5, repo: REPO, loopPayload: payload('accept'), env: {} }, io);
  const posts = calls => calls.filter(call => call[0] === 'post');

  it('a clean fresh pass is not posted when another pass recorded a break meanwhile', async () => {
    const landed = [];
    let locked = false;
    const { io, rows, calls } = fakeIo({ ...clean, runSeat: async o => { landed.push(otherBreak); return seatSays([])(o); },
      withRedTeamPublicationLock: (_key, fn) => { locked = true; try { return fn(); } finally { locked = false; } } });
    const readUnder = [];
    io.readRecords = () => { readUnder.push(locked); return [...landed, ...rows]; };
    const result = await run(io);
    expect(result.comment).toMatchObject({ status: 'error', reason: expect.stringContaining('records another break') });
    expect(posts(calls)).toEqual([]);
    expect(readUnder.at(-1)).toBe(true);
  });

  it('a clean result is not posted while the store cannot be read whole', async () => {
    const { io, calls } = fakeIo(clean);
    io.readRecords = options => { if (options?.strict) throw Error('EIO'); return []; };
    const result = await run(io);
    expect(result.comment.status).toBe('error');
    expect(posts(calls)).toEqual([]);
  });

  it('nothing is posted once the publication has held the lock too long', async () => {
    let time = NOW;
    const { io, calls } = fakeIo({ ...clean, now: () => time,
      listComments: () => { time += RED_TEAM_PUBLICATION_HOLD_MS + 1; return []; } });
    const result = await run(io);
    expect(result.comment).toMatchObject({ status: 'error', reason: expect.stringContaining('too long') });
    expect(posts(calls)).toEqual([]);
  });

  it.each([['freed on a later try', 2, true], ['held past every try', Infinity, false]])(
    'an evidence write waits again for a lock %s', async (_name, refusals, inside) => {
      let tries = 0, locked = false;
      const seen = [];
      const { io } = fakeIo({ withRedTeamEvidenceLock: (_key, fn) => {
        tries += 1;
        if (tries <= refusals) return { ok: false, reason: 'red-team check lock failed: withFileLock: timed out waiting for x' };
        locked = true;
        try { return fn(); } finally { locked = false; }
      } });
      const append = io.append;
      io.append = row => { seen.push(locked); append(row); };
      expect((await run(io)).status).toBe('ran');
      expect(tries).toBe(inside ? 3 : RED_TEAM_EVIDENCE_LOCK_TRIES);
      expect(seen.length).toBeGreaterThan(0);
      expect(seen.every(value => value === inside)).toBe(true);
    });

  it('a recovery for another request does not spend the retry', async () => {
    const status = { pr: 5, repo: REPO, head: REV, status: 'finished', result: 'failed', loopPayload: payload('accept') };
    const attempt = async over => {
      let stored = status;
      const redTeamStatus = vi.fn(input => { stored = { ...status, ...input }; });
      const failedSeat = { dispatchKind: REVIEW_SEAT_DISPATCH_KIND, seat: 'red-team', pr: 5, repo: REPO, rev: REV, status: 'error' };
      const { io } = fakeIo({ readRedTeamStatus: () => stored, readRecoveryComments: () => [], redTeamStatus, runSeat: seatSays([]),
        readRecords: () => [failedSeat] });
      const loopPayload = payload('accept');
      Object.assign(loopPayload.findings.read, { pr: 5, repo: REPO }, over);
      return { out: await runRedTeam({ pr: 5, repo: REPO, loopPayload, redTeamMode: 'fresh', env: {} }, io), redTeamStatus };
    };
    const own = await attempt({});
    expect(own.redTeamStatus).toHaveBeenCalledWith(expect.objectContaining({ status: 'queued', retryCount: 1 }));
    const other = await attempt({ pr: 6 });
    expect(other.out).toMatchObject({ status: 'skipped', reason: expect.stringContaining('another request') });
    expect(other.redTeamStatus).not.toHaveBeenCalled();
  });

  it.each([['no number', { repo: REPO }], ['no repository', { pr: 5 }]])(
    'the command line starts no red team from a read with %s', async (_name, named) => {
      const dir = mkdtempSync(join(tmpdir(), 'red-team-identity-'));
      // No provider has budget, so no call could start even without the refusal.
      for (const name of Object.values(PROVIDER_CAP_ENV)) vi.stubEnv(name, '0');
      const out = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
      try {
        const loopPayload = payload('accept');
        Object.assign(loopPayload.findings.read, named);
        const file = name => join(dir, name);
        writeFileSync(file('loop.json'), JSON.stringify(loopPayload));
        writeFileSync(file('read.json'), JSON.stringify({ read: loopPayload.findings.read }));
        const flags = ['--pr=5', `--repo=${REPO}`, '--lane=/lane'];
        const { io, calls } = fakeIo();
        await runExtraSeatsCli(['red-team', ...flags, `--loop-json=${file('loop.json')}`], { redTeamIo: io, readOwner: () => 'ours' });
        expect(JSON.parse(out.mock.calls.at(-1)[0])).toMatchObject({ status: 'skipped', reason: expect.stringContaining('another request') });
        expect(calls.filter(call => ['reserve', 'seat'].includes(call[0]))).toEqual([]);
        await runExtraSeatsCli(['red-team-speculate', ...flags, `--read-sink=${file('read.json')}`, `--out=${file('out.json')}`], { readOwner: () => 'ours' });
        expect(JSON.parse(readFileSync(file('out.json'), 'utf8'))).toMatchObject({ status: 'skipped', reason: expect.stringContaining('another request') });
      } finally {
        out.mockRestore();
        vi.unstubAllEnvs();
        rmSync(dir, { recursive: true, force: true });
      }
    });
});
