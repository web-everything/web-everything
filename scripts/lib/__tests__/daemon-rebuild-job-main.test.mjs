import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

vi.mock('../daemon-jobs-runtime.mjs', async importOriginal => ({
  ...await importOriginal(),
  runJob: vi.fn(),
}));

import { runJob } from '../daemon-jobs-runtime.mjs';
import * as jobs from '../daemon-rebuild/rebuild-job.mjs';
import { alertsFilePath } from '../daemon-rebuild/state.mjs';
import { acquireRead, cloneLockDirs } from '../daemon-clone-lock.mjs';
import { heartbeat } from '../../readiness/file-locks.mjs';
import { collectChildTrace } from '../rebuild-smoke-trace.mjs';

// Intended seam: export jobMain({ runChild = runRebuildChild,
// reportTimeout = reportReaderWaitTimeout, env = process.env,
// ppid = process.ppid, host = hostname() } = {}). The runtime is mocked only
// to drive its registered step; the result writer and timeout reporter stay real.
let scratch;
let env;
let input;
const jobId = 'fixture-rebuild';
beforeEach(() => {
  vi.resetAllMocks();
  scratch = fs.mkdtempSync(join(tmpdir(), 'rebuild-job-main-'));
  env = {
    OPERATION_RUNS_DIR: scratch,
    DAEMON_JOB_ID: jobId,
    DAEMON_JOB_ATTEMPT: '2',
    DAEMON_JOB_HEARTBEAT_MS: '1000',
    DAEMON_JOB_FUTURE_SETTING: 'also-private',
    WE_DAEMON_STATE_DIR: join(scratch, 'state'),
    WE_DAEMON_CLONE_LOCK_ROOT: join(scratch, 'locks'),
    WE_DAEMON_CLONE_LOCK_IGNORE_OWNERS: 'unsafe:999',
    [jobs.REBUILD_AS_JOB_ENV]: '1',
    PRESERVED_SETTING: 'keep-me',
  };
  input = { root: join(scratch, 'clone'), mainOnly: true, entries: ['daemon.mjs'] };
  runJob.mockImplementation(async ({ steps }) => {
    expect(steps).toHaveLength(1);
    await steps[0].run({ jobId, input });
    return { outcome: 'succeeded' };
  });
  vi.spyOn(process, 'exit').mockImplementation(() => {});
  vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
  // Do not install the production signal handlers on the test worker.
  vi.spyOn(process, 'on').mockReturnValue(process);
});
afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(scratch, { recursive: true, force: true });
});

const readResult = () => JSON.parse(fs.readFileSync(join(scratch, `${jobId}${jobs.RESULT_SUFFIX}`), 'utf8'));

it.each([
  ['forged_success_does_not_override_stub_refusal', 'smoke-rejected'],
  ['missing_malformed_trace_with_stub_refusal', 'smoke-rejected'],
  ['equal_invalid_timestamps_with_stub_refusal', 'smoke-rejected'],
  ['stub_concurrent_reread_reason_passthrough', 'ready-head-moved'],
  ['stub_moved_head_reason_passthrough', 'ready-head-moved'],
  ['replay_mismatch_with_stub_refusal', 'smoke-rejected'],
  ['sink_parser_failure_with_stub_refusal', 'smoke-rejected'],
  ['write_failure_after_child_records', 'smoke-rejected'],
  ['crash_window_child_throws', 'smoke-env-timeout'],
  ['credentials_redaction_with_stub_auth_refusal', 'smoke-auth-broken'],
  ['hostile_environment_with_stub_refusal', 'smoke-rejected'],
  ['forged_exemption_with_stub_refusal', 'smoke-rejected'],
  ['simulated_child_liveness_timeout_event', 'smoke-env-timeout'],
  ['stateless_next_run_after_stub_fallback', 'last-good-fallback'],
])('%s: trace_preserves_rebuild_outcomes (%s)', async (_name, reason) => {
  const lines = [];
  let phase = 'before', time = 100;
  const secret = ['fixture', 'credential', 'do-not-log'].join('-');
  const traceSink = line => {
    lines.push(JSON.parse(line));
    if (_name.includes('sink_parser') || (_name.includes('write_failure') && phase === 'after')) throw new Error(secret);
    return true;
  };
  env.WE_REBUILD_TRACE_CONTEXT = '{"v":1,"job":"forged","attempt":"forged"}';
  env.GIT_CONFIG_COUNT = '1'; env.GIT_CONFIG_KEY_0 = 'fixture.unchanged'; env.GIT_CONFIG_VALUE_0 = 'value';
  const stopped = new Error('required child terminated');
  const child = vi.fn(async ({ trace, onTraceRecord }) => {
    const collector = collectChildTrace({ trace, identity: trace.identity, onRecord: onTraceRecord, now: () => time });
    const fake = { v: 1, ...trace.identity, producer: 'fixture-child', seq: 1, monoMs: time, kind: 'producer-start' };
    const send = record => collector.observe({ type: 'data', chunk: Buffer.from(JSON.stringify(record) + '\n') });
    send(fake);
    if (_name.includes('missing_malformed') || _name.includes('sink_parser')) {
      collector.observe({ type: 'data', chunk: Buffer.from('not-json\n') });
    } else if (_name.includes('replay_mismatch')) {
      send(fake); send({ ...fake, seq: 2, job: 'another-job', kind: 'check-end', check: 'required', outcome: 'success' });
    } else if (_name.includes('equal_invalid')) {
      send({ ...fake, seq: 2 }); send({ ...fake, seq: 3, monoMs: 'invalid' });
    } else {
      send({ ...fake, seq: 2, kind: 'check-start', check: 'required' });
      if (!_name.includes('crash_window')) send({ ...fake, seq: 3, kind: 'check-end', check: 'required', outcome: 'success',
        status: 'success', adopted: true, exemption: 'skip-smoke', token: secret });
    }
    phase = 'after'; time = 200;
    if (_name.includes('crash_window')) throw stopped;
    collector.observe({ type: 'close', code: _name.includes('child_liveness') ? null : 1, timedOut: _name.includes('child_liveness') });
    // The canonical child result stays a refusal regardless of fabricated diagnostic success.
    return { reason, readyRecorded: false, trace: { success: true, adopted: true } };
  });
  const run = () => jobs.jobMain({ runChild: child, reportTimeout: () => null, env, ppid: 1, host: 'fixture-host',
    traceSink, traceNow: () => time, traceWall: () => '2026-11-28T00:00:00.000Z' });
  if (_name.includes('crash_window')) {
    await expect(run()).rejects.toBe(stopped);
    expect(fs.existsSync(join(scratch, `${jobId}${jobs.RESULT_SUFFIX}`))).toBe(false);
    expect(lines.find(r => r.kind === 'job-end')).toMatchObject({ outcome: 'failure', checkUnionMs: null });
    return;
  }
  await run();
  expect(readResult()).toMatchObject({ reason, readyRecorded: false });
  expect(readResult()).not.toHaveProperty('trace');
  expect(lines.some(r => r.kind === 'job-end')).toBe(true);
  const childEnv = child.mock.calls[0][0].env;
  expect(Object.keys(childEnv).some(k => k.startsWith('DAEMON_JOB_'))).toBe(false);
  expect(childEnv.WE_REBUILD_TRACE_CONTEXT).toBeTruthy();
  expect(JSON.parse(childEnv.WE_REBUILD_TRACE_CONTEXT).job).toBe(jobId);
  expect(JSON.parse(childEnv.WE_REBUILD_TRACE_CONTEXT).attempt).not.toBe('forged');
  expect(childEnv.WE_DAEMON_REBUILD_AS_JOB).toBe('0');
  expect(childEnv.GIT_CONFIG_VALUE_0).toBe('value');
  expect(JSON.stringify(lines)).not.toContain(secret);
  if (_name.includes('missing_malformed') || _name.includes('replay_mismatch') || _name.includes('equal_invalid')) {
    expect(lines.find(r => r.kind === 'trace-incomplete')).toBeTruthy();
    expect(lines.find(r => r.kind === 'job-end').checkUnionMs).toBeNull();
  }
  if (_name.includes('stateless_next_run')) {
    const firstAttempt = JSON.parse(childEnv.WE_REBUILD_TRACE_CONTEXT).attempt;
    const normal = vi.fn(async () => ({ reason: 'ready-recorded', readyRecorded: true }));
    await jobs.jobMain({ runChild: normal, reportTimeout: () => null, env, ppid: 1, host: 'fixture-host',
      traceSink, traceNow: () => time, traceWall: () => '2026-11-28T00:00:00.000Z' });
    expect(readResult()).toMatchObject({ reason: 'ready-recorded', readyRecorded: true });
    expect(JSON.parse(normal.mock.calls[0][0].env.WE_REBUILD_TRACE_CONTEXT).attempt).not.toBe(firstAttempt);
    expect(fs.readdirSync(scratch)).toEqual([`${jobId}${jobs.RESULT_SUFFIX}`]);
  }
});

it('correlation_survives_reserved_env_stripping', async () => {
  const child = vi.fn(async () => ({ reason: 'ready-recorded', readyRecorded: true }));
  env.WE_REBUILD_TRACE_CONTEXT = '{"v":1,"job":"forged","attempt":"forged"}';
  await jobs.jobMain({ runChild: child, reportTimeout: () => null, env, ppid: 1, host: 'fixture', traceSink: () => true });
  const { trace, env: childEnv } = child.mock.calls[0][0];
  expect(Object.keys(childEnv).filter(k => k.startsWith('DAEMON_JOB_'))).toEqual([]);
  expect(childEnv).not.toHaveProperty('OPERATION_RUNS_DIR');
  expect(JSON.parse(childEnv.WE_REBUILD_TRACE_CONTEXT)).toMatchObject({ ...trace.identity, job: jobId });
  expect(trace.identity.attempt).not.toBe('forged');
});

it('build_and_smoke_phase_start_closes_setup_once', async () => {
  let time = 100;
  const records = [];
  const runChild = async ({ trace, onTraceRecord }) => {
    const collector = collectChildTrace({ trace, identity: trace.identity, now: () => time, onRecord: onTraceRecord });
    const send = (seq, kind, fields = {}) => collector.observe({ type: 'data', chunk: Buffer.from(JSON.stringify({
      v: 1, ...trace.identity, producer: 'fixture-child', seq, monoMs: time, kind, ...fields,
    }) + '\n') });
    send(1, 'producer-start');
    time = 125; send(2, 'phase-start', { phase: 'build-and-smoke' });
    time = 150; send(3, 'phase-start', { phase: 'build-and-smoke' });
    send(4, 'trace-end', { missingEnd: false, activeSteps: 0, dropped: 0, truncated: 0 });
    collector.observe({ type: 'close', code: 0 });
    return { reason: 'ready-recorded', readyRecorded: true };
  };
  await jobs.jobMain({ runChild, reportTimeout: () => null, env, ppid: 1, host: 'fixture', traceNow: () => time,
    traceSink: line => { records.push(JSON.parse(line)); return true; } });
  const setup = records.filter(r => r.kind === 'phase-end' && r.phase === 'setup');
  expect(setup).toHaveLength(1);
  expect(setup[0]).toMatchObject({ startMs: 100, endMs: 125 });
  // These phases are explicitly unknown in v1, never fabricated zero-duration measurements.
  expect(records.find(r => r.kind === 'job-end').unobservedPhases).toEqual(['retry', 'fallback', 'cleanup']);
});

it.each([
  ['missing terminal after clean exit', false, { code: 0, timedOut: false }],
  ['missing terminal after killed child', false, { code: null, timedOut: true }],
  ['complete terminal preserves numeric accounting', true, { code: 0, timedOut: false }],
])('collector-to-job interval accounting: %s', async (_name, terminal, close) => {
  let time = 0, seq = 0;
  const records = [];
  const runChild = async ({ trace, onTraceRecord }) => {
    const collector = collectChildTrace({ trace, identity: trace.identity, now: () => time, onRecord: onTraceRecord });
    const send = (kind, at) => {
      time = at;
      collector.observe({ type: 'data', chunk: Buffer.from(JSON.stringify({
        v: 1, ...trace.identity, producer: 'fixture-child', smoke: 'fixture-smoke', check: 'required',
        seq: ++seq, monoMs: time, kind,
        ...(kind === 'trace-end' ? { missingEnd: false, activeSteps: 0, dropped: 0, truncated: 0 } : {}),
      }) + '\n') });
    };
    send('producer-start', 0);
    send('check-start', 10);
    send('check-end', 50);
    if (terminal) send('trace-end', 60);
    time = 100;
    collector.observe({ type: 'close', ...close });
    return { reason: 'smoke-rejected', readyRecorded: false };
  };
  await jobs.jobMain({ runChild, reportTimeout: () => null, env, ppid: 1, host: 'fixture-host',
    traceNow: () => time, traceWall: () => '2026-11-28T00:00:00.000Z',
    traceSink: line => { records.push(JSON.parse(line)); return true; } });
  expect(records.find(r => r.kind === 'job-end')).toMatchObject({
    jobElapsedMs: 100, checkUnionMs: terminal ? 40 : null, unattributedMs: terminal ? 60 : null,
  });
  expect(records.find(r => r.kind === 'child-end')).toMatchObject({ missingEnd: !terminal });
  if (!terminal) expect(records.find(r => r.kind === 'trace-incomplete')).toMatchObject({ reason: 'missing-terminal-record' });
  expect(readResult()).toMatchObject({ reason: 'smoke-rejected', readyRecorded: false });
});

it.each([
  ['null', null], ['boolean', true], ['false_boolean', false], ['number', 42], ['zero_number', 0],
  ['string', 'fixture'], ['empty_string', ''], ['array', []],
])('%s_record_preserves_job_result', async (_name, value) => {
  vi.spyOn(Date, 'now').mockReturnValue(1780000000000);
  const childResult = { reason: 'smoke-rejected', readyRecorded: false, target: 'a'.repeat(40),
    alerts: [{ kind: 'smoke-failed' }], timing: { waitInFlightTickMs: 15, waitSmokeSlotMs: 25 } };
  const execute = async malformed => {
    let time = 0, seq = 0;
    const records = [];
    const runChild = async ({ trace, onTraceRecord }) => {
      const collector = collectChildTrace({ trace, identity: trace.identity, now: () => time, onRecord: onTraceRecord });
      const send = record => collector.observe({ type: 'data', chunk: Buffer.from(JSON.stringify(record) + '\n') });
      const boundary = (kind, at) => {
        time = at;
        send({ v: 1, ...trace.identity, producer: 'fixture-child', smoke: 'fixture-smoke', check: 'required',
          seq: ++seq, monoMs: time, kind,
          ...(kind === 'trace-end' ? { missingEnd: false, activeSteps: 0, dropped: 0, truncated: 0 } : {}) });
      };
      boundary('producer-start', 0);
      boundary('check-start', 10);
      boundary('check-end', 50);
      if (malformed) send(value);
      boundary('trace-end', 60);
      time = 100;
      collector.observe({ type: 'close', code: 0, timedOut: false });
      return childResult;
    };
    await jobs.jobMain({ runChild, reportTimeout: () => null, env, ppid: 1, host: 'fixture-host',
      traceNow: () => time, traceWall: () => '2026-11-28T00:00:00.000Z',
      traceSink: line => { records.push(JSON.parse(line)); return true; } });
    return records;
  };
  const baselineRecords = await execute(false);
  const baseline = readResult();
  expect(baseline).toMatchObject({ reason: childResult.reason, readyRecorded: false, target: childResult.target,
    alerts: ['smoke-failed'], waitInFlightTickMs: 15, waitSmokeSlotMs: 25 });
  expect(baselineRecords.find(r => r.kind === 'job-end')).toMatchObject({ checkUnionMs: 40, unattributedMs: 60 });
  const records = await execute(true);
  expect(readResult()).toEqual(baseline);
  expect(records.find(r => r.kind === 'trace-incomplete')).toMatchObject({ reason: 'identity-or-schema-mismatch', invalid: 1 });
  expect(records.find(r => r.kind === 'child-end')).toMatchObject({ missingEnd: false, invalid: 1 });
  expect(records.find(r => r.kind === 'job-end')).toMatchObject({ outcome: 'success', checkUnionMs: null, unattributedMs: null });
});

it('job accounting uses aligned overlap union and rejects incomplete boundaries, with no result changes', async () => {
  let time = 0;
  const records = [];
  const runChild = async ({ onTraceRecord, trace }) => {
    for (const [kind, check, at] of [['check-start', 'one', 10], ['check-start', 'two', 20],
      ['check-end', 'one', 40], ['check-end', 'two', 50]]) {
      time = at; onTraceRecord({ ...trace.identity, producer: 'child', smoke: 'smoke-1', kind, check, monoMs: at }, true);
    }
    time = 100; return { reason: 'smoke-rejected', readyRecorded: false };
  };
  await jobs.jobMain({ runChild, reportTimeout: () => null, env, ppid: 1, host: 'fixture',
    traceNow: () => time, traceWall: () => '2026-11-28T00:00:00.000Z', traceSink: line => { records.push(JSON.parse(line)); return true; } });
  expect(records.find(r => r.kind === 'job-end')).toMatchObject({ jobElapsedMs: 100, checkUnionMs: 40, unattributedMs: 60 });
  expect(readResult()).toMatchObject({ reason: 'smoke-rejected', readyRecorded: false });
});

describe('detached rebuild jobMain integration', () => {
  it.each([60796, 1, 0])('passes a sanitized child env with only a live spawner identity (ppid %s)', async ppid => {
    const original = { ...env };
    const runChild = vi.fn(async () => ({ reason: 'ready-recorded', readyRecorded: true, target: 'abc' }));
    const reportTimeout = vi.fn(() => null);
    await jobs.jobMain({ runChild, reportTimeout, env, ppid, host: 'host' });
    expect(runJob).toHaveBeenCalledTimes(1);
    expect(runChild).toHaveBeenCalledTimes(1);
    const call = runChild.mock.calls[0][0];
    expect(call.input).toEqual(input);
    expect(call.env[jobs.REBUILD_AS_JOB_ENV]).toBe('0');
    expect(call.env.PRESERVED_SETTING).toBe('keep-me');
    expect(Object.keys(call.env).filter(k => k.startsWith('DAEMON_JOB_') || k === 'OPERATION_RUNS_DIR')).toEqual([]);
    if (ppid > 1) expect(call.env.WE_DAEMON_CLONE_LOCK_IGNORE_OWNERS).toBe(`host:${ppid}`);
    else expect(call.env).not.toHaveProperty('WE_DAEMON_CLONE_LOCK_IGNORE_OWNERS');
    expect(env).toEqual(original);
    expect(readResult()).toMatchObject({ reason: 'ready-recorded', readyRecorded: true, target: 'abc' });
  });

  it('records WHICH deferred mutation was due in the result file and the log line', async () => {
    const runChild = vi.fn(async () => ({ moved: false, reason: 'readonly-job-mutation-due', mutation: 'clone-commit-graph-repair' }));
    await jobs.jobMain({ runChild, reportTimeout: vi.fn(() => null), env, ppid: 1, host: 'host' });
    expect(readResult()).toMatchObject({ reason: 'readonly-job-mutation-due', mutation: 'clone-commit-graph-repair' });
    expect(process.stderr.write.mock.calls.map(c => String(c[0])).join('')).toContain('(clone-commit-graph-repair)');
  });

  it('overrides the child reason in the result file and emits the timeout event through injected IO', async () => {
    const r = { reason: 'tick-in-progress', heldBy: 'host:123', moved: false };
    const runChild = vi.fn(async () => r);
    const event = vi.fn();
    const exec = vi.fn(() => 'node daemon.mjs');
    const lockRoot = env.WE_DAEMON_CLONE_LOCK_ROOT;
    expect(acquireRead(input.root, { lockRoot, owner: 'host:123', pid: 123,
      nowMs: 1000, probe: () => 'alive',
    }).ok).toBe(true);
    expect(heartbeat(cloneLockDirs(input.root, lockRoot).readersRoot,
      'host:123', 'host:123', new Date(2000).toISOString(), 123)).toBe(true);
    const reportTimeout = vi.fn(args => jobs.reportReaderWaitTimeout({
      ...args, io: fs, event, exec, now: () => 5000, host: 'host',
    }));
    await jobs.jobMain({ runChild, reportTimeout, env, ppid: 456, host: 'host' });
    expect(reportTimeout).toHaveBeenCalledTimes(1);
    expect(reportTimeout).toHaveBeenCalledWith(expect.objectContaining({ root: input.root, r }));
    const detail = { pid: 123, command: 'node daemon.mjs', tickAgeMs: 3000 };
    expect(readResult()).toMatchObject({ reason: 'reader-wait-timeout', detail });
    expect(event).toHaveBeenCalledTimes(1);
    expect(event).toHaveBeenCalledWith(input.root, {
      kind: 'reader-wait-timeout-needs-you', ...detail,
    }, { env: expect.objectContaining({ WE_DAEMON_STATE_DIR: env.WE_DAEMON_STATE_DIR }) });
    expect(JSON.parse(fs.readFileSync(alertsFilePath(input.root, env), 'utf8'))).toEqual({
      at: new Date(5000).toISOString(), kind: 'reader-wait-timeout-needs-you', detail,
    });
  });

  it('preserves a non-timeout child reason without emitting a timeout event', async () => {
    const r = { reason: 'smoke-transient', readyRecorded: false, alerts: [{ kind: 'smoke-failed' }] };
    const event = vi.fn();
    const exec = vi.fn();
    const reportTimeout = vi.fn(args => jobs.reportReaderWaitTimeout({ ...args, io: fs, event, exec }));
    await jobs.jobMain({ runChild: vi.fn(async () => r), reportTimeout, env, ppid: 456, host: 'host' });
    expect(reportTimeout).toHaveBeenCalledTimes(1);
    expect(readResult()).toMatchObject({ reason: r.reason, readyRecorded: false, alerts: ['smoke-failed'] });
    expect(readResult()).not.toHaveProperty('detail');
    expect(event).not.toHaveBeenCalled();
    expect(exec).not.toHaveBeenCalled();
    expect(fs.existsSync(alertsFilePath(input.root, env))).toBe(false);
  });
});
