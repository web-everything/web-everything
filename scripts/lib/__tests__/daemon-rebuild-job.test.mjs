/**
 * @file scripts/lib/__tests__/daemon-rebuild-job.test.mjs
 * @description #4126 — the clone rebuild's build + live smoke run as a detached job, so an opted-in daemon's tick
 *   never waits on a smoke (live 2026-10-09: the drain merged nothing while inline smokes took 421 s and 1,002 s).
 *   Real temp git fixtures, injected `runSmoke` stubs (same conventions as daemon-rebuild-ready.test.mjs; helpers
 *   copied, never imported).
 */
import {
  describe, it, expect, beforeEach, afterEach, vi,
} from 'vitest';
import {
  mkdtempSync, mkdirSync, rmSync, writeFileSync, existsSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';

vi.mock('../daemon-jobs-runtime.mjs', async importOriginal => ({
  ...await importOriginal(), runJob: vi.fn(),
}));

import {
  rebuildClone, readRebuildState, readReadyCandidate,
} from '../daemon-rebuild.mjs';
import {
  resolveRebuildAsJob, rebuildCloneAsJob, rebuildChildArgs, parseRebuildChildOutput, REBUILD_JOB_KIND, RESULT_SUFFIX, jobMain, runRebuildChild,
} from '../daemon-rebuild/rebuild-job.mjs';
import { readRebuildStarvation, writeRebuildStarvation } from '../daemon-rebuild/lease.mjs';
import { writeReadyCandidate } from '../daemon-rebuild/state.mjs';
import * as rebuildLease from '../daemon-rebuild/lease.mjs';
import { createJobStore, enqueueJob, runJob } from '../daemon-jobs-runtime.mjs';
import { collectChildTrace, createSmokeTrace } from '../rebuild-smoke-trace.mjs';
import { acquireRead, releaseRead } from '../daemon-clone-lock.mjs';
import { markSucceeded } from '../daemon-jobs.mjs';

const tempDirs = [];
function mktemp(prefix) {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}
function gitOk(cwd, args) {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], {
    cwd, encoding: 'utf8', timeout: 20_000, killSignal: 'SIGKILL',
  });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} in ${cwd} failed: ${r.stderr || r.stdout}`);
  return r.stdout;
}
function writeFile(dir, name, content) {
  const full = join(dir, name);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content);
}
function advanceMain(originDir, mutate) {
  const dir = join(mktemp('we-rebuild-job-author-'), 'w');
  const r = spawnSync('git', ['clone', '-q', originDir, dir], { encoding: 'utf8', timeout: 20_000, killSignal: 'SIGKILL' });
  if (r.status !== 0) throw new Error(`clone failed: ${r.stderr}`);
  gitOk(dir, ['checkout', '-q', '-B', 'main', 'origin/main']);
  mutate(dir);
  gitOk(dir, ['add', '-A']);
  gitOk(dir, ['commit', '-q', '-m', 'change']);
  gitOk(dir, ['push', '-q', 'origin', 'HEAD:refs/heads/main']);
  return gitOk(dir, ['rev-parse', 'HEAD']).trim();
}
function makeFixture() {
  const base = mktemp('we-rebuild-job-fixture-');
  const originDir = join(base, 'origin.git');
  const cloneDir = join(base, 'clone');
  mkdirSync(cloneDir, { recursive: true });
  gitOk(base, ['init', '--bare', '-q', originDir]);
  gitOk(cloneDir, ['init', '-q', '-b', 'main']);
  writeFile(cloneDir, 'README.md', 'init\n');
  gitOk(cloneDir, ['add', '-A']);
  gitOk(cloneDir, ['commit', '-q', '-m', 'init']);
  gitOk(cloneDir, ['remote', 'add', 'origin', originDir]);
  gitOk(cloneDir, ['push', '-q', '-u', 'origin', 'main']);
  gitOk(cloneDir, ['fetch', '-q', 'origin']);
  const env = {
    ...process.env,
    WE_DAEMON_STATE_DIR: mktemp('we-rebuild-job-state-'),
    WE_DAEMON_CLONE_LOCK_ROOT: mktemp('we-rebuild-job-lock-'),
    WE_DAEMON_OVERLAY_DIR: mktemp('we-rebuild-job-overlay-'),
    WE_DAEMON_JOBS_ROOT: mktemp('we-rebuild-job-jobs-'),
  };
  delete env.WE_DAEMON_REBUILD_AS_JOB;
  return { originDir, cloneDir, env };
}
const head = (dir) => gitOk(dir, ['rev-parse', 'HEAD']).trim();
const LOCK_OPTS = { waitMs: 1500, pollMs: 20 };
const PASS = { verdict: 'pass', attempts: 1, smoke: { results: [] } };
const quietLog = { error: () => {}, warn: () => {}, log: () => {} };

describe('rebuild child collector failures are diagnostic only', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(process.hrtime, 'bigint').mockReturnValue(0n);
  });
  afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

  function childFixture() {
    const root = mktemp('rebuild-observer-');
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stdio = [null, child.stdout, null, new EventEmitter()];
    child.kill = vi.fn(() => { child.emit('close', null, 'SIGTERM'); return true; });
    const broken = vi.fn(() => { throw new Error('fixture collector failure'); });
    const trace = { identity: { job: 'fixture-job', attempt: 'fixture-attempt' }, now: () => 0, emit: broken, relay: broken };
    const onTraceRecord = vi.fn();
    const spawnFn = vi.fn(() => child);
    const result = runRebuildChild({ input: { root, entries: ['fixture.mjs'] }, cwd: root, env: {},
      spawnFn, trace, onTraceRecord, timeoutMs: 5000 });
    return { child, trace, broken, result, onTraceRecord };
  }

  it('collector_failure_record_retains_reason_in_production_projection', async () => {
    const root = mktemp('rebuild-observer-reason-');
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stdio = [null, child.stdout, null, new EventEmitter()];
    const records = [];
    const trace = createSmokeTrace({ identity: { job: 'job', attempt: 'attempt' }, now: () => 0,
      sink: line => { records.push(JSON.parse(line)); return true; } });
    const result = runRebuildChild({ input: { root }, cwd: root, env: {}, spawnFn: () => child,
      trace, onTraceRecord: () => { throw new Error('observer failed'); } });
    child.stdout.emit('data', Buffer.from('{"reason":"ready-recorded","readyRecorded":true}'));
    child.stdio[3].emit('data', Buffer.from(JSON.stringify({ v: 1, ...trace.identity,
      producer: 'child', seq: 1, monoMs: 0, kind: 'producer-start' }) + '\n'));
    child.emit('close', 0, null);
    await expect(result).resolves.toMatchObject({ readyRecorded: true });
    expect(records).toContainEqual(expect.objectContaining({ kind: 'trace-incomplete', reason: 'collector-observer-failed' }));
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(['data', 'transport-error', 'checkpoint', 'close'])('%s collector failure preserves success and refusal JSON', async event => {
    for (const reason of ['ready-recorded', 'smoke-rejected']) {
      const { child, trace, broken, result, onTraceRecord } = childFixture();
      const expected = { reason, readyRecorded: reason === 'ready-recorded' };
      child.stdout.emit('data', Buffer.from(JSON.stringify(expected)));
      const trigger = () => {
        if (event === 'data') child.stdio[3].emit('data', Buffer.from(JSON.stringify({
          v: 1, ...trace.identity, producer: 'fixture-child', seq: 1, monoMs: 0, kind: 'producer-start',
        }) + '\n'));
        if (event === 'transport-error') child.stdio[3].emit('error', new Error('fixture transport failure'));
        if (event === 'checkpoint') vi.advanceTimersByTime(1000);
        if (event === 'close') child.emit('close', 0, null);
      };
      expect(trigger).not.toThrow();
      expect(broken).toHaveBeenCalled();
      expect(onTraceRecord).toHaveBeenCalledWith(null, false, false);
      if (event !== 'close') child.emit('close', 0, null);
      await expect(result).resolves.toEqual(expected);
      expect(vi.getTimerCount()).toBe(0);
    }
  });

  it('error collector failure preserves the original spawn error and clears timers', async () => {
    const { child, broken, result } = childFixture();
    const original = new Error('fixture spawn failed');
    const rejection = expect(result).rejects.toBe(original);
    expect(() => child.emit('error', original)).not.toThrow();
    await rejection;
    expect(broken).toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('close collector failure preserves a missing-JSON refusal', async () => {
    const { child, result } = childFixture();
    const rejection = expect(result).rejects.toThrow('rebuild child exited 1 with no JSON result');
    expect(() => child.emit('close', 1, null)).not.toThrow();
    await rejection;
    expect(vi.getTimerCount()).toBe(0);
  });

  it('checkpoint and terminal collector failures preserve the child timeout and refusal', async () => {
    const { child, result } = childFixture();
    child.stdout.emit('data', Buffer.from('{"reason":"smoke-env-timeout","readyRecorded":false}'));
    expect(() => vi.advanceTimersByTime(5000)).not.toThrow();
    await expect(result).resolves.toEqual({ reason: 'smoke-env-timeout', readyRecorded: false });
    expect(child.kill).toHaveBeenCalledTimes(1);
    expect(child.kill).toHaveBeenCalledWith('SIGTERM');
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('job trace completeness independent of root interval accounting', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-28T00:00:00.000Z'));
    vi.spyOn(process, 'exit').mockImplementation(() => {});
    vi.spyOn(process, 'on').mockReturnValue(process);
    vi.spyOn(process.stderr, 'write').mockReturnValue(true);
  });
  afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); runJob.mockReset(); });

  async function runTraceJob(produce, { throws = false } = {}) {
    const root = mktemp('trace-completeness-'), records = [];
    vi.spyOn(process, 'cwd').mockReturnValue(root);
    const env = { OPERATION_RUNS_DIR: root };
    const input = { root, entries: ['fixture.mjs'] };
    let time = 0;
    runJob.mockImplementation(async ({ steps }) => {
      await steps[0].run({ jobId: 'fixture-job', input });
      return { outcome: 'succeeded' };
    });
    const stopped = new Error('fixture child stopped');
    const runChild = async ({ trace, onTraceRecord }) => {
      const collector = collectChildTrace({ trace, identity: trace.identity, now: () => time, startedMs: 0, onRecord: onTraceRecord });
      const seqs = new Map();
      const send = (producer, kind, fields = {}) => {
        const seq = fields.seq ?? (seqs.get(producer) ?? 0) + 1;
        seqs.set(producer, seq);
        collector.observe({ type: 'data', chunk: Buffer.from(JSON.stringify({ v: 1, ...trace.identity,
          producer, seq, monoMs: time, smoke: 'smoke-fixture', check: 'required', kind, ...fields }) + '\n') });
      };
      const end = producer => send(producer, 'trace-end', { activeSteps: 0, missingEnd: false, dropped: 0, truncated: 0 });
      send('root', 'producer-start');
      time = 10; send('root', 'check-start');
      time = 20;
      produce({ trace, collector, send, end, setTime: value => { time = value; }, now: () => time });
      time = 80; send('root', 'check-end');
      end('root');
      time = 100; collector.observe({ type: 'close', code: throws ? 1 : 0 });
      if (throws) throw stopped;
      return { reason: 'smoke-rejected', readyRecorded: false };
    };
    const run = jobMain({ runChild, reportTimeout: () => null, env, ppid: 1, host: 'fixture-host',
      traceNow: () => time, traceWall: () => new Date().toISOString(),
      traceSink: line => { records.push(JSON.parse(line)); return true; } });
    if (throws) await expect(run).rejects.toBe(stopped); else await run;
    return { records, jobEnd: records.find(r => r.kind === 'job-end') };
  }

  it.each([false, true])('relayed_nested_incompleteness_marks_incomplete_keeps_root_union: throws=%s', async throws => {
    const { jobEnd } = await runTraceJob(({ send }) => {
      send('root', 'trace-incomplete', { reason: 'missing-terminal-record' });
    }, { throws });
    expect(jobEnd).toMatchObject({ incomplete: true, checkUnionMs: 70, unattributedMs: 30,
      outcome: throws ? 'failure' : 'success' });
  });

  it.each(['root', 'nested'])('root_sequence_gap_nulls_union_relayed_gap_marks_incomplete: %s', async producer => {
    const { jobEnd } = await runTraceJob(({ send, end }) => {
      send(producer, 'gh-checkpoint', { seq: 4 });
      if (producer !== 'root') end(producer);
    });
    expect(jobEnd).toMatchObject({ incomplete: true, checkUnionMs: producer === 'root' ? null : 70 });
  });

  it('normal_traces_stay_complete: nested failure and checkpoints; killed child retains numeric union and lower bound', async () => {
    for (const killed of [false, true]) {
      const { records, jobEnd } = await runTraceJob(({ trace, collector, now, setTime }) => {
        const root = createSmokeTrace({ identity: trace.identity, producer: 'nested-root', now, wall: trace.wall,
          sink: line => { collector.observe({ type: 'data', chunk: Buffer.from(line) }); return true; } });
        const nested = collectChildTrace({ trace: root, identity: trace.identity, now, startedMs: now() });
        const child = createSmokeTrace({ identity: trace.identity, producer: 'nested-child', now, wall: trace.wall,
          sink: line => { nested.observe({ type: 'data', chunk: Buffer.from(line) }); return true; } });
        const step = child.startStep('read-prs');
        setTime(50); nested.observe({ type: 'checkpoint' });
        if (!killed) { child.finishStep(step, 'failure'); child.finish('failure'); }
        setTime(60); nested.observe({ type: 'close', code: killed ? null : 1, timedOut: killed });
        root.finish('success');
      });
      expect(jobEnd).toMatchObject({ incomplete: killed, checkUnionMs: 70, unattributedMs: 30 });
      expect(records.find(r => r.kind === 'child-checkpoint')).toMatchObject({ incomplete: true });
      if (killed) expect(records.find(r => r.kind === 'step-interrupted')).toMatchObject({ lowerBoundMs: 40 });
      else expect(records.find(r => r.kind === 'child-end' && r.producer === 'nested-root')).toMatchObject({
        outcome: 'interrupted', incomplete: false, missingEnd: false });
    }
  });
});

it('aligned_interval_union_and_missing_terminal; independent_clock_origins_and_sequence_collisions', async () => {
  const { summarizeJobIntervals } = await import('../rebuild-smoke-trace.mjs');
  const base = { job: 'job', attempt: 'attempt', startMs: 0, endMs: 100, aligned: true };
  const intervals = [{ startMs: 10, endMs: 40 }, { startMs: 20, endMs: 50 }, { startMs: 60, endMs: 80 }];
  expect(summarizeJobIntervals({ ...base, intervals })).toMatchObject({ jobElapsedMs: 100, checkUnionMs: 60, unattributedMs: 40 });
  expect(summarizeJobIntervals({ ...base, endMs: null, observedMs: 90, intervals })).toMatchObject({ jobElapsedMs: null, lowerBoundMs: 90, missingEnd: true, unattributedMs: null });
  expect(summarizeJobIntervals({ ...base, aligned: false, intervals })).toMatchObject({ checkUnionMs: null, unattributedMs: null });
  expect(summarizeJobIntervals({ ...base, intervals: [{ startMs: 20, endMs: 10 }] })).toMatchObject({ checkUnionMs: null, unattributedMs: null });
});

beforeEach(() => { tempDirs.length = 0; });
afterEach(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
  tempDirs.length = 0;
});

describe('the opted-in daemon tick never runs the smoke inline (the live harm)', () => {
  it('a drain-entry rebuild queues a job and returns at once, the clone untouched', async () => {
    const { originDir, cloneDir, env } = makeFixture();
    const before = head(cloneDir);
    advanceMain(originDir, (dir) => writeFile(dir, 'a.txt', 'a\n'));
    const runSmoke = vi.fn(async () => PASS);
    const r = await rebuildClone({
      root: cloneDir, env, runSmoke, prState: async () => null, lockOpts: LOCK_OPTS, entries: ['scripts/merge-ai-prs.mjs'], log: quietLog,
    });
    expect(runSmoke).not.toHaveBeenCalled();
    expect(r.moved).toBe(false);
    expect(r.reason).toBe('rebuild-job-started');
    expect(r.job?.id).toMatch(/^job-daemon-rebuild/);
    expect(head(cloneDir)).toBe(before);
  });

  it('a caller that is not opted in keeps the inline gated rebuild', async () => {
    const { originDir, cloneDir, env } = makeFixture();
    const target = advanceMain(originDir, (dir) => writeFile(dir, 'b.txt', 'b\n'));
    const runSmoke = vi.fn(async () => PASS);
    const r = await rebuildClone({ root: cloneDir, env, runSmoke, prState: async () => null, lockOpts: LOCK_OPTS, log: quietLog });
    expect(runSmoke).toHaveBeenCalled();
    expect(r.adopted).toBe(true);
    expect(head(cloneDir)).toBe(target);
  });
});

describe('the job records a passed build; the tick adopts it without re-smoking', () => {
  it('readyOnly never moves the clone; adoptOnly then adopts the ready candidate with no smoke', async () => {
    const { originDir, cloneDir, env } = makeFixture();
    const before = head(cloneDir);
    const target = advanceMain(originDir, (dir) => writeFile(dir, 'c.txt', 'c\n'));
    const runSmoke = vi.fn(async () => PASS);
    const job = await rebuildClone({
      root: cloneDir, env, runSmoke, prState: async () => null, lockOpts: LOCK_OPTS, readyOnly: true, log: quietLog,
    });
    expect(runSmoke).toHaveBeenCalledTimes(1);
    expect(job.reason).toBe('ready-recorded');
    expect(job.readyRecorded).toBe(true);
    expect(head(cloneDir)).toBe(before);
    expect(readReadyCandidate(cloneDir, env)?.adopt.finalSha).toBe(target);
    expect(readRebuildState(cloneDir, env).building ?? null).toBeNull();

    writeRebuildStarvation(cloneDir, 3, env);
    const noSmoke = vi.fn(async () => PASS);
    const tick = await rebuildClone({
      root: cloneDir, env, runSmoke: noSmoke, prState: async () => null, lockOpts: LOCK_OPTS, adoptOnly: true, log: quietLog,
    });
    expect(noSmoke).not.toHaveBeenCalled();
    expect(tick.adopted).toBe(true);
    expect(readRebuildStarvation(cloneDir, env)).toBe(0);
    expect(tick.reason).toBe('ready-adopted');
    expect(head(cloneDir)).toBe(target);
  });

  it('adopts stale-ready after main moved before considering a queued job, and rebuilds on the following tick', async () => {
    const { originDir, cloneDir, env } = makeFixture();
    const target = advanceMain(originDir, dir => writeFile(dir, 'ready.txt', 'ready'));
    const smoke = vi.fn(async () => PASS);
    await rebuildClone({ root: cloneDir, env, runSmoke: smoke, prState: async () => null,
      lockOpts: LOCK_OPTS, readyOnly: true, asJob: false, log: quietLog });
    const ready = readReadyCandidate(cloneDir, env);
    expect(ready.adopt.finalSha).toBe(target);
    const latest = advanceMain(originDir, dir => writeFile(dir, 'later.txt', 'later'));
    const store = createJobStore(mktemp('ready-first-jobs-'));
    const queued = enqueueJob({ store, kindDef: REBUILD_JOB_KIND, codeSha: 'a'.repeat(40), input: { root: cloneDir } });
    const reattach = vi.fn(async () => ({}));
    const adopt = () => rebuildClone({ root: cloneDir, env, runSmoke: smoke, prState: async () => null,
      lockOpts: LOCK_OPTS, adoptOnly: true, asJob: false, skipCheck: null, log: quietLog });
    const options = { root: cloneDir, env, store, adopt, reattach, log: quietLog, evict: () => ({}), codeSha: 'a'.repeat(40) };
    const tick = await rebuildCloneAsJob(options);
    expect(tick).toMatchObject({ moved: true, reason: 'ready-adopted', readyMatch: 'superseded' });
    expect(head(cloneDir)).toBe(target);
    expect(reattach).not.toHaveBeenCalled();
    expect(store.list().records).toHaveLength(1);
    expect(smoke).toHaveBeenCalledTimes(1);
    expect(readReadyCandidate(cloneDir, env)).toBeNull();
    store.update(queued.id, r => markSucceeded(r, { at: new Date().toISOString() }));
    writeFileSync(join(store.dir, `${queued.id}${RESULT_SUFFIX}`), JSON.stringify({ reason: 'ready-recorded', readyRecorded: true }));
    const next = await rebuildCloneAsJob(options);
    expect(next).toMatchObject({ reason: 'rebuild-job-started', plan: { finalSha: latest } });
    expect(head(cloneDir)).toBe(target);
  });

  it('a versioned clone with a job in flight never starts an inline build from the adopt-only pass', async () => {
    const { cloneDir, env } = makeFixture();
    const store = createJobStore(mktemp('versioned-jobs-'));
    enqueueJob({ store, kindDef: REBUILD_JOB_KIND, codeSha: 'a'.repeat(40), input: { root: cloneDir } });
    writeReadyCandidate(cloneDir, { kind: 'candidate', prevHead: 'x', tree: 't', passedAt: new Date().toISOString(),
      adopt: { finalSha: 'ready', inputsKey: 'inputs', mainSha: 'main', applied: [] } }, env);
    const smoke = vi.fn(async () => PASS);
    const reattach = vi.fn(async () => ({}));
    const adopt = () => rebuildClone({ root: cloneDir, env, runSmoke: smoke, prState: async () => null, versions: { sentinel: true },
      lockOpts: LOCK_OPTS, adoptOnly: true, asJob: false, skipCheck: null, log: quietLog });
    const direct = await adopt();
    expect(direct.reason).toBe('needs-build'); // adopt-only on a versioned clone says a build is due, never builds
    const tick = await rebuildCloneAsJob({ root: cloneDir, env, store, adopt, reattach, log: quietLog, evict: () => ({}), codeSha: 'a'.repeat(40) });
    expect(tick.reason).toBe('rebuild-job-running');
    expect(smoke).not.toHaveBeenCalled();
    expect(store.list().records).toHaveLength(1);
  });

  it('adoptOnly with nothing ready says a build is due, smokes nothing and leaves no lease', async () => {
    const { originDir, cloneDir, env } = makeFixture();
    const before = head(cloneDir);
    advanceMain(originDir, (dir) => writeFile(dir, 'd.txt', 'd\n'));
    const stateOpts = { env: { WE_DAEMON_STATE_DIR: mktemp('we-rebuild-job-starve-') } };
    writeRebuildStarvation(cloneDir, 3, stateOpts.env);
    expect(readRebuildStarvation(cloneDir, stateOpts.env)).toBe(3);
    const runSmoke = vi.fn(async () => PASS);
    const r = await rebuildClone({
      root: cloneDir, env, runSmoke, prState: async () => null, lockOpts: LOCK_OPTS, adoptOnly: true, stateOpts, log: quietLog,
    });
    expect(readRebuildStarvation(cloneDir, stateOpts.env)).toBe(3);
    expect(runSmoke).not.toHaveBeenCalled();
    expect(r.reason).toBe('needs-build');
    expect(head(cloneDir)).toBe(before);
    expect(readRebuildState(cloneDir, { ...env, ...stateOpts.env }).building ?? null).toBeNull();
  });

  it('a candidate failing its smoke (last-good passing) records no ready candidate and never moves the clone', async () => {
    const { originDir, cloneDir, env } = makeFixture();
    const before = head(cloneDir);
    advanceMain(originDir, (dir) => writeFile(dir, 'e.txt', 'e\n'));
    const FAIL = { verdict: 'code', attempts: 1, smoke: { results: [{ ok: false, name: 'x', detail: 'boom' }] } };
    const r = await rebuildClone({
      root: cloneDir, env, runSmoke: async ({ root }) => (existsSync(join(root, 'e.txt')) ? FAIL : PASS), prState: async () => null, lockOpts: LOCK_OPTS, readyOnly: true, log: quietLog,
    });
    expect(r.readyRecorded).not.toBe(true);
    expect(readReadyCandidate(cloneDir, env)).toBeNull();
    expect(head(cloneDir)).toBe(before);
  });
});

describe('rebuildCloneAsJob — the tick side', () => {
  const setup = () => {
    const dir = mktemp('we-rebuild-job-store-');
    return { store: createJobStore(dir), reattach: vi.fn(async () => ({ slept: false, actions: [] })) };
  };

  it('queues one job when a build is due, then reports it running without calling adopt again (no ready record)', async () => {
    const { store, reattach } = setup();
    const adopt = vi.fn(async () => ({ moved: false, reason: 'needs-build', plan: { finalSha: 'abc123' } }));
    const first = await rebuildCloneAsJob({
      root: '/tmp/x', adopt, store, reattach, codeSha: 'a'.repeat(40), log: quietLog, evict: () => ({ evicted: [] }),
    });
    expect(first.reason).toBe('rebuild-job-started');
    expect(store.list().records).toHaveLength(1);
    const second = await rebuildCloneAsJob({
      root: '/tmp/x', adopt, store, reattach, codeSha: 'a'.repeat(40), log: quietLog, evict: () => ({ evicted: [] }),
    });
    expect(second.reason).toBe('rebuild-job-running');
    expect(adopt).toHaveBeenCalledTimes(1);
    expect(store.list().records).toHaveLength(1);
  });

  it('consumes a finished job that recorded a ready build and lets the adopt-only pass swap', async () => {
    const { store, reattach } = setup();
    const rec = enqueueJob({ store, kindDef: REBUILD_JOB_KIND, codeSha: 'b'.repeat(40), input: { root: '/tmp/x' } });
    store.update(rec.id, (r) => markSucceeded(r, { at: new Date().toISOString() }));
    writeFileSync(join(store.dir, `${rec.id}${RESULT_SUFFIX}`), JSON.stringify({ reason: 'ready-recorded', readyRecorded: true, target: 'f00' }));
    const adopt = vi.fn(async () => ({ moved: true, adopted: true, reason: 'ready-adopted', head: 'f00' }));
    const r = await rebuildCloneAsJob({
      root: '/tmp/x', adopt, store, reattach, codeSha: 'b'.repeat(40), log: quietLog, evict: () => ({ evicted: [] }),
    });
    expect(r.adopted).toBe(true);
    expect(r.finishedJobs).toEqual([expect.objectContaining({ id: rec.id, readyRecorded: true })]);
    const again = await rebuildCloneAsJob({
      root: '/tmp/x', adopt: async () => ({ moved: false, reason: 'up-to-date' }), store, reattach, codeSha: 'b'.repeat(40), log: quietLog, evict: () => ({ evicted: [] }),
    });
    expect(again.finishedJobs).toEqual([]);
  });

  it('spaces a new build after one that recorded nothing', async () => {
    const { store, reattach } = setup();
    const rec = enqueueJob({ store, kindDef: REBUILD_JOB_KIND, codeSha: 'c'.repeat(40), input: { root: '/tmp/x' } });
    store.update(rec.id, (r) => markSucceeded(r, { at: new Date().toISOString() }));
    writeFileSync(join(store.dir, `${rec.id}${RESULT_SUFFIX}`), JSON.stringify({ reason: 'smoke-transient', readyRecorded: false }));
    const adopt = vi.fn(async () => ({ moved: false, reason: 'needs-build', plan: { finalSha: 'abc' } }));
    const r = await rebuildCloneAsJob({
      root: '/tmp/x', adopt, store, reattach, codeSha: 'c'.repeat(40), log: quietLog, evict: () => ({ evicted: [] }),
      settings: { entries: [], minIntervalMs: 60_000 },
    });
    expect(r.reason).toBe('rebuild-job-spaced');
    expect(store.list().records).toHaveLength(1);
  });
});

describe('opt-in and child plumbing', () => {
  it('resolves job mode by entry basename, with an env override both ways', () => {
    const settings = { entries: ['merge-ai-prs.mjs'], minIntervalMs: 0 };
    expect(resolveRebuildAsJob({ entries: ['scripts/merge-ai-prs.mjs'], env: {}, settings })).toBe(true);
    expect(resolveRebuildAsJob({ entries: ['scripts/review-daemon.mjs'], env: {}, settings })).toBe(false);
    expect(resolveRebuildAsJob({ entries: undefined, env: {}, settings })).toBe(false);
    expect(resolveRebuildAsJob({ entries: ['scripts/merge-ai-prs.mjs'], env: { WE_DAEMON_REBUILD_AS_JOB: '0' }, settings })).toBe(false);
    expect(resolveRebuildAsJob({ entries: [], env: { WE_DAEMON_REBUILD_AS_JOB: '1' }, settings })).toBe(true);
  });

  it('builds the ready-only CLI argv and parses its last JSON line', () => {
    expect(rebuildChildArgs({ root: '/c', entries: ['scripts/merge-ai-prs.mjs'], mainOnly: true }, '/s/cli.mjs'))
      .toEqual(['/s/cli.mjs', '--clone=/c', '--ready-only', '--json', '--entry=scripts/merge-ai-prs.mjs', '--main-only']);
    expect(parseRebuildChildOutput('noise\n{"reason":"x"}\n{"reason":"ready-recorded","readyRecorded":true}\n'))
      .toEqual({ reason: 'ready-recorded', readyRecorded: true });
    expect(parseRebuildChildOutput('no json')).toBeNull();
  });
});

// live 2026-10-11 rebuild-job livelock.
describe('detached rebuild lock wait', () => {
  it.each([undefined, 42])('uses the job wait at prepare and finalize, with caller override %s', async (waitMs) => {
    const { originDir, cloneDir, env } = makeFixture();
    advanceMain(originDir, (dir) => writeFile(dir, 'wait.txt', 'wait\n'));
    const before = head(cloneDir);
    let clock = Date.now();
    const reader = { owner: 'sibling', lockRoot: env.WE_DAEMON_CLONE_LOCK_ROOT };
    const startTick = () => expect(acquireRead(cloneDir, { ...reader, nowMs: clock }).ok).toBe(true);
    startTick();
    const waits = [];
    const r = await rebuildClone({
      root: cloneDir, env, readyOnly: true, log: quietLog,
      now: () => clock,
      sleep: async (ms) => { clock += ms; releaseRead(cloneDir, reader); },
      lockOpts: {
        pollMs: 1, ...(waitMs === undefined ? {} : { waitMs }),
        onBlocked: ({ waitMs: actual }) => waits.push(actual),
      },
      runSmoke: async () => { startTick(); return PASS; },
      prState: async () => null,
    });
    expect(waits).toEqual([waitMs ?? 900_000, waitMs ?? 900_000]);
    expect(r.reason).toBe('ready-recorded');
    expect(head(cloneDir)).toBe(before);
  });

  it('allows fifteen minutes for the job without changing foreground waits', () => {
    expect(rebuildLease.REBUILD_JOB_LOCK_WAIT_ENV).toBe('WE_DAEMON_REBUILD_JOB_LOCK_WAIT_MS');
    expect(rebuildLease.DEFAULT_REBUILD_JOB_LOCK_WAIT_MS).toBe(15 * 60_000);
    expect(rebuildLease.rebuildLockWaitMs({ env: {}, readyOnly: true })).toBe(900_000);
    expect(rebuildLease.rebuildLockWaitMs({ env: {} })).toBe(60_000);
    expect(rebuildLease.rebuildLockWaitMs({ env: {}, starvedCount: 3 })).toBe(180_000);
  });

  it('honours positive overrides and never shortens the normal computed wait', () => {
    const wait = (env) => rebuildLease.rebuildLockWaitMs({ env, readyOnly: true, starvedCount: 3 });
    expect(wait({ WE_DAEMON_REBUILD_JOB_LOCK_WAIT_MS: '1200000' })).toBe(1_200_000);
    expect(wait({ WE_DAEMON_REBUILD_JOB_LOCK_WAIT_MS: '1' })).toBe(180_000);
    expect(wait({ WE_DAEMON_REBUILD_LOCK_WAIT_MS: '1500000' })).toBe(1_500_000);
    for (const value of ['0', '-1', 'invalid']) {
      expect(wait({ WE_DAEMON_REBUILD_JOB_LOCK_WAIT_MS: value })).toBe(900_000);
    }
  });
});
