import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import smell from '../zero-success-alarm.mjs';
import { runHealthTick } from '../../health-watch-core.mjs';
import { zeroSuccessVerdicts, parseLoopTicks, mergeLoopTicks } from '../../health-loop-ticks.mjs';

beforeEach(() => {
  vi.stubEnv('WE_ZERO_SUCCESS_MINUTES', '60');
  vi.stubEnv('WE_ZERO_SUCCESS_MIN_TICKS', '3');
});

const minute = 60_000;
const now = Date.parse('2026-11-24T12:00:00Z');
const tick = (ageMin, o = {}) => ({ at: now - ageMin * minute, loop: 'prepare', attempted: 230, succeeded: 0, failed: 230, error: 'spawn ENOENT', ...o });
const failing = (n = 7, step = 10) => Array.from({ length: n }, (_, i) => tick(i * step));
const run = (records, prev = null, t = now) => runHealthTick(prev, { loopTicks: { records } }, [smell], t);
afterEach(() => vi.unstubAllEnvs());

it('retains an hour of outage evidence when failures arrive every second', () => {
  const records = Array.from({ length: 3601 }, (_, i) => tick(i / 60));
  const result = run(records);
  expect(result.state.loopTicks.length).toBeLessThanOrEqual(2000);
  expect(Object.values(result.state.episodes)).toHaveLength(1);
});

it('retains a full configured day of drain failures and keeps alarming as the window rolls', () => {
  vi.stubEnv('WE_ZERO_SUCCESS_MINUTES', '1440');
  const records = Array.from({ length: 2881 }, (_, i) => tick(i / 2, { loop: 'drain-catchup' }));
  let result = run(records);
  expect(Object.values(result.state.episodes)).toHaveLength(1);
  for (let hour = 6; hour <= 48; hour += 6) {
    const fresh = Array.from({ length: 720 }, (_, i) => tick(-hour * 60 + i / 2, { loop: 'drain-catchup' }));
    result = run(fresh, JSON.parse(JSON.stringify(result.state)), now + hour * 60 * minute);
    expect(result.state.loopTicks.length).toBeLessThanOrEqual(2000);
    expect(Object.values(result.state.episodes).filter((e) => e.status === 'open')).toHaveLength(1);
  }
});

it('keeps an older success until it expires despite thousands of newer failures', () => {
  const records = Array.from({ length: 3601 }, (_, i) => tick(i / 60));
  const success = tick(59, { succeeded: 1 });
  const first = run([...records, success]);
  expect(Object.values(first.state.episodes)).toHaveLength(0);
  const replay = run(records, JSON.parse(JSON.stringify(first.state)));
  expect(Object.values(replay.state.episodes)).toHaveLength(0);
  const expired = run([tick(-2)], replay.state, now + 2 * minute);
  expect(Object.values(expired.state.episodes).filter((e) => e.status === 'open')).toHaveLength(1);
});

it('retains up to 500 work ticks amid idle floods without inventing work on replay', () => {
  vi.stubEnv('WE_ZERO_SUCCESS_MIN_TICKS', '500');
  const idle = Array.from({ length: 4001 }, (_, i) => tick(i / 60, { attempted: 0, failed: 0 }));
  const work = Array.from({ length: 500 }, (_, i) => tick(i * 60 / 499));
  const first = run([...idle, ...work.slice(1)]);
  expect(Object.values(first.state.episodes)).toHaveLength(0);
  expect(Object.values(run([...idle, ...work.slice(1)], first.state).state.episodes)).toHaveLength(0);
  const complete = run([work[0]], first.state);
  expect(Object.values(complete.state.episodes)).toHaveLength(1);
  expect(complete.state.loopTicks.length).toBeLessThanOrEqual(2000);
});

it('caps each loop separately and preserves the latest failure even among neutral work', () => {
  const records = Array.from({ length: 4001 }, (_, i) => tick(i / 60, { failed: 0 }));
  const failure = tick(40.005);
  const secondLoop = failing().map((r) => ({ ...r, loop: 'drain-catchup' }));
  const kept = mergeLoopTicks([], [...records, failure, ...secondLoop], { now });
  expect(kept.filter((r) => r.loop === 'prepare').length).toBeLessThanOrEqual(2000);
  expect(kept.filter((r) => r.loop === 'drain-catchup')).toHaveLength(7);
  expect(kept).toContain(failure);
  expect(zeroSuccessVerdicts(kept, { now }).every((v) => v.breach)).toBe(true);
});

it('honors the bound across retention grace and future clock slack', () => {
  const records = Array.from({ length: 87_061 }, (_, i) => tick((i - 60) / 60));
  const tooFarAhead = tick(-2);
  const kept = mergeLoopTicks([], [...records, tooFarAhead], { now, windowMs: 1440 * minute });
  expect(kept.length).toBeLessThanOrEqual(2000);
  expect(kept).not.toContain(tooFarAhead);
  expect(zeroSuccessVerdicts(kept, { now, windowMs: 1440 * minute })[0].breach).toBe(true);
});

it('raises one alarm after an hour of ticks with zero successes', () => {
  const r = run(failing());
  const eps = Object.values(r.state.episodes);
  expect(eps).toHaveLength(1);
  expect(eps[0]).toMatchObject({ smell: 'zero-success-alarm', subject: 'prepare', status: 'open' });
  const v = zeroSuccessVerdicts(failing(), { now })[0];
  expect(v).toMatchObject({ breach: true, dominantError: 'spawn ENOENT' });
});

it('one success, or fewer than the minimum ticks, raises nothing', () => {
  const withSuccess = [...failing(), tick(25, { succeeded: 1, failed: 229 })];
  expect(Object.keys(run(withSuccess).state.episodes)).toHaveLength(0);
  expect(Object.keys(run(failing(2, 30)).state.episodes)).toHaveLength(0);
});

it('idle ticks with nothing to do are not failures', () => {
  const idle = failing().map((t) => ({ ...t, attempted: 0, failed: 0 }));
  expect(Object.keys(run(idle).state.episodes)).toHaveLength(0);
});

it('the same loop raises one alarm, not one per tick, and clears on the first success', () => {
  const first = run(failing());
  const later = run([...failing(), tick(-10)], first.state, now + 10 * minute);
  expect(Object.keys(later.state.episodes)).toHaveLength(1);
  const stillFailing = run([tick(-20)], later.state, now + 20 * minute);
  expect(Object.values(stillFailing.state.episodes).some((e) => e.status === 'open')).toBe(true);
  const healed = run([tick(-20, { succeeded: 5, failed: 0 })], later.state, now + 20 * minute);
  expect(Object.values(healed.state.episodes).every((e) => e.status !== 'open')).toBe(true);
});

it('is read-only: it never mutates its input records', () => {
  const records = failing();
  const copy = JSON.parse(JSON.stringify(records));
  run(records);
  expect(records).toEqual(copy);
});

it('parses JSON lines and skips junk', () => {
  const text = [JSON.stringify({ at: new Date(now).toISOString(), loop: 'drain-catchup', failed: 1 }), 'garbage', '{bad'].join('\n');
  expect(parseLoopTicks(text)).toHaveLength(1);
});

import { parsePrepareTicks, parseDrainCatchupTicks, classifyDrainCatchupOutcome } from '../../health-loop-ticks.mjs';

const prepLine = (ageMin, o = {}) => JSON.stringify({ at: new Date(now - ageMin * minute).toISOString(), timings: {},
  prepare: { launched: [], failures: Array.from({ length: 230 }, (_, i) => ({ num: String(4000 + i), stage: 'retirement', reason: 'prepare PR listing call budget exhausted (96 of 128)' })), ...o } });
const drainLine = (ageMin, exit, outcome, tail = 'no JSON result') => `[drain-daemon] ${new Date(now - ageMin * minute).toISOString()} enqueue-on-event: catch-up #7395 fast drain exit ${exit}, 2597B stderr, class=unknown in 4s — ${tail} [outcome=${outcome}]`;
const feed = (text, parse, t = now) => runHealthTick(null, { loopTicks: { records: parse(text) } }, [smell], t);

it('live replay: the prepare window (many failures, no launches) raises exactly one alarm', () => {
  const text = Array.from({ length: 8 }, (_, i) => prepLine(i * 10)).join('\n');
  const r = feed(text, parsePrepareTicks);
  expect(Object.values(r.state.episodes)).toHaveLength(1);
  expect(Object.values(r.state.episodes)[0].subject).toBe('prepare');
});

it('live replay: drain catch-up exit-1 run raises one alarm; gate decisions preserve it and verified enqueue suppresses it', () => {
  const bad = Array.from({ length: 8 }, (_, i) => drainLine(i * 10, 1, 'error')).join('\n');
  expect(Object.values(feed(bad, parseDrainCatchupTicks).state.episodes)).toHaveLength(1);
  const healthy = `${bad}\n${drainLine(20, 0, 'not-enqueued', 'not enqueued: red-team-pending')}`;
  expect(Object.keys(feed(healthy, parseDrainCatchupTicks).state.episodes)).toHaveLength(1);
  expect(Object.keys(feed(`${healthy}\n${drainLine(10, 0, 'enqueued', 'enqueued')}`, parseDrainCatchupTicks).state.episodes)).toHaveLength(0);
});

it('a healthy prepare loop (launches) and idle ticks raise nothing', () => {
  const ok = Array.from({ length: 8 }, (_, i) => prepLine(i * 10, { launched: [{ num: '1' }], failures: [] })).join('\n');
  const idle = Array.from({ length: 8 }, (_, i) => prepLine(i * 10, { failures: [] })).join('\n');
  expect(Object.keys(feed(ok, parsePrepareTicks).state.episodes)).toHaveLength(0);
  expect(parsePrepareTicks(idle)).toHaveLength(0);
});

it('counts whole-tick failures (tick-failed) as prepare failures and raises one alarm', () => {
  const text = Array.from({ length: 8 }, (_, i) => JSON.stringify({ at: new Date(now - i * 10 * minute).toISOString(), event: 'tick-failed', timings: {} })).join('\n');
  expect(parsePrepareTicks(text)).toHaveLength(8);
  const r = feed(text, parsePrepareTicks);
  expect(Object.values(r.state.episodes)).toHaveLength(1);
  expect(Object.values(r.state.episodes)[0].subject).toBe('prepare');
});

it('counts the drain catch handler "could not finish (class=...)" lines as failures', () => {
  const line = (ageMin) => `[drain-daemon] ${new Date(now - ageMin * minute).toISOString()} enqueue-on-event: catch-up #7395 — could not finish (class=unknown)`;
  const text = Array.from({ length: 8 }, (_, i) => line(i * 10)).join('\n');
  expect(parseDrainCatchupTicks(text)[0]).toMatchObject({ failed: 1, error: 'could not finish (class=unknown)' });
  const r = feed(text, parseDrainCatchupTicks);
  expect(Object.values(r.state.episodes)).toHaveLength(1);
});

it('parses logger-timestamp-prefixed prepare lines (production format) as failures', () => {
  const stamp = (ageMin) => new Date(now - ageMin * minute).toISOString();
  const failed = Array.from({ length: 4 }, (_, i) => `${stamp(i * 20)} ${JSON.stringify({ at: stamp(i * 20), event: 'tick-failed', timings: { loop: 'build' } })}`);
  const parsed = parsePrepareTicks(failed.join('\n'));
  expect(parsed).toHaveLength(4);
  expect(parsed.every((p) => p.failed === 1 && p.error === 'tick-failed')).toBe(true);
  const withFailures = `\uFEFF${stamp(5)} ${prepLine(5)}`;
  expect(parsePrepareTicks(withFailures)[0].failed).toBe(230);
  expect(Object.values(feed(failed.join('\n'), parsePrepareTicks, now).state.episodes)).toHaveLength(1);
});


import { MISS_BACKOFF_HOLD_ELIGIBILITY } from '../../../lib/enqueue-on-event.mjs';

const episodes = (r) => Object.values(r.state.episodes);
const drainFailures = () => failing().map((r) => ({ ...r, loop: 'drain-catchup' }));
const drainRecords = (outcome, summary) => parseDrainCatchupTicks(Array.from({ length: 8 }, (_, i) => drainLine(i * 10, 1, outcome, summary)).join('\n'));
const failureKinds = ['revalidation-aborted', 'enqueue-error', 'unconfirmed', 'merge-lock-held', 'live-state-unreadable', 'bornas-unreadable', 'unknown', 'invented-kind'];
const gateKinds = ['batching-deferred', 'prestage', 'branch-preparation', 'card-group-hold', 'card-grouped', 'enqueue-backoff', 'mq-same-head-failed', 'conflict', 'red-team-pending', 'sent-back', 'bornas-collision'];
const failureRows = [
  ...failureKinds.map((kind) => ['not-enqueued', `not enqueued: ${kind}: detail`]),
  ['not-enqueued', 'not enqueued: no enqueue outcome recorded'],
  ['not-enqueued', 'NOT enqueued: the fast drain claimed enqueued'],
  ...['error', 'timeout', 'refused'].map((outcome) => [outcome, 'failed: unknown']),
];
const gateRows = [
  ...gateKinds.map((kind) => ['not-enqueued', `not enqueued: ${kind}: detail`]),
  ['skipped', 'skipped: draft'], ['not-listed', 'not listed'],
  ['enqueued', 'enqueued (unverified: membership unreadable)'],
];
const neutralOther = ['no-op (lease held)', 'deferred: waits on #12 until 2026-11-24T13:00:00Z; enqueue not attempted', 'deferred: waits on ; enqueue not attempted', `deferred: waits on ${'work '.repeat(50)}`.slice(0, 200)];

it('T1 alarm stays open past 20 min while there is still no success', () => {
  let result = run(failing());
  for (const age of [20, 40, 90]) {
    result = run([], result.state, now + age * minute);
    expect(episodes(result)).toHaveLength(1);
    expect(episodes(result)[0].status).toBe('open');
  }
});

it('T2 failures every 20 minutes do not close the alarm between ticks', () => {
  const first = run(failing(4, 20));
  expect(episodes(first)).toHaveLength(1);
  expect(episodes(run([], first.state, now + 5 * minute))).toHaveLength(1);
});

it.each(failureRows)('T3 revalidation-aborted and other not-enqueued failures are not success: %s %s', (outcome, summary) => {
  expect(classifyDrainCatchupOutcome(outcome, summary)).toBe('failure');
  expect(episodes(run(drainRecords(outcome, summary)))).toHaveLength(1);
});

it.each(gateRows)('T4 gate decisions neither open nor close the alarm: %s %s', (outcome, summary) => {
  expect(classifyDrainCatchupOutcome(outcome, summary)).toBeNull();
  const records = drainRecords(outcome, summary);
  expect(records).toEqual([]);
  expect(episodes(run(records))).toHaveLength(0);
  expect(episodes(run(records, run(drainFailures()).state, now + 90 * minute))).toHaveLength(1);
});

it('T4 every drain miss kind has exactly one deliberate classification', () => {
  for (const kind of Object.keys(MISS_BACKOFF_HOLD_ELIGIBILITY)) {
    expect([...failureKinds, ...gateKinds].filter((k) => k === kind)).toHaveLength(1);
  }
});

const listingLine = (age, error = 'HTTP 504') => `[drain-daemon] ${new Date(now - age * minute).toISOString()} enqueue-on-event: catch-up could not list ready PRs (${error}) — retrying in 10 min`;
it('T5 a catch-up listing 504 counts as a failure and keeps the alarm open', () => {
  const records = parseDrainCatchupTicks(Array.from({ length: 8 }, (_, i) => listingLine(i * 10)).join('\n'));
  expect(records).toHaveLength(8);
  const first = run(records);
  expect(episodes(first)).toHaveLength(1);
  expect(episodes(first)[0]).toMatchObject({ subject: 'drain-catchup', measure: { dominantError: expect.stringContaining('HTTP 504') } });
  expect(episodes(run(parseDrainCatchupTicks(listingLine(-30)), first.state, now + 30 * minute))).toHaveLength(1);
});

it.each(['prepare', 'drain-catchup'])('T6 one source failing does not age out the other source evidence: %s', (active) => {
  let result = run([...failing(), ...drainFailures()]);
  expect(episodes(result)).toHaveLength(2);
  for (let age = 10; age <= 90; age += 10) {
    result = run([tick(-age, { loop: active })], result.state, now + age * minute);
    expect(episodes(result)).toHaveLength(2);
  }
});

it.each(['prepare', 'drain-catchup'])('T7 a real success closes the alarm only for its loop: %s', (loop) => {
  const first = run([...failing(), ...drainFailures()]);
  const success = loop === 'prepare' ? parsePrepareTicks(prepLine(0, { launched: [12], failures: [] })) : parseDrainCatchupTicks(drainLine(0, 0, 'enqueued', 'enqueued'));
  expect(episodes(run(success, first.state)).map((e) => e.subject)).toEqual([loop === 'prepare' ? 'drain-catchup' : 'prepare']);
});

it('T8 classifier: lease-held and deferred are neutral, every other other is a failure', () => {
  for (const summary of neutralOther) expect(classifyDrainCatchupOutcome('other', summary)).toBeNull();
  for (const summary of ['failed: unknown', 'no JSON result', 'no verdict for the PR', 'invented text']) {
    expect(classifyDrainCatchupOutcome('other', summary)).toBe('failure');
  }
  for (const outcome of ['error', 'timeout']) for (const summary of neutralOther) {
    expect(classifyDrainCatchupOutcome(outcome, summary)).toBe('failure');
  }
});

it.each(neutralOther.slice(0, 2))('T9 episodes: lease contention and deferred work neither open, close nor hide an alarm: %s', (summary) => {
  const records = drainRecords('other', summary);
  expect(episodes(run(records))).toHaveLength(0);
  expect(episodes(run(records, run(drainFailures()).state, now + 90 * minute))).toHaveLength(1);
  expect(episodes(run([...records, ...drainRecords('error', 'failed')]))).toHaveLength(1);
});

it('T10 listing parser ignores malformed and unrelated lines and caps its error', () => {
  const line = listingLine(0);
  for (const bad of [line.replace(new Date(now).toISOString(), ''), line.replace(new Date(now).toISOString(), '2026-99-99T99:99:99Z'), `another log quoted: ${line}`, '[drain-daemon] catch-up paused', '[drain-daemon] catch-up next round', '[drain-daemon] catch-up #12 — skipped: draft']) {
    expect(parseDrainCatchupTicks(bad)).toEqual([]);
  }
  const records = parseDrainCatchupTicks(listingLine(0, `HTTP 504 ${'x'.repeat(491)}`));
  expect(records).toHaveLength(1);
  expect(records[0].failed).toBe(1);
  expect(records[0].error).toContain('HTTP 504');
  expect(records[0].error.length).toBeLessThanOrEqual(160);
});

it('T11 records saved by the old classifier never close an alarm after a restart', () => {
  const saved = (s) => JSON.parse(JSON.stringify(s));
  const legacy = tick(0, { loop: 'drain-catchup', succeeded: 1, failed: 0 });
  const opened = run(drainFailures());
  const resumed = run([legacy], saved(opened.state));
  expect(episodes(resumed)).toHaveLength(1);
  expect(episodes(run([legacy], saved(run([]).state)))).toHaveLength(0);
  expect(episodes(run(drainFailures(), saved(run([legacy]).state)))).toHaveLength(0);
  const healed = run(parseDrainCatchupTicks(drainLine(-1, 0, 'enqueued', 'enqueued')), saved(resumed.state), now + minute);
  expect(episodes(healed)).toHaveLength(0);
  const replay = run([], saved(healed.state), now + 2 * minute);
  expect(replay.state.loopTicks.find((r) => r.at === now + minute)).toMatchObject({ outcome: 'enqueued' });
  expect(zeroSuccessVerdicts(saved(replay.state).loopTicks, { now: now + 2 * minute })[0]).toMatchObject({ recovered: true, breach: false });
});

it.each([false, true])('T12 a flapping alarm needs flapCloseAfter recovered results, unknown interruption: %s', (interrupt) => {
  const seed = run([]).state;
  seed.opens = { 'zero-success-alarm::prepare': [now - 3 * minute, now - 2 * minute, now - minute] };
  let result = run(failing(), seed);
  expect(episodes(result)[0].status).toBe('flapping');
  let time = now;
  for (let i = 1; i <= 12; i++) {
    if (interrupt && i === 7) {
      time += 90 * minute;
      result = run([], result.state, time);
      expect(episodes(result)[0].cleanStreak).toBe(6);
    }
    time += minute;
    result = run([tick(0, { at: time, succeeded: 1, failed: 0 })], result.state, time);
    expect(episodes(result)).toHaveLength(i < 12 ? 1 : 0);
    if (i < 12) expect(episodes(result)[0].cleanStreak).toBe(i);
  }
});
