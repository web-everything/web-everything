/**
 * @file review-waits-for-refused-seat.test.mjs — a PR review waits while a required reviewer's provider is at its
 * limit. Codex's own refusal makes a timed hold; no seat starts while it stands; an advisory Carbon seat that is
 * not promoted is a recorded skip.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  codexHoldUntil, codexUsageLimitHold, codexUsageLimitRow, isCodexUsageLimit, providerQuotaHold,
} from '../../lib/provider-quota-hold.mjs';
import { codexJudgeSpawn } from '../../lib/codex-judge-spawn.mjs';
import { CONVEYOR_STATE_ROOT_ENV } from '../../lib/daemon-last-good.mjs';
import { claimCodexAttempt, recordCodexRunScorecard, recordCodexUsageLimit } from '../../conveyor/run-quality-record.mjs';
import { readStore } from '../../conveyor/run-scorecard-store.mjs';
import { decideSameHeadHold, reviewRunEvidence } from '../../conveyor/review-referral-hold.mjs';
import { SEAT_ROUTING_CORRECTNESS_ENV } from '../../lib/review-seat-routing.mjs';
import { createDefaultJudge, judgeOutcome, resolveJudgeProvider, unwrapJudgeOutcome } from '../cli-adapter.mjs';
import { createMemoryRunStore } from '../run-store.mjs';
import { createRegistry } from '../registry.mjs';
import { REVIEW_EFFECTS, reviewPrOperation } from '../review-pr.mjs';
import { createSeatGate, runReviewLoopCliOnce, runReviewLoopOnce } from '../review-loop-cli.mjs';
import { classifyReviewLoopOutcome, runReviewJob } from '../review-job.mjs';
import { quotaHold } from '../review-extra-seats.mjs';
import { writeReviewJobDone, writeReviewJobStarted } from '../review-job-envelope.mjs';
import { tryReadCompletion } from '../completion-store.mjs';

const REFUSAL = 'You’ve hit your usage limit. Visit https://chatgpt.com/settings/usage to purchase more credits or try again at Dec 26th, 2026 4:59 PM.';
const HOUR = 3_600_000;
const NOW = new Date(2026, 11, 23, 17, 44).getTime();
const RESET = new Date(2026, 11, 26, 16, 59).getTime();
const HEAD = 'd'.repeat(40);
const REPO = 'web-everything/web-everything';

beforeEach(() => {
  process.env[CONVEYOR_STATE_ROOT_ENV] = mkdtempSync(join(tmpdir(), 'wait-state-'));
  // Claude built the PR, so the REQUIRED correctness seat goes to Codex.
  process.env[SEAT_ROUTING_CORRECTNESS_ENV] = 'B';
});
const rows = () => readStore().records;
const refuse = (now = NOW) => recordCodexUsageLimit({ message: REFUSAL, model: 'gpt-test', now });

describe('Codex\'s own usage-limit answer', () => {
  it('is recognised with either apostrophe, and nothing looser is', () => {
    expect(isCodexUsageLimit(REFUSAL)).toBe(true);
    expect(isCodexUsageLimit(REFUSAL.replace('’', '\''))).toBe(true);
    expect(isCodexUsageLimit('rate limit exceeded, retry later')).toBe(false);
    expect(isCodexUsageLimit(`the diff says: ${REFUSAL}`)).toBe(false);
    expect(codexUsageLimitRow({ message: 'rate limit', now: NOW })).toBeNull();
  });

  it('holds until the time in the text; unreadable, past or absurd times hold 60 minutes', () => {
    expect(codexHoldUntil(REFUSAL, NOW)).toBe(RESET);
    for (const text of ['You’ve hit your usage limit.', REFUSAL.replace('Dec 26th', 'Foo 26th'),
      REFUSAL.replace('2026', '2025'), REFUSAL.replace('2026', '2099'), REFUSAL.replace('Dec 26th', 'Feb 31st')]) {
      expect(codexHoldUntil(text, NOW)).toBe(NOW + HOUR);
    }
  });

  it('reads a time without a date as today, and a past one as 60 minutes', () => {
    const at = (time) => codexHoldUntil(`You’ve hit your usage limit. Try again later or try again at ${time}.`, NOW);
    expect(at('9:59 PM')).toBe(new Date(2026, 11, 23, 21, 59).getTime());
    expect(at('9:59 AM')).toBe(NOW + HOUR);
  });

  it('reads the reset when the sentence starts with a capital', () => {
    expect(codexHoldUntil('You’ve hit your usage limit. Try again at Dec 26th, 2026 4:59 PM.', NOW)).toBe(RESET);
    expect(codexHoldUntil('You’ve hit your usage limit. Try again at 9:59 PM.', NOW)).toBe(new Date(2026, 11, 23, 21, 59).getTime());
  });

  it('does not take a one-model limit for an account hold', () => {
    expect(isCodexUsageLimit('You’ve hit your usage limit for gpt-test. Switch to another model now.')).toBe(false);
  });

  it.each([
    ['America/New_York', REFUSAL, '2026-12-23T22:44:00Z', '2026-12-26T21:59:00.000Z'],
    ['Europe/London', REFUSAL, '2026-12-23T22:44:00Z', '2026-12-26T16:59:00.000Z'],
    // Across the March clock change: the same wall-clock time, one hour earlier in UTC.
    ['America/New_York', REFUSAL.replace('Dec 26th, 2026', 'Mar 15th, 2027'), '2027-03-12T12:00:00Z', '2027-03-15T20:59:00.000Z'],
  ])('reads the reset as local time in %s', (TZ, text, now, expected) => {
    // A real file path: under happy-dom, `new URL(…, import.meta.url)` gives an http address the child cannot load.
    const module = pathToFileURL(resolve('scripts/lib/provider-quota-hold.mjs')).href;
    const script = `const m = await import(${JSON.stringify(module)}); process.stdout.write(new Date(m.codexHoldUntil(${JSON.stringify(text)}, Date.parse('${now}'))).toISOString());`;
    expect(execFileSync(process.execPath, ['--input-type=module', '-e', script], { env: { ...process.env, TZ }, encoding: 'utf8' })).toBe(expected);
  });

  it('is held until Dec 26, and ends at once when Codex answers successfully today', () => {
    refuse();
    expect(providerQuotaHold(rows(), 'codex', NOW + HOUR)).toContain(new Date(RESET).toISOString());
    expect(providerQuotaHold(rows(), 'codex', RESET + 1)).toBeNull();
    expect(providerQuotaHold(rows(), 'claude', NOW + HOUR)).toBeNull();
    // A failed Codex run writes a row too: it must not end the hold.
    const run = (stdout, at) => recordCodexRunScorecard({ stdout, item: null, handle: 'h', kind: 'review', role: 'advisory-review',
      provider: 'codex', model: 'gpt-test', effort: 'medium', dispatchKind: 'advisory-review' }, { append: (row) => row });
    const failed = run(JSON.stringify({ type: 'turn.failed', error: { message: REFUSAL } }));
    expect(failed?.answered).toBeUndefined();
    const answered = run([JSON.stringify({ type: 'thread.started', thread_id: 't' }), JSON.stringify({ type: 'turn.completed', usage: {} })].join('\n'));
    expect(answered.answered).toBe(true);
    const later = { ...answered, scoredAt: new Date(NOW + HOUR / 2).toISOString() };
    expect(codexUsageLimitHold([...rows(), later], NOW + HOUR)).toBeNull();
  });

  it('lets exactly one caller try per hour', () => {
    refuse();
    const at = NOW + HOUR + 1;
    const hold = codexUsageLimitHold(rows(), at);
    expect(hold.attemptDue).toBe(true);
    expect(claimCodexAttempt(hold, at)).not.toBeNull();
    expect(claimCodexAttempt(hold, at)).toBeNull();
    expect(codexUsageLimitHold(rows(), at).until).toBe(RESET);
    expect(codexUsageLimitHold(rows(), at + HOUR).attemptDue).toBe(true);
  });
});

/** A fake `codex` process: replays `stdout`, writes `last` as the final message. */
function fakeCodex(stdout, last = null) {
  return (_cli, argv) => {
    if (last != null) writeFileSync(argv[argv.indexOf('--output-last-message') + 1], last);
    return {
      stdout: { on: (e, cb) => { if (e === 'data') setTimeout(() => cb(stdout), 0); } },
      stderr: { on: () => {} },
      stdin: { on: () => {}, end: () => {} },
      on: (e, cb) => { if (e === 'close') setTimeout(() => cb(0), 1); },
      kill: () => {},
    };
  };
}
const SHAPE = { type: 'object', properties: { finding: { type: 'string' } }, required: ['finding'], additionalProperties: false };
const spawnCodex = (events, last, recordUsageLimit) => codexJudgeSpawn({
  mandate: 'm', input: REFUSAL, shape: SHAPE, recordUsageLimit, recordScorecard: () => null,
  spawnFn: fakeCodex(events.map((e) => JSON.stringify(e)).join('\n'), last),
});

describe('only the failed turn makes a hold', () => {
  it('records the refusal of a failed turn', async () => {
    const record = vi.fn();
    await expect(spawnCodex([{ type: 'thread.started', thread_id: 't' }, { type: 'turn.failed', error: { message: REFUSAL } }], null, record))
      .rejects.toMatchObject({ usageLimit: true });
    expect(record).toHaveBeenCalledWith(expect.objectContaining({ message: REFUSAL }));
  });

  it('ignores the same sentence inside an answer, the prompt, or a wrapped error', async () => {
    const record = vi.fn();
    await spawnCodex([{ type: 'item.completed', item: { type: 'agent_message', text: REFUSAL } }, { type: 'turn.completed', usage: {} }],
      JSON.stringify({ finding: REFUSAL }), record).catch(() => {});
    await spawnCodex([{ type: 'turn.failed', error: { message: `tool output: ${REFUSAL}` } }], null, record).catch(() => {});
    expect(record).not.toHaveBeenCalled();
  });
});

function build() {
  const declaration = reviewPrOperation({
    codexAdvisory: true, correctnessAdvisory: true,
    readPr: ({ pr, repo }) => ({
      state: 'OPEN', clearerId: undefined, createdAt: '',
      detail: { pr, repo, title: 'a PR', url: `https://example.invalid/${pr}`, labels: ['review:pending'], humanRequired: false,
        reviewClass: 'pending', disposition: { mode: 'converge', autoLand: false }, escalationReason: [], advisoryComment: null,
        humanComment: null, diffStat: [{ path: 'scripts/operations/review-pr.mjs', additions: 1, deletions: 0 }] },
      headRefName: 'lane/thing', body: 'the PR description',
      commitMessages: ['change\n\nCo-Authored-By: Claude Sonnet <noreply@anthropic.com>'],
      net: { paths: ['scripts/operations/review-pr.mjs'], base: 'abc123', rev: HEAD, scored: true },
      diff: { text: '--- a/x\n+++ b/x\n+one line\n', scored: true },
    }),
  });
  const registry = createRegistry();
  registry.register(declaration);
  return { declaration, registry };
}

/** One review through the daemon's own driver. `codex` is what the required Codex seat does. */
async function review({ now = NOW, codex = 'answer', store = createMemoryRunStore(), runId = 'review-pr-1', parallel = true, claude = 'answer', advisory = 'answer', driver = runReviewLoopOnce } = {}) {
  const { declaration, registry } = build();
  const starts = [];
  const make = () => async (request) => {
    if (request?.skipSpawn?.answer != null) return judgeOutcome(request.skipSpawn.answer);
    const provider = request.providerName ?? 'claude';
    const required = provider === 'codex' && request.gracefulOnUnavailable !== true;
    starts.push(required ? 'codex-required' : request.gracefulOnUnavailable ? 'advisory' : provider);
    if (required && codex === 'refuse') {
      recordCodexUsageLimit({ message: REFUSAL, model: 'gpt-test', now });
      throw Object.assign(new Error(`codex-judge-spawn: the juror failed: ${REFUSAL}`), { usageLimit: true });
    }
    if (required && codex === 'crash') throw new Error('seat crashed');
    if (request.gracefulOnUnavailable && advisory === 'crash') throw new Error('advisory seat crashed');
    if (!required && !request.gracefulOnUnavailable && claude === 'crash') throw new Error('claude seat crashed');
    if (!required && !request.gracefulOnUnavailable && claude === 'timeout') throw Object.assign(new Error('claude seat timed out'), { timedOut: true });
    return judgeOutcome({ summary: 'nothing blocking', findings: [] }, { costUsd: 0.1, sessionId: `s-${starts.length}` });
  };
  const log = vi.fn();
  const out = await driver({
    declaration, registry, argv: ['--pr=1234', `--repo=${REPO}`, '--json'], store,
    sinks: Object.fromEntries(Object.values(REVIEW_EFFECTS).map((t) => [t, async () => ({ ok: true })])),
    makeJudge: make, mintRunId: () => runId, appendLearning: () => ({ path: '/dev/null' }),
    fileItem: async () => ({ code: 0, lines: ['{}'] }),
    readAcceptancePr: () => ({ headRefOid: HEAD, body: 'the PR description', comments: [] }),
    parallelJudges: parallel, seatGate: createSeatGate({ now: () => now }), advisoryLog: log,
    diagnostics: { log: () => ({ ok: true }) },
  });
  return { out, starts, store, log, run: store.read(runId) };
}

describe.each([true, false])('the review waits for the required seat (parallel seats %s)', (parallel) => {
  it('normal review without a hold', async () => {
    const { out, starts } = await review({ parallel });
    expect(out.stopped).not.toBe('waiting-provider');
    expect(starts).toContain('codex-required');
    expect(starts).toContain('claude');
  });

  it('starts no seat at all while the hold stands, and says who, why and until when', async () => {
    refuse();
    const { out, starts, run, log } = await review({ now: NOW + 60_000, parallel });
    expect(starts).toEqual([]);
    expect(out).toMatchObject({ stopped: 'waiting-provider', code: 0 });
    expect(JSON.parse(out.lines[0])).toMatchObject({ provider: 'codex', retryAt: new Date(NOW + HOUR).toISOString() });
    expect(run.verdict ?? null).toBeNull();
    expect(run.effects).toEqual([]);
    expect(log.mock.calls.flat().join(' ')).toMatch(/waiting for provider: codex — codex usage limit .*next attempt at/);
    expect(reviewRunEvidence(run)).toBeNull();
  });

  it('tries only the Codex seat when the hour is up, and starts nothing else when it is refused', async () => {
    refuse();
    const { out, starts } = await review({ now: NOW + HOUR + 1, codex: 'refuse', parallel });
    expect(starts).toEqual(['codex-required']);
    expect(out.stopped).toBe('waiting-provider');
  });

  it('starts the others once the hourly try is answered', async () => {
    refuse();
    const { out, starts } = await review({ now: NOW + HOUR + 1, parallel });
    expect(starts[0]).toBe('codex-required');
    expect(starts.filter((s) => s === 'codex-required')).toHaveLength(1);
    expect(starts).toContain('claude');
    expect(out.stopped).not.toBe('waiting-provider');
  });

  it('reviews normally once the hold is over', async () => {
    refuse();
    const { starts } = await review({ now: RESET + 1, parallel });
    expect(starts).toContain('claude');
  });

  it('turns a refusal in the middle of a batch into the same wait', async () => {
    const { out } = await review({ codex: 'refuse', parallel });
    expect(out.stopped).toBe('waiting-provider');
  });

  // The hold can be lost (not written, or ended by another Codex answer): a run that paid for seats must still count.
  it('counts a wait that paid for seats, so the limit on repeated reviews stays', async () => {
    const { run } = await review({ codex: 'refuse', parallel });
    const paid = run.telemetry?.length || run.prefilledSeats?.length;
    expect(Boolean(reviewRunEvidence(run))).toBe(Boolean(paid));
    if (parallel) expect(paid).toBeTruthy();
  });

  it('still fails on a real crash', async () => {
    await expect(review({ codex: 'crash', parallel })).rejects.toThrow('seat crashed');
  });
});

/** The state folder is a plain file, so no hold can be written or read. */
const breakStore = () => {
  const file = join(mkdtempSync(join(tmpdir(), 'wait-broken-')), 'not-a-dir');
  writeFileSync(file, 'x');
  process.env[CONVEYOR_STATE_ROOT_ENV] = file;
};

describe('a wait never removes the limit on repeated reviews', () => {
  it('with no standing hold, one-at-a-time seats are held after 3 refused rounds in 24 hours', async () => {
    breakStore();
    const store = createMemoryRunStore();
    const pr = { number: 1234, headRefOid: HEAD, labels: [{ name: 'review:pending' }], comments: [] };
    const runs = [];
    let held = false;
    for (let at = NOW; at < NOW + 24 * HOUR && !held; at += HOUR / 6) {
      held = Boolean(decideSameHeadHold(pr, runs.map((r) => reviewRunEvidence(r)).filter(Boolean), { repo: REPO, now: at, env: {} }));
      if (held) break;
      const runId = `review-pr-${runs.length + 1}`;
      const clock = vi.spyOn(Date, 'now').mockReturnValue(at);
      try { await review({ now: at, codex: 'refuse', parallel: false, store, runId }).catch(() => {}); } finally { clock.mockRestore(); }
      runs.push(store.read(runId));
    }
    expect({ rounds: runs.length, held }).toEqual({ rounds: 3, held: true });
  }, 120_000);

  it.each(['crash', 'timeout'])('counts a wait beside which the Claude seat ran and failed (%s), with no telemetry', async (claude) => {
    const { out, run } = await review({ codex: 'refuse', claude, advisory: 'crash' });
    expect(out.stopped).toBe('waiting-provider');
    expect(run.telemetry ?? []).toEqual([]);
    expect(reviewRunEvidence(run)).not.toBeNull();
  });

  it('still does not count a wait with no seat, or a lone refused hourly try', async () => {
    refuse();
    const idle = await review({ now: NOW + 60_000 });
    const lone = await review({ now: NOW + HOUR + 1, codex: 'refuse', runId: 'review-pr-2' });
    expect(lone.starts).toEqual(['codex-required']);
    expect([reviewRunEvidence(idle.run), reviewRunEvidence(lone.run)]).toEqual([null, null]);
  });
});

describe('other callers', () => {
  it('two PRs at once make one Codex attempt and no other start', async () => {
    refuse();
    const both = await Promise.all(['review-pr-1', 'review-pr-2'].map((runId) => review({ now: NOW + HOUR + 1, codex: 'refuse', runId })));
    expect(both.flatMap((r) => r.starts)).toEqual(['codex-required']);
    expect(both.map((r) => r.out.stopped)).toEqual(['waiting-provider', 'waiting-provider']);
  });

  // No stand-in: the added seats and the red team must not move to another provider because of this hold.
  it('leaves the added seats and the red team as they were', () => {
    refuse();
    expect(quotaHold(rows(), 'codex', NOW + HOUR)).toBeNull();
  });
});

describe('the review job', () => {
  it('reads a waiting loop as waiting, not blocked', () => {
    expect(classifyReviewLoopOutcome({ runId: 'r', stopped: 'waiting-provider', provider: 'codex', retryAt: 't', reason: 'why' }))
      .toMatchObject({ outcome: 'waiting-provider', retryAt: 't', provider: 'codex' });
  });

  it('keeps the infra streak while waiting, and counts a crash as before', () => {
    const dir = mkdtempSync(join(tmpdir(), 'wait-completions-'));
    const round = (classified) => {
      writeReviewJobStarted({ session: 'review-9', pr: 9, dir });
      writeReviewJobDone({ session: 'review-9', pr: 9, classified, dir });
      return tryReadCompletion('review-9', dir);
    };
    expect(round({ outcome: 'blocked-on-infra' }).infraStreak).toBe(1);
    expect(round({ outcome: 'waiting-provider', retryAt: new Date(NOW).toISOString(), head: HEAD })).toMatchObject({ infraStreak: 1, head: HEAD });
    expect(round({ outcome: 'blocked-on-infra' }).infraStreak).toBe(2);
  });

  it('takes no lane and starts no loop while the hour is not up', () => {
    refuse();
    const hold = codexUsageLimitHold(rows(), NOW + 60_000);
    const calls = [];
    const io = {
      root: '/daemon', now: () => NOW, newActorId: () => 'actor',
      readPrevCompletion: () => ({ outcome: 'waiting-provider', head: HEAD }),
      codexLimitHold: () => hold,
      report: (flags) => calls.push(['report', flags.status, flags.outcome]),
      readRequestOwner: () => 'ours', claim: () => ({ ok: true }), updateRecord:() => {}, unclaim: () => {},
      prepareLane: () => { calls.push(['lane']); return { head: HEAD }; },
      acquireLane: () => { calls.push(['lane']); return { lanePath: '/lanes/l' }; },
      runLoop: () => { calls.push(['loop']); return { status: 0, stdout: '{}', stderr: '' }; },
      releaseLane: () => {}, log: () => {},
    };
    expect(runReviewJob({ pr: 10, repo: REPO, pid: 99 }, io).outcome).toBe('waiting-provider');
    expect(calls).toEqual([['report', 'started', undefined], ['report', 'done', 'waiting-provider']]);
  });

  const jobIo = (over) => {
    const calls = [];
    const io = {
      root: '/daemon', now: () => NOW, newActorId: () => 'actor',
      report: (flags) => calls.push(['report', flags]), readRequestOwner: () => 'ours', claim: () => ({ ok: true }), updateRecord:() => {}, unclaim: () => {},
      prepareLane: () => ({ head: HEAD }), acquireLane: () => ({ lanePath: '/lanes/l' }), releaseLane: () => {}, log: () => {}, readPrevCompletion: () => null,
      runLoop: () => { calls.push(['loop']); return { status: 0, stderr: '', stdout: JSON.stringify({ runId: 'r', stopped: 'waiting-provider', provider: 'codex', retryAt: 't', reason: 'why' }) }; },
      ...over,
    };
    return { io, calls };
  };
  const held = { attemptDue: false, nextAttemptAt: NOW + HOUR, reason: 'codex usage limit' };

  it('writes a waiting job as a retryable blocker, never as done', () => {
    const dir = mkdtempSync(join(tmpdir(), 'wait-completions-'));
    writeReviewJobStarted({ session: 'review-9', pr: 9, dir });
    const record = writeReviewJobDone({ session: 'review-9', pr: 9, dir,
      classified: { outcome: 'waiting-provider', verdict: null, retryAt: new Date(NOW).toISOString(), head: HEAD } });
    expect(record.result.outcome).toBe('blocked');
    expect(record.result.blocker).toBeTruthy();
    expect(record.action).toMatchObject({ type: 'retry-after-cooloff' });
    expect(record).toMatchObject({ outcome: 'waiting-provider', verdict: null });
  });

  it('ends a refusal with no standing hold as blocked-on-infra, and counts it', async () => {
    breakStore();
    const { out } = await review({ codex: 'refuse', driver: runReviewLoopCliOnce });
    const { io } = jobIo({ runLoop: () => ({ status: out.code, stderr: '', stdout: out.lines.join('\n') }) });
    const { outcome } = runReviewJob({ pr: 13, repo: REPO, pid: 99 }, io);
    expect(outcome).toBe('blocked-on-infra');
    const dir = mkdtempSync(join(tmpdir(), 'wait-completions-'));
    writeReviewJobStarted({ session: 'review-13', pr: 13, dir });
    writeReviewJobDone({ session: 'review-13', pr: 13, classified: { outcome }, dir });
    expect(tryReadCompletion('review-13', dir).infraStreak).toBe(1);
  });

  it('does not wait early for a new head, and reports the head it waits on', () => {
    const { io, calls } = jobIo({ codexLimitHold: () => held, readPrevCompletion: () => ({ outcome: 'waiting-provider', head: 'e'.repeat(40) }) });
    runReviewJob({ pr: 11, repo: REPO, pid: 99, expectedHead: HEAD }, io);
    expect(calls.some(([kind]) => kind === 'loop')).toBe(true);
    const plain = jobIo({});
    runReviewJob({ pr: 11, repo: REPO, pid: 99 }, plain.io);
    expect(plain.calls.at(-1)[1]).toMatchObject({ outcome: 'waiting-provider', head: HEAD });
  });

  it('starts no speculative red team while the hold stands', () => {
    const start = vi.fn(() => null);
    for (const hold of [held, null]) {
      const { io } = jobIo({ codexLimitHold: () => hold, speculativeRedTeamSetting: () => ({ enabled: true }), startSpeculativeRedTeam: start });
      runReviewJob({ pr: 12, repo: REPO, pid: 99 }, io);
      expect(start).toHaveBeenCalledTimes(hold ? 0 : 1);
    }
  });
});

describe('an advisory Carbon seat that is not promoted', () => {
  const request = { mandate: 'm', input: 'i', shape: SHAPE, lens: 'correctness', providerName: 'antigravity', gracefulOnUnavailable: true };

  it('is a recorded skip with its reason', async () => {
    const judge = createDefaultJudge({
      checkProviderHold: async () => null, logGracefulOutcome: () => {},
      resolveProvider: (name) => (r) => resolveJudgeProvider(name)({ ...r, env: {} }),
    });
    const { value } = unwrapJudgeOutcome(await judge(request));
    expect(value.skipped).toMatchObject({ provider: 'antigravity', reason: 'Carbon not promoted — non-shadow seat refused' });
  });

  it('is still refused for a required seat', async () => {
    const judge = createDefaultJudge({ resolveProvider: (name) => (r) => resolveJudgeProvider(name)({ ...r, env: {} }) });
    await expect((async () => judge({ ...request, gracefulOnUnavailable: undefined }))()).rejects.toThrow('Carbon not promoted');
  });
});
