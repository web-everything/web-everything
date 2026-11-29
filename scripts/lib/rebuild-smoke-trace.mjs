/** Diagnostic only. No trace record is evidence for a smoke or adoption decision.
 * Protocol/bounds: docs/agent/platform-decisions.md#bounded-correlated-rebuild-telemetry.
 */
import { randomUUID } from 'node:crypto';
import { writeSync } from 'node:fs';
import { Socket } from 'node:net';

export const TRACE_CONTEXT_ENV = 'WE_REBUILD_TRACE_CONTEXT';
export const TRACE_LIMITS = Object.freeze({ recordBytes: 2048, bytes: 4 * 1024 * 1024, records: 8192,
  bufferBytes: 8192, checkpointMs: 1000, activeSteps: 32, producers: 128, intervals: 512 });
export const TRACE_REASONS = Object.freeze({ collectorObserverFailed: 'collector-observer-failed', relayLimit: 'relay-limit' });
export const monotonicMs = () => Number(process.hrtime.bigint() / 1000n) / 1000;
const dimensions = ['job', 'attempt', 'candidate', 'smoke', 'check', 'pass', 'repo'];
const id = value => typeof value === 'string' && /^[a-zA-Z0-9_.:/-]{1,96}$/.test(value) ? value : null;
const nonnegative = n => Number.isFinite(n) && n >= 0;
const elapsed = (start, end) => nonnegative(end - start) ? end - start : null;
const identityOf = identity => Object.fromEntries(dimensions.map(key => [key, id(identity?.[key])]));
const outcomes = new Set(['success', 'failure', 'interrupted', 'unknown', 'deferred']);
const kinds = new Set(['producer-start', 'step-start', 'step-end', 'step-interrupted', 'gh-checkpoint',
  'child-checkpoint', 'child-end', 'check-start', 'check-end', 'check-reused', 'smoke-start', 'smoke-end',
  'job-start', 'job-end', 'trace-end', 'trace-incomplete', 'phase-start', 'phase-end']);
const ghCounters = ['logical', 'attempts', 'elapsedMs', 'attemptElapsedMs', 'proofLogical', 'proofAttempts',
  'proofElapsedMs', 'queueMs', 'backoffMs', 'finishedCiHits', 'memoHits', 'inFlight', 'attemptInFlight', 'wrapperLaunches'];
const coverageGaps = ['direct-exec', 'worker-pool', 'shim-without-pipe', 'routing-probes'];
// Command vocabulary, not executable gh argv. Share it with classification and record projection.
const ghCommands = new Set(['auth', 'pr', 'repo', 'run']);
const operations = new Set(['api.graphql', 'api.other', 'api.ci-logs', 'api.ci', 'api.pulls', 'api.commits', 'api.repo',
  ...[...ghCommands].flatMap(cmd => ['list', 'view', 'status', 'checks'].map(sub => `${cmd}.${sub}`)), 'other', 'unknown']);
const numericFields = ['stepId', 'parentStepId', 'startMs', 'endMs', 'elapsedMs', 'lowerBoundMs', 'observedRecords',
  'invalid', 'activeSteps', 'jobElapsedMs', 'checkUnionMs', 'unattributedMs', 'dropped', 'truncated', 'relayDropped'];
const reasons = new Set([...Object.values(TRACE_REASONS), 'malformed-record', 'identity-or-schema-mismatch', 'producer-limit', 'unaligned-monotonic-clock',
  'sequence-replay', 'sequence-gap', 'nested-incomplete', 'producer-missing-terminal',
  'record-limit', 'truncated-record', 'missing-terminal-record', 'transport-error', 'active-step-limit', 'pass-byte-limit', 'pass-record-limit']);
// Keep boundary records eligible at every relay hop, including the final job logger.
const relayBoundaries = new Set(['producer-start', 'trace-end', 'trace-incomplete', 'child-end',
  'check-start', 'check-end', 'smoke-start', 'smoke-end', 'phase-start', 'phase-end']);
function projectRecord(r) {
  const out = { v: 1, ...identityOf(r), producer: id(r.producer), seq: r.seq, monoMs: r.monoMs, kind: r.kind };
  for (const key of numericFields) if (r[key] === null || nonnegative(r[key])) out[key] = r[key];
  for (const key of ['step', 'currentStep', 'sourceProducer']) if (r[key] === null || id(r[key])) out[key] = r[key];
  for (const key of ['incomplete', 'missingEnd']) if (typeof r[key] === 'boolean') out[key] = r[key];
  if (outcomes.has(r.outcome)) out.outcome = r.outcome;
  if (reasons.has(r.reason)) out.reason = r.reason;
  if (['build-and-smoke', 'setup', 'retry', 'fallback', 'cleanup'].includes(r.phase)) out.phase = r.phase;
  if (Array.isArray(r.unobservedPhases)) out.unobservedPhases = ['setup', 'retry', 'fallback', 'cleanup'].filter(p => r.unobservedPhases.includes(p));
  if (typeof r.wall === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(r.wall)) out.wall = r.wall;
  if (r.provenance === 'unknown') out.provenance = 'unknown';
  else if (r.provenance && typeof r.provenance === 'object') out.provenance = { ...identityOf(r.provenance),
    startMs: nonnegative(r.provenance.startMs) ? r.provenance.startMs : null,
    endMs: nonnegative(r.provenance.endMs) ? r.provenance.endMs : null };
  if (r.gh && typeof r.gh === 'object') out.gh = {
    ...Object.fromEntries(ghCounters.map(k => [k, nonnegative(r.gh[k]) ? r.gh[k] : null])),
    completeness: 'partial', distribution: 'not-recorded', uncovered: coverageGaps,
    slowest: Array.isArray(r.gh.slowest) ? r.gh.slowest.slice(0, 5).map(c => ({
      operation: operations.has(c?.operation) ? c.operation : 'unknown',
      role: c?.role === 'proof' ? 'proof' : 'requested', outcome: outcomes.has(c?.outcome) ? c.outcome : 'unknown',
      elapsedMs: nonnegative(c?.elapsedMs) ? c.elapsedMs : null })) : [],
  };
  return out;
}

export function traceEnv(env, identity) {
  return { ...env, [TRACE_CONTEXT_ENV]: JSON.stringify({ v: 1, ...identityOf(identity) }) };
}

/** Never retain argv: even a caller-supplied throttle.op may contain a secret. */
function operation(args) {
  if (!Array.isArray(args)) return 'unknown';
  if (args[0] === 'api') {
    if (args.includes('graphql')) return 'api.graphql';
    const path = args.find(a => typeof a === 'string' && /^(?:\/)?repos\//.test(a));
    if (!path) return 'api.other';
    if (/\/actions\/(?:runs|jobs)\//.test(path)) return /\/logs(?:\?|$)/.test(path) ? 'api.ci-logs' : 'api.ci';
    if (/\/pulls(?:\/|\?|$)/.test(path)) return 'api.pulls';
    if (/\/commits\//.test(path)) return 'api.commits';
    return 'api.repo';
  }
  return ghCommands.has(args[0]) && ['list', 'view', 'status', 'checks'].includes(args[1])
    ? `${args[0]}.${args[1]}` : 'other';
}

/** No user-space write queue: would-block errors or partial writes drop, never wait for drain. */
export function pipeTraceSink(fd = 3) {
  let socket;
  try { socket = new Socket({ fd, readable: false, writable: true }); socket.unref(); }
  catch { return () => false; }
  socket.on('error', () => {}); // No stream writes; writeSync reports transport errors below.
  return line => {
    try { if (socket.destroyed) return false; const bytes = Buffer.from(line); return writeSync(fd, bytes, 0, bytes.length) === bytes.length; }
    catch { return false; }
  };
}

/** Bound a Writable's buffering even when it never drains. A false write accepted the last chunk. */
export function logTraceSink(stream) {
  return line => {
    const output = `rebuild-smoke-trace ${line}`;
    try {
      if (stream.destroyed || (stream.writableLength ?? 0) + Buffer.byteLength(output) > TRACE_LIMITS.bufferBytes) return false;
      stream.write(output);
      return true;
    } catch { return false; }
  };
}

export function createSmokeTrace({ identity, producer = randomUUID(), now = monotonicMs,
  wall = () => new Date().toISOString(), sink = () => false } = {}) {
  const context = identityOf(identity);
  let seq = 0, written = 0, bytes = 0, dropped = 0, truncated = 0, stepSeq = 0;
  let relayRecords = 0, relayBytes = 0, relayDropped = 0;
  const active = [];
  const gh = { logical: 0, attempts: 0, elapsedMs: 0, attemptElapsedMs: 0, proofLogical: 0, proofAttempts: 0,
    proofElapsedMs: 0, queueMs: 0, backoffMs: 0, finishedCiHits: 0, memoHits: 0, inFlight: 0,
    attemptInFlight: 0, wrapperLaunches: 0, completeness: 'partial', distribution: 'not-recorded',
    uncovered: coverageGaps, slowest: [] };
  let frame = null;
  const stats = () => ({ records: written, bytes, dropped: dropped + relayDropped, truncated, bufferedBytes: 0 });
  const send = (record, terminal = false, relayed = false) => {
    const line = JSON.stringify(projectRecord(record)) + '\n';
    const size = Buffer.byteLength(line);
    const lose = () => {
      if (relayed) relayDropped++; else dropped++;
      return false;
    };
    if (size > TRACE_LIMITS.recordBytes) { if (!relayed) truncated++; return lose(); }
    const bulkRelay = relayed && !relayBoundaries.has(record.kind);
    // Bulk descendants may spend only half the existing total budget. Own records and
    // forwarded boundaries retain room; relay loss must not invent a root sequence gap.
    if (bulkRelay && (relayRecords >= TRACE_LIMITS.records / 2 || relayBytes + size > TRACE_LIMITS.bytes / 2)) return lose();
    if (written >= TRACE_LIMITS.records - (terminal ? 0 : 4)
      || bytes + size > TRACE_LIMITS.bytes - (terminal ? 0 : 4 * TRACE_LIMITS.recordBytes)) return lose();
    // Attempted writes spend the budget too: a stuck sink cannot trigger unbounded writes.
    written++; bytes += size;
    if (bulkRelay) { relayRecords++; relayBytes += size; }
    try { if (sink(line) === true) return true; } catch { /* Diagnostic failure only. */ }
    return lose();
  };
  const emit = (kind, fields = {}, terminal = false) => {
    if (!kinds.has(kind)) { dropped++; return false; }
    return send({ v: 1, ...context, producer, seq: ++seq, monoMs: now(), kind, ...fields, dropped, truncated, relayDropped }, terminal);
  };
  const checkpoint = () => emit('gh-checkpoint', { gh: structuredClone(gh), currentStep: active.at(-1)?.step ?? null });
  const observation = {
    invoke(args, role, fn) {
      const previous = frame;
      const proof = role === 'proof';
      const started = now();
      frame = { proof };
      gh[proof ? 'proofLogical' : 'logical']++; gh.inFlight++; checkpoint();
      let outcome = 'failure';
      try { const value = fn(); outcome = value && typeof value === 'object' && typeof value.status === 'number' && value.status !== 0 ? 'failure' : 'success'; return value; }
      finally {
        const ms = elapsed(started, now());
        if (ms !== null) {
          gh[proof ? 'proofElapsedMs' : 'elapsedMs'] += ms;
          gh.slowest.push({ operation: operation(args), role: proof ? 'proof' : 'requested', elapsedMs: ms, outcome });
          gh.slowest.sort((a, b) => b.elapsedMs - a.elapsedMs); gh.slowest.length = Math.min(5, gh.slowest.length);
        }
        gh.inFlight--; frame = previous; checkpoint();
      }
    },
    attempt(fn) {
      const started = now(), proof = frame?.proof === true;
      gh[proof ? 'proofAttempts' : 'attempts']++; gh.attemptInFlight++; checkpoint();
      try { return fn(); }
      finally { gh.attemptInFlight--; const ms = elapsed(started, now()); if (ms !== null) gh.attemptElapsedMs += ms; checkpoint(); }
    },
    nested: fn => fn(),
    wrapper: fn => { gh.wrapperLaunches++; checkpoint(); return fn(); },
    cache: kind => { if (kind === 'memo') gh.memoHits++; else if (kind === 'finished-ci') gh.finishedCiHits++; },
    wait: (kind, ms) => { if (nonnegative(ms)) gh[kind === 'backoff' ? 'backoffMs' : 'queueMs'] += ms; },
    waitFor(kind, fn) {
      const started = now();
      try { return fn(); }
      finally { const ms = elapsed(started, now()); if (ms !== null) gh[kind === 'backoff' ? 'backoffMs' : 'queueMs'] += ms; }
    },
  };
  const trace = {
    identity: context, now, emit, stats, gh: observation,
    relay(record) {
      const firstLoss = relayDropped === 0;
      const sent = send(record, false, true);
      if (!sent && firstLoss) emit('trace-incomplete', { reason: TRACE_REASONS.relayLimit });
      return sent;
    },
    startStep(step) {
      const token = { step: id(step) ?? 'unknown', stepId: ++stepSeq, startMs: now(), parentStepId: active.at(-1)?.stepId ?? null };
      if (active.length < TRACE_LIMITS.activeSteps) active.push(token); else truncated++;
      emit('step-start', token); return token;
    },
    finishStep(token, outcome) {
      const index = active.indexOf(token); if (index >= 0) active.splice(index, 1);
      emit('step-end', { ...token, elapsedMs: elapsed(token.startMs, now()), outcome: outcomes.has(outcome) ? outcome : 'unknown' });
    },
    finish(outcome) {
      emit('trace-end', { outcome: outcomes.has(outcome) ? outcome : 'unknown', gh: structuredClone(gh),
        activeSteps: active.length, missingEnd: active.length > 0 }, true);
    },
    wall,
  };
  emit('producer-start');
  return trace;
}

let inherited;
/** Only an explicit scoped context enables fd 3. Invalid input never becomes a verdict. */
export function traceFromEnv(env = process.env) {
  const raw = env?.[TRACE_CONTEXT_ENV];
  if (!raw || raw.length > TRACE_LIMITS.recordBytes) return null;
  if (inherited?.raw === raw) return inherited.trace;
  try {
    const parsed = JSON.parse(raw), identity = identityOf(parsed);
    if (parsed.v !== 1 || !identity.job || !identity.attempt) return null;
    const trace = createSmokeTrace({ identity, sink: pipeTraceSink() });
    inherited = { raw, trace }; return trace;
  } catch { return null; }
}

/** Independent parent boundary: parses one bounded line at a time, never child stdout/stderr. */
export function collectChildTrace({ trace, identity, now = monotonicMs, startedMs = now(), onRecord = () => {} } = {}) {
  const expected = identityOf(identity), active = new Map(), sequences = new Map();
  let partial = '', discarding = false, invalid = 0, lastGh = null, received = 0, rootProducer = null;
  let nestedIncomplete = false;
  let inputBytes = 0, inputRecords = 0, exhausted = false, closed = false;
  const incomplete = reason => { invalid++; trace.emit('trace-incomplete', { reason, invalid }); onRecord(null, false); };
  const cleanTraceEnd = r => r.kind === 'trace-end' && r.missingEnd === false && r.activeSteps === 0
    && r.dropped === 0 && r.truncated === 0;
  function line(text) {
    if (++inputRecords > TRACE_LIMITS.records) { exhausted = true; incomplete('pass-record-limit'); return; }
    let r;
    try { r = JSON.parse(text); } catch { incomplete('malformed-record'); return; }
    if (r === null || typeof r !== 'object' || Array.isArray(r)
      || r.v !== 1 || !kinds.has(r.kind) || !id(r.producer) || !Number.isSafeInteger(r.seq) || r.seq < 1
      || !nonnegative(r.monoMs) || dimensions.some(k => expected[k] !== null && r[k] !== expected[k])) {
      incomplete('identity-or-schema-mismatch'); return;
    }
    if (['step-start', 'step-end'].includes(r.kind) && (!id(r.step) || !Number.isSafeInteger(r.stepId) || r.stepId < 1)) {
      incomplete('identity-or-schema-mismatch'); return;
    }
    if (!sequences.has(r.producer)) {
      if (sequences.size >= TRACE_LIMITS.producers) { incomplete('producer-limit'); return; }
      if (!nonnegative(startedMs) || r.monoMs < startedMs || r.monoMs > now()) { incomplete('unaligned-monotonic-clock'); return; }
    }
    const sequence = sequences.get(r.producer) ?? { last: 0, gap: false, terminal: false };
    if (sequence.last >= r.seq) { incomplete('sequence-replay'); return; }
    sequence.gap ||= r.seq !== sequence.last + 1;
    sequence.last = r.seq;
    if (r.kind === 'trace-end') sequence.terminal = cleanTraceEnd(r);
    sequences.set(r.producer, sequence);
    // Original producer identity survives relays. No shared global sequence is invented.
    r = projectRecord(r);
    received++; rootProducer ??= r.producer; if (r.gh) lastGh = r;
    nestedIncomplete ||= r.kind === 'trace-incomplete' || r.kind === 'step-interrupted' || r.relayDropped > 0
      || (r.kind === 'child-end' && (r.missingEnd === true || r.invalid > 0));
    trace.relay(r); onRecord(r, invalid === 0 && !sequences.get(rootProducer).gap);
    const key = `${r.producer}:${r.stepId}`;
    if (r.kind === 'step-start') {
      if (active.size < TRACE_LIMITS.activeSteps) active.set(key, { ...r, receipt: now() });
      else incomplete('active-step-limit');
    }
    if (r.kind === 'step-end') active.delete(key);
    if (r.kind === 'step-interrupted') active.delete(`${r.sourceProducer}:${r.stepId}`);
  }
  const observe = event => {
    if (closed) return;
    if (event.type === 'data') {
      if (exhausted) return;
      inputBytes += event.chunk.length;
      if (inputBytes > TRACE_LIMITS.bytes) { exhausted = true; partial = ''; incomplete('pass-byte-limit'); return; }
      // Iterate without concatenating arbitrary chunks; storage is at most one record.
      for (const byte of event.chunk) {
        if (byte === 10) {
          if (!discarding && partial) line(partial);
          partial = ''; discarding = false;
          if (exhausted) break;
        } else if (!discarding) {
          if (partial.length >= TRACE_LIMITS.recordBytes - 1) { partial = ''; discarding = true; incomplete('record-limit'); }
          else partial += String.fromCharCode(byte);
        }
      }
    } else if (event.type === 'checkpoint') {
      const current = [...active.values()].at(-1);
      const source = current ?? lastGh;
      trace.emit('child-checkpoint', { ...identityOf(source ?? expected), sourceProducer: source?.producer ?? null,
        currentStep: current?.step ?? null, observedRecords: received,
        gh: source?.producer === lastGh?.producer ? lastGh?.gh : null, incomplete: true });
    } else if (event.type === 'transport-error') {
      incomplete('transport-error');
    } else if (event.type === 'close' || event.type === 'error') {
      closed = true;
      if (partial || discarding) incomplete('truncated-record');
      const producers = [...sequences.values()], root = sequences.get(rootProducer);
      const terminal = root?.terminal === true;
      if (!terminal) incomplete('missing-terminal-record');
      // Root check boundaries can remain aligned even when a relayed descendant is partial.
      const rootIntact = invalid === 0 && root?.gap === false;
      const complete = rootIntact && !nestedIncomplete && active.size === 0
        && producers.every(p => !p.gap && p.terminal);
      if (producers.some(p => p.gap)) trace.emit('trace-incomplete', { reason: 'sequence-gap' });
      if (nestedIncomplete) trace.emit('trace-incomplete', { reason: 'nested-incomplete' });
      if (producers.some(p => !p.terminal)) trace.emit('trace-incomplete', { reason: 'producer-missing-terminal' });
      for (const r of active.values()) trace.emit('step-interrupted', { ...identityOf(r), step: r.step, stepId: r.stepId,
        sourceProducer: r.producer, lowerBoundMs: elapsed(r.receipt, now()), incomplete: true });
      trace.emit('child-end', { ...expected, missingEnd: !terminal, observedRecords: received, invalid,
        incomplete: !complete, outcome: event.code === 0 && !event.timedOut ? 'success' : 'interrupted' });
      onRecord(null, rootIntact, complete);
    }
  };
  return { observe };
}

export function summarizeJobIntervals({ startMs, endMs, observedMs, intervals, aligned = false }) {
  const total = endMs === null ? null : elapsed(startMs, endMs);
  const valid = aligned && nonnegative(total) && intervals.length <= TRACE_LIMITS.intervals
    && intervals.every(r => nonnegative(r.startMs) && r.startMs >= startMs && r.endMs >= r.startMs && r.endMs <= endMs);
  let union = null;
  if (valid) {
    union = 0; let end = startMs;
    for (const row of [...intervals].sort((a, b) => a.startMs - b.startMs)) {
      union += Math.max(0, row.endMs - Math.max(end, row.startMs)); end = Math.max(end, row.endMs);
    }
  }
  return { jobElapsedMs: total, checkUnionMs: union, unattributedMs: union === null ? null : total - union,
    lowerBoundMs: total ?? elapsed(startMs, observedMs), missingEnd: endMs === null };
}
