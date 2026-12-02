/** Read-only evidence for UNKNOWN review label swaps. Evidence, not a settlement. */
import { lstatSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sharedRunsDir, runFileEntries, tryReadRun } from './run-store.mjs';
import { resolveLoopTimeoutMs } from './review-job.mjs';
import { ghRestGetJson } from '../lib/gh-rest-read.mjs';
import { execFileSyncThrottled } from '../lib/gh-throttle.mjs';
import { readCompletePrComments } from '../conveyor/pr-comments-complete.mjs';
import { isTrustedMarkerAuthor } from '../lib/marker-authorship.mjs';
import { parseReviewedShaMarker } from '../lib/review-escalation.mjs';
import { buildVerdictComment, neutralizeCommentMarkers, REVIEW_LABEL_TARGETS } from '../review-set-label.mjs';

const SKEW_MS = 5 * 60_000;
const MAX_RUN_FILES = 10_000;
const MAX_RECORD_BYTES = 8 * 1024 * 1024;
const SHA = /^[0-9a-f]{40}$/i;
const REPO = /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\/[A-Za-z0-9_.-]+$/;
const normalize = text => text.trim().replace(/\s+/gu, ' ');
const validDate = text => typeof text === 'string' && text.trim() !== '' && Number.isFinite(Date.parse(text));
const validPrNumber = n => Number.isSafeInteger(n) && n > 0 && n <= 9_999_999_999;
const firstLine = body => body.split(/\r?\n/u).find(line => line.trim() !== '') ?? '';
const evidenceNote = 'Evidence, not a settlement; no run record, label or comment was written.';
const fallback = 'Operator must inspect the run records and full thread before any settlement.';

function validEntry(entry) {
  const p = entry?.payload;
  return validDate(entry?.lastAttemptAt) && p && typeof p === 'object' && !Array.isArray(p)
    && typeof p.repo === 'string' && REPO.test(p.repo) && !['.', '..'].includes(p.repo.split('/')[1])
    && validPrNumber(p.pr) && REVIEW_LABEL_TARGETS.includes(p.to)
    && typeof p.reviewedHead === 'string' && SHA.test(p.reviewedHead)
    && typeof p.addLabel === 'string' && p.addLabel.trim().length > 0
    && Array.isArray(p.removeLabels) && p.removeLabels.every(label => typeof label === 'string' && label.trim().length > 0);
}

function validPr(pr) {
  return typeof pr?.head?.sha === 'string' && SHA.test(pr.head.sha) && Array.isArray(pr.labels)
    && pr.labels.every(label => typeof label?.name === 'string' && label.name.trim().length > 0);
}

function validComments(comments) {
  return Array.isArray(comments) && comments.every(c => validDate(c?.created_at)
    && typeof c?.user?.login === 'string' && c.user.login.trim() !== '' && typeof c.body === 'string');
}

const windowFor = (entry, timeoutMs) => [Date.parse(entry.lastAttemptAt) - SKEW_MS,
  Date.parse(entry.lastAttemptAt) + timeoutMs + SKEW_MS];

function candidateBase(run, entry, now, timeoutMs) {
  const ageMinutes = validDate(entry?.lastAttemptAt) && Number.isFinite(now)
    ? (now - Date.parse(entry.lastAttemptAt)) / 60_000 : null;
  return { type: 'candidate', runId: run?.id, entryKey: entry?.key,
    repo: entry?.payload?.repo ?? null, pr: entry?.payload?.pr ?? null,
    ageMinutes, maybeLive: ageMinutes !== null && ageMinutes < timeoutMs / 60_000 + 15 };
}

/** Pure: the shell supplies a clock value and complete comment evidence. No state is settled here. */
export function classifyUnknownLabelSwap({ run, entry, writeUp, pr, comments, otherAttempts = [],
  timeoutMs, now, overlapEvidenceUnreadable = false, readError = null } = {}) {
  const base = candidateBase(run, entry, now, timeoutMs);
  const unknown = (reason, extra = {}) => ({ ...base, outcome: 'unknown', reason, fallback, ...extra });
  if (!validEntry(entry) || !Number.isFinite(now) || !Number.isFinite(timeoutMs) || timeoutMs < 60_000) {
    return unknown('malformed-entry');
  }
  if (base.maybeLive) return unknown('maybe-live');
  if (overlapEvidenceUnreadable || !Array.isArray(otherAttempts)) return unknown('overlap-evidence-unreadable');
  const p = entry.payload;
  const [start, end] = windowFor(entry, timeoutMs);
  for (const other of otherAttempts) {
    if (other?.entry === entry) continue;
    const q = other?.entry?.payload ?? other?.run?.input;
    if (typeof q?.repo !== 'string' || !REPO.test(q.repo) || ['.', '..'].includes(q.repo.split('/')[1])
      || !validPrNumber(q?.pr)) return unknown('overlap-evidence-unreadable');
    if (q?.repo !== p.repo || q?.pr !== p.pr) continue;
    if (!other.entry?.payload || !validDate(other.entry.lastAttemptAt)) return unknown('overlap-evidence-unreadable');
    const [otherStart, otherEnd] = windowFor(other.entry, timeoutMs);
    if (otherStart <= end && start <= otherEnd) return unknown('overlap');
  }
  if (readError) return unknown(readError.reason, { detail: readError.detail });
  if (!validPr(pr)) return unknown('read-invalid');
  if (!validComments(comments)) return unknown('read-incomplete');
  if (typeof writeUp !== 'string' || normalize(neutralizeCommentMarkers(writeUp)).length < 40) {
    return unknown('no-write-up');
  }
  // Derive both the heading and whether this target stamps acceptance from the production renderer.
  const rendered = buildVerdictComment({ to: p.to, actor: p.actor, headSha: p.reviewedHead });
  const heading = firstLine(rendered);
  const stampsAcceptance = Boolean(parseReviewedShaMarker(rendered));
  const expected = normalize(neutralizeCommentMarkers(writeUp));
  const matches = comments.filter(c => {
    const created = Date.parse(c.created_at);
    return isTrustedMarkerAuthor(c) && created >= start && created <= end && firstLine(c.body) === heading
      && (!stampsAcceptance || parseReviewedShaMarker(c.body) === p.reviewedHead.toLowerCase())
      && normalize(c.body).includes(expected);
  });
  if (matches.length > 1) return unknown('multiple-matches');
  const evidence = { head: pr.head.sha, labels: pr.labels.map(label => label.name),
    window: { start: new Date(start).toISOString(), end: new Date(end).toISOString() } };
  if (matches.length === 0) return { ...base, ...evidence, outcome: 'not-landed',
    note: 'In swap-first order (acceptance already live), labels may have changed without a comment.' };
  const match = matches[0];
  const matchedEvidence = { ...evidence, commentId: match.id, created_at: match.created_at };
  if (pr.head.sha.toLowerCase() !== p.reviewedHead.toLowerCase()
    || !evidence.labels.includes(p.addLabel) || p.removeLabels.some(label => evidence.labels.includes(label))) {
    return unknown('partial', matchedEvidence);
  }
  return { ...base, ...matchedEvidence, outcome: 'landed' };
}

const isCandidate = (run, entry) => run.op === 'review-pr' && run.pending?.kind === 'effect'
  && run.pending.step === 'record' && entry.type === 'review.label-swap' && entry.status === 'pending'
  && entry.idempotent !== true && Number.isInteger(entry.attempts) && entry.attempts >= 1;

/** Parsed JSON seam; production calls use the shared throttle with finite time/output bounds. */
function liveGh(args, env) {
  return JSON.parse(execFileSyncThrottled('gh', args, { env, encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'], timeout: 60_000, killSignal: 'SIGKILL', maxBuffer: 64 * 1024 * 1024 }));
}

/** Only the reader's REST GETs and explicit GraphQL queries may cross the gh seam. */
export function readOnlyGhRequest(args) {
  const refuse = () => { throw Error('read-only request refused'); };
  if (!Array.isArray(args) || args[0] !== 'api' || args.some(arg => typeof arg !== 'string')) return refuse();
  if (args.length === 2 && args[1].startsWith('repos/')) {
    return { args: [...args, '--method', 'GET'], method: 'GET' };
  }
  if (args[1] !== 'graphql' || args.length < 4 || args.length % 2 !== 0) return refuse();
  const queries = [];
  for (let i = 2; i < args.length; i += 2) {
    if (!['-f', '-F'].includes(args[i]) || !/^[A-Za-z][A-Za-z0-9_]*=/.test(args[i + 1])) return refuse();
    if (args[i + 1].startsWith('query=')) queries.push(args[i + 1].slice(6));
  }
  if (queries.length !== 1 || !/^\s*query\b/u.test(queries[0]) || /\bmutation\b/u.test(queries[0])) return refuse();
  return { args: [...args, '--method', 'POST'], method: 'POST' };
}

export function reportUnknownLabelSwaps({ runsDir, pr: filterPr = null, now, timeoutMs,
  env = process.env, gh = args => liveGh(args, env), readDir = readdirSync } = {}) {
  const summary = { type: 'summary', candidates: 0, outcomes: {}, reasons: {}, unreadableRecords: [],
    excludedAbandoned: 0, ghCalls: { GET: 0, POST: 0 }, note: evidenceNote };
  let names;
  let files;
  try {
    names = readDir(runsDir);
    if (names.length > MAX_RUN_FILES) throw Error(`runs directory exceeds ${MAX_RUN_FILES} entries`);
    files = runFileEntries(runsDir, { includeInvalid: true, reportInvalid: () => {} }).sort();
  } catch (e) { throw Error(`discovery-incomplete: ${e.message}; operator must inspect the runs directory before reconciling`); }
  summary.excludedAbandoned = names.filter(name => name.endsWith('.abandoned.json')).length;
  const runs = [];
  for (const file of files) {
    try {
      const stat = lstatSync(join(runsDir, file));
      if (!stat.isFile() || stat.size > MAX_RECORD_BYTES) throw Error('run record is not a bounded regular file');
      const run = tryReadRun(file.slice(0, -5), runsDir);
      if (!run || run.id !== file.slice(0, -5)) throw Error('run record missing or filename disagrees');
      runs.push(run);
    } catch {
      summary.unreadableRecords.push({ file, reason: 'unreadable-record' });
    }
  }
  const otherAttempts = runs.flatMap(run => run.effects.filter(e => e.type === 'review.label-swap').map(entry => ({ run, entry })));
  const cache = new Map();
  // GraphQL queries require POST; REST reads use GET. Neither permits a mutation.
  const readGh = args => {
    const request = readOnlyGhRequest(args);
    summary.ghCalls[request.method]++;
    return gh(request.args);
  };
  // No header cache writes or cached evidence, including when the caller enables caching.
  const getMetadata = path => ghRestGetJson(path, { env: { ...env, WE_GH_ETAG_CACHE: '0', WE_GH_ETAG_DIR: '' },
    // The injected gh port returns parsed JSON; header caching is disabled for this evidence report.
    exec: (_file, args) => JSON.stringify(readGh(args.filter(arg => arg !== '-i'))) }).json;
  function readPrEvidence(p) {
    const key = `${p.repo}#${p.pr}`;
    if (cache.has(key)) return cache.get(key);
    let evidence;
    try {
      const pr = getMetadata(`repos/${p.repo}/pulls/${p.pr}`);
      if (!validPr(pr)) evidence = { readError: { reason: 'read-invalid' } };
      else {
        const issue = getMetadata(`repos/${p.repo}/issues/${p.pr}`);
        if (!Number.isSafeInteger(issue?.comments) || issue.comments < 0) throw Error('invalid issue comment count');
        const comments = readCompletePrComments(p.pr, { repo: p.repo, gh: readGh, maxPages: 10 });
        if (comments.length !== issue.comments || !validComments(comments)) throw Error('incomplete issue comment evidence');
        evidence = { pr, comments };
      }
    } catch (e) { evidence = { readError: { reason: 'read-incomplete', detail: String(e.message) } }; }
    cache.set(key, evidence);
    return evidence;
  }
  const rows = [];
  for (const run of runs) {
    for (const entry of run.effects) {
      if (!isCandidate(run, entry) || (filterPr !== null && (entry.payload?.pr ?? run.input?.pr) !== filterPr)) continue;
      const writeUps = run.effects.filter(e => e.type === 'review.write-up');
      const evidence = validEntry(entry) ? readPrEvidence(entry.payload) : {};
      const row = classifyUnknownLabelSwap({ run, entry, writeUp: writeUps.length === 1 ? writeUps[0].payload?.body : null,
        now, timeoutMs, otherAttempts, overlapEvidenceUnreadable: summary.unreadableRecords.length > 0, ...evidence });
      rows.push(row);
      summary.outcomes[row.outcome] = (summary.outcomes[row.outcome] ?? 0) + 1;
      if (row.reason) summary.reasons[row.reason] = (summary.reasons[row.reason] ?? 0) + 1;
    }
  }
  summary.candidates = rows.length;
  if (summary.unreadableRecords.length) summary.fallback = fallback;
  return { rows, summary };
}

export function runLabelSwapReconcileCli({ argv = process.argv.slice(2), env = process.env, now = Date.now(),
  gh, emit = line => process.stdout.write(`${line}\n`) } = {}) {
  const options = {};
  let asJson = false;
  for (const arg of argv) {
    if (arg === '--json' && !asJson) asJson = true;
    else if (arg.startsWith('--runs-dir=') && arg.slice(11).trim() && options.runsDir === undefined) options.runsDir = resolve(arg.slice(11));
    else if (/^--pr=[1-9]\d*$/.test(arg) && options.pr === undefined && validPrNumber(Number(arg.slice(5)))) options.pr = Number(arg.slice(5));
    else throw Error('usage: label-swap-reconcile.mjs [--runs-dir=<dir>] [--pr=<n>] [--json]');
  }
  const { rows, summary } = reportUnknownLabelSwaps({ runsDir: options.runsDir ?? sharedRunsDir(env), ...options,
    now, timeoutMs: resolveLoopTimeoutMs(env), env, gh });
  for (const row of [...rows, summary]) {
    emit(asJson ? JSON.stringify(row) : row.type === 'summary' ? `summary ${JSON.stringify(row)}`
      : `${row.runId}: ${row.outcome}${row.reason ? `: ${row.reason}` : ''} ${JSON.stringify(row)}`);
  }
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { process.exitCode = runLabelSwapReconcileCli(); }
  catch (e) {
    process.stderr.write(`${JSON.stringify({ outcome: 'unknown', reason: 'report-refused', detail: e.message, fallback })}\n`);
    process.exitCode = 1;
  }
}
