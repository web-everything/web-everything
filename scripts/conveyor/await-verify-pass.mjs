import { renderNoPromptCommandRules } from '../lib/no-prompt-command-rules.mjs';
/**
 * The fix daemon's verify-verdict pass — we:backlog/5137-harness-owns-the-verify-wait-not-the-model.md slices 2+3.
 *
 * A fixer used to hold its turn open on `verify-lane.mjs check --wait=540000`, re-running it on every 9-minute
 * timeout (measured: 54 timeouts / ~486 min on 2026-10-05, 15 / ~135 min 12:00–15:30 ET on 2026-10-06). Now it
 * commits, runs `verify-lane.mjs request`, records the wait (`await-verify.mjs mark --ref=… --kind=…`) and ends
 * its turn. This pass, run once per fix-daemon tick, reads every recorded wait and applies a fixed policy:
 *
 *   - verdict still running            → wait (no model turn spent)
 *   - green for EXACTLY the recorded sha, the lane still at that sha, clean, and the verified tree hash equal
 *     to the lane's tree now           → the harness pushes THAT sha (never force) to the recorded `lane/*` ref,
 *                                        then resumes the SAME session to finish its hand-back
 *   - no verdict (absent, infrastructure failure, unproven tree, overdue) → re-request, up to `maxRetries`,
 *                                        then schedule backoff verify-only retries for fixes (other kinds resume with the blocked-on-infra exit)
 *   - red only on timeouts the gate already re-ran alone → resume with a saved-fix hold in WE, a re-dispatch hold elsewhere
 *                                        (the existing quiet-host reverify pass then owns the saved fix)
 *   - timeout-only red under high load (fixes only) → defer until quiet, then reverify the same head, bounded by
 *                                        verify.loadRetry.maxAttempts; exhaustion follows the normal red ladder
 *   - red on attempt `maxReds`         → resume with the gate-red exit (the escalation ladder counts it)
 *   - any other red                    → resume the SAME session with the failing tests attached
 *   - the lane moved / went dirty      → resume: the record no longer describes the lane
 *
 * The gate is never weakened: nothing is pushed unless {@link classifyAwaitVerdict} answers `push`, and the push
 * names the verdict's own sha. Pure core + injectable IO, like we:scripts/conveyor/load-flake-reverify.mjs.
 * Settings: fix.awaitDeliveredStaleMs via policy-cascade (standard 30 min → platform → tool → env WE_AWAIT_VERIFY_DELIVERED_STALE_MS); invalid layers fall through.
 */
import { execFileSync } from 'node:child_process';
import { isDeepStrictEqual } from 'node:util';
import { lstatSync, mkdtempSync, rmSync, existsSync, mkdirSync, copyFileSync, realpathSync } from 'node:fs';
import { tmpdir, loadavg, cpus } from 'node:os';
import { legacyLoadQuiet, reverifyConfig } from './load-flake-reverify.mjs';
import { join, resolve, dirname, sep } from 'node:path';
import { resolveCascade, platformPreference } from '../lib/policy-cascade.mjs';
import { readSettings } from '../lib/settings-files.mjs';
import { fileURLToPath } from 'node:url';
import {
  listStoredAwaitVerify, writeStoredAwaitVerify, clearStoredAwaitVerify, clearStoredAwaitVerifyIf,
  previousCiFailurePending as hasPendingPreviousCi, clearAwaitVerifyRecord, readAwaitVerifyRecord,
  resolveAwaitVerifyTtlMs, AWAIT_VERIFY_REF_RE, AWAIT_VERIFY_NO_PUSH_KINDS, isHarnessRecord,
  readSelfReview, selfReviewHold, selfReviewStoreDir, selfReviewBelongsTo,
} from './await-verify.mjs';
import { readVerifyMarker, verifyGateDecision } from '../lib/lane-verify.mjs';
import { computeWorkingTreeHash } from '../lib/verify-lane-gate.mjs';
import { repoKeyForSlug } from '../lib/constellation-repos.mjs';
import { laneGitConfigArgs, laneGitHardeningEnv, laneFilterDrivers, LANE_CONFIG_LIST_ARGS } from '../lib/lane-git-hardening.mjs';
import { defaultPoolRoot } from '../lib/lane-pool-paths.mjs';
import { readFixDispatchClaim } from './fix-claim-store.mjs';
import { listWrappedWorkerAgents, requestWrappedResume } from '../operations/worker-wrapper-launch.mjs';
import { AGENT_GONE_STATES } from './lease-reaper.mjs';
import { loadVerifyRecoverySettings } from '../lib/verify-recovery-settings.mjs';
import { loadFixPushPolicy, formatFixPushPolicyLine } from '../lib/fix-push-policy.mjs';
import { resolveTimingPolicy } from '../lib/review-timing-settings.mjs';
import { fixPushGate } from '../lib/review-timing.mjs';
import { latestFailingMergeGate, freezeOnlyMergeGateHold, readMergeGateVerdict, readMergeGateRun } from '../lib/merge-gate-hold-class.mjs';
import { readMainCiRuns } from '../lib/main-ci-reader.mjs';
import { mainRedState } from './main-ci-red-core.mjs';
import { readSharedFreeze } from '../lib/red-main-freeze-shared.mjs';
import { runGhSync } from '../lib/gh-throttle.mjs';
import { fenceUntrusted, FENCED_DATA_RULE } from '../lib/mandate-fence.mjs';
import { readReviewHead, readReviewChecks } from '../lib/review-ci-gate-io.mjs';
import { getRequiredStatusChecks } from '../lib/required-status-checks.mjs';
import { headCiVerdict } from './fix-push-ci.mjs';
import { collapseRollupToLatestPerName } from '../lib/rollup-collapse.mjs';
import { listSalvage, writeSalvage, clearSalvage, planSalvage, resolveSalvageTuning, salvageKey, stashCommit, salvageStoreDir } from './verified-push-salvage.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Policy limits. `maxReds` counts the record's own `attempt` (the fixer bumps it on each re-mark). */
/** Longest one load deferral may wait for a quiet host before the red follows the normal ladder (2h). */
export const AWAIT_LOAD_DEFER_MAX_MS = 2 * 60 * 60_000;
export const AWAIT_VERIFY_LIMITS = Object.freeze({ maxReds: 3, maxRetries: 2, maxResumeFailures: 3, selfReviewMaxMs: 30 * 60_000, deliveredStaleMs: 30 * 60_000 });
/** Delivered-stale window through policy-cascade (standard → platform → tool `fix.awaitDeliveredStaleMs` → env). Returns ms and source layer. */
export function resolveDeliveredStale(env = process.env, { platform, tool, defaultMs = AWAIT_VERIFY_LIMITS.deliveredStaleMs } = {}) {
  const raw = env?.WE_AWAIT_VERIFY_DELIVERED_STALE_MS;
  const envMs = /^\d+$/.test(String(raw ?? '')) ? Number(raw) : undefined;
  const r = resolveCascade({
    standard: { awaitDeliveredStaleMs: defaultMs }, platform, tool,
    envValues: { awaitDeliveredStaleMs: envMs },
    valid: { awaitDeliveredStaleMs: v => Number.isSafeInteger(v) && v > 0 },
  });
  return { ms: r.value.awaitDeliveredStaleMs, source: r.sources.awaitDeliveredStaleMs ?? 'standard' };
}
export function resolveDeliveredStaleMs(env = process.env, opts = {}) { return resolveDeliveredStale(env, opts).ms; }
/** IO only: read the platform/tool layers (missing or unreadable ones fall back). */
function readDeliveredStale(env = process.env, defaultMs) {
  let tool, platform;
  try { tool = readSettings()?.fix; } catch { /* absent tool layer */ }
  try { platform = platformPreference('fix', { env }); } catch { /* absent platform layer */ }
  return resolveDeliveredStale(env, { platform, tool, defaultMs });
}
/** Repo keys with a quiet-host reverify worker (mirrors stand-down.mjs#LOAD_FLAKE_REVERIFY_REPOS). */
export const AWAIT_LOAD_FLAKE_REPO_KEYS = Object.freeze(['we']);
const repoKeyOrNull = (slug) => { try { return repoKeyForSlug(slug) ?? null; } catch { return null; } };

const SHA_RE = /^[a-f\d]{40}$/i;
const lower = (s) => String(s ?? '').toLowerCase();

/** A delivery or prepare wait: no PR yet, nothing for the harness to push (the session's own `open-pr` does). */
export const isNoPushRecord = (record) => AWAIT_VERIFY_NO_PUSH_KINDS.includes(record?.kind);

export { isHarnessRecord } from './await-verify.mjs';

/**
 * A red the gate itself classified as load-only: every failing file was re-run alone, every retried file failed
 * only on Vitest timeouts, and no failing test sits outside the retried set. Pure.
 */
export function isLoadFlakeRed(marker) {
  const retried = Array.isArray(marker?.retriedFailures) ? marker.retriedFailures : [];
  if (!retried.length || !retried.every((f) => f?.kind === 'timeout' && typeof f.file === 'string')) return false;
  const files = new Set(retried.map((f) => f.file));
  const tests = Array.isArray(marker?.failureDetails?.tests) ? marker.failureDetails.tests : [];
  return tests.every((t) => files.has(t?.file));
}

/** Complete per-test timeout evidence; summary text alone cannot exclude assertions. */
export function isTimeoutOnlyRed(marker) {
  if (marker?.status !== 'red' || ['standards', 'scan'].includes(marker.redCause)) return false;
  if (['scan', 'standards', 'guard'].some(phase => marker.phases?.outcomes?.[phase]?.result === 'fail')) return false;
  const details = marker.failureDetails;
  const completeTimeoutInventory = !!details && !details.truncated
    && Array.isArray(details.tests) && details.tests.length > 0
    && details.tests.every(test => typeof test?.file === 'string' && typeof test.name === 'string' && test.timeout === true);
  // A process timeout cannot overrule recorded assertions or incomplete failure evidence.
  if (details !== undefined && !completeTimeoutInventory) return false;
  // A bare exit 124 is only a timeout when no recorded cause names an assertion/in-diff failure.
  const processTimeout = marker.exitCode === 124 && (marker.redCause === undefined || marker.redCause === null || marker.redCause === 'test-timeout');
  return processTimeout || (marker.redCause === 'test-timeout' && completeTimeoutInventory);
}

/** A decision about a known red the load-retry path still owns. It outranks hand-back and is never pushed early. */
export const isLoadRedReason = reason => String(reason ?? '').startsWith('red-load-');

/**
 * Does this record's sha carry a known timeout red still owned by the load-retry path? `loadRetry` is written only on a
 * red and lives until the record is cleared (a green push or a resume); a new `mark` starts a record without it. While it
 * is present, a `running` / overdue / no-verdict decision is the retry in flight, not a fresh unverified wait: the sha is
 * never pushed early and never handed back as a no-op. Pure.
 */
export const hasKnownLoadRed = record => record?.loadRetry !== null && typeof record?.loadRetry === 'object';

/**
 * After a load re-run was persisted, is this red still the verdict it was meant to replace? True when the red started
 * (or finished) no later than the re-run request: the request failed, or the pass crashed between write and request.
 * A red with no readable time cannot prove it is the re-run's own verdict, so it counts as stale too. Pure.
 */
export function isStaleLoadRerunRed(record, marker) {
  const retry = record?.loadRetry;
  if (!retry || retry.waiting !== false || !((retry.attempts ?? 0) > 0)) return false;
  // Records written before `rerunAt` existed stamped the same instant as requestedAt.
  const rerunAt = Date.parse(retry.rerunAt ?? record.requestedAt ?? '');
  const times = [marker?.startedAt, marker?.finishedAt].map(t => Date.parse(t ?? '')).filter(Number.isFinite);
  return !Number.isFinite(rerunAt) || !times.length || Math.max(...times) <= rerunAt;
}

/**
 * The one decision for one record. Pure.
 * @param {{record:object, marker:object|null, lane:{head:string|null, dirty:boolean, treeHash:string|null}|null,
 *   nowMs:number, ttlMs:number, limits?:object, loadHigh?:boolean, loadMaxAttempts?:number}} input
 * @returns {{action:'skip'|'wait'|'push'|'rerequest'|'resume', reason:string, resume?:string}}
 */
export function classifyAwaitVerdict({ record, marker, lane, nowMs, ttlMs, limits = AWAIT_VERIFY_LIMITS, loadHigh = false, loadMaxAttempts = 3 }) {
  if (!isHarnessRecord(record)) return { action: 'skip', reason: 'not-harness-record' };
  if (record.pendingResume?.kind) return { action: 'resume', reason: 'pending-resume', resume: record.pendingResume.kind };
  if (!lane || !lane.head) return { action: 'resume', reason: 'lane-unreadable', resume: 'void' };
  if (lower(lane.head) !== lower(record.sha)) return { action: 'resume', reason: 'lane-moved', resume: 'void' };
  // A fix pushes its committed sha, so a dirty lane voids the wait. A delivery/prepare wait pushes nothing: its tree hash
  // (which covers uncommitted work) is proven against the marker below instead.
  if (lane.dirty && !isNoPushRecord(record)) return { action: 'resume', reason: 'lane-dirty', resume: 'void' };
  const rerequest = (reason) => ((record.retries ?? 0) >= limits.maxRetries
    ? { action: 'resume', reason: `${reason}; retries exhausted`, resume: 'infra' }
    : { action: 'rerequest', reason });
  // Exact-sha only: no `laneRelevantChangeSince`, so a verdict recorded for any other sha never counts here.
  const v = verifyGateDecision({ record: marker, headSha: lower(record.sha), nowMs, requireVerified: true });
  if (v.status === 'green') {
    if (lower(marker?.sha) !== lower(record.sha)) return rerequest('green-for-other-sha');
    if (!marker?.treeHash || !lane.treeHash || marker.treeHash !== lane.treeHash) return rerequest('tree-unproven');
    return isNoPushRecord(record) ? { action: 'resume', reason: 'green', resume: 'green' } : { action: 'push', reason: 'green' };
  }
  if (v.status === 'running') {
    const age = nowMs - Date.parse(record.requestedAt);
    return age > ttlMs ? rerequest('verify-overdue') : { action: 'wait', reason: 'running' };
  }
  if (v.status === 'red') {
    // A failed (or never-sent) load re-run leaves the old red in place. That is no new verdict: re-request it, bounded by
    // `maxRetries`, then the fix infra-retry ladder. Never red/escalate on it.
    if (record.kind === 'fix' && isStaleLoadRerunRed(record, marker)) return rerequest('red-load-rerun-unconfirmed');
    if (!isNoPushRecord(record) && AWAIT_LOAD_FLAKE_REPO_KEYS.includes(repoKeyOrNull(record.repo)) && isLoadFlakeRed(marker)) return { action: 'resume', reason: 'red-load-flake', resume: 'load-flake' };
    if (!isNoPushRecord(record) && !AWAIT_LOAD_FLAKE_REPO_KEYS.includes(repoKeyOrNull(record.repo)) && isLoadFlakeRed(marker)) return { action: 'resume', reason: 'red-load-flake', resume: 'load-flake-redispatch' };
    if (record.kind === 'fix' && isTimeoutOnlyRed(marker) && (record.loadRetry?.attempts ?? 0) < loadMaxAttempts) {
      // A deferral is bounded in time too: persistent high load past the cap falls through to the normal red ladder.
      const since = Date.parse(record.loadRetry?.since ?? '');
      const expired = record.loadRetry?.waiting && Number.isFinite(since) && nowMs - since > AWAIT_LOAD_DEFER_MAX_MS;
      if (expired || (record.loadRetry?.waiting && !Number.isFinite(since))) { /* red ladder */ }
      else if (record.loadRetry?.waiting) return loadHigh
        ? { action: 'wait', reason: 'red-load-deferred' }
        : { action: 'rerequest', reason: 'red-load-shaped', loadRerun: true };
      else if (loadHigh) return { action: 'wait', reason: 'red-load-deferred', loadDefer: 'start' };
    }
    if ((record.attempt ?? 1) >= limits.maxReds) return { action: 'resume', reason: `red on attempt ${record.attempt}`, resume: 'escalate' };
    return { action: 'resume', reason: 'red', resume: 'red' };
  }
  return rerequest(v.status || 'no-verdict'); // absent / corrupt / infrastructure-failure
}

const isCiHeal = (record) => record.kind === 'ci-heal';
const brief = (record) => (isCiHeal(record) ? 'CI-heal brief' : record.kind === 'delivery' ? 'delivery brief' : record.kind === 'prepare' ? 'prepare brief' : 'fix brief');
const failureLines = (marker) => {
  const tests = Array.isArray(marker?.failureDetails?.tests) ? marker.failureDetails.tests.slice(0, 15) : [];
  const lines = tests.map((t) => `- ${t.file} > ${t.name}`);
  const summary = String(marker?.failureDetails?.summary ?? '').slice(0, 2500);
  return `${lines.join('\n') || '- (no per-test detail recorded)'}${summary ? `\n\nSummary:\n${summary}` : ''}`;
};

/** The resume message for a delivery or prepare wait (no PR, no push): every branch names the brief's own next step. Pure. */
function buildNoPushResumePrompt({ kind, record, marker, detail, head, next }) {
  const where = brief(record);
  const resumeAt = record.kind === 'prepare'
    ? "step 5 (the adversarial review of your prepare pass), or `open-pr` if you already ran it"
    : "the step right after the gate you handed off (step 6, `/converge`, after the step-5 gate; `open-pr` after the final-HEAD gate)";
  switch (kind) {
    case 'green':
      return `${head}\n\nVerify is GREEN for exactly this sha. The harness pushed NOTHING: your own \`open-pr\` publishes the ref. Continue your ${where} at ${resumeAt}. If you changed any file since marking, \`request\` and mark again first.`;
    case 'red':
      return `${head}\n\nVerify is RED for this sha. Failing tests:\n${failureLines(marker)}\n\nRepair the failure in this lane (same scope rules), then \`verify-lane.mjs request\`, ${next.charAt(0).toLowerCase()}${next.slice(1)}`;
    case 'escalate':
      return `${head}\n\nVerify is RED again (attempt ${record.attempt}; limit ${AWAIT_VERIFY_LIMITS.maxReds}). Do not attempt another repair. Take your ${where}'s gate-red hard stop under *Escalations* with the failing check below.\n\n${failureLines(marker)}`;
    case 'infra':
      return `${head}\n\nThe verify gate produced no verdict after ${record.retries ?? 0} harness re-requests (${detail || 'no verdict'}). Do not re-request. Take your ${where}'s blocked-on-infra exit with that evidence.`;
    default:
      return `${head}\n\nYour lane ${record.lane} no longer matches the recorded wait (${detail || 'HEAD moved'}). \`request\` again for the current HEAD, mark again, and end your turn.`;
  }
}

/**
 * The message the resumed session receives. Pure. Every variant names the sha, the attempt, and the exact next
 * step in the session's own brief, and repeats the one invariant: the session never pushes `{{LANE_REF}}` itself.
 */
export function buildAwaitVerifyResumePrompt(options) {
  return renderNoPromptCommandRules(buildAwaitVerifyTask(options), options.record.kind);
}

function buildAwaitVerifyTask({ kind, record, marker = null, detail = '' }) {
  const subject = isNoPushRecord(record) ? `item #${record.item} (${record.repo})` : `PR #${record.pr} (${record.repo})`;
  const head = `[harness verify verdict — #5137] ${subject}, sha ${record.sha}, attempt ${record.attempt ?? 1}.`;
  const next = `Re-mark with --attempt=${(record.attempt ?? 1) + 1} after committing and re-requesting, then end your turn again.`;
  // fix.pushBeforeGate: this red sha is ALREADY on the PR branch. The claim is still yours and must stay held until a green.
  const earlyRed = record.earlyPush?.ok && lower(record.earlyPush.sha) === lower(record.sha)
    ? `\n\nThis sha is already on ${record.ref} (pushed before the gate, push-before-gate). You still hold the fix claim: keep it. Repair with a NEW commit on top (never amend, rebase or force), and the harness pushes that one too. Never hand back, re-arm review or fix-end on a red head except through the gate-red / load-flake exits.`
    : '';
  if (isNoPushRecord(record) && ['green', 'red', 'escalate', 'infra', 'void'].includes(kind)) return buildNoPushResumePrompt({ kind, record, marker, detail, head, next });
  switch (kind) {
    case 'previous-ci':
      return `${head}\n\nThe previous PR head's CI completed with failures. The harness has withheld this push. Repair these failures in the same lane, commit, run \`verify-lane.mjs request\`, then ${next.charAt(0).toLowerCase()}${next.slice(1)} Do not push ${record.ref} yourself.\n\nPrevious-head CI failures:\n${FENCED_DATA_RULE}\n${fenceUntrusted('material', JSON.stringify(record.previousCi.ready.ciFailures.filter(c => c.freezeOnly !== true)))}`;
    case 'ci-red': {
      const c = record.pendingResume?.ciRed ?? {};
      return `${head}\n\nLocal verify failed only on infrastructure (no test verdict), but the required CI check on this same head (${c.sha ?? record.sha}) FAILED for real (CI run ${c.runId}). The harness has stopped re-requesting local verify. ${c.escalate ? `This is attempt ${record.attempt} (limit ${AWAIT_VERIFY_LIMITS.maxReds}): do not attempt another repair. Take your ${brief(record)}'s gate-red exit (stand-down --reason=gate-red with the failing jobs below, completion report, fix-end).` : `Repair these failing jobs in the same lane, commit, run \`verify-lane.mjs request\`, then ${next.charAt(0).toLowerCase()}${next.slice(1)} Do not push ${record.ref} yourself.`}\n\nFailing CI jobs (run ${c.runId}):\n${FENCED_DATA_RULE}\n${fenceUntrusted('material', JSON.stringify(c.failures ?? []))}${c.escalate ? '' : earlyRed}`;
    }
    case 'green': {
      const pushed = `Verify is GREEN for exactly this sha and the harness has PUSHED it to ${record.ref}${detail ? ` (${detail})` : ''}. Do not push ${record.ref} again.`;
      // The two briefs end differently: a CI-heal's only PR write is the restart-surviving tally comment (no evidence comment, no hand-back).
      return isCiHeal(record)
        ? `${head}\n\n${pushed} Continue your ${brief(record)} at step 7: post the durable CI-heal comment (\`ci-heal-mark.mjs\` — the attempt tally that survives restarts), then its completion report (\`--outcome=no-change|healed\`) and fix-end. Touch no label.`
        : record.pendingResume?.selfReviewOverdue
          ? `${head}\n\n${pushed} BUT your parallel self-review has not reported (${record.pendingResume.selfReviewOverdue}). Do not hand back yet: if it is still running, wait for its report; if it was lost, run it again now (blocking). Record its verdict with \`node "${ROOT}/scripts/conveyor/await-verify.mjs" self-review clean|must-fix --repo=${record.repo} --pr=${record.pr} --who=${record.who}\`. must-fix → repair with a NEW commit, \`verify-lane.mjs request\`, mark again (same --attempt) and end your turn. clean → continue your ${brief(record)} from the step after the push. fix-end refuses a hand-back release while the self-review is open.`
          : `${head}\n\n${pushed} Continue your ${brief(record)} from the step after the push: post the before/after evidence comment (cite this green verdict), then the hand-back and the closing completion report + fix-end. If the PR has an open operator send-back (the quoted must-fix bodies at the top of your brief), that comment must ALSO start with the standalone heading \`## Fix evidence\`, carry \`Head: ${record.sha}\`, one \`<!-- addresses-operator-send-back: <id> -->\` marker per open send-back you addressed, and a file:line citation per item; without it the review reads the send-back as unaddressed and the PR is sent back to another fixer.`;
    }
    case 'no-new-commit': {
      const remote = `The remote branch (${record.ref}) already had this exact sha when the harness tried to push it (upToDate).`;
      if (record.pendingResume?.selfReviewOverdue) {
        return `${head}\n\n${remote} BUT your parallel self-review is still open (${record.pendingResume.selfReviewOverdue}). Do not hand back yet: if it is still running, wait for its report; if it was lost, run it again now (blocking). Record its verdict with \`node "${ROOT}/scripts/conveyor/await-verify.mjs" self-review clean|must-fix --repo=${record.repo} --pr=${record.pr} --who=${record.who}\`. must-fix → repair with a NEW commit, \`verify-lane.mjs request\`, mark again (same --attempt) and end your turn. clean → post the durable \`## Fix evidence\` comment with \`Head: ${record.sha}\`, operator send-back markers and file:line citations, then continue your fix brief's hand-back. fix-end refuses a hand-back release while the self-review is open.`;
      }
      return `${head}\n\n${remote} Do NOT re-mark. Post the durable evidence comment now, starting with the standalone heading \`## Fix evidence\`, with \`Head: ${record.sha}\`, one \`<!-- addresses-operator-send-back: <id> -->\` marker per open operator send-back you addressed, and file:line citations. Then follow your fix brief's hand-back, closing completion report and fix-end.`;
    }
    case 'push-rejected':
      return isCiHeal(record)
        ? `${head}\n\nVerify is GREEN, but the harness could NOT push ${record.sha} to ${record.ref}: ${detail}. The remote moved: follow your ${brief(record)}'s non-fast-forward path — reconcile with the current PR head, commit, run \`verify-lane.mjs request\`, then ${next.charAt(0).toLowerCase()}${next.slice(1)} Never force-push, and do not exit yet.`
        : `${head}\n\nVerify is GREEN, but the harness could NOT push ${record.sha} to ${record.ref}: ${detail}. Follow your ${brief(record)}'s "push rejected because the branch moved" path (save to the alt branch, record the pause, fix-end). Never force-push.`;
    case 'push-transient':
      return `${head}\n\nVerify is GREEN, but GitHub kept failing the harness push of ${record.sha} to ${record.ref} even after retries: ${detail}. This is a temporary GitHub outage, not a moved branch, and the harness has kept the verified commit and keeps retrying the push itself. Do not push ${record.ref} yourself and do not use the alt branch. Take your ${brief(record)}'s blocked-on-infra exit with \`--cause=transient\` on the completion report (so the retry cool-off is short), then fix-end.`;
    case 'push-refused':
      return `${head}\n\nVerify is GREEN, but the harness did NOT push ${record.sha} to ${record.ref}: ${detail}. This is not a moved branch, so rebasing or re-marking cannot help and you must not retry or push ${record.ref} yourself. Take your ${brief(record)}'s blocked-on-infra exit with that reason as the evidence, then fix-end.`;
    case 'red':
      return `${head}\n\nVerify is RED for this sha. Failing tests:\n${failureLines(marker)}\n\nRepair the failure in your lane (same scope rules), commit, run \`verify-lane.mjs request\`, then ${next.charAt(0).toLowerCase()}${next.slice(1)} If the red is only timeouts that pass alone under host load, take the brief's load-flake exit instead.${earlyRed}`;
    case 'load-flake-redispatch':
      return `${head}\n\nVerify is RED only on timeouts the gate already re-ran alone (load-flake):\n${failureLines(marker)}\n\nTake your ${brief(record)}'s load-flake exit. No reverify worker can push a saved fix in this repo. Record the re-dispatch hold (\`--head\` is the PR's own head, never your repair sha — a mismatched head ends the hold at once): \`node "${ROOT}/scripts/conveyor/stand-down.mjs" ${record.pr} --repo=${record.repo} --who=${record.who} --reason=load-flake --head=${earlyRed ? record.sha : `"$(git rev-parse origin/${record.ref})"`} --detail="verify red only on host-load timeouts the gate re-ran alone"\`, then \`node "${ROOT}/scripts/operations/completion-cli.mjs" report --repo=${record.repo} --pr=${record.pr} --session=${record.who} --kind=${record.kind} --status=done --outcome=blocked-on-load-flake\` and \`node "${ROOT}/scripts/conveyor/fix-procedure.mjs" fix-end ${record.pr} --repo=${record.repo} --who=${record.who}\`. The quiet-host pass ends the hold so the fix loop re-dispatches a fixer against the same review findings.`;
    case 'load-flake':
      return `${head}\n\nVerify is RED only on timeouts the gate already re-ran alone (load-flake):\n${failureLines(marker)}\n\nTake your ${brief(record)}'s load-flake exit with --alt-sha=${record.sha} (push this sha to the alt branch named there, never to ${record.ref}), then report blocked-on-load-flake and fix-end. The quiet-host reverify pass retries it.${earlyRed ? ` This sha is ALREADY the PR head (push-before-gate): pass --head=${record.sha} (never a local \`git rev-parse origin/...\`, which is stale after the harness push).` : ''}`;
    case 'escalate':
      return `${head}\n\nVerify is RED again (attempt ${record.attempt}; limit ${AWAIT_VERIFY_LIMITS.maxReds}). Do not attempt another repair. Take your ${brief(record)}'s gate-red exit (stand-down --reason=gate-red with the failing check below, completion report, fix-end).\n\n${failureLines(marker)}${earlyRed ? `\n\nThis red sha is already on ${record.ref} (push-before-gate): the gate-red stand-down keeps the PR held; do not re-arm review.` : ''}`;
    case 'infra':
      return `${head}\n\nThe verify gate produced no verdict after ${record.retries ?? 0} harness re-requests (${detail || 'no verdict'}). Do not re-request. Take your ${brief(record)}'s blocked-on-infra exit with that evidence, then fix-end.`;
    case 'void':
      return `${head}\n\nYour lane ${record.lane} no longer matches the recorded wait (${detail || 'HEAD moved or the tree is dirty'}), so the harness will not push it. Make sure the repair is committed in that lane, run \`verify-lane.mjs request\`, mark again, and end your turn.`;
    default:
      return `${head}\n\nThe harness could not act on your recorded verify wait (${kind}: ${detail}). Re-check the lane, request verify, mark again, and end your turn.`;
  }
}

/**
 * Find the session row a record speaks for. A record that names a session id binds to THAT session only — a
 * replacement fixer reusing the same `who` name must never receive the old session's verdict. Only a record with
 * no session id falls back to the newest row with its `who` name. Pure.
 */
export function findAwaitSession(record, rows) {
  const list = Array.isArray(rows) ? rows : [];
  if (record.sessionId) return list.find((r) => r?.sessionId === record.sessionId) ?? null;
  return list.filter((r) => r?.name === record.who).sort((a, b) => (b?.startedAt ?? 0) - (a?.startedAt ?? 0))[0] ?? null;
}

/**
 * {@link findAwaitSession} over a listing that may be INCOMPLETE (its non-enumerable `incomplete` names each population
 * that could not be read, as `{reason, session}`). A session missing from an incomplete listing is unknown, not gone, so this THROWS and the
 * pass's per-record catch keeps the record for the next tick (PR #4462 review: reading it as gone dropped the record
 * and skipped a verified push). A name-only binding (no session id) is also unsafe on an incomplete listing: the
 * unread population may hold a newer same-named session. Pure.
 */
export function lookupAwaitSession(record, listed) {
  const session = findAwaitSession(record, listed);
  // Only gaps that could hide THIS record's session count: a whole-population failure (`session: null`), or the unreadable
  // record of a session by this record's name. One unrelated torn file must not pin every other await record forever.
  const gaps = (Array.isArray(listed?.incomplete) ? listed.incomplete : []).filter((g) => g?.session == null || g.session === record.who);
  if (gaps.length && (!session || !record.sessionId)) {
    throw new Error(`session listing incomplete (${gaps.map((g) => g?.reason ?? String(g)).join('; ')}); cannot tell whether ${record.who ?? 'the session'} is gone`);
  }
  return session;
}

/**
 * Why the daemon must NOT push for this record, or null. The fixer typed `repo`/`pr`/`ref`, so they bind to nothing until
 * proven: `repo` must be a constellation repo, and the fix claim for (repo, pr) must be bound to THIS session's id and name
 * this very branch. A claim whose TTL lapsed during a long verify still counts while no one else has re-claimed the PR (a
 * re-claim replaces the entry, so it then names another session); a missing session id or claim never does. Pure.
 */
export function claimBindingRefusal({ repo, pr, ref, sessionId, readClaim }) {
  const repoKey = repoKeyOrNull(repo);
  if (!repoKey) return `refusing to push ${ref}: ${repo} is not a constellation repo`;
  if (!sessionId) return `refusing to push ${ref}: the record names no session id to match against the PR #${pr} fix claim`;
  let claim = null;
  try { claim = readClaim(repoKey, pr); } catch { claim = null; }
  if (!claim) return `refusing to push ${ref}: no fix claim exists for ${repo} PR #${pr}`;
  if (claim.meta?.sessionId !== sessionId) return `refusing to push ${ref}: the fix claim on ${repo} PR #${pr} is not held by this session`;
  if (claim.meta?.branch !== ref) return `refusing to push ${ref}: the fix claim on ${repo} PR #${pr} is for branch ${claim.meta?.branch ?? '(none)'}`;
  return null;
}

const BUSY = new Set(['working', 'running', 'busy', 'starting']);
/**
 * Is the session mid-turn? A live background session whose turn ENDED lists as `state:'working', status:'idle'`
 * (found live 2026-10-07 on fix-4151: the pass pushed its green, then deferred the resume forever as "busy").
 * `status` is the turn signal when present; `state` only for rows without one. Pure.
 */
export function isSessionBusy(session) {
  const status = String(session?.status ?? '').toLowerCase();
  if (status) return status !== 'idle';
  return BUSY.has(String(session?.state ?? '').toLowerCase());
}
/**
 * fix.pushBeforeGate — is the harness owed an EARLY push of this record's sha (before any verify verdict)? Only a `fix`
 * wait, only while no verdict exists yet (`wait`, or `rerequest` with the lane still at the recorded sha and clean — the
 * classifier answers `resume` for a moved or dirty lane before either), and only until that sha's early push is done or
 * its transient retries are spent. A known red is never pushed early, including a load-deferred red. Pure.
 */
export function isEarlyPushOwed({ record, decision, policy, limits = AWAIT_VERIFY_LIMITS }) {
  if (policy?.pushBeforeGate !== true) return false;
  if (isLoadRedReason(decision?.reason) || hasKnownLoadRed(record)) return false;
  if (!isHarnessRecord(record) || record.kind !== 'fix' || record.pendingResume) return false;
  if (decision?.action !== 'wait' && decision?.action !== 'rerequest') return false;
  const ep = record.earlyPush;
  if (!ep || lower(ep.sha) !== lower(record.sha)) return true;
  return !ep.done && (ep.attempts ?? 0) <= limits.maxRetries;
}

/**
 * Push the recorded sha now, through the SAME port (and so the same claim/ref/PR bindings, never --force) as the
 * green push. The fix claim is untouched: it stays held until the green verdict's hand-back, so review, ci-heal,
 * draft promotion and the drain keep refusing the PR meanwhile. Returns the log row, or null when nothing was tried.
 */
function runEarlyPush({ io, record, nowMs, policy, persist }) {
  const base = { action: 'early-push', reason: `push-before-gate (${policy?.source ?? 'standard'})` };
  let session;
  try { session = lookupAwaitSession(record, io.listSessions()); } catch (e) { return { ...base, result: `deferred: ${String(e?.message ?? e).split('\n')[0]}` }; }
  if (!session) return null; // the main flow below handles a gone session; nothing is pushed for it
  const prior = record.earlyPush && lower(record.earlyPush.sha) === lower(record.sha) ? record.earlyPush : null;
  const attempts = (prior?.attempts ?? 0) + 1;
  if (!persist({ ...record, earlyPush: { sha: record.sha, attempts, done: false } })) return { ...base, result: 'persist-failed; not sent' };
  const pushed = io.push({ lane: record.lane, sha: record.sha, ref: record.ref, repo: record.repo, pr: record.pr, who: record.who, sessionId: record.sessionId }) ?? {};
  const at = new Date(nowMs).toISOString();
  // A non-transient refusal is not retried early: the green push re-tries it and routes the outcome as it does today.
  const done = !!pushed.ok || !pushed.transient;
  // A later tick's no-op may be our own push whose success was never persisted.
  persist({ ...record, earlyPush: { sha: record.sha, attempts, done, ok: !!pushed.ok, ...(attempts === 1 && pushed.ok && pushed.upToDate ? { upToDate: true } : {}), at: pushed.ok ? at : null, ...(pushed.ok ? {} : { reason: String(pushed.reason ?? 'push failed').slice(0, 300) }) } });
  return pushed.ok
    ? { ...base, result: `sent ${String(record.sha).slice(0, 8)} to ${record.ref} at ${at}, before the verify verdict; fix claim still held` }
    : { ...base, result: `not sent (${pushed.reason ?? 'push failed'})${done ? '' : '; retry next tick'}` };
}

/**
 * fix.selfReviewParallel (card xloi1c0) — this record's self-review standing: `hold` (why a green must wait), `overdue`
 * (the hold, once past `selfReviewMaxMs` or with an unparsable time), `note` (a returned review's window, for the log).
 */
export function selfReviewGate({ io, record, nowMs, limits = AWAIT_VERIFY_LIMITS }) {
  const sr = record?.kind === 'fix' && typeof io?.readSelfReview === 'function' ? io.readSelfReview(record) : null;
  const owner = { sessionId: record?.sessionId ?? null, who: record?.who ?? null };
  const hold = selfReviewHold(sr, owner);
  let overdue = null;
  if (hold) {
    const since = Date.parse(sr.state === 'pending' ? sr.startedAt : (sr.returnedAt ?? sr.startedAt));
    const maxMs = limits.selfReviewMaxMs ?? AWAIT_VERIFY_LIMITS.selfReviewMaxMs;
    if (!Number.isFinite(since) || nowMs - since > maxMs) overdue = hold;
  }
  const note = sr && !hold && sr.returnedAt && selfReviewBelongsTo(sr, owner)
    ? `self-review ${sr.state} (started ${sr.startedAt}, returned ${sr.returnedAt})` : null;
  return { sr, hold, overdue, note };
}
/** Log the first hold of a hand-back (once per record), then wait quietly. */
function holdHandBack(row, record, gate, persist, nowMs, kind = 'green') {
  const verdict = kind === 'no-new-commit' ? kind : 'verify green';
  if (!record.selfReviewHeldAt) {
    // The hold is bounded by `selfReviewMaxMs` (well under the await TTL). Restart `requestedAt` with it, so the session
    // reaper (classifyAwaitVerify) keeps the idle fixer exempt for the whole hold, even when the green came late.
    const at = new Date(nowMs).toISOString();
    if (!persist({ ...record, requestedAt: at, selfReviewHeldAt: at })) return;
    Object.assign(row, { action: 'self-review-hold', reason: gate.hold, result: `${verdict}; push + resume withheld until the self-review returns (fix claim still held)` });
  } else Object.assign(row, { action: 'wait', reason: `${kind}; ${gate.hold}` });
}

/** Records already acted on to completion whose store entry could not be deleted (see `clearOrNote`). */
const UNCLEARABLE_DONE = new Set();
/** The last fix-push-policy line this process logged (see runAwaitVerifyPass). */
const LOGGED_POLICY_LINE = { value: null };

/** One bounded poll per tick for both harness push paths (Claude bypasses fix-run).
 * Persist the previous head and first hold before reading CI. Verify retries may change
 * requestedAt; neither those retries nor a daemon restart may extend this deadline.
 */
async function previousCiPushGate({ io, record, nowMs, policy, persist }) {
  if (!policy?.pushAfterCi || record.kind !== 'fix'
    || (record.earlyPush?.ok && lower(record.earlyPush.sha) === lower(record.sha))) return { action: 'push', reason: 'off-or-already-pushed' };
  let state = record.previousCi ?? { firstHeldAt: nowMs };
  if (!Number.isFinite(state.firstHeldAt)) state = { firstHeldAt: nowMs };
  if (!persist({ ...record, previousCi: state })) return { action: 'wait', reason: 'persist-failed' };
  if (state.ready) return state.ready;
  const bound = fixPushGate({ firstHeldAt: state.firstHeldAt, now: nowMs, policy });
  if (bound.action === 'push') return bound; // Unknown evidence falls back to a normal push at the fixed bound.
  if (Number.isFinite(state.lastReadAt) && nowMs - state.lastReadAt < 30_000) return bound;
  if (!state.headSha) {
    try {
      const head = await io.readPreviousHead({ repo: record.repo, pr: record.pr });
      if (SHA_RE.test(String(head ?? ''))) state = { ...state, headSha: lower(head) };
    } catch { /* Unknown head remains held until the bound. */ }
    // A crash during the following CI reads must not select a different head on recovery.
    if (!persist({ ...record, previousCi: state })) return { action: 'wait', reason: 'persist-failed' };
  }
  let checks = null;
  let required = [];
  if (state.headSha) {
    try {
      required = (await io.readPreviousRequired({ repo: record.repo, ttlMs: 0 }))?.checks ?? [];
      checks = await io.readPreviousChecks({ repo: record.repo, headSha: state.headSha });
    } catch { /* Incomplete evidence remains held until the bound. */ }
  }
  let decision = state.headSha === lower(record.sha) ? { action: 'push', reason: 'already-on-remote' }
    : fixPushGate({ previousHeadChecks: checks, requiredChecks: required, firstHeldAt: state.firstHeldAt, now: nowMs, policy });
  if (decision.action === 'push' && decision.reason === 'ci-complete' && decision.ciFailures?.some(c => c.name === 'merge-gate')
    && checks?.rowsComplete === true && checks.rowsHead === state.headSha
    && typeof io.readMergeGateVerdict === 'function' && typeof io.readMergeGateRun === 'function') {
    try {
      const row = latestFailingMergeGate(checks), ciEntry = decision.ciFailures.find(c => c.name === 'merge-gate');
      const ids = typeof row?.details_url === 'string' && /\/actions\/runs\/(\d+)\/job\/(\d+)$/.exec(row.details_url);
      const jobId = Number(ids?.[2]), runId = Number(ids?.[1]), cache = new Map();
      if (Number.isSafeInteger(jobId) && jobId > 0 && Number.isSafeInteger(runId) && runId > 0) {
        const verdict = await io.readMergeGateVerdict({ repo: record.repo, jobId, prNumber: Number(record.pr), cache });
        const job = cache.get(`${record.repo}/${jobId}`)?.job;
        const run = await io.readMergeGateRun({ repo: record.repo, runId });
        const proof = freezeOnlyMergeGateHold({ row, ciEntry, job, run, verdict, prNumber: Number(record.pr), headSha: state.headSha });
        if (proof.excused) {
          const freeze = await io.readCurrentMainFreeze?.({ repo: record.repo });
          const mainSha = freeze?.error == null && freeze?.frozen === true && typeof freeze.mainSha === 'string' && SHA_RE.test(freeze.mainSha)
            && verdict.results.filter(r => r.status === 'hold').every(r => r.reason === `main is RED (freeze: ${freeze.reason})`) ? lower(freeze.mainSha) : null;
          const freezeEvidence = structuredClone({ row, ciEntry, job, run, verdict, prNumber: Number(record.pr), headSha: state.headSha, mainSha });
          decision = { ...decision,
            ciFailures: decision.ciFailures.map(c => c.name === 'merge-gate' ? { ...c, freezeOnly: true, freezeEvidence } : c),
            reason: `ci-complete; excused: red-main-freeze (merge-gate job ${jobId})`,
            excused: [{ name: 'merge-gate', kind: 'red-main-freeze', jobId, runId, headSha: state.headSha }] };
        }
      }
    } catch { /* Unreadable proof retains the original ci-complete handoff, persisted below without retries. */ }
  }
  state = { ...state, lastReadAt: nowMs, ...(decision.action === 'push' ? { ready: decision } : {}) };
  if (!persist({ ...record, previousCi: state })) return { action: 'wait', reason: 'persist-failed' };
  return decision;
}

/** A persisted flag never authorizes a push: revalidate its proof against the live main freeze. */
async function freezeOnlyPushAllowed({ io, record, readiness }) {
  const failures = readiness?.ciFailures;
  if (!failures?.some(c => c.freezeOnly === true)) return true;
  if (!failures.every(c => c.freezeOnly === true && c.conclusion === 'failure')) return false;
  try {
    const freeze = await io.readCurrentMainFreeze?.({ repo: record.repo });
    return freeze?.error == null && freeze?.frozen === true && typeof freeze.mainSha === 'string' && SHA_RE.test(freeze.mainSha)
      && failures.every(ciEntry => {
        const e = ciEntry.freezeEvidence;
        return e?.headSha === record.previousCi?.headSha && e?.mainSha === freeze.mainSha
          && freezeOnlyMergeGateHold({ ...e, ciEntry, headSha: record.previousCi.headSha, prNumber: Number(record.pr) }).excused
          && e.verdict.results.filter(r => r.status === 'hold').every(r => r.reason === `main is RED (freeze: ${freeze.reason})`);
      });
  } catch { return false; } // The caller logs a named hold and operator fallback; no alternative push path.
}

/** Fresh freeze evidence for the push guard only; never changes a merge/check input. */
export function readCurrentMainFreeze({ repo, board, runGh = runGhSync, readMain = readMainCiRuns, readFreeze = readSharedFreeze } = {}) {
  try {
    const head = () => {
      const sha = JSON.parse(runGh(['api', `repos/${repo}/git/ref/heads/main`], { encoding: 'utf8', timeout: 30_000,
        maxBuffer: 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'], throttle: { op: 'push-freeze-main', repo } }))?.object?.sha;
      if (typeof sha !== 'string' || !/^[0-9a-f]{40}$/i.test(sha)) throw Error('main head unreadable');
      return sha.toLowerCase();
    };
    const mainSha = head(), main = readMain({ repo, exec: (command, args, options) => {
      if (command !== 'gh') throw Error('unexpected main freeze reader command');
      return runGh(args, { ...options, throttle: { op: 'push-freeze-main-ci', repo } });
    } });
    if (main?.error != null || !Array.isArray(main?.runs) || !main.runs.length || main.runs.length > 30
      || main.runs[0]?.headSha?.toLowerCase() !== mainSha || main.runs[0]?.status !== 'completed'
      || main.runs.some(r => !r || !/^[0-9a-f]{40}$/i.test(r.headSha ?? '') || r.event !== 'push'
        || !Number.isFinite(Date.parse(r.createdAt)) || !['success', 'failure', 'timed_out', 'action_required', 'startup_failure'].includes(r.conclusion))) throw Error('current main CI unreadable, pending or oversized; operator recovery required');
    const state = mainRedState(main.runs), freeze = readFreeze({ board, readsSource: 'api', slug: repo });
    if (state.status === 'unknown' || (state.latestRed ?? state.latestGreen)?.sha?.toLowerCase() !== mainSha
      || freeze?.error != null || typeof freeze?.frozen !== 'boolean'
      || (freeze.frozen && (typeof freeze.reason !== 'string' || !freeze.reason.trim()))) throw Error('current freeze unreadable');
    if (head() !== mainSha) throw Error('main changed during freeze read');
    const reason = freeze.frozen ? `${freeze.kind === 'auto' ? 'automatic red-main' : 'manual'} freeze: ${freeze.reason}`
      : state.status === 'red' ? `main CI red since ${state.firstRed.sha.slice(0, 9)}` : null;
    return { mainSha, frozen: reason !== null, reason };
  } catch (e) { return { error: String(e?.message ?? e) }; }
}

/** verify.infraFallbackToCi: standard ON; WE_VERIFY_INFRA_FALLBACK_TO_CI=0|false|off, else the tool layer's `verify.infraFallbackToCi`. */
export function resolveInfraFallbackToCi({ env = process.env, tool } = {}) {
  const raw = String(env?.WE_VERIFY_INFRA_FALLBACK_TO_CI ?? '').trim().toLowerCase();
  if (['0', 'false', 'off'].includes(raw)) return { enabled: false, source: 'environment' };
  if (['1', 'true', 'on'].includes(raw)) return { enabled: true, source: 'environment' };
  if (typeof tool?.infraFallbackToCi === 'boolean') return { enabled: tool.infraFallbackToCi, source: 'tool' };
  return { enabled: true, source: 'standard' };
}
/**
 * An infrastructure-only local verify failure (no test verdict) whose retries are spent is settled by CI: the exact pushed
 * head's required `test` check must be green (and every other required check). Anything unreadable, partial, for another
 * head, or not a plain infrastructure failure returns null, so today's infra ladder stands. A real red is never masked.
 */
async function infraCiGreenFallback({ io, record, marker, lane }) {
  try {
    if (!lane?.head || lower(lane.head) !== lower(record.sha) || lane.dirty) return null; // the lane must still be the pushed head, clean
    const setting = typeof io.infraFallbackToCi === 'function' ? io.infraFallbackToCi() : null;
    if (setting?.enabled !== true || record?.kind !== 'fix' || marker?.status !== 'infrastructure-failure') return null;
    // Plainly: the fallback applies ONLY to a process the harness killed (an infrastructure block with a timeout or signal
    // reason, no verdict). verifyFinishBody drops failing-test names for an infrastructure failure, so their absence proves
    // nothing; the kill reason is the evidence. Any other infra reason (e.g. verify-unsettled) keeps the retry ladder.
    if (!['verify-timeout', 'verify-signal'].includes(marker.infrastructure?.reason)) return null;
    if (!record.earlyPush?.ok || lower(record.earlyPush.sha) !== lower(record.sha)) return null;
    if (typeof io.readPreviousHead !== 'function' || typeof io.readPreviousRequired !== 'function' || typeof io.readPreviousChecks !== 'function') return null;
    if (lower(await io.readPreviousHead({ repo: record.repo, pr: record.pr })) !== lower(record.sha)) return null;
    const requiredRead = await io.readPreviousRequired({ repo: record.repo, ttlMs: 0 });
    if (requiredRead?.source !== 'live') return null; // cache / fallback / declared sets are not proof of what is required now
    const required = requiredRead.checks ?? [];
    if (!required.includes('test')) return null;
    const checks = await io.readPreviousChecks({ repo: record.repo, headSha: record.sha });
    if (headCiVerdict(checks, required) !== 'green') return null;
    // SKIPPED / NEUTRAL count as passed to the push gate; a fallback for a failed local verify needs a real pass.
    const strict = name => (Array.isArray(checks) ? checks : []).filter(r => (r?.name || r?.context) === name).every(r =>
      (r.status ? String(r.status).toUpperCase() === 'COMPLETED' && String(r.conclusion).toUpperCase() === 'SUCCESS' : String(r.state).toUpperCase() === 'SUCCESS'));
    if (!required.every(name => (checks ?? []).some(r => (r?.name || r?.context) === name) && strict(name))) return null;
    // The reads above are async: the PR head, lane and verdict must still be what was decided on.
    if (lower(await io.readPreviousHead({ repo: record.repo, pr: record.pr })) !== lower(record.sha)) return null;
    const nowLane = io.laneState(record.lane);
    if (!nowLane?.head || lower(nowLane.head) !== lower(record.sha) || nowLane.dirty) return null;
    if (io.readMarker(record.lane)?.status !== 'infrastructure-failure') return null;
    return `required CI green on pushed head ${String(record.sha).slice(0, 8)}; verify.infraFallbackToCi=on (${setting.source ?? 'standard'})`;
  } catch { return null; }
}

const CI_RUN_RE = /\/actions\/runs\/(\d+)(?:\/|$|\?)/;
/**
 * The opposite of the CI-green fallback: an infrastructure-only local verify failure while the required `test` check on the
 * SAME pushed head has really failed (conclusion exactly FAILURE, with no upstream infra/unknown results).
 * Returns `{ sha, runId, failures }` or null (fails closed: unreadable / partial / other head / no run id keeps the ladder).
 */
async function infraCiRedEvidence({ io, record, marker, lane, limits = AWAIT_VERIFY_LIMITS }) {
  try {
    if (record?.kind !== 'fix' || marker?.status !== 'infrastructure-failure' || lower(marker.sha) !== lower(record.sha)) return null;
    if (!lane?.head || lower(lane.head) !== lower(record.sha) || lane.dirty) return null;
    if (typeof io.readPreviousHead !== 'function' || typeof io.readPreviousRequired !== 'function' || typeof io.readPreviousChecks !== 'function') return null;
    if (lower(await io.readPreviousHead({ repo: record.repo, pr: record.pr })) !== lower(record.sha)) return null;
    const required = (await io.readPreviousRequired({ repo: record.repo, ttlMs: 0 }));
    if (required?.source !== 'live' || !(required.checks ?? []).includes('test')) return null;
    const rows = collapseRollupToLatestPerName(await io.readPreviousChecks({ repo: record.repo, headSha: record.sha }));
    const isFailure = r => (r?.status ? String(r.status).toUpperCase() === 'COMPLETED' && String(r.conclusion).toUpperCase() === 'FAILURE' : String(r?.state).toUpperCase() === 'FAILURE');
    const test = rows.find(r => (r?.name || r?.context) === 'test');
    if (!test || !isFailure(test)) return null;
    // `test` can be an aggregate: ci.yml fails it when a dependency merely times out or does not run.
    // FAILURE alone (even on multiple aggregates) cannot distinguish that from a repairable red.
    // Without a dependency graph, conservatively require every latest row to have run to success/failure;
    // infra, skipped/neutral, pending and unknown evidence all leave the existing infra ladder in charge.
    const isSuccess = r => (r?.status ? String(r.status).toUpperCase() === 'COMPLETED'
      && String(r.conclusion).toUpperCase() === 'SUCCESS' : String(r?.state).toUpperCase() === 'SUCCESS');
    if (rows.some(r => !isFailure(r) && !isSuccess(r))) return null;
    const runId = CI_RUN_RE.exec(String(test.detailsUrl ?? test.details_url ?? test.targetUrl ?? test.target_url ?? ''))?.[1];
    if (!runId) return null;
    const failures = rows.filter(isFailure).map(r => String(r.name || r.context)).slice(0, 20);
    // The reads are async: the PR head and lane must still be what was decided on.
    if (lower(await io.readPreviousHead({ repo: record.repo, pr: record.pr })) !== lower(record.sha)) return null;
    const now = io.laneState(record.lane);
    if (!now?.head || lower(now.head) !== lower(record.sha) || now.dirty) return null;
    const again = io.readMarker(record.lane);
    if (again?.status !== 'infrastructure-failure' || lower(again.sha) !== lower(record.sha)) return null;
    return { sha: lower(record.sha), runId, failures, ...((record.attempt ?? 1) >= limits.maxReds ? { escalate: true } : {}) };
  } catch { return null; }
}

/**
 * A persisted ci-red resume may be delivered many ticks later (busy / paused session). Reuse every admission guard,
 * including the local lane and marker checks before and after async CI reads, then bind delivery to the SAME failed run.
 * Delivery is once per wait record (cleared on success); a new verify request is evaluated independently.
 */
async function ciRedStillFailing({ io, record, limits }) {
  try {
    const c = record?.pendingResume?.ciRed;
    if (!c?.runId || lower(c.sha) !== lower(record.sha)) return false;
    const current = await infraCiRedEvidence({ io, record, lane: io.laneState(record.lane), marker: io.readMarker(record.lane), limits });
    return current?.runId === c.runId;
  } catch { return false; }
}

/**
 * Apply the policy to every stored record once. Every effect is an injected port, so the whole pass replays
 * offline (see the test's fix-4115 replay).
 * @returns {Promise<{rows:object[]}>}
 */
export async function runAwaitVerifyPass({
  io, nowMs = Date.now(), ttlMs = resolveAwaitVerifyTtlMs(), limits = AWAIT_VERIFY_LIMITS, allowResume = true,
  resumedUnclearable = UNCLEARABLE_DONE, pushPolicy = null, retryPolicy = null, loggedPolicyLine = LOGGED_POLICY_LINE,
} = {}) {
  const rows = [];
  const timing = io.fixTimingPolicy?.();
  const previousCiFailurePending = record => hasPendingPreviousCi(record, timing ?? null);
  /** Clear a finished record. One that cannot be removed would stay actionable (another push / resume next tick), so it is
   *  remembered for this daemon's lifetime and never acted on again. Returns whether the record is really gone. */
  const clearOrNote = (key, record) => {
    if (previousCiFailurePending(record)) return false;
    const cleared = io.clearRecord(key, record)?.cleared !== false;
    if (!cleared) resumedUnclearable.add(`${key}|${record.requestedAt}`);
    return cleared;
  };
  // fix.pushBeforeGate (we:scripts/lib/fix-push-policy.mjs): an injected policy wins; else the IO's own; else OFF (today's flow).
  const policy = pushPolicy ?? (typeof io.pushPolicy === 'function' ? io.pushPolicy() : null);
  const recovery = retryPolicy ?? io.retryPolicy?.() ?? loadVerifyRecoverySettings();
  const deliveredStale = io.deliveredStalePolicy?.() ?? readDeliveredStale(process.env, limits.deliveredStaleMs ?? AWAIT_VERIFY_LIMITS.deliveredStaleMs);
  const deliveredStaleMs = deliveredStale.ms;
  for (const { key, record: stored } of io.listRecords()) {
    let record = stored;
    const row = { key, pr: record?.pr ?? null, repo: record?.repo ?? null, sha: record?.sha ?? null };
    try {
      if (previousCiFailurePending(record) && record.pendingResume?.delivered) {
        Object.assign(row, { action: 'wait', reason: 'previous-head CI repair must be verified and re-marked' });
        const session = lookupAwaitSession(record, io.listSessions());
        const deliveredAt = Date.parse(record.pendingResume.deliveredAt ?? record.requestedAt);
        const stale = Number.isFinite(deliveredAt) && nowMs - deliveredAt > deliveredStaleMs;
        if (!session || (!isSessionBusy(session) && stale)) {
          // A fresh fixer reads live CI; retire the inventory even though clearOrNote would retain it.
          // Compare-and-delete when the IO offers it: a concurrent re-mark must never lose its newer record.
          const retired = typeof io.clearStoredRecordIf === 'function' ? io.clearStoredRecordIf(key, record) : io.clearRecord(key, record);
          if ((await retired)?.cleared !== false && (typeof io.clearStoredRecordIf !== 'function' || (await retired)?.cleared === true)) {
            const why = session ? 'session idle past stale window' : 'session gone';
            rows.push({ ...row, action: 'resume', reason: 'delivered-repair-abandoned',
              result: `delivered previous-head CI repair abandoned (${why}); record retired so a fresh fixer is admitted; fix.awaitDeliveredStaleMs=${deliveredStaleMs} (${deliveredStale.source})` });
            continue;
          }
        }
        rows.push(row);
        continue;
      }
      if (previousCiFailurePending(record) && (record.resumeFailures ?? 0) >= limits.maxResumeFailures) {
        rows.push({ ...row, action: 'wait', result: 'resume-exhausted; previous-head CI failures retained; operator recovery required' });
        continue;
      }
      // Adopt an infra resume left by an older daemon before it can spend another model turn.
      if (record?.kind === 'fix' && record.pendingResume?.kind === 'infra' && !record.infraRetry?.blocked) {
        record = { ...record }; delete record.pendingResume;
      }
      const pendingNoOp = record?.pendingResume?.kind === 'no-new-commit';
      const lane = isHarnessRecord(record) && (!record.pendingResume || pendingNoOp) ? io.laneState(record.lane, { hashDirty: isNoPushRecord(record) }) : null;
      let marker = lane ? io.readMarker(record.lane) : null;
      let loadHigh = false;
      try { loadHigh = io.loadHigh?.() === true; } catch { /* Unknown load follows the normal red ladder. */ }
      const loadMaxAttempts = recovery.value.loadRetry?.maxAttempts ?? 3;
      const loadInput = { loadHigh, loadMaxAttempts };
      let d = classifyAwaitVerdict({ record, marker, lane: record.pendingResume ? { head: record.sha } : lane, nowMs, ttlMs, limits, ...loadInput });
      if (pendingNoOp) {
        // A deferred no-op is not a verify verdict. Red/void/infra recovery takes precedence over hand-back,
        // even after an auth pause, busy session or failed delivery. Preserve valid no-ops without re-pushing.
        const current = { ...record }; delete current.pendingResume;
        const fresh = classifyAwaitVerdict({ record: current, marker, lane, nowMs, ttlMs, limits, ...loadInput });
        if (fresh.action === 'resume' || isLoadRedReason(fresh.reason) || hasKnownLoadRed(current)) { record = current; d = fresh; }
        // Replacement is persisted below before any resume/retry effect; read/write errors retain the waiter.
      }
      Object.assign(row, { action: d.action, reason: d.reason });
      // Every counter that bounds an effect is persisted BEFORE the effect, and a failed write skips the effect: a store that
      // went unwritable would otherwise reload the old counters every tick and repeat the request / push / resume forever.
      const persist = (next) => {
        if (io.writeRecord(next)?.ok === true) { record = next; return true; }
        row.result = `${row.result ? `${row.result}; ` : ''}persist-failed`;
        return false;
      };
      let earlyOwed = !(record?.infraRetry?.scheduled && d.action === 'wait') && isEarlyPushOwed({ record, decision: d, policy, limits });
      const ciReadiness = earlyOwed || d.action === 'push'
        ? await previousCiPushGate({ io, record, nowMs, policy: timing, persist }) : null;
      const freezePushAllowed = await freezeOnlyPushAllowed({ io, record, readiness: ciReadiness });
      if (timing?.pushAfterCi && record.kind === 'fix' && ciReadiness?.action === 'push') {
        // CI reads can outlast the local gate or an agent edit. Re-prove the lane and
        // verdict before either push path; a newly red or moved lane takes precedence.
        const currentLane = io.laneState(record.lane);
        marker = currentLane ? io.readMarker(record.lane) : null;
        d = classifyAwaitVerdict({ record, marker, lane: currentLane, nowMs, ttlMs, limits, ...loadInput });
        Object.assign(row, { action: d.action, reason: d.reason });
        earlyOwed = !(record?.infraRetry?.scheduled && d.action === 'wait') && isEarlyPushOwed({ record, decision: d, policy, limits });
      }
      if (ciReadiness && timing?.pushAfterCi && record.kind === 'fix') {
        rows.push({ ...row, action: 'push-ci-gate', reason: ciReadiness.reason,
          result: ciReadiness.action === 'wait' ? `held until ${ciReadiness.deadline ?? 'state is persisted'}; bound fallback is push`
            : !freezePushAllowed ? 'freeze-only push withheld; operator recovery required' : 'push allowed' });
      }
      if (d.action === 'push' && ciReadiness?.action === 'wait') {
        Object.assign(row, { action: 'wait', reason: `previous-head CI: ${ciReadiness.reason}` });
        rows.push(row); continue;
      }
      if (timing?.pushAfterCi && record.kind === 'fix' && ciReadiness?.ciFailures?.some(c => c.freezeOnly !== true)
        && !record.previousCi?.failuresHandedOff && (earlyOwed || d.action === 'push')) {
        // Save both the inventory and the pending delivery before waking the fixer. A busy/failed
        // resume must retry this message, rather than bypassing it because the handoff is marked.
        if (!persist({ ...record, previousCi: { ...record.previousCi, failuresHandedOff: true },
          pendingResume: { kind: 'previous-ci' } })) { rows.push(row); continue; }
        d = { action: 'resume', reason: 'previous-head CI failures', resume: 'previous-ci' };
        earlyOwed = false;
        Object.assign(row, { action: d.action, reason: d.reason });
      }
      // Keep every failure visible; only this push guard can accept a current, freeze-only inventory.
      if (!freezePushAllowed && (earlyOwed || d.action === 'push')) {
        rows.push({ ...row, action: 'wait', reason: 'previous-head CI: freeze-only push withheld; operator recovery required' });
        continue;
      }
      // No fixer work remains in this proven inventory; keep the red while allowing normal retirement after push.
      if (freezePushAllowed && (earlyOwed || d.action === 'push') && ciReadiness?.ciFailures?.some(c => c.freezeOnly === true) && !record.previousCi.failuresHandedOff
        && !persist({ ...record, previousCi: { ...record.previousCi, failuresHandedOff: true } })) { rows.push(row); continue; }
      // Keep processing local verify recovery while an early push is held by CI.
      // A handoff marker records intent. Its pending resume blocks early pushes until delivery
      // completes and the fixer re-marks, including on ticks after a busy/paused/failed resume.
      if (earlyOwed && ciReadiness?.action !== 'wait' && !record.pendingResume) {
        const early = runEarlyPush({ io, record, nowMs, policy, persist: (next) => (io.writeRecord(next)?.ok === true ? ((record = next), true) : false) });
        // `record` now carries `earlyPush`; the rest of this record's handling keeps it.
        if (early) rows.push({ key, pr: record.pr, repo: record.repo, sha: record.sha, ...early });
        if (record.earlyPush?.ok && record.earlyPush.upToDate) {
          // The push can outlast verification. As with a deferred no-op, fresh red/void/infra
          // takes precedence over hand-back. Read errors retain the persisted waiter for retry.
          const currentLane = io.laneState(record.lane, { hashDirty: isNoPushRecord(record) });
          marker = currentLane ? io.readMarker(record.lane) : null;
          const fresh = classifyAwaitVerdict({ record, marker, lane: currentLane, nowMs, ttlMs, limits, ...loadInput });
          if (fresh.action === 'resume' || isLoadRedReason(fresh.reason)) d = fresh;
          Object.assign(row, { action: d.action, reason: d.reason });
        }
      }
      if (d.loadDefer || d.loadRerun || d.reason === 'red-load-deferred') {
        row.reason = `${d.reason}; loadHigh=${loadHigh}; verify.loadRetry.maxAttempts=${loadMaxAttempts} (${recovery.sources?.['loadRetry.maxAttempts'] ?? recovery.sources?.loadRetry ?? 'standard'})`;
        row.action = d.loadRerun ? 'load-rerun' : 'load-deferred';
        // The session reaper exempts a fixer only within `ttlMs` of `requestedAt` (classifyAwaitVerify). A deferral is
        // bounded by its own `since` (AWAIT_LOAD_DEFER_MAX_MS), so keep `requestedAt` fresh while it waits: the fixer stays
        // exempt until the deferral's own deadline, and the red ladder resumes it after that.
        const exemptionStale = !(nowMs - Date.parse(record.requestedAt) <= ttlMs / 2);
        if (d.loadDefer) persist({ ...record, requestedAt: new Date(nowMs).toISOString(), loadRetry: {
          attempts: record.loadRetry?.attempts ?? 0, waiting: true, since: new Date(nowMs).toISOString(),
        } });
        else if (d.reason === 'red-load-deferred' && exemptionStale) persist({ ...record, requestedAt: new Date(nowMs).toISOString() });
        // `rerunAt` lets the next tick tell the re-run's verdict from the red it replaces, should this request fail.
        if (d.loadRerun && persist({ ...record, requestedAt: new Date(nowMs).toISOString(), loadRetry: {
          attempts: (record.loadRetry?.attempts ?? 0) + 1, waiting: false, rerunAt: new Date(nowMs).toISOString(),
        } })) {
          const r = io.rerequest(record.lane);
          row.result = r?.status ?? (r?.ok ? 'requested' : 'request-failed');
        }
        rows.push(row); continue;
      }
      // Either CI fallback may await remote reads. Snapshot the evidence behind the local infra decision,
      // including in-place mutations, so rejection cannot fall through to an obsolete terminal infra exit.
      const infraLocalEvidence = record?.kind === 'fix' && !record.pendingResume
        && (marker?.status === 'infrastructure-failure' || d.resume === 'infra')
        ? structuredClone({ lane, marker }) : null;
      // "Retries spent" means the infra ladder is spent (exhausted, or attempts >= maxAttempts); a first kill keeps the ladder.
      if (record?.kind === 'fix' && d.resume !== 'void' && !record.pendingResume && (record.infraRetry?.exhausted
        || (record.infraRetry?.attempts ?? 0) >= (recovery.value.infraRetry?.maxAttempts ?? Infinity))) {
        const fallback = await infraCiGreenFallback({ io, record, marker, lane });
        if (fallback) {
          // skipPush: the head is already on the remote (early push, PR head re-read above); a second push would be refused by the
          // claim binding (live #6693 08:12Z, push-refused) and adds nothing, so the round is handed back as the post-push path does.
          d = { action: 'push', skipPush: true, reason: `infra-ci-green-fallback: ${fallback}` };
          Object.assign(row, { action: d.action, reason: d.reason });
        }
      }
      if (record?.kind === 'fix' && !record.pendingResume && marker?.status === 'infrastructure-failure'
        && ['rerequest', 'wait'].includes(d.action) || (record?.kind === 'fix' && !record.pendingResume && d.resume === 'infra')) {
        const ciRed = await infraCiRedEvidence({ io, record, marker, lane, limits });
        if (ciRed) {
          d = { action: 'resume', resume: 'ci-red', ciRed, reason: `infra-ci-red: required CI failed on pushed head ${ciRed.sha.slice(0, 8)} (run ${ciRed.runId}): ${ciRed.failures.join(', ')}` };
          Object.assign(row, { action: d.action, reason: d.reason });
        }
      }
      if (infraLocalEvidence && !isDeepStrictEqual(infraLocalEvidence,
        { lane: io.laneState(record.lane), marker: io.readMarker(record.lane) })) {
        // Retain the waiter: the next tick classifies the current verdict, including red/load/void handling.
        rows.push({ ...row, action: 'wait', reason: 'infra-local-evidence-changed' });
        continue;
      }
      if (record?.kind === 'fix' && d.resume !== 'ci-red' && (d.resume === 'infra'
        || (record.infraRetry?.scheduled && d.action === 'wait')
        || (record.infraRetry?.freshVerify && ['wait', 'rerequest'].includes(d.action)))) {
        const { maxAttempts, backoffMinutes } = recovery.value.infraRetry;
        const source = key => recovery.sources?.[`infraRetry.${key}`] ?? 'standard';
        const retry = record.infraRetry;
        const step = retry?.blocked?.step ?? marker?.infrastructure?.reason ?? 'unknown';
        const detail = String(retry?.blocked?.detail ?? marker?.infrastructure?.detail ?? '').slice(0, 160);
        row.reason = `${d.reason}; verify.infraRetry.maxAttempts=${maxAttempts} (${source('maxAttempts')}), backoffMinutes=${backoffMinutes} (${source('backoffMinutes')}); step=${step} detail=${detail}`;
        if (retry?.exhausted || (retry?.attempts ?? 0) >= maxAttempts) {
          if (!retry?.freshVerify && !retry?.blocked) {
            row.action = 'infra-fresh-verify';
            // Persist intent before the effect: even an unconfirmed request is never sent twice for this head.
            if (persist({ ...record, requestedAt: new Date(nowMs).toISOString(), infraRetry: {
              ...retry, exhausted: true, freshVerify: { requestedAt: new Date(nowMs).toISOString() },
            } })) {
              const r = io.rerequest(record.lane);
              row.result = r?.status ?? (r?.ok ? 'requested' : 'request-failed');
            }
            rows.push(row); continue;
          }
          if (!retry.blocked && d.action === 'wait'
            && nowMs - Date.parse(retry.freshVerify.requestedAt) <= ttlMs) {
            row.action = 'infra-fresh-verify';
            rows.push(row); continue;
          }
          row.action = 'infra-blocked';
          row.blocked = retry.blocked ?? { at: new Date(nowMs).toISOString(), step, detail };
          if (!retry.blocked && !persist({ ...record, infraRetry: { ...retry, blocked: row.blocked } })) {
            rows.push(row); continue;
          }
          // Use the normal terminal infra handoff below; it delivers the blocked-on-infra exit and clears the wait.
          d = { action: 'resume', resume: 'infra', reason: row.reason };
        } else if (!retry?.scheduled) {
          row.action = 'infra-retry-scheduled';
          persist({ ...record, requestedAt: new Date(nowMs).toISOString(), infraRetry: {
            attempts: retry?.attempts ?? 0, scheduled: true,
            nextAttemptAt: new Date(nowMs + backoffMinutes * 60_000).toISOString(),
          } });
        } else if (nowMs < Date.parse(retry.nextAttemptAt)) {
          row.action = 'wait';
        } else {
          row.action = 'infra-retry';
          if (persist({ ...record, requestedAt: new Date(nowMs).toISOString(), infraRetry: {
            ...retry, attempts: retry.attempts + 1, scheduled: false,
          } })) {
            const r = io.rerequest(record.lane);
            row.result = r?.status ?? (r?.ok ? 'requested' : 'request-failed');
          }
        }
        if (row.action !== 'infra-blocked') { rows.push(row); continue; }
      }
      if (record?.kind === 'fix' && !record.pendingResume && record.earlyPush?.ok && record.earlyPush.upToDate
        && (record.attempt ?? 1) === 1 && record.earlyPush.attempts === 1
        && lower(record.earlyPush.sha) === lower(record.sha) && (d.action === 'wait' || d.action === 'rerequest')
        // A known red awaiting (or running) its load re-run is never handed back as a no-op.
        && !isLoadRedReason(d.reason) && !hasKnownLoadRed(record)) {
        // A no-op still hands the claim back. Retain the original wait while review is open, so a later
        // verify red or moved lane is still observed; only an overdue review may resume for recovery.
        const gate = selfReviewGate({ io, record, nowMs, limits });
        if (gate.hold && !gate.overdue) { holdHandBack(row, record, gate, persist, nowMs, 'no-new-commit'); rows.push(row); continue; }
        d = { action: 'resume', reason: 'no-new-commit', resume: 'no-new-commit',
          ...(gate.overdue ? { selfReviewOverdue: gate.overdue } : {}) };
        Object.assign(row, { action: d.action, reason: d.reason });
      }
      if (d.action === 'skip' || d.action === 'wait') { rows.push(row); continue; }
      if (d.action === 'rerequest') {
        if (!persist({ ...record, retries: (record.retries ?? 0) + 1, requestedAt: new Date(nowMs).toISOString(), lastRetry: d.reason })) { rows.push(row); continue; }
        const r = io.rerequest(record.lane);
        row.result = r?.status ?? (r?.ok ? 'requested' : 'request-failed');
        rows.push(row); continue;
      }
      if (resumedUnclearable.has(`${key}|${record.requestedAt}`)) { row.result = 'resumed; record-clear-failed'; rows.push(row); continue; }
      let pending = record.pendingResume ?? null;
      if (d.action === 'push') {
        // A record whose session is not live is never pushed for: the session id is the one thing the claim binding compares.
        if (!lookupAwaitSession(record, io.listSessions())) {
          clearOrNote(key, record);
          row.result = 'session-gone; not pushed';
          rows.push(row); continue;
        }
        // fix.selfReviewParallel (card xloi1c0): a green verdict is NOT handed back while this session's self-review is still
        // out (or returned must-fix with no repair marked since). The verdict marker stays valid for the sha, so the next
        // tick re-decides; nothing is pushed or resumed meanwhile. Bounded: past `selfReviewMaxMs` (or an unparsable
        // time) the green proceeds with an instruction to finish the review, and fix-end still refuses a hand-back.
        const gate = selfReviewGate({ io, record, nowMs, limits });
        if (gate.hold && !gate.overdue) { holdHandBack(row, record, gate, persist, nowMs); rows.push(row); continue; }
        const srOverdue = gate.overdue;
        const srNote = gate.note;
        const attempt = record.pushRetries ?? 0;
        if (!persist({ ...record, pushRetries: attempt + 1 })) { rows.push(row); continue; }
        const pushed = d.skipPush ? { ok: true, upToDate: true }
          : io.push({ lane: record.lane, sha: record.sha, ref: record.ref, repo: record.repo, pr: record.pr, who: record.who, sessionId: record.sessionId });
        if (!pushed?.ok && pushed?.transient && attempt < limits.maxRetries) {
          // A network/auth hiccup is not a moved branch: retry the same push next tick (the attempt is already counted).
          row.result = `push-retry (${pushed.reason})`;
          rows.push(row); continue;
        }
        // GitHub kept failing: the verified sha is not lost. It is copied into a daemon-owned store and the pass retries
        // the push on later ticks (see verified-push-salvage.mjs); the session is told this is a transient outage.
        const transientGone = !pushed?.ok && pushed?.transient;
        const salvaged = transientGone ? io.saveSalvage?.({ record, nowMs, reason: pushed.reason }) : null;
        pending = pushed?.ok
          ? { kind: 'green', at: new Date(Math.max(nowMs, Date.now())).toISOString(), detail: record.earlyPush?.ok && lower(record.earlyPush.sha) === lower(record.sha) ? `on ${record.ref} since ${record.earlyPush.at} (push-before-gate), verified at ${new Date(nowMs).toISOString()}` : `pushed at ${new Date(nowMs).toISOString()}`, ...(srOverdue ? { selfReviewOverdue: srOverdue } : {}) }
          : transientGone
            ? { kind: 'push-transient', detail: `${pushed.reason}${salvaged?.ok ? ' (the verified commit is saved; the harness keeps retrying the push)' : ''}` }
            : { kind: pushed?.moved ? 'push-rejected' : 'push-refused', detail: pushed?.reason ?? 'push failed' };
        row.result = pushed?.ok ? 'pushed' : (transientGone ? `push-transient${salvaged?.ok ? '; salvaged' : ''}` : (pushed?.moved ? 'push-rejected' : 'push-refused'));
        if (pushed?.ok && srNote) row.result += `; ${srNote}`;
        if (pushed?.ok && srOverdue) row.result += `; ${srOverdue} — OVERDUE, resumed with finish-the-review`;
      } else if (!pending) {
        pending = { kind: d.resume, detail: d.reason, ...(d.ciRed ? { ciRed: d.ciRed } : {}), ...(d.selfReviewOverdue ? { selfReviewOverdue: d.selfReviewOverdue } : {}) };
      }
      if (!record.pendingResume) {
        // Keep the marker's failure detail on the record: the next tick may need to re-send this message.
        // A pending resume that cannot be saved is not acted on: the next tick re-decides from the verdict.
        if (!persist({ ...record, pendingResume: { ...pending, ...(marker ? { marker: { failureDetails: marker.failureDetails ?? null } } : {}) } })) { rows.push(row); continue; }
      }
      if (!allowResume) { row.result = row.result ?? 'resume-paused'; rows.push(row); continue; }
      if (['green', 'no-new-commit'].includes(record.pendingResume?.kind) && !record.pendingResume.selfReviewOverdue && d.action !== 'push') {
        const gate = selfReviewGate({ io, record, nowMs, limits });
        if (gate.hold && !gate.overdue) { holdHandBack(row, record, gate, persist, nowMs, record.pendingResume.kind); rows.push(row); continue; }
        if (gate.overdue && !persist({ ...record, pendingResume: { ...record.pendingResume, selfReviewOverdue: gate.overdue } })) { rows.push(row); continue; }
      }
      if (record.pendingResume?.kind === 'ci-red' && !d.ciRed && !(await ciRedStillFailing({ io, record, limits }))) {
        // Superseded (local evidence changed / CI went green / head moved / another run): re-decide live next tick.
        const { pendingResume: _dropped, ...rest } = record;
        if (persist(rest)) row.result = 'ci-red-superseded; resume dropped';
        rows.push(row); continue;
      }
      const session = lookupAwaitSession(record, io.listSessions());
      if (!session) {
        clearOrNote(key, record);
        row.result = `${row.result ? `${row.result}; ` : ''}session-gone`;
        rows.push(row); continue;
      }
      if (isSessionBusy(session)) { row.result = row.result ?? 'session-busy'; rows.push(row); continue; }
      const prompt = buildAwaitVerifyResumePrompt({
        kind: record.pendingResume.kind, record, marker: record.pendingResume.marker ?? marker, detail: record.pendingResume.detail,
      });
      const failures = (record.resumeFailures ?? 0) + 1;
      if (!persist({ ...record, resumeFailures: failures })) { rows.push(row); continue; }
      const resumed = io.resume({ session, prompt });
      if (resumed?.resumed) {
        if (previousCiFailurePending(record)) {
          // Retain the inventory until the fixer re-marks and the follow-up push succeeds.
          // A delivered message must not wake the session again on every daemon tick.
          if (persist({ ...record, pendingResume: { ...record.pendingResume, delivered: true, deliveredAt: new Date(nowMs).toISOString() } })) {
            row.result = `resumed:${record.pendingResume.kind}; previous-head CI failures retained`;
          }
          rows.push(row); continue;
        }
        const cleared = clearOrNote(key, record);
        row.result = `${row.result ? `${row.result}; ` : ''}resumed:${record.pendingResume.kind}${cleared ? '' : '; record-clear-failed'}`;
      } else if (failures >= limits.maxResumeFailures) {
        clearOrNote(key, record);
        row.result = `${row.result ? `${row.result}; ` : ''}resume-exhausted`;
      } else {
        row.result = `${row.result ? `${row.result}; ` : ''}resume-failed (${resumed?.reason ?? 'unconfirmed'})`;
      }
    } catch (error) {
      row.action = row.action ?? 'error';
      row.result = `error: ${String(error?.message ?? error).split('\n')[0]}`;
    }
    rows.push(row);
  }
  if (io.listSalvage) rows.push(...runSalvagePhase({ io, nowMs }));
  // Name the layer that set fix.pushBeforeGate: once per process, and again whenever the effective value changes.
  const timingLine = timing ? `; pushAfterCi=${timing.pushAfterCi} (${timing.sources?.pushAfterCi ?? 'standard'}), pushAfterCiMaxMin=${timing.pushAfterCiMaxMin} (${timing.sources?.pushAfterCiMaxMin ?? 'standard'})` : '';
  const policyLine = policy ? `${formatFixPushPolicyLine(policy)}${timingLine}` : null;
  // A row (not a result field) so the slot-aware wrapper in await-verify-loop.mjs, which rebuilds the result, keeps it.
  if (policyLine && policyLine !== loggedPolicyLine.value) { loggedPolicyLine.value = policyLine; rows.unshift({ key: null, action: 'policy', result: policyLine }); }
  return { rows };
}

/** Re-try every saved green-verified sha whose push GitHub failed. Every outcome is a row (and so a log line). */
export function runSalvagePhase({ io, nowMs, tuning = resolveSalvageTuning() }) {
  const rows = [];
  for (const { key, record } of io.listSalvage()) {
    const row = { key, pr: record.pr, repo: record.repo, sha: record.sha, action: 'salvage' };
    try {
      const plan = planSalvage(record, { nowMs, tuning });
      row.reason = plan.reason;
      if (plan.action === 'drop') { io.clearSalvage(key); row.result = `dropped: ${plan.reason}; ${record.sha.slice(0, 8)} was never pushed to ${record.ref}`; rows.push(row); continue; }
      if (plan.action === 'wait') { row.action = 'skip'; rows.push(row); continue; }
      const attempts = (record.attempts ?? 0) + 1;
      const next = { ...record, attempts, nextAttemptAt: new Date(nowMs + tuning.retryMs * attempts).toISOString() };
      if (io.writeSalvage(next)?.ok !== true) { row.result = 'persist-failed'; rows.push(row); continue; }
      const r = io.salvagePush(next);
      if (r?.ok) { io.clearSalvage(key); row.result = `pushed (attempt ${attempts})`; }
      else if (r?.terminal) { io.clearSalvage(key); row.result = `dropped: ${r.reason}`; }
      else row.result = `retry later (attempt ${attempts}): ${r?.reason ?? 'push failed'}`;
    } catch (error) {
      row.result = `error: ${String(error?.message ?? error).split('\n')[0]}`;
    }
    rows.push(row);
  }
  return rows;
}

/** One log line per acted-on record (waits are summarized, not listed). */
export function formatAwaitVerifyLines(result) {
  const rows = result?.rows ?? [];
  const waiting = rows.filter((r) => r.action === 'wait').length;
  const lines = rows.filter((r) => r.action !== 'wait' && r.action !== 'skip')
    .map((r) => r.action === 'policy' ? `await-verify: ${r.result}` : `await-verify: ${r.repo} PR #${r.pr} @ ${String(r.sha ?? '').slice(0, 8)} — ${r.action} (${r.reason})${r.result ? ` → ${r.result}` : ''}`);
  if (waiting) lines.push(`await-verify: ${waiting} session(s) awaiting a verdict`);
  return lines;
}

// ── IO shell ───────────────────────────────────────────────────────────────────────────────────────────────
const pidAlive = (pid) => { if (!Number.isInteger(pid) || pid <= 0) return false; try { process.kill(pid, 0); return true; } catch (e) { return e?.code === 'EPERM'; } };
const sleepSync = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** `https://github.com/<owner>/<repo>/pull/<n>` → `https://github.com/<owner>/<repo>.git`; null for anything else. */
export function repoUrlFromPrUrl(prUrl) {
  const m = /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/pull\/\d+$/.exec(String(prUrl ?? ''));
  return m ? `https://github.com/${m[1]}.git` : null;
}

/**
 * How the harness push retries a transient GitHub failure (a 500 mid-push lost a verified fix on 2026-10-07).
 * `WE_AWAIT_VERIFY_PUSH_ATTEMPTS` (default 4, 1..10), `WE_AWAIT_VERIFY_PUSH_BACKOFF_MS` (base, default 2000),
 * `WE_AWAIT_VERIFY_PUSH_BACKOFF_CAP_MS` (default 30000). The wait doubles per attempt up to the cap. Pure.
 */
export function resolvePushRetryTuning(env = process.env) {
  const num = (key, dflt, min, max) => {
    const raw = env?.[key];
    const n = Number(raw);
    return raw === undefined || raw === '' || !Number.isFinite(n) || n < min ? dflt : Math.min(max, Math.floor(n));
  };
  return {
    attempts: num('WE_AWAIT_VERIFY_PUSH_ATTEMPTS', 4, 1, 10),
    baseMs: num('WE_AWAIT_VERIFY_PUSH_BACKOFF_MS', 2_000, 0, 600_000),
    capMs: num('WE_AWAIT_VERIFY_PUSH_BACKOFF_CAP_MS', 30_000, 0, 600_000),
  };
}

const PUSH_MOVED_RE = /non-fast-forward|fetch first|stale info/i;
const PUSH_TRANSIENT_RE = /Internal Server Error|Bad Gateway|Service Unavailable|Gateway Time-?out|HTTP (?:code )?5\d\d|returned error: 5\d\d|error: 5\d\d\b|time[sd]? ?out|Connection (?:reset|refused|closed)|Could not resolve host|unable to access|RPC failed|hung up unexpectedly|early EOF|SSL_ERROR|GnuTLS|Empty reply|cannot lock ref|temporarily unavailable|ECONNRESET|ETIMEDOUT|EAI_AGAIN/i;

/**
 * Classify git's whole stderr for a failed push. A real "moved" rejection wins; then a transient infrastructure
 * failure (a `[remote rejected] ... (Internal Server Error)` line contains the word "rejected" but is NOT a moved
 * branch, which is how the verified fix for PR #4244 was reported as moved and thrown away); anything else that
 * says rejected/declined/protected stays a rejection; an empty stderr from a killed child is a timeout. Pure.
 * @returns {'moved'|'transient'|'rejected'|'unknown'}
 */
export function classifyPushFailure(stderr, { killed = false } = {}) {
  const text = String(stderr ?? '');
  if (PUSH_MOVED_RE.test(text)) return 'moved';
  if (PUSH_TRANSIENT_RE.test(text) || (killed && !text.trim())) return 'transient';
  if (/rejected|hook declined|protected/i.test(text)) return 'rejected';
  return 'unknown';
}

/**
 * Push `sha` to `refs/heads/<ref>` at `url` WITHOUT reading the lane's git config. The lane is agent-writable, so its
 * `remote.*`, `url.*.insteadOf`, `credential.helper` and filter-driver keys are untrusted input to the daemon. The
 * push therefore runs in a throwaway bare repo the daemon owns (its config is empty; the host's global config —
 * the user's credential helper — still applies), reading the lane's commits through
 * `GIT_ALTERNATE_OBJECT_DIRECTORIES` (git follows the lane's own alternates chain). Never `--force`: a moved branch is
 * rejected, not overwritten. Returns the remote's sha after the push; on failure throws git's error carrying
 * `pushKind` ('transient' once the bounded backoff is spent, 'moved' | 'rejected' | 'unknown') and, for a moved
 * branch, `remoteHead` and `diverged`.
 *
 * Transient failures (5xx, timeouts, resets) are retried with bounded exponential backoff ({@link resolvePushRetryTuning}).
 * A "moved" rejection is re-checked against the remote: when the remote head is an ancestor of `sha` (or equals it)
 * the push is repeated / already satisfied; only a remote head that is NOT an ancestor is reported as moved by someone else.
 */
export function pushShaFromScratch({ laneGitDir, url, sha, ref, exec = execFileSync, env = process.env, tmpRoot = tmpdir(), timeout = 180_000, sleep = sleepSync, tuning = resolvePushRetryTuning(env) }) {
  const scratch = mkdtempSync(join(tmpRoot, 'await-verify-push-'));
  try {
    const clean = { ...env };
    for (const k of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY']) delete clean[k];
    const opts = { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...clean, GIT_TERMINAL_PROMPT: '0', GIT_ALTERNATE_OBJECT_DIRECTORIES: join(laneGitDir, 'objects') }, timeout };
    exec('git', ['init', '--bare', '--quiet', scratch], opts);
    // `core.hooksPath=/dev/null`: the host's global hooks (guard-git-push) are not this call's gate — the ref/PR checks in
    // `defaultAwaitVerifyIo.push` are — and a hook path is the one way git would run a script from a repo directory.
    const run = (args) => String(exec('git', ['--git-dir', scratch, '-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false', ...args], opts));
    const tagged = (error, pushKind, extra = {}) => Object.assign(error instanceof Error ? error : new Error(String(error)), { pushKind, ...extra });
    /** Where the remote head stands relative to `sha`: 'equal' | 'ancestor' (push again) | 'contains' (already there) | 'diverged' | 'unknown'. */
    const reconcile = () => {
      let head;
      try {
        run(['fetch', '--no-tags', '--quiet', url, `refs/heads/${ref}`]);
        head = run(['rev-parse', 'FETCH_HEAD']).trim();
      } catch { return { state: 'unknown' }; }
      if (head.toLowerCase() === sha.toLowerCase()) return { state: 'equal', head };
      const isAncestor = (a, b) => { try { run(['merge-base', '--is-ancestor', a, b]); return true; } catch { return false; } };
      if (isAncestor(head, sha)) return { state: 'ancestor', head };
      if (isAncestor(sha, head)) return { state: 'contains', head };
      return { state: 'diverged', head };
    };
    let reconciled = false;
    let upToDate = false;
    for (let attempt = 1; ; attempt += 1) {
      try {
        const stdout = run(['push', '--porcelain', url, `${sha}:refs/heads/${ref}`]);
        // A retry may find our own lost-response push already applied; only the first attempt proves a no-op.
        upToDate = attempt === 1 && /^=\t[^\t\r\n]+:[^\t\r\n]+\t\[up to date\]\r?$/m.test(stdout);
        break;
      } catch (e) {
        // --porcelain moves the per-ref status lines (`! [rejected]`, `(fetch first)`) to stdout; classify on both.
        const kind = classifyPushFailure(`${String(e?.stderr ?? e?.message ?? e)}\n${String(e?.stdout ?? '')}`, { killed: !!(e?.killed || e?.code === 'ETIMEDOUT') });
        const last = attempt >= tuning.attempts;
        if (kind === 'transient') {
          if (last) throw tagged(e, 'transient', { attempts: attempt });
          sleep(Math.min(tuning.capMs, tuning.baseMs * 2 ** (attempt - 1)));
          continue;
        }
        if (kind === 'moved' || kind === 'unknown') {
          // A response lost after the remote applied the push, or a branch that only advanced to our own ancestor line.
          const r = reconcile();
          if (r.state === 'equal' || r.state === 'contains') return { remote: r.head, alreadyThere: true };
          if (r.state === 'ancestor' && !reconciled && !last) { reconciled = true; continue; }
          if (r.state === 'diverged') throw tagged(e, 'moved', { diverged: true, remoteHead: r.head });
          if (r.state === 'unknown' && kind === 'unknown' && !last) { sleep(Math.min(tuning.capMs, tuning.baseMs * 2 ** (attempt - 1))); continue; }
          throw tagged(e, kind === 'moved' ? 'moved' : 'unknown', { remoteHead: r.head ?? null });
        }
        throw tagged(e, kind);
      }
    }
    let remote = '';
    try { remote = run(['ls-remote', url, `refs/heads/${ref}`]).split(/\s/)[0]; } catch { /* the push itself succeeded; a failed read-back is not a rejection */ }
    return { remote, ...(upToDate ? { upToDate: true } : {}) };
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

/**
 * Real ports; every seam is injectable so the push/resume guarantees below are testable without git or claude.
 *
 * The lane is agent-writable, so its own `.git/config` is untrusted input to the daemon: every git call turns off
 * `core.fsmonitor`, lane hooks (`core.hooksPath=/dev/null` — a hook runs lane-relative scripts, so ANY hooks path
 * would still execute lane code) and `core.attributesFile`, and pins `core.sshCommand`; the one `git diff` (the tree
 * hash) adds `--no-ext-diff` — NOT `-c diff.external=`, which makes every `git diff` die with "cannot run ''".
 * The `guard-git-push` hook does not run (hooks are off, by design): its job is done by checks the daemon makes
 * itself, in {@link defaultAwaitVerifyIo}'s `push` — the ref must match `lane/*` (`AWAIT_VERIFY_REF_RE`, so `main` is
 * unreachable) and equal the head ref of the OPEN PR. Neither the push nor the worktree reads (`laneState`) use the
 * lane's config at all — a daemon-owned scratch git dir with the lane's index/objects stands in for it, so a lane
 * `filter.*` / textconv / diff driver is undefined and never runs. The push in particular:
 * {@link pushShaFromScratch} pushes to the URL GitHub reports for the PR's repo from a daemon-owned scratch repo, so
 * the PR check, the fix claim and the push target are bound to one slug (a lane `remote.origin.url`, `insteadOf`,
 * credential helper or filter driver is never consulted).
 */
export async function defaultAwaitVerifyIo({
  weRoot = ROOT, exec = execFileSync, env = process.env, sleep = sleepSync,
  dispatchIo = null, stopSessionFn = null, pushRefusalFn = null, readClaimFn = null, poolRoot = null, realpath = realpathSync,
  pidAliveFn = pidAlive,
  listWrappedWorkers = listWrappedWorkerAgents, requestWrappedResumeFn = requestWrappedResume,
} = {}) {
  /** The lane pool the daemon acts in. A record's `lane` is agent-typed, so a path outside the pool is never touched. */
  const lanePoolRoot = poolRoot ?? defaultPoolRoot(weRoot, env);
  const outsidePool = (lane) => {
    try {
      const real = realpath(lane);
      const root = realpath(lanePoolRoot);
      return real === root || !real.startsWith(`${root}${sep}`) ? `${lane} is not inside the lane pool` : null;
    } catch { return `${lane} is not inside the lane pool`; }
  };
  const io = dispatchIo ?? await import('../operations/dispatch-lane-io.mjs');
  const stopSession = stopSessionFn ?? (await import('../operations/dispatch-abort.mjs')).stopSession;
  const fixProcedure = pushRefusalFn && readClaimFn ? null : await import('./fix-procedure.mjs');
  const pushRefusal = pushRefusalFn ?? fixProcedure.pushRefusal;
  /** The raw (live or not) fix-claim entry for (repo key, pr), or null. */
  const readClaim = readClaimFn ?? ((repoKey, pr) => readFixDispatchClaim({ repo: repoKey, pr, kind: fixProcedure.FIXING_KIND }));
  const hardening = laneGitConfigArgs();
  const git = (lane, args, opts = {}) => String(exec('git', ['-C', lane, ...hardening, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env, ...opts }));
  /**
   * The head branch of the PR, whether it is OPEN, and the git URL of the repo the PR lives in — all read from GitHub
   * (never from the lane or the record). Null when unresolved.
   */
  const prHead = (repo, pr) => {
    try {
      const out = String(exec('gh', ['pr', 'view', String(pr), '--repo', String(repo), '--json', 'headRefName,state,url,isCrossRepository', '--jq', '.state + " " + .url + " " + (.isCrossRepository|tostring) + " " + .headRefName'],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env, timeout: 60_000 })).trim();
      const [state, url, cross, ...rest] = out.split(' ');
      return state && url && cross && rest.length ? { state, open: state === 'OPEN', ref: rest.join(' '), remoteUrl: repoUrlFromPrUrl(url), crossRepo: cross !== 'false' } : null;
    } catch { return null; }
  };
  /** The PR's current head sha from GitHub, or null when unreadable (a null keeps the owed record). */
  const prHeadSha = (repo, pr) => {
    try {
      const sha = String(exec('gh', ['pr', 'view', String(pr), '--repo', String(repo), '--json', 'headRefOid', '--jq', '.headRefOid'],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env, timeout: 60_000 })).trim();
      return /^[0-9a-f]{40}$/i.test(sha) ? sha : null;
    } catch { return null; }
  };
  return {
    // fix.pushBeforeGate through the policy cascade, re-read every pass so a settings flip applies without a restart.
    prState: (repo, pr) => {
      const head = prHead(repo, pr);
      if (head?.state === 'OPEN') return { open: true, headSha: prHeadSha(repo, pr) };
      if (head?.state === 'MERGED' || head?.state === 'CLOSED') return { open: false };
      return null;
    },
    pushPolicy: () => loadFixPushPolicy({ env }),
    fixTimingPolicy: () => {
      const timing = resolveTimingPolicy({ env });
      return { ...timing.fix, sources: timing.sources.fix };
    },
    readPreviousHead: readReviewHead,
    readPreviousChecks: readReviewChecks,
    readPreviousRequired: getRequiredStatusChecks,
    readMergeGateVerdict,
    readMergeGateRun,
    readCurrentMainFreeze: ({ repo }) => readCurrentMainFreeze({ repo, board: weRoot }),
    retryPolicy: () => loadVerifyRecoverySettings({ env }),
    infraFallbackToCi: () => { let tool; try { tool = readSettings()?.verify; } catch { /* absent tool layer */ } return resolveInfraFallbackToCi({ env, tool }); },
    loadHigh: () => {
      try { return !legacyLoadQuiet(loadavg(), cpus().length, reverifyConfig(env)); }
      catch { return false; }
    },
    // Match fix-end: missing is allowed; unreadable/malformed must retain the waiter and report the error.
    readSelfReview: (record) => readSelfReview({ repo: record.repo, pr: record.pr }, { dir: selfReviewStoreDir(env), strict: true }),
    listRecords: () => listStoredAwaitVerify(),
    writeRecord: (record) => writeStoredAwaitVerify(record),
    // Stale retirement removes only the shared key; the lane may already belong to a newer session.
    clearStoredRecord: (key) => clearStoredAwaitVerify(key),
    clearStoredRecordIf: (key, expected) => clearStoredAwaitVerifyIf(key, expected),
    clearRecord: (key, record) => {
      const store = clearStoredAwaitVerify(key);
      if (record?.lane && !outsidePool(record.lane)) {
        const local = readAwaitVerifyRecord(record.lane);
        if (record.sessionId && record.sha && local?.sessionId === record.sessionId
          && lower(local.sha) === lower(record.sha)) clearAwaitVerifyRecord(record.lane);
      }
      return { cleared: store.cleared };
    },
    laneState: (lane, { hashDirty = false } = {}) => {
      let scratch = null;
      try {
        if (outsidePool(lane)) return null;
        // Refs and the git dir are read through the lane's config (no worktree content is touched, so no filter/textconv runs).
        const head = git(lane, ['rev-parse', 'HEAD']).trim();
        const laneGitDir = git(lane, ['rev-parse', '--absolute-git-dir']).trim();
        // Everything that reads WORKTREE CONTENT (status/diff/untracked/hash) runs against a daemon-owned scratch git dir whose
        // config is empty, with the lane's index + objects: a lane-config `filter.*` / `diff.*.textconv` driver (selected by an
        // in-repo .gitattributes) is then undefined, so it can never execute in the daemon (#5137 review).
        scratch = mkdtempSync(join(tmpdir(), 'await-verify-state-'));
        exec('git', ['init', '--bare', '--quiet', scratch], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env });
        const exclude = join(laneGitDir, 'info', 'exclude'); // gitignore syntax only; keeps untracked-file selection equal to verify-lane's
        if (existsSync(exclude)) { mkdirSync(join(scratch, 'info'), { recursive: true }); copyFileSync(exclude, join(scratch, 'info', 'exclude')); }
        const owned = (args) => String(exec('git', ['--git-dir', scratch, '--work-tree', lane, ...hardening, ...args],
          { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], cwd: lane, env: { ...env, GIT_INDEX_FILE: join(laneGitDir, 'index'), GIT_ALTERNATE_OBJECT_DIRECTORIES: join(laneGitDir, 'objects') } })).trim();
        const dirty = owned(['diff', '--no-ext-diff', '--no-textconv', '--name-only', head, '--']).length > 0
          || owned(['ls-files', '--others', '--exclude-standard']).length > 0;
        // Same runner shape as verify-lane.mjs (`git(...).trim()`): an untrimmed `git diff` ends in "\n", so the hashes would never match.
        const runGit = (a) => {
          if (a[0] === 'merge-base') return git(lane, a).trim();
          if (a[0] === 'diff') return owned(['diff', '--no-ext-diff', '--no-textconv', ...a.slice(1)]);
          if (a[0] === 'hash-object') return owned(['hash-object', '--no-filters', ...a.slice(1)]);
          return owned(a);
        };
        const treeHash = dirty && !hashDirty ? null : computeWorkingTreeHash({ runGit, fileMode: (f) => lstatSync(join(lane, f)).mode });
        return { head, dirty, treeHash };
      } catch { return null; } finally { if (scratch) rmSync(scratch, { recursive: true, force: true }); }
    },
    readMarker: (lane) => {
      try { return outsidePool(lane) ? null : readVerifyMarker(git(lane, ['rev-parse', '--absolute-git-dir']).trim()); } catch { return null; }
    },
    rerequest: (lane) => {
      const outside = outsidePool(lane);
      if (outside) return { ok: false, status: 'lane-refused', reason: outside };
      // A clean filter runs on worktree content during the child's `git diff`, and the env cannot switch it off (an in-repo
      // `.gitattributes` or `.git/info/attributes` chooses where it applies): refuse a lane that defines one. Fail closed.
      try {
        const drivers = laneFilterDrivers(git(lane, LANE_CONFIG_LIST_ARGS));
        if (drivers.length) return { ok: false, status: 'lane-refused', reason: `the lane's git config defines filter driver(s) ${drivers.join(', ')}` };
      } catch { return { ok: false, status: 'lane-refused', reason: 'the lane\'s git config could not be read' }; }
      try {
        const out = String(exec(process.execPath, [join(weRoot, 'scripts', 'verify-lane.mjs'), 'request', '--json', `--repo=${lane}`],
          // The child runs git in the agent-writable lane itself, so its git config is pinned through the environment.
          { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: laneGitHardeningEnv(env), timeout: 120_000 }));
        return { ok: true, ...JSON.parse(out.trim().split('\n').pop() || '{}') };
      } catch (e) {
        try { return { ok: false, ...JSON.parse(String(e?.stdout ?? '').trim().split('\n').pop()) }; } catch { return { ok: false, status: 'request-failed' }; }
      }
    },
    push: ({ lane, sha, ref, repo, pr, who, sessionId }) => {
      // Never reached for `main` (or any non-`lane/*` ref), whatever hook is or is not installed: a guarantee of this port.
      if (!AWAIT_VERIFY_REF_RE.test(String(ref ?? '')) || String(ref).includes('..')) return { ok: false, reason: `refusing to push ${ref}: not a lane/* ref` };
      // `repo` and `pr` were typed by the fixer: the push goes only to a constellation repo, and only for a PR whose fix claim
      // THIS session holds, on this very branch. Without it a session could mark another repo/PR and have the daemon push
      // (with host credentials, outside the guard-git-push hook) onto a branch it was never dispatched for.
      const outside = outsidePool(lane);
      if (outside) return { ok: false, reason: `refusing to push ${ref}: ${outside}` };
      const binding = claimBindingRefusal({ repo, pr, ref, sessionId, readClaim });
      if (binding) return { ok: false, reason: binding };
      const refusal = pushRefusal({ repo, branch: ref, sessionId, who });
      if (refusal?.refused) return { ok: false, reason: refusal.message };
      // The record's ref was typed by the fixer: bind it to the PR it claims to be repairing before pushing.
      const head = prHead(repo, pr);
      if (!head) return { ok: false, transient: true, reason: `could not resolve the head ref of ${repo} PR #${pr}` };
      if (head.ref !== ref) return { ok: false, reason: `recorded ref ${ref} is not PR #${pr}'s head (${head.ref}); refusing to push` };
      if (!head.open) return { ok: false, reason: `PR #${pr} is not open; refusing to push ${ref}` };
      // A fork PR's head branch lives in the FORK; pushing `lane/x` to the base repo would create a stray branch and report it pushed.
      if (head.crossRepo) return { ok: false, reason: `PR #${pr} is from a fork; refusing to push ${ref} to the base repo` };
      if (!head.remoteUrl) return { ok: false, reason: `PR #${pr}'s URL is not a github.com pull URL; refusing to push ${ref}` };
      let laneGitDir;
      try { laneGitDir = git(lane, ['rev-parse', '--absolute-git-dir']).trim(); } catch { return { ok: false, transient: true, reason: `could not read the git dir of ${lane}` }; }
      try {
        // Never --force, so a moved branch is rejected, not overwritten; never the lane's own `origin` (see pushShaFromScratch).
        const { remote, alreadyThere, upToDate } = pushShaFromScratch({ laneGitDir, url: head.remoteUrl, sha, ref, exec, env, timeout: 180_000, sleep });
        // An empty read-back (ls-remote failed after a push that succeeded) is not a rejection; only a DIFFERENT sha is.
        if (!alreadyThere && remote && lower(remote) !== lower(sha)) return { ok: false, moved: true, reason: `remote ${ref} is ${remote.slice(0, 8)} after push` };
        return upToDate ? { ok: true, upToDate: true } : { ok: true };
      } catch (e) {
        const stderr = String(e?.stderr ?? e?.message ?? e);
        const detail = stderr.trim().split('\n').filter((l) => l.trim() && !/^hint:/i.test(l)).slice(-3).join(' ').slice(0, 300);
        const kind = e?.pushKind ?? classifyPushFailure(stderr);
        if (kind === 'transient') return { ok: false, transient: true, moved: false, reason: `GitHub was unavailable for ${e?.attempts ?? 1} push attempt(s): ${detail}` };
        if (e?.diverged) return { ok: false, moved: true, diverged: true, reason: `${ref} was moved by someone else: remote head ${String(e.remoteHead ?? '').slice(0, 8)} is not an ancestor of the verified ${sha.slice(0, 8)}. ${detail}` };
        const rejected = kind === 'moved' || kind === 'rejected';
        return { ok: false, reason: detail, transient: kind === 'unknown', moved: rejected };
      }
    },
    // ── salvage of a green-verified sha GitHub kept refusing (see verified-push-salvage.mjs) ──
    listSalvage: () => listSalvage(),
    writeSalvage: (record) => writeSalvage(record),
    clearSalvage: (key) => clearSalvage(key),
    saveSalvage: ({ record, nowMs, reason }) => {
      if (isNoPushRecord(record) || outsidePool(record.lane)) return { ok: false };
      const key = salvageKey(record);
      let laneGitDir;
      try { laneGitDir = git(record.lane, ['rev-parse', '--absolute-git-dir']).trim(); } catch { return { ok: false }; }
      const stashed = stashCommit({ exec, laneGitDir, sha: record.sha, key, env });
      if (!stashed.ok) return { ok: false };
      const retryMs = resolveSalvageTuning(env).retryMs;
      return writeSalvage({ v: 1, repo: record.repo, pr: record.pr, ref: record.ref, sha: record.sha, who: record.who ?? null,
        savedAt: new Date(nowMs).toISOString(), nextAttemptAt: new Date(nowMs + retryMs).toISOString(), attempts: 0, lastReason: String(reason ?? '').slice(0, 300) });
    },
    salvagePush: (record) => {
      const key = salvageKey(record);
      // The same PR/ref bindings as a live push; there is no session left to hold the claim, so any OTHER live claim defers it.
      const refusal = pushRefusal({ repo: record.repo, branch: record.ref });
      if (refusal?.refused) return { ok: false, reason: `deferred: ${refusal.message}` };
      const head = prHead(record.repo, record.pr);
      if (!head) return { ok: false, reason: `could not resolve the head ref of ${record.repo} PR #${record.pr}` };
      if (head.ref !== record.ref) return { ok: false, terminal: true, reason: `${record.ref} is no longer PR #${record.pr}'s head (${head.ref})` };
      if (!head.open) return { ok: false, terminal: true, reason: `PR #${record.pr} is no longer open` };
      if (head.crossRepo || !head.remoteUrl) return { ok: false, terminal: true, reason: `PR #${record.pr} is not a same-repo github.com PR` };
      try {
        pushShaFromScratch({ laneGitDir: join(salvageStoreDir(env), `${key}.git`), url: head.remoteUrl, sha: record.sha, ref: record.ref, exec, env, timeout: 180_000, sleep });
        return { ok: true };
      } catch (e) {
        if (e?.diverged) return { ok: false, terminal: true, reason: `${record.ref} was moved by someone else (remote head ${String(e.remoteHead ?? '').slice(0, 8)} is not an ancestor of ${record.sha.slice(0, 8)}); the verified commit was not pushed` };
        if (e?.pushKind === 'transient' || e?.pushKind === 'unknown') return { ok: false, reason: `GitHub still failing: ${String(e?.stderr ?? e?.message ?? e).trim().split('\n').slice(-1)[0].slice(0, 200)}` };
        return { ok: false, terminal: true, reason: `GitHub refused the push: ${String(e?.stderr ?? e?.message ?? e).trim().split('\n').slice(-1)[0].slice(0, 200)}` };
      }
    },
    // Both populations are listed, and a failure of either is RECORDED on the result (`incomplete`), never swallowed: the
    // pass reads a session's absence as "gone", so it must be told when the listing could not show it (`lookupSession`).
    listSessions: () => {
      const rows = [];
      const incomplete = [];
      const why = (e) => String(e?.message ?? e).split('\n')[0].slice(0, 160);
      // `session: null` = the whole population is unknown; a slug = only that session's record could not be read.
      // A listing that is not an ARRAY shows nothing about any session (a string would even spread into character "rows").
      const asRows = (value, what) => { if (!Array.isArray(value)) throw new Error(`${what} is not an array`); return value; };
      try { rows.push(...asRows(io.defaultListAgents({ all: true, env }), 'claude agents listing')); } catch (e) { incomplete.push({ reason: `claude agents listing failed: ${why(e)}`, session: null }); }
      try {
        const wrapped = asRows(listWrappedWorkers(), 'wrapped worker listing');
        rows.push(...wrapped);
        incomplete.push(...(wrapped.incomplete ?? []));
      } catch (e) { incomplete.push({ reason: `wrapped worker listing failed: ${why(e)}`, session: null }); }
      return Object.defineProperty(rows, 'incomplete', { value: incomplete });
    },
    resume: ({ session, prompt }) => {
      if (session?.kind === 'wrapped-worker') return requestWrappedResumeFn({ session, prompt });
      // Every read this port makes of the session list is UNCACHED: the 20s agents cache would otherwise show a
      // pre-stop / pre-spawn row and misjudge both the exit wait and the resume confirmation.
      const liveEnv = { ...env, WE_CLAUDE_AGENTS_CACHE_TTL_MS: '0' };
      // A background session whose turn ended is still a live process, and `--bg --resume` on a live session
      // "starts a copy" instead of continuing it (found live 2026-10-07: two forked copies, no resume). Stop the
      // idle process first; `--resume` then wakes the SAME id. The pass never gets here for a busy session.
      // A gone session (the reaper's own AGENT_GONE_STATES: done/failed/stopped) has no process to stop or wait on.
      const isGone = (row) => AGENT_GONE_STATES.has(String(row?.state ?? '').toLowerCase());
      if (!isGone(session)) {
        // `claude stop` takes the SHORT job id; a full session uuid answers "No job matching" (read as already
        // gone) and leaves the process running, so the resume forked again (found live 2026-10-07, fix-4151).
        const handle = session.id || String(session.sessionId).slice(0, 8);
        // Only a background dispatch is ever stopped: an operator's own terminal session (`kind:'interactive'`) is
        // never ours to kill. STRICT, like the session reaper's guard: a row must positively say `kind:'background'`,
        // so a missing or empty kind fails closed, and the freshly-read row is held to the same rule below.
        const notBackground = (row) => ({ resumed: false, reason: `stop-before-resume: ${row?.kind || 'unknown-kind'} session is not a background dispatch` });
        if (session.kind !== 'background') return notBackground(session);
        // This session's row right now, read UNCACHED (the 20s agents cache would hand back the very row the pass
        // already judged): the row, null when it is not listed, or undefined when the list cannot be read.
        const liveRow = () => { try { return io.defaultListAgents({ all: true, env: liveEnv }).find((s) => s?.sessionId === session.sessionId) ?? null; } catch { return undefined; } };
        // The pass saw it idle a moment ago; a new turn since then must not be killed mid-flight. An unreadable list
        // cannot show that, so it refuses too (the next tick retries).
        const before = liveRow();
        if (before === undefined) return { resumed: false, reason: 'stop-before-resume: session list unreadable' };
        if (before && before.kind !== 'background') return notBackground(before);
        if (before && isSessionBusy(before)) return { resumed: false, reason: 'stop-before-resume: session started a new turn' };
        try { stopSession({ handle }); } catch (e) { return { resumed: false, reason: `stop-before-resume: ${String(e?.message ?? e).split('\n')[0]}` }; }
        // With a known pid, the process itself is the exit signal. Without one (a swallowed "No job matching"
        // looks the same), only a row that EXPLICITLY lists a gone state (done/failed/stopped) counts: an unreadable
        // list or a missing row is "unknown", never "exited".
        const knownPid = Number.isInteger(session.pid) && session.pid > 0;
        const exited = () => (knownPid ? !pidAliveFn(session.pid) : isGone(liveRow()));
        for (let i = 0; i < 20 && !exited(); i += 1) sleep(500);
        if (!exited()) return { resumed: false, reason: 'stop-before-resume: process still alive' };
        sleep(1_000);
      }
      const argv = io.buildAgentArgv({ payload: { prompt }, resumeSessionId: session.sessionId });
      let stdout = '';
      try { stdout = String(io.defaultSpawnAgent(argv, { cwd: session.cwd }) ?? ''); } catch (e) { return { resumed: false, reason: String(e?.message ?? e).split('\n')[0] }; }
      const printedId = io.parseBackgroundedId(stdout);
      let outcome = { resumed: false };
      for (let attempt = 1; attempt <= 3; attempt += 1) {
        outcome = io.resumeSucceeded({ printedId, requestedSessionId: session.sessionId, agentsAfter: io.defaultListAgents({ all: true, env: liveEnv }) });
        if (outcome.resumed || attempt === 3) break;
        sleep(2_000);
      }
      // Only a DIFFERENT printed id is a forked copy to stop; the requested session itself is never the cleanup target.
      const forked = Boolean(printedId) && printedId !== session.sessionId;
      if (!outcome.resumed && forked) { try { stopSession({ handle: printedId }); } catch { /* best-effort cleanup of the copy */ } }
      return { resumed: !!outcome.resumed, reason: outcome.resumed ? null : (forked ? 'forked-copy-stopped' : (printedId ? 'resume-unconfirmed' : 'no-backgrounded-id')) };
    },
  };
}

/** The daemon's entry: real IO, one pass. Never throws. */
export async function runAwaitVerifyPassDefault({ allowResume = true } = {}) {
  try {
    return await runAwaitVerifyPass({ io: await defaultAwaitVerifyIo(), allowResume });
  } catch (error) {
    return { rows: [{ action: 'error', result: `error: ${String(error?.message ?? error).split('\n')[0]}` }] };
  }
}
