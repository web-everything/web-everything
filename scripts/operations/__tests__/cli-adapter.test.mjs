import { describe, expect, it, vi } from 'vitest';
import { createDefaultJudge, driveRun, outcomePayload, renderOutcome } from '../cli-adapter.mjs';
import { REVIEW_EFFECTS, reviewPrOperation } from '../review-pr.mjs';
import { classifyReviewLoopOutcome } from '../review-job.mjs';
import { advance, startRun } from '../engine.mjs';
import { notApplied, retryableWarning } from '../effect-executor.mjs';
import { createRegistry, op } from '../registry.mjs';
import { createMemoryRunStore, isRunRecordTerminal } from '../run-store.mjs';
import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { judgeSpawn } from '../../lib/judge-spawn.mjs';
import { judge as judgeStep, effect } from '../step-kinds.mjs';

function fixture(prefix = []) {
  const registry = createRegistry();
  registry.register(op('guard-refusal', {
    go: effect({ effects: () => [...prefix, { type: 'guard.clear' }, { type: 'note.write' }] }),
    later: effect({ effects: () => [{ type: 'note.write' }] }),
  }));
  const store = createMemoryRunStore();
  const run = startRun({ op: 'guard-refusal', id: 'run-guard', registry });
  store.write(run);
  return { registry, store, run };
}

describe('effect-warning output', () => {
  it('stops on an idempotent warning and resumes publication from a serialized pending run', async () => {
    const context = fixture([{ type: 'publish', idempotent: true }]);
    const publish = vi.fn(async () => retryableWarning({ warning: 'Publication needs retry' }));
    const guard = vi.fn();
    const note = vi.fn();
    const sinks = { publish, 'guard.clear': guard, 'note.write': note };
    const first = await driveRun({ ...context, sinks });
    expect(first).toMatchObject({ stopped: 'effect-warning', warning: 'Publication needs retry', error: null });
    expect(first.run.effects.map(e => e.status)).toEqual(['pending', 'declared', 'declared']);
    expect(guard).not.toHaveBeenCalled();
    expect(note).not.toHaveBeenCalled();
    const persisted = JSON.parse(JSON.stringify(context.store.read(context.run.id)));
    context.store.write(persisted);
    publish.mockImplementation(async () => ({ pushed: true }));
    const second = await driveRun({ ...context, run: persisted, sinks });
    expect(second.stopped).toBe('complete');
    expect(second.run.effects[0]).toMatchObject({ status: 'applied', attempts: 2 });
    expect(publish).toHaveBeenCalledTimes(2);
    expect(guard).toHaveBeenCalledTimes(1);
  });

  it('redacts credentials in persisted warning payloads and JSON and text rendering', () => {
    const { run } = fixture();
    const warning = 'Retry publication: GH_TOKEN=fixture-secret-value';
    const outcome = { run: { ...run, effects: [{ key: 'warning#0', status: 'pending', result: { warning } }] },
      stopped: 'effect-warning', warning, error: null, applied: [] };
    const payload = outcomePayload(outcome);
    expect(payload.warning).toContain('Retry publication');
    expect(payload.warning).not.toContain('fixture-secret-value');
    const json = renderOutcome({ outcome, json: true });
    expect(json.code).toBe(0);
    expect(JSON.parse(json.lines[0])).toEqual(payload);
    const text = renderOutcome({ outcome });
    expect(text.code).toBe(0);
    expect(text.lines.join('\n')).toContain('WARNING: Retry publication');
    expect(text.lines.join('\n')).toContain(`--resume=${run.id}`);
    expect(text.lines.join('\n')).not.toContain('fixture-secret-value');
  });

  it('uses Effect needs retry when an effect-warning payload has no persisted warning', () => {
    expect(outcomePayload({ run: fixture().run, stopped: 'effect-warning' }).warning).toBe('Effect needs retry');
  });
});

describe('driveRun permanent guard refusal', () => {
  it('settles the first drive as terminal and never retries the refused sink on a later drive', async () => {
    const context = fixture();
    const guard = vi.fn(async () => { throw notApplied('guard: SELF-CLEAR REFUSED — author cannot clear'); });
    const note = vi.fn();
    const sinks = { 'guard.clear': guard, 'note.write': note };

    const first = await driveRun({ ...context, sinks });
    expect(first.stopped).toBe('effect-refused');
    expect(first.error?.message).toBe('guard: SELF-CLEAR REFUSED — author cannot clear');
    expect(first.run.pending).toBeNull();
    expect(first.run.outcome).toBe('refused');
    expect(isRunRecordTerminal(first.run)).toBe(true);
    expect(context.store.read(context.run.id)).toEqual(first.run);
    expect(first.run.effects.map((entry) => entry.status)).toEqual(['refused', 'declared']);

    const second = await driveRun({ ...context, run: context.store.read(context.run.id), sinks });
    expect(second.stopped).toBe('effect-refused');
    expect(second.error?.message).toBe(first.error.message);
    expect(second.run).toEqual(first.run);
    expect(guard).toHaveBeenCalledTimes(1);
    expect(note).not.toHaveBeenCalled();
  });

  it('settles a persisted pending refusal without retrying its sink', async () => {
    const context = fixture();
    const pending = advance(context.run, { registry: context.registry });
    const run = { ...pending, effects: pending.effects.map((entry, index) => index === 0
      ? { ...entry, status: 'refused', attempts: 1, error: 'guard: SELF-CLEAR REFUSED — author cannot clear' }
      : entry) };
    context.store.write(run);
    const guard = vi.fn();
    const note = vi.fn();
    const result = await driveRun({ ...context, run, sinks: { 'guard.clear': guard, 'note.write': note } });
    expect(result.stopped).toBe('effect-refused');
    expect(result.error?.message).toBe('guard: SELF-CLEAR REFUSED — author cannot clear');
    expect(result.run).toMatchObject({ pending: null, outcome: 'refused' });
    expect(isRunRecordTerminal(result.run)).toBe(true);
    expect(guard).not.toHaveBeenCalled();
    expect(note).not.toHaveBeenCalled();
  });

  it('preserves applied effects and exposes a refused accept as blocked-on-infra in JSON and text', async () => {
    const context = fixture([{ type: 'prefix.write' }]);
    const message = 'guard: SELF-CLEAR REFUSED — author cannot clear';
    const prefix = vi.fn();
    const guard = vi.fn(async () => { throw notApplied(message); });
    const note = vi.fn();
    const run = { ...context.run, verdict: { verdict: 'accept' } };
    context.store.write(run);
    const outcome = await driveRun({ ...context, run, sinks: {
      'prefix.write': prefix, 'guard.clear': guard, 'note.write': note,
    } });
    expect(outcome.stopped).toBe('effect-refused');
    expect(outcome.error?.message).toBe(message);
    expect(outcome.applied).toEqual([outcome.run.effects[0].key]);
    expect(outcome.run).toMatchObject({ pending: null, outcome: 'refused' });
    expect(isRunRecordTerminal(outcome.run)).toBe(true);
    const payload = outcomePayload(outcome);
    expect(payload).toMatchObject({ stopped: 'effect-refused', outcome: 'refused', error: message,
      applied: outcome.applied, verdict: { verdict: 'accept' } });
    expect(classifyReviewLoopOutcome(payload).outcome).toBe('blocked-on-infra');
    const text = renderOutcome({ outcome });
    expect(text.code).toBe(1);
    expect(text.lines.join('\n')).toContain(message);
    expect(text.lines.join('\n')).toContain('guard.clear (step go): refused');
    const json = renderOutcome({ outcome, json: true });
    expect(json.code).toBe(1);
    expect(JSON.parse(json.lines[0])).toEqual(payload);
    expect(prefix).toHaveBeenCalledTimes(1);
    expect(guard).toHaveBeenCalledTimes(1);
    expect(note).not.toHaveBeenCalled();
  });

  it('omits outcome from payloads when the run has no recorded outcome', () => {
    expect(outcomePayload({ run: fixture().run, stopped: 'complete' })).not.toHaveProperty('outcome');
  });

  it('keeps a plain notApplied failure halted and pending', async () => {
    const context = fixture();
    const error = notApplied('connection refused before writing');
    const guard = vi.fn(async () => { throw error; });
    const note = vi.fn();
    const result = await driveRun({ ...context, sinks: { 'guard.clear': guard, 'note.write': note } });
    expect(result.stopped).toBe('effect-halted');
    expect(result.error).toBe(error);
    expect(result.run.pending?.kind).toBe('effect');
    expect(result.run.effects[0].status).toBe('failed');
    expect(result.run.outcome).not.toBe('refused');
    expect(isRunRecordTerminal(result.run)).toBe(false);
    expect(context.store.read(context.run.id)).toEqual(result.run);
    expect(guard).toHaveBeenCalledTimes(1);
    expect(note).not.toHaveBeenCalled();
  });
});

it('a juror with tools killed at its own 40-minute bound without a complete answer ends the review without a verdict, never as an accept', async () => {
  const base = mkdtempSync(join(tmpdir(), 'juror-bound-'));
  const lane = join(base, '.lanes', 'web-everything', 'lane-3');
  mkdirSync(lane, { recursive: true });
  vi.useFakeTimers();
  try {
    const registry = createRegistry();
    registry.register(op('tool-seat', { input: { head: { type: 'string' } }, judge: judgeStep({ request: () => ({ lens: 'security',
      providerName: 'claude', model: 'sonnet', mandate: 'check', input: 'diff', shape: { type: 'object' }, allowedTools: ['Read'] }) }) }));
    const store = createMemoryRunStore();
    const run = startRun({ op: 'tool-seat', id: 'tool-run', input: { head: 'a'.repeat(40) }, registry });
    const kill = vi.fn();
    const spawnFn = () => {
      const child = new EventEmitter();
      child.stdin = Object.assign(new EventEmitter(), { end() {} });
      child.kill = signal => { kill(signal); queueMicrotask(() => child.emit('close', null, 'SIGKILL')); };
      return child;
    };
    const ended = driveRun({ run, registry, store, judge: r => judgeSpawn({ ...r, cwd: lane, spawnFn, retries: 0, log() {} }), log() {} });
    await vi.advanceTimersByTimeAsync(40 * 60_000 - 1);
    expect(kill).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    const out = await ended;
    expect(kill).toHaveBeenCalledWith('SIGKILL');
    expect(out.stopped).toBe('juror-timeout');
    expect(store.read(run.id).seatTimeouts).toEqual([expect.objectContaining({ lens: 'security', timeoutMs: 40 * 60_000 })]);
    const seat = store.read(run.id).seatTimeouts[0];
    expect(classifyReviewLoopOutcome({ stopped: out.stopped, runId: run.id, ...seat }))
      .toMatchObject({ outcome: 'blocked-on-infra', reason: 'juror-timeout', verdict: null, timeoutMs: 40 * 60_000 });
  } finally { vi.useRealTimers(); rmSync(base, { recursive: true, force: true }); }
});

// Today's behaviour, pinned: the kill bounds the process, not the answer. What counts is whether the whole answer was out.
describe('the security juror of a real review is cut off at its 40-minute bound', () => {
  const head = 'd'.repeat(40), file = 'scripts/operations/review-pr.mjs';
  const readPr = ({ pr, repo }) => ({ state: 'OPEN', clearerId: undefined, createdAt: '', headRefName: 'lane/thing', body: 'the PR description',
    detail: { pr, repo, title: 'a PR', url: `https://example.invalid/${pr}`, labels: ['review:pending'], humanRequired: false, reviewClass: 'pending',
      disposition: { mode: 'converge', autoLand: false }, escalationReason: [], advisoryComment: null, humanComment: null,
      diffStat: [{ path: file, additions: 1, deletions: 0 }] },
    net: { paths: [file], base: 'abc123', rev: head, scored: true }, diff: { text: '--- a/x\n+++ b/x\n+one line\n', scored: true } });
  const ACCEPT = JSON.stringify({ type: 'result', is_error: false, session_id: 'aaaaaaaa-bbbb-8ccc-9ddd-eeeeeeeeeeee',
    structured_output: { summary: 'read the diff, nothing blocking', findings: [] } });

  async function review(printed) {
    const base = mkdtempSync(join(tmpdir(), 'juror-cut-off-'));
    const lane = join(base, '.lanes', 'web-everything', 'lane-3');
    mkdirSync(lane, { recursive: true });
    vi.useFakeTimers();
    try {
      const registry = createRegistry();
      registry.register(reviewPrOperation({ readPr }));
      const store = createMemoryRunStore();
      const run = startRun({ op: 'review-pr', id: 'review-pr-cut-off', input: { pr: 10, repo: 'web-everything/web-everything' }, registry });
      const kill = vi.fn();
      // Every other juror answers and exits. The security juror prints what the case says and never exits by itself.
      const provider = r => judgeSpawn({ ...r, retries: 0, log() {}, spawnFn: () => {
        const child = new EventEmitter();
        child.stdout = new EventEmitter();
        child.stdin = Object.assign(new EventEmitter(), { end() {} });
        child.kill = signal => { kill(r.lens, signal); queueMicrotask(() => child.emit('close', null, 'SIGKILL')); };
        queueMicrotask(() => {
          child.stdout.emit('data', r.lens === 'security' ? printed : ACCEPT);
          if (r.lens !== 'security') child.emit('close', 0, null);
        });
        return child;
      } });
      // The review also needs one answer from a juror of another provider; that one is not what this test is about.
      const resolveProvider = name => name === 'claude' ? provider : async () => ({ value: { summary: 'a second opinion, nothing blocking', findings: [] } });
      const sinks = Object.fromEntries(Object.values(REVIEW_EFFECTS).map(type => [type, async () => ({ ok: true })]));
      const ended = driveRun({ run, registry, store, sinks, log() {},
        judge: createDefaultJudge({ cwd: lane, resolveProvider, checkProviderHold: () => null, logGracefulOutcome() {} }) });
      await vi.advanceTimersByTimeAsync(40 * 60_000 - 1);
      expect(kill).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      const out = await ended;
      expect(kill.mock.calls).toEqual([['security', 'SIGKILL']]);
      return { out, record: store.read(run.id) };
    } finally { vi.useRealTimers(); rmSync(base, { recursive: true, force: true }); }
  }

  it('after it printed a complete accept: the answer counts, marked timedOut, and the verdict of the review is accept', async () => {
    const { out, record } = await review(ACCEPT);
    expect(record.seatTimeouts).toBeUndefined();
    expect(record.telemetry.filter(t => t.timedOut === true).map(t => t.lens)).toEqual(['security']);
    // The run stands at its usual confirm step, with the accept as the verdict of the whole review.
    expect(out.stopped).toBe('confirm');
    expect(record.verdict).toMatchObject({ verdict: 'accept', lensVerdicts: { security: 'accept' }, findings: [], loop: { outcome: 'converged' } });
  });
  it.each([
    ['half of that accept', ACCEPT.slice(0, -2)],
    ['prose that says accept', 'ACCEPT: nothing blocking\n'],
    ['nothing', ''],
  ])('after it printed %s: no verdict, never an accept', async (_name, printed) => {
    const { out, record } = await review(printed);
    expect(out.stopped).toBe('juror-timeout');
    expect(record.verdict ?? null).toBeNull();
    expect(record.seatTimeouts).toEqual([expect.objectContaining({ lens: 'security', timeoutMs: 40 * 60_000 })]);
    expect(classifyReviewLoopOutcome({ ...outcomePayload(out), ...record.seatTimeouts[0] })).toMatchObject({ outcome: 'blocked-on-infra', reason: 'juror-timeout', verdict: null });
  });
});

 it.each([false, true])('names a sleeping juror timeout and retains pending seats (parallel=%s)', async parallelJudges => {
  const registry = createRegistry();
  const request = () => ({ lens: 'correctness', providerName: 'claude', model: 'sonnet', mandate: 'check', input: 'diff', shape: { type: 'object' } });
  registry.register(op('timeout-seat', { input: { head: { type: 'string' } }, judge: judgeStep({ request }), other: judgeStep({ request: () => ({ ...request(), lens: 'security' }) }) }));
  const store = createMemoryRunStore();
  const run = startRun({ op: 'timeout-seat', id: 'timeout-run', input: { head: 'a'.repeat(40) }, registry });
  const spawnFn = vi.fn(() => {
    const child = new EventEmitter();
    child.stdin = Object.assign(new EventEmitter(), { end() {} });
    child.kill = () => { queueMicrotask(() => child.emit('close', null, 'SIGKILL')); };
    return child; // Silent until judge-spawn's real short timer kills it.
  });
  const judge = vi.fn(r => r.lens === 'security' ? { findings: [] } : judgeSpawn({ ...r, timeoutMs: 5, spawnFn, retries: 0, log() {} }));
  const out = await driveRun({ run, registry, store, judge, parallelJudges, log() {} });
  expect(out.stopped).toBe('juror-timeout');
  expect(store.read(run.id).seatTimeouts).toEqual([expect.objectContaining({ step: 'judge', lens: 'correctness', provider: 'claude', model: 'sonnet', timeoutMs: 5, wallMs: expect.any(Number), head: run.input.head, at: expect.any(String) })]);
  expect(store.read(run.id).pending.step).toBe('judge');
  if (parallelJudges) expect(store.read(run.id).prefilledSeats[0].step).toBe('other');
  expect(spawnFn).toHaveBeenCalledTimes(1);
 });
