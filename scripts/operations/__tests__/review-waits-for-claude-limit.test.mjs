/**
 * @file review-waits-for-claude-limit.test.mjs — a PR review waits while the REQUIRED Claude seat's account is at its
 * limit (live 2026-12-27/28: the review was started again about every three minutes for 27 hours).
 */
import fs, { existsSync, mkdirSync, mkdtempSync, readFileSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { claudeResetAt } from '../../lib/provider-quota-hold.mjs';
import { CLAUDE_HEADS_MAX, claudeAccountId, claudeHoldPath, createClaudeLimitHold } from '../../lib/claude-limit-hold.mjs';
import { CONVEYOR_STATE_ROOT_ENV } from '../../lib/daemon-last-good.mjs';
import { SEAT_ROUTING_CORRECTNESS_ENV } from '../../lib/review-seat-routing.mjs';
import { createDefaultJudge, judgeOutcome } from '../cli-adapter.mjs';
import { CODEX_LIMIT_HOLD } from '../../lib/provider-quota-hold.mjs';
import { appendScorecard } from '../../conveyor/run-scorecard-store.mjs';
import { createMemoryRunStore } from '../run-store.mjs';
import { createRegistry } from '../registry.mjs';
import { REVIEW_EFFECTS, reviewPrOperation } from '../review-pr.mjs';
import { createSeatGate, runReviewLoopOnce } from '../review-loop-cli.mjs';
import { createReviewJobIo, dispatchReviewJob } from '../review-job.mjs';

const HOUR = 3_600_000;
const NOW = Date.parse('2026-12-27T20:25:00Z');
const RESET = Date.parse('2027-01-01T20:00:00Z'); // 3pm America/Toronto
// A made-up limit answer. The tail stands in for anything a provider might add.
const SECRET = 'password="made up secret value"\napi_token=abc\ndef ghi';
const REFUSAL = `You've hit your weekly limit · resets Jan 1, 2027 at 3pm (America/Toronto) ${SECRET}`;
const NO_TIME = `You've hit your weekly limit · resets soon ${SECRET}`;
const HEAD = 'd'.repeat(40);
const REPO = 'web-everything/web-everything';

beforeEach(() => {
  process.env[CONVEYOR_STATE_ROOT_ENV] = mkdtempSync(join(tmpdir(), 'claude-wait-'));
  process.env[SEAT_ROUTING_CORRECTNESS_ENV] = 'B';
});

function build(seatSettings = null) {
  const declaration = reviewPrOperation({
    codexAdvisory: true, correctnessAdvisory: true, seatSettings,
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

/** The shared world: a clock, an account, the alerts raised and the one run store. */
function world({ text = REFUSAL } = {}) {
  const w = { now: NOW, account: 'account-a', alerts: [], logs: [], store: createMemoryRunStore(), text, runs: 0 };
  w.hold = createClaudeLimitHold({ now: () => w.now, account: () => w.account, publish: (i) => w.alerts.push(i), log: (l) => w.logs.push(l) });
  return w;
}

async function review(w, { claude: claudeAnswers = 'limit', parallel = true, gated = true, seatSettings, during, onAnswer } = {}) {
  const { declaration, registry } = build(seatSettings);
  const starts = [];
  const make = () => async (request) => {
    if (request?.skipSpawn?.answer != null) return judgeOutcome(request.skipSpawn.answer);
    const provider = request.providerName ?? 'claude';
    starts.push(provider === 'claude' ? 'claude' : `codex:${request.lens}`);
    if (provider === 'claude') during?.(request);
    // Either one answer for every Claude seat, or one per seat.
    const claude = typeof claudeAnswers === 'function' ? claudeAnswers(request) : claudeAnswers;
    if (provider === 'claude' && claude === 'timeout') throw Object.assign(new Error('claude seat timed out'), { timedOut: true });
    if (provider === 'claude' && claude === 'answer' && onAnswer) {
      await new Promise((resolve) => setImmediate(resolve));
      onAnswer(starts);
    }
    if (provider === 'claude' && claude === 'limit') {
      throw Object.assign(new Error(`judge-spawn: the juror failed: ${w.text}`), { quota: true, telemetry: { failureKind: 'provider-quota', failureText: w.text } });
    }
    if (provider === 'claude' && claude === 'crash') throw new Error('claude seat crashed');
    return judgeOutcome({ summary: 'nothing blocking', findings: [] }, { costUsd: 0.1, sessionId: `s-${starts.length}` });
  };
  const runId = `review-pr-${w.runs += 1}`;
  const out = await runReviewLoopOnce({
    declaration, registry, argv: ['--pr=1234', `--repo=${REPO}`, '--json'], store: w.store,
    sinks: Object.fromEntries(Object.values(REVIEW_EFFECTS).map((t) => [t, async () => ({ ok: true })])),
    makeJudge: make, mintRunId: () => runId, appendLearning: () => ({ path: '/dev/null' }),
    fileItem: async () => ({ code: 0, lines: ['{}'] }),
    readAcceptancePr: () => ({ headRefOid: HEAD, body: 'the PR description', comments: [] }),
    clock: () => w.now, parallelJudges: parallel, seatGate: createSeatGate({ now: () => w.now, claude: gated ? w.hold : null }),
    advisoryLog: () => {}, diagnostics: { log: () => ({ ok: true }) },
  }).catch((error) => ({ error }));
  return { out, starts, run: w.store.read(runId) };
}

/** The daemon: every three minutes, start the review unless the dispatch is held. Each start moves two labels. */
async function replay(w, ticks, opts) {
  const total = { starts: 0, seats: 0, labelChanges: 0 };
  for (let i = 0; i < ticks; i += 1) {
    if (!(opts.gated === false) && w.hold.blockedStart({ repo: REPO, pr: 1234, head: HEAD })) { w.now += 180_000; continue; }
    const { starts } = await review(w, opts);
    total.starts += 1; total.seats += starts.length; total.labelChanges += 2;
    w.now += 180_000;
  }
  return total;
}

describe.each([true, false])('the required Claude seat at its limit (parallel seats %s)', (parallel) => {
  it('before: every tick starts the review again', async () => {
    const w = world();
    const total = await replay(w, 20, { parallel, gated: false });
    expect(total).toMatchObject({ starts: 20, labelChanges: 40 });
    expect(total.seats).toBeGreaterThanOrEqual(40);
  });

  it('after: one start, one hold, one alert', async () => {
    const w = world();
    const total = await replay(w, 20, { parallel });
    expect(total).toMatchObject({ starts: 1, labelChanges: 2 });
    expect(w.alerts).toHaveLength(1);
    expect(w.alerts[0]).toMatchObject({ pr: 1234, head: HEAD, kind: 'review-provider-limit' });
    expect(w.alerts[0].reason).toContain(new Date(RESET).toISOString());
    expect(w.alerts[0].reason.length).toBeLessThanOrEqual(100);
  });

  it('waits without any verdict or effect, and starts no seat while the hold stands', async () => {
    const w = world();
    const first = await review(w, { parallel });
    expect(first.out).toMatchObject({ stopped: 'waiting-provider' });
    expect(JSON.parse(first.out.lines[0])).toMatchObject({ provider: 'claude', retryAt: new Date(RESET).toISOString() });
    expect(first.run.verdict ?? null).toBeNull();
    expect(first.run.effects).toEqual([]);
    const second = await review(w, { parallel });
    expect(second.starts).toEqual([]);
    expect(second.out.stopped).toBe('waiting-provider');
  });

  it('goes on at once when the account changes, and asks every seat anew', async () => {
    const w = world();
    const first = await review(w, { parallel });
    w.account = 'account-b';
    expect(w.hold.blockedStart({ repo: REPO, pr: 1234, head: HEAD })).toBeNull();
    const next = await review(w, { parallel, claude: 'answer' });
    expect(next.out.stopped).not.toBe('waiting-provider');
    for (const seat of first.starts) expect(next.starts).toContain(seat);
    // Saved answers live on a run as `prefilledSeats`: the waiting run has them, the new run has none left.
    if (parallel) expect(first.run.prefilledSeats.length).toBeGreaterThan(0);
    expect(next.run.prefilledSeats).toBeUndefined();
    expect(w.hold.gate()).toBeNull();
  });
});

describe('without a reset time', () => {
  it('tries only the required seat after a growing pause, never more than once an hour', async () => {
    const w = world({ text: NO_TIME });
    await review(w);
    const tries = [];
    for (let at = NOW; at < NOW + 24 * HOUR; at += 180_000) {
      w.now = at;
      if (w.hold.blockedStart({ repo: REPO, pr: 1234, head: HEAD })) continue;
      const { starts } = await review(w);
      expect(starts).toEqual(['claude']);
      tries.push(at);
    }
    const gaps = tries.map((at, i) => at - (i ? tries[i - 1] : NOW));
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(HOUR);
    expect(gaps[1]).toBeGreaterThan(gaps[0]);
    expect(tries.length).toBeLessThanOrEqual(8);
    expect(w.alerts).toHaveLength(1);
  });
});

describe('a broken store neither starts reviews again nor stops them for good', () => {
  const corrupt = (w, changedAt, text = '{"hold": api_token="made up secret value"') => {
    mkdirSync(dirname(claudeHoldPath()), { recursive: true });
    writeFileSync(claudeHoldPath(), text);
    utimesSync(claudeHoldPath(), changedAt / 1000, changedAt / 1000);
    w.logs.length = 0;
  };

  it('no file means no hold, with nothing to say', () => {
    const w = world();
    expect(w.hold.gate()).toBeNull();
    expect(w.logs).toEqual([]);
  });

  it('reads the completed writer state after acquiring the lock', () => {
    const w = world();
    const path = claudeHoldPath(), lock = `${path}.lock`;
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, JSON.stringify({ hold: null, heads: {} }));
    writeFileSync(lock, `${process.pid}\n`);
    const open = fs.openSync;
    let attempts = 0;
    const acquire = vi.spyOn(fs, 'openSync').mockImplementation((file, flags, ...rest) => {
      // The first attempt sees the writer's lock. Finish its write before the next acquire.
      if (file === lock && flags === 'wx' && ++attempts === 2) {
        writeFileSync(path, JSON.stringify({ hold: { account: w.account, since: NOW, until: RESET, nextAt: RESET, tries: 1 }, heads: {} }));
        unlinkSync(lock);
      }
      return open(file, flags, ...rest);
    });
    try {
      expect(w.hold.gate()).toMatchObject({ wait: { retryAt: new Date(RESET).toISOString() } });
      expect(attempts).toBeGreaterThanOrEqual(2);
      expect(existsSync(lock)).toBe(false);
    } finally { acquire.mockRestore(); }
  });

  it('an unreadable file holds for one hour from its own change, and says so once per check', async () => {
    const w = world();
    corrupt(w, NOW - 600_000);
    expect(w.hold.gate()).toMatchObject({ wait: { retryAt: new Date(NOW + HOUR - 600_000).toISOString() } });
    expect(w.logs).toHaveLength(1);
    expect(w.hold.blockedStart({ repo: REPO, pr: 1, head: HEAD })).not.toBeNull();
    expect(w.logs).toHaveLength(2);
    expect((await review(w)).starts).toEqual([]);
    expect(w.logs.join(' ')).not.toMatch(/made up|api_token/);
  });

  it('after that hour it is no hold and the file is written anew', () => {
    const w = world();
    corrupt(w, NOW - HOUR - 1);
    expect(w.hold.gate()).toBeNull();
    expect(w.logs).toHaveLength(1);
    expect(JSON.parse(readFileSync(claudeHoldPath(), 'utf8'))).toEqual({ hold: null, heads: {} });
  });

  /** A lock that cannot be taken: its path is a folder. */
  const blockLock = () => mkdirSync(`${claudeHoldPath()}.lock`, { recursive: true });
  const stuck = (w) => createClaudeLimitHold({ now: () => w.now, account: () => w.account, publish: null, log: (l) => w.logs.push(l),
    lockOptions: { timeoutMs: 30, pollMs: 5, staleMs: 10 * HOUR } });

  it('a try that cannot be claimed waits, and is given up an hour past due', () => {
    const w = world({ text: NO_TIME });
    w.hold.refused({ text: NO_TIME, repo: REPO, pr: 1, head: HEAD });
    blockLock();
    const hold = stuck(w);
    w.logs.length = 0;
    w.now = NOW + HOUR + 1;
    expect(hold.gate()).toMatchObject({ wait: { retryAt: new Date(NOW + 2 * HOUR).toISOString() } });
    expect(w.logs).toHaveLength(1);
    w.now = NOW + 2 * HOUR + 1;
    expect(hold.gate()).toBeNull();
  });

  it('a refusal that cannot be written still makes this run wait', async () => {
    const w = world();
    mkdirSync(dirname(claudeHoldPath()), { recursive: true });
    blockLock();
    w.hold = stuck(w);
    const { out, run } = await review(w);
    expect(out).toMatchObject({ stopped: 'waiting-provider' });
    expect(run.verdict ?? null).toBeNull();
  });
});

describe('the Claude hold is looked at before the Codex try', () => {
  /** A Codex limit hold stored two hours ago with a later reset: its own hourly try is due. */
  const holdCodex = (scoredAt = NOW - 2 * HOUR) => appendScorecard({ provider: 'codex', model: 'gpt-test', holdKind: CODEX_LIMIT_HOLD, status: 'quota-exhausted',
    scoredAt: new Date(scoredAt).toISOString(),quotaResetsAt: new Date(NOW + 9 * HOUR).toISOString(),
    dispatchKind: 'provider-hold', subjectClass: 'driver', rubricVersion: 'provider-hold/1', criteriaEvaluated: 0, score: null, deductions: [] });

  it('starts no Codex seat while the required Claude seat is held and a Codex try is due', async () => {
    const w = world();
    w.hold.refused({ text: REFUSAL, repo: REPO, pr: 9, head: HEAD });
    holdCodex();
    const { starts, out } = await review(w, { claude: 'answer' });
    expect(starts).toEqual([]);
    expect(out.stopped).toBe('waiting-provider');
  });

  it('ends the Claude hold when its try answers, also when Codex then makes the run wait', async () => {
    const w = world({ text: NO_TIME });
    w.hold.refused({ text: NO_TIME, repo: REPO, pr: 9, head: HEAD });
    w.now = NOW + HOUR + 1;
    holdCodex(w.now - 60_000); // Codex was just refused: its own try is not due
    const { starts, out } = await review(w, { claude: 'answer' });
    expect(starts).toEqual(['claude']);
    expect(out.stopped).toBe('waiting-provider');
    expect(w.hold.gate({ peek: true })).toBeNull();
  });
});

describe('the hold is ended only by its own seat, and its state is checked', () => {
  const stored = () => JSON.parse(readFileSync(claudeHoldPath(), 'utf8'));
  const put = (text, changedAt = NOW) => {
    mkdirSync(dirname(claudeHoldPath()), { recursive: true });
    writeFileSync(claudeHoldPath(), text);
    utimesSync(claudeHoldPath(), changedAt / 1000, changedAt / 1000);
  };
  const held = () => {
    const w = world({ text: NO_TIME });
    w.hold.refused({ text: NO_TIME, repo: REPO, pr: 1, head: HEAD });
    return w;
  };

  it.each([['since', 'x'], ['tries', null], ['nextAt', '5'], ['until', 'soon']])('a hold whose %s is of the wrong kind is an unreadable file', (field, value) => {
    const w = world();
    put(JSON.stringify({ hold: { account: 'account-a', since: NOW, tries: 1, nextAt: NOW, until: null, [field]: value }, heads: {} }));
    expect(w.hold.gate()).toMatchObject({ wait: { retryAt: new Date(NOW + HOUR).toISOString() } });
    expect(w.logs.join(' ')).toContain('state unreadable (NotAState)');
  });

  it.each([['since', 9e15], ['nextAt', -9e15], ['until', 9e15], ['refusedAt', 9e15]])('a hold whose %s no Date can hold is an unreadable file', (field, value) => {
    const w = world();
    put(JSON.stringify({ hold: { account: 'account-a', since: NOW, tries: 1, nextAt: NOW, until: null, [field]: value }, heads: {} }));
    expect(w.hold.gate()).toMatchObject({ wait: { retryAt: new Date(NOW + HOUR).toISOString() } });
    expect(w.logs.join(' ')).toContain('state unreadable (NotAState)');
  });

  it('a file without a hold key is unreadable; a null hold is no hold', () => {
    const w = world();
    put(JSON.stringify({ heads: {} }));
    expect(w.hold.gate()).toMatchObject({ wait: { provider: 'claude' } });
    put(JSON.stringify({ hold: null, heads: {} }));
    expect(w.hold.gate()).toBeNull();
  });

  it('a later refusal never shortens the hold of the same account', () => {
    const w = world();
    w.hold.refused({ text: REFUSAL, repo: REPO, pr: 1, head: HEAD });
    const earlier = REFUSAL.replace('Jan 1, 2027', 'Dec 29, 2026');
    w.hold.refused({ text: earlier, repo: REPO, pr: 2, head: HEAD });
    expect(stored().hold.until).toBe(RESET);
    w.account = 'account-b';
    w.hold.refused({ text: earlier, repo: REPO, pr: 2, head: HEAD });
    expect(stored().hold.until).toBeLessThan(RESET);
  });

  it('an answer asked before the last refusal does not end the hold, and the alert keeps the first time', () => {
    const w = held();
    w.now += 1000;
    w.hold.refused({ text: NO_TIME, repo: REPO, pr: 2, head: HEAD });
    expect(stored().hold).toMatchObject({ since: NOW, refusedAt: NOW + 1000 });
    w.hold.answered({ askedAt: NOW + 500 });
    expect(stored().hold).not.toBeNull();
    w.hold.answered({ askedAt: NOW + 1001 });
    expect(stored().hold).toBeNull();
  });

  const goodHold = { account: 'account-a', since: NOW, tries: 1, nextAt: NOW, until: null };
  const goodEntry = { head: HEAD, since: NOW, failures: 1, alerted: false };
  it.each([
    ['an account that is a number', { ...goodHold, account: 5 }, {}],
    ['a claimed mark that is text', { ...goodHold, claimed: 'no' }, {}],
    ['heads that are a number', goodHold, 5],
    ['a head entry that is a number', goodHold, { a: 5 }],
    ['a head entry that is a list', goodHold, { a: [] }],
    ['a head that is a number', goodHold, { a: { ...goodEntry, head: 5 } }],
    ['a start time that is text', goodHold, { a: { ...goodEntry, since: 'x' } }],
    ['a count that is text', goodHold, { a: { ...goodEntry, failures: '2' } }],
    ['an alert mark that is text', goodHold, { a: { ...goodEntry, alerted: 'false' } }],
  ])('%s makes the state unreadable, and it still holds', (_name, hold, heads) => {
    const w = world();
    w.account = 'account-b';
    put(JSON.stringify({ hold, heads }));
    expect(w.hold.gate()).toMatchObject({ wait: { retryAt: new Date(NOW + HOUR).toISOString() } });
    expect(w.logs.join(' ')).toContain('state unreadable (NotAState)');
  });

  it('a refusal is written again after a state with a bad head entry has had its hour', () => {
    const w = world();
    put(JSON.stringify({ hold: null, heads: 'x' }), NOW - HOUR - 1);
    expect(w.hold.refused({ text: REFUSAL, repo: REPO, pr: 1, head: HEAD })).toBeNull();
    expect(stored().hold.until).toBe(RESET);
    expect(Object.values(stored().heads)).toHaveLength(1);
  });

  it('a good state written by another process between the two reads stands', () => {
    put('{broken', NOW - HOUR - 1);
    const good = JSON.stringify({ hold: { ...goodHold, until: RESET }, heads: {} });
    let other = true;
    const hold = createClaudeLimitHold({ account: () => 'account-a', publish: null, log: () => {},
      now: () => { if (other) { other = false; writeFileSync(claudeHoldPath(), good); } return NOW; } });
    expect(hold.gate()).toMatchObject({ wait: { retryAt: new Date(RESET).toISOString() } });
    expect(readFileSync(claudeHoldPath(), 'utf8')).toBe(good);
  });

  it('a switch while the refused batch finishes writes no hold for the new account, which starts at once', async () => {
    const w = world();
    const first = await review(w, { during: () => { w.account = 'account-b'; } });
    expect(first.starts).toContain('claude');
    expect(w.hold.gate()).toBeNull();
    expect(w.hold.blockedStart({ repo: REPO, pr: 1234, head: HEAD })).toBeNull();
    expect((await review(w, { claude: 'answer' })).starts).toContain('claude');
  });

  it('a late refusal of the old account leaves the current account\'s hold alone', () => {
    const w = world();
    w.account = 'account-b';
    w.hold.refused({ text: NO_TIME, repo: REPO, pr: 1, head: HEAD });
    w.hold.refused({ text: REFUSAL, repo: REPO, pr: 2, head: HEAD, startedAs: 'account-a' });
    expect(stored().hold).toMatchObject({ account: 'account-b', until: null });
  });

  it('a switch while a seat answers leaves the current account\'s hold in place', async () => {
    const w = world();
    w.account = 'account-b';
    w.hold.refused({ text: REFUSAL, repo: REPO, pr: 9, head: HEAD });
    w.now += 1000;
    w.account = 'account-a';
    await review(w, { claude: 'answer', during: () => { w.account = 'account-b'; } });
    expect(stored().hold).toMatchObject({ account: 'account-b' });
  });

  it('a try answered after a switch still ends the hold of the account it was asked under', async () => {
    const w = world({ text: NO_TIME });
    w.hold.refused({ text: NO_TIME, repo: REPO, pr: 9, head: HEAD });
    w.now = NOW + HOUR + 1;
    // A Codex wait right after the try, so only the try itself can end the Claude hold.
    appendScorecard({ provider: 'codex', model: 'gpt-test', holdKind: CODEX_LIMIT_HOLD, status: 'quota-exhausted',
      scoredAt: new Date(w.now - 60_000).toISOString(), quotaResetsAt: new Date(NOW + 9 * HOUR).toISOString(),
      dispatchKind: 'provider-hold', subjectClass: 'driver', rubricVersion: 'provider-hold/1', criteriaEvaluated: 0, score: null, deductions: [] });
    const { starts } = await review(w, { claude: 'answer', during: () => { w.account = 'account-b'; } });
    expect(starts).toEqual(['claude']);
    expect(stored().hold).toBeNull();
  });

  it('an unreadable file replaced by a newer unreadable one keeps its own hour', () => {
    put('{broken', NOW - HOUR - 1);
    let other = true;
    const hold = createClaudeLimitHold({ account: () => 'account-a', publish: null, log: () => {},
      now: () => { if (other) { other = false; put('{newer', NOW - 60_000); } return NOW; } });
    expect(hold.gate()).toMatchObject({ wait: { retryAt: new Date(NOW - 60_000 + HOUR).toISOString() } });
    expect(readFileSync(claudeHoldPath(), 'utf8')).toBe('{newer');
  });

  it('counting a start never writes over an unreadable file inside its hour', () => {
    const w = world();
    put('{broken', NOW - 60_000);
    w.hold.held({ repo: REPO, pr: 1, head: HEAD });
    expect(w.hold.refused({ text: REFUSAL, repo: REPO, pr: 1, head: HEAD })).toMatchObject({ wait: { provider: 'claude' } });
    expect(readFileSync(claudeHoldPath(), 'utf8')).toBe('{broken');
  });

  it('an answer from another account, or one asked before the hold began, does not end it', () => {
    const w = held();
    w.account = 'account-b';
    w.hold.answered({ askedAt: NOW + 1 });
    expect(stored().hold).not.toBeNull();
    w.account = 'account-a';
    w.hold.answered({ askedAt: NOW });
    expect(stored().hold).not.toBeNull();
    w.hold.answered({ askedAt: NOW + 1 });
    expect(stored().hold).toBeNull();
  });

  it('a seat already running when another review is refused leaves that hold in place', async () => {
    const w = world();
    let once = false;
    await review(w, { claude: 'answer', during: () => {
      if (once) return;
      once = true;
      w.now += 1;
      w.hold.refused({ text: REFUSAL, repo: REPO, pr: 9, head: HEAD });
    } });
    expect(w.hold.gate({ peek: true })).not.toBeNull();
  });

  it('a shadow seat, answered by Claude, is held like any required Claude seat', async () => {
    const w = world();
    const seatSettings = { seatProvider: { security: 'shadow' }, agyModel: 'gemini-test',
      shadowPolicy: { shadowEnabled: true, scope: 'sample', sampleRate: 0.999999 } };
    const modes = [];
    const first = await review(w, { seatSettings, during: (request) => modes.push(request.seatProvider?.mode) });
    expect(modes).toContain('shadow');
    expect(first.out).toMatchObject({ stopped: 'waiting-provider' });
    expect(first.run.providerWait).toMatchObject({ provider: 'claude' });
    const second = await review(w, { seatSettings });
    expect(second.starts).toEqual([]);
  });
});

describe('what is stored, and what is read', () => {
  it('never keeps the provider text, in the hold, the alert or the log', async () => {
    for (const text of [REFUSAL, NO_TIME, `You've hit your weekly limit · resets Jan 1, 2027 at 3pm (America/Toronto) api_token="abc`]) {
      const w = world({ text });
      await review(w);
      await replay(w, 4, {});
      const kept = [readFileSync(claudeHoldPath(), 'utf8'), JSON.stringify(w.alerts), ...w.logs].join('\n');
      expect(kept).not.toMatch(/made up|api_token|secret|def ghi/);
    }
  });

  it('keeps a digest of the account, never its name, and cannot tell without a login', () => {
    const exec = (status) => () => JSON.stringify(status);
    const id = claudeAccountId({ exec: exec({ loggedIn: true, email: 'made.up@example.invalid', orgId: 'org-1' }) });
    expect(id).toMatch(/^[0-9a-f]{16}$/);
    expect(claudeAccountId({ exec: exec({ loggedIn: false }) })).toBeNull();
    expect(claudeAccountId({ exec: () => { throw new Error('no cli'); } })).toBeNull();
  });

  it('reads the reset time the answer names', () => {
    const at = (tail) => claudeResetAt(`You've hit your weekly limit · resets ${tail}`, NOW);
    expect(at('Jan 1, 2027 at 3pm (America/Toronto)')).toBe(RESET);
    expect(at('Jan 1 at 3pm (America/Toronto)')).toBe(RESET);
    expect(at('5:30pm (America/Toronto)')).toBe(Date.parse('2026-12-27T22:30:00Z'));
    expect(at('1pm (America/Toronto)')).toBe(Date.parse('2026-12-28T18:00:00Z'));
    for (const bad of ['soon', 'Jan 1, 2025 at 3pm (America/Toronto)', 'Jan 1, 2099 at 3pm (America/Toronto)', '3pm (No/Where)']) expect(at(bad)).toBeNull();
  });

  it('starts no added seat or red team while the hold stands', () => {
    const w = world();
    w.now = Date.now();
    w.hold.refused({ text: NO_TIME, repo: REPO, pr: 1234, head: HEAD });
    const io = createReviewJobIo({ root: '/daemon', env: { [CONVEYOR_STATE_ROOT_ENV]: process.env[CONVEYOR_STATE_ROOT_ENV], PATH: '' } });
    expect(io.reviewInfraBlock({ pr: 1234, repo: REPO })).toBe('claude usage limit hold');
  });

  it.each(['Jan 0', 'Dec 32', 'Nov 58'])('reads no time from a day the month does not have (%s)', (day) => {
    expect(claudeResetAt(`You've hit your weekly limit · resets ${day} at 3pm (America/Toronto)`, NOW)).toBeNull();
  });

  it('dispatches no job for a held head', () => {
    const spawnJob = vi.fn(() => 31);
    const claudeLimit = { blockedStart: vi.fn(() => ({ reason: 'claude usage limit', retryAt: new Date(RESET).toISOString() })) };
    const out = dispatchReviewJob({ expectedHead: HEAD, io: { liveHead: () => HEAD }, pr: 10, repo: REPO, root: '/daemon',
      dir: mkdtempSync(join(tmpdir(), 'claude-jobs-')), checkStaleness: () => ({ action: 'ok', behind: 0 }),
      readCompletion: () => null, ciGate: () => ({ allowed: true }), resolveSettingsEnv: () => null, spawnJob, claudeLimit });
    expect(out).toMatchObject({ skipped: 'claude-limit-hold', jobPid: null });
    expect(claudeLimit.blockedStart).toHaveBeenCalledWith({ repo: REPO, pr: 10, head: HEAD });
    expect(spawnJob).not.toHaveBeenCalled();
  });
});

describe.each([true, false])('the default panel, two required Claude seats (parallel seats %s)', (parallel) => {
  beforeEach(() => { process.env[SEAT_ROUTING_CORRECTNESS_ENV] = 'A'; });
  const claudeStarts = (starts) => starts.filter((s) => s === 'claude').length;
  /** A hold with no reset time, at the moment its one try is due. */
  const due = () => {
    const w = world({ text: NO_TIME });
    w.hold.refused({ text: NO_TIME, repo: REPO, pr: 9, head: HEAD });
    w.now = NOW + HOUR + 1;
    return w;
  };
  const stored = () => JSON.parse(readFileSync(claudeHoldPath(), 'utf8'));

  it('has two required Claude seats', async () => {
    expect(claudeStarts((await review(world(), { parallel, claude: 'answer' })).starts)).toBe(2);
  });

  it.each(['limit', 'crash', 'timeout'])('a try that ends in %s is one call, and no other seat starts', async (claude) => {
    const w = due();
    const { starts } = await review(w, { parallel, claude });
    expect(starts).toEqual(['claude']);
    expect(w.hold.gate({ peek: true })).not.toBeNull();
  });

  it('releases the rest only after the one try has answered', async () => {
    const before = [];
    const { starts } = await review(due(), { parallel, claude: 'answer', onAnswer: (seen) => before.push([...seen]) });
    expect(before[0]).toEqual(['claude']);
    expect(claudeStarts(starts)).toBe(2);
    expect(starts.length).toBeGreaterThan(2);
    expect(stored().hold).toBeNull();
  });

  it('counts one start once when both seats are refused', async () => {
    const w = world();
    await review(w, { parallel });
    expect(Object.values(stored().heads)).toEqual([expect.objectContaining({ failures: 1 })]);
  });

  it('never saves the provider text on the run', async () => {
    const w = world();
    const { run } = await review(w, { parallel });
    expect(run.telemetry.map((row) => row.failureText).filter(Boolean)).toContain('claude usage limit');
    expect(JSON.stringify(run)).not.toMatch(/made up|api_token|def ghi|weekly limit/);
  });
});

describe('a later seat that is refused while an earlier seat fails', () => {
  beforeEach(() => { process.env[SEAT_ROUTING_CORRECTNESS_ENV] = 'A'; });

  it.each(['crash', 'timeout'])('is recorded when the earlier seat ends in %s', async (end) => {
    const w = world();
    const { run } = await review(w, { claude: (request) => (request.lens === 'security' ? 'limit' : end) });
    expect(w.hold.gate({ peek: true })).not.toBeNull();
    expect(JSON.stringify(run)).not.toMatch(/made up|api_token|def ghi|weekly limit/);
    expect((await review(w)).starts).toEqual([]);
  });
});

describe('a skipped seat', () => {
  it('saves a limit answer in fixed words', async () => {
    const judge = createDefaultJudge({
      provider: async () => { throw Object.assign(new Error(`judge-spawn: the juror failed: ${REFUSAL}`), { quota: true }); },
      checkProviderHold: async () => null, logGracefulOutcome: () => {},
    });
    const out = await judge({ gracefulOnUnavailable: true, lens: 'design' });
    expect(JSON.stringify(out)).toContain('claude usage limit');
    expect(JSON.stringify(out)).not.toMatch(/made up|api_token|weekly limit/);
  });
});

describe('the account, the end of a hold, and what is remembered', () => {
  const stored = () => JSON.parse(readFileSync(claudeHoldPath(), 'utf8'));
  const refuse = (w, pr, extra = {}) => w.hold.refused({ text: NO_TIME, repo: REPO, pr, head: HEAD, ...extra });

  it.each([['the current account cannot be told', null, 'account-a'], ['another account is signed in', 'account-b', 'account-b']])(
    'a refusal from an unknown account never makes the owner unknown (%s)', (_name, current, owner) => {
      const w = world();
      refuse(w, 1);
      w.account = current;
      refuse(w, 2, { startedAs: null });
      expect(stored().hold.account).toBe(owner);
    });

  it('an answer from an unknown account does not end a named account\'s hold', () => {
    const w = world();
    refuse(w, 1);
    w.account = null;
    refuse(w, 2);
    w.hold.answered({ askedAt: NOW + 1 });
    expect(stored().hold).toMatchObject({ account: 'account-a' });
  });

  it('removes an ended hold and its heads without asking for the account', () => {
    let asked = 0;
    let now = NOW;
    const hold = createClaudeLimitHold({ now: () => now, account: () => { asked += 1; return 'account-a'; }, publish: null, log: () => {} });
    hold.refused({ text: REFUSAL, repo: REPO, pr: 1, head: HEAD });
    asked = 0;
    now = RESET;
    expect(hold.gate()).toBeNull();
    expect(asked).toBe(0);
    expect(stored()).toEqual({ hold: null, heads: {} });
  });

  it('drops the old heads when a hold is ended by an answer, or a new one starts', () => {
    const w = world();
    refuse(w, 1);
    w.hold.answered({ askedAt: NOW + 1 });
    expect(stored().heads).toEqual({});
    refuse(w, 2);
    w.account = 'account-b';
    refuse(w, 3);
    expect(Object.keys(stored().heads)).toEqual([`${REPO}#3`]);
  });

  it('keeps a fixed number of heads, the latest ones', () => {
    const w = world();
    refuse(w, 1);
    for (let pr = 2; pr <= CLAUDE_HEADS_MAX + 5; pr += 1) w.hold.held({ repo: REPO, pr, head: HEAD });
    const keys = Object.keys(stored().heads);
    expect(keys).toHaveLength(CLAUDE_HEADS_MAX);
    expect(keys.at(-1)).toBe(`${REPO}#${CLAUDE_HEADS_MAX + 5}`);
    expect(keys).not.toContain(`${REPO}#1`);
  });

  it('reads the account once more when the first read at seat start fails', () => {
    const reads = [null, 'account-a'];
    const logs = [];
    const hold = createClaudeLimitHold({ account: () => reads.shift() ?? null, publish: null, log: (l) => logs.push(l) });
    expect(hold.account()).toBe('account-a');
    expect(logs).toEqual([]);
    expect(hold.account()).toBeNull();
    expect(logs).toHaveLength(1);
  });

  it('cuts back stored times that lie too far ahead, once', () => {
    const w = world();
    const far = NOW + 400 * 24 * HOUR;
    mkdirSync(dirname(claudeHoldPath()), { recursive: true });
    writeFileSync(claudeHoldPath(), JSON.stringify({ hold: { account: 'account-a', since: far, refusedAt: far, tries: 1, nextAt: far, until: far }, heads: {} }));
    w.hold.gate();
    expect(stored().hold).toMatchObject({ until: NOW + 8 * 24 * HOUR, nextAt: NOW + 4 * HOUR, refusedAt: NOW });
    w.now = NOW + HOUR;
    w.hold.gate();
    expect(stored().hold.until).toBe(NOW + 8 * 24 * HOUR);
    w.hold.answered({ askedAt: w.now });
    expect(stored().hold).toBeNull();
  });

  it('pauses 1, 2, then 4 hours, and gives each pause one try', () => {
    const w = world();
    refuse(w, 1);
    for (const pause of [1, 2, 4, 4]) {
      expect(stored().hold.nextAt - w.now).toBe(pause * HOUR);
      w.now = stored().hold.nextAt;
      expect(w.hold.gate()).toEqual({ attempt: true });
      expect(w.hold.gate()).toMatchObject({ wait: { provider: 'claude' } });
      w.now += 1;
      refuse(w, 1);
    }
  });

  it('alerts at the third failed start, and once more for a new head', () => {
    const w = world();
    const start = (head) => w.hold.held({ repo: REPO, pr: 1, head });
    refuse(w, 1);
    start(HEAD);
    expect(w.alerts).toHaveLength(0);
    start(HEAD);
    start(HEAD);
    expect(w.alerts).toHaveLength(1);
    const next = 'e'.repeat(40);
    expect(w.hold.blockedStart({ repo: REPO, pr: 1, head: next })).toBeNull();
    for (let i = 0; i < 4; i += 1) start(next);
    expect(w.hold.blockedStart({ repo: REPO, pr: 1, head: next })).not.toBeNull();
    expect(w.alerts.map((a) => a.head)).toEqual([HEAD, next]);
  });
});

describe('after the one try, and around a hold that changes', () => {
  beforeEach(() => { process.env[SEAT_ROUTING_CORRECTNESS_ENV] = 'A'; });
  const stored = () => JSON.parse(readFileSync(claudeHoldPath(), 'utf8'));
  const put = (hold, heads = {}) => {
    mkdirSync(dirname(claudeHoldPath()), { recursive: true });
    writeFileSync(claudeHoldPath(), JSON.stringify({ hold, heads }));
  };
  const refuse = (w, pr, extra = {}) => w.hold.refused({ text: NO_TIME, repo: REPO, pr, head: HEAD, ...extra });
  /** A hold with no reset time, at the moment its one try is due. */
  const due = () => {
    const w = world({ text: NO_TIME });
    refuse(w, 9);
    w.now = NOW + HOUR + 1;
    return w;
  };

  it('waits, with the answer kept, when another refusal is recorded during the try', async () => {
    for (const parallel of [true, false]) {
      process.env[CONVEYOR_STATE_ROOT_ENV] = mkdtempSync(join(tmpdir(), 'claude-wait-'));
      const w = due();
      const { starts, out, run } = await review(w, { parallel, claude: 'answer', onAnswer: () => { w.now += 1; refuse(w, 8); } });
      expect(starts).toEqual(['claude']);
      expect(out.stopped).toBe('waiting-provider');
      expect(run.prefilledSeats).toHaveLength(1);
      expect(stored().hold).toMatchObject({ refusedAt: w.now });
      expect(stored().heads[`${REPO}#1234`]).toMatchObject({ failures: 1 });
    }
  });

  it('ends the review at the first due hour although the account cannot be told', async () => {
    for (const parallel of [true, false]) {
      process.env[CONVEYOR_STATE_ROOT_ENV] = mkdtempSync(join(tmpdir(), 'claude-wait-'));
      const w = due();
      w.account = null;
      const tries = [];
      for (let hour = 0; hour < 3 && tries.at(-1)?.stopped !== 'complete'; hour += 1) {
        const { starts, out } = await review(w, { parallel, claude: 'answer' });
        tries.push({ stopped: out.stopped, seats: starts.length, claude: starts.filter((s) => s === 'claude').length });
        w.now += HOUR;
      }
      expect(tries).toEqual([{ stopped: 'complete', seats: 4, claude: 2 }]);
    }
  });

  it('starts no further seat for a limit that shows after such a try', async () => {
    const w = due();
    w.account = null;
    const { starts, out } = await review(w, { claude: (request) => (request.lens === 'security' ? 'limit' : 'answer') });
    expect(starts.filter((s) => s === 'claude')).toHaveLength(2);
    expect(out.stopped).toBe('waiting-provider');
    expect((await review(w)).starts).toEqual([]);
  });

  it('lets an answer speak only for the account it was asked under', () => {
    const w = world();
    w.account = 'account-b';
    refuse(w, 1);
    const asked = NOW + 1;
    expect(w.hold.waitAfterAnswer({ askedAt: asked, startedAs: 'account-a' })).toMatchObject({ wait: { provider: 'claude' } });
    expect(w.hold.waitAfterAnswer({ askedAt: asked, startedAs: null })).toBeNull();
    expect(w.hold.waitAfterAnswer({ askedAt: NOW, startedAs: null })).toMatchObject({ wait: { provider: 'claude' } });
    writeFileSync(claudeHoldPath(), '{broken');
    utimesSync(claudeHoldPath(), NOW / 1000, NOW / 1000);
    expect(w.hold.waitAfterAnswer({ askedAt: asked, startedAs: null })).toMatchObject({ wait: { provider: 'claude' } });
  });

  /** A hold whose lock cannot be taken, so nothing can be stored. */
  const unwritable = (hold, changedAt) => {
    put(hold);
    utimesSync(claudeHoldPath(), changedAt / 1000, changedAt / 1000);
    mkdirSync(`${claudeHoldPath()}.lock`, { recursive: true });
    return createClaudeLimitHold({ now: () => NOW, account: () => 'account-a', publish: null, log: () => {},
      lockOptions: { timeoutMs: 30, pollMs: 5, staleMs: 10 * HOUR } });
  };

  it('takes a file time ahead of the clock as no age', () => {
    const far = NOW + 400 * 24 * HOUR;
    expect(unwritable({ account: 'account-a', since: NOW, refusedAt: far, tries: 1, nextAt: far, until: far }, far).gate()).toBeNull();
  });

  it('keeps a sound reset time when only another field cannot be cut back', () => {
    const until = NOW + 100 * HOUR;
    const hold = unwritable({ account: 'account-a', since: NOW, refusedAt: NOW + 2 * HOUR, tries: 1, nextAt: NOW + HOUR, until }, NOW - 2 * HOUR);
    expect(hold.gate()).toMatchObject({ wait: { retryAt: new Date(until).toISOString() } });
  });

  it('counts a newer hold when the ended one cannot be removed', () => {
    const live = { account: 'account-a', since: NOW, refusedAt: NOW, tries: 1, nextAt: NOW + HOUR, until: NOW + HOUR };
    put({ ...live, since: NOW - 2 * HOUR, refusedAt: NOW - 2 * HOUR, nextAt: NOW - HOUR, until: NOW - HOUR });
    mkdirSync(`${claudeHoldPath()}.lock`, { recursive: true });
    let written = false;
    const hold = createClaudeLimitHold({ account: () => 'account-a', publish: null, log: () => {},
      lockOptions: { timeoutMs: 30, pollMs: 5, staleMs: 10 * HOUR },
      now: () => { if (!written) { written = true; put(live); } return NOW; } });
    expect(hold.gate()).toMatchObject({ wait: { retryAt: new Date(NOW + HOUR).toISOString() } });
  });

  it('carries no earlier tries or longer pause over to another account', () => {
    const w = world();
    refuse(w, 1);
    for (let i = 0; i < 2; i += 1) {
      w.now = stored().hold.nextAt;
      expect(w.hold.gate()).toEqual({ attempt: true });
      w.now += 1;
      refuse(w, 1);
    }
    expect(stored().hold.tries).toBe(3);
    w.account = 'account-b';
    refuse(w, 2, { startedAs: null });
    expect(stored().hold).toMatchObject({ account: 'account-b', tries: 1, nextAt: w.now + HOUR });
  });

  it('passes a limit answer on in fixed words when the account changes during the try', async () => {
    const w = due();
    const { out } = await review(w, { during: () => { w.account = 'account-b'; } });
    expect(out.error?.message).toBe('claude usage limit');
    expect(String(out.error.stack)).not.toMatch(/made up|api_token|weekly limit/);
  });

  it.each([[true, true], [false, true], [true, false], [false, false]])(
    'passes a limit answer on in fixed words (parallel seats %s, with a hold %s)', async (parallel, gated) => {
      const w = world();
      // Every seat finds another account signed in by the time it is refused.
      const { out } = await review(w, { parallel, gated, during: () => { w.account = `${w.account}x`; } });
      expect(out.error?.message).toBe('claude usage limit');
    });

  it('keeps the text of a failure that is not about a limit', async () => {
    const { out } = await review(due(), { claude: 'crash' });
    expect(out.error?.message).toBe('claude seat crashed');
  });

  it('stops as a juror timeout when the try runs out of time', async () => {
    const { out, run, starts } = await review(due(), { claude: 'timeout' });
    expect(starts).toEqual(['claude']);
    expect(run.seatTimeouts).toHaveLength(1);
    expect(out.stopped).toBe('juror-timeout');
  });

  it('counts a hold written while an ended one is being removed', () => {
    const live = { account: 'account-a', since: NOW, refusedAt: NOW, tries: 1, nextAt: NOW + HOUR, until: NOW + HOUR };
    put({ ...live, since: NOW - 2 * HOUR, refusedAt: NOW - 2 * HOUR, nextAt: NOW - HOUR, until: NOW - HOUR });
    let written = false;
    const hold = createClaudeLimitHold({ account: () => 'account-a', publish: null, log: () => {},
      now: () => { if (!written) { written = true; put(live); } return NOW; } });
    expect(hold.gate()).toMatchObject({ wait: { retryAt: new Date(NOW + HOUR).toISOString() } });
    expect(stored().hold).toEqual(live);
  });

  it('waits one hour from the file\'s own time when a far time cannot be cut back', () => {
    const far = NOW + 400 * 24 * HOUR;
    put({ account: 'account-a', since: NOW, refusedAt: NOW, tries: 1, nextAt: far, until: far });
    utimesSync(claudeHoldPath(), (NOW - 600_000) / 1000, (NOW - 600_000) / 1000);
    mkdirSync(`${claudeHoldPath()}.lock`, { recursive: true });
    let now = NOW;
    const hold = createClaudeLimitHold({ now: () => now, account: () => 'account-a', publish: null, log: () => {},
      lockOptions: { timeoutMs: 30, pollMs: 5, staleMs: 10 * HOUR } });
    const retryAt = new Date(NOW + HOUR - 600_000).toISOString();
    expect(hold.gate()).toMatchObject({ wait: { retryAt } });
    now = NOW + 60_000;
    expect(hold.gate()).toMatchObject({ wait: { retryAt } });
    now = NOW + HOUR;
    expect(hold.gate()).toBeNull();
  });

  it('keeps a sound next try when only the refusal time cannot be cut back', () => {
    const nextAt = NOW + 2 * HOUR;
    const hold = unwritable({ account: 'account-a', since: NOW - 2 * HOUR, refusedAt: NOW + 10 * HOUR, tries: 3, nextAt, until: null }, NOW - 2 * HOUR);
    expect(hold.gate()).toMatchObject({ wait: { retryAt: new Date(nextAt).toISOString() } });
  });

  it('decides on the hold as it is after the account was told, not as it was before', () => {
    const old = { account: 'account-a', since: NOW - 2 * HOUR, refusedAt: NOW - 2 * HOUR, tries: 1, nextAt: NOW + HOUR, until: null };
    put(old);
    let told = false;
    const hold = createClaudeLimitHold({ now: () => NOW, publish: null, log: () => {},
      account: () => { if (!told) { told = true; put({ ...old, refusedAt: NOW }); } return 'account-a'; } });
    expect(hold.waitAfterAnswer({ askedAt: NOW - 60_000, startedAs: 'account-a' })).not.toBeNull();
  });

  it('holds when the file turns unreadable while an ended hold is being removed', () => {
    put({ account: 'account-a', since: NOW - 2 * HOUR, refusedAt: NOW - 2 * HOUR, tries: 1, nextAt: NOW - HOUR, until: NOW - HOUR });
    mkdirSync(`${claudeHoldPath()}.lock`, { recursive: true });
    let written = false;
    const corrupt = () => {
      writeFileSync(claudeHoldPath(), '{');
      utimesSync(claudeHoldPath(), (NOW - 1000) / 1000, (NOW - 1000) / 1000);
    };
    const hold = createClaudeLimitHold({ account: () => 'account-a', publish: null, log: () => {},
      lockOptions: { timeoutMs: 30, pollMs: 5, staleMs: 10 * HOUR },
      now: () => { if (!written) { written = true; corrupt(); } return NOW; } });
    expect(hold.gate()).toMatchObject({ wait: { retryAt: new Date(NOW - 1000 + HOUR).toISOString() } });
  });

  it('does not move back a refusal written shortly after an early clock reading', () => {
    const fresh = { account: 'account-a', since: NOW, refusedAt: NOW + 5000, tries: 1, nextAt: NOW + HOUR, until: null };
    put(fresh);
    world().hold.gate();
    expect(stored().hold).toEqual(fresh);
  });

  it('starts a new hold for another account, without the old reset time or heads', () => {
    const w = world();
    w.hold.refused({ text: REFUSAL, repo: REPO, pr: 1, head: HEAD });
    w.account = 'account-b';
    refuse(w, 2, { startedAs: null });
    expect(stored().hold).toMatchObject({ account: 'account-b', until: null, tries: 1, nextAt: NOW + HOUR });
    expect(Object.keys(stored().heads)).toEqual([`${REPO}#2`]);
  });

  it('keeps 200 heads, and drops the one touched longest ago', () => {
    expect(CLAUDE_HEADS_MAX).toBe(200);
    const w = world();
    const touch = (pr) => w.hold.held({ repo: REPO, pr, head: HEAD });
    refuse(w, 1);
    for (let pr = 2; pr <= 200; pr += 1) touch(pr);
    touch(1);
    touch(201);
    const keys = Object.keys(stored().heads);
    expect(keys).toHaveLength(200);
    expect(keys).toContain(`${REPO}#1`);
    expect(keys).not.toContain(`${REPO}#2`);
  });
});
