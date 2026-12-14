/**
 * Spec: "Stranded accepted label swap: fresh round".
 *
 * Rule:
 * - **Recovery.** A `review-pr` run that the gate reads as accepted (the gate's exported `verdictOf === 'accept'`) and that is stranded is recovered only by the existing head-locked `update-branch` operation, on that exact head in lower case. At most 3 are recovered per invocation, after at most 25 live reads.
 * - **Stranded.** The run has exactly one pending, non-idempotent `review.label-swap` to `accepted`, with `unknownAttempts ≥ 1`, bound to `run.input` repo/PR and `netBasis.rev`, whatever its recorded `error`. Every non-terminal peer on that `(repo, pr, head)` must also be a strand, quiet for `quietMs` after its latest attempt, resume or record write. Every discovered review record is parsed and validated; unreadable evidence holds apply.
 * - **Results.** They are classified by the operation's own `ok`, `refused`, `status` and `pr` fields:
 *   - `updated` with a new head and `already-up-to-date` (`ok: true`) are ok;
 *   - `head-moved` and `not-open` (`ok: false, refused: true`) continue;
 *   - every other result, unparsable output, exit/`ok` disagreement, timeout or signal stops with exit 1.
 * - **Writes.** The command makes no write of its own. Permitted writes are only:
 *   - the gh throttle's own coordination and telemetry files;
 *   - the operation's own PUT, daemon event and `update-branch` operation run record.
 *
 *   It never creates, edits or deletes a `review-pr` run record, label, comment, ledger row, verdict or red-team status.
 *
 * The gate rule it relies on already exists: an accepted run on a superseded head does not hold the live head (`drain-red-team-evidence.mjs:289-292`).
 */
import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { sharedRunsDir, runFileEntries, tryReadRun, isRunRecordTerminal } from './run-store.mjs';
import { resolveLoopTimeoutMs } from './review-job.mjs';
import { ABANDONED_REVIEW_AFTER_MS, verdictOf } from '../lib/drain-red-team-evidence.mjs';
import { readOnlyGhRequest } from './label-swap-reconcile.mjs';
import { execFileSyncThrottled } from '../lib/gh-throttle.mjs';

export { verdictOf };
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SHA = /^[0-9a-fA-F]{40}(?![\s\S])/;
const REPO = /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\/[A-Za-z0-9_.-]+(?![\s\S])/;
const MAX_RECORD_BYTES = 8 * 1024 * 1024;
const MAX_OUTPUT_BYTES = 1024 * 1024;
const WINDOW_MS = 14 * 24 * 60 * 60 * 1000;
const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const summaryText = error => error == null ? '' : String(error.message ?? error).slice(0, 200);

/** Pure: group eligible strands, then hold for every other non-terminal same-head peer. */
export function findStrandedSwaps(runs, { now, quietMs, writeTimes = new Map() } = {}) {
  if (!Array.isArray(runs) || !Number.isFinite(now) || !Number.isFinite(quietMs) || quietMs < 0) return [];
  const groups = new Map(), strands = new Set();
  for (const run of runs) {
    if (!run || run.op !== 'review-pr' || run.resumeOf != null || run.settled != null
      || verdictOf(run) !== 'accept' || run.pending?.kind !== 'effect' || run.pending.step !== 'record'
      || typeof run.id !== 'string' || !run.id || /[\x00-\x1f\x7f]/u.test(run.id) || !Array.isArray(run.effects)) continue;
    const entries = run.effects.filter(e => e?.type === 'review.label-swap' && e.status === 'pending');
    if (entries.length !== 1) continue;
    const entry = entries[0], p = entry.payload;
    if (entry.idempotent === true || !Number.isSafeInteger(entry.unknownAttempts) || entry.unknownAttempts < 1
      || p?.to !== 'accepted' || !Number.isSafeInteger(p.pr) || p.pr < 1
      || typeof p.repo !== 'string' || !REPO.test(p.repo) || ['.', '..'].includes(p.repo.split('/')[1])
      || p.repo !== run.input?.repo || p.pr !== run.input?.pr
      || typeof p.reviewedHead !== 'string' || !SHA.test(p.reviewedHead)
      || typeof run.findings?.read?.netBasis?.rev !== 'string'
      || p.reviewedHead.toLowerCase() !== run.findings.read.netBasis.rev.toLowerCase()
      || typeof entry.key !== 'string' || !entry.key || /[\x00-\x1f\x7f]/u.test(entry.key)
      || typeof entry.lastAttemptAt !== 'string') continue;
    const at = Date.parse(entry.lastAttemptAt);
    const resumedAt = Object.hasOwn(run, 'resumedAt')
      ? typeof run.resumedAt === 'string' ? Date.parse(run.resumedAt) : NaN : at;
    const writtenAt = writeTimes.has(run.id) ? writeTimes.get(run.id) : at;
    if (![at, resumedAt, writtenAt].every(Number.isFinite)) continue;
    const activityAt = Math.max(at, resumedAt, writtenAt);
    strands.add(run);
    const head = p.reviewedHead.toLowerCase();
    const candidate = { runId: run.id, repo: p.repo, pr: p.pr, head, entryKey: entry.key,
      lastAttemptAt: entry.lastAttemptAt, errorSummary: summaryText(entry.error) };
    const key = JSON.stringify([p.repo, p.pr, head]), group = groups.get(key);
    if (!group) groups.set(key, { representative: candidate, latest: at, activityAt, lastAttemptAt: entry.lastAttemptAt });
    else {
      if (compare(run.id, group.representative.runId) < 0) group.representative = candidate;
      if (at > group.latest) { group.latest = at; group.lastAttemptAt = entry.lastAttemptAt; }
      group.activityAt = Math.max(group.activityAt, activityAt);
    }
  }
  for (const run of runs) {
    if (run?.op !== 'review-pr' || strands.has(run) || isRunRecordTerminal(run)) continue;
    const head = run.findings?.read?.netBasis?.rev;
    if (typeof head !== 'string') continue;
    const group = groups.get(JSON.stringify([run.input?.repo, run.input?.pr, head.toLowerCase()]));
    if (group) group.blocked = true;
  }
  return [...groups.values()].filter(group => !group.blocked && now - group.activityAt >= quietMs)
    .map(group => ({ ...group.representative, lastAttemptAt: group.lastAttemptAt }))
    .sort((a, b) => compare(a.runId, b.runId));
}

/** Bounded per-record discovery. Any unreadable evidence holds apply for this invocation. */
export function readStrandedCandidates({ runsDir, now, quietMs }) {
  const runs = [], unreadable = [], writeTimes = new Map();
  let files;
  try {
    if (!lstatSync(runsDir).isDirectory()) throw Error('runs path is not a directory');
    files = runFileEntries(runsDir, { includeInvalid: true, reportInvalid: () => {} }).sort();
  } catch (error) {
    return { candidates: [], unreadable: [{ file: runsDir, reason: `discovery-incomplete: ${summaryText(error)}; inspect the runs directory before retrying` }] };
  }
  for (const file of files) {
    if (!file.startsWith('review-pr-')) continue;
    try {
      const path = join(runsDir, file), stat = lstatSync(path);
      if (!stat.isFile() || stat.size > MAX_RECORD_BYTES) throw Error('record exceeds 8 MB or is not a regular file; inspect the record before retrying');
      const text = readFileSync(path, 'utf8');
      if (Buffer.byteLength(text) > MAX_RECORD_BYTES) throw Error('record grew beyond 8 MB; inspect the record before retrying');
      const run = tryReadRun(file.slice(0, -5), runsDir);
      if (!run || run.id !== file.slice(0, -5)) throw Error('record missing or filename disagrees; inspect the record before retrying');
      if (!Number.isFinite(stat.mtimeMs)) throw Error('record write time unreadable; inspect the record before retrying');
      writeTimes.set(run.id, stat.mtimeMs);
      runs.push(run);
    } catch (error) { unreadable.push({ file, reason: `unreadable: ${summaryText(error)}; inspect the record before retrying` }); }
  }
  return { candidates: findStrandedSwaps(runs, { now, quietMs, writeTimes }), unreadable };
}

/** The live read only skips; update-branch's expected_head_sha remains the write authority. */
export function readLivePr(candidate, { env, gh = execFileSyncThrottled }) {
  try {
    const request = readOnlyGhRequest(['api', `repos/${candidate.repo}/pulls/${candidate.pr}`]);
    const text = gh('gh', request.args, { env, encoding: 'utf8', timeout: 60_000, maxBuffer: MAX_OUTPUT_BYTES });
    const pr = JSON.parse(text);
    if (!['open', 'closed'].includes(pr?.state) || typeof pr?.head?.sha !== 'string' || !SHA.test(pr.head.sha))
      throw Error('PR state/head malformed');
    if (pr.state !== 'open') return { live: false, reason: 'not-open' };
    if (pr.head.sha.toLowerCase() !== candidate.head) return { live: false, reason: 'head-moved' };
    return { live: true };
  } catch (error) { return { live: 'unknown', reason: `live-read-failed: ${summaryText(error)}; inspect PR state before retrying` }; }
}

function updateCommand(candidate, root) {
  return [process.execPath, join(root, 'scripts/operations/run.mjs'), 'update-branch', `--pr=${candidate.pr}`,
    `--repo=${candidate.repo}`, `--expected-head=${candidate.head}`,
    `--reason=stranded label swap ${candidate.runId} ${candidate.entryKey}: fresh round`];
}

/** Parse both normal stdout and numeric-exit throws using the operation's actual schema. */
export function spawnUpdateBranch(candidate, { root = ROOT, run = execFileSync } = {}) {
  const [file, ...argv] = updateCommand(candidate, root);
  let stdout, code = 0;
  try { stdout = run(file, argv, { encoding: 'utf8', timeout: 120_000, maxBuffer: MAX_OUTPUT_BYTES }); }
  catch (error) {
    if (!Number.isInteger(error.status) || error.status < 0 || error.signal || error.code === 'ETIMEDOUT')
      return { action: 'stop', moved: false, result: null, reason: `operation-process-failed: ${summaryText(error)}; inspect PR and operation run before retrying` };
    stdout = error.stdout; code = error.status;
  }
  let result;
  try {
    if (!(typeof stdout === 'string' || Buffer.isBuffer(stdout)) || Buffer.byteLength(stdout) > MAX_OUTPUT_BYTES) throw Error('missing or oversized stdout');
    result = JSON.parse(String(stdout).trim().split(/\r?\n/u).at(-1));
    if (!result || typeof result !== 'object' || Array.isArray(result) || typeof result.ok !== 'boolean'
      || typeof result.status !== 'string' || result.pr !== candidate.pr || (code === 0) !== result.ok) throw Error('result schema, PR or exit/ok disagreement');
  } catch (error) {
    return { action: 'stop', moved: false, result: null, reason: `operation-result-invalid: ${summaryText(error)}; inspect PR and operation run before retrying` };
  }
  if (result.ok === true && result.refused !== true) {
    if (result.status === 'updated' && typeof result.afterHead === 'string' && SHA.test(result.afterHead)
      && result.afterHead.toLowerCase() !== candidate.head) return { action: 'ok', result, moved: true };
    if (result.status === 'already-up-to-date') return { action: 'ok', result, moved: false };
  }
  if (result.ok === false && result.refused === true && ['head-moved', 'not-open'].includes(result.status))
    return { action: 'refused', result, moved: false, reason: result.status };
  return { action: 'stop', result, moved: false, reason: `operation-stopped: ${result.status}; inspect PR and operation run before retrying` };
}

function parseArgs(argv) {
  const options = {}, seen = new Set();
  for (const arg of argv) {
    const key = arg.split('=')[0];
    if (seen.has(key)) throw Error(`repeated flag ${key}`);
    seen.add(key);
    if (arg === '--apply') options.apply = true;
    else if (/^--pr=[1-9]\d*(?![\s\S])/u.test(arg) && Number.isSafeInteger(Number(arg.slice(5)))) options.pr = Number(arg.slice(5));
    else if (arg.startsWith('--runs-dir=') && arg.slice(11).trim() && !/[\x00-\x1f\x7f]/u.test(arg)) options.runsDir = resolve(arg.slice(11));
    else throw Error(`invalid flag ${arg}`);
  }
  return options;
}

/** Standalone command; all test effects are ports, never test/environment bypasses. */
export function runStrandedSwapCli(argv = [], { env = process.env, now = Date.now(), root = ROOT,
  gh = execFileSyncThrottled, run = execFileSync, write = line => process.stdout.write(line + '\n') } = {}) {
  const summary = { type: 'summary', candidates: 0, live: 0, notRead: 0, unreadable: 0, acted: 0, moved: 0, refused: 0 };
  const rows = [];
  let exitCode = 0, options;
  const finish = () => { for (const row of rows) write(JSON.stringify(row)); write(JSON.stringify(summary)); return { rows, summary, exitCode }; };
  try {
    options = parseArgs(argv);
    if (!Number.isFinite(now)) throw Error('invalid clock');
  } catch (error) { exitCode = 1; summary.reason = `input-refused: ${summaryText(error)}`; return finish(); }
  const quietMs = Math.max(ABANDONED_REVIEW_AFTER_MS, resolveLoopTimeoutMs(env) + 15 * 60_000);
  const discovery = readStrandedCandidates({ runsDir: options.runsDir ?? sharedRunsDir(env), now, quietMs });
  summary.unreadable = discovery.unreadable.length;
  if (summary.unreadable) {
    exitCode = 1; summary.reason = 'discovery-incomplete: inspect unreadable records before retrying';
    for (const record of discovery.unreadable) rows.push({ ...record, live: 'unreadable', action: 'hold', moved: false });
  }
  const selected = discovery.candidates.filter(c => options.pr != null ? c.pr === options.pr : now - Date.parse(c.lastAttemptAt) <= WINDOW_MS);
  summary.candidates = selected.length;
  const pairs = new Map();
  for (const candidate of selected) {
    const key = JSON.stringify([candidate.repo, candidate.pr]);
    const previous = pairs.get(key);
    if (!previous || Date.parse(previous.lastAttemptAt) < Date.parse(candidate.lastAttemptAt)) pairs.set(key, candidate);
  }
  const ordered = [...pairs.entries()].sort(([, a], [, b]) => Date.parse(b.lastAttemptAt) - Date.parse(a.lastAttemptAt)
    || compare(a.repo, b.repo) || a.pr - b.pr);
  const reads = new Map();
  for (const [index, [key, candidate]] of ordered.entries()) {
    const state = index >= 25 ? { live: 'not-read', reason: 'cap' } : summary.unreadable
      ? { live: 'not-read', reason: 'discovery-incomplete' } : readLivePr(candidate, { env, gh });
    reads.set(key, state);
    if (state.live === 'unknown') exitCode = 1;
  }
  for (const candidate of selected) {
    const state = reads.get(JSON.stringify([candidate.repo, candidate.pr]));
    const row = { ...candidate, ageMinutes: (now - Date.parse(candidate.lastAttemptAt)) / 60_000,
      ...state, action: 'skip', result: null, moved: false };
    if (row.live === 'not-read') summary.notRead++;
    if (row.live === true) {
      summary.live++;
      if (!options.apply) { row.action = 'dry-run'; row.command = updateCommand(candidate, root); }
    }
    rows.push(row);
  }
  if (options.apply && exitCode === 0) {
    for (const row of rows) {
      if (row.live !== true) continue;
      if (summary.acted >= 3) { row.reason = 'action-cap'; continue; }
      // The unchanged operation re-reads state/head at the write, with GitHub's atomic expected_head_sha guard.
      const result = spawnUpdateBranch(row, { root, run });
      summary.acted++; Object.assign(row, result);
      if (result.moved) summary.moved++;
      if (result.result?.refused === true) summary.refused++;
      if (result.action === 'stop') { exitCode = 1; summary.reason = result.reason; break; }
    }
  }
  if (options.apply && exitCode !== 0) {
    for (const row of rows) {
      if (row.live === true && row.action === 'skip') Object.assign(row, { action: 'hold',
        reason: summary.reason?.startsWith('operation-') ? 'operation-stopped' : 'live-read-failed' });
    }
  }
  if (exitCode !== 0 || summary.notRead || rows.some(row => row.reason === 'action-cap'))
    summary.followUp = 'Inspect held PRs and records; rerun with --pr=<n> after resolving the named reason.';
  return finish();
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  process.exitCode = runStrandedSwapCli(process.argv.slice(2)).exitCode;
