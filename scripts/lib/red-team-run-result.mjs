/** A successful seat execution can have a failing verdict. Reuse it without another model call. */
export function completedRedTeamSeat(row) {
  return row?.status === 'ok' && (row.seatStatus === undefined || row.seatStatus === 'ok');
}

/** Review-job stores its review run as loopPayload; that alone is not a red-team run. */
export function reviewOnlyRedTeamResult(result) {
  return (result?.op === 'review-pr' || result?.loopPayload?.op === 'review-pr')
    && !Array.isArray(result.findings) && !result.provider && !result.model;
}

/** Null completions require the original queued record from confirmed-dead recovery.
 * Without that provenance, a null result may conceal a run whose seat evidence was lost.
 */
export function redTeamStatusWithoutRun(row, { originalStatus } = {}) {
  if (row?.status !== 'finished') return false;
  // The durable retry spend survives missing seat rows and legacy placeholder results.
  if (row.retryCount !== undefined && row.retryCount !== 0) return false;
  return (row.result === null && originalStatus?.status === 'queued')
    || row.result === 'ran' || row.result === 'resumed'
    || (row.result?.status === 'resumed'
      && !Array.isArray(row.result.findings) && !row.result.provider && !row.result.model);
}

/** One evidenced failed execution may retry. `ran` is the historical failure encoding; new writers use
 * `failed`. Both require exactly one failed seat, no completed seat, and an unspent durable retry.
 */
export function failedRedTeamRetry(status, { failedSeatCount, completedRecorded } = {}) {
  const result = status?.result;
  return (status?.retryCount === undefined || status.retryCount === 0)
    && status?.status === 'finished' && ['failed', 'ran'].includes(typeof result === 'string' ? result : result?.status)
    && completedRecorded === false && failedSeatCount === 1
    && (result?.comment?.status ?? result?.comment) !== 'posted';
}
import { isPublishableRedTeamResult, operatorRulingsOnLiveResult, readRedTeamDisposition,
  redTeamForHead, redTeamResultId, redTeamResultCommentForHead, redTeamCarrySources, redTeamHoldDecision,
  sealedBreakKeys, projectedBreakKeys } from './red-team-gate.mjs';
import { commentCreatedAt } from '../conveyor/round-extension-mark.mjs';
import { readRedTeamRecoveryFact, resolveWeAppId } from './red-team-check-run.mjs';
import { runGhSync } from './gh-throttle.mjs';
import { sealedFromStatus, readSealedStatus } from './red-team-sealed-status.mjs';

/**
 * When an operator's card or not-real ruling releases every confirmed, non-security break of the live
 * publishable result, its completed failed check sanctions exactly ONE fresh red-team-only run on this head.
 * The status must be finished with its exclusive retry unspent. Human, result-bound, later rulings and live
 * dispositions are read by the existing gate readers; any held, sent-back or blocked finding refuses.
 * The supplied status is the complete stored evidence: its seal must agree with the posted result, and its repo
 * scopes round-extension grants. Unknown, unreadable or unsealed stored evidence never sanctions replacement.
 * A carried result additionally requires explicit seal evidence for every source head; the IO shell reads it.
 * Admission spends the head's retry marker before provider work and rechecks the ruling under its claim.
 * The fresh result is scored and published normally: any confirmed break still holds, with no further rerun.
 * A ruling never supplies check time evidence, clears a newer finding, or publishes a check. PURE decision.
 */
export function ruledRedTeamRerun({ comments, pr, head, status, checkFact, sourceSeals = [] } = {}) {
  if (!Array.isArray(comments) || !/^[a-f0-9]{40}$/i.test(head ?? '')
    || typeof status?.repo !== 'string' || !status.repo.trim()
    || status?.head !== head || Number(status.pr) !== Number(pr) || status.status !== 'finished'
    || ![undefined, 0].includes(status.retryCount)
    || checkFact?.ok !== false || checkFact.reason !== 'red-team check run failed (failure)') return false;
  const result = redTeamForHead(comments, pr, head);
  if (!isPublishableRedTeamResult(result)) return false;
  const resultAt = Date.parse(commentCreatedAt(redTeamResultCommentForHead(comments, pr, head)?.comment));
  if (!Number.isFinite(resultAt)) return false;
  const confirmed = result.findings.filter(f => f.confirmed);
  if (!confirmed.length || confirmed.some(f => f.securityReachableToday || f.findingClass === 'security-reachable-today'
    || f.alsoClasses?.includes('security-reachable-today'))) return false;
  const operator = operatorRulingsOnLiveResult(comments, pr, head);
  const disposition = readRedTeamDisposition({ comments, pr, head, repo: status.repo,
    sealed: sealedFromStatus(status, head), env: {} });
  if (!sourceSealsAllowResult({ comments, pr, head, sourceSeals })) return false;
  return operatorReleasedResult({ comments, result, resultAt, confirmed, operator, disposition });
}

function operatorReleasedResult({ comments, result, resultAt, confirmed, operator, disposition }) {
  return operator.resultId === redTeamResultId(result) && operator.blocked.size === 0
    && disposition.held.length === 0 && disposition.sendBack.length === 0
    && confirmed.every(f => {
      const by = disposition.dispositions.get(f.index)?.by;
      const at = Date.parse(commentCreatedAt(comments[by?.at]));
      return by?.source === 'operator' && ['card', 'not-real'].includes(by.kind)
        && Number.isFinite(at) && at > resultAt
        && operator.ruled.get(f.index)?.includes(by.kind);
    });
}

function sourceSealsAllowResult({ comments, pr, head, sourceSeals = [] }) {
  return Array.isArray(sourceSeals) && redTeamCarrySources({ comments, pr, head }).every(source => {
    const seals = sourceSeals.filter(s => s?.head === source);
    return seals.length === 1 && seals[0].sealed !== undefined
      && !redTeamHoldDecision({ comments, pr, head, sealed: seals[0].sealed }).held;
  });
}

/** PURE: resume publication of a completed, spent rerun only against its recorded predecessor. Never admits a call. */
export function ruledRedTeamResume({ comments, repo, pr, head, status, seats, retrySpent, sourceSeals } = {}) {
  const result = status?.result, kind = typeof result === 'string' ? result : result?.status;
  const comment = result?.comment?.status ?? result?.comment;
  if (!Array.isArray(comments) || !Array.isArray(seats) || typeof repo !== 'string' || !repo.trim()
    || status?.repo !== repo || Number(status.pr) !== Number(pr) || status.head !== head || status.status !== 'finished'
    || retrySpent !== true || status.retryCount !== 1 || !['ran', 'resumed'].includes(kind)
    || (typeof result === 'object' && !['error', 'withheld', 'not-posted', 'unpublished'].includes(comment))) return false;
  const row = seats.filter(r => r?.dispatchKind === 'review-seat' && r.seat === 'red-team'
    && r.repo === repo && Number(r.pr) === Number(pr) && r.rev === head && completedRedTeamSeat(r)).at(-1);
  const live = redTeamResultCommentForHead(comments, pr, head), predecessor = row?.ruledResult;
  const readableFindings = findings => Array.isArray(findings) && findings.every(f => f && typeof f.summary === 'string'
    && typeof f.confirmedByRecheck === 'boolean');
  if (!readableFindings(row?.findings) || !isPublishableRedTeamResult(live?.parsed)
    || !Number.isFinite(predecessor?.at) || predecessor.at !== Date.parse(commentCreatedAt(live.comment))
    || predecessor.id !== redTeamResultId(live.parsed)) return false;
  const sameKeys = (a, b) => Array.isArray(a) && JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
  const own = sealedBreakKeys(row.findings);
  if (typeof result === 'object' && (!readableFindings(result.findings)
    || !sameKeys(projectedBreakKeys(sealedBreakKeys(result.findings)), projectedBreakKeys(own)))) return false;
  const sealed = sealedFromStatus(status, head);
  if (sealed?.unreadable || sealed?.legacyHold || sealed?.findings !== undefined && !readableFindings(sealed.findings)) return false;
  // A pending publication may still have the predecessor's seal, or already hold the fresh stored findings.
  // Neither an unrelated stored break nor unreadable evidence may be replaced by the row we are resuming.
  if (sealed && !sealed.unsealed && redTeamHoldDecision({ comments, pr, head, sealed }).held
    && !(sealed.findings ? sameKeys(projectedBreakKeys(sealedBreakKeys(sealed.findings)), projectedBreakKeys(own))
      : sameKeys(sealed.breaks, own))) return false;
  const confirmed = live.parsed.findings.filter(f => f.confirmed);
  if (!confirmed.length || confirmed.some(f => f.securityReachableToday || f.findingClass === 'security-reachable-today'
    || f.alsoClasses?.includes('security-reachable-today'))) return false;
  const disposition = readRedTeamDisposition({ comments, repo, pr, head, sealed, env: {} });
  // Only the checked row's own unpublished evidence may hold index 0; every ordinary hold and ruling still applies.
  if (!operatorReleasedResult({ comments, result: live.parsed, resultAt: predecessor.at, confirmed,
    operator: operatorRulingsOnLiveResult(comments, pr, head),
    disposition: { ...disposition, held: disposition.held.filter(f => f.index !== 0) } })) return false;
  return sourceSealsAllowResult({ comments, pr, head, sourceSeals });
}

/** IO shell for the carry-chain evidence the pure predicate requires. Unknown reads retain the hold. */
export function readRuledRedTeamSourceSeals({ comments, repo, pr, head, env = process.env, readSeal = readSealedStatus }) {
  return [...new Set(redTeamCarrySources({ comments, pr, head }))].map(source => {
    let sealed;
    try { sealed = readSeal?.({ repo, pr, head: source, env: { ...process.env, ...env } }); } catch { /* unknown holds */ }
    return { head: source, sealed: sealed === undefined ? { unreadable: true } : sealed };
  });
}

/** Bounded live evidence, shared by job admission and the independent seat guard. Throws on unknown head. */
export function readRuledRedTeamRerunEvidence({ repo, pr, head, env, gh = runGhSync, readComments }) {
  const live = JSON.parse(gh(['pr', 'view', String(pr), '--repo', repo, '--json', 'headRefOid'],
    { env, encoding: 'utf8', timeout: 60_000, maxBuffer: 1024 * 1024 }));
  if (live?.headRefOid !== head) throw Error('ruled rerun head changed or unreadable; inspect live evidence');
  const comments = readComments({ repo, pr });
  if (!Array.isArray(comments)) throw Error('ruled rerun comments unreadable; inspect live evidence');
  const app = resolveWeAppId({ env });
  const checkFact = app.ok ? readRedTeamRecoveryFact({ repo, pr, headSha: head, appId: app.appId, gh }) : app;
  return { head, comments, checkFact, sourceSeals: readRuledRedTeamSourceSeals({ repo, pr, head, comments, env }) };
}

