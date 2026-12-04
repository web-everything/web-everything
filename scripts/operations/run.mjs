#!/usr/bin/env node
/**
 * @file scripts/operations/run.mjs
 * @description THE OPERATION COMMAND LINE (#3035, under epic #3029) — `run.mjs <operation> [flags]`.
 *
 * THE WHOLE ENTRY POINT. There is no per-operation argv parser and no per-operation route: {@link
 * ./cli-adapter.mjs} derives both from the declaration, and this file only says WHICH operations exist and what
 * their io bindings are. Declaring a second operation adds one entry to {@link OPERATIONS} and buys its command
 * line; that is clause 1 of
 * [#operations-declared-once-callers-generated](../../docs/agent/platform-decisions.md#operations-declared-once-callers-generated)
 * in the smallest form it can take.
 *
 *   node scripts/operations/run.mjs review-pr --pr=1234 --repo=web-everything/web-everything --cwd=<a lane>
 *   node scripts/operations/run.mjs review-pr --resume=<run-id> --answer=accept
 *   node scripts/operations/run.mjs review-pr --resume=<run-id> --answer=abstain   # writes nothing
 *
 * The first invocation reads, judges, reduces and then STOPS at the `confirm` suspend. The second records. An
 * `--answer` on the first is refused — see the adapter's header.
 *
 * `--cwd=<a lane clone>` is the juror's own lane, and `review-pr`'s juror is TOOL-BEARING, so it is REQUIRED
 * there (`assertLaneCwd` refuses the spawn without one). It was `$JUDGE_LANE_CWD` and nothing else until #3151;
 * the env var still works as the fallback. `--cwd`, `--model` and the rest are listed by `--help`, which is
 * derived from the declaration — including which operations have a juror to point at a lane at all.
 */

import { RESOLVE_GENERATED_OP, RESOLVE_GENERATED_EFFECT, resolveGeneratedSink, resolveGeneratedOperation, finishResolveGenerated } from './resolve-generated.mjs';
import { appendEntry } from './ruled-weakened-store.mjs';
import { ruledWeakenedAddOperation, RULED_WEAKENED_ADD_OP, RULED_WEAKENED_ADD_EFFECT, finishRuledWeakenedAdd } from './ruled-weakened-add.mjs';
import { OPERATOR_OVERRIDE_OPS, OPERATOR_OVERRIDE_EFFECT, operatorOverrideOperation } from './operator-override.mjs';
import { lastOverrideReason, readOperatorOverrides, writeOperatorOverride, clearOperatorOverride } from '../lib/operator-override-store.mjs';
import { aiRoutingOperation, AI_ROUTING_OP, finishAiRouting } from './ai-routing.mjs';
import { briefModeOperation, BRIEF_MODE_OP, finishBriefMode } from './brief-mode.mjs';
import { loadDeliveryRoutes } from '../lib/delivery-routes.mjs';
import { resolveAiRouting, aiRoutingInputs, AI_ROUTING_ROLES } from '../lib/ai-routing.mjs';
import { routingOverrideOperation, ROUTING_OVERRIDE_OP } from './routing-override.mjs';
import { createRoutingOverrideSinks } from './routing-override-file.mjs';
import { createBuildPrioritySet } from './build-priority-set-io.mjs';
import { execFileSync } from 'node:child_process';
import { readCompletePrComments } from '../conveyor/pr-comments-complete.mjs';
import { readLatestDecisions } from '../conveyor/health-responder-state.mjs';
import { healthRespondOperation, HEALTH_RESPOND_OP } from './health-respond.mjs';
import { resolve, join, dirname, basename } from 'node:path';
import { readFileSync, readdirSync, lstatSync, statSync } from 'node:fs';
import { loadavg, userInfo, homedir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as hostGateGuard from '../lib/daemon-host-guard.mjs';
import { HOST_GATE_DRYRUN_OP, hostGateDryrunOperation, finishHostGateDryrun, recordHostGateDryrunWarning, prepareHostGateDryrun } from './daemon-host-gate-dryrun.mjs';

import { operatorSessionBootstrapOperation, finishBootstrap } from './operator-session-bootstrap.mjs';
import { bootstrapPlan } from './operator-session-bootstrap-io.mjs';
import { createRegistry, op } from './registry.mjs';
import { compute, effect } from './step-kinds.mjs';
import { main as codexAuditMain } from './codex-audit.mjs';
import { urgentSweep } from './urgent-sweep.mjs';
import { urgentVerify } from './urgent-verify.mjs';
import { manualDaemonPassOperation, MANUAL_DAEMON_PASS_OP } from './manual-daemon-pass.mjs';
import { createManualDaemonPassSinks } from './manual-daemon-pass-io.mjs';
import { createFileRunStore, createMemoryRunStore, newRunId } from './run-store.mjs';
import { createFileCallLogStore } from './call-log-store.mjs';
import {
  createDefaultJudge, runOperationCli, buildCliSpec, parseOperationArgv, cwdFlagValue, hasJsonFlag,
} from './cli-adapter.mjs';
import {
  reviewPrOperation, REVIEW_PR_OP, reviewSeatOptionsForRun, codexAdvisoryFromEnv, correctnessAdvisoryFromEnv, antigravityReviewFromEnv,
} from './review-pr.mjs';
import { createReviewPrReader, createReviewPrSinks, PR_VIEW_FIELDS, prViewFileName } from './review-pr-io.mjs';
import { stagePrViewOperation, STAGE_PR_VIEW_OP } from './stage-pr-view.mjs';
import { createPayloadReader, createStagePrViewSinks, defaultViewDir } from './stage-pr-view-io.mjs';
import { reviewPrepOperation, REVIEW_PREP_OP } from './review-prep.mjs';
import { createReviewPrepReader, createReviewPrepSinks } from './review-prep-io.mjs';
import { suggestNextOperation, SUGGEST_NEXT_OP } from './suggest-next.mjs';
import { createBoardReader, createExclusionReader } from './suggest-next-io.mjs';
import { gateHealthOperation, GATE_HEALTH_OP, classifyFollowUp } from './gate-health.mjs';
import { telemetrySummaryOperation, TELEMETRY_SUMMARY_OP } from './telemetry-summary.mjs';
import { createTelemetrySummaryReader } from './telemetry-summary-io.mjs';
import { graduationProgressReportOperation, GRADUATION_PROGRESS_REPORT_OP } from './graduation-progress-report.mjs';
import { createScorecardReader, createPromotionsReader, createProbationReader } from './graduation-progress-report-io.mjs';
import { selectSupervisionLevel, DEFAULT_BACKDOWN_THRESHOLDS } from '../lib/provider-routing.mjs';
import { loadReviewSeatSettings } from '../lib/review-seat-provider.mjs';
import { prStatusOperation, PR_STATUS_OP, finishPrStatus } from './pr-status.mjs';
import { createPrReader } from './pr-status-io.mjs';
import { judgeSweepFactsOperation, JUDGE_SWEEP_FACTS_OP, finishJudgeSweep } from './judge-sweep-facts.mjs';
import { createJudgeSweepFactsReader } from './judge-sweep-facts-io.mjs';
import { prTraceOperation, PR_TRACE_OP, finishPrTrace } from './pr-trace.mjs';
import { createPrTraceReader } from './pr-trace-io.mjs';
import { adoptionMatrixOperation, ADOPTION_MATRIX_OP, finishAdoptionMatrix } from './adoption-matrix.mjs';
import { createAdoptionMatrixReader } from './adoption-matrix-io.mjs';
import { staleStateOperation, STALE_STATE_OP } from './stale-state.mjs';
import { createStaleStateReader } from './stale-state-io.mjs';
import { prReconcileOperation, PR_RECONCILE_OP } from './pr-reconcile.mjs';
import { createPrReconcileReader } from './pr-status-io.mjs';
import { runnerActivityOperation, RUNNER_ACTIVITY_OP } from './runner-activity.mjs';
import { prOwnershipOperation, PR_OWNERSHIP_OP } from './pr-ownership.mjs';
import { createPrOwnershipReader } from './pr-ownership-io.mjs';
import { createRunnerActivityReader, createRunnerActivityCliStores } from './runner-activity-io.mjs';
import { daemonStatusOperation, DAEMON_STATUS_OP } from './daemon-status.mjs';
import { collectDaemonStatus } from './daemon-status-io.mjs';
import { heavyQueueOperation, HEAVY_QUEUE_OP } from './heavy-queue.mjs';
import { capacityCalendarOperation, finishCapacityCalendar } from './capacity-calendar.mjs';
import { capacityCalendar } from './capacity-calendar-io.mjs';
import { hostCapacityOperation, HOST_CAPACITY_OP, finishHostCapacity } from './host-capacity.mjs';
import { collectHostCapacity } from '../readiness/host-capacity.mjs';
import { collectHeavyQueue } from './heavy-queue-io.mjs';
import { resourceStatusOperation, RESOURCE_STATUS_OP, finishResourceStatus } from './resource-status.mjs';
import { readSnapshot, loadResourcePolicy, resourcePaths, appendResourceLog } from '../lib/resource-admission.mjs';
import { workerCapacityOperation, finishWorkerCapacity, WORKER_CAPACITY_OP } from './worker-capacity.mjs';
import { resolveWorkerCapacitySettings } from '../lib/worker-capacity.mjs';
import { deliveryCapacityOperation, finishDeliveryCapacity, DELIVERY_CAPACITY_OP } from './delivery-capacity.mjs';
import { DELIVERY_CAPACITY_OVERRIDE_OPS, DELIVERY_CAPACITY_OVERRIDE_EFFECT, deliveryCapacityOverrideOperation } from './delivery-capacity-override.mjs';
import { createDeliveryCapacityTune } from './delivery-capacity-tune-shell.mjs';
import { resolveDeliveryCapacity, assessCapacity } from '../lib/delivery-capacity.mjs';
import { readSharedOpenPrs } from '../lib/pr-snapshot.mjs';
import { ghRepoSlug, DEFAULT_REPO_KEY } from '../lib/constellation-repos.mjs';
import { execFileSyncThrottled, ghThrottleLockRoot, ghThrottleLogPath } from '../lib/gh-throttle.mjs';
import { readSettings, readSettingsChecked } from '../lib/settings-files.mjs';
import { prePrCheckOperation, PRE_PR_CHECK_OP, finishPrePrCheckOutcome } from './pre-pr-check.mjs';
import { createPrePrCheckReader } from './pre-pr-check-io.mjs';
import { maintenanceOperation, MAINTENANCE_OP } from './maintenance.mjs';
import { createMaintenanceSinks } from './maintenance-io.mjs';
import { updateBranchOperation, UPDATE_BRANCH_OP, finishUpdateBranch } from './update-branch.mjs';
import { createUpdateBranchSinks } from './update-branch-io.mjs';
import { fixHoldReleaseOperation, FIX_HOLD_RELEASE_OP, finishFixHoldRelease } from './fix-hold.mjs';
import { createFixHoldSinks } from './fix-hold-io.mjs';
import { freeScopeOperation, FREE_SCOPE_OP } from './free-scope.mjs';
import { prototypeLoadOperation, PROTOTYPE_LOAD_OP, PROTOTYPE_LOAD_EFFECT } from './prototype-load.mjs';
import { createPrototypeLoader, defaultDeps as prototypeLoadDeps } from './prototype-load-io.mjs';
import { collectFreeScope } from './free-scope-io.mjs';
import { reviewSeatCapsOperation, REVIEW_SEAT_CAPS_OP } from './review-seat-caps.mjs';
import { readSeatCapUsage } from './review-extra-seats.mjs';
import { liveStateOperation, LIVE_STATE_OP } from './live-state.mjs';
import { collectLiveState } from './live-state-io.mjs';
import { liveWorkOperation, LIVE_WORK_OP } from './live-work.mjs';
import { collectLiveWork } from './live-work-io.mjs';
import { sessionsOperation, SESSIONS_OP } from './sessions.mjs';
import { createSessionHistoryReader, createLiveCollector } from './sessions-io.mjs';
import { routePrOutcomeOperation, ROUTE_PR_OUTCOME_OP } from './route-pr-outcome.mjs';
import { createRouteOutcomeReader } from './route-pr-outcome-io.mjs';
import { createHistoryReader } from './gate-health-io.mjs';
import { dispatchLaneOperation, DISPATCH_LANE_OP } from './dispatch-lane.mjs';
import { dispatchEligibilityOperation, DISPATCH_ELIGIBILITY_OP } from './dispatch-eligibility.mjs';
import { createTickReader, createDispatchSinks, agentArgsFromEnv, assertDispatcherFresh } from './dispatch-lane-io.mjs';
import { armSelfReexecOnFastForward } from '../lib/main-staleness.mjs';
import { claimOperation, CLAIM_OP } from './claim.mjs';
import { createClaimReader, createClaimSinks } from './claim-io.mjs';
// ALIASED, and the collision is worth naming: this file already exports `resolveOperation(name)` — the
// registry LOOKUP ("resolve an operation by name"). An operation literally called `resolve` produces a
// builder with the identical name under the `<op>Operation` convention. Aliasing at the import keeps the
// convention intact in `./resolve.mjs` where it reads correctly.
import { resolveOperation as buildResolveOperation, RESOLVE_OP } from './resolve.mjs';
import { closeItemsOperation, CLOSE_ITEMS_OP } from './close-items.mjs';
import { reopenItemsOperation, REOPEN_ITEMS_OP } from './reopen-items.mjs';
import { createCloseItemsReader, createCloseItemsSinks, createReopenItemsReader, finishItemsOutcome } from './close-items-io.mjs';
import { createResolveReader, createResolveSinks } from './resolve-io.mjs';
import { scaffoldOperation, SCAFFOLD_OP } from './scaffold.mjs';
import { createScaffoldReader, createScaffoldSinks } from './scaffold-io.mjs';
import { fileItemOperation, FILE_ITEM_OP } from './file-item.mjs';
import { FILE_HELD_CARDS_OP, fileHeldCardsOperation, createFileHeldCardsSinks, finishFileHeldCards } from './file-held-cards.mjs';
import { createFileItemReader, createFileItemSinks } from './file-item-io.mjs';
import { graduateChainOperation, GRADUATE_CHAIN_OP, finishGraduateChain } from './graduate-chain.mjs';
import { createGraduateChainSinks } from './graduate-chain-io.mjs';
import { openPrOperation, OPEN_PR_OP } from './open-pr.mjs';
import { createOpenPrSinks, deriveLaneRef } from './open-pr-io.mjs';
import { PARK_LABELS } from '../pr-land.mjs';
import { recordVerdictOperation, RECORD_VERDICT_OP } from './record-verdict.mjs';
import { createRunReader, createRecordVerdictSinks } from './record-verdict-io.mjs';
import { validateRequest, APPLIABLE_TARGETS } from '../apply-review-request.mjs';
import { verifyOperation, VERIFY_OP } from './verify.mjs';
import { createChecksRunner } from './verify-io.mjs';
import { spawnSync } from 'node:child_process';
import { selectionRefusalFromOutput } from '../lib/verify-lane-gate.mjs';
import { prSizeOperation, PR_SIZE_OP, finishPrSize } from './pr-size.mjs';
import { createPrSizeReader } from './pr-size-io.mjs';
import { deliveryFlowOperation, DELIVERY_FLOW_OP, finishDeliveryFlow } from './delivery-flow.mjs';
import { createDeliveryFlowReader } from './delivery-flow-io.mjs';
import { mutationCheckOperation, MUTATION_CHECK_OP, revertRedCheckOperation, REVERT_RED_CHECK_OP } from './mutation-check.mjs';
import { createMutationCheckSinks, createRevertRedCheckSinks } from './mutation-check-io.mjs';
import { exploreOperation, EXPLORE_OP } from './explore.mjs';
import { createExploreSinks, agentArgsFromEnv as exploreAgentArgsFromEnv } from './explore-io.mjs';
import { gapSweepStatusOperation, GAP_SWEEP_STATUS_OP } from './gap-sweep-status.mjs';
import { createGapSweepSinks } from './gap-sweep-status-io.mjs';
import { clearStuckSessionOperation, CLEAR_STUCK_SESSION_OP } from './clear-stuck-session.mjs';
import { whyOperation, WHY_OP } from './operator-why.mjs';
import { createWhyReader } from './operator-why-io.mjs';
import { CONTROL_OPS, operatorControlOperation, finishOperatorControl } from './operator-controls.mjs';
import { createOperatorControlsReader, createOperatorControlsSinks } from './operator-controls-io.mjs';
// The operator's audited auto-repair round extension (cap + granted rounds, read by reconcile-core).
import { extendRoundsOperation, EXTEND_ROUNDS_OP } from './extend-rounds.mjs';
import { createExtendRoundsReader, createExtendRoundsSinks, runRedTeamGateForPr } from './extend-rounds-io.mjs';
// #4979 — the sanctioned writer of an OPERATOR's block/card/not-real ruling on a PR's mandatory referrals.
import { recordReferralRulingOperation, RECORD_REFERRAL_RULING_OP } from './record-referral-ruling.mjs';
import { createRecordReferralRulingReader, createRecordReferralRulingSinks } from './record-referral-ruling-io.mjs';
import { landHumanOnlyOperation, LAND_HUMAN_ONLY_OP, finishLandOutcome } from './land-human-only.mjs';
import { createLandHumanOnlyReader, createLandHumanOnlySinks } from './land-human-only-io.mjs';
import { createClearStuckSessionReader, createClearStuckSessionSinks } from './clear-stuck-session-io.mjs';
import { docketRefreshOperation, DOCKET_REFRESH_OP, finishDocketOutcome } from './docket-refresh.mjs';
import { createDocketRefreshReader, createDocketRefreshSinks } from './docket-refresh-io.mjs';
import { prSweepOperation, PR_SWEEP_OP } from './pr-sweep.mjs';
import { assessPrSweep, finishPrSweep } from './pr-sweep-core.mjs';
import { createPrSweepReader } from './pr-sweep-io.mjs';
import { perfSnapshotOperation, PERF_SNAPSHOT_OP, finishPerfSnapshot } from './perf-snapshot.mjs';
import { createPerfSnapshotReader, createPerfSnapshotSinks } from './perf-snapshot-io.mjs';
// #3892 (epic #3443 graduation slice) — the SAFE conveyor restart, ported from `origin/lane/mechanical-dispatcher`.
import { restartRunnerOperation, RESTART_RUNNER_OP, classifyLease } from './restart-runner.mjs';
import { createRestartReader, createRestartRunnerSinks } from './restart-runner-io.mjs';
// #3892 (epic #3443 graduation slice) — keeps the epic's own `## Priority order` tracker section in step with
// the cards, ported alongside restart-runner from the same snapshot.
import { prioritySyncOperation, PRIORITY_SYNC_OP, finishPriorityOutcome } from './priority-sync.mjs';
import { createPrioritySyncReader, createPrioritySyncSinks } from './priority-sync-io.mjs';
// #3856 (epic #3443 graduation slice, last of six) — the land-advance operation's io + CLI wiring, ported
// from `origin/lane/mechanical-dispatcher` alongside the other five sibling slices already on `main`.
import { landAdvanceOperation, LAND_ADVANCE_OP } from './land-advance.mjs';
import { createLandAdvanceReader } from './land-advance-io.mjs';
import { canonicalRoot as landAdvanceCanonicalRoot } from './land-advance-gate.mjs';
// backlog #3932 (epic #3931, under #3383) — the card ↔ run join. Read-only, same no-sinks reasoning as
// `runner-activity`/`pr-status`: every step is `compute`.
import { agentActivityOperation, AGENT_ACTIVITY_OP } from './agent-activity.mjs';
import { createAgentActivityReader } from './agent-activity-io.mjs';
import { itemActivityOperation, ITEM_ACTIVITY_OP } from './item-activity.mjs';
import { createItemActivityReader } from './item-activity-io.mjs';
import { assertRunnerFreshness } from './runner-freshness.mjs';
import { writeAllSync } from '../lib/write-all-sync.mjs';

/**
 * THE OPERATION TABLE — the only per-operation code in the command line. Each entry builds its declaration and
 * its io bindings; everything else is derived.
 *
 * `suggest-next` (#3036) is the proof that "declaring a second operation buys its command line" is literally
 * true: the four lines below are the ENTIRE command-line cost of it. No argv parser, no usage text, no
 * validation — `--help` prints `[--tier=A|B, default A] …` because the declaration says so. The same
 * declaration is what {@link ./http-adapter.mjs} derives a route table from, with no third entry anywhere.
 */

// Capture both audit streams as the operation result. The CLI adapter owns the JSON envelope;
// plain mode prints the captured verdict/findings or refusal diagnostic, preserving the audit exit code.
export function createCodexAuditSink({ auditMain = codexAuditMain, makeDeps } = {}) {
  return async ({ base, head }) => {
    let stdout = '', stderr = '';
    const deps = makeDeps ? makeDeps() : (await import('./codex-audit-io.mjs')).createAuditDeps();
    const code = await auditMain([`--base=${base}`, `--head=${head}`], {
      ...deps,
      stdout: text => { stdout += text; },
      stderr: text => { stderr += text; },
    });
    return { ok: code === 0, code, stdout, stderr };
  };
}

export function finishCodexAudit({ run, code, lines, json }) {
  const v = run?.verdict;
  const outCode = code !== 0 ? code : (v?.code ?? code);
  if (json || !v) return { code: outCode, lines };
  const saved = [v.stdout, v.stderr].filter(Boolean).map(text => text.trimEnd());
  // A non-zero exit (e.g. `--resume=<completed run> --answer=accept` refusing, exit 2) must still show WHY:
  // append the refusal/diagnostic lines the saved verdict does not already carry.
  // Only when the CLI exit differs from the audit's own verdict code: a plain WEAKENED (same code) already says why.
  const extra = code !== 0 && code !== v.code ? (lines ?? []).filter(l => l !== '' && !saved.some(s => s.includes(l))) : [];
  return { code: outCode, lines: [...saved, ...extra] };
}


export const CLI_ONLY_OPERATIONS = Object.freeze({
  [RESOLVE_GENERATED_OP]: () => ({ declaration: resolveGeneratedOperation(),
    sinks: { [RESOLVE_GENERATED_EFFECT]: resolveGeneratedSink }, finish: finishResolveGenerated }),
  [RULED_WEAKENED_ADD_OP]: () => ({ declaration: ruledWeakenedAddOperation(),
    sinks: { [RULED_WEAKENED_ADD_EFFECT]: entry => appendEntry(entry) }, finish: finishRuledWeakenedAdd }),
  ...Object.fromEntries(OPERATOR_OVERRIDE_OPS.filter(name => name !== 'operator-override-show').map(name => [name, () => ({
    declaration: operatorOverrideOperation(name, { readOverrides: () => readOperatorOverrides() }),
    sinks: {
      [OPERATOR_OVERRIDE_EFFECT]: ({ clear, ...input }) => (clear ? clearOperatorOverride : writeOperatorOverride)(input),
    },
  })])),
  ...Object.fromEntries(DELIVERY_CAPACITY_OVERRIDE_OPS.map(name => [name, () => ({
    declaration: deliveryCapacityOverrideOperation(name),
    sinks: {
      [DELIVERY_CAPACITY_OVERRIDE_EFFECT]: ({ writes, clears, reason }) => {
        const actor = userInfo().username;
        for (const { key, value } of writes) writeOperatorOverride({ key, value, reason, actor });
        for (const key of clears) clearOperatorOverride({ key, reason, actor });
        return { writes, clears };
      },
    },
  })])),
});

export const OPERATIONS = Object.freeze({
  [HOST_GATE_DRYRUN_OP]: () => ({ declaration: hostGateDryrunOperation({ fs: { readFileSync, readdirSync, lstatSync, statSync }, path: { join, basename }, exec: execFileSync, guard: hostGateGuard, home: homedir(), repoRoot: resolve(dirname(fileURLToPath(import.meta.url)), '../..'), env: process.env, uid: process.getuid(), now: Date.now, nonce: () => crypto.randomUUID(), slug: ghRepoSlug(DEFAULT_REPO_KEY), ledgerPath: env => ghThrottleLogPath(ghThrottleLockRoot(undefined, env)), loadPinned: () => import(/* @vite-ignore */ `${pathToFileURL(join(homedir(), 'workspace/.daemon-host-gate')).href}/scripts/lib/daemon-host-guard.mjs`) }), sinks: {}, finish: finishHostGateDryrun }),
  [BRIEF_MODE_OP]: () => ({ declaration: briefModeOperation({ collect: () => loadDeliveryRoutes(readSettingsChecked) }),
    sinks: {}, finish: finishBriefMode }),
  [AI_ROUTING_OP]: () => ({ declaration: aiRoutingOperation({ collect: () => {
    const routing = resolveAiRouting();
    return { settings: routing.value, sources: routing.sources, invalid: routing.invalid,
      inputs: Object.fromEntries(AI_ROUTING_ROLES.map(role => [role, aiRoutingInputs(role, routing)])) };
  } }), sinks: {}, finish: finishAiRouting }),
  'operator-override-show': () => ({ declaration: operatorOverrideOperation('operator-override-show', { readOverrides: () => readOperatorOverrides() }), sinks: {} }),
  [ROUTING_OVERRIDE_OP]: () => ({ declaration: routingOverrideOperation(), sinks: createRoutingOverrideSinks() }),
  'build-priority-set': () => createBuildPrioritySet(),
  [MANUAL_DAEMON_PASS_OP]: () => ({ declaration: manualDaemonPassOperation(), sinks: createManualDaemonPassSinks() }),
  [PR_TRACE_OP]: () => ({ declaration: prTraceOperation({ readFacts: createPrTraceReader() }), sinks: {}, finish: finishPrTrace }),
  [JUDGE_SWEEP_FACTS_OP]: () => ({
    declaration: judgeSweepFactsOperation({ readFacts: createJudgeSweepFactsReader() }),
    sinks: {},
    finish: finishJudgeSweep,
  }),
  ...Object.fromEntries(CONTROL_OPS.map(name => [name, ({ preview = false } = {}) => {
    const readContext = createOperatorControlsReader(preview ? {
      runGh: args => execFileSync('gh', args, { encoding: 'utf8', timeout: 60000, maxBuffer: 64 * 1024 * 1024 }),
      readComments: (repo, pr) => readCompletePrComments(pr, { repo, exec: execFileSync }),
    } : {});
    return { declaration: operatorControlOperation(name, { readContext }), sinks: createOperatorControlsSinks({ readContext }), finish: finishOperatorControl };
  }])),
  [WHY_OP]: () => ({ declaration: whyOperation({ readWhy: createWhyReader() }), sinks: {},
    finish: ({ run, code, lines, json }) => ({ code, lines: !json && run?.verdict?.screen ? run.verdict.screen.split('\n') : lines }),
  }),
  [HEALTH_RESPOND_OP]: () => ({ declaration: healthRespondOperation({ readDecisions: readLatestDecisions }), sinks: {} }),
  // #xqa9ttq — `codexAdvisory` reads `REVIEW_PR_CODEX_ADVISORY=1` off the environment (`codexAdvisoryFromEnv`,
  // `we:scripts/operations/review-pr.mjs`), OFF by default — see that flag's own docs for why it is an env
  // var and not a CLI `--flag` (the step list is fixed here, before any run's argv is parsed). Every resume
  // registration reads the SAVED RUN's roster instead (`reviewSeatOptionsForRun`, PR #2117 / #5441 review) - the
  // env var only decides how a NEW run is started here.
  // #x8n4crp / #3383 — `correctnessAdvisory` (`REVIEW_PR_CODEX_CORRECTNESS_ADVISORY`) and `antigravityReview`
  // (`REVIEW_PR_ANTIGRAVITY_REVIEW`) are the fourth and fifth seats, each read off its OWN env var by the same
  // reasoning (`correctnessAdvisoryFromEnv`/`antigravityReviewFromEnv`, `we:scripts/operations/review-pr.mjs`).
  // `resumeId` reconstructs all seats from the saved run at any cursor; flags and minimums choose only NEW runs.
  // See `createReviewPrSinks`'s own `json` doc (`we:scripts/operations/review-pr-io.mjs`) for
  // WHY this exists: a `--json` caller's stdout must stay pure JSON even when the `record` step's notice
  // effect fires mid-run.
  // #xu2pp2m — `cwd` IS THREADED INTO THE READER, not only into the judge factory. See
  // `we:scripts/operations/cli-adapter.mjs#cwdFlagValue` for the live PR #2122 false-accept this closes: the
  // reader used to be built with NO arguments, so `--cwd=<lane>` steered the jurors' working tree while the
  // DIFF still came from `REPO_ROOT`. `createReviewPrReader`'s own `cwd` default is `REPO_ROOT`, so an
  // invocation with no `--cwd` is byte-identical to before.
  // `review.seatsByTouchSet` — `securitySeat` is the CALLER's choice, made before the run starts (the review
  // daemon's `review-loop-cli.mjs#chooseSecuritySeat`) or read off a saved run on `--resume` (below); default: seated.
  [REVIEW_PR_OP]: ({ json = false, cwd = null, securitySeat = true, cardOnlyLight = false, resumeId = null,
    sinkFactory = createReviewPrSinks } = {}) => {
    // A bad id or torn record falls back to the live roster, so the adapter's own resume read refuses it
    // normally instead of this builder aborting resolveOperation with the root usage.
    let savedRun = null;
    if (resumeId) { try { savedRun = createFileRunStore().read(resumeId); } catch { savedRun = null; } }
    const seatSettings = loadReviewSeatSettings({ aiRouting: aiRoutingInputs('review', resolveAiRouting()).coordinator });
    const live = { codexAdvisory: codexAdvisoryFromEnv(), correctnessAdvisory: correctnessAdvisoryFromEnv(),
      antigravityReview: antigravityReviewFromEnv() };
    // A saved run keeps the roster it started with at every cursor position (`reviewSeatOptionsForRun`).
    const seats = savedRun?.op === REVIEW_PR_OP
      ? reviewSeatOptionsForRun(savedRun, seatSettings, live) : { securitySeat, cardOnlyLight, ...live, seatSettings };
    return {
      declaration: reviewPrOperation({
        ...seats,
        readPr: createReviewPrReader(cwd ? { cwd } : {}),
      }),
      sinks: sinkFactory({ json, ...(cwd ? { cwd } : {}) }),
    };
  },
  // backlog/xzdi27a-* — the sibling of `review-pr` for a BACKLOG CARD instead of a PR diff (no `gh`, no diff,
  // no confirm suspend: a prep review's verdict is a note + a commit, applied in one CLI call end to end).
  [REVIEW_PREP_OP]: () => ({
    declaration: reviewPrepOperation({ readPrep: createReviewPrepReader() }),
    sinks: createReviewPrepSinks(),
  }),
  // #xrk6hmj — carry a verdict from a host with no GitHub credential to the CI job that has one. The request's
  // rules are the APPLIER's, passed in rather than restated: one answer to "is this request legal".
  [RECORD_VERDICT_OP]: () => ({
    declaration: recordVerdictOperation({ readRun: createRunReader() }, { validateRequest, appliableTargets: APPLIABLE_TARGETS }),
    sinks: createRecordVerdictSinks(),
  }),
  // #xp240uk — the step between "work done" and "open a PR", which was hand-rolled shell every time. Two
  // compute steps and no sink, so the HTTP adapter derives a GET with no run record, exactly as `suggest-next`
  // and `gate-health` do.
  [VERIFY_OP]: ({ verifyIO = {} } = {}) => {
    let refusal;
    const checks = createChecksRunner({ ...verifyIO, spawn: (...args) => {
      const result = verifyIO.spawn ? verifyIO.spawn(...args) : spawnSync(...args);
      refusal = selectionRefusalFromOutput(result);
      return result;
    } });
    return {
      declaration: verifyOperation({ runChecks: input => {
        refusal = null;
        const finding = checks(input);
        if (refusal) finding.checks = finding.checks.map(check => ({ ...check, outcome: 'unrun', reason: refusal.detail }));
        return finding;
      } }),
      finish: ({ run, code, lines, json }) => {
        if (!refusal) return { code, lines };
        const verdict = { ...run.verdict, ...refusal };
        if (json) {
          const payload = JSON.parse(lines.join('\n'));
          return { code: 3, lines: [JSON.stringify({ ...payload, verdict }, null, 2)] };
        }
        return { code: 3, lines: [...lines, `verify: refused (exit 3) — ${refusal.detail}`] };
      },
    };
  },
  [PR_SIZE_OP]: () => ({
    declaration: prSizeOperation({ readDiff: createPrSizeReader() }),
    finish: finishPrSize,
  }),
  [DELIVERY_FLOW_OP]: () => ({
    declaration: deliveryFlowOperation({ readFlow: createDeliveryFlowReader() }),
    sinks: {},
    finish: finishDeliveryFlow,
  }),
  // #x4omld5 — put the bug back and prove the guard goes red. UNLIKE `verify` above it has a SINK, and that
  // is deliberate: its probe writes to a source file, so declaring the transaction as an `effect` keeps the
  // operation off `./http-adapter.mjs`'s GET-only read-only surface. See the effect's own comment.
  [MUTATION_CHECK_OP]: () => ({
    declaration: mutationCheckOperation(),
    sinks: createMutationCheckSinks(),
  }),
  // #5466 — the revert-red check: revert a fix's source changes (keep its tests), require the new tests to go red.
  // Same transaction shape and the same reason for a sink as `mutation-check` above.
  [REVERT_RED_CHECK_OP]: () => ({
    declaration: revertRedCheckOperation(),
    sinks: createRevertRedCheckSinks(),
  }),
  // #xkp1mv8 — a thin wrap of the existing `we:scripts/gap-sweep-status.mjs` CLI. UNLIKE `verify` above, its
  // one step is an `effect`: `mode: 'snapshot'` writes a file, so the step kind must keep the whole operation
  // off `./http-adapter.mjs`'s GET-only surface regardless of which mode a given call chooses. See the
  // declaration's own comment.
  [GAP_SWEEP_STATUS_OP]: () => ({
    declaration: gapSweepStatusOperation(),
    sinks: createGapSweepSinks(),
  }),
  // #3383 — mechanizes the GH #77683 zombie-session workaround: a background session whose process has died
  // but whose `<config-dir>/jobs/<id>/` directory is never cleaned up, so `claude agents --json --all` lists
  // it forever and `claude stop`/`claude rm` both fail against it. `read`→`assess` replay the EXACT liveness
  // rule `reconcile-core.mjs#assessLiveness` already uses (imported, never re-derived); `authorize` is a real
  // human `confirm` because the effect touches `~/.claude`, not this repo's own tree; `move` quarantines the
  // job directory (never deletes it) and is a no-op unless BOTH the verdict and the human agree.
  // read → plan → write: the operator's audited round extension, read back through the cap's own counter.
  [EXTEND_ROUNDS_OP]: () => ({
    declaration: extendRoundsOperation({ readExtensionContext: createExtendRoundsReader() }),
    sinks: createExtendRoundsSinks({ regate: runRedTeamGateForPr }),
  }),
  // #4979 — read → plan → write: the operator's referral ruling, pinned to the live head, read back through the gate.
  [RECORD_REFERRAL_RULING_OP]: () => ({
    declaration: recordReferralRulingOperation({ readRulingContext: createRecordReferralRulingReader() }),
    sinks: createRecordReferralRulingSinks(),
  }),
  // Card 334 — read → plan → write: the operator lands an approved human-only (workflow-file) PR the drain may not
  // enqueue. The drain's own gate reads on the exact head, then label → enqueue as the operator → verify → comment.
  [LAND_HUMAN_ONLY_OP]: () => ({
    declaration: landHumanOnlyOperation({ readLandContext: createLandHumanOnlyReader() }),
    sinks: createLandHumanOnlySinks(),
    finish: finishLandOutcome,
  }),
  [CLEAR_STUCK_SESSION_OP]: () => ({
    declaration: clearStuckSessionOperation({ readStuckFacts: createClearStuckSessionReader() }),
    sinks: createClearStuckSessionSinks(),
  }),
  // Batch close/reopen declare guarded writing effects; dry-run inputs do not make them reads.
  [CLOSE_ITEMS_OP]: () => ({ declaration: closeItemsOperation({ readCloseItemsContext: createCloseItemsReader() }), sinks: createCloseItemsSinks(), finish: finishItemsOutcome }),
  [REOPEN_ITEMS_OP]: () => ({ declaration: reopenItemsOperation({ readReopenItemsContext: createReopenItemsReader() }), sinks: createCloseItemsSinks(), finish: finishItemsOutcome }),
  // #xrrpfo7 — `claim`'s sibling: the CLOSE of the lifecycle whose OPEN #3034 declared. Same shape (read →
  // plan → write), same guarded writer, and the guards are REPLAYED from `we:scripts/backlog.mjs`'s
  // `transition()` rather than reinvented.
  [RESOLVE_OP]: () => ({
    declaration: buildResolveOperation({ readResolveContext: createResolveReader() }),
    sinks: createResolveSinks(),
  }),
  // #xrrpfo7 — the BIRTH of the lifecycle whose open is `claim` and whose close is `resolve`. 45 raw calls
  // in one session, the most-invoked backlog verb, and no operation over it until now.
  [SCAFFOLD_OP]: () => ({
    declaration: scaffoldOperation({ readScaffoldContext: createScaffoldReader() }),
    sinks: createScaffoldSinks(),
  }),
  // #3383 — the epic's own gap, closed: `scaffold` above writes a card and stops, leaving it invisible to
  // `we:scripts/conveyor/tick-core.mjs#planTick` until a session separately remembers `queue.mjs add`. This
  // wraps scaffold's own read/plan/write (unchanged) and adds the clear-for-build hand-off as a second effect,
  // so filing an item has ONE declared call end to end instead of a card + a separately-remembered gesture.
  // Graduated from `origin/lane/mechanical-dispatcher` (#3548); see `file-item.mjs`'s own header.
  [FILE_ITEM_OP]: () => ({
    declaration: fileItemOperation({ readScaffoldContext: createFileItemReader() }),
    sinks: createFileItemSinks(),
  }),
  [FILE_HELD_CARDS_OP]: (opts = {}) => ({
    declaration: fileHeldCardsOperation(),
    sinks: createFileHeldCardsSinks(),
    finish: outcome => finishFileHeldCards(outcome, opts.json),
  }),
  [SUGGEST_NEXT_OP]: () => ({
    declaration: suggestNextOperation({
      loadBoard: createBoardReader(),
      loadExclusions: createExclusionReader(),
    }),
    // NO SINKS, AND NOT AN OVERSIGHT: every step is `compute`, so the declaration cannot produce an effect
    // for a sink to apply. `applyPendingEffects` is never reached, and the HTTP adapter reads the same step
    // kinds to give this operation a GET-only, record-free surface.
    sinks: {},
  }),
  // Registering here is what makes `gate-health` callable at all. It shipped unregistered in PR #1163, so
  // `resolveOperation` threw and its "callable from the command line and over HTTP" claim was false — the
  // reviewer could only run it by hand-writing the wiring. Same no-sinks reasoning as `suggest-next`.
  // #xewnork — did a check actually RUN on the head that is there now? Read-only, same no-sinks reasoning as
  // `suggest-next` and `gate-health`: every step is `compute`, so no effect exists for a sink to apply.
  [STALE_STATE_OP]: () => ({
    declaration: staleStateOperation({ readState: createStaleStateReader({
      laneScan: process.env.WE_HEALTH_WATCH_LANE_SCAN === '1' ? {
        dir: process.env.WE_HEALTH_WATCH_LANE_SCAN_DIR || undefined,
        write: process.env.WE_HEALTH_WATCH_LANE_SCAN_WRITE === '1',
      } : undefined,
    }) }),
    sinks: {},
  }),
  [ADOPTION_MATRIX_OP]: () => ({ declaration: adoptionMatrixOperation({ collect: createAdoptionMatrixReader() }), sinks: {}, finish: finishAdoptionMatrix }),
  [PR_STATUS_OP]: () => ({
    declaration: prStatusOperation({ readPrs: createPrReader() }),
    sinks: {},
    finish: finishPrStatus,
  }),
  // #3856 — plan only, no sinks. Every effect the plan can call for (dispatching a delivery agent, a
  // CI-heal repair, a review, queueing an item) lives behind `land-advance-io.mjs`'s sinks, which this
  // registration never wires in — see `http-adapter.test.mjs`'s `LAND_ADVANCE_OP` read-only pin.
  [LAND_ADVANCE_OP]: () => ({
    declaration: landAdvanceOperation({ readInputs: createLandAdvanceReader({ canonicalRoot: landAdvanceCanonicalRoot().root }) }),
    sinks: {},
  }),
  [PR_RECONCILE_OP]: () => ({
    declaration: prReconcileOperation({ readPrs: createPrReconcileReader() }),
    sinks: {},
  }),
  [RUNNER_ACTIVITY_OP]: () => ({
    declaration: runnerActivityOperation({ readActivity: createRunnerActivityReader() }),
    sinks: {},
  }),
  // #4056 (under #3383) — who owns each open PR's next move, and is that owner alive. Read-only, same no-sinks
  // reasoning as `runner-activity`/`stale-state`: every step is `compute`, and the reconcile pass it calls
  // plans without dispatching.
  [PR_OWNERSHIP_OP]: () => ({
    declaration: prOwnershipOperation({ readOwnership: createPrOwnershipReader() }),
    sinks: {},
  }),
  [ITEM_ACTIVITY_OP]: () => ({
    declaration: itemActivityOperation({ readActivity: createItemActivityReader() }),
    sinks: {},
  }),
  [AGENT_ACTIVITY_OP]: () => ({
    declaration: agentActivityOperation({ readActivity: createAgentActivityReader() }),
    sinks: {},
  }),
  // #4067 (epic #4075, under #3383) — the live daemon status page. Read-only, same no-sinks reasoning as
  // `runner-activity`/`gate-health`/`suggest-next`: every step is `compute`, so no effect exists for a sink
  // to apply. `collectDaemonStatus`'s real launchd/lease/log/git reads are bound here, and ONLY here.
  [DAEMON_STATUS_OP]: () => ({
    declaration: daemonStatusOperation({ collect: collectDaemonStatus }),
    sinks: {},
  }),
  // R258 — measured CPU/memory capacity; read-only, no effect sinks.
  'capacity-calendar': () => ({ declaration: capacityCalendarOperation({ collect: capacityCalendar }), sinks: {}, finish: finishCapacityCalendar }),
  [HOST_CAPACITY_OP]: () => ({
    declaration: hostCapacityOperation({ collect: collectHostCapacity }),
    sinks: {},
    finish: finishHostCapacity,
  }),
  // Card xb0iuxq (epic #4075, under #3383) — the mechanical "who's holding/waiting on the heavy-admission pool"
  // report (the operator's own hand-built report, made mechanical). Read-only, same no-sinks reasoning as
  // `daemon-status`/`runner-activity`: every step is `compute`. `collectHeavyQueue`'s real `admissionStatus`/
  // `ps`/`git` reads are bound here, and ONLY here.
  [HEAVY_QUEUE_OP]: () => ({
    declaration: heavyQueueOperation({ collect: collectHeavyQueue }),
    sinks: {},
  }),
  // Card xkuflno — read-only resource snapshot and shadow admission verdicts; IO bound here.
  [RESOURCE_STATUS_OP]: () => ({
    declaration: resourceStatusOperation({ collect: () => ({ snapshot: readSnapshot(), ...loadResourcePolicy(), nowMs: Date.now() }) }),
    sinks: {},
    finish: finishResourceStatus,
  }),
  // R313/R349 — SHADOW measured worker cap beside the step rule; reads resource history, logs one jsonl row per run.
  [WORKER_CAPACITY_OP]: () => ({
    declaration: workerCapacityOperation({ collect: () => {
      const paths = resourcePaths();
      let historyText = ''; try { historyText = readFileSync(paths.history, 'utf8'); } catch { /* no history yet */ }
      return { historyText, load1: loadavg()[0], nowMs: Date.now(),
        settings: resolveWorkerCapacitySettings({ settings: readSettings(), env: process.env }) };
    } }),
    sinks: {},
    finish: finishWorkerCapacity({ log: (row) => appendResourceLog(join(dirname(resourcePaths().history), 'worker-capacity-shadow.jsonl'), row) }),
  }),
  [DELIVERY_CAPACITY_OP]: () => ({
    declaration: deliveryCapacityOperation({ collect: () => {
      const policy = resolveDeliveryCapacity();
      const fields = 'number,headRefName,body,labels,files,additions,deletions,updatedAt';
      const repo = ghRepoSlug(DEFAULT_REPO_KEY);
      const failures = [];
      let prs = null;
      let host = null;
      let incomplete = false;
      try { prs = readSharedOpenPrs({ repo, fields }); }
      catch { failures.push('shared PR reader failed'); }
      if (prs === null) {
        try {
          prs = JSON.parse(String(execFileSyncThrottled('gh', ['pr', 'list', '--repo', repo,
            '--state', 'open', '--limit', '200', '--json', fields],
          { encoding: 'utf8', timeout: 30000, maxBuffer: 8 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] })));
          incomplete = Array.isArray(prs) && prs.length >= 200;
          if (!Array.isArray(prs) || incomplete) failures.push('PR list unreadable or at 200-PR limit; inspect full population');
        } catch { failures.push('open PR collection failed'); }
      }
      try {
        const probe = (file, args) => String(execFileSync(file, args,
          { encoding: 'utf8', timeout: 5000, maxBuffer: 262144, stdio: ['ignore', 'pipe', 'pipe'] }));
        const top = probe('top', ['-l', '2', '-s', '1', '-n', '0']);
        const idle = [...top.matchAll(/CPU usage:.*?([\d.]+)% idle/g)].at(-1);
        const vm = probe('vm_stat', []);
        const load = /\{\s*([\d.]+)/.exec(probe('sysctl', ['-n', 'vm.loadavg']));
        const pageSize = /page size of (\d+)/.exec(vm);
        const free = /Pages free:\s*(\d+)/.exec(vm);
        const inactive = /Pages inactive:\s*(\d+)/.exec(vm);
        if (!idle || !pageSize || !free || !inactive || !load) throw new Error('incomplete host evidence');
        host = { idlePct: Number(idle[1]), load1: Number(load[1]), memGb: (Number(free[1]) + Number(inactive[1])) * Number(pageSize[1]) / 2 ** 30 };
        if (!Number.isFinite(host.idlePct) || !Number.isFinite(host.memGb) || !Number.isFinite(host.load1)) throw new Error('invalid host evidence');
      } catch { failures.push('host CPU/memory/load collection failed; inspect top/vm_stat/sysctl'); }
      let overrides = { readable: false, values: {} };
      try {
        overrides = { ...readOperatorOverrides(), holdReason: lastOverrideReason('deliveryCapacity.holdUntil') };
      } catch { /* unreadable stays fail-closed */ }
      const result = assessCapacity({ prs, host, policy, incomplete, overrides,
        ...(failures.length ? { fallbackReason: `${failures.join('; ')}; count-mode fallback` } : {}) });
      // Legacy throughput is informational: failed reads stay unknown and never imply zero merges.
      result.mergedCount2h = null;
      try {
        const merged = JSON.parse(String(execFileSyncThrottled('gh', ['pr', 'list', '--repo', repo,
          '--state', 'merged', '--limit', '60', '--json', 'mergedAt'],
        { encoding: 'utf8', timeout: 30000, maxBuffer: 262144, stdio: ['ignore', 'pipe', 'pipe'] })));
        const nowMs = Date.now();
        if (Array.isArray(merged) && merged.every(pr => typeof pr?.mergedAt === 'string' && Number.isFinite(Date.parse(pr.mergedAt)))) {
          result.mergedCount2h = merged.filter(pr => {
            const ms = Date.parse(pr.mergedAt);
            return ms >= nowMs - 2 * 3600000 && ms <= nowMs;
          }).length;
        }
      } catch { /* unknown throughput */ }
      // Reads never write: an expired override is ignored and shown in the readout until the next hold, pin or clear.
      return result;
    } }),
    sinks: {},
    finish: (args) => finishDeliveryCapacity(args, { tune: createDeliveryCapacityTune() }),
  }),
  // xcbwt4r — "is this lane's head gated by the pre-PR review, and what do I run?". Read-only (every step is
  // `compute`, so no sinks); the real `checkPrePrReview` read is bound here, and ONLY here.
  [PRE_PR_CHECK_OP]: () => ({
    declaration: prePrCheckOperation({ check: createPrePrCheckReader() }),
    sinks: {},
    finish: finishPrePrCheckOutcome,
  }),
  // Card 105 — the maintenance pause (start|status|end). Effects go through `createMaintenanceSinks`, sink bound ONLY here.
  [MAINTENANCE_OP]: () => ({
    declaration: maintenanceOperation(),
    sinks: createMaintenanceSinks(),
  }),
  [UPDATE_BRANCH_OP]: () => ({
    declaration: updateBranchOperation(),
    sinks: createUpdateBranchSinks(),
    finish: finishUpdateBranch,
  }),
  [FIX_HOLD_RELEASE_OP]: () => ({
    declaration: fixHoldReleaseOperation(),
    sinks: createFixHoldSinks(),
    finish: finishFixHoldRelease,
  }),
  // free-scope — rules 21/26 of the operator handoff: are these files free of every open PR and every running
  // agent's declared scope? Read-only (no sinks). Register/release live in free-scope-cli.mjs.
  'operator-session-bootstrap': () => ({ declaration: operatorSessionBootstrapOperation({ collect: bootstrapPlan }), sinks: {}, finish: finishBootstrap }),
  [FREE_SCOPE_OP]: () => ({
    declaration: freeScopeOperation({ collect: collectFreeScope }),
    sinks: {},
  }),
  'urgent-verify': () => ({
    declaration: op('urgent-verify', {
      input: { sha: { type: 'string' } }, verdictFrom: 'assess',
      verify: effect({ reads: ['input.sha'], effects: ({ input }) => [{ type: 'urgent-verify.run', payload: input, idempotent: false }] }),
      assess: compute({ reads: ['findings.verify'], fn: ({ findings }) => {
        const entry = findings.verify?.effects?.[0];
        if (entry?.status !== 'applied' || !entry.result) throw new Error('urgent-verify did not complete');
        return entry.result;
      } }),
    }),
    sinks: { 'urgent-verify.run': input => urgentVerify(input) },
    // A missing verdict is never success.
    finish: ({ run, code, lines }) => run?.verdict ? { code: run.verdict.deferred === true ? 75 : run.verdict.ok === true ? 0 : 1, lines: [JSON.stringify(run.verdict)] } : { code: code || 1, lines },
  }),
  'urgent-sweep': () => ({
    declaration: op('urgent-sweep', {
      input: {}, verdictFrom: 'assess',
      verify: effect({ reads: [], effects: ({ input }) => [{ type: 'urgent-sweep.run', payload: input, idempotent: false }] }),
      assess: compute({ reads: ['findings.verify'], fn: ({ findings }) => {
        const entry = findings.verify?.effects?.[0];
        if (entry?.status !== 'applied' || !entry.result) throw new Error('urgent-sweep did not complete');
        return entry.result;
      } }),
    }),
    sinks: { 'urgent-sweep.run': input => urgentSweep(input) },
    finish: ({ run, code, lines }) => run?.verdict ? { code: run.verdict.ok ? 0 : 1, lines: [JSON.stringify(run.verdict)] } : { code, lines },
  }),
  'codex-audit': () => ({
    declaration: op('codex-audit', {
      input: { base: { type: 'string' }, head: { type: 'string' } },
      verdictFrom: 'assess',
      audit: effect({ reads: ['input.base', 'input.head'], effects: ({ input }) => [{
        type: 'codex-audit.run', payload: input, idempotent: false,
      }] }),
      assess: compute({ reads: ['findings.audit'], fn: ({ findings }) => {
        const entry = findings.audit?.effects?.[0];
        if (entry?.status !== 'applied' || !entry.result) throw new Error('codex-audit: audit did not complete');
        return entry.result;
      } }),
    }),
    sinks: { 'codex-audit.run': createCodexAuditSink() },
    finish: finishCodexAudit,
  }),
  [PROTOTYPE_LOAD_OP]: () => ({ declaration: prototypeLoadOperation(),
    sinks: { [PROTOTYPE_LOAD_EFFECT]: (input) => createPrototypeLoader(prototypeLoadDeps())(input) },
    finish: ({ run, code, lines, json }) => run?.verdict ? {
      code: run.verdict.ok ? 0 : 1,
      lines: [JSON.stringify(json ? run.verdict : Object.fromEntries(
        ['ok', 'daemon', 'clone', 'registered', 'adopted', 'stopReason', ...(run.verdict.stale?.length ? ['stale'] : [])].map((key) => [key, run.verdict[key]])))],
    } : { code, lines } }),
  // Card xn2wf9t (#3383 follow-up) — the operator's "how close is each non-Claude review seat provider to its
  // own daily call cap" one-liner, `heavy-queue`-style. Read-only, same no-sinks reasoning: every step is
  // `compute`. The real scorecard-store + reservation-ledger read (`readSeatCapUsage`) is bound here, and ONLY here.
  [REVIEW_SEAT_CAPS_OP]: () => ({
    declaration: reviewSeatCapsOperation({ collect: () => readSeatCapUsage() }),
    sinks: {},
  }),
  [GATE_HEALTH_OP]: () => ({
    declaration: gateHealthOperation({ loadHistory: createHistoryReader({ classify: classifyFollowUp }) }),
    sinks: {},
  }),
  // backlog `xaxks4j` (epic `xjtmptc`) — the /telemetry operator page's one data producer. Read-only, same
  // no-sinks reasoning as `gate-health`/`suggest-next`/`pr-status`: every step is `compute`, so no effect
  // exists for a sink to apply.
  [TELEMETRY_SUMMARY_OP]: () => ({
    declaration: telemetrySummaryOperation({ loadFacts: createTelemetrySummaryReader() }),
    sinks: {},
  }),
  [GRADUATION_PROGRESS_REPORT_OP]: () => ({
    declaration: graduationProgressReportOperation({
      readScorecards: createScorecardReader(),
      readPromotions: createPromotionsReader(),
      readProbation: createProbationReader(),
      selectSupervisionLevel,
      backdownThresholds: DEFAULT_BACKDOWN_THRESHOLDS,
    }),
    sinks: {},
  }),
  // #xrpo1 — the gap: no operation reached `deriveReviewDisposition` (`we:scripts/lib/review-core.mjs`), so a
  // caller through the engine had to reach around it into `review-core.mjs`/`review-escalation.mjs` directly.
  // Read-only, same no-sinks reasoning as `pr-status`/`gate-health`/`suggest-next`: every step is `compute`,
  // and the disposition call itself lives in `route-pr-outcome-io.mjs` (not this declaration) so the
  // declaring module stays an import-graph leaf — see that file's header for why.
  [ROUTE_PR_OUTCOME_OP]: () => ({
    declaration: routePrOutcomeOperation({ readPrView: createRouteOutcomeReader() }),
    sinks: {},
  }),
  // #3037 — the first operation whose effect STARTS work instead of finishing it. Its one sink launches a
  // delivery agent and returns an in-flight marker; the matching OBSERVER is registered by the waker
  // (`we:scripts/operations/wake.mjs`), which is the process that polls it. Both live in `dispatch-lane-io.mjs`.
  [DISPATCH_ELIGIBILITY_OP]: () => ({
    declaration: dispatchEligibilityOperation({
      readTick: createTickReader({ recordLiveness: (stamped) => stamped }),
    }),
    sinks: {},
  }),
  [DISPATCH_LANE_OP]: () => ({
    declaration: dispatchLaneOperation({ readTick: createTickReader() }),
    // `WE_DISPATCH_AGENT_ARGS` is read HERE rather than defaulted inside the sink: the permission mode, the
    // model and the effort a dispatched agent runs under are the operator's call, and a knob only a test can
    // reach is not a knob. Unset → no extra flags, which is the deliberate non-default (a baked-in
    // `--dangerously-skip-permissions` would widen every agent this ever launches).
    sinks: createDispatchSinks({ extraArgs: agentArgsFromEnv() }),
  }),
  // #3034 — the is-the-engine-too-heavy probe: `compute` → `compute` → `effect`, no judge, no confirm.
  // Registering here is what makes `node run.mjs claim --ref=<NNN>` work; `we:scripts/backlog.mjs claim`
  // (the real command-line caller) routes through the SAME declaration (`we:scripts/backlog.mjs`'s
  // `claimViaOperation`), not a second implementation.
  [CLAIM_OP]: () => ({
    declaration: claimOperation({ readClaimContext: createClaimReader() }),
    sinks: createClaimSinks(),
  }),
  // #3150 — the multi-agent committee. The SECOND operation whose effects start work instead of finishing it,
  // and the proof that #3037's long-running-effect machinery generalises: it reuses `dispatch: true` +
  // `inFlight(handle)` + the observer contract whole and adds no mechanism of its own. Its declaration takes NO
  // injected reader — every input is a declared field and the panel's reports arrive on the run record as the
  // `investigate` step's own finding — so this entry binds sinks only. The matching OBSERVER is registered by
  // the waker (`we:scripts/operations/wake.mjs`), which is the process that polls it.
  // Opening a PR goes THROUGH `we:scripts/pr-land.mjs`, which already owns the lane-ref guard, the bodyless-PR
  // refusal, the park label and the #2833 verify finish-guard. This declaration re-decides none of them; it
  // exists so the step is reachable as an operation instead of by reaching for the GitHub connector directly,
  // which is how three PRs in one session skipped every one of those guards and one shipped red.
  //
  // PARK_LABELS is the home's own, injected rather than restated: a second list here could ask for a park the
  // home refuses.
  [GRADUATE_CHAIN_OP]: () => ({ declaration: graduateChainOperation({}), sinks: createGraduateChainSinks(), finish: finishGraduateChain }),
  [OPEN_PR_OP]: () => ({
    declaration: openPrOperation({ parkLabels: PARK_LABELS, deriveRef: () => deriveLaneRef() }),
    sinks: createOpenPrSinks(),
  }),
  [EXPLORE_OP]: () => ({
    declaration: exploreOperation(),
    // The SAME `WE_DISPATCH_AGENT_ARGS` a dispatched delivery agent runs under, and deliberately not a second
    // knob: a committee panelist and a delivery agent are the same kind of spawned background session, so an
    // operator who set the permission mode for one meant it for both. Unset → no extra flags.
    sinks: createExploreSinks({ extraArgs: exploreAgentArgsFromEnv() }),
  }),
  // The other half of the file transport `review-pr-io.mjs` already reads from: on a host where `gh` cannot
  // authenticate, the view is staged by hand, and a hand-assembled view drops a field by omission. The reader
  // DEFAULTS every one of those to empty, so an absent `labels` makes a `review:human` PR look clearable.
  // This refuses an incomplete view before it is written.
  //
  // THE FIELD LIST AND THE FILENAME ARE THE READER'S OWN, injected here rather than restated in the
  // declaration — the same single-home wiring `record-verdict` uses for the applier's validator. A second
  // namer would send the review to a different file than the one staged (#1466).
  //
  // #xaoja7a — THE READER ALSO GETS `prViewFileName`, for the same single-home reason the declaration does.
  // The CI transport reads `ops/pr-views/views/<name>.json` and the staging step writes `<dir>/<name>.json`;
  // if those two names could disagree, `--fromTransport` would wait forever on a file CI had already published
  // under the other spelling. One namer, two consumers.
  [STAGE_PR_VIEW_OP]: () => ({
    declaration: stagePrViewOperation(
      { readPayload: createPayloadReader({ viewFileName: prViewFileName }) },
      { fields: PR_VIEW_FIELDS, viewFileName: prViewFileName, defaultDir: defaultViewDir() },
    ),
    sinks: createStagePrViewSinks(),
  }),
  // #3723 (under epic #3383) — refreshes the Decision Docket's data: fetch, refuse a primary checkout or one
  // whose HEAD is not the ref, run THAT checkout's own generator with outputs under `<coordination root>/docket/`
  // (nothing inside any checkout, nothing committed), and hash the data (clock fields removed) against the last
  // run. Only a changed hash (or `--force`) renders the page and writes ONE `publish-owed.json` hand-off — which
  // carries the Artifact URL to republish (read from the tracked `skills-src/decision-docket/artifact.json`) and
  // the parseOk:false count + item numbers, so a session sees at a glance whether hand-fill is owed. The publish
  // itself is a session's `Artifact` call (`we:skills-src/decision-docket/SKILL.md`), never this operation. Last
  // stdout line is `publish: owed` or `publish: none`.
  [DOCKET_REFRESH_OP]: () => ({
    declaration: docketRefreshOperation({ readFacts: createDocketRefreshReader() }),
    sinks: createDocketRefreshSinks(),
    finish: finishDocketOutcome,
  }),
  // Read-only (every step is compute, no sinks): for EVERY open PR, one `waitingOn` state + actor + since, folded from
  // labels, hold comments, red-team gate records, the drain's skip reasons and live review/fix jobs; STALLED rows carry
  // the exact next command. `finish` prints the table; `--json` carries the same report as the verdict.
  [PR_SWEEP_OP]: () => ({
    declaration: prSweepOperation({ readSweep: createPrSweepReader(), assess: assessPrSweep }),
    sinks: {},
    finish: finishPrSweep,
  }),
  // Held card 119 — the repeatable, no-LLM perf snapshot: recomputes the Opus perf sweep's numbers (verify markers,
  // heavy-admission records, build-dispatch tick log, CI via gh, coroner changeRequests, fix outcomes, executor
  // receipts), appends ONE schema-versioned row to `.operations/metrics/perf/snapshots.jsonl` (knob `--store`), keeps
  // the day's raw coroner JSON beside it, and prints the diff vs the 2026-10-07 baseline and vs the last snapshot, each
  // change tagged with the PRs merged in between. `--backfill --apply` writes the baseline row from the archive.
  [PERF_SNAPSHOT_OP]: () => ({
    declaration: perfSnapshotOperation({ readFacts: createPerfSnapshotReader() }),
    sinks: createPerfSnapshotSinks(),
    finish: finishPerfSnapshot,
  }),
  // #3383 (graduated under #3892) — the SAFE conveyor restart: refuse under a just-spawned build agent,
  // SIGTERM the process that actually owns the loop, confirm it went down by EVIDENCE, sweep a leaked lease,
  // start fresh. The one operation whose effects SIGNAL and SPAWN processes, which is why its declaration is
  // asserted to hold neither (`restart-runner.mjs`'s import graph) and every verb lives in the io shell.
  //
  // `classifyLease` is handed to the SINKS from the declaration rather than re-imported inside the io shell:
  // the "a lease is stale only when the heartbeat is past its TTL AND the pid is dead" rule decides both
  // whether to sweep and whether a launch may proceed, and a second implementation of it on the io side is
  // precisely the drift this wiring exists to prevent.
  [RESTART_RUNNER_OP]: () => ({
    declaration: restartRunnerOperation({ readRestartFacts: createRestartReader() }),
    sinks: createRestartRunnerSinks({ classifyLease }),
  }),
  // #3383 (graduated under #3892) — keeps the `## Priority order` section of the epic's tracker card in step
  // with the cards: drops resolved lines, adds unlisted ones with an unwritten `why`, renumbers, and flags
  // cards that landed but are still open. A dry run by default; `--apply` rewrites the section in the
  // checkout it is run from and never commits or pushes. `finish` prints the plan as a readable diff first
  // (plain mode); `--json` carries the same plan as `verdict`.
  [PRIORITY_SYNC_OP]: () => ({
    declaration: prioritySyncOperation({ readFacts: createPrioritySyncReader() }),
    sinks: createPrioritySyncSinks(),
    finish: finishPriorityOutcome,
  }),
  // Card xvz55jf (epic #3931, "Live work transparency on Plateau /wip") — ONE JSON snapshot of machine health:
  // daemons, open health episodes, the test queue, lane pools, the drain's last pass, GitHub App auth, and
  // machine load. Read-only, same no-sinks reasoning as `daemon-status`/`heavy-queue`: every step is `compute`.
  // `collectLiveState`'s real reads (launchd/lease/log via the daemon-status collector, the heavy-admission
  // pool, the health watch's own store, `lane-pool.mjs status --json` per constellation repo, the drain
  // daemon's `history.jsonl`, the GitHub App status file, `os.loadavg`/`os.cpus`) are bound here, and ONLY here.
  [LIVE_STATE_OP]: () => ({
    declaration: liveStateOperation({ collect: collectLiveState }),
    sinks: {},
  }),
  // Card x20lkf6 (epic #3931) — the RUNNING section: every session/job (background dispatches, the operator's
  // interactive chats, subagents), joined to its card/PR via `agent-activity.mjs` (#3932), classified into
  // working / waiting-for-a-test-slot / idle-too-long / blocked-on-a-permission-prompt / dead, sorted stuck and
  // dead first. Read-only, same no-sinks reasoning as `agent-activity`/`heavy-queue`. `collectLiveWork`'s real
  // reads (`claude agents --json`, review-job records, lane leases, each row's own transcript/log mtime, a pid
  // liveness probe, the heavy-admission pool) are bound here, and ONLY here.
  [LIVE_WORK_OP]: () => ({
    declaration: liveWorkOperation({ collect: collectLiveWork }),
    sinks: {},
  }),
  // Card x4z1vez (Plateau /sessions, S2) — one row per session: live-work rows plus ended Claude jobs inside
  // `--ended-within`. Read-only, no sinks. Reads bound in `./sessions-io.mjs`.
  [SESSIONS_OP]: () => ({
    declaration: sessionsOperation({ collectLive: createLiveCollector(), readHistory: createSessionHistoryReader() }),
    sinks: {},
  }),
});

/**
 * THE COMMAND LINE'S JUDGE FACTORY — the one place `--cwd`/`--model`/`--provider` become a juror's spawn
 * options (#3151, extended for `--provider` by #xqa9ttq).
 *
 * EXPORTED SO THE TEST DRIVES THIS FUNCTION AND NOT A COPY OF IT. The first cut inlined the arrow below and the
 * suite re-created the same expression, so the precedence was ASSERTED, never EXERCISED: deleting the flags
 * from this file entirely left 14 of 15 tests green (PR review, finding A). A later edit flipping the order to
 * `env || cwd` would silently make `--cwd` lose to a stale environment variable and reopen #3151 with the gate
 * still green. One copy, imported by both.
 *
 * `--provider` FOLLOWS THE SAME FLAG-WINS-ENV-FALLBACK SHAPE as `--cwd`, via `JUDGE_PROVIDER` — an operator who
 * wants every juror in a session to default to Codex without typing `--provider=codex` on each command sets
 * the env var once, exactly the workflow `JUDGE_LANE_CWD` already supports for the lane.
 *
 * @param {object} [o]
 * @param {Record<string, (string|undefined)>} [o.env] - the environment to read `JUDGE_LANE_CWD`/`JUDGE_PROVIDER` from.
 * @param {(o: object) => Function} [o.factory] - the judge builder, injected so a test can supply the spawn.
 * @returns {(flags: {cwd: (string|null), model: (string|null), provider: (string|null)}) => Function} `runOperationCli`'s `makeJudge`.
 */
export function createCliJudgeFactory({ env = process.env, factory = createDefaultJudge, operation } = {}) {
  // THE FLAG WINS, and the env var is the fallback — the explicit act beats the ambient one. `|| null` on both,
  // never a fallback to this process's directory: see the `makeJudge` note at the call site.
  return ({ cwd, model, provider } = {}) => factory({
    cwd: cwd || env.JUDGE_LANE_CWD || null,
    model: model || null,
    providerName: provider || env.JUDGE_PROVIDER || 'claude',
    ...(operation ? { operation } : {}),
  });
}

/**
 * Build an isolated registry plus the bindings for ONE named operation. Throws on an unknown name.
 *
 * @param {string} name
 * @param {{json?: boolean, cwd?: string, securitySeat?: boolean, resumeId?: string, sinkFactory?: Function}} [opts] - passed to the
 *   builder before parsing: review-pr uses resumeId to reconstruct its saved roster and json/cwd for its IO.
 *   sinkFactory lets fixtures inject IO while exercising the production control-value forwarding.
 */
export function resolveOperation(name, opts = {}) {
  // `Object.hasOwn`, never a bare bracket read: `OPERATIONS['toString']` on a normal-prototype object returns an
  // INHERITED function, which a `typeof … === 'function'` test then accepts as a real operation. Same hazard the
  // jury enums guard with null-prototype tables (`we:scripts/lib/jury-core.mjs`, #xdompzx).
  const table = opts.cli === true ? { ...OPERATIONS, ...CLI_ONLY_OPERATIONS } : OPERATIONS;
  const build = Object.hasOwn(table, String(name ?? '')) ? table[name] : undefined;
  if (typeof build !== 'function') {
    throw new Error(
      `operations: no operation named ${JSON.stringify(name)} (known: ${Object.keys(OPERATIONS).sort().join(', ')})`
      + ' — if this checkout is behind origin/main, update it with `git pull --ff-only origin main`.'
      + ' After updating, land-human-only can run from a fresh lane: node scripts/run-fresh.mjs land-human-only …',
    );
  }
  // `finish` is OPTIONAL (most builders omit it): a per-operation post-process over `runOperationCli`'s
  // `{run, code, lines}` outcome, for an operation whose stdout needs more than the generic run summary
  // (docket-refresh's `publish: owed|none` trailer, `we:scripts/operations/docket-refresh.mjs#finishDocketOutcome`).
  // Absent, the CLI prints `runOperationCli`'s own lines unchanged — every existing operation is unaffected.
  const { declaration, sinks, finish } = build(opts);
  const registry = createRegistry();
  registry.register(declaration);
  return { declaration, registry, sinks, finish };
}

/** The usage text when no operation is named. */
export function rootUsage() {
  return [
    'usage: run.mjs <operation> [--flags]',
    '',
    `operations: ${Object.keys({ ...OPERATIONS, ...CLI_ONLY_OPERATIONS }).sort().join(', ')}`,
    '',
    'Run `run.mjs <operation> --help` for an operation\'s flags — they are derived from its declaration.',
  ].join('\n');
}

/**
 * build-path-codex-isolation — the per-operation CLI preflight. Today only `dispatch-lane` has one: arm the
 * self re-exec (so a clean fast-forward of this checkout reloads the new code instead of dispatching with the
 * old copy in memory) and refuse a stale dispatcher ({@link assertDispatcherFresh}). Every other operation is
 * untouched. Exported so a test can prove the wiring without spawning the CLI.
 * @param {string} name
 * @param {{arm?: Function, assertFresh?: Function}} [io]
 * @returns {boolean} whether a preflight ran.
 */
export function cliPreflight(name, { arm = armSelfReexecOnFastForward, assertFresh = () => assertDispatcherFresh() } = {}) {
  if (name !== DISPATCH_LANE_OP) return false;
  arm();
  assertFresh();
  return true;
}

/** Use the declared parser for both reader construction and CLI write policy. */
export function operatorControlCliPolicy(name, argv) {
  if (name === FILE_HELD_CARDS_OP) {
    const parsed = parseOperationArgv(fileHeldCardsOperation(), argv);
    if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
    return { zeroWrites: parsed.input['dry-run'], memoryStore: parsed.input['dry-run'] };
  }
  if (!CONTROL_OPS.includes(name)) return { zeroWrites: false, memoryStore: false };
  const parsed = parseOperationArgv(operatorControlOperation(name), argv);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  // Resumed runs retain the normal freshness guard and durable store, even for saved previews.
  const preview = parsed.input.preview === true;
  return { zeroWrites: preview, memoryStore: preview };
}

// The standard main check used across `we:scripts` — importing this module (tests do) must not run the CLI.
const IS_CLI = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (IS_CLI) {
  const [name, ...rest] = process.argv.slice(2);
  if (name === 'worker-pause') { const { main: pause } = await import('./worker-pause.mjs'); const pauseCode = pause(rest); process.exit(pauseCode); } // R480: tiny flag CLI, not a run-record operation
  if (name === 'await-checks') { const { main } = await import('./await-checks.mjs'); const code = main(rest); process.exit(code); } // worker CI wait (guard-bash refuses raw --watch)
  if (name === 'await') { const { main } = await import('./await.mjs'); const code = main(rest); process.exit(code); }
  if (!name || name === '--help' || name === '-h') {
    writeAllSync(1, `${rootUsage()}\n`);
    process.exit(name ? 0 : 2);
  }
  let resolved;
  let controlPolicy;
  try {
    // `rest` is this invocation's OWN argv, known before the declaration is — see `hasJsonFlag`'s doc for why
    // a full `parseOperationArgv` pass cannot run yet at this point.
    // #xu2pp2m — `cwd` rides alongside `json` for the SAME pre-parse reason (see `cwdFlagValue`): the
    // review-pr reader is built here, before the operation's own argv is parsed.
    // `review.seatsByTouchSet` — a `--resume` of a `review-pr` run is registered with the roster the run STARTED with.
    // Match parseOperationArgv: the last occurrence wins, including a bare --resume clearing an earlier one.
    const resumeId = name === REVIEW_PR_OP
      ? rest.findLast((a) => a === '--resume' || a.startsWith('--resume='))?.slice('--resume='.length) : undefined;
    controlPolicy = rest.includes('--help') ? { zeroWrites: false, memoryStore: false } : operatorControlCliPolicy(name, rest);
    resolved = resolveOperation(name, { cli: true, preview: controlPolicy.zeroWrites, json: hasJsonFlag(rest), cwd: cwdFlagValue(rest), resumeId });
  } catch (e) {
    writeAllSync(1, `error: ${String(e.message ?? e)}\n\n${rootUsage()}\n`);
    process.exit(2);
  }
  const { declaration, registry, sinks, finish } = resolved;
  if (rest.includes('--help')) {
    writeAllSync(1, `${buildCliSpec(declaration).usage}\n`);
    process.exit(0);
  }
  // build-path-codex-isolation — `dispatch-lane` starts real work, so it gets the SAME stale-code preflight the
  // review/fix/ci-heal dispatchers already run, BEFORE any run record exists (see `assertDispatcherFresh`).
  try {
    cliPreflight(name);
    assertRunnerFreshness({ declaration, moduleUrl: import.meta.url,
      zeroWrites: controlPolicy.zeroWrites || [HOST_GATE_DRYRUN_OP, DELIVERY_FLOW_OP, PR_TRACE_OP, ADOPTION_MATRIX_OP, JUDGE_SWEEP_FACTS_OP, STALE_STATE_OP, HEALTH_RESPOND_OP, ITEM_ACTIVITY_OP, WHY_OP, PR_SWEEP_OP].includes(name) }, name === HOST_GATE_DRYRUN_OP ? { diagnostic: line => { recordHostGateDryrunWarning(declaration, line); writeAllSync(2, `${line}\n`); } } : undefined); if (name === HOST_GATE_DRYRUN_OP) { const parsed = parseOperationArgv(declaration, rest); if (!parsed.errors.length) await prepareHostGateDryrun(declaration, parsed.input); }
  } catch (e) {
    writeAllSync(2, `${String(e?.message ?? e)}\n`);
    process.exit(1);
  }
  // Only runner-activity promises bounded CLI persistence, including --resume and call logging.
  // These queries need no persisted cursor or call log, including when their evidence stores are read-only.
  const controlPreview = controlPolicy.memoryStore;
  const cliStores = controlPreview ? { store: createMemoryRunStore(), callLog: undefined }
    : name === RUNNER_ACTIVITY_OP ? createRunnerActivityCliStores()
    : [HOST_GATE_DRYRUN_OP, DELIVERY_FLOW_OP, PR_TRACE_OP, ADOPTION_MATRIX_OP, JUDGE_SWEEP_FACTS_OP, STALE_STATE_OP, HEALTH_RESPOND_OP, ITEM_ACTIVITY_OP, WHY_OP, PR_SWEEP_OP, PR_SIZE_OP].includes(name) ? { store: createMemoryRunStore(), callLog: undefined }
    : { store: createFileRunStore(), callLog: createFileCallLogStore() };
  runOperationCli({
    declaration,
    argv: rest,
    registry,
    store: cliStores.store,
    // #3451 — the real, file-backed call-visibility signal. A compute-only operation (gate-health,
    // suggest-next, verify, pr-status) settles in one `driveRun` sweep and never gets a run record; this
    // is the ONLY trace a real CLI invocation of one of those leaves behind.
    callLog: cliStores.callLog,
    sinks,
    // A TOOL-BEARING juror needs a lane of its OWN, and `assertLaneCwd` refuses the spawn without one. This
    // entry point still does not ACQUIRE that lane — it must not lease a resource whose release it cannot
    // guarantee, and a caller that has leased none should get the refusal.
    //
    // WHERE THE LANE COMES FROM (#3151): `--cwd` first, `$JUDGE_LANE_CWD` second. The env var was the ONLY
    // source until this card, which made a documented flag out of a side channel no `--help` mentioned — three
    // independent reviewers hit the refusal on 2026-08-17 and each fell back to a manual review. The env var is
    // KEPT as the fallback rather than replaced: dispatch prompts and shell wrappers already thread it, and
    // breaking them to make a point would trade one paper cut for another. The flag WINS when both are set —
    // the explicit act beats the ambient one.
    //
    // A FACTORY, NOT A JUDGE. The flags are parsed inside `runOperationCli`, so a judge built out here could
    // not see them; `makeJudge` is called with the parsed values ({@link createCliJudgeFactory}, which the
    // suite drives directly rather than re-deriving). `|| null` still holds, and still matters (PR #1178
    // review, blocking 1): an omitted cwd must reach `judgeSpawn` as `null`, never as this process's
    // directory. A review normally runs INSIDE a lane, so the old `process.cwd()` default silently handed the
    // juror the driver's own working tree — the very tree the parent was mid-review of, and one the juror's
    // mandate tells it to mutate. `null` makes the refusal fire, which is what the caller wanted all along. A
    // tool-free juror ignores `cwd`, so every existing operation is unaffected.
    makeJudge: createCliJudgeFactory({ operation: declaration.name }),
    newRunId: () => newRunId(declaration.name),
  })
    .then((outcome) => {
      // `finish` (when the table entry declares one) re-shapes `runOperationCli`'s generic `{run, code, lines}`
      // outcome into the operation's own trailer (e.g. docket-refresh's `publish: owed|none` last line) — every
      // operation that omits it prints `outcome` unchanged, so this is additive, never a behavior change.
      const { code, lines } = typeof finish === 'function'
        ? finish({ run: outcome.run, code: outcome.code, lines: outcome.lines, json: hasJsonFlag(rest) })
        : outcome;
      writeAllSync(1, `${lines.join('\n')}\n`);
      process.exit(code);
    })
    .catch((e) => {
      // The engine and the declaration both REFUSE rather than improvise; a refusal must reach the operator
      // with its own words, never a paraphrase.
      writeAllSync(1, `error: ${String(e?.message ?? e)}\n`);
      process.exit(1);
    });
}
