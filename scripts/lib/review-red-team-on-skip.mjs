import { standingRulingScope, readUneditedCommentIds } from '../conveyor/standing-ruling-io.mjs';
/** Recover an owed red-team result on an already-reviewed head through the existing review job. */
import { execFileSync } from 'node:child_process';
import { isDeepStrictEqual } from 'node:util';
import { proveCardOnlyHeadMove } from './card-only-head-move.mjs';
import { mergeOnlyMove, findCarriableVerdict, redTeamResultsToCarry, resolveMergeOnlyCarry, resolveCarryAcrossRebase, mergeOnlyCarryAllowed, mergeOnlyCarryStateRefusal } from './rebase-verdict-carry.mjs';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { assertReviewRunEvidence, readNamedCandidates } from './review-run-index.mjs';
import { listRunIds, readRun, sharedRunsDir } from '../operations/run-store.mjs';
import { assertRunRecord, isValidRunId } from '../operations/run-record.mjs';
import { resolveRunScanSettings } from './stream-filter-runs.mjs';
import { runBacklogOnlyPrep, readBacklogOnlyNetFiles } from './red-team-backlog-only.mjs';
import { defaultGitDirFor } from '../operations/free-scope-io.mjs';
import { createGhProvider } from './review-label-provider.mjs';
import { isUnderTest } from './under-test.mjs';
import { createHash } from 'node:crypto';
import { hostname } from 'node:os';
import { pidIdentity, pidNamespace, pidStartTime } from './pid-alive.mjs';
import { writeJsonAtomic } from './atomic-json-file.mjs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pidExistence, readDrainRedTeamEvidence, readRedTeamStatus, readRecoveryWitness, redTeamStatusDir, withRedTeamStatusClaim,
  readCarriedCheckUnpublished, createCarriedCheckPublisher, markCarriedCheckUnpublished } from './drain-red-team-evidence.mjs';
import { latestRedTeamResultPosition, redTeamForHead, redTeamMarker, parseRedTeamComment, redTeamResultCommentForHead, redTeamResultId, redTeamHoldDecision, isPublishableRedTeamResult } from './red-team-gate.mjs';
import { NO_WAY_IN, redTeamOwedFor, redTeamCardOnly, finishedWholeRedTeamSeat, wholeRedTeamPass, rowsRecordBreak, breakOnAnotherRow } from './review-red-team-policy.mjs';
import { foreignStaleOwnerDead, localPidLive } from './red-team-foreign-host-stale.mjs';
import { readRedTeamCarry } from './red-team-carry-machine.mjs';
import { isRealHead, safeErrorText, settleRedTeamSkip, noWayInStillHolds, boundedNotOwedEvidence, isRedTeamNotOwedCauseCode } from './red-team-skip-outcome.mjs';
import { PreStartDispatchRefusalError } from './main-staleness.mjs';
import { runGhSync } from './gh-throttle.mjs';
import { requestOwner, OWN_REQUESTS_ONLY } from './our-account.mjs';
import { createPolicyClearPublisher, readRedTeamGateSource, readRedTeamRecoveryFact, resolveWeAppId,
  POLICY_CLEAR_HOLD_OWED, createLiveCheckPublisher, publishRedTeamCheckFromLive, postRedTeamPublicationHold } from './red-team-check-run.mjs';
import { redTeamEnqueueHold } from './drain-queue-safety.mjs';
import { parseVerdictCarriedMarker } from './review-verdict-carried-marker.mjs';
import { publishAttention } from '../operations/needs-you-feed.mjs';
import { cascadePolicy } from './policy-cascade.mjs';
import { failedRedTeamRetry, redTeamStatusWithoutRun, completedRedTeamSeat, ruledRedTeamRerun, releasedRuledRedTeamResult, storedRedTeamSecurity } from './red-team-run-result.mjs';

import { redTeamRequired, VERDICTS } from './jury-core.mjs';
import { isLaterVerdictBody, latestAcceptRecord, laterReviewHold } from './accept-carry-forward.mjs';
import { drainRemovalOnlySupersession } from './drain-removal-supersession.mjs';
import { restampRecord, strandedNumberingRecords } from './numbering-carry.mjs';
import { parseClearedHumanProse } from './review-escalation.mjs';
import { isTrustedMarkerAuthor } from './marker-authorship.mjs';
import { syncRedTeamStatusLabels } from './red-team-status-labels.mjs';
import { RED_TEAM_STATUS_LABELS } from './red-team-status-label-meta.mjs';
import { readCompletePrComments } from '../conveyor/pr-comments-complete.mjs';
import { readSealedStatus, sealedFromStatus, sealedStatusPath } from './red-team-sealed-status.mjs';
import { publishStoredRedTeamResult } from './red-team-withheld-publish.mjs';
import { commentCreatedAt } from '../conveyor/round-extension-mark.mjs';
import { RESUME_MAX_ATTEMPTS, readReviewRunEvidence, refusedReferralsAreRuled, findResumableParkedRun } from '../conveyor/review-referral-hold.mjs';

// The shared reader returns reviewRunEvidence projections, not raw run records.
const defaultReadReviewRuns = () => isUnderTest() ? [] : readReviewRunEvidence();

export const staleRunDeadlineMs = (env = process.env) => /^\d+$/.test(env.WE_RED_TEAM_STALE_RUN_MS ?? '')
  && Number.isSafeInteger(Number(env.WE_RED_TEAM_STALE_RUN_MS)) ? Number(env.WE_RED_TEAM_STALE_RUN_MS) : 7_200_000;

// Our own abandonment rewrites the status file and resets the mtime (statusAt) the foreign-record deadline reads. A
// marker bound to this exact writer and evidence keeps the owner's last write from before that rewrite, so the
// dispatched job's admission re-plan applies the same deadline the daemon proved, not a fresh one.
const boundAbandonmentMarker = w => Boolean(w.rawWriter.parsed?.staleAbandoned
  && w.markers.redispatch?.writer === w.rawWriter.sha256 && w.markers.redispatch?.evidence === w.evidenceSha256);
const ownerStatusAt = w => boundAbandonmentMarker(w) ? w.markers.redispatch.ownerStatusAt : w.statusAt;

const pendingAbandonment = w => w.markers.redispatch?.priorWriter === w.rawWriter.sha256
  && w.markers.redispatch?.evidence === w.evidenceSha256
  && typeof w.markers.redispatch?.abandonedAt === 'string';

const TRUSTED_ACCEPT_STATE_REFUSAL = 'trusted-accept pass needs a head with no red-team state';

/** A finished, unspent not-owed writer is effectively absent when its finite
 * statusAt precedes the proven same-head acceptedAt, or its own newest review run
 * applied the accept and the local writer is positively dead. Require
 * now >= acceptedAt, a raw parsed object, empty seats and explicit empty
 * retry/redispatch markers; posted comments, deferrals, retries and abandonment
 * exclude it. Missing/malformed/throwing evidence refuses. This only admits a
 * dispatch, never settlement or removal. Keep rawWriter intact for CAS and restore
 * statusAt on rollback. A non-null loopPayload.trustedAcceptHead excludes a pass's
 * own status regardless of file time, restart or cooldown: at most one completed,
 * non-refunded admission per head while its flagged status remains present.
 */
export function staleNotOwedWitness(w, options = {}) {
  try {
    const { head, acceptedAt, now, probe } = options;
    const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
    if (!isRealHead(head) || !w || w.ok === false || w.head !== head
      || !object(w.rawWriter) || !Object.hasOwn(w.rawWriter, 'parsed')
      || !object(w.rawWriter.parsed) || !Array.isArray(w.seats) || w.seats.length !== 0
      || !object(w.markers) || !Object.hasOwn(w.markers, 'retry') || w.markers.retry !== false
      || !Object.hasOwn(w.markers, 'redispatch') || w.markers.redispatch !== null
      || !Number.isFinite(w.statusAt) || !Number.isFinite(acceptedAt) || !Number.isFinite(now)
      || now < acceptedAt) return false;
    const raw = w.rawWriter.parsed;
    const { priorResult, priorComment } = normalizeRedTeamResult(raw.result);
    const unspent = raw.head === head && raw.status === 'finished' && priorResult === 'not-owed'
      && raw.loopPayload?.trustedAcceptHead == null
      && priorComment !== 'posted' && !raw.result?.deferredByGuard && !raw.result?.deferredByCap
      && (raw.retryCount === undefined || raw.retryCount === 0) && !raw.staleAbandoned;
    if (!unspent) return false;
    if (w.statusAt < acceptedAt) return true; // Preserve the original pre-accept branch, with no probe required.
    if (!probe || typeof raw.loopPayload.runId !== 'string' || !raw.loopPayload.runId
      || w.newest?.id !== raw.loopPayload.runId || w.newest.verdict?.verdict !== VERDICTS.CHANGES
      || !object(w.newest.effects) && !Array.isArray(w.newest.effects)
      || !Array.isArray(raw.loopPayload.applied)) return false;
    const accepts = Object.values(w.newest.effects).filter(effect => effect?.type === 'review.label-swap'
      && effect.payload?.to === 'accepted' && effect.payload.reviewedHead === head
      && effect.status === 'applied' && effect.result?.ok === true);
    if (accepts.length !== 1 || typeof accepts[0].key !== 'string' || !accepts[0].key
      || !raw.loopPayload.applied.includes(accepts[0].key)
      || raw.host === undefined || raw.pidNamespace === undefined
      || raw.host !== probe.host || raw.pidNamespace !== probe.namespace
      || !Number.isInteger(raw.pid) || raw.pid <= 0) return false;
    const alive = probe.isAlive(raw.pid);
    if (alive === false) return true;
    if (alive !== true || typeof raw.pidStart !== 'string' || !raw.pidStart.trim()) return false;
    const start = probe.readPidStart(raw.pid);
    return typeof start === 'string' && start.trim().length > 0 && start !== raw.pidStart;
  } catch { return false; }
}

/** Shared early and in-claim boundary. Incomplete witnesses cannot prove absence. */
export function noRedTeamStateRefusal(w, { acceptedAt, now, probe } = {}) {
  if (staleNotOwedWitness(w, { head: w?.head, acceptedAt, now, probe })) return null;
  return w && w.ok !== false && w.rawWriter && Object.hasOwn(w.rawWriter, 'parsed')
    && w.rawWriter.parsed == null && Array.isArray(w.seats) && w.seats.length === 0
    && w.markers?.retry === false && Object.hasOwn(w.markers, 'redispatch') && w.markers.redispatch == null
    ? null : TRUSTED_ACCEPT_STATE_REFUSAL;
}

/** A failed pass may retain its proof only for the identical, uncarried review.
 * Seat counts and durable retry markers are checked by recovery/admission below.
 */
export function trustedAcceptFailedSource(loopPayload, status, head) {
  const prior = status?.loopPayload;
  if (!isRealHead(head) || status?.head !== head || prior?.trustedAcceptHead !== head
    || loopPayload?.trustedAcceptHead != null && loopPayload.trustedAcceptHead !== head
    || !redTeamOwedFor(prior) || prior.verdict?.verdict !== VERDICTS.CHANGES
    || status.status !== 'finished' || !['failed', 'ran'].includes(normalizeRedTeamResult(status.result).priorResult)
    || normalizeRedTeamResult(status.result).priorComment === 'posted'
    || ![undefined, 0].includes(status.retryCount)) return false;
  const { trustedAcceptHead: _priorFlag, ...original } = prior;
  const { trustedAcceptHead: _currentFlag, ...current } = loopPayload ?? {};
  return isDeepStrictEqual(original, current);
}

const trustedAcceptRetryWitness = w => w?.ok !== false && Array.isArray(w?.seats)
  && w?.markers?.retry === false && Object.hasOwn(w.markers, 'redispatch') && w.markers.redispatch == null
  && trustedAcceptFailedSource(w.newest, w.rawWriter?.parsed, w.head)
  && failedRedTeamRetry(w.rawWriter.parsed, { failedSeatCount: w.seats.filter(r => !finishedWholeRedTeamSeat(r)).length,
    completedRecorded: Boolean(wholeRedTeamPass(w.seats)) });

/** Called after writer CAS, under the status claim and before any write. */
export function assertTrustedAcceptAdmission(fresh, captured, { acceptedAt, now, probe } = {}) {
  const times = { acceptedAt, now, probe };
  if (!(noRedTeamStateRefusal(fresh, times) === null && noRedTeamStateRefusal(captured, times) === null
      || trustedAcceptRetryWitness(fresh) && trustedAcceptRetryWitness(captured))
    || !Object.hasOwn(fresh.rawWriter, 'sha256') || !Object.hasOwn(captured.rawWriter, 'sha256')
    || typeof captured.evidenceSha256 !== 'string'
    || fresh.rawWriter.sha256 !== captured.rawWriter.sha256 || fresh.evidenceSha256 !== captured.evidenceSha256
    || staleNotOwedWitness(captured, { head: captured.head, ...times }) && fresh.statusAt !== captured.statusAt) {
    throw Error(TRUSTED_ACCEPT_STATE_REFUSAL);
  }
}

const RULED_SECURITY_REFUSAL = 'ruled rerun refused: stored evidence holds a security finding or cannot prove none; a new commit ends this hold';

/** The seat's own stored-evidence rule for a ruled rerun, over every row of the head the witness read. */
export const ruledRowsRefuse = (status, witness) => Boolean(witness?.headRows) && storedRedTeamSecurity(status, witness.headRows);

/** Refusals {@link planRedTeamRecovery} reaches only after the owner is proven gone. */
const DEAD_OWNER_REFUSALS = ['stale re-dispatch already spent', 'prior result not resumable', 'prior pass cannot restart'];

/** Pure decision on a raw witness. Probes and time are supplied by the caller. */
export function planRedTeamRecovery(w, { now, probe, deadlineMs, trustedAcceptHead, operatorClearedHead, acceptedAt, comments, checkFact, standingRuling, releaseSetting, operatorRulings, env = process.env, setting = resolveReviewRedTeamOnSkip({ env }).value } = {}) {
  if (trustedAcceptHead != null) {
    const refusal = noRedTeamStateRefusal(w, { acceptedAt, now, probe });
    if (refusal && !(trustedAcceptHead === w?.head && trustedAcceptRetryWitness(w))) return { mode: 'skip', why: refusal };
  }
  if (w?.ok === false) return { mode: 'skip', why: w.reason };
  if (operatorClearedHead != null) {
    // A queued or running writer is judged below by the ownership rules, which refuse a living owner.
    const refusal = ['queued', 'running'].includes(w?.rawWriter?.parsed?.status) ? null
      : clearedPassStateRefusal(w, operatorClearedHead);
    if (refusal ||operatorClearedHead !== w?.head) return { mode: 'skip', why: refusal ?? 'operator-cleared head differs' };
  }
  const raw = staleNotOwedWitness(w, { head: trustedAcceptHead, acceptedAt, now, probe })
    || operatorClearedHead != null && discardedNotOwedWitness(w, operatorClearedHead) ? null : w.rawWriter.parsed;
  let executionPrior = raw;
  const reject = why => ({ rawWriter: w.rawWriter, executionPrior, mode: 'skip', why });
  const provenHead = trustedAcceptHead ?? (trustedAcceptRetryWitness(w) ? w.head : null);
  const newest = withoutOperatorClearedHead(w.newest);
  const payload = isRealHead(operatorClearedHead) && newest ? { ...newest, operatorClearedHead }
    : isRealHead(provenHead) && newest ? { ...newest, trustedAcceptHead: provenHead } : newest;
  if (!redTeamOwedFor(payload) || payload?.carriedFrom || payload?.findings?.read?.netBasis?.rev !== w.head) return reject('newest review does not owe a pass');
  const active = ['queued', 'running'].includes(raw?.status);
  let dead = !active;
  let deathReason = 'age';
  if (active && w.unfinishedReviewException === true) {
    // Bypassing an unfinished-review hold requires observed owner death. Unknown
    // probes never fall back to age, and foreign records need the full stale-run deadline.
    const local = raw.host === probe.host && raw.pidNamespace === probe.namespace;
    const foreign = raw.host && raw.host !== probe.host
      && (raw.pidNamespace == null || raw.pidNamespace === probe.namespace);
    const ownerAt = ownerStatusAt(w);
    if (!local && !(foreign && Number.isFinite(ownerAt) && ownerAt > 0
      && Number.isFinite(now) && now - ownerAt > (deadlineMs ?? staleRunDeadlineMs(env)))) {
      return reject('owner live or age unknown');
    }
    if (!Number.isInteger(raw.pid) || raw.pid <= 0) return reject('owner live or age unknown');
    try {
      const alive = probe.isAlive(raw.pid);
      if (alive === false) {
        dead = true;
        deathReason = probe.deathReason?.(raw.pid) ?? 'gone';
      }
      else if (alive === true) {
        const start = raw.pidStart ? probe.readPidStart?.(raw.pid) : null;
        if (!raw.pidStart || start == null || start === raw.pidStart) return reject('owner live');
        dead = typeof raw.pidStart === 'string' && typeof start === 'string' && start.length > 0 && start !== raw.pidStart;
        if (dead) deathReason = 'start-mismatch';
      }
    } catch { dead = false; }
    if (!dead) return reject('owner live or age unknown');
  } else if (active) {
    dead = false;
    if (raw.host === probe.host && raw.pidNamespace === probe.namespace && Number.isInteger(raw.pid) && raw.pid > 0) {
      try {
        const alive = probe.isAlive(raw.pid);
        if (alive === false) {
          dead = true;
          deathReason = probe.deathReason?.(raw.pid) ?? 'gone';
        }
        else if (alive === true) {
          // An existence probe already proved a live pid. Only a verified birth-time
          // mismatch proves reuse; an unavailable ps probe must never fall back to age.
          let start;
          try { start = raw.pidStart ? probe.readPidStart?.(raw.pid) : null; }
          catch { return reject('owner live; start unreadable'); }
          if (!raw.pidStart || start == null || start === raw.pidStart) return reject('owner live');
          dead = true;
          deathReason = 'start-mismatch';
        }
      } catch { /* Unprobeable owners use the explicit age deadline. */ }
    }
    if (!dead) {
      // A host rename after a crash leaves a record no local pid probe can settle: apply the same stale-record rule the
      // evidence reader uses, so recovery and the reader never disagree. An unprobeable owner stays held.
      try {
        // Our own abandonment rewrites the file and resets the mtime this rule reads, so a foreign-host abandonment whose
        // marker still binds this exact writer AND evidence stays proven dead (it was proven under the claim). It is still
        // probed: a pid that is alive here with its recorded birth time keeps the record held, and a throwing probe holds it.
        const m = w.markers.redispatch;
        const boundAbandonment = Boolean(raw.staleAbandoned && raw.host && raw.host !== probe.host
          && (raw.pidNamespace == null || raw.pidNamespace === probe.namespace) && m?.writer === w.rawWriter.sha256 && m?.evidence === w.evidenceSha256);
        dead = (boundAbandonment && !localPidLive(raw, { isAlive: probe.isAlive, readPidStart: probe.readPidStart ?? (() => null) }))
          || foreignStaleOwnerDead(raw, { host: probe.host, namespace: probe.namespace, statusAt: w.statusAt, now, env, isAlive: probe.isAlive, readPidStart: probe.readPidStart ?? (() => null) });
      } catch { dead = false; }
    }
    if (!dead) {
      const stamp = raw.pidStart;
      const at = Date.parse(/^\w{3}\s+\w{3}\s+\d{1,2}\s+\d{2}:\d{2}:\d{2}\s+\d{4}$/.test(stamp ?? '') ? `${stamp} UTC` : stamp);
      dead = Number.isFinite(at) && now - at > deadlineMs;
    }
    if (!dead) return reject('owner live or age unknown');
  }
  const marker = w.markers.redispatch;
  if (marker != null && (typeof marker !== 'object' || Array.isArray(marker))) return reject('stale re-dispatch marker malformed; inspect stored evidence');
  if (marker && !raw) return reject('stale marker without writer; inspect stored evidence');
  if (raw?.staleAbandoned && (!marker || marker.writer !== w.rawWriter.sha256 || marker.evidence !== w.evidenceSha256)) return reject('abandonment witness changed');
  let refill = false;
  let history;
  // Legacy markers (no abandonments array) stay admissible unless a refill is being decided.
  if (marker && (marker.abandonments !== undefined || active && !raw?.staleAbandoned && !pendingAbandonment(w))) {
    history = marker.abandonments === undefined ? [marker.abandonedAt] : marker.abandonments;
    const validTime = stamp => typeof stamp === 'string' && Number.isFinite(Date.parse(stamp))
      && new Date(Date.parse(stamp)).toISOString() === stamp;
    if (!Number.isFinite(now) || !['writer', 'evidence', 'priorWriter'].every(key =>
      typeof marker[key] === 'string' && /^[a-f0-9]{64}$/.test(marker[key]))
      || !validTime(marker.abandonedAt) || !Array.isArray(history) || !history.length
      || history.at(-1) !== marker.abandonedAt
      || history.some((stamp, index) => !validTime(stamp) || Date.parse(stamp) > now
        || index > 0 && Date.parse(stamp) < Date.parse(history[index - 1]))
      || !Number.isSafeInteger(setting.retryCooldownMin) || setting.retryCooldownMin < 0
      || !Number.isSafeInteger(setting.staleRedispatchDailyCap ?? 3) || (setting.staleRedispatchDailyCap ?? 3) < 1) {
      return reject('stale re-dispatch evidence unreadable; inspect stored evidence');
    }
  }
  if (marker && active && !raw?.staleAbandoned && !pendingAbandonment(w)) {
    const hasFindings = value => value != null && (typeof value !== 'object' || Object.keys(value).length > 0);
    if (raw.result != null || w.seats.some(completedRedTeamSeat)
      || hasFindings(raw.findings) || w.seats.some(seat => hasFindings(seat.findings))) {
      return reject('stale re-dispatch already spent');
    }
    if (history.filter(stamp => now - Date.parse(stamp) < 86_400_000).length >= (setting.staleRedispatchDailyCap ?? 3)) {
      return { ...reject('stale re-dispatch daily cap reached'), escalate: true,
        escalationContext: 'stale red-team recovery exhausted its daily abandonment cap; inspect the writer before retrying' };
    }
    if (now - Date.parse(marker.abandonedAt) < setting.retryCooldownMin * 60_000) return reject('stale re-dispatch cooldown active');
    refill = true;
  }
  if (w.markers.retry === false && ruledRedTeamRerun({ comments, checkFact, pr: w.pr, head: w.head, status: raw, repo: w.repo, standingRuling, env, setting: releaseSetting, operatorRulings })) {
    // Asked of every stored row of the head, before the one retry is spent. Ends with a new commit.
    if (ruledRowsRefuse(raw, w)) return reject(RULED_SECURITY_REFUSAL);
    const ruled = releasedRuledRedTeamResult({ comments, pr: w.pr, head: w.head, sealed: sealedFromStatus(raw, w.head), repo: w.repo, standingRuling, env, setting: releaseSetting, operatorRulings });
    return { rawWriter: w.rawWriter, executionPrior: raw, mode: 'fresh', payload, retry: true, ruledRerun: ruled.id,
      ruledResult: { id: ruled.id, at: ruled.at } };
  }
  const completed = Boolean(wholeRedTeamPass(w.seats));
  const resumable = ['ran', 'resumed'].includes(normalizeRedTeamResult(raw?.result).priorResult);
  const failedSeatCount = w.seats.filter(r => !finishedWholeRedTeamSeat(r)).length;
  if (active && dead) {
    // A running writer can crash after appending its failed seat, before finishing.
    // Queued state cannot establish that an existing seat belongs to this writer.
    const interruptedFailure = raw.status === 'running' && failedSeatCount === 1 && raw.result == null
      && (raw.retryCount === undefined || raw.retryCount === 0);
    executionPrior = completed || resumable ? { ...raw, status: 'finished', result: resumable ? raw.result : 'ran' }
      : interruptedFailure ? { ...raw, status: 'finished', result: 'failed' } : null;
  }
  const retry = failedRedTeamRetry(executionPrior, { failedSeatCount, completedRecorded: completed });
  const priorResult = normalizeRedTeamResult(executionPrior?.result).priorResult;
  const mode = completed ? 'resume' : 'fresh';
  if (mode === 'resume' && (executionPrior?.status !== 'finished' || !['ran', 'resumed'].includes(priorResult)
    || normalizeRedTeamResult(executionPrior.result).priorComment === 'posted')) return reject('prior result not resumable');
  const headRows = w.headRows ?? w.seats;
  if (mode === 'fresh' && rowsRecordBreak(headRows)) return reject('a stored row records a break with no ruling on it');
  if (mode === 'resume' && breakOnAnotherRow(headRows, wholeRedTeamPass(w.seats))) return reject('another row records a break with no ruling on it; this head needs a new commit');
  if (mode === 'fresh' && (w.markers.retry && !retry ||w.seats.length && !retry
    || executionPrior && !retry && !redTeamStatusWithoutRun(executionPrior) && !redTeamSkipMayRestart(executionPrior))) return reject('prior pass cannot restart');
  if (mode === 'fresh' && !retry) executionPrior = null;
  return { rawWriter: w.rawWriter, executionPrior, mode, payload, retry, abandon: active && !raw.staleAbandoned,
    ...(active && dead ? { deathReason } : {}), ...(refill ? { refill: true } : {}) };
}

/** Production probe. Existence is three-valued (pidExistence, shared with the evidence reader): an unknown answer
 *  throws, so it is never read as observed death. Planner call sites catch it; the unfinished-review exception then
 *  holds, while the ordinary branch falls back to its explicit pidStart age rule (reported as `age`, not `gone`). */
export const recoveryProbe = ({ alive = pidExistence, identity = pidIdentity } = {}) => {
  let lastPid, lastReason;
  return { host: hostname(), namespace: pidNamespace(), readPidStart: pidStartTime,
    isAlive: pid => {
      lastPid = pid;
      lastReason = null;
      const exists = alive(pid);
      if (exists === false) {
        lastReason = 'gone';
        return false;
      }
      // Only positive evidence of absence is death: an unknown existence answer holds the owner.
      if (exists !== true) throw Error('pid existence unknown');
      const result = identity(pid);
      lastReason = result?.reason ?? 'unreadable';
      // Unknown ps evidence retains the process that the existence probe found.
      return result?.alive !== false;
    },
    deathReason: pid => pid === lastPid ? lastReason : null,
  };
};

/** Spend one abandonment before spawning. The marker binds raw bytes, rows and newest review, never a plan. */
export function abandonStaleRedTeamRun(key, { readWitness = () => readRecoveryWitness(key), now = Date.now,
  probe = recoveryProbe(), deadlineMs = staleRunDeadlineMs(key.env), writeJson = writeJsonAtomic,
  setting = resolveReviewRedTeamOnSkip({ env: key.env }).value } = {}) {
  const path = join(redTeamStatusDir(key.env), `${encodeURIComponent(key.repo)}-${Number(key.pr)}-${key.head}.json`);
  try {
    return withRedTeamStatusClaim(path, () => {
      const at = now();
      const w = readWitness(), p = planRedTeamRecovery(w, { now: at, probe, deadlineMs, env: key.env, setting,
        operatorClearedHead: key.operatorClearedHead });
      if (p.mode !== 'skip' && w.rawWriter.parsed?.staleAbandoned) return { ok: true };
      if (!p.abandon || p.mode === 'skip' || (w.markers.redispatch && !pendingAbandonment(w) && !p.refill)) return { ok: false };
      const marker = `${path}.stale-redispatch-1`;
      const abandonedAt = p.refill ? new Date(at).toISOString() : w.markers.redispatch?.abandonedAt ?? new Date(at).toISOString();
      const next = { ...w.rawWriter.parsed, staleAbandoned: { at: abandonedAt } };
      // Bind the exact writeJsonAtomic rendering before publishing either file. A crash
      // leaves either the old writer plus this complete intent, or the bound new writer.
      const writer = createHash('sha256').update(`${JSON.stringify(next, null, 2)}\n`).digest('hex');
      if (w.markers.redispatch && !p.refill && w.markers.redispatch.writer !== writer) return { ok: false };
      // ownerStatusAt keeps the owner's last write from before our rewrite (see boundAbandonmentMarker).
      const ownerAt = ownerStatusAt(w);
      if (!w.markers.redispatch || p.refill) writeJson(marker, { writer, evidence: w.evidenceSha256,
        priorWriter: w.rawWriter.sha256, abandonedAt, ...(Number.isFinite(ownerAt) ? { ownerStatusAt: ownerAt } : {}), abandonments: [
          ...(p.refill ? w.markers.redispatch.abandonments ?? [w.markers.redispatch.abandonedAt] : []), abandonedAt] }, { mode: 0o600 });
      writeJson(path, next);
      return { ok: true };
    }, { readPidStart: probe.readPidStart });
  } catch { return { ok: false }; }
}

// review-labels.mjs exports names only. Fail closed for every review hold namespace,
// including future merge holds, rather than maintaining a partial list here.
function conflictsWithPolicyClear(label, { settlesPending = false, settlesReviewPending = false } = {}) {
  const name = typeof label === 'string' ? label : label?.name;
  // A finished not-owed result settles the stale pending status; blocked and review holds still refuse (D-R338).
  if (settlesPending && name === 'red-team:pending') return false;
  // A parked run retains review:pending itself, so once its referrals are ruled it is the resume's own label, not a hold.
  if (settlesReviewPending && name === 'review:pending') return false;
  return typeof name === 'string' && (
    (name.startsWith('review:') && name !== 'review:accepted')
    || name.startsWith('review-status:')
    || (RED_TEAM_STATUS_LABELS.includes(name) && name !== 'red-team:clear')
  );
}

/** The daemon's own referral pause notice (`decideReferralHold`'s need-a-ruling shape, automation author only). Only a
 * caller that has just proven every referral ruled may treat it as settled. A persistence-failure notice (detail
 * paragraph, or the retries-spent lead) is settled only when the caller also proves persistence recovered
 * (`persistRecovered`: the newest run is no longer persistenceFailed); the ledger variant and any look-alike from
 * another author are different holds and stay. PURE. */
const RULING_PAUSE_LEAD = /^review paused: \d+ referrals need a ruling; it resumes on a new push, a ruling, or a send-back(?:\n|$)/;
const PERSIST_EXHAUSTED_LEAD = /^review paused: \d+ referrals could not be persisted and the automatic retries are spent; it resumes on a new push or an operator reply(?:\n|$)/;
const PERSIST_DETAIL = /\n\nReferral persistence (?:failed; the next bounded retry is at [0-9TZ:.-]+\.|retries are exhausted; waiting for a new event\.)\n\n<!-- review-referral-hold: [0-9a-f]+ -->$/;

function isSettledReferralPauseNotice(comment, { persistRecovered = false } = {}) {
  // Same trust set the producer's own dedupe uses (notifyReferralHoldNotice): the daemon sometimes posts under the operator's credential.
  if (!isTrustedMarkerAuthor(comment) || typeof comment?.body !== 'string') return false;
  const body = comment.body.trim();
  // The real notice is `${why}${findings}${detail}\n\n<!-- review-referral-hold: <episode> -->` (notifyReferralHoldNotice):
  // the leading line, an optional "Waiting on your ruling" findings block, then the episode marker. A persistence-failure
  // detail means a persist hold, not a pause for rulings, so it never counts as settled. That detail is the standalone
  // paragraph between the findings block and the marker, so it is matched only there, anchored to the marker:
  // a finding summary (interpolated into the findings block) that merely quotes the phrase is not that detail.
  if (!/\n<!-- review-referral-hold: [0-9a-f]+ -->$/.test(body)) return false;
  // The caller proves persistence is no longer failing (the newest run has none), so a persistence notice is a stale
  // episode from before the retry succeeded: the producer never removes it, and a ruling cannot clear it.
  if (RULING_PAUSE_LEAD.test(body)) return persistRecovered || !PERSIST_DETAIL.test(body);
  return persistRecovered && PERSIST_EXHAUSTED_LEAD.test(body);
}

const preAcceptComment = (review, acceptedAt) => {
  const at = Date.parse(review?.submitted_at ?? review?.submittedAt ?? '');
  return String(review?.state ?? '').toUpperCase() === 'COMMENTED' && Number.isFinite(at) && at < acceptedAt;
};

/** A reviewed-sha marker alone never proves acceptance or supersedes a newer hold. */
function provenAcceptance({ comments, reviews, labels, head }, { ignorePreAcceptComments = false } = {}) {
  if (!isRealHead(head) || !Array.isArray(comments) || comments.some(c => typeof c?.body !== 'string')
    || !Array.isArray(reviews) || !ignorePreAcceptComments && laterReviewHold(reviews) || !Array.isArray(labels)) return null;
  const names = labels.map(label => typeof label === 'string' ? label : label?.name);
  if (names.some(name => typeof name !== 'string' || !name.trim()) || !names.includes('review:accepted')) return null;
  const acceptance = latestAcceptRecord(comments, reviews);
  if (acceptance?.sha !== head || acceptance.laterVerdict || acceptance.laterBodyDerivedHold) return null;
  const body = comments[acceptance.index]?.body;
  if (!/^\s*✅/.test(body) || isLaterVerdictBody(body)) return null;
  const acceptedAt = Date.parse(acceptance.at);
  if (ignorePreAcceptComments && (!Number.isFinite(acceptedAt)
    || laterReviewHold(reviews.filter(review => !preAcceptComment(review, acceptedAt))))) return null;
  if (comments.some((comment, index) => isLaterVerdictBody(comment.body)
    && (index > acceptance.index || Date.parse(comment.createdAt ?? comment.created_at) > acceptedAt))) return null;
  return acceptance;
}

/** Live holds supersede both carried and stored policy-clears. PURE.
 * Without an acceptance record nothing is "later", so any explicit hold comment stands (any author: fail closed).
 */
function publishableClearGuard({ labels, acceptance, comments, reviews, settlesPending = false, settlesReviewPending = false }) {
  if (acceptance?.laterVerdict || acceptance?.laterBodyDerivedHold) {
    return 'later verdict or hold supersedes acceptance';
  }
  if (!acceptance && (!Array.isArray(comments) || comments.some(c => isLaterVerdictBody(c?.body)))) {
    return 'explicit review hold comment prevents full review; inspect the PR thread';
  }
  if (acceptance?.reviewsUnreadable) return 'PR reviews unreadable; inspect formal reviews before policy-clear';
  if (!Array.isArray(labels)) return 'PR labels unreadable';
  if (labels.some(label => conflictsWithPolicyClear(label, { settlesPending, settlesReviewPending }))) {
    return 'conflicting label prevents policy-clear';
  }
  // A trusted marker alone is not acceptance provenance. Use numbering's whole-thread
  // validation, including stale forks, clearance changes and holds hidden by re-dating.
  if (strandedNumberingRecords(comments, reviews).length) {
    return 'invalid acceptance re-stamp; withdraw stranded records before recovery';
  }
  return null;
}

/** A trusted exact-head accept may owe a pass without rewriting the stored changes verdict. PURE. */
export function trustedAcceptProof(input = {}) {
  try {
    const { loopPayload, comments, reviews, labels, head } = input;
    if (!isRealHead(head) || !loopPayload?.verdict || typeof loopPayload.verdict !== 'object'
      || loopPayload.verdict.verdict !== VERDICTS.CHANGES || loopPayload.carriedFrom != null
      || loopPayload.findings?.read?.netBasis?.rev !== head) return null;
    const acceptance = provenAcceptance({ comments, reviews, labels, head }, { ignorePreAcceptComments: true });
    return acceptance !== null && publishableClearGuard({ labels, acceptance, comments, reviews, settlesPending: true }) === null
      ? { acceptedAt: Date.parse(acceptance.at) } : null;
  } catch { return null; } // An unreadable proof leaves the existing hold intact.
}

export function trustedAcceptOwesRedTeam(input = {}) { return trustedAcceptProof(input) !== null; }

/** Drop a clearance flag found on stored evidence: only the review job's own fresh proof may set it. PURE. */
export function withoutOperatorClearedHead(loopPayload) {
  if (!loopPayload || !Object.hasOwn(loopPayload, 'operatorClearedHead')) return loopPayload;
  const { operatorClearedHead: _stored, ...rest } = loopPayload;
  return rest;
}

/** PURE. A proven operator clearance on exactly this head, over a stored review of it, owes one fresh red team
 * whatever its verdict. Card-only and carried heads keep their settlement. The caller
 * separately proves there is no red-team status, seat, seal or running pass for this head. */
export function operatorClearanceOwesRedTeam(input = {}) {
  try {
    const { comments, reviews, labels, pr, head } = input;
    const loopPayload = withoutOperatorClearedHead(input.loopPayload);
    if (!isRealHead(head) || !Object.values(VERDICTS).includes(loopPayload?.verdict?.verdict) || loopPayload.carriedFrom != null
      || loopPayload.findings?.read?.netBasis?.rev !== head || redTeamCardOnly(loopPayload.findings.read)
      || redTeamForHead(comments, pr, head)) return false;
    const acceptance = operatorClearedOn({ comments, reviews, labels, head });
    return acceptance !== null
      && publishableClearGuard({ labels, acceptance, comments, reviews, settlesPending: true }) === null;
  } catch { return false; }
}

/** PURE. The acceptance on this exact head when it is a proven clear-human, else null. Whoever signed it: this
 * only starts a check or keeps a hold, never allows a clear. */
function operatorClearedOn({ comments, reviews, labels, head }) {
  // As for a trusted accept: a COMMENTED review older than the clearance is answered by it. An undated clearance cannot
  // be ordered against a review, so the second call refuses it when any formal hold stands.
  const acceptance = provenAcceptance({ comments, reviews, labels, head })
    ?? provenAcceptance({ comments, reviews, labels, head }, { ignorePreAcceptComments: true });
  const clearance = acceptance && parseClearedHumanProse(comments[acceptance.index]?.body);
  return clearance?.reviewedSha === head ? acceptance : null;
}

/** PURE. The review a clearance is judged on, for planner and job alike: the newest of this head, never what an
 * older red-team status kept. Null when it cannot be read or carries no clear verdict. */
export function clearedNewestReview(witness, head) {
  const review = witness && witness.ok !== false && witness.head === head ? witness.newest : null;
  return Object.values(VERDICTS).includes(review?.verdict?.verdict) && review.findings?.read?.netBasis?.rev === head
    ? review : null;
}

/** PURE. The job's own discard of an early red team, for a review that did not accept: the pass never ran. */
function discardedNotOwedWitness(w, head) {
  const raw = w?.rawWriter?.parsed;
  if (!raw || typeof raw !== 'object' || w.ok === false || w.head !== head || raw.head !== head
    || !Array.isArray(w.seats) || w.seats.length || w.markers?.retry !== false || w.markers.redispatch !== null) return false;
  const { priorResult, priorComment } = normalizeRedTeamResult(raw.result);
  return raw.status === 'finished' && priorResult === 'not-owed' && priorComment !== 'posted'
    && !raw.result?.deferredByGuard && !raw.result?.deferredByCap && (raw.retryCount ?? 0) === 0 && !raw.staleAbandoned
    && raw.loopPayload?.operatorClearedHead == null && raw.loopPayload?.trustedAcceptHead == null
    && sealedFromStatus(raw, head) === null;
}

/** PURE. The cleared pass itself failed to execute, and the one retry every head gets is unspent. */
function clearedRetryWitness(w, head) {
  const raw = w?.rawWriter?.parsed;
  return Boolean(raw) && w.ok !== false && w.head === head && raw.head === head && raw.loopPayload?.operatorClearedHead === head
    && w.markers?.retry === false && w.markers.redispatch === null && Array.isArray(w.seats) && w.seats.length === 1
    && failedRedTeamRetry(raw, { failedSeatCount: w.seats.filter(row => !finishedWholeRedTeamSeat(row)).length,
      completedRecorded: Boolean(wholeRedTeamPass(w.seats)) })
    && sealedFromStatus(raw, head) === null;
}

/** PURE. A finished pass for a cleared head whose result never reached the PR. */
function clearedUnpublished(status, head) {
  const { priorResult, priorComment } = normalizeRedTeamResult(status?.result);
  return status?.status === 'finished' && ['ran', 'resumed'].includes(priorResult) && priorComment !== 'posted'
    && [status.loopPayload?.operatorClearedHead, status.loopPayload?.trustedAcceptHead].includes(head);
}

/** PURE. This head's own pass, to be finished: published, or recovered after its job was marked dead. Recovery still
 * checks the marker and probes the owner, and never re-runs a completed seat. */
function clearedUnfinishedWitness(w, head) {
  const raw = w?.rawWriter?.parsed;
  if (!raw || w.ok === false || w.head !== head || raw.head !== head) return false;
  // Only a completed seat makes recovery choose resume, so publication never starts a second run.
  return raw.staleAbandoned ? ['queued', 'running'].includes(raw.status)
    : clearedUnpublished(raw, head) && Array.isArray(w.seats) && Boolean(wholeRedTeamPass(w.seats));
}

/** PURE. Null when an operator-cleared pass may start or be finished from this stored state. */
export function clearedPassStateRefusal(w, head) {
  return w && (noRedTeamStateRefusal(w) === null || discardedNotOwedWitness(w, head) || clearedRetryWitness(w, head)
    || clearedUnfinishedWitness(w, head)) ? null : 'operator-cleared pass needs a head with no red-team state';
}

/** PURE. Explain only a valid not-owed proof; unreadable evidence retains the existing unnamed hold. */
export function redTeamNotOwedCause(input = {}) {
  try {
    const { loopPayload, comments, reviews, labels, head, noRedTeamState } = input;
    const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
    if (!isRealHead(head) || !Array.isArray(comments) || comments.some(c => typeof c?.body !== 'string')
      || !Array.isArray(labels) || labels.some(label => {
        const name = typeof label === 'string' ? label : record(label) ? label.name : undefined;
        return typeof name !== 'string' || !name.trim();
      }) || typeof noRedTeamState !== 'boolean'
      || (loopPayload != null && !record(loopPayload))
      || (loopPayload?.verdict != null && !record(loopPayload.verdict))) return null;
    const cause = (code, rawEvidence) => {
      const evidence = boundedNotOwedEvidence(rawEvidence);
      return { code, ...(evidence ? { evidence } : {}) };
    };
    if (loopPayload?.verdict == null) return cause('no-stored-review');
    if (loopPayload.verdict.verdict !== VERDICTS.CHANGES) return cause('stored-verdict-not-changes', loopPayload.verdict.verdict);
    if (loopPayload.carriedFrom != null) return cause('stored-carried');
    const basis = loopPayload.findings?.read?.netBasis?.rev;
    if (typeof basis !== 'string' || !basis.trim()) return cause('stored-basis-missing');
    if (basis !== head) return cause('stored-basis-other-head');
    if (!labels.some(label => (typeof label === 'string' ? label : label.name) === 'review:accepted')) return cause('accept-label-missing');
    if (!Array.isArray(reviews)) return cause('accept-not-proven', 'reviews-unreadable');
    const trusted = latestAcceptRecord(comments, reviews);
    const acceptedAt = trusted?.sha === head ? Date.parse(trusted.at) : NaN;
    const heldReviews = Number.isFinite(acceptedAt) ? reviews.filter(review => !preAcceptComment(review, acceptedAt)) : reviews;
    if (laterReviewHold(heldReviews)) return cause('accept-not-proven', 'formal-review-hold');
    const acceptance = provenAcceptance({ comments, reviews, labels, head }, { ignorePreAcceptComments: true });
    if (!acceptance) {
      const record = latestAcceptRecord(comments, reviews);
      const body = comments[record?.index]?.body;
      return cause('accept-not-proven', record?.sha !== head || !/^\s*✅/.test(body) || isLaterVerdictBody(body)
        ? 'no-accept-record-on-head' : 'later-verdict-or-hold');
    }
    const refusal = publishableClearGuard({ labels, acceptance, comments, reviews, settlesPending: true });
    if (refusal) return cause('clear-guard', refusal);
    if (!noRedTeamState) return cause('red-team-state-present');
    return cause('unknown');
  } catch { return null; } // A diagnostic failure cannot loosen or rename an unreadable proof.
}

/** Normalize both persisted production result shapes at the recovery boundary. */
export function normalizeRedTeamResult(result) {
  return {
    priorResult: typeof result === 'string' ? result : result?.status,
    priorComment: typeof result === 'object' ? (result?.comment?.status ?? result?.comment) : undefined,
  };
}

/**
 * Is this finished policy skip waiting for its result comment? Such a skip needs the comment, not a resumed model
 * pass. A card-only skip is judged from the stored status alone. A `no-way-in` skip also reads the live setting and
 * the stored history ({@link noWayInStillHolds}).
 */
export function redTeamSkipNeedsSettlement(status, { env = process.env } = {}) {
  const read = status?.loopPayload?.findings?.read;
  const result = status?.result;
  const noWayIn = result && typeof result === 'object' && result.policy === NO_WAY_IN;
  if (result && typeof result === 'object' && result.policy !== 'card-only' && !noWayIn) return false;
  // Legacy plain-string records carry no policy. With the writer's skipCardOnly=true,
  // a non-empty card-only read and matching pinned head, the producer's card-only
  // branch runs before every other applicable skip reason, so this combination
  // can only be a card-only skip. Never infer that provenance for object results.
  return typeof read?.diffText === 'string' && read.diffText.trim().length > 0
    && isRealHead(status?.head) && read.netBasis?.rev === status.head
    && status?.status === 'finished' && normalizeRedTeamResult(status.result).priorResult === 'skipped'
    // A failed clear is retried only while the setting is still on and no red team has broken this PR since.
    && (noWayIn ? noWayInStillHolds({ repo: status.repo, pr: status.pr, head: status.head, loopPayload: status.loopPayload, env })
      : status.skipCardOnly === true && redTeamCardOnly(status.loopPayload?.findings?.read));
}

/**
 * May a fresh pass replace this stored state? Also for a `no-way-in` skip whose clearance can no longer be posted
 * (setting switched off, a break recorded since): a skip ran no pass, so the head still owes one.
 */
export function redTeamSkipMayRestart(status) {
  const result = status?.result;
  return (status?.status === 'finished' && isRealHead(status.head) && result?.status === 'skipped' && result.policy === NO_WAY_IN
    && !result.deferredByGuard && !result.deferredByCap) || redTeamSkipNeedsSettlement(status);
}

/**
 * May the "not required" result on `from` be carried? The verdict carry's own rule ({@link redTeamResultsToCarry}),
 * and the newest result must still be that "not required" one. IO only through `readUnedited`.
 */
function carriedClearCounts({ comments, repo, pr, from, readUnedited }) {
  let unedited = [];
  try { unedited = readUnedited({ repo, number: pr }); } catch { /* nothing is carried */ }
  const { latest, refused } = redTeamResultsToCarry({ comments, pr, sha: from, unedited });
  return !refused && latest?.parsed.policyClear === true;
}

/** A finished policy skip with no seat can be re-settled after a proven card-only move. PURE. */
export function cardOnlyHeadMoveCandidate(evidence, head) {
  const read = evidence?.loopPayload?.findings?.read;
  return !evidence?.carryConflict && isRealHead(read?.netBasis?.rev) && read.netBasis.rev !== head
    && redTeamCardOnly(read) && redTeamSkipNeedsSettlement(evidence?.status)
    && evidence.status.head === read.netBasis.rev
    && evidence.recorded === false && evidence.seatRecorded === false
    && !evidence.inFlight && !evidence.queued;
}

/** A failed policy comment remains retryable after the carried read has been pinned to this head. */
export function cardOnlySkipSettlementCandidate(evidence, head) {
  const read = evidence?.loopPayload?.findings?.read;
  return !evidence?.carryConflict && isRealHead(head) && read?.netBasis?.rev === head
    && redTeamCardOnly(read) && redTeamSkipNeedsSettlement(evidence?.status)
    && evidence.status.head === head
    && evidence.recorded === false && evidence.seatRecorded === false
    && !evidence.inFlight && !evidence.queued;
}

export function resolveReviewRedTeamOnSkip({ env = process.env, log, readFile = readFileSync,
  toolPath = join(dirname(fileURLToPath(import.meta.url)), '../settings/review-red-team-on-skip.json') } = {}) {
  let tool;
  try { const data = JSON.parse(readFile(toolPath, 'utf8')); tool = { enabled: data.enabled, retryCooldownMin: data.retryCooldownMin, staleRedispatchDailyCap: data.staleRedispatchDailyCap, ciHeldRecordRetryMax: data.ciHeldRecordRetryMax }; } catch { /* lower layers */ }
  const raw = env.WE_REVIEW_RED_TEAM_ON_SKIP;
  const cooldown = env.WE_REVIEW_RED_TEAM_ON_SKIP_RETRY_COOLDOWN_MIN;
  const ciHeldMax = env.WE_REVIEW_RED_TEAM_ON_SKIP_CI_HELD_RECORD_RETRY_MAX;
  const dailyCap = env.WE_REVIEW_RED_TEAM_ON_SKIP_STALE_REDISPATCH_DAILY_CAP;
  return cascadePolicy('reviewRedTeamOnSkip', tool, {
    env, log, standard: { enabled: true, retryCooldownMin: 30, staleRedispatchDailyCap: 3, ciHeldRecordRetryMax: 3 },
    envValues: { ciHeldRecordRetryMax: typeof ciHeldMax === 'string' && /^\d+$/.test(ciHeldMax) ? Number(ciHeldMax) : ciHeldMax || undefined,
      enabled: raw === '0' ? false : raw === '1' ? true : raw || undefined,
      retryCooldownMin: typeof cooldown === 'string' && /^\d+$/.test(cooldown) ? Number(cooldown) : cooldown || undefined,
      staleRedispatchDailyCap: typeof dailyCap === 'string' && /^\d+$/.test(dailyCap) ? Number(dailyCap) : dailyCap || undefined },
    valid: { ciHeldRecordRetryMax: v => Number.isSafeInteger(v) && v >= 0 && v <= 10,
      enabled: v => typeof v === 'boolean', retryCooldownMin: v => Number.isSafeInteger(v) && v >= 0,
      staleRedispatchDailyCap: v => Number.isSafeInteger(v) && v >= 1 },
  });
}

// Complete scans deliberately do not use a newest-run shortcut: an unread row can
// hide a review or an unfinished attempt. At the cap, retain the hold for inspection.
const runsDirectory = env => env.OPERATION_RUNS_DIR?.trim() || sharedRunsDir(env);
const strictListRuns = dir => { statSync(dir); return listRunIds(dir); };
function* reviewRuns({ runsDir, list, read, stat }) {
  const ids = list(runsDir).filter(id => id.startsWith('review-pr-'));
  if (ids.length > 400) throw Error('run scan capped; inspect stored evidence');
  for (const id of ids) {
    const at = stat(join(runsDir, `${id}.json`)).mtimeMs;
    if (!Number.isFinite(at)) throw Error('run metadata unreadable');
    const run = read(id, runsDir);
    assertReviewRunEvidence(run);
    yield { id, run, at };
  }
}

// Keep only summaries, replacing each id's entry when its file identity changes.
const neverReviewedSummaryCache = new Map();

/** Complete named-candidate proof; incomplete calls warm the cache but retain the hold. */
export function headNeverReviewedFromRuns({ repo, pr, head, env = process.env,
  runsDir = runsDirectory(env), list = listRunIds, read = readRun, stat = statSync,
  readdir = readdirSync, scanSettings } = {}) {
  try {
    if (!isRealHead(head)) return false;
    const candidates = readNamedCandidates(runsDir, repo, pr, { list, readdir });
    if (candidates === null) return false;
    const directorySnapshot = candidates => {
      const ids = new Set(candidates.ids);
      const names = readdir(runsDir).sort();
      for (const name of names) {
        if (!name.startsWith('review-') || !name.endsWith('.json') || name.endsWith('.abandoned.json')) continue;
        const id = name.slice(0, -5);
        if (ids.has(id)) continue;
        // Other review operations share the store. Validate their payloads under
        // the same budget/cache before classifying them as unrelated.
        if (!isValidRunId(id) || id.startsWith('review-pr-')) {
          throw Error('review run filename omitted from candidates; inspect stored evidence');
        }
        ids.add(id);
      }
      return { names: JSON.stringify(names), ids: [...ids] };
    };
    const { names: namesBefore, ids } = directorySnapshot(candidates);
    const maxParses = resolveRunScanSettings({ env, ...scanSettings }).value.scan.maxParses;
    const identity = id => {
      const { mtimeMs, ctimeMs, dev, size, ino } = stat(join(runsDir, `${id}.json`));
      if (![mtimeMs, ctimeMs, dev, size, ino].every(Number.isFinite) || dev < 0 || size < 0 || ino < 0) throw Error('run metadata unreadable');
      return JSON.stringify([mtimeMs, ctimeMs, dev, size, ino]);
    };
    let parsed = 0;
    const identities = new Map();
    for (const id of ids) {
      const before = identity(id), key = JSON.stringify([runsDir, id]);
      identities.set(id, before);
      let summary = neverReviewedSummaryCache.get(key);
      if (summary?.identity !== before) {
        if (parsed >= maxParses) return false; // Next tick resumes; operators can inspect or raise runs.scan.maxParses.
        parsed++;
        neverReviewedSummaryCache.delete(key);
        // A failed read holds this scan but must be retried even if metadata stays unchanged.
        const run = read(id, runsDir);
        summary = { identity: before, valid: false };
        try {
          if (!id.startsWith('review-pr-')) {
            assertRunRecord(run);
            if (run.op === 'review-pr' || !run.op.startsWith('review-') || !id.startsWith(`${run.op}-`)) {
              throw Error('unrelated review filename and operation disagree');
            }
          } else assertReviewRunEvidence(run);
          if (run.id !== id) throw Error('review run filename and payload id disagree');
          summary = { ...summary, valid: true, op: run.op, repo: run.input?.repo,
            pr: Number(run.input?.pr), head: run.findings?.read?.netBasis?.rev };
        } catch { /* Invalid evidence is cached only for this exact file identity. */ }
        if (identity(id) !== before) { neverReviewedSummaryCache.delete(key); return false; }
        neverReviewedSummaryCache.set(key, summary);
      }
      if (!summary.valid) return false;
      if (summary.op === 'review-pr' && summary.repo === repo && summary.pr === Number(pr)
        && (!isRealHead(summary.head) || summary.head === head)) return false;
    }
    const after = readNamedCandidates(runsDir, repo, pr, { list, readdir });
    if (after === null || after.snapshot !== candidates.snapshot || directorySnapshot(after).names !== namesBefore) return false;
    for (const [id, before] of identities) {
      if (identity(id) !== before) {
        neverReviewedSummaryCache.delete(JSON.stringify([runsDir, id]));
        return false;
      }
    }
    return true;
  } catch { return false; }
}

const UNFINISHED_REVIEW_CONTEXT = 'review-unfinished: an unfinished review run holds this head; a human must answer or cancel the pending confirmation';

/**
 * PURE: why the stored seal for this head forbids a no-result `not-owed` success check, or null when nothing is stored.
 * Any holding seal (unreadable, unsealed, legacy hold, stored confirmed breaks) is evidence the red team ran, so a
 * "not required" success would contradict it. Comments are deliberately not passed: a posted comment never lifts a
 * stored break here. A seal of an unknown shape is unreadable (fail closed).
 */
export function notOwedSealRefusal(sealed, { pr, head } = {}) {
  if (sealed == null) return null;
  if (typeof sealed !== 'object' || sealed.unreadable) return 'red-team seal unreadable; not-owed check not published';
  const { held, reason } = redTeamHoldDecision({ comments: [], pr, head, sealed });
  return held ? `red-team seal holds (${reason}); not-owed check not published` : null;
}

/**
 * The not-owed refusal over EVERY stored seal source in hand: the seal reader, each status already read, and (when
 * given) a fresh `readStatus` re-read. The status the caller holds carries the same seal (`sealedBreaks`, …) as the
 * seal file, and the two readers are separate: a seal reader that is absent, or that sees nothing, must not let a
 * holding seal on the status through (PR #6787 red team). A status of an unknown shape is unreadable (fail closed).
 */
export function storedSealRefusal({ repo, pr, head, env, readSeal, readStatus, statuses = [] }) {
  const fromReader = notOwedSealRefusal(readSeal?.({ repo, pr, head, env }), { pr, head });
  if (fromReader) return fromReader;
  const all = readStatus ? [...statuses, readStatus({ repo, pr, head, env })] : statuses;
  for (const status of all) {
    if (status == null) continue;
    const sealed = typeof status !== 'object' || status.unreadable === true ? { unreadable: true }
      : sealedFromStatus(status, head);
    const refusal = notOwedSealRefusal(sealed, { pr, head });
    if (refusal) return refusal;
  }
  return null;
}

/**
 * PURE: readers are injected; each refusal produces one decision, including unreadable evidence.
 *
 * @verdicts-partial the planner is not a verdict reducer. It names only `accept` and `prevention-outstanding`: a stored
 *   `accept` (or a judge-accepted `prevention-outstanding`) with a provable accept comment on the live head may settle
 *   a kept `red-team:pending`. Every other stored verdict flows through the evidence and owed-ness checks unchanged,
 *   so a verdict added to the enum needs no branch here.
 */
export function planRedTeamOnSkip({ repo, refusals = [], rawPrs, readEvidence, readStatus, now, env = process.env,
  readSeal = isUnderTest() || isUnderTest(env) ? null : readSealedStatus,
  setting, lastDispatch, readCheckFact, readStandingRuling = standingRulingScope, releaseSetting, operatorRulings, proveMove = () => ({ ok: false }), readCarry = () => null, readWitness, recoveryOptions,
  headNeverReviewed = headNeverReviewedFromRuns, readReviewRuns = defaultReadReviewRuns, readCarriedCheck = () => false,
  proveMergeOnlyMove = () => ({ ok: false }), mergeOnlyCarry, carryAcrossRebase, readUnedited = () => [] }) {
  return refusals.filter(r => r?.kind === 'already-reviewed-head').map(refusal => {
    const pr = Number(refusal.prNumber);
    const rawPr = (rawPrs ?? []).find(p => Number(p?.number) === pr);
    const head = rawPr?.headRefOid ?? null;
    const row = { prNumber: pr, head, action: 'skip' };
    const skip = why => ({ ...row, why });
    // #6606: a verdict carry settles the head with a result but no round, so nothing else republishes its check. While
    // its outbox marker says the check is unconfirmed, a result on head is not settled: republish from live evidence,
    // at most once per retry cooldown. An unreadable marker counts as owed (the publisher re-validates everything).
    // The marker binds only while the head's newest result IS the carried one: a carry whose comment failed (the job
    // fell back to a normal review) or a later round's result leaves a stale marker the round's own writers own.
    const carriedCheckOwed = () => {
      const onHead = redTeamResultCommentForHead(rawPr?.comments, pr, head);
      if (!onHead?.carriedFrom && !POLICY_CARRY_PROSE.test(onHead?.comment?.body ?? '')) return false;
      try { return readCarriedCheck({ repo, pr, head }) !== false; } catch { return true; }
    };
    const pendingEscalation = () => Array.isArray(rawPr?.labels) && rawPr.labels.some(label =>
      (typeof label === 'string' ? label : label?.name) === 'red-team:pending') ? {
        escalate: true,
        escalationContext: 'red-team result already on head but red-team:pending is still set; the drain/job label sync did not settle it',
      } : null;
    const resultOnHead = () => {
      // An owed carried check is the carried-check republisher's: a carried result has no sealed stored status for this
      // head, so the result-check recovery below would refuse it on every tick and the republisher would never run.
      if (carriedCheckOwed()) {
        // A kept red-team:pending label escalates first: the carried-check publisher refuses while it is set, so a
        // retry could never clear it and would only hide the escalation.
        const escalation = pendingEscalation();
        if (escalation) return { ...skip('red-team result already on head'), ...escalation };
        return now - (lastDispatch.get(carriedCheckRetryKey(repo, pr, head)) ?? -Infinity) < setting.retryCooldownMin * 60_000
          ? skip('carried red-team check unconfirmed; retry cooldown active')
          : { ...row, action: 'publish-carried-check', why: 'carried red-team check unconfirmed; republishing from live evidence' };
      }
      if (readCheckFact) {
        const fact = readCheckFact({ repo, pr, headSha: head });
        if (fact?.ok !== true && fact?.reason === 'no red-team check run on head')
          return { ...row, action: 'publish-result', why: 'red-team result on head missing check' };
        // A recovery attempt that died (or failed its clear) after its success left its own hold: only the
        // policy-clear writer clears it, so route the head back to it rather than skip it as settled.
        if (fact?.ok !== true && fact?.reason === POLICY_CLEAR_HOLD_OWED)
          return { ...row, action: 'publish-result', why: 'red-team check success still under its policy-clear hold' };
        if (fact?.ok === false && fact.reason === 'red-team check run failed (failure)') {
          const status = readStatus({ repo, pr, head, env });
          let standingRuling;
          try { standingRuling = readStandingRuling({ repo, pr: { number: pr, headRefOid: head, comments: rawPr.comments } }); }
          catch { return skip('ruled rerun standing ruling unreadable; inspect standing ruling before retrying'); }
          if (ruledRedTeamRerun({ comments: rawPr.comments, pr, head, status, checkFact: fact, repo, standingRuling, env, setting: releaseSetting, operatorRulings })) {
            if (readWitness) {
              let stored = null;
              try { stored = readWitness({ repo, pr, head }); }
              catch { return skip('ruled rerun not started: the stored evidence could not be read; the next pass reads it again'); }
              if (ruledRowsRefuse(status, stored))
                return { ...skip(RULED_SECURITY_REFUSAL), escalate: true, escalationContext: RULED_SECURITY_REFUSAL };
            }
            const ruled = releasedRuledRedTeamResult({ comments: rawPr.comments, pr, head, sealed: sealedFromStatus(status, head), repo, standingRuling, env, setting: releaseSetting, operatorRulings });
            return dispatchDecision({ action: 'dispatch', mode: 'fresh', ruledRerun: ruled.id,
              why: 'operator released the sealed result; one fresh ruled red-team rerun' });
          }
        }
        if (fact?.ok !== true) return skip(fact?.reason ?? 'red-team check evidence unreadable; inspect check history');
      }
      return { ...skip('red-team result already on head'), ...(pendingEscalation() ?? {}) };
    };
    const guardedSkip = why => ({ ...skip(why),
      ...((why === 'conflicting label prevents policy-clear'
        || (why === 'later verdict or hold supersedes acceptance'
          && rawPr.labels?.some(label => (typeof label === 'string' ? label : label?.name) === 'review:accepted'))) ? { escalate: true } : {}) });
    const dispatchDecision = decision => {
      const last = lastDispatch.get(`${repo}#${pr}@${head}`);
      if (last != null && now - last < setting.retryCooldownMin * 60_000) return skip('retry cooldown active');
      return { ...row, ...decision };
    };
    const failedRead = result => {
      if (result.reason === 'review-unfinished') {
        try {
          const runs = readReviewRuns({ repo, pr, head });
          // The live thread goes in, so an operator comment after the saved run began (a request for a fresh look) is
          // never answered by "resume it": it falls through to the guarded paths below (PR #6784). An unreadable thread
          // cannot rule that out, so it never resumes either.
          const resumable = Array.isArray(rawPr?.comments)
            ? findResumableParkedRun({ number: pr, headRefOid: head, comments: rawPr.comments }, runs, { repo, ciHeldRecordRetryMax: setting.ciHeldRecordRetryMax }) : null;
          const matching = resumable && runs.find(r => r.id === resumable.id);
          if (matching?.retryableRecordEffect === true) {
            return dispatchDecision({ action: 'review', why: 'unfinished review has only a retryable pre-write effect; resume it' });
          }
          if (setting.ciHeldRecordRetryMax > 0 && Number.isFinite(matching?.ciHeldRecordRetry?.attempts)
            && matching.ciHeldRecordRetry.attempts <= setting.ciHeldRecordRetryMax
            && Number.isSafeInteger(matching.ciHeldRecordRetry.resumeAttempts) && matching.ciHeldRecordRetry.resumeAttempts >= 0
            && matching.ciHeldRecordRetry.resumeAttempts < RESUME_MAX_ATTEMPTS) {
            return dispatchDecision({ action: 'review', why: 'unfinished review is held only on pending CI at record; resume it (bounded)' });
          }
        } catch { /* Unreadable evidence keeps the human hold. */ }
        let neverReviewed = false;
        try { neverReviewed = headNeverReviewed({ repo, pr, head }) === true; } catch { /* Unknown scan keeps escalation. */ }
        if (neverReviewed) {
          const reviews = Array.isArray(rawPr.reviews) ? rawPr.reviews : null;
          const acceptance = latestAcceptRecord(rawPr.comments, reviews);
          const refusal = publishableClearGuard({ labels: rawPr.labels, acceptance,
            comments: rawPr.comments, reviews, settlesPending: true });
          if (refusal) return guardedSkip(refusal);
          if (reviews === null) return skip('PR reviews unreadable; inspect formal reviews before full review');
          if (laterReviewHold(reviews)) return skip('formal review hold prevents full review; inspect formal reviews');
          // R640: a review is always allowed here; a red team still needs a finished review.
          return dispatchDecision({ action: 'review', why: 'head never reviewed; a review is always allowed' });
        }
        return { ...skip(result.reason), escalate: true, escalationContext: UNFINISHED_REVIEW_CONTEXT };
      }
      return skip(result.reason);
    };
    try {
      if (!setting.enabled) return skip('reviewRedTeamOnSkip.enabled=false');
      if (!isRealHead(head) || (refusal.headSha != null && refusal.headSha !== head)) return skip('live head missing or changed');
      // Unknown comments cannot establish that no result was published.
      if (!Array.isArray(rawPr.comments)) return skip('PR comments unreadable');
      const journal = readCarry({ repo, pr, head });
      if (redTeamForHead(rawPr.comments, pr, head) && (!journal || journal.step === 'done')) return resultOnHead();
      let witness;
      if (readWitness) {
        const w = witness = readWitness({ repo, pr, head });
        if (w?.ok === false) return failedRead(w);
        if (!w?.rawWriter || !Object.hasOwn(w.rawWriter, 'parsed')) return skip('red-team recovery witness unreadable; inspect stored evidence before retrying');
        if (['queued', 'running'].includes(w.rawWriter.parsed?.status) || w.rawWriter.parsed?.staleAbandoned) {
          // The clearance is proven again here: the flag a dead job stored is never trusted.
          const facts = { comments: rawPr.comments, reviews: Array.isArray(rawPr.reviews) ? rawPr.reviews : null,
            labels: rawPr.labels, pr, head };
          const cleared = operatorClearanceOwesRedTeam({ ...facts, loopPayload: clearedNewestReview(w, head) });
          const sealed = cleared && (readSeal?.({ repo, pr, head, env }) ?? null) !== null;
          const operatorClearedHead = cleared && !sealed ? head : undefined;
          const recovery = planRedTeamRecovery(w, { ...recoveryOptions, setting, operatorClearedHead });
          if (recovery.mode !== 'skip') return dispatchDecision({ action: 'dispatch', mode: recovery.mode, staleRecovery: true,
            ...(operatorClearedHead ? { operatorClearedHead } : {}), why: 'dead owner recovery' });
          // An owed pass whose owner is gone and that cannot restart goes to a person, never a silent skip.
          const unowed = recovery.why === 'newest review does not owe a pass'
            && (sealed || trustedAcceptOwesRedTeam({ ...facts, loopPayload: w.newest }));
          // Ask the ownership rule alone, with a stand-in review that owes.
          const ownerGone = () => !/^owner live/.test(planRedTeamRecovery({ ...w, newest: { verdict: { verdict: VERDICTS.ACCEPT },
            findings: { read: { netBasis: { rev: head } } } } }, { ...recoveryOptions, setting }).why ?? '');
          const stuck = DEAD_OWNER_REFUSALS.includes(recovery.why) || unowed && ownerGone();
          return { ...skip(recovery.why), ...(recovery.escalate ? { escalate: true, escalationContext: recovery.escalationContext }
            : stuck ? { escalate: true, escalationContext: 'red-team:pending kept: the pass owner is gone and it cannot restart; needs a human look' } : {}) };
        }
      }
      const evidence = readEvidence({ repo, pr, head });
      if (!evidence || typeof evidence !== 'object' || Array.isArray(evidence)) return skip('red-team evidence unreadable; inspect stored evidence before retrying');
      if (evidence?.ok === false) return failedRead(evidence);
      if (evidence?.carryConflict) return skip('later review supersedes the carry');
      const unfinishedCarry = evidence?.carry && evidence.carry.step !== 'done';
      if (redTeamForHead(rawPr.comments, pr, head) && !unfinishedCarry) return resultOnHead();
      const accepted = Array.isArray(rawPr.labels) && rawPr.labels.some(label => (typeof label === 'string' ? label : label?.name) === 'review:accepted');
      if (evidence?.inFlight || evidence?.queued) return skip('red-team pass in flight');
      // A merge proof cannot supersede recovery refusals, unfinished reviews or work already in progress.
      if (mergeOnlyCarry?.value === 'on' && carryAcrossRebase?.value === 'on' && mergeOnlyCarryAllowed(rawPr)
        && !laterReviewHold(rawPr.reviews) && !unfinishedCarry && (!journal || journal.step === 'done')
        && evidence.inFlight === false && !redTeamForHead(rawPr.comments, pr, head) && !lastDispatch.has(carryOnlyKey(repo, pr, head))) {
        if (!witness) return skip('red-team recovery witness unavailable; inspect stored evidence before carry');
        const accepted = latestAcceptRecord(rawPr.comments, rawPr.reviews);
        if (!mergeOnlyCarryStateRefusal({ witness, evidence, journal, status: readStatus({ repo, pr, head }) })
          && isRealHead(accepted?.sha) && accepted.sha !== head) {
          const move = proveMergeOnlyMove({ fromSha: accepted.sha, toSha: head });
          let unedited = [];
          try { unedited = readUnedited({ repo, number: pr }); } catch { /* unknown edit history: nothing is carried */ }
          const prior = findCarriableVerdict({ comments: rawPr.comments, headSha: head, pr, repo, move, unedited });
          if (move?.ok === true && move.fromSha === accepted.sha && move.toSha === head && prior
            && isPublishableRedTeamResult(parseRedTeamComment(prior.advisoryBody?.replace(redTeamMarker(pr, prior.sha), redTeamMarker(pr, head)))))
            return dispatchDecision({ action: 'review', carryOnly: true, why: `merge-only head move ${prior.sha.slice(0, 12)}→${head.slice(0, 12)}; carry-only job` });
        }
      }
      const reviews = Array.isArray(rawPr.reviews) ? rawPr.reviews : null;
      const acceptance = accepted ? latestAcceptRecord(rawPr.comments, reviews) : null;
      if (acceptance?.sha === head
        && evidence?.inFlight === false && evidence.recorded !== true && evidence.seatRecorded !== true
        && evidence.completedRecorded !== true && readStatus({ repo, pr, head }) == null
        && /^📌 review — acceptance re-stamped after a rebase \(no new review\)/.test(rawPr.comments[acceptance.index]?.body ?? '')) {
        const priorComments = rawPr.comments.slice(0, acceptance.index);
        // Share numbering's trusted provenance parser; comment order alone cannot bind a carry.
        const restamp = restampRecord(rawPr.comments[acceptance.index]);
        // Select the declared source without dropping intervening verdicts or holds.
        const source = restamp ? latestAcceptRecord(priorComments, reviews, { sha: restamp.from }) : null;
        const comment = priorComments.findLast(c => {
          const parsed = parseRedTeamComment(c?.body);
          return parsed?.pr === pr && redTeamForHead([c], pr, parsed.rev);
        });
        const parsed = parseRedTeamComment(comment?.body);
        const result = source && redTeamForHead(rawPr.comments, pr, source.sha);
        // Late results on any revision also supersede the proposed source clear. Read them through the shared record
        // split, so a result carried inside a verdict-carry comment is as late as a direct one.
        const latestResultAt = latestRedTeamResultPosition(rawPr.comments, pr);
        if (restamp?.to === head && source?.sha === restamp.from
          && !source.laterVerdict && !source.laterBodyDerivedHold && source.sha !== head && parsed?.rev === source.sha
          && comment && latestResultAt === rawPr.comments.indexOf(comment) && result && result.findings.length === 0
          // The parser's one canonical policy-clear rule (#6606), the same shape the live check publisher accepts.
          && parsed.policyClear === true
          && carriedClearCounts({ comments: rawPr.comments, repo, pr, from: source.sha, readUnedited })) {
          const context = { labels: rawPr.labels, acceptance, comments: rawPr.comments, reviews };
          const refusal = publishableClearGuard(context);
          if (refusal) return guardedSkip(refusal);
          return { ...row, action: 'carry', from: source.sha, why: 'prior policy-clear across acceptance re-stamp' };
        }
      }
      const movedCardOnly = cardOnlyHeadMoveCandidate(evidence, head)
        && proveMove({ fromSha: evidence.loopPayload.findings.read.netBasis.rev, toSha: head })?.ok === true;
      const status = unfinishedCarry ? evidence.status : readStatus({ repo, pr, head });
      const proof = trustedAcceptProof({ loopPayload: evidence?.loopPayload,
        comments: rawPr.comments, reviews, labels: rawPr.labels, head });
      const matchesStatus = w => w?.repo === repo && Number(w.pr) === pr && w.head === head
        && isDeepStrictEqual(w.rawWriter?.parsed, status);
      let staleNotOwed = false;
      if (proof && readWitness && isDeepStrictEqual(status, evidence.status)
        && evidence.recorded === false && evidence.seatRecorded === false && evidence.completedRecorded !== true
        && evidence.inFlight === false && !evidence.queued) {
        if (!matchesStatus(witness)) witness = readWitness({ repo, pr, head });
        staleNotOwed = matchesStatus(witness) && staleNotOwedWitness(witness, { head, acceptedAt: proof.acceptedAt, now,
          probe: recoveryOptions?.probe });
      }
      // A clearance never stands in for the red team: under one, only a card-only head is cleared or settled here
      // without a result. Judged on the newest review of this head, by the job's rule; unreadable holds.
      let clearHold = false, newestOwes = null;
      if (readWitness && !movedCardOnly && accepted
        && operatorClearedOn({ comments: rawPr.comments, reviews, labels: rawPr.labels, head })) {
        if (!matchesStatus(witness)) witness = readWitness({ repo, pr, head });
        const newest = clearedNewestReview(witness, head);
        clearHold = !newest || !redTeamCardOnly(newest.findings.read);
        if (!unfinishedCarry && operatorClearanceOwesRedTeam({ loopPayload: newest, comments: rawPr.comments, reviews,
          labels: rawPr.labels, pr, head })) newestOwes = newest;
      }
      // The early pass the job threw away is no state for an operator clearance either: it never ran.
      const clearedDiscard = !staleNotOwed && newestOwes !== null && status != null && isDeepStrictEqual(status, evidence.status)
        && evidence.recorded === false && evidence.seatRecorded === false && evidence.completedRecorded !== true
        && evidence.inFlight === false && !evidence.queued
        && matchesStatus(witness) && discardedNotOwedWitness(witness, head);
      const absent = staleNotOwed || clearedDiscard;
      const effStatus = absent ? null : status;
      const effEvidence = absent ? { ...evidence, status: undefined,
        ...(clearedDiscard ? { loopPayload: newestOwes } : {}) } : evidence;
      const pendingCardOnly = cardOnlySkipSettlementCandidate({ ...effEvidence, status: effStatus }, head);
      const noRedTeamState = effStatus == null && effEvidence.status == null && effEvidence.recorded === false
        && effEvidence.seatRecorded === false && effEvidence.completedRecorded !== true && effEvidence.inFlight === false && !effEvidence.queued;
      // One pass per clearance: a head whose status already carries it is never settled here. It is dispatched again
      // only to publish its unpublished result, or for the single retry of a failed execution, while the clearance stands.
      const started = [effStatus, effEvidence].some(source => source?.loopPayload?.operatorClearedHead === head);
      if (started && !(newestOwes !== null && clearedUnpublished(effStatus, head))
        && !(failedRedTeamRetry(effStatus, effEvidence) && operatorClearanceOwesRedTeam({
        loopPayload: effEvidence.loopPayload, comments: rawPr.comments, reviews, labels: rawPr.labels, pr, head }))) {
        return skip('red team for this operator clearance already started on this head; not re-run');
      }
      // A stored seal counts as a result, so it keeps the settlement path and its refusal.
      const clearanceOwed = noRedTeamState && !movedCardOnly && operatorClearanceOwesRedTeam({
        loopPayload: effEvidence.loopPayload, comments: rawPr.comments, reviews, labels: rawPr.labels, pr, head })
        && (readSeal?.({ repo, pr, head, env }) ?? null) === null;
      // Historical COMMENTED reviews are exempt only for a proven stale writer.
      // An absent writer keeps the original formal-review hold.
      const owed = clearanceOwed || redTeamOwedFor(effEvidence?.loopPayload) || (noRedTeamState && (staleNotOwed || !laterReviewHold(reviews)) && trustedAcceptOwesRedTeam({
        loopPayload: effEvidence?.loopPayload, comments: rawPr.comments, reviews, labels: rawPr.labels, head }));
      const verdict = effEvidence?.loopPayload?.verdict?.verdict;
      const finishedNotOwed = [effEvidence?.status, effStatus].every(candidate => candidate?.status === 'finished'
        && normalizeRedTeamResult(candidate.result).priorResult === 'not-owed'
        && !candidate.result?.deferredByGuard && !candidate.result?.deferredByCap);
      // R895: an operator clear-human ceremony is an additional acceptance source, bound to this
      // exact comment/head by the shared parser and the same whole-thread acceptance/hold checks.
      const proven = provenAcceptance({ comments: rawPr.comments, reviews, labels: rawPr.labels, head });
      const clearance = proven && parseClearedHumanProse(rawPr.comments[proven.index]?.body);
      const operatorAccepted = clearance?.actor === 'operator' && clearance.reviewedSha === head;
      const recordedNotOwed = (verdict === VERDICTS.ACCEPT || operatorAccepted) && !owed;
      const keepsPending = Array.isArray(rawPr.labels) && rawPr.labels.some(label =>
        (typeof label === 'string' ? label : label?.name) === 'red-team:pending');
      const acceptedReview = (verdict === VERDICTS.ACCEPT || operatorAccepted) && proven !== null;
      // A judge accept after the round cap leaves prevention-outstanding stored; the trusted accept comment on this head proves it.
      const judgeAccepted = verdict === VERDICTS.PREVENTION_OUTSTANDING
        && provenAcceptance({ comments: rawPr.comments, reviews, labels: rawPr.labels, head }) !== null;
      const provenanceEscalation = keepsPending && !acceptedReview ? { escalate: true,
        escalationContext: 'red-team:pending kept: not-owed review lacks acceptance provenance; needs a human look' } : {};
      const notOwed = (why = 'stored review does not owe a red team') => {
        const cause = keepsPending && !acceptedReview ? redTeamNotOwedCause({ loopPayload: effEvidence?.loopPayload,
          comments: rawPr.comments, reviews, labels: rawPr.labels, head, noRedTeamState }) : null;
        const diagnostic = cause ? { reasonCode: cause.code, ...(cause.evidence ? { reasonEvidence: cause.evidence } : {}) } : {};
        // Review labels independently block merge; thread/formal holds still forbid settlement.
        const acceptance = latestAcceptRecord(rawPr.comments, reviews);
        const hold = reviews === null || laterReviewHold(reviews)
          || (acceptance ? acceptance.laterVerdict || acceptance.laterBodyDerivedHold
            : rawPr.comments.some(comment => isLaterVerdictBody(comment?.body)));
        const refusal = publishableClearGuard({ labels: rawPr.labels, acceptance,
          comments: rawPr.comments, reviews, settlesPending: true });
        const canSettle = !clearHold && !hold && !refusal &&acceptedReview && recordedNotOwed && effEvidence?.loopPayload?.findings?.read?.netBasis?.rev === head
          && effEvidence.inFlight === false && !effEvidence.queued
          && effEvidence.recorded === false && effEvidence.seatRecorded === false;
        const sealRefusal = canSettle
          ? storedSealRefusal({ repo, pr, head, env, readSeal, statuses: [effEvidence?.status, effStatus] }) : null;
        if (sealRefusal) return { ...skip(why), ...provenanceEscalation, ...diagnostic, settleError: sealRefusal };
        return { ...skip(why), ...provenanceEscalation, ...diagnostic, ...(canSettle ? { settle: 'not-owed' } : {}) };
      };
      // A missing live-head review requires the full loop; stale reads cannot authorize a red-team-only pass.
      const storedHead = effEvidence?.loopPayload?.findings?.read?.netBasis?.rev;
      const needsReview = !movedCardOnly && !pendingCardOnly && !unfinishedCarry && accepted
        && (effEvidence?.loopPayload == null || (isRealHead(storedHead) && storedHead !== head))
        && effEvidence?.inFlight === false && !effEvidence.queued
        && effEvidence.recorded === false && effEvidence.seatRecorded === false
        && effEvidence.completedRecorded !== true && effEvidence.cleanRecorded !== true
        && (effEvidence.status == null || (isRealHead(effEvidence.status.head) && effEvidence.status.head !== head))
        && (absent ? effStatus : readStatus({ repo, pr, head })) == null;
      const fullReviewDecision = (why, { referralsRuled = false, drainRemovals = false } = {}) => {
        // R640: pending is a merge hold, and does not prevent the full review.
        // Once every refused referral is ruled, the daemon's own "referrals need a ruling" pause notice (trusted author
        // only) is settled, and the parked run's retained review:pending is the resume's own label. Every other hold stands.
        const guardComments = referralsRuled && Array.isArray(rawPr.comments)
          ? rawPr.comments.filter(comment => !isSettledReferralPauseNotice(comment, { persistRecovered: true })) : rawPr.comments;
        const guardAcceptance = referralsRuled ? (accepted ? latestAcceptRecord(guardComments, reviews) : null) : acceptance;
        const context = { labels: rawPr.labels, acceptance: guardAcceptance, comments: guardComments, reviews,
          settlesPending: true, settlesReviewPending: referralsRuled };
        const refusal = publishableClearGuard(context);
        // Pending ship/working-model v0.1.21 AX: this exception owes only a fresh full review.
        // Failed proofs retain the original row and refusal precedence for this exact input.
        if (drainRemovals && refusal === 'later verdict or hold supersedes acceptance') {
          const removal = drainRemovalOnlySupersession({ comments: rawPr.comments, reviews,
            labels: rawPr.labels, pr, head, now });
          if (!removal.ok) return { ...guardedSkip(refusal), ...(removal.reason === 'cap' ? {
            escalationContext: `repeated stuck-queue removals (${removal.removals} > 3); needs a human look`,
          } : {}) };
          const clean = latestAcceptRecord(removal.comments, reviews);
          if (publishableClearGuard({ ...context, acceptance: clean, comments: rawPr.comments })) return guardedSkip(refusal);
          let neverReviewed = false;
          try { neverReviewed = headNeverReviewed({ repo, pr, head }) === true; } catch { /* Unknown run evidence keeps today's hold. */ }
          if (!neverReviewed) return guardedSkip(refusal);
          return dispatchDecision({ action: 'review',
            why: `${why}; acceptance superseded only by stuck-queue removal(s)`, drainRemovals: removal.removals });
        }
        if (refusal) return guardedSkip(refusal);
        // Formal holds apply even without an acceptance comment. No timestamp
        // floor: a missing acceptance cannot establish that a review was cleared.
        if (reviews === null) return skip('PR reviews unreadable; inspect formal reviews before full review');
        if (laterReviewHold(reviews)) return skip('formal review hold prevents full review; inspect formal reviews');
        return dispatchDecision({ action: 'review', why });
      };
      if (needsReview) return fullReviewDecision('unprovable head move needs a full review', { drainRemovals: true });
      if (verdict === VERDICTS.NEEDS_HUMAN && storedHead === head) {
        let ruled = false;
        try {
          // Only the newest attempt on this head counts: an older ruled run must not mask a newer one that still owes a human.
          const newest = readReviewRuns().filter(run => run?.repo === repo && Number(run.pr) === pr && run.head === head)
            .reduce((best, run) => !best || Number(run.startedAt) > Number(best.startedAt) ? run : best, null);
          // A run still failing to persist is the persistence retry path's, not a ruling resume (and its notices stay holds).
          ruled = newest != null && newest.persistenceFailed === false
            && refusedReferralsAreRuled({ ...rawPr, number: pr }, newest, { repo });
        } catch { /* Unknown run evidence preserves the existing not-owed decision. */ }
        if (ruled) return fullReviewDecision('stored review needs-human only on referrals now ruled; resume the parked run',
          { referralsRuled: true });
      }
      if (!movedCardOnly && !pendingCardOnly && (!owed || accepted || finishedNotOwed)) {
        if (effEvidence?.inFlight || effEvidence?.queued) return skip('red-team pass in flight');
        if (effEvidence?.loopPayload?.findings?.read?.netBasis?.rev === head
          && accepted
          // A trusted-accept pass the runner answered not-owed went to a person; the stored review never clears it.
          && effEvidence.status?.loopPayload?.trustedAcceptHead !== head
          && (() => {
            const effStatus = absent ? null : readStatus({ repo, pr, head });
            // An accepting review with no status still owes its normal pass.
            // Both the selected evidence and the live status must permit clearing:
            // a raw reread must not resurrect a status discarded for a newer acceptance.
            return (effStatus == null && !owed) || (effEvidence.seatRecorded === false
              && [effEvidence.status, effStatus].every(candidate => candidate?.status === 'finished'
                && normalizeRedTeamResult(candidate.result).priorResult === 'not-owed'
                && !candidate.result?.deferredByGuard && !candidate.result?.deferredByCap));
          })()
          // The stored verdict may predate the acceptance (a round-budget accept leaves `changes` behind);
          // a finished not-owed status on this accepted head settles as policy-clear (R100/R338).
          && (redTeamRequired(effEvidence.loopPayload?.verdict?.verdict)
            // A judge/round-budget accept (provable accept comment on this head) leaves prevention-outstanding stored.
            // A red-team-only job returns not-owed for it WITHOUT writing a status, so dispatching one would only
            // re-run that no-op each cooldown; with no red-team state at all, settle the kept pending label here.
            || (keepsPending && judgeAccepted && effEvidence.status == null && effStatus == null)
            || [effEvidence.status, effStatus].every(candidate => candidate?.status === 'finished'
              && normalizeRedTeamResult(candidate.result).priorResult === 'not-owed'))
          && effEvidence.recorded !== true && effEvidence.seatRecorded !== true) {
          if (acceptance?.sha !== head) return notOwed();
          const context = { labels: rawPr.labels, acceptance, comments: rawPr.comments, reviews, settlesPending: true };
          const refusal = publishableClearGuard(context);
          if (refusal) return { ...guardedSkip(refusal), ...provenanceEscalation };
          if (keepsPending && !acceptedReview && !judgeAccepted) return notOwed();
          if (clearHold) return skip('operator clearance stands on a newest review that does not allow a clear; keeping hold');
          return { ...row, action: 'clear', why: 'not owed (stored review)' };
        }
        if (!owed || finishedNotOwed) return notOwed();
      }
      if (!movedCardOnly && effEvidence.loopPayload?.findings?.read?.netBasis?.rev !== head) return skip('stored review does not match live head');
      if (effEvidence.inFlight || effEvidence.queued) return skip('red-team pass in flight');
      const { priorResult: prior, priorComment: comment } = normalizeRedTeamResult(effStatus?.result);
      const completedSeat = effEvidence.completedRecorded === true || effEvidence.cleanRecorded === true;
      // A null completion alone is unknown. Only the recovery reader's normalization
      // of an originally queued writer can make it a never-started placeholder.
      const placeholder = redTeamStatusWithoutRun(effStatus, { originalStatus: effEvidence.status });
      let mode;
      if (movedCardOnly && (effStatus != null || effEvidence.completedRecorded === true)) return skip('live head already has red-team state');
      if (comment === 'posted') return skip('result posted; comment not visible yet');
      // Only one explicitly failed seat permits a fresh retry. Successful execution
      // can resume effects even when its verdict contains confirmed breaks.
      if (movedCardOnly || failedRedTeamRetry(effStatus, effEvidence)) mode = 'fresh';
      else if (effStatus?.status === 'finished' && (['ran', 'resumed'].includes(prior) || effStatus.result === 'resumed')
        && (completedSeat || (!placeholder && typeof effStatus.result === 'object'
          && effEvidence.recorded === true && effEvidence.completedRecorded !== false))) {
        mode = 'resume';
      } else if (redTeamSkipMayRestart(effStatus)) mode = 'fresh';
      else if (placeholder && (effEvidence.seatRecorded === false
        || (effEvidence.seatRecorded === undefined && effEvidence.recorded === false))) mode = 'fresh';
      else if (effStatus == null && effEvidence.recorded === false) mode = 'fresh';
      else return skip(`prior result ${typeof prior === 'string' ? prior : 'unknown'} (status ${effStatus?.status ?? 'missing'}); not re-run`);
      // A started clearance pass is only published or retried here, never run a second time.
      if (started && mode === 'fresh' && !failedRedTeamRetry(effStatus, effEvidence)) {
        return skip('red team for this operator clearance already started on this head; not re-run');
      }
      // Even a policy-settlement fallback must not turn a spent retry into fresh provider work.
      if (mode === 'fresh' && effStatus?.retryCount >= 1) return skip('red-team retry already spent; inspect stored evidence');
      return dispatchDecision({ action: 'dispatch', mode, why: mode === 'resume' ? 'recorded pass needs its result comment/effects'
        : clearanceOwed ? 'operator clearance on this head owes a fresh red team' : 'head never had a red-team pass' });
    } catch { return skip('red-team evidence unreadable; inspect stored evidence before retrying'); }
  });
}

const lastDispatch = new Map();
const carryOnlyKey = (repo, pr, head) => `carry-only:${repo}#${pr}@${head}`;
const notedNotOwedCauses = new Set(); // Process lifetime; persisted publication receipts independently dedupe restarts.
/** Cooldown key of a carried-check republish, separate from a round dispatch's key on the same head. */
const carriedCheckRetryKey = (repo, pr, head) => `${repo}#${pr}@${head}#carried-check`;
export const CARRIED_CHECK_ESCALATION = 'carried red-team check not confirmed after retry; operator must inspect the head\'s check history';
const safeLine = value => String(value).replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ').slice(0, 600);

/** Complete review evidence: at most ten requests and one MiB, never a truncated success. */
export function readCompletePrReviews({ repo, pr, env = process.env, exec = runGhSync } = {}) {
  if (exec === runGhSync && (isUnderTest() || isUnderTest(env))) return undefined;
  if (!/^[a-z0-9_.-]+\/[a-z0-9_.-]+$/i.test(repo ?? '') || !Number.isSafeInteger(Number(pr)) || Number(pr) <= 0) {
    throw Error('PR reviews identity unreadable; inspect complete reviews');
  }
  const reviews = [];
  let bytes = 0;
  for (let page = 1; page <= 10; page++) {
    const text = exec(['api', `repos/${repo}/pulls/${Number(pr)}/reviews?per_page=100&page=${page}`],
      { env, encoding: 'utf8', timeout: 60_000, maxBuffer: 1024 * 1024 });
    if (typeof text !== 'string' || (bytes += Buffer.byteLength(text, 'utf8')) > 1024 * 1024) {
      throw Error('PR reviews size cap exceeded; inspect complete reviews');
    }
    let rows;
    try { rows = JSON.parse(text); }
    catch { throw Error('PR reviews JSON unreadable; inspect complete reviews'); }
    if (!Array.isArray(rows) || rows.length > 100) throw Error('PR reviews page unreadable; inspect complete reviews');
    reviews.push(...rows);
    if (rows.length < 100) return reviews;
  }
  throw Error('PR reviews page cap reached; inspect complete reviews');
}

function holdGuardedProvider(provider, head) {
  const refuse = state => {
    if (state?.headRefOid !== head) throw Error('head moved before settlement; label unchanged');
    const names = Array.isArray(state?.labels) ? state.labels.map(label => (typeof label === 'string' ? label : label?.name)) : null;
    if (!names || names.some(name => typeof name !== 'string' || !name)
      || !names.includes('review:accepted')
      || names.some(name => conflictsWithPolicyClear(name, { settlesPending: true }))) {
      throw Error('hold label appeared before settlement; label unchanged');
    }
  };
  return { ...provider,
    readPrState: (repo, pr) => { const state = provider.readPrState(repo, pr); refuse(state); return state; },
    setLabels: (repo, pr, change) => { refuse(provider.readPrState(repo, pr)); return provider.setLabels(repo, pr, change); } };
}

/** Re-read the live head and labels before removing a stale pending status. */
export function settlePendingFor({ provider, env = process.env } = {}) {
  return ({ repo, pr, head }) => {
    if (!provider && (isUnderTest() || isUnderTest(env))) return;
    const labels = provider ?? createGhProvider({ exec: (args, options) => runGhSync(args,
      { ...options, env, encoding: 'utf8', timeout: 60_000 }) });
    const live = labels.readPrState(repo, pr);
    if (!isRealHead(head) || live?.headRefOid !== head) return { skipped: 'head-moved' };
    if (!Array.isArray(live.labels)) throw Error('PR labels unreadable');
    const names = live.labels.map(label => typeof label === 'string' ? label : label?.name);
    if (names.some(name => typeof name !== 'string')) throw Error('PR labels unreadable');
    if (!names.includes('red-team:pending') || names.includes('red-team:blocked')) return;
    return labels.setLabels(repo, pr, { remove: ['red-team:pending'] });
  };
}

/**
 * Recovery settles, labels and dispatches, so it sees only our own requests. The owner is the reader's stamp on the
 * row, else what the row's own facts say. Another request, or one whose owner was not read, is dropped from the rows
 * and the refusals, with one line for a person; the next pass reads again. Nothing dropped: the inputs are returned as
 * they are.
 */
export function ownRequestsOnly({ repo, plan, rawPrs, log = () => {} }) {
  if (!Array.isArray(rawPrs)) return { plan, rawPrs };
  const held = new Map();
  for (const pr of rawPrs) {
    const owner = pr?.requestOwner ?? requestOwner(pr);
    if (owner !== 'ours') held.set(Number(pr?.number), { owner, pr });
  }
  if (!held.size) return { plan, rawPrs };
  for (const [number, { owner, pr }] of held) {
    const pending = (Array.isArray(pr?.labels) ? pr.labels : []).some(l => (typeof l === 'string' ? l : l?.name) === 'red-team:pending');
    if (pending || (plan?.refusals ?? []).some(r => r?.kind === 'already-reviewed-head' && Number(r.prNumber) === number)) {
      log(`review-daemon: ${repo}#${number} red-team recovery not run — ${owner === 'unknown' ? 'whose request this is could not be read' : OWN_REQUESTS_ONLY}`);
    }
  }
  return { rawPrs: rawPrs.filter(pr => !held.has(Number(pr?.number))),
    plan: plan && { ...plan, refusals: (plan.refusals ?? []).filter(r => !held.has(Number(r?.prNumber))) } };
}

const hasReviewCapacity = capacity => capacity?.lanes > 0
  && (!capacity.budget || capacity.budget.left > 0)
  && (capacity.remainingStarts == null || capacity.remainingStarts > 0);

const POLICY_CARRY_PROSE = /^Red team not required on this head: prior policy-clear carried from ([0-9a-f]{8}) /m;
const POLICY_CARRY_HOLD = 'live red-team check not clear: policy-clear carry awaiting its result comment';

/** Why a carried result on `head` no longer stands on its source, or null. Read before and after each publication. */
function carrySourceHold({ comments, repo, pr, head, readUnedited }) {
  const hit = redTeamResultCommentForHead(comments, pr, head);
  // The posted comment itself: a carried record's own `comment` holds only the result part.
  const posted = hit ? comments[hit.commentIndex] : null;
  const body = posted?.body?.replace(/\r\n/g, '\n');
  if (!body) return null;
  const from = hit.carriedFrom;
  const policyFrom = POLICY_CARRY_PROSE.exec(body)?.[1];
  if (!from && !policyFrom) return null;
  const hold = why => `carried result no longer stands on its source (${why}); a new commit ends this hold`;
  const results = comments.map((c, at) => ({ c, at, parsed: isTrustedMarkerAuthor(c) ? parseRedTeamComment(c.body) : null }))
    .filter(x => x.c !== posted && x.parsed?.pr === Number(pr));
  // Each other comment is read by the shared record reader as well, which also sees a result inside a carry comment.
  // The same result carried twice is no other result.
  const differs = c => {
    const other = c === posted ? null : redTeamResultCommentForHead([c], pr, head);
    return Boolean(other) && redTeamResultId(other.parsed) !== redTeamResultId(hit.parsed);
  };
  if (results.some(x => x.parsed.rev === head) || comments.some(differs)) return hold('another result on this head');
  // An ordinary envelope names the immediate source; copied policy prose may name an older ancestor.
  if (!from && policyFrom) {
    const source = results.filter(x => x.parsed.rev.startsWith(policyFrom)).at(-1);
    if (!source) return hold('source result missing');
    // Match the planner's record split: enveloped results are as late as direct ones, excluding this carry itself.
    if (latestRedTeamResultPosition(comments.slice(source.at + 1).filter(c => c !== posted), pr) >= 0) return hold('a later result');
    return carriedClearCounts({ comments, repo, pr, from: source.parsed.rev, readUnedited }) ? null : hold('source no longer counts');
  }
  if (!results.some(x => x.parsed.rev === from) && !comments.some(c => parseVerdictCarriedMarker(c?.body)?.toSha === from)) return hold('source result missing');
  const { latest, refused } = redTeamResultsToCarry({ comments: comments.filter(c => c !== posted), pr, sha: from,
    unedited: readUnedited({ repo, number: pr }) });
  const marker = body.indexOf(redTeamMarker(pr, head));
  if (refused || !latest || marker < 0) return hold('source edited, uncounted or broken');
  return body.slice(marker).trim() === latest.body.replace(redTeamMarker(pr, from), redTeamMarker(pr, head)).replace(/\r\n/g, '\n').trim()
    ? null : hold('source result changed');
}

/** The one carried-check publisher (#6606) of the review job and the recovery pass, with the source check inside the
 * live publisher's own before-and-after inspection. */
export const sourceCheckedPublisher = ({ env = process.env, run = runGhSync,
  readUnedited = key => readUneditedCommentIds(key, { gh: args => run(args, { env, encoding: 'utf8', timeout: 60_000 }) }) } = {}) =>
  createCarriedCheckPublisher({ env, run, writer: createLiveCheckPublisher({ env, run,
    publish: args => publishRedTeamCheckFromLive({ ...args,
      holdFn: input => carrySourceHold({ ...input, readUnedited }) ?? redTeamEnqueueHold(input) }) }) });

/** The recovery pass's production carried-check republisher: the shared publisher bound to this repo. */
export const carriedCheckPublisher = ({ repo, env = process.env, run = runGhSync }) => {
  const publish = sourceCheckedPublisher({ env, run });
  return ({ pr, headSha }) => publish({ repo, pr, headSha });
};

/** Bounded recovery, sharing lane, live-review and host start capacity. Errors never abort the daemon tick.
 * `capacity.remainingStarts` caps starts after ordinary dispatches; `capacity.take()` consumes one shared
 * host start on success or an unknown outcome. Both are optional for standalone callers.
 */
export function runRedTeamOnSkip({ repo, plan: listedPlan, rawPrs: listedPrs, capacity, dispatch, log = () => {}, dryRun = false,
  env = process.env, setting,
  readEvidence = readDrainRedTeamEvidence, readStatus = readRedTeamStatus,
  readCarry = key => readRedTeamCarry({ ...key, env }),
  readReviewRuns = isUnderTest() || isUnderTest(env) ? () => [] : readReviewRunEvidence,
  readReviews, readCompleteReviews,
  // Test defaults use the supplied fixture without external IO. Race tests inject live readers.
  provider = isUnderTest() || isUnderTest(env) ? {
    readPrState: (_repo, pr) => listedPrs?.find(raw => Number(raw.number) === Number(pr)),
    setLabels: () => {}, ensureLabel: () => {},
  } : createGhProvider({ exec: (args, options) => runGhSync(args,
    { ...options, env, encoding: 'utf8', timeout: 60_000 }) }),
  readComments = ({ repo, pr }) => isUnderTest() || isUnderTest(env)
    ? listedPrs?.find(raw => Number(raw.number) === Number(pr))?.comments
    : readCompletePrComments(Number(pr), { repo,
      exec: (_file, args, options) => runGhSync(args, { ...options, env }) }),
  readHeadFiles = key => isUnderTest() || isUnderTest(env)
    ? listedPrs?.find(raw => Number(raw.number) === Number(key.number))?.netFiles
    : readBacklogOnlyNetFiles(key),
  exec = execFileSync, cwd = process.cwd(), mainRef = 'origin/main',
  proveMove = move => proveCardOnlyHeadMove({ ...move, exec, cwd, mainRef }),
  proveMergeOnlyMove = move => mergeOnlyMove({ ...move, exec: (file, args, options) => {
    const targetCwd = defaultGitDirFor(repo, { env });
    if (!targetCwd) throw Error('merge-only target repository checkout unavailable');
    return exec(file, args, { ...options, cwd: targetCwd, env });
  } }),
  mergeOnlyCarry, carryAcrossRebase,
  readUnedited = isUnderTest() || isUnderTest(env)
    ? ({ number }) => (listedPrs?.find(raw => Number(raw.number) === Number(number))?.comments ?? []).filter(c => c?.lastEditedAt === null).map(c => c.id)
    : key => readUneditedCommentIds(key, { gh: args => runGhSync(args, { env, encoding: 'utf8', timeout: 60_000 }) }),
  readWitness =readEvidence === readDrainRedTeamEvidence && readStatus === readRedTeamStatus
    ? key => readRecoveryWitness({ ...key, env }) : null,
  headNeverReviewed = key => headNeverReviewedFromRuns({ ...key, env }),
  settlePending = settlePendingFor({ provider, env }),
  escalate = ({ repo, pr, head, why, cause }) => {
    if (isUnderTest() || isUnderTest(env)) return;
    let error;
    const result = settleRedTeamSkip({ repo, pr, head, redTeam: { status: 'skipped', reason: why, ...(cause ? { cause } : {}) },
      io: { env, publishNeedsYou: publishAttention, log: message => { error = safeErrorText(message); } } });
    if (error) throw Error(error);
    return result;
  },
  abandon = key => abandonStaleRedTeamRun({ ...key, env }),
  now = Date.now, lastDispatch: history = lastDispatch, preferLane, settle = settleRedTeamSkip, syncLabels = syncRedTeamStatusLabels,
  publishCheck = null,
  // #6606: the carried-check outbox and its republisher. Test runs need explicit IO for both, as for publishCheck.
  readCarriedCheck = isUnderTest() || isUnderTest(env) ? () => false : key => readCarriedCheckUnpublished({ ...key, env }),
  // The shared writer resolves the App id from the setting (the daemon never sets WE_APP_ID) and lets the writer env win.
  publishCarriedCheck = isUnderTest() || isUnderTest(env) ? null : carriedCheckPublisher({ repo, env }),
  // A policy-clear carry writes a check and a comment. This hold spans both; only publishCarriedCheck, which reads
  // source and head again, releases it. The outbox marker makes a later pass retry that release.
  holdPolicyCarry = isUnderTest() || isUnderTest(env) ? null : key => {
    markCarriedCheckUnpublished({ ...key, env, remoteHold: true });
    const held = postRedTeamPublicationHold({ repo: key.repo, pr: key.pr, headSha: key.head, held: true,
      reason: POLICY_CARRY_HOLD, env });
    if (held.ok !== true) throw Error(held.reason);
  },
  readSeal = isUnderTest() || isUnderTest(env) ? null : readSealedStatus,
  sealStored = isUnderTest() || isUnderTest(env) ? null : publishStoredRedTeamResult,
  isLegacyRan = isUnderTest() || isUnderTest(env) ? null : key => {
    try { return JSON.parse(readFileSync(sealedStatusPath(key, key.env), 'utf8'))?.result === 'ran'; }
    catch { return false; }
  },
  readCheckFact = isUnderTest() || isUnderTest(env) ? null : args => {
    const app = resolveWeAppId({ env });
    // The recovery fact also reports a policy-clear success its own hold still covers (POLICY_CLEAR_HOLD_OWED).
    return app.ok ? readRedTeamRecoveryFact({ ...args, appId: app.appId,
      gh: (args, options) => runGhSync(args, { ...options, env }) }) : app;
  } } = {}) {
  const rows = [], dispatched = [], notStarted = [];
  // PR #6535: a policy-clear settlement here runs no round, so it publishes the head's red-team check itself, BEFORE
  // its result comment. A failed check post throws, so no comment is posted and the next pass retries the row.
  // Under `redTeamGate.source=drain-scan` (the rollback) no gate reads the check, so the post is best-effort there: it is
  // still attempted (as round writers publish in every mode), so a head settled during a rollback is not stranded
  // once the source switches back, but a failure does not block the settlement. Test runs need explicit IO for this
  // channel, as recordRedTeamStatus does.
  // The App id comes from the shared resolver (the `redTeamGate.appId` setting, WE_APP_ID env as its top layer: the
  // daemon never sets the env), and the writes run as that App, never this daemon's reviewer role (#6535, R907).
  const publisher = publishCheck ?? (isUnderTest() || isUnderTest(env) ? null : createPolicyClearPublisher({ env }));
  const publishPolicyClearCheck = (pr, head, resultComments) => {
    if (!publisher) return;
    let posted;
    try { posted = publisher({ repo, pr, headSha: head, ...(resultComments !== undefined ? { resultComments } : {}) }); }
    catch (error) { posted = { ok: false, reason: safeErrorText(error) }; }
    if (posted?.ok === true) return;
    // `detail` names a superseding post that did not land (the one fail-open case), so the log never hides it.
    const reason = `red-team check not published: ${posted?.reason ?? 'unknown error'}${posted?.detail ? ` (${posted.detail})` : ''}`;
    if (readRedTeamGateSource({ env }).value.source !== 'drain-scan') throw Error(reason);
    note(`review-daemon: ${repo}#${pr} ${reason} (redTeamGate.source=drain-scan: settlement continues)`);
  };
  const note = line => { try { log(safeLine(line)); } catch { /* diagnostic only */ } };
  try {
    const { plan, rawPrs } = ownRequestsOnly({ repo, plan: listedPlan, rawPrs: listedPrs, log: note });
    const at = now();
    const resolved = setting ?? resolveReviewRedTeamOnSkip({ env, log: note }).value;
    const mergeCarry = mergeOnlyCarry ?? resolveMergeOnlyCarry({ env }), rebaseCarry = carryAcrossRebase ?? resolveCarryAcrossRebase({ env });
    note(`review-daemon: mergeOnlyCarry=${mergeCarry.value} (${mergeCarry.source}); carryAcrossRebase=${rebaseCarry.value} (${rebaseCarry.source})`);
    const refusals = plan?.refusals ?? [];
    // Reconcile rows omit formal reviews. Read recovery candidates, including unaccepted not-owed heads,
    // once per PR, without mutating the daemon's shared snapshot. Failed/oversized
    // reads stay unknown: the planner requires operator inspection before clearing.
    const reviewReader = readReviews ?? (({ repo, pr }) => JSON.parse(runGhSync([
      'pr', 'view', String(pr), '--repo', repo, '--json', 'reviews',
    ], { env, encoding: 'utf8', timeout: 60_000, maxBuffer: 1024 * 1024 })).reviews);
    const reviewsByPr = new Map();
    const planningPrs = (rawPrs ?? []).map(rawPr => {
      const pr = Number(rawPr?.number), head = rawPr?.headRefOid;
      if (!resolved.enabled || Array.isArray(rawPr?.reviews) || !isRealHead(head)
        || !refusals.some(r => r?.kind === 'already-reviewed-head' && Number(r.prNumber) === pr
          && (r.headSha == null || r.headSha === head))
        || !Array.isArray(rawPr.comments) || redTeamForHead(rawPr.comments, pr, head)
        || !Array.isArray(rawPr.labels) || !rawPr.labels.some(label =>
          // review:pending is the parked run's own retained label: a ruled referral-blocked review resumes through
          // fullReviewDecision, which needs the formal reviews even when no accept or red-team label is present.
          ['review:accepted', 'red-team:pending', 'review:pending'].includes(typeof label === 'string' ? label : label?.name))) return rawPr;
      if (reviewsByPr.has(pr)) return { ...rawPr, reviews: reviewsByPr.get(pr) };
      let reviews;
      try {
        const result = reviewReader({ repo, pr });
        if (Array.isArray(result)) reviews = result;
      } catch { /* Unknown reviews must keep policy-clear closed. */ }
      reviewsByPr.set(pr, reviews);
      return { ...rawPr, reviews };
    });
    const planningOptions = { repo, refusals, rawPrs: planningPrs,
      readEvidence, readStatus, readReviewRuns, readCheckFact, readSeal, env,
      now: at, setting: resolved, lastDispatch: history, proveMove, readCarry, readWitness, headNeverReviewed, readCarriedCheck,
      proveMergeOnlyMove, mergeOnlyCarry: mergeCarry, carryAcrossRebase: rebaseCarry, readUnedited,
      recoveryOptions: { now: at, probe: recoveryProbe(), deadlineMs: staleRunDeadlineMs(env), env } };
    rows.push(...planRedTeamOnSkip(planningOptions));
    const escalateRow = row => {
      try {
        const cause = isRedTeamNotOwedCauseCode(row.reasonCode) ? row.reasonCode : undefined;
        const noteKey = cause ? JSON.stringify([repo, row.prNumber, row.head, cause]) : null;
        if (row.escalationContext && (!cause || !notedNotOwedCauses.has(noteKey))) {
          note(`review-daemon: ${repo}#${row.prNumber} ${row.why}: ${row.escalationContext}${cause ? ` cause=${cause}` : ''}`);
          if (cause) notedNotOwedCauses.add(noteKey);
        }
        const result = escalate({ repo, pr: row.prNumber, head: row.head, why: row.why, ...(cause ? { cause } : {}) });
        if (result?.error || result?.outcome === 'error') {
          row.settleError = safeErrorText(result.error ?? result.reason ?? 'unknown error');
        }
      } catch (error) { row.settleError = safeErrorText(error); }
    };
    const holdUnfinishedReview = row => {
      row.action = 'skip'; row.why = 'review-unfinished'; row.escalate = true;
      row.escalationContext = UNFINISHED_REVIEW_CONTEXT;
      delete row.settle;
      escalateRow(row);
    };
    const freshSettlement = row => {
      const live = provider.readPrState(repo, row.prNumber);
      const comments = readComments({ repo, pr: row.prNumber });
      const reviews = readCompleteReviews ? readCompleteReviews({ repo, pr: row.prNumber })
        : !(isUnderTest() || isUnderTest(env)) ? readCompletePrReviews({ repo, pr: row.prNumber, env })
          : readReviews ? reviewReader({ repo, pr: row.prNumber })
            : (rawPrs?.find(raw => Number(raw.number) === row.prNumber)?.reviews
              ?? planningPrs.find(raw => Number(raw.number) === row.prNumber)?.reviews);
      if (live?.headRefOid !== row.head || !Array.isArray(live.labels)
        || live.labels.some(label => typeof (typeof label === 'string' ? label : label?.name) !== 'string')
        || !Array.isArray(comments) || comments.some(comment => typeof comment?.body !== 'string')
        || !Array.isArray(reviews)) throw Error('fresh PR evidence unreadable or head changed before settlement');
      if (row.action === 'clear'
        && !provenAcceptance({ comments, reviews, labels: live.labels, head: row.head })) {
        throw Error('no proven acceptance for this head; label unchanged');
      }
      const acceptance = latestAcceptRecord(comments, reviews);
      if (laterReviewHold(reviews) || acceptance?.laterVerdict || acceptance?.laterBodyDerivedHold
        || !acceptance && comments.some(comment => isLaterVerdictBody(comment.body))) {
        throw Error('evidence changed before settlement');
      }
      const rawPr = { ...live, number: row.prNumber, comments, reviews };
      const refusal = refusals.find(r => r.kind === 'already-reviewed-head' && Number(r.prNumber) === row.prNumber);
      const [fresh] = planRedTeamOnSkip({ ...planningOptions, refusals: refusal ? [refusal] : [],
        rawPrs: [rawPr], now: now() });
      if (fresh?.why === 'review-unfinished' && fresh.escalate) {
        holdUnfinishedReview(row);
        return null;
      }
      if (fresh?.action !== row.action || fresh.settle !== row.settle || fresh.head !== row.head || fresh.from !== row.from) {
        throw Error('evidence changed before settlement');
      }
      return rawPr;
    };
    const freshDrainRemovalReview = row => {
      try {
        const live = provider.readPrState(repo, row.prNumber);
        const comments = readComments({ repo, pr: row.prNumber });
        const reviews = readCompleteReviews ? readCompleteReviews({ repo, pr: row.prNumber })
          : readCompletePrReviews({ repo, pr: row.prNumber, env });
        if (live?.headRefOid !== row.head || !Array.isArray(live.labels)
          || !Array.isArray(comments) || !Array.isArray(reviews)) throw Error('unreadable fresh evidence');
        const refusal = refusals.find(r => r.kind === 'already-reviewed-head' && Number(r.prNumber) === row.prNumber);
        const [fresh] = planRedTeamOnSkip({ ...planningOptions, refusals: refusal ? [refusal] : [],
          rawPrs: [{ ...live, number: row.prNumber, comments, reviews }], now: now() });
        if (fresh?.action !== 'review' || fresh.head !== row.head || fresh.why !== row.why
          || fresh.drainRemovals !== row.drainRemovals) throw Error('fresh plan changed');
      } catch { throw new PreStartDispatchRefusalError('evidence changed before fresh review'); }
    };
    const publicationAttempts = new Set();
    for (const row of rows) {
      if (row.settleError) note(`review-daemon: ${repo}#${row.prNumber} ${row.settleError}`);
      if (row.action === 'publish-result' && !dryRun) {
        const identity = `${row.prNumber}@${row.head}`;
        if (!publicationAttempts.has(identity)) {
          publicationAttempts.add(identity);
          try {
            const comments = readComments({ repo, pr: row.prNumber });
            if (!Array.isArray(comments)
              || !redTeamForHead(comments, row.prNumber, row.head)) throw Error('head or result changed before check publication');
            // Re-read at the mutation boundary; an existing run always belongs to its writer.
            const fact = readCheckFact({ repo, pr: row.prNumber, headSha: row.head });
            const live = provider.readPrState(repo, row.prNumber);
            if (live?.headRefOid !== row.head) throw Error('head or result changed before check publication');
            if (fact?.ok !== true && fact?.reason === 'no red-team check run on head') {
              const key = { repo, pr: row.prNumber, head: row.head, env };
              // Repair only legacy bare `ran`; the guarded publisher still re-reads and holds all unsafe evidence.
              if (readSeal?.(key)?.unsealed === true && isLegacyRan?.(key)) {
                const sealed = sealStored?.({ status: { repo, pr: row.prNumber, head: row.head }, sealOnly: true,
                  listComments: () => comments,
                  postComment: () => { throw Error('seal-only never posts'); } });
                if (!['sealed', 'skipped'].includes(sealed?.status))
                  throw Error('red-team seal failed; inspect stored evidence and retry next tick');
              }
              publishPolicyClearCheck(row.prNumber, row.head, comments);
            } else if (fact?.ok !== true && fact?.reason === POLICY_CLEAR_HOLD_OWED) {
              // The success exists: the publisher posts no run, re-reads fresh, and clears only its own hold.
              publishPolicyClearCheck(row.prNumber, row.head, comments);
            } else if (fact?.ok !== true) throw Error(fact?.reason ?? 'red-team check evidence unreadable');
          } catch (error) {
            row.settleError = safeErrorText(error);
            note(`review-daemon: ${repo}#${row.prNumber} result check recovery failed: ${row.settleError}`);
          }
        }
      }
      let started = false;
      if (!dryRun && row.action === 'skip') {
        try {
          const key = { repo, pr: row.prNumber, head: row.head };
          if (row.escalate) {
            escalateRow(row);
          } else if (row.settle === 'not-owed') {
            const rawPr = planningPrs.find(p => Number(p?.number) === row.prNumber);
            if (Array.isArray(rawPr?.labels) && !rawPr.labels.some(l => (typeof l === 'string' ? l : l?.name) === 'red-team:blocked')) {
              if (freshSettlement(row)) {
                const sealRefusal = storedSealRefusal({ ...key, env, readSeal, readStatus });
                if (sealRefusal) {
                  row.settleError = sealRefusal;
                  note(`review-daemon: ${repo}#${row.prNumber} ${row.settleError}`);
                  continue;
                }
                publishPolicyClearCheck(row.prNumber, row.head);
                settlePending({ ...key, remove: ['red-team:pending'] });
              }
            }
          }
        } catch (error) { row.settleError = safeErrorText(error); }
      }
      if (row.action === 'publish-carried-check') {
        if (dryRun) row.why = 'dry run (carried check)';
        else if (!publishCarriedCheck) row.why = 'carried check publisher unavailable';
        else {
          // One attempt per cooldown, success or not: each attempt costs a bounded handful of GitHub reads and writes.
          history.set(carriedCheckRetryKey(repo, row.prNumber, row.head), at);
          let out;
          try { out = publishCarriedCheck({ pr: row.prNumber, headSha: row.head }); }
          catch (error) { out = { ok: false, reason: safeErrorText(error) }; }
          if (out?.ok === true) row.why = 'carried red-team check republished from live evidence';
          else {
            // Usually the review job's own attempt already failed, so this is the second (after a job crash it can be
            // the first): tell an operator now. The needs-you item is keyed by the stable reason, so repeated retries
            // do not repeat it. Retries continue once per cooldown; the cause is logged on every attempt.
            row.why = CARRIED_CHECK_ESCALATION;
            row.escalate = true;
            row.escalationContext = `carried check not published: ${safeErrorText(out?.reason ?? 'unknown error')}`;
            escalateRow(row);
          }
        }
      }
      if (row.action === 'carry') {
        if (dryRun) row.why = 'dry run (carry)';
        else {
          try {
            const body = `${redTeamMarker(row.prNumber, row.head)}\nRed team not required on this head: prior policy-clear carried from ${row.from.slice(0, 8)} across a content-preserving rebase (acceptance re-stamped)`;
            // Re-read at the publish boundary: a seal stored since planning (live head) or on the carried-from head holds.
            for (const sealHead of [row.head, row.from]) {
              const sealRefusal = storedSealRefusal({ repo, pr: row.prNumber, head: sealHead, env, readSeal, readStatus });
              if (sealRefusal) throw Error(sealRefusal);
            }
            if (!carriedClearCounts({ comments: readComments({ repo, pr: row.prNumber }), repo, pr: row.prNumber,
              from: row.from, readUnedited })) throw Error('source result no longer counts');
            // Read everything again and plan again: the head, every result, the source and the acceptance.
            if (!freshSettlement(row)) continue;
            holdPolicyCarry?.({ repo, pr: row.prNumber, head: row.head });
            publishPolicyClearCheck(row.prNumber, row.head);
            runGhSync(['pr', 'comment', String(row.prNumber), `--repo=${repo}`, '--body-file', '-'],
              { input: body, env, timeout: 60_000, maxBuffer: 1024 * 1024 });
            if (holdPolicyCarry) {
              const released = publishCarriedCheck?.({ pr: row.prNumber, headSha: row.head });
              // The publisher's own text is not echoed here; the retry pass reports the cause.
              if (released?.ok !== true) throw Error('publication hold kept: the carried check was not released');
            }
            syncLabels({ repo, pr: row.prNumber, head: row.head, env, log: note });
          } catch (error) { row.action = 'skip'; row.why = `carry failed: ${safeErrorText(error)}`; }
        }
      }
      if (row.action === 'clear') {
        if (dryRun) row.why = 'dry run (clear)';
        else {
          try {
            let rawPr;
            try { rawPr = freshSettlement(row); if (!rawPr) continue; }
            catch { throw Error('evidence changed before settlement'); }
            // The same holding-seal refusal as the operator not-owed path: no "not required" success over stored evidence.
            const sealRefusal = storedSealRefusal({ repo, pr: row.prNumber, head: row.head, env, readSeal, readStatus });
            if (sealRefusal) throw Error(sealRefusal);
            let publishFailure = null;
            const result = settle({ redTeam: { status: 'not-owed' }, repo, pr: row.prNumber,
              head: row.head, readHead: row.head, accepted: true, storedReviewPolicyClear: true, comments: rawPr.comments, reason: row.why,
              io: { env, log: note,
                // settleRedTeamSkip reaches this only once it decided policy-clear and the head shows no result.
                postComment: ({ repo, pr, body }) => {
                  // settleRedTeamSkip bounds its reason to 80 chars for the needs-you feed, which would cut a yield's
                  // `detail` (the one fail-open case) or a comment failure's cause out of the row. Keep the full
                  // failure text for the row; the feed keeps its bound.
                  try {
                    publishPolicyClearCheck(pr, row.head);
                    return runGhSync([
                      'pr', 'comment', String(pr), `--repo=${repo}`, '--body-file', '-',
                    ], { input: body, env, timeout: 60_000, maxBuffer: 1024 * 1024 });
                  } catch (error) { publishFailure = safeErrorText(error); throw error; }
                },
                publishNeedsYou: publishAttention,
              } });
            if (['policy-clear', 'already'].includes(result?.outcome)) {
              syncLabels({ repo, pr: row.prNumber, head: row.head, env, log: note, provider: holdGuardedProvider(provider, row.head) });
            } else {
              row.action = 'skip';
              row.why = `clear failed: ${publishFailure ? `policy-clear comment failed: ${publishFailure}` : result?.reason ?? result?.outcome ?? 'unknown outcome'}`;
            }
          } catch (error) {
            row.action = 'skip';
            row.why = `clear failed: ${safeErrorText(error)}`;
          }
        }
      }
      if (row.action === 'dispatch' || row.action === 'review') {
        const budget = capacity?.budget;
        if (!hasReviewCapacity(capacity)) row.why = 'no review capacity left';
        else if (dryRun) row.why = `dry run (${row.mode ?? row.action})`;
        else {
          const reserved = budget && Number.isFinite(budget.left);
          if (reserved) budget.left--;
          try {
            if (row.staleRecovery && !abandon({ repo, pr: row.prNumber, head: row.head,
              ...(row.operatorClearedHead ? { operatorClearedHead: row.operatorClearedHead } : {}) }).ok) throw new PreStartDispatchRefusalError('stale abandonment refused');
            if (row.drainRemovals) freshDrainRemovalReview(row);
            const result = dispatch({ pr: row.prNumber, repo,
              ...(row.carryOnly ? { carryOnly: true } : {}),
              ...(row.head ? { expectedHead: row.head } : {}),
              ...(row.action === 'dispatch' ? { redTeamOnly: true, redTeamMode: row.mode } : {}),
              ...(row.ruledRerun ? { ruledRerun: row.ruledRerun } : {}),
              ...(preferLane != null ? { preferLane } : {}) });
            if (result?.skipped || !Number.isInteger(result?.jobPid)) {
              const refundable = result?.skipped !== 'live-job'
                || (budget?.countedJobPids instanceof Set && budget.countedJobPids.has(result.jobPid));
              if (reserved && refundable) budget.left++;
              row.why = result?.skipped ?? 'job did not start';
            } else {
              capacity.lanes--;
              if (capacity.remainingStarts != null) capacity.remainingStarts--;
              capacity.take?.();
              history.set(`${repo}#${row.prNumber}@${row.head}`, at);
              if (row.carryOnly) history.set(carryOnlyKey(repo, row.prNumber, row.head), at);
              dispatched.push({ prNumber: row.prNumber, jobPid: result.jobPid, mode: row.mode ?? row.action });
              started = true;
            }
          } catch (error) {
            const message = safeErrorText(error);
            const text = safeLine(message).slice(0, 300);
            note(`review-daemon: ${repo}#${row.prNumber} red-team dispatch threw: ${text}`);
            if (error instanceof PreStartDispatchRefusalError) {
              // These guards refuse before spawning; leave capacity and cooldown available for retry.
              if (reserved) budget.left++;
              row.why = `dispatch refused before start: ${text}`;
            } else {
              // An unclassified throw may follow a spawn: retain its reservation until the next live process read.
              capacity.lanes--;
              if (capacity.remainingStarts != null) capacity.remainingStarts--;
              capacity.take?.();
              row.why = `dispatch failed; start unknown: ${text}`;
            }
          }
        }
        if (!started) { row.action = 'skip'; notStarted.push({ prNumber: row.prNumber, reason: row.why }); }
      }
      if (started && row.action === 'review') {
        note(`review-daemon: ${repo}#${row.prNumber} already-reviewed-head — fresh review dispatched for unprovable head move ${String(row.head).slice(0, 12)}`);
      } else note(`review-daemon: ${repo}#${row.prNumber} already-reviewed-head — red team ${started ? `dispatched (${row.mode})` : ['clear', 'carry'].includes(row.action) && !dryRun ? 'cleared' : 'not dispatched'} for head ${String(row.head ?? 'unknown').slice(0, 12)}: ${row.why}`);
    }
    try {
      rows.push(...runBacklogOnlyPrep({ repo, rawPrs, env, log: note, dryRun, readComments, readHeadFiles,
        readLive: ({ repo, pr }) => provider.readPrState(repo, pr), syncLabels,
        publishCheck: (pr, head) => {
          if (!publisher) return { ok: false, reason: 'policy-clear publisher unavailable' };
          publishPolicyClearCheck(pr, head); return { ok: true };
        },
        sealRefusal: ({ pr, head }) => storedSealRefusal({ repo, pr, head, env, readSeal, readStatus }),
        post: ({ pr, body }) => runGhSync(['pr', 'comment', String(pr), `--repo=${repo}`, '--body-file', '-'],
          { input: body, env, timeout: 60_000, maxBuffer: 1024 * 1024 }),
      }));
    } catch (error) { note(`red-team: backlog-only prep held: ${safeErrorText(error)}`); }
  } catch {
    rows.push({ prNumber: null, head: null, action: 'skip', why: 'red-team recovery inputs unreadable' });
    note(`review-daemon: ${repo}#? already-reviewed-head — red team not dispatched for head unknown: red-team recovery inputs unreadable`);
  }
  return { rows, dispatched, notStarted };
}
