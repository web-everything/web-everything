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
  redTeamForHead, redTeamResultId, redTeamResultCommentForHead } from './red-team-gate.mjs';
import { commentCreatedAt } from '../conveyor/round-extension-mark.mjs';
import { readRedTeamRecoveryFact, resolveWeAppId } from './red-team-check-run.mjs';
import { runGhSync } from './gh-throttle.mjs';

/**
 * When an operator's card or not-real ruling releases every confirmed, non-security break of the live
 * publishable result, its completed failed check sanctions exactly ONE fresh red-team-only run on this head.
 * The status must be finished with its exclusive retry unspent. Human, result-bound, later rulings and live
 * dispositions are read by the existing gate readers; any held, sent-back or blocked finding refuses.
 * Admission spends the head's retry marker before provider work and rechecks the ruling under its claim.
 * The fresh result is scored and published normally: any confirmed break still holds, with no further rerun.
 * A ruling never supplies check time evidence, clears a newer finding, or publishes a check. PURE decision.
 */
export function ruledRedTeamRerun({ comments, pr, head, status, checkFact } = {}) {
  if (!Array.isArray(comments) || !/^[a-f0-9]{40}$/i.test(head ?? '')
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
  const disposition = readRedTeamDisposition({ comments, pr, head, sealed: null, env: {} });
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

/** Bounded live evidence, shared by job admission and the independent seat guard. Throws on unknown head. */
export function readRuledRedTeamRerunEvidence({ repo, pr, head, env, gh = runGhSync, readComments }) {
  const live = JSON.parse(gh(['pr', 'view', String(pr), '--repo', repo, '--json', 'headRefOid'],
    { env, encoding: 'utf8', timeout: 60_000, maxBuffer: 1024 * 1024 }));
  if (live?.headRefOid !== head) throw Error('ruled rerun head changed or unreadable; inspect live evidence');
  const comments = readComments({ repo, pr });
  if (!Array.isArray(comments)) throw Error('ruled rerun comments unreadable; inspect live evidence');
  const app = resolveWeAppId({ env });
  const checkFact = app.ok ? readRedTeamRecoveryFact({ repo, pr, headSha: head, appId: app.appId, gh }) : app;
  return { head, comments, checkFact };
}

