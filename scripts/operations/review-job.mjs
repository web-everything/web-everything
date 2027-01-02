#!/usr/bin/env node
import { standingRulingScope, readUneditedCommentIds } from '../conveyor/standing-ruling-io.mjs';
import { proveCardOnlyHeadMove } from '../lib/card-only-head-move.mjs';
import { settleGhFor, syncRedTeamStatusLabels } from '../lib/red-team-status-labels.mjs';
import { recordRedTeamStatus, readDrainRedTeamEvidence, readRedTeamStatus, redTeamStatusDir, readRecoveryWitness, ABANDONED_REVIEW_AFTER_MS, restoreRecoveryWriter, markCarriedCheckUnpublished, statusOwesPublication } from '../lib/drain-red-team-evidence.mjs';
import { pidNamespace } from '../lib/pid-alive.mjs';
import { writeJsonAtomic } from '../lib/atomic-json-file.mjs';
import { resolveTimingPolicy } from '../lib/review-timing-settings.mjs';
import { reviewUsesRequiredChecks } from '../lib/review-timing.mjs';
import { speculativeSeatTimings } from '../lib/review-speculative-red-team.mjs';
import { resolveFinalHeadSeats, decideFinalHeadSeats } from '../lib/review-final-head-seats.mjs';
import { seatTiming, withSeatTiming } from './review-seat-timing-core.mjs';
import { readRun, writeRun } from './run-store.mjs';
import { readReviewCiGate, formatReviewCiSkip } from '../lib/review-ci-gate-io.mjs';
/**
 * @file scripts/operations/review-job.mjs
 * @description x26lw6u (epic #3383) — RUN THE INDEPENDENT-REVIEW ARC AS A DETERMINISTIC JOB, NOT A CLAUDE
 * WRAPPER SESSION.
 *
 *   node scripts/operations/review-job.mjs run --pr=1234 --repo=web-everything/web-everything   # the arc, foreground
 *
 * THE WASTE THIS REMOVES (measured 2026-09-24 → 25, the review daemon's own transcripts). The review daemon
 * (`we:skills-src/conveyor/review-daemon.mjs`) used to start one `claude --bg` session per owed review
 * (`we:scripts/operations/review-dispatch.mjs#dispatchReview`), handing it `we:skills-src/review/
 * review-agent-brief.md` — a FIXED five-step arc with no judgment in it: report `started`, acquire a lane, run
 * `we:scripts/operations/review-loop-cli.mjs` once, report `done`, release the lane. The brief forbids the
 * session from acting on the result. 388 such sessions cost ~27 active hours (~11.3h of it idle-waiting on the
 * loop), 213 of them never reached the loop at all, and each held ~0.7 GB RSS. This file is that arc as code.
 *
 * WHY THE WRAPPER SESSION WAS NOT LOAD-BEARING (verified from source before this file was written):
 *   1. THE JUDGING IS ALREADY FRESH WITHOUT IT. `review-loop-cli.mjs` drives `review-pr`, whose jurors are
 *      spawned by `we:scripts/lib/judge-spawn.mjs` as separate `claude -p` processes with their OWN derived
 *      `--session-id` — independent of whoever called the CLI. The wrapper session never judged anything.
 *   2. THE ONE THING IT DID SUPPLY IS AN ACTOR ID. `we:scripts/lib/review-independence.mjs#currentActorId`
 *      reads `CLAUDE_CODE_SESSION_ID` off plain `process.env`; `review-pr`'s `read` step and
 *      `we:scripts/review-set-label.mjs` compare it with the PR's `authored-by-actor` stamp. A `--bg` session's
 *      id is a random value the harness mints — "independent" only in the sense that it is not the author's.
 *      This job mints its own fresh random UUID per round and hands it to its children the same way, so the
 *      clearer is still a real, distinct, per-round identity (never '' — an unset id would downgrade every
 *      clear to `unknown-clearer`, "Independence NOT established", which is why this is set, not skipped).
 *      The job never authors a PR, so its id can never equal an author stamp.
 *   3. THE PROMPT-INJECTION RESIDUAL SHRINKS. A session reading the reviewed diff could in principle be talked
 *      into running something other than the arc (`#3433`'s deny list exists for that). A script has no prompt.
 *
 * WHAT STAYS A SESSION. Nothing in this arc needs judgment, so nothing here spawns one. The fix and ci-heal
 * dispatches (`we:scripts/conveyor/reconcile-fix-dispatch.mjs`, `we:scripts/operations/ci-heal-pr-dispatch.mjs`)
 * do real code-editing work and are untouched. A `review:human` park is still parked by `review-pr` itself and
 * cleared only by a human (`--to=clear-human`); this job never clears, merges or re-runs anything. The old
 * session path stays reachable behind {@link REVIEW_DISPATCH_MODE_ENV}`=session` (or `--mode=session` on
 * `review-dispatch.mjs`'s CLI).
 *
 * LIVENESS WITHOUT A TRANSCRIPT. Everything that decided "is a review already running on this PR" read
 * `claude agents --json` and bound a row by its `review-<pr>` NAME (`we:scripts/conveyor/reconcile-core.mjs
 * #bindAgents`, `we:scripts/conveyor/review-status-tag.mjs#deriveReviewStatus`). A job has no listing row, so
 * it writes a JOB RECORD (`<root>/.operations/review-jobs/<slug>.json`: slug, pid, startedAt, cwd) and
 * {@link listReviewJobAgents} turns every record whose pid is still alive into a row of the SAME shape
 * (`name`, `state: 'working'`, `pid`, `startedAt`, `cwd`, `kind: 'review-job'`). Those two readers merge the
 * rows in ({@link listAgentsWithReviewJobs}), so double-dispatch refusal and the `review-status:reviewing`
 * label keep working with no change to either pure core. A dead pid is pruned, never read as live. The job
 * row carries no `sessionId`, so `we:scripts/conveyor/hung-session.mjs` answers `no-signal` for it (it never
 * guesses hung without a transcript) — the job bounds ITSELF instead: the loop runs under a hard timeout
 * ({@link resolveLoopTimeoutMs}). `we:scripts/conveyor/session-reaper.mjs` reads its own listing and never
 * sees a job row, so it can never try to `claude stop` one.
 *
 * NO LANE → NEXT TICK, BOUNDED. The daemon already caps each tick's dispatches by how many lanes are acquirable
 * (`review-daemon.mjs#defaultAcquirableLaneCount`). If the job still finds none after a short bounded wait, it
 * reports `deferred-no-lane`, exits, and the PR is simply owed again on the next tick — no session was burned.
 * After {@link MAX_LANE_DEFERRALS} deferrals in a row the outcome escalates to `blocked-on-infra`, and
 * {@link dispatchReviewJob} then declines to spawn for that PR until the same 15-minute cool-off reconcile
 * already uses for `blocked-on-infra` (`reconcile-core.mjs#INFRA_RETRY_COOLOFF_MS`) has passed.
 *
 * NOTIFICATION. The completion record (`we:scripts/operations/completion-cli.mjs`'s store, #3436) is written
 * `started` then `done` exactly as the brief's steps 0/3 wrote it — same session slug, same outcome words
 * (`bounced` / `auto-cleared` / `parked` / `blocked-on-infra`) — so `markSelfReportedDone`, telemetry and every
 * `completion-cli.mjs show` reader see no difference. The label/comment on the PR is written by
 * `review-loop-cli.mjs` itself, unchanged. One telemetry trace per round (`telemetry-store.mjs#recorderFor`).
 *
 * WHY A PLAIN MODULE, NOT AN `op()` DECLARATION. The judged work already IS a declared operation (`review-pr`,
 * driven by `review-loop-cli.mjs`). This file is the harness around it — acquire, run, report, release — the
 * same standalone shape `review-dispatch.mjs` and `dispatch-abort.mjs` argue for in their headers, and the one
 * the prototype `review-dispatch-wrapper.mjs` (origin/lane/mechanical-dispatcher, #3908) used. Its
 * outcome classifier is ported from there, with #3647's fix folded in: a non-zero exit whose stdout still
 * parses as a finished review reports the review's real outcome, never a blanket `blocked-on-infra`.
 *
 * IMPURE, but every effect goes through an injected `io` so the whole arc is unit-tested with fakes.
 */

import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { writeEndedJobDiagnosis } from './review-job-end-diagnosis.mjs';
import { ESCALATION_ENV, MAX_CONSUMED_RUN_KEYS, consumedRunKeys, seatTimeoutEscalation } from './review-seat-timeout-escalation.mjs';
import { heapCapArgs } from '../lib/node-heap-cap.mjs';
import { execRead, READ_MAX_BUFFER } from '../lib/proc-read.mjs';
import { execFileSyncThrottled } from '../lib/gh-throttle.mjs';
import { laneGitHardeningEnv, laneHistoryProofEnv, scrubGitRepoEnv, scrubRiskyLaneConfig } from '../lib/lane-git-hardening.mjs';
import { readCompletePrComments } from '../conveyor/pr-comments-complete.mjs';
import { contributionPatchId, findCarriableVerdict, decideRebaseVerdictCarry, buildVerdictCarriedMarker, resolveCarryAcrossRebase, resolveCarryAcrossClearedHead, findClearedHeadCarriableVerdict, clearedHeadCarryPrecheck, mergeOnlyMove, resolveMergeOnlyCarry, mergeOnlyCarryAllowed, mergeOnlyCarryStateRefusal, isHeadBoundNote, carryBasis } from '../lib/rebase-verdict-carry.mjs';
import { readRedTeamCarry } from '../lib/red-team-carry-machine.mjs';
import { informationalProvenance } from '../lib/carried-provenance.mjs';
import { laterReviewHold, latestAcceptRecord, isLaterVerdictBody } from '../lib/accept-carry-forward.mjs';
import { isPublishableRedTeamResult, liveResultGateState, parseRedTeamComment, readRedTeamProbes, redTeamForHead, redTeamGateMarker, redTeamMarker, redTeamResultId } from '../lib/red-team-gate.mjs';
import { isTrustedMarkerAuthor } from '../lib/marker-authorship.mjs';

import { planRedTeamRecovery, trustedAcceptProof, staleNotOwedWitness, noRedTeamStateRefusal, trustedAcceptFailedSource, assertTrustedAcceptAdmission, recoveryProbe as defaultRecoveryProbe, staleRunDeadlineMs, normalizeRedTeamResult, redTeamSkipMayRestart, cardOnlyHeadMoveCandidate, cardOnlySkipSettlementCandidate, readCompletePrReviews, operatorClearanceOwesRedTeam, withoutOperatorClearedHead, clearedPassStateRefusal, clearedNewestReview, sourceCheckedPublisher, ruledRowsRefuse } from '../lib/review-red-team-on-skip.mjs';
import { failedRedTeamRetry, redTeamStatusWithoutRun, reviewOnlyRedTeamResult, ruledRedTeamRerun, releasedRuledRedTeamResult, sealedRedTeamRerunCandidate } from '../lib/red-team-run-result.mjs';
import { sealedFromStatus } from '../lib/red-team-sealed-status.mjs';
import { readRedTeamRecoveryFact, resolveWeAppId } from '../lib/red-team-check-run.mjs';
import { classifyRedTeamSkip, isRealHead, safeErrorText, settleRedTeamSkip } from '../lib/red-team-skip-outcome.mjs';
import { createRedTeamCarryIo } from '../lib/red-team-carry-io.mjs';
import { createGhProvider } from '../lib/review-label-provider.mjs';
import { RED_TEAM_STATUS_LABEL_META } from '../lib/red-team-status-label-meta.mjs';
import { publishAttention } from './needs-you-feed.mjs';
import { readRequestOwner, defaultReadOwner } from '../lib/request-owner-io.mjs';
import { OWN_REQUESTS_ONLY } from '../lib/our-account.mjs';

import { randomUUID } from 'node:crypto';
import { appendFileSync, closeSync, constants, existsSync, fstatSync, mkdirSync, mkdtempSync, openSync, readFileSync, readSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, hostname, tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { assertNotALaneCheckout, defaultListAgents, REPO_ROOT, resolveGhShimSettingsEnv } from './dispatch-lane-io.mjs';
import {
  decideJobClaim, diagnosticPath, jobLogPath, listAgentsWithReviewJobs, pidAlive, readJobRecord, removeJobRecord, reviewJobsDir, reviewJobSideDir, writeJobRecord,
} from './review-job-store.mjs';
import { assertMainNotStale, dispatchReview, expectedHeadRefusal, isReviewCodePath, planReviewDispatch } from './review-dispatch.mjs';
import { runReport } from './completion-cli.mjs';
import { writeReviewJobDone, writeReviewJobStarted } from './review-job-envelope.mjs';
import { reviewSeatLaunchEnv } from '../lib/review-seat-caps.mjs';
import { workerTierFor } from '../lib/provider-routing.mjs';
import { careLevelFromReasons } from '../lib/review-core.mjs';
import { workerWrapperEnabledFor } from './worker-wrapper-launch.mjs';
import { tryReadCompletion } from './completion-store.mjs';
import { rateAndRecordReviewJob } from '../conveyor/run-rating.mjs';
import { recorderFor, setActiveRecorder } from './telemetry-store.mjs';
import { ACTOR_ENV } from '../lib/review-independence.mjs';
import { providerQuotaHold } from '../lib/provider-quota-hold.mjs';
import { createClaudeLimitHold } from '../lib/claude-limit-hold.mjs';
import { readCodexUsageLimitHold } from '../conveyor/run-quality-record.mjs';
import { REVIEW_SEAT_PROVIDERS } from '../lib/provider-routing.mjs';
import { resolveLiveQueueBaseline } from '../readiness/heavy-admission.mjs';
import { createQueueBudget } from '../readiness/heavy-queue-projection.mjs';
import { resolveProviderCap } from './review-seat-policy.mjs';
import { INFRA_RETRY_COOLOFF_MS, markSelfReportedDone } from '../conveyor/reconcile-core.mjs';
import { writeAllSync, writeLineSync } from '../lib/write-all-sync.mjs';
import {
  createRedTeamIo, extraSeatsEnabled, recordDiscardedSeats, recordDiscardedRedTeam, redTeamEnabled, redTeamOwedFor, resolveSeatTimeoutMs, quotaHoldOrProbe, callsUsedTodayForProvider,
} from './review-extra-seats.mjs';
import {
  decideSpeculativeOutcome, formatSpeculativeRedTeamSourceLine, loadSpeculativeRedTeam, loadConcurrentSeats, READ_SINK_ENV,
} from '../lib/review-speculative-red-team.mjs';
import { decideStackDispatch, fingerprintOf, mainNetDiffText, readBottomLanded, readStackBase, readStackThread, resolveStackAwareReview, stackNetDiffText, liveStackMarkers } from '../conveyor/review-stack-base.mjs';
import { UNATTENDED_REVIEW_ACTOR } from './review-loop-cli.mjs';
import { repoKeyForSlug } from '../lib/constellation-repos.mjs';
import { isUnderTest } from '../lib/under-test.mjs';
import { reviewCareFloor } from '../lib/fix-review-floor.mjs';

const THIS_FILE = fileURLToPath(import.meta.url);

/** Card xbizuci — a blocking sleep for the job's (synchronous) waits on the speculative red team's process. */
function sleepSync(ms) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); }

/** Card xbizuci — is the speculative red team still running? Our own detached child is never reaped while this
 *  process blocks (no event loop turn), so an exited one lingers as a zombie that `kill(pid, 0)` still sees:
 *  ask `ps` for its state and read a zombie (or no row) as gone. */
function specAlive(pid) {
  if (!pidAlive(pid)) return false;
  const r = spawnSync('ps', ['-o', 'stat=', '-p', String(pid)], { encoding: 'utf8', timeout: 10_000 });
  const stat = String(r.stdout ?? '').trim();
  return r.status === 0 && stat !== '' && !stat.startsWith('Z');
}

// The job-record store, re-exported so a caller has one import for the whole review-job surface.
export * from './review-job-store.mjs';

/** `job` (default) or `session` — which dispatch path the review daemon takes. */
export const REVIEW_DISPATCH_MODE_ENV = 'WE_REVIEW_DISPATCH_MODE';

/** The lane-pool `--purpose` — the brief's own `review-loop`, so the pool's accounting is unchanged. */
export const REVIEW_LOOP_LANE_PURPOSE = 'review-loop';

/** Bounded acquire wait. Shorter than the brief's 180s on purpose: the next tick (120s later) IS the retry, and
 *  a waiting job costs a sleeping node process, not a session. */
export const REVIEW_JOB_LANE_WAIT_MS = 60_000;

/** Consecutive no-lane deferrals before the outcome escalates to `blocked-on-infra` and dispatch cools off. */
export const MAX_LANE_DEFERRALS = 5;

export const DEFERRED_NO_LANE = 'deferred-no-lane';
export const BLOCKED_ON_INFRA = 'blocked-on-infra';
const LANE_DEFERRALS_LABEL = 'lane-deferrals:';

/** Hard ceiling on one review-loop round, derived 2026-12-23: 40 min (a juror with tools, JUDGE_TOOL_TIMEOUT_MS in
 *  we:scripts/lib/judge-spawn.mjs) + 20 min (the advisory shadow that follows it, JUDGE_TIMEOUT_MS) + 15 min (the label
 *  reserve, LABEL_SWAP_DEADLINE_RESERVE_MS in we:scripts/operations/review-pr-io.mjs) = 75 min. The label cutoff then
 *  falls at 60 min, after both jurors. The former 45 min killed a review whose jurors had already answered.
 *  Never raise one of these numbers alone; the readers that call an older review stuck or abandoned follow this one. */
export const DEFAULT_LOOP_TIMEOUT_MS = 75 * 60 * 1000;
export const LOOP_TIMEOUT_ENV = 'WE_REVIEW_JOB_TIMEOUT_MS';

/** @param {object} [env] @returns {number} */
export function resolveLoopTimeoutMs(env = process.env) {
  const n = Number(env?.[LOOP_TIMEOUT_ENV]);
  return Number.isFinite(n) && n >= 60_000 ? n : DEFAULT_LOOP_TIMEOUT_MS;
}

/** The limit a review job really runs under. A record that is quiet for ABANDONED_REVIEW_AFTER_MS may be cleared as
 *  abandoned, by a process that does not see this job's environment. So a limit above that horizon is refused, with the
 *  reason in the log, and the default applies. To allow longer reviews, raise both constants.
 *  @param {number} timeoutMs @param {(line: string) => void} [log] @returns {number} */
export function boundedLoopTimeoutMs(timeoutMs, log = () => {}) {
  if (!(timeoutMs > ABANDONED_REVIEW_AFTER_MS)) return timeoutMs;
  log(`review-job: refused a review limit of ${timeoutMs}ms (${LOOP_TIMEOUT_ENV}): a review quiet for ${ABANDONED_REVIEW_AFTER_MS}ms can be cleared as abandoned; using ${DEFAULT_LOOP_TIMEOUT_MS}ms`);
  return DEFAULT_LOOP_TIMEOUT_MS;
}

/** @param {object} [env] @returns {'job'|'session'} — anything unrecognised reads as the default `job`. */
export function resolveReviewDispatchMode(env = process.env) {
  const raw = String(env?.[REVIEW_DISPATCH_MODE_ENV] ?? '').trim().toLowerCase();
  return raw === 'session' ? 'session' : 'job';
}

// ── PURE CLASSIFIERS ───────────────────────────────────────────────────────────────────────────────────────────

/**
 * PURE — `review-loop-cli.mjs --json`'s payload → the brief's own outcome words (ported from the prototype
 * `review-dispatch-wrapper.mjs#classifyReviewLoopOutcome`):
 *   queued accept (`accept-needs-human`) → `parked`; `preventionFiled` → `auto-cleared`;
 *   `stopped: complete|effect-in-flight` → `auto-cleared` on an `accept` verdict, else `bounced`;
 *   `stopped: confirm` → `parked` (a `review:human` park); anything else → `blocked-on-infra`.
 */
export function classifyReviewLoopOutcome(parsed) {
  const runId = typeof parsed?.runId === 'string' ? parsed.runId : null;
  const verdict = typeof parsed?.verdict?.verdict === 'string' ? parsed.verdict.verdict : null;
  const loopOutcome = typeof parsed?.verdict?.loop?.outcome === 'string' ? parsed.verdict.loop.outcome : null;
  const base = { verdict, loopOutcome, runId };
  if (parsed?.stopped === 'juror-timeout') {
    const { lens, provider, model, head, timeoutMs, wallMs } = parsed;
    return { outcome: BLOCKED_ON_INFRA, ...base, reason: 'juror-timeout', lens, provider, model, head, timeoutMs, wallMs };
  }
  // The required seat's provider refused or is on hold: not a result and not a failure.
  if (parsed?.stopped === 'waiting-provider') {
    const { retryAt = null, provider = null, reason = null } = parsed;
    return { outcome: 'waiting-provider', ...base, retryAt, provider, reason };
  }
  if (parsed?.queued === 'accept-needs-human') return { outcome: 'parked', ...base };
  if (Array.isArray(parsed?.preventionFiled)) return { outcome: 'auto-cleared', ...base };
  const stopped = typeof parsed?.stopped === 'string' ? parsed.stopped : null;
  if (stopped === 'complete' || stopped === 'effect-in-flight') {
    return { outcome: verdict === 'accept' ? 'auto-cleared' : 'bounced', ...base };
  }
  if (stopped === 'confirm') return { outcome: 'parked', ...base };
  return { outcome: BLOCKED_ON_INFRA, ...base };
}

/**
 * PURE — the completion label for a loop that PRINTED a payload: null on a clean exit, else `exit N`, plus the
 * payload's own `stopped` word and `error` text when it carries them (so a refusal is recorded verbatim).
 * @returns {string|null}
 */
export function loopFailureLabel(parsed, status) {
  const err = typeof parsed?.error === 'string' ? parsed.error.trim() : '';
  const stopped = typeof parsed?.stopped === 'string' ? parsed.stopped : '';
  if (status === 0 && !err) return null;
  return `exit ${status}${err && stopped ? ` (${stopped})` : ''}${err ? `: ${err}` : ''}`.slice(0, 500);
}

/**
 * PURE — pull the JSON payload out of the loop's stdout. `--json` prints ONE pretty-printed object, but a
 * stray leading line must not lose a finished review (#3647's lesson), so fall back to the first line that
 * opens an object and parse from there.
 * @returns {object|null}
 */
export function parseReviewLoopStdout(stdout) {
  const text = String(stdout ?? '').trim();
  if (!text) return null;
  try { return JSON.parse(text); } catch { /* fall through */ }
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    if (!lines[i].startsWith('{')) continue;
    try { return JSON.parse(lines.slice(i).join('\n')); } catch { /* keep looking */ }
  }
  return null;
}

/**
 * PURE — the crash label when the loop's stdout held no parseable JSON at all (card x5s8b47's second, narrower
 * defect, distinct from its quota-hold fix). `review-loop-cli.mjs`'s own top-level `.catch` DELIBERATELY writes
 * `error: <real message>` to STDOUT (fd 1, not stderr — see its `IS_CLI` block) specifically so a crash still
 * says something a caller can read. That was being thrown away: the caller preferred `loop.stderr` whenever it
 * was non-empty (`loop.stderr || loop.stdout`), and stderr routinely carries content that has nothing to do
 * with the crash — confirmed LIVE (2026-09-28, this very lane's own `lane-pool.mjs acquire` run): a bare Node
 * `[DEP0040] DeprecationWarning: The \`punycode\` module is deprecated` line, emitted lazily during process
 * teardown by some dependency, landing on stderr well after (and unrelated to) whatever actually failed. That
 * is exactly what the card measured: "only a stray Node deprecation-warning line survives... as if it were the
 * explanation."
 *
 * Prefers stdout's OWN deliberate `error: ` line when present; falls back to the previous stderr-then-stdout
 * order otherwise, so a crash that happens BEFORE that catch handler even runs (an import-time throw, a raw
 * segfault, a kill) is no worse off than before this fix.
 * @param {{stdout?: string, stderr?: string}} loop
 * @returns {string}
 */
export function crashLabelFromLoop({ stdout, stderr } = {}) {
  const errorLines = String(stdout ?? '').split('\n').map((l) => l.trim()).filter((l) => l.startsWith('error: '));
  if (errorLines.length) return errorLines[errorLines.length - 1];
  return String(stderr || stdout || '');
}

/**
 * PURE — the outcome of THIS no-lane deferral, counting the previous ones off the prior completion record.
 * @returns {{count:number, outcome:string, label:string}}
 */
export function nextLaneDeferral(prev, max = MAX_LANE_DEFERRALS) {
  const prevCount = (prev?.outcome === DEFERRED_NO_LANE && typeof prev.label === 'string' && prev.label.startsWith(LANE_DEFERRALS_LABEL))
    ? Number(prev.label.slice(LANE_DEFERRALS_LABEL.length)) || 0
    : 0;
  const count = prevCount + 1;
  return { count, outcome: count >= max ? BLOCKED_ON_INFRA : DEFERRED_NO_LANE, label: `${LANE_DEFERRALS_LABEL}${count}` };
}

/** PURE — is this PR in the post-escalation cool-off (its last round exhausted the lane deferrals recently)? */
export function laneCooloffActive(record, nowMs, cooloffMs = INFRA_RETRY_COOLOFF_MS) {
  if (!record || record.status !== 'done' || record.outcome !== BLOCKED_ON_INFRA) return false;
  if (typeof record.label !== 'string' || !record.label.startsWith(LANE_DEFERRALS_LABEL)) return false;
  const at = Date.parse(record.updatedAt ?? '');
  return Number.isFinite(at) && nowMs - at < cooloffMs;
}

/** PURE — carry recovery mode and pre-admission evidence to the shared red-team entry. */
export function redTeamRunnerArgs({ pr, repo, lanePath, loopFile, redTeamMode, redTeamAdmission }) {
  return [
    'scripts/operations/review-extra-seats.mjs', 'red-team', `--pr=${pr}`, `--repo=${repo}`, `--lane=${lanePath}`, `--loop-json=${loopFile}`,
    ...(redTeamMode === 'resume' ? ['--resume-only'] : []),
    ...(redTeamMode === undefined ? [] : [`--red-team-mode=${redTeamMode}`]),
    ...(redTeamAdmission === undefined ? [] : [`--red-team-admission=${typeof redTeamAdmission === 'string' ? redTeamAdmission : JSON.stringify(redTeamAdmission)}`]),
  ];
}

// ── THE ARC ────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * The factory's default reader: execRead text for every read, except an explicit raw-bytes read (`encoding: null`,
 * the numbering proof's shape) which gets the undecoded Buffer the planner's reader returns. execRead alone decodes
 * it to text, so the job refused every renumber the planner had proven and the moved skip never settled.
 */
export function execReadRaw(file, args, options = {}) {
  if (options.encoding !== null) return execRead(file, args, options);
  return execFileSyncThrottled(file, args, { ...options, maxBuffer: options.maxBuffer ?? READ_MAX_BUFFER });
}

/** Ignore one derived label only when this run is its sole current source. Never mutate evidence. */
export function withoutOwnReviewingLabel(labels, own) {
  if (own !== true || !Array.isArray(labels)) return labels;
  const index = labels.findIndex(label => (typeof label === 'string' ? label : label?.name) === 'review-status:reviewing');
  return index < 0 ? labels : [...labels.slice(0, index), ...labels.slice(index + 1)];
}

/** The tag pass's merged population, read uncached. Empty stdout is failed evidence, never an empty population. */
export function createReviewOwnershipReader({ exec = execFileSync, env = process.env, listJobs, listWrapped } = {}) {
  const nonEmptyExec = (file, args, options) => {
    const stdout = exec(file, args, options);
    if (stdout == null || !String(stdout).trim()) throw Error('reviewing-label ownership listing empty; inspect agents before retrying');
    return stdout;
  };
  return () => listAgentsWithReviewJobs({ readOnly: true,
    listAgents: () => defaultListAgents({ fresh: true, exec: nonEmptyExec, env }),
    ...(listJobs ? { listJobs } : {}), ...(listWrapped ? { listWrapped } : {}),
  });
}

/** The live clearance still owes its pass; this job's own reviewing label is not a hold. */
function operatorClearanceStands({ witness, live, pr, head, ownsLabel, read }) {
  if (live?.headSha !== head) return false;
  const loopPayload = clearedNewestReview(witness, head);
  // The review that will be run has to be the one proven here, verdict and findings both.
  const identity = review => JSON.stringify([review?.verdict, review?.findings]);
  if (identity(loopPayload) !== identity(read)) return false;
  const stands = labels => operatorClearanceOwesRedTeam({ loopPayload, comments: live.comments, reviews: live.reviews, labels, pr, head });
  // Ask who owns the reviewing label only when that label is all that stands between the clearance and its pass.
  return stands(live.labels) || stands(withoutOwnReviewingLabel(live.labels, true)) && ownsLabel() === true;
}

function soleReviewingLabelOwner({ slug, pr, repo }, io) {
  const refuse = reason => {
    io.log?.(`reviewing-label ownership refused: ${reason}; keeping hold; inspect live review owners before retrying`);
    return false;
  };
  try {
    const record = io.readJobRecord(slug);
    if (record?.slug !== slug || record.pid !== process.pid || Number(record.pr) !== pr || record.repo !== repo)
      return refuse('record-mismatch');
    if (io.pidAlive(record.pid) !== true) return refuse('pid-not-live');
    const rows = io.readOwnershipRows();
    // Test the marker before any filter/spread can discard its non-enumerable evidence.
    if (!Array.isArray(rows) || Object.hasOwn(rows, 'incomplete')) return refuse('listing-incomplete');
    if (rows.some(row => {
      if (!row || typeof row !== 'object' || Array.isArray(row)) return true;
      // Without either identity, a possible label source would silently evade the competitor check.
      const named = typeof row.name === 'string' && row.name.trim().length > 0;
      const numbered = (typeof row.pr === 'number' || typeof row.pr === 'string')
        && Number.isSafeInteger(Number(row.pr)) && Number(row.pr) > 0;
      return !named && !numbered;
    })) return refuse('listing-malformed');
    const own = rows.filter(row => row.kind === 'review-job' && row.name === slug && row.pid === process.pid
      && Number(row.pr) === pr && row.repo === repo);
    if (own.length !== 1) return refuse('own-row-not-unique');
    if (rows.some(row => row !== own[0] && row.state !== 'done' && row.state !== 'stopped'
      && (row.name === slug || row.pr != null && Number(row.pr) === pr))) return refuse('competing-row');
    return true;
  } catch { return refuse('ownership-unreadable'); }
}

/** An `owner/name` GitHub slug. A `.` or `..` segment is no GitHub name and would walk a `gh api repos/<slug>` path. */
const isGithubSlug = slug => /^[\w.-]+\/[\w.-]+$/.test(slug ?? '') && !slug.split('/').some(part => /^\.+$/.test(part));

/** Fetch outside the lane's config boundary, then hand only verified objects to the lane. */
function fetchPinnedPrHead({ lanePath, repo, pr, head, headChangedError, env, exec, readConfig, spawnPack, log, repoIds }) {
  if (!isGithubSlug(repo)) throw Error('invalid review repository; inspect repo argument before retrying');
  const options = { cwd: lanePath, env, timeout: 180_000, maxBuffer: 1024 * 1024 };
  const configDir = mkdtempSync(join(tmpdir(), 'review-git-config-'));
  try {
    const emptyConfig = join(configDir, 'empty');
    writeFileSync(emptyConfig, '', { mode: 0o600 });
    // One environment for every lane Git call: no inherited config sources or indexed overrides.
    const gitOptions = { ...options, env: laneGitHardeningEnv({ ...scrubGitRepoEnv(env),
      GIT_CONFIG_GLOBAL: emptyConfig, GIT_CONFIG_SYSTEM: emptyConfig, GIT_CONFIG_NOSYSTEM: '1' }) };
    // Object checking pins do not override per-message severities or skip lists.
    // Check before scrubbing can remove include directives and hide prohibited settings.
    const fsckConfig = readConfig('git', ['config', '--includes', '--name-only', '--get-regexp',
      '^(fetch|transfer|receive)\\.fsck\\.|^fsck\\.'], {
      cwd: lanePath, env: gitOptions.env, encoding: 'utf8', timeout: 30_000, maxBuffer: 1024 * 1024,
    });
    if (fsckConfig.error || fsckConfig.signal || fsckConfig.status !== 1
      || fsckConfig.stdout !== '' || fsckConfig.stderr !== '') {
      throw Error('review lane config scrub failed; inspect and repair lane configuration before retrying');
    }
    const { kept } = scrubRiskyLaneConfig(lanePath, { log, run: (args, opts) => exec('git', args,
      { ...gitOptions, ...opts }) });
    // Only these exact origin keys are intentionally retained by the scrubber. Everything else
    // reports a failed read/removal, including failures that leave transport URL rewrites active.
    if (kept.some(key => !/^remote\.origin\.(?:url|pushurl|proxy|receivepack|uploadpack|vcs)$/i.test(key))) {
      throw Error('review lane config scrub failed; inspect and repair lane configuration before retrying');
    }
    const origin = exec('git', ['remote', 'get-url', 'origin'], gitOptions).trim();
    // Only GitHub's own ports name github.com: 22 for ssh, 443 for https, 22 or 443 for ssh.github.com (as
    // drain-api-reads' origin parser does). The origin is identity evidence only: the fetch below uses a fixed URL.
    // An https login part is RFC 3986 userinfo characters only: `#`, `?`, `\` or whitespace would end the real host
    // before `@github.com` (`https://evil.example#@github.com/o/r` is evil.example).
    const originRepo = /^(?:git@github\.com:|ssh:\/\/git@github\.com(?::22)?\/|ssh:\/\/git@ssh\.github\.com(?::22|:443)?\/|https:\/\/(?:[\w.~%!$&'()*+,;=:-]+@)?github\.com(?::443)?\/)([^/]+\/[^/]+?)(?:\.git)?\/?$/i.exec(origin)?.[1];
    const identityError = 'review lane origin repository mismatch or unreadable; inspect lane before retrying';
    if (!isGithubSlug(originRepo)) throw Error(identityError);
    if (originRepo.toLowerCase() !== repo.toLowerCase()) {
      const resolveId = slug => {
        const key = slug.toLowerCase();
        if (repoIds.has(key)) return repoIds.get(key);
        const output = exec('gh', ['api', `repos/${slug}`, '--jq', '.id'], gitOptions).trim();
        const id = Number(output);
        if (!/^\d+$/.test(output) || !Number.isSafeInteger(id) || id <= 0) throw Error(identityError);
        repoIds.set(key, id);
        return id;
      };
      try {
        const originId = resolveId(originRepo), expectedId = resolveId(repo);
        if (originId !== expectedId) throw Error(identityError);
      } catch { throw Error(identityError); }
    }
    const iso = join(configDir, 'iso.git');
    // An empty template and no inherited template dir: a hostile template must never seed iso.git/config.
    const { GIT_TEMPLATE_DIR: _template, ...isolatedEnv } = gitOptions.env;
    exec('git', ['init', '--bare', '--quiet', '--template=', iso], { ...gitOptions, env: isolatedEnv, cwd: configDir });
    const isoOptions = { ...gitOptions, env: isolatedEnv, cwd: iso };
    const pins = ['-c', 'protocol.allow=never', '-c', 'protocol.ssh.allow=always', '-c', 'protocol.ext.allow=never', '-c', 'submodule.recurse=false', '-c', 'gc.auto=0',
      '-c', 'maintenance.auto=false', '-c', 'fetch.fsckObjects=true', '-c', 'transfer.fsckObjects=true',
      '-c', 'core.sshCommand=ssh', '-c', 'ssh.variant=ssh'];
    // No network command sees the lane as cwd or git-dir. Its config cannot redirect this URL.
    exec('git', [...pins, 'fetch', '--no-recurse-submodules', '--no-auto-gc', '--no-auto-maintenance', '--upload-pack=git-upload-pack',
      '--no-tags', `git@github.com:${repo}.git`, `refs/pull/${pr}/head`], isoOptions);
    const fetched = exec('git', ['rev-parse', 'FETCH_HEAD^{commit}'], isoOptions).trim();
    if (!/^[a-f0-9]{40}$/i.test(fetched)) throw Error('pinned review commit unavailable');
    if (fetched !== head) throw Error(headChangedError);
    const packOptions = { ...isoOptions, encoding: null, maxBuffer: 1024 ** 3 };
    const checkedSpawn = (args, options) => {
      const result = spawnPack('git', args, options);
      if (result.error || result.signal || result.status !== 0 || !Buffer.isBuffer(result.stdout)) {
        throw Error('pinned review commit unavailable; object handoff failed; inspect lane and retry shared setup', { cause: result.error });
      }
      return result.stdout;
    };
    const pack = checkedSpawn([...pins, 'pack-objects', '--revs', '--stdout'], {
      ...packOptions, input: `${fetched}\n`,
    });
    checkedSpawn([...pins, 'index-pack', '--stdin', '--strict'], {
      ...packOptions, cwd: lanePath, input: pack,
    });
    // A lane loose object can shadow the genuine object just imported in the pack.
    // Compare against the independently fetched commit, including its exact bytes.
    try {
      const tree = exec('git', ['rev-parse', `${fetched}^{tree}`], isoOptions).trim();
      const laneTree = exec('git', ['rev-parse', `${fetched}^{tree}`], gitOptions).trim();
      const commit = checkedSpawn([...pins, 'cat-file', 'commit', fetched], packOptions);
      const laneCommit = checkedSpawn([...pins, 'cat-file', 'commit', fetched], { ...packOptions, cwd: lanePath });
      if (!/^[a-f0-9]{40}$/i.test(tree) || tree !== laneTree || !commit.equals(laneCommit)) {
        throw Error('commit content mismatch');
      }
    } catch (cause) {
      throw Error('pinned review commit unavailable; inspect lane and retry shared setup', { cause });
    }
    return fetched;
  } finally { rmSync(configDir, { recursive: true, force: true }); }
}

/** The real effects, each one command. `root` is the checkout the arc runs from (the daemon's clone). */
export function createReviewJobIo({ root = REPO_ROOT, env = process.env, dir = reviewJobsDir(env, root), readFile = readFileSync, exec = execReadRaw, spawnNode = spawnSync, readConfig = spawnSync, spawnPack = spawnSync, readStatus = readRedTeamStatus, writeStatus = recordRedTeamStatus, readEvidence = readDrainRedTeamEvidence,
  readComments: injectedReadComments, redTeamResultVisible, readRuledEvidence: injectedRuledEvidence, readStandingRuling = standingRulingScope,
  readSeatRecords = () => createRedTeamIo({ root, env }).readRecords({ strict: true }),
  readWitness = key => readRecoveryWitness({ ...key, env, readScorecards: readSeatRecords }), recoveryProbe = defaultRecoveryProbe(),
  readCarry = key => readRedTeamCarry({ ...key, env }),
  queueBaseline = () => resolveLiveQueueBaseline({ checkoutRoot: root, env }),
  now = Date.now,
  isAlive = pidAlive, readOwnershipRows = createReviewOwnershipReader({ exec, env }),
  seatAvailable = provider => createRedTeamIo({ root, env }).cliAvailable(provider), spawnSpeculative = spawn,
  log = line => writeLineSync(2, `[${new Date().toISOString()}] ${line}`),
} = {}) {
  // Keep rollback authority in this process; the runner's admission file is untrusted.
  const recoveryAdmissions = new Map();
  // Every helper file of a running review lives here; its record and logs stay in `dir`.
  const sideDir = reviewJobSideDir(dir);
  const repoIds = new Map();
  const ownershipIo = { readJobRecord: slug => readJobRecord(slug, dir), pidAlive: isAlive, readOwnershipRows, log };
  const restoreAdmission = ({ repo, pr, head }) => {
    const path = join(redTeamStatusDir(env), `${encodeURIComponent(repo)}-${Number(pr)}-${head}.json`);
    const admission = recoveryAdmissions.get(path);
    if (admission) restoreRecoveryWriter({ repo, pr, head, env }, admission.witness, admission.admissionId);
  };
  const node = (args, { actorId, timeoutMs, extraEnv = null } = {}) => spawnNode(process.execPath, [...heapCapArgs(basename(args[0], '.mjs')), ...args], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    env: { ...env, ...(actorId ? { [ACTOR_ENV]: actorId } : {}), ...(extraEnv ?? {}) },
    ...(timeoutMs ? { timeout: timeoutMs, killSignal: 'SIGKILL' } : {}),
  });
  const readComments = injectedReadComments ?? (({ repo, pr }) => readCompletePrComments(Number(pr), {
    repo, exec: (file, args, options) => exec(file, args, { ...options, cwd: root, env }),
  }));
  const readRuledEvidence = injectedRuledEvidence ?? (({ repo, pr, head }) => {
    const live = JSON.parse(exec('gh', ['pr', 'view', String(pr), `--repo=${repo}`, '--json', 'headRefOid,labels'],
      { cwd: root, env, encoding: 'utf8', timeout: 60_000, maxBuffer: 1024 * 1024, throttle: { noMemo: true } }));
    if (!Array.isArray(live.labels)) throw Error('ruled rerun labels unreadable; inspect live PR');
    const app = resolveWeAppId({ env });
    if (!app.ok) throw Error(app.reason);
    return { head: live.headRefOid, comments: readComments({ repo, pr }),
      checkFact: readRedTeamRecoveryFact({ repo, pr, headSha: head, appId: app.appId, env,
        gh: (args, opts) => exec('gh', args, { ...opts, cwd: root, env, throttle: { noMemo: true } }) }) };
  });
  const provider = createGhProvider({ exec: (args, options) => exec('gh', args,
    { ...options, cwd: root, env, timeout: 60_000 }) });
  const postComment = ({ repo, pr, body }) => exec('gh', [
    'pr', 'comment', String(pr), `--repo=${repo}`, '--body-file', '-',
  ], { input: body, cwd: root, env, timeout: 60_000, maxBuffer: 1024 * 1024 });
  const readRedTeamAcceptEvidence = ({ pr, repo }) => {
    const freshGh = (args, options = {}) => exec('gh', args, { ...options, cwd: root, env,
      encoding: 'utf8', throttle: { noMemo: true } });
    const view = JSON.parse(freshGh(['pr', 'view', String(pr), `--repo=${repo}`, '--json', 'headRefOid,labels'],
      { timeout: 60_000, maxBuffer: 1024 * 1024 }));
    const comments = readCompletePrComments(pr, { repo, gh: args => JSON.parse(freshGh(args,
      { timeout: 60_000, maxBuffer: 1024 * 1024 })) });
    const reviews = readCompletePrReviews({ repo, pr, env, exec: freshGh });
    return { headSha: view.headRefOid, labels: view.labels, comments, reviews };
  };
  return {
    ...ownershipIo,
    recoveryProbe,
    restoreRedTeamAdmission: restoreAdmission,
    redTeamResultVisible: redTeamResultVisible ?? (isUnderTest(env) || isUnderTest(process.env) ? () => false :
      ({ repo, pr, head }) => Boolean(redTeamForHead(readComments({ repo, pr }), pr, head))),
    // Factory IO must honor the same hermetic default as dispatchReviewJob, even with env: {}.
    readPrThread: isUnderTest(env) || isUnderTest() ? () => [] : readComments,
    settleRedTeamSkip: input => settleRedTeamSkip({ ...input, io: {
      env,
      log: line => process.stderr.write(`${line}\n`),
      readComments,
      postComment,
      ...(input.carry ? { carry: createRedTeamCarryIo({ env, readStatus, writeStatus, readEvidence,
        readLive: ({ repo, pr }) => provider.readPrState(repo, pr), readComments,
        readReviews: ({ repo, pr }) => readCompletePrReviews({ repo, pr, env,
          exec: (args, options) => exec('gh', args, { ...options, cwd: root, env }) }),
        lanePath: input.carry.lanePath,
        skipPolicy: () => readRedTeamProbes({ env, log: line => process.stderr.write(`${line}\n`) }).value.skipCardOnly,
        proveMove: move => proveCardOnlyHeadMove({ ...move,
          exec: (file, args, options) => exec(file, args, { ...options, env: laneHistoryProofEnv(env) }) }),
        applyLabel: ({ repo, pr }) => {
          provider.ensureLabel(repo, 'red-team:clear', RED_TEAM_STATUS_LABEL_META['red-team:clear']);
          provider.setLabels(repo, pr, { add: 'red-team:clear', remove: ['red-team:pending'] });
        }, postResult: postComment,
      }) } : {}),
      publishNeedsYou: isUnderTest(env) || isUnderTest(process.env) ? () => {} : item => publishAttention(item),
    } }),
    clearRedTeamQueued: restoreAdmission,
    readRequestOwner: ({ pr, repo }) => readRequestOwner({ pr, repo,
      exec: (file, args, options) => exec(file, args, { ...options, cwd: root, env }) }),
    planRedTeamMode: ({ pr, repo, head }) => {
      const key = { pr, repo, head, env }, w = readWitness(key);
      const live = sealedRedTeamRerunCandidate(w.rawWriter?.parsed, head) ? readRuledEvidence(key) : {};
      if (live.comments) live.standingRuling = readStandingRuling({ repo, pr: { number: pr, headRefOid: head, comments: live.comments } });
      if (live.head !== undefined && live.head !== head) return 'skip';
      return planRedTeamRecovery(w, { now: now(), probe: recoveryProbe, deadlineMs: staleRunDeadlineMs(env), env, ...live }).mode;
    },
    redTeamStatus: ({ acceptedAt, ownLabelProof, ...input }) => {
      const head = input.loopPayload?.findings?.read?.netBasis?.rev;
      const key = { repo: input.repo, pr: input.pr, head, env };
      const path = join(redTeamStatusDir(env), `${encodeURIComponent(input.repo)}-${Number(input.pr)}-${head}.json`);
      const queued = input.status === 'queued';
      let witness, rollbackWitness, recovery, prior, admissionPrior, stored, attempted = false, priorResult = null;
      const admissionId = randomUUID();
      try {
        if (queued) {
          if (input.redTeamMode) {
            witness = readWitness(key);
            let ruledEvidence;
            if (input.ruledRerun || input.redTeamMode === 'fresh' && sealedRedTeamRerunCandidate(witness.rawWriter?.parsed, head)) {
              ruledEvidence = readRuledEvidence(key);
              ruledEvidence.standingRuling = readStandingRuling({ repo: key.repo, pr: { number: key.pr, headRefOid: head, comments: ruledEvidence.comments } });
              if (ruledEvidence?.head !== head) throw Error('ruled rerun head changed; keeping hold');
            }
            if (input.loopPayload?.trustedAcceptHead != null && !redTeamOwedFor(input.loopPayload)) throw Error('newest review does not owe a pass');
            recovery = planRedTeamRecovery(witness, { now: now(), probe: recoveryProbe, deadlineMs: staleRunDeadlineMs(env), env,
              trustedAcceptHead: input.loopPayload?.trustedAcceptHead, operatorClearedHead: input.loopPayload?.operatorClearedHead,
              acceptedAt, ...ruledEvidence });
            if (input.ruledRerun && recovery.ruledRerun !== input.ruledRerun) throw Error('ruled rerun release withdrawn or result changed');
            if (recovery.abandon) log(`red-team run dead (infra): pid=${witness.rawWriter.parsed.pid} head=${head} reason=${recovery.deathReason}; requeued once`);
            if (recovery.mode === 'skip' || recovery.abandon || recovery.mode !== input.redTeamMode
              || JSON.stringify(recovery.payload?.findings?.read) !== JSON.stringify(input.loopPayload?.findings?.read)) throw Error(recovery.why ?? 'recovery evidence changed; retry next tick');
          }
          prior = witness ? witness.rawWriter.parsed : readStatus(key);
          rollbackWitness = witness ?? { rawWriter: { parsed: prior ?? null }, markers: { retry: existsSync(`${path}.retry-1`) } };
          if (!recovery && ['queued', 'running'].includes(prior?.status)) {
            // A normal review may adopt its own speculative child; another live/unknown writer keeps the head.
            const ownSpeculation = Number.isInteger(input.speculativePid) && input.speculativePid > 0
              && prior.pid === input.speculativePid && prior.host === hostname() && prior.pidNamespace === pidNamespace();
            if (!ownSpeculation) {
              if (!Number.isInteger(prior.pid) || prior.pid <= 0) throw Error('red-team writer is live or unknown');
              const evidence = readEvidence(key);
              if (evidence?.inFlight !== false || ![undefined, false].includes(evidence.queued)) throw Error('red-team writer is live or unknown');
            }
          }
          // Carry the daemon's confirmed-dead queued/resumable normalization into
          // the guard before replacing that evidence with our own queued writer.
          admissionPrior = recovery ? recovery.executionPrior : prior;
          // A healed policy skip has no model result to resume. Let the fresh seat
          // apply today's policy; its independent comment and scorecard guards remain active.
          // readRedTeamStatus binds status.head to this job's head; the predicate
          // separately requires the stored read's netBasis.rev to equal status.head.
          // A null result is eligible only when normalized from the original queued
          // writer above. An ordinary finished/null prior must reach the guard intact.
          const retry = recovery ? recovery.retry : input.redTeamMode === 'fresh' && failedRedTeamRetry(admissionPrior, readEvidence(key));
          if (input.redTeamMode === 'fresh'
            && (admissionPrior?.retryCount === undefined || admissionPrior.retryCount === 0)
            && !retry
            && (redTeamSkipMayRestart(admissionPrior)
            || redTeamStatusWithoutRun(admissionPrior, { originalStatus: prior }))) admissionPrior = null;
          if (['ran', 'resumed'].includes(normalizeRedTeamResult(admissionPrior?.result).priorResult)) priorResult = admissionPrior.result;
          input = { ...input, result: priorResult, admissionId, ...(retry ? { retryCount: 1 } : {}) };
        }
        attempted = true;
        writeStatus(input, { env, ...(witness ? { expectedSha256: witness.rawWriter.sha256 } : {}),
          ...(queued && recovery?.ruledResult ? { admissionGuard: () => {
            const live = readRuledEvidence(key), fresh = readWitness(key);
            const standingRuling = readStandingRuling({ repo: key.repo, pr: { number: key.pr, headRefOid: head, comments: live.comments } });
            const status = fresh.rawWriter?.parsed;
            const ruled = releasedRuledRedTeamResult({ ...live, repo: key.repo, standingRuling, env, pr: key.pr, head, sealed: sealedFromStatus(status, head) });
            if (live?.head !== head || fresh.markers?.retry !== false
              || ruledRowsRefuse(status, fresh)
              || !ruledRedTeamRerun({ ...live, repo: key.repo, standingRuling, env, pr: key.pr, head, status })
              || ruled?.id !== recovery.ruledResult.id || ruled?.at !== recovery.ruledResult.at)
              throw Error('ruled rerun release withdrawn or result changed');
          } } : {}),
          ...(queued && input.redTeamMode === 'fresh' && isRealHead(input.loopPayload?.trustedAcceptHead)
            ? { admissionGuard: () => {
              // Re-prove live acceptance inside the same claim as the stale-writer
              // CAS. A hold arriving during fetch/admission cannot admit this pass.
              if (staleNotOwedWitness(witness, { head, acceptedAt, now: now(), probe: recoveryProbe }) || ownLabelProof) {
                const live = readRedTeamAcceptEvidence(key);
                const own = soleReviewingLabelOwner({ slug: planReviewDispatch(key).sessionSlug, pr: key.pr, repo: key.repo }, ownershipIo);
                const proof = live?.headSha === head && trustedAcceptProof({ ...live, head, loopPayload: witness.newest,
                  labels: withoutOwnReviewingLabel(live.labels, own) });
                if (ownLabelProof && own !== true || !proof || proof.acceptedAt !== acceptedAt) throw Error('trusted-accept evidence changed; keeping hold');
              }
              assertTrustedAcceptAdmission(readWitness(key), witness, { acceptedAt, now: now(), probe: recoveryProbe });
            } } : {}),
          ...(queued && isRealHead(input.loopPayload?.operatorClearedHead) ? { admissionGuard: () => {
            // Same claim as the writer CAS: a withdrawal, hold or new state arriving during fetch admits nothing.
            const live = readRedTeamAcceptEvidence(key), fresh = readWitness(key);
            // The stored evidence must still be the captured one: a newer review, even unposted, admits nothing.
            if (!operatorClearanceStands({ witness, live, pr: key.pr, head, read: input.loopPayload,
              ownsLabel: () => soleReviewingLabelOwner({ slug: planReviewDispatch(key).sessionSlug, pr: key.pr, repo: key.repo }, ownershipIo) })
              || clearedPassStateRefusal(fresh, head) !== null || typeof witness?.evidenceSha256 !== 'string'
              || fresh.evidenceSha256 !== witness.evidenceSha256 || fresh.rawWriter.sha256 !== witness.rawWriter.sha256) {
              throw Error('operator-clearance evidence changed; keeping hold');
            }
          } } : {}) });
        if (queued) {
          stored = witness ? readWitness(key).rawWriter.parsed : readStatus(key);
          if (stored?.status !== 'queued' || stored.pid !== process.pid
            || stored.admissionId !== admissionId
            || JSON.stringify(stored.result) !== JSON.stringify(priorResult)
            || (input.retryCount === 1 && stored.retryCount !== 1)) throw Error('queued red-team status readback mismatch');
          recoveryAdmissions.set(path, { witness: rollbackWitness, admissionId });
        }
      } catch (e) {
        if (queued) {
          if (rollbackWitness && attempted) {
            try { restoreRecoveryWriter(key, rollbackWitness, admissionId); }
            catch (rollback) { process.stderr.write(`review-job: queued status rollback failed: ${rollback.message}\n`); }
          }
          throw Error(`queued red-team status could not be persisted: ${tail(e.message, 300)}; inspect stored evidence before retrying`);
        }
        process.stderr.write(`review-job: red-team status write failed: ${e.message}\n`);
        return;
      }
      try {
        syncRedTeamStatusLabels({ repo: input.repo, pr: input.pr, head,
          evidence: readEvidence(key), env, gh: settleGhFor(env), log: line => process.stderr.write(`${line}\n`) });
      } catch (e) { process.stderr.write(`review-job: red-team status label sync failed: ${e.message}\n`); }
      return { priorResult, ...(queued && input.redTeamMode ? { redTeamAdmission: { schema: 1, pid: process.pid, queued: stored,
        ...(input.retryCount === 1 ? { retrySpent: true } : {}),
        ...(recovery?.ruledResult ? { ruledResult: recovery.ruledResult } : {}),
        prior: admissionPrior == null ? null : { repo: admissionPrior.repo, pr: admissionPrior.pr, head: admissionPrior.head,
          status: admissionPrior.status, result: admissionPrior.result,
          ...(recovery?.ruledResult ? { sealedBreaks: admissionPrior.sealedBreaks, sealedPosted: admissionPrior.sealedPosted } : {}),
          ...(admissionPrior.retryCount !== undefined ? { retryCount: admissionPrior.retryCount } : {}) } } } : {}) };
    },
    root,
    fetchRedTeamHead: ({ lanePath, repo, pr, head }) => {
      if (!/^[a-f0-9]{40}$/i.test(head ?? '')) throw Error('missing pinned red-team head');
      const fetched = fetchPinnedPrHead({ lanePath, repo, pr, head, headChangedError: 'red-team head changed during fetch', env, exec, readConfig, spawnPack, log, repoIds });
      if (fetched !== head) throw Error('red-team head changed during fetch');
      return { head };
    },
    prepareLane: ({ pr, repo, lanePath }) => {
      if (!isGithubSlug(repo)) throw Error('invalid review repository; inspect repo argument before retrying');
      const options = { cwd: lanePath, env, timeout: 180_000, maxBuffer: 1024 * 1024 };
      const { headRefOid: head } = JSON.parse(exec('gh', ['pr', 'view', String(pr), `--repo=${repo}`, '--json', 'headRefOid'], options));
      if (!/^[a-f0-9]{40}$/i.test(head ?? '')) throw Error('review head missing; inspect PR evidence before retrying');
      const fetched = fetchPinnedPrHead({ lanePath, repo, pr, head, headChangedError: 'review head changed during fetch; retry shared setup on the live head', env, exec, readConfig, spawnPack, log, repoIds });
      if (fetched !== head) throw Error('review head changed during fetch; retry shared setup on the live head');
      return { head };
    },
    readRedTeamOnlyPayload: ({ pr, repo, head }) => {
      const w = readWitness({ pr, repo, head });
      if (w?.ok === false) throw Error(`red-team evidence ${w.reason}; hold and inspect run evidence`);
      if (w?.carryEvidence?.ok === false) throw Error(`red-team evidence ${w.carryEvidence.reason}; hold and inspect run evidence`);
      const legacy = w.carryEvidence;
      return { ...(legacy && (legacy.carryConflict || cardOnlyHeadMoveCandidate(legacy, head) || cardOnlySkipSettlementCandidate(legacy, head)) ? legacy : {}),
        head, ...(w.newest ? { loopPayload: w.newest } : {}) };
    },
    redTeamSkipCardOnlySetting: () => readRedTeamProbes({ env, log: line => process.stderr.write(`${line}\n`) }).value.skipCardOnly,
    // Prove in the review lane: prepareLane fetched and pinned the PR head there; the daemon's own clone may lack it.
    proveCardOnlyHeadMove: ({ lanePath, ...move } = {}) => (typeof lanePath === 'string' && lanePath
      ? proveCardOnlyHeadMove({ ...move, cwd: lanePath,
        exec: (file, args, options) => exec(file, args, { ...options, env: laneHistoryProofEnv(env) }) })
      : { ok: false }),
    // The carry's own resolver is its only source (logged with that source); no timing setting governs it.
    carryAcrossRebaseSetting: () => resolveCarryAcrossRebase({ env, readFile }),
    mergeOnlyCarrySetting: () => resolveMergeOnlyCarry({ env, readFile }),
    mergeOnlyMove: move => mergeOnlyMove({ ...move, exec: (file, args, options) => {
      const targetCwd = planReviewDispatch({ pr: 1, repo: move.repo, home: env.HOME }).laneRepo;
      return exec(file, args, { ...options, cwd: targetCwd, env });
    } }),
    carryAcrossClearedHeadSetting: () => resolveCarryAcrossClearedHead({ env, readFile }),
    readSourceRedTeamStatus: ({ repo, pr, head }) => readStatus({ repo, pr, head, env }),
    readSourceRedTeamWitness: ({ repo, pr, head }) => readWitness({ repo, pr, head, env }),
    readMergeOnlyCarryState: ({ repo, pr, head }) => {
      const key = { repo, pr, head, env };
      return { witness: readWitness(key), evidence: readEvidence(key), status: readStatus(key), journal: readCarry(key) };
    },
    readRedTeamAcceptEvidence,
    readCarryReviews: ({ repo, pr }) => readCompletePrReviews({ repo, pr, env, exec: (args, options) => exec('gh', args, { ...options, cwd: root, env }) }),
    carryHumanClearance: ({ pr, repo }) => {
      const cwd = planReviewDispatch({ pr: 1, repo }).laneRepo;
      // Parse/exec failures propagate to the arc's normal-review fallback.
      return JSON.parse(exec(process.execPath, [join(root, 'scripts', 'conveyor', 'human-clearance-carry-cli.mjs'),
        '--pr', String(pr), '--repo', repo],
      { cwd, env: laneGitHardeningEnv(env), encoding: 'utf8', timeout: 300_000, maxBuffer: READ_MAX_BUFFER }));
    },
    readCarryEvidence: ({ pr, repo }) => {
      const view = JSON.parse(exec('gh', ['pr', 'view', String(pr), `--repo=${repo}`, '--json', 'headRefOid,labels'], { cwd: root, env }));
      const comments = readCompletePrComments(pr, { repo, exec: (f, a, o) => exec(f, a, { ...o, cwd: root, env }) });
      // Read after the comments: an edit between the two reads drops the id, so it refuses rather than passes.
      const unedited = readUneditedCommentIds({ repo, number: pr }, { gh: args => exec('gh', args, { cwd: root, env }) });
      return { headSha: view.headRefOid, comments, labels: view.labels, unedited };
    },
    contributionPatchId: ({ sha, repo }) => contributionPatchId({ sha,
      exec: (f, a, o) => execRead(f, a, { ...o, cwd: planReviewDispatch({ pr: 1, repo }).laneRepo, env }) }),
    restampVerdict: ({ pr, repo, newHead, reason }) => {
      const r = spawnSync(process.execPath, [...heapCapArgs('review-set-label'), join(root, 'scripts', 'review-set-label.mjs'), String(pr), `--repo=${repo}`,
        '--to=restamp', '--actor=review-carry', `--new-head=${newHead}`, `--reason=${reason}`],
      { cwd: planReviewDispatch({ pr, repo }).laneRepo, env, encoding: 'utf8', timeout: 180e3 });
      return { ok: r.status === 0, reason: String(r.stderr || r.stdout || r.error || `exit ${r.status}`) };
    },
    revokeCarryRestamp: ({ pr, repo, newHead, reason, ownBody }) => {
      const isStamp = c => c.body?.startsWith('📌 review — acceptance re-stamped after a rebase (no new review)')
        && c.body.split('\n').includes(reason) && latestAcceptRecord([c])?.sha === newHead;
      const isEnvelope = c => typeof ownBody === 'string' && c.body === ownBody;
      const matches = comments => {
        if (!Array.isArray(comments)) throw Error('restamp rollback comments unreadable');
        return comments.filter(isTrustedMarkerAuthor).filter(c => isStamp(c) || isEnvelope(c));
      };
      try {
        const stamps = matches(readComments({ repo, pr }));
        if (!stamps.length) return { ok: true };
        if (stamps.filter(isStamp).length > 1 || stamps.filter(isEnvelope).length > 1) throw Error('carry restamp rollback identity ambiguous');
        const edits = stamps.map(stamp => ({ id: stamp.id,
          body: `Merge-only carry refused; fresh review and red team owed. Revoked carry evidence:\n\n${stamp.body.replaceAll('<!--', '&lt;!--')}` }));
        for (const edit of edits) {
          createGhProvider({ exec: (args, options) => exec('gh', args, { ...options, cwd: root,
            env: { ...env, GH_REPO: repo }, timeout: 60_000 }) }).editComment(repo, edit.id, edit.body, { pr });
        }
        const fresh = readComments({ repo, pr });
        if (matches(fresh).length || edits.some(edit => !fresh.some(c => c.id === edit.id && c.body === edit.body))) throw Error('carry restamp revocation unconfirmed');
        // The outbox alone cannot authorize a retry: both the planner and publisher require a live result.
        // Keep its lock/attempt ownership intact; revoking the envelope invalidates this attempt's retry evidence.
        return { ok: true };
      } catch (error) {
        // A failed rollback must leave an independent merge hold, never a usable unverified acceptance.
        provider.setLabels(repo, pr, { add: 'review:human' });
        const labels = provider.readPrState(repo, pr).labels;
        if (!Array.isArray(labels) || !labels.some(label => (typeof label === 'string' ? label : label?.name) === 'review:human'))
          throw Error('carry restamp revocation and human hold unconfirmed — operator must inspect the PR before retrying', { cause: error });
        throw Error('carry restamp revocation failed; review:human set — inspect the thread before clearing', { cause: error });
      }
    },
    postCarryComment: ({ pr, repo, body }) => execRead('gh', ['pr', 'comment', String(pr), `--repo=${repo}`, '--body', body], { cwd: root, env }),
    // The outbox marker outlives a failed attempt, so the on-skip recovery pass retries the carried check (#6606). The
    // write takes the writers' host lock, so a settlement in progress can never delete it (send-back item 2).
    markCarriedCheckOwed: ({ pr, repo, headSha }) => markCarriedCheckUnpublished({ repo, pr, head: headSha, env }),
    // The shared writer resolves the App id from the setting and lets the writer env (the WE App) win (#6606). It
    // reads the carried result's source again before and after publishing.
    publishCarriedCheck: sourceCheckedPublisher({ env, run: (args, options) => exec('gh', args, { cwd: root, ...options }) }),
    now,
    newActorId: () => randomUUID(),
    readPrevCompletion: (slug) => { try { return tryReadCompletion(slug); } catch { return null; } },
    // 117 S3b — the job writes its record as the v2 envelope (launcher `node-job`): its own pid/timeout on `started`,
    // a schema-checked result + action on `done`, the v1 words unchanged. `WE_WORKER_WRAPPER=off` keeps the v1 report.
    report: (flags) => {
      if (!workerWrapperEnabledFor('review', env)) return runReport(flags);
      if (flags.status === 'started') return writeReviewJobStarted({ session: flags.session, pr: flags.pr, timeoutMs: flags.timeoutMs ?? null });
      return writeReviewJobDone({
        session: flags.session, pr: flags.pr ?? null, repo: flags.repo ?? null,
        classified: { outcome: flags.outcome, loopOutcome: flags.verdict ?? null, runId: flags.runId ?? null, label: flags.label ?? null,
          retryAt: flags.retryAt ?? null, head: flags.head ?? null },
      });
    },
    claim: (slug, record) => {
      const verdict = decideJobClaim(readJobRecord(slug, dir), record.pid, pidAlive);
      if (verdict.ok) writeJobRecord(record, dir);
      return verdict;
    },
    updateRecord: (record) => writeJobRecord(record, dir),
    writeEnded: (job, diagnosis) => writeEndedJobDiagnosis({ ...job, dir }, diagnosis),
    unclaim: (slug, pid) => removeJobRecord(slug, pid, dir),
    acquireLane: ({ laneRepo, slug, actorId, waitMs, lane }) => {
      const r = node([
        'scripts/lane-pool.mjs', 'acquire', `--repo=${laneRepo}`, `--purpose=${REVIEW_LOOP_LANE_PURPOSE}`,
        // This process holds the lane until it exits. No session listing shows a job, so the lease has to name it.
        `--session=${slug}`, `--wait-ms=${waitMs}`, '--adopt', `--holder-pid=${process.pid}`,
        ...(Number.isInteger(lane) && lane > 0 ? [`--lane=${lane}`] : []),
      ], { actorId, timeoutMs: waitMs + 10 * 60 * 1000 });
      const path = String(r.stdout ?? '').trim().split('\n').filter(Boolean).pop() ?? '';
      if (r.status === 0 && path.startsWith('/') && existsSync(path)) return { lanePath: path };
      return { lanePath: null, error: String(r.stderr || r.error?.message || `exit ${r.status}`).trim().split('\n').slice(-3).join(' | ').slice(0, 500) };
    },
    runLoop: ({ pr, repo, lanePath, actorId, timeoutMs, readSink = null, reviewModel = null }) => {
      const r = node([
        'scripts/operations/review-loop-cli.mjs', `--pr=${pr}`, `--repo=${repo}`, `--cwd=${lanePath}`,
        '--provider=claude', '--json',
        ...(reviewModel ? [`--model=${reviewModel}`] : []),
      ], { actorId, timeoutMs, extraEnv: { ...(readSink ? { [READ_SINK_ENV]: readSink } : {}),
        WE_REVIEW_LOOP_DEADLINE_AT: String(now() + timeoutMs), WE_REVIEW_LOOP_TIMEOUT_MS: String(timeoutMs) } });
      return {
        status: r.status, signal: r.signal ?? null, stdout: String(r.stdout ?? ''), stderr: String(r.stderr ?? ''),
        timedOut: r.error?.code === 'ETIMEDOUT' || (r.signal === 'SIGKILL' && r.status === null),
      };
    },
    releaseLane: (slug) => node(['scripts/lane-pool.mjs', 'release', '--all-pools', `--session=${slug}`], { timeoutMs: 5 * 60 * 1000 }),
    // Added non-Claude seats: single-shot compatibility path under a hard wall.
    // Whatever happens in there comes back as a status; nothing here can throw into the arc.
    runExtraSeats: ({ pr, repo, lanePath, loopPayload, slug }) => {
      if (!extraSeatsEnabled(env)) return { status: 'disabled', reason: 'kill switch thrown' };
      const loopFile = join(sideDir, `${slug}.loop.json`);
      try {
        mkdirSync(sideDir, { recursive: true });
        writeFileSync(loopFile, JSON.stringify(loopPayload));
        const r = node([
          'scripts/operations/review-extra-seats.mjs', 'run', `--pr=${pr}`, `--repo=${repo}`, `--lane=${lanePath}`, `--loop-json=${loopFile}`,
        ], { timeoutMs: resolveSeatTimeoutMs(env) + 5 * 60 * 1000 });
        for (const line of String(r.stderr ?? '').split('\n').filter((l) => l && !/DeprecationWarning|trace-deprecation/.test(l))) {
          writeLineSync(2, `  ${line}`);
        }
        const last = String(r.stdout ?? '').trim().split('\n').pop() ?? '';
        try { return JSON.parse(last); } catch { return { status: 'error', reason: `seat runner exit ${r.status}${r.signal ? ` (${r.signal})` : ''}, no result` }; }
      } catch (e) {
        return { status: 'error', reason: String(e?.message ?? e).slice(0, 300) };
      } finally {
        try { rmSync(loopFile, { force: true }); } catch { /* best effort */ }
      }
    },
    // x00g3tt — the POST-ACCEPT RED TEAM, its own process and wall, run only after the added seats. Advisory: it
    // posts one deduped comment and writes evidence; nothing it returns reaches a label, merge or verdict.
    runRedTeam: ({ pr, repo, lanePath, loopPayload, slug, redTeamMode, redTeamAdmission }) => {
      if (!redTeamEnabled(env)) return { status: 'disabled', reason: 'kill switch thrown' };
      const loopFile = join(sideDir, `${slug}.red-team.loop.json`);
      const admissionFile = `${loopFile}.admission.json`;
      try {
        mkdirSync(sideDir, { recursive: true });
        writeFileSync(loopFile, JSON.stringify(loopPayload));
        if (redTeamAdmission !== undefined) writeJsonAtomic(admissionFile, redTeamAdmission);
        const r = node(redTeamRunnerArgs({ pr, repo, lanePath, loopFile, redTeamMode,
          redTeamAdmission: redTeamAdmission === undefined ? undefined : admissionFile }),
          { timeoutMs: resolveSeatTimeoutMs(env) + 20 * 60 * 1000 });
        for (const line of String(r.stderr ?? '').split('\n').filter((l) => l && !/DeprecationWarning|trace-deprecation/.test(l))) {
          writeLineSync(2, `  ${line}`);
        }
        const last = String(r.stdout ?? '').trim().split('\n').pop() ?? '';
        try { return JSON.parse(last); } catch { return { status: 'error', reason: `red-team runner exit ${r.status}${r.signal ? ` (${r.signal})` : ''}, no result` }; }
      } catch (e) {
        return { status: 'error', reason: String(e?.message ?? e).slice(0, 300) };
      } finally {
        try { rmSync(admissionFile, { force: true }); rmSync(loopFile, { force: true }); } catch { /* best effort */ }
      }
    },
    // x1b8hlo — THE RED-TEAM GATE, its own process and wall, run only after the red team. It reads the red-team
    // comment back for the LIVE head and acts under `redTeam.confirmedBreaks` (send back / card / advisory).
    runRedTeamGate: ({ pr, repo }) => {
      try {
        const r = node(['scripts/operations/red-team-gate-apply.mjs', `--pr=${pr}`, `--repo=${repo}`], { timeoutMs: 10 * 60 * 1000 });
        for (const line of String(r.stderr ?? '').split('\n').filter((l) => l && !/DeprecationWarning|trace-deprecation/.test(l))) {
          writeLineSync(2, `  ${line}`);
        }
        const last = String(r.stdout ?? '').trim().split('\n').pop() ?? '';
        try { return JSON.parse(last); } catch { return { status: 'error', reason: `red-team gate exit ${r.status}${r.signal ? ` (${r.signal})` : ''}, no result` }; }
      } catch (e) {
        return { status: 'error', reason: String(e?.message ?? e).slice(0, 300) };
      }
    },
    // Card xbizuci — `review.speculativeRedTeam` resolved through the policy cascade (see `../lib/review-speculative-red-team.mjs`).
    speculativeRedTeamSetting: () => loadSpeculativeRedTeam({ env }),
    concurrentSeatsSetting: () => loadConcurrentSeats({ env }),
    // R365 fix 5 — `review.finalHeadSeats` (see `../lib/review-final-head-seats.mjs`) and the PR's live head.
    finalHeadSeatsSetting: () => resolveFinalHeadSeats({ env }),
    liveHead: ({ pr, repo }) => {
      try { return JSON.parse(exec('gh', ['pr', 'view', String(pr), `--repo=${repo}`, '--json', 'headRefOid'], { cwd: root, env })).headRefOid ?? null; } catch { return null; }
    },
    // The standing Codex usage-limit hold off the shared scorecard store, or null.
    codexLimitHold: () => readCodexUsageLimitHold(Date.now()),
    // Read the existing quota and queue signals; never invent a second outage detector.
    reviewInfraBlock: () => {
      const now = Date.now();
      const records = readSeatRecords();
      if (!Array.isArray(records)) throw new Error('seat quota evidence unreadable');
      const reviewHold = providerQuotaHold(records, 'claude', now);
      if (reviewHold) return reviewHold;
      // The required seat's own limit hold: no added seat starts before that one can answer.
      if (createClaudeLimitHold({ env }).gate({ peek: true })) return 'claude usage limit hold';
      const available = REVIEW_SEAT_PROVIDERS.filter(p => seatAvailable(p) && resolveProviderCap(p, env) > 0);
      if (available.length && available.every(p => quotaHoldOrProbe(records, p, now, env) || callsUsedTodayForProvider(records, now, p) >= resolveProviderCap(p, env))) return 'all available red-team seats are quota-held';
      const baseline = queueBaseline();
      if (!baseline || baseline.bypassed === 'error') throw new Error('queue admission evidence unreadable');
      const budget = createQueueBudget(baseline);
      if (!budget.active && !['off', 'ci'].includes(baseline.bypassed)) throw new Error('queue admission evidence incomplete');
      // Reviews retain the shared queue policy's exemption; persisted queue-cap
      // completions are still held by the review's existing infra cooloff.
      const queue = budget.tryAdmit('review');
      return queue.admit ? null : 'queue-cap: review held by heavy-test queue';
    },
    // Card xbizuci — THE SPECULATIVE RED TEAM, its own detached process group so it runs WHILE the loop runs (the loop
    // is a blocking spawnSync). It waits for the loop's read sink, makes the call, and writes its pass to `passFile`.
    startSpeculativeRedTeam: ({ pr, repo, lanePath, slug, waitMs }) => {
      if (!redTeamEnabled(env)) return null;
      mkdirSync(sideDir, { recursive: true });
      const base = join(sideDir, `${slug}.spec-red-team`);
      const handle = { readSink: `${base}.read.json`, passFile: `${base}.pass.json`, reservedFile: `${base}.pass.json.reserved`, logFile: join(dir, `${slug}.spec-red-team.log`) };
      for (const f of [handle.readSink, handle.passFile, handle.reservedFile]) { try { rmSync(f, { force: true }); } catch { /* fresh */ } }
      const fd = openSync(handle.logFile, 'w');
      try {
        const child = spawnSpeculative(process.execPath, [
          ...heapCapArgs('review-extra-seats'),
          'scripts/operations/review-extra-seats.mjs', 'red-team-speculate', `--pr=${pr}`, `--repo=${repo}`, `--lane=${lanePath}`,
          `--read-sink=${handle.readSink}`, `--out=${handle.passFile}`, `--wait-ms=${waitMs}`,
        ], { cwd: root, env: reviewSeatLaunchEnv(env), stdio: ['ignore', fd, fd], detached: true });
        child.unref();
        if (!child.pid) return null;
        return { ...handle, pid: child.pid, startedAt: Date.now() };
      } finally { closeSync(fd); }
    },
    // Card xbizuci — wait (bounded) for the speculative pass of an ACCEPTED review. Returns the pass file's content,
    // or null when the process died (or the wall ran out) without writing one.
    awaitSpeculativeRedTeam: (handle, { timeoutMs }) => {
      const t0 = Date.now();
      const readPass = () => { try { return existsSync(handle.passFile) ? JSON.parse(readFileSync(handle.passFile, 'utf8')) : null; } catch { return null; } };
      for (;;) {
        const pass = readPass();
        if (pass) return { spec: pass, waitedMs: Date.now() - t0 };
        if (!specAlive(handle.pid)) return { spec: readPass(), waitedMs: Date.now() - t0 };
        if (Date.now() - t0 >= timeoutMs) {
          try { process.kill(-handle.pid, 'SIGTERM'); } catch { /* gone */ }
          return { spec: null, waitedMs: Date.now() - t0, timedOut: true };
        }
        sleepSync(1000);
      }
    },
    // Card xbizuci — call the speculative pass off (the review did not accept): SIGTERM its process group (its handler
    // kills the seat CLI's own group), wait up to 30s, then SIGKILL. Returns what it had: the finished pass, or the
    // reservation of a call still in flight — the spend to record as discarded.
    cancelSpeculativeRedTeam: (handle) => {
      if (specAlive(handle.pid)) {
        try { process.kill(-handle.pid, 'SIGTERM'); } catch { /* gone */ }
        const t0 = Date.now();
        while (specAlive(handle.pid) && Date.now() - t0 < 30_000) sleepSync(250);
        if (specAlive(handle.pid)) { try { process.kill(-handle.pid, 'SIGKILL'); } catch { /* gone */ } }
      }
      const readJson = (f) => { try { return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null; } catch { return null; } };
      return { spec: readJson(handle.passFile), reserved: readJson(handle.reservedFile) };
    },
    // Card xbizuci — the second half of an accepted review's speculative pass, its own process and wall (same
    // containment as `runRedTeam`).
    finishSpeculativeRedTeam: ({ pr, repo, loopPayload, slug, handle }) => {
      const loopFile = join(sideDir, `${slug}.red-team.loop.json`);
      try {
        mkdirSync(sideDir, { recursive: true });
        writeFileSync(loopFile, JSON.stringify(loopPayload));
        const r = node([
          'scripts/operations/review-extra-seats.mjs', 'red-team-finish', `--pr=${pr}`, `--repo=${repo}`, `--pass=${handle.passFile}`, `--loop-json=${loopFile}`,
        ], { timeoutMs: 10 * 60 * 1000 });
        for (const line of String(r.stderr ?? '').split('\n').filter((l) => l && !/DeprecationWarning|trace-deprecation/.test(l))) {
          writeLineSync(2, `  ${line}`);
        }
        const last = String(r.stdout ?? '').trim().split('\n').pop() ?? '';
        try { return JSON.parse(last); } catch { return { status: 'error', reason: `red-team finish exit ${r.status}${r.signal ? ` (${r.signal})` : ''}, no result` }; }
      } catch (e) {
        return { status: 'error', reason: String(e?.message ?? e).slice(0, 300) };
      } finally {
        try { rmSync(loopFile, { force: true }); } catch { /* best effort */ }
      }
    },
    speculativeReadSunk: (handle) => existsSync(handle.readSink),
    recordDiscardedRedTeam: (o) => recordDiscardedRedTeam(o, createRedTeamIo({ env })),
    cleanupSpeculativeRedTeam: (handle) => {
      for (const f of [handle.readSink, handle.passFile, handle.reservedFile]) { try { rmSync(f, { force: true }); } catch { /* best effort */ } }
    },
    startSpeculativeSeats: ({ pr, repo, lanePath, slug, waitMs, readSink }) => {
      if (!extraSeatsEnabled(env)) return null;
      mkdirSync(sideDir, { recursive: true });
      const base = join(sideDir, `${slug}.spec-seats`);
      const handle = { ownsReadSink: !readSink, readSink: readSink ?? `${base}.read.json`, passFile: `${base}.pass.json`, reservedFile: `${base}.pass.json.reserved`, logFile: join(dir, `${slug}.spec-seats.log`) };
      for (const f of [...(handle.ownsReadSink ? [handle.readSink] : []), handle.passFile, handle.reservedFile]) { try { rmSync(f, { force: true }); } catch { /* fresh */ } }
      const fd = openSync(handle.logFile, 'w');
      try {
        const child = spawn(process.execPath, [
          ...heapCapArgs('review-extra-seats'),
          'scripts/operations/review-extra-seats.mjs', 'seats-speculate', `--pr=${pr}`, `--repo=${repo}`, `--lane=${lanePath}`,
          `--read-sink=${handle.readSink}`, `--out=${handle.passFile}`, `--wait-ms=${waitMs}`,
        ], { cwd: root, env, stdio: ['ignore', fd, fd], detached: true });
        child.unref();
        if (!child.pid) return null;
        return { ...handle, pid: child.pid, startedAt: Date.now(), wallMs: resolveSeatTimeoutMs(env) + 5 * 60_000 };
      } finally { closeSync(fd); }
    },
    awaitSpeculativeSeats: (handle, { timeoutMs }) => {
      const t0 = Date.now();
      const readPass = () => { try { return existsSync(handle.passFile) ? JSON.parse(readFileSync(handle.passFile, 'utf8')) : null; } catch { return null; } };
      for (;;) {
        const pass = readPass();
        if (pass) return { spec: pass, waitedMs: Date.now() - t0 };
        if (!specAlive(handle.pid)) return { spec: readPass(), waitedMs: Date.now() - t0 };
        if (Date.now() - t0 >= timeoutMs) {
          try { process.kill(-handle.pid, 'SIGTERM'); } catch { /* gone */ }
          return { spec: null, waitedMs: Date.now() - t0, timedOut: true };
        }
        sleepSync(1000);
      }
    },
    cancelSpeculativeSeats: (handle) => {
      if (specAlive(handle.pid)) {
        try { process.kill(-handle.pid, 'SIGTERM'); } catch { /* gone */ }
        const t0 = Date.now();
        while (specAlive(handle.pid) && Date.now() - t0 < 30_000) sleepSync(250);
        if (specAlive(handle.pid)) { try { process.kill(-handle.pid, 'SIGKILL'); } catch { /* gone */ } }
      }
      const readJson = (f) => { try { return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null; } catch { return null; } };
      return { spec: readJson(handle.passFile), reserved: readJson(handle.reservedFile) };
    },
    finishSpeculativeSeats: ({ pr, repo, loopPayload, slug, handle }) => {
      const loopFile = join(sideDir, `${slug}.seats.loop.json`);
      try {
        mkdirSync(sideDir, { recursive: true });
        writeFileSync(loopFile, JSON.stringify(loopPayload));
        const r = node([
          'scripts/operations/review-extra-seats.mjs', 'seats-finish', `--pr=${pr}`, `--repo=${repo}`, `--pass=${handle.passFile}`, `--loop-json=${loopFile}`,
        ], { timeoutMs: 10 * 60 * 1000 });
        for (const line of String(r.stderr ?? '').split('\n').filter((l) => l && !/DeprecationWarning|trace-deprecation/.test(l))) {
          writeLineSync(2, `  ${line}`);
        }
        const last = String(r.stdout ?? '').trim().split('\n').pop() ?? '';
        try { return JSON.parse(last); } catch { return { status: 'error', reason: `added-seats finish exit ${r.status}${r.signal ? ` (${r.signal})` : ''}, no result` }; }
      } catch (e) {
        return { status: 'error', reason: String(e?.message ?? e).slice(0, 300) };
      } finally {
        try { rmSync(loopFile, { force: true }); } catch { /* best effort */ }
      }
    },
    speculativeSeatsReadSunk: (handle) => existsSync(handle.readSink),
    recordDiscardedSeats: (o) => recordDiscardedSeats(o, createRedTeamIo({ env })),
    cleanupSpeculativeSeats: (handle) => {
      for (const f of [...(handle.ownsReadSink ? [handle.readSink] : []), handle.passFile, handle.reservedFile]) { try { rmSync(f, { force: true }); } catch { /* best effort */ } }
    },
    recordSeatTimings: (runId, rows) => {
      if (!runId || !rows.length) return;
      let run = readRun(runId);
      for (const row of rows) run = withSeatTiming(run, row);
      writeRun(run);
    },
    log,
  };
}

/** Card xbizuci — the red team's own wall, measured from when the speculative pass STARTED (today's sequential wall). */
export function speculativeRedTeamWallMs(env = process.env) {
  return resolveSeatTimeoutMs(env) + 20 * 60 * 1000;
}

/**
 * Card xbizuci — SETTLE THE SPECULATIVE RED TEAM once the review is over. Returns `{decision, ..., result}` where
 * `result`, when set, IS the red team's result for this review (the caller treats it exactly like `runRedTeam`'s),
 * and null means "run the sequential pass" (`sequential`, `stale`, `superseded`) or "nothing is owed" (`discard`).
 *   - not accepted → `discard`: called off (killed if still running), nothing posted or routed, spend recorded;
 *   - accepted + a model call in hand → `finish` (`red-team-finish` re-checks it judged the review's very read;
 *     a different read is `stale`, a clean row that landed meanwhile is `superseded` — both record the call as
 *     discarded and fall back to the sequential pass);
 *   - accepted + the process died / errored / ran out its wall → `failed`: the red team's result is an `error`,
 *     the same degraded result a crashed sequential pass gives (an unrun red team never folds to accept);
 *   - accepted + no model call (disabled, skipped, a prior row to resume, no read sunk) → `sequential`.
 * Never throws past its own `try` (the caller also contains it). Removes the pass's files when done.
 */
export function settleSpeculativeRedTeam({ spec, accepted, out, input }, io) {
  const at = (ms) => (Number.isFinite(ms) && Number.isFinite(spec.startedAt) ? ms - spec.startedAt : null);
  const timings = (pass) => ({
    readAfterMs: at(pass?.timings?.readAt), finishedAfterMs: at(pass?.timings?.finishedAt), loopFinishedAfterMs: at(spec.loopFinishedAt),
  });
  const log = (line) => { try { io.log(`review-job ${out.sessionSlug}: red team (speculative) — ${line}`); } catch { /* best effort */ } };
  try {
    if (!accepted) {
      const { spec: pass, reserved } = io.cancelSpeculativeRedTeam(spec);
      const reason = `review ${out.outcome} with verdict ${out.verdict ?? 'none'} — not accept`;
      const spend = io.recordDiscardedRedTeam({ pr: out.pr, repo: out.repo, pass, reserved, reason });
      log(`discarded (${reason}); pass ${pass?.status ?? (reserved ? 'in flight, killed' : 'not started')}; spend ${spend?.status ?? '-'}`);
      const head = isRealHead(pass?.rev) ? pass.rev : isRealHead(reserved?.rev) ? reserved.rev : null;
      return { decision: 'discard', head, passStatus: pass?.status ?? (reserved ? 'killed-in-flight' : 'not-started'), spend, timings: timings(pass), seatTimings: speculativeSeatTimings(pass, reserved), result: null };
    }
    // The loop is over: if it never wrote the read sink (a failed sink write, a loop that stopped before its read
    // step), the speculative pass can never get a read. Call it off now and run the sequential pass, rather than
    // waiting out its wall and reporting a red-team error.
    if (typeof io.speculativeReadSunk === 'function' && io.speculativeReadSunk(spec) === false) {
      const { spec: pass, reserved } = io.cancelSpeculativeRedTeam(spec);
      const spend = reserved || pass?.status === 'speculated'
        ? io.recordDiscardedRedTeam({ pr: out.pr, repo: out.repo, pass, reserved, reason: 'the review loop wrote no read sink' }) : null;
      log('the loop wrote no read sink — called off; sequential pass instead');
      return { decision: 'sequential', passStatus: 'no-read', reason: 'the review loop wrote no read sink', ...(spend ? { spend } : {}), timings: timings(pass), seatTimings: speculativeSeatTimings(pass, reserved), result: null };
    }
    const remaining = Math.max(60_000, speculativeRedTeamWallMs() - (Date.now() - spec.startedAt));
    const waited = io.awaitSpeculativeRedTeam(spec, { timeoutMs: remaining });
    const pass = waited.spec;
    const decision = decideSpeculativeOutcome({ accepted: true, spec: waited.timedOut ? null : pass });
    const base = { waitedMs: waited.waitedMs ?? null, timings: timings(pass), seatTimings: speculativeSeatTimings(pass) };
    log(`${decision}; pass ${pass?.status ?? 'none'}; read at +${base.timings.readAfterMs ?? '?'}ms, pass done at +${base.timings.finishedAfterMs ?? '?'}ms, `
      + `loop done at +${base.timings.loopFinishedAfterMs ?? '?'}ms; waited ${base.waitedMs ?? '?'}ms after the review`);
    if (decision === 'finish') {
      const result = io.finishSpeculativeRedTeam({ pr: out.pr, repo: out.repo, loopPayload: input.loopPayload, slug: out.sessionSlug, handle: spec });
      if (result?.status === 'stale' || result?.status === 'superseded') {
        const spend = io.recordDiscardedRedTeam({ pr: out.pr, repo: out.repo, pass, reason: `${result.status}: ${result.reason ?? ''}` });
        log(`${result.status} (${result.reason ?? ''}) — sequential pass instead; spend ${spend?.status ?? '-'}`);
        return { decision: result.status, reason: result.reason ?? null, spend, ...base, result: null };
      }
      // The finish wrote nothing (the owner could not be read, or the request is not ours), and the pass is removed
      // below: its spend is recorded here, or it would be lost.
      if (result?.status === 'skipped') {
        // A failed record must not replace the deferral: the queued pass still has to be put back.
        let spend;
        try { spend = io.recordDiscardedRedTeam({ pr: out.pr, repo: out.repo, pass, reason: `finish skipped: ${result.reason ?? ''}` }); }
        catch (e) { spend = { status: 'error', reason: tail(e?.message ?? e, 300) }; }
        log(`finish skipped (${result.reason ?? ''}); spend ${spend?.status ?? '-'}`);
        return { decision: 'finish', spend, ...base, result };
      }
      return { decision: 'finish', ...base, result };
    }
    if (decision === 'failed') {
      let spend = null;
      if (!pass || waited.timedOut) {
        const { reserved } = io.cancelSpeculativeRedTeam(spec);
        if (reserved) spend = io.recordDiscardedRedTeam({ pr: out.pr, repo: out.repo, reserved, reason: 'speculative red team died or ran out its wall mid-call' });
        base.seatTimings = speculativeSeatTimings(pass, reserved);
      }
      const result = pass?.status === 'error' && !waited.timedOut
        ? { status: 'error', reason: pass.reason ?? 'speculative red team error' }
        : { status: 'error', reason: waited.timedOut ? 'speculative red team exceeded its wall' : 'speculative red team process died without a result' };
      return { decision: 'failed', ...(spend ? { spend } : {}), ...base, result };
    }
    return { decision: 'sequential', passStatus: pass?.status ?? null, reason: pass?.reason ?? null, ...base, result: null };
  } finally {
    try { io.cleanupSpeculativeRedTeam?.(spec); } catch { /* best effort */ }
  }
}

/** Added seats are evidence only; unstarted calls may fall back to the sequential policy. */
export function settleSpeculativeSeats({ spec, out, input }, io) {
  const discard = reason => {
    let spend;
    try {
      const { spec: pass, reserved } = io.cancelSpeculativeSeats(spec);
      if (Number.isFinite(pass?.durationMs)) spec.seatsMs = pass.durationMs;
      spend = io.recordDiscardedSeats?.({ pr: out.pr, repo: out.repo, pass, reserved, reason });
    } catch (e) { spend = { status: 'error', reason: tail(e?.message ?? e, 200) }; }
    io.log?.(`review-job ${out.sessionSlug}: added seats discarded — ${reason}`);
    return { status: 'discarded', reason, spend };
  };
  try {
    if (['bounced', 'parked'].includes(out.outcome)) return discard(`review ${out.outcome}`);
    if (out.outcome === BLOCKED_ON_INFRA) return discard(`review ${out.outcome}`);
    if (!input) return discard('no final loop input');
    const sequential = reason => {
      const rev = input.loopPayload?.findings?.read?.netBasis?.rev;
      const liveHead = io.liveHead?.({ pr: input.pr, repo: input.repo });
      if (!isRealHead(rev) || !isRealHead(liveHead) || liveHead.toLowerCase() !== rev.toLowerCase()) {
        return discard('added seats live head differs or is unreadable');
      }
      return { ...discard(reason), sequential: true };
    };
    if (io.speculativeSeatsReadSunk?.(spec) === false) return sequential('the review loop wrote no read sink');
    const waited = io.awaitSpeculativeSeats(spec, { timeoutMs: Math.max(0, (spec.wallMs ?? resolveSeatTimeoutMs() + 5 * 60_000) - (Date.now() - spec.startedAt)) });
    const pass = waited?.spec;
    if (Number.isFinite(pass?.durationMs)) spec.seatsMs = pass.durationMs;
    if (!waited?.timedOut && pass?.status === 'no-read') return sequential(pass.reason ?? 'no added seats read');
    if (waited?.timedOut || pass?.status !== 'speculated') return discard(pass?.reason ?? 'added seats pass failed or incomplete');
    const rev = input.loopPayload?.findings?.read?.netBasis?.rev;
    if (!isRealHead(rev) || pass.rev !== rev) return discard('added seats head differs from final loop head');
    const gate = finalHeadSeatsGate(input, io);
    if (gate.skip) return discard(`final-head seats: ${gate.reason}`);
    const liveHead = io.liveHead?.({ pr: input.pr, repo: input.repo });
    if (!isRealHead(liveHead) || liveHead.toLowerCase() !== pass.rev.toLowerCase()) return discard('added seats live head differs or is unreadable');
    const result = io.finishSpeculativeSeats({ ...input, handle: spec });
    if (result?.status !== 'ran') return discard(result?.reason ?? 'added seats finish failed');
    return result;
  } catch (e) {
    return discard(`added seats settlement failed: ${tail(e?.message ?? e, 200)}`);
  } finally {
    try { io.cleanupSpeculativeSeats?.(spec); } catch { /* best effort */ }
  }
}

/** x00g3tt — the compact form of the red team's result the job prints (the full rows live in the store). */
export function summarizeRedTeam(r) {
  if (!r || typeof r !== 'object') return null;
  return {
    status: r.status ?? null,
    ...(r.deferredByCap ? { deferredByCap: true } : {}),
    ...(r.deferredByGuard ? { deferredByGuard: true } : {}),
    ...(r.reason ? { reason: r.reason } : {}),
    ...(classifyRedTeamSkip(r).policy ? { policy: r.policy } : {}),
    ...(r.status === 'ran' ? {
      provider: r.provider, model: r.model, seatStatus: r.seat?.status ?? null, foldedVerdict: r.foldedVerdict ?? null,
      recheckStatus: r.recheckStatus ?? null, confirmedMissCount: r.confirmedMissCount ?? 0,
      findings: (r.findings ?? []).map((f) => ({ summary: f.summary, file: f.file ?? null, line: f.line ?? null, category: f.category ?? null, confirmed: f.confirmedByRecheck === true })),
      delegationTrial: r.delegationTrial ?? null, comment: r.comment?.status ?? null, rowsWritten: r.rowsWritten ?? 0,
    } : {}),
  };
}

/** #4194 — the compact form of the added seats' result the job prints (the full rows live in the store). */
export function summarizeExtraSeats(r) {
  if (!r || typeof r !== 'object') return null;
  return {
    status: r.status ?? null,
    ...(r.reason ? { reason: r.reason } : {}),
    ...(Array.isArray(r.seats) ? {
      seats: r.seats.map((x) => ({
        seat: x.seat, lens: x.lens, provider: x.provider, model: x.model, status: x.status, verdict: x.seatVerdict ?? null,
        findings: (x.findings ?? []).map((f) => ({ summary: f.summary, file: f.file, line: f.line, impact: f.impactIfUnfixed, confirmedByClaude: f.confirmedByClaude })),
      })),
    } : {}),
    ...(Array.isArray(r.skipped) && r.skipped.length ? { skipped: r.skipped } : {}),
    ...(r.rowsWritten != null ? { rowsWritten: r.rowsWritten } : {}),
    ...(r.callsUsedToday != null ? { callsUsedToday: r.callsUsedToday, dailyCap: r.dailyCap } : {}),
  };
}

function tail(text, n = 400) {
  const t = String(text ?? '').trim();
  return t.length > n ? t.slice(-n) : t;
}

/**
 * THE ARC — one review round for `repo#pr`, start to finish, no Claude wrapper session:
 *   0. claim the job slot (refuse if a live job already holds it) and report `started`;
 *   1. acquire a lane (bounded wait);
 *   2. run `review-loop-cli.mjs --json` ONCE under a fresh actor id and a hard timeout;
 *   3. report `done` with the classified outcome / loop verdict / run id;
 *   4. release the lane and drop the job record — in `finally`, so every exit path cleans up;
 *   5. (#4194) only then, when the loop printed a finished review, run the ADDED non-Claude seats
 *      (`review-extra-seats.mjs`) and attach their summary as `extraSeats` — advisory, never read by any verdict;
 *   6. (x00g3tt) and, when that review ACCEPTED, the post-accept RED TEAM (`review-extra-seats.mjs red-team`),
 *      attached as `redTeam` — one deduped comment + evidence rows, never a label or a merge itself;
 *   7. (x1b8hlo) then the RED-TEAM GATE (`red-team-gate-apply.mjs`), attached as `redTeamGate`: a confirmed `broken`
 *      break on the live head goes back to the fixer (review:changes via review-set-label, bounded by the round cap),
 *      a confirmed `degraded` one becomes a follow-up card (setting `redTeam.confirmedBreaks`).
 * @param {{pr:number|string, repo:string, laneWaitMs?:number, loopTimeoutMs?:number}} o
 * @param {ReturnType<typeof createReviewJobIo>} [io]
 * @returns {{pr:number, repo:string, sessionSlug:string, outcome:string, verdict:(string|null),
 *   loopOutcome:(string|null), runId:(string|null), lanePath:(string|null), label:(string|null), refused?:boolean,
 *   timings:{acquireMs:(number|null), loopMs:(number|null), totalMs:number}}}
 */
/** Bounded single-line ` (reason)` suffix naming the red-team result-comment error; absent/empty reason adds nothing. PURE. */
export function commentReasonSuffix(value, text = (v, fb) => { try { return String(v ?? fb); } catch { return fb; } }) {
  if (value === undefined || value === null) return '';
  const line = text(value, '').replace(/\s+/g, ' ').trim().slice(0, 200);
  return line ? ` (${line})` : '';
}

export function runReviewJob(opts = {}, io = createReviewJobIo()) {
  const jobStartedAt = io.now();
  const seatsBox = {};
  if (!opts.redTeamOnly && typeof io.concurrentSeatsSetting === 'function') {
    try {
      const setting = io.concurrentSeatsSetting();
      seatsBox.concurrentEnabled = setting?.enabled === true;
      io.log(`review-job: review.extraSeats.concurrent=${setting?.value ?? '?'} (${setting?.source ?? '?'})${setting?.invalid?.length ? ` · ignored invalid: ${setting.invalid.join('; ')}` : ''}`);
    } catch { seatsBox.concurrentEnabled = false; }
  }
  // Card xbizuci — `review.speculativeRedTeam` (policy cascade; the layer that set it is logged). Off, or an io
  // without the hook, is the sequential order: the red team starts only after the review accepts.
  if (!opts.redTeamOnly && typeof io.speculativeRedTeamSetting === 'function') {
    let setting;
    try { setting = io.speculativeRedTeamSetting(); } catch { setting = null; }
    seatsBox.speculativeEnabled = setting?.enabled === true;
    if (setting) io.log(`review-job: ${formatSpeculativeRedTeamSourceLine(setting)}`);
  }
  const out = runReviewArc(opts, io, seatsBox);
  const recordSeats = (rows) => {
    const observed = rows.filter(r => r?.startedAt).map(r => seatTiming({ ...r, verdict: r.seatVerdict ?? r.verdict ?? null }));
    try { io.recordSeatTimings?.(out.runId, observed); } catch (e) { io.log(`review-job: seat timing write failed (${e.message})`); }
  };
  // Card xbizuci — under `review.speculativeRedTeam` the red team was already started beside the loop.
  const spec = seatsBox.speculative ?? null;
  // Card xyyuvyz — EVERY head the panel accepts, a `review:human` advisory accept included (`redTeamOwedFor`); once
  // per head is the pass's own `(pr, rev)` row + comment marker.
  const accepted = Boolean(seatsBox.input) && !seatsBox.admissionFailed && redTeamOwedFor(seatsBox.input.loopPayload);
  // Settle added evidence after the arc. Discarded calls never alter the verdict;
  // only unstarted calls may use the old sequential policy when input and live head are valid.
  const concurrentSeats = seatsBox.concurrent ?? null;
  const seatsStartedAt = io.now();
  if (concurrentSeats || (!opts.redTeamOnly && seatsBox.input && typeof io.runExtraSeats === 'function')) {
    let extraSeats;
    try {
      if (concurrentSeats) {
        extraSeats = settleSpeculativeSeats({ spec: concurrentSeats, out, input: seatsBox.input }, io);
      }
      if (!concurrentSeats || extraSeats?.sequential) {
        let gate;
        try { gate = finalHeadSeatsGate(seatsBox.input, io); } catch (e) { gate = { skip: false, reason: `gate error (fail-open): ${tail(e?.message ?? e, 200)}` }; }
        extraSeats = gate.skip ? { status: 'skipped', reason: `final-head seats: ${gate.reason}` } : io.runExtraSeats(seatsBox.input);
      }
    } catch (e) {
      extraSeats = { status: 'error', reason: tail(e?.message ?? e, 300) };
    }
    io.log(`review-job ${out.sessionSlug}: added seats — ${extraSeats?.status ?? 'none'}${extraSeats?.reason ? ` (${extraSeats.reason})` : ''}`
      + `${Array.isArray(extraSeats?.seats) ? `: ${extraSeats.seats.map((x) => `${x.lens}@${x.provider}=${x.status}/${x.findingsCount ?? 0}f/${x.confirmedCount ?? 0}c`).join(', ')}` : ''}`);
    recordSeats(extraSeats?.seats ?? []);
    out.extraSeats = summarizeExtraSeats(extraSeats);
    if (extraSeats?.spend) out.extraSeats.spend = extraSeats.spend;
  }
  out.timings.seatsMs = concurrentSeats ? concurrentSeats.seatsMs ?? Math.max(0, Date.now() - concurrentSeats.startedAt) : io.now() - seatsStartedAt;
  out.timings.seatsConcurrent = Boolean(concurrentSeats);
  if (!opts.redTeamOnly) io.log(`review-job ${out.sessionSlug}: seatsConcurrent counters: started=${Number(Boolean(concurrentSeats))} used=${Number(Boolean(concurrentSeats) && out.extraSeats?.status === 'ran')} discarded=${Number(Boolean(concurrentSeats) && out.extraSeats?.status === 'discarded')}`);
  // x00g3tt — THE POST-ACCEPT RED TEAM: owed only when the review ACCEPTED (`redTeamOwedFor`), and only after
  // everything above. Same containment as the seats: a crash is a status in `redTeam`, never a changed outcome.
  // Card xbizuci — under `review.speculativeRedTeam` it was already started beside the loop (`seatsBox.speculative`):
  // an accept finishes THAT pass (same rows, comment and gate as the sequential pass); anything else calls it off.
  if (spec) {
    try {
      out.redTeamSpeculative = settleSpeculativeRedTeam({ spec, accepted, out, input: seatsBox.input }, io);
      recordSeats(out.redTeamSpeculative.seatTimings ?? []);
    } catch (e) {
      out.redTeamSpeculative = { decision: 'error', reason: tail(e?.message ?? e, 300) };
    }
  }
  let redTeamCompletionDeferredByCap = false;
  let ruledOutcome = null;
  if (accepted && (out.redTeamSpeculative?.result || typeof io.runRedTeam === 'function')) {
    let redTeam = out.redTeamSpeculative?.result ?? null;
    if (!redTeam) {
      try {
        redTeam = io.runRedTeam(seatsBox.input);
      } catch (e) {
        redTeam = { status: 'error', reason: tail(safeErrorText(e), 300) };
      }
    }
    if (redTeam?.invalidAdmission) {
      out.redTeam = redTeam;
      // The runner launched no call. Restore only our queued admission so a spent
      // stale-redispatch marker still points at the original abandoned writer.
      try { io.restoreRedTeamAdmission?.({ repo: out.repo, pr: out.pr,
        head: seatsBox.input.loopPayload.findings.read.netBasis.rev }); }
      catch (e) { io.log(`review-job ${out.sessionSlug}: invalid admission cleanup failed (${tail(e?.message ?? e, 300)})`); }
      return out;
    }
    if (out.redTeamSpeculative) delete out.redTeamSpeculative.result;
    // Diagnostic formatting must never prevent settlement, the finished write or the gate.
    // String coercion can itself throw for malformed JSON objects such as { toString: null }.
    const diagnosticText = (value, fallback) => {
      try { return String(value ?? fallback); } catch { return fallback; }
    };
    let settlementOutcome = { status: 'error', reason: 'malformed red-team outcome' };
    let bypassSettlement = false;
    out.redTeam = settlementOutcome;
    try {
      // Gate admission must survive failures while deriving the printable summary.
      const redTeamDeferredByCap = Boolean(redTeam?.deferredByCap);
      const status = redTeam?.status;
      const ruledResult = redTeam?.ruledResult ?? seatsBox.input?.redTeamAdmission?.ruledResult;
      if (ruledResult && !redTeam?.deferredByGuard && !redTeam?.deferredByCap && status !== 'disabled') {
        const comment = redTeam?.comment ?? { status: 'error', reason: 'ruled rerun did not publish a fresh result; inspect this head' };
        ruledOutcome = { status: status === 'ran' && comment.status === 'posted' ? 'ran' : 'failed',
          ruledResult, findings: redTeam?.findings, foldedVerdict: redTeam?.foldedVerdict,
          confirmedMissCount: redTeam?.confirmedMissCount, comment, ...(comment.reason ? { reason: comment.reason } : {}) };
      }
      // `failed` is execution failure, never an unpublished completion. Persist it below so
      // reviewRedTeamOnSkip can use failedRedTeamRetry's single, cooldown/cap-guarded retry.
      const completed = ['ran', 'resumed'].includes(status);
      redTeamCompletionDeferredByCap = completed && redTeamDeferredByCap;
      // Retain lifecycle evidence before reading comment or summary diagnostics.
      out.redTeam = { status: typeof status === 'string' ? status : 'error',
        ...(redTeam?.deferredByGuard ? { deferredByGuard: true } : {}),
        ...(redTeamDeferredByCap ? { deferredByCap: true } : {}) };
      const published = ['posted', 'deduped'].includes(redTeam?.comment?.status);
      const deferred = Boolean(redTeam?.deferredByGuard || redTeam?.deferredByCap);
      // A completion claim remains unpublished until all derivations and live evidence succeed.
      settlementOutcome = completed
        ? { status: 'unpublished', reason: `red team ${status} but its result comment is ${diagnosticText(redTeam?.comment?.status, 'unknown')}${commentReasonSuffix(redTeam?.comment?.reason, diagnosticText)}` }
        : redTeam;
      // A stored review run is not evidence of an unpublished red-team run.
      const reviewOnly = completed && !deferred && reviewOnlyRedTeamResult(redTeam);
      let wellFormed = false;
      try { out.redTeam = summarizeRedTeam(redTeam); wellFormed = true; }
      catch { /* malformed findings must not suppress settlement or erase retry evidence */ }
      recordSeats(redTeam?.seat ? [redTeam.seat] : []);
      io.log(`review-job ${out.sessionSlug}: red team — ${diagnosticText(status, 'none')}${redTeam?.reason ? ` (${diagnosticText(redTeam.reason, 'unknown')})` : ''}`
        + `${status === 'ran' ? `: ${diagnosticText(redTeam.findings?.length, '0')} break(s), ${diagnosticText(redTeam.confirmedMissCount, '0')} confirmed, comment ${diagnosticText(redTeam.comment?.status, '-')}` : ''}`);
      bypassSettlement = reviewOnly && wellFormed;
      if (((completed && published && !reviewOnly) || ['already-ran', 'prior-row'].includes(status))
        && !deferred && wellFormed) {
        const rev = seatsBox.input.loopPayload?.findings?.read?.netBasis?.rev;
        const head = isRealHead(rev) ? rev : seatsBox.laneHead;
        // Missing readers, unreadable threads and stale/untrusted markers cannot authorize bypass.
        bypassSettlement = io.redTeamResultVisible?.({ repo: out.repo, pr: out.pr, head }) === true;
      }
    } catch { /* malformed diagnostics cannot prevent settlement */ }
    if (!bypassSettlement && typeof io.settleRedTeamSkip === 'function') {
      try {
        const rev = seatsBox.input.loopPayload?.findings?.read?.netBasis?.rev;
        const readHead = isRealHead(rev) ? rev : null;
        const head = readHead ?? seatsBox.laneHead;
        // A pass this job added itself (clearance or trusted accept) is invisible to the stored review: a runner that
        // answers not-owed for it must reach a person, never settle from that review as a policy-clear.
        const passOwed = Boolean(seatsBox.input.loopPayload?.operatorClearedHead || seatsBox.input.loopPayload?.trustedAcceptHead);
        const settled = io.settleRedTeamSkip({ redTeam: settlementOutcome, repo: out.repo, pr: out.pr,
          head, readHead, runId: out.runId, loopPayload: seatsBox.input.loopPayload, ...(passOwed ? { passOwed } : {}) });
        out.redTeam = { ...out.redTeam, ...settled };
      } catch (error) {
        try { io.log(`review-job ${out.sessionSlug}: red-team skip settlement failed (${tail(error?.message ?? error, 300)})`); }
        catch { /* diagnostics cannot abort the finished status write or gate */ }
      }
    }
  }
  if (accepted) {
    // Deferrals launch no model call or seat row. Roll back admission so the next
    // tick can retry after cooldown, retaining any pre-admission evidence.
    const guardDeferred = out.redTeam?.deferredByGuard === true
      || (seatsBox.input.redTeamMode !== undefined && out.redTeam?.status === 'disabled');
    const admissionDeferred = guardDeferred
      || (out.redTeam?.status === 'skipped' && out.redTeam.deferredByCap === true);
    const prior = seatsBox.input?.redTeamAdmission?.prior;
    if (admissionDeferred && seatsBox.priorRedTeamResult == null && prior == null) {
      try {
        io.clearRedTeamQueued({ repo: out.repo, pr: out.pr,
          head: seatsBox.input.loopPayload.findings.read.netBasis.rev });
      } catch (e) {
        io.log(`review-job ${out.sessionSlug}: red-team deferral status cleanup failed (${tail(e?.message ?? e, 300)})`);
      }
    } else {
      // A pre-model deferral restores failed evidence too, so a refunded retry stays eligible.
      // An unsuccessful effects retry must keep the durable clean pass eligible for recovery.
      const result = ruledOutcome ?? (admissionDeferred && prior ? prior.result
        : seatsBox.priorRedTeamResult != null && !['ran', 'resumed', 'failed'].includes(out.redTeam?.status)
          ? seatsBox.priorRedTeamResult : out.redTeam?.status === 'skipped'
            ? { status: 'skipped', ...(out.redTeam.policy ? { policy: out.redTeam.policy } : {}) }
            : out.redTeam?.status ?? null);
      // A cap or guard deferral (including a disabled switch) precedes the model call. Return this
      // admission's retry spend so the failed seat stays eligible once the cap, switch or transient read
      // clears. Deterministic skips (policy, no provider, no diff, result on head) keep the spend.
      const refundRetry = seatsBox.input?.redTeamAdmission?.retrySpent === true
        && admissionDeferred;
      io.redTeamStatus?.({ ...seatsBox.input, status: admissionDeferred && prior ? prior.status : 'finished', result,
        ...(seatsBox.input?.redTeamAdmission?.ruledResult && ruledOutcome?.status !== 'ran' ? { sendBack: true } : {}),
        ...(refundRetry ? { refundRetry: true } : {}) });
    }
  }
  else if (spec && seatsBox.input && !seatsBox.admissionFailed) {
    const loopPayload = seatsBox.input.loopPayload;
    if (isRealHead(loopPayload?.findings?.read?.netBasis?.rev)) io.redTeamStatus?.({ ...seatsBox.input, status: 'finished', result: 'not-owed' });
    else if (isRealHead(out.redTeamSpeculative?.head)) {
      const pinned = { ...loopPayload, findings: { ...loopPayload?.findings, read: { ...loopPayload?.findings?.read,
        netBasis: { ...loopPayload?.findings?.read?.netBasis, rev: out.redTeamSpeculative.head } } } };
      io.redTeamStatus?.({ ...seatsBox.input, loopPayload: pinned, status: 'finished', result: 'not-owed' });
    } else io.log('red-team (speculative) discard status not written: no real head; the stall sweep settles it');
  }
  // x1b8hlo — THE RED-TEAM GATE: a confirmed `broken` break on the live head goes back to the fixer (review:changes
  // through review-set-label, bounded by the round cap); a confirmed `degraded` one becomes a follow-up card. Same
  // containment as above: a crash is a status in `redTeamGate`, and it never accepts or clears anything.
  // A cap-deferred completion is contradictory evidence; keep it out of the gate even if
  // diagnostics fail. A skipped cap attempt still runs the gate over existing findings.
  if (out.redTeam && !redTeamCompletionDeferredByCap && typeof io.runRedTeamGate === 'function') {
    let gate;
    try { gate = io.runRedTeamGate({ pr: out.pr, repo: out.repo }); } catch (e) { gate = { status: 'error', reason: tail(e?.message ?? e, 300) }; }
    io.log(`review-job ${out.sessionSlug}: red-team gate — ${gate?.status ?? 'none'}${gate?.outcome ? ` → ${gate.outcome}` : ''}${gate?.reason ?? gate?.error ? ` (${gate.reason ?? gate.error})` : ''}`);
    out.redTeamGate = { status: gate?.status ?? null, outcome: gate?.outcome ?? null, ...(gate?.reason ?? gate?.error ? { reason: gate.reason ?? gate.error } : {}),
      ...(gate?.plan ? { sendBack: gate.plan.sendBack.length, card: gate.plan.card.length, advisory: gate.plan.advisory.length } : {}) };
  }
  if (!opts.redTeamOnly) {
    const decision = out.redTeamSpeculative?.decision;
    const discarded = decision === 'discard';
    io.log(`review-job ${out.sessionSlug}: speculative-red-team counters: started=${Number(Boolean(spec))} used=${Number(decision === 'finish')} discarded-infra=${Number(discarded && out.outcome === BLOCKED_ON_INFRA)} discarded-parked=${Number(discarded && out.outcome === 'parked')} discarded-bounced=${Number(discarded && out.outcome === 'bounced')} stale=${Number(decision === 'stale')} skipped-infra=${Number(Boolean(seatsBox.skippedInfra))}`);
  }
  out.timings.totalMs = io.now() - jobStartedAt;
  return out;
}

/** Shared setup after lane acquisition: no judge or red-team seat may use an unfetched head. */
export function prepareReviewArc(input, io) {
  try {
    const { head } = io.prepareLane(input);
    if (!isRealHead(head)) throw Error('missing pinned review head');
    return { head };
  } catch (e) {
    throw Error(`review lane setup failed: ${tail(e?.message ?? e, 300)}; inspect the PR head and retry`);
  }
}

/** R365 fix 5 — gate the added seats on the final head. Fail-open: any lookup problem runs the seats. */
function finalHeadSeatsGate(input, io) {
  let setting;
  try { setting = io.finalHeadSeatsSetting?.(); } catch { setting = null; }
  if (!setting) return { run: true, skip: false, reason: 'no final-head setting' };
  let d = decideFinalHeadSeats({ loopPayload: input.loopPayload, setting });
  // Only a potential final head needs supersession evidence. Off, definitive changes
  // (including shadow), and missing verdicts already have a decision without a lookup.
  if (d.reason === 'final head') {
    let liveHead = null;
    try { liveHead = io.liveHead?.({ pr: input.pr, repo: input.repo }) ?? null; } catch { liveHead = null; }
    d = decideFinalHeadSeats({ loopPayload: input.loopPayload, liveHead, setting });
  }
  if (d.reason !== 'final head' && d.reason !== 'final-head seats off') {
    io.log(`review-job: final-head seats (${setting.mode}): ${d.skip ? 'SKIP' : 'would skip (shadow, running)'} — ${d.reason}`);
  }
  return d;
}

/** An operator-pinned dispatch must refuse unknown or superseded live evidence. */
export const NO_EXPECTED_HEAD_OUTCOME = 'refused-no-expected-head';

/** Called under the job's PR claim, before any lane or model. A refused proof resumes today's review. */
function carryClearedHead({ evidence, expectedHead, pr, repo }, io) {
  try {
    const setting = io.carryAcrossClearedHeadSetting?.() ?? { value: 'off', source: 'default' };
    io.log(`review-job: carryAcrossClearedHead=${setting.value} (${setting.source})`);
    if (setting.value !== 'on') throw Error('carryAcrossClearedHead is off');
    const candidate = findClearedHeadCarriableVerdict({ ...evidence, pr });
    if (!candidate.carry) throw Error(candidate.reason);
    const { prior } = candidate, headSha = evidence.headSha, fromSha = prior.sha;
    if (expectedHead && expectedHead !== headSha) throw Error('expected head differs from live head');
    const priorPatchId = io.contributionPatchId({ sha: fromSha, repo });
    const patchId = io.contributionPatchId({ sha: headSha, repo });
    const decision = decideRebaseVerdictCarry({ setting: 'on', prior, priorPatchId, headPatchId: patchId });
    if (!decision.carry) throw Error(decision.reason);
    const allowed = status => status === null || (status?.status === 'finished' && !statusOwesPublication(status));
    const sourceStatus = io.readSourceRedTeamStatus({ repo, pr, head: fromSha });
    if (!allowed(sourceStatus)) throw Error('source red-team status unfinished or unpublished');
    const statusSnapshot = JSON.stringify(sourceStatus);
    const body = [buildVerdictCarriedMarker({ fromSha, toSha: headSha, patchId }),
      'Review verdict carried across an identical contribution.',
      prior.advisoryBody.replace(redTeamMarker(pr, fromSha), redTeamMarker(pr, headSha))].join('\n');
    if (!clearedHeadCarryPrecheck({ ...evidence, reviews: [], pr, fromSha, body })) throw Error('carry envelope precheck refused');
    const fresh = io.readCarryEvidence({ pr, repo });
    const current = findClearedHeadCarriableVerdict({ ...fresh, pr });
    if (fresh?.headSha !== headSha || !current.carry || current.prior.sha !== fromSha
      || current.prior.source.comment.id !== prior.source.comment.id || current.prior.source.commentIndex !== prior.source.commentIndex
      || current.prior.source.comment.body !== prior.source.comment.body) throw Error('carry evidence changed at write boundary');
    const reviews = io.readCarryReviews({ repo, pr });
    if (!Array.isArray(reviews) || laterReviewHold(reviews)) throw Error('formal reviews unreadable or holding');
    const status = io.readSourceRedTeamStatus({ repo, pr, head: fromSha });
    if (!allowed(status) || JSON.stringify(status) !== statusSnapshot) throw Error('source red-team status changed at write boundary');
    if (!clearedHeadCarryPrecheck({ ...fresh, reviews, pr, fromSha, body })) throw Error('boundary carry envelope precheck refused');
    io.markCarriedCheckOwed({ pr, repo, headSha });
    let confirmedPost = true;
    try { io.postCarryComment({ pr, repo, body }); }
    catch (error) {
      const posted = io.readCarryEvidence({ pr, repo });
      if (!Array.isArray(posted?.comments) || !posted.comments.some(c => c?.body === body && isTrustedMarkerAuthor(c))) throw error;
      confirmedPost = false;
      io.log('review-job: carry post outcome uncertain; exact body found, carried check remains owed');
    }
    let checkPublished = false;
    if (confirmedPost) {
      try {
        const published = io.publishCarriedCheck({ pr, repo, headSha });
        checkPublished = published?.ok === true;
        if (!checkPublished) throw Error(published?.reason ?? 'unknown publication outcome');
      } catch (error) { io.log(`review-job: carried check not published (${tail(safeErrorText(error).replace(/[\x00-\x1f\x7f-\x9f]/g, ' '), 300)})`); }
    }
    io.log(`review-job: red-team result carried ${fromSha.slice(0, 12)}->${headSha.slice(0, 12)} under the live head's human clearance (patch-id ${patchId.slice(0, 12)}); no restamp, no review`);
    return { outcome: 'carried', fromSha, headSha, patchId, checkPublished, via: 'cleared-head' };
  } catch (error) {
    io.log(`review-job: cleared-head carry not applied (${tail(safeErrorText(error).replace(/[\x00-\x1f\x7f-\x9f]/g, ' '), 300)}) — normal review`);
    return null;
  }
}

function runReviewArc({
  pr, repo, expectedHead, reviewModel = null, redTeamOnly = false, redTeamMode = 'fresh', carryOnly = false, ruledRerun, preferLane = null, laneWaitMs = REVIEW_JOB_LANE_WAIT_MS, loopTimeoutMs = resolveLoopTimeoutMs(), pid = process.pid, onSessionSlug,
} = {}, io, seatsBox = {}) {
  const planned = planReviewDispatch({ pr, repo });
  const slug = planned.sessionSlug;
  onSessionSlug?.(slug);
  loopTimeoutMs = boundedLoopTimeoutMs(loopTimeoutMs, io.log);
  const t0 = io.now();
  const timings = { acquireMs: null, loopMs: null, totalMs: 0 };
  const result = (fields) => ({
    pr: planned.pr, repo: planned.repo, sessionSlug: slug, lanePath: null, verdict: null, loopOutcome: null, runId: null,
    label: null, ...fields, timings: { ...timings, totalMs: io.now() - t0 },
  });

  // The job asks again at its own start, before the slot, the lane and any AI seat (review and red team alike).
  const owner = typeof io.readRequestOwner === 'function' ? io.readRequestOwner({ pr: planned.pr, repo: planned.repo }) : 'unknown';
  if (owner !== 'ours') {
    io.log(`review-job ${slug}: refused — ${owner === 'unknown' ? 'whose request this is could not be read' : OWN_REQUESTS_ONLY}`);
    return result({ outcome: `refused-${owner === 'unknown' ? 'owner-unread' : 'not-our-request'}`, refused: true });
  }

  const record = { slug, pr: planned.pr, repo: planned.repo, pid, startedAt: new Date(t0).toISOString(), cwd: io.root };
  const claim = io.claim(slug, record);
  if (!claim.ok) {
    io.log(`review-job ${slug}: refused — a live job (pid ${claim.heldBy}) already holds this PR's slot`);
    return result({ outcome: 'refused-live-job', refused: true });
  }

  let tel = null;
  let root = null;
  try {
    tel = recorderFor({ kind: 'review', pr: planned.pr, attributes: { pr: planned.pr, repo: planned.repo, sessionSlug: slug, mode: 'job' } });
    setActiveRecorder(tel);
    root = tel.startRoot({ pr: planned.pr, repo: planned.repo, mode: 'job' });
  } catch { tel = null; root = null; }
  const span = (name) => { try { return root ? root.child(name) : null; } catch { return null; } };

  let classified = null;
  let lanePath = null;
  try {
    const prev = io.readPrevCompletion(slug);
    seatsBox.prevCompletion = prev;
    if (!redTeamOnly) io.report({ session: slug, kind: 'review', pr: String(planned.pr), repo: planned.repo, status: 'started', timeoutMs: loopTimeoutMs });
    if (!redTeamOnly && !carryOnly && typeof io.carryHumanClearance === 'function') {
      try {
        const carry = io.carryHumanClearance({ pr: planned.pr, repo: planned.repo });
        if (carry?.carried) {
          const { fromSha, toSha: headSha, fingerprint } = carry.carried;
          io.log(`review-job: human clearance carried ${fromSha}->${headSha} fingerprint ${fingerprint.slice(0, 12)}`);
          classified = { outcome: 'carried', fromSha, headSha, fingerprint };
          return result(classified);
        }
        if (carry?.reason) {
          const reason = tail(safeErrorText(carry.reason).replace(/[\x00-\x1f\x7f-\x9f]/g, ' '), 300);
          io.log(`review-job ${slug}: human clearance not carried (${reason}) — normal review`);
        }
      } catch (e) {
        const reason = tail(safeErrorText(e).replace(/[\x00-\x1f\x7f-\x9f]/g, ' '), 300);
        io.log(`review-job ${slug}: human clearance carry unavailable (${reason}) — normal review`);
      }
    }
    let carryReason = 'no proven identical contribution to carry', carryRestamp;
    if (!redTeamOnly && typeof io.carryAcrossRebaseSetting === 'function') {
      try {
        const setting = io.carryAcrossRebaseSetting();
        io.log(`review-job: carryAcrossRebase=${setting.value} (${setting.source})`);
        if (setting.value === 'on') {
          const evidence = io.readCarryEvidence({ pr: planned.pr, repo: planned.repo });
          if (!/^[0-9a-f]{40}$/.test(evidence?.headSha ?? '') || !Array.isArray(evidence?.comments)) throw Error('carry evidence unreadable');
          const readLive = () => { const live = io.readCarryEvidence({ pr: planned.pr, repo: planned.repo });
            if (carryOnly) {
              const state = io.readMergeOnlyCarryState?.({ pr: planned.pr, repo: planned.repo, head: expectedHead });
              const refusal = mergeOnlyCarryStateRefusal(state);
              if (refusal) throw Error(refusal);
            }
            return { ...live, reviews: typeof io.readCarryReviews === 'function' ? io.readCarryReviews({ pr: planned.pr, repo: planned.repo }) : live?.reviews }; };
          let move, ownBody;
          if (carryOnly) {
            const setting = io.mergeOnlyCarrySetting?.(); io.log(`review-job: mergeOnlyCarry=${setting?.value} (${setting?.source})`);
            if (setting?.value !== 'on') throw Error('mergeOnlyCarry is off or unreadable');
            if (typeof io.revokeCarryRestamp !== 'function') throw Error('carry restamp revocation unavailable');
            if (expectedHead !== evidence.headSha) throw Error('head changed after planning');
            const live = readLive();
            if (live.headSha !== expectedHead || !mergeOnlyCarryAllowed(live) || laterReviewHold(live.reviews)) throw Error('live carry evidence unreadable or holding');
            Object.assign(evidence, live);
            move = io.mergeOnlyMove?.({ fromSha: latestAcceptRecord(evidence.comments)?.sha, toSha: evidence.headSha, repo: planned.repo });
            if (move?.ok !== true) throw Error(move?.reason ?? 'merge-only proof unavailable');
          }
          const prior = findCarriableVerdict({ ...evidence, pr: planned.pr, repo: planned.repo, move });
          // Read before any write, so the job's own restamp and envelope can be told apart from later records.
          const plannedBodies = new Set(evidence.comments.map(c => c?.body));
          const basis = carryBasis({ ...evidence, pr: planned.pr, repo: planned.repo, move });
          const ownWrite = c => isTrustedMarkerAuthor(c) && (c.body === ownBody || (!plannedBodies.has(c.body)
            && /^📌 review — acceptance re-stamped after a rebase \(no new review\)/.test(c.body ?? '') && latestAcceptRecord([c])?.sha === evidence.headSha));
          // Right before each write: read everything again and ask the function that planned the carry.
          const recheck = () => {
            const live = readLive(), changed = () => { throw Error('live carry evidence changed or holding'); };
            if (!Array.isArray(live.comments)) changed();
            if (carryOnly) {
              // Apply the source provenance rule used by findCarriableVerdict here too. A bare
              // card-queued gate is valid carry evidence even though the general approval guard holds it.
              const comments = live.comments.filter(c => !(isTrustedMarkerAuthor(c)
                && (c.body === ownBody || (!String(c.body ?? '').split('\n').some(isLaterVerdictBody)
                  && informationalProvenance(c.body, prior.sha, planned.pr))))
                && !isHeadBoundNote(c, { oldHead: prior.sha, pr: planned.pr, repo: planned.repo }));
              // A restamp is not a new review: holds between source acceptance and restamp still stand.
              const record = latestAcceptRecord(comments, live.reviews, { sha: prior.sha });
              if (!mergeOnlyCarryAllowed(live) || !record || record.sha !== prior.sha || record.laterVerdict || record.laterBodyDerivedHold) changed();
              if (laterReviewHold(live.reviews)) changed();
            } else if (typeof io.readCarryReviews === 'function' && (!Array.isArray(live.reviews) || laterReviewHold(live.reviews))) changed();
            const now = carryBasis({ comments: live.comments.filter(c => !ownWrite(c)), headSha: live.headSha,
              pr: planned.pr, repo: planned.repo, move, unedited: live.unedited });
            if (live.headSha !== evidence.headSha || basis === null || now !== basis) changed();
          };
          if (prior) {
            const priorPatchId = io.contributionPatchId({ sha: prior.sha, repo: planned.repo });
            const headPatchId = io.contributionPatchId({ sha: evidence.headSha, repo: planned.repo });
            const decision = decideRebaseVerdictCarry({ setting: setting.value, prior, priorPatchId, headPatchId });
            if (decision.carry) {
              // #6606: carry only a result the live publisher accepts once re-keyed to this head (the same predicate),
              // decided before any restamp, owed marker or comment. Anything else re-reviews instead of stranding.
              const carriedAdvisory = prior.advisoryBody
                ? prior.advisoryBody.replace(redTeamMarker(planned.pr, prior.sha), redTeamMarker(planned.pr, evidence.headSha)) : null;
              if (!isPublishableRedTeamResult(parseRedTeamComment(carriedAdvisory)))
                throw Error('carried red-team result is not publishable on the new head');
              recheck();
              const restamp = { pr: planned.pr, repo: planned.repo, newHead: evidence.headSha,
                reason: `${decision.reason}; from ${prior.sha}; patch-id ${headPatchId}${carryOnly ? `; carry-attempt ${randomUUID()}` : ''}` };
              // From here a refusal takes the restamp back; the reason line identifies this attempt.
              carryRestamp = restamp;
              const stamped = io.restampVerdict(restamp);
              if (!stamped?.ok) throw Error(`restamp refused: ${stamped?.reason ?? 'unknown error'}`);
              // Carry only the gate decisions made on the result being carried, named by that result (PR #5482).
              const decided = prior.advisory ? liveResultGateState(evidence.comments, planned.pr, prior.sha) : null;
              const gate = !decided ? prior.gateOutcomes.map(outcome => redTeamGateMarker(planned.pr, evidence.headSha, outcome))
                : decided.resultId !== redTeamResultId(prior.advisory) ? []
                  : [...decided.outcomes].map(outcome => redTeamGateMarker(planned.pr, evidence.headSha, outcome, decided.resultId));
              const body = [...gate, buildVerdictCarriedMarker({ fromSha: prior.sha, toSha: evidence.headSha, patchId: headPatchId }),
                'Review verdict carried across an identical contribution.',
                carriedAdvisory].join('\n'); // Keep the reason in the separate restamp comment; the envelope must remain exact.
              // #6606: mark the check owed BEFORE the comment. Recovery skips a head whose result is on it, so a crash
              // between the comment and the publication must still leave a marker for the retry to find.
              recheck(); try { io.markCarriedCheckOwed?.({ pr: planned.pr, repo: planned.repo, headSha: evidence.headSha }); }
              catch (error) { if (carryOnly) throw error; io.log(`review-job ${slug}: carried-check retry marker not written (${tail(safeErrorText(error).replace(/[\x00-\x1f\x7f-\x9f]/g, ' '), 300)})`); }
              recheck(); ownBody = body;
              carryRestamp.ownBody = body;
              const posted = io.postCarryComment({ pr: planned.pr, repo: planned.repo, body });
              if (posted?.ok === false) throw Error('carry comment refused');
              // The source may have changed during the write: ask again, and take the carry back if it did.
              recheck();
              let checkPublished = false;
              try {
                const published = io.publishCarriedCheck({ pr: planned.pr, repo: planned.repo, headSha: evidence.headSha });
                checkPublished = published?.ok === true;
                if (!checkPublished) io.log(`review-job ${slug}: carried check not published (${tail(safeErrorText(published?.reason ?? 'unknown error').replace(/[\x00-\x1f\x7f-\x9f]/g, ' '), 300)})`);
              } catch (error) {
                io.log(`review-job ${slug}: carried check not published (${tail(safeErrorText(error).replace(/[\x00-\x1f\x7f-\x9f]/g, ' '), 300)})`);
              }
              classified = { outcome: 'carried', fromSha: prior.sha, headSha: evidence.headSha, patchId: headPatchId, checkPublished };
              return result(classified);
            }
          } else if (!carryOnly) {
            classified = carryClearedHead({ evidence, expectedHead, pr: planned.pr, repo: planned.repo }, io);
            if (classified) return result(classified);
          }
        }
      } catch (e) { carryReason = tail(safeErrorText(e).replace(/[\x00-\x1f\x7f-\x9f]/g, ' '), 300);
        if (carryRestamp) {
          try {
            const revoked = io.revokeCarryRestamp(carryRestamp);
            if (revoked?.ok !== true) throw Error('carry restamp revocation unconfirmed; inspect the PR before retrying');
          } catch (error) { carryReason += `; ${tail(safeErrorText(error).replace(/[\x00-\x1f\x7f-\x9f]/g, ' '), 300)}`; }
        }
        if (!carryOnly) io.log(`review-job ${slug}: verdict carry unavailable (${carryReason}) — normal review`); }
    }
    if (carryOnly) { io.log(`review-job ${slug}: merge-only carry refused (${carryReason}) — fresh review and red team owed`);
      classified = { outcome: 'carry-refused', reason: carryReason }; return result(classified); }

    // Still waiting for the refused provider and this hour's try is not due: take no lane and start no seat.
    const held = !redTeamOnly && prev?.outcome === 'waiting-provider' ? io.codexLimitHold?.() : null;
    if (held && !held.attemptDue && (!expectedHead || !prev.head || prev.head === expectedHead)) {
      classified = { outcome: 'waiting-provider', verdict: null, loopOutcome: null, runId: prev.runId ?? null,
        provider: 'codex', reason: held.reason, retryAt: new Date(held.nextAttemptAt).toISOString(), head: prev.head ?? null, label: held.reason };
      io.log(`review-job ${slug}: waiting for provider: codex — ${held.reason}; next attempt at ${classified.retryAt}`);
      return result({ ...classified });
    }

    // NO pre-release of this slug's lease. The job slot above proves no live JOB owns the slug, but not that no
    // live SESSION does (the `--mode=session` path, or a session dispatched just before a switch-over and not yet
    // in `claude agents --json`) — releasing by slug here would pull a lane out from under it. Live-caught on the
    // daemon overlay 2026-09-25. A killed job's leftover lease is the lane pool's own reaper's job (#2748).
    const actorId = io.newActorId();
    io.log(`review-job ${slug}: actor ${actorId}; acquiring a lane (wait ≤ ${laneWaitMs}ms)`);
    const acquireSpan = span('lane.acquire');
    const tA = io.now();
    let acq;
    if (Number.isInteger(preferLane) && preferLane > 0) {
      acq = io.acquireLane({ laneRepo: planned.laneRepo, slug, actorId, lane: preferLane, waitMs: 0 });
      if (!acq.lanePath) io.log(`review-job ${slug}: preferred lane-${preferLane} not taken (${acq.error || 'unavailable'}) — falling back to auto-pick`);
      else io.log(`review-job ${slug}: preferred lane-${preferLane} acquired at ${acq.lanePath}`);
    }
    if (!acq?.lanePath) acq = io.acquireLane({ laneRepo: planned.laneRepo, slug, actorId, waitMs: laneWaitMs });
    timings.acquireMs = io.now() - tA;
    if (!acq.lanePath) {
      const d = nextLaneDeferral(prev);
      classified = { outcome: d.outcome, verdict: null, loopOutcome: null, runId: null, label: d.label };
      try { acquireSpan?.fail(new Error(acq.error || 'no free lane'), { outcome: d.outcome }); } catch { /* telemetry never throws */ }
      io.log(`review-job ${slug}: no lane (${acq.error || 'pool full'}) — ${d.outcome} (${d.label}); the next tick retries`);
      return result({ ...classified });
    }
    try { acquireSpan?.ok({ lanePath: acq.lanePath }); } catch { /* telemetry */ }
    lanePath = acq.lanePath;
    io.updateRecord({ ...record, cwd: lanePath, actorId });

    const { head } = prepareReviewArc({ pr: planned.pr, repo: planned.repo, lanePath }, io);
    const finishArc = input => {
      const refusal = expectedHeadRefusal(expectedHead, { pr: planned.pr, repo: planned.repo }, io);
      if (refusal) { classified = refusal; return result({ ...refusal, lanePath }); }
      seatsBox.laneHead = head;
      // Both modes persist and verify admission while the job claim still excludes another writer.
      if (input && redTeamOwedFor(input.loopPayload) && (seatsBox.speculative || typeof io.runRedTeam === 'function')) {
        try {
          const queued = io.redTeamStatus({ ...input, status: 'queued',
            ...(seatsBox.acceptedAt !== undefined ? { acceptedAt: seatsBox.acceptedAt } : {}),
            ...(seatsBox.ownLabelProof ? { ownLabelProof: true } : {}),
            ...(seatsBox.speculative ? { speculativePid: seatsBox.speculative.pid } : {}) });
          seatsBox.priorRedTeamResult = queued?.priorResult;
          if (input.redTeamMode && queued?.redTeamAdmission) input = { ...input, redTeamAdmission: queued.redTeamAdmission };
        } catch (e) {
          if (redTeamOnly) throw e;
          seatsBox.admissionFailed = true;
          io.log(`review-job ${slug}: queued red-team status write failed (${tail(e?.message ?? e, 300)})`);
        }
      }
      seatsBox.input = input;
      return result({ ...classified, lanePath });
    };
    if (redTeamOnly) {
      if (redTeamMode === 'auto') {
        const mode = io.planRedTeamMode({ pr: planned.pr, repo: planned.repo, head });
        redTeamMode = ['fresh', 'resume'].includes(mode) ? mode : 'fresh';
      }
      if (!['fresh', 'resume'].includes(redTeamMode)) throw Error('unknown red-team mode; inspect recovery settings before retrying');
      const stored = io.readRedTeamOnlyPayload({ pr: planned.pr, repo: planned.repo, head });
      let loopPayload = withoutOperatorClearedHead(stored?.loopPayload);
      if (stored?.carryConflict) {
        classified = { outcome: 'red-team-not-owed', reason: 'later review supersedes the carry' };
        return result({ ...classified, lanePath });
      }
      let cardOnlyRecovery = false;
      const movedCardOnly = redTeamMode === 'fresh' && stored?.head === head && cardOnlyHeadMoveCandidate(stored, head);
      const pendingCardOnly = redTeamMode === 'fresh' && stored?.head === head
        && (!redTeamOwedFor(loopPayload) || loopPayload?.carriedFrom != null)
        && cardOnlySkipSettlementCandidate(stored, head);
      // Re-prove at execution: planner evidence may have changed since dispatch. Never run
      // a model against the old read; this path only settles the card-only policy exemption.
      if (movedCardOnly
        && io.proveCardOnlyHeadMove?.({ fromSha: loopPayload.findings.read.netBasis.rev, toSha: head, lanePath })?.ok === true) {
        cardOnlyRecovery = true;
        // This head was proved eligible for settlement, not read by the panel. Retain
        // the original review in its run/status and never copy its verdict onto this head.
        loopPayload = { ...loopPayload, carriedFrom: loopPayload.carriedFrom ?? loopPayload.findings.read.netBasis.rev,
          verdict: null, findings: { ...loopPayload.findings,
          read: { ...loopPayload.findings.read, netBasis: { ...loopPayload.findings.read.netBasis, rev: head } } } };
      }
      // A prior carry may have persisted this head before its policy comment failed.
      // Non-accept payloads can retry that settlement, but must never reach a model.
      if (pendingCardOnly) {
        cardOnlyRecovery = true;
        loopPayload = { ...loopPayload, carriedFrom: loopPayload.carriedFrom ?? head, verdict: null };
      }
      const pinned = stored?.head === head && loopPayload?.findings?.read?.netBasis?.rev === head;
      if (pinned && !cardOnlyRecovery && loopPayload.carriedFrom == null && !redTeamOwedFor(loopPayload)) {
        try {
          if (typeof io.readSourceRedTeamStatus === 'function' && typeof io.readRedTeamAcceptEvidence === 'function') {
            const fresh = io.readRedTeamAcceptEvidence({ repo: planned.repo, pr: planned.pr });
            let proof = fresh?.headSha === head && trustedAcceptProof({ loopPayload, head,
              comments: fresh.comments, reviews: fresh.reviews, labels: fresh.labels });
            const key = { repo: planned.repo, pr: planned.pr, head };
            const prior = io.readSourceRedTeamStatus(key);
            let ownStaleProof = false;
            if (!proof && fresh?.headSha === head && soleReviewingLabelOwner({ slug, pr: planned.pr, repo: planned.repo }, io)) {
              const candidate = trustedAcceptProof({ loopPayload, head, comments: fresh.comments, reviews: fresh.reviews,
                labels: withoutOwnReviewingLabel(fresh.labels, true) });
              const witness = candidate && io.readSourceRedTeamWitness?.(key);
              const times = { head, acceptedAt: candidate?.acceptedAt, now: io.now(), probe: io.recoveryProbe };
              // With no writer, the persisted review must itself prove it applied
              // this head's acceptance before we exempt our reviewing label.
              const accepts = Object.values(witness?.newest?.effects ?? {}).filter(effect =>
                effect?.type === 'review.label-swap' && effect.payload?.to === 'accepted'
                && effect.payload.reviewedHead === head && effect.status === 'applied' && effect.result?.ok === true);
              const appliedAccept = typeof witness?.newest?.id === 'string'
                && accepts.length === 1 && typeof accepts[0].key === 'string' && accepts[0].key.length > 0;
              if (candidate && (staleNotOwedWitness(witness, times)
                || appliedAccept && noRedTeamStateRefusal(witness, times) === null)) {
                proof = candidate;
                ownStaleProof = true;
              }
            }
            if (proof) {
              if (ownStaleProof || prior == null || staleNotOwedWitness(io.readSourceRedTeamWitness?.(key), { head, acceptedAt: proof.acceptedAt, now: io.now(), probe: io.recoveryProbe })
                || trustedAcceptFailedSource(loopPayload, prior, head)) {
                loopPayload = { ...loopPayload, trustedAcceptHead: head };
                seatsBox.acceptedAt = proof.acceptedAt;
                if (ownStaleProof) seatsBox.ownLabelProof = true;
              }
            }
          }
        } catch (error) {
          io.log(`review-job ${slug}: trusted-accept evidence unreadable; keeping hold (${safeErrorText(error)})`);
        }
      }
      // An operator clearance on this exact head, re-proven here, owes one pass on a head with no red-team state, and
      // lets that pass be finished (published or recovered). The recovery rules refuse a second run. A clearance that is
      // also a trusted accept goes this way, so its pass can be finished too.
      if (pinned && !cardOnlyRecovery
        && typeof io.readRedTeamAcceptEvidence === 'function' && typeof io.readSourceRedTeamWitness === 'function') {
        try {
          const key = { repo: planned.repo, pr: planned.pr, head };
          const witness = io.readSourceRedTeamWitness(key);
          if (operatorClearanceStands({ witness, live: io.readRedTeamAcceptEvidence({ repo: planned.repo, pr: planned.pr }),
            pr: Number(planned.pr), head, read: loopPayload, ownsLabel: () => soleReviewingLabelOwner({ slug, pr: planned.pr, repo: planned.repo }, io) })
            && clearedPassStateRefusal(witness, head) === null) {
            const { trustedAcceptHead: _trusted, ...rest } = loopPayload;
            loopPayload = { ...rest, operatorClearedHead: head };
          }
        } catch (error) {
          io.log(`review-job ${slug}: operator-clearance evidence unreadable; keeping hold (${safeErrorText(error)})`);
        }
      }
      if (!pinned || (!cardOnlyRecovery && (loopPayload?.carriedFrom != null || !redTeamOwedFor(loopPayload)))) {
        classified = { outcome: 'red-team-not-owed', reason: pinned ? 'stored review does not owe a red team' : 'stored review does not match live head' };
        return result({ ...classified, lanePath });
      }
      // Refuse before finishArc can persist admission; a missing commit must leave recovery retryable.
      const refuse = reason => {
        classified = { outcome: 'red-team-fetch-refused', refused: true, reason };
        io.log(`review-job ${slug}: refused — ${reason}`);
        return result({ ...classified, lanePath });
      };
      try {
        const fetched = io.fetchRedTeamHead({ lanePath, repo: planned.repo, pr: planned.pr, head });
        if (fetched?.head !== head) throw Error('pinned red-team head mismatch');
      } catch {
        return refuse('reviewed head could not be fetched into the lane; retry next tick');
      }
      if (cardOnlyRecovery) {
        // Historical provenance cannot authorize today's policy. Resolve after the
        // potentially slow proof/fetch, before admission writes or settlement.
        let skipCardOnly = false;
        try { skipCardOnly = io.redTeamSkipCardOnlySetting?.() === true; } catch { /* fail closed */ }
        if (!skipCardOnly) {
          classified = { outcome: 'red-team-not-owed', reason: 'live card-only skip policy is disabled or unreadable' };
          return result({ ...classified, lanePath });
        }
        // Carry publication owns its journal, compatibility status, label and comment while
        // this job still holds the lane/claim. It never enters queued model admission.
        const redTeam = { status: 'skipped', policy: 'card-only', reason: 'red team skipped: card-only' };
        const settled = io.settleRedTeamSkip({ repo: planned.repo, pr: planned.pr, head, readHead: head,
          redTeam, carry: { loopPayload, lanePath } });
        classified = { outcome: 'red-team-only' };
        return result({ ...classified, lanePath, redTeam: { ...redTeam, ...settled } });
      }
      classified = { outcome: 'red-team-only' };
      return finishArc({ pr: planned.pr, repo: planned.repo, lanePath, loopPayload, slug, redTeamMode, ...(ruledRerun ? { ruledRerun } : {}) });
    }

    // Card xbizuci — `review.speculativeRedTeam`: start the red team NOW, beside the loop. It waits for the loop's
    // `read` (the sink below) and runs on exactly that head and diff while the jurors judge; `runReviewJob` keeps it
    // only if the review accepts. Starting it can never fail the review: a failed start is the sequential order.
    seatsBox.speculative = null;
    if (seatsBox.speculativeEnabled && typeof io.startSpeculativeRedTeam === 'function') {
      try {
        seatsBox.checkingInfra = true;
        const [prior] = markSelfReportedDone([{ name: slug, state: 'working', startedAt: 0, sessionId: seatsBox.prevCompletion?.sessionId }],
          () => seatsBox.prevCompletion, io.now());
        const block = prior.awaitingInfraCooloff ? 'review infra cooloff'
          : io.codexLimitHold?.() ? 'codex usage limit hold'
          : io.reviewInfraBlock?.({ pr: planned.pr, repo: planned.repo, slug });
        if (block) {
          seatsBox.skippedInfra = true;
          io.log(`review-job ${slug}: speculative red team skipped — infra block (retry after fresh eligible state)`);
        } else {
          seatsBox.checkingInfra = false;
          seatsBox.speculative = io.startSpeculativeRedTeam({ pr: planned.pr, repo: planned.repo, lanePath, slug, waitMs: loopTimeoutMs });
        }
        if (seatsBox.speculative) io.log(`review-job ${slug}: red team started speculatively (pid ${seatsBox.speculative.pid}) beside the review loop`);
      } catch (e) {
        if (seatsBox.checkingInfra) seatsBox.skippedInfra = true;
        io.log(`review-job ${slug}: speculative red team did not start (${tail(e?.message ?? e, 200)}) — sequential order`);
        seatsBox.speculative = null;
      }
    }
    if (seatsBox.concurrentEnabled && typeof io.startSpeculativeSeats === 'function') {
      try {
        const [prior] = markSelfReportedDone([{ name: slug, state: 'working', startedAt: 0, sessionId: seatsBox.prevCompletion?.sessionId }],
          () => seatsBox.prevCompletion, io.now());
        const blocked = prior.awaitingInfraCooloff || io.codexLimitHold?.() || io.reviewInfraBlock?.({ pr: planned.pr, repo: planned.repo, slug });
        if (!blocked) seatsBox.concurrent = io.startSpeculativeSeats({ pr: planned.pr, repo: planned.repo, lanePath, slug,
          waitMs: loopTimeoutMs, readSink: seatsBox.speculative?.readSink });
      } catch (e) { io.log(`review-job ${slug}: concurrent added seats did not start (${tail(e?.message ?? e, 200)}) — sequential order`); }
    }
    io.log(`review-job ${slug}: running review-loop-cli in ${lanePath}`);
    const loopSpan = span('review.loop');
    const tL = io.now();
    const loop = io.runLoop({ pr: planned.pr, repo: planned.repo, lanePath, actorId, timeoutMs: loopTimeoutMs, readSink: seatsBox.speculative?.readSink ?? seatsBox.concurrent?.readSink ?? null,
      ...(reviewModel ? { reviewModel } : {}) });
    if (seatsBox.speculative) seatsBox.speculative.loopFinishedAt = io.now();
    timings.loopMs = io.now() - tL;
    const parsed = parseReviewLoopStdout(loop.stdout);
    if (loop.timedOut) {
      classified = { outcome: BLOCKED_ON_INFRA, verdict: null, loopOutcome: null, runId: parsed?.runId ?? null, label: `review-loop timed out after ${loopTimeoutMs}ms` };
    } else if (parsed) {
      // #3647 — classify what the loop PRINTED even on a non-zero exit: a finished review whose secondary
      // filing step failed is still that review's real outcome.
      // THE REAL ERROR, NEVER SILENT: a loop that stopped before judging prints `{stopped, error}` (e.g.
      // `step-refused` + the refusal text). The label used to be only `exit 1`, and the added-seats arc then
      // reported "printed no diff" — the outage of 2026-10-03 hid its cause for hours.
      classified = { ...classifyReviewLoopOutcome(parsed), label: loopFailureLabel(parsed, loop.status) };
      if (classified.outcome === 'waiting-provider') classified = { ...classified, head, label: classified.reason };
    } else {
      classified = {
        outcome: BLOCKED_ON_INFRA, verdict: null, loopOutcome: null, runId: null,
        label: `review-loop exit ${loop.status}: ${tail(crashLabelFromLoop(loop), 300)}`.slice(0, 500),
      };
    }
    try {
      if (classified.outcome === BLOCKED_ON_INFRA) loopSpan?.fail(new Error(classified.label || 'blocked-on-infra'), { outcome: classified.outcome });
      else loopSpan?.ok({ outcome: classified.outcome, verdict: classified.verdict, loopOutcome: classified.loopOutcome, runId: classified.runId });
    } catch { /* telemetry */ }
    if (classified.outcome === BLOCKED_ON_INFRA && classified.label) io.log(`review-job ${slug}: loop error — ${classified.label}`);
    io.log(`review-job ${slug}: loop finished in ${timings.loopMs}ms — ${classified.outcome} (verdict ${classified.verdict ?? '-'}, loop ${classified.loopOutcome ?? '-'}, run ${classified.runId ?? '-'})`);
    // #4194 — hand the added seats what they need; they run in `runReviewJob` once this arc has fully finished.
    // A waiting review judged nothing: no added seats and no red team run on it.
    return finishArc(parsed && !loop.timedOut && classified.outcome !== 'waiting-provider' ? { pr: planned.pr, repo: planned.repo, lanePath, loopPayload: parsed, slug } : null);
  } catch (e) {
    classified = { outcome: BLOCKED_ON_INFRA, verdict: null, loopOutcome: null, runId: null, label: tail(e?.message ?? e, 500) };
    io.log(`review-job ${slug}: crashed — ${classified.label}`);
    return result({ ...classified, lanePath });
  } finally {
    const done = classified ?? { outcome: BLOCKED_ON_INFRA, label: 'review-job exited without an outcome' };
    if (done.reason === 'juror-timeout') {
      try { io.writeEnded({ slug, pid }, { ...done, reviewModel: reviewModel ?? null }); }
      catch (e) { io.log(`review-job ${slug}: FAILED to write timeout ended record — ${tail(e?.message ?? e, 200)}`); }
    }
    try {
      if (!redTeamOnly) io.report({
        session: slug, pr: String(planned.pr), repo: planned.repo, status: 'done', outcome: done.outcome,
        ...(done.loopOutcome ? { verdict: done.loopOutcome } : {}),
        ...(done.runId ? { runId: done.runId } : {}),
        ...(done.label ? { label: String(done.label).slice(0, 500) } : {}),
        ...(done.retryAt ? { retryAt: done.retryAt, ...(done.head ? { head: done.head } : {}) } : {}),
      });
    } catch (e) { io.log(`review-job ${slug}: FAILED to write the done completion record — ${tail(e?.message ?? e, 200)}`); }
    if (lanePath) { try { io.releaseLane(slug); } catch { /* reported by the lane pool's own reaper */ } }
    try { io.unclaim(slug, pid); } catch { /* a stale record is pruned by pid next read */ }
    try { tel?.closeRoot({ outcome: done.outcome, label: done.label ?? null, attributes: { verdict: done.verdict ?? null, runId: done.runId ?? null } }); } catch { /* telemetry */ }
  }
}

// ── THE DISPATCH (what the daemon calls) ───────────────────────────────────────────────────────────────────────

/** Bounded diagnostic evidence. Only ENOENT proves absence; other failures retain the evidence. */
function readSeatTimeoutRecord(slug, dir, kind, fs) {
  let fd;
  try {
    // A FIFO must not block before fstat can reject the opened descriptor.
    fd = fs.openSync(diagnosticPath(slug, dir, kind), constants.O_RDONLY | constants.O_NONBLOCK);
    const stat = fs.fstatSync(fd);
    if (!stat.isFile() || stat.size > 64 * 1024) throw Error('diagnostic record is not a bounded regular file');
    const bytes = Buffer.alloc(64 * 1024 + 1);
    const count = fs.readSync(fd, bytes, 0, bytes.length, 0);
    if (count > 64 * 1024 || count !== stat.size) throw Error('diagnostic record oversized or changed while reading');
    const record = JSON.parse(bytes.subarray(0, count).toString('utf8'));
    if (!record || typeof record !== 'object' || Array.isArray(record)
      || kind === 'escalation' && consumedRunKeys(record) === null) throw Error('malformed diagnostic record');
    return { state: 'ok', record };
  } catch (error) {
    return error.code === 'ENOENT' ? { state: 'absent' } : { state: 'read-failed', reason: 'diagnostic record unreadable or malformed' };
  } finally { if (fd !== undefined) fs.closeSync(fd); }
}

function writeSeatTimeoutEscalation(slug, dir, record, { final = false } = {}) {
  const path = diagnosticPath(slug, dir, 'escalation');
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  try {
    writeFileSync(tmp, `${JSON.stringify(record, null, 2)}\n`);
    renameSync(tmp, path);
  } finally { rmSync(tmp, { force: true }); }
  // Exactly one history row per attempt, after the pid is known (or a failed spawn is established).
  if (final) appendFileSync(join(dirname(path), 'seat-timeout-escalations.jsonl'), `${JSON.stringify(record)}\n`);
}

/**
 * Start ONE review job for `repo#pr`, detached, and return at once — the daemon never waits on a review. Same
 * guards as the session path (`planReviewDispatch`, `assertNotALaneCheckout`, `assertMainNotStale`), plus two
 * of its own: a live job already on this PR refuses (belt to reconcile's braces), and a PR in the lane
 * cool-off is skipped. The child's env carries the GitHub App `gh` shim on `PATH` (the same override
 * `review-dispatch.mjs` hands a session through `--settings`), so every `gh` call the loop makes reads the fresh
 * shared token.
 * @returns {{mode:'job', pr:number, repo:string, sessionSlug:string, agentId:null, jobPid:(number|null),
 *   logPath:string, skipped?:string}}
 */
export function dispatchReviewJob({
  careLevel = 'none', scopePaths = [], escalationReason = [],
  leaseHeld = () => true,
  ciGate = readReviewCiGate, advisoryCiWaiver = null, redTeamOnly = false, redTeamMode = 'fresh', carryOnly = false,
  pr, repo, preferLane = null, root = REPO_ROOT, env = process.env, now = Date.now(), checkStaleness,
  dir = reviewJobsDir(env, root),
  spawnJob = defaultSpawnJob,
  readCompletion = (slug) => { try { return tryReadCompletion(slug); } catch { return null; } },
  diagnosticIo = { openSync, fstatSync, readSync, closeSync },
  readEnded = (slug) => { const read = readSeatTimeoutRecord(slug, dir, 'ended', diagnosticIo); return read.state === 'ok' ? read.record : null; },
  readEscalation = (slug) => readSeatTimeoutRecord(slug, dir, 'escalation', diagnosticIo),
  writeEscalation = (slug, record, options) => writeSeatTimeoutEscalation(slug, dir, record, options),
  resolveSettingsEnv = () => resolveGhShimSettingsEnv(undefined, { env }),
  isAlive = pidAlive,
  checkoutExists = existsSync, home = homedir(), expectedHead, ruledRerun, io = createReviewJobIo({ root, env }),
  claudeLimit = createClaudeLimitHold({ env, now: () => now }),
  ...unsupported
} = {}) {
  if (Object.keys(unsupported).length) throw Error(`unsupported review job option: ${Object.keys(unsupported).join(', ')}`);
  const refusal = expectedHeadRefusal(expectedHead, { pr, repo }, io, { required: true });
  if (refusal) return { pr, repo, ...refusal };
  const planned = planReviewDispatch({ pr, repo, checkoutExists, home });
  const floored = reviewCareFloor(io.readPrThread ?? (isUnderTest() ? () => [] : null), { repo: planned.repo, pr: planned.pr });
  const tier = workerTierFor({ kind: 'review', scopePaths,
    risk: floored || careLevel === 'high' || careLevelFromReasons(escalationReason) === 'high' ? 'high' : undefined }).tier;
  assertNotALaneCheckout(root);
  // The job path is the DEFAULT review dispatch (the daemon calls it), so it must narrow a managed clone's
  // refusal to the review code path exactly like `dispatchReview` does (#4387). Without this the narrowing
  // never applied and every landed code file made the clone stale (live 2026-10-03: 21 commits behind).
  assertMainNotStale(root, checkStaleness, { dispatchPath: isReviewCodePath });
  const slug = planned.sessionSlug;
  const logPath = jobLogPath(slug, dir);
  const base = { mode: 'job', pr: planned.pr, repo: planned.repo, repoKey: planned.repoKey, sessionSlug: slug, agentId: null, logPath };

  const existing = readJobRecord(slug, dir);
  if (existing && Number.isInteger(existing.pid) && isAlive(existing.pid)) {
    return { ...base, jobPid: existing.pid, skipped: 'live-job' };
  }
  if (laneCooloffActive(readCompletion(slug), now)) {
    return { ...base, jobPid: null, skipped: 'lane-cooloff' };
  }
  // A head already stopped by the Claude limit hold gets no job, so no seat starts and no label moves.
  const limited = redTeamOnly || carryOnly ? null : claudeLimit.blockedStart({ repo: planned.repo, pr: planned.pr, head: expectedHead });
  if (limited) return { ...base, jobPid: null, skipped: 'claude-limit-hold', ...limited };

  const policy = resolveTimingPolicy({ env }).review;
  const ci = redTeamOnly ? { allowed: true } : ciGate({ repo: planned.repo, pr: planned.pr, policy });
  // Card 273, #5157: a waiver is pinned to readable CI on this exact head, including required-check fallback.
  const waived = reviewUsesRequiredChecks(policy, planned.repo) && typeof ci?.headSha === 'string' && typeof advisoryCiWaiver?.head === 'string'
    && ci.headSha.length > 0 && ci.headSha.toLowerCase() === advisoryCiWaiver.head.toLowerCase()
    && !['head-changed', 'unreadable-ci', 'missing-head', 'unknown-required-set', 'untrusted-required-set'].includes(String(ci.reason ?? '').split(' (')[0])
    && !(ci.affected ?? []).some(row => ['wrong-head', 'malformed', 'missing'].includes(row.reason));
  if (!ci?.allowed && !waived) return { pr: planned.pr, repo: planned.repo, headSha: ci?.headSha ?? null, skipped: formatReviewCiSkip(ci), ci };
  const settingsEnv = resolveSettingsEnv() || {};
  const childEnv = reviewSeatLaunchEnv(env, settingsEnv);
  // The dispatcher's own actor id (if it happens to run inside a session) must never leak into the job — the
  // job mints its own per round.
  delete childEnv[ACTOR_ENV];
  mkdirSync(dir, { recursive: true });
  if (leaseHeld() !== true) throw Error('dispatch lease lost');
  let decision = null, consumption = null;
  if (!redTeamOnly && !carryOnly) {
    let consumed;
    try { consumed = readEscalation(slug); }
    catch { consumed = { state: 'read-failed' }; }
    const runKeys = consumed?.state === 'absent' ? [] : consumed?.state === 'ok' ? consumedRunKeys(consumed.record) : null;
    if (runKeys === null) {
      io.log(`review-job ${slug}: seat-timeout escalation skipped: consumption record unreadable; dispatching unchanged; operator must inspect the diagnostic`);
    } else if (runKeys.length >= MAX_CONSUMED_RUN_KEYS) {
      io.log(`review-job ${slug}: seat-timeout escalation skipped: consumption history full; dispatching unchanged without evicting keys; operator must investigate recurring timeouts`);
    } else {
      let ended;
      try { ended = readEnded(slug); }
      catch { io.log(`review-job ${slug}: seat-timeout escalation skipped: timeout record unreadable; dispatching unchanged; operator must inspect the diagnostic`); }
      decision = seatTimeoutEscalation({ ended, consumed: consumed.state === 'ok' ? consumed.record : null, tier, env });
      if (decision) {
        // The daemon's dispatch lease owns this read/consume/spawn transaction. Recheck after every injected read.
        if (leaseHeld() !== true) throw Error('dispatch lease lost');
        const liveRefusal = expectedHeadRefusal(expectedHead, { pr, repo }, io, { required: true });
        if (liveRefusal) return { pr, repo, ...liveRefusal };
        consumption = { runKey: decision.runKey, runKeys: [...runKeys, decision.runKey], fromRunId: decision.fromRunId, result: decision.result,
          at: new Date(now).toISOString(), pinnedHead: expectedHead ?? null, jobPid: null };
        try { writeEscalation(slug, consumption); }
        catch {
          decision = null; consumption = null;
          io.log(`review-job ${slug}: seat-timeout escalation skipped: consumption record unwritable; dispatching unchanged; operator must repair the diagnostic store`);
        }
      }
    }
  }
  let jobPid;
  try {
    if (leaseHeld() !== true) throw Error('dispatch lease lost');
    jobPid = spawnJob({
    argv: [THIS_FILE, 'run', `--pr=${planned.pr}`, `--repo=${planned.repo}`,
      ...(tier === 'opus' || decision?.model ? ['--review-model=opus'] : []),
      ...(redTeamOnly ? [`--red-team-only=${redTeamMode}`] : []),
      ...(carryOnly ? ['--carry-only'] : []),
      ...(ruledRerun ? [`--ruled-rerun=${ruledRerun}`] : []),
      ...(expectedHead === undefined ? [] : [`--expected-head=${expectedHead}`]),
      ...(Number.isInteger(preferLane) && preferLane > 0 ? [`--prefer-lane=${preferLane}`] : [])], cwd: root, env: childEnv, logPath,
    });
  } catch (error) {
    if (consumption) {
      io.log(`review-job ${slug}: escalation spent; spawn failed; dispatch will not retry this timeout id`);
      if (leaseHeld() === true) {
        try { writeEscalation(slug, consumption, { final: true }); }
        catch { io.log(`review-job ${slug}: escalation history unwritable; operator must inspect the consumed timeout record`); }
      }
    }
    throw error;
  }
  // Record a spawned child before any post-spawn lease refusal or diagnostic update: even a dispatcher
  // that has lost its lease must leave the live child visible to the next dispatch's deduplication check.
  if (Number.isInteger(jobPid)) {
    writeJobRecord({ slug, pr: planned.pr, repo: planned.repo, pid: jobPid, startedAt: new Date(now).toISOString(), cwd: root }, dir);
  }
  if (consumption) {
    const spawned = Number.isInteger(jobPid) && jobPid > 0;
    if (leaseHeld() !== true) throw Error('dispatch lease lost');
    try { writeEscalation(slug, { ...consumption, jobPid: spawned ? jobPid : null }, { final: true }); }
    catch { io.log(`review-job ${slug}: escalation pid/history unwritable; consumption remains spent; operator must inspect the job and diagnostic store`); }
    if (!spawned) io.log(`review-job ${slug}: escalation spent; spawn failed to return a pid; dispatch will not retry this timeout id`);
    else if (decision.result === 'escalated') io.log(`review-job ${slug}: seat-timeout escalation — prior run ${decision.fromRunId} (${decision.lens} ${decision.fromModel} timed out at ${decision.timeoutMs}ms on ${decision.fromHead}) → --review-model=opus, pinned head ${expectedHead}`);
    else if (decision.result === 'exhausted') io.log(`review-job ${slug}: seat-timeout escalation exhausted — prior run ${decision.fromRunId} was already opus (${decision.lens}, ${decision.fromHead}); dispatching unchanged`);
    else io.log(`review-job ${slug}: seat-timeout retry consumed: ${decision.result}; ${ESCALATION_ENV}=${decision.result === 'disabled' ? 'disabled' : 'enabled'} (${env[ESCALATION_ENV] === undefined ? 'standard default' : 'environment'}); dispatching unchanged`);
  }
  if (floored && Number.isInteger(jobPid)) writeLineSync(2, `review-floor: ${planned.repo}#${planned.pr} requires-review → tier ${tier} (job pid ${jobPid})`);
  return { ...base, jobPid: Number.isInteger(jobPid) ? jobPid : null, escalation: decision };
}

/** The real detached spawn: stdout/stderr appended to the job's own log, the child unref'd so the daemon's
 *  event loop never waits on it. */
export function defaultSpawnJob({ argv, cwd, env, logPath }, { spawnChild = spawn } = {}) {
  const fd = openSync(logPath, 'a');
  try {
    const child = spawnChild(process.execPath, [...heapCapArgs('review-job'), ...argv], { cwd, env, detached: true, stdio: ['ignore', fd, fd] });
    child.unref();
    return child.pid;
  } finally {
    closeSync(fd);
  }
}

/**
 * The daemon's dispatch: the job by default, the old `claude --bg` session only when
 * {@link REVIEW_DISPATCH_MODE_ENV}`=session` asks for it.
 */
// Under test the stack check is inert unless a test injects one: the default reads `gh` and the network.
export function dispatchReviewByMode({ strictStackEvidence = false, mode = resolveReviewDispatchMode(), stackCheck = isUnderTest() ? () => ({ base: null }) : checkStackBeforeReview, ...opts } = {}) {
  // Refuse before stack effects; dispatchReview also checks admission for its direct callers.
  if (mode === 'session') {
    const refusal = expectedHeadRefusal(opts.expectedHead, { pr: opts.pr, repo: opts.repo },
      opts.io ?? createReviewJobIo({ root: opts.root ?? REPO_ROOT, env: opts.env ?? process.env }), { required: true });
    if (refusal) return { mode, pr: opts.pr, repo: opts.repo, ...refusal };
  }
  // Held item 177 — a stacked top whose accept is recorded against its stack base is HELD (no review until the
  // bottom lands) or, once the stack collapsed with an identical net diff, CARRIED. Either way nothing is dispatched.
  let stack = null;
  try { stack = stackCheck({ pr: opts.pr, repo: opts.repo, root: opts.root ?? REPO_ROOT, env: opts.env ?? process.env, strict: strictStackEvidence }); }
  catch (error) { if (strictStackEvidence) throw error; stack = null; }
  if (strictStackEvidence && (!stack || (!Object.hasOwn(stack, 'base') && !stack.skipped))) throw Error('stack evidence unknown');
  if (stack?.skipped) return { mode, pr: opts.pr, repo: opts.repo, skipped: stack.skipped };
  const named = (r) => (stack?.base && r && !r.skipped
    ? { ...r, mode: `${r.mode ?? mode} against stack base #${stack.base.pr} (${stack.base.ref}@${stack.base.contained.slice(0, 9)})` }
    : r);
  if (mode === 'session') {
    const { preferLane, ...sessionOpts } = opts;
    return named({ mode: 'session', ...dispatchReview(sessionOpts) });
  }
  return named(dispatchReviewJob(opts));
}

const STACK_CARRY_HEAD = /^[0-9a-f]{40}$/;
const STACK_CARRY_FINGERPRINT = /^[0-9a-f]{64}$/;

/**
 * Held item 177 — before a review is dispatched, read this PR's stack state and any `reviewed-stack` accept marker.
 * FAILS OPEN: any read error dispatches the review as before. Only the Web Everything repo (the clone this runs in).
 * @returns {{skipped?:string, base?:object|null}}
 */
export function checkStackBeforeReview({ pr, repo, strict = false, root = REPO_ROOT, env = process.env,
  readStack = (n) => readStackBase({ pr: n, root, env, strict }),
  readThread = (n) => readStackThread(n, { repo, root }),
  stackText = (base) => stackNetDiffText({ tree: base.tree, topHead: base.topHead, root }),
  mainText = (pin) => mainNetDiffText(pin, { root }),
  readBottom = (marker) => readBottomLanded({ marker, repo, root }),
  carry = (n, decision) => carryStackAccept({ pr: n, repo, root, env, decision }),
  readOwner = defaultReadOwner(),
  log = (line) => writeLineSync(2, line) } = {}) {
  if (!resolveStackAwareReview(env) || repoKeyForSlug(repo) !== 'we') return { base: null };
  const base = readStack(pr);
  let thread = null;
  try { thread = readThread(pr); } catch (error) { if (strict) throw error; thread = null; }
  if (strict && !Array.isArray(thread?.comments)) throw Error('stack thread unreadable');
  const comments = Array.isArray(thread?.comments) ? thread.comments : [];
  if (base) log(`review-job: ${repo}#${pr} is stacked on #${base.pr} — its review reads the diff against ${base.ref}@${base.contained.slice(0, 9)} (the bottom's head), not main`);
  if (!liveStackMarkers(comments).some((m) => m.top === Number(pr))) return { base };
  let stackFingerprint = null;
  let mainFingerprint = null;
  if (base) { try { stackFingerprint = fingerprintOf(stackText(base)); } catch { stackFingerprint = null; } }
  else if (thread?.headRefName && STACK_CARRY_HEAD.test(String(thread.headRefOid ?? ''))) {
    // The fingerprint is of THIS commit (`headRefOid`), not of whatever the branch name points at by now; the carry
    // below is bound to that same commit and fingerprint.
    try { const net = mainText({ headRefName: thread.headRefName, headRefOid: thread.headRefOid }); mainFingerprint = net?.scored ? fingerprintOf(net.text) : null; } catch { mainFingerprint = null; }
  }
  if (strict && ((base && !stackFingerprint) || (!base && !mainFingerprint))) throw Error('stack fingerprint unreadable');
  // The bottom is read only for a PR that would otherwise carry (collapsed stack, identical own diff): a bottom that
  // moved after the accept must be reviewed again, whatever the top's own diff says.
  let bottomLanded = null;
  const latest = liveStackMarkers(comments).filter((m) => m.top === Number(pr)).at(-1);
  if (!base && latest && mainFingerprint && mainFingerprint === latest.fingerprint) {
    try { bottomLanded = readBottom(latest); } catch (e) { bottomLanded = { ok: false, why: `the landing could not be read (${String(e?.message ?? e).slice(0, 120)})` }; }
  }
  if (strict && !base && latest && mainFingerprint === latest.fingerprint && bottomLanded?.ok !== true) throw Error('stack bottom evidence unreadable');
  const decision = decideStackDispatch({ pr, stack: base, comments, stackFingerprint, mainFingerprint, bottomLanded });
  if (decision.action === 'review' && decision.why) log(`review-job: ${repo}#${pr} ${decision.why} — reviewing as usual`);
  if (decision.action === 'held') return { base, skipped: decision.why };
  if (decision.action === 'carry') {
    // The carry writes an accept, so it asks whose request this is right before writing. Not ours: nothing is
    // written and nothing is dispatched; the next pass reads again.
    const owner = readOwner({ pr: Number(pr), repo, cwd: root });
    if (owner !== 'ours') {
      log(`review-job: ${repo}#${pr} stack accept not carried — ${owner === 'unknown' ? 'whose request this is could not be read' : OWN_REQUESTS_ONLY}`);
      return { base, skipped: owner === 'unknown' ? 'owner-unread' : 'not-our-request' };
    }
    const done = carry(pr, { ...decision, head: thread.headRefOid, fingerprint: mainFingerprint });
    if (done?.ok) { log(`review-job: ${repo}#${pr} ${decision.why} — accept carried forward`); return { base, skipped: decision.why }; }
    if (strict) throw Error('stack accept carry failed');
    log(`review-job: ${repo}#${pr} stack-accept carry failed (${done?.error ?? 'unknown'}) — reviewing as usual`);
  }
  return { base };
}

/**
 * Carry a stacked accept forward through the SINGLE HOME (`review-set-label.mjs --to=accepted`), which re-derives
 * the net diff vs main itself and stamps `reviewed-sha`/`reviewed-diff` for it.
 *
 * BOUND TO WHAT WAS COMPARED. The comparison read the PR at one commit (`decision.head`) and found its net diff
 * byte-identical to the accepted one (`decision.fingerprint`). The writer re-reads the PR on its own, so a push in the
 * gap would otherwise get an accept stamped on a diff nobody compared. Both are therefore handed to the writer
 * (`--expect-head`, `--expect-fingerprint`), which refuses, before any write, a live head or a derived net diff that
 * differs. A decision without a full head and fingerprint is refused here, never carried unpinned.
 */
export function carryStackAccept({ pr, repo, root = REPO_ROOT, env = process.env, decision,
  run = (args, o) => spawnSync(process.execPath, args, o) } = {}) {
  try {
    const head = String(decision?.head ?? '');
    const fingerprint = String(decision?.fingerprint ?? '');
    if (!STACK_CARRY_HEAD.test(head) || !STACK_CARRY_FINGERPRINT.test(fingerprint)) {
      return { ok: false, error: 'carry refused: the compared head and fingerprint are not both known' };
    }
    const bodyPath = join('/tmp', `review-stack-carry-${String(repo).replace(/[^\w.-]+/g, '-')}-${pr}-${randomUUID()}.md`);
    const m = decision.marker;
    writeFileSync(bodyPath, [
      `**Stacked accept carried forward.** This PR was accepted against #${m.bottom}'s head (\`${m.bottomRef}\` @ ${String(m.contained).slice(0, 12)}).`,
      `#${m.bottom} is no longer below it, and its net diff vs main is byte-identical to the accepted diff (fingerprint \`${m.fingerprint.slice(0, 16)}\`), so the accept stands without another review.`,
    ].join('\n\n'), 'utf8');
    const res = run([...heapCapArgs('review-set-label'), join(root, 'scripts', 'review-set-label.mjs'), String(pr), `--repo=${repo}`, '--to=accepted',
      `--actor=${UNATTENDED_REVIEW_ACTOR}`, `--body-file=${bodyPath}`, `--expect-head=${head}`, `--expect-fingerprint=${fingerprint}`],
    { cwd: root, encoding: 'utf8', timeout: 180e3, env: { ...env, [ACTOR_ENV]: `review-stack-carry-${randomUUID()}` } });
    try { rmSync(bodyPath, { force: true }); } catch { /* tmp */ }
    return res?.status === 0 ? { ok: true } : { ok: false, error: String(res?.stderr || res?.stdout || `exit ${res?.status}`).trim().split('\n').pop() };
  } catch (e) { return { ok: false, error: String(e?.message ?? e) }; }
}

// ── CLI ────────────────────────────────────────────────────────────────────────────────────────────────────────

/** CLI-only registration. Returns the callback used when the arc first knows its slug. */
export function installReviewJobExitHooks({ proc = process, dir = reviewJobsDir() } = {}) {
  let slug;
  const record = (exitCode, signal) => {
    try {
      if (!slug) return;
      const path = diagnosticPath(slug, dir, 'exit');
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, `${JSON.stringify({ pid: proc.pid, exitCode, signal, endedAt: new Date().toISOString() })}\n`);
    } catch { /* Exit diagnostics must never prevent termination. */ }
  };
  // No signal handlers: installing one would stop a SIGTERM from killing the process during the synchronous arc.
  // A signal death therefore fires no 'exit' event and leaves no marker, which the daemon reports as such.
  proc.on('exit', code => record(code, null));
  return value => { if (value) slug = value; };
}

/** The job's own pull request and repository, handed once to what it starts (W3C Baggage) for the usage record.
 *  Nothing else reads them: no prompt, limit, seat choice or verdict. */
function handOnRunFacts(env, pr, repo) {
  const kept = String(env.BAGGAGE ?? '').split(',').filter(member => member.trim() && !/^\s*(?:change|repo)\s*=/.test(member));
  if (/^[1-9]\d{0,9}$/.test(pr ?? '') && /^[\w.-]+(?:\/[\w.-]+)?$/.test(repo ?? '')) kept.push(`change=${pr}`, `repo=${repo}`);
  if (kept.length) env.BAGGAGE = kept.join(',');
  else delete env.BAGGAGE;
}

/** CLI boundary; injected job and rating effects keep recovery guard tests hermetic. */
export function runReviewJobCli(argv = process.argv.slice(2), { runJob = runReviewJob, rate = rateAndRecordReviewJob, trackExit = false, env = process.env } = {}) {
  const [sub, ...rest] = argv;
  const flag = (name) => {
    const hit = rest.find((a) => a.startsWith(`--${name}=`));
    return hit ? hit.slice(name.length + 3) : undefined;
  };
  if (sub !== 'run') {
    writeLineSync(2, 'usage: review-job.mjs run --pr=<n> --repo=<owner/repo>');
    process.exitCode = 2;
  } else {
    // Signals can only be handled after a synchronous child returns. SIGKILL is uncatchable and
    // leaves no exit marker; dead records and ghost leases retain their existing cleanup paths.
    const onSessionSlug = trackExit ? installReviewJobExitHooks() : undefined;
    try {
      if (rest.some(arg => arg === '--red-team-plan' || arg.startsWith('--red-team-plan='))) throw Error('removed --red-team-plan; recovery is decided by the job');
      const lane = Number(flag('prefer-lane'));
      const reviewModel = flag('review-model');
      if (reviewModel !== undefined && reviewModel !== 'opus') throw Error('unsupported review model');
      // Bare legacy flag selects recovery automatically; explicit modes stay strict.
      const redTeamMode = flag('red-team-only') ?? (rest.includes('--red-team-only') ? 'auto' : 'fresh');
      const redTeamOnly = rest.includes('--red-team-only') || flag('red-team-only') !== undefined;
      if (flag('expected-head') === undefined) {
        const noHead = { refused: true, outcome: 'refused-no-expected-head', reason: 'no expected head: the reviewed head is unknown' };
        writeAllSync(1, `${JSON.stringify(noHead)}\n`);
        process.exitCode = 75;
        return;
      }
      handOnRunFacts(env, flag('pr'), flag('repo'));
      const out = runJob({ pr: flag('pr'), repo: flag('repo'), redTeamOnly, redTeamMode, onSessionSlug,
        ...(rest.includes('--carry-only') ? { carryOnly: true } : {}),
        ...(flag('ruled-rerun') === undefined ? {} : { ruledRerun: flag('ruled-rerun') }),
        ...(reviewModel ? { reviewModel } : {}),
        ...(flag('expected-head') === undefined ? {} : { expectedHead: flag('expected-head') }),
        preferLane: Number.isInteger(lane) && lane > 0 ? lane : null });
      onSessionSlug?.(out.sessionSlug);
      writeAllSync(1, `${JSON.stringify(out)}\n`);
      // #4075/run-rating slice 1 — mechanical grading for this now-finished job-mode review, read back from
      // THIS job's own log file (stdout/stderr above were redirected there by `dispatchReviewJob`'s spawn — see
      // that function's own `openSync(logPath, 'a')`). Best-effort: `rateAndRecordReviewJob` never throws, and
      // a rating failure must never affect this CLI's own exit code. A refused job ran no review — nothing to
      // rate (`rateReviewJobLog` also skips any summary with no loop timing, the same guard at the pure layer).
      if (!redTeamOnly && out.sessionSlug && !out.refused) { try { rate(jobLogPath(out.sessionSlug)); } catch { /* best-effort */ } }
      process.exitCode = out.refused ? 75 : 0;
    } catch (e) {
      writeLineSync(2, `review-job: error: ${String(e?.message ?? e)}`);
      process.exitCode = 1;
    }
  }
}

const IS_CLI = process.argv[1] && resolve(process.argv[1]) === resolve(THIS_FILE);
if (IS_CLI) runReviewJobCli(process.argv.slice(2), { trackExit: true });
