#!/usr/bin/env node
/**
 * @file scripts/readiness/heavy-admission.mjs
 * @description THE HEAVY-COMMAND ADMISSION QUEUE (#3461, ratified by #3456) — a capacity semaphore, distinct
 *   from lane leasing, that caps how many of a closed named set of heavy commands (`check:standards`,
 *   `verify-lane`/`test:unit`, the Playwright visual-capture pass) may run CONCURRENTLY across dispatched
 *   lanes on one host. v1 is an EQUAL-COST NAMED SET — every heavy command consumes exactly one slot, none is
 *   weighted differently.
 *
 * THE CAP APPLIES AT INVOCATION TIME, NEVER AT LANE-ACQUIRE TIME (#3456's own ruling). A lane may always be
 * acquired freely — `lane-pool.mjs acquire`'s `ensureDeps` `npm ci` is therefore a DELIBERATE, NAMED EXCEPTION
 * to this queue (see the comment at its call site) rather than gated here: gating it would violate "a lane may
 * always be acquired freely." The heavy command itself queues on this semaphore right before it actually runs
 * — see `verify-lane.mjs`'s `execSync(GATE, …)` call site for the wired example.
 *
 * MECHANISM — generalized from the two existing single-holder advisory locks named in #3456's own "what this
 * decision does NOT settle" section:
 *   • `file-locks.mjs` (#1936) — ONE atomic `mkdir`/`O_EXCL` lock dir per reserved PATH, with a heartbeat-TTL
 *     lease as the correctness floor and a same-machine PID-liveness fast path layered on top.
 *   • `infra-blocked.mjs` — a single-holder advisory state file for one degraded external dependency.
 * Neither is a COUNTING semaphore. This module gets there the cheapest possible way: it does NOT reimplement
 * mkdir/O_EXCL/heartbeat/reclaim — it calls `file-locks.mjs`'s existing atomic primitives `cap` times, once
 * per numbered SLOT (`slot-0` … `slot-<cap-1>`), each a completely ordinary file-lock path. Requesting a slot
 * is "try to win slot-0, else slot-1, … else slot-(cap-1)"; the semaphore's value emerges from `cap` independent
 * single-holder locks rather than being modeled directly. This reuses the EXACT SAME heartbeat-lease / PID
 * fast-path reclaim floor a crashed heavy-command holder needs — a second implementation of that policy would
 * be the thing #2607 forbids.
 *
 * NO HEARTBEAT DURING THE HOLD — a DELIBERATE consequence of who holds a slot. `file-locks.mjs`'s OTHER
 * consumers (`file-locks-cli.mjs`, `drain-lock.mjs`) refresh their lease periodically because they hold a path
 * across many small, interruptible steps. A heavy command holds its slot across ONE synchronous, event-loop
 * -BLOCKING call (`execSync(GATE, …)` in `verify-lane.mjs`) — no timer can fire mid-hold to heartbeat it. Two
 * consequences, both handled explicitly rather than left as a silent gap:
 *   1. `ADMISSION_LEASE_MINUTES` is deliberately LONG (default 60, comfortably past any realistic gate run) —
 *      not `file-locks.mjs`'s general-purpose `DEFAULT_LEASE_MINUTES` (15), which a real `test:unit &&
 *      check:standards` run can plausibly exceed. A too-short lease here would let a SECOND waiter reclaim a
 *      slot out from under a holder that is still legitimately running — silently breaking the cap invariant
 *      this whole module exists to enforce.
 *   2. Since the lease alone is now too coarse to reclaim a genuinely CRASHED holder promptly, the PID
 *      fast-path is WIRED HERE (mirroring `file-locks-cli.mjs`'s `probePidLiveness`) — `tryAcquireSlot` probes
 *      the current holder's `pid` via `kill(pid, 0)` and reclaims immediately on a provably-dead ('ESRCH')
 *      same-machine owner, without waiting out the long TTL. The TTL and the PID fast-path are therefore
 *      DECOUPLED on purpose: the TTL protects a slow-but-alive holder, the PID probe recovers a dead one fast.
 *
 * THE LOCK ROOT IS HOST-SHARED, NOT PER-LANE. A heavy command runs inside ONE lane's own clone, but the cap is
 * a HOST-WIDE resource across every lane of every pool (`web-everything`, `frontierui`, `plateau-app`) — so the
 * root lives at `<workspace>/.lanes/.admission/heavy`, a sibling of every `<pool>/lane-N` clone, derived via the
 * SAME `defaultPoolRoot` a lane's own `verify-lane.mjs` already uses to find its sibling leases.
 *
 * THE CAP IS A FIXED NUMBER, conservative by design (Bazel-style near-full-utilization is explicitly rejected
 * by #3456) — `DEFAULT_ADMISSION_CAP`, overridable through the host-wide heavyAdmission policy. A NAMED RESIDUAL
 * RISK (#3456, stated plainly per its own Done-when): a fixed cap alone REDUCES but does not FULLY ELIMINATE
 * #3383's finding-4 contention failure mode — a burst of requests can still all queue behind a saturated cap
 * for a while. v1 does not claim to solve that; it only bounds concurrency and makes the wait OBSERVABLE (the
 * `waiting` intent markers this module writes, which `tick-core.mjs` surfaces as `waiting-for-capacity` notes).
 *
 * A GENERAL-PURPOSE `run` CLI MODE — `node scripts/readiness/heavy-admission.mjs run [--container] -- <cmd…>`
 * wraps `acquire → run <cmd> → release` in one call ({@link runUnderAdmission}), so any caller can opt into
 * this SAME semaphore without hand-rolling the acquire/execute/release sequence itself.
 *
 * THE CAP WAS, UNTIL NOW, PURELY COOPERATIVE — a counting semaphore with NO resource boundary behind it: it
 * throttles how many heavy commands run at once, never how many CPU cores or how much memory any one of them
 * gets, so a single admitted command already misbehaving (the #3594 busy-spin incident that opened
 * `we:backlog/3621-real-os-level-resource-isolation-per-dispatched-lane-is-appl.md`) is fully unconstrained
 * once it starts. `run`'s `--container` flag (or `WE_HEAVY_ADMISSION_CONTAINER=1`) is the #3621 sequencing
 * note's heavy-command-pool container POC (tracked as a progress note on `we:backlog/3383-a-background-mechanical-dispatcher-replaces-the-interactive.md`,
 * not a separate formal item — see that item's own log for why): it swaps the command's execution from a bare
 * host `execSync` to `we:scripts/lib/container-exec.mjs#execContainerized`, running it inside a real Apple
 * `container` instance with an enforced `--cpus`/`--memory` ceiling instead. OPT-IN ONLY — every existing
 * caller, and `run` without the flag, is byte-identical to before this flag existed. See `container-exec.mjs`'s
 * own header for exactly what is proven to work this way — `check:standards` (mount-straight-in) and, as of
 * the `test:unit` slice, ALSO `test:unit` via the separate `--container-node-modules` opt-in below (Playwright
 * remains unproven).
 *
 * `--container-node-modules` (or `WE_HEAVY_ADMISSION_CONTAINER_NODE_MODULES=1`) is the `test:unit` slice's own
 * opt-in, layered ON TOP of `--container` (meaningless without it) — it additionally shadows the container's
 * `node_modules` with the LINUX-built tree `container-exec/build-test-unit-deps.mjs` seeds into a named volume
 * (`container-exec.mjs#DEFAULT_NODE_MODULES_VOLUME`), because `test:unit`'s own closure (vitest→esbuild/rollup)
 * carries native `darwin-arm64` bindings the plain `check:standards`-shaped mount cannot resolve. See
 * `container-exec.mjs`'s module header ("test:unit slice") for the full mechanism and measured evidence.
 *
 * EVERY HEAVY COMMAND GOES THROUGH THIS POOL (xaipsbs, 2026-09-21). Until then only `verify-lane.mjs` was
 * admitted; `npm run test:unit` / `check:standards` typed directly, and the scripts that shell them, ran
 * outside it. Now `package.json`'s `test:unit`, `test:coverage`, `check:standards` and the vitest step of
 * `verify` are `heavy-admission.mjs run -- <cmd>`, and the scripts that spawn vitest or check-standards
 * themselves route through {@link admittedArgv} / {@link admittedShellCommand}. Three rules keep the wrapper
 * safe to put everywhere:
 *   • it is a PASS-THROUGH under `CI=true`, `WE_HEAVY_ADMISSION=off`, or when the lane-pool root does not
 *     exist ({@link admissionBypassReason});
 *   • it is RE-ENTRANT: whatever it runs gets `WE_HEAVY_ADMISSION_HELD=1`, and a nested wrapper that sees it
 *     never asks for a second slot ({@link ADMISSION_HELD_ENV}); `verify-lane.mjs` sets it around its gate;
 *   • each `run` is its own owner (`<repo>#<pid>`), so two commands from one checkout take two slots.
 * Stale `waiting` markers (owner gone, older than {@link WAITING_TTL_MINUTES}) are reaped by the next
 * admission attempt; `reap` previews them and `reap --apply` removes them.
 *
 * A WAITER NEVER RUNS UNSLOTTED WHILE A HOLDER IS ALIVE by default. At the ceiling, admission DEFERS
 * (exit 75); a caller that cannot defer keeps waiting. `admission.onTimeout` (defer|run) is resolved through
 * heavyAdmission: standard → platform preferences → tool settings → env WE_HEAVY_ADMISSION_ON_TIMEOUT.
 * Explicit `run` retains the loud unslotted escape. Dead / lease-expired holders are still reclaimed first.
 * Cap, fastSlots, fastScale, priority and remote (hosts/enabled/mode/loadPerCoreThreshold/clientPath) use one host-wide resolver
 * (standard → platform preferences); remote has no env mapping. Their env and
 * checkout-local tool-settings overrides apply only to a PRIVATE pool — a LANE_POOL_ROOT that is not the host pool. DEFAULT_TIMEOUT_MS remains a legacy CLI fallback; WE_HEAVY_ADMISSION=off bypasses admission.
 *
 * Settings: heavyAdmission.remote.clientPath selects an external remote-exec.mjs outside all lane pools.
 * Remove the setting to revert to the bundled client; no environment mapping.
 *
 * REMOTE ROUTING CONTRACT — remote defaults to enabled when canonical platform preferences are valid.
 * Standard heavy-default placement sends FULL, coverage, soak, standards, selected and files with at least
 * 10 targets remote regardless of local load. Other commands retain threshold routing. Classification uses
 * a fixed file-count cap so caller overrides cannot shift the 10-target edge; unreadable commands use the threshold.
 * CODEX_SANDBOX_NETWORK_DISABLED=1 keeps every mode local, including under host overload (sandbox-network-off).
 * Missing or unreadable canonical preferences require local execution; invalid remote.enabled also disables remote.
 * Only { mode: 'remote', code: <integer 0..254> } exits with that code. Local admission may follow only
 * { mode: 'not-started', terminated: true } or { mode: 'cancelled', terminated: true }. After a timeout,
 * confirmed cancellation or fresh finished telemetry permits local admission. R989 also accepts a late
 * remote result within the cancel wait only when its run matches this dispatch's recorded run ID. Everything else, including
 * legacy { mode: 'fallback' }, throws, malformed results and unacknowledged timeouts, exits 124.
 *
 * THE LOAD-ADMISSION GATE (#4076, revised #4343) — a SECOND, DIFFERENT admission axis this module now also
 * hosts, gating NEW DISPATCHED SESSIONS (not heavy commands) by the host's ACTUAL capacity — CPU idle% and
 * memory pressure, with a much-higher-ratio `load1/cores` kept only as a runaway backstop (a bare load1 ratio
 * alone, #4343's finding, is inflated by our OWN fork-storm daemons independent of real host capacity). See the
 * "LOAD ADMISSION" section further down ({@link loadAdmissionDecision}, {@link readLatestLoad}, {@link
 * resolveLoadAdmission}, the `load-status` CLI mode) for the full reasoning — it is orthogonal to both this
 * module's own heavy-command semaphore above and `lane-concurrency.mjs`'s fixed lane-count ceiling, and
 * `tick-core.mjs#planTick` is its one consumer.
 *
 * ADMISSION BY PROJECTED QUEUE TIME + A FAST LANE (card xkyw1x4, epic #4075) — a THIRD axis, looking ahead rather
 * than at the present. The pure formulas live in `./heavy-queue-projection.mjs` (re-exported here); this module
 * adds the reads they need:
 *   • every slot release records its HOLD DURATION by kind ({@link recordHoldDuration}, `durations.jsonl` beside
 *     the slots), and {@link readStandardMinutes} turns the log into a rolling typical time per kind;
 *   • {@link resolveQueueBaseline} (CLI: `queue-status`) sums the queue backlog — remaining time on held slots,
 *     the standard time of every live waiter, and the expected demand of sessions dispatched in the last few
 *     minutes that have not reached the slots yet (read from their lane leases) — which `tick-core.mjs#planTick`
 *     and the fix / ci-heal daemons feed to `createQueueBudget` to admit or hold (`queue-cap`) new dispatches;
 *   • RED-MAIN REPAIR CLASS (main-fix-queue-priority, live 2026-10-10 19:08Z): a waiter whose lane purpose /
 *     session / holder (or WE_HEAVY_SESSION) matches `heavyAdmission.priority.repairPatterns` is class P0 on the
 *     delivery-priority scale. Its marker records the class; every waiter yields to a live P0 marker; P0 waiters
 *     rank FCFS among themselves in one queue across both lanes and may take any free slot, heavy or fast. A
 *     running holder is never preempted. `heavyAdmission.priority.mode` (enforce|off) and the patterns resolve
 *     standard → platform on the shared host pool. Tool/env overrides (WE_HEAVY_ADMISSION_PRIORITY /
 *     WE_HEAVY_ADMISSION_REPAIR_PATTERNS, a JSON array) apply only to private pools; ignored shared overrides
 *     are diagnosed. P0 / yield log lines name the mode's source. Patterns select exact built-in families or
 *     anchored literal repair identities (≤16 patterns, ≤200 chars each); an invalid list preserves the previous
 *     valid layer. Every match runs under a 50 ms vm timeout inside a 150 ms matching budget after validation;
 *   • THE FAST LANE: short kinds (selected / files / standards) rank first-come-first-served among themselves.
 *     The fastSlots setting adds capacity above cap (default 2 heavy + 1 fast); short jobs can also take heavy
 *     slots, but full suites cannot take fast slots. Fast capacity can scale with short-kind demand when a
 *     fresh resource snapshot permits it. Status and release scan every slot that scaling may hand out.
 */
import '../lib/tools-root-guard.mjs';
import { DEFAULT_REMOTE_HOSTS, validRemoteHosts, pickRemoteTarget } from './remote-target.mjs';
import { pinDeveloperDir } from '../lib/lane-git-hardening.mjs';
pinDeveloperDir();
import { constants, rmSync, existsSync, mkdirSync, mkdtempSync, rmdirSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync, unlinkSync, appendFileSync, renameSync } from 'node:fs';
import { lstat, mkdir, open, rename, unlink } from 'node:fs/promises';
import { execSync, execFile, spawn } from 'node:child_process';
import { hostname, homedir, userInfo, loadavg, cpus, constants as osConstants } from 'node:os';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { basename, dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { daemonEventsPath } from '../lib/daemon-events.mjs';
import { shadowAdmission, readSnapshot } from '../lib/resource-admission.mjs';
import { hostLoadAdmission } from '../lib/host-load.mjs';
import { DEFAULT_HOST_MAX_WAIT_MS, loadHostOverloadSettings } from '../lib/host-overload-settings.mjs';
import { LEGACY_SETTINGS_PATH, readDeclaredSettings } from '../lib/settings-files.mjs';
import { cutoverDecision, loadResourceGateSettings } from '../lib/resource-gate.mjs';
import { LEASE_FILENAME, isLeaseStale } from '../lib/lane-lease.mjs';
import { reserve, releaseLockDir, readLockEntry, heartbeatOwn, lockDirFor, prepareTombDir, ENTRYLESS_LOCK_DIR_GRACE_MS } from './file-locks.mjs';
import { probePidLiveness } from './pid-liveness.mjs';
import { defaultPoolRoot, guardedPoolRoot, workspaceFor } from '../lib/lane-pool-paths.mjs';
import { writeAllSync } from '../lib/write-all-sync.mjs';
import { isUnderTest } from '../lib/under-test.mjs';
import { execContainerized, containerCliAvailable, containerImageAvailable, resolveContainerImage, resolveNodeModulesVolume, nodeModulesVolumeAvailable } from '../lib/container-exec.mjs'; // #3621 sequencing note (tracked on #3383) — the heavy-command-pool container POC; see that module's own header for proven scope (check:standards + test:unit)
import { resolveHostRoot, readHostToday, extractSamplesByName, utcDayKey, readTailBytes } from '../operations/telemetry-summary-io.mjs'; // #4076 — REUSE the host-sampler's own root-resolution + tail-read + metric-extraction primitives (never reimplemented — see loadAdmissionDecision's section header below)
import { latestValue, median } from '../lib/telemetry-machine.mjs'; // #4076/#4343 — the SAME "latest sample wins" reducer + median telemetry-machine.mjs already uses/exports — never a second implementation
import { decideMemoryPressure, DEFAULT_WARN_MIN_FREE_PCT, DEFAULT_WARN_SWAP_GROWTH_MB } from '../lib/memory-warn-corroboration.mjs';
import {
  classifyCommandKind, refineKind, holderLabel, holdBreakdown, resolveFastRunTimeoutMs, normalizeKind, queueLaneOf, typicalMinutes, typicalDispatchMinutes, resolvePrepareAdmission, classifyDispatchKind, dispatchDemandMinutes,
  queueBacklog, laneProjection, slotOrderFor, DEFAULT_QUEUE_MAX_WAIT_MINUTES, QUEUE_MAX_WAIT_ENV,
  QUEUE_ADMISSION_SWITCH_ENV, DEFAULT_ARRIVAL_WINDOW_MINUTES,
} from './heavy-queue-projection.mjs'; // card xkyw1x4 — the pure projection + fast-lane rules
import { routeNeedsGit, testFilterArgs } from './needs-git-route.mjs';
import { capabilityBundleVerdict, capabilityRecord } from './remote-git-bundle.mjs'; // R501: test files that spawn git cannot run on Forge's .git-less snapshot
import { recordRemoteUsage } from '../lib/forge-share.mjs';
import { createMarkerReaper, markerContent, recordMarkerRun, watchMarkerExit, blockedSlots, heldTombstone, runVerdict } from './forge-slot-markers.mjs';
import { createRunFinisher } from './forge-run-finish.mjs';
import { classifyWaiterPriority, waiterPriorityClass, validRepairPatterns, DEFAULT_REPAIR_PATTERNS, ADMISSION_PRIORITY_MODES } from './heavy-repair-priority.mjs'; // red-main repair class — kept out of the projection (which the read-only `heavy-queue` op imports) because it needs `node:vm`
export * from './heavy-queue-projection.mjs';
export * from './heavy-repair-priority.mjs';

/** Conservative default — below measured host capacity, not near-full-utilization (#3456 explicit ruling).
 *  Overridable through the heavyAdmission policy cascade. */
export const DEFAULT_ADMISSION_CAP = 2;

/** How often a blocking waiter re-polls for a free slot. */
export const DEFAULT_POLL_MS = 2000;

/** HISTORICAL — no longer the point at which a blocking waiter gives up (xhlriy2, #3383: that was the exact
 *  bug — a waiter fails open and runs UNSLOTTED after this elapses even while a slot holder is still alive,
 *  which under real load let waiters time out and run together, breaking the cap). Still read via
 *  {@link resolveTimeoutMs} (the CLI's legacy `--timeout-ms` fallback), but {@link acquireSlotBlocking} itself
 *  now applies its timeout policy at {@link DEFAULT_ADMISSION_CEILING_MS}. Overridable via `WE_HEAVY_ADMISSION_TIMEOUT_MS`
 *  (mirroring {@link resolveCap}). */
export const DEFAULT_TIMEOUT_MS = 20 * 60_000;

/** The ceiling defers a capable caller by default; other callers keep waiting. Only explicit onTimeout=run
 *  permits an unslotted run. Overridable via WE_HEAVY_ADMISSION_CEILING_MS ({@link resolveCeilingMs}). */
export const DEFAULT_ADMISSION_CEILING_MS = 120 * 60_000;

/** How often, while blocked, {@link acquireSlotBlocking} logs a "still waiting" line (xhlriy2) — observability
 *  for an operator/tick watching a long queue, distinct from the much-longer give-up ceiling above. */
export const STILL_WAITING_LOG_MS = 5 * 60_000;

/** The lease a HELD SLOT gets — deliberately longer than `file-locks.mjs`'s general-purpose
 *  `DEFAULT_LEASE_MINUTES` (15). A slot is held across one synchronous, event-loop-blocking `execSync` with no
 *  chance to heartbeat mid-hold (see the module header), so the lease itself must outlast any realistic gate
 *  run rather than relying on a refresh that cannot happen. A genuinely dead holder is still reclaimed promptly
 *  via the PID-liveness fast path in {@link tryAcquireSlot}, not by waiting out this TTL. */
export const ADMISSION_LEASE_MINUTES = 60;

/** How old a `waiting` marker must be before the reap may remove it (xaipsbs). A live waiter clears its own
 *  marker in `acquireSlotBlocking`'s `finally`, and the default wait gives up after 20 minutes, so a marker
 *  past 30 minutes whose owner is also provably gone is debris from a killed process, never a real waiter.
 *  Age alone is never enough: the owner must be gone too (see {@link classifyWaiter}). */
export const WAITING_TTL_MINUTES = 30;

/** RE-ENTRANCY (xaipsbs). Set to `1` in the environment of every command this module runs while it holds a
 *  slot (the `run` wrapper, and `verify-lane.mjs` around its gate). A nested wrapper that sees it is a plain
 *  pass-through: `verify-lane` → `npm run test:unit` → `heavy-admission.mjs run -- vitest run` must not ask
 *  for a SECOND slot for the same work, and with cap 1 it would wait on itself until the timeout. It is also
 *  set when the outer run proceeded unslotted after a timeout, so the inner run does not queue a second time. */
export const ADMISSION_HELD_ENV = 'WE_HEAVY_ADMISSION_HELD';

/** The off switch: `WE_HEAVY_ADMISSION=off` (or `0`/`false`) makes the wrapper a pass-through. */
export const ADMISSION_SWITCH_ENV = 'WE_HEAVY_ADMISSION';

/** Absolute path of this CLI, for callers that route a synchronous child command through `run`. */
export const HEAVY_ADMISSION_CLI = fileURLToPath(import.meta.url);

const SUBDIR = join('.admission', 'heavy');
const MODULE_CHECKOUT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const WAITING_SUBDIR = 'waiting';
const REAP_LOG = 'reaped.jsonl';

export const ADMISSION_DEFERRED_EXIT = 75; // EX_TEMPFAIL: re-queue; the command did not run.
export const ADMISSION_POLICY_STANDARD = Object.freeze({
  cap: DEFAULT_ADMISSION_CAP, fastSlots: 1, onTimeout: 'defer',
  // heavy-run-wait — how long `run` keeps re-trying admission (load gate + slot queue) before exiting 75. 0 = today's
  // behavior (defer at once on host load). Per caller: it only bounds this caller's own wait, never shared capacity.
  runWaitMs: 0,
  wholeSuite: 'allow',
  fastScale: Object.freeze({ maxSlots: null, minShortWaiters: 3, minShortShare: 0.6, minCpuIdlePct: 30, maxMemPressureLevel: 1 }),
  warnMinFreePct: DEFAULT_WARN_MIN_FREE_PCT, warnSwapGrowthMb: DEFAULT_WARN_SWAP_GROWTH_MB,
  // main-fix-queue-priority — a red-main repair waiter (P0) is admitted to the next free slot ahead of all others.
  priority: Object.freeze({ mode: 'enforce', repairPatterns: DEFAULT_REPAIR_PATTERNS }),
  // transport (R593): 'rsync' (default, rollback value) | 'git-bundle' (ship a verified git bundle; needs a runner advertising gitBundle:1).
  remote: Object.freeze({ hosts: DEFAULT_REMOTE_HOSTS, enabled: true, mode: 'heavy-default', loadPerCoreThreshold: 3, clientPath: null, transport: 'rsync', manifest: 'legacy',
    // R559: bundle mode needs the Forge mirror's public main fetched within this many minutes (else it falls back to rsync).
    bundle: Object.freeze({ mainMaxAgeMin: 10 }),
    maxConcurrent: 8, slotUnitsByKind: Object.freeze({ FULL: 'auto', soak: 'auto', standards: 'auto' }),
    elasticSlots: Object.freeze({ enabled: true }), autoSlotUnits: 3, backoffMs: 120000, backoffFailures: 3, maxLoadPerCore: 0.8, minFreeRamPct: 15,
    // R475: raise a health event (coroner trigger) when >= stuckMinSlots dead-owner unconfirmed slots are older than stuckAgeMs,
    // or when a slot is kept because the Forge probe was unknown; at most one event per kind per stuckSignalEveryMs.
    stuckMinSlots: 2, stuckAgeMs: 600000, stuckSignalEveryMs: 600000,
    // forge-busy-wait: a Forge `forge-busy` rejection waits (backoff between tries, no local slot held) up to busyWaitMs
    // before falling back to the Mac. 0 = old behaviour. A busy Forge is not a health failure, so it never arms the backoff window.
    busyWaitMs: 600000, busyBackoffMs: 45000 }),
});

/** Upper bound on a `run --wait-ms` budget (24h): a typo must not turn into an unbounded wait. */
export const MAX_RUN_WAIT_MS = 24 * 60 * 60_000;
/** A valid `run` wait budget: a whole number of ms in [0, {@link MAX_RUN_WAIT_MS}]. */
export function isValidRunWaitMs(v) { return Number.isInteger(v) && v >= 0 && v <= MAX_RUN_WAIT_MS; }
/** While a `run` waits on its budget, how often it logs one progress line to stderr. */
export const RUN_WAIT_PROGRESS_MS = 60_000;
/** While a `run` waits on host load, the base re-check interval; each sleep adds up to the same again as jitter. */
export const RUN_WAIT_HOST_POLL_MS = 5_000;

/** Upper bound on any slot count: a typo like `cap: 1e9` would otherwise make every scan walk a billion lock entries. */
const ADMISSION_MAX_SLOTS = 256;
const isDefaultRemoteHosts = hosts => hosts.length === 1
  && hosts[0].alias === DEFAULT_REMOTE_HOSTS[0].alias && hosts[0].root === DEFAULT_REMOTE_HOSTS[0].root;
const admissionInt = (min) => (v) => Number.isInteger(v) && v >= min && v <= ADMISSION_MAX_SLOTS;
const ADMISSION_VALID = {
  cap: admissionInt(1), fastSlots: admissionInt(0), onTimeout: (v) => v === 'defer' || v === 'run',
  runWaitMs: (v) => isValidRunWaitMs(v),
  wholeSuite: (v) => v === 'refuse' || v === 'allow',
  'fastScale.maxSlots': (v) => v === null || admissionInt(0)(v),
  'fastScale.minShortWaiters': admissionInt(1),
  'fastScale.minShortShare': (v) => Number.isFinite(v) && v >= 0 && v <= 1,
  'fastScale.minCpuIdlePct': (v) => Number.isFinite(v) && v >= 0 && v <= 100,
  'fastScale.maxMemPressureLevel': (v) => admissionInt(1)(v) && v <= 4,
  warnMinFreePct: (v) => Number.isFinite(v) && v >= 0 && v <= 100,
  warnSwapGrowthMb: (v) => Number.isFinite(v) && v >= 0,
  'priority.mode': (v) => ADMISSION_PRIORITY_MODES.includes(v),
  'priority.repairPatterns': validRepairPatterns,
  'remote.hosts': validRemoteHosts,
  'remote.clientPath': (v) => v === null || typeof v === 'string',
  'remote.manifest': (v) => v === 'tracked' || v === 'legacy',
  'remote.transport': (v) => v === 'rsync' || v === 'git-bundle',
  'remote.bundle.mainMaxAgeMin': (v) => Number.isFinite(v) && v > 0 && v <= 1440,
  'remote.enabled': (v) => typeof v === 'boolean',
  'remote.mode': (v) => v === 'above-threshold' || v === 'always' || v === 'heavy-default',
  'remote.loadPerCoreThreshold': (v) => Number.isFinite(v) && v > 0,
  'remote.maxConcurrent': admissionInt(1),
  'remote.elasticSlots.enabled': (v) => typeof v === 'boolean',
  'remote.autoSlotUnits': admissionInt(1),
  'remote.slotUnitsByKind': (v) => admissionObject(v) && Object.keys(v).length <= ADMISSION_MAX_SLOTS
    && Object.entries(v).every(([key, n]) =>  /^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(key) && (n === 'auto' || admissionInt(1)(n))),
  'remote.backoffMs': isValidRunWaitMs,
  'remote.backoffFailures': (v) => Number.isSafeInteger(v) && v >= 1,
  'remote.maxLoadPerCore': (v) => Number.isFinite(v) && v > 0,
  'remote.minFreeRamPct': (v) => Number.isFinite(v) && v >= 0 && v <= 100,
  'remote.stuckMinSlots': admissionInt(1),
  'remote.stuckAgeMs': isValidRunWaitMs,
  'remote.stuckSignalEveryMs': isValidRunWaitMs,
  'remote.busyWaitMs': isValidRunWaitMs,
  'remote.busyBackoffMs': (v) => isValidRunWaitMs(v) && v >= 1000,
};
const ADMISSION_ENV = {
  cap: 'WE_HEAVY_ADMISSION_CAP', fastSlots: 'WE_HEAVY_ADMISSION_FAST_SLOTS', onTimeout: 'WE_HEAVY_ADMISSION_ON_TIMEOUT',
  runWaitMs: 'WE_HEAVY_ADMISSION_RUN_WAIT_MS',
  wholeSuite: 'WE_HEAVY_ADMISSION_WHOLE_SUITE',
  warnMinFreePct: 'WE_LOAD_ADMISSION_WARN_MIN_FREE_PCT', warnSwapGrowthMb: 'WE_LOAD_ADMISSION_WARN_SWAP_GROWTH_MB',
  'priority.mode': 'WE_HEAVY_ADMISSION_PRIORITY', 'priority.repairPatterns': 'WE_HEAVY_ADMISSION_REPAIR_PATTERNS',
};
/** Leaves that shape this caller's execution policy; warn thresholds may only tighten shared settings. */
const PER_CALLER_LEAVES = new Set(['onTimeout', 'runWaitMs', 'wholeSuite', 'warnMinFreePct', 'warnSwapGrowthMb']);
const tightensWarn = (leaf, value, setting) => leaf === 'warnMinFreePct' ? value >= setting
  : leaf === 'warnSwapGrowthMb' ? value <= setting : true;
/** Env text → a leaf value: a JSON array (or one bare pattern) for the repair patterns, lower-case for words. */
function parseAdmissionEnv(leaf, raw) {
  const s = String(raw).trim();
  if (leaf === 'priority.repairPatterns') { if (!s.startsWith('[')) return s ? [s] : NaN; try { return JSON.parse(s); } catch { return NaN; } }
  if (leaf === 'onTimeout' || leaf === 'priority.mode' || leaf === 'wholeSuite') return s.toLowerCase();
  return s === '' ? NaN : Number(s);
}
const admissionObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const admissionLeaf = (block, path) => path.split('.').reduce((v, key) => admissionObject(v) && Object.hasOwn(v, key) ? v[key] : undefined, block);
const ADMISSION_MODULE_ROOT = (() => { try { return fileURLToPath(new URL('../../', import.meta.url)); } catch { return process.cwd(); } })();
/** Canonical form of a path that may not exist yet: real-path (native, so case-insensitive volumes report their true case)
 *  the longest existing ancestor, then re-append the rest — `/var/x` and `/private/var/x` agree either way. */
export function canonicalPath(p) {
  let head = resolve(p); const rest = [];
  for (;;) {
    try { return join(realpathSync.native(head), ...rest); } catch { /* walk up */ }
    const parent = dirname(head);
    if (parent === head) return resolve(p);
    rest.unshift(basename(head)); head = parent;
  }
}
/** The real user's home, independent of a caller's `$HOME` (a sandboxed or launchd caller may carry another one). */
const realHomeDir = () => { try { return userInfo().homedir || homedir(); } catch { return homedir(); } };
const oneLine = (v) => String(v).replace(/[^\x20-\x7e]/g, '?').slice(0, 80);
const clientPathForLog = (path) => {
  // Never invoke hooks on untrusted settings objects just to report an ignored/invalid path.
  if ((path !== null && typeof path === 'object') || typeof path === 'function' || typeof path === 'symbol') return '<unprintable>';
  return String(path).replace(/[^\x20-\x7e]/g, '?').slice(0, 1024);
};

/**
 * A pool is PRIVATE only when `LANE_POOL_ROOT` points somewhere other than the host-shared pool the checkout
 * would use with no override (`<workspace>/.lanes`). Setting the variable to the host pool's own path (any
 * spelling: trailing slash, `.`/`..`, symlink) names the SHARED pool, so it earns no per-process capacity.
 */
export function privateAdmissionPool(env, checkoutRoot) {
  const raw = env?.LANE_POOL_ROOT;
  if (typeof raw !== 'string' || raw.trim() === '') return false;
  const named = canonicalPath(defaultPoolRoot(ADMISSION_MODULE_ROOT, env));
  // Every host pool this process could mean: the caller's checkout, this module's checkout (a pinned snapshot
  // outside the workspace has none of its own), the real user's `~/workspace/.lanes`, and the cwd's workspace.
  const hostPools = [checkoutRoot, ADMISSION_MODULE_ROOT, process.cwd()]
    .filter((root) => typeof root === 'string' && root !== '')
    .map((root) => canonicalPath(join(workspaceFor(root), '.lanes')));
  // The real user's pool is already a pool path: running it through workspaceFor would treat `~/workspace` as a
  // checkout and resolve to `~/.lanes` — wrong on any host whose checkouts do not live under a `.lanes` path.
  hostPools.push(canonicalPath(join(realHomeDir(), 'workspace', '.lanes')));
  return !hostPools.includes(named);
}

/**
 * PURE: valid leaves override standard → platform → tool → env. Capacity and priority (everything but onTimeout) of
 * the shared host pool come from standard → platform only: process env and checkout-local tool settings would
 * give two callers of one pool different caps or queue ordering. A private pool (see {@link privateAdmissionPool})
 * keeps both local override layers, except remote.clientPath and remote.manifest are always platform-only.
 */
export function resolveAdmissionPolicy({ platform, tool, env = {}, checkoutRoot } = {}) {
  const isPrivate = privateAdmissionPool(env, checkoutRoot);
  const settings = { ...ADMISSION_POLICY_STANDARD, fastScale: { ...ADMISSION_POLICY_STANDARD.fastScale },
    remote: { ...ADMISSION_POLICY_STANDARD.remote, elasticSlots: { ...ADMISSION_POLICY_STANDARD.remote.elasticSlots }, bundle: { ...ADMISSION_POLICY_STANDARD.remote.bundle } },
    priority: { ...ADMISSION_POLICY_STANDARD.priority, repairPatterns: [...ADMISSION_POLICY_STANDARD.priority.repairPatterns] } };
  const sources = {}; const invalid = []; const ignored = [];
  let invalidPlatformManifest = false;
  let invalidRemoteHostsSource;
  let invalidRemoteEnabledSource;
  for (const [leaf, valid] of Object.entries(ADMISSION_VALID)) {
    let value = admissionLeaf(settings, leaf);
    sources[leaf] = 'standard';
    for (const [layer, block] of [['platform', platform], ['tool', tool]]) {
      let v;
      try { v = admissionLeaf(block, leaf); }
      catch (error) {
        if (leaf !== 'remote.hosts' && leaf !== 'remote.clientPath' && leaf !== 'remote.manifest' && !leaf.startsWith('remote.slotUnits') && !leaf.startsWith('remote.elasticSlots') && leaf !== 'remote.autoSlotUnits') throw error;
        v = Symbol('unreadable admission setting'); // invalid even in the trusted platform layer
      }
      if (v === undefined) continue;
      if (layer === 'tool' && leaf === 'remote.manifest') {
        ignored.push(`tool.${leaf}=${oneLine(JSON.stringify(v))} (only platform preferences may select manifest validation)`);
        continue;
      }
      if (layer === 'tool' && leaf === 'remote.clientPath') {
        ignored.push(`tool.${leaf}=${clientPathForLog(v)} (only platform preferences may select executable client code)`);
        continue;
      }
      if (layer === 'tool' && !PER_CALLER_LEAVES.has(leaf) && !isPrivate) {
        ignored.push(`tool.${leaf}=${oneLine(JSON.stringify(v))} (checkout-local settings would diverge from the shared host pool; set heavyAdmission.${leaf} in platform-preferences)`);
        continue;
      }
      if (layer === 'tool' && valid(v) && !tightensWarn(leaf, v, value)) {
        ignored.push(`tool.${leaf}=${v} (may only tighten shared setting ${value})`);
        continue;
      }
      if (valid(v)) { value = v; sources[leaf] = layer; }
      else {
        invalid.push(`${layer}.${leaf}=${leaf === 'remote.clientPath' ? clientPathForLog(v) : oneLine(JSON.stringify(v))}`);
        if (layer === 'platform' && leaf === 'remote.manifest') invalidPlatformManifest = true;
        if (leaf === 'remote.hosts') { value = []; sources[leaf] = layer; invalidRemoteHostsSource = layer; }
        if (leaf === 'remote.enabled') invalidRemoteEnabledSource = layer;
        if (leaf === 'remote.slotUnitsByKind') { value = {}; sources[leaf] = layer; }
        if (leaf === 'remote.elasticSlots.enabled') { value = false; sources[leaf] = layer; }
        if (leaf === 'remote.autoSlotUnits') { value = 1; sources[leaf] = layer; }
      }
    }
    const name = ADMISSION_ENV[leaf];
    const raw = name ? env[name] : undefined;
    if (raw !== undefined) {
      if (!PER_CALLER_LEAVES.has(leaf) && !isPrivate) {
        ignored.push(`env ${name}=${oneLine(raw)} (a per-process value would diverge from the shared host pool; set heavyAdmission.${leaf} in platform-preferences)`);
      } else {
        const v = parseAdmissionEnv(leaf, raw);
        if (valid(v)) { value = v; sources[leaf] = `env ${name}`; }
        else invalid.push(`env ${name}=${oneLine(JSON.stringify(raw))}`);
      }
    }
    const keys = leaf.split('.');
    const target = keys.slice(0, -1).reduce((v, key) => v[key], settings);
    target[keys.at(-1)] = value;
  }
  // Invalid enablement is a local-only veto, even if a later private layer enables remote.
  if (invalidRemoteEnabledSource) {
    settings.remote.enabled = false;
    sources['remote.enabled'] = `${invalidRemoteEnabledSource} (invalid remote.enabled; local execution required)`;
  }
  if (invalidPlatformManifest) {
    settings.remote.enabled = false;
    sources['remote.enabled'] = 'platform (invalid remote.manifest; local execution required)';
  }
  if (invalidRemoteHostsSource) {
    settings.remote.enabled = false;
    sources['remote.enabled'] = `${invalidRemoteHostsSource} (invalid remote.hosts; local execution required)`;
  }
  return { settings, sources, invalid, ignored, ...(invalidPlatformManifest ? { manifestFailClosed: true } : {}),
    ...(invalidRemoteEnabledSource ? { remoteEnabledFailClosed: true } : {}) };
}

const admissionPolicyCache = new Map();
const platformLastGood = new Map(); // path → last successfully parsed heavyAdmission block (survives a torn write)
// The host platform bag grew past 256 KiB on 2026-11-19 and every fresh process then read the standard layer
// (remote.enabled=false); the bound is a sanity limit, not a policy limit.
const PLATFORM_FILE_MAX_BYTES = 4 * 1024 * 1024;
function readPlatformPreferences(path) {
  if (!path) throw new Error('canonical host preferences path unavailable');
  if (statSync(path).size > PLATFORM_FILE_MAX_BYTES) throw new Error(`file larger than ${PLATFORM_FILE_MAX_BYTES} bytes`);
  return JSON.parse(readFileSync(path, 'utf8'));
}
/**
 * IO: the shared platform/tool settings, cached for ten seconds per path and environment. Never throws.
 * On the shared host pool the platform file is the ONE capacity and priority source; every caller reads the SAME file:
 * the real user's `~/.claude/platform-preferences.json`, never a path derived from the caller's `$HOME`, and
 * `WE_PLATFORM_PREFERENCES` is honoured only for a private pool (or under test), and cannot select executable
 * remote client code or manifest validation. `home` injects the canonical host file's directory for tests.
 * remote.manifest always comes from an existing, valid canonical file; every failed read requires local
 * execution. A valid canonical object that omits the key selects the standard manifest default.
 * Other settings keep their last good values after a failed read. Failures are not cached, so a torn write
 * is retried by the next caller instead of pinning the standard.
 */
export function loadAdmissionPolicy({ env = process.env, repoRoot, checkoutRoot, home } = {}) {
  let platform; let tool; let path; let hostPath; let envSelected = false; const errors = []; const ignored = []; let readFailed = false;
  let platformFile; let platformReadError;
  let canonicalManifestReadFailed = false;
  try { repoRoot ??= fileURLToPath(new URL('../../', import.meta.url)); }
  catch (e) { errors.push(`tool: ${String(e?.message ?? e).split('\n')[0]}`); }
  checkoutRoot ??= repoRoot;
  const overrideOk = privateAdmissionPool(env, checkoutRoot) || isUnderTest(env) || isUnderTest(process.env);
  try {
    envSelected = Boolean(overrideOk && env.WE_PLATFORM_PREFERENCES);
    hostPath = join(home ?? realHomeDir(), '.claude', 'platform-preferences.json');
    path = envSelected ? env.WE_PLATFORM_PREFERENCES : hostPath;
  }
  catch (e) { errors.push(`platform: ${String(e?.message ?? e).split('\n')[0]}`); }
  const key = JSON.stringify([path, hostPath, envSelected, repoRoot, checkoutRoot, env.LANE_POOL_ROOT, ...Object.values(ADMISSION_ENV).map((name) => env[name])]);
  const nowMs = Date.now();
  const cached = admissionPolicyCache.get(key);
  if (cached && nowMs < cached.expiresAt) return cached.policy;
  if (path) try {
    platformFile = readPlatformPreferences(path);
    if (admissionObject(platformFile) && Object.hasOwn(platformFile, 'heavyAdmission')) platform = platformFile.heavyAdmission;
    platformLastGood.set(path, platform);
  } catch (e) {
    platformReadError = e;
    if (e?.code !== 'ENOENT') {
      readFailed = true;
      errors.push(`platform: ${String(e?.message ?? e).split('\n')[0]}`);
      if (platformLastGood.has(path)) platform = platformLastGood.get(path);
    } else platformLastGood.delete(path);
  }
  // Strip after last-good fallback, without changing the block cached for host-file readers.
  if (envSelected && platform?.remote?.clientPath !== undefined) {
    const { clientPath, ...remote } = platform.remote;
    platform = { ...platform, remote };
    ignored.push(`platform.remote.clientPath=${clientPathForLog(clientPath)} (ignored: preferences selected via WE_PLATFORM_PREFERENCES; only the host preferences file may select executable client code)`);
  }
  {
    // Resolve manifest evidence once for every caller. Last-good settings may not supply this decision.
    const { manifest, ...remote } = platform?.remote ?? {};
    if (envSelected && manifest !== undefined) ignored.push(`platform.remote.manifest=${oneLine(JSON.stringify(manifest))} (ignored: redirected preferences; only the canonical host preferences file may select manifest validation)`);
    let hostManifest;
    try {
      if (!envSelected && platformReadError) throw platformReadError;
      const host = envSelected ? readPlatformPreferences(hostPath) : platformFile;
      if (!admissionObject(host) || (Object.hasOwn(host, 'heavyAdmission') && !admissionObject(host.heavyAdmission))
        || (host.heavyAdmission && Object.hasOwn(host.heavyAdmission, 'remote') && !admissionObject(host.heavyAdmission.remote)))
        throw new Error('invalid canonical preferences object');
      hostManifest = host.heavyAdmission?.remote?.manifest;
    } catch (e) {
      readFailed = true;
      canonicalManifestReadFailed = true;
      errors.push(`canonical platform manifest: ${String(e?.message ?? e).split('\n')[0]}`);
    }
    platform = { ...platform, remote: { ...remote, ...(hostManifest !== undefined ? { manifest: hostManifest } : {}) } };
  }
  if (repoRoot) try {
    const settingsDir = join(repoRoot, 'scripts', 'settings');
    const declared = readDeclaredSettings({ dir: settingsDir, legacyPath: join(dirname(settingsDir), basename(LEGACY_SETTINGS_PATH)) });
    if (Object.hasOwn(declared.settings, 'heavyAdmission')) tool = declared.settings.heavyAdmission;
  } catch (e) { errors.push(`tool: ${String(e?.message ?? e).split('\n')[0]}`); }
  const policy = resolveAdmissionPolicy({ platform, tool, env, checkoutRoot });
  if (canonicalManifestReadFailed) {
    policy.manifestFailClosed = true;
    policy.settings.remote.enabled = false;
    policy.sources['remote.enabled'] = 'platform (canonical remote.manifest unavailable; local execution required)';
  }
  policy.ignored.push(...ignored);
  policy.invalid.push(...errors);
  for (const [k, entry] of admissionPolicyCache) if (nowMs >= entry.expiresAt) admissionPolicyCache.delete(k);
  if (!readFailed) admissionPolicyCache.set(key, { policy, expiresAt: nowMs + 10_000 });
  return policy;
}

export function formatAdmissionPolicy({ settings, sources, ignored = [], invalid = [] }) {
  // Keep bounded path diagnostics within the log budget; explicit warn settings retain their provenance.
  const warnLeaves = ['warnMinFreePct', 'warnSwapGrowthMb'].filter(leaf =>
    settings[leaf] !== ADMISSION_POLICY_STANDARD[leaf] || (sources[leaf] ?? 'standard') !== 'standard');
  const values = ['cap', 'fastSlots', 'onTimeout', 'wholeSuite', 'fastScale.maxSlots', ...warnLeaves, 'priority.mode',
    ...Object.keys(ADMISSION_POLICY_STANDARD.remote)
      .filter(key => (key !== 'clientPath' || settings.remote?.clientPath != null)
        && (key !== 'hosts' || (sources['remote.hosts'] ?? 'standard') !== 'standard' || !isDefaultRemoteHosts(settings.remote?.hosts ?? DEFAULT_REMOTE_HOSTS)))
      .map(key => key === 'elasticSlots' ? 'remote.elasticSlots.enabled' : key === 'bundle' ? 'remote.bundle.mainMaxAgeMin' : `remote.${key}`)]
    // The policy line shows at most 960 path characters so the whole line stays under 2,000.
    .map((leaf) => `${leaf}=${leaf === 'remote.clientPath' ? clientPathForLog(admissionLeaf(settings, leaf)).slice(0, 960) : (admissionObject(admissionLeaf(settings, leaf)) || Array.isArray(admissionLeaf(settings, leaf))) ? JSON.stringify(admissionLeaf(settings, leaf)) : admissionLeaf(settings, leaf)} (${sources[leaf] ?? 'standard'})`);
  return `heavy-admission policy · ${values.join(', ')}${ignored.length ? ` · ignored: ${ignored.join('; ')}` : ''}${invalid.length ? ` · invalid: ${invalid.join('; ')}` : ''}`;
}

/** All memory gates consume these same admission-policy leaves (not a second settings cascade). */
export function loadMemoryPressureSettings(options = {}) {
  const { settings } = loadAdmissionPolicy(options);
  return { warnMinFreePct: settings.warnMinFreePct, warnSwapGrowthMb: settings.warnSwapGrowthMb };
}

/** Vitest's boolean `--coverage.*` leaves accept only true/false as a separate value. */
const COVERAGE_BOOLEAN_LEAVES = new Set(['enabled', 'clean', 'cleanOnRerun', 'all', 'skipFull', 'reportOnFailure', 'allowExternal',
  'excludeAfterRemap', 'ignoreEmptyLines', 'experimentalAstAwareRemapping', 'autoUpdate', 'perFile', '100']);
/**
 * Decode shell wrappers BEFORE removing coverage options and their values. Work on words so closing quotes, escaped
 * characters and spaces in values cannot change option boundaries. Re-quote retained words for the shared classifier
 * and filter analysis; `test:coverage` is read as `test:unit`. Unreadable input stays unreadable and fails closed.
 */
function stripCoverageOptions(command) {
  const segments = shellSegments(command);
  if (!segments) return String(command);
  return segments.map(raw => {
    // npm's first `--` forwards options to Vitest; only Vitest's own `--` ends option parsing.
    const words = forwardedNpmAsVitestRun(raw.map(word => word === 'test:coverage' ? 'test:unit' : word));
    const kept = [];
    for (let i = 0; i < words.length; i++) {
      const word = words[i];
      if (word === '--') { kept.push(...words.slice(i)); break; }
      const option = /^--coverage((?:\.[\w-]+)*)(=.*)?$/.exec(word);
      if (!option) { kept.push(word); continue; }
      if (option[2] !== undefined) continue;
      const boolean = !option[1] || COVERAGE_BOOLEAN_LEAVES.has(option[1].split('.').pop());
      const next = words[i + 1];
      if (next !== undefined && (boolean ? /^(?:true|false)$/.test(next) : !next.startsWith('-'))) i++;
    }
    return kept.map(shellQuoteWord).join(' ');
  }).join(' ; ');
}

// Boolean Vitest flags consume a following true/false, but leave a directory or substring filter as a filter.
const BOOLEAN_FILTER_FLAGS = new Set(['--run', '--passWithNoTests', '--silent', '-u', '--update', '--no-color', '--color', '--globals',
  '--allowOnly', '--no-file-parallelism', '--no-isolate', '--no-cache', '--hideSkippedTests', '--dangerouslyIgnoreUnhandledErrors',
  '--no-watch', '--ui', '--no-coverage', '--']);
// A word that selects (nearly) every test, or that a shell expands to something unknown: never a targeted filter.
const MATCH_ALL_FILTER = /^(?:\.{1,2}\/?|\/|\*{1,2})$|[$`]/;
/**
 * Whether EVERY `vitest run` segment of `command` carries a positional filter of any shape: a file, a directory
 * (`scripts/readiness/`) or a name substring (`heavy-admission`). Vitest runs each as a targeted run, so the whole-suite
 * guard must not read a missing `.ts`/`.mjs` suffix as "no filter". A flag's value (`--config x`, `--reporter verbose`,
 * `-t name`) and a shell redirection are never filters. False when there is no `vitest run` segment: a bare
 * `npm run test:unit` has none and stays a whole suite (a command this cannot read fails toward refusing).
 */
function vitestRunNamesFilter(command) {
  const analysis = vitestRunAnalysis(command);
  // A chain exempts nothing while any segment is itself a whole suite; an unreadable command fails toward refusing.
  if (!analysis || analysis.wholeSuiteSegment || !analysis.runs.length) return false;
  return analysis.runs.every((run) => run.filter);
}

/**
 * Whether `command` has at least one `vitest run` segment WITHOUT a positional filter, read with the same quote-aware
 * words as {@link vitestRunNamesFilter}. The shared kind classifier splits on whitespace, so a quoted option value that
 * holds a space (`--outputFile 'a b.ts'`) can read there as a test file and call a whole suite `files`; this is the
 * independent check. An unreadable command (unbalanced quote) counts as filterless: it fails toward refusing.
 */
function vitestRunHasFilterlessSegment(command, { unreadable = true } = {}) {
  const analysis = vitestRunAnalysis(command);
  return analysis ? analysis.wholeSuiteSegment || analysis.runs.some((run) => !run.filter) : unreadable;
}

const SHELL_NAME = /(?:^|\/)(?:sh|bash|zsh|dash|ksh)$/;
const SHELL_COMMAND_FLAG = /^-[a-zA-Z]*c$/;
const MAX_SHELL_NESTING = 4;
/**
 * Split a shell command line into pipeline segments of WORDS, keeping argument boundaries: single and double quotes,
 * `$'…'`, backslash escapes, `$(…)` and backtick spans stay inside one word, and only an unquoted newline, `;`, `|`,
 * `&&`, `||` or a lone `&` (not a `>&` / `&>` redirection) ends a segment. `sh -c '<script>'` is read through, so a
 * script's own quoting is parsed in its own right. `null` when a quote or substitution is unbalanced or the nesting is
 * too deep: the caller must not guess where its words end. Unquoted redirection operators and their operands are
 * removed here, before coverage normalization re-quotes words and loses the distinction between syntax and arguments.
 */
function shellSegments(command, depth = 0) {
  if (depth > MAX_SHELL_NESTING) return null;
  const s = String(command ?? '');
  const segments = [[]];
  let word = null;
  let plainWord = true, redirectOperand = false, incompleteRedirect = false;
  const endWord = () => {
    if (word !== null) {
      if (redirectOperand) redirectOperand = false;
      else segments.at(-1).push(word);
      word = null;
    }
    plainWord = true;
  };
  const endSegment = () => {
    endWord();
    if (redirectOperand) incompleteRedirect = true;
    if (segments.at(-1).length) segments.push([]);
  };
  const closing = (from, close) => { const end = s.indexOf(close, from); return end < 0 ? null : end; };
  // End index of the `$(…)`, `${…}` or backtick span that starts at `at` (quotes, escapes and nested spans inside it are
  // skipped); `undefined` when no span starts there, `null` when it is unbalanced.
  function spanEnd(at) {
    const first = s[at];
    if (first === '`') {
      for (let j = at + 1; j < s.length; j++) { if (s[j] === '\\') j++; else if (s[j] === '`') return j; }
      return null;
    }
    if (first !== '$' || (s[at + 1] !== '(' && s[at + 1] !== '{')) return undefined;
    const open = s[at + 1], close = open === '(' ? ')' : '}';
    let level = 0;
    for (let j = at + 1; j < s.length; j++) {
      const d = s[j];
      if (d === '\\') j++;
      else if (d === "'") { const end = closing(j + 1, "'"); if (end === null) return null; j = end; }
      else if (d === '"') {
        for (j++; j < s.length && s[j] !== '"'; j++) {
          if (s[j] === '\\') { j++; continue; }
          const end = spanEnd(j);
          if (end === null) return null;
          if (end !== undefined) j = end;
        }
        if (j >= s.length) return null;
      } else if (d === '`' || d === '$') {
        const end = spanEnd(j);
        if (end === null) return null;
        if (end !== undefined) j = end;
      } else if (d === open) level++;
      else if (d === close && --level === 0) return j;
    }
    return null;
  }
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "'") {
      plainWord = false;
      const end = closing(i + 1, "'");
      if (end === null) return null;
      word = (word ?? '') + s.slice(i + 1, end); i = end;
    } else if (c === '"') {
      plainWord = false;
      let out = '', j = i + 1;
      for (; j < s.length && s[j] !== '"'; j++) {
        if (s[j] === '\\' && j + 1 < s.length) {
          if ('$`"\\'.includes(s[j + 1])) { out += s[j + 1]; j++; } else if (s[j + 1] === '\n') j++; else out += s[j];
          continue;
        }
        // A substitution inside double quotes keeps its own (possibly quoted, possibly spaced) text in this word.
        const end = spanEnd(j);
        if (end === null) return null;
        if (end !== undefined) { out += s.slice(j, end + 1); j = end; continue; }
        out += s[j];
      }
      if (j >= s.length) return null;
      word = (word ?? '') + out; i = j;
    } else if (c === '$' && s[i + 1] === "'") {
      plainWord = false;
      let out = '', j = i + 2;
      for (; j < s.length && s[j] !== "'"; j++) { if (s[j] === '\\' && j + 1 < s.length) j++; out += s[j]; }
      if (j >= s.length) return null;
      word = (word ?? '') + out; i = j;
    } else if ((c === '$' && (s[i + 1] === '(' || s[i + 1] === '{')) || c === '`') {
      // A substitution or `${…}` expansion stays opaque, including when concatenated with a path prefix/suffix.
      // Filter analysis must reject unknown expansions anywhere in the resulting word.
      const end = spanEnd(i);
      if (end === null) return null;
      word = (word ?? '') + s.slice(i, end + 1); i = end;
    } else if (c === '#' && word === null) {
      // A comment runs to the end of the line; its words are not arguments.
      const nl = s.indexOf('\n', i);
      i = nl < 0 ? s.length : nl - 1;
    } else if (c === '\\') {
      if (i + 1 >= s.length) return null;
      if (s[i + 1] !== '\n') { plainWord = false; word = (word ?? '') + s[i + 1]; }
      i++;
    } else if (c === '<' || c === '>' || (c === '&' && s[i + 1] === '>')) {
      // Only an unquoted adjacent IO descriptor is syntax; `2 >out`, `'2'>out` and `2&>out` retain argument 2.
      if (c !== '&' && !redirectOperand && plainWord && /^(?:\d+|\{[a-zA-Z_]\w*\})$/.test(word ?? '')) word = null;
      endWord();
      if (redirectOperand) return null;
      const operator = /^(?:&>>?|>>|>\||>&|<<<|<<-?|<>|<&|[<>])/.exec(s.slice(i))[0];
      // Heredoc bodies and process substitutions need a full shell grammar; keep these unreadable/fail-closed.
      if (operator.startsWith('<<') || s[i + operator.length] === '(') return null;
      redirectOperand = true;
      i += operator.length - 1;
    } else if (c === '\n' || c === ';' || c === '|') {
      endSegment();
      if (c === '|' && s[i + 1] === '&') i++; // Bash's stderr-and-stdout pipeline
    } else if (c === '&') {
      endSegment();
    } else if (/\s/.test(c)) {
      endWord();
    } else word = (word ?? '') + c;
  }
  endWord();
  if (redirectOperand || incompleteRedirect) return null;
  const out = [];
  for (const words of segments) {
    if (!words.length) continue;
    const flag = words.findIndex((w, k) => k > 0 && SHELL_COMMAND_FLAG.test(w) && words.slice(0, k).some((p) => SHELL_NAME.test(p)));
    if (flag < 0 || flag + 1 >= words.length) { out.push(words); continue; }
    const inner = shellSegments(words[flag + 1], depth + 1);
    if (!inner) return null;
    out.push(...inner);
  }
  return out;
}

/** `npm [run] test[:unit] -- …` forwards its arguments to `vitest run`; read it as that command (word form). */
function forwardedNpmAsVitestRun(words) {
  const at = words.findIndex((w) => /(?:^|\/)npm$/.test(w));
  if (at < 0) return words;
  let next = at + 1;
  if (words[next] === 'run') next++;
  if ((words[next] === 'test' || words[next] === 'test:unit') && words[next + 1] === '--') return [...words.slice(0, at), 'vitest', 'run', ...words.slice(next + 2)];
  return words;
}

/** Per-Vitest run/--run/related segment `{filter}` and whether another segment is a whole suite; `null` if unreadable. */
function vitestRunAnalysis(command) {
  const parsed = shellSegments(command);
  if (!parsed) return null;
  const runs = [];
  let wholeSuiteSegment = false;
  for (const raw of parsed) {
    const words = forwardedNpmAsVitestRun(raw);
    const at = words.findIndex((w) => /(?:^|\/)vitest$/.test(w));
    const args = words.slice(at + 1);
    const end = args.indexOf('--');
    const subcommand = args[0] === 'run' || args[0] === 'related';
    if (at < 0 || !(subcommand || args.slice(0, end < 0 ? args.length : end).includes('--run'))) {
      // Bare npm tests and unrecognized Vitest invocations cannot exempt another segment's whole suite.
      // Match executable words, not substrings in a pipeline's log filename such as `tee vitest.log`.
      const npmAt = words.findIndex((w) => /(?:^|\/)npm$/.test(w));
      const npmTask = words[npmAt + (words[npmAt + 1] === 'run' ? 2 : 1)];
      if (at >= 0 || (npmAt >= 0 && ['test', 'test:unit'].includes(npmTask))) wholeSuiteSegment = true;
      continue;
    }
    const tokens = subcommand ? args.slice(1) : args;
    const endOptions = tokens.indexOf('--');
    const filters = tokens.filter((t, k) => {
      // A lone grouping word (`( vitest run )`, `{ …; }`) closes the command; it is not an argument.
      if (!t || /^[(){}]+$/.test(t)) return false;
      const prev = tokens[k - 1];
      if (endOptions >= 0 && k > endOptions) return true;
      if (t.startsWith('-')) return false;
      if (BOOLEAN_FILTER_FLAGS.has(prev) && /^(?:true|false)$/.test(t)) return false;
      return !(prev && prev.startsWith('-') && !prev.includes('=') && !BOOLEAN_FILTER_FLAGS.has(prev));
    });
    // Vitest unions positional filters: one broad/unknown filter cannot be made safe by another selected file.
    runs.push({ filter: filters.length > 0 && filters.every(t => !MATCH_ALL_FILTER.test(t)) });
  }
  return { runs, wholeSuiteSegment };
}

function isWholeSuiteCommand(command, env) {
  // Reuse the shared target parser, suppressing only its size-based FULL promotion.
  // A selected list remains selected regardless of how many files it names.
  // `--coverage` only changes the kind label; an untargeted coverage run is still a whole suite.
  const bare = stripCoverageOptions(command);
  const kind = classifyCommandKind(bare, { ...env, WE_HEAVY_ADMISSION_FAST_MAX_FILES: String(Number.MAX_SAFE_INTEGER) });
  if (kind === 'FULL') {
    // Any positional filter (a directory or a name substring, not only a test file) is a targeted run.
    if (vitestRunNamesFilter(bare)) return false;
  } else if (!(kind === 'files' || kind === 'selected' || kind === 'coverage' ? vitestRunHasFilterlessSegment(bare)
    // `other` is a command the classifier could not see a `vitest` in (`vit"est" run`): only a readable one can be judged.
    : kind === 'other' && vitestRunHasFilterlessSegment(bare, { unreadable: false }))) return false;
  // else: the classifier split on whitespace and read a quoted option value as a test file (or missed a quote-split
  // `vitest`); the quote-aware words say a `vitest run` segment has no filter.
  return true;
}

/** Keep admission, retry/refusal and diagnostic kinds consistent with the quote-aware whole-suite policy. */
function classifyAdmissionCommandKind(command, env) {
  const kind = classifyCommandKind(command, env);
  return kind === 'FULL' || kind === 'coverage' || !isWholeSuiteCommand(command, env) ? kind : 'FULL';
}

function wholeSuiteRefused({ command, policy, env, log }) {
  if (policy.settings.wholeSuite !== 'refuse' || !isWholeSuiteCommand(command, env)) return false;
  log(formatAdmissionPolicy(policy) + '\n');
  log("heavy-admission: whole suite is CI's job (R913); run selected/related tests\n");
  return true;
}

/** Heavy placement classification; unreadable commands retain threshold routing. */
function heavyRemoteKind(argv, env) {
  try {
    if (!Array.isArray(argv) || argv.length === 0) return null;
    const kind = classifyAdmissionCommandKind(argv.map(shellQuoteWord).join(' '), {
      ...env, WE_HEAVY_ADMISSION_FAST_MAX_FILES: String(Number.MAX_SAFE_INTEGER),
    });
    if (['FULL', 'coverage', 'soak', 'standards', 'selected'].includes(kind)) return `kind=${kind}`;
    const targets = kind === 'files' ? testFilterArgs(argv).length : 0;
    return targets >= 10 ? `kind=files targets=${targets}` : null;
  } catch { return null; } // Unreadable classification retains the existing load threshold.
}

/** Pure remote routing decision; unreadable load keeps threshold routing local. */
export function decideRemote({ policy, loadPerCore, argv, cwd, runnerBundleOk = false, env = process.env }) {
  const remote = policy.settings.remote;
  const enabled = `remote.enabled=${remote.enabled} (${policy.sources['remote.enabled'] ?? 'standard'})`;
  if (!remote.enabled) return { remote: false, reason: enabled };
  if (env.CODEX_SANDBOX_NETWORK_DISABLED === '1') return { remote: false, reason: 'sandbox-network-off' };
  if (remote.mode === 'always') return withNeedsGit({ remote: true, reason: `${enabled}; mode=always` }, argv, cwd, bundleKeepsRemote(remote, runnerBundleOk), remote.manifest);
  if (remote.mode === 'heavy-default') {
    const heavy = heavyRemoteKind(argv, env);
    if (heavy) return withNeedsGit({ remote: true, reason: `${enabled}; mode=heavy-default ${heavy}` }, argv, cwd, bundleKeepsRemote(remote, runnerBundleOk), remote.manifest);
  }
  if (!Number.isFinite(loadPerCore)) return { remote: false, reason: `${enabled}; load-unreadable` };
  const above = loadPerCore > remote.loadPerCoreThreshold;
  return withNeedsGit({ remote: above, reason: `${enabled}; loadPerCore=${loadPerCore} ${above ? '>' : '<='} ${remote.loadPerCoreThreshold}` }, argv, cwd, bundleKeepsRemote(remote, runnerBundleOk), remote.manifest);
}

/** R593: routing reads the runner capability cache the client wrote at its last prepare; unreadable means no. */
export function readRunnerBundleCapability({ root, host, clock = Date.now, read = readFileSync, unknownOk = true }) {
  // R807: 'yes' routes remote; a fresh "no" stays local; unknown (missing/expired/unreadable) routes remote only when the
  // caller can enforce the affirmation at prepare (the built-in client); an external client override cannot, so it stays local.
  let verdict;
  try { verdict = capabilityBundleVerdict(JSON.parse(read(join(root, 'runner-capabilities.json'), 'utf8')), { host, nowMs: clock() }); }
  catch { verdict = 'unknown'; }
  return verdict === 'yes' || (verdict === 'unknown' && unknownOk);
}
export function writeRunnerCapabilities({ root, host, capabilities, clock = Date.now, write = writeFileSync, mkdir = mkdirSync, rename = renameSync }) {
  try {
    mkdir(root, { recursive: true });
    const file = join(root, 'runner-capabilities.json'), pending = `${file}.${process.pid}.tmp`;
    write(pending, JSON.stringify(capabilityRecord({ host, capabilities, nowMs: clock() })), { mode: 0o600 });
    rename(pending, file);
  } catch { /* advisory cache only: a failed write keeps git tests local */ }
}

/** R501: a remote decision for a run naming a git-spawning test file becomes local with the named reason `needs-git`. */
/** R593: git-needing tests stay remote only when transport=git-bundle AND the runner recently advertised gitBundle:1. */
function bundleKeepsRemote(remote, runnerBundleOk) { return remote.manifest === 'legacy' && remote.transport === 'git-bundle' && runnerBundleOk === true; }
function withNeedsGit(decision, argv, cwd, bundleOk = false, manifestMode = 'legacy') {
  if (!decision.remote || bundleOk) return decision;
  let route; try { route = routeNeedsGit({ argv, cwd: cwd ?? process.cwd() }); } catch {
    if (manifestMode === 'legacy') return decision;
    route = {local:true,reason:'needs-git',files:[]};
  }
  const manifestRefusal = manifestMode === 'tracked' ? 'bundle-local' : undefined;
  return route.local ? { remote: false, needsGit: true, ...(manifestRefusal ? {manifestRefusal} : {}), reason: `${decision.reason}; ${manifestRefusal ?? route.reason}: ${route.files.join(', ')}` } : decision;
}

const LEGACY_REMOTE_PRE_EXECUTION_REASONS = Object.freeze([
  'command-not-allowed',
  'invalid-parameters',
  'forge-unreachable',
  'copy-failed',
  'ignored-test-file',
  'invalid-diff-coverage-base',
  'diff-coverage-base-unavailable',
  'coverage-report-not-portable',
  'unsupported-sibling-dependency',
  'sibling-missing',
  'sibling-not-git',
  'sibling-dirty',
  'sibling-unsafe',
]);

// A failure cause is built from the fixed lists below and nothing else. The sender (remote-exec.mjs) builds it from
// them and this wrapper checks it against them. Text from stderr or an error message is matched, never copied; the first
// match wins, so the general rsync word comes last.
export const CAUSE_WORDS = [
  ['not-a-git-repository', /not a git repository/i],
  ['bad-object', /bad object|bad revision|not a valid object name|unknown revision/i],
  ['no-space', /no space left|disk quota exceeded|ENOSPC/i],
  ['permission-denied', /permission denied|operation not permitted|EACCES|EPERM/i],
  ['connection-refused', /connection refused|ECONNREFUSED/i],
  ['connection-timed-out', /(?:connection|operation) timed out|timeout, server .* not responding|ETIMEDOUT/i],
  ['host-unknown', /could not resolve hostname|name or service not known|nodename nor servname|ENOTFOUND/i],
  ['connection-closed', /connection (?:unexpectedly )?(?:closed|reset)|closed by remote host|broken pipe|EPIPE|ECONNRESET/i],
  ['output-too-large', /maxBuffer|output limit exceeded/i],
  ['file-not-found', /no such file or directory|file has vanished|ENOENT/i],
  ['rsync-partial', /were not transferred|some files vanished|partial transfer/i],
];
export const CAUSE_STEPS = new Set(['prepare', 'copy', 'sibling-copy',
  ...['rev-parse', 'cat-file', 'fetch', 'merge-base', 'update-ref', 'bundle', 'show', 'log', 'ls-tree', 'rev-list'].map((name) => `git ${name}`)]);
export const CAUSE_CODES = new Set(['copy-failed', 'git-bundle-failed', 'bundle-create-failed', 'bundle-credential-scan-failed',
  'bundle-tip-mismatch', 'bundle-size-unsupported', 'bundle-self-verify-failed', 'invalid-head']);
const ERROR_CODES = new Set([...Object.keys(osConstants.errno),
  'ERR_CHILD_PROCESS_STDIO_MAXBUFFER', 'ERR_STREAM_PREMATURE_CLOSE', 'ERR_STREAM_DESTROYED', 'ERR_STREAM_WRITE_AFTER_END',
  'ERR_MODULE_NOT_FOUND', 'ERR_INVALID_ARG_TYPE', 'ERR_OUT_OF_RANGE']);
/** The only part of a thrown error that reaches a row or a log: a listed error code, else `error`. */
export const errorCode = (error) => (ERROR_CODES.has(error?.code) ? error.code : 'error');
const CAUSE_WORD_NAMES = new Set([...CAUSE_WORDS.map(([word]) => word), 'unreadable-reply', 'unknown']);
/** True only when every part of `code: [step] [exit n] word` is from the lists above. */
function isCauseDetail(detail) {
  if (detail === 'bundle-copy-failed') return true;
  const parts = typeof detail === 'string' && detail.length <= 200 ? /^([^: ]+): (?:(.+?) )??(?:exit \d{1,3} )?([^ ]+)$/.exec(detail) : null;
  if (!parts) return false;
  const [, code, step, word] = parts;
  return (code === 'error' || CAUSE_CODES.has(code) || ERROR_CODES.has(code))
    && (step === undefined || CAUSE_STEPS.has(step)) && CAUSE_WORD_NAMES.has(word);
}
// What a remote client answers is printed and saved only through the three functions below: a word from a fixed list,
// or a checked file name. Every decision reads the client's own value.
const CLIENT_REASONS = new Set([...LEGACY_REMOTE_PRE_EXECUTION_REASONS,
  'invalid-target', 'invalid-slot-units', 'invalid-scan-files', 'unbound-worktree', 'snapshot-staging-failed',
  'forge-busy', 'forge-busy-after-wait', 'forge-runner-too-old', 'forge-rejected:snapshot-rejected',
  'bundle-local', 'bundle-main-stale', 'bundle-credential-hit', 'bundle-credential-scan-too-large', 'git-bundle-failed',
  'git-head-unavailable', 'coverage-local', 'sibling-inventory-failed', 'excluded-source-file', 'unshipped-test-file',
  'unshipped-scan-file', 'unshipped-symlink', 'head-symlink-changed', 'manifest-worktree-mismatch', 'manifest-walk-limit',
  'untracked', 'dirty', 'oversize', 'total-oversize', 'binary-type', 'mode', 'gitlink-unsupported', 'credential-warn',
  'incomplete-standards-inputs', 'guard-report-unavailable', 'client-signal', 'ambiguous-result', 'remote-timeout']);
const OVERRIDE_PREFIX = 'remote client override: ';
const OVERRIDE_REFUSALS = new Set(['clientPath must be absolute', 'basename must be remote-exec.mjs', 'clientPath is inside a lane pool',
  'target basename must be remote-exec.mjs', 'clientPath must be a regular file', 'per-run override must be an absolute path',
  'per-run override must be a regular file', 'per-run override is not a lane-pool lane remote-exec.mjs or the host clientPath',
  'tracked manifest requires built-in client']);
function reasonWord(reason) {
  if (reason == null) return 'unconfirmed remote result';
  if (typeof reason !== 'string') return 'unknown';
  if (CLIENT_REASONS.has(reason) || ERROR_CODES.has(reason)) return reason;
  if (!reason.startsWith(OVERRIDE_PREFIX)) return 'unknown';
  const rest = reason.slice(OVERRIDE_PREFIX.length);
  if (OVERRIDE_REFUSALS.has(rest)) return reason;
  const unreadable = /^(clientPath|per-run override) unreadable: (.+)$/s.exec(rest);
  return unreadable ? `${OVERRIDE_PREFIX}${unreadable[1]} unreadable: ${errorCode({ code: unreadable[2] })}` : 'unknown';
}
const ANSWER_MODES = ['remote', 'not-started', 'cancelled', 'unconfirmed', 'fallback'];
const modeWord = (mode) => (mode == null ? 'no answer' : ANSWER_MODES.includes(mode) ? mode : 'unknown');

// The refusals and the warning whose detail names a file.
const FILE_REASONS = new Set(['excluded-source-file', 'bundle-credential-hit', 'sibling-inventory-failed', 'credential-warn',
  'ignored-test-file', 'unshipped-test-file', 'unshipped-scan-file', 'unshipped-symlink', 'head-symlink-changed',
  'manifest-worktree-mismatch', 'manifest-walk-limit', 'untracked', 'dirty', 'oversize', 'total-oversize', 'binary-type',
  'mode', 'gitlink-unsupported', 'coverage-local', 'bundle-local', 'unbound-worktree']);
// Of these, the ones whose detail is `name: rule`; the others give a bare name.
const RULE_REASONS = new Set(['excluded-source-file', 'bundle-credential-hit', 'credential-warn']);
/** A run of letters and digits this long has the form of a key. remote-exec.mjs applies the same check. */
export const TOKENISH = /[A-Za-z0-9]{32,}/;
// A name is kept only in the form of a file path or a name our own code gives: these signs, parts and lengths.
const PATH_FORM = /^[A-Za-z0-9._@+-]{1,120}(?:\/[A-Za-z0-9._@+-]{1,120}){0,11}\/?$/;
const FIXED_NAMES = new Set(['HEAD links unreadable']);
// Generated names of the repository that hold a hexadecimal id.
const ID_NAMES = [/^backlog\/raised-by\/\d{1,6}\/\d{1,6}-[0-9a-f]{24}\.md$/,
  /^backlog\/\d{1,6}-[a-z]+(?:-[a-z]+)*-[0-9a-f]{16}\.md$/, /^design-refs\/items\/[0-9a-f]{16}\/(?:meta\.json|screenshot\.webp)$/];
// A run of letters and digits that reads as a number or a word. Any other run is limited, alone and in total.
const WORD_RUN = /^(?:\d{1,14}|[A-Z]?[a-z]+\d{0,4}|[A-Z]{1,12}\d{0,4}|[a-z]*(?:[A-Z][a-z]+){1,8}[A-Z]{0,4}\d{0,4}|[A-Z]{1,6}(?:[A-Z][a-z]+){1,8}\d{0,4})$/;
const otherRunsFit = (text) => {
  const other = text.split(/[^A-Za-z0-9]+/).filter(run => run && !WORD_RUN.test(run));
  return other.every(run => run.length <= 12) && other.join('').length <= 20;
};
/** True when a file name may be written to a row or a line. remote-exec.mjs applies the same rule. */
export function keptName(name) {
  if (typeof name !== 'string' || name.length > 200) return false;
  if (FIXED_NAMES.has(name)) return true;
  return PATH_FORM.test(name) && !name.split('/').includes('..') && !TOKENISH.test(name)
    && (ID_NAMES.some(form => form.test(name)) || otherRunsFit(name));
}
// The sibling refusal's cause label, alone or after the name.
const SIBLING_DETAIL = /^(?:([^ ]+) )?cause=((?:config|lstat|check|ls-files|prefix|snapshot|recheck|unknown)(?::[A-Za-z0-9-]+)*)$/;
function keptFileDetail(detail, reason) {
  const sibling = reason === 'sibling-inventory-failed' && detail.length <= 200 ? SIBLING_DETAIL.exec(detail) : null;
  if (!sibling) return keptName(detail);
  const [, name, label] = sibling;
  return (name === undefined || keptName(name)) && !TOKENISH.test(label) && otherRunsFit(label);
}
/** `builtIn`: the answer is a refusal or warning of this checkout's own client, the only source a name is kept from. */
function detailWord(detail, reason, builtIn) {
  if (detail == null || detail === 'unavailable' || isCauseDetail(detail)) return detail;
  if (builtIn && typeof detail === 'string') {
    // A refused command is named by its program, one word.
    if (reason === 'command-not-allowed' && /^[a-z][a-z0-9.-]{0,30}$/.test(detail)) return detail;
    if (FILE_REASONS.has(reason)) {
      // The name only, never the rule after it. A detail of another form is not kept.
      const parts = RULE_REASONS.has(reason) ? detail.split(': ') : [detail];
      if (parts.length <= 2 && keptFileDetail(parts[0], reason)) return parts[0];
    }
  }
  return 'withheld';
}

// A health detail can quote an error message; only the backoff's remaining time is fixed text.
const healthDetail = (detail) => (detail == null || /^\d+ms left$/.test(detail) ? detail : 'withheld');
/** Translate only known pre-execution refusals from the legacy executor into confirmed non-starts. */
export function adaptLegacyRemoteResult(result) {
  if (result?.mode === 'fallback' && LEGACY_REMOTE_PRE_EXECUTION_REASONS.includes(result.reason)) {
    return { mode: 'not-started', terminated: true, reason: result.reason, ...(result.timings ? {timings:result.timings}: {}) };
  }
  return result;
}

const realClientFs = () => ({ realpathSync, statSync });

// Static closure reference only; execution stays behind the native CJS adapter below.
void (() => import('./remote-exec.mjs'));

// Command-only adapter: daemon import closures must stay statically complete even though a host
// can select arbitrary client code. Load it only when executing remotely, through native CJS so
// Vitest does not transform the adapter's computed import. Relative clients still resolve beside it.
const requireRemoteClient = createRequire(import.meta.url);
const importRemoteClient = (specifier) => requireRemoteClient('./remote-client-import.cjs').importRemoteClient(specifier);

/** Validate both the named path and its target; symlinks cannot smuggle a lane client outside the pool. */
export function resolveRemoteClient({ clientPath, laneRoots = [], fs = realClientFs() }) {
  if (clientPath == null) return { clientPath: null };
  try {
    if (typeof clientPath !== 'string' || !isAbsolute(clientPath)) return { reason: 'clientPath must be absolute' };
    if (basename(clientPath) !== 'remote-exec.mjs') return { reason: 'basename must be remote-exec.mjs' };
    const named = resolve(clientPath);
    const real = fs.realpathSync(clientPath);
    const roots = laneRoots.flatMap((root) => [resolve(root), canonicalPath(root)]).map((root) => root.toLowerCase());
    if ([named, real].map((path) => path.toLowerCase()).some((path) => path.includes(sep + '.lanes' + sep)
      || roots.some((root) => path === root || path.startsWith(root + sep)))) return { reason: 'clientPath is inside a lane pool' };
    if (basename(real) !== 'remote-exec.mjs') return { reason: 'target basename must be remote-exec.mjs' };
    if (!fs.statSync(real).isFile()) return { reason: 'clientPath must be a regular file' };
    return { clientPath: real };
  } catch (error) { return { reason: `clientPath unreadable: ${errorCode(error)}` }; }
}

/** Per-run client override (`run --remote-client=` / WE_REMOTE_CLIENT_OVERRIDE): only a lane-pool lane's own
 * scripts/readiness/remote-exec.mjs, or the host clientPath, may be selected. Repo config never feeds this. */
export function resolveRunClientOverride({ overridePath, hostClientPath = null, laneRoots = [], fs = realClientFs() }) {
  try {
    if (typeof overridePath !== 'string' || !isAbsolute(overridePath)) return { reason: 'per-run override must be an absolute path' };
    const real = fs.realpathSync(overridePath);
    if (!fs.statSync(real).isFile()) return { reason: 'per-run override must be a regular file' };
    if (hostClientPath != null) {
      const host = resolveRemoteClient({ clientPath: hostClientPath, laneRoots, fs });
      if (host.clientPath && host.clientPath === real) return { clientPath: real };
    }
    const tail = sep + join('scripts', 'readiness', 'remote-exec.mjs');
    for (const root of laneRoots.flatMap((r) => [resolve(r), canonicalPath(r)])) {
      const prefix = root + sep;
      if (!real.startsWith(prefix) || !real.endsWith(tail)) continue; // exact compare on realpaths
      const lane = real.slice(prefix.length, real.length - tail.length);
      if (/^(?:[^/\\]+[/\\])?lane-\d+$/.test(lane)) return { clientPath: real };
    }
    return { reason: 'per-run override is not a lane-pool lane remote-exec.mjs or the host clientPath' };
  } catch (error) { return { reason: `per-run override unreadable: ${errorCode(error)}` }; }
}

const remoteClientNotice = { logged: false };
const pendingClientProvenance = new Set();
const CLIENT_PROVENANCE_SETTLE_MAX_MS = 1500;

/** Best-effort CLI shutdown drain, outside the remote execution deadline. False means skip the
 * remaining provenance and exit with the remote result; even a stuck IO/log promise cannot hold exit. */
export async function settleClientProvenance(maxMs = CLIENT_PROVENANCE_SETTLE_MAX_MS) {
  if (pendingClientProvenance.size === 0) return true;
  const timeoutMs = Number.isFinite(maxMs)
    ? Math.max(0, Math.min(maxMs, CLIENT_PROVENANCE_SETTLE_MAX_MS)) : CLIENT_PROVENANCE_SETTLE_MAX_MS;
  let timer;
  try {
    return await Promise.race([
      Promise.all([...pendingClientProvenance]).then(() => true),
      new Promise((resolve) => {
        timer = setTimeout(() => resolve(false), timeoutMs);
        timer.unref();
      }),
    ]);
  } finally { clearTimeout(timer); }
}

const CLIENT_PROVENANCE_MAX_BYTES = 4096;
const CLIENT_PROVENANCE_OPEN_FLAGS = (constants.O_NONBLOCK ?? 0) | (constants.O_NOFOLLOW ?? 0);

/** Only an absent path or a regular, non-symlink file is safe for optional persistence. */
async function clientProvenanceStat(file, stat = lstat) {
  let info;
  try { info = await stat(file); }
  catch (error) {
    if (error?.code === 'ENOENT') return null;
    throw error;
  }
  if (!info.isFile()) throw new Error('remote client provenance is not a regular file');
  return info;
}

/** Nonblocking open cannot strand Node on a FIFO; validate the opened destination before writing. */
async function appendClientOverrideEvent(event) {
  try {
    const destination = daemonEventsPath();
    if (!(await lstat(dirname(destination))).isDirectory()) return false;
    const handle = await open(destination,
      constants.O_WRONLY | constants.O_APPEND | constants.O_CREAT | CLIENT_PROVENANCE_OPEN_FLAGS);
    try {
      if (!(await handle.stat()).isFile()) return false;
      // Match appendDaemonEvent's JSON line, including default repo and omitted optional fields.
      const { kind, repo = 'web-everything', pr, daemon, detail } = event;
      const line = `${JSON.stringify({ at: new Date().toISOString(), kind, repo, pr, daemon, detail })}\n`;
      await handle.writeFile(line);
    } finally { await handle.close(); }
    return true;
  } catch { return false; }
}

/** Oversized state is missing provenance: record the current pair and replace it on this run. */
async function readClientProvenance(file, { signal }) {
  const handle = await open(file, constants.O_RDONLY | CLIENT_PROVENANCE_OPEN_FLAGS);
  try {
    signal.throwIfAborted();
    const info = await handle.stat();
    if (!info.isFile() || info.size > CLIENT_PROVENANCE_MAX_BYTES) return '';
    signal.throwIfAborted();
    const buffer = Buffer.alloc(CLIENT_PROVENANCE_MAX_BYTES + 1);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    return bytesRead > CLIENT_PROVENANCE_MAX_BYTES ? '' : buffer.toString('utf8', 0, bytesRead);
  } finally { await handle.close(); }
}

/** Never open the destination for writing: publish a complete sibling file by rename. */
async function writeClientProvenance(file, data, { signal, encoding }) {
  const temporary = join(dirname(file), `.client-override-${randomUUID()}.tmp`);
  let handle;
  let created = false;
  try {
    signal.throwIfAborted();
    handle = await open(temporary,
      constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | CLIENT_PROVENANCE_OPEN_FLAGS, 0o600);
    created = true;
    await handle.writeFile(data, { encoding, signal });
    await handle.close();
    handle = null;
    await clientProvenanceStat(file);
    signal.throwIfAborted();
    await rename(temporary, file);
  } finally {
    try { if (handle) await handle.close(); }
    finally { if (created) await unlink(temporary).catch(() => {}); }
  }
}

/** Provenance is optional: storage deadlines skip it without changing remote execution semantics. */
async function boundedClientProvenance(work, timeoutMs, fallback) {
  const controller = new AbortController();
  let timer;
  try {
    return await Promise.race([
      Promise.resolve().then(() => work(controller.signal)),
      new Promise((resolve) => {
        timer = setTimeout(() => { controller.abort(); resolve(fallback); }, timeoutMs);
      }),
    ]);
  } catch { return fallback; }
  finally { clearTimeout(timer); }
}

/** Importing executes top-level code, so import exceptions or invalid exports cannot confirm a non-start.
 * Import/export failures and runRemote results/throws retain the existing safety contract:
 * unconfirmed termination refuses a local rerun with exit 124. */
export function createRemoteExec({
  policy, cwd = process.cwd(), env = process.env, lockRoot,
  laneRoots = [defaultPoolRoot(cwd, env), defaultPoolRoot(MODULE_CHECKOUT, {})],
  fs = realClientFs(), importClient = importRemoteClient,
  provenanceFs = { lstat, readFile: readClientProvenance, mkdir, writeFile: writeClientProvenance },
  log = (line) => process.stderr.write(line), appendEvent = appendClientOverrideEvent,
  readSha = (path) => new Promise((resolve, reject) => {
    execFile('git', ['-C', dirname(path), 'rev-parse', 'HEAD'],
      { encoding: 'utf8', timeout: 1000, killSignal: 'SIGKILL', maxBuffer: 4096 },
      (error, stdout) => error ? reject(error) : resolve(stdout.trim()));
  }),
  notice = remoteClientNotice, runOverride = null,
  // Best-effort persistence deadline; injectable so a loaded host (CI coverage shard) cannot race the audit write in tests.
  provenanceBudgetMs = 100,
} = {}) {
  return async (options) => {
    const scope = runOverride != null ? 'run' : 'host';
    const client = scope === 'run'
      ? resolveRunClientOverride({ overridePath: runOverride, hostClientPath: policy.settings.remote.clientPath, laneRoots, fs })
      : resolveRemoteClient({ clientPath: policy.settings.remote.clientPath, laneRoots, fs });
    if (client.clientPath === null) return adaptLegacyRemoteResult(await (await importClient('./remote-exec.mjs')).runRemote(options));
    const ignored = (reason) => {
      reason = oneLine(reason);
      log(`heavy-admission: remote client override ignored (${reason}) - falling back to local admission\n`);
      return { mode: 'not-started', terminated: true, reason: `remote client override: ${reason}` };
    };
    if (client.reason) return ignored(client.reason);
    // An installed older client may ignore manifestMode. Only the built-in
    // client is known to enforce this checkout's tracked boundary.
    if (policy.settings.remote.manifest === 'tracked') return ignored('tracked manifest requires built-in client');
    let remote;
    try {
      remote = await importClient(pathToFileURL(client.clientPath).href);
    } catch (error) {
      throw new Error(`remote client override import failed: ${oneLine(error?.message ?? error)}`, { cause: error });
    }
    if (typeof remote.runRemote !== 'function') throw new Error('remote client override runRemote export is not a function');
    let result;
    try {
      // Invoke the validated client before starting any optional provenance work.
      result = remote.runRemote(options);
    } finally {
      const provenance = (async () => {
        const sha = oneLine(await boundedClientProvenance(() => readSha(client.clientPath), 1000, 'unknown') || 'unknown');
        if (!notice.logged) {
          notice.logged = true;
          const displayPath = clientPathForLog(client.clientPath);
          await log(`heavy-admission: remote client override${scope === 'run' ? ' (per-run)' : ''} ${displayPath} @ ${oneLine(sha)}\n`);
        }
        if (scope === 'run') { // per-run: never touches the shared host provenance state
          await boundedClientProvenance(() => appendEvent({ kind: 'remote-client-override',
            detail: { clientPath: clientPathForLog(client.clientPath), sha, scope: 'run' } }), provenanceBudgetMs);
          return;
        }
        await boundedClientProvenance(async (signal) => {
          const file = join(dirname(lockRoot ?? admissionLockRoot(cwd, env)), 'remote', 'client-override.json');
          const info = await clientProvenanceStat(file, provenanceFs.lstat);
          if (signal.aborted) return;
          let previous = null;
          let previousPathKey = null;
          try {
            const raw = info && info.size <= CLIENT_PROVENANCE_MAX_BYTES
              ? await provenanceFs.readFile(file, { encoding: 'utf8', signal }) : '';
            if (typeof raw === 'string' && Buffer.byteLength(raw, 'utf8') <= CLIENT_PROVENANCE_MAX_BYTES) {
              const parsed = JSON.parse(raw);
              if (typeof parsed?.clientPath === 'string' && typeof parsed?.sha === 'string'
                && !/[^\x20-\x7e]/.test(parsed.clientPath) && !/[^\x20-\x7e]/.test(parsed.sha)
                && (parsed.pathKey === undefined || (typeof parsed.pathKey === 'string'
                  && parsed.pathKey.length === 64 && !/[^a-f0-9]/.test(parsed.pathKey)))) {
                previous = { clientPath: clientPathForLog(parsed.clientPath), sha: oneLine(parsed.sha) };
                previousPathKey = parsed.pathKey ?? null;
              }
            }
          } catch { /* first use, invalid or unreadable state is missing provenance */ }
          if (signal.aborted) return;
          const pair = { clientPath: clientPathForLog(client.clientPath), sha };
          // Display sanitization is lossy; identify the raw resolved path independently.
          // Legacy state without a key deliberately emits fresh provenance once.
          const pathKey = createHash('sha256').update(client.clientPath).digest('hex');
          if (previousPathKey !== pathKey || previous?.sha !== pair.sha) {
            if (await appendEvent({ kind: 'remote-client-override', detail: { ...pair, previous } }) === false) return;
            if (signal.aborted) return;
            await provenanceFs.mkdir(dirname(file), { recursive: true });
            if (signal.aborted) return;
            await provenanceFs.writeFile(file, JSON.stringify({ ...pair, pathKey }) + '\n', { encoding: 'utf8', signal });
          }
        }, provenanceBudgetMs);
      })().catch(() => {}).finally(() => pendingClientProvenance.delete(provenance));
      pendingClientProvenance.add(provenance);
    }
    return adaptLegacyRemoteResult(await result);
  };
}

/** Best-effort audit handoff to verify-lane; never affects admission or exit status. */
export function appendVerifyRemoteReport(env, result) {
  if (!env?.WE_VERIFY_REMOTE_REPORT) return;
  try { appendFileSync(env.WE_VERIFY_REMOTE_REPORT, JSON.stringify(result) + '\n', { mode: 0o600 }); } catch { /* best-effort */ }
}

/** R324: old Forge runners omit limits; their operator setting is the bounded fallback. */
export function resolveRemoteSlotUnits({policy, kind, telemetry, priority = false}) {
  const r = policy.settings.remote;
  // Only elastic kinds read telemetry; a concurrent health refresh that cached a failed read must not strand the rest.
  if (!['FULL', 'soak', 'standards'].includes(kind)) return {units: 1, source: 'default'};
  if (!Number.isSafeInteger(telemetry?.activeRuns) || telemetry.activeRuns < 0) throw new Error('Unreadable run count');
  // An explicitly unreadable limits report must never turn into the legacy setting fallback.
  let auto = r.autoSlotUnits, source = 'setting';
  if (Object.hasOwn(telemetry, 'limits')) {
    const quota = v => typeof v === 'string' && /^[1-9]\d*%$/.test(v) ? Number(v.slice(0, -1)) : NaN;
    const parent = quota(telemetry.limits?.parent?.cpuQuota), slot = quota(telemetry.limits?.slot?.cpuQuota);
    auto = Math.floor(parent / slot); source = 'telemetry';
    if (!Number.isFinite(parent) || !Number.isFinite(slot) || !admissionInt(1)(auto)) throw new Error('Unreadable quota count');
  }
  if (r.elasticSlots?.enabled !== true || !['FULL', 'soak', 'standards'].includes(kind)
    || (!priority && telemetry.activeRuns !== 0)) return {units: 1, source: 'default'};
  const value = admissionObject(r.slotUnitsByKind) && Object.hasOwn(r.slotUnitsByKind, kind) ? r.slotUnitsByKind[kind] : 1;
  // A grant can never exceed the client's own slot cap: more units than slots could never be acquired.
  const clamp = n => Math.min(n, admissionInt(1)(r.maxConcurrent) ? r.maxConcurrent : n);
  if (value !== 'auto') return {units: admissionInt(1)(value) ? clamp(value) : 1, source: 'setting'};
  return {units: admissionInt(1)(auto) ? clamp(auto) : 1, source};
}

/** Acquire distinct units in one synchronous attempt. A partial win never holds capacity while waiting. */
export function tryAcquireRemoteUnits({units, slots, acquire, release}) {
  if (!admissionInt(1)(units)) throw new Error('Invalid slot units');
  const taken = [];
  let complete = false;
  try {
    for (let i = 0; i < units; i++) {
      const result = acquire(slots.filter(n => !taken.includes(n)));
      if (!result.ok) return {ok: false, slots: []};
      taken.push(result.slot);
    }
    complete = true;
    return {ok: true, slot: taken[0], slots: taken};
  } finally {
    if (!complete) {
      let failure;
      for (const n of taken) { try { release(n); } catch (error) { failure ??= error; } }
      if (failure) throw failure;
    }
  }
}

/** How long a remote-routed run waits for a free Forge slot before local admission (unless the host is overloaded). */
export const REMOTE_FULL_WAIT_MS = 30_000;

/** 7579: true only on a definite local-overload verdict: a measured load ratio over its limit, or measured memory
 * headroom/pressure below its minimum. Anything else (unknown readings, the cpu-mem capacity verdict, which cannot
 * tell "low" from "unknown") is not an overload here and keeps today's routing. Held re-entrant runs never count. */
export const DEFINITE_OVERLOAD = /^host (load \d|memory (headroom|pressure) )/;
export function hostOverloadedForRemote(env = process.env, admit = hostLoadAdmission) {
  if (env?.[ADMISSION_HELD_ENV] === '1') return false;
  const verdict = admit({ env, interactive: !!process.stdin.isTTY, log: () => {} });
  return verdict?.admitted === false && DEFINITE_OVERLOAD.test(String(verdict.reason ?? ''));
}

// Diagnostic history is best-effort and bounded, including oversized refusal details.
function recordRemoteFallback({lockRoot, reason, detail = null, cwd, argv, env, clock, extra = {}}) {
  try {
    const file = join(lockRoot, 'remote-fallbacks.jsonl');
    const bounded = value => String(value).replace(/[\x00-\x1f\x7f-\x9f\u2028\u2029]/g, '?').slice(0, 4096);
    const sandbox = Object.fromEntries(['CODEX_SANDBOX', 'CODEX_SANDBOX_NETWORK_DISABLED', 'SANDBOX_RUNTIME']
      .filter(key => (env ?? process.env)[key] != null)
      .map(key => [key, bounded((env ?? process.env)[key]).slice(0, 256)]));
    const row = {ts:new Date(clock()).toISOString(), reason:bounded(reason),
      detail:detail == null ? null : bounded(detail), lane:bounded(basename(cwd)),
      pid:process.pid, ppid:process.ppid, sandbox:Object.keys(sandbox).length ? sandbox : null,
      kind:classifyAdmissionCommandKind(argv.map(shellQuoteWord).join(' '), env), ...extra};
    mkdirSync(lockRoot, {recursive:true});
    // A full log is cut to its newest whole lines at half the limit, in place, so it keeps its file mode.
    if (existsSync(file) && statSync(file).size > 512 * 1024) writeFileSync(file, readTailBytes(file, 256 * 1024), 'utf8');
    const tail = existsSync(file) ? readTailBytes(file, 512 * 1024) : '';
    appendFileSync(file, (tail && !tail.endsWith('\n') ? '\n' : '') + JSON.stringify(row) + '\n', 'utf8');
  } catch { /* Observability must never prevent local admission. */ }
}

/** R830/R823: the reason a run executes locally when no remote attempt logged one. Pure. */
export function localReasonFor({ useContainer = false, forceLocal = false, bypass = null, decisionReason = null } = {}) {
  if (forceLocal) return 'local-flag';
  if (useContainer) return 'local-container';
  if (bypass) return `local-admission-${bypass}`;
  if (decisionReason === 'sandbox-network-off') return 'sandbox-network-off';
  if (decisionReason) return /load-unreadable/.test(decisionReason) ? 'local-load-unreadable'
    : /remote\.enabled=false/.test(decisionReason) ? 'local-remote-disabled'
    : /<=/.test(decisionReason) ? 'local-below-threshold' : 'local-by-policy';
  return 'local-held-or-unrouted';
}

/** Logs a local-by-design run's reason into remote-fallbacks.jsonl (never throws). */
export function recordLocalReason(args) { recordRemoteFallback(args); }

/** Attempt remote execution before taking a local slot; remote is disabled by default.
 * Only { mode: 'remote', code: <integer 0..254> } exits with that code. Local admission requires
 * { mode: 'not-started', terminated: true } or { mode: 'cancelled', terminated: true }.
 * After timeout-abort, wait within a bounded cancel window for confirmed termination or (R989) a
 * verified remote result whose string run ID matches this dispatch's non-null recorded run ID.
 * Otherwise a fresh settled per-run telemetry result can confirm termination for a local rerun;
 * missing or incomplete evidence still refuses local reruns with exit 124. */
const CLIENT_SIGNAL_NUMBERS = { SIGHUP: 1, SIGINT: 2, SIGTERM: 15 };
/** How long a lost or invalid answer is asked about again before the place is held (default and ceiling). */
export const CONFIRM_WAIT_MAX_MS = 30000;
function resolveConfirmWaitMs(env) {
  const raw = (env ?? {}).WE_HEAVY_CONFIRM_WAIT_MS, n = Number(raw);
  return raw !== undefined && Number.isInteger(n) && n >= 0 ? Math.min(n, CONFIRM_WAIT_MAX_MS) : CONFIRM_WAIT_MAX_MS;
}

/** x40a9dk: how long a killed client waits for its remote cancel to be confirmed (default 90s; the protected finish took 14s live). */
function resolveSignalCancelWaitMs(env) {
  const n = Number((env ?? {}).WE_HEAVY_SIGNAL_CANCEL_WAIT_MS);
  return Number.isInteger(n) && n >= 0 ? n : 90000;
}

function abortableSleep(ms, signal) {
  return new Promise((resolve) => {
    const done = () => { clearTimeout(timer); signal?.removeEventListener('abort', done); resolve(); };
    const timer = setTimeout(done, ms);
    signal?.addEventListener('abort', done, {once: true});
    if (signal?.aborted) done();
  });
}

// Loaded Forge cancellation can settle minutes after the run timeout; keep polling bounded.
function resolveTimeoutCancelWaitMs(env) {
  const n = Number((env ?? {}).WE_HEAVY_TIMEOUT_CANCEL_WAIT_MS);
  return Number.isInteger(n) && n >= 0 ? Math.min(n, 300000) : 180000;
}

const CONFIRM_POLL_MS = 2000;
const CONFIRM_QUESTION_MS = 5000;

// Our own thrown reasons; any other message is replaced in the row, as is one quoted after `unreadable:`.
const OWN_THROWN = ['remote client override import failed', 'remote client override runRemote export is not a function'];
const rowReason = ({ thrown, reason }) => thrown
  ? OWN_THROWN.find((own) => String(thrown.message ?? '').startsWith(own)) ?? `executor-error (${errorCode(thrown)})`
  : String(reason ?? 'unknown').replace(/ unreadable: (.*)$/s, (_, code) => ` unreadable: ${errorCode({ code })}`);
// An answer that settles nothing gives its reason only when it is on a fixed list.
const unconfirmedReason = (r) => r === 'ambiguous-result' || LEGACY_REMOTE_PRE_EXECUTION_REASONS.includes(r) ? r : 'unconfirmed remote result';
// A skipped host is logged by alias and reason.
const skippedForLog = (list) => JSON.stringify(list.map(({ alias, reason }) => ({ alias, reason })));

// The step names our own code uses, and the form a run or receipt id must have.
const TIMING_STAGES = new Set(['manifest-build', 'mac-stage-and-rehash', 'forge-prepare', 'git-bundle-plan', 'git-bundle', 'rsync',
  'forge-run', 'forge-install', 'finish-receipt', 'total']);
const MAX_ROW_STEPS = 20;
const rowRunId = (id) => (typeof id === 'string' && /^[a-z0-9][a-z0-9-]{5,63}$/.test(id) ? id : null); // validateRunId's form

/** The row never depends on the timings: whatever is not a list, or not a named step, is left out. */
function endingSteps(state) {
  try {
    const timings = state.result?.timings ?? state.timings?.();
    if (!Array.isArray(timings)) return [];
    return timings.filter((item) => TIMING_STAGES.has(item?.stage))
      .map(({ stage, ms }) => ({ stage, ...(Number.isFinite(ms) ? { ms } : {}) }));
  } catch { return []; }
}

/**
 * MESA-RUN-ENDINGS: exactly one ending row for a run that chose the remote host. A run that ran goes to
 * remote-runs.jsonl, every other ending to remote-fallbacks.jsonl. Writing never throws and never touches an exit
 * code. SIGKILL cannot be recorded.
 */
function createEndingRecorder({ argv, cwd, env, clock = Date.now, raise = (name) => process.kill(process.pid, name) }) {
  const startedAt = Date.now();
  let lockRoot, handlers = [], written = false, chosen = false;
  const state = { step: 'decide', reason: null, thrown: null, detail: null, receiptId: null, timings: null, result: null };
  const disarm = () => { for (const [name, h] of handlers) process.removeListener(name, h); handlers = []; };
  const write = ({ outcome = null, error = null } = {}) => {
    if (!chosen || written) return;
    written = true;
    try {
      const ran = !outcome?.signal && outcome?.remoteResult?.mode === 'remote' ? outcome.remoteResult : null;
      const ending = error ? 'error' : outcome.signal ? 'killed' : ran ? 'remote' : !outcome.handled ? 'local-fallback'
        : outcome.exitCode === 124 ? 'refused-local' : 'refused-whole-suite';
      const reason = ran ? null : String(outcome?.signal ? 'client-signal' : error ? errorCode(error) : rowReason(state));
      const steps = endingSteps(state);
      // `finish-receipt` is cleanup after an earlier failure, except when the receipt itself was what failed.
      const reached = steps.map(s => s.stage).filter(s => s !== 'total' && (ran || reason === 'ambiguous-result' || s !== 'finish-receipt'));
      const row = { ending, step: reached.at(-1) ?? state.step, steps: steps.slice(-MAX_ROW_STEPS),
        receiptId: rowRunId(ran?.receiptId ?? ran?.run) ?? state.receiptId };
      if (!ran) {
        recordRemoteFallback({ lockRoot, reason, detail: outcome?.signal ? outcome.signal : state.detail, cwd, argv, env, clock, extra: row });
        return;
      }
      mkdirSync(lockRoot, { recursive: true });
      appendFileSync(join(lockRoot, 'remote-runs.jsonl'), JSON.stringify({ ts: new Date().toISOString(), ms: Date.now() - startedAt,
        kind: classifyAdmissionCommandKind(argv.map(shellQuoteWord).join(' '), env), ...row, reason: null }) + '\n', 'utf8');
    } catch { /* observability must never change how a run ends */ }
  };
  return {
    state, write, disarm,
    bind: (root) => { lockRoot = root; },
    note: (reason, detail = null) => { state.reason = reason; state.detail = detail; },
    // Until the run's own signal handlers take over, a killed caller still leaves its row and then dies as before.
    choose: () => {
      chosen = true;
      handlers = Object.keys(CLIENT_SIGNAL_NUMBERS).map((name) => {
        const h = () => {
          disarm();
          if (process.listenerCount(name)) return; // someone else owns this signal; the run goes on
          write({ outcome: { handled: true, signal: name } });
          raise(name);
        };
        process.on(name, h);
        return [name, h];
      });
    },
  };
}

export async function runWithRemoteDecision(options) {
  const ending = createEndingRecorder(options);
  try {
    const outcome = await decideAndRunRemote(options, ending);
    ending.write({ outcome });
    return outcome;
  } catch (error) {
    ending.write({ error });
    throw error;
  } finally { ending.disarm(); }
}

// Exported for the gate's time-budget test, which reads this function's source.
export async function decideAndRunRemote({
  argv, policy, cwd, env, host, clock = Date.now,
  lockRoot = admissionLockRoot(cwd, env), readTelemetry,
  timeoutMs = classifyAdmissionCommandKind(argv.map(shellQuoteWord).join(' '), env) === 'files'
    ? resolveFastRunTimeoutMs(env)
    : env ? resolveCeilingMs(env) : DEFAULT_ADMISSION_CEILING_MS,
  loadPerCore = () => loadavg()[0] / cpus().length,
  remoteExec, remoteClientOverride = null, onDecision, targetExec, sshOptions, readCapability = readRunnerBundleCapability,
  log = (line) => process.stderr.write(line), appendEvent = appendClientOverrideEvent,
  // Under test the real host's load must not change routing; tests inject this seam.
  hostOverloaded = () => !isUnderTest(env ?? {}) && hostOverloadedForRemote(env),
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}, ending) {
  ending.bind(lockRoot);
  if (wholeSuiteRefused({ command: argv.map(shellQuoteWord).join(' '), policy, env, log })) return { handled: true, exitCode: 125 };
  if (!validRemoteHosts(policy.settings.remote.hosts ?? DEFAULT_REMOTE_HOSTS)) {
    log(`heavy-admission: location=local reason=invalid-remote-hosts (${policy.sources['remote.hosts'] ?? 'standard'})\n`);
    return {handled:false};
  }
  let load;
  try { load = loadPerCore(); } catch { /* unreadable load stays local */ }
  // 7579: a host the local admission would refuse is a reason to use Forge, not to defer. Only a definite
  // overload verdict counts; an unreadable or throwing host check keeps today's routing.
  let overloaded = null;
  const isOverloaded = () => {
    if (overloaded === null) { try { overloaded = hostOverloaded() === true; } catch { overloaded = false; } }
    return overloaded;
  };
  let root = '/srv/forge-exec';
  const hosts = policy.settings.remote.hosts ?? DEFAULT_REMOTE_HOSTS;
  const defaultTargets = isDefaultRemoteHosts(hosts);
  const externalClient = policy.settings.remote.clientPath != null || remoteClientOverride != null;
  const remoteRoot = join(dirname(lockRoot), 'remote');
  const localFallback = (reason, detail = null) => {
    ending.note(reason, detail); // the ending row carries it
    log(`heavy-admission: remote unavailable (${oneLine(reason)}) - falling back to local admission\n`);
    return { handled: false };
  };
  // Confinement must precede shared health access; repeat before the existing post-decision path.
  const confinement = () => {
    try {
      mkdirSync(remoteRoot, {recursive:true});
      const probe = mkdtempSync(join(remoteRoot, '.write-probe-'));
      rmdirSync(probe);
    } catch (error) {
      if (['EPERM', 'EACCES', 'EROFS'].includes(error?.code)) return error.code;
      // A race or other failure still belongs to the normal remote-health path.
    }
    return null;
  };
  const route = runnerBundleOk => {
    let decision = decideRemote({policy,loadPerCore:load,argv,cwd,runnerBundleOk,env});
    if (!decision.remote && !decision.needsGit && policy.settings.remote.enabled && policy.settings.remote.mode !== 'always'
      && decision.reason !== 'sandbox-network-off' && Number.isFinite(load) && isOverloaded()) decision = withNeedsGit({remote:true,reason:`${decision.reason}; host overloaded`},argv,cwd,bundleKeepsRemote(policy.settings.remote,runnerBundleOk),policy.settings.remote.manifest);
    return decision;
  };
  let targetMissing = false;
  const skipped = [];
  let decision;
  // Check eligibility before target IO; read capability only after breaker and probe selection.
  decision = route(true);
  const chose = decision.remote;
  if (chose) {
    ending.choose();
    ending.state.step = 'choose-target';
    const denied = confinement();
    if (denied) {
      onDecision?.(decision);
      log(`heavy-admission: remote (${decision.reason})\n`);
      return localFallback('confined-local', `${denied} ${oneLine(basename(remoteRoot))}`);
    }
    const targetHealth = await import('./forge-remote-health.mjs');
    const targetHosts = defaultTargets ? [{...hosts[0],alias:host ?? hosts[0].alias}] : hosts;
    const target = await pickRemoteTarget({hosts:targetHosts,exec:targetExec,cwd,sshOptions,onSkip:entry=>skipped.push(entry),
      breaker:alias=>targetHealth.peekRemoteBreaker({root:remoteRoot,host:alias,clock}),
      ...(!defaultTargets ? {
        admit:({alias})=>targetHealth.checkRemoteHealth({root:remoteRoot,settings:policy.settings.remote,clock,readTelemetry,host:alias}),
      } : {})});
    targetMissing = !target;
    if (target) {
      host = target.alias; root = target.root;
      if (!defaultTargets) log(`heavy-admission: remote.hosts=${JSON.stringify(hosts)} (${policy.sources['remote.hosts'] ?? 'standard'}); selected=${host} skipped=${skippedForLog(target.skipped)}\n`);
      decision = route(readCapability({root:remoteRoot,host,clock,unknownOk:!externalClient}));
    } else decision = {remote:false,reason:'no-healthy-remote'};
  }
  onDecision?.(decision);
  log(`heavy-admission: ${decision.remote ? 'remote' : 'local'} (${decision.reason})\n`);
  // A chosen run that turns local here gets its one row from the ending recorder, not a second one.
  if (chose && !decision.remote) ending.note(decision.needsGit ? decision.manifestRefusal ?? 'needs-git' : decision.reason);
  else if (decision.needsGit) recordRemoteFallback({lockRoot, reason: decision.manifestRefusal ?? 'needs-git', cwd, argv, env, clock});
  if (decision.manifestRefusal) {
    const {logManifestVerdict} = await import('./forge-manifest-tracked.mjs');
    await logManifestVerdict({env,mode:policy.settings.remote.manifest,error:{code:decision.manifestRefusal}});
  }
  if (targetMissing) {
    const targets = skippedForLog(skipped);
    ending.note('no-healthy-remote', targets);
    log(`location=local reason=no-healthy-remote skipped=${targets}\n`);
  }
  if (!decision.remote) return { handled: false };
  // Caller confinement is local evidence, not a Forge health failure. Exercise writes before
  // importing health code so a denied caller cannot mutate the host-shared health state.
  const denied = confinement();
  if (denied) return localFallback('confined-local', `${denied} ${oneLine(basename(remoteRoot))}`);
  // Local heartbeat workers can be terminated during import. Keep Forge's top-level awaits out of
  // that import graph: terminating an evaluating async module can crash Node with SIGTRAP.
  const { checkRemoteHealth, recordRemoteResult, peekRemoteTelemetry } = await import('./forge-remote-health.mjs');
  const health = () => checkRemoteHealth({root:remoteRoot,settings:policy.settings.remote,clock,readTelemetry,host});
  ending.state.step = 'health';
  const healthy = await health();
  if (!healthy.ok) return localFallback(healthy.reason, healthDetail(healthy.detail));
  const owner = `remote-${process.pid}-${randomBytes(12).toString('hex')}`;
  const cap = policy.settings.remote.maxConcurrent;
  const slotOptions = {lockRoot:remoteRoot,cap,owner,pid:process.pid};
  let unitPolicy;
  const command = argv.map(shellQuoteWord).join(' ');
  const kind = classifyAdmissionCommandKind(command, env);
  const wholeSuite = isWholeSuiteCommand(command, env);
  let lease = null;
  try { lease = readLaneLease(cwd); } catch { /* unknown identity grants no priority */ }
  const markerTags = buildMarkerTags({kind, env, lease, argv});
  const priority = classifyWaiterPriority({purpose:lease?.purpose,session:lease?.session,holder:lease?.holder,
    envSession:clipIdentity(env?.[HOLD_SESSION_ENV])}, policy.settings.priority).class === 'P0';
  try {
    if (!admissionInt(1)(cap)) throw new Error('Unreadable slot count');
    unitPolicy = resolveRemoteSlotUnits({policy, kind, telemetry: peekRemoteTelemetry({root:remoteRoot,host}), priority});
  } catch (error) { return localFallback('remote-slot-unreadable', errorCode(error)); }
  const units = unitPolicy.units;
  if (['FULL', 'soak', 'standards'].includes(kind)) log(`${formatAdmissionPolicy(policy)} · remote.slotUnits=${units} (${unitPolicy.source}; ${priority ? 'priority' : 'idle-or-single'})\n`);
  const releaseUnits = () => { for (let i = 0; i < units; i++) releaseOwnedSlot({...slotOptions,fastSlots:0}); };
  const waitAt = clock();
  let slot;
  let admissionWaitReason = 'none';
  let healthAt = waitAt;
  let reapedAt = -Infinity;
  const stuck = policy.settings.remote;
  const markerReapers = new Map();
  const reapMarkers = async nowMs => {
    // The pool is shared across targets. Persisted markers, including hosts removed from
    // configuration, identify whose telemetry and finisher can prove their runs stopped.
    // Keep the selected host's reaper for existing stuck-pool alarms on unbound markers.
    const markerHosts = new Set([host]);
    for (const name of readdirSync(remoteRoot)) {
      if (!/^slot-\d+\.unconfirmed$/.test(name)) continue;
      try {
        const markerHost = JSON.parse(readFileSync(join(remoteRoot, name), 'utf8'))?.host;
        if (validRemoteHosts([{alias:markerHost,root:'/srv/forge-exec'}])) markerHosts.add(markerHost);
      } catch { /* Unknown markers retain their slots; they never select an SSH target. */ }
    }
    for (const markerHost of markerHosts) {
      let reaper = markerReapers.get(markerHost);
      if (!reaper) {
        reaper = createMarkerReaper({root:remoteRoot,host:markerHost,clock,log,finishRun:createRunFinisher({host:markerHost}),
          stuckMinSlots:stuck.stuckMinSlots,stuckAgeMs:stuck.stuckAgeMs,signalEveryMs:stuck.stuckSignalEveryMs,
          signal:({kind,detail})=>{void appendEvent({kind:'forge-slots-stuck',daemon:'heavy-admission',detail:{reason:kind,host:markerHost,...detail}});}});
        markerReapers.set(markerHost,reaper);
      }
      await reaper.step(async()=>{
        const state = await checkRemoteHealth({root:remoteRoot,settings:policy.settings.remote,clock,readTelemetry,host:markerHost});
        return state.ok ? peekRemoteTelemetry({root:remoteRoot,host:markerHost}) : null;
      },nowMs).catch(()=>[]);
    }
  };
  let overloadWaitLogged = false;
  ending.state.step = 'slot-wait';
  try {
    for (;;) {
      const nowMs = clock();
      // The extended overload wait never acquires a slot past the run's own timeout.
      if (overloadWaitLogged && nowMs - waitAt >= timeoutMs) return localFallback(units > 1 ? 'remote-units-unavailable' : `remote-full (host overloaded; ${Math.round((nowMs - waitAt) / 1000)}s wait exhausted)`);
      // Reap dead clients against each marker's own host, even after target selection changes.
      // Throttled; telemetry is read only when a host-bound marker has a provably dead owner.
      if(nowMs-reapedAt>=2000){
        reapedAt=nowMs;
        await reapMarkers(nowMs).catch(()=>[]);
      }
      // file-locks treats corrupt entries as reclaimable. Remote admission requires readable
      // evidence instead: an unknown holder could still have an outstanding Forge execution.
      // A slot dir being released (lock.json removed, then the dir) is momentarily entryless and old: a read racing a
      // release, not unreadable evidence. Re-check a few times; only evidence that stays unreadable fails closed.
      const slotUnreadable = (n) => {
        let present = false, ageMs = 0;
        const dir = lockDirFor(remoteRoot,slotPath(n));
        try { ageMs = Date.now() - statSync(dir).mtimeMs; present = true; }
        catch (error) { if (error.code !== 'ENOENT') throw error; }
        // A winner that has made the dir but not yet written lock.json is initializing (as file-locks.reserve
        // treats it): the acquire below sees it held. A corrupt lock.json, or an entryless dir past the grace,
        // is unreadable evidence and still fails closed.
        // Same test as file-locks.reserve: no readable entry (absent, or the torn empty file between the
        // exclusive create and the write) in a young dir. A future mtime (clock skew) is never "young".
        const entry = present ? readLockEntry(remoteRoot,slotPath(n)) : null;
        const initializing = present && !entry && ageMs >= 0 && ageMs < ENTRYLESS_LOCK_DIR_GRACE_MS
          && (() => { try { return statSync(join(dir,'lock.json')).size === 0; } catch (error) { if (error.code === 'ENOENT') return true; throw error; } })();
        return present && !entry && !initializing;
      };
      // Any wait restarts the whole scan, so every slot is validated in one pass with no wait before acquisition.
      for (let attempt = 0; ; attempt++) {
        let unreadable = false;
        for (let n = 0; n < cap && !unreadable; n++) unreadable = slotUnreadable(n);
        if (!unreadable) break;
        if (attempt >= 4) throw new Error('Unreadable remote slot');
        await sleep(25);
      }
      const blocked=blockedSlots(remoteRoot,cap),slots=Array.from({length:cap},(_,i)=>i).filter(i=>!blocked.has(i));
      slot = tryAcquireRemoteUnits({units,slots,
        acquire: available => tryAcquireSlot({...slotOptions,slots:available,nowMs,nowIso:new Date(nowMs).toISOString()}),
        release: () => releaseOwnedSlot({...slotOptions,fastSlots:0})});
      if(slot.ok)break;
      admissionWaitReason = 'remote-busy';
      const waited = nowMs - waitAt;
      if (waited >= REMOTE_FULL_WAIT_MS) {
        // 7579: local admission would defer an overloaded host at once, so keep queueing for a Forge slot
        // (same cap, same slot locks, health rechecked) up to the run's own timeout instead.
        overloaded = null;
        if (!isOverloaded()) return localFallback(units > 1 ? 'remote-units-unavailable' : 'remote-full (30s wait exhausted)');
        if (waited >= timeoutMs) return localFallback(units > 1 ? 'remote-units-unavailable' : `remote-full (host overloaded; ${Math.round(waited / 1000)}s wait exhausted)`);
        if (!overloadWaitLogged) {
          log(`heavy-admission: remote full (cap=${cap}) and host overloaded - waiting for a remote slot instead of deferring locally\n`);
          overloadWaitLogged = true;
        }
        if (nowMs - healthAt >= 10000) {
          const checked = await health();
          if (!checked.ok) return localFallback(checked.reason, healthDetail(checked.detail));
          healthAt = clock();
        }
      }
      await sleep(waited >= REMOTE_FULL_WAIT_MS ? 1000 : Math.min(1000, REMOTE_FULL_WAIT_MS - waited));
    }
  } catch (error) { return localFallback('remote-slot-unreadable', errorCode(error)); }
  recordAdmissionWait({ lockRoot, kind, waitMs: Math.max(0, clock() - waitAt), route: 'remote',
    waitReason: admissionWaitReason, owner, lane: lease?.lane ?? null, at: new Date(clock()).toISOString() });
  const heartbeat = setInterval(() => {
    for (const n of slot.slots) {
      const entry = readLockEntry(remoteRoot, slotPath(n));
      if (entry?.owner === owner && entry.pid === process.pid) heartbeatOwn(remoteRoot, slotPath(n), owner, new Date().toISOString());
    }
  },60000);
  heartbeat.unref();
  const record = async result => {
    // A busy Forge is healthy, just occupied: with the busy wait enabled it never counts toward the failure backoff.
    // Filtered here so every call site (normal result, client signal, timeout grace) gets it.
    // Only a CONFIRMED non-start is exempt; an unconfirmed or unterminated answer that merely carries the busy reason is a real failure.
    if ((policy.settings.remote.busyWaitMs ?? 0) > 0 && result?.mode === 'not-started' && result.terminated === true
      && (result.reason === 'forge-busy' || result.reason === 'forge-busy-after-wait')) return;
    // A repeated client signal stops waiting for the health write too (the marker stays for the reaper).
    try {await Promise.race([recordRemoteResult({root:remoteRoot,settings:policy.settings.remote,clock,result,host}),escalatePromise]);}
    catch {log('heavy-admission: remote-health-unreadable; subsequent remote admission requires readable health state\n');}
  };
  const executionMarker = join(remoteRoot,`slot-${slot.slot}.unconfirmed`);
  const extraMarkers = [];
  let primaryCreated = false;
  let outstanding = false;
  let terminated = false;
  let executionRun = null;
  const executor = remoteExec ?? createRemoteExec({ policy, cwd, env, lockRoot, log, runOverride: remoteClientOverride });
  remoteExec = options => executor({...options,slotUnits:units,onRun:(run, metadata) => {
    try { options.onRun(run, metadata); } catch { /* advisory */ }
    for (const file of extraMarkers) recordMarkerRun(file,{owner,run,nonce:metadata?.nonce,slot:metadata?.slot});
  }});
  let exitWatcher;
  const refuseLocal = (reason) => {
    const why = ending.state.result?.detail ?? null; // the executor's own text, whatever the reason
    ending.note(oneLine(reason), why === null || isCauseDetail(why) ? why : 'withheld');
    log(`heavy-admission: remote failed (${oneLine(reason)}) - remote termination unconfirmed; refusing local rerun (exit 124). Confirm remote termination before retrying; remote slot-${slot.slot} retained until its .unconfirmed marker is cleared.\n`);
    return { handled: true, exitCode: 124 };
  };
  // `reason` is what texts and the stored row say. `clientWord` is what the client said, and every decision reads it.
  let reason; let clientWord; let detail; let timer;
  const controller = new AbortController();
  // x40a9dk: a killed client (SIGTERM/SIGINT/SIGHUP) cancels its own remote run and clears its marker only on
  // confirmed termination; otherwise the marker stays for the reaper. Installed only while a marker is outstanding.
  const cancelController = new AbortController();
  let signalled = null; let onSignal;
  let escalate; const escalatePromise = new Promise((resolve) => { escalate = () => resolve(null); });
  const signalPromise = new Promise((resolve) => { onSignal = (name) => { exitWatcher?.record(128 + CLIENT_SIGNAL_NUMBERS[name], name); if (signalled) { escalate(); return; } signalled = name; resolve({ clientSignal: name }); cancelController.abort(); controller.abort(); }; });
  let signalHandlers = [];
  // A kill that lands while a result is being recorded is honoured: exit with the signal code, keeping `terminated` as is.
  const killedExit = () => signalled ? { handled: true, exitCode: 128 + CLIENT_SIGNAL_NUMBERS[signalled], signal: signalled } : null;
  const confirmFinished = async (stopped = new Promise(() => {}), signal) => {
    if (!executionRun || signalled) return false;
    const gaveUpAt = clock();
    let probeTimer;
    const probeController = new AbortController();
    const abortProbe = () => probeController.abort();
    signal?.addEventListener('abort', abortProbe, {once: true});
    if (signal?.aborted) abortProbe();
    try {
      // Bypass the health cache: only a sample taken after this failure can settle this execution.
      const telemetry = await Promise.race([
        Promise.resolve().then(async () => (readTelemetry ?? (await import('./forge-telemetry.mjs')).readForgeTelemetry)({host, signal: probeController.signal})),
        new Promise(resolve => { probeTimer = setTimeout(() => resolve(null), CONFIRM_QUESTION_MS); }),
        signalPromise, stopped,
      ]);
      const sampledAt = Date.parse(telemetry?.sampledAtET), age = clock() - sampledAt;
      if (signalled || !(sampledAt > gaveUpAt && age >= -60_000 && age <= 30_000)
        || runVerdict(telemetry, executionRun) !== 'finished') return false;
      terminated = true;
      log(`heavy-admission: remote run ${executionRun} finished per fresh telemetry; termination confirmed without a verified receipt, rerunning through local admission\n`);
      return true;
    } catch { return false; }
    finally { clearTimeout(probeTimer); probeController.abort(); signal?.removeEventListener('abort', abortProbe); }
  };
  // A lost or invalid answer: ask again, as the time-limit path does, before the place is held. The proof that a run
  // ended is confirmFinished's alone; a client kill ends the wait at once.
  const confirmWithinWait = async () => {
    if (!executionRun || signalled) return false;
    const polling = new AbortController();
    let stop;
    const stopped = new Promise(resolve => { stop = resolve; });
    const giveUp = () => { polling.abort(); stop(null); };
    const deadline = setTimeout(giveUp, resolveConfirmWaitMs(env));
    cancelController.signal.addEventListener('abort', giveUp, {once: true});
    try {
      while (!polling.signal.aborted) {
        if (await confirmFinished(stopped, polling.signal)) return true;
        if (!polling.signal.aborted) await abortableSleep(CONFIRM_POLL_MS, polling.signal);
      }
      return false;
    } finally {
      clearTimeout(deadline);
      cancelController.signal.removeEventListener('abort', giveUp);
      giveUp();
    }
  };
  const timedOut = Symbol('remote-timeout');
  try {
    // Waiting for a remote slot can outlive the cached sample. Recheck before dispatch.
    if(clock()-waitAt>=10000){const checked=await health();if(!checked.ok)return localFallback(checked.reason,healthDetail(checked.detail));}
    try { resolveRemoteSlotUnits({policy,kind,telemetry:peekRemoteTelemetry({root:remoteRoot,host}),priority}); }
    catch (error) { return localFallback('remote-slot-unreadable', errorCode(error)); }
    // Persist dispatch intent BEFORE invoking the executor. SIGKILL bypasses
    // finally, and a dead client PID cannot prove a Forge job has terminated.
    // Exclusive creation also catches a marker created after the slot scan;
    // never overwrite another execution's outstanding evidence.
    try {
      // A held tombstone for this slot (an in-flight or interrupted reap) still means termination is unconfirmed.
      if(blockedSlots(remoteRoot,slot.slot+1).has(slot.slot))return localFallback('remote-slot-held');
      writeFileSync(executionMarker,markerContent({owner,pid:process.pid,nowMs:clock(),host,...markerTags}),{flag:'wx',mode:0o600});
      primaryCreated = true;
      // A reaper may have parked a tombstone for this slot between the check and the create. Nothing has been
      // dispatched yet, so withdraw our own marker and fall back; the tombstone keeps its evidence.
      if(heldTombstone(remoteRoot,slot.slot)){unlinkSync(executionMarker);return localFallback('remote-slot-held');}
      for (const n of slot.slots.slice(1)) {
        const file = join(remoteRoot,`slot-${n}.unconfirmed`);
        if (blockedSlots(remoteRoot,n+1).has(n)) throw new Error('Slot held');
        writeFileSync(file,markerContent({owner,pid:process.pid,nowMs:clock(),host,...markerTags}),{flag:'wx',mode:0o600});
        extraMarkers.push(file);
        if (heldTombstone(remoteRoot,n)) throw new Error('Slot held');
      }
      outstanding = true;
      exitWatcher = watchMarkerExit({files:[executionMarker, ...extraMarkers], owner, clock});
    } catch { return localFallback('remote-execution-marker-unwritable'); }
    ending.disarm(); // these handlers cancel the run and return, so the ending row is written from the result
    ending.state.step = 'dispatch';
    signalHandlers = Object.keys(CLIENT_SIGNAL_NUMBERS).map((name) => { const h = () => onSignal(name); process.on(name, h); return [name, h]; });
    const timeout = new Promise((resolve) => {
      timer = setTimeout(() => {
        resolve(timedOut);
        controller.abort();
      }, timeoutMs);
    });
    const dispatch = () => {
      executionRun = null;
      Object.assign(ending.state, {receiptId: null, result: null, timings: null});
      const answered = result => { ending.state.result = result; return result; };
      return Promise.resolve(remoteExec({ argv, cwd, env, host, root, onTimings: read => { ending.state.timings = read; }, signal: controller.signal, cancelSignal: cancelController.signal, transport: policy.settings.remote.manifest === 'tracked' ? 'rsync' : policy.settings.remote.transport, manifestMode: policy.settings.remote.manifest, bundleMainMaxAgeMs: policy.settings.remote.bundle.mainMaxAgeMin * 60_000,
      onWarning: (reason, detail) => recordRemoteFallback({lockRoot, reason: reasonWord(reason), detail: detailWord(detail, reason, !externalClient), cwd, argv, env, clock}),
      onCapabilities: capabilities => writeRunnerCapabilities({ root: remoteRoot, host, capabilities, clock }), onRun: (run, metadata) => {
        if (recordMarkerRun(executionMarker, {owner, run, nonce:metadata?.nonce, slot:metadata?.slot})) executionRun = ending.state.receiptId = run;
      } })).then(answered);
    };
    log(`heavy-admission: location=remote host=${host}\n`);
    let remote = dispatch();
    let result = await Promise.race([remote, timeout, signalPromise]);
    // forge-busy-wait: an explicit, confirmed non-start (never 'unconfirmed') waits and retries Forge within a total
    // budget. Only the remote slot marker is held meanwhile, no local heavy slot. A client signal ends the wait.
    const busyBudget = policy.settings.remote.busyWaitMs ?? 0;
    const busyStart = clock();
    const isBusy = (r) => r?.mode === 'not-started' && r.terminated === true && (r.reason === 'forge-busy'
      || (wholeSuite && ['sibling-inventory-failed', 'git-head-unavailable'].includes(r.reason)));
    while (isBusy(result) && busyBudget > 0) {
      const spent = clock() - busyStart;
      const backoff = Math.max(1000, policy.settings.remote.busyBackoffMs ?? 45000);
      if (spent + backoff > busyBudget) {
        if (result.reason === 'forge-busy') result = { ...result, reason: 'forge-busy-after-wait' };
        break;
      }
      const waitReason = result.reason;
      log(`heavy-admission: remote ${oneLine(waitReason)}; waiting ${Math.round(backoff / 1000)}s then retrying Forge (${Math.round(spent / 1000)}s of ${Math.round(busyBudget / 1000)}s used, no local slot held)\n`);
      // The run timeout also ends the wait: nothing is in flight (the last answer was a confirmed non-start), so fall
      // back like an exhausted budget instead of dispatching with an already-aborted signal.
      const slept = await Promise.race([sleep(backoff).then(() => 'slept'), timeout, signalPromise]);
      if (slept === timedOut || (slept === 'slept' && controller.signal.aborted && !signalled)) {
        if (result.reason === 'forge-busy') result = { ...result, reason: 'forge-busy-after-wait' };
        break;
      }
      if (slept !== 'slept') { result = slept; break; }
      if (signalled) { result = { clientSignal: signalled }; break; }
      remote = dispatch();
      result = await Promise.race([remote, timeout, signalPromise]);
      if (result?.mode === 'remote') log(`heavy-admission: Forge accepted the run after ${Math.round((clock() - busyStart) / 1000)}s of ${oneLine(waitReason)} waiting\n`);
    }
    const cancelOnClientSignal = async (signalName) => {
      clearTimeout(timer);
      let cancelTimer;
      const termination = await Promise.race([
        remote.catch(() => null),
        new Promise((resolve) => { cancelTimer = setTimeout(() => resolve(null), resolveSignalCancelWaitMs(env)); }),
        escalatePromise, // a repeated signal during the cancel wait stops waiting at once (marker stays for the reaper)
      ]);
      clearTimeout(cancelTimer);
      terminated = (termination?.mode === 'remote' && Number.isInteger(termination.code) && termination.code >= 0 && termination.code <= 254)
        || ((termination?.mode === 'not-started' || termination?.mode === 'cancelled') && termination.terminated === true);
      await record(terminated ? termination : { mode: 'unconfirmed' });
      log(terminated
        ? `heavy-admission: ${signalName} received; remote run cancelled and slot-${slot.slot} released\n`
        : `heavy-admission: ${signalName} received; remote termination unconfirmed (${termination?.reason === undefined ? modeWord(termination?.mode) : unconfirmedReason(termination.reason)}) - slot-${slot.slot} marker left for the reaper\n`);
      return { handled: true, exitCode: 128 + CLIENT_SIGNAL_NUMBERS[signalName], signal: signalName };
    };
    // Only our own handler names a signal; an executor's answer is read as an answer.
    if (signalled && typeof result?.clientSignal === 'string') return await cancelOnClientSignal(signalled);
    if (result === timedOut) {
      const waitMs = resolveTimeoutCancelWaitMs(env);
      log(`heavy-admission: remote timeout; waiting up to ${waitMs}ms for confirmed cancellation (${env?.WE_HEAVY_TIMEOUT_CANCEL_WAIT_MS === undefined ? 'default' : 'WE_HEAVY_TIMEOUT_CANCEL_WAIT_MS'})\n`);
      const polling = new AbortController();
      let stop;
      const stopped = new Promise(resolve => { stop = resolve; });
      const deadline = new Promise(resolve => { timer = setTimeout(() => resolve(null), waitMs); });
      const confirmed = remote.catch(() => null).then(answer => {
        if (answer?.mode === 'cancelled' && answer.terminated === true) return answer;
        // R989: remote-exec already verifies the head-bound receipt; bind a late result to THIS dispatch too.
        if (answer?.mode === 'remote' && Number.isInteger(answer.code) && answer.code >= 0 && answer.code <= 254
          && executionRun !== null && typeof answer.run === 'string' && answer.run === executionRun) return answer;
        return new Promise(() => {}); // an ambiguous answer cannot stop the fresh telemetry probes
      });
      const probe = (async () => {
        while (!polling.signal.aborted) {
          if (await confirmFinished(stopped, polling.signal)) return {mode: 'cancelled', terminated: true};
          if (!polling.signal.aborted) await abortableSleep(2000, polling.signal); // own timer: the injected busy-wait `sleep` seam is not the cancel-wait poll
        }
        return null;
      })();
      let termination;
      try { termination = await Promise.race([confirmed, probe, deadline, signalPromise]); }
      finally { clearTimeout(timer); stop(null); polling.abort(); }
      // A client kill during the timeout cancel wait still cancels and exits with the signal code.
      if (signalled) return await cancelOnClientSignal(signalled);
      if (!termination) {
        await record({mode:'unconfirmed'});
        return killedExit() ?? refuseLocal('remote-timeout');
      }
      if (termination.mode === 'remote') {
        terminated = true;
        await record(termination);
        if (killedExit()) return killedExit();
        return { handled: true, exitCode: termination.code, remoteResult: termination };
      }
      reason = 'remote-timeout';
      terminated = true;
      await record({mode:'cancelled',terminated:true,reason:'remote-timeout'});
      if (killedExit()) return killedExit();
    } else {
      terminated = (result?.mode === 'remote' && Number.isInteger(result.code) && result.code >= 0 && result.code <= 254)
        || ((result?.mode === 'not-started' || result?.mode === 'cancelled') && result.terminated === true);
      const confirmedByTelemetry = !terminated && await confirmWithinWait();
      await record(confirmedByTelemetry ? {mode:'cancelled',terminated:true,reason:result?.reason} : result); // record() itself skips a busy Forge result when the busy wait is enabled
      if (killedExit()) return killedExit();
      if (result?.mode === 'remote' && Number.isInteger(result.code) && result.code >= 0 && result.code <= 254) return { handled: true, exitCode: result.code, remoteResult: result.resources ? {...result,slotUnits:units} : result };
      // Explicit acknowledgement or a fresh settled per-run result must confirm termination. Throws and
      // malformed replies alone may come from an executor whose remote child is still alive.
      if (!terminated) return killedExit() ?? refuseLocal(unconfirmedReason(result?.reason));
      clientWord = result?.reason;
      reason = confirmedByTelemetry ? unconfirmedReason(result?.reason) : reasonWord(result?.reason);
      // An answer settled by telemetry is not the client's own refusal, so it names no file.
      detail = detailWord(result?.detail, result?.reason, !externalClient && !confirmedByTelemetry);
    }
  } catch (error) {
    ending.state.thrown = error;
    reason = rowReason(ending.state); // the log and the row get a fixed word, never the message
    clientWord = error?.message ?? String(error);
    if (!await confirmWithinWait()) { await record({mode:'unconfirmed'}); return killedExit() ?? refuseLocal(reason); }
    await record({mode:'cancelled',terminated:true,reason:clientWord}); // the health file keeps only words from its own list
    if (killedExit()) return killedExit();
  }
  finally {
    clearTimeout(timer); clearInterval(heartbeat);
    for (const [name, h] of signalHandlers) process.removeListener(name, h);
    if (!outstanding || terminated) {
      exitWatcher?.stop();
      for (const file of extraMarkers) {
        try { try {unlinkSync(`${file}.run`);} catch {} try {unlinkSync(`${file}.exit`);} catch {} unlinkSync(file); }
        catch { log(`heavy-admission: remote unit marker retained; operator cleanup required\n`); }
      }
      if (!outstanding) {if (primaryCreated) {try {unlinkSync(executionMarker);} catch {}} releaseUnits();}
    }
    if(outstanding && terminated) {
      // Unconfirmed results, throws and client death leave the pre-dispatch
      // marker intact across PID reclaim and lease expiry. Only confirmed
      // completion/termination can make this index available again.
      try {try{unlinkSync(`${executionMarker}.run`);}catch{/* none */}try{unlinkSync(`${executionMarker}.exit`);}catch{/* none */}unlinkSync(executionMarker);outstanding = false;}
      catch {log(`heavy-admission: remote slot-${slot.slot} retained; execution confirmed terminated but its .unconfirmed marker could not be removed; operator cleanup required\n`);}
      if(!outstanding)releaseUnits();
    }
  }
  const decided = clientWord ?? reason;
  const refused = wholeSuite &&['sibling-inventory-failed', 'bundle-credential-hit', 'bundle-credential-scan-too-large', 'git-head-unavailable'].includes(decided);
  ending.note(refused ? decided : reason, detail ?? null); // a matched word is one of these four, so it may be written
  if (refused) {
    ending.state.thrown = null; // the refusal's own word goes in the row, also when the client threw it
    log(`heavy-admission: refusing local fallback (${oneLine(decided)})\n`);
    return { handled: true, exitCode: 125 };
  }
  const failure = reason === 'remote-timeout' ? reason : `fallback: ${oneLine(reason)}${detail ? ` (${oneLine(detail)})` : ''}`;
  log(`heavy-admission: remote failed (${failure}) - falling back to local admission\n`);
  return { handled: false };
}

/** PURE: scale short-job capacity only with enough demand and a fresh, healthy resource snapshot. */
export function resolveEffectiveFastSlots({ policy, waiting = [], snapshot = null, nowMs = Date.now() }) {
  const { fastSlots, fastScale } = policy;
  if (!Number.isFinite(fastScale?.maxSlots) || fastScale.maxSlots <= fastSlots) return fastSlots;
  const short = waiting.filter((w) => queueLaneOf(w.kind) === 'fast').length;
  if (short < fastScale.minShortWaiters || !(short / waiting.length >= fastScale.minShortShare)
    || !(nowMs <= Date.parse(snapshot?.freshUntil))
    || !Number.isFinite(snapshot?.cpu?.idlePct) || snapshot.cpu.idlePct < fastScale.minCpuIdlePct
    || !Number.isFinite(snapshot?.memory?.pressureLevel) || snapshot.memory.pressureLevel > fastScale.maxMemPressureLevel) return fastSlots;
  return Math.max(fastSlots, fastScale.maxSlots);
}

export function resolveSlotSpan(settings) {
  return settings.cap + Math.max(settings.fastSlots, settings.fastScale?.maxSlots ?? 0);
}

/** Host-wide capacity; process overrides are only allowed for private pools. */
export function resolveCap(env = process.env, checkoutRoot) {
  return loadAdmissionPolicy({ env, checkoutRoot }).settings.cap;
}

export function resolveFastSlots(env = process.env, checkoutRoot) {
  return loadAdmissionPolicy({ env, checkoutRoot }).settings.fastSlots;
}

/** Resolve the wait-then-give-up timeout from env, mirroring {@link resolveCap}. Clamped to a sane minimum of
 *  1000ms — a 0/negative timeout would give up before ever attempting a first acquire. */
export function resolveTimeoutMs(env = process.env) {
  const n = Number(env.WE_HEAVY_ADMISSION_TIMEOUT_MS);
  return Number.isFinite(n) && n >= 1000 ? Math.floor(n) : DEFAULT_TIMEOUT_MS;
}

/** Resolve the hard give-up ceiling from env (xhlriy2), mirroring {@link resolveTimeoutMs}. Clamped to a sane
 *  minimum of 1000ms. */
export function resolveCeilingMs(env = process.env) {
  const n = Number(env.WE_HEAVY_ADMISSION_CEILING_MS);
  return Number.isFinite(n) && n >= 1000 ? Math.floor(n) : DEFAULT_ADMISSION_CEILING_MS;
}

/** True when the explicit escape hatch is set (xhlriy2) — `WE_HEAVY_ADMISSION=off` (or `0`/`false`/`no`,
 *  case-insensitive). The SAME check {@link admissionBypassReason} already applies for the `run` wrapper's
 *  'off' bypass reason — factored out here so {@link acquireSlotBlocking} can apply it directly too, and so
 *  there is exactly one regex for this switch rather than two that could drift apart. */
export function isAdmissionOff(env = process.env) {
  return /^(?:off|0|false|no)$/i.test(String(env[ADMISSION_SWITCH_ENV] || ''));
}

// ── LOAD ADMISSION (#4076, revised #4343) — a SECOND dispatch gate on ACTUAL host capacity ─────────────
//
// Orthogonal to BOTH existing admission points: this module's own heavy-command semaphore above (a fixed
// COUNT of concurrent `check:standards`/`test:unit`/Playwright runs, oblivious to how loaded the host already
// is) and `../lib/lane-concurrency.mjs`'s fixed lane-COUNT ceiling (#3612 — its own header calls it "fixed,
// conservative, hardware-blind by design"). This gate closes that gap for NEW DISPATCHED SESSIONS —
// `tick-core.mjs#planTick`'s build / prepare / fix / ci-heal spawns — holding EVERY new launch this tick when
// the host reads as genuinely saturated. It sits BESIDE the fixed lane ceiling, never replacing it: a tick can
// be held by capacity-cap, load-cap, both, or neither, independently.
//
// #4343 — NOT `load1/cores` ALONE ANY MORE. macOS `load1` counts RUNNABLE THREADS, and our own daemons
// (cards 4344/4345/4346) start ~400 short-lived processes per second — a fork storm that inflates `load1` into
// the 20s–60s on the host while CPU idle sits at 25–65% and memory is never under pressure (live
// evidence on #4343's own card: 08:30 ET held on "load 21.24/12 (1.77 > 1.5)" while `top` read 29.6% idle).
// The gate was holding dispatch on ITS OWN polling, not on real host saturation. The PRIMARY signal is now the
// host-sampler's own `host.cpu.busy_pct` sample's `idle_pct` ATTRIBUTE (see `telemetry.mjs`'s own header: the
// metric's `value` IS busy_pct, `user_pct`/`sys_pct`/`idle_pct`/... ride as `attributes` of that SAME sample) —
// a MEDIAN over the last {@link DEFAULT_LOAD_ADMISSION_WINDOW} samples, so a brief dip from a burst of forked
// children never trips it, but sustained saturation still does. `host.mem.pressure_level >= 2` (macOS "warn" —
// {@link DEFAULT_LOAD_ADMISSION_MIN_PRESSURE_LEVEL}) holds independently, checked on the LATEST sample only
// (never windowed like idle% — the card's own evidence found pressure steady at "1 (normal)" across all 3239
// samples of its evidence day, none of the fork-storm flapping idle%/load1 show, so there is nothing to smooth;
// see {@link loadAdmissionDecision}'s own doc comment for why this is a deliberate asymmetry, not an oversight).
// `load1/cores` is KEPT, but only as a much higher-ratio RUNAWAY BACKSTOP ({@link
// DEFAULT_LOAD_ADMISSION_BACKSTOP_PER_CORE}, default 4 — the 2026-09-07 cascade, #xupukxa, hit ~2.9, which is
// PLAUSIBLY consistent with idle% having caught it too, though no idle%-telemetry was captured that day to
// confirm it directly) for a saturation shape idle% alone might miss (a true CPU-bound compute storm with
// little forking). `load1` here is ALSO the median over the SAME window as idle% ({@link readLatestLoad}'s own
// doc comment) — an earlier draft read a single instantaneous sample, which the card's own evidence (fork-storm
// `load1` reaching the 20s–60s range on the host, i.e. up to ~5/core) shows can itself spuriously
// cross even this much-higher backstop threshold during an ordinary burst, reintroducing this very card's own
// bug at a higher bar rather than closing it. The backstop's env var is its OWN new name
// (`WE_LOAD_ADMISSION_BACKSTOP_PER_CORE`), never the OLD `WE_LOAD_ADMISSION_MAX_PER_CORE`: that name meant a
// much LOWER primary threshold (1.5) before #4343, and silently reinterpreting an existing low override under
// the same name as the new, much-higher backstop would reintroduce this very card's own bug on any machine that
// still has it set. (The `load-status` CLI flag `--max-per-core=` keeps its pre-#4343 SPELLING for operator
// continuity — a one-shot invocation flag carries no persisted-config collision risk the way an env var does —
// but is wired to this new env var underneath; see the CLI mode's own comment.) See {@link
// loadAdmissionDecision}'s own doc comment for the full three-condition decision.
//
// READS, NEVER REIMPLEMENTS the host-sampler's own tail-read (`telemetry-summary-io.mjs#readHostToday`, the
// SAME bounded read `telemetry-machine.mjs#computeMachineNow` uses) and its "latest sample wins" reducer
// (`telemetry-machine.mjs#latestValue`) / median (`telemetry-machine.mjs#median`) — this module only adds the
// metric names/attributes it needs (`host.cpu.busy_pct`'s `idle_pct` attribute, `host.mem.pressure_level`,
// `host.cpu.load1`, `host.cpu.count`) and the threshold decision on top.
//
// A MISSING OR UNREADABLE SAMPLE FAILS OPEN (admits) — the same posture {@link admissionBypassReason} already
// takes when the lane-pool root doesn't exist: a sampler outage must never itself wedge new dispatch. Each of
// the three conditions below contributes ONLY when its own data is present; `reason:'no-sample'` fires only
// when NONE of the three had anything to decide on.

/** Hold when the median `idle_pct` over the last {@link DEFAULT_LOAD_ADMISSION_WINDOW} `host.cpu.busy_pct`
 *  samples is below this. The observed baseline idle% p5 (across 3239 samples — see the card's own "## Evidence"
 *  section, `backlog/4343-load-cap-admits-on-instantaneous-load-average-which-our-own.md`) is 25.8, so 15 sits
 *  below every normal reading and above real saturation. Overridable via `WE_LOAD_ADMISSION_MIN_IDLE_PCT`. */
export const DEFAULT_LOAD_ADMISSION_MIN_IDLE_PCT = 15;

/** The env var a machine overrides {@link DEFAULT_LOAD_ADMISSION_MIN_IDLE_PCT} with. */
export const LOAD_ADMISSION_MIN_IDLE_PCT_ENV = 'WE_LOAD_ADMISSION_MIN_IDLE_PCT';

/** How many of the most recent `host.cpu.busy_pct` samples the idle-median is taken over. A 2-minute median
 *  (the host-sampler's own ~30s cadence × 4) absorbs a brief fork-storm dip without smoothing away real
 *  sustained saturation (per the card's own "## Evidence" section: a 2-minute median of `idle_pct < 15` held on
 *  0.7% of samples, vs. 7.5%–20% for the old single-sample `load1` rule). Overridable via
 *  `WE_LOAD_ADMISSION_WINDOW`. */
export const DEFAULT_LOAD_ADMISSION_WINDOW = 4;

/** The env var a machine overrides {@link DEFAULT_LOAD_ADMISSION_WINDOW} with. */
export const LOAD_ADMISSION_WINDOW_ENV = 'WE_LOAD_ADMISSION_WINDOW';

/** Check the LATEST `host.mem.pressure_level` at or above this (macOS warn is `2`). Warn can remain sticky
 *  after swap use, so levels 2/3 require low free memory or windowed swap growth (missing both fails closed).
 *  Critical (>=4) always holds. Overridable via `WE_LOAD_ADMISSION_MIN_PRESSURE_LEVEL`. */
export const DEFAULT_LOAD_ADMISSION_MIN_PRESSURE_LEVEL = 2;

/** The env var a machine overrides {@link DEFAULT_LOAD_ADMISSION_MIN_PRESSURE_LEVEL} with. */
export const LOAD_ADMISSION_MIN_PRESSURE_LEVEL_ENV = 'WE_LOAD_ADMISSION_MIN_PRESSURE_LEVEL';

/** The runaway BACKSTOP ratio (`load1 / cores`) — #4343's own, NEW knob, never the OLD `WE_LOAD_ADMISSION_
 *  MAX_PER_CORE` name (that name meant a much LOWER primary threshold, 1.5, before #4343 — reusing it here would
 *  let any machine that already has it set near 1.5 silently keep holding on ordinary fork-storm-inflated
 *  `load1`, reintroducing this very card's own bug for that one machine). Default 4: the #xupukxa cascade
 *  (~2.9) would already have shown up through idle% dropping, so this only needs to catch a saturation shape
 *  idle% alone might miss. Overridable via `WE_LOAD_ADMISSION_BACKSTOP_PER_CORE`. */
export const DEFAULT_LOAD_ADMISSION_BACKSTOP_PER_CORE = 4;

/** The env var a machine overrides the backstop ratio with — its OWN name, deliberately distinct from the
 *  pre-#4343 `WE_LOAD_ADMISSION_MAX_PER_CORE` (see {@link DEFAULT_LOAD_ADMISSION_BACKSTOP_PER_CORE}'s own doc
 *  comment for why reusing that name would be unsafe). */
export const LOAD_ADMISSION_BACKSTOP_PER_CORE_ENV = 'WE_LOAD_ADMISSION_BACKSTOP_PER_CORE';

/** The off switch: `WE_LOAD_ADMISSION=off` (or `0`/`false`/`no`) makes this gate always admit. Mirrors
 *  {@link ADMISSION_SWITCH_ENV} / {@link isAdmissionOff} exactly. */
export const LOAD_ADMISSION_SWITCH_ENV = 'WE_LOAD_ADMISSION';

/** Resolve the minimum idle% threshold from env, clamped to a sane range (0, 100] — a 0/negative/>100 value
 *  would hold never/always regardless of reality, a config bug, not a valid policy. Mirrors {@link resolveCap}. */
export function resolveLoadAdmissionMinIdlePct(env = process.env) {
  const n = Number(env?.[LOAD_ADMISSION_MIN_IDLE_PCT_ENV]);
  return Number.isFinite(n) && n > 0 && n <= 100 ? n : DEFAULT_LOAD_ADMISSION_MIN_IDLE_PCT;
}

/** Resolve the idle-median sample window from env, clamped to a sane minimum of 1 sample. */
export function resolveLoadAdmissionWindow(env = process.env) {
  const n = Number(env?.[LOAD_ADMISSION_WINDOW_ENV]);
  return Number.isInteger(n) && n >= 1 ? n : DEFAULT_LOAD_ADMISSION_WINDOW;
}

/** Resolve the minimum memory-pressure level from env, clamped to a sane integer minimum of 2 — macOS's own
 *  "normal" rung is `1`, and holding on `>= 1` would hold UNCONDITIONALLY (every sample is at least "normal"),
 *  which is a config bug, not a valid policy, so an override of exactly `1` is rejected back to the default
 *  (`2`, "warn") rather than honored. */
export function resolveLoadAdmissionMinPressureLevel(env = process.env) {
  const n = Number(env?.[LOAD_ADMISSION_MIN_PRESSURE_LEVEL_ENV]);
  return Number.isInteger(n) && n > 1 ? n : DEFAULT_LOAD_ADMISSION_MIN_PRESSURE_LEVEL;
}

/** Resolve the per-core load BACKSTOP ratio from env, clamped to a sane minimum > 0 (a 0/negative ratio would
 *  hold every tick unconditionally, which is a config bug, not a valid "always hold" policy — the explicit
 *  `WE_LOAD_ADMISSION=off` switch is the real way to disable this gate). Mirrors {@link resolveCap}. */
export function resolveLoadAdmissionBackstopPerCore(env = process.env) {
  const n = Number(env?.[LOAD_ADMISSION_BACKSTOP_PER_CORE_ENV]);
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_LOAD_ADMISSION_BACKSTOP_PER_CORE;
}

/** True when the explicit escape hatch is set. Mirrors {@link isAdmissionOff} exactly, own env var. */
export function isLoadAdmissionOff(env = process.env) {
  return /^(?:off|0|false|no)$/i.test(String(env[LOAD_ADMISSION_SWITCH_ENV] || ''));
}

/**
 * PURE decision (#4343): THREE INDEPENDENT conditions, each contributing only when its own data is present —
 * a signal with no data never fabricates a hold:
 *   1. **idle-low** — the MEDIAN of `idlePctSamples` (the last {@link DEFAULT_LOAD_ADMISSION_WINDOW} `idle_pct`
 *      readings) is below `minIdlePct` (default {@link DEFAULT_LOAD_ADMISSION_MIN_IDLE_PCT}).
 *   2. **mem-pressure** — the LATEST `pressureLevel` is `>= minPressureLevel` (default
 *      {@link DEFAULT_LOAD_ADMISSION_MIN_PRESSURE_LEVEL}, macOS "warn") with corroborating scarcity, or no
 *      readable free-memory data. Only level 2 can relax; every other level above 1 holds. Free percent uses latest available/total bytes;
 *      swap growth uses oldest/latest bytes in the sample window. Defaults: free <20% or swap growth >256 MB,
 *      from heavyAdmission.warnMinFreePct / warnSwapGrowthMb and WE_LOAD_ADMISSION_WARN_MIN_FREE_PCT /
 *      WE_LOAD_ADMISSION_WARN_SWAP_GROWTH_MB.
 *   3. **load-backstop** — `load1 / cores` is, on its own, above `backstopPerCore` (default
 *      {@link DEFAULT_LOAD_ADMISSION_BACKSTOP_PER_CORE}) — a much higher ratio than the OLD primary threshold,
 *      kept only as a runaway safety net idle% alone might miss.
 * Checked in that order; `reason` names whichever condition actually held (never more than one). When NONE of
 * the three had any data to decide on, this FAILS OPEN — `held:false`, `reason:'no-sample'` — the same posture
 * the old code took on a missing `load1`/`cores` reading, rather than ever guessing. The idle% reading embedded
 * in a held `reason` is FLOORED, never rounded — `Math.round` could display e.g. "15%" for a true 14.99% (which
 * reads as self-contradictory next to "(<15%)"); `Math.floor(x) <= x` always, so a floored display can never
 * read as satisfying the threshold it just failed.
 * @param {{idlePctSamples?:number[], pressureLevel?:number|null, freePct?:number|null, swapGrowthMb?:number|null, warnMinFreePct?:number, warnSwapGrowthMb?:number, load1?:number|null, cores?:number|null, minIdlePct?:number, minPressureLevel?:number, backstopPerCore?:number}} [o]
 * @returns {{held:boolean, idlePct:number|null, minIdlePct:number, pressureLevel:number|null, minPressureLevel:number, load1:number|null, cores:number|null, perCore:number|null, backstopPerCore:number, reason?:string}}
 */
export function loadAdmissionDecision({
  idlePctSamples = [], pressureLevel = null, load1 = null, cores = null,
  freePct = null, swapGrowthMb = null, warnMinFreePct, warnSwapGrowthMb,
  minIdlePct = DEFAULT_LOAD_ADMISSION_MIN_IDLE_PCT, minPressureLevel = DEFAULT_LOAD_ADMISSION_MIN_PRESSURE_LEVEL,
  backstopPerCore = DEFAULT_LOAD_ADMISSION_BACKSTOP_PER_CORE,
} = {}) {
  const idleNums = (Array.isArray(idlePctSamples) ? idlePctSamples : [])
    .map((value) => value == null ? NaN : Number(value)).filter(Number.isFinite);
  const idlePct = idleNums.length ? median(idleNums) : null;
  // `Number(null)` is `0`, not "absent" — a bare `Number()` coercion would turn a genuinely missing sample into
  // a false reading of zero (mirrors telemetry-machine.mjs#computeMachineNow's own `fallbackCores` guard).
  // `== null` catches both `null` and `undefined`.
  const pLevel = pressureLevel == null ? NaN : Number(pressureLevel);
  const l = load1 == null ? NaN : Number(load1);
  const c = cores == null ? NaN : Number(cores);
  const perCore = (Number.isFinite(l) && Number.isFinite(c) && c > 0) ? l / c : null;
  const pressure = decideMemoryPressure({ pressureLevel: pLevel, minPressureLevel, freePct, swapGrowthMb, warnMinFreePct, warnSwapGrowthMb });
  const base = {
    idlePct, minIdlePct,
    pressureLevel: Number.isFinite(pLevel) ? pLevel : null,
    minPressureLevel,
    load1: Number.isFinite(l) ? l : null,
    cores: (Number.isFinite(c) && c > 0) ? c : null,
    perCore, backstopPerCore,
    freePct: pressure.freePct, swapGrowthMb: pressure.swapGrowthMb,
    warnMinFreePct: pressure.warnMinFreePct, warnSwapGrowthMb: pressure.warnSwapGrowthMb,
  };
  if (idlePct != null && idlePct < minIdlePct) {
    return { held: true, ...base, reason: `cpu idle ${Math.floor(idlePct)}% (<${minIdlePct}%)` };
  }
  if (pressure.held) {
    return { held: true, ...base, reason: pressure.reason };
  }
  if (perCore != null && perCore > backstopPerCore) {
    return { held: true, ...base, reason: `load1 ${l.toFixed(2)}/${c} cores (${perCore.toFixed(2)} > backstop ${backstopPerCore})` };
  }
  if (idlePct == null && !Number.isFinite(pLevel) && perCore == null) {
    return { held: false, ...base, reason: 'no-sample' };
  }
  return { held: false, ...base };
}

/**
 * Read the host-sampler's LATEST load-admission inputs — a bounded tail read of today's (UTC-keyed) day file,
 * exactly like `telemetry-summary-io.mjs#readHostToday` already does for `machine.now`. `idle_pct` rides as an
 * ATTRIBUTE of `host.cpu.busy_pct` records (`telemetry.mjs`'s own header: the metric's `value` IS busy_pct,
 * `idle_pct`/`user_pct`/`sys_pct`/... are attributes of that SAME sample) — so this reads FULL records off the
 * tail, never just `{timestamp,value}` the way {@link extractSamplesByName} does, and takes the last `window`
 * of them by timestamp. A record whose `attributes.idle_pct` is absent (an older sampler build) falls back to
 * `100 - value` (value IS busy_pct) rather than being dropped.
 *
 * `load1` is ALSO the MEDIAN over the same `window`, never a single instantaneous sample — deliberately, not an
 * oversight (#4343 review finding): the card's own evidence is that the fork-storm daemons this fix targets
 * push `load1` into the 20s–60s range on the host, i.e. up to ~5/core — ABOVE the new backstop's default
 * ratio (4) — so an unwindowed backstop reading could still spuriously hold on the exact burst this card exists
 * to stop admitting on, even while idle%/pressure are comfortable. Medianing it exactly like idle% closes that
 * gap: a brief fork-storm spike is absorbed, a SUSTAINED runaway (the #xupukxa cascade this backstop exists to
 * catch) still shows up. `cores` is read as the single latest sample — a machine's logical core count does not
 * fluctuate sample to sample, so windowing it would add cost with no signal.
 *
 * A day with no host-sampler file yet reads as all-null/empty — {@link loadAdmissionDecision} then fails open,
 * never a read error. `root` defaults to the REAL shared telemetry root ({@link resolveHostRoot}) but is
 * overridable, same "injectable seam, real default" shape `readHostToday` itself already has.
 * @param {{root?:string, now?:Date, window?:number}} [o]
 * @returns {{idlePctSamples:number[], pressureLevel:number|null, load1:number|null, cores:number|null, freePct:number|null, swapGrowthMb:number|null}}
 */
export function readLatestLoad({ root = resolveHostRoot(), now = new Date(), window = DEFAULT_LOAD_ADMISSION_WINDOW } = {}) {
  const dayKey = utcDayKey(now);
  const { records } = readHostToday(root, dayKey);
  // A non-positive/non-integer `window` (never produced by `resolveLoadAdmissionWindow`'s own clamp, but this
  // function is exported and callable directly) falls back to the documented default rather than reading as
  // "no windowing" — an UNBOUNDED `slice(-0)` would silently take the WHOLE day's samples, surprising for what
  // reads as a numeric sample-count.
  const effectiveWindow = Number.isInteger(window) && window >= 1 ? window : DEFAULT_LOAD_ADMISSION_WINDOW;
  // ONE shared windowing step — sort oldest-to-newest by timestamp, keep only the last `effectiveWindow` — for
  // BOTH sample streams below, rather than two near-identical sort+slice call sites that could silently drift
  // apart (e.g. one keeping the window clamp, the other losing it in a future edit).
  const lastByWindow = (arr) => [...arr].sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()).slice(-effectiveWindow);
  const recentBusy = lastByWindow((Array.isArray(records) ? records : []).filter((r) => r && r.name === 'host.cpu.busy_pct'));
  const idlePctSamples = recentBusy
    .map((r) => {
      const fromAttr = r?.attributes?.idle_pct == null ? NaN : Number(r.attributes.idle_pct);
      if (Number.isFinite(fromAttr)) return fromAttr;
      const busyVal = r?.value == null ? NaN : Number(r.value);
      return Number.isFinite(busyVal) ? 100 - busyVal : NaN;
    })
    .filter(Number.isFinite);
  const load1Samples = lastByWindow(extractSamplesByName(records, 'host.cpu.load1'))
    .map((s) => Number(s.value))
    .filter(Number.isFinite);
  const memorySamples = (name) => lastByWindow(extractSamplesByName(records, `host.mem.${name}`)
    .filter(s => Number.isFinite(Date.parse(s.timestamp)))
    .map(s => ({ ...s, value: s.value == null ? NaN : Number(s.value) })));
  const latestMemory = (name) => {
    const value = latestValue(memorySamples(name));
    return Number.isFinite(value) && value >= 0 ? value : null;
  };
  const available = latestMemory('available_bytes') ?? latestMemory('free_bytes');
  const total = latestMemory('total_bytes');
  const swap = memorySamples('swap_used_bytes');
  const firstSwap = swap[0]?.value; const lastSwap = swap.at(-1)?.value;
  return {
    idlePctSamples,
    pressureLevel: latestValue(extractSamplesByName(records, 'host.mem.pressure_level')),
    load1: load1Samples.length ? median(load1Samples) : null,
    cores: latestValue(extractSamplesByName(records, 'host.cpu.count')),
    freePct: Number.isFinite(available) && available >= 0 && Number.isFinite(total) && total > 0 ? available / total * 100 : null,
    swapGrowthMb: swap.length >= 2 && Number.isFinite(firstSwap) && firstSwap >= 0 && Number.isFinite(lastSwap) && lastSwap >= 0
      ? (lastSwap - firstSwap) / (1024 * 1024) : null,
  };
}

/**
 * The full IO-shell decision: bypass (off switch / CI, mirroring {@link admissionBypassReason}'s own reasons)
 * else read-and-decide via {@link readLatestLoad} + {@link loadAdmissionDecision}. The one function
 * `tick-core.mjs`'s IO shell needs to shell (via the `load-status` CLI mode below) to get a load-admission
 * verdict — the pure core itself never touches fs/env directly (see tick-core.mjs's own pure/shell split).
 * A `minIdlePct`/`minPressureLevel`/`backstopPerCore`/`window` param OVERRIDES its env var for this one call —
 * but is validated through the EXACT SAME `resolveLoadAdmission*` clamp its env var would be, never a bare
 * `param ?? resolver(env)` passthrough: that shape lets a caller-supplied `NaN` (or an out-of-range-but-finite
 * value the resolver would reject from an env var) bypass the clamp entirely, silently disabling the check it
 * overrides instead of falling back to the default — exactly the bug class the `load-status` CLI's own
 * `--min-idle-pct=`/etc. overrides were fixed for (#4343 review). Routing a param through a COPY of `env` under
 * its real var name, then calling the one resolver that already owns that clamp, means there is exactly one
 * place per knob that decides what counts as valid, for BOTH an env var and a direct JS caller's param.
 * @param {{env?:NodeJS.ProcessEnv, minIdlePct?:number, minPressureLevel?:number, backstopPerCore?:number, window?:number, root?:string, now?:Date, kind?:string, shadow?:Function}} [o]
 * @returns {{held:boolean, idlePct:number|null, minIdlePct:number, pressureLevel:number|null, minPressureLevel:number, load1:number|null, cores:number|null, perCore:number|null, backstopPerCore:number, reason?:string, bypassed?:string}}
 */
export function resolveLoadAdmission({ env = process.env, minIdlePct, minPressureLevel, backstopPerCore, warnMinFreePct, warnSwapGrowthMb, window, root, now = new Date(), kind = 'build', shadow = shadowAdmission, mode, admitFn } = {}) {
  const effectiveEnv = { ...env };
  if (minIdlePct !== undefined) effectiveEnv[LOAD_ADMISSION_MIN_IDLE_PCT_ENV] = String(minIdlePct);
  if (minPressureLevel !== undefined) effectiveEnv[LOAD_ADMISSION_MIN_PRESSURE_LEVEL_ENV] = String(minPressureLevel);
  if (backstopPerCore !== undefined) effectiveEnv[LOAD_ADMISSION_BACKSTOP_PER_CORE_ENV] = String(backstopPerCore);
  if (window !== undefined) effectiveEnv[LOAD_ADMISSION_WINDOW_ENV] = String(window);
  // Environment is the operator's settings layer; function parameters can only tighten its resolved policy.
  const pressureSettings = loadMemoryPressureSettings({ env });
  for (const [leaf, value] of Object.entries({ warnMinFreePct, warnSwapGrowthMb })) {
    if (ADMISSION_VALID[leaf](value) && tightensWarn(leaf, value, pressureSettings[leaf])) {
      pressureSettings[leaf] = value;
      effectiveEnv[ADMISSION_ENV[leaf]] = String(value);
    }
  }
  const minIdle = resolveLoadAdmissionMinIdlePct(effectiveEnv);
  const minPressure = resolveLoadAdmissionMinPressureLevel(effectiveEnv);
  const backstop = resolveLoadAdmissionBackstopPerCore(effectiveEnv);
  const win = resolveLoadAdmissionWindow(effectiveEnv);
  const bypassed = (reason) => ({
    held: false, idlePct: null, minIdlePct: minIdle, pressureLevel: null, minPressureLevel: minPressure,
    load1: null, cores: null, perCore: null, backstopPerCore: backstop, bypassed: reason,
    freePct: null, swapGrowthMb: null, ...pressureSettings,
  });
  // The off/CI escape hatches read the REAL env only — never `effectiveEnv` — so a caller cannot accidentally
  // arm/disarm them by passing a knob param; those two switches have their own dedicated params were one ever
  // needed, deliberately not folded into this generic override list.
  if (isLoadAdmissionOff(env)) return bypassed('off');
  if (/^(?:true|1)$/i.test(String(env.CI || ''))) return bypassed('ci');
  const samples = readLatestLoad(root != null ? { root, now, window: win } : { now, window: win });
  const decision = loadAdmissionDecision({ ...samples, ...pressureSettings, minIdlePct: minIdle, minPressureLevel: minPressure, backstopPerCore: backstop });
  // x6nuodj (slice 3): the shared decision for `kind` DECIDES (`resourceGate.cutover` enforce, the default); the
  // telemetry rule above is the logged comparison. `shadow` mode keeps it deciding. Stale/missing snapshot = admit()'s
  // own rule (hold a heavy kind). The JSON contract keeps every field; `resourceAdmission` names what decided.
  let cutoverMode = mode;
  if (cutoverMode === undefined) { try { cutoverMode = loadResourceGateSettings({ env }).settings.cutover; } catch { cutoverMode = 'enforce'; } }
  const legacy = { admit: !decision.held, ...(decision.held ? { why: decision.reason } : { note: `admitted (idle ${decision.idlePct}%, load1 ${decision.load1})` }) };
  const cut = cutoverDecision({ gate: 'heavy-admission.load-status', kind, legacy, mode: cutoverMode, env: effectiveEnv, nowMs: now.getTime(),
    shadow: (args) => shadow({ gate: args.gate, kind: args.kind, oldVerdict: args.oldVerdict, oldReason: args.oldReason, env: effectiveEnv }),
    ...(admitFn ? { admitFn } : {}) });
  // R559: a gate-error refusal (no shared decision could be had in enforce mode) is decidedBy 'legacy' but must still
  // hold — never fall back to the telemetry rule's `held:false` (e.g. no-sample).
  if (cut.admit === false && cut.kind === 'gate-error') {
    return { ...decision, held: true, reason: `resource-admission: ${cut.why}`,
      resourceAdmission: { verdict: 'hold', reason: cut.why, decidedBy: 'legacy', legacyHeld: decision.held } };
  }
  if (cut.decidedBy !== 'admit') return decision;
  return { ...decision, held: !cut.admit, reason: cut.admit ? undefined : `resource-admission: ${cut.admission.verdict} — ${cut.admission.reason}`,
    resourceAdmission: { ...cut.admission, decidedBy: 'admit', legacyHeld: decision.held } };
}

/** The host-shared lock root for a checkout (lane or primary) — a sibling of every lane clone, never inside
 *  any one of them, so every lane on the host contends over the SAME slots. */
export function admissionLockRoot(checkoutRoot = process.cwd(), env = process.env, { ownCheckout = MODULE_CHECKOUT, exists = existsSync } = {}) {
  const derived = defaultPoolRoot(checkoutRoot, env);
  // verify-admission (2026-10-20) — a caller whose cwd/repo is outside the workspace (`~`, a temp dir) used to derive
  // a pool that does not exist (`/Users/.lanes`, `/.lanes`): `heavy-queue` then reported 0 held / 0 waiting while the
  // real pool was full, and `heavy-admission run` from such a cwd queued on a private, empty pool. When the derived
  // pool is absent, use the pool of the checkout this module runs from, if THAT one exists. Never under test (a test
  // must not reach the real pool by accident) and never over an explicit LANE_POOL_ROOT.
  if (!env.LANE_POOL_ROOT && !isUnderTest(env) && !exists(derived)) {
    const own = defaultPoolRoot(ownCheckout, env);
    if (own !== derived && exists(own)) return join(own, SUBDIR);
  }
  return join(derived, SUBDIR);
}

/** Point-in-time sandbox authority diagnosis. Only exclusively owned disposable entries are removed. */
export function sandboxPreflight({ root, mkdir = mkdirSync, rename = renameSync, remove = rmSync, random = randomUUID } = {}) {
  const result = { version: 1, root, success: false, operation: 'create-root', code: null, cleanupErrors: [] };
  const errorCode = error => [error.code, error.errno].find(value => typeof value === 'string' && value.trim() && value !== 'unknown') ?? null;
  let source = null;
  let destination = null;
  const reservePrivate = (parent, kind) => {
    for (let attempt = 0; attempt < 32; attempt++) {
      const path = join(parent, `.sandbox-preflight-${kind}-${random()}`);
      try { mkdir(path); return path; } catch (error) { if (error.code !== 'EEXIST') throw error; }
    }
    throw Object.assign(new Error('Disposable namespace exhausted; retry preflight with fresh reservations'), { code: 'EEXIST' });
  };
  let failed = false;
  try {
    mkdir(root, { recursive: true });
    result.operation = 'create-source';
    source = reservePrivate(root, 'source');
    result.operation = 'reserve-destination';
    const tombDir = join(root, '.gone');
    prepareTombDir(root, tombDir, { mkdir });
    destination = reservePrivate(tombDir, 'destination');
    result.operation = 'rename';
    rename(source, join(destination, 'probe'));
    source = null;
  } catch (error) { failed = true; result.code = errorCode(error); }
  for (const [path, operation] of [[source, 'remove-source'], [destination, 'remove-destination']]) {
    if (!path) continue;
    try { remove(path, { recursive: true, force: true }); }
    catch (error) { result.cleanupErrors.push({ operation, code: errorCode(error) }); }
  }
  if (!failed && result.cleanupErrors.length) {
    result.operation = 'remove'; result.code = result.cleanupErrors[0].code;
  } else if (!failed) { result.operation = 'complete'; result.success = true; }
  return result;
}

/** The synthetic per-slot "path" `file-locks.mjs` locks — slot identity is just its index. */
export function slotPath(i) {
  return `slot-${i}`;
}

// ── slot acquisition (thin orchestration over file-locks.mjs's existing primitives) ────────────────────

/**
 * Same-machine PID-liveness verdict (mirrors `file-locks-cli.mjs#probePidLiveness` — the layered, NEVER
 * primary, fast path: `kill(pid, 0)` throws ESRCH when no such process exists → provably 'dead'; succeeds →
 * 'alive' unless Linux /proc proves a zombie/dead state (PID reuse never proves the same owner);
 * a null/own/foreign-host pid is 'unknown' (TTL-only). Wired here, not left unwired, because #3461's long
 * `ADMISSION_LEASE_MINUTES` makes the TTL floor alone too slow to recover a genuinely crashed holder.
 * @param {number|null} pid  the CURRENT holder's pid (from its lock entry), or null if unknown
 * @param {number} selfPid   the caller's own pid — never probes/accelerates against itself
 * @param {(pid:number)=>string|null} [readStat] injectable Linux stat reader (default no-op off Linux)
 * @returns {'dead'|'alive'|'unknown'}
 */
export function probeSlotHolderLiveness(pid, selfPid, readStat) {
  return probePidLiveness(pid, selfPid, readStat);
}

/**
 * Try each of `cap` slots in order; return the first one `owner` wins (free, already-own, or a stale/dead
 * holder reclaimed) via `file-locks.mjs#reserve`. Non-blocking — one attempt across all slots. Probes the
 * CURRENT holder's PID liveness itself (via {@link probeSlotHolderLiveness}) for a slot it does not already
 * own, so a provably-dead same-machine holder is reclaimed immediately regardless of `leaseMinutes` — a
 * caller-supplied `pidLiveness` is no longer accepted, so this fast path can never be silently skipped by an
 * omitted argument the way `verify-lane.mjs`'s call site originally did.
 * @returns {{ ok:boolean, slot:number|null, cap:number, heldBy:Array<{slot:number,owner:string}> }}
 */
export function tryAcquireSlot({ lockRoot, cap, owner, nowMs, nowIso, pid = null, leaseMinutes = ADMISSION_LEASE_MINUTES, meta = null, slots = null, fsDeps = {} }) {
  const heldBy = [];
  const selfPid = Number.isInteger(pid) ? pid : process.pid;
  // Card xkyw1x4 — `slots` is the ORDERED list of slot indices this caller may take (`slotOrderFor`: a full
  // suite only the heavy slots `0…cap-1`; a short job the fast slots after them first, then the heavy ones).
  // Default: the `cap` heavy slots, in order (every pre-xkyw1x4 caller, and gh-throttle's own pool).
  const order = Array.isArray(slots) ? slots.filter((i) => Number.isInteger(i) && i >= 0) : Array.from({ length: cap }, (_, i) => i);
  for (const i of order) {
    const current = readLockEntry(lockRoot, slotPath(i));
    // Probe liveness whenever a slot is currently held — including a same-owner-string holder (the #3383
    // case); `probeSlotHolderLiveness` itself no-ops to 'unknown' when `current.pid === selfPid` (our own
    // slot), so it is always safe to call unconditionally here.
    const pidLiveness = current ? probeSlotHolderLiveness(current.pid, selfPid) : 'unknown';
    const r = reserve(lockRoot, slotPath(i), owner, nowMs, nowIso, selfPid, pidLiveness, leaseMinutes, meta, /* requireOwnProcess */ true, { ...fsDeps, tombDir: join(lockRoot, '.gone') });
    if (r.ok) return { ok: true, slot: i, cap, heldBy };
    heldBy.push({ slot: i, owner: r.heldBy });
  }
  return { ok: false, slot: null, cap, heldBy };
}

/**
 * Release whichever slot `owner` holds (idempotent — a no-op if it holds none). Scans rather than remembers
 * the slot index, so a caller that lost track of which slot it won (e.g. a fresh CLI invocation) can still
 * release cleanly.
 *
 * PID-DISAMBIGUATED BY DEFAULT (#3383 fix companion). Since two genuinely different real processes can now
 * legitimately hold two DIFFERENT slots under the SAME owner string (the lane path), a release must not just
 * match `owner` — it must release THIS caller's own slot, not a sibling process's. `pid` therefore defaults
 * to `process.pid`: an in-process caller releasing its own held slot (`runUnderAdmission`'s/`verify-lane.mjs`'s
 * `finally`) always resolves to itself, no code change needed at those call sites. Pass `pid: null` to opt
 * INTO the old, looser owner-only match — the deliberate escape hatch for the CLI's manual `release` mode,
 * where an operator's fresh invocation is by definition a different process than whichever one is stuck.
 * @param {number|null} [pid]  defaults to `process.pid`; pass `null` for an owner-only manual release.
 */
export function releaseOwnedSlot({ lockRoot, cap, owner, pid = process.pid, fastSlots = resolveSlotSpan({ ...loadAdmissionPolicy({ env: process.env }).settings, cap }) - cap }) {
  const selfPid = Number.isInteger(pid) ? pid : null;
  let ownerOnlyFallback = null;
  // Card xkyw1x4 — also scan the fast-lane slots after the heavy ones (a short job may hold one). Scanning an
  // index nobody uses (another pool, e.g. gh-throttle's) finds nothing and releases nothing.
  for (let i = 0; i < cap + fastSlots; i++) {
    const entry = readLockEntry(lockRoot, slotPath(i));
    if (!entry || entry.owner !== owner) continue;
    if (selfPid !== null && Number.isInteger(entry.pid) && entry.pid === selfPid) {
      recordReleasedHold(lockRoot, entry);
      releaseLockDir(lockRoot, slotPath(i));
      return { released: true, slot: i };
    }
    // An owner-matching slot we did not just confirm is ours by pid: keep it as a FALLBACK candidate only
    // when nothing about it actually contradicts us — either we have no pid of our own to check (the
    // deliberate `pid: null` manual/operator opt-in) or the entry itself never recorded a pid to compare
    // against (an untagged/legacy acquisition, or `tryAcquireSlot` called directly with no `pid`, as several
    // pre-#3383 tests still do). A slot that DOES carry a different real pid is provably a different real
    // process's slot and must never be picked here — that would just reintroduce this same bug in reverse.
    const safeFallback = selfPid === null || !Number.isInteger(entry.pid);
    if (safeFallback && ownerOnlyFallback === null) ownerOnlyFallback = i;
  }
  if (ownerOnlyFallback !== null) {
    recordReleasedHold(lockRoot, readLockEntry(lockRoot, slotPath(ownerOnlyFallback)));
    releaseLockDir(lockRoot, slotPath(ownerOnlyFallback));
    return { released: true, slot: ownerOnlyFallback };
  }
  return { released: false, slot: null };
}

/**
 * Refresh the lease of the slot THIS process holds (verify-admission). The slot lease (ADMISSION_LEASE_MINUTES)
 * used to be a fixed TTL with no refresh, so a gate still running past it lost its slot to the next waiter
 * (`reclaimDecision` reclaims an expired lease even when the holder is alive) and kept running UNSLOTTED and
 * invisible to `heavy-queue` - the cap stopped holding. An async holder (verify-lane spawns its gate with
 * `spawn`, not `execSync`) can heartbeat; its run is bounded separately by verify-lane's per-phase timeout, so a
 * refreshed lease can never keep a hung run's slot forever. Only a slot whose entry names this owner AND this
 * pid is refreshed (a sibling same-owner process's slot is never touched). Uses `heartbeatOwn`, which never
 * rewrites `lock.json`. Returns the refreshed slot index, or null when this process holds none.
 */
export function heartbeatOwnedSlot({ lockRoot, cap, owner, pid = process.pid, nowIso = new Date().toISOString(), fastSlots = resolveSlotSpan({ ...loadAdmissionPolicy({ env: process.env }).settings, cap }) - cap }) {
  for (let i = 0; i < cap + fastSlots; i++) {
    const entry = readLockEntry(lockRoot, slotPath(i));
    if (!entry || entry.owner !== owner || entry.pid !== pid) continue;
    // Residual (audited): the heartbeat file is keyed by owner, so a same-owner sibling that reclaimed this slot in
    // the instant between the read above and the write would get the refresh. Reclaiming needs THIS holder's lease
    // expired or its pid dead, and a live holder heartbeats every few minutes against a 60-min lease, so the window
    // cannot open while this process lives; the re-read below still reports the loss.
    if (!heartbeatOwn(lockRoot, slotPath(i), owner, nowIso)) return null;
    return readLockEntry(lockRoot, slotPath(i))?.pid === pid ? i : null;
  }
  return null;
}

/** Read-only snapshot of every slot's holder, for `status` / observability. */
export function heldSlots({ lockRoot, cap, fastSlots = 0 }) {
  const held = [];
  // `fastSlots` (card xkyw1x4): the heavy-admission pool's extra fast-lane slots, scanned after the heavy ones.
  for (let i = 0; i < cap + fastSlots; i++) {
    const entry = readLockEntry(lockRoot, slotPath(i));
    if (entry) held.push({ slot: i, owner: entry.owner, pid: entry.pid, heartbeatAt: entry.heartbeatAt, meta: entry.meta || null });
  }
  return held;
}

// ── waiting-intent markers — the OBSERVABLE queue (#3461 Done-when #2) ─────────────────────────────────
// A blocked caller writes ONE small marker before it starts polling and removes it the moment it wins a slot
// (or gives up). `tick-core.mjs` reads these (via `status`) and surfaces a `waiting-for-capacity` note per
// entry — never folded into #3451's after-the-fact call-visibility telemetry (a live pollable queue is a
// different signal from an access log), and it clears itself for free: nothing persists a "was waiting" fact
// past the marker's removal, so a freed slot silently un-surfaces the note on the very next tick.

function waitingDir(lockRoot) {
  return join(lockRoot, WAITING_SUBDIR);
}

function waitingFile(lockRoot, owner) {
  // Reuse file-locks.mjs's own stable id derivation so an owner string with path-unsafe characters (a lane's
  // absolute clone path) still yields a flat, filesystem-safe filename.
  return join(waitingDir(lockRoot), `${lockIdSafe(owner)}.json`);
}

// Local, tiny — pulling in `lockIdFor` from file-locks.mjs would work too, but that hashes to a 16-char id
// that erases which owner a marker belongs to when a human lists the directory by hand; this keeps the lane
// number legible (the owner strings this module receives are short: a lane path's basename or an explicit
// `--owner=`) while still stripping path separators.
function lockIdSafe(owner) {
  const flat = String(owner).replace(/[^a-zA-Z0-9._-]/g, '_');
  // Card xkyw1x4 — a plain `.slice(0, 128)` made two long owners that share a 128-char prefix (two lanes under a
  // deep pool root, e.g. a temp dir) write ONE marker file: the second waiter overwrote the first, and whichever
  // finished first deleted the other's marker. Keep short ids unchanged; give a long one a hash of the full owner.
  if (flat.length <= 128) return flat || 'unknown';
  return `${flat.slice(0, 100)}-${createHash('sha1').update(String(owner)).digest('hex').slice(0, 16)}`;
}

/** Mark `owner` as waiting for a slot. Best-effort — a write failure never blocks the caller's retry loop. */
export function markWaiting({ lockRoot, owner, lane = null, num = null, nowIso, pid = null, repo = null, kind = null, priority = null, priorityReason = null }) {
  try {
    mkdirSync(waitingDir(lockRoot), { recursive: true });
    // `pid` + `host` + `repo` (xaipsbs) are what the stale-waiter reap reads to prove the owner is gone.
    // Markers written before they existed carry none of them; the reap falls back to the lane lease for those.
    // `kind` (card xkyw1x4) — which queue lane this waiter ranks in, and what `queue-status` costs it at.
    // `priority` (main-fix-queue-priority) — only a non-normal class is written; a marker without one ranks as P3.
    const cls = priority && priority !== 'P3' ? { priority, ...(priorityReason ? { priorityReason } : {}) } : {};
    const body = { owner: String(owner), lane, num, requestedAt: nowIso, pid: Number.isInteger(pid) ? pid : null, host: hostname(), repo, ...(kind ? { kind } : {}), ...cls };
    writeFileSync(waitingFile(lockRoot, owner), JSON.stringify(body, null, 2) + '\n', 'utf8');
  } catch { /* best-effort — the wait itself must never fail on a marker write */ }
}

/** Clear `owner`'s waiting marker (idempotent — a no-op if absent). */
export function clearWaiting({ lockRoot, owner }) {
  try { unlinkSync(waitingFile(lockRoot, owner)); } catch { /* already gone, or never written */ }
}

/** List every live waiting marker. Tolerant of a corrupt entry (skipped, never thrown). */
export function listWaiting(lockRoot) {
  let names;
  try { names = readdirSync(waitingDir(lockRoot)); } catch { return []; }
  const out = [];
  for (const name of names) {
    if (!name.endsWith('.json')) continue;
    try {
      const raw = readFileSync(join(waitingDir(lockRoot), name), 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && parsed.owner) out.push(parsed);
    } catch { /* corrupt marker — skip, never surface as a phantom waiter */ }
  }
  return out;
}

// ── stale-waiter reap (xaipsbs) ─────────────────────────────────────────────────────────────────────────
// A waiter killed hard (SIGKILL, a closed terminal, a crashed host) never reaches the `finally` that clears
// its marker, so the marker sits in `waiting/` forever and `tick-core.mjs` keeps reporting a phantom
// `waiting-for-capacity` note. Four such markers (2026-09-04 and 2026-09-14) were found in the live pool on
// 2026-09-21. The next admission attempt removes them; `status` counts them; `reap` previews and `--apply`s.

/** Every marker file with its parsed body. Corrupt files are returned with `marker: null`. */
function listWaitingFiles(lockRoot) {
  let names;
  try { names = readdirSync(waitingDir(lockRoot)); } catch { return []; }
  const out = [];
  for (const name of names) {
    if (!name.endsWith('.json')) continue;
    const file = join(waitingDir(lockRoot), name);
    let marker = null;
    try { marker = JSON.parse(readFileSync(file, 'utf8')); } catch { /* corrupt — reported as such */ }
    out.push({ file, marker });
  }
  return out;
}

/** The checkout a marker belongs to: its `repo` field, else its owner with any `#<pid>` suffix removed. */
export function waiterRepo(marker) {
  if (marker && typeof marker.repo === 'string' && marker.repo) return marker.repo;
  return String((marker && marker.owner) || '').replace(/#\d+$/, '');
}

/** Read a lane clone's lease marker, or null when there is none (or it is unreadable). */
export function readLaneLease(repo) {
  try { return JSON.parse(readFileSync(join(repo, '.git', LEASE_FILENAME), 'utf8')); } catch { return null; }
}

/**
 * Should this waiting marker be reaped? Pure over its seams. Reap needs BOTH: older than `ttlMs`, AND the
 * owner provably gone. "Gone" is read from the best evidence the marker has, in this order:
 *   1. a `pid` recorded on THIS host: dead → gone; alive → kept (it may be a long custom wait).
 *   2. the owner is a lane clone (`…/lane-N`): no live lease → gone; a live lease acquired AFTER the marker
 *      was written → gone (the lane has been handed to someone else since, so this waiter is not its holder);
 *      a live lease older than the marker → kept.
 *   3. no pid and not a lane (an old primary-checkout marker) → kept: nothing proves the owner is gone.
 * @returns {{ reap:boolean, reason:string }}
 */
export function classifyWaiter(marker, { nowMs, ttlMs = WAITING_TTL_MINUTES * 60_000, host = hostname(), pidLiveness = (pid) => probeSlotHolderLiveness(pid, process.pid), readLease = readLaneLease } = {}) {
  if (!marker || typeof marker !== 'object') return { reap: true, reason: 'corrupt' };
  const at = Date.parse(marker.requestedAt);
  const ageMs = Number.isNaN(at) ? Infinity : nowMs - at;
  if (ageMs < ttlMs) return { reap: false, reason: 'fresh' };
  if (Number.isInteger(marker.pid) && (!marker.host || marker.host === host)) {
    const live = pidLiveness(marker.pid);
    if (live === 'dead') return { reap: true, reason: 'pid-dead' };
    if (live === 'alive') return { reap: false, reason: 'pid-alive' };
  }
  const repo = waiterRepo(marker);
  if (/^lane-\d+$/.test(basename(repo))) {
    const lease = readLease(repo);
    if (!lease || isLeaseStale(lease, nowMs)) return { reap: true, reason: 'no-lease' };
    const leasedAt = Date.parse(lease.acquiredAt);
    if (!Number.isNaN(at) && !Number.isNaN(leasedAt) && leasedAt > at) return { reap: true, reason: 'lease-newer' };
    return { reap: false, reason: 'lease-live' };
  }
  return { reap: false, reason: 'owner-unknown' };
}

/**
 * Find (and with `apply`, remove) every stale waiting marker. Each removal is appended to `reaped.jsonl`
 * beside the slots so `status` can report how many were reaped. Never throws.
 * @returns {{ reaped:Array<object>, kept:Array<object> }}
 */
export function reapStaleWaiters({ lockRoot, nowMs = Date.now(), ttlMs = WAITING_TTL_MINUTES * 60_000, apply = false, ...seams }) {
  const reaped = [];
  const kept = [];
  for (const { file, marker } of listWaitingFiles(lockRoot)) {
    const verdict = isDeadOwnerWaiter(marker, seams)
      ? { reap: true, reason: 'pid-dead' }
      : classifyWaiter(marker, { nowMs, ttlMs, ...seams });
    const row = { owner: marker && marker.owner, lane: marker && marker.lane, requestedAt: marker && marker.requestedAt, reason: verdict.reason };
    if (!verdict.reap) { kept.push(row); continue; }
    if (apply) {
      try { unlinkSync(file); } catch { continue; /* raced with its own clear, or unwritable — not reaped */ }
      try { appendFileSync(join(lockRoot, REAP_LOG), JSON.stringify({ ...row, reapedAt: new Date(nowMs).toISOString() }) + '\n', 'utf8'); } catch { /* best-effort */ }
    }
    reaped.push(row);
  }
  return { reaped, kept };
}

/** How many markers the reap has removed so far, and the most recent one. */
export function reapHistory(lockRoot) {
  let lines = [];
  try { lines = readFileSync(join(lockRoot, REAP_LOG), 'utf8').split('\n').filter(Boolean); } catch { /* none yet */ }
  let last = null;
  try { last = lines.length ? JSON.parse(lines[lines.length - 1]) : null; } catch { /* corrupt tail */ }
  return { count: lines.length, last };
}

// ── MECHANICAL FAIRNESS — first-come-first-served slot admission (#3383 card xb0iuxq) ─────────────────────
// Until now `acquireSlotBlocking` let ANY blocked poller win a slot the instant `tryAcquireSlot` found one
// free — "try slot-0, then slot-1, …, poll every 2s" has no notion of arrival order, so a job that started
// waiting a minute ago can lose a freed slot to one that started waiting a second ago, purely on which
// poller's 2s timer happened to land first. Live-observed 2026-09-25: a `check:standards` waiter on lane-16
// waited 47+ minutes while several newer jobs each took a slot ahead of it. The liveness + lease-TTL reclaim
// mechanism above (`tryAcquireSlot`/`reclaimDecision`) is UNCHANGED — this only adds a queueing DISCIPLINE in
// front of it: a poller may attempt `tryAcquireSlot` at all only when it is the OLDEST LIVE waiter, by
// `requestedAt`, ignoring any marker that is dead or stale. A solo/uncontended caller (no other live marker
// exists) is always "oldest" and pays no new cost.
//
// LIVENESS FOR RANKING IS NOT {@link classifyWaiter}'S REAP VERDICT — an independent review of the first cut
// of this fix (PR #2692) caught a real starvation regression: `classifyWaiter`'s `ageMs < ttlMs` ⇒ `'fresh'`
// shortcut skips the pid-liveness probe ENTIRELY for any marker younger than {@link WAITING_TTL_MINUTES}
// (30min) — appropriate for REAPING (removing stale debris is conservative on purpose), but wrong for RANKING
// who may attempt a slot next. A waiter that writes its marker and is then SIGKILLed/host-crashed before
// winning a slot (never reaching its own `finally`'s `clearWaiting` — the exact scenario {@link
// reapStaleWaiters}'s own header cites as observed 4x in 2.5 weeks) leaves a marker that is FRESH by the clock
// but DEAD by pid — and under the naive "just reuse classifyWaiter's verdict" version, that dead marker still
// ranked oldest/live for up to 30 minutes, blocking every other live waiter from even ATTEMPTING a completely
// free slot (strictly worse than pre-fix behaviour, which had no ranking gate at all). {@link
// isOldestLiveWaiter} therefore probes pid-liveness directly, independent of age, for every marker recording a
// same-host pid — a provably-dead pid is excluded from ranking immediately, never after waiting out the TTL —
// and otherwise still defers to {@link classifyWaiter} (no lease / TTL-stale-with-no-evidence) for every case
// pid-liveness alone cannot decide.

/**
 * Does this waiting marker count as a genuinely live waiter for queue ORDER (ranking, and the `heavy-queue`
 * report's wait projection)? False when {@link classifyWaiter} would reap it, or — even while it is still
 * fresh — when its recorded pid on THIS host is provably dead (the section header above says why). One rule,
 * shared by {@link isOldestLiveWaiter} and `heavy-queue`, so the report never counts a waiter the queue skips.
 * @returns {boolean}
 */
export function isRankableWaiter(marker, {
  nowMs, ttlMs = WAITING_TTL_MINUTES * 60_000,
  pidLiveness = (pid) => probeSlotHolderLiveness(pid, process.pid), host = hostname(), ...seams
} = {}) {
  if (!marker || typeof marker !== 'object') return false;
  // Same-host pid, independent of the marker's age: a provably-dead owner never ranks as live.
  if (Number.isInteger(marker.pid) && (!marker.host || marker.host === host) && pidLiveness(marker.pid) === 'dead') return false;
  return !classifyWaiter(marker, { nowMs, ttlMs, host, pidLiveness, ...seams }).reap;
}

/** Positive same-host evidence permits removal at any age; unknown liveness never does. */
export function isDeadOwnerWaiter(marker, {
  host = hostname(), pidLiveness = (pid) => probeSlotHolderLiveness(pid, process.pid),
} = {}) {
  return !!marker && Number.isInteger(marker.pid)
    && (!marker.host || marker.host === host) && pidLiveness(marker.pid) === 'dead';
}

/**
 * Is `owner` the one waiter currently permitted to attempt a slot? True when either nobody else holds a live
 * waiting marker (including `owner`'s own — a caller that has not yet written one, or whose write raced,
 * defaults to eligible rather than wedging), or `owner`'s own marker is the earliest live `requestedAt`. Ties
 * (identical timestamps) break on `owner` string so the ranking is deterministic rather than depending on
 * directory-listing order. Pure over the markers it is handed by {@link listWaiting}, filtered through {@link
 * isRankableWaiter} (see the section header above for why this cannot simply reuse {@link classifyWaiter}'s
 * age-gated reap verdict).
 * @param {{lockRoot:string, owner:string, nowMs:number, ttlMs?:number, pidLiveness?:(pid:number)=>('dead'|'alive'|'unknown'), host?:string}} o
 * @returns {boolean}
 */
export function isOldestLiveWaiter({ lockRoot, owner, nowMs, ttlMs = WAITING_TTL_MINUTES * 60_000, kind = undefined, priorityMode = 'enforce', ...seams }) {
  // Card xkyw1x4 — THE FAST LANE. With a `kind`, rank only against waiters in the SAME queue lane: a short job is
  // never behind a full-suite waiter, and first-come-first-served (#2692) still holds inside each lane. A marker
  // with no `kind` (written by older code) ranks in the slow lane. Without a `kind`: one global queue, as before.
  const lane = kind === undefined ? null : queueLaneOf(normalizeKind(kind));
  const rankable = listWaiting(lockRoot).filter((m) => isRankableWaiter(m, { nowMs, ttlMs, ...seams }));
  // main-fix-queue-priority — a red-main repair (P0) may take any slot, so it ranks in ONE queue across both lanes,
  // ahead of every other waiter; FCFS still orders the P0 waiters among themselves. While a live P0 waits, nobody
  // else attempts. `priorityMode: 'off'` ignores the markers' class (today's FCFS).
  if (priorityMode === 'enforce') {
    const p0 = rankable.filter((m) => waiterPriorityClass(m) === 'P0');
    const self = rankable.find((m) => m.owner === owner);
    if (self && waiterPriorityClass(self) === 'P0') return oldestOwner(p0) === owner;
    if (p0.some((m) => m.owner !== owner)) return false;
  }
  const live = rankable.filter((m) => lane === null || queueLaneOf(normalizeKind(m.kind)) === lane);
  if (live.length === 0) return true;
  return oldestOwner(live) === owner;
}

/** The owner of the earliest `requestedAt` marker (ties on owner name), or null for none. */
function oldestOwner(markers) {
  if (markers.length === 0) return null;
  return [...markers].sort((a, b) => {
    const at = Date.parse(a.requestedAt), bt = Date.parse(b.requestedAt);
    const an = Number.isNaN(at) ? Infinity : at, bn = Number.isNaN(bt) ? Infinity : bt;
    return an !== bn ? an - bn : String(a.owner).localeCompare(String(b.owner));
  })[0].owner;
}

// ── the blocking wait primitive a heavy-command call site uses ─────────────────────────────────────────

let admissionPolicyLogged = false;

/**
 * Poll for a free slot until one is won or the hard `ceilingMs` elapses (xhlriy2, #3383). A waiter never runs
 * unslotted merely because time has passed while a slot holder is alive: each failed {@link tryAcquireSlot}
 * attempt already reclaims a slot the instant every holder is provably dead or lease-expired (via the PID
 * fast-path + lease-TTL floor above), so as long as this loop keeps losing, at least one holder is still alive
 * with an unexpired lease. While blocked it logs a periodic "still waiting" line every {@link
 * STILL_WAITING_LOG_MS} — plain observability, not a give-up signal. Only `ceilingMs` (default {@link
 * DEFAULT_ADMISSION_CEILING_MS}) defers callers that support re-queuing; others keep waiting. Explicit
 * onTimeout=run permits an unslotted run. FCFS ranking still applies at the ceiling.
 * Host overload defers re-queueable callers immediately. Mandatory callers poll until load drops or
 * host.maxWaitMs elapses (default 15 minutes), then proceed through normal slot admission. Interactive
 * operators bypass the host-load check. The host wait never permits bypassing occupied slots.
 * WE_HEAVY_ADMISSION=off is checked before touching the lock root and returns a disabled pass-through.
 * heavy-run-wait — `waitMs` (> 0, only with `canDefer`) is a re-queueable caller's own wait budget: instead of
 * deferring at once on host load, it keeps re-checking load (jittered sleeps) and the slot queue until admitted or
 * the budget elapses, then defers exactly as before. Its waiting marker stays in place the whole time, so it keeps
 * its first-come-first-served position. The budget is capped at `ceilingMs`, its expiry is checked BEFORE each slot
 * attempt and before the ceiling, and it only ever ends in a deferral: it never runs unslotted (whatever onTimeout
 * says), never bypasses the load gate, and never lengthens the ceiling. One progress line per {@link RUN_WAIT_PROGRESS_MS}.
 * @param {object} opts
 * @param {string} opts.lockRoot
 * @param {number} opts.cap
 * @param {string} opts.owner
 * @param {string|null} [opts.lane]
 * @param {number} [opts.pollMs]
 * @param {number} [opts.ceilingMs]        hard give-up ceiling; defaults to {@link DEFAULT_ADMISSION_CEILING_MS}
 * @param {number} [opts.stillWaitingLogMs]  periodic log cadence; defaults to {@link STILL_WAITING_LOG_MS}
 * @param {number} [opts.leaseMinutes]
 * @param {(msg:string)=>void} [opts.log]  defaults to `process.stderr.write` — injectable for tests
 * @param {object} [opts.env]              defaults to `process.env` — injectable for tests
 * @param {() => number} [opts.now]         defaults to Date.now
 * @param {(ms:number) => Promise<void>} [opts.sleep]  defaults to a real timer
 * @returns {Promise<{ ok:boolean, slot:number|null, timedOut:boolean, waitedMs:number, disabled?:boolean, ceilingHit?:boolean, deferred?:boolean }>}
 */
export async function acquireSlotBlocking({
  lockRoot, cap, owner, lane = null, num = null, repo = null, kind = null, command = null, holder = holderLabel(process.argv),
  pollMs = DEFAULT_POLL_MS, ceilingMs = DEFAULT_ADMISSION_CEILING_MS, leaseMinutes = ADMISSION_LEASE_MINUTES,
  stillWaitingLogMs = STILL_WAITING_LOG_MS,
  pid = process.pid, now = () => Date.now(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
  log = (m) => process.stderr.write(m), env = process.env,
  policy = loadAdmissionPolicy({ env }), canDefer = false, readResourceSnapshot = readSnapshot,
  hostAdmission = (o) => env[ADMISSION_HELD_ENV] === '1'
    ? { admitted: true, reason: 'host admission already held' } : hostLoadAdmission(o),
  interactive = !!process.stdin.isTTY, waitMs = 0, waitSource = 'standard', random = Math.random, location = null, fsDeps = {}, ...seams
}) {
  if (isAdmissionOff(env)) return { ok: false, slot: null, timedOut: false, disabled: true, waitedMs: 0 };
  // heavy-run-wait — a wait budget applies only to a caller that would otherwise defer; anything else is unchanged.
  // The ceiling still caps it: a budget never waits past `ceilingMs`, and since the budget expiry is checked before the
  // ceiling, a budgeted caller only ever DEFERS there — never takes the onTimeout=run unslotted fallback (Codex audit).
  // A ceiling that is not a positive number (0 / negative / NaN) never shrinks or disables the budget (2nd audit).
  const ceilingCap = Number.isFinite(ceilingMs) && ceilingMs > 0 ? ceilingMs : Infinity;
  const budgetMs = canDefer && Number.isFinite(waitMs) && waitMs > 0 ? Math.max(1, Math.floor(Math.min(waitMs, ceilingCap))) : 0;
  const budgetSrc = `wait budget ${budgetMs}ms (${waitSource})`;
  if (budgetMs > 0) stillWaitingLogMs = Math.min(stillWaitingLogMs, RUN_WAIT_PROGRESS_MS);

  if (!admissionPolicyLogged && (policy.ignored?.length || policy.invalid?.length)) {
    admissionPolicyLogged = true;
    log(formatAdmissionPolicy(policy) + '\n');
  }
  const { onTimeout } = policy.settings;
  const src = `onTimeout=${onTimeout} (${policy.sources.onTimeout ?? 'standard'})`;
  const startedAt = now();
  // Card xkyw1x4 — the command KIND decides the queue lane and which slots may be taken (fast lane).
  // Item 100 — a missing / `other` kind is re-derived from the command or the acquiring script; `other` that
  // survives is a truly unknown command, and the command / holder are recorded with the hold.
  const jobKind = refineKind(kind, { command, holder, env });
  // main-fix-queue-priority — the admission class, from the dispatcher's session env and the lane lease as it is
  // NOW. A red-main repair is P0 on the delivery-priority scale: next free slot, heavy or fast, ahead of all others.
  const priority = policy.settings.priority ?? ADMISSION_POLICY_STANDARD.priority;
  const prioritySrc = `priority.mode=${priority.mode} (${policy.sources?.['priority.mode'] ?? 'standard'})`;
  let waiterLease = null;
  try { const leaseRepo = repo ?? repoOfOwner(owner); if (leaseRepo) waiterLease = (seams.readLease || readLaneLease)(leaseRepo); } catch { /* best-effort */ }
  const cls = classifyWaiterPriority({
    purpose: waiterLease?.purpose ?? null, session: waiterLease?.session ?? null, holder: waiterLease?.holder ?? null,
    envSession: clipIdentity(env?.[HOLD_SESSION_ENV]),
  }, priority);
  if (cls.class === 'P0') {
    log(`heavy-command admission: red-main repair — class P0 (${cls.reason}; matched ${cls.matched.field}=${cls.matched.value} by /${cls.matched.pattern}/) ranks ahead of every other waiter and may take any free slot, heavy or fast [${prioritySrc}]\n`);
  }
  // xaipsbs — every admission attempt first clears stale waiters, so debris never outlives the next caller.
  reapStaleWaiters({ lockRoot, nowMs: startedAt, apply: true, ...seams });
  // MECHANICAL FAIRNESS (#3383 card xb0iuxq) — mark BEFORE the first attempt, not only after it fails, so
  // even this caller's very first, otherwise-uncontended attempt is ranked against whoever else is ALREADY
  // waiting: a caller landing behind an older live waiter must never cut in front of it just because
  // `tryAcquireSlot` itself would have won a slot for it. A caller with no contention (the common case) still
  // succeeds with zero wait below — `isOldestLiveWaiter` reports it "oldest" (nothing else live to rank
  // against) on its very first check.
  markWaiting({ lockRoot, owner, lane, num, pid, repo, kind: jobKind, nowIso: new Date(startedAt).toISOString(),
    priority: cls.class, priorityReason: cls.class === 'P0' ? cls.reason : null });
  let lastLoggedAt = startedAt;
  let ceilingChecked = false;
  let yieldLogged = false;
  let hostPolicyLogged = false;
  let hostWaitStartedAt = null;
  let hostMaxWaitMs = DEFAULT_HOST_MAX_WAIT_MS;
  let hostWaitSource = 'standard';
  let hostLoadBypassed = false;
  let admissionWaitReason = 'none';
  let lastProgressAt = startedAt;
  try {
    for (;;) {
      let attempt = now();
      const host = hostLoadBypassed ? { admitted: true } : hostAdmission({ env, interactive, log: (m) => {
        if (!hostPolicyLogged) { log(`${m}\n`); hostPolicyLogged = true; }
      } });
      if (!host.admitted) {
        admissionWaitReason = 'host-load';
        // A slow rejected host check counts against the budget too (3rd audit): re-read the clock. Budget mode only.
        if (canDefer && budgetMs > 0) attempt = now();
        const waited = attempt - startedAt;
        if (canDefer && budgetMs > 0 && waited < budgetMs) {
          // heavy-run-wait — re-check host load after a jittered sleep; the waiting marker keeps our queue position.
          if (attempt - lastProgressAt >= RUN_WAIT_PROGRESS_MS) {
            log(`heavy-command admission: waiting for host load after ${Math.round(waited / 1000)}s: ${host.reason}; ${Math.round((budgetMs - waited) / 1000)}s of ${budgetSrc} left\n`);
            lastProgressAt = attempt;
          }
          await sleep(Math.max(1, Math.min(budgetMs - waited, RUN_WAIT_HOST_POLL_MS + Math.floor(random() * RUN_WAIT_HOST_POLL_MS))));
          continue;
        }
        if (canDefer) {
          log(`heavy-command admission deferred: ${host.reason}${budgetMs > 0 ? ` — gave up after waiting ${Math.round(waited / 1000)}s (${budgetSrc})` : ''}\n`);
          return { ok: false, slot: null, timedOut: false, deferred: true, waitedMs: attempt - startedAt, reason: host.reason };
        }
        if (hostWaitStartedAt === null) {
          hostWaitStartedAt = attempt;
          try {
            const hostPolicy = loadHostOverloadSettings({ env, log: (m) => log(`${m}\n`) });
            hostMaxWaitMs = hostPolicy.settings.host.maxWaitMs;
            hostWaitSource = hostPolicy.sources['host.maxWaitMs'];
          } catch (e) {
            // A broken policy must not turn a mandatory gate into a crash or an unbounded wait.
            hostWaitSource = 'standard fallback';
            log(`heavy-command admission: host wait policy unavailable (${e.message}); using default\n`);
          }
          log(`heavy-command admission: host.maxWaitMs=${hostMaxWaitMs} (${hostWaitSource})\n`);
        }
        const remaining = hostMaxWaitMs - (attempt - hostWaitStartedAt);
        if (remaining > 0) {
          log(`heavy-command admission: waiting for host load: ${host.reason}; ${remaining}ms remaining [host.maxWaitMs=${hostMaxWaitMs} (${hostWaitSource})]\n`);
          await sleep(Math.min(pollMs, remaining));
          continue;
        }
        hostLoadBypassed = true;
        log(`heavy-command admission: proceeding despite host load: ${host.reason}; mandatory caller reached host.maxWaitMs=${hostMaxWaitMs} (${hostWaitSource}); still requires a free slot\n`);
      }
      // A host check can take real time (macOS memory reads spawn a subprocess): re-read the clock so the expiry
      // check and the slot attempt below never use a stale timestamp (2nd audit). Budget mode only.
      if (budgetMs > 0) attempt = now();
      // heavy-run-wait — budget expiry is checked BEFORE the slot attempt (no late admission) and BEFORE the ceiling
      // (so a budgeted caller never reaches the onTimeout=run fallback): the budget ends in a DEFERRAL only.
      if (budgetMs > 0 && attempt - startedAt >= budgetMs) {
        log(`⚠ heavy-command admission-deferred: no slot after waiting ${Math.round((attempt - startedAt) / 1000)}s (cap=${cap}, ${budgetSrc}) — NOT running unslotted; the caller re-queues (exit ${ADMISSION_DEFERRED_EXIT})\n`);
        return { ok: false, slot: null, timedOut: true, deferred: true, waitBudgetHit: true, waitedMs: attempt - startedAt };
      }
      reapStaleWaiters({ lockRoot, nowMs: attempt, apply: true, ...seams });
      let snapshot = null;
      if (policy.settings.fastScale?.maxSlots > policy.settings.fastSlots) {
        try { snapshot = readResourceSnapshot(); } catch { snapshot = null; }
      }
      const fastSlots = resolveEffectiveFastSlots({ policy: policy.settings, waiting: listWaiting(lockRoot), snapshot, nowMs: attempt });
      const slotOrder = slotOrderFor(jobKind, cap, fastSlots, cls.class);
      const atCeiling = !ceilingChecked && attempt - startedAt >= ceilingMs;
      // Fairness holds at the ceiling too: only the oldest live waiter of its lane tries (a dead or lease-expired
      // holder is reclaimed by that attempt, so the ceiling never needs an unranked grab that cuts the queue).
      if (isOldestLiveWaiter({ lockRoot, owner, nowMs: attempt, kind: jobKind, priorityMode: priority.mode, ...seams })) {
        const nowIso = new Date(attempt).toISOString();
        // `meta` carries the kind + acquire time so the release can record the hold duration by kind.
        // Card xmh9mtr — WHO holds it is fixed here, at acquire (env first, then the lane lease as it is NOW);
        // reading it at release mis-attributes a lane whose lease was reaped or re-leased meanwhile.
        const identity = resolveHoldIdentity({ env, repo: repo ?? repoOfOwner(owner), readLease: seams.readLease });
        const meta = { kind: jobKind, acquiredAt: nowIso, lane: lane ?? null, ...(command ? { command: String(command).slice(0, 200) } : {}), ...(holder ? { holder } : {}), ...(location ? { location } : {}), ...identity, ...(cls.class !== 'P3' ? { priority: cls.class } : {}) };
        const r = tryAcquireSlot({ lockRoot, cap, owner, nowMs: attempt, nowIso, pid, leaseMinutes, meta, slots: slotOrder, fsDeps });
        if (r.ok) {
          const admittedAt = now();
          recordAdmissionWait({ lockRoot, kind: jobKind, waitMs: Math.max(0, admittedAt - startedAt), route: 'local',
            waitReason: admissionWaitReason, owner, lane, at: new Date(admittedAt).toISOString() });
          if (cls.class === 'P0') log(`heavy-command admission: red-main repair admitted — class P0, slot ${r.slot}, after ${Math.round((attempt - startedAt) / 1000)}s [${prioritySrc}]\n`);
          return { ok: true, slot: r.slot, timedOut: false, waitedMs: attempt - startedAt };
        }
      } else if (!yieldLogged && cls.class !== 'P0' && priority.mode === 'enforce') {
        const repair = listWaiting(lockRoot).find((m) => waiterPriorityClass(m) === 'P0' && m.owner !== owner);
        if (repair) {
          yieldLogged = true;
          log(`heavy-command admission: yielding to red-main repair waiter ${repair.lane ? `lane ${repair.lane}` : repair.owner} (class P0) [${prioritySrc}]\n`);
        }
      }
      if (admissionWaitReason === 'none') admissionWaitReason = 'cap-full';
      if (atCeiling) {
        ceilingChecked = true;
        const m = Math.round(ceilingMs / 60_000);
        const result = { ok: false, slot: null, timedOut: true, ceilingHit: true, waitedMs: attempt - startedAt };
        if (onTimeout === 'run' && budgetMs === 0) { // a budgeted caller never takes the unslotted fallback
          log(`⚠⚠ heavy-command admission: HARD CEILING of ${m}m exceeded waiting for capacity (cap=${cap}) — a slot holder may be wedged; proceeding unslotted. Escape hatch: WE_HEAVY_ADMISSION=off. [${src}]\n`);
          return result;
        }
        if (canDefer) {
          log(`⚠ heavy-command admission-deferred: no slot after ${m}m (cap=${cap}, every holder alive) — NOT running unslotted; the caller re-queues (exit ${ADMISSION_DEFERRED_EXIT}) [${src}]\n`);
          return { ...result, deferred: true };
        }
        log(`heavy-command admission: still queued past the ${m}m ceiling (cap=${cap}) — this caller cannot defer, so it keeps waiting; never runs unslotted [${src}]\n`);
      }
      if (attempt - lastLoggedAt >= stillWaitingLogMs) {
        log(budgetMs > 0
          ? `heavy-command admission: still waiting for a free slot (cap=${cap}) after ${Math.round((attempt - startedAt) / 1000)}s; ${Math.round((budgetMs - (attempt - startedAt)) / 1000)}s of ${budgetSrc} left, then defer (exit ${ADMISSION_DEFERRED_EXIT}).\n`
          : `heavy-command admission: still waiting for a free slot (cap=${cap}) after ${Math.round((attempt - startedAt) / 60_000)}m — every held slot's holder still appears alive; will ${onTimeout === 'run' ? 'proceed unslotted' : 'defer'} at the ${Math.round(ceilingMs / 60_000)}m ceiling.\n`);
        lastLoggedAt = attempt;
      }
      await sleep(budgetMs > 0 ? Math.max(1, Math.min(pollMs + Math.floor(random() * pollMs / 2), budgetMs - (now() - startedAt))) : pollMs);
    }
  } finally {
    clearWaiting({ lockRoot, owner });
  }
}

// ── hold durations + the queue baseline (card xkyw1x4) ──────────────────────────────────────────────────
// Every release of a slot whose entry carries `meta.kind` (written by {@link acquireSlotBlocking}) appends ONE
// line to `durations.jsonl` beside the slots: `{kind, ms, lane, repo, at}`. {@link readStandardMinutes} turns the
// tail of that log into the rolling typical time per kind. Best-effort on both sides: a write failure never
// fails a release, and an unreadable log reads as "no samples" (the seeds apply).

const WAITS_LOG = 'waits.jsonl';

/** One row per acquired local or remote slot, beside the unchanged hold-duration ledger. Never throws. */
export function recordAdmissionWait({ lockRoot, kind, waitMs, route, waitReason = 'none', owner = null, lane = null, at = new Date().toISOString() }) {
  if (!Number.isFinite(waitMs) || waitMs < 0 || !['local', 'remote'].includes(route)) return false;
  try {
    mkdirSync(lockRoot, { recursive: true });
    appendFileSync(join(lockRoot, WAITS_LOG), JSON.stringify({ at, kind: normalizeKind(kind), waitMs: Math.round(waitMs), route, waitReason, owner, lane }) + '\n', 'utf8');
    return true;
  } catch { return false; }
}

/** Pure nearest-rank summary. Accepts JSONL or parsed rows; malformed and out-of-window rows are ignored.
 * Empty samples have null percentiles, so missing evidence is never reported as a zero wait.
 * If several causes blocked an admission, the row records host-load in preference to local capacity.
 */
export function summarizeRecentWaits(rows, { windowMinutes = 60, nowMs = Date.now() } = {}) {
  if (!Number.isFinite(windowMinutes) || windowMinutes <= 0) windowMinutes = 60;
  const samples = { local: [], remote: [] };
  for (let row of typeof rows === 'string' ? rows.split('\n') : rows ?? []) {
    try {
      if (typeof row === 'string') row = JSON.parse(row);
      const at = typeof row?.at === 'string' ? Date.parse(row.at) : NaN;
      if (!Number.isFinite(at) || at < nowMs - windowMinutes * 60_000 || at > nowMs
        || !['local', 'remote'].includes(row?.route) || !Number.isFinite(row.waitMs) || row.waitMs < 0) continue;
      samples[row.route].push(row.waitMs);
    } catch { /* corrupt lines do not hide valid admissions */ }
  }
  const summarize = values => {
    values.sort((a, b) => a - b);
    const rank = p => values.length ? values[Math.ceil(p * values.length) - 1] : null;
    return { count: values.length, p50Ms: rank(0.5), p90Ms: rank(0.9) };
  };
  return { windowMinutes, ...summarize([...samples.local, ...samples.remote]),
    byRoute: { local: summarize(samples.local), remote: summarize(samples.remote) } };
}

/** Ledger IO stays outside the pure summary; missing/unreadable evidence yields an empty sample. */
export function readRecentWaits(lockRoot, options) {
  let rows = '';
  try { rows = readFileSync(join(lockRoot, WAITS_LOG), 'utf8'); } catch { /* best effort telemetry */ }
  return summarizeRecentWaits(rows, options);
}

const DURATIONS_LOG = 'durations.jsonl';
/** Keep the log bounded: once it passes this many lines, the next append rewrites it to the newest half. */
export const DURATIONS_LOG_MAX_LINES = 2000;

/** Append one hold-duration record. Never throws. */
export function recordHoldDuration({ lockRoot, kind, ms, lane = null, repo = null, at = new Date().toISOString(), dispatchKind = null, session = null, leaseAcquiredAt = null, command = null, holder = null, runId = null, priority = null }) {
  if (!Number.isFinite(ms) || ms < 0) return false;
  const file = join(lockRoot, DURATIONS_LOG);
  try {
    mkdirSync(lockRoot, { recursive: true });
    appendFileSync(file, JSON.stringify({
      kind: normalizeKind(kind), ms: Math.round(ms), lane, repo, at,
      ...(dispatchKind != null ? { dispatchKind } : {}),
      ...(session != null ? { session } : {}),
      ...(leaseAcquiredAt != null ? { leaseAcquiredAt } : {}),
      ...(runId != null ? { runId } : {}),
      ...(command ? { command } : {}),
      ...(holder ? { holder } : {}),
      ...(priority ? { priority } : {}),
    }) + '\n', 'utf8');
    const lines = readFileSync(file, 'utf8').split('\n').filter(Boolean);
    if (lines.length > DURATIONS_LOG_MAX_LINES) writeFileSync(file, lines.slice(-Math.floor(DURATIONS_LOG_MAX_LINES / 2)).join('\n') + '\n', 'utf8');
    return true;
  } catch { return false; }
}

/** The hold that is being released, recorded by kind. Only entries this card's code wrote (with `meta.kind`)
 *  are recorded — an older holder's kind is unknown, and a guess would poison the typical value. */
function recordReleasedHold(lockRoot, entry, nowMs = Date.now()) {
  const kind = entry?.meta?.kind;
  if (!kind) return;
  const started = Date.parse(entry.meta.acquiredAt || entry.heartbeatAt);
  if (Number.isNaN(started)) return;
  const repo = repoOfOwner(entry.owner);
  const m = entry.meta;
  // Card xmh9mtr — the identity captured at acquire wins; the release-time lease is only the fallback for an
  // entry written before that capture existed (or one acquired with neither env nor a lease).
  let lease = null;
  if (!m.session) { try { if (repo) lease = readLaneLease(repo); } catch { /* lease metadata is best-effort */ } }
  const fromLease = holdIdentityFromLease(lease);
  recordHoldDuration({
    lockRoot, kind, ms: nowMs - started, lane: m.lane ?? null, repo, at: new Date(nowMs).toISOString(),
    dispatchKind: m.dispatchKind ?? (m.session ? null : fromLease.dispatchKind ?? null),
    session: m.session ?? fromLease.session ?? null,
    leaseAcquiredAt: m.leaseAcquiredAt ?? (m.session ? null : fromLease.leaseAcquiredAt ?? null),
    runId: m.runId ?? null,
    command: m.command ?? null, holder: m.holder ?? null, priority: m.priority ?? null,
  });
}

/** Env a dispatcher sets so its worker's heavy holds carry a stable identity even with no live lane lease. */
export const HOLD_SESSION_ENV = 'WE_HEAVY_SESSION';
export const HOLD_DISPATCH_KIND_ENV = 'WE_HEAVY_DISPATCH_KIND';
export const HOLD_RUN_ID_ENV = 'WE_HEAVY_RUN_ID';

/**
 * The advisory trace tags a remote slot marker carries (caller, lane, PR). `markerContent` drops any tag the marker
 * reader would reject, so a boundary value here (ppid 0, an empty or overlong session) can never make a marker unreadable.
 */
export function buildMarkerTags({kind, env, lease, argv = [], ppid = process.ppid}) {
  const cleanTag = value => typeof value === 'string' && value.trim() && !/[\x00-\x1f\x7f]/.test(value) ? value.trim().slice(0, 200) : undefined;
  const session = cleanTag(env?.[HOLD_SESSION_ENV]) ?? cleanTag(lease?.session);
  const cmd = basename(String(argv[0] ?? '').trim().split(/\s+/)[0]).replace(/[\x00-\x1f\x7f\\]/g, '').slice(0, 40);
  const lane = Number.isSafeInteger(lease?.lane) && lease.lane >= 0 ? lease.lane : cleanTag(lease?.lane);
  const prValue = lease?.pr ?? lease?.prNumber ?? env?.WE_PR_NUMBER ?? env?.PR_NUMBER;
  const pr = /^[1-9]\d*$/.test(String(prValue ?? '')) && Number.isSafeInteger(Number(prValue)) ? Number(prValue) : undefined;
  return {caller: {...(kind ? {kind} : {}), ...(session ? {session} : {}), ppid, ...(cmd ? {cmd} : {})},
    ...(lane !== undefined ? {lane} : {}), ...(pr !== undefined ? {pr} : {})};
}

const clipIdentity = (v) => { const s = String(v ?? '').trim(); return s ? s.slice(0, 200) : null; };

/** `{session, dispatchKind, leaseAcquiredAt}` from a lane lease, each omitted when absent. Pure. */
function holdIdentityFromLease(lease) {
  if (!lease) return {};
  const session = clipIdentity(lease.holder || lease.session);
  const dispatchKind = classifyDispatchKind(lease);
  return {
    ...(session ? { session } : {}),
    ...(dispatchKind ? { dispatchKind } : {}),
    ...(lease.acquiredAt ? { leaseAcquiredAt: String(lease.acquiredAt) } : {}),
  };
}

/**
 * Card xmh9mtr — the identity a hold is recorded under, resolved at ACQUIRE. An explicit dispatcher identity
 * ({@link HOLD_SESSION_ENV} + {@link HOLD_DISPATCH_KIND_ENV} + {@link HOLD_RUN_ID_ENV}) wins: an external
 * (Codex/agy) probation build's lane lease can be reaped seconds after acquire, so the lease alone is not
 * enough. Otherwise the lane's lease as it stands now. Never throws; an unknown identity is `{}`.
 */
export function resolveHoldIdentity({ env = process.env, repo = null, readLease = readLaneLease } = {}) {
  const session = clipIdentity(env?.[HOLD_SESSION_ENV]);
  if (session) {
    const dispatchKind = clipIdentity(env?.[HOLD_DISPATCH_KIND_ENV]) || classifyDispatchKind({ session });
    const runId = clipIdentity(env?.[HOLD_RUN_ID_ENV]);
    return { session, ...(dispatchKind ? { dispatchKind } : {}), ...(runId ? { runId } : {}) };
  }
  let lease = null;
  try { if (repo) lease = (readLease || readLaneLease)(repo); } catch { /* best-effort */ }
  return holdIdentityFromLease(lease);
}

/** Parsed duration records, oldest first. Corrupt lines are skipped. */
export function readHoldDurations(lockRoot) {
  let raw = '';
  try { raw = readFileSync(join(lockRoot, DURATIONS_LOG), 'utf8'); } catch { return []; }
  const out = [];
  for (const line of raw.split('\n')) {
    if (!line) continue;
    try { const r = JSON.parse(line); if (r && Number.isFinite(r.ms)) out.push(r); } catch { /* corrupt line */ }
  }
  return out;
}

/** The rolling typical minutes per kind (+ where each came from: `rolling` n samples, or the `seed`). */
export function readStandardMinutes(lockRoot) {
  return typicalMinutes(readHoldDurations(lockRoot));
}

/** A slot owner is `<repo>` (verify-lane) or `<repo>#<pid>` (the `run` wrapper) — the repo part. */
function repoOfOwner(owner) {
  return String(owner || '').replace(/#\d+$/, '') || null;
}

/** Resolve the max projected wait (minutes) from env, clamped to > 0. */
export function resolveQueueMaxWaitMinutes(env = process.env) {
  const n = Number(env?.[QUEUE_MAX_WAIT_ENV]);
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_QUEUE_MAX_WAIT_MINUTES;
}

/** True when the queue-time gate is switched off (`WE_QUEUE_ADMISSION=off|0|false|no`). */
export function isQueueAdmissionOff(env = process.env) {
  return /^(?:off|0|false|no)$/i.test(String(env?.[QUEUE_ADMISSION_SWITCH_ENV] || ''));
}

/**
 * Every lane lease under the pool root (`<pool>/<repo-pool>/lane-N/.git/.lane-lease`), as `{repo, lease}`.
 * The heavy-admission root is host-wide (`<pool>/.admission/heavy`), so every repo pool's lanes feed it.
 */
export function readPoolLeases(poolRoot) {
  const out = [];
  let pools = [];
  try { pools = readdirSync(poolRoot, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith('.')).map((d) => d.name); } catch { return out; }
  for (const pool of pools) {
    let lanes = [];
    try { lanes = readdirSync(join(poolRoot, pool)).filter((n) => /^lane-\d+$/.test(n)); } catch { continue; }
    for (const lane of lanes) {
      const repo = join(poolRoot, pool, lane);
      const lease = readLaneLease(repo);
      if (lease) out.push({ repo, lease });
    }
  }
  return out;
}

/**
 * THE QUEUE BASELINE — everything already on its way to the heavy slots, in slot-minutes, plus what a caller
 * needs to cost new dispatches against it (`createQueueBudget` in `./heavy-queue-projection.mjs`). Split by
 * queue lane (PR #2707 operator decision): heavy demand over the `cap` heavy slots, short demand (short holders /
 * waiters + every pending dispatch) over the fast slots + the heavy slots no heavy job holds or waits for.
 * `projectedWaitMinutes` is the SHORT-lane wait — what a new dispatch's checks would see; `heavyWaitMinutes` is
 * what a new full suite would see.
 *   • held:    each held slot's kind (its `meta.kind`; `other` for a holder written by older code) and elapsed time;
 *   • waiting: each LIVE waiter ({@link isRankableWaiter} — the same rule the FCFS ranking uses) and its kind;
 *   • pending: each lane leased by a recognised dispatched session (`classifyDispatchKind`) within the last
 *     `arrivalWindowMinutes`, that is not holding or waiting yet and has not already finished a hold since its
 *     lease began — costed at its dispatch kind's expected demand.
 * Read-only: never reaps, never writes. `WE_QUEUE_ADMISSION=off` → `{bypassed:'off'}` and
 * `CI` → `{bypassed:'ci'}`, both of which every consumer treats as "admit everything".
 * @param {{lockRoot:string, cap:number, nowMs?:number, env?:object, arrivalWindowMinutes?:number,
 *   readLeases?:(poolRoot:string)=>Array<{repo:string, lease:object}>, isLiveWaiter?:Function}} o
 */
export function resolveQueueBaseline({
  lockRoot, cap, nowMs = Date.now(), env = process.env, arrivalWindowMinutes = DEFAULT_ARRIVAL_WINDOW_MINUTES,
  readLeases = readPoolLeases, isLiveWaiter = isRankableWaiter, checkoutRoot,
}) {
  const maxWaitMinutes = resolveQueueMaxWaitMinutes(env);
  const settings = loadAdmissionPolicy({ env, checkoutRoot }).settings;
  const fastSlots = settings.fastSlots;
  const base = { slots: cap + fastSlots, heavySlots: cap, fastSlots, maxWaitMinutes, arrivalWindowMinutes, observedAt: new Date(nowMs).toISOString() };
  if (isQueueAdmissionOff(env)) return { ...base, bypassed: 'off' };
  if (/^(?:true|1)$/i.test(String(env?.CI || ''))) return { ...base, bypassed: 'ci' };

  const { minutes: standardMinutes, source: standardSource } = readStandardMinutes(lockRoot);
  const durations = readHoldDurations(lockRoot);
  const { minutes: dispatchMinutes, source: dispatchSource } = typicalDispatchMinutes(durations);
  const prepareAdmission = resolvePrepareAdmission(env);
  const held = heldSlots({ lockRoot, cap, fastSlots: resolveSlotSpan({ ...settings, cap }) - cap }).map((h) => {
    const startedIso = h.meta?.acquiredAt || h.heartbeatAt;
    const started = Date.parse(startedIso);
    return {
      slot: h.slot, kind: normalizeKind(h.meta?.kind), repo: repoOfOwner(h.owner), lane: h.meta?.lane ?? null,
      elapsedMinutes: Number.isNaN(started) ? 0 : Math.round(((nowMs - started) / 60_000) * 100) / 100,
    };
  });
  const waiting = listWaiting(lockRoot)
    .filter((m) => isLiveWaiter(m, { nowMs }))
    .map((m) => ({ kind: normalizeKind(m.kind), repo: waiterRepo(m), lane: m.lane ?? null, requestedAt: m.requestedAt }));

  const busyRepos = new Set([...held.map((h) => h.repo), ...waiting.map((w) => w.repo)].filter(Boolean));
  const windowMs = arrivalWindowMinutes * 60_000;
  const pending = [];
  let leases = [];
  try { leases = readLeases(poolRootOf(lockRoot)) || []; } catch { leases = []; }
  for (const { repo, lease } of leases) {
    const acquired = Date.parse(lease?.acquiredAt);
    if (Number.isNaN(acquired) || nowMs - acquired > windowMs || nowMs < acquired) continue;
    if (isLeaseStale(lease, nowMs)) continue;
    if (busyRepos.has(repo)) continue; // already counted as held / waiting
    // Already ran (and finished) a heavy command since this lease began → it has arrived; not pending.
    if (durations.some((d) => d.repo === repo && Date.parse(d.at) >= acquired)) continue;
    const dispatchKind = classifyDispatchKind(lease);
    if (!dispatchKind) continue;
    const demandMinutes = dispatchDemandMinutes(dispatchKind, { standardMinutes, dispatchMinutes, prepareAdmission });
    if (demandMinutes <= 0) continue;
    pending.push({
      repo, lane: (/lane-(\d+)$/.exec(repo) || [])[1] ?? null, dispatchKind, purpose: lease.purpose ?? null,
      session: lease.session ?? null, ageMinutes: Math.round(((nowMs - acquired) / 60_000) * 10) / 10, demandMinutes,
    });
  }

  const backlog = queueBacklog({ held, waiting, pending, standardMinutes });
  const lanes = laneProjection({
    heavySlots: cap, fastSlots, heavyBacklogMinutes: backlog.heavyBacklogMinutes, shortBacklogMinutes: backlog.shortBacklogMinutes,
    heldHeavyCount: backlog.heldHeavyCount, waitingHeavyCount: backlog.waitingHeavyCount,
  });
  return {
    ...base, standardMinutes, standardSource, dispatchMinutes, dispatchSource, prepareAdmission,
    heldRemainingMinutes: backlog.heldRemainingMinutes, waitingMinutes: backlog.waitingMinutes, pendingMinutes: backlog.pendingMinutes,
    backlogMinutes: backlog.backlogMinutes,
    heavyBacklogMinutes: backlog.heavyBacklogMinutes, shortBacklogMinutes: backlog.shortBacklogMinutes,
    heldHeavyCount: backlog.heldHeavyCount, waitingHeavyCount: backlog.waitingHeavyCount,
    freeHeavySlots: lanes.freeHeavySlots, shortCapacity: lanes.shortCapacity,
    heavyWaitMinutes: lanes.heavyWaitMinutes,
    projectedWaitMinutes: lanes.shortWaitMinutes,
    held: backlog.held, waiting: backlog.waiting, pending,
  };
}

/**
 * The one-call live baseline for a checkout (the fix / ci-heal daemons and the tick IO shell use this): lock root
 * + cap from the admission policy, then {@link resolveQueueBaseline}. FAILS OPEN — any read error returns `{bypassed:'error'}`.
 * The pool root is `guardedPoolRoot`'s: inside a vitest worker with no `LANE_POOL_ROOT` override it throws, so a
 * test that forgot to inject a baseline admits everything instead of reading the real host queue.
 */
export function resolveLiveQueueBaseline({ checkoutRoot = process.cwd(), env = process.env, nowMs = Date.now() } = {}) {
  try {
    return resolveQueueBaseline({ lockRoot: join(guardedPoolRoot(checkoutRoot, env), SUBDIR), cap: resolveCap(env, checkoutRoot), nowMs, env, checkoutRoot });
  } catch (e) {
    return { bypassed: 'error', error: String((e && e.message) || e).split('\n')[0] };
  }
}

// ── status — what `tick-core.mjs` reads for the `waiting-for-capacity` note ────────────────────────────

export function admissionStatus({ lockRoot, cap, nowMs = Date.now(), fastSlots = 0, ...reapSeams }) {
  // `fastSlots` (card xkyw1x4): the heavy-admission CLI passes its fast-lane slots so they show as held / free;
  // other pools on these primitives (gh-throttle) have none.
  const held = heldSlots({ lockRoot, cap, fastSlots });
  const waiting = listWaiting(lockRoot).filter((marker) => isRankableWaiter(marker, { nowMs, ...reapSeams }));
  // xaipsbs — `reaped` is what the reap has removed so far; `staleWaiting` is what it WOULD remove right now.
  const staleWaiting = reapStaleWaiters({ lockRoot, nowMs, apply: false, ...reapSeams }).reaped.length;
  const heavyHeld = held.filter((h) => h.slot < cap).length;
  return {
    cap, fastSlots, heldCount: held.length, freeCount: Math.max(0, cap + fastSlots - held.length),
    heavyFreeCount: Math.max(0, cap - heavyHeld), fastFreeCount: Math.max(0, fastSlots - (held.length - heavyHeld)),
    held, waiting, staleWaiting, reaped: reapHistory(lockRoot),
  };
}

/**
 * Why the wrapper should NOT queue this command, or null to queue it (xaipsbs). Pure over `env` + `poolExists`.
 *   • `held` — an outer wrapper (or `verify-lane.mjs`) already holds a slot for this work;
 *   • `ci`   — `CI=true`/`1`: a CI runner is its own machine and has no host pool;
 *   • `off`  — `WE_HEAVY_ADMISSION=off|0|false`, the explicit switch;
 *   • `no-pool` — the lane-pool root does not exist (a fresh clone, a VM with no pool), so there is nothing
 *     to share and nothing to create.
 */
export function admissionBypassReason({ env = process.env, poolExists = true } = {}) {
  if (env[ADMISSION_HELD_ENV] === '1') return 'held';
  if (/^(?:true|1)$/i.test(String(env.CI || ''))) return 'ci';
  if (isAdmissionOff(env)) return 'off'; // xhlriy2 — same switch/regex acquireSlotBlocking now checks directly
  if (!poolExists) return 'no-pool';
  return null;
}

/** The pool root a lock root lives under (`<pool>/.admission/heavy` → `<pool>`). */
export function poolRootOf(lockRoot) {
  return dirname(dirname(lockRoot));
}

// ── run-under-admission — general-purpose wrapper, WITH the #3621 container hook built in ─────────────────
//
// This is the minimal general-purpose "acquire a slot → run a command → release" wrapper this module did not
// yet have on `main` as of this POC (a fuller version exists on the separate, still-unmerged
// `lane/mechanical-dispatcher` integration branch — #3383's own finding — landing here independently rather
// than waiting on that branch, since main needed a real entry point for THIS item's container work today; the
// two will need reconciling, likely a straightforward union, whenever that branch merges).
//
// The `exec` seam is exactly what makes the #3621 heavy-command-pool container POC possible: by default it
// runs `command` on the HOST (`execSync`, unchanged behaviour), but a caller can inject
// `scripts/lib/container-exec.mjs#execContainerized` instead — same acquire/execute/release sequencing, the
// command now runs inside a real, CPU/memory-capped Apple `container` instance. See that module's own header
// for exactly what is (and is not yet) proven to work this way.

/**
 * Run `command` synchronously in the FOREGROUND, admitted through the SAME capacity semaphore this module's
 * `acquire`/`release` CLI modes already use. A queue timeout defers by default: exit 75 without executing.
 * Explicit onTimeout=run permits an unslotted command with a warning.
 * @param {object} opts
 * @param {string} opts.lockRoot
 * @param {number} opts.cap
 * @param {string} opts.owner
 * @param {string|null} [opts.lane]
 * @param {string|null} [opts.num]
 * @param {number} [opts.ceilingMs]        hard give-up ceiling passed to {@link acquireSlotBlocking} (xhlriy2)
 * @param {number} [opts.leaseMinutes]
 * @param {string} opts.command            the shell command to run (already shell-quoted by the CLI)
 * @param {string} [opts.cwd]              defaults to process.cwd()
 * @param {(cmd:string, opts:object)=>void} [opts.exec]  defaults to `execSync` — injectable; #3621's
 *   container POC passes `container-exec.mjs#execContainerized` here instead
 * @param {(msg:string)=>void} [opts.log]  defaults to `process.stderr.write` — injectable for tests
 * @param {object} [opts.env]              defaults to `process.env` — injectable for tests
 * @param {() => number} [opts.now]
 * @param {(ms:number) => Promise<void>} [opts.sleep]
 * @returns {Promise<{ exitCode:number, admission:object }>}
 */
// A child killed by a signal has status null: report the shell convention 128+signal so callers' infrastructure-failure
// guards see a killed runner, never a plain test failure (exit 1).
function childExitCode(e) {
  if (Number.isFinite(e && e.status)) return e.status;
  const n = e && typeof e.signal === 'string' ? osConstants.signals[e.signal] : undefined;
  return Number.isInteger(n) ? 128 + n : 1;
}

const defaultExec = (cmd, o) => execSync(cmd, o);

/**
 * Run `command` under a hard run ceiling that kills its WHOLE process group (the shell plus vitest and its workers), so a
 * timed-out run cannot outlive the wrapper while the caller restores a mutated tree. An injected `exec` (tests, the
 * container hook) keeps its own seam and gets a plain exec timeout. Rejects with `code:'ETIMEDOUT'` on expiry.
 */
function execWithRunCeiling(command, opts, ceilingMs, exec) {
  if (exec !== defaultExec) {
    return Promise.resolve().then(() => exec(command, { ...opts, timeout: ceilingMs, killSignal: 'SIGKILL' }));
  }
  return new Promise((resolveRun, rejectRun) => {
    // An inherited exec `timeout` (the fast-run limit) must not reach spawn: its SIGTERM hits only the shell. Both limits
    // are enforced through the group kill instead, so the effective ceiling is the smaller of the two.
    const { timeout: inheritedTimeout, killSignal: _ks, ...spawnOpts } = opts;
    const effectiveMs = inheritedTimeout > 0 ? Math.min(ceilingMs, inheritedTimeout) : ceilingMs;
    const child = spawn('/bin/sh', ['-c', command], { ...spawnOpts, detached: true });
    const killGroup = () => { try { process.kill(-child.pid, 'SIGKILL'); } catch { try { child.kill('SIGKILL'); } catch { /* gone */ } } };
    // Independent parent-death protection: a SIGKILLed wrapper runs no handlers, so a tiny watchdog outside the group
    // kills the group when the wrapper is gone or the deadline passes. It is local to this process, never part of the argv.
    const watchdog = spawn(process.execPath, ['-e',
      'const [g,p,ms]=process.argv.slice(1).map(Number);const end=Date.now()+ms;const k=()=>{try{process.kill(-g,"SIGKILL")}catch{}};'
      + 'const i=setInterval(()=>{let alive=true;try{process.kill(p,0)}catch{alive=false}if(!alive||Date.now()>end){k();process.exit(0)}},500);',
      String(child.pid), String(process.pid), String(effectiveMs + 5000)], { detached: true, stdio: 'ignore' });
    watchdog.unref();
    let expired = false;
    const timer = setTimeout(() => { expired = true; killGroup(); }, effectiveMs);
    const forward = (sig) => () => { killGroup(); process.exit(128 + (sig === 'SIGINT' ? 2 : sig === 'SIGHUP' ? 1 : 15)); };
    const sigs = ['SIGTERM', 'SIGINT', 'SIGHUP'].map((sig) => [sig, forward(sig)]);
    for (const [sig, h] of sigs) process.once(sig, h);
    const done = () => { clearTimeout(timer); try { watchdog.kill('SIGKILL'); } catch { /* gone */ } for (const [sig, h] of sigs) process.removeListener(sig, h); };
    child.on('error', (e) => { done(); rejectRun(e); });
    child.on('exit', (code, signal) => {
      done();
      if (expired) { killGroup(); return rejectRun(Object.assign(new Error('run ceiling exceeded'), { code: 'ETIMEDOUT', status: null })); }
      if (code === 0) return resolveRun();
      return rejectRun(Object.assign(new Error(`Command failed: ${command}`), { status: code ?? undefined, signal }));
    });
  });
}

export async function runUnderAdmission({
  lockRoot, cap, owner, lane = null, num = null, repo = null, ceilingMs = DEFAULT_ADMISSION_CEILING_MS, leaseMinutes = ADMISSION_LEASE_MINUTES,
  kind = null, command, cwd = process.cwd(), exec = defaultExec, log = (m) => process.stderr.write(m),
  now = () => Date.now(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
  bypass = null, env = process.env, policy = loadAdmissionPolicy({ env }), waitMs = 0, waitSource = 'standard', location = null,
  runCeilingMs = 0, hostAdmission, requireAdmission = false, fsDeps = {},
}) {
  if (wholeSuiteRefused({ command, policy, env, log })) return { exitCode: 125 };
  // The child always runs with the re-entrancy flag, so anything it runs that is itself wrapped passes through.
  const childEnv = { ...env, [ADMISSION_HELD_ENV]: '1' };
  // urgent-verify needs the pool only for admission; tests it runs must not see the host lane pool (it only removes variables).
  if (childEnv.WE_STRIP_POOL_ROOT_FROM_CHILD === '1') { delete childEnv.LANE_POOL_ROOT; delete childEnv.WE_STRIP_POOL_ROOT_FROM_CHILD; }
  if (bypass) {
    if (requireAdmission) {
      log(`✗ heavy-admission run: --require-admission refused: admission bypassed (${bypass}); the command was NOT run.\n`);
      return { exitCode: 126, admission: { ok: false, slot: null, timedOut: false, waitedMs: 0, bypassed: bypass } };
    }
    let exitCode = 0;
    try {
      const bypassOpts = { cwd, stdio: 'inherit', env: bypass === 'held' ? env : childEnv };
      if (runCeilingMs > 0) await execWithRunCeiling(command, bypassOpts, runCeilingMs, exec);
      else exec(command, bypassOpts);
    } catch (e) {
      exitCode = childExitCode(e);
      if (e && e.code === 'ETIMEDOUT') { exitCode = 124; log(`⚠ heavy-command admission: run exceeded ${runCeilingMs}ms and was stopped.\n`); }
    }
    return { exitCode, admission: { ok: false, slot: null, timedOut: false, waitedMs: 0, bypassed: bypass } };
  }
  mkdirSync(lockRoot, { recursive: true });
  // xhlriy2: `log`/`env` threaded through so acquireSlotBlocking's still-waiting/ceiling warnings and its own
  // `WE_HEAVY_ADMISSION=off` check apply to the `run` wrapper's wait too, not just this function's own messages.
  // Card xkyw1x4 — the kind is read off the wrapped command itself unless the caller names it.
  const runKind = kind ?? classifyAdmissionCommandKind(command, env);
  const admission = await acquireSlotBlocking({ lockRoot, cap, owner, lane, num, repo, kind: runKind, command, ceilingMs, leaseMinutes, now, sleep, log, env, policy, canDefer: true, waitMs, waitSource, location, hostAdmission, fsDeps });
  if (admission.deferred) return { exitCode: ADMISSION_DEFERRED_EXIT, admission };
  // A successful acquire is required even when policy permits an unslotted timeout run
  // or admission was disabled after the CLI's initial bypass check.
  if (requireAdmission && admission.ok !== true) {
    const reason = admission.timedOut ? `timed out after ${admission.waitedMs}ms` : admission.disabled ? 'admission disabled' : 'no slot acquired';
    log(`✗ heavy-admission run: --require-admission refused: ${reason}; the command was NOT run.\n`);
    return { exitCode: 126, admission };
  }
  if (admission.timedOut) {
    log(`⚠ heavy-command admission: timed out after ${admission.waitedMs}ms waiting for capacity (cap=${cap}) — proceeding unslotted.\n`);
  } else if (admission.waitedMs > 0) {
    log(`heavy-command admission: acquired slot-${admission.slot} after waiting ${admission.waitedMs}ms (cap=${cap}).\n`);
  }
  let exitCode = 0;
  let execOptsTimeout = 0;
  try {
    // x1ds37v — a single-test debug run (`files`) is bounded to fit under the 10-minute Bash cap.
    const execOpts = { cwd, stdio: 'inherit', env: childEnv };
    if (runKind === 'files') execOpts.timeout = resolveFastRunTimeoutMs(env);
    // The caller's RUN ceiling starts at slot grant (queue wait is already over), unlike an exec timeout around the wrapper.
    execOptsTimeout = execOpts.timeout ?? 0;
    if (runCeilingMs > 0) { execOptsTimeout = runCeilingMs; await execWithRunCeiling(command, execOpts, runCeilingMs, exec); }
    else exec(command, execOpts);
  } catch (e) {
    exitCode = childExitCode(e);
    if (e && e.code === 'ETIMEDOUT') { exitCode = 124; log(`⚠ heavy-command admission: run exceeded ${execOptsTimeout}ms and was stopped.\n`); }
  } finally {
    if (admission.ok) releaseOwnedSlot({ lockRoot, cap, owner, fastSlots: resolveSlotSpan({ ...policy.settings, cap }) - cap });
  }
  return { exitCode, admission };
}

/**
 * The argv that runs `file args…` through the `run` wrapper, for SYNCHRONOUS callers (`execFileSync` /
 * `spawnSync`) that cannot await {@link runUnderAdmission} (xaipsbs). The wrapper is a child process whose
 * stdio, exit code and output are the wrapped command's own, so a caller that captures output or reads
 * `e.status` keeps working unchanged. Pass it as `execFileSync(r.file, r.args, opts)`.
 * @returns {{ file:string, args:string[] }}
 */
export function admittedArgv(file, args = [], { runCeilingMs = 0 } = {}) {
  const ceiling = Number.isFinite(runCeilingMs) && runCeilingMs > 0 ? [`--run-ceiling-ms=${Math.floor(runCeilingMs)}`] : [];
  return { file: process.execPath, args: [HEAVY_ADMISSION_CLI, 'run', ...ceiling, '--', file, ...args] };
}

/** The shell command line that runs a shell command string through the `run` wrapper (as `sh -c <cmd>`, so
 *  `&&`/`||` in it keep their meaning and the whole chain holds ONE slot). For `execSync(string)` callers. */
export function admittedShellCommand(command) {
  return [process.execPath, HEAVY_ADMISSION_CLI, 'run', '--', 'sh', '-c', command].map(shellQuoteWord).join(' ');
}

/** Re-quote a single already-split argv word for a shell command line — a no-op for a plain word,
 *  single-quoted (embedded `'` escaped the POSIX way) otherwise, so `run`'s command tail round-trips through
 *  `execSync`'s underlying `/bin/sh -c` re-parse without gluing words containing spaces to their neighbour. */
export function shellQuoteWord(w) {
  return /^[A-Za-z0-9_\-.\/:=@%,]+$/.test(w) ? w : `'${w.replace(/'/g, `'\\''`)}'`;
}

// ── CLI (IO shell) ──────────────────────────────────────────────────────────────────────────────────────

function parseFlags(argv) {
  const flags = {};
  const positionals = [];
  for (const a of argv) {
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      if (eq === -1) flags[a.slice(2)] = true; else flags[a.slice(2, eq)] = a.slice(eq + 1);
    } else positionals.push(a);
  }
  return { flags, positionals };
}

// @test-only-export-ok: exercise CLI routing through the real decision before slot acquisition.
export async function main(argv, { remoteExec, readTelemetry, targetExec, hostAdmission, home } = {}) {
  if (argv.length === 1 && argv[0] === 'sandbox-preflight') {
    const result = sandboxPreflight({ root: resolve(admissionLockRoot(process.cwd(), process.env)) });
    writeAllSync(1, JSON.stringify(result) + '\n');
    if (!result.success) process.exitCode = 1;
    return;
  }
  // `run`'s command tail lives after a literal `--` and must never be parsed as this CLI's OWN flags (a
  // `--coverage` meant for the wrapped command would otherwise be read as a flag of THIS script).
  const dashDashIdx = argv.indexOf('--');
  const preArgv = dashDashIdx === -1 ? argv : argv.slice(0, dashDashIdx);
  const { flags, positionals } = parseFlags(preArgv);
  // Resolve before lock-root derivation so relative --repo uses the same shared pool and execution cwd.
  const repo = resolve(typeof flags.repo === 'string' ? flags.repo : process.cwd());
  const policy = loadAdmissionPolicy({ env: process.env, checkoutRoot: repo, home });
  const privatePool = privateAdmissionPool(process.env, repo);
  const cap = flags.cap != null && privatePool ? Number(flags.cap) : policy.settings.cap;
  if (flags.cap != null && !privatePool) {
    process.stderr.write(`heavy-admission: --cap=${flags.cap} ignored on the shared host pool (cap=${cap} from ${policy.sources.cap})\n`);
  }
  const lockRoot = admissionLockRoot(repo, process.env);
  // `run` gets a PER-PROCESS owner (xaipsbs): two wrapped commands typed in the same checkout must be two
  // owners, or the second would "re-acquire" the first one's slot (own-slot refresh) and break the cap —
  // and the first to finish would release the slot the other is still using.
  const owner = typeof flags.owner === 'string' ? flags.owner : (positionals[0] === 'run' ? `${repo}#${process.pid}` : repo);
  const lane = typeof flags.lane === 'string' ? flags.lane : null;
  const num = typeof flags.num === 'string' ? flags.num : null;
  const asJson = !!flags.json;
  const emit = (obj) => writeAllSync(1, JSON.stringify(obj) + '\n');
  const mode = positionals[0] || 'status';

  if (mode === 'status') {
    const fastSlots = policy.settings.fastSlots;
    if (!existsSync(lockRoot)) { emit({ cap, fastSlots, heldCount: 0, freeCount: cap + fastSlots, heavyFreeCount: cap, fastFreeCount: fastSlots, held: [], waiting: [], staleWaiting: 0, reaped: { count: 0, last: null } }); return; }
    const status = admissionStatus({ lockRoot, cap, fastSlots: resolveSlotSpan({ ...policy.settings, cap }) - cap });
    emit({ ...status, fastSlots, freeCount: Math.max(0, cap + fastSlots - status.heldCount),
      fastFreeCount: Math.max(0, fastSlots - status.held.filter((h) => h.slot >= cap).length) });
    return;
  }
  if (mode === 'load-status') {
    // #4076/#4343 — the load-admission gate's live decision. A DIFFERENT axis from `status` above (that reads
    // the heavy-command semaphore's held slots); this reads the host-sampler's latest idle%/mem-pressure (plus
    // load1/cores as a backstop) and decides whether NEW dispatched-session launches should be held this tick.
    // `tick-core.mjs`'s IO shell shells this exact mode. `--min-idle-pct=` overrides
    // `WE_LOAD_ADMISSION_MIN_IDLE_PCT`, `--window=` overrides `WE_LOAD_ADMISSION_WINDOW`, `--min-pressure-level=`
    // overrides `WE_LOAD_ADMISSION_MIN_PRESSURE_LEVEL`, `--max-per-core=` overrides the backstop ratio's OWN env
    // var `WE_LOAD_ADMISSION_BACKSTOP_PER_CORE` (mirrors `--cap=`; the flag keeps its pre-#4343 name for CLI
    // continuity — only the underlying env var was renamed, per the module header's own reasoning). `--load-root=`
    // points at a fixture telemetry root instead of the real shared workspace store — a test seam (mirrors
    // `--repo=` for the lock root above), never used by a live caller.
    //
    // Pass each flag straight through as a `resolveLoadAdmission` PARAM (never `undefined` when the flag is
    // absent, so its own env var / default still applies) — it validates a param through the EXACT SAME clamp
    // an env var goes through (see its own doc comment for why: a raw CLI value can be garbage or out-of-range,
    // and a bare passthrough would silently defeat the check it overrides instead of falling back to the
    // default, the bug class #4343's review fixed). `--max-per-core=` keeps its pre-#4343 SPELLING for operator
    // continuity but maps to the backstop's OWN param (never the old, differently-scaled env var — see the
    // module header for why that name must stay inert for this purpose).
    const numOrUndef = (name) => (flags[name] != null ? Number(flags[name]) : undefined);
    const loadRoot = typeof flags['load-root'] === 'string' ? flags['load-root'] : undefined;
    const decision = resolveLoadAdmission({
      minIdlePct: numOrUndef('min-idle-pct'),
      minPressureLevel: numOrUndef('min-pressure-level'),
      backstopPerCore: numOrUndef('max-per-core'),
      window: numOrUndef('window'),
      root: loadRoot,
      kind: typeof flags.kind === 'string' ? flags.kind : undefined,
    });
    if (asJson) { emit(decision); return; }
    // Plain-text fallback (no `--json`) when `decision.reason` is absent (an ADMITTED tick has none — see
    // `loadAdmissionDecision`'s own doc comment). Report whichever real reading is actually available, in the
    // SAME idle → pressure → backstop → no-sample priority the decision itself checks — reporting a flat "no sample" when
    // idle-telemetry is merely absent but a real pressure or load1/cores reading exists (and was admitted) would misreport
    // an ordinary admit as a sampler outage.
    const reading = decision.reason && decision.reason !== 'no-sample'
      ? decision.reason
      : decision.idlePct != null
        ? `cpu idle ${decision.idlePct.toFixed(1)}% (min ${decision.minIdlePct}%)`
        : decision.pressureLevel != null
          ? `mem pressure ${decision.pressureLevel} (threshold ${decision.minPressureLevel})`
          : decision.perCore != null
            ? `load1 ${decision.load1.toFixed(2)}/${decision.cores} cores (${decision.perCore.toFixed(2)}, backstop ${decision.backstopPerCore})`
            : `no sample${decision.bypassed ? ` (${decision.bypassed})` : ''}`;
    process.stdout.write(`${decision.held ? 'HELD' : 'admitted'} — ${reading}\n`);
    return;
  }
  if (mode === 'queue-status') {
    // Card xkyw1x4 — the queue baseline (backlog in slot-minutes, standard times per kind, pending dispatched
    // sessions) that `tick-core.mjs`'s IO shell feeds to planTick's `queue-cap` gate. Read-only.
    const b = resolveQueueBaseline({ lockRoot, cap, checkoutRoot: repo });
    const windowMinutes = flags['window-minutes'] == null ? 60 : Number(flags['window-minutes']);
    if (typeof flags['window-minutes'] === 'boolean' || !Number.isFinite(windowMinutes) || windowMinutes <= 0) {
      process.stderr.write('heavy-admission queue-status: --window-minutes must be a positive number\n');
      process.exitCode = 2;
      return;
    }
    const recentWaits = readRecentWaits(lockRoot, { windowMinutes });
    if (asJson) { emit({ ...b, recentWaits }); return; }
    const seconds = ms => ms == null ? 'n/a' : `${(ms / 1000).toFixed(1)}s`;
    const routeText = route => `${route} p50 ${seconds(recentWaits.byRoute[route].p50Ms)} p90 ${seconds(recentWaits.byRoute[route].p90Ms)} over ${recentWaits.byRoute[route].count}`;
    process.stdout.write(`recent waits (last ${windowMinutes}m): p50 ${seconds(recentWaits.p50Ms)} p90 ${seconds(recentWaits.p90Ms)} over ${recentWaits.count} admissions (${routeText('local')}, ${routeText('remote')})\n`);
    if (b.bypassed) { process.stdout.write(`queue admission bypassed (${b.bypassed})\n`); return; }
    process.stdout.write(`projected wait if you start now: ~${b.projectedWaitMinutes}m for a dispatch's short checks (max ${b.maxWaitMinutes}m), ~${b.heavyWaitMinutes}m for a full suite — `
      + `short ${b.shortBacklogMinutes} slot-min over ${b.shortCapacity} slot(s) (${b.fastSlots} fast + ${b.freeHeavySlots} free heavy), `
      + `heavy ${b.heavyBacklogMinutes} slot-min over ${b.heavySlots} heavy slot(s)\n`);
    return;
  }
  if (mode === 'reap') {
    // Preview by default; `--apply` removes. `--ttl-minutes=` overrides WAITING_TTL_MINUTES.
    const ttlMin = flags['ttl-minutes'] != null ? Number(flags['ttl-minutes']) : WAITING_TTL_MINUTES;
    const r = reapStaleWaiters({ lockRoot, ttlMs: ttlMin * 60_000, apply: !!flags.apply });
    if (asJson) { emit({ applied: !!flags.apply, ...r }); return; }
    const verb = flags.apply ? 'reaped' : 'would reap';
    for (const w of r.reaped) process.stdout.write(`${verb}: ${w.owner} (waiting since ${w.requestedAt}; ${w.reason})\n`);
    for (const w of r.kept) process.stdout.write(`kept:  ${w.owner} (${w.reason})\n`);
    process.stdout.write(`${r.reaped.length} ${verb}, ${r.kept.length} kept${flags.apply ? '' : ' — pass --apply to remove'}\n`);
    return;
  }
  if (mode === 'release') {
    // A fresh CLI invocation is, by definition, a different real process than whichever one is stuck holding
    // the slot — pid: null opts into the loose owner-only match (#3383's deliberate manual/operator escape
    // hatch; see releaseOwnedSlot's own docstring).
    const r = releaseOwnedSlot({ lockRoot, cap, owner, pid: null, fastSlots: resolveSlotSpan({ ...policy.settings, cap }) - cap });
    if (asJson) emit(r); else process.stderr.write(r.released ? `released slot-${r.slot} for ${owner}\n` : `${owner} held no slot\n`);
    return;
  }
  if (mode === 'acquire') {
    mkdirSync(lockRoot, { recursive: true });
    // xhlriy2: the hard give-up ceiling. `--ceiling-ms`/`WE_HEAVY_ADMISSION_CEILING_MS` is the current knob;
    // the old `--timeout-ms` still works too (legacy fallback), it just now feeds the same ceiling rather than
    // the vestigial 20-minute give-up.
    const ceilingMs = flags['ceiling-ms'] != null ? Number(flags['ceiling-ms'])
      : flags['timeout-ms'] != null ? Number(flags['timeout-ms'])
      : resolveCeilingMs(process.env);
    const r = await acquireSlotBlocking({ lockRoot, cap, owner, lane, num, ceilingMs, policy, canDefer: true, kind: typeof flags.kind === 'string' ? flags.kind : null });
    if (asJson) emit(r);
    else if (!r.deferred) process.stderr.write(r.ok ? `acquired slot-${r.slot} (waited ${r.waitedMs}ms)\n` : `timed out after ${r.waitedMs}ms waiting for capacity (cap=${cap}) — proceeding unslotted\n`);
    process.exit(r.deferred ? ADMISSION_DEFERRED_EXIT : 0);
  }
  if (mode === 'run') {
    if (dashDashIdx === -1 || dashDashIdx === argv.length - 1) {
      process.stderr.write(`usage: heavy-admission.mjs run [--repo=] [--cap=] [--owner=] [--lane=] [--num=] [--kind=] [--ceiling-ms=] [--wait-ms=] [--remote-client=] [--container] [--container-node-modules] [--require-admission] -- <command…>\n`);
      process.exit(3);
    }
    const command = argv.slice(dashDashIdx + 1).map(shellQuoteWord).join(' ');
    if (wholeSuiteRefused({ command, policy, env: process.env, log: (line) => process.stderr.write(line) })) {
      process.exit(125);
    }
    const runCeilingMs = /^\d+$/.test(String(flags['run-ceiling-ms'] ?? '')) ? Number(flags['run-ceiling-ms']) : 0;
    // xhlriy2: the hard give-up ceiling (default 120 minutes); `--timeout-ms` is kept as a legacy fallback.
    const ceilingMs = flags['ceiling-ms'] != null ? Number(flags['ceiling-ms'])
      : flags['timeout-ms'] != null ? Number(flags['timeout-ms'])
      : resolveCeilingMs(process.env);
    // heavy-run-wait — the wait budget: `--wait-ms=` wins, else heavyAdmission.runWaitMs from the settings cascade
    // (platform → tool → env WE_HEAVY_ADMISSION_RUN_WAIT_MS). 0 (the standard) defers at once, as before.
    let waitMs = policy.settings.runWaitMs ?? 0;
    let waitSource = `heavyAdmission.runWaitMs (${policy.sources.runWaitMs ?? 'standard'})`;
    if (flags['wait-ms'] != null) {
      const raw = flags['wait-ms'];
      const v = typeof raw === 'string' && /^\d+$/.test(raw) ? Number(raw) : NaN; // bare / empty / non-digit → usage error
      if (!isValidRunWaitMs(v)) {
        process.stderr.write(`✗ heavy-admission run: --wait-ms=${flags['wait-ms']} must be a whole number of ms between 0 and ${MAX_RUN_WAIT_MS}\n`);
        process.exit(3);
      }
      waitMs = v; waitSource = 'flag --wait-ms';
    }
    if (waitMs > 0) process.stderr.write(`heavy-admission run: wait budget ${waitMs}ms from ${waitSource} — re-tries host load and the slot queue until admitted, else exit ${ADMISSION_DEFERRED_EXIT}\n`);
    // #3621 sequencing note (tracked on #3383) — the heavy-command-pool container POC. Opt-in ONLY: a caller
    // must explicitly ask for real OS-level isolation via `--container` or `WE_HEAVY_ADMISSION_CONTAINER=1`;
    // every existing caller (and the bare default here) still runs on the host, byte-identical to before this
    // flag existed. See scripts/lib/container-exec.mjs's own header for exactly what is proven to work this
    // way (check:standards, and — with `--container-node-modules` below — test:unit).
    // Per-run remote client override: CLI flag or this process's env only; never repo config.
    const remoteClientOverride = typeof flags['remote-client'] === 'string' ? flags['remote-client']
      : process.env.WE_REMOTE_CLIENT_OVERRIDE || null;
    const useContainer = !!flags.container || process.env.WE_HEAVY_ADMISSION_CONTAINER === '1';
    // The `test:unit` slice's own opt-in — layered ON TOP of `--container` (meaningless without it, checked
    // below). See this file's own header and container-exec.mjs's "test:unit slice" section for why a plain
    // `--container` mount alone is not enough for test:unit (native darwin bindings in vitest's own closure).
    const useNodeModulesVolume = !!flags['container-node-modules'] || process.env.WE_HEAVY_ADMISSION_CONTAINER_NODE_MODULES === '1';
    if (useNodeModulesVolume && !useContainer) {
      process.stderr.write(`✗ --container-node-modules requires --container (it shadows a mount --container itself creates).\n`);
      process.exit(1);
    }
    // `--local`: explicit per-job opt-out of remote dispatch ONLY. It is read from this CLI's own flag, never from
    // env or settings, and the job still queues for a LOCAL slot under the normal cap (it never skips admission).
    const forceLocal = flags.local === true;
    if (forceLocal) process.stderr.write(`heavy-admission run: location=local reason=--local (source: flag --local; remote dispatch skipped, a local admission slot is still required)\n`);
    const bypass = admissionBypassReason({ env: process.env, poolExists: existsSync(poolRootOf(lockRoot)) });
    // `--require-admission` (urgent-verify): a bypass (no-pool, held, off, ci) would run the command with no slot.
    // Evidence-requiring callers want a refusal instead of a silent unslotted run.
    if (flags['require-admission'] === true && bypass) {
      process.stderr.write(`✗ heavy-admission run: --require-admission refused: admission bypassed (${bypass}); the command was NOT run.\n`);
      process.exit(126);
    }
    // The Mac verify driver holds local phase capacity, but its gate may run on
    // Forge. Consume this internal handoff once; local fallback stays reentrant.
    const forgeGate=process.env.WE_FORGE_GATE_DISPATCH==='1';
    delete process.env.WE_FORGE_GATE_DISPATCH;
    // Preflight may have chosen remote before policy/load changed or admission was bypassed.
    // Every local completion of that handoff still needs evidence of the first local verdict.
    let reportLocalExecution = forgeGate;
    // R830/R823: every local run records WHY it is local. A remote-routed decision that fell back already logged its
    // own reason; every other local path (decided local, --local, container, bypass) is logged below.
    let remoteDecided = false;
    let localDecisionReason = null;
    if (!useContainer && !forceLocal && ((!bypass && !process.env[ADMISSION_HELD_ENV]) || (bypass==='held' && forgeGate && !isAdmissionOff(process.env) && !/^(true|1)$/i.test(process.env.CI??'')))) {
      const requested=argv.slice(dashDashIdx+1);
      // package.json wraps the underlying executable, so reconstruct only the
      // fixed standards and Vitest script contracts at this client boundary.
      let remoteArgv=requested[0]==='node'&&requested[1]==='scripts/check-standards.mjs'
        ? ['npm','run','check:standards',...(requested.length>2?['--',...requested.slice(2)]:[])] : requested;
      if(requested[0]==='vitest'&&requested[1]==='run') {
        const integration=requested[2]==='--config'&&requested[3]==='vitest.integration.config.ts';
        const coverage=requested[2]==='--coverage';
        const script=integration?'test:integration:vitest':coverage?'test:coverage':'test:unit';
        const rest=requested.slice(integration?4:coverage?3:2);
        remoteArgv=['npm','run',script,...(rest.length?['--',...rest]:[])];
      }
      const result = await runWithRemoteDecision({
        argv: remoteArgv, policy, cwd: repo ?? process.cwd(),
        env: process.env, remoteExec, readTelemetry, targetExec, lockRoot, remoteClientOverride,
        onDecision: decision => { reportLocalExecution ||= decision.remote; remoteDecided = decision.remote; localDecisionReason = decision.reason; },
        timeoutMs: runCeilingMs > 0 ? runCeilingMs : classifyAdmissionCommandKind(command, process.env) === 'files' ? resolveFastRunTimeoutMs(process.env) : ceilingMs,
      });
      if (result.handled) {
        // Both rows take numbers and a run id of the known form from the answer, nothing else.
        const ran = result.remoteResult?.mode === 'remote' ? result.remoteResult : null;
        // Measurement only: nothing read from the answer for it can change the run's result.
        try {
          if (ran) recordRemoteUsage({ lockRoot, argv: remoteArgv, resources: ran.resources, runMs: ran.runMs,
            code: result.exitCode, kind: classifyAdmissionCommandKind(command, process.env) });
        } catch { /* observability must never block a run */ }
        const given = ran?.receiptId ?? ran?.run;
        if (ran) appendVerifyRemoteReport(process.env, {
          // No id sent: left out. An id of another form: null, never its text, so the reader still refuses the report.
          location: 'remote', receiptId: given === undefined ? undefined : rowRunId(given), exitCode: result.exitCode,
        });
        // An unref'd drain timer permits natural exit if no IO remains; preserve the remote code there too.
        process.exitCode = result.exitCode;
        await settleClientProvenance();
        process.exit(result.exitCode);
      }
    }
    if (useContainer) {
      // Fail with a clear, actionable message rather than a raw ENOENT/"image not found" surfaced from deep
      // inside execFileSync — a caller that opted into real isolation should get a real reason it isn't
      // available, not a cryptic subprocess error.
      if (!containerCliAvailable()) {
        process.stderr.write(`✗ --container requested but the \`container\` CLI is not available on this host (Apple-Silicon-only tool — #3621's own permanent-portability finding). Install it or omit --container.\n`);
        process.exit(1);
      }
      const image = resolveContainerImage(process.env);
      if (!containerImageAvailable(image)) {
        process.stderr.write(`✗ --container requested but image "${image}" is not built. Build it: container build -f scripts/lib/container-exec/Containerfile -t ${image} .\n`);
        process.exit(1);
      }
      if (useNodeModulesVolume) {
        const volume = resolveNodeModulesVolume(process.env);
        if (!nodeModulesVolumeAvailable(volume)) {
          process.stderr.write(`✗ --container-node-modules requested but volume "${volume}" does not exist yet. Build/seed it: node scripts/lib/container-exec/build-test-unit-deps.mjs\n`);
          process.exit(1);
        }
      }
    }
    const runOpts = { lockRoot, cap, owner, policy, lane: lane ?? (/lane-(\d+)/.exec(repo) || [])[1] ?? null, num, repo, ceilingMs, command, cwd: repo, bypass, kind: typeof flags.kind === 'string' ? flags.kind : null, waitMs, waitSource, runCeilingMs, hostAdmission, requireAdmission: flags['require-admission'] === true, ...(forceLocal ? { location: 'local' } : {}) };
    if (useContainer) runOpts.exec = (cmd, o) => execContainerized(cmd, { ...o, nodeModulesVolume: useNodeModulesVolume });
    // A bypass (CI pass-through, held re-entry, admission off) takes no slot and records no duration, so it needs no reason.
    if (!remoteDecided && !bypass) recordLocalReason({ lockRoot, reason: localReasonFor({ useContainer, forceLocal, bypass, decisionReason: localDecisionReason }), detail: localDecisionReason, cwd: repo ?? process.cwd(), argv: argv.slice(dashDashIdx + 1), env: process.env, clock: Date.now });
    const { exitCode, admission } = await runUnderAdmission(runOpts);
    // Private supervisor pipe, never inherited by executed commands. Stderr and
    // exit 75 alone cannot distinguish a child failure from a queue deferral.
    if (flags['urgent-result-fd'] === '4' && admission?.deferred === true && exitCode === ADMISSION_DEFERRED_EXIT)
      writeFileSync(4, 'admission-deferred\n');
    if (reportLocalExecution) appendVerifyRemoteReport(process.env, { location: 'local-fallback', exitCode });
    process.exit(exitCode);
  }
  process.stderr.write(`usage: heavy-admission.mjs <status|load-status|queue-status|acquire|release|run|reap> [--window-minutes=] [--apply] [--ttl-minutes=] [--repo=] [--cap=] [--max-per-core=] [--min-idle-pct=] [--min-pressure-level=] [--window=] [--owner=] [--lane=] [--num=] [--json] [--ceiling-ms=] [--wait-ms=] [--local] [-- <command…>]\n`);
  process.exit(3);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main(process.argv.slice(2)).catch((e) => { process.stderr.write(`✗ heavy-admission error: ${String(e && e.stack || e)}\n`); process.exit(1); });
}
