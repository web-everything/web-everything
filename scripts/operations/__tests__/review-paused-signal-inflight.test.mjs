// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, statSync, utimesSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { pausedReviewSignal, readReviewRuns, runMergeWatchSignals } from '../../conveyor/pass-daemons/pr-merge-watch-signals.mjs';
import { resolveMergeWatchSettings, runMergeWatch } from '../../conveyor/pass-daemons/pr-merge-watch-pass.mjs';
import { createFileRunStore } from '../run-store.mjs';
import { reviewSignalRun } from '../__fixtures__/review-signal-run.mjs';

// Unrelated daemon paths must never discover host state or execute external IO.
const forbidden = () => { throw Error('fixture requires injected IO'); };
vi.mock('../run-store.mjs', async importOriginal => ({ ...await importOriginal(),
  sharedRunsDir: () => { throw Error('inject runs dir'); } }));
vi.mock('../../../skills-src/conveyor/daemon-log.mjs', () => ({ defaultLogDirs: () => { throw Error('inject logs'); } }));
vi.mock('../../conveyor/pass-daemons/pr-ready-stuck.mjs', () => ({ runReadyStuck: () => { throw Error('unexpected ready-stuck'); } }));
vi.mock('../../conveyor/stuck-trace.mjs', () => ({ enqueueStuckTrace: () => { throw Error('unexpected enqueue'); }, TRACE_TRIGGERS: [] }));
vi.mock('../pr-sweep-core.mjs', () => ({ humanReviewHold: () => { throw Error('unexpected hold read'); } }));
vi.mock('../../lib/daemon-events.mjs', () => ({ appendDaemonEvent: () => { throw Error('inject event sink'); } }));
vi.mock('../handoff-home.mjs', () => ({ handoffHome: () => { throw Error('inject state dir'); } }));
vi.mock('../coroner-pr-postmortem.mjs', () => ({
  atomicJson: () => { throw Error('unexpected state write'); },
  readOptionalJson: () => { throw Error('unexpected state read'); },
  ghJson: () => { throw Error('inject gh'); }, repoFilenameKey: () => { throw Error('unexpected repo path'); },
}));
vi.mock('../../conveyor/pr-comments-list.mjs', () => ({ defaultListPrComments: () => { throw Error('unexpected comment read'); } }));
vi.mock('../../conveyor/pass-daemons/pr-postmortem-pass.mjs', () => ({ listOpenPrs: () => { throw Error('unexpected PR listing'); } }));

const repo = 'example/widgets', head = 'a'.repeat(40), pr = 7;
const minute = 60_000, now = Date.UTC(2026, 11, 12, 8), horizon = 24 * 60 * minute;
const cause = 'prevention-outstanding: 1 guard owed';
const config = { noProgressMinutes: 10 ** 9, noProgressDraftMinutes: 10 ** 9, ciJobOverdueFactor: 3 };
const parked = (id, extra = {}) => ({ id, repo, pr, head, verdict: 'prevention-outstanding', recorded: false,
  open: false, at: now - 100 * minute, reason: cause, ...extra });
const open = (age = 5 * minute, extra = {}) => parked('open', { verdict: null, open: true, at: now - age, reason: 'no verdict', ...extra });
const three = row => [row, parked('r2'), parked('r1')];
const options = extra => ({ head, labels: [], now, ...extra });
const read = args => {
  if (args[1].includes('/timeline?')) return [];
  if (args[1].includes('/check-runs?')) return { check_runs: [] };
  if (args[1] === `repos/${repo}/commits/${head}`) return { sha: head, commit: { committer: { date: new Date(now - minute).toISOString() } } };
  throw Error('unexpected read');
};
function harness(runs, overrides = {}) {
  const sent = [], receipt = {}, failure = vi.fn(), save = vi.fn();
  const run = () => runMergeWatchSignals({ repo, pr: { number: pr, headRefOid: head, isDraft: false, labels: [] },
    receipt, now, config, read, send: async event => { sent.push(event); }, save, failure,
    signalLogs: () => [''], reviewRuns: () => runs, ...overrides });
  return { run, sent, receipt, failure, save };
}
function expectReason(reason, expected) {
  expect(reason).toBe(expected);
  expect(reason.length).toBeGreaterThan(0);
  expect(reason.length).toBeLessThanOrEqual(240);
  expect(reason).not.toMatch(/[\p{Cc}\p{Cf}]/u);
  expect(reason).not.toMatch(/[\s:]$/u);
}
let root;
beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'paused-inflight-')); });
afterEach(() => { rmSync(root, { recursive: true, force: true }); });
function record(id, extra = {}, at = now - minute) {
  const file = join(root, `review-pr-${id}.json`);
  writeFileSync(file, JSON.stringify({ id, input: { repo, pr }, findings: { read: { headRefOid: head } },
    verdict: null, pending: null, ...extra }));
  utimesSync(file, at / 1000, at / 1000);
  return statSync(file).mtimeMs;
}
function engineRecord(stage, id = stage, at = now - minute) {
  const run = reviewSignalRun({ id: `review-pr-${id}`, repo, pr, head, stage });
  createFileRunStore(root).write(run);
  utimesSync(join(root, `${run.id}.json`), at / 1000, at / 1000);
  return run;
}
function resolveSettings(value, env = {}, platform) {
  const dir = join(root, 'settings');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'pr-merge-watch.json'), JSON.stringify({ prMergeWatch: value === undefined ? {} : { reviewRunInflightMinutes: value } }));
  const platformPath = join(root, 'platform.json');
  if (platform !== undefined) writeFileSync(platformPath, JSON.stringify({ prMergeWatch: { reviewRunInflightMinutes: platform } }));
  const log = vi.fn();
  const valueResolved = resolveMergeWatchSettings({ log, env: { WE_PLATFORM_PREFERENCES_FILE: platformPath, ...env }, settingsFiles: { dir, legacyPath: null } });
  return { config: valueResolved, log };
}

describe('paused-review in-flight signal', () => {
  it('T1 an in-flight third run does not reach the cap', async () => {
    const h = harness(three(open()));
    await h.run();
    expect(h.sent).toEqual([]);
    expect(h.failure).not.toHaveBeenCalled();
    expect(h.save).not.toHaveBeenCalled();
  });
  it('T2 an open run last written 91 minutes ago counts', async () => {
    const h = harness(three(open(91 * minute)));
    await h.run();
    expect(h.sent).toHaveLength(1);
    expect(h.sent[0]).toMatchObject({ kind: 'review-paused-no-verdict', detail: { head, runs: 3 } });
    expect(h.failure).not.toHaveBeenCalled();
  });
  it('T3a uses the newest counted run that states a cause', async () => {
    const h = harness(three(open(91 * minute)));
    await h.run();
    expectReason(h.sent[0].detail.reason, cause);
  });
  it('T3b falls back when no counted run states a cause', async () => {
    const h = harness([parked('r3', { reason: 'no verdict' }), parked('r2', { reason: '' }), parked('r1', { reason: '\u0007\t\u200b' })]);
    await h.run();
    expectReason(h.sent[0].detail.reason, 'no verdict on 3 runs');
  });
  it.each([
    ['older cause', [':'.repeat(240) + 'cause', 'no verdict' + ':'.repeat(230) + 'abc', cause], cause],
    ['fallback', [':'.repeat(240) + 'cause', 42, 'no verdict:'], 'no verdict on 3 runs'],
  ])('T3c checks each candidate after cutting: %s, direct and injected', async (_name, reasons, expected) => {
    const runs = reasons.map((reason, i) => parked(`r${i}`, { reason }));
    expectReason(pausedReviewSignal(runs, options()).reason, expected);
    const h = harness(runs);
    await h.run();
    expectReason(h.sent[0].detail.reason, expected);
  });
  it('T4 reads open state and the last-write mtime, including an empty verdict string', () => {
    const records = [
      ['running', {}, true],
      ['parked', { pending: { kind: 'confirm', step: 'review', stepIndex: 1, asks: 'guard owed' } }, false],
      ['accepted', { verdict: { verdict: 'accept' } }, false],
      ['empty', { verdict: { verdict: '' } }, false],
    ];
    const times = new Map(records.map(([id, data], i) => [id, record(id, data, now - (i + 1) * minute)]));
    const rows = readReviewRuns({ dir: root, now });
    expect(rows).toHaveLength(4);
    for (const [id, , expectedOpen] of records) {
      const row = rows.find(r => r.id === id);
      expect(row.open).toBe(expectedOpen);
      expect(Number.isFinite(row.at)).toBe(true);
      expect(row.at).toBe(times.get(id));
    }
    expect(rows.map(r => r.id)).toEqual(records.map(([id]) => id));
  });
  it.each(['judge', 'judgeAdvisory', 'judgeSecurity', 'mandatoryReferrals', 'running'])(
    'T4c persists an engine %s run as open and preserves the alert receipt until it ages out', async stage => {
      engineRecord('finished', 'r1');
      engineRecord('finished', 'r2');
      const run = engineRecord(stage);
      expect(run.verdict).toBeNull();
      if (stage !== 'running') expect(run.pending).toMatchObject({
        kind: stage === 'mandatoryReferrals' ? 'effect' : 'judge', step: stage,
      });
      const rows = readReviewRuns({ dir: root, now });
      expect(rows.find(row => row.id === run.id)?.open).toBe(true);
      expect(pausedReviewSignal(rows, options())).toBeNull();
      let stamp = now;
      const h = harness([], { reviewRuns: () => readReviewRuns({ dir: root, now: stamp }) });
      await h.run();
      expect(h.sent).toEqual([]);
      expect(h.receipt).toEqual({});
      expect(h.save).not.toHaveBeenCalled();
      // A juror timeout leaves the same pending record; age, not pending kind, retires it.
      stamp += 91 * minute;
      const aged = harness([], { now: stamp, receipt: h.receipt,
        reviewRuns: () => readReviewRuns({ dir: root, now: stamp }) });
      await aged.run();
      await aged.run();
      expect(aged.sent).toHaveLength(1);
      expect(aged.sent[0]).toMatchObject({ kind: 'review-paused-no-verdict', detail: { head, runs: 3 } });
      expect(aged.save).toHaveBeenCalledTimes(1);
      expect(h.failure).not.toHaveBeenCalled();
      expect(aged.failure).not.toHaveBeenCalled();
    });
  it('T4d counts a fresh engine confirmation as parked', async () => {
    engineRecord('finished', 'r1');
    engineRecord('finished', 'r2');
    const run = engineRecord('confirm');
    expect(run.pending.kind).toBe('confirm');
    const rows = readReviewRuns({ dir: root, now });
    expect(rows.find(row => row.id === run.id)?.open).toBe(false);
    const h = harness(rows);
    await h.run();
    expect(h.sent).toHaveLength(1);
    expect(h.failure).not.toHaveBeenCalled();
  });
  it.each([
    ['control-only ask', null, '\u0007 \t', 'no verdict'],
    ['empty verdict', '', undefined, 'no verdict'],
    ['verdict colon', 'x:', undefined, 'x'],
    ['ask colon', 'x', 'see:', 'x: see'],
    ['colon at cut boundary', 'x', 'a'.repeat(236) + ':tail', 'x: ' + 'a'.repeat(236)],
    ['colon-only ask', 'x', ':'.repeat(300), 'x'],
  ])('T4b cleans reason counterexample: %s', (_name, verdict, asks, expected) => {
    record('reason', { verdict: verdict === null ? null : { verdict }, pending: asks === undefined ? null : { asks } });
    expectReason(readReviewRuns({ dir: root, now })[0].reason, expected);
  });
  it.each([[10, 15, 1], [120, 100, 0]])('T5 resolves tool window %i and uses it for an open run aged %i minutes', async (window, age, events) => {
    const resolved = resolveSettings(window);
    expect(resolved.config.reviewRunInflightMinutes).toBe(window);
    expect(resolved.log).toHaveBeenCalledWith(expect.stringContaining(`reviewRunInflightMinutes=${window} (tool)`));
    const h = harness(three(open(age * minute)), { config: { ...config, ...resolved.config } });
    await h.run();
    expect(h.sent).toHaveLength(events);
    expect(h.failure).not.toHaveBeenCalled();
  });
  it('T5 resolves environment and standard windows with provenance', () => {
    const standard = resolveSettings(undefined);
    expect(standard.config.reviewRunInflightMinutes).toBe(90);
    expect(standard.log).toHaveBeenCalledWith(expect.stringContaining('reviewRunInflightMinutes=90 (standard)'));
    const env = resolveSettings(120, { WE_PR_MERGE_WATCH_REVIEW_RUN_INFLIGHT_MINUTES: '10' });
    expect(env.config.reviewRunInflightMinutes).toBe(10);
    expect(env.log).toHaveBeenCalledWith(expect.stringContaining('reviewRunInflightMinutes=10 (env)'));
  });
  it('T6 reports only counted runs and skips an in-flight cause', async () => {
    const h = harness([open(5 * minute, { reason: 'in-flight cause' }), parked('r3'), parked('r2'), parked('r1')]);
    await h.run();
    expect(h.sent).toHaveLength(1);
    expect(h.sent[0].detail.runs).toBe(3);
    expectReason(h.sent[0].detail.reason, cause);
  });
  it('T7 checks recorded decisive verdicts even on excluded in-flight rows', async () => {
    const h = harness([open(5 * minute, { recorded: true, verdict: 'accept' }), parked('r3'), parked('r2'), parked('r1')]);
    await h.run();
    expect(h.sent).toEqual([]);
    expect(h.failure).not.toHaveBeenCalled();
  });
  it.each(['review:human', 'review:accepted'])('T8 suppresses the signal for %s', async name => {
    const h = harness(three(parked('r3')), { pr: { number: pr, headRefOid: head, labels: [{ name }] } });
    await h.run();
    expect(h.sent).toEqual([]);
    expect(h.failure).not.toHaveBeenCalled();
  });
  it('T9 unreadable runs fail closed without saving a receipt', async () => {
    const h = harness([], { reviewRuns: () => { throw Error('unreadable runs'); } });
    await h.run();
    expect(h.sent).toEqual([]);
    expect(h.save).not.toHaveBeenCalled();
    expect(h.failure).toHaveBeenCalledTimes(1);
  });
  it('T10 leaves the receipt untouched in flight, then publishes once on the same head with the unchanged key', async () => {
    const runs = three(open());
    const h = harness(runs);
    await h.run();
    expect(h.sent).toEqual([]);
    expect(h.receipt).toEqual({});
    runs[0] = parked('finished');
    await h.run();
    await h.run();
    expect(h.sent).toHaveLength(1);
    const key = `loop:${createHash('sha256').update(`review-paused:${head}`).digest('hex')}`;
    expect(h.receipt).toEqual({ signals: { [key]: true } });
    expect(h.save).toHaveBeenCalledTimes(1);
  });
  it.each([[90 * minute, 1], [90 * minute - 1, 0]])('T11 strict window boundary at age %i ms', async (age, events) => {
    const h = harness(three(open(age)));
    await h.run();
    expect(h.sent).toHaveLength(events);
    expect(h.failure).not.toHaveBeenCalled();
  });
  it.each([0, -1, 'x', 1440])('T12 rejects invalid tool window %j and logs lower-layer provenance', value => {
    const resolved = resolveSettings(value, {}, 120);
    expect(resolved.config.reviewRunInflightMinutes).toBe(120);
    expect(resolved.log).toHaveBeenCalledWith(expect.stringContaining('reviewRunInflightMinutes=120 (platform)'));
    expect(resolved.log).toHaveBeenCalledWith(expect.stringContaining('ignored invalid: tool.reviewRunInflightMinutes='));
  });
  it.each(['0', '-1', 'x', '1440', 'Infinity'])('T12 rejects invalid environment window %s and logs rejection', value => {
    const resolved = resolveSettings(120, { WE_PR_MERGE_WATCH_REVIEW_RUN_INFLIGHT_MINUTES: value });
    expect(resolved.config.reviewRunInflightMinutes).toBe(120);
    expect(resolved.log).toHaveBeenCalledWith(expect.stringContaining('reviewRunInflightMinutes=120 (tool)'));
    expect(resolved.log).toHaveBeenCalledWith(expect.stringContaining('ignored invalid: env.reviewRunInflightMinutes='));
  });
  it('T12 ignores an object window before validation and retains lower-layer provenance', () => {
    const resolved = resolveSettings({}, {}, 120);
    expect(resolved.config.reviewRunInflightMinutes).toBe(120);
    expect(resolved.log).toHaveBeenCalledWith(expect.stringContaining('reviewRunInflightMinutes=120 (platform)'));
  });
  it('T12 rejects explicit settings with a zero window before any IO', async () => {
    await expect(runMergeWatch({ repos: [repo], now: new Date(now).toISOString(), stateDir: root,
      settings: { reviewRunInflightMinutes: 0 }, gh: forbidden, emitEvent: forbidden, enqueue: forbidden,
      log: forbidden, signalLogs: forbidden })).rejects.toThrow(/invalid/);
  });
  it.each([NaN, 0, horizon])('T12 invalid window %s throws and the caller fails closed', async inflightMs => {
    const runs = three(parked('r3'));
    expect(() => pausedReviewSignal(runs, options({ inflightMs }))).toThrow();
    const h = harness(runs, { config: { ...config, reviewRunInflightMinutes: inflightMs / minute } });
    await h.run();
    expect(h.sent).toEqual([]);
    expect(h.save).not.toHaveBeenCalled();
    expect(h.failure).toHaveBeenCalledTimes(1);
  });
  it.each([undefined, NaN, Infinity])('T12 invalid now %s with an open row throws and the caller fails closed', async stamp => {
    const runs = three(open());
    expect(() => pausedReviewSignal(runs, options({ now: stamp }))).toThrow();
    // Make commit evidence unavailable to isolate the paused path from unrelated time signals.
    const h = harness(runs, { now: stamp, read: args => args[1].includes('/check-runs?') ? { check_runs: [] } : forbidden() });
    await h.run();
    expect(h.sent).toEqual([]);
    expect(h.save).not.toHaveBeenCalled();
    expect(h.failure).toHaveBeenCalledTimes(2);
  });
  it.each([undefined, NaN, Infinity])('T12 non-finite open mtime %s throws and the caller fails closed', async at => {
    const runs = three(open(minute, { at }));
    expect(() => pausedReviewSignal(runs, options())).toThrow();
    const h = harness(runs);
    await h.run();
    expect(h.sent).toEqual([]);
    expect(h.failure).toHaveBeenCalledTimes(1);
  });
  it('T12 validates every open row, including a later row with an invalid mtime', async () => {
    const runs = [open(), open(minute, { id: 'older', at: NaN }), parked('r1')];
    expect(() => pausedReviewSignal(runs, options())).toThrow();
    const h = harness(runs);
    await h.run();
    expect(h.sent).toEqual([]);
    expect(h.failure).toHaveBeenCalledTimes(1);
  });
  it('T13 counts a 23-hour open run but excludes a future-written run', () => {
    expect(pausedReviewSignal(three(open(23 * 60 * minute)), options())).toMatchObject({ runs: 3 });
    expect(pausedReviewSignal(three(open(-minute)), options())).toBeNull();
  });
  it('T13 excludes a 25-hour-old record file from the read horizon', () => {
    record('too-old', {}, now - 25 * 60 * minute);
    record('within-horizon', {}, now - 23 * 60 * minute);
    expect(readReviewRuns({ dir: root, now }).map(r => r.id)).toEqual(['within-horizon']);
  });
});
