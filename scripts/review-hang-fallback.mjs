#!/usr/bin/env node
/**
 * Opt-in, advisory review wrapper. No verdict, caller adoption, clone, install or gate work here.
 * An agy review that is silent past idle, passes its deadline, is held, fails or answers empty
 * is stopped and rerun once on Codex, all inside one absolute budget. A stall is never a verdict,
 * a hang never exits 0, every run logs which seat ran and why, and cross-family is never claimed
 * without observed evidence.
 *
 * Contract: spawn gemini-direct-task --review --json --gate=none with a private log and per-attempt
 * timeout agyBudget+60000, in its own group. Poll log size each second; growth or stderr resets idle.
 * Total T defaults to 1500000 (360000..2147483647); idle defaults to 900000 (0 off, otherwise
 * 1000..2147483647). Flags override WE_REVIEW_HANG_TOTAL_MS / WE_REVIEW_HANG_IDLE_MS respectively.
 * A=start+T: stop agy at A-310000; stop Codex at A-5000. TERM the child's group, then after 5000ms
 * KILL the group, destroy stdio, remove listeners and unref the child even without close.
 * killConfirmed covers the direct child's group only: close and an absent group before grace
 * SIGKILL. Orphaned inner groups are the risk accepted by the pre-mortem; SIGKILL never confirms them.
 * Direct close never cancels grace while any group member remains.
 * Forward wrapper INT/TERM to retained live child groups; KILL remaining groups on wrapper exit.
 * Settle once and discard all output after stopping. Idle >= agyBudget arms no idle timer.
 * Codex runs once with --review --json --no-stream --timeout-ms=(A-now)-20000 only if >=240000.
 * End by A+1000, including kill grace. agy acceptance requires exit 0, a parseable successful report,
 * nonblank events.finalResponse, fallbackDecision=none, quotaState != exhausted, and no stall.
 * Rejection order: agy-idle, agy-wall, agy-hold (skip-*, exhausted, not-launched), agy-noreport,
 * agy-empty (exit 0 and blank response), agy-fail (all remaining cases).
 * Codex acceptance requires CLI exit 0, JSON exitCode=0, timedOut=false, nonblank lastMessage and
 * transcriptCheck verdict=clean with no error or skip. A warn verdict also rejects the answer;
 * otherwise fallback=failed|timeout|rejected|nobudget, publishing no answer.
 * Exit 0: valid agy; 3: valid Codex; 1: all other outcomes including usage errors before spawn.
 * Stdout: exactly one JSON {seat,why,fallback,answer,transcript,killConfirmed,stalled,lastOutputAt,switchLine,seatLine}.
 * Stderr: switch record before fallback spawn; final seat record last, timestamps America/New_York.
 * agy model is report.servedModel, otherwise observed init, otherwise unknown; Codex is @requested.
 * The log is never acceptance evidence: valid size growth only resets idle and labels the model.
 * Read errors, malformed init and shrinking/invalid sizes give no progress and model unknown.
 * Models use [A-Za-z0-9._/-].
 * Every seat/switch record says crossFamily=unproven. Requires --dir and --task-file; rejects
 * --repo-root and --gate. Additional bounds: 8MiB child JSON (overflow refuses that seat),
 * 8MiB log size and 64KiB init prefix (advisory failure: no progress, unknown model).
 * Each bound names the reason. If both seats fail, an operator must retry or review manually.
 */
import { spawn as spawnChild } from 'node:child_process';
import { accessSync, closeSync, constants, lstatSync, mkdtempSync, openSync, readSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { writeAllSync, writeLineSync } from './lib/write-all-sync.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MAX_OUTPUT = 8 * 1024 * 1024;
const INIT_BYTES = 64 * 1024;
const GRACE = 5000;
const nonblank = s => typeof s === 'string' && s.trim().length > 0;
const modelName = s => typeof s === 'string' ? s.replace(/[^A-Za-z0-9._/-]/g, '').slice(0, 200) || 'unknown' : 'unknown';
const oneLine = s => String(s).replace(/[\x00-\x1f\x7f-\x9f]/g, ' ').slice(0, 500);

export const HELP = `usage: node scripts/review-hang-fallback.mjs --dir=<checkout> --task-file=<file>
  [--model=<agy-model>] [--total-ms=<T>] [--idle-ms=<idle>]
--dir and --task-file are required. --repo-root, --gate and unknown/duplicate flags are refused.
--total-ms overrides WE_REVIEW_HANG_TOTAL_MS; default 1500000, integer 360000..2147483647.
--idle-ms overrides WE_REVIEW_HANG_IDLE_MS; default 900000; 0 off, otherwise 1000..2147483647.
Idle >= agy budget is off. Log growth (polled every 1s) or stderr resets idle.
Runs node gemini-direct-task --review --json --gate=none --dir --task-file --log=<private tmp>
[--model] --timeout-ms=<agyBudget+60000>, then at most once node codex-direct-task --review --json
--no-stream --dir --task-file --timeout-ms=<remaining-20000> (minimum 240000).
Absolute deadline A=start+T: TERM agy at A-310000, Codex at A-5000; KILL after 5000ms grace,
destroy stdio, remove listeners, unref the child and settle once even without close. Drop late output. End by A+1000.
killConfirmed covers the direct child's group only: close and absent group before grace SIGKILL.
Any grace SIGKILL gives false; orphaned inner groups are the risk accepted by the pre-mortem.
Close retains grace for surviving group members.
Wrapper SIGINT/SIGTERM forward to all child groups, cancel fallback, and retain the kill deadline.
Wrapper exit KILLs retained live groups. Close rechecks wall and idle deadlines without reading the log.
The log is never acceptance evidence. Read errors, malformed init or shrinking/invalid sizes give
no progress and model unknown; valid growth only resets idle and labels the model.
agy requires no stall, CLI exit 0, successful parsed report, nonblank events.finalResponse,
fallbackDecision=none and quotaState != exhausted. First rejection: agy-idle, agy-wall,
agy-hold (skip-*, exhausted quota, not-launched), agy-noreport, agy-empty, agy-fail.
Codex requires CLI exit 0, parsed exitCode=0, timedOut=false, nonblank lastMessage,
transcriptCheck present with verdict=clean and no error or skip. Warn also rejects the answer.
Missing, errored, skipped or warned transcript evidence gives fallback=rejected: no reviewer ran.
Failure publishes no text; fallback=failed|timeout|rejected|nobudget.
Exit 0=valid agy, 3=valid Codex, 1=all failures including usage. Advisory JSON only, no verdict:
{seat,why,fallback,answer,transcript,killConfirmed,stalled,lastOutputAt,switchLine,seatLine}.
Stderr switch record precedes Codex; transcript verdict precedes final seat record, which is last.
ET uses America/New_York offset. agy model comes from report.servedModel then observed init;
Codex model is @requested; models sanitized to [A-Za-z0-9._/-].
Every record: crossFamily=unproven. Child JSON capped at 8MiB; overflow refuses the seat.
Log size capped at 8MiB, init prefix at 64KiB; overflow is advisory: no progress, unknown model.
Bounds name the reason. If neither seat answers, retry or request human review.
Never background this wrapper. Bash-tool callers use --total-ms=570000. Never use pkill.
`;

export function parseOptions(argv, env, cwd) {
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const match = /^--(dir|task-file|model|total-ms|idle-ms)(?:=(.*))?$/.exec(argv[i]);
    if (!match || Object.hasOwn(flags, match[1])) throw Error('usage: unknown or duplicate flag');
    const value = match[2] ?? argv[++i];
    if (!nonblank(value) || value.startsWith('--')) throw Error(`usage: missing --${match[1]} value`);
    flags[match[1]] = value;
  }
  if (!flags.dir || !flags['task-file']) throw Error('usage: --dir and --task-file are required');
  const number = (raw, min, name, zero = false) => {
    if (!/^\d+$/.test(String(raw))) throw Error(`usage: invalid ${name}`);
    const n = Number(raw);
    if (!Number.isSafeInteger(n) || n > 2147483647 || (n < min && !(zero && n === 0))) throw Error(`usage: out-of-range ${name}`);
    return n;
  };
  return { dir: resolve(cwd, flags.dir), taskFile: resolve(cwd, flags['task-file']), model: flags.model,
    totalMs: number(flags['total-ms'] ?? env.WE_REVIEW_HANG_TOTAL_MS ?? 1500000, 360000, 'total-ms'),
    idleMs: number(flags['idle-ms'] ?? env.WE_REVIEW_HANG_IDLE_MS ?? 900000, 1000, 'idle-ms', true),
    sources: { total: flags['total-ms'] !== undefined ? 'flag' : env.WE_REVIEW_HANG_TOTAL_MS !== undefined ? 'env' : 'standard',
      idle: flags['idle-ms'] !== undefined ? 'flag' : env.WE_REVIEW_HANG_IDLE_MS !== undefined ? 'env' : 'standard' } };
}

export function formatET(ms) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit',
    day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23', timeZoneName: 'longOffset' }).formatToParts(ms);
  const get = key => parts.find(p => p.type === key).value;
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}:${get('second')}${get('timeZoneName').replace('GMT', '')}`;
}

function readInitModel(path) {
  const fd = openSync(path, 'r');
  try {
    const buffer = Buffer.alloc(INIT_BYTES + 1);
    const bytes = readSync(fd, buffer, 0, buffer.length, 0);
    for (const line of buffer.subarray(0, bytes).toString('utf8').split('\n').slice(0, -1)) {
      let event;
      try { event = JSON.parse(line); } catch { throw Error('malformed init log'); }
      if (event?.event === 'init' && nonblank(event.init?.model)) return event.init.model;
    }
    if (bytes > INIT_BYTES) throw Error('init-prefix-limit: inspect private log and retry or review manually');
    return null; // No observed model yet; never substitute the requested model.
  } finally { closeSync(fd); }
}

function processGroupExists(pid) {
  try { process.kill(-pid, 0); return true; }
  catch (e) { if (e.code === 'ESRCH') return false; throw e; }
}

/** Killable child boundary. Inject every OS/clock seam for unit fixtures. */
export function watchSeat({ argv, cwd, deadline, idleMs = 0, logFile }, {
  spawn = spawnChild, killGroup = (pid, signal) => process.kill(-pid, signal), node = process.execPath, env = process.env,
  groupExists = processGroupExists, abortSignal, onSettled = () => {},
  now = Date.now, setTimer = setTimeout, clearTimer = clearTimeout,
  fileSize = path => statSync(path).size, readModel = readInitModel, log = line => process.stderr.write(`${line}\n`),
} = {}) {
  return new Promise(resolveRun => {
    let child, settled = false, stopping = false, closed = false, graceKilled = false, stalled = null, error = null, stdout = '', outputBytes = 0;
    let groupAbsent = false;
    let lastOutputAt = now(), servedModel = null, previousSize = 0;
    const timers = new Map();
    const clear = name => { if (timers.has(name)) { clearTimer(timers.get(name)); timers.delete(name); } };
    const arm = (name, fn, ms) => { clear(name); timers.set(name, setTimer(() => { timers.delete(name); fn(); }, Math.max(0, ms))); };
    const finish = (code, killConfirmed) => {
      if (settled) return;
      settled = true;
      abortSignal?.removeEventListener('abort', onAbort);
      for (const name of [...timers.keys()]) clear(name);
      child?.removeListener('close', onClose);
      child?.removeListener('error', onError);
      child?.stdout?.removeListener('data', onStdout);
      child?.stderr?.removeListener('data', onStderr);
      for (const stream of [child?.stdout, child?.stderr, child?.stdin]) stream?.destroy();
      child?.unref?.();
      if (closed && !groupAbsent) groupGone();
      onSettled(child?.pid, closed && groupAbsent);
      resolveRun({ code, stdout: stopping ? '' : stdout, stalled, error, killConfirmed, lastOutputAt, servedModel });
    };
    const signal = sig => {
      try {
        if (!Number.isInteger(child?.pid) || child.pid <= 1 || killGroup(child.pid, sig) !== true) throw Error('signal not confirmed');
      } catch (e) { log(`review-child signal-failed signal=${sig} reason=${oneLine(e.message)} crossFamily=unproven`); }
    };
    const groupGone = () => {
      try {
        const exists = groupExists(child.pid);
        if (typeof exists !== 'boolean') throw Error('ambiguous group evidence');
        groupAbsent = !exists;
        return groupAbsent;
      } catch (e) {
        groupAbsent = false;
        error = `group-probe-failed: ${oneLine(e.message)}`;
        log(`review-child refused reason=${error} crossFamily=unproven`);
        return false;
      }
    };
    const stop = (stall, reason = null, sendTerm = true) => {
      if (settled || stopping) return;
      stopping = true; stalled = stall; error = reason; stdout = '';
      for (const name of [...timers.keys()]) clear(name);
      if (reason) log(`review-child refused reason=${oneLine(reason)} crossFamily=unproven`);
      // A failed spawn has no process group to signal and cannot produce a close confirmation.
      if (!Number.isInteger(child?.pid) || child.pid <= 1) { finish(null, false); return; }
      if (sendTerm) signal('SIGTERM');
      if (!settled) arm('grace', () => { graceKilled = true; signal('SIGKILL'); finish(null, false); }, GRACE);
    };
    // The run owner has already forwarded the original signal to every retained group.
    const onAbort = () => stop(null, `wrapper-signal: ${abortSignal.reason}`, false);
    const idleEnabled = idleMs > 0 && idleMs < deadline - lastOutputAt;
    const progress = () => {
      const at = now();
      if (at >= deadline) { stop('wall'); return; }
      if (idleEnabled && at - lastOutputAt >= idleMs) { stop('idle'); return; }
      lastOutputAt = at;
      if (idleEnabled) arm('idle', () => stop('idle'), Math.min(idleMs, deadline - at));
    };
    const sampleLog = (initial = false) => {
      if (settled || stopping) return;
      try {
        const size = fileSize(logFile);
        if (!Number.isSafeInteger(size) || size < 0 || size < previousSize) throw Error('invalid or shrinking log size');
        if (size > MAX_OUTPUT) throw Error('log-size-limit: inspect private log and retry or review manually');
        if (size > previousSize) {
          // Read before recording progress; malformed or unreadable init is advisory, never output.
          const observedModel = readModel(logFile);
          // The existing bytes at startup are output at the start, not a fresh event a second later.
          if (!initial) progress();
          previousSize = size;
          servedModel = observedModel;
        }
      } catch (e) {
        servedModel = null;
        log(`review-child log-advisory reason=${oneLine(e.message)} model=unknown progress=none crossFamily=unproven`);
      }
    };
    const poll = () => {
      sampleLog();
      if (!settled && !stopping) arm('poll', poll, 1000);
    };
    if (abortSignal?.aborted) { error = `wrapper-signal: ${abortSignal.reason}`; finish(null, false); return; }
    try { child = spawn(node, argv, { cwd, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] }); }
    catch (e) { error = `spawn-failed: ${oneLine(e.message)}`; log(`review-child refused reason=${error} crossFamily=unproven`); finish(null, false); return; }
    child.stdout.setEncoding?.('utf8');
    child.stdout.on('data', onStdout);
    child.stderr.on('data', onStderr);
    child.on('error', onError);
    child.on('close', onClose);
    function onStdout(chunk) {
      if (settled || stopping) return;
      outputBytes += Buffer.byteLength(chunk);
      if (outputBytes > MAX_OUTPUT) { stop(null, 'output-limit: retry or request human review of the full output'); return; }
      stdout += chunk.toString();
    }
    function onStderr(chunk) { if (!settled && !stopping && chunk.length) progress(); }
    function onError(e) { stop(null, `spawn-failed: ${e.message}`); }
    function onClose(code) {
      if (settled) return;
      closed = true;
      if (!stopping) {
        const closedAt = now();
        if (closedAt >= deadline) stop('wall');
        else if (idleEnabled && closedAt - lastOutputAt >= idleMs) stop('idle');
      }
      if (groupGone()) finish(code, !graceKilled);
      else if (!stopping) stop(null, error ?? 'group-still-alive: retry or request human review');
    }
    abortSignal?.addEventListener('abort', onAbort, { once: true });
    arm('wall', () => stop('wall'), deadline - now());
    if (idleEnabled) arm('idle', () => stop('idle'), idleMs);
    if (logFile) { sampleLog(true); if (!settled && !stopping) arm('poll', poll, 1000); }
  });
}

function parseReport(raw) {
  try {
    const report = JSON.parse(raw);
    if (!report || typeof report !== 'object' || Array.isArray(report)) return null;
    // JSON.parse accepts duplicate object keys. Refuse ambiguous evidence, including escaped duplicates.
    // Syntax has already been validated; strings are indivisible tokens, arrays have no property names.
    const scopes = [];
    for (const token of raw.matchAll(/"(?:\\.|[^"\\])*"|[{}\[\]:,]/g)) {
      const value = token[0];
      if (value === '{') scopes.push(new Set());
      else if (value === '[') scopes.push(null);
      else if (value === '}' || value === ']') scopes.pop();
      else if (value.startsWith('"') && /^\s*:/.test(raw.slice(token.index + value.length))) {
        const key = JSON.parse(value), scope = scopes.at(-1);
        if (scope.has(key)) return null;
        scope.add(key);
      }
    }
    return report;
  }
  catch { return null; }
}
function agyWhy(run, report) {
  if (run.stalled === 'idle') return 'agy-idle';
  if (run.stalled === 'wall') return 'agy-wall';
  if ((typeof report?.fallbackDecision === 'string' && report.fallbackDecision.startsWith('skip-'))
      || report?.quotaState === 'exhausted' || report?.modelEvidence === 'not-launched') return 'agy-hold';
  if (run.error) return 'agy-fail';
  if (!report) return 'agy-noreport';
  if (run.code === 0 && !nonblank(report.events?.finalResponse)) return 'agy-empty';
  if (run.code !== 0 || report.exitCode !== 0 || report.timedOut !== false || report.events?.terminal !== 'SUCCESS'
      || report.gate?.pass !== true || report.fallbackDecision !== 'none' || !nonblank(report.quotaState)
      || !Array.isArray(report.events?.toolErrors) || report.events.toolErrors.length) return 'agy-fail';
  return 'ok';
}
function codexFallback(run, report) {
  if (run.stalled || report?.timedOut === true) return 'timeout';
  if (run.error || run.code !== 0 || (report && typeof report.exitCode === 'number' && report.exitCode !== 0)) return 'failed';
  if (!report || report.exitCode !== 0 || report.timedOut !== false || !nonblank(report.lastMessage)) return 'rejected';
  if (transcriptVerdict(report) !== 'clean') return 'rejected';
  return 'ok';
}
function transcriptVerdict(report) {
  if (!report || !Object.hasOwn(report, 'transcriptCheck')) return 'missing';
  const check = report.transcriptCheck;
  if (!check || typeof check !== 'object' || Array.isArray(check)) return 'unknown';
  if (Object.hasOwn(check, 'error')) return 'error';
  if (Object.hasOwn(check, 'skipped') && check.skipped !== false) return 'skipped';
  return ['clean', 'warn', 'fail', 'skipped'].includes(check.verdict) ? check.verdict : 'unknown';
}
function emptyResult() {
  return { seat: 'none', why: 'agy-fail', fallback: 'failed', answer: null, killConfirmed: false,
    transcript: 'not-run', stalled: null, lastOutputAt: null, switchLine: null, seatLine: null };
}
function finalRecord(result, now) {
  return `review-seat ${formatET(now())} ran=${result.seat} why=${result.why} fallback=${result.fallback} killConfirmed=${result.killConfirmed} crossFamily=unproven`;
}

export async function runReview(options, io) {
  const { spawn = spawnChild, killGroup = (pid, signal) => process.kill(-pid, signal),
    groupExists = processGroupExists, processEvents = process,
    log = line => process.stderr.write(`${line}\n`) } = io;
  const groups = new Set(), controller = new AbortController();
  const liveGroup = pid => {
    try {
      const exists = groupExists(pid);
      if (typeof exists !== 'boolean') throw Error('ambiguous group evidence');
      if (!exists) groups.delete(pid);
      return exists;
    } catch (e) {
      log(`review-child refused reason=group-probe-failed: ${oneLine(e.message)} crossFamily=unproven`);
      return true; // Retain unknown groups for bounded teardown, never as acceptance evidence.
    }
  };
  const signalGroup = (pid, signal) => {
    try {
      if (killGroup(pid, signal) !== true) throw Error('signal not confirmed');
    } catch (e) { log(`review-child signal-failed signal=${signal} reason=${oneLine(e.message)} crossFamily=unproven`); }
  };
  const cleanup = () => {
    for (const pid of groups) {
      if (liveGroup(pid)) signalGroup(pid, 'SIGKILL');
    }
  };
  const interrupt = signal => {
    for (const pid of groups) if (liveGroup(pid)) signalGroup(pid, signal);
    controller.abort(signal);
  };
  const onInt = () => interrupt('SIGINT'), onTerm = () => interrupt('SIGTERM');
  processEvents.on('SIGINT', onInt); processEvents.on('SIGTERM', onTerm); processEvents.on('exit', cleanup);
  try {
    return await runSeats(options, { ...io, abortSignal: controller.signal,
      onSettled: (pid, closedAndAbsent) => { if (closedAndAbsent) groups.delete(pid); }, spawn: (...args) => {
      const child = spawn(...args);
      if (Number.isInteger(child.pid) && child.pid > 1) groups.add(child.pid);
      return child;
    } });
  } finally {
    cleanup();
    processEvents.removeListener('SIGINT', onInt); processEvents.removeListener('SIGTERM', onTerm); processEvents.removeListener('exit', cleanup);
  }
}

async function runSeats(options, io) {
  const { now = Date.now, repoRoot = ROOT, log = line => process.stderr.write(`${line}\n`), logFile } = io;
  const { dir, taskFile, totalMs, idleMs, model } = options;
  const start = now(), absolute = start + totalMs, agyBudget = totalMs - 310000;
  log(`review-budget totalMs=${totalMs} source=${options.sources.total} idleMs=${idleMs} source=${options.sources.idle} crossFamily=unproven`);
  const common = [`--dir=${dir}`, `--task-file=${taskFile}`];
  const agyRun = await watchSeat({ argv: [join(repoRoot, 'scripts/gemini-direct-task.mjs'), '--review', '--json', '--gate=none', ...common,
    `--log=${logFile}`, ...(model ? [`--model=${model}`] : []), `--timeout-ms=${agyBudget + 60000}`], cwd: dir,
  deadline: absolute - 310000, idleMs, logFile }, io);
  const report = parseReport(agyRun.stdout), why = agyWhy(agyRun, report);
  const result = { ...emptyResult(), why, killConfirmed: agyRun.killConfirmed, stalled: agyRun.stalled,
    lastOutputAt: new Date(agyRun.lastOutputAt).toISOString() };
  // The CLI's servedModel is itself derived from init; never use its requested `model` as evidence.
  const agyModel = modelName(report?.servedModel ?? agyRun.servedModel);
  let exitCode = 1;
  if (io.abortSignal.aborted) {
    result.why = 'agy-fail';
  } else if (why === 'ok') {
    result.seat = `agy/${agyModel}`; result.answer = report.events.finalResponse; result.fallback = 'none'; exitCode = 0;
  } else {
    const budget = () => Math.floor(absolute - now() - 20000);
    result.switchLine = `review-seat-switch ${formatET(now())} from=agy/${agyModel} why=${why} idle=${idleMs / 1000}s agyDeadline=${agyBudget / 1000}s codexBudget=${Math.max(0, budget()) / 1000}s crossFamily=unproven`;
    log(result.switchLine);
    const remaining = budget(); // Read live time after logging, immediately before the only fallback spawn.
    if (io.abortSignal.aborted) result.fallback = 'failed';
    else if (remaining < 240000) result.fallback = 'nobudget';
    else {
      const run = await watchSeat({ argv: [join(repoRoot, 'scripts/codex-direct-task.mjs'), '--review', '--json', '--no-stream', ...common,
        `--timeout-ms=${remaining}`], cwd: dir, deadline: absolute - 5000 }, io);
      const fallbackReport = parseReport(run.stdout);
      result.killConfirmed = result.killConfirmed && run.killConfirmed;
      result.fallback = codexFallback(run, fallbackReport);
      result.transcript = transcriptVerdict(fallbackReport);
      log(`review-transcript verdict=${result.transcript} fallback=${result.fallback} crossFamily=unproven`);
      if (result.fallback === 'ok') { result.seat = `codex/${modelName(fallbackReport.model)}@requested`; result.answer = fallbackReport.lastMessage; exitCode = 3; }
    }
  }
  result.seatLine = finalRecord(result, now); log(result.seatLine);
  return { exitCode, result };
}

/** CLI IO is injectable; all task/checkout work remains inside killable children. */
export async function main(argv = process.argv.slice(2), io = {}) {
  const { env = process.env, cwd = process.cwd(), tmpRoot = tmpdir(), now = Date.now,
    stdout = s => process.stdout.write(s), stderr = s => process.stderr.write(`${s}\n`) } = io;
  if (argv.length === 1 && argv[0] === '--help') { stdout(HELP); return 0; }
  let privateDir, outcome;
  const records = [];
  try {
    const options = parseOptions(argv, env, cwd);
    if (!lstatSync(options.dir).isDirectory() || !lstatSync(options.taskFile).isFile()) throw Error('input paths must be a directory and regular task file');
    accessSync(options.dir, constants.R_OK | constants.X_OK); accessSync(options.taskFile, constants.R_OK);
    privateDir = mkdtempSync(join(tmpRoot, 'review-hang-'));
    const logFile = join(privateDir, 'agy.jsonl'); writeFileSync(logFile, '', { mode: 0o600, flag: 'wx' });
    // Emit the final seat record only after cleanup, so it is always the last stderr record.
    outcome = await runReview(options, { ...io, env, now, logFile, log: line => {
      if (line.startsWith('review-seat ')) records.push(line); else stderr(line);
    } });
  } catch (e) {
    stderr(`review-refused reason=${oneLine(e.message)} fallback=manual-review crossFamily=unproven`);
    outcome = { exitCode: 1, result: emptyResult() };
  } finally {
    if (privateDir) {
      try { rmSync(privateDir, { recursive: true }); }
      catch (e) { stderr(`review-refused reason=cleanup-failed ${oneLine(e.message)} fallback=manual-review crossFamily=unproven`); outcome = { exitCode: 1, result: emptyResult() }; }
    }
  }
  outcome.result.seatLine = records.length && outcome.exitCode !== 1 ? records.at(-1) : finalRecord(outcome.result, now);
  stdout(`${JSON.stringify(outcome.result)}\n`);
  stderr(outcome.result.seatLine);
  return outcome.exitCode;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const code = await main(process.argv.slice(2), {
    stdout: text => writeAllSync(1, text), stderr: line => writeLineSync(2, line),
  });
  process.exit(code);
}
