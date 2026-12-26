import { isCardOnlyDiff } from '../ci-card-only.mjs';
/** Shared scheduling policy; importing it never loads a review dispatcher or CLI. */
import { redTeamRequired, VERDICTS } from './jury-core.mjs';
import { ADVISORY_OUTCOMES } from './advisory-labels.mjs';
import { advisoryLabelOutcome } from './review-advisory-outcome.mjs';
import { couldLetSomebodyIn } from './could-let-somebody-in.mjs';
import { completedRedTeamSeat, isSecurityFinding } from './red-team-run-result.mjs';
import { REVIEW_SEAT_DISPATCH_KIND } from './provider-routing.mjs';
import { readStore, resolveScorecardStorePath } from '../conveyor/run-scorecard-store.mjs';

/** Did a red team already break this PR, on any head? Then its fix is rechecked, whatever the paths say. Only a finished
 *  pass that says 0 confirmed breaks and `accept` is harmless; records that are no list, and a row that cannot be read,
 *  count as a break. A row without its kind, seat, pull request or repository may be about this one. PURE. */
export function redTeamBrokePr(records, pr, repo) {
  return !Array.isArray(records) || records.some(r => !r || typeof r !== 'object' || Array.isArray(r)
    || !r.dispatchKind || (r.dispatchKind === REVIEW_SEAT_DISPATCH_KIND && (!r.seat || r.seat === 'red-team')
      && (!(Number(r.pr) > 0) || Number(r.pr) === Number(pr)) && (typeof r.repo !== 'string' || !r.repo.trim() || r.repo === repo)
      && (r.confirmedMissCount > 0 || r.foldedVerdict === 'changes'
        || (completedRedTeamSeat(r) && !(r.confirmedMissCount === 0 && r.foldedVerdict === 'accept')))));
}

/**
 * The same question of the store itself, asked by the producer and by every acceptance publication. The read is strict:
 * a damaged store throws (the ordinary read hands it over as empty), and an unreadable one may hold a break.
 */
export function redTeamMayHaveBrokenPr({ pr, repo, env = process.env, readRecords = () => readStore({ path: resolveScorecardStorePath(env), strict: true }).records }) {
  try { return !(Number(pr) > 0) || redTeamBrokePr(readRecords(), pr, repo); } catch { return true; }
}

/** Kill switch: `0` (or `off`/`false`) turns every added seat off. Unset = on. */
export const EXTRA_SEATS_ENV = 'WE_REVIEW_EXTRA_SEATS';
export const RED_TEAM_ENV = 'WE_REVIEW_RED_TEAM';

/** @returns {boolean} false only when the kill switch is explicitly thrown. PURE. */
export function extraSeatsEnabled(env = process.env) {
  const raw = String(env?.[EXTRA_SEATS_ENV] ?? '').trim().toLowerCase();
  return !['0', 'off', 'false', 'no'].includes(raw);
}

/** @returns {boolean} false when either kill switch is thrown. PURE. */
export function redTeamEnabled(env = process.env) {
  const raw = String(env?.[RED_TEAM_ENV] ?? '').trim().toLowerCase();
  return extraSeatsEnabled(env) && !['0', 'off', 'false', 'no'].includes(raw);
}

/**
 * Card xyyuvyz — IS THE RED TEAM OWED FOR THIS FINISHED REVIEW? PURE. The one gate the job, the sequential pass and
 * the speculative finish all read, so they can never disagree. Owed on EVERY head the panel accepts:
 *   - a recorded accept ({@link redTeamRequired}); or
 *   - a `review:human` ADVISORY accept: the run reduced to `needs-human` only because the human gate applies
 *     (`verdict.humanRequired`), and the panel itself reduces to accept — the SAME `advisoryLabelOutcome` the advisory
 *     note states and the `advisory:accepted` label applies (a pinned, non-degraded read; no blocked or pending
 *     referral). Live gap #4722: the red team broke head ea117e881, the fix landed as e125ac999, the panel accepted
 *     it under `review:human`, and no red team ran on the fixed head.
 * Once per head is not decided here: the pass keys its row and comment by `(pr, netBasis.rev)` and resumes, never
 * re-runs, a head that already has a clean row.
 * @param {object|null} loopPayload - `review-loop-cli.mjs --json`'s payload.
 * @returns {boolean}
 * @verdicts-partial Plain acceptance is delegated to redTeamRequired; only confirmed prevention and
 * human-gated advisory acceptance need special handling here. Other verdicts owe no red team.
 */
export function redTeamOwedFor(loopPayload) {
  const verdict = loopPayload?.verdict;
  if (!verdict || typeof verdict !== 'object') return false;
  if (redTeamRequired(verdict.verdict ?? null)) return true;
  // Only the red-team-only job's fresh trusted-accept proof supplies this flag.
  const trustedAcceptHead = loopPayload?.trustedAcceptHead;
  if (verdict.verdict === VERDICTS.CHANGES && loopPayload.carriedFrom == null
    && typeof trustedAcceptHead === 'string' && /^[a-f0-9]{40}$/.test(trustedAcceptHead)
    && trustedAcceptHead === loopPayload.findings?.read?.netBasis?.rev) return true;
  // An operator clearance on a review of this exact head owes one pass, whatever that review said. Only the review job
  // and dead-owner recovery set this flag, after proving the clearance; it only adds a check and never lifts a hold.
  const operatorClearedHead = loopPayload?.operatorClearedHead;
  if (Object.values(VERDICTS).includes(verdict.verdict) && loopPayload.carriedFrom == null
    && typeof operatorClearedHead === 'string' && /^[a-f0-9]{40}$/.test(operatorClearedHead)
    && operatorClearedHead === loopPayload.findings?.read?.netBasis?.rev) return true;
  // A confirm-step accept of a `prevention-outstanding` run is an accepted head too (live #6949).
  if (verdict.verdict === VERDICTS.PREVENTION_OUTSTANDING && loopPayload?.findings?.confirm === 'accept') return true;
  if (verdict.verdict !== VERDICTS.NEEDS_HUMAN || verdict.humanRequired !== true) return false;
  return advisoryLabelOutcome({ read: loopPayload?.findings?.read, verdict }) === ADVISORY_OUTCOMES.ACCEPT;
}


/** Net diff includes rename/copy sources; unknown paths cannot justify skipping. */
export function redTeamCardOnly(read) {
  const paths = Array.isArray(read?.netChangedFiles) && read.netChangedFiles.length
    && (read.netRenameSources == null || Array.isArray(read.netRenameSources))
    ? [...read.netChangedFiles, ...(read.netRenameSources ?? [])] : null;
  return isCardOnlyDiff(paths);
}

/** The recorded reason code of a red team skipped because no fault here could let somebody in. */
export const NO_WAY_IN = 'no-way-in';

/**
 * May the red team be skipped because nothing in this change could let somebody in? PURE. The producer, the accept
 * effect and the settlement retry all ask here. True only when the whole net diff was read, every path (rename sources
 * included) answers no, and the review has a security answer that raised nothing: one security finding makes it a yes.
 * A head whose pass was added by proof (trusted accept, operator clearance) keeps that pass.
 * @param {{repo: string, read: object, loopPayload?: object}} o - `loopPayload` (verdict and flags) of the finished review.
 */
export function redTeamNoWayIn({ repo, read, loopPayload } = {}) {
  const verdict = loopPayload?.verdict;
  if (loopPayload?.trustedAcceptHead || loopPayload?.operatorClearedHead || loopPayload?.carriedFrom != null) return false;
  // A review with a missing field is no result, never "no harm": the pass is owed.
  if (!Object.values(VERDICTS).includes(verdict?.verdict) || ![verdict.lenses, verdict.findings, verdict.deferredAdvisory, verdict.referrals].every(Array.isArray)) return false;
  // The panel writes a finding's category as `<lens>` or `<lens>/<category>`; a referral is a confirmed serious claim.
  if (!verdict.lenses.includes('security') || verdict.referrals.length) return false;
  if ([...verdict.findings, ...verdict.deferredAdvisory].some(f => typeof f?.category !== 'string' || !f.category.trim() || isSecurityFinding(f))) return false;
  return redTeamPathsNoWayIn({ repo, read });
}

/** The path half alone: enough for an early pass not to start, never enough to settle a head. */
export function redTeamPathsNoWayIn({ repo, read } = {}) {
  // A serious claim was referred on this pull request: a later run leaves a repeated claim out of every list, also after its
  // ruling. A read that does not say so is no result.
  if (read?.hasReferralRecord !== false) return false;
  if (!read || read.repo !== repo || !Array.isArray(read.netChangedFiles) || !read.netChangedFiles.length || !Array.isArray(read.netRenameSources)) return false;
  return !couldLetSomebodyIn({ repo, paths: [...read.netChangedFiles, ...read.netRenameSources],
    complete: read.degraded === false && read.netBasis?.scored === true && read.diffScored === true }).answer;
}

/**
 * Is a red-team result owed on this head? A pass that started or finished is always owed its result. A card-only
 * head is exempt only while the producer skips it: the skip decision the producer's process recorded with the
 * head's status (`evidence.skipCardOnly`) wins over `skipCardOnly`, the caller's own resolved setting.
 */
export function redTeamOwedOnHead({ read, evidence = {}, skipCardOnly = true } = {}) {
  if (evidence.inFlight || evidence.recorded) return true;
  const skip = typeof evidence.skipCardOnly === 'boolean' ? evidence.skipCardOnly : skipCardOnly;
  if (skip && redTeamCardOnly(read)) return false;
  return !!evidence.scheduled;
}
