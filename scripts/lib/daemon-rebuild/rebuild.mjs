/** @file scripts/lib/daemon-rebuild/rebuild.mjs — `rebuildClone`, the IO shell that runs the three phases
 * (locked prepare → unlocked candidate smoke → locked finalize). Split out of daemon-rebuild.mjs (move-only); the
 * design notes it refers to as "the file header" are the header of `scripts/lib/daemon-rebuild.mjs`.
 */
import { createRebuildReaders, RebuildEvidenceError } from './evidence-readers.mjs';
import { withRebuildReaders, strictRebuildEvidence } from './evidence-context.mjs';


import { resolveRecovery } from './recovery.mjs';
import { checkPendingAdoptions } from '../overlay-adoption.mjs';
import { execFileSync } from 'node:child_process';
import { hostname } from 'node:os';
import { basename, dirname, resolve } from 'node:path';
import { appendFileSync, mkdirSync } from 'node:fs';
import { appendDaemonEvent } from '../daemon-events.mjs';
import { gitRun } from '../main-staleness.mjs';
import { runLiveSmokeWithRetry } from '../daemon-live-smoke.mjs';
import { acquireSmokeSlot, behindMainPriority, entrySmokePriority } from '../daemon-smoke-slots.mjs';
import { withWriteLock, inspectCloneLock } from '../daemon-clone-lock.mjs';
import { runForceWatchTick, readForceAdopt, forceBlockedReason } from '../daemon-force-adopt.mjs';
import { finalizeRebuild } from './adopt.mjs';
import { makeAuditedTipGate } from './audited-tip.mjs';
import { defaultPrState } from './edge-fetch.mjs';
import {
  REBUILD_LOCK_WAIT_ENV, DEFAULT_REBUILD_LOCK_WAIT_MS, readRebuildStarvation, rebuildLockWaitMs,
  FINALIZE_LOCK_WAIT_ENV, DEFAULT_FINALIZE_LOCK_WAIT_MS, writeRebuildStarvation, releaseBuildLease,
  ACTIVE_BUILD_TOKENS, processStartMs, BUILD_HEARTBEAT_INTERVAL_MS, startBuildHeartbeat,
} from './lease.mjs';
import { alertsFilePath, readReadyCandidate, readRebuildState, writeRebuildState, clearReadyCandidate } from './state.mjs';
import { verifyRev, makeGit } from './shared.mjs';
import { makeSkipCheck } from './skip-unrelated.mjs';
import { rollbackUnverified } from './local-state.mjs';
import { prepareRebuild } from './prepare.mjs';
import { smokeAndAdopt } from './smoke.mjs';
import { resolveVersionedContext, versionedRebuild } from '../daemon-version-runtime.mjs';
import { rebuildCloneAsJob, resolveRebuildAsJob } from './rebuild-job.mjs';

const lastBlockedAlert = new Map();

// ── rebuildClone — the IO shell ──────────────────────────────────────────────────────────────────────────────

// Only explicit failures belong in the coordination feed. Holds, contention and
// unknown future reasons stay quiet; the reason-inventory contract test requires
// new reasons to be classified. `error` covers versionedRebuild's error: <detail>.
export const FAILURE_REASONS = new Set([
  'candidate-worktree-failed', 'deps-job-queue-failed', 'dispatch-smoke-failed',
  'drop-pending-unsettled', 'established-overlay-conflict', 'existing-overlays-unresolved', 'fetch-failed', 'force-adopt-refused',
  'git-common-dir-failed', 'git-dir-unreadable', 'head-unresolved', 'launch-failed',
  'main-unresolved', 'merge-tree-failed', 'no-origin-url', 'not-built',
  'overlay-removal-refused', 'overlay-state-corrupt', 'pinned-overlay-conflict', 'pinned-overlay-hold-marker-failed', 'pinned-overlay-unavailable',
  'pinned-unparsable', 'pinned-unreadable', 'pinned-write-failed', 'quarantined',
  'rebuild-error', 'rebuild-interrupted-unrecoverable', 'rebuild-job-queue-failed',
  'reader-wait-timeout', 'rebuild-threw', 'remote-termination-unconfirmed', 'reset-failed', 'reset-rollback-failed', 'restore-failed',
  'rev-parse-failed', 'rollback-failed', 'save-failed', 'scratch-init-failed',
  'smoke-failed', 'smoke-harness-broken', 'smoke-rejected', 'smoke-retry',
  'smoke-reused-env-failed', 'smoke-threw', 'state-file-unparsable', 'state-file-unreadable', 'state-unreadable',
  'status-failed', 'status-unreadable', 'still-rejected', 'swap-failed', 'switch-failed',
  'worktree-add-failed', 'error',
]);

// Array view for event-contract consumers, sharing the explicit failure classification.
export const REBUILD_FAILURE_REASONS = Object.freeze([...FAILURE_REASONS]);

/** Owners (`host:pid`) of this process's parent and ancestors, nearest first. Unreadable evidence yields fewer owners. */
export function defaultSpawnerOwners({ pid = process.ppid, host = hostname(), exec = execFileSync, depth = 6 } = {}) {
  const owners = [];
  let cur = pid;
  for (let i = 0; i < depth && Number.isSafeInteger(cur) && cur > 1; i++) {
    owners.push(`${host}:${cur}`);
    try {
      cur = Number(String(exec('ps', ['-o', 'ppid=', '-p', String(cur)], {
        encoding: 'utf8', timeout: 5000, maxBuffer: 4096, stdio: ['ignore', 'pipe', 'ignore'] })).trim());
    } catch { break; }
  }
  return owners;
}

/** A durable job may outlive its launcher. Bind its exclusion to clone, host, pid AND process session. */
export function targetDaemonReader(raw, root, startTimeOf = processStartMs, host = hostname()) {
  try {
    const r = JSON.parse(raw);
    if (typeof r.root !== 'string' || resolve(r.root) !== resolve(root)
      || !Number.isSafeInteger(r.pid) || r.pid <= 1 || r.owner !== `${host}:${r.pid}`
      || !Number.isFinite(r.startedMs) || startTimeOf(r.pid) !== r.startedMs) return [];
    return [r.owner];
  } catch { return []; } // Unknown session: retain the reader and let the next tick/operator retry.
}

function trustedIgnoreOwners(raw, spawnerOwners, log) {
  const wanted = String(raw || '').split(',').map((owner) => owner.trim()).filter(Boolean);
  if (!wanted.length) return [];
  let allowed = [];
  try { allowed = spawnerOwners() ?? []; } catch { /* unverifiable spawner: honour nothing */ }
  const kept = wanted.filter((owner) => allowed.includes(owner));
  const dropped = wanted.filter((owner) => !kept.includes(owner));
  if (dropped.length) log?.error?.(`daemon-rebuild: ignored WE_DAEMON_CLONE_LOCK_IGNORE_OWNERS entries that are not this process's spawner or an ancestor: ${dropped.join(', ')}`);
  return kept;
}

function isBetweenTickLaunch(options) {
  return !options.adoptOnly && options.launchOnly === true && options.asJob === true
    && (options.launchedBy === 'early' || options.launchedBy === 'recovery');
}

/**
 * Rebuild `root` fresh from `origin/main` + its registered overlay list. See the file header (xa4qo7n) for the
 * full three-step design — {@link prepareRebuild} (locked, fast) → build + smoke a disposable candidate
 * (UNLOCKED — the live smoke never runs against `root` and never holds its write lock) →
 * {@link finalizeRebuild} (locked, fast, reached only after a passing smoke). A lock refusal at either locked
 * step is reported, never treated as an error. `admissionWaitMs` overrides only the initial prepare wait;
 * a smoke-passed candidate (including one already waiting on this head) retains the finalize wait.
 * @param {{root:string, env?:NodeJS.ProcessEnv, log?:Console, run?:typeof gitRun, runSmoke?:typeof runLiveSmokeWithRetry,
 *   prState?:(pr:number)=>(Promise<string|null>|string|null), lockOpts?:object, stateOpts?:{env?:NodeJS.ProcessEnv},
 *   prBaseChain?:Function,
 *   mainOnly?:boolean, admissionWaitMs?:number, now?:()=>number, sleep?:(ms:number)=>Promise<void>,
 *   emitEvent?:Function, dispatchSmoke?:{settings?:object, run?:Function, match?:Function}}} o — injected
 *   pieces of the real dispatch smoke the candidate smoke runs for a new dispatch-touching overlay (default: #4481's).
 * @returns {Promise<object>} Legacy result shape, with phase waits in a non-enumerable `timing` record.
 */
export async function rebuildClone({ emitEvent = appendDaemonEvent, ...options } = {}) {
  // Between-tick launches leave force-watch checks and rollback to the next tick.
  const strict = strictRebuildEvidence(options.env, options.launchOnly ? 'early' : options.launchedBy);
  const readers = createRebuildReaders({ strict, read: options.evidenceRead });
  if (!strict) (options.log ?? console).error?.(`daemon-rebuild: strictEvidence=false (source ${(options.env ?? process.env).WE_DAEMON_REBUILD_STRICT_EVIDENCE === '0' ? 'env' : 'default'}; tick-start compatibility)`);
  return withRebuildReaders(readers, async () => {
    const startedAtMs = Date.now();
    let result;
    try {
      const watch = await forceWatch(options, emitEvent, startedAtMs);
      readers?.validate(options.root, { ...(options.env ?? process.env), ...options.stateOpts?.env });
      // Paying a memory-only rollback must not authorize a second force request
      // in this same call. Preserve its existing refusal/consumption path.
      const admissionReaders = watch?.blocker === 'rollback-owed'
        ? { ...(readers ?? createRebuildReaders({ strict: true, read: options.evidenceRead })),
          forceAdoptBlocker: root => root === options.root ? watch.blocker : null } : readers;
      result = await withRebuildReaders(admissionReaders, () => rebuildCloneWithReaders(emitEvent, options, watch, startedAtMs));
    } catch (error) {
      if (!(error instanceof RebuildEvidenceError)) throw error;
      (options.log ?? console).error?.(error.message);
      result = { moved: false, reason: 'state-unreadable' };
    }
    await emitRebuildResult(emitEvent, options, result);
    return result;
  });
}

// Account for the final outcome once, including evidence errors and between-tick refusals.
// This writes only the coordination feed; pending/state housekeeping remains below.
async function emitRebuildResult(emitEvent, options, result) {
  // Between-tick launch housekeeping stays deferred; unreadable evidence must still be accounted for.
  if (isBetweenTickLaunch(options) && result.reason !== 'state-unreadable') return;
  try {
    const eventOptions = { env: { WE_DAEMON_EVENTS: process.env.WE_DAEMON_EVENTS, ...options.env } };
    // adopted also describes a sibling's completed swap or crash recovery.
    // Only moved proves this invocation actually changed the running build.
    if (result.moved === true) {
      if (typeof result.head === 'string' && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i.test(result.head)) {
        await emitEvent({
          kind: 'rebuild-adopted', daemon: basename(options.root), detail: { sha: result.head },
        }, eventOptions);
      }
    } else if (typeof result.reason === 'string' && FAILURE_REASONS.has(result.reason.split(':', 1)[0])) {
      await emitEvent({
        kind: 'rebuild-failed', daemon: basename(options.root), detail: { reason: result.reason },
      }, eventOptions);
    }
  } catch { /* Event failures must never change the rebuild outcome. */ }
}

async function rebuildCloneWithReaders(emitEvent, options, watch, startedAtMs) {
  // Do not undo a completed rollback, or install another build while rollback is owed.
  const rollbackTick = watch?.tick?.rolledBack === true || watch?.tick?.action === 'rollback-failed';
  const result = rollbackTick ? { moved: false, adopted: false, reason: 'needs-build', alerts: [] } : await rebuildCloneInternal(options);
  const { waitInFlightTickMs, waitSmokeSlotMs } = result;
  // Keep the caller's enumerable result contract stable. The CLI explicitly serializes this record
  // for the detached job; ordinary equality checks, spreads and JSON retain the legacy shape.
  if (waitInFlightTickMs !== undefined || waitSmokeSlotMs !== undefined) {
    delete result.waitInFlightTickMs;
    delete result.waitSmokeSlotMs;
    Object.defineProperty(result, 'timing', { value: { waitInFlightTickMs, waitSmokeSlotMs } });
  }
  // A refused between-tick launch must preserve evidence for operator repair, including
  // pending adoptions, alert state and any force-watch rollback bookkeeping.
  if (result.reason === 'state-unreadable') {
    (options.log ?? console).error?.('daemon-rebuild: state-unreadable; repair persisted evidence before retrying; pending adoptions left unchanged');
  }
  if (isBetweenTickLaunch(options)) return result;
  try {
    const eventOptions = { env: { WE_DAEMON_EVENTS: process.env.WE_DAEMON_EVENTS, ...options.env } };
    // The rebuild path announces adoption of overlays that prototype-load registered and returned from.
    if (result.reason !== 'state-unreadable') await checkPendingAdoptions({
      overdueMs: resolveRecovery({ env: options.env, log: m => options.log?.error?.(m) }).overlayOverdueMs,
      root: options.root, env: { ...process.env, ...options.env }, daemon: basename(options.root),
      emit: (event) => emitEvent(event, eventOptions),
    });
  } catch { /* Event failures must never change the rebuild outcome. */ }
  // Preserve arrival health checks when this invocation installs a watched build.
  // An existing running watch already counted its tick before admission; arrival
  // checks may follow the newly installed HEAD but must not count it a second time.
  if (!watch?.present || result.moved === true) {
    const arrivalOnly = watch?.present && watch.tick?.action !== 'waiting';
    await forceWatch(options, emitEvent, arrivalOnly ? -Infinity : startedAtMs);
  }
  return result;
}

/** R508: after an operator force-adopt, each daemon tick checks the new build's health for N ticks and reverts the
 *  clone to the last-good build on a failed check or a crash loop. Evidence errors refuse the rebuild;
 *  readyOnly and between-tick launches skip it. */
async function forceWatch(options, emitEvent, startedAtMs) {
  // Only the watch is required to check health and pay an owed rollback. Admission
  // validates every other file afterwards; corrupt evidence must survive for repair.
  if (!options.root || options.readyOnly || isBetweenTickLaunch(options)) return;
  const readers = createRebuildReaders({ strict: true, read: options.evidenceRead });
  const ready = (root, env) => {
    try { return readers.ready(root, env); }
    catch (error) { if (!(error instanceof RebuildEvidenceError)) throw error; return null; }
  };
  // Normal finalization still revalidates the files it writes. This is a write
  // guard, never a prerequisite for the watch's health probe or clean-tree rollback.
  const validate = (root, env) => {
    readers.state(root, env); readers.ready(root, env); readers.forceWatch(root, env);
  };
  return withRebuildReaders({ ...readers, ready, validate }, async () => {
    const blocker = forceBlockedReason(options.root, { ...(options.env ?? process.env), ...options.stateOpts?.env });
    const tick = await forceWatchAtTick(options, emitEvent, startedAtMs, readers);
    return { present: blocker !== null, blocker, tick };
  });
}

async function forceWatchAtTick(options, emitEvent, startedAtMs, readers) {
  const { root, env = process.env, log = console, run = gitRun, stateOpts = {}, now = () => Date.now(), readyOnly = false, adoptOnly = false } = options;
  const betweenTicks = !adoptOnly && isBetweenTickLaunch(options);
  if (!root || readyOnly || betweenTicks) return;
  const stEnv = { ...env, ...(stateOpts?.env || {}) };
  let rolledBack = false;
  const clearReady = () => {
    try { readers.ready(root, stEnv); clearReadyCandidate(root, stEnv); }
    catch (error) { if (!(error instanceof RebuildEvidenceError)) throw error; }
  };
  try {
    const tick = await runForceWatchTick({
      root, env: stEnv, notBefore: startedAtMs, currentHead: () => verifyRev(makeGit({ run, cwd: root, env }), 'HEAD'), emit: (e) => emitEvent(e, { env: { WE_DAEMON_EVENTS: process.env.WE_DAEMON_EVENTS, ...options.env } }),
      probe: options.forceWatchProbe ?? defaultForceWatchProbe(run, env),
      rollback: async (lastGood, { sha } = {}) => {
        if (!lastGood?.head || !sha) return { ok: false }; // no watched build named: nothing proves it is still the one running, so never revert
        const git = makeGit({ run, cwd: root, env });
        // HEAD is read INSIDE the write lock and compared with the watched build: a sibling that adopted a newer build while the
        // health probe ran must not be reset to last-good (finalize would accept the newer head as `prevHead` and revert it).
        const fin = await withWriteLock(root, async () => {
          const head = verifyRev(git, 'HEAD');
          if (!head) return { ok: false }; // HEAD unreadable: unknown is not "superseded" — the rollback stays owed and is retried
          if (head === lastGood.head) { clearReady(); return { ok: true }; } // already reverted
          if (head !== sha) return { superseded: true, head };
          clearReady();
          try { readers.state(root, stEnv); readers.ready(root, stEnv); }
          catch (error) {
            if (!(error instanceof RebuildEvidenceError)) throw error;
            // No corrupt evidence can be reconstructed or erased safely. The intact
            // watch authorizes only reverting its running SHA to last-good.
            rolledBack = rollbackUnverified({ git, prevHead: lastGood.head });
            return { ok: rolledBack };
          }
          const done = await finalizeRebuild({
            root, env, log, run, stateOpts, now, prevHead: head, lease: { token: 'force-adopt-rollback' },
            auditedTip: makeAuditedTipGate(stEnv),
            plan: { ok: true, finalSha: lastGood.head, inputsKey: lastGood.inputsKey, mainSha: lastGood.mainSha, applied: lastGood.applied || [] },
          });
          rolledBack = done?.adopted === true;
          return { ok: rolledBack };
        }, { now });
        if (fin.ok !== true) return { ok: false };
        return fin.value;
      },
    });
    return { ...tick, rolledBack };
  } catch (error) {
    if (error instanceof RebuildEvidenceError) throw error;
    // A health probe failure retains the existing watch retry policy.
  }
}

/** Default health probe: the clone's tracked tree is intact and its entry module still loads. A crash-loop signal
 *  comes from the daemon's own restart count when the caller supplies `forceWatchProbe`. */
function defaultForceWatchProbe(run, env) {
  return async (root) => {
    const status = run(['status', '--porcelain', '--untracked-files=no'], { cwd: root, env });
    const dirty = String(status?.stdout ?? '').trim();
    if (status?.status !== 0 || dirty) return { healthy: false };
    try {
      // The probe source is assembled from parts so this file carries no non-literal dynamic-import expression:
      // the import-closure scanner (lib/import-closure.mjs) marks any closure containing one as incomplete,
      // which makes every closure-gated dispatch/sync path fall back to "touched".
      const probeSrc = ['await', ' import', '(process.argv[1])'].join('');
      execFileSync(process.execPath, ['--input-type=module', '-e', probeSrc, './scripts/lib/daemon-rebuild.mjs'], { cwd: root, timeout: 60_000, stdio: 'ignore' });
      return { healthy: true };
    } catch { return { healthy: false }; }
  };
}

async function rebuildCloneInternal({
  root, env = process.env, log = console, run = gitRun, runSmoke = runLiveSmokeWithRetry,
  prState = (pr) => defaultPrState({ pr, root }), prBaseChain, lockOpts = {}, stateOpts = {}, mainOnly = false,
  now = () => Date.now(), sleep, versions, skipCheck, entries, dispatchSmoke, readyOnly = false, adoptOnly = false,
  asJob, urgent = false, launchOnly = false, launchedBy = 'tick-start', waitInFlightTickMs = 0, admissionWaitMs,
  spawnerOwners = defaultSpawnerOwners, readerStartTimeOf = processStartMs, admissionEvidence,
  buildHeartbeatMs = BUILD_HEARTBEAT_INTERVAL_MS,
  stEnv = { ...env, ...(stateOpts?.env || {}) },
} = {}) {
  if (readyOnly && adoptOnly && !admissionEvidence && launchedBy !== 'early' && launchedBy !== 'recovery') {
    return { moved: false, reason: 'state-unreadable' };
  }
  // #4126 — the opted-in daemon's tick never smokes: it adopts a ready candidate (fast) and otherwise starts or
  // watches a detached rebuild JOB (`rebuild-job.mjs`). `asJob` undefined resolves from daemon-rebuild-settings.json
  // by the caller's `entries`; the job itself and the adopt-only pass inside it always run the inline path.
  if (!readyOnly && !adoptOnly && (asJob === undefined ? resolveRebuildAsJob({ entries, env }) : asJob)) {
    return rebuildCloneAsJob({
      root, env: stEnv, log, mainOnly, entries, urgent, launchOnly, launchedBy, waitInFlightTickMs,
      adopt: (o = {}) => rebuildCloneInternal({
        root, env, log, run, runSmoke, prState, prBaseChain, lockOpts, stateOpts, mainOnly, now, sleep, versions, skipCheck, entries,
        dispatchSmoke, admissionWaitMs, launchedBy, ...o, stEnv, adoptOnly: true, asJob: false,
      }),
    });
  }
  // Card 89 S5: a versioned clone never moves in place — it builds a version and flips `current`, taking no
  // clone lock at all. `versions: null` forces the legacy path; unset resolves from the settings (default off).
  const vctx = versions === undefined ? resolveVersionedContext({ root, env }) : versions;
  if (vctx) {
    // An adopt-only pass never builds: a versioned clone has no ready candidate to adopt, so say a build is due.
    if (adoptOnly) return { moved: false, adopted: false, reason: 'needs-build', alerts: [] };
    // Versioned builds take no clone lease to renew while queued, but their live smoke
    // shares the same host capacity and deadline as an unversioned candidate.
    const slot = await acquireSmokeSlot({ env: stEnv, log, now, sleep });
    try {
      if (!slot.acquired) return { moved: false, reason: 'smoke-queue-timeout' };
      return await versionedRebuild({ ctx: vctx, log });
    } finally {
      await slot.release();
    }
  }
  // daemonRebuild.skipUnrelated (default on): `skipCheck` is injectable; else built from the daemon's `entries`.
  // #4126 readyOnly (the rebuild job) never moves `root`: no skip-unrelated adoption here (the tick's adopt-only
  // pass does that), and a ready candidate already waiting is the tick's to adopt — nothing to build.
  const skipDecider = readyOnly ? null : (skipCheck === undefined ? makeSkipCheck({ root, entries, env }) : skipCheck);
  if (readyOnly && (admissionEvidence ? admissionEvidence.ready : readReadyCandidate(root, stEnv))) {
    return { moved: false, reason: 'ready-pending', alerts: [] };
  }
  const lockRootFromEnv = env && env.WE_DAEMON_CLONE_LOCK_ROOT;
  // #4044 (live 2026-09-25 10:28-10:40 ET): the fix daemon's tick-start rebuild waited SILENTLY up to the lock's
  // 600s default for the review daemon's 10-minute tick to release its read slot — no ticks, no log line. A
  // rebuild is opportunistic (the next tick retries it), so it now waits at most WE_DAEMON_REBUILD_LOCK_WAIT_MS
  // (default 60s), says so when it starts waiting, and records the give-up.
  const baseWaitMs = Number(env?.[REBUILD_LOCK_WAIT_ENV]) > 0 ? Number(env[REBUILD_LOCK_WAIT_ENV]) : DEFAULT_REBUILD_LOCK_WAIT_MS;
  const starvedCount = readRebuildStarvation(root, stEnv);
  const waitMs = rebuildLockWaitMs({ env, starvedCount, readyOnly });
  if (readyOnly) {
    log.error?.(`daemon-rebuild: detached rebuild job — waiting up to ${Math.round((lockOpts.waitMs ?? waitMs) / 1000)}s for in-flight ticks to drain (writer reservation refuses new reads meanwhile)`);
  } else if (waitMs > baseWaitMs) log.error?.(`daemon-rebuild: starved for ${starvedCount} consecutive attempt(s) — waiting up to ${Math.round(waitMs / 1000)}s for in-flight ticks this time`);
  const finalLockOpts = {
    ...(lockRootFromEnv ? { lockRoot: lockRootFromEnv } : {}),
    // Only the ready-only job has prepare guards that make excluding its spawner safe.
    // Exclude ancestors or a persisted target whose clone, host and process session still match.
    ...(readyOnly ? { ignoreOwners: [
      ...trustedIgnoreOwners(env?.WE_DAEMON_CLONE_LOCK_IGNORE_OWNERS, spawnerOwners, log),
      ...targetDaemonReader(env?.WE_DAEMON_REBUILD_READER, root, readerStartTimeOf),
    ] } : {}),
    now,
    waitMs,
    onBlocked: ({ blockers, waitMs: w }) => log.error?.(
      `daemon-rebuild: waiting up to ${Math.round(w / 1000)}s for live reader(s) ${blockers.join(', ')} to finish their tick before moving the clone (#4044)`,
    ),
    ...(sleep ? { sleep } : {}),
    ...lockOpts,
  };
  // fix-rebuild-finalize: once a candidate has passed, the wait for readers is the longer finalize wait — the
  // writer reservation refuses every NEW read slot meanwhile, so this only outlasts ticks already in flight.
  const finalizeWaitMs = Number(env?.[FINALIZE_LOCK_WAIT_ENV]) > 0 ? Number(env[FINALIZE_LOCK_WAIT_ENV]) : DEFAULT_FINALIZE_LOCK_WAIT_MS;
  const finalizeLockOpts = { ...finalLockOpts, waitMs: lockOpts.waitMs ?? Math.max(waitMs, finalizeWaitMs) };
  // Explicit loads bound admission, while a passed smoke still earns the full finalize/starvation wait.
  // Keep lockOpts.waitMs as the existing all-phase override for other callers.
  const admissionLockOpts = { ...finalLockOpts, waitMs: admissionWaitMs ?? finalLockOpts.waitMs };

  // ── Phase 1 (locked, fast) ───────────────────────────────────────────────────────────────────────────────
  // A passed candidate waiting on THIS head (an unlocked peek — prepareRebuild re-checks it under the lock) is
  // adopted by this phase, so it earns the finalize wait: this is the tick boundary the sibling yields at.
  const pendingReady = admissionEvidence ? admissionEvidence.ready : readReadyCandidate(root, stEnv);
  const readyOnHead = !!pendingReady
    && pendingReady.prevHead === verifyRev(makeGit({ run, cwd: root, env }), 'HEAD');
  const startedMs = now();
  let prepareEnteredMs = null;
  const prep = await withWriteLock(root, () => {
    prepareEnteredMs = now();
    return prepareRebuild({
      root, env, log, run, prState, prBaseChain, stateOpts, stEnv, mainOnly, now, skipCheck: skipDecider, readyOnly, adoptOnly, admissionEvidence, launchedBy,
    });
  }, readyOnHead ? finalizeLockOpts : admissionLockOpts);
  const readerWaitMs = Math.max(0, (prepareEnteredMs ?? now()) - startedMs);

  if (prep.ok) {
    lastBlockedAlert.delete(root);
    // live 2026-10-11 rebuild-job livelock: an adopt-only needs-build did not make progress.
    if (launchedBy !== 'early' && launchedBy !== 'recovery' && starvedCount > 0 && (!adoptOnly || (prep.value.terminal && prep.value.result?.moved))) {
      writeRebuildStarvation(root, 0, stEnv);
    }
  } else if (launchedBy !== 'early' && launchedBy !== 'recovery' && prep.reason === 'tick-in-progress') writeRebuildStarvation(root, starvedCount + 1, stEnv);
  if (!prep.ok) {
    const alerts = [];
    if (prep.reason === 'tick-in-progress') {
      log.error?.(`daemon-rebuild: gave up after ${Math.round((now() - startedMs) / 1000)}s — reader ${prep.heldBy ?? '?'} still ticking; this tick runs on the current tree and the next one retries (#4044)`);
      const raw = env?.WE_DAEMON_REBUILD_GIVEUP_ALERT_AFTER;
      const parsed = Number(raw);
      const threshold = Number.isSafeInteger(parsed) && parsed > 0 ? parsed : 5;
      const claim = inspectCloneLock(root, finalLockOpts).writerClaim;
      const count = claim?.count ?? 0;
      if (count >= threshold) {
        const alert = `rebuild blocked: ${count} consecutive give-ups, reader ${prep.heldBy ?? '?'} still ticking (needs a restart of that reader)`;
        const kind = 'rebuild-reader-blocked';
        alerts.push({ kind, detail: alert });
        const key = JSON.stringify([finalLockOpts.lockRoot, claim.owner, claim.since, count]);
        if (lastBlockedAlert.get(root) !== key) {
          lastBlockedAlert.set(root, key);
          log.error?.(alert);
          try {
            const file = alertsFilePath(root, stEnv);
            mkdirSync(dirname(file), { recursive: true });
            appendFileSync(file, `${JSON.stringify({ at: new Date(now()).toISOString(), kind, detail: alert })}\n`, 'utf8');
          } catch { /* best-effort audit trail only, as with prepare alerts */ }
        }
      }
    } else if (prep.reason === 'reader-priority') {
      // Not counted as rebuild starvation: escalating to the long starved wait would re-block the very reader.
      log.error?.(`daemon-rebuild: backed off — reader ${prep.heldBy ?? '?'} was refused ${prep.starved ?? '?'} consecutive time(s) and has priority; nothing was moved, the next tick retries (#4044 reader fairness)`);
    }
    return { waitInFlightTickMs: readerWaitMs, waitSmokeSlotMs: 0, moved: false, alerts, reason: prep.reason, ...(prep.heldBy ? { heldBy: prep.heldBy } : {}) };
  }
  if (prep.value.terminal) {
    return { ...prep.value.result, alerts: prep.value.alerts, waitInFlightTickMs: readerWaitMs, waitSmokeSlotMs: 0 };
  }
  const {
    plan, prevHead, lease, overlays: overlaysBefore = [], alerts: prepAlerts,
  } = prep.value;

  // #4126 adopt-only (the job-mode tick): never build or smoke here — hand the lease back and say a build is due.
  if (adoptOnly) {
    try {
      await withWriteLock(root, () => {
        const st = readRebuildState(root, stEnv);
        releaseBuildLease(st, lease);
        writeRebuildState(root, st, stEnv);
      }, finalLockOpts);
    } catch { /* the owner's next call takes an unreleased lease back anyway */ } finally {
      ACTIVE_BUILD_TOKENS.delete(lease.token);
    }
    return { moved: false, reason: 'needs-build', plan, alerts: prepAlerts };
  }

  // ── Phase 2 (UNLOCKED — the whole point of xa4qo7n): build + smoke a disposable candidate ───────────────
  try {
    // A valid pending force-adopt request for this clone (full 40-hex sha, ruling and quote present, unexpired) goes to the
    // FRONT of the host smoke queue; the queue timeout is unchanged and a holder is never preempted.
    const forced = readForceAdopt(root, stEnv, now);
    const forcedValid = !!forced && /^[0-9a-f]{40}$/.test(String(forced.sha ?? '').toLowerCase())
      && typeof forced.ruling === 'string' && forced.ruling.trim() !== '' && typeof forced.quote === 'string' && forced.quote.trim() !== '';
    let behind;
    // Probe only when opted in; use main, excluding candidate-only overlay commits.
    if (behindMainPriority({ behind: Number.MAX_SAFE_INTEGER, env: stEnv })) {
      try {
        if (/^[0-9a-f]{40}$/.test(prevHead) && /^[0-9a-f]{40}$/.test(plan.mainSha)) {
          const count = run(['rev-list', '--count', `${prevHead}..${plan.mainSha}`],
            { cwd: root, env: stEnv, timeout: 5000, killSignal: 'SIGKILL', maxBuffer: 4096 });
          const raw = String(count.stdout ?? '').trim();
          if (count.status === 0 && /^\d+$/.test(raw)) behind = Number(raw);
        }
      } catch { /* Unreadable history retains routine priority; the next rebuild retries. */ }
    }
    const behindPriority = behindMainPriority({ behind, env: stEnv });
    const threshold = stEnv.WE_DAEMON_SMOKE_BEHIND_PRIORITY_THRESHOLD;
    log.error?.(`daemon-live-smoke: behindPriority=${behindPriority} (threshold=${JSON.stringify(threshold ?? 'off')}, source=${threshold === undefined ? 'default' : 'environment'}; behind=${behind ?? 'unreadable'})`);
    const entryPriority = entrySmokePriority({ entries, env: stEnv, log });
    log.error?.(`daemon-live-smoke: entryPriority=${entryPriority} (entries=${Array.isArray(entries) ? entries.filter(e => typeof e === 'string').map(e => basename(e).replace(/[\x00-\x1f\x7f]/g, '')).join(',') : ''})`);
    const priority = forcedValid || behindPriority || entryPriority;
    const smokeSlotStartedMs = now();
    const slot = await acquireSmokeSlot({ env: stEnv, log, now, sleep, priority,
      entryPriorityOnly: entryPriority && !forcedValid && !behindPriority,
      onWait: async () => {
        const renewed = await withWriteLock(root, () => {
          const st = readRebuildState(root, stEnv);
          if (st.building?.token !== lease.token) return;
          st.building.startedAt = new Date(now()).toISOString();
          writeRebuildState(root, st, stEnv);
        }, finalLockOpts);
        if (!renewed.ok) throw new Error(`daemon-rebuild: could not renew queued build lease (${renewed.reason}) — the next tick retries`);
      },
    });
    const waitSmokeSlotMs = Math.max(0, now() - smokeSlotStartedMs);
    try {
      if (!slot.acquired) {
        try {
          await withWriteLock(root, () => {
            const st = readRebuildState(root, stEnv);
            releaseBuildLease(st, lease);
            writeRebuildState(root, st, stEnv);
          }, finalLockOpts);
        } catch { /* the owner's next call takes an unreleased lease back anyway */ }
        return { waitInFlightTickMs: readerWaitMs, waitSmokeSlotMs, moved: false, adopted: false, reason: 'smoke-queue-timeout', plan, alerts: prepAlerts };
      }
      // Queue renewal moves startedAt. Re-read and bind the writer to the claimed owner under the same
      // lock as its first write; never create or remove a successor's token-scoped evidence.
      let hb;
      try {
        const checked = await withWriteLock(root, () => {
          const current = readRebuildState(root, stEnv).building;
          if (current?.token !== lease.token || current.pid !== lease.pid || current.host !== lease.host) return;
          hb = startBuildHeartbeat({ root, env: stEnv, lease: current, now, intervalMs: buildHeartbeatMs });
        }, { ...finalLockOpts, waitMs: 0 });
        if (!checked.ok) { hb?.stop(); hb = undefined; }
        if (!hb) log.error?.('build-heartbeat-owner-unconfirmed: no writer; existing holding bounds apply — inspect the current build lease');
      } catch {
        hb?.stop(); hb = undefined;
        log.error?.('build-heartbeat-owner-unconfirmed: lease read or lock failed; no writer — inspect the current build lease');
      }
      try {
        const result = await smokeAndAdopt({
          root, env, stEnv, log, run, runSmoke,
          stateOpts, now, plan, prevHead, lease, overlaysBefore, prepAlerts, mainOnly,
          finalLockOpts, finalizeLockOpts, dispatchSmoke, readyOnly,
        });
        // Preserve the smoke result's identity; the public wrapper hides these transport fields.
        return Object.assign(result ?? {}, { waitInFlightTickMs: readerWaitMs, waitSmokeSlotMs });
      } finally {
        hb?.stop();
      }
    } finally {
      await slot.release();
    }
  } catch (e) {
    // Best-effort: never leave a thrown build's lease on disk to hold a sibling off until it ages out.
    try {
      await withWriteLock(root, () => {
        const st = readRebuildState(root, stEnv);
        releaseBuildLease(st, lease);
        writeRebuildState(root, st, stEnv);
      }, finalLockOpts);
    } catch { /* the owner's next call takes an unreleased lease back anyway */ }
    throw e;
  } finally {
    ACTIVE_BUILD_TOKENS.delete(lease.token);
  }
}
