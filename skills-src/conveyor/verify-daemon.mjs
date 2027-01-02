#!/usr/bin/env node
/**
 * @file skills-src/conveyor/verify-daemon.mjs
 * @description #3878 (epic #3383) — the standalone Verify daemon: a long-lived process that runs
 *   {@link ../../scripts/conveyor/verify-dispatch.mjs}'s `runVerifyDispatch` on its own interval, standalone,
 *   instead of relying on whatever else might invoke that script.
 *
 * 2026-10-05 hung-gate incident: ticks launch gates without awaiting settlement, using one in-flight
 * registry for the process lifetime. A code-change restart waits (still ticking) until it is empty; shutdown
 * kills its process groups.
 *
 * #4135 (statute `#daemon-jobs`): by default each gate is a DETACHED DURABLE JOB
 * (we:scripts/conveyor/verify-gate-job.mjs) with its own supervisor process and record under
 * `~/.claude/daemon-jobs/verify-daemon/`. The in-flight registry is rebuilt from that store every tick (before
 * dispatch), so a restart — graceful, code-change, crash or `kill -9` — re-attaches to running gates instead of
 * killing or re-dispatching them, and a code-change restart no longer waits for gates to drain. The paragraph
 * above now describes only the rollback mode (`WE_VERIFY_GATE_AS_JOB=0`) and runs adopted from an older daemon.
 *
 * THE GAP THIS CLOSES (confirmed by direct read — the one real gap named in the whole daemon-split epic).
 * `we:scripts/conveyor/verify-dispatch.mjs`'s own header justified its blocking safety entirely on "the runner
 * is a SINGLETON... so there is no risk of two dispatches racing the same lane's marker" — a property that
 * lives in `we:skills-src/conveyor/runner.mjs`, not in that file itself; it held no lock of its own. Worse, a
 * direct grep of `runner.mjs` turns up ZERO references to `verify-dispatch.mjs` at all — that file was never
 * actually wired into the runner's own `makeCliMechanicalPasses` list on `main` (see
 * `we:scripts/conveyor/verify-dispatch.mjs`'s own "CORRECTION (#3878...)" header note, and this item's
 * `## Progress` section, for the full finding). So "the runner is a SINGLETON" was, at best, a borrowed,
 * code-unenforced assumption about however else that file happened to be invoked — never a property it
 * actually held. This daemon closes the gap FOR REAL: it takes its OWN keyed
 * `we:skills-src/conveyor/runner-lock.mjs` lease ({@link VERIFY_DAEMON_LEASE_KEY}, #3877's generalized `key`
 * param) BEFORE ticking `runVerifyDispatch` at all — unlike #3870's Fix-dispatch daemon or #3876's Review
 * daemon (whose keyed leases are pure efficiency, not a correctness requirement, since their own dispatch
 * scripts already fence through an independent durable ledger or upstream liveness read), a live lease here IS
 * the only thing standing between "at most one gate run per lane at a time" and two standalone copies of this
 * daemon racing the same `.lane-verify` marker.
 *
 * ROLLING CUTOVER, DEVIATING FROM THE CARD'S OWN LITERAL WORDING (documented per this epic's established
 * practice — see #3870/#3876/#3873's own cards). The card's own digest says to "drop it from
 * `we:skills-src/conveyor/runner.mjs`'s own mechanicalPasses list" once this daemon exists. That step is
 * SKIPPED here, and not only because (per the finding above) there is nothing on `main` to drop: this epic's
 * established, safer practice is a ROLLING, pass-by-pass cutover — stand up the new standalone daemon, prove
 * it stable, and only THEN retire whatever else invokes the old script, in a separate, later change. That
 * caution matters doubly here, specifically because this item's whole point is that `verify-dispatch.mjs`'s
 * safety used to depend entirely on a borrowed, unverified assumption — removing whatever else might invoke it
 * today before this daemon's own lease is proven correct in production would trade one unverified safety story
 * for another, not close the gap this item exists to close.
 *
 * PURE-CORE / IO-SHELL SPLIT (mirrored from #3870's own daemon and runner.mjs's header): {@link runDaemonLoop}
 * has no `setTimeout`/`setInterval`, no real lease, no real dispatch — every effect (stepping one tick,
 * sleeping, heartbeating, logging) is injected, so the whole loop/backoff/stop-condition decision is
 * unit-tested with fakes. {@link runVerifyTick} is the thin per-tick effect (the real `runVerifyDispatch` call
 * is itself injectable, so it is unit-tested with a fake — no real subprocess/gh/git in unit tests). The IO
 * shell (`main()`, gated on the direct-invocation check) wires the real `runVerifyDispatch`, a real interval
 * sleep, and the real keyed runner-lock lease.
 *
 * `runDaemonLoop` is duplicated from #3870's own file rather than imported, matching this epic's own stated
 * precedent (#3870/#3876): none of the sibling daemon files have landed on `main` as a shared module at the
 * time each was written, so each carries its own identical copy; a follow-up can dedup them into one shared
 * file once several exist there together.
 */

import { isUnderTest } from '../../scripts/lib/under-test.mjs';
import { hostname } from 'node:os';
import { dirname, resolve, join } from 'node:path';
import { existsSync, readFileSync, writeFileSync, renameSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  RUNNER_LOCK_ROOT, makeOwner,
  acquireRunnerLease, heartbeatRunnerLease, releaseRunnerLeaseIfOwned,
} from './runner-lock.mjs';
import { runVerifyDispatch, recordKilledVerification, killOrphanGroup, killAdoptedGroup, dispatchedRunState, countDispatchesInFlight } from '../../scripts/conveyor/verify-dispatch.mjs';
import { loadVerifySettingsFile, resolveVerifySettings } from '../../scripts/lib/verify-settings.mjs';
import { installDaemonLog } from './daemon-log.mjs';
import { createVerifyGateJobs, resolveGateAsJob } from '../../scripts/conveyor/verify-gate-job.mjs';
import { createFixHandoffSleep, verifyHandoffDir } from '../../scripts/lib/fix-handoff.mjs';
import { diskFloorAdmission } from '../../scripts/lib/disk-floor.mjs';
import { reattachTick } from '../../scripts/lib/daemon-jobs-runtime.mjs';
import { applyNoAutoMaintenance } from '../../scripts/lib/lane-git-hardening.mjs';

/** This daemon's own lease key — distinct from the Dispatcher's default sentinel and from the Fix-dispatch
 *  and Review daemons' own keys (#3870, #3876), so none of them ever contend on the same lock dir (#3877).
 *  UNLIKE those two, this key gates real correctness, not just efficiency — see the file header. */
export const VERIFY_DAEMON_LEASE_KEY = '<conveyor:verify-daemon-lease>';

/** DRAIN marker (2026-10-05): while this file exists the daemon dispatches NO new gate but keeps ticking, so the
 *  gates already in flight finish and settle their markers. Once a tick logs `in flight 0 (draining)` the job can
 *  be booted out and bootstrapped (the only way launchd picks up plist env changes) without orphaning a `running`
 *  marker. Remove the file to resume dispatch. */
export const VERIFY_DAEMON_DRAIN_FILE = process.env.WE_VERIFY_DAEMON_DRAIN_FILE || join(RUNNER_LOCK_ROOT, 'verify-daemon.drain');

/** The real drain probe. Under vitest it is off, so a live marker on the host can never change a unit test's dispatch. */
function defaultIsDraining() { return !isUnderTest() && existsSync(VERIFY_DAEMON_DRAIN_FILE); }

/** Matches runner.mjs's own tick cadence (DEFAULT_TICK_INTERVAL_MS) and every sibling daemon in this epic —
 *  standing alone, there is no reason to run this pass faster or slower. */
export const DEFAULT_INTERVAL_MS = 120_000;

/** #4130 (epic #3383 audit finding V1). How often the INDEPENDENT heartbeat timer fires, regardless of
 *  whether a tick (a full `runVerifyDispatch` sweep, itself possibly awaiting a 20+ minute gate — see the
 *  file header) is mid-flight. Deliberately far below both this daemon's own `DEFAULT_INTERVAL_MS` and the
 *  15-minute runner-lock TTL — it exists precisely to keep beating DURING a long gate run, not just between
 *  ticks (mirrors `pass-daemon.mjs`'s own constant of the same name and value). */
export const DEFAULT_HEARTBEAT_INTERVAL_MS = 30_000;

// ── PURE CORE (no IO — every effect is injected; unit-tested directly) ─────────────────────────────────────

/**
 * The daemon's whole control flow — IDENTICAL in shape to #3870's own `runDaemonLoop` (see that file's header
 * for why it is duplicated here rather than imported). Ticks `tickOnce` forever (or until `maxTicks`/
 * `shouldStop`), isolating a single tick's failure (logged via `onTickError`, never fatal) so a transient
 * `verify-lane.mjs`/gate hiccup degrades to "try again next tick", not a dead daemon.
 *
 * #4130: `isAlive` (mirrors `pass-daemon.mjs#runPassDaemonLoop`) replaces the old `heartbeat` effect. The OLD
 * shape awaited a heartbeat call itself only after `tickOnce` resolved — for a 20+ minute gate against a
 * 15-minute lease TTL, that meant the lease could lapse mid-gate with nothing beating it (this item's whole
 * finding). The heartbeat now beats on its OWN real timer, independent of this loop's await chain (see
 * {@link startIndependentHeartbeat} and `main()` below); this loop just SAMPLES that timer's latest verdict
 * (sync, no await) after each tick, before sleeping — continuing to dispatch gate runs once the lease is
 * already known lost would reopen exactly the double-dispatch risk this daemon exists to close.
 * @param {{
 *   tickOnce: () => Promise<object>|object,
 *   sleep: (ms:number) => Promise<void>,
 *   isAlive?: () => boolean,
 *   onTick?: (result:object, tick:number) => void,
 *   onTickError?: (error:Error, tick:number) => void,
 *   intervalMs?: number,
 *   maxTicks?: number,
 *   fixedCadence?: boolean, // builder opt-in; subtract elapsed work from the interval
 *   now?: () => number, // monotonic milliseconds
 *   codeChanged?: () => boolean, // 2026-10-04 — true once this daemon's own clone moved under it
 * }} o
 * @returns {Promise<{ticks:number, stoppedReason:string}>}
 */
export async function runDaemonLoop({
  tickOnce, sleep, isAlive = () => true, onTick = () => {}, onTickError = () => {},
  intervalMs = DEFAULT_INTERVAL_MS, maxTicks = Infinity,
  fixedCadence = false, now = () => performance.now(), codeChanged = () => false,
}) {
  if (typeof tickOnce !== 'function') throw new TypeError('runDaemonLoop requires a tickOnce effect');
  let tick = 0;
  for (;;) {
    const started = now();
    try {
      const result = await tickOnce();
      onTick(result, tick, { elapsedMs: Math.round(now() - started), intervalMs });
    } catch (error) {
      onTickError(error, tick, { elapsedMs: Math.round(now() - started), intervalMs });
    }
    if (!isAlive()) return { ticks: tick + 1, stoppedReason: 'lease-lost' };
    // 2026-10-04 — exit between ticks once the clone's code moved, so the supervisor (launchd KeepAlive) relaunches
    // on the new tree. Without this a fix overlaid onto this clone never reached the running process: the ENOTDIR
    // fix sat on disk while the in-memory sweep kept failing every tick (see `cloneHeadChanged`).
    if (codeChanged()) return { ticks: tick + 1, stoppedReason: 'code-changed' };
    if (tick + 1 >= maxTicks) return { ticks: tick + 1, stoppedReason: 'max-ticks' };
    // Start-to-start cadence: long rounds consume their interval. Never overlap or replay missed ticks.
    await sleep(fixedCadence ? Math.max(0, intervalMs - (now() - started)) : intervalMs);
    if (fixedCadence && !isAlive()) return { ticks: tick + 1, stoppedReason: 'lease-lost' };
    tick += 1;
  }
}

/**
 * One tick: run a full `runVerifyDispatch` sweep. Thin on purpose — unlike #3876's Review daemon (a real
 * multi-step sequence worth its own per-step effects), `verify-dispatch.mjs`'s own sweep is already ONE
 * self-contained unit of work (scan every pool/lane, spawn a bounded gate run per lane needing one) — this
 * wrapper exists so the dispatch call itself is a named, injectable effect (unit-tested with a fake `runVerify`
 * — no real subprocess/gh/git in unit tests), the same discipline `sleep`/`heartbeat` already get one level up
 * in {@link runDaemonLoop}.
 * @param {{inFlight?:Map<string, object>, awaitSettle?:boolean, runVerify?: (o:object) => Promise<{dryRun:boolean, dispatched:Array<object>, failures:Array<object>}>}} [o]
 * @returns {Promise<{dryRun:boolean, dispatched:Array<object>, failures:Array<object>}>}
 */
export async function runVerifyTick({ runVerify = runVerifyDispatch, ...options } = {}) {
  return runVerify(options);
}

/**
 * Did this daemon's own clone move to a different commit since boot? Pure over an injected `readHead`.
 * Live 2026-10-04: the verify daemon ran 25 h on one in-memory tree (no self-sync, unlike build-dispatch). A
 * daemon-rebuild of its clone (`wev-control`) updated the files on disk but never the running sweep, so the
 * ENOTDIR fix could not take effect without a hand restart. A head we cannot read (null) is never "changed" —
 * a transient git failure must not bounce the daemon.
 * @param {{bootHead: string|null, readHead: () => string|null}} o
 * @returns {boolean}
 */
export function cloneHeadChanged({ bootHead, readHead }) {
  if (!bootHead) return false;
  const now = readHead();
  return !!now && now !== bootHead;
}

// ── IO SHELL (runs only as a CLI — owns the real lease + the real dispatch pass) ─────────────────────────────

// LIVE-CAUGHT BUG, already hit three times this epic (#3870's reconcile-fix-dispatch-daemon.mjs, #3871's
// pass-daemon.mjs, #3876's review-daemon.mjs — see each file's own postmortem comment): `.unref()`-ing this
// timer told Node it was fine to exit before it fired — with nothing else keeping the event loop alive between
// ticks (a spawned child's own stdio is `ignore`d, no other ref'd handle exists), a daemon built this way
// exited right after its FIRST tick instead of waiting and looping. A REF'd timer (Node's default — no
// `.unref()`) is exactly what a resident daemon needs: the sleep IS the reason this process stays alive
// between ticks, not incidental background bookkeeping safe to drop on exit. Copied here verbatim, on purpose
// — do NOT add `.unref()` to this function.
export function realSleep(ms) { return new Promise((resolve) => { setTimeout(resolve, ms); }); }

/** Coalesce requests until quiet, bounded by the existing interval deadline.
 * Watch failures disable early waking for this process; the ref'd timer remains the backstop. */
export function createVerifyWakeSleep({ dir = verifyHandoffDir(), debounceMs = 100, statPollMs = 1000,
  watchDir, intervalFallback = realSleep, log = console.error,
} = {}) {
  let handoffSleep;
  const fallback = error => {
    handoffSleep = null;
    log(`verify-daemon: verify request watcher failed; falling back to interval timer: ${String(error?.message || error).split('\n')[0]}`);
  };
  try {
    handoffSleep = createFixHandoffSleep({ dir, statPollMs, watchDir, failOnWatchError: true });
  } catch (error) { fallback(error); }
  return async ms => {
    const deadline = Date.now() + ms;
    let requested = false;
    try {
      if (handoffSleep) {
        // Every iteration awaits an event or a timer; each new request restarts the quiet window.
        do {
          const remaining = Math.max(0, deadline - Date.now());
          const reason = await handoffSleep(requested ? Math.min(debounceMs, remaining) : remaining);
          if (reason !== 'handoff') return requested ? 'handoff' : 'interval';
          requested = true;
        } while (Date.now() < deadline);
        return 'handoff';
      }
    } catch (error) { fallback(error); }
    await intervalFallback(Math.max(0, deadline - Date.now()));
    return 'interval';
  };
}

/**
 * #4130 — THE INDEPENDENT HEARTBEAT: a real `setInterval`, started BESIDE (never inside) `runDaemonLoop`'s own
 * await chain, so it keeps beating the lease throughout a tick no matter how long that tick blocks (mirrors
 * `pass-daemon.mjs#main`'s own inline heartbeat timer, factored out here into a reusable function since this
 * item's own "Done when" — a stubbed 20-minute gate against a real 15-minute lease — wants it exercised
 * directly, with a fake `heartbeat` effect, rather than only indirectly through a full `main()` run).
 * Deliberately `.unref()`'d — unlike the daemon LOOP's own sleep timer (which must stay ref'd to keep the
 * process alive between ticks, see `realSleep`'s own comment), this timer is a side-channel signal, never
 * itself a reason for the process to keep running.
 * REVIEW FINDING (PR #2664, correctness, confirmed): the injected `heartbeat` effect runs inside a bare
 * `setInterval` callback — before this fix, an exception it threw (e.g. `heartbeatRunnerLease`'s underlying
 * `writeFileSync` racing a concurrent reclaim, or hitting ENOSPC/EACCES) was an UNCAUGHT exception that
 * crashed the whole process, bypassing `main()`'s top-level `.catch()` entirely. That window is new and worse
 * than the OLD shape this item replaces: the old awaited-heartbeat call only ever ran between ticks, where a
 * throw WAS caught by `main()`'s `.catch()`; this timer instead beats every `intervalMs` for the full duration
 * of a possibly 20+ minute in-flight tick, so the exposure is far larger. A throwing heartbeat is now treated
 * exactly like a `false` return (lease lost) — never propagated.
 * @param {{
 *   lockRoot?: string,
 *   owner: string,
 *   key?: string,
 *   intervalMs?: number,
 *   heartbeat?: (o:{key:string}) => boolean,
 *   onLost?: () => void,
 * }} o
 * @returns {{isAlive: () => boolean, stop: () => void}}
 */
export function startIndependentHeartbeat({
  lockRoot = RUNNER_LOCK_ROOT, owner, key = VERIFY_DAEMON_LEASE_KEY,
  intervalMs = DEFAULT_HEARTBEAT_INTERVAL_MS, heartbeat = (o) => heartbeatRunnerLease(lockRoot, owner, o),
  onLost = () => {},
} = {}) {
  if (!owner) throw new TypeError('startIndependentHeartbeat requires an owner');
  let alive = true;
  const timer = setInterval(() => {
    let ok;
    try {
      ok = heartbeat({ key });
    } catch {
      ok = false; // a throwing heartbeat is treated as lease-lost, never left to crash the process (PR #2664 review finding)
    }
    if (!ok) {
      alive = false;
      clearInterval(timer);
      onLost();
    }
  }, intervalMs);
  timer.unref?.();
  return {
    isAlive: () => alive,
    stop: () => clearInterval(timer),
  };
}

// #verify-inflight-reconcile — only ESRCH proves the process is gone.
export function pidAlive(pid) {
  try { process.kill(pid, 0); return true; }
  catch (error) { return error.code !== 'ESRCH'; }
}

// #verify-inflight-reconcile — does any member of the process group led by `pid` remain? Only ESRCH says no.
export function processGroupAlive(pid) {
  try { process.kill(-pid, 0); return true; }
  catch (error) { return error.code !== 'ESRCH'; }
}

// #verify-inflight-reconcile — child exit can precede stdio close indefinitely. Dropping the entry is the whole
// requeue: laneNeedsVerifyDispatch accepts a fresh `running` marker, so the next tick re-selects this request
// with its identity and SHA unchanged, and a settled marker is never re-selected.
export function reconcileInFlight(inFlight, {
  isAlive = pidAlive, groupAlive = processGroupAlive, nowMs = Date.now(), spawnGraceMs = 120_000,
  killGroup = (group) => process.kill(group, 'SIGKILL'), log = console.error,
  adoptedCeilingMs = DEFAULT_ADOPTED_CEILING_MS, settleKilled = settleKilledAdopted, identify = dispatchedRunState,
} = {}) {
  const orphaned = [];
  for (const [dir, entry] of inFlight) {
    // #4135 — a gate JOB's entry is owned by the job store (verify-gate-job.mjs#sync), never reconciled here.
    if (entry.jobId) continue;
    const { pool, lane, runId, pid, startedMs } = entry;
    // #65 — an ADOPTED gate (left running by a predecessor daemon) has no spawn promise here, so its ceilings are
    // not armed: bound its total age instead, and settle its marker like any ceiling kill.
    // PR 4764 round 7 — a lane passes on only once its gate's process GROUP is confirmed gone: re-checked after the
    // kill, and a group still there (or a check that fails) keeps the entry for the next tick to retry.
    const groupGone = () => { try { return !groupAlive(pid); } catch { return false; } };
    // A run whose leader already settled (its group outlived it): if that pid exists again it was reused, which a pid
    // never is while a live group carries it, so our group is gone. Released — never killed (the pid is not ours).
    if (entry.leaderSettled && pid > 0) {
      let reused = false;
      try { reused = isAlive(pid); } catch {}
      if (reused) {
        inFlight.delete(dir);
        log(`verify-daemon: ${pool}/lane-${lane} run ${String(runId).slice(0, 8)}: its settled leader's process group is gone (pid ${pid} since reused) — released`);
        continue;
      }
    }
    // PR 4764 round 9 — an ADOPTED leader is not our child: init reaps it the moment it exits, so a live pid proves
    // nothing. It is re-proven to be that run (argv) before anything below may signal it. Another process on that pid
    // means ours exited and its group is gone (a pid is never reused while a live group carries it): released, no kill.
    // A check that cannot answer holds the lane and kills nothing this tick.
    if (entry.adopted && !entry.leaderSettled && pid > 0) {
      let alive = true;
      try { alive = isAlive(pid); } catch {}
      const who = alive ? identify(pid, runId) : 'gone';
      if (who === 'other') {
        inFlight.delete(dir);
        log(`verify-daemon: ${pool}/lane-${lane} adopted run ${String(runId).slice(0, 8)} finished (pid ${pid} now belongs to another process) — released, nothing signalled`);
        continue;
      }
      if (who === 'unknown') continue;
    }
    if (entry.adopted && pid > 0 && !entry.ceilingKilled && isAlive(pid) && nowMs - startedMs > adoptedCeilingMs) {
      try { if (groupAlive(pid)) killGroup(-pid); } catch {}
      entry.ceilingKilled = true;
      try { settleKilled(entry, adoptedCeilingMs); } catch {}
      log(`verify-daemon: ${pool}/lane-${lane} adopted run ${String(runId).slice(0, 8)} exceeded ${adoptedCeilingMs}ms — killed`);
      orphaned.push({ pool, lane, runId, pid, reason: 'adopted-ceiling' });
      if (groupGone()) inFlight.delete(dir);
      continue;
    }
    const reason = pid > 0
      ? (!isAlive(pid) ? 'pid-gone' : null)
      : ((pid == null || pid === 0) && nowMs - startedMs > spawnGraceMs ? 'never-spawned' : null);
    if (!reason) {
      if (entry.ceilingKilled && pid > 0) { try { if (groupAlive(pid)) killGroup(-pid); } catch {} } // retry until it dies
      continue;
    }
    // The leader is gone. A pid is not reused while a process group still carries it, so a group that still has
    // members is ours (the stuck stdio holders). An empty one means the pid may already belong to an unrelated
    // process that became its own group leader, so kill nothing. (Narrows the window; a group that empties and a
    // pid recycled between two ticks is not detectable here.)
    try { if (pid > 0 && groupAlive(pid)) killGroup(-pid); } catch {}
    if (pid > 0 && !groupGone()) {
      // Only its leftover group holds the lane now: no dispatch, so it stops spending the in-flight cap (round 10).
      entry.heldBy = `leader pid ${pid} gone, its process group is not confirmed gone`;
      if (!entry.groupHeldLogged) {
        entry.groupHeldLogged = true;
        log(`verify-daemon: ${pool}/lane-${lane} run ${String(runId).slice(0, 8)}: leader pid ${pid} gone but its process group is not confirmed gone — lane held, killing it each tick`);
      }
      continue;
    }
    inFlight.delete(dir);
    if (entry.ceilingKilled) continue; // already settled and reported when the ceiling killed it
    if (entry.leaderSettled) { // its leader settled the marker; only the leftover group was being waited out
      log(`verify-daemon: ${pool}/lane-${lane} run ${String(runId).slice(0, 8)}: leftover process group of pid ${pid} gone — released`);
      continue;
    }
    // An adopted run that exited wrote its own terminal marker; only a run that died unsettled is re-queued.
    log(entry.adopted
      ? `verify-daemon: ${pool}/lane-${lane} adopted run ${String(runId).slice(0, 8)} finished (pid ${pid} gone) — released`
      : `verify-daemon: ${pool}/lane-${lane} in-flight run ${String(runId).slice(0, 8)} orphaned (pid ${pid} gone) — dropped and re-queued`);
    orphaned.push({ pool, lane, runId, pid, reason });
  }
  return { orphaned };
}

/** Build the real effects for {@link runDaemonLoop}: a real tick of {@link runVerifyTick} (which itself calls
 *  the real `runVerifyDispatch`), a real interval sleep, and the `isAlive` sampler backed by `main()`'s own
 *  {@link startIndependentHeartbeat} timer (#4130 — no longer built in here, since the heartbeat must run on
 *  its own clock, independent of this factory's caller). Kept as its own factory (mirroring
 *  `buildCliDaemonEffects` in the sibling daemons) so `main()` stays a thin wire-up. */
export function buildCliDaemonEffects({ intervalMs = DEFAULT_INTERVAL_MS, isAlive = () => true, log = console, runVerify = runVerifyDispatch, isDraining = defaultIsDraining,
  processIsAlive = pidAlive, groupAlive, killGroup, now = Date.now, spawnGraceMs = 120_000, gateJobs = null, gateAsJob = true,
} = {}) {
  const inFlight = new Map();
  // `awaitSettle:false` returns before any gate settles, so `result.failures` is always empty here: failures
  // arrive later through `onSettled`, are logged as they land, and the next tick summary counts them.
  let settledFailures = 0;
  const onSettled = (f) => {
    settledFailures += 1;
    log.error(`verify-daemon: ${f.pool}/lane-${f.lane} failed (non-fatal)${f.timedOut ? ` [timed out: ${f.timedOutPhase}]` : ''}`);
  };
  return {
    inFlight,
    intervalMs,
    onSettled,
    tickOnce: async () => {
      // #verify-inflight-reconcile — drain and restart must also release orphaned runs.
      const { orphaned } = reconcileInFlight(inFlight, {
        isAlive: processIsAlive, groupAlive, nowMs: now(), spawnGraceMs, killGroup,
        log: (message) => log.error(message),
      });
      // #4135 — job mode: rebuild the registry from the durable job store BEFORE dispatching (so a restarted daemon
      // re-attaches to running gates instead of re-dispatching their lanes), then queue, then launch at once.
      if (gateJobs) await gateJobs.sync(inFlight);
      const result = isDraining()
        ? { dispatched: [], deferred: [], failures: [], draining: true }
        : await runVerifyTick({ runVerify, inFlight, awaitSettle: false, onSettled,
          // A superseded job entry is killed only after the store re-probes its gate handle (both modes hold job entries).
          ...(gateJobs ? { killJobGate: (e) => gateJobs.killJobGate(e) } : {}),
          // No gate starts on a lane whose previous gate is not confirmed gone. Rollback also scans the lane's processes
          // (no job child runs that check there); in job mode the job child does it after taking the lane claim.
          ...(gateJobs ? { laneHeld: (dir) => gateJobs.laneHeld(dir, { scanProcs: !gateAsJob }) } : {}),
          ...(gateJobs && gateAsJob ? { launchGate: (o) => gateJobs.launch(o) } : {}) });
      if (gateJobs && result.dispatched?.length) await gateJobs.sync(inFlight);
      return { ...result, orphaned };
    },
    sleep: (() => {
      const wakeSleep = createVerifyWakeSleep({ log: message => log.error(message) });
      return async ms => {
        const reason = await wakeSleep(ms);
        log.error(reason === 'handoff'
          ? 'verify-daemon: woke early on verify request'
          : 'verify-daemon: woke on interval');
        return reason;
      };
    })(),
    isAlive,
    onTick: (result) => {
      const { dispatched = [], deferred = [], draining = false, orphaned = [] } = result || {};
      // A lane that only holds its slot is shown apart: it is no dispatch and never spends the in-flight cap.
      const running = countDispatchesInFlight(inFlight);
      const held = inFlight.size - running;
      log.error(`verify-daemon: tick — dispatched ${dispatched.length}, in flight ${running}${held ? `, lanes held ${held}` : ''}${draining ? ' (draining)' : ''}, deferred ${deferred.length}${deferred.some((d) => d.reason === 'disk-floor') ? ' (disk floor)' : ''}, failed ${settledFailures}${orphaned.length ? `, orphaned ${orphaned.length}` : ''}`);
      settledFailures = 0;
    },
    onTickError: (error) => {
      log.error(`verify-daemon: tick failed (non-fatal): ${String((error && error.message) || error).split('\n')[0]}`);
    },
  };
}

/** #65 — the in-flight hand-off file a stopping daemon writes and its successor adopts from. */
export const VERIFY_DAEMON_INFLIGHT_FILE = process.env.WE_VERIFY_DAEMON_INFLIGHT_FILE || join(RUNNER_LOCK_ROOT, 'verify-daemon.inflight.json');

/** An adopted run's total-age bound: the dispatcher's own queue + gate ceilings (2 h + 5 min + 30 min by default). */
export const DEFAULT_ADOPTED_CEILING_MS = (Number(process.env.VERIFY_DISPATCH_QUEUE_CEILING_MS) || 125 * 60_000)
  + (Number(process.env.VERIFY_DISPATCH_TIMEOUT_MS) || 30 * 60_000);

function settleKilledAdopted(entry, ceilingMs) {
  recordKilledVerification(entry.dir, { ...entry, startedAt: null }, { status: null, signal: 'SIGKILL', timedOutPhase: 'gate' }, ceilingMs);
}

/**
 * #4135 — `main()`'s gate-job wiring. The job store is built in EVERY mode: `WE_VERIFY_GATE_AS_JOB=0` (rollback)
 * only stops NEW gates from running as jobs (`gateAsJob: false`, and `launchJobs: false` — no supervisor is started
 * or relaunched); the store and its lane claims are still read each tick, so a detached gate that is still running
 * (or cannot be proven gone) holds its lane instead of getting an in-process gate started beside it.
 * @param {Record<string,string|undefined>} env
 * @param {(o:{launchJobs:boolean, reattach:Function}) => object} create builds the store handle ({@link createVerifyGateJobs})
 */
export function wireGateJobs(env, create, recovery = {}) {
  const gateAsJob = resolveGateAsJob(env);
  return { gateJobs: create({ launchJobs: gateAsJob,
    reattach: options => reattachVerifyGateJobs(options, { ...recovery, env }) }), gateAsJob };
}

/** Boot and every sync reconcile existing jobs even while the disk floor holds NEW supervisor launches. */
export function reattachVerifyGateJobs(options, { env = process.env, diskFloor = diskFloorAdmission, reattach = reattachTick } = {}) {
  const floor = diskFloor({ gate: 'verify-recovery', kind: 'verify', env });
  return reattach({ ...options, ...(!floor.admit ? { launch: () => null } : {}) });
}

/** #65 — the declared `restartInFlight` setting: `adopt` (default) or `kill` (the old teardown). */
export function resolveRestartInFlight(env = process.env, fileConfig = loadVerifySettingsFile()) {
  return resolveVerifySettings({ fileConfig, env }).values.restartInFlight;
}

/** Serialize the spawned in-flight gates for a successor. Pure: returns the records written. */
export function inFlightHandoff(inFlight) {
  return [...inFlight.values()]
    .filter((e) => e.pid > 0 && e.dir && e.runId)
    .map(({ pool, lane, dir, runId, pid, sha, suites, treeHash, local, requestStartedAt, startedMs, logPath, leaderSettled }) =>
      ({ pool, lane, dir, runId, pid, sha, suites, treeHash: treeHash ?? null, requestStartedAt: requestStartedAt ?? null, startedMs, logPath: logPath ?? null,
        local: local === true,
        ...(leaderSettled ? { leaderSettled: true } : {}) }));
}

export function writeInFlightHandoff(inFlight, path = VERIFY_DAEMON_INFLIGHT_FILE) {
  const records = inFlightHandoff(inFlight);
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify({ writtenAt: new Date().toISOString(), records }, null, 2) + '\n');
  renameSync(tmp, path);
  return records;
}

/** Is `pid` still the exact verify-lane child a predecessor spawned (its argv carries the run id)? Guards pid reuse.
 * `false` also means "could not tell": this boolean must never be used to drop an in-flight record. */
export function isDispatchedRun(pid, runId, readCommand) {
  return dispatchedRunState(pid, runId, readCommand) === 'ours';
}

/**
 * #65 — adopt a predecessor's still-running gates into this daemon's in-flight registry, so the next tick neither
 * re-dispatches nor kills them (an identical re-request is kept by the dispatcher's supersede policy). The file is
 * consumed (removed) whatever it held. Only integer pids greater than 1 are eligible. A ps that cannot answer
 * means "unknown, keep": an existing pid (or an existence probe that throws) is adopted and held, and nothing
 * is signalled until ps can prove it. A leader-settled record skips identity checks and follows the orphan rule:
 * adopt only while its leader is gone and its group lives. Other/gone identities, and unknown with a gone pid,
 * follow that same orphan rule; otherwise the marker is settled or stays `running` and is re-dispatched as before.
 */
export function adoptInFlight(inFlight, { path = VERIFY_DAEMON_INFLIGHT_FILE, identify = dispatchedRunState, log = console.error,
  pidExists = pidAlive, groupAlive = processGroupAlive } = {}) {
  let parsed;
  try { parsed = JSON.parse(readFileSync(path, 'utf8')); } catch (error) {
    if (error?.code === 'ENOENT') return [];
    // PR 4764 — an unreadable hand-off is not "no gates left running": keep it for diagnosis and say so loudly. The
    // lanes it named are still guarded by the store's claims and the rollback process scan.
    const kept = `${path}.unreadable-${Date.now()}`;
    try { renameSync(path, kept); } catch {}
    log(`verify-daemon: ⚠ HEALTH the in-flight hand-off ${path} cannot be read (${String(error?.message || error).split('\n')[0]}) — its gates may still run; kept as ${kept}. Check for verify gates left running before clearing it.`);
    return [];
  }
  try { rmSync(path, { force: true }); } catch {}
  const adopted = [];
  for (const record of Array.isArray(parsed?.records) ? parsed.records : []) {
    if (!Number.isInteger(record?.pid) || record.pid <= 1 || !record.dir || !record.runId || inFlight.has(record.dir)) continue;
    const who = record.leaderSettled ? 'gone' : identify(record.pid, record.runId);
    if (who === 'unknown') {
      let exists = true;
      try { exists = pidExists(record.pid); } catch { /* An unreadable existence probe keeps the lane held. */ }
      if (exists) {
        inFlight.set(record.dir, { ...record, adopted: true });
        adopted.push(record);
        log(`verify-daemon: ⚠ HEALTH run ${String(record.runId).slice(0, 8)} for ${record.pool}/lane-${record.lane} (pid ${record.pid}) could not be confirmed: the process list could not be read — adopted and held; nothing is signalled until ps can prove it`);
        continue;
      }
    }
    if (who !== 'ours') {
      // PR 4764 — the leader is gone, but its process group may live on (test runners that outlived it). While that
      // pid exists nowhere and the group has members, the group is this gate's: hold the lane until it is gone (the
      // reconcile kills it). A pid that exists again was reused, so the group is gone.
      let orphan = false;
      try { orphan = !pidExists(record.pid) && groupAlive(record.pid); } catch { orphan = false; }
      if (!orphan) continue;
      inFlight.set(record.dir, { ...record, adopted: true, leaderSettled: true });
      adopted.push(record);
      log(`verify-daemon: adopted the leftover process group of run ${String(record.runId).slice(0, 8)} for ${record.pool}/lane-${record.lane} (leader pid ${record.pid} gone) — lane held until it is gone`);
      continue;
    }
    inFlight.set(record.dir, { ...record, adopted: true });
    adopted.push(record);
    log(`verify-daemon: adopted in-flight run ${String(record.runId).slice(0, 8)} for ${record.pool}/lane-${record.lane} @ ${String(record.sha).slice(0, 8)} (pid ${record.pid})`);
  }
  return adopted;
}

/** SIGKILL the detached process group of every in-flight gate that has spawned. Shared by the signal handler
 *  and every loop exit, so no path can leave a gate running under a daemon that no longer holds the lease
 *  (a successor would then double-dispatch the same lane). An entry without a pid has not spawned yet; a pid
 *  that already exited throws and is skipped. `kill` is injectable for tests. */
export function killInFlight(inFlight, kill = process.kill.bind(process), { identify = dispatchedRunState } = {}) {
  for (const { pid, runId, leaderSettled, adopted } of inFlight.values()) {
    // PR 4764 — a settled leader's pid may already belong to an unrelated process: its group is killed only while that
    // pid exists nowhere and the group still has members (the same rule as reconcile and the supersede path).
    if (leaderSettled) { killOrphanGroup(pid, { kill }); continue; }
    // An adopted run is not our child (its pid can be reused the moment it exits): re-proven by argv before the kill.
    if (adopted) { killAdoptedGroup({ pid, runId }, { kill, identify }); continue; }
    try { if (pid > 0) kill(-pid, 'SIGKILL'); } catch {}
  }
}

/** The loop's `codeChanged` predicate: a code-change restart waits for an empty in-flight registry, but the
 *  loop KEEPS TICKING meanwhile — exiting with gates running would orphan them, and pausing dispatch until
 *  they drain would re-create the starvation. */
export function makeCodeChangedGuard({ inFlight, bootHead, readHead }) {
  // #4135 — a gate JOB outlives this process (its own supervisor holds the ceilings and the settlement) and the
  // successor re-attaches to it from the job store, so only in-process (legacy/adopted) runs defer the restart.
  return () => [...inFlight.values()].every((e) => e.jobId) && cloneHeadChanged({ bootHead, readHead });
}

/** The ONE teardown every exit path shares (SIGTERM/SIGINT and every loop exit): kill in-flight gates, stop
 *  the heartbeat, release the lease, then exit at once. Idempotent. The immediate exit matters: it stops the
 *  killed gates' settle chain from running, so their markers stay `running` and a successor re-dispatches the
 *  lane — letting that chain run would stamp a daemon-initiated kill as an `infrastructure-failure` the
 *  successor then skips. Everything effectful is injected so the lifecycle is unit-tested with fakes. */
export function createCleanup({ inFlight, stopHeartbeat, release, kill, exit = (code) => process.exit(code), log = console,
  restartInFlight = 'kill', handoff = writeInFlightHandoff, stopJobs = null }) {
  let stopping = false;
  return {
    isStopping: () => stopping,
    /** `adoptable` — a restart (SIGTERM/SIGINT): under `restartInFlight: adopt` the running gates are handed to the
     *  successor instead of killed (#65). A lease loss still kills: another live daemon already owns dispatch. */
    stopAndExit(why, { adoptable = false } = {}) {
      if (stopping) return;
      stopping = true;
      log.error(`verify-daemon: ${why} — releasing the lease and exiting.`);
      // #4135 — gate JOBS are not this process's to kill on an ordinary exit: they run detached under their own
      // supervisor, and the successor (or, after a lease loss, the live holder) re-attaches from the shared job
      // store, so no lane is dispatched twice. Only `restartInFlight: kill` (the declared opt-out) stops them.
      const jobs = [...inFlight.values()].filter((e) => e.jobId);
      const legacy = new Map([...inFlight].filter(([, e]) => !e.jobId));
      if (jobs.length > 0) {
        if (restartInFlight === 'kill' && stopJobs) {
          log.error(`verify-daemon: stopping ${jobs.length} gate job(s) (restartInFlight: kill).`);
          killInFlight(legacy, kill);
          Promise.resolve().then(() => stopJobs()).catch(() => {}).finally(() => finish());
          return;
        }
        log.error(`verify-daemon: left ${jobs.length} gate job(s) running detached — the next daemon re-attaches from the job store.`);
      }
      let handedOff = false;
      if (adoptable && restartInFlight === 'adopt' && legacy.size > 0) {
        try {
          const records = handoff(legacy);
          handedOff = true;
          log.error(`verify-daemon: left ${records.length} in-flight gate(s) running for the successor to adopt (restartInFlight: adopt).`);
        } catch (error) {
          log.error(`verify-daemon: in-flight hand-off failed (${String(error?.message || error)}) — killing them instead.`);
        }
      }
      if (!handedOff) killInFlight(legacy, kill);
      finish();
      function finish() {
        stopHeartbeat();
        release();
        exit(0);
      }
    },
  };
}

/** Run the loop; whichever way it stops, tear down through `cleanup` (a no-op if a signal already did). */
export async function runDaemon({ effects, codeChanged, cleanup }) {
  const out = await runDaemonLoop({ ...effects, codeChanged });
  cleanup.stopAndExit(`loop stopped (${out.stoppedReason})`);
  return out;
}

async function main() {
  applyNoAutoMaintenance(); // no git this service or its children run starts a clean-up by itself
  installDaemonLog(); // item 68a: ISO-stamp every log line (WE_DAEMON_LOG_TIMESTAMPS=0 turns it off)
  const owner = makeOwner('verify-daemon');
  const acquired = acquireRunnerLease(RUNNER_LOCK_ROOT, owner, { key: VERIFY_DAEMON_LEASE_KEY });
  if (!acquired.ok) {
    // Unlike the Fix-dispatch/Review daemons' own no-op case, this refusal IS the correctness guarantee this
    // daemon exists to provide, not merely an efficiency short-circuit — see the file header.
    console.error(`verify-daemon: a live instance already holds the lease (${acquired.heldBy}) — exiting.`);
    return;
  }
  // #4130 — started BEFORE the loop, on its own real timer: this is what keeps the lease fresh throughout a
  // single long gate tick, not just between ticks (see startIndependentHeartbeat's own header).
  const { isAlive, stop: stopHeartbeat } = startIndependentHeartbeat({
    owner,
    onLost: () => console.error(`verify-daemon: lease lost mid-run — will stop after the current tick.`),
  });
  // #4135 — each gate is a detached durable job. WE_VERIFY_GATE_AS_JOB=0 restores the in-process gate for NEW
  // gates, but the daemon still reads the job store: a gate a job supervisor is still running holds its lane
  // (and settles) instead of getting a second in-process gate beside it.
  let settle = () => {};
  const { gateJobs, gateAsJob } = wireGateJobs(process.env,
    (o) => createVerifyGateJobs({ ...o, log: (m) => console.error(m), onSettled: (f) => settle(f) }));
  const effects = buildCliDaemonEffects({ isAlive, gateJobs, gateAsJob });
  settle = effects.onSettled;
  const cleanup = createCleanup({
    inFlight: effects.inFlight,
    kill: process.kill.bind(process),
    stopHeartbeat,
    release: () => releaseRunnerLeaseIfOwned(RUNNER_LOCK_ROOT, owner, { key: VERIFY_DAEMON_LEASE_KEY }),
    restartInFlight: resolveRestartInFlight(process.env),
    stopJobs: gateJobs ? () => gateJobs.stopAll() : null,
  });
  process.on('SIGTERM', () => cleanup.stopAndExit('SIGTERM', { adoptable: true }));
  process.on('SIGINT', () => cleanup.stopAndExit('SIGINT', { adoptable: true }));
  // #65 — take over the gates a predecessor left running (a restart under restartInFlight: adopt).
  adoptInFlight(effects.inFlight);
  if (gateJobs) {
    await gateJobs.sync(effects.inFlight);
    const reattached = [...effects.inFlight.values()].filter((e) => e.jobId);
    for (const e of reattached) {
      console.error(`verify-daemon: re-attached gate job ${e.jobId} for ${e.pool}/lane-${e.lane} @ ${String(e.sha).slice(0, 8)}${e.pid ? ` (gate pid ${e.pid})` : ''}`);
    }
    console.error(gateAsJob
      ? `verify-daemon: gates run as detached jobs (${gateJobs.dir}); ${reattached.length} re-attached at boot.`
      : `verify-daemon: in-process gates (WE_VERIFY_GATE_AS_JOB=0); ${reattached.length} gate job(s) from the job store (${gateJobs.dir}) still hold their lanes.`);
  }
  console.error(`verify-daemon: started on ${hostname()}:${process.pid}, tick every ${DEFAULT_INTERVAL_MS}ms, heartbeat every ${DEFAULT_HEARTBEAT_INTERVAL_MS}ms.`);
  const cloneRoot = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
  const readHead = () => { try { return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: cloneRoot, encoding: 'utf8', timeout: 10_000, stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return null; } };
  const bootHead = readHead();
  await runDaemon({
    effects,
    codeChanged: makeCodeChangedGuard({ inFlight: effects.inFlight, bootHead, readHead }),
    cleanup,
  });
}

const IS_CLI = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (IS_CLI) {
  main().catch((e) => { console.error(`verify-daemon: fatal: ${String((e && e.message) || e)}`); process.exit(1); });
}
