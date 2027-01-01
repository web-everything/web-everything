/**
 * Candidacy and proved workflow-protection HOLDs are review work, not CI repair work. Only head-bound job evidence may
 * excuse a failed merge-gate for a non-candidate; every unreadable fact stays red.
 * The strict parser mirrors #5013's parsePrResultTable: merge the two when #5013 lands.
 * Deliberately does not import merge-gate-ci or the drain's runtime graph.
 */
import { readFileSync } from 'node:fs';
import { HUMAN_REVIEW_HOLD_GATES, RED_TEAM_WAITING, RED_TEAM_UNREAD } from './merge-gate-verdict.mjs';
import { GATE_IDS } from './merge-gate-inventory.mjs';
import { collapseRollupToLatestPerName } from './rollup-collapse.mjs';
import { FAILING_CONCLUSIONS } from '../operations/pr-status.mjs';
import { PLATFORM_PREFERENCES_PATH } from './merge-delivery-policy.mjs';
import { readDeclaredSettings } from './settings-files.mjs';
import { runGhSync } from './gh-throttle.mjs';
import { ciJobLogApiArgs } from './gh-ci-log.mjs';
import { advisoryCoversHead, latestAdvisory } from './advisory-labels.mjs';
import { isTrustedMarkerAuthor } from './marker-authorship.mjs';
import { ADVISORY_NOTE_MARKER } from '../conveyor/advisory-round-count.mjs';

const statuses = new Set(['pass', 'hold', 'fail-closed', 'queue', 'enqueue', 'skipped-by-policy']);
const gates = new Set(GATE_IDS);
const candidacy = new Set(['candidate-label', 'producer-certified', 'review-hold-labels', 'review-acceptance']);
// `red-team` (PR #6535): the accepted review produces the head's red-team check, so ONLY its plain absence or its own
// pending round is review work. A failed, unreadable, mismatched or publication-held check is a real hold, as is any other
// reason. It is excused for review (non-candidates only) but never deferred on the PR leg: under drain-direct
// that leg is the only red-team enforcement before a merge.
const RED_TEAM_MISSING = 'no red-team check run on head';
// The pending (in_progress) check is the review's own in-flight round: it must not block the acceptance that completes
// it. Only a non-candidate is excused (classifyMergeGateHold), so the merge leg still waits for a concluded clear.
const RED_TEAM_PENDING = 'red-team check run in progress or incomplete';
// The thread row of a queue or drain-direct run that only waits for a result. No code change clears it, so it is
// never a repair, also not for a candidate.
const isRedTeamWaiting = result => result?.status === 'hold' && result.id === 'red-team'
  && String(result.reason).startsWith(RED_TEAM_WAITING);
// Unread or unpublished evidence is never excused (it matches none of the rules below). Nor is it a code repair: for
// admission it stays unreadable evidence.
const isRedTeamUnread = result => result?.id === 'red-team' && String(result.reason).startsWith(RED_TEAM_UNREAD);
const isRedTeamMissing = result => isRedTeamWaiting(result) ||(result?.status === 'hold' && result.id === 'red-team'
  && (result.reason === RED_TEAM_MISSING || result.reason === RED_TEAM_PENDING));
const blocking = r => r.status === 'hold' || r.status === 'fail-closed';
const isWorkflowTouchHold = r => r.id === 'review-acceptance' && r.status === 'hold'
  && /^human-only: the diff at [0-9a-f]{9} touches \.github\/(?:workflows|actions)\//.test(r.reason);
const isHumanReviewHold = r => r.status === 'hold' && HUMAN_REVIEW_HOLD_GATES.includes(r.id);
/**
 * The one rule both classifiers below share: does this blocking row wait only for the review or its clearance?
 * A missing or pending red-team check is produced by that same review, so it counts beside a human review hold: always
 * with workflow-edit proof (no repair can clear that hold), otherwise only when nothing else holds and the review will
 * really start (`reviewStarts`). In every other case the repair keeps the PR. On its own such a check keeps the
 * candidacy rules (`classifyMergeGateHold`). Two copies of this rule once disagreed: the planner then owed such a PR
 * neither a review nor a repair (PR #7927), or a repair no code change could satisfy.
 */
const reviewOwnedAmong = (holds, { workflowProof = false, reviewStarts = false } = {}) => {
  const redTeamToo = holds.some(isHumanReviewHold)
    && (workflowProof || (reviewStarts && holds.every(r => isHumanReviewHold(r) || isRedTeamMissing(r))));
  return r => isHumanReviewHold(r) || (redTeamToo && isRedTeamMissing(r));
};
const hasLabel = (labels, ...names) => Array.isArray(labels) && labels.some(l => names.includes(typeof l === 'string' ? l : l?.name));
/** The planner starts a review for a held gate only under these labels; labelled findings belong to the fixer. */
const hasOpenReviewLabel = labels => hasLabel(labels, 'review:pending', 'review:human')
  && !hasLabel(labels, 'review:changes', 'advisory:changes');
const HEAD_MARKER = /<!--\s*reviewed-sha:\s*([0-9a-f]+)\s*-->|^Net basis: `[0-9a-f]+\.\.([0-9a-f]+)`/gim;
/**
 * Does a trusted review comment already cover this head? The planner starts no second review then, so its findings
 * belong to the repair even before `review:changes` lands. An advisory that names no head stops the review as well.
 * Read loosely on purpose, and unread comments count as covered: in doubt the repair keeps the PR.
 */
function headAlreadyReviewed({ comments, headRefOid }) {
  if (!Array.isArray(comments)) return true;
  let unpinned = false;
  for (const c of comments.filter(c => isTrustedMarkerAuthor(c))) {
    const body = String(c?.body ?? '');
    if ([...body.matchAll(HEAD_MARKER)].some(m => advisoryCoversHead({ head: m[1] ?? m[2] }, headRefOid))) return true;
    if (body.trimStart().startsWith(ADVISORY_NOTE_MARKER)) unpinned = !latestAdvisory([c]);
  }
  return unpinned;
}
// The evaluator wraps both main-CI failures and manual freezes in `(freeze: ...)`.
// Only combineRedMain's explicit manual origin can be cleared by the shared document.
const manualFreeze = r => r.id === 'red-main-freeze' && r.status === 'hold'
  && /^main is RED \(freeze: manual freeze: .+\)$/.test(r.reason ?? '');

/** Shared candidacy classification; workflow-edit protection is applied separately by PR-event policy. */
export function isCandidacyHold(result) {
  return result?.status === 'hold' && (candidacy.has(result.id) || isRedTeamMissing(result)
    || (result.id === 'ledger' && typeof result.reason === 'string' && result.reason.startsWith('labels:')));
}

/** Defer review work only on the proven PR leg; the drain and merge_group still enforce candidacy. */
export function deferCandidacyHoldsOnPrEvent(prResult, { mergeEvent, setting } = {}) {
  if (mergeEvent !== 'pull_request' || (typeof setting === 'string' ? setting : setting?.value) !== 'on') return prResult;
  const results = prResult.results.map(result => {
    if (!isCandidacyHold(result) || result.id === 'red-team'
      || (result.id === 'review-acceptance' && result.reason?.startsWith('human-only:'))) return result;
    return { ...result, status: 'skipped-by-policy',
      reason: `candidacy hold deferred to the merge_group run (mergeGate.prEventCandidacyHoldsPass=on): ${result.reason}` };
  });
  const remaining = results.filter(blocking);
  return { ...prResult, ok: remaining.length === 0, results, blocking: remaining };
}

/**
 * A line after the footer that could be a verdict row the producer never printed for its table. Fail closed on
 * anything gate-shaped: a recognised status word first, any known gate id anywhere, or the table's own row shape
 * (two-space indent, three fields) even when BOTH the status token and the gate id are unrecognised
 * (` unknown codeql ...`, `  unknown  new-gate  failed`).
 */
const looksLikeVerdictRow = line => {
  const words = line.trim().split(/\s+/).filter(Boolean);
  return words.length > 0 && (statuses.has(words[0]) || words.some(w => gates.has(w)) || /^ {2}\S+\s+\S+\s+\S/.test(line));
};

/** Read every table for this PR; any malformed table invalidates the evidence. */
export function parsePrResultTable(log, prNumber) {
  const lines = String(log ?? '').split(/\r?\n/).map(l => l.replace(/^\d{4}-\d\d-\d\dT\S+\s/, ''));
  let start = -1, lastStart = -1, header;
  const results = [];
  let ok = true;
  for (let i = 0; i < lines.length; i++) {
    const m = /^#(\d+):/.exec(lines[i]);
    if (!m) continue;
    // Other PRs' tables are validated as strictly as ours: a header injected into a log must not hide our rows.
    const mine = prNumber === undefined || Number(m[1]) === Number(prNumber);
    const tableHeader = /^#(\d+): (PASS|HOLD)\s*$/.exec(lines[i]);
    if (!tableHeader) return { error: 'unknown verdict or malformed PR verdict header' };
    if (mine) { if (start < 0) { start = i; header = tableHeader; } lastStart = i; }
    const tableResults = [], seen = new Set();
    for (let j = i + 1; j < lines.length; j++) {
      const line = lines[j];
      if (/^#\d+:|^merge-gate:/.test(line)) {
        // Rows after the footer are evidence the producer never printed for this table: fail closed.
        if (line.startsWith('merge-gate:')) {
          // Scan to the next PR header (or the end), through any interleaved diagnostics.
          for (let k = j + 1; k < lines.length && !/^#\d+:/.test(lines[k]); k++) {
            if (looksLikeVerdictRow(lines[k])) return { error: 'verdict rows after the merge-gate footer' };
          }
        }
        break;
      }
      if (!line.trim()) continue;
      const row = /^  (\S+)\s+(\S+)\s+(.+)$/.exec(line);
      if (!row || !statuses.has(row[1]) || !gates.has(row[2]) || seen.has(row[2])) return { error: 'invalid status, gate, duplicate or malformed verdict row' };
      seen.add(row[2]);
      tableResults.push({ status: row[1], id: row[2], reason: row[3] });
    }
    // Real tables list the whole gate inventory; a partial table is missing evidence (e.g. CodeQL) and stays held.
    const missing = GATE_IDS.filter(id => !seen.has(id));
    if (missing.length) return { error: `incomplete verdict table, missing gates: ${missing.join(', ')}` };
    if (!tableResults.length || (tableHeader[2] === 'HOLD') !== tableResults.some(blocking)) return { error: 'verdict header disagrees with rows' };
    // A blocking row in ANOTHER PR's table cannot be told apart from one a forged header moved out of ours.
    if (!mine) { if (tableResults.some(blocking)) return { error: 'ambiguous evidence: blocking rows under another PR header' }; continue; }
    results.push(...tableResults);
    if (tableHeader[2] === 'HOLD') ok = false;
  }
  if (start < 0) return { error: 'missing PR verdict header' };
  // A PR table does not include workflow self-check or other job-level failures.
  // Inspect the entire remaining log (including other PR tables), and authorize
  // excusal only with the known table-only HOLD footer. Missing, duplicate and
  // unknown summaries are insufficient evidence, including truncated logs.
  if (!ok) {
    // The single footer must follow the LAST matching table, never sit between two tables.
    const summaries = lines.slice(start + 1).filter(line => /^merge-gate:/.test(line));
    const footerAfterLast = lines.slice(lastStart + 1).some(line => /^merge-gate:/.test(line));
    if (summaries.length !== 1 || summaries[0] !== 'merge-gate: HOLD — held' || !footerAfterLast) {
      return { error: 'missing, ambiguous or job-level merge-gate failure' };
    }
    // Every table precedes the sole footer, so ANY row-like line after it (even past another PR's header)
    // is unreadable evidence, not noise.
    const footerAt = lines.findIndex((line, i) => i > start && /^merge-gate:/.test(line));
    for (const line of lines.slice(footerAt + 1)) {
      if (looksLikeVerdictRow(line)) return { error: 'verdict rows after the merge-gate footer' };
    }
  }
  // A manual freeze takes precedence over main-CI red in combineRedMain, so the table row alone cannot prove main
  // CI passed. Green needs exactly one green diagnostic for THIS invocation (between the previous summary and the
  // first table) and NO other main-CI line anywhere in the log (any later or other red line wins).
  const priorSummary = lines.slice(0, start).findLastIndex(line => /^merge-gate: (?:PASS|HOLD)\b/.test(line));
  const own = lines.slice(priorSummary + 1, start).filter(line => /^main CI\b/.test(line));
  const everyMainCi = lines.filter(line => /^main CI\b/.test(line));
  const green = line => /^main CI \(.+\): green$/.test(line);
  const mainCiGreen = own.length === 1 && green(own[0]) && everyMainCi.every(green);
  return { num: Number(header[1]), ok, results, mainCiGreen };
}

/** Pure classification; a candidate must have an actually passing merge-gate. */
export function classifyMergeGateHold({ results, prLabels, freeze, verdictCompletedAt, mainCiGreen } = {}) {
  const unreadable = why => ({ excused: false, kind: 'unreadable', holds: [], others: [], why });
  if (!Array.isArray(results) || !results.length || !Array.isArray(prLabels)
    || prLabels.some(l => typeof (typeof l === 'string' ? l : l?.name) !== 'string')
    || results.some(r => !r || !statuses.has(r.status) || !gates.has(r.id))) return unreadable('unreadable verdict or labels');
  const holds = results.filter(blocking), others = [];
  let hasCandidacy = false, hasStaleFreeze = false;
  for (const r of holds) {
    if (r.status === 'fail-closed') { others.push(r); continue; }
    if (isCandidacyHold(r)) { hasCandidacy = true; continue; }
    if (manualFreeze(r) && mainCiGreen === true && freeze?.frozen === false && !freeze.error
      && Number.isFinite(Date.parse(verdictCompletedAt)) && Date.parse(freeze.publishedAt) > Date.parse(verdictCompletedAt)) { hasStaleFreeze = true; continue; }
    others.push(r);
  }
  const candidate = prLabels.some(l => (typeof l === 'string' ? l : l.name) === 'ready-to-merge');
  const excused = holds.length > 0 && !others.length && !candidate;
  const kind = !excused ? 'real' : hasCandidacy && hasStaleFreeze ? 'candidacy+stale-freeze' : hasStaleFreeze ? 'stale-freeze' : 'candidacy';
  return { excused, kind, holds, others, why: candidate ? 'current candidate must pass merge-gate' : excused ? 'only candidacy or cleared shared-freeze holds' : 'real or absent blocking evidence' };
}

/** Latest failing completed run only; success/pending supersedes all older failures. */
export function latestFailingMergeGate(rows) {
  const row = collapseRollupToLatestPerName(rows).find(r => r.name === 'merge-gate');
  return row && String(row.status).toLowerCase() === 'completed'
    && FAILING_CONCLUSIONS.includes(String(row.conclusion).toLowerCase()) ? row : null;
}

/** Pure except injected readers. A lazy freeze reader lets an entire pass share one fresh read. */
export function excuseMergeGateRows(rows, { prNumber, headSha, labels, readVerdict, freeze, setting, headReviewed = false } = {}) {
  const unchanged = { rows, excused: false };
  try {
    if ((typeof setting === 'string' ? setting : setting?.value) !== 'on') return unchanged;
    const row = latestFailingMergeGate(rows);
    if (!row) return unchanged;
    const jobId = Number(/\/actions\/runs\/\d+\/job\/(\d+)/.exec(row.detailsUrl ?? row.details_url ?? '')?.[1] ?? row.id);
    if (!Number.isSafeInteger(jobId) || jobId <= 0 || !headSha || !Number.isSafeInteger(prNumber)) return unchanged;
    const verdict = readVerdict({ jobId, prNumber });
    if (verdict?.error || verdict?.num !== prNumber || !verdict?.head_sha
      || verdict.head_sha.toLowerCase() !== headSha.toLowerCase() || verdict.ok !== false) return unchanged;
    // Workflow protection is review-owned only with job/step proof and exactly one workflow-touch hold.
    // Keep the failed conclusion: this annotation grants review admission, never merge clearance.
    if (verdict.workflowEditProtection === true) {
      const holds = verdict.results?.filter(blocking);
      // Other holds may stand beside it only when they too wait for the review; any other hold is a real blocker.
      // Under `review:changes` the fixer has the PR: only the workflow-touch hold and the red-team check are excused then.
      if (!Array.isArray(labels) || labels.some(l => typeof (typeof l === 'string' ? l : l?.name) !== 'string')
        || !holds?.length || holds.filter(isWorkflowTouchHold).length !== 1
        || !holds.every(reviewOwnedAmong(holds, { workflowProof: true }))
        || (hasLabel(labels, 'review:changes') && !holds.every(h => isWorkflowTouchHold(h) || isRedTeamMissing(h)))) return unchanged;
      const replacement = { ...row, mergeGateReviewHold: {
        holds: [...holds.map(r => r.id), 'workflow-edit-protection'], jobId,
      } };
      return { rows: rows.map(r => r === row ? replacement : r), excused: false, reviewHold: true };
    }
    const currentFreeze = verdict.results?.some(manualFreeze) && typeof freeze === 'function' ? freeze() : freeze;
    const classification = classifyMergeGateHold({ results: verdict.results, prLabels: labels, freeze: currentFreeze, verdictCompletedAt: verdict.completed_at, mainCiGreen: verdict.mainCiGreen });
    if (!classification.excused) {
      const holds = verdict.results?.filter(blocking) ?? [];
      // Card 273, #5157: annotation rides on candidacyHoldIsNotCiFailure; off never annotates.
      const review = reviewOwnedAmong(holds, { reviewStarts: hasOpenReviewLabel(labels) && !headReviewed });
      if (holds.length && holds.every(r => isRedTeamWaiting(r) || review(r))) {
        const replacement = { ...row, mergeGateReviewHold: { holds: holds.map(r => r.id), jobId } };
        return { rows: rows.map(r => r === row ? replacement : r), excused: false, reviewHold: true };
      }
      return unchanged;
    }
    const replacement = { ...row, conclusion: row.conclusion === row.conclusion.toLowerCase() ? 'success' : 'SUCCESS',
      mergeGateHoldExcused: { kind: classification.kind, holds: classification.holds, jobId } };
    return { rows: rows.filter(r => r.name !== 'merge-gate' || r === row).map(r => r === row ? replacement : r), excused: true };
  } catch { return unchanged; }
}

function parseWorkflowProtection(job, log, prNumber) {
  const lines = String(log).split(/\r?\n/).map(l => l.replace(/^\d{4}-\d\d-\d\dT\S+\s/, ''));
  const table = parsePrResultTable(log, prNumber);
  if (table.error || table.ok) return null;
  // Only the table proves a workflow-touching diff hold. A self-check failure
  // is a job-level failure, even when the PR table otherwise passes.
  const mergeGateLines = lines.filter(l => l.startsWith('merge-gate:'));
  const summaries = mergeGateLines.filter(l => !/^merge-gate: workflow self-check — ok: .+$/.test(l));
  if (mergeGateLines.length - summaries.length > 1 || summaries.length !== 1
    || summaries[0] !== 'merge-gate: HOLD — held') {
    return { error: 'unknown or ambiguous workflow-protection merge-gate diagnostic' };
  }
  const tableWorkflowHold = table.results.some(isWorkflowTouchHold);
  if (!tableWorkflowHold) return null;
  // The evaluator must be the sole failed step in the gate's own completed job.
  const steps = job.steps;
  if (job.name !== 'merge-gate' || job.status !== 'completed' || job.conclusion !== 'failure'
    || !Array.isArray(steps) || !steps.length
    || steps.some(s => s.status !== 'completed' || !['success', 'failure', 'skipped'].includes(s.conclusion))) return { error: 'unreadable workflow-protection job' };
  const failed = steps.filter(s => s.conclusion === 'failure');
  if (failed.length !== 1 || failed[0].name !== "Evaluate the drain's merge gates"
    || steps.filter(s => s.name === failed[0].name).length !== 1) return { error: 'workflow-protection evaluator is not the sole failed step' };
  return { ...table, workflowEditProtection: true };
}

const jobCache = new Map();
/** Admission evidence is independent of excusal and never grants merge clearance. */
export function annotateMergeGateAdmission(prs, { repo, readMergeGateVerdict: readVerdict = readMergeGateVerdict, ...readerOptions } = {}) {
  return prs.map(pr => {
    const row = latestFailingMergeGate(pr.statusCheckRollup);
    if (!row) return pr;
    const jobId = Number(/\/actions\/runs\/\d+\/job\/(\d+)/.exec(row.detailsUrl ?? row.details_url ?? '')?.[1] ?? row.id);
    let classification = { class: 'unreadable', why: 'Missing or unreadable head-bound merge-gate evidence', jobId };
    try {
      if (Number.isSafeInteger(jobId) && jobId > 0 && typeof pr.headRefOid === 'string' && pr.headRefOid
        && Number.isSafeInteger(pr.number) && pr.number > 0) {
        const verdict = readVerdict({ ...readerOptions, repo, jobId, prNumber: pr.number });
        const results = verdict?.results;
        if (!verdict?.error && verdict?.num === pr.number && typeof verdict?.head_sha === 'string'
          && verdict.head_sha.toLowerCase() === pr.headRefOid.toLowerCase() && verdict.ok === false
          && Array.isArray(results) && results.length && results.every(r => r && statuses.has(r.status) && gates.has(r.id))) {
          const holds = results.filter(blocking);
          const review = reviewOwnedAmong(holds, { workflowProof: verdict.workflowEditProtection === true,
            reviewStarts: hasOpenReviewLabel(pr.labels) && !headAlreadyReviewed(pr) });
          if (holds.length) {
            const real = holds.some(r => r.id !== 'red-main-freeze' && !review(r) && !isRedTeamWaiting(r) && !isRedTeamUnread(r));
            const cls = real ? 'real' : holds.some(isRedTeamUnread) ? 'unreadable'
              : holds.some(r => r.id === 'red-main-freeze') ? 'main' : 'review';
            classification = { class: cls, why: `Readable merge-gate holds: ${holds.map(r => r.id).join(', ')}`, jobId };
          }
        }
      }
    } catch { /* Keep unreadable evidence closed for admission. */ }
    return { ...pr, statusCheckRollup: pr.statusCheckRollup.map(r => r === row
      ? { ...r, mergeGateAdmission: classification } : r) };
  });
}

/** Immutable job log + job head/completion metadata, cached by repository/job (never PR). */
export function readMergeGateVerdict({ repo, jobId, prNumber, runGh = runGhSync, cache = jobCache } = {}) {
  try {
    const key = `${repo}/${jobId}`;
    if (!cache.has(key)) {
      const path = `repos/${repo}/actions/jobs/${jobId}`;
      const options = { encoding: 'utf8', timeout: 30_000, maxBuffer: 32 * 1024 * 1024,
        stdio: ['ignore', 'pipe', 'pipe'], throttle: { op: 'merge-gate-verdict', repo } };
      const job = JSON.parse(runGh(['api', path], options));
      // gh >= 2.10x refuses a raw log carrying terminal escapes unless told otherwise (no verdict = no annotation).
      // Colour (SGR) codes are stripped before parsing so an ANSI-wrapped row reads exactly like its plain form;
      // any other escape (cursor/erase CSI included) is ambiguous evidence and fails closed.
      const log = String(runGh(ciJobLogApiArgs(`${path}/logs`), options)).replace(/\u001b\[[0-9;]*m/g, '');
      if (log.includes('\u001b')) throw new Error('job log carries an unrecognised terminal escape sequence');
      cache.set(key, { job, log });
    }
    const { job, log } = cache.get(key);
    return { ...(parseWorkflowProtection(job, log, prNumber) ?? parsePrResultTable(log, prNumber)), head_sha: job.head_sha, completed_at: job.completed_at };
  } catch (e) { return { error: String(e?.message ?? e) }; }
}

const defaultKey = 'candidacyHoldIsNotCiFailure';
const holdSettings = {
  candidacyHoldIsNotCiFailure: { envKey: 'MERGE_GATE_CANDIDACY_HOLD_IS_NOT_CI_FAILURE', logPrefix: 'merge-gate-hold' },
  prEventCandidacyHoldsPass: { envKey: 'MERGE_GATE_PR_EVENT_CANDIDACY_HOLDS_PASS', logPrefix: 'merge-gate' },
};
/** Settings cascade; an invalid value in ANY layer fails closed, even underneath a valid override. */
export function resolveMergeGateHoldSetting({ key = defaultKey, platform = {}, repo = {}, env = {}, readErrors = [] } = {}) {
  const config = holdSettings[key];
  if (!config) return { value: 'off', source: 'unreadable', why: 'unknown mergeGate setting' };
  const { envKey } = config;
  if (readErrors.length) return { value: 'off', source: 'unreadable', why: readErrors.join('; ') };
  const { ignored, ...result } = resolveHumanGateRemovalSetting({ platform, repo, env, blockName: 'mergeGate', key, envKey });
  return result;
}

/** Shared fail-closed cascade for switches that remove a human/merge hold. */
export function resolveHumanGateRemovalSetting({ platform = {}, repo = {}, env = {}, blockName, key, envKey, errors = [] }) {
  let result = { value: 'on', source: 'standard' };
  const ignored = [...errors];
  const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  for (const [source, doc] of [['platform', platform], ['repo', repo], ['env', env]]) {
    const block = doc?.[blockName];
    if (source !== 'env' && (!object(doc) || (block !== undefined && !object(block)))) {
      ignored.push({ source, reason: `invalid ${blockName} settings block` });
      continue;
    }
    const value = source === 'env' ? doc?.[envKey] : block?.[key];
    if (value === undefined) continue;
    if (!['on', 'off'].includes(value)) {
      ignored.push({ source, reason: `invalid ${source} ${blockName}.${key}: expected on|off` });
      continue;
    }
    result = { value, source };
  }
  return ignored.length ? { value: 'off', source: ignored[0].source, why: ignored[0].reason, ignored } : { ...result, ignored };
}
const loggedSettings = new Set();
/** Read declared feature settings and platform preferences; log the effective source once per process. */
export function loadMergeGateHoldSetting({ key = defaultKey, env = process.env, readFile = readFileSync, readDeclared = readDeclaredSettings, log = line => console.error(line) } = {}) {
  let platform = {}, repo = {};
  const readErrors = [];
  try { platform = JSON.parse(readFile(PLATFORM_PREFERENCES_PATH, 'utf8')); }
  catch (e) { if (e?.code !== 'ENOENT') readErrors.push(`platform unreadable: ${e.message}`); }
  try {
    const declared = readDeclared();
    repo = declared.settings;
    if (declared.errors?.length) readErrors.push('repo settings unreadable');
    if (declared.duplicates?.some(d => /^mergeGate(?:\.|$)/.test(d.path))) readErrors.push('duplicate mergeGate settings');
  } catch (e) { readErrors.push(`repo settings unreadable: ${e.message}`); }
  const result = resolveMergeGateHoldSetting({ key, platform, repo, env, readErrors });
  if (!loggedSettings.has(key)) {
    loggedSettings.add(key);
    log(`${holdSettings[key]?.logPrefix ?? 'merge-gate'} · mergeGate.${key}=${result.value} (source: ${result.source})`);
  }
  return result;
}

/** One pass, one lazy shared-freeze read; any PR-specific read failure preserves its original rows. */
export function excusePrMergeGateHolds(prs, { repo, readMergeGateVerdict: readVerdict = readMergeGateVerdict, readFreeze, mergeGateSetting, env } = {}) {
  try {
    const setting = mergeGateSetting ?? loadMergeGateHoldSetting({ env });
    let freezeRead = false, freeze;
    const lazyFreeze = () => {
      if (!freezeRead) {
        freezeRead = true;
        try { freeze = readFreeze(); } catch (e) { freeze = { error: String(e?.message ?? e) }; }
      }
      return freeze;
    };
    return prs.map(pr => {
      const out = excuseMergeGateRows(pr.statusCheckRollup, { prNumber: pr.number, headSha: pr.headRefOid, labels: pr.labels,
        headReviewed: headAlreadyReviewed(pr), readVerdict: args => readVerdict({ ...args, repo }), freeze: lazyFreeze, setting });
      return out.excused || out.reviewHold ? { ...pr, statusCheckRollup: out.rows } : pr;
    });
  } catch { return prs; }
}
