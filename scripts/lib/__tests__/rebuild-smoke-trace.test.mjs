import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runBounded } from '../bounded-child.mjs';
import { Writable } from 'node:stream';

const dirs = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });
const scratch = () => { const dir = mkdtempSync(join(tmpdir(), 'smoke-trace-')); dirs.push(dir); return dir; };
const identity = { job: 'job-fixture', attempt: 'attempt-fixture', smoke: 'smoke-fixture', check: 'reconcile-dry-run', pass: 'pass-fixture', repo: 'we' };
const moduleUrl = pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), '..', 'rebuild-smoke-trace.mjs')).href;
async function fixture(sink, producer = 'producer-fixture') {
  const mod = await import('../rebuild-smoke-trace.mjs');
  let time = 0;
  const records = [];
  const trace = mod.createSmokeTrace({ identity, producer, now: () => time,
    wall: () => '2026-11-28T00:00:00.000Z', sink: sink ?? (line => { records.push(JSON.parse(line)); return true; }) });
  return { mod, trace, records, advance: ms => { time += ms; } };
}

async function collectorFixture() {
  const f = await fixture();
  const observations = [], sequences = new Map();
  const collector = f.mod.collectChildTrace({ trace: f.trace, identity, now: () => 100, startedMs: 0,
    onRecord: (...args) => observations.push(args) });
  const send = (producer, kind, fields = {}) => {
    const seq = fields.seq ?? (sequences.get(producer) ?? 0) + 1;
    sequences.set(producer, seq);
    collector.observe({ type: 'data', chunk: Buffer.from(JSON.stringify({
      v: 1, ...identity, producer, seq, monoMs: 50, kind, ...fields,
    }) + '\n') });
  };
  const end = (producer, fields = {}) => send(producer, 'trace-end', {
    missingEnd: false, activeSteps: 0, dropped: 0, truncated: 0, ...fields,
  });
  const close = () => {
    collector.observe({ type: 'close', code: 0 });
    return { childEnd: f.records.findLast(r => r.kind === 'child-end'), status: observations.at(-1) };
  };
  return { ...f, collector, send, end, close };
}

describe('collector completeness and terminal reserve', () => {
  it('saturating_nested_gh_relays_preserve_root_check_boundaries_and_union', async () => {
    const f = await fixture();
    const outer = await fixture(undefined, 'job-producer');
    const observed = [];
    const collector = f.mod.collectChildTrace({ trace: outer.trace, identity, now: () => 100,
      startedMs: 0, onRecord: (...args) => observed.push(args) });
    f.trace.emit('check-start');
    // Several ordinary children collectively exceed the root's relay allowance.
    for (let pass = 0; pass < 4; pass++) {
      const nested = f.mod.collectChildTrace({ trace: f.trace, identity, now: () => 100, startedMs: 0 });
      const child = f.mod.createSmokeTrace({ identity, producer: `child-${pass}`, now: () => 0,
        sink: line => { nested.observe({ type: 'data', chunk: Buffer.from(line) }); return true; } });
      for (let call = 0; call < 600; call++) child.gh.invoke(['pr', 'list'], 'requested', () => child.gh.attempt(() => {}));
      child.finish('success');
      nested.observe({ type: 'close', code: 0 });
    }
    f.advance(80);
    expect(f.trace.emit('check-end')).toBe(true);
    f.trace.finish('success');
    expect(f.trace.stats().dropped).toBeGreaterThan(0);
    expect(f.trace.stats().bytes).toBeLessThanOrEqual(f.mod.TRACE_LIMITS.bytes);
    for (const record of f.records) collector.observe({ type: 'data', chunk: Buffer.from(JSON.stringify(record) + '\n') });
    collector.observe({ type: 'close', code: 0 });
    expect(observed.at(-1)).toEqual([null, true, false]);
    const boundaries = observed.map(([r]) => r).filter(r => r?.producer === 'producer-fixture' && r.kind.startsWith('check-'));
    expect(boundaries.map(r => r.kind)).toEqual(['check-start', 'check-end']);
    expect(outer.records.filter(r => r.kind === 'check-start' || r.kind === 'check-end').map(r => r.kind))
      .toEqual(['check-start', 'check-end']);
    expect(f.mod.summarizeJobIntervals({ startMs: 0, endMs: 100, aligned: observed.at(-1)[1],
      intervals: [{ startMs: boundaries[0].monoMs, endMs: boundaries[1].monoMs }] }))
      .toMatchObject({ checkUnionMs: 80, unattributedMs: 20 });
  });

  it('collector_failure_reason_survives_projection', async () => {
    const { trace, records } = await fixture();
    trace.emit('trace-incomplete', { reason: 'collector-observer-failed' });
    expect(records.at(-1)).toMatchObject({ kind: 'trace-incomplete', reason: 'collector-observer-failed' });
  });

  it('log_sink_caps_buffer_and_resumes_after_drain', async () => {
    const { mod } = await fixture();
    const pending = [];
    const stream = new Writable({ highWaterMark: 1, write: (_chunk, _encoding, done) => pending.push(done) });
    const sink = mod.logTraceSink(stream);
    const line = 'é'.repeat(500) + '\n';
    const size = Buffer.byteLength(`rebuild-smoke-trace ${line}`);
    const capacity = Math.floor(mod.TRACE_LIMITS.bufferBytes / size);
    for (let n = 0; n < capacity; n++) expect(sink(line)).toBe(true);
    expect(stream.writableLength).toBe(capacity * size);
    for (let n = 0; n < 20; n++) expect(sink(line)).toBe(false);
    expect(stream.writableLength).toBe(capacity * size);
    for (let n = 0; n < capacity; n++) pending.shift()();
    expect(stream.writableLength).toBe(0);
    expect(sink(line)).toBe(true);
    pending.shift()();
    stream.destroy();
    expect(sink(line)).toBe(false);
    expect(mod.logTraceSink({ write() { throw new Error('closed log'); } })(line)).toBe(false);
  });

  it.each([0, 3])('log_sink_non_draining_buffer_is_bounded_and_preserves_child_outcome: exit %s', async status => {
    const { mod } = await fixture();
    const stream = new Writable({ write() { /* Deliberately never drain. */ } });
    const trace = mod.createSmokeTrace({ identity, sink: mod.logTraceSink(stream) });
    for (let n = 0; n < 100; n++) trace.emit('gh-checkpoint');
    const buffered = stream.writableLength;
    expect(buffered).toBeLessThanOrEqual(mod.TRACE_LIMITS.bufferBytes);
    expect(trace.stats().dropped).toBeGreaterThan(0);
    const result = runBounded(process.execPath, ['-e', `process.stdout.write('original');
      process.stderr.write('original error'); process.exitCode = ${status};`], {
      env: {}, timeoutMs: 5000, observer: mod.collectChildTrace({ trace, identity }).observe,
    });
    if (status === 0) await expect(result).resolves.toBe('original');
    else await expect(result).rejects.toMatchObject({ status, stdout: 'original', stderr: 'original error' });
    expect(stream.writableLength).toBeLessThanOrEqual(mod.TRACE_LIMITS.bufferBytes);
    stream.destroy();
  });

  it('partial_write_discards_line_and_recovers', async () => {
    const f = await collectorFixture();
    const record = { v: 1, ...identity, producer: 'root', seq: 1, monoMs: 50, kind: 'producer-start' };
    const line = Buffer.from(JSON.stringify(record) + '\n');
    // Bytes left on the pipe by a short write, followed by the next whole write.
    const shortWrite = line.subarray(0, 37);
    f.collector.observe({ type: 'data', chunk: shortWrite });
    f.collector.observe({ type: 'data', chunk: line });
    f.collector.observe({ type: 'data', chunk: line });
    f.end('root', { seq: 2 });
    expect(f.close().childEnd).toMatchObject({ incomplete: true, invalid: 1 });
    expect(f.records.filter(r => r.producer === 'root' && r.kind === 'producer-start')).toHaveLength(1);
    expect(f.records.filter(r => r.reason === 'malformed-record')).toHaveLength(1);
  });

  it.each(['records', 'bytes'])('counters_continue_after_trace_saturation: %s', async cap => {
    const f = await fixture();
    const fields = cap === 'bytes' ? { gh: { slowest: Array.from({ length: 5 }, () => ({ operation: 'pr.list', elapsedMs: 1 })) } } : {};
    for (let n = 0; n < f.mod.TRACE_LIMITS.records; n++) f.trace.emit('gh-checkpoint', fields);
    expect(f.trace.stats().dropped).toBeGreaterThan(0);
    if (cap === 'records') expect(f.trace.stats().records).toBe(f.mod.TRACE_LIMITS.records - 4);
    else expect(f.trace.stats().records).toBeLessThan(f.mod.TRACE_LIMITS.records - 4);
    for (let n = 0; n < 3; n++) f.trace.gh.invoke(['pr', 'list'], 'requested', () => {
      f.trace.gh.waitFor('queue', () => f.advance(7));
      f.trace.gh.attempt(() => f.advance(5));
      f.trace.gh.waitFor('backoff', () => f.advance(11));
    });
    f.trace.finish('success');
    expect(f.records.at(-1)).toMatchObject({ kind: 'trace-end', gh: { logical: 3, attempts: 3,
      elapsedMs: 69, attemptElapsedMs: 15, queueMs: 21, backoffMs: 33, inFlight: 0, attemptInFlight: 0 } });
  });

  it.each(['missingEnd', 'activeSteps', 'dropped', 'truncated', 'all'])('trace-end without required field %s is incomplete', async missing => {
    const f = await collectorFixture();
    f.send('root', 'producer-start');
    const fields = { missingEnd: false, activeSteps: 0, dropped: 0, truncated: 0 };
    for (const field of ['missingEnd', 'activeSteps', 'dropped', 'truncated']) {
      if (missing === field || missing === 'all') delete fields[field];
    }
    f.send('root', 'trace-end', fields);
    const { childEnd, status } = f.close();
    expect(childEnd).toMatchObject({ missingEnd: true, incomplete: true });
    expect(status).toEqual([null, false, false]);
    expect(f.records.filter(r => r.reason === 'missing-terminal-record')).toHaveLength(1);
  });

  it.each([null, 0, 'false', {}, [], true])('trace-end requires literal false missingEnd: %j', async missingEnd => {
    const f = await collectorFixture();
    f.send('root', 'producer-start');
    f.end('root', { missingEnd });
    expect(f.close().childEnd).toMatchObject({ missingEnd: true, incomplete: true });
  });

  it.each([
    ['trace-incomplete', { reason: 'missing-terminal-record' }],
    ['child-end', { missingEnd: true, invalid: 0 }],
    ['child-end', { missingEnd: false, invalid: 1 }],
    ['step-interrupted', { sourceProducer: 'nested', stepId: 1, lowerBoundMs: 10 }],
  ])('relayed_nested_incompleteness_marks_incomplete_keeps_root_union: %s %j', async (kind, fields) => {
    const f = await collectorFixture();
    f.send('root', 'producer-start');
    f.send('root', kind, fields); f.send('root', kind, fields);
    f.end('root');
    const { childEnd, status } = f.close();
    expect(childEnd).toMatchObject({ incomplete: true, missingEnd: false, invalid: 0 });
    expect(status).toEqual([null, true, false]);
    expect(f.records.filter(r => r.reason === 'nested-incomplete')).toHaveLength(1);
  });

  it.each([['root', 3], ['root', 2], ['nested', 3], ['nested', 2]])(
    'root_sequence_gap_nulls_union_relayed_gap_marks_incomplete: %s starts at %i', async (producer, first) => {
      const f = await collectorFixture();
      f.send('root', 'producer-start', producer === 'root' && first === 3 ? { seq: first } : {});
      if (producer === 'nested') f.send(producer, 'producer-start', { seq: first === 3 ? 3 : 1 });
      f.send(producer, 'gh-checkpoint', { seq: first === 3 ? 5 : 3 });
      f.end(producer);
      if (producer !== 'root') f.end('root');
      const { childEnd, status } = f.close();
      expect(childEnd.incomplete).toBe(true);
      expect(status).toEqual([null, producer !== 'root', false]);
      expect(f.records.filter(r => r.reason === 'sequence-gap')).toHaveLength(1);
    });

  it.each([['root', 'dropped'], ['root', 'truncated'], ['nested', 'dropped'], ['nested', 'truncated']])(
    'producer_drop_or_truncation_marks_incomplete: %s %s', async (producer, counter) => {
      const f = await collectorFixture();
      f.send('root', 'producer-start');
      if (producer !== 'root') f.send(producer, 'producer-start');
      f.end(producer, { [counter]: 1 });
      if (producer !== 'root') f.end('root');
      const { childEnd, status } = f.close();
      expect(childEnd).toMatchObject({ incomplete: true, missingEnd: producer === 'root' });
      expect(status).toEqual([null, producer !== 'root', false]);
      expect(f.records.filter(r => r.reason === 'producer-missing-terminal')).toHaveLength(1);
    });

  it.each([false, true])('trace_end_with_open_steps_is_not_terminal: missingEnd=%s', async missingEnd => {
    const f = await collectorFixture();
    f.send('root', 'producer-start');
    f.end('root', { activeSteps: 1, missingEnd });
    const { childEnd } = f.close();
    expect(childEnd).toMatchObject({ missingEnd: true, incomplete: true });
    expect(f.records.filter(r => r.reason === 'missing-terminal-record')).toHaveLength(1);
  });

  it('every_observed_producer_needs_clean_trace_end', async () => {
    const f = await collectorFixture();
    f.send('root', 'producer-start');
    f.send('nested-one', 'producer-start'); f.send('nested-two', 'producer-start');
    f.end('root');
    const { childEnd, status } = f.close();
    expect(childEnd).toMatchObject({ missingEnd: false, incomplete: true });
    expect(status).toEqual([null, true, false]);
    expect(f.records.filter(r => r.reason === 'producer-missing-terminal')).toHaveLength(1);
  });

  it('relayed_terminals_never_spend_reserved_capacity', async () => {
    const { mod, trace, records } = await fixture();
    for (let n = 0; n < mod.TRACE_LIMITS.records; n++) trace.emit('gh-checkpoint');
    for (let n = 0; n < 10; n++) trace.relay({ ...identity, producer: 'nested', seq: n + 1, monoMs: 0, kind: 'trace-end' });
    for (let n = 0; n < 5; n++) trace.relay({ ...identity, producer: 'nested', seq: n + 11, monoMs: 0, kind: 'step-interrupted' });
    trace.finish('success');
    trace.emit('job-end', { outcome: 'success' }, true);
    expect(records.filter(r => r.producer === 'nested')).toEqual([]);
    expect(records.at(-2)).toMatchObject({ kind: 'trace-end', producer: 'producer-fixture' });
    expect(records.at(-1)).toMatchObject({ kind: 'job-end', producer: 'producer-fixture' });
    expect(trace.stats().records).toBeLessThanOrEqual(mod.TRACE_LIMITS.records);
  });

  it('normal_traces_stay_complete', async () => {
    const f = await collectorFixture();
    f.send('root', 'producer-start'); f.send('nested', 'producer-start');
    f.end('nested', { outcome: 'failure' });
    f.send('root', 'child-checkpoint', { incomplete: true });
    f.send('root', 'child-end', { outcome: 'interrupted', missingEnd: false, invalid: 0 });
    f.end('root');
    const { childEnd, status } = f.close();
    expect(childEnd).toMatchObject({ missingEnd: false, incomplete: false });
    expect(status).toEqual([null, true, true]);
    expect(f.records.filter(r => r.kind === 'trace-incomplete')).toEqual([]);
  });
});

describe('bounded correlated rebuild smoke records', () => {
  it('command vocabulary preserves every telemetry operation and rejects unknown commands', async () => {
    for (const command of ['pr', 'run', 'repo', 'auth', 'unknown-command']) {
      for (const subcommand of ['list', 'view', 'status', 'checks', 'unknown-subcommand']) {
        const { trace, records } = await fixture();
        trace.gh.invoke([command, subcommand], 'requested', () => {});
        trace.finish('success');
        expect(records.at(-1).gh.slowest[0].operation).toBe(
          command === 'unknown-command' || subcommand === 'unknown-subcommand' ? 'other' : `${command}.${subcommand}`);
      }
    }
  });

  it('successful_pass_correlation: versioned identities and producer-local sequence', async () => {
    const { trace, records, advance } = await fixture();
    const step = trace.startStep('read-prs'); advance(23); trace.finishStep(step, 'success'); trace.finish('success');
    expect(records.filter(r => r.kind === 'step-end')[0]).toMatchObject({ ...identity, elapsedMs: 23, outcome: 'success', v: 1 });
    expect(records.every(r => r.job === identity.job && r.attempt === identity.attempt && r.producer === 'producer-fixture')).toBe(true);
    expect(records.map(r => r.seq)).toEqual(records.map((_, i) => i + 1));
  });

  it('aggregate_limits_are_explicit: counts and top five never claim a distribution', async () => {
    const { trace, records, advance } = await fixture();
    for (let i = 1; i <= 12; i++) trace.gh.invoke(['api', 'repos/private/name/pulls/123?secret=payload'], 'requested', () =>
      trace.gh.attempt(() => { advance(i); return '{}'; }));
    trace.finish('success');
    const gh = records.at(-1).gh;
    expect(gh).toMatchObject({ logical: 12, attempts: 12, elapsedMs: 78, distribution: 'not-recorded', completeness: 'partial' });
    expect(gh.slowest.map(c => c.elapsedMs)).toEqual([12, 11, 10, 9, 8]);
    expect(JSON.stringify(records)).not.toMatch(/private|payload|secret|123/);
    const other = await fixture();
    for (const duration of [4, 4, 4, 4, 4, 4, 4, 8, 9, 10, 11, 12]) {
      other.trace.gh.invoke(['api', 'repos/private/name/pulls/123?secret=payload'], 'requested', () =>
        other.trace.gh.attempt(() => other.advance(duration)));
    }
    other.trace.finish('success');
    // Different remaining populations have exactly the same recorded aggregates.
    expect(other.records.at(-1).gh).toEqual(gh);
  });

  it('nested_shim_counts_once and auxiliary_proof_is_separate', async () => {
    const { trace, records, advance } = await fixture();
    trace.gh.invoke(['pr', 'list'], 'requested', () => {
      trace.gh.invoke(['api', 'repos/o/r/actions/runs/9'], 'proof', () => trace.gh.attempt(() => { advance(3); }));
      trace.gh.nested(() => { trace.gh.attempt(() => { advance(7); }); trace.gh.attempt(() => { advance(11); }); });
    });
    trace.finish('success');
    expect(records.at(-1).gh).toMatchObject({ logical: 1, attempts: 2, proofLogical: 1, proofAttempts: 1, proofElapsedMs: 3 });
  });

  it('cache_hits_have_no_executed_attempts', async () => {
    const { trace, records } = await fixture();
    for (const cache of ['finished-ci', 'memo']) trace.gh.invoke(['run', 'view'], 'requested', () => trace.gh.cache(cache));
    trace.finish('success');
    expect(records.at(-1).gh).toMatchObject({ logical: 2, attempts: 0, finishedCiHits: 1, memoHits: 1 });
  });

  it('trace_sink_failure_preserves_verdict: every bound and throwing sink stays diagnostic', async () => {
    const { mod, trace, records } = await fixture();
    for (let i = 0; i < mod.TRACE_LIMITS.records + 50; i++) {
      const step = trace.startStep('read-prs'); trace.finishStep(step, 'success');
    }
    trace.finish('failure');
    expect(records.length).toBeLessThanOrEqual(mod.TRACE_LIMITS.records);
    expect(records.reduce((n, r) => n + Buffer.byteLength(JSON.stringify(r) + '\n'), 0)).toBeLessThanOrEqual(mod.TRACE_LIMITS.bytes);
    expect(records.every(r => Buffer.byteLength(JSON.stringify(r) + '\n') <= mod.TRACE_LIMITS.recordBytes)).toBe(true);
    expect(records.at(-1).dropped).toBeGreaterThan(0);
    const broken = await fixture(() => { throw new Error('sensitive stderr'); });
    expect(() => { broken.trace.startStep('read-prs'); broken.trace.finish('failure'); }).not.toThrow();
    expect(broken.trace.stats().dropped).toBeGreaterThan(0);
  });

  it('killed_pass_retains_checkpoint while synchronous work runs; stdout and failure remain original', async () => {
    const { mod } = await fixture();
    const root = scratch(), records = [];
    const trace = mod.createSmokeTrace({ identity, producer: 'parent', now: () => 0, sink: line => { records.push(JSON.parse(line)); return true; } });
    const collector = mod.collectChildTrace({ trace, identity });
    const code = `import { traceFromEnv } from ${JSON.stringify(moduleUrl)};
      const t = traceFromEnv(); const a = t.startStep('read-prs'); t.finishStep(a, 'success');
      t.startStep('required-checks'); process.stdout.write('{"original":true}');
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10000);`;
    const pending = runBounded(process.execPath, ['--input-type=module', '-e', code], {
      cwd: root, env: mod.traceEnv({}, identity), timeoutMs: 1800, observer: collector.observe,
    });
    await expect(pending).rejects.toMatchObject({ stdout: '{"original":true}', stderr: '', message: expect.stringContaining('timed out after 1800ms') });
    expect(records.some(r => r.kind === 'step-end' && r.step === 'read-prs')).toBe(true);
    expect(records.some(r => r.kind === 'child-checkpoint' && r.currentStep === 'required-checks')).toBe(true);
    expect(records.some(r => r.kind === 'step-interrupted' && r.step === 'required-checks' && r.lowerBoundMs >= 500)).toBe(true);
  }, 8000);

  it('stalled_sink_subprocess_preserves_timeout: no drain, bounded buffering, pre-stall evidence', async () => {
    const { mod } = await fixture();
    const root = scratch();
    const code = `import { createSmokeTrace, TRACE_LIMITS } from ${JSON.stringify(moduleUrl)};
      let writes=0; const t=createSmokeTrace({identity:${JSON.stringify(identity)},sink:()=>++writes===1});
      t.startStep('read-prs'); for(let i=0;i<50000;i++) t.startStep('blocked');
      process.stdout.write(JSON.stringify(t.stats())); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,10000);`;
    try {
      await runBounded(process.execPath, ['--input-type=module', '-e', code], { cwd: root, env: {}, timeoutMs: 1500 });
      throw new Error('expected timeout');
    } catch (e) {
      expect(e.message).toContain('timed out after 1500ms');
      expect(JSON.parse(e.stdout)).toMatchObject({ bufferedBytes: 0, dropped: expect.any(Number) });
      expect(JSON.parse(e.stdout).dropped).toBeGreaterThan(1000);
    }
  }, 8000);

  it('independent_clock_origins_and_sequence_collisions reject replay and hostile fields', async () => {
    const { mod, trace, records } = await fixture();
    let time = 100;
    const collector = mod.collectChildTrace({ trace, identity, now: () => time });
    const send = record => collector.observe({ type: 'data', chunk: Buffer.from(JSON.stringify(record) + '\n') });
    const base = { v: 1, ...identity, producer: 'one', seq: 1, monoMs: 100, kind: 'producer-start' };
    send(base); send({ ...base, producer: 'two' });
    send({ ...base, seq: 2, kind: 'step-start', step: 'read-prs', stepId: 1, token: 'SECRET-DO-NOT-LOG' });
    send(base); send({ ...base, job: 'replayed-other-job', seq: 99 });
    time = 110; send({ ...base, producer: 'unaligned', monoMs: 0 });
    collector.observe({ type: 'data', chunk: Buffer.from('x'.repeat(mod.TRACE_LIMITS.bufferBytes * 2) + '\n') });
    collector.observe({ type: 'close', code: 1 });
    expect(records.filter(r => r.kind === 'producer-start' && ['one', 'two'].includes(r.producer))).toHaveLength(2);
    expect(records.filter(r => r.kind === 'trace-incomplete').map(r => r.reason)).toEqual(expect.arrayContaining([
      'sequence-replay', 'identity-or-schema-mismatch', 'unaligned-monotonic-clock', 'record-limit']));
    expect(JSON.stringify(records)).not.toContain('SECRET-DO-NOT-LOG');
  });

  it.each([0, 1])('real child output contracts remain exact with diagnostics (exit %s)', async exitCode => {
    const { mod, trace, records } = await fixture();
    const root = scratch();
    const code = `import { traceFromEnv } from ${JSON.stringify(moduleUrl)};
      const t=traceFromEnv(); const s=t.startStep('read-prs'); t.finishStep(s,'success');
      t.finish(${JSON.stringify(exitCode ? 'failure' : 'success')});
      process.stdout.write('{"original":true}'); process.stderr.write('HTTP 502: original failure\\n'); process.exitCode=${exitCode};`;
    const call = runBounded(process.execPath, ['--input-type=module', '-e', code], { cwd: root, env: mod.traceEnv({}, identity),
      timeoutMs: 5000, observer: mod.collectChildTrace({ trace, identity }).observe });
    if (exitCode) await expect(call).rejects.toMatchObject({ stdout: '{"original":true}', stderr: 'HTTP 502: original failure\n', status: 1 });
    else expect(await call).toBe('{"original":true}');
    expect(records.some(r => r.kind === 'step-end')).toBe(true);
  });

  it('a real diagnostic pipe that stops draining drops without blocking the synchronous producer', async () => {
    const root = scratch();
    const childCode = `import { createSmokeTrace, pipeTraceSink } from ${JSON.stringify(moduleUrl)};
      const t=createSmokeTrace({identity:${JSON.stringify(identity)},sink:pipeTraceSink()});
      for(let i=0;i<30000;i++) { const s=t.startStep('read-prs'); t.finishStep(s,'success'); }
      process.stdout.write(JSON.stringify({stats:t.stats()})+'\\n');
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,10000);`;
    const parentCode = `import { spawn } from 'node:child_process';
      const child=spawn(process.execPath,['--input-type=module','-e',${JSON.stringify(childCode)}],
        {cwd:${JSON.stringify(root)},env:{},stdio:['ignore','pipe','pipe','pipe']});
      child.stdio[3].once('data',chunk=>{ child.stdio[3].pause();
        process.stdout.write(JSON.stringify({first:JSON.parse(chunk.toString().split('\\n')[0]).kind})+'\\n'); });
      child.stdout.pipe(process.stdout); child.stderr.pipe(process.stderr);`;
    try {
      await runBounded(process.execPath, ['--input-type=module', '-e', parentCode], { cwd: root, env: {}, timeoutMs: 2500, maxBytes: 8192 });
      throw new Error('expected timeout');
    } catch (e) {
      expect(e.message).toContain('timed out after 2500ms');
      const rows = e.stdout.trim().split('\n').map(JSON.parse);
      expect(rows.some(r => r.first === 'producer-start')).toBe(true);
      expect(rows.find(r => r.stats)?.stats).toMatchObject({ bufferedBytes: 0 });
      expect(rows.find(r => r.stats)?.stats.dropped).toBeGreaterThan(1000);
      expect(e.stderr).toBe('');
    }
  }, 8000);

  it('byte, active-step, producer and interval caps explicitly make evidence incomplete', async () => {
    const { mod, trace, records, advance } = await fixture();
    for (let n = 0; n < 5; n++) trace.gh.invoke(['api', 'graphql'], 'requested', () => trace.gh.attempt(() => advance(1)));
    trace.finish('success');
    const gh = records.at(-1).gh;
    for (let n = 0; n < mod.TRACE_LIMITS.records; n++) trace.emit('gh-checkpoint', { gh });
    trace.finish('failure');
    expect(trace.stats().bytes).toBeLessThanOrEqual(mod.TRACE_LIMITS.bytes);
    expect(trace.stats().records).toBeLessThan(mod.TRACE_LIMITS.records);
    expect(records.at(-1).dropped).toBeGreaterThan(0);
    const active = await fixture();
    for (let n = 0; n < mod.TRACE_LIMITS.activeSteps + 1; n++) active.trace.startStep('read-prs');
    active.trace.finish('interrupted');
    expect(active.records.at(-1)).toMatchObject({ activeSteps: mod.TRACE_LIMITS.activeSteps, truncated: 1 });
    const collectorFixture = await fixture();
    const collector = mod.collectChildTrace({ trace: collectorFixture.trace, identity, now: () => 100 });
    for (let n = 0; n < mod.TRACE_LIMITS.producers + 1; n++) collector.observe({ type: 'data', chunk: Buffer.from(JSON.stringify({
      v: 1, ...identity, producer: `producer-${n}`, seq: 1, monoMs: 100, kind: 'producer-start',
    }) + '\n') });
    expect(collectorFixture.records.at(-1)).toMatchObject({ kind: 'trace-incomplete', reason: 'producer-limit' });
    collector.observe({ type: 'data', chunk: Buffer.alloc(mod.TRACE_LIMITS.bytes + 1, 120) });
    expect(collectorFixture.records.at(-1)).toMatchObject({ kind: 'trace-incomplete', reason: 'pass-byte-limit' });
    expect(mod.summarizeJobIntervals({ startMs: 0, endMs: 100, aligned: true,
      intervals: Array.from({ length: mod.TRACE_LIMITS.intervals + 1 }, () => ({ startMs: 10, endMs: 20 })) }))
      .toMatchObject({ checkUnionMs: null, unattributedMs: null });
  });

  it('outer job interruption retains the source pass identity and retires relayed interrupted steps', async () => {
    const { mod, trace, records } = await fixture();
    let time = 100;
    const collector = mod.collectChildTrace({ trace, identity: { job: identity.job, attempt: identity.attempt }, now: () => time });
    const send = record => collector.observe({ type: 'data', chunk: Buffer.from(JSON.stringify(record) + '\n') });
    const step = { v: 1, ...identity, producer: 'leaf', seq: 1, monoMs: 100, kind: 'step-start', step: 'read-prs', stepId: 1 };
    send(step); time = 120;
    collector.observe({ type: 'close', code: null, timedOut: true });
    expect(records.find(r => r.kind === 'step-interrupted')).toMatchObject({ ...identity, sourceProducer: 'leaf', lowerBoundMs: 20 });
    const next = await fixture();
    const relay = mod.collectChildTrace({ trace: next.trace, identity: { job: identity.job, attempt: identity.attempt }, now: () => 100 });
    relay.observe({ type: 'data', chunk: Buffer.from(JSON.stringify(step) + '\n' + JSON.stringify({ ...step,
      producer: 'parent', sourceProducer: 'leaf', seq: 1, kind: 'step-interrupted', lowerBoundMs: 0 }) + '\n') });
    relay.observe({ type: 'close', code: 1 });
    expect(next.records.filter(r => r.kind === 'step-interrupted')).toHaveLength(1);
  });

  it('alignment uses the pre-spawn sample when a child runs before the observer is attached', async () => {
    const { mod, trace, records } = await fixture();
    const collector = mod.collectChildTrace({ trace, identity, now: () => 110, startedMs: 100 });
    collector.observe({ type: 'data', chunk: Buffer.from(JSON.stringify({ v: 1, ...identity,
      producer: 'fast-child', seq: 1, monoMs: 105, kind: 'producer-start' }) + '\n') });
    expect(records.some(r => r.producer === 'fast-child')).toBe(true);
    expect(records.some(r => r.reason === 'unaligned-monotonic-clock')).toBe(false);
  });
});
