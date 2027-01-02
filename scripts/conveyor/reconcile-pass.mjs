import { greenLedgerDir, hasGreenLedger } from '../lib/lane-verify.mjs';
import { unread } from './dispatch-eligibility.mjs';
import { isDrainTransientPath } from '../lib/transient-paths.mjs';
import { gitMergeTreeParsed } from './parked-pr-conflict-watch.mjs';
import { resolveCoordinationRoot } from '../operations/coordination-root.mjs';
import { pidIdentity, holderStartedBy } from '../lib/pid-alive.mjs';
import { resolveTimingPolicy } from '../lib/review-timing-settings.mjs';
/**
 * reconcile-pass.mjs — the thin IO shell around `we:scripts/conveyor/reconcile-core.mjs` (#3296): read the four
 * facts the pure pass needs, run it, and REPORT every dispatch and every refusal.
 *
 * A ONE-SHOT PASS, NOT A RESIDENT PROCESS. It reads, decides, prints and exits — the shape
 * `we:scripts/converge-daemon-pass.mjs` already argues for ("a `StartInterval` job is the whole daemon, and it
 * costs one plist"). Folding this into the conveyor tick was REFUSED on the evidence: that tick's bookkeeping
 * (`launchedNums`, `fixGuards`, `watched`) is piped in over STDIN and is session-ephemeral by construction, so a
 * reconciler living inside it would forget every PR the moment the session that launched them exited — which is
 * the exact defect being fixed, reintroduced one level down.
 *
 * WHAT THIS FILE ADDS, AND ALL IT ADDS: the impure facts the core cannot read.
 *   1. The open PRs — `gh pr list --state open --json number,headRefName,headRefOid,labels,statusCheckRollup,
 *      mergeStateStatus,comments`.
 *   2. The live sessions — `claude agents --json`, via `defaultListAgents`
 *      (`we:scripts/operations/dispatch-lane-io.mjs`), REUSED rather than rebuilt so the two callers can never
 *      ask the tool different questions.
 *   3. `laneHeadOid` per session — `git -C <cwd> rev-parse HEAD`. The listing carries no `pr`, `item`, `num`,
 *      `branch` or `ref` field on any entry (measured over all 17 live sessions), so the PR↔session binding must
 *      be derived, and this is the only derivation available today. It is a PROXY and it has been observed to be
 *      wrong (#3283), which is why the core carries the `cwd` and `sha` out to every liveness refusal.
 *   4. `pidAlive` per session — `process.kill(pid, 0)`. A `pid` is on only 13 of 17 entries; where it is absent
 *      this stays UNDEFINED and the core refuses as `liveness-unknown`. It must never be defaulted to `false`:
 *      absence of a field is not evidence of death.
 *   5. we:backlog/x5uqim1-*.md (#4075/#3383) — `main`'s own red-CI windows (`gh run list --branch main`) plus,
 *      per PR whose required check is currently failing, that check's own completion time and how far behind
 *      `main`'s current tip its head is (`gh api .../compare`'s own `ahead_by`, {@link enrichPrsWithMainRedFacts}).
 *      Read ONLY when at least one PR is failing, so a quiet pass pays nothing for it. Lets the core tell a
 *      required check that failed only because `main` itself was red apart from the PR's own defect
 *      (`reconcile-core.mjs#isPrCiFailureOwedRerun`). Once main is green, failed required jobs get a bounded
 *      mechanical rerun through the existing timeout executor before any ordinary ci-heal.
 *
 * WHY THE ARGV IS PINNED BY A TEST AND NOT MERELY EXERCISED. The failure mode of a wrong discovery query is
 * SILENCE, not an error: an empty listing is indistinguishable from "no PR needs anything", so a query that
 * matches nothing looks exactly like a perfectly reconciled fleet. Every other case in
 * `reconcile-core.test.mjs` passes on injected fixtures and would stay green while this pass reconciled nothing
 * in production. `--state open` is the load-bearing flag here, and it is deliberately NOT the `--state all` that
 * `we:scripts/operations/__tests__/dispatch-lane-defaults.test.mjs` pins for a different reader: that reader
 * resolves on MERGED PRs, this one reconciles OPEN ones, and copying the flag across would hide every PR this
 * pass exists to see. `headRefOid` is load-bearing for the same reason — without it the liveness binding has
 * nothing to compare a lane `HEAD` against, and every PR would read as unowned.
 *
 * IT DISPATCHES NOTHING ITSELF. The pass decides that a fix or a review is OWED and reports it; spawning the
 * independent reviewer is #3279's operation and running the review loop is #3072. Emitting a plan a caller acts
 * on keeps this pass a READ, which is what makes it safe to run on an interval.
 *
 * SINGLETON-LEASED THE WAY `we:scripts/review-runner.mjs` LEASES — the lease belongs to whatever schedules this
 * (the plist / the conveyor), not to the read itself, and is NOT taken here: two concurrent reads of a PR list
 * cannot corrupt anything, and a lease taken inside a one-shot read is a lease nothing releases when the process
 * is killed.
 */
import { enrichPrsWithStandingRulingGrants } from './standing-ruling-io.mjs';
import { runOwedFixShadow } from './owed-fix-recovery.mjs';
import { enrichPrsWithOwedMainRule, resolveRefreshSettings } from '../lib/renamed-pr-refresh.mjs';
import { excusePrMergeGateHolds, annotateMergeGateAdmission as defaultAnnotateMergeGateAdmission, readMergeGateVerdict as defaultReadMergeGateVerdict } from '../lib/merge-gate-hold-class.mjs';
import { readSharedFreeze } from '../lib/red-main-freeze-shared.mjs';
import { readMainRedPriority } from '../lib/main-red-priority.mjs'; // card xu1nixv
import { fetchPrCommits } from '../lib/pr-limit.mjs';
import { collapseRollupToLatestPerName } from '../lib/rollup-collapse.mjs';
import { FAILING_CONCLUSIONS, NON_BLOCKING_CONCLUSIONS, reduceCheckState } from '../operations/pr-status.mjs';
import { GH_TIMEOUT_MS } from '../operations/pr-status-io.mjs';
import { readReviewChecks } from '../lib/review-ci-gate-io.mjs';
import { isGhDeferred } from '../lib/gh-deferred.mjs';
import { readTimeoutBudget } from './timeout-retry-state.mjs';
import { resolveTimeoutEvidenceConcurrency, runTimeoutEvidencePool } from './timeout-evidence-pool.mjs';
import { EVIDENCE_READ_BACKOFF_MS, isEvidenceReadTimeout, syncSleep } from './evidence-read-retry.mjs';
import { isInfraCancelledOnlyRun, isInfraCancelledJob, isHungJob, isAggregateGateFailure, classifyInfraCancelled, resolveInfraCancelledMode, DEFAULT_INFRA_CANCELLED_MAX_RERUNS, authoritativeCheckRuns } from './infra-cancelled.mjs';
import { createHash } from 'node:crypto';
import { posix } from 'node:path';
import { createRequire } from 'node:module';
import { repoKeyForSlug, CONSTELLATION_REPOS } from '../lib/constellation-repos.mjs';
// #2748 false-red follow-up (soak-replay-gate, PR #2775) — the repo's REQUIRED status-check names, live +
// cached (`we:scripts/lib/required-status-checks.mjs`), so `planReconcile`'s `ci-red` branch means a REQUIRED
// check failed rather than "any check outside a hand-maintained exclusion list" — see that module's own header
// for the full incident this closes. Anchored at the TOP of the import block (rather than beside the other
// `reconcile-core.mjs`-adjacent imports below) so it never collides with an overlay editing that region.
import { getRequiredStatusChecks, withoutImpliedRequiredChecks } from '../lib/required-status-checks.mjs';
import { execFileSync } from 'node:child_process';
import { resolve, join, dirname } from 'node:path';
import { execFileSyncThrottled, withGhObservation } from '../lib/gh-throttle.mjs';
import { traceFromEnv } from '../lib/rebuild-smoke-trace.mjs';
import { codeqlFailureEvidence } from '../lib/codeql-gate.mjs';
import { makeFixEvidenceReader, checkFixFacts } from '../lib/fix-facts.mjs';
import { ciJobLogApiArgs } from '../lib/gh-ci-log.mjs';
import { readSharedOpenPrs, sampleContextDeclared } from '../lib/pr-snapshot.mjs';
import { prSnapshotEnabled, prSnapshotDir } from '../lib/pr-snapshot-store.mjs';
import { listOpenPrsPagedHydrated, resolvePrListPaging, assertInventoryComplete, parseListOutput, resolveCheckAppsByCommit } from '../lib/pr-list-paged.mjs';
import { ghRestGetJson } from '../lib/gh-rest-read.mjs';
import { isGhThrottled } from '../lib/gh-deferred.mjs';
import { withListRetry } from '../lib/gh-list-retry.mjs';
import { readPrsFromFile } from './open-pr-fetch.mjs';
import { prFactKey, readThroughShadow } from './planner-fact-cache.mjs';
import { enrichPrsWithCompleteComments } from './pr-comments-complete.mjs';
import { resolveLanePoolRepoPath } from './lane-pool-health-watch.mjs';
import { REPO_ROOT, defaultListAgents } from '../operations/dispatch-lane-io.mjs';
import { listAgentsWithReviewJobs } from '../operations/review-job-store.mjs';
import { countRearmComments } from './rearm-review.mjs';
import { readFileSync, writeFileSync, mkdirSync, renameSync } from 'node:fs';
import { resolveStandDownHoldsAcrossHeads } from './stand-down.mjs';
import { enrichPrsWithStandDownAutoProceed } from './stand-down-auto-proceed-io.mjs';
import { resolveRoundCap, planReconcile, DISPATCH_KINDS, REFUSAL_KINDS, markSelfReportedDone, resolveInfraRetryCooloffMs, resolveInfraTransientCooloffMs, markHungSessions, markAuthExpiredSessions, markIdleFinishedSessions, markBgIsolationStalls, startedAtMs, resolveOperatorRulingExtraRounds, resolveRoundExtensionAnchor } from './reconcile-core.mjs';
import { tryReadCompletion } from '../operations/completion-store.mjs';
import { resolveChildTimeoutMs } from '../lib/bounded-child.mjs';
// we:backlog/x5uqim1-*.md (#4075/#3383) — the two extra facts `reconcile-core.mjs#isPrCiFailureOwedRerun` needs
// per `ci-red` PR, plus `main`'s own red windows. `latestRequiredCheck`/`isRequiredCheckFailed` are REUSED from
// `we:scripts/merge-ai-prs.mjs` (never re-derived) — the same collapsed-rollup reader every other required-check
// consumer in this repo already shares.
import { latestRequiredCheck, isRequiredCheckFailed } from '../merge-ai-prs.mjs';
import {
  computeMainRedWindows, DEFAULT_MAIN_WORKFLOW_NAME, DEFAULT_REQUIRED_CHECK, DEFAULT_MAIN_RED_ATTRIBUTED_CHECKS,
  failingRequiredCheckForAttribution, isAnyRequiredCheckFailed,
  extractCiErrorSignatures, signatureFragments, isPrCiFailureOwedRerun,
  // landing-freeze fix (2026-09-27) — the one extra read `isPrCiFailureOwedRerun`'s new green-check path needs:
  // `main`'s own latest completed run's headSha, so the IO shell can fetch THAT commit's own per-check
  // conclusions. See `main-red-recovery.mjs`'s own "LANDING-FREEZE FIX" section header for the incident.
  latestCompletedMainRun, currentMainGreen,
  // PR #2793 review — the per-PR evidence the green-check path now also requires (see `isMainGreenFixOwed`).
  mainLatestGreenShaForCheck,
} from './main-red-recovery.mjs';
import { readHungInfo, resolveHungThresholdMs, PENDING_CALL_GRACE_MULTIPLIER, readClaudeAuthExpiredInfo, readIdleFinishedInfo, resolveIdleFinishedThresholdMs } from './hung-session.mjs';
import { readBgIsolationStallInfo } from './bg-isolation-stall.mjs';
// #4263 — the pure escalation reader (no fs/network of its own) reconcile-core.mjs already imports; re-scanning
// comments HERE with the SAME function, never a re-derived copy, is what lets this enrich step find exactly the
// `systemFixRef` PRs reconcile-core.mjs's own escalation branch will independently re-derive from the same data.
import { latestCiHealEscalationForHead, enrichPrsWithEscalationBaseFacts } from './ci-heal-escalation-mark.mjs';
import { readLiveFixClaim } from './fix-procedure.mjs';
import { enrichPrsWithReferralHolds, enrichPrsWithReferralHoldAutoResolve } from './review-referral-hold.mjs';
import { ledgerHoldStep, failClosedHolds, ledgerDeciding, renderLedgerShadowSummary } from './review-hold-ledger-shadow.mjs';
import { isUnderTest } from '../lib/under-test.mjs';
import { accountFacts, requestOwner, OWN_REQUESTS_ONLY } from '../lib/our-account.mjs';
import { publishAttention } from '../operations/needs-you-feed.mjs';
import { enrichPrsWithScopeBloat } from './scope-bloat.mjs';
import { enrichPrsWithReviewChurn } from './review-churn.mjs';
import { ignoredRulings, resolveCountInfraStalls } from '../lib/ruling-ledger.mjs';
import { loadFixerLadder } from './fixer-ladder.mjs';
import { resolveFixSettings } from './fix-takeover.mjs';
import { resolveTakeoverBudget, PLATFORM_PREFERENCES_PATH, REPO_FIX_SETTINGS_PATH } from './takeover-budget.mjs';
import { resolveReviewSettings } from '../lib/review-settings.mjs';
import { loadPrOwnershipSettings } from './pr-ownership-settings.mjs';
import { enrichPrsWithMechanicalRound, resolveMechanicalRoundsSetting, readMechanicalRoundFacts, readRoundCommits } from './mechanical-round-cap.mjs';

/** The last logged `review.mechanicalRoundsCountTowardCap` resolution, so a daemon logs the layer once per change. */
let loggedMechanicalSetting = '';
/** `review.mechanicalRoundsCountTowardCap` for `planReconcile`, logging the cascade layer it came from. */
function mechanicalRoundsSetting(resolveSetting, env, log = (line) => console.error(line)) {
  let r;
  try { r = resolveSetting({ env }); } catch { return {}; }
  if (typeof r?.value !== 'boolean') return {};
  const line = `mechanical-round-cap: review.mechanicalRoundsCountTowardCap=${r.value} (source: ${r.source})`;
  if (line !== loggedMechanicalSetting) { loggedMechanicalSetting = line; log(line); }
  return { mechanicalRoundsCountTowardCap: r.value };
}

const loggedOwnershipSettings = new Map();
function prOwnershipSettings(load, env, log = line => console.error(line)) {
  try {
    const resolved = load({ env });
    const values = {};
    for (const key of ['advisoryReviewOnHumanHandoff', 'unlabeledRedAgentPr']) {
      const r = resolved?.[key];
      if (!r || r.source === 'unreadable') continue;
      const line = `pr-ownership: prOwnership.${key}=${r.value} (source: ${r.source})`;
      if (loggedOwnershipSettings.get(key) !== line) { loggedOwnershipSettings.set(key, line); log(line); }
      values[key] = r.value;
    }
    return values;
  } catch { return {}; }
}

/** `review.takeoverReviewAttempts` for `planReconcile`; an unreadable setting keeps the pure core's 0. */
function takeoverReviewSetting(load, env) {
  try { const n = load({ env }).takeoverReviewAttempts; return Number.isInteger(n) ? { takeoverReviewAttempts: n } : {}; } catch { return {}; }
}

/** fix.* cascade: env > repository settings > standard; malformed action settings fail closed. */
export function resolveOwedCiRerunSettings({ env = process.env, read = f => readFileSync(f, 'utf8') } = {}) {
  let value = { rerun: 'on', maxRerunsPerHead: 1 }, source = 'standard';
  try {
    const setting = JSON.parse(read(REPO_FIX_SETTINGS_PATH))?.fix?.owedCiRerun;
    if (setting !== undefined && setting !== null) {
      value = ['on', 'off'].includes(setting.rerun) && Number.isInteger(setting.maxRerunsPerHead) && setting.maxRerunsPerHead >= 0
        ? { rerun: setting.rerun, maxRerunsPerHead: setting.maxRerunsPerHead }
        : { rerun: 'off', maxRerunsPerHead: 0 };
      source = 'settings';
    }
  } catch (error) {
    if (error?.code !== 'ENOENT') { value = { rerun: 'off', maxRerunsPerHead: 0 }; source = 'settings-invalid'; }
  }
  const override = env.WE_FIX_OWED_CI_RERUN?.trim().toLowerCase();
  if (override) { value = { ...value, rerun: ['on', 'off'].includes(override) ? override : 'off' }; source = 'env'; }
  return { value, source };
}

/** fix.staleCiRerun cascade: standard `once-per-head` -> scripts/settings/fix.json -> env WE_FIX_STALE_CI_RERUN; invalid fails closed to `off`. */
export function resolveStaleCiRerunSetting({ env = process.env, read = f => readFileSync(f, 'utf8') } = {}) {
  let value = 'once-per-head', source = 'standard';
  const ok = v => ['off', 'once-per-head'].includes(v);
  try {
    const setting = JSON.parse(read(REPO_FIX_SETTINGS_PATH))?.fix?.staleCiRerun;
    if (setting !== undefined && setting !== null) { value = ok(setting) ? setting : 'off'; source = ok(setting) ? 'settings' : 'settings-invalid'; }
  } catch (error) { if (error?.code !== 'ENOENT') { value = 'off'; source = 'settings-invalid'; } }
  const override = env.WE_FIX_STALE_CI_RERUN?.trim().toLowerCase();
  if (override) { value = ok(override) ? override : 'off'; source = 'env'; }
  return { value, source };
}

/** The last logged `fix.takeoverBudget` resolution, so a daemon logs the layer once per change. */
let loggedTakeoverBudget = '';
/** Card xx0055i + takeover budget — the round-cap action and `fix.takeoverBudget` (logged with its cascade layer) for
 *  `planReconcile`; an unreadable setting keeps the pure core's defaults (`person`, budget 1). */
function fixCapSettings(load, env, resolveBudget = resolveTakeoverBudget, log = (line) => console.error(line)) {
  const out = {};
  try { out.roundCapAction = load({ env }).roundCapAction; } catch { /* keep the pure default */ }
  try {
    const b = resolveBudget({ env });
    if (Number.isInteger(b?.value)) {
      out.takeoverBudget = b.value;
      const line = `fix-takeover: fix.takeoverBudget=${b.value} (source: ${b.source})`;
      if (line !== loggedTakeoverBudget) { loggedTakeoverBudget = line; log(line); }
    }
  } catch { /* keep the pure default */ }
  return out;
}

/** `fix.operatorRulingExtraRounds` — the cascade layers read here (the pure core resolves them). Unreadable = skipped. */
export function loadOperatorRulingExtraRounds({ env = process.env, read = (f) => readFileSync(f, 'utf8') } = {}) {
  const json = (f) => { try { return JSON.parse(read(f)); } catch { return null; } };
  return resolveOperatorRulingExtraRounds({ env, platform: json(PLATFORM_PREFERENCES_PATH), repo: json(REPO_FIX_SETTINGS_PATH) });
}
/** Same file cascade as the operator ruling allowance. */
export function loadRoundExtensionAnchor({ env = process.env, read = (f) => readFileSync(f, 'utf8') } = {}) {
  const json = (f) => { try { return JSON.parse(read(f)); } catch { return null; } };
  return resolveRoundExtensionAnchor({ env, platform: json(PLATFORM_PREFERENCES_PATH), repo: json(REPO_FIX_SETTINGS_PATH) });
}
let loggedRoundExtensionAnchor = '';
function roundExtensionAnchorSetting(load, env, log = (line) => console.error(line)) {
  let r;
  try { r = load({ env }); } catch { return {}; }
  if (!['grant', 'off'].includes(r?.value)) return {};
  const line = `round-extension-anchor: fix.roundExtensionAnchor=${r.value} (source: ${r.source})`;
  if (line !== loggedRoundExtensionAnchor) { loggedRoundExtensionAnchor = line; log(line); }
  return { roundExtensionAnchor: r };
}
/** The last logged `fix.operatorRulingExtraRounds` resolution, so a daemon logs the layer once per change. */
let loggedOperatorRulingRounds = '';
/** `fix.operatorRulingExtraRounds` for `planReconcile`, logging the cascade layer it came from. */
function operatorRulingRoundsSetting(load, env, log = (line) => console.error(line)) {
  let r;
  try { r = load({ env }); } catch { return {}; }
  if (!Number.isInteger(r?.value)) return {};
  const line = `operator-ruling-round: fix.operatorRulingExtraRounds=${r.value} (source: ${r.source})`;
  if (line !== loggedOperatorRulingRounds) { loggedOperatorRulingRounds = line; log(line); }
  return { operatorRulingExtraRounds: r };
}

/** A confirmed finding the operator already ruled `block` on an earlier head that came back on this one (read off
 *  the PR thread alone, so a daemon restart loses nothing). Never throws: an unreadable thread means no claim. */
export function enrichPrsWithIgnoredRulings(prs, { humanAt, countInfraStalls = resolveCountInfraStalls() } = {}) {
  return prs.map((pr) => {
    try { return { ...pr, ignoredRulings: ignoredRulings(pr, { ...(humanAt === undefined ? {} : { humanAt }), countInfraStalls }) }; } catch { return { ...pr, ignoredRulings: null }; }
  });
}
// #4263 — the SAME terminal-state classifier `pr-watch.mjs`'s own drain-lane watcher uses (merged/closed/
// parked/pending), reused rather than re-invented so "has this PR landed" can never drift between the two
// call sites. Aliased: this file never reconciles a PR's PHASE (that word means something else here — see
// `classifyPr` imported from `progress-board.mjs` inside `reconcile-core.mjs`).
import { classifyPr as classifyPrLifecycle } from './pr-watch.mjs';

/**
 * we:scripts/conveyor/reconcile-pass.mjs#PR_LIST_JSON_FIELDS — the `--json` fields this pass reads about each
 * open PR. Named once so the test can assert the literal query and a dropped field reddens rather than going
 * quiet. Every one is load-bearing:
 *   `number`            — THE KEY. This pass is keyed by PR number, never item number (all four open head refs
 *                         measured today return `null` from `laneRefItemNum`).
 *   `headRefName`       — human evidence on every row, so a reader can find the branch.
 *   `headRefOid`        — the liveness binding compares it against a lane's `HEAD`. Without it nothing binds.
 *   `labels`            — what `classifyPr` reads for the phase.
 *   `statusCheckRollup` — what `classifyPr` and `reduceCheckState` read for CI truth.
 *   `mergeStateStatus`  — what `classifyPr` reads to spot a conflicted / behind branch.
 *   `comments`          — the durable thread: the findings count, the re-arm count, and the stand-down marker
 *                         all come off it. Dropping it silently zeroes all three.
 *   `body`              — `#xu2krte` Fork 1: `we:scripts/conveyor/reconcile-fix-dispatch.mjs` reads the PR's own
 *                         `authored-by-actor` stamp off it to find a conflict-caused bounce's original builder
 *                         session, for the opt-in resume-preference dispatch. Unused by every other decision.
 *   `baseRefName`       — #3383: what `reconcile-core.mjs`'s STACKED-BASE CONFLICT branch compares against
 *                         `defaultBranch` to tell a PR stacked on another lane/PR (the drain will never land it,
 *                         whatever its labels say) apart from an ordinary conflict against `main`. Dropping it
 *                         silently sends every `conflicted` PR back through the pre-#3383 `owed-elsewhere` path.
 *   `files`             — #x9fbg1x-live-incident (2026-09-27): the PR's own already-changed files, carried on
 *                         every row (evidence, mirrors `body`) so `reconcile-fix-dispatch.mjs#planFixesFromReconcile`
 *                         can fence a no-declared-scope fix dispatch off the PR's REAL diff without a second,
 *                         separate `gh pr diff` call of its own (previously the ONLY way that fallback could
 *                         read the PR's files — see that file's own docblock for the live PR #2779 this fixes:
 *                         a genuine, rich diff silently read as empty whenever that separate call failed).
 *                         Costs nothing extra beyond this one query already paying for connection fields
 *                         (`labels`/`statusCheckRollup`/`comments`) — `files` is the same shape of field.
 */
// `isDraft` (draft-first PRs, operator-approved 2026-09-27) — the ONLY field this pass reads to tell a
// held-for-review draft apart from a ready-for-review one; `reconcile-core.mjs#planReconcile` reads it
// straight off each row (`pr.isDraft`) to gate review dispatch off drafts and to plan the `promote-draft`
// effect once a draft's required checks are green. Costs nothing extra beyond this one query, same as `files`
// above.
export const PR_LIST_JSON_FIELDS = 'number,title,headRefName,headRefOid,baseRefName,baseRefOid,labels,statusCheckRollup,mergeStateStatus,comments,body,files,isDraft,createdAt,isCrossRepository';

/** How many open PRs one pass reads. The board's own `OPEN_LIMIT` is 30; a reconciler that silently stopped at
 *  the default page would leave the overflow unowned, which is this item's defect wearing a smaller hat. */
export const PR_LIST_LIMIT = 200;

/** Attach commit evidence for missing dispositions and review:human mechanical-head advisory reruns. */
export function enrichPrsWithReviewEvidence(prs, { repo, readCommits = fetchPrCommits } = {}) {
  return prs.map(pr => {
    if (!Array.isArray(pr.labels)) return pr;
    const labels = pr.labels.map(l => typeof l === 'string' ? l : l?.name);
    if (!labels.includes('review:human') && labels.some(label => label?.startsWith('review:'))) return pr;
    return { ...pr, state: pr.state ?? 'OPEN',
      commits: readCommits(repo, pr.number, { headRefName: pr.headRefName, headRefOid: pr.headRefOid, baseRefName: pr.baseRefName, baseRefOid: pr.baseRefOid }) };
  });
}

/**
 * we:scripts/conveyor/reconcile-pass.mjs#defaultReadPrs — the OPEN-PR discovery query. `exec` is injectable so
 * the argv is assertable with no `gh` on PATH and no credential.
 * @param {{exec?:Function, repo?:string|null}} [o]
 * @returns {Array<object>}
 */
/** `PR_LIST_JSON_FIELDS` minus `author`: `author` is not a snapshot field, so asking for it made EVERY production read
 *  bypass the shared paged snapshot and run a heavy 200-row `gh pr list` (HTTP 504 all day, 2026-11-03). */
export const SNAPSHOT_LIST_FIELDS = [...PR_LIST_JSON_FIELDS.split(',').filter(f => f !== 'author'), 'rowsHead', 'rowsComplete'].join(',');
const pagedHeavyCache = new Map();
/** A `fresh` read may reuse a cached heavy read (comments/body/files) only if it was taken AFTER its PR's `updatedAt`
 *  second had ended: updatedAt has 1 s granularity, so a comment posted in the same second as a cached read would leave
 *  updatedAt unchanged and stay invisible (a stand-down missed after the planner's baseline probe).
 *  The proof uses SERVER timestamps only (never the local clock, which may be skewed against GitHub's): each newly
 *  fetched entry is stamped `serverSeenMs` = the newest `updatedAt` in the same listing that preceded its heavy read.
 *  Server time was therefore at least that value when the heavy read ran, so the entry is settled iff
 *  `serverSeenMs - updatedAt >= FRESH_SETTLE_MS`. No stamp (a legacy or injected entry) fails closed: re-fetched. */
export const FRESH_SETTLE_MS = 2000;
export function stampServerSeen(prior, next, rows) {
  const seen = Math.max(...(rows || []).map(r => Date.parse(r?.updatedAt)).filter(Number.isFinite));
  if (!Number.isFinite(seen)) return next;
  return Object.fromEntries(Object.entries(next || {}).map(([n, e]) =>
    [n, e && e !== prior?.[n] && !Number.isFinite(e.serverSeenMs) ? { ...e, serverSeenMs: seen } : e]));
}
export function settledHeavyCache(cache) {
  return Object.fromEntries(Object.entries(cache || {}).filter(([, e]) => Number.isFinite(e?.serverSeenMs)
    && Number.isFinite(Date.parse(e?.updatedAt)) && e.serverSeenMs - Date.parse(e.updatedAt) >= FRESH_SETTLE_MS));
}
const authorByPr = new Map();

/** An immutable per-PR fact (author), read through the ETag-cached REST reader and remembered in-process.
 *  Shape matches `gh pr list --json author`. A failed/empty read FAILS CLOSED (the 5xx retry wrapper covers a transient one). */
/** Bounds on ONE read's author lookups: the read runs synchronously inside the daemon's event loop, so it may never
 *  wait on dozens of gh slots (live 2026-11-03 17:23 ET: a tick wedged for 18 minutes). Past either bound the read
 *  is deferred (retry next tick); lookups already done stay memoised, so ticks converge. */
/** The per-call timeout (AUTHOR_LOOKUP_TIMEOUT_MS) kills `gh` (execFileSync: code ETIMEDOUT).
 *  That says nothing about the PR: it defers the read exactly like a slot throttle, it is no hard failure. */
export function isGhCallTimeout(e) {
  if (!e) return false;
  if (e.code === 'ETIMEDOUT') return true; // execFileSync's own timeout marker; a bare SIGKILL (OOM, operator) is NOT a timeout
  return /\b(ETIMEDOUT|timed out|Client\.Timeout|context deadline exceeded)\b/i.test(`${e.message ?? ''}\n${e.stderr ?? ''}`);
}
export const AUTHOR_LOOKUP_BUDGET = 16;
export const AUTHOR_LOOKUP_DEADLINE_MS = 12_000;
export const AUTHOR_LOOKUP_TIMEOUT_MS = 8_000;

// A PR's author never changes, so resolved authors are also persisted (host-shared, next to the PR snapshot): one-shot
// pass processes (smokes, CLI passes) start cold every time and would otherwise never converge under the per-read budget.
const authorFile = () => (prSnapshotEnabled(process.env) ? join(prSnapshotDir(process.env), 'pr-authors.json') : null);
let authorsLoaded = false;
let authorSaveWarned = false;
function loadAuthors() {
  if (authorsLoaded) return;
  authorsLoaded = true;
  const f = authorFile();
  if (!f) return;
  try { for (const [k, v] of Object.entries(JSON.parse(readFileSync(f, 'utf8')))) if (v?.login && !authorByPr.has(k)) authorByPr.set(k, v); } catch { /* none yet */ }
}
function saveAuthors() {
  const f = authorFile();
  if (!f) return;
  try { mkdirSync(dirname(f), { recursive: true }); const tmp = `${f}.${process.pid}.tmp`; writeFileSync(tmp, JSON.stringify(Object.fromEntries(authorByPr))); renameSync(tmp, f); }
  catch (e) {
    // Not fatal for this read, but one-shot passes depend on this file to converge under the lookup budget: say so (once).
    if (!authorSaveWarned) { authorSaveWarned = true; console.error(`reconcile-pass: author memo not persisted (${String(e?.message ?? e).split('\n')[0]}) — cold passes may defer until it is writable`); }
  }
}

export function withRestAuthors(rows, { readOnly = false, repo, readRest = ghRestGetJson, budget = AUTHOR_LOOKUP_BUDGET, deadlineMs = AUTHOR_LOOKUP_DEADLINE_MS, now = () => Date.now() } = {}) {
  if (!repo) return rows;
  loadAuthors();
  const startedAt = now();
  let lookups = 0;
  let unreadable = null;
  // One author that cannot be read leaves that row marked (the planner holds it) and the rest of the list goes on.
  // When no row at all has an author, the read itself fails, as before.
  const withoutAuthor = (pr, error) => {
    unreadable = error;
    return { ...pr, authorUnreadable: true, requestOwner: 'unknown' };
  };
  const out = rows.map(pr => {
    if (pr?.author || !Number.isInteger(pr?.number)) return pr;
    const key = `${repo}#${pr.number}`;
    if (!authorByPr.has(key)) {
      if (lookups >= budget || now() - startedAt >= deadlineMs) {
        throw Object.assign(new Error(`author lookups for ${repo} over budget (${lookups} done) — deferring the read`), { authorLookupDeferred: true });
      }
      lookups++;
      let u;
      try { u = readRest(`repos/${repo}/pulls/${pr.number}`, { context: repo, op: 'pr author (reconcile)', ...(readOnly ? { env: { ...process.env, WE_GH_ETAG_CACHE: '0' } } : {}), execOpts: { timeout: AUTHOR_LOOKUP_TIMEOUT_MS } })?.json?.user; }
      catch (cause) {
        // A gh SLOT throttle (no slot within the wait, not a server failure) defers the WHOLE read: never accept the row
        // without its author, never hard-fail — the tick retries next time. A genuine 4xx / missing login still fails closed.
        if (isGhThrottled(cause) || isGhCallTimeout(cause)) throw Object.assign(new Error(`author lookup of ${key} throttled or timed out — deferring the read`, { cause }), { authorLookupDeferred: true });
        return withoutAuthor(pr, Object.assign(new Error(`author of ${key} unreadable — refusing to accept the row without it`, { cause }), { code: 'pr-author-unreadable', stderr: cause?.stderr }));
      }
      if (!u?.login) return withoutAuthor(pr, Object.assign(new Error(`author of ${key} missing from the REST response — refusing to accept the row without it`), { code: 'pr-author-unreadable' }));
      authorByPr.set(key, { login: u.login, is_bot: u.type === 'Bot', ...(typeof u.type === 'string' && typeof u.id === 'number' ? { type: u.type, id: u.id } : {}) });
      if (!readOnly) saveAuthors();
    }
    const author = authorByPr.get(key);
    return { ...pr, author };
  });
  if (unreadable) {
    if (!out.some(pr => pr?.author)) throw unreadable;
    for (const pr of out) if (pr?.authorUnreadable) console.error(`reconcile-pass: ${repo}#${pr.number} held: its author could not be read; the next pass reads again`);
  }
  for (const flag of ['sampled', 'discoveryIncomplete']) if (rows[flag] === true) Object.defineProperty(out, flag, { value: true }); // .map drops non-enumerable flags
  return out;
}

/**
 * Stamp whose request each row is, for the planner. A row that already carries the account's number and type, and
 * whether it is a fork, costs nothing; otherwise the author comes from the memoised REST read above.
 */
export function stampRequestOwner(rows, o) {
  if (!Array.isArray(rows)) return rows;
  const startedAt = Date.now();
  let lookups = 0;
  const { readRest = ghRestGetJson } = o;
  // Only a real read counts against the limit, so rows whose author is remembered never crowd out the later ones.
  const read = pr => {
    try {
      return withRestAuthors([{ ...pr, author: undefined }], { ...o, budget: AUTHOR_LOOKUP_BUDGET - lookups,
        deadlineMs: AUTHOR_LOOKUP_DEADLINE_MS - (Date.now() - startedAt), readRest: (...args) => { lookups++; return readRest(...args); } })[0];
    } catch { return pr; } // unknown; read again next pass
  };
  const out = rows.map(row => {
    let pr = row;
    // The list read of this same pass already found this author unreadable: not asked twice.
    if (pr?.authorUnreadable) return { ...pr, requestOwner: 'unknown' };
    // The rows of a shared list carry no account facts; a failed or over-budget read leaves such a row unknown.
    if (!accountFacts(pr)) {
      const before = lookups;
      pr = read(pr);
      // A remembered author without number or type (saved by an older run) is forgotten and read again at once.
      const lacking = () => typeof pr.author?.id !== 'number' || typeof pr.author?.type !== 'string';
      if (lacking()) {
        authorByPr.delete(`${o.repo}#${pr.number}`);
        if (lookups === before) pr = read(pr);
        if (lacking()) authorByPr.delete(`${o.repo}#${pr.number}`);
      }
    }
    return { ...pr, requestOwner: requestOwner(pr) };
  });
  for (const flag of ['sampled', 'discoveryIncomplete']) if (rows[flag] === true) Object.defineProperty(out, flag, { value: true });
  return out;
}

export function defaultReadPrs(options = {}) {
  const rows = readOpenPrRows(options);
  const { exec = execFileSyncThrottled, repo = null, attributionRepo = repo, readRest = ghRestGetJson, readOnly = false,
    stampOwner = !isUnderTest() } = options;
  // Only the production read is stamped: under test, or with an injected `exec`, the rows are the test's own.
  if (!stampOwner || exec !== execFileSyncThrottled || !(repo ?? attributionRepo)) return rows;
  return stampRequestOwner(rows, { repo: repo ?? attributionRepo, readRest, readOnly });
}

function readOpenPrRows({ exec = execFileSyncThrottled, repo = null, readCommits = fetchPrCommits, attributionRepo = repo, readComments, factCache = null,
  readShared = readSharedOpenPrs, listPaged = listOpenPrsPagedHydrated, readRest = ghRestGetJson, retryOpts = {},
  // `fresh`: skip the host-shared snapshot (valid ~75 s, may predate the caller's own baseline probe) but still read small
  // pages — never the heavy 200-row `gh pr list`. The fix daemon plans from such a read.
  fresh = false, readOnly = false, step = (_name, fn) => fn() } = {}) {
  const accounts = args => JSON.parse(String(exec('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 60_000, maxBuffer: 64 * 1024 * 1024 })));
  const enrichFresh = (rows, extra = {}) => enrichPrsWithCompleteComments(enrichPrsWithReviewEvidence(rows, { repo: attributionRepo, readCommits: (slug, number, opts) => readCommits(slug, number, { ...opts, ...(exec !== execFileSyncThrottled ? { exec: args => exec('gh', args) } : {}), ...(readOnly ? { git: readOnlyGitExec } : {}) }) }), { repo: attributionRepo ?? repo, accounts, ...(readComments ? { readComments } : {}), ...extra });
  const enrich = rows => step('planner-cache-diff', () => {
    if (readOnly || factCache?.mode !== 'shadow') return enrichFresh(rows);
    const out = [];
    for (const pr of rows) {
      const key = prFactKey({ ...pr, repo: attributionRepo ?? repo });
      let freshPr;
      const { shadow } = readThroughShadow({
        cache: factCache, key,
        // Keep time-sensitive annotations outside the stored heavy-read facts.
        readFresh: () => {
          const hydrated = enrichFresh([pr], { annotate: row => row });
          if (hydrated.length !== 1) return { discoveryIncomplete: true };
          freshPr = hydrated[0];
          const { commits, comments, commentsComplete } = freshPr;
          return { repo: attributionRepo ?? repo, number: pr.number,
            ...(commits !== undefined ? { commits } : {}),
            ...(comments !== undefined ? { comments } : {}),
            ...(commentsComplete !== undefined ? { commentsComplete } : {}) };
        },
        complete: row => rows.discoveryIncomplete !== true && !rows.deferred
          && !pr.discoveryIncomplete && !pr.deferred && !pr.readFailed && !pr['read-failed']
          && !['deferred-low-budget', 'read-failed'].includes(pr.outcome)
          && row.discoveryIncomplete !== true
          && (!Object.hasOwn(freshPr ?? {}, 'commits') || Array.isArray(freshPr.commits)),
      });
      if (!shadow.same) console.error(`planner-cache-diff ${JSON.stringify({ repo: attributionRepo ?? repo, number: pr.number, diffs: shadow.diffs })}`);
      if (!freshPr) continue;
      // Annotate only the fresh hydrated row; the cache never supplies planner input.
      const annotated = enrichPrsWithCompleteComments([freshPr], {
        repo: attributionRepo ?? repo, readComments: () => freshPr.comments,
      });
      out.push(...annotated);
    }
    if (rows.discoveryIncomplete === true || out.length !== rows.length) Object.defineProperty(out, 'discoveryIncomplete', { value: true });
    return out;
  });
  // #gh-graphql-budget — read the host-shared open-PR snapshot (one right-sized list per repo per TTL for the
  // whole fleet) instead of a private `gh pr list`; null = not applicable (tests, cwd repo) → the direct read below.
  // Production path: ONE retried read (shared snapshot, else small pages) — a 502/503/504 is retried with backoff and a
  // persistent failure THROWS (and raises a `gh-list-failed` event), it never reads as an empty list / "0 owed".
  const direct = () => {
    const argv = ['pr', 'list', '--state', 'open', '--limit', String(PR_LIST_LIMIT), '--json', PR_LIST_JSON_FIELDS];
    if (repo) argv.push('--repo', repo);
    // #x5n4zn3 — was bare (no timeout).
    const out = exec('gh', argv, {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024,
      timeout: resolveChildTimeoutMs(), killSignal: 'SIGKILL',
      throttle: { deferrable: true }, // this reader checks isGhDeferred below
    });
    if (isGhDeferred(out)) return JSON.parse(String(out));
    const parsed = parseListOutput(out, { repo });
    // A full page means the inventory may be capped: refuse it rather than plan as if the overflow did not exist.
    if (parsed.length >= PR_LIST_LIMIT) throw Object.assign(new Error(`open-PR list${repo ? ` for ${repo}` : ''} hit the ${PR_LIST_LIMIT} cap — refusing a possibly partial inventory`), { code: 'pr-list-truncated' });
    // `gh pr list` rollups carry no posting app; the planner's external-check exemption needs it (#6926). An unreadable
    // `gh api` answer leaves the app empty (fail closed).
    return resolveCheckAppsByCommit({ repo, rows: parsed, exec });
  };
  if (exec === execFileSyncThrottled && repo) {
    const usePaged = fresh || prSnapshotEnabled(process.env) || listPaged !== listOpenPrsPagedHydrated;
    let listed;
    try { listed = withListRetry(() => {
      const shared = fresh ? null : readShared({ repo, fields: SNAPSHOT_LIST_FIELDS, allowDeferred: true, ...(readOnly ? { cacheOnly: true } : {}) });
      if (shared) {
        // A declared smoke sample (WE_PR_SNAPSHOT_SAMPLE or a rebuild-smoke child) is accepted; a sample flag in a live read is not.
        if (shared.sampled === true && !sampleContextDeclared(process.env)) throw Object.assign(new Error(`open-PR snapshot for ${repo} is a sample but no sample is declared — refusing a partial inventory`), { code: 'pr-list-truncated' });
        if (shared.discoveryIncomplete === true) throw Object.assign(new Error(`open-PR snapshot for ${repo} is truncated — refusing a partial inventory`), { code: 'pr-list-truncated' });
        return Array.isArray(shared) ? withRestAuthors(shared, { repo, readRest, readOnly }) : shared; // author lookups sit INSIDE the retried read
      }
      if (!usePaged) return direct(); // snapshot explicitly disabled (opt-out / hermetic tests): the legacy direct read, no author fill
      const paged = listPaged({ repo, exec, paging: resolvePrListPaging(), heavyFields: ['comments', 'body', 'files'],
        cache: fresh ? settledHeavyCache(pagedHeavyCache.get(repo)) : (pagedHeavyCache.get(repo) || {}), maxRows: PR_LIST_LIMIT, execOpts: { throttle: { op: 'pr list (reconcile page)' } } });
      pagedHeavyCache.set(repo, stampServerSeen(pagedHeavyCache.get(repo), paged.cache, paged.rows));
      // A capped inventory is incomplete discovery: fail loudly rather than plan as if the omitted PRs did not exist.
      if (paged.truncated) throw Object.assign(new Error(`open-PR list for ${repo} truncated at ${PR_LIST_LIMIT} rows (${paged.totalCount} open) — refusing a partial inventory`), { code: 'pr-list-truncated' });
      // The page reader trusts GitHub's own totalCount only loosely: fewer rows than it reported is a partial inventory.
      assertInventoryComplete({ repo, rows: paged.rows, totalCount: paged.totalCount, truncated: paged.truncated });
      return withRestAuthors(paged.rows, { repo, readRest, readOnly });
    }, { repo, op: 'reconcile-pr-list', ...retryOpts, ...(readOnly ? { persist: false, onEvent: () => {} } : {}) }); } catch (e) {
      if (e?.authorLookupDeferred) return { outcome: 'deferred-low-budget', deferred: true, priority: 'background', reason: 'author-lookup-throttled', message: String(e.message) };
      throw e;
    }
    if (!Array.isArray(listed)) return listed;
    return enrich(listed);
  }
  if (exec === execFileSyncThrottled) { const shared = readSharedOpenPrs({ repo, fields: SNAPSHOT_LIST_FIELDS, allowDeferred: true, ...(readOnly ? { cacheOnly: true } : {}) }); if (shared) return Array.isArray(shared) ? enrich(shared) : shared; }
  const rows = direct();
  return Array.isArray(rows) ? enrich(rows) : rows;
}

/** UNCACHED `claude agents --json` status for one row's sessionId, or null when unreadable/absent (fail closed). */
export function freshAgentStatus(row, exec = execFileSync) {
  try {
    const rows = JSON.parse(String(exec('claude', ['agents', '--json'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 8 * 1024 * 1024, timeout: 30_000, killSignal: 'SIGKILL' }) || '[]'));
    const hit = Array.isArray(rows) ? rows.find((r) => r?.sessionId && r.sessionId === row?.sessionId) : null;
    return hit && typeof hit.status === 'string' ? hit.status : null;
  } catch { return null; }
}

/** The reconcile-only idle-finished reader: opts in to the idle-row override with the full 3x hung pending-call grace
 *  and an UNCACHED status read (R810); the session reaper never passes these opts. */
export function makeReconcileIdleFinishedInfoFor({ hungThresholdMs, exec = execFileSync } = {}) {
  return (a, n, t) => readIdleFinishedInfo(a, n, t, {
    trustIdleRow: true, pendingGraceMs: hungThresholdMs * PENDING_CALL_GRACE_MULTIPLIER, freshStatusFor: (row) => freshAgentStatus(row, exec),
  });
}

/**
 * we:scripts/conveyor/reconcile-pass.mjs#defaultReadAgents — the live-session listing. A THIN DELEGATION to
 * `defaultListAgents` (`we:scripts/operations/dispatch-lane-io.mjs`), not a second builder of the same argv: one
 * caller asking `claude agents --json` a different way than another is precisely the drift that makes two halves
 * of one chain disagree about what is alive.
 * ALSO runs {@link markHungSessions} (epic #3383 continuation) after the self-reported-done pre-pass, so a
 * session neither `state: 'done'` nor self-reported but whose OWN transcript file has gone stale (per
 * `we:scripts/conveyor/hung-session.mjs`) also stops reading as `live-process` in {@link
 * planReconcile}/`assessLiveness` — the mechanical backstop for exactly the case a crashed review agent's
 * unreported infra failure leaves behind (`review-agent-brief.md`'s "report done on exit" is prose, and prose
 * is not guaranteed to run).
 * THEN runs {@link markAuthExpiredSessions} (live incident, night of 2026-09-25/26 ET) after that, so a
 * session whose OWN transcript shows the Claude CLI's own auth-failure (see that function's own doc for the
 * full incident) ALSO stops reading as `live-process` — this one catches the failure the INSTANT it shows in
 * the transcript, rather than waiting out the generic hung-transcript threshold.
 * FINALLY (both epic #3383/#4075) runs {@link markIdleFinishedSessions} (live incident PR #2724, 2026-09-26)
 * — a backstop for EVERY kind, not only the ones with a completion-record schema: a session whose last
 * assistant turn has genuinely ENDED (no pending tool call) and has sat idle past a short threshold is
 * treated as finished, in case a brief forgets to report its own completion the way `fix-agent-ci-brief.md`
 * did — AND {@link markBgIsolationStalls} (#x9fbg1x, live incident `fix-2748`/`fix-2770`, 2026-09-26), which
 * gives a session `assessLiveness` already reports `awaiting-permission` a MORE SPECIFIC reason when its own
 * transcript shows Claude Code's own background-session worktree-isolation guard refusal — see
 * `we:scripts/conveyor/bg-isolation-stall.mjs`'s own header. Cheap: it reads a transcript only for a session
 * already classified `awaiting-permission`, never for the common live/finished case.
 * @param {{exec?:Function, env?:object, completionFor?:Function, hungInfoFor?:Function, authExpiredInfoFor?:Function, idleFinishedInfoFor?:Function, bgIsolationStallInfoFor?:Function, now?:number, hungThresholdMs?:number, idleFinishedThresholdMs?:number, listJobs?:Function}} [o]
 *   `listJobs` (x26lw6u) defaults to the live review-job rows; a test injects `() => []` or fakes.
 * @returns {Array<object>}
 */
export function defaultReadAgents({
  exec = execFileSync, env = process.env, completionFor = tryReadCompletion,
  hungInfoFor = readHungInfo, now = Date.now(), hungThresholdMs = resolveHungThresholdMs(env),
  authExpiredInfoFor = readClaudeAuthExpiredInfo,
  idleFinishedInfoFor = makeReconcileIdleFinishedInfoFor({ hungThresholdMs, exec }), idleFinishedThresholdMs = resolveIdleFinishedThresholdMs(env),
  bgIsolationStallInfoFor = readBgIsolationStallInfo,
  listJobs = undefined, readOnly = false,
} = {}) {
  // x26lw6u — a review now runs as a JOB (`we:scripts/operations/review-job.mjs`), not a `claude --bg` session,
  // so it has no listing row of its own. Its live job record is merged in as a row of the same shape (name
  // `review-<pr>`, `state: 'working'`, `pid`) — `bindAgents` then binds it by name and `assessLiveness` reads its
  // pid, so a PR with a review job in flight is refused `live-process` exactly as a live review session was.
  const listed = listAgentsWithReviewJobs({ listAgents: () => defaultListAgents({ exec, env: readOnly ? { ...env, WE_CLAUDE_AGENTS_CACHE_TTL_MS: '0' } : env }), listJobs, ...(readOnly ? { readOnly: true } : {}) });
  // xpb0zyq — a session that already wrote its own completion record is finished, whatever the listing says.
  const selfReported = markSelfReportedDone(Array.isArray(listed) ? listed : [], completionFor, now, { infraCooloffMs: resolveInfraRetryCooloffMs(env), transientCooloffMs: resolveInfraTransientCooloffMs(env) });
  // #3383 continuation — a session whose OWN transcript has gone stale is finished too, self-report or not.
  const hungMarked = markHungSessions(selfReported, hungInfoFor, now, hungThresholdMs);
  // Live incident fix, night of 2026-09-25/26 ET — a session whose OWN transcript shows the Claude CLI's own
  // auth failure is finished too, whatever the listing's `state`/pid say.
  const authMarked = markAuthExpiredSessions(hungMarked, authExpiredInfoFor);
  // #4075/xg7m2wq, live incident PR #2724, 2026-09-26 — the general backstop for EVERY kind: a session whose
  // last assistant turn has fully ended (no pending tool call) and has sat idle past a short threshold is
  // finished too, in case its own brief forgot to report completion the way `fix-agent-ci-brief.md` did.
  const idleMarked = markIdleFinishedSessions(authMarked, idleFinishedInfoFor, now, idleFinishedThresholdMs);
  // #x9fbg1x — LAST: only ever adds a clearer reason to a row already `awaiting-permission`, so running it
  // after every other pre-pass (which can only ever REMOVE a session from `live-process` contention, never add
  // `awaiting-permission`) is safe regardless of ordering.
  return preserveIncomplete(listed, markBgIsolationStalls(idleMarked, bgIsolationStallInfoFor));
}

/**
 * we:scripts/conveyor/reconcile-pass.mjs#resolveLaneHead — `git -C <cwd> rev-parse HEAD`, or `null`.
 *
 * FAILS TO `null`, NEVER TO A GUESS. A cwd that is not a git checkout, was deleted under a live session, or is
 * simply unreadable produces `null`, and `bindAgents` then binds NOTHING for that session. That direction is the
 * safe one only because of what sits behind it: an unbound session cannot suppress a dispatch, and a PR that is
 * genuinely being worked will still be caught by any OTHER session bound to it. The unsafe direction would be
 * defaulting to a sha, which would bind arbitrary sessions to arbitrary PRs.
 * @param {string} cwd
 * @param {Function} [exec]
 * @returns {string|null}
 */
export function resolveLaneHead(cwd, exec = execFileSync) {
  if (!cwd) return null;
  try {
    const out = exec('git', ['-C', cwd, 'rev-parse', 'HEAD'], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 10_000,
    });
    const sha = String(out || '').trim();
    return sha || null;
  } catch {
    return null;
  }
}

/**
 * we:scripts/conveyor/reconcile-pass.mjs#probePid — `process.kill(pid, 0)`, three-valued.
 *
 * `true` = a live process. `false` = ESRCH or a dead identity (gone, zombie, or stored identity mismatch).
 * `null` = invalid input or unreadable evidence. Unknown refuses lane reuse rather than reporting death.
 * EPERM establishes existence but still requires the identity probe.
 * @param {*} pid
 * @param {Function} [kill]
 * @param {Function} [identity]
 * @returns {boolean|null}
 */
export function probePid(pid, kill = (p, s) => process.kill(p, s), identity = pidIdentity, { startedBy = null } = {}) {
  if (!Number.isInteger(pid) || pid <= 0) return null;
  try {
    kill(pid, 0);
  } catch (e) {
    if (e && e.code === 'ESRCH') return false;
    if (e?.code !== 'EPERM') return null;
  }
  try { return (Number.isFinite(startedBy) ? identity(pid, { startedBy }) : identity(pid)).alive; } catch { return null; }
}

/**
 * we:scripts/conveyor/reconcile-pass.mjs#enrichAgents — attach the two facts the listing cannot carry
 * (`laneHeadOid`, `pidAlive`) to each session entry, leaving every field the tool DID return untouched.
 *
 * `pidAlive` is OMITTED, not set to `null`, when the probe could not answer — an absent key and an explicit
 * `null` mean the same thing to the core (`!== false` ⇒ unknown), and omitting keeps the enriched record a
 * faithful superset of what `claude agents --json` actually returned.
 * @param {Array<object>} agents
 * @param {{readLaneHead?:Function, probe?:Function}} [io]
 * @returns {Array<object>}
 */
/** Array transformations must retain unreadable worker evidence. */
function preserveIncomplete(source, target) {
  if (source && Object.hasOwn(source, 'incomplete') && !Object.hasOwn(target, 'incomplete')) {
    Object.defineProperty(target, 'incomplete', { value: source.incomplete });
  }
  return target;
}

export function enrichAgents(agents, { readLaneHead = resolveLaneHead, probe = probePid } = {}) {
  const headCache = new Map();
  return preserveIncomplete(agents, (Array.isArray(agents) ? agents : []).map((a) => {
    const cwd = String(a?.cwd ?? '');
    if (cwd && !headCache.has(cwd)) headCache.set(cwd, readLaneHead(cwd));
    const alive = probe(Number.isInteger(a?.pid) ? a.pid : null, undefined, undefined,
      { startedBy: holderStartedBy(a, startedAtMs) });
    const { pidAlive: previousPidAlive, ...fresh } = a;
    return {
      ...fresh,
      laneHeadOid: cwd ? headCache.get(cwd) : null,
      ...(alive === null ? {} : { pidAlive: alive }),
    };
  }));
}

/**
 * we:scripts/conveyor/reconcile-pass.mjs#durableCountsFrom — the restart-surviving attempt count per PR, read
 * back off each PR's own comment thread with `countRearmComments`. The count IS PR state; no parallel store
 * exists and none is created (#2612).
 * @param {Array<object>} prs
 * @returns {object} `{ [prNumber]: n }`
 */
export function durableCountsFrom(prs) {
  const out = {};
  for (const pr of Array.isArray(prs) ? prs : []) {
    const n = Number(pr?.number);
    if (Number.isInteger(n) && n > 0) out[n] = countRearmComments(pr?.comments);
  }
  return out;
}

/**
 * we:scripts/conveyor/reconcile-pass.mjs#defaultReadMainRuns — `main`'s own recent run history for one
 * workflow, the ONE read `we:scripts/conveyor/main-red-recovery.mjs#computeMainRedWindows` needs. `exec` is
 * injectable so the argv is assertable with no `gh` on PATH.
 * @param {{exec?:Function, repo?:string|null, branch?:string, workflowName?:string, limit?:number}} [o]
 * @returns {Array<object>}
 */
export function defaultReadMainRuns({
  exec = execFileSyncThrottled, repo = null, branch = 'main', workflowName = DEFAULT_MAIN_WORKFLOW_NAME, limit = 100,
} = {}) {
  // `headSha` (added landing-freeze fix, 2026-09-27) — the one extra field `latestCompletedMainRun` needs to
  // name WHICH commit `main`'s own latest verdict belongs to, so `defaultReadMainLatestCheckRuns` below can read
  // that commit's own per-check conclusions. Purely additive: `computeMainRedWindows` ignores fields it doesn't
  // read, so every existing caller of this function sees byte-identical behaviour.
  const argv = ['run', 'list', '--branch', branch, '--limit', String(limit), '--json', 'databaseId,conclusion,status,createdAt,updatedAt,workflowName,headSha'];
  if (repo) argv.push('--repo', repo);
  const out = exec('gh', argv, {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 16 * 1024 * 1024,
    timeout: resolveChildTimeoutMs(), killSignal: 'SIGKILL',
  });
  if (isGhDeferred(out)) return JSON.parse(String(out));
  const parsed = JSON.parse(String(out || '[]'));
  const runs = (Array.isArray(parsed) ? parsed : []).filter((r) => r?.workflowName === workflowName);
  // Outage fix: a `failure` run whose only red jobs were cancelled / had no runner is NOT "main is red". Annotate it
  // (bounded: only recent completed `failure` runs, read failures leave the run counted red, the safe direction).
  let reads = 0;
  return runs.map((r) => {
    if (String(r?.conclusion).toLowerCase() !== 'failure' || !r.databaseId || reads >= 10) return r;
    reads++;
    try {
      const slug = repo ?? '{owner}/{repo}';
      const page = JSON.parse(String(exec('gh', ['api', `repos/${slug}/actions/runs/${r.databaseId}/jobs?per_page=100`], {
        encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 16 * 1024 * 1024,
        timeout: resolveChildTimeoutMs(), killSignal: 'SIGKILL',
      })));
      const jobs = page?.jobs;
      // Only the first page is read, so the inventory must be provably COMPLETE: a real failure on a later page would
      // otherwise be invisible and the run wrongly judged infra-only. An unverifiable or truncated inventory stays red.
      const complete = Array.isArray(jobs) && Number.isInteger(page.total_count) && page.total_count === jobs.length;
      if (!complete) return r;
      // xd3dkzx — each job's own verdict (job name = check name), so recovery can be judged per failing check
      // (`main-red-recovery.mjs#isMainRecoveredForCheck`). Only from a COMPLETE inventory: absence then means
      // "did not run"; a truncated/unread page leaves no map, which that predicate reads as "not recovered".
      // Duplicate job names (matrix / reusable workflows): any non-success wins, so a later green never hides a red.
      const checkConclusions = {};
      for (const j of jobs) {
        if (!j?.name) continue;
        const c = String(j.conclusion ?? '');
        if (!(j.name in checkConclusions) || checkConclusions[j.name] === 'success') checkConclusions[j.name] = c;
      }
      return isInfraCancelledOnlyRun(jobs) ? { ...r, infraCancelledOnly: true, checkConclusions } : { ...r, checkConclusions };
    } catch { return r; }
  });
}

/**
 * we:scripts/conveyor/reconcile-pass.mjs#defaultReadMainLatestCheckRuns — landing-freeze fix (2026-09-27):
 * `main`'s own latest completed run's per-check conclusions (`GET /repos/.../commits/<sha>/check-runs`'s
 * `check_runs`), the one read {@link isMainLatestCheckGreen}'s IO-shell callers need — see `main-red-recovery.mjs`'s
 * own "LANDING-FREEZE FIX" section header for why `mainRedWindows` alone cannot always tell.
 *
 * `repo: null` returns `[]` WITHOUT ever calling `exec` — mirrors `ci-red-recovery-watch.mjs
 * #defaultReadRequiredContexts`'s identical guard: with no repo slug there is no `{owner}/{repo}` to resolve a
 * commit against, and guessing one would risk reading a DIFFERENT repo's commit history. Best-effort otherwise:
 * ANY failure (no run has completed yet, no `gh`, a network hiccup) degrades to `[]` — never thrown — so one
 * bad read cannot break the whole pass; `isMainLatestCheckGreen` already treats an empty/absent list as "no
 * evidence" (never a guess in either direction).
 *
 * `mainRuns` (PR #2793 review) — `main`'s run list the caller ALREADY fetched for `mainRedWindows`; passed in,
 * no second `gh run list` is made. `?per_page=100` (same review): the endpoint's default page is 30 check-runs,
 * and a busy commit can carry more — a check pushed to page 2 would silently read as "never reported".
 * @param {{exec?:Function, repo?:string|null, branch?:string, workflowName?:string, readMainRuns?:Function,
 *   mainRuns?:(Array<object>|null)}} [o]
 * @returns {Array<object>}
 */
export function defaultReadMainLatestCheckRuns({
  exec = execFileSyncThrottled, repo = null, branch = 'main', workflowName = DEFAULT_MAIN_WORKFLOW_NAME,
  readMainRuns = defaultReadMainRuns, mainRuns = null,
} = {}) {
  if (!repo) return [];
  try {
    const runs = Array.isArray(mainRuns) ? mainRuns : readMainRuns({ exec, repo, branch, workflowName });
    const latest = latestCompletedMainRun(runs);
    if (!latest?.headSha) return [];
    return readCommitCheckRuns(latest.headSha, { exec, repo });
  } catch {
    return [];
  }
}

// One commit's check-runs (`GET /repos/.../commits/<sha>/check-runs`), 100 per page, optionally narrowed to one
// check name. THROWS on failure — each caller decides what "unread" means for it.
function readCommitCheckRuns(sha, { exec, repo, checkName = null }) {
  const query = checkName ? `?check_name=${encodeURIComponent(checkName)}&per_page=100` : '?per_page=100';
  const out = exec('gh', ['api', `repos/${repo}/commits/${sha}/check-runs${query}`, '--jq', '.check_runs'], {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 16 * 1024 * 1024,
    timeout: resolveChildTimeoutMs(), killSignal: 'SIGKILL',
  });
  if (isGhDeferred(out)) return JSON.parse(String(out));
  const parsed = JSON.parse(String(out || '[]'));
  return Array.isArray(parsed) ? parsed : [];
}

/**
 * we:scripts/conveyor/reconcile-pass.mjs#defaultReadMainGreenFixFacts — PR #2793 review: the per-PR evidence
 * `main-red-recovery.mjs#isMainGreenFixOwed` needs before "green on main now" may excuse a failure:
 *   - `prContainsMainGreenSha` — does `headSha` already contain `greenSha` (`compare/<greenSha>...<headSha>`'s
 *     own `behind_by === 0`)?
 *   - `mergeBaseCheckRuns` — `checkName`'s check-runs at that compare's `merge_base_commit` (only read when the
 *     PR does NOT contain `greenSha`; otherwise the answer is already "not owed").
 *   - `mergeBaseRunConclusion` — the merge base's own `CI` push-run conclusion, read only when the check has no
 *     real result there (absent / `skipped`), so a cancelled run is never mistaken for "main never ran it".
 * Best-effort: no repo/sha/name, or ANY failure, yields `null` for what could not be read — which
 * `isMainGreenFixOwed` treats as no evidence, so ci-heal keeps the PR. Never thrown.
 * @param {string} headSha
 * @param {{exec?:Function, repo?:string|null, greenSha?:string|null, checkName?:string|null, workflowName?:string}} [o]
 * @returns {{prContainsMainGreenSha:(boolean|null), mergeBaseCheckRuns:(Array<object>|null), mergeBaseRunConclusion:(string|null)}}
 */
export function defaultReadMainGreenFixFacts(headSha, {
  exec = execFileSyncThrottled, repo = null, greenSha = null, checkName = null, workflowName = DEFAULT_MAIN_WORKFLOW_NAME,
} = {}) {
  const none = { prContainsMainGreenSha: null, mergeBaseCheckRuns: null, mergeBaseRunConclusion: null };
  if (!repo || !headSha || !greenSha || !checkName) return none;
  let behindBy;
  let mergeBase;
  try {
    const out = exec('gh', [
      'api', '--method', 'GET', `repos/${repo}/compare/${greenSha}...${headSha}`,
      '--jq', '{behind_by: .behind_by, merge_base: .merge_base_commit.sha}',
    ], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: resolveChildTimeoutMs(), killSignal: 'SIGKILL' });
    const parsed = JSON.parse(String(out || '{}'));
    behindBy = Number(parsed?.behind_by);
    mergeBase = parsed?.merge_base || null;
  } catch {
    return none;
  }
  if (!Number.isFinite(behindBy)) return none;
  if (behindBy === 0) return { ...none, prContainsMainGreenSha: true };
  if (!mergeBase) return { ...none, prContainsMainGreenSha: false };
  let mergeBaseCheckRuns;
  try {
    mergeBaseCheckRuns = readCommitCheckRuns(mergeBase, { exec, repo, checkName });
  } catch {
    return { ...none, prContainsMainGreenSha: false };
  }
  // No real result for the check at the base (absent / `skipped`) only counts if main's own CI push run there
  // FINISHED un-cancelled — read only in that case (`isMainGreenFixOwed` point 3).
  const hasRealResult = mergeBaseCheckRuns.some((c) => c?.name === checkName && String(c?.conclusion || '').toLowerCase() !== 'skipped');
  const mergeBaseRunConclusion = hasRealResult ? null : readMainCiRunConclusion(mergeBase, { exec, repo, workflowName });
  return { prContainsMainGreenSha: false, mergeBaseCheckRuns, mergeBaseRunConclusion };
}

// The newest COMPLETED `workflowName` push run's conclusion at `sha`, or `null` (none completed / read failed).
function readMainCiRunConclusion(sha, { exec, repo, workflowName }) {
  try {
    const out = exec('gh', [
      'api', '--method', 'GET', `repos/${repo}/actions/runs?head_sha=${sha}&event=push&per_page=100`, '--jq', '.workflow_runs',
    ], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 16 * 1024 * 1024, timeout: resolveChildTimeoutMs(), killSignal: 'SIGKILL' });
    const runs = JSON.parse(String(out || '[]'));
    const completed = (Array.isArray(runs) ? runs : [])
      .filter((r) => r?.name === workflowName && String(r?.status).toLowerCase() === 'completed')
      .sort((a, b) => Date.parse(b?.updated_at || 0) - Date.parse(a?.updated_at || 0));
    return completed[0]?.conclusion ?? null;
  } catch {
    return null;
  }
}

/**
 * we:scripts/conveyor/reconcile-pass.mjs#defaultReadAheadBy — how many commits `base`'s current tip has that
 * `headSha` lacks (`GET /repos/.../compare/<headSha>...<base>`'s own `ahead_by`) — `0` once `headSha` already
 * contains `base`'s tip. CORRECTED mid-build from an earlier `gh run view --json attempt` design: live-measured
 * that rerunning a GitHub Actions run does NOT re-test against a refreshed `main` (same commit, same result),
 * so "has this PR been given a fresh look against current main" must be answered from the git graph itself, not
 * from a run's own retry counter — see `we:scripts/conveyor/main-red-recovery.mjs`'s file header for the full
 * story. `{owner}/{repo}` resolves from `repo` when given, else from this checkout's own git remote (mirrors
 * `we:scripts/conveyor/reconcile-fix-dispatch.mjs#fetchCardScopeAtRef`'s identical placeholder). Best-effort:
 * ANY failure (no `gh`, an unresolvable sha, a network hiccup) degrades to `null` — never thrown — so one bad
 * read cannot break the whole pass; `isPrCiFailureOwedRerun` already treats an unknown `aheadBy` as "not yet
 * refreshed" (the safe direction — see its own docblock).
 * @param {string} headSha
 * @param {{exec?:Function, repo?:string|null, base?:string}} [o]
 * @returns {number|null}
 */
export function defaultReadAheadBy(headSha, { exec = execFileSyncThrottled, repo = null, base = 'main' } = {}) {
  try {
    const endpoint = `repos/${repo || '{owner}/{repo}'}/compare/${headSha}...${base}`;
    const out = exec('gh', ['api', '--method', 'GET', endpoint, '--jq', '.ahead_by'], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: resolveChildTimeoutMs(), killSignal: 'SIGKILL',
    });
    const value = String(out || '').trim();
    if (!value) return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}

/** Read the live branch tip independently of CI run history; unknown tips cannot key a memo. */
export function defaultReadMainTip({ exec = execFileSyncThrottled, repo = null, branch = 'main' } = {}) {
  try {
    const out = exec('gh', ['api', '--method', 'GET',
      `repos/${repo || '{owner}/{repo}'}/commits/${branch}`, '--jq', '.sha'], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: resolveChildTimeoutMs(), killSignal: 'SIGKILL',
    });
    const sha = String(out || '').trim();
    return /^[a-f0-9]{40}$/i.test(sha) ? sha : null;
  } catch {
    return null;
  }
}

/** Best-effort emitter history for #3794 live case, 2026-10-04. */
export function defaultReadMainFixedSignatureFacts({
  repo, detailsUrl, failureCompletedAt, root, defaultBranch = 'main', exec = execFileSyncThrottled,
} = {}) {
  try {
    const jobId = /\/job\/(\d+)/.exec(detailsUrl ?? '')?.[1];
    const mainRef = mainRefFor(defaultBranch);
    if (!jobId || !mainRef || !/^[\w.-]+\/[\w.-]+$/.test(repo ?? '')
        || !Number.isFinite(Date.parse(failureCompletedAt))) return null;
    root ??= resolveLanePoolRepoPath(repo) ?? REPO_ROOT;
    const options = { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: 64 * 1024 * 1024, timeout: resolveChildTimeoutMs(), killSignal: 'SIGKILL' };
    const log = exec('gh', ['api', `repos/${repo}/actions/jobs/${jobId}/logs`], options);
    const messages = extractCiErrorSignatures(log);
    if (!messages.length) return { signatures: [] };
    const git = (args) => exec('git', ['-C', root, ...args], options).trim();
    const fixes = new Map();
    const signatures = messages.map((message) => {
      const fragments = signatureFragments(message);
      const files = new Set();
      for (const fragment of fragments) {
        let matches;
        try {
          matches = git(['grep', '-l', '-F', '-e', fragment, mainRef, '--', '.',
            ':(exclude)**/__tests__/**', ':(exclude)**/fixtures/**', ':(exclude)backlog/**']);
        } catch (error) {
          if (error.status === 1) continue;
          throw error;
        }
        for (const match of matches.split('\n').filter(Boolean)) {
          if (!match.startsWith(`${mainRef}:`)) throw new Error('invalid emitter path');
          files.add(match.slice(mainRef.length + 1));
        }
      }
      const emitterFiles = [...files];
      const rows = emitterFiles.length ? git(['--literal-pathspecs', 'log', '--first-parent', '--format=%H%x09%cI',
        `--since=${failureCompletedAt}`, '--end-of-options', mainRef, '--', ...emitterFiles]) : '';
      const fixCommits = rows.split('\n').filter(Boolean).map((row) => {
        const [sha, at] = row.split('\t');
        if (!isSha(sha) || !Number.isFinite(Date.parse(at))) throw new Error('invalid fix commit');
        fixes.set(sha, at);
        return sha;
      });
      return { message, fragments, emitterFiles, fixCommits };
    });
    const allFiles = [...new Set(signatures.flatMap((s) => s.emitterFiles))];
    const bugIntroducedAt = allFiles.length ? git(['--literal-pathspecs', 'log', '--first-parent', '-1', '--format=%cI',
      `--until=${failureCompletedAt}`, '--end-of-options', mainRef, '--', ...allFiles]) : null;
    if (bugIntroducedAt && !Number.isFinite(Date.parse(bugIntroducedAt))) return null;
    const fixedAt = [...fixes.values()].sort((a, b) => Date.parse(a) - Date.parse(b))[0] ?? null;
    return { signatures, fixCommits: [...fixes.keys()], bugIntroducedAt, fixedAt };
  } catch { return null; }
}

/** One live job read per deduplicated run target; the executor revalidates it before dispatch. */
export function defaultReadJobAttempt({ repo, job, exec = execFileSyncThrottled }) {
  const out = exec('gh', ['api', `repos/${repo}/actions/jobs/${job}`], {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 4 * 1024 * 1024,
    timeout: resolveChildTimeoutMs(), killSignal: 'SIGKILL',
  });
  return JSON.parse(String(out)).run_attempt;
}

function owedCiRerunEvidence(pr, { repo, checks, readJobAttempt }) {
  try {
    if (!repo || !pr.headRefOid || !pr.number) throw new Error('missing-repo-pr-head');
    const targets = new Map();
    for (const name of checks) {
      if (!isRequiredCheckFailed(pr, name)) continue;
      const url = latestRequiredCheck(pr, name)?.detailsUrl;
      const match = /^https:\/\/github\.com\/([^/]+\/[^/]+)\/actions\/runs\/(\d+)\/job\/(\d+)$/.exec(url ?? '');
      if (!match || match[1] !== repo) throw new Error(`unparseable-required-check-url:${name}`);
      const run = Number(match[2]), job = Number(match[3]);
      if (!Number.isSafeInteger(run) || run <= 0 || !Number.isSafeInteger(job) || job <= 0) throw new Error('invalid-run-job');
      if (!targets.has(run)) targets.set(run, { repo, head: pr.headRefOid, run, job });
    }
    if (!targets.size) throw new Error('no-failed-required-jobs');
    const jobs = [...targets.values()].map(target => {
      const attempt = readJobAttempt({ repo, job: target.job });
      if (!Number.isInteger(attempt) || attempt < 1) throw new Error('invalid-job-attempt');
      return { ...target, attempt };
    });
    return { eligible: true, repo, pr: pr.number, head: pr.headRefOid,
      signature: createHash('sha256').update(JSON.stringify(['owed-ci-rerun', pr.headRefOid, [...targets.keys()].sort()])).digest('hex'),
      jobs, variant: 'owed-ci-rerun', infraCancelled: true };
  } catch (error) {
    if (isEvidenceReadTimeout(error)) return { eligible: false, unknown: true, reason: `timeout-evidence-unknown:${error.message}` };
    return { eligible: false, reason: error.message };
  }
}

const mainRedAheadMemo = new Map();
const mainRedGreenMemo = new Map();

/** Test isolation for the long-lived daemon's per-PR evidence memo. */
export function resetMainRedMemo() {
  for (const memo of [mainRedAheadMemo, mainRedGreenMemo]) memo.clear();
}

function mainRedMemoRead(memo, key, read, cacheable) {
  if (key !== null && memo.has(key)) return memo.get(key);
  const value = read();
  if (key !== null && cacheable(value)) {
    memo.set(key, value);
    // FIFO eviction only costs another read; it never substitutes unknown evidence.
    if (memo.size > 500) memo.delete(memo.keys().next().value);
  }
  return value;
}

/**
 * we:scripts/conveyor/reconcile-pass.mjs#enrichPrsWithMainRedFacts — we:backlog/x5uqim1-*.md (#4075/#3383):
 * attach `requiredCheckCompletedAt` / `aheadByOnMain` to every PR whose required check is currently FAILING, and
 * return `main`'s own red windows alongside — the two facts `reconcile-core.mjs#isPrCiFailureOwedRerun` needs,
 * so a `ci-heal` is never dispatched for a failure that was never this PR's own.
 *
 * PAYS THE EXTRA `gh run list --branch main` READ ONLY WHEN AT LEAST ONE PR NEEDS IT — a pass with nothing
 * currently `ci:failed` (the common case) costs nothing beyond the `latestRequiredCheck` scan it already had
 * every field for. `requiredCheckCompletedAt` comes off the ALREADY-FETCHED `statusCheckRollup` (no extra call);
 * Per-PR graph reads reuse stable evidence across ticks, bounded to 500 entries each:
 * ahead-by compares immutable SHAs, and only proven green-SHA ancestry is memoized.
 * PR reruns do not invalidate graph facts. Merge-base check/run results remain live even after success:
 * their independent reruns are not observable in the PR or latest-main run identity.
 * Main tip, runs, signatures and job attempts remain live; partial evidence is retried next tick.
 * @param {Array<object>} prs
 * soak-main-red (2026-09-26): judged across EVERY required check (`requiredChecks`, default
 * `DEFAULT_MAIN_RED_ATTRIBUTED_CHECKS` = test/smoke/daemon-soak), not `test` alone — a PR red only on
 * `daemon-soak` while `main`'s own soak was red is owed a rebase, never a ci-heal. `requiredCheck` (singular,
 * legacy) still narrows to exactly that one check when a caller passes it.
 * @param {Array<object>} prs
 * landing-freeze fix (2026-09-27): also reads `main`'s own latest completed run's per-check conclusions
 * (`mainLatestCheckRuns`, {@link defaultReadMainLatestCheckRuns}), gated on the SAME "at least one PR needs it"
 * condition as `mainRedWindows` — the second, retrospection-independent fact `isPrCiFailureOwedRerun`'s new
 * green-check path needs. See `main-red-recovery.mjs`'s own "LANDING-FREEZE FIX" section header for the incident.
 * PR #2793 review: `main`'s run list is read ONCE and handed to `readMainLatestCheckRuns` (no second `gh run
 * list`), and a failing PR whose check IS green on main's latest run also gets `prContainsMainGreenSha` /
 * `mergeBaseCheckRuns` ({@link defaultReadMainGreenFixFacts}) — the evidence that main, not the PR, was at fault.
 * @param {{readMainRuns?:Function, readMainTip?:Function, readAheadBy?:Function, readMainLatestCheckRuns?:Function,
 *   readMainGreenFixFacts?:Function, requiredCheck?:string, requiredChecks?:string[], defaultBranch?:string,
 *   repo?:string|null}} [o]
 * @returns {{prs:Array<object>, mainRedWindows:Array<object>, mainLatestCheckRuns:Array<object>}}
 */
export function enrichPrsWithMainRedFacts(prs, {
  readJobAttempt = defaultReadJobAttempt, readBudget = readTimeoutBudget,
  readMainRuns = defaultReadMainRuns, readAheadBy = defaultReadAheadBy,
  // A caller that injects its own ahead-by reader gets no memo unless it also supplies a tip reader.
  readMainTip = readAheadBy === defaultReadAheadBy ? defaultReadMainTip : () => null,
  readMainLatestCheckRuns = defaultReadMainLatestCheckRuns, readMainGreenFixFacts = defaultReadMainGreenFixFacts,
  readMainFixedSignatureFacts = defaultReadMainFixedSignatureFacts,
  requiredCheck = null, requiredChecks = DEFAULT_MAIN_RED_ATTRIBUTED_CHECKS, defaultBranch = 'main', repo = null,
} = {}) {
  const checks = requiredCheck ? [requiredCheck] : requiredChecks;
  const list = Array.isArray(prs) ? prs : [];
  const failing = list.filter((pr) => isAnyRequiredCheckFailed(pr, checks));
  if (!failing.length) return { prs: list, mainRedWindows: [], mainLatestCheckRuns: [] };

  const mainRuns = readMainRuns({ repo, branch: defaultBranch });
  const tip = readMainTip({ repo, branch: defaultBranch });
  const mainRedWindows = computeMainRedWindows(mainRuns);
  const mainGreenNow = currentMainGreen(mainRuns);
  const mainLatestCheckRuns = readMainLatestCheckRuns({ repo, branch: defaultBranch, mainRuns });
  const failingSet = new Set(failing);
  const enriched = list.map((pr) => {
    if (!failingSet.has(pr)) return pr;
    const check = failingRequiredCheckForAttribution(pr, { requiredChecks: checks, mainRedWindows });
    const aheadBy = pr?.headRefOid ? mainRedMemoRead(mainRedAheadMemo,
      tip ? JSON.stringify([repo, defaultBranch, pr.headRefOid, tip]) : null,
      // Use the same immutable tip as the key; a branch compare can lag the tip read indefinitely.
      () => readAheadBy(pr.headRefOid, { repo, base: tip || defaultBranch }), Number.isFinite) : null;
    const greenSha = mainLatestGreenShaForCheck({ failingCheckName: check?.name ?? null, mainLatestCheckRuns });
    const greenFix = greenSha && aheadBy !== 0
      ? mainRedMemoRead(mainRedGreenMemo, JSON.stringify([repo, defaultBranch, pr.headRefOid, greenSha, check.name]),
        () => readMainGreenFixFacts(pr.headRefOid, { repo, greenSha, checkName: check.name }),
        facts => facts?.prContainsMainGreenSha === true)
      : null;
    const detailsUrl = latestRequiredCheck(pr, check?.name)?.detailsUrl;
    const mainFixedSignature = aheadBy > 0 && !isPrCiFailureOwedRerun({
      requiredCheckCompletedAt: check?.completedAt, failingCheckName: check?.name, aheadBy,
      mainRedWindows, mainLatestCheckRuns, ...greenFix, comments: pr.comments, headSha: pr.headRefOid,
    }) ? readMainFixedSignatureFacts({ repo, detailsUrl,
      failureCompletedAt: check?.completedAt, defaultBranch }) : null;
    const owedCiRerunRetry = mainGreenNow?.red === false ? readWithTimeoutRetry(() => owedCiRerunEvidence(pr, { repo, checks, readJobAttempt })) : undefined;
    let timeoutRetryBudget = pr.timeoutRetryBudget;
    if (owedCiRerunRetry && timeoutRetryBudget === undefined) {
      try { timeoutRetryBudget = readBudget({ repo, pr: pr.number, head: pr.headRefOid }); }
      catch { /* Unknown budget never authorizes a dispatch. */ }
    }
    return {
      ...pr, mainGreenNow, ...(owedCiRerunRetry ? { owedCiRerunRetry, timeoutRetryBudget } : {}),
      mainFixedSignature, requiredCheckCompletedAt: check?.completedAt ?? null, requiredCheckName: check?.name ?? null, aheadByOnMain: aheadBy,
      prContainsMainGreenSha: greenFix?.prContainsMainGreenSha ?? null, mergeBaseCheckRuns: greenFix?.mergeBaseCheckRuns ?? null,
      mergeBaseRunConclusion: greenFix?.mergeBaseRunConclusion ?? null,
    };
  });
  return { prs: enriched, mainRedWindows, mainLatestCheckRuns };
}

// live incident, web-everything/web-everything PR #2752 (#4034/#2748) — see `we:scripts/lib/already-landed-content.mjs`'s
// own header for the incident and why per-file BLOB IDENTITY against `main`'s own history is the signal, not a
// plain merge-tree/current-content diff.
import { CONFLICT_LABEL } from './conflict-label.mjs';
import {
  computeAlreadyLandedVerdict, attributeCarrierPr, parseRawDiffZ, addedContentIntact,
} from '../lib/already-landed-content.mjs';

/** How many of `main`'s own commits touching one file this pass will scan for a blob match, most-recent-first,
 *  before giving up on that file (mirrors `we:scripts/backlog-stranded-sweep.mjs#AUTO_SWEEP_LOG_LIMIT`'s own
 *  "bounded, not silently widened" doctrine). NEVER GUESS past the window: a file whose match sits further back
 *  simply reads as `matchedCommit: null` for this pass — the safe direction (falls through to the ordinary
 *  dispatch paths, exactly as if this whole detector did not exist). */
export const ALREADY_LANDED_LOG_WINDOW = 300;

/** Bare label-name membership test, matching `gh --json labels`'s tolerant `{name}`-or-bare-string shape
 *  (mirrors `we:scripts/conveyor/duplicate-pr-watch.mjs#hasLabelNamed`, not imported from that file so this
 *  module never pulls in its unrelated duplicate-PR detection machinery for one boolean check). */
function hasLabel(labels, name) {
  return (Array.isArray(labels) ? labels : [])
    .map((l) => (typeof l === 'string' ? l : l?.name))
    .filter(Boolean)
    .includes(name);
}

/** A full or abbreviated hex commit id — the only shape the git calls below ever put in a revision position. */
const SHA_RE = /^[0-9a-f]{7,64}$/;
/** The branch name shape `origin/<defaultBranch>` is built from — never dash-leading, never a range/revspec. */
const BRANCH_RE = /^[A-Za-z0-9._/-]+$/;
const isSha = (s) => typeof s === 'string' && SHA_RE.test(s);
const mainRefFor = (defaultBranch) =>
  (typeof defaultBranch === 'string' && BRANCH_RE.test(defaultBranch) && !defaultBranch.startsWith('-')
    ? `origin/${defaultBranch}` : null);
/** `git --literal-pathspecs`: a changed path is matched as the literal file it names, never as a glob. */
const GIT_LITERAL = ['--literal-pathspecs'];

/**
 * we:scripts/conveyor/reconcile-pass.mjs#defaultFetchRef — best-effort fetch of the PR's own head, so a commit
 * this checkout may never have seen is present locally before it is read. Never throws — a fetch failure just
 * means the reads below fail closed (never landed).
 *
 * KEYED ON THE PR NUMBER, NEVER ON `headRefName` (PR #2769 security review). A PR's branch name is fully
 * author-controlled, and git accepts a dash-leading one (`--upload-pack=<cmd>`), which the earlier bare
 * `git fetch origin <headRefName>` would parse as an OPTION — measured to run an arbitrary command against a
 * local-path remote. The ref fetched here is built from a validated positive integer (`refs/pull/<n>/head`),
 * behind `--end-of-options`, into an EXPLICIT destination — the same shape
 * `we:scripts/fetch-parked.mjs#resolveNetDiff` adopted when #2373 banned the bare opportunistic form.
 * @param {number} prNumber
 * @param {{exec?:Function, remote?:string}} [o]
 */
/** Reuse local Git evidence without fetching refs or constructing merge-tree objects. */
function readOnlyGitExec(file, args, options) {
  if (file !== 'git') throw new Error('read-only Git reader received a different executable');
  if (args.includes('fetch')) return '';
  if (args.includes('--write-tree')) throw new Error('read-only Git reader cannot write merge objects');
  return execFileSync(file, args, options);
}

export function defaultFetchRef(prNumber, { exec = execFileSync, remote = 'origin' } = {}) {
  const n = Number(prNumber);
  if (!Number.isInteger(n) || n <= 0 || String(n) !== String(prNumber)) return;
  try {
    // A private namespace, not `refs/remotes/…`: never collides with a real upstream branch, and stays out of
    // every remote-tracking-ref scan the lane tooling runs.
    exec('git', ['fetch', '--quiet', '--end-of-options', remote, `+refs/pull/${n}/head:refs/already-landed/pr/${n}`], {
      stdio: ['ignore', 'pipe', 'pipe'], timeout: 30_000,
    });
  } catch { /* best-effort — the reads below degrade to null, never to a guess */ }
}

/**
 * we:scripts/conveyor/reconcile-pass.mjs#defaultReadMergeBase — the PR head's merge-base with `mainRef`, or
 * `null`. This is the lower bound of the `<base>..main` search window (see
 * `we:scripts/lib/already-landed-content.mjs`'s own header for why a pre-base match is never delivery).
 * @param {string} headSha
 * @param {string} mainRef
 * @param {{exec?:Function}} [o]
 * @returns {string|null}
 */
export function defaultReadMergeBase(headSha, mainRef, { exec = execFileSync } = {}) {
  if (!isSha(headSha) || !mainRef) return null;
  try {
    const out = String(exec('git', ['merge-base', '--end-of-options', headSha, mainRef], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 20_000,
    }) || '').trim();
    return isSha(out) ? out : null;
  } catch {
    return null;
  }
}

/**
 * we:scripts/conveyor/reconcile-pass.mjs#defaultReadChanges — what the PR changes relative to its merge-base,
 * with status, destination mode and blob per path (`git diff --raw -z --no-renames`, parsed by
 * `we:scripts/lib/already-landed-content.mjs#parseRawDiffZ`). Replaces an earlier `gh pr view --json files`
 * path list, which could not see a rename's source, a mode change, or a deletion (PR #2769 review).
 * @param {string} base
 * @param {string} headSha
 * @param {{exec?:Function}} [o]
 * @returns {Array<{status:string, path:string, dstMode:string, dstBlob:string}>}
 */
export function defaultReadChanges(base, headSha, { exec = execFileSync } = {}) {
  if (!isSha(base) || !isSha(headSha)) return [];
  try {
    const out = exec('git', ['diff', '--raw', '-z', '--no-renames', '--no-abbrev', '--end-of-options', base, headSha], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 20_000, maxBuffer: 16 * 1024 * 1024,
    });
    return parseRawDiffZ(out);
  } catch {
    return [];
  }
}

/**
 * we:scripts/conveyor/reconcile-pass.mjs#defaultReadEntryAt — the `{mode, blob}` a path holds at a commit
 * (`git ls-tree`), or `null` when the path does not exist there. Mode travels with the blob so a mode-only
 * change is never matched by the unchanged blob alone.
 *
 * THROWS when the read itself fails (a bad revision, a timeout, a locked repo) — it never returns `null` for
 * that, because `null` means "absent" and a deletion counts as landed on absence (PR #2769 review, round 2: a
 * failed tip read once passed for "gone from main"). {@link defaultFindMatchingMainCommit} catches and fails
 * closed.
 * @param {string} ref
 * @param {string} file
 * @param {{exec?:Function}} [o]
 * @returns {{mode:string, blob:string}|null}
 */
export function defaultReadEntryAt(ref, file, { exec = execFileSync } = {}) {
  if (!ref || !file) throw new Error('defaultReadEntryAt: ref and file are required');
  const out = String(exec('git', [...GIT_LITERAL, 'ls-tree', '-z', '--full-tree', '--end-of-options', ref, '--', file], {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 10_000,
  }) || '');
  for (const rec of out.split('\0')) {
    const m = /^(\d{6}) \w+ ([0-9a-f]{7,64})\t(.*)$/s.exec(rec);
    if (m && m[3] === file) return { mode: m[1], blob: m[2] };
  }
  return null;
}

const BLOB_READ = { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 20_000, maxBuffer: 16 * 1024 * 1024 };

/**
 * we:scripts/conveyor/reconcile-pass.mjs#defaultTipCarriesChange — does `main`'s tip blob still carry the PR's
 * change to one file, when the tip is NOT the PR's exact blob (`main` edited the file after carrying it)?
 *   - edited file (`baseBlob` set): a real three-way merge — `git merge-file -p --object-id <tip> <base> <pr>` —
 *     must be conflict-free AND produce the tip byte-for-byte. That is "merging the PR into `main` changes
 *     nothing": every change the PR made is already there, whatever `main` did around it. It replaced a
 *     hunk-position check that repeated lines (`}`, blank lines) could fool into calling a revert "preserved"
 *     (PR #2769 review, round 2 self-review).
 *   - added file (`baseBlob` null): `we:scripts/lib/already-landed-content.mjs#addedContentIntact` — git's empty
 *     blob is not guaranteed to exist in the object store, and an add/add merge conflicts on any difference.
 * A conflict, a binary file, or any git failure (`merge-file --object-id` needs git ≥ 2.44) THROWS or returns
 * false; the caller fails closed.
 * @param {string} tipBlob
 * @param {string|null} baseBlob
 * @param {string} prBlob
 * @param {{exec?:Function}} [o]
 * @returns {boolean}
 */
export function defaultTipCarriesChange(tipBlob, baseBlob, prBlob, { exec = execFileSync } = {}) {
  if (!isSha(tipBlob) || !isSha(prBlob) || (baseBlob !== null && !isSha(baseBlob))) return false;
  const readBlob = (b) => String(exec('git', ['cat-file', 'blob', '--end-of-options', b], BLOB_READ) ?? '');
  const tipText = readBlob(tipBlob);
  if (baseBlob === null) return addedContentIntact(tipText, readBlob(prBlob));
  // Exits non-zero on a conflict (or a binary file), which execFileSync throws on.
  const merged = String(exec('git', ['merge-file', '-p', '--object-id', '--end-of-options', tipBlob, baseBlob, prBlob], BLOB_READ) ?? '');
  return merged === tipText;
}

/**
 * we:scripts/conveyor/reconcile-pass.mjs#defaultFindMatchingMainCommit — the commit on `<base>..mainRef` that
 * delivered this one change to `main`, or `null`. Per status:
 *   - `A`/`M`: the first commit (most-recent-first, capped at {@link ALREADY_LANDED_LOG_WINDOW}) whose entry for
 *     the path has the SAME blob AND mode the PR's head has. Robust to a rebase (blob identity ignores graph
 *     shape) and to later refinement on `main` (the match can sit anywhere in the window, not just at the tip).
 *     `main`'s tip must still CARRY the change: same mode, and either the PR's exact blob or a later edit that
 *     left the PR's change intact ({@link defaultTipCarriesChange}).
 *     A carry that `main` later reverted, or whose PR lines `main` moved on, is not delivery. The log is not
 *     `--first-parent`, so a side-branch commit merged into `main` can be the match (git's default history
 *     simplification already drops side branches whose net change to the path is zero).
 *   - `D`: the path must be absent from `mainRef`'s tip — a SUCCESSFUL read that finds nothing, never a failed
 *     one — and the deleting commit must sit in the window.
 *   - anything else (`T`ype change, unmerged, unknown): unsupported → `null`, never a guess.
 * Any failed git read makes the whole answer `null`. Bounded below by the PR's own merge-base: see
 * `we:scripts/lib/already-landed-content.mjs`'s header for why a match that predates it (a deliberate
 * restoration) is never delivery.
 * @param {{status:string, path:string, dstMode:string, dstBlob:string}} change
 * @param {{base:string, mainRef:string, exec?:Function, windowLimit?:number, readEntryAt?:Function,
 *   tipCarriesChange?:Function}} o
 * @returns {string|null}
 */
export function defaultFindMatchingMainCommit(change, {
  base, mainRef, exec = execFileSync, windowLimit = ALREADY_LANDED_LOG_WINDOW, readEntryAt = defaultReadEntryAt,
  tipCarriesChange = defaultTipCarriesChange,
} = {}) {
  const path = change?.path;
  if (!path || !isSha(base) || !mainRef) return null;
  const logWindow = (extra) => {
    const out = exec('git', [...GIT_LITERAL, 'log', '--format=%H', `-n${windowLimit}`, ...extra, `${base}..${mainRef}`, '--', path], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 20_000, maxBuffer: 16 * 1024 * 1024,
    });
    return String(out || '').split('\n').filter(Boolean);
  };
  try {
    if (change.status === 'D') {
      if (readEntryAt(mainRef, path, { exec }) !== null) return null; // still alive on main — not delivered
      return logWindow(['--diff-filter=D'])[0] || null;
    }
    if (change.status !== 'A' && change.status !== 'M') return null;
    if (!change.dstBlob || !change.dstMode) return null;
    // A match inside the window is not enough if `main` later UNDID it — wholly (a revert, deleting an added
    // file) or in part (an edit to a line the PR wrote): main's tip must still carry the PR's change.
    const tip = readEntryAt(mainRef, path, { exec });
    if (!tip || tip.mode !== change.dstMode) return null;
    if (tip.blob !== change.dstBlob) {
      const atBase = change.status === 'M' ? readEntryAt(base, path, { exec }) : null;
      if (change.status === 'M' && !atBase) return null;
      if (!tipCarriesChange(tip.blob, atBase ? atBase.blob : null, change.dstBlob, { exec })) return null;
    }
    for (const c of logWindow([])) {
      const e = readEntryAt(c, path, { exec });
      if (e && e.blob === change.dstBlob && e.mode === change.dstMode) return c;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * we:scripts/conveyor/reconcile-pass.mjs#defaultReadPullsForCommit — the PR number(s) GitHub associates with one
 * commit (`GET /repos/{o}/{r}/commits/{sha}/pulls`) — the attribution primitive
 * `we:scripts/lib/already-landed-content.mjs#attributeCarrierPr` needs, one call per DISTINCT matched commit.
 * @param {string} sha
 * @param {{exec?:Function, repo?:string|null}} [o]
 * @returns {number[]}
 */
export function defaultReadPullsForCommit(sha, { exec = execFileSyncThrottled, repo = null } = {}) {
  try {
    const endpoint = `repos/${repo || '{owner}/{repo}'}/commits/${sha}/pulls`;
    const out = exec('gh', ['api', endpoint, '--jq', '.[].number'], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: resolveChildTimeoutMs(), killSignal: 'SIGKILL',
    });
    return String(out || '').split('\n').filter(Boolean).map(Number).filter(Number.isInteger);
  } catch {
    return [];
  }
}

/**
 * we:scripts/conveyor/reconcile-pass.mjs#enrichPrsWithAlreadyLandedFacts — live incident, web-everything/web-everything
 * PR #2752 (#4034/#2748): attach `alreadyLandedInMain: {carrierPr}` to any open PR whose own content is already,
 * file-by-file, present on `main` — see `we:scripts/lib/already-landed-content.mjs`'s own header for the full
 * incident and why this needs blob identity rather than a plain diff.
 *
 * PAYS THE EXTRA READS ONLY FOR A PR CARRYING `merge-status:conflicting` OR `mergeStateStatus: DIRTY` —
 * the same conflict evidence `reconcile-core.mjs`'s own `isConflictBounce` would dispatch a mechanical
 * conflict-fix for. A pass with no such PR (the common case) costs nothing beyond the conflict scan
 * `defaultReadPrs` already fetched every field for.
 * @param {Array<object>} prs
 * @param {{fetchRef?:Function, readMergeBase?:Function, readChanges?:Function, findMatchingCommit?:Function,
 *   readPulls?:Function, repo?:string|null, defaultBranch?:string, onShadowFact?:Function|null}} [o]
 * @returns {Array<object>}
 */
export function enrichPrsWithAlreadyLandedFacts(prs, {
  fetchRef = defaultFetchRef, readMergeBase = defaultReadMergeBase, readChanges = defaultReadChanges,
  findMatchingCommit = defaultFindMatchingMainCommit, readPulls = defaultReadPullsForCommit,
  repo = null, defaultBranch = 'main', onShadowFact = null, readOnly = false,
} = {}) {
  const list = Array.isArray(prs) ? prs : [];
  const mainRef = mainRefFor(defaultBranch);
  return list.map((pr) => {
    if (!hasLabel(pr?.labels, CONFLICT_LABEL)
      && String(pr?.mergeStateStatus ?? '').toUpperCase() !== 'DIRTY') return pr;
    const prNumber = Number(pr?.number);
    const headSha = pr?.headRefOid;
    if (!Number.isInteger(prNumber) || prNumber <= 0 || !isSha(headSha) || !mainRef) return pr;

    if (!readOnly) fetchRef(prNumber, {});
    const base = readMergeBase(headSha, mainRef, {});
    if (!base) {
      try { onShadowFact?.(prNumber, { alreadyLanded: unread() }); } catch { /* Shadow reporting cannot affect reconciliation. */ }
      return pr; // no common history to bound the search by — never guess
    }
    const changes = readChanges(base, headSha, {});
    if (!changes.length) {
      try { onShadowFact?.(prNumber, { alreadyLanded: unread() }); } catch { /* Shadow reporting cannot affect reconciliation. */ }
      return pr; // could not even read the diff — never guess containment from nothing
    }

    const fileMatches = changes.map((change) => ({
      file: change.path, matchedCommit: findMatchingCommit(change, { base, mainRef }),
    }));

    const verdict = computeAlreadyLandedVerdict(fileMatches);
    if (!verdict.landed) return pr;

    const uniqueCommits = [...new Set(fileMatches.map((m) => m.matchedCommit).filter(Boolean))];
    const pullsByCommit = {};
    for (const c of uniqueCommits) pullsByCommit[c] = readPulls(c, { repo });
    const carrierPr = attributeCarrierPr(fileMatches, pullsByCommit);

    return { ...pr, alreadyLandedInMain: { carrierPr } };
  });
}

/**
 * we:scripts/conveyor/reconcile-pass.mjs#enrichPrsWithBaseRefFacts — #4265 (PR #2797 review, live incident
 * 2026-09-27): attach `baseRefSha` — this PR's OWN stacked base ref's CURRENT tip — to every PR whose
 * `baseRefName` differs from `defaultBranch` (a STACKED PR, per `reconcile-core.mjs`'s own STACKED-BASE CONFLICT
 * branch). Read PURELY LOCALLY — a plain `git rev-parse origin/<baseRefName>`, the SAME best-effort reader
 * ({@link defaultResolveMainSha}) the main-base branch's own `mainSha` already uses, just pointed at a different
 * ref — no `gh` call, no network cost of its own beyond whatever fetch already ran this tick.
 *
 * WHY THIS MATTERS: `reconcile-core.mjs`'s stacked-base branch used to hardcode `currentSha: null` for
 * `countStaleConflictFixRounds`, so its sha-vs-sha comparison never fired and EVERY round matching the base ref
 * alone counted as "the same conflict" — even across repairs against DIFFERENT, since-rebased tips of that same
 * stacked base. Three repairs against three different tips of a repeatedly-rebased base exhausted the smaller
 * per-target cap even though each repair genuinely targeted a NEW tip.
 *
 * Resolved ONCE per DISTINCT base ref, never once per PR — several stacked PRs commonly share one lane base. A
 * PR whose base IS `defaultBranch` (or names none) is untouched, and `baseRefSha` stays absent — exactly the
 * `null` `reconcile-core.mjs#planReconcile`'s `base.baseRefSha ?? null` already degrades to, the pre-#4265
 * ref-only comparison, unchanged for every caller that does not run this enrich step.
 * @param {Array<object>} prs
 * @param {{resolveRef?:Function, defaultBranch?:string}} [o]
 * @returns {Array<object>}
 */
export function enrichPrsWithBaseRefFacts(prs, { resolveRef = defaultResolveMainSha, defaultBranch = 'main' } = {}) {
  const list = Array.isArray(prs) ? prs : [];
  const shaByRef = new Map();
  return list.map((pr) => {
    const baseRefName = pr?.baseRefName ?? null;
    if (!baseRefName || baseRefName === defaultBranch) return pr;
    if (!shaByRef.has(baseRefName)) shaByRef.set(baseRefName, resolveRef(baseRefName));
    return { ...pr, baseRefSha: shaByRef.get(baseRefName) ?? null };
  });
}

export const CONFLICT_DISPOSITION_MAX_PER_PASS = 20;
/** Bound git probes; unprobed rows retain the ordinary dispatch budget (no exemption). */
export function enrichPrsWithConflictDisposition(prs, { compute = gitMergeTreeParsed,
  defaultBranch = 'main', mainSha = defaultResolveMainSha(defaultBranch), max = CONFLICT_DISPOSITION_MAX_PER_PASS } = {}) {
  let remaining = Number.isInteger(max) && max > 0 ? max : 0;
  return prs.map(pr => {
    // Supplied/stale evidence is never trusted: only a probe made this pass may set the field.
    const stripped = Object.hasOwn(pr, 'conflictDisposition') ? { ...pr, conflictDisposition: null } : pr;
    if (!remaining || (pr.state != null && pr.state !== 'OPEN') || pr.baseRefName !== defaultBranch
      || !(pr.mergeable === 'CONFLICTING' || pr.mergeStateStatus === 'DIRTY' || hasLabel(pr.labels, 'merge-status:conflicting'))) return stripped;
    // Without both planner pins the result cannot qualify; do not fetch refs or spend probe capacity.
    if (!isSha(mainSha) || !isSha(pr.headRefOid)) return { ...stripped, conflictDisposition: null };
    remaining--;
    let conflictDisposition = null;
    try {
      const parsed = compute({ pr, includeRefEvidence: true });
      if (isSha(mainSha) && isSha(pr.headRefOid) && parsed?.fetchSucceeded === true
        && parsed.headSha === pr.headRefOid && parsed.baseSha === mainSha) {
        if (parsed.clean === true) conflictDisposition = 'clean';
        else if (parsed.clean === false && parsed.exitCode === 1 && parsed.unrecognizedConflictLines === 0 && parsed.conflictPaths?.length > 0
          && parsed.conflictPaths.every(path => isDrainTransientPath(path))) conflictDisposition = 'manifest-only';
      }
    } catch { /* Unknown evidence never earns a mechanical exemption. */ }
    return { ...pr, conflictDisposition };
  });
}

/**
 * we:scripts/conveyor/reconcile-pass.mjs#defaultReadSystemFixState — #4263: one `gh pr view` read of the fix PR
 * a `waiting-on-system-fix` ci-heal escalation named, classified through the SAME terminal-state reader
 * `pr-watch.mjs` uses (never a re-invented merged/closed check). Best-effort: any failure at all (offline, PR
 * deleted, bad number) degrades to `null` ("unknown — keep the existing refusal standing"), never a hard
 * failure of the whole pass.
 * @param {number|string} prNumber
 * @param {{exec?:Function, repo?:string|null}} [o]
 * @returns {'merged'|'closed'|'parked'|'pending'|null}
 */
export function defaultReadSystemFixState(prNumber, { exec = execFileSyncThrottled, repo = null } = {}) {
  try {
    const argv = ['pr', 'view', String(prNumber), '--json', 'state,mergedAt,labels'];
    if (repo) argv.push('--repo', repo);
    const out = exec('gh', argv, {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: resolveChildTimeoutMs(), killSignal: 'SIGKILL',
    });
    return classifyPrLifecycle(JSON.parse(String(out)));
  } catch {
    return null;
  }
}

/**
 * we:scripts/conveyor/reconcile-pass.mjs#enrichPrsWithSystemFixFacts — #4263 (PR #2787 review, live incident
 * 2026-09-27): a `waiting-on-system-fix` ci-heal escalation refuses further healing "until that fix lands or a
 * new push changes this head" (`reconcile-core.mjs`'s own escalation branch) — but until this fix, NOTHING ever
 * checked whether the named fix PR actually had landed; the refusal was keyed purely on the escalation's own
 * head match, so it suppressed healing FOREVER once posted, even after the referenced fix genuinely merged and
 * CI reran on the SAME (unchanged) head.
 *
 * Re-scans each PR's OWN comments with the SAME pure {@link latestCiHealEscalationForHead} reconcile-core.mjs
 * uses for its decision (never a re-derived copy that could drift), and — ONLY for a live `waiting-on-system-
 * fix` escalation — independently re-checks the referenced `systemFixRef` PR's own CURRENT state. Attaches
 * `systemFixLanded: true` when that PR has since merged or closed, so `reconcile-core.mjs`'s escalation branch
 * can re-arm instead of refusing forever. Every OTHER PR (no escalation, or a `needs-human` one with no PR to
 * re-check) is untouched — zero extra `gh` cost for the common case.
 *
 * Resolved ONCE per DISTINCT `systemFixRef`, never once per PR — several PRs commonly escalate to the same
 * system-level fix.
 * @param {Array<object>} prs
 * @param {{readSystemFixState?:Function, repo?:string|null}} [o]
 * @returns {Array<object>}
 */
export function enrichPrsWithSystemFixFacts(prs, { readSystemFixState = defaultReadSystemFixState, repo = null } = {}) {
  const list = Array.isArray(prs) ? prs : [];
  const stateByRef = new Map();
  return list.map((pr) => {
    const escalation = latestCiHealEscalationForHead(pr?.comments, pr?.headRefOid);
    if (!escalation || escalation.outcome !== 'waiting-on-system-fix' || !escalation.systemFixRef) return pr;
    const ref = escalation.systemFixRef;
    if (!stateByRef.has(ref)) stateByRef.set(ref, readSystemFixState(ref, { repo }));
    const state = stateByRef.get(ref);
    if (state !== 'merged' && state !== 'closed') return pr;
    return { ...pr, systemFixLanded: true };
  });
}

/**
 * we:scripts/conveyor/reconcile-pass.mjs#enrichPrsWithFixClaims — fix procedure (operator-approved 2026-09-27):
 * attach each PR's LIVE fix claim (`we:scripts/conveyor/fix-procedure.mjs`) as `pr.fixClaim = {who, why,
 * claimedAt}` so `planReconcile`'s `fix-claimed` refusal can see it. A local file read per PR — no `gh`, no
 * network. A read failure leaves the PR untouched (fail-open: the claim store is advisory for the planner; the
 * push guards are where it is enforced).
 * @param {Array<object>} prs
 * @param {{repo?:string, readClaim?:Function}} [o]
 */
export function enrichPrsWithFixClaims(prs, { repo = 'we', readClaim = readLiveFixClaim } = {}) {
  return (Array.isArray(prs) ? prs : []).map((pr) => {
    let entry = null;
    // R502 item 4: a failed read is marked `fixClaimUnknown` (additive) so recovery rules that need PROOF of no claim fail closed.
    try { entry = readClaim({ repo, pr: Number(pr?.number) }); } catch { return { ...pr, fixClaimUnknown: true }; }
    if (!entry?.meta?.who) return pr;
    return { ...pr, fixClaim: { who: entry.meta.who, why: entry.meta.why ?? '', claimedAt: entry.meta.claimedAt ?? null } };
  });
}

/**
 * we:scripts/conveyor/reconcile-pass.mjs#formatReport — the human half of the output, and it is not decoration.
 *
 * A PASS THAT REFUSES FOUR PRs AND PRINTS ONE LINE HAS REPRODUCED THE ORIGINAL DEFECT ONE LEVEL UP. So every
 * refusal is printed with its kind, its PR and the fact it turned on — and for the liveness refusals, the `cwd`
 * and `sha` the binding was derived from, since that derivation is itself a proxy that has already been observed
 * to bind the wrong session to the wrong PR. Grouping runs in `REFUSAL_KINDS` order (worst first) so a
 * permission-blocked session never sorts below a queued PR.
 * @param {{dispatch:Array<object>, refusals:Array<object>, notes:Array<object>}} plan
 * @returns {string}
 */
export function formatReport({ dispatch = [], refusals = [], notes = [], owedTriggers = [] } = {}) {
  const lines = [];
  lines.push(`reconcile — ${dispatch.length} dispatch, ${refusals.length} refusal(s), ${notes.length} surfaced`);

  for (const kind of DISPATCH_KINDS) {
    for (const d of dispatch.filter((x) => x.kind === kind)) {
      lines.push(`  → ${kind.padEnd(6)} PR #${d.prNumber} (${d.headRefName ?? '?'}) — ${d.why}`);
    }
  }
  for (const kind of [...REFUSAL_KINDS, 'check-read-failed']) {
    for (const r of refusals.filter((x) => x.kind === kind)) {
      // The BIND EVIDENCE rides on the line itself for the liveness kinds. A refusal a reader cannot audit is
      // the thing this pass was built to remove.
      const bind = r.cwd || r.sha
        ? ` [bound via cwd=${r.cwd || '?'} sha=${(r.sha || '?').slice(0, 12)}${r.pid == null ? ' pid=absent' : ` pid=${r.pid}`}]`
        : '';
      lines.push(`  ✗ ${kind} PR #${r.prNumber} — ${r.why}${bind}`);
    }
  }
  for (const t of owedTriggers) lines.push(`  ⟳ ${t.kind} PR #${t.prNumber} — ${t.why}`);
  for (const n of notes) lines.push(`  ! ${n.text}`);
  return lines.join('\n');
}

/** Read the complete exact-head REST feed, including main-red attribution evidence. */
export function defaultReadChecks({ repo, sha }, { exec = execFileSyncThrottled } = {}) {
  return readReviewChecks({ repo, headSha: sha, run: args => exec('gh', args, {
    encoding: 'utf8', timeout: GH_TIMEOUT_MS, maxBuffer: 32 * 1024 * 1024,
    throttle: { op: 'pr-status-checks', repo },
  }) });
}

/**
 * Hydrate truncated or incomplete check input from the exact-head REST feed. Unknown evidence is withheld from the
 * CI-consuming branches (heal, promotion) via an `unchecked` verdict, but never removes the PR from planning.
 */
/**
 * A PR GitHub reports as conflicting with its base. GitHub runs NO `pull_request` CI on a conflicting head (there is
 * no merge commit to test), so for such a PR the absence of every required check is the EXPECTED state, never a
 * failed read. Conflict facts only: the `merge-status:conflicting` label (the conflict watch's own mark), the
 * `mergeable` field, or `mergeStateStatus: DIRTY` (the same field `classifyPr` reads for the `conflicted` phase).
 */
export function isConflictingPr(pr) {
  const labels = Array.isArray(pr?.labels) ? pr.labels.map(l => (typeof l === 'string' ? l : l?.name)) : [];
  return labels.includes(CONFLICT_LABEL) || pr?.mergeable === 'CONFLICTING' || pr?.mergeStateStatus === 'DIRTY';
}

/** A non-default base is a stack; its CI starts after the drain retargets it. */
export function isStackedPr(pr, defaultBranch) {
  return Boolean(pr?.baseRefName && pr.baseRefName !== defaultBranch);
}

/** Emergency opt-out preserves the existing required-check hydration behavior. */
export function readStackedPrCheckPolicy(env = process.env) {
  return env.WE_STACKED_PR_CHECK_POLICY === 'strict' ? 'strict' : 'await-base';
}

export function hydrateChecks(prs,{ repo, requiredChecks, readChecks, defaultBranch }) {
  const cache = new Map();
  const ready = [], refusals = [], notes = [], owedTriggers = [];
  const stackedPolicy = readStackedPrCheckPolicy();
  for (const pr of prs) {
    const runs = Array.isArray(pr.statusCheckRollup) ? pr.statusCheckRollup : [];
    const missing = withoutImpliedRequiredChecks(requiredChecks ?? [], runs).filter(name => !runs.some(run => run?.name === name));
    const complete = pr.rowsComplete === true && pr.rowsHead === pr.headRefOid;
    // Only the reader can attest completeness, even for short legacy rollups.
    if (complete && !missing.length) { ready.push(pr); continue; }
    if (stackedPolicy === 'await-base' && isStackedPr(pr, defaultBranch)
      && runs.length < 100 && missing.length === (requiredChecks ?? []).length) {
      const basePrNumber = prs.find(candidate => candidate.headRefName === pr.baseRefName)?.number ?? null;
      const why = basePrNumber !== null
        ? `stacked on ${pr.baseRefName} (PR #${basePrNumber}) — required checks run once PR #${basePrNumber} lands and the drain retargets this PR to ${defaultBranch}`
        : `stacked on ${pr.baseRefName} — no open PR owns this base branch; retarget to ${defaultBranch} or restore the base PR`;
      // A PR left out of an incomplete read may be the one that owns the base: say nothing about an orphan then.
      if (basePrNumber !== null || prs.discoveryIncomplete !== true) notes.push({ kind: basePrNumber !== null ? 'stacked-awaiting-base' : 'stacked-base-orphaned',
        prNumber: pr.number, baseRefName: pr.baseRefName, basePrNumber, why, text: `PR #${pr.number}: ${why}` });
      ready.push(pr);
      continue;
    }
    // Live deadlock shape, PR #3771 (2026-10-03): a conflicting head can never grow its required checks, so reading
    // the REST feed every tick and refusing `check-read-failed` for "missing required checks" is a read that cannot
    // succeed and a refusal that names no real fault. The conflict repair that PR is owed (a mechanical re-sync
    // with main) does not consume CI at all. Nothing observed for ANY required name + not truncated = expected
    // absence: skip the read (it also costs a GitHub call per tick), refuse nothing, keep the empty rollup so the
    // verdict stays `unchecked` (never green, never red) for every CI-consuming branch. Observed evidence (a
    // required check that did run before the conflict) still goes through the read below.
    const conflicting = isConflictingPr(pr);
    if (conflicting && runs.length < 100 && missing.length === (requiredChecks ?? []).length) { ready.push(pr); continue; }
    const sha = pr.headRefOid;
    const key = `${repo}/${sha}`;
    if (!cache.has(key)) {
      try {
        if (!isSha(sha)) throw new Error('missing or invalid exact head SHA');
        const read = readChecks({ repo, sha });
        if (!Array.isArray(read)) throw new Error('malformed check runs');
        // Keep legacy contexts distinct from check runs while adapting them for the CI reducer.
        const rows = read.map(row => {
          if (typeof row?.context !== 'string' || row.status !== undefined) return row;
          const state = row.state?.toLowerCase();
          if (!row.context || !['success', 'failure', 'error', 'pending', 'expected'].includes(state)) throw new Error('malformed commit status');
          return { ...row, __typename: 'StatusContext', name: row.context,
            status: ['pending', 'expected'].includes(state) ? 'pending' : 'completed',
            conclusion: ['pending', 'expected'].includes(state) ? null : state === 'error' ? 'failure' : state,
            detailsUrl: row.target_url ?? null };
        });
        if (rows.some(row => !row || (row.__typename !== 'StatusContext' && !Number.isSafeInteger(row.id))
          || typeof row.name !== 'string' || !row.name || typeof row.status !== 'string'
          || !['queued', 'in_progress', 'completed', 'waiting', 'requested', 'pending'].includes(row.status.toLowerCase())
          || (row.conclusion != null && typeof row.conclusion !== 'string')
          || (row.completed_at != null && !Number.isFinite(Date.parse(row.completed_at))))) {
          throw new Error('malformed check runs');
        }
        const unreadable = collapseRollupToLatestPerName(rows).filter(row => (!requiredChecks?.length || requiredChecks.includes(row.name))
          && row.status.toLowerCase() === 'completed'
          && !['success', ...FAILING_CONCLUSIONS, ...NON_BLOCKING_CONCLUSIONS].includes(row.conclusion?.toLowerCase()));
        if (unreadable.length) throw new Error(`unreadable conclusions: ${unreadable.map(row => row.name).join(', ')}`);
        // Absent required names are not a read failure: observed red/pending evidence must still reach the
        // reducer (red precedence, so a cancelled check heals). Only when NOTHING observed speaks for the
        // missing names is the evidence incomplete — the reducer then reports `unchecked`, which never heals
        // or promotes, and the refusal below keeps that visible.
        const absent = withoutImpliedRequiredChecks(requiredChecks ?? [], rows).filter(name => !rows.some(row => row.name === name));
        const observed = collapseRollupToLatestPerName(rows).some(row => (!requiredChecks?.length || requiredChecks.includes(row.name))
          && (row.status.toLowerCase() !== 'completed' || FAILING_CONCLUSIONS.includes(row.conclusion?.toLowerCase())));
        cache.set(key, { rowsComplete: read.rowsComplete === true && read.rowsHead === sha,
          rows: rows.map(row => ({ ...row, status: row.status.toUpperCase(),
          detailsUrl: row.detailsUrl ?? row.details_url ?? row.html_url ?? null,
          conclusion: row.conclusion?.toUpperCase() ?? null, completedAt: row.completed_at ?? null })),
        ...(absent.length && !observed ? { incomplete: `missing required checks: ${absent.join(', ')}` } : {}) });
      } catch (error) { cache.set(key, { error: String(error?.message ?? error) }); }
    }
    const result = cache.get(key);
    // A conflicting head's incomplete required set is expected (see above); only a real read error still refuses.
    // A readable feed that simply has no entry for a required name is NOT a failed read: the check never started
    // (live: plateauapp/plateau-app #217 after the drain retargeted it, web-everything #4402/#4439). The PR is
    // owed a CI trigger, which the missing-run recovery (ci-red-recovery-watch) performs; surface it as such.
    // Evidence stays withheld (`unchecked`) exactly as before, only the false "read failed" label goes away.
    const neverStarted = !result.error && !conflicting && result.incomplete ? result.incomplete : null;
    if (neverStarted) {
      owedTriggers.push({ kind: 'ci-trigger-owed', prNumber: pr.number, headRefOid: sha,
        why: `required checks never started for ${repo}@${sha} (${neverStarted}) — owed a CI re-trigger by missing-run recovery, not a read failure` });
    }
    const refused = result.error ?? null;
    if (refused) {
      refusals.push({ kind: 'check-read-failed', prNumber: pr.number, headRefOid: sha,
        why: `required-check hydration refused for ${repo}@${sha}: ${refused}` });
    }
    // The refusal withholds CI evidence only. The PR stays in planning for every branch that does not consume
    // it (conflict-fix, review dispatch, stand-down, label reconciliation): an unreadable read swaps the
    // truncated snapshot for an empty rollup (`unchecked`, never green or red), never drops the PR. The one thing
    // a refused hydration must NOT discard is evidence already in hand that says red or pending: that is a
    // positive observation, so a cancelled or still-running required check seen in the known snapshot keeps
    // scheduling recovery on this tick. A truncated snapshot that merely looks green is NOT kept — a later,
    // unread rerun could contradict it, so it stays `unchecked`.
    const known = runs.length && ['red', 'pending'].includes(reduceCheckState(runs, requiredChecks).state) ? runs : null;
    // A refused or never-started read leaves a rollup that may miss a live run (past the page limit, or unread):
    // flag it so a mechanical re-run, which GitHub rejects against a live run, holds instead of guessing.
    // Only the replacement reader can attest its rows; a fallback to known rows carries no new proof.
    // "CI never started" is its own flag; a complete empty read is still attested (so startBeforeCi + verifyGreen can
    // dispatch). Fallback to snapshot rows carries no new proof, so that case stays unattested.
    const rowsComplete = !refused && !(neverStarted && known) && result.rowsComplete === true;
    ready.push({ ...pr, rowsComplete, rowsHead: rowsComplete ? sha : null,
      ...(neverStarted ? { ciNeverStarted: true } : {}),
      statusCheckRollup: (refused || neverStarted) && known ? known : result.error ? [] : result.rows,
      ...((refused || neverStarted || (!rowsComplete && result.rows)) ? { rollupIncomplete: true } : rowsComplete ? { rollupIncomplete: false } : {}) });
  }
  return { prs: ready, refusals, notes, owedTriggers };
}

/**
 * we:scripts/conveyor/reconcile-pass.mjs#enrichPrsWithCodeQL — card x8cnbii. Attach `codeqlFailure` (check-run id,
 * head sha, and the alert rule/file/line/message read from the check-run annotations) to every PR the drain holds
 * for a failed CodeQL check, so `planReconcile` can owe it a ci-heal. Pays for an annotations read ONLY for such
 * PRs; a PR with no failed CodeQL (or the drain gate turned off) is returned untouched.
 * @param {Array<object>} prs
 * @param {{repo?:string|null, exec?:Function, settings?:{drainBlocksOnCodeQL:boolean}}} [o]
 */
export function enrichPrsWithCodeQL(prs, { repo = null, exec = (file, args) => execFileSyncThrottled(file, args, { encoding: 'utf8', timeout: 30_000, maxBuffer: 4 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] }), settings } = {}) {
  const list = Array.isArray(prs) ? prs : [];
  return list.map((pr) => {
    const codeqlFailure = codeqlFailureEvidence(pr, { repo, exec, ...(settings ? { settings } : {}) });
    return codeqlFailure ? { ...pr, codeqlFailure } : pr;
  });
}

/**
 * Ledger plan slice H (card xqh3tkh): run the ledger hold step over the PRs `enrichReferralHolds` just decided.
 * In the default `both` mode it only journals and logs; a family set to `ledger` decides from the ledger. It never
 * throws: a failed step leaves `both` decisions untouched and HOLDS a `ledger` family. Off under a test run: the step
 * reads a real store.
 */
export function enrichPrsWithLedgerHolds(prs, { readOnly = false, repo, now = Date.now(), env = process.env, step = ledgerHoldStep,
  log = (line) => console.error(line) } = {}) {
  // An injected env never re-arms the default step under a test run, but a family set to `ledger` is never skipped
  // (a daemon that inherits a stray VITEST must not fail open).
  if ((isUnderTest(env) || isUnderTest()) && step === ledgerHoldStep && !ledgerDeciding(env)) return prs;
  try {
    const { prs: out, summary } = step(prs, { repo, now, env, ...(readOnly ? { journal: () => {} } : {}) });
    const line = renderLedgerShadowSummary(summary);
    if (line) log(line);
    return out;
  } catch (e) {
    // A family on `ledger` is fail-closed: a step that cannot answer holds the review, it never releases it.
    const out = failClosedHolds(prs, { repo, env });
    log(`ledger-shadow ${repo}: step failed (${out === prs ? 'decisions unchanged' : 'ledger families held'}): ${String(e?.message ?? e).split('\n')[0]}`);
    return out;
  }
}

/**
 * we:scripts/conveyor/reconcile-pass.mjs#runReconcilePass — read, decide, return. Every reader is injectable, so
 * the whole shell is exercisable with no network and no credential.
 * @param {{readPrs?:Function, readAgents?:Function, enrich?:Function, enrichMainRed?:Function,
 *   enrichAlreadyLanded?:Function, enrichBaseRef?:Function, enrichSystemFix?:Function, now?:number,
 *   repo?:string|null, defaultBranch?:string}} [o]
 * @returns {{dispatch:Array<object>, refusals:Array<object>, notes:Array<object>, prs:number, agents:number}}
 */
export function runReconcilePass({ owedFixIo,
  readOnly = false,
  readPrs = defaultReadPrs, readAgents = defaultReadAgents, enrich = enrichAgents,
  excuseMergeGateHolds = excusePrMergeGateHolds, readMergeGateVerdict = defaultReadMergeGateVerdict,
  annotateMergeGateAdmission = defaultAnnotateMergeGateAdmission,
  readFreeze = readSharedFreeze, mergeGateSetting,
  enrichMainRed = enrichPrsWithMainRedFacts, enrichAlreadyLanded = enrichPrsWithAlreadyLandedFacts,
  // #4265 — the stacked-base conflict-fix cap's own `currentSha` (see {@link enrichPrsWithBaseRefFacts}'s own
  // docblock). Injectable exactly like every other enrich step above, so a test supplies a fixture with no git.
  enrichBaseRef = enrichPrsWithBaseRefFacts,
  enrichConflictDisposition = enrichPrsWithConflictDisposition,
  // #4263 — re-arms a `waiting-on-system-fix` ci-heal escalation once its named fix PR lands (see
  // {@link enrichPrsWithSystemFixFacts}'s own docblock). Injectable exactly like every other enrich step above.
  enrichSystemFix = enrichPrsWithSystemFixFacts,
  // PR #4792: a moved stacked base re-arms the escalation.
  enrichEscalationBase = enrichPrsWithEscalationBaseFacts,
  // fix procedure — attaches each PR's live fix claim (see {@link enrichPrsWithFixClaims}). Injectable like the rest.
  enrichFixClaims = enrichPrsWithFixClaims,
  enrichTimeouts = enrichPrsWithTimeoutEvidence,
  enrichReferralHolds = enrichPrsWithReferralHolds,
  // stale-hold-resume — a pause whose every live-head finding is already ruled resolves itself (send-back or resume).
  // Runs AFTER the ledger step, which can replace the pause. Injectable like every other enrich step.
  enrichReferralAutoResolve = enrichPrsWithReferralHoldAutoResolve,
  // Ledger plan slice H (card xqh3tkh): the same hold decisions derived from the verdict ledger, per family
  // (`verdictLedger.readSource.<family>`, default `both` = shadow: today's decision stands and disagreements are
  // journaled). Injectable like every other enrich step; see {@link enrichPrsWithLedgerHolds}.
  enrichLedgerHolds = enrichPrsWithLedgerHolds,
  enrichRulings = enrichPrsWithIgnoredRulings,
  enrichScopeBloat = enrichPrsWithScopeBloat, // card x29vm8a
  enrichCodeQL = enrichPrsWithCodeQL, // card x8cnbii — the drain's CodeQL hold is owed a ci-heal
  // Standing-ruling round grants (operator option B, 2026-10-20): verify the ruling + cited heads at read time.
  enrichStandingRulingGrants = enrichPrsWithStandingRulingGrants,
  enrichStandDownAutoProceed = enrichPrsWithStandDownAutoProceed,
  // Planning/read-only callers must never create cursors, reservations or operator answers.
  allowStandDownAutoProceed = false,
  // Pass-local orphan holds must retain unanswered stand-downs, before any R123 IO.
  skipStandDownPrs = null,
  // The fixer-escalation ladder (default + local override, models from the routing policy). Injectable for tests.
  loadLadder = loadFixerLadder,
  // Card xx0055i — the `fix.*` settings (policy cascade: env > we:scripts/settings/fix.json > built-in). Injectable.
  loadFixSettings = resolveFixSettings,
  loadOwedCiRerunSettings = resolveOwedCiRerunSettings,
  loadStaleCiRerunSetting = resolveStaleCiRerunSetting,
  // Takeover budget — `fix.takeoverBudget` (standard 2 → platform preference → we:scripts/settings/fix.json → env).
  loadTakeoverBudget = resolveTakeoverBudget,
  // One needs-you line per head for a request that is not ours. No label and no comment on the request.
  publishNeedsYou = isUnderTest() ? () => {} : item => publishAttention(item),
  // `fix.operatorRulingExtraRounds` (standard 1 → platform preference → we:scripts/settings/fix.json → env). Injectable.
  loadOperatorRulingRounds = loadOperatorRulingExtraRounds,
  loadRoundExtensionAnchorSetting = loadRoundExtensionAnchor,
  loadStandDownHoldsAcrossHeads = resolveStandDownHoldsAcrossHeads,
  // `review.*` settings (env > we:scripts/review-settings.json > built-in) — read for takeoverReviewAttempts. Injectable.
  loadReviewSettings = resolveReviewSettings,
  // `review.mechanicalRoundsCountTowardCap` (policy cascade, logged with its source layer) and the git evidence a
  // mechanical round's head needs (we:scripts/conveyor/mechanical-round-cap.mjs). Injectable.
  loadPrOwnership = loadPrOwnershipSettings,
  loadMechanicalRoundsSetting = resolveMechanicalRoundsSetting,
  enrichMechanicalRound = enrichPrsWithMechanicalRound,
  enrichOwedMainRule = enrichPrsWithOwedMainRule,
  now = Date.now(), repo = null, defaultBranch = 'main', env = process.env,
  // #2748 false-red follow-up — injectable so a test can supply a fixture with no network, matching every
  // other reader in this file. Defaults to the live, cached branch-protection read.
  readRequiredChecks = getRequiredStatusChecks, readChecks = defaultReadChecks,
  // #2787-live-incident (2026-09-27) — `origin/<defaultBranch>`'s own current tip, read PURELY LOCALLY (no `gh`
  // call at all): `reconcile-core.mjs#planReconcile`'s conflict-fix cap needs it to tell "the same conflict,
  // still stuck" apart from "a fresh conflict, main moved on" (see that function's own `mainSha` param).
  // Best-effort — see {@link defaultResolveMainSha}'s own docblock; a failed read degrades to `null`, which
  // `planReconcile` already treats as "ref-only comparison", never a hard failure of this whole pass.
  resolveMainSha = defaultResolveMainSha,
  // Card xu1nixv — the published red-main priority (injectable; a test passes its own record or `() => null`).
  readPriority = () => readMainRedPriority({ now, env }),
  // One line per planner step (name, repo, ms, startedAt): tells which sub-read dominates a slow plan. Never fails a step.
  stepNow = Date.now, stepLog = (line) => console.error(line), trace = traceFromEnv(env),
} = {}) {
  const repoKey = repo == null ? 'we' : repoKeyForSlug(repo);
  if (repoKey === null) throw new Error(`reconcile-pass: --repo ${repo} is not a constellation repo`);
  const step = (name, fn) => {
    const startedAt = stepNow();
    let token;
    try { token = trace?.startStep(name); } catch { /* Diagnostic only. */ }
    // Preserve the original failure output for the smoke classifier when a read throws.
    let result;
    try { result = withGhObservation(trace?.gh, fn); }
    catch (e) { try { trace?.finishStep(token, 'failure'); } catch { /* Diagnostic only. */ } throw e; }
    try { trace?.finishStep(token, 'success'); } catch { /* Diagnostic only. */ }
    try { stepLog(`reconcile-pass: planner-step name=${name} repo=${repoKey} ms=${stepNow() - startedAt} startedAt=${new Date(startedAt).toISOString()}`); } catch { /* best-effort */ }
    return result;
  };
  const timedStep = (name, fn) => (...args) => step(name, () => fn(...args));
  enrichStandDownAutoProceed = timedStep('enrich-stand-down-auto-proceed', enrichStandDownAutoProceed);
  loadLadder = timedStep('load-fixer-ladder', loadLadder);
  resolveMainSha = timedStep('resolve-main-sha', resolveMainSha);
  readPriority = timedStep('read-main-red-priority', readPriority);
  readAgents = timedStep('read-agents', readAgents);
  enrich = timedStep('enrich-agents', enrich);
  excuseMergeGateHolds = timedStep('excuse-merge-gate-holds', excuseMergeGateHolds);
  enrichMainRed = timedStep('enrich-main-red', enrichMainRed);
  enrichAlreadyLanded = timedStep('enrich-already-landed', enrichAlreadyLanded);
  enrichBaseRef = timedStep('enrich-base-ref', enrichBaseRef);
  enrichConflictDisposition = timedStep('enrich-conflict-disposition', enrichConflictDisposition);
  enrichSystemFix = timedStep('enrich-system-fix', enrichSystemFix);
  enrichEscalationBase = timedStep('enrich-escalation-base', enrichEscalationBase);
  enrichFixClaims = timedStep('enrich-fix-claims', enrichFixClaims);
  enrichTimeouts = timedStep('enrich-timeouts', enrichTimeouts);
  enrichReferralHolds = timedStep('enrich-referral-holds', enrichReferralHolds);
  enrichLedgerHolds = timedStep('enrich-ledger-holds', enrichLedgerHolds);
  enrichReferralAutoResolve = timedStep('enrich-referral-auto-resolve', enrichReferralAutoResolve);
  enrichRulings = timedStep('enrich-rulings', enrichRulings);
  enrichCodeQL = timedStep('enrich-codeql', enrichCodeQL);
  enrichScopeBloat = timedStep('enrich-scope-bloat', enrichScopeBloat);
  enrichStandingRulingGrants = timedStep('enrich-standing-ruling-grants', enrichStandingRulingGrants);
  enrichOwedMainRule = timedStep('enrich-owed-main-rule', enrichOwedMainRule);
  enrichMechanicalRound = timedStep('enrich-mechanical-round', enrichMechanicalRound);
  readRequiredChecks = timedStep('required-checks', readRequiredChecks);
  // #x81m8xx — `repo` may be either vocabulary (the gh SLUG or the internal KEY, e.g. `--repo=we`); `gh` only
  // understands the slug, so once `repoKey` is resolved every downstream IO call gets the NORMALISED
  // `owner/name` slug, never the raw input. `repo == null` stays `null` (gh infers the repo from cwd, same as
  // before) — only a caller-supplied value is normalised.
  const resolvedRepo = repo == null ? null : CONSTELLATION_REPOS[repoKey].slug;
  const rawPrs = step('read-prs', () => readPrs({ repo: resolvedRepo, ...(readOnly ? { readOnly: true } : {}), ...(readPrs === defaultReadPrs ? { attributionRepo: CONSTELLATION_REPOS[repoKey].slug, step } : {}) }));
  if (isGhDeferred(rawPrs)) return { ...rawPrs, dispatch: [], refusals: [], notes: [rawPrs.message], prs: 0, agents: 0 };
  // #4501 — read the live required-check set (branch protection, cached; degrades to
  // the repo's declared fallback if the live fetch fails) BEFORE enriching main-red facts, so BOTH
  // `enrichMainRed` below and `planReconcile` further down judge the SAME set. Moved up from just before
  // `planReconcile` — previously `enrichMainRed` ran on the OLD hardcoded `DEFAULT_MAIN_RED_ATTRIBUTED_CHECKS`
  // default while `planReconcile` (two calls later) already got the live-fetched value: two different sets in
  // one pass over the same PRs. A repo this constellation does not know the gh slug for (`resolvedRepo` stays
  // `null`, `gh` infers from cwd) can return an unavailable empty set. The shared reducer then evaluates
  // observed CI checks, retaining red/pending/unchecked evidence; [] never means an automatic pass.
  const { checks: requiredChecks, source: rosterSource } = readRequiredChecks({ repo: resolvedRepo, branch: defaultBranch,
    ...(readOnly ? { readOnly: true } : {}) });
  // we:backlog/x5uqim1-*.md — attach `requiredCheckCompletedAt`/`aheadByOnMain` to any currently-failing
  // PR and read `main`'s own red windows, so `planReconcile` can tell a `ci-red` PR caused by a red `main` apart
  // from the PR's own defect. Costs nothing beyond what `readPrs` already fetched when nothing is `ci:failed`.
  // #4501 — `requiredChecks` now threaded through so this enrichment judges the SAME live-required set
  // `planReconcile` uses below, instead of silently falling back to `DEFAULT_MAIN_RED_ATTRIBUTED_CHECKS`.
  const hydrated = step('hydrate-checks', () => hydrateChecks(rawPrs, {
    repo: resolvedRepo ?? CONSTELLATION_REPOS[repoKey].slug, requiredChecks, readChecks, defaultBranch,
  }));
  if (typeof rosterSource === 'string') hydrated.prs = hydrated.prs.map(pr => ({ ...pr, rosterSource }));
  const covered = hydrated.prs.filter(pr => pr.rowsComplete === true && pr.rowsHead === pr.headRefOid).length;
  console.error(`check-evidence-coverage: ${covered}/${hydrated.prs.length} PRs rowsComplete===true && rowsHead===headRefOid`);
  // Evidence is applied before every downstream CI reader, including main-red attribution.
  // An automatic answer releases a hold, so only a confirmed own request is offered one (the planner's own reading of
  // the owner). The others stay in the list unchanged, and the planner still reports the refusal.
  const answerable = pr => (pr?.requestOwner ?? requestOwner(pr)) === 'ours' && !skipStandDownPrs?.(pr);
  const offered = hydrated.prs.filter(answerable);
  const answerablePrs = offered.length === hydrated.prs.length ? hydrated.prs : offered;
  const answeredPrs = !readOnly && allowStandDownAutoProceed === true ? enrichStandDownAutoProceed(answerablePrs, {
    repo: CONSTELLATION_REPOS[repoKey].slug, requiredChecks, defaultBranch, env,
  }) : answerablePrs;
  const answeredByNumber = new Map(answeredPrs.map(pr => [pr.number, pr]));
  const autoProceedPrs = answerablePrs === hydrated.prs
    ? answeredPrs : hydrated.prs.map(pr => answeredByNumber.get(pr.number) ?? pr);
  let holdPrs = autoProceedPrs;
  try {
    holdPrs = excuseMergeGateHolds(autoProceedPrs, {
      repo: resolvedRepo ?? CONSTELLATION_REPOS[repoKey].slug,
      readMergeGateVerdict, readFreeze, mergeGateSetting, env,
    });
  } catch { /* An unreadable verdict must retain the original red checks. */ }
  try {
    holdPrs = annotateMergeGateAdmission(holdPrs, {
      repo: resolvedRepo ?? CONSTELLATION_REPOS[repoKey].slug, readMergeGateVerdict,
    });
  } catch { /* Unannotated rows fail closed at CI-heal admission. */ }
  const { prs: redPrs, mainRedWindows, mainLatestCheckRuns } = enrichMainRed(holdPrs, { repo: resolvedRepo ?? CONSTELLATION_REPOS[repoKey].slug, defaultBranch, requiredChecks });
  // live incident, PR #2752 (#4034/#2748) — attach `alreadyLandedInMain` to any PR carrying
  // `merge-status:conflicting` whose own content is already, file-by-file, present on `main`. Costs nothing
  // beyond the label scan `readPrs` already fetched every field for when no PR carries that label.
  const alreadyLandedPrs = enrichAlreadyLanded(redPrs, { repo: resolvedRepo, defaultBranch, ...(readOnly ? { readOnly: true } : {}) });
  // #4265 — attach each stacked PR's own base ref's current tip, purely locally, no `gh` cost.
  const baseRefPrs = enrichBaseRef(alreadyLandedPrs, { defaultBranch });
  let fixSettings = {};
  try { fixSettings = loadFixSettings({ env }); } catch { /* No exemption without settings. */ }
  const mainSha = resolveMainSha(defaultBranch);
  console.error(`fix.conflictFixesPerPass=${fixSettings?.conflictFixesPerPass ?? 0} (source: ${fixSettings?.sources?.conflictFixesPerPass ?? 'unknown'})`);
  const conflictCap = fixSettings?.conflictFixExemptPerPass;
  console.error(`fix.conflictFixExemptPerPass=${conflictCap ?? 0} (source: ${fixSettings?.sources?.conflictFixExemptPerPass ?? 'unknown'})`);
  const conflictPrs = Number.isInteger(conflictCap) && conflictCap > 0
    ? enrichConflictDisposition(baseRefPrs, { defaultBranch, mainSha, compute: ({ pr, includeRefEvidence }) => {
      const cwd = repoKey === 'we' ? REPO_ROOT : resolveLanePoolRepoPath(CONSTELLATION_REPOS[repoKey].slug);
      return cwd ? gitMergeTreeParsed({ pr, cwd, includeRefEvidence, ...(readOnly ? { exec: readOnlyGitExec } : {}) }) : null;
    } }) : baseRefPrs;
  // #4263 — re-check any `waiting-on-system-fix` escalation's named fix PR for having since landed.
  const fixerLadder = loadLadder();
  if (fixerLadder.error) console.error(`fixer-escalation: ignoring the local override, using the platform default: ${fixerLadder.error}`);
  const prsBeforeMechanical = enrichScopeBloat(enrichCodeQL(enrichRulings(enrichReferralAutoResolve(enrichLedgerHolds(enrichReferralHolds(enrichTimeouts(enrichFixClaims(enrichSystemFix(enrichEscalationBase(conflictPrs, { repo: CONSTELLATION_REPOS[repoKey].slug, defaultBranch }), { repo: resolvedRepo }), { repo: repoKey }),
    { repo: CONSTELLATION_REPOS[repoKey].slug }), { repo: CONSTELLATION_REPOS[repoKey].slug, now }), { repo: CONSTELLATION_REPOS[repoKey].slug, now, env, ...(readOnly ? { readOnly: true } : {}) }), { repo: CONSTELLATION_REPOS[repoKey].slug, env }), { humanAt: fixerLadder.humanAt }), { repo: CONSTELLATION_REPOS[repoKey].slug }),
    { repo: CONSTELLATION_REPOS[repoKey].slug, defaultBranch });
  if (repoKey === 'we') enrichOwedMainRule(prsBeforeMechanical, { repo: CONSTELLATION_REPOS[repoKey].slug, settings: resolveRefreshSettings({ env }) });
  const mechanicalSetting = mechanicalRoundsSetting(loadMechanicalRoundsSetting, env);
  // The git evidence is read in THIS checkout, so only for the repo it is a clone of (WE); elsewhere no PR carries
  // facts and the normal cap applies. Skipped entirely when mechanical rounds count toward the cap.
  const prsBeforeRulings = repoKey === 'we' && mechanicalSetting.mechanicalRoundsCountTowardCap === false
    ? enrichMechanicalRound(prsBeforeMechanical, { defaultBranch, ...(readOnly ? {
      readFacts: options => readMechanicalRoundFacts({ ...options, exec: readOnlyGitExec }),
      readRoundCommits: options => readRoundCommits({ ...options, exec: readOnlyGitExec }),
    } : {}) }) : prsBeforeMechanical;
  const rulingPrs = step('enrich-review-churn', () => enrichPrsWithReviewChurn(enrichStandingRulingGrants(prsBeforeRulings, { repo: CONSTELLATION_REPOS[repoKey].slug }), { repo: CONSTELLATION_REPOS[repoKey].slug }));
  const listedAgents = readAgents(readOnly ? { readOnly: true } : {});
  const agents = preserveIncomplete(listedAgents, enrich(listedAgents));
  const owedCiRerunSetting = loadOwedCiRerunSettings({ env });
  console.error(`fix.owedCiRerun rerun=${owedCiRerunSetting.value.rerun} maxRerunsPerHead=${owedCiRerunSetting.value.maxRerunsPerHead} (${owedCiRerunSetting.source})`);
  const staleCiRerunSetting = loadStaleCiRerunSetting({ env });
  console.error(`fix.staleCiRerun=${staleCiRerunSetting.value} (${staleCiRerunSetting.source})`);
  const standDownHoldsAcrossHeads = loadStandDownHoldsAcrossHeads({ env });
  console.error(`fix.standDownHoldsAcrossHeads=${standDownHoldsAcrossHeads.value} (source: ${standDownHoldsAcrossHeads.source})`);
  const timing = resolveTimingPolicy({ env });
  const prs = step('enrich-verify-green', () => enrichVerifyGreen(rulingPrs, { policy: timing.review, env }));
  const plannerInput = {
    reviewTiming: timing.review, fixTiming: timing.fix,
    standDownHoldsAcrossHeads,
    owedCiRerun: owedCiRerunSetting.value,
    staleCiRerun: staleCiRerunSetting.value,
    roundCap: resolveRoundCap(env),
    repo: repoKey, prs, agents, durableCounts: durableCountsFrom(prs), now, defaultBranch, mainRedWindows,
    mainLatestCheckRuns, requiredChecks, mainSha, fixerLadder,
    ...fixCapSettings(() => fixSettings, env, loadTakeoverBudget),
    ...operatorRulingRoundsSetting(loadOperatorRulingRounds, env),
    ...roundExtensionAnchorSetting(loadRoundExtensionAnchorSetting, env),
    ...takeoverReviewSetting(loadReviewSettings, env),
    ...mechanicalSetting,
    ...prOwnershipSettings(loadPrOwnership, env),
    // Card xu1nixv — the red-main fix PR's fast lane (published by the health watch; absent/expired = null).
    mainRedPriority: readPriority(),
    ...(readOnly ? { shadowDeps: { mode: 'off', appendLine: () => {}, readLocals: () => undefined } } : {}),
  };
  const plan = step('plan', () => planReconcile(plannerInput));
  if (!readOnly) {
    for (const r of plan.refusals) {
      if (r.kind !== 'not-our-request' || r.owner !== 'not-ours') continue;
      try {
        publishNeedsYou({ repo: CONSTELLATION_REPOS[repoKey].slug, pr: r.prNumber, head: r.headRefOid ?? '',
          kind: 'not-our-request', reason: OWN_REQUESTS_ONLY, title: '' });
      } catch (e) { console.error(`reconcile-pass: needs-you line not written (${String(e?.code ?? e?.name ?? 'unknown')})`); }
    }
  }
  if (owedFixIo) {
    const safeLog = s => { try { stepLog(s); } catch {} };
    try { runOwedFixShadow(plannerInput, owedFixIo, safeLog); }
    catch (e) { safeLog('owed-fix-shadow: error ' + String(e?.code ?? e?.name ?? 'unknown')); }
  }
  const { prs: _prs, agents: _agents, repo: _repo, now: _now, durableCounts: _counts, ...plannerOptions } = plannerInput;
  return { ...plan, ...(readOnly ? { enrichedPrs: prs, agentList: agents, agentsIncomplete: Object.hasOwn(agents, 'incomplete'), plannerOptions } : {}), owedTriggers: hydrated.owedTriggers, notes: [...hydrated.notes, ...plan.notes], refusals: [...hydrated.refusals, ...plan.refusals], prs: rawPrs.length, agents: agents.length,
    openPrFiles: rawPrs.map((pr) => ({ pr: pr.number, files: Array.isArray(pr.files) && pr.files.length < 100
      ? pr.files.map((file) => typeof file === 'string' ? file : file.path) : null })),
  };
}

/**
 * we:scripts/conveyor/reconcile-pass.mjs#defaultResolveMainSha — #2787-live-incident (2026-09-27):
 * `origin/<ref>`'s own current tip, read with a PLAIN local `git rev-parse` — no `gh`, no network call of its
 * own beyond whatever fetch already happened this tick (this process's own checkout is kept fresh by the
 * SAME `assertMainNotStale` staleness guard `reconcile-fix-dispatch.mjs#runReconcileFixDispatch` already runs
 * before this pass, so `origin/<ref>` is already current by the time this reads it). Best-effort: no local git,
 * no such ref, any failure at all — degrades to `null`, exactly like every other best-effort reader in this
 * file (`defaultFetchRef`, `defaultReadMergeBase`) — a lost sha is a strictly smaller loss than failing the
 * whole reconcile pass over it.
 * @param {string} ref
 * @param {{exec?:Function}} [o]
 * @returns {string|null}
 */
export function defaultResolveMainSha(ref, { exec = execFileSync } = {}) {
  try {
    const out = String(exec('git', ['rev-parse', `origin/${ref}`], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 10_000,
    }) || '').trim();
    return isSha(out) ? out : null;
  } catch {
    return null;
  }
}

// ── IO SHELL (runs only as a CLI — the exports above stay side-effect-free on import) ──────────────────────────
const IS_CLI = process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname);
if (IS_CLI) {
  const flags = {};
  for (const a of process.argv.slice(2)) {
    if (!a.startsWith('--')) continue;
    const eq = a.indexOf('=');
    if (eq === -1) flags[a.slice(2)] = true;
    else flags[a.slice(2, eq)] = a.slice(eq + 1);
  }
  let result;
  // A later read can fail after successful steps. Keep their diagnostics out of a
  // failed child's first line: live-smoke classifies the original failure summary.
  const stepLines = [];
  try {
    result = runReconcilePass({
      stepLog: line => stepLines.push(line),
      repo: typeof flags.repo === 'string' ? flags.repo : null,
      ...(typeof flags['prs-file'] === 'string' ? { readPrs: () => readPrsFromFile(flags['prs-file']) } : {}),
      ...(typeof flags['agents-file'] === 'string' ? { readAgents: () => readPrsFromFile(flags['agents-file']) } : {}),
    });
  } catch (e) {
    traceFromEnv()?.finish('failure');
    process.stderr.write(`✗ reconcile pass could not read state: ${String((e && e.message) || e).split('\n')[0]}\n`);
    process.exit(1);
  }
  for (const line of stepLines) console.error(line);
  traceFromEnv()?.finish('success');
  if (flags.json) process.stdout.write(JSON.stringify(result) + '\n');
  else process.stdout.write(formatReport(result) + '\n');
}

/** xng7q1p: complete Vitest failure inventories only; a timeout substring is not evidence.
 * ANSI colour and GitHub timestamps are transport, not part of a test's identity.
 */
export function parseTimeoutFailures(log) {
  const incomplete = () => ({ complete: false, reason: 'incomplete-failure-inventory', failures: [] });
  // Reject, never truncate: partial inventories must not authorize a rerun.
  if (typeof log !== 'string' || log.length > 2 * 1024 * 1024) return incomplete();
  const lines = log.split('\n');
  if (lines.some((line) => line.length > 16 * 1024)) return incomplete();
  const failures = [];
  let summaryCount = 0, failedCount = 0, duration = false, current = null;
  for (const raw of lines) {
    const line = raw.replace(/\x1b\[[0-9;]*m/g, '').replace(/^\d{4}-\d\d-\d\dT[^ \t]+[ \t]/, '').trim();
    if (/Failed Suites|Unhandled Errors|Unhandled Rejection|\btruncated\b/i.test(line)) return incomplete();
    const summary = /^Tests[ \t]+(\d+) failed\b/.exec(line);
    if (summary) { summaryCount++; failedCount = Number(summary[1]); }
    if (/^Duration[ \t]+[\d.]+/.test(line)) duration = true;
    if (/^FAIL[ \t]/.test(line)) {
      const match = /^FAIL[ \t]+([^ \t]+\.(?:test|spec)\.[cm]?[jt]sx?)[ \t]+>[ \t]+(.+)$/.exec(line);
      if (!match) return incomplete();
      current = { path: match[1], name: match[2], kind: 'other' };
      failures.push(current);
    } else if (/^Test Files[ \t]/.test(line)) current = null;
    else if (current && /^Error: Test timed out in \d+ms\./.test(line)) current.kind = 'test-timeout';
  }
  if (summaryCount !== 1 || !duration || !failures.length || failures.length !== failedCount) return incomplete();
  return { complete: true, failures };
}

/** Conservative impact walk. All changed input categories use the same closure; non-source
 * changes and unresolved/ambient edges refuse. No "docs are harmless" exemption.
 * Sources are immutable, head-bound blobs supplied by the reader, never the checkout's worktree.
 */
export function timeoutImpact({ changed, sources, roots, head, sourceHead }, ts) {
  if (head !== sourceHead || !Array.isArray(roots) || !roots.length) return 'unbound-impact-evidence';
  const paths = changed.flatMap((f) => [f.filename, f.previous_filename].filter(Boolean));
  // A backlog card (`backlog/<id>.md`) is documentation: never imported, never a test fixture or setup file
  // (PR #3826 was card-only; the blanket "non-source ⇒ unknown" rule made every card PR ineligible forever).
  const isBacklogCard = (p) => /^backlog\/[^/]+\.md$/.test(p);
  // CARD-ONLY diffs cannot be reached by an import edge, and the failure being retried is a TIMEOUT (never an
  // assertion on content), so the walk is narrowed to the FAILING TESTS' own relative closure (it still refuses
  // an unresolvable relative import). Ambient `process`/external-package edges — which every test and the
  // shared vite config have — no longer defeat it; they cannot carry a card.
  const cardOnly = paths.length > 0 && paths.every(isBacklogCard);
  if (paths.some((p) => !isBacklogCard(p) && (!/\.[cm]?[jt]sx?$/.test(p)
      || /(^|\/)(?:[^/]*config[^/]*|[^/]*setup[^/]*|fixtures?|data|__fixtures__)(\/|\.)/i.test(p)))) {
    return 'changed-input-impact-unknown';
  }
  const seen = new Set();
  const visit = (path) => {
    if (paths.includes(path)) return `changed-dependency:${path}`;
    if (seen.has(path)) return null;
    seen.add(path);
    const source = sources[path];
    if (typeof source !== 'string') return `unresolved-dependency:${path}`;
    const parsed = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true);
    if (parsed.parseDiagnostics.length) return `unparseable-dependency:${path}`;
    let unknown = false;
    const imports = [];
    const scan = (node) => {
      if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
        if (node.moduleSpecifier) imports.push(node.moduleSpecifier.text);
      }
      // Computed imports, require, code generation and ambient IO defeat static closure.
      if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) unknown = true;
      // Vitest's runtime loaders bypass import declarations, including aliases/destructuring.
      // Fail closed on references as well as calls; native dynamic imports already do the same.
      if ((ts.isIdentifier(node) || ts.isStringLiteral(node))
          && ['importActual', 'importMock'].includes(node.text)) unknown = true;
      if (ts.isElementAccessExpression(node) && !ts.isStringLiteral(node.argumentExpression)) unknown = true;
      if (ts.isIdentifier(node) && /^(require|eval|Function|process|global|globalThis|window|document|fetch|XMLHttpRequest|WebSocket|Worker|importScripts|Deno|Bun)$/.test(node.text)) unknown = true;
      if (ts.isMetaProperty(node)) unknown = true;
      if (ts.isShorthandPropertyAssignment(node) && ['setupFiles', 'globalSetup'].includes(node.name.text)) unknown = true;
      if (ts.isPropertyAssignment(node) && ['setupFiles', 'globalSetup'].includes(node.name.text)) {
        const values = ts.isArrayLiteralExpression(node.initializer) ? [...node.initializer.elements] : [node.initializer];
        if (values.some((v) => !ts.isStringLiteral(v))) unknown = true;
        else imports.push(...values.map((v) => v.text));
      }
      ts.forEachChild(node, scan);
    };
    scan(parsed);
    if (unknown && !cardOnly) return `unknown-dependency-edge:${path}`;
    // Include setup/globalSetup literal entries even though these are not import declarations.
    for (const m of source.matchAll(/\b(?:setupFiles|globalSetup)\s*:\s*(\[[^\]]*\]|['"][^'"]+['"])/g)) {
      for (const s of m[1].matchAll(/['"]([^'"]+)['"]/g)) imports.push(s[1]);
    }
    for (const spec of imports) {
      if (spec === 'vitest' || spec === 'vitest/config') continue;
      if (!spec.startsWith('.')) { if (cardOnly) continue; return `unknown-external-dependency:${spec}`; }
      const base = posix.normalize(posix.join(posix.dirname(path), spec));
      const candidates = [base, ...['.ts', '.mjs', '.js', '.tsx', '/index.ts', '/index.js'].map((ext) => base + ext)];
      const resolved = candidates.find((p) => Object.hasOwn(sources, p));
      if (!resolved) return `unresolved-dependency:${base}`;
      const reason = visit(resolved);
      if (reason) return reason;
    }
    return null;
  };
  const walkRoots = cardOnly ? roots.filter((r) => /\.test\.[cm]?[jt]sx?$/.test(r)) : roots;
  if (cardOnly && !walkRoots.length) return 'unbound-impact-evidence';
  for (const root of walkRoots) { const reason = visit(root); if (reason) return reason; }
  return null;
}

export function classifyTimeoutEvidence(evidence, { repo, pr, head, ts }) {
  const no = (reason) => ({ eligible: false, reason });
  if (!evidence || evidence.repo !== repo || evidence.pr !== pr || evidence.head !== head) return no('wrong-repo-pr-head');
  if (!evidence.diffComplete || !Array.isArray(evidence.changed) || !evidence.checksComplete) return no('incomplete-diff-or-checks');
  if (!evidence.roots?.length) return no('unknown-test-configuration');
  if (!evidence.jobs?.length || !evidence.failedChecks?.length) return no('missing-failed-jobs');
  const covered = new Set();
  const failures = [];
  for (const job of evidence.jobs) {
    if (job.repo !== repo || job.head !== head || !Number.isSafeInteger(job.run) || !Number.isSafeInteger(job.job)
        || !Number.isSafeInteger(job.attempt) || job.attempt < 1 || job.status !== 'completed' || job.conclusion !== 'failure'
        || job.logJob !== job.job || job.logAttempt !== job.attempt || !job.workflow) return no('unbound-or-nonterminal-job');
    const inventory = parseTimeoutFailures(job.log);
    if (!inventory.complete) return no(inventory.reason);
    if (inventory.failures.some((f) => f.kind !== 'test-timeout')) return no('mixed-failure-kinds');
    covered.add(job.job);
    failures.push(...inventory.failures);
  }
  if (evidence.failedChecks.some((id) => !covered.has(id)) || covered.size !== evidence.failedChecks.length) return no('unaccounted-failing-check');
  const reason = timeoutImpact({ ...evidence, roots: [...(evidence.roots ?? []), ...failures.map((f) => f.path)] }, ts);
  if (reason) return no(reason);
  const signature = createHash('sha256').update(JSON.stringify(failures.map((f) => [f.path, f.name, f.kind]).sort())).digest('hex');
  return { eligible: true, repo, pr, head, signature, failures, jobs: evidence.jobs.map(({ log, ...job }) => job) };
}

/** Name the origin of a failed check. Tolerates `?query`, `/attempts/N` and run-level URLs (resolved to a job via the
 *  run's jobs list, by check name; not exactly one match refuses `ambiguous-check-job`). A check from an app other than
 *  `github-actions` refuses `non-actions-check:<app>`; anything else refuses `unknown-check-origin:<name>:<app>:<url>`.
 *  Every refusal names the check so the next occurrence explains itself. Returns [full, repo, run, job]. */
export function resolveCheckOrigin(c, { repo, api }) {
  const url = c.details_url ?? null;
  const app = c.app?.slug ?? null;
  const where = (() => { try { const u = new URL(url); return `${u.host}${u.pathname}`; } catch { return url; } })();
  const m = url?.match(/^https:\/\/github\.com\/([^/]+\/[^/]+)\/actions\/runs\/(\d+)(?:\/attempts\/\d+)?(?:\/job\/(\d+))?(?:[?#].*)?$/);
  if (!m || m[1] !== repo) {
    if (app && app !== 'github-actions') throw new Error(`non-actions-check:${app}:${c.name}`);
    throw new Error(`unknown-check-origin:${c.name}:${app}:${where}`);
  }
  if (m[3]) return [m[0], m[1], m[2], m[3]];
  const jobs = (api(`repos/${repo}/actions/runs/${m[2]}/jobs?filter=latest&per_page=100`).jobs ?? []).filter((j) => j.name === c.name);
  if (jobs.length !== 1) throw new Error(`ambiguous-check-job:${c.name}:${jobs.length}`);
  return [m[0], m[1], m[2], String(jobs[0].id)];
}

/** A failed check that is not primary evidence: `review-gate` (red by design under a review hold) and the
 *  aggregate `test` job when at least one `test-shard (N)` or `integration` job also failed (it only mirrors its shards). */
export function isDerivedTimeoutCheck(check, checks = []) {
  if (check?.name === 'review-gate') return true;
  // LIVE INCIDENT 2026-10-06, PR #4141: `daemon-soak` is the aggregator over `soak-shard (N)` exactly as `test` is over
  // `test-shard (N)`. Its own ~4 s log has no vitest summary, so counting it as evidence made every real soak failure an
  // `incomplete-failure-inventory` refusal that masked the PR's real owner state. The failed shard carries the evidence.
  const aggregateOf = { test: /^(?:test-shard \(\d+\)|integration)$/, 'daemon-soak': /^soak-shard \(\d+\)$/ }[check?.name];
  return !!aggregateOf
    && checks.some((c) => aggregateOf.test(c?.name ?? '') && !['success', 'skipped', 'neutral'].includes(c.conclusion));
}

/** Repository-explicit, bounded, read-only collector. Any pagination/truncation/head race refuses.
 * This deliberately declines logs with aggregate/build failures: every failed check must carry a
 * complete test inventory. That includes the historical #3415 aggregate "test" failure.
 */
export function readTimeoutEvidence(pr, opts = {}) {
  return readWithTimeoutRetry(() => readTimeoutEvidenceOnce(pr, opts), opts.sleep);
}

/** Re-run a read that came back `unknown` (a timed-out gh read) with bounded backoff; any other result returns at once. */
function readWithTimeoutRetry(readOnce, pause = syncSleep) {
  for (let attempt = 0; ; attempt++) {
    const result = readOnce();
    if (!result?.unknown || attempt >= EVIDENCE_READ_BACKOFF_MS.length) return result;
    pause(EVIDENCE_READ_BACKOFF_MS[attempt]);
  }
}

function readTimeoutEvidenceOnce(pr, { repo, exec = execFileSyncThrottled, ts, reader: readerOverride = null, facts: factsOverride = null } = {}) {
  const deadline = Date.now() + 15_000;
  // perf C1d — facts-first stale-head refusal, ETag reads and the immutable job/log/file cache live in `fix-facts.mjs`
  // (`WE_FIX_FACTS=0` = the plain `gh api` reads this function always made). An injected `exec` (tests, soak) keeps
  // the plain path unless the caller also injects `reader`.
  const reader = readerOverride ?? (exec === execFileSyncThrottled
    ? makeFixEvidenceReader({ repo, pr: pr.number, head: pr.headRefOid, exec, deadline })
    : null);
  const plainApi = (path, raw = false) => {
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new Error('evidence-read-deadline');
    const value = exec('gh', raw ? ciJobLogApiArgs(path) : ['api', path], { encoding: 'utf8', timeout: remaining, maxBuffer: 16 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
    return raw ? String(value) : JSON.parse(value);
  };
  const api = reader?.api ?? plainApi;
  const rawLog = reader?.readLog ?? ((job) => plainApi(`repos/${repo}/actions/jobs/${job.id}/logs`, true));
  const readLog = job => {
    try { return rawLog(job); } catch (error) {
      if (isEvidenceReadTimeout(error)) throw error;
      throw Object.assign(new Error('log-unreadable'), { reason: 'log-unreadable', cause: error });
    }
  };
  const factsGate = reader || factsOverride ? (factsOverride ?? checkFixFacts)({ repo, number: pr.number, head: pr.headRefOid }) : null;
  if (factsGate?.stale) return { eligible: false, reason: `timeout-evidence:${factsGate.reason}` };
  const head = pr.headRefOid;
  try {
    const pull = api(`repos/${repo}/pulls/${pr.number}`);
    if (pull.head.sha !== head || pull.state !== 'open') throw new Error('stale-head');
    const changed = [];
    for (let page = 1; page <= 30; page++) {
      const batch = api(`repos/${repo}/pulls/${pr.number}/files?per_page=100&page=${page}`);
      changed.push(...batch);
      if (batch.length < 100) break;
    }
    if (changed.length !== pull.changed_files || changed.length >= 3000) throw new Error('incomplete-diff');
    const checks = [];
    let total;
    for (let page = 1; page <= 30; page++) {
      const batch = api(`repos/${repo}/commits/${head}/check-runs?per_page=100&page=${page}&filter=latest`);
      total = batch.total_count;
      checks.push(...batch.check_runs);
      if (checks.length >= total) break;
    }
    if (checks.length !== total) throw new Error('incomplete-checks');
    const statuses = api(`repos/${repo}/commits/${head}/status`);
    if (statuses.total_count !== 0) throw new Error('unaccounted-commit-status');
    if (checks.some((c) => c.status !== 'completed')) throw new Error('checks-pending');
    // LIVE INCIDENT 2026-10-04, PR #3826 (card-only, test-shard (2) hit the 5000 ms default on an UNTOUCHED test):
    // the inventory counted ten `review-gate` runs (red BY DESIGN while a review label is held — never CI
    // evidence) and the derived aggregate `test` job (red only because its shard needed-failed, no vitest summary
    // of its own), so the log reads blew the 15 s evidence deadline / the aggregate read as an "incomplete
    // inventory" and the PR could never be classified eligible for the re-run that does not spend heal budget.
    // PR #4651 (2026-10-09): judge only the run GitHub's branch protection judges (newest check suite per name), so a
    // cancelled run already superseded by a newer suite is never re-run, and a newest-suite cancel always is.
    const redChecks = authoritativeCheckRuns(checks).filter((c) => !['success', 'skipped', 'neutral'].includes(c.conclusion));
    const reviewHoldOnly = redChecks.every((c) => c.name === 'review-gate');
    const failed = redChecks.filter((c) => !isDerivedTimeoutCheck(c, checks));
    const jobs = failed.map((c) => {
      const match = resolveCheckOrigin(c, { repo, api });
      const job = api(`repos/${repo}/actions/jobs/${match[3]}`);
      const run = api(`repos/${repo}/actions/runs/${match[2]}`);
      if (job.id !== Number(match[3]) || job.run_id !== run.id || run.head_sha !== head || job.head_sha !== head
          || run.repository.full_name !== repo || job.run_attempt !== run.run_attempt) throw new Error('wrong-run-head-attempt');
      // Outage fix: a cancelled / startup_failure / no-runner job has NO log, so the read below 404'd and the PR
      // was refused forever. Classify first; never read a log that cannot exist.
      // A cancelled test shard, and any job cancelled after a long run whose every step is known not to have failed, is
      // repeated once for the head: a hang comes back, and then the head goes to ci-heal. Any other job keeps its log read.
      const cancelledShard = String(job.conclusion).toLowerCase() === 'cancelled'
        && (/^(?:test|soak)-shard(?:\s|$)/.test(job.name ?? '') || (isHungJob(job) && job.steps?.length > 0
          && job.steps.every((s) => ['success', 'skipped', 'neutral', 'cancelled'].includes(s?.conclusion))));
      const infra = cancelledShard || isInfraCancelledJob(job);
      const log = infra ? '' : readLog(job);
      // The shared transport makes escape-coded whole-job logs newly readable. Without failed-step
      // attribution, a passing step's timeout fixture could authorize a rerun of an unrelated failure.
      // Keep these logs available to CI-heal, but refuse timeout eligibility until attribution exists.
      if (/[\x1b\x9b]/.test(log)) throw new Error('unattributed-job-log');
      return { repo, head, run: run.id, job: job.id, name: job.name, attempt: job.run_attempt, workflow: run.path,
        aggregateGate: isAggregateGateFailure(job), status: job.status, conclusion: job.conclusion, logJob: job.id, logAttempt: job.run_attempt,
        url: job.html_url, infra, cancelledShard, log };
    });
    const infraClass = classifyInfraCancelled(jobs);
    if (infraClass.kind === 'infra-only') {
      const after = api(`repos/${repo}/pulls/${pr.number}`);
      if (after.head.sha !== head) throw new Error('stale-head');
      const signature = createHash('sha256').update(JSON.stringify(['infra-cancelled', head, infraClass.runs.map((r) => r.run).sort()])).digest('hex');
      return { eligible: true, infraCancelled: true, cancelledShard: jobs.some(j => j.cancelledShard), repo, pr: pr.number, head, signature,
        jobs: infraClass.runs.map((r) => ({ repo, head, run: r.run, job: r.job, attempt: r.attempt })) };
    }
    if (infraClass.kind === 'mixed') return { eligible: false, reason: 'mixed-infra-cancelled-and-real-failure' };
    // Refuse incomplete/mixed inventories before the more expensive immutable source reads.
    // Nothing left after dropping derived checks (review-gate red BY DESIGN under a review hold, or a superseded
    // cancelled suite) is not an unreadable inventory: say so, or reconcile files an operator ruling-needed event
    // ("incomplete failure inventory ... rerun spent") for a PR whose CI is green (live 2026-11-09, #6612/#6621).
    // Only when review-gate is the SOLE red check; any other empty-jobs case (e.g. a superseded shard hiding a red aggregate) stays an incomplete inventory.
    if (!jobs.length && reviewHoldOnly) throw new Error('no-primary-failed-checks');
    if (!jobs.length || jobs.some((j) => !parseTimeoutFailures(j.log).complete)) throw new Error('incomplete-failure-inventory');
    const tree = api(`repos/${repo}/git/trees/${head}?recursive=1`);
    if (tree.truncated) throw new Error('truncated-source-tree');
    const sourceEntries = tree.tree.filter((e) => e.type === 'blob' && /\.[cm]?[jt]sx?$/.test(e.path));
    const roots = sourceEntries.filter((e) => /(^|\/)(?:vitest|vite)\.config\./.test(e.path)).map((e) => e.path);
    if (!roots.length) throw new Error('unknown-test-configuration');
    // Lazy blob map: the classifier's dependency walk reads only the reachable closure.
    const entries = new Map(sourceEntries.map((e) => [e.path, e.sha]));
    let reads = 0;
    const cache = {};
    const sources = new Proxy(Object.fromEntries([...entries.keys()].map((p) => [p, null])), {
      get(target, path) {
        if (!entries.has(path)) return undefined;
        if (!Object.hasOwn(cache, path)) {
          if (++reads > 100) throw new Error('impact-read-budget');
          const blob = api(`repos/${repo}/git/blobs/${entries.get(path)}`);
          if (blob.encoding !== 'base64') throw new Error('unknown-blob-encoding');
          cache[path] = Buffer.from(blob.content, 'base64').toString('utf8');
        }
        return cache[path];
      },
    });
    const parser = ts ?? createRequire(import.meta.url)('typescript');
    const result = classifyTimeoutEvidence({ repo, pr: pr.number, head, sourceHead: head, changed, diffComplete: true,
      checksComplete: true, failedChecks: jobs.map((j) => j.job), jobs, sources, roots }, { repo, pr: pr.number, head, ts: parser });
    const after = api(`repos/${repo}/pulls/${pr.number}`);
    if (after.head.sha !== head || after.base.sha !== pull.base.sha || after.changed_files !== pull.changed_files) throw new Error('stale-head-or-diff');
    return result;
  } catch (error) {
    if (isEvidenceReadTimeout(error)) return { eligible: false, unknown: true, reason: `timeout-evidence-unknown:${error.message}` };
    return error.reason === 'log-unreadable'
      ? { eligible: false, reason: 'log-unreadable' }
      : { eligible: false, reason: `timeout-evidence:${error.message}` };
  }
}

function defaultReadCheckOrigin({ repo, head, name, exec = execFileSyncThrottled }) {
  if (!repo || !head || !name) return null;
  try {
    const checks = readCommitCheckRuns(head, { exec, repo, checkName: name });
    return authoritativeCheckRuns(checks).find((check) => check.name === name)?.details_url ?? null;
  } catch {
    return null;
  }
}

export function enrichPrsWithTimeoutEvidence(prs, {
  repo, read = readTimeoutEvidence, readBudget = readTimeoutBudget, enabled = process.env.WE_CI_TIMEOUT_RERUN_ENABLED !== '0',
  readCheckOrigin = defaultReadCheckOrigin,
  env = process.env, concurrency: requestedConcurrency,
  poolRunner = runTimeoutEvidencePool, log = line => console.error(line),
  clock = Date.now,
  infraMode = resolveInfraCancelledMode(repoKeyForSlug(repo)), infraMaxReruns = DEFAULT_INFRA_CANCELLED_MAX_RERUNS,
} = {}) {
  // GRADUATED 2026-10-04 (PR #3826): the opt-in flag was never set on the edge, so the re-run that does not spend
  // heal budget was dead code and a flaky-timeout PR burned 3/3 heals. On by default now; `=0` is the kill switch.
  if (!enabled) return prs;
  const started = clock();
  const setting = resolveTimeoutEvidenceConcurrency({ env });
  const concurrency = Number.isInteger(requestedConcurrency) && requestedConcurrency >= 1 && requestedConcurrency <= 8
    ? requestedConcurrency : setting.value;
  const parallel = read === readTimeoutEvidence && concurrency > 1;
  let reads = 0;
  const safeLog = line => { try { log(line); } catch { /* logging never changes evidence */ } };
  safeLog(`timeout-evidence: ci.timeoutEvidenceConcurrency=${concurrency} (source: ${requestedConcurrency === concurrency ? 'injected' : setting.source})`);
  const pending = [];
  const finish = (pr, timeoutRetryBudget, raw) => {
    let timeoutRetry = raw;
    if (timeoutRetry?.infraCancelled) {
      timeoutRetry = infraMode === 'rerun' ? { ...timeoutRetry, cap: timeoutRetry.cancelledShard ? 1 : infraMaxReruns }
        : { eligible: false, reason: 'infra-cancelled-heal-mode' };
    }
    return { ...pr, timeoutRetry, timeoutRetryBudget };
  };
  try {
    const out = prs.map((pr, index) => {
      if (!(pr.statusCheckRollup ?? []).some((c) => c.name !== 'review-gate'
        && ['failure', 'timed_out', 'cancelled', 'startup_failure'].includes(String(c.conclusion).toLowerCase()))) return pr;
      const timeoutRetryBudget = readBudget({ repo, pr: pr.number, head: pr.headRefOid });
      if (!(pr.statusCheckRollup ?? []).some((c) => c.detailsUrl?.startsWith(`https://github.com/${repo}/actions/runs/`))) {
        let detailsUrl;
        try {
          detailsUrl = readCheckOrigin({ repo, pr: pr.number, head: pr.headRefOid, name: pr.requiredCheckName });
        } catch { /* Unreadable origins remain missing evidence. */ }
        if (typeof detailsUrl !== 'string' || !detailsUrl.startsWith(`https://github.com/${repo}/actions/runs/`)
            || !pr.requiredCheckName || !pr.statusCheckRollup.some((c) => c.name === pr.requiredCheckName)) {
          return { ...pr, timeoutRetryBudget, timeoutRetry: { eligible: false, reason: 'missing-check-origin' } };
        }
        pr = { ...pr, statusCheckRollup: pr.statusCheckRollup.map((c) => c.name === pr.requiredCheckName
          ? { ...c, detailsUrl } : c) };
      }
      reads++;
      if (parallel) { pending.push({ pr, index, timeoutRetryBudget }); return pr; }
      const raw = read(pr, { repo });
      return finish(pr, timeoutRetryBudget, raw);
    });
    if (pending.length) {
      let results;
      try { results = poolRunner(pending.map(row => row.pr), { repo, concurrency }); } catch (error) {
        if (error.code === 'TIMEOUT_EVIDENCE_CLEANUP_FAILED') throw error;
        /* Serial fallback below. */
      }
      pending.forEach(({ pr, index, timeoutRetryBudget }, i) => {
        if (results?.[i] == null) safeLog(`timeout-evidence: serial-fallback repo=${repo} pr=${pr.number} reason=worker-failed-or-deadline`);
        const raw = results?.[i] ?? read(pr, { repo });
        out[index] = finish(pr, timeoutRetryBudget, raw);
      });
    }
    return out;
  } finally {
    safeLog(`timeout-evidence prs=${prs.length} read=${reads} concurrency=${concurrency} ms=${clock() - started}`);
  }
}

/** IO shell enrichment: never consult the ledger when the policy is off. */
export function enrichVerifyGreen(prs, { policy, coordinationRoot, env = process.env, read = hasGreenLedger } = {}) {
  if (!policy?.startBeforeCi) return prs;
  const dir = greenLedgerDir({ coordinationRoot: coordinationRoot ?? resolveCoordinationRoot({ env }), env });
  return prs.map(pr => {
    let verifyGreen = false;
    try { verifyGreen = read({ dir, sha: pr.headRefOid }) === true; } catch { /* Missing evidence waits for CI. */ }
    return { ...pr, verifyGreen };
  });
}
