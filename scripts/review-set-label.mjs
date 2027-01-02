import { RED_TEAM_STATUS_LABELS } from './lib/red-team-status-label-meta.mjs';
import { readConfirmedBreaks, redTeamRulingNeeded } from './lib/red-team-gate.mjs';
import { standingRulingScope } from './conveyor/standing-ruling-io.mjs';
import { signalFixDispatch } from './lib/fix-handoff.mjs';
import { mandatoryReferralState, readReferralRecords, referralRecordState } from './lib/jury-core.mjs';
import { referralSeatDisabled } from './operations/review-seat-policy.mjs';
import { readReviewRunEvidence } from './conveyor/review-referral-hold.mjs';
/**
 * review-set-label.mjs — swap a PR's review label, INVARIANT-2 guarded (#2470, increment 2 of 2). Also the
 * SINGLE HOME of the shared review-label CLI harness (#2644): a PURE `decideSetLabel` decides the swap for a
 * reviewer verdict (`accepted` / `changes`) OR the fix-agent re-arm (`rearm`), and a thin `runReviewLabelCli`
 * does the `gh` observe→write→re-read arc (the two writes are the comment and the label swap; which one goes
 * first is decided per-PR by the #2964 ordering rule — see `runReviewLabelCli`). The conveyor's
 * `rearm-review.mjs` is now a THIN shim over
 * both (it used to clone this file byte-for-byte). Single-sourced in WE (Native-First / zero standard-impl here
 * — this is a definition + write tool, not product code) so the plateau console and the conveyor fix agent both
 * shell/import it rather than re-implementing how a label swap lands.
 *
 * #2844 — INVARIANT 2 says a `review:human` PR may not be machine-cleared; it says NOTHING about who clears a
 * `review:pending` one, and before #2844 nothing else did either. This CLI now REFUSES an `--to=accepted` verdict
 * whose clearing actor is provably the PR's own author (`we:scripts/lib/review-independence.mjs`), stamps the
 * clearing actor's id into the durable comment, and — when independence could not be established — says so in that
 * comment rather than leaving a silence a reader would misread as independence.
 *
 * `--to=clear-human` IS EXEMPT FROM THAT REFUSAL (PR #1100 review). The actor id is `CLAUDE_CODE_SESSION_ID` and a
 * SUBAGENT INHERITS ITS PARENT'S, so the comparison is SESSION-level and the operator's own `/review` ceremony —
 * which shells this CLI from inside the session that opened the PR — is a self-clear by that measure. Refusing the
 * human ceremony too made NOTHING clearable through the sanctioned path. The exemption is not a weakening: the
 * ceremony is refused unless there is a hold to clear (see `decideSetLabel`: a `review:human` or mechanical-park label,
 * a merge-gate or red-team hold) and requires an explicit `--actor` plus a quoted
 * `--reason`, and the durable comment records a self-clear by the PR's own session, not a human ceremony
 * and not an established-independent agent. THERE IS NO `--force` AND NO FLAG that lifts the `--to=accepted` refusal:
 * the two routes that clear a self-authored PR are the `clear-human` ceremony (on a held PR) and running
 * the review from a session that did not open the PR. The refusal message names exactly those two.
 *
 * INVARIANT 2 (the whole point): a `review:human` PR is NEVER cleared to `review:accepted` by anything but a
 * human's /review ceremony. `decideSetLabel` REFUSES `to==='accepted'` when the PR carries `review:human`
 * (`gate-self` is human-ceremony-only). The refusal lives in the PURE core so it is unbypassable — the CLI
 * cannot route around it. Do NOT weaken it. The `rearm` target carries the sibling #2630 invariant: an auto-fix
 * re-arms `review:changes → review:pending` but NEVER emits `review:accepted` and NEVER removes `review:human`.
 *
 * #2895 — INVARIANT 2 says who may NOT clear a gate-self PR; the `clear-human` target says how the one who MAY
 * actually does it. Before this, #2882 closed the raw label edit without opening a replacement, so the single
 * act the `review:human` tier exists to enable had no sanctioned way to perform it and the operator was pushed
 * to an unrecorded `gh` call — losing the `reviewed-sha` stamp and the attributed comment. `clear-human` is the
 * ONLY target that removes `review:human`, and `accepted` stays unconditionally refused on a `review:human` PR
 * — see `decideSetLabel` for why this is a target rather than a flag.
 *
 * WHAT THIS TARGET DOES NOT DO, stated up front so nobody re-derives it: it does NOT verify that a human ran
 * it. #2895 RULED that the unforgeable actor signal is DEFERRED — no local construct survives an agent with
 * shell access on the same machine (a flag is trivially passed; a local console's token is scrapeable; a tty
 * check is satisfied by `script`/`expect`). So this ships as the raw command with better manners, and the
 * manners are the point: the `reviewed-sha` stamp, an attributed comment, a stated reason, one documented path
 * instead of an ad-hoc paste. The mitigation that replaces the missing signal is the HONESTY TAX — `--actor`
 * and `--reason` are both REQUIRED, so misuse takes a lie rather than a silence, and every surface that reports
 * a clearance says what the record proves (the sanctioned path was followed) and not what it does not (that a
 * human followed it). The durable fix is #2946 (a hardware human-presence gesture), filed `someday`.
 *
 * Split mirrors `we:scripts/review-detail.mjs`: a PURE decider that takes the already-observed labels and
 * returns the swap, plus a thin impure CLI that does the `gh` calls and prints. REUSES
 * `we:scripts/lib/review-escalation.mjs` (`REVIEW_LABELS`, `hasReviewLabel`) — it never re-hardcodes the
 * label strings.
 */
import { basename, dirname, join, resolve, sep } from 'node:path';
import { readFileSync, readdirSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolveRunsDir } from './operations/run-store.mjs';
import { tmpdir } from 'node:os';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readPinnedChangedFiles, workflowEditHold } from './lib/merge-queue-enqueue.mjs';
// Rebase resolution (2026-08-08): the UNION of both sides. `buildReviewedDiffMarker` is #2979's accept
// fingerprint, `READY_TO_MERGE_LABEL` is #2832's hold invariant, `buildReviewedContributionMarker` is
// #x9xqexm's base-independent third marker. Independent concerns.
import {
  REVIEW_PR_CHANNEL, REVIEW_LABELS, hasReviewLabel, buildReviewedShaMarker, buildReviewedDiffMarker,
  buildReviewedContributionMarker, buildClearedHumanMarker, buildClearedFromMarker, latestHumanClearanceSourceId, latestHumanClearanceComment, READY_TO_MERGE_LABEL,
  // #3007 — the SAME two digests the markers carry, taken raw so the ledger row records the witnesses
  // themselves rather than re-deriving them from the rendered comment. One computation, two consumers.
  normalizeDiffFingerprint, normalizeContributionFingerprint,
  // #x9krtkb — the `restamp` path's OWN read-back of the PR's comments: which acceptance is it carrying, was
  // that acceptance a HUMAN clearance, and does the fresh diff/contribution still cover it. `parseReviewedDiff`/
  // `parseReviewedContribution`/`parseOperatorClearance` already exist for the accept path's OWN staleness gate
  // (`acceptanceCoversHead`, `we:scripts/merge-ai-prs.mjs`); reused here rather than re-derived so the two
  // readers can never disagree about what a comment carries. `parseLatestHumanClearedSha` doubles as BOTH the
  // human-clearance detector and the accepted SHA to compare against — it already binds the `reviewed-sha` and
  // `cleared-human` markers to the SAME comment (see its own docstring), so the SHA it returns IS
  // `parseReviewedSha`'s answer whenever it is non-null; a second independent parse would only ever agree.
  parseReviewedSha, parseReviewedDiff, parseReviewedContribution, parseOperatorClearance,
  parseLatestHumanClearedSha, headEverHumanCleared, acceptanceCoversHead,
  // #x9krtkc (mutual-exclusivity fix, #2766/#2767) — the automated-escalation park decision and its detector,
  // re-exported below for the same reason `REASONLESS_BOUNCE_REFUSAL` is: this file is the SINGLE label home
  // (#2644), so a reader looks HERE for what governs a label swap even though the pure decision itself lives
  // in the leaf module merge-ai-prs.mjs's own gh-free imports resolve against (avoiding the circular import
  // that keeping it here would force — `review-set-label.mjs` already imports `readNetDiffAtHead` FROM
  // `merge-ai-prs.mjs`, so `merge-ai-prs.mjs` cannot import back from here).
  decideParkToHuman, findContradictoryReviewVerdicts,
  // #2766/#2767 follow-up — HEALING an existing contradictory pair (not just preventing a new one). Same
  // re-export reasoning as the two above.
  decideContradictoryVerdictHeal, buildContradictoryVerdictHealComment,
  // The merge gate's own "does this test-gaming finding still hold the head" rule.
  shouldReparkForTestTampering,
  REVIEW_HOLD_LABELS,
} from './lib/review-escalation.mjs';
import { CHANGES_HEAD } from './lib/review-head-index.mjs';
import { parseVerdictCarriedMarker } from './lib/review-verdict-carried-marker.mjs';
// #4140 — `decideRestampHumanClearance` names the carried clearance's actor from TRUSTED comments only, so a later
// untrusted `cleared-human` marker cannot rename it (the other three parsers it reaches gate themselves).
import { isTrustedMarkerAuthor, AUTOMATION_LOGINS } from './lib/marker-authorship.mjs';
import { GATE_OUTCOMES, readRedTeamDisposition, redTeamHeadRecords, buildClearedSeenMarker, clearedRecordsDigest } from './lib/red-team-gate.mjs';
import { REARM_COMMENT_MARKER } from './conveyor/rearm-round-count.mjs';
import { sleepSyncMs } from './readiness/drain-lock.mjs';

export const CHANGES_VERDICT_PREFIX = '🔁 review — changes requested';

// GraphQL omits the bot suffix that REST includes. Normalize only the completeness
// comparison; marker authority is still checked against the original comments.
function sameThreadComment(left, right) {
  const loginKey = comment => {
    const login = comment.author?.login ?? comment.user?.login;
    return typeof login === 'string' ? login.toLowerCase().replace(/\[bot\]$/, '') : login;
  };
  return left.body === right.body && loginKey(left) === loginKey(right);
}

/** Share the same verdict selection between the re-arm writer and orphan recovery. */
export function latestChangesVerdict(comments) {
  let latest = null, latestAt = -Infinity;
  for (const c of Array.isArray(comments) ? comments : []) {
    const at = Date.parse(c?.createdAt ?? c?.created_at ?? '');
    if (isTrustedMarkerAuthor(c) && String(c?.body ?? '').trimStart().startsWith(CHANGES_VERDICT_PREFIX)
      && Number.isFinite(at) && at >= latestAt) { latest = c; latestAt = at; }
  }
  return latest;
}

/** Node ids agree across GraphQL's id and REST's node_id. Include the body so an
 * edited verdict is not silently covered either. Without identity, claim no coverage. */
export function rearmVerdictKey(verdict) {
  const id = verdict?.node_id ?? verdict?.id;
  const at = Date.parse(verdict?.createdAt ?? verdict?.created_at ?? '');
  if (typeof id !== 'string' || !id || !Number.isFinite(at) || typeof verdict?.body !== 'string') return null;
  return createHash('sha256').update(JSON.stringify([id, at, verdict.body])).digest('hex');
}

export function buildRearmVerdictBinding(verdict) {
  return `\n\n<!-- rearm-verdict-v1: ${rearmVerdictKey(verdict) ?? 'none'} -->`;
}

/** Legacy markers retain their chronological meaning. A new or malformed binding
 * never falls back to chronology: it must identify this exact verdict. */
export function rearmCoversVerdict(body, verdict) {
  const text = String(body ?? '');
  if (!text.includes('rearm-verdict-')) return true;
  const markers = text.match(/rearm-verdict-/g);
  const key = text.match(/^<!-- rearm-verdict-v1: ([0-9a-f]{64}) -->$/m)?.[1];
  return markers.length === 1 && !!key && key === rearmVerdictKey(verdict);
}

import { resolveAcceptCarryForward, latestAcceptRecord, decideAcceptCarryForward, laterReviewHold } from './lib/accept-carry-forward.mjs'; // card xu7kxtt
import { referralCardReadable } from './lib/referral-card-readable.mjs';
import { assertOperatorCliFresh } from './lib/main-staleness.mjs';
import { referralLiveContext } from './lib/referral-live-context.mjs';
// #2844 — WHO cleared this verdict, and the refusal when that is the PR's own author. See that module's header
// for what the id rests on (the harness session identity, NOT the free-text `--actor`) and for the residual.
import {
  currentActorId, parseAuthorActorId, buildClearerActorMarker, decideClearerIndependence, INDEPENDENCE,
  hasStampLostMarker,
} from './lib/review-independence.mjs';
// #3007 PHASE 1 (SHADOW) — the append-only verdict ledger. This CLI is the SINGLE HOME of a label swap, so it
// is also the single home of a ledger row: every caller (the `/review` ceremony, the #3035 operation's label
// sink, the loop console, the conveyor's rearm) reaches the ledger by reaching THIS, and none of them needs
// its own writer. NOTHING MERGES ON IT YET — the drain still reads labels; `we:scripts/review-ledger-check.mjs`
// reports any ledger/label disagreement, and that evidence is what decides whether Phase 2 is safe.
import {
  buildVerdictRecord, buildLedgerEvent, appendVerdict, verdictForLabelTarget, verdictClears, APPROVAL_KINDS, EVENT_TYPES, ledgerWriteErrorSummary,
} from './lib/verdict-ledger.mjs';
// #2979 — the NET diff vs current main, NOT `gh pr diff`'s three-dot output (see the fingerprint block in
// `runReviewLabelCli` for why that distinction is the whole point). Imported from the CLI that owns it, the same
// way `we:scripts/fetch-parked.mjs` already does — it is the single home of the #2450 net-diff basis.
import { readNetDiffAtHead } from './merge-ai-prs.mjs';
// The merge gate's own anti-test-gaming scan, called (never copied) by `defaultReadTestGamingHold`.
import { scanTestTampering } from './lib/pr-merge-gate.mjs';
import { parseDelegationMarker } from './lib/delegation-marker.mjs';
import { readStore } from './conveyor/run-scorecard-store.mjs';
import { logDelegationTrial } from './conveyor/log-delegation-trial.mjs';
// #3949 / #3801 Fork 2 — "No dispatch path produces `self-fix` or a default `other`... a mechanical route
// never runs on trust earned on unlabelled work." A PR's delegation marker can still name either taskType (the
// marker's own closed vocabulary, `we:scripts/lib/delegation-marker.mjs`, is unchanged by this card — out of
// its declared file scope), so the automatic session-delegation trial write below REFUSES to log one rather
// than silently producing the row Fork 2 forbids.
const FORBIDDEN_DELEGATION_TASK_TYPES = Object.freeze(['self-fix', 'other']);
import { createGhProvider, writeOrder, PR_COMMENTS_PAGE_SIZE } from './lib/review-label-provider.mjs';
import { isHumanOperatorComment } from './lib/operator-identity.mjs';
import { accountFacts } from './lib/our-account.mjs';
// #x01u7az — the advisory:* label pair `clear-human` must strip: an advisory only means something on a
// `review:human` PR (its own header), so a gate-self clearance that drops `review:human` must drop whichever
// advisory label is still riding along, or the label reads as if an independent advisory endorsed a head
// nobody re-ran it against. Also read by `decideSetLabel`'s `rearm` branch to keep the "at most one review:*
// hold" invariant enforceable from ONE imported constant rather than a re-typed literal.
import { ADVISORY_LABELS } from './lib/advisory-labels.mjs';
// Held item 141 (live #4402): an accepted PR has nothing left to rule on, so `accepted` and `clear-human` drop the
// derived `advisory:ruling-needed` label in the same swap. The per-tick sweep only reads OPEN PRs, so a PR merged
// minutes after acceptance kept it for good.
import { RULING_NEEDED_LABEL } from './lib/ruling-ledger.mjs';
import { writeAllSync } from './lib/write-all-sync.mjs';
// #3631 slice — the LAST bare `execFileSync` in this file's own gh-adjacent write path. This exec closure is
// `computeNetDiffText`'s injected exec, and today it is only ever invoked with `cmd==='git'` (a fetch/diff/
// merge-base against `origin`, never a `gh` call — the label reads/writes above already route through
// `createGhProvider()`'s own throttled default, wired earlier under #3621). It was still a hand-rolled, fully
// generic `(cmd, args, opts) => execFileSync(cmd, args, opts)` passthrough with NO throttle/backoff awareness at
// all, unlike every other subprocess seam in this file. `execFileSyncThrottled` is the EXACT byte-for-byte
// transparent drop-in for that shape (`we:scripts/lib/gh-throttle.mjs` — the same function
// `we:scripts/conveyor/ci-queue-watch.mjs#defaultListRuns` already defaults to): it special-cases `file==='gh'`
// through the semaphore+backoff wrapper and falls straight through to a real `execFileSync(file, args, opts)`
// for anything else, so swapping it in here changes NOTHING about today's git-only behaviour while closing the
// gap for good — a future caller of `computeNetDiffText` that ever threads a `gh` call through this same
// closure (or a copy-paste of it elsewhere) inherits the throttle for free instead of re-introducing the bare
// call. See `we:backlog/3631-migrate-remaining-gh-cli-call-sites-to-the-gh-throttle-wrapp.md` for the tracked
// item this is one slice of.
import { execFileSyncThrottled } from './lib/gh-throttle.mjs';
import { repoKeyForSlug, repoSlugFromRemote } from './lib/constellation-repos.mjs';
import { refreshMergeGateAfterRestamp } from './lib/merge-gate-refresh.mjs';
// #4317 — the approval-time prevention filer no longer shells `file-item` INLINE (in whatever checkout is
// reviewing the PR, routinely a read-only daemon clone that never commits or pushes — see
// `fileApprovalPreventionCard`'s own doc below for the incident). It hands the composed card off to a DETACHED
// landing job that acquires a real lane and runs the full file-item/verify/open-pr sequence there, reusing the
// SAME detached-spawn primitives the mechanical build dispatcher already uses
// (`we:scripts/operations/dispatch-providers/build.mjs`) rather than inventing a second one.
// #4493 — the spawn machinery itself (argv, log path, settingsEnv forwarding, the async-error listener) is now
// a SHARED leaf, `we:scripts/lib/prevention-landing-job.mjs`, because `we:scripts/operations/review-loop-cli.mjs`
// needed the exact same seam for its own review-loop filing caller (a SECOND source of the same orphaned-card
// bug this file's own #4317 already fixed for the approval-time caller). `fileApprovalPreventionCard` below is
// now a thin, name-preserving wrapper so every existing caller/test is unaffected.
import { spawnPreventionLandingJob } from './lib/prevention-landing-job.mjs';
// #4258-shape (operator, 2026-09-27, "prevention outstanding should be filed by default on approval") — THE
// APPROVAL-TIME MECHANICAL FILING STEP. `selectApprovalPreventionFindings` decides WHICH owed findings (if any)
// this approval owes a card for (an advisory note's, or this very accept comment's, non-blocking `Prevention
// (OWED — file it)` items — never a `prevention-outstanding` VERDICT, which the #2749 review-loop mechanism
// already owns end to end); `buildApprovalPreventionFilingInput` builds the `file-item` input from them — a
// SELF-CONTAINED builder, deliberately not a shared import of `review-loop-policy.mjs`'s own #2749 one (that
// file's header explains why: a real import cycle back through `operations/review-pr.mjs`, and — the more
// pressing reason today — web-everything/web-everything#2766 is an open, active PR reshaping that exact function).
// See `runApprovalPreventionFiling` below for the wiring and why THIS seam, not the drain's land step.
import {
  selectApprovalPreventionFindings, hasApprovalPreventionMarkerForHead, buildApprovalPreventionMarker,
  buildApprovalPreventionFilingInput, buildApprovalPreventionKey, buildApprovalPreventionJobMarker,
} from './lib/approval-prevention-notice.mjs';
// #xwp8ioh — the #2953 inert-PR predicate, extracted so `review-pr`'s `read` step enforces the same rule
// before a juror is paid instead of this site being the only place it is checked.
import { classifyPrLiveness, inertPrMessage } from './lib/pr-liveness.mjs';
// #3334 — the reasonless-bounce rule. A LEAF module with no imports, so the other route that must hold it
// (`we:scripts/operations/record-verdict.mjs`, which asserts an EMPTY external import graph) can too; see that
// file's header for why the split exists. Re-exported below so this file stays the single place to look.
import {
  REASONLESS_BOUNCE_REFUSAL, isReasonlessBounce, RENDERED_FINDINGS_HEADING, bounceEvidenceFromWriteUp,
} from './lib/reasonless-bounce.mjs';

/** Label observations only; these establish neither independence nor clearance. */
export function observedReviewLabels(labels) {
  return {
    reviewing: hasReviewLabel(labels, 'review-status:reviewing'),
    accepted: hasReviewLabel(labels, REVIEW_LABELS.accepted),
  };
}

/** The GitHub repository the process's checkout points at, or null. */
export function defaultReadCheckoutRepo({ exec = execFileSync, cwd = process.cwd() } = {}) {
  try {
    return repoSlugFromRemote(String(exec('git', ['remote', 'get-url', 'origin'], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })));
  } catch { return null; }
}

/**
 * Whether the merge gate's human-only `review-acceptance` hold applies at `headSha` — the same rule as
 * merge-gate-ci.mjs#workflowEditFact (not imported: that module pulls in merge-ai-prs.mjs, a cycle). Read at the exact
 * head; an unreadable change list is `false`, so `clear-human` keeps refusing a label-less PR (fail closed). Live
 * #5193: the gate demanded a clear-human ceremony on a PR with no `review:human`, and the ceremony refused.
 */
export function defaultReadHumanOnlyHold({ headSha, baseRefName, comments, exec = execFileSync, cwd = process.cwd() }) {
  const read = readPinnedChangedFiles({ headSha, base: baseRefName || 'main', cwd, exec });
  if (!Array.isArray(read.files)) return false;
  const hold = workflowEditHold({ files: read.files, expectedCount: read.files.length });
  return hold.hold === true && hold.humanOnly === true
    && parseLatestHumanClearedSha(comments)?.toLowerCase() !== String(headSha).toLowerCase();
}

/**
 * Whether the merge gate's `test-gaming` hold applies at `headSha` and a human clearance of that head would lift it.
 * The same parts the gate judges with (merge-gate-ci.mjs): the net diff at that exact commit, `scanTestTampering` over
 * it, and `shouldReparkForTestTampering`, where a clearance counts only beside `review:accepted`. A diff that is
 * unreadable, incomplete or of another commit is `false` (the gate holds it whatever is cleared), so `clear-human`
 * keeps refusing a label-less PR. The diff buffer is the gate's own size, so a large diff is read whole.
 */
export function defaultReadTestGamingHold({ headSha, headRefName, labels, comments, exec = execFileSync, cwd = process.cwd() }) {
  const gitExec = (cmd, args, opts) => exec(cmd, args, { cwd, maxBuffer: 256 * 1024 * 1024, ...opts });
  let netDiffText = readNetDiffAtHead({ exec: gitExec, headSha, headRef: headRefName || null });
  // A fork's branch is not on origin, which fails the fetch: the commit is then read as it stands here.
  if (!netDiffText.scored && headRefName) netDiffText = readNetDiffAtHead({ exec: gitExec, headSha });
  const gaming = scanTestTampering({ netDiffText, pinnedHeadSha: headSha });
  if (gaming.evidenceIncomplete) return process.stderr.write('review-set-label: the diff at this head could not be read in full\n') && false;
  return shouldReparkForTestTampering({
    tampered: gaming.tampered, netDiffScored: true, headSha,
    humanClearedSha: hasReviewLabel(labels, REVIEW_LABELS.accepted) ? parseLatestHumanClearedSha(comments) : null,
  });
}

/**
 * PR #5273 — the markers stamped by the two automatic parks that read labels, then write `review:human` (no
 * conditional write exists): `human-surface-repark.mjs#buildHumanSurfaceReparkMarker` (duplicated, not imported, so
 * this CLI does not load that daemon module's graph; the tests pin the two together) and the mechanical-hold
 * hand-off below. A concurrent `clear-human` of the marked head undoes only these parks.
 */
export const HUMAN_SURFACE_REPARK_RE = /<!-- (?:human-surface-repark|mechanical-hold-handoff): ([0-9a-f]{40}) -->/gi;
// Only a 40-hex head is ever embedded (anything else yields no marker, so nothing undoes the hand-off).
export const buildMechanicalHandoffMarker = headSha => (/^[0-9a-f]{40}$/i.test(String(headSha))
  ? `<!-- mechanical-hold-handoff: ${String(headSha).toLowerCase()} -->` : '');

/**
 * PR #5273 — after a marked park's own label write, read the complete thread and the live labels. When a trusted
 * clearance names this unchanged head, the park lost a race with `clear-human`: remove its `review:human` and restore
 * `review:accepted`. A bounce or mechanical hold is left alone. A failed read keeps the hold (fail closed) and is
 * reported on stderr. Returns whether it withdrew.
 */
export function withdrawParkOnLiveClearance({ provider, repo, pr, headSha, warn = s => process.stderr.write(s) }) {
  try {
    const thread = typeof provider.readComments === 'function' ? provider.readComments(repo, pr) : null;
    const fresh = provider.readPrState(repo, pr);
    const comments = Array.isArray(thread) ? thread : fresh?.comments;
    if (!Array.isArray(comments) || !Array.isArray(fresh?.labels)) throw new Error('thread or labels unreadable');
    if (String(fresh.headRefOid).toLowerCase() !== String(headSha).toLowerCase()) return false;
    return restoreClearanceOverRacedPark({ provider, repo, pr, headSha, comments, labels: fresh.labels });
  } catch (e) {
    warn(`review-set-label: post-park clearance re-check failed (${String(e?.message ?? e).split('\n')[0]}); the hold stays\n`);
    return false;
  }
}

/**
 * PR #5273 — THE single-home write that undoes a park which lost a race with `clear-human`: remove `review:human` and
 * restore the `review:accepted` the ceremony stamped. Callers outside this file (the human-surface sweep) read the
 * live state and pass it in; this re-checks it before writing. Writes only when the latest trusted clearance in
 * `comments` names `headSha`, `review:human` is present, and no bounce or mechanical hold stands. Returns whether it
 * wrote. Read errors are the caller's; a write error throws.
 */
export function restoreClearanceOverRacedPark({ provider, repo, pr, headSha, comments, labels }) {
  if (!Array.isArray(comments) || !Array.isArray(labels)) return false;
  if (parseLatestHumanClearedSha(comments)?.toLowerCase() !== String(headSha).toLowerCase()) return false;
  if (!hasReviewLabel(labels, REVIEW_LABELS.human) || hasReviewLabel(labels, REVIEW_LABELS.changes)
    || hasReviewLabel(labels, REVIEW_LABELS.heldMechanical)) return false;
  // #6595: the human ceremony is the final verdict, so it also supersedes a pending advisory (same write).
  provider.setLabels(repo, pr, { add: REVIEW_LABELS.accepted, remove: presentRemoveLabels([REVIEW_LABELS.human, REVIEW_LABELS.awaitingAdvisory], labels) });
  return true;
}

/**
 * PR #5273 — is `review:human` on `labels` the human-surface sweep's park of `headSha`? That park stamps its marker
 * BEFORE its label write, so the marker is already readable. `review:accepted` may sit beside it: this ceremony's own
 * swap can re-add it after the park removed it. A PR the sweep never parked at this head, a bounce or a mechanical
 * hold is not. Reads the complete thread when the provider can; an unreadable thread is `false` (the hold stays).
 * Called only inside a clear-human run of this head, so another hold landing on a swept PR in those seconds is the
 * one residual it can remove.
 */
export function isHumanSurfacePark({ provider, repo, pr, labels, headSha, comments = null }) {
  if (!hasReviewLabel(labels, REVIEW_LABELS.human)
    || hasReviewLabel(labels, REVIEW_LABELS.changes) || hasReviewLabel(labels, REVIEW_LABELS.heldMechanical)) return false;
  let thread = comments;
  try {
    if (typeof provider.readComments === 'function') thread = provider.readComments(repo, pr);
  } catch { return false; }
  const want = String(headSha).toLowerCase();
  return (Array.isArray(thread) ? thread : []).some(c => {
    if (!isTrustedMarkerAuthor(c) || typeof c?.body !== 'string') return false;
    return [...c.body.matchAll(HUMAN_SURFACE_REPARK_RE)].some(m => m[1].toLowerCase() === want);
  });
}

/**
 * PR #5273 — after a swap-first `clear-human` (the PR was already accepted), re-read once its comment is posted and
 * undo a human-surface park that landed after the swap. Only that park: any other hold is left alone. A failed read
 * is reported, not fatal: the clearance is already durable, and the sweep heals its own park on a later tick.
 */
export function reassertHumanClearance({ provider, repo, pr, headSha, warn = s => process.stderr.write(s) }) {
  try {
    const fresh = provider.readPrState(repo, pr);
    if (String(fresh.headRefOid).toLowerCase() !== String(headSha).toLowerCase() || !Array.isArray(fresh.labels)) return { reapplied: false };
    if (!isHumanSurfacePark({ provider, repo, pr, labels: fresh.labels, headSha, comments: fresh.comments })) return { reapplied: false };
    provider.setLabels(repo, pr, { add: REVIEW_LABELS.accepted, remove: presentRemoveLabels([REVIEW_LABELS.human, REVIEW_LABELS.awaitingAdvisory], fresh.labels) });
    return { reapplied: true };
  } catch (e) {
    warn(`review-set-label: post-clearance label re-check failed (${String(e?.message ?? e).split('\n')[0]}); confirm review:human is gone\n`);
    return { reapplied: false, error: true };
  }
}

/**
 * The red-team results, gate records and review verdicts for `headSha` that `fresh` holds and `first` did not. A
 * verdict that names no head counts. `ownBody` is this run's own comment. PURE.
 */
export function newRulingsSince({ first, fresh, pr, headSha, ownBody = '' }) {
  const head = String(headSha).toLowerCase();
  const text = body => String(body).replace(/\r\n/g, '\n').trim();
  const isVerdict = body => {
    // The destination binds a carried verdict even when it retains a review heading or the source's SHA marker.
    // An unreadable carry cannot prove that the verdict belongs to another head.
    if (/^<!-- review-verdict-carried /m.test(body)) {
      const carried = parseVerdictCarriedMarker(body);
      return !carried || carried.toSha === head;
    }
    if (!CHANGES_HEAD.test(body) && !/^(?:✅|🔁|📌) (?:human )?review — /.test(body)) {
      return false;
    }
    const named = [...body.matchAll(/<!--\s*reviewed-sha:\s*([0-9a-f]{7,40})/gi)];
    return !named.length || named.some(([, sha]) => head.startsWith(sha.toLowerCase()));
  };
  const rulings = thread => [
    ...redTeamHeadRecords(thread, pr, head),
    ...thread.filter(c => isTrustedMarkerAuthor(c) && typeof c?.body === 'string' && text(c.body) !== text(ownBody)
      && isVerdict(text(c.body))).map(c => ({ what: 'a review verdict', id: c.node_id ?? c.id ?? null, body: c.body })),
  ];
  // The id tells a comment posted again with the same words; the words tell an edit, and stand alone without an id.
  const key = r => `${r.id ?? ''}\n${r.what}\n${text(r.body)}`;
  const seen = new Map();
  for (const r of rulings(first)) seen.set(key(r), (seen.get(key(r)) ?? 0) + 1);
  return rulings(fresh).filter(r => {
    const left = seen.get(key(r)) ?? 0;
    seen.set(key(r), left - 1);
    return left <= 0;
  });
}

/**
 * we:scripts/review-set-label.mjs#REVIEW_LABEL_TARGETS — the CLOSED set of label-swap targets `decideSetLabel`
 * understands. Exported so anything that must be TOTAL over the targets (the comment-size projection below, and
 * its enum-totality test) enumerates this one list instead of hardcoding a member — PR #1056 review, M2: the
 * `GH_COMMENT_MAX` pre-flight hardcoded `to: 'accepted'` and therefore under-counted a `clear-human` comment by
 * the 132 chars of extra chrome, so a body in the 65,405–65,536 band passed the check and `gh pr comment` then
 * failed on GitHub's cap. Under the then-current swap-first order that left an ACCEPTED PR with no `reviewed-sha`
 * marker, which `acceptanceCoversHead` fails OPEN on. #2964 reordered the writes so a first accept can no longer
 * reach that state (see `runReviewLabelCli`), but the projection still has to be total: an under-counted body now
 * costs a failed run and a lost record, and on an ALREADY-accepted PR — the one case that still swaps first — it
 * costs exactly the old partial state. Add a member here and the projection covers it automatically.
 */
export const REVIEW_LABEL_TARGETS = Object.freeze(['accepted', 'changes', 'rearm', 'clear-human', 'restamp']);

/**
 * we:scripts/review-set-label.mjs — THE #3334 REASONLESS-BOUNCE RULE, re-exported from its leaf module so this
 * file stays the one place a reader looks for what governs a label swap. The rule itself lives in
 * `we:scripts/lib/reasonless-bounce.mjs` for ONE reason, stated there in full: the other route that must hold
 * it (`we:scripts/operations/record-verdict.mjs`) asserts an EMPTY external import graph, and this file reaches
 * `node:child_process` through `computeNetDiffText`. `decideSetLabel` below is still where the refusal is
 * DECIDED; the leaf only holds the predicate that decision asks.
 */
export { REASONLESS_BOUNCE_REFUSAL, isReasonlessBounce, RENDERED_FINDINGS_HEADING, bounceEvidenceFromWriteUp };

/**
 * we:scripts/review-set-label.mjs — THE AUTOMATED-ESCALATION PARK (mutual exclusivity, #2766/#2767), re-
 * exported from `we:scripts/lib/review-escalation.mjs` for the same reason as the reasonless-bounce rule
 * above: this file is the single label home (#2644), so it stays the one place a reader looks for what
 * governs ANY label swap — including the one no `REVIEW_LABEL_TARGETS` member covers, because a park is not
 * a CLI-driven reviewer verdict at all. `merge-ai-prs.mjs`'s two ad-hoc re-park sites (test-gaming,
 * manifest-tamper) call `decideParkToHuman` directly (importing it from the leaf module, not from here — see
 * that import's own comment for why) so `review:human` is never added without also replacing every other
 * live `review:*` verdict it supersedes. `findContradictoryReviewVerdicts` is the companion DETECTOR: the
 * "check that flags any PR carrying two review verdict labels" a reader (a test, a future sweep) reaches for.
 */
export { decideParkToHuman, findContradictoryReviewVerdicts, decideContradictoryVerdictHeal, buildContradictoryVerdictHealComment };

/**
 * we:scripts/review-set-label.mjs#decideSetLabel — the PURE verdict-label decision. Given the target `to` and
 * the PR's OBSERVED labels, return the label swap. FOUR targets (the closed set is `REVIEW_LABEL_TARGETS`), each
 * with its invariant enforced HERE (unbypassable): the reviewer verdicts `accepted` / `changes`, the conveyor
 * fix-agent `rearm` (#2644, was `decideRearm`), and the #2895 gate-self `clear-human`. Every return carries
 * `keepsHuman` — whether the swap leaves `review:human` in place.
 *   • `accepted` — INVARIANT 2: REFUSED on a `review:human` PR (only a human's /review may clear the gate);
 *     a same-head red-team send-back refuses the accept without writes; otherwise adds `review:accepted`, drops the parked `review:pending` AND a stale `review:changes` (#2974 —
 *     a bounce that was fixed and re-verdicted straight to `accepted` must not still read as awaiting changes).
 *   • `changes` — a bounce lands nothing, so it is allowed regardless of the PR's state, with ONE refusal:
 *     #3334's reasonless bounce (a KNOWN zero finding count and no stated reason — see `isReasonlessBounce`).
 *     Otherwise adds `review:changes`, drops `review:pending` AND a stale `review:accepted`, but NEVER
 *     `review:human`.
 *   • `rearm` — the #2630 invariant: ONLY a live `review:changes` is re-armable (idempotent — a second call
 *     refuses cleanly); the swap is ALWAYS `review:changes → review:pending`, NEVER `review:accepted`, and
 *     NEVER removes `review:human`. The strongest thing an auto-fix can do is re-arm the review, never clear it.
 *   • `clear-human` — the #2895 gate-self clearance: the ONLY target that removes `review:human` (refused when
 *     there is no hold to clear). Nothing here checks WHO is asking — see below.
 *   • `restamp` — the #x5e2ldj re-stamp: moves NO label at all. It exists because the drain's own
 *     content-preserving rebase moves the head, which makes the acceptance markers stale, which re-parks the
 *     very PR the drain was about to land — clear, rebase, re-park, forever. `review-escalation.mjs` names this
 *     fix in its POSITION section: the drain KNOWS it produced the rebase, so it can re-stamp rather than have
 *     a gate re-derive. REFUSED unless a live `review:accepted` is already on the PR: a re-stamp may only carry
 *     an acceptance ACROSS a head move, never manufacture one.
 * @param {{to:('accepted'|'changes'|'rearm'|'clear-human'), currentLabels?:Array, findingCount?:number|null,
 *   reason?:string, humanOnlyHold?:boolean, redTeamRulingHold?:boolean, sentBackSameHead?:boolean, requireLive?:(null|'accepted'|'missing')}} o - `currentLabels` is the observed label array (string or `{name}` shape, per
 *   `hasReviewLabel`). `findingCount` and `reason` are the #3334 decision inputs: how many findings the juror
 *   raised (tri-state — `null` is UNKNOWN and never refuses) and the reason the caller stated, if any. They are
 *   ARGUMENTS, never fetched: this function is pure and stays pure. `requireLive` (#4333, `rearm` only) is the
 *   opt-in live-state precondition: `'accepted'` refuses the re-arm unless `review:accepted` is live in
 *   `currentLabels` (the caller's OWN fresh read), so a `review:changes` verdict that landed after a caller's
 *   earlier read is never swapped to pending. `missing` requires a schema-valid empty review family;
 *   its CLI also binds OPEN state and the pushed head before writing and verifies the result afterward.
 * @returns {{allowed:boolean, addLabel:string, removeLabels:string[], keepsHuman:boolean, reason:string}}
 */
export function decideSetLabel({ to, currentLabels, findingCount = null, reason = '', requireLive = null, humanCarry = null, humanOnlyHold = false, testGamingHold = false, redTeamRulingHold = false, sentBackSameHead = false, acceptanceStillCoversHead = false, humanClearedHead = false, operatorRestamp = false } = {}) {
  // we:scripts/review-set-label.mjs#decideSetLabel — only the targets in the closed set are valid.
  if (!REVIEW_LABEL_TARGETS.includes(to)) {
    throw new Error(
      `decideSetLabel: unknown verdict '${to}' — expected ${REVIEW_LABEL_TARGETS.map((t) => `'${t}'`).join(', ')}`,
    );
  }

  const isHuman = hasReviewLabel(currentLabels, REVIEW_LABELS.human);
  // PR #4631 (operator ruling 2026-10-10 ~14:20 ET, option a): the drain's own mechanical park. It needs a human or a
  // proven carry exactly like `review:human`, but it is the ONE hold `restamp` may lift (see that branch).
  const isHeldMechanical = hasReviewLabel(currentLabels, REVIEW_LABELS.heldMechanical);

  // we:scripts/review-set-label.mjs#decideSetLabel — clear-human (#2895): the ONE target that removes
  // `review:human`, and the only sanctioned way to clear a gate-self PR. It exists because #2882 closed the raw
  // label edit (rightly) without opening a replacement, leaving the single act the `review:human` tier exists to
  // enable with no way to perform it — the operator was pushed to an unrecorded `gh` call outside the flow,
  // which is exactly the attribution loss the single home was built to prevent.
  //
  // WHY A TARGET, NOT A FLAG ON `accepted` (#2895 asked for this to be decided, not defaulted): a
  // `--clear-human` flag would make INVARIANT 2 conditional — `accepted` would sometimes clear a gate-self PR —
  // so every future reader of the `accepted` branch would have to check whether the lift was passed. As its own
  // target, `accepted` stays UNCONDITIONALLY refused on a `review:human` PR (the branch below is unchanged), and
  // the clearance is impossible to reach by fumbling a flag on the ordinary accept path. A member added to a
  // single-sourced decider is hard to remove later, so the narrower shape wins.
  //
  // Nothing here checks WHO is asking, and nothing anywhere else does either — #2895 ruled the unforgeable
  // actor signal deferred (see the file header). What stands in the way of a clearance nobody asked for is the
  // honesty tax in `runReviewLabelCli` (`--actor` + `--reason` are required and are quoted verbatim into the
  // durable comment, so misuse takes a written lie rather than a silent label add) and the explicit-instruction
  // rule in `we:skills-src/review/SKILL.md`. The `allowClearHuman` opt-in is a much smaller thing than either —
  // it binds importers only, and today it binds none (see its doc on `runReviewLabelCli`). None of the three is
  // a barrier.
  if (to === 'clear-human') {
    // The operator may also clear the drain's mechanical park by hand (it is a hold a human resolves when no carry can).
    // The test-gaming hold is cleared here only for a head the review already accepted and has not sent back.
    const gamingClears = testGamingHold && hasReviewLabel(currentLabels, REVIEW_LABELS.accepted)
      && !hasReviewLabel(currentLabels, REVIEW_LABELS.changes) && !sentBackSameHead && acceptanceStillCoversHead;
    if (!isHuman && !isHeldMechanical && !humanOnlyHold && !gamingClears && !redTeamRulingHold) {
      return {
        allowed: false,
        addLabel: '',
        removeLabels: [],
        keepsHuman: false,
        reason: testGamingHold
          ? 'merge-gate test-gaming hold: the review has to accept this head first (review:accepted with a reviewed-sha for this head, no review:changes, no same-head red-team send-back) — nothing was changed'
          : 'no review:human label — nothing to clear (use --to=accepted for an ordinary parked PR)',
      };
    }
    return {
      allowed: true,
      addLabel: REVIEW_LABELS.accepted,
      // Drops the human gate AND any parked/bounced state: a cleared gate-self PR must not still read as
      // awaiting review or as a live bounce. `presentRemoveLabels` narrows this superset to what the PR carries.
      // #1920 round-2 review — ALSO strips a stale `redteam:accepted`, same reasoning as `changes`/`rearm` below:
      // that label carries no SHA marker of its own, and `clear-human` is a ROUTINE recovery ceremony that fires
      // on a RE-PARK to `review:human` — a PR touching both an engine-tier file (earning `redteam:accepted` at
      // some earlier head) and a declarative-leash/gate-self file (forcing the human hold) could otherwise carry
      // that earlier sign-off straight through a later `clear-human` clearance without the independent validator
      // ever having seen the head it is now being applied to (this is NOT the plain `accepted` target's happy
      // path, where a fresh `redteam:accepted` and a fresh `review:accepted` are meant to be stacked together for
      // the SAME head — `accepted` deliberately does NOT strip it, or the two verdicts could never coexist; see
      // gate-invariants.test.mjs INVARIANT 14/15). `clear-human` instead clears an EXPLICIT hold, like a bounce,
      // so the same "needs fresh eyes" posture applies.
      // #x01u7az — an `advisory:*` label only ever means "the independent advisory ran on a review:human PR"
      // (`we:scripts/lib/advisory-labels.mjs`'s own header). The moment `review:human` comes off, that context is
      // gone, so any advisory label still on the PR is stale by construction — never re-derived from a stale head
      // comparison, just dropped alongside the gate it was scoped to. Live bug (PR #2578, 2026-09-24): a
      // `clear-human` at 13:38:11Z left `advisory:accepted` (stamped 13:29:54Z, while still `review:human`) sitting
      // on the PR through three more review rounds with no `review:human` left to explain it.
      removeLabels: [
        REVIEW_LABELS.human, REVIEW_LABELS.heldMechanical, REVIEW_LABELS.pending, REVIEW_LABELS.changes, REVIEW_LABELS.redteamAccepted,
        REVIEW_LABELS.awaitingAdvisory, ADVISORY_LABELS.ACCEPTED, ADVISORY_LABELS.CHANGES, RULING_NEEDED_LABEL,
      ],
      keepsHuman: false,
      reason: humanOnlyHold && !isHuman && !isHeldMechanical
        ? 'merge-gate human-only hold at the live head cleared via --to=clear-human'
        : gamingClears && !isHuman && !isHeldMechanical
          ? `merge-gate test-gaming hold${redTeamRulingHold ? ' and red-team round-cap ruling' : ''} at the live head cleared via --to=clear-human; re-run the merge-gate check`
        : redTeamRulingHold && !isHuman && !isHeldMechanical
          ? 'red-team round-cap ruling at the live head recorded via --to=clear-human'
          : 'gate-self CLEARED via --to=clear-human — review:human dropped, review:accepted added; drain may merge',
    };
  }

  // we:scripts/review-set-label.mjs#decideSetLabel — rearm (#2644, folded in from the old conveyor decideRearm;
  // widened #2811 to also cover a STALE ACCEPTANCE, see below). The conveyor fix agent (a bounce repair) or a
  // ci-heal/mechanical-rebase hand-back (a re-pushed head) hands the PR back for re-review. Re-armable from
  // EITHER a live `review:changes` (the original #2630 shape) OR a live `review:accepted` (#2811) — idempotent
  // no-op otherwise, what makes a second call after the swap safe. The swap is ALWAYS →pending, NEVER adds
  // review:accepted, and NEVER removes review:human — the #2630 invariant, enforced HERE so the CLI cannot
  // route around it.
  //
  // #2811 (web-everything/web-everything PR #2811) — WHY `review:accepted` IS ALSO RE-ARMABLE NOW. A `review:accepted`
  // verdict is a claim about a SPECIFIC head; it stops being true the moment a ci-heal or a mechanical rebase
  // moves the head without anyone re-reviewing it. Before this, nothing ever un-accepted a PR whose head moved
  // that way (`ci-heal-mark.mjs`'s own header used to say, correctly for the OTHER cases: "a CI-heal repairs
  // only the CI axis — it must NEVER touch review:*"). #2811 lived through the gap that leaves: the review
  // ran (legitimately, on the `owed-ci-rerun` parallel-dispatch path — see `reconcile-core.mjs`'s own docblock)
  // and accepted a head that a LATER ci-heal push then invalidated, and the visible `review:accepted` label
  // survived onto a commit the reviewer never saw. `classifyPr` (`we:scripts/progress-board.mjs`) reads
  // `review:accepted` as phase `queued` — nothing further owed — so a stale acceptance does not just mislead a
  // human, it stops the reconcile pass from ever re-dispatching a review for the new head at all.
  //
  // THIS DOES NOT WEAKEN THE DRAIN'S OWN MERGE GATE (the residual risk to rule out, and it was already ruled
  // out before this item): `acceptanceCoversHead` (`we:scripts/lib/review-escalation.mjs`) independently
  // re-verifies the recorded `reviewed-sha` (or its content fingerprint) against the LIVE head immediately
  // before a merge, whatever the label says — `we:scripts/merge-ai-prs.mjs`'s own `decideReviewGate` comment:
  // "What stops the merge is the GATE'S VERDICT, not the label state". This rearm-widening closes the DISPATCH
  // gap (a stale-accepted PR was never re-planned for review); it is not what was standing between a stale
  // acceptance and a bad merge — that gate already held.
  if (to === 'rearm') {
    if (humanClearedHead) return { allowed: false, addLabel: '', removeLabels: [], keepsHuman: isHuman, reason: 'head carries a human clearance — a rearm never undoes it' };
    const missing = requireLive === 'missing';
    if (missing && (!Array.isArray(currentLabels) || !currentLabels.every(l => typeof (typeof l === 'string' ? l : l?.name) === 'string' && (typeof l === 'string' ? l : l.name).length > 0)
      || currentLabels.some(l => (typeof l === 'string' ? l : l.name).startsWith('review:')))) {
      return { allowed: false, addLabel: '', removeLabels: [], keepsHuman: isHuman, reason: 'missing-only re-arm requires a valid empty review family' };
    }
    // Preserve producer readiness only with a trusted acceptance of the unchanged live head.
    // Without that proof, restoring a review hold must remove the old merge clearance atomically.
    if (missing && acceptanceStillCoversHead && currentLabels.some(l => (typeof l === 'string' ? l : l.name) === READY_TO_MERGE_LABEL)) {
      return { allowed: false, addLabel: '', removeLabels: [], keepsHuman: isHuman, reason: 'missing-only re-arm preserves the producer ready-to-merge clearance' };
    }
    const wasChanges = hasReviewLabel(currentLabels, REVIEW_LABELS.changes);
    const wasAccepted = hasReviewLabel(currentLabels, REVIEW_LABELS.accepted);
    if (requireLive === 'accepted' && !wasAccepted) {
      return {
        allowed: false,
        addLabel: '',
        removeLabels: [],
        keepsHuman: isHuman,
        reason: 'review:accepted is not live — an accepted-only re-arm refuses to touch any other verdict '
          + '(#4333); nothing was changed',
      };
    }
    if (!missing && !wasChanges && !wasAccepted) {
      return {
        allowed: false,
        addLabel: '',
        removeLabels: [],
        keepsHuman: isHuman,
        reason: 'neither review:changes nor review:accepted is live — nothing to re-arm (the PR carries no '
          + 'verdict a re-push could make stale)',
      };
    }
    return {
      allowed: true,
      // #x01u7az — INVARIANT: at most ONE review:* HOLD label live at a time. `review:human` IS the hold on a
      // gate-self PR; `review:pending` is the hold on an ordinary one. Before this fix, re-arming a
      // `review:human` bounce added `review:pending` UNCONDITIONALLY, alongside the human hold that never came
      // off — the contradictory pair live on PR #2549 (2026-09-24): `review:pending` added 14:05:09Z by this
      // exact rearm path, on top of a `review:human` set 01:32:17Z and never cleared. A `review:human` PR is
      // ALREADY held; adding `review:pending` on top asserts a second, redundant hold and reads as "still
      // pending" to anything that doesn't know to check both. Only add `review:pending` when the PR is NOT
      // gate-self — the human hold on its own already says "an independent review is owed", so a rearm on a
      // `review:human` PR adds nothing. (`review:accepted` and `review:human` never coexist — `accepted` is
      // unconditionally refused on a `review:human` PR above — so `isHuman` here only ever pairs with the
      // `wasChanges` shape; kept as one condition rather than two so the two entry shapes share one rule.)
      addLabel: isHuman ? '' : REVIEW_LABELS.pending,
      // #2832 — re-arm applies a review-hold (review:pending, or review:human alone), so it must atomically
      // strip ready-to-merge: a held PR may never carry the go-ahead. `presentRemoveLabels` narrows this to the
      // labels the PR actually carries, so naming a label the PR does not carry (e.g. `changes` when this call
      // re-armed a stale `accepted`, or vice versa) is a no-op.
      // #2412 review-fix — a re-arm hands a repaired bounce back for a fresh, independent re-review (the #2630
      // invariant this function enforces); same reasoning as the `changes` branch below applies to any stale
      // `redteam:accepted` the PR still carries from before the fix.
      removeLabels: [REVIEW_LABELS.changes, REVIEW_LABELS.accepted, REVIEW_LABELS.redteamAccepted, READY_TO_MERGE_LABEL, ...RED_TEAM_STATUS_LABELS],
      keepsHuman: isHuman,
      rearmFrom: missing ? 'missing' : wasChanges ? REVIEW_LABELS.changes : REVIEW_LABELS.accepted,
      reason: missing ? 'missing review family restored to review:pending; independent review owed' : isHuman
        ? 're-armed — review:human KEPT as the sole hold (gate-self stays human-ceremony-only); review:pending '
          + 'NOT added — the human hold already says an independent review is owed (#x01u7az)'
        : wasAccepted && !wasChanges
          ? 're-armed — review:accepted→review:pending; the head moved since that acceptance and it no longer '
            + 'covers what is on the PR now (#2811); drain AI-review (or a human) re-verdicts the new head'
          : 're-armed — review:changes→review:pending; drain AI-review (or a human) re-verdicts',
    };
  }

  // we:scripts/review-set-label.mjs#decideSetLabel — restamp (#x5e2ldj): carry an EXISTING acceptance across a
  // head the drain itself moved. It adds nothing and removes nothing — the label set is already right; what
  // went stale is the markers, and those are stamped by the write path, not by this decision.
  //
  // THE REFUSALS ARE THE WHOLE GUARD. A `restamp` that could CREATE an acceptance would be a strictly worse
  // `accepted`: one that skips INVARIANT 2, skips #2844's independence check, and claims a review nobody ran.
  if (to === 'restamp') {
    // card xu7kxtt (#5472, ruling P4; PR #4631 operator ruling 2026-10-10 ~14:20 ET, option a) — the ONE way a
    // re-stamp crosses a hold: the hold is the drain's OWN mechanical park (`review:held-mechanical`, a label only the
    // drain writes, so its presence is the proof the hold is mechanical), and the operator already cleared this exact
    // net diff (`humanCarry`, the caller's proof from `decideAcceptCarryForward`: a trusted `clear-human` record whose
    // strict reviewed-diff equals the live head's, nothing after it standing against it). Live #4535: merge-queue
    // refresh fcc29ce1 → 143107a87, re-parked 14:36Z. It completes nothing new: the verdict it carries was given for
    // these exact bytes. `review:human` is NEVER crossed — it always means a person set the hold, whatever evidence
    // sits beside it — so a PR carrying both (an operator held it before, during or after the drain's park) stays held.
    if (isHeldMechanical && !isHuman && !hasReviewLabel(currentLabels, REVIEW_LABELS.changes)
      && humanCarry && humanCarry.action === 'carry' && humanCarry.human === true) {
      return {
        allowed: true,
        addLabel: REVIEW_LABELS.accepted,
        // The mechanical hold and any parked/advisory state riding on it (the superset `clear-human` drops, minus
        // `review:human`, which is not present here and is never this target's to remove).
        removeLabels: [
          REVIEW_LABELS.heldMechanical, REVIEW_LABELS.pending, REVIEW_LABELS.redteamAccepted, REVIEW_LABELS.awaitingAdvisory,
          ADVISORY_LABELS.ACCEPTED, ADVISORY_LABELS.CHANGES, RULING_NEEDED_LABEL,
        ],
        keepsHuman: false,
        humanCarried: true,
        reason: `re-stamped — the operator's clearance carried across the drain's mechanical park (${humanCarry.reason}); no review was re-run`,
      };
    }
    if (isHuman || isHeldMechanical) {
      return {
        allowed: false, addLabel: '', removeLabels: [], keepsHuman: isHuman,
        reason: (isHuman
          ? 'gate-self: review:human is uncleared — a person set it, and a re-stamp never removes it'
          : 'review:held-mechanical is uncleared — a re-stamp lifts it only on a proven carry of the operator clearance')
          + (humanCarry?.reason ? ` (carry-forward: ${humanCarry.action} — ${humanCarry.reason})` : ''),
      };
    }
    if (!hasReviewLabel(currentLabels, REVIEW_LABELS.accepted)) {
      return {
        allowed: false, addLabel: '', removeLabels: [], keepsHuman: isHuman,
        reason: 'no review:accepted label — there is no acceptance to carry across the rebase',
      };
    }
    // A PR carrying BOTH `accepted` and `changes` is the self-contradictory pair #2974 exists to prevent, and
    // the pre-existing totality sweep caught this branch leaving it standing. REFUSE rather than strip:
    // `accepted` strips a stale `changes` because a reviewer just decided; a re-stamp decides nothing, so
    // resolving the contradiction in the acceptance's favour would be this target inventing a verdict.
    if (hasReviewLabel(currentLabels, REVIEW_LABELS.changes)) {
      return {
        allowed: false, addLabel: '', removeLabels: [], keepsHuman: isHuman,
        reason: 'review:accepted and review:changes are both live (#2974) — a re-stamp carries an acceptance, '
          + 'it does not adjudicate a contradictory one; re-review the PR',
      };
    }
    return {
      allowed: true,
      addLabel: REVIEW_LABELS.accepted,
      // R907: an explicit OPERATOR restamp also drops a stale pending advisory in the same write; any other actor keeps it.
      removeLabels: operatorRestamp ? presentRemoveLabels([REVIEW_LABELS.awaitingAdvisory], currentLabels) : [],
      keepsHuman: isHuman,
      reason: 're-stamped — acceptance carried across a drain-authored rebase; no review was re-run',
    };
  }

  // we:scripts/review-set-label.mjs#decideSetLabel — INVARIANT 2: never clear review:human to accepted here.
  if (to === 'accepted' && isHuman) {
    return {
      allowed: false,
      addLabel: '',
      removeLabels: [],
      keepsHuman: isHuman,
      reason: 'gate-self: review:human is human-ceremony-only — clear via /review in a session',
    };
  }
  // PR #4631 (ruling a): the drain's mechanical park is the anti-test-gaming hold on an operator-cleared PR; an agent
  // accept never clears it (only a proven carry, `restamp`, or the operator's `clear-human`).
  if (to === 'accepted' && isHeldMechanical) {
    return {
      allowed: false, addLabel: '', removeLabels: [], keepsHuman: false,
      reason: 'review:held-mechanical is the drain\'s test-gaming park of an operator-cleared PR — it is lifted only by a proven carry (--to=restamp) or the operator (--to=clear-human)',
    };
  }

  // we:scripts/review-set-label.mjs#decideSetLabel — accepted (no human gate): the reviewer accepted →
  // add review:accepted, drop the parked review:pending AND a stale review:changes (#2974). A PR reaching
  // `accepted` may have gotten there straight from `pending`, OR via a bounce that was fixed and re-verdicted
  // without going through `rearm` first — in either case `review:changes` must not survive next to
  // `review:accepted`. `changes` (below) already strips a stale `accepted`; `accepted` was the one asymmetric
  // target, under-clearing and leaving a self-contradictory label pair that three consumers
  // (`lane-resume.mjs#land`, `pr-watch.mjs`'s `PARK_LABELS`/`isReadyToLand`, `status-board.mjs#reviewLabelOf`)
  // read raw with no accepted-first ordering of their own. `presentRemoveLabels` narrows this to labels the PR
  // actually carries, so listing `changes` unconditionally never risks an absent-label error from `gh`.
  //
  // DELIBERATELY DOES NOT strip `redteam:accepted` (unlike `clear-human`/`changes`/`rearm` above) — this is the
  // one target the ordinary engine-tier happy path relies on: the independent hardened validator's
  // `redteam:accepted` and this reviewer's `review:accepted` are meant to be STACKED for the same head
  // (gate-invariants.test.mjs INVARIANT 14), in whichever order either sign-off lands first. Stripping it here
  // would make the two verdicts unable to ever coexist — accepting would immediately erase whatever redteam
  // sign-off just landed, permanently re-parking every engine-tier PR. The residual this leaves (a SILENT new
  // commit, no bounce/re-park in between, then a plain re-accept on a now-stale `redteam:accepted`) is real but
  // narrower and is tracked separately (`backlog/xy5uey0-…md`, needs `redteam:accepted` to earn its own
  // SHA-marker producer, #2896) rather than fixed by blanket-stripping here.
  if (to === 'accepted') {
    if (sentBackSameHead) {
      return {
        allowed: false, addLabel: '', removeLabels: [],
        keepsHuman: isHuman,
        reason: 'accept refused — same-head red-team send-back stands or its evidence is unreadable; push the fix or retry the evidence read before accepting; nothing was changed',
      };
    }
    return {
      allowed: true,
      addLabel: REVIEW_LABELS.accepted,
      removeLabels: [REVIEW_LABELS.pending, REVIEW_LABELS.changes, RULING_NEEDED_LABEL],
      keepsHuman: isHuman,
      reason: 'accepted — reviewer accepted; drain may merge',
    };
  }

  // ── THE REASONLESS-BOUNCE REFUSAL (#3334) ──────────────────────────────────────────────────────────────────
  // WHY IT IS HERE AND NOT IN A CALLER. #1572 put this rule in `we:scripts/operations/review-pr.mjs`'s `record`
  // step, which protects exactly the one route that runs it. The other two sanctioned write paths —
  // `we:scripts/operations/record-verdict.mjs` (the transport for a host that cannot authenticate to GitHub,
  // i.e. every cloud runner) and this file's own CLI — carried no such check, and a real reasonless bounce
  // landed on PR #1593: "✅ pass — no blocking findings … Findings (0) … _No findings._" directly above
  // "Decision: `changes`", with no reason anywhere. #2644 made this file the SINGLE HOME of the label swap and
  // INVARIANT 2 already lives here; the guard belongs beside it, where every route passes through it.
  //
  // A rule enforced in one caller of a single-home function is not enforced — it is merely usually encountered.
  //
  // THE NEGATIVE DIRECTION IS THE RISK, so the condition is as narrow as it can be (`isReasonlessBounce`): a
  // bounce carrying ANY finding needs no reason (the findings ARE the reason, and they are already rendered),
  // a bounce carrying a reason needs no findings, and an UNKNOWN finding count never refuses at all. A guard
  // that also blocked legitimate bounces would be worse than the hole it closes.
  if (isReasonlessBounce({ to, findingCount, reason })) {
    return {
      allowed: false,
      addLabel: '',
      removeLabels: [],
      keepsHuman: isHuman,
      reason: REASONLESS_BOUNCE_REFUSAL,
    };
  }

  // we:scripts/review-set-label.mjs#decideSetLabel — changes: a bounce is otherwise always allowed (regardless
  // of human/pending). It adds review:changes and drops BOTH review:pending AND a stale review:accepted (a
  // bounce must never leave the PR looking accepted), but NEVER removes review:human — a bounce lands nothing,
  // so the human gate stays until a human clears it.
  return {
    allowed: true,
    addLabel: REVIEW_LABELS.changes,
    // #2832 — a bounce applies a review-hold (review:changes), so it must atomically strip ready-to-merge too
    // (alongside the stale pending/accepted): a held PR may never carry the go-ahead. `presentRemoveLabels`
    // narrows to what the PR actually carries, so listing ready-to-merge is a no-op when it is absent.
    // #2412 review-fix (adversarial round 1, finding 3) — ALSO strips a stale `redteam:accepted`: that label
    // carries no SHA/fingerprint of its own (unlike `review:accepted`'s `acceptanceCoversHead` apparatus — the
    // independent validator's producer plumbing is #2896's still-open concern), so nothing else in the gate can
    // tell a `redteam:accepted` that covers THIS diff from one left over from before a bounce sent it back for
    // changes. A bounce is the one unambiguous "this diff is not good as-is" signal available today; leaving the
    // old sign-off in place would let a re-accept after the fix ride on a validator verdict that never saw it.
    // #4967 — ALSO strips both `advisory:*` labels (ACCEPTED and CHANGES — the whole `ADVISORY_LABELS` enum): it described the review BEFORE this send-back, so leaving it
    // makes the PR contradict itself (live case PR #3490: `review:changes` + `review:human` +
    // `advisory:accepted` at once). `review:human` stays — a human approval is still owed after the fix.
    removeLabels: [
      REVIEW_LABELS.pending, REVIEW_LABELS.accepted, REVIEW_LABELS.redteamAccepted, READY_TO_MERGE_LABEL,
      ADVISORY_LABELS.ACCEPTED, ADVISORY_LABELS.CHANGES,
    ],
    keepsHuman: isHuman,
    reason: 'changes — author lane fixes hot-context and re-pushes',
  };
}

/**
 * we:scripts/review-set-label.mjs#presentRemoveLabels — narrow a decision's `removeLabels` to only those the PR
 * ACTUALLY carries, so `gh pr edit --remove-label` is never handed an absent label (which errors). Pure — the
 * CLI intersects the decider's superset of removals against the observed labels before shelling out. Order and
 * de-dup follow `removeLabels`.
 * @param {string[]} removeLabels - the decision's requested removals
 * @param {Array} currentLabels - the PR's OBSERVED labels (string or `{name}` shape, per `hasReviewLabel`)
 * @returns {string[]}
 */
export function presentRemoveLabels(removeLabels, currentLabels) {
  return (Array.isArray(removeLabels) ? removeLabels : []).filter((l) => hasReviewLabel(currentLabels, l));
}

/**
 * WHERE A `--body-file` MAY LIVE (#2897). PURE over injected roots, so both directions are testable.
 *
 * THE GUARD STAYS; ONLY THE ALLOWLIST WIDENS. The file's contents are published to a PUBLIC PR and cannot be
 * unpublished, so an unconstrained path turns a review CLI into an exfiltration primitive. That is why the
 * check exists and why this does not remove it.
 *
 * WHAT WAS WRONG WITH IT: the roots were `process.cwd()` and `tmpdir()` compared as written. On macOS
 * `tmpdir()` is a PER-USER folder under `/var/folders/…`, so the conventional shared `/tmp` was refused — and
 * so was an agent session scratchpad. `/tmp` is itself a symlink to `/private/tmp` there, so even naming the
 * real temp dir could be refused on SPELLING. A caller who cannot use the sanctioned flag hand-rolls a
 * comment instead, which is precisely the bypass #2882 was built to close: a usability defect that pushes
 * people off the safe path is a safety defect one step removed.
 *
 * SYMLINKS ARE RESOLVED ON BOTH SIDES, and the target side resolves its DEEPEST EXISTING ANCESTOR before
 * rejoining the tail that does not exist yet. The file need not exist — reporting "outside the allowlist" for
 * a missing one would name the wrong problem, and the unreadable-file error downstream is clearer — but a
 * path whose parents are also missing must still be compared in resolved form, or a caller writing to a fresh
 * scratch directory under a symlinked root is refused on spelling. A root that does not resolve is dropped
 * rather than compared as written, so a platform without `/tmp` simply has one fewer root.
 *
 * @param {string} abs - the already-resolved absolute path to the body file.
 * @param {string[]} roots - candidate root directories.
 * @returns {{ok: true} | {ok: false, roots: string[]}}
 */
export function checkBodyFileLocation(abs, roots) {
  const real = (p) => { try { return realpathSync(p); } catch { return null; } };
  // RESOLVE THE DEEPEST ANCESTOR THAT EXISTS, then rejoin the tail that does not. Resolving only the immediate
  // parent left the literal path whenever an intermediate directory was absent — and a LITERAL path compared
  // against RESOLVED roots is exactly the spelling mismatch this widening exists to end: on macOS
  // `/tmp/scratch/verdict.md` under a not-yet-created `scratch/` was refused against a root resolved to
  // `/private/tmp` (review-pr correctness juror on PR #1495). A caller writing to a fresh scratch directory is
  // the ordinary case, not an exotic one.
  const resolveDeepest = (p) => {
    const tail = [];
    for (let dir = p; ; dir = dirname(dir)) {
      const hit = real(dir);
      if (hit) return tail.length ? join(hit, ...tail.reverse()) : hit;
      if (dirname(dir) === dir) return p;   // walked to the root and nothing resolved
      tail.push(basename(dir));
    }
  };
  const allowed = [...new Set(roots.map(real).filter(Boolean))];
  const target = resolveDeepest(abs);
  const ok = allowed.some((root) => target === root || target.startsWith(root + sep));
  return ok ? { ok: true } : { ok: false, roots: allowed };
}

/** The roots a `--body-file` may sit under. `/tmp` is listed EXPLICITLY because on macOS it is neither
 *  `tmpdir()` nor a prefix of it, and it is where callers actually write. */
export const bodyFileRoots = (cwd = process.cwd(), tmp = tmpdir()) => [cwd, tmp, '/tmp'];

/**
 * we:scripts/review-set-label.mjs#decideRestampHumanClearance — #x9krtkb: does THIS restamp owe a carried human
 * clearance? PURE, extracted from `runReviewLabelCli`'s inline call site for the same reason
 * `shouldReparkForTestTampering` was pulled out of its own inline call site in
 * `we:scripts/lib/review-escalation.mjs`: the DECISION, not just the marker parsing beneath it, needs its own
 * unit tests, and there is no end-to-end drain fixture this repo runs that could exercise it otherwise.
 *
 * THE BUG THIS CLOSES, live on PR #2572 (2026-09-24): a human ran `--to=clear-human`; the drain's own
 * content-preserving rebase moved the head a minute later; the drain's `restamp` carried `reviewed-sha` /
 * `reviewed-diff` / `reviewed-contribution` forward but never `cleared-human` — because the restamp path had no
 * visibility into the PR's comments at all (see `we:scripts/lib/review-label-provider.mjs`'s `PR_STATE_FIELDS`,
 * which now includes `comments`). The next drain pass's anti-test-gaming gate
 * (`shouldReparkForTestTampering`/`parseLatestHumanClearedSha`, both in `we:scripts/lib/review-escalation.mjs`)
 * then saw the LATEST accept-shaped comment (the restamp itself) carrying no human coverage and re-parked
 * `review:human` — undoing the clearance on every rebase, forever.
 *
 * Returns non-null (the carry is owed) ONLY when BOTH:
 *   1. the LATEST accept-shaped comment on the PR was itself a `--to=clear-human` ceremony
 *      (`parseLatestHumanClearedSha` — bound to THAT ONE comment, never an older clearance a later plain accept
 *      could otherwise inherit; see that function's own docstring for why the binding matters), AND
 *   2. the content that clearance covered is PROVABLY unchanged at the new head — reusing
 *      `acceptanceCoversHead`'s existing diff/contribution-equivalence escape (#x169fqe/#x9xqexm) rather than
 *      trusting the caller's own "this was a content-preserving rebase" classification a second time. The SHA
 *      branch of that check never fires here (a restamp exists BECAUSE the head moved relative to the accepted
 *      one), so this is always the diff-or-contribution escape — the exact mechanism `restamp` was built around,
 *      now also gating the marker carry.
 *
 * FAILS CLOSED, like everything else `restamp` touches: a missing/unparseable fingerprint on either side falls
 * straight through `acceptanceCoversHead` to `covers: false`, so an unproven case returns `null` — no human
 * marker is minted, matching `decideSetLabel`'s own restamp posture (it can carry an acceptance forward, never
 * invent one). A restamp of a PLAIN agent accept never even reaches the coverage check: `humanClearedSha` is
 * `null` for it, so this returns `null` immediately — a restamp of a plain accept ALWAYS stays plain.
 *
 * @param {{comments:Array, headSha:string, headDiff:string}} o - `comments` is the PR's raw `gh pr view
 *   --json comments` array. `headSha` is the head this restamp is stamping (post-#x9krtkb bug-2 fix, the
 *   caller-asserted `--new-head` when supplied, never a racy re-read). `headDiff` is the FRESH net diff text (or
 *   precomputed fingerprint) this restamp already computed against that head, reused rather than re-fetched.
 * @returns {{actor:string, sha:string, sourceId?:string}|null}
 */
export function decideRestampHumanClearance({ comments, headSha, headDiff } = {}) {
  const humanClearedSha = parseLatestHumanClearedSha(comments);
  if (!humanClearedSha) return null;
  // The fingerprints and actor come from the comment the shared scan accepted, never a rejected carrier's markers.
  const accepted = latestHumanClearanceComment(comments);
  const coverage = acceptanceCoversHead({
    acceptedSha: humanClearedSha,
    headSha,
    acceptedDiff: parseReviewedDiff(accepted ? [accepted] : []),
    headDiff,
    acceptedContribution: parseReviewedContribution(accepted ? [accepted] : []),
    headContribution: headDiff,
  });
  if (!coverage.covers) return null;
  const clearance = parseOperatorClearance(accepted ? [accepted] : []);
  const sourceId = latestHumanClearanceSourceId(comments);
  return { actor: clearance ? clearance.actor : 'the operator', sha: humanClearedSha, ...(sourceId ? { sourceId } : {}) };
}

// ── APPROVAL-TIME PREVENTION FILING (operator, 2026-09-27) ──────────────────────────────────────────────────
// "prevention outstanding should be filed by default on approval." See `we:scripts/lib/approval-prevention-
// notice.mjs`'s header for the full ruling, the three gaps it closes, and why a `prevention-outstanding`
// VERDICT itself is deliberately out of scope here (#2766 already owns that end to end).

/**
 * A finding's OWN prevention text can name a BETTER parent than the generic catch-all (#4075, "conveyor
 * hardening — 2026-09-24 incident follow-ups", the operator's own default for exactly this kind of mechanically-
 * filed follow-up). PURE. Matched narrowly — "parent #N" / "epic #N" / "under #N", case-insensitive — so an
 * UNRELATED "#N" the prevention prose happens to cite (a PR number, an issue it references in passing) is never
 * mistaken for a naming. The FIRST such naming across the findings wins, for a deterministic, single result even
 * when several findings each name one.
 *
 * @param {Array<{prevention?: string}>} findings
 * @returns {string} a backlog item number, or `'4075'` when none of the findings name a better one.
 */
export function derivePreventionParent(findings) {
  const NAMED_PARENT_RE = /\b(?:parent|epic|under)\s*#(\d+)\b/i;
  for (const f of (Array.isArray(findings) ? findings : [])) {
    const m = NAMED_PARENT_RE.exec(String(f?.prevention ?? ''));
    if (m) return m[1];
  }
  return '4075';
}

/**
 * #4317 — THE LANDING SEAM: hands the composed card off to a DETACHED job
 * (`we:scripts/operations/land-prevention-card.mjs`) rather than shelling `file-item` INLINE the way this
 * function used to. THE INCIDENT THAT CHANGED THIS: `runReviewLabelCli` runs wherever a PR got reviewed —
 * routinely a read-only daemon clone (`we:scripts/lib/daemon-clone-registry.mjs`), never committed to and
 * never pushed. Filing `file-item` directly there wrote a real `backlog/x*.md` file into that checkout's
 * working tree and stopped — exactly what `file-item`'s own header warns landing is NOT: "landing is a
 * separate three-call sequence (file-item, verify, open-pr) the filing hook never runs." The file then sat
 * UNTRACKED forever: the daemon rebuild's own dirty check reads `git status --untracked-files=no` by design
 * (an untracked sidecar must never block a rebuild), so nothing ever surfaced it either. Live 2026-09-28: 22
 * such orphans in `wev-review-daemon`, 1 in `wev-control`, dating to PR #2807.
 *
 * A THIN PASS-THROUGH (#4493) — every "why detached", `num`/`rel`-null, and `retractTo` detail this function
 * used to document in full now lives on {@link module:prevention-landing-job.spawnPreventionLandingJob} itself,
 * the shared leaf this delegates to; read it there rather than in two places that could drift.
 *
 * @param {{title:string,kind:string,size:string,digest:string,scope:string,parent:string,queue:string,
 *   retractTo?:{repo:string,pr:(number|string),headSha:string}}} input
 * @param {{spawnDetached?: Function, logPathFor?: Function, runScript?: string, root?: string,
 *   resolveSettingsEnv?: Function}} [o] - forwarded verbatim; kept as this function's own param names (not just
 *   a re-export) so every existing caller/test here is unaffected by the #4493 extraction.
 * @returns {{ok:boolean, num:(number|null), rel:(string|null), error:(string|null), handle?:string}}
 */
export function fileApprovalPreventionCard(input, opts = {}) {
  return spawnPreventionLandingJob(input, opts);
}

/**
 * THE CARD-SIDE IDEMPOTENCY LOOKUP (PR #2805 review, codex-correctness finding) — has an approval already filed
 * a card carrying `key` ({@link buildApprovalPreventionKey}, written into the card body by the builder)? Scans
 * `<root>/backlog/*.md`, the directory `file-item` writes into. `root` defaults to this process's cwd — THIS
 * checkout's own `backlog/`, which {@link fileApprovalPreventionCard} (#4317) no longer writes into directly:
 * this lookup only ever finds a hit when a PAST run's card, filed in its own lane and landed via a real PR,
 * has since reached THIS checkout too (e.g. a daemon rebuild that pulled past it). Only called on the rare
 * path where a card is owed and no trusted PR marker exists.
 * Never throws: an unreadable directory or file reads as "not found".
 *
 * LIMIT: this sees only THIS checkout's `backlog/` (plus whatever has already reached it from `main`). A retry
 * run from a different checkout, before the first card has landed on `main`, can still file a second card.
 *
 * @param {string} key
 * @param {{root?: string}} [o]
 * @returns {{num: (number|string|null), rel: string}|null}
 */
export function findApprovalPreventionCardOnDisk(key, { root = process.cwd() } = {}) {
  if (!key) return null;
  let names;
  try { names = readdirSync(join(root, 'backlog')); } catch { return null; }
  for (const name of names.filter((n) => n.endsWith('.md')).sort()) {
    let text;
    try { text = readFileSync(join(root, 'backlog', name), 'utf8'); } catch { continue; }
    if (text.includes(key)) {
      // The id before the first `-`: a legacy number (`0101-…`) or a hash id (`x3k9ab2-…`, `backlog/id.mjs`).
      const id = /^([^-]+)-/.exec(name)?.[1] ?? null;
      return { num: id && /^\d+$/.test(id) ? Number(id) : id, rel: `backlog/${name}` };
    }
  }
  return null;
}

/**
 * THE APPROVAL-TIME MECHANICAL FILING STEP ITSELF — called from `runReviewLabelCli`, ONLY for `to === 'accepted'`
 * or `to === 'clear-human'`, and only AFTER the label swap + durable comment have ALREADY landed (see the call
 * site): a filing failure here can therefore NEVER cost the approval that already happened. Reported LOUDLY to
 * stderr on failure (never swallowed silently) — the same posture this file already uses for its ledger write
 * and its delegation-trial log two blocks below, both of which are also "the approval already happened, this is
 * a best-effort side record" writes.
 *
 * IDEMPOTENT: {@link hasApprovalPreventionMarkerForHead} is checked against `prComments` — the PR's comments AS
 * OF THE READ AT THE TOP OF THIS RUN — before filing, and {@link buildApprovalPreventionMarker}'s marker is
 * posted as its own tiny comment after a successful file, so a LATER run (a repeated `--to=clear-human`, an
 * operator re-running the ceremony, a `restamp`) sees the marker on ITS OWN fresh read and never files twice
 * for the same head. The marker is the fast path, not the only record: the card body itself also carries
 * {@link buildApprovalPreventionKey}'s key, and `findFiledApprovalPrevention` looks it up before filing — so when
 * the marker post failed after a successful file, a retry re-posts the marker for the EXISTING card instead of
 * filing a second one (PR #2805 review).
 *
 * @param {{to:string, repo:string, pr:(number|string), headSha:string, commentBody:string,
 *   prComments:Array<object>, provider:object, fileApprovalPrevention:(input:object)=>object,
 *   findFiledApprovalPrevention?:(key:string)=>({num:(number|null), rel:string}|null)}} o
 */
export function runApprovalPreventionFiling({
  to, repo, pr, headSha, commentBody, prComments, provider, fileApprovalPrevention,
  findFiledApprovalPrevention = findApprovalPreventionCardOnDisk,
}) {
  const selection = selectApprovalPreventionFindings({ to, commentBody, prComments, headSha });
  if (!selection) return;
  if (hasApprovalPreventionMarkerForHead(prComments, headSha)) return;
  const subject = `${repo}#${pr}`;
  const key = buildApprovalPreventionKey({ repo, pr, headSha });
  const existing = findFiledApprovalPrevention(key);
  const filed = existing
    ? { ok: true, num: existing.num, rel: existing.rel, error: null }
    : fileApprovalPrevention({
      ...buildApprovalPreventionFilingInput({
        repo,
        pr,
        findings: selection.findings,
        parent: derivePreventionParent(selection.findings),
        source: selection.source,
        key,
      }),
      // Where a landing job that fails after spawning posts its retraction (`fileApprovalPreventionCard`).
      retractTo: { repo, pr, headSha },
    });
  if (!filed.ok) {
    process.stderr.write(
      `review-set-label: approval-time prevention filing for ${subject} FAILED (the approval above already `
      + `landed and is UNAFFECTED) — ${filed.error}\n`,
    );
    return;
  }
  const marker = buildApprovalPreventionMarker({ headSha });
  // #4317 — `filed.rel`/`filed.num` are known IMMEDIATELY only on the on-disk-hit path (a past run's card has
  // already reached this checkout); the ordinary path spawns a detached landing job (see
  // `fileApprovalPreventionCard`) and knows only that job's `pid:<n>` handle at comment-post time. Either
  // phrasing records a real, checkable fact — never a guess at a number that does not exist yet.
  const landedDesc = filed.rel
    ? `${filed.rel} (#${filed.num ?? '?'})`
    : `queued for landing via a lane (tracking ${filed.handle ?? 'an untracked job'})`;
  // The job marker lets a landing job that later FAILS retract exactly this marker (see
  // `buildApprovalPreventionJobMarker`), so the next approval on this head files again.
  const jobMarker = filed.session ? buildApprovalPreventionJobMarker(filed.session) : '';
  const noteBody = `${marker}${jobMarker ? ` ${jobMarker}` : ''}\nFiled the prevention guard(s) owed by ${subject}'s independent review, `
    + `mechanically, on approval (operator rule, 2026-09-27) — ${landedDesc}.`;
  try {
    provider.postComment(repo, pr, noteBody);
  } catch (e) {
    process.stderr.write(
      `review-set-label: ${subject}'s approval-time prevention card ${filed.rel ?? filed.handle ?? filed.num} filed OK, but its `
      + `marker comment failed to post (a LATER run may attempt to re-file) — ${ghErr(e, String(e))}\n`,
    );
  }
}

/**
 * Is a red-team break held at the round cap on this head, awaiting the operator's ruling? Reads the verified
 * standing-ruling scope (PR #5758), so an automatic grant that reopened the send-back counts exactly as it does in the
 * gate: the fixer then owns the break and there is no ruling to clear. Unreadable scope = no automatic credit.
 */
export function redTeamRulingHeld({ repo, pr, headSha, labels, comments, setting, readGrantScope = standingRulingScope }) {
  let standingRuling = null;
  try { standingRuling = readGrantScope({ repo, pr: { number: Number(pr), headRefOid: headSha, comments } }) ?? null; } catch { standingRuling = null; }
  return redTeamRulingNeeded({ number: Number(pr), headRefOid: headSha, labels, comments }, setting, { repo, standingRuling }) !== null;
}

/**
 * we:scripts/review-set-label.mjs#runReviewLabelCli — the SHARED review-label CLI harness (#2644). Both this
 * file's reviewer-verdict CLI and the conveyor `rearm-review.mjs` run this SAME observe→decide→write→re-read arc
 * against `gh`; only three things differ and they arrive as config (exactly the deltas #2644 names):
 *   • `defaultActor` — who the durable comment is attributed to;
 *   • `buildComment({ to, actor, decision }) => string` — the comment body;
 *   • `repoOptional` — when true a missing `--repo` is derived from the cwd repo (`gh repo view`; the fix agent
 *     runs inside its own lane clone, so cwd IS the PR's repo); when false `--repo` is required.
 * `fixedTo` pins the verdict (rearm) or, when null, the harness parses + validates `--to` (accepted/changes).
 * The printed payload shapes stay the caller's, via `successResult`/`refusalResult`. Impure (shells gh); the
 * PURE `decideSetLabel` above owns every invariant, so this harness only moves bytes.
 *
 * Fails closed on INPUT — every input is validated BEFORE any gh mutation. It does NOT promise atomicity, and
 * saying it did was false (#2964): the swap and the durable comment are two non-atomic `gh` calls, so a gh error
 * between them exits non-zero with ONE of the two already landed. What #2964 bought is that the half left behind
 * is the SAFE one to lose — comment first on a PR that is not yet accepted (an orphan marker is never read), swap
 * first on one that already is (an orphan marker there would freshen the #2409 gate's coverage for an acceptance
 * that never landed). See the ordering block in the body for the full argument; the seam is not sealed, only
 * pointed the safe way.
 *
 * `allowClearHuman` is the opt-in for the #2895 gate-self clearance. SAY WHAT IT ACTUALLY IS (PR #1056 review,
 * round 4 — the earlier wording over-claimed): it binds IMPORTERS ONLY, and today it binds nobody. This file's
 * own `IS_CLI` block passes `true` unconditionally, so EVERY shell caller of this CLI is opted in and the flag
 * constrains nothing on a command line. The one importer of this harness, `we:scripts/conveyor/rearm-review.mjs`,
 * pins `fixedTo: 'rearm'` and so could never reach `clear-human` by relaying an argv anyway; and nothing else
 * reaches the target at all — `we:scripts/lib/auto-land-seam.mjs#buildSetLabelArgs` builds a literal
 * `--to=accepted`. What the boolean buys is narrow and forward-looking: a FUTURE importer that forwards argv it
 * did not vet (the #2945 console is the next candidate) cannot land on `clear-human` unless it names the
 * capability in its own source, where a reviewer reads it. It is NOT a trust boundary and NOT a barrier — it is
 * an ordinary parameter of an exported function, so an importer that wants it just passes it. That is accepted,
 * because #2895 ruled the unforgeable signal deferred (file header); the mitigation is the honesty tax below,
 * not this boolean. It is deliberately a DUMB BOOLEAN rather than an injected predicate — a caller may declare a
 * capability, never supply a verdict (PR #1056 review, B2).
 * @param {{argv?:string[], fixedTo?:string|null, defaultActor:string, repoOptional?:boolean, usage:string,
 *   allowClearHuman?:boolean,
 *   buildComment:(o:{to:string,actor:string,decision:object,headSha:string,reason:string,
 *     humanClearance?:{actor:string,sha:string,sourceId?:string}|null})=>string,
 *   successResult:(o:{pr:number,to:string,decision:object,labels:string[]})=>object,
 *   refusalResult:(o:{pr:number,decision:object})=>object,
 *   emit?:(line:string)=>void}} cfg
 *
 * `emit` is the stdout writer, and it is INJECTED for one reason (#3061): the production default drains
 * SYNCHRONOUSLY (`writeAllSync`), because `write(payload); process.exit()` truncates to the pipe buffer when a
 * parent captures stdout. A synchronous `fs.writeSync(1, …)` is invisible to a test that captures by
 * monkey-patching `process.stdout.write` — and it should be: that patch never touched a pipe, so it could
 * never have caught the truncation it looks like it is testing. An in-process caller passes its own collector
 * instead of pretending to own fd 1.
 */
/**
 * A human `clear-human` ruling supersedes the review panel's own open confirm ask ("Record which verdict?") for the SAME
 * PR at the SAME head: that run stays `pending` forever and the red-team queue reads it as `review-unfinished` (live
 * #6381 #6595 #6637 #6633). Answer it `abstain` (writes nothing) through the operation's own resume path. A run on another
 * head, another PR, or with any other pending ask is never touched. If the abstain was already recorded but its
 * pending ledger-events effect records a human attempt, resume without another answer, provided every other effect is applied.
 * Optional ids restrict reads to indexed run files; omitted ids retain the full directory scan.
 * Best effort: a failure never undoes the clearance.
 */
const defaultAbstainResume = id => {
  const res = spawnSync(process.execPath, [join(dirname(fileURLToPath(import.meta.url)), 'operations', 'run.mjs'),
    'review-pr', `--resume=${id}`, '--answer=abstain'], { encoding: 'utf8', timeout: 120_000 });
  return res.status === 0;
};
const defaultEffectResume = id => {
  const res = spawnSync(process.execPath, [join(dirname(fileURLToPath(import.meta.url)), 'operations', 'run.mjs'),
    'review-pr', `--resume=${id}`], { encoding: 'utf8', timeout: 120_000 });
  return res.status === 0;
};
export function closeConfirmRunsAfterClearance({ repo, pr, headSha, ids, dir = resolveRunsDir(), resume = defaultAbstainResume, resumeEffect = defaultEffectResume } = {}) {
  const out = { closed: [], failed: [] };
  if (!/^[0-9a-f]{40}$/i.test(String(headSha || ''))) return out;
  let names;
  try {
    names = ids === undefined ? readdirSync(dir)
      : (Array.isArray(ids) ? ids : []).filter(id => typeof id === 'string' && !/[\\/]/.test(id)).map(id => `${id}.json`);
  } catch { return out; }
  for (const name of names) {
    if (!name.startsWith('review-pr-') || !name.endsWith('.json')) continue;
    let text;
    try { text = readFileSync(join(dir, name), 'utf8'); } catch { continue; }
    if (!text.includes('"confirm"') || !text.toLowerCase().includes(String(headSha).toLowerCase())) continue;
    let r;
    try { r = JSON.parse(text); } catch { continue; }
    if (r?.op !== 'review-pr' || name !== `${r.id}.json` || r.input?.repo !== repo || Number(r.input?.pr) !== Number(pr)) continue;
    if (String(r.findings?.read?.netBasis?.rev || '').toLowerCase() !== String(headSha).toLowerCase()) continue;
    let settle;
    if (r.pending?.kind === 'confirm') settle = resume;
    else if (r.pending?.kind === 'effect' && r.pending.step === 'ledgerEvents'
      && r.findings?.confirm === 'abstain' && Array.isArray(r.effects)
      && r.effects.some(effect => effect?.type === 'review.ledger-events' && effect.step === 'ledgerEvents'
        && effect.status === 'pending' && effect.lastAttemptBy === 'human' && Number(effect.humanAttempts) >= 1)
      && r.effects.every(effect => effect?.status === 'applied'
        || (effect?.type === 'review.ledger-events' && effect.step === 'ledgerEvents'
          && effect.status === 'pending'))) settle = resumeEffect;
    else continue;
    let ok = false;
    try { ok = settle(r.id) === true; } catch { ok = false; }
    (ok ? out.closed : out.failed).push(r.id);
  }
  return out;
}

// Only the real gh-backed provider may trigger the live merge-gate refresh; an injected (test/fake) provider never does.
const liveGhProviders = new WeakSet();
const createLiveGhProvider = () => { const p = createGhProvider(); liveGhProviders.add(p); return p; };

export function runReviewLabelCli({
  argv = process.argv.slice(2),
  fixedTo = null,
  defaultActor,
  repoOptional = false,
  usage,
  buildComment,
  successResult,
  refusalResult,
  allowClearHuman = false,
  readHumanOnlyHold = defaultReadHumanOnlyHold,
  readTestGamingHold = defaultReadTestGamingHold,
  // The findings write-up, so this function can REFUSE an empty bounce (see the `--to=changes` guard below).
  // The rendered comment still gets its body from the caller's `buildComment` closure — this is the same text,
  // handed over separately so the refusal lives with the other pre-flight validation instead of in one CLI
  // shell that no in-process caller runs. A caller that omits it is treated as having supplied nothing.
  verdictBody = '',
  emit = (line) => writeAllSync(1, line),
  // THE FORGE SEAM (#x8xf5rl). Defaults to `gh`, byte-identical to the inline calls this replaced.
  // Injected so the WRITE ARC — above all the #2964 ordering below — is assertable without `gh`,
  // which it never was: the suite could only reach this function's pure helpers and its refusals.
  provider = createLiveGhProvider(),
  refreshGate = undefined,
  // Pinned re-arm marker retries are bounded to three attempts; tests inject a no-op delay.
  rearmRetrySleep = sleepSyncMs,
  readTrialStore = readStore,
  logTrialFn = logDelegationTrial,
  trialLogIo = {},
  // #4258-shape — the approval-time prevention-filing seam (see `runApprovalPreventionFiling` above). Injected
  // for the same reason `provider` is: a test asserts the DECISION (what would be filed, and when) without a
  // real `file-item` subprocess ever running.
  fileApprovalPrevention = fileApprovalPreventionCard,
  findFiledApprovalPrevention = findApprovalPreventionCardOnDisk,
  // #4708 — the referral gate's read seams (`readRuns`, `readNetDiff`), injected only by tests; production reads the
  // local run store and git, exactly as `assertMandatoryReferralsCleared` defaults.
  referralOptions = {},
  // #5649 — the ledger sink for the `approval` row beside a `clear-human` verdict; injected only by tests (a refused
  // append), production writes through the same `appendVerdict` the verdict row uses.
  appendApproval = appendVerdict,
  // Verdict append seam also exercises thrown transport failures before the label swap.
  appendLedgerVerdict = appendVerdict,
  closeConfirmRuns = closeConfirmRunsAfterClearance,
  // The fix daemon's wake signal after a `review:changes` write; injected by tests so no run touches a real mailbox.
  signalFix = signalFixDispatch,
  // PR #5758 — the read-time verified standing-ruling scope, so the red-team ruling check credits an automatic round
  // grant exactly as the gate does. Unreadable = no automatic grant credit (the operator grants still count).
  readGrantScope = standingRulingScope,
  // Which repository the process is standing in; the CLI hands over the real read.
  readCheckoutRepo = null,
} = {}) {
  // Shadows the module-level `fail` so EVERY refusal inside this function goes to the
  // injected emitter too. Without this the guards print past an in-process caller's collector (#3061); the
  // module-level one stays for the CLI bootstrap below, which owns fd 1 for real.
  const fail = (message, code = 2) => { emit(`${JSON.stringify({ error: message })}\n`); process.exit(code); };
  const failSelfClear = (message, observedReview) => {
    emit(`${JSON.stringify({ error: message, observedReview })}\n`);
    process.exit(1);
  };
  let repo = (argv.find((a) => a.startsWith('--repo=')) || '').slice('--repo='.length);
  const actorArg = (argv.find((a) => a.startsWith('--actor=')) || '').slice('--actor='.length);
  const actor = actorArg || defaultActor;
  let clearReason = (argv.find((a) => a.startsWith('--reason=')) || '').slice('--reason='.length).trim();
  // #3007 — the SURFACE, read here so the ledger row can record it. The rendered COMMENT gets its channel
  // from the caller's `buildComment` closure (#2898); this read is only for the durable row, and it is the
  // same argv flag, so the two can never name different surfaces.
  const channelArg = (argv.find((a) => a.startsWith('--channel=')) || '').slice('--channel='.length);
  const pr = argv.find((a) => /^\d+$/.test(a));
  const to = fixedTo || (argv.find((a) => a.startsWith('--to=')) || '').slice('--to='.length);
  // #x9krtkb (bug 2) — `restamp`'s ONE caller (`restampAcceptance`, `we:scripts/merge-ai-prs.mjs`) already knows
  // the exact new head: it is the drain's OWN `git push`, computed locally, not a re-read. Before this it threw
  // that value away past `--reason`'s free text and let `runReviewLabelCli` re-derive the head from a fresh
  // `gh pr view` a few lines below — which races GitHub's OWN propagation of the push it had just accepted.
  // Observed live on PR #2572 (2026-09-24): a restamp six seconds after the push still read the PRE-rebase head.
  // `--new-head` is the fix: an explicit, caller-asserted override that WINS over the re-read for `restamp`
  // only. Optional and validated here (fail closed on a malformed SHA) so a caller who does not have it yet —
  // there are none in this repo, but nothing stops a future one — still gets the pre-#x9krtkb re-read fallback.
  const newHeadArg = (argv.find((a) => a.startsWith('--new-head=')) || '').slice('--new-head='.length).trim();
  // #xan09na — opt-in head-bound carry. Legacy drain callers remain a separate migration.
  const expectHeadFlag = argv.find((a) => a === '--expect-head' || a.startsWith('--expect-head='));
  const expectedHead = expectHeadFlag?.slice('--expect-head='.length).toLowerCase();
  // Held item 177 — opt-in PINNED ACCEPT (`--to=accepted --expect-head=<sha> --expect-fingerprint=<sha256>`): the caller
  // compared one commit's net diff to an accepted fingerprint and asks that exact pair, and nothing else, be accepted.
  // The writer re-reads the PR itself, so without the pin a push between the caller's comparison and this read would get
  // its (never compared) diff stamped. With it, a live head or a derived net diff that differs is refused BEFORE any write.
  const expectFingerprintFlag = argv.find((a) => a === '--expect-fingerprint' || a.startsWith('--expect-fingerprint='));
  const expectedFingerprint = expectFingerprintFlag?.slice('--expect-fingerprint='.length).toLowerCase();
  const pinnedClearHuman = to === 'clear-human';
  if (pinnedClearHuman && (!/^[0-9a-f]{40}$/.test(expectedHead || '')
    || argv.some(a => a === '--new-head' || a.startsWith('--new-head=')))) fail('clear-human requires --expect-head=<full 40-hex SHA> and no --new-head');
  const pinnedAccept = to === 'accepted' && (expectHeadFlag !== undefined || expectFingerprintFlag !== undefined);
  if (expectFingerprintFlag !== undefined && to !== 'accepted') fail('--expect-fingerprint is only valid with --to=accepted');
  if (pinnedAccept && (!/^[0-9a-f]{40}$/.test(expectedHead || '') || !/^[0-9a-f]{64}$/.test(expectedFingerprint || '') || newHeadArg)) {
    fail('a pinned accept requires BOTH --expect-head=<full 40-hex SHA> and --expect-fingerprint=<64-hex sha256> (and no --new-head)');
  }
  const guardedRestamp = (to === 'restamp' && expectHeadFlag !== undefined) || (to === 'restamp' && channelArg === 'ci-heal');
  if (guardedRestamp && (to !== 'restamp' || !/^[0-9a-f]{40}$/.test(expectedHead || '') || newHeadArg)) {
    fail('guarded restamp requires --expect-head=<full 40-hex SHA> and cannot use --new-head');
  }
  // #4333 — `--only-if=accepted` (rearm only): the child's own fresh read must still show `review:accepted`.
  const onlyIfArg = argv.find((a) => a.startsWith('--only-if='));
  const onlyIf = onlyIfArg === undefined ? null : onlyIfArg.slice('--only-if='.length);
  const expectNoReadiness = argv.includes('--expect-no-readiness');

  // we:scripts/review-set-label.mjs#runReviewLabelCli — validate every input BEFORE any gh call (fail closed).
  const REPO_RE = /^[\w.-]+\/[\w.-]+$/;
  if (!pr || !/^\d+$/.test(pr) || Number(pr) <= 0) {
    fail(usage);
  }
  // A PRESENT --repo is ALWAYS validated up front (a typo fails closed before any gh call), whether or not
  // --repo is optional. An ABSENT --repo fails here only when it is REQUIRED; when optional it is derived below.
  if (repo ? !REPO_RE.test(repo) : !repoOptional) {
    fail('invalid --repo — expected <owner/name>');
  }
  if (onlyIf !== null && !['accepted', 'missing'].includes(onlyIf)) {
    fail("invalid --only-if — expected 'accepted' or 'missing'");
  }
  const pinnedRearm = to === 'rearm' && expectHeadFlag !== undefined;
  const pinnedPlainRearm = pinnedRearm && onlyIf !== 'missing';
  if (expectHeadFlag !== undefined && !guardedRestamp && !pinnedAccept && !pinnedClearHuman && !pinnedRearm && onlyIf !== 'missing') fail('--expect-head requires guarded restamp, re-arm, pinned accept or clear-human');
  if (onlyIf === 'missing' && (!/^[0-9a-f]{40}$/.test(expectedHead || '') || newHeadArg)) fail('missing re-arm requires --expect-head=<full 40-hex SHA>');
  if (pinnedRearm && !/^[0-9a-f]{40}$/.test(expectedHead || '')) fail('re-arm requires --expect-head=<full 40-hex SHA>');
  if (onlyIf !== null && to !== 'rearm') {
    fail('--only-if is only valid with the rearm target');
  }
  if (expectNoReadiness && (to !== 'rearm' || onlyIf !== 'missing')) {
    fail('--expect-no-readiness requires --only-if=missing on the rearm target');
  }
  if (newHeadArg && !/^[0-9a-f]{7,40}$/i.test(newHeadArg)) {
    fail('invalid --new-head — expected a git commit SHA (7-40 hex chars)');
  }
  // #2895 — every `clear-human` precondition is checked HERE: unconditionally, at the point of use, BEFORE any
  // gh call, and refusing through the `{"error":…}` JSON contract every other refusal here honours. Not folded
  // into the `!fixedTo &&` argv branch below — PR #1056 review, m1: a caller pinning `fixedTo: 'clear-human'`
  // skipped that branch entirely and blew up later with a TypeError instead of a clean refusal.
  if (to === 'clear-human') {
    // The opt-in. An accident guard — see `allowClearHuman` above for exactly how far it goes (not far).
    if (!allowClearHuman) {
      fail(
        '--to=clear-human is for the operator-run CLI in review-set-label.mjs (#2895) — this caller did not '
        + 'opt in, and nothing was changed',
      );
    }
    // THE HONESTY TAX (#2895). The unforgeable actor signal is deferred, so the only thing standing between a
    // clearance and a fabricated one is that the record has to be WRITTEN. Both fields are mandatory and both
    // land in the durable comment: a clearance nobody authorised now requires inventing a name AND inventing a
    // quoted instruction, which is a far brighter line than quietly adding a label. `we:skills-src/review/`
    // `SKILL.md` binds the agent side: `--reason` must quote the operator's in-conversation instruction.
    // Judged as the record will hold it: a name that the marker builder reduces to nothing is no name.
    if (!buildClearedHumanMarker(actorArg)) {
      fail(
        '--to=clear-human requires an explicit --actor=<name> — the clearance record must name who asked for '
        + 'it, and the default actor is not an answer (#2895)',
      );
    }
    if (!clearReason) {
      fail(
        '--to=clear-human requires --reason=<stated reason> — quote the operator instruction authorising this '
        + 'clearance; it is posted verbatim in the durable comment (#2895)',
      );
    }
  }
  // #5649 — the `approval` row's two optional inputs, parsed and the row's shape checked BEFORE any write. A closed
  // set for the kind and a JSON-parsed object for the delegation: a malformed value is a refusal, never a silent
  // `null`. For `clear-human` the dry build below always runs (not only when a flag is given), so a kind/delegation
  // combination the schema rejects can never be discovered AFTER the clearing verdict row is already appended.
  const approvalKindFlag = argv.find((a) => a.startsWith('--approval-kind='));
  const delegationFlag = argv.find((a) => a.startsWith('--delegation-json='));
  const approvalKind = approvalKindFlag ? approvalKindFlag.slice('--approval-kind='.length).trim() : 'clear-human';
  let approvalDelegation = null;
  if ((approvalKindFlag || delegationFlag) && to !== 'clear-human') {
    fail('--approval-kind / --delegation-json apply only to --to=clear-human; nothing was changed');
  }
  if (to === 'clear-human') {
    if (!APPROVAL_KINDS.includes(approvalKind)) {
      fail(`invalid --approval-kind — expected one of ${APPROVAL_KINDS.join(', ')}; nothing was changed`);
    }
    if (delegationFlag) {
      try { approvalDelegation = JSON.parse(delegationFlag.slice('--delegation-json='.length)); } catch {
        fail('--delegation-json is not valid JSON; nothing was changed');
      }
      if (approvalDelegation == null) fail('--delegation-json must be an object {by, scope, expires (ISO time)}; nothing was changed');
    }
    // The shape check IS the schema: a placeholder repo/pr/time stand in for the real ones only to run `buildLedgerEvent`.
    try {
      buildLedgerEvent({ type: EVENT_TYPES.APPROVAL, repo: 'o/n', pr: 1, at: new Date().toISOString(), source: 'review-set-label',
        approval: approvalKind, delegation: approvalDelegation });
    } catch { fail('--delegation-json must be an object {by, scope, expires (ISO time)} and fit the approval kind; nothing was changed'); }
  }
  // A BOUNCE WITH NO FINDINGS IS UNACTIONABLE, so it is refused (#xd6moh1). `review:changes` tells the author
  // to fix something; the findings are the only place that says WHAT. Without them the PR is parked behind a
  // hold nobody can clear, because clearing it means addressing what was never written down. Seen live on
  // PR #1178, twice in one afternoon: two reviewers set the label and neither wrote a body.
  //
  // ONLY ON `changes`, and the asymmetry is the point. An accept with no body is merely TERSE — the label
  // already carries the whole meaning, "nothing to do". A bounce with no body carries NONE of its meaning.
  // Same shape as the `--reason` requirement above: the useless path has to take an explicit act, not a
  // silence.
  if (to === 'changes' && !String(verdictBody || '').trim()) {
    fail(
      '--to=changes requires the findings — pass --body-file=<path> with what the author has to fix. A bounce '
      + 'with no findings parks the PR behind a hold nobody can clear (#xd6moh1); nothing was changed.',
    );
  }
  const targets = allowClearHuman ? "'accepted', 'changes', or 'clear-human'" : "'accepted' or 'changes'";
  const targetOk = to === 'accepted' || to === 'changes' || to === 'clear-human' || to === 'restamp';
  if (!fixedTo && !targetOk) {
    fail(`invalid --to — expected ${targets}`);
  }
  // #2974 — `rearm` is DELIBERATELY still absent from this list. Before this item, a reviewer clearing a
  // bounced-but-now-fixed PR had no sanctioned path: `--to=accepted` left the stale `review:changes` behind
  // (the bug this item fixes), and `rearm` only swaps `changes → pending` (an independent re-review owed, per
  // the #2630 invariant) — it can never emit `review:accepted`, so exposing it here would not have solved the
  // reviewer's problem even if it had been reachable. Now that `accepted` drops `changes` itself, the reviewer's
  // actual want — "clear this fixed, bounced PR" — is `--to=accepted`, same as any other parked PR; no second
  // path is needed. `rearm` stays reachable only where it already was: `scripts/conveyor/rearm-review.mjs`
  // (`fixedTo: 'rearm'`), for the conveyor fix agent handing a repair back for re-review, a DIFFERENT actor and
  // a different intent (never-accept) from a reviewer's verdict. Opening `--to=rearm` here would let this CLI's
  // caller re-park an accepted-track PR without ever verdicting it — a capability nobody asked for and the item
  // said not to add both.

  // we:scripts/review-set-label.mjs#runReviewLabelCli — --repo optional: default to the cwd repo (the fix agent
  // runs inside its WE lane clone, so the current repo IS the PR's repo). Derived once, up front.
  if (repoOptional && !repo) {
    try {
      repo = provider.currentRepo();
    } catch (e) {
      fail(ghErr(e, 'gh repo view failed (pass --repo=<owner/name> explicitly)'), 1);
    }
    if (!REPO_RE.test(repo)) {
      fail('invalid --repo — expected <owner/name>');
    }
  }

  // The acceptance stamps the diff that was judged, read from the process's own checkout. From a checkout of another
  // of our repositories that read finds nothing and the verdict would be recorded without its mark: refused before any
  // write. Where the folder does not say which repository it is, a diff that cannot be read is said out loud below.
  if (readCheckoutRepo && (to === 'accepted' || to === 'clear-human')) {
    const named = repoKeyForSlug(repo);
    const here = named ? readCheckoutRepo() : null;
    const standing = here ? repoKeyForSlug(here) : null;
    if (standing && standing !== named) {
      fail(`--to=${to} must be run from a checkout of ${repo} (this one is ${here}); nothing was changed`);
    }
  }

  if (to === 'clear-human') {
    let identity;
    try { identity = provider.readPostingIdentity(repo); }
    catch (e) { fail(`--to=clear-human could not read the posting identity: ${ghErr(e, 'identity unavailable')}; nothing was changed`); }
    if (!isHumanOperatorComment({ author: identity })) {
      fail('--to=clear-human requires the posting identity to be an allowlisted human operator; authenticate gh as the operator and remove automation GH_TOKEN/GITHUB_TOKEN overrides; nothing was changed');
    }
  }

  // we:scripts/review-set-label.mjs#runReviewLabelCli — observe the PR's current labels + head SHA (the I/O
  // boundary). #2409 — `headRefOid` is the tree the reviewer is looking at RIGHT NOW; on an `accepted` verdict
  // the reviewer-verdict comment stamps it (`buildReviewedShaMarker`) so the drain can refuse to honour the
  // acceptance later if the head advances past it. #2953 — `state` rides the SAME call (one more json field, no
  // extra gh hop) so a verdict on an already-merged/closed PR can fail closed below instead of silently reporting
  // `{"ok":true}` for a label write that landed on an inert, already-decided PR.
  let currentLabels;
  let headSha = '';
  let headRefName = '';
  let baseRefName = '';
  let prState = '';
  let prBody = '';
  let prTitle = '';
  let prCreatedAt = '';
  let prComments = [];
  let prCommentsReadable = false;
  // #4708 — set when the referral gate accepted this head on an earlier head's carried clean review (see
  // `referralEvidenceCarry`); the durable comment then records which head, which run and which diff fingerprint.
  let referralCarry = null;
  try {
    let parsed = provider.readPrState(repo, pr);
    // A clearance judges the whole thread: one full reading, used for every question below.
    if (to === 'clear-human' && parsed.comments?.length >= PR_COMMENTS_PAGE_SIZE) {
      const whole = provider.readComments(repo, pr);
      if (!Array.isArray(whole) || whole.length < parsed.comments.length
        || !parsed.comments.every(c => whole.some(full => sameThreadComment(full, c)))) {
        throw new Error('complete comment thread unreadable');
      }
      parsed = { ...parsed, comments: whole };
    }
    if (['accepted', 'restamp', 'clear-human'].includes(to)) {
      referralCarry = assertMandatoryReferralsCleared(parsed, { repo, pr, ...referralOptions })?.carry ?? null;
    }
    currentLabels = onlyIf === 'missing' ? parsed.labels : Array.isArray(parsed.labels) ? parsed.labels : [];
    headSha = typeof parsed.headRefOid === 'string' ? parsed.headRefOid : '';
    // #2979 — the branch name the NET diff is resolved against (see the fingerprint block below). Same gh call,
    // one more json field, no extra hop.
    headRefName = typeof parsed.headRefName === 'string' ? parsed.headRefName : '';
    baseRefName = typeof parsed.baseRefName === 'string' ? parsed.baseRefName : '';
    prState = typeof parsed.state === 'string' ? parsed.state : '';
    // #2844 — the PR body carries the `authored-by-actor` stamp pr-land wrote at open. Same gh call, one more
    // json field, no extra hop — the same "ride the existing read" pattern #2953 used for `state`.
    prBody = typeof parsed.body === 'string' ? parsed.body : '';
    prTitle = typeof parsed.title === 'string' ? parsed.title : '';
    // #3067 — and its open date, on that same call. A stamp missing from a PR opened AFTER the regime began was
    // STRIPPED; one missing from an older PR was never written. Until this was read, both looked identical and
    // both were tolerated.
    prCreatedAt = typeof parsed.createdAt === 'string' ? parsed.createdAt : '';
    // #x9krtkb — the restamp path's own read-back (see the import note above). Read unconditionally, off the
    // SAME call, for every target: it costs nothing extra to parse a field already in the response, and a
    // conditional read here would be the second copy of "which targets need comments" for no reason.
    prCommentsReadable = Array.isArray(parsed.comments);
    prComments = prCommentsReadable ? parsed.comments : [];
  } catch (e) {
    fail(ghErr(e, 'gh pr view failed'), pinnedClearHuman ? 2 : 1);
  }

  const refuseRearm = (reason) => {
    emit(`${JSON.stringify(refusalResult({ pr: Number(pr), decision: {
      allowed: false, reason,
    } }))}\n`);
    process.exit(1);
  };
  if (to === 'rearm' && !prCommentsReadable) refuseRearm('comments unreadable — cannot prove no human clearance');
  if (to === 'rearm' && !/^[0-9a-f]{7,40}$/i.test(headSha.trim())) refuseRearm('head unreadable — cannot prove no human clearance');

  if ((guardedRestamp || pinnedAccept || pinnedClearHuman || pinnedRearm || onlyIf === 'missing') && headSha !== expectedHead) fail('live head differs from --expect-head', pinnedClearHuman ? 2 : 1);
  if (expectNoReadiness && hasReviewLabel(currentLabels, READY_TO_MERGE_LABEL)) {
    fail('missing review handoff refused: producer readiness appeared after the caller observation', 1);
  }

  // #x9krtkb (bug 2) — THE OVERRIDE. `restamp` alone trusts an explicit `--new-head` over the `headRefOid` this
  // process just re-read, because for `restamp` alone that read can be racing the very push that produced the
  // value it is supposed to confirm (see the flag's own docstring above). Every other target has no caller that
  // could supply a fresher truth than `gh` itself, so they are untouched — this is not a general "trust the
  // caller over the forge" change, it is narrowed to the one target and the one input this was proven wrong for.
  if (to === 'restamp' && newHeadArg) {
    headSha = newHeadArg.toLowerCase();
  }

  // #2953 — FAIL CLOSED on anything but an OPEN PR. Every sanctioned caller (the hand-run `/review` skill, the
  // conveyor's `rearm-review.mjs`, and `auto-land-seam.mjs`'s `defaultWriteAccept`, which applies `accepted`
  // BEFORE the merge itself) only ever swaps a label on a PR that is still open — so this cannot break a
  // legitimate caller. What it stops: a verdict posted on a PR the drain already merged (observed on WE PR #1073
  // — `review:changes` landed six minutes after `mergedAt`) used to report `{"ok":true}`, which reads as a live
  // bounce the drain ignored when in fact the merge gate was never involved. The findings belong on a NEW PR, not
  // on the merged one.
  //
  // #xwp8ioh — the predicate and its wording now live in `we:scripts/lib/pr-liveness.mjs`, imported rather
  // than restated here, because `we:scripts/operations/review-pr.mjs` gained the SAME check at its `read`
  // step and two copies of one rule is the drift #2644 forbids. The behaviour at THIS site is unchanged: any
  // non-OPEN state still fails closed with the same sentence and the same exit code. What moved forward is
  // WHEN it first fires — the read side now refuses before a juror is paid, so this write-side guard becomes
  // the backstop it should always have been rather than the only line of defence.
  const liveness = classifyPrLiveness({ state: prState });
  if (liveness.outcome !== 'reviewable') {
    fail(inertPrMessage({ pr, state: liveness.state }), 1);
  }

  // #2844 — THE SELF-CLEAR REFUSAL. Independence is EVALUATED for both targets that record an acceptance
  // (`accepted`, `clear-human`) so the durable comment can state the outcome either way; a `changes` bounce and a
  // `rearm` land nothing, so neither needs an independence bar at all. Checked HERE: after the OPEN-state gate,
  // BEFORE the pure decision and therefore before ANY gh mutation, and refusing through the same `{"error":…}`
  // JSON contract every other refusal here honours.
  //
  // ONLY `--to=accepted` — the AGENT verdict path — is REFUSED, and only on a PROVEN self-clear. Two separate
  // narrowings, each with its own reason:
  //   • the two "cannot establish it" statuses PROCEED and say so verbatim in the durable comment
  //     (`buildVerdictComment`). That asymmetry with the autonomous seam (`we:scripts/lib/auto-land-seam.mjs`,
  //     which refuses all three) is argued in full in `we:scripts/lib/review-independence.mjs`'s header:
  //     refusing `unknown-author` HERE would strand every PR opened before the stamp existed with no way for a
  //     HUMAN to clear it, which trades a real hole for a worse one.
  //   • `clear-human` is EXEMPT (PR #1100 review, THE BLOCKER). The comparison is SESSION-level — a subagent
  //     inherits its parent's `CLAUDE_CODE_SESSION_ID` — and the operator's `/review` ceremony shells this CLI
  //     from inside the session that opened the PR, so refusing `clear-human` too refused the operator's entire
  //     normal workflow and left NOTHING clearable through the sanctioned path. The exemption costs nothing the
  //     guard was buying, because `clear-human` already carries a stronger human signal than a session id: it is
  //     refused unless there is a hold to clear (`decideSetLabel`, below — that refusal still
  //     stands and is reached precisely because this one no longer fires first), and it demands an explicit
  //     `--actor` plus a quoted `--reason`. `buildVerdictComment` RECORDS the exemption, so the trail says a
  //     self-clear by the PR's own session, not a human ceremony and not an established-independent agent.
  const clearerId = currentActorId();
  // `restamp` stamps the markers — carrying them across a head the drain moved is the entire point — but it is
  // EXCLUDED from the independence check: no clearer is asserting anything, so there is nobody to be
  // independent OF. The acceptance it carries already passed that check when it was earned.
  const sameHeadSendBack = (page, head) => {
    try {
      const valid = thread => Array.isArray(thread) && thread.every(c => c !== null
        && typeof c === 'object' && !Array.isArray(c) && typeof c.body === 'string');
      if (!valid(page) || typeof head !== 'string' || !/^[0-9a-f]{40}$/i.test(head)) throw new Error('send-back evidence unreadable');
      const thread = page.length < PR_COMMENTS_PAGE_SIZE || (to === 'clear-human' && page === prComments)
        ? page : provider.readComments(repo, pr);
      if (!valid(thread) || thread.length < page.length
        || !page.every(c => thread.some(full => sameThreadComment(full, c)))) {
        throw new Error('send-back thread incomplete');
      }
      const standingRuling = readGrantScope({ repo, pr: { number: Number(pr), headRefOid: head, comments: thread } }) ?? null;
      // One stateless rule: the merge path's own reader (redTeamQueueReason without the label check).
      const d = readRedTeamDisposition({ comments: thread, pr, head, repo, standingRuling });
      return d.outcome === GATE_OUTCOMES.SENT_BACK && d.sendBack.length > 0;
    } catch {
      // Unknown evidence must never erase a send-back. Retry the read or push the fix.
      return true;
    }
  };
  let sentBackSameHead = to === 'accepted' && sameHeadSendBack(prCommentsReadable ? prComments : null, headSha);
  const stampsAcceptance = to === 'accepted' || to === 'clear-human' || to === 'restamp';
  const independence = (stampsAcceptance && to !== 'restamp')
    // #3067 WIRED HERE — the module's own header named this as the owed follow-up: the pure decider grew
    // `prCreatedAt` and `stampLostMarked` as OPT-IN inputs, and until a live caller passed them a stripped
    // stamp stayed indistinguishable from an absent one. Both are supplied now, so a post-regime PR with no
    // stamp resolves to STAMP_LOST (refused) instead of UNKNOWN_AUTHOR (tolerated).
    ? decideClearerIndependence({
      authorId: parseAuthorActorId(prBody),
      clearerId,
      prCreatedAt,
      stampLostMarked: hasStampLostMarker(prBody),
    })
    : null;
  if (to === 'accepted' && independence && independence.status === INDEPENDENCE.SELF_CLEAR) {
    // THE MESSAGE NAMES ONLY ROUTES THAT ACTUALLY WORK (PR #1100 review). The first cut inherited the decider's
    // "…or let a human clear it", which pointed at a door this same refusal had shut. There is deliberately NO
    // `--force` and no flag on this command: an agent recording an accept on its own session's PR is not an
    // independent review, and #2844 exists to stop that record being written as if it were.
    const observedReview = observedReviewLabels(currentLabels);
    const observation = observedReview.reviewing || observedReview.accepted
      ? ` Observed at read, labels only: review-status:reviewing=${observedReview.reviewing ? 'yes' : 'no'}, `
        + `review:accepted=${observedReview.accepted ? 'yes' : 'no'}. `
        + 'These labels do not show who is reviewing, that a verdict will follow, or that any hold is cleared.'
      : '';
    failSelfClear(
      `${independence.reason} — nothing was changed (#2844). TWO ROUTES ACTUALLY CLEAR THIS PR, and neither is a `
      + 'flag on this command. (1) THE HUMAN CEREMONY: if the PR carries review:human or another hold, re-run with '
      + '--to=clear-human --expect-head=<full 40-hex head SHA> --actor=<name> --reason="<the operator instruction authorising it>" — that target is '
      + 'EXEMPT from this refusal and the durable comment records the clearance as a human ceremony; it is itself '
      + 'refused when there is no hold to clear. (2) A DIFFERENT SESSION: run the review, and this '
      + 'command, from a session that did not open the PR — its own session id is then the clearing actor and the '
      + 'independence bar is genuinely met. There is no --force.' + observation,
      observedReview,
    );
  }

  // we:scripts/review-set-label.mjs#runReviewLabelCli — the PURE decision. A refusal (INVARIANT 2, a reasonless
  // bounce, or nothing to re-arm) changes NOTHING and exits non-zero.
  //
  // #3334 — THE TWO DECISION INPUTS, READ OFF THE WRITE-UP THIS RUN IS ABOUT TO PUBLISH. They are computed here,
  // in the impure harness, and handed to the pure core as arguments; the core fetches nothing. `--reason` is
  // taken FIRST but the body's own quoted reason counts too, because the one caller that shells this CLI with a
  // reason (`we:scripts/operations/review-pr-io.mjs`'s label sink) renders it into the body and passes no
  // `--reason` flag at all — see `bounceEvidenceFromWriteUp`.
  const bounceEvidence = bounceEvidenceFromWriteUp(verdictBody);
  // card xu7kxtt — a re-stamp across the drain's MECHANICAL park is decided AFTER the net diff is read (below): its only
  // allowed shape needs the live fingerprint as proof. Every other refusal still exits here, before any read. PR #4631
  // (operator ruling 2026-10-10 ~14:20 ET, option a): only `review:held-mechanical` — the label only the drain writes —
  // is ever crossed; a PR that also carries `review:human` (a person's hold, whenever it was set) or a live
  // `review:changes` send-back is refused right here, with no write.
  const restampAcrossHold = to === 'restamp' && !guardedRestamp
    && hasReviewLabel(currentLabels, REVIEW_LABELS.heldMechanical) && !hasReviewLabel(currentLabels, REVIEW_LABELS.human)
    && !hasReviewLabel(currentLabels, REVIEW_LABELS.changes);
  // Live #5193: the merge gate's human-only hold demands a clear-human ceremony even when no `review:human` label was
  // ever set. Asked only for that label-less case, at the head this verdict stamps.
  const humanOnlyHold = to === 'clear-human' && !hasReviewLabel(currentLabels, REVIEW_LABELS.human)
    && !hasReviewLabel(currentLabels, REVIEW_LABELS.heldMechanical)
    && readHumanOnlyHold({ headSha, baseRefName, comments: prComments }) === true;
  // The gate's test-gaming hold is the other one with no label of its own while the gate check is red. Same label-less
  // case, same head.
  const testGamingHold = to === 'clear-human' && !humanOnlyHold && !hasReviewLabel(currentLabels, REVIEW_LABELS.human)
    && !hasReviewLabel(currentLabels, REVIEW_LABELS.heldMechanical)
    && readTestGamingHold({ headSha, headRefName, labels: currentLabels, comments: prComments }) === true;
  // That path asks the same send-back question `--to=accepted` does.
  if (testGamingHold) sentBackSameHead = sameHeadSendBack(prCommentsReadable ? prComments : null, headSha);
  // PR #5482: RULING NEEDED advertises this ceremony as the not-real ruling on a red-team break held at the round cap.
  // On an accepted PR the ceremony's comment is that ruling. It never manufactures an acceptance: a PR without
  // `review:accepted` still owes its review first. A round-capped thread is long, so read all of it when the page is full.
  const fullThread = (page = prComments, threadHead = headSha, refuse = refuseRearm) => {
    if (page.length < PR_COMMENTS_PAGE_SIZE || (to === 'clear-human' && page === prComments)) return page;
    let comments;
    try { comments = provider.readComments(repo, pr); } catch (e) {
      if (to === 'rearm') return refuse('comments unreadable — cannot prove no human clearance');
      return fail(ghErr(e, 'complete comment thread unreadable'), 1);
    }
    if (to === 'rearm' && !Array.isArray(comments)) refuse('comments unreadable — cannot prove no human clearance');
    if (to === 'rearm') {
      // Either read proving a clearance is enough: the embedded page is asked before any of its rows are replaced.
      if (headEverHumanCleared(page, threadHead.trim())) refuse('head carries a human clearance — a rearm never undoes it');
      const ids = c => [c?.node_id, c?.id, c?.url, c?.html_url].filter(v => v !== undefined && v !== null && v !== '');
      const normalizeLogin = login => typeof login === 'string' ? login.toLowerCase().replace(/\[bot\]$/, '') : login;
      // Type, number or bot flag that both copies state differently: they are not one comment.
      const contradicts = (c, full) => {
        const a = accountFacts(c), b = accountFacts(full);
        return ['type', 'id'].some(k => a?.[k] !== undefined && b?.[k] !== undefined && a[k] !== b[k])
          || (c?.author?.is_bot === true && full?.author?.is_bot !== true && b?.type !== 'Bot');
      };
      const sameId = (c, full) => ids(c).some(id => ids(full).includes(id));
      const sameComment = (c, full) => {
        if (typeof c?.body !== 'string' || c.body !== full?.body || contradicts(c, full)) return false;
        const author = c?.author?.login ?? c?.user?.login;
        if (author && normalizeLogin(author) !== normalizeLogin(full?.author?.login ?? full?.user?.login)) return false;
        if (ids(c).length && ids(full).length) return sameId(c, full);
        return (c.createdAt ?? c.created_at) === (full.createdAt ?? full.created_at);
      };
      const covered = comments.length >= page.length && page.every(c => comments.some(full => sameComment(c, full)));
      if (!covered) {
        refuse('comments unreadable — cannot prove no human clearance');
      }
      // A page row the full read holds under the same id gives way to the full row, which names the writer by number.
      return [...page.filter(c => !comments.some(full => sameId(c, full) && sameComment(c, full))), ...comments];
    }
    return comments;
  };
  // The test-gaming path: one decision over one reading of the PR, used on the first read and again before each write.
  // It ignores the two labels that would allow the ceremony on their own, so only this path's conditions answer.
  const testGamingDecision = ({ labels, comments, headRefOid }) => {
    const sentBack = sameHeadSendBack(comments, headRefOid);
    return decideSetLabel({ to: 'clear-human', testGamingHold: true, sentBackSameHead: sentBack,
      currentLabels: labels.filter(l => ![REVIEW_LABELS.human, REVIEW_LABELS.heldMechanical].includes(typeof l === 'string' ? l : l.name)),
      acceptanceStillCoversHead: parseReviewedSha(fullThread(comments, headRefOid).filter(isTrustedMarkerAuthor)) === headRefOid });
  };
  const firstRead = { labels: currentLabels, comments: prComments, headRefOid: headSha };
  const byTestGaming = testGamingHold && testGamingDecision(firstRead).allowed;
  const rearmThread = to === 'rearm' ? fullThread() : null;
  // Capture before either write; a send-back during the swap or comment must not
  // become the verdict this older re-arm claims to have handled.
  const rearmVerdict = to === 'rearm' ? latestChangesVerdict(rearmThread) : null;
  const rearmBinding = to === 'rearm' ? buildRearmVerdictBinding(rearmVerdict) : '';
  const coveringRearm = (comments, verdict) => verdict && comments.slice(comments.indexOf(verdict) + 1)
    .some(c => isTrustedMarkerAuthor(c) && String(c?.body ?? '').trimStart().startsWith(REARM_COMMENT_MARKER)
      && rearmCoversVerdict(c.body, verdict));
  // A prior process may have died between the swap and marker. Only a pinned,
  // ordinary pending PR with an identifiable verdict can resume that missing write.
  const resumePinnedRearm = pinnedPlainRearm && onlyIf === null && !!rearmVerdictKey(rearmVerdict)
    && hasReviewLabel(currentLabels, REVIEW_LABELS.pending)
    && ![REVIEW_LABELS.changes, REVIEW_LABELS.accepted, REVIEW_LABELS.human, REVIEW_LABELS.heldMechanical]
      .some(label => hasReviewLabel(currentLabels, label))
    && !headEverHumanCleared(rearmThread, headSha.trim());
  const redTeamRulingHold = to === 'clear-human' && hasReviewLabel(currentLabels, REVIEW_LABELS.accepted)
    && !hasReviewLabel(currentLabels, REVIEW_LABELS.human) && !hasReviewLabel(currentLabels, REVIEW_LABELS.heldMechanical)
    && redTeamRulingHeld({ repo, pr, headSha, labels: currentLabels, comments: fullThread(), setting: readConfirmedBreaks().value, readGrantScope });
  let decision = decideSetLabel({
    to,
    currentLabels,
    findingCount: bounceEvidence.findingCount,
    reason: clearReason || bounceEvidence.reason,
    requireLive: onlyIf,
    humanOnlyHold,
    testGamingHold,
    redTeamRulingHold,
    sentBackSameHead,
    acceptanceStillCoversHead: testGamingHold ? byTestGaming : parseReviewedSha(prComments.filter(isTrustedMarkerAuthor)) === headSha,
    humanClearedHead: to === 'rearm' && headEverHumanCleared(rearmThread, headSha.trim()),
    operatorRestamp: to === 'restamp' && actorArg.trim().toLowerCase() === 'operator',
  });
  if (resumePinnedRearm) {
    decision = { ...decision, allowed: true, addLabel: REVIEW_LABELS.pending, removeLabels: [],
      rearmFrom: REVIEW_LABELS.pending, reason: 'resuming the marker for a pinned pending re-arm' };
    if (coveringRearm(rearmThread, rearmVerdict)) {
      emit(`${JSON.stringify(successResult({ pr: Number(pr), to, decision,
        labels: currentLabels.map(l => typeof l === 'string' ? l : l.name) }))}\n`);
      process.exit(0);
    }
  }
  if (!decision.allowed && !restampAcrossHold) {
    emit(`${JSON.stringify(refusalResult({ pr: Number(pr), decision }))}\n`);
    process.exit(1);
  }

  // #x169fqe — capture the DIFF this verdict is being formed against, so the accept records WHAT was reviewed
  // and not merely WHICH COMMIT carried it. Without this the drain's own content-preserving rebase (the
  // manifest-drop pass, which fires within seconds of an accept) advances the head and invalidates the accept,
  // putting the queue in a re-review treadmill.
  //
  // THE NET DIFF, NOT `gh pr diff` (#2979 — the defect that made the first cut of this barely work). `gh pr diff`
  // returns the THREE-DOT diff, which still lists a sibling lane's file that has ALREADY landed on main as if
  // this PR added it (#2450 — the same phantom that burns negotiation rounds). Fingerprinting that means the
  // fingerprint changes every time ANY OTHER LANE LANDS, so an accept went stale for reasons having nothing to do
  // with this PR's content — measured on PR #1080, whose three-dot diff had grown to include four backlog items
  // and three script files from other PRs. `computeNetDiffText` is the repo's existing answer: the two-tree
  // `git diff <forkpoint> <head>`, content-only and ancestry-independent. Both SIDES of the comparison must use
  // it — this stamp and the drain's live read — or they are not comparing the same thing.
  //
  // FAIL-SOFT, DELIBERATELY: an unscored basis leaves `reviewedDiff` empty, so no marker is stamped and the gate
  // falls back to SHA identity — exactly the pre-#x169fqe behaviour, which is the STRICTER one. A read failure
  // can therefore only ever cost a false re-park, never honour an accept it should not. Computed only for a
  // verdict that actually records an acceptance, so a `changes` verdict pays nothing.
  let reviewedDiff = '';
  let diffScored = false;
  if (to === 'accepted' || to === 'clear-human' || to === 'restamp') {
    try {
      // `exec` MUST be execFileSync-shaped — `(cmd, argsArray, opts)`. Passing a shell-exec here is the exact
      // caller bug #2952 exists to make diagnosable: it throws a TypeError inside the try and degrades to an
      // unscored basis, which here silently costs the fingerprint. `execFileSyncThrottled` (#3631 slice) keeps
      // that exact shape and exact throw/return contract for the `cmd==='git'` calls this closure actually makes
      // — see the import site's header for why it is wired here anyway.
      //
      // NO EXPLICIT `cwd` HERE: THIS READS THE PROCESS'S OWN CWD, AND EVERY CALLER MUST GUARANTEE THAT IS THE
      // NAMED REPO'S CHECKOUT (PR #1087 review note 2; #3202). The original reasoning was that the CLI is
      // single-PR and operator-invoked, so it necessarily ran from the PR's repo — and it named the condition
      // that would break it: a caller passing a `--repo` that can name a repo other than the cwd's.
      //
      // THAT CALLER NOW EXISTS, so the rule is load-bearing rather than incidental. `restampAcceptance` in
      // `we:scripts/merge-ai-prs.mjs` shells this CLI with an explicit `--repo` while the drain sweeps three
      // repos in one process and never `chdir`s, and `restamp` is inside this very gate. It was spawned with no
      // `cwd` at first — precisely the wrong-tree fingerprint predicted here — and now pins the child to that
      // PR's clone, so the guarantee holds by construction instead of by the CLI happening to be run by hand.
      //
      // For the NEXT caller: run this CLI from the named repo's checkout, or pin the child process to it. A
      // `cwd` on this one call would not be enough — the `--body-file` allowlist is rooted at `process.cwd()`
      // too, so the process's location is the contract, not any single read's.
      // PR #4631 round 7 (toctou-head-binding): the diff is read AT `headSha` — the commit this verdict stamps (for a
      // guarded restamp or a pinned accept `headSha === expectedHead`, checked above) — never at the branch name, which
      // can point at another commit by the time it is fetched (a force-push between the PR read and this fetch would
      // fingerprint one commit's diff onto another's `reviewed-sha`). See `readNetDiffAtHead`. A pinned read fetches
      // no branch (the pin already names the commit). No branch name on an unguarded read (the hermetic fake-gh
      // suites) → no read at all, as before.
      const net = guardedRestamp || pinnedAccept || headRefName
        ? readNetDiffAtHead({ exec: execFileSyncThrottled, headSha, headRef: guardedRestamp || pinnedAccept ? null : headRefName })
        : null;
      diffScored = !!net?.scored;
      reviewedDiff = diffScored ? net.text : '';
    } catch { reviewedDiff = ''; /* miss → no marker → SHA-identity fallback (the stricter path) */ }
    if (!diffScored) writeAllSync(2, `review-set-label: the diff of #${pr} could not be read in this folder — the verdict will carry no reviewed-diff mark. Run it from a checkout of ${repo}.\n`);
  }
  // A pinned accept FAILS CLOSED, unlike the fail-soft stamp above: it exists to accept exactly the compared diff, so an
  // unscored basis or a different net diff is a refusal (no label, no comment), never a fall-back to an unpinned accept.
  if (pinnedAccept) {
    if (!diffScored) fail('pinned accept unproven: the net diff of --expect-head is unscored', 1);
    if (normalizeDiffFingerprint(reviewedDiff) !== expectedFingerprint) fail('net diff of --expect-head differs from --expect-fingerprint', 1);
  }

  // card xu7kxtt (#5472) — the proof a re-stamp needs to cross a `review:human` re-hold: the latest trusted accept is
  // the operator's `clear-human`, and its strict reviewed-diff equals THIS head's net diff. Unscored diff → no proof
  // → refused (fail closed). The comment records both SHAs (the reason names the cleared one; the marker the new one).
  // PR #4631 review round 1 (F1): the clearance this re-stamp carries is DERIVED FROM THE SAME carry verdict that let it
  // cross the hold (`decideAcceptCarryForward`), never re-derived by a second function. `decideRestampHumanClearance`
  // reads the diff marker off the clearing comment, which is empty exactly when the carry proof was re-derived from
  // git (plateau-app #217): it returned null, the re-stamp minted no `cleared-human` marker, and the next hold check
  // saw a plain accept that no longer covered the head.
  let carriedHumanClearance = null;
  // The ONE derivation of the carry verdict, shared by the across-hold path below and the plain (no hold) restamp's
  // fallback further down, so the two can never disagree on what a clearance covers.
  // The PR's formal reviews, read once and only for a carry (a plain accept never asks): `null` = unreadable, which the
  // rule turns into a retryable refusal rather than "no review stands against it" (PR #4631 round 3).
  // The carry's evidence beyond the one page `gh pr view --json comments` returns: the COMPLETE thread when that page is full
  // (a hold or the clear-human past comment 100 would be invisible) and the formal reviews. Either read missing makes
  // `reviews` null, which the rule refuses as a retryable miss. Read once, and only for a human-cleared record with the
  // setting on, so a plain accept (or the setting off) pays no extra `gh` call.
  let evidenceRead;
  const readCarryEvidence = () => {
    if (evidenceRead) return evidenceRead;
    let comments = prComments;
    let reviews = null;
    try {
      if (prComments.length >= PR_COMMENTS_PAGE_SIZE) {
        comments = provider.readComments(repo, pr);
        if (!Array.isArray(comments)) throw new Error('comments read returned no array');
      }
      reviews = provider.readPrReviews(repo, pr);
      if (!Array.isArray(reviews)) reviews = null;
    } catch { reviews = null; }
    evidenceRead = { comments, reviews };
    return evidenceRead;
  };
  // Across the drain's mechanical park the full evidence is ALWAYS read (setting on): a clear-human past comment 100 must
  // not read as "no clearance", which would hand the hold to the operator instead of lifting it.
  const carryThread = () => (resolveAcceptCarryForward().value === 'on' && (restampAcrossHold || latestAcceptRecord(prComments)?.humanCleared)
    ? readCarryEvidence() : { comments: prComments, reviews: undefined });
  const deriveHumanCarry = () => {
    const thread = carryThread();
    let record = latestAcceptRecord(thread.comments, thread.reviews);
    // A clearance stamped without a diff fingerprint (cross-repo checkout, live plateau-app #217): re-derive the
    // cleared commit's own net diff from git. Unreadable → no proof → refused (and `retryable`: a git read miss is
    // not a verdict, so the sweep must not remember it as one).
    let proofReadMissed = false;
    if (record && !record.diff && diffScored) {
      try {
        const old = readNetDiffAtHead({ exec: execFileSyncThrottled, headSha: record.sha, headRef: record.sha });
        if (old.scored) record = { ...record, diff: normalizeDiffFingerprint(old.text) }; else proofReadMissed = true;
      } catch { proofReadMissed = true; }
    }
    let humanCarry = decideAcceptCarryForward({
      setting: resolveAcceptCarryForward().value,
      record,
      headSha,
      headDiff: diffScored ? normalizeDiffFingerprint(reviewedDiff) : null,
    });
    if (proofReadMissed && humanCarry.action === 'review-owed') humanCarry.retryable = true;
    // PR #4631 round 10 (self-review, crash between writes): a lift posts its record (a `cleared-human` comment naming the
    // LIVE head) before its label swap; a swap that then fails leaves the drain label under a clearance that already names
    // this exact head. That is not a refusal — the operator's verdict covers these bytes — so it lifts, provided nothing
    // since stands against it (`same-head` is decided before the later-hold checks, so they are re-applied here).
    if (restampAcrossHold && humanCarry.action === 'same-head' && humanCarry.human === true) {
      if (record.reviewsUnreadable) {
        humanCarry = { ...humanCarry, action: 'review-owed', retryable: true, reason: 'the PR\'s formal reviews could not be read; a standing changes-requested review is unproven absent' };
      } else if (!record.laterVerdict && !record.laterBodyDerivedHold) {
        humanCarry = { ...humanCarry, action: 'carry', reason: `the operator clearance already names the live head ${String(headSha).slice(0, 9)} (an earlier lift recorded it but did not swap the label)` };
      } else {
        humanCarry = { ...humanCarry, action: 'none', reason: 'a later verdict or deliberate hold supersedes the clearance on the live head' };
      }
    }
    const clearer = parseOperatorClearance((Array.isArray(thread.comments) ? thread.comments : []).filter(isTrustedMarkerAuthor));
    const clearance = humanCarry.action === 'carry' && humanCarry.human === true
      ? { actor: clearer?.actor || record?.actor || 'the operator', sha: humanCarry.from } : null;
    // PR #5273: whether this read saw the complete thread, and the latest clearance in it (for the hand-off's race undo).
    // Complete when a full re-read replaced the page, or the page itself was short (nothing past it).
    const threadComplete = Array.isArray(thread.comments)
      && (thread.comments !== prComments || prComments.length < PR_COMMENTS_PAGE_SIZE);
    return { humanCarry, clearance, reviewsUnreadable: !!record?.reviewsUnreadable,
      threadComplete, latestClearedSha: threadComplete ? parseLatestHumanClearedSha(thread.comments) : null };
  };
  // PR #4631 (ruling a): a DECIDED refusal to carry across the drain's mechanical park (the diff changed, a later
  // verdict or objection stands, the clearance has no fingerprint) means a review of the change is owed — exactly what
  // the drain's park would have said had its own carry read succeeded (`decideTestGamingPark` parks `review:human` on a
  // decided refusal). So the hold is handed to the operator: `review:held-mechanical` → `review:human` (plus
  // `review:awaiting-advisory`, which every `review:human` site carries), with a comment naming why. It ADDS the human
  // hold and removes only the drain's own label; it never removes `review:human`. Re-read live first: a PR whose labels
  // moved since this run read them is left alone. Any write miss marks the refusal retryable, so the sweep comes back.
  let handOffRetryable = false;
  const handMechanicalHoldToOperator = (why, { overridesLiveClearance = false } = {}) => {
    try {
      const live = provider.readLabels(repo, pr);
      if (!hasReviewLabel(live, REVIEW_LABELS.heldMechanical) || hasReviewLabel(live, REVIEW_LABELS.human)) return;
      // The explanation FIRST: once the label swap lands the sweep stops planning this PR (`review:human` stands), so a
      // comment posted after it would be lost on a failure. A comment with no swap behind it is retried (and repeated).
      provider.postComment(repo, pr, [
        '🧑‍⚖️ review — mechanical hold handed to the operator',
        '',
        `The drain's \`${REVIEW_LABELS.heldMechanical}\` park could not be lifted by carrying the operator's clearance: ${String(why || 'the carry was refused')}.`,
        `A review of this head is owed, so the hold is now \`${REVIEW_LABELS.human}\` (card xu7kxtt, PR #4631 ruling a).`,
        // The marker lets clear-human and the sweep's heal undo this park if it lost a race; a deliberate override
        // of a live-head clearance carries none, so nothing undoes it.
        ...(overridesLiveClearance ? [] : ['', buildMechanicalHandoffMarker(headSha)]),
      ].join('\n'));
      if (!hasReviewLabel(live, REVIEW_LABELS.awaitingAdvisory)) provider.setLabels(repo, pr, { add: REVIEW_LABELS.awaitingAdvisory, remove: [] });
      provider.setLabels(repo, pr, { add: REVIEW_LABELS.human, remove: presentRemoveLabels([REVIEW_LABELS.heldMechanical, READY_TO_MERGE_LABEL], live) });
      // PR #5273: the same read-then-write race as the human-surface park. Read for a concurrent clear-human of this
      // head after the write; clear-human recognises this park by its marker for the mirror-image case.
      if (!overridesLiveClearance) withdrawParkOnLiveClearance({ provider, repo, pr, headSha });
    } catch (e) {
      handOffRetryable = true;
      process.stderr.write(`review-set-label: mechanical-hold hand-off failed (retryable) — ${String((e && e.message) || e).split('\n')[0]}\n`);
    }
  };
  if (restampAcrossHold) {
    const derived = deriveHumanCarry();
    const { clearance, humanCarry } = derived;
    // PR #4631 (ruling a): the hold's ORIGIN needs no inference — `review:held-mechanical` is written only by the drain's
    // test-gaming park (`decideTestGamingPark`, merge-ai-prs.mjs), so its presence is the proof. What is left to prove
    // is the CONTENT: the operator cleared exactly these bytes and nothing since stands against it (`humanCarry`).
    decision = decideSetLabel({ to, currentLabels, findingCount: bounceEvidence.findingCount, reason: clearReason, requireLive: onlyIf, humanCarry });
    if (!decision.allowed) {
      // `retryable`: the refusal is a read miss (unreadable diff / reviews / thread), not a decision about the PR.
      // PR #5273: a refusal that overrides a clearance already naming the live head (a later verdict or hold) is a
      // deliberate park, not a race; it must not be withdrawn on that clearance.
      // Proven only from the complete thread: without it (carry-forward off, a first page only) a live-head clearance
      // past comment 100 could hide, so the hand-off is treated as deliberate (no undo; the hold stays).
      const liveHead = String(headSha).toLowerCase();
      const overridesLiveClearance = !derived.threadComplete
        || String(humanCarry.from ?? '').toLowerCase() === liveHead
        || String(derived.latestClearedSha ?? '').toLowerCase() === liveHead
        || String(parseLatestHumanClearedSha(prComments) ?? '').toLowerCase() === liveHead;
      if (!humanCarry.retryable) handMechanicalHoldToOperator(humanCarry.reason, { overridesLiveClearance });
      if (humanCarry.retryable || handOffRetryable) decision = { ...decision, retryable: true };
      emit(`${JSON.stringify(refusalResult({ pr: Number(pr), decision }))}\n`);
      process.exit(1);
    }
    // R728: the label-level record (`latestAcceptRecord`) reads any `cleared-human` marker, but the shared scan is the
    // proof. With no citable source (an unproven carrier ended the chain) the clearance cannot be carried, so the lift
    // must not add `review:accepted` under a plain restamp: hand the hold to the operator, a human re-clear is owed.
    // The full thread only: a full first page can still cite a source that a carrier past comment 100 has ended.
    if (clearance && !latestHumanClearanceSourceId(readCarryEvidence().comments)) {
      const reason = 'the clearance has no proven carry chain to this head (an unproven carrier ended it), so a human must re-clear';
      handMechanicalHoldToOperator(reason, { overridesLiveClearance: true });
      emit(`${JSON.stringify(refusalResult({ pr: Number(pr), decision: { allowed: false, reason, ...(handOffRetryable ? { retryable: true } : {}) } }))}\n`);
      process.exit(1);
    }
    carriedHumanClearance = clearance;
    clearReason = `carried from ${humanCarry.from} to ${humanCarry.to}: ${humanCarry.reason}. ${clearReason}`.trim();
  }

  const carryEvidence = (comments) => {
    const trusted = (Array.isArray(comments) ? comments : []).filter(isTrustedMarkerAuthor);
    const latest = trusted.findLast((c) => parseReviewedSha([c]));
    const acceptance = latest ? [latest] : [];
    return {
      acceptedSha: parseReviewedSha(acceptance),
      acceptedDiff: parseReviewedDiff(acceptance),
      acceptedContribution: parseReviewedContribution(acceptance),
      humanClearedSha: parseLatestHumanClearedSha(acceptance),
      // Detect a superseding trusted verdict even if it happens to repeat the same markers.
      trustedComments: trusted,
    };
  };
  const originalEvidence = guardedRestamp ? carryEvidence(prComments) : null;
  // Compensation must not restore an old verdict after newer trusted evidence
  // arrived, even when the head and labels have not changed yet.
  const rearmRollbackEvidence = pinnedPlainRearm ? JSON.stringify(carryEvidence(rearmThread)) : null;
  if (guardedRestamp) {
    const coverage = acceptanceCoversHead({ ...originalEvidence, headSha: expectedHead,
      headDiff: reviewedDiff, headContribution: reviewedDiff });
    if (!diffScored) fail('CI-heal carry unproven: net diff is unscored', 1);
    if (!originalEvidence.acceptedDiff && !originalEvidence.acceptedContribution) fail('CI-heal carry unproven: trusted digest missing', 1);
    if (!coverage.covers) fail('CI-heal carry unproven: ' + coverage.reason, 1);
    clearReason = `CI-heal acceptance carried from ${originalEvidence.acceptedSha} to ${expectedHead}; existing coverage proof passed. ${clearReason}`.trim();
  }

  // #x9krtkb (bug 1) — DOES THIS RESTAMP OWE A CARRIED HUMAN CLEARANCE? See `decideRestampHumanClearance`'s own
  // docstring for the full decision; only `to==='restamp'` ever asks (a plain accept/changes/clear-human has no
  // rebase to carry anything across).
  // A plain (no live hold) restamp of a clearance whose clearing comment has no diff marker (plateau-app #217) is the
  // same F1 shape: `decideRestampHumanClearance` cannot prove coverage from the comment alone, so it falls back to the
  // shared carry derivation (git-re-derived fingerprint, setting on, no later verdict). Never for a CI-heal restamp,
  // which has its own coverage proof above.
  let humanClearance = null;
  if (to === 'restamp') {
    humanClearance = carriedHumanClearance ?? decideRestampHumanClearance({ comments: prComments, headSha, headDiff: reviewedDiff });
    if (guardedRestamp && parseLatestHumanClearedSha(prComments)
      && (!humanClearance || parseReviewedDiff([latestHumanClearanceComment(prComments)]) !== normalizeDiffFingerprint(reviewedDiff))) {
      fail('CI-heal human clearance NOT carried: net reviewed diff changed — a human must re-approve', 1);
    }
    if (!humanClearance && !guardedRestamp && !restampAcrossHold) {
      const derived = deriveHumanCarry();
      // An unreadable review / full-thread read must not mint this accept WITHOUT its `cleared-human` marker: that would drop
      // the operator's clearance for good (the #4535 symptom) on what is only a read miss. Refuse, retryable, nothing written.
      if (derived.reviewsUnreadable) {
        emit(`${JSON.stringify(refusalResult({ pr: Number(pr), decision: { allowed: false, reason: derived.humanCarry.reason, retryable: true } }))}\n`);
        process.exit(1);
      }
      humanClearance = derived.clearance;
    }
    // PR #4631 round 11 (operator ruling 2026-10-10 ~19:25 ET): a native GitHub CHANGES_REQUESTED review, from any
    // reviewer identity (plateau-reviewer[bot], the operator), stops the carry. The across-hold and derived carries
    // already read the formal reviews through `latestAcceptRecord`; `decideRestampHumanClearance` read none, so a plain
    // restamp re-dated the `cleared-human` record past a standing change request (and the carry rule then saw that
    // review as "before the accept"). A restamp of a plain agent accept is the same carry (it moves `review:accepted` and
    // `reviewed-sha` onto a head nobody reviewed), so EVERY restamp asks, whatever the carry setting. Same evidence read,
    // same rule (`laterReviewHold`): unreadable = a retryable miss, a standing review = a decided refusal. Nothing is
    // written either way: the accept stays on its old head, and the drain's coverage read refuses to cover the moved head
    // by diff identity while the review stands (`readDrainAcceptance`), so a review of the head is owed.
    {
      const carried = humanClearance ? 'the operator clearance' : 'the accept';
      const { comments: carryComments, reviews } = readCarryEvidence();
      const stands = Array.isArray(reviews) ? laterReviewHold(reviews, latestAcceptRecord(carryComments, reviews)?.at ?? null) : null;
      if (stands !== false) {
        const reason = stands === null
          ? `the PR's formal reviews could not be read; a standing changes-requested review is unproven absent, so ${carried} is not carried`
          : `a formal GitHub changes-requested review stands on this PR; ${carried} is not carried (a review of the head is owed)`;
        emit(`${JSON.stringify(refusalResult({ pr: Number(pr), decision: { allowed: false, reason, ...(stands === null ? { retryable: true } : {}) } }))}\n`);
        process.exit(1);
      }
    }
  }

  // we:scripts/review-set-label.mjs#runReviewLabelCli — render the durable comment ONCE, here, so the bytes
  // that are size-checked, written and posted are the same bytes.
  if (to === 'restamp' && humanClearance) {
    // The full thread only (re-read when the page is full; a short page IS the thread): a page-first answer could cite a
    // source that a later carrier past comment 100 already ended.
    const sourceId = latestHumanClearanceSourceId(readCarryEvidence().comments);
    // R728: with no citable source the clearance cannot be carried. Readers would treat an uncited carrier as a plain
    // accept that ends the chain, so post exactly that: a plain restamp, never a `cleared-human` record nobody proved.
    humanClearance = sourceId ? { ...humanClearance, sourceId } : null;
  }
  // `none`: nothing was held when this was read, so it lifts no red-team hold. A hold that cannot be named is not
  // cleared: a record without the field would count for every hold.
  const seenRecords = to === 'clear-human' ? redTeamHeadRecords(prComments, pr, headSha) : [];
  const newest = seenRecords.filter(r => r.holds).at(-1);
  const seenHold = to !== 'clear-human' ? null : newest ? newest.id : 'none';
  const seenDigest = to === 'clear-human' ? clearedRecordsDigest(seenRecords) : null;
  if (to === 'clear-human' && !buildClearedSeenMarker(seenHold)) {
    fail('clearance refused: the newest hold on this head has no usable comment id, so the record cannot name what it saw', 1);
  }
  const commentBody = buildComment({
    to, actor, decision, headSha, reason: clearReason, reviewedDiff, clearerId, independence, humanClearance, seenHold, seenDigest,
}) + renderReferralCarryRecord(referralCarry) + rearmBinding;

  // we:scripts/review-set-label.mjs#runReviewLabelCli — THE SIZE GUARD, on the RENDERED bytes, before ANY write.
  // GitHub rejects a comment over `GH_COMMENT_MAX`. The cause this guard exists for: an oversize comment used to
  // be discovered AFTER the swap had landed (the swap went first), leaving the PR `review:accepted` with NO
  // `reviewed-sha` marker, which `acceptanceCoversHead` fails OPEN on, and the drain then merged with the
  // staleness gate disarmed. #2964 reordered the writes, so on a first accept an oversize body can no longer
  // reach that state — but the guard EARNS ITS KEEP MORE, not less: checking here means an oversize comment now
  // fails before ANY write at all (no orphan record, nothing to re-run around), and on an ALREADY-accepted PR the
  // swap still goes first, so this is the only thing standing between an oversize body and the old partial state.
  // PR #1057 review: the only guard used to be an argv projection
  // sitting inside the CLI's `if (bodyFileArg)` branch, so a long `--reason` with no `--body-file` walked straight
  // around it (reproduced: `gh pr edit` succeeded, `gh pr comment` 422'd, and re-running `clear-human` then
  // refused — "nothing to clear" — so recovery needed the raw `gh pr comment` this whole item exists to forbid).
  // Checking HERE, where the bytes are produced, is what makes it unskippable: no call path — this CLI, the
  // `npm run review:clear` wrapper, or an importer supplying its own `buildComment` — can route around it. The
  // argv projection stays as belt-and-braces only because it can name the offending flag before any gh call.
  if (commentBody.length > GH_COMMENT_MAX) {
    fail(`the rendered comment is ${commentBody.length} chars, over GitHub's ${GH_COMMENT_MAX} limit — trim the body/--reason/--actor (nothing was changed)`);
  }

  // PR #6529 round 3 — THE READER AGREES BEFORE ANY WRITE. A restamp that carries the operator's clearance must leave a
  // record the gate reader (`parseLatestHumanClearedSha`) reads as clearing THIS head. The writer's own proof can be
  // wider than the reader's (a fingerprint re-derived from git for a clearing comment that has none, a carrier with no
  // resolvable `cleared-from` source): posting it would lift the hold, and the reader would then still name the old head,
  // so the next tampering check reparks. So the rendered comment is read back through the reader, as an automation
  // carrier appended to the COMPLETE thread, before the ledger, the label or the comment is written. A disagreement is a
  // decided refusal: across the drain's mechanical park the hold goes to the operator; a plain restamp writes nothing.
  if (to === 'restamp' && humanClearance) {
    const thread = readCarryEvidence().comments;
    const selfCheck = { id: 'IC_restamp_reader_self_check', author: { login: AUTOMATION_LOGINS[0] ?? 'web-everything' }, body: commentBody };
    const readerSha = Array.isArray(thread) ? parseLatestHumanClearedSha([...thread, selfCheck]) : null;
    if (String(readerSha ?? '') !== String(headSha).toLowerCase()) {
      const why = `the restamped clearance would not be readable by the gate (it reads the clearance on ${readerSha ? String(readerSha).slice(0, 9) : 'no head'}, not ${String(headSha).slice(0, 9)}): `
        + 'the operator clearance has no reviewed-diff fingerprint or no citable source comment, so a carrier cannot prove it (R706)';
      if (restampAcrossHold) handMechanicalHoldToOperator(why);
      emit(`${JSON.stringify(refusalResult({ pr: Number(pr), decision: { allowed: false, reason: why,
        ...(restampAcrossHold && handOffRetryable ? { retryable: true } : {}) } }))}\n`);
      process.exit(1);
    }
  }

  // ────────────────────────────────────────────────────────────────────────────────────────────────────────
  // #3007 PHASE 1 — THE LEDGER ROW, WRITTEN FIRST, THEN MIRRORED TO THE LABEL.
  //
  // WHY HERE AND NOT AFTER THE gh CALLS. #3007 says the ledger is written first, and this is the one point
  // where that is both possible and safe: EVERY refusal is already behind us — the argv validation, the
  // #2953 OPEN-state gate, the #2844 self-clear refusal, the pure `decideSetLabel` decision and the size
  // guard have all run and none of them can fire again. The only thing that can still fail below is `gh`
  // TRANSPORT, and a transport failure does not un-form the verdict: the reviewer decided, and the row says
  // so. What it costs is an orphan row with no label, which `we:scripts/review-ledger-check.mjs` reports as
  // `unlabeled` — a visible Phase-1 observation, which is exactly what this phase is for.
  //
  // THIS IS NOT IN CONFLICT WITH #3035's OPPOSITE ORDER, and the difference matters. The declared `review-pr`
  // operation (`we:scripts/operations/review-pr.mjs`) puts its ledger effect at ordinal 2, AFTER the label
  // effect, on the stated grounds that "an orphan row in the merge authority is NOT inert, so it must never
  // precede the label it vouches for". That is right THERE, because from outside this process the operation
  // cannot see the five refusals above — its effect 1 shells this CLI, which may still refuse. It is right
  // HERE too, one layer down, because at this line those refusals have already happened. The two orderings
  // are the same rule ("never write the row while a refusal is still reachable") applied at two seams; the
  // operation's own sink is therefore a RECONCILER, not a second writer (see review-pr-io.mjs).
  //
  // FAIL-SOFT ON THE LEDGER, DELIBERATELY — EXCEPT a CLEARING verdict whose git write missed (F4, below): a ledger
  // write failure does NOT abort the verdict. In Phase 1 the
  // ledger is shadow — nothing merges on it — so refusing an operator's verdict because a shadow file could
  // not be written would trade a real capability for an imaginary one. The miss goes to stderr (so it is
  // visible in a run log) and the checker reports the PR as `unledgered`. This posture MUST be revisited at
  // Phase 2, where a missing row means an un-mergeable PR rather than a missing observation.
  //
  // THE `to` → VERDICT MAPPING IS NOT WRITTEN HERE. It lives in `verdictForLabelTarget`
  // (`we:scripts/lib/verdict-ledger.mjs`) because the declared operation's reconciling sink has to derive the
  // SAME verdict from the SAME `to` to decide whether the row it finds is this round's row. A private copy of
  // the ternary here is what made that comparison unsound (PR #1149 review): the two sides must agree by
  // construction, not by both happening to be maintained.
  // Re-read BEFORE the first durable write, including the shadow ledger. A replacement
  // verdict/clearance cannot be carried using evidence captured before it arrived.
  if (guardedRestamp) {
    try {
      const fresh = provider.readPrState(repo, pr);
      if (fresh.headRefOid !== expectedHead || classifyPrLiveness({ state: fresh.state }).outcome !== 'reviewable') {
        throw new Error('head or PR state changed before CI-heal carry');
      }
      const liveDecision = decideSetLabel({ to: 'restamp', currentLabels: fresh.labels });
      if (!liveDecision.allowed) throw new Error(liveDecision.reason);
      if (JSON.stringify(carryEvidence(fresh.comments)) !== JSON.stringify(originalEvidence)) {
        throw new Error('review verdict changed before CI-heal carry');
      }
      assertMandatoryReferralsCleared(fresh, { repo, pr, ...referralOptions });
    } catch (e) { fail(ghErr(e, 'CI-heal carry state unreadable'), 1); }
  }
  // A pinned accept (held item 177) or clear-human (#7332) re-reads the head BEFORE the first durable write too — the shadow ledger row below
  // is a write — so a push after the first read leaves no ledger row and no comment, not only no label.
  if (pinnedAccept || pinnedClearHuman) {
    let live = null;
    try { live = provider.readPrState(repo, pr).headRefOid; } catch (e) { fail(ghErr(e, 'gh pr view failed'), pinnedClearHuman ? 2 : 1); }
    if (live !== expectedHead) fail(pinnedClearHuman ? 'live head differs from --expect-head' : 'live head differs from --expect-head; nothing written', pinnedClearHuman ? 2 : 1);
  }

  // Check the pin before each write. At the label write, reuse the clearance check's
  // fresh state so a push during that read cannot bypass the pin.
  const assertPinnedRearmHead = (fresh) => {
    if (pinnedRearm && onlyIf !== 'missing' && (fresh ?? provider.readPrState(repo, pr)).headRefOid !== expectedHead) {
      throw new Error('live head differs from --expect-head');
    }
  };
  const recheckRearmClearance = ({ refuse = refuseRearm,
    readError = e => fail(ghErr(e, 'gh pr view failed'), 1) } = {}) => {
    let fresh;
    try {
      fresh = provider.readPrState(repo, pr);
      assertPinnedRearmHead(fresh);
    } catch (e) { return readError(e); }
    if (!Array.isArray(fresh.comments)) refuse('comments unreadable — cannot prove no human clearance');
    if (typeof fresh.headRefOid !== 'string' || !/^[0-9a-f]{7,40}$/i.test(fresh.headRefOid.trim())) refuse('head unreadable — cannot prove no human clearance');
    const freshComments = fullThread(fresh.comments, fresh.headRefOid, refuse).filter(isTrustedMarkerAuthor);
    if (headEverHumanCleared(freshComments, fresh.headRefOid.trim())) refuse('head carries a human clearance — a rearm never undoes it');
    return { fresh, freshComments };
  };
  // Missing-only rearm rechecks before any write and again at the label swap: clearance can arrive during the comment.
  let removals = presentRemoveLabels(decision.removeLabels, currentLabels);
  const recheckMissingRearm = () => {
    if (onlyIf !== 'missing') return;
    const { fresh, freshComments } = recheckRearmClearance();
    const freshDecision = decideSetLabel({ to: 'rearm', requireLive: 'missing', currentLabels: fresh.labels,
      acceptanceStillCoversHead: parseReviewedSha(freshComments) === fresh.headRefOid,
      humanClearedHead: headEverHumanCleared(freshComments, fresh.headRefOid.trim()) });
    if (!freshDecision.allowed) refuseRearm(freshDecision.reason);
    // A producer can restore readiness after our missing-routing observation. That new
    // decision supersedes this recovery, even without a reviewed-sha marker. Readiness
    // already present on the initial read still follows the stale-head re-arm policy.
    const readinessArrived = (expectNoReadiness || !hasReviewLabel(currentLabels, READY_TO_MERGE_LABEL))
      && hasReviewLabel(fresh.labels, READY_TO_MERGE_LABEL);
    if (fresh.state !== 'OPEN' || fresh.isDraft !== false || fresh.headRefOid !== expectedHead || readinessArrived) {
      fail('missing review handoff refused: state, draft status, head, readiness or review family changed before write', 1);
    }
    removals = presentRemoveLabels(decision.removeLabels, fresh.labels);
  };
  recheckMissingRearm();

  // Validate the fresh state before ANY write (ledger, comment or label swap).
  // Check acceptance before the ledger and comment, then recheck at the swap for intervening changes.
  if (to === 'accepted') {
    let fresh;
    try {
      fresh = provider.readPrState(repo, pr);
      if (fresh.headRefOid !== headSha) throw new Error('head changed before acceptance; hold retained');
      assertMandatoryReferralsCleared(fresh, { repo, pr, ...referralOptions });
    } catch (e) { fail(ghErr(e, 'acceptance evidence unreadable'), 1); }
    const freshDecision = decideSetLabel({ to, currentLabels: fresh.labels,
      sentBackSameHead: sameHeadSendBack(fresh.comments, fresh.headRefOid) });
    if (!freshDecision.allowed) {
      emit(`${JSON.stringify(refusalResult({ pr: Number(pr), decision: freshDecision }))}\n`);
      process.exit(1);
    }
  }

  // Returns the state it read, so the thread check below needs no second read.
  const assertClearHumanHead = () => {
    if (!pinnedClearHuman) return null;
    const live = provider.readPrState(repo, pr);
    if (live.headRefOid !== expectedHead) throw new Error('live head differs from --expect-head');
    return live;
  };
  // A clearance covers only what its first reading held: asked before the ledger row, the approval, the swap and the
  // comment. The mandatory referrals are asked over the same complete thread.
  let commentPosted = false;
  const assertNothingNew = state => {
    if (to !== 'clear-human') return;
    const page = state?.comments;
    const fresh = page?.length >= PR_COMMENTS_PAGE_SIZE ? provider.readComments(repo, pr) : page;
    // Only after this run posted is one comment with these words its own.
    const rulings = { pr, headSha, ownBody: commentPosted ? commentBody : '' };
    // A thread that lacks a comment just read, or a ruling read at first, proves nothing about what is new.
    if (!Array.isArray(fresh) || fresh.length < page.length
      || !page.every(c => fresh.some(full => sameThreadComment(full, c)))
      || newRulingsSince({ pr, headSha, first: fresh, fresh: prComments }).length) {
      throw new Error('complete comment thread unreadable before the clearance write');
    }
    assertMandatoryReferralsCleared({ ...state, comments: fresh }, { repo, pr, ...referralOptions });
    const added = newRulingsSince({ ...rulings, first: prComments, fresh });
    if (added.length) {
      const what = added.map(r => `${r.what}${r.id ? ` (comment ${r.id})` : ''}`).join(', ');
      throw new Error(`clearance refused, new on this head since the first reading: ${what}; read it, then run the command again`);
    }
  };
  let prWrite;
  try { prWrite = assertClearHumanHead(); } catch (e) { fail(ghErr(e, 'gh pr view failed'), 2); }
  try { assertNothingNew(prWrite); } catch (e) { fail(ghErr(e, 'clearance evidence unreadable'), 1); }
  // As for an accept: the test-gaming conditions are asked again on fresh state before the ledger row and at the swap.
  const assertTestGamingStillClears = (fresh) => {
    if (fresh.headRefOid !== headSha) throw new Error('head changed before the clearance; hold retained');
    const again = testGamingDecision(fresh);
    if (!again.allowed) throw new Error(again.reason);
  };
  if (byTestGaming) {
    try { assertTestGamingStillClears(provider.readPrState(repo, pr)); } catch (e) { fail(ghErr(e, 'clearance evidence unreadable'), 1); }
  }

  const ledgerVerdict = verdictForLabelTarget(to);
  let clearingLedgerMiss = false;
  let clearingLedgerError;
  // What a clearance has written so far: a refusal at the swap names it, because none of it is taken back.
  const standing = [];
  let lateRefusal = null;
  try {
    const appended = appendLedgerVerdict(buildVerdictRecord({
      repo,
      pr: Number(pr),
      verdict: ledgerVerdict,
      at: new Date().toISOString(),
      // The operator's quoted `--reason` when there is one (the `clear-human` honesty tax), else the pure
      // decider's own reason — so a row always says WHY, from whichever source actually had a reason.
      reason: clearReason || decision.reason,
      // THE CONTENT WITNESSES — recorded, never used as the key. See the header of `lib/verdict-ledger.mjs`
      // for the two proven defects (#3046 gap divergence, `#3052` heading divergence, both open under
      // `#3054`) that make this digest unfit to FIND a record by, and fine to STORE beside one.
      headSha,
      reviewedDiff: normalizeDiffFingerprint(reviewedDiff),
      reviewedContribution: normalizeContributionFingerprint(reviewedDiff),
      declaredActor: actor,
      session: clearerId,
      channel: normalizeChannel(channelArg),
      independence: independence ? independence.status : null,
      source: 'review-set-label',
    }));
    if (!appended.ok) {
      process.stderr.write(`review-set-label: verdict-ledger append REFUSED (#3007 shadow) — ${appended.errors.join('; ')}\n`);
      // F4 (`#verdict-ledger-pr-state-store` rule 4): a CLEARING verdict whose git write missed does NOT clear.
      // Any refused append of a CLEARING verdict is fatal (the git miss, or the home write failing after git landed);
      // a holding target still swaps (the hold must apply even when the ledger is down).
      clearingLedgerMiss = verdictClears(ledgerVerdict);
      clearingLedgerError = appended.git?.error ?? appended.errors.join('; ');
    } else if (to === 'clear-human') {
      // #5649 — the audit row beside the clearing verdict. Only `clear-human` writes one: an ordinary `accepted` is a
      // verdict, not an approval. A refused append blocks the swap (F4), so a clearance never lands without its row.
      // The two appends are not atomic: a retry after a lost approval appends a second clearing verdict, which is
      // harmless (clearing is idempotent).
      standing.push('the ledger verdict row');
      // The approval completes the clearing pair, so what arrived during the verdict write is asked first.
      const beforeApproval = assertClearHumanHead();
      try { assertNothingNew(beforeApproval); } catch (e) { lateRefusal = e; }
      let approval;
      if (!lateRefusal) try {
        approval = appendApproval(buildLedgerEvent({
          type: EVENT_TYPES.APPROVAL,
          repo,
          pr: Number(pr),
          at: appended.record?.at ?? new Date().toISOString(),
          approval: approvalKind,
          headSha: expectedHead,
          delegation: approvalDelegation,
          declaredActor: actor,
          session: clearerId,
          channel: normalizeChannel(channelArg),
          source: 'review-set-label',
        }));
      } catch (e) { approval = { ok: false, errors: [String((e && e.message) || e).split('\n')[0]] }; }
      if (!lateRefusal && !approval?.ok) {
        process.stderr.write(`review-set-label: approval-ledger append REFUSED (#5649) — ${(approval?.errors ?? []).join('; ')}\n`);
        clearingLedgerMiss = true;
        clearingLedgerError = approval?.git?.error ?? approval?.errors?.join('; ');
      } else if (!lateRefusal) standing.push('the approval row');
    }
  } catch (e) {
    if (to === 'clear-human') {
      clearingLedgerMiss = true;
      clearingLedgerError = String((e && e.message) || e).split('\n')[0];
    }
    process.stderr.write(`review-set-label: verdict-ledger append failed (#3007 shadow, ${clearingLedgerMiss ? 'fatal' : 'non-fatal'}) — ${String((e && e.message) || e).split('\n')[0]}\n`);
  }
  // Outside the try on purpose: a stubbed or real `process.exit` must never be swallowed by the non-fatal catch above.
  if (clearingLedgerMiss) {
    fail(`verdict-ledger write refused for a clearing verdict (F4): ${ledgerWriteErrorSummary(clearingLedgerError)}; the label is NOT swapped; retry once the ledger transport is reachable`, 1);
  }

  // we:scripts/review-set-label.mjs#runReviewLabelCli — THE SWAP: add the verdict label, remove the stale ones
  // (argv array, no shell). Intersect the decision's removals with the labels the PR ACTUALLY carries so
  // `gh pr edit --remove-label` is never handed an absent label (which errors).
  let preSwapLabels;
  let swapped = false;
  // Holds a swap-first clearance takes off only once its comment is recorded, so a run that stops leaves them on.
  let heldUntilRecorded = [];
  const stillStanding = () => (standing.length ? `; already recorded and still standing: ${standing.join(', ')}` : '');
  if (lateRefusal) fail(`${ghErr(lateRefusal, 'clearance evidence unreadable')}${stillStanding()}`, 1);
  // Adds back the holds a clearance's swap removes, whether or not that write reported success: adding a label that
  // is still there is harmless. Answers what it could not do.
  const holdLabels = [...REVIEW_HOLD_LABELS, REVIEW_LABELS.awaitingAdvisory];
  const holdsOn = labels => labels.map(l => (typeof l === 'string' ? l : l?.name)).filter(l => holdLabels.includes(l));
  const holdsRemoved = () => (to === 'clear-human' ? removals.filter(l => holdLabels.includes(l)) : []);
  const putBackHolds = () => {
    const holds = holdsRemoved();
    if (!holds.length) return '';
    try { provider.setLabels(repo, pr, { add: holds.join(','), remove: [] }); return ''; }
    catch { return `; could NOT put back ${holds.join(', ')}, add it by hand`; }
  };
  // What a failed clearance write left: only what a reading shows.
  const holdsReadBack = () => {
    if (to !== 'clear-human') return '';
    try { return `; hold labels read on the PR now: ${holdsOn(provider.readPrState(repo, pr).labels).join(', ') || 'none'}`; }
    catch { return '; the PR labels could not be read back'; }
  };
  // The holds on the reading the swap was judged on: the removal after the comment refuses any other.
  let holdsAtSwap = [];
  // Every label removal of a clearance goes through here: a fresh reading is asked, then the write, and a write that
  // reports a failure is undone. `late` is the removal of the held labels once the comment is recorded.
  const applySwap = ({ late = false } = {}) => {
    let onNow = null;
    const lateKept = () => (late ? `; the clearance comment is posted and this run took no hold label off after it${
      onNow ? `; hold labels read on the PR: ${onNow.join(', ') || 'none'}` : ''}; run the command again` : '');
    try {
      if (['accepted', 'restamp', 'clear-human'].includes(to)) {
        const fresh = provider.readPrState(repo, pr);
        if (to === 'clear-human') onNow = holdsOn(fresh.labels);
        if (fresh.headRefOid !== headSha && !(to === 'restamp' && newHeadArg && !mandatoryReferralState(fresh.comments).records.length)) throw new Error('head changed before acceptance; hold retained');
        assertMandatoryReferralsCleared(fresh, { repo, pr, ...referralOptions });
        if (to === 'accepted') {
          const freshDecision = decideSetLabel({ to, currentLabels: fresh.labels,
            sentBackSameHead: sameHeadSendBack(fresh.comments, fresh.headRefOid) });
          if (!freshDecision.allowed) throw new Error(freshDecision.reason);
        }
        if (byTestGaming) assertTestGamingStillClears(fresh);
        // PR #5273: the human-surface sweep can park `review:human` after the first read; this clearance supersedes
        // that park at this head, so remove it too. Any other concurrent hold keeps the first read's view.
        // After the comment no park is added: a hold that arrived since the swap refuses below.
        if (!late && to === 'clear-human' && !removals.includes(REVIEW_LABELS.human)
          && isHumanSurfacePark({ provider, repo, pr, labels: fresh.labels, headSha, comments: fresh.comments })) {
          removals = [...removals, REVIEW_LABELS.human];
        }
        assertNothingNew(fresh);
        if (late) {
          const added = onNow.filter(l => !holdsAtSwap.includes(l));
          if (added.length) throw new Error(`clearance refused, hold label new since the swap: ${added.join(', ')}`);
          if (!hasReviewLabel(fresh.labels, REVIEW_LABELS.accepted)) throw new Error(`clearance refused, ${REVIEW_LABELS.accepted} was taken off since the swap`);
        } else holdsAtSwap = onNow;
      }
    } catch (e) {
      fail(`${ghErr(e, 'gh pr edit failed')}${lateKept()}${stillStanding()}`, 1);
    }
    recheckMissingRearm();
    if (to === 'rearm') {
      const { fresh } = recheckRearmClearance();
      if (pinnedPlainRearm) {
        if (!Array.isArray(fresh.labels) || !fresh.labels.every(l => {
          const name = typeof l === 'string' ? l : l?.name;
          return typeof name === 'string' && name.length > 0;
        })) {
          fail('pre-swap labels unreadable — cannot guarantee re-arm rollback', 1);
        }
        preSwapLabels = fresh.labels.map(l => typeof l === 'string' ? l : l.name);
      }
    }
    if (!late) heldUntilRecorded = acceptanceAlreadyLive ? holdsRemoved() : [];
    const remove = late ? heldUntilRecorded.filter(l => onNow.includes(l)) : removals.filter(l => !heldUntilRecorded.includes(l));
    try {
      provider.setLabels(repo, pr, { add: decision.addLabel, remove });
      swapped = true;
    } catch (e) {
      // The write may have landed, in whole or in part, before it reported the failure.
      fail(`${ghErr(e, 'gh pr edit failed')}${putBackHolds()}${holdsReadBack()}${late ? '; run the command again' : ''}${stillStanding()}`, 1);
    }
  };

  // we:scripts/review-set-label.mjs#runReviewLabelCli — THE DURABLE RECORD. Write the body to a temp file to dodge
  // shell-quoting pitfalls (emoji/newlines), then `--body-file`. This is the half that carries the `reviewed-sha`
  // (and `reviewed-diff`) marker the #2409 staleness gate reads.
  let restampedAt;
  const postComment = () => {
    // Refused or failed after the swap: put back the holds it removed, so none is dropped without a record.
    const failKeepingHolds = (message, code) => fail(`${message}${swapped ? putBackHolds() : ''}`, code);
    let live;
    try { live = assertClearHumanHead(); } catch (e) { failKeepingHolds(ghErr(e, 'gh pr view failed'), 2); }
    if (to === 'clear-human') {
      try { assertNothingNew(live); } catch (e) { failKeepingHolds(ghErr(e, 'clearance evidence unreadable'), 1); }
    }
    let commentFailure;
    for (let attempt = 0; attempt < (pinnedPlainRearm ? 3 : 1); attempt++) {
      // Keep pin failures outside the provider retry catch: a moved head must
      // never receive a marker (or a compensating label write) for the old head.
      if (resumePinnedRearm) {
        const { fresh, freshComments } = recheckRearmClearance();
        if (!hasReviewLabel(fresh.labels, REVIEW_LABELS.pending)
          || [REVIEW_LABELS.changes, REVIEW_LABELS.accepted, REVIEW_LABELS.human, REVIEW_LABELS.heldMechanical]
            .some(label => hasReviewLabel(fresh.labels, label))) fail('pending re-arm state changed before marker write', 1);
        const verdict = latestChangesVerdict(freshComments);
        if (rearmVerdictKey(verdict) !== rearmVerdictKey(rearmVerdict)) fail('latest changes verdict changed before marker write — retry the pinned re-arm', 1);
        if (coveringRearm(freshComments, verdict)) return;
      } else {
        try { assertPinnedRearmHead(); } catch (e) { fail(ghErr(e, 'gh pr comment failed'), 1); }
      }
      try {
        restampedAt = Date.now();
        provider.postComment(repo, pr, commentBody);
        commentPosted = true;
        if (to === 'clear-human') standing.push('the clearance comment');
        break;
      } catch (e) { commentFailure = ghErr(e, 'gh pr comment failed'); }
      if (pinnedPlainRearm && attempt < 2) rearmRetrySleep(1000);
    }
    if (commentPosted) {
      if (heldUntilRecorded.length) applySwap({ late: true });
      return;
    }
    // A post that reports a failure may still have landed, so the refusal does not say that no record was made.
    const maybePosted = to === 'clear-human' ? `; the clearance comment may have been posted all the same${stillStanding()}` : '';
    if (!pinnedPlainRearm) failKeepingHolds(`${commentFailure}${maybePosted}`, 1);
    if (resumePinnedRearm) fail(`${commentFailure}; PR is review:pending without a marker — retry the same pinned re-arm`, 1);
    try {
      const { fresh, freshComments } = recheckRearmClearance({
        refuse: reason => { throw new Error(reason); },
        readError: e => { throw e; },
      });
      if (JSON.stringify(carryEvidence(freshComments)) !== rearmRollbackEvidence) {
        throw new Error('review verdict evidence changed before rollback — newer review state retained');
      }
      if (!Array.isArray(fresh.labels) || !fresh.labels.every(l => {
        const name = typeof l === 'string' ? l : l?.name;
        return typeof name === 'string' && name.length > 0;
      })) throw new Error('rollback labels unreadable — cannot prove the re-arm state is unchanged');
      const relevantLabels = labels => [...new Set(labels.filter(name =>
        name.startsWith('review:') || decision.removeLabels.includes(name) || name === decision.addLabel))].sort();
      const expectedLabels = [...preSwapLabels.filter(name => !removals.includes(name)), ...(decision.addLabel ? [decision.addLabel] : [])];
      if (JSON.stringify(relevantLabels(fresh.labels.map(l => typeof l === 'string' ? l : l.name)))
        !== JSON.stringify(relevantLabels(expectedLabels))) {
        throw new Error('re-arm labels changed before rollback — newer review state retained');
      }
      // Invert only this swap. Restore every removed pre-swap label, and remove
      // the new pending hold only if it was absent before the attempt.
      provider.setLabels(repo, pr, {
        add: removals.filter(label => preSwapLabels.includes(label)).join(','),
        remove: decision.addLabel && !preSwapLabels.includes(decision.addLabel) ? [decision.addLabel] : [],
      });
    } catch (e) {
      fail(`${commentFailure}; rollback failed: ${ghErr(e, 'gh pr edit failed')}; review:pending without a marker may remain — inspect the current review state before retrying the pinned re-arm`, 1);
    }
    fail(`${commentFailure}; pre-swap labels restored — no re-arm attempt consumed; retry the pinned re-arm`, 1);
  };

  // #2964 — THE ORDER THESE TWO LAND IN IS THE SAFETY PROPERTY, and it is NOT the same order in both cases.
  //
  // They are two non-atomic `gh` calls, so one of them can land alone. Which half is
  // SAFE TO LOSE depends on one thing: whether `review:accepted` is ALREADY live on this PR.
  //
  //   • NOT already accepted (the ordinary first accept, and every `changes` / `rearm` / `clear-human` bounce) —
  //     COMMENT FIRST, except the pinned plain re-arm below. An orphan acceptance comment is INERT: `parseReviewedSha` is only ever reached behind a live
  //     `review:accepted` check (lazily, inside `if (hasReviewLabel(...accepted))` in `we:scripts/merge-ai-prs.mjs`,
  //     and again inside `decideReviewGate`'s accepted branch), so a marker with no label behind it is never read
  //     and the command stays re-runnable. An orphan LABEL is not inert: `review:accepted` with no marker makes
  //     `acceptanceCoversHead` fail OPEN, and the drain then merges with the #2409 staleness gate disarmed. Under
  //     the old edit-first order that was the reachable state — the exact hole this item was filed for.
  //
  //   • ALREADY accepted (the re-accept-after-a-fix flow: accepted at an older head, a commit rode in, the reviewer
  //     re-verdicts) — SWAP FIRST, the pre-#2964 order, deliberately kept HERE and only here. The swap degenerates
  //     to an idempotent `--add-label review:accepted`, so comment-first would post a marker naming the LIVE head
  //     while the acceptance is already live: `parseReviewedSha` takes the LATEST marker, `acceptanceCoversHead`
  //     flips to `covers: true`, and a run whose `gh pr edit` then FAILED would have FRESHENED the coverage of an
  //     acceptance it never applied — the drain lands a tree no successful swap vouched for. Swap-first keeps the
  //     marker on the swap side of that seam: a failed edit exits before the comment, the durable marker still
  //     names the OLD head, and the gate correctly re-parks. (Losing the comment after a successful swap here
  //     costs a RECORD, not the gate: the marker stays stale, which is the strict direction.)
  //
  // This is shape 1 from the item ("keep the marker on the swap side of the seam"), narrowed to the one case where
  // the marker is not inert. Shape 1 applied UNCONDITIONALLY — record first without the marker, swap, then stamp
  // the marker in a second comment — was rejected because it leaves the headline hole open: a failed marker post
  // after a successful swap is still `review:accepted` + no marker + fail-open. Shape 2 (refuse the run outright
  // when the PR is already accepted) was rejected because it removes the re-accept path the #2409 gate depends on
  // to un-stick a re-parked PR, and the item says that needs its own replacement.
  //
  // The test is keyed on the LABEL, not on `to`, on purpose: `buildComment` is caller-supplied, so this harness
  // cannot know whether a given importer's body stamps a marker. Assuming it might is the conservative direction.
  //
  // PINNED PLAIN RE-ARM: swap first, then try the marker at most three times. Its
  // marker counts a repair round even with review:changes still live, so posting
  // first could suppress orphan recovery after a failed swap. If all posts fail,
  // invert the swap to restore the exact pre-swap label set: no marker means no
  // consumed round. A rollback failure explicitly reports pending without a marker.
  // Every write, including retries and rollback, rechecks --expect-head. A pin
  // failure stops writes; the pending state can be resumed using that same pin.
  // A process death between swap and marker is recovered by a pinned pending-only
  // retry: post just the missing marker, bound to the latest changes verdict.
  // A trusted covering marker AFTER that verdict in thread order (including within
  // the same timestamp second) makes resume a no-op. Human clearance still refuses.
  // Other targets and missing-only recovery retain their own ordering protocol.
  // #x8xf5rl — the order now comes from the PURE `writeOrder`, so the property this block spends forty lines
  // explaining is finally assertable. The steps themselves are unchanged; only the choosing moved.
  const acceptanceAlreadyLive = hasReviewLabel(currentLabels, REVIEW_LABELS.accepted);
  // Guarded carry leaves the live acceptance label alone; its fresh-state check already ran before the ledger.
  const steps = { comment: postComment, swap: guardedRestamp ? () => {} : applySwap };
  const order = resumePinnedRearm ? ['comment'] : pinnedPlainRearm ? ['swap', 'comment'] : writeOrder({ acceptanceAlreadyLive });
  for (const step of order) { steps[step](); }
  const refreshFn = refreshGate ?? (liveGhProviders.has(provider) ? refreshMergeGateAfterRestamp : null);
  // A test-gaming clearance of an accepted PR changes no label, so nothing else re-runs the failed gate check.
  const gateRefresh = (to === 'restamp' || byTestGaming) && refreshFn
    ? refreshFn({ repo, pr, head: headSha, restampedAtMs: restampedAt }) : null;
  signalFix({ repo, pr, label: decision.addLabel });
  // PR #5273: labels have no conditional write. A re-park that read before this clearance can land its
  // `review:human` after the swap. When the comment went last, read once more after it and undo only that park.
  // (Comment-first order needs no extra read: the swap's own fresh read already follows the comment.)
  // The re-park re-reads after its own write too, so at least one side sees the other.
  if (to === 'clear-human' && acceptanceAlreadyLive) reassertHumanClearance({ provider, repo, pr, headSha });
  if (to === 'clear-human') {
    try {
      const r = closeConfirmRuns({ repo, pr, headSha });
      if (r.closed.length || r.failed.length) process.stderr.write(`review-set-label: confirm runs abstained ${JSON.stringify(r.closed)} failed ${JSON.stringify(r.failed)}\n`);
    } catch { /* best effort: the clearance stands */ }
  }

  // #4258-shape — THE APPROVAL-TIME PREVENTION-FILING DEFAULT (operator, 2026-09-27). Runs ONLY for the two
  // targets that just recorded an acceptance above; `changes`/`rearm`/`restamp` never reach it (and
  // `runApprovalPreventionFiling`'s own `selectApprovalPreventionFindings` call would refuse them too — this
  // guard just avoids the wasted call). Strictly AFTER the write-order loop above: the approval is already
  // durable by this line, so nothing below can ever cost it (see that function's own header).
  if (to === 'accepted' || to === 'clear-human') {
    runApprovalPreventionFiling({
      to, repo, pr, headSha, commentBody, prComments, provider, fileApprovalPrevention, findFiledApprovalPrevention,
    });
  }

  // #3949 — fixes three defects the #3867 prep skeptic found in the #3690 v1 cut this replaces:
  //
  //   (a) THE OLD `!isDelegationTripleGraduated(...)` GATE STOPPED EVERY WRITE ONCE A TRIPLE GRADUATED. A
  //       triple's trial history must keep accumulating past graduation or rule 6's computed demotion
  //       (platform-decisions.md#delegation-trial-record-graduation) can never fire — there would be no rows
  //       to compute it from. Dropped: logging no longer asks whether the triple is graduated at all.
  //
  //   (b) EVERY WRITE HARD-CODED `outcome:'landed', findings:null`, so a `review:changes` verdict — the
  //       independent review ACTUALLY finding a problem — was never written (the write only ever fired on
  //       `to === 'accepted'`). Fixed by ALSO firing on `to === 'changes'` on this channel, deriving
  //       `outcome`/`findings`/`informative` from the SAME `bounceEvidence` (#3334) the label decision itself
  //       was already made from — never a second, parallel read of the write-up. A `changes` round is logged
  //       `outcome: 'reworked'` (a confirmed miss — `we:scripts/lib/provider-routing.mjs#isCleanRecord` reads
  //       only `outcome`, so this alone is what makes demotion computable) with `informative: true` unless the
  //       write-up asserts a KNOWN zero finding count with no defect described. A clean `accepted` keeps the v1
  //       `outcome:'landed'/findings:null` shape — distinguishing a first-round clean accept from a
  //       reworked-then-landed one needs this PR's verdict-ledger.mjs history, still a separate follow-up.
  //
  //   (c) #3801 FORK 2: `self-fix`/`other` ARE NEVER PRODUCED BY ANY DISPATCH PATH. A PR's delegation marker
  //       can still carry either taskType (the marker's own vocabulary is unchanged here — out of this card's
  //       file scope), so this write path REFUSES to log a trial for one rather than silently producing the
  //       row Fork 2 forbids.
  //
  // THE DEDUP KEY IS NOW `(pr, outcome)`, NOT BARE `pr`. A single PR can legitimately carry MORE than one
  // session-delegation row — a `changes` round (outcome `reworked`), then a later `accepted` round on the
  // fixed head (outcome `landed`) — and each is a real, distinct trial that must be recorded; keying on `pr`
  // alone silently dropped every round after the first one ever written for that PR. Re-running the SAME
  // verdict for the SAME PR (a retry) still writes at most once, because it maps to the SAME outcome.
  if ((to === 'accepted' || to === 'changes') && normalizeChannel(channelArg) === REVIEW_PR_CHANNEL) {
    try {
      const delegation = parseDelegationMarker(prBody);
      if (delegation && FORBIDDEN_DELEGATION_TASK_TYPES.includes(delegation.taskType)) {
        process.stderr.write(
          `review-set-label: delegation trial NOT logged (#3801 Fork 2) — taskType '${delegation.taskType}' `
          + 'is never produced by any dispatch path\n',
        );
      } else if (delegation) {
        const isMiss = to === 'changes';
        const outcome = isMiss ? 'reworked' : 'landed';
        const trialStore = readTrialStore(trialLogIo);
        const alreadyLogged = (trialStore?.records ?? []).some((row) =>
          row.dispatchKind === 'session-delegation' && row.pr === Number(pr) && row.outcome === outcome);
        if (!alreadyLogged) {
          // `findingCount` is tri-state (#3334): `null` means the write-up carried no rendered heading (a
          // hand-written body), which is never treated as a KNOWN zero — the miss is still informative. Only
          // an explicit, known zero (the juror found nothing; the bounce, if any, rests on a stated procedural
          // reason rather than a discovered defect) is not counted as the positive control — a reason alongside
          // a known zero explains why the PR is parked, it does not turn an absence of findings into one.
          const knownZeroFindings = isMiss && bounceEvidence.findingCount === 0;
          const findings = isMiss
            ? (bounceEvidence.findingCount !== null
              ? `review:changes — ${bounceEvidence.findingCount} finding(s)${bounceEvidence.reason ? `: ${bounceEvidence.reason}` : ''}`
              : (bounceEvidence.reason || 'review:changes verdict (finding count unknown)'))
            : null;
          // `changedFiles` (#4034 follow-up, card 4034b) — the PR's changed files, net versus its base, read
          // ONLY so a `reworked` row carries the scope evidence `we:scripts/lib/critical-work.mjs` needs to
          // judge criticality from the record instead of failing closed on "unknown scope". Best-effort and
          // isolated in its OWN try: a `gh` hiccup fetching the file list must never cost the trial row itself,
          // which is the durable fact this whole block exists to record.
          let changedFiles = null;
          try {
            changedFiles = typeof provider.readPrFiles === 'function' ? provider.readPrFiles(repo, pr) : null;
          } catch (e) {
            process.stderr.write(`review-set-label: could not read PR #${pr}'s changed files (non-fatal, changedFiles stays null) — ${String(e?.message ?? e).split('\n')[0]}\n`);
          }
          const logged = logTrialFn({
            provider: delegation.provider,
            model: delegation.model,
            taskType: delegation.taskType,
            taskDescription: prTitle || `PR #${pr}`,
            outcome,
            verifiedBy: 'independent-claude',
            findings,
            ...(isMiss ? { informative: !knownZeroFindings } : {}),
            pr: Number(pr),
            changedFiles,
          }, trialLogIo);
          // No commit+push step any more (#3690's publish, retired by #4155): the store is ONE shared file outside
          // every checkout, so the row is already where every other checkout and daemon reads it.
          if (logged === null) throw new Error('could not write trial to the scorecard store');
        }
      }
    } catch (e) {
      process.stderr.write(`review-set-label: delegation trial append failed (#3690/#3949, non-fatal) — ${String((e && e.message) || e).split('\n')[0]}\n`);
    }
  }

  // we:scripts/review-set-label.mjs#runReviewLabelCli — re-read the labels so the printed result reflects the
  // true post-swap state (tolerant: fall back to a locally-derived set if the re-read fails).
  let newLabels, labelsObserved;
  if (onlyIf === 'missing') {
    try {
      const after = provider.readPrState(repo, pr);
      if (after.state !== 'OPEN' || after.headRefOid !== expectedHead || !Array.isArray(after.labels)
        || !after.labels.every(l => typeof (typeof l === 'string' ? l : l?.name) === 'string' && (typeof l === 'string' ? l : l.name).length > 0)) throw new Error('invalid post-write state');
      newLabels = after.labels.map(l => typeof l === 'string' ? l : l.name);
      if (!newLabels.includes(REVIEW_LABELS.pending) || newLabels.some(l => l.startsWith('review:') && l !== REVIEW_LABELS.pending)
        || decision.removeLabels.some(l => newLabels.includes(l))) throw new Error('label transition was not observed');
    } catch (e) { fail(`missing review handoff could not be verified: ${e.message}`, 1); }
  } else try {
    const readback = provider.readLabels(repo, pr).map((l) => (typeof l === 'string' ? l : l && l.name));
    newLabels = readback.filter(Boolean);
    labelsObserved = readback.every(l => typeof l === 'string' && l.trim().length > 0);
  } catch {
    const names = (Array.isArray(currentLabels) ? currentLabels : [])
      .map((l) => (typeof l === 'string' ? l : l && l.name)).filter(Boolean)
      .filter((n) => !removals.includes(n));
    newLabels = [...new Set([...names, decision.addLabel])];
  }

  emit(`${JSON.stringify({ ...successResult({ pr: Number(pr), to, decision, labels: newLabels }),
    ...(labelsObserved ? { labelsObserved: true } : {}),
    ...(gateRefresh ? { gateRefresh } : {}) })}\n`);
  process.exit(0);
}

/**
 * we:scripts/review-set-label.mjs#buildVerdictComment — the reviewer-verdict comment body. PURE, so the one
 * place the `reviewed-sha` marker is attached to an accept is unit-testable.
 *
 * #2882 — `body` is the OPTIONAL caller-supplied write-up. The loop console records a one-line verdict and
 * passes nothing; `/review` (`we:skills-src/review/SKILL.md`) passes its full findings + verdict via
 * `--body-file`. Before this, the CLI could only emit the fixed one-liner, so `/review` hand-rolled
 * `gh pr edit` + `gh pr comment` to get a detailed comment — and thereby lost the marker AND bypassed
 * INVARIANT 2, which lives in `decideSetLabel` and only binds callers that come through here. Accepting a body
 * removes the reason to route around the single home.
 *
 * #2409 — on `accepted` the reviewed head SHA is stamped (`buildReviewedShaMarker`) so the drain can later
 * refuse to honour the acceptance if the head advanced past the reviewed tree.
 *
 * THE STAMP MUST WIN, AND THE READER DECIDES WHAT WINNING MEANS. `parseReviewedSha` is LAST-match-wins (it
 * scans every marker in a body and keeps the final one), so this builder does two things, belt and braces:
 *   1. it STRIPS any `reviewed-sha` marker out of the caller's body — a `/review` write-up legitimately quotes
 *      a prior round's marker while explaining why the head moved (#983's re-accept comment did exactly that),
 *      and a quoted marker must never be mistaken for this verdict's claim; and
 *   2. it appends its own marker LAST, so even a marker this strip failed to recognise cannot outrank it.
 * The first cut of #2882 put the marker FIRST and reasoned backwards about the reader — which silently
 * REGRESSED the pre-#2882 behaviour, because a quoted marker then overwrote the stamp. Caught in review on
 * PR #1005. The pin for this is a ROUND-TRIP assertion through the real `parseReviewedSha`, never a
 * string-position one: verifying producer and consumer independently is exactly how the inversion hid.
 *
 * The marker is omitted on `changes`, and when the head SHA is unavailable (`buildReviewedShaMarker` → '') the
 * gate fails open rather than reading a garbage marker.
 * #2844 — an acceptance also stamps WHO cleared it (`cleared-by-actor`, the harness session id — NOT the
 * free-text `--actor`, which is the point) and, when independence could NOT be established, says so in the
 * attribution. A clearance record that names only a self-declared actor is the "asserted but unenforced" state
 * this item exists to end; naming the id makes a later self-clear audit a machine read, not an archaeology.
 *
 * #2898 — THE CHANNEL IS AN INPUT, NOT A CONSTANT. This sentence used to end "via the Plateau Loop review
 * console" unconditionally, written when the module had exactly one caller. It now has four (the console, the
 * conveyor re-arm, `/review`, and since #3035 the declared `review-pr` operation), so the constant asserted a
 * provenance three of them did not come through. It was observed live on PR #1146: the operation's own footer
 * said *"Recorded through the declared `review-pr` operation (#3035)"* while this line, higher in the SAME
 * comment, credited the console. A durable record that states two provenances is worse than one that states
 * none — so a caller that supplies no `channel` now gets the NEUTRAL sentence (`Recorded by <actor>.`), never
 * another caller's identity. The caller knows the surface; it is told, and this renders what it is given.
 *
 * @param {{to:string, actor:string, headSha?:string, body?:string, reason?:string, reviewedDiff?:string,
 *   clearerId?:string, independence?:{independent:boolean,status:string,reason:string}|null,
 *   channel?:string, humanClearance?:{actor:string,sha:string,sourceId?:string}|null}} o -
 *   #x169fqe: `reviewedDiff` is the raw diff (or a precomputed fingerprint) the verdict was formed against.
 *   Omitted → no diff marker → the gate falls back to SHA identity, i.e. pre-#x169fqe behaviour.
 *   #2898: `channel` is the SURFACE the verdict came through, free text like `actor` (see `normalizeChannel`).
 *   #x9krtkb: `humanClearance` is ONLY meaningful on `to==='restamp'` — the caller's own proof (see
 *   `runReviewLabelCli`) that the acceptance being carried across this rebase was a `clear-human` ceremony AND
 *   that the reviewed content is unchanged at the new head. `null`/omitted renders a PLAIN restamp, exactly as
 *   before this field existed — a restamp of a plain agent accept must never mint a human clearance.
 * @returns {string}
 */
export function buildVerdictComment({
  to, actor, headSha = '', body = '', reason = '', reviewedDiff = '', clearerId = '', independence = null,
  channel = '', humanClearance = null, seenHold = null, seenDigest = null,
} = {}) {
  // #2895 — `clear-human` stamps the marker for the same reason `accepted` does: it IS an acceptance (it adds
  // review:accepted), so the drain must be able to refuse it later if the head advances past the cleared tree.
  // #x169fqe — the reviewed DIFF is stamped alongside the reviewed SHA, so a later content-preserving rebase
  // (the drain's own manifest-drop pass) can be recognised as covered instead of invalidating this accept.
  // `buildReviewedDiffMarker` returns '' when no diff was supplied, in which case the record carries only the
  // SHA and the gate behaves exactly as it did before this change.
  // #x9xqexm — the CONTRIBUTION fingerprint is stamped from the SAME `reviewedDiff` text (no extra git call), so
  // the drain can tell "the base moved under this lane" from "new content arrived". Without it the `reviewed-diff`
  // digest changes every time `main` shifts a context line or a hunk offset, which the drain's own rebase-drop
  // pass causes within minutes of every accept — measured on PR #1100, where the clearance was revoked 3m07s
  // after it was granted over three lines of pure base movement.
  const stampsAcceptance = to === 'accepted' || to === 'clear-human' || to === 'restamp';
  // #x9krtkb — is THIS restamp carrying a human clearance forward? Only ever true on `to==='restamp'`, and only
  // when the caller (`runReviewLabelCli`) already proved both halves — see the param doc above. Named once so
  // the marker block and the attribution/heading text below can't drift on what "carrying" means.
  const carriesHumanClearance = to === 'restamp' && !!humanClearance;
  // #xmnl36p — `clear-human` ALSO stamps a machine-readable clearance marker, so an automated re-score can read
  // the clearance back and announce that it is overriding one (`parseOperatorClearance`). Until this, the only
  // record was the prose attribution below — which the reader still parses as a fallback, so clearances written
  // before this item (WE PR #1106 among them) are covered too. The marker adds NO authority: nothing merges on
  // it; it exists so a re-hold can be loud instead of silent.
  // #x9krtkb — `restamp` stamps the SAME marker, with the ORIGINAL clearer's name, when `carriesHumanClearance`
  // — this is what makes `parseLatestHumanClearedSha` (which binds `reviewed-sha` and `cleared-human` to the
  // SAME comment) see THIS comment as human-covered too, so the carry survives a SECOND rebase off THIS
  // restamp rather than only the first one off the original clear-human.
  const marker = stampsAcceptance
    ? [
      buildReviewedShaMarker(headSha),
      buildReviewedDiffMarker(reviewedDiff),
      buildReviewedContributionMarker(reviewedDiff),
      to === 'clear-human' ? [buildClearedHumanMarker(actor), buildClearedSeenMarker(seenHold, seenDigest)].filter(Boolean).join(' ')
        : carriesHumanClearance ? buildClearedHumanMarker(humanClearance.actor) : '',
      carriesHumanClearance ? buildClearedFromMarker(humanClearance.sourceId) : '',
      // The shared marker builder refuses only `\n`; a CR or U+2028/9 in the id would still end the marker's line
      // early, so the id is refused (no marker, like an unusable id) before it reaches that builder.
      buildClearerActorMarker(/[\r\n\p{Zl}\p{Zp}]/u.test(String(clearerId)) ? '' : clearerId),
    ].filter(Boolean).join('\n')
    : '';
  // #2844 — the independence line. Printed ONLY when the bar was not met, so a clean record stays terse.
  // Silence would be the failure mode: a reader must not infer independence from its absence.
  //
  // TWO SHAPES, because two different things happened (PR #1100 review). A `clear-human` self-clear is the
  // EXEMPTION — the human ceremony ran on a PR opened by the same session, which is the operator's ordinary
  // workflow (a subagent inherits its parent's session id), and the record must say THAT rather than filing it
  // under the same ⚠️ as an accept whose independence merely could not be checked. Everything else that failed
  // the bar keeps the ⚠️ wording. On `--to=accepted` a proven self-clear never reaches here at all — the CLI
  // refuses it before any write — so that combination only ever renders in the size projection.
  // A value rendered inside a prose line: every line break (`^` under /m in parseAdvisories also matches after CR and
  // U+2028/9) would start a new line a plain-prose reader treats as its own, so fold each run into one space and trim,
  // the same normalization `buildClearedHumanMarker` applies to the actor it stamps.
  const oneLine = (value) => String(value).replace(/(?:\r\n|[\r\n\u{2028}\u{2029}])+/gu, ' ').trim();
  const humanCeremonyExemption = to === 'clear-human' && independence
    && independence.status === INDEPENDENCE.SELF_CLEAR;
  const independenceNote = !(stampsAcceptance && independence && independence.independent === false)
    ? ''
    : humanCeremonyExemption
      ? '\n\n🧑 SELF-CLEAR, not an independent clearance (#2844). The clearing '
        + `actor is this PR's own author (${oneLine(clearerId)}) — a subagent inherits its parent's session id, so any clear `
        + 'run from the session that opened the PR reads as a self-clear. `--to=clear-human` is EXEMPT from '
        + 'the self-clear refusal that binds `--to=accepted`: it is refused unless there is a hold to clear, '
        + 'and it requires the explicit actor and the quoted reason above. This record does not show whether a '
        + 'human or an agent acting for one ran it. Read this as "the PR\'s own session cleared it through the '
        + 'sanctioned path", NOT as "a human ceremony cleared it" and NOT as "an independent reviewer cleared it".'
      : `\n\n⚠️ Independence NOT established for this clearance (#2844): ${oneLine(independence.reason)}. `
        + 'This record does not show that a party other than the author cleared it.';
  const text = String(typeof body === 'string' ? body : '').trim();
  const heading = to === 'clear-human'
    ? '✅ review — `review:human` cleared via the sanctioned path'
    // #x5e2ldj — `restamp` gets its OWN heading. It is not an accept (no review was run) and emphatically not a
    // bounce; rendering it as either would make the durable comment say something that did not happen. The
    // review of PR #1482 caught this exact defect: the ternary fell through to the BOUNCE heading, so a
    // re-stamped ACCEPTANCE would have announced itself as "changes requested".
    : to === 'restamp' ? '📌 review — acceptance re-stamped after a rebase (no new review)'
      : to === 'accepted' ? '✅ review — accepted' : '🔁 review — changes requested';
  // #2895 — the attribution is the point of the whole item: a raw `gh` call recorded none of this. On the
  // gate-self path it must state EXACTLY what the record proves and no more. It proves the sanctioned path was
  // followed; it does NOT prove a human followed it, because `--actor` and `--reason` are free text and nothing
  // here verifies either. Saying so in the durable record is the honesty tax, and it is not optional: a reader
  // who trusts this further than it earns is the failure mode the deferral of the actor signal creates.
  // #x9krtkb — the CARRIED-CLEARANCE sentence. It must say, in plain words, that (a) a human cleared this PR
  // before, (b) THIS record did not run a review of its own, and (c) the clearance still stands because the
  // drain's own rebase preserved the content — naming the original clearer so a reader never has to go dig for
  // which comment actually granted it. This is the sentence #2572 lacked, which is what let the anti-test-
  // gaming gate see "latest accept-shaped comment has no cleared-human marker" and re-park review:human on a
  // PR a human had just cleared minutes earlier.
  const carriedClearanceNote = carriesHumanClearance
    ? ` The HUMAN clearance ${oneLine(humanClearance.actor)} granted (reviewed-sha ${String(humanClearance.sha).slice(0, 12)}…) `
      + (channel === 'ci-heal'
        ? 'is carried forward to this head after the CI-heal coverage proof passed: the '
        : 'is carried forward to this head: the drain\'s own content-preserving rebase moved the tree, and the ')
      + 'reviewed diff/contribution is unchanged, so that clearance still covers it (#x9krtkb). No new review '
      + 'ran here — `review:human` stays cleared on the strength of the ORIGINAL clearance, not a fresh one.'
    : '';
  const attribution = to === 'clear-human'
    ? `Cleared by ${oneLine(actor)} via \`review-set-label.mjs --to=clear-human\` (#2895).\n\n`
      // Every line break starts a new quoted line: `^` under /m (parseAdvisories) also matches after CR and U+2028/9.
      + `> ${String(reason || '').split(/\r\n|[\r\n\u{2028}\u{2029}]/u).join('\n> ')}\n\n`
      + 'What this record proves: the clearance went through the sanctioned tool, so the label swap, the '
      + '`reviewed-sha` stamp and this comment exist and agree. What it does NOT prove: that a human performed '
      + 'it. The actor name and the reason above are free text and nothing verifies who supplied them — #2895 '
      + 'deferred the unforgeable actor signal (no local construct survives an agent with shell access on the '
      + 'same machine), and #2946 is the durable fix.'
    : `Recorded by ${oneLine(actor)}${normalizeChannel(channel) ? ` via ${normalizeChannel(channel)}` : ''}.${carriedClearanceNote}`;
  // ────────────────────────────────────────────────────────────────────────────────────────────────────────
  // THE RENDER BOUNDARY (PR #1147 review — the structural close of the marker-forgery class).
  //
  // Everything ABOVE this line is PROSE and may carry caller free text — `actor`, `body`, `reason`, `channel`,
  // and whatever field the next caller needs. Everything BELOW it is the TRUSTED marker block, built only by
  // the validating `build*Marker` helpers. One sanitizer sits on the seam, so the guarantee is a property of
  // the SHAPE of this function rather than of a list of field names that has to be kept in sync.
  //
  // WHY NOT PER-FIELD. #2898 sanitized `--channel` and left `--actor` — its sibling, rendered by the very next
  // interpolation on the same line — reachable, and PR #1147's reviewer proved it: `--actor` alone forged a
  // `reviewed-sha` that `parseReviewedSha` read as gospel on a `changes` verdict (which appends no marker of
  // its own, so the forgery is the ONLY one in the body and last-match-wins hands it the win). Patching the
  // second field would have left the third. The per-input pattern re-opens on every new input by construction;
  // this does not.
  //
  // WHY SHAPE, NOT NAMES. The sanitizer neutralizes the HTML-comment SYNTAX, not a list of marker names. Every
  // MARKER this repo reads — `reviewed-sha`, `reviewed-diff`, `reviewed-contribution` (all three in
  // `we:scripts/lib/review-escalation.mjs`), the `cleared-human` MARKER (ditto), `cleared-by-actor` /
  // `authored-by-actor` (`we:scripts/lib/review-independence.mjs`), `drain-{park,skip,land}-reason`
  // (`we:scripts/merge-ai-prs.mjs`) — needs a literal `<!--` to open. Those parsers each hard-code their own
  // regex, so there is NO single list to derive a strip-set from; matching on the syntax is the only close that
  // covers a marker defined in a module this one does not import, or one invented after today.
  //
  // THE ONE PARSER THIS DOES NOT COVER, NAMED RATHER THAN LEFT IMPLICIT (#3060). `parseOperatorClearance`'s
  // OTHER regex, `CLEARED_HUMAN_PROSE_RE` in `we:scripts/lib/review-escalation.mjs`, is not marker-shaped — it
  // opens on the plain words "Cleared by … via `review-set-label.mjs --to=clear-human`", with no `<!--`
  // anywhere, so escaping HTML-comment delimiters gives it no purchase at all. A `body`/`reason` field shaped
  // like that sentence sailed straight through this boundary and parsed as a real clearance. It is closed
  // separately, by anchoring THAT regex to the start of the rendered body under the known `clear-human`
  // heading (a shape only this function's own preamble can produce, never a caller field, which is always
  // appended later) — see the note on `CLEARED_HUMAN_PROSE_RE` for the reasoning. Said again so it is not
  // missed: this render boundary is a complete answer for every `<!--`-opening marker, and an incomplete one for
  // prose-shaped parsers, which need their own per-parser argument.
  //
  // WHY ESCAPE RATHER THAN DELETE. `&lt;!--` renders as a visible `<!--` on GitHub, so a `/review` write-up
  // that legitimately QUOTES a prior round's marker still reads correctly (#983's re-accept comment did exactly
  // that) — it is simply inert to every parser, all of which scan the RAW body `gh pr view --json comments`
  // returns. Over-neutralizing is the safe direction: an escaped marker is text, an un-escaped one outranks the
  // real stamp.
  const prose = neutralizeCommentMarkers([
    heading,
    '',
    attribution + independenceNote,
    ...(to === 'restamp' && reason ? ['', oneLine(reason)] : []),
    ...(text ? ['', text] : []),
  ].join('\n'));
  return marker ? `${prose}\n\n${marker}` : prose;
}

/**
 * we:scripts/review-set-label.mjs#normalizeChannel — the `--channel` value as ONE clause of ONE sentence. PURE.
 *
 * It is argv free text that lands mid-sentence in a durable public comment, so two things are done to it and
 * each has a reason:
 *   1. WHITESPACE COLLAPSED to single spaces. A newline would break the attribution paragraph in two and let
 *      the second half read as the comment's own prose.
 *   2. TRAILING PUNCTUATION TRIMMED, so `--channel="the console."` does not render "console..".
 * The empty string means "no channel stated", which renders the neutral sentence.
 *
 * IT NO LONGER STRIPS MARKERS, and that is the point (PR #1147 review). #2898 put a `reviewed-sha` strip here,
 * which made this function a SECOND home for a guarantee — and the first home never covered `--actor`, so the
 * hole stayed open in the field rendered by the same sentence. Marker neutralization now happens once, at
 * `buildVerdictComment`'s render boundary, where it covers every prose field including the ones added next.
 * Presentation lives here; safety lives there.
 */
export function normalizeChannel(channel) {
  return String(channel ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[.\s]+$/, '');
}

/** GitHub's hard cap on an issue/PR comment body. Checked BEFORE the label swap, on the rendered bytes in
 *  `runReviewLabelCli` (unskippable) and again from argv in the CLI block below (names the flag to trim). */
export const GH_COMMENT_MAX = 65536;

/** Who the durable comment is attributed to when `--actor` is absent. `clear-human` REFUSES this default. */
export const DEFAULT_ACTOR = 'loop-console operator';

/**
 * we:scripts/review-set-label.mjs#neutralizeCommentMarkers — make every HTML comment in a stretch of text INERT
 * to every `<!--`-OPENING marker parser in the constellation, while keeping it readable. PURE. The sanitizer
 * that sits on `buildVerdictComment`'s render boundary; see the long note there for why the boundary, and not
 * the inputs, is where this belongs.
 *
 * WHAT IT DOES: escapes the DELIMITERS — `<!--` → `&lt;!--`, `-->` → `--&gt;`. Nothing else is touched.
 *
 * WHY THAT IS SUFFICIENT for a marker parser, and how to falsify it. Every MARKER read anywhere in this repo is
 * matched by a regex that opens on a literal `<!--` (`REVIEWED_SHA_RE`, `REVIEWED_DIFF_RE`,
 * `REVIEWED_CONTRIBUTION_RE`, `CLEARED_HUMAN_RE` in `we:scripts/lib/review-escalation.mjs`; `actorMarkerRe` in
 * `we:scripts/lib/review-independence.mjs`; `drainReasonMarker` in `we:scripts/merge-ai-prs.mjs`). Remove every
 * literal `<!--` from a string and NONE of them can match it, whatever the marker is named, however the payload
 * is cased or spaced, and whether or not the marker was invented after this line was written. That is a
 * property of the marker SYNTAX, so it holds for markers this module cannot even see — which matters, because
 * those parsers each hard-code their own pattern and there is no shared registry to derive a strip-list from.
 *
 * WHAT IT IS NOT SUFFICIENT FOR (#3060, found FALSE against the code, not assumed true). Not every clearance
 * READER in this repo is marker-shaped: `parseOperatorClearance`'s prose fallback, `CLEARED_HUMAN_PROSE_RE`,
 * opens on the plain sentence "Cleared by … via `review-set-label.mjs --to=clear-human`" and contains no `<!--`
 * at all, so this escape gives it no purchase — a caller-supplied field shaped like that sentence sailed
 * straight through and parsed as a real clearance (`buildVerdictComment({to:'changes', body: thatSentence})`
 * against pre-#3060 code). It is closed at its own definition instead, by anchoring the regex to the exact
 * `clear-human` render shape rather than by widening what this function escapes — see the note beside
 * `CLEARED_HUMAN_PROSE_RE` in `we:scripts/lib/review-escalation.mjs`. Read "every marker" above as scoped to
 * marker-shaped parsers; it was never, and is not now, a claim about every parser this repo runs over a comment
 * body.
 *
 * WHY IT IS NOT A DELETE. `&lt;!--` renders as a literal `<!--` in GitHub-flavoured markdown, so a quoted
 * marker still SAYS what the write-up meant it to say; the parsers read the raw body, where it is inert. The
 * predecessor (`stripReviewedShaMarkers`) replaced one named marker with a backticked placeholder; this keeps
 * that readability property while covering every marker instead of one.
 *
 * ORDERING NOTE: `<!--` is escaped first, so the `--` it leaves behind cannot be re-consumed by the `-->` pass
 * (`&lt;!--` ends in `--`, and the closer pass needs `-->`).
 */
export function neutralizeCommentMarkers(text) {
  return String(text ?? '')
    .replace(/<!--/g, '&lt;!--')
    .replace(/-->/g, '--&gt;')
    .trim();
}

/**
 * we:scripts/review-set-label.mjs#projectVerdictCommentLength — the WORST-CASE rendered length of the durable
 * comment, taken over EVERY member of `REVIEW_LABEL_TARGETS` with the ACTUAL caller-supplied variable-length
 * inputs (body, actor, reason) and a full-length SHA. PURE.
 *
 * Total over the target set, and over every unbounded input, on purpose (PR #1056 review, M2). The first cut
 * projected `to: 'accepted'` only, while `clear-human` renders a longer heading plus its attribution — a body in
 * the 65,405–65,536 band therefore PASSED the pre-flight and `gh pr comment` then failed on GitHub's cap. Under
 * the swap-first order of the day that left an ACCEPTED PR with no `reviewed-sha` marker; `acceptanceCoversHead`
 * fails OPEN on a missing marker, so it silently disarmed the staleness gate — exactly the partial state the
 * pre-flight exists to prevent. #2964 moved the comment ahead of the swap on a PR that is not already accepted,
 * so an under-count there now costs a failed run rather than a disarmed gate; on an ALREADY-accepted PR the swap
 * still goes first and the original consequence stands unchanged. `actor` and `reason` are argv and therefore
 * unbounded too, so they are projected from what
 * was actually passed rather than from a fixed-width placeholder that a long one would overrun. Over-estimating
 * is the safe direction: the cost is asking the operator to trim a body that would just barely have fitted.
 * #2844 — the projection is ALSO total over the independence outcomes, for the same reason it is total over the
 * targets: the `⚠️ Independence NOT established` note is extra chrome the earlier projection would have missed,
 * and under-counting it is precisely the 65,405–65,536 band failure M2 documents. Both unproven statuses render
 * a FIXED-length message (the proven `self-clear` never renders — the CLI refuses it before any write), so the
 * worst case is computed here from the real decider rather than guessed at with a placeholder width.
 * #2898 — `channel` joins them for the SAME reason: it is argv free text that lands in the rendered comment, so
 * leaving it out of the projection re-opens the exact gap `--reason` had (PR #1057).
 * @param {{body?:string, actor?:string, reason?:string, clearerId?:string, channel?:string}} o - the
 *   caller-supplied variable-length inputs
 * @returns {number} the largest length any target renders to
 */
export function projectVerdictCommentLength({ body = '', actor = '', reason = '', clearerId = '', channel = '' } = {}) {
  // #x9xqexm — project the DIFF + CONTRIBUTION markers at full width too. A 64-hex string is the idempotence
  // shortcut in both `normalize*Fingerprint`s, so this renders exactly the bytes a real accept stamps; before,
  // the projection passed no diff, both markers rendered as '', and the estimate was ~180 chars short of what
  // the accept path actually posts — the same under-count class as the `to: 'accepted'`-only bug (#1056 M2).
  // #2844 — the not-established outcomes, worst case. `unknown-clearer` fires on an empty clearer id;
  // `unknown-author` on a present clearer with no author stamp; `self-clear` on two equal ids — which
  // `--to=clear-human` now RENDERS (the PR #1100 human-ceremony exemption: it is no longer refused, so its note
  // reaches the comment and must be counted, exactly the under-count M2 documents). All three messages embed the
  // clearer id, so each is projected with the REAL one rather than a fixed-width stand-in.
  const outcomes = [
    null,
    decideClearerIndependence({ authorId: '', clearerId: '' }),
    decideClearerIndependence({ authorId: '', clearerId: clearerId || 'x' }),
    decideClearerIndependence({ authorId: clearerId || 'x', clearerId: clearerId || 'x' }),
  ];
  // #x9krtkb — `restamp` can ALSO render the carried-clearance sentence, extra chrome the pre-#x9krtkb
  // projection never rendered at all. The ORIGINAL clearer's name is not knowable here — this pre-flight runs
  // before the PR's comments are ever fetched — so it is approximated with the SAME `actor` this call was
  // already given (the caller-supplied width closest in kind: free-text attribution). This is a HEURISTIC, not
  // a proof — unlike every other branch of this projection, which is exact — but it is strictly better than the
  // blind spot it replaces, and the RENDERED-BYTES guard in `runReviewLabelCli` (checked against the REAL
  // `humanClearance`, before any write) is what actually enforces the cap; this projection is belt-and-braces.
  // Source ids are unavailable at preflight too; reserve a GraphQL-id sized citation here.
  // Longer ids are still checked by the final rendered-byte guard before any write.
  const humanClearances = [null, { actor: actor || 'x', sha: 'f'.repeat(40), sourceId: 'IC_' + 'x'.repeat(64) }];
  return Math.max(...REVIEW_LABEL_TARGETS.flatMap((to) => outcomes.flatMap((independence) => humanClearances.map(
    (humanClearance) => buildVerdictComment({
      to, actor, headSha: 'f'.repeat(40), body, reason, reviewedDiff: 'f'.repeat(64), clearerId, independence,
      channel, humanClearance,
      // The two fields a clearance adds to say what it saw, at their widest.
      seenHold: `IC_${'x'.repeat(64)}`, seenDigest: 'f'.repeat(64),
    }).length,
  ))));
}

// we:scripts/review-set-label.mjs — allow importing the pure decider + shared harness without running the CLI
// (the test file and rearm-review.mjs import this module). The standard main check used in review-detail.mjs.
const IS_CLI = process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname);
if (IS_CLI) {
  // Item 113 — judge only with current code: a checkout far behind origin/main refuses (nothing changed) rather
  // than return a verdict from a bug main already fixed (#4222, bornAs card resolution).
  try { assertOperatorCliFresh(resolve(dirname(new URL(import.meta.url).pathname), '..'), { label: 'review-set-label' }); }
  catch (e) { fail(String((e && e.message) || e)); }
  // #2882 — the OPTIONAL `--body-file=<path>` carries the caller's write-up (see `buildVerdictComment`). Every
  // check happens HERE, before any gh mutation, because this flag used to fail in the worst direction: the label
  // was applied first and the comment posted second, so a body problem discovered late left an ACCEPTED PR with
  // no marker — and `acceptanceCoversHead` fails open on a missing marker, so the drain then landed it. #2964
  // reordered the writes and that path is closed for a first accept, but it is NOT closed on an already-accepted
  // PR (which still swaps first, deliberately — see `runReviewLabelCli`), and even where it is closed a late body
  // failure still costs an orphan record and a re-run. Checking before any write is cheaper than either.
  // PR #1005 review, minors 2-4.
  const argvRest = process.argv.slice(2);
  // The bare `--body-file <path>` form is REJECTED, not silently ignored: ignoring it posts a verdict with the
  // findings missing and still exits 0. Every other flag in the harness is `=`-form; say so rather than no-op.
  const bareIdx = argvRest.indexOf('--body-file');
  if (bareIdx !== -1) fail('use --body-file=<path> (the =-form) — the space-separated form is not accepted');
  const bodyFileArg = (argvRest.find((a) => a.startsWith('--body-file=')) || '').slice('--body-file='.length);
  // The other two variable-length inputs the durable comment renders. Read here ONLY so the size pre-flight
  // below can be a real upper bound (#1056 M2) — `runReviewLabelCli` re-parses them and owns their validation.
  const projActor = (argvRest.find((a) => a.startsWith('--actor=')) || '').slice('--actor='.length) || DEFAULT_ACTOR;
  const projReason = (argvRest.find((a) => a.startsWith('--reason=')) || '').slice('--reason='.length);
  // #2898 — the SURFACE this verdict came through. Free text and therefore unbounded, exactly like `--actor`
  // and `--reason`, so it is read here for the same reason they are: the size pre-flight below must be a real
  // upper bound over EVERY variable-length input, which is the PR #1057 lesson (`--reason` was added later and
  // went unprojected). Absent → the neutral attribution; never another caller's channel.
  const verdictChannel = (argvRest.find((a) => a.startsWith('--channel=')) || '').slice('--channel='.length);
  let verdictBody = '';
  if (bodyFileArg) {
    // Constrain the path: this file's contents are published to a PUBLIC PR and cannot be unpublished. A stale
    // shell variable or a wrong path would otherwise leak whatever it points at, with the CLI reporting
    // success. See {@link checkBodyFileLocation} for which roots and why the refusal now NAMES them.
    const abs = resolve(bodyFileArg);
    const located = checkBodyFileLocation(abs, bodyFileRoots());
    if (!located.ok) {
      fail(`--body-file must live under the repo root or a temp dir (got ${abs}) — its contents are published `
        + `to a public PR, so the path is constrained. Allowed roots: ${located.roots.join(', ')}`);
    }
    try { verdictBody = readFileSync(abs, 'utf8'); }
    catch (e) { fail(`--body-file=${bodyFileArg} is unreadable (${String((e && e.message) || e).split('\n')[0]})`); }
    if (!verdictBody.trim()) fail(`--body-file=${bodyFileArg} is empty — pass the verdict write-up, or omit the flag for the one-line record`);
  }
  // GitHub rejects a comment body over 65536 chars, and it rejects it AFTER the swap has landed. The authoritative
  // guard is on the RENDERED bytes in `runReviewLabelCli`; this argv projection is belt-and-braces, kept because it
  // fires before ANY gh call and can name the flag to trim. UNCONDITIONAL — PR #1057 review: it used to sit inside
  // the `if (bodyFileArg)` branch above, so `--reason`, added later and just as unbounded, was unguarded whenever
  // no `--body-file` was passed. Projected over the WHOLE target set AND every free-text argv input; see
  // `projectVerdictCommentLength`.
  const projected = projectVerdictCommentLength({
    body: verdictBody, actor: projActor, reason: projReason, clearerId: currentActorId(), channel: verdictChannel,
  });
  if (projected > GH_COMMENT_MAX) {
    const flag = [[verdictBody.length, `--body-file=${bodyFileArg}`], [projReason.length, '--reason'],
      [projActor.length, '--actor'], [verdictChannel.length, '--channel']].sort((a, b) => b[0] - a[0])[0][1];
    fail(`${flag} renders a ${projected}-char comment, over GitHub's ${GH_COMMENT_MAX} limit — trim it (nothing was changed: no comment, no label)`);
  }
  runReviewLabelCli({
    defaultActor: DEFAULT_ACTOR,
    // Handed over so the harness can refuse an empty `--to=changes` alongside its other pre-flight checks
    // (#xd6moh1). The rendered body still comes from the `buildComment` closure below — same text, one read.
    verdictBody,
    usage: 'usage: review-set-label.mjs <pr> --repo=<owner/name> --to=accepted|changes|clear-human [--actor=<name>] [--channel=<surface>] [--body-file=<path>]  (pr must be a positive integer; changes REQUIRES --body-file=<the findings>; clear-human additionally requires --actor and --reason=<stated reason>)',
    buildComment: ({ to, actor, headSha, reason, reviewedDiff, clearerId, independence, humanClearance, seenHold, seenDigest }) => buildVerdictComment({
      to, actor, headSha, reason, reviewedDiff, clearerId, independence, body: verdictBody, channel: verdictChannel,
      humanClearance, seenHold, seenDigest,
    }),
    successResult: ({ pr, to, labels }) => ({ ok: true, pr, to, labels }),
    // `refused` marks a DECISION (as opposed to a crash / gh failure, which prints `{error}` too); `retryable` marks a
    // refusal that was only a read miss. The accept-carry sweep memoizes the first, never the second (PR #4631 F2).
    refusalResult: ({ decision }) => ({ error: decision.reason, refused: true, ...(decision.retryable ? { retryable: true } : {}) }),
    // #2895 — UNCONDITIONAL, so every shell invocation of this CLI is opted in, including one run for
    // `--to=accepted`. The opt-in therefore constrains nothing here; it exists so an IMPORTER of
    // `runReviewLabelCli` has to name the capability in its own source. See `allowClearHuman` on that function
    // for exactly how far that goes (not far — it is not a barrier).
    allowClearHuman: true,
    readCheckoutRepo: defaultReadCheckoutRepo,
  });
}

/** we:scripts/review-set-label.mjs#fail — print a machine-readable error and exit non-zero. */
function fail(message, code = 2) {
  writeAllSync(1, `${JSON.stringify({ error: message })}\n`);
  process.exit(code);
}

/** we:scripts/review-set-label.mjs#ghErr — the last non-empty line of a `gh` failure (stderr wins). */
function ghErr(e, fallback) {
  return String((e && (e.stderr || e.message)) || e).split('\n').filter(Boolean).pop() || fallback;
}


// Moved to `we:scripts/lib/referral-card-readable.mjs` so the review hold can share it without an import cycle.
export { referralCardReadable };

/** Fail closed at every acceptance entry point using the fresh durable PR record. */
/** #4708 — the default strict net-diff read for {@link referralEvidenceCarry}: read AT the SHA (never a branch name).
 *  A hoisted declaration, not a `const`: this module's CLI bootstrap runs above it at load time. */
function readNetDiffAtSha(sha) { return readNetDiffAtHead({ exec: execFileSyncThrottled, headSha: sha, headRef: sha }); }

/**
 * #4708 — may the latest earlier head's review stand in for a head nobody reviewed? Only when ALL hold:
 *   • no review run exists for `head` itself (a parked or failed review of this head is never overridden);
 *   • the newest run of this PR on any other head completed CLEAN (not parked, nothing pending, persisted);
 *   • both heads' strict net diffs (vs merge-base, `normalizeDiffFingerprint`) are readable and byte-identical.
 * Live: #4708 34590bfe2 (clean run 20:48Z, operator-approved) → drain rebase 01a0a1229, identical diff.
 * Any read miss returns null (fail closed: the ordinary no-current-head-review-evidence refusal stands).
 * @returns {{fromHead:string, runId:string, toHead:string, completedAt:number, fingerprint:string}|null}
 */
export function referralEvidenceCarry({ runs = [], repo, pr, head, readNetDiff = readNetDiffAtSha } = {}) {
  if (!repo || !pr || !head) return null;
  const mine = (Array.isArray(runs) ? runs : []).filter(r => r && r.repo === repo && r.pr === Number(pr));
  if (mine.some(r => r.head === head)) return null;
  const prior = [...mine].sort((a, b) => b.completedAt - a.completedAt)[0];
  if (!prior || prior.persistenceFailed || prior.parked || (prior.pending ?? []).length) return null;
  let before, after;
  try { before = readNetDiff(prior.head); after = readNetDiff(head); } catch { return null; }
  if (!before?.scored || !after?.scored) return null;
  const fingerprint = normalizeDiffFingerprint(before.text);
  if (!fingerprint || fingerprint !== normalizeDiffFingerprint(after.text)) return null;
  return { fromHead: prior.head, runId: prior.id, toHead: head, completedAt: prior.completedAt, fingerprint };
}

/** #4708 — the durable record of a carry, appended to the verdict comment ('' when nothing was carried). */
export function renderReferralCarryRecord(carry) {
  if (!carry) return '';
  const record = { from: carry.fromHead, run: carry.runId, to: carry.toHead, fingerprint: carry.fingerprint };
  return `\n\n<!-- referral-evidence-carry: ${JSON.stringify(record)} -->\n`
    + `Referral evidence carried: no review ran on \`${carry.toHead.slice(0, 9)}\`; the latest review `
    + `(run \`${carry.runId}\`, head \`${carry.fromHead.slice(0, 9)}\`) completed clean, and the strict net diff is `
    + `byte-identical (fingerprint \`${carry.fingerprint.slice(0, 12)}\`). That head's referral records and rulings were re-checked live.`;
}

export function assertMandatoryReferralsCleared(state, { repo, pr, cardReadable = referralCardReadable,
  env = process.env, readRuns = readReviewRunEvidence, readNetDiff = readNetDiffAtSha, carry = true } = {}) {
  const context = referralLiveContext(state, { repo, pr, cardReadable,
    seatDisabled: seat => referralSeatDisabled(seat, env) });
  const result = mandatoryReferralState(state.comments, context);
  const head = state.headRefOid;
  const mine = r => r.repo === repo && r.pr === Number(pr) && r.head === head;
  const current = repo && pr ? result.records.filter(mine) : [];
  const last = repo && pr ? readRuns().filter(r => r.repo === repo && r.pr === Number(pr) && r.head === head)
    .sort((a, b) => b.completedAt - a.completedAt)[0] : undefined;
  // The newest review of this head failed to persist its referrals: only a record written at or after that
  // review started can speak for it. An earlier record of the same head (or an undated one) proves nothing
  // about the referrals that were lost, so it must not clear the hold.
  if (last?.persistenceFailed) {
    const writtenByIt = (Array.isArray(state.comments) ? state.comments : []).some(c => {
      // createdAt only: an edit that appends rulings to an earlier record bumps updatedAt, and must not make
      // that earlier record look like it was written by the failed review.
      const at = Date.parse(c?.createdAt);
      return Number.isFinite(at) && at >= last.startedAt
        && readReferralRecords([c], { head }).records.some(mine);
    });
    if (!writtenByIt) {
      throw new Error(`mandatory referral hold: referral-persistence-failed; no readable referral record for current head ${head} written by its latest review; persist the mandatory review before acceptance`);
    }
  }
  // Old heads' holds are not carried onto a new head — but only because that head's own review took their place.
  // With no record for this head, that review must be PROVEN complete and clean by a run record; the absence of a
  // failure marker is not evidence (the run store is local and can be missing, pruned or on another machine).
  if (!current.length && !(last && !last.persistenceFailed && !last.parked && !last.pending.length)) {
    const older = result.records.filter(r => r.head !== head && (!repo || !pr || (r.repo === repo && r.pr === Number(pr))));
    const held = older.flatMap(r => { const s = referralRecordState(r, { ...context, head: r.head, records: result.records, operatorRulings: result.operatorRulings }); return [...s.pending, ...s.blocked]; });
    if (held.length) {
      // PR #4857 — the carry re-evaluates only the EARLIER head, so a hold the CURRENT head itself carries (a malformed
      // or untrusted record-shaped comment, a malformed operator ruling) would never be consulted again once the
      // carry returned. `result` was read for this head: anything it holds refuses before any evidence is carried.
      if (result.pending.length || result.blocked.length) {
        throw new Error(`mandatory referral hold: ${[...result.pending, ...result.blocked].join(', ')}; record finding-specific mandatory rulings before acceptance`);
      }
      // #4708 — a head move that changed nothing (the drain's rebase; strict net diff byte-identical) carries the
      // latest earlier head's completed CLEAN review as this head's evidence. Not a pass: that head's own verdict is
      // re-evaluated live (its records, rulings and persistence check), so a hold standing on it still refuses.
      const carried = carry ? referralEvidenceCarry({ runs: readRuns(), repo, pr, head, readNetDiff }) : null;
      if (carried) {
        const verdict = assertMandatoryReferralsCleared({ ...state, headRefOid: carried.fromHead },
          { repo, pr, cardReadable, env, readRuns, readNetDiff, carry: false });
        return { ...verdict, carry: carried };
      }
      throw new Error(`mandatory referral hold: no-current-head-review-evidence; no readable referral record or completed clean review for current head ${head}, and earlier heads still hold ${[...new Set(held)].join(', ')}; review the current head before acceptance`);
    }
  }
  if (result.pending.length || result.blocked.length) {
    throw new Error(`mandatory referral hold: ${[...result.pending, ...result.blocked].join(', ')}; record finding-specific mandatory rulings before acceptance`);
  }
  return result;
}
