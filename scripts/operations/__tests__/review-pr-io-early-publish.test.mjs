import { usePolicyFixture } from '../../conveyor/soak/policy-fixture.mjs';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, expect, vi } from 'vitest';
import { createReviewPrSinks } from '../review-pr-io.mjs';
import * as reviewIo from '../review-pr-io.mjs';
import { frozenWriteUpStore } from './helpers/frozen-writeup-store.mjs';
import { REVIEW_EFFECTS } from '../review-pr.mjs';
import { resolveLoopTimeoutMs } from '../review-job.mjs';

const head = 'a'.repeat(40);
const payload = { repo: 'o/n', pr: 7, to: 'accepted', actor: 'operator', bodyFile: 'verdict.md', reviewedHead: head };
const pending = { allowed: false, headSha: head, reason: 'required-checks-not-successful' };
const green = { allowed: true, headSha: head, reason: 'required-checks-successful' };
function fixture(overrides = {}) {
  let time = 0;
  const runNode = vi.fn(() => '{"ok":true}');
  const sleep = vi.fn(async ms => { time += ms; });
  const publishGate = vi.fn(() => pending);
  const readPublishHead = vi.fn(() => head);
  const root = overrides.root ?? mkdtempSync(join(tmpdir(), 'early-publish-'));
  const sinks = createReviewPrSinks({ root, runStore: frozenWriteUpStore(root, ['verdict.md']), env: { WE_REVIEW_START_EARLY: 'on', WE_REVIEW_START_AFTER: 'fast-checks', WE_REVIEW_CANCEL_ON_CI_RED: 'false',
    WE_REVIEW_START_EARLY_PUBLISH_WAIT_MS: '250', WE_REVIEW_START_EARLY_POLL_MS: '100', ...overrides.env },
    runNode, sleep, now: () => time, publishGate, readPublishHead, out: () => {},
    ...Object.fromEntries(Object.entries(overrides).filter(([key]) => key !== 'env')) });
  return { runNode, sleep, publishGate, readPublishHead,
    now: () => time, setTime: value => { time = value; },
    publish: (change = {}, options = {}) => sinks[REVIEW_EFFECTS.LABEL]({ ...payload, ...change },
      options === null ? undefined : { runId: 'early-publish', ...options }) };
}

describe('label swap stops at the job deadline (LABEL-SWAP-DEADLINE-GUARD)', () => {
  const isolated = usePolicyFixture(1795000000000);
  const reserve = 15 * 60_000;
  const cutoff = 5 * 60_000;
  const marker = 'effect deferred: job deadline near';
  const held = `review held: CI still pending on reviewed head; ${marker}`;
  function guarded(env = {}) {
    const postRedTeamCheckRun = vi.fn(async () => ({ ok: true }));
    const readPrState = vi.fn(() => ({ headRefOid: head, comments: [] }));
    const f = fixture({ root: isolated.root, env: { WE_REVIEW_LOOP_DEADLINE_AT: String(reserve + cutoff),
      WE_REVIEW_START_EARLY_PUBLISH_WAIT_MS: String(25 * 60_000),
      WE_REVIEW_START_EARLY_POLL_MS: '30000', ...env },
      postRedTeamCheckRun, labelProvider: { readPrState } });
    return { ...f, postRedTeamCheckRun, readPrState,
      publish: (change = {}, ctx = { index: 0 }) => f.publish({ redTeamOwed: true, ...change }, ctx) };
  }
  function noWrites(f) {
    expect(f.runNode).not.toHaveBeenCalled();
    expect(f.postRedTeamCheckRun).not.toHaveBeenCalled();
    expect(f.readPrState).not.toHaveBeenCalled();
  }

  it.each([60_000, 10 * 60_000, 15 * 60_000, 45 * 60_000, 60 * 60_000])(
    'publishes an early acceptance and still defers at the cutoff for a supported %sms job', async timeoutMs => {
      const startedAt = 1795000000000;
      const budget = resolveLoopTimeoutMs({ WE_REVIEW_JOB_TIMEOUT_MS: String(timeoutMs) });
      const env = { WE_REVIEW_LOOP_DEADLINE_AT: String(startedAt + budget),
        WE_REVIEW_LOOP_TIMEOUT_MS: String(budget) };
      const expectedCutoff = startedAt + budget - Math.min(reserve, budget / 3);
      const early = guarded(env);
      early.setTime(startedAt + 1000);
      early.publishGate.mockReturnValue(green);
      await expect(early.publish({ redTeamOwed: false })).resolves.toEqual({ ok: true });
      expect(early.runNode).toHaveBeenCalledOnce();
      expect(reviewIo.resolveLabelSwapCutoff(env)).toBe(expectedCutoff);
      const late = guarded(env);
      late.setTime(expectedCutoff);
      late.publishGate.mockReturnValue(green);
      await expect(late.publish()).rejects.toMatchObject({ notApplied: true, message: `${marker}: before publish checks` });
      noWrites(late);
      const waiting = guarded({ ...env, WE_REVIEW_START_EARLY_POLL_MS: String(Number.MAX_SAFE_INTEGER) });
      waiting.setTime(expectedCutoff - 1000);
      await expect(waiting.publish()).rejects.toMatchObject({ notApplied: true, message: held });
      expect(waiting.now()).toBe(expectedCutoff);
      noWrites(waiting);
    });

  it.each([undefined, '', '0', '-1', '59999', 'Infinity', 'NaN', '600000oops', ' 600000 ', 600000])(
    'keeps the legacy reserve for invalid or missing loop budget %s', value => {
      expect(reviewIo.resolveLabelSwapCutoff({ WE_REVIEW_LOOP_DEADLINE_AT: '1795000000000',
        WE_REVIEW_LOOP_TIMEOUT_MS: value })).toBe(1795000000000 - reserve);
    });

  it.each([
    ['1795000000000', 1795000000000 - reserve],
    ...[undefined, '', '0', '-5', '1.5', 'Infinity', 'NaN', '12abc', '99999999999999999999', ' 123 ', 123]
      .map(value => [value, null]),
  ])('T1 resolves only a positive safe integer deadline: %s', (value, expected) => {
    expect(reviewIo.resolveLabelSwapCutoff(value === undefined ? {} : { WE_REVIEW_LOOP_DEADLINE_AT: value })).toBe(expected);
  });
  it.each([reserve - 1, reserve])('T2 defers before reads and writes when cutoff <= now (%s)', deadline => {
    const f = guarded({ WE_REVIEW_LOOP_DEADLINE_AT: String(deadline) });
    f.publishGate.mockReturnValue(green);
    return expect(f.publish()).rejects.toMatchObject({ notApplied: true, message: `${marker}: before publish checks` })
      .then(() => {
        expect(f.readPublishHead).not.toHaveBeenCalled();
        expect(f.publishGate).not.toHaveBeenCalled();
        noWrites(f);
      });
  });
  it('T3 caps the pending CI wait at the job cutoff and writes nothing', async () => {
    const f = guarded();
    await expect(f.publish()).rejects.toMatchObject({ notApplied: true, message: held });
    expect(f.now()).toBe(cutoff);
    expect(f.sleep.mock.calls.map(([ms]) => ms)).toEqual(Array(10).fill(30000));
    noWrites(f);
  });
  it.each([
    ['late green', green, cutoff],
    ['slow CI read', green, 10 * 60_000],
    ['late verdict-dependent pending', { ...pending, affected: [{ name: 'review-gate', reason: 'pending' }] }, cutoff],
  ])('T3 defers %s before returning publishable', async (_name, result, returnedAt) => {
    const f = guarded();
    f.publishGate.mockImplementation(() => { f.setTime(returnedAt); return result; });
    await expect(f.publish()).rejects.toMatchObject({ notApplied: true, message: held });
    expect(f.publishGate).toHaveBeenCalledOnce();
    expect(f.sleep).not.toHaveBeenCalled();
    noWrites(f);
  });
  it.each(['entry', 'after CI', 'after sleep'])('T3 defers a slow head read at %s', async stage => {
    const f = guarded();
    if (stage !== 'entry') f.readPublishHead.mockReturnValueOnce(head);
    if (stage === 'after sleep') f.readPublishHead.mockReturnValueOnce(head);
    f.readPublishHead.mockImplementation(() => { f.setTime(Math.max(f.now(), cutoff)); return head; });
    if (stage === 'after CI') f.publishGate.mockReturnValue(green);
    await expect(f.publish()).rejects.toMatchObject({ notApplied: true, message: held });
    expect(f.publishGate).toHaveBeenCalledTimes(stage === 'entry' ? 0 : 1);
    noWrites(f);
  });
  it('T3 uses the deferral message when job cutoff ties the 25-minute wait', async () => {
    const f = guarded({ WE_REVIEW_LOOP_DEADLINE_AT: String(reserve + 25 * 60_000) });
    await expect(f.publish()).rejects.toMatchObject({ notApplied: true, message: held });
    expect(f.now()).toBe(25 * 60_000);
    noWrites(f);
  });
  it('keeps the exact legacy hold when the CI wait limit precedes the job cutoff', async () => {
    const f = guarded({ WE_REVIEW_START_EARLY_PUBLISH_WAIT_MS: '250', WE_REVIEW_START_EARLY_POLL_MS: '100' });
    await expect(f.publish()).rejects.toMatchObject({ notApplied: true, message: 'review held: CI still pending on reviewed head' });
    expect(f.sleep.mock.calls.map(([ms]) => ms)).toEqual([100, 100, 50]);
    noWrites(f);
  });
  it('T3 clips an oversized poll to the job cutoff', async () => {
    const f = guarded({ WE_REVIEW_START_EARLY_POLL_MS: String(Number.MAX_SAFE_INTEGER) });
    await expect(f.publish()).rejects.toMatchObject({ notApplied: true, message: held });
    expect(f.sleep.mock.calls).toEqual([[cutoff]]);
    noWrites(f);
  });
  it.each(['CI', 'head'])('T3 checks the cutoff after the cancel-only %s read', async read => {
    const f = guarded({ WE_REVIEW_START_EARLY: 'off', WE_REVIEW_START_AFTER: 'ci-green', WE_REVIEW_CANCEL_ON_CI_RED: 'true' });
    f.publishGate.mockImplementation(() => { if (read === 'CI') f.setTime(cutoff); return green; });
    if (read === 'head') {
      f.readPublishHead.mockReturnValueOnce(head)
        .mockImplementation(() => { f.setTime(cutoff); return head; });
    }
    await expect(f.publish()).rejects.toMatchObject({ notApplied: true, message: held });
    noWrites(f);
  });
  it.each([
    ['moved head', 'head', 'b'.repeat(40), 'review void: head moved or current head could not be read'],
    ['unreadable head', 'head', null, 'review void: head moved or current head could not be read'],
    ['moved CI head', 'CI', { ...green, headSha: 'b'.repeat(40) }, 'review void: head moved or CI became red'],
    ['red CI', 'CI', { ...pending, reason: 'ci-red' }, 'review held: CI red on reviewed head; CI-heal path'],
  ])('T3 preserves %s refusal precedence after the cutoff', async (_name, read, result, message) => {
    const f = guarded();
    const probe = read === 'head' ? f.readPublishHead : f.publishGate;
    probe.mockImplementation(() => { f.setTime(cutoff + 1); return result; });
    await expect(f.publish()).rejects.toMatchObject({ notApplied: true, message });
    noWrites(f);
  });
  it.each([
    ['unpinned non-accepted', { reviewedHead: null, to: 'changes-requested' }, { index: 0 }],
    ['pinned non-accepted', { to: 'changes-requested' }, { index: 0 }],
    ['later effect', {}, { index: 1 }],
    ['no index', {}, {}],
  ])('T4 preserves publication after cutoff for %s', async (_name, change, ctx) => {
    const f = guarded({ WE_REVIEW_LOOP_DEADLINE_AT: String(reserve) });
    f.publishGate.mockReturnValue(green);
    await expect(f.publish({ redTeamOwed: false, ...change }, ctx)).resolves.toEqual({ ok: true });
    expect(f.runNode).toHaveBeenCalledOnce();
  });
  it('T4 preserves the missing-context staging refusal without a deadline marker', async () => {
    const f = guarded({ WE_REVIEW_LOOP_DEADLINE_AT: String(reserve) });
    f.publishGate.mockReturnValue(green);
    await expect(f.publish({ redTeamOwed: false }, null)).rejects.toThrow('needs a valid run id');
    expect(f.publishGate).toHaveBeenCalledOnce();
    noWrites(f);
  });
});

describe('early accepted verdict publication requires strict head CI', () => {
  it('preserves a resumed CI hold after timing settings change, then publishes only on green CI', async () => {
    const env = { WE_REVIEW_START_EARLY: 'on', WE_REVIEW_START_AFTER: 'fast-checks',
      WE_REVIEW_CANCEL_ON_CI_RED: 'true' };
    const first = fixture({ env });
    await expect(first.publish()).rejects.toMatchObject({ notApplied: true, message: 'review held: CI still pending on reviewed head' });
    expect(first.runNode).not.toHaveBeenCalled();
    const resumed = fixture({ env: { ...env, WE_REVIEW_START_EARLY: 'off', WE_REVIEW_START_AFTER: 'ci-green',
      WE_REVIEW_START_BEFORE_CI: 'true', WE_REVIEW_CANCEL_ON_CI_RED: 'false' } });
    await expect(resumed.publish({}, { requireCiGate: true })).rejects.toMatchObject({
      notApplied: true, message: 'review held: CI still pending on reviewed head' });
    expect(resumed.runNode).not.toHaveBeenCalled();
    resumed.publishGate.mockReturnValue(green);
    await expect(resumed.publish({}, { requireCiGate: true })).resolves.toEqual({ ok: true });
    expect(resumed.runNode).toHaveBeenCalledOnce();
    for (const [args] of resumed.publishGate.mock.calls) expect(args.policy)
      .toMatchObject({ startEarly: 'off', startAfter: 'ci-green', startBeforeCi: false });
  });
  it.each([
    ['red', { ...pending, reason: 'ci-red' }, 'review held: CI red on reviewed head; CI-heal path'],
    ['moved', { ...green, headSha: 'b'.repeat(40) }, 'review void: head moved or CI became red'],
    ['unreadable', undefined, 'review held: CI still pending on reviewed head'],
  ])('preserves the %s CI refusal on a forced resume gate with cancellation disabled', async (_state, ci, message) => {
    const f = fixture({ env: { WE_REVIEW_START_EARLY: 'off', WE_REVIEW_START_AFTER: 'ci-green', WE_REVIEW_CANCEL_ON_CI_RED: 'false' } });
    f.publishGate.mockReturnValue(ci);
    await expect(f.publish({}, { requireCiGate: true })).rejects.toMatchObject({ notApplied: true, message });
    expect(f.runNode).not.toHaveBeenCalled();
  });
  describe.each(['off', 'shadow'])('push-mode publication with startEarly=%s', startEarly => {
    const env = { WE_REVIEW_START_EARLY: startEarly, WE_REVIEW_START_AFTER: 'push', WE_REVIEW_CANCEL_ON_CI_RED: 'true' };
    it('waits for pending CI to become green before publishing', async () => {
      const f = fixture({ env });
      f.publishGate.mockReturnValueOnce(pending).mockReturnValue(green);
      await expect(f.publish()).resolves.toEqual({ ok: true });
      expect(f.sleep).toHaveBeenCalledWith(100);
      expect(f.publishGate).toHaveBeenCalledTimes(2);
      for (const [args] of f.publishGate.mock.calls) expect(args.policy)
        .toMatchObject({ startAfter: 'ci-green', startEarly: 'off', startBeforeCi: false });
      expect(f.runNode).toHaveBeenCalledTimes(1);
    });
    it('holds publication when CI remains pending through the deadline', async () => {
      const f = fixture({ env });
      await expect(f.publish()).rejects.toMatchObject({ notApplied: true, message: 'review held: CI still pending on reviewed head' });
      expect(f.sleep.mock.calls.map(([ms]) => ms)).toEqual([100, 100, 50]);
      expect(f.runNode).not.toHaveBeenCalled();
    });
    it('refuses red CI without publishing or waiting', async () => {
      const f = fixture({ env });
      f.publishGate.mockReturnValue({ ...pending, reason: 'ci-red' });
      await expect(f.publish()).rejects.toMatchObject({ notApplied: true });
      expect(f.sleep).not.toHaveBeenCalled();
      expect(f.runNode).not.toHaveBeenCalled();
    });
  });
  it('waits for pending CI to become green before publishing, with strict policy on every probe', async () => {
    const f = fixture({ env: { WE_REVIEW_START_BEFORE_CI: 'true', WE_REVIEW_START_AFTER: 'push' } });
    f.publishGate.mockReturnValueOnce(pending).mockReturnValue(green);
    f.sleep.mockImplementationOnce(async () => { expect(f.runNode).not.toHaveBeenCalled(); });
    await expect(f.publish()).resolves.toEqual({ ok: true });
    expect(f.sleep).toHaveBeenCalledWith(100);
    expect(f.publishGate).toHaveBeenCalledTimes(2);
    for (const [args] of f.publishGate.mock.calls) expect(args).toMatchObject({ expectedHead: head,
      policy: { startEarly: 'off', startAfter: 'ci-green', startBeforeCi: false } });
    expect(f.readPublishHead.mock.calls.length).toBeGreaterThanOrEqual(3);
    expect(f.runNode).toHaveBeenCalledTimes(1);
  });
  it.each(['pending', 'missing', 'unreadable', 'throw', 'unpinned-green'])('holds %s CI at the bounded timeout with no publication', async state => {
    const f = fixture();
    if (state === 'throw') f.publishGate.mockImplementation(() => { throw new Error('offline'); });
    else f.publishGate.mockReturnValue(state === 'unpinned-green' ? { allowed: true } : { ...pending,
      reason: state === 'unreadable' ? 'unreadable-ci' : pending.reason, affected: [{ name: 'test', reason: state }] });
    await expect(f.publish()).rejects.toMatchObject({ notApplied: true, message: 'review held: CI still pending on reviewed head' });
    expect(f.sleep.mock.calls.map(([ms]) => ms)).toEqual([100, 100, 50]);
    expect(f.runNode).not.toHaveBeenCalled();
  });
  it('routes red CI to the CI-heal path without waiting or publishing', async () => {
    const f = fixture();
    f.publishGate.mockReturnValue({ ...pending, reason: 'ci-red' });
    await expect(f.publish()).rejects.toMatchObject({ notApplied: true, message: 'review held: CI red on reviewed head; CI-heal path' });
    expect(f.sleep).not.toHaveBeenCalled();
    expect(f.runNode).not.toHaveBeenCalled();
  });
  it('holds red CI discovered after waiting without publishing', async () => {
    const f = fixture();
    f.publishGate.mockReturnValueOnce(pending).mockReturnValue({ ...pending, reason: 'ci-red' });
    await expect(f.publish()).rejects.toMatchObject({ notApplied: true, message: 'review held: CI red on reviewed head; CI-heal path' });
    expect(f.sleep).toHaveBeenCalledTimes(1);
    expect(f.runNode).not.toHaveBeenCalled();
  });
  it('clips an oversized poll interval to the remaining wait and holds instead of publishing', async () => {
    const f = fixture({ env: { WE_REVIEW_START_EARLY_POLL_MS: String(Number.MAX_SAFE_INTEGER) } });
    await expect(f.publish()).rejects.toMatchObject({ notApplied: true, message: 'review held: CI still pending on reviewed head' });
    expect(f.sleep.mock.calls).toEqual([[250]]);
    expect(f.runNode).not.toHaveBeenCalled();
  });
  it.each(['off', 'shadow'])('preserves accepted publication with cancelOnCiRed off in %s mode', async startEarly => {
    const f = fixture({ env: { WE_REVIEW_START_EARLY: startEarly } });
    await expect(f.publish()).resolves.toEqual({ ok: true });
    expect(f.publishGate).not.toHaveBeenCalled();
    expect(f.sleep).not.toHaveBeenCalled();
  });
  it('preserves changes publication even with early start on and CI pending', async () => {
    const f = fixture();
    await expect(f.publish({ to: 'changes' })).resolves.toEqual({ ok: true });
    expect(f.publishGate).not.toHaveBeenCalled();
    expect(f.sleep).not.toHaveBeenCalled();
  });
  it('voids a head that moves during the wait before another CI probe or publication', async () => {
    const f = fixture();
    f.readPublishHead.mockReturnValueOnce(head).mockReturnValueOnce(head).mockReturnValue('b'.repeat(40));
    await expect(f.publish()).rejects.toMatchObject({ notApplied: true, message: 'review void: head moved or current head could not be read' });
    expect(f.sleep).toHaveBeenCalledTimes(1);
    expect(f.publishGate).toHaveBeenCalledTimes(1);
    expect(f.runNode).not.toHaveBeenCalled();
  });
  it('rechecks the live head after a green probe before publishing', async () => {
    const f = fixture();
    f.publishGate.mockReturnValue(green);
    f.readPublishHead.mockReturnValueOnce(head).mockReturnValue('b'.repeat(40));
    await expect(f.publish()).rejects.toMatchObject({ notApplied: true });
    expect(f.runNode).not.toHaveBeenCalled();
  });
});
