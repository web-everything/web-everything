#!/usr/bin/env node
/** Deterministic conveyor post-mortem. Untimestamped daemon counts describe bounded tails,
 * not necessarily the requested window. Admission ledgers are also bounded (8 MiB each).
 * Percentiles use nearest rank: sorted[ceil(p * n) - 1]; empty populations report zero.
 * Missing gate results have no inferred duration. Overlapping gates are summed; share is capped at 1.
 * errorRates is the first output key. WE_CORONER_COORD (build-dispatch log), WE_CORONER_BUILD_TAIL (tick-row tail bytes) and
 * WE_CORONER_NO_CI (skip gh) are the extra knobs; the gh read is bounded to 5 run pages and 40 job lookups.
 * WE_CORONER_LAUNCH_AGENTS overrides ~/Library/LaunchAgents: daemon logs resolve via their own plist, then WE_CORONER_DAEMON_DIR, then registry clone.
 * changeRequests (card 102, coroner-rounds.mjs): per-PR change-request rounds + attributes; WE_CORONER_NO_ROUNDS skips it,
 * WE_CORONER_RECEIPTS overrides the builder-receipt dir. Bounded: 300 PRs x (comments + commits + files) and 150 compares.
 * frictions + buildOutcomes (card 130, coroner-transcripts.mjs): per-session transcript friction signals grouped by kind x executor, and the
 * real result of each build dispatch run; WE_CORONER_FRICTION_TAIL (bytes of each transcript tail), WE_CORONER_OPS_ROOTS (colon list of .operations dirs).
 */
import fs from 'node:fs';
import { collectFalseFindings } from './coroner-false-findings.mjs';
import { execFileSyncThrottled } from '../lib/gh-throttle.mjs';
import { readShadowRows, resolveShadowAgreementPath } from '../lib/review-shadow-agreement.mjs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { parseArgs } from 'node:util';
import { classifyCardOnly } from '../ci-card-only.mjs';
import { DAEMON_CLONE_SEED } from '../lib/daemon-clone-registry.mjs';
import { CONSTELLATION_REPOS } from '../lib/constellation-repos.mjs';
import { collectExecutorLogs, executorTable } from './coroner-executors.mjs';
import { LOG_TIMESTAMP_RE, expandRepeatedLines, stripLogTimestamp } from '../lib/log-timestamp.mjs';
import { collectChangeRequests } from './coroner-rounds.mjs';
import { redact, buildFrictions, claudeFriction, collectAgyFrictions, collectCodexFrictions, collectDispatchRuns, summarizeBuildOutcomes } from './coroner-transcripts.mjs';
import { parseSelectionLine } from '../lib/verify-selection-log.mjs';

const MiB = 1024 * 1024;
const MAX_LINE = 256 * 1024;
const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const round = (n, digits = 1) => Number(n.toFixed(digits));
const minutes = (ms) => round(ms / 60000);
const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const stamp = (v) => typeof v === 'string' ? Date.parse(v) : NaN;
const elapsed = (end, start) => Number.isFinite(stamp(end) - stamp(start)) ? Math.max(0, stamp(end) - stamp(start)) : 0;
const ordered = (map) => Object.fromEntries([...map].sort(([a], [b]) => compare(a, b)));
const add = (map, key, amount = 1) => map.set(key, (map.get(key) ?? 0) + amount);
const inWindow = (at, window) => stamp(at) >= stamp(window.since) && stamp(at) < stamp(window.until);
const json = (text) => { try { return JSON.parse(text); } catch { return null; } };
const rows = (lines) => lines.map(json).filter((x) => x && typeof x === 'object' && !Array.isArray(x));
const positive = (v, fallback) => Number.isSafeInteger(Number(v)) && Number(v) > 0 ? Number(v) : fallback;
const textOf = (content) => typeof content === 'string' ? content : Array.isArray(content) ? content.map((x) => typeof x?.text === 'string' ? x.text : '').join('\n') : '';

export function percentile(values, p) {
  return values.length ? [...values].sort((a, b) => a - b)[Math.max(0, Math.ceil(p * values.length) - 1)] : 0;
}

export const DENIAL_TYPES = Object.freeze([
  { type: 'hook-blocked', pattern: /hook|blocked/i },
  { type: 'classifier-denied', pattern: /classifier|auto mode|not allowed by/i },
  { type: 'user-denied', pattern: /permission to use|doesn't want/i },
  { type: 'refusing', pattern: /refusing/i },
]);
const denialPattern = /blocked|refusing|denied|permission to use|doesn't want|not allowed by/i;
const denialPrefix = /^(?:\W*)(?:Blocked\b|Refusing\b|Permission to use|The user doesn't want|Error: .{0,40}denied|.{0,40}(?:was denied|not allowed by|Hook .* blocked|PreToolUse.*(?:denied|blocked)))/i;
export function classifyDenial(text, isError = false) {
  const prefix = text.trim().slice(0, 300);
  if (!(isError ? denialPattern : denialPrefix).test(prefix)) return null;
  return DENIAL_TYPES.find(({ pattern }) => pattern.test(prefix))?.type ?? 'other';
}

/** Conservative literal shell scan, following agent-usage-report's lexer: quoted prose,
 * comments and heredoc bodies are not executable positions. No shell evaluation.
 */
function shellCommands(source) {
  const commands = [];
  let words = [], word = '', started = false, quote = null, heredocs = [], delimiter = false;
  const flushWord = () => {
    if (!started) return;
    if (delimiter) { heredocs.push(word); delimiter = false; }
    else words.push(word);
    word = ''; started = false;
  };
  const flushCommand = () => { flushWord(); if (words.length) commands.push(words); words = []; };
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (c === '\\' && quote !== "'") {
      if (source[i + 1] === '\n') { i++; continue; }
      word += source[++i] ?? ''; started = true; continue;
    }
    if (quote) {
      if (c === quote) quote = null;
      else word += c;
      continue;
    }
    if (c === '"' || c === "'") { quote = c; started = true; continue; }
    if (c === '#' && !started) { while (i < source.length && source[i] !== '\n') i++; i--; continue; }
    if (c === '<' && source.slice(i, i + 2) === '<<' && source[i + 2] !== '<') {
      flushWord(); delimiter = true; i++; if (source[i + 1] === '-') i++; continue;
    }
    if (c === '\n') {
      flushCommand();
      for (const end of heredocs) {
        let found = false;
        while (i < source.length) {
          const next = source.indexOf('\n', i + 1);
          const stop = next < 0 ? source.length : next;
          const body = source.slice(i + 1, stop).replace(/^\t+/, '');
          i = stop;
          if (body === end) { found = true; break; }
        }
        if (!found) break;
      }
      heredocs = []; continue;
    }
    if (';&|()'.includes(c)) { flushCommand(); continue; }
    if (c === '<' || c === '>') {
      // Redirections end argv; their targets are never command positions.
      flushWord(); words.push('__redirect__'); continue;
    }
    if (/\s/.test(c)) { flushWord(); continue; }
    word += c; started = true;
  }
  if (!quote) flushCommand(); // Incomplete quoted commands are not evidence of execution.
  return commands;
}

function gateKinds(command) {
  const kinds = new Set();
  const base = (x) => x?.split('/').at(-1);
  for (const words of shellCommands(command)) {
    const args = [...words];
    while (args.length) {
      if (/^[A-Za-z_][\w]*=/.test(args[0]) || ['env', 'command', 'exec'].includes(args[0])) { args.shift(); continue; }
      if (base(args[0]) === 'timeout' && /^\d+(?:\.\d+)?[smhd]?$/.test(args[1] ?? '')) { args.splice(0, 2); continue; }
      if (['node', 'nodejs'].includes(base(args[0]))) { args.shift(); continue; }
      // Admission wraps a real direct invocation; it is not verify-lane.
      if (base(args[0]) === 'heavy-admission.mjs' && args[1] === 'run' && args[2] === '--') { args.splice(0, 3); continue; }
      break;
    }
    if (base(args[0]) === 'verify-lane.mjs') kinds.add('verifyLane');
    if (base(args[0]) === 'npx') args.shift();
    if (base(args[0]) === 'vitest' && /^(run|related)$/.test(args[1] ?? '')) kinds.add('directVitest');
    if (base(args[0]) === 'npm' && args[1] === 'run' && /^(test:unit|check:standards)$/.test(args[2] ?? '')) kinds.add('other');
  }
  if (kinds.has('verifyLane')) kinds.delete('directVitest');
  return kinds;
}
export const normalizeCommand = (command) => command.replace(/\s+/g, ' ').trim().slice(0, 200);

/** IO: positional chunk reads, strictly <= cap bytes, with bounded line buffering.
 * Head/tail windows never splice partial records together. Oversized lines are discarded.
 */
export function readBounded(file, { cap = 8 * MiB, tailOnly = false, io = fs, maxLine = MAX_LINE } = {}) {
  let fd, bytesRead = 0;
  const lines = [];
  let truncated = false;
  try {
    fd = io.openSync(file, 'r');
    const size = io.fstatSync(fd).size;
    if (!io.fstatSync(fd).isFile()) return { lines, bytesRead, truncated, found: false };
    cap = positive(cap, 8 * MiB);
    truncated = size > cap;
    const head = Math.ceil(cap / 2), tail = Math.floor(cap / 2);
    const windows = !truncated ? [[0, size]] : tailOnly ? [[size - cap, cap]] : [[0, head], [size - tail, tail]];
    const buffer = Buffer.alloc(Math.min(64 * 1024, cap));
    for (const [start, length] of windows) {
      let parts = [], lineBytes = 0, skip = start > 0;
      const emit = () => { if (!skip && lineBytes) lines.push(Buffer.concat(parts).toString('utf8')); parts = []; lineBytes = 0; skip = false; };
      for (let offset = 0; offset < length;) {
        const n = io.readSync(fd, buffer, 0, Math.min(buffer.length, length - offset), start + offset);
        if (!n) break;
        bytesRead += n; offset += n;
        let from = 0;
        for (let i = 0; i <= n; i++) {
          if (i !== n && buffer[i] !== 10) continue;
          if (!skip) {
            lineBytes += i - from;
            if (lineBytes > maxLine) { skip = true; parts = []; }
            else parts.push(Buffer.from(buffer.subarray(from, i)));
          }
          if (i < n) emit();
          from = i + 1;
        }
      }
      if (start + length === size) emit();
    }
    return { lines, bytesRead, truncated, found: true };
  } catch { return { lines, bytesRead, truncated, found: false }; }
  finally { if (fd !== undefined) io.closeSync(fd); }
}

export function parseTranscript(entries) {
  const uses = new Map(), results = new Map(), commands = [], denials = new Map();
  let outcomeLine = '';
  for (const row of entries) {
    const content = Array.isArray(row.message?.content) ? row.message.content : [];
    for (const block of content) {
      if (row.type === 'assistant' && block?.type === 'text' && typeof block.text === 'string') outcomeLine = redact(block.text.replace(/\s+/g, ' ').trim()).slice(0, 160);
      if (row.type === 'assistant' && block?.type === 'tool_use' && block.name === 'Bash' && typeof block.input?.command === 'string' && !uses.has(block.id)) {
        const command = block.input.command;
        uses.set(block.id, { command, timestamp: row.timestamp });
        commands.push(normalizeCommand(command));
      }
      if (row.type === 'user' && block?.type === 'tool_result' && !results.has(block.tool_use_id)) {
        const text = textOf(block.content);
        results.set(block.tool_use_id, { text, timestamp: row.timestamp });
        const type = classifyDenial(text, block.is_error === true);
        if (type) add(denials, type);
      }
    }
  }
  const gates = [];
  for (const [id, use] of uses) {
    const kinds = gateKinds(use.command);
    if (!kinds.size) continue;
    const result = results.get(id);
    const ms = result && Number.isFinite(stamp(result.timestamp)) && Number.isFinite(stamp(use.timestamp)) ? elapsed(result.timestamp, use.timestamp) : null;
    // lane-verify.mjs emits { status: 'timeout', reason: 'wait-timeout' };
    // match the reason token as well as older textual timeout reports.
    gates.push({ ms, at: use.timestamp, kinds: [...kinds], waitTimeout: /wait-timeout|timed out waiting|wait ceiling/i.test(result?.text ?? '') });
  }
  const counts = new Map();
  for (const command of commands) add(counts, command);
  return { commands, gates, denials: ordered(denials), loops: [...counts].filter(([, count]) => count >= 3).map(([command, count]) => ({ command, count })), outcomeLine };
}

export function parseMarkers(lines) {
  const whole = json(lines.join('\n'));
  const candidates = whole ? (Array.isArray(whole) ? whole : [whole]) : rows(lines);
  return candidates.filter((x) => x && typeof x === 'object' && !Array.isArray(x));
}

export function sessionOutcome(state) {
  const value = `${state.state ?? ''} ${typeof state.detail === 'string' ? state.detail : ''}`;
  if (/fail|error|crash/i.test(value)) return 'failed';
  if (/cancel|abort|killed/i.test(value)) return 'cancelled';
  if (/timeout|timed.out/i.test(value)) return 'timed-out';
  if (/refus|denied|blocked/i.test(value)) return 'blocked';
  if (/complete|success|done|succeeded/i.test(value)) return 'completed';
  return typeof state.state === 'string' && state.state ? state.state : 'unknown';
}


// ---------------------------------------------------------------------------------------------------------------
// Error rates (reported first). Every metric is { count, total, pct, basis, causes: { cause: { count, pct, minutes?,
// examples: [{ ref, at }] } } } with at most two examples per cause. Pure: all inputs are already-read data.
// ---------------------------------------------------------------------------------------------------------------
const pct = (count, total) => total ? round(100 * count / total, 1) : 0;
const refCompare = (a, b) => compare(a.at ?? '', b.at ?? '') || compare(a.ref ?? '', b.ref ?? '');
/** items: [{ cause, ref, at, ms? }] -> metric. Examples are the two most recent per cause (stable order). */
export function rateMetric(items, total, basis, extra = {}) {
  const by = new Map();
  for (const item of items) { const g = by.get(item.cause) ?? []; g.push(item); by.set(item.cause, g); }
  const causes = {};
  for (const [cause, group] of [...by].sort(([a, x], [b, y]) => y.length - x.length || compare(a, b))) {
    const ms = sum(group.map((g) => Number.isFinite(g.ms) ? g.ms : 0));
    causes[cause] = { count: group.length, pct: pct(group.length, items.length), ...(ms > 0 ? { minutes: minutes(ms) } : {}), examples: group.filter((g) => g.ref).sort((a, b) => refCompare(b, a)).slice(0, 2).map(({ ref, at }) => ({ ref, at })) };
  }
  return { count: items.length, total, pct: pct(items.length, total), basis, causes, ...extra };
}

/** Marker (one `.lane-verify` record) -> gate-run cause. Timeouts and isolated-retry verdicts are recorded by verify-lane. */
export function gateCause(marker) {
  if (marker.status === 'timeout' || marker.reason === 'wait-timeout') return 'verify-wait-timeout';
  if (marker.isolatedRetry === 'flaky-outside-diff') return 'flaky-outside-diff';
  if (marker.isolatedRetry === 'still-red') return 'still-red-after-isolated-retry';
  const failures = Array.isArray(marker.retriedFailures) ? marker.retriedFailures : [];
  if ((Array.isArray(marker.retriedTimeouts) && marker.retriedTimeouts.length) || (failures.length && failures.every((f) => f?.kind === 'timeout'))) return 'vitest-timeout';
  return 'in-diff-real-failure';
}

const SOAK = /soak/i;
export function ciCheckName(jobName, runName = '') {
  const name = String(jobName || '').replace(/^hetzner \/ /, '');
  if (/codeql/i.test(name) || /codeql/i.test(runName)) return 'CodeQL';
  if (/daemon-soak/i.test(name)) return 'daemon-soak';
  if (SOAK.test(name) || SOAK.test(runName)) return 'soak-shard';
  if (/smoke/i.test(name)) return 'smoke';
  if (/review.?gate/i.test(name) || /review.?gate/i.test(runName)) return 'review-gate';
  if (/^integration$/i.test(name)) return 'integration';
  if (/^test|shard|vitest|unit/i.test(name)) return 'test-shard';
  return name ? name.replace(/\s*\([^)]*\)\s*$/, '') || 'unknown' : 'ci-unspecified';
}

/** CI runs per PR head. `ciRuns`: [{ id, name, conclusion, headSha, pr, runAttempt, createdAt, updatedAt, jobs? }]. */
export function ciMetrics(ciRuns, window) {
  const all = ciRuns.filter((r) => r.conclusion && inWindow(r.createdAt, window));
  // Review gate is red by design while a PR awaits review: reported apart, never an error.
  const isReview = (r) => /review.?gate/i.test(r.name);
  const awaitingReview = all.filter((r) => isReview(r) && r.conclusion !== 'success' && r.conclusion !== 'cancelled');
  // One verdict per (PR head, workflow): the latest run. An earlier red that a later run cleared is a recovered flake.
  const latest = new Map(), earlierRed = new Set();
  for (const r of all.filter((x) => !isReview(x)).sort((x, y) => compare(x.createdAt, y.createdAt) || (x.runAttempt ?? 0) - (y.runAttempt ?? 0))) {
    const key = `${r.headSha}|${r.name}`, prev = latest.get(key);
    if (prev && ['failure', 'timed_out', 'startup_failure'].includes(prev.conclusion) && r.conclusion === 'success') earlierRed.add(key);
    latest.set(key, r);
  }
  const runs = [...latest.values()];
  const refOf = (r) => r.pr ? `PR #${r.pr}` : `sha ${String(r.headSha).slice(0, 7)}`;
  const superseded = runs.filter((r) => r.conclusion === 'cancelled');
  const red = runs.filter((r) => ['failure', 'timed_out', 'startup_failure'].includes(r.conclusion));
  const byCheck = [], byCause = [];
  for (const r of red) {
    const ref = refOf(r), ms = elapsed(r.updatedAt, r.createdAt);
    const failedJobs = (r.jobs ?? []).filter((j) => ['failure', 'timed_out'].includes(j.conclusion));
    const checks = new Set(failedJobs.length ? failedJobs.map((j) => ciCheckName(j.name, r.name)) : [ciCheckName('', r.name)]);
    for (const check of checks) byCheck.push({ cause: check, ref, at: r.createdAt, ms });
    const soak = [...checks].some((c) => c === 'soak-shard' || c === 'daemon-soak');
    byCause.push({ cause: r.conclusion !== 'failure' ? 'infra' : soak ? 'soak-scenario' : 'real-code-defect', ref, at: r.createdAt, ms });
  }
  return {
    runs: rateMetric(byCause, runs.length, 'latest completed run per PR head and workflow (review-gate excluded)', {
      heads: new Set(runs.map((r) => r.headSha)).size, redHeads: new Set(red.map((r) => r.headSha)).size,
      superseded: rateMetric(superseded.map((r) => ({ cause: 'cancelled-superseded', ref: refOf(r), at: r.createdAt })), runs.length, 'same basis'),
      flakyRecovered: earlierRed.size,
      awaitingReview: { count: awaitingReview.length, note: 'review-gate not green while a PR awaits review: by design, not an error' },
      byCheck: rateMetric(byCheck, runs.length, 'same basis (a run can fail several checks)').causes,
    }),
  };
}

const FIX_KINDS = new Set(['fix', 'ci-heal']);
/** Outcome of a fix/ci-heal session from its state and its final one-line outcome text. First match wins. */
export function fixOutcome(state, text = '') {
  const value = `${typeof state.detail === 'string' ? state.detail : ''} ${text}`;
  const stopped = state.state === 'stopped' || /^\s*stopped\s*$/i.test(state.detail ?? '');
  // Card 130 S2: the harness pushes the verified fix after the session stops, so a stopped session whose own outcome
  // line says the harness pushed it is a delivered fix, not a stop. Future tense ("will push") is only a hand-off.
  if (HARNESS_PUSHED.test(text)) return 'pushed-by-harness';
  if (stopped && (HARNESS_WILL_PUSH.test(text) || /^\s*awaiting verify\b/i.test(text))) return 'handed-to-harness';
  if (stopped && !/\S/.test(text.replace(/^\s*stopped\s*$/i, ''))) return 'stopped-without-outcome';
  if (/load.?flake|quiet.?host/i.test(value)) return 'load-flake-hold';
  if (/gate.?red|verify.?red|gate red/i.test(value)) return 'gate-red-not-pushed';
  if (/escalat/i.test(value)) return 'escalated';
  if (/no (?:ci )?break|no red checks|no-op|not-applicable|stood down|no heal|heal no-op|cancelled leftovers|nothing to/i.test(value)) return 'no-op';
  if (/blocked|refus|denied/i.test(value) || /refus|blocked/i.test(sessionOutcome(state))) return 'blocked';
  if (/push|re-?armed|fixed|repaired|green|verified|hardened|merged main/i.test(value)) return 'pushed';
  return stopped ? 'stopped-without-outcome' : 'other';
}
const HARNESS_PUSHED = /\bharness\b(?![^.\n]{0,40}\b(?:not|never|didn't|did not)\b)[^.\n]{0,80}\b(?:pushed|has pushed|already pushed)\b|\b(?:pushed|re-?pushed) by the harness\b|harness-pushed/i;
const HARNESS_WILL_PUSH = /\bharness (?:will|should|then) (?:push|verify and push)|harness will push/i;

/** Builder launches from build-dispatch-daemon tick rows ({ at, dispatched[], failures[] }). */
export const cardKindOf = (num, cardNames = []) => cardNames.some((n) => n.startsWith(`${num}-`) && /-prevention-/.test(n)) ? 'prevention-card' : 'build';
function summarizeLaunches(items, ticks) {
  const seen = new Map();
  for (const i of items) { const g = seen.get(i.num) ?? []; g.push(i.at); seen.set(i.num, g); }
  // A card attempted in more than one tick was re-dispatched: every attempt after its first is a repeat.
  const repeats = [];
  for (const [num, ats] of seen) for (const at of ats.slice(1)) repeats.push({ cause: 'repeated-same-card', ref: `card ${num}`, at });
  const attempts = items.length;
  const base = rateMetric(items.filter((i) => i.cause !== 'launched'), attempts, 'launch attempts', { launched: items.filter((i) => i.cause === 'launched').length, ticks });
  const repeated = rateMetric(repeats, attempts, 'launch attempts');
  base.causes = { ...base.causes, ...Object.fromEntries(Object.entries(repeated.causes).map(([k, v]) => [k, { ...v, pct: pct(v.count, attempts) }])) };
  base.repeatedSameCard = repeated.count;
  return base;
}
const attemptTime = (row, tickAt) => [row?.recordedAt, row?.at, /\d{4}-\d\d-\d\dT[\d:.]+Z/.exec(String(row?.attempt ?? ''))?.[0], tickAt].find((v) => Number.isFinite(stamp(v)));
/** Launch attempts from tick rows; prepare PR-list observation failures are counted separately per tick. */
export function builderMetrics(ticks, window, cardNames = []) {
  const ordered = [...ticks].sort((x, y) => compare(x.at, y.at));
  const items = [], prepSeen = new Set(), headSeenAt = new Map();
  const observationReasons = new Map();
  let observationCount = 0;
  const list = (v) => Array.isArray(v) ? v : [];
  const failCause = (f) => /not confirmed/i.test(String(f.reason ?? f.evidence?.reason ?? '')) ? 'launch-not-confirmed' : 'failed';
  const headOf = (f) => `${f.num}|${f.stage ?? ''}|${String(f.reason ?? f.evidence?.reason ?? '').slice(0, 60)}`;
  for (const t of ordered) {
    const live = inWindow(t.at, window);
    if (live) {
      for (const d of list(t.dispatched)) items.push({ cause: 'launched', ref: `card ${d.num}`, at: t.at, num: d.num, kind: cardKindOf(d.num, cardNames) });
      for (const f of list(t.failures)) if (f?.stage === 'dispatch') items.push({ cause: failCause(f), ref: `card ${f.num}`, at: t.at, num: f.num, kind: cardKindOf(f.num, cardNames) });
    }
    // Card 130 S2: prepare lists are cumulative across ticks, so one failed attempt shows up in every later tick (and
    // carried-over ones in the first tick of the window). Count each attempt once: ticks before the window only seed
    // what is already known; a row with an attempt id counts per attempt; a row without one counts once per card +
    // stage + reason, and not at all when an attempt-bearing row already told that same story. Its time is
    // recordedAt, else the stamp inside the attempt id, else the tick; it must fall inside the window.
    // An undated stored (held) failure first seen in the very first tick of the log is carried over from before the log began: unknown time, not counted.
    const undated = (row) => t === ordered[0] && row?.held === true && !row?.recordedAt && !row?.at && !/\d{4}-\d\d-\d\dT/.test(String(row?.attempt ?? ''));
    const emit = (cause, row, id, fresh) => { if (fresh && live && !undated(row)) items.push({ cause, ref: `card ${row.num ?? row}`, at: attemptTime(row, t.at), num: `prepare:${row.num ?? row}`, kind: 'prepare' }); };
    for (const d of list(t.prepare?.launched)) {
      const key = `l|${d.num ?? d}|${d.attempt ?? d.at ?? d.sessionSlug ?? ''}`;
      emit('launched', d, key, !prepSeen.has(key) && prepSeen.add(key));
    }
    const observationSeen = new Set();
    const failures = list(t.prepare?.failures).filter((f) => {
      if (!f || typeof f !== 'object') return false;
      const observationReason = String(f.reason ?? f.evidence?.reason ?? '');
      if (f.cause !== 'daemon-observation' || f.stage !== 'retirement'
        || !(/gh-throttle\.mjs pr list|PR listing call budget/.test(observationReason)
          || (/^gh-throttle:.*throttl/i.test(observationReason) && /pr list/.test(observationReason)))) return true;
      // No prepare launched: count each card + normalized reason once in this tick, independent of attempt metadata.
      const reason = String(f.reason ?? f.evidence?.reason ?? '').replace(/\d+/g, 'N').slice(0, 90);
      const key = `${f.num}|${reason}`;
      if (live && !observationSeen.has(key)) {
        observationSeen.add(key);
        observationCount++;
        observationReasons.set(reason, (observationReasons.get(reason) ?? 0) + 1);
      }
      return false;
    });
    for (const f of [...failures.filter((x) => x.attempt), ...failures.filter((x) => !x.attempt)]) {
      const head = `h|${headOf(f)}`, key = f.attempt ? `f|${f.num}|${f.attempt}` : head, when = stamp(attemptTime(f, t.at));
      let fresh = !prepSeen.has(key) && prepSeen.add(key);
      // The same failure is often listed first without an attempt id and a tick later with one: that is one attempt.
      // Only an attempt-less row can be that earlier listing, and it is spent by the first attempt that claims it: two
      // attempt-bearing rows (different ids) minutes apart are two attempts, however close, and never absorb each other.
      if (f.attempt && headSeenAt.has(head)) {
        if (fresh && Math.abs(when - headSeenAt.get(head)) <= 600000) fresh = false;
        headSeenAt.delete(head);
      } else if (!f.attempt && fresh && !undated(f)) headSeenAt.set(head, when); // a carried-over row is not an earlier listing of a new attempt
      prepSeen.add(head);
      emit(failCause(f), f, key, fresh);
    }
  }
  for (let i = items.length - 1; i >= 0; i--) if (items[i].kind === 'prepare' && !inWindow(items[i].at, window)) items.splice(i, 1);
  const inTick = ordered.filter((t) => inWindow(t.at, window)).length;
  const main = summarizeLaunches(items.filter((i) => i.kind !== 'prepare'), inTick);
  main.byKind = Object.fromEntries(['build', 'prevention-card', 'prepare'].map((k) => [k, summarizeLaunches(items.filter((i) => i.kind === k), inTick)]));
  if (observationCount) main.prepareObservationFailures = { count: observationCount, byReason: Object.fromEntries(observationReasons) };
  return main;
}

const DAEMON_PATTERNS = [
  ['smokeFailures', /\bsmoke-fail(?:ed|ure)?\b/, /daemon-rebuild: smoke|\bsmoke-fail/, 'smoke events'],
  ['concurrentMover', /concurrent-mover/, null, 'log lines'],
  ['tickInProgress', /tick-in-progress/, null, 'log lines'],
  ['rateLimit', /rate limit (?:exceeded|hit)|secondary rate limit|gh-throttle[^\n]*(?:backoff|rate limit)/i, null, 'log lines'],
  ['ghReadFailures', /Command failed: gh |gh read fail|gh: [^\n]*\(HTTP 5\d\d\)/, null, 'log lines'],
];
/** `entries`: [{ source, at, line }] already expanded (repeat markers replayed) and windowed. */
export function daemonMetrics(entries) {
  const out = {};
  for (const [key, pattern, basisPattern, basis] of DAEMON_PATTERNS) {
    const hits = entries.filter((e) => pattern.test(e.line) && !(key === 'ghReadFailures' && DAEMON_PATTERNS[3][1].test(e.line)));
    const total = basisPattern ? entries.filter((e) => basisPattern.test(e.line)).length : entries.length;
    out[key] = rateMetric(hits.map((e) => ({ cause: key === 'ghReadFailures' ? (e.line.match(/--repo (\S+)/)?.[1] ?? 'other') : e.source, ref: e.source, at: e.at })), total, basis);
  }
  return out;
}

/** Attribute each log line to the nearest preceding timestamp (many daemon lines carry none); drop what has no anchor. */
export function stampedEntries(lines, source, window) {
  let at = null, unattributed = 0;
  const entries = [], unanchored = [];
  for (const raw of lines) {
    const m = LOG_TIMESTAMP_RE.exec(raw);
    if (m) at = m[0].trim();
    if (!at) { unattributed++; unanchored.push(raw); continue; }
    if (inWindow(at, window)) entries.push({ source, at, line: stripLogTimestamp(raw) });
  }
  return { entries, unattributed, unanchored };
}

/** Parse build-dispatch tick rows (`{"at":..,"timings":..,"dispatched":[..],"failures":[..]}`), tolerating a stamp prefix. */
export function parseBuildTicks(lines) {
  const out = [];
  for (const line of lines) {
    const i = line.indexOf('{"at"');
    if (i < 0) continue;
    const row = json(line.slice(i));
    if (row && typeof row.at === 'string') out.push({ at: row.at, dispatched: row.dispatched, failures: row.failures, prepare: row.prepare && { launched: row.prepare.launched, failures: row.prepare.failures } });
  }
  return out;
}

export function buildErrorRates({ window, notes = {}, prsOpened = [], prKinds = {}, cardNames = [], cutoff, gateRuns, killed, waitTimeouts, fixSessions, ciRuns, buildTicks, daemonEntries }) {
  const gateItems = [
    ...gateRuns.filter((g) => g.red).map((g) => ({ cause: g.cause, ref: g.ref, at: g.at, ms: g.ms })),
    ...waitTimeouts,
  ];
  const gateTotal = gateRuns.length + waitTimeouts.length;
  const gateMetric = rateMetric(gateItems, gateTotal, 'local gate attempts (lane markers + verify-daemon kills + wait-timeouts)', { flakyRescuedGreen: gateRuns.filter((g) => !g.red && g.cause === 'flaky-outside-diff').length, markerSample: 'each lane keeps only its last two markers' });
  if (killed.length) {
    gateMetric.causes['killed-superseded'] = { count: killed.length, examples: killed.filter((k) => k.ref).sort((a, b) => refCompare(b, a)).slice(0, 2).map(({ ref, at }) => ({ ref, at })) };
    gateMetric.killedSuperseded = killed.length;
    gateMetric.basis += '; killed-superseded runs are reported apart and excluded from the rate';
  }
  const fixOutcomes = rateMetric(fixSessions.map((s) => ({ cause: s.outcome, ref: s.pr ? `PR #${s.pr}` : `session ${s.session}`, at: s.at, ms: s.ms })), fixSessions.length, 'fix/ci-heal sessions');
  const rounds = new Map();
  for (const s of fixSessions) if (s.pr) rounds.set(s.pr, (rounds.get(s.pr) ?? 0) + 1);
  const roundList = [...rounds].map(([pr, n]) => ({ pr, rounds: n })).sort((a, b) => b.rounds - a.rounds || a.pr - b.pr);
  return {
    gateRuns: { ...gateMetric },
    ci: ciMetrics(ciRuns, window).runs,
    fixSessions: { ...fixOutcomes, rounds: { prs: roundList.length, multiRoundPrs: roundList.filter((r) => r.rounds > 1).length, max: roundList[0]?.rounds ?? 0, top: roundList.slice(0, 5) } },
    builderLaunches: builderMetrics(buildTicks, window, cardNames),
    daemonErrors: daemonMetrics(daemonEntries),
    mergeConflicts: conflictMetrics(conflictEvents(daemonEntries, fixSessions), prsOpened, window, cutoff),
    byKind: Object.fromEntries(['code', 'card-only'].map((kind) => {
      const mine = (pr) => (prKinds[pr] ?? 'code') === kind;
      const fix = fixSessions.filter((s) => mine(s.pr)), opened = prsOpened.filter((p) => mine(p.number));
      const r = new Map(); for (const s of fix) if (s.pr) r.set(s.pr, (r.get(s.pr) ?? 0) + 1);
      const rl = [...r].map(([pr, n]) => ({ pr, rounds: n })).sort((a, b) => b.rounds - a.rounds || a.pr - b.pr);
      const ttm = opened.filter((p) => p.mergedAt && inWindow(p.mergedAt, window)).map((p) => elapsed(p.mergedAt, p.createdAt));
      return [kind, {
        prsOpened: opened.length,
        timeToMerge: { merged: ttm.length, medianMin: minutes(percentile(ttm, 0.5)), p90Min: minutes(percentile(ttm, 0.9)) },
        ci: ciMetrics(ciRuns.filter((x) => mine(x.pr)), window).runs,
        fixSessions: { ...rateMetric(fix.map((s) => ({ cause: s.outcome, ref: s.pr ? `PR #${s.pr}` : `session ${s.session}`, at: s.at, ms: s.ms })), fix.length, 'fix/ci-heal sessions'), rounds: { prs: rl.length, multiRoundPrs: rl.filter((x) => x.rounds > 1).length, max: rl[0]?.rounds ?? 0, top: rl.slice(0, 5) } },
        mergeConflicts: conflictMetrics(conflictEvents(daemonEntries, fixSessions).filter((i) => mine(i.pr)), opened, window, cutoff),
      }];
    })),
    notes: { classifiedPrs: Object.keys(prKinds).length, note_kind: 'card-only = every changed path under backlog/ (scripts/ci-card-only.mjs); unclassified PRs count as code', ciRunsTruncated: Boolean(notes.ciRunsTruncated), verifyLogUnstampedLines: notes.verifyUnstamped ?? 0, verifyLogUnstampedSuperseded: notes.verifyUnstampedSuperseded ?? 0, note: 'lines with no preceding timestamp (before #4076) cannot be placed in the window and are excluded' },
  };
}

/** Operator-reported date scoping was tightened (2026-10-06 ~15:00 ET); conflicts are reported before/after it. */
export const SCOPING_CUTOFF = '2026-10-06T19:00:00.000Z';
const CONFLICT_EVENTS = [
  ['mechanical-rebase', /unowned-mechanical-rebase|stacked-rebase|rebase-onto-main|rebase-cap-exhausted/],
  ['conflict-fix-round', /dispatch-conflict-fix|fixing-conflict|escalated-conflict|conflictFixRoundsSpent|conflict-resolution/],
  ['drain-overlap-yield', /overlap-yield/],
  ['scope-overlap-wait', /scope-overlap/],
];
/** Merge-conflict events from stamped daemon lines, conflict-fix sessions, and newly CONFLICTING PRs. */
export function conflictEvents(daemonEntries, fixSessions) {
  const items = [];
  for (const e of daemonEntries) {
    for (const m of e.line.matchAll(/"num":(\d+),"isConflicting":true[^}]*?"newlyDetected":true/g)) items.push({ cause: 'newly-conflicting-pr', ref: `PR #${m[1]}`, pr: Number(m[1]), at: e.at });
    const hit = CONFLICT_EVENTS.find(([, pattern]) => pattern.test(e.line));
    if (hit) { const n = e.line.match(/PR #(\d+)|#(\d{3,})|fix-(\d+)/)?.slice(1).find(Boolean); items.push({ cause: hit[0], ref: n ? `PR #${n}` : e.source, pr: n ? Number(n) : null, at: e.at }); }
  }
  for (const f of fixSessions) if (f.conflict) items.push({ cause: 'conflict-fix-session', ref: f.pr ? `PR #${f.pr}` : `session ${f.session}`, pr: f.pr, at: f.at, ms: f.ms });
  return items;
}
export function conflictMetrics(items, prsOpened, window, cutoff = SCOPING_CUTOFF) {
  const part = (from, to) => {
    const w = { since: from, until: to };
    const opened = prsOpened.filter((p) => inWindow(p.createdAt, w)).length;
    const mine = items.filter((i) => inWindow(i.at, w));
    const hours = round((stamp(to) - stamp(from)) / 3600000, 1);
    return { window: w, hours, ...rateMetric(mine, opened, 'PRs opened in the period (events can exceed PRs)', { prsOpened: opened, eventsPerPr: opened ? round(mine.length / opened, 2) : 0, minutes: minutes(sum(mine.map((i) => Number.isFinite(i.ms) ? i.ms : 0))) }) };
  };
  const cut = new Date(cutoff).toISOString();
  const beforeEnd = stamp(window.until) < stamp(cut) ? window.until : cut, afterStart = stamp(window.since) > stamp(cut) ? window.since : cut;
  return {
    ...part(window.since, window.until),
    beforeAfter: { cutoff: cut, before: stamp(window.since) < stamp(beforeEnd) ? part(window.since, beforeEnd) : null, after: stamp(afterStart) < stamp(window.until) ? part(afterStart, window.until) : null },
  };
}

/** Bounded gh read of PRs opened in the window (<= 5 pages, newest first). */
export function fetchOpenedPrs(window, gh, { repo = CONSTELLATION_REPOS.we.slug, maxPages = 5 } = {}) {
  const out = [];
  if (typeof gh !== 'function') return { prs: out, found: false };
  let found = false;
  for (let page = 1; page <= maxPages; page++) {
    const data = gh(['api', `repos/${repo}/pulls?state=all&sort=created&direction=desc&per_page=100&page=${page}`]);
    if (!Array.isArray(data)) break;
    found = true;
    for (const p of data) if (p?.created_at) out.push({ number: p.number, createdAt: p.created_at, mergedAt: p.merged_at ?? null, headRef: p.head?.ref ?? null, author: p.user?.login ?? null });
    if (data.length < 100 || stamp(data.at(-1)?.created_at) < stamp(window.since)) break;
  }
  return { prs: out.filter((p) => inWindow(p.createdAt, window)), found };
}

/** Classify PRs card-only vs code from their changed paths (bounded: `cap` REST lookups, fail-closed to code). */
export function fetchPrKinds(numbers, gh, { repo = CONSTELLATION_REPOS.we.slug, cap = 250, filesOut = null } = {}) {
  const kinds = {};
  if (typeof gh !== 'function') return kinds;
  for (const n of [...new Set(numbers.filter(Boolean))].slice(0, cap)) {
    const files = gh(['api', `repos/${repo}/pulls/${n}/files?per_page=100`]);
    if (!Array.isArray(files)) continue;
    if (filesOut) filesOut[n] = files;
    // 100+ files cannot be proven card-only from one page: fail closed.
    kinds[n] = files.length < 100 && classifyCardOnly({ event: 'pull_request', files: files.map((f) => f.filename) }).light ? 'card-only' : 'code';
  }
  return kinds;
}

/** gh runner: JSON or null on any failure. Stderr is dropped so no credential text can leak into a report. */
export function makeGh({ home = homedir(), env = process.env, exec = execFileSyncThrottled } = {}) {
  const shim = join(home, '.claude/github-app-token/gh-shim');
  const PATH = fs.existsSync(shim) ? `${shim}:${env.PATH ?? ''}` : env.PATH;
  return (args) => { try { return JSON.parse(exec('gh', args, { env: { ...env, PATH }, encoding: 'utf8', timeout: 45000, maxBuffer: 32 * MiB, stdio: ['ignore', 'pipe', 'ignore'] })); } catch { return null; } };
}

/** Bounded gh read: <= maxPages run pages and <= maxJobCalls job lookups (only non-green runs, newest first). */
export function fetchCiRuns(window, gh, { repo = CONSTELLATION_REPOS.we.slug, maxPages = 8, maxJobCalls = 40 } = {}) {
  if (typeof gh !== 'function') return { runs: [], found: false, calls: 0, truncated: false };
  const created = encodeURIComponent(`${window.since}..${window.until}`);
  const raw = []; let calls = 0, found = false, truncated = false;
  for (let page = 1; page <= maxPages; page++) {
    calls++;
    const data = gh(['api', `repos/${repo}/actions/runs?event=pull_request&created=${created}&per_page=100&page=${page}`]);
    if (!data || !Array.isArray(data.workflow_runs)) break;
    found = true; raw.push(...data.workflow_runs);
    if (data.workflow_runs.length < 100) break;
    if (page === maxPages) truncated = true;
  }
  const runs = raw.map((r) => ({ id: r.id, name: r.name, conclusion: r.conclusion, headSha: r.head_sha, pr: r.pull_requests?.[0]?.number ?? null, runAttempt: r.run_attempt, createdAt: r.created_at, updatedAt: r.updated_at }));
  const red = runs.filter((r) => !/review.?gate/i.test(r.name) && ['failure', 'timed_out', 'startup_failure'].includes(r.conclusion)).sort((a, b) => compare(b.createdAt, a.createdAt)).slice(0, maxJobCalls);
  for (const r of red) { calls++; const data = gh(['api', `repos/${repo}/actions/runs/${r.id}/jobs?per_page=100`]); if (data && Array.isArray(data.jobs)) r.jobs = data.jobs.map((j) => ({ name: j.name, conclusion: j.conclusion })); }
  return { runs, found, calls, truncated };
}

/** Pure metrics core. Input arrays may be unordered; sources and all maps are sorted. */
export function extractMetrics({ window, falseFindings = null, changeRequests = null, sessions = [], durations = [], reaped = [], markers = [], verifyLines = [], refusalLines = [], ciRuns = [], prsOpened = [], prKinds = {}, cardNames = [], buildTicks = [], buildLines = [], daemonLogs = {}, executorRuns = null, frictionRuns = [], dispatchRuns = [], sources = {} }) {
  const selected = sessions.filter(({ state }) => inWindow(state.createdAt || state.updatedAt, window))
    .sort((a, b) => compare(a.state.sessionId ?? a.state.name ?? '', b.state.sessionId ?? b.state.name ?? '') || compare(JSON.stringify(a), JSON.stringify(b)));
  const byKind = new Map(), outcomes = new Map(), prs = new Map(), denials = new Map(), holds = new Map(), reasons = new Map(), refusals = new Map(), refusalPrs = new Map();
  const times = [], gates = [], loops = [], waits = [], reapedWaits = [], records = [], fixSessions = [], gateRuns = [];
  const waitTimeoutItems = [], frictionRecords = [];
  let waitTimeoutSessions = 0, transcriptsTruncated = 0, bytesRead = 0, waiterMs = 0;
  for (const { state, transcript = {}, friction = null } of selected) {
    const ms = elapsed(state.lastTerminalAt || state.updatedAt, state.createdAt || state.updatedAt);
    times.push(ms);
    const name = String(state.name ?? ''), kind = name.match(/^(.*?)-(?=\d)/)?.[1] || 'other';
    const pr = Number(name.match(/\d+/)?.[0] ?? String(state.intent ?? '').match(/#(\d+)/)?.[1]) || null;
    const session = String(state.sessionId ?? state.name ?? 'unknown');
    const parsed = parseTranscript(transcript.entries ?? []);
    const outcome = sessionOutcome(state);
    add(outcomes, outcome);
    const group = byKind.get(kind) ?? []; group.push(ms); byKind.set(kind, group);
    if (pr !== null) { const group = prs.get(pr) ?? []; group.push(ms); prs.set(pr, group); }
    gates.push(...parsed.gates);
    if (friction) frictionRecords.push(friction);
    if (FIX_KINDS.has(kind)) fixSessions.push({ session, pr, conflict: /conflict|rebase|merged? main/i.test(`${state.detail ?? ''} ${parsed.outcomeLine}`), outcome: fixOutcome(state, parsed.outcomeLine), at: state.lastTerminalAt || state.updatedAt || state.createdAt, ms });
    for (const g of parsed.gates) if (g.waitTimeout) waitTimeoutItems.push({ cause: 'verify-wait-timeout', ref: `session ${session}`, at: g.at, ms: g.ms ?? 0 });
    if (parsed.gates.some((g) => g.waitTimeout)) waitTimeoutSessions++;
    for (const [type, count] of Object.entries(parsed.denials)) add(denials, type, count);
    loops.push(...parsed.loops.map((loop) => ({ session, ...loop, command: redact(loop.command) })));
    transcriptsTruncated += Number(Boolean(transcript.truncated)); bytesRead += transcript.bytesRead ?? 0;
    records.push({ session, name, kind, pr, outcome, minutes: minutes(ms), outcomeLine: parsed.outcomeLine, truncated: Boolean(transcript.truncated) });
  }
  for (const row of durations) {
    if (!inWindow(row.at, window) || !Number.isFinite(row.ms) || row.ms < 0) continue;
    const kind = typeof row.kind === 'string' ? row.kind : 'unknown';
    const group = holds.get(kind) ?? []; group.push(row.ms); holds.set(kind, group);
  }
  for (const row of reaped) {
    if (!inWindow(row.reapedAt, window)) continue;
    add(reasons, typeof row.reason === 'string' ? row.reason : 'unknown');
    if (Number.isFinite(stamp(row.requestedAt))) { const ms = elapsed(row.reapedAt, row.requestedAt); waiterMs += ms; reapedWaits.push(ms); }
  }
  // Marker waits and reaped waiter lifetimes describe different populations.
  const markerSeen = new Set(), markerModes = new Map(), markerGate = [], markerVitest = [], markerStandards = [];
  let markerCount = 0;
  for (const row of markers) {
    if (!inWindow(row.finishedAt, window)) continue;
    const key = JSON.stringify([row.sha, row.startedAt]);
    if (markerSeen.has(key)) continue;
    markerSeen.add(key); markerCount++;
    const cause = gateCause(row);
    gateRuns.push({ red: row.status === 'red' || row.status === 'timeout', cause, ref: `sha ${String(row.sha ?? '').slice(0, 7)}`, at: row.finishedAt, ms: elapsed(row.finishedAt, row.startedAt) });
    const phases = row.phases ?? {};
    add(markerModes, phases.admissionMode ?? 'unknown');
    for (const [field, xs] of [['admissionWaitMs', waits], ['gateMs', markerGate], ['vitestMs', markerVitest], ['standardsMs', markerStandards]]) {
      if (Number.isFinite(phases[field]) && phases[field] >= 0) xs.push(phases[field]);
    }
  }
  const verifyDaemon = { starts: 0, superseded: 0, codeNull: 0, codeChanged: 0, sigterm: 0, note: 'untimestamped log tail window' };
  const patterns = { starts: /^\s*dispatching verify for /, superseded: /superseded by a newer request/, codeNull: /exited with code null/, codeChanged: /loop stopped \(code-changed\)/, sigterm: /^verify-daemon: SIGTERM/ };
  for (const raw of verifyLines) { const line = stripLogTimestamp(raw); for (const [key, pattern] of Object.entries(patterns)) if (pattern.test(line)) verifyDaemon[key]++; }
  // #xlewnhs — which test selection the dispatched gates used (since-last-green vs whole-PR vs full), from their selection lines.
  for (const raw of verifyLines) { const sel = parseSelectionLine(raw); if (sel?.kind === 'selection') (verifyDaemon.selectionModes ??= {})[sel.mode] = (verifyDaemon.selectionModes[sel.mode] ?? 0) + 1; }
  for (const line of refusalLines) {
    // Tick summaries report counts, not individual refusal events/reasons.
    if (/\bdispatched \d+, refused \d+\b/.test(line)) continue;
    if (!/\b(?:reconcile-refused|refused)\b/.test(line)) continue;
    const reason = line.match(/(?:reconcile-refused|\brefused)\s+([a-z][a-z0-9-]+)/)?.[1] ?? 'unparsed';
    add(refusals, reason);
    const pr = line.match(/PR #(\d+)/)?.[1];
    if (pr) add(refusalPrs, Number(pr));
  }
  const gateTimes = gates.filter((g) => g.ms !== null).map((g) => g.ms), total = sum(times), gateMs = sum(gateTimes);
  const stats = (xs) => ({ count: xs.length, minutes: minutes(sum(xs)), medianMin: minutes(percentile(xs, 0.5)), p90Min: minutes(percentile(xs, 0.9)) });
  const verifyGates = gates.filter((g) => g.kinds.includes('verifyLane'));
  const verifyTimes = verifyGates.filter((g) => g.ms !== null).map((g) => g.ms);
  const directVitest = gates.filter((g) => g.kinds.includes('directVitest'));
  const seconds = (xs, p = 0.5) => round(percentile(xs, p) / 1000);
  records.sort((a, b) => b.minutes - a.minutes || compare(a.session, b.session));
  const stampedVerify = stampedEntries(verifyLines, 'verify-daemon', window);
  const killed = stampedVerify.entries.filter((e) => /superseded by a newer request/.test(e.line)).map((e) => ({ ref: e.line.match(/web-everything\/lane-\d+/)?.[0] ?? 'verify-daemon', at: e.at }));
  const daemonEntries = [stampedVerify.entries, ...Object.entries({ 'build-dispatch': buildLines, ...daemonLogs }).sort(([a], [b]) => compare(a, b)).map(([source, lines]) => stampedEntries(lines, source, window).entries)].flat();
  const errorRates = buildErrorRates({ window, prsOpened, prKinds, cardNames, cutoff: sources.scopingCutoff, notes: { ciRunsTruncated: sources.ci?.truncated, verifyUnstamped: stampedVerify.unattributed, verifyUnstampedSuperseded: stampedVerify.unanchored.filter((l) => /superseded by a newer request/.test(l)).length }, gateRuns, killed, waitTimeouts: waitTimeoutItems.filter((w) => inWindow(w.at, window)), fixSessions, ciRuns, buildTicks, daemonEntries });
  return {
    window: { since: window.since, until: window.until },
    errorRates: { ...errorRates, ...(falseFindings ? { falseFindings } : {}) },
    ...(changeRequests ? { changeRequests } : {}),
    frictions: buildFrictions([...frictionRecords, ...frictionRuns], { prKinds, sources: sources.frictions ?? {} }),
    buildOutcomes: summarizeBuildOutcomes(dispatchRuns, { prKinds }),
    ...(executorRuns ? { executors: executorTable({ claude: records.map((r) => ({ task: r.pr ? `pr-${r.pr}` : r.name || r.session, ms: r.minutes * 60000, failed: ['failed', 'timed-out', 'cancelled'].includes(r.outcome), role: r.kind })), ...executorRuns }) } : {}),
    sessions: { ...stats(times), byKind: ordered(new Map([...byKind].map(([key, xs]) => [key, { count: xs.length, minutes: minutes(sum(xs)) }]))), outcomes: ordered(outcomes), records: records.slice(0, 60) },
    gate: { minutesInGate: minutes(gateMs), shareInGate: total ? round(Math.min(1, gateMs / total), 3) : 0, commands: gates.length, medianMin: minutes(percentile(verifyTimes, 0.5)), p90Min: minutes(percentile(verifyTimes, 0.9)), allCommands: stats(gateTimes), verifyLane: { calls: verifyGates.length, medianMin: minutes(percentile(verifyTimes, 0.5)), p90Min: minutes(percentile(verifyTimes, 0.9)), waitTimeouts: verifyGates.filter((g) => g.waitTimeout).length }, directVitest: { runs: directVitest.length, minutes: minutes(sum(directVitest.map((g) => g.ms ?? 0))) }, waitTimeouts: gates.filter((g) => g.waitTimeout).length, waitTimeoutSessions, waitTimeoutMinutes: minutes(sum(gates.filter((g) => g.waitTimeout).map((g) => g.ms ?? 0))) },
    admission: { waitMedianSec: round(percentile(waits, 0.5) / 1000), waitP90Sec: round(percentile(waits, 0.9) / 1000), holdsByKind: ordered(new Map([...holds].map(([key, xs]) => [key, stats(xs)]))), markers: { count: markerCount, byMode: ordered(markerModes), gateMedianSec: seconds(markerGate), gateP90Sec: seconds(markerGate, 0.9), vitestMedianSec: seconds(markerVitest), standardsMedianSec: seconds(markerStandards) }, reaped: { waiterMedianSec: seconds(reapedWaits), waiterP90Sec: seconds(reapedWaits, 0.9), byReason: ordered(reasons), waiterMinutes: minutes(waiterMs) } },
    denials: { byType: ordered(denials), total: sum([...denials.values()]) },
    loops: { count: loops.length, top: loops.sort((a, b) => b.count - a.count || compare(a.session, b.session) || compare(a.command, b.command)).slice(0, 10) },
    verifyDaemon,
    topPrs: [...prs].map(([pr, xs]) => ({ pr, sessions: xs.length, minutes: minutes(sum(xs)), ms: sum(xs) })).sort((a, b) => b.ms - a.ms || a.pr - b.pr).slice(0, 10).map(({ ms, ...row }) => row),
    refusalByPr: [...refusalPrs].map(([pr, count]) => ({ pr, count })).sort((a, b) => b.count - a.count || a.pr - b.pr).slice(0, 10),
    refusalReasons: [...refusals].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count || compare(a.reason, b.reason)).slice(0, 20),
    truncation: { transcriptsTruncated, bytesRead },
    sources: Object.fromEntries(Object.entries({ ...sources, verifyDaemon: { ...sources.verifyDaemon, windowed: false } }).sort(([a], [b]) => compare(a, b))),
  };
}

function children(path, io) { try { return io.readdirSync(path, { withFileTypes: true }).sort((a, b) => compare(a.name, b.name)); } catch { return []; } }
function exists(path, io) { try { return io.statSync(path).isFile(); } catch { return false; } }
function directory(path, io) { try { return io.statSync(path).isDirectory(); } catch { return false; } }
/** Small XML-plist reader: paired dictionary keys, recursive values, no external entity expansion. */
export function parsePlistXml(text) {
  try {
    if (typeof text !== 'string' || /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(text)) return null;
    text = text.trim().replace(/^<\?xml\s+[^?]*\?>\s*/, '').replace(/^<!DOCTYPE\s+plist\s+[^<>\[\]]*>\s*/, '');
    const tokens = text.match(/<!--[\s\S]*?-->|<[^<>]*>|[^<]+/g) ?? [];
    if (tokens.join('') !== text) return null;
    let i = 0;
    const bad = () => { throw new Error('malformed plist'); };
    const skip = () => { while (/^\s*$/.test(tokens[i] ?? 'x') || tokens[i]?.startsWith('<!--')) i++; };
    const decode = (value) => value.replace(/&(?:amp;|lt;|gt;|quot;|apos;|#\d+;|#x[\da-fA-F]+;)?/g, (entity) => {
      const named = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'" };
      if (named[entity]) return named[entity];
      if (!entity.startsWith('&#')) return bad();
      const n = entity[2] === 'x' ? parseInt(entity.slice(3, -1), 16) : Number(entity.slice(2, -1));
      if (!(n === 9 || n === 10 || n === 13 || n >= 32 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff))) return bad();
      return String.fromCodePoint(n);
    });
    const read = () => {
      skip();
      const open = /^<(plist|dict|array|key|string|integer|true|false)(\s+version\s*=\s*(?:"1\.0"|'1\.0'))?\s*(\/?)>$/.exec(tokens[i++] ?? '');
      if (!open || open[2] && open[1] !== 'plist') return bad();
      const tag = open[1], children = [], closed = Boolean(open[3]);
      let value = '';
      if (!closed) {
        if (['key', 'string', 'integer'].includes(tag)) {
          while (i < tokens.length && !tokens[i].startsWith('</')) {
            if (tokens[i].startsWith('<!--')) { i++; continue; }
            if (tokens[i].startsWith('<')) return bad();
            value += decode(tokens[i++]);
          }
        } else {
          skip();
          while (i < tokens.length && !tokens[i].startsWith('</')) { children.push(read()); skip(); }
        }
        if (tokens[i++] !== `</${tag}>`) return bad();
      }
      if (tag === 'dict') {
        value = {};
        for (let j = 0; j < children.length; j += 2) {
          const key = children[j], next = children[j + 1];
          if (key.tag !== 'key' || !next || ['key', 'plist'].includes(next.tag)) return bad();
          Object.defineProperty(value, key.value, { value: next.value, enumerable: true, configurable: true });
        }
      } else if (tag === 'array') {
        if (children.some((x) => ['key', 'plist'].includes(x.tag))) return bad();
        value = children.map((x) => x.value);
      } else if (tag === 'plist') {
        if (children.length !== 1 || children[0].tag !== 'dict') return bad();
        value = children[0].value;
      } else if (tag === 'integer') {
        if (!/^[+-]?\d+$/.test(value.trim())) return bad();
        value = Number(value);
      } else if (tag === 'true' || tag === 'false') {
        if (children.length) return bad();
        value = tag === 'true';
      }
      return { tag, value };
    };
    const root = read(); skip();
    return root.tag === 'plist' && i === tokens.length ? root.value : null;
  } catch { return null; }
}

export function resolveDaemonLog(name, { env = process.env, home = homedir(), io = fs } = {}) {
  const clone = { 'fix-dispatch-daemon': 'wev-fix-daemon', 'review-daemon': 'wev-review-daemon' }[name];
  if (!clone) throw new Error(`unknown daemon: ${name}`);
  const file = join(env.WE_CORONER_LAUNCH_AGENTS || join(home, 'Library/LaunchAgents'), `com.we.${name}.plist`);
  const warnings = [];
  try {
    const stat = io.statSync(file);
    if (!stat.isFile() || stat.size > 64 * 1024) throw new Error('oversized or non-file plist');
    const text = io.readFileSync(file, 'utf8');
    const plist = Buffer.byteLength(text) <= 64 * 1024 ? parsePlistXml(text) : null;
    const path = plist?.StandardOutPath;
    if (path === undefined) throw new Error('no StandardOutPath');
    if (typeof path === 'string' && isAbsolute(path) && resolve(path).startsWith(resolve(home) + sep)) {
      return { file: resolve(path), via: 'plist', warnings };
    }
    warnings.push({ kind: 'plist-path-refused', daemon: name, file, path });
  } catch (error) {
    if (error.code !== 'ENOENT') warnings.push({ kind: 'plist-unreadable', daemon: name, file });
  }
  if (env.WE_CORONER_DAEMON_DIR) return { file: join(env.WE_CORONER_DAEMON_DIR, `${name}.log`), via: 'env', warnings };
  if (!DAEMON_CLONE_SEED.includes(clone)) throw new Error(`unregistered daemon clone: ${clone}`);
  return { file: join(home, 'workspace', clone, '.conveyor', `${name}.log`), via: 'registry', warnings };
}

export function collectInputs(window, { env = process.env, home = homedir(), io = fs, gh = null } = {}) {
  const paths = {
    jobs: env.WE_CORONER_JOBS || join(home, '.claude/jobs'),
    archive: env.WE_CORONER_JOBS_ARCHIVE || join(home, '.claude/jobs-archive'),
    projects: env.WE_CORONER_PROJECTS || join(home, '.claude/projects'),
    daemon: env.WE_CORONER_DAEMON_DIR || join(home, 'workspace', 'wev-review-daemon', '.conveyor'),
    verify: env.WE_CORONER_VERIFY_LOG || join(home, 'workspace/.operations/coordination/verify-daemon.log'),
    admission: env.WE_CORONER_ADMISSION || join(home, 'workspace/.lanes/.admission/heavy'),
    coord: env.WE_CORONER_COORD || join(home, 'workspace/.operations/coordination'),
    lanes: env.WE_CORONER_LANES || join(home, 'workspace/.lanes/web-everything'),
  };
  const sources = {}, sessions = [], seen = new Set();
  const read = (file, options = {}) => readBounded(file, { io, ...options });
  for (const key of ['jobs', 'archive']) {
    const files = [];
    for (const child of children(paths[key], io).filter((x) => x.isDirectory())) {
      files.push(join(paths[key], child.name, 'state.json'));
      if (key === 'archive') for (const nested of children(join(paths[key], child.name), io).filter((x) => x.isDirectory())) files.push(join(paths[key], child.name, nested.name, 'state.json'));
    }
    sources[key] = { found: directory(paths[key], io), count: 0 };
    for (const file of files.sort(compare)) {
      const readState = read(file, { cap: 64 * 1024 });
      const state = readState.truncated ? null : json(readState.lines.join('\n'));
      if (!state || typeof state !== 'object' || Array.isArray(state)) continue;
      sources[key].count++;
      if (!inWindow(state.createdAt || state.updatedAt, window)) continue;
      const id = state.sessionId || state.name || file;
      if (seen.has(id)) continue;
      seen.add(id); sessions.push({ state });
    }
  }
  const projectDirs = children(paths.projects, io).filter((x) => x.isDirectory()).map((x) => join(paths.projects, x.name));
  sources.projects = { found: directory(paths.projects, io), count: 0 };
  sources.transcripts = { found: false, count: 0 };
  sources.frictions = { claude: 0 };
  for (const session of sessions) {
    const { state } = session;
    const safeId = typeof state.sessionId === 'string' && /^[\w-]+$/.test(state.sessionId);
    const fallback = safeId ? projectDirs.map((dir) => join(dir, `${state.sessionId}.jsonl`)).find((file) => exists(file, io)) : null;
    const file = typeof state.linkScanPath === 'string' && exists(state.linkScanPath, io) ? state.linkScanPath : fallback;
    if (!file) continue;
    const data = read(file, { cap: positive(env.WE_CORONER_TRANSCRIPT_CAP, 8 * MiB) });
    session.transcript = { entries: rows(data.lines), truncated: data.truncated, bytesRead: data.bytesRead };
    // Card 130 S1: friction signals come from a bounded tail read through agent-health's reader (WE_CORONER_FRICTION_TAIL bytes).
    session.friction = claudeFriction(state, file, { maxBytes: positive(env.WE_CORONER_FRICTION_TAIL, 2 * MiB) });
    if (session.friction) sources.frictions.claude++;
    if (data.found) { sources.transcripts.found = true; sources.transcripts.count++; if (file === fallback) sources.projects.count++; }
  }
  // 68b: a size-rotated log keeps its older half in `<log>.1`, and collapsed repeats are replayed, so the counts
  // are the same as if the log had never been rotated or de-duplicated.
  const log = (key, file, { cap = positive(env.WE_CORONER_LOG_TAIL, 2 * MiB), maxLine, olderToo = true } = {}) => {
    const data = read(file, { cap, tailOnly: true, maxLine });
    const older = olderToo && data.bytesRead < cap ? read(`${file}.1`, { cap, tailOnly: true, maxLine }) : { lines: [], found: false };
    // One pass over the joined lines, so back-to-back markers interleave and the expansion budget is shared.
    const joined = expandRepeatedLines([...(older.found ? older.lines : []), ...data.lines].join('\n'));
    const all = joined === '' ? [] : joined.split('\n');
    sources[key] = { found: data.found || older.found, count: all.length };
    return all;
  };
  const verifyLines = log('verifyDaemon', paths.verify);
  const logNames = ['fix-dispatch-daemon.log', 'review-daemon.log'];
  const extra = children(paths.daemon, io).filter((x) => x.isFile?.() !== false && /^(?:pass-daemon\..+|parked-pr-conflict-watch-.+|lease-reaper)\.log$/.test(x.name)).map((x) => x.name);
  const warnings = [];
  const daemonLogs = Object.fromEntries(logNames.map((name) => {
    const daemon = name.replace(/\.log$/, ''), source = resolveDaemonLog(daemon, { env, home, io });
    const { file, via } = source, lines = log(name, file);
    let lastWriteAt = null;
    try { lastWriteAt = new Date(io.statSync(file).mtimeMs).toISOString(); } catch { /* Missing or unavailable timestamp. */ }
    Object.assign(sources[name], { path: file, via, lastWriteAt });
    warnings.push(...source.warnings);
    if (lastWriteAt && stamp(lastWriteAt) < stamp(window.since)) warnings.push({ kind: 'stale-source', daemon, file, lastWriteAt });
    if (via !== 'env' && !exists(file, io) && !exists(`${file}.1`, io)) warnings.push({ kind: 'no-live-source', daemon, file });
    return [daemon, lines];
  }));
  for (const name of extra) daemonLogs[name.replace(/\.log$/, '')] = log(name, join(paths.daemon, name));
  if (warnings.length) sources.warnings = warnings.sort((a, b) => compare(a.kind, b.kind) || compare(a.daemon, b.daemon) || compare(a.file, b.file));
  const refusalLines = [...daemonLogs['fix-dispatch-daemon'], ...daemonLogs['review-daemon']];
  // Tick rows are ~300 KB of JSON each: read a larger tail with a larger line cap, keep only the compact fields.
  const buildAll = log('build-dispatch-daemon.log', join(paths.coord, 'build-dispatch-daemon.log'), { cap: positive(env.WE_CORONER_BUILD_TAIL, 48 * MiB), maxLine: 2 * MiB, olderToo: true });
  const buildTicks = parseBuildTicks(buildAll), buildLines = buildAll.filter((l) => l.indexOf('{"at"') < 0);
  // Card 130: Codex rollouts and agy logs (frictions) and the dispatch run records (real build outcomes).
  const codexFriction = env.WE_CORONER_NO_EXECUTORS ? { records: [], sources: { found: false, count: 0 } } : collectCodexFrictions(window, { env, home, io, maxBytes: positive(env.WE_CORONER_FRICTION_TAIL, 2 * MiB) });
  const agyFriction = env.WE_CORONER_NO_EXECUTORS ? { records: [], sources: { found: false, count: 0 } } : collectAgyFrictions(window, { env, home, io, maxBytes: positive(env.WE_CORONER_FRICTION_TAIL, 2 * MiB) });
  const dispatch = collectDispatchRuns(window, { coord: paths.coord, io });
  const frictionRuns = [...codexFriction.records, ...agyFriction.records];
  Object.assign(sources.frictions, { codex: codexFriction.sources, agy: agyFriction.sources, dispatchRuns: dispatch.sources });
  const ci = fetchCiRuns(window, gh);
  sources.scopingCutoff = env.WE_CORONER_SCOPING_CUTOFF || undefined;
  const opened = fetchOpenedPrs(window, gh);
  const fixPrs = [...sessions.map(({ state }) => /^(?:fix|ci-heal)-(\d+)/.exec(String(state.name ?? ''))?.[1]).filter(Boolean).map(Number), ...sessions.map((x) => x.friction?.pr), ...frictionRuns.map((x) => x.pr), ...dispatch.rows.map((x) => x.pr)].filter(Number.isInteger);
  const prFiles = {};
  const prKinds = fetchPrKinds([...opened.prs.map((p) => p.number), ...ci.runs.map((r) => r.pr), ...fixPrs], gh, { filesOut: prFiles });
  const backlogDir = env.WE_CORONER_BACKLOG || join(dirname(fileURLToPath(import.meta.url)), '../../backlog');
  const cardNames = children(backlogDir, io).map((x) => x.name);
  // Card 102: change-request rounds + per-PR attributes for the PRs opened in the window.
  let changeRequests = null;
  if (gh && !env.WE_CORONER_NO_ROUNDS) {
    const repoDir = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
    const git = (args) => { try { return execFileSync('git', ['-C', repoDir, ...args], { encoding: 'utf8', timeout: 10000, maxBuffer: MiB, stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return null; } };
    const cr = collectChangeRequests({ prs: opened.prs, prKinds, prFiles, ciRuns: ci.runs, gh, git, backlogDir, receiptsDir: env.WE_CORONER_RECEIPTS || join(paths.coord, 'build-pr-authorship'), repo: CONSTELLATION_REPOS.we.slug, io });
    changeRequests = { ...cr.report, reads: cr.notes };
    sources.changeRequests = { found: cr.notes.prs > 0, count: cr.notes.prs, compares: cr.notes.compares };
  }
  sources.openedPrs = { found: opened.found, count: opened.prs.length };
  sources.ci = { found: ci.found, count: ci.runs.length, ghCalls: ci.calls, truncated: ci.truncated };
  const ledger = (name) => { const data = read(join(paths.admission, `${name}.jsonl`)); const entries = rows(data.lines); sources[name] = { found: data.found, count: entries.length }; return entries; };
  const durations = ledger('durations'), reaped = ledger('reaped'), markers = [];
  sources.lanes = { found: directory(paths.lanes, io), count: 0 };
  for (const lane of children(paths.lanes, io).filter((x) => x.isDirectory() && x.name.startsWith('lane-'))) {
    for (const marker of ['.lane-verify', '.lane-verify.previous']) {
      const data = read(join(paths.lanes, lane.name, '.git', marker), { cap: 64 * 1024 });
      if (data.found) sources.lanes.count++;
      if (!data.truncated) markers.push(...parseMarkers(data.lines));
    }
  }
  const exec = env.WE_CORONER_NO_EXECUTORS ? null : collectExecutorLogs(window, { env, home, io });
  if (exec) Object.assign(sources, { codexSessions: exec.sources.codex, agySessions: exec.sources.agy, codexPilot: exec.sources.pilot });
  const falseFindings = gh && !env.WE_CORONER_NO_FALSE_FINDINGS ? collectFalseFindings(window, { gh, shadowRows: readShadowRows({ path: resolveShadowAgreementPath(env), read: io.readFileSync.bind(io) }) }) : null;
  return { window, falseFindings, changeRequests, executorRuns: exec?.runs ?? null, frictionRuns, dispatchRuns: dispatch.rows, sessions, durations, reaped, markers, verifyLines, refusalLines, ciRuns: ci.runs, prsOpened: opened.prs, prKinds, cardNames, buildTicks, buildLines, daemonLogs, sources };
}

/** Flatten the same metrics into a compact two-column human table. */
export function formatHuman(metrics) {
  const lines = ['METRIC  VALUE'];
  const walk = (value, path) => {
    if (value && typeof value === 'object' && !Array.isArray(value)) for (const [key, child] of Object.entries(value)) walk(child, path ? `${path}.${key}` : key);
    else lines.push(`${path}  ${typeof value === 'object' ? JSON.stringify(value) : value}`);
  };
  walk(metrics, '');
  return lines.join('\n');
}

// Supervision reads only the handoff record; it never advances the session sweep cursor.
const etFormat = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
const etParts = (ms) => Object.fromEntries(etFormat.formatToParts(new Date(ms)).filter(p => p.type !== 'literal').map(p => [p.type, Number(p.value)]));
function etInstant(year, month, day, hour = 0, minute = 0) {
  const wall = Date.UTC(year, month - 1, day, hour, minute);
  const d = new Date(wall);
  if (d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day || hour > 23 || minute > 59) return null;
  // Discover both offsets around transitions. Match the wall time back exactly: gaps
  // have no candidate, and folds take the earlier of the two candidates.
  const candidates = [];
  for (const delta of [-36, -12, 12, 36]) {
    const sample = wall + delta * 3600000, p = etParts(sample);
    const offset = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - sample;
    const candidate = wall - offset, c = etParts(candidate);
    if (c.year === year && c.month === month && c.day === day && c.hour === hour && c.minute === minute) candidates.push(candidate);
  }
  return candidates.length ? Math.min(...candidates) : null;
}
export function parseWorkersLine(line, { until }) {
  const match = /^(\d{2})-(\d{2}) (\d{2}):(\d{2}) ET /.exec(line);
  if (!match) return null;
  const [, month, day, hour, minute] = match.map(Number);
  let year = etParts(stamp(until)).year, at = etInstant(year, month, day, hour, minute);
  if (at !== null && at > stamp(until) + 86400000) at = etInstant(--year, month, day, hour, minute);
  if (at === null) return null;
  const text = line.slice(match[0].length), observations = [];
  for (const m of text.matchAll(/#(\d+) MERGED/g)) observations.push({ kind: 'merge', pr: Number(m[1]) });
  if (/\bqueued\b/i.test(text)) for (const m of text.matchAll(/\b([A-Z][A-Z0-9._-]{2,79}) rank \d+/g)) observations.push({ kind: 'queued', step: m[1] });
  for (const m of text.matchAll(/\b([A-Z][A-Z0-9._-]{2,79})(?: rank \d+)?(?: queued)? \([^)]*\b(?:needs prep|prep owed)\b/gi)) {
    if (/^[A-Z][A-Z0-9._-]{2,79}$/.test(m[1])) observations.push({ kind: 'prep-owed', step: m[1] });
  }
  const owed = /Prep (?:backfill )?owed: (.*)/i.exec(text);
  if (owed) for (const item of owed[1].split(',')) {
    const step = /^[A-Z][A-Z0-9._-]{2,79}/.exec(item.trim().replace(/\.$/, ''))?.[0];
    if (step) observations.push({ kind: 'prep-owed', step });
  }
  if (/prep author [0-9a-f]{8}\b|deep prep for/i.test(text)) {
    const tokens = [...text.matchAll(/(?<![A-Za-z0-9._-])[A-Z][A-Z0-9._-]{2,79}(?![A-Za-z0-9_-]|\.[A-Za-z0-9])/g)].map(m => m[0].replace(/\.$/, ''));
    observations.push({ kind: 'prep-start', tokens });
  }
  const dispatch = /^([A-Z0-9][A-Za-z0-9._-]{0,79}) \(([a-z0-9._-]+)\) dispatched by approve-dispatch pid (\d+)\b/.exec(text);
  if (dispatch) observations.push({ kind: 'dispatch', step: dispatch[1], slug: dispatch[2], pid: Number(dispatch[3]) });
  const lifecycle = /^(?:\d{2}:\d{2} ET )?(START|END|RESUME) (?:codex-handoff-build pid (\d+)|([0-9a-f]{8})) ([A-Z0-9][A-Za-z0-9._-]{0,79})(?=\s|$)(.*)/.exec(text);
  if (lifecycle) observations.push({ kind: lifecycle[1].toLowerCase(), ...(lifecycle[2] ? { pid: Number(lifecycle[2]) } : { agent: lifecycle[3] }), step: lifecycle[4], ...(lifecycle[1] === 'END' ? { failed: /STOPPED|FAIL/.test(lifecycle[5]) } : {}) });
  if (/\bROUND\b/.test(text)) observations.push({ kind: 'round', cap: text.match(/\bN=(\d+)/)?.[1] === undefined ? null : Number(text.match(/\bN=(\d+)/)[1]), live: text.match(/live builds? (\d+)/)?.[1] === undefined ? null : Number(text.match(/live builds? (\d+)/)[1]) });
  return { at: new Date(at).toISOString(), observations };
}
export function collectSupervisionInputs(window, { env = process.env, home = homedir(), io = fs } = {}) {
  const handoff = env.WE_CORONER_HANDOFF || join(home, 'workspace/.operations/handoff'), sources = {}, workers = [], events = [];
  const lookbackStart = stamp(window.since) - 7 * 86400000;
  for (const [key, name, cap, file] of [['workers', 'workers.txt', env.WE_CORONER_WORKERS_TAIL, 0], ['buildEvents', 'build-events.jsonl', env.WE_CORONER_BUILD_EVENTS_TAIL, 1]]) {
    const data = readBounded(join(handoff, 'state', name), { io, cap: positive(cap, 8 * MiB), tailOnly: true });
    const source = sources[key] = { found: data.found, lines: data.lines.length, truncated: data.truncated, oldestAt: null, ...(file === 0 ? { unparsed: 0, driftSuspect: 0 } : { skipped: 0 }) };
    data.lines.forEach((line, index) => {
      let record;
      if (file === 0) {
        record = parseWorkersLine(line, { until: window.until });
        if (!record) { source.unparsed++; return; }
        if (/dispatched by approve-dispatch| START | END | RESUME /.test(line) && !record.observations.some(o => ['dispatch', 'start', 'end', 'resume'].includes(o.kind))) source.driftSuspect++;
      } else {
        const row = json(line);
        if (!row || Array.isArray(row) || typeof row !== 'object' || typeof row.step !== 'string' || typeof row.slug !== 'string' || !row.slug.trim() || !Number.isFinite(stamp(row.ts))) { source.skipped++; return; }
        record = { at: new Date(row.ts).toISOString(), observations: [{ kind: 'build', step: row.step, slug: row.slug, exit: row.exit, verdict: row.verdict }] };
      }
      if (source.oldestAt === null || stamp(record.at) < stamp(source.oldestAt)) source.oldestAt = record.at;
      (file === 0 ? workers : events).push({ ...record, file, index });
    });
    source.coverage = !data.truncated || (source.oldestAt !== null && stamp(source.oldestAt) <= lookbackStart) ? 'full' : 'partial';
  }
  return { workers, events, sources, handoff };
}
export function supervisionMetrics({ workers = [], events = [], window }) {
  const start = stamp(window.since), end = stamp(window.until), lookback = start - 7 * 86400000;
  const observations = [...workers, ...events].flatMap(r => (r.observations ?? []).map((o, order) => ({ ...o, at: r.at, file: r.file, index: r.index, order })))
    .filter(o => stamp(o.at) >= lookback && stamp(o.at) < end)
    .sort((a, b) => stamp(a.at) - stamp(b.at) || a.file - b.file || a.index - b.index || a.order - b.order);
  const prep = new Map(), owner = new Map(), prepClosed = [], ownerClosed = [], pids = new Map(), attempts = new Map(), queued = new Map(), built = new Set(), merges = new Set(), dispatched = new Set(), recorded = new Set(), byExit = new Map(), steps = new Set();
  let ok = 0, parked = 0, failed = 0, dispatches = 0, unparsed = 0, zeroCap = 0;
  const samples = [], latestDispatch = new Map(), agentAttempts = new Map(), claimedDispatches = new Set();
  const close = (open, closed, o) => {
    const previous = open.get(o.step);
    if (!previous) return;
    if (stamp(o.at) >= start) closed.push({ step: o.step, owedAt: previous.at, startAt: o.at, minutes: minutes(stamp(o.at) - stamp(previous.at)) });
    open.delete(o.step);
  };
  for (const o of observations) {
    const inside = stamp(o.at) >= start;
    if (o.kind === 'prep-owed' && !prep.has(o.step)) prep.set(o.step, o);
    if (o.kind === 'prep-start') for (const step of o.tokens) {
      const previous = prep.get(step);
      if (previous && (previous.file !== o.file || previous.index !== o.index)) close(prep, prepClosed, { ...o, step });
    }
    if (o.kind === 'dispatch') { pids.set(o.pid, o.slug); latestDispatch.set(o.step, `slug:${o.slug}`); }
    if (['dispatch', 'build', 'start', 'end', 'resume'].includes(o.kind)) {
      let key = ['dispatch', 'build'].includes(o.kind) ? `slug:${o.slug}` : pids.has(o.pid) ? `slug:${pids.get(o.pid)}` : `pid:${o.pid}`;
      if (o.agent) {
        const identity = `${o.step}:${o.agent}`;
        if (!agentAttempts.has(identity)) {
          const dispatch = latestDispatch.get(o.step);
          // A dispatch and its agent lifecycle are two views of one attempt.
          // Bind once, retain the identity across resumes, and never absorb a second agent.
          const correlated = dispatch && !claimedDispatches.has(dispatch);
          agentAttempts.set(identity, correlated ? dispatch : `agent:${o.agent}`);
          if (correlated) claimedDispatches.add(dispatch);
        }
        key = agentAttempts.get(identity);
      }
      if (inside) { const keys = attempts.get(o.step) ?? new Set(); keys.add(key); attempts.set(o.step, keys); }
      if (o.kind === 'build') recorded.add(key);
      if (o.kind === 'dispatch' && inside) { dispatches++; dispatched.add(key); }
      if (['dispatch', 'start', 'resume'].includes(o.kind) && owner.has(o.step) && stamp(o.at) > stamp(owner.get(o.step).at)) close(owner, ownerClosed, o);
      if (((o.kind === 'build' && o.exit !== 0 && o.verdict !== 'PARKED') || (o.kind === 'end' && o.failed)) && !owner.has(o.step)) owner.set(o.step, o);
    }
    if (!inside) continue;
    if (o.kind === 'build') {
      steps.add(o.step); add(byExit, String(o.exit));
      if (o.verdict === 'PARKED') parked++; else if (o.exit === 0) ok++; else failed++;
      if (o.exit === 0 && o.verdict !== 'PARKED' && queued.has(o.step) && stamp(o.at) >= stamp(queued.get(o.step))) built.add(o.step);
    }
    if (o.kind === 'queued' && !queued.has(o.step)) queued.set(o.step, o.at);
    if (o.kind === 'merge') merges.add(o.pr);
    if (o.kind === 'round') {
      if (o.cap === 0) zeroCap++;
      if (o.cap == null || o.live == null) unparsed++;
      else if (o.cap > 0) samples.push({ live: o.live, pct: o.live / o.cap * 100 });
    }
  }
  const waits = (open, closed) => {
    const durations = closed.map(o => o.minutes).sort((a, b) => a - b), n = durations.length;
    return { closed, open: [...open].map(([step, o]) => ({ step, owedAt: o.at, ageMinutes: minutes(end - stamp(o.at)) })).sort((a, b) => stamp(a.owedAt) - stamp(b.owedAt) || compare(a.step, b.step)), medianMinutes: n ? round((durations[Math.floor((n - 1) / 2)] + durations[Math.floor(n / 2)]) / 2) : null, maxMinutes: n ? durations[n - 1] : null };
  };
  const reworked = [...attempts.values()].filter(keys => keys.size >= 2).length;
  return {
    builds: { total: ok + parked + failed, ok, parked, failed, byExit: ordered(byExit), steps: steps.size, dispatches, unrecorded: [...dispatched].filter(key => !recorded.has(key)).length },
    prepWaits: waits(prep, prepClosed), ownerWaits: waits(owner, ownerClosed),
    rework: { steps: attempts.size, reworked, pct: attempts.size ? round(reworked / attempts.size * 100) : null },
    capacity: { samples: samples.length, meanLivePct: samples.length ? round(sum(samples.map(s => s.pct)) / samples.length) : null, peakLive: samples.length ? Math.max(...samples.map(s => s.live)) : null, unparsed, zeroCap },
    merges: { prs: [...merges].sort((a, b) => a - b), count: merges.size },
    plan: { queued: [...queued.keys()].sort(), built: built.size, pct: queued.size ? round(built.size / queued.size * 100) : null },
    forecast: { status: 'no-source' },
  };
}
function supervisionDays(until) {
  const p = etParts(stamp(until) - 1), last = Date.UTC(p.year, p.month - 1, p.day);
  const midnight = ms => { const d = new Date(ms); return etInstant(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()); };
  return Array.from({ length: 7 }, (_, i) => {
    const day = last - (6 - i) * 86400000, next = midnight(day + 86400000), end = Math.min(next, stamp(until));
    // utc-day-slice-ok: day is UTC-anchored arithmetic for an ET calendar date; midnight() converts its bounds to ET instants.
    return { day: new Date(day).toISOString().slice(0, 10), since: new Date(midnight(day)).toISOString(), until: new Date(end).toISOString(), partial: end < next };
  });
}
function formatSupervision({ mode, window, supervision: m, days, sources }) {
  const et = value => `${etFormat.format(new Date(value))} ET`;
  const lines = [mode === 'weekly' ? `# Coroner weekly ${days[0].day} to ${days[6].day}` : `# Coroner supervision ${et(window.since)} to ${et(window.until)}`];
  for (const [name, source] of Object.entries(sources)) if (source.coverage === 'partial') lines.push(`WARNING: ${name} coverage is partial; increase its tail cap or inspect the source for the full lookback.`);
  const section = (name, text) => lines.push('', `## ${name}`, '', text);
  const detail = value => JSON.stringify(value);
  const waitText = waits => [...waits.open.map(o => `- Open ${o.step}: owed ${o.owedAt}, age ${o.ageMinutes} min`), ...waits.closed.map(o => `- Closed ${o.step}: ${o.owedAt} to ${o.startAt}, ${o.minutes} min`), `Median: ${waits.medianMinutes ?? 'n/a'} min; max: ${waits.maxMinutes ?? 'n/a'} min`].join('\n');
  section('Builds', `Recorded outcomes: ${m.builds.ok}/${m.builds.total} ok; parked ${m.builds.parked}; failed ${m.builds.failed}.\n${detail(m.builds)}`);
  section('Prep waits', waitText(m.prepWaits)); section('Owner waits', waitText(m.ownerWaits));
  section('Rework', detail(m.rework)); section('Capacity', detail(m.capacity)); section('Merges', detail(m.merges));
  section('Plan vs actual', detail(m.plan)); section('Forecast vs actual', 'no-source');
  if (days.length) {
    lines.push('', '| Day | Merges | Builds ok/total | Capacity % | Prep median | Owner median | Rework % | Plan % |', '| --- | --- | --- | --- | --- | --- | --- | --- |');
    for (const d of days) lines.push(`| ${d.day}${d.partial ? ' (partial)' : ''} | ${d.merges.count} | ${d.builds.ok}/${d.builds.total} | ${d.capacity.meanLivePct ?? 'n/a'} | ${d.prepWaits.medianMinutes ?? 'n/a'} | ${d.ownerWaits.medianMinutes ?? 'n/a'} | ${d.rework.pct ?? 'n/a'} | ${d.plan.pct ?? 'n/a'} |`);
  }
  section('Sources', Object.entries(sources).map(([name, source]) => `- ${name}: ${detail(source)}`).join('\n'));
  return lines.join('\n') + '\n';
}
function runSupervision(values, { env, home, now, io }) {
  if ((values.supervision && values.weekly) || (values.weekly && values.since !== undefined) || values.since === 'last') throw new Error('usage: choose --supervision [--since=ISO] or --weekly without --since');
  const until = values.until || now;
  if (typeof until !== 'string' || !/^\d{4}-\d{2}-\d{2}T/.test(until) || !Number.isFinite(stamp(until))) throw new Error('pass valid ISO --since and --until with since <= until');
  const mode = values.weekly ? 'weekly' : 'supervision', bounds = values.weekly ? supervisionDays(until) : [];
  const since = values.since ?? (values.weekly ? bounds[0].since : new Date(stamp(until) - 86400000).toISOString());
  if (!/^\d{4}-\d{2}-\d{2}T/.test(since) || !Number.isFinite(stamp(since)) || stamp(since) > stamp(until)) throw new Error('pass valid ISO --since and --until with since <= until');
  const window = { since: new Date(since).toISOString(), until: new Date(until).toISOString() };
  const input = collectSupervisionInputs(window, { env, home, io });
  const metrics = { mode, window, supervision: supervisionMetrics({ ...input, window }), days: bounds.map(day => ({ ...day, ...supervisionMetrics({ ...input, window: day }) })), sources: input.sources };
  const markdown = formatSupervision(metrics);
  if (!values['no-save']) {
    const out = values.out || join(input.handoff, 'state', values.weekly ? 'coroner-weekly-latest.md' : 'coroner-extract-latest.md');
    io.mkdirSync(dirname(out), { recursive: true });
    const tmp = `${out}.${randomUUID()}.tmp`;
    try { io.writeFileSync(tmp, markdown, { flag: 'wx' }); io.renameSync(tmp, out); }
    finally { try { io.unlinkSync(tmp); } catch { /* Already renamed or not created. */ } }
  }
  return { metrics, output: values.json ? JSON.stringify(metrics) : markdown };
}

export function runCoroner(argv, { env = process.env, home = homedir(), now = new Date().toISOString(), io = fs, gh = null } = {}) {
  const { values } = parseArgs({ args: argv, options: { supervision: { type: 'boolean' }, weekly: { type: 'boolean' }, out: { type: 'string' }, since: { type: 'string' }, until: { type: 'string' }, json: { type: 'boolean' }, state: { type: 'string' }, 'no-save': { type: 'boolean' } } });
  if (values.supervision || values.weekly) return runSupervision(values, { env, home, now, io });
  if (values.out !== undefined) throw new Error('usage: --out requires --supervision or --weekly');
  const statePath = values.state || env.WE_CORONER_STATE || join(home, 'workspace/.operations/state/coroner-last.json');
  let since = values.since;
  if (since === 'last') {
    since = json(readBounded(statePath, { cap: 64 * 1024, io }).lines.join('\n'))?.lastEnd;
    if (!since) throw new Error('no previous run; pass an ISO --since');
  }
  const until = values.until || now;
  const validISO = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value) && Number.isFinite(stamp(value));
  if (!validISO(since) || !validISO(until) || stamp(since) > stamp(until)) throw new Error('pass valid ISO --since and --until with since <= until');
  const window = { since: new Date(since).toISOString(), until: new Date(until).toISOString() };
  const metrics = extractMetrics(collectInputs(window, { env, home, io, gh }));
  const output = values.json ? JSON.stringify(metrics) : formatHuman(metrics);
  if (!values['no-save']) {
    io.mkdirSync(dirname(statePath), { recursive: true });
    const tmp = `${statePath}.${randomUUID()}.tmp`;
    try { io.writeFileSync(tmp, JSON.stringify({ lastEnd: window.until }) + '\n', { flag: 'wx' }); io.renameSync(tmp, statePath); }
    finally { try { io.unlinkSync(tmp); } catch { /* Already renamed. */ } }
  }
  return { metrics, output };
}
const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  // A consumer such as head may close the pipe after its requested prefix.
  process.stdout.on('error', (error) => { if (error.code !== 'EPIPE') { process.stderr.write(`${error.message}\n`); process.exitCode = 1; } });
  try {
    const { output, metrics } = runCoroner(process.argv.slice(2), { gh: process.env.WE_CORONER_NO_CI ? null : makeGh() });
    process.stdout.write(output + '\n');
    for (const warning of metrics.sources.warnings ?? []) process.stderr.write(`coroner: ${warning.kind} ${warning.daemon} ${warning.file}${warning.lastWriteAt ? ` last write ${warning.lastWriteAt}` : ''}\n`);
  }
  catch (error) { process.stderr.write(`${error.message}\n`); process.exitCode = 1; }
}
