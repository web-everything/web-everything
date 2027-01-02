#!/usr/bin/env node
import { readReviewChecks } from './lib/review-ci-gate-io.mjs';
import { classifyChildFailure } from './lib/child-failure-class.mjs';
import { assertCapability } from './lib/repo-profile.mjs';
import { resolveHandoffSettings } from './lib/handoff-settings.mjs';
import { writeLabelWithHandoff, signalFixDispatch } from './lib/fix-handoff.mjs';
import { readCompletePrComments } from './conveyor/pr-comments-complete.mjs';
import { createMqLiveReader, mqSameHeadGuard, createMqSameHeadRefreshStore, createMqSameHeadRefreshOptions, mqSameHeadRefreshStatePath, readDrainQueueSafety, redTeamEnqueueHold } from './lib/drain-queue-safety.mjs';
import { readDrainRedTeamEvidence } from './lib/drain-red-team-evidence.mjs';
import { directMergeRedTeamGate } from './lib/direct-merge-red-team.mjs';
import { readStandingRuling, readOperatorIssues, headIsCardOnly, headBelongsToPr, readUneditedCommentIds, standingRulingScope } from './conveyor/standing-ruling-io.mjs';
import { resolveApprovalLicensesEnqueue, proveHumanOnlyLicense } from './lib/human-only-enqueue-license.mjs';
import { isDrainTransientPath } from './lib/transient-paths.mjs';
import { resolveSkipRebaseApprovedHumanSurface, readApprovedHumanSurfaceHold, refreshHeldHead, refreshApprovedHeadChecked, retainApprovedHumanQueueHead } from './lib/approved-human-surface-hold.mjs';
/**
 * merge-ai-prs.mjs — sweep OPEN pull requests and merge the AI-generated ones that are safe to land.
 *
 * SOLE WRITER TO MAIN (#2290). This drain is now the ONLY route that runs `gh pr merge` — /pr (pr-land) and
 * /finish (lane-resume) stop merging directly and instead enqueue (`ready-to-merge`) + trigger a single-couple
 * drain pass here (`--only=<pr>`). The one merge call routes through the shared gate (`scripts/lib/pr-merge-gate.mjs`,
 * caller 'drain'); every other route is REJECTED by that gate unless the documented `WE_MERGE_BREAK_GLASS=1`
 * admin override is set. A single serialized writer is the prerequisite for JIT NNN numbering. Because it is the
 * sole writer, the drain also OWNS the post-land WE derived-artifact regen (#2182/#2173, `regenDerivedOnLand`):
 * after a pass that lands ≥1 WE couple it reproduces `gen:inventory` + `gen:reference-index` and commits+pushes
 * any change to main (pr-land can no longer do this — it does not merge). Reuses lane-drain's `DERIVED_REGEN`.
 *
 * WHY: under #2183 every producer completes by opening a ready-to-merge PR; a lander merges them. This is that
 * lander. It lists open PRs, keeps only the ones that are UNAMBIGUOUSLY AI-generated (EVERY commit co-authored
 * by Claude), and merges the ones whose required `test` check is green and that GitHub reports cleanly
 * mergeable — via the SAME self-approved, non-admin `gh pr merge` the `/pr` flow uses. It NEVER uses `--admin`,
 * never force-merges, and refuses any PR with a human-authored commit.
 *
 * CONVERGENCE (#2188 — /merge ↔ drain become ONE label-scoped lander). Bare, it sweeps EVERY qualifying AI PR
 * (the `/merge` orphan sweep). With `--label ready-to-merge` it scopes to producer-completed PRs (the F1
 * signal) — the `/drain` role. Either way it now honours cross-item `blockedBy`: each PR's `.lane-manifest.json`
 * (read off its head ref) supplies its backlog `item` + `blockedBy`, and PRs merge in a **cascade** — a PR whose
 * blocker is still an open (unlanded) PR DEFERS until that blocker merges (mirrors the lane-drain `planWatch`
 * cascade). The PR merge IS the single clear point (the label leaves with the closed PR — no `queued.json`
 * unqueue). Orphan PRs (no manifest) have no `blockedBy` → always ready, so the bare sweep is unchanged.
 *
 * SAFETY (why this is not a rubber-stamp):
 *  - AI-generated gate: a PR qualifies ONLY if every commit carries the `Co-Authored-By: Claude …` trailer
 *    (surfaced by gh as a commit author with an anthropic identity). One human commit ⇒ the PR is skipped.
 *  - Green gate: the required `test` check must be SUCCESS. A missing/failed `test` ⇒ skipped. (`cla` /
 *    `Workers Builds` are non-required and ignored, matching branch protection + the /pr contract.)
 *  - Mergeable gate: GitHub's mergeStateStatus must be CLEAN or UNSTABLE (mergeable; only non-required checks
 *    red) and mergeable == MERGEABLE. BEHIND (needs rebase), DIRTY, BLOCKED, DRAFT ⇒ skipped and reported
 *    (a BEHIND PR is left for its author / a later rebase — the sweep never force-updates someone's branch).
 *  - Non-admin merge only: `gh pr merge <n> --merge --delete-branch`. If branch protection blocks it, that
 *    is surfaced, never overridden.
 *
 * REBASE-DROP MANIFEST (#2198 — kills the "manifest lands then conflicts every other PR" wall). Every lane
 * writes `.lane-manifest.json` to the SAME repo-root path, so the first PR lands it and every OTHER open lane PR
 * then goes CONFLICTING on that one shared path (observed 2026-07-03: 1 landed, ~24 walled on the manifest
 * alone while real code merged clean). Before merging, a certified + green PR that is only CONFLICTING/BEHIND is
 * rebuilt onto main with the manifest dropped, via pure plumbing (merge-tree → temp-index write-tree →
 * commit-tree with main as FIRST parent → push to the `lane/*` ref, NO checkout — guard-safe). A real
 * (non-manifest) conflict is left as a skip for a human. The rebuilt tip re-runs `test`, so it lands on a later
 * watch pass; that is expected progress, not a merge failure. Disable with `--no-rebase-drop`. (Shared helper:
 * `scripts/lib/rebase-drop-manifest.mjs`, reused by `scripts/lane-resume.mjs land`.)
 *
 * SAFE-CONTENT REBASE-DROP (#2371 — widens the above beyond the manifest-only case). When the manifest resolver
 * skips a candidate with a REAL (non-manifest) conflict, it is retried with `scripts/lib/rebase-drop-content.mjs`:
 * if EVERY conflicting hunk in EVERY conflicting path is non-overlapping (the two sides changed disjoint base-
 * line ranges — e.g. two `/slice` PRs each merely appending their own verdict to the same report file), the tip
 * is rebuilt with the safe union of both sides and pushed, same no-checkout plumbing, same "re-runs `test` before
 * it lands" gate. Any genuinely overlapping hunk is left, as before, for `/finish` — this never guesses on
 * semantic divergence. Disable with `--no-content-rebase-drop` (or `--no-rebase-drop`, which disables both).
 *
 * WATCH (#2194 — /drain converges onto THIS lander). Bare, this is ONE cascade pass (`/drain`). With `--watch`
 * it becomes the long-lived monitor (`/drain watch`): it re-sweeps the labelled PRs on a fixed `--interval=N`
 * (default 30s), landing each the instant it becomes eligible (green + mergeable), in the same blockedBy
 * cascade order — so a producer that opens a ready-to-merge PR while the watch runs gets it landed on the next
 * poll. `--max-idle=N` bounds the follow: after N consecutive passes that merge nothing AND have nothing left
 * deferred, the watch exits 0 (an unbounded `--watch` runs until Ctrl-C). This retires the `queued.json` poll —
 * the label lander is now the single collection point for ALL producer output (`/workflow`, `/pr`, solo lanes).
 * A pass waiting ONLY on a timed overlap-yield (below) never counts as idle — it may still clear by polling.
 *
 * OVERLAP-YIELD (#4308 — the land-time complement of #4295): a ready PR X HOLDS for a bounded window when a
 * LARGER PR Y touching the same file(s) is already open, in review, on the same base. Settings-driven
 * (`we:scripts/drain-overlap-yield-config.json`, `{enabled, windowMinutes}`, edited only via `node
 * scripts/backlog.mjs overlap-yield-config`), on by default (a trial). One-off overrides, never persisted:
 *   node scripts/merge-ai-prs.mjs --label=ready-to-merge --overlap-yield            # force-enable for this run
 *   node scripts/merge-ai-prs.mjs --label=ready-to-merge --no-overlap-yield         # force-disable for this run
 *   node scripts/merge-ai-prs.mjs --label=ready-to-merge --overlap-yield-window=20  # override the window (minutes)
 * (also `WE_DRAIN_OVERLAP_YIELD=1|0`; a CLI flag beats the env var; `--overlap-yield`+`--no-overlap-yield`
 * together, or a non-`0`/`1` env value, is a usage error.)
 * `WE_DRAIN_YIELD_SKIP_RED=1|0` defaults to 1; 0 restores the old always-yield behaviour.
 * See `we:scripts/conveyor/land-overlap-yield.mjs`.
 *
 * Usage:
 *   node scripts/merge-ai-prs.mjs --dry-run            # list every open PR + the merge/skip verdict, merge NOTHING
 *   node scripts/merge-ai-prs.mjs --dry-run --json     # machine-readable verdicts
 *   node scripts/merge-ai-prs.mjs                       # merge every qualifying AI PR (green + cleanly mergeable)
 *   node scripts/merge-ai-prs.mjs --pr=12               # consider ONLY PR #12 (still subject to every gate)
 *   node scripts/merge-ai-prs.mjs --only=12 --label=ready-to-merge --this-repo # #2290 single-couple FAST DRAIN (what /pr + /finish shell to stay instant)
 *   node scripts/merge-ai-prs.mjs --only=12 --label=ready-to-merge          # #2683 fast drain, target = the LOCAL repo's PR #12; the full constellation is listed for cross-repo blockedBy ordering context
 *   node scripts/merge-ai-prs.mjs --only=12 --only-repo=owner/frontierui --label=ready-to-merge # #2683 fast drain whose target PR #12 lives in a SIBLING repo (still ordered against the whole constellation)
 *   node scripts/merge-ai-prs.mjs --base=main           # restrict to PRs targeting <base> (default: any)
 *   node scripts/merge-ai-prs.mjs --label=ready-to-merge # the /drain role: scope to producer-completed PRs, merge in blockedBy order
 *   node scripts/merge-ai-prs.mjs --label=ready-to-merge --dry-run # print the blockedBy-ordered merge plan, merge NOTHING
 *   node scripts/merge-ai-prs.mjs --label=ready-to-merge --watch --interval=30 # the /drain-watch monitor: poll + land as PRs go green (--max-idle=N bounds it)
 *   node scripts/merge-ai-prs.mjs --label=ready-to-merge --watch --until-batches-idle  # self-terminate when the active batch is fully delivered (#2330; reads the active-progress feed — --batch-feed=<path> to point at the primary's copy)
 *   node scripts/merge-ai-prs.mjs --label=ready-to-merge --watch --until-batches-idle --max-runtime-min=60  # the push-at-close drain: a wall-clock lifetime cap (#2395); the whole-process lease is held automatically (#2449)
 *   node scripts/merge-ai-prs.mjs --label=ready-to-merge --under-lease=<owner>  # #2449 a resident-daemon child pass: run WITHOUT acquiring — the declared live holder (the daemon) owns the lease + heartbeat
 *   node scripts/merge-ai-prs.mjs --label=ready-to-merge --no-drain-lease  # escape hatch: skip the whole-process lease entirely (tests / break-glass)
 *   node scripts/merge-ai-prs.mjs --label=ready-to-merge # #2257/#2287 — the ONE /drain sweeps ALL 3 constellation repos BY DEFAULT (WE+frontierui+plateau-app), one global blockedBy cascade
 *   node scripts/merge-ai-prs.mjs --label=ready-to-merge --this-repo # #2287 — opt OUT: scope to the cwd repo only (a deliberately single-repo drain)
 *   node scripts/merge-ai-prs.mjs --repos=frontier-ui/frontierui,plateauapp/plateau-app # sweep an explicit repo set (comma-separated owner/name slugs)
 *
 * MULTI-REPO (#2257/#2287 — the single /drain lander sweeps all 3 constellation repos BY DEFAULT). Neither
 * `--repos` nor `--this-repo` → the constellation (self's owner × web-everything/frontierui/plateau-app, self
 * first); `--repos=a,b` is an explicit set; `--this-repo` scopes to the cwd repo only. Every `gh pr list/view/edit/merge` is
 * `--repo`-scoped and candidates from ALL repos merge in ONE global `blockedBy` cascade — REQUIRED, not
 * optional: the backlog is WE-global, so a frontierui PR can be `blockedBy` a WE item, and independent per-repo
 * drains could not sequence that. A remote-repo PR reads its manifest via the GitHub API (never a local clone).
 * REBASE-DROP (#2198) still needs pure LOCAL git plumbing (merge-tree/commit-tree/push) — for the local clone's
 * own repo it runs in `process.cwd()`; for a remote constellation repo (frontierui/plateau-app) it routes
 * through that repo's SIBLING clone (`../frontierui`, `../plateau-app`, provisioned at the lane-pool root —
 * #2263/#2303) when one exists, so a CONFLICTING/BEHIND non-local lane tip can be rebuilt too. No sibling clone
 * provisioned ⇒ left for its author, unchanged. Landing a frontierui/plateau PR still needs that repo's own
 * required `test` check + branch protection (#2242/#2243/#2246) or GitHub blocks the merge.
 *
 * Exit codes: 0 = swept (merged 0+ qualifying PRs, none failed); 2 = at least one merge attempt FAILED
 * (surfaced); 3 = duplicate backlog NNN survives on main — the #2318 tripwire, a globally-red state that needs
 * a human; 4 = `gh` listing failure (env/auth/rate-limit — bad input or `gh` unavailable, #3383: kept OFF exit 3
 * so a transient `gh` hiccup is never misread as the duplicate-NNN tripwire); 5 = red-main dispatch-freeze
 * stop-the-line (#2681).
 */
// we:xniq7xs — `isAiAuthor`/`isAiCommit`/`isMechanicalMergeCommit`/`isAiGeneratedPr`/`hasLabel` moved to
// `./lib/ai-pr-authorship.mjs` (a zero-dependency leaf) so `scripts/lib/pr-limit.mjs` can reuse the SAME
// AI-authorship rubric without inheriting this file's own heavy transitive import graph. `isAiGeneratedPr`/
// `hasLabel` are imported normally (this file's OWN code below still calls both directly); the other three
// are re-exported ONLY (mirrors `pr-land.mjs`'s own `forge-land-provider.mjs` split of used-here vs.
// re-exported-only names) — every existing importer of THIS file keeps resolving all five unchanged.
import { runRenamedPrRefresh, resolveRefreshSettings, logRefreshSettings } from './lib/renamed-pr-refresh.mjs';
import { shaCacheRepo, resolveFastDrainScopeSetting, resolveFastDrainListingSetting, readFastDrainRoundListing, readFastDrainRoundDefaultBranch, mergeLiveTargetIntoRows, shouldReadContextCommits, filterToFastDrainTarget, readLegacyManifestCached, readLegacyLocalManifestAt } from './lib/fast-drain-scope.mjs';
import { listLeanOpenPrsPaged, useFastDrainContext, readFastDrainContext, readFastDrainPassInventory, readFastDrainFacts, fastDrainPrKey, fastDrainListingAfterBranches, budgetSnapshotRefresh } from './lib/fast-drain-context.mjs';
import { resolveCachedDefaultBranch, createLiveDefaultBranchReader, defaultBranchHold, validDefaultBranch } from './lib/default-branch-cache.mjs';
import { carriesAccount, isTrustedMarkerAuthor, isOperatorAuthored } from './lib/marker-authorship.mjs';
import { withCommentAccounts } from './lib/comment-accounts.mjs';
import { isAiGeneratedPr, hasLabel } from './lib/ai-pr-authorship.mjs';
import { createHash } from 'node:crypto';
import { meteredPrCommitsAsync } from './lib/gh-metered-reads.mjs';
import { OPEN_PR_LIST_LIMIT, isDegradedOpenPrListing, filterOpenPrsByLabel } from './lib/no-search-backed-pr-list.mjs';// #2925/#xkfv491 (we:backlog/fix-review-ciheal-deadlock) — see this file's own re-export note (further down,
// beside `latestRequiredCheck`) for why `collapseRollupToLatestPerName`/`rollupRowKind` now live in their own
// dependency-free `./lib/rollup-collapse.mjs` rather than here.
import {
  collapseRollupToLatestPerName, latestCheckNamed, isFailedCheckRow,
  requiredCheckReadNeeded, requiredCheckRunsEndpoint, mergeRequiredCheckRuns,
} from './lib/rollup-collapse.mjs';
import { describeBlockedChecks, sendBackBlockedGates } from './lib/drain-blocked-reason.mjs';
import { CODEQL_CHECK_NAME, loadDrainGateSettings } from './lib/codeql-gate.mjs';
export { isAiAuthor, isAiCommit, isMechanicalMergeCommit, isDrainBookkeepingCommit } from './lib/ai-pr-authorship.mjs';
export { isAiGeneratedPr, hasLabel };
import { execFileSync, spawnSync } from 'node:child_process';
import { cascadePolicy } from './lib/policy-cascade.mjs';
import { readGit, readGh } from './lib/proc-read.mjs';
import { GH_ARGV, PR_COMMENTS_PAGE_SIZE, parseJsonLines } from './lib/review-label-provider.mjs'; // PR #4631 round 3 — the paginated reads the carry needs
import { existsSync, readFileSync, writeFileSync, realpathSync, statSync, mkdirSync, renameSync, unlinkSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve, join, dirname, isAbsolute } from 'node:path';
import { homedir, tmpdir } from 'node:os';
import { createLabelEnsurer, isLabelNotFoundError } from './lib/label-memo.mjs';
import { rebaseDropManifest, gitRunner } from './lib/rebase-drop-manifest.mjs';
// fix-couple-split — a couple lands WHOLE in one pass or not at all (hold + contiguous order + carrier pre-flight).
import { planCoupleCascadeStep, carrierPreflight, openSiblingRefSet, candKey, isImplHalf, isCoupleCarrier } from './lib/couple-cascade.mjs';
import { rebaseDropContent } from './lib/rebase-drop-content.mjs';
import { healNnnCollision } from './lib/nnn-collision-heal.mjs';
// Rebase resolution (2026-08-08): the UNION of four independent concerns on one import line — #2979's accept
// fingerprint reader (`parseReviewedDiff`), #2832/#984's hold-invariant helpers (`READY_TO_MERGE_LABEL`,
// `isReviewHoldLabel`, `decideParkReadyStrip`), #2890's null-contract diff mapper (`diffHunksFrom`), and
// #x9xqexm's contribution fingerprint reader (`parseReviewedContribution`). None supersedes another.
import { scoreEscalation, parseDeviationDisclosure, diffHunksFrom, decideReviewGate, acceptanceCoversHead, REVIEW_LABELS, REVIEW_LABEL_META, reconcileEscalationReasonBlock, decideDurableEscalationRecord, bodyHasEscalationReason, shouldApplyReviewLabel, hasUnclearedReviewLabel, hasReviewLabel, parseReviewedSha, parseReviewedDiff, parseReviewedContribution, parseOperatorClearance, parseLatestHumanClearedSha, humanClearanceLapse, shouldReparkForTestTampering, buildClearanceRevocationComment, READY_TO_MERGE_LABEL, isReviewHoldLabel, decideParkReadyStrip, isEngineTierPath,
  // #2766/#2767 — the mutual-exclusivity park decision (imported HERE, the leaf module, never from
  // `review-set-label.mjs`, which itself imports `computeNetDiffText` FROM this file — a back-import would
  // be a circular module cycle). `review-set-label.mjs` re-exports both for discoverability under the
  // single-label-home doctrine (#2644); the decision itself lives beside `shouldReparkForTestTampering`, the
  // predicate that already proves this target's own precondition (see `decideParkToHuman`'s own docstring).
  decideParkToHuman,
  decideMechanicalPark, // PR #4631 (ruling a) — the drain-only `review:held-mechanical` park
  normalizeDiffFingerprint, // card xu7kxtt — strict net-diff identity for carrying a clearance
} from './lib/review-escalation.mjs';
import { emptyBaselineState, parseBaselineState, serializeBaselineState, getBaseline, recordBaseline, diffBaseline } from './lib/review-baseline-state.mjs';
import { mergePr, hasNonEmptyBody, scanTestTampering, retargetStackedPrs, describeStackedTestGamingOrigin } from './lib/pr-merge-gate.mjs';
import { askMergeOwner, startMergeOwnerPass, reportMissingMergeOwner } from './lib/merge-owner-check.mjs';
import { DERIVED_REGEN, DERIVED_OUTPUT_PATHS, numberPendingHashes, isPostLandTreeDirty, landedNumberFor, resolveLandedItem } from './lane-drain.mjs'; // #2899 A5 — `resolveLandedItem` shares lane-drain's ONE resolve-on-land home, exactly as `numberPendingHashes` shares its numbering (never a fork)
import { isHash } from './backlog/id.mjs'; // #2393 — a stackParent hash's bornAs-on-main lookup is hash-only
import { withNumberingLock, withLandWriteLock, acquireDrainLease, heartbeatDrainLease, releaseDrainLease, drainLeaseStatus, drainOwner, DRAIN_LOCK_ROOT, localRepoSlug } from './readiness/drain-lock.mjs'; // #2391 — numbering-critical-section mutex + (#2683) the merge-write mutex (withLandWriteLock, same lock key) + (#2395) whole-process drain lease a `--watch` monitor holds for its lifetime + (#3440) localRepoSlug keys that lease per-repo
import { findDuplicateIds, summarizeDuplicates } from './lib/duplicate-id-tripwire.mjs';
import { autoStrandedSweepPass } from './backlog-stranded-sweep.mjs'; // xvr2o8r — the strict #3916 auto-resolve backstop, run once per pass (see runStrandedSweepStep below); never a second resolver, shares resolveLandedItem via that module
// xsbyo56 — the PARSE half of #2324's escalation-reason block, reused (not re-implemented) so the #2832
// held-reconcile comment can name the SPECIFIC file(s) a park already scored, not just the hold label.
import { parseEscalationReason } from './review-detail.mjs';
import { deriveResolutionBasis, graduatedToFromBody, renderResolutionBasisBanner } from './lib/review-render.mjs'; // #2447 — the graduatedTo resolution-basis banner (presentation only; never gates)
import { readSharedOpenPrs, readShaCache, writeShaCache, snapshotOpenCount, nextLimit } from './lib/pr-snapshot.mjs';
import { listOpenPrsPagedHydratedCompleteAsync as listOpenPrsPagedHydrated, resolvePrListPaging, parseListOutput } from './lib/pr-list-paged.mjs'; // refuses a short inventory (rows < totalCount)
import { withListRetryAsync as withListRetry } from './lib/gh-list-retry.mjs'; // 504 incident 2026-11-03 — retry a transient 5xx list with backoff; a persistent failure throws + raises gh-list-failed
import { markPrSnapshotDirty } from './lib/pr-snapshot-store.mjs';
const FAST_DRAIN_SOURCE_MAX_AGE_MS = 10 * 60_000;
import { backfillAllReviewRuns, backfillOpenReviewRuns } from './lib/review-run-index.mjs';
/** Optional discovery hints must never reject the drain's open-PR context. */
export function backfillDrainReviewRuns(context, {
  backfill = backfillOpenReviewRuns, backfillAll = backfillAllReviewRuns, resolveDir = resolveRunsDir, localSlug,
} = {}) {
  // Reserve half the shared tick budget for full-store progress, even if the open
  // pass repeatedly exhausts its allocation or cannot report its spend.
  const TICK_PARSE_BUDGET = 50;
  const OPEN_PARSE_BUDGET = 25;
  let used = OPEN_PARSE_BUDGET; // Unknown spend consumes the entire assigned allocation.
  try {
    const spent = backfill(context, { runsDir: resolveDir(), localSlug, maxParses: OPEN_PARSE_BUDGET });
    used = Number.isSafeInteger(spent?.parsed) && spent.parsed >= 0 ? spent.parsed : OPEN_PARSE_BUDGET;
  } catch { /* The unchanged bounded evidence scan remains authoritative. */ }
  const left = TICK_PARSE_BUDGET - used;
  if (left > 0) {
    try { backfillAll({ runsDir: resolveDir(), maxParsesPerCall: left }); }
    catch { /* The full backfill is a hint too: the capped scan stays authoritative. */ }
  }
  return context;
}
import { resolveRunsDir } from './operations/run-store.mjs';
import { resolveCardNumbering } from './lib/policy-cascade.mjs';
import { logQueueNumbering, mainAcceptsBranchNumbering, prepareBranchBeforeEnqueue, finishBranchPreparation, openReservationPr, probeQueuedLand, repairHashOnMain, fallbackMinNext, sweepQueuedHashCards, hashBacklogFiles } from './lib/queue-branch-numbering.mjs';
import { handOffDrainFollowup, buildFollowupInput } from './lib/drain-followup-job.mjs'; // x4y74wj — the post-merge follow-up as a detached job (see the follow-up point)
import { extractManifestFromBody, manifestAuditLine, asItemId, isItemId, repoKeyFromSlug, manifestBaseForRepo } from './readiness/lane-manifest.mjs';
import { readFreeze, migrateLegacyFreeze, resolveLegacyFreezeMarkerPath, pendingLegacyFreezeMarkers } from './readiness/red-main-remediation.mjs'; // #2681 — the RED-MAIN dispatch-freeze the sole writer consults (stop-the-line while main is red)
// #2399 — the ONE remote-manifest `gh api` argv, shared with `/finish` (lane-resume) so the two readers never
// drift. Re-exported to keep this file's public surface (and its tests' import site) stable.
import { remoteManifestApiArgs } from './lib/remote-manifest.mjs';
import { writeAllSync } from './lib/write-all-sync.mjs';
import { deliveredItemNumsFromPr, deliveredHashFromPr, declaredResolvedIdsFromPr } from './lib/open-pr-items.mjs'; // #3441 — the STRICT delivery extractor (batch-final-segment-only, no bare #NNN citations) for the non-manifest resolve-on-land path; #xqpqyr2 — declaredResolvedIdsFromPr adds the ride-along-card signals
// #2859 — the single canonical argv→flags reduction and reconcile predicate, pulled out to a dependency-free
// leaf so plateau-app's drain-daemon guard can mirror it (and a cross-repo contract test can pin the mirror
// to this source). See scripts/lib/reconcile-predicate.mjs for the full rationale.
import { parseArgvFlags, reconcileWouldRunFor } from './lib/reconcile-predicate.mjs';
import { createPrestageCache, resolvePrestageSettings, prestageCi, prestageRequiredChecks, labelSignature, enqueuePrestage } from './lib/drain-prestage.mjs';
import { reviewCiGate } from './lib/review-ci-gate.mjs';
import { resolveRequiredChecks } from './lib/check-state-predicate.mjs';
import { REQUIRED_WORKFLOWS_UNSATISFIED, resolveRefreshOnUnsatisfiedWorkflows, handleRequiredWorkflowsRefusal, resolveRefreshOnStaleMergeGate, handleStaleMergeGate } from './lib/merge-queue-enqueue.mjs';
import { recordEnqueueOutcome } from './lib/drain-poison-guard.mjs';
import { createAsyncShadow } from './lib/drain-async-shadow.mjs';
import { appendDaemonEvent } from './lib/daemon-events.mjs';
import { createDrainMergeStrategy, resolveDrainMergePolicy, queueEnqueueModeFromPolicy, createQueueRequiredChecksOf } from './lib/drain-merge-strategy.mjs'; // xtpxusq — merge-delivery strategy (drain-direct | github-merge-queue)
// #3215 — the drain applies holds of its own (a fresh park, a #2409 stale-acceptance re-park); this is the
// same ledger `review-set-label.mjs` already writes through for the review seam, never a second format.
import { buildVerdictRecord, appendVerdict, labelVerdictOf, buildLedgerEvent, EVENT_TYPES, parseLedgerEvents, verdictLedgerPath } from './lib/verdict-ledger.mjs';
import { ensureFreshGithubAppEnv } from './lib/github-app-auth-env.mjs';
import { isDaemonCaller } from './lib/github-auth-policy.mjs';
// x2e120n — per-step pass timing ("why so slow", the resident drain daemon's history.jsonl carried only a
// pass's TOTAL ms, no breakdown). See pass-timings.mjs's own header for the full shape/rationale.
import { buildSkipReasons, formatSkipSummary, formatSkipReasonsLine } from './lib/drain-skip-reasons.mjs';
import { createCardGrouping, runCardGroupPass, readGroupState, resolveCardGroupStatePath } from './lib/card-group.mjs';
import { readQueueFacts } from './lib/merge-queue-adaptive-batching.mjs';
import { readQueueEntryFiles } from './lib/queue-file-overlap.mjs';
import { createStepTimer, formatTimingsSummary, PASS_STEP_ORDER } from './lib/pass-timings.mjs';
import { mapWithConcurrency, runEnqueueCandidates, canParallelEnqueue, createBranchPreparationRequired, shouldPrepareBranchBeforeEnqueue, formatConcurrencySources } from './lib/drain-concurrency.mjs';
import { execDrainAsync } from './lib/drain-gh-async.mjs';
export { mapWithConcurrency } from './lib/drain-concurrency.mjs';
import { runLedgerShadow, formatShadowLine } from './lib/drain-ledger-shadow.mjs'; // #5444 — ledger gate in SHADOW beside the labels; journals, never decides
import { drainReviewGateFact, readDrainLedgerSnapshot, recordDrainLedgerFacts } from './lib/drain-ledger-facts.mjs';
import { computeOverlapContext, parseOverlapYieldOverrides, isExemptItem, overlapRowKey, readyToMergeLabelTimeMs } from './conveyor/land-overlap-yield.mjs'; // + readyToMergeLabelTimeMs: the drain order's ready-at (same cached label read) // #4308 — the land-time overlap-yield planner (see planLabelDrain's own `overlapContext` param)
import { confirmedHeldTargetKey, filterEnqueueableOverlapRows, resolveOverlapYieldOnlyToEnqueueableSetting, formatOverlapYieldOnlyToEnqueueableSetting, resolveOverlapYieldRequiresLandableSetting, formatOverlapYieldRequiresLandableSetting } from './conveyor/overlap-yield-enqueueable.mjs';
import { rankByDeliveryPriority, resolvePrioritySettings, PRIORITY_CLASSES, PRIORITY_MODES } from './lib/delivery-priority.mjs'; // drain order (2026-10-10): the shared P0-P4 class rule
import { readDeliveryPrioritySettings } from './conveyor/delivery-priority-shadow.mjs'; // drain order: the shared aging/cap settings (platform preference `deliveryPriority`)
import { execFileSyncThrottled } from './lib/gh-throttle.mjs'; // drain order: the operator-override labeler read
import { resolveCascade, platformPreference } from './lib/policy-cascade.mjs'; // drain order: `drain.order` / `drain.priorityMode` via the shared cascade
import { readSettings as readDeclaredDrainSettings } from './lib/settings-files.mjs'; // drain order: the tool layer (`drain` block of the declared settings)
import { CONSTELLATION_REPOS, canonicalizeSlug, repoKeyForSlug } from './lib/constellation-repos.mjs';
import { resolveSiblingRepoName, siblingCloneStatus, provisionMissingSiblingClones } from './lib/sibling-clone-provision.mjs';
import { readLiveFixClaim } from './conveyor/fix-procedure.mjs';
import { PREP_REVIEW_HEADLINE, prepNoteCoversHead } from './conveyor/prep-review.mjs'; // card x5f2daz — the light prepare-PR review record
import { prepareItemFromRef } from './operations/prepare-pr.mjs';
import { applyHumanClearanceCarry, latestHumanClearance, sanitizeActor } from './lib/human-clearance-carry.mjs'; // #xnqxtdy
import { loadMergeQueueSettings, hookEnabled as mergeQueueHookEnabled, prioritizeMainFix, readMergeFreshnessFacts, decideMergeQueueAction, refreshedStatePath, readRefreshed, recordRefreshed, refreshStalePr, couplePinExcuses, readMainFixPriority } from './lib/merge-queue-hook.mjs'; // card xs1hdl7 — the merge-queue freshness hook (see the merge site)
import { readMainRedPriority, readMainRedState } from './lib/main-red-priority.mjs';
import { prepareDrainFreeze, drainFreezeSignal, flatText } from './lib/red-main-freeze-shared.mjs';
import { resolveRedMainHoldSetting, resolveRedMainMode, decideRedMainHold, RED_MAIN_HOLD_REASON, freezeUnreadableOnly } from './lib/red-main-hold.mjs';
import { resolveAcceptCarryForward, latestAcceptRecord, decideAcceptCarryForward, laterReviewHold } from './lib/accept-carry-forward.mjs'; // card xu7kxtt (#5472) — an identical net diff keeps the accept
import { decideQuarantineHold, resolveFixFiles, listedPrFiles } from './lib/red-main-quarantine.mjs'; // mode `quarantine` (OFF by default until its red-team review)
import { readPinnedChangedFiles, workflowEditHold } from './lib/merge-queue-enqueue.mjs';
import { changeKind, judgeChange, loadReviewAfterMerge, markReviewOwed, readRequestFacts, REVIEW_OWED_AFTER_MERGE, REVIEW_OWED_LABEL } from './lib/change-kind.mjs';
import { decideDrainWorkflowEditHold, decideWorkflowHoldRepark, resolveDrainWorkflowEditHuman } from './lib/drain-workflow-edit-hold.mjs';
import { readQuarantine } from './lib/red-main-quarantine-io.mjs'; // the "contain" third of the red-main safety net: while main is red only the main-fix PR(s) land
export { remoteManifestApiArgs };

// #2414 — the local, machine-scoped FIRST-DRAIN-SIGHTING manifest baseline the land-time tamper gate diffs a
// landing PR against. Covers "edits after the drain first sees the ready-to-merge PR" (post-queue), NOT
// everything since review. CACHE-LOSS is NOT a benign fail-safe: losing this file makes the gate fail OPEN AND
// re-capture the current (possibly-tampered) body as the new trusted baseline — a durable bypass if the loss
// races a tamper (see review-baseline-state.mjs's cache-loss residual). Co-located with the park-state cache;
// resolved against cwd.
function recordEnqueue(outcomes, repo, outcome) {
  return recordEnqueueOutcome({ outcomes, repo, outcome, emit: appendDaemonEvent });
}

const mqSameHeadRefreshStore = createMqSameHeadRefreshStore({ path: mqSameHeadRefreshStatePath() });

const REVIEW_BASELINE_STATE_PATH = resolve(process.cwd(), '.claude/skills/drain/review-baseline-state.json');

const argv = process.argv.slice(2);
const flags = parseArgvFlags(argv); // #2859 — single source: scripts/lib/reconcile-predicate.mjs

// ── PURE helpers (unit-tested in scripts/__tests__/merge-ai-prs.test.mjs) ──────────────────────────────

/** Only a non-daemon Actions dry-run may use the workflow's read-only token. Fail closed on any other dry-run spelling. */
export function isCiReadonlyDryRun(env, argv) {
  const flags = argv.filter(a => /^--(no-)?dry-run(=|$)/.test(a));
  let daemon = true;
  try { daemon = isDaemonCaller(env); } catch { /* fail closed */ }
  return env.GITHUB_ACTIONS === 'true' && !daemon && !env.WE_GH_DAEMON_CALLER &&
    flags.length === 1 && flags[0] === '--dry-run';
}

/**
 * #2423 — read EVERY occurrence of a REPEATABLE `--<name>` flag off the raw argv. The last-write-wins `flags`
 * object above (`flags[name] = …` in a loop) keeps ONLY the final occurrence, so a flag a caller may legitimately
 * pass more than once (`--no-review-escalation=12 --no-review-escalation=34`) would silently drop all but the
 * last. This collects them in order. A BARE occurrence (`--<name>` with no `=value`) is recorded as `true`; a
 * valued one (`--<name>=v`) as its raw string `v`. Pure.
 * @param {string[]} argv - the raw `process.argv.slice(2)` (or a test's stand-in)
 * @param {string} name - the flag name WITHOUT the leading `--`
 * @returns {Array<true|string>}
 */
export function collectFlagOccurrences(argv, name) {
  const out = [];
  const prefix = `--${name}`;
  for (const a of Array.isArray(argv) ? argv : []) {
    if (a === prefix) { out.push(true); continue; }
    if (typeof a === 'string' && a.startsWith(`${prefix}=`)) out.push(a.slice(prefix.length + 1));
  }
  return out;
}

/**
 * #2423 — parse the `--no-review-escalation` flag into a per-PR relief plan. The flag is REPEATABLE and each
 * value is comma-separated, so `--no-review-escalation=12,34 --no-review-escalation=56` scopes relief to PRs
 * 12/34/56. A BARE `--no-review-escalation` (no value, or an empty value) still means the LEGACY pass-wide
 * waiver (`passWide: true`) — the whole escalation rubric off for the pass. Pure.
 *   - `passWide` — true iff any BARE occurrence is present (the deprecated pass-wide form).
 *   - `prs`      — the de-duplicated positive PR numbers named across every valued occurrence.
 * A `#`-prefixed or whitespace-padded number is tolerated; a non-numeric/≤0 token is dropped.
 * @param {string[]} argv
 * @param {string} [name='no-review-escalation']
 * @returns {{passWide: boolean, prs: number[]}}
 */
export function parseNoReviewEscalation(argv, name = 'no-review-escalation') {
  let passWide = false;
  const prs = [];
  for (const occ of collectFlagOccurrences(argv, name)) {
    if (occ === true || String(occ).trim() === '') { passWide = true; continue; } // a BARE flag → legacy pass-wide waiver
    for (const part of String(occ).split(',')) {
      const t = part.trim().replace(/^#/, '');
      if (!t) continue;
      const n = Number(t);
      if (Number.isInteger(n) && n > 0) prs.push(n);
    }
  }
  return { passWide, prs: [...new Set(prs)] };
}

/**
 * #2423 — the per-PR relief decision. Given a candidate's FRESH `decideReviewGate` verdict and whether this PR
 * was named in `--no-review-escalation=<pr#>`, decide whether to WAIVE its park to a merge. Pure. Relief is
 * DELIBERATELY narrow: it waives ONLY an agent-reviewable `review:pending` park (`action:'park'`,
 * `applyLabel:review:pending`, `humanRequired:false`). It NEVER waives:
 *   - `review:human` (a gate-self/statute edit — human-only, never waivable by an operator flag, #2285), nor
 *   - `review:changes` (`action:'wait-author'` — the reviewer actively rejected the diff).
 * A non-relieved PR, or a gate that already says `merge`, is never touched. Because runCli keeps the escalation
 * rubric LIVE for a scoped `=<pr#>` (only a BARE flag turns it off pass-wide), a fresh gate-self verdict on the
 * named PR still surfaces here as `humanRequired` and is correctly refused.
 * @param {{action?:string, applyLabel?:string, humanRequired?:boolean}} gate - a `decideReviewGate` verdict
 * @param {{relieved?:boolean}} [o]
 * @returns {{waive:boolean, reason?:string}}
 */
export function applyEscalationRelief(gate, { relieved = false } = {}) {
  if (!relieved || !gate) return { waive: false };
  if (gate.action !== 'park') return { waive: false }; // merge / wait-author (review:changes) — nothing waivable
  // #2409 — a stale-acceptance re-park (the head advanced past the reviewed commit) is NOT a "review never
  // arrived" pending park; it is a different concern (the accepted tree is no longer the landing tree). The
  // pending-relief valve must NEVER waive it, even though it carries review:pending — a fresh look is required.
  if (gate.staleAcceptance) {
    return { waive: false, reason: 'stale acceptance (#2409) — head advanced past the reviewed commit; not waivable by the pending-relief valve' };
  }
  // #2412 review-fix (adversarial round 1, finding 2) — an ENGINE-tier PR awaiting the independent hardened
  // validator is NOT a "review never arrived" pending park either, for the same reason a stale acceptance
  // isn't: this park's applyLabel/humanRequired shape is otherwise indistinguishable from an ordinary one, so
  // without this check the operator's per-PR relief valve would waive the exact requirement #2412 exists to
  // enforce on the first stuck-looking engine-tier PR anyone points it at.
  if (gate.awaitingIndependentValidator) {
    return { waive: false, reason: 'engine-tier PR awaiting the independent hardened validator (redteam:accepted, #2412) — not waivable by the pending-relief valve; the review is not "stuck", it is genuinely incomplete' };
  }
  if (gate.humanRequired || gate.applyLabel === REVIEW_LABELS.human) {
    return { waive: false, reason: 'review:human is human-only — never waivable by a per-PR relief valve (#2285)' };
  }
  if (gate.applyLabel !== REVIEW_LABELS.pending) return { waive: false };
  return { waive: true, reason: 'per-PR --no-review-escalation relief — agent-reviewable review:pending waived to a merge (#2423)' };
}

/**
 * #2683 — does this PR match the `--only=<pr>` fast-drain TARGET? Pure. PR numbers are per-repo, so a bare
 * `--only=12` on the default constellation scope must not match a same-numbered PR in a sibling repo. Rules
 * (first match wins):
 *   - number mismatch → never.
 *   - `--only-repo=<slug>` given → the PR's repo must equal it (the explicit sibling-PR case, e.g. pr-watch).
 *   - else a SINGLE-repo sweep (`repoCount === 1`: `--this-repo` → the cwd repo, OR `--repos=<one>` → one
 *     explicit slug) → match (the legacy `/pr` + `/finish` callers, which scope the sweep and pass NO
 *     `--only-repo`; without this branch a `--repos=<remoteslug>` `/finish` would filter its own target out).
 *   - else (a multi-repo default sweep with no `--only-repo`) → match ONLY the local/cwd repo (disambiguate).
 * @param {{prNumber:(number|string), onlyPr:(number|string), repo:(string|null), onlyRepo:(string|null), isLocal:boolean, repoCount:number}} o
 * @returns {boolean}
 */
export function matchesOnlyTarget({ prNumber, onlyPr, repo, onlyRepo, isLocal, repoCount } = {}) {
  if (String(prNumber) !== String(onlyPr)) return false;
  if (onlyRepo) return repo === onlyRepo;
  if (repoCount === 1) return true;
  return !!isLocal;
}

/**
 * Locate the user's primary checkout to ff-sync after a land, INDEPENDENT of how the drain clone was made
 * (#xwokc1n). Resolution order: an explicit `--primary=<path>` (wins), else the `WE_PRIMARY` env, else the
 * clone's git alternates file (`.git/objects/info/alternates` → `<primary>/.git/objects` → `<primary>`) — the
 * legacy `git clone --reference/--shared` case. A `--local` clone (the drain skill's own provisioning) has NO
 * alternates, so without the flag/env the old alternates-only finder silently returned null and the primary
 * rotted unseen (observed 75 commits behind). Returns an absolute path or null (the caller skips + logs
 * loudly). PURE except the alternates read, injected as `readAlt` for the unit test.
 */
export function resolvePrimaryPath(cwd, { flag, env } = {}, readAlt = (p) => readFileSync(p, 'utf8')) {
  if (typeof flag === 'string' && flag.trim()) return resolve(cwd, flag.trim()); // relative --primary → against cwd, not process.cwd()
  if (typeof env === 'string' && env.trim()) return resolve(cwd, env.trim());
  try {
    const alt = readAlt(resolve(cwd, '.git/objects/info/alternates')).trim().split('\n')[0];
    if (alt) return resolve(alt, '..', '..');            // <primary>/.git/objects → <primary>
  } catch { /* no alternates file → not locatable this way */ }
  return null;
}

/**
 * Decide + perform the post-land ff-sync of the user's PRIMARY checkout (#xwokc1n). PURE except the injected
 * `exec` (git spawner) and `isCwd` (self-check) — so every branch is unit-testable (the sync lived untested in
 * the CLI before). Returns `{ synced, reason, warn }`:
 *   - `synced:true`  → a pure `git pull --ff-only` succeeded.
 *   - `synced:false` → deliberately skipped; `reason` ∈ from-primary | not-located | not-a-repo | not-on-main |
 *     dirty | status-failed | diverged. `warn` gates the log: LOUD for an actionable skip (a bad `--primary`,
 *     a dirty/diverged primary), QUIET for the benign ones (cwd IS the primary — already ff-synced by the
 *     `localSynced` pull above; or unlocatable with NO flag/env hint, the common single-checkout run).
 *
 * Two review fixes (#xwokc1n, PR #202) baked in:
 *   1. The dirty guard uses `--untracked-files=no` — only TRACKED uncommitted work blocks the sync. Untracked
 *      scratch/build cruft (near-universal on a real primary) must NOT perpetually skip it (that would re-rot
 *      the very thing this exists to fix); `git pull --ff-only` is already safe against clobbering untracked
 *      files (it aborts, caught as `diverged`). The strand being guarded against was an autostash-pop over
 *      TRACKED work — untracked files were never the hazard.
 *   2. `not-located` warns ONLY when a `--primary`/`WE_PRIMARY` hint was given but resolved to nothing (a
 *      typo, worth shouting about). With NO hint, cwd is almost certainly the primary itself (already synced),
 *      so it stays quiet instead of nagging "pass --primary" on every single-checkout land.
 * No `--autostash` anywhere (the 2026-07-03 strand). Best-effort; the caller never fails a land on this.
 */
export function syncPrimaryOnLand({ exec, primary, hinted = false, isCwd = () => false }) {
  if (!primary) return { synced: false, reason: 'not-located', warn: !!hinted };
  try { if (isCwd(primary)) return { synced: false, reason: 'from-primary', warn: false }; } catch { return { synced: false, reason: 'from-primary', warn: false }; }
  const at = (a) => String(exec(['-C', primary, ...a]) ?? '').trim();
  let branch; try { branch = at(['rev-parse', '--abbrev-ref', 'HEAD']); } catch { return { synced: false, reason: 'not-a-repo', warn: true }; }
  if (branch !== 'main') return { synced: false, reason: 'not-on-main', warn: true, branch: branch || 'unknown' };
  let dirty; try { dirty = at(['status', '--porcelain', '--untracked-files=no']); } catch { return { synced: false, reason: 'status-failed', warn: true }; }
  if (dirty) return { synced: false, reason: 'dirty', warn: true };
  try { at(['pull', '--ff-only']); return { synced: true, reason: 'synced', warn: false }; }
  catch { return { synced: false, reason: 'diverged', warn: true }; }
}

/**
 * #xkfv491 — the MOST RECENT rollup entry for a check name, which is the only one that describes the CURRENT
 * tree. A head SHA routinely carries SEVERAL runs of the same check: a workflow `concurrency` group cancels the
 * in-flight run when a new one supersedes it, leaving a CANCELLED entry sitting next to the SUCCESS that
 * actually finished.
 *
 * Both callers below used `roll.find(...)`, i.e. the FIRST entry by name — and GitHub returns the rollup in
 * creation order, so `find` reliably picked the OLDEST run. Observed on PR #1042: `test` had CANCELLED at
 * 18:34:02 (superseded) at index 0 and SUCCESS at 18:35:32 at index 1, so the drain read the PR as not-green
 * and skipped it every pass while `gh pr checks` reported a pass — the two disagreed because `gh` collapses to
 * the latest run per name and the drain did not. Three PRs were held at once (#1042, #1046, #1012), and the
 * twin `isRequiredCheckFailed` would have stamped `ci:failed` on a genuinely green PR from the same evidence.
 * Re-running CI does NOT clear it: the cancelled entry stays in the rollup and a re-run only appends.
 *
 * WE TRUST GITHUB'S ORDER — the rollup arrives in creation order, so the LAST matching entry is the newest.
 * An earlier cut of this fix ranked entries by a timestamp instead, to be robust to an ordering GitHub does
 * not actually emit. That bought three defects and no observed benefit (review of PR #1049), so it is gone:
 *   • it compared one run's `completedAt` against another's `startedAt` — different clocks, so a run that
 *     ENDED late outranked the newer run that had only STARTED;
 *   • an entry with no usable stamp ranked as globally OLDEST, so an in-flight run could never suppress a
 *     stale SUCCESS;
 *   • it needed a special case for the `0001-01-01T00:00:00Z` sentinel GitHub reports for an unfinished run.
 * If a rollup ever arrives out of creation order, that is the moment to revisit — not before.
 *
 * CHECK RUNS OUTRANK COMMIT STATUSES. A rollup can mix two shapes: a `CheckRun` (produced by the workflow) and
 * a legacy `StatusContext` (posted through the commit-statuses API by anyone holding `statuses:write` — a
 * collaborator, a bot, an installed App). Plain last-wins across both would let a `test`-named status posted
 * after the real run OVERRIDE its FAILURE and clear the merge gate, which the pre-#xkfv491 `find` did not
 * allow. So when any CheckRun matches the name, only CheckRuns are considered; a StatusContext decides only
 * when the workflow has produced nothing at all.
 *
 * THE UNION MEMBER IS READ OFF `__typename`, NOT GUESSED FROM `name` (PR #1049 review). Every live
 * `gh pr view --json statusCheckRollup` row carries `__typename` (verified on PR #1049 itself), so the
 * authoritative tag is free. An earlier cut inferred "this is a CheckRun" from the presence of `name` — correct
 * against raw gh output, but `rollupToCheckRows` (`we:scripts/fetch-parked.mjs#rollupToCheckRows`) re-normalises
 * rows to `{ name: c.name || c.context }`, so every StatusContext in that output would have classified as a
 * CheckRun and the preference above would have silently collapsed to plain last-wins. A row with NO (or an
 * unrecognised) `__typename` is therefore treated as UNTRUSTED rather than as a CheckRun: it ranks in its own
 * tier, below any tagged CheckRun. {@link rollupRowKind} does the classification; the pool is the FIRST
 * non-empty tier of `CheckRun` → untagged → `StatusContext`.
 *
 * Latest-wins is the principled rule, not "ignore CANCELLED": if the NEWEST run is cancelled then the check
 * genuinely has no current verdict and the PR must not land. Pure.
 * @param {{statusCheckRollup?: Array<object>}} pr
 * @param {string} requiredCheck
 * @returns {object|null} the newest matching entry, or `null` when the check has not reported at all.
 */
export function latestRequiredCheck(pr, requiredCheck = 'test') {
  if (pr?.requiredCheckReadError) return null;
  return latestCheckNamed(pr?.statusCheckRollup, requiredCheck);
}

/**
 * CodeQL gate knob. `scripts/drain-gate-settings.json` `{drainBlocksOnCodeQL}` (default ON): when on, the drain
 * refuses to land a PR whose `CodeQL` check concluded FAILURE (new code-scanning alerts in the changed code),
 * parking it with a clear reason like a red required check. CodeQL is not a branch-protection required check, so
 * PR #4236 landed red with a high-severity alert; this closes that gap in the drain. It only ADDS a refusal.
 * A missing/malformed file falls back to ON (fail closed).
 */
// CODEQL_CHECK_NAME / loadDrainGateSettings live in ./lib/codeql-gate.mjs (card x8cnbii) so the fix daemon reads the SAME gate.
export { CODEQL_CHECK_NAME, loadDrainGateSettings };
const DRAIN_GATE_SETTINGS = loadDrainGateSettings();

/** Did the latest `CodeQL` check on this PR conclude FAILURE (new alerts)? Pure; an absent/pending/passing CodeQL is false. */
export function isCodeQLFailed(pr) {
  const check = latestRequiredCheck(pr, CODEQL_CHECK_NAME);
  if (!check) return false;
  return String(check.conclusion || check.state || '').toUpperCase() === 'FAILURE';
}

/** Resolve capped/missing rollup evidence against the listed head, never a moving branch.
 * gh's PR listing caps contexts at 100 (#3432); even a visible check may have a newer run
 * beyond that cap. Read all REST pages before replacing the required name's evidence.
 * Read failures are unknown, not CI failures, and must be retried next pass.
 */
export async function resolveRequiredCheck(pr, { repo = null, requiredCheck = 'test', exec = execFileP, onDeferred = () => {} } = {}) {
  if (!requiredCheckReadNeeded(pr, requiredCheck)) return pr;
  const resolved = { ...pr };
  delete resolved.requiredCheckReadError;
  try {
    if (!pr?.headRefOid) throw new Error('PR head SHA is missing');
    const { stdout } = await exec('gh', ['api', requiredCheckRunsEndpoint(repo, pr.headRefOid, requiredCheck), '--paginate', '--slurp'], {
      encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
    });
    resolved.statusCheckRollup = mergeRequiredCheckRuns(pr, requiredCheck, stdout);
  } catch (error) {
    resolved.requiredCheckReadError = `required check "${requiredCheck}" direct read failed; deferred this pass: ${String(error.message || error).split('\n')[0]}`;
    onDeferred(resolved.requiredCheckReadError);
  }
  return resolved;
}

// #2925/#xkfv491 — `collapseRollupToLatestPerName`/`rollupRowKind` now live in their OWN dependency-free module,
// `we:scripts/lib/rollup-collapse.mjs` (we:backlog/fix-review-ciheal-deadlock): `we:scripts/operations/
// pr-status.mjs` needed this exact collapse too (its `reduceCheckState` had the identical stale-rerun defect —
// see that function's own header), but it is the declaring module of the `pr-reconcile` READ-ONLY operation,
// which must import nothing that can act — and this file imports `node:child_process`/`node:fs` writes/etc.
// throughout. `collapseRollupToLatestPerName` (imported up top, beside `./lib/ai-pr-authorship.mjs`) is used
// here directly by `latestRequiredCheck` above and re-exported unchanged; `rollupRowKind` is re-exported ONLY
// (nothing in THIS file calls it locally any more) — mirrors `./lib/ai-pr-authorship.mjs`'s own
// used-here-vs-re-exported-only split. Every existing importer of either name FROM THIS FILE (`we:scripts/
// fetch-parked.mjs`, `we:scripts/readiness/conveyor-state.mjs`, `we:scripts/conveyor/ci-red-recovery-watch.mjs`,
// `we:scripts/progress-board.mjs`, and the test importing `rollupRowKind` directly) keeps working unchanged.
export { collapseRollupToLatestPerName };
export { rollupRowKind } from './lib/rollup-collapse.mjs';

/** Is the required `test` check green on this PR's rollup? (Other checks — cla, Workers Builds — are ignored.)
 *  Reads the LATEST run of that check (#xkfv491), never the first-listed one. */
export function isRequiredCheckGreen(pr, requiredCheck = 'test') {
  const check = latestRequiredCheck(pr, requiredCheck);
  if (!check) return false;
  const concl = String(check.conclusion || check.state || '').toUpperCase();
  return concl === 'SUCCESS';
}

/** Is the required `test` check DEFINITIVELY red (failed/cancelled/timed-out/errored) on this PR's rollup? The
 *  twin of `isRequiredCheckGreen` (#2421), reading the same LATEST run (#xkfv491) — so a superseded CANCELLED
 *  run can no longer stamp `ci:failed` on a PR whose current run went green. A MISSING check (not yet reported)
 *  is NOT failed — it reads as in-flight (`checking`), never `ci:failed`; only a check GitHub has actually
 *  concluded red counts. */
export function isRequiredCheckFailed(pr, requiredCheck = 'test') {
  return isFailedCheckRow(latestRequiredCheck(pr, requiredCheck));
}

/**
 * we:backlog/heal-wait-for-rerun (landing-freeze fix, 2026-09-27) — the THIRD member of the {@link
 * isRequiredCheckGreen}/{@link isRequiredCheckFailed} pair: is the required check PRESENT on this head but not
 * yet concluded either way? "Not green" is NOT the same claim as "failed" — a check GitHub has not finished
 * running yet is neither, and a caller that folds "not green" into "must still be failed" misreads a check
 * still in flight on the CURRENT head as a concluded failure.
 *
 * LIVE INCIDENT this closes, 2026-09-26/27 (web-everything/web-everything): `main` went red then green, the
 * mechanical rebase (`we:scripts/conveyor/ci-red-recovery-watch.mjs`) rebased each stuck PR onto the new tip
 * and re-triggered CI, and every one of them still carried a STALE `ci:failed` label from before the rebase.
 * `we:scripts/progress-board.mjs#classifyPr`'s own `ci:failed`-label fallback branch read
 * `!isRequiredCheckGreen(pr)` as license to trust that stale label — true for BOTH "concluded failed" AND
 * "restarted after the rebase, not concluded yet" — so a PR whose new run was still `pending` (or had already
 * gone green by the time a ci-heal session actually looked) got a wasted Opus/Sonnet ci-heal dispatched against
 * it anyway. Of ~10 ci-heal sessions dispatched inside one hour, 7 (PRs #2782/#2778/#2772/#2779/…) ended "no
 * change needed" for exactly this reason.
 *
 * A MISSING check (never reported at all — {@link latestRequiredCheck} returns `null`) is deliberately NOT
 * pending either: that is silence, not evidence, and a caller's own empty-rollup fallback (see
 * `isRequiredCheckFailed`'s own docblock for the identical distinction on the failed side, and `classifyPr`'s
 * `xx6kg3f` history for why a degraded read must still trust a stale label rather than silently clearing it)
 * keeps doing whatever it already did with that case — this function only ever narrows a caller's `ci:failed`
 * trust, never widens it. Reads the LATEST run (#xkfv491), same as its two siblings — never re-derived.
 *
 * "Pending" is read POSITIVELY off an in-flight state, never as "neither green nor failed" (PR #2787 review):
 * a check that CONCLUDED `SKIPPED`/`NEUTRAL`/`STALE` is terminal and will never re-run, so treating it as
 * in flight would suppress a stale `ci:failed` forever and let the PR read `queued` with a check that never
 * passed. Any non-empty conclusion is terminal; otherwise the CheckRun `status` (or legacy StatusContext
 * `state`) must name an in-flight value.
 * @param {object} pr
 * @param {string} [requiredCheck]
 * @returns {boolean}
 */
export function isRequiredCheckPending(pr, requiredCheck = 'test') {
  const check = latestRequiredCheck(pr, requiredCheck);
  if (!check) return false;
  if (String(check.conclusion || '').trim()) return false;
  const phase = String(check.status || check.state || '').toUpperCase();
  return IN_FLIGHT_CHECK_STATES.has(phase);
}

/** CheckRun `status` values (QUEUED…REQUESTED) and StatusContext `state` values (PENDING, EXPECTED) that mean
 *  "this run has not concluded yet" — the only states {@link isRequiredCheckPending} reads as pending. */
const IN_FLIGHT_CHECK_STATES = new Set(['QUEUED', 'IN_PROGRESS', 'WAITING', 'PENDING', 'REQUESTED', 'EXPECTED']);

/**
 * #2421 — the ratified ci-lifecycle label taxonomy (#2281 Fork 2: `ci:failed` opens a deterministic `ci:*`
 * state family; `blocked` stays bare to match its bare sibling `ready-to-merge`). Keyed by the semantic state
 * name so callers never hand-spell the label string. `ready` reuses the EXISTING `ready-to-merge` label
 * (#2196/#2199) — this taxonomy does not mint a second label for the same state.
 */
export const CI_LIFECYCLE_LABELS = { checking: 'checking', failed: 'ci:failed', blocked: 'blocked', ready: 'ready-to-merge' };

/** Provisioning metadata (#2279-style single source) for the two NEW ci-lifecycle labels this ruling mints —
 *  `ready-to-merge` is minted elsewhere (pr-land.mjs, the first-applier) and deliberately NOT duplicated here. */
export const CI_LIFECYCLE_LABEL_META = {
  [CI_LIFECYCLE_LABELS.checking]: { color: 'BFD4F2', description: 'Required checks are still running — CI truth not yet known (#2281)' },
  [CI_LIFECYCLE_LABELS.failed]: { color: 'D93F0B', description: 'Required check failed — the producer must fix and re-push (#2281)' },
  [CI_LIFECYCLE_LABELS.blocked]: { color: 'D4C5F9', description: 'Waiting on a cross-item blockedBy dependency to land first (#2281)' },
};

/**
 * #2421 — the #2281 ruling's TOTAL ci-lifecycle label function, generalizing #2216's green-only
 * `reconcileGreenLabels` to every state an open, producer-owned AI PR can be in. Pure. Exactly ONE of the four
 * `CI_LIFECYCLE_LABELS` values is "the" state for any input — no state is ever left to be inferred from a
 * label's ABSENCE (the directive #2281 codifies). Precedence (checked in order, first match wins):
 *   1. `blocked`        — a manifest `blockedBy` item is still open (cross-item ordering, independent of CI).
 *   2. `ready-to-merge`  — the required check is green.
 *   3. `ci:failed`      — the required check has definitively failed/cancelled/timed-out.
 *   4. `checking`        — none of the above: checks are still in flight (the default/fallback state).
 * @param {{blocked?:boolean, checkGreen?:boolean, checkFailed?:boolean}} o
 * @returns {'blocked'|'ready-to-merge'|'ci:failed'|'checking'}
 */
export function lifecycleLabelFromCiTruth({ blocked = false, checkGreen = false, checkFailed = false } = {}) {
  if (blocked) return CI_LIFECYCLE_LABELS.blocked;
  if (checkGreen) return CI_LIFECYCLE_LABELS.ready;
  if (checkFailed) return CI_LIFECYCLE_LABELS.failed;
  return CI_LIFECYCLE_LABELS.checking;
}

/**
 * #2421 — what label add/remove calls does a caller need to reach the `desired` ci-lifecycle state? Pure.
 * Enforces "at most one of `owned` present" (the exactly-one invariant, scoped to the labels THIS caller is
 * allowed to manage — `owned`). `desired` outside `owned` is a legal no-add (e.g. `ready-to-merge`, which the
 * CLI wiring below deliberately excludes from `owned` — see the caller for why) but its `owned` siblings are
 * still cleared, so a PR that reaches that state still sheds any stale `checking`/`ci:failed`/`blocked` label.
 * @param {{currentLabels?:Array, desired:string, owned?:string[]}} o  `owned` defaults to all four states.
 * @returns {{toAdd:string[], toRemove:string[]}}
 */
export function planCiLifecycleLabelUpdate({ currentLabels = [], desired, owned = Object.values(CI_LIFECYCLE_LABELS) } = {}) {
  const has = (name) => hasLabel({ labels: currentLabels }, name);
  const toAdd = desired && owned.includes(desired) && !has(desired) ? [desired] : [];
  const toRemove = owned.filter((name) => name !== desired && has(name));
  return { toAdd, toRemove };
}

/**
 * A parked hold that has since been resolved leaves a stale `review:pending` sitting beside a real
 * `review:accepted` — a retry review accepts, but `review-set-label.mjs` correctly refuses to label
 * OVER a live hold, so the accept and the still-standing park both land. The drain's own merge decision
 * requires `review:accepted` present AND no hold label present (`hasLabel`'s callers, `HOLD-INTEGRITY
 * #2820` above), so this contradiction reads as "still held" and the PR sits merge-eligible-looking but
 * permanently skipped, needing a human or a session to notice the contradiction and run
 * `review-set-label.mjs --to=accepted` by hand. Pure detector; the caller applies the sanctioned CLI
 * resolution — this never edits labels itself, only says whether the contradiction is present.
 * @param {{currentLabels?:Array}} o
 * @returns {boolean} true iff both `review:accepted` and `review:pending` are present at once
 */
export function hasStaleReviewPendingBesideAccept({ currentLabels = [] } = {}) {
  const has = (name) => hasLabel({ labels: currentLabels }, name);
  return has('review:accepted') && has('review:pending');
}

/**
 * The evidence the drain's carry needs beyond the one page `gh pr view --json comments` returns (PR #4631 round 3): the
 * COMPLETE thread when that page is full (a hold, or the clearance itself, past comment 100 would be invisible) and the
 * PR's formal reviews. Any read miss yields `reviews: null`, which the carry refuses (fails closed to the re-park). Injected
 * readers keep this testable; it never throws.
 * @returns {{comments: Array, reviews: Array|null}}
 */
export function readDrainCarryEvidence({ comments = [], readComments, readReviews } = {}) {
  try {
    let thread = Array.isArray(comments) ? comments : [];
    if (thread.length >= PR_COMMENTS_PAGE_SIZE) {
      thread = readComments();
      if (!Array.isArray(thread)) return { comments: Array.isArray(comments) ? comments : [], reviews: null };
    }
    const reviews = readReviews();
    return { comments: thread, reviews: Array.isArray(reviews) ? reviews : null };
  } catch { return { comments: Array.isArray(comments) ? comments : [], reviews: null }; }
}

/**
 * The clearance read of the gate below: accounts are added once, and the clearance and the carry step both see those
 * rows. An unreadable thread or account is explicitly unknown, never evidence of an absent clearance.
 */
export function readTamperClearance({ comments, gh }) {
  try {
    if (!Array.isArray(comments)) return { read: false, comments: null, humanClearedSha: null };
    const rows = withCommentAccounts(comments, { gh });
    return { read: true, comments: rows, humanClearedSha: parseLatestHumanClearedSha(rows) };
  } catch { return { read: false, comments: null, humanClearedSha: null }; }
}

/**
 * The drain's anti-test-gaming gate, carry step (card xu7kxtt, #5472; extracted from `runCli` in PR #4631 round 3 so the
 * decision is a pure, testable function next to `shouldReparkForTestTampering` rather than inline control flow). Live
 * #4535: the operator cleared head A, the merge queue moved it to B with a byte-identical net diff, and the gate re-parked
 * `review:human` for a second approval of the same bytes. The clearance (`humanClearedSha`) is rebound to the live head
 * only when ALL of: the setting is on; the net diff was SCORED (an empty / unscored text is never fingerprinted) and read
 * AT `headSha` (`netDiffText.rev === headSha`); `headSha` is the head the merge is pinned to (`pinnedHeadSha`); the
 * latest trusted accept record is a HUMAN clearance (`carry.human` — an agent accept never carries a human clearance) naming
 * exactly the `humanClearedSha` the gate already parsed (`carry.from`); its strict reviewed-diff equals the live head's; and
 * nothing after it stands against it (a later verdict, an unrecognised comment, a standing formal review — `reviews` is the
 * PR's formal reviews, `null` = unreadable, which refuses).
 * Anything else returns `humanClearedSha` unchanged, so the caller's re-park still fires (fails closed). `retryable`
 * (PR #4631 ruling a) says the refusal was a READ miss (the head moved under the pass, an unscored or mis-bound diff, an
 * unreadable thread / review list), not a decision about the PR: the caller then parks with the drain's own
 * `review:held-mechanical` (`decideTestGamingPark`), which the carry sweep retries; a decided refusal parks `review:human`.
 * @returns {{humanClearedSha: string|null, carried: boolean, reason: string, retryable: boolean}}
 */
export function carryHumanClearanceOnIdenticalDiff({ setting, comments, reviews = null, humanClearedSha = null, headSha = null, pinnedHeadSha = null, netDiffText = null, readHeadDiff = null, applyNumberingCarry = null } = {}) {
  const unchanged = (reason, retryable = false) => ({ humanClearedSha, carried: false, reason, retryable });
  if (!humanClearedSha || !headSha) return unchanged('no human clearance / live head to carry');
  if (humanClearedSha === headSha) return unchanged('the clearance already names the live head');
  // The merge is pinned to the pass-start head (`--match-head-commit`); a clearance carried onto any other head would
  // let the pinned commit merge on another commit's proof.
  if (pinnedHeadSha !== headSha) return unchanged('the live head is not the head this pass will merge; identity unproven', true);
  // `readHeadDiff(headSha)` (the drain's call site: `readNetDiffAtHead` in the PR's clone) reads the live head's own diff,
  // only once a carry is otherwise possible; `netDiffText` is the already-read form. A throw is an unscored read.
  if (typeof readHeadDiff === 'function') {
    try { netDiffText = readHeadDiff(headSha); } catch { netDiffText = null; }
  }
  if (!netDiffText?.scored || typeof netDiffText.text !== 'string' || !netDiffText.text) return unchanged('the live net diff is unscored; identity unproven', true);
  // PR #4631 round 7 (toctou-head-binding): the diff must be the live head's OWN — read at that SHA (`rev` is the commit
  // `computeNetDiffText` actually diffed). A diff read at the branch name can describe another commit than `headSha`.
  if (netDiffText.rev !== headSha) return unchanged('the net diff was not read at the live head; identity unproven', true);
  const carry = decideAcceptCarryForward({
    setting, record: latestAcceptRecord(comments, Array.isArray(reviews) ? reviews : null),
    headSha, headDiff: normalizeDiffFingerprint(netDiffText.text),
  });
  if (carry.action === 'carry' && carry.human && carry.from === humanClearedSha) {
    return { humanClearedSha: headSha, carried: true, reason: carry.reason, retryable: false };
  }
  // The strict fingerprint changes when the drain numbers cards. Reuse the durable human carry writer;
  // its exact git proof and live pre-write guard remain mandatory, and it cannot grant an agent a human clearance.
  if (typeof applyNumberingCarry === 'function' && setting === 'on') {
    const humanClearance = latestHumanClearance(comments);
    if (humanClearance?.sha === humanClearedSha) {
      const numbered = applyNumberingCarry({ humanClearance, headSha, headDiffSha: headSha, headDiff: netDiffText.text });
      if (numbered?.carried?.recorded) return { humanClearedSha: headSha, carried: true,
        reason: numbered.carried.mechanicalReason, retryable: false };
      if (numbered?.action === 'defer') return unchanged(numbered.reason, true);
    }
  }
  return unchanged(carry.reason, carry.retryable === true);
}

/** The production tamper-park callback, shared with the carry wiring regression tests. */
export function createTamperParkCarryCallback({ pr, repo, exec, dryRun = false, ...options } = {}) {
  return evidence => applyHumanClearanceCarry({ ...options, evidence, pr, repo, exec, dryRun,
    numberingOnly: !!evidence.humanClearance && !evidence.humanClearance.diff && !evidence.humanClearance.contribution,
    readNumberingLiveEvidence: options.readNumberingLiveEvidence
      ?? (() => readLiveDrainCarryEvidence({ pr, repo, exec })),
  });
}

/**
 * May a marker-less accept's fingerprint be derived from git at all (PR #4631 round 7, red-team)? Only when that accept
 * still stands: it is the latest trusted accept record, nothing after it on the thread is a verdict, a possible hold or a
 * body-derived hold, and no formal review stands against it — the same rule the restamp path applies
 * (`latestAcceptRecord` / `decideAcceptCarryForward`). A full first page (a later comment could be past it) or an
 * unreadable review list is a miss, never "nothing stands against it": no derivation, so coverage falls back to SHA
 * identity (the stricter path). Pure apart from the injected `readReviews`.
 * @returns {boolean}
 */
export function acceptStandsUnsuperseded({ comments, acceptedSha, readReviews }) {
  const list = Array.isArray(comments) ? comments : [];
  if (list.length >= PR_COMMENTS_PAGE_SIZE) return false;
  let reviews = null;
  try { reviews = typeof readReviews === 'function' ? readReviews() : null; } catch { reviews = null; }
  if (!Array.isArray(reviews)) return false;
  const rec = latestAcceptRecord(list, reviews);
  return !!rec && rec.sha === String(acceptedSha || '').toLowerCase()
    && !rec.laterVerdict && !rec.laterBodyDerivedHold && !rec.reviewsUnreadable;
}

/** Copy only boolean viewer-authorship evidence for matching ids; all decision rows stay complete-thread rows. */
export function withViewerAuthorship(rows, viewComments) {
  const authorship = new Map();
  for (const comment of Array.isArray(viewComments) ? viewComments : []) {
    if (typeof comment?.viewerDidAuthor === 'boolean') authorship.set(comment.id, comment.viewerDidAuthor);
  }
  return rows.map(row => ({ ...row, ...(authorship.has(row.id) ? { viewerDidAuthor: authorship.get(row.id) } : {}) }));
}

/**
 * Read the evidence used by BOTH drain review writers. A failed view is not missing review evidence:
 * let it throw so callers defer without changing labels. PR #3432 exceeded Node's default 1 MiB buffer.
 * Git reads must use the PR's own clone; an unavailable sibling clone cannot supply coverage proof.
 * `readReviews` (injectable) reads the PR's formal reviews, only when a marker-less accept's fingerprint is derived.
 */
export function readDrainAcceptance({ pr, repo, cwd, local = false, exec = execFileSync, readComments = readCompletePrComments, netDiff = computeNetDiffText, carrySetting = null, readReviews = null }) {
  const d = JSON.parse(exec('gh', ['pr', 'view', String(pr), ...(repo ? ['--repo', repo] : []),
    '--json', 'headRefOid,headRefName,comments'], {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 60_000, maxBuffer: 64 * 1024 * 1024,
  }));
  if (!d || typeof d.headRefOid !== 'string' || !d.headRefOid.trim()) {
    throw new Error('incomplete PR head/comments verification response');
  }
  const comments = readComments(pr, { repo: repo || localRepoSlug({ cwd, exec }), exec });
  if (!Array.isArray(comments)) throw new Error('incomplete PR comments verification response');
  d.comments = withViewerAuthorship(comments, d.comments);
  const evidence = {
    headSha: d.headRefOid,
    acceptedSha: parseReviewedSha(d.comments),
    acceptedDiff: parseReviewedDiff(d.comments),
    acceptedContribution: parseReviewedContribution(d.comments),
    // Read over ALL comments (a forgeable actor), and `decideReviewGate` prints `.actor` into the drain's own park reason and
    // revocation comment — so the name is made safe here, once, for every renderer (#xnqxtdy review: same class as the carry record).
    operatorClearance: ((c) => (c ? { ...c, actor: sanitizeActor(c.actor) } : c))(parseOperatorClearance(d.comments)),
    humanClearedSha: parseLatestHumanClearedSha(d.comments),
    // #xnqxtdy — sha, diff and actor all from the ONE trusted clearance comment (never the latest marker of any comment).
    humanClearance: latestHumanClearance(d.comments),
    headDiff: null, headDiffSha: null, headContribution: null, headReadFailed: false,
  };
  const lapse = humanClearanceLapse(d.comments, d.headRefOid);
  evidence.humanClearanceLapsed = lapse.lapsed;
  evidence.humanClearanceLapseReason = lapse.reason;
  const headSha = evidence.headSha;
  const moved = !!evidence.acceptedSha && !headSha.startsWith(evidence.acceptedSha) && !evidence.acceptedSha.startsWith(headSha);
  // The PR's formal reviews, read at most once per call and only when a moved head would be covered by diff identity.
  // A failed or malformed read THROWS: the callers defer the pass (`decideDrainReviewGate`) or skip the re-accept
  // (`reconcileDrainReviewPending`) without a label write, never "no review stands against it".
  let formalReviews;
  const readFormalReviews = () => {
    if (formalReviews === undefined) {
      const r = (readReviews ?? (() => parseJsonLines(exec('gh', GH_ARGV.readPrReviews(repo || '{owner}/{repo}', pr), { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 }))))();
      if (!Array.isArray(r)) throw new Error('formal reviews read returned no array');
      formalReviews = r;
    }
    return formalReviews;
  };
  // card xu7kxtt (#5472) — an accept stamped WITHOUT a diff fingerprint (live plateau-app #217: the clear-human ran
  // from a checkout that could not read that repo's net diff, so only `reviewed-sha` was recorded). The accepted
  // commit is immutable and named by a trusted marker, so its net diff vs its own merge-base can be re-derived from
  // git here; the strict comparison below then carries the accept only on a byte-identical net diff. Unreadable →
  // no fingerprint → today's SHA-identity behaviour (fail closed). Only the STRICT digest is derived, never the
  // context-insensitive contribution digest.
  if (moved && !evidence.acceptedDiff && !evidence.acceptedContribution && /^[0-9a-f]{40}$/i.test(evidence.acceptedSha)
    && (local || cwd) && (carrySetting ?? resolveAcceptCarryForward().value) === 'on'
    && acceptStandsUnsuperseded({ comments: d.comments, acceptedSha: evidence.acceptedSha, readReviews: readFormalReviews })) {
    try {
      const old = readNetDiffAtHead({
        exec: (cmd, args, opts) => exec(cmd, args, { cwd, ...opts }),
        headSha: evidence.acceptedSha, headRef: evidence.acceptedSha, netDiff,
      });
      const fp = old.scored ? normalizeDiffFingerprint(old.text) : null;
      if (fp) { evidence.acceptedDiff = fp; evidence.acceptedDiffDerived = true; }
    } catch { /* unreadable accepted head → no derived fingerprint → SHA identity, as today */ }
  }
  // PR #4631 round 11 (operator ruling 2026-10-10 ~19:25 ET): a native GitHub CHANGES_REQUESTED review, from any reviewer
  // identity (plateau-reviewer[bot], the operator), stops accept carry-forward. Covering a MOVED head by an identical net
  // diff is a carry (of an agent accept or an operator clearance alike), and the restamp's own refusal leaves the old
  // diff markers in place, so this read must refuse it too: a standing review (`laterReviewHold`, the latest formal
  // review state) drops the diff markers, so coverage falls back to SHA identity (the moved head is not covered; a
  // review is owed). Unreadable reviews throw (see `readFormalReviews`).
  if (moved && (evidence.acceptedDiff || evidence.acceptedContribution)) {
    const reviews = readFormalReviews();
    if (laterReviewHold(reviews, latestAcceptRecord(d.comments, reviews)?.at ?? null)) {
      evidence.acceptedDiff = null;
      evidence.acceptedContribution = null;
      evidence.acceptedDiffDerived = false;
      evidence.standingChangesRequested = true;
    }
  }
  const { acceptedSha, acceptedDiff, acceptedContribution } = evidence;
  const liveDiffReadOwed = !!((acceptedDiff || acceptedContribution || evidence.humanClearance) && acceptedSha && moved);
  if (liveDiffReadOwed && d.headRefName && (local || cwd)) {
    try {
      // PR #4631 round 7 (toctou-head-binding): read AT `headSha`, the head this coverage is judged for (see
      // `readNetDiffAtHead`); a diff read at the branch name could be another commit's. #xnqxtdy: `pinRev` also resolves
      // that sha once BEFORE the diff and diffs from the resolved sha (and its fork point), and names it as `revSha`.
      const net = readNetDiffAtHead({
        exec: (cmd, args, opts) => exec(cmd, args, { cwd, ...opts }),
        headSha, headRef: d.headRefName, netDiff, pinRev: true,
      });
      // The carry still refuses a diff whose named sha is not the head it would stamp. A scored read that names no sha leaves
      // `headDiffSha` null (the carry refuses it) — it is never labelled by a second, later lookup of a ref that can move.
      evidence.headDiff = net.scored ? net.text : null;
      evidence.headContribution = evidence.headDiff;
      evidence.headDiffSha = net.scored && typeof net.revSha === 'string' && net.revSha ? net.revSha : null;
    } catch { /* An owed but unreadable diff is not proof of staleness (#3184). */ }
  }
  evidence.headReadFailed = liveDiffReadOwed && !evidence.headDiff;
  return evidence;
}

/** Fresh head, complete thread and formal reviews for the numbering carry's pre-write guard. */
function readLiveDrainCarryEvidence({ pr, repo, cwd, exec = execFileSync, readReviews } = {}) {
  repo ||= localRepoSlug({ cwd, exec });
  const opts = { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 };
  const d = JSON.parse(exec('gh', ['pr', 'view', String(pr), ...(repo ? ['--repo', repo] : []),
    '--json', 'headRefOid'], opts));
  if (!d?.headRefOid) throw Error('incomplete live head');
  const comments = readCompletePrComments(pr, { repo, exec });
  const slug = repo || '{owner}/{repo}';
  return { headSha: d.headRefOid, ...readDrainCarryEvidence({ comments,
    readComments: () => readCompletePrComments(pr, { repo, exec }),
    readReviews: readReviews ?? (() => parseJsonLines(exec('gh', GH_ARGV.readPrReviews(slug, pr), opts))),
  }) };
}

/** The skip reason for a PR whose merge state is not landable, naming the ACTUAL state (see the call site). */
export function unlandableStateReason(state) {
  const st = String(state || 'UNKNOWN').toUpperCase();
  if (st === 'BLOCKED') {
    return 'merge state BLOCKED (branch protection unsatisfied: required checks pending or red, or an uncleared review) — owned by the ci-heal / review daemons, nothing for the drain to rebase';
  }
  return `merge state ${st} (BEHIND⇒needs rebase, DIRTY/BLOCKED/DRAFT⇒not landable) — left for its author`;
}

export function drainPinnedCwd(repo, { isLocalRepo, siblingCloneDir }) {
  if (isLocalRepo(repo)) return undefined;
  const dir = siblingCloneDir(repo);
  return typeof dir === 'string' && dir ? dir : undefined;
}
/** Waivers disable escalation only; an unreadable or lapsed clearance never admits a merge. Read-only. */
export function decideWaiverClearanceLapse({ pr, repo, expectedHeadSha, exec = execFileSync, readComments = readCompletePrComments }) {
  try {
    if (typeof expectedHeadSha !== 'string' || !/^[0-9a-f]{40}$/i.test(expectedHeadSha)) {
      throw new Error('missing or malformed pass-start head');
    }
    const view = JSON.parse(exec('gh', ['pr', 'view', String(pr), ...(repo ? ['--repo', repo] : []),
      '--json', 'headRefOid'], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 60_000, maxBuffer: 64 * 1024 * 1024,
    }));
    const head = view?.headRefOid;
    if (typeof head !== 'string' || !/^[0-9a-f]{40}$/i.test(head)) throw new Error('missing or malformed live head');
    if (head.toLowerCase() !== expectedHeadSha.toLowerCase()) {
      throw new Error(`live head ${head.slice(0, 9)} differs from pass-start head ${expectedHeadSha.slice(0, 9)}`);
    }
    const comments = readComments(pr, { repo, exec });
    if (!Array.isArray(comments)) throw new Error('incomplete PR comments verification response');
    const lapse = humanClearanceLapse(comments, head);
    if (lapse.lapsed) return { action: 'park', applyLabel: null, humanRequired: true,
      reason: `review:human — human clearance lapsed — ${lapse.reason}; a re-clear of this head is required` };
    return { action: 'merge' };
  } catch (error) {
    return { action: 'defer', applyLabel: null,
      reason: `review acceptance verification unreadable — merge deferred this pass: ${error?.message || error}` };
  }
}

/** Unreadable verification defers this pass before any review-label writer runs. */
export function decideDrainReviewGate({ labels, ...gateInputs }, readOptions) {
  if (readOptions?.workflowOnly && !decideDrainWorkflowEditHold({
    files: readOptions.files, filesComplete: readOptions.filesComplete, setting: readOptions.workflowEditSetting,
  }).hold) return { action: 'merge' };
  let evidence = {};
  if (hasReviewLabel(labels, REVIEW_LABELS.accepted)) {
    try { evidence = readDrainAcceptance(readOptions); }
    catch (error) {
      return { action: 'defer', applyLabel: null,
        reason: `review acceptance verification unreadable — merge deferred this pass: ${error.message || error}` };
    }
  }
  // Exact-head ceremony only: inspect the SAME acceptance reader's SHA before carry-forward can rebind it.
  let files = readOptions?.files;
  // A listing is trusted only with explicit completeness AND a head it was read at (#6021): an omitted flag or SHA
  // (the files-only shape) is unknown evidence and takes the pinned read below, never a default-trusted listing.
  const pinned = readOptions?.local
    ? { cwd: readOptions.cwd ?? process.cwd(), base: readOptions.defaultBranch ?? 'main' }
    : (typeof readOptions?.pinnedCwd === 'string' && readOptions.pinnedCwd
      && typeof readOptions.defaultBranch === 'string' && readOptions.defaultBranch)
      ? { cwd: readOptions.pinnedCwd, base: readOptions.defaultBranch } : null;
  let netRead = false;
  let filesComplete = Array.isArray(files) && readOptions?.filesComplete === true
    && typeof readOptions.listedHeadSha === 'string' && !!readOptions.listedHeadSha
    && (!evidence.headSha || readOptions.listedHeadSha.toLowerCase() === evidence.headSha.toLowerCase());
  if (!filesComplete && readOptions?.workflowEditSetting !== 'off' && pinned) {
    const read = readPinnedChangedFiles({ headSha: evidence.headSha || readOptions.listedHeadSha,
      base: pinned.base, cwd: pinned.cwd,
      exec: readOptions.exec ?? execFileSync });
    if (read.error) return { action: 'defer', applyLabel: null,
      reason: `workflow-edit change list unreadable — merge deferred this pass: ${read.error}` };
    files = read.files;
    filesComplete = true;
    netRead = true;
  }
  let workflow = decideDrainWorkflowEditHold({ files, filesComplete,
    headSha: evidence.headSha || readOptions?.listedHeadSha, humanClearedSha: evidence.humanClearedSha, setting: readOptions?.workflowEditSetting });
  // A listing that says "hold" may be stale: after a refresh merge GitHub's file list still shows main's content. Confirm
  // against the NET diff (merge-base...head) at the exact head before parking; unreadable fails closed (defer).
  if (workflow.hold && !workflow.defer && !netRead && readOptions?.workflowEditSetting !== 'off' && pinned
    && typeof readOptions.defaultBranch === 'string' && readOptions.defaultBranch) { // unknown base: keep the listing's hold
    const read = readPinnedChangedFiles({ headSha: evidence.headSha || readOptions.listedHeadSha,
      base: pinned.base, cwd: pinned.cwd,
      exec: readOptions.exec ?? execFileSync });
    // Unreadable or empty net diff never clears: the listing's hold stands (fail closed, same as before this recheck).
    if (!read.error && read.files.length > 0) {
      files = read.files;
      filesComplete = true;
      workflow = decideDrainWorkflowEditHold({ files, filesComplete,
        headSha: evidence.headSha || readOptions.listedHeadSha, humanClearedSha: evidence.humanClearedSha, setting: readOptions?.workflowEditSetting });
    }
  }
  if (workflow.defer) return { action: 'defer', applyLabel: null, reason: workflow.reason };
  // A workflow clearance may move over proven numbering or exact tree identity here. General refresh equivalence does not
  // waive the exact-head workflow ceremony. Record the carry before any gate can honour it.
  const carry = applyHumanClearanceCarry({ evidence, pr: readOptions?.pr, repo: readOptions?.repo,
    cwd: readOptions?.cwd, exec: readOptions?.exec ?? execFileSync, dryRun: !!readOptions?.dryRun,
    readNumberingLiveEvidence: () => readLiveDrainCarryEvidence(readOptions), ...readOptions?.carry,
    numberingOnly: workflow.hold === true || (!!evidence.humanClearance && !evidence.humanClearance.diff && !evidence.humanClearance.contribution) });
  if (carry?.action === 'defer') return carry;
  if (carry?.carried) {
    evidence = { ...evidence, humanClearedSha: evidence.headSha, acceptedSha: evidence.headSha };
    workflow = decideDrainWorkflowEditHold({ files, filesComplete,
      headSha: evidence.headSha, humanClearedSha: evidence.humanClearedSha, setting: readOptions?.workflowEditSetting });
  }
  if (workflow.hold) return { action: 'park', applyLabel: REVIEW_LABELS.human, humanRequired: true,
    workflowEditHold: true, reason: workflow.reason };
  if (readOptions?.workflowOnly && evidence.humanClearanceLapsed) return decideReviewGate({ ...gateInputs, labels, ...evidence });
  if (readOptions?.workflowOnly) return { action: 'merge', ...(carry?.carried ? { carriedClearance: carry.carried } : {}) };
  const gate = decideReviewGate({ ...gateInputs, labels, ...evidence });
  return carry?.carried ? { ...gate, carriedClearance: carry.carried } : gate;
}

/** Label coexistence alone cannot clear pending: require the merge gate's coverage proof first. */
export function reconcileDrainReviewPending({ currentLabels, dryRun = false, ...readOptions }, {
  spawn = spawnReviewSetLabel,
} = {}) {
  if (!hasStaleReviewPendingBesideAccept({ currentLabels })) return { ok: false, reason: 'no label collision' };
  try {
    const coverage = acceptanceCoversHead(readDrainAcceptance(readOptions));
    if (!coverage.covers) return { ok: false, reason: coverage.reason };
    if (dryRun) return { ok: true };
    return spawn({ pr: readOptions.pr, repo: readOptions.repo, to: 'accepted', cwd: readOptions.cwd });
  } catch (error) {
    return { ok: false, reason: `review acceptance verification unreadable: ${error.message || error}` };
  }
}

/**
 * Attach the LIVE fix claim to a merge-site re-read (`data.fixClaim`), so `classifyPr` refuses a PR a fixer still
 * holds. The reader is injected (production: `readLiveFixClaim`). An unreadable claim store fails CLOSED — a
 * placeholder claim is attached so this merge is refused and the next pass re-reads — like draft promotion.
 * A readable-but-unclaimed PR gets no `fixClaim`. Mutates and returns `data`.
 */
export function attachLiveFixClaim(data, { claimKey, readClaim }) {
  try {
    const claim = claimKey ? readClaim({ repo: claimKey, pr: data.number }) : null;
    if (claim?.meta?.who) data.fixClaim = { who: claim.meta.who, claimedAt: claim.meta.claimedAt ?? null };
  } catch { data.fixClaim = { who: '(fix-claim store unreadable)' }; }
  return data;
}

/** Whether a live fix claim (or an unreadable claim store) holds the PR right now. */
export const prestageFixClaimHeld = (num, { claimKey, readClaim = readLiveFixClaim }) =>
  !!attachLiveFixClaim({ number: Number(num) }, { claimKey, readClaim }).fixClaim?.who;

/**
 * Classify one PR into a merge/skip verdict. Pure — no gh calls. Returns
 *   { num, title, decision: 'merge'|'skip', reason, aiGenerated, certifyLabel, testGreen, state, mergeable }.
 * `decision === 'merge'` requires ALL of: producer-certified, required check green, mergeable, a landable
 * mergeStateStatus (CLEAN or UNSTABLE), and a non-empty/whitespace description (#2324). Anything else is a
 * `skip` with the first failing reason.
 *
 * PRODUCER CERTIFICATION (#2195, blockedBy #2196). "Certified" is EITHER of two independent signals:
 *   - the `trustLabel` (`ready-to-merge`) is present — the producer step (#2196: every AI-edit path applies it
 *     via the shared transport) certified the couple. This is the SOLE authorization the label lander scopes
 *     to, so a labelled PR is collected on green+mergeable ALONE — MIXED human+AI authorship is allowed (the
 *     over-strict every-commit-AI check wrongly skipped genuinely-AI PRs carrying one hand-authored commit,
 *     observed: #40/#42). Safe only because the label is exclusively producer-applied (#2196).
 *   - OR every substantive commit carries the `Co-Authored-By: Claude` trailer (`isAiGeneratedPr`) — the
 *     signal the bare `/merge` orphan sweep relies on, where NO label is present. This branch is UNCHANGED:
 *     an unlabelled mixed-authorship PR still SKIPS (strict gate preserved for the orphan sweep).
 * Pass `trustLabel: null` to force the strict every-commit gate regardless of labels.
 *
 * HOLD-INTEGRITY (#2820). The merge decision is an AND, never an OR on `ready-to-merge` alone: a PR bearing an
 * UNSATISFIED review hold — `review:changes` / `review:human`, or a non-relieved `review:pending`, all WITHOUT
 * `review:accepted` — is SKIPPED here regardless of `ready-to-merge`. ci-lifecycle stamps `ready-to-merge` on
 * green CI independently of review state, so the hold and the go-ahead sit on the same PR at once; reading only
 * `ready-to-merge` let the go-ahead win and merged WE #956 while it carried `review:changes`. Checking the review
 * hold in the predicate itself makes it the single source of truth — no label-timing race downstream can slip a
 * held PR through. `allowPendingReview` mirrors the #2423 per-PR relief valve: a PR the operator named in
 * `--no-review-escalation=<pr#>` may still merge past `review:pending` (NEVER past `review:changes`/`review:human`,
 * which stay held even when relieved). A PR with NO review label at all is unaffected — it merges exactly as before.
 *
 * NON-DEFAULT BASE (#3674, ruled #3805 Fork 2 (a)). A PR whose `baseRefName` is not the repo's default branch is
 * SKIPPED with `base is not <default> (<base>)`, AHEAD of the required-check arm: a prototype base such as
 * `lane/mechanical-dispatcher` runs no CI, so its `test` check can never report and the PR would otherwise sit
 * `checking` forever with no reason. `defaultBranch` is the caller's per-repo resolution (never a literal
 * `'main'`). Missing or unreadable default/base branch evidence always fails closed, including pure callers.
 */
export function classifyPr(pr, { requiredCheck = 'test', trustLabel = 'ready-to-merge', allowPendingReview = false, defaultBranch = null, blockOnCodeQL = DRAIN_GATE_SETTINGS.drainBlocksOnCodeQL, queueRequiredChecks = null, preparePendingCi = false } = {}) {
  const blockedChecks = describeBlockedChecks(pr, queueRequiredChecks);
  const prestagePendingCi = preparePendingCi && hasLabel(pr, REVIEW_LABELS.accepted) && hasLabel(pr, 'ready-to-merge') && !pr.isDraft
    && !blockedChecks?.failed.length
    && prestageCi(pr, prestageRequiredChecks(queueRequiredChecks, requiredCheck)) === 'pending';
  const num = pr?.number;
  const title = pr?.title || '';
  const aiGenerated = isAiGeneratedPr(pr);
  const certifyLabel = hasLabel(pr, trustLabel);
  // #2196/#2326 — a HUMAN clearing a parked PR (review:accepted, applied ONLY by /review) is the strongest
  // producer-certification there is: it means "this may merge", regardless of the AI-trailer heuristic. Without
  // this a cleared PR whose only non-AI commit is the drain's OWN rebase (`drain: rebase …`, no Co-Authored-By
  // trailer, and not a `Merge branch` mechanical commit isAiGeneratedPr forgives) is neither label- nor
  // AI-certified — silently dropped from the queue: accepted but stranded. decideReviewGate already says merge
  // on review:accepted, but a PR must first BE certified to enter the candidate set for that gate to run.
  const humanCleared = hasLabel(pr, REVIEW_LABELS.accepted);
  const certified = certifyLabel || aiGenerated || humanCleared; // #2195: the label OR every-commit-AI OR a human clear certifies
  const testGreen = isRequiredCheckGreen(pr, requiredCheck);
  const base = typeof pr?.baseRefName === 'string' ? pr.baseRefName : '';
  // stack.reviewWhileBaseOpen (2026-10-10): a stacked PR now runs CI and is reviewed while its base is open, so its `test`
  // can be green and this arm is THE merge guard for it. A `lane/*` base is never a repo's default branch: held even when
  // `defaultBranch` could not be resolved this pass (fail closed), so it lands only after its base merges and the drain
  // retargets it to the default branch.
  const readableBase = !!base.trim();
  const offDefaultBase = !readableBase || (validDefaultBranch(defaultBranch) && base !== defaultBranch) || base.startsWith('lane/');
  const state = String(pr?.mergeStateStatus || '').toUpperCase();
  const mergeable = String(pr?.mergeable || '').toUpperCase();
  const landableState = state === 'CLEAN' || state === 'UNSTABLE'; // UNSTABLE = mergeable, only non-required checks red
  // #2820 HOLD-INTEGRITY — is an unsatisfied review hold live on this PR? `hasUnclearedReviewLabel` is the shared
  // hold predicate: true iff review:changes / review:human (or, unless relieved, review:pending) is present AND
  // review:accepted is NOT. This is the durable half of the fix — the merge predicate ANDs review-satisfied with
  // ready-to-merge, so no downstream ci-lifecycle re-add of `ready-to-merge` can slip a held PR through.
  const reviewUncleared = hasUnclearedReviewLabel(pr?.labels, { allowPending: allowPendingReview });
  const heldLabel = hasLabel(pr, REVIEW_LABELS.changes) ? REVIEW_LABELS.changes
    : hasLabel(pr, REVIEW_LABELS.human) ? REVIEW_LABELS.human
      : hasLabel(pr, REVIEW_LABELS.heldMechanical) ? REVIEW_LABELS.heldMechanical
        : REVIEW_LABELS.pending;
  let queueBlockedRelief = false;
  let queueBlocker = '';
  // Evaluated only at the merge-state arm, after certification, CI and mergeability pass.
  const relieveQueueBlocked = () => {
    if (state !== 'BLOCKED' || !Array.isArray(queueRequiredChecks) || !queueRequiredChecks.length) return false;
    const reviewDecision = String(pr.reviewDecision || '').toUpperCase();
    if (['CHANGES_REQUESTED', 'REVIEW_REQUIRED'].includes(reviewDecision)) {
      queueBlocker = `; reviewDecision=${reviewDecision}`;
      return false;
    }
    // GitHub enforces each required check by its own row: an aggregate (`withoutImpliedRequiredChecks` inside the
    // gate) must never stand in for a required check that has no row, or the enqueue is refused.
    const rows = new Set((pr.statusCheckRollup || []).map(row => row?.name ?? row?.context));
    const absent = queueRequiredChecks.filter(name => !rows.has(name));
    if (absent.length) {
      queueBlocker = `; required-checks-not-successful: ${absent.map(name => `${name} (missing)`).join(', ')}`;
      return false;
    }
    const gate = reviewCiGate({ headSha: pr.headRefOid || '(listing head)', requiredChecks: queueRequiredChecks, checks: pr.statusCheckRollup || [],
      rowsComplete: pr.rowsComplete, rowsHead: pr.rowsHead });
    if (!gate.allowed) {
      queueBlocker = `; ${gate.reason}${gate.affected.length ? `: ${gate.affected.map(({ name, reason }) => `${name} (${reason})`).join(', ')}` : ''}`;
      return false;
    }
    if (blockedChecks?.failed.length) return false;
    queueBlockedRelief = true;
    return true;
  };
  let decision = 'merge';
  // #2820-review-fix (finding 3) — `reviewHeld` means the review hold is the OPERATIVE blocker: the PR is
  // otherwise fully landable (certified, green, cleanly mergeable, real body) and ONLY the uncleared review label
  // stops it. It is set true inside the else-if chain BELOW, reached only after the CI / mergeability / landable /
  // body clauses all pass — so a red-CI, CONFLICTING, or bodyless PR that merely happens to carry a review label
  // is NOT `reviewHeld` and keeps its more actionable reason. That matters because `reviewHeld` is what admits a
  // PR into the downstream passes gated on it (the escalation pass, the id-collision heal): those must only ever
  // see a PR the hold ALONE is holding, never one already unlandable for a different reason (finding 3 / 4).
  let reviewHeld = false;
  let workflowHoldRepark = false;
  // Repark only when the failed merge-gate is the sole CI blocker. This predicate also
  // runs in the early required-check arm, before the ordinary mergeability/CodeQL arms.
  const canReparkWorkflowHold = () => mergeable === 'MERGEABLE' && !offDefaultBase
    && (landableState || state === 'BLOCKED')
    && !(blockOnCodeQL && isCodeQLFailed(pr))
    && [...new Set(['test', requiredCheck, ...(queueRequiredChecks || [])])]
      .filter(name => name !== 'merge-gate').every(name => isRequiredCheckGreen(pr, name))
    && decideWorkflowHoldRepark({ labels: pr.labels, checkRows: pr.statusCheckRollup }).admit;
  let codeqlBlocked = false;
  let checkEvidenceIncomplete = false;
  let reason = certifyLabel
    ? `producer-certified (label "${trustLabel}"), required check green, cleanly mergeable`
    : humanCleared
      ? 'human-cleared (review:accepted), required check green, cleanly mergeable'
      : 'AI-generated, required check green, cleanly mergeable';
  if (pr?.requiredCheckReadError) { decision = 'skip'; reason = pr.requiredCheckReadError; }
  else if (pr?.rowsComplete === false) { decision = 'skip'; checkEvidenceIncomplete = true; reason = 'check evidence incomplete — retry with a complete live check read'; }
  // fix.pushBeforeGate (2026-10-10) — a fixer now pushes BEFORE its local gate is green, so a claimed PR's head may be
  // an unverified intermediate commit. The live fix claim (attached by the caller as `pr.fixClaim`) is the lock: never
  // land while it is held, whatever the labels or CI say. Released on the fixer's green hand-back.
  else if (pr?.fixClaim?.who) { decision = 'skip'; reason = `fix claim held by ${pr.fixClaim.who} — the head may be an unverified intermediate push; lands only after its fix-end`; }
  else if (!certified) { decision = 'skip'; reason = `not AI-generated (a commit lacks the Co-Authored-By: Claude trailer), no "${trustLabel}" label, and not human-cleared (review:accepted)`; }
  // #3674 — ahead of the required-check arm, so a non-default base is held with its real reason (even when `test`
  // is green) instead of waiting on a check that never runs there.
  else if (offDefaultBase) { decision = 'skip'; reason = !readableBase
    ? defaultBranchHold(base, defaultBranch) : `base is not ${defaultBranch || 'the default branch'} (${base})`; }
  // A missing argument is unreadable evidence, never an opt-out from authorization.
  else if (!validDefaultBranch(defaultBranch)) { decision = 'skip'; reason = defaultBranchHold(base, null); }
  else if (!testGreen && !prestagePendingCi) {
    decision = 'skip'; reason = `required check "${requiredCheck}" is not green`;
    workflowHoldRepark = canReparkWorkflowHold();
  }
  else if (blockOnCodeQL && isCodeQLFailed(pr)) { decision = 'skip'; codeqlBlocked = true; reason = `CodeQL check failed (new code-scanning alerts in the changed code) — refusing to land; fix the alert and re-push (drainBlocksOnCodeQL)`; }
  else if (mergeable !== 'MERGEABLE') { decision = 'skip'; reason = `not mergeable (mergeable=${mergeable || 'UNKNOWN'})`; }
  // The reason names the ACTUAL state: the old one-size text always said "BEHIND⇒needs rebase", so a PR that was
  // only BLOCKED (checks red/pending, ci-heal already running: #4235, 2026-10-07) was classified `behind` in the
  // skip-reasons log and read as an unowned rebase.
  else if (!landableState && !(prestagePendingCi && state === 'BLOCKED' && !['CHANGES_REQUESTED', 'REVIEW_REQUIRED'].includes(pr.reviewDecision)) && !relieveQueueBlocked()) {
    const blocked = state === 'BLOCKED' ? blockedChecks : null;
    decision = 'skip'; reason = unlandableStateReason(state) + (blocked?.text ? `; ${blocked.text}` : '') + queueBlocker;
    workflowHoldRepark = state === 'BLOCKED' && canReparkWorkflowHold();
  }
  // #2324 — refuse to land a PR with an empty/whitespace description, same rule pr-land.mjs enforces before
  // labelling (PR #206 landed bodyless). Checked before the review hold so the more actionable reasons win.
  else if (!hasNonEmptyBody(pr?.body)) { decision = 'skip'; reason = 'empty/whitespace description — refusing to land it (add a real summary of what changed and why; #2324)'; }
  // #2820 — the review hold is checked LAST, on an OTHERWISE-LANDABLE PR (every clause above passed): WE #956's
  // exact state (`ready-to-merge` + `review:changes`, green, cleanly mergeable) is refused HERE with the hold as
  // the auditable reason, while a red / unmergeable / bodyless held PR keeps its more actionable reason. This is
  // still a hard AND on ready-to-merge — no path lets a held PR reach `merge` — but only when the hold is the SOLE
  // blocker does it flag `reviewHeld`, so the downstream passes see the hold in isolation. No review label ⇒ never
  // held ⇒ a no-op for the common case (#2820-review-fix finding 3 — "checked LAST so earlier reasons win").
  else if (reviewUncleared) { decision = 'skip'; reviewHeld = true; reason = `unsatisfied review hold ("${heldLabel}") present without review:accepted — refusing to merge regardless of "${trustLabel}" (#2820)`; }
  if (queueBlockedRelief && decision === 'merge') reason += `; BLOCKED only by the required merge queue (all ${queueRequiredChecks.length} required checks green) — enqueue`;
  return { num, title, decision, reason, aiGenerated, certifyLabel, humanCleared, reviewHeld, codeqlBlocked, testGreen, ...(prestagePendingCi ? { prestagePendingCi: true } : {}), state, mergeable, offDefaultBase,
    ...(checkEvidenceIncomplete ? { checkEvidenceIncomplete: true } : {}),
    ...(workflowHoldRepark ? { workflowHoldRepark: true } : {}),
    ...(queueBlockedRelief && decision === 'merge' ? { queueBlockedRelief: true } : {}),
    ...(pr?.requiredCheckReadError ? { requiredCheckReadError: pr.requiredCheckReadError } : {}) };
}

/**
 * xvzc4v4 (merge-safety review, bug 1) — is a candidate's PASS-START `classifyPr` decision still safe to act on,
 * given a FRESH read of the same PR taken right at the merge site (labels/CI/mergeable/base/body re-read, not
 * reused from the listing the whole pass started with)? Pure: delegates to `classifyPr` itself, so "safe to
 * merge" is never defined twice — a candidate that no longer classifies as `'merge'` on the fresh read (a push
 * landed, a reviewer added `review:changes`, CI flipped) is refused here exactly as it would have been refused
 * at plan time had the pass started this instant.
 *
 * `freshPr: null` (the caller's `gh` re-read failed, or returned a reply this couldn't even confirm was the
 * right PR) is treated as `decision: 'skip'` — FAIL CLOSED: a read miss must never be read as "still fine",
 * only as "cannot confirm, so do not merge on stale pass-start data".
 *
 * HEAD PIN (xvzc4v4 advisory fix). `classifyPr` checks label PRESENCE, not which commit a label vouches for — so
 * a `review:accepted` granted for head X still reads as accepted after a push of Y, and the pass-start
 * `decideReviewGate` SHA-coverage check (the PR #368 hole) is never re-run here. Rather than re-run that whole
 * gate, `expectedHeadSha` pins the merge to the exact head the pass-start decision judged: when the option is
 * given, the fresh `headRefOid` must equal it, or the merge is refused (the next pass re-judges the new head
 * from scratch, review gate included). An unknown expected head or an unread fresh head also refuses — fail
 * closed. On a `'merge'` decision the pinned SHA is returned as `headSha`, and the caller passes THAT (not a
 * second, separate read) to `gh pr merge --match-head-commit`, so the commit that merges is the commit judged.
 * Omitting `expectedHeadSha` entirely (undefined) skips the pin — for callers that have no pass-start head.
 * @param {object|null} freshPr
 * @param {{requiredCheck?:string, allowPendingReview?:boolean, defaultBranch?:(string|null), expectedHeadSha?:(string|null)}} [o]
 * @returns {{decision:string, reason:string, headSha?:string}}
 */
export function revalidateForMerge(freshPr, { requiredCheck = 'test', allowPendingReview = false, defaultBranch = null, expectedHeadSha = undefined, queueRequiredChecks = null } = {}) {
  if (!freshPr || freshPr.number == null) {
    return { decision: 'skip', reason: 'could not re-read the PR fresh right before merging — refusing to merge on stale pass-start data' };
  }
  if (expectedHeadSha !== undefined) {
    const freshHead = typeof freshPr.headRefOid === 'string' ? freshPr.headRefOid : '';
    if (!expectedHeadSha) return { decision: 'skip', reason: 'the head SHA the pass-start decision judged is unknown — refusing to merge an unpinned head' };
    if (!freshHead) return { decision: 'skip', reason: 'the fresh re-read carried no head SHA — refusing to merge an unpinned head' };
    if (freshHead !== expectedHeadSha) return { decision: 'skip', reason: `head moved since the pass-start decision (${expectedHeadSha.slice(0, 9)} → ${freshHead.slice(0, 9)}) — the new head is re-judged next pass, review gate included` };
  }
  const verdict = classifyPr(freshPr, { requiredCheck, allowPendingReview, defaultBranch, queueRequiredChecks });
  return expectedHeadSha !== undefined && verdict.decision === 'merge' ? { ...verdict, headSha: expectedHeadSha } : verdict;
}

/**
 * Right before a DIRECT merge of a request that owes its review after it: the request is read again and its kind judged
 * again. Only the same head, still kind A and with no hold label goes on; a read that fails is a refusal. `paths` and
 * `complete` are the file list judged for that head. IO is injected (`read` → `readRequestFacts`).
 * @returns {{ok:boolean, reason?:string}}
 */
export function revalidateOwedReview({ read, headSha, repo, paths, complete, allowPendingReview = false } = {}) {
  const refuse = (reason) => ({ ok: false, reason });
  let facts;
  try { facts = read(); } catch { return refuse('the request could not be read again right before the merge'); }
  if (!headSha || facts?.head !== headSha) return refuse('the head changed or could not be read right before the merge');
  const verdict = changeKind({ ...facts, repo, paths, complete });
  if (verdict.kind !== 'A') return refuse(`no longer kind A right before the merge: ${verdict.reason}`);
  // `changeKind` answered A, so every label name is readable.
  const held = facts.labels.map((l) => String(l?.name ?? l).toLowerCase())
    .find((name) => isReviewHoldLabel(name) && !(allowPendingReview && name === REVIEW_LABELS.pending));
  return held ? refuse(`the label ${held} was found right before the merge`) : { ok: true };
}

/**
 * Live 2026-10-09 (#4602 skipped 46+ min, #4578, #4591, …): every cascade merge moves `main`, and GitHub then
 * resets each other open PR's `mergeable` to UNKNOWN while it recomputes in the background (a few seconds; the
 * `gh pr view --json mergeable` read itself is what asks for it). The pre-merge re-read ran seconds after the
 * previous merge, saw UNKNOWN, and refused the rest of the cascade — so a pass landed one or two PRs and a queue
 * of N accepted PRs took N/2 passes. A transient UNKNOWN is now re-read a bounded number of times before the
 * refusal stands. Pure: true only for the classifier's own UNKNOWN-mergeability refusal — a head move, a red or
 * CodeQL check, a conflict or a missed read is never retried.
 * @param {{decision?:string, reason?:string}|null} verdict
 */
export function isTransientUnknownMergeability(verdict) {
  return !!verdict && verdict.decision !== 'merge' && /^not mergeable \(mergeable=UNKNOWN\)/.test(String(verdict.reason || ''));
}

/** Setting: how many extra re-reads a transient UNKNOWN gets, and the wait before each (bounded: ≤ 3 × 20 s by default). */
export const UNKNOWN_MERGEABILITY_RETRY = Object.freeze({ retries: 3, delayMs: 20000 });
export const UNKNOWN_MERGEABILITY_MAX_RECOMPUTE = 10;

/** Trigger GitHub's computation without refreshing or changing this pass's PR facts. */
export async function triggerMergeabilityRecompute({ prsByRepo, recompute, log, max = UNKNOWN_MERGEABILITY_MAX_RECOMPUTE }) {
  const seen = new Set();
  for (const [repo, prs] of prsByRepo) {
    for (const pr of prs) {
      if (['CLOSED', 'MERGED'].includes(String(pr.state ?? '').toUpperCase())
        || !['UNKNOWN', ''].includes(String(pr.mergeable ?? '').toUpperCase())) continue;
      const key = `${repo}#${pr.number}`;
      if (seen.has(key)) continue;
      if (seen.size >= max) return;
      seen.add(key);
      try { await recompute({ repo, num: pr.number }); } catch { /* best effort; next pass reads fresh */ }
      log(`mergeable-unknown-recompute ${String(repo ?? '').replace(/[\x00-\x1f\x7f-\x9f]/g, '')}#${pr.number}`);
    }
  }
}

/** Env knob: an integer 0–3 overrides `retries` (0 = the old single read). Anything else keeps the default. */
export const UNKNOWN_MERGEABILITY_RETRY_ENV = 'WE_DRAIN_UNKNOWN_MERGEABLE_RETRIES';
export function resolveUnknownMergeabilityRetry(env = {}, layers = {}) {
  // `layers` ({ tool, platform }) pins the cascade's file layers for a test; production reads the settings files.
  const setting = { ...UNKNOWN_MERGEABILITY_RETRY, delayMs: resolveHandoffSettings('drain', { env, ...layers }).value.mergeableUnknownRepollSec * 1000 };
  const raw = env?.[UNKNOWN_MERGEABILITY_RETRY_ENV];
  if (typeof raw !== 'string' || !/^\d+$/.test(raw.trim())) return setting;
  const n = Number(raw.trim());
  return n <= 3 ? { ...setting, retries: n } : setting;
}

async function notifyPersistentUnknown(payload, { onPersistentUnknown, nudge }) {
  // Recovery is advisory: failed hooks cannot turn a refusal into admission or abort the drain.
  try { await onPersistentUnknown?.(payload); } catch { /* best effort */ }
  try { await nudge?.(payload); } catch { /* best effort */ }
}

/**
 * `revalidateForMerge` over a fresh read, re-reading while the ONLY refusal is a transient UNKNOWN mergeability.
 * Fails closed exactly as before: an UNKNOWN that never resolves within the bound returns that same refusal.
 * IO is injected (`read` → the fresh PR or null; `sleep(ms)`), so the bound is testable without GitHub.
 */
export async function revalidateWithUnknownRetry({ read, opts, setting = UNKNOWN_MERGEABILITY_RETRY, sleep, repo, num, onPersistentUnknown, nudge }) {
  let verdict = revalidateForMerge(await read(), opts);
  for (let attempt = 0; attempt < setting.retries && isTransientUnknownMergeability(verdict); attempt += 1) {
    await sleep(setting.delayMs);
    verdict = revalidateForMerge(await read(), opts);
  }
  if (isTransientUnknownMergeability(verdict)) {
    await notifyPersistentUnknown({ repo, num, verdict }, { onPersistentUnknown, nudge });
  }
  return verdict;
}

export function markStuckUnknown(marks, { repo, num, now }) {
  const next = new Map(marks);
  const key = `${repo}#${num}`;
  if (!next.has(key) || next.get(key).resolved) next.set(key, { repo, num, since: now });
  return next;
}

export function pruneStuckUnknown(marks, { prs, listedRepos = [], now = Date.now() }) {
  const next = new Map(marks);
  // Absence is evidence only for a successful, complete live candidate listing.
  const complete = new Set(listedRepos);
  const present = new Set(prs.map(pr => `${pr.repo}#${pr.num}`));
  for (const [key, mark] of next) if (complete.has(mark.repo) && !present.has(key)) next.delete(key);
  for (const pr of prs) {
    const key = `${pr.repo}#${pr.num}`;
    if (['CLOSED', 'MERGED'].includes(pr.state)) {
      next.delete(key);
    } else if (next.has(key) && ['MERGEABLE', 'CONFLICTING'].includes(pr.mergeable)) {
      // Resolution silences the alert, but must not reintroduce ready-not-reached
      // starvation on this or a subsequent drain invocation.
      next.set(key, { ...next.get(key), resolved: true });
    } else if (next.get(key)?.resolved && pr.mergeable === 'UNKNOWN') {
      // A new UNKNOWN episode must age even if another hold prevents revalidation.
      next.set(key, { repo: pr.repo, num: pr.num, since: now });
    }
  }
  return next;
}

export function orderStuckUnknownFirst(prs, marks, { priorityOf = () => 0 } = {}) {
  const marked = pr => marks.has(`${pr.repo}#${pr.num}`);
  return [...prs].sort((a, b) => priorityOf(a) - priorityOf(b) || Number(marked(b)) - Number(marked(a)));
}

export function nudgeMergeability({ repo, num, read }) {
  return read({ repo, num, fields: ['mergeable'] });
}

export function decideStuckUnknownAlert(marks, { now, afterMinutes = 30 }) {
  const bound = Number.isFinite(afterMinutes) && afterMinutes > 0 ? afterMinutes : 30;
  return [...marks.values()].filter(mark => !mark.resolved && now - mark.since > bound * 60_000)
    .map(mark => ({ kind: 'stuck-unknown-mergeability', ...mark, ageMinutes: (now - mark.since) / 60_000,
      reason: 'mergeability remains UNKNOWN; inspect the PR on GitHub and retry the drain; merge remains refused' }));
}

function loadStuckUnknown(path) {
  try {
    const rows = JSON.parse(readFileSync(path, 'utf8'));
    if (!Array.isArray(rows)) return new Map();
    return new Map(rows.filter(row => typeof row?.repo === 'string' && Number.isInteger(row.num) && row.num > 0
      && Number.isFinite(row.since)).map(row => [`${row.repo}#${row.num}`, { repo: row.repo, num: row.num, since: row.since,
        ...(row.resolved === true ? { resolved: true } : {}) }]));
  } catch { return new Map(); }
}

function saveStuckUnknown(path, marks) {
  const temporary = `${path}.${process.pid}.tmp`;
  try {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(temporary, JSON.stringify([...marks.values()]) + '\n', { mode: 0o600 });
    renameSync(temporary, path);
  } catch { /* best-effort state never affects admission */ }
  finally { try { unlinkSync(temporary); } catch { /* absent or unwritable */ } }
}

/** The pass's ordering: UNKNOWN listings are re-polled BEFORE the head-bound open-PR context is collected. */
export async function repollThenCollectContext({ repoll, collect }) {
  await repoll();
  return collect();
}

/**
 * Apply one PR's ci-lifecycle label plan: removals, then additions. Each addition goes through
 * `writeLabelWithHandoff`, so a `ci:failed` written here wakes the fix daemon right after the write lands.
 * Best effort: a failed write is skipped (the next pass retries). Returns whether every write landed.
 */
export function applyCiLifecycleLabelPlan({ plan, pr, repo = null, slug = repo, exec = execFileSync, signal = signalFixDispatch, onLabelNotFound = null }) {
  const flag = repo ? ['--repo', repo] : [];
  let ok = true;
  for (const rm of plan.toRemove) { try { exec('gh', ['pr', 'edit', String(pr), ...flag, '--remove-label', rm], { stdio: ['ignore', 'ignore', 'pipe'] }); } catch { ok = false; } }
  const writeOnce = (add) => {
    const write = () => exec('gh', ['pr', 'edit', String(pr), ...flag, '--add-label', add], { stdio: ['ignore', 'ignore', 'pipe'] });
    try { return write(); }
    catch (err) { if (!onLabelNotFound || !isLabelNotFoundError(err) || !onLabelNotFound(add)) throw err; return write(); }
  };
  for (const add of plan.toAdd) {
    try { writeLabelWithHandoff({ repo: slug, pr, label: add, write: () => writeOnce(add) }, signal); } catch { ok = false; }
  }
  return ok;
}

/** Refresh UNKNOWN listing facts before reading head-bound manifests/commits or classifying the pass. */
export async function repollUnknownListings({ prsByRepo, read, sleep, setting = UNKNOWN_MERGEABILITY_RETRY, concurrency = 4, marks = new Map(), onPersistentUnknown, nudge }) {
  const unknown = pr => !['CLOSED', 'MERGED'].includes(String(pr.state ?? '').toUpperCase())
    && String(pr.mergeable ?? '').toUpperCase() === 'UNKNOWN';
  const marked = [...prsByRepo].flatMap(([repo, prs]) => prs
    .filter(pr => marks.has(`${repo}#${pr.number}`)).map(pr => ({ repo, pr })));
  await mapWithConcurrency(marked, concurrency, async ({ repo, pr }) => {
    const fresh = await read(repo, pr.number);
    if (fresh?.number === pr.number) Object.assign(pr, fresh);
  });
  let pending = [...prsByRepo].flatMap(([repo, prs]) => prs.filter(unknown).map(pr => ({ repo, pr })));
  for (let attempt = 0; pending.length && attempt < Math.min(3, setting.retries); attempt++) {
    await sleep(setting.delayMs);
    const unresolved = await mapWithConcurrency(pending, concurrency, async ({ repo, pr }) => {
      const fresh = await read(repo, pr.number);
      if (!fresh || fresh.number !== pr.number) return null;
      Object.assign(pr, fresh);
      return unknown(pr) ? { repo, pr } : null;
    });
    pending = unresolved.filter(Boolean);
  }
  // Listing UNKNOWNs never reach pre-merge revalidation. They need the same
  // bounded recovery path, including when retries are configured to zero.
  await mapWithConcurrency(pending, concurrency, ({ repo, pr }) =>
    notifyPersistentUnknown({ repo, num: pr.number }, { onPersistentUnknown, nudge }));
}

/**
 * Is this SKIPPED verdict a rebase-drop-manifest candidate (#2198)? Pure. A PR that is producer-certified and
 * required-check-green but not landable ONLY because it is BEHIND/DIRTY/CONFLICTING is (almost always) blocked
 * by the shared `.lane-manifest.json` on that one repo-root path — the classic "manifest lands then conflicts
 * every other PR" wall. Such a PR is worth a `merge-tree` probe: if the only conflict is the manifest, the tip
 * is rebuilt onto main (manifest dropped) and it becomes landable. A real code conflict is left as the skip.
 * NOT a candidate: an un-certified PR (never auto-resolve someone's un-blessed branch), a red `test` (a real
 * bug, not a manifest artefact), or a non-rebasable state (BLOCKED/DRAFT — a human/branch-protection concern).
 *
 * #3350 — INVARIANT: **do not rebase a queued PR from outside the drain.** The reason is the load-bearing half,
 * not the instruction: this gate requires `certified && testGreen`, and a rebase MOVES THE HEAD, which restarts
 * the required `test` check. For the duration of that run `testGreen` is false, the PR is not a candidate, and
 * the drain skips it. A helper that rebases waiting PRs on a timer re-arms that condition before CI can ever
 * finish, so **the precondition can never hold** and the self-healing queue becomes a livelock. Observed live:
 * eight accepted PRs, one merged in thirty minutes, with such a helper running throughout — and the queue
 * drained the moment merges started, because PRs finally sat still long enough for CI to go green. Nothing
 * fires: the drain correctly skips, the helper correctly rebases, CI correctly runs; only the elapsed time is
 * wrong. Generally — any automation that touches a waiting branch restarts its checks, so it must never run
 * against a precondition gated on those checks being green.
 */
export function isRebaseDropCandidate(v) {
  if (!v || v.decision !== 'skip') return false;
  // #3674 — a non-default-base hold is never rebuilt onto main: the rebase pass would flip it back to `merge`.
  if (v.offDefaultBase) return false;
  const certified = !!(v.certifyLabel || v.aiGenerated);
  if (!certified || !v.testGreen) return false;
  const state = String(v.state || '').toUpperCase();
  const mergeable = String(v.mergeable || '').toUpperCase();
  return mergeable === 'CONFLICTING' || state === 'BEHIND' || state === 'DIRTY';
}

/** Pure: only complete, clean evidence permits retaining a BEHIND head for the merge queue. */
export function isBehindButClean(v) {
  // BEHIND must be the SOLE blocker: the verdict reason is exactly the plain BEHIND reason (no queueBlocker suffix,
  // no CodeQL / read-error / review-hold / fix-claim reason, which replace it) and no blocker flag is set.
  return isRebaseDropCandidate(v) && v.state === 'BEHIND' && v.mergeable === 'MERGEABLE'
    && v.reason === unlandableStateReason('BEHIND')
    && !v.codeqlBlocked && !v.reviewHeld && !v.requiredCheckReadError && !v.prestagePendingCi && !v.offDefaultBase
    && v.hasManifest === false && v.testGreen === true && (v.certifyLabel === true || v.aiGenerated === true);
}

/**
 * Authoritative head-tree probe: true ONLY when git proves the head tree has no `.lane-manifest.json` path at all.
 * `v.hasManifest === false` is not enough (malformed/item-less manifests parse to null), so any read problem or any
 * listed path fails closed (false => the existing rebase/strip path runs). `git` is injected (args => stdout).
 */
export function headTreeLacksManifestFile({ headRef, headSha, prNumber, git }) {
  try {
    const read = readLegacyLocalManifestAt({ headRef, headSha, prNumber, git });
    if (read.unreadable || !read.definitive || read.manifest != null) return false;
    if (String(git(['ls-tree', '--end-of-options', headSha, '--', '.lane-manifest.json']) ?? '').trim() !== '') return false;
    // rebaseDropManifest also strips root fix-evidence scratch files; keep that backstop by requiring none exist.
    const root = String(git(['ls-tree', '--name-only', '--end-of-options', headSha]) ?? '').split('\n').filter(Boolean);
    return !root.some(name => isDrainTransientPath(name));
  } catch { return false; }
}

/** Return the rebase operation unless the queue can preserve this proven manifest-free head. */
export function routeRebaseBeforeEnqueue(v, { setting, mergeStrategy, manifestFree, reclassifiesMerge, rebase = rebaseDropManifest }) {
  if (setting === 'conflict-only' && mergeStrategy.queueOwnsFreshness(v.repo) === true
    && isBehindButClean(v) && manifestFree() === true && reclassifiesMerge() === true) {
    v.decision = 'merge';
    v.reason = 'behind main but clean; merge queue tests PR + main - enqueued on its existing head';
    v.rebaseDrop = 'skipped-behind-clean';
    return null;
  }
  return rebase;
}

/** Independent check-run/status reads for cascade revalidation. Keep the existing completeness
 * parser and provenance; only the transport is async, bounded, and routed through the gh throttle.
 */
export async function readFreshGateChecks({ repo, headSha, concurrency = 2, exec = execFileP }) {
  const endpoints = ['check-runs?per_page=100&filter=all', 'status?per_page=100'].map(endpoint =>
    `repos/${repo}/commits/${headSha}/${endpoint}`);
  const pages = await readFastDrainFacts(endpoints, concurrency, async endpoint => {
    const { stdout } = await exec('gh', ['api', '--paginate', '--slurp', endpoint], { encoding: 'utf8', timeout: 60_000, maxBuffer: 64 * 1024 * 1024 });
    return [endpoint, stdout];
  });
  const responses = new Map(pages);
  return readReviewChecks({ repo, headSha, run: args => {
    if (!responses.has(args.at(-1))) throw new Error('unreadable fresh check response');
    return responses.get(args.at(-1));
  } });
}

/** Fresh bypass evidence: exhaust the head's rollup, bounded to 1,000 contexts.
 * Any unreadable/oversized connection retains BEHIND for the ordinary skip/rebase path.
 */
export async function readFreshQueueRollup(pr, { repo, exec = execFileP } = {}) {
  const unresolved = { ...pr, rowsComplete: false };
  if (!/^[a-f0-9]{40}$/i.test(pr?.headRefOid ?? '') || !repo) return unresolved;
  const [owner, name] = repo.split('/');
  const rows = [], cursors = new Set();
  let after = null, total = null;
  try {
    for (let page = 0; page < 10; page += 1) {
      const query = `query($owner:String!,$name:String!){repository(owner:$owner,name:$name){object(oid:${JSON.stringify(pr.headRefOid)}){...on Commit{oid statusCheckRollup{contexts(first:100${after ? `,after:${JSON.stringify(after)}` : ''}){totalCount pageInfo{hasNextPage endCursor} nodes{__typename ...on CheckRun{name status conclusion detailsUrl databaseId startedAt completedAt} ...on StatusContext{context state targetUrl}}}}}}}}`;
      const { stdout } = await exec('gh', ['api', 'graphql', '-F', `owner=${owner}`, '-F', `name=${name}`, '-f', `query=${query}`],
        { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
      const data = JSON.parse(stdout);
      const commit = data?.data?.repository?.object;
      const connection = commit?.statusCheckRollup?.contexts;
      if (data.errors?.length || commit?.oid !== pr.headRefOid || !Array.isArray(connection?.nodes)
        || !Number.isInteger(connection.totalCount) || connection.totalCount < 0
        || typeof connection.pageInfo?.hasNextPage !== 'boolean') return unresolved;
      if (total !== null && total !== connection.totalCount) return unresolved;
      total = connection.totalCount;
      // The latest-per-name reducer orders runs by `id`/`completedAt`; keep them so a stale success cannot mask a newer failure.
      rows.push(...connection.nodes.map(n => (n?.__typename === 'CheckRun' && n.databaseId != null ? { ...n, id: n.databaseId } : n)));
      if (!connection.pageInfo.hasNextPage) return rows.length === total
        ? { ...pr, statusCheckRollup: rows, rowsComplete: true, rowsHead: commit.oid } : unresolved;
      after = connection.pageInfo.endCursor;
      if (typeof after !== 'string' || !after || cursors.has(after)) return unresolved;
      cursors.add(after);
    }
  } catch { /* next tick may retry; never excuse BEHIND on an incomplete read */ }
  return unresolved;
}

/**
 * Excuse BEHIND only after every required context has its own passing row on this head.
 * Unknown required sets or incomplete evidence preserve the original skip/rebase path.
 */
export function retainCheckedQueueHead(pr, { requiredCheck = 'test', queueRequiredChecks = null,
  requiredNames = queueRequiredChecks, rosterSource, expectedHeadSha, holds = [], ...options } = {}) {
  if (!pr || pr.requiredCheckReadError || !Array.isArray(queueRequiredChecks) || !Array.isArray(requiredNames)) return pr;
  const required = [...new Set([...requiredNames, requiredCheck, ...queueRequiredChecks])];
  if (resolveRequiredChecks({ rows: pr.statusCheckRollup, rowsHead: pr.rowsHead,
    rowsComplete: pr.rowsComplete, requiredNames: required, rosterSource,
    head: expectedHeadSha ?? pr.headRefOid, holds }).state !== 'pass') return pr;
  return retainApprovedHumanQueueHead(pr, options);
}

/** Excuse only BEHIND for the exact manifest-free head retained by this pass's bypass. */
export function retainBypassedQueueHead(pr, { verdict, setting, queueOwnsFreshness, expectedHeadSha, requiredCheck, queueRequiredChecks, requiredNames, rosterSource }) {
  const retained = setting === 'conflict-only' && queueOwnsFreshness === true
    && verdict?.rebaseDrop === 'skipped-behind-clean'
    && !!expectedHeadSha && (verdict.listedHeadSha || verdict.headSha) === expectedHeadSha
    && pr?.headRefOid === expectedHeadSha;
  return retainCheckedQueueHead(pr, { hold: retained, queueOwnsFreshness, requiredCheck, queueRequiredChecks, requiredNames, rosterSource, expectedHeadSha });
}

/** Pure: injected settings layers keep IO outside the resolver; invalid values retain the legacy rebase path. */
export function resolveRebaseBeforeEnqueue(env = {}, { platform, tool } = {}) {
  const checked = value => value === undefined || ['conflict-only', 'always'].includes(value) ? value : 'invalid';
  const r = resolveCascade({
    standard: 'conflict-only', platform: checked(platform?.rebaseBeforeEnqueue), tool: checked(tool?.rebaseBeforeEnqueue),
    envValues: { '': checked(env?.WE_DRAIN_REBASE_BEFORE_ENQUEUE) },
  });
  const value = r.value, source = r.sources[''];
  return ['conflict-only', 'always'].includes(value) ? { value, source }
    : { value: 'always', source: `${source} (invalid; fail closed to always)` };
}

/**
 * #x5e2ldj — shell the SINGLE HOME to re-stamp. IO. Never throws: the caller treats a failure as "it may
 * re-park", which is exactly the behaviour that existed before this, so a broken re-stamp can only fail to
 * improve things — it can never block a land.
 *
 * `cwd` IS THE PR'S OWN CLONE, AND OMITTING IT WAS A DEFECT (#3202). `review-set-label.mjs` computes its
 * `reviewed-diff` fingerprint through a git read with no explicit `cwd`, and its own comment says why that was
 * safe — the CLI was single-PR and operator-invoked, so it ran from the PR's repo — while naming the exact
 * condition that breaks it: a caller passing a `--repo` naming a repo other than the cwd's. This IS that
 * caller. The drain sweeps three repos in one process and never `chdir`s, so a sibling-repo re-stamp spawned
 * with no `cwd` ran its git reads against whichever tree the drain happened to be standing in.
 *
 * Usually that failed soft: the head ref does not resolve in the wrong tree, the read throws, no marker is
 * stamped, and the staleness gate falls back to SHA identity — the STRICTER path. The case that did not is a
 * branch of the SAME NAME existing there, which `lane/<NNN>-<slug>` makes entirely possible across the
 * constellation (`healCollision` above exists because those collisions are real). Then an unrelated repo's
 * diff is fingerprinted and stamped as this PR's — and a wrong fingerprint does not throw, it simply never
 * matches, so the PR re-parks on every pass. That is the loop #3200 was built to end, reached through its own
 * fix.
 *
 * Setting the CHILD'S cwd rather than threading a flag pins EVERY git read the CLI makes, not only the one
 * that is known about today, and leaves the operator's single-PR invocation untouched. `undefined` for a
 * local-repo PR means "inherit", which is already correct. The scripts still come from THIS checkout — the
 * path below resolves from `import.meta.url`, never from cwd. `spawn` is injected so the pinning is
 * assertable without a subprocess.
 */
/**
 * #1671 review finding — every internal caller of `review-set-label.mjs` needs the SINGLE-token `--repo=`
 * form (its own parser: `argv.find(a => a.startsWith('--repo='))`, `repoOptional` false for every caller in
 * this file) and, for a sibling-constellation repo, a pinned `cwd` (#3202 — an unpinned git read inside the
 * CLI runs against the WRONG tree, which can silently mis-stamp a fingerprint rather than merely failing).
 * `repoFlag()` (this file's OWN `gh`-CLI helper, TWO tokens: `['--repo', slug]` or `[]`) is NOT that format —
 * passing it here fails 100% of calls, silently, because the caller-side `try{}catch{}` this CLI is always
 * wrapped in swallows the child's non-zero exit. One shared spawn point instead of each call site re-deriving
 * the args by hand, so the format is correct by construction. `spawn` is injected so this is unit-testable
 * without a subprocess.
 * @param {{pr:number|string, repo:string, to:string, cwd?:string, actor?:string, channel?:string, reason?:string, spawn?:Function}} o
 * @returns {{ok:boolean, reason?:string}}
 */
export function spawnReviewSetLabel({ pr, repo, to, cwd, actor, channel, reason, spawn = spawnSync } = {}) {
  const args = [String(pr), `--repo=${repo}`, `--to=${to}`];
  if (actor) args.push(`--actor=${actor}`);
  if (channel) args.push(`--channel=${channel}`);
  if (reason) args.push(`--reason=${reason}`);
  try {
    const r = spawn(process.execPath, [new URL('./review-set-label.mjs', import.meta.url).pathname, ...args], { encoding: 'utf8', cwd });
    if (r.status === 0) return { ok: true };
    return { ok: false, reason: String(r.stdout || r.stderr || `exit ${r.status}`).trim().split('\n').pop() };
  } catch (e) {
    return { ok: false, reason: String(e && e.message ? e.message : e) };
  }
}

export function restampAcceptance({ pr, repo, newHead, cwd, spawn = spawnSync, localRepo = () => localRepoSlug({ cwd }) }) {
  try {
    const target = repo || localRepo();
    if (!target) return { ok: false, reason: 'no repo to re-stamp (PR repo unset and the local repo slug unreadable)' };
    const r = spawn(process.execPath, [
      new URL('./review-set-label.mjs', import.meta.url).pathname,
      String(pr), `--repo=${target}`, '--to=restamp', '--actor=drain',
      '--channel=drain-rebase', `--reason=head moved to ${newHead} by this drain's own content-preserving rebase`,
      // #x9krtkb (bug 2) — `newHead` used to reach the child ONLY inside `--reason`'s free text, which
      // `review-set-label.mjs` never parsed back out: it re-derived the head from its OWN fresh `gh pr view`,
      // seconds after THIS process's own `git push` produced `newHead` — and that re-read can race GitHub's
      // propagation of the push. Observed live on PR #2572 (2026-09-24): the restamp comment six seconds later
      // still carried the PRE-rebase head. This process already KNOWS the authoritative value — it is the one
      // that just minted and pushed it — so it is passed explicitly and wins over the re-read for this target.
      `--new-head=${newHead}`,
      // NO `--body-file` HERE, and that must stay true while `cwd` is set: the CLI's body-file allowlist is
      // rooted at `process.cwd()`, so a body staged under THIS checkout would be refused by a child pinned to
      // another repo's clone. A caller that needs both has to widen that allowlist deliberately.
    ], { encoding: 'utf8', cwd });
    if (r.status === 0) return { ok: true };
    return { ok: false, reason: String(r.stdout || r.stderr || `exit ${r.status}`).trim().split('\n').pop() };
  } catch (e) {
    return { ok: false, reason: String(e && e.message ? e.message : e) };
  }
}

/**
 * #x5e2ldj — after a DRAIN-AUTHORED rebase, is an acceptance re-stamp owed? PURE.
 *
 * THE LOOP IT ENDS, measured on PR #1445 on 2026-08-19: a clearance landed at 13:06:48 and the drain rebased
 * that lane onto the newly-merged main a minute later. The rebase preserves the contribution, but a rebase onto
 * a moved base can change the context-RUN LENGTHS the contribution digest keeps — so the markers went stale and
 * the PR was re-parked. On the PR the drain was itself about to land. Clear, rebase, re-park, repeat.
 *
 * `we:scripts/lib/review-escalation.mjs` names this fix in its POSITION section: *"ATTRIBUTE THE MOVE TO ITS
 * ACTOR (the drain knows it produced the rebase, so it could re-stamp rather than re-derive)"*. The drain is the
 * one actor that KNOWS the rebase was content-preserving, and it was the one throwing that knowledge away.
 *
 * NARROW BY CONSTRUCTION, and every clause matters:
 *   · `action === 'rebased'` — ONLY a rebase this drain just performed. An author's push is not this, and
 *     `'current'` minted nothing so there is no new head to stamp.
 *   · `humanCleared` — a live `review:accepted`. A re-stamp CARRIES an acceptance; with none there is nothing
 *     to carry, and `decideSetLabel`'s `restamp` refuses independently (two refusals, deliberately).
 *   · `!reviewHeld` — an uncleared hold means the acceptance was never complete, and a rebase must not
 *     complete it.
 */
export function needsAcceptanceRestamp(v, rebase) {
  return !!v && rebase?.action === 'rebased' && !!v.humanCleared && !v.reviewHeld;
}

/**
 * #2183 first-lander leak fix — must an already-landable PR be rebuilt to DROP its `.lane-manifest.json`
 * BEFORE it merges? Every lane commits the transient manifest to its OWN tip so the drain can read cross-item
 * ordering off the ref; the rebase-drop (#2198) sheds it, but `isRebaseDropCandidate` only fires on a
 * CONFLICTING/BEHIND/DIRTY PR — so the FIRST PR of a batch (nothing to conflict with) merged CLEAN and carried
 * the manifest onto `main` (observed 2026-07-03: #79 leaked `.lane-manifest.json`). Any manifest-carrying PR
 * that is otherwise landable must therefore be stripped first, conflict or not. Pure — `v.hasManifest` is set
 * from the same `readPrManifest` probe that supplies the merge ordering. `--no-rebase-drop` still disables the
 * whole mechanism.
 */
export function needsManifestStripBeforeMerge(v) {
  return !!v && v.decision === 'merge' && !v.prestagePendingCi && !!v.hasManifest; // @merge-gate-exempt a held or pending PR must NEVER be manifest-stripped (a force-push mutation)
}

/** A cached admission cannot bypass head preparation or the coupled landing cascade. */
export function canConsumePrestagedAdmission(c, { ready, branchPreparationRequired, queueAdmission }) {
  return !!c && c.decision === 'merge' && ready && !c.hasManifest && !isImplHalf(c)
    && !branchPreparationRequired && queueAdmission?.allowed === true;
}

/**
 * #2684 — is this candidate a cross-locus couple's WE half that was OVERLAP-STACKED on its impl tip? Such a PR
 * carries the couple manifest (`hasManifest` + `crossRepo`) AND a per-repo `base` sha (`v.base` — the impl tip
 * it stacked on, from `manifestBaseForRepo`). Used ONLY to TAG which couple CI-concurrency regime the
 * rebase-drop outcome realized (`current` = fast-forward skip, `rebased` = the re-CI fallback) — observability,
 * never a control-flow gate: the git state itself is the guard (a superseded base makes the half BEHIND →
 * `rebased` → re-CI, so it never lands on a base its CI never validated). A WE half opened off `main` (a serial
 * couple) has no `base` → not stacked → untagged, unchanged path. Pure. */
export function isStackedWeCoupleHalf(v) {
  return !!v && !!v.hasManifest && !!v.crossRepo && typeof v.base === 'string' && /^[0-9a-f]{7,64}$/i.test(v.base);
}

/**
 * #3004 — the SINGLE-SOURCE couple-completeness predicate: does this WE carrier still have a sibling half that is
 * OPEN and not accounted for? Pure. Extracted out of the loop that used to be inlined in {@link joinImplToCouples}
 * so the CARRIER-side `impl-open` defer and the BLOCKER-side counter-evidence set agree, by construction, on what
 * "the whole couple landed" means. A divergence between those two readings is the #3004 defect: the carrier gate
 * says the couple is whole, the ordering gate believes it, and a dependent lands past a half-landed blocker.
 *
 * BOTH ref sets are ARGUMENTS rather than closed-over state, because the two call sites differ EXACTLY there and
 * nowhere else:
 *   - plan time ({@link joinImplToCouples}) passes `landingRefs = readyImplRefs` — the impl halves PLANNED to
 *     merge this pass. "Planned" is the right reading there: the plan is about to be executed.
 *   - in-cascade ({@link deriveCoupleIncomplete}) passes `landingRefs = mergedRefs` — the impl halves that
 *     ACTUALLY merged. Mid-cascade a plan is already stale (an impl's `gh pr merge` can have thrown), so only a
 *     real merge counts.
 *
 * A carrier's OWN head ref is never its own blocker (`ref === own` is skipped), and a manifest-less verdict is
 * never a carrier (returns false). A ref absent from `openHeadRefs` reads as landed/closed — that is the caller's
 * responsibility to get right (see `deriveCoupleIncomplete`'s `\ mergedRefs` subtraction).
 *
 * @param {{hasManifest?:boolean, headRef?:string, manifestRefs?:string[]}} carrier
 * @param {{openHeadRefs?:(Set|Iterable<string>|null), landingRefs?:(Set|Iterable<string>|null)}} [refs]
 * @returns {boolean}  true → at least one sibling ref is OPEN and NOT landing/landed → the couple is NOT whole.
 */
export function coupleImplOpen(carrier, { openHeadRefs = null, landingRefs = null } = {}) {
  if (!carrier || !carrier.hasManifest) return false;             // carriers only — an impl half defines no couple
  const open = openHeadRefs instanceof Set ? openHeadRefs : new Set(openHeadRefs || []);
  const landing = landingRefs instanceof Set ? landingRefs : new Set(landingRefs || []);
  const own = carrier.headRef;
  for (const ref of Array.isArray(carrier.manifestRefs) ? carrier.manifestRefs : []) {
    if (!ref || ref === own) continue;
    if (open.has(ref) && !landing.has(ref)) return true;
  }
  return false;
}

/**
 * #2899 J5 / #3004 — the LIVE open-head-ref view of a pass mid/post-cascade: the pass-start `openPrContext`
 * snapshot MINUS the head refs actually merged this pass. Pure. Single-sourced because two gates need the exact
 * same subtraction and a second copy would drift: the resolve-on-land B5 gate (does the whole couple look landed,
 * so the card may flip?) and the #3004 in-cascade `coupleIncomplete` derivation (does the whole couple look
 * landed, so a dependent's `blockedBy` edge may clear?). WITHOUT the subtraction the pass-start snapshot still
 * lists every sibling that merged normally, so EVERY ordinary impl-first/WE-last couple would read incomplete —
 * that is the one way this reading could suppress a legitimate clearance, so the subtraction is load-bearing.
 *
 * A `merged` entry matching no verdict (#2899 J5) yields no ref to subtract: it is REPORTED in `unmatchedMerges`
 * and its ref stays "open", which fails the couple closed. That is the safe direction for both callers.
 *
 * @param {{verdicts?:Array, merged?:Array<{num:number, repo:(string|null)}>, prsByRepo?:(Map|null)}} o
 * @returns {{mergedRefs:Set<string>, openHeadRefs:string[], unmatchedMerges:string[]}}
 */
export function liveOpenHeadRefs({ verdicts = [], merged = [], prsByRepo = null } = {}) {
  const vs = Array.isArray(verdicts) ? verdicts : [];
  const mergedRefs = new Set();
  const unmatchedMerges = [];
  for (const m of (Array.isArray(merged) ? merged : [])) {
    const v = vs.find((x) => x && x.num === m.num && (x.repo || null) === (m.repo || null));
    if (v && v.headRef) mergedRefs.add(v.headRef);
    else unmatchedMerges.push(`${m.repo || 'cwd'}#${m.num}`);
  }
  const openHeadRefs = [];
  for (const [, prs] of (prsByRepo instanceof Map ? prsByRepo : new Map())) {
    for (const p of (Array.isArray(prs) ? prs : [])) {
      if (p && p.headRefName && !mergedRefs.has(p.headRefName)) openHeadRefs.push(p.headRefName);
    }
  }
  return { mergedRefs, openHeadRefs, unmatchedMerges };
}

/**
 * #3004 — the NEGATIVE counter-evidence set for {@link planLabelDrain}: item ids whose WE carrier may have landed
 * but whose couple is NOT whole (a sibling half is still open). Pure, and derived from the pass's LIVE state, not
 * its plan.
 *
 * WHY THE CASCADE AND NOT PLAN TIME. `joinImplToCouples`'s R7 gate already refuses to let a carrier enter `ready`
 * while a sibling is open-and-not-landing (it stamps `coupleDefer:'impl-open'`). So a carrier the SAME predicate
 * flags at PLAN time is, by construction, deferred → never in `plan.ready` → never merged → its item never enters
 * `landedThisPass`. A plan-time `coupleIncomplete` is therefore DISJOINT from `landedThisPass` and subtracting it
 * could not change a single answer — a guard that cannot fire (the disjointness/reachability test pins this).
 *
 * The window that IS real opens only AFTER the plan: an impl half planned to merge (so the R7 gate cleared its
 * carrier) whose `gh pr merge` then THROWS. The cascade flips it to `skip`, `replan` re-runs `planLabelDrain`
 * WITHOUT the couple join, the carrier merges anyway, and its item enters `landedThisPass` with the impl still
 * open. Re-deriving here — against refs ACTUALLY merged — is what catches that.
 *
 * Reads `verdicts` (not the cascade's `remaining`): the cascade removes a merged carrier from `remaining` but
 * never mutates `verdicts`, so a landed carrier's `manifestRefs` stay in memory for the whole pass — which is
 * exactly the carrier we need to interrogate.
 *
 * Deliberately NOT narrowed to the carriers that merged. Flagging a carrier that has not landed yet is inert
 * (`planLabelDrain` consults this set only against ids that already hold POSITIVE proof, so an unlanded carrier's
 * item is filtered by neither predicate), and the broad reading additionally fails CLOSED on the one edge case a
 * narrow reading would miss: an item `provenOnMain` from a prior session that still has a live carrier verdict
 * whose impl half is open. Deferring a dependent there is the safe direction, and it is the only direction this
 * set can push — the subtraction never removes a defer.
 *
 * @param {{verdicts?:Array, merged?:Array<{num:number, repo:(string|null)}>, prsByRepo?:(Map|null)}} o
 * @returns {Set<number|string>}  `asItemId`-keyed, matching `landedThisPass`.
 */
export function deriveCoupleIncomplete({ verdicts = [], merged = [], prsByRepo = null } = {}) {
  const vs = Array.isArray(verdicts) ? verdicts : [];
  const { mergedRefs, openHeadRefs } = liveOpenHeadRefs({ verdicts: vs, merged, prsByRepo });
  const openSet = new Set(openHeadRefs);
  const out = new Set();
  for (const v of vs) {
    if (!v || !v.hasManifest || v.item == null) continue;
    if (coupleImplOpen(v, { openHeadRefs: openSet, landingRefs: mergedRefs })) out.add(asItemId(v.item));
  }
  return out;
}

/**
 * #2393 — the impl-PR→WE-manifest `laneRef` join. Pure. Closes the impl-orphan-always-ready hole: only a WE
 * lane carries a `.lane-manifest.json`, so a couple's IMPL PR (frontierui/plateau-app) — and any WE PR whose
 * manifest didn't parse — reads as a manifest-less ORPHAN, which `planLabelDrain` treats as always-ready. An
 * impl PR could then land AHEAD of its couple, dragging the impl half of a deferred/broken couple onto main
 * with no WE resolve (a stowaway at the impl level).
 *
 * The couple's WE manifest already names every repo's lane ref in `repos[]` (impl-first/WE-last). So we index
 * each carrying PR by ALL of its couple's lane refs, then let every manifest-less PR INHERIT its couple's
 * `item` + `blockedBy` + `stackParents` by matching its own `headRef` against that index. An impl PR thereby
 * carries the SAME gate as its couple's WE PR — it defers whenever the couple defers, and is never
 * independently "ready" ahead of it. A TRUE orphan (a headRef in no couple manifest — a hand-opened PR, a
 * `/merge` sweep target) matches nothing and stays a plain always-ready orphan, so the bare sweep is unchanged.
 *
 * MUTATES + returns the same array (the caller works with the joined verdicts). A carrying PR keeps its own
 * manifest fields untouched. `manifestRefs` is the couple's lane-ref list (built in the collect loop from
 * `m.repos[].ref`); a PR with none defines no couple.
 *
 * #xc7p3q9 (R13) — the second argument is a REQUIRED options bag, not an afterthought: a bare one-arg call
 * `joinImplToCouples(verdicts)` runs with `carrierHealth=null, contextComplete=false`, which fails EVERY impl
 * closed (`incomplete-context`) — never call it without threading the pass's real context.
 *
 * @param {Array<{num:number, repo:(string|null), headRef?:string, hasManifest?:boolean, manifestRefs?:string[], item?:(number|string|null), blockedBy?:Array<number|string>, stackParents?:Array<number|string>, decision?:string}>} verdicts
 * @param {object} [opts]
 * @param {Map|null} [opts.carrierHealth]   the blind-context carrier health index (`buildCarrierHealth`); the gate reads `held`/`nameable`/`degraded` from it, NEVER from the narrowed candidate list.
 * @param {boolean} [opts.truncated]        the open-PR listing hit the `--limit` cap → fail closed (may be missing carriers).
 * @param {boolean} [opts.contextComplete]  the blind context is PROVABLY complete → a carrier's ABSENCE reads as "landed"; false → absence is UNKNOWN → fail closed.
 * @param {Set|null} [opts.openHeadRefs]    (R7) the head refs the blind context shows OPEN, so a carrier defers while a sibling `manifestRefs` entry is still an open, not-landing PR.
 * @returns {typeof verdicts}
 */
export function joinImplToCouples(verdicts, { carrierHealth = null, truncated = false, contextComplete = false, openHeadRefs = null } = {}) {
  const list = Array.isArray(verdicts) ? verdicts : [];
  const health = carrierHealth instanceof Map ? carrierHealth : new Map();
  const liveSet = new Set(list);                    // the live candidate verdicts (for the B7 two-sided defer)
  const openRefs = openHeadRefs instanceof Set ? openHeadRefs : new Set();   // #xc7p3q9 (R7) — blind-context open head refs
  // Index every carrying PR (a WE couple manifest) by each of its couple's lane refs. First writer wins — a
  // lane ref belongs to exactly one couple, so a duplicate is defensive noise, never a real second couple.
  const byRef = new Map();
  const indexCarrier = (v) => {
    if (!v || !v.hasManifest) return;
    for (const ref of Array.isArray(v.manifestRefs) ? v.manifestRefs : []) {
      if (ref && !byRef.has(ref)) byRef.set(ref, v);
    }
  };
  // #xc7p3q9 — index the LIVE candidate carriers (from `verdicts`) FIRST, then SUPPLEMENT from the label/only-
  // BLIND `carrierHealth` (constellation-wide, single-sourced — B9 removes the redundant `buildExtraCoupleCarriers`
  // projection). This is the couple-join twin of PR #999/xq985wu's ordering decouple: when a HELD WE carrier is
  // STRIPPED of `ready-to-merge` (or merely NARROWED out of the `--only`/`--repos` candidate list), it leaves
  // `verdicts` — so a byRef built from verdicts alone loses its couple's lane refs and the manifest-LESS impl half
  // (frontierui/plateau-app) inherits NOTHING, reads as an always-ready orphan, and lands ALONE (no WE resolve,
  // couple blockedBy/#2393 stackParents proof bypassed). Supplementing from the health map keeps a stripped/
  // narrowed carrier indexable by its manifestRefs so the impl still inherits the couple edge. Candidate-FIRST
  // ordering keeps a normal couple's LIVE carrier as the index target (so the B7 defer propagates to the real
  // verdict, not a synthetic).
  for (const v of list) indexCarrier(v);
  for (const h of health.values()) indexCarrier({ num: h.num, repo: h.repo, hasManifest: true, manifestRefs: h.manifestRefs, item: h.item, blockedBy: h.blockedBy, stackParents: h.stackParents });
  for (const v of list) {
    if (!v || v.hasManifest) continue;             // a carrying PR keeps its own manifest
    const couple = v.headRef ? byRef.get(v.headRef) : null;
    if (!couple) continue;                          // a true orphan → unchanged always-ready behaviour
    v.item = couple.item;                           // inherit the couple's identity + gate edges
    v.blockedBy = Array.isArray(couple.blockedBy) ? couple.blockedBy.slice() : [];
    v.stackParents = Array.isArray(couple.stackParents) ? couple.stackParents.slice() : [];
    v.joinedToCouple = couple.item;                 // marks an impl PR gated via its couple (diagnostics/tests)
    // #xc7p3q9 — the COUPLE-GATE decision, computed HERE (plan-prep time) from the carrier's HEALTH read out of
    // the label/only/repo-BLIND `carrierHealth` map (sourced from `collectOpenPrContext`, which lists ALL open PRs
    // constellation-wide) — NOT from the carrier's presence in the NARROWED candidate `list`. Fix-1: a carrier
    // merely filtered out of `list` by `--only`/`--repos`/`--this-repo` but present-and-HEALTHY in the blind
    // context must NOT defer the impl; only a carrier that is genuinely OPEN-AND-HELD, UNNAMEABLE, DEGRADED, in a
    // TRUNCATED listing, or ABSENT-FROM-AN-INCOMPLETE-context (B1/B2/B3) defers it. The decision is stamped on the
    // impl; `planLabelDrain` READS it and never re-derives from `list`.
    v.coupleCarrier = { num: couple.num ?? null, repo: couple.repo ?? null, item: couple.item ?? null };
    const key = `${couple.repo || 'cwd'}::${couple.num}`;
    const h = health.get(key) ?? null;
    const dec = carrierDeferDecision({ health: h, truncated, contextComplete });
    v.coupleDefer = dec.defer;
    v.coupleDeferReason = dec.reason;
    v.coupleHumanTerminal = dec.humanTerminal === true;   // #xc7p3q9 (R9) — the carrier is HELD regardless of the winning reason
    // #xc7p3q9 (B7) — the defer is TWO-SIDED: when a couple cannot fully land, the WE carrier must NOT land ahead
    // of its held/undeferrable impl half (else main gets the item's active→resolved flip + the WE change with the
    // impl still open). If the carrier is a LIVE candidate verdict, propagate the defer onto it too. A held-couple
    // carrier is already `skip` (classifyPr) so this is a no-op there; the case that matters is a HEALTHY carrier
    // whose impl fails closed on truncated/degraded/unnameable/incomplete-context — without this it would land
    // WE-first. The reason is carried through (never 'held' here) so idle accounting keeps polling (may re-clear).
    if (dec.defer && liveSet.has(couple)) {
      couple.coupleDefer = true;
      if (couple.coupleDeferReason !== 'held') couple.coupleDeferReason = dec.reason;
    }
  }
  // #xc7p3q9 (R7) — the couple-level invariant, carrier side: before a carrier enters `ready`, EVERY `manifestRefs`
  // entry other than its OWN head must be ABSENT from the blind context (its impl already landed/closed) or
  // JOINED-AND-READY (a live impl verdict on that ref that is landing this pass). Under `--only=<carrierPR>` the
  // impl half is NOT a candidate verdict, so the impl-verdict→carrier propagation (B7) above never fires — yet the
  // impl PR is still OPEN in the blind context. Without this a WE carrier lands with the `active→resolved` flip
  // while its impl PR sits open (B7's stated invariant, un-covered on the carrier-only narrow).
  // #3004 — the test itself is `coupleImplOpen`, the ONE exported predicate the in-cascade `coupleIncomplete`
  // derivation also calls. Do NOT re-inline the loop here: the whole point is that the carrier-side defer and the
  // blocker-side counter-evidence cannot drift apart. This call site's `landingRefs` are the PLANNED-to-merge impl
  // refs; the cascade's are the refs that ACTUALLY merged (see `deriveCoupleIncomplete`).
  const readyImplRefs = new Set(list.filter((v) => v && !v.hasManifest && v.decision === 'merge' && v.coupleDefer !== true).map((v) => v.headRef).filter(Boolean));
  for (const v of list) {
    if (!v || !v.hasManifest) continue;               // carriers only
    if (coupleImplOpen(v, { openHeadRefs: openRefs, landingRefs: readyImplRefs })) {
      v.coupleDefer = true;
      if (v.coupleDeferReason !== 'held') v.coupleDeferReason = 'impl-open';
    }
  }
  return list;
}

/**
 * #2899 A5 — which item ids should the label lander RESOLVE after this pass's JIT numbering? Pure.
 *
 * `landedItems` is the pass's `landedThisPass` set — item ids stamped on the WE-CARRIER merge. Two corrections
 * turn that into the set safe to resolve:
 *
 * **1 — re-key hashes to their minted NNN.** A hash-born item (#2288) was JUST renamed to its real `<NNN>` by
 * `numberPendingHashes`, so resolving under the pre-numbering hash would look for a file that no longer exists.
 * Re-key through `assigned` (`[{hash, nnn}]`, the numbering's own report) and de-duplicate, preserving
 * first-seen order so the emitted log line is stable. A hash with NO `assigned` entry is kept AS-IS rather than
 * dropped: numbering can legitimately be a no-op (the card landed already-numbered, or a concurrent lander
 * minted it), and `resolveLandedItem` is a safe no-op when the path does not resolve — whereas dropping it
 * would silently re-open the stranded-item hole this closes.
 *
 * **2 — require the WHOLE couple to have landed, not just the carrier (PR #1012 round-3 review, B5).** The
 * original gate rested on a comment claiming "WE-last ordering means the carrier merges only after its impl half
 * did". That is FALSE, and it was disproved by running the cascade: `coupleDefer`/`readyImplRefs` are computed
 * once at PLAN time from `decision === 'merge'` — a *planned* merge — and the in-cascade `replan` calls
 * `planLabelDrain` only, so the couple join never re-runs. If the impl's `gh pr merge` throws (conflict, branch
 * protection, CI flipping red between classify and merge), the handler sets its decision to `skip` and the
 * carrier STILL lands. Resolving off the carrier alone then flips the card to `resolved` on main with the
 * implementation PR still open — and nothing re-dispatches it, which is the exact forever-block this item
 * exists to close, reappearing inside the fix.
 *
 * So a couple resolves only when every OTHER lane ref its manifest names is **no longer an open PR**: either it
 * merged in this pass or it had already landed. A sibling ref still sitting in `openHeadRefs` is positive
 * evidence the couple did not fully land, and it defers the flip to a later pass — the safe direction, since an
 * unresolved card is a re-pack (annoying) while a wrongly-resolved one is a silent forever-block (harmful).
 * A carrier with no `carriers` entry keeps the old behaviour, so a caller that cannot supply couple shape is
 * unchanged rather than silently blocked.
 *
 * @param {{landedItems?: Iterable<number|string>,
 *          assigned?: Array<{hash:(string|number), nnn:(string|number)}>,
 *          carriers?: Array<{item:(number|string), headRef?:string, manifestRefs?:string[]}>,
 *          openHeadRefs?: Iterable<string>}} o
 * @returns {Array<number|string>} ids to flip, de-duplicated, in first-seen order
 */
export function planResolveOnLand({ landedItems = [], assigned = [], carriers = [], openHeadRefs = [] } = {}) {
  const byHash = new Map();
  for (const a of (Array.isArray(assigned) ? assigned : [])) {
    if (a && a.hash != null && a.nnn != null) byHash.set(String(a.hash), a.nnn);
  }
  // Couple shape keyed by item — but the WE CARRIER wins on collision (jury J4). A non-WE PR can carry a body
  // manifest too, so two verdicts can share one item id; if the impl half won, its ref became `headRef` and the
  // exemption below skipped the very ref that proves the couple is incomplete.
  const coupleByItem = new Map();
  for (const c of (Array.isArray(carriers) ? carriers : [])) {
    if (!c || c.item == null) continue;
    const key = String(c.item);
    const prev = coupleByItem.get(key);
    if (prev && prev.isWe && !c.isWe) continue;          // keep the WE carrier
    coupleByItem.set(key, {
      isWe: !!c.isWe,
      headRef: c.headRef || null,
      refs: (Array.isArray(c.manifestRefs) ? c.manifestRefs : []).filter(Boolean),
    });
  }
  const stillOpen = new Set([...(openHeadRefs || [])].filter(Boolean).map(String));
  const resolve = [];
  const deferred = [];
  const seen = new Set();
  for (const raw of (landedItems || [])) {
    if (raw == null) continue;
    const id = byHash.has(String(raw)) ? byHash.get(String(raw)) : raw;
    const key = String(id);
    if (seen.has(key)) continue;
    seen.add(key);
    // B5 — a sibling half still OPEN proves the couple did not fully land this pass. Keyed on the PRE-numbering
    // id, because that is what the manifest (and `landedThisPass`) carries. The withheld item is REPORTED, not
    // dropped (jury J2): this deferral is terminal for the run, and the A4 stranded sweep is the recovery path.
    const couple = coupleByItem.get(String(raw));
    const blocking = couple ? couple.refs.filter((r) => r !== couple.headRef && stillOpen.has(String(r))) : [];
    if (blocking.length) deferred.push({ id, reason: `couple half still open: ${blocking.join(', ')}` });
    else resolve.push(id);
  }
  return { resolve, deferred };
}

/**
 * #2899 A5 — back-compat shim: the ids to flip. Prefer `planResolveOnLand`, which also reports what it withheld
 * — a caller that only takes this list cannot honour the totality rule (every landed item in exactly one
 * observable bucket) that jury finding J2 exists to enforce.
 */
export function resolveIdsForLandedPass(o = {}) {
  return planResolveOnLand(o).resolve;
}

/**
 * xvr2o8r — THE DRAIN'S OWN CALL to the strict #3916 stranded-item backstop (`we:scripts/backlog-stranded-
 * sweep.mjs#autoStrandedSweepPass`), run once per pass right after the resolve-on-land step above.
 *
 * WHY THIS IS SEPARATE FROM resolve-on-land. That step only ever flips a card whose OWN WE-carrier PR merged
 * THIS pass (`landedThisPass`) — it has no way to catch a card stranded by an EARLIER heuristic miss (a
 * `deliveredItemNumsFromPr` extractor bug, #3916's own root cause) or a couple that landed in a PRIOR pass but
 * whose resolve got deferred (B5 above) and never re-attempted. `we:scripts/backlog-stranded-sweep.mjs --apply`
 * (#2661) already closes that gap manually; nothing called it automatically until this wiring — the drain used
 * to only print a hint pointing at it (see the `resolve-on-land DEFERRED` log line above).
 *
 * NEVER FAILS THE PASS. `sweepFn` (which touches fs/git) is called inside a try/catch here as a second layer of
 * defense on top of `autoStrandedSweepPass`'s own internal never-throws contract — belt and suspenders, since
 * this step running once **every pass** must never be the reason a drain pass that would otherwise have landed
 * something exits non-zero. A thrown/errored sweep is logged (stderr, unless `asJson`) and the pass continues
 * exactly as if the sweep found nothing.
 *
 * `dryRun:true` (the drain's own `--dry-run`) computes and logs exactly what would resolve, WITHOUT writing —
 * this is what a drain dry-run's proof output shows: the strict candidates it would flip on a real pass.
 *
 * WRITES TO MAIN ONLY UNDER THE LAND-WRITE MUTEX (PR #2700 review round 1). A flip is a commit + push to main,
 * so it must hold `withLandWriteLock` like every other main-writing path here: a fast `--only=<pr>` drain
 * bypasses the whole-process drain lease, and that mutex is the only thing serializing it against a resident
 * `--watch` drain. So the step is two-phase. (1) An UNLOCKED preview (`apply:false`) — the common pass finds
 * nothing and never touches the lock, git, or the network. (2) Only when there are candidates: ONE locked
 * section that syncs main once, re-runs the sweep with `apply:true` and `resolveOpts:{sync:false,
 * publish:false}` (so no flip does its own pull/push), then pushes once. The lock is taken with
 * `runUnlockedOnContention:false`: a live holder means this pass SKIPS the apply (logged) and the next pass
 * retries — idempotent, since a resolved card is never a candidate again. The sync (`defaultStrandedSweepSync`)
 * also refuses unless the checkout is ATTACHED to `main` and fast-forwards cleanly — a fast drain running in a
 * lane clone must never push that lane's commits to main. A failed push is reported as "committed locally but
 * NOT pushed", never as a success, and the local flip commits are rolled back (`reset --keep`) so the next pass
 * genuinely retries.
 *
 * Injectable `sweepFn` (defaults to the real `autoStrandedSweepPass`), `lockFn`/`syncFn`/`pushFn` and
 * `log`/`asJson` make this fully unit-testable without touching real fs/git/locks or running the rest of this
 * 5000+-line module.
 *
 * `redMainHeld` (red-main-hold, PR #4624): while main is red only the main-fix PR writes to main, so the step
 * previews but never applies — the flip is not urgent and the next green pass resolves it. The old freeze stop
 * exited before this step ran; with the hold ON the pass runs, so the step must hold itself.
 *
 * @param {{dryRun?:boolean, asJson?:boolean, redMainHeld?:boolean, sweepFn?:function, lockFn?:function, syncFn?:function, pushFn?:function, log?:function}} [o]
 * @returns {{ok:boolean, ran:boolean, autoResolvable:Array, applied:Array, error:(string|null), skipped?:string, pushed?:boolean, pushWarning?:string}}
 */
export function runStrandedSweepStep({
  dryRun = false,
  asJson = false,
  redMainHeld = false,
  sweepFn = autoStrandedSweepPass,
  lockFn = withLandWriteLock,
  syncFn = defaultStrandedSweepSync,
  pushFn = (o) => pushNumberingOnLand({ exec: execFileSync, ...o }),
  rollbackFn = (sha) => { try { readGit(['reset', '--keep', sha], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }); return true; } catch { return false; } },
  log = (msg) => process.stderr.write(msg),
} = {}) {
  const errored = (e) => {
    const error = String((e && e.message) || e).split('\n')[0];
    if (!asJson) log(`  ⚠ stranded-sweep errored — skipped this pass, logging and continuing (xvr2o8r): ${error}\n`);
    return { ok: false, ran: false, autoResolvable: [], applied: [], error };
  };
  let report;
  try {
    report = sweepFn({ apply: false });
  } catch (e) {
    return errored(e);
  }
  let push = null;
  if (redMainHeld && report && typeof report === 'object' && report.ok && (report.autoResolvable || []).length) {
    if (!asJson) log(`  · stranded-sweep${dryRun ? ' DRY-RUN' : ''}: main is red (${RED_MAIN_HOLD_REASON}) — not resolving ${report.autoResolvable.map((h) => `#${h.id}`).join(', ')} this pass; only the main-fix PR writes to main until it is green\n`);
    return { ok: true, ran: false, autoResolvable: report.autoResolvable, applied: [], error: null, skipped: RED_MAIN_HOLD_REASON };
  }
  if (!dryRun && report && typeof report === 'object' && report.ok && !report.mainLogUnavailable && (report.autoResolvable || []).length) {
    let lock;
    try {
      lock = lockFn(() => {
        const sync = syncFn() || {};
        if (!sync.ok) return { skipped: sync.reason || 'sync-failed' };
        const applied = sweepFn({ apply: true, resolveOpts: { sync: false, publish: false } });
        const anyFlipped = !!(applied && Array.isArray(applied.applied) && applied.applied.some((a) => a.flipped));
        const pushed = anyFlipped ? pushFn({ shouldPush: true }) : null;
        // A failed push must not leave the flip commits on local main: the next pass reads the (now resolved)
        // working-tree card and would never retry it, and the diverged main breaks every later ff-only sync/push.
        const rolledBack = pushed && !pushed.pushed && sync.head ? rollbackFn(sync.head) : null;
        return { applied, push: pushed ? { ...pushed, ...(rolledBack != null ? { rolledBack } : {}) } : null };
      }, { runUnlockedOnContention: false, waitMs: 5_000 });
    } catch (e) {
      return errored(e);
    }
    const ids = report.autoResolvable.map((h) => `#${h.id}`).join(', ');
    if (!lock.ran) {
      if (!asJson) log(`  · stranded-sweep: land-write mutex held by ${lock.heldBy || '?'} — skipped resolving ${ids} this pass, will retry next pass (xvr2o8r)\n`);
      return { ok: true, ran: false, autoResolvable: report.autoResolvable, applied: [], error: null, skipped: 'land-write-lock-contended' };
    }
    if (lock.result.skipped) {
      if (!asJson) log(`  · stranded-sweep: ${lock.result.skipped} — skipped resolving ${ids} this pass; only a checkout attached to an up-to-date \`main\` may write the flip (xvr2o8r)\n`);
      return { ok: true, ran: false, autoResolvable: report.autoResolvable, applied: [], error: null, skipped: lock.result.skipped };
    }
    report = lock.result.applied;
    push = lock.result.push;
  }
  if (!report || typeof report !== 'object') {
    // A misbehaving injected sweepFn (or a future refactor that changes its shape) degrades the same way a
    // thrown error does — never a crash, never a silent pretend-success.
    if (!asJson) log('  ⚠ stranded-sweep returned no report — skipped this pass, logging and continuing (xvr2o8r)\n');
    return { ok: false, ran: false, autoResolvable: [], applied: [], error: 'sweepFn returned a non-object report' };
  }
  if (!report.ok) {
    if (!asJson) log(`  ⚠ stranded-sweep ✗ ${report.error || 'unknown error'} — skipped this pass, logging and continuing (xvr2o8r)\n`);
    return { ok: false, ran: !!report.ran, autoResolvable: report.autoResolvable || [], applied: report.applied || [], error: report.error || null };
  }
  if (!asJson) {
    if (report.mainLogUnavailable) {
      log('  · stranded-sweep: could not read origin/main\'s commit log this pass — skipped, will retry next pass (xvr2o8r)\n');
    } else if (report.autoResolvable && report.autoResolvable.length) {
      if (dryRun) {
        log(`  · stranded-sweep DRY-RUN would resolve ${report.autoResolvable.map((h) => `#${h.id}`).join(', ')} (strict commit-subject proof, #3916/xvr2o8r) — nothing written\n`);
      } else {
        const flipped = (report.applied || []).filter((a) => a.flipped).map((a) => `#${a.id}`);
        const already = (report.applied || []).filter((a) => a.alreadyResolved).map((a) => `#${a.id}`);
        const failed = (report.applied || []).filter((a) => !a.flipped && !a.alreadyResolved);
        if (flipped.length && push && push.pushed) log(`  ✓ stranded-sweep resolved ${flipped.join(', ')} + pushed to main (strict commit-subject proof, #3916/xvr2o8r)\n`);
        else if (flipped.length) log(`  ⚠ stranded-sweep resolved ${flipped.join(', ')} committed locally but NOT pushed (${(push && push.warning) || 'push not attempted'}) — the cards are NOT resolved on main yet; ${push && push.rolledBack ? 'local flip commits rolled back, next pass retries' : 'local flip commits could NOT be rolled back — reset local main by hand'} (#3916/xvr2o8r)\n`);
        if (already.length) log(`  · stranded-sweep: ${already.join(', ')} already resolved\n`);
        if (failed.length) log(`  ⚠ stranded-sweep FAILED to resolve ${failed.map((f) => `#${f.id} (${f.reason || 'unknown'})`).join(', ')} — resolve by hand (#3916/xvr2o8r)\n`);
      }
    }
  }
  return {
    ok: true, ran: !!report.ran, autoResolvable: report.autoResolvable || [], applied: report.applied || [], error: null,
    ...(push ? { pushed: !!push.pushed, ...(push.warning ? { pushWarning: push.warning } : {}), ...(push.rolledBack != null ? { rolledBack: push.rolledBack } : {}) } : {}),
  };
}

/**
 * The stranded sweep's default sync (PR #2700 review round 1 self-review). The apply commits on HEAD and pushes
 * `HEAD:main`, and — unlike the numbering push — runs on EVERY pass, including an `--only=<pr>` fast drain whose
 * cwd is a lane clone sitting on that lane's own unreviewed commits. Pushing from there would publish the lane's
 * work to main. So the flip is allowed only on a checkout ATTACHED to `main` that fast-forwards cleanly to
 * origin; anything else is `{ ok:false }` and the caller skips the apply this pass. `head` is the post-sync sha
 * the caller rolls back to if the push then fails.
 * @returns {{ok:boolean, reason?:string, head?:string}}
 */
export function defaultStrandedSweepSync({ exec = execFileSync } = {}) {
  const git = (args) => String(exec('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) || '').trim();
  let branch;
  try { branch = git(['symbolic-ref', '--short', '-q', 'HEAD']); } catch { branch = ''; }
  if (branch !== 'main') return { ok: false, reason: `checkout not attached to main (${branch || 'detached HEAD'})` };
  try { git(['pull', '--ff-only']); } catch (e) { return { ok: false, reason: `main did not fast-forward to origin (${String((e && e.message) || e).split('\n')[0]})` }; }
  try { return { ok: true, head: git(['rev-parse', 'HEAD']) }; } catch { return { ok: false, reason: 'could not read HEAD' }; }
}

/**
 * #xc7p3q9 — decide, from a carrier's HEALTH (read out of the label/only-blind full open-PR context),
 * whether a coupled impl half must DEFER with it. Pure. The health object (from `buildCarrierHealth`) carries
 * `{ held, nameable, degraded }`; `null` health means the carrier is ABSENT from the blind context entirely.
 *
 * COMPLETENESS IS A PROPERTY OF THE CONTEXT, NOT OF A ROW (B1/B2/B3 fix). The old code read `health === null`
 * as "genuinely landed → NOT a defer" — a fail-OPEN on three independent paths, because a null health entry
 * is ALSO what you get when (B2) a `gh pr list` threw and was swallowed to `[]`, (B1) a manifest read degraded
 * so the carrier was dropped, or (B3) the context was never collected (`RECONCILE` false). So absence in the
 * context is read as real "landed" ONLY when the context is PROVABLY complete (`contextComplete === true`);
 * otherwise absence is UNKNOWN and we fail CLOSED. Fail-CLOSED order:
 *   - `truncated` (the `--limit` cap was hit — the listing MAY be missing PRs) → DEFER.
 *   - health `null` + `contextComplete` → NOT a defer: genuinely landed/closed (a COMPLETE blind context lists
 *     ALL open PRs, so absence there is real absence). health `null` + NOT `contextComplete` → DEFER: absence is
 *     unknowable (a swallowed listing error / a degraded read / an uncollected context could hide the carrier).
 *   - `degraded` (a swallowed `gh` error left this carrier's read incomplete/unreadable) → DEFER (fail closed).
 *   - not `nameable` (an invalid/`NaN`/`null`/`0` item id — the #2388 collapse hazard) → DEFER (fail closed —
 *     never land an impl whose couple can't be positively named).
 *   - `held` (a live `review:*` hold with no `review:accepted`) → DEFER — the carrier is not landing.
 *   - otherwise → NOT a defer (present-and-healthy → the impl lands as the fast drain did before Fix 1).
 * @param {{health:({held?:boolean,nameable?:boolean,degraded?:boolean}|null), truncated?:boolean, contextComplete?:boolean}} o
 * @returns {{defer:boolean, reason:string}}
 */
export function carrierDeferDecision({ health = null, truncated = false, contextComplete = false } = {}) {
  // #xc7p3q9 (R9) — `humanTerminal` = the carrier is HELD (a `review:*` hold), computed from `health.held`
  // REGARDLESS of which defer reason won. A held carrier with ANY read noise (truncated/degraded) still defers on
  // the noisier reason, but the hold will NOT clear by polling — so idle accounting must treat the couple as
  // settled. Returned separately so the reason (which may re-clear) and the human-terminal fact don't collide.
  const humanTerminal = !!(health && health.held);
  if (truncated) return { defer: true, reason: 'truncated', humanTerminal };
  if (!health) return contextComplete ? { defer: false, reason: 'absent-landed', humanTerminal: false } : { defer: true, reason: 'incomplete-context', humanTerminal: false };
  if (health.degraded) return { defer: true, reason: 'degraded', humanTerminal };
  if (!health.nameable) return { defer: true, reason: 'unnameable', humanTerminal };
  if (health.held) return { defer: true, reason: 'held', humanTerminal: true };
  return { defer: false, reason: 'healthy', humanTerminal: false };
}

/**
 * #xc7p3q9 — the carrier-HEALTH index for the couple gate, built from the label/only/repo-BLIND full open-PR
 * context (`collectOpenPrContext`), keyed `${repo||'cwd'}::${num}`. Pure. For every open PR carrying a couple
 * manifest it records `{ held, nameable, degraded }` — the ONLY signals the gate reads (never the narrowed
 * candidate list).
 *   - `held` = an uncleared `review:*` hold on the PR's labels. B6 — computed with the SAME
 *     `escalationRelief`/`--no-review-escalation` waiver `classifyPr` threads (`allowPending`), so this gate's
 *     `held` and `classifyPr`'s `held` cannot disagree; otherwise the escape hatch lands the WE carrier while
 *     the impl defers `held` → the couple lands WE-first, inverting impl-first/WE-last.
 *   - `nameable` = a positively-named item id, derived from the SAME expression that computes `item` (B4) so the
 *     two can never contradict; `isItemId` is FALSE for the `NaN`/`null`/`0` an item-less manifest yields.
 *   - `degraded` = the PR's context read was a swallowed-error best-effort (from `openPrContext.degradedByPr`).
 * B1 — a carrier whose manifest read DEGRADED (threw → `{manifest:null, degraded:true}`) is NOT dropped: it gets
 * a `{ degraded:true, unreadable:true, nameable:false }` marker entry so the gate fails closed on it, instead of
 * the old `continue` that erased the very case the `degraded` branch exists for.
 * @param {{manifestByPr?:Map, prsByRepo?:Map, degradedByPr?:Map}} openPrContext
 * @param {{escalationRelief?:{prs?:Array<number>, passWide?:boolean}, label?:(string|null)}} [opts]
 * @returns {Map<string, {num:number, repo:(string|null), item:(number|string), manifestRefs:string[], blockedBy:Array, stackParents:Array, held:boolean, nameable:boolean, degraded:boolean, unreadable?:boolean, present:true}>}
 */
export function buildCarrierHealth(openPrContext = {}, { escalationRelief = { prs: [], passWide: false }, label = null, candidateHeldByKey = null } = {}) {
  const health = new Map();
  const ctx = openPrContext || {};
  const relief = escalationRelief || { prs: [], passWide: false };
  // #xc7p3q9 (R5) — for a carrier that is ALSO a live candidate this pass, its FINAL decision (skip/park from the
  // escalation pass, which runs BEFORE this build now) is the authoritative `held`, not the pre-escalation label
  // snapshot. `candidateHeldByKey` (key→held) carries that final truth; carriers OUTSIDE the candidate set fall
  // back to the label read below.
  const finalHeldFor = (key, labelHeld) => (candidateHeldByKey instanceof Map && candidateHeldByKey.has(key)) ? !!candidateHeldByKey.get(key) : labelHeld;
  const manifestByPr = ctx.manifestByPr instanceof Map ? ctx.manifestByPr : new Map();
  const degradedByPr = ctx.degradedByPr instanceof Map ? ctx.degradedByPr : new Map();
  const labelsByKey = new Map();
  if (ctx.prsByRepo instanceof Map) {
    for (const [repo, prs] of ctx.prsByRepo) for (const p of (Array.isArray(prs) ? prs : [])) {
      labelsByKey.set(`${repo || 'cwd'}::${p.number}`, Array.isArray(p.labels) ? p.labels : []);
    }
  }
  for (const [key, manifest] of manifestByPr) {
    const [repoK, numK] = String(key).split('::');
    const num = Number(numK);
    const repo = repoK === 'cwd' ? null : repoK;
    // card 8036 R3 — a MALFORMED read (200 + bad JSON) no longer sets `degraded` (so it does not latch the whole
    // context incomplete), but for the couple gate it is exactly main's unreadable carrier: keep the B1 marker.
    const malformed = ctx.malformedByPr instanceof Map && ctx.malformedByPr.get(key) === true;
    const degraded = !!degradedByPr.get(key) || malformed;
    // B6 — the SAME waiver `classifyPr` uses (per-PR `--no-review-escalation=<pr#>` OR the pass-wide bare flag,
    // gated on `!!label` exactly like the classify site) so the two `held` notions agree.
    const allowPending = (relief.prs || []).includes(num) || (!!relief.passWide && !!label);
    const held = finalHeldFor(key, hasUnclearedReviewLabel(labelsByKey.get(key) || [], { allowPending }));
    const refs = manifest && Array.isArray(manifest.repos) ? manifest.repos.map((r) => r && r.ref).filter(Boolean) : [];
    if (!manifest || !Array.isArray(manifest.repos) || !refs.length) {
      // B1 — a DEGRADED/unreadable carrier read must stay VISIBLE and fail closed, not vanish. A clean read with
      // no manifest is a plain non-carrier PR (an orphan / impl half) → not a carrier → skip.
      if (degraded) health.set(key, { num, repo, item: NaN, manifestRefs: [], blockedBy: [], stackParents: [], held, nameable: false, degraded: true, unreadable: true, present: true });
      continue;
    }
    // B4 — compute `item` ONCE, then derive `nameable` from it, so the two fields cannot contradict. `asItemId`
    // of an item-less manifest is NaN; keep it (never coerce to null, which would read as "absent/landed").
    const item = manifest.item != null ? asItemId(manifest.item) : NaN;
    health.set(key, {
      num,
      repo,
      item,
      manifestRefs: refs,
      blockedBy: Array.isArray(manifest.blockedBy) ? manifest.blockedBy.map(asItemId) : [],
      stackParents: Array.isArray(manifest.stackParents) ? manifest.stackParents.map(asItemId) : [],
      held,
      nameable: isItemId(item),                     // derived from the same `item` expression (B4)
      degraded,
      present: true,
    });
  }
  return health;
}

/**
 * #xc7p3q9 (R4 structural) — the PURE reduction of the label/only-blind open-PR context. Given the per-repo
 * `listings` (`[{repo, prs, failed}]`) and the per-PR `reads` (Map key→`{manifest, commits, degraded}`), compute
 * the maps + flags the couple gate consumes. `contextComplete` is computed HERE, in ONE place — runCli's collector
 * AND the test suite both call this, so nothing re-derives the formula (the round-1 hole: the closure computed it
 * once and the test helper re-typed it, with nothing binding the two). `reconcileRan:false` (a bare `/merge`
 * sweep or `--no-reconcile-labels`, where the context is never collected) is INCOMPLETE by construction (B3). Pure.
 * @param {{listings?:Array<{repo:(string|null), prs?:Array, failed?:boolean}>, reads?:Map, reconcileRan?:boolean}} o
 * @returns {{prsByRepo:Map, openItems:Set, manifestByPr:Map, commitsByPr:Map, degradedByPr:Map, truncated:boolean, contextComplete:boolean}}
 */
export function reduceOpenPrContext({ listings = [], reads = new Map(), reconcileRan = true } = {}) {
  const prsByRepo = new Map();
  const openItems = new Set();
  const manifestByPr = new Map();
  const commitsByPr = new Map();
  const degradedByPr = new Map();
  const malformedRepos = new Set();   // card 8036 — repos holding a PR whose manifest was unreadable JSON
  const malformedByPr = new Map();    // card 8036 R3 — per-PR: buildCarrierHealth keeps main's B1 unreadable marker
  let listingTruncated = false;
  let listingFailed = false;
  const readsMap = reads instanceof Map ? reads : new Map();
  for (const entry of (Array.isArray(listings) ? listings : [])) {
    const repo = entry && 'repo' in entry ? entry.repo : null;
    const open = entry && Array.isArray(entry.prs) ? entry.prs : [];
    if (entry && entry.failed) listingFailed = true;                    // #xc7p3q9 (B2) — a swallowed `gh pr list` throw
    if (isDegradedOpenPrListing(open.length)) listingTruncated = true;  // #999/xq985wu F3 — a full page MAY be truncated
    prsByRepo.set(repo, open);
    for (const p of open) {
      const key = `${repo || 'cwd'}::${p.number}`;
      const r = readsMap.get(key) || {};
      const manifest = r.manifest ?? null;
      const commits = Array.isArray(r.commits) ? r.commits : [];
      manifestByPr.set(key, manifest);
      commitsByPr.set(key, commits);
      if (r.malformed) { malformedRepos.add(repo); malformedByPr.set(key, true); }
      degradedByPr.set(key, !!r.degraded);   // #xc7p3q9 Fix 2 — a swallowed-error read → fail closed in the couple gate
      if (manifest && manifest.item != null) openItems.add(asItemId(manifest.item));
    }
  }
  const anyDegraded = [...degradedByPr.values()].some(Boolean);
  // #xc7p3q9 (B1/B2/B3) — completeness is a property of the CONTEXT, computed HERE once. Complete only when the
  // reconcile collection actually ran, every per-repo listing succeeded (B2), none was truncated at the `--limit`
  // cap (the oldest held blockers may be missing), and no per-PR read degraded (B1). Incomplete → the couple gate
  // reads a carrier's ABSENCE as UNKNOWN and fails closed, instead of as "landed" → orphan-land.
  const contextComplete = !!reconcileRan && !listingFailed && !listingTruncated && !anyDegraded;
  return { prsByRepo, openItems, manifestByPr, commitsByPr, degradedByPr, malformedRepos, malformedByPr, truncated: listingTruncated, contextComplete };
}

/**
 * card 8036 R3 — does this context PROVE that an item or carrier missing from it has really landed/closed? Only a
 * complete context with NO malformed manifest does: a malformed read keeps `contextComplete` true (the listing is
 * fine) yet hides what that PR carries — its item and its couple refs. The couple gate (`joinImplToCouples`) and
 * `planLabelDrain` (via `contextProofFields`) both decide absence from this one rule. Pure.
 * @param {{contextComplete?:boolean, malformedRepos?:Set<string|null>}|null} ctx
 * @returns {boolean}
 */
export function contextProvesAbsence(ctx) {
  const f = contextProofFields(ctx);
  return f.contextComplete === true && f.malformedRepos.size === 0;
}

/**
 * card 8036 R2 — the context-derived half of `planLabelDrain`'s proof bag, built in ONE place. Every production
 * `planLabelDrain(` call spreads this (`planDrainPass` and runCli's `replan`), so the planner can never get
 * `contextComplete` without `malformedRepos` — dropping one from a single call site was the review finding. Pure.
 * @param {{contextComplete?:boolean, malformedRepos?:Set<string|null>}|null} ctx  an open-PR context (`reduceOpenPrContext`)
 * @returns {{contextComplete:boolean, malformedRepos:Set<string|null>}}
 */
export function contextProofFields(ctx) {
  const c = ctx || {};
  return { contextComplete: !!c.contextComplete, malformedRepos: c.malformedRepos instanceof Set ? c.malformedRepos : new Set() };
}

/**
 * card 8036 R2 — the per-PR read record both runCli `fetchOne` readers return (the open-PR context reader and the
 * merge-candidate sweep). One shaper so the `malformed` flag (and `degraded`/`transient`) cannot be dropped from
 * one of the two sites. `includeCommits:false` omits the `commits` key entirely (the context reader skips the
 * commits read for non-target PRs in fast-drain scope). Pure.
 * @param {{manifestRes?:{manifest?:object|null, degraded?:boolean, transient?:boolean, malformed?:boolean}, commitsRes?:{commits?:Array, degraded?:boolean}, includeCommits?:boolean}} o
 * @returns {{manifest:(object|null|undefined), commits?:Array, degraded:boolean, transient:boolean, malformed?:true}}
 */
export function shapeOpenPrRead({ manifestRes = {}, commitsRes = { degraded: false }, includeCommits = true } = {}) {
  const m = manifestRes || {};
  const cm = commitsRes || {};
  return { manifest: m.manifest, ...(includeCommits ? { commits: cm.commits } : {}), degraded: !!(m.degraded || cm.degraded), transient: !!m.transient, ...(m.malformed ? { malformed: true } : {}) };
}

/**
 * #xc7p3q9 (R4 structural) — collect the label/only-blind constellation-wide open-PR context. Extracted OUT of
 * runCli's closure and made INJECTABLE (every gh dependency is a parameter) so the SAME code runCli runs is driven
 * by the test suite. `listOpenPrs(repo)` lists a repo's open PRs (may THROW → the swallowed-listing `failed` flag,
 * B2); `fetchReads(flat)` returns the per-PR read Map. A revert of the `failed` marker, or a narrowing of the
 * CONTEXT repo set, now breaks a test (R4 — the closure was previously unreachable from any test). The pure
 * reduction is {@link reduceOpenPrContext}; this owns only the async gh fan-out.
 * @returns {Promise<ReturnType<typeof reduceOpenPrContext>>}
 */
export async function collectOpenPrContext({ contextRepos = [], listOpenPrs, fetchReads, reconcileRan = true, onListingFailed = () => {}, onListingTruncated = () => {} } = {}) {
  const repos = Array.isArray(contextRepos) ? contextRepos : [];
  const listings = await mapWithConcurrency(repos, Math.max(1, repos.length), async (repo) => {
    try { return { repo, prs: await listOpenPrs(repo) }; }
    catch { return { repo, prs: [], failed: true }; }   // #xc7p3q9 (B2) — a swallowed throw marks the context INCOMPLETE
  });
  for (const { repo, prs, failed } of listings) {
    if (failed) onListingFailed(repo);
    else if (isDegradedOpenPrListing((prs || []).length)) onListingTruncated(repo, (prs || []).length);
  }
  const flat = [];
  for (const { repo, prs } of listings) for (const p of (prs || [])) flat.push({ repo, p });
  const reads = typeof fetchReads === 'function' ? await fetchReads(flat) : new Map();
  return reduceOpenPrContext({ listings, reads, reconcileRan });
}

/**
 * #xc7p3q9 (R3) — is a thrown `gh api …/contents/.lane-manifest.json` a DEFINITIVE "no manifest" (a 404 — the
 * file is confirmed absent from the ref's tree, exactly as the local-git fallback already treats a missing file)
 * rather than a transport/auth failure? A 404 is a genuine answer → `degraded:false`; every OTHER throw (5xx,
 * rate-limit, auth-scope, network) is `degraded:true` (fail closed, re-fetch next pass). Pure — inspects the
 * error's exit metadata + stderr/stdout text. This is why `contextComplete` was false on EVERY pass with a
 * manifest-less impl PR open (R3): the retired tree file 404s, and the old catch tagged that as degraded. */
export function isContentsNotFound(err) {
  if (!err) return false;
  const text = `${err.stderr ?? ''}\n${err.stdout ?? ''}\n${err.message ?? ''}`;
  return /\bHTTP\s*404\b|\b404\b|not\s*found/i.test(text);
}

/**
 * #xc7p3q9 (R3) — read a REMOTE-repo PR's legacy tree-committed manifest off its head ref via the GitHub contents
 * API (`gh api …/contents/.lane-manifest.json?ref=<headRef>` → base64 `.content`). Extracted + injectable (`exec`)
 * so the ERROR TAXONOMY is unit-tested with a stubbed exec: a 404 is a DEFINITIVE "no manifest on this ref"
 * (`degraded:false`) — the file was retired to the PR body (#2411), so it is legitimately absent from every ref's
 * tree; every OTHER throw (5xx / rate-limit / auth / network) is `degraded:true` (fail closed, re-fetch). This is
 * the root of the R2 livelock: the old blanket `degraded:true` made `contextComplete` false on EVERY pass with a
 * manifest-less impl PR open. Returns `{manifest, degraded}`.
 */
export async function readRemoteManifestViaApi({ exec, repo, headRef, apiArgs = remoteManifestApiArgs } = {}) {
  try {
    const { stdout } = await exec('gh', apiArgs(repo, headRef), { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    const b64 = (stdout || '').trim();
    if (b64) {
      // card 8036 — a 200 whose body is not valid JSON is a poison record, not a transport failure: flag it
      // `malformed` instead of `degraded`. The context stays complete, but planLabelDrain holds that PR
      // (`malformed-manifest`) AND, as on main, every manifest-less non-WE PR (it may be the hidden carrier's impl half).
      let m;
      try { m = JSON.parse(Buffer.from(b64, 'base64').toString('utf8')); } catch { return { manifest: null, degraded: false, malformed: true }; }
      if (m && m.item != null) return { manifest: m, degraded: false };
    }
    return { manifest: null, degraded: false }; // API read SUCCEEDED → confirmed no manifest, not degraded
  } catch (e) {
    return { manifest: null, degraded: !isContentsNotFound(e) };
  }
}

/**
 * #xc7p3q9 — the couple half of the verdict build, extracted so runCli AND the test suite drive the SAME
 * narrowing→classify→attach path (Fix 4: the round-5 regressions all came from tests hand-building verdicts that
 * diverged from runCli's real wiring). Pure. `readOf(repo, num)` returns the per-PR `{ commits, manifest }` read.
 * `defaultBranchOf(repo)` returns that repo's default branch (#3674), fed to `classifyPr`'s non-default-base arm.
 * @param {{prsByRepo:Map, readOf:function, repos:Array, requiredCheck?:string, escalationRelief?:object, label?:(string|null), isLocalRepo?:function, localSlug?:(string|null), defaultBranchOf?:function}} o
 * @returns {Array} verdicts (classify + manifest fields attached; NOT yet couple-joined)
 */
export function buildDrainVerdicts({ prsByRepo, readOf, repos = [], requiredCheck = 'test', escalationRelief = { prs: [], passWide: false }, label = null, isLocalRepo = () => false, localSlug = null, defaultBranchOf = () => null, queueRequiredChecksOf = () => null, preparePendingCi = false } = {}) {
  const verdicts = [];
  const relief = escalationRelief || { prs: [], passWide: false };
  for (const repo of (Array.isArray(repos) ? repos : [])) {
    const prs = (prsByRepo instanceof Map ? prsByRepo.get(repo) : null) || [];
    for (const p of prs) {
      const read = (typeof readOf === 'function' ? readOf(repo, p.number) : null) || {};
      p.commits = read.commits || [];
      const v = classifyPr(p, { preparePendingCi: preparePendingCi && isLocalRepo(repo), queueRequiredChecks: queueRequiredChecksOf(repo), requiredCheck, allowPendingReview: (relief.prs || []).includes(Number(p.number)) || (relief.passWide && !!label), defaultBranch: typeof defaultBranchOf === 'function' ? defaultBranchOf(repo) : null });
      // #2502 — the tip commit's SHA, threaded onto every emitted verdict and, via the `{...v}` spread used to
      // build `remaining`/`plan.ready`/`plan.deferred`, onto each of the six result buckets a caller (the
      // drain-daemon stuck detector) actually reads: toMerge/merged/skipped/parked/deferred/failed — NOT
      // rebased/healed/pendingRebased, which stay plain PR-number arrays (out of this item's scope). Already
      // in hand — no new `gh` call. The LAST element is the tip because the paged commits reader preserves
      // GitHub's PullRequest.commits connection, which is chronological (oldest-first) by API contract, not an
      // incidental ordering — the same assumption `isAiGeneratedPr` above already leans on implicitly (it
      // never re-sorts `pr.commits` either).
      const tipOid = p.commits.length ? p.commits[p.commits.length - 1]?.oid : null;
      v.headSha = typeof tipOid === 'string' && tipOid ? tipOid : null;
      // xvzc4v4 advisory fix — the LISTING's head (the commit whose labels/statusCheckRollup/mergeability this
      // verdict scored). The pre-merge revalidation pins the merge to it; it does not depend on the commits read
      // returning the whole history (a capped connection would leave `headSha` short of the real tip).
      v.listedHeadSha = typeof p.headRefOid === 'string' && p.headRefOid ? p.headRefOid : null;
      v.listedFiles = listedPrFiles(p);
      // gh file rows expose the destination path only. Renames/copies (and rows without
      // change metadata) cannot prove that a workflow path was not removed: use the
      // pinned --no-renames read in both the review gate and the bare sweep.
      v.listedFilesComplete = v.listedFiles !== null && v.listedFiles.length === p.files.length
        && p.files.every((f) => typeof f === 'string'
          || ['ADDED', 'MODIFIED', 'DELETED'].includes(f?.changeType));
      // #3308 (round-2 correctness fix) — the PASS-WIDE half of the relief valve, recorded HERE because it is the
      // only place it is knowable. The scoped `=<pr#>` form stamps `v.reliefWaived` down in the escalation loop,
      // but that whole loop is gated on `REVIEW_ESCALATION = label && !escalationRelief.passWide` — so under a BARE
      // `--no-review-escalation` it never runs, nothing was ever stamped, and the `relief-waived` announcement
      // could not fire for the deprecated form at all. The candidates still merged: `allowPendingReview` above
      // carries them past their review hold through this separate bypass. That is a review waived in silence,
      // which is the exact failure #3308 exists to end, so it gets its own gap code (`relief-waived-pass-wide`):
      // the two forms are NOT the same statement — the scoped one waives ONE named PR's park with the rubric
      // still live for the rest of the pass, the bare one turns the rubric OFF for EVERY candidate this pass,
      // including ones that were never scored at all. Conditioned on `relief.passWide && !!label`, the SAME
      // expression as the bypass it records: with no `--label` the rubric was already off (REVIEW_ESCALATION is
      // falsy on `label` alone), so the flag waived nothing and claiming otherwise would be its own false record.
      if (relief.passWide && !!label) v.reliefPassWide = true;
      v.repo = repo;               // null (local clone) or a slug — routes the merge/view/edit + the git-side gate
      v.headRef = p.headRefName;
      // #2766/#2767 — this PR's OWN base branch name (not `v.base`, the unrelated manifest-couple SHA above).
      // Read so a later stacked-PR check can ask "is this PR's base another OPEN PR's head?" off data already
      // fetched this pass, no extra `gh` call.
      v.baseRefName = typeof p.baseRefName === 'string' ? p.baseRefName : null;
      attachManifestToVerdict(v, read.manifest ?? null, { repo, isLocalRepo, localSlug });
      if (read.malformed) { v.readMalformed = true; console.error(`  ⚠ card 8036 — #${p.number} (${repo || 'local'}): malformed head-tree manifest; holding this PR, and manifest-less non-WE PRs as possible impl halves`); }
      v.prLabels = p.labels || [];
      // #2447 — the body's own `graduatedTo:` note, extracted now so the escalation pass (which no longer holds `p`)
      // can derive the resolution basis without keeping the whole body on every verdict. `null` for nearly all PRs.
      v.bodyGraduatedTo = graduatedToFromBody(p.body);
      v.deviation = parseDeviationDisclosure(p.body);
      verdicts.push(v);
    }
  }
  return verdicts;
}

/**
 * #xc7p3q9 — attach a PR's `.lane-manifest.json` fields (backlog item + cross-item edges + couple refs +
 * escalation-scoring inputs) onto its verdict. Pure MUTATE + return. Single-sourced (called by
 * `buildDrainVerdicts`) so every verdict-build attaches identical fields (Fix 4). Not exported — B10: it was
 * exported + imported by the test but never called there; it has no external caller now.
 */
function attachManifestToVerdict(v, m, { repo = null, isLocalRepo = () => false, localSlug = null } = {}) {
  v.item = m && m.item != null ? asItemId(m.item) : null;
  v.blockedBy = m && Array.isArray(m.blockedBy) ? m.blockedBy.map(asItemId) : [];
  v.hasManifest = m != null;      // #2183 — carries the transient manifest on its head → must be stripped before merge
  v.stackParents = m && Array.isArray(m.stackParents) ? m.stackParents.map(asItemId) : [];
  v.manifestRefs = m && Array.isArray(m.repos) ? m.repos.map((r) => r && r.ref).filter(Boolean) : [];
  // fix-couple-split — the repo-AWARE sibling list. Couple halves usually share one lane ref name across repos, and
  // `manifestRefs` (ref names only) cannot tell the impl's ref from the carrier's own; the cascade's couple gate
  // (lib/couple-cascade.mjs) needs the (repo, ref) pair to see an open impl half.
  v.manifestRepoRefs = m && Array.isArray(m.repos) ? m.repos.filter((r) => r && r.ref && r.repo).map((r) => ({ repo: String(r.repo), ref: String(r.ref) })) : [];
  v.crossRepo = m && Array.isArray(m.repos) ? m.repos.length > 1 : false;
  v.manifestGraduatedTo = m && typeof m.graduatedTo === 'string' ? m.graduatedTo : null; // #2447 — resolution-basis source
  const local = typeof isLocalRepo === 'function' ? isLocalRepo(repo) : false;
  v.base = manifestBaseForRepo(m, local ? (repoKeyFromSlug(localSlug) || 'we') : repoKeyFromSlug(repo));
  v.dismissedFindings = m && Number.isFinite(Number(m.dismissedFindings)) ? Number(m.dismissedFindings) : 0;
  return v;
}

/**
 * #3473 — fetches the two extra signals `deliveredItemNumsFromPr`'s guards 6/7 need (a PR's own body, and its
 * changed-file list) via ONE `gh pr view --json body,files` call — once per CONFIRMED-merged local candidate
 * (`landedIdsForCandidate` below; #xqpqyr2 dropped #3473's lazy-fetch-on-non-empty-base gate). Fail-soft, matching every other
 * `gh` read in this file: any failure (auth, rate-limit, network, unparseable JSON) degrades to `{body: '',
 * changedFiles: null}` — both guards then no-op, so a `gh` hiccup degrades to the PRE-#3473 behaviour rather
 * than blocking or crashing a land.
 * @param {{num?:(number|string), repo?:(string|null)}} c
 * @returns {{body:string, changedFiles:(string[]|null)}}
 */
export function defaultFetchLandGuardSignals(c) {
  try {
    const args = ['pr', 'view', String(c?.num), ...(c?.repo ? ['--repo', c.repo] : []), '--json', 'body,files'];
    const out = readGh(args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    const data = JSON.parse(out || '{}');
    return { body: data.body || '', changedFiles: Array.isArray(data.files) ? data.files.map((f) => f?.path).filter(Boolean) : null };
  } catch {
    return { body: '', changedFiles: null };
  }
}

/**
 * #xqpqyr2 — the ONE `landedNumberFor` call `landedIdsForCandidate` needs: a unary hash→NNN lookup, reusing
 * lane-drain's own durable `bornAs:<hash>`-on-`origin/main` reader (imported at the top of this file) rather
 * than re-deriving it. Fail-soft like every other read in this file: any git failure inside `landedNumberFor`
 * already degrades to `null` (see its own `quietGit`), so a hiccup here just falls back to the pre-existing
 * changed-file heuristic in `deliveredHashFromPr`/`declaredResolvedIdsFromPr`.
 * @param {string} hash
 * @returns {string|null}
 */
export function defaultResolveHashNumber(hash) {
  try { return landedNumberFor(hash, process.cwd()); } catch { return null; }
}

/**
 * #xqpqyr2 — fetches a candidate's own unified diff (`gh pr diff`), the evidence every `declaredResolvedIdsFromPr`
 * signal needs (a card's frontmatter status move) beyond `defaultFetchLandGuardSignals`'s body/changed-files.
 * A SEPARATE call (`gh pr diff` has no `--json` counterpart to fold into the existing `gh pr view` read) — kept
 * off the hot path by `landedIdsForCandidate`'s own gate (only fetched when `changedFiles` already names a
 * backlog card file, numbered or hash-named — the only thing a status move can be read from). Fail-soft: any
 * failure degrades to `''`, under which no ride-along is credited.
 * @param {{num?:(number|string), repo?:(string|null)}} c
 * @returns {string}
 */
export function defaultFetchDiff(c) {
  try {
    const args = ['pr', 'diff', String(c?.num), ...(c?.repo ? ['--repo', c.repo] : [])];
    return readGh(args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch {
    return null; // 74b — a failed/oversize read is UNKNOWN (null), never an empty diff
  }
}

/**
 * #3441 — which item id(s) does a just-landed cascade candidate contribute to `landedThisPass`? A manifest
 * carrier (a couple, or a solo PR that pre-authored its own manifest) contributes its own `.item` exactly as
 * before (#2899 A5). A candidate with NO manifest is the delivery-agent-brief's DEFAULT path — a plain
 * single-locus WE PR (`lane/<NNN>-<slug>`, no `.lane-manifest.json`) — and until now it contributed NOTHING:
 * resolve-on-land only ever looked at manifest carriers, so an ordinary item's card stayed `active` forever
 * after its PR merged (the #3412 incident this item was filed against). Derive its id(s) via
 * `deliveredItemNumsFromPr` (`./lib/open-pr-items.mjs`) — but ONLY for a PR in the WE repo itself: a non-WE
 * PR matching the identical `lane/<NNN>-…` naming is an IMPL half of a cross-locus couple, and it must never
 * resolve its item on its own — only that couple's WE carrier does, and that one DOES carry a manifest and
 * is already handled above. A wrong/unmatched extraction is a safe no-op downstream: `resolveLandedItem`
 * only acts on a real `backlog/<id>-*.md` file. `deliveredItemNumsFromPr`'s own stricter matching rules
 * already guard against the two ways a naive branch/title scan over-credits (batch refs crediting every
 * sibling in the slug, bare `#NNN` citations) — see its docstring in `./lib/open-pr-items.mjs` for why it,
 * not the looser `itemNumsFromPr`, is the right tool for an AUTO-COMMITTED resolve. Pure.
 *
 * #3473 — TWO-PASS: first compute the ref/title-only `base` (identical to pre-#3473 behaviour, zero extra
 * `gh` calls). [Superseded by #xqpqyr2 below: the fetch now runs for every merged local candidate.] Only
 * when `base` is non-empty — i.e. this candidate would otherwise auto-resolve something — lazily fetch the candidate's body/changed-files (`fetchGuardSignals`, one `gh pr view` call) and re-run
 * `deliveredItemNumsFromPr` WITH those signals, so guards 6/7 (the "does not resolve #NNN" disclaimer and the
 * all-.md-diff housekeeping exclusion) can strip a false credit before it reaches `landedThisPass`. This keeps
 * the extra `gh` round-trip off the overwhelming majority of candidates, which match nothing and must never
 * pay for it — only a candidate already about to auto-resolve something pays the one extra call.
 *
 * #xqpqyr2 — TWO more effects, additive to the above (found via #2712's stale-claim health sign: real merged
 * PRs #2668/#2689/#2691 all left their card(s) `active` forever):
 *   1. `deliveredHashFromPr` now ALSO tries `resolveHashNumber` (→ `landedNumberFor`) before its changed-file
 *      scaffold-refile check — a hash already numbered on `origin/main` by an EARLIER pass/session resolves
 *      directly, with no dependence on this PR's own diff re-filing the (already-renamed) scaffold.
 *   2. A candidate now ALSO returns any RIDE-ALONG ids `declaredResolvedIdsFromPr` finds (coordinated cards a
 *      multi-card PR declares/resolves besides its own single ref-led id). This relaxes #3473's lazy fetch:
 *      EVERY merged local candidate now pays the one body/changed-files call, because a ride-along can be
 *      declared only in the body of a PR with no id of its own (PR #2724 review — a TITLE-only pre-check
 *      missed exactly that). Both call sites run only on a confirmed merge, so the cost is one call per
 *      merge. The diff fetch (every ride-along signal's evidence) stays gated on `changedFiles` already naming
 *      a backlog card file, numbered or hash-named.
 * #2779-incident (PR #2785, `lane/2779-session-token-fresh`) — `openPrNums` (the OTHER currently-open PR
 * numbers in this repo, never this candidate's own `c.num`) is threaded straight into every
 * `deliveredItemNumsFromPr` call below, so a bare branch-name digit run that collides with a real open PR
 * number is refused, never credited off ref/title alone. See that function's own docstring in
 * `./lib/open-pr-items.mjs` for the full incident account and the asymmetry argument for defaulting closed.
 * @param {{hasManifest?:boolean, item?:(number|string|null), repo?:(string|null), headRef?:string, title?:string, num?:(number|string)}} c
 * @param {{isLocalRepo?:function, fetchGuardSignals?:function, resolveHashNumber?:function, fetchDiff?:function, openPrNums?:Iterable<string|number>}} [o]
 * @returns {Array<number|string>} `asItemId`-keyed ids this candidate's land proves resolved
 */
export function landedIdsForCandidate(c, { isLocalRepo = () => false, fetchGuardSignals = defaultFetchLandGuardSignals, resolveHashNumber = defaultResolveHashNumber, fetchDiff = defaultFetchDiff, openPrNums = null } = {}) {
  if (!c) return [];
  if (c.hasManifest) return c.item != null ? [asItemId(c.item)] : [];
  if (!isLocalRepo(c.repo)) return []; // an impl half never carries the resolve — only its WE carrier does
  const base = deliveredItemNumsFromPr(c.headRef, c.title, { openPrNums });
  // #3914 — a lane cut for a hash-born card it filed in the SAME PR (`lane/x<6>-…`) names no digits, so `base`
  // is empty and the drain used to JIT-number the card and leave it `active` forever. Credit the HASH; the
  // caller's `planResolveOnLand` re-keys it to the NNN `numberPendingHashes` mints in this same land.
  const hashLed = !base.length && deliveredHashFromPr(c.headRef, c.title) != null;
  // #xqpqyr2 — no title-only pre-check gates the body fetch (PR #2724 review): a ride-along declared only in
  // the BODY of a PR with no id of its own was silently missed. Both call sites run only on a CONFIRMED merge,
  // so the one extra `gh` call per merged PR is cheap next to a card left `active` forever.
  const { body, changedFiles } = fetchGuardSignals(c) || {};
  const ids = new Set();
  if (hashLed) {
    const hash = deliveredHashFromPr(c.headRef, c.title, { body, changedFiles, landedNumberFor: resolveHashNumber });
    if (hash) ids.add(asItemId(hash));
  } else if (base.length) {
    for (const n of deliveredItemNumsFromPr(c.headRef, c.title, { body, changedFiles, openPrNums })) ids.add(asItemId(n));
  }
  // #xqpqyr2 — ride-along ids ADD to whatever the primary path above found; they never replace it. Every
  // ride-along signal needs the diff (a card's frontmatter status move is the evidence), so its fetch is gated
  // on `changedFiles` naming some backlog card file (numbered or hash-named) — the only possible match.
  const hasBacklogCardFile = Array.isArray(changedFiles)
    && changedFiles.some((f) => /(?:^|\/)backlog\/(?:\d{2,5}|x[0-9a-z]{6})-[^/]+\.md$/i.test(String(f?.path ?? f)));
  const diffRead = hasBacklogCardFile ? fetchDiff(c) : '';
  if (diffRead == null) process.stderr.write(`  ⚠ ${c?.repo ? `${c.repo}#` : '#'}${c?.num} diff read failed — ride-along resolve ids skipped this pass (74b)\n`);
  const diff = diffRead || '';
  for (const n of declaredResolvedIdsFromPr(c.headRef, c.title, { body, changedFiles, diff, landedNumberFor: resolveHashNumber })) ids.add(asItemId(n));
  return [...ids];
}

/**
 * #xc7p3q9 — the REAL `--only`/`--repos` narrowing of the per-repo listings, extracted (was inline in
 * runCli) so tests exercise it too (Fix 4). Pure. `listings` is `[{repo, prs}]` (the sweep listing); returns the
 * narrowed `Map<repo, PR[]>`. Mirrors runCli exactly: `--only` filters via `matchesOnlyTarget`, else pass-through.
 * @param {Array<{repo:(string|null), prs:Array}>} listings
 * @param {{onlyPr?:(string|null), onlyRepo?:(string|null), repos?:Array, isLocalRepo?:function}} o
 * @returns {Map<(string|null), Array>}
 */
export function narrowPrsByRepo(listings, { onlyPr = null, onlyRepo = null, repos = [], isLocalRepo = () => false } = {}) {
  const repoCount = (Array.isArray(repos) ? repos : []).length;
  const out = new Map();
  for (const { repo, prs } of (Array.isArray(listings) ? listings : [])) {
    const l = Array.isArray(prs) ? prs : [];
    out.set(repo, onlyPr ? l.filter((p) => matchesOnlyTarget({ prNumber: p.number, onlyPr, repo, onlyRepo, isLocal: (typeof isLocalRepo === 'function' ? isLocalRepo(repo) : false), repoCount })) : l);
  }
  return out;
}

/**
 * #4108 (converge round 2, red-team — 5/5 jurors: no test distinguished this from a map built off `prs`) — the
 * RECONCILE context's per-repo reused rows: `repo → listing.rows`, deliberately `rows` (the RAW page `listOne`
 * fetched, before EITHER the `--label` or `--base` client-side filter), never `listing.prs` (the already-
 * filtered candidate set). The context is documented label/only/repo-BLIND (#2421) — feeding it the filtered
 * `prs` instead would silently narrow it to the label/base match, the exact regression this pins. Pure.
 * @param {Array<{repo:(string|null), rows:Array}>} listings
 * @returns {Map<(string|null), Array>}
 */
/** Split per-repo listing results into the usable ones and the failed ones (`{repo, err}`); pure. */
export function partitionListings(listings) {
  const all = Array.isArray(listings) ? listings : [];
  return { ok: all.filter((l) => !l.err), failed: all.filter((l) => l.err) };
}

export function buildLiveListingsByRepo(listings) {
  return new Map((Array.isArray(listings) ? listings : []).filter((l) => l.listing !== 'snapshot').map((l) => [l.repo, l.rows]));
}

/** #4308 — GitHub's own files-connection page size a listing was fetched with is not independently known at the
 *  row level, so a PR whose `files` array is AT this conservative cap is read as "maybe truncated ⇒ unknown"
 *  (rule 2 — an unknown file list never yields, the safe direction), never trusted as complete. */
const OVERLAP_FILES_PAGE_CAP = 100;

/**
 * #4308 — build the pure `land-overlap-yield.mjs` module's row shape for both the X side (`candidates`, this
 * pass's still-in-play PRs) and the Y side (every open PR the pass-START listing shows) from data ALREADY
 * fetched this pass (`verdicts` + `openPrContext.prsByRepo`) — no extra `gh pr list` call. `mergedPrKeys`
 * excludes any PR already merged EARLIER in this same cascade: `openPrContext.prsByRepo` is a pass-START
 * snapshot (the same staleness #3004's own docblock names), so without this a candidate could "yield" to a Y
 * that is no longer actually open. Exported ONLY for its own unit test — this is the ONE production wiring seam (runCli), mirroring
 * how `buildDrainVerdicts` is the one verdict-building seam.
 *
 * `localSlug` NORMALIZES every row's `repo` to `repo || localSlug` (2026-09-29 review finding): the LOCAL repo
 * can be keyed `null` in `openPrContext.prsByRepo` (a single-repo / `--this-repo` sweep), but
 * `readyToMergeLabelTimeMs` needs a real `owner/name` slug to call `gh api repos/<slug>/issues/<num>/events` —
 * a `null` repo there returns `null` (no slug to call), which `computeOverlapContext` reads as "cannot compute
 * a budget" and marks the candidate exempt, silently disabling the feature for every LOCAL-repo candidate. Every
 * key this function builds (and every key a caller matches against its returned rows) MUST go through
 * {@link overlapRowKey} on an ALREADY-normalized row — never re-inline the `${repo||''}#${num}` template.
 * @returns {{candidateRows:object[], openPrRows:object[]}}
 */
export function buildOverlapRows({ candidates, verdicts, openPrContext, mergedPrKeys = new Set(), localSlug = null, requiredCheck = 'test', heldTargets = new Set() } = {}) {
  const verdictByKey = new Map();
  for (const v of (Array.isArray(verdicts) ? verdicts : [])) verdictByKey.set(overlapRowKey({ repo: v.repo || localSlug, number: v.num }), v);
  const rowsByKey = new Map();
  if (openPrContext?.prsByRepo instanceof Map) {
    for (const [repo, prs] of openPrContext.prsByRepo) {
      const normalizedRepo = repo || localSlug || null;
      for (const p of (Array.isArray(prs) ? prs : [])) {
        if (!p || p.number == null) continue;
        const key = overlapRowKey({ repo: normalizedRepo, number: p.number });
        if (mergedPrKeys.has(key)) continue;
        const v = verdictByKey.get(key);
        const files = Array.isArray(p.files) ? p.files : [];
        // A non-candidate PR has no verdict, so also read its declared deps from its own body's manifest (union).
        const bodyManifest = extractManifestFromBody(p.body);
        const bodyDeps = [...(Array.isArray(bodyManifest?.blockedBy) ? bodyManifest.blockedBy : []), ...(Array.isArray(bodyManifest?.stackParents) ? bodyManifest.stackParents : [])].map(asItemId);
        rowsByKey.set(key, {
          number: p.number, repo: normalizedRepo, baseRefName: p.baseRefName ?? null, isDraft: !!p.isDraft,
          labels: Array.isArray(p.labels) ? p.labels : [], files, filesComplete: files.length < OVERLAP_FILES_PAGE_CAP,
          readyAtMs: null, windowMs: null, headSha: v?.headSha ?? p.headRefOid ?? null,
          item: v?.item ?? null, exempt: false, requiredCheckRed: isRequiredCheckFailed(p, requiredCheck),
          requiredCheckGreen: isRequiredCheckGreen(p, requiredCheck),
          dependsOn: new Set([...(v?.blockedBy || []), ...(v?.stackParents || []), ...bodyDeps]),
        });
      }
    }
  }
  const openPrRows = [...rowsByKey.values()];
  const candidateRows = [];
  for (const c of (Array.isArray(candidates) ? candidates : [])) {
    if (c.decision !== 'merge') continue; // only an actually-ready PR can be an X
    const base = rowsByKey.get(overlapRowKey({ repo: c.repo || localSlug, number: c.num }));
    if (!base) continue; // no raw listing row — should not happen for a candidate drawn from this same listing
    candidateRows.push({ ...base, exempt: isExemptItem(c.item) });
  }
  return { candidateRows, openPrRows: filterEnqueueableOverlapRows({ openPrRows, verdicts, localSlug, heldTargets, enabled: resolveOverlapYieldOnlyToEnqueueableSetting({ argv, env: process.env }).value, requiresLandable: resolveOverlapYieldRequiresLandableSetting({ argv, env: process.env }).value }) };
}

const overlapNetDiffCache = new Map();
/**
 * Overlap-yield compares NET diffs (merge-base...head), not GitHub's file list: after a refresh merge that list
 * still shows main's content and fakes an overlap. Only rows that overlap in the listing are re-read (one pinned
 * read per head+base, cached); an unreadable or oversized read keeps the listing (no new yield, no lost one).
 */
export function refineOverlapRowsToNetDiff({ candidateRows = [], openPrRows = [], localSlug = null, readFiles, cache = overlapNetDiffCache } = {}) {
  const paths = (r) => new Set((r.files || []).map((f) => f?.path ?? f));
  const net = (r) => {
    if ((r.repo || null) !== (localSlug || null) || typeof readFiles !== 'function') return r; // other repos keep their listing
    if (!r.headSha || !r.baseRefName) { unreadable = true; return r; }
    const key = `${r.headSha}@${r.baseRefName}`;
    // The base tip is not in the key, so a cached read expires after a minute (a moved base can change a net diff).
    const hit = cache.get(key);
    let files = hit && Date.now() - hit.at < 60_000 ? hit.files : null;
    if (!files) { const read = readFiles({ headSha: r.headSha, base: r.baseRefName }); files = !read?.error && Array.isArray(read?.files) ? read.files : null; if (files) cache.set(key, { files, at: Date.now() }); else cache.delete(key); }
    if (!files) { unreadable = true; return r; } // unreadable: keep every listing, retry next pass
    const listed = new Map((r.files || []).map((f) => [f?.path ?? f, f])); // keep each file's additions/deletions: land order ranks by size
    return { ...r, sizeLines: (r.files || []).reduce((n, f) => n + (Number(f?.additions) || 0) + (Number(f?.deletions) || 0), 0), files: files.map((path) => (typeof listed.get(path) === 'object' ? listed.get(path) : { path, additions: 0, deletions: 0 })), filesComplete: true };
  };
  let unreadable = false;
  const netByKey = new Map();
  const refined = (r) => { const k = overlapRowKey(r); if (!netByKey.has(k)) netByKey.set(k, net(r)); return netByKey.get(k); };
  const out = candidateRows.map((x) => {
    const px = paths(x);
    return openPrRows.some((y) => y.number !== x.number && (y.repo || null) === (x.repo || null) && [...paths(y)].some((p) => px.has(p))) ? refined(x) : x;
  });
  const ys = openPrRows.map((y) => {
    const py = paths(y);
    return candidateRows.some((x) => x.number !== y.number && (x.repo || null) === (y.repo || null) && [...paths(x)].some((p) => py.has(p))) ? refined(y) : y;
  });
  // Any unreadable net diff keeps EVERY listing: mixing net and listed sets could erase an overlap on unread evidence.
  return unreadable ? { candidateRows, openPrRows } : { candidateRows: out, openPrRows: ys };
}
const readOverlapNetDiff = ({ headSha, base }) => readPinnedChangedFiles({ headSha, base, cwd: process.cwd() });

/**
 * #xc7p3q9 (Fix 4 / B12) — the narrow→classify→attach half of the pass. `narrowPrsByRepo → buildDrainVerdicts`.
 * Deliberately does NOT couple-join or build carrier health: R5 moves the couple gate to AFTER the escalation/park
 * pass, so `held` is read from each carrier's FINAL decision, not a pre-escalation label snapshot. The join +
 * health + plan is {@link planDrainPass}, which runCli calls with the escalated verdicts. Pure. `readOf(repo,
 * num)` returns the per-PR `{ commits, manifest }` read.
 * @returns {{prsByRepo:Map, verdicts:Array}}
 */
export function prepareDrainVerdicts({ listings, repos = [], onlyPr = null, onlyRepo = null, readOf, requiredCheck = 'test', escalationRelief = { prs: [], passWide: false }, label = null, isLocalRepo = () => false, localSlug = null, defaultBranchOf = () => null, queueRequiredChecksOf = () => null } = {}) {
  const prsByRepo = narrowPrsByRepo(listings, { onlyPr, onlyRepo, repos, isLocalRepo });
  const verdicts = buildDrainVerdicts({ prsByRepo, readOf, repos, requiredCheck, escalationRelief, label, isLocalRepo, localSlug, defaultBranchOf, queueRequiredChecksOf });
  return { prsByRepo, verdicts };
}

/**
 * #xc7p3q9 (R4/R5) — the ONE production plan seam: build carrier HEALTH from the label/only-blind context, couple-
 * JOIN the impl halves (stamping `coupleDefer` from the carrier's health), and PLAN the merge order — threading
 * `truncated` + `contextComplete` + the plan-wide fail-closed invariant. runCli CALLS this (it is no longer a
 * test-only function — R4: previously `planDrainPass` had zero production callers and the runCli half re-typed its
 * own `planLabelDrain` wiring). Accepts EITHER pre-built `verdicts` (runCli's escalated verdicts — R5, the join
 * runs after the park pass) OR builds them from `listings` (a one-shot / the test suite). `candidateHeldByKey`
 * carries each live candidate's FINAL held (skip/park) so a carrier the escalation pass parked reads `held` (R5).
 * Pure.
 * @returns {{prsByRepo:Map, verdicts:Array, carrierHealth:Map, plan:{ready:Array, deferred:Array, staleLandedOpenItems:Array}}}
 */
export function planDrainPass({ verdicts = null, listings = null, openPrContext = {}, repos = [], onlyPr = null, onlyRepo = null, readOf, requiredCheck = 'test', escalationRelief = { prs: [], passWide: false }, label = null, isLocalRepo = () => false, localSlug = null, defaultBranchOf = () => null, candidateHeldByKey = null, landedThisPass = new Set(), provenOnMain = new Set(), coupleIncomplete = new Set(), strictAbsentHashDependencies = false, overlapContext = null, overlapSkips = null, readyOrder = null } = {}) {
  let prsByRepo = null;
  let vs = verdicts;
  if (!Array.isArray(vs)) {
    const prep = prepareDrainVerdicts({ listings, repos, onlyPr, onlyRepo, readOf, requiredCheck, escalationRelief, label, isLocalRepo, localSlug, defaultBranchOf });
    vs = prep.verdicts;
    prsByRepo = prep.prsByRepo;
  }
  const ctx = openPrContext || {};
  const carrierHealth = buildCarrierHealth(ctx, { escalationRelief, label, candidateHeldByKey });
  // #xc7p3q9 (R7) — the set of head refs the blind context shows OPEN, so a carrier cannot enter `ready` while a
  // sibling ref named in its manifest is still an open, not-landing PR (the impl-open couple-level invariant).
  const openHeadRefs = new Set();
  if (ctx.prsByRepo instanceof Map) for (const prs of ctx.prsByRepo.values()) for (const p of (Array.isArray(prs) ? prs : [])) { if (p && p.headRefName) openHeadRefs.add(p.headRefName); }
  joinImplToCouples(vs, { carrierHealth, truncated: !!ctx.truncated, contextComplete: contextProvesAbsence(ctx), openHeadRefs });
  // #3004 — `coupleIncomplete` is FORWARDED here, never DERIVED here, and that is deliberate: do NOT "helpfully"
  // move the derivation into this function. `joinImplToCouples` above has just stamped `coupleDefer:'impl-open'`
  // on every carrier the same predicate would flag, and such a carrier lands in `deferred`, never `ready` — so it
  // never merges and its item never enters `landedThisPass`. A set derived HERE is therefore DISJOINT from
  // `landedThisPass` by construction and can never change an answer: the tests would pass (they hand-seed the set)
  // while production behaviour stayed byte-identical. The live derivation belongs in the CASCADE, against refs
  // that ACTUALLY merged — see `deriveCoupleIncomplete`. The disjointness/reachability test pins this.
  const plan = planLabelDrain(vs, { landedThisPass, provenOnMain, coupleIncomplete, extraOpenItems: ctx.openItems, ...contextProofFields(ctx), strictAbsentHashDependencies, isWeRepo: isLocalRepo, overlapContext, overlapSkips, overlapLocalSlug: localSlug, readyOrder });
  return { prsByRepo, verdicts: vs, carrierHealth, plan };
}

/**
 * #xc7p3q9 (Fix 3) — is a pass IDLE for the purpose of `--max-idle` / `--until-batches-idle`, given its
 * deferrals? A deferral `blocked SOLELY on a review-HELD carrier` (`heldCoupleOnly`, stamped by `planLabelDrain`)
 * is not real progress-in-waiting — a human hold will not clear by polling — so a pass whose EVERY deferral is
 * such a held-couple defer counts as idle. A degraded/truncated fail-closed defer does NOT count (it may clear on
 * a re-fetch, so keep polling). Pure. Empty `deferred` is handled by the caller's own `=== 0` short-circuit.
 * @param {Array<{heldCoupleOnly?:boolean}>} deferred
 * @returns {boolean}
 */
export function deferralsAllHeldCouple(deferred) {
  const list = Array.isArray(deferred) ? deferred : [];
  return list.length > 0 && list.every((d) => d && d.heldCoupleOnly === true);
}

/**
 * #xc7p3q9 (R4 structural / Fix 3) — is a `--watch` pass IDLE for `--max-idle`? Extracted OUT of the inline runCli
 * expression so a revert of the held-couple allowance breaks a test (mutation 5). Idle = nothing merged, no tip
 * rebuilt, and EITHER nothing deferred OR every deferral is a human-held couple (won't clear by polling). Pure.
 */
export function isPassIdle({ merged = 0, pendingRebased = 0, deferred = [] } = {}) {
  const d = Array.isArray(deferred) ? deferred : [];
  return merged === 0 && pendingRebased === 0 && (d.length === 0 || deferralsAllHeldCouple(d));
}

/**
 * #xc7p3q9 (R4 structural / B5) — is the `--until-batches-idle` CONFIRM sweep settled (safe to STOP)? Extracted
 * OUT of the inline runCli expression so a revert of the held-couple allowance breaks a test (mutation 6). Settled
 * = nothing merged, no tip rebuilt, and the queue is empty OR blocked SOLELY on a human-held couple (on both the
 * `considered` and the `deferred` reading). Pure.
 */
export function isConfirmSweepSettled({ merged = 0, pendingRebased = 0, considered = 0, deferred = [] } = {}) {
  const d = Array.isArray(deferred) ? deferred : [];
  return merged === 0 && pendingRebased === 0
    && (considered === 0 || deferralsAllHeldCouple(d))
    && (d.length === 0 || deferralsAllHeldCouple(d));
}

/**
 * Order a set of merge candidates for ONE cascade pass, honouring cross-item `blockedBy` (#2188) AND the
 * overlap-stacking proof-of-land gate (#2387 F5 / #2393). Pure.
 * This is the drain↔/merge convergence: the `ready-to-merge` label bounds the set, and each PR's
 * `.lane-manifest.json` (read off its head ref) supplies its backlog `item` + `blockedBy` + `stackParents`. A
 * PR is READY this pass only if BOTH gates pass:
 *   - `blockedBy` (the hard semantic edge): none of its `blockedBy` items is still OPEN in the candidate set —
 *     an unlanded blocker (a not-yet-merged sibling or a red/skip PR) defers its dependents.
 *   - `stackParents` (the overlap-stack edge, #2393): every stackParent is PROVEN LANDED — either landed
 *     THIS drain run (the caller's in-memory `landedThisPass` set, keyed on the WE-carrier merge) OR
 *     `bornAs`-proven on `origin/main` (the caller's `provenOnMain` set, from `landedNumberFor`). This is a
 *     POSITIVE, identity-based proof: absence from the candidate set is NEVER read as "landed" (that is the
 *     stowaway F5 forbids — salvaging a descendant past an unlanded parent silently drags the parent's
 *     unreviewed code onto main under the child's number). A stackParent still OPEN in the candidate set, or a
 *     provisional hash with no proof, DEFERS the descendant.
 * Orphan PRs (no manifest → item null, blockedBy [], stackParents []) are always ready, so this degrades to
 * the legacy unordered sweep when nothing carries a manifest.
 *
 * #3004 — NEGATIVE COUNTER-EVIDENCE (`coupleIncomplete`). Both positive proofs above are keyed on the WE-CARRIER
 * merge, but a couple is impl-first/WE-last ACROSS repos, so a blocker's WE half can land while its impl half is
 * still open (its `gh pr merge` threw mid-cascade and flipped to `skip`; the in-cascade `replan` re-runs this
 * function WITHOUT the couple join, so the carrier landed anyway). In that window `landedThisPass` says "landed"
 * about half a couple. `coupleIncomplete` is the caller's set of item ids whose couple is NOT whole, and it
 * SUBTRACTS from both predicates: `provenLanded` and `stackProven`'s proof (1). The shape of the module is
 * preserved — an edge still clears only on POSITIVE proof, never on absence — and the subtraction can only ADD a
 * defer, never remove one, so an empty/absent set is a byte-exact no-op on #999's liveness fix.
 * The set is DERIVED IN THE CASCADE ({@link deriveCoupleIncomplete}), never at plan time: see that function for
 * why a plan-time derivation is provably disjoint from `landedThisPass` and therefore inert.
 *
 * #3004 residual — the `provenOnMain` ARM IS NOT COVERED (documented so a later reader does not repeat an earlier,
 * WRONG claim that it is unrecoverable). A carrier `bornAs`-proven on `main` from a PRIOR session has no live
 * verdict this pass, so nothing in memory names its couple's refs. That record is NOT lost: #2411 moved the
 * manifest into the PR BODY and `readPrManifest` reads the body FIRST, so a merged carrier's `manifestRefs` are
 * perfectly readable via `gh pr view <num> --json body`, indefinitely. What is missing is the JOIN KEY — getting
 * from a `bornAs` hash on `main` to that PR number costs a merged-PR search per proven item, per pass, on the hot
 * path, for a strictly rarer window than the one #3004 closes. So the carve-out is a COST call, not an
 * impossibility, and closing it is its own item that should start from "search merged PRs for the carrier and
 * read its body manifest".
 *
 * @param {Array<{num:number, item:(number|string|null), blockedBy:Array<number|string>, stackParents?:Array<number|string>, decision:'merge'|'skip'}>} candidates
 * #xc7p3q9 (R1) — the PLAN-WIDE fail-closed invariant: when `contextComplete === false`, a manifest-less verdict
 * from a NON-WE repo (`!isWeRepo(repo)`) MIGHT be a coupled impl whose carrier we could not read, so it must never
 * appear in `ready` — it defers, whether or not a couple-join stamped `coupleDefer`. This catches the un-joined
 * orphan the per-carrier gate structurally misses (an unreadable/unlisted carrier has no `manifestRefs` to key a
 * join on). #xc7p3q9 (R2) — a verdict's `waitOn` is NEVER allowed to name its OWN item (a self-referential wait is
 * structurally unsatisfiable — the livelock); such an edge is stripped.
 * `strictAbsentHashDependencies` (fast drain `--only` only; default off) — on incomplete context, a HASH `blockedBy`
 * absent from the open set defers until positively proven; numerics and full passes keep the absence rule.
 * @param {{landedThisPass?:Set, provenOnMain?:Set, coupleIncomplete?:Set, extraOpenItems?:Iterable<number|string>, contextComplete?:boolean, malformedRepos?:(Set<string|null>|null), strictAbsentHashDependencies?:boolean, isWeRepo?:function, overlapContext?:(Map|null), overlapSkips?:(Map|null), overlapLocalSlug?:(string|null)}} [proof]  the proof bag: positive proof-of-land sets plus (#3004) the NEGATIVE `coupleIncomplete` counter-evidence set (all `asItemId`-keyed). `overlapContext` (#4308) is `null` (every caller/test before #4308, unchanged behaviour) or a PRECOMPUTED `Map<string,{yieldTo,repo,files,untilMs,windowMinutes}>` keyed by `we:scripts/conveyor/land-overlap-yield.mjs#overlapRowKey` (`` `${repo||''}#${num}` `` — never a bare PR number, which collides across repos) — the caller's IO layer (`computeOverlapContext`) builds it fresh every planning pass (#4308 Window "read fresh at the start of every planning pass"); this function only ever CONSUMES it, never fetches it. `overlapLocalSlug` MUST be the same `localSlug` the caller's `buildOverlapRows` normalized every row's `repo` with (2026-09-29 review finding) — a candidate's own `c.repo` can be `null` for the local repo while the Map's keys were built against the normalized slug; omitting this reintroduces the exact key mismatch that silently disabled the feature for every local-repo candidate.
 * @returns {{ready:Array, deferred:Array<{num,item,waitOn:Array<number|string>}>, staleLandedOpenItems:Array<number|string>}}  ready is ordered (item asc, then PR#); staleLandedOpenItems = items proven landed yet still named by an open PR (#999/xq985wu F2 stale-PR diagnostic).
 */
export function planLabelDrain(candidates, { landedThisPass = new Set(), provenOnMain = new Set(), coupleIncomplete = new Set(), extraOpenItems = null, contextComplete = true, malformedRepos = null, strictAbsentHashDependencies = false, isWeRepo = () => false, overlapContext = null, overlapSkips = null, overlapLocalSlug = null, readyOrder = null } = {}) {
  const list = Array.isArray(candidates) ? candidates : [];
  // card 8036 R2 — ONE absence predicate for every consumer below. A malformed manifest keeps `contextComplete`
  // true (so it holds only its own PR), but it still HIDES what that PR carries: its item, its couple refs. So an
  // ABSENT item or carrier is unproven whenever the context is incomplete OR any manifest was unreadable JSON.
  const malformedSet = malformedRepos instanceof Set ? malformedRepos : new Set();
  const absenceUnproven = contextComplete !== true || malformedSet.size > 0;
  // Every candidate still in play keeps its item "open" — a red/skip blocker must still defer its dependents,
  // so the open set is ALL candidate items, not just the mergeable ones. (A merged item is removed by the
  // caller between passes, which is what frees the dependent.)
  //
  // #2388 — `asItemId` (not `Number`) so a hash-keyed item (JIT numbering, #2288) stays its own distinct
  // string in the Set. A bare `Number("x5lail9")` is `NaN`, and `Set` uses SameValueZero equality where
  // `NaN === NaN` — so EVERY hash item would collapse into ONE indistinguishable "open" entry, and below,
  // EVERY hash `blockedBy` edge would spuriously resolve `openItems.has(NaN)` → true against ANY other open
  // hash item, not just its actual blocker (defers/frees the wrong item).
  const openItems = new Set(list.map((c) => c.item).filter((x) => x != null).map(asItemId));
  // #2683 — `extraOpenItems` unions in the items of open PRs OUTSIDE the candidate `list`. This is what makes a
  // `--only=<pr>` FAST DRAIN (whose candidate list is NARROWED to the single target PR) order IDENTICALLY to the
  // full sweep: without it the target's `blockedBy`/`stackParents` edges pointing at a still-open SIBLING PR
  // would resolve against an `openItems` that only knows the target's own item → the edge reads as "landed" and
  // the target lands EARLY (AC1). Feeding the full open-PR item set (from the pass's `collectOpenPrContext`) in
  // here defers the target whenever a blocker is still open — never lands it ahead of its dependency. A superset
  // is safe: it can only ADD a defer, never drop one (the safe direction). Empty/absent on the full sweep, where
  // the candidate list already IS the full set.
  if (extraOpenItems) for (const it of extraOpenItems) { if (it != null) openItems.add(asItemId(it)); }
  // #2393 — is a `stackParent` PROVEN LANDED? POSITIVE proof by identity (F5), NEVER ref-absence:
  //   1. landed THIS run  — the caller adds the item on its WE-carrier merge (aligned with `bornAs`, which is
  //      stamped only at the WE land, so a green impl PR of a red couple never counts its parent "landed").
  //   2. still an OPEN candidate — NOT landed yet → defer (the ordinary in-pass sequencing: it frees the
  //      descendant only once it actually merges and leaves the set next pass, exactly like a blockedBy edge).
  //   3. `bornAs`-proven on main — landed in a PRIOR session (the caller's `provenOnMain`, from `landedNumberFor`).
  //   4. a NUMERIC NNN not in the candidate set — a number only exists post-land (JIT numbering, #2288), so an
  //      already-numbered parent absent from this pass is landed.
  //   5. otherwise (a provisional hash, no proof, not a candidate) — NOT proven → defer. This is the stowaway
  //      guard: a descendant is never salvaged past a parent whose land we cannot positively prove.
  //
  // #3004 — proof (1) carries the SAME half-couple hole as `provenLanded` below, and here it guards the STRONGER
  // invariant: landing a descendant past a parent whose impl half never landed drags half a parent onto `main`
  // under the CHILD's number (the #2393 stowaway, at the couple level). So (1) makes the same subtraction, and it
  // SHORT-CIRCUITS to `false` — counter-evidence about a half-landed couple must not be undone by falling through
  // to the weaker arms (3)/(4). Proof (3) `provenOnMain` is not separately derivable (see the docblock residual).
  const stackProven = (sp) => {
    const id = asItemId(sp);
    if (landedThisPass.has(id)) return !coupleIncomplete.has(id);   // (1) — landed this run, unless its couple is provably NOT whole (#3004)
    if (openItems.has(id)) return false;       // (2)
    if (provenOnMain.has(id)) return true;     // (3)
    return typeof id === 'number' && Number.isFinite(id); // (4); a hash → false (5)
  };
  // #999/xq985wu LIVENESS FIX — an item is a LIVE blocker only if it is open AND not proven landed. This mirrors
  // `stackProven`'s landedThisPass-BEFORE-openItems precedence on the `blockedBy` path, which it lacked: the
  // frozen `extraOpenItems` superset is snapshotted BEFORE any merge and never updated, so without this a blocker
  // that landed THIS pass (`landedThisPass`, added on its WE-carrier merge) or in a PRIOR session (`provenOnMain`,
  // `bornAs`-proven on main) stays in `openItems` and defers its dependent forever — a chain lands one link per
  // pass (F1), and a stale/abandoned/impl-half PR still naming a LANDED item defers dependents permanently (F2).
  // POSITIVE proof only (never absence): the edge clears solely on landedThisPass OR provenOnMain, matching the
  // stowaway guard — an open blocker with no proof still defers.
  // #3004 — MINUS the negative counter-evidence. Positive proof is keyed on the WE-CARRIER merge, which proves
  // only half of a cross-repo couple; `coupleIncomplete` names the items whose OTHER half is still open, and it
  // overrides the positive read. Still never absence-based: an id absent from BOTH sets is unchanged, so an empty
  // `coupleIncomplete` leaves #999's liveness fix byte-identical.
  const provenLanded = (id) => (landedThisPass.has(id) || provenOnMain.has(id)) && !coupleIncomplete.has(id);
  const ready = [];
  const deferred = [];
  // #999/xq985wu F2 diagnostic — items proven landed yet STILL named by an open PR (present in `openItems`). The
  // fix clears their `blockedBy`/`stackParents` edges, but the open PR naming a landed item is a STALE-PR smell
  // worth surfacing so a real "blocker genuinely unlanded" defer is distinguishable from it. Collected here (the
  // one place with both sets in scope) and returned for the caller to name the holding PR.
  const staleLandedOpenItems = [...openItems].filter((id) => provenLanded(id));
  for (const c of list) {
    const skipEntries = overlapSkips instanceof Map ? overlapSkips.get(overlapRowKey({ repo: c.repo || overlapLocalSlug, number: c.num })) : null;
    const skipInfo = skipEntries?.length ? { overlapYieldSkipped: skipEntries.map((entry) => entry.token) } : {};
    if (c.requiredCheckReadError) {
      deferred.push({ num: c.num, repo: c.repo, item: c.item, headSha: c.headSha ?? null,
        waitOn: ['required-check-read'], reason: c.requiredCheckReadError, ...skipInfo });
      continue;
    }
    // Fast drain only: failed/truncated context cannot establish that an absent HASH blocker has landed. A numeric
    // id exists only post-land (arm (4) above), and no caller proves numerics, so those keep clearing by absence.
    // A malformed id coerces to NaN in `asItemId`; only a real positive NNN may clear by absence.
    const absentUnproven = (b) => strictAbsentHashDependencies === true && absenceUnproven && !(Number.isInteger(b) && b > 0);
    const blockWait = (Array.isArray(c.blockedBy) ? c.blockedBy : []).map(asItemId).filter((b) => (openItems.has(b) || absentUnproven(b)) && !provenLanded(b));
    const stackWait = (Array.isArray(c.stackParents) ? c.stackParents : []).map(asItemId).filter((sp) => !stackProven(sp));
    if (c.decision !== 'merge') {
      // Incomplete live checks can skip a refreshed round target before ordering.
      // Only that operative hold retains dependency waits. Other skips keep their
      // own reason and must not turn idle watch/confirm passes into dependency waits.
      const waitOn = [...new Set([...blockWait, ...stackWait])].filter(w => c.item == null || String(w) !== String(c.item));
      if (c.checkEvidenceIncomplete === true && waitOn.length) deferred.push({ num: c.num, item: c.item, waitOn, ...skipInfo, headSha: c.headSha ?? null });
      continue; // @merge-gate-exempt skipped PRs never enter the merge cascade
    }
    // #xc7p3q9 — the COUPLE gate: a manifest-less impl PR joined to a WE couple defers with its carrier
    // when `joinImplToCouples` stamped `coupleDefer` — a carrier that is OPEN-AND-HELD, unnameable, degraded, or
    // in a truncated listing (all knowable from the label/only-blind context, NEVER from the narrowed `list`).
    // This reads the PRECOMPUTED boolean; it does NOT re-derive the carrier's landing status from `list` (the
    // Fix-1 hole: `--only`/`--repos` narrows `list` to the impl half, so a carrier-in-`list` test defers a
    // perfectly healthy open carrier's impl forever). A carrier merely DEFERRED on its OWN edges keeps the impl
    // bound via the inherited blockedBy/stackParents above — this gate only adds the carrier-NOT-LANDING case.
    const coupleDeferred = c.coupleDefer === true;
    // #xc7p3q9 (R2) — the couple-wait token references the CARRIER PR distinctly (never the impl's own — often
    // INHERITED — item), so the self-wait strip below cannot erase a genuine couple defer while it still removes a
    // literal self-referential edge.
    const coupleWait = coupleDeferred ? [`couple-carrier:${c.coupleCarrier?.num ?? c.coupleCarrier?.item ?? 'unknown'}`] : [];
    // #4308 — the land-time overlap-yield wait: `overlapContext` is a precomputed Map (see this function's own
    // docblock) keyed `` `${repo||''}#${num}` `` (never a bare `c.num` — cross-repo PR-number collision). A miss
    // (the common case: not enabled, no candidates overlap, or this one lost the trial pass) is simply no wait.
    const overlapEntry = overlapContext instanceof Map ? overlapContext.get(overlapRowKey({ repo: c.repo || overlapLocalSlug, number: c.num })) : null;
    const overlapWait = overlapEntry ? [`overlap-yield:#${overlapEntry.yieldTo}`] : [];
    // #xc7p3q9 (R1) — PLAN-WIDE fail-closed backstop: in an INCOMPLETE context a manifest-less verdict from a
    // NON-WE repo MIGHT be a coupled impl whose carrier we could not read → it must never enter `ready`, whether or
    // not a join stamped `coupleDefer`. Catches the un-joined orphan the per-carrier gate structurally misses.
    // card 8036 / R907 — a malformed manifest ANYWHERE hides a possible carrier's couple links, which may name an
    // impl half in ANY repo, its own included (validateManifest does not forbid two refs in one repo). So the blanket
    // deferral of manifest-less non-WE PRs stays exactly as on main, keyed on the shared `absenceUnproven`; no
    // per-repo carve-out (card xvnrvsv is closed by this). The reasons are additive, so the malformed PR itself
    // always also says `malformed-manifest` — the per-PR, operator-readable diagnostic card 8036 adds.
    // The R825 residual (a malformed COUPLED CARRIER no longer holding its manifest-less impl half) is therefore
    // CLOSED, not owed: pinned end to end in merge-ai-prs-couple-join-and-drain-verdicts.test.mjs by
    // 'card xvnrvsv — a manifest-less impl half in the SAME repo as a malformed-manifest carrier is held (end to end)'
    // and 'R907 item 3 — a CROSS-repo impl half without its (malformed, unreadable) carrier is still deferred (end to end)'.
    const blindImplDefer = absenceUnproven && c.hasManifest !== true && !isWeRepo(c.repo);
    const blindWait = [...(blindImplDefer ? ['incomplete-context'] : []), ...(c.readMalformed === true ? ['malformed-manifest'] : [])];
    // #xc7p3q9 (R2) — a verdict may NEVER waitOn its OWN item (a self-referential wait is structurally
    // unsatisfiable — the livelock). Strip any edge naming this verdict's own item.
    const waitOn = [...new Set([...blockWait, ...stackWait, ...coupleWait, ...blindWait, ...overlapWait])].filter((w) => c.item == null || String(w) !== String(c.item));
    if (waitOn.length === 0) ready.push(skipEntries?.length ? { ...c, ...skipInfo } : c);
    else {
      // #xc7p3q9 (Fix 3) — a defer whose ONLY cause is a review-HELD carrier is flagged `heldCoupleOnly`
      // so idle accounting can treat such a pass as idle (a human hold will not clear by polling). A defer that
      // ALSO waits on a real blockedBy/stackParents edge, or that fails closed on degraded/truncated/incomplete
      // (which MAY clear on a re-fetch), is NOT flagged — the watch keeps polling. #4308 — an overlap-yield wait
      // is DELIBERATELY never folded into this flag: polling clears it too (Y lands, or X's own budget runs
      // out), so it stays an ordinary active deferral, never idle (#4308 "Idle accounting").
      // #4308 review finding (2026-09-29) — `overlapWait.length === 0` ADDED: without it, a defer with BOTH a
      // held-couple cause AND a live, pollable overlap-yield cause still read `heldCoupleOnly:true` (the other
      // three arms said nothing about it), so `deferralsAllHeldCouple`/`isPassIdle` would misclassify a pass
      // that COULD still clear by polling (Y lands, or X's own budget runs out) as idle. heldCoupleOnly must mean
      // "held ONLY by the couple", not merely "held by the couple among other things".
      const heldCoupleOnly = blockWait.length === 0 && stackWait.length === 0 && blindWait.length === 0 && overlapWait.length === 0 && coupleDeferred && (c.coupleDeferReason === 'held' || c.coupleHumanTerminal === true);
      deferred.push({
        num: c.num, item: c.item, waitOn, ...skipInfo, ...(heldCoupleOnly ? { heldCoupleOnly: true } : {}),
        ...(overlapEntry ? { overlapYield: { pr: overlapEntry.yieldTo, repo: c.repo ?? null, files: overlapEntry.files, untilMs: overlapEntry.untilMs, windowMinutes: overlapEntry.windowMinutes } } : {}),
        headSha: c.headSha ?? null,
      });
    }
  }
  // Numeric items (landed NNNs) sort by number ascending, as before. A hash item has no numeric order yet
  // (JIT numbering assigns the real NNN only at land, #2288) so it sorts after every numbered item; ties
  // (incl. between distinct hashes) break on PR # — never on the item id itself, so two different hashes
  // never collide into one NaN-comparator bucket the way `Number(hash) - Number(hash)` (NaN) used to.
  // A hash item's relative order vs. ANOTHER item it is `blockedBy` is already governed by that edge, not
  // this comparator: two mutually-dependent items can never BOTH be `ready` in the same pass (the dependent's
  // blocker is still `openItems` until the caller's outer cascade merges it and recomputes the next pass) —
  // so within one `ready` array there is no live blockedBy/stackParents edge left to order by; the topology
  // is instead realized ACROSS passes by the caller re-invoking this function after each merge.
  const rank = (item) => {
    if (item == null) return Infinity;
    const id = asItemId(item);
    return typeof id === 'string' ? Infinity : id;
  };
  ready.sort((a, b) => (rank(a.item) - rank(b.item)) || (a.num - b.num));
  // Drain order (operator ruling 2026-10-10): with a `readyOrder` context the ready set is re-ordered by
  // {@link orderReadyCandidates} (delivery-priority class when enforced, then oldest ready-label time, then PR #).
  // Absent (every caller/test before it), the legacy order above stands unchanged.
  if (readyOrder) {
    const r = orderReadyCandidates(ready, readyOrder);
    return { ready: r.ordered, deferred, staleLandedOpenItems, readyOrder: r.reasons };
  }
  return { ready, deferred, staleLandedOpenItems };
}

/** Drain order (operator ruling 2026-10-10 ~22:15 ET) — the values of the `drain.order` setting. */
export const DRAIN_ORDERS = Object.freeze(['ready-age', 'card-number']);
const DRAIN_ORDER_STANDARD = Object.freeze({ order: 'ready-age', priorityMode: 'shadow' });
/** `priority:*` PR labels → the shared rule's operator overrides (honoured only when the operator set the label). */
export const DRAIN_PRIORITY_OVERRIDE_LABELS = Object.freeze({ 'priority:urgent': 'urgent', 'priority:now': 'now', 'priority:low': 'low' });

/**
 * PURE. Resolve the drain's own order settings through the shared policy cascade (standard → platform → tool → env):
 * `drain.order` (`ready-age` | `card-number`, env `WE_DRAIN_ORDER`) and `drain.priorityMode` (`off` | `shadow` |
 * `enforce`, env `WE_DRAIN_PRIORITY_MODE`). An invalid value is ignored (the lower layer stands).
 * @returns {{order:string, orderSource:string, priorityMode:string, priorityModeSource:string, invalid:string[]}}
 */
export function resolveDrainOrderSettings({ tool, platform = null, env = process.env } = {}) {
  const r = resolveCascade({
    standard: DRAIN_ORDER_STANDARD, platform, tool,
    envValues: { order: env?.WE_DRAIN_ORDER || undefined, priorityMode: env?.WE_DRAIN_PRIORITY_MODE || undefined },
    valid: { order: (v) => DRAIN_ORDERS.includes(v), priorityMode: (v) => PRIORITY_MODES.includes(v) },
  });
  return { order: r.value.order, orderSource: r.sources.order, priorityMode: r.value.priorityMode, priorityModeSource: r.sources.priorityMode, invalid: r.invalid };
}

/**
 * PURE. Plain delivery-priority facts for one ready drain candidate (the forge reads are the caller's).
 * @param {object} c  a drain verdict
 * @param {{readyAtMs?:number|null, changesCode?:boolean, stackedDependents?:number, override?:{value:string, byOperator:boolean}|null,
 *   mainFix?:{repo?:string, pr:number, prs?:number[]}|null, repoKey?:string}} o
 */
export function drainPriorityFacts(c, { readyAtMs = null, changesCode, stackedDependents = 0, override = null, mainFix = null, repoKey = 'we' } = {}) {
  const fixPrs = mainFix ? new Set([mainFix.pr, ...(Array.isArray(mainFix.prs) ? mainFix.prs : [])].map(Number)) : null;
  return {
    incident: fixPrs ? { open: true, owner: fixPrs.has(Number(c?.num)) && (mainFix.repo ?? 'we') === repoKey } : { open: false },
    stackedDependents: Number(stackedDependents) || 0,
    ...(typeof changesCode === 'boolean' ? { changesCode } : {}),
    ...(override ? { override } : {}),
    ...(Number.isFinite(readyAtMs) ? { waitingSince: readyAtMs } : {}),
  };
}

const ET_CLOCK = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/**
 * PURE (the IO arrives through `infoOf`). Order the ready set: `card-number` = the legacy order (card NNN, a hash or
 * no card last, then PR #); `ready-age` = delivery-priority class first when `priority.mode === 'enforce'` (shadow
 * only reports it), then the ready-label time (oldest first; unknown last), then PR #. Stable; the input is untouched.
 * The optional `prioritize` applies the merge-queue class before reasons are built, and blockedBy/stack order is
 * realized across passes, as before.
 * @param {Array} ready
 * @param {{order:string, priority:object, now:number, infoOf:(c:object)=>({readyAtMs:number|null, facts:object})}} ctx
 * @returns {{ordered:Array, reasons:Array<{num:number, repo:(string|null), class:string, readyAtMs:(number|null), reason:string}>}}
 */
export function orderReadyCandidates(ready, { order = 'ready-age', priority, now = Date.now(), infoOf = () => ({ readyAtMs: null, facts: {} }), stuckUnknownMarks = new Map(), prioritize = rows => rows } = {}) {
  const list = Array.isArray(ready) ? ready : [];
  const settings = resolvePrioritySettings(priority);
  const infos = list.map((c) => { try { return infoOf(c) ?? {}; } catch { return {}; } });
  const ranked = rankByDeliveryPriority(list.map((c, i) => ({ id: i, facts: infos[i].facts ?? {} })), settings, now);
  const prio = new Map(ranked.map((r) => [r.id, r]));
  const rows = list.map((c, i) => ({ c, i, readyAtMs: Number.isFinite(infos[i].readyAtMs) ? infos[i].readyAtMs : null, p: prio.get(i) }));
  const enforce = order === 'ready-age' && settings.mode === 'enforce';
  const cls = (r) => PRIORITY_CLASSES.indexOf(r.p.class);
  const age = (r) => (r.readyAtMs == null ? Infinity : r.readyAtMs);
  if (order === 'ready-age') rows.sort((a, b) => (enforce ? cls(a) - cls(b) : 0) || (age(a) - age(b)) || (a.c.num - b.c.num) || (a.i - b.i));
  const byCandidate = new Map(rows.map(r => [r.c, r]));
  const ordered = prioritize(orderStuckUnknownFirst(rows.map(r => r.c), stuckUnknownMarks, {
    priorityOf: c => enforce ? cls(byCandidate.get(c)) : 0,
  }));
  const reasons = ordered.map(c => {
    const r = byCandidate.get(c);
    const when = r.readyAtMs == null ? 'ready time unknown'
      : `ready ${ET_CLOCK.format(new Date(r.readyAtMs))} ET, waited ${Math.max(0, Math.floor((now - r.readyAtMs) / 60_000))} min`;
    const why = r.p.reasons.join('; ');
    const head = order === 'card-number' ? `card ${r.c.item ?? 'none'} · ${r.p.class}` : (enforce ? `${r.p.class} (${why})` : r.p.class);
    const recovery = stuckUnknownMarks.has(`${c.repo}#${c.num}`) ? ' · persistent UNKNOWN recovery priority' : '';
    return { num: r.c.num, repo: r.c.repo ?? null, class: r.p.class, readyAtMs: r.readyAtMs, reason: (enforce ? `${head} · ${when}` : `${head} · ${when} · ${why}`) + recovery };
  });
  return { ordered, reasons };
}

/** PURE. The pass's order log: a header line, then one line per ready PR with its reason. */
export function formatDrainOrderLines(reasons, { order, orderSource, priorityMode, priorityModeSource } = {}) {
  const list = Array.isArray(reasons) ? reasons : [];
  const head = `  ↕ drain-order: ${order} (${orderSource}) · priority ${priorityMode} (${priorityModeSource}) · ${list.length} ready${priorityMode === 'enforce' && order === 'ready-age' ? '' : ' · class logged only'}`;
  return [head, ...list.map((r, i) => `    ${i + 1}. ${r.repo ? `${r.repo}` : ''}#${r.num} ${r.reason}`)];
}

/** #999/xq985wu F3 — the per-repo open-PR listing cap `collectOpenPrContext` uses. Since #xq985wu that listing
 *  is the SOLE cross-item ordering source on a full sweep, so a SILENTLY truncated page (gh lists newest-first)
 *  drops the OLDEST open PRs — exactly the long-lived HELD blockers this change exists to keep visible — and a
 *  dependent then reads the missing edge as landed and merges EARLY (the hazard #xq985wu closes, reappearing
 *  under load). Raised substantially off the old silent 100 to push the truncation point well past any realistic
 *  open-PR count, but raising alone does NOT retire the class: `isDegradedOpenPrListing` still flags a full page
 *  as a DEGRADED read so the ordering decision is never silently trusted on a truncated listing (truncation is
 *  the UNSAFE direction). */
// Defined in `./lib/no-search-backed-pr-list.mjs` (shared with the other client-side label-filter listings,
// #no-label-search) and re-exported here for existing importers. A degraded listing must not be trusted as the
// authoritative open set for the early-land decision.
export { OPEN_PR_LIST_LIMIT, isDegradedOpenPrListing };
/** #gh-graphql-budget — the context listing's `--json` (the shared snapshot serves it; the direct fallback asks for
 *  exactly the same). `body` rides it so a PR's lane manifest is read off the listing, never a per-PR re-read.
 *  #4308 — `baseRefName`/`isDraft`/`files` ADDED (all three already valid `SNAPSHOT_FIELDS` entries, so a shared
 *  snapshot already fetched with them for some OTHER caller serves this for free): this UNFILTERED-by-label
 *  listing is the overlap-yield planner's ONLY source for a same-based/non-draft/changed-file read on an open PR
 *  that is NOT itself `ready-to-merge` (a label-scoped candidate listing never sees it at all — #4308 Data). The
 *  measured cost of widening it is exactly Task 5's "warm and cold caches" number (this PR's own body). */
export const CONTEXT_LIST_FIELDS = 'number,title,body,labels,statusCheckRollup,headRefName,headRefOid,baseRefName,baseRefOid,isDraft,files';

/** #4108 (converge round 2) — the candidate listing's OWN fields, unwidened. Used verbatim when RECONCILE is
 *  off (a bare `/merge`/`/finish`/`/pr` sweep — no repo's context is ever collected that pass, #xc7p3q9 B3), so
 *  that path never pays {@link SWEEP_LIST_FIELDS}' extra connection fields (`files` prices a GraphQL page) for a
 *  widening it has no reuse to spend it on. */
const CANDIDATE_ONLY_FIELDS = 'number,title,body,headRefName,headRefOid,baseRefName,baseRefOid,mergeable,mergeStateStatus,statusCheckRollup,reviewDecision,labels';

/** #4108 — {@link CANDIDATE_ONLY_FIELDS} (the certification inputs {@link CONTEXT_LIST_FIELDS} doesn't need)
 *  UNION'd with {@link CONTEXT_LIST_FIELDS}. `sweepOnce`'s per-repo candidate listing (`listOne`) requests this
 *  widened set, ONLY while RECONCILE is on, so its ALREADY-LIVE row for a repo can be reused as that repo's
 *  open-PR CONTEXT row too — one `gh pr list` per repo per pass instead of two sequential round-trips for the
 *  identical open-PR set (the double-listing this constant exists to close). Order-independent; the extra
 *  fields a caller doesn't read are inert to `narrowPrsByRepo`/`classifyPr`. */
export const SWEEP_LIST_FIELDS = [...new Set([
  ...CANDIDATE_ONLY_FIELDS.split(','),
  ...CONTEXT_LIST_FIELDS.split(','),
])].join(',');

/** #4108 (converge round 1) — `gh pr list --base <branch>` matches a PR's base branch name EXACTLY (no glob/
 *  prefix); applied here CLIENT-SIDE, mirroring the client-side `--label` conversion (#no-label-search), so the
 *  RAW fetch behind it stays base-UNFILTERED and safe to reuse for the base-blind open-PR context. Pure. A
 *  falsy `base` filters nothing. */
export function filterOpenPrsByBase(rows, base) {
  if (!Array.isArray(rows)) return [];
  return base ? rows.filter((r) => r && r.baseRefName === base) : rows;
}

/** Bound a `--watch --interval=N` poll count. `--max-idle=N` (optional) exits after N consecutive idle passes
 *  (a pass that merged nothing AND has nothing deferred waiting); omitted → unbounded (until Ctrl-C). Pure.
 *  #2330 — `--until-batches-idle` adds a BATCH-AWARE exit (a drain launched to land a batch self-terminates
 *  once that batch is fully delivered): it reads the active-progress feed and exits only when no
 *  `kind:batch status:running` run remains AND the ready-to-merge queue is empty AND nothing is deferred —
 *  debounced over `--batch-idle-debounce` (default 2) consecutive passes. Unlike `--max-idle` this is SAFE for
 *  a live batch (items take minutes, so the watch goes idle *between* PRs — `--max-idle` would exit mid-batch). */
export function parseWatchOpts({ watch, interval, maxIdle, untilBatchesIdle, batchIdleDebounce } = {}) {
  const on = !!watch;
  const iv = Number.isFinite(Number(interval)) && Number(interval) > 0 ? Number(interval) : 30;
  const mi = Number.isFinite(Number(maxIdle)) && Number(maxIdle) >= 0 ? Number(maxIdle) : null;
  const untilBatches = !!untilBatchesIdle;
  const debounce = Number.isFinite(Number(batchIdleDebounce)) && Number(batchIdleDebounce) >= 1 ? Number(batchIdleDebounce) : 2;
  return { watch: on, intervalSec: iv, maxIdle: mi, untilBatchesIdle: untilBatches, batchIdleDebounce: debounce };
}

/** #2449 — route a run through the WHOLE-PROCESS drain lease (#2391), now ALWAYS-ON for full/label sweeps and
 *  watches (closes #2424's opt-in gap and ratifies #2443's "hold by default"): at most ONE full drain runs on
 *  the machine regardless of who launched it — a resident daemon, push-at-close, or an interactive `/drain`.
 *  Pure ROUTING only — the atomic acquire itself can still lose a race (the caller treats a failed acquire as
 *  `noop`). Actions:
 *    • `bypass`      — run WITHOUT the lease: a `--dry-run` (merges nothing, must never be blocked by a
 *      resident drain), a `--only=<pr>` single-PR fast drain (scoped; the numbering mutex already serializes
 *      the land — this is what keeps `/pr`/`/finish` instant next to a resident daemon), or the explicit
 *      `--no-drain-lease` escape hatch.
 *    • `under-lease` — the caller declared it runs UNDER a live holder (`--under-lease=<owner>`, a resident
 *      daemon's child pass): run without acquiring; the parent owns the lease + heartbeat.
 *    • `noop`        — a LIVE lease is held by someone else, or the declared under-lease holder is gone (a
 *      daemon that died between spawn and child start — fail SAFE, the queue rides the next drain): exit 0
 *      surfacing the holder; that drain's next pass already covers this work.
 *    • `acquire`     — the lease is free (or stale → reclaimable): take it for this run's FULL lifetime,
 *      one-shot and watch alike. */
export function decideDrainLeaseGate({ dryRun = false, onlyPr = null, noLease = false, underLease = null, repos = null, status = { held: false, stale: false, owner: null, scope: null } } = {}) {
  if (dryRun) return { action: 'bypass', reason: 'dry-run' };
  if (onlyPr != null) return { action: 'bypass', reason: 'single-pr-fast-drain' };
  if (noLease) return { action: 'bypass', reason: 'no-drain-lease' };
  if (underLease) {
    if (status.held && status.owner === underLease) return { action: 'under-lease', heldBy: status.owner };
    return { action: 'noop', heldBy: status.held ? status.owner : null, reason: status.held ? 'lease-held-by-other' : 'declared-holder-gone' };
  }
  if (status.held) {
    // #2458 — a held lease no longer BLINDLY no-ops claiming "the holder's next pass covers this work". Before
    // #2458 any full/label sweep exited 0 with that claim — FALSE when the holder is a differently-scoped drain
    // (--this-repo / --repos=…) that never sweeps this run's repos, silently stranding those PRs until it exits.
    // Compare the holder's recorded repo scope to THIS run's and NEVER assert coverage that is false:
    //   • holder scope UNKNOWN (legacy/unscoped lease) or this run's scope unknown → conservative: assume
    //     covered, no-op (preserves the safe pre-#2458 behaviour; never a false-negative land).
    //   • this run ⊆ holder → the holder genuinely covers this work → honest no-op.
    //   • otherwise (some repos NOT in the holder's scope — a partial OR a full disjoint) → no-op, but report
    //     the UNCOVERED repos HONESTLY instead of the old false "its next pass covers this work". We do NOT
    //     auto-run concurrently: a lease-less bypass would remove mutual exclusion between two SAME-scope
    //     launches (both see only the narrow holder → both bypass → a same-repo drain race), re-introducing the
    //     very "two full drains at once" #2391/#2449 prevents. Honesty is the safe floor the item requires; the
    //     operator forces an immediate scoped run with --no-drain-lease if the uncovered repos can't wait.
    const runScope = Array.isArray(repos) ? [...new Set(repos.filter(Boolean))] : [];
    const holderScope = Array.isArray(status.scope) ? status.scope.filter(Boolean) : null;
    if (!holderScope || !holderScope.length || !runScope.length) return { action: 'noop', heldBy: status.owner, reason: 'lease-held' };
    const holderSet = new Set(holderScope);
    const uncovered = runScope.filter((r) => !holderSet.has(r));
    const covered = runScope.filter((r) => holderSet.has(r));
    if (!uncovered.length) return { action: 'noop', heldBy: status.owner, reason: 'lease-held' };
    return { action: 'noop', heldBy: status.owner, reason: 'lease-held-uncovered', uncovered, covered };
  }
  return { action: 'acquire' };
}

/** #2330 — the running-batch entries in an active-progress feed object. Pure (takes the parsed JSON). A batch
 *  is "still producing" iff it has a `runs[]` entry with `kind:'batch'` and a non-terminal `status:'running'`. */
export function pickRunningBatches(feed) {
  const runs = feed && Array.isArray(feed.runs) ? feed.runs : [];
  return runs.filter((r) => r && r.kind === 'batch' && r.status === 'running');
}

/** #2330 — read the active-progress feed and report the running batches, or `known:false` when the signal is
 *  UNSAFE to trust (absent / unparseable / STALE — the feed only exists while the dev watcher runs, and 404s on
 *  a static publish). A `known:false` read must make the caller KEEP WATCHING, never stop (a missing feed can
 *  never trigger a false exit). `fs`/`now` injected so the classify logic is unit-testable without a real file.
 *  @returns {{known:boolean, running:Array, reason?:string}} */
export function readBatchFeed(path, { now = Date.now(), staleMs = 30_000, fs = { existsSync, readFileSync, statSync } } = {}) {
  try {
    if (!path || !fs.existsSync(path)) return { known: false, running: [], reason: 'feed-absent' };
    const ageMs = now - fs.statSync(path).mtimeMs;
    if (ageMs > staleMs) return { known: false, running: [], reason: 'feed-stale' };
    const feed = JSON.parse(fs.readFileSync(path, 'utf8'));
    return { known: true, running: pickRunningBatches(feed) };
  } catch {
    return { known: false, running: [], reason: 'feed-unreadable' };
  }
}

/** #2330 — should a `--until-batches-idle` watch EXIT now? Pure. The safe conjunction (all must hold):
 *  the pass was idle (merged/deferred/rebuilt nothing), the ready-to-merge queue is empty (`considered===0`,
 *  NOT "all nums resolved" — a dropped/parked item never lands and would hang the drain forever), and the
 *  batch feed has been observed KNOWN-and-non-running for `debounce` consecutive passes (absorbs feed lag).
 *
 *  #xc7p3q9 (B5) — the production launcher (`drain-push-at-close.mjs`) runs `--watch --until-batches-idle` with
 *  NO `--max-idle`, so it exits HERE, not via `idlePass`/`--max-idle`. `considered` = `verdicts.length` counts
 *  BOTH halves of a held couple, so a pass blocked SOLELY on a human-held couple never satisfied `considered===0`
 *  and the drain ran to its `--max-runtime-min` cap holding the lease. Consult the SAME `deferralsAllHeldCouple`
 *  allowance `idlePass` uses (the ONE shared helper): a non-empty queue whose ENTIRE remaining deferral set is
 *  held-couple-only (a human hold that will not clear by polling) counts as settled. A degraded/truncated fail-
 *  closed defer is NOT held-couple-only, so it still keeps the watch polling (it may clear on a re-fetch). */
export function decideBatchesIdleExit({ enabled = false, idlePass = false, considered = 0, deferred = [], heldCoupleMembers = 0, batchNonRunningStreak = 0, debounce = 2 } = {}) {
  if (!enabled) return false;
  if (!idlePass) return false;        // still landing / rebuilding a tip → keep going
  // #xc7p3q9 (R6) — SUBTRACT the held couple's members (its deferred impl half + its `skip` carrier) from
  // `considered`, rather than WAIVING the `considered>0` check wholesale (the round-1 regression). `considered =
  // verdicts.length` still counts NON-held candidates whose CI is running (they classify `skip`, so they are
  // neither `merged` nor in `deferred`) — a wholesale waiver exited with those in flight and dropped their PRs.
  // Any in-flight work BEYOND the held couple keeps the watch polling.
  const held = Number.isFinite(Number(heldCoupleMembers)) ? Number(heldCoupleMembers) : 0;
  if (considered - held > 0) return false;   // queue not empty beyond the held couple → keep going
  return batchNonRunningStreak >= debounce;
}

/** #2216 — should this OPEN PR be labelled now because its required check went green? Pure. Closes the lane-
 *  closure liveness gap: `pr-land --label-on-green` labels only if CI beats its `--timeout-min` wait; on a
 *  timeout the PR is left green-eventually-but-UNLABELLED and stranded. A post-CI reconcile pass labels it the
 *  moment the required check is green — no human step. Only the PRODUCER'S OWN work (AI-generated) is labelled,
 *  never a human orphan, and never a PR that already carries the label. */
export function shouldLabelOnGreen(pr, opts = {}) {
  return labelOnGreenVerdict(pr, opts).label === true;
}

/**
 * #2832 — `shouldLabelOnGreen` with a REASON channel. Pure. Same decision, but it also says WHY it refused when
 * the refusal is the new hold rule, so the caller can make a withheld go-ahead ANNOUNCE itself.
 *
 * Why the reason channel exists. Before #2832 a held PR still carried `ready-to-merge`, so it entered the
 * candidate `verdicts`, was skipped by the merge gate, and got a park-reason comment ON THE PR. Refusing the
 * stamp keeps it out of the `--label ready-to-merge`-scoped candidate set entirely — correct, but it also means
 * nothing posts that comment any more, so the PR goes SILENT instead of saying why it is waiting. `reason:'held'`
 * is what lets the reconcile post it instead. The order below matters for the reason, not the refusal: the hold
 * is tested LAST, so `held` is reported only when the hold is the ONLY thing left standing between this PR and
 * the label. A red or non-producer PR is not "stuck because held" — it is stuck for its own reason, which the
 * ci-lifecycle labels already carry.
 *
 * `allowPendingReview` mirrors the #2423 per-PR relief valve exactly as `classifyPr` does. Without it the label
 * half and the merge half DISAGREE: `--no-review-escalation=<pr#>` would still waive the merge predicate, but
 * the PR would never be stamped, so the label-scoped drain would never see it and the ratified valve would be a
 * no-op. The relief is narrow at both layers — it waives `review:pending` only, NEVER `review:changes` or
 * `review:human` (`hasUnclearedReviewLabel`'s `allowPending` enforces that, not this function).
 * @param {object} pr - a PR read (labels + commits + statusCheckRollup)
 * @param {{requiredCheck?:string, label?:string, allowPendingReview?:boolean}} [o]
 * @returns {{label:boolean, reason:(null|'held')}}
 */
export function labelOnGreenVerdict(pr, { requiredCheck = 'test', label = 'ready-to-merge', allowPendingReview = false } = {}) {
  if (!label || hasLabel(pr, label)) return { label: false, reason: null };   // already labelled (or no label configured) → nothing to do
  // Only the producer's own AI PRs are auto-labelled — never a human orphan — EXCEPT a human-cleared parked PR
  // (review:accepted): the human clear IS the certification, so mint ready-to-merge on green even when the
  // AI-trailer heuristic reads non-AI (e.g. the drain's own `drain: rebase …` commit stranded it). #2196/#2326
  if (!isAiGeneratedPr(pr) && !hasLabel(pr, REVIEW_LABELS.accepted)) return { label: false, reason: null };
  if (!isRequiredCheckGreen(pr, requiredCheck)) return { label: false, reason: null };
  // #2832 — a held PR (review:pending/review:changes/review:human, uncleared by review:accepted) must NEVER be
  // auto-stamped ready-to-merge: a hold and a go-ahead are contradictory. Refusing HERE is what keeps the
  // CI-green reconcile from RE-ADDING the go-ahead while a hold still stands — the ADD-side of the write-time
  // invariant, and the reason the pre-#2832 hand-strip was a race rather than a lock.
  if (hasUnclearedReviewLabel(pr?.labels, { allowPending: allowPendingReview })) return { label: false, reason: 'held' };
  return { label: true, reason: null };               // label the instant the required check is green
}

/** #2230 — should a `--label`-scoped ONE-SHOT drain re-poll once before concluding the queue is empty? GitHub's
 *  `gh pr list --label` index lags the `gh pr edit --add-label` write by a few seconds, so a drain fired
 *  immediately after a producer labels can read the just-labelled PR as ABSENT ("0 to merge") and strand it.
 *  Re-poll ONCE when the labelled set found is smaller than expected — default threshold 1 (any at all), or
 *  `--expect=N`. Only for a label-scoped sweep (the race bites the bare one-shot; `--watch` self-heals on its
 *  next interval) and only once (never a busy-loop). Pure. `found` = the count of labelled PRs the sweep saw.
 *  @param {{label:string|null, found:number, expect?:number|null, retried:boolean}} o
 */
export function shouldRepollForLabelLag({ label, found, expect, retried } = {}) {
  if (!label || retried) return false;
  const threshold = Number.isFinite(Number(expect)) && Number(expect) > 0 ? Number(expect) : 1;
  return Number(found) < threshold;
}

/**
 * #2313 — the drain STAMPS a park/skip reason onto the PR itself (a `gh pr comment`), not only its own
 * ephemeral log (`we:scripts/merge-ai-prs.mjs`, previously ~715-722) — the log lives in whoever ran the drain's
 * terminal; the PR is where the human reviewer actually is. Pure builder + pure dedupe check (the `gh` I/O lives
 * in the CLI-only `postDrainReasonComment` wrapper below); unit-tested in `merge-ai-prs.test.mjs`.
 *   `kind`  — 'park' (review-escalation parked it, #2171), 'skip' (a real non-manifest conflict / red check),
 *             'land' (the acted-on manifest record), or 'review-coverage' (#3308 — the review that covered a
 *             LANDING PR was skipped or ran narrower than the default; see REVIEW_COVERAGE_GAP_META below).
 *   Dedup   — marker-prefixed body; a `--watch` loop re-scores the SAME PR every pass, so `hasDrainReasonComment`
 *             finds an existing comment carrying both the marker AND the exact same reason text and the caller
 *             skips re-posting. A CHANGED reason (escalation reasons shifted, a different check went red) has no
 *             matching prior comment, so it posts fresh — no external state needed beyond the PR's own comments.
 */
export function drainReasonMarker(kind) { return `<!-- drain-${kind}-reason -->`; }

/**
 * #2447 — put the graduatedTo RESOLUTION BASIS banner (`renderResolutionBasisBanner`) ahead of a park/skip reason, so
 * the durable PR comment on a backlog-only dedup-resolve says "no code change — deliverable already landed in <sha>"
 * before anyone reads the reason or the file list. No basis (every other PR) or no reason ⇒ the reason is returned
 * UNCHANGED, so the rendered comment — and `hasDrainReasonComment`'s dedupe on it — stay byte-identical. Pure.
 * @param {string|null|undefined} reasonText
 * @param {object|null|undefined} basis — a `deriveResolutionBasis` result.
 * @returns {string|null|undefined}
 */
export function withResolutionBasis(reasonText, basis) {
  const banner = renderResolutionBasisBanner(basis);
  return banner && reasonText ? `${banner}\n\n${reasonText}` : reasonText;
}

/** Build the comment body for a park/skip/land reason. Pure.
 *  `kind` — 'park' (review-escalation parked it), 'skip' (a real conflict / red check), or 'land' (xnsk54v
 *  follow-up — the drain is about to MERGE a manifest-carrying PR; this records what it acted on BEFORE the
 *  merge, so the attack's SUCCESS state — `dismissedFindings` edited DOWN so the PR lands — still leaves a
 *  durable trail).
 *  `auditLine` (xnsk54v follow-up) — the optional `manifestAuditLine` recording the escalation-sensitive
 *  manifest values (`dismissedFindings`/`crossRepo`/`blockedBy`) this decision ACTED ON. Because the manifest
 *  now lives in the editable, un-reviewed PR body, folding the acted-on values into this durable, timestamped
 *  comment makes a later body edit tamper-evident (diff recorded-vs-live). Appended verbatim; omitted when
 *  absent (an orphan/impl PR carrying no manifest is unchanged). */
export function buildDrainReasonComment(kind, reasonText, auditLine) {
  const heading = kind === 'park' ? '⏸ **Parked for review by the drain**'
    : kind === 'land' ? '✅ **Landed by the drain**'
    // #3308 — the fourth kind. Its own marker (so it dedupes independently of the land stamp) and its own
    // heading, because it says the OPPOSITE of the other three: those record a decision the drain took, this
    // records a review that did NOT happen, or happened narrower than the default, on a PR that is landing.
      : kind === REVIEW_COVERAGE_KIND ? '⚠️ **Incomplete review — what was not examined**'
        // #2412 Gap 2 — the fifth kind: an unconditional before-land trace (head SHA + caller/session),
        // posted for every landing PR regardless of manifest or review-coverage state.
        : kind === MERGE_TRACE_KIND ? '📌 **Merge trace**'
          // #4138 — the sixth kind: warns a stacked PR, BEFORE the merge, that it may be closed momentarily
          // by GitHub's own base-branch-delete cascade (a retarget attempt already failed for it).
          : kind === STACKED_BASE_CLOSE_KIND ? '⚠️ **This PR may be closed by GitHub in a moment**'
            : '· **Skipped by the drain**';
  const audit = auditLine ? `\n\n${auditLine}` : '';
  return `${drainReasonMarker(kind)}\n${heading}\n\n${reasonText}${audit}`;
}

/**
 * xsbyo56 — the #2832 "held" reconcile comment WITH the specific file(s) that forced the hold, not just the
 * hold label. Pure.
 *
 * WHY THIS EXISTED AS A GAP. PR #1814 touched three files but only one — the statute file
 * `docs/agent/platform-decisions.md` — is gate-self/sensitive; it correctly earned `review:human`, but the
 * comment a human reads said only "held — a review hold (review:human) stands … Clear the review to release
 * it." That names the LABEL, never the file, so a reviewer must already know the escalation rubric or read the
 * whole diff to find the one file that matters.
 *
 * The file-level detail was never missing — `scoreEscalation` (`we:scripts/lib/review-escalation.mjs`) already
 * names the specific file(s) per category (e.g. `statute (docs/agent/platform-decisions.md) — human review
 * required`), and that reason list is appended to the PR body under the `## Escalation reason` marker at park
 * time (`buildEscalationReasonBlock`). This just reads it back via the existing parser
 * (`parseEscalationReason`, `we:scripts/review-detail.mjs`) instead of re-deriving anything — the SAME
 * derivation the review flow already uses, per its own `we:.claude/skills/review/SKILL.md` doc.
 *
 * Falls back to today's bare wording when the body carries no escalation-reason block — a hand-labelled PR, or
 * one parked before #2324 minted the block, still gets a comment; it just can't name a file that was never
 * recorded.
 * @param {{labels?:Array<string|{name?:string}>, body?:string, label?:string}} o
 * @returns {string}
 */
export function buildHeldReviewHoldReason({ labels, body, label = 'ready-to-merge' } = {}) {
  const holdLabels = (Array.isArray(labels) ? labels : [])
    .map((l) => (typeof l === 'string' ? l : l?.name))
    .filter((n) => isReviewHoldLabel(n));
  const holdText = holdLabels.join(', ') || 'review';
  const reasons = parseEscalationReason(body);
  const detail = reasons.length ? ` Specifically: ${reasons.join('; ')}.` : '';
  return `held — a review hold (${holdText}) stands, so the "${label}" go-ahead is withheld even though the required check is green (#2832).${detail} Clear the review to release it.`;
}

/** xnsk54v follow-up — the fixed reason text for the land-path audit record. Exported (and imported by the
 *  test) so the string lives in ONE place: the record and its assertion can't silently drift apart. */
export const LAND_REASON = 'landing — recording the acted-on manifest escalation values before merge';

/** xnsk54v follow-up — the acted-on manifest audit line for a verdict/candidate `x`, or `undefined` when the
 *  PR carries no manifest (an orphan/impl PR has nothing body-sourced to record — its comment stays
 *  byte-identical to before). `manifestAuditLine` destructures exactly `dismissedFindings`/`crossRepo`/
 *  `blockedBy`, so passing the whole verdict is safe — its extra keys are ignored. Collapses the identical
 *  park/skip/land call sites into one. */
const auditLineFor = (x) => x.hasManifest ? manifestAuditLine(x) : undefined;

/**
 * #3215 — RECORD, THROUGH THE LEDGER'S SINGLE OWNER, A HOLD THE DRAIN APPLIES ON ITS OWN.
 *
 * `review-set-label.mjs` already writes the review-seam verdict through `buildVerdictRecord`/`appendVerdict`;
 * this is the SAME format, the SAME two calls, for the OTHER seam the ledger did not yet cover — a fresh park
 * or a #2409 stale-acceptance re-park the drain applies with no reviewer in the loop. Without this, every
 * drain-applied hold is `unledgered` (`we:scripts/review-ledger-check.mjs`), and a Phase-2 gate reading only
 * the ledger would merge straight past a hold that never made it in — "the hold that didn't hold" (#2750,
 * #2820, #2745) re-opened from the other side.
 *
 * `applyLabel` is the SAME label string `decideReviewGate` returned (`REVIEW_LABELS.pending` /
 * `REVIEW_LABELS.human`) — never a hand-picked verdict. `labelVerdictOf` is the one place a label becomes a
 * {@link VERDICTS} member, the SAME function `review-ledger-check`'s comparator uses to read a PR's live
 * label, so this row can never disagree with what the checker itself would derive from the label the drain
 * just applied.
 *
 * FAIL-SOFT, same posture as `review-set-label.mjs`'s Phase-1 write: a ledger miss must never block the drain
 * pass. The label write is the thing that holds the PR; this only makes that hold legible to the ledger.
 *
 * @param {{repo: string, pr: number|string, applyLabel: string, reason?: string, headSha?: string|null}} o
 * @returns {{ok: boolean, errors: string[]}}
 */
export function recordDrainVerdict({ repo, pr, applyLabel, reason = '', headSha = null } = {}) {
  return recordParkVerdict({ repo, pr, applyLabel, reason, headSha, declaredActor: 'drain', source: 'merge-ai-prs' });
}

/**
 * E3 (#3929) — the ONE verdict-row writer behind every hold-label writer: the drain's ordinary park
 * ({@link recordDrainVerdict}), its manifest-tamper and test-gaming re-parks, and `pr-land`'s producer parks.
 * Only the provenance (`declaredActor`, `source`) differs, so a producer row never claims to be the drain's.
 * STRICTLY ADDITIVE and FAIL-SOFT: it never throws and its result is advisory, so a ledger miss can never change
 * whether a PR is held (the label is what holds it). A git write miss on a holding verdict still leaves the home row.
 * @param {{repo: string, pr: number|string, applyLabel: string, reason?: string, headSha?: string|null, declaredActor: string, source: string}} o
 * @returns {{ok: boolean, errors: string[]}}
 */
export function recordParkVerdict({ repo, pr, applyLabel, reason = '', headSha = null, declaredActor, source } = {}) {
  const verdict = labelVerdictOf([applyLabel]);
  if (!verdict) return { ok: false, errors: [`no VERDICTS member for label ${JSON.stringify(applyLabel)}`] };
  try {
    const appended = appendVerdict(buildVerdictRecord({
      repo, pr, verdict, at: new Date().toISOString(), reason, headSha,
      declaredActor, source,
    }));
    return appended.ok ? { ok: true, errors: [] } : { ok: false, errors: appended.errors };
  } catch (e) {
    return { ok: false, errors: [String((e && e.message) || e).split('\n')[0]] };
  }
}

/**
 * The drain's anti-test-gaming re-park reason, as the verdict-ledger row AND the park comment spell it. ONE builder so
 * the text `MECHANICAL_PARK_RE` (`accept-carry-forward.mjs`) anchors on is the text the
 * drain really writes, and a test can build it from here instead of hand-typing a look-alike (PR #4631 round 4, F1).
 * @param {string[]} reasons — the gate's finding reasons
 * @param {{sharedPaths: string[]}|null} [stackedOrigin] — `describeStackedTestGamingOrigin`, when the finding is inherited
 * @param {number|string|null} [stackedBaseNum]
 */
export function buildTestGamingParkReason(reasons, stackedOrigin = null, stackedBaseNum = null) {
  return `test-gaming suspected — CI-green may be manufactured by tampering with tests: ${(reasons || []).join('; ')}`
    + (stackedOrigin
      ? ` — inherited from stacked base #${stackedBaseNum} (${stackedOrigin.sharedPaths.join(', ')}); already `
        + 'escalated for the same reason there — review once, on the base'
      : '');
}

/**
 * The drain's anti-test-gaming re-park, LABEL decision (PR #4631, operator ruling 2026-10-10 ~14:20 ET, option a). Pure.
 * When carry-forward is on, a successful read showed the operator's clearance names an OLDER head (`humanClearedSha`
 * set and not the live `headSha`), and the drain's own carry (`carryHumanClearanceOnIdenticalDiff`) could not DECIDE
 * because a read missed (`carryRetryable`), this is the MECHANICAL park the #4535 shape produces: it holds with the
 * drain's OWN `review:held-mechanical` (`decideMechanicalPark`), the one hold the carry sweep may lift once it can read.
 * Every other test-gaming park — no clearance, a fetch miss before the clearance was read, carry-forward off, or a
 * DECIDED refusal (the diff changed, a later verdict stands: a review of the change is owed) — is the ordinary
 * `review:human` park (`decideParkToHuman`), which is never removed automatically.
 *
 * Why a label, not a marker beside `review:human` (the round-4..9 designs: a ledger row, its live-read attestation, the
 * label timeline): with the drain on the operator's own login, an operator's `review:human` added concurrently with the
 * drain's (a no-op add leaves no trace) or removed and re-added after the park is indistinguishable from the drain's own
 * hold. Two labels cannot be confused: a person's `review:human` survives every carry, whenever it was added.
 * @param {{setting?:string, currentLabels?:Array, humanClearedSha?:string|null, headSha?:string|null, keepHumanClearance?:boolean, carryRetryable?:boolean}} o
 */
export function decideTestGamingPark({ setting = 'off', currentLabels = [], humanClearedSha = null, headSha = null, keepHumanClearance = false, carryRetryable = false } = {}) {
  // A drain label already standing stays the drain's (a re-listed PR whose accept the first park removed has no clearance
  // to re-read here): re-parking it as `review:human` would turn a mechanical hold into a person's for good. The carry
  // sweep is the one place that decides it (lift, or hand to the operator).
  const alreadyMechanical = setting === 'on' && hasReviewLabel(currentLabels, REVIEW_LABELS.heldMechanical)
    && !hasReviewLabel(currentLabels, REVIEW_LABELS.human);
  const mechanical = alreadyMechanical || (setting === 'on' && carryRetryable === true && typeof humanClearedSha === 'string' && humanClearedSha !== ''
    && typeof headSha === 'string' && headSha !== '' && humanClearedSha !== headSha);
  return mechanical ? decideMechanicalPark({ currentLabels }) : decideParkToHuman({ currentLabels, keepHumanClearance });
}

/**
 * E3 (#3929, plan R8) — a stable, bounded code for a drain hold/skip reason, so "the reason changed" is a
 * comparison of codes and not of free text that embeds PR numbers, SHAs or counters. Lowercases, masks hex SHAs
 * and digit runs, and keeps the lead clause (up to the first `:`, ` — ` or ` [`). Pure.
 * @param {string} reason
 * @returns {string}
 */
export function drainHoldReasonCode(reason) {
  const lead = String(reason ?? '').split(/:| — | \[/)[0];
  const code = lead.toLowerCase().replace(/\b[0-9a-f]{7,40}\b/g, '<sha>').replace(/\d+/g, '#').replace(/\s+/g, ' ').trim();
  return (code || 'unspecified').slice(0, 100);
}

/**
 * E3 (#3929, plan R8) — append ONE `drain-hold` event when the drain's reason for holding a PR changes. Reads the
 * PR's last drain-hold event (the drain passes `readDrainLedgerSnapshot`, the store its writes land in; the default
 * reads home, which is right only for store=home); an identical code appends nothing, so a `--watch` loop re-reaching the same state stays silent. A hold
 * that missed the shared store is reported as a failure, and the next pass's shared read retries it.
 * FAIL-SOFT and additive: never throws, never touches a label or a decision. `read`/`append` are test seams.
 * @param {{repo: string, pr: number|string, reason: string, read?: Function, append?: Function}} o
 * @returns {{ok: boolean, appended: boolean, errors: string[]}}
 */
export function recordDrainHold({ repo, pr, reason, read, append = appendVerdict } = {}) {
  try {
    const reasonCode = drainHoldReasonCode(reason);
    const readHome = (r) => { try { return parseLedgerEvents(readFileSync(verdictLedgerPath(r), 'utf8')); } catch { return []; } };
    // An unreadable shared ledger still records the hold, and never dedups it (F4: a hold is never dropped). Home cannot
    // stand in for the shared store: a release can reach git and then miss home, and another drain can interleave its
    // own hold and release, so no home row proves git still holds the PR. The cost is one hold row per pass while the
    // shared read is down; a dropped hold would leave the shared store showing the PR released while the drain holds it.
    let events;
    try { events = (read ?? readHome)(repo); } catch { events = []; }
    const prior = events.filter((e) => (e.type === EVENT_TYPES.HOLD || e.type === EVENT_TYPES.RELEASE) && e.holdSource === 'drain' && Number(e.pr) === Number(pr));
    if (prior.length && prior[prior.length - 1].type === EVENT_TYPES.HOLD && prior[prior.length - 1].reasonCode === reasonCode) return { ok: true, appended: false, errors: [] };
    const written = append(buildLedgerEvent({
      type: EVENT_TYPES.HOLD, repo, pr, at: new Date().toISOString(), source: 'merge-ai-prs',
      declaredActor: 'drain', reasonCode, holdSource: 'drain',
    }));
    if (written.ok && written.ledgerWriteMiss) return { ok: false, appended: false, errors: ['ledger-write-miss: the hold missed the shared store; the next pass retries it'] };
    return written.ok ? { ok: true, appended: true, errors: [] } : { ok: false, appended: false, errors: written.errors };
  } catch (e) {
    return { ok: false, appended: false, errors: [String((e && e.message) || e).split('\n')[0]] };
  }
}

/**
 * #2333 — should a PARK stamp its escalation reason as a PR comment (#2313)? ONLY for a NON-human
 * (agent-reviewable) park. A `review:human` park already states the SAME reason IN THE PR BODY via #2324's
 * escalation-reason block, so a park comment there would just duplicate it (harmless but redundant). The
 * humanRequired case is surfaced by the body-block alone; this comment path fires for agent-reviewable parks
 * (and genuine skips post their own comment on a separate path). Pure. */
export function shouldPostParkReasonComment({ humanRequired } = {}) {
  return !humanRequired;
}

/** Has this exact (kind, reasonText, auditLine) already been stamped on the PR? Pure. `comments` is the raw
 *  `gh pr view --json comments` array (tolerant of a missing/odd shape). `auditLine` (xnsk54v follow-up) is
 *  matched too so a CHANGED acted-on manifest value posts a FRESH, separately-timestamped comment (the
 *  tamper trail) rather than dedupe-hiding under the prior post; omitted/empty ⇒ `includes('')` ⇒ no-op
 *  (backward compatible with a call that passes no audit line). */
export function hasDrainReasonComment(comments, kind, reasonText, auditLine) {
  const marker = drainReasonMarker(kind);
  const text = String(reasonText || '');
  const audit = String(auditLine || '');
  return (Array.isArray(comments) ? comments : []).some((c) => {
    const body = String(c?.body || '');
    return body.startsWith(marker) && body.includes(text) && body.includes(audit);
  });
}

/** Max stdout for the PR-comments read. Node's execFileSync default is 1 MiB; a PR with ~190 comments
 *  (PR #4017: 1.23 MB of JSON) overflowed it, the read threw, the catch returned `[]`, and `hasDrainReasonComment`
 *  then saw "no prior comment" every pass and re-posted the park reason every ~1-2 min (99 comments, API quota
 *  burn). */
export const PR_COMMENTS_MAX_BUFFER = 256 * 1024 * 1024;

const HELD_PARK_PREFIX = `${drainReasonMarker('park')}\n⏸ **Parked for review by the drain**\n\nheld \u2014 a review hold`;

/** Plan the write for the #2832 "held" park reason: ONE comment per PR, edited in place only when the reason
 *  changes, no write at all when unchanged. Pure. Comment-writing only; never feeds a merge decision.
 *  @returns {{action:'none'}|{action:'edit',commentId:string}|{action:'post'}} */
export function planHeldParkUpsert(comments, reasonText) {
  const body = buildDrainReasonComment('park', reasonText);
  let latest = null;
  for (const c of Array.isArray(comments) ? comments : []) {
    const b = String(c?.body || '');
    if (!b.startsWith(HELD_PARK_PREFIX) || !isTrustedMarkerAuthor(c)) continue;
    latest = c;
  }
  if (!latest) return { action: 'post' };
  if (String(latest.body).trim() === body.trim()) return { action: 'none' };
  const m = /#issuecomment-(\d+)/.exec(String(latest.url || ''));
  return m ? { action: 'edit', commentId: m[1] } : { action: 'none' }; // cannot address it: never post a duplicate
}

// ──────────────────────────────────────────────────────────────────────────────────────────────────────────
// #3308 — ANNOUNCE A SKIPPED OR DEGRADED REVIEW ON THE PR ITSELF.
//
// THE PROBLEM. 22.5% of merged PRs carry no recorded verdict at all. That is a RULING (#2631), not an
// omission — but nothing on the PR says so, and a silent absence is byte-identical to a clean review. The
// same shape recurs one level in: a run that seats only an ADVISORY lens completes with no blocking floor,
// a verdict recorded before a rebase carries forward onto a tree no juror looked at, and an operator's
// `--no-review-escalation` waives a park. Every one of those lands quietly. A degradation announced only in
// a drain log — which lives in whoever ran it's terminal — is not announced; the PR is where the reader is.
//
// WHERE IT SURFACES, AND WHY HERE. The durable verdict comment is the obvious home, but a review that never
// ran produces NO verdict comment, so it cannot host the announcement of its own absence. The drain is the
// only actor that sees every landing PR regardless of whether a review ran, so it posts its OWN comment,
// BEFORE the merge, on the PR — a fourth `drainReasonMarker` kind alongside park/skip/land. The park/skip
// paths already stamp their reason (#2313); this closes the MERGE path, which is where the 22.5% lives.
//
// NOISE DISCIPLINE. An announcement on every PR trains readers to skip it, which recreates the very problem.
// So: it posts ONLY when at least one gap is found (a normally-reviewed PR is byte-identical to before), only
// on the land path (never once per open PR per `--watch` pass), and it dedupes on the rendered text through
// the existing `hasDrainReasonComment`. Expected states are deliberately NOT gaps — a `clear-human` ceremony
// clearance and dismissed findings both already have their own durable records, so restating them here would
// be volume without information.
// ──────────────────────────────────────────────────────────────────────────────────────────────────────────

/** The `drainReasonMarker` kind for the #3308 coverage notice. Its own marker ⇒ its own dedupe bucket. */
export const REVIEW_COVERAGE_KIND = 'review-coverage';

/**
 * #2412 Gap 2 — the `drainReasonMarker` kind for the merge-time trace comment. Its own marker ⇒ its own
 * dedupe bucket, independent of park/skip/land/review-coverage.
 *
 * WHY A FIFTH KIND, NOT AN EXTENSION OF 'land'. The 'land' comment (`LAND_REASON`, above) fires only for a
 * MANIFEST-CARRYING PR (`c.hasManifest`) — it records the escalation-sensitive manifest values the drain
 * acted on, which an orphan/impl PR has none of. That gating is correct for what 'land' records, but it
 * means the plain, manifest-less merge path (`we:scripts/merge-ai-prs.mjs`'s `mergePr(...)` call, the
 * majority of merges) posts nothing at all — a landed PR with no manifest and no review gap (#3308) leaves
 * no trace of WHAT landed or WHO/WHAT merged it. `merge-trace` fires for EVERY landing candidate,
 * unconditionally, right before the merge write — see the call site.
 */
export const MERGE_TRACE_KIND = 'merge-trace';

/**
 * #2412 Gap 2 — the before-land trace record: the exact head SHA about to land, plus the merging
 * caller/session. Pure. `headSha`/`sessionId` render as `unknown` rather than being omitted when absent
 * (a failed `gh` read, or a caller with no session id) — the record must exist even when a fact inside it
 * could not be gathered, or a read failure would silently produce no trace at all instead of a degraded one.
 * @param {{headSha?:(string|null), caller?:string, sessionId?:(string|null)}} o
 * @returns {string}
 */
export function buildMergeTraceReason({ headSha = null, caller = 'drain', sessionId = null, reviewOwed = false } = {}) {
  const sha = typeof headSha === 'string' && headSha ? headSha : 'unknown';
  const who = typeof caller === 'string' && caller ? caller : 'unknown';
  const session = typeof sessionId === 'string' && sessionId ? sessionId : 'unknown';
  return `landed head \`${sha}\` — merged by ${who} (session ${session})${reviewOwed ? ` — ${REVIEW_OWED_AFTER_MERGE}` : ''}`;
}

/**
 * #4138 — the `drainReasonMarker` kind for a PR `retargetStackedPrs` (`we:scripts/lib/pr-merge-gate.mjs`,
 * #3383) could NOT retarget before its base branch is deleted by the merge that is about to happen. GitHub's
 * own base-branch-delete cascade closes such a PR moments later with NO comment of its own (confirmed live:
 * web-everything/web-everything#2578, closed 2026-09-24 21:44:43Z by `web-everything[bot]`, zero comment on either
 * of its two closes) — a silent close is exactly the #4138 gap. `retargetStackedPrs` already retargets the
 * common case before the delete; this covers its residual best-effort failure (the listing/edit itself
 * errored), where the close is about to happen anyway and the PR would otherwise carry no explanation at all.
 * Its own marker ⇒ its own dedupe bucket, independent of park/skip/land/review-coverage/merge-trace.
 */
export const STACKED_BASE_CLOSE_KIND = 'stacked-base-close';

/**
 * #4138 — the reason text for `STACKED_BASE_CLOSE_KIND`, posted on a stacked PR BEFORE the merge below
 * deletes its base branch out from under it. Pure.
 * @param {{headRef?:string}} o
 * @returns {string}
 */
export function buildStackedBaseCloseReason({ headRef = 'its base branch' } = {}) {
  return `this PR's base branch (\`${headRef}\`) is about to be deleted by another PR landing, and an attempt to retarget this PR onto the default branch first did NOT succeed. GitHub will likely close this PR automatically as a result — that closure is NOT a merge/content decision about this PR. Once the delete has happened, GitHub permits neither a retarget nor a reopen on it (verified live recovering web-everything/web-everything#2578), so recovery is: re-target this PR's branch onto the default branch on a fresh PR, or ask an operator to run the #3383 recovery path (#3383/#4138).`;
}

/**
 * The four durable review-record headlines `buildVerdictComment` (`we:scripts/review-set-label.mjs`) can
 * render. Matched as literal substrings rather than imported, deliberately: this file must be able to read a
 * record written by ANY past version of that renderer (records from before a heading changed are still on the
 * PRs), and an import would couple the drain's read to the writer's current shape. Kept as data so the set is
 * one edit away from growing.
 */
export const REVIEW_RECORD_HEADLINES = {
  restamp: '📌 review — acceptance re-stamped after a rebase (no new review)',
  'clear-human': '✅ review — `review:human` cleared via the sanctioned path',
  // card x5f2daz — the light single-reviewer note on a card-only PREPARE PR. The heading is owned by prep-review.mjs.
  'prep-advised': PREP_REVIEW_HEADLINE,
  accepted: '✅ review — accepted',
  changes: '🔁 review — changes requested',
};

/** Which kind of durable review record is this comment body, or `null` if it is not one? Pure. Precedence is
 *  the declaration order above: the two specific headlines are tested before the two generic ones, so a
 *  restamp is never mis-read as the `accepted` it re-stamps. */
export function reviewRecordKind(body) {
  const text = typeof body === 'string' ? body : '';
  if (!text) return null;
  for (const [kind, headline] of Object.entries(REVIEW_RECORD_HEADLINES)) if (text.includes(headline)) return kind;
  return null;
}

/** Every durable review record on a PR, in recorded order, as `{kind, body}`. `comments` is the raw
 *  `gh pr view --json comments` array (tolerant of a missing/odd shape). Pure. */
export function recordedReviewRecords(comments) {
  return (Array.isArray(comments) ? comments : [])
    .map((c) => (typeof c === 'string' ? c : String(c?.body || '')))
    .map((body) => ({ kind: reviewRecordKind(body), body }))
    .filter((r) => r.kind !== null);
}

/**
 * Pull the COVERAGE facts out of one durable review record. Pure, and deliberately tolerant: an older
 * unstructured verdict simply yields nulls, which the gap reader treats as UNKNOWN — never as clean.
 *   · `basis`    — the `Net basis: \`<base>..<head>\`` range the review actually examined, or null.
 *   · `lensRows` — the `### Panel verdicts` table rows, `{lens, weight, verdict}`.
 * The two regexes mirror `we:scripts/review-corpus/mine-review-corpus.mjs#parseVerdict`, which reads the same
 * bytes for the corpus. They are NOT shared with it on purpose: that parser returns `null` for a record with
 * no `Net basis` (corpus policy — a record with no revision range is not replayable, so it is excluded), and
 * excluding is exactly the wrong move here. A record that names no basis is the thing this item exists to
 * announce, so it must survive parsing to be reported.
 */
export function readReviewRecord(body) {
  const text = typeof body === 'string' ? body : '';
  const basis = text.match(/Net basis: `([0-9a-f]{7,40})\.\.([0-9a-f]{7,40})`/);
  // The verdict CELL is matched loosely (`[^|]*`) rather than as a word, because `renderPanelVerdictTable`
  // (`we:scripts/lib/review-core.mjs`) renders an unjudged seat as the literal `(no verdict)`. A tight
  // `[a-z]+` skips that row, and skipping it is not neutral: a run whose only MANDATORY seat rendered
  // `(no verdict)` would then read as having no mandatory row at all and fire `unseated-mandatory-lens` —
  // the right alarm for the wrong reason. The seat existed; the weight column is what this reader asks
  // about, so every rendered row is captured and the weight decides.
  const lensRows = [...text.matchAll(/^\|\s*([a-z][a-z-]+)\s*\|\s*(mandatory|advisory)\s*\|\s*([^|]*?)\s*\|/gm)]
    .map(([, lens, weight, verdict]) => ({ lens, weight, verdict }));
  return { basis: basis ? { base: basis[1], head: basis[2] } : null, lensRows };
}

/**
 * THE DEGRADED SET. One entry per condition that counts as "the review was skipped or ran narrower than the
 * care level called for". Each is a DEPARTURE from the expected — the expected state (a panel verdict, on the
 * landing tree, with a mandatory lens seated) produces an EMPTY gap list and therefore no comment at all.
 *
 * Why each earned its place:
 *   · `no-recorded-review`      — the headline case (22.5%). Nothing on the PR says what was examined, and the
 *                                 absence reads as a pass. This is the ruling being made visible, not reversed.
 *   · `unseated-mandatory-lens` — a verdict whose panel table seats ZERO mandatory rows is an accept nothing
 *                                 could have blocked: the correctness floor was unseated by the lens selection.
 *   · `unstated-basis`          — a verdict that names no revision range. What it covered is UNKNOWN, and
 *                                 unknown must be announced rather than resolved in the reassuring direction.
 *   · `relief-waived`           — `--no-review-escalation=<pr#>` waived this PR's park. The review was
 *                                 deliberately turned off for it, and today nothing on the PR records that it was.
 *   · `relief-waived-pass-wide` — the DEPRECATED bare `--no-review-escalation` turned the escalation rubric off
 *                                 for the WHOLE pass, so this PR merged without ever being scored — a strictly
 *                                 wider statement than the scoped waiver above, and a separate code for that
 *                                 reason: a reader must not read a pass-wide switch-off as one named exemption.
 *
 * WHAT IS EXCLUDED, AND THE MEASUREMENT THAT EXCLUDED IT. Four record-derived conditions were in this set and
 * were CUT, because a notice that fires on nearly every PR trains readers to skip it — which recreates the
 * very problem. Every cut is a MEASUREMENT, not a judgement call: each candidate was replayed over the 60
 * most recently merged PRs in this repo, reading each PR's own comment stream. The unmeasured version of this
 * function would have announced on 59 of those 60.
 *   · a SELF-DECLARED SINGLE-LENS run — 21/60 (35%). Not a departure at that rate, and it is the one
 *     condition that already announces itself IN BOLD in the same comment ("a SINGLE-LENS run. One `judge`
 *     step, one juror, one lens … the other N panel lenses did NOT run"). #3319 has since retired that
 *     sentence from the renderer, so a detector for it would now be legacy-record-only — the exclusion is
 *     settled twice over. What survives is the sharp half: a single-lens run that seated an ADVISORY lens
 *     still fires `unseated-mandatory-lens`, which nothing else on the PR states, and which reads the panel
 *     TABLE — unchanged by #3319 — rather than the prose around it.
 *   · a RE-STAMPED acceptance — 31/60 (52%). The re-stamp is the drain's OWN routine mechanism: it rebases a
 *     lane to drop the manifest, the head moves, and the acceptance is carried forward. It is granted only
 *     after the `reviewed-diff`/`reviewed-contribution` markers show the CONTRIBUTION is unchanged
 *     (#x169fqe/#x9xqexm), so the re-stamp is EVIDENCE the staleness gate ran, not evidence it was skipped.
 *   · a STALE BASIS (the verdict's `Net basis` head ≠ the head being merged) — 12/60 (20%), and every one of
 *     them a FALSE positive. The drain already refuses to merge a PR whose acceptance does not cover its
 *     head (#2409), and `reviewed-diff`/`reviewed-contribution` deliberately keep an acceptance valid across
 *     a CONTENT-PRESERVING rebase — which the drain's own manifest-drop pass causes on nearly every lane. So
 *     a sha-level difference that survives to the merge cascade is PROOF the staleness gate ran and cleared
 *     it, not evidence of a skipped review. Announcing it would restate a gate's PASS as a gap. (An honest
 *     form would compare the contribution fingerprint rather than the sha, but that duplicates a gate that
 *     already BLOCKS — a genuinely stale acceptance never reaches this code. This is also why no `headSha`
 *     is threaded onto the verdict any more: with this condition gone the field had no reader.)
 *   · a `clear-human` ceremony clearance — 1/60. Its own durable comment states exactly what it proves and
 *     what it does not (#2895), including the honesty tax about what the record cannot show.
 * Both terminal record shapes (re-stamp, clear-human) still END the analysis rather than falling through to
 * the basis checks: neither carries a panel table or a `Net basis` line, so reading them as an accept would
 * manufacture `unstated-basis` on 53% of merges — the same noise by a different door.
 * Also excluded: `dismissedFindings > 0`, already recorded verbatim by the land stamp's `manifestAuditLine`.
 *
 * The two relief codes are NOT measured away: neither can fire unless the operator passed the flag, so their
 * rate is the rate at which the operator turns the review off — which is the thing being reported.
 *
 * Against that same 60-PR sample the surviving record-derived set fires on 8 (13.3%), every one of them
 * `no-recorded-review`. The other two fired on none of the 60, which is the point: they are the rare shapes,
 * and rare is exactly what a departures-only notice should be reserved for.
 */
export const REVIEW_COVERAGE_GAP_META = {
  'no-recorded-review': 'no verdict or clearance record was ever posted on this PR — nothing states what was examined, by whom, or against which tree',
  'unseated-mandatory-lens': 'the recorded verdict seats NO mandatory lens — every juror in its panel table is advisory, so the run completed with no blocking floor',
  'unstated-basis': 'the recorded verdict names no revision range, so which tree it examined cannot be determined from the record',
  'relief-waived': '`--no-review-escalation=<pr#>` waived this PR\'s review park, so it is merging past a hold the drain would otherwise have enforced',
  'relief-waived-pass-wide': 'the deprecated bare `--no-review-escalation` waived the escalation rubric PASS-WIDE, so this PR merged without being scored at all — not one named exemption, but the review turned off for every candidate in the pass',
};

/**
 * card x5f2daz — the arguments `runCli` hands {@link reviewCoverageGaps} for one landing candidate `c`. The head ref and the
 * head being landed (the listed head wins over the verdict's) MUST travel with the comments, or every prep note reads as
 * "not covering the head" and the drain posts `no-recorded-review` on prepare PRs again. Extracted so a test can drive the
 * real assembly instead of passing those two fields by hand.
 */
export function reviewCoverageGapArgs(c, comments) {
  return {
    comments, reliefWaived: c?.reliefWaived === true, reliefPassWide: c?.reliefPassWide === true,
    headRef: c?.headRef ?? null, headSha: c?.listedHeadSha || c?.headSha || null,
  };
}

/**
 * Which review-coverage gaps does this landing PR carry? Pure — the caller supplies the PR's own comments.
 * Returns `[{code, line}]`, EMPTY for a normally-reviewed PR, which is what keeps the announcement off every
 * PR.
 *
 * The record analysed is the LATEST one: a PR reviewed, bounced and re-reviewed is judged on the review that
 * is operative at merge time, not on its history. A `restamp` or `clear-human` latest record is TERMINAL and
 * CLEAN — see the measurement in REVIEW_COVERAGE_GAP_META for why those two are expected rather than
 * degraded, and why they must STOP the analysis rather than fall through to the basis checks.
 */
export function reviewCoverageGaps({ comments = [], reliefWaived = false, reliefPassWide = false, headRef = null, headSha = null } = {}) {
  const codes = [];
  if (reliefWaived === true) codes.push('relief-waived');
  // #3308 (round-2 correctness fix) — the pass-wide waiver is its OWN gap, not a synonym of the scoped one. The
  // two are mutually exclusive by construction (`reliefWaived` is only ever stamped inside the escalation loop,
  // which `passWide` switches off), so at most one of these two lines fires; the `else` is deliberately absent
  // rather than assumed, because a caller passing both should be told both rather than silently told one.
  if (reliefPassWide === true) codes.push('relief-waived-pass-wide');
  // card x5f2daz — a `prep-advised` note is a review record ONLY on a prepare PR (head ref `lane/<n>-prepare-item-...`),
  // only from a trusted author, and only for the head being landed (its marker's head is `headSha`; no `headSha` to
  // compare is "not covered"). On any other PR, from anyone else, or for an older head it is ignored, so a code PR can
  // never satisfy this check with a forged heading, and a push that adds code after the note is not covered by it.
  const prepPr = prepareItemFromRef(headRef) !== null;
  const records = recordedReviewRecords((Array.isArray(comments) ? comments : [])
    .filter((c) => !(typeof c !== 'string' && reviewRecordKind(c?.body) === 'prep-advised' && !(prepPr && prepNoteCoversHead(c, headSha)))
      && !(typeof c === 'string' && reviewRecordKind(c) === 'prep-advised')));
  const latest = records[records.length - 1] || null;
  if (!latest) codes.push('no-recorded-review');
  else if (latest.kind !== 'restamp' && latest.kind !== 'clear-human' && latest.kind !== 'prep-advised') {
    const read = readReviewRecord(latest.body);
    if (read.lensRows.length && !read.lensRows.some((r) => r.weight === 'mandatory')) codes.push('unseated-mandatory-lens');
    if (!read.basis) codes.push('unstated-basis');
  }
  return codes.map((code) => ({ code, line: REVIEW_COVERAGE_GAP_META[code] }));
}

/** Render the coverage notice body — the `reasonText` half; `buildDrainReasonComment` adds the marker and
 *  the heading. Pure. */
export function buildReviewCoverageReason(gaps) {
  const bullets = (Array.isArray(gaps) ? gaps : []).filter((g) => g && g.code)
    .map((g) => `- **\`${g.code}\`** — ${g.line || 'unspecified'}.`);
  return 'This PR is being merged with its review skipped or degraded. Silence here would be '
    + 'indistinguishable from a clean review, so the gap is stated on the PR rather than left to a drain log '
    + 'nobody reads (#3308).\n\n'
    + `${bullets.join('\n')}\n\n`
    + 'None of the above blocked the merge — this is a record of what was **not** examined, so a later reader '
    + 'can tell an unreviewed change from a reviewed one.';
}

// #2257/#2263 — the constellation's short repo names, SINGLE SOURCE for both `resolveRepos` (`--all-repos`
// expansion) and `siblingCloneName` (#2263 sibling-clone routing) — a duplicated literal in each would drift
// silently if the constellation ever grows a 4th repo.
const CONSTELLATION_REPO_NAMES = ['web-everything', 'frontierui', 'plateau-app'];

/**
 * #2257 — resolve the set of repos this ONE lander sweeps. Pure. The single `/drain` skill stays one skill;
 * this makes its lander repo-aware instead of copying the transport into each repo (the rejected #2244/#2245
 * approach). Independent per-repo drains CANNOT sequence cross-repo `blockedBy` — the backlog is WE-global, so
 * a frontierui PR can be blocked by a WE item — so a single global cascade over all repos is required, not
 * optional — so it is the DEFAULT (#2287), not an opt-in flag. Resolution:
 *   - `--repos=owner/a,owner/b` → those exact slugs (explicit override).
 *   - neither `--repos` nor `--this-repo` → the constellation: self's owner × {web-everything, frontierui,
 *     plateau-app}, **self FIRST** so the local clone (rebase-drop, local-main sync) is the primary repo.
 *     This is the default (#2287). (`--all-repos` is accepted as a harmless no-op alias of the default.)
 *   - `--this-repo` (`singleRepo`) → `[null]`: a deliberately scoped single-repo drain. `null` = "the cwd
 *     repo, NO `--repo` flag" (the established single-repo git path). An underivable owner (no `self` slug)
 *     also falls back to `[null]` — safe.
 * A slug entry routes every gh call through `--repo`; a `null`-or-self entry keeps using local git for the
 * manifest read / rebase-drop / sync. `self` is the cwd repo slug "owner/name" (derived from origin).
 * @param {{repos?:string|null, singleRepo?:boolean, self?:string|null}} o
 * @returns {Array<string|null>}
 */
export function resolveRepos({ repos, singleRepo, self: rawSelf } = {}) {
  const self = typeof rawSelf === 'string' ? canonicalizeSlug(rawSelf) : rawSelf;
  if (typeof repos === 'string' && repos.trim()) {
    // #xc7p3q9 (R10) — NORMALIZE every `--repos` entry to `owner/name`. A short-name `--repos=frontierui` otherwise
    // yields a bogus `frontierui` alongside the canonical `frontier-ui/frontierui`: its listing throws, and (pre-R3)
    // latched `contextComplete:false` permanently. Prefix the local owner when an entry carries no `/`.
    const owner = self && self.includes('/') ? self.split('/')[0] : null;
    const declaredByDir = (n) => Object.values(CONSTELLATION_REPOS).find((r) => r.dirs.includes(n))?.slug ?? null;
    const norm = (s) => s.includes('/') ? canonicalizeSlug(s) : (declaredByDir(s) ?? (owner ? `${owner}/${s}` : s));
    const list = [...new Set(repos.split(',').map((s) => s.trim()).filter(Boolean).map(norm))];
    if (list.length) return list;
  }
  // #2287 — the constellation is the DEFAULT (the backlog is WE-global, so cross-repo blockedBy needs one
  // global cascade). Opt OUT with `--this-repo` for a deliberately scoped single-repo drain.
  if (singleRepo) return [null];
  // The constellation spans ONE ORG PER REPO since the 2026-10-03 move, so when self IS a constellation repo the
  // default set is the declared slugs themselves — never "self's owner x names", which would invent
  // `web-everything/frontierui`. A non-constellation self (a fork) keeps the owner-times-names derivation.
  const declared = Object.values(CONSTELLATION_REPOS).map((r) => r.slug);
  if (self && declared.includes(self)) return [self, ...declared.filter((s) => s !== self)];
  const owner = self && self.includes('/') ? self.split('/')[0] : null;
  if (!owner) return [null]; // can't derive the constellation without an owner → stay single-repo (safe)
  const slugs = CONSTELLATION_REPO_NAMES.map((n) => `${owner}/${n}`);
  return [...new Set([self, ...slugs.filter((s) => s !== self)])]; // self first (the local clone), then the rest
}

/**
 * #xc7p3q9 (B8) — the CONTEXT repo set for `collectOpenPrContext`: the candidate `repos` UNION'd with the full
 * constellation (so the couple gate's blind health read still sees a carrier that `--only`/`--repos`/`--this-repo`
 * narrowed OUT of the candidate set). Pure. CANONICALIZES the local repo's two interchangeable ids (`null` ≡
 * `self`) to the ONE form `repos` already uses for it, so the union never holds BOTH — the old
 * `[...new Set([...REPOS, ...resolveRepos({self})])]` listed the local repo TWICE under `--this-repo`
 * (`REPOS=[null]` + the constellation's `self` slug), reading every local PR twice under two cache keys and
 * doubling the `gh` traffic (the hottest path: `/pr`, `/finish`). Matching `repos`' representation (not blindly
 * `r||self`) keeps the health keys agreeing with the candidate sweep's `couple.repo` — a `r||self` normalize
 * would rekey the local repo to the slug while the `--this-repo` sweep keys it `null`, breaking the join lookup.
 * @param {Array<string|null>} repos  the candidate repo set (REPOS)
 * @param {string|null} self          the local repo slug (localSlug)
 * @returns {Array<string|null>}
 */
export function resolveContextRepos(repos, self) {
  const base = Array.isArray(repos) ? repos : [];
  const localToken = base.includes(null) ? null : self;   // the form REPOS uses for the local repo
  return [...new Set([...base, ...resolveRepos({ self })].map((r) => (r == null || r === self) ? localToken : r))];
}

/**
 * #2263 — the sibling-clone DIRECTORY NAME for a constellation repo slug (e.g. `frontier-ui/frontierui` →
 * `frontierui`), so the local-only rebase-drop plumbing (#2198) can be routed through THAT repo's own clone
 * instead of being left as a `skipped-remote` skip. Pure. `null` for a repo outside the known constellation
 * (nothing to route to — unchanged legacy skip). Whether that sibling clone actually EXISTS is a runtime
 * filesystem check (`siblingCloneDir` below), kept separate so this stays pure/unit-testable.
 * @param {string|null} repo
 * @returns {string|null}
 */
export function siblingCloneName(repo) {
  return resolveSiblingRepoName(repo);
}

/**
 * #1821 — parse `git diff --numstat <base> <head>` output into the escalation rubric's `{changedFiles,
 * diffLines}` shape. Pure. This is the NET TWO-DOT diff (content that actually differs between the two
 * snapshots) — deliberately NOT the GitHub PR `files` list, which is a three-dot / merge-base diff and so
 * still lists a file from an earlier stacked-pipeline stage that has since landed on `main` (net-identical),
 * even though the PR's real diff no longer touches it. Each line is `<added>\t<deleted>\t<path>` (`-` for a
 * binary file's counts). Unparseable/blank lines are skipped.
 * @param {string} numstat
 * @returns {{changedFiles:string[], diffLines:number}}
 */
export function parseNumstat(numstat) {
  const changedFiles = [];
  let diffLines = 0;
  for (const line of String(numstat || '').split('\n')) {
    const m = line.match(/^(\d+|-)\t(\d+|-)\t(.+)$/);
    if (!m) continue;
    diffLines += (m[1] === '-' ? 0 : Number(m[1])) + (m[2] === '-' ? 0 : Number(m[2]));
    changedFiles.push(m[3]);
  }
  return { changedFiles, diffLines };
}

/** The largest net diff the drain reads. A larger one fails the read, and the PR stays parked for a person. */
export const NET_DIFF_MAX_BUFFER = 64 * 1024 * 1024;
/** Runs git in one clone for the drain's net-diff reads. Node's own limit of 1 MiB made every larger PR unreadable. */
export const netDiffExecIn = (cwd, maxBuffer = NET_DIFF_MAX_BUFFER) => (cmd, args, opts) => execFileSync(cmd, args, { cwd, maxBuffer, ...opts });
/**
 * The largest net diff that the review reads, a little below its 1 MiB. Above it the reviewers were shown no diff and
 * no red team ran, so an accept says nothing about the content.
 */
export const REVIEWABLE_DIFF_BYTES = 1_000_000;
/** The parsers of a patch make a string for every line. A patch with more lines is not read: it counts as unscored. */
export const NET_DIFF_MAX_LINES = 1_000_000;
const hasMoreLinesThan = (text, max) => {
  let lines = 0;
  for (let at = text.indexOf('\n'); at !== -1; at = text.indexOf('\n', at + 1)) if (++lines > max) return true;
  return false;
};
/** Marks the score of a PR whose net diff the review can't have read: it merges only with a person's clearance of this head. */
export function holdUnreviewableDiff(score, netDiffText) {
  if (netDiffText?.scored !== true || Buffer.byteLength(netDiffText.text) <= REVIEWABLE_DIFF_BYTES) return score;
  score.unreviewableDiff = score.escalate = score.humanRequired = true;
  score.careLevel = 'high';
  score.reasons.push('net diff larger than the review reads; a person clears this head after a review of the full diff');
  return score;
}

// Keep injected exec's (command, argv, options) contract; isolate all net-diff Git reads.
function netDiffGit(exec, args, opts = {}) {
  const measuresDiff = args[0] === 'diff' || args[0] === 'log';
  const flags = measuresDiff ? ['--no-textconv', '--no-ext-diff', '--no-color'] : [];
  const config = ['-c', 'core.quotepath=false', '-c', 'color.ui=never',
    '-c', 'diff.noprefix=false', '-c', 'diff.external=',
    '-c', 'diff.srcPrefix=a/', '-c', 'diff.dstPrefix=b/', '-c', 'diff.mnemonicPrefix=false',
    '-c', 'core.attributesFile=/dev/null'];
  const env = { ...process.env, GIT_NO_REPLACE_OBJECTS: '1', GIT_GRAFT_FILE: '/dev/null',
    GIT_ATTR_NOSYSTEM: '1', GIT_ATTR_SOURCE: '4b825dc642cb6eb9a060e54bf8d69288fbee4904' };
  let diffCwd;
  const run = () => exec('git', [...config, args[0], ...flags, ...args.slice(1)],
    { ...opts, ...(diffCwd ? { cwd: diffCwd } : {}), env });
  if (!measuresDiff) return run();

  // GIT_ATTR_SOURCE (Git >= 2.43) excludes committed attributes, but NOT info/attributes.
  // Give diff/log a private common directory with the same objects/refs/config and no info directory.
  // An empty worktree/index also excludes tree attributes on older Git, which ignores GIT_ATTR_SOURCE.
  // Never rename or rewrite the checkout's attributes: other readers may be using that checkout.
  const [common, gitDir] = String(exec('git', [...config, 'rev-parse', '--path-format=absolute', '--git-common-dir', '--absolute-git-dir'],
    { ...opts, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env }) || '').trim().split('\n');
  if (!common || !isAbsolute(common) || !gitDir || !isAbsolute(gitDir)) throw new Error('net-diff common directory unresolved');
  const scratch = mkdtempSync(join(tmpdir(), 'net-diff-attributes-'));
  try {
    for (const entry of ['objects', 'refs', 'packed-refs', 'shallow', 'config', 'config.worktree', 'reftable']) {
      symlinkSync(join(common, entry), join(scratch, entry));
    }
    diffCwd = scratch;
    env.GIT_DIR = gitDir;
    env.GIT_COMMON_DIR = scratch;
    env.GIT_WORK_TREE = scratch;
    env.GIT_INDEX_FILE = join(scratch, 'index');
    return run();
  } finally { rmSync(scratch, { recursive: true, force: true }); }
}

/**
 * #2390-review-fix — is `ancestor` a STRICT ancestor of `descendant` (an ancestor, AND not the same commit)?
 * Used to gate the stacked-lane SIZE de-inflation: a self-declared/mis-set `base` is trusted for `base…head`
 * ONLY if it provably sits behind head, so it can never be `base==head` (an empty own-delta silently
 * `scored:true` under-score) nor an unrelated tree. `git merge-base --is-ancestor` exits 0 for an ancestor
 * (INCLUDING equality), so equality is rejected separately via `rev-parse`. Any git error → `false` (don't
 * trust the base → the caller uses the safe cumulative basis). Pure aside from the injected `exec`.
 */
function isStrictAncestor(exec, ancestor, descendant) {
  try {
    netDiffGit(exec, ['merge-base', '--is-ancestor', '--end-of-options', ancestor, descendant], { stdio: ['ignore', 'ignore', 'ignore'] });
  } catch { return false; } // non-zero exit (not an ancestor) or unresolvable → don't trust the base
  try {
    const a = String(netDiffGit(exec, ['rev-parse', '--verify', '--end-of-options', ancestor], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }) || '').trim();
    const b = String(netDiffGit(exec, ['rev-parse', '--verify', '--end-of-options', descendant], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }) || '').trim();
    if (a && b && a === b) return false; // base == head → degenerate empty own-delta, reject
  } catch { /* can't resolve to SHAs → is-ancestor already vouched it's a distinct ancestor path */ }
  return true;
}

/**
 * #2373 — the SHARED net-diff basis for the review-escalation rubric, used by BOTH the producer
 * (`pr-land.mjs`'s `applyReviewEscalationLabel`) and the drain backstop below — the ONE place this basis is
 * computed, so the two paths can't independently drift (#1821 fixed the drain path's basis; #2373 found the
 * producer path still mis-computed it via a bare `git fetch <remote> <base>`, which relies on git's
 * "opportunistic" tracking-ref update and can leave a stale local `<remote>/<base>` even after a
 * "successful" fetch — silently sweeping already-landed upstream commits into the score, e.g. a gate-fix
 * commit another lane merged onto `main` between this lane's claim and its PR-open). Fetching with an
 * EXPLICIT destination refspec (`+<base>:refs/remotes/<remote>/<base>`) force-updates the tracking ref
 * unconditionally, so the subsequent diff always scores off the CURRENT upstream base, never one a
 * concurrently-landed PR has since advanced past.
 *
 * #2404 — twin of #2373 in the OTHER direction: #2373 fixed a STALE base under-reporting; a fresh base
 * against an UN-REBASED head over-reports instead — a bare `<remote>/<base>..<rev>` two-tree diff then counts
 * every file upstream has advanced since the lane forked as if the PR itself touched it (repro: PR #364, a
 * 2-file docs change scored `changedFiles` in the dozens off upstream-only commits). The diff basis is
 * therefore taken from `git merge-base <remote>/<base> <candidate>` — the commit the lane actually forked
 * from — to `<candidate>`, not from the base tip directly. This is STILL a two-tree, content-only,
 * ancestry-independent `git diff --numstat` (never a three-dot diff); only the LEFT side moves to the
 * provable fork point. Unlike `baseRev` below, the merge-base is derived purely from the commit graph — never
 * a self-declared/manifest value — so it can't be gamed the way #2390-review-fix guards `baseRev` against,
 * and it degrades safely: a rebased head has `merge-base(base, head) == base`, so this is a no-op there, and
 * an unresolvable/no-common-history merge-base falls back to the base tip itself (the prior, safe
 * over-scoring behavior). This narrows BOTH `own` and the cumulative `humanBasisFiles`, so the #2404 fix
 * benefits the human-gate signal too.
 *
 * Tries a short fallback chain for `rev` (`<remote>/<rev>` first, then the bare `rev`) since a foreign/sibling
 * clone scoring another repo's PR may not have `rev` as a local branch. `<remote>/<rev>` is tried FIRST, not the
 * bare `rev` (#2373-review-r2): in the DRAIN path `rev` is a branch NAME (`v.headRef`), and the clone may hold a
 * STALE local branch of that same name — a bare `git diff <remote>/<base> <headRef>` would then resolve against
 * that stale local branch and return `scored:true` with wrong/partial `changedFiles`, under-scoring escalation
 * (the UNSAFE direction: a gate-self PR whose gate-touching files are missing from the diff could slip past).
 * `fetchExtraRefs` freshly fetched the head ref, so `<remote>/<rev>` is the just-fetched truth — consulting it
 * before any local branch of the same name dodges that collision. The PRODUCER path is unaffected: there `rev`
 * is an already-resolved local SHA, so `<remote>/<sha>` (e.g. `origin/abc123`) is an invalid ref that fails fast
 * (one extra cheap failed git call), falling through to the bare `rev` SHA which resolves. `FETCH_HEAD` is DELIBERATELY
 * NOT a candidate (#2373-review): the base is listed FIRST in the fetch refspec and `git diff FETCH_HEAD` /
 * `git rev-parse FETCH_HEAD` resolve to that first line, so `FETCH_HEAD` always points at `<remote>/<base>` —
 * a `FETCH_HEAD` diff would therefore be base-vs-base (an EMPTY diff) and "succeed" with `scored:true` and zero
 * changed files, MASKING a real `<remote>/<rev>` miss. Without it, when neither `rev` nor `<remote>/<rev>`
 * resolves the function returns `scored:false` and the caller correctly falls through to its GitHub files-list
 * backstop (the safe, over-scoring direction). `fetchExtraRefs` still fetches the head ref so `<remote>/<rev>`
 * resolves in the normal sibling-clone case — it just never gets offered as a diff candidate via `FETCH_HEAD`.
 * #2390 — a STACKED lane records the commit SHA it was cut from (its predecessor's tip) as the manifest
 * per-repo `base`. Pass it as `baseRev` and the SIZE / blast-radius diff (`changedFiles`/`diffLines`) is
 * computed from THAT base — so the lane's blast-radius is scored on its OWN delta, killing cumulative-stack
 * inflation. A plain sibling lane carries no base → `baseRev` is null → the unchanged `<remote>/<base>` basis.
 *
 * #2390-review-fix — but the base rides the EDITABLE PR body, so it MUST NOT be able to shrink the
 * `humanRequired` / gate-self trigger. Two guards:
 *   1. `humanBasisFiles` is ALWAYS the cumulative `<remote>/<base>…head` file set (never de-inflated by
 *      `baseRev`). `scoreEscalation` reads the gate-self signal from it, so an ancestor's OR the child's edit
 *      to the auto-review trust chain always forces `review:human` — a self-declared/mis-set base can shrink
 *      SIZE but never suppress the human gate (over-escalating is the safe direction, #2285).
 *   2. `baseRev` is trusted for the SIZE de-inflation ONLY when it is a STRICT ancestor of head (never
 *      `base==head`, which would be an empty own-delta silently `scored:true` under-score; never an unrelated
 *      tree). Otherwise the own-delta falls back to the cumulative basis. `baseRev` is also shape-guarded to a
 *      git object hash so a malformed manifest value can never become an injected `git` argument.
 * The base tracking-ref is ALWAYS force-updated (the cumulative basis needs it); `baseRev` reaches via the
 * fetched head ref. Any diff failure falls through to `scored:false`, the safe over-scoring direction.
 * #2952 — additive: the unscored return now also carries `reason` — `'exec-contract'` (the injected `exec` isn't
 * `(cmd, args, opts) => execFileSync(cmd, args, opts)`-shaped — a caller bug to FIX, not license to fall back) or
 * `'ref-unresolved'` (neither candidate resolves — legitimately absent, unfixable, correctly falls back).
 * Existing consumers that read only `scored` are untouched.
 * @param {{exec:Function, remote?:string, base?:string, baseRev?:string|null, rev:string, fetchExtraRefs?:string[]}} opts
 *   `exec(cmd, args, opts)` — inject `execFileSync`-shaped exec so this stays unit-testable with a fake.
 * @returns {{changedFiles:string[], diffLines:number, scored:boolean, humanBasisFiles:string[], reason?:'exec-contract'|'ref-unresolved'|'basis-mismatch'}}
 */
/**
 * #2450 — the SHARED base-RESOLUTION half of the net diff, factored out of `computeNetDiffChangedFiles` so the
 * escalation classifier's changed-file SET and the reviewer-facing diff TEXT (`computeNetDiffText`) resolve the
 * base ONCE, the SAME way, and can never drift onto different bases. It runs the #2373 explicit-refspec base
 * fetch (force-updates the `<remote>/<base>` tracking ref unconditionally — never the opportunistic bare fetch),
 * then per candidate narrows the LEFT side of the diff to the #2404 provable fork point
 * (`merge-base(<remote>/<base>, candidate)`) and probes candidate resolution with a cheap `git diff --numstat`
 * (which doubles as the human-gate basis). Returns the resolved `{ baseRef, diffBase, candidate, humanBasis }`
 * for the FIRST candidate (`<remote>/<rev>` first, then bare `rev` — the #2373-review-r2 order) that resolves,
 * or `{ ok:false, reason }` when it can't produce one (the caller degrades to the safe over-scoring / `gh pr diff`
 * fallback). NEVER checks out the PR branch (#2336): it only fetches tracking refs and diffs two trees in place.
 * Pure aside from the injected `exec`.
 *
 * #2952 — the failure `reason` distinguishes a FIXABLE caller-side bug from a legitimately absent ref, which
 * used to be byte-identical (`{ scored: false }`, no signal). `isExecContractError` classifies which: the
 * injected `exec` is contractually `(cmd, args, opts) => execFileSync(cmd, args, opts)` (see the `@param` below),
 * and a caller that hands in a differently-shaped function (e.g. a shell-exec `(cmd, opts) => execSync(cmd,
 * opts)`) receives the ARGS ARRAY in its `opts` position — that throws a `TypeError` from inside Node's own
 * argument validation (or from the caller's body dereferencing a non-object), never the plain `Error` git itself
 * raises for a real command failure (unknown revision, network unreachable, etc., which execFileSync surfaces
 * with a numeric `.status`/`.signal`, not as a `TypeError`). So: a `TypeError` from ANY exec call here means the
 * shape contract was violated — that is a caller bug to FIX, not license to fall back — and short-circuits
 * immediately with `reason: 'exec-contract'` rather than continuing to the next candidate (every further exec
 * call would throw the same way; retrying buys nothing and only obscures the real cause). A well-shaped `exec`
 * whose candidates simply don't resolve (both diff probes throw a normal `Error`) exhausts the loop and returns
 * `reason: 'ref-unresolved'` — the legitimately-absent-ref case, unfixable and correctly falls back.
 * @param {{exec:Function, remote?:string, base?:string, rev:string, fetchExtraRefs?:string[]}} opts
 *   `exec(cmd, args, opts)` — inject `execFileSync`-shaped exec so this stays unit-testable with a fake.
 * @returns {{ok:true, baseRef:string, diffBase:string, candidate:string, humanBasis:{changedFiles:string[],diffLines:number}, requestedFor:{remote:string,base:string,rev:string}}|{ok:false, reason:'exec-contract'|'ref-unresolved', requestedFor:{remote:string,base:string,rev:string|null}}}
 */
/**
 * #2890-review-r2 finding 1 — does this already-resolved basis answer the question THIS call is asking?
 * `basis` overrides `rev`, `remote` AND `base` outright (they are used only for the `!rev` guard once one is
 * supplied), so an unchecked mismatch lets a helper answer confidently about a DIFFERENT branch — reproduced
 * live: a basis resolved for `main`, handed to `computeNetDiffText({rev: <lane>})`, returned
 * `{scored:true, rev:'origin/main', text:''}`, which `diffHunksFrom` maps to `''` — "computed, genuinely
 * empty", the strongest clearance the contract can express — for a lane with a real diff. A basis with no
 * `requestedFor` at all is treated as a mismatch too: it predates this check (or was hand-built), and a gate
 * must not extend trust to an unidentifiable basis.
 */
function basisAnswersRequest(basis, { remote, base, rev }) {
  const f = basis && basis.requestedFor;
  return !!f && f.rev === rev && f.remote === remote && f.base === base;
}

/**
 * #3343 — the ANCESTRY-derived changed-file set for `<baseRef>..<candidate>`: the numstat of the commits that
 * are reachable from the head and NOT from the base. Used ONLY when `resolveNetDiffBasis`'s merge-base lookup
 * falls through, as a narrower stand-in for the base-TIP diff (see the call site for why the base tip is unsafe
 * for the one-way human gate). `null` when git can't answer, so the caller keeps the legacy base-tip basis.
 *
 * WHAT IT MEASURES, precisely: the per-commit numstat of `baseRef..candidate`, deduplicated by path, with the
 * line counts SUMMED across commits. That is branch CHURN, not a net two-tree diff — a file edited in two
 * commits counts its lines twice, and a file edited then reverted within the branch still appears. Both are the
 * over-scoring direction (more reviewers, never fewer), which is the direction this path is allowed to err in.
 * It is NOT a replacement for the merge-base basis and is never used when that one resolves.
 *
 * `--diff-merges=first-parent` so a merge commit contributes the files it BROUGHT IN rather than nothing —
 * without it git shows no diff for a merge at all, and a lane that merged `main` in would under-report, which is
 * the one direction this must never take. Renames render exactly as `git diff --numstat` renders them (the
 * same `parseNumstat` display encoding, normalised downstream by `newPathFromNumstatEntry`).
 * A trailing `--` so a refname that also names a path can't be re-read as a pathspec.
 * @param {Function} exec  `execFileSync`-shaped
 * @param {string} baseRef
 * @param {string} candidate
 * @returns {{changedFiles:string[], diffLines:number}|null}
 */
function ancestryNetDiff(exec, baseRef, candidate) {
  let parsed;
  try {
    parsed = parseNumstat(netDiffGit(exec, ['log', '--numstat', '--diff-merges=first-parent', '--pretty=format:', '--end-of-options', `${baseRef}..${candidate}`, '--'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }));
  } catch (err) {
    if (isExecContractError(err)) throw err; // let the caller's own contract short-circuit classify it
    return null; // git can't answer (old git, unresolvable range) — caller keeps the base-tip basis
  }
  const seen = new Set();
  const changedFiles = [];
  for (const f of parsed.changedFiles) { if (!seen.has(f)) { seen.add(f); changedFiles.push(f); } }
  return { changedFiles, diffLines: parsed.diffLines };
}

function isExecContractError(err) {
  // A shape-violating `exec` (wrong arity / wrong positional meaning) fails inside Node's own argument
  // validation or the caller's body dereferencing the wrong thing — both surface as a `TypeError`. A real git
  // command failure via `execFileSync` throws a plain `Error` carrying `.status`/`.signal`, never `TypeError`.
  return err instanceof TypeError;
}

/**
 * #2890-review-fix finding 3 — EXPORTED so a caller that needs BOTH the changed-file shape and the diff TEXT
 * for one ref can resolve the basis ONCE and hand the same resolved object to both helpers (`basis` option
 * below), instead of paying two full `resolveNetDiffBasis` runs — two network fetches and two candidate probes
 * — for one ref. In-repo, `computeNetDiffSignals` is the ONE place that does this; `pr-land.mjs` and the
 * drain's scoring loop both go through it.
 *
 * The result is a plain value with no hidden state, so two helpers handed the SAME basis cannot disagree with
 * each other. #2890-review-r2 finding 1 — that is NOT the same as "cannot be wrong": a basis resolved for ref A
 * and handed to a helper called with ref B used to answer, `scored:true`, about A, silently. For
 * `computeNetDiffText` that produced `text:''` for a lane whose real diff is large — i.e. the STRONGEST
 * clearance the `diffHunks` contract can express ("computed, genuinely empty"), for the wrong branch. So the
 * basis now CARRIES the request it was resolved for (`requestedFor: {remote, base, rev}`, on the failure shape
 * too), and both helpers REFUSE a basis that does not match their own call: `reason:'basis-mismatch'`,
 * `scored:false` — a caller bug to FIX, in the same class as `'exec-contract'`, never a fallback that answers
 * about some other ref. What is provable is therefore narrower and true: one basis, one fetch, and a mismatched
 * basis is refused rather than answered.
 */
export function resolveNetDiffBasis({ exec, remote = 'origin', base = 'main', rev, fetchExtraRefs = [] } = {}) {
  // The identity of the REQUEST this basis answers. Rides both the ok and the failure shape so a shared basis
  // is checkable in every case — an `{ok:false}` basis for the wrong ref must not be reported as this ref's
  // own `'ref-unresolved'` either (that reads as "this branch is gone", which is a different fact).
  const requestedFor = { remote, base, rev: rev || null };
  if (typeof exec !== 'function' || !rev) return { ok: false, reason: 'ref-unresolved', requestedFor };
  let baseRef;
  try {
    // ALWAYS force-update the base tracking-ref (#2373 opportunistic-fetch fix): the cumulative human-gate basis
    // below is `<remote>/<base>…head`, which a stacked `baseRev` must never be able to shrink (#2390-review-fix).
    // `--end-of-options` FIRST: `fetchExtraRefs` carries a branch name straight off the `gh` API, and a
    // dash-leading refname is legal (`git check-ref-format 'refs/heads/--output=/tmp/pwn'` exits 0), so without
    // the guard git parses it as an option — `--upload-pack=<script>` EXECUTES. Verified against git 2.50.1.
    netDiffGit(exec, ['fetch', '--quiet', '--end-of-options', remote, `+${base}:refs/remotes/${remote}/${base}`, ...fetchExtraRefs], { stdio: ['ignore', 'ignore', 'ignore'] });
  } catch (err) {
    // #2952 — a shape-violating exec fails EVERY call the same way; bail immediately rather than degrade to
    // "whatever is locally cached", which would just re-throw on the very next call below.
    if (isExecContractError(err)) return { ok: false, reason: 'exec-contract', requestedFor };
    return { ok: false, reason: 'fetch-failed', requestedFor };
  }
  const shaRev = /^[0-9a-f]{40}$/i.test(rev);
  try {
    baseRef = String(netDiffGit(exec, ['rev-parse', '--verify', '--end-of-options',
      `refs/remotes/${remote}/${base}^{commit}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) || '').trim();
    if (!/^[0-9a-f]{40}$/i.test(baseRef)) return { ok: false, reason: 'ref-unresolved', requestedFor };
    if (shaRev) netDiffGit(exec, ['cat-file', '-e', `${rev}^{commit}`], { stdio: ['ignore', 'ignore', 'ignore'] });
  } catch (err) {
    return { ok: false, reason: isExecContractError(err) ? 'exec-contract' : 'ref-unresolved', requestedFor };
  }
  // Branch callers retain remote-first lookup; exact commit requests never try a ref alias.
  const candidates = shaRev ? [rev] : [`${remote}/${rev}`, rev];
  for (const candidate of candidates) {
    // #2404 — narrow the LEFT side of the diff to the provable fork point (`merge-base(baseRef, candidate)`)
    // when one exists, instead of diffing straight off the base tip: a head that's behind an advanced base
    // would otherwise have every upstream-only commit swept in as if the PR touched it. A merge-base lookup
    // failure (no common history / candidate unresolvable) is swallowed here and falls back to `baseRef`
    // itself — the diff call right after is still the real candidate-resolves probe.
    let diffBase = baseRef;
    // #3343 — WHICH left side this basis actually got. `'merge-base'` is the #2404 fork point; `'base-tip'` is
    // the un-narrowed fallback below, which is a DIFFERENT measurement wearing the same shape.
    let basisKind = 'base-tip';
    try {
      // `git merge-base A B` can print MORE THAN ONE line (a criss-cross-merge history can have several
      // equally-valid best common ancestors) — take only the first; `.trim()` alone would leave an embedded
      // newline in a would-be single revision arg, making it an invalid `git diff` argument (a "continue" to
      // the next candidate, or a `null` resolve if both candidates hit it — always the safe over-scoring
      // fallback, never wrong data, but avoidable).
      const mb = String(netDiffGit(exec, ['merge-base', '--end-of-options', baseRef, candidate], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }) || '').split('\n')[0].trim();
      if (mb) { diffBase = mb; basisKind = 'merge-base'; }
    } catch (err) {
      if (isExecContractError(err)) return { ok: false, reason: 'exec-contract', requestedFor };
      /* no common history, or candidate doesn't resolve yet — the diff below is the real probe */
    }
    // The cumulative `<mergeBase>…head` diff is BOTH the human-gate basis AND the candidate-resolves probe.
    let humanBasis;
    try {
      // `--end-of-options` — `candidate` is `rev` verbatim on the second pass, i.e. a caller-supplied refname.
      // Verified on git 2.50.1: unguarded, `git diff --numstat <base> '--output=<path>'` exits 0 and WRITES that
      // file, and the swallowed numstat then reads EMPTY while the candidate still resolves — a zero blast-radius
      // score for a PR about to land, the exact de-inflation the #2390-review-fix comments assert is impossible.
      humanBasis = parseNumstat(netDiffGit(exec, ['diff', '--numstat', '--end-of-options', diffBase, candidate], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }));
    } catch (err) {
      if (isExecContractError(err)) return { ok: false, reason: 'exec-contract', requestedFor };
      continue; /* candidate doesn't resolve — try the next one */
    }
    // #3343 — the merge-base lookup fell through, so `humanBasis` above is the base-TIP diff: it reports every
    // file UPSTREAM has advanced on since this head forked as if the head touched it. The #2404 comment calls
    // that "the prior, safe over-scoring behavior", and it IS safe for the size/blast terms (they buy reviewer
    // attention). It is NOT safe for the STATUTE / declarative-leash terms, which are the one-way half: they
    // force `review:human`, `decideSetLabel` then refuses `accepted` on such a PR, and only the human ceremony
    // clears it. One upstream commit touching `docs/agent/platform-decisions.md` is enough to spend a person on
    // a PR of three backlog cards.
    //
    // So before settling for the base tip, derive the file set by ANCESTRY instead: the numstat of the commits
    // that are on `candidate` and NOT on `baseRef`. That question needs no merge-base, and it is right in BOTH
    // directions — a head that is merely BEHIND reports only its own commits' files (no upstream statute file),
    // while a head that genuinely EDITS a statute file has a commit that touches it, so the gate still fires.
    // Only if that also fails do we keep the base tip (unchanged legacy behaviour).
    if (basisKind === 'base-tip') {
      let ancestry = null;
      // Unreachable in practice — the `git diff` above already proved this `exec` is well-shaped — but the
      // short-circuit is stated rather than assumed, so the contract violation can never arrive as a raw throw.
      try { ancestry = ancestryNetDiff(exec, baseRef, candidate); }
      catch (err) { if (isExecContractError(err)) return { ok: false, reason: 'exec-contract', requestedFor }; }
      if (ancestry) { humanBasis = ancestry; basisKind = 'ancestry'; }
    }
    return { ok: true, baseRef, diffBase, candidate, humanBasis, basisKind, basisNarrowed: basisKind !== 'base-tip', requestedFor };
  }
  return { ok: false, reason: 'ref-unresolved', requestedFor };
}

export function computeNetDiffChangedFiles({ exec, remote = 'origin', base = 'main', baseRev = null, rev, fetchExtraRefs = [], basis: sharedBasis = null } = {}) {
  const empty = { changedFiles: [], diffLines: 0, scored: false, humanBasisFiles: [] };
  if (typeof exec !== 'function' || !rev) return empty;
  const baseRevOk = typeof baseRev === 'string' && /^[0-9a-f]{7,64}$/i.test(baseRev);
  // #2890-review-r2 finding 1 — a shared basis must have been resolved for THIS exact request, or it is refused
  // outright. Never fall back to resolving our own here: a caller that hands in the wrong basis has a bug to
  // fix, and silently doing the right thing anyway would hide it (same posture as `'exec-contract'`).
  if (sharedBasis && !basisAnswersRequest(sharedBasis, { remote, base, rev })) return { ...empty, reason: 'basis-mismatch' };
  // #2890-review-fix finding 3 — reuse a basis the caller already resolved for this same ref (see
  // `resolveNetDiffBasis`); absent one, resolve our own exactly as before.
  const basis = sharedBasis || resolveNetDiffBasis({ exec, remote, base, rev, fetchExtraRefs });
  // #2952 — additive: `reason` distinguishes a fixable caller-side `exec`-contract violation ('exec-contract')
  // from a legitimately absent ref ('ref-unresolved'). Existing consumers that read only `scored` are untouched.
  if (!basis.ok) return { ...empty, reason: basis.reason };
  const { candidate, humanBasis } = basis;
  // SIZE / blast-radius de-inflate to the OWN delta (`baseRev…head`) ONLY when `baseRev` provably is a STRICT
  // ancestor of head; otherwise use the cumulative basis (the safe over-scoring direction).
  let own = humanBasis;
  if (baseRevOk && isStrictAncestor(exec, baseRev, candidate)) {
    // Same class: `baseRev` is hex-validated by `baseRevOk`, `candidate` is not — it is the caller-supplied
    // refname. Every argv position in this file that takes a caller-supplied ref is now guarded; `merge-base`
    // and `rev-parse` are hardening rather than live holes (both reject an unknown option on git 2.50.1, and
    // the surrounding catch absorbs it), while the `git diff` positions are genuinely exploitable — verified.
    try { own = parseNumstat(netDiffGit(exec, ['diff', '--numstat', '--end-of-options', baseRev, candidate], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })); }
    catch { own = humanBasis; /* own-delta diff failed → fall back to the cumulative basis */ }
  }
  // #3343 — the basis's `basisKind` / `basisNarrowed` are DELIBERATELY not re-exported here. This function's
  // return shape is the SIZE/blast-radius payload, asserted whole (`toEqual`) at a dozen call sites; the
  // trust question belongs to the basis object itself (`resolveNetDiffBasis`) and to `computeNetDiffSignals`,
  // which is what both production callers actually use.
  return { changedFiles: own.changedFiles, diffLines: own.diffLines, scored: true, humanBasisFiles: humanBasis.changedFiles };
}

/**
 * #2450 — the reviewer-facing NET DIFF TEXT vs CURRENT main, resolved off the SAME #2373/#2404 basis
 * `computeNetDiffChangedFiles` uses (both go through `resolveNetDiffBasis`), so the diff the drain's panel
 * reviews and the escalation SCORE share ONE basis and cannot drift. Returns the two-tree
 * `git diff <forkpoint> <head>` TEXT — content-only, ancestry-independent — NOT `gh pr diff`'s three-dot
 * merge-base diff, which still lists a sibling-lane file that has since landed on main as if THIS PR added it
 * (the phantom scope-creep that burns negotiation rounds, #2450). Degrades to `{ scored:false, text:'' }` when
 * the basis can't be resolved OR the text diff itself fails — the caller then falls back to `gh pr diff`. Like
 * `computeNetDiffChangedFiles`, it NEVER checks out the PR branch (#2336): it only fetches tracking refs and
 * diffs two trees in place. `exec(cmd,args,opts)` is injected so this stays unit-testable with a fake.
 *
 * #2952 — additive: the unscored return now also carries `reason` — `'exec-contract'` (the injected `exec` isn't
 * `(cmd, args, opts) => execFileSync(cmd, args, opts)`-shaped — a caller bug to FIX, not license to fall back),
 * `'ref-unresolved'` (neither candidate resolves — legitimately absent, unfixable, correctly falls back), or
 * `'diff-failed'` (the basis resolved but the text diff itself then failed). Existing consumers that read only
 * `scored` are untouched.
 * @param {{exec:Function, remote?:string, base?:string, rev:string, fetchExtraRefs?:string[], basis?:object|null}} opts
 *   `basis` — an already-resolved `resolveNetDiffBasis` result for this same ref (#2890-review-fix finding 3);
 *   pass it to share ONE fetch + candidate probe with `computeNetDiffChangedFiles` instead of resolving twice.
 * @returns {{text:string, base:string|null, rev:string|null, scored:boolean, reason?:'exec-contract'|'ref-unresolved'|'diff-failed'|'basis-mismatch'}}
 */
export function computeNetDiffText({ exec, remote = 'origin', base = 'main', rev, fetchExtraRefs = [], basis: sharedBasis = null, pinRev = false } = {}) {
  const unscored = { text: '', base: null, rev: null, scored: false };
  if (typeof exec !== 'function' || !rev) return unscored;
  // #2890-review-r2 finding 1 — refuse a basis resolved for a DIFFERENT request rather than answering about the
  // wrong ref. This is the fail-open the check exists for: an unchecked wrong basis returned `scored:true` with
  // `text:''`, which the `diffHunks` contract reads as "computed, genuinely empty" — a full clearance.
  if (sharedBasis && !basisAnswersRequest(sharedBasis, { remote, base, rev })) return { ...unscored, reason: 'basis-mismatch' };
  // #2890-review-fix finding 3 — reuse a caller-resolved basis for this ref when given one (one fetch, one
  // candidate probe, shared with `computeNetDiffChangedFiles`); otherwise resolve our own exactly as before.
  const basis = sharedBasis || resolveNetDiffBasis({ exec, remote, base, rev, fetchExtraRefs });
  if (!basis.ok) return { ...unscored, reason: basis.reason }; // caller falls back to `gh pr diff`
  let { diffBase, candidate } = basis;
  // #xnqxtdy — `pinRev`: a caller that STAMPS the tip next to this text (the human-clearance carry) cannot read the
  // tip in a second step: a concurrent fetch can move the tracking ref between the two reads and label an old diff with
  // a newer sha. Resolve the tip to ONE commit sha first, then take the fork point AND the text from that sha only, and
  // hand the sha back as `revSha` — the diff and its label can no longer disagree. Any failure is unscored (fail closed).
  let revSha;
  if (pinRev) {
    try {
      revSha = String(netDiffGit(exec, ['rev-parse', '--verify', '--end-of-options', `${candidate}^{commit}`],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) || '').trim().toLowerCase();
      if (!/^[0-9a-f]{40,64}$/.test(revSha)) return { ...unscored, reason: 'diff-failed' };
      // Preserve pinRev's fork-point-only contract: ancestry/base-tip measurements are not
      // interchangeable with a narrowed two-tree text diff, even with the base pinned to a SHA.
      if (basis.basisKind !== 'merge-base') return { ...unscored, reason: 'diff-failed' };
      diffBase = String(netDiffGit(exec, ['merge-base', '--end-of-options', basis.baseRef, revSha],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }) || '').split('\n')[0].trim();
      if (!/^[0-9a-f]{40,64}$/i.test(diffBase)) return { ...unscored, reason: 'diff-failed' };
      candidate = revSha;
    } catch (err) {
      return { ...unscored, reason: isExecContractError(err) ? 'exec-contract' : 'diff-failed' };
    }
  }
  try {
    // Same guard, same reason — this is the reviewer-facing diff TEXT, off the same caller-supplied candidate.
    // Disable text conversion as well as external diffs: evidence must be the raw patch.
    // #2890-review-r2 finding 2b — `--no-ext-diff`. A `diff.external` in the caller's git config, or a
    // `GIT_EXTERNAL_DIFF` inherited from the developer's environment (delta, difftastic — both common), REPLACES
    // git's own diff output wholesale: verified, a one-line external driver made this return
    // `{text:'HIJACKED — no hunks here\n', scored:true}`. That text now feeds `diffHunks`, the anti-test-gaming
    // scan and the reviewer panel, none of which may read a user-configurable RENDERING of the diff.
    // Deliberately NOT `--text`: unlike the single-file write-time diff, this is a whole-PR diff and forcing
    // binary blobs into it would splat megabytes of asset bytes into the reviewer-facing text (see
    // `diff-hunks.mjs`, where `--text` is right precisely because the payload is one bounded file).
    const text = String(netDiffGit(exec, ['diff', '--src-prefix=a/', '--dst-prefix=b/', '--end-of-options', diffBase, candidate], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) || '');
    if (hasMoreLinesThan(text, NET_DIFF_MAX_LINES)) return { ...unscored, reason: 'too-many-lines' };
    return { text, base: diffBase, rev: candidate, scored: true, ...(revSha ? { revSha } : {}) };
  } catch (err) {
    // the text diff failed even though the basis resolved → caller falls back to `gh pr diff`
    return { ...unscored, reason: isExecContractError(err) ? 'exec-contract' : 'diff-failed' };
  }
}

/**
 * PR #4631 round 7 (toctou-head-binding) — THE one net-diff read whose text is a specific COMMIT's, for every proof that
 * stamps or carries a verdict onto a head SHA (the reviewed-diff marker, the accept-carry, the drain's coverage read).
 * It diffs AT `headSha` — never at the branch name, which can point at another commit by the time it is fetched (a
 * force-push between the PR read and the fetch would bind one commit's diff to another's SHA). `headRef` is only
 * fetched so the commit's objects arrive. `computeNetDiffText` returns the candidate it actually diffed as `rev`, so
 * the read counts only when `rev === headSha`; anything else (a malformed SHA, an absent commit, a throw) is unscored
 * with a `reason`, which every caller already treats as "identity unproven" (fail closed).
 * `pinRev` (#xnqxtdy, the human-clearance carry) additionally resolves the sha once before the diff and returns it as `revSha`.
 * @param {{exec:Function, headSha:string, headRef?:string|null, netDiff?:Function, pinRev?:boolean}} o
 * @returns {{text:string, base:string|null, rev:string|null, scored:boolean, reason?:string}}
 */
export function readNetDiffAtHead({ exec, headSha, headRef = null, netDiff = computeNetDiffText, pinRev = false } = {}) {
  const miss = (reason) => ({ text: '', base: null, rev: null, scored: false, reason });
  if (typeof headSha !== 'string' || !/^[0-9a-f]{40}$/i.test(headSha)) return miss('head-unbound');
  let net;
  try { net = netDiff({ exec, rev: headSha, fetchExtraRefs: headRef ? [headRef] : [], ...(pinRev ? { pinRev: true } : {}) }); } catch { return miss('diff-failed'); }
  if (!net?.scored) return miss(net?.reason || 'unscored');
  if (net.rev !== headSha) return miss('head-mismatch');
  return net;
}

/**
 * #2890-review-r2 finding 3 — THE one place the escalation inputs for a ref are derived, and the only in-repo
 * caller of the `basis` sharing option. Both production call sites (`pr-land.mjs#applyReviewEscalationLabel`
 * and the drain's scoring loop) used to hand-assemble the same four steps — resolve the basis, changed-file
 * shape, diff text, `diffHunksFrom` — and the review found that assembly pinned by NOTHING behavioural:
 * deleting `basis:` from all three call sites failed zero tests, and the only guard on the `diffHunks` mapping
 * was a source-level grep for one literal spelling. Collapsing the assembly into one exported function makes
 * the properties testable AS BEHAVIOUR — the fetch/subprocess count, and "a failed text diff yields
 * `diffHunks:null` while `changedFiles` still populates" — instead of as a regex over two named files.
 *
 * Everything here is exactly what the two call sites did, in the same order:
 *   • ONE `resolveNetDiffBasis` (one `git fetch`, one candidate probe) shared by both helpers below (finding 3
 *     of round 1: independent resolution measured 5 → 11 subprocesses and 1 → 2 network fetches per PR open).
 *   • `computeNetDiffChangedFiles` for the SIZE/blast-radius shape, de-inflated to `baseRev…head` for a stacked
 *     couple (#2390), plus the cumulative `humanBasisFiles` the human gate scores over (#2390-review-fix).
 *   • `computeNetDiffText` for the CONTENT, always cumulative — and `diffHunksFrom` to map it onto
 *     `scoreEscalation`'s `null`-means-NOT-COMPUTED contract (round-1 finding 1). `netDiffText` is returned
 *     whole as well, because the drain reuses that same object for the anti-test-gaming scan.
 * A caller with no clone to read does not call this at all (the drain's `gh pr view --json files` fallback).
 * @param {{exec:Function, remote?:string, base?:string, baseRev?:string|null, rev:string, fetchExtraRefs?:string[]}} o
 * @returns {{changedFiles:string[], diffLines:number, humanBasisFiles:string[], cumulativeDiffLines:number,
 *   scored:boolean, netDiffText:{text:string,scored:boolean,reason?:string}, diffHunks:string|null}}
 */
export function computeNetDiffSignals({ exec, remote = 'origin', base = 'main', baseRev = null, rev, fetchExtraRefs = [], pinRev = false } = {}) {
  const basis = resolveNetDiffBasis({ exec, remote, base, rev, fetchExtraRefs });
  const net = computeNetDiffChangedFiles({ exec, remote, base, baseRev, rev, fetchExtraRefs, basis });
  const netDiffText = computeNetDiffText({ exec, remote, base, rev, fetchExtraRefs, basis, pinRev });
  return {
    changedFiles: net.changedFiles,
    diffLines: net.diffLines,
    humanBasisFiles: net.humanBasisFiles,
    // #3317 — the CUMULATIVE line count, the twin of `humanBasisFiles`. `basis.humanBasis` is the
    // `mergeBase(<remote>/<base>, head)…head` numstat, so this is the merge-base measurement of SIZE, which a
    // stacked/self-declared `baseRev` cannot shrink. It comes off the SAME already-resolved basis as everything
    // else here (no extra subprocess). `scoreEscalation` floors `diffLines` at it. Zero when the basis did not
    // resolve — the same degraded posture the other fields take, and `scoreEscalation`'s `max` then leaves the
    // declared count alone rather than zeroing a real signal.
    cumulativeDiffLines: basis.ok ? basis.humanBasis.diffLines : 0,
    // #3343 — which left side the cumulative basis got (`'merge-base'` | `'ancestry'` | `'base-tip'`), and
    // whether it is the PR's own file set at all. `false` ONLY for the un-narrowed base-tip fallback.
    basisKind: basis.ok ? basis.basisKind : null,
    basisNarrowed: basis.ok ? basis.basisNarrowed !== false : false,
    scored: net.scored,
    netDiffText,
    diffHunks: diffHunksFrom(netDiffText),
  };
}

/**
 * #2901 / #1031 review finding 5 — the NET changed-file list as PLAIN PATHS, off the SAME basis
 * `computeNetDiffText` resolves. This is the list a REVIEWER or a JUROR may cite.
 *
 * WHY THIS EXISTS SEPARATELY FROM `computeNetDiffChangedFiles`. That one is the SCORING path: it returns
 * `parseNumstat` output, which is git's DISPLAY encoding — a rename renders as `a.txt => b.txt`, and a
 * non-ASCII path is C-quoted (`"caf\303\251.txt"`). That is correct for counting lines and it is WRONG for
 * anything that intersects with `gh pr view --json files`, which reports the plain new path: the intersection
 * silently drops those entries, so a rename-only PR yields a ZERO-file list presented as authoritative. A
 * reviewer is then told a real file is not in the PR and dismisses genuine findings on it — strictly worse than
 * the inflated three-dot list this replaced.
 *
 * `--name-only -z` gives plain NUL-separated paths in every case. `--no-renames` is deliberately NOT passed:
 * with it, a rename reports BOTH the old and new path while `gh` reports only the new one, so the intersection
 * loses an entry and the caller's fail-open downgrade fires on every rename-carrying PR. Without it, git
 * reports the new path alone — exactly what `gh` reports.
 *
 * Same `resolveNetDiffBasis`, so the diff text, the score, and this list cannot drift. Never checks out the PR
 * branch (#2336). Degrades to `{ scored:false, paths:[] }` — the caller must then NOT claim a `net` basis.
 *
 * #2952 — additive: the unscored return now also carries `reason` — `'exec-contract'` (the injected `exec` isn't
 * `(cmd, args, opts) => execFileSync(cmd, args, opts)`-shaped — a caller bug to FIX, not license to fall back),
 * `'ref-unresolved'` (neither candidate resolves — legitimately absent, unfixable, correctly falls back), or
 * `'diff-failed'` (the basis resolved but this name-only diff itself then failed). Existing consumers that read
 * only `scored` are untouched.
 * @param {{exec:Function, remote?:string, base?:string, rev:string, fetchExtraRefs?:string[]}} opts
 * @returns {{paths:string[], base:string|null, rev:string|null, scored:boolean, reason?:'exec-contract'|'ref-unresolved'|'diff-failed'}}
 */
export function computeNetDiffPaths({ exec, remote = 'origin', base = 'main', rev, fetchExtraRefs = [], basis: sharedBasis = null } = {}) {
  const unscored = { paths: [], base: null, rev: null, scored: false };
  if (typeof exec !== 'function' || !rev) return unscored;
  // As in `computeNetDiffText`: a basis resolved for another request is refused, never answered from.
  if (sharedBasis && !basisAnswersRequest(sharedBasis, { remote, base, rev })) return { ...unscored, reason: 'basis-mismatch' };
  const basis = sharedBasis || resolveNetDiffBasis({ exec, remote, base, rev, fetchExtraRefs });
  if (!basis.ok) return { ...unscored, reason: basis.reason };
  const { diffBase, candidate } = basis;
  try {
    const raw = netDiffGit(exec, ['diff', '--name-only', '-z', '--end-of-options', `${diffBase}..${candidate}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    const paths = String(raw || '').split('\0').filter(Boolean);
    return { paths, base: diffBase, rev: candidate, scored: true };
  } catch (err) {
    return { ...unscored, reason: isExecContractError(err) ? 'exec-contract' : 'diff-failed' };
  }
}

/**
 * #2290 — POST-LAND WE DERIVED-ARTIFACT REGEN, now owned by the drain (the sole writer to main). Under #2183
 * lanes never commit the derived artifacts (`gen:inventory` → the AGENTS.md inventory block; `gen:reference-index`
 * → src/_data/referenceIndex.json). pr-land used to regen+commit+push them after its own merge (#2182), but
 * pr-land no longer merges — and a non-drain push to main is blocked by the pre-push hook — so the regen MUST run
 * INSIDE the drain. Reuses lane-drain's `DERIVED_REGEN` (imported, lock-step — never a copied array). After a
 * sweep pass that LANDED ≥1 WE (local/cwd) couple, reproduce the artifacts ONCE and, if they changed, commit +
 * push them to main AS THE DRAIN (the push carries `MAIN_PUSH_OK=1`, the same override pr-land's sanctioned
 * main-writes used). WE-only: it skips entirely unless a LOCAL-repo couple landed (a pure frontierui/plateau land
 * regenerates nothing here — those repos have their own artifacts). Best-effort/non-fatal: a generator/commit/push
 * failure is REPORTED, never thrown (the couples already landed). `exec(cmd,args,opts)` is injectable (default the
 * real execFileSync) so this is unit-testable without shelling — the git/npm calls are the I/O boundary.
 * @param {{exec:Function, cwd?:string, landed?:boolean, dryRun?:boolean, remote?:string, base?:string, regenSet?:Array}} o
 * @returns {{ran:boolean, done:string[], failed:{cmd:string,detail:string}[], committed:boolean, pushed:boolean, warning?:string}}
 */
export function regenDerivedOnLand({ exec, cwd = process.cwd(), landed = false, dryRun = false, remote = 'origin', base = 'main', regenSet = DERIVED_REGEN, outputPaths = DERIVED_OUTPUT_PATHS } = {}) {
  const skip = { ran: false, done: [], failed: [], committed: false, pushed: false };
  if (!landed || dryRun || typeof exec !== 'function') return skip;
  const firstLine = (e) => String((e && e.message) || e).split('\n')[0];
  const done = [];
  const failed = [];
  for (const [cmd, ...args] of regenSet) {
    try { exec(cmd, args, { cwd, stdio: ['ignore', 'ignore', 'pipe'] }); done.push([cmd, ...args].join(' ')); }
    catch (e) { failed.push({ cmd: [cmd, ...args].join(' '), detail: firstLine(e) }); }
  }
  if (done.length === 0) return { ran: true, done, failed, committed: false, pushed: false, warning: failed.length ? `derived-artifact regen failed (non-fatal): ${failed.map((f) => f.cmd).join(', ')}` : undefined };
  // What did the deterministic generators change? SCOPE strictly to the known derived-output paths — the drain
  // can run in a checkout carrying UNRELATED dirty tracked files (a concurrent session's in-flight claim), so a
  // bare `git diff --name-only` would sweep those foreign edits into this commit and publish them (the same
  // shared-index hazard `finalizeLand` guards with an explicit pathspec). Intersecting with `outputPaths` means
  // the commit provably carries ONLY `AGENTS.md` / `referenceIndex.json`, whatever else is dirty in the tree.
  let dirty = [];
  try { dirty = String(exec('git', ['diff', '--name-only', '--', ...outputPaths], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) || '').split('\n').filter(Boolean); }
  catch { dirty = []; }
  const changed = dirty.filter((f) => outputPaths.includes(f));
  if (changed.length === 0) return { ran: true, done, failed, committed: false, pushed: false }; // regen was a no-op (derived inputs didn't change)
  try {
    // Explicit pathspec — only these derived files ride the commit (never `git add -A`, and never the broad
    // `git diff` sweep). Mirror pr-land's runRegen commit message + gated main push exactly (#2182).
    exec('git', ['add', ...changed], { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    exec('git', ['commit', '-m', `chore: regen derived artifacts post-land (#2182) [${done.map((c) => c.replace('npm run ', '')).join(', ')}]`], { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    exec('git', ['push', remote, `HEAD:${base}`], { cwd, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, MAIN_PUSH_OK: '1' } });
    return { ran: true, done, failed, committed: true, pushed: true };
  } catch (e) {
    return { ran: true, done, failed, committed: false, pushed: false, warning: `derived-artifact regen committed/pushed FAILED (${firstLine(e)}) — run gen:inventory + gen:reference-index on ${base} + push by hand (no force-push)` };
  }
}

/**
 * #3379 — push a land-time numbering/resolve-on-land commit to main, tolerating a failed push exactly the
 * way `regenDerivedOnLand` above already does for the derived-artifact commit: same `{pushed, warning}`
 * shape, same injectable `exec` (default the real `execFileSync`) so this is unit-testable without shelling.
 *
 * WHY THIS EXISTS (#1664/#1665 stranded a hash each, #3379). Before this extraction, the push lived INLINE
 * in `runCli`, calling the real `execFileSync` directly with no injection seam — so a push failure here had
 * never once been unit-tested, unlike its `regenDerivedOnLand` sibling four hundred lines up, which already
 * had exactly this shape AND a dedicated test for a failed push. Nobody reused it when this numbering push
 * was written (#2288, 2026-07-07); a second, ad-hoc, untestable copy of "commit already made, push it,
 * tolerate failure" was written instead. Worse: the old inline `catch` only ever printed a stderr line, and
 * only `if (!AS_JSON)` — a `--json` caller (the resident drain daemon's own normal invocation) got ZERO
 * signal a fix never reached main. This function's `warning` field is designed to be threaded into the
 * final JSON result (see `numberingWarning` in `runCli`'s returned `result`), so that gap is closed too.
 * @param {{exec:Function, cwd?:string, remote?:string, base?:string, shouldPush:boolean}} o
 * @returns {{pushed:boolean, warning?:string}}
 */
export function pushNumberingOnLand({ exec, cwd = process.cwd(), remote = 'origin', base = 'main', shouldPush = false } = {}) {
  if (!shouldPush || typeof exec !== 'function') return { pushed: false };
  try {
    exec('git', ['push', remote, `HEAD:${base}`], { cwd, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, MAIN_PUSH_OK: '1' } });
    return { pushed: true };
  } catch (e) {
    return { pushed: false, warning: `numbering/resolve committed locally but push FAILED (${String((e && e.message) || e).split('\n')[0]}) — push main by hand` };
  }
}

/**
 * #2348 — resync a DETACHED cwd onto the real just-merged `origin/${base}` before JIT numbering / derived
 * regen read it. `git pull --ff-only` (the block above, in `runCli`) needs an ATTACHED branch with an
 * upstream — the PRIMARY's local `main`. It always errors on a DETACHED HEAD, which is exactly the state
 * every LANE CLONE sits in (the #2183 clone model never checks out a local `main` branch there), so the
 * single-couple fast drain `/pr` (pr-land.mjs) shells FROM a lane clone (#2290) always left the tree at the
 * lane's OWN pre-merge tip — lineage-disconnected from the just-created `origin/${base}` merge commit — and
 * a downstream `push origin HEAD:${base}` was a non-fast-forward the remote silently REJECTED (HEAD is an
 * ANCESTOR of the real tip, never a descendant). That is exactly how #2347 stranded a hash on main via this
 * NORMAL route (distinct from the `--fallback-git` gap #2322 closed) — repro: this session's PR #262.
 *
 * ONLY resyncs when cwd is genuinely DETACHED, OR attached to a STALE `lane/*` branch (#2419 — see below);
 * an attached branch that is `${base}` itself — e.g. the primary's own possibly-diverged `main` — or any
 * other non-`lane/*` branch is left untouched (its existing warn-only behaviour in `runCli` stands). It also
 * carries no TRACKED local edits (never reset a dirty tree), AND HEAD is already an ANCESTOR of
 * `origin/${base}` (#2348 review) — a lane clone can carry MORE local commits than the one couple this pass
 * just landed (e.g. a session already committed a SECOND item's work in the same clone before pushing it);
 * `git checkout --detach` would silently ORPHAN those unpushed commits (reachable only via reflog) the
 * instant HEAD moves off them. Requiring HEAD to already BE reachable from the real merged tip means the
 * detach is always a true no-op rebase-in-place — never a discard. Mirrors pr-land's runHeal/runRegen
 * dirty-probe + detach pattern (#2225), sharing the same `isPostLandTreeDirty` (single source, never a
 * fork), plus the extra ancestor guard runHeal doesn't need (it always runs against a freshly-pushed,
 * single-purpose lane). `exec` is injectable (default the real `execFileSync`) so this is unit-testable
 * without shelling.
 *
 * #2419 — widened beyond the original DETACHED-only trigger: a lane clone can also be left ATTACHED to a
 * STALE `lane/*` branch (a leftover from an earlier rebase-drop or a manual checkout, #2419's root cause —
 * `lane-pool.mjs`'s `acquire` now fixes this at the source with `checkout -B`, but this is the backstop for
 * a lane that is ALREADY stray, or a future regression upstream). `git pull --ff-only` needs an attached
 * branch WITH an upstream; a lane's local `lane/*` branch has none, so the pull silently no-ops and the
 * original detached-only check (`skipped: 'attached'`) let that stale tree through unresynced — the strand
 * this item exists to close. Same dirty/ancestor/detach mechanics either way; only the trigger condition
 * widens.
 * @param {{exec:Function, landedLocal:boolean, localSynced:boolean, remote?:string, base?:string}} o
 * @returns {{resynced:boolean, skipped?:string, detail?:string}}
 */
export function resyncDetachedCwdForLand({ exec, landedLocal, localSynced, remote = 'origin', base = 'main' }) {
  if (!landedLocal || localSynced || typeof exec !== 'function') return { resynced: false, skipped: 'not-applicable' };
  let ref = null;
  try { ref = exec('git', ['symbolic-ref', '-q', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); }
  catch { ref = null; } // throws → HEAD is genuinely detached
  const detached = ref == null;
  const attachedBranch = detached ? null : String(ref).trim().replace(/^refs\/heads\//, '');
  const staleLaneBranch = !detached && /^lane\//.test(attachedBranch); // #2419 — the widened trigger
  if (!detached && !staleLaneBranch) return { resynced: false, skipped: 'attached' };
  let dirty = true;
  try { dirty = isPostLandTreeDirty(exec('git', ['status', '--porcelain', '--untracked-files=no'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })); }
  catch { dirty = true; } // status unreadable → treat as dirty, never reset blind
  if (dirty) return { resynced: false, skipped: 'dirty' };
  try {
    exec('git', ['fetch', remote, base, '--quiet'], { stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (e) {
    return { resynced: false, skipped: 'exec-failed', detail: String((e && e.message) || e).split('\n')[0] };
  }
  try { exec('git', ['merge-base', '--is-ancestor', 'HEAD', `${remote}/${base}`], { stdio: ['ignore', 'ignore', 'ignore'] }); }
  catch { return { resynced: false, skipped: 'unpublished-commits' }; } // HEAD carries commits origin/${base} doesn't — never orphan them
  try {
    exec('git', ['checkout', '--detach', `${remote}/${base}`, '--quiet'], { stdio: ['ignore', 'pipe', 'pipe'] });
    return { resynced: true };
  } catch (e) {
    return { resynced: false, skipped: 'exec-failed', detail: String((e && e.message) || e).split('\n')[0] };
  }
}

/** Synchronous sleep (the CLI is fully synchronous — execFileSync throughout — so the watch loop blocks here
 *  between polls without an event loop). Uses Atomics.wait so it spawns nothing. */
function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Math.max(0, Math.trunc(ms)));
}

const execFileP = execDrainAsync;

// The ordered pool lives in drain-concurrency.mjs; the public export above remains compatible.

/** v2 commits depend on both pinned oids and both ref names; legacy head-only keys never match. */
function prCommitsCacheIdentity(p) {
  return [p?.headRefOid, p?.baseRefOid].every(oid => typeof oid === 'string' && /^[0-9a-f]{40}$/.test(oid))
    && [p?.headRefName, p?.baseRefName].every(ref => typeof ref === 'string' && ref.length > 0)
    ? JSON.stringify(['v2', p.headRefOid, p.baseRefOid, p.headRefName, p.baseRefName]) : null;
}

/** Shared with the disk-cache contract test: versioned kind and full identity digest. */
export function prCommitsCacheKey(repo, p, localSlug = null) {
  const identity = prCommitsCacheIdentity(p);
  return { repo: shaCacheRepo(repo, localSlug), num: p.number,
    sha: identity ? createHash('sha256').update(identity).digest('hex') : null, kind: 'commits-v2' };
}

/** Manifest bodies can change at the same head SHA; an unknown body/identity must remain retryable. */
export function prReadCacheIdentity(p) {
  const identity = prCommitsCacheIdentity(p);
  return identity && typeof p.body === 'string' ? JSON.stringify([identity, p.body]) : null;
}

/**
 * #2417 — cross-pass read cache for the drain's per-PR candidate reads, keyed on `(repo, number, identity)`.
 * Under `--watch` the sweep re-runs every `--interval`s FOREVER; a PR whose head SHA is UNCHANGED since the
 * previous pass reuses its cached commits/manifest only while its body also matches. A changed SHA or body
 * MISSES the cache and re-fetches. PRs absent from the current pass's set are evicted so a long-lived watch's
 * cache tracks the live open set (bounded growth, never a leak).
 *
 * The fetch fans out through `mapWithConcurrency`. Pure + injectable — `keyOf` / `shaOf` / `fetchOne` are
 * supplied by the caller (the sweep wires them to gh), so the cache + fan-out is unit-testable with a fetch
 * counter, proving an unchanged-SHA PR is NOT re-fetched on a second pass (the #2417 acceptance).
 *
 * #2417 review — optional `isDegraded(value)` guards the cross-pass cache against LATCHING an error-path read.
 * When it returns truthy (a swallowed gh error left a spurious `[]`/`null`), the read is used for THIS pass but
 * NOT cached, so the next pass re-fetches instead of serving the degraded read for the whole head-SHA lifetime.
 *
 * @returns {Promise<Map<string,{sha:string|null,value:any,cached:boolean}>>} key → the (possibly cached) read.
 */
export async function fetchPrReadsCached(prs, { cache, keyOf, shaOf, fetchOne, isDegraded, concurrency = 8 } = {}) {
  const present = new Set();
  const entries = await mapWithConcurrency(prs, concurrency, async (p) => {
    const key = keyOf(p);
    const sha = shaOf(p);
    present.add(key);
    const hit = cache.get(key);
    if (hit && sha != null && hit.sha === sha) return [key, { sha, value: hit.value, cached: true }];
    const value = await fetchOne(p);
    // #2417 review — only cache a GENUINELY-SUCCESSFUL read. When `isDegraded(value)` (a swallowed gh error left a
    // spurious `[]` commits / `null` manifest), skip `cache.set` so this pass still USES the best-effort value but
    // the next pass RE-FETCHES — otherwise a transient failure latches a degraded read for the head-SHA lifetime
    // (a latched-liveness regression under `--watch`). Safety is unaffected: the degraded value is the same
    // conservative no-op it was before; only its persistence changes.
    if (!(typeof isDegraded === 'function' && isDegraded(value))) cache.set(key, { sha, value });
    return [key, { sha, value, cached: false }];
  });
  for (const k of [...cache.keys()]) if (!present.has(k)) cache.delete(k); // evict PRs no longer in this pass
  return new Map(entries);
}

/** #2417 — a minimal in-process async mutex (serialize a fragile section that a fan-out would otherwise race). */
function makeAsyncMutex() {
  let tail = Promise.resolve();
  return { run(fn) { const r = tail.then(() => fn()); tail = r.catch(() => {}); return r; } };
}

/**
 * #2412 layer 4 / #3493 — does this candidate's basis (the SAME file set `score` scored blast-radius/gate-self
 * over, #3317) touch an ENGINE-tier trust-chain member? Pure. This is the real `score.basisFiles`-driven
 * computation `runCli`'s one call site would feed `decideReviewGate`'s `engineTier` param — extracted to its
 * own exported, directly-testable function (round-2 #1920 independent review finding: the inline expression
 * had zero coverage anywhere; every test exercised `decideReviewGate`/`isEngineTierPath` with a hand-supplied
 * boolean, never this reduction over a real `basisFiles` list) so a future rename/reshape of `basisFiles`, or a
 * `.every` typo'd in for `.some`, reddens a real test instead of rotting unseen. NOT currently wired into
 * production (see `engineTierForCandidate` and the call site's own comment for the #3493/#2410 sequencing
 * deferral) — this is the tested, ready-to-wire predicate for when that deferral lifts.
 * @param {{basisFiles?: string[]}} score - a `scoreEscalation` result (or anything carrying `basisFiles`)
 * @returns {boolean}
 */
export function basisTouchesEngineTier(score) {
  return (score?.basisFiles || []).some((f) => isEngineTierPath(f));
}

/**
 * #3493 (blockedBy #2410) — the drain's one call site's ACTUAL `engineTier` value, extracted so the current
 * deferral is itself a named, tested thing rather than an inline `false` a future edit could silently drop or
 * silently "fix" without noticing it re-enables enforcement ahead of `#3493`'s own unblock. Returns `false`
 * unconditionally today: no code-level/daemon-reachable writer applies `redteam:accepted` to a live PR yet, so
 * requiring it here would strand every future engine-tier auto-land with no way to satisfy the requirement (see
 * the long comment at the call site in `runCli`). Once `#3493`'s `blockedBy` resolves (`#2410` ships that
 * writer), change this function's body to `return basisTouchesEngineTier(score);` — do not re-inline the
 * computation at the call site.
 * @param {{basisFiles?: string[]}} score - a `scoreEscalation` result
 * @returns {boolean} always `false` until `#3493` unblocks
 */
/**
 * The `gh-error` detail for a failed `gh pr list`: the error's first line PLUS a bounded stderr tail.
 * Also used by the per-PR merge catch to preserve the merge failure's stderr cause.
 * Enqueue errors carry `githubMessage`: preserve that diagnostic verbatim, including multiple lines.
 * `execFile`'s message is only "Command failed: gh pr list …" — the actual cause (secondary rate limit, 401,
 * a crashing wrapper) lives in stderr and was being dropped (live 2026-09-27 ~04:04Z: every drain pass logged a
 * bare gh-error for 20 minutes and nobody could tell it was a GitHub rate-limit storm).
 */
export function ghListErrText(e) {
  if (e?.githubMessage != null) return e.githubMessage;
  const head = String((e && e.message) || e).split('\n')[0];
  const lines = String((e && e.stderr) || '').split('\n').map((l) => l.trim()).filter(Boolean);
  const cause = lines.length ? lines[lines.length - 1].slice(0, 300) : '';
  return cause && !head.includes(cause) ? `${head} — gh: ${cause}` : head;
}

/**
 * Partial merge success exits 0 while JSON `failed` stays populated; `ok` requires a known clean duplicate check.
 * An unknown duplicate check (null), or a failure or a merge call without a clear answer with no landed PRs, exits 2.
 * Duplicates take precedence (exit 3).
 */
export function passExitCode({ dup = [], failed = [], unanswered = [], mergedCount = 0 } = {}) {
  return dup?.length ? 3 : (dup === null || (failed.length + unanswered.length && mergedCount === 0) ? 2 : 0);
}

export function engineTierForCandidate(score) { // `score` names the real future param — unused until #3493 unblocks
  void score;
  return false; // #3493 (blockedBy #2410) — flip to `basisTouchesEngineTier(score)` once unblocked.
}

/**
 * The permission-change hold's `decideReviewGate` input for one scored candidate: did `scoreEscalation` name any
 * file that changes workflow permissions / a sandbox grant / branch-protection config? Pure. Extracted from the
 * `runCli` call site so the score -> gate hand-off is itself a named, tested thing: with it inline, dropping the
 * line or renaming `signals.permissionChange` left every test green while the drain went back to merging a bare
 * accept on a permission-change PR (the #4318 failure) - PR #4446 review.
 * @param {{signals?: {permissionChange?: string[]}}} [score] a `scoreEscalation` result
 * @returns {boolean}
 */
export function permissionChangeForCandidate(score) {
  const files = score?.signals?.permissionChange;
  return Array.isArray(files) && files.length > 0;
}

/**
 * The full input object `runCli` hands `decideDrainReviewGate` for one candidate. Pure. One named place for every
 * score-derived gate input (`escalate`, `humanRequired`, `engineTier`, `permissionChange`) so a new signal cannot be
 * scored yet silently never reach the gate, and a test can drive a real `scoreEscalation` result straight through.
 * @param {{score: object, labels: any, deviation?: string|null, netScored?: boolean, humanPinned?: boolean}} candidate
 */
export function drainGateInputs({ score, labels, deviation = null, netScored = false, humanPinned = true }) {
  return {
    escalate: score.escalate, humanRequired: score.humanRequired, labels,
    // 6027: unknown pin evidence retains review:human, even beside a fresh scored net diff.
    humanScoreFresh: netScored === true, humanPinned: humanPinned !== false,
    engineTier: engineTierForCandidate(score), deviation,
    permissionChange: permissionChangeForCandidate(score),
    unreviewableDiff: score.unreviewableDiff === true,
  };
}

/** Best-effort removal after the pending label is applied or already present. Dry runs never write. */
export function removeDeescalatedHumanLabels({ gate, labels, dryRun, pr, repo, applyOk = false }, { exec = execFileSync } = {}) {
  const removed = [];
  // Fail closed: only an explicit applyOk===true (review:pending applied or already present) lets the hold go.
  if (!gate.deescalatedHuman || dryRun || applyOk !== true) return removed;
  for (const label of (gate.removeLabels || []).filter((l) => hasReviewLabel(labels, l))) {
    try {
      exec('gh', ['pr', 'edit', String(pr), ...(repo ? ['--repo', repo] : []), '--remove-label', label],
        { stdio: ['ignore', 'ignore', 'pipe'] });
      removed.push(label);
    } catch { /* label best-effort */ }
  }
  return removed;
}

/**
 * Apply the park label before releasing a de-escalated human hold, recording the verdict before any add.
 * @returns {{added: boolean, removed: string[]}} Successful label writes only; dry runs never write.
 */
export function applyDrainParkLabel({ gate, labels, dryRun, pr, repo, onBeforeAdd, onLabelNotFound }, { exec = execFileSync } = {}) {
  let added = false;
  if (dryRun || !gate.applyLabel) return { added, removed: [] };
  let applyOk = true; // already present => nothing to add
  if (shouldApplyReviewLabel(gate.applyLabel, labels)) {
    onBeforeAdd?.();
    const addOnce = () => exec('gh', ['pr', 'edit', String(pr), ...(repo ? ['--repo', repo] : []), '--add-label', gate.applyLabel],
      { stdio: ['ignore', 'ignore', 'pipe'] });
    try {
      try { addOnce(); }
      catch (err) {
        // A memoised label deleted on GitHub: heal (forget + re-mint) and retry once, so no PR goes unlabelled.
        if (!onLabelNotFound || !isLabelNotFoundError(err) || !onLabelNotFound(gate.applyLabel)) throw err;
        addOnce();
      }
      added = true;
    } catch { applyOk = false; /* label best-effort */ }
  }
  // Never leave a PR with neither label if the pending add fails.
  const removed = removeDeescalatedHumanLabels({ gate, labels, dryRun, pr, repo, applyOk }, { exec });
  return { added, removed };
}

/**
 * PURE: turn a failed `gh pr list` exec error into `{kind, text, hint}`. `gh`'s own STDERR is the reason; the
 * error's `message` is only "Command failed: gh pr list …". Live-caught 2026-09-27: four drain passes in a row
 * logged just that first line (the old `.split('\n')[0]`), so the real cause — installation GraphQL rate
 * limit, a stale token, a timeout — was lost and every failure read "is gh authenticated?".
 * @param {{stderr?:string|Buffer, message?:string, killed?:boolean, signal?:string, code?:any}|string} e
 */
export function describeGhListError(e) {
  if (e && e.unreadable) return { kind: 'unreadable', text: String(e.message).split(/\r?\n/)[0].slice(0, 400), hint: 'a paged open-PR read failed (e.g. HTTP 504) — retryable; the repo is skipped as UNREADABLE this pass, never read as 0 candidates', retryable: true };
  const stderr = String((e && e.stderr) || '').split('\n').map((l) => l.trim()).filter(Boolean);
  const message = String((e && e.message) || e || '').split('\n')[0];
  const text = (stderr.find((l) => !/^\(node:\d+\)|DeprecationWarning|--trace-deprecation/.test(l)) || message).slice(0, 400);
  const all = `${stderr.join(' ')} ${message}`;
  if (e && (e.killed || e.signal === 'SIGTERM' || e.code === 'ETIMEDOUT')) return { kind: 'timeout', text, hint: 'gh did not answer in time (load or network)' };
  if (/rate limit|secondary rate|abuse detection/i.test(all)) return { kind: 'rate-limited', text, hint: 'the token\'s API bucket is exhausted — the pass retries after backoff; read the REAL GraphQL bucket with `gh api graphql -f query="{rateLimit{remaining resetAt}}"` (NOT `gh api rate_limit`, whose graphql entry is not the App installation\'s bucket — #gh-graphql-budget)' };
  if (/HTTP 401|Bad credentials|authentication|not logged in|gh auth login/i.test(all)) return { kind: 'auth', text, hint: 'is gh authenticated? (stale GH_TOKEN / App token?)' };
  if (/Unknown JSON field/i.test(all)) return { kind: 'bad-json-field', text, hint: 'a --json field this gh version does not know' };
  if (/Could not resolve|HTTP 5\d\d|connection|timed out|EOF/i.test(all)) return { kind: 'network', text, hint: 'GitHub/network error — transient' };
  return { kind: 'unknown', text, hint: 'is gh authenticated?' };
}

// ── CLI boundary ───────────────────────────────────────────────────────────────────────────────────────
const IS_CLI = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
let siblingClonesChecked = false;
let siblingProvisionFailures = [];
if (IS_CLI) main(process.argv.slice(2)).catch((e) => { process.stderr.write(`merge-ai-prs ✗ ${String(e && e.stack || e)}\n`); process.exit(1); });

/** One pass. A `--this-repo` pass sets GH_REPO for its own calls; the caller's value is there again when it has ended. */
export async function main(argv, { env = process.env, stdout = process.stdout, exit = process.exit } = {}) {
  const ghRepo = process.env.GH_REPO;
  try { return await runPass(argv, { env, stdout, exit }); }
  finally { if (ghRepo === undefined) delete process.env.GH_REPO; else process.env.GH_REPO = ghRepo; }
}

async function runPass(argv, { env, stdout, exit }) {
  const flags = parseArgvFlags(argv);
  // Keep the real CLI's synchronous flush before exit; fixtures supply a memory sink.
  const writeStdout = text => stdout === process.stdout ? writeAllSync(1, text) : stdout.write(text);
  // #3866 (ratified) — opt-in only: a no-op unless WE_GITHUB_APP_* is configured, in which case every `gh`
  // call this drain run makes draws from the App installation's own rate-limit bucket instead of the
  // operator's personal one. Awaited HERE, before any gh work, so a fresh env var is in place for even the
  // very first discovery call; a `--watch` run re-checks at the top of every pass (see the watch loop). See
  // github-app-auth-env.mjs's own header for why this lives outside gh-throttle.mjs.
  // PR #5729 — the drain is a daemon: install the gh refusal shim (or refuse) before any gh call.
  await ensureFreshGithubAppEnv({ log: console, perOwner: true, daemon: !isCiReadonlyDryRun(env, argv) });
  // #4308 — the drain CLI's one-off overlap-yield overrides (`--overlap-yield`/`--no-overlap-yield`/
  // `--overlap-yield-window=<n>`, env `WE_DRAIN_OVERLAP_YIELD`). A usage error (conflicting flags, a bad env
  // value) throws here and is caught by this file's own top-level `main(...).catch(...)` — an ordinary CLI
  // usage-error exit, not a drain failure.
  const overlapYieldOverrides = parseOverlapYieldOverrides({ argv, env });
  process.stderr.write(`${formatOverlapYieldOnlyToEnqueueableSetting(resolveOverlapYieldOnlyToEnqueueableSetting({ argv, env }))}\n`);
  process.stderr.write(`${formatOverlapYieldRequiresLandableSetting(resolveOverlapYieldRequiresLandableSetting({ argv, env }))}\n`);
  const AS_JSON = !!flags.json;
  const DRY_RUN = !!flags['dry-run'];
  const REQUIRED = typeof flags.check === 'string' ? flags.check : 'test';
  // #2290 — `--only=<pr>` (alias `--couple=<pr>`, and the legacy `--pr=<pr>`) scopes the sweep to ONE PR: the
  // single-couple FAST DRAIN that /pr (pr-land) and /finish (lane-resume) shell so they still feel instant
  // while the drain stays the sole writer to main. Same gated land path as a full sweep, just number-filtered.
  const onlyPr = flags.only != null ? String(flags.only) : (flags.couple != null ? String(flags.couple) : (flags.pr != null ? String(flags.pr) : null));
  const fastDrain = onlyPr != null ? resolveFastDrainScopeSetting() : { scope: 'full' };
  if (onlyPr != null) process.stderr.write(`${fastDrain.line}\n`);
  const fastDrainListing = onlyPr != null ? resolveFastDrainListingSetting() : { listing: 'live' };
  const listingSnapshot = onlyPr != null && fastDrainListing.listing !== 'live' && typeof flags['listing-snapshot'] === 'string' ? flags['listing-snapshot'] : null;
  if (onlyPr != null) process.stderr.write(`${fastDrainListing.line}\n`);
  // #2683 — the target repo for `--only=<pr>`. PR numbers are per-repo (WE #12 ≠ FUI #12), so a bare `--only=12`
  // on the DEFAULT constellation scope would match a same-numbered PR in EVERY repo. `--only-repo=<slug>` names
  // the ONE repo the target lives in; absent, the target defaults to the LOCAL (cwd) repo. The full REPOS scope
  // is still listed for the cross-repo ordering context (`collectOpenPrContext` → `extraOpenItems`), so the fast
  // drain sequences blockedBy against the whole constellation while merging exactly one PR. Legacy `/pr`+`/finish`
  // callers pass `--only=<n> --this-repo` (REPOS=[cwd], no `--only-repo`) → the single cwd PR, unchanged.
  const onlyRepo = typeof flags['only-repo'] === 'string' && flags['only-repo'].trim() ? flags['only-repo'].trim() : null;
  const base = typeof flags.base === 'string' ? flags.base : null;
  // #2188 — the drain↔/merge convergence: `--label ready-to-merge` scopes the sweep to producer-completed PRs
  // (the F1 signal), so this ONE lander serves both `/merge` (bare = every AI PR) and `/drain` (label-scoped +
  // manifest-ordered). Omit → the legacy sweep-all behaviour, unchanged.
  const label = typeof flags.label === 'string' ? flags.label : null;
  // The operator's exact `--label` and `--base` selection, client-side (#no-label-search, #4108). One predicate for
  // the listing and the --from-green-event shortcut, so cached admission never selects a PR the listing would not.
  const operatorSelects = (r) => filterOpenPrsByBase(filterOpenPrsByLabel([r], label).prs, base).length > 0;
  // #2194 — /drain converges onto this lander: `--watch` turns the one-shot sweep into the long-lived monitor
  // (`/drain watch`), re-sweeping on `--interval=N`s and landing each PR the instant it goes green.
  const { watch: WATCH, intervalSec: INTERVAL, maxIdle: MAX_IDLE, untilBatchesIdle: UNTIL_BATCHES_IDLE, batchIdleDebounce: BATCH_DEBOUNCE } =
    parseWatchOpts({ watch: flags.watch, interval: flags.interval, maxIdle: flags['max-idle'], untilBatchesIdle: flags['until-batches-idle'], batchIdleDebounce: flags['batch-idle-debounce'] });
  // #2330 — the active-progress feed the batch-aware exit reads. The feed is a dev-only artifact the website's
  // Active-work tab reads; it lives at <repo>/_site/active-progress.json and is written by
  // `scripts/dev/active-progress-watch.mjs` (which must be running for the signal to exist — a drain-only
  // session should point `--batch-feed` at the primary checkout's copy). Absent/stale ⇒ the watch keeps polling.
  const BATCH_FEED = typeof flags['batch-feed'] === 'string' ? flags['batch-feed'] : join(resolve(dirname(fileURLToPath(import.meta.url)), '..'), '_site', 'active-progress.json');
  // #2330 review (3) — `--batch-feed-stale-sec` should comfortably EXCEED the dev watcher's write cadence
  // (active-progress-watch writes ~every 4s) so a fresh-but-quiet feed never reads as stale (that direction is
  // safe — it keeps watching — but defeats the exit). The 30s default clears the 4s cadence with wide margin;
  // it is independent of `--interval` (they merely share a 30s default value).
  const BATCH_FEED_STALE_MS = (Number.isFinite(Number(flags['batch-feed-stale-sec'])) && Number(flags['batch-feed-stale-sec']) > 0 ? Number(flags['batch-feed-stale-sec']) : 30) * 1000;
  // #2449 — the WHOLE-PROCESS drain lease (#2391) is ALWAYS-ON for full/label sweeps and watches (see
  // decideDrainLeaseGate — closes #2424, ratifies #2443). `--hold-drain-lease` (#2395) is accepted as a
  // legacy no-op alias (holding is the default now); `--no-drain-lease` is the explicit escape hatch; and
  // `--under-lease=<owner>` (or the DRAIN_UNDER_LEASE env) declares this run a CHILD of the resident drain
  // daemon that already holds the lease (#2449) — run without acquiring, the parent owns the heartbeat.
  const NO_DRAIN_LEASE = !!flags['no-drain-lease'];
  const UNDER_LEASE = (typeof flags['under-lease'] === 'string' && flags['under-lease']) ? flags['under-lease'] : (env.DRAIN_UNDER_LEASE || null);
  // #2395 — `--max-runtime-min=N`: a wall-clock lifetime cap on a `--watch` monitor. The bounded-max-lifetime
  // backstop push-at-close needs: when its detached drain has no batch feed, `--until-batches-idle` is INERT
  // and would poll forever, so this hard-stops the watch after N minutes regardless of idle/feed state. 0/unset
  // ⇒ no cap (Ctrl-C / the idle bounds decide). Correctness holds if it fires: the deferred sweep is the backstop.
  const MAX_RUNTIME_MS = (Number.isFinite(Number(flags['max-runtime-min'])) && Number(flags['max-runtime-min']) > 0) ? Number(flags['max-runtime-min']) * 60_000 : null;
  // #2198 — rebase-drop the shared `.lane-manifest.json` on land (ON by default; `--no-rebase-drop` disables).
  const REBASE_DROP = flags['no-rebase-drop'] ? false : true;
  // #2371 — safe-content rebase-drop: when the manifest-only resolver (#2198) finds a REAL (non-manifest)
  // conflict, retry with the wider content resolver — auto-resolves it ONLY if every conflicting hunk is
  // non-overlapping (disjoint base-line ranges; a genuine overlapping edit still skips to `/finish`). ON by
  // default whenever REBASE_DROP is; `--no-rebase-drop` disables both (mirrors the manifest resolver's own
  // guard), `--no-content-rebase-drop` disables just this wider step.
  const CONTENT_REBASE_DROP = REBASE_DROP && !flags['no-content-rebase-drop'];
  // #2222 — pre-check id-collision self-heal (ON by default; `--no-heal-collision` disables). Before merging, a
  // certified PR whose NEW backlog item reuses an id already on main fails the required `test` check (`ids must
  // be unique`) — the merge blocks, so the post-merge heal (#2071) never runs. This renumbers the incoming new
  // item to a free GAP id and rebuilds the lane tip, so CI re-runs green and it lands on a later pass. Local
  // repos only (pure git plumbing needs the local clone).
  const HEAL_COLLISION = flags['no-heal-collision'] ? false : true;
  // #2230 — re-poll the label-scoped one-shot once to absorb the `ready-to-merge` index-propagation lag.
  const EXPECT = flags.expect != null && Number.isFinite(Number(flags.expect)) ? Number(flags.expect) : null;
  const REPOLL_SEC = Number.isFinite(Number(flags['repoll-delay'])) && Number(flags['repoll-delay']) >= 0 ? Number(flags['repoll-delay']) : 4;
  // #2216/#2421 — before a label-scoped sweep, bring every open producer PR's ci-lifecycle label to CI truth:
  // green-but-unlabelled → `ready-to-merge` (a `pr-land --label-on-green` that timed out left it stranded,
  // #2216's original scope), PLUS the #2281-ratified total coverage — `checking`/`ci:failed`/`blocked` — so no
  // ci-lifecycle state is ever left to be inferred from a label's absence. ON by default for the label-scoped
  // drain (it IS the reconcile point); `--no-reconcile-labels` disables both. Under `--watch` this re-labels
  // each interval — self-healing, with no human step and no per-check-tick `pr-land` write.
  const RECONCILE = reconcileWouldRunFor(argv); // #2859 — single source: scripts/lib/reconcile-predicate.mjs
  // #xc7p3q9 (R2) — the operator escape hatch (symmetric to --no-review-escalation): force the couple gate to
  // treat the open-PR context as COMPLETE, so a genuinely-stuck queue has a lever short of editing the script.
  const ASSUME_COMPLETE_CONTEXT = !!flags['assume-complete-context'];
  // #2171 — DETERMINISTIC review-escalation rubric: before merging a ready PR, score it (blast radius, size,
  // dismissed pre-PR findings, cross-repo couple); an escalated PR PARKS ALIVE (labelled
  // review:pending, SKIPPED — non-blocking, the queue keeps flowing) until a reviewer applies review:accepted.
  // ON by default for a label-scoped drain. #xlno40g — there is NO random/sampling floor: a PR reaches a
  // reviewer only for a real reason, never a dice roll (random sampling was found to have no value).
  // #2423 — the RELIEF VALVE. `--no-review-escalation=<pr#>` (repeatable + comma-separated) is the PER-PR form:
  // it waives ONLY the named PR's agent-reviewable review:pending park (via `applyEscalationRelief` below), and
  // the rubric stays LIVE for every OTHER candidate — so REVIEW_ESCALATION is driven off `!passWide`, NOT flag
  // presence, and a scoped run keeps fresh gate-self/human-required detection firing for the rest of the pass.
  // A BARE `--no-review-escalation` is the legacy PASS-WIDE waiver (`passWide` → escalation off, whole pass);
  // it still works but is DEPRECATED — warned loudly below, pointing at the per-PR form.
  const escalationRelief = parseNoReviewEscalation(argv);
  const REVIEW_ESCALATION = label && !escalationRelief.passWide;
  if (escalationRelief.passWide && !AS_JSON) {
    process.stderr.write('  ⚠ --no-review-escalation (bare) is DEPRECATED: it waives the escalation rubric PASS-WIDE — EVERY candidate this pass merges unscored, incl. a fresh gate-self diff. Prefer the per-PR form --no-review-escalation=<pr#> (repeatable, comma-separated) to relieve just the stuck PR while the rubric stays live for the rest (#2423).\n');
  }
  // #2257 — the ONE /drain lander sweeps all 3 constellation repos. Derive the local repo slug from origin
  // (used to keep git-side ops — manifest read, rebase-drop, local-main sync — scoped to the local clone), then
  // resolve the repo set: `--repos=a,b` (explicit) / `--this-repo` (scoped single-repo) / neither → the
  // constellation (the #2287 default; `--all-repos` is accepted as a harmless no-op alias of the default).
  const localSlug = localRepoSlug(); // #3440 — also THIS run's whole-process drain-lease repoKey (below)
  // `gh` without --repo follows GH_REPO, and without that a default remote of its own, which need not be origin. A pass
  // over this checkout reads, writes and merges in this checkout's repository only, so it names it in both cases.
  if (flags['this-repo']) {
    if (!localSlug && !DRY_RUN) throw new Error("--this-repo: the repository of this checkout's origin could not be read, so nothing is merged");
    if (localSlug) {
      process.env.GH_REPO = localSlug;
      if (env !== process.env) env = { ...env, GH_REPO: localSlug };
    }
  }
  const REPOS = resolveRepos({ repos: typeof flags.repos === 'string' ? flags.repos : null, singleRepo: !!flags['this-repo'], self: localSlug });
  // #xc7p3q9 (Fix 1 / B8) — the CONTEXT repo set for `collectOpenPrContext` is the FULL constellation, UNION'd
  // with REPOS, regardless of `--only`/`--repos`/`--this-repo` narrowing. The couple gate reads carrier HEALTH
  // (held / nameable / degraded) out of this blind context, so a WE carrier NARROWED out of a `--repos=<impl>` /
  // `--this-repo` candidate sweep is STILL visible here — its coupled impl half joins it and defers if it is held,
  // instead of orphan-landing past a hidden held carrier. `resolveContextRepos` canonicalizes the local repo so
  // it is never listed twice (B8). For the common full-constellation drain (REPOS === the constellation) this is a
  // no-op — no extra listings.
  const CONTEXT_REPOS = resolveContextRepos(REPOS, localSlug);
  let fastContextRows = null;
  // #2458 — THIS run's repo scope (`null` = the cwd repo → normalize to localSlug), recorded in the drain
  // lease so a differently-scoped launch can tell whether the holder actually covers its repos.
  const leaseScope = [...new Set(REPOS.map((r) => r || localSlug).filter(Boolean))].sort();
  const repoFlag = (repo) => (repo ? ['--repo', repo] : []);      // a slug → scope the gh call; null → cwd repo
  // Provisioning receives the memo identity as --repo. Match implicit PR edits: honour GH_REPO, then
  // let gh resolve its default remote (which may differ from origin). Resolve once, only when needed;
  // use the URL so a remote on another GitHub host keeps its identity too. Never guess on a failed read.
  let implicitLabelRepo;
  const memoRepo = (repo) => {
    if (repo || env.GH_REPO) return repo || env.GH_REPO;
    if (!implicitLabelRepo) {
      implicitLabelRepo = execFileSync('gh', ['repo', 'view', '--json', 'url', '--jq', '.url'],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 30_000, maxBuffer: 64 * 1024 }).trim();
      if (!implicitLabelRepo) throw new Error('Cannot resolve implicit label repository');
    }
    return implicitLabelRepo;
  };
  const KNOWN_LABEL_META = { ...REVIEW_LABEL_META, ...CI_LIFECYCLE_LABEL_META };
  // Not-found on a label write: drop the stale memo entries, re-mint, report whether a retry is worthwhile.
  const healLabelNotFoundIn = (repo) => (name) => {
    const meta = KNOWN_LABEL_META[name];
    if (!meta) return false;
    labelEnsurer.forget(memoRepo(repo), name);
    ensuredLabels.delete(`${repo || 'cwd'}::${name}`);
    labelEnsurer.ensure(memoRepo(repo), name, meta);
    return true;
  };
  const addPrLabel = (repo, num, label) => {
    const add = () => execFileSync('gh', ['pr', 'edit', String(num), ...repoFlag(repo), '--add-label', label], { stdio: ['ignore', 'ignore', 'pipe'] });
    try { add(); }
    catch (err) { if (!isLabelNotFoundError(err) || !healLabelNotFoundIn(repo)(label)) throw err; add(); }
  };
  // #gh-graphql-budget — the merge-candidate list's `--limit`: sized off the shared snapshot's real open count
  // (read-only, no gh call); the old 100 when there is no snapshot to size from (first pass, tests, cwd repo).
  const candidateListLimit = (repo) => { const n = repo ? snapshotOpenCount(repo) : null; return n == null ? 100 : Math.min(100, nextLimit(n)); };
  const isLocalRepo = (repo) => repo == null || repo === localSlug; // git-side ops only run against the local clone
  const fastContextEnabled = REPOS.some(isLocalRepo) && useFastDrainContext({ onlyPr, fromGreenEvent: flags['from-green-event'], fromCatchUp: flags['from-catch-up'], listingSnapshot, onlyRepo, localSlug, ...fastDrainListing });
  const isFastDrainTarget = (repo, p) => REPOS.includes(repo) && matchesOnlyTarget({ prNumber: p.number, onlyPr, repo, onlyRepo, isLocal: isLocalRepo(repo), repoCount: REPOS.length });
  const fastDrainPrs = (repo, prs) => filterToFastDrainTarget(prs, { onlyPr, scope: fastDrain.scope, isTarget: (p) => isFastDrainTarget(repo, p) });
  const repoTag = (repo) => (repo && repo !== localSlug ? `${repo.split('/').pop()}#` : '#'); // display prefix per PR
  // #2262 — under `--watch`, `sweepOnce()` (below) runs every `--interval`s FOREVER; memoize which (repo, label)
  // pairs this process has already ensured exist so a long-lived watch doesn't `gh label create` the same
  // review:* labels every single pass (wasted round-trips on an idempotent one-time mint).
  const ensuredLabels = new Set();
  // perf item 6 — the in-process memo above dies with each drain process; persist it (keyed by repo, with a TTL)
  // so a restarted or one-shot drain does not re-mint labels every pass. A not-found on a label write forgets the
  // entry and re-mints it (`healLabelNotFoundIn`), so a label deleted on GitHub is created again exactly when needed.
  const labelEnsurer = createLabelEnsurer({
    path: env.WE_DRAIN_LABEL_MEMO_PATH || join(homedir(), '.claude', 'conveyor', 'drain-label-memo.json'),
    run: (args, repo) => execFileSync('gh', [...args, ...(repo && !repo.startsWith('cwd:') ? ['--repo', repo] : [])], { stdio: ['ignore', 'ignore', 'pipe'] }),
  });

  // #2263 — a SIBLING clone of a non-local constellation repo (`../frontierui`, `../plateau-app` next to this
  // WE clone) lets the rebase-drop plumbing rebuild THAT repo's lane tip too, instead of leaving every
  // CONFLICTING/BEHIND frontierui/plateau-app PR for its author. Best-effort + read-only-check: a repo whose
  // sibling directory is still missing after the startup repair falls back to the prior skip.
  const siblingCloneDir = (repo) => {
    if (isLocalRepo(repo)) return null;
    const name = siblingCloneName(repo);
    if (!name || siblingProvisionFailures.some(row => row.name === name)) return null;
    const status = siblingCloneStatus({ cwd: process.cwd() }).find(row => row.name === name);
    return status?.present ? status.dir : null;
  };
  const siblingCloneReason = repo => {
    const name = siblingCloneName(repo);
    return siblingProvisionFailures.find(row => row.name === name)?.reason
      ?? siblingCloneStatus({ cwd: process.cwd() }).find(row => row.name === name)?.reason
      ?? 'unknown constellation sibling';
  };

  // #2313 — post (or skip, if already posted) a drain reason comment on a PR. Best-effort: a `gh` miss never
  // fails the sweep. Reads the PR's existing comments once per call (only called for park/skip verdicts, not
  // every open PR) so a `--watch` loop dedupes on the SAME (kind, reason) with no extra state to maintain.
  // `auditLine` (xnsk54v follow-up) — the optional `manifestAuditLine` recording the escalation-sensitive
  // manifest values this verdict ACTED ON. Threaded into both the dedupe check and the posted body so an
  // unchanged decision de-dupes (idempotent) while a body-edited manifest value posts a fresh, timestamped
  // record — the tamper trail. It is ancillary to the reason (`reasonText` still gates posting), never the
  // sole trigger for a comment.
  // #3308 — the PR's comments, read once. Extracted from `postDrainReasonComment` so the land path can read
  // the durable review records and the dedupe check off the SAME complete-thread read. Best-effort: a failed
  // or incomplete read yields `read: false`, which the caller must treat as "could not read", never as
  // "there are none" — see the land-path call site.
  const fetchPrComments = (repo, num) => {
    try {
      const comments = readCompletePrComments(num, {
        repo: repo || localSlug,
        exec: (file, args, opts) => execFileSync(file, args, { ...opts, maxBuffer: PR_COMMENTS_MAX_BUFFER }),
      });
      return { comments, read: true };
    } catch { return { comments: [], read: false }; }
  };

  const postDrainReasonComment = (repo, num, kind, reasonText, auditLine, preread = null) => {
    if (DRY_RUN || !reasonText) return false;
    const fetched = Array.isArray(preread) ? { comments: preread, read: true } : fetchPrComments(repo, num);
    // A failed read is "could not read", never "there are none": posting on a blind read is what spammed #4017.
    if (!fetched.read) return false;
    const comments = fetched.comments;
    if (hasDrainReasonComment(comments, kind, reasonText, auditLine)) return false;
    try { execFileSync('gh', ['pr', 'comment', String(num), ...repoFlag(repo), '--body', buildDrainReasonComment(kind, reasonText, auditLine)], { stdio: ['ignore', 'ignore', 'pipe'] }); return true; }
    catch { return false; }
  };

  // One held-park comment per PR: edited in place when the reason changes, no write when unchanged.
  const upsertHeldParkComment = (repo, num, reasonText) => {
    if (DRY_RUN || !reasonText) return false;
    const fetched = fetchPrComments(repo, num);
    if (!fetched.read) return false;
    const plan = planHeldParkUpsert(fetched.comments, reasonText);
    try {
      if (plan.action === 'post') { execFileSync('gh', ['pr', 'comment', String(num), ...repoFlag(repo), '--body', buildDrainReasonComment('park', reasonText)], { stdio: ['ignore', 'ignore', 'pipe'] }); return true; }
      if (plan.action === 'edit') { execFileSync('gh', ['api', '-X', 'PATCH', `repos/${repo || '{owner}/{repo}'}/issues/comments/${plan.commentId}`, '-f', `body=${buildDrainReasonComment('park', reasonText)}`], { stdio: ['ignore', 'ignore', 'pipe'] }); return true; }
    } catch { /* best-effort */ }
    return false;
  };

  // xvzc4v4 (merge-safety review, bug 1) — the SAME fields `classifyPr` scored at pass-start (labels,
  // statusCheckRollup, mergeable, mergeStateStatus, baseRefName, body) plus `commits` (the AI-generated gate),
  // read FRESH right before merging. A `gh` miss (or a malformed/numberless reply) returns `null`, which
  // `revalidateForMerge` below treats as "cannot confirm — do not merge" (fail closed), never as "still fine".
  // Its `headRefOid` is also the ONE head read the merge site uses — for the `--match-head-commit` pin and the
  // #2412 merge-trace comment alike (a separate best-effort head read used to feed both, and when it missed the
  // pin was silently dropped; xvzc4v4 advisory fix). `author` is deliberately absent, as in the pass-start
  // listing: `classifyPr`'s AI gate reads each commit's own `authors` (from `commits`), never the PR author.
  const resolveChecks = (repo, pr) => resolveRequiredCheck(pr, {
    repo, requiredCheck: REQUIRED,
    onDeferred: (reason) => process.stderr.write(`  ⚠ ${repoTag(repo)}${pr.number} ${reason}\n`),
  });
  const resolvedMergePolicy = resolveDrainMergePolicy({ dryRun: DRY_RUN });
  // xym8nt4 — this pass's published main-red repair PRs (local numbers), always from the LIVE red-main signal
  // (fast path, pass start, then the red-main hold below), never from a cached candidate. A card group never holds
  // one, never shields it from rebase/repair, and dissolves when it needs the group's card: red main holds the
  // combined PR, so either hold would deadlock both.
  let passMainFix = new Set();
  const isMainFix = (c) => isLocalRepo(c?.repo) && passMainFix.has(Number(c?.num));
  const mainFixFrom = (sig) => new Set(sig?.red ? (sig.fixPrs || []).map(Number).filter(Number.isInteger) : []);
  const mergeStrategy = createDrainMergeStrategy({ resolved: resolvedMergePolicy, dryRun: DRY_RUN, quiet: AS_JSON, isLocalRepo, localSlug, isMainFix, env,
    withLock: (fn) => withLandWriteLock(fn, { runUnlockedOnContention: false }), primary: resolvePrimaryPath(process.cwd(), { flag: flags.primary, env: env.WE_PRIMARY }) }); // xtpxusq — logs strategy + source once per pass
  // Load after the drain graph evaluates: a static edge races pr-stack's deferred
  // claim-reader import and leaves concurrent Vite imports unresolved.
  const { createMqFailureRouteQueue } = await import('./lib/drain-mq-failure-recovery-io.mjs');
  const mqFailureRoutes = createMqFailureRouteQueue({ log: line => process.stderr.write(`${line}\n`) });
  const prestageCache = createPrestageCache();
  function enqueueWithSameHeadGuard(c, sha, options, approvedHeadHold, shadow, routeQueue) {
    // Admission must precede same-head recovery, which can update the branch.
    const refusal = assertCapability(c.repo ?? localSlug, 'review');
    if (refusal) return { enqueued: false, ...refusal, reason: refusal.why };
    // Live manual retries pass the guard and retain the strategy's already-queued bookkeeping.
    const refresh = DRY_RUN ? undefined : createMqSameHeadRefreshOptions({ store: mqSameHeadRefreshStore,
      approvedHeadHold, repo: c.repo ?? localSlug, pr: c.num, head: sha,
      // Refresh mutates the branch before enqueue runs. Reuse its authorization gates here,
      // with fresh evidence at H, before the refresh's label read or once-per-head claim.
      enqueueAllowed: () => {
        const repo = c.repo ?? localSlug;
        const exec = createMqLiveReader();
        const gh = args => exec('gh', args, { encoding: 'utf8', timeout: 60_000,
          maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'], throttle: { personalRoute: false } });
        const log = line => process.stderr.write(`  ${line}\n`);
        try {
          const comments = readCompletePrComments(c.num, { repo, exec });
          if (!Array.isArray(comments)) throw Error('complete comments unreadable');
          const safety = readDrainQueueSafety({ log });
          if (safety.value.waitForRedTeamBeforeEnqueue) {
            const evidence = readDrainRedTeamEvidence({ repo, pr: c.num, head: sha });
            const standingRuling = standingRulingScope({ repo, pr: { number: c.num, headRefOid: sha, comments } }, {
              readRuling: slug => readStandingRuling(slug, { readIssues: target => readOperatorIssues(target, { gh }) }),
              cardOnly: target => headIsCardOnly(target, { belongs: identity => headBelongsToPr(identity, { gh }) }),
              unedited: target => readUneditedCommentIds(target, { gh }),
            });
            if (redTeamEnqueueHold({ ...evidence, repo, pr: c.num, head: sha, comments, standingRuling })) return false;
          }
          // Use the live base, as enqueuePr does: a retarget can expose a workflow edit.
          const live = JSON.parse(exec('gh', ['pr', 'view', String(c.num), '--repo', repo,
            '--json', 'headRefOid,baseRefName'], { encoding: 'utf8', timeout: 60_000, maxBuffer: 4 * 1024 * 1024,
            stdio: ['ignore', 'pipe', 'pipe'] }));
          if (live?.headRefOid !== sha || typeof live.baseRefName !== 'string' || !live.baseRefName) return false;
          const read = readPinnedChangedFiles({ headSha: sha, base: live.baseRefName, cwd: process.cwd(), exec });
          if (read.error) return false;
          const workflow = resolveDrainWorkflowEditHuman();
          log(`policy · drainWorkflowEditHuman=${workflow.value} (${workflow.source})`);
          if (decideDrainWorkflowEditHold({ files: read.files, filesComplete: true, headSha: sha,
            humanClearedSha: parseLatestHumanClearedSha(comments), setting: workflow.value }).hold) return false;
          const surface = workflowEditHold({ files: read.files, expectedCount: read.files?.length });
          if (!surface.hold) return true;
          if (!surface.humanOnly) return false;
          const setting = resolveApprovalLicensesEnqueue();
          log(`human-only approvalLicensesEnqueue=${setting.value} (${setting.source})`);
          if (!setting.value) return false;
          const license = proveHumanOnlyLicense({ repo, pr: c.num, headSha: sha, cwd: process.cwd(), exec });
          return license?.licensed === true && ['exact', 'numbering', 'mechanical'].includes(license.tier);
        } catch { return false; }
      } });
    const guard = mqSameHeadGuard({ refresh, routeFirstFailure: !!routeQueue, dryRun: DRY_RUN, repo: c.repo ?? localSlug, pr: c.num, head: sha,
      log: line => process.stderr.write(`${line}\n`) });
    // The visible reason (decline/accept text with the deciding main run id) replaces the bare hold line.
    const shown = { line: guard.reason ?? guard.line };
    routeQueue?.add({ repo: c.repo ?? localSlug, pr: c.num, head: sha, guard, dryRun: DRY_RUN,
      authorize: refresh ? () => refresh.allow() === true : undefined,
      log: line => process.stderr.write(`${line}\n`) });
    if (guard.hold) return { enqueued: false, kind: 'mq-same-head-failed', reason: shown.line,
      cause: guard.cause === 'head-failed' ? 'head-failed' : 'unknown' };
    const result = mergeStrategy.enqueue(c, sha, { ...options,
      // The early queued bypass authorizes bookkeeping only. If membership disappears during the
      // strategy's other checks, require fresh timeline admission immediately before any mutation.
      sameHeadAdmission: () => mqSameHeadGuard({ repo: c.repo ?? localSlug, pr: c.num, head: sha,
        allowAlreadyQueued: false, refresh, dryRun: DRY_RUN, log: line => process.stderr.write(`${line}\n`) }) });
    if (result?.enqueued === true) {
      try { shadow?.recordActual({ repo: c.repo || localSlug, num: c.num, headSha: sha }); } catch { /* Timing only. */ }
    }
    return result;
  }
  // xym8nt4 — post-approval card grouping: sources of a combined card PR are held; groups form/reconcile after each pass.
  const cardGrouping = createCardGrouping({ localSlug, dryRun: DRY_RUN, isMainFix, requiredCheck: REQUIRED, prestage: (c, sha) => mergeStrategy.prestage(c, sha),
    queueOwnsFreshness: () => mergeStrategy.queueOwnsFreshness(null),
    withLock: (fn) => withLandWriteLock(fn, { runUnlockedOnContention: false }),
    readQueue: () => readQueueFacts({ repo: localSlug, exec: (cmd, args, opts) => execFileSync(cmd, args, { ...opts, timeout: 60_000 }) }),
    readQueueFiles: () => readQueueEntryFiles({ repo: localSlug, exec: (cmd, args, opts) => execFileSync(cmd, args, { ...opts, timeout: 60_000 }) }) });
  // PR #5195 — the drain's ledger facts (review-exempt, carried-acceptance restamp, drain-hold release) can clear a
  // head, so they are written per candidate only once an enqueue entry point CONFIRMS its merge or enqueue: the
  // cascade below and the green-event pre-stage shortcut both call this one recorder. The pass-start `decision` is
  // not enough: the fresh re-read, merge-queue freshness, branch preparation, the merge lock and the merge itself
  // can each still refuse it. The ledger is re-read right before the write, never reused from pass start: a
  // `changes`/`human` row appended mid-cascade must not be followed by a clearing restamp.
  // Fail-soft: an unreadable ledger writes nothing, and a failed write never changes the landing.
  const recordLandedLedgerFacts = async (c, headSha) => {
    if (DRY_RUN) return;
    const read = await readDrainLedgerSnapshot([c.repo || localSlug]);
    const facts = recordDrainLedgerFacts({ verdicts: [{ ...c, decision: 'merge', listedHeadSha: headSha }], localSlug, read });
    if (!facts.ok && !AS_JSON) process.stderr.write(`  ⚠ ${repoTag(c.repo)}${c.num} verdict-ledger drain facts (non-fatal) — ${facts.errors.slice(0, 3).join('; ')}\n`);
  };
  // The steps every landing entry point runs right before its merge or enqueue: the cascade below and the
  // green-event pre-stage shortcut both call this one function. Best-effort: neither step can block the landing.
  //
  // #3308 — announce a skipped or degraded review on the PR, so the record survives on the merged PR. Gated on a
  // successful comment read: a `gh` miss returns `[]`, and announcing `no-recorded-review` off a failed fetch would
  // assert an absence from an unknown. `postDrainReasonComment` dedupes on the rendered text.
  //
  // #3383 — retarget any OPEN PR stacked on this branch to the default branch. The merge (or the queue's merge)
  // deletes the head branch, and GitHub CLOSES (never retargets) a PR whose base branch vanished — the #2578
  // incident; once closed, GitHub refuses both `pr edit --base` and reopen, so this MUST run before landing.
  // `--base <headRef>` scopes the listing to exactly the stacked set — no full-repo PR fan-out.
  const announceAndRetargetBeforeLand = (c, { preread, defaultBranch }) => {
    const refusal = assertCapability(c.repo ?? localSlug, 'review');
    if (refusal) return { skipped: refusal.kind, reason: refusal.why };
    if (preread.read) {
      const gaps = reviewCoverageGaps(reviewCoverageGapArgs(c, preread.comments));
      if (gaps.length) {
        const reason = buildReviewCoverageReason(gaps);
        const posted = postDrainReasonComment(c.repo, c.num, REVIEW_COVERAGE_KIND, reason, null, preread.comments);
        if (!AS_JSON) process.stderr.write(`  ⚠ ${repoTag(c.repo)}${c.num} review coverage: ${gaps.map((g) => g.code).join(', ')}${posted ? ' — announced on the PR' : ' (already stamped / post failed)'}\n`);
      }
    } else if (!AS_JSON) {
      process.stderr.write(`  ⚠ ${repoTag(c.repo)}${c.num} could not read PR comments — review coverage NOT assessed (unknown, not clean; #3308)\n`);
    }
    retargetStackedPrs({ repo: c.repo, headRef: c.headRef, defaultBranch,
      onRetarget: (num) => { if (!AS_JSON) process.stderr.write(`  ↷ ${repoTag(c.repo)}${num} retargeted ${c.headRef}→${defaultBranch} before deleting the merged branch (#3383)\n`); },
      onFailed: (num) => {
        if (!AS_JSON) process.stderr.write(`  ⚠ ${repoTag(c.repo)}${num} could not be retargeted off ${c.headRef} before the merge — it may get closed by the branch delete (#3383)\n`);
        // #4138 — a PR GitHub is about to close (via the base-branch-delete cascade) must ALWAYS carry a reason
        // comment, posted BEFORE the close happens. Best-effort like the retarget itself.
        postDrainReasonComment(c.repo, num, STACKED_BASE_CLOSE_KIND, buildStackedBaseCloseReason({ headRef: c.headRef }), null);
      },
    });
  };
  const resolveListedChecks = (repo, prs) => mapWithConcurrency(prs, resolvedMergePolicy.policy.concurrency.gateReads, (pr) => resolveChecks(repo, pr));
  const fetchFreshPrForRevalidation = async (repo, num, fields = null) => {
    try {
      const { stdout: raw } = await execFileP('gh', ['pr', 'view', String(num), ...repoFlag(repo),
        ...(fields ? ['--json', fields.join(',')] : ['--json', 'number,title,body,headRefName,headRefOid,baseRefName,baseRefOid,state,mergeable,mergeStateStatus,statusCheckRollup,reviewDecision,labels'])],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
      const data = JSON.parse(raw || '{}');
      if (!data || (!fields && data.number !== num)) return null;
      // The nudge's partial response has no identity-bound evidence for state updates.
      if (fields) return data;
      // gh pr view is metadata only. Authorship always comes from complete, identity-bound pages.
      const authorship = await fetchPrCommits(repo, data);
      data.commits = authorship.commits;
      const pruned = pruneStuckUnknown(stuckUnknownMarks, { prs: [{ ...data, repo: repo || localSlug, num }] });
      updateStuckUnknown(pruned);
      attachLiveFixClaim(data, { claimKey: repoKeyForSlug(repo ?? localSlug), readClaim: readLiveFixClaim });
      const resolved = await resolveChecks(repo, data);
      // Flattened `gh pr view` rows carry no completeness or head provenance.
      // Revalidation must use the same complete, head-scoped read as pre-stage.
      const checks = await readFreshGateChecks({ repo: repo || localSlug, headSha: data.headRefOid,
        concurrency: resolvedMergePolicy.policy.concurrency.gateReads });
      const hydrated = { ...resolved, statusCheckRollup: checks,
        rowsComplete: checks.rowsComplete, rowsHead: checks.rowsHead };
      return data.mergeStateStatus === 'BEHIND' && mergeStrategy.queueOwnsFreshness(repo)
        ? readFreshQueueRollup(hydrated, { repo: repo || localSlug }) : hydrated;
    } catch { return null; }
  };
  // Live 2026-10-09 — a transient UNKNOWN (GitHub recomputing after this cascade's own previous merge) is
  // re-read a bounded number of times before the refusal stands; see `revalidateWithUnknownRetry`.
  const UNKNOWN_RETRY = resolveUnknownMergeabilityRetry(env);
  const stuckUnknownPath = join(dirname(refreshedStatePath()), 'stuck-unknown-mergeability.json');
  let stuckUnknownMarks = loadStuckUnknown(stuckUnknownPath);
  const updateStuckUnknown = next => {
    const changed = next.size !== stuckUnknownMarks.size || [...next].some(([key, mark]) => mark.resolved !== stuckUnknownMarks.get(key)?.resolved);
    if (!changed) return;
    stuckUnknownMarks = next;
    if (!DRY_RUN) saveStuckUnknown(stuckUnknownPath, stuckUnknownMarks);
    for (const [key] of stuckUnknownAlerts) if (!next.has(key) || next.get(key).resolved) stuckUnknownAlerts.delete(key);
  };
  const clearLandedStuckUnknown = c => updateStuckUnknown(pruneStuckUnknown(stuckUnknownMarks, {
    prs: [{ repo: c.repo || localSlug, num: c.num, state: 'MERGED' }],
  }));
  // Persist canonical slugs; adapt keys to the pass's null-for-local convention without changing candidates.
  const passStuckUnknownMarks = () => new Map([...stuckUnknownMarks.values()].flatMap(mark =>
    [mark.repo, ...REPOS.filter(repo => (repo || localSlug) === mark.repo)]
      .map(repo => [`${repo}#${mark.num}`, mark])));
  let stuckUnknownTool;
  try { stuckUnknownTool = readDeclaredDrainSettings()?.drain?.stuckUnknownMergeability; } catch { /* standard */ }
  const stuckUnknownSetting = cascadePolicy('drain.stuckUnknownMergeability', stuckUnknownTool, {
    standard: { afterMinutes: 30 }, env,
    valid: { afterMinutes: v => Number.isFinite(v) && v > 0 },
  });
  process.stderr.write(`merge-ai-prs: stuckUnknownMergeability.afterMinutes=${stuckUnknownSetting.value.afterMinutes} (${stuckUnknownSetting.sources.afterMinutes})\n`);
  const stuckUnknownAlerts = new Map();
  const emitStuckUnknownAlerts = () => {
    for (const alert of decideStuckUnknownAlert(stuckUnknownMarks, { now: Date.now(), ...stuckUnknownSetting.value })) {
      const key = `${alert.repo}#${alert.num}`;
      if (!stuckUnknownAlerts.has(key)) process.stderr.write(`merge-ai-prs · alert: ${JSON.stringify(alert)}\n`);
      stuckUnknownAlerts.set(key, alert);
    }
  };
  const unknownRecovery = {
    onPersistentUnknown: ({ repo, num }) => {
      stuckUnknownMarks = markStuckUnknown(stuckUnknownMarks, { repo: repo || localSlug, num, now: Date.now() });
      if (!DRY_RUN) saveStuckUnknown(stuckUnknownPath, stuckUnknownMarks);
      emitStuckUnknownAlerts();
    },
    nudge: ({ repo, num }) => nudgeMergeability({ repo, num,
      read: ({ repo, num, fields }) => fetchFreshPrForRevalidation(repo, num, fields) }),
  };
  const fail = (reason, detail, code) => {
    if (AS_JSON) writeStdout(JSON.stringify({ ok: false, reason, detail }) + '\n');
    else process.stderr.write(`merge-ai-prs ✗ ${reason}: ${detail}\n`);
    exit(code);
  };

  // Read a PR's lane manifest (#2188). xnsk54v — the manifest now rides the PR BODY (drain-only orchestration
  // metadata belongs ON the PR, not committed into the tree), so read it PR-BODY-FIRST via
  // `gh pr list --head <headRef> --json body` → `extractManifestFromBody`, mirroring lane-drain.mjs's
  // `readManifestFromPrBody`/`readManifestOffRef`. Fall back to the legacy tree-committed
  // `.lane-manifest.json` off the head ref for lanes queued BEFORE the cutover. Only a WE PR carries one; an
  // orphan/impl PR has none → null → always ready (the legacy unordered behaviour). Best-effort throughout: a
  // fetch/parse miss degrades to no-manifest, never throws.
  // #2417 review — returns `{ manifest, degraded }`. `degraded:true` means the gh read THREW (a swallowed
  // transient failure), NOT a confirmed "no manifest" — so the caller can decline to cache the spurious null and
  // re-fetch next `--watch` pass instead of latching a degraded read for the head-SHA lifetime. A successful read
  // that legitimately finds no manifest block returns `{ manifest: null, degraded: false }` (a genuine answer).
  const readManifestFromPrBody = async (repo, headRef, knownBody) => {
    // #gh-graphql-budget — the open-PR listing this PR came from ALREADY carries its `body` (both the context and
    // the candidate listings request it), so re-reading it with a per-PR `gh pr list --head` is a pure duplicate
    // GraphQL call — one per open PR per pass, the drain's single biggest per-pass spend. Use the listed body.
    if (typeof knownBody === 'string') return { manifest: extractManifestFromBody(knownBody), degraded: false };
    try {
      const { stdout } = await execFileP('gh', ['pr', 'list', '--head', headRef, '--state', 'open', ...repoFlag(repo), '--json', 'body'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
      return { manifest: extractManifestFromBody(JSON.parse(stdout || '[]')?.[0]?.body), degraded: false };
    } catch { return { manifest: null, degraded: true }; } // gh threw → degraded → fall through to the ref file
  };
  // #2417 — the LOCAL legacy git-fetch fallback (below) writes/reads `FETCH_HEAD`, which is process-global: two
  // concurrent `git fetch` in the same clone would clobber each other's `FETCH_HEAD`. So it runs under a mutex —
  // the pool fans out the SAFE gh-network reads (PR-body + remote-api manifests) concurrently, and the rare
  // pre-PR-body-cutover git fallback is serialized. It is a fallback (~every current lane rides the PR-BODY
  // manifest), so serializing it costs ~nothing while keeping the fan-out correct.
  const legacyGitManifestMutex = makeAsyncMutex();
  // The same argv class, third instance. NOTE: no repo-wide lint exists for it — guarded by hand inside
  // `readLegacyLocalManifestAt` (every ref argument sits behind --end-of-options). It reads the PR's head sha
  // directly, so only an answer from that exact commit is cached under it.
  const readLegacyLocalManifest = (headRef, headSha, prNumber) => legacyGitManifestMutex.run(() => readLegacyLocalManifestAt({
    headRef, headSha, prNumber,
    git: (args) => readGit(args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }),
  }));
  // #2417 review — returns `{ manifest, degraded }`. `degraded:true` marks a null that came from a swallowed gh
  // error (a transient failure we couldn't distinguish from truth), so `fetchPrReadsCached` skips caching it and
  // the next `--watch` pass re-fetches instead of latching the degraded read for the head-SHA lifetime. A null
  // from a SUCCESSFUL read (no manifest on the ref — the common orphan/impl case) is `degraded:false`: cache it.
  const readPrManifest = async (repo, headRef, knownBody, num, headSha) => {
    if (!headRef) return { manifest: null, degraded: false };
    const fromPr = await readManifestFromPrBody(repo, headRef, knownBody);
    if (fromPr.manifest) return { manifest: fromPr.manifest, degraded: false };
    // ── Legacy fallback: the tree-committed manifest (lanes queued before the PR-body cutover). ──
    if (!isLocalRepo(repo)) {
      // #2257 — a remote-repo PR has no local clone to `git show`; read the manifest off its head ref via the
      // GitHub API (`gh api …/contents/.lane-manifest.json?ref=<headRef>` → base64 `.content`). Best-effort:
      // an impl/orphan PR carries no manifest → null → always ready (the legacy unordered behaviour).
      // #2399 — `remoteManifestApiArgs` (shared, `scripts/lib/remote-manifest.mjs`) makes the `--method GET`
      // explicit; one argv for both the drain and lane-resume so the readers never drift.
      // #xc7p3q9 (R3) — the error taxonomy (404 = definitive-absent → degraded:false; else degrade) lives in the
      // extracted, unit-tested `readRemoteManifestViaApi`. This is the ROOT of the R2 livelock: the old blanket
      // `degraded:true` made `contextComplete` false on EVERY pass with a manifest-less impl PR open.
      return await readRemoteManifestViaApi({ exec: execFileP, repo, headRef });
    }
    const legacy = await readLegacyManifestCached({ repo: shaCacheRepo(repo, localSlug), num, sha: headSha,
      readCache: readShaCache, writeCache: writeShaCache, readLegacy: () => readLegacyLocalManifest(headRef, headSha, num) });
    // A non-definitive git answer (not read from the head sha itself) is used for this pass only: `transient`
    // keeps `fetchPrReadsCached` from latching it, without the `degraded` fail-closed (the R2 livelock).
    const transient = !legacy.definitive;
    if (legacy.manifest) return { manifest: legacy.manifest, degraded: false, transient };
    // Local git fallback found nothing. Post-cutover lanes carry the manifest in the PR BODY (not the tree), so a
    // null here after the PR-body gh read THREW is a spurious degrade — surface `fromPr.degraded` so it re-fetches.
    // A head commit git could not read (`unreadable`) is NOT "no manifest": degrade so the couple gate fails
    // closed this pass. Its fetch uses refs/pull/<n>/head, which exists for every open PR, so this clears itself.
    return { manifest: null, degraded: fromPr.degraded || legacy.unreadable, transient };
  };
  // #2417 — commits/legacy manifests use the head SHA; combined read caches also include the listed body.
  const prCacheKey = (repo, num) => `${repo || 'cwd'}::${num}`;
  const prHeadSha = (p) => p.headRefOid || null;
  // Cross-pass read caches (live for the whole runCli lifetime, so a `--watch` loop reuses them each pass, like
  // `ensuredLabels` above). Two independent caches for the two deliberately-independent listings (#2421): the
  // unfiltered open-PR context, and the (possibly `--label`-scoped) merge-candidate sweep.
  const ctxReadCache = new Map();   // collectOpenPrContext: (repo, num, sha + body) → { manifest, commits }
  const sweepReadCache = new Map(); // the merge-candidate loop: (repo, num, sha + body) → { commits, manifest }
  // Listing hints have no merge authority. Every runtime gate uses only this process's live read.
  const defaultBranchHintsByRepo = new Map();
  const defaultBranchByRepo = new Map();
  const defaultBranchOf = repo => defaultBranchByRepo.get(repo || localSlug) ?? null;
  const newDefaultBranchReader = () => createLiveDefaultBranchReader({
    map: defaultBranchByRepo,
    readLive: async repo => {
      const { stdout } = await execFileP('gh', ['repo', 'view', repo, '--json', 'defaultBranchRef', '--jq', '.defaultBranchRef.name'],
        // The App shim routes positional `repo view` calls by GH_REPO, otherwise by cwd.
        { encoding: 'utf8', timeout: 60_000, maxBuffer: 1024 * 1024, env: { ...process.env, GH_REPO: repo } });
      return stdout;
    },
    warn: (e, repo) => process.stderr.write(`  ⚠ ${repo}: default branch unresolved live (class=${classifyChildFailure(e?.stderr)}) — deferring merge/enqueue; retry on the next pass\n`),
  });
  const verifyDefaultBranch = newDefaultBranchReader();
  // Only complete paged evidence enters either cache. A degraded read is retried next pass.
  const fetchPrCommits = async (repo, p) => {
    const identity = prCommitsCacheIdentity(p);
    const cacheKey = prCommitsCacheKey(repo, p, localSlug);
    const cached = identity ? readShaCache(cacheKey) : undefined;
    if (cached?.complete === true && cached.identity === identity && cached.headOid === p.headRefOid
      && cached.baseOid === p.baseRefOid && Array.isArray(cached.commits)) return { ...cached, degraded: false };
    const evidence = identity ? await meteredPrCommitsAsync(repo || localSlug, p.number, {
      headRefOid: p.headRefOid, baseRefOid: p.baseRefOid,
    }) : { commits: [], complete: false, reason: 'invalid-expected-identity' };
    if (!evidence.complete) {
      process.stderr.write(`  commits-degraded #${p.number}: ${evidence.reason}; retry next pass or inspect PR history manually\n`);
      return { ...evidence, degraded: true };
    }
    if (!writeShaCache({ ...cacheKey, value: { ...evidence, identity } })) {
      process.stderr.write(`  commits-cache-write-failed #${p.number}: complete evidence retained for this pass; retry cache next pass\n`);
    }
    return { ...evidence, degraded: false };
  };

  // #2683 — the per-PR IDEMPOTENCY probe for the merge-write critical section. Re-reads the PR's CURRENT state
  // SERVER-SIDE right before the `gh pr merge` (inside the serial-writer mutex): a PR a CONCURRENT lander (a
  // resident-daemon 60s sweep, or another fast drain) already merged reads MERGED here → the caller makes it a
  // safe NO-OP instead of a double `gh pr merge`. Best-effort: a gh miss returns false (proceed to attempt — gh
  // itself refuses an already-merged PR, so a probe hiccup can never CAUSE a double-land, only fail to short it).
  const isPrAlreadyMerged = (repo, num) => {
    try {
      const out = readGh(['pr', 'view', String(num), ...repoFlag(repo), '--json', 'state,mergedAt'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
      const j = JSON.parse(out || '{}');
      return String(j.state || '').toUpperCase() === 'MERGED' || !!j.mergedAt;
    } catch { return false; }
  };

  // #2421 — ONE unfiltered per-repo PR listing + manifest read, shared by BOTH the cross-repo "is this backlog
  // item still open" set the `blocked` branch of `lifecycleLabelFromCiTruth` needs, AND the reconcile below —
  // instead of each independently re-listing + re-reading manifests for the SAME open-PR set (2x the `gh pr
  // list` calls and 2x the per-PR manifest reads every drain pass / `--watch` interval). An item is "open" iff
  // SOME open PR (any repo, any authorship — a blocker need not itself be an AI PR) carries a manifest naming
  // it — the SAME openness question `planLabelDrain` answers for the merge cascade, computed here independently
  // because this listing (like #2216's `reconcileGreenLabels` before it) is deliberately UNFILTERED-by-label,
  // so it must not depend on the (possibly `--label`-scoped) `verdicts` collected later this pass. Best-effort
  // throughout — a gh miss for one repo contributes nothing from that repo, never throws.
  // #xc7p3q9 (R4 structural) — a THIN wrapper over the exported, injectable `collectOpenPrContext`: it wires the
  // real gh dependencies (list + cached per-PR reads) and the LOUD degraded/failed warnings, then delegates the
  // pure reduction (maps + `contextComplete`) to `reduceOpenPrContext`. The reduction the couple gate depends on is
  // now unit-tested through the SAME code (R4 — the old closure was unreachable from any test). Lists over
  // CONTEXT_REPOS (the constellation ∪ REPOS), NOT the narrowed REPOS, so a carrier a `--repos`/`--this-repo`/
  // `--only` sweep filtered out of the candidate set is still visible for the couple gate's health read.
  // #4108 (converge round 1 v3, simplicity lens) — no default: the sole call site (below) always passes
  // `liveListingsByRepo` explicitly.
  const fetchContextReads = async (flat) => {
    const readsRaw = await fetchPrReadsCached(flat, {
      concurrency: resolvedMergePolicy.policy.concurrency.gateReads,
      cache: ctxReadCache,
      keyOf: ({ repo, p }) => prCacheKey(repo, p.number),
      shaOf: ({ p }) => prReadCacheIdentity(p),
      isDegraded: (v) => !!v?.degraded || !!v?.transient, // #2417 review — an error-path or non-head read is NOT cached
      fetchOne: async ({ repo, p }) => {
        const readCommits = shouldReadContextCommits({ onlyPr, scope: fastDrain.scope, isTarget: isFastDrainTarget(repo, p) });
        const [manifestRes, commitsRes] = await Promise.all([readPrManifest(repo, p.headRefName, p.body, p.number, prHeadSha(p)), readCommits ? fetchPrCommits(repo, p) : { degraded: false }]);
        return shapeOpenPrRead({ manifestRes, commitsRes, includeCommits: readCommits });
      },
    });
    const out = new Map();
    for (const { repo, p } of flat) { const k = prCacheKey(repo, p.number); out.set(k, readsRaw.get(k)?.value || {}); }
    return out;
  };
  const collectContext = (liveByRepo, readLiveRowsByRepo) => collectOpenPrContext({
    contextRepos: CONTEXT_REPOS,
    reconcileRan: true,
    // #999/xq985wu F3 — `--limit OPEN_PR_LIST_LIMIT` (raised off the old silent 100). This listing is the SOLE
    // cross-item ordering source on a full sweep, so a truncated page is a MERGE-SAFETY hazard.
    listOpenPrs: async (repo) => {
      if (fastContextRows?.has(repo)) return fastContextRows.get(repo);
      // #4108 — this repo was already listed LIVE this pass for the merge-candidate set below
      // (`SWEEP_LIST_FIELDS` widens that call to cover everything this context needs too) — reuse it instead of
      // a second `gh pr list` round-trip for the SAME repo, same pass. Only covers `repo`s in `REPOS`; a repo
      // that is in `CONTEXT_REPOS` but not `REPOS` (a narrowed `--repos`/`--this-repo` sweep's extra
      // constellation-context repos — rare, a no-op on the common full sweep) needs its own live open set.
      if (liveByRepo.has(repo)) return liveByRepo.get(repo);
      // Round rows are candidate evidence only. Re-list pages live, reusing the hydrated
      // heavy-field cache/shared host seed only after matching the live head and updatedAt.
      if (readLiveRowsByRepo.has(repo)) return readLiveRowsByRepo.get(repo)();
      // xsbyo56 — `body` added so the #2832 held-reconcile branch (below) can read back the PR's own
      // `## Escalation reason` block (`buildHeldReviewHoldReason`/`parseEscalationReason`) and name the
      // specific file(s) that forced a review:human/pending/changes hold, not just the label.
      // Extra context repos need the same freshness as candidate repos: a snapshot can omit a new blocker.
      // Reuse its heavy fields only after matching them against the live pages.
      const slug = repo || localSlug;
      if (slug) {
        let seed = [];
        try { seed = readSharedOpenPrs({ repo: slug, fields: 'number,updatedAt,headRefOid,body,files', caller: 'merge-ai-prs.mjs' }) || []; } catch { /* live read below remains authoritative */ }
        const listed = await withListRetry(() => listOpenPrsPagedHydrated({ repo: slug, exec: execFileSyncThrottled, execAsync: execFileP, paging: resolvePrListPaging(),
          heavyFields: ['body', 'files'], cache: drainHeavyCacheByRepo.get(repo) || {}, seed,
          maxRows: OPEN_PR_LIST_LIMIT, execOpts: { throttle: { op: 'pr list (drain context page)' } } }), { repo: slug, op: 'drain-context-list', daemon: 'drain' });
        drainHeavyCacheByRepo.set(repo, listed.cache);
        return resolveListedChecks(repo, listed.rows);
      }
      const { stdout } = await execFileP('gh', ['pr', 'list', ...repoFlag(repo), '--state', 'open', '--limit', String(OPEN_PR_LIST_LIMIT), '--json', CONTEXT_LIST_FIELDS], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
      return resolveListedChecks(repo, parseListOutput(stdout, { repo }));
    },
    // #2417 — fan out the per-PR manifest + commits reads across ALL repos' open PRs at once (bounded pool), cached
    // across `--watch` passes on unchanged head SHA + body. Returns key→{manifest, commits, degraded}.
    fetchReads: fetchContextReads,
    onListingFailed: (repo) => { process.stderr.write(`  ⚠️  FAILED open-PR listing for ${repoTag(repo) || 'cwd'}: gh pr list threw — the couple gate treats the open-PR context as INCOMPLETE this pass (fail closed; #xc7p3q9 B2).\n`); },
    onListingTruncated: (repo, n) => { if (!AS_JSON) process.stderr.write(`  ⚠️  DEGRADED open-PR listing for ${repoTag(repo) || 'cwd'}: ${n} PRs hit the --limit ${OPEN_PR_LIST_LIMIT} cap — the page MAY be truncated (oldest, longest-held blockers dropped first). The cross-item merge order derived from this listing is NOT trustworthy for the early-land decision this pass (#999/xq985wu F3).\n`); },
  }).then(context => backfillDrainReviewRuns(context, { localSlug }));

  // #2421 — POST-CI TOTAL CI-LIFECYCLE LABEL RECONCILE, generalizing #2216's green-only `reconcileGreenLabels`
  // per the #2281 ruling. Every open, PRODUCER-OWNED (AI-generated) PR is brought to the state
  // `lifecycleLabelFromCiTruth` says it should be in — self-healing (runs every drain pass + `--watch`
  // interval), never a per-check-tick `pr-land` write. `ready-to-merge` keeps being applied by the EXISTING
  // mechanism below (unchanged — the `label` var, `shouldLabelOnGreen`) and is deliberately EXCLUDED from the
  // `owned` set this reconcile add/removes: only `checking` / `ci:failed` / `blocked` are added/removed here.
  // #xq985wu — HAZARD NOTE (ordering side, now RESOLVED): stripping `ready-to-merge` here would drop a
  // still-open, merely-reordered PR out of the SAME PASS's `--label`-scoped `verdicts` listing (built right
  // after this returns). BEFORE #xq985wu the cross-item `openItems` set `planLabelDrain` orders by derived
  // SOLELY from that scoped listing on a full sweep, so such a strip could let a PR `blockedBy` the dropped one
  // wrongly read it as landed and land EARLY. #xq985wu DECOUPLED ordering from the `--label` scope: the ordering
  // context (`orderExtraOpenItems`, below) is now ALWAYS the label-BLIND full-open item set from
  // `collectOpenPrContext`, so a stripped-but-still-open PR stays in the open set and keeps deferring its
  // dependents regardless of its `ready-to-merge` label. That makes stripping `ready-to-merge` from a held PR
  // SAFE for ORDERING — the strip itself is #984/#2832's job (NOT done here; this reconcile still leaves
  // `ready-to-merge` alone, and it keeps being applied by the EXISTING mechanism below — the `label` var,
  // `shouldLabelOnGreen`). So `ready-to-merge`'s presence/absence — the landing-gate signal #2183 F1 /
  // #2138 F4 depend on — is left to the pre-existing mechanic entirely. A PR can therefore legitimately carry BOTH `ready-to-merge` AND `blocked`
  // at once (green, but still waiting on an item) — informative, not a merge-safety issue (the drain's
  // `blockedBy` defer already gates on the manifest directly, never on this label). Best-effort throughout — a
  // gh miss never fails the drain. Returns the reconciled PR numbers (for the pass summary), reported ONLY when
  // every label mutation this pass attempted for that PR actually succeeded (never a false-positive "reconciled"
  // on a silently-failed `gh pr edit`).
  const CI_LIFECYCLE_OWNED = [CI_LIFECYCLE_LABELS.checking, CI_LIFECYCLE_LABELS.failed, CI_LIFECYCLE_LABELS.blocked];
  const reconcileCiLifecycleLabels = (repo, ctx) => {
    if (!RECONCILE) return [];
    const open = fastDrainPrs(repo, ctx.prsByRepo.get(repo) || []);
    // Mint the two NEW labels once per (repo, process) — `ready-to-merge` is minted by pr-land.mjs (the first
    // applier); never re-minted here so its color/description keeps ONE single source. Mirrors the review-label
    // mint below: the WHOLE ensure-loop (including the `ensuredLabels` memoization) is skipped under DRY_RUN, so
    // a dry-run process never marks a label "ensured" without having actually minted it.
    if (!DRY_RUN) {
      for (const [name, meta] of Object.entries(CI_LIFECYCLE_LABEL_META)) {
        const ensureKey = `${repo || 'cwd'}::${name}`;
        if (ensuredLabels.has(ensureKey)) continue;
        try {
          labelEnsurer.ensure(memoRepo(repo), name, meta);
          ensuredLabels.add(ensureKey);
        } catch { /* Repository resolution is best effort too; a later pass retries. */ }
      }
    }
    const reconciled = [];
    for (const p of open) {
      if (p.requiredCheckReadError) continue; // Unknown CI: leave every lifecycle label untouched.
      // #2417 — reuse the commits read `collectOpenPrContext` already fanned out + cached this pass (was a
      // serial per-PR `gh pr view --json commits` here — the #2421 double-read, now collapsed). A PR missing
      // from the map (its context read failed) is skipped, same as the old per-PR fetch-error `continue`.
      const commits = ctx.commitsByPr?.get(`${repo || 'cwd'}::${p.number}`);
      if (commits == null) continue;
      const withCommits = { ...p, commits };
      let touched = false;
      // ── The legacy #2216 branch: green-but-unlabelled → ready-to-merge (label lander's collection signal),
      //    UNCHANGED — see the `owned` note above for why this stays separate from the add/remove state below. ──
      // #2423/#2832 — thread the SAME per-PR relief the merge predicate uses (`classifyPr`'s `allowPendingReview`,
      // wired identically in `buildDrainVerdicts`). Without this the two halves disagree: the operator's
      // `--no-review-escalation=<pr#>` would waive the merge gate, but the stamp would still be refused, so the
      // named PR would never enter the `--label`-scoped candidate set and the ratified #2423 valve would be dead.
      const reliefAllowsPending = (escalationRelief.prs || []).includes(Number(p.number))
        || (!!escalationRelief.passWide && !!label);
      const greenVerdict = hasLabel(p, label)
        ? { label: false, reason: null }
        : labelOnGreenVerdict(withCommits, { requiredCheck: REQUIRED, label, allowPendingReview: reliefAllowsPending });
      if (greenVerdict.label) {
        if (DRY_RUN) { touched = true; if (!AS_JSON) process.stderr.write(`  🏷 ${repoTag(repo)}${p.number} would label "${label}" (required check green, was unlabelled)\n`); }
        else {
          try { addPrLabel(repo, p.number, label); touched = true; if (!AS_JSON) process.stderr.write(`  🏷 ${repoTag(repo)}${p.number} labelled "${label}" (post-CI reconcile — required check went green after a label-on-green timeout)\n`); }
          catch { /* a label race/permission miss is non-fatal — the next pass retries */ }
        }
      } else if (greenVerdict.reason === 'held') {
        // #2832 — the go-ahead was WITHHELD because a hold stands. Say so ON THE PR. Before #2832 a held PR kept
        // `ready-to-merge`, entered the candidate set, and got a park comment from the merge gate; refusing the
        // stamp removes it from that set, so without this the PR would sit green and silent with nothing
        // explaining the wait. `postDrainReasonComment` dedupes on (kind, reasonText), so a `--watch` loop
        // re-reaching this branch every pass posts ONCE, not once per pass.
        // xsbyo56 — names the SPECIFIC file(s) that forced the hold (read back from the PR body's #2324
        // escalation-reason block), not just the label category (was `review:human` with no file attribution —
        // see PR #1814, whose only sensitive file of three, `docs/agent/platform-decisions.md`, was never named).
        const heldReason = buildHeldReviewHoldReason({ labels: p.labels, body: p.body, label });
        if (!DRY_RUN) upsertHeldParkComment(repo, p.number, heldReason);
        if (!AS_JSON) process.stderr.write(`  ⏸ ${repoTag(repo)}${p.number} green but HELD — "${label}" withheld (#2832)\n`);
      }
      // ── The #2421 TOTAL branch: every producer-owned open PR gets its checking/ci:failed/blocked state
      //    reconciled (mutually exclusive among themselves, cleared once none applies — e.g. once green). ──
      // #3729 — `isAiGeneratedPr(withCommits)` ALONE under-covers: a long-lived lane's inherited history can
      // carry a substantive, non-AI commit that is neither human-authored content nor (before this item)
      // recognized as mechanical — e.g. the drain's OWN `drain: rebase …`/`drain: JIT-number …` bookkeeping
      // commits, or a `Merge branch …`/`Merge remote-tracking branch …` whose single-line subject GitHub's API
      // splits into a non-empty "body" for a long branch name. `classifyPr` already has the identical gap and
      // already has the fix for it (#2196/#2326): PRODUCER CERTIFICATION is `certifyLabel || aiGenerated ||
      // humanCleared`, not `aiGenerated` alone — `ready-to-merge` is exclusively producer-applied (#2196) and
      // `review:accepted` is a human's own certification, so EITHER is exactly as trustworthy a "this is the
      // producer's own PR" signal as a clean AI-commit history, independent of what a stray administrative
      // commit in its inherited history happens to look like. Reuse that SAME certification here rather than
      // inventing a second one (or, worse, quietly widening `isAiGeneratedPr` itself away from #2196/#2326's
      // deliberately strict definition).
      const ciLifecycleCertified = isAiGeneratedPr(withCommits) || hasLabel(withCommits, READY_TO_MERGE_LABEL) || hasLabel(withCommits, REVIEW_LABELS.accepted);
      if (ciLifecycleCertified) { // only the producer's own PRs — never a human orphan (mirrors #2216)
        const manifest = ctx.manifestByPr.get(`${repo || 'cwd'}::${p.number}`) ?? null;
        const blockedBy = manifest && Array.isArray(manifest.blockedBy) ? manifest.blockedBy.map(asItemId) : [];
        const blocked = blockedBy.some((b) => ctx.openItems.has(b));
        const desired = lifecycleLabelFromCiTruth({
          blocked,
          checkGreen: isRequiredCheckGreen(p, REQUIRED),
          checkFailed: isRequiredCheckFailed(p, REQUIRED),
        });
        const plan = planCiLifecycleLabelUpdate({ currentLabels: p.labels, desired, owned: CI_LIFECYCLE_OWNED });
        if (plan.toAdd.length || plan.toRemove.length) {
          if (DRY_RUN) {
            touched = true;
            if (!AS_JSON) process.stderr.write(`  🏷 ${repoTag(repo)}${p.number} would reconcile ci-lifecycle → "${desired}"${plan.toRemove.length ? ` (drop ${plan.toRemove.join(', ')})` : ''}\n`);
          } else {
            // Best effort — a label race/permission miss is non-fatal; the next pass retries.
            const ok = applyCiLifecycleLabelPlan({ plan, pr: p.number, repo, slug: repo || localSlug, onLabelNotFound: healLabelNotFoundIn(repo) });
            if (ok) { touched = true; if (!AS_JSON) process.stderr.write(`  🏷 ${repoTag(repo)}${p.number} ci-lifecycle → "${desired}" (reconcile)\n`); }
          }
        }
      } else {
        // #xg790dh-follow-up (epic #3383/#4075) — LIVE INCIDENT 2026-09-26, PR #2748 (web-everything/web-everything):
        // an otherwise fully-AI PR whose long-lived branch had absorbed the drain's OWN bookkeeping commits
        // (`drain: resolve #NNNN on land …` / `drain: JIT-number …` / `drain: rebase … onto …`) reads
        // `ciLifecycleCertified: false` here — `isAiGeneratedPr` does not (yet — see `we:scripts/lib/
        // ai-pr-authorship.mjs`'s own `isDrainBookkeepingCommit`, landing separately) recognize those commits as
        // mechanical — so the WHOLE branch above, add AND remove alike, was skipped for it every single pass.
        // A `ci:failed` this reconcile had legitimately applied earlier (while the required check really was
        // red) then NEVER CLEARED once that check went green: six ci-heal sessions in a row correctly found
        // nothing to repair and stood down, yet the stale label kept `classifyPr` (`we:scripts/progress-board.mjs`)
        // reading `ci-red` and reconcile-core kept dispatching another one (confirmed live — `gh api .../timeline`
        // showed the label added once at 19:26Z and never removed, hours past the required check going green).
        // REMOVING a label a PR is not entitled to is safe regardless of certification — only ADDING one
        // requires it (an uncertified/human PR must never be handed ci-lifecycle bookkeeping it never asked
        // for) — so this branch clears any OWNED ci-lifecycle label already present the instant the required
        // check reads definitively green, with no certification gate at all.
        if (isRequiredCheckGreen(p, REQUIRED)) {
          const staleOwned = CI_LIFECYCLE_OWNED.filter((name) => hasLabel(p, name));
          if (staleOwned.length) {
            if (DRY_RUN) {
              touched = true;
              if (!AS_JSON) process.stderr.write(`  🏷 ${repoTag(repo)}${p.number} would clear stale ci-lifecycle label(s) (${staleOwned.join(', ')}) — required check green, PR uncertified\n`);
            } else {
              let ok = true;
              for (const rm of staleOwned) { try { execFileSync('gh', ['pr', 'edit', String(p.number), ...repoFlag(repo), '--remove-label', rm], { stdio: ['ignore', 'ignore', 'pipe'] }); } catch { ok = false; /* best-effort — the next pass retries */ } }
              if (ok) { touched = true; if (!AS_JSON) process.stderr.write(`  🏷 ${repoTag(repo)}${p.number} cleared stale ci-lifecycle label(s) (${staleOwned.join(', ')}) — required check green\n`); }
            }
          }
        }
      }
      // ── Stale review:pending beside a real review:accepted — the drain's own sanctioned resolution
      //    (review-set-label.mjs --to=accepted) applied automatically instead of needing a human/session to
      //    notice the contradiction. Every PR (not just AI-generated ones — the contradiction can happen on
      //    any parked-then-accepted PR), best-effort, never fatal to the sweep.
      if (hasStaleReviewPendingBesideAccept({ currentLabels: p.labels })) {
        const out = reconcileDrainReviewPending({
          currentLabels: p.labels, pr: p.number, repo: repo || localSlug,
          cwd: siblingCloneDir(repo), local: isLocalRepo(repo), dryRun: DRY_RUN,
        });
        if (out.ok) {
          touched = true;
          if (!AS_JSON) process.stderr.write(`  🏷 ${repoTag(repo)}${p.number} ${DRY_RUN ? 'would clear' : 'cleared'} stale review:pending beside review:accepted — acceptance covers head\n`);
        } else if (!AS_JSON) {
          process.stderr.write(`  · ${repoTag(repo)}${p.number} stale review:pending NOT cleared (${out.reason}) — the next pass retries\n`);
        }
      }
      if (touched) reconciled.push(p.number);
    }
    return reconciled;
  };

  // ── ONE sweep pass — reconcile labels → list → classify → cascade-merge → sync. Returns the pass result (no
  // emit/exit), so the watch loop can call it repeatedly. A gh-list failure still hard-fails (bad env).
  const drainHeavyCacheByRepo = new Map(); // Reuse heavy fields across --watch passes.
  const sweepOnce = async () => {
    startMergeOwnerPass();
    if (!DRY_RUN) reportMissingMergeOwner({ env });
    mqFailureRoutes.beginPass();
  const __t = createStepTimer();
  const __passStart = Date.now();
  // Shared by the full cascade and the green-event shortcut, including --json callers.
  let asyncShadow;
  let shadowObserved = false;
  if (!DRY_RUN) {
    try { asyncShadow = __t.time('setup.other', () => createAsyncShadow()); } catch { /* Timing only. */ }
  }
  const summarizeAsyncShadow = (outcomes, candidates) => {
    try {
      const byPr = new Map(candidates.map(c => [`${c.repo || localSlug}#${Number(c.num)}`, c]));
      for (const outcome of outcomes) {
        if (outcome.outcome !== 'not-enqueued') continue;
        const c = byPr.get(`${outcome.repo || localSlug}#${Number(outcome.num)}`);
        if (c) asyncShadow?.noteSkipReason(`${c.repo || localSlug}#${c.num}@${c.headSha}`, outcome.kind);
      }
      const summary = asyncShadow?.emitSummary();
      if (summary) process.stderr.write(`async-drain-shadow: summary n=${summary.n} median=${summary.medianDeltaMs == null ? 'null' : summary.medianDeltaMs / 1000}s p90=${summary.p90DeltaMs == null ? 'null' : summary.p90DeltaMs / 1000}s readyNotReached=${summary.readyNotReached}\n`);
    } catch { /* Best-effort timing only. */ }
  };
  const approvedHeadSetting = __t.time('setup.policy', () => resolveSkipRebaseApprovedHumanSurface());
  if (!AS_JSON) process.stderr.write(`  merge-queue: skipRebaseApprovedHumanSurface=${approvedHeadSetting.value} (${approvedHeadSetting.source})\n`);
  const rebaseBeforeEnqueue = resolveRebaseBeforeEnqueue(process.env, {
    platform: platformPreference('drain'), tool: readDeclaredDrainSettings()?.drain,
  });
  if (!AS_JSON) process.stderr.write(`  rebase-before-enqueue: ${rebaseBeforeEnqueue.value} (${rebaseBeforeEnqueue.source})\n`);
  const approvedHeadHold = (v, headSha = v.listedHeadSha || v.headSha, { strict = false, onUnreadable = null } = {}) => {
    // Only the queue can retest an unchanged head against main. Direct merges (including sibling repos)
    // still need the drain's rebase/refresh path, regardless of the head's human approval.
    if (!mergeStrategy.queueOwnsFreshness(v.repo)) return false;
    try {
      // Strict (fail closed): an unrecognised env override counts as ON, never silently as off.
      const settingValue = strict && approvedHeadSetting?.envInvalid ? 'on' : approvedHeadSetting?.value;
      if (strict && (!['on', 'off'].includes(settingValue)
          || !['env', 'settings'].includes(approvedHeadSetting?.source)))
        throw new Error('approval settings unreadable or unresolvable; operator must inspect approval configuration');
      const cwd = isLocalRepo(v.repo) ? process.cwd() : siblingCloneDir(v.repo);
      if (settingValue === 'on' && !cwd) throw new Error('no PR clone for approved-head proof');
      // Refresh authorization must observe approval added since the memo was populated.
      const decision = readApprovedHumanSurfaceHold({ setting: settingValue, pr: v.num, repo: v.repo || localSlug,
        expectedHead: headSha, exec: (file, args, opts) => file === 'gh'
          ? (strict ? createMqLiveReader((_file, argv, options) => readGh(argv, options))('gh', args, opts) : readGh(args, opts))
          : execFileSync(file, args, { ...opts, cwd }) });
      if (decision.hold && !AS_JSON) process.stderr.write(`  ⏸ PR ${repoTag(v.repo)}${v.num}: ${decision.reason}\n`);
      return decision.hold;
    } catch (e) {
      process.stderr.write(`  ⚠ PR ${repoTag(v.repo)}${v.num}: approved-head proof unreadable (${String(e?.message ?? e).replace(/[\r\n]+/g, ' ')}); ${strict ? 'not requesting same-head refresh' : 'using legacy rebase/refresh path'}\n`);
      if (strict) { onUnreadable?.(e); return true; }
      return false;
    }
  };
  const prestageSetting = __t.time('setup.policy', () => resolvePrestageSettings({ log: line => process.stderr.write(`${line}\n`) }));
  // Prepared admission is still a candidate selection: honor the same resolved repo set and
  // operator label/base filters as listOne before consuming (or invalidating) a cached preparation.
  // The entry stores labels as their sorted-name signature; a missing entry falls through to the miss path.
  const prepared = !DRY_RUN && flags['from-green-event'] && onlyPr != null ? prestageCache.get(localSlug, Number(onlyPr), prestageSetting.value.prestageTtlMin) : null;
  const preparedLabels = (() => { try { return JSON.parse(prepared?.labels ?? 'null'); } catch { return null; } })();
  // `--only` matches the listing's string comparison (`matchesOnlyTarget`): `--only=042` selects no PR there.
  if (!DRY_RUN && flags['from-green-event'] && onlyPr != null && String(Number(onlyPr)) === String(onlyPr) && !onlyRepo && REPOS.some(isLocalRepo) && mergeStrategy.enqueues(null)
      && (!prepared || operatorSelects({ ...prepared, labels: preparedLabels }))) {
    // The global stop-the-line signal can change independently of any PR head/label.
    const freeze = redMainBypass ? null : await __t.timeAsync('setup.opsFetch', readDrainFreezePass);
    const hold = redMainBypass ? null : __t.time('setup.opsFetch', () => drainFreezeSignal({ state: freeze, mainRedState: readMainRedState(), priority: readMainRedPriority(), now: Date.now(), holdOn: __t.time('setup.policy', () => resolveRedMainHoldSetting()).value === 'on' }));
    const blocked = hold?.red && decideRedMainHold({ num: onlyPr, isLocal: true, signal: hold, setting: 'on' }).hold;
    passMainFix = mainFixFrom(hold);
    let prestageShadowCandidate;
    const fast = blocked ? { fallback: true } : await enqueuePrestage({ cache: prestageCache, repo: localSlug, num: Number(onlyPr), settings: prestageSetting,
      readPr: async () => {
        const { stdout } = await execFileP('gh', ['pr', 'view', String(onlyPr), ...repoFlag(null), '--json',
          'number,headRefOid,labels,statusCheckRollup,state,isDraft,body,baseRefName,reviewDecision,mergeable,mergeStateStatus'], { encoding: 'utf8' });
        const pr = JSON.parse(stdout);
        // The cache is re-read inside enqueuePrestage, so a concurrently written entry may be unchecked here. Out of
        // scope is not stale: throwing falls back without dropping it (a null read would invalidate it).
        if (!operatorSelects(pr)) throw new Error('PR outside this run\'s --label/--base selection');
        // The same full `--check` read the listing and the pre-merge re-read use: gh caps the rollup at 100 contexts.
        const resolved = await resolveChecks(null, pr);
        const checks = readReviewChecks({ repo: localSlug, headSha: pr.headRefOid });
        return attachLiveFixClaim({ ...resolved, statusCheckRollup: checks,
          rowsComplete: checks.rowsComplete, rowsHead: checks.rowsHead },
        { claimKey: repoKeyForSlug(localSlug), readClaim: readLiveFixClaim });
      },
      withLock: fn => withLandWriteLock(fn, { runUnlockedOnContention: false }),
      fixClaimHeld: () => prestageFixClaimHeld(onlyPr, { claimKey: repoKeyForSlug(localSlug) }),
      // Preparation's branch is only a hint; this process must verify before any enqueue authorization.
      beforeEnqueue: async (c, sha, entry) => {
        const liveBranch = await __t.timeAsync('gate.defaultBranch', () => verifyDefaultBranch(c.repo || localSlug));
        const hold = defaultBranchHold(entry.baseRefName, liveBranch);
        if (hold) throw new Error(hold);
        prestageShadowCandidate = { repo: c.repo || localSlug, num: c.num, headSha: sha };
        // Eligibility was just checked live. No label reads are added for telemetry.
        try {
          asyncShadow?.observePass({ candidates: [prestageShadowCandidate], observedPrs: [prestageShadowCandidate] });
          shadowObserved = true;
        } catch { /* Timing only. */ }
        return announceAndRetargetBeforeLand(c, { preread: fetchPrComments(c.repo, c.num), defaultBranch: liveBranch });
      },
      enqueue: (c, sha, entry) => enqueueWithSameHeadGuard(c, sha, { prepared: entry.queueAdmission, comments: entry.queueAdmission.comments }, approvedHeadHold, asyncShadow),
      recordLanded: recordLandedLedgerFacts,
      requiredCheck: REQUIRED,
      mayMerge: () => askMergeOwner({ env, repo: localSlug, num: Number(onlyPr) }).allowed,
    });
    if (!fast.fallback) {
      const result = { ok: true, prestaged: true, considered: 1, merged: [], failed: [], pendingRebased: [], deferred: [],
        enqueueOutcomes: [] };
      // "Not our turn" is not an outcome of this request: nothing is recorded for it.
      if (fast.kind !== 'merge-owner') recordEnqueue(result.enqueueOutcomes, localSlug,
        { num: Number(onlyPr), repo: localSlug, outcome: fast.enqueued ? 'enqueued' : 'not-enqueued', kind: fast.kind || 'prestage', ...fast });
      summarizeAsyncShadow(result.enqueueOutcomes, prestageShadowCandidate ? [prestageShadowCandidate] : []);
      return { result, merged: [], failedMerges: [], unansweredMerges: [], pendingRebased: [], deferred: [], duplicateIdsOnMain: [] };
    }
    process.stderr.write('drain-prestage: cache miss/stale — full fast drain\n');
  }
  // xym8nt4 — the repair PRs as of pass start, BEFORE the heal/rebase steps consult card-group membership (the
  // red-main hold below refreshes it with the freeze applied). Records only: a manual freeze is re-read there.
  passMainFix = !redMainBypass && __t.time('setup.policy', () => resolveRedMainHoldSetting()).value === 'on'
    ? __t.time('setup.opsFetch', () => mainFixFrom(drainFreezeSignal({ state: {}, mainRedState: readMainRedState(), priority: readMainRedPriority(), now: Date.now(), holdOn: true })))
    : new Set();
  // Keep listing, bare-loop and review-escalation policy on one fresh snapshot per pass.
  const workflowEditSetting = __t.time('setup.policy', () => resolveDrainWorkflowEditHuman());
  process.stderr.write(`policy · drainWorkflowEditHuman=${workflowEditSetting.value} (${workflowEditSetting.source})\n`);
  const workflowReadOptions = (v) => ({ files: v.listedFiles, filesComplete: v.listedFilesComplete,
    listedHeadSha: v.listedHeadSha, workflowEditSetting: workflowEditSetting.value,
    local: isLocalRepo(v.repo), defaultBranch: defaultBranchOf(v.repo), pinnedCwd: drainPinnedCwd(v.repo, { isLocalRepo, siblingCloneDir }) });
  // x2e120n — the pass timer starts at sweepOnce entry, including setup. See pass-timings.mjs's header for the full
  // rationale; the short version: attach `result.timings` + print one unconditional stderr summary line so
  // "why is a pass slow" has a real breakdown instead of a single opaque `ms`.
  fastContextRows = null;
  let passListingSnapshot = listingSnapshot;
  // The same full target read serves both listing paths. Comments remain at the writer-contract gate.
  const readFullListingPr = async (repo, num, fullContext = false) => {
    const fields = fullContext || RECONCILE ? SWEEP_LIST_FIELDS
      : CANDIDATE_ONLY_FIELDS + (workflowEditSetting.value !== 'off' ? ',files' : '');
    const { stdout } = await execFileP('gh', ['pr', 'view', String(num), '--repo', repo || localSlug, '--json', `${fields},updatedAt,state,isDraft`],
      { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    const pr = JSON.parse(stdout.trim() || 'null');
    if (!pr) return null;
    const resolved = (await resolveListedChecks(repo, [pr]))[0];
    // Flattened gh views cannot attest completeness. Read every check/status on the
    // listed head so a capped rollup cannot hide CodeQL or another blocking context.
    try {
      const checks = await readFreshGateChecks({ repo: repo || localSlug, headSha: pr.headRefOid,
        concurrency: resolvedMergePolicy.policy.concurrency.gateReads });
      return { ...resolved, statusCheckRollup: checks,
        rowsComplete: checks.rowsComplete === true, rowsHead: checks.rowsHead };
    } catch {
      // Keep the ordinary incomplete-evidence skip and its complete-live-read retry.
      return { ...resolved, rowsComplete: false, rowsHead: null };
    }
  };
  if (fastContextEnabled) {
    // Canonical slugs here; the rest of the drain retains its cwd/null repo sentinel.
    const slugs = [...new Set(CONTEXT_REPOS.map(repo => repo || localSlug))];
    const listLean = repo => listLeanOpenPrsPaged({ repo,
      readPage: async query => {
        const { stdout } = await execFileP('gh', ['api', 'graphql', '-f', `query=${query}`],
          { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 60_000, env: { ...process.env, GH_REPO: repo } });
        return stdout;
      },
    });
    // Source rows are only BASE facts: every non-target row is identity-checked (head/updatedAt) against a live lean
    // inventory and re-read when it differs, and the target plus its related set are read live. A mutation-dirtied
    // source is refreshed through the strict shared reader for catch-up, with a budget across all stages.
    // mergeQueue.fastDrain.selfRefresh (standard OFF) controls only the existing looser dirty/age read mode.
    const selfRefresh = fastDrainListing.selfRefresh === true;
    const readSnapshot = repo => readSharedOpenPrs({ repo, fields: `${SWEEP_LIST_FIELDS},updatedAt,rowsHead,rowsComplete`, caller: 'merge-ai-prs.mjs',
      cacheOnly: true, ...(selfRefresh ? { ignoreDirty: true, ttlMs: FAST_DRAIN_SOURCE_MAX_AGE_MS } : {}) });
    // Cross-PR gates need: open item/dependency identities (blockedBy/stackParents), couple refs
    // and carrier health, card-group membership, and complete file sets for overlap/queue ordering.
    // The lean number/head/updatedAt/base/draft/state inventory validates cached facts; only the target
    // and its dependency/couple/group/overlap component need full live PR/check reads in target scope.
    // Full-scope lifecycle reconciliation also needs live CI/mergeability for every PR it can mutate:
    // check reruns need not change the PR's head or updatedAt. Commits follow the same scope policy.
    // Catch-up shares base facts across children; each reuse revalidates lean membership. Unknown evidence defers.
    const passBranches = new Map();
    let passBranchChanged = false;
    const rows = await __t.timeAsync('listing', () => readFastDrainContext({ repos: slugs, targetRepo: localSlug, onlyPr,
      concurrency: resolvedMergePolicy.policy.concurrency.gateReads, failClosed: !!flags['from-catch-up'],
      ...((flags['from-catch-up'] && passListingSnapshot) || selfRefresh ? { targetMaxAgeMs: 60_000 } : {}),
      readInventory: flags['from-catch-up'] && passListingSnapshot ? () => readFastDrainPassInventory({ path: passListingSnapshot,
        repos: slugs, targetRepo: localSlug, readSnapshot, listLean,
        // A stale cache-only source would otherwise fail every catch-up child until the next full pass.
        // Strict TTL/dirty only: the stale-ok allowance must never serve a source that catch-up already rejected.
        refreshSnapshot: budgetSnapshotRefresh((repo, { lockWaitMs }) => readSharedOpenPrs({ repo, fields: `${SWEEP_LIST_FIELDS},updatedAt,rowsHead,rowsComplete`, caller: 'merge-ai-prs.mjs',
          lockWaitMs, env: Object.fromEntries(Object.entries(process.env).filter(([k]) => k !== 'WE_PR_SNAPSHOT_STALE_OK_MS')) }),
        { stageMs: 45_000, cumulativeMs: 120_000 }),
        log: line => process.stderr.write(`${line}\n`),
        concurrency: resolvedMergePolicy.policy.concurrency.gateReads,
        readMain: async repo => {
          // Each before/after membership probe needs its own live read, not a memoized gate result.
          const defaultBranch = await newDefaultBranchReader()(repo);
          if (!defaultBranch) throw new Error('default branch unresolved live');
          if (passBranches.has(repo) && passBranches.get(repo) !== defaultBranch) passBranchChanged = true;
          passBranches.set(repo, defaultBranch);
          const { stdout } = await execFileP('gh', ['api', `repos/${repo}/git/ref/heads/${defaultBranch}`, '--jq', '.object.sha'],
            { encoding: 'utf8', timeout: 60_000, maxBuffer: 1024 * 1024 });
          return { sha: stdout.trim(), defaultBranch };
        },
      }) : undefined,
      readSnapshot,
      listLean,
      readFull: (repo, num) => readFullListingPr(repo, num, true),
      refreshPr: repo => RECONCILE && fastDrain.scope === 'full' && REPOS.some(r => (r || localSlug) === repo),
      readManifests: async entries => {
        // Reuse the normal bounded manifest/commit reader and its identity cache; collectContext
        // then consumes these same reads instead of repeating the legacy-manifest fan-out.
        const flat = entries.map(({ repo, p }) => ({ repo: CONTEXT_REPOS.find(r => (r || localSlug) === repo), p }));
        const reads = await fetchContextReads(flat);
        return new Map(flat.map(({ repo, p }) => {
          const r = reads.get(prCacheKey(repo, p.number));
          if (!r || r.degraded || r.transient || r.malformed) throw new Error('manifest evidence incomplete');
          return [fastDrainPrKey(repo || localSlug, p.number), r.manifest];
        }));
      },
      readGroups: () => { const path = resolveCardGroupStatePath(); return path ? readGroupState(path) : { groups: [] }; },
      time: (phase, fn) => __t.timeAsync(phase, fn), log: line => process.stderr.write(`${line}\n`),
    })).catch(error => {
      if (!passBranchChanged || !error.cause?.message?.startsWith('pass main changed while reading')) throw error;
      // The parent round's branch evidence is no longer usable by the slow listing path either.
      passListingSnapshot = null;
      process.stderr.write('fast-drain: default branch changed during membership — discarded pass snapshot; falling back to live listing\n');
      return null;
    });
    // Fast rows replace the whole repo listing: an incomplete PR must send its repo through
    // the existing slow path, rather than disappear from labels, rebase or classification.
    if (rows) fastContextRows = new Map([...new Set([...CONTEXT_REPOS, ...REPOS])]
      .map(repo => [repo, rows.get(repo || localSlug)])
      .filter(([, prs]) => prs?.every(p => p.rowsComplete === true)));
  }
  // #2257 — collect + classify across EVERY repo in the sweep set into ONE global candidate list. PR numbers
  // are per-repo (WE #10 ≠ FUI #10), so each verdict carries its own `repo` + head ref instead of a
  // number-keyed cross-repo map. The single list is what lets the cascade honour cross-repo `blockedBy`.
  const reconciledLabels = [];
  const verdicts = [];
  // #2417 — list ALL repos CONCURRENTLY up front (was one `gh pr list` per repo, serial, interleaved with the
  // per-repo processing below). A single repo's list failure is a bad-env hard-fail, preserved — but
  // now surfaced after the concurrent batch instead of mid-loop. #3383 gh-error — exit 4, distinct from the
  // dup-id tripwire's exit 3, so a transient/rate-limited `gh` listing is never misread as a duplicate NNN on
  // main. The rollup + mergeable come from the list;
  // commits (the AI gate) are fetched per-PR below (asking for them in the list overflows GitHub's node cap).
  // #gh-graphql-budget — GitHub prices this list by the page it REQUESTS, not the PRs it returns: `--limit 100`
  // over a handful of queued PRs cost 3 points x 3 repos every pass. Kept a LIVE read (it is the merge-candidate
  // set, so it must not lag a just-removed `ready-to-merge`), but sized off the shared snapshot's open count and
  // re-listed at OPEN_PR_LIST_LIMIT when that page came back full.
  // #4108 — moved AHEAD of the (RECONCILE-gated) open-PR context below: this listing now also SERVES that
  // context for every repo in `REPOS` (via `SWEEP_LIST_FIELDS`'s widened `--json`), instead of the context
  // issuing its OWN separate `gh pr list` for the same repo right after this one finishes. The two were
  // SEQUENTIAL (not concurrent) full round-trips for the identical open-PR set every pass RECONCILE is on —
  // the double-listing this item closes.
  const listOne = async (repo) => {
    if (fastContextRows?.has(repo)) {
      const rows = fastContextRows.get(repo);
      return { repo, rows, prs: rows.filter(operatorSelects), listing: 'live', complete: true };
    }
    // #no-label-search (2026-09-27 live incident) — `gh pr list --label` is served by GitHub's issue-SEARCH
    // index, a separate, much smaller budget than the ordinary GraphQL list this call already is. The drain
    // failed every pass on "API rate limit already exceeded" from THAT bucket while the real GraphQL budget
    // still had 2000+ points left. `labels` is already requested in --json below, so filter client-side
    // instead of passing `--label` — identical candidate set, no search-backed call at all.
    // #4108 (converge round 1, 4/5 jurors) — `--base` is likewise applied CLIENT-SIDE below (`filterOpenPrsByBase`,
    // see its docblock for why), never as a server-side `gh pr list --base` flag on THIS call: `rows` (the raw
    // fetch, before either filter) is what `liveListingsByRepo` hands to the RECONCILE context, and that context
    // must stay base-blind (#2421).
    const run = async (limit) => {
      // #4108 (converge round 2) — only widen to SWEEP_LIST_FIELDS when RECONCILE is actually on: that is the
      // ONLY case anything reuses this repo's rows for the context (see `liveListingsByRepo` below). RECONCILE
      // off means this call is never reused, but the workflow-edit gate still needs `files` when enabled.
      const listArgs = ['pr', 'list', ...repoFlag(repo), '--state', 'open', '--limit', String(limit),
        '--json', RECONCILE ? SWEEP_LIST_FIELDS
          : CANDIDATE_ONLY_FIELDS + (workflowEditSetting.value !== 'off' ? ',files' : '')];
      const { stdout } = await execFileP('gh', listArgs, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
      return parseListOutput(stdout, { repo });
    };
    try {
      const slug = repo || localSlug;
      let listed = {};
      const roundPath = passListingSnapshot && isFastDrainTarget(repo, { number: onlyPr }) ? passListingSnapshot : null;
      const readTarget = () => __t.timeAsync('listing.target', () => readFullListingPr(repo, onlyPr));
      const listLive = async () => {
        let snapshotSeed;
        // Snapshot rows seed heavy fields only. The open set must still be listed live:
        // refreshing only the target can miss a newly opened blockedBy/stack/couple sibling.
        if (!roundPath && slug && onlyPr != null && fastDrainListing.listing === 'snapshot' && isFastDrainTarget(repo, { number: onlyPr })) {
          const fields = RECONCILE ? SWEEP_LIST_FIELDS
            : CANDIDATE_ONLY_FIELDS + (workflowEditSetting.value !== 'off' ? ',files' : '');
          try {
            const snap = __t.time('listing.snapshot', () => readSharedOpenPrs({ repo: slug, fields: `${fields},updatedAt`, caller: 'merge-ai-prs.mjs', cacheOnly: true }));
            if (snap == null) {
              process.stderr.write('fast-drain: listing fell back to live (snapshot disabled/unavailable)\n');
            } else {
              const targetRow = await readTarget();
              snapshotSeed = mergeLiveTargetIntoRows(snap, targetRow, onlyPr);
            }
          } catch {
            process.stderr.write('fast-drain: listing fell back to live (snapshot or live target read failed)\n');
          }
        }
        if (slug) {
          const paging = resolvePrListPaging();
          const heavyFields = ['body', ...((RECONCILE || workflowEditSetting.value !== 'off') ? ['files'] : [])];
          // Seed body/files from the host-shared snapshot (its heavy copies persist across drain processes); a seed
          // row is used only when its updatedAt + head SHA match the LIVE page row, so it never serves stale content.
          let seed = snapshotSeed || [];
          if (!snapshotSeed) {
            // Cache-only within the snapshot's normal TTL and dirty rules (same bounds as before, so heavy-field
            // staleness is unchanged); a stale or dirty snapshot just gives no seed. The old fresh-or-refresh read ran a second full paged
            // listing (60-200 s) inside the pass. The seed never decides the open set: the live listing does.
            try { seed = __t.time('listing.seed', () => readSharedOpenPrs({ repo: slug, fields: 'number,updatedAt,headRefOid,body,files', caller: 'merge-ai-prs.mjs', cacheOnly: true })) || []; } catch { seed = []; }
          }
          listed = await __t.timeAsync('listing.pages', () => withListRetry(() => listOpenPrsPagedHydrated({ repo: slug, exec: execFileSyncThrottled, execAsync: execFileP, paging,
            heavyFields, needsHeavy: RECONCILE ? () => true : operatorSelects, cache: drainHeavyCacheByRepo.get(repo) || {}, seed,
            maxRows: OPEN_PR_LIST_LIMIT, execOpts: { throttle: { op: 'pr list (drain page)' } } }), { repo: slug, op: 'drain-list', daemon: 'drain' }));
          drainHeavyCacheByRepo.set(repo, listed.cache);
        } else if (!slug) {
          // Cwd repo identity unresolved: retain the legacy gh discovery path only here.
          const sized = candidateListLimit(repo);
          let rows = await run(sized);
          if (rows.length >= sized) rows = await run(OPEN_PR_LIST_LIMIT);
          listed = { rows, truncated: rows.length >= OPEN_PR_LIST_LIMIT };
        }
        return __t.timeAsync('listing.checks', () => resolveListedChecks(repo, listed.rows));
      };
      const rows = roundPath && slug
        ? await readFastDrainRoundListing({ path: roundPath, repo: slug, onlyPr, readTarget, requireDefaultBranch: false,
          defaultBranch: async () => {
            await __t.timeAsync('listing.defaultBranch', () => resolveDefaultBranch(repo));
            return defaultBranchHintsByRepo.get(repo) ?? null;
          },
          reuseDefaultBranch: name => { if (typeof name === 'string' && name.trim()) defaultBranchHintsByRepo.set(repo, name); },
          listLive })
        : await listLive();
      const listedRows = Array.isArray(rows) ? rows : [];
      const truncated = Array.isArray(rows) && isDegradedOpenPrListing(rows.length, OPEN_PR_LIST_LIMIT);
      // Preparation observes the same release-label and operator label filter as the full drain.
      const prs = listedRows.filter(operatorSelects);
      if (listed.truncated || truncated) process.stderr.write(`  ⚠️  DEGRADED drain listing for ${repoTag(repo) || 'cwd'}: the open-PR list hit the --limit ${OPEN_PR_LIST_LIMIT} cap — it MAY be truncated, so a ${label || 'candidate'} PR past it can be missing this pass (#no-label-search)\n`);
      // A round listing is candidate evidence only, even after its target is refreshed.
      // Context must re-list live to discover newly opened blockers/carriers/siblings.
      return { repo, prs, rows, listing: roundPath ? 'snapshot' : 'live', complete: !roundPath && !listed.truncated && !truncated, readLiveRows: listLive };
    }
    catch (e) { return { repo, err: describeGhListError(e) }; }
  };
  const resolveDefaultBranch = (repo) => resolveCachedDefaultBranch({
    repo: repo || localSlug, key: repo, map: defaultBranchHintsByRepo,
    readRound: () => passListingSnapshot && isFastDrainTarget(repo, { number: onlyPr })
      ? readFastDrainRoundDefaultBranch({ path: passListingSnapshot, repo: repo || localSlug }) : null,
  });
  const resolveBranches = () => __t.timeAsync('listing.defaultBranch', () => mapWithConcurrency(REPOS.filter(repo => fastContextEnabled || !(passListingSnapshot && isFastDrainTarget(repo, { number: onlyPr }))), resolvedMergePolicy.policy.concurrency.gateReads, resolveDefaultBranch));
  const listRepos = () => mapWithConcurrency(REPOS, REPOS.length, listOne);
  let [listings] = await __t.timeAsync('listing', () => fastContextEnabled
    ? fastDrainListingAfterBranches({ resolveBranches, list: async () => [await listRepos()] })
    : Promise.all([listRepos(), resolveBranches()]));
  if (passListingSnapshot) await Promise.all(REPOS.filter(repo => isFastDrainTarget(repo, { number: onlyPr })).map(resolveDefaultBranch));
  // One repo's failed listing no longer kills the pass: it is logged as failed and the other repos proceed
  // (`partitionListings`). Only when EVERY repo failed is it the old bad-env hard-fail. The failed repo is absent
  // from the live rows, so the context re-list also fails and the couple gate fails closed for it.
  const { ok: okListings, failed: failedListings } = partitionListings(listings);
  if (failedListings.length && !okListings.length) { const listErr = failedListings[0]; fail('gh-error', `gh pr list${listErr.repo ? ` --repo ${listErr.repo}` : ''} failed [${listErr.err.kind}]: ${listErr.err.text}${listErr.err.hint ? ` — ${listErr.err.hint}` : ''}`, 4); }
  for (const l of failedListings) process.stderr.write(`⚠️  DRAIN LISTING UNREADABLE — ✗ repo ${l.repo || 'cwd'} FAILED to list [${l.err.kind}]: ${l.err.text} — candidates for this repo are UNKNOWN (not 0); retrying next pass\n`);
  listings = okListings;
  // Do not prune against failed, truncated or round-snapshot listings, nor the
  // later --pr narrowing: none proves that another marked PR left the queue.
  for (const listing of listings) {
    if (!listing.complete) continue;
    const repo = listing.repo || localSlug;
    updateStuckUnknown(pruneStuckUnknown(stuckUnknownMarks, {
      prs: listing.prs.map(pr => ({ repo, num: pr.number })), listedRepos: [repo],
    }));
  }
  // #4108 — reuse only this pass's live listings; round snapshot rows never serve context.
  // See `buildLiveListingsByRepo`'s docblock for why
  // it is `rows`, never `prs`), reused below so `collectContext` need not re-list any repo in `REPOS`. `l.rows`
  // is always an array here (never undefined): the `listErr` check above already `fail()`-exited on any entry
  // that lacks one (an errored `listOne` returns `{repo, err}`, no `rows`).
  const liveListingsByRepo = buildLiveListingsByRepo(listings);
  const readLiveRowsByRepo = new Map(listings.filter(l => l.listing === 'snapshot').map(l => [l.repo, l.readLiveRows]));
  // #2421 — the shared open-PR listing + manifest reads + cross-repo item-openness set the reconcile below
  // needs, computed ONCE for this pass (RECONCILE-gated — same cost profile as the reconcile it feeds: free on
  // a bare, unlabelled sweep). #4108 — reuses `liveListingsByRepo` above instead of re-listing every repo in
  // `REPOS`.
  // #xc7p3q9 (B3) — when the blind context is NEVER collected (`RECONCILE` false: a bare `/merge` sweep or
  // `--no-reconcile-labels`), it is INCOMPLETE by construction — `contextComplete:false` — so the couple gate
  // fails closed (a coupled impl defers rather than orphan-landing past a carrier the gate cannot see).
  const prsByRepo = narrowPrsByRepo(listings, { onlyPr, onlyRepo, repos: REPOS, isLocalRepo });
  const openPrContext = await repollThenCollectContext({
    repoll: async () => {
      await triggerMergeabilityRecompute({ prsByRepo,
        recompute: ({ repo, num }) => {
          const slug = repo || localSlug;
          return execFileP('gh', ['api', `repos/${slug}/pulls/${num}`], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
        },
        log: line => process.stderr.write(`${line}\n`),
      });
      await repollUnknownListings({ ...unknownRecovery, marks: passStuckUnknownMarks(), prsByRepo, read: fetchFreshPrForRevalidation, setting: UNKNOWN_RETRY, concurrency: resolvedMergePolicy.policy.concurrency.gateReads, sleep: ms => new Promise(resolve => setTimeout(resolve, ms)) }); emitStuckUnknownAlerts();
    },
    collect: () => (RECONCILE ? __t.timeAsync('listing', () => __t.timeAsync('listing.context', () => collectContext(liveListingsByRepo, readLiveRowsByRepo))) : reduceOpenPrContext({ listings: [], reads: new Map(), reconcileRan: false })),
  });
  // Eviction needs live labels for ALL open PRs, including manually queued entries absent from follow-ups.
  // Round snapshots are candidate evidence only. Reuse the live context listing when available; a bare
  // fast drain must obtain its own fresh rows. Failed context reads already log and contribute no rows.
  for (const listing of listings) {
    if (DRY_RUN || !mergeStrategy.enqueues(listing.repo)) continue;
    try {
      const rows = listing.listing !== 'snapshot' ? listing.rows
        : RECONCILE ? openPrContext.prsByRepo.get(listing.repo) ?? []
          : await __t.timeAsync('listing.eviction', listing.readLiveRows);
      mergeStrategy.dequeueSendBacks(rows, listing.repo);
    } catch (e) {
      process.stderr.write(`  ⚠ merge-queue dequeue sweep for ${repoTag(listing.repo) || 'cwd'} failed (${describeGhListError(e).text}) — retried next pass\n`);
    }
  }
  // Issue live branch reads after ALL synchronous page work, including context/eviction fallback.
  // A parent's round snapshot or host cache never populates the authoritative map.
  await __t.timeAsync('gate.defaultBranch', () => mapWithConcurrency(REPOS
    .filter(repo => prsByRepo.get(repo)?.length), resolvedMergePolicy.policy.concurrency.gateReads, repo => verifyDefaultBranch(repo || localSlug)));
  // #xc7p3q9 (R2) — the operator escape hatch symmetric to `--no-review-escalation`: `--assume-complete-context`
  // FORCES the context complete so a genuinely-stuck couple (e.g. a persistent read-noise fail-closed) can land
  // short of editing the script. Prints a LOUD one-line waiver. Off by default; the fail-closed gate stays live.
  if (ASSUME_COMPLETE_CONTEXT && !openPrContext.contextComplete) {
    openPrContext.contextComplete = true;
    if (!AS_JSON) process.stderr.write('  ⚠ --assume-complete-context: FORCING contextComplete=true — the couple gate will treat a carrier ABSENT from this pass\'s (possibly incomplete) open-PR context as LANDED. Operator waiver; use only to unstick a queue you have verified by hand (#xc7p3q9 R2).\n');
  }
  // #2683 — the `--only` target is repo-scoped (see `matchesOnlyTarget`): `--only-repo=<slug>` names the repo;
  // a single-repo sweep (`--this-repo` / `--repos=<one>` — the legacy `/pr`+`/finish` callers) matches its one
  // repo; a multi-repo default sweep with no `--only-repo` disambiguates to the LOCAL repo. This narrows the
  // MERGE candidate set to the one target PR (the fast-drain contract) while the full REPOS listing still feeds
  // the cross-repo ordering context below.
  // #xc7p3q9 (Fix 4) — the REAL `--only`/`--repos` narrowing is now `narrowPrsByRepo` (shared with the
  // test suite so tests drive the same wiring runCli does).
  // #2417 — fan out the per-PR commits + manifest reads across EVERY candidate PR at once (bounded pool),
  // cached across `--watch` passes on unchanged head SHA + body — was one serial `gh pr view --json commits` + one
  // serial manifest probe per PR, one repo at a time (~2×N serial `gh` round-trips a pass). The merge cascade
  // downstream keeps branch and main writers serial; independent queue preparation uses its own bounded pool.
  const sweepFlat = [];
  for (const repo of REPOS) for (const p of (prsByRepo.get(repo) || [])) sweepFlat.push({ repo, p });
  const sweepReads = await __t.timeAsync('classifyGateReads', () => fetchPrReadsCached(sweepFlat, {
    concurrency: resolvedMergePolicy.policy.concurrency.gateReads,
    cache: sweepReadCache,
    keyOf: ({ repo, p }) => prCacheKey(repo, p.number),
    shaOf: ({ p }) => prReadCacheIdentity(p),
    isDegraded: (v) => !!v?.degraded || !!v?.transient, // #2417 review — an error-path or non-head read is NOT cached
    fetchOne: async ({ repo, p }) => {
      const [commitsRes, manifestRes] = await Promise.all([fetchPrCommits(repo, p), readPrManifest(repo, p.headRefName, p.body, p.number, prHeadSha(p))]);
      return shapeOpenPrRead({ manifestRes, commitsRes });
    },
  }));
  // #2421 (generalizes #2216) — total ci-lifecycle relabel first, per swept repo.
  const __gateReadsT0 = __t.mark();
  for (const repo of REPOS) reconciledLabels.push(...reconcileCiLifecycleLabels(repo, openPrContext));
  try {
    const settings = resolveRefreshSettings(), log = AS_JSON ? { write() {} } : process.stderr;
    logRefreshSettings(settings, log);
    const repo = REPOS.find(isLocalRepo);
    const refusal = assertCapability(localSlug, 'review');
    if (refusal) log.write(`renamed-pr-refresh: ${refusal.why}\n`);
    if (!refusal && REPOS.some(isLocalRepo)) await runRenamedPrRefresh({ prs: fastDrainPrs(repo, openPrContext.prsByRepo.get(repo) || []), slug: localSlug, root: process.cwd(), settings, dryRun: DRY_RUN, log });
  } catch (e) { if (!AS_JSON) process.stderr.write(`renamed-pr-refresh: ${e.message}\n`); }

  // #xc7p3q9 (Fix 4 / B12) — the narrow→classify→attach→couple-join sequence is now `prepareDrainVerdicts`, the
  // SAME wiring the test suite drives, so a future edit that drops `truncated`/`contextComplete` from the couple
  // gate (or builds carrier health from the narrowed listings) breaks a test instead of silently regressing. The
  // impl-PR→WE-manifest `laneRef` join inherits each manifest-less impl half's couple item + blockedBy +
  // stackParents, and the couple gate reads carrier HEALTH from the label/only/repo-BLIND constellation-wide
  // context (`buildCarrierHealth`) — NOT the narrowed list — so a stripped/narrowed-but-HEALTHY carrier lets the
  // impl land (Fix 1) while a held/unnameable/degraded/truncated/absent-in-an-incomplete-context carrier defers
  // BOTH halves (B7). The per-PR review-escalation waiver (#2820/#2423) is threaded via `escalationRelief`.
  // #xc7p3q9 (R11) — build verdicts from the SINGLE `prsByRepo` narrowed above (no second narrow inside
  // `prepareDrainVerdicts` — the round-1 double-narrow the reviewer flagged). The couple JOIN is deferred to
  // `planDrainPass` AFTER the escalation/park pass (R5), so `held` is read from each carrier's final decision.
  const queueEnqueueMode = queueEnqueueModeFromPolicy(resolvedMergePolicy);
  const queueRequiredChecksOf = createQueueRequiredChecksOf({
    queueEnqueueMode, isLocalRepo, localSlug, defaultBranchOf,
    onRead: (checks) => {
      if (checks && !AS_JSON) process.stderr.write(`  github-merge-queue: BLOCKED PRs with all required checks green (${checks.join(', ')}) are enqueue-eligible\n`);
    },
  });
  // The existing queue reader accepts only the full live protection/ruleset union.
  const queueCheckEvidenceOf = (repo) => {
    const checks = queueRequiredChecksOf(repo);
    return { queueRequiredChecks: checks, requiredNames: checks, rosterSource: checks ? 'live' : 'unavailable' };
  };
  verdicts.push(...buildDrainVerdicts({
    preparePendingCi: prestageSetting.value.prestageWhileCiRuns && queueEnqueueMode && !!REVIEW_ESCALATION,
    queueRequiredChecksOf,
    prsByRepo,
    readOf: (repo, num) => sweepReads.get(prCacheKey(repo, num))?.value,
    repos: REPOS,
    requiredCheck: REQUIRED,
    escalationRelief,
    label,
    isLocalRepo,
    localSlug,
    defaultBranchOf,
  }));
  if (!DRY_RUN) {
    try {
      const sendBacks = sendBackBlockedGates({ prsByRepo, verdicts, requiredChecksOf: queueRequiredChecksOf, localSlug, defaultBranchOf,
        cwdOf: repo => isLocalRepo(repo) ? undefined : siblingCloneDir(repo),
        ledgerPath: join(dirname(refreshedStatePath()), 'drain-gate-send-backs.json') });
      for (const outcome of sendBacks) process.stderr.write(`  ${repoTag(outcome.repo)}${outcome.num} required-check send-back: ${outcome.sent ? 'review:changes' : 'skipped'}${outcome.reason ? `; ${outcome.reason}` : ''}\n`);
    } catch { process.stderr.write('  required-check send-back unavailable; failed PRs remain skipped; retry next pass\n'); }
  }
  __t.add('classifyGateReads', __t.mark() - __gateReadsT0);
  // #2393 — the `stackParents` proof-of-land gate's SECOND proof source: a parent that landed in a PRIOR drain
  // session, read off `origin/main`'s durable `bornAs:<hash>` record (#2392). Computed ONCE per pass over every
  // distinct stackParent hash (numeric ids are already-landed by construction — handled inside planLabelDrain;
  // a parent landing THIS run is captured by the caller's in-memory `landedThisPass`). `landedNumberFor` is a
  // local `git grep origin/main` — cheap, best-effort (a miss → not proven → the descendant defers, the safe
  // direction). Only meaningful for the local WE clone (where origin/main carries the backlog).
  // #999/xq985wu F2 — the SAME `bornAs`-on-main proof now also covers `blockedBy` edges, not just `stackParents`.
  // A stale/abandoned/draft/human PR — or the impl half of a couple whose WE half already landed — can keep
  // naming a LANDED item in its manifest, holding it in `orderExtraOpenItems` (the label-blind full-open set)
  // forever. Without a proof source the `blockedBy` dependent would defer permanently. Proving the blocker landed
  // on main (via `landedNumberFor`) clears the edge exactly as it does for a stackParent. Numeric blockedBy ids
  // are already-landed by construction and handled inside planLabelDrain; only hashes need the on-main lookup.
  const provenOnMain = new Set();
  const provenCandidateIds = new Set();
  for (const v of verdicts) {
    for (const sp of Array.isArray(v.stackParents) ? v.stackParents : []) provenCandidateIds.add(asItemId(sp));
    for (const b of Array.isArray(v.blockedBy) ? v.blockedBy : []) provenCandidateIds.add(asItemId(b));
  }
  for (const id of provenCandidateIds) {
    if (isHash(String(id)) && landedNumberFor(String(id), process.cwd()) != null) provenOnMain.add(id);
  }
  // #2393 — the in-memory "landed THIS run" proof set, populated on each WE-carrier merge below (the WE PR is
  // the resolve carrier + the point `bornAs` is stamped, so a descendant only counts a parent landed once the
  // parent's WE side lands — never on a green impl PR of an otherwise-broken couple). Threaded into every
  // planLabelDrain call this pass so a chain lands in order.
  const landedThisPass = new Set();
  // #2683/#xq985wu — the cross-item ORDERING CONTEXT for EVERY pass. `planLabelDrain` derives its cross-item
  // `openItems` set from the candidate `verdicts`, but those are `--label ready-to-merge`-SCOPED — so a PR that
  // is still open yet absent from the scoped list (a `--only` narrow, OR #984/#2832 having stripped
  // `ready-to-merge` from a merely-reordered held PR) would be invisible to the ordering gate, and a dependent
  // `blockedBy` it would resolve the edge as "landed" and land EARLY. Feeding the label-BLIND full open-PR item
  // set (`collectOpenPrContext` — every open PR across the swept repos, UNFILTERED by `--only` AND by `--label`)
  // as `extraOpenItems` DECOUPLES ordering from the label scope (#xq985wu): the order derives from what is
  // actually open, not from which PRs carry `ready-to-merge`. A superset is safe by construction (see
  // `planLabelDrain`: it can only ADD a defer, never drop one). Populated whenever RECONCILE ran (the
  // `--label`-scoped drain the daemon/pr-watch/full sweep fire); when it did not (the label-less orphan sweep)
  // `openPrContext.openItems` is an empty Set, which degrades to today's behaviour (the candidate list already
  // IS the full open set when unfiltered). This is what makes #984/#2832's strip of `ready-to-merge` from a held
  // PR SAFE — see the `collectOpenPrContext` note above.
  const orderExtraOpenItems = openPrContext.openItems; // label-blind full-open set feeds ordering on every pass, not just --only (#xq985wu)
  // #999/xq985wu F2 — invert `collectOpenPrContext`'s per-PR manifest map to item → holding open-PR descriptors,
  // so the stale-PR diagnostic below can NAME the open PR still holding a LANDED item open (the case the F2 fix
  // clears silently). Cheap: one pass over the already-fetched manifests.
  const openPrsNamingItem = new Map();
  for (const [pk, manifest] of openPrContext.manifestByPr || []) {
    if (!manifest || manifest.item == null) continue;
    const id = asItemId(manifest.item);
    const [repoK, numK] = String(pk).split('::');
    const tag = `${repoK === 'cwd' ? '' : repoK + '#'}${numK}`;
    if (!openPrsNamingItem.has(id)) openPrsNamingItem.set(id, []);
    openPrsNamingItem.get(id).push(tag);
  }
  const nameStaleHolders = (items) => (items || [])
    .map((id) => { const h = openPrsNamingItem.get(asItemId(id)) || []; return `#${id}${h.length ? ` (open PR${h.length > 1 ? 's' : ''} ${h.join(', ')})` : ''}`; })
    .join(', ');
  // #2222 — PRE-CHECK id-collision self-heal, retained here (THE drain, the sole writer to main, #2290) as a
  // DORMANT BACKSTOP under JIT numbering (#2288/#2291): a new item is now born hash-keyed, so a lane's NEW item
  // reusing a base `NNN` should be unrepresentable pre-land — this stays a cheap no-op on the common path, kept
  // as defense-in-depth (not deleted) rather than pruned like the now-dead duplicate precheck this same helper
  // used to run on the deprecated `/pr` producer route (pruned, #2291 — see pr-land.mjs).
  // A certified PR whose NEW backlog item reuses an id already on main fails the required `test` check (`ids
  // must be unique`), so it never becomes landable and the merge blocks the post-merge heal. Detect it cheaply
  // (base vs lane backlog names) and, only on a real collision, rebuild the lane tip with the new item
  // renumbered to a free GAP id — CI re-runs green and it lands on a later pass. Local-repo candidates only
  // (pure git plumbing needs the local clone); best-effort, never fatal. Dry-run annotates without pushing.
  const __rebaseDropT0 = __t.mark(); // covers BOTH the id-collision heal and the rebase-drop rebuild below — one
  // git-plumbing phase from the operator's point of view ("rebase-drop-manifest"), even though it's two loops.
  const healed = [];
  if (HEAL_COLLISION) {
    for (const v of verdicts) {
      // Only a certified candidate that is NOT already landable is worth healing — a red required check is the
      // symptom of the collision. A landable PR has no collision (it passed `ids must be unique`); skip it.
      const certified = !!(v.certifyLabel || v.aiGenerated);
      // #2820-review-fix (finding 4) — also skip a `reviewHeld` PR. Post-#2820, a held PR is `decision:'skip'`
      // while still GREEN and landable (the hold is its ONLY blocker — `reviewHeld` is set precisely then), so it
      // no longer satisfies the `=== 'merge'` guard and would wrongly enter the heal. Healing force-pushes the
      // lane/* ref (renumbers the NNN), moving the head out from under an active reviewer and invalidating any
      // #2409 acceptance stamped against the old SHA. The heal's premise ("a red required check is the symptom")
      // never held for a green-held PR: it has no collision to heal. Excluding `reviewHeld` restores that premise.
      if (!certified || v.prestagePendingCi || v.decision === 'merge' || v.reviewHeld || v.requiredCheckReadError) continue;
      if (!isLocalRepo(v.repo) || !v.headRef) continue;
      // #2276 — a rebase-drop candidate (stale-green + BEHIND/CONFLICTING) is healed INSIDE the rebase-drop
      // rebuild below (one rebuilt tip drops the manifest AND renumbers), so skip it here to avoid a double
      // rebuild. The standalone rebuild then only covers a collision-RED PR that is not a rebase-drop candidate.
      if (REBASE_DROP && isRebaseDropCandidate(v)) continue;
      if (cardGrouping.inGroup(v)) continue; // xym8nt4 — never move a card group member's head
      if (DRY_RUN) {
        // Cheap detect only (no push) so the dry-run plan can flag a collision without mutating anything.
        const probe = healNnnCollision({ laneRef: v.headRef, base: 'origin/main', run: (cmd, args, opts) => (args[0] === 'push' || args[0] === 'commit-tree' || args[0] === 'update-index' || args[0] === 'write-tree' || args[0] === 'read-tree' || args[0] === 'hash-object' || args[0] === 'cat-file' ? { status: 0, stdout: '' } : gitRunner(cmd, args, opts)) });
        if (probe.action === 'error' && !AS_JSON) process.stderr.write(`  ⚠ ${repoTag(v.repo)}${v.num} could not probe id collision (${probe.reason})\n`);
        continue;
      }
      const refusal = assertCapability(v.repo ?? localSlug, 'review');
      if (refusal) { v.reason = refusal.why; continue; }
      const h = healNnnCollision({ laneRef: v.headRef, base: 'origin/main' });
      if (h.action === 'rebased') {
        v.collisionHealed = h.renumbered;
        healed.push(v.num);
        // The tip advanced; its `test` check is re-running on the renumbered tree, so it lands on a later pass
        // (mirrors the rebase-drop pending-rebuild contract). Leave it skipped this pass.
        if (!AS_JSON) process.stderr.write(`  ↻ ${repoTag(v.repo)}${v.num} renumbered new-item id collision (${h.renumbered.map((r) => `#${r.oldNum}→#${r.newNum}`).join(', ')}) → ${h.newCommit.slice(0, 9)}; awaiting re-run of checks\n`);
      } else if (h.action === 'error' && !AS_JSON) {
        process.stderr.write(`  ⚠ ${repoTag(v.repo)}${v.num} id-collision heal skipped (${h.reason})\n`);
      }
    }
  }

  // Keep this wrapper in the sweep's scope so every fresh read uses its approval-proof helper and setting.
  const revalidateFresh = (repo, num, opts) => revalidateWithUnknownRetry({
    ...unknownRecovery, repo: repo || localSlug, num,
    read: async () => {
      const pr = await fetchFreshPrForRevalidation(repo, num);
      const queueOwnsFreshness = mergeStrategy.queueOwnsFreshness(repo);
      const retained = retainBypassedQueueHead(pr, {
        verdict: verdicts.find(v => v.repo === repo && v.num === num),
        setting: rebaseBeforeEnqueue.value, queueOwnsFreshness, expectedHeadSha: opts.expectedHeadSha,
        requiredCheck: REQUIRED, ...queueCheckEvidenceOf(repo),
      });
      return retainCheckedQueueHead(retained, { queueOwnsFreshness,
        requiredCheck: REQUIRED, ...queueCheckEvidenceOf(repo), expectedHeadSha: opts.expectedHeadSha,
        hold: pr?.mergeStateStatus === 'BEHIND' && approvedHeadHold({ repo, num }, opts.expectedHeadSha) });
    }, opts, setting: UNKNOWN_RETRY, sleep: sleepSync,
  });
  const refreshApprovedHead = (v, options) => {
    // Shared by freshness prechecks, required-workflow recovery and stale-merge recovery.
    const refusal = assertCapability(v.repo ?? localSlug, 'review');
    if (refusal) return { ok: false, action: refusal.kind, error: refusal.why };
    return refreshApprovedHeadChecked({
      readHold: () => {
        let unreadable = null;
        const hold = approvedHeadHold(v, options.expectedHead, { strict: true, onUnreadable: (e) => { unreadable = e; } });
        if (unreadable) throw unreadable; // strict reports an unreadable proof as a hold for the enqueue guard; the refresh must refuse instead
        return hold;
      },
      readRunId: () => {
        const facts = readMergeFreshnessFacts({ repo: v.repo, num: v.num, headSha: options.expectedHead, requiredCheck: REQUIRED,
          defaultBranch: defaultBranchOf(v.repo) || 'main', gh: (args) => readGh(args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) });
        if (facts.errors.length) throw new Error(`required run unreadable: ${facts.errors.join('; ')}`);
        return facts.pr.requiredCheck?.runId ?? null;
      },
      options, prNumber: Number(v.num), repo: v.repo || localSlug, refresh: refreshStalePr,
      warn: (msg) => process.stderr.write(`  ⚠ PR ${repoTag(v.repo)}${v.num}: ${msg}\n`),
    });
  };
  // #2198 — rebase-drop the transient manifest so a certified+green PR that is only CONFLICTING/BEHIND on the
  // shared `.lane-manifest.json` path lands instead of walling the whole queue. Per candidate: merge-tree
  // main×lane; if the ONLY conflict is the manifest, rebuild its tip onto main (manifest dropped) via pure
  // plumbing (no checkout) and push to the lane/* ref — then it is CLEAN and the cascade merges it. A real code
  // conflict stays a skip. Dry-run only ANNOTATES (no push). Disable with `--no-rebase-drop`.
  //
  // #3350 — REBASING A QUEUED PR IS THE DRAIN'S OWN JOB, and this pass is where it happens (the id-collision
  // heal just above rebuilds a tip too, and its `if (REBASE_DROP && isRebaseDropCandidate(v)) continue` defers
  // any rebase-drop candidate to this pass).
  // Invariant: do not rebase a queued PR from outside the drain.
  // Reason: `isRebaseDropCandidate` gates on `testGreen`, and a rebase restarts the required `test` check, so an
  // outside helper rebasing waiting PRs on a timer holds `testGreen` false forever — the candidacy precondition
  // never holds and the queue livelocks with every component reporting success. Both rebuilds HERE are ordered
  // against that gate and leave the PR skipped for the pass ("awaiting re-run of checks"), so the wait is
  // bounded; an outside timer is not ordered against anything and re-arms the condition indefinitely.
  // See the predicate's docblock.
  const rebased = [];
  if (REBASE_DROP) {
    for (const v of verdicts) {
      // Rebuild-to-drop the manifest when the PR is BLOCKED on it (CONFLICTING/BEHIND) OR when it is already
      // landable but still CARRIES the manifest on its head (#2183 first-lander leak — a clean merge would
      // otherwise commit the transient file to `main`). Both cases route through the same plumbing.
      if (v.prestagePendingCi || (!isRebaseDropCandidate(v) && !needsManifestStripBeforeMerge(v))) continue;
      // xym8nt4 — keep reviewed group heads stable. The queue owns combined-PR freshness; under direct merging,
      // whole-pass reconciliation closes a BEHIND/DIRTY combined PR and releases its sources for ordinary repair.
      // Wiring coverage: 'stale group freshness has an owner' exercises both strategies, roles and stale states.
      // The manifest strip is never skipped: a member that still carries the transient manifest is rebuilt as before.
      if (isLocalRepo(v.repo) && !needsManifestStripBeforeMerge(v) && cardGrouping.inGroup(v)) { if (!AS_JSON) process.stderr.write(`  ↻ ${repoTag(v.repo)}${v.num} rebase skipped: in an open card group (drain.group)\n`); continue; }
      if (approvedHeadHold(v)) {
        const pr = (prsByRepo.get(v.repo) || []).find(p => p.number === v.num);
        if (pr && mergeStrategy.queueOwnsFreshness(v.repo) && v.reason?.startsWith('merge state ')
          && classifyPr(retainCheckedQueueHead(pr, { hold: true, queueOwnsFreshness: mergeStrategy.queueOwnsFreshness(v.repo), requiredCheck: REQUIRED, ...queueCheckEvidenceOf(v.repo), expectedHeadSha: v.listedHeadSha || v.headSha }), { requiredCheck: REQUIRED, defaultBranch: defaultBranchOf(v.repo), queueRequiredChecks: queueRequiredChecksOf(v.repo) }).decision === 'merge') {
          v.decision = 'merge'; v.reason = 'approved human head retained for merge queue';
        }
        continue;
      }
      const behindCleanDir = isLocalRepo(v.repo) ? process.cwd() : siblingCloneDir(v.repo);
      const rebase = routeRebaseBeforeEnqueue(v, { setting: rebaseBeforeEnqueue.value, mergeStrategy,
        // Re-run every classifyPr guard (body, review hold, claims, checks) with BEHIND treated as queue-landable,
        // exactly as the approved-head path does; BEHIND alone must be the only thing that was blocking.
        reclassifiesMerge: () => {
          const live = (prsByRepo.get(v.repo) || []).find(p => p.number === v.num);
          return !!live && classifyPr(retainCheckedQueueHead(live, { hold: true, queueOwnsFreshness: true, requiredCheck: REQUIRED, ...queueCheckEvidenceOf(v.repo), expectedHeadSha: v.listedHeadSha || v.headSha }), { requiredCheck: REQUIRED,
            defaultBranch: defaultBranchOf(v.repo), queueRequiredChecks: queueRequiredChecksOf(v.repo) }).decision === 'merge';
        },
        manifestFree: () => !!behindCleanDir && headTreeLacksManifestFile({
          headRef: v.headRef, headSha: v.listedHeadSha || v.headSha, prNumber: v.num,
          git: (args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], cwd: behindCleanDir, maxBuffer: 16 * 1024 * 1024 }),
        }),
      });
      if (!rebase) {
        if (!AS_JSON) process.stderr.write(`  ↻ ${repoTag(v.repo)}${v.num} ${v.reason}\n`);
        continue;
      }

      // #2684 — is this a cross-locus couple's WE half that was overlap-stacked on its impl tip? For such a half
      // the rebase-drop OUTCOME below already IS the couple CI-concurrency guard realized in git state — no
      // separate override needed, and any override would be WRONG: reaching `current` is itself proof the tip is
      // on current `origin/main` with a CI that validated `main + WE-delta`. So:
      //   • `current` (tip already on main, manifest-free) = the FAST-FORWARD SKIP — the impl landed at the sha
      //     the WE half stacked on, so its FIRST CI stays valid → it lands with NO re-CI (the whole #2684 win).
      //   • `rebased` (it was BEHIND because the impl landed as a DIFFERENT sha — squash-merge / review:changes
      //     re-stack / `main` advanced) = the FALLBACK — its tip is rebuilt onto `main` and `test` re-runs.
      // The WE half therefore NEVER lands on a base its CI never validated: a superseded stacked base makes it
      // BEHIND → `rebased` → re-CI (fail-safe). The pure MODEL of this decision — from injected shas — is
      // `couple-plan.mjs`'s `decideWeReCi` (the SSOT, unit-tested); here we only TAG which regime the git state
      // realized (`v.coupleReCi`, observability), with zero control-flow change from the pre-#2684 behaviour.
      const stackedWeHalf = isStackedWeCoupleHalf(v);
      const laneRef = v.headRef;
      if (!laneRef) continue;
      // #2198/#2263 — rebase-drop is pure git plumbing (merge-tree/commit-tree/push): for the LOCAL clone's
      // repo it runs in `process.cwd()` unchanged; for a REMOTE constellation repo (frontierui/plateau-app) it
      // routes through that repo's own SIBLING clone (`../frontierui`, `../plateau-app`) when one is provisioned
      // — the fetch/merge-tree/push all resolve against that clone's own `origin`. No sibling clone found ⇒ the
      // prior "left for its author" skip (rebasing it needs a clone of that repo).
      const cloneDir = isLocalRepo(v.repo) ? undefined : siblingCloneDir(v.repo);
      if (!isLocalRepo(v.repo) && !cloneDir) {
        if (isRebaseDropCandidate(v)) { v.rebaseDrop = 'skipped-remote'; if (!AS_JSON) process.stderr.write(`  ↻ ${repoTag(v.repo)}${v.num} needs rebase in a ${v.repo} clone (no sibling clone provisioned: ${siblingCloneReason(v.repo)} — rebase-drop is local-only); left for its author\n`); }
        continue;
      }
      if (DRY_RUN) {
        v.rebaseDrop = 'would-attempt';
        if (!AS_JSON) process.stderr.write(`  ↻ ${repoTag(v.repo)}${v.num} would rebase-drop manifest (state ${v.state}/${v.mergeable})${cloneDir ? ` via ${cloneDir}` : ''} then merge\n`);
        continue;
      }
      const refusal = assertCapability(v.repo ?? localSlug, 'review');
      if (refusal) { v.reason = refusal.why; continue; }
      let r = rebase({ laneRef, base: 'origin/main', healCollision: HEAL_COLLISION, run: gitRunner, cwd: cloneDir });
      // #2371 — a REAL (non-manifest) conflict is the manifest resolver's own skip boundary; retry it with the
      // wider content resolver, which ONLY auto-resolves if every conflicting hunk is non-overlapping. Its own
      // skip (a genuine overlapping/unsafe hunk) is left exactly as before — surfaced for `/finish`.
      let contentResolved = false;
      if (r.action === 'skip' && CONTENT_REBASE_DROP && /^real conflict beyond /.test(r.reason || '')) {
        const cr = rebaseDropContent({ laneRef, base: 'origin/main', run: gitRunner, cwd: cloneDir });
        if (cr.action === 'rebased') { r = cr; contentResolved = true; }
        else if (cr.action === 'error' && !AS_JSON) {
          process.stderr.write(`  ⚠ ${repoTag(v.repo)}${v.num} content-conflict resolve errored (${cr.reason})\n`);
        }
      }
      v.rebaseDrop = r.action;
      if (r.action === 'rebased') {
        v.decision = 'merge';
        const healTag = r.healed && r.healed.length ? ` (renumbered ${r.healed.map((h) => `#${h.oldNum}→#${h.newNum}`).join('/')})` : '';
        const contentTag = contentResolved ? ` (auto-resolved non-overlapping content conflict in ${r.mergedPaths.join(', ')})` : '';
        v.reason = `rebased onto main${r.dropped || r.droppedManifest ? ' (dropped manifest)' : ''}${healTag}${contentTag}, required check green — landable`;
        if (r.healed && r.healed.length) v.collisionHealed = r.healed;
        if (contentResolved) v.contentRebaseDrop = r.mergedPaths;
        rebased.push(v.num);
        // #2684 — a stacked WE half that was BEHIND (its impl landed as a different sha) is the FALLBACK regime:
        // rebuilt onto main, `test` re-runs. Tag it for observability; control flow is unchanged.
        if (stackedWeHalf) v.coupleReCi = 're-ci';
        // #x5e2ldj — RE-STAMP the acceptance this rebase just invalidated. The markers were stamped against the
        // pre-rebase head; the new head is content-identical, and THIS process is the one that moved it. Without
        // this the staleness gate re-derives, disagrees, and re-parks the PR the drain is mid-way through
        // landing — the clear/rebase/re-park loop. Failure is logged and NEVER fatal: a missed re-stamp costs a
        // re-park (today's status quo), while aborting a land over a marker would be strictly worse.
        if (needsAcceptanceRestamp(v, r)) {
          // `cloneDir` — the same directory every git read in this loop is already pinned to. Undefined for a
          // local-repo PR, which correctly means "inherit this process's cwd". See #3202 on the header.
          const out = restampAcceptance({ pr: v.num, repo: v.repo, newHead: r.newCommit, cwd: cloneDir });
          v.acceptanceRestamped = out.ok;
          if (!AS_JSON && !out.ok) process.stderr.write(`  ⚠ ${repoTag(v.repo)}${v.num} acceptance re-stamp failed (${out.reason}) — it may re-park\n`);
        }
        if (!AS_JSON) process.stderr.write(`  ↻ ${repoTag(v.repo)}${v.num} rebased onto main${r.dropped || r.droppedManifest ? ' (manifest dropped)' : ''}${healTag}${contentTag}${cloneDir ? ` (via ${cloneDir})` : ''}${stackedWeHalf ? ' [couple re-CI: stacked base superseded]' : ''} → ${r.newCommit.slice(0, 9)}\n`);
      } else if (r.action === 'current') {
        // IDEMPOTENCY (drain re-push churn bug) — the tip is ALREADY on main and manifest-free; rebaseDropManifest minted/pushed NOTHING. Treat
        // it as landable (proceed to merge) but do NOT count it as churn — no head SHA changed, so it must NOT
        // join the `rebased` list (that list is the "we just repushed, CI will restart" set). This is the whole
        // fix: a green, on-main, manifest-free PR stops getting its head rewritten every drain pass.
        v.decision = 'merge';
        v.reason = `already up-to-date on main (manifest-free), required check green — landable`;
        // #2684 — for a stacked WE couple half, `current` IS the FAST-FORWARD SKIP: the tip is on current main
        // with a still-valid first CI, so it lands with NO re-CI (the win). Tag it; control flow is unchanged —
        // landing a proven-on-main tip on its existing CI was always correct here.
        if (stackedWeHalf) v.coupleReCi = 'ff-skip';
        if (!AS_JSON) process.stderr.write(`  ↻ ${repoTag(v.repo)}${v.num} already current on main (manifest-free) — no rebuild needed${stackedWeHalf ? ' [couple FF-skip: WE re-CI skipped, first CI valid]' : ''}\n`);
      } else if (!AS_JSON) {
        process.stderr.write(`  ↻ ${repoTag(v.repo)}${v.num} left skipped: ${r.reason}\n`);
      }
    }
  }
  __t.add('rebaseDropManifest', __t.mark() - __rebaseDropT0);

  // #2366 — CONCURRENT-LANDER BACKSTOP. The bare `/merge` orphan sweep never runs the `REVIEW_ESCALATION` pass
  // below (that pass is `--label`-gated), so without this it would happily merge a PR a label-scoped `/drain`
  // pass already parked under `review:pending`/`review:human`, or bounced under `review:changes` — the race
  // that shipped plateau#11 and web-everything#290 before their review panels' verdicts landed. Only fires when
  // this pass ISN'T already running the full rubric (`decideReviewGate` re-derives the correct verdict itself —
  // double-gating here on raw label presence would fight that richer verdict).
  //
  // The `!REVIEW_ESCALATION` gate catches TWO invocations, and they get DIFFERENT refusals (see
  // `hasUnclearedReviewLabel`'s `allowPending`): the truly-bare sweep (no `--label`) has no verdict owner, so it
  // refuses every un-cleared label (`allowPending: false`); a `--label --no-review-escalation` run is the
  // operator deliberately waiving escalation to push a green-but-parked `review:pending` PR through (#2262's
  // documented manual override), so it honors that on `review:pending` (`allowPending: true`) but STILL refuses
  // `review:human` (human-only, never waivable — #2285) and `review:changes` (reviewer rejected). A blunt gate
  // that refused all three under the override would strand the very PR the operator invoked the flag to land;
  // one that relaxed all three would let an un-reviewed gate-self edit merge — both are wrong.
  // With `mergeGate.reviewAfterMerge` on, a pass that runs no escalation (bare sweep, pass-wide relief) still runs the
  // pass below over each request it would merge, writing nothing: what the gate would hold is held, and an owed review
  // is known before the merge.
  const reviewAfterMerge = loadReviewAfterMerge({ env });
  const owedOnly = !REVIEW_ESCALATION && reviewAfterMerge.value === 'on';
  if (!REVIEW_ESCALATION) {
    const allowPending = !!label; // `--label ... --no-review-escalation`: explicit operator override, honor review:pending
    for (const v of verdicts) {
      if (v.decision !== 'merge') continue; // @merge-gate-exempt DOWNGRADE-only backstop (merge→skip); a held PR is already `skip`, so it needs no reviewHeld branch — re-admitting it here could only wrongly merge it
      if (decideDrainWorkflowEditHold({ files: v.listedFiles, filesComplete: v.listedFilesComplete,
        headSha: v.listedHeadSha, setting: workflowEditSetting.value }).hold) {
        const gate = decideDrainReviewGate({ labels: v.prLabels, escalate: false }, {
          pr: v.num, repo: v.repo, ...workflowReadOptions(v), workflowOnly: true });
        if (gate.action !== 'merge') {
          v.decision = 'skip'; v.reason = gate.reason; v.humanRequired = !!gate.humanRequired;
          continue;
        }
      }
      if (hasUnclearedReviewLabel(v.prLabels, { allowPending })) {
        v.decision = 'skip';
        v.reason = allowPending
          ? 'review:human/review:changes not cleared — refusing to merge even under --no-review-escalation (human-only / reviewer-rejected, #2366)'
          : 'review-escalation label not cleared (review:pending/review:human/review:changes present without review:accepted) — refusing to merge (#2366)';
        continue;
      }
      const lapse = decideWaiverClearanceLapse({ pr: v.num, repo: v.repo || localSlug,
        expectedHeadSha: v.listedHeadSha || v.headSha });
      if (lapse.action !== 'merge') {
        v.decision = 'skip'; v.reason = lapse.reason; v.humanRequired = !!lapse.humanRequired;
      }
    }
  }

  // #2171 — REVIEW-ESCALATION PASS. Before merging, score each ready candidate against the deterministic rubric.
  // An escalated PR PARKS ALIVE — labelled review:pending and SKIPPED (non-blocking: the cascade keeps landing
  // the rest) — until a reviewer applies review:accepted. review:changes → the author lane fixes + re-pushes.
  // Every candidate is STAMPED with the rule outcome (escalated yes/no + reasons). Couples: any WE-PR carrying
  // the manifest already fails-strict via crossRepo, so an escalated impl half keeps its WE half from landing
  // through the existing blockedBy ordering. Signals: blast radius (diff files), size, dismissed findings +
  // cross-repo (manifest). Best-effort per candidate; a signal-fetch miss defaults to no-escalate.
  const parked = [];
  // #2832 / #984 F2 — the ONE `ready-to-merge` strip seam every park site in the escalation pass goes through.
  // Keyed on `decideParkReadyStrip` (the PR's OBSERVED labels PLUS this park's own writes), NEVER on whether the
  // park happens to be applying a label. The shipped shape nested the strip inside `if (gate.applyLabel …)`,
  // which excluded `review:changes` entirely — `decideReviewGate` returns `wait-author` with no `applyLabel` for
  // it, so a PR that reached `review:changes` + `ready-to-merge` stayed contradictory forever with no sweeper
  // (the per-pass reconcile strip was deliberately dropped from this PR — see `xtw8e93`). Routing all THREE park
  // sites — the manifest-tamper park, the anti-test-gaming park, and the `decideReviewGate` park/wait-author
  // branch — through one seam also closes the first two, which applied `review:human` and `continue`d past the
  // strip, CREATING the contradictory state rather than merely failing to heal it.
  // Best-effort, exactly like every other label write here: the merge gate re-checks the hold directly and parks
  // a held PR whether or not `ready-to-merge` is present, so the label is a collection filter, never the land gate.
  const stripReadyOnPark = (v, { applyLabel = null, staleAcceptance = false } = {}) => {
    if (DRY_RUN || owedOnly || v.prestagePendingCi) return;
    if (!decideParkReadyStrip(v.prLabels, { applyLabel, staleAcceptance })) return;
    try { execFileSync('gh', ['pr', 'edit', String(v.num), ...repoFlag(v.repo), '--remove-label', READY_TO_MERGE_LABEL], { stdio: ['ignore', 'ignore', 'pipe'] }); }
    catch { /* label best-effort */ }
  };
  if (REVIEW_ESCALATION || owedOnly) {
    // #2262 fix (1/2) — the `review:*` verdict labels are never minted anywhere (unlike `ready-to-merge`,
    // which `pr-land.mjs` `gh label create`s before first use), so `gate.applyLabel` below silently no-ops:
    // `gh` returns "not found" and the catch swallows it — the park applies NO visible label. Mint every
    // label (idempotent — an existing label errors harmlessly), memoized per (repo, label) via `ensuredLabels`
    // so a long-lived `--watch` mints each one ONCE per process rather than every single pass (same convention
    // as `pr-land.mjs`'s one-time `ready-to-merge` mint).
    // #2279 — color + description are single-sourced from REVIEW_LABEL_META (review-escalation.mjs) so the
    // provisioner and the applier never drift, and EVERY verdict label (incl. review:human, #2285) is minted
    // with its real color/description, not a placeholder — no label silently no-ops on a fresh repo.
    if (!DRY_RUN && !owedOnly) {
      // #2257 — a multi-repo sweep scores candidates from several repos in one pass; a label lives per-repo on
      // GitHub, so mint it in EVERY repo actually carrying a candidate this pass (not just the local repo).
      // #2820-review-fix (round-2 finding, the FIFTH `!== 'merge'` site) — this mint set MUST use the SAME
      // predicate the per-verdict escalation loop below now uses (`|| v.reviewHeld`). Post-#2820 a green held PR
      // is `decision:'skip'` (not `'merge'`), so keying only on `=== 'merge'` dropped its repo out of the mint
      // loop — yet the loop below DOES process it (via `|| v.reviewHeld`) and can try to apply a review label that
      // was never `gh label create`d. In a repo where only `review:pending` was ever minted, the failed
      // `--add-label review:human` (test-gaming / manifest / fresh-score human escalation) lands in a swallowed
      // catch: the PR reports `humanRequired:true` in JSON but carries only `review:pending` on GitHub, and
      // `review-parked-prs.mjs` then treats it as agent-clearable and auto-accepts a PR a human was required to
      // clear. Minting for held PRs too keeps every verdict label present before any escalation pass applies one.
      const escalationRepos = new Set(verdicts.filter((v) => !v.prestagePendingCi && (v.decision === 'merge' || v.reviewHeld)).map((v) => v.repo || null));
      for (const repo of escalationRepos) {
        for (const [name, meta] of Object.entries(REVIEW_LABEL_META)) {
          const ensureKey = `${repo || 'cwd'}::${name}`;
          if (ensuredLabels.has(ensureKey)) continue;
          try {
            labelEnsurer.ensure(memoRepo(repo), name, meta);
            ensuredLabels.add(ensureKey);
          } catch { /* Repository resolution is best effort too; a later pass retries. */ }
        }
      }
    }
    // #2414 — the first-drain-sighting manifest baseline store: captured first-seen below, diffed at land to
    // catch a post-queue body edit that WEAKENS the manifest (edit-DOWN or full STRIP). Tolerant read — a
    // missing/corrupt file makes every PR re-capture from its CURRENT body; if that current body is already
    // tampered (cache lost while a tamper is live), the gate both fails open AND launders the tampered values
    // into the new baseline for all future passes (durable bypass, not a one-pass gap — see the module doc).
    let baselineState = emptyBaselineState();
    try { baselineState = parseBaselineState(readFileSync(REVIEW_BASELINE_STATE_PATH, 'utf8')); } catch { /* no file yet — fresh baselines */ }
    let baselineStateChanged = false;
    for (const v of verdicts) {
      // #2820-review-fix — a `reviewHeld` PR is `decision:'skip'` (classifyPr refuses it regardless of
      // ready-to-merge, closing the #956 hold-integrity hole), but it MUST still flow through this pass so
      // `decideReviewGate` routes it to the SAME parked/humanRequired outcome the sticky veto always produced
      // (review:human → parked HUMAN-required; review:pending → parked agent-reviewable; review:changes →
      // wait-author). Without this the classifyPr skip short-circuits the parking path and a held PR is bucketed
      // as a bare `skipped` — losing the parked/humanRequired signal the drain contract + gate tests require
      // (fixture #103). It still never merges: `toMerge` filters on `decision === 'merge'`, which a held PR is
      // not, and decideReviewGate never returns `merge` for it (an uncleared, non-accepted review label always
      // parks). Accepted PRs with a failed merge-gate may also enter solely to restore a proven workflow hold.
      if (owedOnly && v.decision !== 'merge') continue;
      if (v.decision !== 'merge' && !v.reviewHeld && !v.workflowHoldRepark) continue;
      const candidateDryRun = DRY_RUN || v.prestagePendingCi;
      // An `owedOnly` pass judges and holds, and writes nothing. Its holds never reach the park writes further down.
      const noWrite = candidateDryRun || owedOnly;
      const reviewReadOptions = { pr: v.num, repo: v.repo,
        cwd: isLocalRepo(v.repo) ? undefined : siblingCloneDir(v.repo),
        local: isLocalRepo(v.repo), dryRun: noWrite, ...workflowReadOptions(v) };
      // Re-admission is only for this hold. Verify before scoring can mutate labels/comments;
      // a cleared head, plain diff or unreadable proof leaves the original skip untouched.
      const workflowReparkGate = v.workflowHoldRepark ? decideDrainReviewGate(
        { labels: v.prLabels, escalate: false }, { ...reviewReadOptions, workflowOnly: true, dryRun: true }) : null;
      if (v.workflowHoldRepark && !workflowReparkGate.workflowEditHold) continue;
      let changedFiles = [];
      let diffLines = 0;
      // #2390-review-fix — the CUMULATIVE origin/main…head file set the gate-self/human trigger scores over
      // (never de-inflated by a stacked base). `null` → scoreEscalation falls back to `changedFiles`.
      let humanBasisFiles = null;
      // #3317 — and the cumulative LINE count off that same basis, so SIZE is floored at the merge-base
      // measurement too (a stacked/self-declared base can raise it, never shrink it). `null` → scoreEscalation
      // scores the declared `diffLines` alone, exactly as before.
      let cumulativeDiffLines = null;
      // #2373 — score off the SHARED net-diff basis (`computeNetDiffChangedFiles`, also used by the
      // producer path in pr-land.mjs — the ONE place this basis is computed, #1821's original fix folded
      // in). Best-effort local git read (needs the local clone or a provisioned sibling clone); falls back
      // to the old GitHub files-list read if neither is available.
      const escCwd = isLocalRepo(v.repo) ? undefined : siblingCloneDir(v.repo);
      let netScored = false;
      // #2890 — the net diff TEXT (base-vs-head CONTENT, not just changed-file names + a line count), needed as
      // `scoreEscalation`'s `diffHunks`: the shared precondition #2839's `assertNotPrincipleAndImpl` and #2840's
      // `isPrincipleSurface` need (both read hunk content). Derived in the SAME call as the changed-file shape
      // (`computeNetDiffSignals` — ONE `resolveNetDiffBasis`, #2890-review-fix finding 3) off ONE `exec`
      // closure, and reused below by the anti-test-gaming scan (which used to run its own separate
      // `computeNetDiffText`), so the score, the hunks, and the gaming scan can never see a different diff.
      //
      // No local/sibling clone ⇒ `computeNetDiffSignals` is never called and `diffHunks` stays `null`. That is
      // NOT the same posture as the sibling signals here: `changedFiles` has a `gh pr view --json files`
      // FALLBACK that still populates in exactly that case, so `diffHunks` must travel as `null` (NOT COMPUTED)
      // and never as `''` (#2890-review-fix finding 1). A real file list beside a fake-empty content signal is
      // how a content-reading detector silently concludes "no principle touch".
      let netDiffText = { text: '', scored: false, reason: 'no-clone' };
      let diffHunks = null;
      // #3343 — whether the cumulative basis below is provably this PR's file set. `true` on the paths where the
      // question does not arise: the `gh pr view --json files` fallback IS the PR's own file list (three-dot,
      // already narrowed by GitHub), and an unscored basis has no verdict to qualify.
      let basisNarrowed = true;
      // The clone-pinned git runner, kept for the test-gaming carry's SHA-bound re-read below (null = no clone).
      let diffExec = null;
      if (v.headRef && (isLocalRepo(v.repo) || escCwd)) {
        const exec = netDiffExecIn(escCwd);
        diffExec = exec;
        const sig = computeNetDiffSignals({ exec, rev: /^[0-9a-f]{40}$/i.test(v.listedHeadSha || '') ? v.listedHeadSha : null, baseRev: v.base, fetchExtraRefs: [v.headRef], pinRev: true });
        if (sig.netDiffText.scored) process.stderr.write(`net-diff #${v.num}: base=${sig.netDiffText.base} head=${sig.netDiffText.rev}\n`);
        changedFiles = sig.changedFiles;
        diffLines = sig.diffLines;
        humanBasisFiles = sig.humanBasisFiles;
        cumulativeDiffLines = sig.cumulativeDiffLines;
        netScored = sig.scored;
        netDiffText = sig.netDiffText;
        diffHunks = sig.diffHunks;
        basisNarrowed = sig.scored ? sig.basisNarrowed !== false : true; // #3343
      }
      if (!netScored) {
        try {
          const files = JSON.parse(readGh(['pr', 'view', String(v.num), ...repoFlag(v.repo), '--json', 'files'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim() || '{}').files || [];
          changedFiles = files.map((f) => f.path).filter(Boolean);
          diffLines = files.reduce((s, f) => s + (Number(f.additions) || 0) + (Number(f.deletions) || 0), 0);
          // The gh files list is the PR's full diff vs its base branch (main) — already cumulative, so it IS the
          // human-gate basis (a stacked base never de-inflates this fallback path).
          humanBasisFiles = changedFiles;
          // #3317 — and so is its line count: this IS the cumulative measurement on this path.
          cumulativeDiffLines = diffLines;
          basisNarrowed = true; // #3343 — the gh files list is already the PR's own (three-dot) file set
        } catch { /* signal-fetch miss → score on the manifest signals alone */ }
      }
      // #2890-review-fix finding 1 — `diffHunks` comes from `computeNetDiffSignals` above, which applies
      // `diffHunksFrom` (never a hand-rolled `scored ? text : null`): the text when it was actually computed,
      // `null` when it was not — including the no-clone path this block skipped entirely. Finding 4 — the hunks
      // are always CUMULATIVE while `changedFiles` may be de-inflated to `v.base…head`; the verdict's
      // `diffHunksBasisFiles` (= `humanBasisFiles`, same basis as the hunks) is what a detector pairs them with.
      const score = scoreEscalation({ changedFiles, diffLines, humanBasisFiles, cumulativeDiffLines, dismissedFindings: v.dismissedFindings, crossRepo: v.crossRepo, diffHunks, basisNarrowed, deviation: v.deviation });
      if (netDiffText.scored !== true) {
        score.escalate = true;
        score.humanRequired = true;
        score.careLevel = 'high';
        score.reasons.push(`net diff unverified (${netDiffText.reason || 'unscored'}); restore diff access and rerun the drain, or obtain human review of the full diff`);
      }
      holdUnreviewableDiff(score, netDiffText);
      // #2766/#2767 — this PR's OWN changed-file set, stamped onto the verdict (best-effort — whatever this
      // pass already scored, never a new `gh` call) so a LATER sibling verdict in this SAME batch can ask
      // "did this PR's own commits touch the file my test-gaming finding cites?" without re-fetching — the
      // stacked-base-origin check a few lines below (`describeStackedTestGamingOrigin`) is the one consumer.
      v.changedFiles = Array.isArray(changedFiles) ? changedFiles : [];
      if (v.prestagePendingCi) v.prestageHumanBasisFiles = humanBasisFiles;
      // Which kind of change is this (we:scripts/lib/change-kind.mjs)? After every hold above, so none is dropped.
      const judged = judgeChange({
        mode: reviewAfterMerge.value, score, num: v.num,
        readFacts: () => {
          const slug = v.repo || localSlug;
          // Pinned and `--no-renames`, so both names of a rename are in it. No clone, no list.
          const list = netScored ? readPinnedChangedFiles({ headSha: v.listedHeadSha, base: v.baseRefName || 'main', cwd: escCwd ?? process.cwd() }) : { error: 'no clone' };
          // Kept for the judgement right before a direct merge (`revalidateOwedReview`).
          v.reviewOwedFacts = { repo: slug, paths: list.files, complete: Array.isArray(list.files) };
          return { ...v.reviewOwedFacts,
            ...readRequestFacts({ slug, num: v.num, gh: (args) => JSON.parse(readGh(args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })) }) };
        },
      });
      Object.assign(score, judged.score);
      if (judged.line) process.stderr.write(`${repoTag(v.repo)}${judged.line}\n`);
      // A request that was accepted had its review before the merge.
      v.reviewOwedAfterMerge = judged.reviewOwed && !hasReviewLabel(v.prLabels, REVIEW_LABELS.accepted);
      // #2447 — the graduatedTo RESOLUTION BASIS, off the same file set + diff text the score just read (no extra
      // `gh` call). Backlog-only is judged on the CUMULATIVE basis (`humanBasisFiles`) so a de-inflated stacked
      // base can never make a code-carrying PR claim "no code change". Presentation only: it feeds the park/skip
      // comment, the verdict log line and the JSON report — never `decideReviewGate`, a label, or a merge.
      v.resolutionBasis = deriveResolutionBasis({
        manifest: v.manifestGraduatedTo ? { graduatedTo: v.manifestGraduatedTo } : null,
        diffText: netDiffText?.text || null,
        bodyGraduatedTo: v.bodyGraduatedTo,
        changedFiles: Array.isArray(humanBasisFiles) ? humanBasisFiles : changedFiles,
        crossRepo: v.crossRepo,
      });
      // #2414 — first-drain-sighting manifest baseline gate. The manifest values (`v.hasManifest`/
      // `dismissedFindings`/`crossRepo`/`blockedBy`) are re-read from the LIVE PR body every pass
      // (readPrManifest), so we can capture what the drain FIRST saw for a ready-to-merge PR and diff a later
      // pass against it. #2415 records tamper-EVIDENCE into a durable comment, but its land stamp is gated on
      // `c.hasManifest`, so a full manifest STRIP (block deleted → hasManifest false → "no manifest, always
      // ready") slips through with NO record. Diffing the live manifest against the first-sighting baseline
      // GATES both the strip and the edit-DOWN uniformly, and — because the baseline is captured at first
      // sighting and checked at land regardless — without depending on a prior park having fired. First-seen-
      // wins (recordBaseline keeps the honest first capture); the diff flags ONLY the escalation-WEAKENING
      // direction, so an honest strengthening edit never blocks a land.
      // COVERAGE (honest): this is a POST-QUEUE window, not a from-review guarantee. A manifest weakened BEFORE
      // the PR reached ready-to-merge is captured here in its already-weak form and becomes the trusted baseline
      // — the gate is a no-op for that PR. And if the local cache is lost while a tamper is live, `priorBaseline`
      // is null so the tampered body is (re-)captured as the baseline AND the diff fails open — a durable
      // bypass. The same code path can't tell a cache-loss re-sighting from a genuine first sighting without a
      // durable per-PR signal, so it is not defended here (see review-baseline-state.mjs's cache-loss residual).
      const liveManifestValues = { hasManifest: !!v.hasManifest, dismissedFindings: v.dismissedFindings, crossRepo: v.crossRepo, blockedBy: v.blockedBy };
      const priorBaseline = getBaseline(baselineState, { repo: v.repo, num: v.num });
      if (!priorBaseline && !noWrite) {
        const nextBaseline = recordBaseline(baselineState, { repo: v.repo, num: v.num }, liveManifestValues);
        if (nextBaseline !== baselineState) { baselineState = nextBaseline; baselineStateChanged = true; }
      }
      const tamper = diffBaseline(priorBaseline, liveManifestValues);
      if (tamper.tampered) {
        // A post-review WEAKENING edit — refuse the auto-land and re-park for a HUMAN look (a manifest tamper
        // is a trust-chain concern the agent panel must not clear for itself). `skip` keeps it out of the
        // merge cascade AND keeps it blocking its dependents; the durable comment records WHAT changed vs the
        // reviewed baseline (tamper-evidence that now GATES, not just informs).
        v.decision = 'skip';
        v.escalated = 'yes';
        v.humanRequired = true;
        v.escalateReasons = tamper.reasons;
        v.reason = `manifest baseline mismatch — post-review tamper suspected: ${tamper.reasons.join('; ')}`;
        if (!noWrite) {
          // #2766/#2767 — same mutual-exclusivity target as the test-gaming park below, but this site has no
          // `humanClearedSha` proof of its own (no fetch — the manifest-tamper trigger never checked comments),
          // so `keepHumanClearance: true` UNCONDITIONALLY: a co-present `review:accepted` is left standing
          // exactly as before (#x9xqexm — never delete an unproven-stale clearance), and only the labels this
          // park CAN safely replace (`pending`/`changes`/`redteam:accepted`) are cleared. Closing this gap the
          // same way the test-gaming site is closed needs the same head/comments fetch this site does not yet
          // have; tracked as a residual rather than guessed at here.
          const parkDecision = decideParkToHuman({ currentLabels: v.prLabels, keepHumanClearance: true });
          if (parkDecision.addLabel && shouldApplyReviewLabel(parkDecision.addLabel, v.prLabels)) {
            // E3 (#3929) — ledger row FIRST, additive and fail-soft (same posture as the ordinary park): a miss
            // is reported and never changes the label write below.
            const ledgered = recordDrainVerdict({ repo: v.repo || localSlug, pr: v.num, applyLabel: parkDecision.addLabel, reason: v.reason, headSha: v.headSha ?? null });
            if (!ledgered.ok && !AS_JSON) process.stderr.write(`  ⚠ ${repoTag(v.repo)}${v.num} verdict-ledger append (E3 #3929, drain re-park, non-fatal) — ${ledgered.errors.join('; ')}\n`);
            try { addPrLabel(v.repo, v.num, parkDecision.addLabel); } catch { /* label best-effort */ }
          }
          for (const staleLabel of parkDecision.removeLabels.filter((l) => hasReviewLabel(v.prLabels, l))) {
            try { execFileSync('gh', ['pr', 'edit', String(v.num), ...repoFlag(v.repo), '--remove-label', staleLabel], { stdio: ['ignore', 'ignore', 'pipe'] }); } catch { /* label best-effort */ }
          }
          // mechanical-dispatcher — re-parking to review:human means the advisory panel has not seen THIS
          // diff either; carry review:awaiting-advisory alongside it so "not yet advised" stays a label even on
          // a re-park, not just a fresh park (review-pr.mjs's `advise` step clears it once it posts, #xlw02hw).
          if (shouldApplyReviewLabel(REVIEW_LABELS.awaitingAdvisory, v.prLabels)) {
            try { addPrLabel(v.repo, v.num, REVIEW_LABELS.awaitingAdvisory); } catch { /* label best-effort */ }
          }
          // #2832 / #984 F2 — this park CREATES a hold (review:human) on a PR that, being in the
          // `--label ready-to-merge` candidate set, carries the go-ahead. Strip it in the same operation, through
          // the same seam the decideReviewGate park uses — this site `continue`s, so it never reached the strip.
          stripReadyOnPark(v, { applyLabel: REVIEW_LABELS.human });
          const posted = postDrainReasonComment(v.repo, v.num, 'park', v.reason, auditLineFor(v));
          if (posted && !AS_JSON) process.stderr.write(`  💬 ${repoTag(v.repo)}${v.num} manifest-tamper baseline mismatch stamped on PR\n`);
        }
        parked.push({ num: v.num, repo: v.repo || localSlug, humanRequired: true, reasons: tamper.reasons, headSha: v.headSha ?? null });
        if (!AS_JSON) process.stderr.write(`  ⏸ ${repoTag(v.repo)}${v.num} re-parked — manifest baseline mismatch (post-review tamper, HUMAN required): ${tamper.reasons.join('; ')}\n`);
        continue;
      }
      // #2440 (slice C of epic #2410) — ANTI-TEST-GAMING gate on the CI-green land clause. A green required
      // check is only trustworthy if it wasn't manufactured by GAMING the tests (deleting/`.skip`/`.only`-ing a
      // failing test, or shrinking the case set). Scan this PR's NET diff text for those deterministic,
      // diff-visible tamper forms; on a hit, REFUSE the auto-land and park `review:human` — a test removal is a
      // trust-chain concern the agent panel must not clear for itself; a human clears a legit removal. Best-
      // effort like the manifest gate: only when a local/sibling clone is present to read the diff text (no
      // clone ⇒ no text ⇒ unverified: the gate below requires review rather than trusting an empty scan).
      // #2890 — `netDiffText` was already fetched above (feeding `scoreEscalation`'s `diffHunks`); reused here
      // rather than re-fetched, so this scan and the escalation score can never disagree on what changed.
      const gaming = scanTestTampering({
        netDiffText, pinnedHeadSha: v.listedHeadSha || v.headSha || null,
        noClone: !isLocalRepo(v.repo) && !escCwd,
      });
      // #xuboo0q — WAS THIS EXACT TAMPERING FINDING ALREADY HUMAN-CLEARED, AT THE CURRENT HEAD? Before #xuboo0q
      // this gate had no memory: it re-parked `review:human` on every drain pass that saw a tampering-shaped
      // diff, even seconds after a human ran the sanctioned `--to=clear-human` ceremony specifically to clear it
      // — an unconditional re-park loop, confirmed live 4x on PR #1445 (2026-08-17). Lazily fetched, only when a
      // tampering hit actually needs a second look (the common non-tampering PR pays no extra gh hop, matching
      // the #2409 gate's own lazy-fetch philosophy a few lines below). `parseLatestHumanClearedSha` (NOT a bare
      // `reviewed-sha == head` check) binds the SHA and the `clear-human` marker to the SAME comment, so a plain
      // agent `review:accepted` — which #2440 exists specifically to NOT trust for tampering — can never silently
      // inherit an older, unrelated human clearance. Any fetch miss leaves `tamperClearanceRead` false and
      // `humanClearedSha` null → `shouldReparkForTestTampering` falls through to the existing park (fails CLOSED, the stricter
      // direction — a transient read failure must never suppress the anti-gaming gate).
      let tamperHeadSha = null;
      let humanClearedSha = null;
      let tamperClearanceRead = false;
      // PR #4631 (ruling a): did the carry below fail on a READ miss (→ the drain's own `review:held-mechanical` park,
      // which the carry sweep retries) rather than a decision (→ `review:human`)? A throw mid-carry counts as a miss.
      let carryRetryable = false;
      if (!gaming.evidenceIncomplete && netDiffText.scored && gaming.tampered && hasReviewLabel(v.prLabels, REVIEW_LABELS.accepted) && !v.workflowHoldRepark) { // a re-admitted workflow hold parks review:human through its own gate; never the retryable mechanical park
        try {
          const cd = JSON.parse(readGh(['pr', 'view', String(v.num), ...repoFlag(v.repo), '--json', 'headRefOid,comments'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim() || '{}');
          tamperHeadSha = typeof cd.headRefOid === 'string' ? cd.headRefOid : null;
          const clearance = readTamperClearance({ comments: cd.comments,
            gh: (args) => JSON.parse(readGh(args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })) });
          tamperClearanceRead = clearance.read && tamperHeadSha !== null;
          humanClearedSha = clearance.humanClearedSha;
          // card xu7kxtt (#5472) — the clearance names an OLDER head (the merge queue / rebase-drop moved it), but the
          // net diff is byte-identical to the one the human cleared: the clearance carries. Live #4535 (fcc29ce1 →
          // 143107a87, reviewed-diff b945d333… on both) was re-parked here and waited for a second approval.
          if (humanClearedSha && tamperHeadSha && humanClearedSha !== tamperHeadSha) {
            carryRetryable = true; // until the carry returns its own answer
            // The PR's formal reviews and (on a full page) its complete thread are separate reads (`gh pr view --json comments`
            // stops at 100 and never returns reviews); a miss leaves `reviews` null, which the carry refuses.
            const ghLines = (argv) => parseJsonLines(readGh(argv, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 }));
            const slug = v.repo || localSlug;
            const evidence = readDrainCarryEvidence({
              comments: clearance.comments,
              readComments: () => ghLines(GH_ARGV.readComments(slug, v.num)),
              readReviews: () => ghLines(GH_ARGV.readPrReviews(slug, v.num)),
            });
            // PR #4631 round 7 (toctou-head-binding): the batch's `netDiffText` was read at the branch NAME, which may have
            // pointed at another commit than `tamperHeadSha`; the carry needs the live head's own diff, read at its SHA.
            const carried = carryHumanClearanceOnIdenticalDiff({
              setting: resolveAcceptCarryForward().value, comments: evidence.comments, reviews: evidence.reviews,
              humanClearedSha, headSha: tamperHeadSha, pinnedHeadSha: v.listedHeadSha || v.headSha || null,
              readHeadDiff: (sha) => (diffExec ? readNetDiffAtHead({ exec: diffExec, headSha: sha, headRef: v.headRef }) : null),
              applyNumberingCarry: createTamperParkCarryCallback({ pr: v.num, repo: slug, exec: diffExec, dryRun: noWrite }),
            });
            humanClearedSha = carried.humanClearedSha;
            carryRetryable = carried.retryable === true;
            if (carried.carried && !AS_JSON) process.stderr.write(`  ↪ ${repoTag(v.repo)}${v.num} human clearance carried: ${carried.reason}\n`);
          }
        } catch { /* read miss: the gate still holds; preserve unreadable clearance or retry an interrupted carry */ }
      }
      // R1105: incomplete/head-mismatched evidence is an additional hold, never
      // clearance evidence. Leave the existing human-clearance decision unchanged.
      if (!v.workflowHoldRepark && (netDiffText.scored !== true || gaming.evidenceIncomplete || shouldReparkForTestTampering({ tampered: gaming.tampered, netDiffScored: netDiffText.scored, humanClearedSha, headSha: tamperHeadSha }))) {
        v.decision = 'skip';
        v.escalated = 'yes';
        v.humanRequired = true;
        const tamperReasons = netDiffText.scored === true ? gaming.reasons
          : [`net diff unverified (${netDiffText.reason || 'unscored'}); restore diff access and rerun the drain, or obtain human review of the full diff`];
        v.escalateReasons = tamperReasons;
        // #2766/#2767 — is this PR's own tampering finding (at least partly) INHERITED from an already-
        // escalated stacked base (its own `baseRefName` IS another open PR's `headRef`, and that PR already
        // carries `review:human`)? Best-effort, off data this SAME batch already fetched (`v.changedFiles`,
        // stamped a few hundred lines up) — never a new `gh` call. Named in the park comment so the human
        // reviews the shared root cause ONCE, on the base, instead of twice (#2767's actual live shape:
        // stacked on #2766, which rewrote its own "property 4" tests legitimately).
        const stackedBase = v.baseRefName ? verdicts.find((s) => s !== v && s.headRef === v.baseRefName) : null;
        const stackedOrigin = stackedBase ? describeStackedTestGamingOrigin({
          findings: gaming.findings,
          baseFiles: stackedBase.changedFiles,
          baseAlreadyEscalated: hasReviewLabel(stackedBase.prLabels, REVIEW_LABELS.human),
        }) : null;
        v.reason = netDiffText.scored === true
          ? buildTestGamingParkReason(tamperReasons, stackedOrigin, stackedBase?.num)
          : tamperReasons.join('; ');
        if (!noWrite) {
          // #2766/#2767 — MUTUAL EXCLUSIVITY. `keepHumanClearance` is `true` ONLY when the humanClearedSha
          // read above never ran/succeeded (including an account lookup miss) — the fail-
          // closed-toward-PRESERVATION direction (see `decideParkToHuman`'s own docstring). It successfully
          // ran and found no match whenever we are inside this branch WITH `tamperClearanceRead`, since a
          // match would have made `shouldReparkForTestTampering` return `false` above — so `false` here is a
          // proven fact, not a guess.
          const keepHumanClearance = hasReviewLabel(v.prLabels, REVIEW_LABELS.accepted) && !tamperClearanceRead;
          // PR #4631 (operator ruling 2026-10-10 ~14:20 ET, option a): a re-park of an operator-cleared PR whose head
          // moved holds with the drain's OWN `review:held-mechanical`, never `review:human` — see decideTestGamingPark.
          const parkDecision = decideTestGamingPark({
            setting: resolveAcceptCarryForward().value, currentLabels: v.prLabels, humanClearedSha, headSha: tamperHeadSha, keepHumanClearance, carryRetryable,
          });
          const mechanicalPark = parkDecision.addLabel === REVIEW_LABELS.heldMechanical;
          if (parkDecision.addLabel && shouldApplyReviewLabel(parkDecision.addLabel, v.prLabels)) {
            // E3 (#3929) — the ledger row is additive and fail-soft (same posture as the ordinary park): a miss is
            // reported and never changes the label write. The mechanical hold has no VERDICTS member (`labelVerdictOf`
            // maps the four review verdict labels), so it writes no row; the label itself is its record.
            if (!mechanicalPark) {
              const ledgered = recordDrainVerdict({ repo: v.repo || localSlug, pr: v.num, applyLabel: parkDecision.addLabel, reason: v.reason, headSha: v.headSha ?? null });
              if (!ledgered.ok && !AS_JSON) process.stderr.write(`  ⚠ ${repoTag(v.repo)}${v.num} verdict-ledger append (E3 #3929, drain re-park, non-fatal) — ${ledgered.errors.join('; ')}\n`);
            }
            try { addPrLabel(v.repo, v.num, parkDecision.addLabel); } catch { /* label best-effort */ }
          }
          for (const staleLabel of parkDecision.removeLabels.filter((l) => hasReviewLabel(v.prLabels, l))) {
            try { execFileSync('gh', ['pr', 'edit', String(v.num), ...repoFlag(v.repo), '--remove-label', staleLabel], { stdio: ['ignore', 'ignore', 'pipe'] }); } catch { /* label best-effort */ }
          }
          // mechanical-dispatcher — same as the manifest-tamper park above: a re-park has not been re-advised
          // either, so carry review:awaiting-advisory alongside review:human here too (#xlw02hw clears it). Not on a
          // mechanical park: the advisory runs for `review:human` PRs only, so the label would never be cleared; the
          // carry sweep adds it if it hands the hold to the operator (`review-set-label.mjs --to=restamp`).
          if (!mechanicalPark && shouldApplyReviewLabel(REVIEW_LABELS.awaitingAdvisory, v.prLabels)) {
            try { addPrLabel(v.repo, v.num, REVIEW_LABELS.awaitingAdvisory); } catch { /* label best-effort */ }
          }
          // #2832 / #984 F2 — same as the manifest-tamper park above: this site CREATES a review hold on
          // a go-ahead-carrying candidate and `continue`s, so it must strip through the shared seam here.
          stripReadyOnPark(v, { applyLabel: parkDecision.addLabel });
          const posted = postDrainReasonComment(v.repo, v.num, 'park', v.reason, auditLineFor(v));
          if (posted && !AS_JSON) process.stderr.write(`  💬 ${repoTag(v.repo)}${v.num} test-gaming reason stamped on PR\n`);
        }
        parked.push({ num: v.num, repo: v.repo || localSlug, humanRequired: true, reasons: tamperReasons, headSha: v.headSha ?? null });
        if (!AS_JSON) process.stderr.write(`  ⏸ ${repoTag(v.repo)}${v.num} parked — anti-test-gaming gate tripped (HUMAN required): ${tamperReasons.join('; ')}\n`);
        continue;
      }
      // #2412 layer 4 — this PR's basis (the SAME set `score` scored blast-radius/gate-self over, #3317) touches
      // ENGINE-tier trust-chain machinery iff any basis file matches `isEngineTierPath` — that real computation
      // is `basisTouchesEngineTier` below (extracted + directly tested, round-2 #1920 review finding: this
      // glue previously had zero coverage of its own — every test exercised `decideReviewGate`/`isEngineTierPath`
      // with a hand-supplied boolean, never this call site's actual `score.basisFiles`-driven reduction). Engine
      // tier stays agent-reviewable (decideReviewGate does not force `humanRequired` for it), but it ALSO can't
      // auto-land on `review:accepted` alone — see the gate's own docblock for why.
      //
      // NOT WIRED YET — SEQUENCING DEFERRAL (surfaced at the #1920 rebase, 2026-09-05). `main`'s own resolution
      // of `#2412` deliberately scaffolded this exact enforcement as its own follow-up, `#3493`
      // ("decideReviewGate must require redteam:accepted before an engine-tier (blast-radius) auto-land"), which
      // stays `blockedBy: ["2410"]`: no code-level/daemon-reachable writer applies `redteam:accepted` to a live
      // PR yet (#2410 slice 2, still open — the only existing path is the hand-run `gh pr edit --add-label
      // redteam:accepted` prose in `skills-src/drain/SKILL.md`). Wiring the real predicate into `engineTier` here
      // before that writer ships would strand every future engine-tier PR going through the automated/daemon
      // drain path with no way to ever satisfy the requirement — a regression, not a tightening (`#3493`'s own
      // body says this verbatim). So the predicate, the gate-config roster, `decideReviewGate`'s `engineTier`
      // param, and every existing test all land now (this PR's actual scope) — only the VALUE handed to
      // `decideReviewGate` at THIS call site is held at `false` via `engineTierForCandidate` until `#3493`'s
      // `blockedBy` resolves. Flip `engineTierForCandidate` to delegate to `basisTouchesEngineTier(score)` once
      // `#2410` ships that writer — do not re-inline the computation here when that day comes, keep it in one
      // named, tested place.
      // Fail closed: no source here proves the CURRENT review:human is exclusively score-driven.
      // Even a trusted-author drain marker or ledger row cannot rule out an operator's later/concurrent
      // hold on the same label (see decideTestGamingPark). Missing, incomplete or unreadable evidence
      // cannot release it. De-escalation stays wired but inert until sound ownership proof exists;
      // the operator's sanctioned clear-human ceremony remains the release path.
      const gate = workflowReparkGate ?? (() => {
        const humanPinned = true;
        const gate = decideDrainReviewGate(
          drainGateInputs({ score, labels: v.prLabels, deviation: v.deviation, netScored, humanPinned }),
          reviewReadOptions);
        return gate;
      })();
      if (gate.action === 'defer') {
        v.decision = 'skip';
        v.reason = gate.reason;
        process.stderr.write(`  ⏸ ${repoTag(v.repo)}${v.num} ${gate.reason}\n`);
        continue;
      }
      v.reviewGate = drainReviewGateFact(gate); // ledger facts only (drain-ledger-facts.mjs); never read for a decision
      v.escalated = score.escalate ? 'yes' : 'no';
      // #2365 — gate.humanRequired (not score.humanRequired): decideReviewGate's verdict is the sticky one (#2362
      // makes an already-applied review:human label win even when a rebase narrows the diff back to
      // humanRequired:false); the drain caller must report THAT verdict, never the fresh-diff score alone, or a
      // label-only human park gets reported as agent-reviewable and an agent panel can clear its own gate change.
      v.humanRequired = !!gate.humanRequired; // #2285 v1 — gate-self conflict of interest: an agent may NOT auto-review this; a human must
      v.escalateReasons = score.reasons;
      // #2423 — the per-PR relief valve. If THIS PR was named in `--no-review-escalation=<pr#>`, waive an
      // agent-reviewable review:pending park to a merge (NEVER review:human/review:changes — see
      // applyEscalationRelief). The rubric still RAN for it (the fresh gate-self/human score above fired), and it
      // still ran for every OTHER candidate this pass — relief is scoped to this one PR, not the whole pass.
      const relief = applyEscalationRelief(gate, { relieved: escalationRelief.prs.includes(Number(v.num)) });
      if (relief.waive) {
        v.reliefWaived = true;
        if (!AS_JSON) process.stderr.write(`  🔓 ${repoTag(v.repo)}${v.num} relieved — ${relief.reason}: ${score.reasons.join('; ') || 'agent-reviewable'}\n`);
        // leave v.decision === 'merge' → falls through to the land cascade below.
      } else if (owedOnly && gate.action !== 'merge') {
        v.decision = 'skip';
        v.reason = `no merge without its review: ${gate.reason}${score.reasons.length ? ` [${score.reasons.join('; ')}]` : ''}`;
        process.stderr.write(`  ⏸ ${repoTag(v.repo)}${v.num} ${v.reason}\n`);
      } else if (gate.action === 'park' || gate.action === 'wait-author') {
        v.decision = 'skip';
        // #2820-review-fix (de-dup, corrected round 3) — the final skip-stamp loop must NOT double-post a
        // byte-identical `skip` comment when THIS branch already recorded the WHY. But "entered this branch" is
        // NOT the same as "recorded the why": a `review:changes` wait-author (no `applyLabel`, `humanRequired`
        // false) and a DE-ESCALATED human park (`parkReasons` empty → the #2324 body block is '') both fall
        // through posting NOTHING. The old round-2 fix set `reviewParked = true` unconditionally on entry, which
        // then SUPPRESSED the skip-stamp for exactly those two kinds — deleting the only drain record of why the
        // PR was not landed (#2313). So track whether a durable record was ACTUALLY posted, and set
        // `reviewParked` from THAT below — the skip loop still stamps the two kinds this branch does not cover.
        let durableRecorded = false;
        v.reason = gate.reason + (score.reasons.length ? ` [${score.reasons.join('; ')}]` : '');
        // #2409 — a stale-acceptance re-park carries its reason on `gate.reason` (the head-advanced-past-reviewed
        // message), NOT on the fresh-diff `score.reasons`. PREPEND it (not either/or): the ride-in commit can
        // ALSO produce fresh escalation reasons (it may touch a blast-radius path), and the operator needs BOTH
        // — WHY the accept was invalidated AND what the new commit tripped — on the durable body/comment/log.
        const parkReasons = gate.staleAcceptance || gate.workflowEditHold || gate.humanClearanceLapsed ? [gate.reason, ...score.reasons] : score.reasons;
        // #2832 / #984 F2 — the go-ahead strip runs for EVERY park/wait-author outcome, OUTSIDE the
        // `gate.applyLabel` guard below. `review:changes` reaches here as `wait-author` with NO `applyLabel`, so
        // nesting the strip under that guard left it as the one hold label with no standing reconcile. Keyed on
        // the observed labels plus this park's own writes (`gate.applyLabel`, and the #2409 accepted-drop below).
        stripReadyOnPark(v, { applyLabel: gate.applyLabel, staleAcceptance: gate.staleAcceptance });
        // #2307 — a PR the PRODUCER already labelled at PR-open (or a prior drain pass already caught) is
        // already-scored: this pass is an idempotent backstop/reconcile, not the first applier, so skip the
        // redundant `gh pr edit --add-label` call when the verdict label is already present (never a
        // double-apply). `shouldApplyReviewLabel` is the SAME shared gate `pr-land.mjs` uses at open, so
        // producer- and drain-applied verdicts can never drift on what "already labelled" means.
        if (gate.applyLabel && !candidateDryRun) {
          applyDrainParkLabel({ gate, labels: v.prLabels, dryRun: candidateDryRun, pr: v.num, repo: v.repo, onLabelNotFound: healLabelNotFoundIn(v.repo), onBeforeAdd: () => {
            // #3215 — the ledger is written FIRST, before the `gh` transport call, same ordering rationale as
            // `review-set-label.mjs`'s Phase-1 write: this hold is already DECIDED (the gate verdict above is
            // final), so a `gh` failure below must not un-form it — only the durable record of it. Fail-soft:
            // `recordDrainVerdict` never throws, and a miss costs `review-ledger-check`'s `unledgered` count,
            // never this park.
            const ledgered = recordDrainVerdict({ repo: v.repo || localSlug, pr: v.num, applyLabel: gate.applyLabel, reason: v.reason, headSha: v.headSha ?? null });
            if (!ledgered.ok && !AS_JSON) process.stderr.write(`  ⚠ ${repoTag(v.repo)}${v.num} verdict-ledger append (#3215, drain hold, non-fatal) — ${ledgered.errors.join('; ')}\n`);
          } });
          // mechanical-dispatcher — the companion "not yet advised" label, only for a review:human park (never
          // for a plain review:pending one). Same shared guard, same best-effort posture as the add above.
          if (gate.applyLabel === REVIEW_LABELS.human && shouldApplyReviewLabel(REVIEW_LABELS.awaitingAdvisory, v.prLabels)) {
            try { addPrLabel(v.repo, v.num, REVIEW_LABELS.awaitingAdvisory); } catch { /* label best-effort */ }
          }
          // #xmnl36p — A CLEARANCE REVOCATION IS NEVER SILENT, and this is the ONE path that guarantees it.
          // It sits AHEAD of `shouldPostParkReasonComment` (which returns false for every human park, routing
          // the reason into the PR body instead) and outside the #2324 body-block write (which is a ONE-SHOT
          // append gated on `bodyHasEscalationReason`, so the second and every later re-hold writes nothing at
          // all). Together those two are exactly why WE PR #1106 was cleared at 00:34:00Z and silently re-held
          // at 00:41:28Z. `postDrainReasonComment` dedupes on the rendered text, which names the head SHA, so a
          // `--watch` loop re-reaching this state on the SAME head posts once — a new head posts again, which
          // is correct: that is a new revocation.
          if (gate.revokesClearance) {
            const posted = postDrainReasonComment(v.repo, v.num, 'park', buildClearanceRevocationComment({
              clearance: gate.clearance, reason: gate.reason, pr: v.num, repo: v.repo || localSlug,
            }), auditLineFor(v));
            if (posted && !AS_JSON) process.stderr.write(`  🔔 ${repoTag(v.repo)}${v.num} clearance-revocation notice posted (cleared by ${gate.clearance?.actor || 'operator'}, re-held review:human)\n`);
            // ATTEST BY EFFECT, never by having tried (#2820 round 4 / #2857; PR #1124 review, finding 4). The
            // first cut set this unconditionally — which asserts a durable record even when the post FAILED.
            // `postDrainReasonComment` returns false BOTH when it deduped (the record exists) and when `gh`
            // threw (it does not), so an unconditional set is wrong in exactly the direction that costs the
            // operator the only trace. Only a confirmed post attests here; on this path `revokesClearance`
            // implies `humanRequired`, so the #2324 body-block write below re-derives the flag from ITS own
            // verified effect anyway — this is belt-and-braces, never the sole attestation.
            if (posted) durableRecorded = true;
          }
          // #2313 — stamp the WHY + what-to-look-for onto the PR itself, not only this log line below.
          // #2333 — but ONLY for a NON-human (agent-reviewable) park: a review:human park already carries the
          // same reason in its PR body (#2324's block, written below), so a park comment there would duplicate
          // it. Fire the comment in the `else` of humanRequired.
          if (shouldPostParkReasonComment({ humanRequired: gate.humanRequired })) {
            // xnsk54v follow-up — record the escalation-sensitive manifest values THIS park acted on (the same
            // `dismissedFindings`/`crossRepo`/`blockedBy` that fed `scoreEscalation` above) into the durable,
            // timestamped comment. Only for a manifest-carrying PR (an orphan/impl PR has nothing body-sourced
            // to record — its comment stays byte-identical to before). Does not change the verdict/label already
            // decided above; it only records what was acted on, so a later body edit is tamper-evident.
            const posted = postDrainReasonComment(v.repo, v.num, 'park', withResolutionBasis(v.reason, v.resolutionBasis), auditLineFor(v));
            if (posted && !AS_JSON) process.stderr.write(`  💬 ${repoTag(v.repo)}${v.num} escalation reason stamped on PR\n`);
            // This branch OWNS the durable `park` comment for an agent-reviewable park — whether it was posted now
            // or `postDrainReasonComment` deduped it against an identical one from a prior pass, the record exists.
            durableRecorded = true;
          }
        }
        // #x9xqexm — A RE-SCORE NEVER REMOVES `review:accepted`. This is where the drain used to
        // `gh pr edit --remove-label review:accepted` on a stale acceptance (#2409), and it is the second half
        // of the operator's longest-standing complaint: minutes after a `--to=clear-human` ceremony, an
        // automated pass deleted the clearance it had just recorded. Observed on WE PR #1100 (14:41:44) and
        // PR #984 (14:41:51), both 2–3s after the matching re-park label add.
        //
        // WHY DELETING IT WAS NEVER LOAD-BEARING. What stops the merge is the GATE'S VERDICT, not the label
        // state: `decideReviewGate` checks `review:accepted` FIRST and, when `acceptanceCoversHead` says the
        // acceptance is stale, returns `action:'park'` — never `'merge'` — for as long as it stays stale. The
        // park label added just above is applied, `v.decision` is already `'skip'`, and `toMerge` filters on
        // `decision === 'merge'`. So the removal changed no land decision on THIS path; it only destroyed the
        // durable record that a human cleared this PR, and with it the `reviewed-sha`/`reviewed-diff`/
        // `reviewed-contribution` machinery's ability to recognise the SAME clearance once the head settles.
        //
        // THE ONE THING THE REMOVAL DID BUY, closed elsewhere: the NON-scoring paths (the bare `/merge` orphan
        // sweep and the `--no-review-escalation` override) gate on `hasUnclearedReviewLabel`, which used to read
        // a present `review:accepted` as "cleared" unconditionally. That would have let a re-parked
        // `accepted + human` OR `accepted + pending` pair merge — and `pending` is the common one, since this
        // re-park applies it whenever the fresh score is not `humanRequired` (the PR #984 shape).
        // `hasUnclearedReviewLabel` now refuses BOTH pairs regardless of `review:accepted` (see its body for
        // why, and for why `accepted + changes` is deliberately left alone under #2974), so the hole is shut by
        // the predicate rather than by deleting a human's verdict. Retracting an acceptance stays what it always
        // should have been: a REVIEWER action, `review-set-label.mjs --to=changes`, which strips it
        // deliberately and says why.
        // #2324 (guarantee 2) — a `review:human` park must STATE the escalation reason IN THE PR BODY, so the
        // operator opening it sees why a human is required without re-deriving it from the rubric. #3044 —
        // RECONCILE the block against the CURRENT reason set at every park, not guard-then-append-once: a
        // re-park that scores a different set than the first park replaces the stale block; a re-park scoring
        // the SAME set writes nothing. Then verify the write landed — best-effort (a write/verify miss is
        // surfaced, never fatal: the label already carries the signal).
        if (gate.humanRequired && !candidateDryRun) {
          let liveBody = '';
          let liveBodyRead = false; // 74b — an unread body is UNKNOWN: never reconcile/overwrite from '' (that would clobber the PR body)
          try { liveBody = JSON.parse(readGh(['pr', 'view', String(v.num), ...repoFlag(v.repo), '--json', 'body'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim() || '{}').body || ''; liveBodyRead = true; } catch { /* fetch miss — unknown body: skip the write, fall to the loud skip-stamp */ }
          // Reconciling against '' when the fetch misses is the same fail-soft the old raw-guard took: worst
          // case is a duplicate/overwritten block on the NEXT successful fetch, never a crash here.
          const reconciled = liveBodyRead ? reconcileEscalationReasonBlock(liveBody, parkReasons) : { changed: false, body: liveBody };
          let verified = false;
          if (reconciled.changed) {
            try { execFileSync('gh', ['pr', 'edit', String(v.num), ...repoFlag(v.repo), '--body', reconciled.body], { stdio: ['ignore', 'ignore', 'pipe'] }); }
            catch { if (!AS_JSON) process.stderr.write(`  ⚠ ${repoTag(v.repo)}${v.num} could not write the review:human escalation reason into the PR body (#2324) — add it by hand: ${parkReasons.join('; ')}\n`); }
            // Verify the write actually landed (never trust the edit call's exit code alone — gh can succeed
            // against a stale body if two edits race). A miss is loud, not silent.
            try { verified = bodyHasEscalationReason(JSON.parse(readGh(['pr', 'view', String(v.num), ...repoFlag(v.repo), '--json', 'body'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim() || '{}').body || ''); } catch { /* verify miss — reported below as unverified */ }
            if (!verified && !AS_JSON) process.stderr.write(`  ⚠ ${repoTag(v.repo)}${v.num} review:human body still missing the escalation reason after the write (#2324) — verify by hand: ${parkReasons.join('; ')}\n`);
          }
          // #3044-review F7 — the attest decision is the PURE `decideDurableEscalationRecord`, not two inline
          // branches: every mutation of the inline form survived the whole suite. It encodes both rules —
          // attest a WRITE only from its verified effect, and attest a NO-WRITE only from the quoted-region
          // -aware `bodyHasEscalationReason` (so a malformed block, or a marker that exists only inside a
          // fence, falls through to the loud skip-stamp instead of silently claiming a record).
          // `reconcileEscalationReasonBlock` never reports `changed` for an empty reason set, so the guard
          // below is just "a de-escalated human park records nothing here" — and must not CLOBBER a
          // `durableRecorded` an earlier branch (the #xmnl36p clearance-revocation notice) already earned.
          if (parkReasons.length) {
            durableRecorded = decideDurableEscalationRecord({ changed: reconciled.changed, verified, liveBody, reasons: parkReasons });
          }
        }
        // #2820-review-fix (finding-1, round 3) — suppress the final skip-stamp ONLY when this branch actually
        // recorded the why (an agent-reviewable `park` comment, or a non-empty #2324 human body block). A
        // NON-escalating `review:changes` wait-author and a de-escalated human park recorded nothing →
        // `reviewParked` stays false → the skip loop stamps their reason. (Scope note: this fixes only the kinds
        // the skip loop gates on `reviewParked`. An ESCALATING wait-author — `humanRequired:false`, no applyLabel,
        // no body block — is separately, PRE-EXISTINGLY suppressed by the untouched `escalated==='yes'` exclusion
        // below and is NOT addressed here; the reviewer's own change-request text carries its "why". Widening to
        // cover it would have to loosen `escalated==='yes'`, which the round-2 tamper/test-gaming parks depend on.)
        v.reviewParked = durableRecorded;
        // #2285 v1 — the skill's auto-review step consumes this: humanRequired PRs are left for the operator,
        // the rest are eligible for a fresh-context adversarial review subagent.
        parked.push({ num: v.num, repo: v.repo || localSlug, humanRequired: !!gate.humanRequired, reasons: parkReasons, headSha: v.headSha ?? null, ...(v.resolutionBasis ? { resolutionBasis: v.resolutionBasis } : {}) });
        if (!AS_JSON) process.stderr.write(`  ⏸ ${repoTag(v.repo)}${v.num} parked for review (${gate.action}${gate.applyLabel ? `, labelled ${gate.applyLabel}` : ''}${gate.humanRequired ? ', HUMAN required' : ', agent-reviewable'}): ${parkReasons.join('; ')}\n`);
      } else if (score.escalate && !AS_JSON) {
        process.stderr.write(`  ✓ ${repoTag(v.repo)}${v.num} escalation cleared (${gate.reason})\n`);
      }
    }
    // #2414 — persist the first-drain-sighting baselines captured this pass. Best-effort local cache — but a
    // write miss is NOT a benign "re-capture fresh next pass": if the miss drops an honest baseline while a
    // tamper is live, next pass re-captures the tampered body as the trusted baseline AND the gate fails open
    // (durable bypass, not a one-pass gap — see review-baseline-state.mjs's cache-loss residual).
    if (baselineStateChanged && !DRY_RUN) { try { writeFileSync(REVIEW_BASELINE_STATE_PATH, serializeBaselineState(baselineState)); } catch { /* best-effort local cache */ } }
  }

  // #xc7p3q9 (R4/R5) — the couple JOIN runs HERE, AFTER the escalation/park pass, through the ONE shared seam
  // `planDrainPass` (the same function the test suite drives). `candidateHeldByKey` carries each live candidate's
  // FINAL held (its decision is now settled: skip/park from escalation), so a fresh carrier the escalation pass
  // just parked reads `held` and its impl DEFERS — instead of the pre-escalation label snapshot that let the impl
  // land while the carrier sat parked (R5). The join mutates `verdicts` in place (stamping `coupleDefer`); the
  // cascade below re-orders those same stamped verdicts. This is runCli's SINGLE plan producer (R4) — the
  // `replan` closure below only re-orders across merges, it never re-derives the join wiring.
  // ── red-main-hold — the "contain" third of the red-main safety net ─────────────────────────────────────────
  // While main's CI is red (the health watch's published record, its fix-owner priority record, or the manual
  // freeze marker), only the published main-fix PR(s) may land; every other local PR becomes `skip` with reason
  // `red-main-hold`. Applied AFTER every other decision and BEFORE the couple join, so it only ever ADDS a hold
  // (a fix PR still passes every gate above) and a held WE carrier defers its impl half the usual way. Lifts by
  // itself when main is green (the health watch removes its record; both records also expire on their TTL).
  // `redMainHeld` also holds this pass's other main writes (the stranded-card sweep below): only the fix PR writes.
  // Setting OFF: the freeze stop ran before this pass, but a freeze raised (or the setting switched OFF) since then
  // would reach no hold at all — so a manual freeze seen HERE holds every PR, the fix PR too, as the OFF stop does.
  let redMainHeld = false;
  {
    const holdSetting = resolveRedMainHoldSetting();
    const holdOn = holdSetting.value === 'on';
    const freeze = redMainBypass ? null : await readDrainFreezePass();
    passMainFix = new Set(); // xym8nt4 — refreshed from this hold's own signal (the freeze applied)
    if (!redMainBypass && (holdOn || freeze.frozen)) {
      const sig = drainFreezeSignal({ state: freeze, mainRedState: readMainRedState(), priority: readMainRedPriority(), now: Date.now(), holdOn });
      passMainFix = mainFixFrom(sig);
      if (sig.red) {
        redMainHeld = true;
        let held = 0;
        // Mode `quarantine`: hold only PRs overlapping the fix PR's files or a quarantined test's area; no live
        // quarantine entry (or an unreadable list) ⇒ every PR falls back to STOP inside decideQuarantineHold.
        // A MANUAL freeze is the operator's stop-the-line: quarantine never relaxes it (stop mode for every PR).
        const mode = resolveRedMainMode();
        const quarantine = mode.value === 'quarantine' && !sig.sources.includes('manual') && !sig.sources.includes('freeze-unreadable');
        let qList = null;
        let filesOf = () => null;
        if (quarantine) {
          const q = readQuarantine();
          qList = q.ok ? q.list : null;
          const localPrs = [...(openPrContext?.prsByRepo instanceof Map ? openPrContext.prsByRepo : new Map())].filter(([r]) => isLocalRepo(r)).flatMap(([, prs]) => prs || []);
          filesOf = (n) => listedPrFiles(localPrs.find((x) => Number(x?.number) === Number(n))); // null ⇒ unknown OR cut off at the listing cap (fail closed)
        }
        // Unknown fix-PR files stay `null` (decideQuarantineHold fails closed on it) — never coerced to "no files".
        const fixFiles = quarantine ? resolveFixFiles({ fixPrs: sig.fixPrs, filesOf }) : null;
        for (const v of verdicts) {
          if (v.decision !== 'merge') continue;
          const d = quarantine && isLocalRepo(v.repo)
            ? decideQuarantineHold({ num: v.num, files: filesOf(v.num), signal: sig, list: qList, fixFiles, now: Date.now() })
            : decideRedMainHold({ num: v.num, isLocal: isLocalRepo(v.repo), signal: sig, setting: 'on' });
          if (d.hold) { v.decision = 'skip'; v.reason = freeze.frozen && !freezeUnreadableOnly(sig) ? `${RED_MAIN_HOLD_REASON}: ${freeze.reason}; ${d.reason}` : d.reason; v.redMainHold = true; held++; }
        }
        if (!AS_JSON) process.stderr.write(freezeUnreadableOnly(sig)
          ? `  🛑 freeze-unreadable-hold: freeze unreadable — ${held} PR(s) held until the shared freeze is readable\n`
          : `  🛑 ${RED_MAIN_HOLD_REASON}: main red [${sig.sources.join('+')}] mode ${mode.value} — fix PR(s) ${sig.fixPrs.map((n) => `#${n}`).join(', ') || '(none published)'} allowed, ${held} other PR(s) held (setting ${holdSetting.value} via ${holdSetting.source})\n`);
      }
    }
  }
  const candidateHeldByKey = new Map();
  for (const v of verdicts) candidateHeldByKey.set(`${v.repo || 'cwd'}::${v.num}`, v.decision !== 'merge');
  // #4308 — one overlap-yield computation per planLabelDrain/replan CALL (never hoisted out of the cascade):
  // "read fresh at the start of every planning pass" (the Window section's own words) means the SETTINGS FILE,
  // not just this one pass's start — a long `--watch` must see a live disable/window edit on its very next
  // `replan`, not only the pass this closure was built in. `mergedPrKeys` starts empty (nothing has merged yet).
  const overlapYieldSkips = [];
  const overlapYieldSkipKeys = new Set();
  const logOverlapYields = (octx) => {
    for (const [key, entries] of octx.skips) {
      for (const entry of entries) {
        const dedupeKey = `${key}#${entry.pr}`;
        if (!overlapYieldSkipKeys.has(dedupeKey)) {
          overlapYieldSkipKeys.add(dedupeKey);
          overlapYieldSkips.push({ num: Number(key.slice(key.lastIndexOf('#') + 1)), repo: entry.repo, reason: entry.token, yieldTo: entry.pr });
          if (!AS_JSON) process.stderr.write(`  ⏭ overlap-yield-skipped: ${key} did not yield to #${entry.pr} (red-ci) — required check failed\n`);
        }
      }
    }
    if (AS_JSON) return;
    for (const [key, w] of octx.waits) {
      process.stderr.write(`  ⏳ overlap-yield: ${key} yields to #${w.yieldTo} (files: ${w.files.join(', ') || '(unknown)'}; window ${w.windowMinutes != null ? `${w.windowMinutes}m` : '?'}; until ${new Date(w.untilMs).toISOString()})\n`);
    }
  };
  // Drain order (operator ruling 2026-10-10 ~22:15 ET) — serve the longest-waiting ready PR first. `drain.order`
  // (`ready-age` default | `card-number`) and the drain's own `drain.priorityMode` (`shadow` default | `enforce` | `off`)
  // resolve through the shared cascade; aging/cap come from the shared `deliveryPriority` settings. The forge reads
  // live here: the ready-label time (cached per head sha, the same read overlap-yield uses), the open PRs stacked on
  // this head, whether the change touches code, and a `priority:*` label (honoured only when the operator set it).
  const drainOrder = (() => {
    let tool; try { tool = readDeclaredDrainSettings()?.drain; } catch { tool = undefined; }
    let platform = null; try { platform = platformPreference('drain') ?? null; } catch { platform = null; }
    return resolveDrainOrderSettings({ tool, platform, env });
  })();
  const drainPriority = { ...readDeliveryPrioritySettings(), mode: drainOrder.priorityMode };
  delete drainPriority.invalid;
  const drainMainFix = (() => { try { return readMainFixPriority(); } catch { return null; } })();
  const MERGE_QUEUE = loadMergeQueueSettings();
  const mainFixPriority = MERGE_QUEUE.queue.enabled ? drainMainFix : null;
  const repoKeyOfVerdict = (v) => (isLocalRepo(v.repo) ? (repoKeyFromSlug(localSlug) || 'we') : repoKeyFromSlug(v.repo));
  const prioritizeQueue = rows => prioritizeMainFix(rows, {
    mainFix: mainFixPriority, queueSettings: MERGE_QUEUE.queue,
    isCoupleHalf: x => isImplHalf(x) || isCoupleCarrier(x), repoKeyOf: repoKeyOfVerdict,
  });
  // The open PRs of c's repo: the context listing (has `files`) when collected, plus this pass's own listed verdicts
  // (always present; a dry-run / non-reconcile pass has no context listing), deduped by PR number.
  const openPrsOf = (c) => {
    const m = openPrContext?.prsByRepo instanceof Map ? openPrContext.prsByRepo : new Map();
    const ctxRows = m.get(c.repo ?? null) || (isLocalRepo(c.repo) ? (m.get(localSlug) || m.get(null) || []) : []);
    const seen = new Set(ctxRows.map((p) => Number(p?.number)));
    const sameRepo = (v) => (v.repo ?? null) === (c.repo ?? null) || (isLocalRepo(v.repo) && isLocalRepo(c.repo));
    return [...ctxRows, ...verdicts.filter((v) => sameRepo(v) && !seen.has(Number(v.num))).map((v) => ({ number: v.num, baseRefName: v.baseRefName ?? null }))];
  };
  const readOperatorOverride = (c, slug) => {
    const names = (c.prLabels || []).map((l) => (typeof l === 'string' ? l : l?.name)).filter((n) => DRAIN_PRIORITY_OVERRIDE_LABELS[n]);
    if (!names.length || !slug) return null;
    let byOperator = false;
    try {
      const events = JSON.parse(String(execFileSyncThrottled('gh', ['api', `repos/${slug}/issues/${c.num}/events`, '--paginate'], {
        encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024, timeout: 30_000, throttle: { op: 'drain-order override' },
      }) || '[]'));
      const last = (Array.isArray(events) ? events : []).filter((e) => e?.event === 'labeled' && e?.label?.name === names[0]).at(-1);
      // A REST event names the actor's account (type and number) with the login.
      byOperator = carriesAccount({ user: last?.actor }) && isOperatorAuthored({ user: last.actor });
    } catch { byOperator = false; }
    return { value: DRAIN_PRIORITY_OVERRIDE_LABELS[names[0]], byOperator };
  };
  const readyInfoMemo = new Map();
  const readyInfoOf = (c) => {
    const slug = c.repo || localSlug;
    const sha = c.listedHeadSha || c.headSha || null;
    const key = `${slug}#${c.num}@${sha}`;
    if (!readyInfoMemo.has(key)) {
      const prs = openPrsOf(c);
      const row = prs.find((p) => Number(p?.number) === Number(c.num)) || null;
      const paths = Array.isArray(row?.files) ? row.files.map((f) => String(typeof f === 'string' ? f : f?.path ?? '')).filter(Boolean) : [];
      let readyAtMs = null;
      try { readyAtMs = readyToMergeLabelTimeMs({ repo: slug, num: c.num, sha }); } catch { readyAtMs = null; }
      readyInfoMemo.set(key, {
        readyAtMs,
        stackedDependents: c.headRef ? prs.filter((p) => p && p.baseRefName === c.headRef && Number(p.number) !== Number(c.num)).length : 0,
        changesCode: paths.length ? paths.some((x) => !(/^(backlog|docs)\//.test(x) || /\.md$/i.test(x))) : undefined,
        override: readOperatorOverride(c, slug),
      });
    }
    const info = readyInfoMemo.get(key);
    const repoKey = isLocalRepo(c.repo) ? (repoKeyFromSlug(localSlug) || 'we') : repoKeyFromSlug(c.repo);
    return { readyAtMs: info.readyAtMs, facts: drainPriorityFacts(c, { ...info, mainFix: drainMainFix, repoKey }) };
  };
  const readyOrderCtx = () => ({ order: drainOrder.order, priority: drainPriority, now: Date.now(), infoOf: readyInfoOf, stuckUnknownMarks: passStuckUnknownMarks(), prioritize: prioritizeQueue });
  let lastDrainOrderLog = null;
  const logDrainOrder = (plan) => {
    if (AS_JSON || !Array.isArray(plan?.readyOrder) || !plan.readyOrder.length) return;
    const lines = formatDrainOrderLines(plan.readyOrder.map((r) => (isLocalRepo(r.repo) ? { ...r, repo: null } : r)), drainOrder);
    const sig = plan.readyOrder.map((r) => `${r.repo}#${r.num}:${r.class}`).join(',');
    if (sig === lastDrainOrderLog) return; // log once per distinct order, not on every cascade re-plan
    lastDrainOrderLog = sig;
    process.stderr.write(`${lines.join('\n')}\n`);
  };
  const overlapHeldTargets = new Set();
  const overlapRows0 = buildOverlapRows({ candidates: verdicts, verdicts, openPrContext, mergedPrKeys: new Set(), localSlug, requiredCheck: REQUIRED, heldTargets: overlapHeldTargets });
  const overlapNet0 = refineOverlapRowsToNetDiff({ ...overlapRows0, localSlug, readFiles: readOverlapNetDiff });
  const overlapCtx0 = computeOverlapContext({ candidateRows: overlapNet0.candidateRows, openPrRows: overlapNet0.openPrRows, overrides: overlapYieldOverrides });
  let previousOverlapContext = overlapCtx0;
  logOverlapYields(overlapCtx0);
  const preparedPass = planDrainPass({
    verdicts,
    openPrContext,
    strictAbsentHashDependencies: onlyPr != null,
    escalationRelief,
    label,
    isLocalRepo,
    localSlug,
    candidateHeldByKey,
    landedThisPass,
    provenOnMain,
    overlapContext: overlapCtx0.waits,
    overlapSkips: overlapCtx0.skips,
    readyOrder: readyOrderCtx(),
  });
  logDrainOrder(preparedPass.plan);
  // #xc7p3q9 — the ONE re-plan wiring (shared by the dry-run report and the live cascade): re-orders the joined+
  // stamped `verdicts` across merges, threading the SAME extraOpenItems + contextComplete + WE-repo predicate the
  // seam used. No second, divergently-typed `planLabelDrain` invocation (R4).
  // #3004 — `coupleIncomplete` is a PER-ITERATION argument, not a closed-over constant: the cascade is stateful and
  // the answer changes every time something merges (or fails to). It defaults empty, so the DRY-RUN report and any
  // call that does not re-derive behave exactly as before.
  const replan = (cands, coupleIncomplete = new Set()) => {
    // #4308 — recomputed EVERY call (not hoisted): `merged` (declared below, in scope by the time this runs)
    // grows across the cascade, so each replan's `openPrRows` excludes whatever has ALREADY landed this pass
    // (openPrContext.prsByRepo is a pass-START snapshot and would otherwise still show a landed PR as open —
    // the same staleness #3004 documents elsewhere in this cascade).
    const mergedPrKeys = new Set(merged.map((m) => overlapRowKey({ repo: m.repo || localSlug, number: m.num })));
    const rows = buildOverlapRows({ candidates: cands, verdicts, openPrContext, mergedPrKeys, localSlug, requiredCheck: REQUIRED, heldTargets: overlapHeldTargets });
    const netRows = refineOverlapRowsToNetDiff({ ...rows, localSlug, readFiles: readOverlapNetDiff });
    const octx = computeOverlapContext({ candidateRows: netRows.candidateRows, openPrRows: netRows.openPrRows, overrides: overlapYieldOverrides });
    // Log actual waiter relief after filtering, so a disabled landable policy or a
    // mismatched listed head cannot claim a release. Each old wait disappears once.
    for (const [key, wait] of previousOverlapContext.waits) {
      const target = overlapRows0.openPrRows.find(row => row.number === wait.yieldTo && row.repo === wait.repo);
      if (target && overlapHeldTargets.has(`${overlapRowKey(target)}@${target.headSha}`)
        && netRows.candidateRows.some(row => overlapRowKey(row) === key)
        && octx.waits.get(key)?.yieldTo !== wait.yieldTo) {
        process.stderr.write(`overlap-yield released: ${key} no longer yields to #${wait.yieldTo} (mq-same-head-failed head-failed at ${target.headSha.slice(0, 12)})\n`);
      }
    }
    previousOverlapContext = octx;
    logOverlapYields(octx);
    const p = planLabelDrain(cands, { landedThisPass, provenOnMain, coupleIncomplete, extraOpenItems: orderExtraOpenItems, ...contextProofFields(openPrContext), strictAbsentHashDependencies: onlyPr != null, isWeRepo: isLocalRepo, overlapContext: octx.waits, overlapSkips: octx.skips, overlapLocalSlug: localSlug, readyOrder: readyOrderCtx() });
    logDrainOrder(p);
    return p;
  };
  const toMerge = verdicts.filter((v) => v.decision === 'merge' && !v.prestagePendingCi); // @merge-gate-exempt the FINAL set actually merged; a held PR is `decision:'skip'` and MUST be excluded here — this is the hard AND that never lands a held PR
  if (!DRY_RUN) {
    try {
      // A dependency-held candidate may not have reached ready ordering. Never trigger a label read for telemetry.
      // A failed prestage attempt can fall through within this same sweep, not a later missed pass.
      asyncShadow?.observePass({ countMissed: !shadowObserved,
        // A filtered/targeted listing is not evidence that another PR disappeared.
        observedPrs: verdicts.map(c => ({ repo: c.repo || localSlug, num: c.num })),
        candidates: toMerge.map(c => ({
          repo: c.repo || localSlug, num: c.num, headSha: c.headSha,
          readyAtMs: readyInfoMemo.has(`${c.repo || localSlug}#${c.num}@${c.listedHeadSha || c.headSha || null}`) ? readyInfoOf(c).readyAtMs : null,
        })) });
    } catch { /* Timing observations never affect enqueue decisions. */ }
  }
  const skipped = verdicts.filter((v) => v.decision === 'skip' && !v.requiredCheckReadError);
  // #xc7p3q9 (R6) — the held couple's members (its `skip` carrier + its deferred impl half — both carry
  // `coupleDeferReason:'held'`) so `decideBatchesIdleExit` can SUBTRACT them from `considered` rather than waive
  // the queue-empty check wholesale.
  const heldCoupleMembers = verdicts.filter((v) => v.coupleDeferReason === 'held').length;

  // #2313 — stamp the *why* onto every OTHER final skip too (a real non-manifest conflict, a red required
  // check, an unlandable merge state, …), not only the review-escalation park path above. Excludes: verdicts
  // whose park path ALREADY posted a durable record (`v.reviewParked` — set true only when the park branch
  // actually stamped an agent `park` comment or wrote a non-empty #2324 human body block, so a `review:changes`
  // wait-author and a de-escalated human park — which record nothing — are NOT excluded and get stamped here;
  // #2820-review-fix corrected this from unconditional-on-entry, which double-commented an agent park yet
  // dropped the record for those two kinds); a collision-heal in flight (`v.collisionHealed` — self-fixing, CI
  // is re-running on the renumbered tip, nothing for a human to act on yet); an uncertified PR (not a producer
  // PR the drain owns — never comment on an unrelated human PR).
  if (!DRY_RUN) {
    // E3 (#3929, plan R8) — a held/skipped PR whose drain reason CHANGED gets exactly one `drain-hold` event.
    // Additive and fail-soft: runs before, and never alters, the stamping below. It dedups against one read of the
    // store its writes land in, taken before it writes, so a shared-store miss is retried next pass.
    const readDrainLedger = await readDrainLedgerSnapshot(verdicts.map((v) => v.repo || localSlug));
    for (const v of skipped) {
      if (v.prestagePendingCi || !v.reason || !(v.certifyLabel || v.aiGenerated)) continue;
      const held = recordDrainHold({ repo: v.repo || localSlug, pr: v.num, reason: v.reason, read: readDrainLedger });
      if (!held.ok && !AS_JSON) process.stderr.write(`  ⚠ ${repoTag(v.repo)}${v.num} verdict-ledger drain-hold append (E3 #3929, non-fatal) — ${held.errors.join('; ')}\n`);
    }
    for (const v of skipped) {
      // red-main-hold: a transient, pass-level hold recorded in the skip-reasons line + the drain-hold ledger; no PR
      // comment (one `gh pr view` per held PR per pass would burn the shared API budget for the whole red window).
      if (v.prestagePendingCi || v.escalated === 'yes' || v.reviewParked || v.collisionHealed || v.redMainHold) continue;
      if (!(v.certifyLabel || v.aiGenerated)) continue;
      // xnsk54v follow-up — mirror the park path: record the acted-on manifest values into the durable skip
      // comment for a manifest-carrying PR (tamper-evidence), leaving orphan/impl skip comments unchanged.
      const posted = postDrainReasonComment(v.repo, v.num, 'skip', withResolutionBasis(v.reason, v.resolutionBasis), auditLineFor(v));
      if (posted && !AS_JSON) process.stderr.write(`  💬 ${repoTag(v.repo)}${v.num} skip reason stamped on PR\n`);
    }
  }

  if (!AS_JSON) {
    // @merge-gate-exempt human-readable one-line-per-verdict log only (no control flow); a held PR prints as `· skip` with its hold reason, which is correct
    for (const v of verdicts) process.stderr.write(`  ${v.decision === 'merge' ? '→ merge' : '· skip '} ${repoTag(v.repo)}${v.num} ${v.item ? `(#${v.item}${v.blockedBy.length ? ` ⤳ ${v.blockedBy.join(',')}` : ''}) ` : ''}${v.decision === 'skip' ? `(${v.reason})` : ''} — ${v.title}${v.resolutionBasis ? `\n      📦 graduatedTo: ${v.resolutionBasis.graduatedTo} — no code change, deliverable already landed in ${v.resolutionBasis.ref}` : ''}\n`);
    process.stderr.write(`${DRY_RUN ? 'DRY-RUN: ' : ''}${toMerge.length} AI PR(s) to merge${label ? ` (label "${label}")` : ''}, ${skipped.length} skipped.\n`);
  }

  const merged = [];
  const failedMerges = [];
  const unansweredMerges = []; // the merge call ended with no clear answer: merged or not, GitHub knows
  const enqueueOutcomes = [];
  // #2779-incident — the OTHER currently-open PR numbers for a candidate's own repo, at pass-start, EXCLUDING
  // the candidate's own `c.num` and any number already recorded into `merged` THIS pass (a sibling that merged
  // earlier in this same cascade has already left the open set — the same staleness `liveOpenHeadRefs` already
  // tolerates for the couple gate). Fed straight into `landedIdsForCandidate`'s `openPrNums`, so a bare
  // branch-name digit run that only coincidentally matches a real open PR number (PR #2785's
  // `lane/2779-session-token-fresh` against the then-open, unrelated PR #2779) is refused rather than credited.
  const otherOpenPrNums = (repo, excludeNum) => {
    const prs = (openPrContext && openPrContext.prsByRepo instanceof Map) ? (openPrContext.prsByRepo.get(repo) || []) : [];
    const mergedNums = new Set(merged.filter((m) => (m.repo || null) === (repo || null)).map((m) => String(m.num)));
    const out = new Set();
    for (const p of prs) {
      const n = String(p && p.number);
      if (n === String(excludeNum) || mergedNums.has(n)) continue;
      out.add(n);
    }
    return out;
  };
  // xvzc4v4 (merge-safety review, bug 1) — a candidate whose PASS-START `classifyPr` decision no longer holds on
  // a FRESH re-read right before the merge (see `revalidateForMerge`): reported, never silently dropped, and
  // left `skip` so it keeps blocking its dependents and is re-read fresh next pass.
  const revalidationAborted = [];
  const requiredWorkflowsRefusals = [];
  // Repositories for which the merge owner command named another service (or nobody): no further merge step for them.
  const mergeOwnerRefused = new Set();
  const ownerKey = (c) => String(c.repo ?? localSlug).toLowerCase();
  const pendingRebased = []; // #2198 — PRs rebuilt onto main this pass; CI re-running, land on a later pass
  // card xs1hdl7 — the merge-queue freshness hook. Settings from scripts/settings/merge-queue.json; off = today.
  if (MERGE_QUEUE.errors.length) process.stderr.write(`  ⚠ merge-queue settings: ${MERGE_QUEUE.errors.join('; ')} (fell back to defaults)\n`);
  if (!AS_JSON) process.stderr.write(`  merge-queue: freshness ${MERGE_QUEUE.freshness.enabled ? `ON (max ${MERGE_QUEUE.freshness.maxAgeMinutes} min, disjoint main moves ${MERGE_QUEUE.freshness.allowDisjointMainMoves ? 'allowed if non-code only' : 'refused'})` : 'off'}, main-fix first ${MERGE_QUEUE.queue.enabled ? 'on' : 'off'}\n`);
  const MERGE_QUEUE_STATE = refreshedStatePath();
  /**
   * card xs1hdl7 — THE MERGE-QUEUE FRESHNESS GATE for one candidate at its pinned head. true = merge-fresh (or the
   * hook is off): merge as before. false = not this pass: it refreshed the PR onto main (once per pass, through
   * `refreshOntoMain`, or a re-run of its required run when it is already on the main tip), or it waits / refuses;
   * it has logged the reason and recorded it in `revalidationAborted`. The caller only skips. Freshness is never cached
   * across merges: a WE carrier judged at its impl half's pre-check (`precheck: true`) is judged again at its own turn,
   * since merges in between move main. The one carry-over is `couplePins`: a carrier the pre-check cleared stays
   * cleared at its own turn while its head AND the main tip are unchanged and only its pass aged out in the gap
   * (`couplePinExcuses`) — otherwise the second judgment could refresh the carrier after the impl half had landed.
   */
  const couplePins = new Map(); // mqKey → {head, tip} the pre-check judged `merge`
  const mergeQueueGate = async (cand, headSha, { precheck = false } = {}) => {
    if (!mergeQueueHookEnabled(MERGE_QUEUE)) return true;
    if (mergeStrategy.queueOwnsFreshness(cand.repo)) return true; // xtpxusq — GitHub's merge queue re-tests on its own tip
    const mqKey = `${cand.repo || localSlug || 'cwd'}#${cand.num}`;
    // A carrier with several impl halves is pre-checked once per half; each pre-check honours the pin the first one set.
    const pin = couplePins.get(mqKey);
    if (!precheck) couplePins.delete(mqKey); // consumed by the carrier's own-turn judgment
    const facts = readMergeFreshnessFacts({
      repo: cand.repo, num: cand.num, headSha, requiredCheck: REQUIRED,
      defaultBranch: defaultBranchOf(cand.repo) || 'main', gh: (args) => readGh(args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }),
    });
    const mq = decideMergeQueueAction({ key: mqKey, num: cand.num, facts, nowMs: Date.now(), refreshed: readRefreshed(MERGE_QUEUE_STATE), settings: MERGE_QUEUE });
    const why = `${mq.reasons.join(', ') || 'fresh'}${facts.errors.length ? `; read errors: ${facts.errors.join('; ')}` : ''}`;
    if (mq.action === 'merge') {
      if (!AS_JSON) process.stderr.write(`  ✓ merge-queue: PR ${repoTag(cand.repo)}${cand.num} merge-fresh (pass ${Math.round((Date.now() - (facts.pr.requiredCheck?.completedAtMs ?? Date.now())) / 60000)} min old, main +${facts.main.commitsSinceBase ?? '?'} since base)\n`);
      if (precheck && facts.main.tipSha) couplePins.set(mqKey, { head: headSha, tip: facts.main.tipSha, atMs: Date.now() });
      return true;
    }
    if (couplePinExcuses(pin, { headSha, mainTip: facts.main.tipSha, action: mq.action, reasons: mq.reasons, nowMs: Date.now(), windowMs: MERGE_QUEUE.freshness.maxAgeMinutes * 60_000 })) {
      if (!AS_JSON) process.stderr.write(`  ✓ merge-queue: PR ${repoTag(cand.repo)}${cand.num} stays merge-fresh — its pass aged out only after the couple's pre-check cleared it ${Math.round((Date.now() - pin.atMs) / 1000)}s ago (same head, same main tip), so the couple lands together\n`);
      return true;
    }
    if (mq.action !== 'refresh') {
      revalidationAborted.push({ num: cand.num, repo: cand.repo, reason: `merge-queue: ${mq.action} (${why})` });
      if (!AS_JSON) process.stderr.write(`  ⏸ merge-queue: ${mq.action} PR ${repoTag(cand.repo)}${cand.num} (${why}) — not merged this pass\n`);
      return false;
    }
    const cloneDir = isLocalRepo(cand.repo) ? process.cwd() : siblingCloneDir(cand.repo);
    let out;
    if (DRY_RUN) out = { ok: true, action: 'would-refresh' };
    else if (!cloneDir) out = { ok: false, action: 'skipped-remote', error: `no ${cand.repo} clone provisioned: ${siblingCloneReason(cand.repo)}` };
    else out = await refreshApprovedHead(cand, { laneRef: cand.headRef, root: cloneDir, repo: cand.repo, runId: facts.pr.requiredCheck?.runId ?? null, expectedHead: headSha });
    // Once per pass on a head, recorded only when the refresh went through: a failed attempt (a transient `gh` or git
    // error, no clone) is retried next pass rather than parking the head as `wait` forever. The record names the pass
    // it was requested against, so a re-run that finished (a new pass on the SAME head) lapses it — see liveRefreshed.
    if (!DRY_RUN && out.ok) recordRefreshed(MERGE_QUEUE_STATE, mqKey, headSha, { pass: facts.pr.requiredCheck });
    let restampNote = '';
    if (out.ok && out.action === 'rebased' && needsAcceptanceRestamp(cand, { action: 'rebased' })) {
      const rs = restampAcceptance({ pr: cand.num, repo: cand.repo, newHead: out.newCommit, cwd: isLocalRepo(cand.repo) ? undefined : cloneDir });
      // card xu7kxtt — a failed re-stamp was invisible in the daemon's --json runs (#4535 re-parked with no trace of
      // why its clearance did not travel). It rides the skip reason now; the anti-test-gaming gate and the review
      // daemon's hold sweep still carry the clearance on an identical net diff.
      if (!rs.ok) restampNote = `; acceptance re-stamp failed: ${String(rs.reason).slice(0, 200)}`;
      if (!AS_JSON && !rs.ok) process.stderr.write(`  ⚠ ${repoTag(cand.repo)}${cand.num} acceptance re-stamp failed (${rs.reason}) — it may re-park\n`);
    }
    revalidationAborted.push({ num: cand.num, repo: cand.repo, reason: `merge-queue: refresh (${why}) → ${out.action}${out.ok ? '' : ` failed: ${out.error}`}${restampNote}` });
    if (!AS_JSON) process.stderr.write(`  ↻ merge-queue: refresh PR ${repoTag(cand.repo)}${cand.num} (${why}) → ${out.action}${out.newCommit ? ` ${String(out.newCommit).slice(0, 9)}` : ''}${out.ok ? '' : ` FAILED: ${out.error}`} — not merged this pass\n`);
    return false;
  };
  // Queue-mode branch numbering (mq-number-before-enqueue): number cards on the PR branch before enqueue.
  const numberCardsBeforeEnqueue = logQueueNumbering();
  const numberingOnBranch = numberCardsBeforeEnqueue && mergeStrategy.enqueues(null) && mainAcceptsBranchNumbering();
  if (numberCardsBeforeEnqueue && mergeStrategy.enqueues(null) && !numberingOnBranch) process.stderr.write("  merge-queue: numberCardsBeforeEnqueue=on but main's CI does not yet accept drain-numbered cards (contract drain-branch-numbering-ci-v1 missing on origin/main) — numbering at land (post-land push) this pass\n");
  if (numberingOnBranch && !DRY_RUN) sweepQueuedHashCards({ repo: localSlug, cwd: process.cwd(), isOpen: (repo, num) => openReservationPr(openPrContext, repo, num),
    // Dequeue is cancellation; only the subsequent branch rewrite requires admission.
    prepare: options => {
      const refusal = assertCapability(localSlug, 'review');
      if (refusal) return { action: 'skip', reason: refusal.why };
      return prepareBranchBeforeEnqueue(options);
    } });
  const branchPreparationRequired = createBranchPreparationRequired({ enabled: numberingOnBranch,
    serial: resolvedMergePolicy.policy.concurrency.enqueue === 1,
    // -z: line output C-quotes non-ASCII names, which would hide a pending hash card.
    readFiles: (c, sha) => readGit(['ls-tree', '-r', '-z', '--name-only', sha, '--', 'backlog/'], {
      cwd: isLocalRepo(c.repo) ? process.cwd() : siblingCloneDir(c.repo), encoding: 'utf8',
    }), hasPendingCards: (files) => hashBacklogFiles(files).length > 0 });
  // fix-couple-split — couple members HELD this pass because their partner half is not landing with them, and (the
  // cross-repo residual) a carrier whose own merge failed AFTER its impl half landed.
  const coupleHeld = [];
  const coupleSplit = [];
  const repoKeyOfSlug = (slug) => (isLocalRepo(slug) ? (repoKeyFromSlug(localSlug) || 'we') : repoKeyFromSlug(slug));
  // All non-CI gates and the couple/dependency plan have now run. Provisional pending candidates
  // leave the real cascade here: preparation NEVER authorizes an enqueue (or a direct merge).
  const stageReady = new Set(preparedPass.plan.ready.map(c => candKey(c)));
  for (const c of verdicts) {
    if (!c.prestagePendingCi) {
      if (!DRY_RUN && mergeStrategy.enqueues(c.repo)) prestageCache.drop(c.repo || localSlug, c.num);
      continue;
    }
    const row = (prsByRepo.get(c.repo) || []).find(p => p.number === c.num);
    if (!DRY_RUN && row && mergeStrategy.enqueues(c.repo)) {
      const queueAdmission = mergeStrategy.prestage(c, c.listedHeadSha);
      const eligible = canConsumePrestagedAdmission(c, { ready: stageReady.has(candKey(c)),
        branchPreparationRequired: branchPreparationRequired(c), queueAdmission });
      prestageCache.put(c.repo || localSlug, c.num, {
        headSha: c.listedHeadSha, labels: labelSignature(row.labels), body: row.body, baseRefName: row.baseRefName,
        requiredChecks: prestageRequiredChecks(queueRequiredChecksOf(c.repo), REQUIRED), candidate: c, eligible, queueAdmission,
        conflict: c.mergeable, mergeability: c.state, gate: c.reviewGate,
        mergeGateInputs: { candidacy: c.decision, couple: { carrier: c.coupleCarrier ?? null, refs: c.manifestRepoRefs ?? [], defer: c.coupleDeferReason ?? null }, blockedBy: c.blockedBy },
        humanOnlySurface: { files: c.prestageHumanBasisFiles ?? c.changedFiles, humanRequired: c.humanRequired, reasons: c.escalateReasons },
      });
      process.stderr.write(`drain-prestage: ${c.repo || localSlug}#${c.num}@${c.listedHeadSha} prepared while CI pending (eligible=${eligible})\n`);
    }
    c.decision = 'skip'; c.reason = 'pre-staged while required CI is pending — no enqueue';
    if (!skipped.includes(c)) skipped.push(c);
  }
  // xym8nt4 — post-approval card grouping, BEFORE the cascade enqueues anything: every whole pass re-reads active
  // groups (under any delivery strategy, so a switch to direct merging never strands a hold), then, under the merge
  // queue, forms at most one new group from the planner's overlap waits and the PRs they yield to. The cascade's
  // hold below then keeps every source out of the queue this same pass. Never throws.
  runCardGroupPass({ grouping: { ...cardGrouping, form: (...args) => {
    const refusal = assertCapability(localSlug, 'review');
    if (refusal) return { reason: refusal.why };
    return cardGrouping.form(...args);
  } }, onlyPr, enqueues: mergeStrategy.enqueues(null), enqueueOutcomes, deferred: preparedPass.plan.deferred, verdicts,
    mainFixNums: [...passMainFix], isLocalRepo });
  let deferred = [];
  if (DRY_RUN) {
    // Report the planned first-pass order (blockedBy + #2393 stackParents-honoured) without merging. Nothing has
    // landed this run, so `landedThisPass` is empty — the plan reflects the shared seam's plan + prior-session proof.
    const plan = preparedPass.plan;
    deferred = plan.deferred;
    if (!AS_JSON) {
      // fix-couple-split — show the order the live cascade would actually use (couples contiguous, split-risk held).
      const step = planCoupleCascadeStep(plan.ready, { candidates: verdicts, mergedKeys: new Set(), openSiblingRefs: openSiblingRefSet(openPrContext.prsByRepo, new Set(), repoKeyOfSlug), repoKeyOf: repoKeyOfVerdict });
      process.stderr.write(`  merge order: ${step.ordered.map((c) => repoTag(c.repo) + c.num + (c.item ? `→${c.item}` : '')).join(' → ') || '(none ready)'}\n`);
      mergeStrategy.reportDryRun(step.ordered); // xtpxusq — github-merge-queue: which PRs it would enqueue
      for (const h of step.held) process.stderr.write(`  ⛓ ${repoTag(h.repo)}${h.num} couple held (${h.role}): ${h.reason}\n`);
      coupleHeld.push(...step.held);
      if (deferred.length) process.stderr.write(`  deferred (blockedBy unlanded): ${deferred.map((d) => `#${d.num}→[${d.waitOn.join(',')}]`).join(', ')}\n`);
      if (plan.staleLandedOpenItems?.length) process.stderr.write(`  ⓘ stale-PR note (#999/xq985wu F2): ${nameStaleHolders(plan.staleLandedOpenItems)} — proven landed but still named by an open PR (edge cleared; the open PR is stale/abandoned/impl-half)\n`);
    }
  } else {
    // x2e120n — the whole live cascade (replan + per-candidate pre-merge stamps/retarget + the merge itself):
    // "mergeCascade" is the wall time of this else-branch; "mergeCall" (timed above, inside withLandWriteLock)
    // is the narrower sub-cost of just the `gh pr merge` round-trips within it.
    const __mergeCascadeT0 = __t.mark();
    // Cascade: merge every READY candidate in blockedBy order; a merged item leaves the open set, freeing its
    // dependents next pass (mirrors the lane-drain cascade). A merge FAILURE (red/behind) marks the PR `skip`
    // so it keeps blocking its dependents — never land past a broken blocker.
    let remaining = verdicts.map((v) => ({ ...v }));
    // xym8nt4 — a source PR of a card group lands only through the combined PR.
    for (const c of remaining.filter(v => v.decision === 'merge')) {
      const grouped = cardGrouping.holdFor(c);
      if (!grouped) continue;
      c.decision = 'skip'; c.reason = grouped.reason;
      recordEnqueue(enqueueOutcomes, localSlug, { num: c.num, repo: c.repo, outcome: 'not-enqueued', ...grouped });
    }
    // #2257 — an item is unique per (repo, PR#): match/remove candidates on both so a WE #10 and a FUI #10 never
    // collide in the cascade bookkeeping.
    const sameCand = (a, b) => a.num === b.num && a.repo === b.repo;
    let staleLandedOpenItems = [];
    for (;;) {
      const sizeAtIterationStart = overlapHeldTargets.size;
      const outcomesAtIterationStart = enqueueOutcomes.length;
      // #3004 — RE-DERIVE the negative counter-evidence immediately before every re-plan, from `verdicts`' carriers
      // against the pass-start open-ref snapshot MINUS the refs actually merged so far. This is the only wiring
      // that reaches a live plan: `planDrainPass`'s plan is consumed by the DRY-RUN report, while the live cascade
      // orders exclusively through `replan`. It catches the real window — an impl half planned to merge (so the R7
      // gate cleared its carrier) whose merge then THREW and flipped to `skip`, leaving its carrier's item in
      // `landedThisPass` with the impl still open. The `\ mergedRefs` subtraction inside `liveOpenHeadRefs` is
      // load-bearing in the OTHER direction: without it every healthy impl-first/WE-last couple would read
      // incomplete (its impl is still in the pass-start snapshot) and every dependent would wrongly defer.
      const coupleIncomplete = deriveCoupleIncomplete({ verdicts, merged, prsByRepo: openPrContext.prsByRepo });
      const plan = replan(remaining, coupleIncomplete);
      // fix-couple-split — the couple-atomicity gate. Hold every couple member whose partner half is not landing
      // with it this pass, and order each couple contiguously (impl halves, then its carrier IMMEDIATELY) so no
      // other merge can move `main` between the two halves. Live incident: pass 2026-09-26T20:32:20Z merged
      // plateau-app#185 (impl), then web-everything#2746 (unrelated, moved WE main), and #2751 (#185's carrier)
      // then read BEHIND and was refused — the impl landed alone.
      const mergedKeysNow = new Set(merged.map((m) => candKey(m)));
      const coupleStep = planCoupleCascadeStep(plan.ready, {
        candidates: remaining,
        mergedKeys: mergedKeysNow,
        openSiblingRefs: openSiblingRefSet(openPrContext.prsByRepo, mergedKeysNow, repoKeyOfSlug),
        repoKeyOf: repoKeyOfVerdict,
      });
      for (const h of coupleStep.held) {
        const cc = remaining.find((x) => candKey(x) === h.key); if (cc) { cc.decision = 'skip'; cc.reason = h.reason; }
        coupleHeld.push(h);
        if (!AS_JSON) process.stderr.write(`  ⛓ ${repoTag(h.repo)}${h.num} couple held (${h.role}): ${h.reason}\n`);
      }
      const heldThisIteration = new Set();
      const holdCouple = (v, role, reason) => {
        const k = candKey(v);
        if (heldThisIteration.has(k)) return;
        heldThisIteration.add(k);
        const cc = remaining.find((x) => candKey(x) === k); if (cc) { cc.decision = 'skip'; cc.reason = reason; }
        coupleHeld.push({ num: v.num, repo: v.repo ?? null, key: k, role, reason });
        if (!AS_JSON) process.stderr.write(`  ⛓ ${repoTag(v.repo)}${v.num} couple held (${role}): ${reason}\n`);
      };
      deferred = plan.deferred;
      staleLandedOpenItems = plan.staleLandedOpenItems || [];
      if (!plan.ready.length) break;
      let progressed = false;
      // card xs1hdl7 — a P0 main-fix PR (the published main-red owner) goes first; it still has to be merge-fresh.
      // Reorders in place (same members), so every `coupleStep.ordered` lookup below sees the same list.
      coupleStep.ordered = prioritizeQueue(coupleStep.ordered);
      await runEnqueueCandidates(coupleStep.ordered, {
        concurrency: resolvedMergePolicy.policy.concurrency.enqueue,
        canParallel: (c) => canParallelEnqueue(c, {
          enqueues: mergeStrategy.enqueues(c.repo), numbering: branchPreparationRequired(c),
          mayRefresh: mergeQueueHookEnabled(MERGE_QUEUE) && !mergeStrategy.queueOwnsFreshness(c.repo),
          coupled: isImplHalf(c) || isCoupleCarrier(c),
        }),
        onError: (c, e) => {
          const cc = remaining.find((x) => sameCand(x, c)); if (cc) cc.decision = 'skip';
          failedMerges.push({ num: c.num, repo: c.repo, detail: ghListErrText(e), headSha: c.headSha ?? null });
        },
        run: async (candidate) => {
        for (const c of [candidate]) { // preserve the existing serial path's continue semantics
        // fix-couple-split residual — the carrier did not land AFTER its impl half(s) did. Two repos cannot merge
        // atomically, so this is reported loudly (JSON `coupleSplit` + stderr), never silently.
        let carrierImplsLanded = null;
        const noteSplit = (why) => {
          // Review of #4619 — an impl half refused at its OWN turn after a sibling impl half of the same carrier already
          // merged (a main move between the preflight below and this turn, past the pin) is a split too: report it loudly.
          if (isImplHalf(c)) {
            const ck = `${c.coupleCarrier.repo || 'cwd'}::${c.coupleCarrier.num}`;
            const landedSibs = merged.filter((m) => candKey(m) !== candKey(c) && coupleStep.ordered.some((x) => candKey(x) === candKey(m) && isImplHalf(x) && `${x.coupleCarrier.repo || 'cwd'}::${x.coupleCarrier.num}` === ck));
            if (landedSibs.length && !coupleSplit.some((s) => s.unlandedImpl && s.unlandedImpl.num === c.num && s.unlandedImpl.repo === (c.repo ?? null))) {
              coupleSplit.push({ carrier: { num: c.coupleCarrier.num, repo: c.coupleCarrier.repo ?? null }, landedImpls: landedSibs.map((x) => ({ num: x.num, repo: x.repo ?? null })), unlandedImpl: { num: c.num, repo: c.repo ?? null }, reason: why });
              if (!AS_JSON) process.stderr.write(`  ‼ COUPLE SPLIT: impl half ${repoTag(c.repo)}${c.num} did not land after its sibling impl half ${landedSibs.map((x) => repoTag(x.repo) + x.num).join(', ')} — ${why}\n`);
            }
            return;
          }
          if (!carrierImplsLanded || !carrierImplsLanded.length) return;
          if (coupleSplit.some((s) => !s.unlandedImpl && s.carrier.num === c.num && s.carrier.repo === (c.repo ?? null))) return;
          coupleSplit.push({ carrier: { num: c.num, repo: c.repo ?? null }, landedImpls: carrierImplsLanded.map((x) => ({ num: x.num, repo: x.repo ?? null })), reason: why });
          if (!AS_JSON) process.stderr.write(`  ‼ COUPLE SPLIT: ${repoTag(c.repo)}${c.num} (WE carrier) did not land after its impl half ${carrierImplsLanded.map((x) => repoTag(x.repo) + x.num).join(', ')} — ${why}\n`);
        };
        // Refused for this repository or held earlier in this pass: skipped. If its first half already landed in this
        // pass, the couple is split, and that is reported like any other refusal.
        if (mergeOwnerRefused.has(ownerKey(c)) || heldThisIteration.has(candKey(c))) {
          if (isCoupleCarrier(c)) carrierImplsLanded = coupleStep.ordered.filter((x) => isImplHalf(x) && `${x.coupleCarrier.repo || 'cwd'}::${x.coupleCarrier.num}` === candKey(c) && merged.some((m) => candKey(m) === candKey(x)));
          noteSplit(mergeOwnerRefused.has(ownerKey(c)) ? 'not this service\'s turn to merge' : 'held earlier in this pass');
          continue;
        }
        // fix-couple-split — impl half: its carrier must still pass a FRESH pre-merge read right now, else hold both.
        if (isImplHalf(c)) {
          const ck = `${c.coupleCarrier.repo || 'cwd'}::${c.coupleCarrier.num}`;
          const carrierMerged = merged.some((m) => candKey(m) === ck);
          const carrier = coupleStep.ordered.find((x) => candKey(x) === ck) || null;
          // The carrier lands after this half, maybe in another repository: ask the merge owner command for that
          // repository now, before the half goes, so a refusal holds both instead of splitting the couple.
          // A refusal already latched for the carrier's repository counts too: its turn would be skipped, whatever the
          // command would answer now.
          if (carrier && !carrierMerged && (mergeOwnerRefused.has(ownerKey(carrier)) || !askMergeOwner({ env, repo: carrier.repo ?? localSlug, num: carrier.num }).allowed)) {
            mergeOwnerRefused.add(ownerKey(carrier));
            const why = 'the service that may merge now is not confirmed for its WE carrier\'s repository';
            noteSplit(why);
            holdCouple(c, 'impl', why);
            holdCouple(carrier, 'carrier', `its impl half ${repoTag(c.repo)}${c.num} was held with it (${why})`);
            continue;
          }
          const fresh = carrierMerged || !carrier ? null : await revalidateFresh(carrier.repo, carrier.num, {
            queueRequiredChecks: queueRequiredChecksOf(carrier.repo),
            requiredCheck: REQUIRED, allowPendingReview: (escalationRelief.prs || []).includes(Number(carrier.num)) || (!!escalationRelief.passWide && !!label),
            defaultBranch: defaultBranchOf(carrier.repo), expectedHeadSha: carrier.listedHeadSha || carrier.headSha || null,
          });
          const pf = carrierPreflight({ carrierMergedThisPass: carrierMerged, freshCarrierVerdict: fresh });
          if (!pf.ok) {
            holdCouple(c, 'impl', pf.reason);
            if (carrier) holdCouple(carrier, 'carrier', `its impl half ${repoTag(c.repo)}${c.num} was held (${pf.reason})`);
            continue;
          }
          // card xs1hdl7 — the WE carrier lands AFTER its impl half, so its merge-freshness is judged HERE, before the
          // impl merges: a stale carrier is refreshed and the couple is held together, never split by the gate.
          if (carrier && fresh?.decision === 'merge' && !(await mergeQueueGate(carrier, fresh.headSha, { precheck: true }))) {
            const why = 'its WE carrier is not merge-fresh (merge-queue) — refreshed/held; the couple lands together later';
            holdCouple(c, 'impl', why);
            holdCouple(carrier, 'carrier', `not merge-fresh (merge-queue); impl half ${repoTag(c.repo)}${c.num} held with it`);
            continue;
          }
          // Review of #4619 (codex-correctness) — the same applies to every OTHER impl half of this carrier that has not
          // merged yet: each is gated only at its own turn, so a fresh first half could land and a stale second half
          // then be refreshed-and-skipped, splitting the couple. Judge them all HERE, before this half merges: any
          // stale / refused member holds the whole couple (the stale one has been refreshed by its gate).
          const siblings = !mergeQueueHookEnabled(MERGE_QUEUE) ? [] : coupleStep.ordered.filter((x) => x !== c && isImplHalf(x) && `${x.coupleCarrier.repo || 'cwd'}::${x.coupleCarrier.num}` === ck
            && !heldThisIteration.has(candKey(x)) && !merged.some((m) => candKey(m) === candKey(x)));
          // Independent sibling revalidations are read-only; keep refresh/writes ordered below.
          // execFileP retains the shared gh throttle, while gateReads bounds this fan-out.
          const siblingReads = await readFastDrainFacts(siblings, resolvedMergePolicy.policy.concurrency.gateReads, sib =>
            revalidateFresh(sib.repo, sib.num, {
              queueRequiredChecks: queueRequiredChecksOf(sib.repo),
              requiredCheck: REQUIRED, allowPendingReview: (escalationRelief.prs || []).includes(Number(sib.num)) || (!!escalationRelief.passWide && !!label),
              defaultBranch: defaultBranchOf(sib.repo), expectedHeadSha: sib.listedHeadSha || sib.headSha || null,
            }));
          let siblingHold = null;
          for (const [index, sib] of siblings.entries()) {
            const sibFresh = siblingReads[index];
            if (sibFresh.decision !== 'merge') { siblingHold = { sib, why: `its impl half ${repoTag(sib.repo)}${sib.num} would not merge (${sibFresh.reason})` }; break; }
            if (!(await mergeQueueGate(sib, sibFresh.headSha, { precheck: true }))) { siblingHold = { sib, why: `its impl half ${repoTag(sib.repo)}${sib.num} is not merge-fresh (merge-queue) — refreshed/held` }; break; }
          }
          if (siblingHold) {
            const why = `${siblingHold.why}; the couple lands together later`;
            holdCouple(c, 'impl', why);
            for (const s of siblings) holdCouple(s, 'impl', `${s === siblingHold.sib ? 'not merge-fresh' : 'held with it'} (merge-queue); the couple lands together later`);
            if (carrier) holdCouple(carrier, 'carrier', `impl half ${repoTag(siblingHold.sib.repo)}${siblingHold.sib.num} not merge-fresh (merge-queue); held with it`);
            continue;
          }
        }
        // fix-couple-split — carrier: every impl half ordered ahead of it in this group must have merged.
        if (isCoupleCarrier(c)) {
          const myImpls = coupleStep.ordered.filter((x) => isImplHalf(x) && `${x.coupleCarrier.repo || 'cwd'}::${x.coupleCarrier.num}` === candKey(c));
          const missing = myImpls.filter((x) => !merged.some((m) => candKey(m) === candKey(x)));
          if (missing.length) {
            holdCouple(c, 'carrier', `impl half ${missing.map((x) => repoTag(x.repo) + x.num).join(', ')} did not land this pass — holding the WE carrier so the couple does not split`);
            continue;
          }
          carrierImplsLanded = myImpls;
        }
        // xvzc4v4 advisory fix — declared OUTSIDE the `try` because the `catch` below calls it too: as a `const`
        // inside the `try` it was out of scope there, so the contended-write recovery path threw a ReferenceError
        // that killed the whole pass. Only ever CALLED on a confirmed merge (#xngv3vn), so it starts as a real
        // poster naming the head the pass-start decision judged (it reads the PR's comments itself for the
        // dedupe) — not a no-op stub, which silently dropped the trace for a PR found already merged before
        // the land path below rebinds it (the out-of-band branch right after revalidation).
        const makeMergeTrace = (headSha, prereadComments) => () => {
          const reason = buildMergeTraceReason({ headSha, caller: 'drain', sessionId: env.CLAUDE_CODE_SESSION_ID || null, reviewOwed: c.reviewOwedAfterMerge === true });
          if (c.reviewOwedAfterMerge) process.stderr.write(`  ◷ ${repoTag(c.repo)}${c.num} ${REVIEW_OWED_AFTER_MERGE} (head ${headSha || 'unknown'})\n`);
          const posted = postDrainReasonComment(c.repo, c.num, MERGE_TRACE_KIND, reason, null, prereadComments);
          if (!AS_JSON) process.stderr.write(`  💬 ${repoTag(c.repo)}${c.num} merge trace stamped (head ${headSha || 'unknown'})${posted ? '' : ' (already stamped / post failed)'}\n`);
        };
        let postMergeTrace = makeMergeTrace(c.listedHeadSha || c.headSha || null, null);
        const postMergeQueuedReviewNote = (cand, headSha) => {
          const posted = postDrainReasonComment(cand.repo, cand.num, MERGE_TRACE_KIND, `queued head \`${headSha || 'unknown'}\` — ${REVIEW_OWED_AFTER_MERGE}`, null, null);
          process.stderr.write(`  ◷ ${repoTag(cand.repo)}${cand.num} ${REVIEW_OWED_AFTER_MERGE} (queued, head ${headSha || 'unknown'})${posted ? '' : ' (already noted / post failed)'}\n`);
        };
        // xvzc4v4 advisory fix — the ONE "confirmed merged, run its follow-up" bookkeeping, shared by every path
        // that finds the PR already MERGED (the in-lock pre-check, the post-throw re-probe, and a failed
        // revalidation). Recorded into `merged` so its numbering / resolve-on-land / derived regen runs this pass —
        // those steps are idempotent, and once merged a PR drops off every later pass's open-PR listing.
        const recordAlreadyMerged = () => {
          clearLandedStuckUnknown(c);
          merged.push({ num: c.num, repo: c.repo, headSha: c.headSha ?? null });
          progressed = true;
          remaining = remaining.filter((x) => !sameCand(x, c));
          for (const id of landedIdsForCandidate(c, { isLocalRepo, openPrNums: otherOpenPrNums(c.repo, c.num) })) landedThisPass.add(id);
          postMergeTrace(); // #xngv3vn — only ever called on a CONFIRMED merge
        };
        try {
          // xvzc4v4 (merge-safety review, bug 1) — `c`'s `decision === 'merge'` was computed ONCE at PASS-START
          // (`prepareDrainVerdicts`, before this whole cascade began), but this cascade is a SERIAL loop that can
          // run for minutes on a busy queue — a push, or a reviewer adding `review:changes`, between then and
          // THIS candidate's turn was previously invisible to it. Re-check against a FRESH read, as the very
          // FIRST thing this candidate's turn does (ahead of the land-side comment stamps below, so a PR that
          // fails this re-check gets no "acted-on manifest" / "review coverage" stamp implying it is landing).
          // `revalidateForMerge` fails CLOSED on a `gh` miss — never merges on unconfirmed data.
          // xvzc4v4 advisory fix — `expectedHeadSha` PINS the merge to the head the pass-start decision
          // (review gate included) actually judged; a push since then refuses the merge instead of landing an
          // unjudged head under a still-present `review:accepted` label. `revalidated.headSha` is that pinned SHA.
          const reliefAllowsPendingNow = (escalationRelief.prs || []).includes(Number(c.num)) || (!!escalationRelief.passWide && !!label);
          const revalidated = await revalidateFresh(c.repo, c.num, {
            queueRequiredChecks: queueRequiredChecksOf(c.repo),
            requiredCheck: REQUIRED, allowPendingReview: reliefAllowsPendingNow, defaultBranch: defaultBranchOf(c.repo),
            expectedHeadSha: c.listedHeadSha || c.headSha || null,
          });
          if (revalidated.decision !== 'merge') {
            // xvzc4v4 advisory fix — a PR merged out-of-band before its turn (the GitHub UI, another process) can
            // fail revalidation (a MERGED PR is not landable, or the fresh read itself missed); it still needs its
            // follow-up, and this is its only chance. Probe before refusing.
            if (isPrAlreadyMerged(c.repo, c.num)) {
              recordAlreadyMerged();
              if (!AS_JSON) process.stderr.write(`  ✓ ${repoTag(c.repo)}${c.num} already merged before its turn (out-of-band, e.g. the GitHub UI) — running its numbering/resolve/regen follow-up now, idempotently (xvzc4v4)\n`);
              continue;
            }
            const cc = remaining.find((x) => sameCand(x, c)); if (cc) cc.decision = 'skip'; // stays blocking its dependents; re-read live next pass
            noteSplit(`fresh re-read refused it: ${revalidated.reason}`);
            // #2198 — a PR this pass just rebuilt has a new head and re-running CI, so it is EXPECTED to fail the
            // re-check; it keeps its "land on a later pass" bucket rather than reading as an aborted merge. Only
            // for THOSE two reasons — any other refusal (a hold added mid-pass, a conflict) is reported as such.
            if (c.rebaseDrop === 'rebased' && /^head moved|^required check/.test(revalidated.reason || '')) {
              pendingRebased.push(c.num);
              if (!AS_JSON) process.stderr.write(`  ↻ ${repoTag(c.repo)}${c.num} rebuilt onto main — awaiting re-run of checks; will land on a later pass\n`);
              continue;
            }
            revalidationAborted.push({ num: c.num, repo: c.repo, reason: revalidated.reason });
            if (!AS_JSON) process.stderr.write(`  ⚠ ${repoTag(c.repo)}${c.num} no longer safe to merge on a fresh re-read (${revalidated.reason}) — the pass-start decision is stale; refusing to merge this pass (xvzc4v4)\n`);
            continue;
          }
          // Admit before freshness recovery, result stamps, retargeting or branch preparation.
          const refusal = assertCapability(c.repo ?? localSlug, 'review');
          if (refusal) throw Object.assign(new Error(refusal.why), { enqueueFailure: refusal });
          // card xs1hdl7 — THE MERGE-QUEUE FRESHNESS HOOK. Every existing gate above has passed; before any land-side
          // stamp or the merge write, ask the freshness rule (we:scripts/lib/merge-freshness.mjs) whether the green
          // pass still proves THIS merge: the pass is on the pinned head, main moved only on files this PR does not
          // touch AND only on non-code paths (allowDisjointMainMoves + nonCodePaths, the middle-ground mode), and the pass is younger than maxAgeMinutes. Not fresh → refresh the PR onto
          // main once per head through the sanctioned refreshOntoMain path (or re-run its check when it is already on
          // the main tip) and skip this pass. It only ADDS a requirement; with `mergeFreshness.enabled` off (the built-in
          // default) no freshness read happens and the merge proceeds exactly as before.
          // Live 2026-10-09: #4547 merged on a 128-min-old pass after #4453 landed; main went red at 07:44 ET.
          if (!(await mergeQueueGate(c, revalidated.headSha))) {
            const cc = remaining.find((x) => sameCand(x, c)); if (cc) cc.decision = 'skip'; // re-judged next pass
            noteSplit('merge-queue: not merge-fresh');
            continue;
          }
          // xnsk54v follow-up (land-path tamper-evidence) — the park/skip comment paths only fire when the drain
          // does NOT merge, so they record NOTHING in the attack's SUCCESS state: `dismissedFindings` edited DOWN
          // to suppress escalation so the PR LANDS. Close that gap by stamping the acted-on manifest values onto
          // the PR as a durable, timestamped comment BEFORE the merge — a landed manifest PR then always carries
          // a record of the escalation-sensitive values the drain acted on. Manifest-carrying PRs only (an
          // orphan/impl PR has nothing body-sourced to record — its behaviour is byte-identical to before).
          // Decision-preserving: `postDrainReasonComment` swallows every `gh` error internally (returns a bool,
          // never throws), so it can neither block nor alter the merge below — it only records.
          // NOTE: this land stamp fires only under `c.hasManifest`, so on its own it records the edit-a-value-DOWN
          // variant but NOT a full manifest STRIP (deleting the whole block flips `hasManifest` false → no land
          // record). #2414 narrows that: the escalation loop above diffs each candidate's LIVE manifest against
          // the FIRST-DRAIN-SIGHTING baseline (captured first-seen, post-queue) and RE-PARKS a landing PR whose
          // manifest was weakened — a stripped manifest OR an edit-down — BEFORE it reaches this cascade. So a
          // tampered PR seen intact at first sighting is already `skip` here; this stamp remains the durable
          // acted-on record for the honest manifest PRs that do land. (Residual: a manifest already weak at first
          // sighting, or a local baseline-cache loss racing a tamper, is NOT caught — see #2414's cache-loss doc.)
          // #3308 / #2412 — the PR's comments, read ONCE for all three stamps below. The land stamp needs
          // them for its dedupe; the coverage notice needs them to see which durable review records exist at
          // all; the merge-trace stamp needs them for its own dedupe.
          // Ask before the pre-landing comments and retargets too, so a request that is not this service's to merge is
          // left untouched. The call itself (`mergePr` / `enqueuePr`) asks again.
          if (!askMergeOwner({ env, repo: c.repo ?? localSlug, num: c.num }).allowed) { mergeOwnerRefused.add(ownerKey(c)); noteSplit('not this service\'s turn to merge'); continue; }
          // A request that owes its review after the merge carries that on itself before it is merged or queued, or it
          // waits for the next pass. Every half of its couple that is not merged yet is written before the first one
          // lands, so a couple is held whole.
          const coupleKeyOf = (x) => (isImplHalf(x) ? `${x.coupleCarrier.repo || 'cwd'}::${x.coupleCarrier.num}` : candKey(x));
          const otherHalves = coupleStep.ordered.filter((x) => coupleKeyOf(x) === coupleKeyOf(c) && candKey(x) !== candKey(c) && !merged.some((m) => candKey(m) === candKey(x)));
          const carrierToo = isImplHalf(c) ? otherHalves.find((x) => candKey(x) === coupleKeyOf(c)) : null;
          const unwritten = [c, ...otherHalves].find((x) => x.reviewOwedAfterMerge === true && !markReviewOwed({ slug: x.repo || localSlug, num: x.num }));
          if (unwritten) {
            const why = `the label ${REVIEW_OWED_LABEL} could not be set and read back on ${repoTag(unwritten.repo)}${unwritten.num}`;
            recordEnqueue(enqueueOutcomes, localSlug, { num: c.num, repo: c.repo, outcome: 'not-enqueued', kind: 'review-owed-label', reason: why });
            process.stderr.write(`  ⏸ ${repoTag(c.repo)}${c.num} held: ${why} — retried next pass\n`);
            const cc = remaining.find((x) => sameCand(x, c)); if (cc) { cc.decision = 'skip'; cc.reason = why; }
            noteSplit(why);
            for (const x of otherHalves) holdCouple(x, x === carrierToo ? 'carrier' : 'impl', `held with ${repoTag(c.repo)}${c.num} (${why})`);
            continue;
          }
          // Carried on the candidate, which is all the land block below is given.
          if (carrierToo) c.owedCarrier = carrierToo;
          // A direct merge waits for the red team like the queue. Asked inside the land lock, which is given only the candidate.
          c.redTeamHold = (headSha) => directMergeRedTeamGate({ c, halves: otherHalves, headSha, localSlug, enqueues: mergeStrategy.enqueues, env });
          const preread = fetchPrComments(c.repo, c.num);
          if (c.hasManifest) {
            const posted = postDrainReasonComment(c.repo, c.num, 'land', LAND_REASON, auditLineFor(c), preread.comments);
            if (posted && !AS_JSON) process.stderr.write(`  💬 ${repoTag(c.repo)}${c.num} acted-on manifest values stamped on PR before merge\n`);
          }
          // #3308 — ANNOUNCE A SKIPPED OR DEGRADED REVIEW, on the PR, BEFORE the merge, so the record survives
          // on the merged PR. This runs for every landing candidate — manifest-carrying or not — because the
          // 22.5%-no-verdict population is exactly the orphan/impl PRs the manifest-gated land stamp skips.
          //
          // GATED ON A SUCCESSFUL READ (`preread.read`). A `gh` miss returns `[]`, and an empty list is
          // indistinguishable from "no review was ever recorded" — announcing `no-recorded-review` off a failed
          // fetch would be the exact error this item exists to prevent, pointed the other way: asserting an
          // absence from an unknown. A failed read says so in the log and posts nothing.
          //
          // NOT NOISY: `reviewCoverageGaps` returns [] for a normally-reviewed PR, so a clean PR is
          // byte-identical to before this item; and `postDrainReasonComment` dedupes on the rendered text, so a
          // `--watch` loop that re-lands nothing re-posts nothing. It cannot affect the merge either — the post
          // swallows every `gh` error internally and returns a bool.
          //
          // #3383 — the same shared step also retargets any OPEN PR stacked on THIS branch BEFORE the merge or
          // enqueue below (see `announceAndRetargetBeforeLand`); the green-event pre-stage shortcut calls it too.
          announceAndRetargetBeforeLand(c, { preread, defaultBranch: defaultBranchOf(c.repo) || 'main' });
          // #2412 Gap 2 — the before-land trace: the exact head SHA about to land, plus the merging
          // caller/session. Read fresh (not reused from earlier in the pass) so the SHA names the commit
          // actually about to merge. #xngv3vn — the WRITE is deferred until the merge is CONFIRMED
          // (`postMergeTrace()`, called only from a success path below): this used to post the comment
          // right here, UNCONDITIONALLY, before the merge write even ran — so a PR whose merge attempt then
          // failed (a real conflict, `gh pr merge` refusing) permanently carried a false "landed head ... —
          // merged by drain" claim while the PR sat OPEN. Confirmed live on web-everything/web-everything#2596,
          // 2026-09-24: the trace posted at 23:53Z while the PR stayed OPEN/CONFLICTING. The READ stays eager
          // (it still names the exact commit this pass is about to attempt); only the write moved.
          // xvzc4v4 advisory fix — the SHA is the one revalidation just pinned (fresh `headRefOid` == the head the
          // pass-start decision judged), not a second best-effort read that could miss or see a newer head.
          const traceHeadSha = revalidated.headSha;
          postMergeTrace = makeMergeTrace(traceHeadSha, preread.comments);
          // #2290 — the drain is the SOLE writer to main: the one `gh pr merge` now routes through the shared
          // gate (caller 'drain' — the only caller the gate permits). Behaviour is identical to the prior
          // inline call (`gh pr merge <n> [--repo …] --merge --delete-branch`, throw on a non-zero gh exit).
          // xvzc4v4 — `matchHeadCommit: traceHeadSha` (the head revalidation pinned to the pass-start decision)
          // is threaded through so `gh` itself refuses the merge if the PR's head moved again in the window
          // between that fresh read and this exact call (bug 1 of the merge-safety review). It is never null
          // here: revalidation refuses to return `'merge'` without a pinned head, so the flag is never dropped.
          // #2683 — the write is now SERIALIZED by the serial-writer mutex (drain-lock, shared with the numbering
          // section) and GUARDED by a per-PR idempotency re-check. The mutex is the ONLY lock a `--only` fast drain
          // shares with a concurrent resident-daemon sweep (the fast drain bypasses the whole-process lease), so
          // it is what serializes the actual merge write, not just NNN allocation. Inside the lock, the re-check
          // makes a PR another lander already merged a safe no-op — never a double `gh pr merge`.
          if (shouldPrepareBranchBeforeEnqueue({ required: branchPreparationRequired(c), enqueues: mergeStrategy.enqueues(c.repo) })) {
            const prepared = prepareBranchBeforeEnqueue({ c, traceHeadSha, shadow: resolveCardNumbering().value.shadow, isLocal: isLocalRepo(c.repo), isOpen: (repo, num) => openReservationPr(openPrContext, repo, num) });
            if (!finishBranchPreparation(prepared, { c, revalidationAborted, needsAcceptanceRestamp, restampAcceptance })) { recordEnqueue(enqueueOutcomes, localSlug, { num: c.num, repo: c.repo, outcome: 'not-enqueued', kind: 'branch-preparation', reason: revalidationAborted.at(-1)?.reason || prepared.reason || prepared.detail || 'branch preparation refused' }); const cc = remaining.find((x) => sameCand(x, c)); if (cc) cc.decision = 'skip'; continue; }
          }
          const landLock = withLandWriteLock(() => {
            if (isPrAlreadyMerged(c.repo, c.num)) return { skipped: 'already-merged' };
            // xym8nt4 — re-check group ownership under the mutex: a group may have claimed this PR since the pre-pass hold.
            const groupHeld = cardGrouping.holdFor(c);
            if (groupHeld) return { skipped: 'card-group-hold', reason: groupHeld.reason };
            // A direct merge is judged once more for an owed review; a WE carrier with its impl half, so a couple is held whole.
            for (const x of mergeStrategy.enqueues(c.repo) ? [] : [c, c.owedCarrier]) {
              if (x?.reviewOwedAfterMerge !== true || mergeStrategy.enqueues(x.repo)) continue;
              const again = revalidateOwedReview({ ...x.reviewOwedFacts,
                headSha: x === c ? traceHeadSha : x.listedHeadSha || x.headSha,
                allowPendingReview: (escalationRelief.prs || []).includes(Number(x.num)) || (!!escalationRelief.passWide && !!label),
                read: () => readRequestFacts({ slug: x.repo || localSlug, num: x.num, gh: (args) => JSON.parse(readGh(args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })) }) });
              if (!again.ok) return { skipped: 'owed-review-recheck', reason: `${repoTag(x.repo)}${x.num}: ${again.reason}` };
            }
            const redTeam = c.redTeamHold?.(traceHeadSha);
            if (redTeam) return redTeam;
            if (mergeStrategy.enqueues(c.repo)) return enqueueWithSameHeadGuard(c, traceHeadSha, { comments: preread.read ? preread.comments : null }, approvedHeadHold, undefined, mqFailureRoutes); // xtpxusq — never the merge API; throws on failure
            // x2e120n — the actual `gh pr merge` round-trip, timed on its own (a sub-component of the wider
            // "mergeCascade" step below, which also covers the pre-merge stamps/retarget for every candidate).
            __t.time('mergeCall', () => mergePr({ pr: c.num, repo: c.repo, method: 'merge', matchHeadCommit: traceHeadSha, caller: 'drain', ownerRepo: c.repo ?? localSlug, env }));
            return { merged: true };
          }, (mergeStrategy.enqueues(c.repo) || cardGrouping.mayHold()) ? { runUnlockedOnContention: false } : {}); // xtpxusq — the enqueue's state write must never run unserialized; xym8nt4 — nor may a direct merge's group re-check (a group claim holds this lock); a refused lock retries next pass
          if (landLock.ran === false) { recordEnqueue(enqueueOutcomes, localSlug, { num: c.num, repo: c.repo, outcome: 'not-enqueued', kind: 'merge-lock-held', reason: `merge-write mutex held by ${landLock.heldBy || '?'}` }); if (!AS_JSON) process.stderr.write(`  ⚠ ${repoTag(c.repo)}${c.num} enqueue skipped: merge-write mutex held by ${landLock.heldBy || '?'} — retried next pass\n`); const cc = remaining.find((x) => sameCand(x, c)); if (cc) cc.decision = 'skip'; continue; }
          if (landLock.result?.skipped === 'card-group-hold') {
            recordEnqueue(enqueueOutcomes, localSlug, { num: c.num, repo: c.repo, outcome: 'not-enqueued', kind: 'card-group-hold', reason: landLock.result.reason });
            if (!AS_JSON) process.stderr.write(`  ⏸ ${repoTag(c.repo)}${c.num} not landed: ${landLock.result.reason} — claimed by a card group after the pass-start check (xym8nt4)\n`);
            c.decision = 'skip'; c.reason = landLock.result.reason;
            const cc = remaining.find((x) => sameCand(x, c)); if (cc) { cc.decision = 'skip'; cc.reason = landLock.result.reason; }
            continue;
          }
          if (['owed-review-recheck', 'red-team-pending'].includes(landLock.result?.skipped)) {
            const why = landLock.result.reason;
            recordEnqueue(enqueueOutcomes, localSlug, { num: c.num, repo: c.repo, outcome: 'not-enqueued', kind: landLock.result.skipped === 'red-team-pending' ? 'red-team-pending' : 'owed-review-recheck', reason: why });
            process.stderr.write(`  ⏸ ${repoTag(c.repo)}${c.num} held: ${why} — retried next pass\n`);
            const cc = remaining.find((x) => sameCand(x, c)); if (cc) { cc.decision = 'skip'; cc.reason = why; }
            noteSplit(why);
            if (carrierToo) holdCouple(carrierToo, 'carrier', `its impl half ${repoTag(c.repo)}${c.num} was held with it (${why})`);
            continue;
          }
          if (landLock.contended && !AS_JSON) process.stderr.write(`  ⚠ merge-write mutex not acquired (held by ${landLock.heldBy || '?'}) — merged under the per-PR idempotency guard instead (#2683)\n`);
          if (landLock.result && landLock.result.skipped === 'already-merged') {
            // xvzc4v4 (merge-safety review, bug 2) — THIS BRANCH USED TO withhold the PR from `merged` on the
            // theory that "whoever actually ran `gh pr merge` owns the post-land numbering/regen". That holds
            // only for a genuine RACE against another drain PROCESS this same instant — one that will itself
            // reach this same code in ITS OWN pass and number/resolve/regen it. It does NOT hold for the two
            // failure modes that land on this exact branch just as often: (a) our OWN merge attempt above
            // already landed the PR server-side but the underlying `gh` call never got a chance to throw here in
            // the first place — this is the PRE-check, so this branch actually also covers a plain out-of-band
            // merge (a GitHub-UI merge, or any process outside this pipeline) discovered before we ever tried;
            // there is no "other lander" coming for either. Withholding was a PERMANENT skip, not a deferral —
            // once a PR is merged it drops off every future pass's OPEN-PR listing, so this was the only chance
            // it would ever get its JIT number / resolve-on-land / derived regen (`landedLocal` below gates on
            // `merged`, not on `landedThisPass`). Fixed by recording it into `merged` unconditionally: the
            // numbering/resolve/regen steps downstream are themselves idempotent (they act on whatever is still
            // PENDING — nothing, if a genuine concurrent lander already did it), so running them again here is a
            // safe no-op in the true-race case and the ONLY chance to run them at all otherwise. "Exactly once"
            // is delivered by that idempotency, not by this branch trying to guess which case it is in.
            recordAlreadyMerged(); // #xngv3vn — confirmed merged (just not by this call) → merged + trace
            if (!AS_JSON) process.stderr.write(`  ✓ ${repoTag(c.repo)}${c.num} already merged (by us, a concurrent lander, or out-of-band, e.g. the GitHub UI) — running its numbering/resolve/regen follow-up now, idempotently (xvzc4v4)\n`);
            continue;
          }
          if (landLock.result?.enqueued === true) {
            recordEnqueue(enqueueOutcomes, localSlug, { num: c.num, repo: c.repo, outcome: 'enqueued', already: !!landLock.result.already });
            await recordLandedLedgerFacts(c, traceHeadSha); // PR #5195 — only a confirmed enqueue writes the clearing facts
            // The queue merges later and this pass may not see it: write the owed review down now.
            if (c.reviewOwedAfterMerge) postMergeQueuedReviewNote(c, traceHeadSha);
            try { asyncShadow?.recordActual({ repo: c.repo || localSlug, num: c.num, headSha: traceHeadSha }); } catch { /* timing only */ }
          }
          // Refused at the call itself: no record, no failure, no skip mark.
          if (landLock.result?.kind === 'merge-owner') { mergeOwnerRefused.add(ownerKey(c)); noteSplit(landLock.result.reason); continue; }
          if (landLock.result?.enqueued === false) {
            recordEnqueue(enqueueOutcomes, localSlug, { num: c.num, repo: c.repo, outcome: 'not-enqueued', kind: landLock.result.kind || 'batching-deferred', reason: landLock.result.reason, cause: landLock.result.cause, headSha: traceHeadSha, healthSmell: !!landLock.result.healthSmell });
            if (!AS_JSON) process.stderr.write(`  ⚠ ${repoTag(c.repo)}${c.num} not enqueued: ${landLock.result.kind || 'batching-deferred'}: ${landLock.result.reason || 'admission deferred'} — retried next pass\n`);
          }
          if (mergeStrategy.enqueues(c.repo)) { const cc = remaining.find((x) => sameCand(x, c)); if (cc) cc.decision = 'skip'; continue; } // xtpxusq — queued, not merged: keeps blocking dependents until GitHub merges it
          merged.push({ num: c.num, repo: c.repo, headSha: c.headSha ?? null }); progressed = true;
          clearLandedStuckUnknown(c);
          await recordLandedLedgerFacts(c, traceHeadSha); // PR #5195 — only a confirmed merge writes the clearing facts
          remaining = remaining.filter((x) => !sameCand(x, c)); // merged → item leaves the open set (frees dependents)
          postMergeTrace(); // #xngv3vn — the merge write above is CONFIRMED to have succeeded; safe to claim "landed" now
          // #2393 — a WE-carrier merge (the PR carrying its OWN manifest = the resolve carrier + where `bornAs`
          // is stamped) PROVES the couple landed this run: record its item so a descendant that stackParents on
          // it becomes ready next pass. Keyed on `hasManifest` (NOT an inherited impl PR) so a green impl PR of
          // an otherwise-broken couple never counts the couple "landed" — that alignment with `bornAs` is what
          // keeps the stowaway guard honest.
          for (const id of landedIdsForCandidate(c, { isLocalRepo, openPrNums: otherOpenPrNums(c.repo, c.num) })) landedThisPass.add(id);
          if (!AS_JSON) process.stderr.write(`  ✓ merged ${repoTag(c.repo)}${c.num}${c.item ? ` (#${c.item})` : ''}\n`);
        } catch (e) {
          if (e.mergeOwnerHeld) { mergeOwnerRefused.add(ownerKey(c)); noteSplit(e.message); continue; } // nothing was sent: not a failed merge
          const detail = ghListErrText(e);
          if (e.enqueueFailure) { recordEnqueue(enqueueOutcomes, localSlug, { num: c.num, repo: c.repo, outcome: 'not-enqueued', ...e.enqueueFailure }); }
          // #2683 — CONTENDED-FALLBACK idempotency recovery. If the merge write raced past the mutex (the
          // never-hang fallback ran `fn` un-locked) and LOST to a concurrent lander, `gh pr merge` throws here on
          // an already-merged PR. Re-probe: if it is now MERGED, this is the SAME safe idempotent no-op as the
          // in-lock pre-check — record it as landed for the ordering bookkeeping instead of a spurious
          // `failedMerges` (the other lander owns the post-land numbering/regen). Only a merge failure on a PR
          // that is genuinely still open is a real fault below.
          if (isPrAlreadyMerged(c.repo, c.num)) {
            // xvzc4v4 (merge-safety review, bug 2) — this is the EXACT case the review named: `gh pr merge`
            // above THREW (the branch it's in is the `catch`), but the PR is confirmed MERGED on GitHub anyway —
            // a local branch-delete failure or a network drop AFTER the merge response landed, not a race
            // against a concurrent lander. There is no "other lander" that owns the follow-up here; WE are the
            // one who merged it. As with the pre-check branch above, record it into `merged` so the numbering/
            // resolve-on-land/derived-regen this pass runs for it — those steps are idempotent, so this is a
            // safe no-op in the genuine-race case too and the ONLY chance to run them at all in this one.
            recordAlreadyMerged(); // #xngv3vn — confirmed merged despite the throw → merged + trace
            if (!AS_JSON) process.stderr.write(`  ✓ ${repoTag(c.repo)}${c.num} confirmed merged despite the gh error above (local branch-delete/network failure, or a concurrent lander) — running its numbering/resolve/regen follow-up now, idempotently (xvzc4v4)\n`);
            continue;
          }
          // The call ended without a clear answer and may have arrived: not a failed merge, and listed by itself. It
          // is not made again in this pass; the next one reads GitHub before anything else.
          if (e?.endedAtLimit) {
            const why = 'the merge call ended with no clear answer; GitHub is read again at the next pass';
            unansweredMerges.push({ num: c.num, repo: c.repo, reason: why, headSha: c.headSha ?? null });
            const cc = remaining.find((x) => sameCand(x, c)); if (cc) cc.decision = 'skip';
            noteSplit(why);
            process.stderr.write(`  ⚠ ${repoTag(c.repo)}${c.num} ${why}\n`);
            continue;
          }
          // Defer required-workflows recovery until the live cascade finishes.
          if (e?.code && e.code === REQUIRED_WORKFLOWS_UNSATISFIED) {
            c.decision = 'skip'; const cc = remaining.find((x) => sameCand(x, c)); if (cc) cc.decision = 'skip';
            requiredWorkflowsRefusals.push({ c, headSha: e.headSha || c.headSha, detail });
            continue;
          }
          // #xngv3vn — a REAL merge failure (not the idempotent-already-merged case just above): the trace
          // built earlier is NEVER posted here — `postMergeTrace` is simply not called on this path — so this
          // PR never carries a "landed head ... — merged by drain" claim it did not earn. The failure is
          // still fully reported: `failedMerges` below drives both the per-pass stderr line and the sweep's
          // own JSON `failed` array (exit 2 only when nothing landed), which is what a false-positive trace
          // comment used to silently paper over (confirmed live on web-everything/web-everything#2596, 2026-09-24).
          const cc = remaining.find((x) => sameCand(x, c)); if (cc) cc.decision = 'skip'; // stays blocking its dependents; not retried this pass
          noteSplit(`merge failed: ${detail}`);
          // #2198 — a PR we JUST rebuilt (rebase-drop) has a new head, so CI (`test`) is re-running; an immediate
          // merge is EXPECTED to bounce on pending checks. That is not a hard failure — the watch re-sweeps and
          // lands it the next pass once green. Only a merge failure on a PR we did NOT just touch is a real fault.
          if (c.rebaseDrop === 'rebased') {
            pendingRebased.push(c.num);
            if (!AS_JSON) process.stderr.write(`  ↻ ${repoTag(c.repo)}${c.num} rebuilt onto main — awaiting re-run of checks; will land on a later pass\n`);
          } else {
            failedMerges.push({ num: c.num, repo: c.repo, detail, headSha: c.headSha ?? null });
            if (!AS_JSON) process.stderr.write(`  ✗ ${repoTag(c.repo)}${c.num} merge failed: ${detail}\n`);
          }
        }
      }
        },
      });
      // Only outcomes recorded this iteration may grant pass-local relief. Held
      // candidates are already skip, so each key is learned at most once (at most 2N iterations).
      for (const outcome of enqueueOutcomes.slice(outcomesAtIterationStart)) {
        const key = confirmedHeldTargetKey(outcome, localSlug);
        if (key) overlapHeldTargets.add(key);
      }
      if (!progressed && overlapHeldTargets.size === sizeAtIterationStart) break; // no new relief; dependents stay deferred
    }
    // required-workflows refusal (ruleset 24930207): one refresh, then await fresh workflow runs.
    if (requiredWorkflowsRefusals.length) {
      const requiredWorkflowsRefresh = resolveRefreshOnUnsatisfiedWorkflows();
      if (!AS_JSON) process.stderr.write(`  merge-queue: refreshOnUnsatisfiedWorkflows=${requiredWorkflowsRefresh.value} (${requiredWorkflowsRefresh.source})${requiredWorkflowsRefresh.invalid.length ? ` · ignored invalid: ${requiredWorkflowsRefresh.invalid.join('; ')}` : ''}\n`);
      for (const { c, headSha, detail } of requiredWorkflowsRefusals) {
        const cloneDir = isLocalRepo(c.repo) ? process.cwd() : siblingCloneDir(c.repo);
        const recovery = await handleRequiredWorkflowsRefusal({ c: { ...c, repo: c.repo || localSlug }, key: `${c.repo || localSlug || 'cwd'}#${c.num}`, headSha,
          setting: requiredWorkflowsRefresh, cloneDir, cwd: isLocalRepo(c.repo) ? undefined : cloneDir, tag: repoTag(c.repo),
          refreshStalePr: options => refreshApprovedHead(c, options), needsAcceptanceRestamp, restampAcceptance, warn: (line) => { if (!AS_JSON) process.stderr.write(`${line}\n`); } });
        if (recovery.handled) {
          revalidationAborted.push({ num: c.num, repo: c.repo, reason: recovery.reason });
          if (!AS_JSON) process.stderr.write(`${recovery.line}\n`);
        } else {
          failedMerges.push({ num: c.num, repo: c.repo, detail, headSha: c.headSha ?? null });
          if (!AS_JSON) process.stderr.write(`  ✗ ${repoTag(c.repo)}${c.num} merge failed: ${detail}\n`);
        }
      }
    }
    if (deferred.length && !AS_JSON) process.stderr.write(`  · ${deferred.length} deferred (blockedBy an unlanded PR): ${deferred.map((d) => `#${d.num}→[${d.waitOn.join(',')}]`).join(', ')}\n`);
    if (staleLandedOpenItems.length && !AS_JSON) process.stderr.write(`  ⓘ stale-PR note (#999/xq985wu F2): ${nameStaleHolders(staleLandedOpenItems)} — proven landed but still named by an open PR (edge cleared; the open PR is stale/abandoned/impl-half)\n`);
    __t.add('mergeCascade', __t.mark() - __mergeCascadeT0);
  }
  if (queueEnqueueMode) {
    const staleMergeGateRefresh = resolveRefreshOnStaleMergeGate();
    if (!AS_JSON) process.stderr.write(`  merge-queue: refreshOnStaleMergeGate=${staleMergeGateRefresh.value} (${staleMergeGateRefresh.source})${staleMergeGateRefresh.invalid.length ? ` · ignored invalid: ${staleMergeGateRefresh.invalid.join('; ')}` : ''}\n`);
    for (const c of skipped) {
      const pr = (prsByRepo.get(c.repo) || []).find(p => p.number === c.num);
      const cloneDir = isLocalRepo(c.repo) ? process.cwd() : siblingCloneDir(c.repo);
      const recovery = await handleStaleMergeGate({ c: { ...c, repo: c.repo || localSlug }, pr,
        requiredChecks: queueRequiredChecksOf(c.repo), classifyPr,
        classifyOptions: { requiredCheck: REQUIRED, defaultBranch: defaultBranchOf(c.repo),
          allowPendingReview: (escalationRelief.prs || []).includes(Number(c.num)) || (escalationRelief.passWide && !!label) },
        setting: staleMergeGateRefresh, dryRun: DRY_RUN, cloneDir, cwd: isLocalRepo(c.repo) ? undefined : cloneDir,
        tag: repoTag(c.repo), readAcceptance: readDrainAcceptance,
        refreshStalePr: options => refreshApprovedHead(c, options), needsAcceptanceRestamp, restampAcceptance,
        warn: line => { if (!AS_JSON) process.stderr.write(`${line}\n`); } });
      if (recovery.handled) {
        revalidationAborted.push({ num: c.num, repo: c.repo, reason: recovery.reason });
        if (!AS_JSON) process.stderr.write(`${recovery.line}\n`);
      } else if (recovery.reason) c.reason += `; ${recovery.reason}`;
    }
  }
  const queueFollowUps = mergeStrategy.collectQueueMerged({ merged, landedThisPass, landedIdsFor: (p) => landedIdsForCandidate(p, { isLocalRepo, openPrNums: otherOpenPrNums(p.repo, p.num) }) }); // xtpxusq — GitHub-merged PRs get the post-land follow-up once

  // Sync the LOCAL main checkout to the just-advanced origin/main (a merged PR moved origin, not local) — local
  // main is KEPT UP TO DATE after each merge (user request 2026-07-03). `--autostash` is what makes this
  // reliable: under #2183 local main never diverges (edits land via PR, not direct commits), so the sync is a
  // pure fast-forward — but the working tree is almost always dirty (session-state like `claims.json`, mid-edit
  // docs), and a bare `pull --ff-only` aborts the ff the moment ANY incoming file is also locally-modified.
  // `--autostash` sets the dirty edits aside, fast-forwards, then reapplies them — so main advances AND local
  // edits are preserved. Still ff-only (never rebases/force — a genuine divergence aborts and is reported). The
  // rare case where a reapplied edit overlaps an incoming change surfaces a normal stash-pop conflict for the
  // human, rather than silently leaving main behind. Only when something actually merged. #2257 — the local
  // pull only makes sense for the LOCAL clone's repo, so it fires only when a LOCAL-repo PR merged (a remote-
  // repo merge advanced that repo's origin, which this clone doesn't track).
  // x2e120n — "postMergeSync": local-checkout pull + the detached-cwd resync + the operator's primary-checkout
  // ff-sync below, all pure git housekeeping after a land, none of it per-PR (all three run at most once a pass).
  // x4y74wj — the follow-up point. With `drainFollowupJob` on (we:scripts/settings/drain-followup-job.json) a
  // pass that landed a local PR records ONE detached `drain-followup` job (numbering, resolve-on-land, push,
  // derived regen, primary ff-sync) and skips all of that below; `handedOff:false` keeps today's inline path.
  const localWriteRefusal = assertCapability(localSlug, 'review');
  if (localWriteRefusal && !AS_JSON) process.stderr.write(`  ${localWriteRefusal.why}; local land follow-up writes held for operator\n`);
  const followup = await handOffDrainFollowup({
    landed: !DRY_RUN && !localWriteRefusal && merged.some((m) => isLocalRepo(m.repo)), dryRun: DRY_RUN || !!localWriteRefusal, log: (m) => process.stderr.write(`  ${m}\n`),
    buildInput: () => buildFollowupInput({ numberingOnBranch, landedLocal: true, merged, landedItems: [...landedThisPass], openHeadRefs: liveOpenHeadRefs({ verdicts, merged, prsByRepo: openPrContext.prsByRepo }).openHeadRefs, primary: resolvePrimaryPath(process.cwd(), { flag: flags.primary, env: env.WE_PRIMARY }), passCwd: process.cwd(), primaryHinted: !!((typeof flags.primary === 'string' && flags.primary.trim()) || (typeof env.WE_PRIMARY === 'string' && env.WE_PRIMARY.trim())), carriers: verdicts.filter((v) => v && v.hasManifest && v.item != null).map((v) => ({ item: v.item, repo: v.repo || null, isWe: isLocalRepo(v.repo), headRef: v.headRef, manifestRefs: v.manifestRefs })) }),
  });
  if (followup.handedOff) process.stderr.write(`merge-ai-prs · follow-up handed to job ${followup.job?.id} (${followup.job?.status}) — numbering/resolve/push/derived regen/primary sync run detached (x4y74wj)\n`);
  const __postMergeSyncT0 = __t.mark();
  let localSynced = false;
  const landedLocalAny = !DRY_RUN && !localWriteRefusal && merged.some((m) => isLocalRepo(m.repo));
  const landedLocal = landedLocalAny && !followup.handedOff;
  // The pass's OWN checkout is refreshed inline even when the job takes the rest (cheap, and the duplicate-id
  // tripwire below reads this tree): the job only syncs a separate `primary`, so skipping this left a
  // single-checkout run (no --primary) permanently behind and the tripwire scanning a pre-land backlog.
  if (landedLocalAny) {
    try { readGit(['pull', '--ff-only', '--autostash'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }); localSynced = true; }
    catch { localSynced = false; }
    if (!AS_JSON) process.stderr.write(localSynced ? `  ✓ local main fast-forwarded to origin (autostash preserved local edits)\n` : `  · local main NOT fast-forwarded (diverged, or a reapplied local edit conflicts) — reconcile by hand\n`);
  }

  // #2348/#2419 — a LANE CLONE's `/pr` fast drain runs THIS process with a DETACHED HEAD (the #2183 clone
  // model), or occasionally ATTACHED to a STALE `lane/*` branch (#2419 — a leftover from an earlier
  // rebase-drop/manual checkout), so the branch-pull above always errors there and left the JIT-numbering +
  // derived-regen steps below operating on a stale, lineage-disconnected tree (see `resyncDetachedCwdForLand`'s
  // doc for the full story — this is how #2347/#2418 stranded a hash on main). Best-effort, non-fatal — a
  // skip/failure is reported and the numbering/regen steps below simply see whatever tree cwd already has
  // (their existing best-effort contract, unchanged).
  const detachedResync = resyncDetachedCwdForLand({ exec: execFileSync, landedLocal: landedLocalAny, localSynced });
  if (detachedResync.resynced) {
    localSynced = true;
    if (!AS_JSON) process.stderr.write(`  ✓ cwd resynced to origin/main for JIT numbering + derived regen (#2348/#2419)\n`);
  } else if (detachedResync.skipped === 'exec-failed' && !AS_JSON) {
    process.stderr.write(`  ⚠ could not resync cwd to origin/main (${detachedResync.detail}) — JIT numbering/derived regen below may see a stale tree\n`);
  } else if (detachedResync.skipped === 'dirty' && !AS_JSON) {
    process.stderr.write(`  ⚠ cwd has TRACKED local changes — skipped the resync (won't reset a dirty tree); JIT numbering/derived regen below may see a stale tree\n`);
  } else if (detachedResync.skipped === 'unpublished-commits' && !AS_JSON) {
    process.stderr.write(`  ⚠ cwd's HEAD carries commit(s) not yet on origin/main — skipped the resync (won't orphan unpushed work); JIT numbering/derived regen below may see a stale tree\n`);
  }

  // #2284 residual (2) / #xwokc1n — the pull above ff-syncs the drain's OWN cwd. But when the drain runs from a
  // LANE CLONE (the #2123 isolated-clone rule) rather than the user's primary checkout, that primary (a SEPARATE
  // directory) still drifts behind on every land (observed 75 commits behind origin/main). Locate the primary
  // ROBUSTLY via `resolvePrimaryPath` (`--primary=<path>` → `WE_PRIMARY` → git alternates) so a `--local` clone
  // (which has NO alternates) still syncs it, then `syncPrimaryOnLand` decides + performs the ff-sync (pure,
  // tested). Sync ONLY a DIFFERENT dir, on main, with a TRACKED-clean tree: a pure `git pull --ff-only`, no
  // `--autostash` (the 2026-07-03 strand). Untracked cruft does NOT block; a bad `--primary`/dirty/diverged is
  // left UNTOUCHED and loudly logged; a hint-less unlocatable (cwd IS the primary, already synced) stays quiet.
  let primarySynced = null;
  if (landedLocal) {
    const primary = resolvePrimaryPath(process.cwd(), { flag: flags.primary, env: env.WE_PRIMARY });
    const hinted = (typeof flags.primary === 'string' && flags.primary.trim()) || (typeof env.WE_PRIMARY === 'string' && env.WE_PRIMARY.trim());
    const gitAt = (a) => readGit(a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    const isCwd = (p) => { try { return realpathSync(p) === realpathSync(process.cwd()); } catch { return false; } };
    const r = syncPrimaryOnLand({ exec: gitAt, primary, hinted: !!hinted, isCwd });
    // null = benign no-op (cwd is the primary, or hint-less unlocatable); true = synced; false = actionable skip.
    primarySynced = r.synced ? true : (r.warn ? false : null);
    if (!AS_JSON) {
      if (r.synced) process.stderr.write(`  ✓ user primary checkout fast-forwarded to origin/main\n`);
      else if (r.warn) {
        const why = { 'not-located': `not located (pass --primary=<path> or set WE_PRIMARY)`, 'not-a-repo': `${primary} is not a readable git repo`, 'not-on-main': `${primary} not on main (on ${r.branch})`, 'status-failed': `${primary} git status failed`, dirty: `${primary} has uncommitted TRACKED changes — left UNTOUCHED (no autostash)`, diverged: `${primary} NOT fast-forwarded (diverged)` }[r.reason] || r.reason;
        process.stderr.write(`  · user primary ${why} — skipped primary ff-sync; pull it by hand\n`);
      }
    }
  }
  __t.add('postMergeSync', __t.mark() - __postMergeSyncT0);

  // JIT numbering (#2288) — the drain is the sole serial writer to main, so THIS land path (the /pr fast drain
  // + /merge sweep) is also where a provisional (hash-keyed) item gets its real sequential NNN. After a WE
  // couple lands on cwd's main, number every hash file now present (the couple's own item + any leftover
  // scaffolded in its lane) and push. Runs BEFORE the derived regen so the inventory reflects the final numbers.
  // Shares lane-drain's `numberPendingHashes` (single source, never a fork). Best-effort/non-fatal.
  let numbered = { assigned: [], committed: false };
  // #2899 jury J2 — the resolve-on-land totality report: every id in `landedThisPass` ends in exactly one of
  // these buckets, and every bucket reaches the operator (stderr) AND `--json`. A withheld item that appears in
  // none of them is the silent skip this whole item was filed against.
  let resolveOnLandReport = { resolved: [], alreadyResolved: [], deferred: [], failed: [] };
  if (mergeStrategy.enqueues(null) && !DRY_RUN) numbered = probeQueuedLand(process.cwd());
  const queuedHashOnMain = !!numbered.files?.length;
  if (!localWriteRefusal && queuedHashOnMain && !landedLocal && !DRY_RUN) numbered = repairHashOnMain({ cwd: process.cwd() });
  if (landedLocal && !DRY_RUN) {
    if (queuedHashOnMain) process.stderr.write('  ⚠ FALLBACK: hash card(s) reached main under the merge queue — running the post-land JIT push so main does not stay red\n');
    // #2391 — number+publish is the NUMBERING CRITICAL SECTION (sole-serial-writer, #2288/#2290). Guard it with
    // the TTL-bounded numbering mutex so a concurrent drain/land never mints the same NNN off the same base.
    const numLock = withNumberingLock(() => {
      const n = __t.time('jitNumbering', () => numberPendingHashes(process.cwd(), (numberingOnBranch || queuedHashOnMain) ? { minNext: fallbackMinNext({ cwd: process.cwd() }) } : {}));
      const __resolveOnLandT0 = __t.mark(); // x2e120n — everything from here through the resolve loop below
      // #2899 A5 — RESOLVE-ON-LAND for the LABEL lander. This drain single-sourced lane-drain's NUMBERING but
      // never its RESOLVING, so it assigned the NNN and left `status:` untouched — delivered work kept ranking
      // Tier-A agent-ready and was re-packed into batch after batch (observed on #2880 / #2450, each costing a
      // full claim+lane+investigate cycle to change one frontmatter line). Flip every item whose WE CARRIER
      // merged this pass, via the SAME `resolveLandedItem` lane-drain uses — one home, two callers.
      //
      // Ordering matters and is deliberate: this runs INSIDE the numbering critical section and AFTER
      // `numberPendingHashes`, so a hash-born item is flipped under its freshly-minted `<NNN>` (the id its file
      // now carries), and `publish:false` makes the flip commits ride the SAME push as the numbering commit —
      // so main never shows a numbered-but-unresolved card. `sync:false` because this path already synced and
      // holds an un-pushed numbering commit that a `pull --ff-only` has no business touching.
      //
      // THE GATE (corrected — PR #1012 round-3 review, B5). `landedThisPass` is stamped on the WE-CARRIER merge,
      // and an earlier version of this comment claimed that was sufficient because "WE-last ordering means the
      // carrier merges only after its impl half did". That is FALSE, and running the cascade disproves it: the
      // couple decision is computed once at PLAN time, and the in-cascade `replan` re-runs `planLabelDrain`
      // WITHOUT the couple join — so if the impl's merge throws, its decision flips to `skip` and the carrier
      // still lands. Resolving off the carrier alone would then flip the card on main with the implementation PR
      // still open, and nothing would re-dispatch it: the exact forever-block this item closes, reappearing
      // inside the fix. So the gate now also requires every OTHER lane ref the couple's manifest names to be
      // absent from the pass's OPEN-PR set — positive evidence the whole couple landed. A sibling still open
      // defers the flip to a later pass, the safe direction (an unresolved card costs a re-pack; a wrongly
      // resolved one is a silent forever-block). Best-effort/non-fatal throughout, as numbering is.
      // #2899 jury J4 — key the couple map by ITEM+REPO, not item alone. `landedCarriers` is built from EVERY
      // manifest-bearing verdict, and a non-WE PR can carry a body manifest too, so two verdicts can share one
      // item id. With an item-only key the last writer won, and if that was the IMPL half then `couple.headRef`
      // became the impl's ref — which the gate's `r !== couple.headRef` exemption then treats as "the half that
      // just merged", skipping the very ref that proves the couple is incomplete. The safety check silently
      // disabled itself. The WE carrier is preferred explicitly rather than left to iteration order.
      const landedCarriers = verdicts.filter((v) => v && v.hasManifest && v.item != null)
        .map((v) => ({ item: v.item, repo: v.repo || null, isWe: isLocalRepo(v.repo), headRef: v.headRef, manifestRefs: v.manifestRefs }));
      // `openPrContext` is a PASS-START snapshot, so a sibling that merged during THIS pass is still listed in
      // it. Subtract the refs merged this pass or the gate could never pass for the normal impl-first/WE-last
      // couple — the whole point is to catch a sibling that is STILL open after the cascade finished.
      // #2899 jury J5 — a `merged` entry that matches no verdict is an INTEGRITY failure, not a silent skip: it
      // would leave that ref looking "still open", block its couple, and (pre-J2) drop the item with no trace.
      // Surface it and fail the gate closed for this pass rather than guessing.
      // #3004 — this construction is now the EXPORTED, single-sourced `liveOpenHeadRefs`, shared with the
      // in-cascade `coupleIncomplete` derivation. Both gates ask the same question ("did the whole couple land?")
      // and must never drift on the answer; a second inline copy here is exactly the drift that produced #3004.
      const { openHeadRefs, unmatchedMerges } = liveOpenHeadRefs({ verdicts, merged, prsByRepo: openPrContext.prsByRepo });
      if (unmatchedMerges.length && !AS_JSON) {
        process.stderr.write(`  ⚠ resolve-on-land: ${unmatchedMerges.join(', ')} merged but matched no verdict — cannot prove its couple landed; those items are DEFERRED (#2899)\n`);
      }
      // #2899 jury J2/J3 — TOTALITY. Every id in `landedThisPass` must end in exactly ONE observable bucket:
      // resolved / already-resolved / deferred / failed. The first cut returned only the ids to flip, so a
      // couple withheld by the B5 gate vanished with no log line, no `--json` key and no retry — and the comment
      // claimed it would "defer to a later pass", which is FALSE: `landedThisPass` is only populated when a
      // carrier merges IN that pass, so a later pass never re-lists it. The deferral is correct (never resolve
      // on partial evidence) but it is TERMINAL for this run, so it must be reported — the A4 stranded sweep is
      // the recovery path, and it can only find what was announced. A silent skip inside a fix for silent skips
      // is the one outcome this item cannot ship.
      const plan = planResolveOnLand({ landedItems: landedThisPass, assigned: n.assigned, carriers: landedCarriers, openHeadRefs });
      const resolvedOnLand = [];
      const alreadyResolved = [];
      const failedResolve = [];
      for (const id of plan.resolve) {
        try {
          const flip = resolveLandedItem(process.cwd(), id, { sync: false, publish: false });
          if (flip.flipped) resolvedOnLand.push(id);
          else if (flip.alreadyResolved) alreadyResolved.push(id);
          else failedResolve.push({ id, reason: flip.reason || 'resolve-refused' });
        } catch (e) {
          // Never unwinds a green land — but never silent either (J3).
          failedResolve.push({ id, reason: String((e && e.message) || e).split('\n')[0] });
        }
      }
      if (!AS_JSON && plan.deferred.length) {
        process.stderr.write(`  · resolve-on-land DEFERRED ${plan.deferred.map((d) => `#${d.id} (${d.reason})`).join(', ')} — the couple did not fully land; \`node scripts/backlog-stranded-sweep.mjs\` finds these (#2899)\n`);
      }
      if (!AS_JSON && failedResolve.length) {
        process.stderr.write(`  ⚠ resolve-on-land FAILED ${failedResolve.map((f) => `#${f.id} (${f.reason})`).join(', ')} — the card is NOT resolved on main; resolve it by hand (#2899)\n`);
      }
      resolveOnLandReport = { resolved: resolvedOnLand, alreadyResolved, deferred: plan.deferred, failed: failedResolve };
      __t.add('resolveOnLand', __t.mark() - __resolveOnLandT0);
      // #3379 — extracted + injectable (`pushNumberingOnLand`, mirrors `regenDerivedOnLand`): a failed push
      // now returns a `warning`, always (not just `if (!AS_JSON)`), so a --json caller sees it too.
      const pushResult = __t.time('numberingPush', () => pushNumberingOnLand({ exec: execFileSync, shouldPush: n.committed || resolvedOnLand.length > 0 }));
      if (pushResult.pushed) {
        if (!AS_JSON && n.committed) process.stderr.write(`  ✓ JIT-numbered ${n.assigned.map((a) => `${a.hash}→#${a.nnn}`).join(', ')} + pushed to main (#2288)\n`);
        if (!AS_JSON && resolvedOnLand.length) process.stderr.write(`  ✓ resolved on land ${resolvedOnLand.map((i) => `#${i}`).join(', ')} + pushed to main (#2899/#2748)\n`);
      } else if (pushResult.warning && !AS_JSON) {
        process.stderr.write(`  ⚠ ${pushResult.warning}\n`);
      }
      return { ...n, resolvedOnLand, ...(pushResult.warning ? { warning: pushResult.warning } : {}) };
    });
    numbered = numLock.result;
    if (numLock.contended && !AS_JSON) process.stderr.write(`  ⚠ numbering mutex not acquired (held by ${numLock.heldBy || '?'}) — numbered without it (#2391); the #2318 duplicate-NNN tripwire is the backstop\n`);
  }

  // xvr2o8r — the strict #3916 stranded-item auto-resolve backstop, ONCE PER PASS, unconditionally (never
  // gated on `landedLocal`): unlike the resolve-on-land block just above, which can only ever flip a card whose
  // OWN carrier merged THIS pass, this sweep is the recovery path for a card stranded by an EARLIER heuristic
  // miss or a couple whose resolve was deferred in a prior pass — it has to keep checking even on a pass that
  // itself lands nothing local. Runs under `DRY_RUN` too (apply:false there), so a dry-run's proof output shows
  // exactly what a real pass would resolve, without writing anything. `runStrandedSweepStep` never throws —
  // any failure (an unreadable `backlog/`, `git log` unavailable, a thrown resolve) is logged and this pass
  // continues exactly as if the sweep found nothing.
  const strandedSweep = runStrandedSweepStep({ dryRun: DRY_RUN || !!localWriteRefusal, asJson: AS_JSON, redMainHeld });

  // #2318 — POST-LAND DUPLICATE-NNN TRIPWIRE (LOUD-ONLY, #xsyia6k). JIT numbering (#2288) makes two lanes racing
  // to one birth-NNN structurally rare, but a bug on ANY land path could still put two files at one numeric id on
  // main — exactly the #2316 double-land, where two individually-green PRs both passed `ids must be unique` against
  // a main that did not YET hold #2316, both landed in one pass, and the duplicate sat SILENTLY on main and turned
  // every open PR's required `test` check red globally (root cause: the pre-merge `healNnnCollision` only heals a
  // NOT-yet-landable/red PR, so two green siblings slip past it).
  //
  // This tripwire's charter is impossible-or-LOUD: DETECT the duplicate and surface it, NOT auto-fix it. It does
  // NOT run the renumber heal here, deliberately (#xsyia6k). A post-land heal that yields one of the two colliding
  // files rewrites `#NNN`/`blockedBy` refs corpus-wide, and — with no `--onto-ref` to scope it (the healer's #2316
  // edge-clobber guard reads `ontoSet`, which is empty post-land) — that sweep can clobber a SURVIVING main item's
  // legitimate edge (the exact #2314 corruption). Passing `--onto-ref=main` can't rescue it either: both colliding
  // files then count as published, so `planRenumber` yields nothing and the heal is a no-op. So we detect → exit 3
  // → a human runs the guarded `backlog-renumber-collisions.mjs` (with the right onto-ref) by hand. Given how rare
  // a post-land dup now is, trading a silent dup for a possible silent edge-clobber is the wrong bargain.
  //
  // Runs on EVERY non-dry pass (not only one that landed a local couple) so a duplicate lingering on main from a
  // prior failed land is caught too — the detect is a cheap fs read, so a standing invariant is strictly stronger.
  let duplicateIdsOnMain = [];
  if (!DRY_RUN) {
    // Refused checkout sync leaves freshness unknown; never certify the stale local backlog.
    duplicateIdsOnMain = localWriteRefusal ? null
      : __t.time('duplicateCheck', () => findDuplicateIds(join(process.cwd(), 'backlog')));
    if (duplicateIdsOnMain === null && !AS_JSON) process.stderr.write(`  ⚠ duplicate-ID tripwire UNKNOWN — checkout sync refused; operator must sync main and rerun the drain\n`);
    if (duplicateIdsOnMain?.length && !AS_JSON) {
      process.stderr.write(`\n  ✗✗ TRIPWIRE (#2318): duplicate id(s) on main — ${summarizeDuplicates(duplicateIdsOnMain)}. The merge queue stays RED (exit 3) until this is resolved by hand: run \`node scripts/backlog-renumber-collisions.mjs --onto-ref=<pre-dup main sha>\` on main. NOT auto-healed (an unguarded sweep can clobber a surviving edge, #2314); NOT left silent.\n\n`);
    }
  }

  // #2290 — the drain is the sole writer to main, so the WE derived-artifact regen (#2182/#2173) moves INTO the
  // drain: after a pass that landed ≥1 WE (local) couple, reproduce the artifacts ONCE and, if changed, commit +
  // push them to main as the drain (pr-land can no longer do this — it does not merge). Best-effort/non-fatal.
  let derived = { ran: false, done: [], failed: [], committed: false, pushed: false };
  if (landedLocal) {
    if (!AS_JSON) process.stderr.write(`  ↻ regenerating WE derived artifacts once (${DERIVED_REGEN.map((c) => c.join(' ')).join(', ')})…\n`);
    derived = __t.time('derivedRegen', () => regenDerivedOnLand({ exec: execFileSync, cwd: process.cwd(), landed: true, dryRun: DRY_RUN }));
    if (!AS_JSON) {
      if (derived.committed) process.stderr.write(`  ✓ derived artifacts regenerated + pushed to main (${derived.done.join(', ')})\n`);
      else if (derived.ran && !derived.warning) process.stderr.write(`  · derived regen: no change (inputs unchanged)\n`);
      if (derived.warning) process.stderr.write(`  ⚠ ${derived.warning}\n`);
    }
  }

  // xtpxusq — retire the queue-merged PRs' follow-ups only now that numbering, resolve-on-land and derived regen are
  // done AND none of them reported a failure; otherwise they stay pending and the next pass reruns them (idempotent).
  // Capability refusal skips that work, so it must also keep the follow-ups pending for the operator.
  const queueFollowUpsClean = !localWriteRefusal && (!landedLocal || localSynced) && !numbered?.warning &&!(resolveOnLandReport.failed || []).length && !derived.warning && !(derived.failed || []).length;
  mergeStrategy.confirmQueueFollowUps(queueFollowUps, { complete: queueFollowUpsClean });

  // #2222 — a healed tip is a PENDING rebuild (CI re-running on the renumbered tree), so it counts as progress
  // for the watch's idle accounting exactly like a rebase-drop rebuild — it lands on a later pass.
  const pendingAll = [...pendingRebased, ...healed];
  // x2e120n — "why so slow": this pass's per-step timing breakdown. `total` is the REAL measured wall time of
  // the whole `sweepOnce()` call (never just the sum of the labelled steps below — flag parsing, the drain
  // lease, and anything else this pass touched outside a labelled step is real time too, and the line must
  // never imply more coverage than it has). Rides `result.timings` (so a `--json` caller — the resident daemon
  // included — gets it on stdout); persisting it into `we:.drain-daemon/history.jsonl` itself is a SEPARATE,
  // plateau-app-side passthrough change (see this PR's own body for why it isn't bundled here).
  // #gh-graphql-budget — this pass's own writes (merges, label flips, parks) go straight to `gh`, not through the
  // throttle that marks the shared open-PR snapshot dirty on a write — so mark it here, once, when anything moved.
  if (merged.length || reconciledLabels.length || parked.length) for (const r of REPOS) markPrSnapshotDirty({ repo: r || localSlug });
  const passTotalMs = Date.now() - __passStart;
  const timingSteps = __t.snapshot();
  const timings = { ...timingSteps, total: passTotalMs };
  // UNCONDITIONAL (never gated on `!AS_JSON` like every other progress line above): the resident daemon always
  // runs with `--json`, and its child's stderr is the ONLY channel that reaches `we:.drain-daemon/daemon.log` —
  // gating this the way every other line here is gated would make the summary invisible on the one caller that
  // most needs it. One line per `sweepOnce()` call (so a `--watch` pass logs one per interval, same as today's
  // per-pass log cadence). `timingSteps` (never `timings`, which already carries its OWN `total` key) is what
  // goes to the formatter — it computes+appends the trailing `total=` itself; passing `timings` here would
  // print `total=` twice (once as an ordinary step, once as the formatter's own).
  // #5444 — SHADOW ONLY: the pure ledger gate beside the label gate for every considered PR, journaled as one run
  // record. Never throws, never mutates a verdict; it runs after every merge decision of this pass is final.
  summarizeAsyncShadow(enqueueOutcomes, toMerge);
  const ledgerShadow = await runLedgerShadow({ verdicts, localSlug, dryRun: DRY_RUN });
  process.stderr.write(`${formatShadowLine(ledgerShadow)}\n`);
  await mqFailureRoutes.complete();
  const skipReasons = buildSkipReasons({ verdicts, merged, failedMerges, unansweredMerges, revalidationAborted, pendingRebased, coupleHeld, deferred, parked, enqueueOutcomes });
  process.stderr.write(`merge-ai-prs · pass timings: ${formatTimingsSummary(timingSteps, { total: passTotalMs, order: PASS_STEP_ORDER })} (considered ${verdicts.length}, merged ${merged.length}, ${formatSkipSummary(skipReasons)}; ${formatConcurrencySources(resolvedMergePolicy.policy)})\n`);
  // Card 122 slice 1 — logging only: the machine-readable twin of the summary above (coroner / perf-snapshot read it).
  process.stderr.write(`${formatSkipReasonsLine(skipReasons)}\n`);
  const alerts = [...stuckUnknownAlerts.values()].filter(alert => {
    const mark = stuckUnknownMarks.get(`${alert.repo}#${alert.num}`);
    return mark && !mark.resolved;
  });
  const result = { alerts, ok: duplicateIdsOnMain?.length === 0, dryRun: DRY_RUN, label, repos: REPOS.map((r) => r || localSlug || 'cwd'), considered: verdicts.length, heldCoupleMembers, skipReasons, ...(overlapYieldSkips.length ? { overlapYieldSkips } : {}), toMerge: toMerge.map((v) => ({ num: v.num, repo: v.repo || localSlug, headSha: v.headSha ?? null, ...(v.resolutionBasis ? { resolutionBasis: v.resolutionBasis } : {}) })), merged, failed: failedMerges, ...(unansweredMerges.length ? { unanswered: unansweredMerges } : {}), ...(revalidationAborted.length ? { revalidationAborted } : {}), ...(coupleHeld.length ? { coupleHeld } : {}), ...(coupleSplit.length ? { coupleSplit } : {}), rebased, pendingRebased, healed, deferred, localSynced, ...(primarySynced !== null ? { primarySynced } : {}), ...(numbered.assigned.length ? { jitNumbered: numbered.assigned } : {}), ...(numbered.warning ? { numberingWarning: numbered.warning } : {}), ...(resolveOnLandReport.resolved.length || resolveOnLandReport.deferred.length || resolveOnLandReport.failed.length || resolveOnLandReport.alreadyResolved.length ? { resolveOnLand: resolveOnLandReport } : {}), ...((strandedSweep.autoResolvable.length || strandedSweep.applied.length || !strandedSweep.ok) ? { strandedSweep } : {}), ...(duplicateIdsOnMain?.length ? { duplicateIdsOnMain } : {}), derivedRegenerated: derived.done, derivedFailed: derived.failed, ...(derived.warning ? { derivedWarning: derived.warning } : {}), reconciledLabels, ...(failedListings.length ? { failedRepos: failedListings.map((l) => ({ repo: l.repo || localSlug, kind: l.err.kind, text: l.err.text, retryable: !!l.err.retryable })) } : {}), parked, skipped: skipped.map((v) => ({ num: v.num, repo: v.repo || localSlug, reason: v.reason, ...(v.escalated ? { escalated: v.escalated } : {}), ...(v.humanRequired ? { humanRequired: true } : {}), headSha: v.headSha ?? null, ...(v.resolutionBasis ? { resolutionBasis: v.resolutionBasis } : {}) })), timings };
  if (enqueueOutcomes.length) result.enqueueOutcomes = enqueueOutcomes;
  if (localWriteRefusal) result.localWriteRefusal = localWriteRefusal;
  if (duplicateIdsOnMain === null) {
    result.duplicateIdCheck = { status: 'unknown', reason: 'checkout-sync-refused', fallback: 'Operator must sync main and rerun the drain.' };
  }
  if (followup.mode === 'job' || followup.job) result.followupJob = { handedOff: followup.handedOff, job: followup.job ?? null, actions: followup.actions ?? [], ...(followup.handedOff ? {} : { reason: followup.reason }) }; // x4y74wj — a launch-failed job rides along (handedOff:false) so the fallback to inline is visible
  return { result, merged, failedMerges, unansweredMerges, pendingRebased: pendingAll, deferred, duplicateIdsOnMain };
  }; // end sweepOnce

  // ── Whole-process drain lease — ALWAYS-ON for full/label sweeps + watches (#2449; #2391/#2424/#2443) ──────
  // Route through the pure gate, then perform the atomic acquire. A live foreign holder (or a lost acquire
  // race) means this run's work is already being done — no-op exit 0 surfacing the holder. An acquired lease
  // covers the run's FULL lifetime (one-shot AND watch) and is released on EVERY exit path (normal, break,
  // signal) via the `exit` handler. `--only` fast drains, `--dry-run`, and `--no-drain-lease` bypass;
  // a daemon child pass runs `under-lease` without acquiring (the parent heartbeats).
  // #3440 — the lease is keyed by THIS checkout's own repo identity (`localSlug`), so a resident drain running
  // from a DIFFERENT project's checkout on this machine never blocks (or falsely appears to cover) this run.
  const leaseOwner = drainOwner();
  const leaseGate = decideDrainLeaseGate({ dryRun: DRY_RUN, onlyPr, noLease: NO_DRAIN_LEASE, underLease: UNDER_LEASE, repos: leaseScope, status: drainLeaseStatus(DRAIN_LOCK_ROOT, { repoKey: localSlug }) });
  let leaseHeld = false;
  if (leaseGate.action === 'acquire') leaseHeld = acquireDrainLease(DRAIN_LOCK_ROOT, leaseOwner, { scope: leaseScope, repoKey: localSlug }).ok === true;
  if (leaseGate.action === 'noop' || (leaseGate.action === 'acquire' && !leaseHeld)) {
    const st = drainLeaseStatus(DRAIN_LOCK_ROOT, { repoKey: localSlug });
    const heldBy = st.owner || leaseGate.heldBy || null;
    const uncovered = Array.isArray(leaseGate.uncovered) ? leaseGate.uncovered : [];
    const detail = leaseGate.reason === 'declared-holder-gone'
      ? `--under-lease holder ${UNDER_LEASE} no longer holds a live lease — no-op; the queue rides the next drain (#2449)`
      // #2458 — a scoped holder that does NOT cover some of this run's repos: report the UNCOVERED repos HONESTLY
      // rather than the old false "its next pass covers this work" (which stranded them until the holder exited).
      : leaseGate.reason === 'lease-held-uncovered'
      ? `another drain holds the whole-process lease (${heldBy || '?'}) but its scope does NOT cover ${uncovered.join(', ')} — those repos are NOT swept by the holder; wait for it to exit, or force an immediate scoped run with --no-drain-lease (#2458)`
      : `another drain already holds the whole-process lease (${heldBy || '?'}) — no-op; its next pass covers this work (#2449/#2391)`;
    if (AS_JSON) writeStdout(JSON.stringify({ ok: true, ...(WATCH ? { watch: true } : {}), skipped: 'drain-in-progress', heldBy, detail, ...(uncovered.length ? { uncovered } : {}) }) + '\n');
    else process.stderr.write(`merge-ai-prs · ${detail}\n`);
    exit(0);
  }
  if (leaseHeld) {
    // Release on ANY exit path (the watch loop has several `break`s + signal kills). Idempotent + owner-fenced:
    // releaseDrainLease only frees a lease THIS owner still holds, so a reclaimer who seized it is never stomped.
    process.on('exit', () => { releaseDrainLease(DRAIN_LOCK_ROOT, leaseOwner, { repoKey: localSlug }); });
    for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => exit(0)); // → triggers the exit handler → frees the lease
  }

  // The daemon's pool may have no PORT_BANDS entry, so lane-pool healing never visits it.
  // Check once per process, before any sweep; dry runs only report missing-clone status.
  if (!siblingClonesChecked) {
    siblingClonesChecked = true;
    // Vitest setup marks this process and its spawned CLIs. Incidental startup
    // checks must never clone beside a fixture (which may live in shared tmpdir).
    // Some CLI fixtures clear WE_UNDER_TEST to exercise production readers but
    // retain the inherited hermetic marker. Either marker forbids startup clones.
    const testStatusOnly = ['WE_UNDER_TEST', 'WE_TEST_HERMETIC'].find(key => env[key] === '1');
    if (testStatusOnly) process.stderr.write(`sibling clones: status-only (${testStatusOnly}=1, test environment)\n`);
    siblingProvisionFailures = provisionMissingSiblingClones({ cwd: process.cwd(), dryRun: DRY_RUN || Boolean(testStatusOnly),
      log: line => process.stderr.write(`${line}\n`) }).failed;
  }

  // ── RED-MAIN dispatch-freeze (#2681) — while main is red, nothing but the main-fix PR writes to main ─────────
  // Diff-driven shrink (#2681) can let a PR land green while a test outside its selected set is red against the
  // merged tree; the post-land full-suite backstop then reds main. Under the sole writer that is a GLOBAL red —
  // every subsequent land builds on a broken tree. So consult the durable red-main freeze marker (raised by
  // red-main-remediation.mjs on a post-land red) before landing anything, and again at the top of every WATCH pass
  // (a freeze can be raised MID-watch). `--no-red-main-freeze` (or WE_MERGE_BREAK_GLASS) is the admin bypass.
  // Two shapes, by the red-main-hold setting (scripts/settings/red-main-hold.json):
  //   - OFF: the old stop-the-line — exit 5 before the pass, so nothing in it runs. A freeze that appears after this
  //     check is still caught by the hold block in `sweepOnce`, which then holds every PR (the fix PR too).
  //   - ON (default): the pass runs, so `sweepOnce` must hold every write to main itself — every PR except the
  //     published main-fix PR(s) is skipped `red-main-hold` (a manual freeze is always stop mode, never quarantine),
  //     and the stranded-card sweep does not push (`redMainHeld`). The real CLI is defended in
  //     merge-ai-prs-red-main-hold-wiring.test.mjs, which runs WITHOUT the bypass and asserts both the
  //     `gh pr merge` calls and every `git push` to main.
  const redMainBypass = !!flags['no-red-main-freeze'] || env.WE_MERGE_BREAK_GLASS === '1';
  let freezeBeforePass = null;
  const readDrainFreezePass = async () => {
    const cached = freezeBeforePass;
    freezeBeforePass = null;
    const strategy = createDrainMergeStrategy({ dryRun: DRY_RUN, quiet: true, isLocalRepo, localSlug });
    return prepareDrainFreeze({ local: readFreeze(), ...(cached ? { shared: cached.shared, settings: cached.settings, logSettings: false } : {}),
      repo: localSlug, branch: defaultBranchOf(null), enqueues: strategy.enqueues(null), dryRun: DRY_RUN });
  };
  const redMainFreezeStop = async () => {
    if (redMainBypass) return null;
    // A freeze raised before the marker moved to the coordination root is carried across once, so rollout never drops it.
    // (skipped on --dry-run: a read-only pass must not move files.) Any non-benign outcome is logged, never silent.
    if (!flags['dry-run']) {
      const mig = migrateLegacyFreeze();
      const BENIGN = new Set(['no-legacy-marker', 'same-path', 'explicit-override', 'new-path-already-holds-a-marker']);
      if (mig.migrated) {
        let age = '';
        try { const at = Date.parse(readFreeze()?.at); if (Number.isFinite(at)) age = ` (raised ${Math.round((Date.now() - at) / 3_600_000)}h ago)`; } catch { /* age is informational */ }
        process.stderr.write(`merge-ai-prs · red-main freeze marker migrated ${mig.from} → ${mig.to}${age} — one source from now on\n`);
      } else if (mig.reason && !BENIGN.has(mig.reason)) {
        process.stderr.write(`merge-ai-prs · WARNING: a legacy red-main freeze marker was NOT migrated (${mig.reason}) — it is being ignored; check ${pendingLegacyFreezeMarkers().join(', ') || resolveLegacyFreezeMarkerPath()}\n`);
      }
    }
    if (resolveRedMainHoldSetting().value === 'on') return null;
    if (freezeBeforePass) return null;
    const fr = await readDrainFreezePass();
    freezeBeforePass = fr;
    if (!fr.frozen) return null;
    const mergeSha = fr.local?.mergeSha || fr.shared?.mergeSha;
    return {
      marker: fr.local ?? fr.shared,
      detail: `main is RED (red-main dispatch-freeze active: ${fr.reason}) — the drain lands NOTHING until main is green again. Revert-to-green${mergeSha ? ` (revert ${flatText(mergeSha)})` : ''}, then \`node scripts/readiness/red-main-remediation.mjs unfreeze\` (#2681).${fr.error ? ` Check the configured ops freeze branch (${flatText(fr.shared?.source ?? 'mergeDelivery.redMainFreezeBranch')}), origin connectivity/read access, and red-main-freeze.json for valid JSON with a boolean frozen field.` : ''}`,
    };
  };
  const emitRedMainStop = (stop) => {
    if (AS_JSON) writeStdout(JSON.stringify({ ok: false, ...(WATCH ? { watch: true } : {}), stopped: 'red-main-freeze', detail: stop.detail, marker: stop.marker }) + '\n');
    else process.stderr.write(`merge-ai-prs · STOP-THE-LINE — ${stop.detail}\n`);
  };
  {
    const stop = await redMainFreezeStop();
    if (stop) { emitRedMainStop(stop); exit(5); } // distinct from empty (0), merge-fail (2), dup-id (3): a red-main stop-the-line
  }

  // ── Driver — one sweep (the /drain one-shot + /merge bare), or the `--watch` monitor (`/drain watch`) ──────
  if (!WATCH) {
    let { result, failedMerges, unansweredMerges, duplicateIdsOnMain } = await sweepOnce();
    // #2230 — the label index lags the producer's label write, so a one-shot fired right after labelling can see
    // the just-labelled PR as absent. Re-poll ONCE after a short delay before concluding the queue is empty.
    // Fail-soft: a still-empty re-poll is a legitimate empty queue, not an error.
    if (shouldRepollForLabelLag({ label, found: result.considered, expect: EXPECT, retried: false })) {
      if (!AS_JSON) process.stderr.write(`  · ${result.considered} labelled candidate(s)${EXPECT ? ` (< expected ${EXPECT})` : ''} — re-polling once in ${REPOLL_SEC}s (label index may lag the producer's label write)…\n`);
      sleepSync(REPOLL_SEC * 1000);
      ({ result, failedMerges, unansweredMerges, duplicateIdsOnMain } = await sweepOnce());
    }
    if (AS_JSON) writeStdout(JSON.stringify(result) + '\n');
    // #2318 — a duplicate id surviving on main is a LOUD failure (exit 3), distinct from a merge failure (exit 2):
    // main is in a globally-red state until it is resolved by hand, so the drain must never exit 0 over it.
    const exitCode = passExitCode({ dup: duplicateIdsOnMain, failed: failedMerges, unanswered: unansweredMerges, mergedCount: result.merged.length });
    exit(exitCode);
  }

  // WATCH: re-sweep on a fixed interval, landing PRs as they become eligible, until `--max-idle` consecutive
  // idle passes (merged nothing AND nothing deferred waiting) — or forever if `--max-idle` is unset (Ctrl-C).
  const watchStartedAt = Date.now(); // #2395 — for the `--max-runtime-min` wall-clock cap
  const exitBound = MAX_IDLE != null ? `exit after ${MAX_IDLE} idle pass${MAX_IDLE === 1 ? '' : 'es'}`
    : UNTIL_BATCHES_IDLE ? `exit when the active batch is idle (debounce ${BATCH_DEBOUNCE})` : 'Ctrl-C to stop';
  if (!AS_JSON) process.stderr.write(`watch: polling ${label ? `label "${label}" ` : ''}every ${INTERVAL}s (${exitBound})…\n`);
  const passes = [];
  const allMerged = [];
  let idle = 0;
  let batchNonRunningStreak = 0; // #2330 — consecutive passes the feed is KNOWN and reports no running batch
  let batchFeedAbsentWarned = false; // #2330 — emit the "feed absent ⇒ inert" note at most once
  let lastFailed = [];
  let lastUnanswered = [];
  let lastDup = [];
  let redMainStopped = false; // #2681 — a freeze raised MID-watch stops the line this pass
  for (let pass = 1; ; pass++) {
    // #3881 — refresh the App token at the top of EVERY pass (a no-op unless configured, and a plain cache read
    // until the token nears expiry). Never on a timer: this loop sleeps with `sleepSync`, so the event loop is
    // never free for a background refresh to run — the top of a pass is the only point it can.
    if (pass > 1) await ensureFreshGithubAppEnv({ log: console, perOwner: true, daemon: !isCiReadonlyDryRun(env, argv) });
    if (leaseHeld) heartbeatDrainLease(DRAIN_LOCK_ROOT, leaseOwner, { scope: leaseScope, repoKey: localSlug }); // #2395 — keep the whole-process lease alive across a long watch (an `under-lease` child never heartbeats — its parent daemon owns that); #2458 re-supply the scope so it survives the heartbeat rewrite; #3440 repoKey selects the same per-repo lock dir
    // #2681 — RE-CHECK the red-main dispatch-freeze EVERY pass: a post-land red can be raised DURING a running
    // watch (the resident drain daemon is a long-lived `--watch`), and stop-the-line must catch it, not just a
    // freeze that predated process start. Symmetric to the dup-id stop below — break and surface with exit 5.
    {
      const stop = await redMainFreezeStop();
      if (stop) { emitRedMainStop(stop); redMainStopped = true; break; }
    }
    // #2395 — wall-clock lifetime cap: hard-stop a `--max-runtime-min` watch so an inert `--until-batches-idle`
    // (no batch feed present) can never poll forever. The deferred sweep is the backstop for anything unlanded.
    if (MAX_RUNTIME_MS != null && Date.now() - watchStartedAt >= MAX_RUNTIME_MS) {
      if (!AS_JSON) process.stderr.write(`watch: STOPPING — reached the --max-runtime-min cap (${MAX_RUNTIME_MS / 60_000}m); anything unlanded rides the deferred sweep.\n`);
      break;
    }
    if (!AS_JSON) process.stderr.write(`── pass ${pass} ──\n`);
    const { result, merged, failedMerges, unansweredMerges, pendingRebased, deferred, duplicateIdsOnMain } = await sweepOnce();
    passes.push(result);
    allMerged.push(...merged);
    lastFailed = failedMerges;
    lastUnanswered = unansweredMerges;
    lastDup = duplicateIdsOnMain;
    // #2318 — a duplicate id on main is a hard, LOUD stop: polling won't clear it (main is globally red), so
    // break the watch immediately and surface it rather than spinning idle passes over a broken main.
    if (lastDup === null) {
      if (!AS_JSON) process.stderr.write('watch: STOPPING — duplicate-ID tripwire unknown; operator must sync main and rerun the drain.\n');
      break;
    }
    if (lastDup.length) {
      if (!AS_JSON) process.stderr.write(`watch: STOPPING — duplicate id(s) survive on main (${summarizeDuplicates(lastDup)}); resolve by hand then re-run the drain.\n`);
      break;
    }
    // A pass that rebuilt a tip (pendingRebased) made progress — keep polling so it lands once CI re-runs.
    // #xc7p3q9 (Fix 3) — a pass whose deferrals are ALL "blocked solely on a review-HELD carrier"
    // (`deferralsAllHeldCouple`) counts as IDLE: a human hold will not clear by polling, so a `--watch
    // --until-batches-idle` / `--max-idle` drain with one human-held couple must not run to its wall-clock cap
    // holding the lease. A degraded/truncated fail-closed defer is NOT held-couple-only (it may clear on a
    // re-fetch), so it keeps the pass non-idle — the watch keeps polling.
    const idlePass = isPassIdle({ merged: merged.length, pendingRebased: pendingRebased.length, deferred });
    idle = idlePass ? idle + 1 : 0;
    if (MAX_IDLE != null && idle >= MAX_IDLE) break;
    // #2330 — batch-aware exit: stop once the active batch is fully delivered. Only trust a KNOWN, non-running
    // feed; an absent/stale feed leaves the streak at 0 so it can never trigger a false stop (keep watching).
    if (UNTIL_BATCHES_IDLE) {
      const feed = readBatchFeed(BATCH_FEED, { staleMs: BATCH_FEED_STALE_MS });
      // #2330 review (2) — a drain-only session usually has NO feed at the default path (it lives in the primary),
      // so `--until-batches-idle` is silently inert (runs unbounded). Surface that ONCE so the degrade is visible.
      if (!feed.known && !batchFeedAbsentWarned && !AS_JSON) {
        batchFeedAbsentWarned = true;
        process.stderr.write(`  · batch feed ${feed.reason || 'unavailable'} at ${BATCH_FEED} — --until-batches-idle is INERT (running unbounded until Ctrl-C). Point --batch-feed at the primary checkout's _site/active-progress.json.\n`);
      }
      batchNonRunningStreak = feed.known && feed.running.length === 0 ? batchNonRunningStreak + 1 : 0;
      if (decideBatchesIdleExit({ enabled: true, idlePass, considered: result.considered, deferred, heldCoupleMembers: result.heldCoupleMembers, batchNonRunningStreak, debounce: BATCH_DEBOUNCE })) {
        // #2330 review (1) — the queue-empty signal (`considered === 0`) rides the SAME lagging label index
        // #2230 guards: after the producer resolves the LAST item its reservation drops (feed → non-running)
        // promptly, but that item's `ready-to-merge` label can stay invisible to `gh pr list --label` for
        // minutes. Without a confirm, the debounced streak + a stale-empty queue would exit and DROP the batch's
        // final PR. So re-poll ONCE (same defense as the one-shot path) and only exit if the queue is STILL empty.
        if (!AS_JSON) process.stderr.write(`  · batch idle + queue empty — confirming in ${REPOLL_SEC}s (label index may lag the final PR's label)…\n`);
        sleepSync(REPOLL_SEC * 1000);
        const confirm = await sweepOnce();
        passes.push(confirm.result);
        allMerged.push(...confirm.merged);
        lastFailed = confirm.failedMerges;
        lastUnanswered = confirm.unansweredMerges;
        lastDup = confirm.duplicateIdsOnMain;
        if (lastDup === null) {
          if (!AS_JSON) process.stderr.write('watch: STOPPING — duplicate-ID tripwire unknown; operator must sync main and rerun the drain.\n');
          break;
        }
        if (lastDup.length) {
          if (!AS_JSON) process.stderr.write(`watch: STOPPING — duplicate id(s) survive on main (${summarizeDuplicates(lastDup)}); resolve by hand then re-run the drain.\n`);
          break;
        }
        // #xc7p3q9 (B5) — the confirm sweep uses the SAME held-couple allowance as `decideBatchesIdleExit`: a
        // pass that landed/rebuilt nothing and whose only remaining deferral is a human-held couple is "settled"
        // (the hold won't clear by polling). Without this, one held couple leaves `confirm.deferred.length > 0`
        // forever and the confirm never fires — the drain spins to `--max-runtime-min` holding the lease.
        const confirmedEmpty = isConfirmSweepSettled({ merged: confirm.merged.length, pendingRebased: confirm.pendingRebased.length, considered: confirm.result.considered, deferred: confirm.deferred });
        if (confirmedEmpty) {
          if (!AS_JSON) process.stderr.write(`watch: STOPPING — active batch idle, queue confirmed empty after repoll — batch fully delivered.\n`);
          break;
        }
        // The repoll surfaced late work (a lagging label became visible / a PR landed) — do NOT exit; the label
        // lag has cleared, so reset the streak and keep watching so the final PR gets landed on a later pass.
        batchNonRunningStreak = 0;
        if (!AS_JSON) process.stderr.write(`  · repoll surfaced ${confirm.result.considered} candidate(s), merged ${confirm.merged.length} — label lag cleared; continuing watch.\n`);
      }
    }
    if (!AS_JSON) process.stderr.write(`  … pass ${pass}: merged ${merged.length}, deferred ${deferred.length}${idlePass ? ` (idle ${idle}${MAX_IDLE != null ? `/${MAX_IDLE}` : ''})` : ''}${UNTIL_BATCHES_IDLE ? ` [batch-idle ${batchNonRunningStreak}/${BATCH_DEBOUNCE}]` : ''} — next poll in ${INTERVAL}s\n`);
    sleepSync(INTERVAL * 1000);
  }
  if (!AS_JSON) process.stderr.write(`watch: stopped after ${passes.length} pass(es); merged ${allMerged.length} PR(s) total.\n`);
  // A red-main freeze already emitted its own stop payload (above) — don't double-emit; just exit 5.
  if (redMainStopped) exit(5);
  if (AS_JSON) writeStdout(JSON.stringify({ ok: lastDup?.length === 0, watch: true, label, interval: INTERVAL, maxIdle: MAX_IDLE, passes: passes.length, merged: allMerged, lastFailed, ...(lastUnanswered.length ? { lastUnanswered } : {}), ...(lastDup === null ? { duplicateIdCheck: { status: 'unknown', reason: 'checkout-sync-refused' } } : lastDup.length ? { duplicateIdsOnMain: lastDup } : {}) }) + '\n');
  const exitCode = passExitCode({ dup: lastDup, failed: lastFailed, unanswered: lastUnanswered, mergedCount: allMerged.length });
  exit(exitCode);
}
