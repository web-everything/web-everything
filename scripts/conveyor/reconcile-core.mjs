import { parseMqFailureRoute } from '../lib/mq-failure-route.mjs';
import { admitMqFailureRoute } from './mq-failure-intake.mjs';
import { admitCiHeal } from './ci-heal-admission.mjs';
import { ghRepoSlug } from '../lib/constellation-repos.mjs';
import { accountFacts, requestOwner, OWN_REQUESTS_ONLY } from '../lib/our-account.mjs';
import { reviewStartGate, earlyStartShadow, fastChecksFor, REVIEW_TIMING_DEFAULTS, joinedFixDecision, fixReadiness, FIX_TIMING_DEFAULTS } from '../lib/review-timing.mjs';
import { runEligibilityShadow, eligibilityShadowDeps, reportShadowError } from './dispatch-eligibility-shadow.mjs';
/**
 * reconcile-core.mjs — the PURE reconcile pass (#3296): compare DESIRED delivery state against ACTUAL, for
 * every open PR, and return what to dispatch plus every refusal and the fact each turned on.
 *
 * WHY THIS EXISTS. Nothing in the tree reconciles an open PR against a live process. `planTick`'s two spawns are
 * gated on `if (!launched.has(normNum(p.num))) continue; // only PRs THIS conveyor launched`
 * (`we:scripts/conveyor/tick-core.mjs:396` for fixes, `:495` for CI-heals), and `launchedNums` is
 * SESSION-EPHEMERAL bookkeeping piped in over STDIN — so the moment the supervising session exits, every PR it
 * launched becomes a PR no conveyor launched, owned by nothing. `planTick`'s `decisions`
 * (`we:scripts/conveyor/tick-core.mjs:855-866`) contain no review spawn at all, so a `review:pending` PR is
 * WATCHED and never WORKED. The residue is a person: a human dispatched every reviewer and every healer that ran
 * today.
 *
 * THE COMMON THREAD, and the reason this is one item rather than six fixes: every failure is **a proxy standing
 * in for a fact nobody checks**. A session's `launchedNums` stands in for ownership. A label stands in for a
 * process. A file mtime stands in for liveness. A resolved card stands in for an idle lane. This pass replaces
 * the proxies with the facts, and where it cannot get a fact it says so out loud instead of guessing.
 *
 * KEYED BY PR NUMBER, NEVER BY ITEM NUMBER. This is not a preference. Measured 2026-08-26 17:34Z, all four open
 * PRs' head refs (`lane/review-slice-scopes`, `lane/review-pr-override-reason`, `lane/review-corpus-replay`,
 * `lane/review-efficacy-watch`) return `null` from `laneRefItemNum`
 * (`we:scripts/conveyor/lease-reaper.mjs`), whose grammar is `^lane/(x[a-z0-9]{5,7}|\d+)[a-z]?-`. An item-keyed
 * pass would therefore have seen ZERO of the four PRs it exists to reconcile. `reconcile-core.test.mjs` pins that
 * difference as an assertion rather than leaving it as a design note.
 *
 * PHASE IS BORROWED, NOT RE-DERIVED. `classifyPr` (`we:scripts/progress-board.mjs`) gives the label phase and
 * `reduceCheckState` (`we:scripts/operations/pr-status.mjs`, #3247) gives CI truth. A second derivation is the
 * defect, not the feature — it is how the board and the reconciler come to disagree about what a PR is doing. If
 * this pass ever needs a fact those two do not expose, WIDEN THEM; do not grow a private copy here.
 *
 * ON `pr-status`'s OWN WORDING: its `CHECK_STATES` is a frozen list of FOUR — `green`, `red`, `pending`,
 * `unchecked` — while the docblock above it says "three-valued". Four is what it freezes and four is what this
 * file consumes, because the distinction that matters here is exactly the fourth: `unchecked` is NOT a flavour of
 * `pending`. Zero check runs on a head means nothing has been asked about that commit, which never satisfies a
 * gate. Do not inherit the "three-valued" phrasing.
 *
 * THE DISPATCH IS THE EASY HALF — THE FOUR REFUSALS ARE THE ITEM:
 *
 *   1. `stood-down` is TERMINAL on its recorded head. An agent that stopped to ask a question is not restarted there; re-running it
 *      re-asks the question forever and burns tokens. Read from the durable marker
 *      `we:scripts/conveyor/stand-down.mjs` posts — no time decay; a new head releases the hold by default.
 *   2. NO FINDINGS, NO FIXER. A PR with nothing to fix must never receive a fix agent; it will invent work. The
 *      right answer for a `review:pending` PR with no findings is a REVIEW, not a fix.
 *   3. THE ROUND CAP SURVIVES A RESTART, OR IT IS NOT A CAP. The attempt count is derived from the PR and ONLY
 *      from the PR. No in-process tally is read here — not as a floor, not as an overlay, not at all. Measured:
 *      `countRearmComments` read `0` on all four open PRs, and read `0` on `#1563` through all TWELVE of its
 *      review rounds against a `NEGOTIATION_ROUND_CAP` of 5. A cap that resets on restart is not a cap.
 *   4. LIVENESS COMES FROM A LIVE PROCESS — AND THE LISTING IS THINNER THAN IT LOOKS. See below; this is the one
 *      that pins cause 6, and the one most likely to be "simplified" into a bug.
 *
 * REFUSAL 4 IN FULL, because every part of it was measured and every part of it is a trap.
 *
 *   • THE LISTING IS PARTIAL. Over the 17 live sessions `claude agents --json` returned at 17:34Z, the union of
 *     keys is exactly `cwd, id, kind, name, pid, sessionId, startedAt, state, status, waitingFor`. Only
 *     `cwd`/`kind`/`name`/`sessionId`/`startedAt` appear on all 17. `pid` appears on 13, `state` on 7, and
 *     `status` + `waitingFor` on 3. **A missing `pid` is not a dead process and a missing `state` is not a
 *     healthy one.** Absence is UNKNOWN, and unknown refuses — it never reads as idle.
 *   • THE LISTING CARRIES NO PR. There is no `pr`, `item`, `num`, `branch` or `ref` field on ANY entry, so the
 *     PR↔session binding must be DERIVED. For a build/prepare dispatch the only derivation available is `cwd` →
 *     that lane's `HEAD` → the PR's `headRefOid`, and that rule PRODUCED A FALSE POSITIVE while #3296 was being
 *     prepared: it bound the preparing session to PR `#1571`, because a second agent had reset the shared
 *     `lane-35` checkout to `#1571`'s head underneath it (`#3283`, observed live rather than argued). So the
 *     binding is ITSELF a proxy. For a REVIEW dispatch it is worse than a rare false positive — it essentially
 *     NEVER matches at all: `review-dispatch.mjs` spawns the review agent with `cwd: REPO_ROOT` (the primary
 *     checkout) and its brief never `cd`s into the lane it later acquires for itself, so the cwd/oid rule reads
 *     the wrong checkout's HEAD on every review session, first round or re-armed (#3437, confirmed live
 *     2026-09-01: SEVEN independent sessions spawned across ~15 minutes against one re-armed PR, because none
 *     ever bound). {@link bindAgents} therefore carries a SECOND bind path for this dispatch kind — the session
 *     `name` (`review-<pr>`, 100% populated on a review-dispatch session, unlike `pid`/`state`) — unioned with
 *     the cwd/oid path rather than replacing it, since no PR-specific session name exists for build/prepare.
 *     Every liveness refusal still carries the `cwd` and the `sha` it turned on — `sha` is always the PR's own
 *     `headRefOid`, so when only the name path matched it reads as evidence the reader can compare against the
 *     bound agent's OWN `laneHeadOid` (they will differ, which is exactly what proves the cwd/oid path did not
 *     catch it). Widening the listing to carry a PR field would fix the cwd/oid path properly — it is a change
 *     to a tool this repo does not own, so it is named, not absorbed.
 *   • `waitingFor: 'permission prompt'` IS A FIFTH STATE, neither alive nor dead. Three sessions have held one
 *     for 211.4 hours. It refuses dispatch AND surfaces under its own kind, or the 211-hour case repeats
 *     silently.
 *   • A TIMESTAMP IS NOT A HEARTBEAT. `we:scripts/readiness/conveyor-state.mjs` treats a transcript's mtime as
 *     its last-activity clock, and it is right to within what a timestamp can mean — but a transcript stops
 *     being written when an agent FINISHES exactly as it does when an agent DIES. So `transcriptMtimeMs` is
 *     carried through this file as EVIDENCE ONLY and is never read by any decision: **freshness never grants
 *     liveness, and staleness never withdraws it.** A live `pid` refuses however stale its transcript is; a fresh
 *     transcript with no agent entry behind it still dispatches. That asymmetry is load-bearing and
 *     `reconcile-core.test.mjs` pins both halves — a change that reddens both has removed the wrong thing.
 *
 * EVERY PR PRODUCES A ROW. A pass that refuses four PRs and prints one line has reproduced the original defect
 * one level up, so nothing is dropped silently: each open PR yields either a dispatch or a refusal, and each
 * refusal names its kind, its PR, and the fact it turned on. {@link planReconcile} guarantees the row count
 * equals the PR count.
 *
 * WHAT THIS PASS DOES NOT DO: it does not RUN a review (the review loop and its converged / exhausted / stuck
 * vocabulary are #3072); it does not spawn the reviewer session (#3279 declares that operation — this decides
 * that a review is owed and calls it); it does not dispose a `review:pending` PR from a jury ledger
 * (`we:scripts/review-runner.mjs` owns that, and its shadow→enforce flip is #2572 part 2); it does not reap a
 * permission-blocked session (it SURFACES the 211-hour case; clearing it is a separate job); and it changes no
 * label's meaning and adds no label — the stand-down signal is a comment marker.
 *
 * PURE: no fs, no clock, no process, no network. Every impure fact (a `pid`'s liveness, a lane's `HEAD`, a
 * transcript's mtime) is INJECTED on the input records by `we:scripts/conveyor/reconcile-pass.mjs`, so every
 * branch below is reachable in a test with no network and no credential.
 */
import { roundExtensionGrants } from './round-extension-mark.mjs';
import { EXIT_RULING_MARKER, exitRulingHold, exitRulingRefuses, exitRulingHoldNoteText, exitRulingIgnoredNoteText } from './exit-ruling-mark.mjs';
import { isAiGeneratedPr, isMechanicalMergeCommit, isDrainBookkeepingCommit } from '../lib/ai-pr-authorship.mjs';
import { reviewCiGate } from '../lib/review-ci-gate.mjs';
import { REFERRAL_HOLD_MARKER } from './review-referral-hold.mjs';
import { rulingDisputeText, noticedRungs } from '../lib/ruling-ledger.mjs';
import { openOperatorSendBacks, operatorSendBackRuling } from '../lib/operator-send-backs.mjs';
import { DEFAULT_FIXER_ESCALATION, pickRung } from '../lib/fixer-escalation-policy.mjs';
import { takeoverMarkers, takeoverReviewCap, takeoverRung, sameHeadSha } from './fix-takeover.mjs';
import { AUTO_POLICY_ACTOR, activeReferrals, readOperatorRulings, readReferralRecords, referralRecordState } from '../lib/jury-core.mjs';
import { LIST_COMMENTS_PAGE_SIZE } from './pr-comments-complete.mjs';
import { planTakeover, notConvergingText, threadMayBeTruncated, openDefects, gateHoldReason } from './takeover-budget.mjs';
import { takeoverReviewGrant } from './takeover-review.mjs';
import { decideReviewChurn } from './review-churn.mjs';
import { mechanicalRoundGrant, isReviewVerdictComment, verdictJudged, verdictKind, reviewedHeadsOf, basisLineOf } from './mechanical-round-cap.mjs';
import { countConflictFixComments } from './conflict-fix-round-count.mjs';

/** The ladder `planReconcile` uses when its caller supplies none: the platform default, Claude rungs only, no route
 *  override (the IO shell, `reconcile-pass.mjs`, passes the loaded ladder with its routing-policy models). */
const DEFAULT_FIXER_LADDER = Object.freeze({
  policy: DEFAULT_FIXER_ESCALATION, routes: Object.freeze({}), available: (rung) => rung.provider !== 'codex',
});
import { OPERATOR_ANSWER_MARKER, isOperatorAnswerStandDownSuperseded, latestOperatorAnswer } from './stand-down-answer-core.mjs';
import { classifyPr } from '../progress-board.mjs';
import { reduceCheckState, CI_TRUTH_EXCLUDED_CHECKS } from '../operations/pr-status.mjs';
import { collapseRollupToLatestPerName, FAILED_CHECK_CONCLUSIONS } from '../lib/rollup-collapse.mjs';
import { isForeignCompletionSessionId, sanitizeDeniedCommand } from '../operations/completion-record.mjs';
import { NEGOTIATION_ROUND_CAP } from '../lib/jury-core.mjs';
import { resolveRoundCap } from '../lib/round-cap.mjs';
import { countRearmComments, REARM_COMMENT_MARKER } from './rearm-review.mjs';
import { isFixRoundRearmComment } from './rearm-round-count.mjs';
import { NOTE_COMMENT_MARKER } from './reconcile-note-comment.mjs';
// #3383 — see this module's own REFUSAL 3 note below, and `advisory-round-count.mjs`'s header for the
// `#2117`/`#2298` incident this closes.
import { countAdvisoryComments, ADVISORY_NOTE_MARKER } from './advisory-round-count.mjs';
import {
  ciHealBudgetEvidence, resolveCiHealBudgetRestore, resolveCodeqlOwnBudget, CI_HEAL_COMMENT_MARKER, CI_HEAL_FAILURE_MARKER,
  CI_HEAL_ROUND_CAP, CI_HEAL_ATTEMPT_CAP_ENV, CI_HEAL_RESET_ON_FIX_HEAD_ENV, resolveCiHealBudget, ciHealBudgetResetAt, FIX_MARKER_WHO_RE,
} from './ci-heal-mark.mjs';
import { ciGreenForEscalation, resolveCiHealVerdictSettings } from './ci-heal-verdict-recheck.mjs';
import { latestCiHealEscalationForHead, CI_HEAL_ESCALATION_MARKER } from './ci-heal-escalation-mark.mjs';
import {
  isStandDownSuperseded, STAND_DOWN_MARKER, SUPERSEDE_STAND_DOWN_MARKER,
  CONCURRENT_AUTHOR_PAUSE_MARKER, concurrentAuthorPauses, isConcurrentAuthorStandDown,
  standDownComments,
  standDownHeadChangeAt,
} from './stand-down.mjs';
import { loadFlakeHoldState, pushedLoadFlakeFixOwedRearm } from './load-flake-hold.mjs';
import { FIX_BEGIN_MARKER, FIX_END_MARKER } from './fix-procedure.mjs';
// #3850 — a stand-down answer's structured disposition (close-superseded), executed by the conveyor.
import { answerDisposition, isCloseSupersededExecuted, isNoCodeRearmAnswer, noCodeRearmPlan } from './stand-down-answer-core.mjs';
import { isOperatorAuthored, isTrustedMarkerAuthor } from '../lib/marker-authorship.mjs';
import { reviewSessionSlug } from './review-session-slug.mjs';
// Both dispatcher wrappers delegate to the pure session-slug module.
import { sessionSlugFor } from '../operations/dispatch-lane.mjs';
// #xkmu3gv — two NEW, narrow populations, each with its OWN durable marker/cap (see each leaf's own header):
// a mechanical conflict-resolution round (routed by `origin/lane/xdhidso-review-human-statute-fixer`, PR #2577)
// and an advisory-fix round on a `needs-human` PR carrying `advisory:changes`. Both are true leaves — no fs, no
// clock, no process, no network — so importing them keeps this file PURE and leaf-light exactly as its own
// header requires.
import { countStaleConflictFixRounds, CONFLICT_FIX_COMMENT_MARKER } from './conflict-fix-round-count.mjs';
import {
  countCompletedAdvisoryEpisodes, ADVISORY_FIX_COMMENT_MARKER,
  isLatestAdvisoryFindingAddressed, isAdvisoryMechanismStandDownSuperseded,
} from './advisory-fix-mark.mjs';
import { CONFLICT_LABEL } from './conflict-label.mjs';
import { isOperatorParked, OPERATOR_PARK_MARKER, OPERATOR_PARK_RELEASE_MARKER } from './draft-promotion-rule.mjs';
// advisory-after-cap (web-everything/web-everything#2766 live incident, 2026-09-27) — see the ADVISORY-FIX
// cap-exhausted branch below for why the "is a fresh review owed on a stale advisory note" check reuses these
// two, never a second reimplementation of "does the newest advisory comment name this PR's CURRENT head".
import { ADVISORY_LABELS, ADVISORY_OUTCOMES, latestAdvisory, advisoryCoversHead } from '../lib/advisory-labels.mjs';
// we:backlog/x5uqim1-*.md (parent #4075, epic #3383) — LIVE INCIDENT 2026-09-25: a `ci-red` PR whose required
// check failed only because `origin/main`'s own CI was red at that moment must never be handed to `ci-heal`,
// which would "repair" code that was never broken. `isPrCiFailureOwedRerun` is the PURE leaf that decides this
// (see its own docblock for the full incident and the two facts it needs); this file only calls it.
// Card xu1nixv — the red-main fix PR's fast lane (pure rank over the published priority record).
import { mainRedPriorityRank, mainFixHeldFor } from './main-ci-red-core.mjs';
import {
  isPrCiFailureOwedRerun, classifyMainDefect, isMainFixedSignatureOwed, isMainGreenFixOwed, countRebaseOntoMainComments, DEFAULT_MAX_REBASE_RETRIES_PER_SHA,
  // landing-freeze fix (2026-09-27) — used only to word the `owed-ci-rerun` refusal's `why` accurately when
  // THIS path (not the red-window one) is what actually granted it; see that function's own docblock.
  classifyCiFailureAttribution,
} from './main-red-recovery.mjs';
// #2588/review-loops (epic #3383/#4075) — read-only reuse of the drain's OWN reviewed-sha marker (never a
// second derivation): `parseReviewedSha` recovers the head an ACCEPT-shaped verdict (`accepted`/`clear-human`/
// `restamp`) covered. See {@link planReconcile}'s ONE-REVIEW-PER-HEAD refusal for why this pass needs it too.
import {
  parseReviewedSha, parseLatestHumanClearedSha, headEverHumanCleared, planConvertSupersededVerdict, targetedCheckQuestion, findAcceptVerdictComment, REVIEW_LABELS, CONVERTED_ADVISORY_NOTE_MARKER,
} from '../lib/review-escalation.mjs';
import { loadExternalCheckApps, isExternalAppCheck } from './external-check-apps.mjs';
// live incident, web-everything/web-everything PR #2752 (#4034/#2748) — a PR whose own content is ALREADY on `main`,
// carried there by a different PR that stacked on its branch and merged first, never owes a fix or a review.
// The verdict itself (`pr.alreadyLandedInMain`, per-file blob-identity evidence) is computed by the IO shell
// (`we:scripts/conveyor/reconcile-pass.mjs#enrichPrsWithAlreadyLandedFacts`, `we:scripts/lib/
// already-landed-content.mjs`); this file only reads the already-decided fact off the PR record, exactly like
// `requiredCheckCompletedAt`/`aheadByOnMain` above.

/**
 * we:scripts/conveyor/reconcile-core.mjs#DISPATCH_KINDS — the three things this pass ever asks for. Frozen,
 * because the list being SHORT is the design: the pass decides that work is owed and who owes it, and it runs
 * nothing itself. `fix` re-dispatches the fix-agent brief at a bounced PR; `review` calls the independent-review
 * operation (#3279); `ci-heal` re-dispatches the CI-heal brief at a red-CI PR (multi-repo slice 7,
 * `we:backlog/3967-*.md`).
 *
 * `ci-heal` WAS deliberately absent here (`planTick` already planned those) — see `we:scripts/conveyor/
 * tick-core.mjs#planCiHealSpawns`. That path stayed exactly as it is: it heals a WE PR THIS SESSION'S OWN
 * `launchedNums` remembers launching, session-ephemeral bookkeeping that a restart wipes. This pass closes the
 * gap that leaves — a red PR opened by hand, one a sibling process launched, or a restart-orphaned one, in ANY
 * constellation repo — the SAME genuinely-different-population reasoning `reconcile-fix-dispatch.mjs`'s own
 * docblock gives for `fix` (multi-repo slice 5, `#x33jgwt`). The two paths are not a duplicate mechanism for
 * the two reasons `bindAgents`/`assessLiveness` below now enforce: a `ci-heal-<pr>` session name binds here
 * exactly like `fix-<pr>` already did, so a heal `planTick` already launched refuses `live-process` rather than
 * being re-planned, and the cap is the SAME durable floor (`countCiHealComments`) either path would read off
 * the PR, never two independent counters.
 */
// #xconv1 (web-everything/web-everything#2766/#2767 unblock) — `convert-advisory` is the FOURTH kind: a `needs-human`
// PR whose CURRENT head already completed an independent jury review that a LATER escalation superseded (never
// a fresh push — see the ONE-REVIEW-PER-HEAD block below). It converts that verdict into the standing advisory
// note plus one targeted check on the escalation's own reason, instead of dispatching a whole second panel run
// (`kind:'review'`) at a head nobody has touched since — see {@link planConvertSupersededVerdict}.
// `promote-draft` (draft-first PRs, operator-approved 2026-09-27) — the FIFTH kind: a draft PR (opened by
// `scripts/pr-land.mjs --park`'s new draft-by-default open, see that flag's own docblock) whose required
// checks are ALL green. Nothing here spawns an agent for it — the effect is a bare `gh pr ready <pr>`
// (`scripts/operations/promote-draft-pr-dispatch.mjs`), which is what lets a review dispatch at all: a draft
// PR never reaches `kind:'review'` regardless of its label (see {@link dispatchReviewRow}'s own `isDraft`
// gate below), so the review this pass would otherwise dispatch the moment CI finishes is instead HELD until
// this fires and un-drafts it — closing the "6 of 26 PRs got reviewed before their own first CI run even
// finished" measurement (operator, 2026-09-27) that motivated this whole feature.
// `card-batch-extract` is planned only once something consumes it: `reconcile-fix-dispatch.mjs` skips every kind but
// `fix`, so until the wiring slice (#4703 slice 5) lands, a rejected card batch keeps its in-place `fix` dispatch
// instead of stalling on an entry nobody acts on. That slice flips this to true.
export const CARD_BATCH_EXTRACT_WIRED = false;
export const DISPATCH_KINDS = Object.freeze(['fix', 'review', 'ci-heal', 'ci-timeout-rerun', 'convert-advisory', 'promote-draft', 'restore-review-label', 'close-superseded', 'card-batch-extract', 'rearm-no-code']);

/**
 * we:scripts/conveyor/reconcile-core.mjs#REFUSAL_KINDS — every reason this pass declines to dispatch. Frozen and
 * exhaustive: a refusal that is not on this list is a bug, because a refusal this file cannot NAME is a refusal a
 * reader cannot audit.
 *
 *   `stood-down`         — a fixer already stopped to ask here (terminal; a person clears it).
 *   `no-findings`        — nothing to fix; a fixer would invent work.
 *   `cap-exhausted`      — the PR's own durable attempt count is at or above the cap. For the `ci-red` branch
 *                          specifically (#xznd5za), this ALSO surfaces a `kind:'ci-heal-exhausted'` note —
 *                          mirroring `awaiting-permission`'s own "refuses AND surfaces" treatment below — so a
 *                          capped, still-red required check is never merely one more line in the refusal list.
 *   `live-process`       — a bound session has a LIVE pid. Something is already working this PR.
 *   `awaiting-permission`— a bound session is blocked on a permission prompt: the fifth state, neither alive nor
 *                          dead. Refuses AND surfaces, because nobody is coming to answer it.
 *   `liveness-unknown`   — a session is bound but its `pid` is absent or unprobed. Absence of a field is never
 *                          evidence of death, so this refuses rather than dispatching over a possibly-live agent.
 *                          If the session is CONFIRMED stuck by other means (GH #77683 — listed forever, and
 *                          `claude stop`/`claude rm` fail or silently no-op against it), the fix is
 *                          `we:scripts/operations/clear-stuck-session.mjs` (`node scripts/operations/run.mjs
 *                          clear-stuck-session --session=<id>`), which replays THIS function's own verdict
 *                          rather than re-deriving a second one — never a manual `~/.claude/jobs/<id>/` move.
 *   `owed-elsewhere`     — real work is owed, by a job this pass does not run (a human clear, a CI heal, a
 *                          rebase). Named rather than dropped, so the PR is visible in the report.
 *   `owed-main-rule`     — drain-assigned numbers await main’s CI exemption; never undo them via ci-heal.
 *   `owed-ci-rerun`      — we:backlog/x5uqim1-*.md (#4075/#3383): the required check failed while `main`'s OWN
 *                          CI was red (`we:scripts/conveyor/main-red-recovery.mjs#isPrCiFailureOwedRerun`) and
 *                          this PR's head has not yet been refreshed onto main. When main is green and
 *                          fix.owedCiRerun permits it, this planner owns a bounded mechanical rerun of the
 *                          failed required jobs through the ci-timeout-rerun executor. Pending requests hold;
 *                          a spent per-head budget falls through to ordinary ci-heal. Otherwise this refusal
 *                          retains the existing mechanical-rebase ownership. we:backlog/
 *                          review-while-main-red (#4075/#3383): this refusal NO LONGER means nothing else is
 *                          dispatched for the PR — a `review:pending` PR reaching it also gets a `review`
 *                          dispatched IN PARALLEL (`extra: { owedCiRerun: true }` on that row), via {@link
 *                          dispatchReviewRow}, since the rebase and the review are independent facts about the
 *                          PR. See that function's own docblock for the live incident (#2769/#2770/#2772/#2778/
 *                          #2779) this closes.
 *   `nothing-owed`       — the PR is reviewed and queued, or already landed. Genuinely nothing to do.
 *   `already-reviewed-head` — #2588/review-loops (epic #3383/#4075): the PR's CURRENT head already carries a
 *                          `reviewed-sha` accept marker (`we:scripts/lib/review-escalation.mjs#parseReviewedSha`).
 *                          A review already ran against this exact commit; dispatching another risks a second,
 *                          contradicting verdict landing on a commit nobody has touched since (the live #2588
 *                          incident this refusal closes: 3 review sessions in 16 minutes on one head, "changes"
 *                          then "accepted" 5 minutes apart). #xconv1 (web-everything/web-everything#2766/#2767
 *                          unblock) carved out ONE exception: a `needs-human` PR in this exact shape whose
 *                          comments also carry a LATER escalation (test-gaming/manifest-tamper park, or the
 *                          #2773 mutual-exclusivity heal) is not this risk at all — `review:human` already
 *                          forbids a second ACCEPT — so that shape dispatches `kind:'convert-advisory'` instead
 *                          of refusing here; see `planConvertSupersededVerdict` and {@link dispatchReviewRow}.
 *                          we:backlog/4352 carved out a SECOND: a `review:pending` head whose accept comment is
 *                          older than {@link ACCEPT_LABEL_GRACE_MS} lost its label write (budget-dropped), so it
 *                          dispatches the ordinary `review` (`relabelOwed: true`) — see {@link acceptLabelDropped}.
 *   `already-landed`    — live incident, web-everything/web-everything PR #2752 (#4034/#2748): every file this PR
 *                          touches is byte-identical to some commit already on `main` — its own content was
 *                          carried there by a DIFFERENT PR (often one stacked on its branch that merged first)
 *                          while THIS PR's ref was separately rebased and drifted into an apparent conflict.
 *                          Nothing is owed here — not a fix (there is nothing left to change), not a review
 *                          (there is nothing new to judge) — and dispatching a fix risks it "resolving" the
 *                          apparent conflict by reverting the carrier PR's later work. This PR should be closed
 *                          and its backlog card resolved, never dispatched; see
 *                          `we:scripts/conveyor/already-landed-watch.mjs` for the pass that acts on it.
 *   `main-fix-combining` / `main-fix-owed-elsewhere` — a red-main fix PR whose CI failure belongs to another fix
 *                          PR's cause (xu1nixv, `main-ci-red-core.mjs#mainFixHeldFor`): no ci-heal, no rerun, it waits.
 *   `scope-bloat` / `ruling-dispute` — see the comments on the list below.
 */
export const REFUSAL_KINDS = Object.freeze([
  'not-our-request', // Another account or a fork opened it, or its owner was not read: nothing is ordered.
  'exit-ruling-hold', // Operator ruling holds automatic fix/review rounds until a later ruling or live-head accept.
  'exit-ruling-state', // Carries active holds to other planners when no dispatch candidate was refused.
  'review-hold', 'main-red', 'no-failing-check', 'x-merge-gate-unreadable',
  'no-code-rearm-held', 'no-code-rearm-spent',
  'fix-join-wait',
  'review-ci', 'review-referrals-pending', 'advisory-unreadable',
  'stood-down', 'load-flake-hold', 'load-flake-rearm-owed', 'no-findings', 'cap-exhausted',
  'live-process', 'awaiting-permission', 'liveness-unknown',
  'owed-elsewhere', 'owed-main-rule', 'owed-ci-rerun', 'nothing-owed', 'already-reviewed-head', 'already-landed',
  // we:backlog/heal-wait-for-rerun (landing-freeze fix, 2026-09-27) — a ci-heal already escalated THIS EXACT
  // head (`ci-heal-escalation-mark.mjs`); see that file's own header for the live incident (#2783, three
  // sessions in one evening). `ci-heal-escalated` — a genuine judgment call, terminal until a new push.
  // `waiting-on-system-fix` — the red is the tooling/gate's own fault and a system-level fix is already open
  // for it; this PR owes nothing further until that fix lands or its own head changes.
  'ci-heal-escalated', 'waiting-on-system-fix', 'review-hold-red',
  // A CI re-run this system requested whose result is not observed yet: held, not escalated, until the window.
  'ci-timeout-rerun-in-flight', 'timeout-evidence-unknown',
  // Incomplete inventory recovery exhausted its rerun; no active stale path can fall through to a bounded heal.
  'starved-capacity-alert',
  // `draft` (draft-first PRs, operator-approved 2026-09-27) — the PR is still a GitHub draft: no review is
  // dispatched, whatever `review:*` label it carries, until the `promote-draft` DISPATCH_KIND (above) has
  // un-drafted it. See {@link dispatchReviewRow}'s own gate.
  'draft',
  // fix procedure (operator-approved 2026-09-27, live incident PR #2811) — `fix-claimed`: a fixer holds the PR's
  // live fix claim (`we:scripts/conveyor/fix-procedure.mjs`); NOTHING is dispatched for it (review, advisory,
  // fix, ci-heal, promote-draft) until `fix-end` or the claim's TTL. `concurrent-author-paused`: a fixer paused
  // because another author was pushing; NOT terminal — re-arms on the next head or after
  // {@link CONCURRENT_AUTHOR_QUIET_MS} of quiet.
  'fix-claimed', 'concurrent-author-paused',
  // xu1nixv (review round 1 on PR #4527, F1) — a red-main fix PR whose CI failure is owed elsewhere: `main-fix-combining`
  // (the fix PRs deadlock on each other's cause and ONE combine session folds them) and `main-fix-owed-elsewhere`
  // (it fails only on a main cause another fix PR fixes). They come from `main-ci-red-core.mjs#mainFixHeldFor` as
  // `refuse(fixHold.kind, …)`; unlisted, `formatReport` never printed them and land-advance's `reconcileHolds` dropped them.
  'main-fix-combining', 'main-fix-owed-elsewhere',
  // Same class, found by the source scan in `reconcile-core.test.mjs` (literal `refuse('…')` calls that were never listed):
  // `scope-bloat` (x29vm8a — a diff that is mostly not this PR's own change is not reviewed) and `ruling-dispute` (the
  // ruling-integrity gate's human rung: a fixer ladder that ran out of rungs).
  'scope-bloat', 'ruling-dispute',
  // xs9re3k — a past-cap mechanical round (a conflict-resolution merge, no other edits) whose net diff is identical
  // to the head the prior verdict judged: that verdict is carried forward (`mechanical-round-cap.mjs#mechanicalRoundGrant`),
  // no review is dispatched and no "a person must take it over" note replaces it. Emitted through `capExhaustedVia`'s
  // injected `refuseFn`, which the source scan in `reconcile-core.test.mjs` now reads too.
  'mechanical-carry-forward',
  // `gate-hold` (the PR's own gate holds it and no defect is open — no takeover) and `takeover-awaiting-review` (the
  // latest takeover pushed a head no review has judged yet) — both emitted through the cap-site `refuseFn`, which the
  // source scan in `reconcile-core.test.mjs` reads since PR #4770.
  'gate-hold', 'takeover-awaiting-review',
  // `thread-truncated` — the PR's comment list may be cut at the list page (exactly 100, not marked complete by its
  // reader), so nothing is decided for it this tick (`takeover-budget.mjs#threadMayBeTruncated`).
  'thread-truncated',
]);

/**
 * we:scripts/conveyor/reconcile-core.mjs#CONCURRENT_AUTHOR_QUIET_MS — how long a PR's head must stay put after a
 * concurrent-author pause before the fix loop re-arms on that SAME head (the other author is done). A new head
 * re-arms at once. 20 minutes: longer than a typical push-fix-push burst, far shorter than "forever".
 */
export const CONCURRENT_AUTHOR_QUIET_MS = 20 * 60 * 1000;

/**
 * we:scripts/conveyor/reconcile-core.mjs#concurrentAuthorPauseState — is this PR still held by its latest
 * concurrent-author pause, or re-armed? PURE. `null` when the PR carries no pause at all.
 *   - held:     the head is the one the pause recorded (or the pause recorded none — a legacy stand-down) AND
 *               the pause is younger than `quietMs`.
 *   - re-armed: the head moved past the recorded head, or the quiet window elapsed. A pause with no parseable
 *               time is treated as old (re-armed) — an unreadable timestamp must not bury a PR.
 * @returns {null | {held:boolean, pause:object, why:string}}
 */
export function concurrentAuthorPauseState({ comments, headRefOid = null, now = 0, quietMs = CONCURRENT_AUTHOR_QUIET_MS }) {
  const pauses = concurrentAuthorPauses(comments);
  if (!pauses.length) return null;
  const pause = pauses[pauses.length - 1];
  const headMoved = Boolean(pause.head && headRefOid && pause.head !== headRefOid);
  const at = Date.parse(pause.createdAt ?? '');
  const quiet = !Number.isFinite(at) || !now || now - at >= quietMs;
  if (headMoved) return { held: false, pause, why: 're-armed: the PR head moved past the paused head' };
  if (quiet) return { held: false, pause, why: `re-armed: the head has been quiet for ${Math.round(quietMs / 60000)}+ minutes since the pause` };
  return { held: true, pause, why: 'a fixer paused for a concurrent author on this head — re-arms on the next head or after the quiet window' };
}

/**
 * we:scripts/conveyor/reconcile-core.mjs#BOOKKEEPING_MARKERS — the durable conveyor marker comments, which are
 * this loop's OWN bookkeeping and must never be mistaken for a reviewer's finding. A PR whose only comments are
 * three re-arm markers has had zero findings raised on it, and dispatching a fixer at it is exactly the
 * invent-work failure refusal 2 exists to prevent. Single-sourced from the files that POST them so this
 * list cannot drift from what is actually on a PR. The parked-PR conflict watch's supersede comment
 * (`SUPERSEDE_STAND_DOWN_MARKER`, #xu2krte Fork 2) is bookkeeping too — it says a stand-down no longer holds,
 * it raises no finding.
 */
export const BOOKKEEPING_MARKERS = Object.freeze([
  '<!-- mq-failure-recovery:',
  REFERRAL_HOLD_MARKER,
  REARM_COMMENT_MARKER, CI_HEAL_COMMENT_MARKER, STAND_DOWN_MARKER, SUPERSEDE_STAND_DOWN_MARKER, OPERATOR_ANSWER_MARKER,
  // #xkmu3gv — the two new completed-round markers. Neither is a reviewer speaking, so neither may ever count as
  // a finding (`countFindings`) or the pass would read its OWN handback comment as fresh work to fix.
  CONFLICT_FIX_COMMENT_MARKER, ADVISORY_FIX_COMMENT_MARKER,
  // we:backlog/heal-wait-for-rerun — a ci-heal escalation is this loop's OWN bookkeeping too: a PR whose head
  // has since moved past a ci-red phase but still carries an old escalation comment in its history must not
  // have that comment misread as a fresh reviewer finding.
  CI_HEAL_ESCALATION_MARKER,
  // fix procedure (operator-approved 2026-09-27) — the fix claim's begin/end markers and the non-terminal
  // concurrent-author pause are the loop's own bookkeeping, never a reviewer's finding.
  FIX_BEGIN_MARKER, FIX_END_MARKER, CONCURRENT_AUTHOR_PAUSE_MARKER,
]);

/**
 * The label phases where this pass has something to dispatch, and what it dispatches. Everything else is a
 * refusal — `owed-elsewhere` when a phase means real work by someone else, `nothing-owed` when it does not.
 * `classifyPr` produces the keys; they are not re-derived here.
 *
 * `needs-human` dispatches a `review` too (live-caught 2026-09-23, item xpprcdz: PR #2486/#2492, both
 * `review:human` from open, sat with zero advisory-panel comments and no status label — nothing ever ran
 * `we:scripts/operations/review-pr.mjs` against them, so its own `advise` step — built exactly for this
 * population, an automatic PR comment plus an `advisory:*` label that never touches `review:human` or
 * `review:accepted` — never fired). Dispatching `review` here does not clear the human gate: `review-pr.mjs`'s
 * own `confirm` step still suspends waiting on an operator; only `advise`, `record`'s label swap is untouched.
 * The existing round cap already covers this population — `countAdvisoryComments` below was unioned in
 * specifically because a PR that is ALSO `review:human` can round forever without a rearm comment ever posting
 * (#2117), so a `needs-human` PR that keeps re-dispatching still hits `cap-exhausted` once its own advisory
 * comments exceed `roundCap`. At the cap its final review still runs; another fixer is refused.
 */
const OWED = Object.freeze({ bounced: 'fix', 'needs-review': 'review', 'needs-human': 'review' });
const OWED_ELSEWHERE = Object.freeze({
  conflicted: 'the branch needs a rebase before it can merge',
});

// The ci-heal budget policy and reset evidence live in `ci-heal-mark.mjs` so reconcile, tick and landing share one
// calculation (#5968); the names stay exported from here for existing importers.
export { CI_HEAL_ROUND_CAP, CI_HEAL_ATTEMPT_CAP_ENV, CI_HEAL_RESET_ON_FIX_HEAD_ENV, resolveCiHealBudget, ciHealBudgetResetAt };

/**
 * Pure durable review-round evidence. Each trusted fix re-arm (never a same-head wake) closes (start, rearmAt], where
 * start is the earliest review fix-begin after the previous re-arm (never ci-heal), else the previous re-arm.
 * Invalid evidence leaves the historical cap accounting untouched. `real` counts the rounds that SPENT an attempt:
 * every round except one proven mechanical (its window holds only upstream merges git reproduces cleanly, plain drain
 * rebases included; a merge flagged `mergesPrWork` brought a repair branch in, or carries content git's clean merge of
 * its parents does not, and is real, so a drain rebase that auto-resolved a conflict or renumbered a card is spent too).
 * A round with no commit at all is spent, never refunded.
 */
export function countRealFixRounds(pr) {
  const facts = pr?.roundCommits;
  const fail = (reason) => ({ ok: false, reason });
  if (!facts || facts.ok === false || !Array.isArray(facts.commits)) return fail('no-commits');
  const shaPattern = /^[0-9a-f]{40}$/;
  if (!shaPattern.test(pr?.headRefOid) || facts.head !== pr.headRefOid) return fail('stale-head');
  const seen = new Set();
  for (const c of facts.commits) {
    if (!c || !shaPattern.test(c.sha) || seen.has(c.sha) || !Array.isArray(c.parents)
      || c.parents.some((p) => !shaPattern.test(p)) || typeof c.subject !== 'string'
      || typeof c.authoredAt !== 'string' || !Number.isFinite(Date.parse(c.authoredAt))
      || (c.parents.length > 1 && typeof c.mergesPrWork !== 'boolean')) return fail('invalid-commit');
    seen.add(c.sha);
  }
  // An empty/truncated enrichment cannot establish that a round was mechanical.
  if (facts.commits[0]?.sha !== facts.head) return fail('missing-head');
  for (let i = 0; i < facts.commits.length; i += 1) {
    const c = facts.commits[i];
    const next = c.parents.length > 1 && c.subject.startsWith('drain: rebase') ? c.parents.at(-1) : c.parents[0];
    if (i + 1 < facts.commits.length ? next !== facts.commits[i + 1].sha : seen.has(next)) return fail('invalid-walk');
    // The last commit must lead out of the range; a parentless one is a root or shallow boundary (missing rounds).
    if (i + 1 === facts.commits.length && !shaPattern.test(next ?? '')) return fail('truncated-history');
  }
  const comments = (Array.isArray(pr?.comments) ? pr.comments : []).filter(isTrustedMarkerAuthor);
  const rearms = comments.filter(isFixRoundRearmComment);
  const begins = comments.filter((c) => typeof c.body === 'string' && c.body.trimStart().startsWith(FIX_BEGIN_MARKER)
    && /^fix-\d+$/.test(FIX_MARKER_WHO_RE.exec(c.body)?.[1] ?? ''));
  const time = (c) => Date.parse(c.createdAt);
  if ([...rearms, ...begins].some((c) => !Number.isFinite(time(c)))) return fail('invalid-comment-time');
  rearms.sort((a, b) => time(a) - time(b));
  begins.sort((a, b) => time(a) - time(b));
  let previous = -Infinity;
  const rounds = rearms.map((c) => {
    const end = time(c);
    // Only a re-arm closes a round, so a replacement claim (after a crash, a reclaim's fix-end, or a stand-down)
    // never moves the start past work an earlier claim in the same round already did: the start is the EARLIEST
    // review fix-begin after the previous re-arm. A ci-heal commit inside such a window reads as real, which only
    // errs toward keeping the attempt spent.
    const first = begins.find((b) => time(b) > previous && time(b) <= end);
    const start = first ? time(first) : previous;
    const inWindow = facts.commits.filter((commit) => Date.parse(commit.authoredAt) > start && Date.parse(commit.authoredAt) <= end);
    // A merge that brings the PR's own work in (a repair branch merged --no-ff, or an edit folded into the merge
    // itself) is real, like a fix commit.
    // A single-parent commit is always real: the drain's rebase is a two-parent commit-tree, so a single-parent
    // `drain: rebase …` subject is only ever a fix commit borrowing the name.
    const shas = inWindow.filter((commit) => commit.parents.length === 1 || commit.mergesPrWork)
      .map((commit) => commit.sha);
    previous = end;
    // Refund only on positive evidence: the window holds commits and every one is an upstream merge or drain rebase.
    // A window with NO commit proves nothing (an unchanged head re-armed again, a rewritten branch), so it stays spent.
    return { at: c.createdAt, real: shas.length > 0, mechanical: shas.length === 0 && inWindow.length > 0, shas };
  });
  return { ok: true, real: rounds.filter((r) => !r.mechanical).length, total: rounds.length, rounds };
}

/**
 * PURE: split the head's failing checks (latest run per name) into the REQUIRED ones a ci-heal repairs and the
 * non-required ones it only reports. Live PR #4631: `merge-gate` (not required, red by design until #4715) was
 * named four times as a failure to heal. Without a required set, the `reduceCheckState` exclusion list applies.
 * @returns {{required:string[], nonRequired:string[]}}
 */
export function splitFailingChecks(rollup, requiredChecks) {
  const required = Array.isArray(requiredChecks) && requiredChecks.length ? requiredChecks : null;
  const out = { required: [], nonRequired: [] };
  for (const name of failingCheckNames(collapseRollupToLatestPerName(rollup))) {
    const isRequired = required ? required.includes(name) : !CI_TRUTH_EXCLUDED_CHECKS.includes(name);
    out[isRequired ? 'required' : 'nonRequired'].push(name);
  }
  return out;
}

/** PURE: every failing required check is a review-owned hold (review-gate, or an annotated merge-gate). */
export function reviewHoldGatesOnlyRed(rollup, requiredChecks) {
  if (!Array.isArray(rollup)) return false;
  const latest = collapseRollupToLatestPerName(rollup);
  if (latest.some(row => !row || typeof (row.name || row.context) !== 'string')) return false;
  const failing = splitFailingChecks(latest, requiredChecks).required;
  const mergeGate = latest.find(row => row?.name === 'merge-gate');
  return failing.length > 0 && failing.every(name => name === 'review-gate'
    || (name === 'merge-gate' && Boolean(mergeGate?.mergeGateReviewHold)));
}

/** An admitted advisory retains its fixer while review-owned gates are held. */
export function reviewHoldAdvisoryFixOwed(phase, labels) {
  return phase === 'needs-human' && labels.includes(ADVISORY_LABELS.CHANGES);
}

/**
 * PURE: required reds are exclusively review-owned holds, with all other required evidence green.
 * @param {object[]} rollup Check rows to assess.
 * @param {string[]} requiredChecks Required check names.
 * @param {string} [headSha] When supplied, reject rows whose head_sha identifies another head.
 * @returns {boolean} Whether only review-owned holds prevent green required CI.
 * @example
 * reviewHoldOnlyRed(rollup, ['test', 'review-gate'], headSha);
 */
export function reviewHoldOnlyRed(rollup, requiredChecks, headSha) {
  if (!reviewHoldGatesOnlyRed(rollup, requiredChecks)) return false;
  // A check run from another head is never evidence for this head (strict gate: `wrong-head`).
  if (headSha && Array.isArray(rollup) && rollup.some(row => row?.head_sha != null
    && String(row.head_sha).toLowerCase() !== String(headSha).toLowerCase())) return false;
  const latest = collapseRollupToLatestPerName(rollup);
  const failing = splitFailingChecks(latest, requiredChecks).required;
  // Removing the proven holds must leave complete, readable green CI, never pending or unknown evidence.
  return reduceCheckState(latest.map(row => failing.includes(row?.name || row?.context)
    ? { ...row, conclusion: 'success' } : row), requiredChecks).state === 'green'
    && reduceCheckState(latest, requiredChecks).counts.unreadable === 0;
}

/**
 * PURE: a review bounce still owes CI repair when a real required check is red (#5729).
 * Conflict-labelled bounces retain their repair owner; review-gate/merge-gate are intentional holds.
 */
export function isBouncedRealRed({ pr, phase, check, requiredChecks }) {
  return phase === 'bounced' && !labelNames(pr?.labels).includes(CONFLICT_LABEL)
    && check?.state === 'red'
    && splitFailingChecks(pr?.statusCheckRollup, requiredChecks).required
      .some(name => name !== 'review-gate' && name !== 'merge-gate');
}

/** PURE: settled head CI missing a required job introduced after this PR's base. */
export function staleRequiredBaseRepair({ pr, requiredChecks, defaultBranch }) {
  if (!Array.isArray(requiredChecks) || !requiredChecks.length
      || requiredChecks.some(name => typeof name !== 'string' || !name.trim())
      || typeof pr?.headRefOid !== 'string' || !pr.headRefOid.trim()) return null;
  if (pr.isDraft || (pr.baseRefName != null && pr.baseRefName !== defaultBranch)
      || String(pr.mergeStateStatus).toUpperCase() === 'DIRTY') return null;
  const rows = collapseRollupToLatestPerName(pr.statusCheckRollup)
    .filter(row => !row?.head_sha || row.head_sha === pr.headRefOid);
  if (!rows.length || rows.some(row =>
    ['queued', 'in_progress', 'pending', 'waiting', 'requested'].includes(String(row?.status ?? row?.state).toLowerCase())
    || String(row?.state).toLowerCase() === 'expected')) return null;
  const gate = reviewStartGate({ headSha: pr.headRefOid, requiredChecks, checks: pr.statusCheckRollup, rowsHead: pr.rowsHead, rowsComplete: pr.rowsComplete === true && pr.rowsHead === pr.headRefOid, verifyGreen: pr.verifyGreen, policy: pr.reviewTiming });
  // 'ci-not-registered' is the early-start gate's name for the same all-missing shape (startEarly shadow/on).
  if (gate.allowed || !['required-checks-not-successful', 'ci-not-registered'].includes(gate.reason) || !gate.affected.length
      || gate.affected.some(row => row.reason !== 'missing')) return null;
  return { missing: gate.affected.map(row => row.name) };
}

/** How long a requested-but-unobserved CI re-run may be held quietly before it becomes an operator escalation. */
export const TIMEOUT_RETRY_PENDING_ESCALATE_MS = 30 * 60 * 1000;
/** A requested re-run needs this long to show up as a live run before "no live run" means the request was lost. */
export const RERUN_START_GRACE_MS = 3 * 60 * 1000;
/**
 * THE one predicate behind every `ci-timeout-rerun-in-flight` hold (complete mediation; RERUN-PENDING-EXPIRY, live we#7431:
 * a lost pending marker held a PR forever). A pending re-run is in flight only while younger than the window AND, once
 * past the start grace, a run is live on the head; otherwise it is LOST and the PR re-plans (the dispatcher expires the
 * marker). An unreadable state or an unstamped marker holds (callers escalate). `liveOnly` asks just "is a run live?".
 */
export function rerunInFlight(pr, { budget, requiredChecks, now, liveOnly } = {}) {
  if (liveOnly) return hasLiveCheck(pr, { requiredChecks, now });
  if (!budget?.pending) return false;
  const sinceMs = Date.parse(budget.pendingSince);
  if (budget.reason || !Number.isFinite(sinceMs) || !(now > 0)) return true;
  const windowMs = Number(process.env.WE_TIMEOUT_RETRY_PENDING_ESCALATE_MS) || TIMEOUT_RETRY_PENDING_ESCALATE_MS;
  const age = now - sinceMs;
  return age < windowMs && (age < RERUN_START_GRACE_MS || hasLiveCheck(pr, { requiredChecks, now }));
}
/** Max mechanical re-runs per head for a queued PR GitHub holds BLOCKED on a cancelled required check (PR #4651). */
export const BLOCKED_CANCELLED_RERUN_CAP = 2;

/** The evidence reader verified these cancelled jobs in GitHub's newest suites, even if rollup collapse hid them. */
export function blockedCancelledHealRollup(pr) {
  return (pr.statusCheckRollup ?? []).filter(check => String(check.conclusion).toLowerCase() === 'cancelled'
    && (pr.timeoutRetry?.jobs ?? []).some(job => check.detailsUrl
      === `https://github.com/${job.repo ?? pr.timeoutRetry.repo}/actions/runs/${job.run}/job/${job.job}`));
}

/**
 * we:scripts/conveyor/reconcile-core.mjs#CONFLICT_FIX_ROUND_CAP — the durable cap a MECHANICAL
 * conflict-resolution round binds on (#xkmu3gv). Mirrors {@link CI_HEAL_ROUND_CAP} exactly: its OWN, smaller
 * cap, counted by `we:scripts/conveyor/conflict-fix-round-count.mjs#countStaleConflictFixRounds` (2026-09-27:
 * counts only rounds against the CURRENT target, see {@link CONFLICT_FIX_ABSOLUTE_CEILING}'s own docblock for
 * why a plain per-marker count was wrong) — never `roundCap`'s shared rearm/advisory counters, and never
 * reduced by however many ordinary negotiation rounds a
 * PR has already spent (CONFIRMED LIVE: `web-everything/web-everything#2549` was already at 5 of 5 ordinary rounds
 * when PR #2577's routing rule newly offered it a conflict fix, and the shared cap refused it before the fixer
 * ever ran — see that leaf's own header for the full incident). A PR that ALSO exhausts three
 * conflict-resolution rounds still needs a person, exactly as an exhausted `roundCap` does.
 */
export const CONFLICT_FIX_ROUND_CAP = 3;

/**
 * we:scripts/conveyor/reconcile-core.mjs#CONFLICT_FIX_ABSOLUTE_CEILING — PR #2787 live incident (2026-09-27):
 * `main` moving fast made THREE mechanical conflict-resolution rounds each genuinely SUCCEED (each posted its
 * own {@link CONFLICT_FIX_COMMENT_MARKER}) against three DIFFERENT targets in a row (a stacked base rebased
 * twice, then the base itself landed and the PR retargeted to `main`) — `countConflictFixComments` could not
 * tell "the same conflict still unresolved" apart from "a fresh conflict against newer work", so
 * {@link CONFLICT_FIX_ROUND_CAP} (3) was spent on three CLEAN repairs and the fourth, genuinely first-ever
 * main-base conflict was refused `cap-exhausted` before a fixer ever tried it.
 * {@link countStaleConflictFixRounds} now counts against `CONFLICT_FIX_ROUND_CAP` only the rounds that resolved
 * the SAME target this PR is STILL conflicting against (same ref, same sha where known) — a round against a
 * ref/sha that has since moved on doesn't count, because the mechanism worked; the PR just kept getting new
 * work under it. That alone would let a PR whose target genuinely never stops moving retry FOREVER, though
 * (every round would look "fresh" by construction) — this is the hard ceiling that still catches THAT true
 * loop: the RAW total of conflict-fix rounds ever run (`countStaleConflictFixRounds`'s own `total`), regardless
 * of staleness, still refuses `cap-exhausted` once it reaches this bound. 3x the per-target cap — generous
 * enough that a PR legitimately outrunning a fast-moving target for a while is not punished for it, but still
 * finite: a PR that needed this many rounds, of ANY kind, is exactly the "a person must take it over" case
 * {@link CONFLICT_FIX_ROUND_CAP} already exists to name.
 */
export const CONFLICT_FIX_ABSOLUTE_CEILING = CONFLICT_FIX_ROUND_CAP * 3;

/**
 * we:scripts/conveyor/reconcile-core.mjs#ADVISORY_FIX_ROUND_CAP — the durable cap an ADVISORY-FIX round on a
 * `needs-human` PR binds on (#xkmu3gv). Mirrors {@link CI_HEAL_ROUND_CAP} exactly: its OWN, smaller cap, counted
 * by `we:scripts/conveyor/advisory-fix-mark.mjs#countCompletedAdvisoryEpisodes` (xconv1-evidence follow-up,
 * 2026-09-27 — counts completed note→fix EPISODES, never raw fix-mark comments, so multiple fixes clustered
 * inside one still-broken episode can never buy extra tries NOR unfairly spend a brand-new finding's own
 * budget; see that function's own docblock for the live #2766/#2767 incident this replaces) — never `roundCap`'s shared
 * rearm/advisory counters. Deliberately its own cap, not `roundCap`: an advisory-fix round and an ordinary
 * review<->fix negotiation round are different work (repairing an admitted, narrow advisory finding vs. a
 * human's own substantive back-and-forth), so binding them to one shared counter would let a PR that already
 * spent its ordinary rounds on real negotiation never get an advisory fix at all — exactly the gap #xkmu3gv
 * closes.
 */
export const ADVISORY_FIX_ROUND_CAP = 3;

/** Narrow a raw `gh` label array (`[{name}]`, or bare strings) to the names it carries. Pure. */
const labelNames = (labels) => (Array.isArray(labels) ? labels : [])
  .map((l) => (typeof l === 'string' ? l : l?.name))
  .filter(Boolean);

/** The body of one comment, as `gh pr view --json comments` returns it (`[{ body }]`); bare strings tolerated. */
const commentBody = (c) => (typeof c === 'string' ? c : c?.body);

/**
 * we:scripts/conveyor/reconcile-core.mjs#failingCheckNames — #4191 (epic #4075/#3383): the NAMED reason a
 * `ci-heal-exhausted` note surfaces, so the operator reads "which check, still failing" instead of a bare
 * attempt count. Mirrors `we:scripts/operations/operator-queue.mjs#evaluatePr`'s own `names(failing)` filter
 * (`status === 'COMPLETED'` and a non-passing conclusion) rather than inventing a second rule for the same
 * question — this file already reads `pr.statusCheckRollup` for `reduceCheckState`'s own `check.state`, this
 * just names the specific rows behind a `red` state instead of only counting them. Pure.
 * @param {Array<{name?:string, context?:string, status?:string, conclusion?:string}>} [rollup]
 * @returns {string[]}
 */
const failingCheckNames = (rollup) => (Array.isArray(rollup) ? rollup : [])
  .filter((c) => String(c?.status ?? '').toUpperCase() === 'COMPLETED'
    && !['SUCCESS', 'SKIPPED', 'NEUTRAL'].includes(String(c?.conclusion ?? '').toUpperCase()))
  .map((c) => c?.name || c?.context || 'unnamed check');

/**
 * we:scripts/conveyor/reconcile-core.mjs#startedAtMs — `startedAt` as epoch ms, whichever shape it arrives in.
 *
 * MEASURED, NOT ASSUMED: `claude agents --json` returns `startedAt` as an epoch NUMBER
 * (`1787004649412` — `2026-08-17T22:10:49.412Z`), not the ISO string it reads like in a written-out listing.
 * `Date.parse(1787004649412)` is `NaN`, so a parser that accepted only the string shape would compute no age at
 * all — and would do it SILENTLY, dropping the "held for N hours" figure out of the one note whose entire job is
 * to make a 217-hour block impossible to overlook. The failure would have looked like a formatting nicety and
 * been exactly the defect this pass exists to remove, one level up. Both shapes are accepted, and both are
 * pinned in `reconcile-core.test.mjs`.
 * @param {string|number|null|undefined} startedAt
 * @returns {number} epoch ms, or `NaN` when it cannot be read
 */
export function startedAtMs(startedAt) {
  if (typeof startedAt === 'number') return Number.isFinite(startedAt) ? startedAt : NaN;
  if (typeof startedAt === 'string') {
    const trimmed = startedAt.trim();
    // A numeric STRING is an epoch too — `Date.parse('1787004649412')` is NaN, so it must not reach it.
    if (/^\d+$/.test(trimmed)) return Number(trimmed);
    return Date.parse(trimmed);
  }
  return NaN;
}

/**
 * we:scripts/conveyor/reconcile-core.mjs#countFindings — how many comments on this PR are a REVIEWER speaking,
 * rather than the conveyor talking to itself. A comment whose LEADING line is one of
 * {@link BOOKKEEPING_MARKERS} is this loop's own record and is not a finding. Note comments additionally
 * require the same trusted-author gate as `hasPostedNoteComment` and a valid episode-key line. Pure.
 *
 * The leading-line narrowing matches `countRearmComments`'s, and for the same reason: a human who QUOTES a
 * marker comment in their reply is raising a finding, not posting a marker, and must not be discounted.
 * @param {Array<{body?:string}|string>|null|undefined} comments
 * @returns {number}
 */
export function countFindings(comments) {
  if (!Array.isArray(comments)) return 0;
  let n = 0;
  for (const c of comments) {
    const body = commentBody(c);
    if (typeof body !== 'string') continue;
    const head = body.trimStart();
    if (BOOKKEEPING_MARKERS.some((m) => head.startsWith(m))) continue;
    // An operator's exit ruling is bookkeeping, including an unreadable one. Counting it as a finding
    // would turn no-findings into a dispatch, violating EXITHOLD-0 even for an allowed conflict repair.
    if (isOperatorAuthored(c) && body.replace(/\r\n/g, '\n').startsWith(EXIT_RULING_MARKER + '\n')) continue;
    // Park/release markers are bookkeeping ONLY from a trusted author: an untrusted comment starting with one must not hide findings.
    if ([OPERATOR_PARK_MARKER, OPERATOR_PARK_RELEASE_MARKER].some((m) => head.startsWith(m)) && isTrustedMarkerAuthor(c)) continue;
    if (head.split(/\r?\n/, 1)[0] === NOTE_COMMENT_MARKER && isTrustedMarkerAuthor(c)
      && /^<!-- conveyor-note-key: [a-z][a-z0-9-]*:(?:\d+|unknown)(?::[^\r\n<>]*)? -->$/m.test(body)) continue;
    n += 1;
  }
  return n;
}

/** Current finding episode, not PR creation/update time: a new round goes to the back
 * of the overlap queue. Bookkeeping comments cannot move a waiting PR backwards. */
export function fixWaitingSince(comments) {
  const trusted = (Array.isArray(comments) ? comments : []).filter(isTrustedMarkerAuthor);
  const findings = trusted.filter((c) => countFindings([c]) > 0);
  // Prefer the actual review episode. Queue-cap notices and operator chatter must
  // not reset its age. Legacy unstructured findings use their first dated note.
  const reviews = findings.filter((c) => c.body.trimStart().startsWith(ADVISORY_NOTE_MARKER)
    || c.body.trimStart().startsWith('🔁 review — changes requested'));
  const times = (reviews.length ? reviews : findings)
    .map((c) => Date.parse(c?.createdAt)).filter(Number.isFinite);
  if (!times.length) return null;
  // A consumed turn cannot retain priority if its session settles without a new
  // verdict. Begin/end markers prove it consumed a turn; end timestamps put it
  // behind arrivals that waited while that turn was running.
  const turns = trusted.filter((c) => [FIX_BEGIN_MARKER, FIX_END_MARKER]
    .some((marker) => c.body?.trimStart().startsWith(marker)))
    .map((c) => Date.parse(c.createdAt)).filter(Number.isFinite);
  const findingTime = reviews.length ? Math.max(...times) : Math.min(...times);
  return new Date(Math.max(findingTime, ...turns)).toISOString();
}

/**
 * we:scripts/conveyor/reconcile-core.mjs#bindAgents — derive which live sessions are working THIS PR, and return
 * them with the evidence the derivation turned on. Pure. Two independent bind paths, UNIONED (#3437 — a review
 * dispatch essentially never matches the first one; see below):
 *
 * PATH 1 — `cwd` → that lane's `HEAD` → the PR's `headRefOid`. THE BINDING IS A PROXY AND IT IS RETURNED AS ONE.
 * `claude agents --json` carries no `pr`, `item`, `num`, `branch` or `ref` field on any entry — measured over
 * all 17 live sessions — so this is the only rule available for a build/prepare dispatch, which carries no
 * PR-specific session identity at all. `laneHeadOid` is resolved by the IO shell (this file cannot read a git
 * ref) and compared here. The rule is known to produce false positives when two agents share a checkout and one
 * resets it under the other (#3283, observed live at 17:34Z). A blank/absent `headRefOid` or `laneHeadOid` binds
 * NOTHING on this path — two unknowns are not a match, and treating them as one would bind every session to
 * every PR.
 *
 * PATH 2 — session `name` === `review-<pr>` OR `fix-<pr>`. THIS PATH EXISTS BECAUSE PATH 1 CANNOT EVER MATCH A
 * REVIEW-DISPATCH SESSION, first round or re-armed, working or not (#3437, confirmed live 2026-09-01: SEVEN
 * independent `review-1765` sessions spawned across ~15 minutes of ticks against one re-armed PR, because none
 * ever bound).
 * `we:scripts/operations/review-dispatch.mjs` spawns the review agent with `cwd: REPO_ROOT` — the PRIMARY
 * checkout, per that file's own docblock — and the review agent's own brief never `cd`s the agent's shell into
 * the lane it later acquires for itself (the lane is a flag to a subprocess, not the agent's own cwd). So
 * `resolveLaneHead(cwd)` for a `review-<pr>` session always reads the PRIMARY checkout's HEAD, which essentially
 * never equals `pr.headRefOid` — path 1 is not "rare false positives" for this dispatch kind, it is a near-total
 * miss. What a review-dispatch session DOES carry, 100% of the time, is a PR-specific `name`
 * (`we:scripts/conveyor/review-session-slug.mjs#reviewSessionSlug`, spawned via `-n <slug>` and echoed verbatim
 * on every `claude agents --json` entry — unlike `pid`/`state`, `name` is on all 17 measured entries). Matching
 * on it needs no `headRefOid` at all, so it still binds when path 1's sha is blank.
 *
 * THE SAME NAME-BASED GAP APPLIES TO A FIX DISPATCH (#3438), and for the identical reason: once a
 * `we:scripts/conveyor/reconcile-fix-dispatch.mjs` fix agent has made its first commit in its acquired lane, its
 * lane's `HEAD` has advanced past the PR's still-unpushed `headRefOid` — path 1 goes blind at exactly the moment
 * the fix agent starts doing real work, which is the #3437 double-dispatch shape recurring one dispatch kind
 * over. `fix-<pr>` (`we:scripts/operations/dispatch-lane.mjs#sessionSlugFor(pr, 'fix')`) is ALREADY the session
 * name both `dispatch-lane.mjs`'s own tick-core-driven fix dispatch (#3332) and `reconcile-fix-dispatch.mjs`
 * spawn a fix agent under, so matching it here needs no new naming scheme, only reading the one that already
 * exists.
 *
 * A NAME IS A WEAKER PROXY THAN A GIT SHA — NAMED DELIBERATELY. Nothing stops a `claude agents --json` entry
 * from carrying `name: "review-1234"` (or `"fix-1234"`) for a reason that has nothing to do with working PR
 * #1234 (a person's own manually-named debug session, for instance); that entry would now bind and could
 * suppress a real dispatch. This repo does not treat `claude agents --json` as adversarial input — it reflects
 * genuinely running local processes, and forging an entry in it already requires local code execution — so the
 * trade is accepted rather than defended against here.
 *
 * Both paths' hits are unioned into one bound list, keyed by AGENT OBJECT IDENTITY in the `Map` below (so a
 * session that happens to satisfy both paths is stored once, not twice, with no separate dedup check needed —
 * a second `.set()` on the same key simply overwrites with the same value), and pass through the SAME liveness
 * assessment below — the union widens WHAT can bind, it does not change what a bind MEANS.
 *
 * `transcriptAgeMs` (#4056) rides along as EVIDENCE only — how long ago the bound session's own transcript last
 * moved, copied off the agent row when an IO shell has already measured it (`pr-ownership-io.mjs`), else `null`.
 * It never participates in the bind decision; the `pr-ownership` read uses it to flag a stale binding (#3951).
 * @param {{headRefOid?:string, number?:number|string}} pr
 * @param {Array<object>} agents
 * @returns {Array<{agent:object, cwd:string, sha:string, transcriptAgeMs:number|null}>}
 */
export function bindAgents(pr, agents, repo = 'we') {
  const sha = String(pr?.headRefOid ?? '');
  const list = Array.isArray(agents) ? agents : [];
  const bound = new Map();
  const row = (a) => ({
    agent: a, cwd: String(a.cwd ?? ''), sha,
    transcriptAgeMs: Number.isFinite(a.transcriptAgeMs) ? a.transcriptAgeMs : null,
  });

  if (sha) {
    for (const a of list) {
      if (a && String(a.laneHeadOid ?? '') && String(a.laneHeadOid) === sha) {
        bound.set(a, row(a));
      }
    }
  }

  const prNumber = Number(pr?.number);
  if (Number.isInteger(prNumber) && prNumber > 0) {
    // #3438/#3967 — every name-based slug this pass can dispatch, unioned the same way path 1 and path 2
    // already are: a PR can legitimately have a live review, fix, OR ci-heal agent bound to it by name, and
    // this pass must refuse dispatching whichever kind is already running. `ci-heal` (multi-repo slice 7) reads
    // the SAME slug `we:scripts/operations/ci-heal-pr-dispatch.mjs#dispatchCiHeal` mints
    // (`sessionSlugFor(itemNum, 'ci-heal', pr, ...)`, which resolves to `pr` here exactly as `fix` already does
    // — see `sessionSlugFor`'s own `PR_KINDS` fallback), so a heal already in flight — dispatched by THIS pass
    // or by `planTick`'s own WE-only path — is never re-planned on the next tick.
    const slugs = [
      reviewSessionSlug(prNumber, repo),
      sessionSlugFor(prNumber, 'fix', null, '', repo),
      sessionSlugFor(prNumber, 'ci-heal', null, '', repo),
    ];
    for (const a of list) {
      if (a && slugs.includes(String(a.name ?? ''))) {
        bound.set(a, row(a));
      }
    }
  }

  return [...bound.values()];
}

/**
 * we:scripts/conveyor/reconcile-core.mjs#isAwaitingPermission — the FIFTH state. `status: 'waiting'` with
 * `waitingFor` naming a permission prompt is neither alive nor dead: the process exists and will never advance,
 * because a background agent has nobody to ask. Three sessions have been in it for 211.4 hours. Pure.
 * @param {{status?:string, waitingFor?:string}} agent
 * @returns {boolean}
 */
export function isAwaitingPermission(agent) {
  return String(agent?.status ?? '').toLowerCase() === 'waiting'
    && /permission/i.test(String(agent?.waitingFor ?? ''));
}

/**
 * we:scripts/conveyor/reconcile-core.mjs#countUnresolvedStandDowns — xaer296 (epic #3383): the stand-down count
 * REFUSAL 1 actually gates on. Like `we:scripts/conveyor/stand-down.mjs#countTerminalStandDowns`, except it ALSO
 * excludes a stand-down `we:scripts/conveyor/advisory-fix-mark.mjs#isAdvisoryMechanismStandDownSuperseded` proves
 * was a mechanism failure (a fixer in ADVISORY-FIX MODE wrongly stood down instead of hand-back, on a finding the
 * thread already shows was fixed before it ran) — unioned with the existing watcher-supersede exclusion the same
 * way `bindAgents`'s two liveness paths are unioned ("a union of weak proxies raises confidence; either one alone
 * does not" does not apply here — these are two INDEPENDENT, narrow, mechanically-provable exclusions, and only
 * ONE needs to hold to exclude a given stand-down). Composed here, not folded into `countTerminalStandDowns`
 * itself: that function lives in `stand-down.mjs`, a deliberate leaf with no imports of its own, and importing
 * `advisory-fix-mark.mjs` back into it would be circular (that file already imports FROM `stand-down.mjs`). This
 * file already imports both, so the union lives here — the one place both leaves meet.
 *
 * #3383 — ALSO requires {@link isTrustedMarkerAuthor} (automation OR the repo operator) before a stand-down
 * counts at all. This function re-derives the leading-line match itself (rather than calling
 * `stand-down.mjs#countTerminalStandDowns`, which now carries the identical requirement) so its own three
 * supersede exclusions can run inline — but that means the trusted-author gate must be repeated here too, or a
 * comment from ANY GitHub account with this exact leading line would count as terminal again, the precise
 * adversarial-coverage-review finding this item closes (WE's PRs are public; a forged stand-down here
 * permanently blocks a fixer, no decay, no clock).
 * @param {Array<{body?:string, viewerDidAuthor?:boolean, author?:{login?:string}}|string>|null|undefined} comments
 * @returns {number}
 */
export function countUnresolvedStandDowns(comments, options = {}) {
  return unresolvedStandDownIndices(comments, options).length;
}

/** The existing hold reader's thread indices, with the same exclusions and evidence. */
export function unresolvedStandDownIndices(comments, options = {}) {
  if (!Array.isArray(comments)) return [];
  const indices = [];
  for (let i = 0; i < comments.length; i += 1) {
    const c = comments[i];
    if (!standDownComments([c], options).length) continue;
    if (!isTrustedMarkerAuthor(c)) continue; // #3383 — a forged stand-down from an untrusted login is never terminal.
    // fix procedure — a concurrent-author stand-down (the #2811 shape) is reclassified as a re-armable pause,
    // handled by {@link concurrentAuthorPauseState}, never terminal here.
    if (isConcurrentAuthorStandDown(c)) continue;
    if (isStandDownSuperseded(comments, i)) continue;
    if (isAdvisoryMechanismStandDownSuperseded(comments, i)) continue;
    if (isOperatorAnswerStandDownSuperseded(comments, i)) continue;
    indices.push(i);
  }
  return indices;
}

/** How long after a review/fix session reports `blocked-on-infra` before it counts as finished, so the PR is
 *  retried. Long enough that a persistent outage (a spent rate limit, GitHub down) is not hammered by a fresh
 *  agent every two-minute tick; short enough that a recovered outage is retried within one coffee. */
export const INFRA_RETRY_COOLOFF_MS = 15 * 60 * 1000;

/** Env knob for {@link INFRA_RETRY_COOLOFF_MS}: `WE_INFRA_RETRY_COOLOFF_MINUTES` (a positive number of minutes).
 *  Unset, empty, non-numeric or non-positive keeps the default. Pure — the IO shell passes its own `env`. */
export const INFRA_RETRY_COOLOFF_ENV = 'WE_INFRA_RETRY_COOLOFF_MINUTES';
export function resolveInfraRetryCooloffMs(env = {}) {
  const raw = env?.[INFRA_RETRY_COOLOFF_ENV];
  const n = Number(raw);
  if (raw === undefined || raw === '' || !Number.isFinite(n) || n <= 0) return INFRA_RETRY_COOLOFF_MS;
  return n * 60 * 1000;
}

/** Cool-off after a `blocked-on-infra` whose report says `--cause=transient` (a temporary GitHub 5xx/timeout): the
 *  outage is usually over in minutes and the verified work is waiting, so retry soon (3 minutes). */
export const INFRA_TRANSIENT_COOLOFF_MS = 3 * 60 * 1000;
/** Env knob: `WE_INFRA_TRANSIENT_COOLOFF_MINUTES`. Unset, empty, non-numeric or non-positive keeps the default. */
export const INFRA_TRANSIENT_COOLOFF_ENV = 'WE_INFRA_TRANSIENT_COOLOFF_MINUTES';
export function resolveInfraTransientCooloffMs(env = {}) {
  const raw = env?.[INFRA_TRANSIENT_COOLOFF_ENV];
  const n = Number(raw);
  if (raw === undefined || raw === '' || !Number.isFinite(n) || n <= 0) return INFRA_TRANSIENT_COOLOFF_MS;
  return n * 60 * 1000;
}

/**
 * we:scripts/conveyor/reconcile-core.mjs#INFRA_RETRY_CAP — xilx617 (epic #4075/#3383): the durable per-SESSION
 * `blocked-on-infra` STREAK cap. Today a session that self-reports `blocked-on-infra` cools off
 * {@link INFRA_RETRY_COOLOFF_MS} and is re-dispatched, forever — no cap, no escalation
 * (`we:scripts/conveyor/flows/fix.flow.json#fixer-blocked-infra`/`review.flow.json#blocked-on-infra`,
 * `uncapped-retry`, xb4yerj). The streak itself is persisted by the completion STORE's own write path
 * ({@link ../operations/completion-store.mjs#writeCompletion}), never derived here — this file only reads
 * `infraStreak` back off the record {@link markSelfReportedDone} is handed. At the cap the PR is not blocked
 * further — infra may still recover — but its cool-off grows to {@link INFRA_RETRY_CAPPED_COOLOFF_MS} and
 * {@link planReconcile} pushes a `kind:'infra-retry-exhausted'` note, mirroring the `ci-heal-exhausted`/
 * `round-cap-exhausted` "refuse AND surface" treatment above.
 */
export const INFRA_RETRY_CAP = 4;

/** we:scripts/conveyor/reconcile-core.mjs#INFRA_RETRY_CAPPED_COOLOFF_MS — the lengthened cool-off (60 minutes)
 *  once a session's `blocked-on-infra` streak reaches {@link INFRA_RETRY_CAP}. The retry loop is never stopped
 *  outright (a persistent-but-eventually-recovering outage is real), only slowed and surfaced to a person. */
export const INFRA_RETRY_CAPPED_COOLOFF_MS = 60 * 60 * 1000;

/** A permission wall does not clear by waiting 15 minutes: it clears when the product
 * changes (an allow rule / sanctioned helper lands). Retry slowly and SURFACE it immediately. */
export const PERMISSION_BLOCKED_COOLOFF_MS = INFRA_RETRY_CAPPED_COOLOFF_MS;

/**
 * we:scripts/conveyor/reconcile-core.mjs#PERMISSION_RETRY_CAP — the durable per-SESSION `blocked-on-permission`
 * STREAK cap (PR #3990 review, security/resource-exhaustion). Without it a permission-walled PR (or a fixer that
 * keeps reporting the outcome) was re-dispatched every {@link PERMISSION_BLOCKED_COOLOFF_MS} forever, each run
 * burning an agent seat and a lane. The streak is persisted by the completion store
 * (`we:scripts/operations/completion-store.mjs#writeCompletion`, `permissionStreak`), read back here. At the cap
 * the retry slows to {@link PERMISSION_CAPPED_COOLOFF_MS} — a wall can clear when an allow rule lands, so it is
 * never stopped outright (same rule as {@link INFRA_RETRY_CAP}) — and {@link planReconcile} surfaces it once more.
 */
export const PERMISSION_RETRY_CAP = 3;

/** The lengthened cool-off (24 hours) once the `blocked-on-permission` streak reaches {@link PERMISSION_RETRY_CAP}. */
export const PERMISSION_CAPPED_COOLOFF_MS = 24 * 60 * 60 * 1000;

/**
 * we:scripts/conveyor/reconcile-core.mjs#LIVE_SESSION_OVERRUN_MS — xilx617 (epic #4075/#3383): the default bound
 * past which a `live-process` refusal (a bound session with a probed-live pid — see {@link assessLiveness}) also
 * gets a surfaced `kind:'session-overrun'` note, so a session that has been "just working" for hours does not
 * stay invisible the way the `ci-heal-session-running` flow state did before this cap
 * (`we:scripts/conveyor/flows/ci-heal.flow.json#ci-heal-session-running`, `unbounded-wait`, xwo3j0l). NEVER
 * kills or reaps the session — this pass only ever refuses and, past the bound, ALSO notes; the fix stays
 * "still refuse" exactly like `awaiting-permission` above. Overridable via {@link planReconcile}'s own
 * `liveSessionOverrunMs` option (tests set it directly) — no env read in this pure core.
 */
export const LIVE_SESSION_OVERRUN_MS = 90 * 60 * 1000;

/**
 * we:scripts/conveyor/reconcile-core.mjs#markSelfReportedDone — mark each listed session that has REPORTED its
 * own completion. Pure (the record lookup is injected).
 *
 * WHY (xpb0zyq, live 2026-09-23). When the GitHub rate limit ran out, every dispatched review ended by writing
 * its completion record (`status: done`, `outcome: blocked-on-infra`), yet `claude agents` kept listing those
 * sessions as `blocked`. {@link assessLiveness} only trusted `state: 'done'`, so each PR stayed bound to a
 * reviewer that had already quit: the review daemon reported 0 owed on every tick and six PRs never retried,
 * even after the rate limit was fixed.
 *
 * A session counts as finished when its name's record says `done` AND was updated at or after the session
 * started. Records are keyed by session NAME and a name is reused for every re-dispatch, so the timestamp is
 * what keeps a fresh run from being read as the old one's completion. A `blocked-on-infra` outcome counts only
 * after {@link INFRA_RETRY_COOLOFF_MS}.
 *
 * #4149 (epic #3383/#4075) — `we:scripts/conveyor/session-reaper.mjs#makeCompletionResolver` no longer keeps a
 * `blocked-on-infra` session's OS PROCESS alive for the cool-off (it now `claude stop`s it as soon as the record
 * says `done`, regardless of outcome — that function's own doc has the full incident). The RECORD, not the
 * process, is what must still hold the line during the cool-off, so a row still inside the window is now marked
 * `awaitingInfraCooloff: true` — DISTINCT from `selfReportedDone` — so {@link assessLiveness} can tell "this
 * session is done and its process is gone, but the cool-off it reported is still running" apart from "genuinely
 * finished, available for redispatch", REGARDLESS of whether the listing's own `state` already reads `'stopped'`
 * (which it now typically will, immediately, rather than staying `blocked`/`working` for the cool-off's
 * duration).
 * #4306 (epic #3383/#4075, BLOCKER fix-2821) — "a completion record only ever speaks for the session that
 * wrote it": when `rec.sessionId` is set and differs from this row's OWN `a.sessionId`, the record is a
 * DIFFERENT generation's (a still-live one, in the incident that named this card) — never treated as this
 * row's completion, however its `status`/`updatedAt` read, and NEVER downgraded to the legacy (no-`sessionId`)
 * rule just because the mismatch check ran. A record with no `sessionId` (predating this card, or written by a
 * caller with no session identity, e.g. `we:scripts/operations/review-job.mjs`) keeps today's rule unchanged.
 * @param {Array<object>} agents - the `claude agents --json` rows
 * @param {(name:string)=>({status?:string, outcome?:string, updatedAt?:string, sessionId?:string|null}|null)} completionFor
 * @param {number} nowMs
 * @returns {Array<object>} the same rows; finished ones gain `selfReportedDone: true` and `selfReportedOutcome`;
 *   a row still inside its own `blocked-on-infra` cool-off gains `awaitingInfraCooloff: true` instead
 */
export function markSelfReportedDone(agents, completionFor, nowMs, { infraCooloffMs = INFRA_RETRY_COOLOFF_MS, transientCooloffMs = INFRA_TRANSIENT_COOLOFF_MS } = {}) {
  return (Array.isArray(agents) ? agents : []).map((a) => {
    const name = a?.name;
    if (!name || String(a?.state ?? '').toLowerCase() === 'done') return a;
    let rec = null;
    try { rec = completionFor(String(name)); } catch { rec = null; }
    if (!rec || rec.status !== 'done') return a;
    // #4306 — foreign-`sessionId` check, BEFORE the timestamp check below (see this function's own doc above).
    // Sourced from the ONE shared predicate every reader/writer binds through now
    // (`we:scripts/operations/completion-record.mjs#isForeignCompletionSessionId`) — this was previously the
    // strictest of the three inline checks; an independent review found the other two more lenient (accepting
    // a foreign record when the ROW carried no `sessionId` of its own), which this shared predicate closes.
    if (isForeignCompletionSessionId(a?.sessionId, rec.sessionId)) return a;
    const updatedMs = Date.parse(rec.updatedAt ?? '');
    const startedMs = startedAtMs(a?.startedAt);
    if (!Number.isFinite(updatedMs) || !Number.isFinite(startedMs) || updatedMs < startedMs) return a;
    if (rec.outcome === 'blocked-on-permission') {
      // Re-sanitized at read time: a record written before the write-point sanitizer (or hand-edited) must never
      // reach the bot-authored note comment verbatim (PR #3990 review).
      // The durable per-session streak (the completion STORE's own write path maintains it; a record that predates
      // it counts as 1). `permissionBlockedSince` is the STREAK's first timestamp, so a note episode spans the whole
      // streak instead of changing with every completion's `updatedAt`.
      const permissionStreak = Number.isInteger(rec.permissionStreak) && rec.permissionStreak > 0 ? rec.permissionStreak : 1;
      const permissionStreakCapped = permissionStreak >= PERMISSION_RETRY_CAP;
      const evidence = {
        permissionBlocked: true,
        deniedCommand: sanitizeDeniedCommand(rec.denied),
        permissionBlockedSince: rec.permissionStreakSince ?? rec.updatedAt,
        permissionStreak,
        permissionStreakCapped,
      };
      const permissionCooloffMs = permissionStreakCapped ? PERMISSION_CAPPED_COOLOFF_MS : PERMISSION_BLOCKED_COOLOFF_MS;
      if (!(nowMs - updatedMs >= permissionCooloffMs)) {
        return { ...a, ...evidence, awaitingInfraCooloff: true };
      }
      return { ...a, ...evidence, awaitingInfraCooloff: false, selfReportedDone: true, selfReportedOutcome: rec.outcome };
    }
    if (rec.outcome === 'blocked-on-infra') {
      // xilx617 (epic #4075/#3383) — the durable per-session streak the completion STORE's own write path
      // maintains (`we:scripts/operations/completion-store.mjs#writeCompletion`); read back here, never
      // recomputed. A streak at or above `INFRA_RETRY_CAP` gets the LONGER cool-off — the retry continues,
      // slower, because infra may still recover — and is carried on the row so {@link planReconcile} can push
      // its own `infra-retry-exhausted` note for the PR this session is bound to.
      const infraStreak = Number.isInteger(rec.infraStreak) && rec.infraStreak > 0 ? rec.infraStreak : 1;
      const infraStreakSince = rec.infraStreakSince ?? rec.updatedAt ?? null;
      const infraStreakCapped = infraStreak >= INFRA_RETRY_CAP;
      // A transient GitHub failure cools off briefly (never longer than the normal cool-off); a capped streak still slows down.
      const transient = rec.cause === 'transient';
      const cooloffMs = infraStreakCapped ? Math.max(INFRA_RETRY_CAPPED_COOLOFF_MS, infraCooloffMs)
        : (transient ? Math.min(transientCooloffMs, infraCooloffMs) : infraCooloffMs);
      if (!(nowMs - updatedMs >= cooloffMs)) {
        // #4149 — the process may already be `stopped` (or on its way there) this very tick; the cool-off must
        // outrank that, since it is keyed off the RECORD, never off whether a process happens to still be listed.
        return {
          ...a, awaitingInfraCooloff: true, infraStreak, infraStreakSince, infraStreakCapped,
        };
      }
      return {
        ...a, selfReportedDone: true, selfReportedOutcome: rec.outcome ?? null, infraStreak, infraStreakSince, infraStreakCapped,
      };
    }
    return { ...a, selfReportedDone: true, selfReportedOutcome: rec.outcome ?? null };
  });
}

/**
 * we:scripts/conveyor/reconcile-core.mjs#markHungSessions — mark each listed session whose OWN transcript file
 * has gone stale as `hung: true`. Pure (the classification is injected via `hungInfoFor`); modeled directly on
 * {@link markSelfReportedDone} just above — a SEPARATE pre-pass over AGENT rows, run before {@link
 * assessLiveness}, never a change to that pinned function itself.
 *
 * WHY THIS EXISTS, SEPARATELY FROM `markSelfReportedDone` (epic #3383 continuation, live 2026-09-24,
 * web-everything/web-everything #2599/#2596/#2594/#2588/#2587/#2582): those six PRs' bound review sessions never
 * wrote a `status: done` completion record — the review brief's "report done on infra failure" instruction is
 * PROSE, and an agent that crashes/exits under stress can skip it — so `markSelfReportedDone` never fires for
 * them and `assessLiveness` keeps reading them as live, freezing the PR forever. This is a THIRD, MECHANICAL
 * signal that does not depend on the dispatched agent reporting anything: see
 * `we:scripts/conveyor/hung-session.mjs` for the shared pure-core/IO-shell detector (also imported by
 * `we:scripts/conveyor/session-reaper.mjs`'s hung axis — ONE implementation, not two).
 *
 * @param {Array<object>} agents - the `claude agents --json` rows (optionally already carrying
 *   `selfReportedDone` from {@link markSelfReportedDone}, run first).
 * @param {(agent:object, nowMs:number, thresholdMs:number) => ({hung:boolean, reason?:string, ageMs?:number|null}|null)} hungInfoFor
 * @param {number} nowMs
 * @param {number} thresholdMs
 * @returns {Array<object>} the same rows; hung ones gain `hung: true`, `hungReason`, `hungAgeMs`
 */
export function markHungSessions(agents, hungInfoFor, nowMs, thresholdMs) {
  return (Array.isArray(agents) ? agents : []).map((a) => {
    if (!a) return a;
    if (String(a?.state ?? '').toLowerCase() === 'done' || a?.selfReportedDone === true) return a;
    let info = null;
    try { info = hungInfoFor(a, nowMs, thresholdMs); } catch { info = null; }
    if (!info || info.hung !== true) return a;
    return { ...a, hung: true, hungReason: info.reason ?? null, hungAgeMs: Number.isFinite(info.ageMs) ? info.ageMs : null };
  });
}

/**
 * we:scripts/conveyor/reconcile-core.mjs#markBgIsolationStalls — #x9fbg1x: mark each listed session ALREADY
 * classified {@link isAwaitingPermission} whose OWN transcript shows Claude Code's own background-session
 * worktree-isolation guard refusal ("Call EnterWorktree first…") as `bgIsolationStall: true`. Pure (the
 * classification is injected via `stallInfoFor`); modeled directly on {@link markHungSessions} just above —
 * a SEPARATE pre-pass over AGENT rows, run before {@link assessLiveness}, never a change to that pinned
 * function itself (which only reads the flag this pass attaches).
 *
 * ONLY CALLS `stallInfoFor` FOR A SESSION ALREADY AWAITING PERMISSION — cheap by construction: every other
 * session skips a transcript read entirely, so this pass costs nothing on the common (not-stuck) path. See
 * `we:scripts/conveyor/bg-isolation-stall.mjs` for the detector (a THIRD mechanical signal in the same family
 * as `we:scripts/conveyor/hung-session.mjs`, reusing its exact transcript-tail-read machinery).
 * @param {Array<object>} agents - the `claude agents --json` rows.
 * @param {(agent:object) => ({stall:boolean, reason?:string, evidence?:string|null})} stallInfoFor
 * @returns {Array<object>} the same rows; stalled ones gain `bgIsolationStall: true`, `bgIsolationStallEvidence`
 */
export function markBgIsolationStalls(agents, stallInfoFor) {
  return (Array.isArray(agents) ? agents : []).map((a) => {
    if (!a) return a;
    if (!isAwaitingPermission(a)) return a; // cheap skip — see docblock
    let info = null;
    try { info = stallInfoFor(a); } catch { info = null; }
    if (!info || info.stall !== true) return a;
    return { ...a, bgIsolationStall: true, bgIsolationStallEvidence: info.evidence ?? null };
  });
}

/**
 * we:scripts/conveyor/reconcile-core.mjs#markAuthExpiredSessions — mark each listed session whose OWN
 * transcript ends on the Claude CLI's own synthetic auth-failure turn (`isApiErrorMessage` with an
 * `authentication_failed` error or `Login expired · Please run /login`) as `authExpired: true`. Pure (the
 * classification is injected via `authExpiredInfoFor`); modeled directly on {@link markHungSessions} just
 * above — a SEPARATE pre-pass over AGENT rows, run before {@link assessLiveness}, never a change to that
 * pinned function itself.
 *
 * WHY THIS EXISTS, SEPARATELY FROM `markHungSessions` (live incident, night of 2026-09-25/26 ET): the
 * operator's own Claude login expired, so every daemon-dispatched session (`ci-heal-2711`/`ci-heal-2712`,
 * re-dispatched repeatedly until 06:53) ended IMMEDIATELY with one synthetic assistant turn carrying the CLI's
 * own auth-failure text — never producing another transcript line for anything to go stale on. Left to
 * `markHungSessions`'s own 30-minute default threshold, each session would eventually be caught, but (a) that
 * is 30+ minutes per session of `reconcile-refused live-process` noise this pass emits instead of dispatching a
 * fresh fixer, all night, and (b) the reaper (`we:scripts/conveyor/session-reaper.mjs`) that would otherwise
 * `claude stop` these sessions promptly shares the identical blind spot — see that file's own Claude-auth-
 * expired axis, built alongside this one, reading the SAME shared detector
 * (`we:scripts/conveyor/hung-session.mjs#readClaudeAuthExpiredInfo` — ONE implementation, not two, mirroring
 * `markHungSessions`'s own `hung-session.mjs` reuse).
 *
 * A `ci-heal` session GAINED a completion-record schema #4075/xg7m2wq ({@link
 * ../operations/completion-record.mjs#COMPLETION_KINDS} now has a `ci-heal` entry — see
 * `session-reaper.mjs#BACKSTOP_COMPLETION_KINDS`'s own doc for the live incident that added it), so an
 * auth-failure exit now CAN leave a real `outcome:'blocked-on-infra'` record for one, same as `review`/`fix`.
 * This mark stays regardless: it catches the auth-failure the INSTANT it shows in the transcript, without
 * waiting on whatever report step the dispatched brief did or didn't reach before the CLI cut it off, and it
 * still applies unchanged to a session whose kind carries no completion-record schema at all.
 * @param {Array<object>} agents - the `claude agents --json` rows (optionally already carrying `selfReportedDone`
 *   from {@link markSelfReportedDone} and/or `hung` from {@link markHungSessions}, run first).
 * @param {(agent:object) => ({authExpired:boolean, reason?:string}|null)} authExpiredInfoFor
 * @returns {Array<object>} the same rows; auth-expired ones gain `authExpired: true`, `authExpiredReason`
 */
export function markAuthExpiredSessions(agents, authExpiredInfoFor) {
  return (Array.isArray(agents) ? agents : []).map((a) => {
    if (!a) return a;
    if (String(a?.state ?? '').toLowerCase() === 'done' || a?.selfReportedDone === true || a?.hung === true) return a;
    let info = null;
    try { info = authExpiredInfoFor(a); } catch { info = null; }
    if (!info || info.authExpired !== true) return a;
    return { ...a, authExpired: true, authExpiredReason: info.reason ?? null };
  });
}

/**
 * we:scripts/conveyor/reconcile-core.mjs#markIdleFinishedSessions — mark each listed session whose OWN
 * transcript shows its last assistant turn fully ENDED (no pending tool call) and has sat idle past a short
 * threshold, as `idleFinished: true`. Pure (the classification is injected via `idleFinishedInfoFor`); modeled
 * directly on {@link markAuthExpiredSessions} just above — a SEPARATE pre-pass over AGENT rows, run before
 * {@link assessLiveness}, never a change to that pinned function itself.
 *
 * WHY THIS EXISTS, SEPARATELY FROM EVERY AXIS ABOVE (#4075/xg7m2wq, live incident PR #2724, 2026-09-26).
 * `markSelfReportedDone` only fires once a dispatched agent's OWN brief tells it to report completion — and
 * `fix-agent-ci-brief.md` never did, for any outcome, until this same card fixed it (see
 * `../operations/completion-record.mjs#COMPLETION_KINDS`). `markHungSessions`/`markAuthExpiredSessions` cover
 * a stale transcript and an auth failure respectively, but neither is a general backstop for "the brief itself
 * forgot the report step" across every OTHER kind this file's other axes don't name at all
 * (`conveyor`/`prepare`/`prepare-decision`/`investigate`/a future kind not yet invented). This axis is that
 * general backstop: it needs no kind-specific schema entry and no brief cooperation at all — it just reads
 * whether the session's own last turn is genuinely over (see {@link
 * ../hung-session.mjs#classifyIdleFinished} for why a pending tool call is an absolute gate, never merely
 * extra grace, which is what makes a much shorter default threshold safe here).
 *
 * Run LAST, after every other axis, so a real self-report / hung / auth-expired verdict always wins first —
 * this is the least specific signal of the four and should never race a more specific one.
 * @param {Array<object>} agents - the `claude agents --json` rows (optionally already carrying `selfReportedDone`,
 *   `hung`, `authExpired` from the earlier passes, run first).
 * @param {(agent:object, nowMs:number, thresholdMs:number) => ({finished:boolean, reason?:string, ageMs?:number|null}|null)} idleFinishedInfoFor
 * @param {number} nowMs
 * @param {number} thresholdMs
 * @returns {Array<object>} the same rows; idle-finished ones gain `idleFinished: true`, `idleFinishedReason`
 */
export function markIdleFinishedSessions(agents, idleFinishedInfoFor, nowMs, thresholdMs) {
  return (Array.isArray(agents) ? agents : []).map((a) => {
    if (!a) return a;
    if (String(a?.state ?? '').toLowerCase() === 'done' || a?.selfReportedDone === true || a?.hung === true || a?.authExpired === true) return a;
    let info = null;
    try { info = idleFinishedInfoFor(a, nowMs, thresholdMs); } catch { info = null; }
    if (!info || info.finished !== true) return a;
    return { ...a, idleFinished: true, idleFinishedReason: info.reason ?? null };
  });
}

/**
 * we:scripts/conveyor/reconcile-core.mjs#releasedFixClaim — the PR's CURRENT released fix claim, or null.
 * Live case (PR #5492, 2026-10-20): the fixer posted `🔓 conveyor fix-end` at head b0be22ada, yet its pre-warmed
 * bg-spare process stayed alive for 2h, so review and fix dispatch both refused the PR as `live-process`.
 * Returns the latest `{ releasedAtMs, head, who }` plus per-session `releases` only when ALL hold
 * (fail closed on every doubt):
 *   - the latest trusted fix marker (begin or end) on the thread is a fix-END, so no claim is held now;
 *   - that end names a head sha, and it is the PR's CURRENT head (a release at an older head says nothing
 *     about work on this one);
 *   - every marker's `createdAt` is readable and ordering is unambiguous;
 *   - every marker names a non-blank identity (`**Who:**` for begin, release line for end).
 * Earlier releases at this head remain evidence for their own sessions, until that session claims again.
 * @param {object} pr
 * @returns {{releasedAtMs:number, index:number, head:string, who:string, releases:Array<{releasedAtMs:number, head:string, who:string}>}|null}
 */
export function releasedFixClaim(pr) {
  const head = String(pr?.headRefOid ?? '');
  if (!head) return null;
  const markers = (Array.isArray(pr?.comments) ? pr.comments : [])
    .flatMap((c, index) => isTrustedMarkerAuthor(c) && typeof c?.body === 'string'
      ? [{ c, index, body: c.body.trimStart(), at: Date.parse(c.createdAt) }] : [])
    .filter((m) => m.body.startsWith(FIX_BEGIN_MARKER) || m.body.startsWith(FIX_END_MARKER));
  if (!markers.length || markers.some((m) => !Number.isFinite(m.at))) return null;
  markers.sort((a, b) => a.at - b.at);
  const last = markers.at(-1);
  // Equal timestamps are ambiguous ordering: array order must never decide, so fail closed.
  if (markers.some((m, i) => i > 0 && markers[i - 1].at === m.at)) return null;
  if (!last.body.startsWith(FIX_END_MARKER)) return null; // a later fix-begin = claim held again
  const named = fixClaimReleaseHead(last.c.body);
  if (!named || !sameHeadSha(named, head)) return null;
  const who = /^`([^`\r\n]*)` released the fix claim\b/m.exec(last.body)?.[1];
  if (!who?.trim()) return null;
  const releasesBySession = new Map();
  for (const marker of markers) {
    const isEnd = marker.body.startsWith(FIX_END_MARKER);
    const identity = (isEnd
      ? /^`([^`\r\n]*)` released the fix claim\b/m
      : /^\*\*Who:\*\* `([^`\r\n]*)`/m).exec(marker.body)?.[1];
    if (!identity?.trim()) return null; // cannot safely attribute a later claim to a session
    releasesBySession.delete(identity); // a renewed claim or invalid release supersedes its earlier evidence
    const releaseHead = isEnd && fixClaimReleaseHead(marker.c.body);
    if (releaseHead && sameHeadSha(releaseHead, head)) {
      releasesBySession.set(identity, { releasedAtMs: marker.at, head, who: identity });
    }
  }
  return { releasedAtMs: last.at, index: last.index, head, who, releases: [...releasesBySession.values()] };
}

/** Match the strict producer sentence used by operator-send-backs.mjs; quoted heads grant nothing. */
function fixClaimReleaseHead(body) {
  const release = /^🔓 conveyor fix-end — fix claim released\r?\n\r?\n`([^`\r\n]+)` released the fix claim at `([a-f0-9]{7,40})`\.(?:[ \t]|\r?\n|$)/i.exec(body);
  return release?.[1].trim() ? release[2] : null;
}
export { fixClaimReleaseHead };

/**
 * we:scripts/conveyor/reconcile-core.mjs#isReleasedClaimSession — is this live-pid session provably the
 * finished one behind a RELEASED fix claim? True only when the claim was released at this head
 * ({@link releasedFixClaim}) AND its non-empty string `sessionId` exactly matches one release's `who`
 * AND the session started BEFORE that release (a session started later is new work)
 * AND it is not a reviewer (reviews hold no fix claim) AND it is not blocked on a permission prompt
 * (that stays its own, louder kind). Missing/mismatched identity or unreadable `startedAt` => false (still live).
 */
export function isReleasedClaimSession(agent, claimRelease) {
  if (!claimRelease || !Number.isFinite(claimRelease.releasedAtMs)) return false;
  if (!agent || agent.pidAlive !== true) return false; // only a PROBED-live pid is exempted; unknown stays liveness-unknown
  if (typeof agent.sessionId !== 'string' || !agent.sessionId) return false;
  if (agent.awaitingInfraCooloff === true) return false;
  if (isAwaitingPermission(agent) || agent.permissionBlocked === true) return false;
  if (/^review-/.test(String(agent.name ?? '')) || /^review-/.test(String(agent.sessionSlug ?? ''))) return false;
  const started = startedAtMs(agent.startedAt);
  const releases = Array.isArray(claimRelease.releases) ? claimRelease.releases : [claimRelease];
  return Number.isFinite(started) && releases.some((release) => release.who === agent.sessionId
    && Number.isFinite(release.releasedAtMs) && started < release.releasedAtMs);
}

/**
 * we:scripts/conveyor/reconcile-core.mjs#assessLiveness — the liveness verdict for ONE PR, over the sessions
 * bound to it. Pure, and it is refusal 4 in code.
 *
 * ORDER IS THE SAFETY PROPERTY, worst-first, and it is not the order that reads most naturally:
 *   1. `awaiting-permission` OUTRANKS a live pid. Those three sessions have live pids; reporting them as merely
 *      "busy" is how a 211-hour block stays invisible. The distinct kind is the whole point.
 *   2. `live-process` — a bound session with a probed-live pid. Something IS working this PR; do not pile on.
 *   3. `liveness-unknown` — bound, but the `pid` is absent (4 of 17 entries carry none) or was not probed.
 *      Absence of a field is never evidence of death, so this REFUSES. It does not read as idle. A session
 *      confirmed stuck by other means (the GH #77683 zombie bug — `claude stop`/`claude rm` fail or no-op) is
 *      cleared via `we:scripts/operations/clear-stuck-session.mjs`, never by hand-moving its job directory or
 *      re-deriving a second liveness check.
 *   4. Only when every bound session is probed DEAD (`pidAlive === false`) does this return `null`, meaning
 *      "nothing live here, the caller may dispatch".
 *
 * `transcriptMtimeMs` is not consulted anywhere in this function, ON PURPOSE. A transcript stops being written
 * when an agent finishes exactly as when it dies, so freshness cannot grant liveness and staleness cannot
 * withdraw it. It rides along as evidence only.
 *
 * A session reporting `state: 'done'` is filtered out BEFORE any of the four ranks above, regardless of
 * `pidAlive` (live-caught #xq7g45m, PR #2461, 2026-09-22): in this environment a finished background agent's OS
 * process is recycled into a warm bg-spare pool rather than exiting, so `pidAlive` stays `true` forever after
 * the actual work on this PR is long done — the pid didn't die, it was just handed to unrelated later work. A
 * raw pid probe is only a stand-in for a session that has NOT reported its own terminal state; once an agent
 * says `done`, that is authoritative and a live pid proves nothing about THIS PR anymore.
 *
 * The same holds for a session whose OWN completion record says done ({@link markSelfReportedDone} sets
 * `selfReportedDone`), even when the listing still reads `blocked` (xpb0zyq, live 2026-09-23).
 *
 * AND the same holds for a session {@link markHungSessions} has independently confirmed HUNG (`hung: true`) —
 * epic #3383 continuation, live 2026-09-24. This is a DIFFERENT fact from `transcriptMtimeMs` above: that field
 * is PR-level evidence this function is pinned to never consult; `hung` is a pre-computed AGENT-level verdict
 * from a separate detector (`we:scripts/conveyor/hung-session.mjs`) that this function trusts exactly the way
 * it already trusts `selfReportedDone` — as an upstream fact, not a raw timestamp it would otherwise have to
 * interpret itself. Excluding it here is what lets a `state: 'working'`-but-actually-dead session stop reading
 * as `live-process` and free its PR to be reconciled again.
 *
 * AND the same holds for a session {@link markAuthExpiredSessions} has independently confirmed hit the Claude
 * CLI's own auth-failure (`authExpired: true`) — live incident, night of 2026-09-25/26 ET. Same reasoning as
 * `hung` immediately above: an upstream, pre-computed AGENT-level fact from a separate detector
 * (`we:scripts/conveyor/hung-session.mjs#readClaudeAuthExpiredInfo`) this function trusts exactly the way it
 * already trusts `selfReportedDone`/`hung`. Excluding it here is the fix for the live incident's own reconcile
 * symptom: `reconcile-refused live-process … PR #2711` / `#2712` — these sessions had a LIVE pid (never
 * stopped promptly) and no self-report, so without this exclusion they read as `live-process` FOREVER, and the
 * fix-dispatch daemon never sent a fresh fixer even after the operator logged back in.
 *
 * `state === 'stopped'` is ALSO finished — live-caught 2026-09-25 (PR #2647/#2625, both `web-everything/web-everything`,
 * both stuck at an informative `review-status:review-stalled`/`reviewing` label with nothing live and nothing
 * retrying). Root cause, confirmed against a real `claude agents --json --all` listing off the running review
 * daemon's own checkout: `we:scripts/conveyor/session-reaper.mjs` calls `claude stop` on every `done`/`failed`/
 * hung session it reaps (its own `TERMINAL_REAP_STATES`/`ALREADY_STOPPED_STATES`), which flips that session's OWN
 * listed `state` to `'stopped'` — a state THIS function's `isFinished` never checked. `we:scripts/conveyor/
 * reconcile-pass.mjs#enrichAgents` OMITS `pidAlive` entirely once `pid` itself is no longer on the row (measured:
 * every `stopped`/`done` row in that same live listing carries no `pid` at all — only a currently-`working` row
 * does), so an unfiltered `stopped` row reaches rank 3 (`pidAlive !== false`) and returns `liveness-unknown` —
 * REFUSING a fresh dispatch for a PR whose bound session cannot possibly become live again. `bindAgents` binds
 * every historical session sharing a PR's `review-<pr>`/`fix-<pr>` name, live or not (no `startedAt` filter), so
 * ONE such stale `stopped` row is enough to freeze the PR even while every other bound row is cleanly `done`. A
 * `stopped` session, by session-reaper's own definition (`ALREADY_STOPPED_STATES`), never resumes and never
 * produces another `state` transition on its own — mirroring that finality here, the same way `done` already is,
 * is what frees the PR to be reconciled again rather than parking it at `liveness-unknown` forever.
 *
 * AND the same holds for a session {@link markIdleFinishedSessions} has independently confirmed idle past its
 * last-turn-ended threshold (`idleFinished: true`) — #4075/xg7m2wq, live incident PR #2724, 2026-09-26. Same
 * upstream-fact reasoning as `hung`/`authExpired` immediately above, and the general backstop for every kind
 * that has no self-report axis of its own at all (see that function's own doc).
 *
 * THE ONE EXCEPTION TO `state === 'stopped'` MEANING FINISHED (#4149, epic #3383/#4075): a row
 * {@link markSelfReportedDone} marked `awaitingInfraCooloff: true` is NOT finished, even though session-reaper
 * now stops that process immediately (see that function's own doc) and the listing may therefore already read
 * `'stopped'` here. The cool-off is a fact about the RECORD (a persistent outage should not be retried every
 * tick), never about whether an OS process is still around to babysit it — so this check is read FIRST, ahead
 * of the blanket `state === 'stopped'` clause below, the same "an upstream fact outranks a raw listing read"
 * precedent `selfReportedDone`/`hung` already established.
 * @param {Array<{agent:object, cwd:string, sha:string}>} bound
 * @returns {{kind:string, pid:number|null, cwd:string, sha:string, sessionId:string|null, why:string}|null}
 */
export function assessLiveness(bound, { claimRelease = null } = {}) {
  const isFinished = (agent) => {
    if (agent?.awaitingInfraCooloff === true) return false; // #4149 — the record's cool-off outranks `state`
    if (isReleasedClaimSession(agent, claimRelease)) return true;
    const state = String(agent?.state ?? '').toLowerCase();
    return state === 'done' || state === 'stopped' || agent?.selfReportedDone === true || agent?.hung === true
      || agent?.authExpired === true || agent?.idleFinished === true;
  };
  const list = (Array.isArray(bound) ? bound : []).filter((b) => !isFinished(b.agent));
  const ev = (b, kind, why) => ({
    kind,
    pid: Number.isInteger(b.agent?.pid) ? b.agent.pid : null,
    cwd: b.cwd,
    sha: b.sha,
    sessionId: b.agent?.sessionId ?? null,
    // xilx617 (epic #4075/#3383) — carried on EVERY verdict (not just `awaiting-permission`, which already set
    // its own copy below): `session-overrun` needs it for a `live-process` verdict too, and there is no reason
    // for the other two kinds not to carry it as well — it is EVIDENCE, the same "travels with the row" reason
    // `sha`/`cwd` already do.
    startedAt: b.agent?.startedAt ?? null,
    why,
  });

  for (const b of list) {
    if (isAwaitingPermission(b.agent)) {
      // #x9fbg1x — a MORE SPECIFIC reason, layered on top of the generic fifth state, when
      // `markBgIsolationStalls` (a separate pre-pass, mirroring `markHungSessions`) has already read this
      // session's OWN transcript and confirmed the block is Claude Code's own background-session
      // worktree-isolation guard ("Call EnterWorktree first…") rather than some other permission prompt. Never
      // changes `kind` (still `awaiting-permission` — the dispatch refusal is identical either way) or
      // `REFUSAL_KINDS`'s exhaustive set; purely an added, clearer `why`/`stallReason` for a human or the
      // health watch to act on precisely, rather than filing it under the same catch-all as every other
      // unanswerable prompt. See `we:scripts/conveyor/bg-isolation-stall.mjs` for the detector.
      const stalled = b.agent?.bgIsolationStall === true;
      return {
        ...ev(
          b,
          'awaiting-permission',
          stalled
            ? 'session is blocked on Claude Code\'s own background-session worktree-isolation guard ("Call EnterWorktree first…") — the dispatched session\'s lane clone already IS its isolation, so this is a product-fixable stall (bg-isolation-stall), not a genuine question for a human'
            : `session is blocked on "${String(b.agent.waitingFor)}" — a background agent has nobody to ask, so it will never advance on its own`,
        ),
        startedAt: b.agent?.startedAt ?? null,
        waitingFor: String(b.agent.waitingFor),
        ...(stalled ? { stallReason: 'bg-isolation-stall' } : {}),
      };
    }
  }
  for (const b of list) {
    if (b.agent?.pidAlive === true) {
      return ev(b, 'live-process', 'a bound session has a LIVE pid — something is already working this PR, however stale its transcript looks');
    }
  }
  for (const b of list) {
    if (b.agent?.pidAlive !== false) {
      return ev(b, 'liveness-unknown', 'a session is bound to this PR but its liveness could not be established (no `pid` on the listing, or the probe did not run) — absence of a field is not evidence of death');
    }
  }
  return null;
}

/**
 * The `refuse` a parallel-review caller injects into {@link dispatchReviewRow}: it FOLDS the review decision's
 * own refusal into the caller's existing refusal `row` as `reviewRefusal`, never a second row for the same PR
 * (PR #2783 review). ONE implementation for both callers (`owed-ci-rerun` and the `not-a-ci-break`
 * escalation — PR #2894 review): drops every key already on `withPhase` and the caller's own population
 * `markerKey` (it belongs on the dispatch row, not inside `reviewRefusal`), and tolerates a bare
 * `refuse(kind)` with no `extra`.
 * @param {object} row the caller's already-pushed refusal row
 * @param {object} withPhase
 * @param {string} markerKey e.g. `'owedCiRerun'`
 * @returns {(kind:string, extra?:object)=>void}
 */
export function foldReviewRefusalInto(row, withPhase, markerKey) {
  return (kind, extra) => {
    row.reviewRefusal = {
      kind,
      ...Object.fromEntries(Object.entries(extra ?? {}).filter(([k]) => !(k in withPhase) && k !== markerKey)),
    };
  };
}

/**
 * we:scripts/conveyor/reconcile-core.mjs#ACCEPT_LABEL_GRACE_MS — how long an accept verdict comment may sit on a
 * head WITHOUT its `review:accepted` label before this pass reads the label write as DROPPED rather than still in
 * flight (we:backlog/4352). `review-set-label.mjs` posts the comment FIRST on a first accept
 * (`review-label-provider.mjs#writeOrder`), so a tick can legitimately land in the seconds between the two writes;
 * a window this wide is far past any live review session's own finish-to-label gap (the #2588 race), yet short
 * enough that a budget-dropped label is recovered within the same half hour.
 */
export const ACCEPT_LABEL_GRACE_MS = 15 * 60_000;

/**
 * we:scripts/conveyor/reconcile-core.mjs#acceptLabelDropped — does this head's accept verdict comment exist while
 * the label it should have produced does NOT (we:backlog/4352)? Pure. Every `reviewed-sha` marker is stamped by
 * an ACCEPT-shaped verdict (`accepted`/`clear-human`/`restamp`), whose label is `review:accepted` — so a PR still
 * `review:pending` on that exact head, well past {@link ACCEPT_LABEL_GRACE_MS}, is the stuck shape: the comment
 * posted, the swap was refused (a GitHub budget block), and nothing else will ever re-run it.
 *
 * Deliberately `review:pending` ONLY. A `review:human` PR carrying an accept marker is either the #xconv1
 * "accepted, then escalated" shape (legitimate — the label moved AFTER the verdict) or a dropped `clear-human`
 * swap, which a re-dispatched review cannot repair anyway (only the human ceremony clears `review:human`).
 * FAILS CLOSED: no clock (`now` 0), no timestamp on the verdict comment, or a still-fresh comment all answer
 * `false`, keeping the original `already-reviewed-head` refusal.
 * @param {{labels:string[], comments:Array<object>, headSha:string, now:number, graceMs?:number}} o
 * @returns {boolean}
 */
export function acceptLabelDropped({ labels, comments, headSha, now, graceMs = ACCEPT_LABEL_GRACE_MS }) {
  const names = Array.isArray(labels) ? labels : [];
  if (!names.includes(REVIEW_LABELS.pending) || names.includes(REVIEW_LABELS.accepted) || names.includes(REVIEW_LABELS.human)) return false;
  if (!now) return false;
  const verdict = findAcceptVerdictComment(comments, headSha);
  const at = verdict?.createdAt ? Date.parse(verdict.createdAt) : NaN;
  return Number.isFinite(at) && now - at >= graceMs;
}

/**
 * xuxcsw6 — the human-parked referral hold gates EVERY review emission, not only {@link dispatchReviewRow}.
 * The two advisory-fix branches push `kind: 'review'` directly; a parked review posts no fresh advisory note,
 * so their "fix postdates the advisory" test stayed true and re-dispatched a full review each tick on an
 * unchanged head (live 2026-10-04, #3771). Wake-ups (new head, a ruling, a send-back) clear `pr.referralHold`.
 */
function refuseReferralHold({ pr, refuse, withPhase, extra = {} }) {
  if (!pr?.referralHold) return false;
  // stale-hold-resume — `review-referral-hold.mjs#decideReferralHoldAutoResolve` read every live-head finding as ruled.
  let auto = pr.referralHoldAutoResolve && pr.referralHoldAutoResolve.head === pr.headRefOid ? pr.referralHoldAutoResolve : null;
  if (auto?.outcome === 'resume') {
    // All card / not-real: no ruling is owed, so the pause is over and the PR moves to its next step. On a
    // `review:human` PR whose live head already has its advisory, that step is the human /review, never another panel
    // (the same-head guard still stands) and never an accept: refuse as the nothing-owed `already-reviewed-head`, which
    // is not an operator referral hold and posts no "waiting on your ruling" notice.
    // "Complete" = the live head carries its advisory: the human has what the /review reads. (A head whose one
    // finished review left no advisory was already resumed above, in planReconcile; a second such run stays paused.)
    const human = withPhase?.phase === 'needs-human' || (withPhase?.labels ?? []).includes(REVIEW_LABELS.human);
    const { advisoryIsCurrent } = advisoryHeadState(pr);
    if (human && advisoryIsCurrent) {
      refuse('already-reviewed-head', {
        ...withPhase, ...extra, headSha: pr.headRefOid, referralHoldAutoResolve: { ...auto, next: 'human-review' },
        why: `referral hold auto-resolved — ${auto.why}; this head's review already ran with those rulings and its advisory is current, so `
          + 'the next step is the human /review (`review:human` kept); no new panel on an unchanged head',
      });
      return true;
    }
    // Non-human resumes are cleared in planReconcile's pre-pass. Failed safety bounds arrive here as `stay`,
    // carrying that pre-pass's reason; never replace it with a blanket refusal to re-review non-human PRs.
    if (human) auto = { ...auto, outcome: 'stay', why: 'no advisory covers the live head' };
  }
  // A `stay` keeps the pause's own words (the daemon logs why it stayed, once per reason).
  const note = auto?.outcome === 'send-back' ? ` (auto-resolve: ${auto.why}; sending back to the fixer)` : '';
  refuse('review-referrals-pending', {
    ...withPhase, ...extra, referralHold: pr.referralHold, why: `${pr.referralHold.why}${note}`,
    ...(auto ? { referralHoldAutoResolve: auto } : {}),
  });
  return true;
}

/** Every review path respects a trusted human clearance of the exact, normalized head. */
function refuseHumanClearedHead({ pr, refuse, withPhase, extra = {} }) {
  const headSha = typeof pr?.headRefOid === 'string' ? pr.headRefOid.trim().toLowerCase() : '';
  if (!headSha || !headEverHumanCleared(pr.comments, headSha)) return false;
  refuse('already-reviewed-head', {
    ...withPhase, headSha, ...extra,
    why: 'this exact head already carries a human clearance — no further advisory review is owed',
  });
  return true;
}

/** Optional diagnostics only; callers retain their existing refusal and dispatch decisions. */
function earlyStartShadowFields(pr, requiredChecks) {
  return pr?.reviewTiming?.earlyStartShadow === true ? { earlyStartShadow: earlyStartShadow({
    headSha: pr.headRefOid, checks: pr.statusCheckRollup, requiredChecks, verifyGreen: pr.verifyGreen,
    care: pr.careLevel, lines: pr.diffLines, files: pr.diffFiles, kinds: pr.kinds, policy: pr.reviewTiming,
  }) } : {};
}

/**
 * The pre-review gates a review emission that does NOT go through {@link dispatchReviewRow} must still honour: a draft
 * PR, a scope-bloated diff and a human-cleared head are never reviewed. The direct
 * `kind: 'review'` branches (a past-cap grant, the advisory-fix cap's stale-advisory review, the addressed-advisory
 * review) call this next to {@link refuseReferralHold}, so none of them reviews what the main path would refuse.
 */
function refuseUnreviewable({ pr, requiredChecks, refuse, withPhase, extra = {} }) {
  if (pr?.isDraft) {
    refuse('draft', { ...withPhase, ...extra, ...earlyStartShadowFields(pr, requiredChecks), why: 'PR is still a draft — no independent review is dispatched until it is promoted to ready for review' });
    return true;
  }
  if (pr?.scopeBloat) {
    refuse('scope-bloat', { ...withPhase, ...extra, scopeBloat: pr.scopeBloat,
      why: `scope-bloat: ${pr.scopeBloat.why} — a fixer rebases it first, no review reads this diff` });
    return true;
  }
  return refuseHumanClearedHead({ pr, refuse, withPhase, extra });
}

/**
 * The advisory outcome the note's PRODUCER wrote, or null. we:scripts/operations/review-pr.mjs#renderAdvisoryNote puts
 * it at a fixed place: the outcome line, a blank line, `---`, a blank line, then the basis line at the validated footer
 * slot (we:scripts/conveyor/mechanical-round-cap.mjs#basisLineOf). The producer always writes that line (`none` when
 * it derived no outcome), and juror text sits above it, so a juror line — quoted, fenced, or a bare forged
 * `**Advisory outcome:**` line — is never this one. Pure.
 */
function advisoryOutcomeAtSlot(c) {
  const basis = basisLineOf(c);
  if (!basis) return null;
  const lines = String(c?.body ?? '').split('\n').map(l => (l.endsWith('\r') ? l.slice(0, -1) : l));
  const at = lines.lastIndexOf(basis.line);
  if (at < 4 || lines[at - 1] !== '' || lines[at - 2] !== '---' || lines[at - 3] !== '') return null;
  return /^\*\*Advisory outcome:\*\* `([a-z-]+)` — /.exec(lines[at - 4])?.[1] ?? null;
}

/** Only a trusted, unambiguous accept of the CURRENT head can lift an operator exit ruling. */
function isReviewAcceptComment(c, liveHead) {
  if (!isReviewVerdictComment(c) || !verdictJudged(c, liveHead)) return false;
  const lead = String(c?.body ?? '').trimStart();
  // Carrying an earlier acceptance consumes no review round and cannot lift a later operator ruling.
  if (lead.startsWith('📌 review — acceptance re-stamped')) return false;
  if (lead.startsWith(CONVERTED_ADVISORY_NOTE_MARKER)) return false;
  if (lead.startsWith(ADVISORY_NOTE_MARKER)) return advisoryOutcomeAtSlot(c) === ADVISORY_OUTCOMES.ACCEPT;
  // The shared head reader returns only the last head; the sole accept stamp must also judge the live head.
  const stamps = String(c?.body ?? '').split('\n').filter(body => verdictKind({ ...c, body }) === 'accept');
  if (stamps.length !== 1) return false;
  return verdictKind(c) === 'accept' && reviewedHeadsOf(c).length === 1
    && verdictJudged({ ...c, body: stamps[0] }, liveHead);
}

/** Head-local inputs for the joined-fix policy; prior and superseded verdicts cannot reopen findings. */
const isReviewerBinding = b => /^review-/.test(b.agent?.name ?? b.agent?.sessionSlug ?? '');
function timingFacts(pr, { agents = [], repo, requiredChecks = null, reviewDispatched = false } = {}) {
  const comments = Array.isArray(pr?.comments) ? pr.comments : [];
  const latest = comments.filter(c => isTrustedMarkerAuthor(c) && verdictJudged(c, pr.headRefOid)).at(-1);
  // Structure only: a bounce verdict, or an advisory note whose PRODUCER outcome line says `changes`. Text quoted inside
  // another verdict or written by a juror is never read. (Not the `advisory:changes` label: the label sweeps re-derive it
  // from the first outcome-shaped line, which a juror can forge.)
  const kind = latest ? verdictKind(latest) : null;
  const findings = kind === 'changes' || (kind === 'advisory' && advisoryOutcomeAtSlot(latest) === ADVISORY_OUTCOMES.CHANGES)
    ? [latest] : [];
  const reviewers = bindAgents(pr, agents, repo).filter(isReviewerBinding);
  const reviewCanFinish = reviewDispatched || Boolean(assessLiveness(reviewers));
  return fixReadiness({ headSha: pr.headRefOid, checks: pr.statusCheckRollup, findings,
    reviewPending: reviewCanFinish, requiredChecks });
}

/**
 * PURE: a review-hold advisory may skip the CI wait only when the strict start gate is satisfied except for the
 * held gates themselves (review-gate, or a merge-gate annotated as a review hold). Pending, skipped, neutral,
 * missing or wrong-head required checks all keep the strict refusal, exactly as on the reader path.
 * @param {{ pr: object, requiredChecks: string[] }} input PR row and required check names.
 * @returns {boolean} Whether CI may be waived for the review-hold advisory.
 * @example
 * reviewHoldCiWaivable({ pr, requiredChecks: ['review-gate', 'merge-gate'] });
 */
export function reviewHoldCiWaivable({ pr, requiredChecks }) {
  const ci = reviewStartGate({ headSha: pr?.headRefOid, requiredChecks, checks: pr?.statusCheckRollup, rowsHead: pr?.rowsHead, rowsComplete: pr?.rowsComplete === true && pr?.rowsHead === pr?.headRefOid, verifyGreen: pr?.verifyGreen, policy: pr?.reviewTiming });
  if (ci.allowed) return true;
  const rollup = Array.isArray(pr?.statusCheckRollup) ? pr.statusCheckRollup : [];
  const annotated = rollup.some(row => row?.name === 'merge-gate' && row.mergeGateReviewHold);
  return Array.isArray(ci.affected) && ci.affected.length > 0
    && ci.affected.every(row => FAILED_CHECK_CONCLUSIONS.includes(String(row.reason).toUpperCase())
      && (row.name === 'review-gate' || (row.name === 'merge-gate' && annotated)))
    && reviewHoldOnlyRed(rollup, requiredChecks, pr?.headRefOid);
}

/** A shared prerequisite for every review emission, including advisory review branches. */
function reviewChecksAllow({ pr, requiredChecks, refuse, withPhase, extra = {} }) {
  const ci = reviewStartGate({ headSha: pr?.headRefOid, requiredChecks, checks: pr?.statusCheckRollup, rowsHead: pr?.rowsHead, rowsComplete: pr?.rowsComplete === true && pr?.rowsHead === pr?.headRefOid, verifyGreen: pr?.verifyGreen, policy: pr.reviewTiming });
  // Excuse only failed conclusions, preserving missing-head, wrong-head and incomplete-evidence refusals.
  const onlyFailures = !ci.unknown && ci.reason !== 'rows-incomplete' && (ci.reason === 'ci-red' || (ci.affected.length > 0
    && ci.affected.every(row => FAILED_CHECK_CONCLUSIONS.includes(row.reason.toUpperCase()))));
  const allowed = ci.allowed || (onlyFailures && reviewHoldOnlyRed(pr?.statusCheckRollup, requiredChecks, pr?.headRefOid));
  if (!allowed) refuse('review-ci', {
    ...withPhase, ...extra, ci, ...earlyStartShadowFields(pr, requiredChecks),
    why: `${ci.reason}: ${ci.affected.map(row => `${row.name}=${row.reason}`).join(', ')}`,
  });
  return allowed;
}

// The shared resolver (card 8062): every round-cap reader goes through we:scripts/lib/round-cap.mjs.
export { resolveRoundCap };

function advisoryHeadState(pr) {
  const headSha = typeof pr?.headRefOid === 'string' ? pr.headRefOid.trim().toLowerCase() : '';
  const trustedComments = Array.isArray(pr?.comments) ? pr.comments.filter(isTrustedMarkerAuthor) : [];
  const latest = headSha ? latestAdvisory(trustedComments) : undefined;
  const advisoryIsCurrent = advisoryCoversHead(latest, headSha);
  // Card 273, #5157: only trusted verdict footers count as head coverage.
  const alreadyReviewed = Boolean(headSha) && (parseReviewedSha(trustedComments) === headSha
    || trustedComments.some(c => isReviewVerdictComment(c) && verdictJudged(c, headSha)));
  // A newer unpinned advisory also stops repeated reviews until a person rules.
  let lastHeaded = -1;
  let lastHeadless = -1;
  trustedComments.forEach((c, i) => {
    if (!String(c?.body ?? '').trimStart().startsWith(ADVISORY_NOTE_MARKER)) return;
    if (latestAdvisory([c]) || reviewedHeadsOf(c).length) lastHeaded = i; else lastHeadless = i;
  });
  const unpinnedAdvisory = lastHeadless > lastHeaded;
  return { headSha, latest, advisoryIsCurrent, alreadyReviewed, unpinnedAdvisory };
}

/**
 * A review:human head that moved only mechanically (a main merge / update-branch / drain bookkeeping / conveyor
 * recovery commit) owes one fresh advisory. Decided on the trusted advisory comment and the 40-hex live head:
 * `{ owed: true, head }` when a readable advisory exists, does not cover the head, and no verdict covers it either;
 * `{ unreadable: true }` when an advisory note exists but none is readable (no advisory dispatch);
 * repair and operator-ruling owners remain independent. Otherwise `{ owed: false }`.
 */
export function advisoryHeadMoveState(pr) {
  const { headSha, latest, advisoryIsCurrent, alreadyReviewed, unpinnedAdvisory } = advisoryHeadState(pr);
  if (!/^[0-9a-f]{40}$/.test(headSha)) return { owed: false };
  const trusted = (Array.isArray(pr?.comments) ? pr.comments : []).filter(isTrustedMarkerAuthor);
  const hasNote = trusted.some(c => String(c?.body ?? '').trimStart().startsWith(ADVISORY_NOTE_MARKER));
  const commits = Array.isArray(pr?.commits) ? pr.commits : [];
  const tip = commits.find(commit => String(commit?.oid ?? '').toLowerCase() === headSha);
  const mechanical = Boolean(tip) && String(tip.oid ?? '').toLowerCase() === headSha
    && (isMechanicalMergeCommit(tip) || isDrainBookkeepingCommit(tip) || /^Conveyor-[A-Za-z-]+:/m.test(String(tip.messageBody ?? '')));
  if (advisoryIsCurrent || alreadyReviewed || parseLatestHumanClearedSha(trusted) === headSha) return { owed: false };
  // Current-head coverage wins over unrelated unreadable history. Otherwise fail closed for this advisory.
  if (!latest) return hasNote && mechanical ? { owed: false, unreadable: true } : { owed: false };
  if (unpinnedAdvisory) return mechanical ? { owed: false, unreadable: true } : { owed: false };
  return mechanical ? { owed: true, head: headSha, latestHead: latest.head ?? null } : { owed: false };
}

/** Current-head chronology uses only that head; cross-head grants require readable, ordered history. */
function latestHeadReview(pr, { currentHeadOnly = false } = {}) {
  const reviews = (Array.isArray(pr?.comments) ? pr.comments : [])
    .map((c, index) => ({ c, index }))
    .filter(({ c }) => isTrustedMarkerAuthor(c) && (isReviewVerdictComment(c) || latestAdvisory([c])))
    // Operator send-backs are requests, not finished reviews of a head.
    .filter(({ c }) => !isOperatorAuthored(c) || !openOperatorSendBacks({ comments: [c] }).length)
    .map(({ c, index }) => ({ index, head: reviewedHeadsOf(c).at(-1) ?? latestAdvisory([c])?.head, at: Date.parse(c.createdAt) }));
  if (!reviews.length) return null;
  const current = reviews.filter(r => sameHeadSha(r.head, pr.headRefOid));
  if (currentHeadOnly) {
    // Unpinned history and other heads' clocks cannot hide a newer operator request on this head.
    if (current.some((r, i) => !Number.isFinite(r.at) || (i > 0 && r.at <= current[i - 1].at))) return null;
    return current.at(-1) ?? null;
  }
  if (reviews.some(r => !r.head || !Number.isFinite(r.at))) return null;
  // Coverage is independent of chronology: a skewed old-head review cannot reopen this head.
  if (current.length || reviews.some((r, i) => i > 0 && r.at <= reviews[i - 1].at)) return null;
  return reviews.at(-1);
}

/** A fresh operator request takes ownership even when this head already has its advisory. */
function operatorSendBackAfterReview(pr) {
  const review = latestHeadReview(pr, { currentHeadOnly: true });
  if (!review || !sameHeadSha(review.head, pr.headRefOid)) return null;
  const item = openOperatorSendBacks(pr).at(-1);
  if (!item?.body || !Number.isFinite(Date.parse(item.at)) || Date.parse(item.at) <= review.at
    || item.index <= review.index
    || (item.head && !sameHeadSha(item.head, pr.headRefOid))) return null;
  // Reuse the same one-shot consumption check as the existing send-back route, with the original ID type.
  if (!item.id || !operatorSendBackRearm(pr, { verdictId: pr.comments[item.index].id })) return null;
  // `item.body` is bounded for review prompts; the fixer needs every must-fix line.
  return { verdictId: item.id, login: item.login, body: item.fullBody };
}

/**
 * Common review decision. Allow the last fix its review at the cap; refuse only above it.
 * Preserve draft, reviewed-head and advisory conversion semantics;
 * require complete successful CI immediately before emitting a review. CI-rerun and escalation
 * callers fold this refusal into their existing row so their repair ownership remains visible.
 */
function dispatchReviewRow({
  pr, requiredChecks, withPhase, base, attempts, roundCap, refuse, refuseCapExhausted, dispatch, extra = {}, now = 0,
  advisoryReview = null, reviewAfterFix = null,
}) {
  if (refuseReferralHold({ pr, refuse, withPhase, extra })) return;
  // ── `scope-bloat` (card x29vm8a) — a diff that is mostly NOT this PR's own change is never reviewed (live 2026-10-08,
  // #4361: +3277/-96 across 44 files for a ~5 file change, a stale base carrying other lanes' work). The daemon first
  // tries the mechanical refresh onto main (one attempt per head, `pr.scopeBloat.refresh`); once that has been tried and
  // the diff is still bloated, or the bloat is not a stale base, the PR is held and routed to a fixer to rebase.
  if (!pr?.isDraft && pr?.scopeBloat) {
    const sb = pr.scopeBloat;
    const refreshPending = sb.stale && !sb.refresh;
    if (!refreshPending && attempts < roundCap) {
      dispatch.push({
        ...base, ...withPhase, kind: 'fix', mode: 'scope-bloat-rebase', findings: 1, attempts, cap: roundCap,
        scopeBloat: sb, ...extra,
        why: `scope-bloat: ${sb.why}${sb.refresh ? ` (the mechanical refresh answered \`${sb.refresh.action ?? 'none'}\`)` : ''} — a fixer rebases it, no review reads this diff`,
      });
    } else {
      refuse('scope-bloat', {
        ...withPhase, ...extra, scopeBloat: sb,
        why: refreshPending
          ? `scope-bloat: ${sb.why} — the mechanical refresh onto main is tried first`
          : `scope-bloat: ${sb.why} — the fix rounds for this PR are spent, so a person must take it`,
      });
    }
    return;
  }
  // ── `draft` (draft-first PRs, operator-approved 2026-09-27) — checked FIRST, ahead of every other refusal
  // in this function, including `already-reviewed-head`: a draft PR is never owed a review no matter what its
  // `review:*` label or its comment thread says, because GitHub itself will not surface it for review and
  // this pass's whole review-dispatch mechanism exists to fill that surface, not to pre-empt it. This closes
  // the measured incident that motivated the feature: `--park` used to apply the review label the instant the
  // PR opened, before its OWN first CI run had even finished (6 of 26 PRs, one night) — the review daemon
  // read the label alone and dispatched anyway. `promote-draft` (see `DISPATCH_KINDS`) is the only path back
  // out of this refusal: once the PR's required checks are all green, `gh pr ready` un-drafts it and the very
  // next tick reaches this function with `pr.isDraft` false, same as any other PR.
  if (pr?.isDraft) {
    refuse('draft', {
      ...withPhase, ...extra,
      why: 'PR is still a draft — no independent review is dispatched until it is promoted to ready for '
        + 'review, which happens once its required checks are all green (draft-first PRs)',
    });
    return;
  }
  // ── `already-reviewed-head` (#2588) — see {@link planReconcile}'s note ahead of its call for the full incident.
  // Raw-SHA comparison only, as it always was. A mechanically-REBASED accepted PR cannot reach this function
  // with a stale marker: an accept moves the label to `review:accepted`, which the OWED table never owes a review
  // (phase `queued`) and the ci-red-parallel caller never calls this for (it is gated on `review:pending`) —
  // defended by the "accepted contribution awaiting its mechanical rebase's CI" test in reconcile-core.test.mjs.
  //
  // we:backlog/4352 — the marker alone OVER-TRUSTED "review is done": an accept whose `review:accepted` swap a
  // GitHub budget block refused leaves the comment (it posts first) on a still-`review:pending` head, and this
  // refusal then held it there forever — nothing else re-runs `review-set-label.mjs` for it. So the refusal now
  // also requires the live label to agree with the verdict; a head whose label disagrees past the grace window
  // ({@link acceptLabelDropped}) falls through to the ordinary review dispatch below — the existing re-run path,
  // whose verdict run re-applies the label — carrying `relabelOwed: true` so the report names why.
  const headSha = typeof pr?.headRefOid === 'string' ? pr.headRefOid.trim().toLowerCase() : '';
  const reviewedSha = headSha ? parseReviewedSha(pr?.comments) : null;
  if (refuseHumanClearedHead({ pr, refuse, withPhase, extra: { reviewedSha, ...extra } })) return;
  const relabelOwed = !!(headSha && reviewedSha && reviewedSha === headSha)
    && acceptLabelDropped({ labels: withPhase?.labels, comments: pr?.comments, headSha, now });
  if (relabelOwed) extra = { ...extra, relabelOwed: true };
  if (headSha && reviewedSha && reviewedSha === headSha && !relabelOwed) {
    // #xconv1 (web-everything/web-everything#2766/#2767 unblock, epic #3383/#4075) — a `needs-human` PR in this
    // EXACT shape (accepted, then escalated — never a fresh push, or `reviewedSha` would no longer equal
    // `headSha`) is NOT the #2588 risk this refusal exists for: `review-pr.mjs`'s own `confirm` step
    // already refuses a second ACCEPT on a `review:human` PR (we:skills-src/review/SKILL.md, "A
    // `review:human` PR is never agent-cleared"), so dispatching here can never land the contradicting
    // verdict #2588 lived. What IS owed is CONVERTING the superseded verdict into the standing advisory
    // note plus one targeted check on the escalation's own reason — never re-running the whole panel.
    // Checked ONLY for `needs-human`: a `needs-review` PR in this shape is the genuine #2588 race (no
    // escalation ever posted there — the label would have moved off `needs-review` the moment
    // `review:accepted` landed), so it keeps the ORIGINAL, unconditional refusal below.
    const conversion = withPhase?.phase === 'needs-human'
      ? planConvertSupersededVerdict({ headSha, reviewedSha, comments: pr?.comments })
      : { convert: false };
    if (conversion.convert) {
      // A targeted-check agent is a review emission too, so a required `review-gate` conflict still refuses it
      // (the early planner refusal no longer reaches a `needs-human` PR). Other required-check states are
      // deliberately NOT applied here: converting a superseded verdict never waited on CI (#xconv1).
      const convertCi = reviewCiGate({ headSha: pr?.headRefOid, requiredChecks, checks: pr?.statusCheckRollup, rowsHead: pr?.rowsHead, rowsComplete: pr?.rowsComplete === true });
      if (convertCi.unknown || convertCi.reason === 'required-review-gate-conflict') {
        refuse('review-ci', {
          ...withPhase, ...extra, ci: convertCi,
          why: `${convertCi.reason}: ${convertCi.affected.map(row => `${row.name}=${row.reason}`).join(', ')}`,
        });
        return;
      }
      dispatch.push({
        ...base, ...withPhase, kind: 'convert-advisory', headSha, reviewedSha, ...extra,
        acceptComment: conversion.acceptComment, escalation: conversion.escalation,
        targetedCheckQuestion: targetedCheckQuestion(conversion.escalation),
        why: `this head (\`${headSha}\`) already completed an independent jury review, superseded by a ` +
          `later ${conversion.escalation.kind} escalation, not by any defect the panel found — convert ` +
          'that verdict into the standing advisory note (plus one targeted check on the escalation ' +
          'reason) instead of re-running the whole panel (#xconv1)',
      });
      return;
    }
    // live #5323 — the drain re-stamped acceptance after a content-preserving rebase, but the
    // advisory still covers the old head. A `needs-human` PR is owed one advisory on the live head:
    // review-pr INVARIANT 2 never accepts a `review:human` PR, so the #2588 contradicting-verdict
    // risk does not apply. Fall through to the ordinary review gates; needs-review keeps the refusal.
    const { advisoryIsCurrent, unpinnedAdvisory } = advisoryHeadState(pr);
    if (withPhase?.phase === 'needs-human' && !advisoryIsCurrent && !unpinnedAdvisory) {
      extra = { ...extra, advisoryOwed: true };
    } else {
      refuse('already-reviewed-head', {
        ...withPhase, headSha, reviewedSha, ...extra,
        why: `this exact head (\`${headSha}\`) already carries a \`reviewed-sha\` accept marker from a prior` +
          ' review — dispatching another review for a commit nobody has touched since risks a second,' +
          ' contradicting verdict landing on it (#2588)',
      });
      return;
    }
  }
  // ── R365 fix 4 (`review-churn.mjs`): a same-tree twin of an accepted head is only RECORDED (`churnShadow`, never enforced: no accept carry exists
  // here), and a PR with `maxLoopsPerPr` reviews of distinct heads raises a needs-you note. Shadow by default:
  // the decision rides on the row as `churnShadow` and nothing changes. A changed tree is always reviewed.
  // The same-tree skip never applies to an owed advisory / relabel / human-handoff review (those are not re-reviews of content).
  const churnRaw = decideReviewChurn(pr);
  const churn = churnRaw?.kind === 'same-tree' && (withPhase?.phase === 'needs-human' || extra.advisoryOwed || extra.relabelOwed || advisoryReview) ? null : churnRaw;
  if (churn?.mode === 'shadow') extra = { ...extra, churnShadow: churn };
  // The loop cap never skips a review of changed code: the review still runs, and the row carries `churnCap` so a
  // needs-you note tells a person the fix/review ping-pong is not converging (added to `notes` at the end of the plan).
  if (churn?.mode === 'on' && churn.kind === 'loop-cap') extra = { ...extra, churnCap: churn };
  // ── gate-held advisory (live #4764) — an advisory review is not a repair round, so it skips the findings/cap
  // accounting below, but it passes every gate ABOVE (referral hold, scope-bloat, draft, already-reviewed-head) and
  // the CI gate: it is this function's review, never a second hand-rolled copy of it.
  if (advisoryReview || reviewAfterFix) {
    if ((advisoryReview?.ciWaived !== true || pr.reviewTiming?.startAfter !== 'ci-green') && !reviewChecksAllow({ pr, requiredChecks, refuse, withPhase, extra })) return;
    dispatch.push({
      ...base, ...withPhase, kind: 'review', findings: countFindings(pr?.comments), ...extra,
      ...(advisoryReview ? { advisoryReview: { head: advisoryReview.head, reason: advisoryReview.reason,
        ...(advisoryReview.ciWaived === true ? { ciWaived: true } : {}) } } : {}),
      why: advisoryReview?.why ?? reviewAfterFix,
    });
    return;
  }
  // ── `no-findings` — refuse it (a fixer would invent work), but a review is still owed unless the review
  // count exceeds the cap: the last allowed fix is always owed its final review.
  const finalReview = attempts >= roundCap;
  // Card xx0055i — a takeover is a round BEYOND the cap: its re-arm comment lands one past the count it launched at (cap+1
  // when it launched at the cap, more when the count was already above it), and that last fix is owed its review exactly
  // like the last ordinary one. `takeoverReviewCap` measures from the launch count each trusted, un-voided takeover marker
  // records; the fix path still refuses another fixer past the cap.
  const reviewCap = takeoverReviewCap(pr?.comments, roundCap);
  const finalWhy = finalReview
    ? ' — final review of the last allowed fix; if it returns changes the fix path escalates' : '';
  const findings = countFindings(pr?.comments);
  if (findings === 0) {
    refuse('no-findings', {
      ...withPhase, findings: 0, comments: Array.isArray(pr?.comments) ? pr.comments.length : 0, ...extra,
      why: 'no reviewer finding on this PR — a fix agent would invent work. A review, not a fix, is what an unreviewed PR is owed.',
    });
    if (attempts > reviewCap) {
      refuseCapExhausted({
        ...withPhase, attempts, cap: roundCap, findings: 0, capKind: 'review', ...extra,
        why: `no reviewer finding has ever landed on this PR, but its own durable attempt count is ${attempts}` +
          ` against a cap of ${roundCap} — a review keeps being dispatched with nothing to show for it, and a` +
          ' person must take it',
      });
    } else {
      if (!reviewChecksAllow({ pr, requiredChecks, refuse, withPhase, extra })) return;
      dispatch.push({
        ...base, ...withPhase, kind: 'review', findings: 0, attempts, ...extra, ...(finalReview ? { finalReview: true } : {}),
        why: `parked for an independent review and no finding has been raised yet — a review is owed` +
          ` (#3279 runs it); ${attempts} of ${roundCap} attempts are spent` + finalWhy,
      });
    }
    return;
  }
  // ── allow review at the shared cap; the fix path refuses another fixer at that cap.
  if (attempts > reviewCap) {
    refuseCapExhausted({
      ...withPhase, attempts, cap: roundCap, capKind: 'review', ...extra,
      why: `the PR's own durable attempt count is ${attempts} against a cap of ${roundCap} — auto-repair is exhausted here and a person must take it`,
    });
    return;
  }
  if (!reviewChecksAllow({ pr, requiredChecks, refuse, withPhase, extra })) return;
  dispatch.push({
    ...base, ...withPhase, kind: 'review', findings, attempts, ...extra, ...(finalReview ? { finalReview: true } : {}),
    why: `parked for an independent review with ${findings} finding(s) on the thread and nothing live working it` + finalWhy,
  });
}

/** `fix.operatorRulingExtraRounds` — how many directed repair rounds one operator ruling grants past the round cap. */
export const OPERATOR_RULING_EXTRA_ROUNDS_SETTING = 'operatorRulingExtraRounds';
export const OPERATOR_RULING_EXTRA_ROUNDS_ENV = 'WE_FIX_OPERATOR_RULING_EXTRA_ROUNDS';
export const OPERATOR_RULING_EXTRA_ROUNDS_STANDARD_DEFAULT = 1;
/** A rounds value: an integer 0..99 (a number, or a digit string). `null` when invalid (`[2]`, `""`, `1.5`, `-1`, `off`). */
const asRounds = (v) => {
  if (typeof v === 'number') return Number.isInteger(v) && v >= 0 && v <= 99 ? v : null;
  return typeof v === 'string' && /^\d{1,2}$/.test(v.trim()) ? Number(v.trim()) : null;
};

/**
 * PURE: the policy cascade for `fix.operatorRulingExtraRounds` — standard default → platform preference → tool override
 * (`we:scripts/settings/fix.json`) → env. Both file layers are the parsed JSON documents, whose settings live under
 * their `fix` key (like every other `fix.*` setting; see `takeover-budget.mjs#resolveTakeoverBudget`). It fails
 * CLOSED, like that sibling: the highest layer that is PRESENT (a non-blank env var, or a key that is not null in a
 * file's `fix` object) decides, and a present value that is not a valid count turns the grant off (value 0, source
 * `<layer>-invalid`) instead of falling through to the standard 1, so a typo meant to stop it never starts a session.
 * @returns {{value:number, source:'standard'|'platform'|'repo'|'env'|'platform-invalid'|'repo-invalid'|'env-invalid'}}
 */
export function resolveOperatorRulingExtraRounds({ env = {}, platform = null, repo = null } = {}) {
  const present = (v) => v !== undefined && v !== null;
  const envRaw = env?.[OPERATOR_RULING_EXTRA_ROUNDS_ENV];
  const layers = [
    ['env', typeof envRaw === 'string' && envRaw.trim() === '' ? undefined : envRaw],
    ['repo', repo?.fix?.[OPERATOR_RULING_EXTRA_ROUNDS_SETTING]],
    ['platform', platform?.fix?.[OPERATOR_RULING_EXTRA_ROUNDS_SETTING]],
  ];
  for (const [source, raw] of layers) {
    if (!present(raw)) continue;
    const v = asRounds(raw);
    return v === null ? { value: 0, source: `${source}-invalid` } : { value: v, source };
  }
  return { value: OPERATOR_RULING_EXTRA_ROUNDS_STANDARD_DEFAULT, source: 'standard' };
}

/** `fix.roundExtensionAnchor`: grant-time counters by default; off retains additive caps. */
export function resolveRoundExtensionAnchor({ env = {}, platform = null, repo = null } = {}) {
  const envRaw = env?.WE_FIX_ROUND_EXTENSION_ANCHOR;
  for (const [source, raw] of [
    ['env', typeof envRaw === 'string' && !envRaw.trim() ? undefined : envRaw],
    ['repo', repo?.fix?.roundExtensionAnchor], ['platform', platform?.fix?.roundExtensionAnchor],
  ]) {
    if (raw === undefined || raw === null) continue;
    return ['grant', 'off'].includes(raw) ? { value: raw, source } : { value: 'off', source: `${source}-invalid` };
  }
  return { value: 'grant', source: 'standard' };
}

/** Shared fix/review counter. A sliced thread deliberately omits the unsliceable durableCounts fallback. */
function sharedRoundAttempts(pr, { durableCount = 0, mechanicalRoundsCountTowardCap = false,
  realFixRounds = countRealFixRounds(pr), operatorBudget = operatorFixBudget(pr?.comments, 0) } = {}) {
  return Math.max(
    realFixRounds.ok ? realFixRounds.real : Number(durableCount) || 0,
    operatorBudget?.attempts ?? 0,
    realFixRounds.ok ? realFixRounds.real : countRearmComments(pr?.comments),
    countAdvisoryComments(pr?.comments),
  ) + (mechanicalRoundsCountTowardCap ? countConflictFixComments(pr?.comments) : 0);
}

/** A latest open send-back buys a bounded repair opportunity, even after the ordinary cap. */
export function operatorSendBackRound(pr, { allowance = OPERATOR_RULING_EXTRA_ROUNDS_STANDARD_DEFAULT,
  defaultBranch = 'main' } = {}) {
  if (!Number.isInteger(allowance) || allowance <= 0 || threadMayBeTruncated(pr)) return null;
  // Match the takeover gate: a reviewed head with no open defect is waiting on its own gate,
  // not another repair. Leave cap handling to supply the owed advisory or operator handoff.
  const defects = openDefects(pr?.comments, pr?.headRefOid ?? null);
  if (defects?.count === 0 && gateHoldReason(pr, { defaultBranch })) return null;
  const latest = openOperatorSendBacks(pr).at(-1);
  if (!latest) return null;
  const used = pr.comments.slice(latest.index + 1).filter(c => isTrustedMarkerAuthor(c)
    && String(c?.body ?? '').trimStart().startsWith('🔓 conveyor fix-end')).length;
  return used < allowance ? { sendBackId: latest.id, used, allowance } : null;
}

/**
 * PURE: the directed repair round an operator ruling grants on the blocked-findings round cap (live: PR #4631
 * @f0f4943fb, 2026-10-10 — the operator ruled every open finding `block` WITH A DIRECTION on the current head, and
 * the cap still sent it back to "a person must take it over", so nothing could act on the direction).
 *
 * Granted only when EVERY block-ruled referral on this head is covered by a trusted operator `block` ruling recorded
 * for this exact head (an `auto-policy` block is not the operator). The grant is bound to the ruling: takeover
 * markers posted on this head after the latest covering ruling count against `allowance`, so the same ruling never
 * grants a second round (a voided marker — the launch provably never started — does not count). A new head is not
 * covered by a ruling on the old one, so a finding that comes back goes to the operator again.
 * @returns {{ok:true, head:string, rulingAt:string, used:number, allowance:number, rulings:Array<object>}|{ok:false, reason:string}}
 */
export function operatorRulingRound(pr, { allowance = OPERATOR_RULING_EXTRA_ROUNDS_STANDARD_DEFAULT } = {}) {
  const head = String(pr?.headRefOid ?? '');
  const blocked = Array.isArray(pr?.blockRuledReferrals) ? pr.blockRuledReferrals : [];
  if (!/^[a-f0-9]{40}$/.test(head) || !blocked.length) return { ok: false, reason: 'no-blocked-findings' };
  if (!(Number.isInteger(allowance) && allowance > 0)) return { ok: false, reason: 'setting-zero' };
  const comments = Array.isArray(pr?.comments) ? pr.comments : [];
  // A cut list (exactly the list cap) may hide a later withdrawal or takeover marker: it grants nothing. The same
  // check guards every past-cap grant (`takeover-budget.mjs#threadMayBeTruncated`).
  if (threadMayBeTruncated(pr)) return { ok: false, reason: 'thread-truncated' };
  const rulings = decidingOperatorBlocks(pr, head, blocked);
  if (!rulings) return { ok: false, reason: 'not-covered' };
  const stamp = (r) => Date.parse(r.createdAt ?? r.at);
  const rulingAtMs = Math.max(...rulings.map(stamp).filter(Number.isFinite));
  if (!Number.isFinite(rulingAtMs)) return { ok: false, reason: 'not-covered' };
  const used = takeoverMarkers(comments).filter((m) => sameHeadSha(m.head, head) && Date.parse(m.at ?? '') > rulingAtMs).length;
  if (used >= allowance) return { ok: false, reason: 'ruling-round-spent', used, allowance };
  return { ok: true, head, rulingAt: new Date(rulingAtMs).toISOString(), used, allowance, rulings };
}

/**
 * PURE: the operator `block` ruling that DECIDES each blocked finding on `head`, in every review run that holds it, or
 * null when any is not decided that way. Read with the same per-record state the acceptance gate uses
 * ({@link referralRecordState}), so an operator ruling counts only while it is the latest operator word on that exact
 * (head, run, finding): a later operator `not-real` withdraws it, and a block on run-4 never covers run-5's block of
 * the same finding, which only the reviewer ruled (red-team break on head 26eff6d2a). A run that still holds the
 * finding pending also answers null (fail closed). An `auto-policy` block is not the operator.
 */
function decidingOperatorBlocks(pr, head, blocked) {
  const comments = Array.isArray(pr?.comments) ? pr.comments : [];
  const operatorRulings = [];
  for (const c of comments) {
    for (const r of readOperatorRulings([c], { head }).rulings) operatorRulings.push({ ...r, createdAt: c.createdAt ?? null });
  }
  const records = readReferralRecords(comments, { head }).records.filter((r) => r.head === head);
  const context = { head, body: typeof pr?.body === 'string' ? pr.body : '', createdAt: pr?.createdAt, operatorRulings, records };
  const states = new Map(records.map((r) => [r, referralRecordState(r, context)]));
  const deciding = [];
  for (const b of blocked) {
    const runs = records.filter((r) => activeReferrals(r).some((f) => f.key === b.key));
    let held = false;
    for (const r of runs) {
      const state = states.get(r);
      if (state.pending.includes(b.key)) return null;
      if (!state.blocked.includes(b.key)) continue;
      const decided = state.rulings.filter((x) => x.key === b.key);
      const op = decided.length === 1 ? decided[0] : null;
      if (!op?.operator || op.result !== 'block' || op.head !== head || op.runId !== r.runId
        || String(op.actor).toLowerCase() === AUTO_POLICY_ACTOR) return null;
      deciding.push(op);
      held = true;
    }
    if (!held) return null;
  }
  return deciding;
}

/** The operator's direction(s), verbatim, as the fix brief's operator-answer section reads them. */
function operatorRulingAnswer(rulings) {
  const reasons = [...new Set(rulings.map((r) => r.reason))];
  const last = rulings.at(-1);
  return { actor: last.actor, channel: last.channel, at: last.at, reason: reasons.join('\n\n') };
}

// A canonical operator verdict is itself the durable grant. Anchor the allowance to
// the counters BEFORE that comment, never to the counters on the current tick.
// GitHub author metadata is required: copied attribution in an agent comment grants nothing.
function operatorFixBudget(comments, roundCap) {
  const thread = Array.isArray(comments) ? comments : [];
  for (let i = thread.length - 1; i >= 0; i--) {
    const c = thread[i];
    if (!isOperatorAuthored(c) || !c.id || typeof c.body !== 'string'
      || !Number.isFinite(Date.parse(c.createdAt))) continue;
    const login = c.author.login;
    const prefix = `🔁 review — changes requested\n\nRecorded by ${login}`;
    if (!c.body?.startsWith(prefix + '.') && !c.body?.startsWith(prefix + ' via ')) continue;
    const before = thread.slice(0, i);
    const baseline = Math.max(countRearmComments(before), countAdvisoryComments(before));
    const after = thread.slice(i + 1);
    const spent = Math.max(countRearmComments(after), countAdvisoryComments(after));
    return { verdictId: c.id, cap: Math.max(roundCap, baseline + 2), attempts: baseline + spent };
  }
  return null;
}

/**
 * #101 — the operator's own must-fix text out of a canonical send-back comment (`review-set-label --to=changes`).
 * Returns the body that follows the heading + "Recorded by <login>" line, markers stripped, or '' when the
 * send-back carried no body. Authentication is NOT done here: the caller got the comment from
 * {@link operatorFixBudget}, which already required an operator-authored login.
 */
function operatorSendBackBody(commentBody) {
  const parts = String(commentBody ?? '').split(/\n\n/);
  // Preserve a separator so removing metadata cannot assemble a new HTML comment.
  return parts.slice(2).join('\n\n').replace(/<!--[\s\S]*?-->/g, ' ').trim();
}

/**
 * #101 — an operator-authored send-back with a body re-arms a red-CI PR ONCE: a FIX, never a ci-heal, with the body
 * as the must-fix brief. One-shot = no repair round (rearm or advisory comment) has been recorded since it; the
 * grant counts against the operator budget's round cap. Null when there is no such send-back.
 */
function operatorSendBackRearm(pr, operatorBudget) {
  if (!operatorBudget) return null;
  const comments = Array.isArray(pr?.comments) ? pr.comments : [];
  const c = comments.find((x) => x?.id === operatorBudget.verdictId);
  if (!c) return null;
  const labels = (Array.isArray(pr?.labels) ? pr.labels : []).map((l) => (typeof l === 'string' ? l : l?.name));
  if (labels.includes('review:accepted')) return null; // a later accept supersedes the send-back
  const after = comments.slice(comments.indexOf(c) + 1);
  if (Math.max(countRearmComments(after), countAdvisoryComments(after)) > 0) return null;
  const body = operatorSendBackBody(c.body);
  if (!body) return null;
  return { verdictId: c.id, login: c.author.login, body };
}

/** True while any check on the head is not COMPLETED, or when the rollup is known to be incomplete (a refused or
 *  truncated hydration, `rollupIncomplete`) so a live run past the page limit cannot be seen. GitHub rejects (HTTP 422) a re-run of a workflow that is still
 *  running, and the executor counts that rejection against the head's retry budget — so every mechanical re-run
 *  branch (`owed-ci-rerun`, `stale-ci-rerun`) must hold while this is true, never dispatch. Case-insensitive. */
const EXTERNAL_CHECK_APPS = loadExternalCheckApps();
const liveCheckNames = (pr, { requiredChecks, now = 0, externalCheckApps = EXTERNAL_CHECK_APPS } = {}) => {
  if (pr?.rollupIncomplete === true) return ['<rollup incomplete>'];
  const rollup = pr?.statusCheckRollup ?? [];
  const required = Array.isArray(requiredChecks) && requiredChecks.length ? new Set(requiredChecks) : null;
  // GitHub rejects a re-run only while a run of the SAME workflow is live, so an auxiliary check (red-team,
  // review-gate, CodeQL) that is not required and runs in a different named workflow never defers it.
  const workflows = new Set(rollup.filter(c => c && required?.has(c.name) && c.workflowName).map(c => c.workflowName));
  // Proof must cover EVERY required check on the head (one workflow-less required check leaves the retried run unknown),
  // and a live check linking to the same run as any required check is part of that run, whatever workflow it names.
  const requiredRows = rollup.filter(c => c && required?.has(c.name));
  // EVERY configured required check must be in the rollup and name its workflow; a missing one leaves the proof incomplete.
  const proven = workflows.size > 0 && !!required && [...required].every(n => { const rows = requiredRows.filter(c => c.name === n); return rows.length > 0 && rows.every(c => c.workflowName); });
  const runOf = (c) => /\/actions\/runs\/(\d+)/.exec(String(c?.detailsUrl ?? c?.targetUrl ?? ''))?.[1];
  const requiredRuns = new Set(requiredRows.map(runOf).filter(Boolean));
  return rollup.filter(c => {
    if (!c) return false;
    const live = c.status ? String(c.status).toUpperCase() !== 'COMPLETED'
      // No `status`: a CheckRun that lost it is unknown (fail closed); a commit status is live while PENDING/EXPECTED.
      : c.__typename === 'CheckRun' || ['PENDING', 'EXPECTED'].includes(String(c.state ?? '').toUpperCase());
    if (!live) return false;
    // Fail closed unless the required workflow is PROVEN (some required check names it) and this check names another.
    if (!(required && c.status && !required.has(c.name) && proven)) return true;
    if (runOf(c) && requiredRuns.has(runOf(c))) return true;
    // A check naming a different workflow is not a live run of ours. A check with NO workflow (an app/API check such as
    // red-team) is external only when its check-suite app (id or slug) is the configured poster of that exact check
    // name (fix.externalCheckApps). A name or link alone, or missing app metadata, keeps the hold.
    if (c.workflowName) return workflows.has(c.workflowName);
    return !isExternalAppCheck(c, externalCheckApps);
  }).map(c => String(c.name ?? c.context ?? '?'));
};
const hasLiveCheck = (pr, opts) => liveCheckNames(pr, opts).length > 0;
const liveWhy = (pr, opts) => ` (live: ${liveCheckNames(pr, opts).slice(0, 5).join(', ')})`;

/**
 * we:scripts/conveyor/reconcile-core.mjs#planReconcile — THE PASS. Given every open PR, every live session, and
 * the durable per-PR attempt counts, return what to dispatch and every refusal with the fact it turned on. Pure,
 * total, and keyed by PR number throughout.
 *
 * EVERY PR YIELDS EXACTLY ONE ROW — a dispatch or a refusal, never neither. Silence is the defect this pass
 * exists to remove, so it is not allowed to reappear in this pass's own output.
 *
 * THE ORDER OF THE CHECKS, and why each sits where it does:
 *   1. `stood-down` FIRST, because a current-head hold is terminal. Nothing that follows can revive that head.
 *   2. LIVENESS SECOND. If something is already working this PR, no further question is worth asking — and
 *      asking anyway is how two agents end up in one lane.
 *   3. PHASE, borrowed from `classifyPr`. What is owed, and by whom.
 *   4. FINDINGS, before the cap: a PR with nothing to fix gets a review or nothing, never a fixer, whatever its
 *      attempt count says.
 *   5. THE CAP, from the PR and only from the PR.
 *
 * @param {object} o
 * @param {Array<object>} [o.prs] - open PRs as `gh pr list --json number,headRefName,headRefOid,baseRefName,
 *   labels,statusCheckRollup,mergeStateStatus,comments` returns them, each optionally carrying `transcriptMtimeMs`
 *   (EVIDENCE ONLY — no decision reads it). `baseRefName` is what the STACKED-BASE CONFLICT branch keys on
 *   (#3383); its absence just means every `conflicted` PR falls through to the pre-#3383 `owed-elsewhere` path.
 *   `alreadyLandedInMain` (optional, `{carrierPr:(number|null)}`) is the ALREADY-LANDED verdict (live incident
 *   PR #2752) computed by the IO shell's per-file blob-identity check against `main`'s own history; its absence
 *   means every PR falls through unaffected, exactly as before this branch existed.
 * @param {Array<object>} [o.agents] - `claude agents --json` entries, each optionally carrying the two facts the
 *   listing cannot supply and the IO shell resolves: `laneHeadOid` (the `HEAD` of the lane at `cwd`) and
 *   `pidAlive` (`process.kill(pid, 0)` → `true`/`false`; absent = not probed = UNKNOWN).
 * @param {object} [o.durableCounts] - `{ [prNumber]: n }`, the PR-derived attempt count the shell reads back
 *   with `countRearmComments`. There is NO in-process tally parameter and none is consulted: a cap that a
 *   restart can reset is not a cap.
 * @param {number} [o.now] - epoch ms, used ONLY to age the surfaced permission-block notes. No decision reads it,
 *   so the plan for a given input is stable over time — a `stood-down` PR returns an identical result a week on.
 *   (we:backlog/4352 exception: {@link acceptLabelDropped}'s grace window reads it; `0` keeps that check off.)
 * @param {number} [o.roundCap] - the base fix-attempt cap; defaults to `NEGOTIATION_ROUND_CAP` (5), single-sourced
 *   from `we:scripts/lib/jury-core.mjs`. Audited operator grants extend it; review is allowed at the effective cap.
 * @param {number} [o.ciHealCap] - the `ci-red` attempt cap (multi-repo slice 7); defaults to
 *   {@link CI_HEAL_ROUND_CAP} (3). Deliberately its OWN cap, not `roundCap`: a CI-heal round and a fix/review
 *   negotiation round are different work (a rebase-and-repair vs. a finding-and-fix), so binding them to one
 *   shared counter would let a PR burn through one cap doing the other kind of work.
 * @param {boolean} [o.cardBatchExtract] - route a bounced `lane/card-batch-*` PR to `card-batch-extract` instead of
 *   `fix` (xuz8m83); defaults to {@link CARD_BATCH_EXTRACT_WIRED}.
 * @param {number} [o.conflictFixCap] - the mechanical conflict-resolution attempt cap (#xkmu3gv); defaults to
 *   {@link CONFLICT_FIX_ROUND_CAP} (3). See that constant's own docblock for why it is separate from `roundCap`.
 * @param {number} [o.advisoryFixCap] - the advisory-fix attempt cap on a `needs-human` PR (#xkmu3gv); defaults
 *   to {@link ADVISORY_FIX_ROUND_CAP} (3). See that constant's own docblock for why it is separate from
 *   `roundCap`.
 * @param {string} [o.defaultBranch] - the repo's default branch (#3383); defaults to `'main'`. A `conflicted`
 *   PR whose `baseRefName` differs from this is STACKED (built on another lane/PR) — see the STACKED-BASE
 *   CONFLICT branch below for why that population needs its own dispatch rather than the generic
 *   `owed-elsewhere` refusal.
 * @param {Array<{start:string, end:(string|null)}>} [o.mainRedWindows] - we:backlog/x5uqim1-*.md: the repo's
 *   `main`'s own red-CI windows (`we:scripts/conveyor/main-red-recovery.mjs#computeMainRedWindows`), read by
 *   the IO shell from `gh run list --branch <defaultBranch>` ONLY when at least one PR is `ci-red` (never paid
 *   for otherwise). Defaults to `[]` — a caller that never reads `main`'s own history sees byte-identical
 *   behaviour to before this param existed (every `ci-red` PR falls straight through to the `ci-heal` path).
 * @param {Array<object>} [o.mainLatestCheckRuns] - landing-freeze fix (2026-09-27): `main`'s own latest completed
 *   run's per-check conclusions (`we:scripts/conveyor/reconcile-pass.mjs#defaultReadMainLatestCheckRuns`), read
 *   by the IO shell under the SAME "only when at least one PR is `ci-red`" gate as `mainRedWindows`. Lets
 *   `isPrCiFailureOwedRerun` excuse a failure `mainRedWindows` alone can never explain — a required check that
 *   never even RAN on `main` during its own regression window (PR #2790's own incident: `daemon-soak` was
 *   `pull_request`-only before it, so `main`'s CI runs stayed `success` right through a real `daemon-soak`
 *   regression — no red window ever opened to attribute against). Defaults to `[]` — a caller that never reads
 *   it sees byte-identical behaviour to before this param existed.
 * @param {number} [o.liveSessionOverrunMs] - see {@link LIVE_SESSION_OVERRUN_MS}'s own docblock; defaults to it.
 * @returns {{dispatch:Array<object>, refusals:Array<object>, notes:Array<object>}}
 */
/**
 * we:scripts/conveyor/reconcile-core.mjs#roundCapExhaustedNoteText — xilx617 (epic #4075/#3383): the STABLE text
 * for a `round-cap-exhausted` note. No clock-derived number (unlike `ci-heal-exhausted`'s `heldHours`, which is
 * explicitly EVIDENCE for a still-open block, not an identity) — `attempts`/`cap`/`capKind` are the only inputs,
 * all durable, so the SAME episode reads identically on every tick until the durable count itself advances.
 * @param {number} prNumber
 * @param {number} attempts
 * @param {number} cap
 * @param {string} capKind
 * @returns {string}
 */
function roundCapExhaustedNoteText(prNumber, attempts, cap, capKind) {
  return `PR #${prNumber}: ${capKind} auto-repair rounds exhausted (${attempts}/${cap}) — a person must take it over`;
}

/** How long a PR must have been green and still label-less before `restore-review-label` fires: a producer
 *  (`pr-land --label-on-green`) labels `ready-to-merge` within seconds of green, and must not race a daemon-added
 *  `review:pending` that would hold an auto-landing PR for a review it does not need. */
export const RESTORE_REVIEW_LABEL_GRACE_MS = 10 * 60_000;

/** True when the newest completed check finished at least the grace ago (or no timestamp is readable). */
export function greenSettledForRestoreGrace(rollup, now, graceMs = RESTORE_REVIEW_LABEL_GRACE_MS) {
  const times = (Array.isArray(rollup) ? rollup : []).map((c) => Date.parse(c?.completedAt)).filter(Number.isFinite);
  if (!times.length || !Number.isFinite(now) || !now) return true;
  return now - Math.max(...times) >= graceMs;
}

/** #3902 — env switch for the review-label healer: `stuck` (default) | `green` | `off`. */
export const REVIEW_LABEL_HEAL_ENV = 'WE_REVIEW_LABEL_HEAL';
/** Resolve the healer policy; any unknown value falls back to the default. PURE over the env object it is given. */
export function resolveReviewLabelHealMode(env = {}) {
  const v = String(env?.[REVIEW_LABEL_HEAL_ENV] ?? '').trim().toLowerCase();
  return ['stuck', 'green', 'off'].includes(v) ? v : 'stuck';
}

/** Tri-state diagnostic: unknown evidence is never an empty review family. */
export function missingReviewLabel(pr) {
  if (!pr || pr.state !== 'OPEN' || !Array.isArray(pr.labels)
    || !pr.labels.every(l => typeof (typeof l === 'string' ? l : l?.name) === 'string' && (typeof l === 'string' ? l : l.name).length > 0)
    || !Array.isArray(pr.commits)) return null;
  return isAiGeneratedPr(pr) && !pr.labels.some(l => (typeof l === 'string' ? l : l.name).startsWith('review:'));
}


function advisoryHandoffShape(labels) {
  return Array.isArray(labels) && labels.includes('review:human') && labels.includes('advisory:changes')
    && !['review:changes', 'review:accepted', 'advisory:accepted', 'merge-status:conflicting']
      .some(label => labels.includes(label));
}

/** The owner the reader stamped on the row, else what the row's own facts say. Nothing said is `unknown`. */
function plannedRequestOwner(pr) {
  return pr?.requestOwner ?? requestOwner(pr);
}

export function planReconcile({
  repo = 'we', prs = [], agents = [], durableCounts = {}, now = 0, roundCap = NEGOTIATION_ROUND_CAP, ciHealCap: ciHealCapArg = null,
  // `ciHeal.*` budget cascade ({@link resolveCiHealBudget}); the IO shell may pass the resolved layers. An explicit
  // `ciHealCap` still wins (source `caller`).
  ciHealBudget = resolveCiHealBudget({ env: globalThis.process?.env ?? {} }),
  ciHealBudgetRestore = resolveCiHealBudgetRestore(process.env),
  verdictSettings = resolveCiHealVerdictSettings(),
  codeqlOwnBudget = resolveCodeqlOwnBudget(process.env), // #4453 — a CodeQL hold is charged only CodeQL heals
  conflictFixCap = CONFLICT_FIX_ROUND_CAP, advisoryFixCap = ADVISORY_FIX_ROUND_CAP, defaultBranch = 'main',
  cardBatchExtract = CARD_BATCH_EXTRACT_WIRED,
  fixerLadder = DEFAULT_FIXER_LADDER,
  // Card xx0055i — what the FIX round cap does: `person` (this pure core's default, byte-identical to before) or
  // `takeover` (a takeover dispatch first). The IO shell passes the resolved `fix.roundCapAction` setting and the
  // `fix.takeoverBudget` cascade value (we:scripts/conveyor/takeover-budget.mjs); 1 here keeps the pure default.
  roundCapAction = 'person', takeoverBudget = 1,
  owedCiRerun = { rerun: 'on', maxRerunsPerHead: 1 },
  // `fix.staleCiRerun` (`off` | `once-per-head`): a red required check on a head that main's green CI did NOT cause
  // (no red window explains it) still gets ONE mechanical re-run of the failed jobs per head, never a heal first.
  // `off` here keeps this pure core byte-identical; the IO shell passes the resolved cascade value.
  staleCiRerun = 'off',
  // A head pushed after a takeover earns this many reviews beyond the round cap (`review.takeoverReviewAttempts`,
  // we:scripts/conveyor/takeover-review.mjs). 0 here (this pure core's default, byte-identical to before); the IO
  // shell passes the resolved setting.
  takeoverReviewAttempts = 0,
  // `review.mechanicalRoundsCountTowardCap` (we:scripts/conveyor/mechanical-round-cap.mjs). `false` (the standard
  // default): a proven mechanical round's head carries its parent's verdict forward on an identical net diff, or earns
  // one review past the cap when only the conflict hunks changed. `true`: mechanical rounds count as rounds.
  mechanicalRoundsCountTowardCap = false,
  // `fix.operatorRulingExtraRounds` ({value, source}; see {@link resolveOperatorRulingExtraRounds}). The IO shell passes
  // the resolved cascade; the default is the standard layer alone.
  operatorRulingExtraRounds = resolveOperatorRulingExtraRounds(),
  roundExtensionAnchor = resolveRoundExtensionAnchor(),
  standDownHoldsAcrossHeads = { value: false, source: 'standard' },
  mainRedWindows = [], mainLatestCheckRuns = [],
  // #2748 false-red follow-up (soak-replay-gate, PR #2775) — the repo's REQUIRED status-check names (branch
  // protection, `we:scripts/lib/required-status-checks.mjs`), threaded straight through to `classifyPr` so
  // `ci-red` means a REQUIRED check failed, not merely "a check outside the hand-maintained exclusion list".
  // Optional and pure DATA IN: this file stays IO-free, so the caller (`we:scripts/conveyor/reconcile-pass.mjs`)
  // is the one that fetches (and caches) the live set; omitted, `classifyPr` falls back to its own exclusion-
  // list default unchanged — byte-identical behaviour to before this param existed.
  requiredChecks = null, reviewTiming = REVIEW_TIMING_DEFAULTS, fixTiming = FIX_TIMING_DEFAULTS,
  advisoryReviewOnHumanHandoff = 'off', unlabeledRedAgentPr = 'off',
  // xilx617 (epic #4075/#3383) — the bound a `live-process` refusal must overrun before it also gets a
  // surfaced `session-overrun` note (see {@link LIVE_SESSION_OVERRUN_MS}'s own docblock). A `planReconcile`
  // OPTION, never an env read — this file stays pure; a test sets it directly to exercise both sides of the
  // bound with no clock mocking.
  liveSessionOverrunMs = LIVE_SESSION_OVERRUN_MS,
  // #2787-live-incident (2026-09-27) — `origin/<defaultBranch>`'s own current tip, a CHEAP, purely-local fact
  // (`reconcile-pass.mjs`'s IO shell resolves it with one `git rev-parse`, piggybacked on the fetch
  // `assertMainNotStale` already ran this same tick — no extra `gh` call, no GraphQL/REST budget exposure).
  // `null` (the default, and what every existing test/caller gets unless it opts in) degrades the staleness
  // comparison below to ref-name-only — see {@link countStaleConflictFixRounds}'s own docblock.
  mainSha = null,
  // #3902 — the review-label healer policy, see the `restore-review-label` STUCK variant below. A caller may pass
  // it; omitted, it is the one env read in this file (`WE_REVIEW_LABEL_HEAL`, via {@link resolveReviewLabelHealMode}).
  reviewLabelHeal = resolveReviewLabelHealMode(globalThis.process?.env ?? {}),
  // Card xu1nixv (incident 2026-10-08) — the published red-main priority record (`we:scripts/lib/main-red-priority.mjs`,
  // `{repo, pr, expiresAt}`), pure data in. While main is red, the PR that owns the fix is planned FIRST (so it heads
  // every queue that consumes this plan in order), is promoted from draft at once, and is never told to wait for main
  // (`owed-ci-rerun`) — it is the one PR main is waiting for. `null` (default) = before this card, byte-identical.
  mainRedPriority = null,
  shadowDeps,
} = {}) {
  // Fast checks are per repo: a repo whose CI does not publish them (null) waits on its required checks instead.
  const repoReviewTiming = { ...reviewTiming, fastChecks: fastChecksFor(reviewTiming?.fastChecks, repo) };
  prs = prs.map(pr => ({ ...pr, reviewTiming: repoReviewTiming }));
  const isMainFixPriority = (n) => mainRedPriorityRank(n, mainRedPriority, { now, repo }) === 0;
  const dispatch = [];
  const refusals = [];
  const notes = [];
  const exitRulingHolds = new Map();
  const ignoredExitRulings = new Map();
  // A same-head pause whose live-head findings are all ruled resumes the ordinary review once (#5806).
  // `review:human` keeps its existing advisory-only path: a current advisory leaves the next step to the human;
  // without one (#5773), resume once to publish it. Every path requires exactly one finished review and one attempt.
  prs = prs.map(pr => {
    // Nothing is noted about a request that is not ours; the loop below refuses it.
    if (plannedRequestOwner(pr) !== 'ours') return pr;
    const auto = pr?.referralHoldAutoResolve;
    const hold = pr?.referralHold;
    if (auto?.outcome !== 'resume' || !hold || auto.head !== pr.headRefOid || hold.kind !== 'same-head'
      || hold.head !== pr.headRefOid || hold.noVerdict) return pr;
    const human = labelNames(pr.labels).includes(REVIEW_LABELS.human);
    if (human && advisoryHeadState(pr).advisoryIsCurrent) return pr;
    // Every attempt since the wake counts, finished or not (a review that dies before `advise` is an attempt too). A
    // hold that cannot say (a ledger-derived hold carries only finished runs) is never resumed: fail closed.
    const attempts = Number.isInteger(hold.attemptsSinceWake) ? hold.attemptsSinceWake : null;
    if (hold.count !== 1 || attempts !== 1) {
      return { ...pr, referralHoldAutoResolve: { ...auto, outcome: 'stay',
        why: attempts === null ? 'the pause does not say how many review attempts ran on this head (ledger hold), so the review is not resumed' : `head reviewed ${attempts} time(s) and the PR still carries no advisory for it: the review's write-back fails` } };
    }
    const next = human ? 'advisory-review' : 'review';
    const resolved = { ...auto, next };
    notes.push({ kind: 'referral-hold-auto-resolved', prNumber: Number(pr.number), head: pr.headRefOid, outcome: 'resume',
      next, ...(auto.counts ? { counts: auto.counts } : {}),
      text: human
        ? `referral hold auto-resolved — ${auto.why}; the head's one finished review left no advisory on the PR, so it is resumed once (advisory only; \`review:human\` kept)`
        : `referral hold auto-resolved — ${auto.why}; the head's one finished review is resumed once` });
    return { ...pr, referralHold: null, referralHoldAutoResolve: resolved };
  });
  // PR number → the live reviewer the joined-fix cap set aside for a CI heal. It still refuses a second review.
  const liveReviewers = new Map();
  const counts = durableCounts && typeof durableCounts === 'object' ? durableCounts : {};
  const ciHealCap = Number.isInteger(ciHealCapArg) && ciHealCapArg >= 0 ? ciHealCapArg : ciHealBudget.cap;
  const ciHealCapSource = ciHealCap === ciHealCapArg ? 'caller' : ciHealBudget.capSource;
  // The heal budget a PR is charged against right now: heals since its last non-mechanical head (when the setting is
  // on), with the sources named so the log says where the cap and the reset rule came from.
  // Refunds come from the shared calculation (`ciHealBudgetEvidence`, #5968); `onlyReason` is the CodeQL branch's own
  // narrowing.
  const healBudgetFor = (pr, { onlyReason = null } = {}) => {
    const evidence = ciHealBudgetEvidence(pr?.comments, { resetOnFixHead: ciHealBudget.resetOnFixHead, restore: ciHealBudgetRestore, onlyReason });
    return {
      ...evidence,
      log: { cap: ciHealCap, capSource: ciHealCapSource, resetOnFixHead: ciHealBudget.resetOnFixHead,
        resetSource: ciHealBudget.resetSource, resetAt: evidence.reset?.at ?? null, resetBy: evidence.reset?.by ?? null,
        spentBeforeReset: evidence.spentBeforeReset },
    };
  };

  // Stable: only the red-main fix PR moves to the front; every other PR keeps its order.
  const orderedPrs = (Array.isArray(prs) ? [...prs] : []).sort((a, b) => (isMainFixPriority(a?.number) ? 0 : 1) - (isMainFixPriority(b?.number) ? 0 : 1));
  for (const pr of orderedPrs) {
    const prNumber = Number(pr?.number);
    if (!Number.isInteger(prNumber) || prNumber <= 0) continue; // not a PR record; nothing to key on.
    // Nothing is ordered, noted or posted for a request that is not from our own accounts, or whose owner was
    // not read this time.
    const owner = plannedRequestOwner(pr);
    if (owner !== 'ours') {
      refusals.push({ kind: 'not-our-request', prNumber, headRefName: pr?.headRefName ?? null,
        headRefOid: pr?.headRefOid ?? null, owner,
        why: owner === 'unknown' ? `owner-unread: held this tick, read again on the next one. ${OWN_REQUESTS_ONLY}` : OWN_REQUESTS_ONLY });
      continue;
    }
    const mainFixPriority = isMainFixPriority(prNumber);

    // This note is independent of phase and does not alter this tick's dispatch/refusal decisions.
    if (verdictSettings.voidNeedsHumanWhenCiGreen
        && String(pr?.state ?? 'OPEN').toUpperCase() === 'OPEN'
        && String(pr?.mergeStateStatus ?? '').toUpperCase() !== 'DIRTY'
        && !pr.codeqlFailure
        && ciGreenForEscalation({ rollup: pr.statusCheckRollup, requiredChecks, headSha: pr.headRefOid, rowsHead: pr.rowsHead, rowsComplete: pr.rowsComplete === true })
        && latestCiHealEscalationForHead(pr.comments, pr.headRefOid, {
          baseHead: pr.escalationBaseHead ?? null, recheck: verdictSettings.recheckNotCiBreak,
          voidNeedsHuman: verdictSettings.voidNeedsHumanWhenCiGreen,
        })?.outcome === 'needs-human') {
      notes.push({ kind: 'ci-heal-escalation-moot', prNumber, headSha: pr.headRefOid, outcome: 'needs-human',
        text: 'Every required CI check on this head is green; the needs-human escalation is moot.' });
    }


    if (missingReviewLabel(pr) === true) notes.push({ kind: 'review-label-missing', prNumber, repo, text: 'open agent PR has no review:* label' });

    // The evidence every row carries, so a reader never has to go back to the listing to audit a verdict.
    const operatorAnswer = latestOperatorAnswer(pr?.comments);
    // A standing-ruling grant (automation-posted) counts only under the scope the IO shell verified for this PR
    // (`we:scripts/conveyor/standing-ruling-io.mjs#enrichPrsWithStandingRulingGrants`); absent, it never counts.
    const grants = roundExtensionGrants(pr?.comments, { repo, pr: prNumber, standingRuling: pr?.standingRuling ?? null });
    const roundExtensions = grants.reduce((sum, g) => sum + g.by, 0);
    // Each cap uses its own production counter on the thread prefix, never today's durable count map.
    const anchoredCap = (cap, count) => Math.max(cap + roundExtensions,
      // A standing-ruling (automatic) grant is ALWAYS anchored at the rounds spent when it was posted, whatever the
      // setting: it answers one limit hit, so it must free a round NOW (max(base + grants, usedAtGrant + by)).
      ...grants.map(g => (roundExtensionAnchor.value === 'grant' || g.standingRuling)
        ? count({ ...pr, comments: pr.comments.slice(0, g.index) }) + g.by : 0));
    const advisoryFixCapHere = anchoredCap(advisoryFixCap, p => countCompletedAdvisoryEpisodes(p.comments));
    const conflictFixCapHere = anchoredCap(conflictFixCap, p => countStaleConflictFixRounds(p.comments, {
      currentRef: pr.baseRefName && pr.baseRefName !== defaultBranch ? pr.baseRefName : defaultBranch,
      currentSha: pr.baseRefName && pr.baseRefName !== defaultBranch ? pr.baseRefSha : mainSha,
    }).stale);
    const baseRoundCap = anchoredCap(roundCap, p => sharedRoundAttempts(p, { mechanicalRoundsCountTowardCap }));
    const operatorBudget = operatorFixBudget(pr?.comments, baseRoundCap);
    const effectiveRoundCap = operatorBudget?.cap ?? baseRoundCap;
    const realFixRounds = countRealFixRounds(pr);
    const openSendBacks = openOperatorSendBacks(pr);
    const base = {
      ...(pr.timeoutRetry?.reason === 'log-unreadable' ? { ciLogEvidenceReason: 'log-unreadable' } : {}),
      ...(openSendBacks.length ? { openOperatorSendBacks: openSendBacks } : {}),
      ...(realFixRounds.ok ? { mechanicalRebaseRounds: realFixRounds.total - realFixRounds.real } : {}),
      ...(roundExtensions > 0 ? { roundExtensions, roundExtensionAnchor: {
        setting: roundExtensionAnchor.value, source: roundExtensionAnchor.source,
        caps: { fix: effectiveRoundCap, conflictFix: conflictFixCapHere, advisoryFix: advisoryFixCapHere },
      } } : {}),
      ...(operatorBudget ? { operatorFixBudget: operatorBudget } : {}),
      ...(operatorAnswer && !isNoCodeRearmAnswer(operatorAnswer) ? { operatorAnswer } : {}),
      // The red-main fix PR (published priority record): every fix / ci-heal row of it routes to Claude
      // (`fix-slot-borrow.mjs#claudeOnlyReason`), never a codex-first executor or a borrowed codex slot.
      ...(mainFixPriority ? { mainFix: true } : {}),
      prNumber,
      headRefName: pr?.headRefName ?? null,
      headRefOid: pr?.headRefOid ?? null,
      // #3383 — carried on every row (evidence, mirrors `transcriptMtimeMs`/`body` just below): the STACKED-BASE
      // CONFLICT branch reads it, and a reader auditing any other row can see at a glance whether this PR is
      // stacked on another lane/PR at all, with no need to go back to the raw listing.
      baseRefName: pr?.baseRefName ?? null,
      // #4265 — the STACKED-BASE CONFLICT branch's own `currentSha` for {@link countStaleConflictFixRounds},
      // mirroring `mainSha` for the main-base branch (both resolved PURELY LOCALLY by `reconcile-pass.mjs`'s IO
      // shell — this file stays IO-free). `null` for a PR whose base is `defaultBranch` (or unknown) — the
      // stacked-base branch never reads it there, and every existing test/caller that omits it degrades to the
      // pre-#4265 ref-only comparison, unchanged.
      baseRefSha: pr?.baseRefSha ?? null,
      // EVIDENCE ONLY. No decision in this file reads it — see the liveness block in the file docblock.
      transcriptMtimeMs: Number.isFinite(pr?.transcriptMtimeMs) ? pr.transcriptMtimeMs : null,
      // #xu2krte Fork 1 — carried on every row (not just `fix` dispatches) for the same "evidence travels with
      // the row" reason `transcriptMtimeMs` does. `reconcile-fix-dispatch.mjs` reads the `authored-by-actor`
      // stamp off it, ONLY for a `fix` dispatch that also carries the `merge-status:conflicting` label.
      body: typeof pr?.body === 'string' ? pr.body : null,
      // we:backlog/x5uqim1-*.md — the two facts `isPrCiFailureOwedRerun` needs, injected by the IO shell ONLY
      // for a PR whose required check is currently failing (reconcile-pass.mjs never pays for these reads on a
      // PR with nothing red). EVIDENCE ONLY here; the `ci-red` branch below is the one decision that reads them.
      // `aheadByOnMain` is `main`'s own current tip's `ahead_by` against this PR's head (0 once it already
      // contains that tip) — REPLACES an earlier `requiredCheckAttempt` design, corrected mid-build: see
      // `main-red-recovery.mjs`'s own file header for why a GitHub Actions rerun of the same stale commit does
      // not actually resolve a red-main-caused failure, live-measured on this exact incident.
      requiredCheckCompletedAt: pr?.requiredCheckCompletedAt ?? null,
      aheadByOnMain: Number.isFinite(pr?.aheadByOnMain) ? pr.aheadByOnMain : null,
      // landing-freeze fix (2026-09-27) — WHICH required check is the one currently failing (`reconcile-
      // pass.mjs#enrichPrsWithMainRedFacts`'s own `failingRequiredCheckForAttribution` result), so the `ci-red`
      // branch below can ask `isMainGreenFixOwed` about THIS SAME check on main's own latest completed run,
      // never a different one. EVIDENCE ONLY here, same as its two siblings above.
      requiredCheckName: pr?.requiredCheckName ?? null,
      // #4263 — EVIDENCE ONLY here, same convention as its siblings: whether the fix PR a `waiting-on-
      // system-fix` ci-heal escalation named has since merged/closed, re-checked (never trusted from the
      // escalation comment's own stale claim) by `reconcile-pass.mjs#enrichPrsWithSystemFixFacts`. Only the
      // ci-red escalation branch below reads it.
      systemFixLanded: pr?.systemFixLanded === true,
      // PR #2793 review — the per-PR proof the green-check path needs (`main-red-recovery.mjs#isMainGreenFixOwed`):
      // does this PR already contain main's latest green commit for that check, and what did the check conclude
      // at this PR's merge base with it. EVIDENCE ONLY, injected by the IO shell; absent reads never excuse.
      prContainsMainGreenSha: typeof pr?.prContainsMainGreenSha === 'boolean' ? pr.prContainsMainGreenSha : null,
      mergeBaseCheckRuns: Array.isArray(pr?.mergeBaseCheckRuns) ? pr.mergeBaseCheckRuns : null,
      mainFixedSignature: pr?.mainFixedSignature ?? null,
      mergeBaseRunConclusion: typeof pr?.mergeBaseRunConclusion === 'string' ? pr.mergeBaseRunConclusion : null,
      // #x9fbg1x-live-incident (2026-09-27) — the PR's OWN already-changed files, when the IO shell's `gh pr
      // list` read carried them (`reconcile-pass.mjs#PR_LIST_JSON_FIELDS` now asks for `files`, served for free
      // off the shared `#gh-graphql-budget` snapshot — see `pr-snapshot.mjs#SNAPSHOT_FIELDS`, which already
      // fetches this for every open PR). EVIDENCE ONLY here (no decision in THIS file reads it — mirrors
      // `aheadByOnMain`/`body` above); `reconcile-fix-dispatch.mjs#planFixesFromReconcile` reads it so a
      // no-declared-scope fix dispatch can fence itself off this PR's real changed files WITHOUT a second,
      // rate-limit-exposed `gh pr diff` call of its own. Projected to plain repo-relative path strings (the
      // same shape `fetchDiffPaths` already returns) right here at the pure core's boundary, not left as raw
      // `{path, additions, deletions}` objects for every consumer to re-derive. `null` (not `[]`) when the
      // shell's own read did not carry `files` at all (an older caller, or a `--prs-file` snapshot built before
      // this field existed) — a caller must tell "not fetched" apart from "genuinely no files changed".
      // gh's GraphQL files connection stops at 100: force a full diff read at the cap.
      files: Array.isArray(pr?.files) && pr.files.length < 100
        ? pr.files.map((f) => (typeof f?.path === 'string' ? f.path : String(f ?? ''))).filter(Boolean)
        : null,
    };
    const refuse = (kind, extra) => { refusals.push({ ...base, kind, ...extra,
      ...(kind === 'no-findings' ? { head: pr?.headRefOid ?? null,
        readAt: pr?.readAt ?? new Date(now).toISOString() } : {}) }); };
    // A comment list that may be cut at the list page (exactly 100, not marked complete by the reader) hides every
    // marker after comment 100: the rearm count reads low, a stand-down or a spent takeover reads absent — each one
    // fails OPEN. Nothing is decided for this PR on such a view; the reconcile pass's readers re-read the thread in
    // full and mark it (`takeover-budget.mjs#threadMayBeTruncated`), so this fires only on an unvetted snapshot.
    if (pr.commentsComplete !== true && Array.isArray(pr.comments) && pr.comments.length >= LIST_COMMENTS_PAGE_SIZE) {
      refuse('thread-truncated', { why: `the comment list has ${pr.comments.length} comments and was not marked complete by its reader — it may be cut, so the markers after it cannot be counted; nothing is decided on this view` });
      continue;
    }
    const { hold, ignored } = exitRulingHold(pr.comments, {
      repo, pr: prNumber, isReviewAccept: c => isReviewAcceptComment(c, pr.headRefOid),
    });
    exitRulingHolds.set(prNumber, hold);
    ignoredExitRulings.set(prNumber, ignored);
    // xilx617 (epic #4075/#3383) — EVERY `cap-exhausted` refusal EXCEPT the `ci-red` one above (which already
    // pushes its own `ci-heal-exhausted` note) also pushes a `round-cap-exhausted` note, mirroring that note's
    // own "refuse AND surface" treatment. `capKind` names the population; see {@link roundCapExhaustedNoteText}
    // for why the text carries no clock-derived number.
    // The grants that may replace a FIX/REVIEW cap row, read only by {@link capExhaustedVia} and only at a site that
    // allows them. `{ action: 'review', row, why }` (one review past the cap), `{ action: 'carry', mech, why }` (a
    // carried accept), `{ action: 'annotate', mech }` (a carried bounce: the cap row stays) or `null`.
    const pastCapGrant = (extra) => {
      const head = String(pr?.headRefOid ?? '').slice(0, 9);
      // A takeover's own head is judged once even though the cap is spent (live: #4708, takeover head 7e29b95c4
      // refused 5/5 every tick, so the takeover could never be reviewed). Only a head pushed after a trusted takeover
      // signal or the system's own escalation rung that no verdict names yet, and only `takeoverReviewAttempts` reviews.
      const takeover = takeoverReviewGrant({ pr, takeoverReviewAttempts });
      if (takeover.ok) {
        return { action: 'review', row: { takeoverReview: takeover },
          why: `${takeover.via === 'escalation-rung' ? 'escalation-rung' : 'takeover'} head \`${head}\` — the rounds are spent (${extra.attempts}/${extra.cap}),`
            + ` but a head pushed by the system's own escalation (${takeover.via ?? 'takeover'}) earns ${takeover.allowance} review(s) beyond the cap`
            + ` (review.takeoverReviewAttempts); ${takeover.used} used` };
      }
      // The mechanical-round grants below never apply to an advisory-fix head (a review:human PR's advisory repair).
      if (extra.capKind === 'advisory-fix') return null;
      // A head made by a PROVEN mechanical round (conflict-resolution merge, no other edits) does not spend a round
      // (live: #4631 f0f4943fb). Identical net diff → the parent head's verdict is carried; only the conflict hunks
      // changed → one review past the cap. The merge gate is untouched.
      const mech = mechanicalRoundGrant({ pr, countTowardCap: mechanicalRoundsCountTowardCap });
      if (!mech.ok) return null;
      if (mech.action === 'review') {
        return { action: 'review', row: { mechanicalRound: mech },
          why: `mechanical head \`${head}\` — a conflict-resolution round on`
            + ` \`${mech.priorHead.slice(0, 9)}\` changed only conflict hunks (${mech.changedFiles.join(', ') || 'none listed'});`
            + ` it spends no round (${extra.attempts}/${extra.cap}), so this head earns one review`
            + ' (review.mechanicalRoundsCountTowardCap=false)' };
      }
      if (mech.action === 'carry' && mech.verdict === 'accept') {
        // TODO(#4631): the accept itself is re-stamped by the accept carry-forward sweep
        // (we:scripts/lib/accept-carry-forward.mjs#decideAcceptCarryForward), which owns the head-bound proofs.
        // Here the planner only stops asking a person to take over a PR whose reviewed diff did not change.
        return { action: 'carry', mech,
          why: `PR #${prNumber}: mechanical round on \`${mech.priorHead.slice(0, 9)}\` left the net diff byte-identical;`
            + ' its accept is carried forward (no new review, no round spent)' };
      }
      return mech.action === 'carry' ? { action: 'annotate', mech } : null;
    };
    // Built over an injected `refuseFn` so the ci-red-parallel review (below) can fold its `cap-exhausted` into
    // the PR's one `owed-ci-rerun` row while still surfacing the SAME note.
    const capExhaustedVia = (refuseFn) => (extra, { allowTakeover = true, allowTakeoverReview = allowTakeover } = {}) => {
      // Only the FIX/REVIEW round caps take a past-cap grant. Its review still needs green CI and no referral hold;
      // review:human still needs the operator. A call site that passes `allowTakeover: false` (the operator send-back,
      // whose must-fix body a person reads) is never replaced by a review dispatch either (the default below).
      // `allowTakeoverReview: false` opts the site out of EVERY past-cap grant (the takeover review and the mechanical
      // round's review or carried verdict): its head is owed a fix, or a person reads the row. The grants are read in
      // ONE place, {@link pastCapGrant}, which only runs when the site allows them, and every review a grant sends
      // passes the same referral-hold and CI gates below. A new grant joins pastCapGrant; it never gets its own
      // dispatch path (review on 3bef179e4: the mechanical grant was first added as a second, unguarded copy).
      const grant = allowTakeoverReview && (extra.capKind === 'fix' || extra.capKind === 'review' || extra.capKind === 'advisory-fix') ? pastCapGrant(extra) : null;
      if (grant?.action === 'review') {
        if (refuseReferralHold({ pr, refuse: refuseFn, withPhase: extra })) return;
        if (refuseUnreviewable({ pr, requiredChecks, refuse: refuseFn, withPhase: extra })) return;
        if (!reviewChecksAllow({ pr, requiredChecks, refuse: refuseFn, withPhase: extra })) return;
        dispatch.push({ ...base, ...extra, kind: 'review', findings: countFindings(pr?.comments), ...grant.row, why: grant.why });
        return;
      }
      if (grant?.action === 'carry') {
        refuseFn('mechanical-carry-forward', { ...extra, mechanicalRound: grant.mech, why: grant.why });
        notes.push({ kind: 'mechanical-carry-forward', prNumber, verdict: grant.mech.verdict, priorHead: grant.mech.priorHead, text: grant.why });
        return;
      }
      if (grant?.action === 'annotate') extra = { ...extra, mechanicalRound: grant.mech };
      // Card xx0055i + takeover budget — at the FIX round cap, `fix.roundCapAction: takeover` dispatches a takeover fix
      // (full round history, top claude rung of the fixer ladder) instead of the "a person must take it over" note,
      // up to `fix.takeoverBudget` per PR, a further one only when the previous one REDUCED the open findings
      // (we:scripts/conveyor/takeover-budget.mjs). A ruling dispute, the `person` setting, a spent budget or a takeover
      // that did not converge reaches the operator. A call site passes `allowTakeover: false` when the row it would
      // replace carries an instruction a takeover brief cannot hold (the operator send-back's must-fix body).
      // Every round cap — fix, advisory-fix (a review:human PR's advisory repair) or review — leads to a takeover
      // within the budget (the review cap only once the current head is judged with open defects; planTakeover's
      // `capKind`).
      const takeover = ['fix', 'review', 'advisory-fix'].includes(extra.capKind) && allowTakeover
        ? planTakeover({ pr, roundCapAction, takeoverBudget, fixerLadder, defaultBranch, capKind: extra.capKind })
        : null;
      if (takeover?.ok) {
        dispatch.push({
          ...base, ...extra, kind: 'fix', mode: 'takeover', findings: Math.max(1, Number(extra.findings) || 0),
          ...(Array.isArray(pr?.blockRuledReferrals) && pr.blockRuledReferrals.length ? { blockRuledReferrals: pr.blockRuledReferrals } : {}),
          takeover: {
            attempts: extra.attempts, cap: extra.cap, rung: takeover.rung, route: takeover.route, n: takeover.n, budget: takeover.budget,
            ...(takeover.previous ? { previous: takeover.previous } : {}),
          },
          why: `fix rounds exhausted (${extra.attempts}/${extra.cap}) — automatic takeover ${takeover.n} of ${takeover.budget} on the ${takeover.rung.id} route (fix.roundCapAction=takeover)`
            + (takeover.previous ? ` — takeover ${takeover.previous.n} reduced the open findings ${takeover.previous.before?.count}→${takeover.previous.after?.count} (weight ${takeover.previous.before?.weight}→${takeover.previous.after?.weight})` : '')
            + ' before the operator is asked',
        });
        return;
      }
      // The PR's own gate holds it (a stacked base not merged yet, a review:human hold, a hold-gate check) and no
      // defect is open: that is the gate working, not a defect — no takeover and no "a person must take it over".
      if (takeover?.reason === 'gate-hold') {
        // Live #4764: spent repair rounds still owe a current advisory, or a visible operator handoff.
        const { headSha, latest, advisoryIsCurrent, alreadyReviewed, unpinnedAdvisory } = advisoryHeadState(pr);
        // The owed advisory goes through dispatchReviewRow, the ONE review decision (referral hold, scope-bloat, draft,
        // already-reviewed-head, CI). If it refuses, the refusal is named in the operator note below, never swallowed.
        let reviewRefusal = null;
        if (takeover.hold === 'review-human-hold' && headSha && !advisoryIsCurrent && !alreadyReviewed && !unpinnedAdvisory) {
          const rowsBefore = dispatch.length;
          dispatchReviewRow({
            pr, requiredChecks, withPhase: extra, base, attempts: extra.attempts, roundCap: extra.cap, now, dispatch,
            refuse: (kind, x) => { reviewRefusal = { kind, why: x?.why }; refuseFn(kind, x); },
            refuseCapExhausted: () => {},
            advisoryReview: {
              head: headSha, reason: 'gate-hold-advisory',
              why: `the repair rounds are spent (${extra.attempts}/${extra.cap}), but an advisory review is not a repair round;`
                + ` the newest advisory is on \`${latest?.head ?? 'none'}\`, not the live head \`${headSha}\`,`
                + ' so one advisory review runs on the live head so the operator has a current advisory',
            },
          });
          if (dispatch.length > rowsBefore) {
            // Only an advisory review row may stand; any other row dispatchReviewRow pushed (a scope-bloat rebase fix)
            // does not belong on a review:human PR at the cap — drop it and fall through to the refusal and note.
            if (dispatch.slice(rowsBefore).every(d => d.kind === 'review' && d.advisoryReview)) return;
            dispatch.length = rowsBefore;
          }
        }
        refuseFn('gate-hold', { ...extra, takeover: 'gate-hold', hold: takeover.hold,
          why: `held by its own gate (${takeover.hold}) with no open defect finding — the gate is doing its job; no takeover` });
        // A base hold clears itself only while an OPEN PR owns the base branch (it will land and the drain retargets this
        // PR). A base nobody owns (closed unmerged, deleted) never clears: that stays a person's call, like
        // reconcile-pass's `stacked-base-orphaned`.
        const basePr = pr?.baseRefName ? prs.find(c => c?.headRefName === pr.baseRefName && c.number !== prNumber) : undefined;
        const selfClearing = takeover.hold === 'awaiting-base' || (takeover.hold === 'stacked-base-unmerged' && Boolean(basePr));
        const reason = selfClearing
          ? `waiting on its base branch (${takeover.hold}); the hold clears itself when the base PR lands, nobody needs to act`
          : takeover.hold === 'stacked-base-unmerged'
            ? `its base branch \`${pr?.baseRefName}\` has no open PR that will land it — a person must retarget this PR or restore the base`
          : takeover.hold !== 'review-human-hold'
          ? `a person must resolve the gate dependency (${takeover.hold}) before this PR can advance`
          : reviewRefusal
            ? `the advisory review owed on the live head \`${headSha.slice(0, 9)}\` was refused (${reviewRefusal.kind}: ${reviewRefusal.why ?? 'no reason given'})`
              + ' — clear that, or a person must review the PR and supply a ruling'
          : unpinnedAdvisory
            ? 'the newest advisory was posted without a pinned basis (no head to compare), so a review already ran — a person must read it and supply a ruling'
          : advisoryIsCurrent
            ? `the advisory on the live head \`${headSha.slice(0, 9)}\` is in — a person must rule (review it, or send it back with a ruling)`
            : alreadyReviewed
              ? `the live head \`${headSha.slice(0, 9)}\` was already reviewed but has no current trusted advisory — a person must check the review and supply a ruling`
              : 'the live head is unavailable — a person must check the PR before an advisory can run';
        notes.push({
          // A base hold clears itself: it reuses the status-only `stacked-awaiting-base` kind (no PR comment, no escalation).
          kind: selfClearing ? 'stacked-awaiting-base' : 'gate-hold-needs-operator', prNumber, hold: takeover.hold,
          ...(selfClearing ? { baseRefName: pr?.baseRefName, basePrNumber: basePr?.number ?? null } : {}),
          attempts: extra.attempts, cap: extra.cap, capKind: extra.capKind, head: headSha,
          text: `PR #${prNumber}: held by its own gate (${takeover.hold}) at the repair cap (${extra.attempts}/${extra.cap}, ${extra.capKind}); ${reason}`,
        });
        return;
      }
      // The latest takeover pushed and no review has judged its head yet: its one review is owed (the grant above
      // dispatches it once CI allows), so nobody is asked to take the PR over meanwhile.
      if (takeover?.reason === 'takeover-awaiting-review') {
        refuseFn('takeover-awaiting-review', { ...extra, takeover: takeover.reason,
          why: `takeover ${takeover.n} of ${takeover.budget} pushed a new head that no review has judged yet — its review is owed first` });
        return;
      }
      refuseFn('cap-exhausted', { ...extra, ...(takeover ? { takeover: takeover.reason } : {}) });
      notes.push({
        kind: 'round-cap-exhausted', prNumber, attempts: extra.attempts, cap: extra.cap, capKind: extra.capKind,
        ...(extra.capKind === 'fix' ? { parkToHuman: true } : {}),
        ...(takeover?.reason === 'takeover-not-converging' ? { takeoverNotConverging: true } : {}),
        text: takeover?.reason === 'takeover-not-converging'
          ? notConvergingText(prNumber, takeover)
          : roundCapExhaustedNoteText(prNumber, extra.attempts, extra.cap, extra.capKind)
            + (takeover?.reason === 'setting-disabled' ? ' (the automatic takeover is turned off: the takeover budget — fix.takeoverBudget or env WE_FIX_TAKEOVER_BUDGET — is 0 or invalid)' : '')
            + (takeover?.reason === 'takeover-spent' ? ' (the automatic takeover already ran and did not clear it)' : '')
            + (takeover?.reason === 'takeover-budget-spent' ? ` (the takeover budget is spent: ${takeover.n} of ${takeover.budget})` : '')
            + (takeover?.reason === 'takeover-void-limit' ? ' (the automatic takeover hit launch faults and its retries are used up — see the notes on the thread)' : ''),
      });
    };
    const refuseCapExhausted = capExhaustedVia(refuse);
    // The shared round count — see REFUSAL 3 below for why it is a `Math.max` over three durable sources.
    const roundAttempts = () => sharedRoundAttempts(pr, { durableCount: counts[prNumber],
      realFixRounds, operatorBudget, mechanicalRoundsCountTowardCap });
    const sendBackRound = operatorSendBackRound(pr, { allowance: operatorRulingExtraRounds.value, defaultBranch });
    const sendBackRoundFields = sendBackRound ? { operatorSendBackRound: { ...sendBackRound,
      setting: `fix.${OPERATOR_RULING_EXTRA_ROUNDS_SETTING}`, source: operatorRulingExtraRounds.source } } : {};
    const sendBackRoundWhy = `open operator send-back grants a repair round via fix.${OPERATOR_RULING_EXTRA_ROUNDS_SETTING}=${operatorRulingExtraRounds.value} (source: ${operatorRulingExtraRounds.source})`;

    // ── REFUSAL 1 — `stood-down` is terminal on the recorded head by default. Legacy unbound holds release
    // only with evidence of a head change after the comment; elapsed time alone never clears a question.
    //
    // `countUnresolvedStandDowns`, NOT the raw stand-down count — #xu2krte Fork 2 (review-human statute
    // amendment), the advisory-mechanism supersede, and the explicit operator-answer ceremony. Three independent
    // predicates exclude provably resolved stand-downs:
    //   - `isOperatorAnswerStandDownSuperseded` — a trusted operator ceremony answers this exact comment.
    //   - `isStandDownSuperseded` — a parked-PR conflict watch stand-down the watch ITSELF later re-classified
    //     safe, evidenced by a LATER, self-authored supersede comment on the thread.
    //   - `isAdvisoryMechanismStandDownSuperseded` (xaer296) — a fix agent's OWN "cannot reproduce" stand-down
    //     in ADVISORY-FIX MODE, where the thread already proves (an earlier, self-authored advisory-fix mark
    //     postdating the latest advisory note) that there was genuinely nothing left to fix — a mechanism
    //     failure (the old count-based "is this addressed" test never caught up), not a real judgment call.
    // The two automation supersedes require the comment's OWN `author.login` (or GitHub's `viewerDidAuthor`, kept as an additional
    // accepted path) to match this repo's own automation — never a body substring anyone could forge.
    // `viewerDidAuthor` ALONE is not READ-stable enough here — see `stand-down.mjs#AUTOMATION_LOGINS`'s own
    // docblock for the live incident that proved it. Operator answers require a trusted login, never viewerDidAuthor alone.
    // A stand-down none of these predicates excludes — including an unanswered fix agent's genuine
    // needs-judgment/gate-red/lane-ref-gone escalation outside the advisory-fix shape above, and any human
    // `/finish` stand-down — stays terminal exactly as before.
    const stoodDown = countUnresolvedStandDowns(pr?.comments, {
      headRefOid: pr?.headRefOid, headChangedAt: standDownHeadChangeAt(pr),
      lapseOnNewHead: standDownHoldsAcrossHeads.value ? 'off' : 'on',
    });
    if (stoodDown > 0) {
      refuse('stood-down', {
        standDowns: stoodDown,
        why: `a fix agent already stopped here to ask a question — re-dispatching would re-ask it forever. Terminal on this head until an explicit operator answer is recorded with stand-down-answer.mjs. fix.standDownHoldsAcrossHeads=${standDownHoldsAcrossHeads.value} (source: ${standDownHoldsAcrossHeads.source}).`,
      });
      // Use the shared operator-note publisher: its trusted episode marker posts once,
      // while the refusal continues to hold until an explicit answer. Count all historical
      // stand-downs so a later question on the same head starts a new episode.
      notes.push({ kind: 'stood-down', prNumber,
        text: `PR #${prNumber}: needs your decision — unanswered stand-down on head ${pr.headRefOid ?? 'unknown'}`
          + ` (question ${standDownComments(pr.comments).length}). Record an explicit operator answer with stand-down-answer.mjs.` });
      continue;
    }

    const loadHold = loadFlakeHoldState({ comments: pr?.comments, headRefOid: pr?.headRefOid, now });
    if (loadHold.live) {
      refuse('load-flake-hold', { why: `fix ready on ${loadHold.hold.alt.branch}; waiting for host load to fall to re-run verify and push — no human needed` });
      continue;
    }
    // Live #4361: the reverify pass pushed the held fix after the fixer had released its claim, so `review:changes`
    // still sits on a head that already IS the fix. That head is owed its re-arm (then a review), never another
    // fixer against the old findings. The load-flake-reverify pass performs the re-arm.
    const pushedFix = pushedLoadFlakeFixOwedRearm({ comments: pr?.comments, headRefOid: pr?.headRefOid, labels: labelNames(pr?.labels) });
    if (pushedFix) {
      refuse('load-flake-rearm-owed', {
        sha: pushedFix.sha, pushedAt: pushedFix.pushedAt,
        why: `the load-flake reverify pass pushed the fix (\`${pushedFix.sha.slice(0, 9)}\`) at ${pushedFix.pushedAt}; this head is owed its re-arm for review (load-flake-reverify runs it), not another fix`,
      });
      continue;
    }

    // ── REFUSAL 1b — fix procedure (operator-approved 2026-09-27, live incident PR #2811): a LIVE fix claim
    // (`we:scripts/conveyor/fix-procedure.mjs`) means one author owns this PR's repair right now. NOTHING is
    // dispatched — not a review or advisory (the head is about to change), not a second fixer or ci-heal (two
    // authors on one lane is the incident), not `promote-draft` (the green CI belongs to the head being
    // replaced). EVIDENCE ONLY in `pr.fixClaim`, attached by the IO shell (`reconcile-pass.mjs
    // #enrichPrsWithFixClaims`) from the claim store; a crashed holder's claim expires on its TTL and this
    // refusal simply stops firing.
    if (pr?.fixClaim && pr.fixClaim.who) {
      refuse('fix-claimed', {
        who: pr.fixClaim.who, since: pr.fixClaim.claimedAt ?? null,
        why: `${pr.fixClaim.who} holds the fix claim${pr.fixClaim.why ? ` (${pr.fixClaim.why})` : ''} — nothing is dispatched until its fix-end`,
      });
      continue;
    }

    // ── #3850 — an operator DISPOSITION (stand-down-answer-core.mjs#answerDisposition) is executed by the
    // conveyor, never handed to a fixer: fix-3850 read "close as superseded" as "delete the card's files", was
    // denied, and ended blocked-on-infra with the PR still open. Checked after the live-claim refusal (never
    // close a PR under a running fixer) and before every repair branch.
    // `state` is ABSENT on the open-only `gh pr list` listing (`OPEN_PR_LIST_FIELDS`) — absent means open (live:
    // the first edge tick dispatched a fixer at #3850 because this read `state === 'OPEN'`).
    // Idempotent: once the conveyor's own close comment postdates the answer the disposition is DONE — a PR a
    // human then reopens is never re-closed every tick (it also never reaches a fixer: the answer stays on it).
    if ((pr?.state ?? 'OPEN') === 'OPEN' && answerDisposition(operatorAnswer) === 'close-superseded') {
      if (isCloseSupersededExecuted(pr?.comments)) continue;
      dispatch.push({
        ...base, kind: 'close-superseded',
        why: `the operator ruled this PR superseded (@${operatorAnswer.actor} via ${operatorAnswer.channel}) — close it, no fix agent`,
      });
      continue;
    }

    // ── REFUSAL 1c — a concurrent-author PAUSE (new-style, or a legacy stand-down reclassified by
    // `countUnresolvedStandDowns` above). Held only until the head moves or goes quiet; after that the PR
    // falls through as re-armed, and every row carries the saved alt branch so the next fixer starts from it.
    const pauseState = concurrentAuthorPauseState({ comments: pr?.comments, headRefOid: pr?.headRefOid ?? null, now });
    if (pauseState?.held) {
      refuse('concurrent-author-paused', { altBranch: pauseState.pause.alt ?? null, why: pauseState.why });
      continue;
    }
    if (pauseState?.pause?.alt) {
      base.altBranch = pauseState.pause.alt;
      base.rearmed = pauseState.why;
    }

    // ── REFUSAL 4 — liveness, from a live process. The binding is derived and its evidence travels with the
    // refusal, because the derivation itself has been observed to be wrong (#3283).
    const readiness = timingFacts(pr, { agents, repo, requiredChecks });
    const join = joinedFixDecision({ ...readiness, now, policy: fixTiming });
    // After the cap a CI fixer may proceed while a review winds down. Its publish guard voids a red-head verdict.
    // Only a REQUIRED failure counts (a CI heal repairs nothing else), and the stripped reviewer still blocks a review.
    const ignoreReview = readiness.ciFailed && fixTiming.joinCiAndReview && join.action === 'dispatch';
    const allBound = bindAgents(pr, agents, repo);
    const bound = allBound.filter(b => !(ignoreReview && isReviewerBinding(b)));
    if (ignoreReview) {
      const liveReviewer = assessLiveness(allBound.filter(isReviewerBinding));
      if (liveReviewer) liveReviewers.set(prNumber, liveReviewer);
    }

    // xilx617 (epic #4075/#3383) — the durable per-session infra-retry streak, surfaced independently of
    // whatever `assessLiveness` below returns (a capped session may already read `selfReportedDone` — finished,
    // free to redispatch — by the time the cool-off elapses, which would otherwise never reach this note at
    // all). Checked on the RAW `bound` list, not the post-`isFinished`-filter one `assessLiveness` uses
    // internally, for exactly that reason. Episode key is `kind + prNumber + since` (see
    // `reconcile-note-comment.mjs#noteEpisodeKey`) — deliberately NOT `streak`, so a streak that keeps growing
    // past the cap (infra never recovers) still posts as ONE episode, not a fresh comment every tick.
    const permissionBlocked = bound.find((b) => b.agent?.permissionBlocked === true);
    if (permissionBlocked) {
      const deniedCommand = sanitizeDeniedCommand(permissionBlocked.agent.deniedCommand);
      const since = permissionBlocked.agent.permissionBlockedSince ?? null;
      const capped = permissionBlocked.agent.permissionStreakCapped === true;
      const streak = Number.isInteger(permissionBlocked.agent.permissionStreak) ? permissionBlocked.agent.permissionStreak : 1;
      notes.push({
        kind: 'permission-blocked', prNumber, deniedCommand, since, streak, cap: PERMISSION_RETRY_CAP, capped,
        text: `PR #${prNumber}: fixer stopped by a permission denial (${deniedCommand ?? 'denied command not recorded'}) — retrying blindly will hit the same wall; the product needs a sanctioned path or allow rule`
          + (capped ? ` — the blocked-on-permission streak reached the cap (${PERMISSION_RETRY_CAP}); retries are now slowed to one per ${PERMISSION_CAPPED_COOLOFF_MS / 3_600_000} hours until the denied command is allowed` : ''),
      });
    }
    const infraCapped = bound.find((b) => b.agent?.infraStreakCapped === true);
    if (infraCapped) {
      const streak = Number.isInteger(infraCapped.agent.infraStreak) ? infraCapped.agent.infraStreak : INFRA_RETRY_CAP;
      const since = infraCapped.agent.infraStreakSince ?? null;
      notes.push({
        kind: 'infra-retry-exhausted', prNumber, streak, cap: INFRA_RETRY_CAP, since,
        text: `PR #${prNumber}: blocked-on-infra retry streak reached the cap (${INFRA_RETRY_CAP}) — auto-retry`
          + ' continues with a longer cool-off, but a person should check whether the infra issue is real',
      });
    }

    // Released-claim sessions (PR #5492): a live pid whose fix claim was released at this head does not count.
    // Logged with its reason; the unreleased/unknown case falls through to the unchanged liveness ranks.
    const claimRelease = releasedFixClaim(pr);
    for (const b of bound) {
      if (b.agent?.pidAlive === true && isReleasedClaimSession(b.agent, claimRelease)) {
        notes.push({
          kind: 'released-claim-session-ignored', prNumber, pid: Number.isInteger(b.agent.pid) ? b.agent.pid : null,
          sessionId: b.agent.sessionId ?? null, cwd: b.cwd, head: claimRelease.head,
          text: `PR #${prNumber}: ignoring live pid ${b.agent.pid ?? '?'} (${b.cwd}) — its fix claim was released (fix-end at ${String(claimRelease.head).slice(0, 9)}) and no new claim is held, so it is finished work, not live work`,
        });
      }
    }
    const live = assessLiveness(bound, { claimRelease });
    if (live) {
      refuse(live.kind, {
        pid: live.pid, cwd: live.cwd, sha: live.sha, sessionId: live.sessionId, why: live.why,
        ...(live.waitingFor ? { waitingFor: live.waitingFor, startedAt: live.startedAt } : {}),
        // #x9fbg1x — the MORE SPECIFIC reason, when `markBgIsolationStalls` confirmed one; never present
        // otherwise, so an ordinary `awaiting-permission` refusal is byte-identical to before this existed.
        ...(live.stallReason ? { stallReason: live.stallReason } : {}),
      });
      // The permission block is the case that must never be merely refused. Three sessions have held one for
      // 211.4 hours; a refusal buried in a list is how that stayed invisible. It gets its own surfaced note.
      if (live.kind === 'awaiting-permission') {
        const startedMs = startedAtMs(live.startedAt);
        const heldHours = Number.isFinite(startedMs) && now ? Math.round(((now - startedMs) / 3_600_000) * 10) / 10 : null;
        notes.push({
          kind: 'awaiting-permission', prNumber, pid: live.pid, cwd: live.cwd, sessionId: live.sessionId,
          waitingFor: live.waitingFor, startedAt: live.startedAt, heldHours,
          ...(live.stallReason ? { stallReason: live.stallReason } : {}),
          text: `PR #${prNumber}: a session in ${live.cwd} is blocked on "${live.waitingFor}"`
            + `${heldHours == null ? '' : ` for ${heldHours}h`} and nobody is there to answer it — nothing here will advance until a person clears it`
            + (live.stallReason === 'bg-isolation-stall' ? ' (confirmed: Claude Code\'s own EnterWorktree/bgIsolation guard — see we:scripts/lib/dispatch-bg-isolation.mjs)' : ''),
        });
      }
      // xilx617 (epic #4075/#3383) — a LIVE session (never `awaiting-permission`, which already notes above)
      // still working a PR past `liveSessionOverrunMs` also gets a surfaced note. STILL REFUSES — this never
      // kills or reaps the session, mirroring `awaiting-permission`'s own "refuse AND surface" shape. The bound
      // is stated in the text, never the elapsed time, so the SAME episode (keyed on `sessionId`/`pid`, see
      // `noteEpisodeKey`) reads identically on every later tick.
      if (live.kind === 'live-process') {
        const startedMs = startedAtMs(live.startedAt);
        if (Number.isFinite(startedMs) && now && (now - startedMs) >= liveSessionOverrunMs) {
          const boundMin = Math.round(liveSessionOverrunMs / 60_000);
          notes.push({
            kind: 'session-overrun', prNumber, sessionId: live.sessionId, pid: live.pid, startedAt: live.startedAt, boundMin,
            text: `PR #${prNumber}: a session (${live.sessionId ?? live.pid ?? 'unknown'}) has been live past the`
              + ` ${boundMin}-minute bound — still refusing to dispatch a second agent, but a person should check whether it is stuck`,
          });
        }
      }
      continue;
    }

    // ── PHASE, BORROWED. `classifyPr` for the labels, `reduceCheckState` for CI truth. Not re-derived.
    const phase = classifyPr({
      // The planner accepts strings and GraphQL label objects; the board classifier
      // accepts objects only. Never let a live send-back disappear behind an older accept.
      state: pr?.state, labels: labelNames(pr?.labels).map(name => ({ name })), mergeStateStatus: pr?.mergeStateStatus,
      statusCheckRollup: pr?.statusCheckRollup,
    }, requiredChecks);
    const check = reduceCheckState(pr?.statusCheckRollup, requiredChecks);
    const withPhase = { phase, check: check.state, labels: labelNames(pr?.labels) };

    // ── ALREADY-LANDED — its OWN branch, AHEAD OF EVERY OTHER CHECK IN THIS LOOP (`ci-red`, the advisory-fix
    // branch, STACKED-BASE, the generic `OWED` table — every one of them would otherwise dispatch a fixer or a
    // reviewer at a PR with nothing left to change). Live incident, web-everything/web-everything PR #2752: bounced
    // (`review:changes`) AND `merge-status:conflicting`, which — unchecked — hits `isConflictBounce` below and
    // dispatches a mechanical conflict-fix. But every file it touches is already, byte-for-byte, on `main`
    // (carried there by PR #2759, which stacked on #2752's branch and merged first); a fixer would find nothing
    // to repair, and one asked to "resolve the conflict" could revert the carrier PR's later work instead. The
    // verdict (`pr.alreadyLandedInMain`) is computed by the IO shell from PER-FILE BLOB IDENTITY against `main`'s
    // own commit history — see `we:scripts/lib/already-landed-content.mjs`'s own header for why that signal, and
    // not a plain `merge-tree`/current-content diff, is what survives a rebase plus later refinement on `main`.
    // Checked ahead of liveness-derived phase branching but AFTER `stood-down`/liveness themselves (REFUSALS 1
    // and 4 above) — a PR a human has already stood down on, or one a live session is genuinely working, still
    // takes priority over this one; this only pre-empts dispatching FRESH work at an already-landed PR.
    if (pr?.alreadyLandedInMain) {
      const carrierPr = pr.alreadyLandedInMain.carrierPr ?? null;
      refuse('already-landed', {
        ...withPhase, carrierPr,
        why: carrierPr
          ? `every file this PR touches is already byte-identical to a commit on \`${defaultBranch}\` — carried` +
            ` there by #${carrierPr}, which merged first while this PR's own branch was separately rebased.` +
            ' Nothing to fix or review; it should be closed and its backlog card resolved, never dispatched.'
          : `every file this PR touches is already byte-identical to a commit on \`${defaultBranch}\`, though the` +
            ' PR that carried it there could not be attributed with confidence. Nothing to fix or review; it' +
            ' should be closed and its backlog card resolved, never dispatched.',
      });
      continue;
    }

    // ── `promote-draft` (draft-first PRs, operator-approved 2026-09-27) — its OWN branch, ahead of `ci-red`
    // and everything below it, for a draft PR whose required checks are green or held only for review.
    // Such a draft owes exactly one thing — `gh pr ready`, dispatched here as `kind:'promote-draft'` —
    // and nothing else this loop could plan (a review, a fix, a ci-heal) applies to it: `ci-red` cannot also
    // repair a review-owned hold, and {@link dispatchReviewRow}'s own `isDraft` gate would refuse a review
    // dispatch for it anyway. `continue` is therefore exactly as safe here as it is on `already-landed` above.
    //
    // A draft PR whose checks are pending/unchecked or have any other required red falls straight through,
    // deliberately: red-required-check drafts still need `ci-heal` exactly like a ready PR does (a draft is
    // not exempt from CI healing — only from review), and a still-running draft owes nothing at all yet — both
    // of those are the existing branches below, unmodified. Only {@link dispatchReviewRow}'s own gate (not this
    // one) keeps a review from firing for either of those two cases.
    // xu1nixv — the red-main fix PR is promoted at once (it must not sit as a draft while main is red).
    if (pr?.isDraft && (withPhase.check === 'green' || reviewHoldOnlyRed(pr.statusCheckRollup, requiredChecks) || mainFixPriority)) {
      if (labelNames(pr.labels).includes('review-status:draft-withdrawn')) {
        refuse('draft', { ...withPhase, why: 'draft PR is withdrawn — explicit release is required before promotion' });
        continue;
      }
      if (!Array.isArray(pr.comments)) {
        refuse('draft', { ...withPhase, why: 'draft PR comments are missing or malformed — re-read the complete thread before promotion' });
        continue;
      }
      if (isOperatorParked(pr.comments)) {
        refuse('draft', { ...withPhase, why: 'draft PR is operator-parked — explicit release is required before promotion' });
        continue;
      }
      const redTeamHold = labelNames(pr.labels).find(label => ['red-team:blocked', 'red-team:pending'].includes(label));
      if (redTeamHold) {
        refuse('draft', { ...withPhase, why: `${redTeamHold} — a draft held by red team is never promoted` });
        continue;
      }
      dispatch.push({
        ...base, ...withPhase, kind: 'promote-draft',
        why: withPhase.check !== 'green' && mainFixPriority
          ? 'draft PR that owns the fix for red main — promoted at once: every other PR is waiting for it (card xu1nixv)'
          : 'draft PR — required checks are green or held only for review; promote it to ready for review (draft-first PRs, '
          + 'operator-approved 2026-09-27) — nothing else is owed this PR until that happens',
      });
      continue;
    }

    // An earlier operator request survives later mechanical bounces and advisory accepts. Keep the existing
    // stand-down, liveness and already-landed guards above; an unaddressed request belongs to a fixer.
    const operatorRuling = operatorSendBackRuling(pr, noticedRungs(pr.comments, pr.headRefOid));
    if (operatorRuling && String(pr?.state ?? 'OPEN').toUpperCase() === 'OPEN') {
      const attempts = roundAttempts();
      if (attempts >= effectiveRoundCap && !sendBackRound) {
        refuseCapExhausted({ ...withPhase, attempts, cap: effectiveRoundCap, capKind: 'fix',
          why: 'operator send-back remains unaddressed; automatic fix rounds exhausted' }, { allowTakeover: false });
      } else {
        dispatch.push({ ...base, ...withPhase, kind: 'fix', mode: 'ruling-not-addressed',
          findings: operatorRuling.items.length, rulingNotAddressed: operatorRuling,
          ...(attempts >= effectiveRoundCap ? sendBackRoundFields : {}),
          why: attempts >= effectiveRoundCap ? sendBackRoundWhy : 'operator send-back not yet addressed after a fixer had its chance' });
      }
      continue;
    }

    const noCode = isNoCodeRearmAnswer(operatorAnswer)
      ? noCodeRearmPlan({ comments: pr.comments, headRefOid: pr.headRefOid,
        labels: Array.isArray(pr.labels) ? pr.labels.map(l => typeof l === 'string' ? l : l?.name) : pr.labels })
      : { state: 'none' };
    if (noCode.state === 'ready') {
      dispatch.push({ ...base, kind: 'rearm-no-code', expectHead: pr.headRefOid, answerId: noCode.answerId, why: noCode.why });
      continue;
    }
    if (noCode.state === 'held' || noCode.state === 'spent') {
      // Only the original window is held. `none` falls through after a new head,
      // verdict or fix claim. Same-window exits: clear the named hold, repair
      // unreadable evidence, or post a replacement answer to the named stand-down.
      const kind = noCode.state === 'held' ? 'no-code-rearm-held' : 'no-code-rearm-spent';
      refuse(kind, { why: noCode.why, answerId: noCode.answerId });
      notes.push({ kind, prNumber, answerId: noCode.answerId,
        text: `PR #${prNumber}: ${noCode.why} (answer ${noCode.answerId ?? 'unknown'}); a fresh answer is needed` });
      continue;
    }

    // ── `restore-review-label` (LIVE INCIDENT 2026-10-03/04, PR #3830 — an approval-time prevention-card PR) —
    // an OPEN, GREEN, non-draft `lane/*` PR carrying NO `review:*` label (and no `ready-to-merge` landing-gate
    // label either) is in limbo forever: `classifyPr` reads phase `open` ("no hold recorded"), the generic table
    // answers `nothing-owed`, and no daemon ever owns it. The producer (`pr-land --label-on-green`) exits
    // WITHOUT any label when its green-wait ends red/timeout/behind, and the fix daemon later heals the red —
    // leaving a green PR nobody labelled. Owed here: the neutral hand-off label `review:pending`, applied by the
    // promote-draft pass's sibling half (`promote-draft-pr-dispatch.mjs`), so the ordinary review path owns it.
    // Deliberately NOT gated on AI authorship (the commit list of a drain-rebased lane carries merge commits
    // from other authors, which made `missingReviewLabel` read false on #3830 itself).
    // xpd70wx — plateau-app#217: a lane PR STACKED on another lane's branch (base is not `defaultBranch`) never
    // gets its required checks run (they run once the base lands and the drain retargets it), so it is never
    // `green` and the branch below never fired: it sat with no `review:*` label and no owner. A stacked lane PR
    // whose checks are not red is owed the same neutral `review:pending`; review itself still waits on CI via
    // {@link reviewChecksAllow}, exactly as for a labelled stacked PR.
    const stackedLanePr = typeof pr?.baseRefName === 'string' && pr.baseRefName.startsWith('lane/') && pr.baseRefName !== defaultBranch;
    if (reviewLabelHeal !== 'off' && phase === 'open' && !pr?.isDraft && (withPhase.check === 'green' || (stackedLanePr && withPhase.check !== 'red'))
        && String(pr?.headRefName ?? '').startsWith('lane/')
        && !withPhase.labels.some((l) => l.startsWith('review:') || l === 'ready-to-merge')
        && greenSettledForRestoreGrace(pr?.statusCheckRollup, now)) {
      dispatch.push({
        ...base, ...withPhase, kind: 'restore-review-label', label: 'review:pending',
        why: 'open lane PR, every required check is green, and it carries no review:* (or ready-to-merge) label — '
          + 'nothing would ever own it; apply review:pending so the ordinary review path picks it up',
      });
      continue;
    }
    // ── `restore-review-label`, ORPHANED-FIXING variant (R502 item 4; LIVE 2026-11-03, PR #6319). A fixer set
    // `review-status:fixing`, then died or finished without pushing or re-arming: the PR carries that tag and NO
    // `review:*` / `ready-to-merge` label, no live fixer holds the claim (a live session or `pr.fixClaim` refused
    // above), and no verdict names the current head - so no daemon owned it and the old rules skipped it (phase is
    // not `open`). Owed: the neutral `review:pending`. Not gated on CI state (ownership, not readiness: review itself
    // waits on CI via reviewChecksAllow) but only under policy `stuck`, past the same grace as the sibling variants and
    // only with a readable check timestamp. Unknown head fails closed; any verdict judging the head (accept, changes,
    // advisory) means a verdict exists.
    if (reviewLabelHeal === 'stuck' && !pr?.isDraft && (pr?.state ?? 'OPEN') === 'OPEN'
        && String(pr?.headRefName ?? '').startsWith('lane/')
        && withPhase.labels.includes('review-status:fixing')
        && !withPhase.labels.some((l) => l.startsWith('review:') || l === 'ready-to-merge')
        && !(pr?.fixClaim && pr.fixClaim.who) && !pr?.fixClaimUnknown
        && Array.isArray(pr?.comments) && Number.isFinite(now) && now > 0
        && typeof pr?.headRefOid === 'string' && pr.headRefOid
        && parseReviewedSha(pr?.comments) !== pr.headRefOid.toLowerCase()
        && !(Array.isArray(pr?.comments) && pr.comments.some((c) => isReviewVerdictComment(c) && verdictJudged(c, pr.headRefOid.toLowerCase())))
        // Fail closed on the grace: with no readable check timestamp the PR's age is unknown, so it is not yet an orphan.
        && (Array.isArray(pr?.statusCheckRollup) ? pr.statusCheckRollup : []).some((c) => Number.isFinite(Date.parse(c?.completedAt)))
        && greenSettledForRestoreGrace(pr?.statusCheckRollup, now)) {
      dispatch.push({
        ...base, ...withPhase, kind: 'restore-review-label', label: 'review:pending', variant: 'orphaned-fixing',
        why: 'review-status:fixing is the only tag left: no review:* label, no live fixer claim and no verdict for the '
          + 'current head - nothing owns this PR; re-arm review:pending so the review path picks it up',
      });
      continue;
    }
    // ── `restore-review-label`, STUCK variant (LIVE 2026-10-04, PR #3902). A `ready-to-merge` lane PR with NO
    // review:* label skipped review only because the drain's escalation pass would score it at land time — but
    // that pass scores MERGE CANDIDATES (every required check green). #3902 got `ready-to-merge` from the drain's
    // green-`test` stamp, then a second push turned `soak-replay-gate` red: never a candidate, so never scored,
    // so never reviewed, and the fix daemon only re-posted a `review-label-missing` note. Past the grace, such a
    // PR is owed the same neutral `review:pending` (the promote-draft half strips the contradictory
    // `ready-to-merge` when it writes). Policy `reviewLabelHeal` (env `WE_REVIEW_LABEL_HEAL`): `stuck` (default)
    // adds this variant; `green` keeps only the branch above; `off` disables both.
    if (reviewLabelHeal === 'stuck' && !pr?.isDraft && (pr?.state ?? 'OPEN') === 'OPEN' && withPhase.check === 'red'
        && String(pr?.headRefName ?? '').startsWith('lane/')
        && withPhase.labels.includes('ready-to-merge')
        && !withPhase.labels.some((l) => l.startsWith('review:'))
        && isAiGeneratedPr(pr)
        && greenSettledForRestoreGrace(pr?.statusCheckRollup, now)) {
      dispatch.push({
        ...base, ...withPhase, kind: 'restore-review-label', label: 'review:pending', variant: 'stuck',
        why: 'ready-to-merge lane PR with a red required check and no review:* label — the drain only scores '
          + 'review escalation for merge candidates, so nothing would ever review it; apply review:pending',
      });
      continue;
    }

    // Card 278, #5172: published red without a review label has no daemon owner.
    if (unlabeledRedAgentPr === 'review-label' && reviewLabelHeal !== 'off'
        && (pr?.state ?? 'OPEN') === 'OPEN' && !pr?.isDraft
        && ['open', 'queued'].includes(phase) && String(pr?.headRefName ?? '').startsWith('lane/')
        && isAiGeneratedPr(pr) && !withPhase.labels.some(l => l.startsWith('review:'))
        && (withPhase.check === 'red' || withPhase.labels.some(l => ['status:ci-red', 'ci:failed'].includes(l)))
        && greenSettledForRestoreGrace(pr?.statusCheckRollup, now)) {
      dispatch.push({ ...base, ...withPhase, kind: 'restore-review-label', label: 'review:pending',
        variant: 'stuck', rule: 'unlabeled-red',
        why: `agent PR reads ci-red but has no review:* label, so no daemon owns it (phase ${phase} answers nothing-owed); apply review:pending so the review path owns it; real red CI then routes to ci-heal` });
      continue;
    }

    // A required `review-gate` is red by design while a review label is held, so a `ci-red` PR whose ONLY
    // failing required check is `review-gate` must not be healed (ci-heal cannot clear it; it would re-run
    // every tick). Deliberately narrow: only the `ci-red` phase, and only when `review-gate` is the sole
    // affected check. Any other failing required check, and every non-`ci-red` phase (a bounced PR owed a
    // fixer, an advisory-fix PR), falls through so its repair ownership is intact; review emission is
    // already gated separately by {@link reviewChecksAllow}.
    const reviewCi = reviewCiGate({ headSha: pr?.headRefOid, requiredChecks, checks: pr?.statusCheckRollup, rowsHead: pr?.rowsHead, rowsComplete: pr?.rowsComplete === true });
    // LIVE INCIDENT 2026-10-04, PR #3833: `classifyPr` ranks `review:human` ('needs-human') ABOVE `ci-red`, so a
    // `review:human` PR with a genuinely red required check never entered the `ci-red` branch below — the
    // main-red watch logged "owed a ci-heal" and the review row logged `review-ci`, and NOBODY planned the heal
    // (9 h, zero dispatches). A CI repair is not a review decision: ci-heal never touches a `review:*` label, so
    // the human hold must not exclude it. Only a COMPLETED red (`check.state === 'red'`) opts a needs-human PR in —
    // pending/unchecked stay with the review path exactly as before.
    const humanHandoffAdvisory = reason => {
      if (advisoryReviewOnHumanHandoff !== 'on'
          || !withPhase.labels.some(l => ['review:human', 'review:pending'].includes(l))) return;
      const { headSha, advisoryIsCurrent, alreadyReviewed, unpinnedAdvisory } = advisoryHeadState(pr);
      if (!headSha || advisoryIsCurrent || alreadyReviewed || unpinnedAdvisory) return;
      const folded = foldReviewRefusalInto(refusals[refusals.length - 1], withPhase, 'humanHandoffAdvisory');
      // Card 273, #5157: review-pr INVARIANT 2 never accepts a review:human PR.
      dispatchReviewRow({ pr, requiredChecks, withPhase, base, attempts: roundAttempts(),
        roundCap: effectiveRoundCap, now, refuse: folded, refuseCapExhausted: capExhaustedVia(folded), dispatch,
        extra: { humanHandoffAdvisory: true }, advisoryReview: { head: headSha, reason,
          // A review-hold advisory waives only the held gate: any other required check still pending/red keeps the CI wait.
          ciWaived: reason !== 'review-hold' || reviewHoldCiWaivable({ pr, requiredChecks }),
          why: reason === 'human-handoff'
            ? 'ci-heal handed this head to a human, so one advisory AI review runs so the human gets its verdict; it never accepts a review:human PR'
            : 'review holds handed this head to review, so one advisory AI review supplies its verdict; it never accepts a review:human PR' } });
    };
    const bouncedRealRed = isBouncedRealRed({ pr, phase, check, requiredChecks });
    // At the review-fix cap an unused operator-directed round still belongs to the existing fix path below.
    // Routing it through CI healing would refuse at the cap before that path can carry the allowance.
    const ciRepairOwed = phase === 'ci-red' || (phase === 'needs-human' && check.state === 'red')
      || (bouncedRealRed && !(sendBackRound && roundAttempts() >= effectiveRoundCap));
    if (!(advisoryReviewOnHumanHandoff === 'on' && withPhase.labels.some(l => ['review:human', 'review:pending'].includes(l))) && ciRepairOwed && reviewCi.reason === 'required-review-gate-conflict'
        && reviewCi.affected.every(row => row.name === 'review-gate')) {
      refuse('review-ci', { ...withPhase, ci: reviewCi, why: 'required review-gate must succeed before review; resolve the review-dependent required-check configuration' });
      continue;
    }

    // ── `ci-red` (multi-repo slice 7) — its OWN branch, ahead of the generic `OWED`/`OWED_ELSEWHERE` table,
    // because it needs neither of that table's two remaining checks: REFUSAL 2 ("no findings, no fixer") does
    // not apply — a red required check IS the finding, there is no reviewer thread to count — and the cap is
    // its OWN durable floor ({@link countCiHealComments}, one marker comment per completed heal, #2666), never
    // `roundCap`'s rearm/advisory counters (see {@link CI_HEAL_ROUND_CAP}'s own docblock for why the two caps
    // stay separate). Capability (does THIS repo's profile allow a CI-heal at all?) is deliberately NOT checked
    // here, for the same reason `fix` is never capability-checked in this file either: this pass decides what
    // is owed from the PR alone, and leaves "can this repo's worker actually do it" to the dispatcher that
    // reads this plan (`we:scripts/operations/ci-heal-pr-dispatch.mjs#runReconcileCiHealDispatch`, mirroring
    // `reconcile-fix-dispatch.mjs#runReconcileFixDispatch`'s own capability gate for `fix`).
    // #101 — LIVE PR #4141: an operator send-back with a body is owed a FIXER, not another ci-heal (which the loop
    // guard / timeout-evidence refusal then held with nobody working it). Authenticated by comment author in
    // {@link operatorFixBudget}, never by text; one-shot; counted against the round grants; the loop guard stays
    // for automatic ci-heals.
    // Only an authenticated, current-head marker creates this finding. All earlier safety/liveness
    // holds still win. Diff uncertainty preserves fixer admission but never authorizes refresh.
    // The holds that are NOT an earlier `continue` are checked here: a PR that is not OPEN, is a draft, is parked
    // for a human (`review:human`) or is held by red team gets no MQ recovery and falls through to its ordinary rule.
    const mqHeld = pr?.mergeStateStatus !== 'CLEAN' || String(pr?.state ?? 'OPEN').toUpperCase() !== 'OPEN' || pr?.isDraft === true
      || withPhase.labels.some(label => ['review:human', 'red-team:blocked', 'red-team:pending'].includes(label));
    const mqIdentity = { repo: ghRepoSlug(repo), pr: prNumber, head: pr.headRefOid };
    const mqRoute = mqHeld ? null : (Array.isArray(pr.comments) ? pr.comments : [])
      .map(comment => parseMqFailureRoute({ comment, expected: mqIdentity }))
      .filter(route => route && !route.stale).at(-1);
    const mqRecovery = admitMqFailureRoute({ ...mqIdentity, route: mqRoute,
      changedFiles: { ...mqIdentity, files: base.files, complete: Array.isArray(base.files) && pr.filesComplete === true } });
    if (mqRecovery) {
      const attempts = roundAttempts();
      if (attempts >= effectiveRoundCap) {
        refuseCapExhausted({ ...withPhase, attempts, cap: effectiveRoundCap, capKind: 'fix',
          why: 'MQ failure recovery fix rounds exhausted; operator inspection required' }, { allowTakeover: false });
      } else {
        dispatch.push({ ...base, ...withPhase, kind: 'fix', mode: 'mq-failure-recovery', findings: 1,
          attempts, cap: effectiveRoundCap, mqFailureRecovery: mqRecovery,
          why: 'Authenticated current-head merge-queue failure evidence requires recovery' });
      }
      continue;
    }

    const sendBack = (phase === 'needs-human' ? operatorSendBackAfterReview(pr) : null)
      ?? ((ciRepairOwed || (phase === 'bounced' && !withPhase.labels.includes(CONFLICT_LABEL)))
        ? operatorSendBackRearm(pr, operatorBudget) : null);
    if (sendBack) {
      const attempts = roundAttempts();
      if (attempts >= effectiveRoundCap) {
        refuseCapExhausted({
          ...withPhase, attempts, cap: effectiveRoundCap, capKind: 'fix',
          why: `the PR's own durable attempt count is ${attempts} against a cap of ${effectiveRoundCap} — the operator send-back re-arm is exhausted and a person must take it`,
        }, { allowTakeover: false }); // the operator's must-fix body is not carried by a takeover row: a person reads it.
        continue;
      }
      dispatch.push({
        ...base, ...withPhase, kind: 'fix', mode: 'operator-send-back', findings: 1, attempts, cap: effectiveRoundCap,
        operatorSendBack: sendBack,
        why: `operator send-back by @${sendBack.login} with a must-fix body — re-armed once as a fix (operator re-arm)`,
      });
      continue;
    }

    // ── CODEQL-HELD PR (card x8cnbii) — LIVE 2026-10-08, PR #4370: ready-to-merge + review:accepted (phase `queued`)
    // with every REQUIRED check green, but the drain refuses to land it because its non-required `CodeQL` check
    // failed (`drainBlocksOnCodeQL`). Phase `queued` answers `nothing-owed`, so the drain skipped it every pass and
    // nobody owned the repair. A PR the drain holds for CodeQL is owed a ci-heal (reason `codeql`), with the alert
    // (rule/file/line/message from the check-run annotations, attached by `reconcile-pass.mjs#enrichPrsWithCodeQL`)
    // carried on the row for the brief. `pr.codeqlFailure` exists ONLY when the drain gate is on, so turning the
    // gate off turns this off with it. Bounded by the SAME durable ci-heal cap and head-scoped escalation as a red
    // required check; every cap/escalation outcome is a logged refusal, never a silent skip.
    // ── BLOCKED ON A CANCELLED REQUIRED CHECK — LIVE 2026-10-09, PR #4651: a re-run of an OLDER `soak-replay-gate` run
    // cancelled the NEWER run on the same head through its concurrency group. GitHub judges a check by its newest check
    // suite, so it held the PR `BLOCKED`; the rollup collapse picks the latest `completedAt` (the green re-run), so the PR
    // read `queued` → `nothing-owed`, and the drain skipped it as "owned by the ci-heal / review daemons". Nobody owned
    // the re-run. A queued PR GitHub holds BLOCKED whose only red is an infra-cancelled newest-suite run (the evidence
    // reader judges `authoritativeCheckRuns` and refuses while any run is still in flight) gets a mechanical re-run,
    // bounded to {@link BLOCKED_CANCELLED_RERUN_CAP} per head; past the cap it is a surfaced note, never a silent skip.
    const blockedCancelledRepairOwed = !ciRepairOwed && phase === 'queued' && String(pr?.mergeStateStatus ?? '').toUpperCase() === 'BLOCKED'
      && pr?.timeoutRetry?.eligible && pr.timeoutRetry.infraCancelled
      && pr.timeoutRetry.head === pr.headRefOid && pr.timeoutRetry.pr === prNumber;
    const reviewHoldRed = ciRepairOwed
      && withPhase.labels.some(l => ['review:human', 'review:pending', 'review:changes', 'review:held-mechanical'].includes(l))
      && reviewHoldGatesOnlyRed(pr?.statusCheckRollup, requiredChecks);
    const timeoutRepairOwed = (ciRepairOwed && !reviewHoldRed) || blockedCancelledRepairOwed || (phase === 'queued' && pr?.codeqlFailure);
    // An old live/unknown run cannot be expired safely. Bound the quiet hold across every retry branch;
    // a completed lost request still re-plans below so the dispatcher can expire it before escalating.
    // Pending state only gates CI repair: green checks must retain their review and queued handling.
    const pendingBudget = pr.timeoutRetryBudget;
    const pendingAge = now - Date.parse(pendingBudget?.pendingSince);
    const pendingWindow = Number(process.env.WE_TIMEOUT_RETRY_PENDING_ESCALATE_MS) || TIMEOUT_RETRY_PENDING_ESCALATE_MS;
    if (timeoutRepairOwed && pendingBudget?.pending && (pendingBudget.reason || !Number.isFinite(pendingAge) || pendingAge < 0 || !(now > 0)
        || (pendingAge >= pendingWindow && hasLiveCheck(pr, { requiredChecks, now })))) {
      const why = `PR #${prNumber}: timeout retry needs your decision — ${pendingBudget.reason ?? (!Number.isFinite(pendingAge) || pendingAge < 0 || !(now > 0)
        ? 'request outcome remains unresolved without a usable timestamp'
        : 'request unresolved past the pending window and the run is live or the rollup is incomplete')}; no further rerun or heal is safe`;
      refuse('ci-heal-escalated', { ...withPhase, why });
      notes.push({ kind: 'timeout-retry-needs-human', prNumber, text: why });
      continue;
    }
    if (pr.timeoutRetryBudget?.credentialBlocked === true && (timeoutRepairOwed || pr.owedCiRerunRetry?.eligible === true)) {
      const why = `PR #${prNumber}: timeout retry needs your decision — GitHub refused the CI re-run for ${pr.timeoutRetryBudget.credentialCallers.join(', ')} (Resource not accessible by integration, HTTP 403: the App lacks actions: write) and no other caller re-ran it; no further rerun or heal is safe`;
      refuse('ci-heal-escalated', { ...withPhase, why });
      notes.push({ kind: 'timeout-retry-needs-human', prNumber, text: why });
      continue;
    }
    let blockedCancelledHealOwed = false;
    if (blockedCancelledRepairOwed) {
      const budget = pr.timeoutRetryBudget;
      // A job cancelled after a long run brings its own, smaller number of repeats.
      const cap = Math.min(BLOCKED_CANCELLED_RERUN_CAP, pr.timeoutRetry?.cap ?? BLOCKED_CANCELLED_RERUN_CAP);
      if (rerunInFlight(pr, { budget, requiredChecks, now })) {
        refuse('ci-timeout-rerun-in-flight', { ...withPhase,
          why: `PR #${prNumber}: GitHub holds it BLOCKED on a cancelled required check; a re-run was already requested and its result is not observed yet` });
        continue;
      }
      const spent = budget?.confirmed === undefined ? undefined : budget.confirmed + (budget.rejected ?? 0);
      if (spent !== undefined && spent < cap) {
        dispatch.push({ ...base, ...withPhase, kind: 'ci-timeout-rerun', variant: 'blocked-cancelled',
          timeoutRetry: { ...pr.timeoutRetry, cap },
          why: `GitHub holds this queued PR BLOCKED on a required check whose newest run on head \`${String(pr.headRefOid).slice(0, 8)}\` is CANCELLED`
            + ` (no newer run in flight) — mechanical re-run ${spent + 1}/${cap}, no heal budget` });
        continue;
      }
      // Long cancellations get one rerun, then the ordinary guarded heal path when a verified required
      // job can authorize it. Evidence is deduplicated per run: a shard can hide its required aggregate.
      // In that case keep the operator handoff below, rather than stranding the head at no-failing-check.
      blockedCancelledHealOwed = pr.timeoutRetry.cancelledShard === true && spent >= cap
        && splitFailingChecks(blockedCancelledHealRollup(pr), requiredChecks).required.length > 0;
      if (spent !== undefined && !blockedCancelledHealOwed) {
        const text = `PR #${prNumber}: GitHub still holds it BLOCKED on a cancelled required check after ${spent}/${cap} re-runs on this head — a person must look`;
        refuse('cap-exhausted', { ...withPhase, attempts: spent, cap, why: text });
        notes.push({ kind: 'blocked-cancelled-rerun-exhausted', prNumber, attempts: spent, cap, text });
        continue;
      }
    }

    // `hold` (PR #5082): the drain-number hold's facts, so a CodeQL heal planned under it keeps those numbers.
    const planCodeqlHeal = (hold = {}) => {
      const escalation = latestCiHealEscalationForHead(pr?.comments, base.headRefOid, { baseHead: pr?.escalationBaseHead ?? null,
        recheck: verdictSettings.recheckNotCiBreak, voidNeedsHuman: verdictSettings.voidNeedsHumanWhenCiGreen });
      const healBudget = healBudgetFor(pr, { onlyReason: codeqlOwnBudget ? 'codeql' : null });
      const healAttempts = healBudget.chargeable;
      if (escalation) {
        refuse('ci-heal-escalated', {
          ...withPhase, headSha: escalation.headSha,
          why: `the drain holds this PR for a failed CodeQL check, but ci-heal already escalated this exact head (\`${escalation.headSha}\`, ${escalation.outcome}) — nothing further is owed until a new push changes the head`,
        });
      } else if (healAttempts >= ciHealCap) {
        refuse('cap-exhausted', {
          ...withPhase, attempts: healAttempts, cap: ciHealCap, ciHealBudget: healBudget.log,
          why: `the drain holds this PR for a failed CodeQL check, and its durable CI-heal count is ${healAttempts} against a cap of ${ciHealCap} — auto-heal is exhausted here and a person must take it`,
        });
        notes.push({
          kind: 'ci-heal-exhausted', prNumber, attempts: healAttempts, cap: ciHealCap, lastFailureReason: 'CodeQL (drain gate)', ciHealBudget: healBudget.log,
          text: `PR #${prNumber}: ci-heal attempts exhausted (${healAttempts}/${ciHealCap}) — auto-heal cannot clear the CodeQL alert the drain is holding this PR for; a person must take it over. Last failure: CodeQL (drain gate)`,
        });
      } else {
        const admission = admitCiHeal({ reason: 'codeql', codeqlFailure: pr.codeqlFailure });
        if (!admission.admitted) {
          refuse(admission.reason, { ...withPhase, why: admission.why });
          return;
        }
        console.error(`ci-heal admission admitted classes=[${admission.classes.join(',')}] basis=${admission.basis}`);
        dispatch.push({
          ...base, ...withPhase, ...hold, admission, kind: 'ci-heal', reason: 'codeql', attempts: healAttempts, codeql: pr.codeqlFailure, ciHealBudget: healBudget.log,
          why: `the drain refuses to land this PR because its CodeQL check failed (${(pr.codeqlFailure.alerts ?? []).length} alert(s)), nothing live is working it, and ${healAttempts} of ${ciHealCap} CI-heal attempts are spent`
            + (hold.owedMainRule ? `; test's hand-picked-NNN errors are drain-assigned (${hold.owedMainRule.nums.map(n => `#${n}`).join(', ')}) and must be left alone` : ''),
        });
      }
    };
    if (!ciRepairOwed && phase === 'queued' && pr?.codeqlFailure) {
      planCodeqlHeal();
      continue;
    }

    const heldGates = ciRepairOwed ? splitFailingChecks(pr?.statusCheckRollup, requiredChecks).required : [];
    if (reviewHoldRed) {
      refuse('review-hold-red', { ...withPhase, why: `review daemon owns held gates: ${heldGates.join(', ')}` });
      // An admitted advisory owns a repair next. Keep the existing finding/cap/ruling
      // guards below reachable, without healing held gates or dispatching a second review.
      if (!reviewHoldAdvisoryFixOwed(phase, withPhase.labels)) {
        humanHandoffAdvisory('review-hold');
        continue;
      }
    }
    if ((ciRepairOwed && !reviewHoldRed) || blockedCancelledHealOwed) {
      // The numbering proof covers only the `test` job: any other failing required check keeps its ci-heal.
      const onlyTestRed = (r => r.length === 1 && r[0] === 'test')(splitFailingChecks(pr?.statusCheckRollup, requiredChecks).required);
      const owedMainRuleHold = !!(pr?.owedMainRule?.owed && pr.owedMainRule.ownsRepair === true && pr.owedMainRule.head === pr?.headRefOid && pr.mergeStateStatus !== 'DIRTY' && !pr.isCrossRepository && /^lane\/.+/.test(pr.headRefName ?? ''));
      // When another check keeps the ci-heal, the healer is told to leave `test`'s drain-assigned numbers alone.
      const owedMainRuleFact = owedMainRuleHold ? { owedMainRule: { check: 'test', nums: [...(pr.owedMainRule.nums ?? [])] } } : {};
      if (owedMainRuleHold && onlyTestRed) {
        // The drain also enforces CodeQL (not a required check): a failed CodeQL keeps its own heal under the hold.
        if (pr?.codeqlFailure) { planCodeqlHeal(owedMainRuleFact); continue; }
        refuse('owed-main-rule', { ...withPhase, why: `the required check failed only on the hand-picked-NNN rule for card number(s) the drain itself assigned (${(pr.owedMainRule.nums ?? []).map(n => `#${n}`).join(', ')}); owed a refresh once main accepts drain-numbered cards (drain-branch-numbering-ci-v1), never a ci-heal that would revert the number` });
        continue;
      }
      // we:backlog/x9wz0ir-*.md (#4075/#3383) — LIVE INCIDENT 2026-09-25: PRs #2635/#2636 are BOTH `owed-ci-
      // rerun` (their required check failed inside one of `main`'s own red windows) AND `mergeStateStatus:
      // 'DIRTY'` (real conflicts with `main`, confirmed live via `gh pr view --json mergeStateStatus,mergeable`
      // → `DIRTY`/`CONFLICTING` for both). `owed-ci-rerun`'s whole premise is "a MECHANICAL rebase onto main
      // clears this" (`ci-red-recovery-watch.mjs#planMainRedRebases`'s own `rebase-onto-main` dispatch, via
      // `rebaseDropManifest`) — that premise is FALSE for a DIRTY PR: a no-checkout rebase cannot resolve a
      // real conflict, so refusing `owed-ci-rerun` here left these two PRs stuck forever (no rebase watch can
      // ever clear them, and this refusal pre-empted the only OTHER path — `ci-heal`, which DOES rebase/merge
      // main AND resolve the conflict — from ever being planned for them). `merge === 'DIRTY'` is read straight
      // off `pr.mergeStateStatus`, the SAME field `classifyPr` above already reads for the `conflicted` phase;
      // it just never gets there for a PR whose checks are ALSO failing, since `classifyPr`'s `ci-red` check
      // runs first (see that function's own precedence). Skipping `owed-ci-rerun` for a DIRTY PR falls straight
      // through to the ordinary `ci-heal` cap-check/dispatch below — the correct owner once a mechanical rebase
      // cannot possibly succeed.
      const mergeDirty = String(pr?.mergeStateStatus ?? '').toUpperCase() === 'DIRTY';
      // x5uqim1 follow-up (#4075/#3383), 2026-09-25 18:55 ET: `owed-ci-rerun`'s whole premise is "a MECHANICAL
      // rebase clears this" — which is no longer true once that rebase has already been tried and capped
      // against this exact head sha (`we:scripts/conveyor/main-red-recovery.mjs#countRebaseOntoMainComments`,
      // counted straight off `pr.comments` — already part of this pass's own input, no new IO shell wiring
      // needed). Read the SAME way `mergeDirty` above is: a fact about THIS pr object, not a re-derivation.
      // Without this, a rebase that keeps failing for a non-conflict reason (a push race, a transient `gh`
      // error — a REAL conflict already escapes via `mergeDirty` above) would have refused `owed-ci-rerun`
      // forever, since `isPrCiFailureOwedRerun` itself has no notion of "already tried and gave up".
      const rebaseCapExhausted = countRebaseOntoMainComments(pr?.comments, pr?.headRefOid) >= DEFAULT_MAX_REBASE_RETRIES_PER_SHA;
      // we:backlog/x5uqim1-*.md — LIVE INCIDENT 2026-09-25 (see `main-red-recovery.mjs`'s own header for the
      // full measured shape): a required check that failed only because `main`'s own CI was red at that moment
      // is not this PR's own defect. Checked BEFORE the `ci-heal` cap below (and skips it entirely) — this is
      // not one more round spent against that cap, it is a DIFFERENT job this pass does not run itself
      // (`we:scripts/conveyor/ci-red-recovery-watch.mjs` does), the same "owed elsewhere, never dispatched
      // here" shape `OWED_ELSEWHERE` already uses for a `conflicted` PR.
      // landing-freeze fix (2026-09-27) — LIVE INCIDENT: PR #2790 fixed a `daemon-soak` regression that had sat
      // on `main` unseen (the job was `pull_request`-only before it, so `main`'s own CI runs stayed `success`
      // right through the regression — no red window ever opened to attribute against retroactively), leaving
      // #2748/#2783/#2784 `cap-exhausted` and #2788/#2789 about to be handed yet another `ci-heal` for code that
      // was never broken. `isPrCiFailureOwedRerun`'s new green-check path (see its own docblock) catches exactly
      // this: `requiredCheckName` now passes on main's own latest completed run, independent of any red-window
      // attribution. Checked in the SAME call, BEFORE the `ci-heal` cap below, exactly like the red-window path —
      // a PR already sitting `cap-exhausted` from burning its heal count on main's own now-fixed regression is
      // NOT re-capped or specially reset: the cap is simply never consulted on this path, so the very next tick
      // this fires it reads `owed-ci-rerun` instead, with no separate "re-arm" bookkeeping needed.
      // xu1nixv — never tell the red-main fix PR to wait for main to recover: main is waiting for IT. EXCEPT
      // (live 2026-10-08 ~00:10Z, #4522/#4532) a fix PR whose every failing job is a main cause ANOTHER fix PR fixes:
      // that failure is not its own (no ci-heal); it waits for the other fix, or — when the fix PRs wait on each
      // other — for the ONE combine session the health watch sends (`main-ci-red-core.mjs#planCombinedFix`).
      const fixHold = mainFixPriority ? mainFixHeldFor(prNumber, mainRedPriority) : null;
      if (fixHold || (!mainFixPriority && !mergeDirty && !rebaseCapExhausted && isPrCiFailureOwedRerun({
        comments: pr?.comments, headSha: pr?.headRefOid,
        requiredCheckCompletedAt: base.requiredCheckCompletedAt,
        aheadBy: base.aheadByOnMain,
        mainRedWindows,
        failingCheckName: base.requiredCheckName,
        mainLatestCheckRuns,
        prContainsMainGreenSha: base.prContainsMainGreenSha,
        mergeBaseCheckRuns: base.mergeBaseCheckRuns,
        mergeBaseRunConclusion: base.mergeBaseRunConclusion,
        mainFixedSignature: base.mainFixedSignature,
      }))) {
        if (fixHold) {
          refuse(fixHold.kind, { ...withPhase, why: fixHold.why });
          if (withPhase.labels.includes('review:pending')) {
            const foldRefusal = foldReviewRefusalInto(refusals[refusals.length - 1], withPhase, 'owedCiRerun');
            dispatchReviewRow({
              pr, requiredChecks, withPhase, base, attempts: roundAttempts(), roundCap: effectiveRoundCap, now,
              refuse: foldRefusal, refuseCapExhausted: capExhaustedVia(foldRefusal), dispatch,
              extra: { owedCiRerun: true },
            });
          }
          continue;
        }
        let owedRerunSpent = false;
        const retry = pr.owedCiRerunRetry;
        // Same still-running guard as the `stale-ci-rerun` branch: a live run rejects the re-run and burns the budget.
        const rerunLive = hasLiveCheck(pr, { requiredChecks, now });
        if (owedCiRerun.rerun === 'on' && pr.mainGreenNow?.red === false && !rerunLive
            && retry?.eligible && retry.head === pr.headRefOid && retry.pr === prNumber) {
          const foldReview = row => {
            if (!withPhase.labels.includes('review:pending')) return;
            const foldRefusal = foldReviewRefusalInto(row, withPhase, 'owedCiRerun');
            dispatchReviewRow({
              pr, requiredChecks, withPhase, base, attempts: roundAttempts(), roundCap: effectiveRoundCap, now,
              refuse: foldRefusal, refuseCapExhausted: capExhaustedVia(foldRefusal), dispatch,
              extra: { owedCiRerun: true },
            });
          };
          const budget = pr.timeoutRetryBudget;
          if (rerunInFlight(pr, { budget, requiredChecks, now })) {
            refuse('ci-timeout-rerun-in-flight', { ...withPhase,
              why: 're-run of the failed required jobs already requested on this head; result not observed yet' });
            foldReview(refusals[refusals.length - 1]);
            continue;
          }
          const spent = budget?.confirmed === undefined ? undefined : budget.confirmed + (budget.rejected ?? 0);
          const cap = owedCiRerun.maxRerunsPerHead * retry.jobs.length;
          if (spent < cap) {
            const names = splitFailingChecks(pr.statusCheckRollup, requiredChecks).required.join(', ');
            dispatch.push({ ...base, ...withPhase, kind: 'ci-timeout-rerun', variant: 'owed-ci-rerun',
              timeoutRetry: { ...retry, cap },
              why: `main is green again (CI success on ${String(pr.mainGreenNow.sha).slice(0, 9)} at ${pr.mainGreenNow.at}); required check(s) ${names} failed while main was red — mechanical re-run of the failed jobs ${spent + 1}/${cap} on head ${pr.headRefOid.slice(0, 8)}, no heal budget` });
            foldReview(dispatch[dispatch.length - 1]);
            continue;
          }
          if (spent >= cap) {
            owedRerunSpent = true;
            notes.push({ kind: 'owed-ci-rerun-spent', prNumber, attempts: spent, cap,
              text: `PR #${prNumber}: failed required jobs remain red after ${spent}/${cap} re-runs on this head with main green — ordinary ci-heal is owed` });
          }
        }
        if (!owedRerunSpent) {
          // ONE shared classifier — `via` names why (same call the ci-red-recovery-watch makes).
          const viaClass = classifyMainDefect({
            comments: pr?.comments, headSha: pr?.headRefOid, requiredCheckCompletedAt: base.requiredCheckCompletedAt,
            mainRedWindows, failingCheckName: base.requiredCheckName, mainLatestCheckRuns,
            prContainsMainGreenSha: base.prContainsMainGreenSha, mergeBaseCheckRuns: base.mergeBaseCheckRuns,
            mergeBaseRunConclusion: base.mergeBaseRunConclusion, mainFixedSignature: base.mainFixedSignature,
          });
          const viaMainGreen = viaClass.via !== 'red-window';
          const viaSignature = viaClass.via === 'signature';
          refuse('owed-ci-rerun', {
            ...withPhase,
            why: (viaSignature
              ? `the required check's error signatures were fixed on main by ${[...new Set(base.mainFixedSignature.signatures.flatMap((s) => s.fixCommits))].map((sha) => sha.slice(0, 9)).join(', ')} — owed a mechanical rebase onto main (scripts/conveyor/ci-red-recovery-watch.mjs)`
              : viaMainGreen
              ? `the required check \`${base.requiredCheckName}\` failed at ${base.requiredCheckCompletedAt}, but is passing on main's own latest completed run — main has since fixed this, this PR's own code is not implicated. It is owed a mechanical rebase onto main (scripts/conveyor/ci-red-recovery-watch.mjs), never a ci-heal, which would misdiagnose main's own (now-fixed) breakage as a defect here`
              : `the required check failed at ${base.requiredCheckCompletedAt}, while main's own CI was red — this PR's own code is not implicated. It is owed a mechanical rebase onto main (scripts/conveyor/ci-red-recovery-watch.mjs) once main has recovered, never a ci-heal, which would misdiagnose main's own breakage as a defect here`) + (pr.mainGreenNow?.red === true ? '; waiting for main to go green' : '')
              + (rerunLive && pr.mainGreenNow?.red === false && owedCiRerun.rerun === 'on' ? '; another check on this head is still running — the mechanical re-run waits until it completes' : ''),
          });
          // Preserve rerun ownership while folding the independent review prerequisite into this
          // same refusal row. Required checks must succeed even when their failure belongs to main.
          if (withPhase.labels.includes('review:pending')) {
            const foldRefusal = foldReviewRefusalInto(refusals[refusals.length - 1], withPhase, 'owedCiRerun');
            dispatchReviewRow({
              pr, requiredChecks, withPhase, base, attempts: roundAttempts(), roundCap: effectiveRoundCap, now,
              refuse: foldRefusal, refuseCapExhausted: capExhaustedVia(foldRefusal), dispatch,
              extra: { owedCiRerun: true },
            });
          }
          continue;
        }
      }
      // we:backlog/heal-wait-for-rerun (landing-freeze fix, 2026-09-27) — LIVE INCIDENT, PR #2783 (chalbert/
      // web-everything): three ci-heal sessions in one evening each ended "escalated (needs human — not a CI
      // break)" for the IDENTICAL reason on the IDENTICAL head, because the brief's escalation exit wrote
      // nothing durable (a bare one-line RETURN to the calling session) — every tick that followed re-read the
      // PR as plain `ci-red` with nothing live working it and dispatched ANOTHER heal to re-ask the same
      // already-answered question. `ci-heal-escalation-mark.mjs` closes it: an escalated heal now posts a
      // durable, HEAD-SCOPED comment, and this check refuses re-dispatch for as long as the escalation still
      // names the CURRENT head — a new push moves the head, the old comment stops matching, and the very next
      // tick plans a fresh heal with no human intervention required. Checked BEFORE the `ci-heal` cap below
      // (and skips it entirely) for the same reason `owed-ci-rerun` is: an escalation is a DIFFERENT, more
      // definitive stop than "one more round against the attempt cap".
      const escalation = latestCiHealEscalationForHead(pr?.comments, base.headRefOid, { baseHead: pr?.escalationBaseHead ?? null,
        recheck: verdictSettings.recheckNotCiBreak, voidNeedsHuman: verdictSettings.voidNeedsHumanWhenCiGreen });
      if (escalation) {
        const isSystemFix = escalation.outcome === 'waiting-on-system-fix';
        // we:backlog/fix-review-ciheal-deadlock (LIVE DEADLOCK 2026-09-28/29, PR #2878, web-everything/web-everything)
        // — the THIRD escalation outcome (`ci-heal-escalation-mark.mjs#CI_HEAL_ESCALATION_OUTCOMES`): ci-heal
        // examined the PR and confirmed the red is the review gate itself (held by the `review:pending`/
        // `review:human` label), not a CI break — a STRUCTURED verdict, never parsed from `reason` prose. Unlike
        // a genuine `needs-human` (a real judgment call on the diff) this is NOT a dead end an operator must be
        // pulled in for: the PR is owed its ordinary review, right now, exactly as `owed-ci-rerun` above already
        // dispatches review IN PARALLEL with its own ci-side refusal. Before this outcome existed, the ONLY
        // bucket available for "not a CI break" was `needs-human`, and the generic `needs-human`/`ci-heal-
        // escalated` refusal below unconditionally `continue`s past this PR — which is exactly how #2878
        // deadlocked: the review daemon's OWN dispatch reads this SAME plan, saw `ci-heal-escalated` and no
        // `review` row, and stood down every tick, while ci-heal (correctly) refused to re-heal a PR with
        // nothing left to heal. Two correct local refusals, no dispatcher ever asking the other question.
        const isNotCiBreak = escalation.outcome === 'not-a-ci-break';
        // #4263 — a `waiting-on-system-fix` escalation names a fix PR (`escalation.systemFixRef`) and refuses
        // ONLY until that fix lands; it must not suppress healing FOREVER once the fix PR is actually
        // merged/closed and CI reruns on this SAME head (no new push to move it). `pr.systemFixLanded` is
        // EVIDENCE injected by `reconcile-pass.mjs#enrichPrsWithSystemFixFacts` (this file stays IO-free): it
        // independently re-checks the referenced `systemFixRef` PR's own current state before this refusal is
        // ever honored. A plain `needs-human`/`not-a-ci-break` escalation names no PR to re-check and is
        // entirely unaffected — this only ever gates the `isSystemFix` branch.
        if (isSystemFix && base.systemFixLanded) {
          notes.push({
            kind: 'system-fix-landed', prNumber, headSha: escalation.headSha, systemFixRef: escalation.systemFixRef,
            text: `PR #${prNumber}: the system fix #${escalation.systemFixRef} this PR's ci-heal escalation was` +
              ` waiting on has since merged/closed — re-arming healing on head \`${escalation.headSha}\` with no` +
              ' new push required',
          });
          // Falls straight through to the ordinary ci-heal cap/dispatch path below, exactly as if this PR had
          // never been escalated at all — never a second, separate re-dispatch path to keep in sync with it.
        } else {
          const isInherited = escalation.outcome === 'inherited-from-base';
          const kind = isSystemFix ? 'waiting-on-system-fix' : 'ci-heal-escalated';
          refuse(kind, {
            ...withPhase, headSha: escalation.headSha,
            ...(escalation.reason ? { escalationReason: escalation.reason } : {}),
            ...(escalation.systemFixRef ? { systemFixRef: escalation.systemFixRef } : {}),
            ...(escalation.basePr ? { basePr: escalation.basePr } : {}),
            ...(escalation.baseHeadSha ? { baseHeadSha: escalation.baseHeadSha } : {}),
            why: isInherited
              ? `ci-heal found this exact head's red (\`${escalation.headSha}\`) inherited from base PR #${escalation.basePr} at base head \`${escalation.baseHeadSha}\` — owed to the base PR's fixer, not the operator; re-arms automatically when the base head moves or a new push changes this head`
              : isSystemFix
              ? `ci-heal already escalated this exact head (\`${escalation.headSha}\`) as waiting on system fix #${escalation.systemFixRef} — the red is the tooling/gate's own fault, not this PR's; nothing further is owed until that fix lands or a new push changes this head`
              : isNotCiBreak
                ? `ci-heal already confirmed this exact head (\`${escalation.headSha}\`) is NOT a CI break — the red is the review gate itself, held by the review label. No further heal is owed; review waits for complete successful required checks`
                : `ci-heal already escalated this exact head (\`${escalation.headSha}\`) to a human — re-dispatching would re-ask the identical already-answered question every tick until a new push changes this head`,
          });
          // A capped/exhausted ci-red PR is already promoted from a bare refusal to a surfaced `note`
          // (`ci-heal-exhausted`, above) precisely because it is the one dead end an operator must be pulled in
          // for — a genuine `needs-human`/`waiting-on-system-fix` escalation is the SAME shape of dead end
          // (nothing live, nothing auto-heal can do about it right now) and gets the identical treatment, once
          // per tick, until a new push or a person clears it. `not-a-ci-break` is deliberately NOT a dead end
          // (see above) — it still gets this same informational note (an operator reading the report should
          // see why no MORE ci-heal is coming), but cannot override the required-check prerequisite for review.
          if (!isInherited) notes.push({
            kind: 'ci-heal-escalated', prNumber, headSha: escalation.headSha, outcome: escalation.outcome,
            ...(escalation.systemFixRef ? { systemFixRef: escalation.systemFixRef } : {}),
            text: isSystemFix
              ? `PR #${prNumber}: ci-heal escalated on head \`${escalation.headSha}\` — waiting on system fix #${escalation.systemFixRef}; will not re-dispatch until it lands or a new push changes this head`
              : isNotCiBreak
                ? `PR #${prNumber}: ci-heal confirmed head \`${escalation.headSha}\` is not a CI break (review gate only) — no further heal owed; review waits for complete successful required checks`
                : `PR #${prNumber}: ci-heal escalated on head \`${escalation.headSha}\` — ${escalation.reason || 'needs a human judgment call'}; will not re-dispatch until a new push changes this head`,
          });
          if (escalation.outcome === 'needs-human') humanHandoffAdvisory('human-handoff');
          // Retain the escalation and fold the review prerequisite into the same row.
          // A comment claiming CI is irrelevant cannot override a required check's actual result.
          if (isNotCiBreak && withPhase.labels.includes('review:pending')) {
            const foldRefusal = foldReviewRefusalInto(refusals[refusals.length - 1], withPhase, 'ciHealNotCiBreak');
            dispatchReviewRow({
              pr, requiredChecks, withPhase, base, attempts: roundAttempts(), roundCap: effectiveRoundCap, now,
              refuse: foldRefusal, refuseCapExhausted: capExhaustedVia(foldRefusal), dispatch,
              extra: { ciHealNotCiBreak: true },
            });
          }
          continue;
        }
      }
      const retryBudget = pr.timeoutRetryBudget;
      if (rerunInFlight(pr, { budget: retryBudget, requiredChecks, now })) {
        // Unsafe old/unknown markers escalated above. A completed lost marker re-plans below;
        // the dispatcher expires it with bound job evidence before authorizing another write.
        const sinceMs = Date.parse(retryBudget.pendingSince);
        refuse('ci-timeout-rerun-in-flight', { ...withPhase,
          why: `PR #${prNumber}: a CI re-run was requested ${Math.round((now - sinceMs) / 1000)}s ago and its result is not observed yet — waiting (treated as lost if no run starts)` });
        continue;
      }
      // xng7q1p: same-head mechanical retries never consume or rewrite heal markers.
      // All main-red, escalation and live-owner guards above retain precedence.
      // An infra-cancelled re-run is bounded by ALL attempts (confirmed + rejected/refused), so a re-run the API keeps
      // rejecting falls through to ci-heal instead of being re-planned forever; ordinary timeouts keep confirmed-only.
      // (No observed budget stays `undefined`, which never authorizes a re-run.)
      const retrySpent = pr.timeoutRetry?.infraCancelled && retryBudget?.confirmed !== undefined
        ? retryBudget.confirmed + (retryBudget.rejected ?? 0) : retryBudget?.confirmed;
      if (retrySpent < (pr.timeoutRetry?.infraCancelled ? (pr.timeoutRetry.cap ?? 6) : 2) && pr.timeoutRetry?.eligible && pr.timeoutRetry.head === pr.headRefOid && pr.timeoutRetry.pr === prNumber) {
        dispatch.push({ ...base, ...withPhase, kind: 'ci-timeout-rerun', timeoutRetry: pr.timeoutRetry,
          why: pr.timeoutRetry.infraCancelled
            ? 'every red required check is infra-cancelled (cancelled / startup_failure / no runner) — mechanical re-run, no heal budget'
            : 'complete timeout inventory and unchanged dependency closure; independent retry budget' });
        continue;
      }
      // fix.staleCiRerun — live 2026-10-14: ten ci-red PRs with 3-6 s failures on stale runs, main green, were refused the
      // timeout re-run (no vitest inventory to read) and every ci-heal session ended in a no-op re-arm, so no fresh CI run
      // ever started. The failed jobs of an unchanged head are re-run once (budget shared with the timeout re-run),
      // only when main is green and nothing on the head is still running (a re-run of a live run is rejected).
      const staleRetry = pr.owedCiRerunRetry;
      const incompleteFailureInventory = pr.timeoutRetry && !pr.timeoutRetry.eligible
        && String(pr.timeoutRetry.reason).includes('incomplete-failure-inventory');
      const staleRerunActive = !pr.timeoutRetry?.cancelledShard && staleCiRerun === 'once-per-head' && pr.mainGreenNow?.red === false && staleRetry?.eligible
        && staleRetry.head === pr.headRefOid && staleRetry.pr === prNumber;
      if (staleRerunActive) {
        const staleSpent = retryBudget?.confirmed === undefined ? undefined : retryBudget.confirmed + (retryBudget.rejected ?? 0);
        const staleCap = incompleteFailureInventory ? 1 : staleRetry.jobs.length;
        if (staleSpent < staleCap && rerunInFlight(pr, { requiredChecks, now, liveOnly: true })) {
          // The owed re-run is deferred, not skipped: hold (never fall through to a heal that spends heal budget on a
          // head whose fresh result is still on its way) and re-plan next tick.
          refuse('ci-timeout-rerun-in-flight', { ...withPhase,
            why: 'another check on this head is still running — the one-time re-run of the failed required jobs waits until it completes' + liveWhy(pr, { requiredChecks, now }) });
          continue;
        }
        if (staleSpent < staleCap) {
          dispatch.push({ ...base, ...withPhase, kind: 'ci-timeout-rerun', variant: 'stale-ci-rerun',
            timeoutRetry: { ...staleRetry, variant: 'stale-ci-rerun', cap: staleCap },
            why: `main is green (CI success on ${String(pr.mainGreenNow.sha).slice(0, 9)}); the failed required jobs on head ${pr.headRefOid.slice(0, 8)} are re-run once to get a fresh result (${staleSpent + 1}/${staleCap}), no heal budget` });
          continue;
        }
      }
      // Unknown evidence blocks only policies that can act on that evidence.
      const unknownEvidence = process.env.WE_CI_TIMEOUT_RERUN_ENABLED !== '0' && pr.timeoutRetry?.unknown
        ? pr.timeoutRetry
        : (staleCiRerun !== 'off' || owedCiRerun.rerun !== 'off') && pr.owedCiRerunRetry?.unknown
          ? pr.owedCiRerunRetry : null;
      if (unknownEvidence) {
        refusals.push({ kind: 'timeout-evidence-unknown', prNumber,
          why: `PR #${prNumber}: evidence read timed out; unknown, not ineligible — will re-read next tick (${unknownEvidence.reason})` });
        continue;
      }
      const inventorySpent = retryBudget?.confirmed === undefined ? undefined
        : retryBudget.confirmed + (retryBudget.rejected ?? 0);
      // Turning off stale reruns on green main retains the legacy ineligible-row/ci-heal path.
      // Red main likewise never authorizes a mechanical recovery rerun; absent main evidence can use recovery.
      const staleRerunDisabled = staleCiRerun === 'off' && pr.mainGreenNow?.red === false;
      const partialFailureInventory = incompleteFailureInventory && !staleRerunActive && !staleRerunDisabled && inventorySpent === 0;
      if (incompleteFailureInventory && inventorySpent >= 1) {
        const why = `PR #${prNumber}: incomplete failure inventory on head ${String(pr.headRefOid).slice(0, 8)}; the one-time recovery rerun is spent — `
          + (staleRerunActive ? 'ordinary ci-heal remains bounded by its heal budget' : 'operator investigation required');
        notes.push({ kind: 'starved-capacity-alert', prNumber, text: why });
        if (!staleRerunActive) {
          refusals.push({ kind: 'starved-capacity-alert', prNumber, why });
          continue;
        }
      }
      if (partialFailureInventory && pr.mainGreenNow?.red !== true && staleRetry?.eligible
          && staleRetry.head === pr.headRefOid && staleRetry.pr === prNumber) {
        if (rerunInFlight(pr, { requiredChecks, now, liveOnly: true })) {
          refuse('ci-timeout-rerun-in-flight', { ...withPhase,
            why: 'another check on this head is still running — the incomplete inventory recovery rerun waits until it completes' + liveWhy(pr, { requiredChecks, now }) });
          continue;
        }
        const variant = 'incomplete-inventory-rerun';
        dispatch.push({ ...base, ...withPhase, kind: 'ci-timeout-rerun', variant,
          timeoutRetry: { ...staleRetry, variant, cap: 1 },
          why: 'incomplete failure inventory; one recovery rerun on this head before operator investigation, no heal budget' });
        continue;
      }
      if (pr.timeoutRetry && !pr.timeoutRetry.eligible && !partialFailureInventory) refusals.push({ kind: 'timeout-retry-ineligible', prNumber,
        why: `PR #${prNumber}: ${pr.timeoutRetry.reason}` });
      // Known ineligibility falls through to the shared heal budget; unknown evidence and incomplete-inventory
      // recovery keep their own guards above. Tag the heal and surface its reason only when it is dispatched.
      const timeoutRetryFallback = pr.timeoutRetry?.eligible === false && !pr.timeoutRetry.unknown && !partialFailureInventory;
      // Live PR #4631 — only REQUIRED failures are healed or named as the failure; a non-required red (`merge-gate`,
      // red by design until #4715) is reported beside it, never healed. The budget is the heals since the PR's last
      // non-mechanical head ({@link ciHealBudgetResetAt}), not every heal it ever had.
      if ((bouncedRealRed || (fixTiming.joinCiAndReview && readiness.ciFailed && readiness.reviewFindings)) && roundAttempts() >= effectiveRoundCap) {
        refuseCapExhausted({ ...withPhase, attempts: roundAttempts(), cap: effectiveRoundCap, capKind: 'fix',
          why: 'joined CI/review repair cannot bypass the review-fix round cap' });
        continue;
      }
      const healRollup = blockedCancelledHealOwed ? blockedCancelledHealRollup(pr) : pr.statusCheckRollup;
      const failing = splitFailingChecks(healRollup, requiredChecks);
      const healBudget = healBudgetFor(pr);
      const ciHealAttempts = healBudget.chargeable;
      const refunded = healBudget.windowRefunded;
      const healFacts = { failingRequiredChecks: failing.required, nonRequiredRed: failing.nonRequired, ciHealBudget: healBudget.log };
      const refund = refunded > 0 ? { refunded } : {};
      if (ciHealAttempts >= ciHealCap) {
        refuse('cap-exhausted', {
          ...withPhase, ...refund, ...healFacts, attempts: ciHealAttempts, cap: ciHealCap,
          why: `the PR's own durable CI-heal count is ${ciHealAttempts} against a cap of ${ciHealCap} — auto-heal is exhausted here and a person must take it`,
        });
        // #xznd5za (epic #3383/#4075) — a capped `ci-red` PR must never be MERELY refused. `cap-exhausted` was
        // already the one dead end this whole ci-red branch could reach — a red required check with nothing
        // live working it, past its own attempt cap — and, unlike `awaiting-permission` above (the ONE other
        // refusal this file already promotes to a surfaced `note`), it was landing in the `refusals` array only:
        // printed once per tick beside every other refusal (`reconcile-pass.mjs#formatReport`) and otherwise
        // indistinguishable from an ordinary, expected `nothing-owed`. A PR that has burned every auto-heal
        // attempt is exactly the case a person must be pulled in for, so it gets the SAME surfaced-note
        // treatment `awaiting-permission` already gets, with the literal phrase an operator (or an escalation
        // reader grepping for it) can search on.
        // #4191 (epic #4075/#3383) — the operator's own queue/comment surfacing (see this note's callers) reads
        // as "needs your decision: fix attempts exhausted", WITH the last failure reason — a bare attempt count
        // makes the operator re-open the PR just to find out what is actually still red. `failingCheckNames`
        // reads the SAME `pr.statusCheckRollup` `withPhase`/`check` above already derived `check.state` from;
        // never re-fetched, never re-derived beyond naming the rows a `red` state already counted.
        const lastFailureReason = failing.required.join(', ') || 'required check failing (no readable check name)';
        const reported = failing.nonRequired.length ? ` (not required, reported only: ${failing.nonRequired.join(', ')})` : '';
        notes.push({
          kind: 'ci-heal-exhausted', prNumber, attempts: ciHealAttempts, cap: ciHealCap, lastFailureReason, ...healFacts,
          text: `PR #${prNumber}: ci-heal attempts exhausted (${ciHealAttempts}/${ciHealCap}) — auto-heal cannot`
            + ` repair this required-check failure any further; a person must take it over. Last failure: ${lastFailureReason}${reported}`,
        });
      } else {
        const mainState = mainRedWindows.some(window => window.end == null) ? 'red'
          : pr.mainGreenNow?.red === false ? 'green' : 'unknown';
        const admission = admitCiHeal({ reason: 'required', failingRequired: failing.required,
          rollup: healRollup, mainState });
        if (!admission.admitted) {
          if (pr?.codeqlFailure && (admission.reason === 'main-red' || admission.reason === 'x-merge-gate-unreadable')) {
            if (admission.reason === 'x-merge-gate-unreadable') notes.push({
              kind: admission.reason, prNumber, text: `PR #${prNumber}: ${admission.why}`,
            });
            planCodeqlHeal(owedMainRuleFact);
            continue;
          }
          refuse(admission.reason, { ...withPhase, why: admission.why });
          if (admission.reason === 'x-merge-gate-unreadable') notes.push({
            kind: admission.reason, prNumber, text: `PR #${prNumber}: ${admission.why}`,
          });
          continue;
        }
        console.error(`ci-heal admission admitted classes=[${admission.classes.join(',')}] basis=${admission.basis}`);
        dispatch.push({
          ...base, ...withPhase, ...refund, ...healFacts, ...owedMainRuleFact, admission, kind: 'ci-heal', attempts: ciHealAttempts,
          ...(timeoutRetryFallback ? { timeoutRetryFallback: pr.timeoutRetry.reason } : {}),
          ...(partialFailureInventory ? { partialFailureInventory: true } : {}),
          ...(fixTiming.joinCiAndReview && readiness.reviewFindings ? { reviewFixAttempts: roundAttempts() } : {}),
          why: `a required check is failing (${failing.required.join(', ') || 'unnamed'}), nothing live is working it, and ${ciHealAttempts} of ${ciHealCap} CI-heal attempts are spent`
            + (healBudget.log.resetAt ? ` since ${healBudget.log.resetBy}'s push at ${healBudget.log.resetAt}` : '')
            + ` (cap from ${ciHealCapSource})`
            + (owedMainRuleFact.owedMainRule ? `; test's hand-picked-NNN errors are drain-assigned (${owedMainRuleFact.owedMainRule.nums.map(n => `#${n}`).join(', ')}) and must be left alone` : ''),
        });
        if (timeoutRetryFallback) notes.push({
          kind: 'timeout-retry-fallback-heal', prNumber, reason: pr.timeoutRetry.reason,
          text: `PR #${prNumber}: timeout retry ineligible (${pr.timeoutRetry.reason}); falling back to ordinary ci-heal (${ciHealAttempts} of ${ciHealCap} attempts spent)`,
        });
      }
      continue;
    }

    // ── RULING NOT ADDRESSED — ahead of the advisory-fix branch and of every review emission. A confirmed finding
    // the operator already ruled `block` on an EARLIER head has come back on this one: the fixer's push did not
    // satisfy the ruling (live 2026-10-04, PR #3794: card xcs4nce, policy pointer files). Parking it again only
    // waits for the same human to repeat themselves, so it goes straight back to a fixer with the original ruling
    // attached. How far up the fixer-escalation ladder it goes (resend, stronger model with a failing test first,
    // cross-provider when available, then the operator as a needs-you note, an arbiter later) is the configured
    // ladder's call, counted in heads it came back on plus fixer turns that ended without a new head.
    if (phase === 'needs-human' && pr?.ignoredRulings?.matches?.length) {
      const ig = pr.ignoredRulings;
      const files = ig.matches.map((m) => m.finding.file ?? '(no file)');
      // WHICH RUNG: the configured ladder (`we:scripts/lib/fixer-escalation-policy.mjs`) decides from how many heads the
      // finding has come back on. Resend, then a stronger model with a failing test first, then cross-provider when
      // that is available, then the operator. A send-back that came back with no new head is the operator's call too.
      // `effectiveMisses` = heads it came back on + turns a fixer ended on this head without changing it.
      const rung = pickRung(fixerLadder.policy, ig.effectiveMisses ?? ig.misses, { available: fixerLadder.available });
      if (!rung || rung.action === 'needs-you') {
        const trail = fixerLadder.policy.rungs.filter((r) => r.action === 'dispatch' && r.at < (ig.effectiveMisses ?? ig.misses)).map((r) => r.id).join(' > ');
        refuse('ruling-dispute', {
          ...withPhase, rulingNotAddressed: ig,
          why: `${ig.matches.length} confirmed finding(s) the operator ruled block came back after ${ig.misses} miss(es)`
            + `${ig.returns ? ` and ${ig.returns} fixer turn(s) ended without a new head` : ''} — fixer versus reviewer disagreement, needs the operator`,
        });
        notes.push({ kind: 'ruling-dispute', prNumber, head: ig.head, misses: ig.misses, rung: 'human', files,
          text: rulingDisputeText(prNumber, { ...ig, escalate: true }, trail) });
        continue;
      }
      const route = fixerLadder.routes?.[rung.id] ?? null;
      dispatch.push({
        ...base, ...withPhase, kind: 'fix', mode: 'ruling-not-addressed', findings: ig.matches.length,
        rulingNotAddressed: { ...ig, rung: { id: rung.id, at: rung.at, label: rung.label, instruction: rung.instruction, taskType: rung.taskType, model: route?.model ?? null }, route },
        why: `${ig.matches.length} confirmed finding(s) the operator already ruled block came back on a new head`
          + ` (${files.join(', ')}) — the last fix did not satisfy the ruling; escalation rung ${rung.at} (${rung.id}): ${rung.label}`,
      });
      continue;
    }

    // ── BLOCK-RULED REFERRALS ON THE CURRENT HEAD — owed a FIX, never the same-head review pause. Every mandatory
    // referral on this head is ruled and at least one is `block`: the review will only repeat itself on an unchanged
    // head (that pause is right), so the fix that CHANGES the head must go out with the blocked findings in its
    // brief. Live 2026-10-06, #4017: three `block` rulings, the pause refused every tick, no push could ever come.
    // Unruled referrals never reach here (`blockRuledReferrals` is empty while any is pending).
    // Live 2026-10-12, #5009: a carried operator block survived on the new head, but verdict write-back was
    // refused (0 juror findings), leaving the label stuck `review:pending`. The current-head block ruling
    // owes a fix regardless of which review label landed.
    if ((phase === 'needs-human' || phase === 'needs-review') && Array.isArray(pr?.blockRuledReferrals) && pr.blockRuledReferrals.length) {
      const attempts = roundAttempts();
      // An operator ruling WITH A DIRECTION on this head grants ONE directed takeover round past the cap
      // (`fix.operatorRulingExtraRounds`), its brief carrying the ruling text verbatim. Once per ruling; see
      // {@link operatorRulingRound}.
      // The directed takeover is still an automatic takeover: the takeover kill switches stop it too
      // (`fix.roundCapAction=person`, `fix.takeoverBudget` 0 or invalid), so one off switch turns off every
      // automatic takeover, not only the one `planTakeover` dispatches.
      const takeoverOn = roundCapAction === 'takeover' && Number.isInteger(takeoverBudget) && takeoverBudget > 0;
      const directed = attempts >= effectiveRoundCap && takeoverOn ? operatorRulingRound(pr, { allowance: operatorRulingExtraRounds.value }) : null;
      if (directed?.ok) {
        const setting = `fix.${OPERATOR_RULING_EXTRA_ROUNDS_SETTING}=${operatorRulingExtraRounds.value} (source: ${operatorRulingExtraRounds.source})`;
        const ladder = takeoverRung(fixerLadder);
        dispatch.push({
          ...base, ...withPhase, kind: 'fix', mode: 'takeover', findings: pr.blockRuledReferrals.length,
          attempts, cap: effectiveRoundCap, blockRuledReferrals: pr.blockRuledReferrals,
          operatorAnswer: operatorRulingAnswer(directed.rulings),
          takeover: { attempts, cap: effectiveRoundCap, rung: ladder.rung, route: ladder.route, n: directed.used + 1, budget: directed.allowance },
          operatorRulingRound: { head: directed.head, rulingAt: directed.rulingAt, used: directed.used, allowance: directed.allowance,
            setting: `fix.${OPERATOR_RULING_EXTRA_ROUNDS_SETTING}`, source: operatorRulingExtraRounds.source },
          why: `fix rounds exhausted (${attempts}/${effectiveRoundCap}), but the operator ruled every blocked finding on this head with a direction`
            + ` (${directed.rulingAt}) — directed takeover ${directed.used + 1} of ${directed.allowance} on the ${ladder.rung.id} route, ${setting}`,
        });
        continue;
      }
      if (attempts >= effectiveRoundCap) {
        refuseCapExhausted({
          ...withPhase, attempts, cap: effectiveRoundCap, capKind: 'fix',
          why: `the PR's own durable attempt count is ${attempts} against a cap of ${effectiveRoundCap} — auto-repair of the block-ruled referrals is exhausted here and a person must take it`,
        }, { allowTakeoverReview: false }); // this head is owed a FIX (see above), never the review the takeover grant would send.
        continue;
      }
      dispatch.push({
        ...base, ...withPhase, kind: 'fix', mode: 'block-ruled-referral', findings: pr.blockRuledReferrals.length,
        attempts, cap: effectiveRoundCap, blockRuledReferrals: pr.blockRuledReferrals,
        why: `${pr.blockRuledReferrals.length} mandatory referral(s) on this head were ruled block and nothing live is working it`
          + ' — the fix that changes the head is owed, not another review of the same head',
      });
      continue;
    }

    // Repair, send-back and ruling owners above keep priority over an advisory, including an unreadable one.
    // One advisory per mechanical head; it is not a repair round and does not apply the red-team seat's hold.
    let unreadableHeadMoveAdvisory = false;
    if (advisoryReviewOnHumanHandoff === 'on' && phase === 'needs-human' && !withPhase.labels.includes(ADVISORY_LABELS.CHANGES)) {
      const moved = advisoryHeadMoveState(pr);
      unreadableHeadMoveAdvisory = Boolean(moved.unreadable);
      if (moved.owed) {
        const rowsBefore = dispatch.length;
        const buffered = [];
        const bufferRefusal = (...args) => buffered.push(args);
        dispatchReviewRow({
          pr, requiredChecks, withPhase, base, attempts: roundAttempts(), roundCap: effectiveRoundCap, now, dispatch,
          refuse: bufferRefusal, refuseCapExhausted: capExhaustedVia(bufferRefusal), extra: { headMovedAdvisory: true },
          advisoryReview: { head: moved.head, reason: 'head-moved-advisory',
            why: `the head moved mechanically to \`${moved.head}\` and the newest advisory is on \`${moved.latestHead ?? 'none'}\`;`
              + ' one advisory review runs on the live head so the human sees a current verdict; it never accepts a review:human PR' },
        });
        if (dispatch.length > rowsBefore) {
          if (dispatch.slice(rowsBefore).every(d => d.kind === 'review' && d.advisoryReview)) {
            buffered.forEach(args => refuse(...args));
            continue;
          }
          dispatch.length = rowsBefore;
        }
        // A speculative review gate may refuse or propose a repair. Discard it with its rows; the normal
        // path below owns the final refusal/repair, so the report records this PR only once.
      }
    }

    // A pushed repair owes its review even if fix-end left the old findings/advisory labels in place.
    // Claims and live reviewers already refused above; completed red CI still belongs to its repair path.
    // Both the timestamp and original thread index must put the release after that review.
    // A released fix does not supersede a conflict still owed its existing repair route and cap.
    const lastReview = latestHeadReview(pr);
    const release = releasedFixClaim(pr);
    if (OWED[phase] && !unreadableHeadMoveAdvisory && lastReview && release && release.releasedAtMs > lastReview.at
      && !withPhase.labels.includes(CONFLICT_LABEL) && String(pr?.mergeStateStatus ?? '').toUpperCase() !== 'DIRTY'
      && release.index > lastReview.index
      && !sameHeadSha(lastReview.head, pr.headRefOid)
      // A base that predates a newly required job can only be unblocked by the stale-base rebase below; a review
      // of this head could never start (its CI never publishes the job), so that repair keeps priority.
      && !(['needs-review', 'needs-human'].includes(phase) && staleRequiredBaseRepair({ pr, requiredChecks, defaultBranch }))) {
      const why = 'the fixer released a new head after the last review — its review is owed before another repair';
      dispatchReviewRow({ pr, requiredChecks, withPhase, base, attempts: roundAttempts(),
        roundCap: effectiveRoundCap, refuse, refuseCapExhausted, dispatch, now,
        ...(withPhase.labels.includes(REVIEW_LABELS.human)
          ? { advisoryReview: { head: pr.headRefOid, reason: 'fix-pushed', why } }
          : { reviewAfterFix: why }),
      });
      continue;
    }

    // ── ADVISORY-FIX (#xkmu3gv) — its OWN branch, ahead of the generic `OWED` table, the same way `ci-red` sits
    // ahead of it above. A `needs-human` PR carrying an admitted `advisory:changes` finding that has NOT yet
    // been fixed for the CURRENT (latest) advisory note owes a FIX here, never the `review` the generic table
    // would otherwise dispatch for this phase — a fresh review before the finding is even addressed would just
    // re-run `advise` against the same broken head and repost the identical finding. Once a fix round completes,
    // this branch falls through to the ordinary `needs-human` → `review` path below, which re-runs `advise` and
    // posts the next real verdict on the repaired head. Gated on `phase === 'needs-human'` specifically — a
    // `bounced` PR (real `review:changes` present, phase 'bounced' wins in `classifyPr`) is handled by the
    // conflict-fix carve-out inside the generic cap step below, never here; the two populations are mutually
    // exclusive by phase.
    //
    // xaer296 (epic #3383) — "has THIS been fixed" is now an ORDER question
    // ({@link isLatestAdvisoryFindingAddressed}: does a fix-mark appear AFTER the latest advisory note?), NOT the
    // COUNT comparison (`advisoryFixes < advisoryNotes`) this branch used before. The count comparison only holds
    // when both histories start at 0/0 and move one-for-one; it breaks the moment a `review:human` PR already has
    // advisory-note history predating this marker mechanism — CONFIRMED LIVE on `web-everything/web-everything#2549`
    // (5 pre-existing advisory notes, exactly 1 genuine fix, `1 < 5` staying true forever) — the reconcile pass
    // kept re-dispatching a fixer at an ALREADY-fixed PR, which is exactly how a second fixer that (correctly)
    // found nothing to reproduce ended up standing down (see `we:scripts/conveyor/advisory-fix-mark.mjs`'s own
    // header for the full incident, and `countUnresolvedStandDowns`/`isAdvisoryMechanismStandDownSuperseded`
    // for how a stand-down already caused by this exact bug is recognized as non-terminal).
    // `advisoryFixes` (the durable attempt COUNT) is still read below, but ONLY for the CAP — a genuinely
    // unfixable finding must still stop after `advisoryFixCapHere` real attempts.
    //
    // xconv1-evidence FOLLOW-UP (web-everything/web-everything#2766/#2767, 2026-09-27) — `advisoryFixes` MUST count
    // COMPLETED EPISODES, never raw fix-mark COMMENTS: CONFIRMED LIVE, once the #xconv1-evidence fix correctly
    // read a CONVERTED note as addressed, the cap-exempt fresh review it owed ran and posted a BRAND NEW,
    // unrelated advisory finding — but the PR's 3 historical fix-mark comments had ALL landed inside that ONE
    // (broken, never-advanced) converted-note episode, and the raw lifetime comment count still read 3,
    // refusing the brand-new finding `cap-exhausted` with ZERO attempts ever made against it.
    // `countCompletedAdvisoryEpisodes` counts one per note that a fix genuinely followed (however many fix
    // attempts piled up before that happened), so #2766/#2767 correctly read as ONE spent episode, not three —
    // see that function's own docblock for why the simpler "count fix-marks since the latest note" fix was
    // tried and REJECTED (it would make the cap unenforceable against a genuinely never-fixed finding).
    if (phase === 'needs-human' && withPhase.labels.includes(ADVISORY_LABELS.CHANGES)) {
      const advisoryFixes = countCompletedAdvisoryEpisodes(pr?.comments);
      const addressed = isLatestAdvisoryFindingAddressed(pr?.comments);
      if (!addressed) {
        // REFUSAL 2, narrowed to this population: `advisory:changes` implies a posted advisory note, which IS a
        // real finding — countFindings should never read 0 here, but this is named rather than silently
        // falling through to the generic `no-findings` branch below (which never dispatches a fix for a
        // zero-finding PR).
        const advisoryFindingsHere = countFindings(pr?.comments);
        if (advisoryFindingsHere === 0) {
          refuse('no-findings', {
            ...withPhase, findings: 0, comments: Array.isArray(pr?.comments) ? pr.comments.length : 0,
            why: 'labelled advisory:changes but no admitted finding is on the thread — refusing to invent one',
          });
          continue;
        }
        if (advisoryFixes >= advisoryFixCapHere) {
          // advisory-after-cap (web-everything/web-everything#2766, live-caught 2026-09-27): the cap above is right to
          // stop ANOTHER FIXER — but it must never ALSO block the one fresh review a head that moved AFTER the
          // last advisory note is still owed. Live shape: a fixer (a merge-conflict resolution, `main` merged in
          // to clear a stale `mergeStateStatus`) pushed a new head — posting its OWN, different marker
          // (`CONFLICT_FIX_COMMENT_MARKER`, never `ADVISORY_FIX_COMMENT_MARKER`) — AFTER the advisory-fix cap had
          // already tripped. `addressed` stays correctly `false` (no advisory-fix mark exists to postdate the
          // note), so this cap fired — but the operator's own rule (`we:lib/advisory-labels.mjs`'s file header)
          // is "no look until the PR carries an advisory for its CURRENT head", and every advisory note on this
          // thread was posted against an OLDER head. Refusing outright leaves a human staring at a `cap-exhausted`
          // PR with nothing current to read and no way for the mechanism to ever hand them one.
          //
          // THE FIX: reuse the SAME "does the newest advisory cover this head" test the stale-label sweep already
          // trusts (`advisory-label-sweep.mjs`) — `latestAdvisory`/`advisoryCoversHead`
          // (`we:scripts/lib/advisory-labels.mjs`) — rather than inventing a second one. When it says the newest
          // advisory does NOT name the PR's live `headRefOid` (a head the mechanism has literally never seen),
          // dispatch ONE `review`, never a `fix` — the cap still binds every further FIX attempt, permanently.
          // When it DOES cover the current head (nothing has moved since that verdict — the ordinary "genuinely
          // unfixable" case every pre-existing test in this file pins), this stays a plain `cap-exhausted` refusal,
          // byte-identical to before. `latestAdvisory` requires a REAL, parseable advisory comment (its own
          // `**Verdict:**` + `Net basis: <base>..<head>` lines) to return anything at all — a PR with no such
          // comment (every fixture predating this item; a real advisory note ALWAYS carries both lines, per
          // `we:scripts/operations/review-pr.mjs#renderAdvisoryNote`) yields `undefined` here, and `undefined`
          // is treated as "no evidence either way" (stays capped) rather than "obviously stale" (a blank read
          // must never manufacture a review dispatch it cannot justify).
          //
          // SELF-LIMITING, same shape as the `addressed` exemption a few lines below: the moment this review
          // actually runs, `review-pr.mjs`'s `advise` step posts a FRESH advisory note against the CURRENT head
          // unconditionally — which flips `advisoryCoversHead` back to `true` for the next tick, so this path
          // fires AT MOST ONCE per head movement. #2588's own one-review-per-head guard sits ahead of the
          // ordinary `OWED`-table review dispatch. This direct path still checks the shared human-clearance
          // guard through `refuseUnreviewable`: a stale advisory cannot reopen an already human-cleared head.
          const headSha = typeof pr?.headRefOid === 'string' ? pr.headRefOid.trim().toLowerCase() : '';
          // #3383 / PR #2806 review: only a TRUSTED author's advisory counts — `latestAdvisory` itself does no
          // author check, and WE's PRs are public, so an unfiltered read would let any commenter forge a
          // `Net basis:` line to suppress this review (naming the live head) or manufacture one (naming another).
          const trustedComments = Array.isArray(pr?.comments) ? pr.comments.filter(isTrustedMarkerAuthor) : [];
          const latest = headSha ? latestAdvisory(trustedComments) : undefined;
          const advisoryIsStale = Boolean(latest) && !advisoryCoversHead(latest, headSha);
          if (advisoryIsStale) {
            if (reviewHoldRed) { humanHandoffAdvisory('review-hold'); continue; }
            if (refuseReferralHold({ pr, refuse, withPhase })) continue;
            if (refuseUnreviewable({ pr, requiredChecks, refuse, withPhase })) continue;
            if (!reviewChecksAllow({ pr, requiredChecks, refuse, withPhase })) continue;
            dispatch.push({
              ...base, ...withPhase, kind: 'review', findings: advisoryFindingsHere,
              attempts: advisoryFixes, cap: advisoryFixCapHere,
              why: `the advisory-fix cap is exhausted (${advisoryFixes} of ${advisoryFixCapHere}) so no further fixer` +
                ` is dispatched, but the newest advisory (reviewed head \`${latest.head}\`) does not cover this` +
                ` PR's current head \`${headSha}\` — a fresh review is owed so the operator has a current` +
                ' advisory to act on, never another auto-repair attempt',
            });
            continue;
          }
          refuseCapExhausted({
            ...withPhase, attempts: advisoryFixes, cap: advisoryFixCapHere, capKind: 'advisory-fix',
            why: `this PR's own durable advisory-fix count is ${advisoryFixes} against a cap of ${advisoryFixCapHere}` +
              ' — auto-repair of the advisory finding is exhausted here and a person must take it',
          });
          continue;
        }
        dispatch.push({
          ...base, ...withPhase, kind: 'fix', mode: 'advisory-fix', findings: advisoryFindingsHere,
          attempts: advisoryFixes, cap: advisoryFixCapHere,
          why: `carries an admitted advisory:changes finding, ${advisoryFixes} of ${advisoryFixCapHere} advisory-fix` +
            ' attempts are spent, and nothing live is working it — the fixer addresses the advisory finding' +
            ' only, never review:human, never a verdict',
        });
        continue;
      }
      // `addressed` is true — a fix-mark already postdates the latest advisory note. A fresh review is owed AT
      // ONCE, dispatched HERE rather than falling through to the generic `OWED`-table path below, and — xaer296
      // FOLLOW-UP 2 (epic #3383) — deliberately EXEMPT from the generic shared `roundCap` that path would
      // otherwise apply.
      //
      // CONFIRMED LIVE, `web-everything/web-everything#2549`, 2026-09-24: once the count-vs-order bug and the
      // stand-down mechanism-failure gap above were both fixed, the real `runReconcilePass` correctly stopped
      // refusing `stood-down` — and immediately hit a THIRD gap instead: `cap-exhausted` at `5/5` against
      // `NEGOTIATION_ROUND_CAP`. That 5 is `countAdvisoryComments` — the very COUNT OF ADVISORY NOTES, i.e. the
      // number of times a review has ALREADY RUN against this PR — fed into a cap meant to bound REPEATED
      // FAILURE to converge (#2117/#2298's own motivating incident: a bounced PR that never completes a
      // rearm). Applying that same floor to "a review is owed right now, because the finding it will judge was
      // JUST mechanically proven fixed" cannot be right: it caps the discovery step by counting its own past
      // discoveries, and #2549 had genuinely spent that count on ORDINARY history predating the `#xkmu3gv`
      // marker regime entirely (5 rounds, 1 genuine advisory-fix) — capping it here would leave the PR
      // PERMANENTLY stuck at `cap-exhausted` even though the actual finding is provably addressed and nothing
      // further is owed except letting the review run.
      //
      // THE SMALLER OF TWO SAFE FIXES (a full dedicated `ADVISORY_REVIEW_ROUND_CAP` counter, counted only from
      // markers newer than `#xkmu3gv`, was the other option) — chosen because this exemption is SELF-LIMITING
      // by construction, with no new counter needed: the moment this review actually runs, `review-pr.mjs`'s
      // `advise` step posts its OWN fresh advisory note UNCONDITIONALLY on every `review:human` PR — which
      // immediately flips {@link isLatestAdvisoryFindingAddressed} back to `false` for the NEXT tick. So this
      // exemption can fire AT MOST ONCE per completed advisory-fix round, and advisory-fix rounds are already
      // bounded by {@link ADVISORY_FIX_ROUND_CAP} (checked above, on the `!addressed` branch) — a PR cannot
      // cycle through this exemption more than `advisoryFixCapHere` times before THAT cap (not this one) correctly
      // stops it and hands it to a person. A normal PR that has never addressed its advisory finding (the
      // ordinary `!addressed` branch above) is completely unaffected — it never reaches this line at all.
      const advisoryFindingsHere = countFindings(pr?.comments);
      if (reviewHoldRed) { humanHandoffAdvisory('review-hold'); continue; }
      if (refuseReferralHold({ pr, refuse, withPhase })) continue;
      if (refuseUnreviewable({ pr, requiredChecks, refuse, withPhase })) continue;
      if (!reviewChecksAllow({ pr, requiredChecks, refuse, withPhase })) continue;
      dispatch.push({
        ...base, ...withPhase, kind: 'review', findings: advisoryFindingsHere,
        why: 'the admitted advisory:changes finding was already addressed by a fix postdating it (order, not' +
          ' count) — a fresh review is owed at once to judge the repaired head, exempt from the shared' +
          ' negotiation-round cap (that cap\'s own count is fed by past advisory notes — this review\'s own' +
          ' future output — not by a failure to converge)',
      });
      continue;
    }

    // Settled CI on an older main base cannot publish a newly required job. Existing repair owners
    // above keep priority; the review-local holds still apply before this mechanical fix can own it.
    const staleBase = (['needs-review', 'needs-human'].includes(phase)
      || (phase === 'queued' && withPhase.labels.includes('red-team:pending')))
      ? staleRequiredBaseRepair({ pr, requiredChecks, defaultBranch }) : null;
    if (staleBase) {
      if (refuseReferralHold({ pr, refuse, withPhase })) continue;
      if (refuseUnreviewable({ pr, requiredChecks, refuse, withPhase })) continue;
      const { stale: attempts, total } = countStaleConflictFixRounds(pr.comments, {
        currentRef: defaultBranch, currentSha: mainSha,
      });
      const why = `PR base predates required job(s) ${staleBase.missing.join(', ')} — rebase onto current ${defaultBranch}`;
      if (attempts >= conflictFixCapHere || total >= CONFLICT_FIX_ABSOLUTE_CEILING) {
        refuseCapExhausted({ ...withPhase, attempts, cap: conflictFixCapHere, capKind: 'stale-base-rebase',
          why: `${why}; durable conflict-fix count ${attempts}/${conflictFixCapHere}, total ${total}/${CONFLICT_FIX_ABSOLUTE_CEILING} — mechanical repair exhausted; a person must take it` });
      } else {
        dispatch.push({ ...base, ...withPhase, kind: 'fix', isConflict: true, mode: 'stale-base-rebase',
          staleBase: { missing: staleBase.missing, defaultBranch }, attempts, cap: conflictFixCapHere, why });
      }
      continue;
    }

    // ── STACKED-BASE CONFLICT (#3383) — its OWN branch, ahead of the generic `OWED`/`OWED_ELSEWHERE` table, for
    // the ONE `conflicted`-phase population that table's blanket "owed-elsewhere: the branch needs a rebase
    // before it can merge" answer describes a rebase NOBODY will ever perform. A PR whose `baseRefName` is not
    // `defaultBranch` is STACKED (built on another lane/PR, per `#poc-branch-declared-delivery-mode` clause 5:
    // "base is not <default>") — the drain will never land it regardless of label, so `OWED_ELSEWHERE.conflicted`
    // naming "a rebase… owed to the drain" is simply wrong for this population: nobody is coming.
    // `we:scripts/conveyor/parked-pr-conflict-watch.mjs`'s own queued-conflict grace path independently defers to
    // THIS branch for the identical reason (see that file's own `graceDue` block) rather than bouncing it via
    // `postFinding`, which would strip `review:accepted` and force a fresh human review for what is ordinarily a
    // purely mechanical rebase against the PR's OWN base — never a real reviewer-facing content conflict.
    //
    // CONFIRMED LIVE 2026-09-24: `web-everything/web-everything#2578` (`review:accepted`, base
    // `lane/3681-ratify-daemon-lifecycle`, stacked on PR #2549) went `owed-elsewhere` here and unreported by
    // `parked-pr-conflict-watch.mjs sweep --dry-run` alike, after a fixer pushed to its base — a genuine
    // stacked-PR gap no daemon closed. See `reconcile-core.test.mjs` for the pinned regression.
    //
    // BOUND ON THE SAME DURABLE MARKER/CAP `#xkmu3gv` (PR #2579) ADDED FOR THE MECHANICAL MAIN-BASE CONFLICT-FIX
    // POPULATION ({@link CONFLICT_FIX_ROUND_CAP}, `countConflictFixComments`) — this is the identical KIND of
    // work (rebase-and-resolve, never a judgment call over a reviewer's finding), just against a different ref,
    // so it shares that population's floor rather than inventing a third one. `mode: 'stacked-rebase'` and
    // `baseRefName` ride on the dispatch row so `we:skills-src/conveyor/fix-agent-brief.md`'s own STACKED-BASE
    // MODE section, and any reader, can see at a glance which ref this repair merges — the brief re-reads it LIVE
    // off the PR itself before acting, never trusting a stale value here, so a PR GitHub has since retargeted to
    // `defaultBranch` (its stacked base merged to `main` and was deleted — the ordinary, expected path) is read
    // correctly at repair time even if this row was planned a tick earlier against the old base.
    //
    // The hand-back posts the SAME `CONFLICT_FIX_COMMENT_MARKER` `rearm-review.mjs --round=conflict` posts
    // (`scripts/conveyor/conflict-fix-mark.mjs`), but touches NO label at all — unlike the ordinary conflict-fix
    // round, this PR was never bounced to `review:changes` in the first place, so there is nothing to "re-arm";
    // `review:accepted` (or whatever it already carried) rides through this repair completely untouched.
    //
    // NEVER FIRES for `baseRefName === defaultBranch` (including a `null`/unknown base) — that population falls
    // straight through, unchanged, to the existing `OWED_ELSEWHERE.conflicted` refusal below, exactly as it did
    // before this branch existed. It also never fires for any OTHER phase — a stacked PR that is `bounced`,
    // `needs-human`, etc. is handled entirely by that phase's own existing branch, unaffected by this one.
    if (phase === 'conflicted') {
      const baseRefName = pr?.baseRefName ?? null;
      const isStackedBase = Boolean(baseRefName) && baseRefName !== defaultBranch;
      if (isStackedBase) {
        // #2787-live-incident — see {@link CONFLICT_FIX_ABSOLUTE_CEILING}'s own docblock: `currentRef` is this
        // PR's OWN stacked base (never `defaultBranch` here, by construction of `isStackedBase`); a round
        // resolved against an EARLIER tip of that same base (rebased since, or a wholly different base this PR
        // once stacked on) does not count against the smaller per-target cap, only the hard ceiling.
        //
        // #4265 — `currentSha` USED TO BE HARDCODED `null` here, in contrast to the main-base branch below it
        // (which threads a real, freshly-resolved `mainSha`). With no sha, `countStaleConflictFixRounds`'s
        // sha-vs-sha comparison never fires, so EVERY recorded round matching the ref alone counted as "the
        // same conflict" — even across repairs run against DIFFERENT, since-rebased tips of that same stacked
        // base. Three repairs against three different tips of a repeatedly-rebased stacked base exhausted the
        // smaller per-target cap even though each repair genuinely targeted a NEW tip. `base.baseRefSha` is
        // this PR's OWN base ref's current tip, resolved the SAME way (a plain local `git rev-parse`) as
        // `mainSha` is for the main-base branch — see `reconcile-pass.mjs#enrichPrsWithBaseRefFacts`.
        const { stale: conflictAttempts, total: conflictTotal } = countStaleConflictFixRounds(pr?.comments, {
          currentRef: baseRefName, currentSha: base.baseRefSha,
        });
        if (conflictAttempts >= conflictFixCapHere || conflictTotal >= CONFLICT_FIX_ABSOLUTE_CEILING) {
          refuseCapExhausted({
            ...withPhase, attempts: conflictAttempts, cap: conflictFixCapHere, capKind: 'stacked-rebase',
            why: conflictTotal >= CONFLICT_FIX_ABSOLUTE_CEILING
              ? `this PR's own durable conflict-fix count is ${conflictTotal} against the hard ceiling of ` +
                `${CONFLICT_FIX_ABSOLUTE_CEILING} (${conflictAttempts} against its current target, base ` +
                `\`${baseRefName}\`) — this PR keeps re-conflicting no matter how many rounds run; a person must take it over`
              : `this PR's own durable conflict-fix count is ${conflictAttempts} against a cap of ${conflictFixCapHere}` +
                ` — mechanical rebase against its base \`${baseRefName}\` is exhausted here and a person must take it`,
          });
        } else {
          dispatch.push({
            ...base, ...withPhase, kind: 'fix', isConflict: true, mode: 'stacked-rebase', baseRefName,
            attempts: conflictAttempts, cap: conflictFixCapHere,
            why: `conflicts with its own base \`${baseRefName}\` (not \`${defaultBranch}\`) — a stacked PR the ` +
              'drain will never land regardless of labels, so this is a mechanical rebase against its base, ' +
              `never a rebase owed to the drain; ${conflictAttempts} of ${conflictFixCapHere} conflict-fix attempts are spent` +
              (conflictTotal > conflictAttempts ? ` (${conflictTotal} total rounds ever run, against earlier targets)` : ''),
          });
        }
        continue;
      }
    }

    if (!OWED[phase]) {
      if (OWED_ELSEWHERE[phase]) refuse('owed-elsewhere', { ...withPhase, why: OWED_ELSEWHERE[phase] });
      else refuse('nothing-owed', { ...withPhase, why: `phase \`${phase}\` — reviewed and queued, or already landed; this pass has nothing to dispatch` });
      continue;
    }

    // ── ONE REVIEW PER HEAD COMMIT (#2588/review-loops, epic #3383/#4075). Live-caught 2026-09-24: PR #2588 got
    // a `review:changes` verdict at 23:55Z and a `review:accepted` verdict at 00:00Z, five minutes apart, from
    // THREE separate review sessions dispatched within one 16-minute window — all reviewing the SAME head,
    // because the liveness read this pass relies on (REFUSAL 4, see this file's own header) had a gap a session
    // could fall through: a review session can finish and post its verdict to GitHub before `claude agents
    // --json` and this pass's next tick agree it is gone, so a fresh review got dispatched for a commit that
    // had, in fact, already been reviewed. This refusal is a SECOND, INDEPENDENT gate — it does not trust
    // liveness at all, only the PR's own durable record of what has already happened to its CURRENT head.
    //
    // `parseReviewedSha` recovers the head sha the LATEST accept-shaped verdict (`accepted`/`clear-human`/
    // `restamp` — never a bounce) covered, stamped by `we:scripts/review-set-label.mjs#buildVerdictComment`
    // (`stampsAcceptance`). When it equals this PR's CURRENT `headRefOid`, this exact commit has already been
    // reviewed and accepted — dispatching another review for it risks exactly the #2588 shape, a second verdict
    // landing on a commit nobody has touched since the first one. This is silent (never refuses) for a PR that
    // has only ever been BOUNCED, on purpose: a `review:changes` verdict stamps no `reviewed-sha` marker (it is
    // not an acceptance), so a real, unaddressed finding still gets its round through the ordinary paths below,
    // completely unaffected by this guard.
    //
    // ── REFUSAL 2 (review half) — no findings still owes a REVIEW: "nothing to FIX" is not "nothing to do" —
    // UNLESS that review population has itself exhausted the round cap. #2588/review-loops (epic #3383/#4075):
    // this branch used to dispatch with `attempts: 0` HARDCODED, so a PR stuck re-reading `needs-review`/
    // `needs-human` with zero findings every tick (a review session that crashes or never posts a verdict is
    // exactly this shape) re-dispatched a fresh review agent FOREVER. It reads the SAME durable count REFUSAL 3
    // binds on below.
    //
    // All three checks (the head guard, no-findings, the cap) live in {@link dispatchReviewRow} — the ONE copy,
    // shared with the ci-red-parallel review above (PR #2783 review: the review decision was duplicated here).
    if (OWED[phase] === 'review') {
      // Unreadable history blocks the advisory, while missing-job and other repair owners above still run.
      if (unreadableHeadMoveAdvisory) {
        refuse('advisory-unreadable', { ...withPhase, why: 'the newest advisory on this review:human PR cannot be read, so no review is dispatched; a person must read the thread' });
        continue;
      }
      dispatchReviewRow({ pr, requiredChecks, withPhase, base, attempts: roundAttempts(), roundCap: effectiveRoundCap, refuse, refuseCapExhausted, dispatch, now });
      continue;
    }

    // ── THE CAP, from the PR and ONLY from the PR. See the fuller note at REFUSAL 3 below.
    const attempts = roundAttempts();

    // ── REFUSAL 2 — no findings, no fixer. A fix agent handed a PR with nothing to fix invents work.
    const findings = countFindings(pr?.comments);
    if (findings === 0) {
      refuse('no-findings', {
        ...withPhase, findings: 0, comments: Array.isArray(pr?.comments) ? pr.comments.length : 0,
        why: 'no reviewer finding on this PR — a fix agent would invent work. A review, not a fix, is what an unreviewed PR is owed.',
      });
      continue;
    }

    // ── CONFLICT-FIX (#xkmu3gv) — a `bounced` PR that ALSO carries `merge-status:conflicting` is the mechanical
    // conflict-resolution population `we:scripts/conveyor/reconcile-fix-dispatch.mjs`'s own `isConflict` flag
    // already identifies (`origin/lane/xdhidso-review-human-statute-fixer`, PR #2577's routing rule). It binds
    // on its OWN, smaller cap ({@link CONFLICT_FIX_ROUND_CAP}), counted from its OWN marker
    // (`countConflictFixComments`) — NEVER the shared `roundCap`/`countRearmComments`/`countAdvisoryComments`
    // floor below, which a PR can independently have already exhausted on real review negotiation (CONFIRMED
    // LIVE: `web-everything/web-everything#2549`, `review-round:5` against the shared cap of 5, zero conflict-fix
    // rounds ever run). See that constant's own docblock for the full incident.
    // DIRTY alone stays on the ordinary review-repair path and consumes its shared allowance.
    const isConflictBounce = phase === 'bounced' && withPhase.labels.includes(CONFLICT_LABEL);
    if (isConflictBounce) {
      // #2787-live-incident — `currentRef` is `defaultBranch` (this population is, by definition, a main-base
      // conflict); `mainSha` is `origin/<defaultBranch>`'s own current tip, when the IO shell supplied one (see
      // {@link CONFLICT_FIX_ABSOLUTE_CEILING}'s own docblock). A round that resolved against an EARLIER main —
      // main moved and created a genuinely NEW conflict since — does not count against the smaller per-target
      // cap below, only the hard ceiling.
      const { stale: conflictAttempts, total: conflictTotal } = countStaleConflictFixRounds(pr?.comments, {
        currentRef: defaultBranch, currentSha: mainSha,
      });
      if (conflictAttempts >= conflictFixCapHere || conflictTotal >= CONFLICT_FIX_ABSOLUTE_CEILING) {
        refuseCapExhausted({
          ...withPhase, attempts: conflictAttempts, cap: conflictFixCapHere, capKind: 'conflict-fix',
          why: conflictTotal >= CONFLICT_FIX_ABSOLUTE_CEILING
            ? `this PR's own durable conflict-fix count is ${conflictTotal} against the hard ceiling of ` +
              `${CONFLICT_FIX_ABSOLUTE_CEILING} (${conflictAttempts} against its current target, \`${defaultBranch}\`)` +
              ' — this PR keeps re-conflicting no matter how many rounds run; a person must take it over'
            : `this PR's own durable conflict-fix count is ${conflictAttempts} against a cap of ${conflictFixCapHere}` +
              ' — mechanical conflict-resolution is exhausted here and a person must take it',
        });
        continue;
      }
      // A conflict-labelled bounce may ALSO carry an admitted `advisory:changes` finding (both routes can be
      // true of the same PR at once, e.g. `#2549`) — named on the dispatch row rather than silently dropped, so
      // a reader sees BOTH facts even though only the conflict fix is owed on THIS row (the advisory-fix branch
      // above owns dispatching the advisory repair itself, once this bounce clears and the phase reverts to
      // `needs-human`).
      const advisoryAlsoPending = withPhase.labels.includes(ADVISORY_LABELS.CHANGES);
      dispatch.push({
        ...base, ...withPhase, kind: 'fix', isConflict: true, advisoryPending: advisoryAlsoPending,
        conflictFixMechanical: pr.baseRefName === defaultBranch && ['clean', 'manifest-only'].includes(pr.conflictDisposition),
        findings, attempts: conflictAttempts, cap: conflictFixCapHere,
        why: `bounced with ${findings} finding(s) via a mechanical conflict-resolution route (merge-status:conflicting),`
          + ` nothing live is working it, and ${conflictAttempts} of ${conflictFixCapHere} conflict-fix attempts are spent`
          + (conflictTotal > conflictAttempts ? ` (${conflictTotal} total rounds ever run, against earlier targets)` : '')
          + (advisoryAlsoPending
            ? ' — this PR also carries an admitted advisory:changes finding, owed its own advisory-fix round once this conflict clears'
            : ''),
      });
      continue;
    }

    // ── REFUSAL 3 — the cap, from the PR and ONLY from the PR. `durableCounts` is what the shell read back off
    // the PR's comment thread; `countRearmComments` re-reads the same thread here so a shell that forgot to
    // supply the map cannot silently reset a burned PR to zero. NO in-process tally is consulted, by design:
    // this pass is one-shot, it carries nothing in, and a cap a restart can reset is not a cap.
    //
    // #3383 — `countAdvisoryComments` is UNIONED IN, not swapped for `countRearmComments`. A `bounced` PR that
    // ALSO carries `review:human` can run round after round without ever completing a repair-and-rearm cycle
    // (the fix keeps failing/stalling), so `countRearmComments` alone can stay pinned at 0 forever even though
    // real rounds are running — confirmed live on `#2117` (33 advisory comments against the identical findings
    // between 2026-09-15T00:24Z and 19:13Z, roughly every 20-90 minutes, no end condition) and `#2298`. What DOES
    // post once per completed round for that population is the automatic advisory-panel comment
    // (`we:scripts/operations/review-pr.mjs`'s `advise` step, #xlw02hw) — counting THAT recovers the real round
    // count. Kept as a `Math.max` alongside the rearm count, never a replacement: a PR can carry BOTH kinds of
    // history, and the cap must bind on whichever count is higher, never reset by reading only one of the two.
    // `attempts` itself is `roundAttempts()` — the SAME derivation the review population's cap reads (via
    // {@link dispatchReviewRow}), so the two can never disagree about how many attempts a PR has spent. Only the
    // `fix` population reaches this point: every `review`-owed phase returned through that helper above.
    if (attempts >= effectiveRoundCap && !sendBackRound) {
      refuseCapExhausted({
        ...withPhase, attempts, cap: effectiveRoundCap, capKind: 'fix',
        why: `the PR's own durable attempt count is ${attempts} against a cap of ${effectiveRoundCap} — auto-repair is exhausted here and a person must take it`,
      });
      continue;
    }

    // A rejected card batch (`lane/card-batch-*`, #4703) is not repaired in place: the one rejected card is extracted
    // into its own PR (`we:scripts/operations/card-batch-extract.mjs`) and the rest are re-sealed. Only this plain
    // bounce routes there; conflict/advisory/ruling fixes above keep their own `fix` kind.
    const isCardBatch = cardBatchExtract && !(attempts >= effectiveRoundCap && sendBackRound)
      && String(pr?.headRefName ?? '').startsWith('lane/card-batch-');
    dispatch.push({
      ...base, ...withPhase, kind: isCardBatch ? 'card-batch-extract' : 'fix', findings, attempts,
      ...(attempts >= effectiveRoundCap ? sendBackRoundFields : {}),
      why: attempts >= effectiveRoundCap && sendBackRound ? sendBackRoundWhy : `bounced with ${findings} finding(s), nothing live is working it, and ${attempts} of ${effectiveRoundCap} attempts are spent${isCardBatch ? ' — card batch: extract the rejected card instead of an in-place fix' : ''}`,
    });
  }

  for (const entry of dispatch) {
    if (entry.kind !== 'fix' && entry.kind !== 'card-batch-extract') continue;
    const sourcePr = prs.find((pr) => Number(pr?.number) === entry.prNumber);
    // Older/hand-opened PRs may lack an episode marker; creation still bounds starvation.
    const since = fixWaitingSince(sourcePr?.comments) || sourcePr?.createdAt;
    if (since) entry.waitingSince = since;
  }
  const timedDispatch = [];
  const exitHoldRefused = new Set();
  const ignoredExitMarksNoted = new Set();
  const exitRulingFields = ({ key, head, setAt, fixRounds, reviewRounds, commentAt, unreadable }) =>
    ({ key, head, setAt, fixRounds, reviewRounds, commentAt, unreadable });
  const exitRulingKinds = hold => [...(hold.fix ? ['fix'] : []), ...(hold.review ? ['review'] : [])];
  const exitRulingDescription = hold => hold.unreadable
    ? `exit ruling marker unreadable (posted ${hold.commentAt ?? 'at an unknown time'})`
    : `exit ruling ${hold.key} (head ${hold.head.slice(0, 9)})`;
  const exitRulingLift = 'a later readable ruling or a live-head review accept lifts the hold';
  for (const entry of dispatch) {
    const exitHold = exitRulingHolds.get(entry.prNumber);
    if (!ignoredExitMarksNoted.has(entry.prNumber)) {
      ignoredExitMarksNoted.add(entry.prNumber);
      for (const ignored of ignoredExitRulings.get(entry.prNumber) ?? []) {
        notes.push({ kind: 'exit-ruling-mark-ignored', prNumber: entry.prNumber,
          text: exitRulingIgnoredNoteText(entry.prNumber, ignored) });
      }
    }
    if (exitRulingRefuses(entry, exitHold)) {
      refusals.push({ ...entry, kind: 'exit-ruling-hold', refusedKind: entry.kind, refusedMode: entry.mode ?? null,
        exitRuling: exitRulingFields(exitHold), exitRulingHolds: exitRulingKinds(exitHold),
        why: `refused ${entry.kind}${entry.mode ? ` ${entry.mode}` : ''} — ${exitRulingDescription(exitHold)} holds this automatic round; ${exitRulingLift}` });
      if (!exitHoldRefused.has(entry.prNumber) && !exitHold.unreadable) {
        notes.push({ kind: 'exit-ruling-hold', prNumber: entry.prNumber, text: exitRulingHoldNoteText(entry.prNumber, exitHold) });
      }
      exitHoldRefused.add(entry.prNumber);
      continue;
    }
    const liveReviewer = entry.kind === 'review' ? liveReviewers.get(entry.prNumber) : null;
    if (liveReviewer) {
      refusals.push({ ...entry, kind: liveReviewer.kind, pid: liveReviewer.pid, sessionId: liveReviewer.sessionId,
        why: `a review is still live on this PR (${liveReviewer.why}); the joined-fix cap releases a CI heal, never a second review` });
      continue;
    }
    if (!['fix', 'ci-heal'].includes(entry.kind)) { timedDispatch.push(entry); continue; }
    const pr = prs.find(p => Number(p.number) === entry.prNumber);
    const facts = timingFacts(pr, { agents, repo, requiredChecks,
      reviewDispatched: dispatch.some(d => d.prNumber === entry.prNumber && d.kind === 'review') });
    const decision = joinedFixDecision({ ...facts, now, policy: fixTiming });
    if (decision.action === 'wait') {
      refusals.push({ ...entry, kind: 'fix-join-wait', deadline: decision.deadline,
        why: 'waiting for the other CI/review input within fix.joinWaitMaxMin' });
      continue;
    }
    // Preserve every existing wait/cap/liveness decision; a held fix can only lose the joined input.
    if (decision.joined && !exitHold?.fix) {
      // One fix worker, using the existing fix claim shared with CI-heal; never emit a second healer.
      if (timedDispatch.some(d => d.prNumber === entry.prNumber && d.joinedInputs)) continue;
      timedDispatch.push({ ...entry, kind: 'fix', findings: facts.findings.length,
        ...(advisoryHandoffShape(entry.labels) ? { advisoryHandoff: true } : {}),
        attempts: entry.reviewFixAttempts ?? entry.attempts,
        joinedInputs: { head: pr.headRefOid, ciFailures: facts.ciFailures, reviewFindings: facts.findings.map(c => c.body) } });
    } else timedDispatch.push(entry);
  }
  for (const [prNumber, hold] of exitRulingHolds) {
    if (!hold || exitHoldRefused.has(prNumber)) continue;
    refusals.push({ kind: 'exit-ruling-state', prNumber, exitRuling: exitRulingFields(hold),
      exitRulingHolds: exitRulingKinds(hold), why: `${exitRulingDescription(hold)} holds automatic ${exitRulingKinds(hold).join(' and ')} rounds; ${exitRulingLift}` });
  }
  for (const d of timedDispatch) {
    if (d.kind !== 'review' || !d.churnCap || notes.some(n => n.kind === 'review-churn' && n.prNumber === d.prNumber)) continue;
    notes.push({ kind: 'review-churn', prNumber: d.prNumber, loops: d.churnCap.loops, cap: d.churnCap.cap,
      text: `PR #${d.prNumber}: ${d.churnCap.loops} reviews of distinct heads (review.reviewChurn.maxLoopsPerPr=${d.churnCap.cap}) — the fix/review loop is not converging; the new head is still reviewed, and a person should look at the PR` });
  }
  try {
    const { mode, appendLine, readLocals, ...deps } = eligibilityShadowDeps({
      ...(shadowDeps ? { hermetic: true } : {}), ...shadowDeps,
    });
    runEligibilityShadow({ ...deps, dispatch: timedDispatch, prs, mode, appendLine, pathId: 'reconcile-core', readLocals });
  } catch (error) { reportShadowError(error); }
  return { dispatch: timedDispatch, refusals, notes };
}

/**
 * we:scripts/conveyor/reconcile-core.mjs#selectStatusCandidates — PURE: which PRs deserve an informative
 * `review-status:*` refresh (`we:scripts/conveyor/review-status-tag.mjs`) this tick, given this pass's own
 * `dispatch`/`refusals` output.
 *
 * EVERY PR THIS PASS HAS AN OPINION ABOUT — including `nothing-owed`. `owed-elsewhere` never meant "unrelated
 * PR": it fires for a `needs-human`/`conflicted` phase alike (`ci-red` moved OFF this table at multi-repo
 * slice 7 — it is a real `dispatch` entry, `kind:'ci-heal'`, now, not a refusal), which are real
 * conveyor-dispatched PRs stuck on something this pass does not run (a human clear, a rebase) — NOT unrelated
 * PRs. Before this function existed, `we:skills-src/conveyor/runner.mjs`'s own inline filter excluded
 * `owed-elsewhere` wholesale on the mistaken premise that it "covers every unrelated human PR" — confirmed
 * live 2026-09-05 on PR #1920: its `needs-human` refusal (kind `owed-elsewhere`) was excluded from every
 * tick's refresh sweep, so its stale `review-status:reviewing` label — left over from a session that no
 * longer exists in `claude agents --json` at all — was NEVER re-derived and cleared. `review-status-tag.mjs`
 * is idempotent and name-keyed (matches `review-<pr>`/`fix-<pr>` sessions fresh each call), so calling it on a
 * PR with nothing live simply clears any stale label — safe to call on every candidate this returns, including
 * a genuinely-foreign PR that happens to reach `owed-elsewhere` (a wasted `gh`/`claude agents` read at worst,
 * never a wrong label).
 * SAME BUG CLASS, SECOND TIME (live-caught 2026-09-22, PR #2472): a PR that moves to being owed a FIX
 * (`plan.dispatch`'s `kind:'fix'` entries — e.g. a `review:changes` bounce) used to be in NEITHER
 * `reviewsOwed` NOR `refusals`, so its status label never got re-derived once it left the review-owed
 * state. PR #2472's own `review-2472` session finished and posted its real `review:changes` verdict, but
 * `review-status:reviewing` sat stale on the PR for ~2 hours — nothing ever called `review-status-tag.mjs`
 * for it again to notice the session was `done` and clear the label. Exactly the same root shape as the
 * `owed-elsewhere` miss documented above (a real, currently-relevant PR silently excluded from the refresh
 * sweep), just a different exclusion. Fixed by adding `fixesOwed` as a THIRD candidate source, included the
 * same unconditional way `reviewsOwed` already is.
 * SAME BUG CLASS, THIRD TIME (live-caught 2026-09-26, PR #2711, card x8who76): `nothing-owed` used to be
 * excluded outright on the premise that it "genuinely means reviewed and queued, already landed, or a
 * signal-free PR unrelated to this loop" — true of its STEADY STATE, but false at the exact instant a PR
 * TRANSITIONS into it. `classifyPr` resolves `review:accepted`/`ready-to-merge` to phase `queued`, which is
 * neither in `OWED` nor `OWED_ELSEWHERE`, so it refuses as `nothing-owed` — and that exclusion meant a PR
 * whose review had JUST been accepted (carrying a `review-status:reviewing` label from the round that just
 * finished) never got `review-status-tag.mjs` called again to notice the review session/job was gone and
 * clear it. Confirmed live: PR #2711 got `review:accepted` at 13:07Z and `ready-to-merge` at 13:08Z but still
 * carried `review-status:reviewing` (added 12:59Z) at 13:12Z — the operator read "accepted AND reviewing",
 * a live contradiction. Fixed the same way as the other two: stop excluding it. `review-status-tag.mjs`'s own
 * idempotency argument above applies identically to `nothing-owed` — a PR that was NEVER live costs one
 * wasted read (or nothing at all when reads are shared, #4133) and no label ever gets written; a PR that just
 * WENT quiet finally gets its stale label cleared within one tick instead of never.
 * SAME BUG CLASS, FOURTH TIME (live-caught 2026-09-26, PR #2742, card xg790dh): the docblock above already
 * NAMED the shape ("`ci-red` moved OFF this table at multi-repo slice 7 — it is a real `dispatch` entry,
 * `kind:'ci-heal'`, now, not a refusal") but never actually closed it — a `kind:'ci-heal'` dispatch entry was
 * in NEITHER `reviewsOwed` NOR `fixesOwed` (both filter on a DIFFERENT literal `kind`) NOR `refusals` (it is a
 * `dispatch`, never refused, whenever the ci-heal cap is unspent), so a PR that moves from being owed a FIX to
 * being owed a CI-HEAL fell out of the sweep entirely, the exact same shape #2472/x8who76 already fixed for the
 * review→fix and accept→queued transitions. Confirmed live: PR #2742's `fix-2742` session finished (`state:
 * 'done'`, idle 11+ min) and CI went red on its re-push (`ci:failed`), so the very next tick's plan carries a
 * `kind:'ci-heal'` dispatch for #2742 — but `review-status:fixing` (added while the fix was genuinely live)
 * sat stale on the PR indefinitely, because nothing ever called `review-status-tag.mjs` again to notice the
 * fix session was `done` and either clear it or replace it with `healing-ci` once a ci-heal session picks it
 * up. Fixed by adding `ciHealsOwed` as a FOURTH candidate source, included the same unconditional way the other
 * three already are — `review-status-tag.mjs`'s own idempotency argument applies identically here.
 * @param {Array<{prNumber:number}>} reviewsOwed - the `kind:'review'` subset of this pass's own `dispatch`
 * @param {Array<{kind:string, prNumber:number}>} refusals - this pass's own `refusals`
 * @param {Array<{prNumber:number}>} [fixesOwed] - the `kind:'fix'` subset of this pass's own `dispatch`
 * @param {Array<{prNumber:number}>} [ciHealsOwed] - the `kind:'ci-heal'` subset of this pass's own `dispatch`
 * @returns {Array<{prNumber:number}>} reviewsOwed + fixesOwed + ciHealsOwed + every refusal, `nothing-owed` included
 */
export function selectStatusCandidates(reviewsOwed, refusals, fixesOwed, ciHealsOwed) {
  return [
    ...(Array.isArray(reviewsOwed) ? reviewsOwed : []),
    ...(Array.isArray(fixesOwed) ? fixesOwed : []),
    ...(Array.isArray(ciHealsOwed) ? ciHealsOwed : []),
    ...(Array.isArray(refusals) ? refusals : []),
  ];
}
