import { isPublishableRedTeamResult, liveResultGateState, operatorRulingsOnLiveResult,
  readRedTeamDisposition, redTeamResultCommentForHead, redTeamResultId, parseRedTeamGateMarker, sealedBreakKeys } from './red-team-gate.mjs';
import { sealedFromStatus } from './red-team-sealed-status.mjs';
import { allClasses } from './finding-class-policy.mjs';
import { commentCreatedAt } from '../conveyor/round-extension-mark.mjs';
import { citedGrantHeads } from '../conveyor/standing-ruling-mark.mjs';
import { types as utilTypes } from 'node:util';

/** Deep plain JSON-like data only: plain objects and dense arrays of enumerable string-keyed data properties, with
 * primitive leaves. No accessor, Proxy, class instance, own method, symbol key, hole or oversized value. Bounds are
 * checked BEFORE any walk, so a sparse or huge array never allocates. Fails closed on any exception. PURE. */
const PLAIN_MAX = Object.freeze({ depth: 16, nodes: 200000, array: 100000, string: 1000000 });
function plainData(value) {
  let nodes = 0;
  const walk = (v, depth) => {
    if (++nodes > PLAIN_MAX.nodes) return false;
    if (v === null || v === undefined || typeof v === 'boolean') return true;
    if (typeof v === 'string') return v.length <= PLAIN_MAX.string;
    if (typeof v === 'number') return Number.isFinite(v);
    if (typeof v !== 'object' || depth >= PLAIN_MAX.depth || utilTypes.isProxy(v)) return false;
    const isArray = Array.isArray(v), proto = Object.getPrototypeOf(v);
    if (isArray ? proto !== Array.prototype : (proto !== Object.prototype && proto !== null)) return false;
    const length = isArray ? Object.getOwnPropertyDescriptor(v, 'length').value : 0;
    if (isArray && !(Number.isInteger(length) && length <= PLAIN_MAX.array)) return false;
    let indices = 0;
    for (const key of Reflect.ownKeys(v)) {
      if (typeof key !== 'string') return false;
      if (isArray && key === 'length') continue;
      if (isArray && !/^(0|[1-9]\d*)$/.test(key)) return false;
      if (isArray) indices++;
      const d = Object.getOwnPropertyDescriptor(v, key);
      if (!d || !d.enumerable || !('value' in d) || !walk(d.value, depth + 1)) return false;
    }
    return !isArray || indices === length;
  };
  try { return walk(value, 0); } catch { return false; }
}

export const SECURITY_FINDING_CLASSES = Object.freeze(['security-reachable-today', 'attacker-same-user']);

/** Refusal-only security evidence for a ruled rerun, including unreadable or scrubbed evidence. */
export function isSecurityFinding(f) {
  // CLOSED gate first (plainData): anything that is not deep plain JSON-like data is refused before ANY reader touches
  // it. Then ONE decision on the raw fields and on the exact key the seal path builds (sealedBreakKeys), repeated until
  // that normalisation stops changing them. The seal path calls this same function on its key fields.
  const malformedField = v => v !== undefined && v !== null && typeof v !== 'string';
  const securityClass = v => typeof v === 'string' && SECURITY_FINDING_CLASSES.includes(v.trim().toLowerCase());
  const decide = (x, budget) => {
    if (budget <= 0 || x === null || typeof x !== 'object' || Array.isArray(x)) return true;
    const { category, findingClass, alsoClasses, securityReachableToday: flag } = x;
    if ('reportedSecurityClass' in x) return true;
    const extras = Array.isArray(alsoClasses) ? [...alsoClasses] : [alsoClasses];
    if ([category, findingClass, ...extras].some(malformedField)) return true;
    // F5: stored text is clipped at 600 chars (MAX_TEXT), so a class/category that long may have lost a security word.
    if ([category, findingClass, ...extras].some(v => typeof v === 'string' && v.length >= 600)) return true;
    if (flag !== undefined && flag !== null && flag !== false) return true;
    if (typeof category === 'string' && /security|withheld/i.test(category)) return true;
    if ([findingClass, ...extras, ...allClasses(x)].some(securityClass)) return true;
    const parsed = JSON.parse(sealedBreakKeys([{ ...x, confirmedByRecheck: true }])[0]);
    if (!Array.isArray(parsed) || parsed.length !== 10) return true;
    const next = { category: parsed[0], findingClass: parsed[6], alsoClasses: parsed[8], securityReachableToday: parsed[9] };
    const same = JSON.stringify(next) === JSON.stringify({ category, findingClass, alsoClasses, securityReachableToday: flag });
    return same ? false : decide(next, budget - 1);
  };
  try { return !plainData(f) || decide(f, 4); } catch { return true; }
}
const unsafeList = list => {
  if (!Array.isArray(list) || !plainData(list)) return true; // Closed gate on the container: no own `some`, no holes.
  for (let i = 0; i < list.length; i++) if (isSecurityFinding(list[i])) return true;
  return false;
};

/** Condition (5) on the status's own stored findings (a seat-posted object result, or `storedFindings` carried across a
 * resume). The seal keeps confirmed breaks only, so it cannot answer this. True when any stored finding is security,
 * confirmed or not, or when a present list cannot be read. */
export function statusSecurityFinding(status) {
  try {
    if (!plainData(status)) return true; // Closed gate on the whole stored status.
    const r = status?.result;
    return (r !== null && typeof r === 'object' && r.findings !== undefined && unsafeList(r.findings))
      || (status?.storedFindings !== undefined && unsafeList(status.storedFindings));
  } catch { return true; }
}

/** Condition (5) on ALL stored evidence, before a ruled run's model call and again before its result is published.
 * `rows`: the exact-head red-team seat rows. Inspect every non-ruled row, including failed executions that retain findings.
 * Separately require a completed predecessor. Fails closed: rows unreadable, no completed predecessor, or unreadable findings. */
export function storedRedTeamSecurity(status, rows) {
  try {
    if (!Array.isArray(rows) || !plainData(rows) || statusSecurityFinding(status)) return true;
    const own = rows.filter(r => r?.ruledResult == null);
    return !own.some(completedRedTeamSeat) || own.some(r => unsafeList(r?.findings));
  } catch { return true; }
}

/** Shared release proof for admission and publication. No ruling is result-time evidence.
 * An explicit seal prevents the disposition reader from consulting a different stored head.
 */
export function releasedRuledRedTeamResult({ comments, pr, head, sealed = null, repo, standingRuling, env, setting, operatorRulings } = {}) {
  try {
    if (!Array.isArray(comments) || !sealed || sealed.unreadable || sealed.unsealed || sealed.legacyHold
      || typeof repo !== 'string' || !repo.trim() || standingRuling === undefined) return null;
    if (!plainData(sealed)) return null; // Closed gate on the seal before any spread or method call.
    // The scope cannot distinguish failed edit-history or card-only reads from verified negatives; any cited standing-ruling grant refuses a ruled rerun and leaves the failed check for the operator.
    if (citedGrantHeads(comments).length > 0) return null;
    // The disposition's stored-findings projection masks security. Inspect the
    // stored keys before that comparison, including a publisher scrub fallback.
    const storedBreaks = [...(sealed.breaks ?? []), ...(sealed.posted ?? []), ...sealedBreakKeys(sealed.findings)];
    if (storedBreaks.some(key => {
      const parsed = JSON.parse(key);
      if (!Array.isArray(parsed) || parsed.length !== 10) return true; // Condition (5): a malformed stored key cannot prove "no security".
      const [category, , , , , , findingClass, , alsoClasses, securityReachableToday] = parsed;
      return isSecurityFinding({ category, findingClass, alsoClasses, securityReachableToday });
    })) return null;
    // Condition (5): no security finding allows the run, confirmed or not. The seal above keeps confirmed breaks only.
    if (Array.isArray(sealed.findings) && sealed.findings.some(isSecurityFinding)) return null;
    const hit = redTeamResultCommentForHead(comments, pr, head);
    if (!hit || hit.carriedFrom || !isPublishableRedTeamResult(hit.parsed)) return null;
    const at = Date.parse(commentCreatedAt(hit.comment));
    if (!Number.isFinite(at)) return null;
    if (hit.parsed.findings.some(isSecurityFinding)) return null; // Condition (5): every posted finding, before the confirmed filter.
    const findings = hit.parsed.findings.filter(f => f.confirmed);
    if (!findings.length || findings.some(isSecurityFinding)) return null;
    const id = redTeamResultId(hit.parsed);
    const rulings = operatorRulingsOnLiveResult(comments, pr, head);
    const disposition = readRedTeamDisposition({ comments, pr, head, sealed, repo, standingRuling, env, setting, operatorRulings });
    // A grant posted after the release reopens the cap: a pending extension belongs to automation, as for new rulings.
    if (liveResultGateState(comments, pr, head, repo, standingRuling).reopened) return null;
    if (rulings.resultId !== id || rulings.blocked.size || disposition.held.length || disposition.sendBack.length) return null;
    for (const f of findings) {
      const by = disposition.dispositions.get(f.index)?.by;
      if (!by || by.source !== 'operator' || !['card', 'not-real'].includes(by.kind)
        || parseRedTeamGateMarker(comments[by.at]?.body)?.outcome !== (by.kind === 'card' ? 'operator-card' : 'operator-not-real')
        || !rulings.ruled.get(f.index)?.some(action => ['card', 'advisory'].includes(action))
        || !(Date.parse(commentCreatedAt(comments[by.at])) > at)) return null;
    }
    return { id, at, findings };
  } catch { return null; } // Unknown evidence refuses the sanction; callers retain the failed check.
}

/**
 * RT-RULING-REPUBLISH-CHECK contract: when human card/not-real rulings release every
 * confirmed non-security break of the live publishable result, its failed round may
 * sanction exactly one fresh run on that head. Require finished/ran, a readable seal
 * and an unspent retry. Admission spends the exclusive per-head retry marker before
 * provider work; plan, admission, seat and publication re-prove the bound release.
 * The unchanged gate scores the new result and the normal writer publishes its check.
 * A ruling never clears a newer finding, supplies result-time evidence or posts a check.
 * Unpublished ruled runs never resume. Missing, malformed or ambiguous evidence refuses.
 */
export function ruledRedTeamRerun({ comments, pr, head, status, checkFact, repo, standingRuling, env, setting, operatorRulings } = {}) {
  if (!sealedRedTeamRerunCandidate(status, head) || statusSecurityFinding(status)
    || checkFact?.ok !== false || checkFact.reason !== 'red-team check run failed (failure)') return false;
  return Boolean(releasedRuledRedTeamResult({ comments, pr, head, sealed: sealedFromStatus(status, head), repo, standingRuling, env, setting, operatorRulings }));
}

/** Limit live ruling reads to finished, sealed executions with a possible confirmed break. */
export function sealedRedTeamRerunCandidate(status, head) {
  if (status?.unreadable || status?.head !== head || status?.status !== 'finished'
    || (typeof status.result === 'string' ? status.result : status.result?.status) !== 'ran'
    || ![undefined, 0].includes(status.retryCount)) return false;
  const sealed = sealedFromStatus(status, head);
  return Boolean(sealed && !sealed.unreadable && !sealed.unsealed && !sealed.legacyHold
    && (sealed.breaks?.length > 0 || sealed.findings?.some(f => f?.confirmedByRecheck === true || f?.confirmed === true)));
}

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
