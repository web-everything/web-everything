#!/usr/bin/env node
/**
 * verify-lane.mjs — run a lane's required suites SYNCHRONOUSLY and record a green/red verification marker
 * keyed to the lane's HEAD commit (#2833, subagent-stall mitigation).
 *
 * WHY. A build subagent's delivery arc is: run the suites, then `pr-land` / `lane-pool release` to finish.
 * Twice one night a subagent BACKGROUNDED its long test run and then yielded/terminated before it finished —
 * leaving the lane mid-flight: producing nothing, never erroring, so nothing reclaimed it. The root cause was
 * that the verification was BACKGROUNDABLE and yielding mid-run LOOKED complete.
 *
 * This is the sanctioned "run your checks" step for the build flow, and it removes that footgun two ways:
 *   1. It runs the suites in the FOREGROUND (streaming stdout/stderr), waiting until they exit — "background then
 *      yield" is no longer the path of least resistance, because the tool itself is a blocking call.
 *   2. It writes a lifecycle MARKER (`.git/.lane-verify`, keyed to HEAD): `running` at start, rewritten to
 *      `green`/`red` at finish. If the process is killed mid-run, the marker is stranded at `running` — so the
 *      delivery gate (`pr-land`'s finish-guard) can SEE the verification never completed and refuse to land.
 *
 * The pure decision half (marker shape + the gate decision `pr-land` calls) lives in `scripts/lib/lane-verify.mjs`.
 *
 * The default build.finalGate is full: the whole unit tier plus standards, through heavy admission.
 * build.finalGate=related selects related tests; build.finalGateStandards defaults to always,
 * retaining standards on every diff. Set finalGateStandards=selected for the verify-settings selection.
 * retryFailed (default 1; WE_VERIFY_RETRY_FAILED, 0 restores legacy isolatedRetry) retries only failed
 * files, including edited files, serially with scaled timeouts.
 * isolatedRetry=off disables all retries; isolatedRetry=timeouts restricts retries to timeout-only failures.
 * At most three files per phase; incomplete inventories or larger failures stay red: fix them or run a fresh
 * verify. Each retry requires a JSON report proving the original failing assertions passed.
 * Green recoveries carry flakes + flaky-retried-green and
 * append advisory host telemetry to <coordination root>/.operations/test-flakes.jsonl; CI is unchanged.
 * Selected Vitest, scan, guard and the recognized full-unit default gate support this. The full default
 * runs tests and standards separately so retry never masks a standards failure. Opaque explicit combined
 * commands retain their original red: their other checks cannot be proven by a Vitest inventory.
 * Broad related-selection fallbacks on a known idle host run direct `npx vitest run` plus mandatory
 * unscoped `node scripts/check-standards.mjs`, independent of package scripts. They require a held
 * heavy-admission slot (timeout refuses) and run always-run guards with executed-file inventory.
 * Explicit --gate commands retain precedence. Settings and their sources are logged through policy-cascade.
 *
 * Usage:
 *   node scripts/verify-lane.mjs                      # run the default full gate (whole unit tier + check:standards) foreground, record green/red for HEAD
 *   node scripts/verify-lane.mjs --gate="npm run test:unit"   # override the suite command (skips diff-driven selection entirely)
 *   node scripts/verify-lane.mjs --repo=~/workspace/.lanes/web-everything/lane-3   # verify a specific lane clone
 *   node scripts/verify-lane.mjs --local              # force every heavy phase to run on THIS host (like `heavy-admission run --local`); marker records local:true. As valid as a remote verify: same suites.
 *     Selected sharded gates keep the shard wrapper (and its executed-file completeness check); every shard runs locally, one at a time, under the parent admission slot (refused if admission timed out).
 *   node scripts/verify-lane.mjs run                  # xpnhz4o — run the SAME default gate foreground, but record NO marker (the fix/ci-heal gate)
 *   node scripts/verify-lane.mjs --json              # machine-readable {sha, status, exitCode} on stdout
 *   node scripts/verify-lane.mjs check               # READ-ONLY: print the current marker's gate verdict for HEAD, run nothing
 *   node scripts/verify-lane.mjs status              # read-only alias of check, with the same flags and verdict
 *   node scripts/verify-lane.mjs check --require-verified   # exit non-zero unless HEAD has a fresh GREEN marker (the gate pr-land applies)
 *   node scripts/verify-lane.mjs check --wait=<ms>   # #4358 — BLOCK internally (polling the marker, not your turn loop),
 *     but ONLY while the marker is `running` — the one status a background process can still move off of. Returns the
 *     instant it settles green/red, and returns everything else (`absent`/`corrupt`/`break-glass`/`head-moved`)
 *     IMMEDIATELY too — waiting longer can never change any of those. A bounded "timeout" is returned only if it is
 *     still `running` when <ms> elapses (clamped to the total verify budget — see MAX_SAFE_WAIT_MS /
 *     waitForVerifySettle in lib/lane-verify.mjs; a dispatched agent keeps each call under its Bash `timeout` by
 *     using `--wait=150000` (150000 ms is the agent max) and re-running on `timeout`). Replaces the old "request, then `check` again
 *     next turn, repeat" loop with ONE blocking call per wait: same sanctioned `check` subcommand
 *     (`we:scripts/guard-bash.mjs`'s allowlist matches on the subcommand word, not the flags after it, so this needed
 *     no guard change), just a flag that does the polling for you instead of handing it back to the caller's own turn
 *     loop.
 *   node scripts/verify-lane.mjs reset                # clear a stale marker so `verify` can start (x4jcqm4) — refuses if a FOREIGN lease is live (own live lease is OK, #3378)
 *   node scripts/verify-lane.mjs request              # #3105 — stamp the `running` marker and return immediately; does NOT run the gate.
 *     Refuses with exit 3 and no marker written when no verify daemon is alive.
 *     The sanctioned call for an interactive agent session: the actual suite run is picked up and executed by
 *     `scripts/conveyor/verify-dispatch.mjs` (via the verify daemon, unbound by the agent tool's foreground
 *     window) on its next tick, which runs the SAME `verify` mode below to completion. An agent that called
 *     `request` then polls `check` across its own turns — each `check` call is a fast marker read, never a
 *     suite run, so no single call can ever exceed the foreground window, no matter how long the gate itself
 *     takes. `request` reuses the exact START-write guard `verify` already applies (a foreign terminal marker is
 *     archived, never clobbered) — it is that guard's own first half, factored out, not a new decision.
 *
 * Exit codes: 0 = green (marker recorded green) / `check` verdict ok / `reset` cleared or was a no-op / `request`
 * accepted; 2 = red (suites failed — marker recorded red) / `check` verdict not-ok; 3 = usage / git error (no
 * marker written) / `request` refused because no verify daemon is alive / `reset` refused because a FOREIGN lease is live (own live lease no longer refuses, #3378).
 */
import './lib/tools-root-guard.mjs';
import { resolveBuildPolicy } from './lib/build-policy.mjs';
import { redFirstWarning } from './lib/tests-first-policy.mjs';
import { RUNNER_LOCK_ROOT, runnerLeaseStatus, probeRunnerLeaseLiveness } from '../skills-src/conveyor/runner-lock.mjs';
import { VERIFY_DAEMON_LEASE_KEY } from '../skills-src/conveyor/verify-daemon.mjs';
import { signalVerifyRequest } from './lib/fix-handoff.mjs';
import { readLockEntry } from './readiness/file-locks.mjs';
import { spawn } from 'node:child_process';
import { createFailureCollector, mergeFailureDetails } from './lib/verify-failures.mjs';
import { createOutputTail } from './lib/output-tail.mjs';
import { isolatedRetryArgv, isolatedRetryFailures, describeIsolatedRetry, isolatedRetryAudit, FLAKY_OUTSIDE_DIFF, STILL_RED_IN_ISOLATION, MAX_TIMEOUT_LOG_BYTES, retryFailedPhase, appendTestFlake, scanFailureDiagnostic, FLAKY_RETRIED_GREEN } from './lib/gate-timeout-retry.mjs';
import * as nodeFs from 'node:fs';
import { writeFileSync, renameSync, existsSync, readFileSync, readdirSync, unlinkSync, lstatSync, mkdtempSync, rmSync, realpathSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { homedir, tmpdir, cpus } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join, resolve } from 'node:path';
import { recordLocalSlotFallback } from './lib/remote-fallback-log.mjs';
import { recordTerminalVerifyOutcome, clearDeferredMarker } from './lib/lane-verify-deferred.mjs'; // R893 — own file; no other marker reader can see it
import { VERIFY_FILENAME, VERIFY_PREVIOUS_FILENAME, verifyServerVerdict, verifyStartBody, verifyFinishBody, verificationInfrastructureFailure as baseInfrastructureFailure, verifyGateDecision, readVerifyMarker, resolveVerifyOptions, waitForVerifySettle, resolveWaitCeilingMs, VERIFY_MARKER_NONCE_ENV, markerNonceSuffix, greenLedgerDir, greenLedgerWritable, shouldRecordGreen, recordGreenLedger, hasGreenLedger } from './lib/lane-verify.mjs';
import { isAllowlistedLitterPath } from './lib/lane-litter.mjs';
import { LEASE_FILENAME, isLeaseStale, isConfirmedOwnLease } from './lib/lane-lease.mjs';
import { defaultPoolRoot } from './lib/lane-pool-paths.mjs';
import { writeAllSync } from './lib/write-all-sync.mjs';
import { laneGitHardeningEnv, hardenLaneGitArgs } from './lib/lane-git-hardening.mjs';
import { classifyRedCause, reachesChanged } from './lib/red-cause.mjs';
import { baseRerunCandidate, measureBaseFailures, classifyPreExisting, runVitestOnBase } from './lib/verify-base-rerun.mjs';
import { CARD_ONLY_SKIP_GATE, capExplicitRelatedGate, alwaysRunPlan, alwaysRunInventory, gateCommandsEqual, matchRequestedDefaultGate, verifySetting, verifySettingSource, phaseAdmissionKind, verifyPhaseAdmissionEnabled,buildPhaseOutcome, buildVerifyPhases, formatVerifyPhases, resolveDefaultGate, explicitGateRefusal, describeGate, scaledTimeoutFlags, laneRelevantChangeSinceForRecord, computeWorkingTreeHash, stableTreeHash, localChangedSet } from './lib/verify-lane-gate.mjs';
import { readAwaitVerifyRecord } from './conveyor/await-verify.mjs';
import { revertRedForVerify, appendRevertRedLog, recoverRevertRed, applyRevertRedToVerdict } from './lib/verify-revert-red.mjs';
import { createRevertProbe } from './operations/mutation-check-io.mjs';
import { resolveCoordinationRoot } from './operations/coordination-root.mjs';
import { publishGreen, executedTestCount, fullPhaseInventory } from './lib/verify-shared-marker.mjs';
import { verifyPolicyKey, initializeVerifierIdentity } from './lib/verify-lane-gate.mjs';
import { selectionRequiredResult } from './lib/verify-lane-gate.mjs';
import { repoSlugFromRemote } from './lib/lane-verify.mjs';
import { basename } from 'node:path';
import { admissionLockRoot, resolveCap, resolveTimeoutMs, acquireSlotBlocking, releaseOwnedSlot, heartbeatOwnedSlot, ADMISSION_HELD_ENV, classifyCommandKind, resolveSignalCancelWaitMs, remoteMarkerRoot } from './readiness/heavy-admission.mjs';
import { FAST_RUN_TIMEOUT_ENV } from './readiness/heavy-queue-projection.mjs';
import { SHARD_RUN_SCRIPT, checkoutHasRetryableTestUnit, scanRetryCommand, localPhaseReason, localPhaseShape, localPhaseBypassDetail, phaseAdmissionPlan, shouldConfirmRemoteRed, decidePhaseRemote, readRemoteReport, phaseRunLocation, mergeRunLocation, overallRunLocation, remoteInfrastructureFailure, REMOTE_TERMINATION_UNCONFIRMED } from './lib/verify-remote-routing.mjs';
import { SHARD_LOCAL_ENV } from './lib/verify-shard-run.mjs';
import { SCAN_FILES_ENV, SCAN_ROOT_ENV } from './lib/repo-scan-tests.mjs';
import { startTreeWatchdog, markTreeKillUnverified } from './lib/tree-watchdog.mjs';
import { shellQuote, isShardWrapperCommand } from './lib/verify-lane-gate.mjs';
import { randomBytes } from 'node:crypto';
import { summarizeSelection, selectionNotice, verdictNotice } from './lib/verify-selection-log.mjs';
import { resolvePhaseBudget, phaseBudgetFloor, formatBudgetLine } from './lib/verify-settings.mjs';
import { makeBoundedCountGit, onceSaturation } from './lib/verify-lane-gate.mjs';

const verificationInfrastructureFailure = result => baseInfrastructureFailure(result) ?? remoteInfrastructureFailure(result);

// ── tiny arg parsing (matches push-if-green.mjs / lane-pool.mjs) ─────────────────────────────────────
const flags = {};
const positionals = [];
// #item-98 — `--help`/`-h` prints usage and exits 0 BEFORE any git read, admission or gate. Without this the stray flag
// fell through to the default `verify` mode and ran (and stamped a green marker from) the whole gate.
if (process.argv.slice(2).some((a) => a === '--help' || a === '-h')) {
  process.stdout.write(`verify-lane — verify a lane clone before it lands (writes the .lane-verify marker).

Usage: node scripts/verify-lane.mjs [verify|request|check|status|reset|run] [flags]
  (none)    run the diff-selected gate here and stamp the marker
  request   stamp a running marker; the verify daemon runs the gate
  check     read-only verdict for HEAD (--wait=<ms> blocks until it settles)
  status    alias of check (read-only, same flags and verdict)
  reset     clear a stale marker
  run       synchronous marker-less run
Flags: --gate-uncapped (preserve explicit related gate; audited) --repo=<dir> --json --require-verified --dry-run (print default gate only) --help/-h
Exit: 0 ok, 2 red, 3 usage/refused. Full docs: the header of scripts/verify-lane.mjs.
`);
  process.exit(0);
}
// Help is side-effect-free; verification freezes identity before parsing, admission or execution.
const VERIFIER_AT_START = initializeVerifierIdentity();
for (const a of process.argv.slice(2)) {
  if (a.startsWith('--')) {
    const eq = a.indexOf('=');
    if (eq === -1) flags[a.slice(2)] = true;
    else flags[a.slice(2, eq)] = a.slice(eq + 1);
  } else positionals.push(a);
}
if (positionals.length && !['verify', 'request', 'check', 'status', 'reset', 'run'].includes(positionals[0])) {
  const detail = `unknown subcommand ${JSON.stringify(positionals[0])}; use check (or status) for a read-only verdict`;
  if (flags.json) writeAllSync(1, JSON.stringify({ status: 'error', reason: 'unknown-subcommand', detail }) + '\n');
  else writeAllSync(2, `verify-lane: ${detail}\n`);
  process.exit(3);
}

const expandHome = (p) => (p && p.startsWith('~') ? join(homedir(), p.slice(1)) : p);
const REPO = resolve(expandHome(flags.repo) || process.cwd());
const AS_JSON = !!flags.json;
const FORCE_LOCAL = flags.local === true; // --local: run every heavy phase on this host (no Forge dispatch); marker records local:true
// #2833 finding 5 — resolve the gate options through the SHARED resolver so `check` mode agrees with pr-land:
// `--require-verified` OR `WE_REQUIRE_VERIFIED=1`, and the `WE_LAND_UNVERIFIED=1` break-glass. Previously `check`
// read only `flags['require-verified']`, so the same env produced two different verdicts at the two call sites.
const { requireVerified: REQUIRE_VERIFIED, breakGlass: VERIFY_BREAK_GLASS } = resolveVerifyOptions({ flags, env: process.env });
// #5189 — the dispatcher's per-run marker nonce: read once, then removed from this process's env so neither the gate
// commands nor any other child we spawn can read it. Later in-band queue markers echo it (see `timedRunGate`).
const MARKER_NONCE_SUFFIX = markerNonceSuffix(process.env[VERIFY_MARKER_NONCE_ENV]);
delete process.env[VERIFY_MARKER_NONCE_ENV];
const MODE = flags['dry-run'] ? 'print-gate' : ['check', 'status'].includes(positionals[0]) ? 'check' : positionals[0] === 'reset' ? 'reset'
  : positionals[0] === 'request' ? 'request' : positionals[0] === 'run' ? 'run' : 'verify';

// The lane is agent-writable, and the fix daemon runs `request` against it: its `.git/config` must never be able to execute
// a command here (`core.fsmonitor`, hooks, `diff.external`/textconv). Env-pinned config + argument rewrites; a lane that defines a
// `filter.*` driver is refused by the daemon before it spawns this (scripts/lib/lane-git-hardening.mjs#laneFilterDrivers).
const GIT_ENV = laneGitHardeningEnv(process.env);
const git = (args) => execFileSync('git', hardenLaneGitArgs(args), { cwd: REPO, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: GIT_ENV }).trim();
const countGit = makeBoundedCountGit({ cwd: REPO, env: GIT_ENV });
const tryGit = (args) => { try { return git(args); } catch { return null; } };

// Resolve the marker inside the REAL git dir. `.git` is a DIRECTORY in a clone (the lane case) but a FILE in a
// worktree, and can be relocated via $GIT_DIR — so `git rev-parse --absolute-git-dir` is the only correct way to
// locate it (#2833 finding 4: a hardcoded `join(REPO, '.git', …)` throws ENOTDIR in a worktree). Falls back to
// the literal only if git can't answer, in which case the downstream git ops fail loudly anyway.
const GIT_DIR = tryGit(['rev-parse', '--absolute-git-dir']) || join(REPO, '.git');
const MARKER = join(GIT_DIR, VERIFY_FILENAME);

// #2833 finding 2 — the marker read is single-sourced in lane-verify.mjs (`readVerifyMarker`) so this writer and
// pr-land's finish-guard can never drift. It resolves `<gitDir>/.lane-verify`, folds a valid-JSON non-object to
// `{ corrupt: true }` (never `absent`, which would fail OPEN), and returns null only for a genuinely missing file.
const readMarker = () => readVerifyMarker(GIT_DIR);

// #5141 — older/corrupt markers have no phase telemetry to transport.
function markerPhases(record) {
  if (!record || typeof record !== 'object' || record.corrupt) return {};
  return { ...(record.phases && typeof record.phases === 'object' && !Array.isArray(record.phases) ? { phases: record.phases } : {}),
    ...(record.selection ? { selection: record.selection } : {}), ...(record.requeue ? { requeue: record.requeue } : {}),
    ...(record.gateUncapped ? { gateUncapped: true } : {}) };
}

// #5466 — the revert-red result rides along on `check` (the fixer pastes its `line` into the evidence comment). Only for a
// marker that belongs to THIS head, like the red cause below.
function markerRevertRed(record) {
  return record && typeof record === 'object' && !record.corrupt && record.sha === headSha
    && record.revertRed && typeof record.revertRed === 'object' && !Array.isArray(record.revertRed)
    ? { revertRed: record.revertRed } : {};
}

// Item 99 — the recorded red cause rides along on `check` and cached output, so a reader of the marker sees it.
// Only for a marker that belongs to THIS head: a red cause for another commit would describe the wrong code.
function markerRedCause(record) {
  return record && typeof record === 'object' && !record.corrupt && record.sha === headSha && typeof record.redCause === 'string'
    ? { redCause: record.redCause, redCauseFiles: Array.isArray(record.redCauseFiles) ? record.redCauseFiles : [], ...(record.redCauseUncertain === true ? { redCauseUncertain: true } : {}), ...(record.redCauseEvidence ? { redCauseEvidence: record.redCauseEvidence } : {}) } : {};
}

function writeMarker(record) {
  // Atomic: write a temp sibling in the same git dir, then rename over the marker — so a concurrent reader
  // (pr-land's finish-guard) never observes a half-written file (#2833 finding 5). renameSync is atomic within a
  // filesystem, and the temp lives beside the marker so it always is.
  const tmp = `${MARKER}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(record, null, 2) + '\n');
  renameSync(tmp, MARKER);
}

// #xlewnhs — a daemon-dispatched run (`--run-id`) says which selection it used on its selection and verdict lines, as
// `⚠ verify-lane:` notices the dispatcher copies into the daemon log (we:scripts/lib/verify-selection-log.mjs).
const DISPATCHED_RUN = typeof flags['run-id'] === 'string';
let SELECTION = null;
function emit(result, exitCode) {
  if (DISPATCHED_RUN && MODE === 'verify') {
    try { process.stderr.write(`${verdictNotice({ sha: result.sha, status: result.status, summary: SELECTION })}\n`); } catch { /* logging only */ }
  }
  if (AS_JSON) writeAllSync(1, JSON.stringify(result) + '\n');
  else process.stderr.write(`verify-lane [lane @ ${result.sha ? result.sha.slice(0, 8) : '?'}] ${result.status}: ${result.detail}\n`);
  process.exit(exitCode);
}

const headSha = tryGit(['rev-parse', 'HEAD']);
if (!headSha) emit({ sha: null, status: 'error', reason: 'no-head', detail: `could not resolve HEAD in ${REPO} — is this a git checkout?` }, 3);

// #5466 — a revert-red run that was killed mid-revert left a journal: put the fixed content back from git BEFORE this run
// hashes or tests the tree, whatever the current revert-red mode. If it cannot be put back, refuse to verify that tree.
if (MODE === 'verify' || MODE === 'run') {
  const recovery = recoverRevertRed({ checkout: REPO });
  if (recovery.pending) process.stderr.write(`revert-red: restored a revert a killed run left behind (${recovery.restored.length} file(s))${recovery.ok ? '' : ` — FAILED: ${recovery.detail}`}\n`);
  if (!recovery.ok) emit({ sha: headSha, status: 'error', reason: 'revert-red-unrecovered', detail: `a revert-red run left reverted files in ${REPO} and they could not be restored (${recovery.detail}); the tree is not the commit being verified.` }, 3);
}

// ── `check` — READ-ONLY: report the finish-guard verdict for HEAD, run nothing. This is exactly the gate
//    pr-land applies, exposed so a delivery step can pre-flight it (and so it is directly testable end-to-end).
if (MODE === 'check') {
  // #4358 — `--wait=<ms>` is a FLAG on this existing subcommand, not a new one (see the usage banner above for
  // why that shape specifically matters to the guard). Bare `check` (no `--wait`) below is completely
  // unchanged: one fast, non-blocking marker read, exactly as every other caller (humans, other scripts) already
  // relies on.
  if (flags.wait !== undefined) {
    // #4358 — a BARE `--wait` (no `=<ms>`) parses to the boolean `true` (see the tiny arg parser above), and
    // `Number(true) === 1` would otherwise sail past the finite/positive check as a silent ~1ms wait. Only a
    // STRING value is a legitimate ask; anything else is `NaN` here, which that check already refuses.
    const requestedMs = typeof flags.wait === 'string' ? Number(flags.wait) : NaN;
    if (!Number.isFinite(requestedMs) || requestedMs <= 0) {
      emit({ sha: headSha, status: 'error', reason: 'bad-wait', ok: false, detail: `--wait must be given as --wait=<ms> (a positive number of milliseconds), got ${JSON.stringify(flags.wait)}.` }, 3);
    }
    if (requestedMs > 170000) {
      process.stderr.write(`⚠ --wait=${requestedMs} exceeds 170000 ms: agent Bash calls over ~180s are auto-backgrounded. Use --wait=150000 repeated in separate foreground calls; this warning does not shorten the wait.\n`);
    }
    const ceilingMs = resolveWaitCeilingMs(requestedMs);
    if (ceilingMs < requestedMs) {
      process.stderr.write(`⚠ --wait=${requestedMs}ms clamped to ${ceilingMs}ms — a single blocking wait must stay inside the queue-plus-execution budget.\n`);
    }
    const result = await waitForVerifySettle({
      readRecord: readMarker,
      readHead: () => tryGit(['rev-parse', 'HEAD']),
      headSha,
      breakGlass: VERIFY_BREAK_GLASS,
      requireVerified: REQUIRE_VERIFIED,
      ceilingMs,
      // #4296 (converge round 2, standards-conformance juror) — `base` is explicit here, never the wrapper's own
      // default: this file's default gate (`resolveDefaultGate`, above) already hardcodes `origin/main` as the
      // ONLY base a WE lane clone verifies against (there is no `--base=` flag on this CLI), so naming it here
      // too keeps the two in visible agreement instead of one relying on a default the other never mentions.
      resolveLaneRelevantChangeSince: (record) => laneRelevantChangeSinceForRecord({ record, headSha, base: 'origin/main', runGit: git }),
    });
    const settled = readMarker();
    emit({ ...result, ...markerPhases(settled), ...markerRedCause(settled), ...markerRevertRed(settled) }, result.ok ? 0 : 2);
  }
  const bareCheckRecord = readMarker();
  const v = verifyGateDecision({
    record: bareCheckRecord, headSha, breakGlass: VERIFY_BREAK_GLASS, requireVerified: REQUIRE_VERIFIED,
    laneRelevantChangeSince: laneRelevantChangeSinceForRecord({ record: bareCheckRecord, headSha, base: 'origin/main', runGit: git }),
  });
  emit({ sha: headSha, ...v, ...markerPhases(bareCheckRecord), ...markerRedCause(bareCheckRecord), ...markerRevertRed(bareCheckRecord) }, v.ok ? 0 : 2);
}

// #3378 review (rounds 2-4) — `isConfirmedOwnLease` itself now refuses an `ownerSession` match that is either
// shadowed by a DECLARED occupant (`workerSession`, the dispatcher/worker split) or CONTESTED (a sibling lane
// sharing the same `ownerSession`, the workflowLane/conveyor-dispatch topology) — see its doc in
// `lib/lane-lease.mjs`. Telling "contested" apart from "uncontested" needs every OTHER lane's live lease, so
// `reset` scans the pool the same way `lane-pool.mjs#liveLeasesInPoolExcept` does for the structurally
// identical `release` decision: every pool under the workspace root, not just this lane's own pool (a
// session's siblings routinely hold lanes elsewhere). Best-effort — any unreadable dir just yields a shorter
// list, which can only make a lease read as UNCONTESTED (never a spurious refusal).
function tryReaddir(dir) {
  try { return readdirSync(dir); } catch { return []; }
}
function readLeaseFile(file) {
  if (!existsSync(file)) return null;
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return null; }
}
function siblingLeasesExcept(thisLeaseFile) {
  const poolRoot = defaultPoolRoot(REPO);
  const out = [];
  for (const poolName of tryReaddir(poolRoot)) {
    const poolDir = join(poolRoot, poolName);
    for (const laneName of tryReaddir(poolDir)) {
      if (!/^lane-\d+$/.test(laneName)) continue;
      const file = join(poolDir, laneName, '.git', LEASE_FILENAME);
      if (file === thisLeaseFile) continue;
      const sib = readLeaseFile(file);
      if (sib && !isLeaseStale(sib, Date.now())) out.push(sib);
    }
  }
  return out;
}

// ── `reset` (x4jcqm4) — clear a marker that is stale, not overlapping ─────────────────────────────────
// The START-write guard above (finding 4) is correct when a marker's terminal record belongs to a run that is
// STILL RELEVANT — but it cannot tell that apart from a marker that is simply old: a finished run, in a lane
// nothing currently holds. Two nights running that indistinguishability forced a manual `rm` of this file to
// unblock an unrelated change. `reset` is the sanctioned recovery: it clears the marker when this lane's own
// `.lane-lease` marker is absent, has outlived its TTL (`isLeaseStale`, `scripts/lib/lane-lease.mjs` — the
// same staleness test `lane-pool.mjs acquire` already uses to decide a lane is reclaimable), OR is CONFIRMED
// to be the caller's own live lease (`isConfirmedOwnLease`, #3378) — the same session that is about to run
// `verify` again has no one else's work to protect itself from, once a declared occupant (if any) is checked
// and the ownerSession match (if that's all there is) is confirmed uncontested. A live lease with no confirmed
// owner match (foreign, shadowed by a different declared occupant, contested by a sibling, or ambiguous
// because either side lacks an identity signal) still refuses: someone else may be relying on the current
// marker, matching the START-write guard's own protective posture rather than working around it.
if (MODE === 'reset') {
  if (!existsSync(MARKER)) {
    clearDeferredMarker(GIT_DIR); // R893 — a deferred file orphaned by a manual `rm` of the marker goes too
    emit({ sha: headSha, status: 'noop', reason: 'no-marker', detail: `no marker at ${MARKER} — nothing to reset.` }, 0);
  }
  const record = readMarker();
  const leaseFile = join(GIT_DIR, LEASE_FILENAME);
  let lease = null;
  if (existsSync(leaseFile)) {
    try { lease = JSON.parse(readFileSync(leaseFile, 'utf8')); } catch { lease = null; }
  }
  const mySessionId = process.env.CLAUDE_CODE_SESSION_ID || null;
  const siblingLeases = lease ? siblingLeasesExcept(leaseFile) : [];
  if (lease && !isLeaseStale(lease, Date.now()) && !isConfirmedOwnLease({ lease, mySessionId, siblingLeases })) {
    emit(
      {
        sha: headSha, status: 'refused', reason: 'active-lease', exitCode: null,
        detail: `refusing to reset: ${leaseFile} holds a live lease (${lease.session || 'unknown'}, acquired ${lease.acquiredAt}) — this lane may be in active use; release it or let the lease expire first.`,
      },
      3,
    );
  }
  unlinkSync(MARKER);
  clearDeferredMarker(GIT_DIR);
  const desc = record && !record.corrupt ? `${record.status || 'stranded'} marker for ${String(record.sha || '?').slice(0, 8)}` : 'a corrupt marker';
  emit({ sha: headSha, status: 'reset', reason: 'cleared', detail: `cleared ${desc} — ${MARKER} removed.` }, 0);
}

// ── `verify` — run the suites SYNCHRONOUSLY and record the outcome ───────────────────────────────────
// #3372 — the DEFAULT gate is diff-driven (scripts/lib/verify-lane-gate.mjs): an explicit `--gate=` always wins
// (unchanged); otherwise resolve off the lane's actual diff against origin/main. Computed here (not above, with
// the other flags) so `check`/`reset` — which never reach this section — never pay for the git diff it needs.
// #3919 — inject the TARGET checkout's npm script names so a sibling repo (plateau-app has no `test:unit` /
// `check:standards`) gets a gate it can actually run. Unreadable package.json ⇒ undefined ⇒ WE-shaped (unchanged).
function readCheckoutScripts() {
  try { return Object.keys(JSON.parse(readFileSync(join(REPO, 'package.json'), 'utf8')).scripts || {}); } catch { return undefined; }
}
// #5128 — one reader for the related-test graph; its identity keys the graph cache across the #66 variant matching.
const readRepoFile = (p) => readFileSync(join(REPO, p), 'utf8');
// #xgqwuq5 — the green ledger (scripts/lib/lane-verify.mjs): `verify.selection: since-last-green` asks it whether an
// earlier commit of this PR verified green, and a clean-tree default-gate green below records this HEAD in it.
const GREEN_LEDGER_DIR = greenLedgerDir({ env: process.env, coordinationRoot: resolveCoordinationRoot() });
const hasGreen = (sha) => hasGreenLedger({ dir: GREEN_LEDGER_DIR, sha });
// Clean = nothing tracked or untracked differs from HEAD, ignoring allowlisted lane litter (never committed).
function treeIsClean() {
  const out = tryGit(['status', '--porcelain', '--untracked-files=all']);
  if (out == null) return false;
  return out.split('\n').filter(Boolean).every((line) => !line.includes(' -> ') && line.startsWith('??') && isAllowlistedLitterPath(line.slice(3)));
}
function maybeRecordGreen({ status, treeHash, skipped = null }) {
  if (!greenLedgerWritable({ repo: REPO, env: process.env })) return;
  if (!shouldRecordGreen({ status, defaultGate: !!resolvedGate, admissionFallback, treeHash, cleanTree: treeIsClean(), skipped })) return;
  if (recordGreenLedger({ dir: GREEN_LEDGER_DIR, sha: headSha, record: { status: 'green', repo: REPO, recordedAt: new Date().toISOString(),
    suites: GATE, selectionMode: resolvedGate?.decision?.selectionMode?.mode ?? null } })) {
    process.stderr.write(`green ledger: recorded ${headSha.slice(0, 8)} (clean tree, default gate) for since-last-green selection\n`);
  }
}
function maybePublishSharedGreen({ status, treeHash, skipped = null, revertRed = null }) {
  const skip = reason => process.stderr.write(`verify shared: skip (${reason}); re-verify for shared reuse\n`);
  try {
    if (!VERIFIER_AT_START.sha || !VERIFIER_AT_START.scriptsClean) return skip('tooling scripts dirty or unreadable at process start');
    if (Object.keys(process.env).some(name => /^(?:GIT_DIR|GIT_WORK_TREE|GIT_INDEX_FILE|GIT_OBJECT_DIRECTORY|GIT_COMMON_DIR)$/.test(name) || name.startsWith('GIT_CONFIG'))) return skip('inherited git environment');
    if (typeof flags.gate === 'string' || FORCE_LOCAL) return skip('explicit gate or local run');
    const ours = resolveBuildDefaultGate(process.env);
    if (!resolvedGate || !gateCommandsEqual(ours.command, GATE) || !gateCommandsEqual(resolvedGate.command, GATE)) return skip('executed gate differs from own env plan');
    if (resolvedGate.command.includes('--passWithNoTests')) return skip('gate permits no tests');
    const decision = resolvedGate.decision;
    if (decision?.mode !== 'full' || decision?.forceFallback || decision?.selection != null
      || decision?.selectionMode?.mode === 'since-last-green') return skip('incomplete selection: whole full tier required');
    if (!sharedFullPhaseComplete) return skip('full-phase runner file inventory incomplete or unavailable');
    if (!sharedTestCounts.length || sharedTestCounts.some(n => !Number.isSafeInteger(n) || n < 0)
      || sharedTestCounts.reduce((sum, n) => sum + n, 0) < 1) return skip('runner execution count unavailable or zero');
    if (decision?.standards?.run === false || !phaseResults.some(p => p.phase === 'standards'
      && p.result.exitCode === 0 && !p.result.signal)) return skip('standards half did not pass');
    if (revertRed && revertRed.mode !== 'off' && revertRed.status !== 'clean') return skip('revert-red is not proven clean');
    const revertRedEvidence = !revertRed || revertRed.mode === 'off' ? null : { mode: revertRed.mode, status: revertRed.status };
    const sharedGit = args => execFileSync('git', hardenLaneGitArgs(args), { cwd: REPO, encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 8 * 1024 * 1024, timeout: 5000, env: laneGitHardeningEnv(process.env) });
    try {
      if (sharedGit(['config', '--get-regexp', '^filter\\.']).trim()) return skip('git filter configuration');
    } catch (error) { if (error.status !== 1) throw error; }
    const attributes = sharedGit(['ls-files', '-z', '--', '.gitattributes', '**/.gitattributes']).split('\0').filter(Boolean);
    for (const file of attributes) {
      if (/(?:^|\s)filter=/.test(sharedGit(['show', `HEAD:${file}`]))) return skip('gitattributes filter');
    }
    if (sharedGit(['ls-files', '-v']).split('\n').some(line => /^[a-zS] /.test(line))) return skip('assume-unchanged or skip-worktree entries');
    const repo = repoSlugFromRemote(sharedGit(['remote', 'get-url', 'origin']).trim());
    const mergeBase = sharedGit(['merge-base', 'HEAD', 'origin/main']).trim();
    if (!/^[0-9a-f]{40}$/.test(mergeBase)) return skip('merge-base unavailable');
    const policyKey = verifyPolicyKey(process.env, { root: REPO }), coordRoot = resolveCoordinationRoot();
    if (!policyKey) return skip('external alias or policy input unavailable');
    const selectionMode = 'full', deltaBase = null;
    const statusOut = sharedGit(['-c', 'core.fileMode=true', 'status', '--porcelain', '--untracked-files=all']);
    const cleanTree = statusOut.split('\n').filter(Boolean).every(line => line.startsWith('?? ') && isAllowlistedLitterPath(line.slice(3)));
    if (!shouldRecordGreen({ status, defaultGate: !!resolvedGate, admissionFallback, treeHash, cleanTree, skipped })) return skip('not a stable clean default-gate green');
    if (sharedGit(['rev-parse', 'HEAD']).trim() !== headSha) return skip('HEAD moved since verification started');
    if (!publishGreen({ coordRoot, repo, sha: headSha, mergeBase, policyKey, record: { v: 1, writer: 'verify-lane', repo,
      sha: headSha, mergeBase, policyKey, revertRed: revertRedEvidence, status: 'green', exitCode: 0, executedGate: resolvedGate.command, selectionMode, deltaBase,
      finishedAt: new Date().toISOString(), lane: basename(REPO) } })) return skip('store publication failed');
  } catch { return skip('publication checks failed'); }
}
// The default gate's selected test half: `vitest related <changed>` or (#5128) a bounded `vitest run <tests>`.
const SELECTED_TEST_COMMAND = /^npx vitest (?:related|run) /;
// The sharded form of the same selected-test gate (still retryable, still runs the always-run guards).
const isSelectedTestCommand = c => SELECTED_TEST_COMMAND.test(c) || String(c).startsWith(`node ${shellQuote(SHARD_RUN_SCRIPT)} `);
// `run` is the fix / ci-heal reproduce-and-confirm gate (`gateFor`): a card-only PR is CI-red exactly when CI's full
// check:standards fails on a card, so `run` must execute the real gate. Only the marker-producing modes skip.
const ALLOW_CARD_ONLY_SKIP = MODE !== 'run';
const SATURATION = onceSaturation();
resolveBuildPolicy({ log: line => process.stderr.write(line + '\n') });
// R913: local defaults use related selection; the standard `full` value is not an opt-in.
// Only tool/env full with a real test:unit script runs the whole unit tier. That policy gate still
// feeds the ledger and retains changed files for red-cause attribution, without selected-test phases.
function resolveBuildDefaultGate(env) {
  const policy = resolveBuildPolicy({ env });
  const scripts = readCheckoutScripts();
  const explicitFull = isExplicitFullPolicy(policy);
  if (!runsWholeUnitTier(policy, scripts)) {
    const always = policy.finalGateStandards === 'always';
    const gateEnv = always ? { ...env, WE_VERIFY_STANDARDS: 'always', WE_VERIFY_SKIP_LOCAL_FOR_CARD_ONLY: '0' } : env;
    const gate = resolveDefaultGate({ runGit: git, env: gateEnv, scripts: readCheckoutScripts(), fileExists: (p) => existsSync(join(REPO, p)), readRepoFile, allowCardOnlySkip: ALLOW_CARD_ONLY_SKIP, hasGreen,
      saturation: SATURATION, countGit, cpus: cpus().length, admissionCap: resolveCap(env) });
    const source = always ? `build.finalGateStandards (${policy.sources.finalGateStandards})` : gate.decision.settingsSource.standards;
    gate.decision.standards.source = source;
    const reason = `build.finalGateStandards=${policy.finalGateStandards} (${policy.sources.finalGateStandards}); standards=${gate.decision.standards.policy} (${source})`;
    gate.gateReasons.push(reason);
    gate.decision.reasons = [...gate.decision.reasons, reason];
    if (policy.finalGate === 'full' && gate.decision.mode !== 'full') {
      const downgrade = `build.finalGate=full (${policy.sources.finalGate}) downgraded to related selection — ${explicitFull ? 'no test:unit script in this checkout' : 'whole-suite execution requires an explicit tool/env opt-in'}; CI owns exhaustive verification`;
      gate.gateReasons.push(downgrade);
      gate.decision.reasons.push(downgrade);
    }
    return gate;
  }
  const command = 'npm run test:unit' + (scripts.includes('check:standards') ? ' && npm run check:standards' : '');
  let changedFiles = null;
  try {
    // Untracked lane litter is not the change's own (the same rule as the diff selection).
    const diff = localChangedSet({ runGit: git });
    const untracked = new Set(diff?.untrackedFiles ?? []);
    changedFiles = diff ? diff.changedFiles.filter((p) => !untracked.has(p) || !isAllowlistedLitterPath(p)) : null;
  } catch { /* unknown diff: no attribution */ }
  const reason = 'build.finalGate=full — the whole unit tier plus standards';
  return { command, gateReasons: [reason], decision: { mode: 'full', reasons: [reason], changedFiles,
    selectionMode: { mode: 'pr', reason: 'build.finalGate=full' } } };
}
// The ONE effective-gate predicate: every caller asks this, never `policy.finalGate === 'full'` (PR #6769 round 3).
// Hoisted declarations kept between resolveBuildDefaultGate and the preview marker, so a test that evaluates that
// source slice in isolation (R913 provenance) still sees them.
function isExplicitFullPolicy(policy) { return policy.finalGate === 'full' && ['tool', 'env'].includes(policy.sources.finalGate); }
function runsWholeUnitTier(policy, scripts) { return isExplicitFullPolicy(policy) && !!scripts?.includes('test:unit'); }
// Preview resolves the same default as verify, before any gate, admission or marker writes.
if (MODE === 'print-gate') {
  const gate = typeof flags.gate === 'string'
    ? capExplicitRelatedGate({ gate: flags.gate, uncapped: flags['gate-uncapped'] === true, runGit: git, readRepoFile })
    : resolveBuildDefaultGate(process.env);
  gate.decision ??= { reasons: [] }; gate.gateReasons ??= [];
  writeAllSync(1, JSON.stringify({ command: gate.command, reasons: [...gate.decision.reasons, ...gate.gateReasons],
    standards: gate.decision.standards ?? null, decision: gate.decision }) + '\n');
  process.exit(0);
}
let GATE;
let resolvedGate;
let explicitSelection;
if (typeof flags.gate === 'string') {
  let capped;
  let capRefusal;
  try {
    capped = capExplicitRelatedGate({ gate: flags.gate, uncapped: flags['gate-uncapped'] === true,
      runGit: git, readRepoFile, env: process.env });
  } catch (error) {
    capRefusal = error.message;
    capped = { command: flags.gate };
  }
  GATE = capped.command;
  if (capped.notice) process.stderr.write(`${capped.notice}\n`);
  explicitSelection = capped.selection;
  // PR #6769 send-back — recognize a stamped DEFAULT gate (including one resolved under the other build.finalGate)
  // BEFORE the explicit-gate refusal below: a full gate opted into under the requester's `full`, consumed by a child
  // under `related` whose own selection is blocked, is the requester's default gate, not an agent-supplied override.
  resolvedGate = recognizeRequestedDefaultGate(GATE);
  // A `request` (the only path a dispatched agent has) whose DEFAULT selection is blocked is the high-risk case —
  // config/dependency/unknown/oversized diffs used to force the full suite. The agent-supplied gate must then be an
  // affected-test shape, never an arbitrary command that would record a green for the surfaces that most need one.
  // The dispatcher's own child (`--run-id`) re-checks at run time: the tree may have moved since `request`, and a gate
  // accepted for a docs-only diff must not run, and record a green, once the diff reaches a config/dependency file.
  const dispatchedChild = MODE === 'verify' && typeof flags['run-id'] === 'string';
  if (MODE === 'request' || dispatchedChild) {
    // Only a KNOWN diff whose selection is blocked counts; an unresolvable diff (no `origin/main`) is unchanged.
    let defaultBlocked = false;
    try {
      const { decision } = resolveDefaultGate({ runGit: git, env: process.env, scripts: readCheckoutScripts(), fileExists: (p) => existsSync(join(REPO, p)), readRepoFile, allowCardOnlySkip: ALLOW_CARD_ONLY_SKIP, hasGreen, saturation: SATURATION });
      // A runnable broad fallback still requires affected-test evidence for an explicit override.
      defaultBlocked = ['blocked', 'full'].includes(decision.mode) && Array.isArray(decision.changedFiles) && decision.changedFiles.length > 0;
    } catch { /* cannot tell ⇒ unchanged behaviour */ }
    // The policy's own explicit (tool/env) whole-unit-tier command is the default gate, not an agent-supplied one.
    const policyFull = (() => { try {
      const policy = resolveBuildPolicy({ env: process.env });
      const scripts = readCheckoutScripts();
      return runsWholeUnitTier(policy, scripts) && GATE === 'npm run test:unit' + (scripts.includes('check:standards') ? ' && npm run check:standards' : '');
    } catch { return false; } })();
    const refusal = capRefusal || (defaultBlocked && !policyFull && !resolvedGate ? explicitGateRefusal(flags.gate) || explicitGateRefusal(GATE) : null);
    if (refusal) {
      // A dispatched child must leave a TERMINAL record (red, exit 3) — leaving the `running` request as it was would
      // make the dispatcher re-spawn this same refusal on every sweep. A plain `request` records nothing.
      if (dispatchedChild) {
        writeMarker({ ...verifyFinishBody(verifyStartBody({ sha: headSha, suites: GATE, startedAt: new Date().toISOString(), treeHash: null }),
          { finishedAt: new Date().toISOString(), exitCode: 3, sha: headSha, suites: GATE, treeHash: null }), redCause: 'refused', redCauseFiles: [] });
      }
      emit({ sha: headSha, status: 'gate-refused', reason: 'explicit-gate-not-affected-test', ok: false, redCause: 'refused', redCauseFiles: [], detail: `${refusal}. The default selection is blocked for this diff, so supply an affected-test gate such as \`--gate="npx vitest related <files> --run"\`; ${dispatchedChild ? 'recorded a red marker so it is not re-dispatched' : 'no marker was recorded'}.` }, 3);
    }
  }
  if (capRefusal) throw new Error(capRefusal);
} else {
  const resolved = resolveBuildDefaultGate(process.env);
  if (resolved.decision.mode === 'blocked') emit(selectionRequiredResult({ sha: headSha, gate: resolved, repo: REPO, runGit: git }), 3);
  GATE = resolved.command;
  resolvedGate = resolved;
  // xpnhz4o — always SAY whether this is a selected run or a full-suite fallback, and why (stderr, so `--json`
  // stdout stays one parseable document).
  process.stderr.write(describeGate(resolved) + '\n');
}

// The dispatcher passes the requested default command back via --gate. Recognize that exact command,
// without interpreting arbitrary shell overrides or accidentally skipping their remaining steps.
// Runs before the explicit-gate refusal (see the `--gate` branch above), so it never sees `resolvedGate` set.
function recognizeRequestedDefaultGate(GATE) {
  let resolvedGate;
  try {
    const resolveUnder = resolveBuildDefaultGate;
    const resolved = resolveUnder(process.env);
    if (gateCommandsEqual(resolved.command, GATE)) resolvedGate = resolved;
    // The requester (an agent session, often on an older lane base) resolves its default gate under ITS settings,
    // which can differ from this dispatched child's (the daemon's env + checkout file): the standards policy,
    // and (#66) the related-test mode or timeout factor. If the stamped command is exactly what some declared
    // variant resolves to for this same diff, it is still the default gate: run the requester's selection with
    // OUR standards policy, and keep `GATE` (the marker's `suites`) as requested so the cache key still matches.
    // The requester may also resolve the other `build.finalGate` (its own env, or a lane base from before the
    // setting): a stamped selection under our `full`, or a stamped full gate under our `related`, is still a default.
    else if (MODE === 'verify' && typeof flags['run-id'] === 'string') {
      const variants = verifySetting('matchRequestVariants', process.env);
      const policy = resolveBuildPolicy({ env: process.env });
      // Key on the EFFECTIVE gate, not the setting's value: the standard `full` is not an opt-in and runs the related
      // selection (resolveBuildDefaultGate), so a child on the standard default is `related` here and must still probe
      // an explicit full for a whole-tier stamp (red team round 3 on PR #6769).
      const ours = runsWholeUnitTier(policy, readCheckoutScripts()) ? 'full' : 'related';
      const { WE_VERIFY_STANDARDS: ownVerifyStandards, ...unpinned } = process.env;
      const cardOnlyStamp = GATE === CARD_ONLY_SKIP_GATE;
      for (const finalGate of [ours, ours === 'full' ? 'related' : 'full']) {
        const env = finalGate === ours ? process.env : { ...process.env, WE_BUILD_FINAL_GATE: finalGate };
        const base = finalGate === ours ? resolved : resolveUnder(env);
        resolvedGate = (gateCommandsEqual(base.command, GATE) ? base : matchRequestedDefaultGate({ gate: GATE, env, resolved: base, resolveUnder, variants })) ?? undefined;
        if (resolvedGate) break;
        // #5831 — the requester may have stamped under build.finalGateStandards=selected (no standards half) or with the
        // card-only skip on. `always` pins WE_VERIFY_STANDARDS and the skip, so the matcher's probes cannot reproduce
        // that stamp under ours, and the child would run it as-is. Every probe pins WE_VERIFY_STANDARDS, so a pinned
        // resolution is a probe and resolves under the requester's `selected` policy (with the skip for a card-only
        // stamp); the base and the plan carry no pin and resolve under OURS, so the run never drops our checks. Only a
        // child that would run MORE than the stamp probes this way; build.finalGateStandards shapes only the related gate.
        if (finalGate === 'full' || (policy.finalGateStandards !== 'always' && !cardOnlyStamp)) continue;
        const ownPin = ownVerifyStandards === undefined ? {} : { WE_VERIFY_STANDARDS: ownVerifyStandards };
        const probePin = { WE_BUILD_FINAL_GATE_STANDARDS: 'selected', ...(cardOnlyStamp ? { WE_VERIFY_SKIP_LOCAL_FOR_CARD_ONLY: '1' } : {}) };
        const requesterEnv = finalGate === ours ? unpinned : { ...unpinned, WE_BUILD_FINAL_GATE: finalGate };
        const underRequester = (e) => Object.hasOwn(e, 'WE_VERIFY_STANDARDS') ? resolveUnder({ ...e, ...probePin }) : resolveUnder({ ...e, ...ownPin });
        resolvedGate = matchRequestedDefaultGate({ gate: GATE, env: requesterEnv, resolved: base, resolveUnder: underRequester, variants }) ?? undefined;
        if (resolvedGate) break;
      }
    }
  } catch { return undefined; /* Unknown selection cannot authorize a retry. */ }
  return resolvedGate;
}

let admissionFallback = null;
if (!resolvedGate && typeof flags.gate === 'string') {
  // #66 — never fall back to whole-gate admission silently: say so on stderr (the dispatcher copies this line into
  // the daemon log) and record the reason in the marker's phases.
  // A sharded gate stamped in another checkout carries that checkout's wrapper root, so recognize it root-agnostically.
  if (!resolvedGate && MODE === 'verify' && typeof flags['run-id'] === 'string' && (isSelectedTestCommand(GATE) || isShardWrapperCommand(GATE))) {
    admissionFallback = 'requested gate is not this checkout\'s default selection under any declared settings variant';
    process.stderr.write(`\n⚠ verify-lane: whole-gate admission — ${admissionFallback}\n`);
  }
}

const priorAudit = readMarker();
// A dispatched --gate transports the original request; preserve its explicit/default provenance.
const gateExplicit = DISPATCHED_RUN ? priorAudit?.sha === headSha && priorAudit?.gateExplicit === true
  : typeof flags.gate === 'string';
const gateAudit = { ...(gateExplicit ? { gateExplicit: true } : {}),
  ...(explicitSelection || resolvedGate?.decision?.selection ? { selection: explicitSelection ?? resolvedGate.decision.selection } : {}),
  ...(flags['gate-uncapped'] === true ? { gateUncapped: true } : {}),
  ...(DISPATCHED_RUN && priorAudit?.sha === headSha && priorAudit?.requeue ? { requeue: priorAudit.requeue, selection: priorAudit.selection } : {}) };
SELECTION = summarizeSelection({ gate: resolvedGate, explicitGate: typeof flags.gate === 'string' });
if (DISPATCHED_RUN && MODE === 'verify') process.stderr.write(`${selectionNotice({ sha: headSha, summary: SELECTION })}\n`);

// 1. Stamp the `running` marker BEFORE the suites start, so a kill mid-run leaves a stranded (detectably
//    unfinished) marker rather than nothing.
//    #2833 finding 4 protected a TERMINAL (`green`/`red`) record for a DIFFERENT sha from being destroyed by the
//    start write. #3751 / #3383 keep that protection by ARCHIVING the record to `.lane-verify.previous` instead of
//    refusing: refusing (including the #3538 merged-is-spent carve-out) made every second verify in a lane after a
//    new commit, an amend or a rebase come back `superseded` until a hand `reset` (hit five times on 2026-09-23/24,
//    and it broke `poc-land.mjs`'s own rebase-then-re-verify path outright). A record for a sha that is not HEAD
//    can never bless a landing of this clone's HEAD, so archiving loses nothing — merged or not; the FINISH-write
//    compare-and-set below still refuses to stamp a result over a record for another sha (finding 1, the
//    false-green guard).
// xpnhz4o — `run` mode never touches the marker: it is the plain "run my selected gate now" call (the fix /
// ci-heal `gateFor` form and the canary's gate; a dispatched fix/ci-heal agent uses `request`/`check` instead, #4369), whose caller never lands through pr-land's finish-guard, so recording (or
// archiving) a marker would only couple it to whatever a previous occupant of this clone left behind.
const preStart = MODE === 'run' ? null : readMarker();
if (preStart && !preStart.corrupt && (['green', 'red', 'infrastructure-failure'].includes(preStart.status)) && preStart.sha && preStart.sha !== headSha) {
  writeFileSync(join(GIT_DIR, VERIFY_PREVIOUS_FILENAME), `${JSON.stringify(preStart, null, 2)}\n`);
}

// #4473 — CACHE-HIT FAST PATH, checked before the unconditional start-write below ever runs. A worker iterating
// with UNCOMMITTED edits never moves `headSha`, so a prior `request`/`verify` for THIS exact head can already
// have a terminal record sitting on disk when this call is made — and until now, `request`/bare `verify`
// discarded it unconditionally on every call, forcing `verify-dispatch.mjs` to re-run the FULL gate even when
// nothing the gate looks at had changed (the measured "same lane+sha verified repeatedly" waste this item exists
// to cut). `headSha` alone is NOT a safe skip condition — the working tree can change with HEAD held still — so
// this only fires when the CONTENT hash also matches (`computeWorkingTreeHash`, same shell `runGit` the gate
// decision above already used). `null` (git couldn't answer) never matches — fail closed, same posture as every
// other "unknown" cell this file already honors (#4296's own `laneRelevantChangeSince`).
//
// GREEN ONLY — a RED record is deliberately NEVER cache-hit. Reds are frequently non-code (host contention, a
// flaky test — this very item's own card logged three such reds), and before this change a bare re-`request`/
// `verify` on an unchanged tree always re-ran the gate, which is exactly how a worker clears a flaky red: touch
// nothing, ask again. Caching a red would make that red STICKY (stuck exit 2 until a file is touched or `reset`
// is run) — worse than the "wasted re-run" this item is fixing. So `request`/`verify` on a red marker always
// fall through to the ordinary start-write below and actually re-run, same as before this diff landed.
//
// SAME GATE ONLY — the key also requires `preStart.suites === GATE`: a green recorded under a narrower or
// weaker `--gate=` override (e.g. `--gate=true`) must never satisfy a LATER request for a different/stronger
// gate on the same unchanged tree — that would silently skip the real verification the caller actually asked
// for. Only a green produced by the SAME gate command can answer a cache hit.
// A dispatched default gate can keep the requester's stamped GATE while resolving a different command under
// the child's policy. That stamp alone cannot prove the child's checks ran (the requester may have skipped
// them entirely). Also compare the command that actually ran with this execution plan. Legacy records without
// that evidence miss the cache once; the next completed run records it.
const treeHashNow = () => computeWorkingTreeHash({ runGit: git, fileMode: (f) => lstatSync(join(REPO, f)).mode });
const currentTreeHash = MODE === 'run' ? null : treeHashNow();
const cacheHit = MODE !== 'run' && preStart && !preStart.corrupt
  && preStart.status === 'green'
  && preStart.sha === headSha
  && currentTreeHash != null && preStart.treeHash === currentTreeHash
  && preStart.suites === GATE
  && preStart.executedGate === (resolvedGate?.command ?? GATE);

if (cacheHit) {
  const cachedDetail = `green for ${headSha.slice(0, 8)} — working tree unchanged since that verification (content hash + gate match); no new run needed.${describeIsolatedRetry(preStart)}`;
  const cachedRetry = {
    ...(preStart.retriedFailures?.length ? { retriedFailures: preStart.retriedFailures } : {}),
    ...(preStart.isolatedRetry ? { isolatedRetry: preStart.isolatedRetry } : {}),
    ...(preStart.retriedTimeouts?.length ? { retriedTimeouts: preStart.retriedTimeouts } : {}),
    ...markerRedCause(preStart),
  };
  const cachedPhases = preStart.phases !== undefined ? { phases: preStart.phases } : {};
  if (MODE === 'request') {
    // Leave the marker exactly as it is: never overwrite a still-accurate terminal record with a fresh
    // `running` one — that overwrite is the ONLY thing that made `verify-dispatch.mjs` see `running` and
    // re-dispatch. A caller polling `check`/`check --wait=` next reads the SAME terminal record this emits.
    emit({ sha: headSha, status: 'cached', reason: 'cached', exitCode: preStart.exitCode ?? null, ...cachedRetry, ...cachedPhases, detail: `verification already ${cachedDetail}` }, 0);
  }
  // Bare `verify`: report the cached terminal result directly — never touch the marker, never exec the gate.
  emit({ sha: headSha, status: 'green', reason: 'cached', exitCode: preStart.exitCode ?? null, ...cachedRetry, ...cachedPhases, detail: cachedDetail }, 0);
}

// Builders stay on local main until publication; the lease identifies that pre-publication build.
let testsFirstLease = null;
try { testsFirstLease = JSON.parse(readFileSync(join(GIT_DIR, LEASE_FILENAME), 'utf8')); } catch { /* branch fallback */ }
const testsFirstAdvisory = redFirstWarning({ git, lease: testsFirstLease });
if (testsFirstAdvisory) process.stderr.write(`⚠ ${testsFirstAdvisory}\n`);

// Card-only diff (skipLocalForCardOnly): nothing local to run. Record a green marker for HEAD saying the gate was
// skipped, so every existing reader (check, pr-land finish-guard, open-pr) sees an ordinary green. Handled before the
// daemon-lease check and admission: no server, no heavy slot. CI runs its full check:standards on the PR regardless.
if (resolvedGate?.decision?.mode === 'card-only-skip') {
  const now = new Date().toISOString();
  const detail = `card-only diff (CI's definition) - local gate skipped for ${headSha.slice(0, 8)}; CI's check:standards stays the merge authority.`;
  writeMarker({ ...verifyFinishBody(verifyStartBody({ sha: headSha, suites: GATE, startedAt: now, treeHash: currentTreeHash }),
    { finishedAt: now, exitCode: 0, sha: headSha, suites: GATE, treeHash: currentTreeHash }), skipped: 'card-only', executedGate: resolvedGate.command });
  maybeRecordGreen({ status: 'green', treeHash: currentTreeHash, skipped: 'card-only' });
  emit({ sha: headSha, status: 'green', reason: 'card-only-skip', exitCode: 0, detail }, 0);
}

// #4161 — cached results need no server; only new requests require the daemon's live lease.
if (MODE === 'request') {
  const lockRoot = process.env.CONVEYOR_RUNNER_LOCK_ROOT || RUNNER_LOCK_ROOT;
  const leaseStatus = runnerLeaseStatus(lockRoot, { key: VERIFY_DAEMON_LEASE_KEY });
  const pidLiveness = probeRunnerLeaseLiveness(readLockEntry(lockRoot, VERIFY_DAEMON_LEASE_KEY));
  const verdict = verifyServerVerdict({ leaseStatus, pidLiveness });
  if (!verdict.alive) {
    emit({
      sha: headSha, status: 'no-server', reason: 'verify-daemon-not-alive', ok: false,
      detail: `No verify daemon is alive (${verdict.reason}; lease ${VERIFY_DAEMON_LEASE_KEY}; last heartbeat: ${leaseStatus.heartbeatAt || 'none'}); no marker was written. Start it with launchctl kickstart -k gui/$(id -u)/com.we.verify-daemon, or run node skills-src/conveyor/verify-daemon.mjs (we:skills-src/conveyor/verify-daemon.mjs), then re-run request.`,
    }, 3);
  }
}

if (MODE !== 'run') writeMarker({ ...verifyStartBody({ sha: headSha, suites: GATE, startedAt: new Date().toISOString(), treeHash: currentTreeHash, ...gateAudit, runId: typeof flags['run-id'] === 'string' ? flags['run-id'] : undefined }), ...(FORCE_LOCAL ? { local: true } : {}) });

// #3105 — `request` stops HERE: the marker is stamped, nothing has run yet, and this call already returns
// (`emit` calls `process.exit`). The actual suite run is picked up by `scripts/conveyor/verify-dispatch.mjs`
// (via the verify daemon) on its next tick, which re-invokes THIS file's default `verify` mode — the exact
// code below, unchanged — to completion. This is the only way an interactive agent session may ever bring this
// gate's `running` marker into being: no new marker status, no new gate-decision branch — a `request`-stamped
// marker is indistinguishable from (and handled identically to) an ordinary in-flight `running` one by every
// existing reader (`check`, `pr-land`'s finish-guard, a stranded/abandoned re-run). Checked BEFORE admission
// (below): a request never actually runs the gate itself, so it has no business queuing on the capacity
// semaphore — that cost belongs to whichever `verify-dispatch.mjs` tick actually executes it.
if (MODE === 'request') {
  signalVerifyRequest();
  emit({ sha: headSha, status: 'requested', reason: 'requested', exitCode: null, detail: `verification requested for ${headSha.slice(0, 8)} (suites: ${GATE}) — poll \`node scripts/verify-lane.mjs check\` for the result.` }, 0);
}

// 2. Admission: queue on the #3461 heavy-command capacity semaphore BEFORE running the gate — `check:standards`
//    and `test:unit` (this GATE) are named members of the closed heavy-command set, so this is the invocation-time
//    (never lane-acquire-time) chokepoint the semaphore gates. Fails OPEN on a queuing timeout (proceeds unslotted
//    with a stderr warning), except the idle-host full fallback, which refuses. Other gates retain the
//    residual-risk tradeoff `heavy-admission.mjs`'s own header names.
//
// #4360 — THIS `acquireSlotBlocking` CALL IS THE SOLE ADMISSION CHOKEPOINT FOR THE WHOLE DISPATCH PATH,
// including `scripts/conveyor/verify-dispatch.mjs`'s daemon-side dispatch of several lanes' gates at once.
// Remote-eligible phases skip this local slot; their nested wrapper owns remote dispatch and local fallback.
// The daemon spawns this file as a plain child and lets EACH child queue on this SAME semaphore — it must NEVER
// also acquire a slot itself before spawning, since that would either double-acquire (two slots consumed per
// lane) or stall a child behind a slot its own parent is holding. If a future change ever needs the daemon to
// reason about admission before spawning, that reasoning belongs here, not as a second chokepoint upstream.
const ADMISSION_LOCK_ROOT = admissionLockRoot(REPO, process.env);
const ADMISSION_CAP = resolveCap(process.env);
const ADMISSION_TIMEOUT_MS = resolveTimeoutMs(process.env);
const laneMatch = /lane-(\d+)/.exec(REPO);
// #verify-phase-admission — acquire the first phase before dispatch's execution marker.
const retryableGate = isSelectedTestCommand(resolvedGate?.testCommand ?? '');
// Separate the proven full command for its own runner receipt, including when retries are disabled.
// Arbitrary shell commands remain opaque.
const fullRetryGate = resolvedGate?.decision?.mode === 'full'
  && /^npm run test:unit(?: && npm run check:standards)?$/.test(resolvedGate.command)
  && checkoutHasRetryableTestUnit(REPO);
if (verifySetting('retryFailed', process.env) > 0 && resolvedGate?.decision?.mode === 'full' && !fullRetryGate) {
  process.stderr.write('verify-lane: full-gate retry unavailable: cannot prove a hook-free admission-wrapped test:unit; fix failures or run a fresh verify.\n');
}
if (fullRetryGate) {
  resolvedGate.testCommand = 'npm run test:unit';
  resolvedGate.standardsCommand = resolvedGate.command.includes('check:standards') ? 'npm run check:standards' : null;
}
// The idle-host fallback already supplies separate commands; runAllPhases applies even without retries.
const fullFallbackGate = resolvedGate?.decision?.mode === 'full' && resolvedGate.testCommand === 'npx vitest run';
// Use the same cached tool policy as gate resolution; a file edit during the bounded count
// must not give the later phases a different floor from the announced budget's floorMs.
const phaseSettingKeys = ['phaseTimeoutMs', 'phaseBudgetPerTestMs', 'phaseBudgetCapMs'];
const PHASE_SETTINGS = {
  values: Object.fromEntries(phaseSettingKeys.map(key => [key, verifySetting(key, process.env)])),
  sources: Object.fromEntries(phaseSettingKeys.map(key => [key, verifySettingSource(key, process.env)])),
};
const PHASE_BUDGET = resolvedGate?.decision?.phaseBudget ?? resolvePhaseBudget({ ...PHASE_SETTINGS, fullFallback: false, env: process.env });
const PHASE_FLOOR = phaseBudgetFloor(PHASE_SETTINGS);
process.stderr.write(`verify-lane: phaseBudgetPerTestMs=${PHASE_SETTINGS.values.phaseBudgetPerTestMs} (${PHASE_SETTINGS.sources.phaseBudgetPerTestMs}); phaseBudgetCapMs=${PHASE_SETTINGS.values.phaseBudgetCapMs} (${PHASE_SETTINGS.sources.phaseBudgetCapMs})\n`);
process.stderr.write(formatBudgetLine(PHASE_BUDGET, MARKER_NONCE_SUFFIX));
const guardGate = retryableGate || fullFallbackGate;
const phasedTestGate = retryableGate || fullRetryGate || fullFallbackGate;
// The helper resolves environment overrides over the running checkout's cached settings file.
const phaseAdmission = verifyPhaseAdmissionEnabled(process.env) && phasedTestGate;
const admissionPhases = {};
async function acquireAdmission(phase, command) {
  let decision = { remote: false, reason: localPhaseReason(command, { cwd: REPO }) };
  if (FORCE_LOCAL) {
    // --local: never dispatch to Forge; every phase runs on this host under a local admission slot.
    process.stderr.write('verify-lane: local admission (local-flag)\n');
    decision = { remote: false, reason: 'local-flag' };
  } else if (!phaseAdmissionPlan({ command, cwd: REPO, decision: { remote: true } }).takeLocalSlot) {
    decision = await decidePhaseRemote({ cwd: REPO, env: process.env, argv: command.split(/\s+/) });
    process.stderr.write(`verify-lane: ${decision.remote ? 'remote' : 'local'} admission (${decision.reason})\n`);
  } else {
    process.stderr.write(`verify-lane: local admission (${decision.reason})\n`);
  }
  const plan = FORCE_LOCAL ? { takeLocalSlot: true } : phaseAdmissionPlan({ command, cwd: REPO, decision });
  if (!plan.takeLocalSlot) return { ok: false, waitedMs: 0, remote: true, ...plan };
  const routing = phaseAdmission ? phaseAdmissionKind({
    phase, decision: resolvedGate.decision, standardsScoped: resolvedGate.decision.standards?.scoped, env: process.env,
  }) : { kind: classifyCommandKind(GATE) };
  recordLocalSlotFallback({ lockRoot: ADMISSION_LOCK_ROOT, reason: decision.reason, detail: decision.reason === 'raw-command' ? localPhaseBypassDetail(command, { lane: laneMatch?.[1], session: process.env.WE_HEAVY_SESSION }) : null, repo: REPO, kind: routing.kind }); // logging only; never throws
  const acquired = await acquireSlotBlocking({
    lockRoot: ADMISSION_LOCK_ROOT, cap: ADMISSION_CAP, owner: REPO, timeoutMs: ADMISSION_TIMEOUT_MS,
    lane: laneMatch ? laneMatch[1] : null, kind: routing.kind,
  });
  if (fullFallbackGate && !acquired.ok) {
    throw new Error('verify-lane: full fallback heavy admission timed out without a slot; retry when capacity frees or use CI for exhaustive verification.');
  }
  if (acquired.timedOut) {
    process.stderr.write(`⚠ heavy-command admission: timed out after ${acquired.waitedMs}ms waiting for capacity (cap=${ADMISSION_CAP}) — proceeding unslotted.\n`);
  } else if (acquired.waitedMs > 0) {
    process.stderr.write(`heavy-command admission: acquired slot-${acquired.slot} after waiting ${acquired.waitedMs}ms (cap=${ADMISSION_CAP}).\n`);
  }
  if (phaseAdmission) {
    const previous = admissionPhases[phase];
    admissionPhases[phase] = { ...routing, waitedMs: (previous?.waitedMs ?? 0) + acquired.waitedMs,
      slot: acquired.slot, timedOut: Boolean(previous?.timedOut || acquired.timedOut) };
  }
  return FORCE_LOCAL ? { ...acquired, forceLocal: true } : acquired;
}
const admission = await acquireAdmission('vitest', phasedTestGate ? resolvedGate.testCommand : (resolvedGate?.command ?? GATE));
let currentAdmission = admission;
let vitestAdmittedLocally = admission.ok;
const ranOnPhases = {};
let remoteUnconfirmed = false;
let firstPhaseAdmission = admission;
// verify-admission (2026-10-20) — keep whichever slot this process holds alive while the gate runs. The slot lease
// had no refresh, so a gate past ADMISSION_LEASE_MINUTES lost its slot to the next waiter and kept running
// unslotted (12 concurrent verify-lanes, `heavy-queue` showing 0 held). The per-phase timeout below bounds how
// long a refreshed slot can be kept. Unref'd: never keeps this process alive by itself.
const SLOT_HEARTBEAT_MS = verifySetting('slotHeartbeatMs', process.env);
process.stderr.write(`verify-lane: slot heartbeat every ${SLOT_HEARTBEAT_MS}ms (slotHeartbeatMs, ${verifySettingSource('slotHeartbeatMs', process.env)})\n`);
let slotHeartbeat = null;
// verify-admission — the hard per-phase ceiling (verify setting `phaseTimeoutMs`, logged with its source).
const PHASE_TIMEOUT_MS = PHASE_FLOOR.ms;
const PHASE_TIMEOUT_SOURCE = PHASE_FLOOR.source;
process.stderr.write(`verify-lane: phase timeout ${PHASE_TIMEOUT_MS}ms (phaseTimeoutMs, ${PHASE_TIMEOUT_SOURCE})\n`);
let phaseTimeout = null;
let treeKillUnverified = false;
// Last 200 scrubbed output lines of the first phase that timed out or was killed (persisted on the infrastructure record).
let killedOutputTail = null;
// Named per verify-lane process, so a nested verify-lane (a test of this file) adds its own marker instead of replacing ours.
const GATE_PHASE_MARKER_ENV = `WE_VERIFY_GATE_PHASE_${process.pid}`;
const HEAVY_ADMISSION_MODULE = new URL('./readiness/heavy-admission.mjs', import.meta.url).href;

// 3. Run the gate in the FOREGROUND, waiting until it exits (forwarded stdio — the agent sees the output live).
// #3383 (Skeptic review, 2026-09-14) — an UNCONDITIONAL marker, unlike the two admission log lines above
// (which only print when there is something to report: a real wait, or a fail-open). This one always fires,
// the instant before the gate itself starts, so a caller watching this process's stderr in real time
// (`verify-dispatch.mjs`'s wall-clock ceiling) has ONE reliable signal for "queuing is over, real gate work
// begins now" — including the common no-contention case (`admission.waitedMs === 0`), where neither line above
// prints anything and a caller would otherwise have no way to tell "just started" from "already deep in the
// gate". Never remove or reword this line without updating `verify-dispatch.mjs`'s own `GATE_STARTED_MARKER`.
// PR #2982 round-2 review — re-sample the tree hash after the admission wait (and again after the gate, below):
// a worker editing while this run queued or ran means the gate did not see the start-of-run tree.
const preGateTreeHash = MODE === 'run' ? null : treeHashNow();
function emitBudgetSuperseded(detail) {
  emit({ sha: headSha, status: 'superseded', reason: 'superseded', exitCode: null,
    detail: `${detail}; no marker written for this run.` }, 3);
}
if (MODE !== 'run') {
  const live = readMarker();
  if (!live || live.corrupt || live.status !== 'running' || live.sha !== headSha
      || live.suites !== GATE || (DISPATCHED_RUN && live.runId !== flags['run-id'])) {
    if (admission.ok) releaseOwnedSlot({ lockRoot: ADMISSION_LOCK_ROOT, cap: ADMISSION_CAP, owner: REPO });
    emitBudgetSuperseded('phase budget marker ownership lost before gate start; refusing execution');
  }
  writeMarker({ ...live, phaseBudget: { ...PHASE_BUDGET, workersApplied: null } });
}
process.stderr.write(`⏱ gate execution starting (suites: ${GATE})\n`);
let exitCode = 0;
let gateSuperseded = null;
let signal = null;
let failureDetails;
let retriedFailures = [];
let isolatedRetry = null;
let editedDuringRun = [];
let baseCandidate = null;
let baseFailures = null;
// The final exit code alone cannot say whether a 124 came from an unconfirmed remote attempt; the phases recorded it.
const infrastructureNow = (exitCode, signal, failureDetails) => verificationInfrastructureFailure({ exitCode, signal, failureDetails }) ?? (remoteUnconfirmed ? { ...REMOTE_TERMINATION_UNCONFIRMED } : null);
async function runGate(command, args, { forgeDispatch = false, timeout = { ms: PHASE_TIMEOUT_MS, source: PHASE_TIMEOUT_SOURCE, workers: null } } = {}) {
  forgeDispatch = !FORCE_LOCAL && forgeDispatch;
  const reportDir = mkdtempSync(join(tmpdir(), 'verify-remote-report-'));
  const reportFile = join(reportDir, 'report.jsonl');
  const childEnv = { ...process.env, WE_VERIFY_REMOTE_REPORT: reportFile };
  delete childEnv.WE_VERIFY_PHASE_DEADLINE_MS;
  let remoteCancel = null;
  if (!forgeDispatch && currentAdmission.ok && timeout.workers !== null) childEnv.WE_VITEST_MAX_WORKERS = String(timeout.workers);
  if (forgeDispatch) {
    childEnv.WE_FORGE_GATE_DISPATCH = '1';
    childEnv[FAST_RUN_TIMEOUT_ENV] = String(timeout.ms);
    delete childEnv[ADMISSION_HELD_ENV];
    if (process.env.WE_VERIFY_PHASE_DEADLINE_OFF === '1') {
      process.stderr.write('verify-lane: phase deadline off (WE_VERIFY_PHASE_DEADLINE_OFF)\n');
    } else {
      const graceMs = Math.min(resolveSignalCancelWaitMs(process.env) + 30000, Math.floor(timeout.ms / 4));
      const stopAt = Date.now() + timeout.ms - graceMs;
      remoteCancel = {root:remoteMarkerRoot(ADMISSION_LOCK_ROOT), graceMs};
      if (process.env.WE_VERIFY_PHASE_DEADLINE_ENV_OFF === '1') {
        process.stderr.write('verify-lane: phase deadline env off, signal stage armed (WE_VERIFY_PHASE_DEADLINE_ENV_OFF)\n');
      } else {
        childEnv.WE_VERIFY_PHASE_DEADLINE_MS = String(stopAt);
        process.stderr.write(`verify-lane: phase deadline ${new Date(stopAt).toISOString()} (stop stage at -${graceMs}ms)\n`);
      }
    }
  } else {
    delete childEnv.WE_FORGE_GATE_DISPATCH;
    childEnv[ADMISSION_HELD_ENV] = '1';
  }
  // Never inherit forced-local shard routing; --local scopes it to each validated wrapper (timedRunGate).
  delete childEnv[SHARD_LOCAL_ENV];
  // The scan scope comes only from inline gate prefixes and is never inherited from the parent env.
  delete childEnv[SCAN_FILES_ENV];
  delete childEnv[SCAN_ROOT_ENV];
  const collector = createFailureCollector({ cwd: REPO });
  const output = { stdout: '', stderr: '' };
  const outputTail = createOutputTail();
  let bytes = 0;
  // xaipsbs — the gate's own `npm run test:unit` / `check:standards` are wrapped in `heavy-admission.mjs run`;
  // this flag makes those nested wrappers pass through instead of asking for a second slot for the same work.
  // PR #5768 — a per-phase env marker every descendant inherits: the watchdog finds one that left the tree AND the group by it.
  const phaseToken = randomBytes(8).toString('hex');
  const phaseMarker = `${GATE_PHASE_MARKER_ENV}=${phaseToken}`;
  try {
  const result = await new Promise((resolveGate, reject) => {
    const child = spawn(command, args ?? [], { shell: !args, cwd: REPO, stdio: ['inherit', 'pipe', 'pipe'],
      env: { ...childEnv, [GATE_PHASE_MARKER_ENV]: phaseToken } });
    for (const [name, fd] of [['stdout', 1], ['stderr', 2]]) {
      child[name].setEncoding('utf8');
      child[name].on('data', chunk => {
        collector.push(chunk, name);
        outputTail.push(chunk, name);
        bytes += Buffer.byteLength(chunk);
        if (bytes <= MAX_TIMEOUT_LOG_BYTES) output[name] += chunk;
        // Flush each chunk before the terminal JSON; no pending writable queue can overtake it.
        writeAllSync(fd, chunk);
      });
    }
    // verify-admission — kill the phase's whole process TREE on the ceiling (shell → npm exec → vitest → esbuild).
    // The child stays in this process's group, so a supervisor's group kill of verify-lane still reaches it.
    // PR #5768 — the ceiling runs on a watchdog THREAD: the output forwarding above writes synchronously, so a reader
    // that stops reading blocks this event loop, and a timer here would never fire. The slot heartbeat rides the same
    // thread until the ceiling. The kill also reaches orphans of this group (only when this process LEADS it, so every
    // member is provably ours), and descendants that left tree and group, found by `phaseMarker` or the output pipes.
    let settled = false;
    let exited = null;
    let grace = null;
    let announced = false;
    const announce = () => {
      if (announced) return;
      announced = true;
      process.stderr.write(`\n✗ verify-lane: phase exceeded phaseTimeoutMs=${timeout.ms} (${timeout.source}) — stopping its process tree (pid ${child.pid}); recorded as a timeout, not a test verdict\n`);
    };
    const finish = (code, closeSignal) => {
      if (settled) return;
      settled = true;
      const stopped = watchdog?.stop();
      clearTimeout(grace);
      const timedOut = Boolean(watchdog?.fired());
      if (timedOut) announce();
      const result = { exitCode: Number.isFinite(code) ? code : 2, signal: timedOut ? 'SIGKILL' : closeSignal || null, ...(timedOut ? { timedOut: true } : {}) };
      // The tree can close before the escape sweeps finish (an escapee that holds no pipe): the phase, and with it the
      // slot, is not over until they ran.
      if (timedOut && watchdog) Promise.all([watchdog.settled(), stopped]).then(() => {
        const unverified = watchdog.treeKillUnverified();
        if (unverified) treeKillUnverified = true;
        process.stderr.write(unverified
          ? `✗ verify-lane: tree kill UNVERIFIED (pid ${child.pid}): the process list could not be read in full; descendants may still be running\n`
          : `✗ verify-lane: killed its process tree (pid ${child.pid})\n`);
        resolveGate(result);
      });
      else Promise.resolve(stopped).then(() => resolveGate(result));
    };
    const watchdog = Number.isInteger(child.pid) ? startTreeWatchdog({
      pid: child.pid, timeoutMs: timeout.ms,
      kill: { orphansOfOwnGroup: true, marker: phaseMarker, outputFds: [child.stdout?._handle?.fd, child.stderr?._handle?.fd].filter((fd) => Number.isInteger(fd) && fd > 2), ...(remoteCancel ? {remoteCancel} : {}) },
      onStage1: ({pids, markers, skipped}) => {
        if (pids.length) process.stderr.write(`verify-lane: phase near ceiling — signalled remote wrapper pid(s) ${pids.join(',')} (${markers.join(',')})\n`);
        for (const {reason, marker} of skipped ?? []) process.stderr.write(`verify-lane: remote signal skipped (${reason}${marker ? `: ${marker}` : ''}); hard kill retained\n`);
      },
      ...(currentAdmission.ok ? { heartbeat: { module: HEAVY_ADMISSION_MODULE, exportName: 'heartbeatOwnedSlot', args: { lockRoot: ADMISSION_LOCK_ROOT, cap: ADMISSION_CAP, owner: REPO }, everyMs: SLOT_HEARTBEAT_MS } } : {}),
      onFire: () => {
        if (settled) return;
        announce();
        // A survivor still holding the output pipes would keep 'close' pending forever: settle on exit, or after a grace.
        grace = setTimeout(() => {
          child.stdout?.destroy(); child.stderr?.destroy();
          finish(exited?.code ?? null, exited?.signal ?? 'SIGKILL');
        }, 10_000);
        grace.unref();
      },
    }) : null;
    child.on('error', (e) => {
      const stopped = watchdog?.stop();
      clearTimeout(grace);
      if (!settled) { settled = true; Promise.resolve(stopped).then(() => reject(e)); }
    });
    child.on('exit', (code, sig) => { exited = { code, signal: sig }; });
    child.on('close', (code, closeSignal) => finish(code, closeSignal));
  });
  const reports = readRemoteReport(reportFile);
  if (reports.some(r => r.location === 'local-fallback')) process.stderr.write('verify-lane: remote attempt fell back to local admission (nested wrapper owns the slot)\n');
  return { ...result, timeout, timeoutMs: timeout.ms, timeoutSource: timeout.source, ...(result.timedOut || result.signal ? { outputTail: outputTail.finish() } : {}), remoteAttempt: forgeDispatch, ranOn: phaseRunLocation(reports, { remoteAttempt: forgeDispatch }), failureDetails: collector.finish(), output: bytes <= MAX_TIMEOUT_LOG_BYTES ? output : null };
  } finally { rmSync(reportDir, { recursive: true, force: true }); }
}
// #5141 — retain null for phases never run; retries and multiple scans accumulate wall time.
const phaseMs = { vitestMs: null, scanMs: null, standardsMs: null };
const outcomes = {};
// An outcome is keyed by what ran: a later green phase of the same kind never hides an earlier red one (two scanners,
// a scanner then the guard). The vitest key is the one exception — the isolated retry legitimately supersedes it.
function recordOutcome(key, outcome) {
  if (key !== 'vitest' && outcomes[key]?.result === 'fail' && outcome.result !== 'fail') return;
  outcomes[key] = outcome;
}
// `outcomeKey` separates the always-run guard's outcome from the scanners' (it shares the `scan` admission kind).
async function timedRunGate(phase, command, args, { outcomeKey, mainVitest = false } = {}) {
  const kind = phase?.replace(/Ms$/, '');
  let acquired = null;
  if (firstPhaseAdmission) acquired = firstPhaseAdmission;
  else if (phaseAdmission || admission.remote) {
    // Dispatch already saw the one-shot started marker, so a later phase's wait would count as hung gate time.
    // Tell it we are queueing again, and that real gate work resumes once the slot is held. Keep both lines in
    // step with `GATE_QUEUED_MARKER` / `GATE_STARTED_MARKER` in `verify-dispatch.mjs`.
    // The leading newline keeps the marker at a line start even when the previous phase's output stopped mid-line.
    process.stderr.write(`\n⏳ gate queueing for admission (phase: ${kind})${MARKER_NONCE_SUFFIX}\n`);
    acquired = await acquireAdmission(kind, args ? [command, ...args].join(' ') : command);
    process.stderr.write(`⏱ gate execution starting (phase: ${kind})${MARKER_NONCE_SUFFIX}\n`);
  }
  currentAdmission = acquired ?? admission;
  function startHeartbeat() {
    if (currentAdmission.ok) {
      slotHeartbeat = setInterval(() => {
        try { heartbeatOwnedSlot({ lockRoot: ADMISSION_LOCK_ROOT, cap: ADMISSION_CAP, owner: REPO }); } catch { /* best-effort */ }
      }, SLOT_HEARTBEAT_MS);
      slotHeartbeat.unref();
    }
  }
  startHeartbeat();
  firstPhaseAdmission = null;
  const started = performance.now();
  try {
    // Admission may span the whole gate; a command rewrite belongs only to this phase.
    const plan = phaseAdmissionPlan({ command, cwd: REPO, decision: { remote: currentAdmission.remote === true } });
    if (currentAdmission.forceLocal) {
      // Default-gate equivalence deliberately recognizes only generated absolute paths. Local policy
      // must also handle user-supplied relative paths and shell quoting, in every && segment.
      // Shards route through their own admission unless SHARD_LOCAL_ENV reaches them, so only a literal,
      // unprefixed wrapper (given a scoped assignment below) may run. Never interpret expansions to guess one.
      const token = /[ \t]+|&&|(?:[^\s'"\\;&|<>$`()#]|'[^']*'|"(?:[^"\\$`]|\\[^\r\n])*"|\\[^\r\n])+/gy;
      const unquote = word => word.replace(/'([^']*)'|"((?:[^"\\]|\\.)*)"|\\(.)/gs,
        (_match, single, double, escaped) => single ?? (double !== undefined ? double.replace(/\\(["\\$`])/g, '$1') : escaped));
      const segments = [[]];
      let offset = 0;
      let match;
      while ((match = token.exec(command))) {
        offset = token.lastIndex;
        if (match[0] === '&&') segments.push([]);
        else if (!/^[ \t]+$/.test(match[0])) segments.at(-1).push({
          value: unquote(match[0]), start: match.index,
          // Only unquoted, unescaped patterns expand in this shell. Preserve that distinction
          // before unquoting so literal wildcard characters in file arguments remain data.
          glob: /[*?\[]/.test(match[0].replace(/'[^']*'|"(?:[^"\\]|\\.)*"|\\./gs, '')),
        });
      }
      const refusal = () => { throw Object.assign(new Error('verify-lane: --local requires a selected Vitest command in the shard wrapper; use an unprefixed literal node path and an &&-joined gate'), { classification: 'infrastructure' }); };
      if (offset !== command.length) {
        // An expansion can hide the entire wrapper path. Incomplete parsing cannot prove
        // local routing, even when neither the raw command nor its parsed prefix names it.
        refusal();
      } else {
        // Apply edits from the end so earlier token offsets remain valid. Only executable positions
        // count: a quoted test name or echo argument containing wrapper text is data, never edited.
        const commands = segments.reverse().map(words => ({ words, depth: 0 }));
        for (const { words, depth } of commands) {
          const start = words.findIndex(t => !/^[A-Za-z_][A-Za-z0-9_]*=/.test(t.value));
          if (start < 0) continue;
          if (words[start].glob) refusal();
          // Unknown launchers may interpret even a quoted payload in another shell. A pattern
          // can hide any part of the wrapper's name, so literal substring matching is insufficient.
          const mentionsWrapper = word => word.value.includes('verify-shard-run.mjs') || /[*?\[]/.test(word.value);
          if (!/(?:^|\/)node$/.test(words[start].value)) {
            // Generated suite commands consume file names as data. Classify their executable
            // prefix before looking for wrappers: --files may name the shard runner itself.
            const argv = words.slice(start).map(word => word.value);
            const npmScript = argv[0] === 'npm' && argv[1] === 'run'
              && ['check:standards', 'test:unit'].includes(argv[2])
              && (argv.length === 3 || argv[3] === '--');
            const npmTest = argv[0] === 'npm' && argv[1] === 'test'
              && (argv.length === 2 || argv[2] === '--');
            const vitest = argv[0] === 'npx' && argv[1] === 'vitest'
              && ['run', 'related'].includes(argv[2]);
            if (npmScript || npmTest || vitest) continue;
            // env/command (including nested launchers and shell payloads) can hide a shard
            // runner that drops our held slot. Refuse before spawn instead of guessing prefix
            // semantics. Literal echo arguments are data and cannot execute the wrapper.
            if (words[start].value !== 'echo' && words.slice(start).some(mentionsWrapper)) refusal();
            continue;
          }
          const scriptIndex = start + (words[start + 1]?.value === '--' ? 2 : 1);
          if (words[scriptIndex]?.glob) refusal();
          const isWrapper = word => word && resolve(REPO, word.value).endsWith('/scripts/lib/verify-shard-run.mjs');
          if (!isWrapper(words[scriptIndex])) {
            // Admission forwards the argv after --. Inspect that executable as well: a shard
            // below it discards our held slot, even if the outer admission says --local.
            // Keep suite input paths as data by applying the same command classification.
            if (words[scriptIndex] && resolve(REPO, words[scriptIndex].value).endsWith('/scripts/readiness/heavy-admission.mjs')
              && words.slice(scriptIndex + 1).some(mentionsWrapper)) {
              // Bound repeated suffix scans; the refusal directs the caller to an unwrapped gate.
              if (depth >= 32) refusal();
              const separator = words.findIndex((word, i) => i > scriptIndex && word.value === '--');
              if (separator >= 0) commands.push({ words: words.slice(separator + 1), depth: depth + 1 });
              else refusal();
            }
            if (words[scriptIndex]?.value.startsWith('-') && words.slice(scriptIndex + 1).some(mentionsWrapper)) refusal();
            continue;
          }
          if (depth > 0) refusal();
          const options = words.slice(scriptIndex + 1, scriptIndex + 4).map(t => t.value);
          const keys = options.map(option => /^--(shards|parallel|budget-ms)=\d+$/.exec(option)?.[1]);
          if (keys.length !== 3 || keys.some(key => !key) || new Set(keys).size !== 3
            || words[scriptIndex + 4]?.value !== '--'
            || words.slice(scriptIndex + 5, scriptIndex + 8).map(t => t.value).join(' ') !== 'npx vitest run') refusal();
          // Keep the validated wrapper: it owns the executed-file completeness check, split retry and
          // budget. A scoped SHARD_LOCAL_ENV assignment keeps its shards on this host under our slot,
          // so it requires a slot we actually hold; without one the wrapper would route on its own.
          if (!currentAdmission.ok) throw Object.assign(new Error('verify-lane: --local shard wrapper needs a held admission slot, but admission timed out; retry when capacity frees'), { classification: 'infrastructure' });
          plan.command = `${plan.command.slice(0, words[start].start)}${SHARD_LOCAL_ENV}=1 ${plan.command.slice(words[start].start)}`;
        }
      }
      plan.takeLocalSlot = true;
      plan.setHeld = true;
    }
    const floorTimeout = { ms: PHASE_TIMEOUT_MS, source: PHASE_TIMEOUT_SOURCE, workers: null };
    const timeout = mainVitest && PHASE_BUDGET ? { ms: PHASE_BUDGET.ms, source: PHASE_BUDGET.source,
      workers: plan.takeLocalSlot && currentAdmission.ok && !process.env.WE_VITEST_MAX_WORKERS?.trim()
        ? PHASE_BUDGET.workers : null } : floorTimeout;
    if (mainVitest && PHASE_BUDGET && MODE !== 'run') {
      const live = readMarker();
      if (!live || live.corrupt || live.status !== 'running' || live.sha !== headSha
          || live.suites !== GATE || (DISPATCHED_RUN && live.runId !== flags['run-id'])) {
        throw Object.assign(new Error('phase budget marker ownership lost at main call; refusing execution'), { classification: 'superseded' });
      }
      writeMarker({ ...live, phaseBudget: { ...PHASE_BUDGET, workersApplied: timeout.workers } });
    }
    let result = await runGate(args ? command : plan.command, args, { forgeDispatch: !plan.takeLocalSlot, timeout });
    if (shouldConfirmRemoteRed({ plan, ...result })) {
      process.stderr.write(`verify-lane: remote phase red (exit ${result.exitCode}) - confirming on Forge\n`);
      // One fresh Forge job; the nested wrapper owns any local fallback and its slot.
      // Its verdict and failure inventory replace the first result before isolated retry.
      const first = result;
      result = await runGate(args ? command : plan.command, args, { forgeDispatch: true, timeout: floorTimeout });
      const where = result.ranOn?.location;
      if (where === 'local') process.stderr.write('verify-lane: Forge unreachable for the confirm run - confirmed on the Mac\n');
      // A GREEN confirm run with no report of where it ran proves nothing: the first red stands. Any other
      // unlocated result (124, signal, another red) is the confirm's own verdict and is kept as returned.
      const located = ['local', 'remote', 'mixed'].includes(where);
      if (!located && result.exitCode === 0) {
        process.stderr.write('verify-lane: confirm run reported no location - keeping the first red\n');
        result = { ...first, ranOn: { ...first.ranOn, remoteRedConfirmed: 'unverified' } };
      } else result = { ...result, ranOn: { ...result.ranOn, remoteRedConfirmed: !located ? 'unverified' : where === 'local' ? 'forge-unreachable' : 'forge' } };
    }
    // A nested local fallback owns its admission; its local verdict has the same retry safeguards.
    if (kind === 'vitest') vitestAdmittedLocally = currentAdmission.ok
      || (result.remoteAttempt === true && result.ranOn.location === 'local');
    const locationKey = outcomeKey ?? kind ?? (/^npm run test:unit(?=\s|$)/.test(command) ? 'vitest' : /^npm run check:standards(?=\s|$)/.test(command) ? 'standards' : 'gate');
    const previousLocation = ranOnPhases[locationKey];
    ranOnPhases[locationKey] = previousLocation ? {
      ...previousLocation, ...result.ranOn,
      location: mergeRunLocation(previousLocation.location, result.ranOn.location),
    } : result.ranOn;
    const remoteFailure = remoteInfrastructureFailure(result);
    if (remoteFailure) remoteUnconfirmed = true;
    if (result.timedOut && !phaseTimeout) phaseTimeout = { phase: kind || 'gate', ceilingMs: result.timeoutMs, timeout: result.timeout };
    if ((result.timedOut || result.signal) && result.outputTail?.length) killedOutputTail ??= result.outputTail;
    if (kind) recordOutcome(outcomeKey ?? kind, { ...buildPhaseOutcome({ ...result, kind, decision: resolvedGate?.decision }), ...(remoteFailure ? { reason: 'remote-termination-unconfirmed', infrastructure: remoteFailure } : {}) });
    return result;
  } catch (error) {
    if (kind && error?.classification !== 'superseded') recordOutcome(outcomeKey ?? kind, buildPhaseOutcome({ kind, signal: error?.signal,
      exitCode: Number.isFinite(error?.status) ? error.status : 2, decision: resolvedGate?.decision }));
    throw error;
  } finally {
    clearInterval(slotHeartbeat);
    slotHeartbeat = null;
    if (phase) phaseMs[phase] = (phaseMs[phase] ?? 0) + performance.now() - started;
    if (acquired?.ok && (phaseAdmission || admission.remote)) releaseOwnedSlot({ lockRoot: ADMISSION_LOCK_ROOT, cap: ADMISSION_CAP, owner: REPO });
  }
}
// runVitestOnBase runs inside the caller's slot. Only a whole-gate local slot is still held at that point; per-phase
// and remote-planned gates released theirs (or never took one), so the base comparison takes its own local slot.
const holdsWholeGateSlot = () => !phaseAdmission && admission.ok;
async function withBaseRerunSlot(run) {
  if (holdsWholeGateSlot()) return run();
  // The same kind the Vitest phase (per-phase) or the whole gate is admitted under.
  const baseKind = phaseAdmission ? phaseAdmissionKind({ phase: 'vitest', decision: resolvedGate.decision,
    standardsScoped: resolvedGate.decision.standards?.scoped, env: process.env }).kind : classifyCommandKind(GATE);
  recordLocalSlotFallback({ lockRoot: ADMISSION_LOCK_ROOT, reason: 'base-comparison-rerun', detail: 'base-sha vitest comparison runs locally', repo: REPO, kind: baseKind }); // logging only; never throws
  const acquired = await acquireSlotBlocking({
    lockRoot: ADMISSION_LOCK_ROOT, cap: ADMISSION_CAP, owner: REPO, timeoutMs: ADMISSION_TIMEOUT_MS,
    lane: laneMatch ? laneMatch[1] : null, kind: baseKind,
  });
  if (acquired.timedOut) process.stderr.write(`⚠ heavy-command admission: base comparison timed out after ${acquired.waitedMs}ms waiting for capacity (cap=${ADMISSION_CAP}) — proceeding unslotted.\n`);
  const heartbeat = acquired.ok ? setInterval(() => {
    try { heartbeatOwnedSlot({ lockRoot: ADMISSION_LOCK_ROOT, cap: ADMISSION_CAP, owner: REPO }); } catch { /* best-effort */ }
  }, SLOT_HEARTBEAT_MS) : null;
  heartbeat?.unref();
  try { return await run(); } finally {
    clearInterval(heartbeat);
    if (acquired.ok) releaseOwnedSlot({ lockRoot: ADMISSION_LOCK_ROOT, cap: ADMISSION_CAP, owner: REPO });
  }
}
const gateStarted = performance.now();
let gateMs;
// 75b — run every phase of the default gate even after a red one (`runAllPhases`), so a red test phase can no longer
// hide a scan or standards failure (#3990: a red vitest half skipped repo-scan, and a literal U+200B reached CI).
// Only an infrastructure failure (a signal / killed runner) stops early: a dead runner must not run more phases.
const runAllPhases = verifySetting('runAllPhases', process.env) === true;
const isolatedRetryMode = verifySetting('isolatedRetry', process.env);
const retryFailed = verifySetting('retryFailed', process.env);
const flakes = [];
const loggedFlakeFiles = new Set();
process.stderr.write(`verify-lane: retryFailed=${retryFailed} (${verifySettingSource('retryFailed', process.env)})\n`);
const phaseResults = [];
const sharedTestCounts = [];
let sharedFullPhaseComplete = false;
// The guard run writes vitest's JSON report here: the inventory of files that ACTUALLY executed, which is the only
// proof every declared guard ran (vitest treats file arguments as filters, so a config-excluded guard is dropped
// silently while the rest still pass). Removed in the gate's `finally`.
const alwaysRunReportDir = guardGate && verifySetting('alwaysRunTests', process.env)?.length ? mkdtempSync(join(tmpdir(), 'verify-always-run-')) : null;
const alwaysRunReport = alwaysRunReportDir ? join(alwaysRunReportDir, 'report.json') : null;
const alwaysRun = guardGate
  ? alwaysRunPlan({ declared: verifySetting('alwaysRunTests', process.env), fileExists: (p) => existsSync(join(REPO, p)),
    scanCommands: resolvedGate.scanCommands ?? [], testTimeoutFactor: resolvedGate.decision?.testTimeoutFactor ?? 1, reportFile: alwaysRunReport })
  : { command: null, declared: [], files: [], skipped: [] };
// Only the full phase needs a new reporter for shared publication. Changing selected-test or legacy
// retry argv also changes remote admission/routing; those commands retain their original arguments.
// Direct Vitest and the proven hook-free full npm wrapper can receive a phase-owned JSON reporter.
// Shard wrappers and opaque npm scripts retain null evidence and cannot authorize shared publication.
// Existing guard/retry reports are reused so their execution-inventory consumers keep the same file.
async function runCountedTestGate(phase, command, args, { reportFile = null, fullPhase = false, ...options } = {}) {
  let reportDir = null;
  const knownNpm = fullPhase && !args && command === 'npm run test:unit' && checkoutHasRetryableTestUnit(REPO);
  const direct = knownNpm || (args ? command === 'npx' && args[0] === 'vitest' && ['run', 'related'].includes(args[1])
    : /^npx vitest (?:run|related)(?:\s|$)/.test(command) && !/[;&|<>`\r\n]/.test(command));
  try {
    let fullFiles = null;
    if (fullPhase) {
      sharedFullPhaseComplete = false;
      try {
        // Use Vitest's own config-aware enumeration, under this phase's admission slot.
        const listing = execFileSync(process.execPath, [fileURLToPath(new URL('./readiness/forge-vitest-select.mjs', import.meta.url)),
          JSON.stringify({ options: {}, filters: [] })], { cwd: REPO, env: process.env, encoding: 'utf8',
          timeout: 60_000, maxBuffer: MAX_TIMEOUT_LOG_BYTES, stdio: ['ignore', 'pipe', 'pipe'] });
        fullFiles = JSON.parse(listing);
      } catch { /* Unknown inventory only disables shared publication; local verification still runs. */ }
    }
    if (!reportFile && direct && fullPhase) {
      reportDir = mkdtempSync(join(tmpdir(), 'verify-test-count-'));
      reportFile = join(reportDir, 'results.json');
      const flags = ['--reporter=default', '--reporter=json', `--outputFile.json=${reportFile}`];
      if (args) args = [...args, ...flags];
      else command += `${knownNpm ? ' --' : ''} --reporter=default --reporter=json --outputFile.json=${shellQuote(reportFile)}`;
    }
    const result = await timedRunGate(phase, command, args, options);
    let count = null;
    try {
      if (reportFile && nodeFs.statSync(reportFile).size <= MAX_TIMEOUT_LOG_BYTES) {
        const reportText = readFileSync(reportFile, 'utf8');
        count = executedTestCount(reportText);
        if (fullPhase) sharedFullPhaseComplete = fullPhaseInventory({ reportText, files: fullFiles, cwd: realpathSync(REPO) });
      }
    } catch { /* Missing, remote-only or oversized reports cannot authorize shared reuse. */ }
    sharedTestCounts.push(count);
    return { ...result, executedTests: count };
  } finally {
    if (reportDir) rmSync(reportDir, { recursive: true, force: true });
  }
}
// Retry commands use direct test-file filters, retain scan inputs, and write their own execution report.
async function retryPhase(result, phase, previousOutcome, scanCommand) {
  if (phase === 'scan' && scanRetryCommand(scanCommand, ['npx', 'vitest', 'run']) === null) {
    process.stderr.write('verify-lane: scan stays red: cannot reproduce its environment; fix the failures or run a fresh verify.\n');
    return result;
  }
  const phaseKind = phase === 'vitest' ? 'vitest' : 'scan';
  const audit = await retryFailedPhase({ result, attempts: retryFailed, cwd: realpathSync(REPO),
    mode: isolatedRetryMode === 'untouched' ? 'all' : isolatedRetryMode,
    infrastructureFailure: verificationInfrastructureFailure,
    onFlake: entry => {
      if (loggedFlakeFiles.has(entry.file)) return;
      loggedFlakeFiles.add(entry.file);
      appendTestFlake({ ...entry, sha: headSha }, { root: resolveCoordinationRoot });
    },
    run: async (files, attempt) => {
      const dir = mkdtempSync(join(tmpdir(), 'verify-retry-'));
      const report = join(dir, 'results.json');
      try {
        process.stderr.write(`Re-running only ${files.length} failing file(s) in ${phase}, isolated attempt ${attempt}/${retryFailed}: ${files.join(', ')}\n`);
        const timeouts = scaledTimeoutFlags(resolvedGate.decision?.testTimeoutFactor ?? verifySetting('testTimeoutFactor', process.env)).split(' ').filter(Boolean);
        const argv = isolatedRetryArgv(files, [...timeouts, '--reporter=default', '--reporter=json', `--outputFile.json=${report}`]);
        const retry = phase === 'scan'
          ? await runCountedTestGate(`${phaseKind}Ms`, scanRetryCommand(scanCommand, argv), undefined, { outcomeKey: `${phase}-retry`, reportFile: report })
          : await runCountedTestGate(`${phaseKind}Ms`, argv[0], argv.slice(1), { outcomeKey: `${phase}-retry`, reportFile: report });
        let retryReportText = null;
        try { if (nodeFs.statSync(report).size <= MAX_TIMEOUT_LOG_BYTES) retryReportText = readFileSync(report, 'utf8'); } catch { /* unproven execution stays red */ }
        return { ...retry, retryReportText };
      } finally { rmSync(dir, { recursive: true, force: true }); }
    },
  });
  if (result.exitCode !== 0 && !result.signal && !verificationInfrastructureFailure(result) && !audit.retried.length) {
    process.stderr.write(`verify-lane: ${phase} stays red: no complete retry inventory within the three-file cap; fix the failures or run a fresh verify.\n`);
  }
  if (audit.retried.length) {
    retriedFailures.push(...audit.retried.map(f => ({ ...f, phase })));
    flakes.push(...audit.flakes.map(f => ({ ...f, phase })));
    if (audit.result.exitCode !== 0 || audit.result.signal) isolatedRetry = STILL_RED_IN_ISOLATION;
    else {
      if (isolatedRetry !== STILL_RED_IN_ISOLATION) isolatedRetry = FLAKY_RETRIED_GREEN;
      if (previousOutcome?.result !== 'fail') outcomes[phase] = buildPhaseOutcome({ ...audit.result, kind: phaseKind, decision: resolvedGate?.decision });
      process.stderr.write(`verify-lane: green-with-flakes (${phase}): ${audit.flakes.map(f => f.file).join(', ')}\n`);
    }
  }
  return audit.result;
}
const continueAfter = (r) => r.exitCode === 0 || (runAllPhases && !r.signal && !verificationInfrastructureFailure(r));
try {
  let result = await runCountedTestGate(phasedTestGate ? 'vitestMs' : null,
    // Item 59 (b) — a recognized default gate with a non-`vitest related` test half (a skipped-vitest echo)
    // runs the plan resolved under THIS (the daemon's) standards policy, not the requester's stamped command.
    // `GATE` stays the marker's `suites`, so the cache key still matches.
    phasedTestGate ? resolvedGate.testCommand : (resolvedGate?.command ?? GATE), undefined, { mainVitest: true, fullPhase: resolvedGate?.decision?.mode === 'full' });
  if (retryFailed === 0 && retryableGate && vitestAdmittedLocally && isolatedRetryMode !== 'off' && result.exitCode !== 0 && !verificationInfrastructureFailure(result) && result.output) {
    // Edits during admission or test execution must also count as the change's own files.
    const changedNow = localChangedSet({ runGit: git });
    editedDuringRun = changedNow?.changedFiles ?? [];
    // 75c — every failing file must be OUTSIDE the diff (an in-diff failure is never re-run away), the inventory
    // complete, and at most 3 files. Timeouts and assertion failures alike (#3990's "303 ms vs 250 ms").
    retriedFailures = isolatedRetryFailures({ ...result.output, failureDetails: result.failureDetails, mode: isolatedRetryMode,
      changedFiles: changedNow ? [...resolvedGate.decision.changedFiles, ...changedNow.changedFiles] : null, cwd: REPO });
    if (retriedFailures.length) {
      process.stderr.write(`Re-running ${retriedFailures.length} failing file(s) outside the diff once, alone: ${retriedFailures.map(f => `${f.file} (${f.kind})`).join(', ')}\n`);
      // Exact file filters, one worker, no related traversal, no passWithNoTests, and no second attempt.
      // The isolated run keeps the gate's OWN scaled timeouts: without them vitest falls back to its 5 s default and a
      // load-slow file that passed the main run's 15 s budget times out again alone (ci-heal-4017: still-red at load 25).
      const timeoutFlags = scaledTimeoutFlags(resolvedGate.decision?.testTimeoutFactor ?? 1).split(' ').filter(Boolean);
      const retryArgv = isolatedRetryArgv(retriedFailures.map(f => f.file), timeoutFlags);
      result = await runCountedTestGate('vitestMs', retryArgv[0], retryArgv.slice(1));
      isolatedRetry = result.exitCode === 0 && !result.signal ? FLAKY_OUTSIDE_DIFF : STILL_RED_IN_ISOLATION;
    }
  }
  if ((retryableGate || fullRetryGate) && retryFailed > 0) result = await retryPhase(result, 'vitest');
  phaseResults.push({ phase: 'vitest', result });
  // #3887 — the repo-scanning tests `vitest related` cannot select, scoped to the changed files (each command carries
  // its own VERIFY_SCAN_FILES). Before check:standards, so a scanner failure is reported with the tests.
  if (retryableGate && continueAfter(result)) {
    for (const scanCommand of resolvedGate.scanCommands ?? []) {
      process.stderr.write(`⏱ repo-scanning tests (scoped to changed files): ${scanCommand.replace(/^VERIFY_SCAN_FILES='[^']*'/, 'VERIFY_SCAN_FILES=<changed files>')}\n`);
      const previousOutcome = outcomes.scan;
      let scan = await runCountedTestGate('scanMs', scanCommand);
      if (scan.exitCode !== 0) process.stderr.write(scanFailureDiagnostic(scan, scanCommand));
      if (retryFailed > 0) scan = await retryPhase(scan, 'scan', previousOutcome, scanCommand);
      phaseResults.push({ phase: 'scan', result: scan });
      if (!continueAfter(scan)) break;
    }
  }
  // #99 — the always-run guard set, independent of how many tests the related selection picked. Same phase kind as
  // the scanners ('scan'): admission, timing and outcome telemetry are shared; a red here is a `scan` redCause.
  if (guardGate && alwaysRun.command && continueAfter(phaseResults.at(-1).result)) {
    process.stderr.write(`⏱ always-run guard tests (#99): ${alwaysRun.files.length} file(s)\n`);
    const started = performance.now();
    let guard = await runCountedTestGate('scanMs', alwaysRun.command, undefined, { outcomeKey: 'guard', reportFile: alwaysRunReport });
    alwaysRun.executed = true;
    alwaysRun.ms = performance.now() - started;
    {
      // `ran` requires supported assertion-execution evidence, red or green; file presence/status alone cannot
      // certify a guard. A GREEN guard only counts when EVERY planned guard has a passed or failed assertion.
      let reportText = null;
      try { reportText = readFileSync(alwaysRunReport, 'utf8'); } catch {
        process.stderr.write('FAIL always-run guard: inventory-unavailable — could not read the Vitest assertion report; restore reporter output and rerun verify-lane.\n');
      }
      // vitest names files under its own cwd, which is always the real path.
      const inventory = alwaysRunInventory({ reportText, files: alwaysRun.files, cwd: realpathSync(REPO) });
      alwaysRun.ran = inventory.executed;
      alwaysRun.missing = inventory.missing;
      if (inventory.missing.length && guard.exitCode === 0 && !guard.signal) {
        const why = inventory.reason === 'inventory-unavailable'
          ? 'vitest wrote no readable executed-file report, so no guard is proven to have run'
          : 'vitest did not execute these declared guard files (excluded by its config, matched no test, or no valid executed assertion)';
        process.stderr.write(`FAIL always-run guard: ${why}: ${inventory.missing.join(', ')}\nRestore an executable guard and rerun verify-lane; reporter changes require an explicit update to the supported assertion inventory contract.\n`);
        guard = { ...guard, exitCode: 1, failureDetails: { tests: inventory.missing.map(file => ({ file, name: null })), summary: `${why}: ${inventory.missing.join(', ')}`, truncated: false } };
        outcomes.guard = buildPhaseOutcome({ kind: 'scan', exitCode: 1, failureDetails: guard.failureDetails });
      }
    }
    if (guard.exitCode !== 0) process.stderr.write(scanFailureDiagnostic(guard, 'always-run guard'));
    if (retryFailed > 0 && !alwaysRun.missing.length) guard = await retryPhase(guard, 'guard');
    alwaysRun.result = guard.exitCode === 0 && !guard.signal ? 'passed' : 'failed';
    phaseResults.push({ phase: 'scan', guard: true, result: guard });
  }
  if (phasedTestGate && resolvedGate.standardsCommand && phaseResults.every(p => continueAfter(p.result))) {
    phaseResults.push({ phase: 'standards', result: await timedRunGate('standardsMs', resolvedGate.standardsCommand) });
  }
  // The verdict is the FIRST non-zero phase (an earlier red is never masked by a later green); failure details
  // from every red phase are merged so each problem is visible in one run.
  const red = phaseResults.filter(p => p.result.exitCode !== 0 || p.result.signal);
  ({ exitCode, signal } = (red[0] ?? phaseResults.at(-1)).result);
  failureDetails = red.length > 1
    ? mergeFailureDetails(red.map(p => ({ phase: p.phase, details: p.result.failureDetails })))
    : (red[0] ?? phaseResults.at(-1)).result.failureDetails;
  // Perf 42 — an out-of-diff red is compared with origin/main's tip while this run still holds its heavy slot.
  // Measured once per main sha (cached); any error leaves `baseFailures` null, i.e. the red stays a real red.
  baseCandidate = baseRerunCandidate({ exitCode, signal, phaseResults, failureDetails,
    changedFiles: Array.isArray(resolvedGate?.decision?.changedFiles) ? [...resolvedGate.decision.changedFiles, ...editedDuringRun] : null });
  const baseSha = baseCandidate && !infrastructureNow(exitCode, signal, failureDetails) ? tryGit(['rev-parse', 'origin/main']) : null;
  if (baseSha) {
    process.stderr.write(`Comparing ${baseCandidate.files.length} failing file(s) outside the diff with origin/main @ ${baseSha.slice(0, 8)}\n`);
    baseFailures = await measureBaseFailures({ baseSha, files: baseCandidate.files, cacheDir: join(tmpdir(), 'we-verify-base-failures'),
      runBase: (files) => withBaseRerunSlot(() => runVitestOnBase({ git, repo: REPO, baseSha, files, tmp: tmpdir(), spawnFn: spawn, collectorFactory: createFailureCollector, fs: nodeFs })) });
  }
} catch (e) {
  if (e?.classification === 'superseded') gateSuperseded = e.message;
  else {
    signal = e?.signal || null;
    exitCode = Number.isFinite(e && e.status) ? e.status : 2;
  }
} finally {
  if (alwaysRunReportDir) rmSync(alwaysRunReportDir, { recursive: true, force: true });
  gateMs = performance.now() - gateStarted;
  clearInterval(slotHeartbeat);
  if ((!phaseAdmission && admission.ok) || firstPhaseAdmission?.ok) releaseOwnedSlot({ lockRoot: ADMISSION_LOCK_ROOT, cap: ADMISSION_CAP, owner: REPO });
}
// Refusal is not a test verdict. Cleanup above runs before exiting, and the replacement marker stays intact.
if (gateSuperseded) emitBudgetSuperseded(gateSuperseded);

// #5466 — the revert-red check, inside the fixer's own verify: on a GREEN gate for a fix push (the fix role's own await
// record names exactly this head), revert the fix's source changes, run only the tests it added or changed, and record
// which of them stay green. AFTER the gate and BEFORE the marker, so the harness's exact-sha / clean-tree push check
// never sees the reverted tree (the transaction restores and re-reads every file; a failed restore leaves the tree
// changed, the tree hash below unstable, and nothing is pushed). `off` (built-in) runs nothing; `warn` records only;
// `enforce` turns a flagged or execution-unproven result red (a structural unproven is recorded, never blocking). Its
// vitest runs queue on the heavy pool like every gate phase; their ceiling starts only once a slot is granted.
let revertRed = null;
if (exitCode === 0 && !signal && !verificationInfrastructureFailure({ exitCode, signal }) && headSha && MODE !== 'check') {
  const revertRedMode = verifySetting('revertRed', process.env);
  if (revertRedMode !== 'off') {
    const started = performance.now();
    try {
      revertRed = await revertRedForVerify({
        repo: REPO, headSha, record: readAwaitVerifyRecord(REPO),
        settings: { mode: revertRedMode, maxFiles: verifySetting('revertRedMaxFiles', process.env) },
        probe: createRevertProbe(),
      });
    } catch (error) {
      revertRed = { mode: revertRedMode, status: 'unproven', reason: `check-crashed: ${String(error?.message ?? error).slice(0, 200)}`,
        blocking: revertRedMode === 'enforce', discriminating: [], nonDiscriminating: [], unproven: [], reverted: [], keptNew: [] };
      revertRed.line = `revert-red (${revertRedMode}): unproven — ${revertRed.reason}`;
    }
    revertRed = { ...revertRed, since: verifySetting('revertRedSince', process.env) ?? null, ms: Math.round(performance.now() - started) };
    if (revertRed.status !== 'skipped' || revertRed.reason !== 'not-a-fix-push') process.stderr.write(`${revertRed.line}\n`);
    if (revertRed.status !== 'skipped' || !['not-a-fix-push', 'mode-off'].includes(revertRed.reason)) {
      appendRevertRedLog({ at: new Date().toISOString(), repo: REPO, sha: headSha, ...revertRed }, { root: resolveCoordinationRoot() });
    }
    // The verdict effect is decided in ONE pure place: warn never changes it, except a failed restore (red in every mode).
    ({ exitCode, failureDetails } = applyRevertRedToVerdict({ exitCode, failureDetails, revertRed }));
  }
}

const builtPhases = buildVerifyPhases({ admission: { mode: phaseAdmission ? 'phase' : 'gate', phases: admissionPhases }, admissionWaitMs: admission.waitedMs, ...phaseMs, gateMs, decision: resolvedGate?.decision, outcomes,
  alwaysRun: alwaysRun.declared.length ? alwaysRun : null });
builtPhases.executedTests = sharedTestCounts.length && sharedTestCounts.every(Number.isSafeInteger)
  ? sharedTestCounts.reduce((sum, n) => sum + n, 0) : null;
const phases = admissionFallback ? { ...builtPhases, admissionFallback } : builtPhases;

const retryAudit = isolatedRetryAudit(retriedFailures, isolatedRetry);
const diagnostic = { ...(exitCode === 0 ? {} : { failureDetails }), ...retryAudit, ...(flakes.length ? { flakes } : {}) };
const retryDetail = describeIsolatedRetry(retryAudit);
// Item 99 — why the gate was red (also when a flaky failure outside the diff went green alone), with the files.
const infrastructureBase = verificationInfrastructureFailure({ exitCode, signal, failureDetails, ...(phaseTimeout ? { timedOutPhase: phaseTimeout.phase, ceilingMs: phaseTimeout.ceilingMs, killer: 'verify-lane',
  ...(['sized', 'sized-capped'].includes(phaseTimeout.timeout?.source) ? { budget: { ...PHASE_BUDGET, workersApplied: phaseTimeout.timeout.workers } } : {}) } : {}) })
  ?? (remoteUnconfirmed ? { ...REMOTE_TERMINATION_UNCONFIRMED } : null);
const infrastructureWithOutput = infrastructureBase && killedOutputTail && ['verify-timeout', 'verify-signal', 'budget-exceeded'].includes(infrastructureBase.reason)
  ? { ...infrastructureBase, outputTail: killedOutputTail } : infrastructureBase;
const infrastructure = treeKillUnverified ? markTreeKillUnverified(infrastructureWithOutput) : infrastructureWithOutput;
// The gate's own diff plus whatever was edited while it queued or ran (the same set the isolated retry judges against).
const diffFiles = Array.isArray(resolvedGate?.decision?.changedFiles) ? [...new Set([...resolvedGate.decision.changedFiles, ...editedDuringRun])] : resolvedGate?.decision?.changedFiles;
// An UNEDITED failing test that imports the edited source is the change's own regression (`testReachesChanged`).
const redCauseFields = classifyRedCause({ exitCode, signal, infrastructure, phaseResults, isolatedRetry, retriedFailures, changedFiles: diffFiles,
  touchesDiff: (file) => { const r = reachesChanged({ testFile: file, changedFiles: diffFiles, readFile: readRepoFile }); return r === 'unknown' ? 'unknown' : r === 'reaches'; } }) ?? {};
// Perf 42 — `out-of-diff-still-red` where every failing (file, name) also fails on main's tip becomes `pre-existing-on-main`.
Object.assign(redCauseFields, classifyPreExisting({ cause: redCauseFields, candidate: baseCandidate, base: baseFailures }) ?? {});

if (MODE === 'run') process.stderr.write(`⏱ ${formatVerifyPhases(phases)}\n`);
if (MODE === 'run' && infrastructure) emit({ sha: headSha, status: 'infrastructure-failure', reason: infrastructure.reason, exitCode, infrastructure, ...redCauseFields, phases, detail: infrastructure.detail }, 3);
if (MODE === 'run') {
  emit({ sha: headSha, status: exitCode === 0 ? 'green' : 'red', reason: 'run', exitCode, ...(revertRed ? { revertRed } : {}), ...diagnostic, ...redCauseFields, phases, detail: exitCode === 0 ? 'gate passed (run mode — no marker recorded).' + retryDetail : `gate FAILED (exit ${exitCode}) — run mode, no marker recorded.${retryDetail}` }, exitCode === 0 ? 0 : 2);
}

// 4. Rewrite the marker to its terminal green/red form — for the sha THIS run actually verified.
//    #2833 finding 1: two overlapping verify-lane runs share one clone's marker. The finish write must
//    (a) stamp OUR sha (`headSha`, captured at start) — NOT re-read the on-disk marker's sha, or a slow run
//        finishing at X copies a newer run's sha Y onto its green and publishes a false green for Y; and
//    (b) refuse to overwrite a marker whose sha is not ours — an older/overlapping run must never clobber a
//        newer run's record (compare-and-set on the sha). A slow GREEN run at X must NOT stamp green over a
//        RED record for Y.
const onDisk = readMarker();
// A dispatched run may finish before the next supersession sweep. Its verdict cannot answer
// a replacement request with a different execution policy, even at the very same HEAD/tree.
const policySuperseded = DISPATCHED_RUN && onDisk && !onDisk.corrupt
  && (onDisk.local === true) !== FORCE_LOCAL;
if (onDisk && !onDisk.corrupt && onDisk.sha && (onDisk.sha !== headSha || policySuperseded)) {
  emit(
    {
      sha: headSha, status: 'superseded', reason: 'superseded', exitCode, ...redCauseFields,
      detail: `suites finished (exit ${exitCode}) for ${headSha.slice(0, 8)}, but the on-disk marker now belongs to ${String(onDisk.sha).slice(0, 8)}${policySuperseded ? ' with a different local policy' : ''} (an overlapping verify-lane run) — refusing to overwrite it; no marker written for this run.`,
    },
    3,
  );
}
// Reuse the on-disk start body's audit fields only when it is OUR run's marker; otherwise synthesize a fresh one.
const startBody = onDisk && !onDisk.corrupt && onDisk.sha === headSha
  ? onDisk
  : verifyStartBody({ sha: headSha, suites: GATE, startedAt: null });
// PR #2982 review — every cache-key field is bound to what THIS run did, never re-read off the shared marker: an
// overlapping `request` (a worker edits, or asks for another `--gate=`, mid-gate) re-stamps the marker with a
// NEWER tree's hash or a different gate command, and inheriting either would record a green nobody verified.
// The tree hash is recorded only if the tree held still from start, through the admission wait, to gate exit.
const finished = verifyFinishBody(startBody, {
  finishedAt: new Date().toISOString(),
  ...diagnostic,
  exitCode, signal, infrastructure,
  sha: headSha,
  suites: GATE,
  treeHash: stableTreeHash(currentTreeHash, preGateTreeHash, treeHashNow()),
});
writeMarker({ ...finished, ...(FORCE_LOCAL ? { local: true } : {}), ranOn: overallRunLocation(ranOnPhases), executedGate: resolvedGate?.command ?? GATE, ...redCauseFields, phases, ...(revertRed ? { revertRed } : {}) });
maybeRecordGreen({ status: finished.status, treeHash: finished.treeHash });
// R893 — an infra-failed/unsettled verify (never red) also records the distinct deferred-to-ci marker; red/green clear it.
try { recordTerminalVerifyOutcome(GIT_DIR, finished); } catch { /* advisory record; never changes the verdict */ }
maybePublishSharedGreen({ status: finished.status, treeHash: finished.treeHash, revertRed });
process.stderr.write(`⏱ ${formatVerifyPhases(phases)}\n`);
if (infrastructure) emit({ sha: headSha, status: finished.status, reason: infrastructure.reason, exitCode, infrastructure, ...redCauseFields, phases, detail: infrastructure.detail }, 3);

emit(
  { sha: headSha, status: finished.status, reason: finished.status, exitCode, ...diagnostic, ...redCauseFields, phases, ...(revertRed ? { revertRed } : {}), detail: (finished.status === 'green' ? `suites passed — recorded green for ${headSha.slice(0, 8)} (delivery may proceed).` : `suites FAILED (exit ${exitCode}) — recorded red for ${headSha.slice(0, 8)}; the finish-guard will refuse to land until this is green.`) + retryDetail },
  finished.status === 'green' ? 0 : 2,
);
