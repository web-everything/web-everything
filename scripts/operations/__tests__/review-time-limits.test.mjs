/**
 * @file review-time-limits.test.mjs — the readers that call an older review stuck, quiet or abandoned must not do so
 * inside the time a review may really take. They keep their own number (most of them are pure files that may not import
 * the review job), so these tests tie each number to the limit it follows: raise one alone and a test turns red.
 */
// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { DEFAULT_LOOP_TIMEOUT_MS } from '../review-job.mjs';
import { JUDGE_TIMEOUT_MS, JUDGE_TOOL_TIMEOUT_MS } from '../../lib/judge-spawn.mjs';
import { DEFAULTS, derivePrState } from '../../lib/pr-state-core.mjs';
import { lifecycleRow } from '../../conveyor/pr-lifecycle.mjs';
import { ABANDONED_REVIEW_AFTER_MS } from '../../lib/drain-red-team-evidence.mjs';
import liveStale from '../../conveyor/health-smells/live-process-stale-transcript.mjs';
import seatRate, { SEAT_IN_FLIGHT_MS, summarizeSeatFailures } from '../../conveyor/health-smells/review-seat-failure-rate.mjs';

const MIN = 60_000;
const NOW = Date.parse('2026-12-23T12:00:00Z');
const REPO = 'web-everything/web-everything';
const LIMIT_MIN = DEFAULT_LOOP_TIMEOUT_MS / MIN;
const ago = min => new Date(NOW - min * MIN).toISOString();

describe('the pull request state follows the whole-review limit', () => {
  const phase = min => derivePrState({ pr: 1, now: NOW, state: 'OPEN', isDraft: false, mergeState: 'CLEAN', labels: ['review:pending'],
    head: { sha: 'abcdef0123456789', committedAt: ago(min) }, requiredChecks: [], advisory: null, referrals: { pending: 0, ruled: 0 },
    roundCapNote: false, needsDecisionNote: false, roundExtensions: 0, refusals: [], sessions: [], claim: null, handoffs: [], probeErrors: [] }).phase;

  it('calls a pending review stuck only past that limit', () => {
    expect(DEFAULTS.reviewStaleMin).toBeGreaterThanOrEqual(LIMIT_MIN);
    expect(phase(LIMIT_MIN - 1)).toBe('IN-REVIEW');
    expect(phase(DEFAULTS.reviewStaleMin + 1)).toBe('STUCK');
  });
  it('and the lifecycle table shows the same budget', () => {
    expect(lifecycleRow('IN-REVIEW').maxTimeInState).toBe(DEFAULTS.reviewStaleMin);
  });
});

it('a review record that is quiet inside the limit is never an abandoned review', () => {
  expect(ABANDONED_REVIEW_AFTER_MS).toBeGreaterThanOrEqual(DEFAULT_LOOP_TIMEOUT_MS);
});

describe('the quiet-binding signal', () => {
  const row = (source, idleMin) => ({ pr: 7, repo: REPO, name: `${source}-7`, source, pid: 42, lastActivityAgeMs: idleMin * MIN, reason: null });
  const breach = (...liveBindings) => liveStale.evaluate({ liveBindings,
    daemonLogs: [{ name: 'd', text: `x: reconcile-refused live-process ${REPO} PR #7 — busy\n` }] }, { now: NOW })[0].breach;

  it('lets a review job be quiet for the whole-review limit, and a session for 45 minutes as before', () => {
    expect(liveStale.reviewJobStaleMs).toBeGreaterThanOrEqual(DEFAULT_LOOP_TIMEOUT_MS);
    expect(breach(row('review-job', LIMIT_MIN - 1))).toBe(false);
    expect(breach(row('review-job', LIMIT_MIN))).toBe(true);
    expect(breach(row('session', 44))).toBe(false);
    expect(breach(row('session', 45))).toBe(true);
  });
  it('holds while any binding is inside its own limit', () => {
    expect(breach(row('session', 46), row('review-job', 60))).toBe(false);
    expect(breach(row('session', 300), row('review-job', 80))).toBe(true);
  });
});

it('a seat still inside juror plus shadow time is not counted as failed', () => {
  expect(SEAT_IN_FLIGHT_MS).toBeGreaterThanOrEqual(JUDGE_TOOL_TIMEOUT_MS + JUDGE_TIMEOUT_MS);
  expect(seatRate.inFlightMs).toBe(SEAT_IN_FLIGHT_MS);
  const running = min => summarizeSeatFailures([{ op: 'review-pr', telemetry: [], pending: { kind: 'judge', step: 'judgeSecurity', stepIndex: 2 },
    stepTimings: [{ step: 'read', stepIndex: 0, startedAt: ago(min) }, { step: 'judgeSecurity', stepIndex: 2, startedAt: ago(min) }] }], { now: NOW }).failed;
  expect(running(59)).toBe(0);
  expect(running(61)).toBe(1);
});

it('the review flow description names the real limit', () => {
  const flow = readFileSync(new URL('../../conveyor/flows/review.flow.json', import.meta.url), 'utf8');
  expect(flow).toContain(`${DEFAULT_LOOP_TIMEOUT_MS}ms default (DEFAULT_LOOP_TIMEOUT_MS)`);
  expect(flow).toContain(`under a hard ${LIMIT_MIN}-minute timeout`);
});
