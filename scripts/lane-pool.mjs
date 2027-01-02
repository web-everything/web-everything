#!/usr/bin/env node
import { classifyLaneNames, nextLaneNumbers, capState, recoverPool, realRecoverIo, verifyRecoveryBackup, collectVerdicts, diagnosePool, emitFullPoolNeedsYou } from './lib/lane-pool-recover.mjs';
import { scheduledLaneGc } from './lib/host-load.mjs';
import { loadHostOverloadSettings } from './lib/host-overload-settings.mjs';
import { isTerminalStatus } from './lib/backlog-status.cjs';
/**
 * lane-pool.mjs — provision & refresh the persistent lane-clone pool for the #1933 clone-based
 * parallel batch orchestrator (slice 2).
 *
 * The #1933 model replaces guard-blocked `git worktree` isolation with N independent CLONES: each lane
 * is a full clone with its OWN HEAD (so the user-global git-branch guard, which protects the shared
 * checkout's HEAD, never fires on it), and convergence happens through the remote — a lane pushes its
 * work to a throwaway `lane/*` ref (allowed by the #1934 guard carve-out) and the central integrator
 * merges those into `main`. This script owns the *pool*: it creates/refreshes the clones the
 * orchestrator dispatches into; it does NOT dispatch, push, or merge (that's slice 3).
 *
 * Why a PERSISTENT pool (per #1933 design choice 1): re-cloning a large repo every batch is slow, so the
 * lanes are long-lived under `~/workspace/.lanes/<repo>/lane-<n>` and merely fetch + hard-reset to
 * origin/main between batches. Git OBJECTS are shared with the primary checkout via `git clone
 * --reference`, so a lane costs little disk and clones fast (objects come from the local primary, not the
 * network). Node deps (`node_modules`) are per lane — `ensureDeps` prefers pnpm 12 with a shared store on a fresh
 * clone or when the lockfile changes, so each lane can run its own gate.
 *
 * Repo-parameterized: the pool is keyed by repo NAME, so cross-repo slice 4 (lanes of
 * frontierui / plateau-app — the constellation) reuses this unchanged via `--repo=<checkout-path>`.
 *
 * gc/acquire auto-recover backed-up lanes; LANE_POOL_AUTO_RECOVER=0 or LANE_POOL_NO_RECOVER=1 disables recovery.
 *
 * Stale checkout: after help/unknown-command handling and existing flag validation, acquire/release/status
 * validate --max-behind (integer >= 1; flag wins over WE_LANE_POOL_MAX_BEHIND, default 100), even when exempt.
 * Other commands ignore that env value and reject --max-behind. Exact real pool lanes (any pool name),
 * WE_DAEMON_MANAGED_CLONE=1 and a set VITEST are exempt. Otherwise three local Git reads measure the SCRIPT's
 * checkout against its own refs/remotes/origin/main, without fetching, each capped at min(WE_CHILD_TIMEOUT_MS,
 * 15s). Over the limit, one STALE CHECKOUT stderr line precedes dispatch: acquire and status warn and continue;
 * release continues only with exactly one nonempty --lane=N and --session=slug, without --force, --discard,
 * --release-reserved, --all, --all-pools or --item (including bare/empty/repeated forms). Other stale releases
 * exit 3 before repo resolution or mutation. Existing release safety checks still apply. Unreadable, timed-out
 * or malformed distance is advisory unknown: print nothing and run as today; an unreadable HEAD says unknown.
 * Usage:
 *   node scripts/lane-pool.mjs provision --count=N [--acquirable] [--no-install] [--force]   # ensure N lanes exist (clone missing) + refresh all + ensure deps + ensure the WE pool's FUI render-sibling (#2166); --acquirable grows PAST foreign-leased lanes so N ACQUIRABLE ones result (#2426)
 *   node scripts/lane-pool.mjs refresh           [--no-install] [--force]     # fetch + hard-reset existing lanes to origin/main (no creation)
 *   node scripts/lane-pool.mjs status  [--lane=N] [--json] [--leased-only] [--max-age-ms=N]     # per-lane: path / head / clean / behind origin/main / deps / lease. --lane=N probes only that provisioned lane (unknown lane: no rows). #4345: --leased-only reads only the lease marker (no git) for a lane with no LIVE lease, and runs the full git probe only for lanes that ARE leased — for a reader that only ever consumes leased rows (conveyor-state.mjs / scope-lease-collect.mjs); an unleased row's git-derived fields (head/branch/clean/behind) are simply absent. Keep plain `status` for operator use and for anything needing dirty-unleased info (lane-pool-health-watch.mjs's trim).
 *   node scripts/lane-pool.mjs list    [--json] [--acquirable [--limit=N] [--no-cache] [--cache-ttl-ms=N] [--scan-timeout-ms=N] [--lane-clean-reuse-ms=N]]  # existing lane paths (for the orchestrator to dispatch into); --acquirable filters out foreign-leased / busy lanes (#2426); #xn432dz: lease-first (no git in a live-leased lane), SINGLE-FLIGHT + cached for --cache-ttl-ms (env LANE_POOL_LIST_CACHE_TTL_MS, default 30000; 0 disables) so concurrent callers share one scan, --no-cache forces a fresh one, --limit=N stops at N (never cached), and the scan fails cleanly past --scan-timeout-ms (env LANE_POOL_LIST_SCAN_TIMEOUT_MS, default 120000); xkv3p37: a cached-mode scan reuses each CLEAN lane's verdict while its cheap stat signals are unchanged, for up to --lane-clean-reuse-ms (env LANE_POOL_LIST_LANE_CLEAN_REUSE_MS, default 300000; 0 disables), and an overrun returns the lanes already proven acquirable (never cached) — it fails only when it proved none
 *   node scripts/lane-pool.mjs path    --lane=N                     # print one lane's absolute path
 *   node scripts/lane-pool.mjs acquire [--purpose=<slug>] [--session=<slug>] [--lane=N] [--at=<sha> --branch=lane/x] [--item=NNN[,NNN…]] [--ttl-minutes=N] [--exact-ttl] [--no-reset] [--no-reap] [--base=<ref>] [--scope=<repo:path,...>] [--reserve] [--wait-ms=N] [--no-free-list] [--free-list-max-age-ms=N] [--json]  # #2275 lease a free lane (exclusive) + reset to origin/main (or, with #2386 --base=<ref>, to a predecessor lane's pushed tip); stdout = its path. acquire: <ref> must already exist on origin; to start a new branch, use git checkout -b after acquire. #4122: auto-pick tries `we:scripts/conveyor/lane-pool-health-watch.mjs`'s pre-computed free-lane list FIRST (near-zero git) when it exists and is fresh (< --free-list-max-age-ms / LANE_POOL_FREE_LIST_MAX_AGE_MS, default 10min) — every candidate is still atomically claimed + re-verified fresh before it's ever handed out, so a stale entry costs at most a lost race, never a clobbered lane; --no-free-list opts out. Falls back to today's shared, single-flight, cached full-pool scan (#xn432dz/#3383) unchanged, only when the list is missing, stale or exhausted. #x3jmao3: auto-pick (no --lane) bounded retry — --wait-ms=<total> polls (ACQUIRE_POLL_MS spacing, no busy-wait) for up to that many ms before the "no free lane" failure (omitted ⇒ 8000ms, overridden by LANE_POOL_ACQUIRE_DEFAULT_WAIT_MS; invalid env falls back to 8000ms; explicit --wait-ms=0 ⇒ instant-fail); a genuinely-exhausted pool still fails with the identical message once the bound elapses. #2748: BEFORE selecting, a reaper backstop reclaims any PROVABLY-DEAD ghost lease in the pool (item resolved on main, or PR merged/closed) so a finished-but-unreleased lane never blocks a fresh dispatch — the pool ACTS on the ghost the board only flags; --no-reap opts out. #2413: --purpose=workflow-lane MARKS the lease (workflowLane:true) → the guard requires a sibling to assert its minted slug before a destructive op. #2560: --scope=<repo:path,...> declares this lane's ADVISORY predicted file-scope — persisted into the marker (the live scope-lease collector reads it) + warns on overlap, but NEVER gates the acquire (the whole-clone lease is the real lock). #2616: --item=NNN records this lane's item → lane in the lane-ports registry (same as `map`) so conveyor-state's health-stall scan can flag a genuinely stalled lane — the self-serve population a conveyor delivery agent needs (nothing else calls `map` for it). #2350: --reserve (requires --lane=N) mints a PERMANENT reserved lane — no TTL, never stale, off-limits to acquire/refresh/provision (even --force); dropped only by `release --release-reserved`. #2997: EVERY acquire now mints a per-holder `holder` slug into the lease and prints it (stderr + --json `holder`) — the one signal that separates this holder from a SIBLING agent of the same session, which `ownerSession` cannot; assert it as `--session=<slug>` (release) or `LANE_SESSION=<slug>` (a destructive git op) whenever a sibling of your session also holds a live lane. #2997 r2: --adopt also stamps YOU as the lane's OCCUPANT (`workerSession`) — pass it when the process running this acquire is the one that will work in the lane, omit it when you are leasing on someone else's behalf (they run `adopt` instead).
 *   node scripts/lane-pool.mjs adopt   --lane=N [--force] [--json]   # #2997 r2 the dispatcher → worker OCCUPANCY hand-off: declare the CALLING session the agent working in lane-N (stamps `workerSession`), which is what arms guard-lane.mjs's Edit/Write refusal against every OTHER session. `ownerSession` cannot do this job — it records whoever RAN `acquire`, which for a dispatched lane is the dispatcher, not the worker. Idempotent; a lane already declared-occupied by a different LIVE session needs --force (a deliberate takeover, which names who is displaced).
 *   node scripts/lane-pool.mjs renew   --lane=N --session=<holder> [--ttl-minutes=M] [--exact-ttl] [--json] # extend the current holder's lease, even if expired; marker only, no reset or acquire. TTL overrides cap at 1440 and floor at 240 unless --exact-ttl.
 *   node scripts/lane-pool.mjs release (--lane=N | --all | --all-pools (--session=<slug> | --item=<num>)) [--session=<slug>] [--pool=<name>] [--force] [--release-reserved] [--discard]   # #2275 hand a leased lane back to the pool (own lease, or --force); refuses unpushed commits or tracked changes unless --discard explicitly accepts their loss; #2350 --release-reserved is the deliberate un-reserve for a PERMANENT reserved lane (--force alone never drops one); #2667 --all-pools --session sweeps EVERY pool under POOL_ROOT and releases that session's leases (cross-locus couple cleanup in one call), and --pool=<name> selects a pool by dir-name (no checkout path needed); #2748 --all-pools --item=<num> is the by-ITEM sweep the drain's release-on-land uses (matches every lease whose session encodes that item number — needs no exact slug); #2997 a CONTESTED lease (another live lease — in ANY pool under POOL_ROOT, per r2 — shares its ownerSession, i.e. a sibling agent of yours holds a lane) is never released on the ownerSession match alone — pass `--session=<the holder slug acquire printed>` or `--force`. A STALE lease is never contested (r2): a dead holder has nothing to prove, so an expired lease releases without --force exactly as on main.
 *   node scripts/lane-pool.mjs remove  (--lane=N | --all) [--dry-run] [--discard] # tear down lane(s) only when their work is preserved; --discard explicitly gives up the lane's own work; #2350 REFUSES a reserved lane (even --all/--force) — deliberate teardown is `remove --lane=N --release-reserved`; keeps a lane another copy still borrows from (exit 1), and one whose .git is not wholly its own unless --discard
 *   node scripts/lane-pool.mjs salvage-unpushed [--dry-run]  # park free lanes’ branch/HEAD/stash tips on origin, verify all SHAs, then reset; never touches live leases
 *   node scripts/lane-pool.mjs trim    [--max=N] [--dry-run] [--json]  # #4025 shrink the pool toward a cap (default per-repo, `LANE_POOL_TRIM_MAX` overridable): deletes HIGHEST-numbered lane dirs first among those with no live (or provably dead) lease, never reserved, nothing uncommitted beyond the scratch allowlist, and every ahead commit provably pushed — a lane with real unpushed/uncommitted work is reported, never removed. Crash-safe (rename to `.trash-<n>` then delete). Wired into `scripts/conveyor/lane-pool-health-watch.mjs`'s periodic pass.
 *   node scripts/lane-pool.mjs map     --lane=N --item=NNN[,NNN…]   # register item(s) → lane page-port (#2139 proxy)
 *   node scripts/lane-pool.mjs unmap   (--item=NNN[,…] | --lane=N | --all)   # drop lane-ports registry entries
 *
 * Repo / pool overrides (apply to any command):
 *   --repo=<path>        a checkout to derive the lane repo from (default: the cwd's git toplevel)
 *   --pool=<name>        (#2667) select a pool DIRECTLY by its dir-name under POOL_ROOT — the read/release
 *                        selector (status / list / path / release) that needs only the poolDir, no checkout path
 *                        or origin URL (e.g. release a plateau-app-pool lease from the WE checkout)
 *   --origin=<url>       canonical clone source (default: a non-lane checkout's `origin` for preservation ops)
 *   --reference=<path>   object-sharing reference repo for `git clone --reference` (default: --repo path)
 *   --name=<slug>        pool key under the root (default: derived from the origin URL basename)
 *   --branch=<ref>       integration branch (default: detected origin/HEAD, else `main`); acquire: <ref> must already exist on origin; to start a new branch, use git checkout -b after acquire
 *   env LANE_POOL_ROOT   pool root (default: ~/workspace/.lanes)
 *   env LANE_POOL_CANONICAL_ORIGIN  trusted clone source when --origin/--reference/--repo/--pool are absent;
 *                                   daemon candidate smokes inherit it from the live clone's origin
 *
 * SAFETY (#2267): a lane is safe scratch ONLY for work that is clean-and-up-to-date, or that this guard
 * has skipped. `refresh`/`provision` never silently discard a lane that is DIRTY (uncommitted edits) or
 * AHEAD of origin/<branch> (locally-committed-but-unpushed commits) — such a lane is SKIPPED (left
 * untouched) and reported, because `reset --hard` + `clean -fd` would otherwise destroy that work with no
 * recovery. Pass --force to restore the old unconditional reset-everything behavior for a dirty/ahead lane.
 * The only state a lane can rely on surviving a concurrent refresh/provision is what has ALREADY been
 * pushed to origin (i.e. landed via `pr-land` onto its `lane/*` ref, per #1934) — treat anything else as
 * ephemeral and push early.
 *
 * SAFETY (#2275/#2337): a LIVE lease (an exclusive hold stamped by `acquire`, presumed alive within TTL) is
 * a STRONGER guard than dirty/ahead — it protects an active consumer, not just tree residue. `--force`
 * overrides the dirty/ahead staleness guard but NEVER a live lease: `refresh --force` / `provision --force`
 * SKIP a live-leased lane with a loud log (never reset it); `acquire --lane=N --force` on a live-leased lane
 * HARD-FAILS, pointing at the deliberate override — `release --force` (drop the lease), then re-acquire. No
 * separate `--force-lease` flag exists; `release --force` is the one escape hatch for a live lease.
 *
 * SAFETY (#2350): a RESERVED lease (`acquire --reserve --lane=N`) is STRONGER still than a live lease — it is a
 * PERMANENT hold with no TTL that never goes stale, so it is off-limits to acquire (auto-pick skips it; an
 * explicit `acquire --lane=N` HARD-FAILS on it, even with `--force`) AND to `refresh`/`provision` `reset --hard`
 * (skipped forever, even with `--force`). It is the dedicated persistent memory-lane primitive (#2301/#2350):
 * a durable slot the running session can write through without a lane→PR round-trip, kept off the primary
 * checkout and off the recyclable pool. `--force` NEVER drops it; the ONE deliberate un-reserve is
 * `release --lane=N --release-reserved`. (NOTE: this script only PROVISIONS the reserved lane; the live repoint
 * of the machine-global `~/.claude/…/memory` symlink at it is the SUPERVISED, human-gated half of #2350.)
 */
import { accessSync, appendFileSync, constants as fsConstants, existsSync, mkdirSync, mkdtempSync, rmSync, readFileSync, writeFileSync, lstatSync, statSync, renameSync, readdirSync, opendirSync, linkSync, realpathSync, openSync, closeSync, unlinkSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createLaneDepsRuntime, ensureLaneDeps, depsReady as laneDepsReady, resolvePnpmStoreDir } from './lib/lane-deps-installer.mjs';
import { fileURLToPath } from 'node:url';
import { createHash, randomBytes } from 'node:crypto';
import { homedir, hostname, tmpdir } from 'node:os';
import { join, basename, resolve, dirname, sep, isAbsolute, relative } from 'node:path';
import { resolveReal } from './guard-lane.mjs';
import { readGit, execRead } from './lib/proc-read.mjs';
import { createBuildOutputCleaner } from './lib/lane-build-output.mjs';
import { borrowerLookLimitMs, borrowerPlaces, findLaneBorrowers } from './lib/lane-borrowers.mjs';
import { boundedGitCommand, BOUNDED_GIT_GRACE_MS } from './lib/git-bounded.mjs';
import { fetchOriginBranches, isolatedOrigin } from './lib/origin-proof.mjs';
import { canonicalRepoSlug, ensureLaneAlternates, findPrimaryForPool, poolNameFromLanePath } from './lib/lane-alternates.mjs';
import { CONSTELLATION_REPOS } from './lib/constellation-repos.mjs';
// #4415 — live incident 2026-09-29: `deadLeasePlan`'s own `gh pr list --state all` (below) was a bare,
// unattributed, GraphQL-backed `execFileSync`, run on EVERY `acquire` and EVERY `list --acquirable` scan
// across every session in every pool — measured as the top unattributed slice of the app's GraphQL bucket
// (`gh-spend.mjs report`'s own total minus every row it could explain). Converted to the same REST +
// ETag-conditional path #4351 built for `build-dispatch-daemon.mjs`'s own top-spender fix.
import { ghRestGetPaged } from './lib/gh-rest-read.mjs';
// #x9fbg1x — every lane clone this pool hands out gets Claude Code's own background-session worktree-isolation
// guard turned OFF, via an UNTRACKED (`.gitignore`d) settings.local.json this call writes INTO the clone —
// never the tracked, repo-wide `.claude/settings.json` (which no longer carries this key; see that file's own
// diff and `scripts/lib/dispatch-bg-isolation.mjs`'s header for the full incident). A lane clone already IS
// this repo's own isolation boundary (#2123/#104), so the CLI's guard is redundant for ANY session working in
// one — dispatched or a human-driven single session alike — without ever touching the primary checkout.
import { ensureWorktreeIsolationOff } from './lib/dispatch-bg-isolation.mjs';
import { guardedPoolRoot, referenceArgs, checkoutRootFor } from './lib/lane-pool-paths.mjs';
import { checkToolCheckout, resolveMaxBehind } from './lib/tool-checkout-freshness.mjs';
import {
  LEASE_FILENAME,
  DEFAULT_LEASE_TTL_MINUTES,
  WORKFLOW_LANE_PURPOSE,
  isLeaseStale,
  isReservedLease,
  isLaneAcquirable,
  leaseDisqualifiesAcquire,
  ownLaneNumber,
  leaseBody,
  describeLease,
  leaseOwnedBy,
  leaseOwnedByCaller,
  laneHolderSlug,
  laneWorkerSession,
  isContestedLease,
  isDeliveredLease,
  laneAuthoredSince,
} from './lib/lane-lease.mjs';
import { pidIdentityStamp } from './lib/pid-alive.mjs';
import { retryTransientGit } from './lib/git-fetch-retry.mjs';
import { healLaneRefs, diagnoseLane, quarantineLane, looksLikeCorruption, looksLikeCommitGraphError, healSharedCommitGraph } from './lib/lane-repair.mjs';
// #4122 — the free-lane list `acquire`'s auto-pick reads as a fast pre-filter before paying for its own scan
// (see that module's own header for the full incident/design writeup).
import { readFreeLaneList, isFreeLaneListFresh, freeLaneCandidates, resolveFreeLaneListPath, touchFreeLaneList, isProvablyCleanAndPushed, DEFAULT_FREE_LANE_LIST_MAX_AGE_MS, FREE_LANE_LIST_MAX_AGE_ENV } from './lib/free-lane-list.mjs';
// #2560 — lane-pool may freely import readiness (confirmed no circular import): the advisory scope-lease check
// at acquire. normScope normalizes the declared `--scope`; candidateLaunch is the pure overlap-at-launch query.
import { normScope } from './readiness/scope-lease.mjs';
import { laneGitSignature, readStatusCache, cachedGitFields, writeStatusCache, resolveStatusMaxAgeMs } from './lib/lane-status-cache.mjs';
import { isCherryOutputAllPatchEquivalent } from './lib/git-patch-equivalence.mjs';
import { candidateLaunch } from './readiness/scope-lease-live.mjs';
// #x3jmao3 — the SAME non-busy-wait spin-poll primitive `withNumberingLock` already uses to space its own
// spin-acquire (`we:scripts/readiness/drain-lock.mjs`), reused rather than re-implemented, for `acquire`'s
// own bounded full-pool retry/backoff below. No cycle: drain-lock.mjs never imports lane-pool.
import { sleepSyncMs } from './readiness/drain-lock.mjs';
import { publishPartialFree, readPartialFree, resetBlockedByProbe, retryGitProbe } from './lib/lane-pool-scan.mjs';
import { jitteredDelayMs } from './lib/lane-acquire-backoff.mjs';
// #2748 — REUSE the standalone reaper's PURE core so the "provably-dead lease" verdict is SINGLE-SOURCED with
// `scripts/conveyor/lease-reaper.mjs` (the acquire-native backstop must agree with the periodic reaper, never
// fork its logic). Importing lease-reaper is side-effect-free — its IO shell is gated on the main-module check —
// and forms no cycle (lease-reaper imports only `lib/lane-lease.mjs`, never lane-pool). `readField` reads the
// frontmatter-strict `status:` for the offline item-resolved reap axis (#2603 spoof-safe reader).
// #xkk4lv7 — `prDetailsFromList`/`resolveLeaseItemNum` ADDED: the SAME branch-based item-resolution fallback
// (+ its Fork 2/Option C safety gate) `lease-reaper.mjs`'s own resident pass now drives, imported rather than
// re-derived (this card's Risk 5 — the two reapers must stay single-sourced).
import { classifyReap, reapPlan, prStatesFromList, prStatesByPrNumber, prDetailsFromList, itemNumFromSession, prNumFromSession, resolveLeaseItemNum, restPullToPrStateShape } from './conveyor/lease-reaper.mjs';
import { readField } from './backlog/frontmatter.mjs';
// #3383 — the lane-history ledger (`<lane>/.git/lane-history.jsonl`): one line per acquire/adopt/release/reap,
// so a lane can be traced back to the session/card/PR that used it AFTER its lease is released (today nothing
// records that — see `scripts/lane-whois.mjs`, the reader). Lives in its OWN module (another worker owns this
// file for PR #2606 concurrently) — the four call sites below are the only hook points.
import { appendLaneHistory, laneHistoryEntry, readLaneHistory, lastLaneHistoryEntry } from './lib/lane-history.mjs';
// #4370 — the per-POOL lifecycle audit journal (`<poolDir>/.lane-journal.jsonl`): every lease write/delete and
// every reset/clean below appends one line naming its ACTOR, reason, HEAD before→after and the dirty/ahead/
// unpushed state it found. `check:standards` (`findUnjournaledLaneMutations`) flags a new mutation point here
// that forgets to call `journalLaneEvent`.
import { journalLaneEvent, laneStateSnapshot, laneHead, destructiveActionVerdict, readLaneJournalTail } from './lib/lane-history.mjs';
// #3568 — the shared known-safe-scratch-litter allowlist + cleanup core, reused verbatim by the periodic
// `we:scripts/conveyor/lane-pool-health-watch.mjs` pass so the two never diverge into two separately-maintained
// lists. Side-effect-free at import (no top-level dispatch), like every other `./lib/*.mjs` import above.
// #3383 — `planLitterCleanup` (PURE) is ALSO reused directly by this file's own `litterAdjustedDirty` below,
// the acquire-time twin of `cleanLaneLitter`'s release-time cleanup — same allowlist, same verdict, never a
// second hand-rolled classifier.
import { cleanLaneLitter, planLitterCleanup } from './lib/lane-litter.mjs';
import { salvageLaneCards } from './lib/lane-card-salvage.mjs';
import { pickFreshestTip } from './readiness/scope-lease-collect.mjs';
// #3383 gap 2 (auto-reclaim) — the SAME preservation primitives `lane-whois.mjs` itself uses to prove a lane's
// uncommitted/ahead content is provably preserved (identical blob in origin, or a pushed/patch-equivalent
// commit), reused verbatim by `cmdReclaim`'s own re-check below rather than re-derived. Side-effect-free at
// import: `lane-whois.mjs`'s own `main()` is gated behind `isCliEntry()`, exactly like every other CLI sibling
// this file already imports (`lease-reaper.mjs`, `lib/lane-litter.mjs`, …), so this is not the "unsafe to
// import" shape `we:scripts/operations/operator-queue.mjs`'s own header warns about (that warning is about
// importing `lane-pool.mjs` itself elsewhere — the OPPOSITE direction from this import).
import { gitStatusSummary, aheadCommits, aheadCommitsPreserved, filePreservedInMain } from './lane-whois.mjs';
import { guessCardIds } from './lib/lane-whois-core.mjs';
import { realSalvageIo, redactUrlCredentials, releasePushTarget, salvagePushLane, salvageRefName } from './lib/lane-pool-salvage-push.mjs';
import {
  salvageLane, removeLitterWorktrees, listLitterWorktrees, laneLivenessGate, contentNotOnDisk, operationStopped,
  notInStore, resolveSalvageRoot, refsTrouble, commitsPresent, parseWorktreeList, goneWorktreesHolding, submoduleRepository, findRepositories,
} from './lib/lane-salvage.mjs';
// #x5n4zn3 — the SAME shared budget policy `we:scripts/lib/bounded-child.mjs`'s async `runBounded` rollout
// uses elsewhere (dispatch-plan.mjs's collectors), reused here for its CONSTANTS only (`resolveChildTimeoutMs`
// / the `WE_CHILD_TIMEOUT_MS` env knob), NOT its async primitive — see the `git`/`gitQuiet` header comment
// below for why this file deliberately stays synchronous.
import {
  resolveChildTimeoutMs, NPM_INSTALL_TIMEOUT_MS, NETWORK_GIT_TIMEOUT_MS as SHARED_NETWORK_GIT_TIMEOUT_MS,
} from './lib/bounded-child.mjs';
import { VERIFY_FILENAME, keepMarkerAfterReset, readVerifyMarker } from './lib/lane-verify.mjs';
// xbdixjc — the lane hold rule: every release/reset/remove/reclaim below asks it (pure rule in lane-lease.mjs).
import { checkLaneHold, laneHoldJournalFields, clearLaneAwaitRecords } from './lib/lane-hold-io.mjs';
import { resolveLaneHoldSettings } from './lib/lane-lease.mjs';
import { applyLaneDietConfig, laneDietConfigState, LANE_DEFAULT_FETCH, LANE_OPS_NEGATIVE_FETCH } from './lib/lane-git-diet.mjs';
import { writeLineSync } from './lib/write-all-sync.mjs';
import { pinDeveloperDir, dropGitLocationEnv, laneGitHardeningEnv, scrubGitLocationEnv, scrubGitRepoEnv, scrubRiskyLaneConfig, LANE_CONFIG_LIST_ARGS, laneEnvWithoutOwnFilters, namesLanePrograms, unknownLaneSettings, hidingLaneSettings, originDrift, poolAddress, nestedRepositoryState, nestedRepositoryReason, laneReadArgs, failedForTheHost } from './lib/lane-git-hardening.mjs';
import { laneMaskingConfig, laneRedirectConfig, wellFormedConfigList, withHonestReportingPins } from './lib/health-watch-lane-scan.mjs';
import { readGitIdentity, laneIdentityReport, ensureLaneHooksPath, resolveGitIdentityPlaceholders, GIT_IDENTITY_FIX_HINT } from './lib/git-identity.mjs';
import { renewLeaseMarker, withLaneLeaseMutation } from './lib/lane-lease-io.mjs';
import { diskFloorAdmission } from './lib/disk-floor.mjs';

// #2560 — `--scope=a,b,c` → a normalized, repo-qualified array (empty when the flag is absent/blank).
const parseScopeFlag = (v) => (typeof v === 'string' && v ? normScope(v.split(',')) : []);

// ── tiny arg parsing ──────────────────────────────────────────────────────────────────────────────
const [, , cmd, ...rest] = process.argv;
const flags = {};
const positionals = [];
for (const a of rest) {
  if (a.startsWith('--')) {
    const eq = a.indexOf('=');
    if (eq === -1) flags[a.slice(2)] = true;
    else flags[a.slice(2, eq)] = a.slice(eq + 1);
  } else positionals.push(a);
}

// ── git helpers (throw-on-error wrappers) ───────────────────────────────────────────────────────────
// `opts` merges into execFileSync's options (e.g. `{ timeout: 20_000 }`) — needed by callers that must
// never let a slow/hung git call stall a dispatch acquire, matching the adjacent `gh` call's timeout. 20s,
// not the original 8s: under real concurrent host load a trivial child (even one that ultimately errors
// fast, like `gh` against a non-GitHub origin) can take multiple seconds just to be scheduled, and an
// 8s bound fired with no hang present — silently degrading the reap axis and flaking
// lane-pool-reap-on-acquire.test.mjs red twice on 2026-08-30 (#x01b2gj, mirrors #3011's precedent exactly).
// #xn432dz — READ-ONLY git calls run with `GIT_OPTIONAL_LOCKS=0`. Without it `git status` opportunistically
// takes `index.lock` and REWRITES `.git/index` to refresh stat info — a write per lane per scan, which (with 14
// concurrent `list --acquirable` scans over ~129 lanes, 2026-09-23) fed fseventsd enough events to pin it at
// ~100% CPU. The allowlist is by subcommand so a MUTATING call (fetch/reset/clean/checkout/clone) never gets
// it — optional locks are exactly what a mutating command must keep. `remote` only counts for `get-url`.
const READ_ONLY_GIT = new Set(['status', 'rev-list', 'rev-parse', 'for-each-ref', 'ls-remote', 'cherry', 'ls-tree', 'show', 'symbolic-ref', 'merge-base', 'log', 'cat-file']);
const isReadOnlyGit = (args) => READ_ONLY_GIT.has(args[0]) || (args[0] === 'remote' && args[1] === 'get-url');
// A lane's `.git/config` is agent-writable and this script (and the resident health watch that shells it) runs git in lanes
// the agent may have released, so no git call it makes there may execute a lane-chosen `core.fsmonitor` / hook
// (scripts/lib/lane-git-hardening.mjs). That includes the MUTATING ones: acquire's `checkout -B --force` and refresh's
// `reset --hard` ran a lane-set fsmonitor and post-checkout / reference-transaction hooks (PR #5775 self-review).
// No inherited GIT_DIR / GIT_REFERENCE_BACKEND-style redirect either: a lane write must never land in another repository.
// The process drops it too: lane-whois's status proof, lane-history's snapshot and lane-salvage's refs build their
// git env from process.env (tested in lane-pool-git-diet.test.mjs).
pinDeveloperDir();
dropGitLocationEnv(process.env);
const LANE_GIT_ENV = scrubGitLocationEnv(process.env);
const readOnlyGitEnv = (args) => ({ env: laneGitHardeningEnv(isReadOnlyGit(args) ? { ...LANE_GIT_ENV, GIT_OPTIONAL_LOCKS: '0' } : LANE_GIT_ENV) });
// The transport keys those pins cannot reach (PR #5775 self-review): a lane-set `remote.origin.uploadpack` is multi-valued
// and git uses the FIRST, so no `-c` beats it — `--upload-pack` on the command line does; `protocol.ext.allow=never` beats a
// lane-set `always` for an `ext::` url or `remote.origin.vcs=ext`. The other command-naming transport keys (credential
// helper, `core.gitProxy`, `url.*.insteadOf`, includes) are removed by `scrubRiskyLaneConfig` before each fetch.
const LANE_TRANSPORT_GIT = new Set(['fetch', 'ls-remote']);
// A fetch also never goes on into submodules: the git it starts there reads that repository's own settings.
const laneTransportArgs = (args) => (LANE_TRANSPORT_GIT.has(args[0]) ? ['-c', 'protocol.ext.allow=never', args[0], '--upload-pack=git-upload-pack', ...(args[0] === 'fetch' ? ['--no-recurse-submodules'] : []), ...args.slice(1)] : args);
// #xn432dz — while a bounded `list --acquirable` scan runs, every git child is capped at the scan's REMAINING
// budget, so one hung git can't outlive the overall timeout. A killed child reads as `null` through `tryGit`,
// which some probes read fail-OPEN (e.g. porcelain null ⇒ "clean") — so the scan loop re-checks the deadline
// after every lane and FAILS the whole scan rather than trusting a result produced past it. An explicit
// per-call `timeout` (ls-remote's 20s) still wins. Null outside a scan ⇒ no cap, today's behaviour.
let scanDeadlineMs = null;
const scanTimeoutOpt = () => (scanDeadlineMs === null ? {} : { timeout: Math.max(1, scanDeadlineMs - Date.now()) });
// #x5n4zn3 — the 2026-09-23 incident (#3383): `list --acquirable` (and, worse, `acquire`/`refresh`/`provision`,
// none of which ever set `scanDeadlineMs`) could shell a `git` call with NO timeout at all outside an explicit
// scan, and a stuck one (typically the network transport underneath `fetch`/`ls-remote`, never plain local
// plumbing) ran for up to an hour, burning a whole 45-minute drain pass. EVERY `git()`/`gitQuiet()` call now
// gets a hard DEFAULT ceiling — `resolveChildTimeoutMs()` (5 min, env `WE_CHILD_TIMEOUT_MS`) for the fast local
// plumbing this file mostly does, `NETWORK_GIT_TIMEOUT_MS` (10 min) for the few genuinely network-bound calls
// (fetch/clone) that pass it explicitly — so a hung child fails FAST instead of eating the caller's whole pass.
// `scanTimeoutOpt()`'s shrinking scan-remaining budget and any caller-supplied `opts.timeout` still win when
// smaller (spread last), so this never widens `list --acquirable`'s existing bound, only backstops every OTHER
// command that had none.
//
// DELIBERATELY NOT the async `runBounded` rollout `we:scripts/lib/bounded-child.mjs` also ships (used verbatim
// in `we:scripts/readiness/dispatch-plan.mjs`): `git`/`tryGit`/`gitQuiet` are called from ~40 sites across
// nearly every command in this 2000+ line file (acquire/release/provision/refresh/status/list), so switching
// them to async would ripple `async`/`await` through almost the whole file — exactly the "keep the diff to the
// spawn call sites only" scope #x5n4zn3 was told to respect, since #x3xz8qp is concurrently adding spawn-COUNT
// regression tests over these SAME loops (`aheadIsProvablyPushed`, `cherryAllPatchEquivalent`,
// `otherRemoteHeadsPatchEquivalentBatched`) and a whole-file rewrite here would collide with that work for no
// gain (this file's callers are direct CLI invocations, not a hung-child-inside-a-bigger-async-pass the way
// `dispatch-plan.mjs`'s collectors are).
//
// ACCEPTED RESIDUAL, stated rather than hidden: `execFileSync`'s native `timeout`/`killSignal` kills only the
// immediate `git` pid, not a whole process GROUP the way `runBounded`'s `detached: true` + negative-pid kill
// does — a `git-remote-https`/`ssh` transport helper `git` itself forked could in principle survive past the
// timeout. Every OUTER caller that shells THIS whole script as a child (`we:scripts/readiness/dispatch-plan.mjs`
// via `runBounded`, itself `detached: true`) still reaps that residual case at the process-group level, because
// this script's own `git` children land in the SAME group as the outer `node lane-pool.mjs` process.
// Shared with `resolveLaneAcquireTimeoutMs`, so an outer wrapper around `acquire` is never tighter than this.
const NETWORK_GIT_TIMEOUT_MS = SHARED_NETWORK_GIT_TIMEOUT_MS;
const defaultGitTimeoutOpt = () => ({ timeout: resolveChildTimeoutMs(), killSignal: 'SIGKILL' });
// A network git call (fetch/clone/ls-remote) spawns grandchildren (`index-pack`, ssh) that a plain child-kill timeout
// orphans. Those run under `git-bounded.mjs`, which owns a process group and kills the whole group on timeout.
const BOUNDED_NETWORK_GIT = new Set(['fetch', 'clone', 'ls-remote']);
const git = (args, cwd, opts = {}) => {
  refuseForeignGitDir(cwd);
  const full = laneTransportArgs(laneReadArgs(args));
  const options = { cwd, stdio: ['ignore', 'pipe', 'pipe'], ...defaultGitTimeoutOpt(), ...readOnlyGitEnv(args), ...scanTimeoutOpt(), ...opts };
  // A status read reads work tree files, and can run before the lane's settings are cleaned.
  if (args[0] === 'status') options.env = laneEnvWithoutOwnFilters(cwd, options.env);
  // A command that writes or deletes work tree files is told where they are: no lane setting moves it elsewhere.
  if (['reset', 'clean', 'checkout'].includes(args[0])) options.env = { ...(options.env ?? process.env), GIT_WORK_TREE: cwd };
  // Strip only the final record terminator: Unicode whitespace can be part of a Git ref or path.
  if (!BOUNDED_NETWORK_GIT.has(args[0])) return readGit(laneReadArgs(full), options).replace(/\r?\n$/, ''); // #74d: throws on failure/oversize
  const bounded = boundedGitCommand(full, options.timeout);
  return execRead(bounded.file, bounded.args, { ...options, timeout: options.timeout + BOUNDED_GIT_GRACE_MS }).replace(/\r?\n$/, '');
};
const gitQuiet = (args, cwd, opts = {}) => {
  refuseForeignGitDir(cwd);
  const options = { cwd, encoding: 'utf8', stdio: ['ignore', 'ignore', 'inherit'], timeout: NETWORK_GIT_TIMEOUT_MS, killSignal: 'SIGKILL', env: LANE_GIT_ENV, ...opts };
  const bounded = BOUNDED_NETWORK_GIT.has(args[0]) ? boundedGitCommand(args, options.timeout) : null;
  return execFileSync(bounded ? bounded.file : 'git', bounded ? bounded.args : laneReadArgs(args), bounded ? { ...options, timeout: options.timeout + BOUNDED_GIT_GRACE_MS } : options);
};
const tryGit = (args, cwd, opts = {}) => {
  try {
    return git(args, cwd, opts);
  } catch {
    return null;
  }
};

const { cleanIgnoredBuildOutput } = createBuildOutputCleaner(git);

// Live-fire dispatch test, 2026-08-29: `git fetch origin --prune` crashed `provision`/`acquire` outright —
// "error: cannot lock ref '<ref>': is at X but expected Y" — a transient race over the SHARED object store
// every lane clones `--reference` (two lanes' fetches touching the same `refs/remotes/origin/*` at once).
// On a host running several concurrent sessions this is ORDINARY contention, not a real failure, yet it was
// an uncaught throw that aborted the whole batch — and `acquire`'s OWN fetch (this same call) is the very
// FIRST git command a dispatched delivery agent's brief runs, so an unlucky race there crashed the agent
// before it ever reached `lane-pool acquire`'s own retry-free call. Retry a FEW times with a short backoff,
// matching only this specific ref-lock signature — any other fetch failure (network down, bad remote) still
// throws immediately, unretried, exactly as before.
const FETCH_LOCK_RETRY_ATTEMPTS = 4;
const FETCH_LOCK_RETRY_BASE_MS = 250;
// lane-git-diet — before EVERY lane fetch, make sure the lane's local config excludes `ops/*` from the default
// fetch and keeps fetched objects packed (see ./lib/lane-git-diet.mjs: the ~10 MB verdict-ledger blob landed loose
// in every lane on every fetch). Idempotent; a config failure never blocks the fetch itself.
function ensureLaneDietConfig(dir, current) {
  try {
    const ops = applyLaneDietConfig((args) => git(args, dir, { timeout: LOCAL_GIT_TIMEOUT_MS }), current);
    // Only an unchanged scrub snapshot can describe the mapping used by the following fetch.
    // Config repairs (including removed includes) and recovery retries require a fresh proof read.
    return ops.length === 0 ? current?.effectiveFetchValues : undefined;
  } catch (e) {
    log(`  ⚠ ${dir}: lane git-diet config not applied (${String(e && e.message ? e.message : e).split('\n')[0]})`);
  }
}
function fetchOriginPruneWithRetry(dir, dietConfig) {
  const fetchSpecs = ensureLaneDietConfig(dir, dietConfig);
  retryTransientGit(() => git(['fetch', 'origin', '--prune', '--quiet'], dir, { timeout: NETWORK_GIT_TIMEOUT_MS }), { attempts: FETCH_LOCK_RETRY_ATTEMPTS, baseMs: FETCH_LOCK_RETRY_BASE_MS });
  return fetchSpecs;
}

const expandHome = (p) => (p && p.startsWith('~') ? join(homedir(), p.slice(1)) : p);

// #3265 — the pool root is DERIVED from the checkout, not assumed from `$HOME`. Pure core + its
// rationale live in `./lib/lane-pool-paths.mjs`.
// The checkout ROOT, not the cwd: `defaultPoolRoot` is pure and cannot tell `<checkout>/scripts` from
// `<checkout>`, so handing it a subdirectory would put the pool INSIDE the repo (#1539 reviewer, round 2).
// A lane needs no normalising — `workspaceFor` strips at `.lanes` from any depth — but this is the honest
// input either way. Falls back to the cwd outside a git repo, where there is nothing better to say.
// #x5n4zn3 — a purely-local read (no network) that runs on EVERY invocation, before any command dispatch: a
// short, tight budget (not the generic 5-min default) so a wedged git config/index never stalls the CLI at
// startup. `Math.min` with `resolveChildTimeoutMs()` so the SAME `WE_CHILD_TIMEOUT_MS` env override that tunes
// every other call in this file (and a test wanting a fast bounded-hang proof) also tunes this one, while a
// production run with no override still gets the tighter 15s ceiling, not the generic 5-minute default.
const LOCAL_GIT_TIMEOUT_MS = Math.min(resolveChildTimeoutMs(), 15_000);
// builder-starved-2 (2026-10-07) — a dispatched agent starts in a fresh scratch cwd that is NOT a git repo (#4174)
// and runs `node "<WE_ROOT>/scripts/lane-pool.mjs" acquire …` with no `--repo`. The cwd fallback then found no origin
// and every prepare failed with `could not determine an origin URL`. Outside any git work tree, the checkout this
// script lives in is the honest answer (it IS `<WE_ROOT>`), for both the pool root and the repo to acquire from.
let POOL_ROOT; // declared before the first git call, which looks at it
const CWD_TOP_LEVEL = tryGit(['rev-parse', '--show-toplevel'], process.cwd(), { timeout: LOCAL_GIT_TIMEOUT_MS });
const SCRIPT_CHECKOUT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CHECKOUT_ROOT = checkoutRootFor({ cwdTopLevel: CWD_TOP_LEVEL, scriptCheckout: SCRIPT_CHECKOUT, cwd: process.cwd() });
// #3383 — `guardedPoolRoot` (not the bare `defaultPoolRoot`) so a vitest run that spawns this CLI for real with
// no pool-root override fails LOUDLY and immediately, instead of quietly hammering the shared real pool (see
// that function's own header for the incident this closes). `fail` is a hoisted function declaration further
// down this file, so it's callable here.
try {
  // Resolved, so that a path under it can be compared with it as text.
  POOL_ROOT = resolve(guardedPoolRoot(CHECKOUT_ROOT));
} catch (e) {
  // `fail` calls `process.exit(1)`, which does not itself unwind JS execution — the `throw` right after is a
  // belt-and-suspenders stop so nothing below this line ever runs against an undefined POOL_ROOT in the window
  // before the process actually terminates.
  fail(String(e.message || e));
  throw e;
}

// ── repo descriptor resolution ──────────────────────────────────────────────────────────────────────
const poolRepoName = (origin) => canonicalRepoSlug(origin)?.split('/').at(-1)
  || basename(origin || '').replace(/\.git$/i, '').toLowerCase();
const poolEvidenceLine = (value) => String(value).split(/\r?\n/)[0]
  .replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, ' ').slice(0, 200);

/** Nonfatal qualification: a bad sibling must not prevent trying the next known primary. */
function qualifyPoolPrimary(candidate, poolName) {
  try {
    if (!statSync(candidate).isDirectory()) return { ok: false, reason: 'not a directory' };
    const env = laneGitHardeningEnv({ ...scrubGitRepoEnv(process.env), GIT_OPTIONAL_LOCKS: '0' });
    const options = { timeout: LOCAL_GIT_TIMEOUT_MS, env };
    const singleLine = (out, probe) => {
      if (!out || /[\r\n]/.test(out)) throw new Error(`${probe}: empty or ambiguous output`);
      return out;
    };
    const topLevel = singleLine(git(['rev-parse', '--show-toplevel'], candidate, options), 'git rev-parse --show-toplevel');
    const paths = [candidate, topLevel];
    for (const dir of [candidate, topLevel]) {
      const gitDir = resolve(dir, singleLine(git(['rev-parse', '--git-dir'], dir, options), 'git rev-parse --git-dir'));
      const commonDir = resolve(dir, singleLine(git(['rev-parse', '--git-common-dir'], dir, options), 'git rev-parse --git-common-dir'));
      paths.push(gitDir, commonDir, dirname(commonDir));
    }
    // Unlike a best-effort realpath fallback, an unreadable owner is never evidence of a primary.
    const roots = [resolve(POOL_ROOT)];
    try { roots.push(realpathSync(POOL_ROOT)); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    for (const path of paths) {
      for (const ownedPath of [resolve(path), realpathSync(path)]) {
        if (roots.some(root => ownedPath === root || ownedPath.startsWith(`${root}${sep}`))
          || ownedPath.split(sep).some(part => /^lane-\d+$/.test(part))) {
          return { ok: false, reason: 'lane-shaped owner or path under a pool root' };
        }
      }
    }
    const origin = singleLine(git(['remote', 'get-url', 'origin'], candidate, options), 'git remote get-url origin');
    if (poolRepoName(origin) !== poolName.toLowerCase()) return { ok: false, reason: `origin names ${poolEvidenceLine(poolRepoName(origin))}, expected ${poolName}` };
    return { ok: true };
  } catch (error) {
    return { ok: false, reason: poolEvidenceLine(error?.stderr || error?.cause?.stderr || error.message) };
  }
}

function resolveRepo(repoFlags = flags) {
  const originSource = repoFlags.origin || repoFlags.reference || repoFlags.repo ? 'explicit' : 'caller';
  // The inherited smoke origin belongs to the caller. Explicit repository/pool selection (including
  // cross-pool recovery's recursive calls) must resolve that primary's own origin instead.
  const inheritedOrigin = !repoFlags.reference && !repoFlags.repo && !repoFlags.pool
    ? process.env.LANE_POOL_CANONICAL_ORIGIN?.trim() : undefined;
  repoFlags = { ...repoFlags, origin: repoFlags.origin || inheritedOrigin };
  const repoPath = resolve(expandHome(repoFlags.repo) || (CWD_TOP_LEVEL ? process.cwd() : CHECKOUT_ROOT));
  const referencePath = resolve(expandHome(repoFlags.reference) || repoPath);
  // An inherited lane Git context must not override an explicitly selected primary.
  // Scrub BEFORE hardening: the hardening appends its pins after any inherited GIT_CONFIG_COUNT entries, so an
  // inherited GIT_CONFIG_KEY_n=remote.origin.url would otherwise survive as the "canonical" origin.
  const env = laneGitHardeningEnv({ ...scrubGitRepoEnv(process.env), GIT_OPTIONAL_LOCKS: '0' });
  const gitOptions = { timeout: LOCAL_GIT_TIMEOUT_MS, env };
  const topLevel = tryGit(['rev-parse', '--show-toplevel'], referencePath, gitOptions) || referencePath;
  const needsOrigin = ['acquire', 'provision', 'refresh', 'remove', 'trim', 'reclaim', 'salvage-unpushed'].includes(cmd)
    || (cmd === 'list' && repoFlags.acquirable);
  // GC and release can maintain leases without a trusted origin, but recovery must never forward a lane remote.
  let canonicalOrigin = true;
  let smokeOrigin = null;
  let discoveredPrimaryPath = null;
  let referenceValidated = false; // true only when the ownership scan above proved the reference is not a lane
  let originBase = topLevel;
  const poolRoots = [resolve(POOL_ROOT), resolveReal(POOL_ROOT)];
  // A linked worktree outside the pool still shares its owner's config (and remote), so its real owner
  // (the git dir and the common dir) is checked too: a worktree of a lane is refused wherever it sits on
  // disk. A worktree of a non-lane primary stays usable (the daemon rebuild smoke runs from one).
  // An unreadable owner is refused: a failed read must not fall back to the path-only check.
  // The reference/cwd can itself be an agent-owned lane. Never promote its remote
  // into the trust anchor for a preservation proof, even for --dry-run or --pool.
  // Check both the supplied path and Git's answer (core.worktree can redirect it),
  // before and after symlink resolution. Recognize lane-N in other pool roots too;
  // ambiguous lane-shaped checkouts must supply --origin or a primary --reference.
  const scanOwnership = () => {
    let unreadableOwner = false;
    const owners = [];
    const gitOwnerPaths = [referencePath, topLevel].flatMap((dir) => {
      const [gitDir, commonDir] = ['--git-dir', '--git-common-dir'].map((arg) => {
        const out = tryGit(['rev-parse', arg], dir, gitOptions);
        return out ? resolve(dir, out) : null;
      });
      if (!gitDir || !commonDir) unreadableOwner = true;
      owners.push({ gitDir, commonDir });
      return [gitDir, commonDir, commonDir && dirname(commonDir)].filter(Boolean);
    });
    const originSourcePaths = [referencePath, topLevel, ...gitOwnerPaths].flatMap(path => [resolve(path), resolveReal(path)]);
    const laneShaped = unreadableOwner || originSourcePaths.some(path => poolRoots.some(root => path === root || path.startsWith(`${root}${sep}`))
      || path.split(sep).some(part => /^lane-\d+$/.test(part)));
    return { unreadableOwner, owners, originSourcePaths, laneShaped };
  };
  if (!repoFlags.origin && (needsOrigin || cmd === 'gc' || cmd === 'release')) {
    const { unreadableOwner, owners, originSourcePaths, laneShaped } = scanOwnership();
    if (laneShaped) {
      // Old live daemons export the smoke owner, but not LANE_POOL_CANONICAL_ORIGIN.
      // Trust that owner only for its own named, linked candidate; a lane's remote is never an anchor.
      const liveClone = process.env.WE_SMOKE_LIVE_CLONE;
      if (!unreadableOwner && liveClone && /\.candidate-[^/]+$/.test(basename(topLevel))) {
        try {
          const liveRoot = realpathSync(liveClone);
          const paths = [...originSourcePaths, resolve(liveClone), liveRoot];
          if (!paths.some(path => path.split(sep).some(part => /^lane-\d+$/.test(part)))
            && owners.every(({ gitDir, commonDir }) => realpathSync(gitDir) !== realpathSync(commonDir)
              && realpathSync(dirname(commonDir)) === liveRoot)) {
            smokeOrigin = tryGit(['remote', 'get-url', 'origin'], liveRoot, gitOptions);
            originBase = liveRoot;
          }
        } catch { /* Missing or unreadable ownership evidence keeps the existing refusal. */ }
      }
      // Run from inside a lane (a release/gc cwd): the lane's own remote is no anchor, but the pool's primary checkout
      // is found by name in the workspace, never from lane-controlled paths.
      if (!smokeOrigin && !unreadableOwner && (cmd === 'release' || cmd === 'gc')) {
        const primary = findPrimaryForPool({
          workspaceDir: dirname(resolve(POOL_ROOT)), poolName: originSourcePaths.map(poolNameFromLanePath).find(Boolean),
          readOrigin: (dir) => tryGit(['remote', 'get-url', 'origin'], dir, gitOptions),
        });
        if (primary) { smokeOrigin = primary.origin; originBase = primary.path; discoveredPrimaryPath = primary.path; }
      }
      canonicalOrigin = !!smokeOrigin;
      if (!canonicalOrigin && needsOrigin) fail(`${cmd} requires a canonical origin outside lane config — pass --origin=<url> or --reference=<primary-checkout> (looked in ${topLevel})`);
    } else {
      referenceValidated = true;
    }
  }
  const rawOrigin = repoFlags.origin || smokeOrigin || tryGit(['remote', 'get-url', 'origin'], topLevel, gitOptions);
  // A configured local path belongs to the primary checkout. Explicit --origin paths belong to the caller.
  const originUrl = !repoFlags.origin && rawOrigin && !/^[^/]*:/.test(rawOrigin)
    ? resolve(originBase, rawOrigin) : rawOrigin;
  // #2667 — `--pool=<name>` selects a pool DIRECTLY by its directory name under POOL_ROOT, bypassing origin-URL
  // derivation. It is the pool selector for the READ / RELEASE ops (status / list / path / release) that need
  // only `poolDir` — e.g. the main session releasing a cross-locus couple's lingering lease in the `plateau-app`
  // pool from the WE checkout, without needing a plateau-app checkout path. When `--pool` names the pool an
  // undeterminable origin URL is NOT fatal for metadata-only operations. Operations that clone, fetch,
  // or prove preservation need a canonical origin at startup; a lane-controlled remote is no fallback.
  const explicitPool = typeof repoFlags.pool === 'string' && repoFlags.pool ? repoFlags.pool : null;
  // --pool changes the target, not the authority for its remote. Resolve that
  // primary before any recovery caller can reuse the caller checkout's origin.
  // Explicit --origin / --reference remain authoritative, even when unresolved.
  if ((cmd === 'gc' || cmd === 'release') && explicitPool && !repoFlags.origin && !repoFlags.reference
    && explicitPool !== basename(originUrl || '').replace(/\.git$/, '')) {
    const selectedRepo = resolveRepo({ ...repoFlags, reference: join(dirname(topLevel), explicitPool) });
    // Origin authority comes from the selected primary; release still cleans the caller's registry.
    return cmd === 'release' ? { ...selectedRepo, registryReferencePath: topLevel } : selectedRepo;
  }
  // Growth binds the named pool's own primary. Recovery/deletion/push binding is deferred;
  // those commands must refuse here, before they inspect or mutate any lane.
  if ((needsOrigin || cmd === 'salvage-unpushed') && explicitPool && !repoFlags.origin && !repoFlags.reference && !repoFlags.repo
    && poolRepoName(originUrl) !== explicitPool.toLowerCase()) {
    const meta = Object.values(CONSTELLATION_REPOS).find(entry => entry.slug.split('/').at(-1).toLowerCase() === explicitPool.toLowerCase());
    const candidates = [...new Set([explicitPool, ...(meta?.dirs || [])])].map(name => join(dirname(topLevel), name));
    const binding = cmd === 'acquire' || cmd === 'provision' || (cmd === 'list' && repoFlags.acquirable);
    const reasons = [];
    for (const candidate of candidates) {
      const qualification = binding ? qualifyPoolPrimary(candidate, explicitPool)
        : { ok: false, reason: `automatic primary binding is deferred for ${cmd}` };
      if (qualification.ok) {
        // Re-read ownership and origin, rather than promoting qualification's earlier snapshot.
        const selectedRepo = resolveRepo({ ...repoFlags, reference: candidate });
        if (poolRepoName(selectedRepo.originUrl) !== explicitPool.toLowerCase()) {
          fail(`${cmd} --pool=${explicitPool}: primary origin changed during resolution — pass --reference=<${explicitPool} checkout> or --origin=<url>`);
        }
        return { ...selectedRepo, originSource: `primary:${candidate}` };
      }
      reasons.push(`${candidate}: ${qualification.reason}`);
    }
    fail(`${cmd} --pool=${explicitPool}: no primary checkout for pool ${explicitPool} whose origin names ${explicitPool} (looked in ${reasons.join(', ')}) — pass --reference=<${explicitPool} checkout> or --origin=<url>`);
  }
  if (!originUrl && !explicitPool) {
    fail(`could not determine an origin URL — pass --origin=<url> (looked in ${topLevel})`);
  }
  if (!originUrl && needsOrigin) {
    fail(`${cmd} requires a canonical origin for pool ${explicitPool} — pass --origin=<url> (looked in ${topLevel})`);
  }
  const name = explicitPool || repoFlags.name || basename(originUrl).replace(/\.git$/, '');
  // Only discover a default when --branch is absent; explicit-branch acquire must not pay for an unused probe.
  const integrationBranch = cmd === 'acquire' && flags.at !== undefined ? undefined : repoFlags.branch;
  const head = integrationBranch ? null : tryGit(['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'], topLevel, gitOptions);
  const branch = integrationBranch || (head ? head.replace(/^origin\//, '') : 'main');
  // alternatesReferencePath: the object store lanes may borrow. A primary found by name replaces the invoking lane.
  const alternatesReferencePath = discoveredPrimaryPath || (referenceValidated ? topLevel : null);
  // primaryPath: the checkout whose own auth config the release proof may use (PR #6319 send-back). Only a primary
  // found by name or a reference the ownership scan proved is not a lane — also when an explicit --origin skipped the
  // origin scan above. Null means no validated primary: the proof then runs under the strict lane transport rules.
  const primaryPath = alternatesReferencePath
    || (repoFlags.origin && (cmd === 'gc' || cmd === 'release') && !scanOwnership().laneShaped ? topLevel : null);
  return { name, originUrl: canonicalOrigin ? originUrl || null : null, originSource, referencePath: topLevel, alternatesReferencePath, primaryPath, branch, poolDir: join(POOL_ROOT, name) };
}

const laneDir = (repo, n) => join(repo.poolDir, `lane-${n}`);

/**
 * Is this checkout a shallow clone? Returns `null` when the probe itself fails, which `referenceArgs` reads as
 * "not proven shallow" — degrading to today's behaviour rather than dropping object sharing on a failed `git`.
 */
const isShallowRepo = (dir) => {
  const out = tryGit(['rev-parse', '--is-shallow-repository'], dir);
  return out === null ? null : out === 'true';
};

// Classify launch paths without Git; resolveRepo retains origin/ownership rules for external worktrees.
function launchLaneOf(repo) {
  return [repo.referencePath, repo.registryReferencePath].filter(Boolean).some(path =>
    [path, resolveReal(path)].some(candidate => candidate.split(sep).some(part => /^lane-\d+$/.test(part))));
}

/** #3265 — the DECISION is pure and lives in `./lib/lane-pool-paths.mjs`; this just supplies the probe. */
const cloneReferenceArgs = (p) => referenceArgs(p, isShallowRepo(p));

// ── per-lane dev-server ports (#1997, per #1996 Fork 2) ──────────────────────────────────────────────
// A lane boots its own `npm run dev` on a deterministic per-index port pair, so N clones never collide.
// The formula is a PURE function of the lane index (no free-port scan, no registry — the pool index IS
// the allocator, #1996 Fork 2(a)): index N → BAND_BASE + 100 + N*10. The primary checkout keeps the band
// base (e.g. WE's 3000/8080 — the human's `npm start`). Config reads these via `.env.local` (vite.config
// reads `process.env`, the dev script reads `${WE_*_PORT:-default}`), with `strictPort` so a squatted
// port fails loud rather than silently binding the next one (which would desync the 11ty proxy target).
//
// Per-repo bands (#1996): WE `3000`/`8080`; plateau-app `4000`; FUI `6000`/`6080`. Only repos whose dev
// servers are env-driven need an entry here; a repo with no band writes no `.env.local` (harmless no-op).
const PORT_BANDS = {
  'web-everything': { WE_VITE_PORT: 3000, WE_ELEVENTY_PORT: 8080 },
  webeverything: { WE_VITE_PORT: 3000, WE_ELEVENTY_PORT: 8080 },
};
function laneEnvLocal(repo, n) {
  const band = PORT_BANDS[repo.name];
  if (!band) return null; // repo has no env-driven dev band → nothing to generate
  const body = Object.entries(band)
    .map(([key, base]) => `${key}=${base + 100 + n * 10}`)
    .join('\n');
  return (
    `# Generated by scripts/lane-pool.mjs (#1997) — deterministic per-lane dev-server ports.\n` +
    `# Lane ${n} of pool "${repo.name}"; regenerated on provision/refresh, do not edit by hand.\n` +
    body +
    '\n'
  );
}
// Write AFTER refreshLane's `git clean -fd` (which would otherwise remove this untracked file). `.env.local`
// is git-ignored so a lane never commits it.
function writeLaneEnv(repo, n) {
  // Rides every provision/refresh/acquire call site: point the lane at the tracked hooks so the pre-commit guards
  // (incl. the placeholder-author guard) run even when npm `prepare` never did (`--no-install`, `--reference` clone).
  // Default runner on purpose: NOT laneGitHardeningEnv, which pins core.hooksPath=/dev/null and would hide the value
  // an agent's own commit resolves. Its runner carries every OTHER pin plus no-lazy-fetch (laneHooksGitArgs), so the
  // check's own `ls-files` / `config` calls run no lane-chosen command.
  const hooks = ensureLaneHooksPath(laneDir(repo, n), { log });
  if (!['ok', 'set', 'skipped'].includes(hooks.status)) {
    // Throw so acquire's existing refused-claim handler restores/releases the lease before trying again.
    throw new Error(`lane-${n}: core.hooksPath could not be secured (${hooks.detail ?? hooks.status}) — pre-commit guards are not verified; refusing to provision this lane`);
  }
  const contents = laneEnvLocal(repo, n);
  if (contents === null) return;
  const envFile = join(laneDir(repo, n), '.env.local');
  // Written new each time: a file or a link that has the name is taken away, not written into.
  rmSync(envFile, { force: true });
  writeFileSync(envFile, contents, { flag: 'wx' });
}

// #x9fbg1x — same "write AFTER refreshLane's `git clean -fd`" timing as `writeLaneEnv` above, and the same
// reason: `.claude/settings.local.json` is untracked (`.gitignore`'d), so a plain `git clean -fd` would
// otherwise remove it right back out from under a lane this call just "provisioned". Idempotent and
// additive (see `ensureWorktreeIsolationOff`'s own doc) — safe to call on every provision/refresh/acquire,
// never only once at a lane's first clone, so a lane provisioned BEFORE this fix existed still picks it up
// the next time it is touched.
//
// GATED ON `.claude/` ALREADY EXISTING IN THE CHECKOUT (reproduced live against a from-scratch fixture while
// building this fix). This repo's own `.claude/` is never empty — `.claude/settings.json` is tracked — so a
// lane clone of THIS repo always has the directory already, and the new `settings.local.json` lands as its
// OWN individual `git status --porcelain` line (which the litter allowlist's exact-path entry matches). But a
// checkout with NO tracked `.claude/` entry at all (a different constellation pool this same lane-pool.mjs
// also serves — plateau-app, frontierui; confirmed NOT to have this convention yet, we:backlog/3170-*.md) would
// otherwise get a brand-new, WHOLLY untracked `.claude/` directory the very first time this runs — and git
// collapses a wholly-untracked directory to ONE porcelain line (`?? .claude/`) that no per-FILE allowlist entry
// can ever match, misreading the whole lane as dirty. Skipping the write there is strictly narrower than the
// repo-wide tracked-settings.json approach this card replaces, never broader — and matches #3170's own ruling
// that a sibling repo's own convention must be confirmed before assuming this repo's applies.
function writeLaneClaudeSettings(repo, n) {
  const dir = laneDir(repo, n);
  if (!existsSync(join(dir, '.claude'))) return;
  ensureWorktreeIsolationOff({ cwd: dir });
}

// ── constellation sibling clones for the WE pool (#2166 → #2282 → #2349) ─────────────────────────────
// Every WE grid page SSRs through the pinned FUI build-artifact, resolved by
// `scripts/lib/component-render-build-hook.cjs` at the FIXED relative path `../frontierui/dist/tools/
// component-render/cli.mjs` — i.e. a `frontierui` checkout SIBLING of the WE repo root. In the primary
// checkout that sibling is `~/workspace/frontierui`; but a lane clone lives at `<poolDir>/lane-N`, whose
// parent (`<poolDir>`) has no `frontierui` — so `build:docs` / `eleventy --serve` / any rendered
// verification HARD-FAILS in a solo/interactive WE lane ("pinned FUI artifact missing"). The #1943
// orchestrator only provisions per-repo pools for items whose *impl* spans FUI; this render dependency is
// UNCONDITIONAL (independent of whether the edited item touches FUI), so it can't be gated behind that
// affected-repo detection — the pool itself must carry the sibling. A plain `plateau-app` sibling is
// what a lane's dev server reads the dev panel from when it is started with `WE_DEV_PANEL=1`.
//
// Original fix (#2166): a SYMLINK at `<poolDir>/frontierui` to the primary checkout's real `frontierui`
// sibling. Ratified in #2282 (docs/agent/platform-decisions.md#pool-siblings-real-built-clones) and
// generalized here (#2349): the pool-root sibling is now a REAL, PUSHABLE git clone, not a symlink — one
// clone per sibling repo serves BOTH consumers at the same `../<name>` path a lane resolves — WE-lane
// render reads its BUILT `dist/`, and the drain's cross-repo rebase-drop (`merge-ai-prs.mjs`
// `siblingCloneDir`, unchanged — it already resolves `../<name>`) fetches/pushes its `origin`. Safe to
// share: rebase-drop is pure git plumbing (merge-tree → commit-tree → push, no checkout), so it only
// mutates git objects/refs — disjoint from render's `dist/` reads. The symlink's one lost behavior: render
// no longer reflects the primary checkout's uncommitted FUI WIP, only its committed `main` — freshness
// ownership moves to this provisioner, which rebuilds `dist/` (via the sibling's own `build:tools`, where
// it has one — frontierui does, plateau-app doesn't) on every provision/refresh.
//
// Idempotent: a clean, up-to-date clone is fetched + fast-forwarded + rebuilt (cheap — ~1.2s for FUI); a
// missing clone is created (`--reference` the primary sibling for fast local object-sharing, same pattern
// as `cloneLane`); a legacy pre-#2282 symlink is replaced with a real clone; a DIRTY or AHEAD clone (like a
// lane, #2267) is left untouched rather than reset-away, since it is now real, pushable, mutable state.
// Only the WE pool (identified by a PORT_BANDS entry — the same signal that marks the env-driven dev band)
// provisions siblings; other pools no-op. If the primary sibling is absent (no local checkout to derive an
// origin URL from) we WARN (not fail) — the pool is still usable for non-render work.
const SIBLING_REPO_NAMES = ['frontierui', 'plateau-app'];

function primarySiblingPath(repo, name) {
  // A sibling repo is the sibling of the PRIMARY WE checkout (the pool's reference repo), e.g.
  // ~/workspace/webeverything → ~/workspace/frontierui / ~/workspace/plateau-app.
  return join(dirname(repo.referencePath), name);
}

function siblingHasBuildTools(dir) {
  try {
    const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
    return !!(pkg && pkg.scripts && pkg.scripts['build:tools']);
  } catch {
    return false;
  }
}

function buildSibling(dir, name) {
  if (!siblingHasBuildTools(dir)) return; // e.g. plateau-app — a plain clone is enough (#2282)
  // A sibling with a `build:tools` needs its OWN `node_modules` first: the clone is `--reference`d
  // (shared git objects, NOT node_modules) and FUI's build-tools.mjs statically `import esbuild` + runs
  // `npx tsc`, so on a fresh clone it throws ERR_MODULE_NOT_FOUND before it can emit `dist/`. Install deps
  // exactly as WE lanes do (idempotent via the .git deps marker → no reinstall on a warm refresh, #2349).
  try {
    ensureDeps(dir);
  } catch (e) {
    log(`  ⚠ ${name} sibling deps install failed — build:tools will likely fail too (${e.message})`);
  }
  log(`  building ${name} sibling (npm run build:tools) …`);
  try {
    // #x5n4zn3 — generous (a real build), but never unbounded: a wedged build must fail this ONE sibling, not
    // hang the whole `provision`/`refresh` pass.
    execFileSync('npm', ['run', 'build:tools'], { cwd: dir, stdio: 'inherit', timeout: NPM_TIMEOUT_MS, killSignal: 'SIGKILL' });
  } catch (e) {
    log(`  ⚠ ${name} sibling build:tools failed — WE-lane render may see a stale/missing dist/ (${e.message})`);
  }
}

function ensureOneSibling(repo, name, { force = false } = {}) {
  const dest = join(repo.poolDir, name);
  const primary = primarySiblingPath(repo, name);

  // Replace a pre-#2282 render-only symlink (or any other symlink) with a real clone.
  let existing = null;
  try {
    existing = lstatSync(dest);
  } catch {
    existing = null;
  }
  if (existing && existing.isSymbolicLink()) {
    rmSync(dest, { force: true });
    existing = null;
    log(`  replacing legacy ${dest} symlink with a real pushable clone (#2282)`);
  }

  if (existing && !existsSync(join(dest, '.git'))) {
    // A real dir/file squats the sibling path that isn't a git repo — don't clobber it.
    log(`  ⚠ ${dest} exists and is not a git clone — leaving it; ${name} sibling not (re)provisioned.`);
    return;
  }

  const rawOrigin = existsSync(primary) ? tryGit(['remote', 'get-url', 'origin'], primary) : null;
  // A relative path of the primary's is read from the primary checkout, not from the caller's folder. The path itself
  // stays as written: `..` after a link goes on from where the link leads, which is how git reads it.
  const originUrl = rawOrigin && !/^[^/]*:/.test(rawOrigin) && !isAbsolute(rawOrigin) ? `${resolve(primary)}/${rawOrigin}` : rawOrigin;
  if (!existing) {
    if (!originUrl) {
      log(
        `  ⚠ ${name} sibling source ${primary} not found/has no origin — WE lane build:docs/dev-serve or ` +
          `the drain's cross-repo rebase-drop will skip ${name} until it is present.`,
      );
      return;
    }
    const ref = cloneReferenceArgs(primary);
    log(`  clone ${name} sibling ← ${originUrl} ${ref.length ? `(--reference ${primary})` : '(no --reference: shallow)'} …`);
    try {
      gitQuiet(['clone', '--quiet', '-c', 'gc.auto=0', ...ref, '--', originUrl, dest]);
    } catch (e) {
      // Unlike the old symlink (pure filesystem, no network), this is a real `git clone` of `originUrl` —
      // best-effort: a network blip / auth failure / moved remote must WARN and move on, not crash the
      // whole provision/refresh (which would otherwise abort AFTER every WE lane already succeeded, #2349).
      log(`  ⚠ ${name} sibling clone failed — WE lane build:docs/dev-serve or the drain's cross-repo ` + `rebase-drop will skip ${name} until it is provisioned (${e.message})`);
      rmSync(dest, { recursive: true, force: true }); // don't leave a partial/broken clone behind
      return;
    }
  }

  // With no address in the pool there is nothing to set the clone's own one from, so it is not fetched or reset.
  if (!originUrl) {
    log(`  ${name} sibling: SKIPPED (its address in the pool is not known)`);
    return;
  }

  // Apply to existing siblings too; an unusable clone must still reach its fetch/recovery path.
  tryGit(['config', '--local', 'gc.auto', '0'], dest);
  const branchRef = tryGit(['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'], dest);
  const branch = branchRef ? branchRef.replace(/^origin\//, '') : 'main';
  try {
    scrubClaimedLaneConfig(dest, 'before sibling fetch', { refuse: refuseLane, hidden: !force, origin: originUrl }); // the fetch must run no lane-set credential helper / proxy (see laneTransportArgs)
  } catch (e) {
    if (!e?.laneLocalRefusal && !e?.hostFailed) throw e;
    log(`  ${name} sibling: SKIPPED (${e.message})`);
    return;
  }
  if (tryGit(['fetch', 'origin', '--prune', '--quiet'], dest, { timeout: NETWORK_GIT_TIMEOUT_MS }) === null) {
    log(`  ${name} sibling: SKIPPED (origin cannot be fetched)`);
    return;
  }

  if (!force) {
    // #2267-style data-loss guard, now load-bearing here too: this clone is real & pushable (unlike the
    // #2166 symlink it replaces), so an unconditional reset/clean could destroy in-flight local state.
    const { dirty, ahead, probeFailed } = laneDirtyOrAhead(dest, branch);
    if (probeFailed || dirty || ahead > 0) {
      log(`  ${name} sibling: SKIPPED reset (dirty/ahead) — use --force to override; skipping rebuild too`);
      return;
    }
  }

  const fetched = broughtByFetch(dest, branch);
  if (!fetched) {
    log(`  ${name} sibling: SKIPPED reset (${notBrought(branch)})`);
    return;
  }
  // The settings are read again right before the checkout and before the reset: each takes long enough for them to change.
  const readAgain = () => {
    try {
      scrubClaimedLaneConfig(dest, 'before sibling reset', { refuse: refuseLane, hidden: !force });
      return true;
    } catch (e) {
      if (!e?.laneLocalRefusal) throw e;
      log(`  ${name} sibling: SKIPPED reset (${e.message})`);
      return false;
    }
  };
  if (!readAgain()) return;
  tryGit(['checkout', '--quiet', '-B', branch, fetched], dest);
  followOrigin(dest, branch);
  if (!readAgain()) return;
  // journal-exempt: a pool-root constellation SIBLING clone, not a `lane-N` (the journal is per lane).
  tryGit(['reset', '--hard', fetched, '--quiet'], dest);
  tryGit(['clean', '-fd', '--quiet'], dest);
  buildSibling(dest, name);
}

function ensureRepoSiblings(repo, opts = {}) {
  if (!PORT_BANDS[repo.name]) return; // not the WE pool → no unconditional sibling dependency
  for (const name of SIBLING_REPO_NAMES) ensureOneSibling(repo, name, opts);
}

// ── heal-siblings (R817) — Forge's remote-exec needs ../frontierui next to every lane ───────────────────
// Self-heal for the constellation siblings, run by the `gc` tick (and by hand: `heal-siblings [--dry-run]`).
// It acts ONLY on: (1) a pool-root sibling that is ABSENT or a DANGLING symlink → the existing
// ensureRepoSiblings/ensureOneSibling path recreates a real clone; (2) a DANGLING symlink at
// <primary sibling>/<name> (e.g. ~/workspace/frontierui/frontierui) → removed (symlink only; rmSync on a
// symlink never follows it). A live symlink, a real dir/file, a dirty clone and an untracked `.claude/` are
// never touched. A lock file bounds concurrent/slow runs: a held, non-stale lock means "skip this tick".
const HEAL_LOCK_STALE_MS = 15 * 60 * 1000;

function lstatOrNull(p) {
  try { return lstatSync(p); } catch { return null; }
}

function planSiblingHeal(repo) {
  const plan = { removeDangling: [], recreate: [] };
  for (const name of SIBLING_REPO_NAMES) {
    const link = join(primarySiblingPath(repo, name), name);
    const l = lstatOrNull(link);
    if (l && l.isSymbolicLink() && !existsSync(link)) plan.removeDangling.push(link);
    const dest = join(repo.poolDir, name);
    const d = lstatOrNull(dest);
    if (!d || (d.isSymbolicLink() && !existsSync(dest))) plan.recreate.push(name);
  }
  return plan;
}

function takeHealLock(repo) {
  const lock = join(repo.poolDir, '.heal-siblings.lock');
  const st = lstatOrNull(lock);
  if (st && Date.now() - st.mtimeMs > HEAL_LOCK_STALE_MS) rmSync(lock, { force: true });
  try {
    closeSync(openSync(lock, 'wx'));
    return lock;
  } catch {
    return null;
  }
}

function healSiblings(repo, { dryRun = false } = {}) {
  if (!PORT_BANDS[repo.name]) return { skipped: 'not-we-pool' };
  const plan = planSiblingHeal(repo);
  if (!plan.removeDangling.length && !plan.recreate.length) return { plan, changed: false };
  log(`heal-siblings${dryRun ? ' (dry run)' : ''}: remove dangling symlink(s) [${plan.removeDangling.join(', ') || 'none'}]; recreate pool sibling(s) [${plan.recreate.map((n) => join(repo.poolDir, n)).join(', ') || 'none'}]`);
  if (dryRun) return { plan, changed: false, dryRun: true };
  mkdirSync(repo.poolDir, { recursive: true });
  const lock = takeHealLock(repo);
  if (!lock) {
    log('heal-siblings: another heal is in flight (lock held) — skipping this pass');
    return { plan, changed: false, skipped: 'lock-held' };
  }
  try {
    for (const link of plan.removeDangling) {
      const now = lstatOrNull(link);
      if (!now || !now.isSymbolicLink() || existsSync(link)) continue; // changed since planning → leave it
      rmSync(link, { force: true });
      log(`heal-siblings: removed dangling symlink ${link}`);
    }
    for (const name of plan.recreate) ensureOneSibling(repo, name);
  } finally {
    try { unlinkSync(lock); } catch { /* already gone */ }
  }
  return { plan, changed: true };
}

function cmdHealSiblings(repo) {
  healSiblings(repo, { dryRun: !!flags['dry-run'] });
}

// ── lane-ports registry (#2139) — item → lane page-port mapping for the main-checkout proxy ─────────
// The primary checkout's Vite server (vite.config.mts `lanePageProxy`) keeps `:3000` the single review
// URL by forwarding a lane-claimed item's `/backlog/<NNN>…/` page to the owning lane's dev server. The
// mapping lives in `.claude/lane-ports.json` in the PRIMARY checkout (the pool's reference repo): the
// dispatcher `map`s an item when it assigns it to a lane, and entries are cleared on `unmap`, lane
// `remove`, and `refresh` (a reset lane no longer renders the item). Only pools with a PORT_BANDS entry
// have page ports; `map` on a band-less pool fails loud.
const registryPath = (repo) => join(repo.referencePath, '.claude', 'lane-ports.json');
function lanePagePort(repo, n) {
  const band = PORT_BANDS[repo.name];
  if (!band) return null;
  const [, base] = Object.entries(band)[0]; // first band key is the repo's front-door (Vite) port
  return base + 100 + n * 10;
}
function readPortRegistry(repo) {
  const file = registryPath(repo);
  if (!existsSync(file)) return {};
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}
function writePortRegistry(repo, entries) {
  const file = registryPath(repo);
  mkdirSync(join(repo.referencePath, '.claude'), { recursive: true });
  writeFileSync(file, JSON.stringify(entries, null, 2) + '\n');
}
function unmapLanes(repo, lanes) {
  const entries = readPortRegistry(repo);
  // #3466 round 2 — match by lane NUMBER **and** the entry's own `repo` field, never lane number alone: two
  // different pools sharing a lane number (a pool's index space is per-pool, #1996) are NOT the same lane, and
  // `registerItemsToLane` always stamps `repo: repo.name` on every entry it writes, so this is available on
  // every entry an unmap can legitimately be asked to drop. Without this, an unmap scoped to one pool (a reset,
  // a release, an acquire's pre-clear) could silently delete a DIFFERENT, still-live item's entry in another
  // pool purely because both happen to reuse the same lane number — reproduced live via the acquire-time
  // pre-clear path in lane-pool-release-item-map.test.mjs.
  const dropped = Object.keys(entries).filter((num) => lanes.includes(entries[num].lane) && entries[num].repo === repo.name);
  if (dropped.length === 0) return;
  for (const num of dropped) delete entries[num];
  writePortRegistry(repo, entries);
  log(`  unmapped item(s) ${dropped.join(', ')} (lane ${lanes.join(', ')}) from ${registryPath(repo)}`);
}

// #2616 — the SHARED registry writer both `map` (the #2139 review-proxy) and acquire-time population use: record
// item(s) → this lane in the PRIMARY checkout's lane-ports registry. `port` is the lane's page-port when the pool
// has a PORT_BANDS entry (what the #2139 proxy forwards on); it is OMITTED for a band-less pool, because the #2616
// health-stall scan reverse-derives lane→num from `{ lane }` alone and needs no port. Each item id is normalized
// so the key matches the `#num` forms conveyor-state's `itemNumFromRef` / transcript scan recognize: a numeric run
// via `String(Number())` (drops leading zeros); a JIT `x…` slug LOWER-CASED (the scan's `#num` match is
// case-sensitive and generated slugs are lowercase, so an upper/mixed-case `--item` must fold to lowercase or it
// would key an entry no transcript ever matches). Returns the resolved port (or null) for the caller's log line.
function registerItemsToLane(repo, n, items) {
  const port = lanePagePort(repo, n);
  const entries = readPortRegistry(repo);
  for (const raw of items) {
    const key = /^\d+$/.test(raw) ? String(Number(raw)) : raw.toLowerCase();
    entries[key] = port === null ? { lane: n, repo: repo.name } : { port, lane: n, repo: repo.name };
  }
  writePortRegistry(repo, entries);
  return port;
}

// Lane indices on disk under a pool DIR, sorted by index (the primitive both the repo-scoped `existingLanes`
// and the #2667 cross-pool sweep share, so "what counts as a lane" is defined in exactly one place).
// #x5n4zn3 — a local directory listing: practically instant, but still bounded (a wedged network mount is the
// one realistic way this hangs, and it must not take the whole pool status/list with it).
const LS_TIMEOUT_MS = 15_000;
// #x5n4zn3 — a real `npm ci`/`install`, generous like the sibling build above: bounded so a stuck npm registry
// fails ONE lane's dep install, not the whole acquire/provision/refresh pass. Shared with every OUTER wrapper
// around an `acquire` (`resolveLaneAcquireTimeoutMs`), so the wrapper is never tighter than this.
const NPM_TIMEOUT_MS = NPM_INSTALL_TIMEOUT_MS;
function laneIndicesIn(poolDir) {
  if (!existsSync(poolDir)) return [];
  return execFileSync('ls', ['-1', poolDir], { encoding: 'utf8', timeout: LS_TIMEOUT_MS, killSignal: 'SIGKILL' })
    .split('\n')
    .map((d) => d.trim())
    .filter((d) => /^lane-\d+$/.test(d))
    .map((d) => Number(d.slice(5)))
    .sort((a, b) => a - b);
}

// Lanes currently on disk for a repo's pool, sorted by index.
function existingLanes(repo) {
  return laneIndicesIn(repo.poolDir);
}

// #2667 — pool NAMES under POOL_ROOT that actually hold lanes (have at least one `lane-N` child). Skips the
// one-off scratch clones that also live under POOL_ROOT (drain / heal / pipeline checkouts) and the
// constellation sibling clones (`frontierui` / `plateau-app` render siblings) — none of those have `lane-N`
// children, so they never match. This is the set the cross-pool release-by-session sweep walks.
function existingPools() {
  if (!existsSync(POOL_ROOT)) return [];
  return execFileSync('ls', ['-1', POOL_ROOT], { encoding: 'utf8', timeout: LS_TIMEOUT_MS, killSignal: 'SIGKILL' })
    .split('\n')
    .map((d) => d.trim())
    .filter(Boolean)
    .filter((name) => laneIndicesIn(join(POOL_ROOT, name)).length > 0)
    .sort();
}

// ── deps (node_modules) — not shared by --reference, so installed per lane on fresh-clone / lockfile change ──
const DEPS_MARKER = (dir) => join(dir, '.git', '.lane-pool-deps'); // inside .git ⇒ never tracked or git-cleaned
// Hashing, readiness and the install orchestration live in lib/lane-deps-installer.mjs (unit-tested there).
const depsReady = (dir) => laneDepsReady(dir, DEPS_MARKER(dir));
// #3461 — `npm ci`/`npm install` here is a DELIBERATE, NAMED EXCEPTION to the heavy-command admission queue
// (`scripts/readiness/heavy-admission.mjs`), not an oversight. #3456's own ruling is explicit that the cap
// applies at heavy-command-INVOCATION time, never at lane-ACQUIRE time — "a lane may always be acquired
// freely" — and `ensureDeps` runs INSIDE `acquire`/`provision`/`refresh` (see the three call sites below), so
// routing it through the semaphore would violate that guarantee directly: a lane trying to acquire could queue
// behind check:standards/test:unit runs in OTHER lanes, which is exactly the coupling #3456 ruled out. Passing
// `--no-install` at every dispatched-agent acquire call site and gating `npm ci` as its own explicit
// post-acquire step was the alternative #3461 considered and rejected — it would touch every acquire call
// site (including `delivery-agent-brief.md` and every skill/workflow that provisions a lane), for a command
// that is comparatively cheap and already deduped by `depsReady`'s lockfile-hash skip (most acquires do
// nothing here at all). This function stays ungated.
function ensureDeps(dir) {
  const storeDir = resolvePnpmStoreDir();
  // The runtime routes installer stdout to OUR stderr: acquire --json must remain pure JSON (tested in the lib).
  return ensureLaneDeps({
    dir, markerPath: DEPS_MARKER(dir), storeDir,
    log: message => log(`  ${message} in ${dir} …`),
    ...createLaneDepsRuntime({ dir, storeDir, installTimeoutMs: NPM_TIMEOUT_MS }),
  });
}

// ── lease (#2275) — an exclusive hold so a lane is never recycled or double-acquired while in use ─────
// The marker lives INSIDE `.git` (like DEPS_MARKER) so it is never tracked, never `git clean`-ed, and
// never seen by `git status --porcelain` (so it doesn't itself make a lane look dirty). A held lane is
// off-limits to `refresh`/`provision`'s `reset --hard` AND to another session's `acquire`, until `release`
// (or TTL-reclaim). See scripts/lib/lane-lease.mjs for the pure decision logic.
const LEASE_MARKER = (dir) => join(dir, '.git', LEASE_FILENAME);

// #4139 — the KEEP marker: `keep --lane=N` records an operator's "I looked at this finished-needs-review /
// unknown-work lane, leave it" call, scoped to a FINGERPRINT of the lane's content at that moment (never a
// bare flag) — see `we:scripts/lib/lane-whois-core.mjs#keepMarkerApplies`, the pure comparison this marker's
// shape is built to feed. Lives inside `.git` for the SAME reason `LEASE_MARKER` does (never tracked, never
// `git clean`-ed, invisible to `git status --porcelain`). A fresh `acquire`/`reclaim` reset doesn't proactively
// delete this file — it doesn't need to: the reset changes the lane's HEAD/dirty/ahead state, which makes the
// OLD marker's fingerprint stop matching on the very next `lane-whois.mjs` read, so a stale marker is simply
// inert rather than requiring active cleanup (mirrors this file's existing "conservative, self-invalidating"
// convention for preservation proofs elsewhere in this module).
const KEEP_FILENAME = '.lane-keep';
const KEEP_MARKER = (dir) => join(dir, '.git', KEEP_FILENAME);

/** #4139 — the lane's CURRENT fingerprint: HEAD sha + sorted dirty paths + sorted ahead-commit shas. The SAME
 *  three axes {@link keepMarkerApplies} compares, computed fresh every time (never cached) so a `keep` marker
 *  can never silently outlive the content it was recorded about. Reuses `gitStatusSummary`/`aheadCommits` from
 *  `lane-whois.mjs` — the ONE place those reads are implemented — never a second copy. */
function laneFingerprint(dir, branch) {
  const branchRef = `refs/remotes/origin/${branch}`;
  const { trackedModifiedPaths, untrackedPaths } = gitStatusSummary(dir);
  const dirtyPaths = [...trackedModifiedPaths, ...untrackedPaths].sort();
  const aheadShas = aheadCommits(dir, branchRef).map((c) => c.sha).sort();
  let headSha = null;
  try { headSha = readGit(['rev-parse', 'HEAD'], { cwd: dir, ...defaultGitTimeoutOpt(), ...readOnlyGitEnv(['rev-parse']) }).trim(); } catch { /* unborn/corrupt HEAD — null is a valid, never-matching fingerprint value */ }
  return { headSha, dirtyPaths, aheadShas };
}

/**
 * Write a lease marker so a concurrent reader can never observe a half-written file. Every call site used to go
 * straight through `writeFileSync(file, body[, {flag:'wx'}])`: `wx` (O_EXCL) already makes the file's EXISTENCE
 * atomic (two concurrent `wx` opens can't both create it), but it says nothing about the WRITE completing —
 * `writeFileSync` is open→write→close, and a process killed between the open and the write finishing leaves a
 * truncated/partial marker under the real name, which `readLease`'s `JSON.parse` then reads as unparsable —
 * exactly the shape `isLeaseStale`'s callers already treat as "no lease"/expired rather than "someone is mid-
 * write". Writing to a throwaway temp name FIRST and only then putting it under the real name makes the swap
 * itself atomic (`renameSync` on the same filesystem, or `linkSync` for the no-clobber `exclusive` case) — a
 * reader of `file` only ever sees the fully-written old content or the fully-written new content, never a
 * partial one.
 * @param {string} file - the lease marker path (`LEASE_MARKER(dir)`)
 * @param {string} body - the full JSON text to write
 * @param {{exclusive?: boolean}} [o] - `exclusive: true` mirrors `wx` (fails, never clobbers, if `file` already
 *   exists); default mirrors a plain overwrite.
 */
function writeLeaseAtomic(file, body, { exclusive = false } = {}) {
  return withLaneLeaseMutation(file, () => {
    const tmp = `${file}.tmp-${process.pid}-${randomBytes(4).toString('hex')}`;
    writeFileSync(tmp, body, { flag: 'wx' }); // the temp name is always fresh — no clobber risk here
    try {
      if (exclusive) {
        // `renameSync` would silently REPLACE an existing `file` — the opposite of `wx`'s no-clobber contract.
        // `linkSync` is POSIX's atomic no-clobber primitive: it fails EEXIST if `file` is already there, and two
        // concurrent linkers of two different temp names can never both succeed.
        linkSync(tmp, file);
      } else {
        renameSync(tmp, file); // atomic replace on the same filesystem
      }
    } finally {
      rmSync(tmp, { force: true }); // the temp name's job is done either way (linkSync leaves it as a spare copy)
    }
  });
}

function readLease(dir, onReadError = () => {}) {
  const file = LEASE_MARKER(dir);
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('lease marker must contain a JSON object');
    return parsed;
  } catch (error) {
    // Status must distinguish absent markers from unreadable evidence. Other callers retain
    // their existing lease semantics; the diagnostic is not a synthetic lease.
    if (error.code !== 'ENOENT') onReadError(error);
    return null; // a corrupt marker is treated as no live lease (isLeaseStale also fails-open)
  }
}
const ttlMinutesFromFlags = () =>
  flags['ttl-minutes'] !== undefined && Number.isFinite(Number(flags['ttl-minutes']))
    ? Number(flags['ttl-minutes'])
    : DEFAULT_LEASE_TTL_MINUTES;
const ttlMsFromFlags = () => ttlMinutesFromFlags() * 60_000;
// #x3jmao3 — the poll spacing for acquire's bounded full-pool retry (see cmdAcquire's
// auto-pick branch). Short enough that a several-second capacity flicker resolves within one or two polls;
// long enough not to hammer the filesystem on a genuinely-exhausted pool for the whole wait window.
const ACQUIRE_POLL_MS = 1000;
const ACQUIRE_DEFAULT_WAIT_MS = 8000;
// Only nonnegative safe whole milliseconds are accepted; invalid settings use 8000ms.
// Valid settings above one minute clamp to 60000ms.
const acquireDefaultWaitRaw = process.env.LANE_POOL_ACQUIRE_DEFAULT_WAIT_MS;
const acquireDefaultWaitMs = /^\d+$/.test(acquireDefaultWaitRaw ?? '')
  && Number.isSafeInteger(Number(acquireDefaultWaitRaw))
  ? Math.min(60_000, Number(acquireDefaultWaitRaw))
  : ACQUIRE_DEFAULT_WAIT_MS;
// Invalid (set but not a whole-ms number) falls back loudly: cmdAcquire warns once when it uses the default.
const acquireDefaultWaitInvalid = acquireDefaultWaitRaw !== undefined
  && !(/^\d+$/.test(acquireDefaultWaitRaw) && Number.isSafeInteger(Number(acquireDefaultWaitRaw)));
// A lane holds a LIVE lease when a marker exists and hasn't outlived its TTL (owner presumed alive).
function liveLease(dir, nowMs, ttlMs) {
  const lease = readLease(dir);
  return lease && !isLeaseStale(lease, nowMs, ttlMs) ? lease : null;
}
// #2997 — every OTHER lane's LIVE lease the caller could be confused with. The input to `isContestedLease`,
// i.e. "is a sibling agent of this lease's session holding a lane right now?". Best-effort: any read failure
// just yields a shorter list, which can only make a lease read as UNcontested (today's behaviour) — never a
// spurious refusal.
// #2997 r2 (review F3) — the scan is CROSS-POOL, not this pool only. A session's sibling agents routinely hold
// lanes in different pools (a cross-locus couple leases one lane in the web-everything pool and one in the
// plateau-app pool), and a same-pool-only scan read those as uncontested — the ambient id is exactly as
// ambiguous there, so the refusal must arm there too. The cost is a readdir per pool, paid only on release.
function liveLeasesInPoolExcept(repo, lane, nowMs, ttlMs) {
  const here = laneDir(repo, lane);
  const out = [];
  for (const name of existingPools()) {
    const poolDir = join(POOL_ROOT, name);
    for (const n of laneIndicesIn(poolDir)) {
      const dir = join(poolDir, `lane-${n}`);
      if (dir === here) continue; // never the subject lane itself
      const lease = liveLease(dir, nowMs, ttlMs);
      if (lease) out.push(lease);
    }
  }
  return out;
}
// Session identity must be STABLE across a consumer's separate `acquire` then `release` invocations, yet
// DISTINCT between concurrent sessions on one host (the whole point — session B must not release session A's
// lane). A per-process pid is unstable (each CLI call is a new pid); a bare hostname collides across
// sessions. So: an explicit `--session` (what every flow should pass) wins; else `LANE_SESSION` env; else
// the parent shell's pid (`ppid` — the same shell drives a flow's acquire+release, and differs per session).
const defaultSession = () => flags.session || process.env.LANE_SESSION || `${hostname()}:${process.ppid}`;

// #2997 — mint the PER-HOLDER slug stamped into every lease's `holder` field. This is the ownership signal that
// `ownerSession` structurally cannot be: two sibling agents of one session inherit the SAME
// `CLAUDE_CODE_SESSION_ID` verbatim (#2413's ratified statute), so ANY ambient env/process property reads
// identically for both — which is exactly how a 2026-08-14 `release --lane=5` dropped a concurrent holder's
// lease. A random component is what makes the slug un-shareable by accident; it is handed to the acquirer (and
// only the acquirer) on stdout, so re-asserting it is proof of holding, not of belonging to the session.
// Shaped `<purpose>-<lane>-<rand>` so a human/agent reading a deny message can tell whose it is, and restricted
// to `assertedLaneSlug`'s charset so it survives an inline `LANE_SESSION=<slug>` assertion unchanged.
function mintHolderSlug(dir, purpose) {
  const tag = String(purpose || 'lane').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32) || 'lane';
  return `${tag}-${basename(dir)}-${randomBytes(4).toString('hex')}`;
}

// ── core ops ──────────────────────────────────────────────────────────────────────────────────────
function cloneLane(repo, n) {
  const dest = laneDir(repo, n);
  // #2667 — `--pool=<name>` makes a null origin non-fatal at resolve (for read/release ops), so a CLONE path
  // must fail CLEANLY here rather than passing null to `git clone` (a raw TypeError). --pool selects an EXISTING
  // pool for read/release; to clone/acquire a new lane, pass --repo or --origin so an origin URL is derivable.
  if (!repo.originUrl) {
    fail(`could not determine an origin URL for pool "${repo.name}" — --pool selects an existing pool for read/release only; to clone/acquire a lane pass --repo=<checkout> or --origin=<url>`);
  }
  // LANE-PROVISION-HEAL — one up-front check of an IMPLICIT reference repo (once per call): if its object store is not
  // connected (a pruned store), new lanes are cloned without it instead of inheriting the breakage.
  const referenceUnusable = !repo.launchLane && implicitReferenceUnusable(repo);
  const ref = repo.launchLane || referenceUnusable ? [] : cloneReferenceArgs(repo.referencePath);
  // The clone is built in a private staging dir this call alone created, then renamed into place: the rename is the
  // atomic claim of `dest` (it fails if another provisioner got there first), and only the staging dir is ever deleted.
  const cloneInto = (args) => {
    mkdirSync(repo.poolDir, { recursive: true });
    const stage = mkdtempSync(join(repo.poolDir, '.clone-'));
    try {
      gitQuiet(['clone', '--quiet', '-c', 'gc.auto=0', ...args, '--', repo.originUrl, stage]);
      renameSync(stage, dest);
    } catch (e) { rmSync(stage, { recursive: true, force: true }); throw e; }
  };
  if (ref.length) {
    log(`  clone lane-${n} ← ${repo.originUrl} (--reference ${repo.referencePath}) …`);
    cloneInto(ref); // no retry after a failure: the up-front check above is the only decision point
  } else if (referenceUnusable) {
    log(`  clone lane-${n} ← ${repo.originUrl} (no reference: ${repo.referencePath} failed its connectivity check) …`);
    cloneInto([]);
  } else {
    // `git clone --reference` is fatal for a shallow primary, but borrowing its objects through alternates is not:
    // init, point alternates at the primary's store, then fetch (transfers only what the primary lacks).
    log(`  clone lane-${n} ← ${repo.originUrl} (${repo.launchLane
      ? 'reference is a lane; no object sharing'
      : `alternates → ${repo.referencePath}, primary is shallow`}) …`);
    // Build in a private staging dir this call alone created, checkout included, and rename into place last: a failed
    // fetch or checkout removes only the staging dir, so `dest` never appears with an unborn HEAD.
    mkdirSync(repo.poolDir, { recursive: true });
    const stage = mkdtempSync(join(repo.poolDir, '.clone-'));
    try {
      gitQuiet(['init', '--quiet'], stage);
      // Expand Git's insteadOf rules before classifying paths. --get-url performs no transport;
      // the fresh repository keeps caller-lane config out of this read. Any resulting local
      // path still belongs to the invoking cwd, including when the build happens in staging.
      const effectiveOrigin = git(['ls-remote', '--get-url', '--', repo.originUrl], stage);
      // Keep non-relative aliases literal so fetch applies insteadOf once, as clone does.
      const cloneOrigin = /^[^/]*:/.test(effectiveOrigin) || isAbsolute(effectiveOrigin)
        ? repo.originUrl : resolve(effectiveOrigin);
      gitQuiet(['remote', 'add', 'origin', cloneOrigin], stage);
      ensureAlternatesFor(repo, n, stage);
      gitQuiet(['fetch', '--quiet', '--no-tags', 'origin', '+refs/heads/*:refs/remotes/origin/*'], stage);
      tryGit(['symbolic-ref', 'refs/remotes/origin/HEAD', `refs/remotes/origin/${repo.branch}`], stage); // local only: no network outside git-bounded
      gitQuiet(['config', '--local', 'gc.auto', '0'], stage);
      ensureLaneDietConfig(stage);
      git(['checkout', '--quiet', '-B', repo.branch, `refs/remotes/origin/${repo.branch}`], stage); // must succeed before `dest` exists; `git`, not `gitQuiet`, for the hooksPath=/dev/null pin
      renameSync(stage, dest);
    } catch (e) { rmSync(stage, { recursive: true, force: true }); throw e; }
  }
  if (!referenceUnusable) ensureAlternatesFor(repo, n);
  gitQuiet(['config', '--local', 'gc.auto', '0'], dest);
  // lane-git-diet — `git clone` ignores a negative refspec on its initial fetch, so the fresh clone still carries
  // `origin/ops/*`. Apply the diet config and drop those tracking refs now (readers fetch them by name on demand).
  ensureLaneDietConfig(dest);
  for (const ref of (tryGit(['for-each-ref', '--format=%(refname)', 'refs/remotes/origin/ops/'], dest) || '').split('\n').filter(Boolean)) {
    tryGit(['update-ref', '--no-deref', '-d', ref], dest);
  }
  // Pin a stable local default branch so refresh's hard-reset target is unambiguous.
  tryGit(['checkout', '--quiet', '-B', repo.branch, `refs/remotes/origin/${repo.branch}`], dest);
}

// xj1vryw — SELF-HEALING FETCH. A lane whose clone is corrupt (a ref pointing at an object the shared --reference
// store no longer has, e.g. `refs/heads/pr-1686`; a commit-graph naming an absent object; a broken index) used to
// fail `fetch origin --prune` and with it every acquire/refresh of that lane (live 2026-10-08: lane-2 + lane-3
// blocked the #4368/#4370 ci-heals). Now: (1) a corruption-shaped failure heals what cannot lose work (stale
// commit-graph, dangling refs, a leftover refs/pull/* refspec) and retries; (2) if the clone is STILL unhealthy
// and `allowReclone` (the caller HOLDS this lane's lease, or it has none), the clone is QUARANTINED (moved aside,
// never deleted) and re-provisioned, carrying the lease across. A network/auth failure matches neither signature
// nor fails the probe, so it still throws unchanged and never costs a good lane its clone.
function msgOf(e) { return `${e && e.message ? e.message : e}\n${e && e.stderr ? e.stderr : ''}`; }
// xsxu243 — heal the shared reference store's commit-graph if `err` names one. Returns true when it regenerated.
function healSharedStoreFor(repo, err) {
  if (repo.launchLane) return false; // Healing would rewrite the launching lane's own commit-graph.
  if (!looksLikeCommitGraphError(msgOf(err))) return false;
  try {
    return healSharedCommitGraph(repo.referencePath, { lockDir: join(repo.poolDir, '.shared-commit-graph.lock'), log }).healed;
  } catch (e) {
    log(`  ⚠ shared commit-graph heal failed: ${msgOf(e).trim().split('\n')[0]}`);
    return false;
  }
}
/** LANE-PROVISION-HEAL — the ONE decision about a shared reference store. For an IMPLICIT reference only (an explicit
 *  --reference is never second-guessed), run `git fsck --connectivity-only` on the reference repo once per call. Pass:
 *  clone with the reference as before. Anything else (non-zero exit, timeout): new lanes are cloned without it. Existing
 *  lanes and their alternates are never touched, and nothing is retried after a failure. */
function implicitReferenceUnusable(repo) {
  if (flags.reference || !repo.referencePath) return false;
  if (repo.referenceConnected === undefined) {
    try {
      // The shared child-timeout ceiling applies (no private timeout here). Both streams are captured: git's own fixed
      // fsck diagnostics are the evidence.
      execFileSync('git', ['fsck', '--connectivity-only', '--no-dangling', '--no-progress'], {
        cwd: repo.referencePath, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: LANE_GIT_ENV,
        ...defaultGitTimeoutOpt(), maxBuffer: 16 * 1024 * 1024,
      });
      repo.referenceConnected = true;
    } catch (e) {
      // Proof = fsck COMPLETED with a non-zero exit AND printed one of git's own connectivity diagnostics at the start
      // of a line (`missing …`, `broken link …`, `dangling …`; anchored, case-sensitive). A timeout, a signal, a spawn
      // error, a permission/I-O error or any other output is "inconclusive": keep the reference and let the real clone
      // decide, exactly as before this check existed.
      const output = `${e?.stdout ?? ''}\n${e?.stderr ?? ''}`;
      const completedNonZero = typeof e?.status === 'number' && e.status !== 0 && !e.signal;
      const proven = completedNonZero && /^(missing|broken link|dangling)/m.test(output);
      repo.referenceConnected = !proven;
      const first = output.trim().split('\n')[0].slice(0, 160) || String(e?.message ?? e).split('\n')[0].slice(0, 160);
      log(proven
        ? `  ⚠ reference repo ${repo.referencePath} failed 'git fsck --connectivity-only' (${first}) — new lanes are cloned without it`
        : `  ⚠ reference repo ${repo.referencePath}: 'git fsck --connectivity-only' was inconclusive (${first}) — keeping the reference`);
    }
  }
  return !repo.referenceConnected;
}
// A lane without alternates re-downloads the whole repository on every fetch. Add them (never remove anything) before
// any lane fetch; best effort, a failure here never blocks the fetch itself.
function ensureAlternatesFor(repo, n, dir = laneDir(repo, n)) {
  // A reference already judged unusable in this call (implicitReferenceUnusable) is never re-attached afterwards.
  if (repo.referenceConnected === false) return { status: 'skipped', reason: 'reference failed its connectivity check' };
  if (!repo.alternatesReferencePath) return { status: 'skipped', reason: 'no ownership-validated reference' }; // an explicit/inherited origin never validated the reference
  try {
    const result = ensureLaneAlternates({
      laneDir: dir, referencePath: repo.alternatesReferencePath, laneOrigin: tryGit(['remote', 'get-url', 'origin'], dir), referenceOrigin: repo.originUrl,
    });
    if (result.status === 'added') log(`  lane-${n}: repaired missing alternates → ${repo.referencePath}`);
    else if (result.status === 'skipped') log(`  ⚠ lane-${n}: alternates not set (${result.reason})`);
    return result;
  } catch (e) {
    log(`  ⚠ lane-${n}: alternates repair failed (${String(e && e.message ? e.message : e).split('\n')[0]})`);
    return { status: 'skipped', reason: 'error' };
  }
}
function fetchOriginHealing(repo, n, { allowReclone = false, unheld = false, dietConfig } = {}) {
  const dir = laneDir(repo, n);
  // Only a caller that holds the lane's lease (or finds none) may touch it; a refresh of someone else's live lane may not.
  if (allowReclone) ensureAlternatesFor(repo, n);
  try {
    return fetchOriginPruneWithRetry(dir, dietConfig);
  } catch (e) {
    // xsxu243 — a commit-graph error may live in the SHARED reference store (read through objects/info/alternates), where
    // no per-lane repair can reach it: regenerate that derived cache once (locked, logged), then retry before any lane-level heal.
    if (healSharedStoreFor(repo, e)) {
      try { return fetchOriginPruneWithRetry(dir); } catch (eShared) { e = eShared; }
    }
    refuseForeignGitDir(dir); // asked before any repair: the repair runs its own git
    const probe = diagnoseLane(dir);
    if (!looksLikeCorruption(msgOf(e)) && probe.ok) throw e;
    log(`  ⚠ lane-${n}: fetch failed on a corrupt-looking clone (${msgOf(e).trim().split('\n').filter(Boolean).slice(-1)[0]}) — healing refs/commit-graph and retrying`);
    healLaneRefs(dir, { log });
    try {
      return fetchOriginPruneWithRetry(dir);
    } catch (e2) {
      const after = diagnoseLane(dir);
      if (!allowReclone || (after.ok && !looksLikeCorruption(msgOf(e2)))) throw e2;
      recloneLane(repo, n, after.problems.join('; ') || msgOf(e2).trim().split('\n')[0], { unheld });
      return fetchOriginPruneWithRetry(dir);
    }
  }
}

// xj1vryw — quarantine + re-provision lane-N in place, carrying its lease marker across. Only callers that hold
// the lane's lease (or know it has none) may use this; the old clone is MOVED to `<poolDir>/.quarantine/`, never deleted.
// `unheld` is for a caller that holds no lease on the lane: it looks once more before the move.
function recloneLane(repo, n, reason, { unheld = false } = {}) {
  const dir = laneDir(repo, n);
  const leaseText = () => {
    try { return readFileSync(LEASE_MARKER(dir), 'utf8'); }
    catch (error) { if (error.code !== 'ENOENT') throw error; return null; }
  };
  // What the lease file said before the clone: a caller without the lease moves nothing once it says anything else.
  const before = unheld ? leaseText() : null;
  // Build beside the pool first. A failed or killed network clone holds no mutation lock and
  // leaves the old lane and lease intact. Only the local marker carry and swap need exclusion.
  const staging = mkdtempSync(join(repo.poolDir, '.reclone-'));
  try {
    cloneLane({ ...repo, poolDir: staging }, n);
    withLaneLeaseMutation(LEASE_MARKER(dir), () => {
      const lease = leaseText();
      if (unheld) {
        // Right before the swap, under the lock lease writes use: the lease and the hold are both asked again.
        const stop = (why) => Object.assign(new Error(why), { keptDuringClone: true });
        if (lease !== before || !leaseAllowsRefresh(dir)) throw stop('taken during the clone');
        if (laneHoldRefuses(dir, 'reset')) throw stop('held during the clone');
      }
      if (lease) writeFileSync(LEASE_MARKER(laneDir({ ...repo, poolDir: staging }, n)), lease);
      quarantineLane(dir, join(repo.poolDir, '.quarantine'), { log, reason });
      renameSync(laneDir({ ...repo, poolDir: staging }, n), dir);
    });
  } finally { rmSync(staging, { recursive: true, force: true }); }
  journalLaneEvent(dir, { action: 'quarantine-reclone', before: null, headAfter: laneHead(dir), reason: `corrupt clone quarantined + re-provisioned: ${reason}`, loud: true });
}

// Dirty-or-ahead guard (#2267 — data-loss guard): a lane's ONLY durable state is what has already been
// PUSHED to origin (i.e. landed via pr-land); anything else (uncommitted edits, or commits made locally
// but not yet pushed to its `lane/*` ref) lives nowhere else and is destroyed by `reset --hard` + `clean
// -fd`. Compute this AFTER the fetch (so "ahead" reflects the latest origin/<branch>) but BEFORE any
// destructive git call.
function laneDirtyOrAhead(dir, branch) {
  const probeErrors = [];
  const probe = (args) => {
    const { output, error } = retryGitProbe(args, dir, git);
    if (output === null) probeErrors.push({ probe: `git ${args.join(' ')}`, error });
    return output;
  };
  // The reads that decide on a reset or a removal ask for new files themselves, whatever the lane's settings say.
  const porcelain = probe(['status', '--porcelain', '--untracked-files=normal']);
  const uncommitted = porcelain ? porcelain.split('\n').filter(Boolean).length : 0;
  const dirtyPaths = porcelain ? porcelainPaths(porcelain) : [];
  const aheadRaw = probe(['rev-list', '--count', `refs/remotes/origin/${branch}..HEAD`]);
  const ahead = aheadRaw !== null && /^\d+$/.test(aheadRaw) && Number.isSafeInteger(Number(aheadRaw)) ? Number(aheadRaw) : null;
  // #2452 review — this predicate reports the FACT only ("how many commits ahead of the local origin ref").
  // The Gap-1 relaxation used to live here, which silently changed reset/skip semantics for every caller
  // (`refreshLane`'s hard-reset decision, `status`, the board) even though it is justified only for acquire's
  // auto-pick. Policy now lives at that one call site — see `aheadIsProvablyPushed`.
  // Unknown history is never evidence of zero ahead commits; retain probe diagnostics for refusal.
  return { dirty: uncommitted > 0, uncommitted, ahead, dirtyPaths, probeFailed: probeErrors.length > 0 || ahead === null, probeErrors };
}

/**
 * soak-main-red — the worktree paths a `git status --porcelain` listing names (both sides of a rename; an
 * untracked directory as the directory itself). `null` when any entry is C-quoted (a path with special
 * characters) — the caller then has no stat-able list and must not rest a cached verdict on one.
 */
function porcelainPaths(porcelain) {
  const out = [];
  for (const line of porcelain.split('\n')) {
    if (!line.trim()) continue;
    // Accept both intact "XY " status columns and legacy trimmed first records (" M a" became "M a").
    const m = /^[ MTADRCU?!]{1,2} (.+)$/.exec(line);
    if (!m) return null;
    const rest = m[1];
    if (rest.includes('"')) return null;
    for (const part of rest.split(' -> ')) out.push(part.replace(/\/$/, ''));
  }
  return out;
}

/**
 * #2452 (Gap 1, hardened in review) — is this lane's HEAD PROVABLY already on origin, so acquire's auto-pick
 * may treat an "ahead" lane as recyclable rather than firing the #2267 never-recycle-unpushed-work guard?
 *
 * The first cut answered this from LOCAL remote-tracking refs alone (`for-each-ref --contains=HEAD
 * refs/remotes`). That is unsound: a local `refs/remotes/origin/lane/*` ref is exactly as stale as the
 * `origin/<branch>` ref the check exists to distrust. A `lane/*` branch deleted on origin after landing (the
 * normal end of a lane's life) leaves its remote-tracking ref behind locally, so HEAD still "contains" into
 * it and the guard clears — handing a hard `reset --hard` to a lane whose commits exist NOWHERE on the
 * remote. The failure mode of a wrong answer here is destroyed work, so it must be checked against the live
 * remote, not a cache.
 *
 * `remoteShas` is the live `ls-remote` snapshot (taken ONCE per acquire pass, and only when some lane looks
 * ahead — so the no-per-lane-fetch cost profile is preserved in the common case). HEAD counts as pushed only
 * if it is a live remote tip or an ancestor of one. Fails CLOSED on any git fault: no proof ⇒ stay protected.
 *
 * #2920 — this used to be a per-remote-head `merge-base --is-ancestor` fan-out (one spawn per live remote
 * head, per ahead lane): on the real 38-lane pool with 29 remote heads that was 677 git spawns / ~30s for
 * one acquire pass. Containment is answerable in ONE spawn: `rev-list HEAD --not <shas...>` walks HEAD's
 * ancestry once, excluding everything reachable from ANY of the given shas — empty output means HEAD (and
 * everything under it) is already reachable from some remote head, i.e. exactly the OR-across-heads the old
 * loop computed. `--ignore-missing` tolerates a remoteShas entry whose object isn't present in this lane's
 * local object DB (e.g. a branch this lane never fetched) by dropping it from the exclusion set rather than
 * failing the whole spawn — the same fail-open-per-candidate behavior the old per-sha loop had (a missing
 * object just couldn't prove anything, but didn't stop OTHER candidates from proving it). Verified against
 * the live pool + synthetic cases (fully pushed / one unpushed commit / deleted remote ref / detached HEAD /
 * no remotes / empty repo / unresolvable sha mixed with a valid one) — zero verdict flips vs. the old loop.
 */
function aheadIsProvablyPushed(dir, remoteShas, branch, { strict = false } = {}) {
  if (!remoteShas || remoteShas.size === 0) return false;
  const headRaw = tryGit(['rev-parse', 'HEAD'], dir);
  if (!headRaw) return false;
  const head = headRaw.trim();
  if (remoteShas.has(head)) return true;
  const out = tryGit(['rev-list', '--ignore-missing', '--max-count=1', 'HEAD', '--not', ...remoteShas], dir);
  if (out !== null && out.trim() === '') return true;
  // #3383 — ancestry alone MISSES the squash/rebase-merge case, live-observed on the plateau-app pool: a
  // squash (or rebase) merge lands origin/<branch> on a brand-new commit carrying the SAME patch as the
  // lane's own commit(s), but built on top of whatever else landed first — never on top of the lane's commit
  // itself. No ancestry walk will ever find it (the lane's commit is simply not an ancestor of anything on
  // origin), yet a manual `git cherry origin/<branch> HEAD` shows `-` (patch already applied) for every one.
  return aheadIsPatchEquivalent(dir, head, remoteShas, branch, { strict });
}

/**
 * #3383-perf — live-caught the morning after #3383 landed: the FIRST cut of this fallback ran one full `git
 * cherry <head> HEAD` PER live remote head, per ahead lane (an OR-across-every-head fan-out, mirroring
 * #2920's already-fixed ancestry check). On the real web-everything pool (83 lanes, 160 remote heads) that
 * stalled a single `list --acquirable` pass for 20+ minutes — `git cherry` itself does a bidirectional
 * patch-id walk over the ENTIRE divergent history on both sides, so one call against an unrelated, long-lived
 * branch can be arbitrarily expensive, and #2920's own one-spawn ancestry trick doesn't apply here (there is
 * no single command that answers "patch-equivalent to ANY of these" the way `rev-list --not` answers ancestry
 * for containment). The fix daemon's WE tick calls this on every tick, so it hung too.
 *
 * Two-tier fix, cheapest and most common case first — total git-spawn count is now BOUNDED (does not scale
 * with remote-head count):
 *  1. PRIMARY — ONE bounded `git cherry origin/<branch> HEAD`, exactly the manual diagnosis this item's own
 *     postmortem used. Cost is proportional to that ONE branch's own divergence, never to how many OTHER
 *     branches exist — covers the overwhelmingly common case (a lane's work lands on its own integration
 *     branch) with the full ancestry-aware precision `git cherry` gives (catches a match buried several
 *     commits back, not just at the tip).
 *  2. FALLBACK, only if (1) finds no match — a single O(1)-git-spawn-PAIR batched patch-id comparison
 *     (`git diff-tree --stdin -p | git patch-id --stable`, once for "our" ahead commit(s), once for every
 *     OTHER remote head) instead of one `git cherry` per head. This is a narrower heuristic than `git cherry`
 *     (it compares each commit's OWN introduced diff against its immediate parent — it can miss a squash that
 *     COMBINES several of the lane's commits into one, or a match buried behind a merge commit on the other
 *     branch), in exchange for NEVER spawning more than a handful of git processes regardless of how many
 *     remote heads exist. Acceptable: a case this narrower heuristic misses (e.g. lane-11's PR #176 branch,
 *     if it doesn't hit) simply stays protected — fails closed, same as any other unproven candidate, never a
 *     false positive.
 */
function aheadIsPatchEquivalent(dir, head, remoteShas, branch, { strict = false } = {}) {
  const branchSha = branch ? tryGit(['rev-parse', '--verify', '--quiet', `refs/remotes/origin/${branch}`], dir) : null;
  // A stale integration ref cannot prove that a patch still exists on origin.
  if (branchSha && remoteShas.has(branchSha) && cherryAllPatchEquivalent(dir, branchSha, head)) return true;
  return otherRemoteHeadsPatchEquivalentBatched(dir, head, remoteShas, branch, { strict });
}

/** ONE `git cherry <upstream> <head>` call. `true` iff every commit `<head>` has that `<upstream>` lacks is
 *  patch-equivalent to something already in `<upstream>` (or there are none — already ancestor-contained).
 *  #4313 — the parse itself is the shared `./lib/git-patch-equivalence.mjs` primitive (also used by
 *  `lease-reaper.mjs`'s `defaultGitIsAncestor`); this file's own `tryGit` spawn (env/timeout hardening) and
 *  `null → false` fold stay local, unchanged. */
function cherryAllPatchEquivalent(dir, upstream, head) {
  const out = tryGit(['cherry', upstream, head], dir);
  if (out === null) return false; // unresolvable (e.g. `branch` not fetched here) — try the batched fallback
  return isCherryOutputAllPatchEquivalent(out);
}

/**
 * #3383-perf — the bounded fallback: compares the lane's OWN ahead-commit patch-id(s) against EVERY OTHER
 * live remote head's patch-id, computed in exactly TWO `diff-tree --stdin -p | patch-id --stable` pipelines
 * total (one for "ours", one for "theirs — all of them at once"), never one pipeline per head. `--stdin`
 * (rather than one positional arg per commit) is what makes this a single spawn regardless of list length.
 * Fails CLOSED throughout: any git-call failure, or an empty/unresolvable diff, just means no match found —
 * never a thrown error, never a false positive.
 * @param {string} dir
 * @param {string} head
 * @param {Set<string>} remoteShas
 * @param {string} [branch] - excluded from "other" heads (already tried, above, via the precise `git cherry`)
 * @returns {boolean}
 */
function otherRemoteHeadsPatchEquivalentBatched(dir, head, remoteShas, branch, { strict = false } = {}) {
  const branchSha = branch ? tryGit(['rev-parse', '--verify', '--quiet', `refs/remotes/origin/${branch}`], dir) : null;
  const others = [...remoteShas].filter((sha) => sha !== branchSha);
  if (others.length === 0) return false;
  // "Ours": every ahead commit (origin/<branch>..HEAD when resolvable — matches what `laneDirtyOrAhead` itself
  // already counts as "ahead" — else just HEAD alone, so this still degrades gracefully with no branch known).
  const aheadRange = branch ? tryGit(['rev-list', `refs/remotes/origin/${branch}..HEAD`], dir) : null;
  const ourShas = aheadRange ? aheadRange.split('\n').filter(Boolean) : [head];
  const ourPatchIds = batchPatchIds(dir, ourShas);
  if (ourPatchIds.size === 0) return false;
  // `batchPatchIds` maps commitSha → patchId — the match test is on the PATCH ID (the value), never the
  // commit sha (the key). Compare the VALUE sets, not `Map#has` against a key.
  const theirPatchIds = new Set(batchPatchIds(dir, others).values());
  // xbdixjc — 'every' (the lane-hold setting `aheadEquivalence`): each ahead commit that is on NO remote must
  // itself match. 'any' (the old rule) let one already-pushed PR commit vouch for a newer, unpushed fix commit
  // on top of it — exactly how acquire reset lane-5 over verified 4b254297 on 2026-10-08.
  if (!strict && resolveLaneHoldSettings({ env: process.env }).aheadEquivalence === 'any') {
    for (const id of ourPatchIds.values()) if (theirPatchIds.has(id)) return true;
    return false;
  }
  const notOnRemote = tryGit(['rev-list', '--ignore-missing', 'HEAD', '--not', ...remoteShas], dir);
  if (notOnRemote === null) return false;
  const mustMatch = notOnRemote.split('\n').filter(Boolean);
  if (!mustMatch.length) return true;
  return mustMatch.every((sha) => ourPatchIds.has(sha) && theirPatchIds.has(ourPatchIds.get(sha)));
}

// A large-but-bounded buffer: this pipes a POTENTIALLY large batch of commit patches through in one call
// (never one call per commit), so the default 1MB execFileSync ceiling is too tight for a big pool.
const PATCH_ID_MAX_BUFFER = 32 * 1024 * 1024;

/** `shas` (newline-fed via `--stdin`, ONE spawn pair regardless of how many) → Map<commitSha, patchId>. Skips
 *  a merge commit's diff by default (bare `diff-tree`, no `-m`/`-c`) — exactly like `git cherry` itself, so a
 *  remote head that is a merge commit (e.g. a landed PR's own merge commit) contributes no id, never a
 *  spurious one. Returns an empty Map on any failure — never throws. */
function batchPatchIds(dir, shas) {
  if (!shas.length) return new Map();
  // `git`/`tryGit`'s own base options hardcode `stdio: ['ignore', 'pipe', 'pipe']` (no caller has ever needed
  // to WRITE to a spawned git's stdin before this) — passing `input` alone here would silently merge UNDER
  // that `stdio` key (the object-spread order in `git()` puts `stdio` before `...opts`, so `opts.input` never
  // overrides `stdio[0]`), and execFileSync then just as silently feeds the child NO stdin at all rather than
  // erroring — `diff-tree --stdin` with an empty stdin exits 0 with empty output, which every caller here
  // reads as "no match found" instead of "input was never delivered". Caught by this file's OWN new test
  // (the fallback case) failing even though a byte-for-byte manual repro of the same two commands proved the
  // patch-ids DO match — the bug was never the patch-id logic, only this option-merge order. `stdio: ['pipe',
  // 'pipe', 'pipe']` here is what actually lets `input` reach the child.
  const withInput = (input) => ({ input, maxBuffer: PATCH_ID_MAX_BUFFER, stdio: ['pipe', 'pipe', 'pipe'] });
  const diff = tryGit(['diff-tree', '--stdin', '-p'], dir, withInput(shas.join('\n') + '\n'));
  if (diff === null || diff.trim() === '') return new Map();
  const idsOut = tryGit(['patch-id', '--stable'], dir, withInput(diff));
  if (idsOut === null) return new Map();
  const map = new Map();
  for (const line of idsOut.split('\n').filter(Boolean)) {
    const [patchId, commit] = line.trim().split(/\s+/);
    if (patchId && commit) map.set(commit, patchId);
  }
  return map;
}

/**
 * #3383 — is this lane ACTUALLY dirty once known-safe agent-scratch litter (the shared
 * `we:scripts/lib/lane-litter.mjs` allowlist — `.pr-body.md`, `.converge-*`, …) is set aside? Re-reads
 * porcelain itself (`laneDirtyOrAhead` doesn't expose the raw text, and its OWN contract must stay the raw
 * fact for every other caller — `refreshLane`/`laneStatus`/the board — per the #2452 review this mirrors:
 * the relaxation lives at the acquire-time call sites that opt into it, never inside the shared primitive).
 * On any read failure, returns `rawDirty` UNCHANGED — an inconclusive read must never be reported as clean.
 * @param {string} dir
 * @param {boolean} rawDirty
 * @param {{ownWorktrees?: boolean}} [opts] - true: the lane's own linked worktrees do not count ({@link onlyOwnWorktrees}).
 * @returns {boolean}
 */
function litterAdjustedDirty(dir, rawDirty, { ownWorktrees = false } = {}) {
  if (!rawDirty) return false;
  const porcelain = tryGit(['status', '--porcelain', '--untracked-files=normal'], dir);
  if (porcelain === null) return rawDirty;
  const { leaveDirty } = planLitterCleanup(porcelain);
  return leaveDirty.length > 0 && !(ownWorktrees && onlyOwnWorktrees(dir, porcelain));
}

/** Is everything that a status lists, scratch aside, a linked worktree of the lane's own? Git lists such a folder as
 *  untracked. Only `remove` asks: it judges each of those worktrees itself ({@link worktreeHoldsWork}). */
function onlyOwnWorktrees(dir, porcelain) {
  const dirty = (path) => planLitterCleanup(`?? ${path}`).leaveDirty.length > 0;
  const lines = porcelain.split('\n').filter(Boolean);
  // A changed file, or a name that git quotes, is never such a folder.
  if (lines.some((line) => !line.startsWith('?? ') || line.startsWith('?? "'))) return false;
  const folders = lines.map((line) => line.slice(3)).filter(dirty);
  if (!folders.length || folders.some((folder) => !folder.endsWith('/'))) return false;
  const listed = tryGit(['status', '--porcelain', '-z', '--untracked-files=all', '--', ...folders.map((folder) => `:(literal)${folder}`)], dir);
  if (!listed) return false;
  try {
    const root = realpathSync(dir);
    return listed.split('\0').filter(Boolean).every((entry) => {
      if (!entry.startsWith('?? ')) return false;
      const path = entry.slice(3);
      return !dirty(path) || (path.endsWith('/') && leadsToOwnRecord(root, join(root, path)));
    });
  } catch { return false; }
}

/**
 * #3383 — the EFFECTIVE dirty/ahead verdict a picker should act on: `laneDirtyOrAhead`'s raw fact, adjusted by
 * the two acquire-time-only relaxations above (litter-only dirt counts as clean; a squash/rebase-merged or
 * ancestor-contained "ahead" commit counts as pushed). `getRemoteShas` is a caller-supplied lazy getter (NOT
 * called unless some candidate actually looks ahead) so a whole listing/auto-pick pass pays at most ONE
 * `ls-remote`, shared across every lane it considers — never one network call per lane.
 * @param {string} dir
 * @param {string} branch
 * @param {() => Set<string>} getRemoteShas
 * @returns {{dirty: boolean, uncommitted: number, ahead: number|null, aheadPushed?: boolean}}
 */
function effectiveDirtyOrAhead(dir, branch, getRemoteShas, { ownWorktrees = false } = {}) {
  const raw = laneDirtyOrAhead(dir, branch);
  // Eligibility consumes dirty/ahead; an unreadable probe must disqualify the lane too.
  const dirty = raw.probeFailed || litterAdjustedDirty(dir, raw.dirty, { ownWorktrees });
  let ahead = raw.ahead;
  let aheadPushed = false;
  if (ahead > 0) {
    const remoteShas = getRemoteShas();
    if (aheadIsProvablyPushed(dir, remoteShas, branch, { strict: true })) {
      ahead = 0;
      aheadPushed = true;
    }
  }
  return { ...raw, dirty, ahead, aheadPushed };
}

/**
 * #4025 — like `liveRemoteShas`, but tells an outright PROBE FAILURE (timeout / unreachable / any git error —
 * `tryGit` returned null) apart from a genuinely empty remote (no heads at all). The two read identically
 * through the plain `liveRemoteShas` wrapper below (both "no SHAs"), which is exactly what let a 2026-09-23
 * `list --acquirable` slowdown/timeout get silently misread as "nothing on this pool is provably pushed,
 * therefore nothing is acquirable, therefore GROW" — `cmdProvision`'s `--acquirable` branch cloned 31 new
 * lanes chasing a headroom that a live probe would never have needed. Any caller that must react differently
 * to "we don't know" than to "we checked and there is genuinely nothing" needs `ok`, not just `shas`.
 */
function liveRemoteShasProbe(repo, { tags = false } = {}) {
  if (!repo.originUrl) return { ok: false, shas: new Set() };
  let probeDir;
  try {
    // No lane config, including worktree config or includes, may affect a live proof. A literal
    // URL alone is insufficient: url.*.insteadOf can rewrite it to an executable remote helper.
    probeDir = mkdtempSync(join(tmpdir(), 'lane-remote-probe-'));
    const at = isolatedOrigin(repo.originUrl, probeDir, tryGit);
    if (!at) return { ok: false, shas: new Set() };
    const { remote, env } = at;
    const out = tryGit(['ls-remote', tags ? '--tags' : '--heads', '--', remote], probeDir, { timeout: 20_000, env });
    if (out === null) return { ok: false, shas: new Set() };
    const listed = out.split('\n').filter(Boolean).map((l) => l.split(/\s+/)).filter(([sha]) => sha);
    // The names travel with the shas: a removal asks whether origin still has a tracking ref's branch.
    const shas = new Set(listed.map(([sha]) => sha));
    shas.byName = new Map(listed.map(([sha, ref]) => [ref, sha]));
    return { ok: true, shas };
  } catch {
    return { ok: false, shas: new Set() };
  } finally {
    if (probeDir) rmSync(probeDir, { recursive: true, force: true });
  }
}

/** One isolated, bounded proof of an explicitly named integration branch, before acquire touches any lane. */
function liveRemoteBranchProbe(repo, branch) {
  if (!repo.originUrl) return { ok: false, exists: false };
  let probeDir;
  try {
    probeDir = mkdtempSync(join(tmpdir(), 'lane-remote-probe-'));
    const env = laneGitHardeningEnv({ ...scrubGitRepoEnv(process.env), GIT_OPTIONAL_LOCKS: '0', GIT_CEILING_DIRECTORIES: dirname(probeDir) }, { remoteProbe: true });
    // Match the growth probe: preserve a single rewrite and resolve local paths from the caller.
    const effectiveOrigin = tryGit(['ls-remote', '--get-url', '--', repo.originUrl], probeDir, { timeout: 20_000, env });
    if (!effectiveOrigin) return { ok: false, exists: false };
    const remote = /^[^/]*:/.test(effectiveOrigin) || isAbsolute(effectiveOrigin)
      ? repo.originUrl : resolve(effectiveOrigin);
    env.GIT_ALLOW_PROTOCOL = 'https:http:git:ssh';
    if (isAbsolute(effectiveOrigin) || !/^[^/]*:/.test(effectiveOrigin) || effectiveOrigin.startsWith('file://')) {
      env.GIT_ALLOW_PROTOCOL += ':file';
      const i = Number(env.GIT_CONFIG_COUNT);
      env[`GIT_CONFIG_KEY_${i}`] = 'protocol.file.allow';
      env[`GIT_CONFIG_VALUE_${i}`] = 'always';
      env.GIT_CONFIG_COUNT = String(i + 1);
    }
    const out = tryGit(['ls-remote', '--heads', '--', remote, `refs/heads/${branch}`], probeDir, { timeout: 20_000, env });
    if (out === null) return { ok: false, exists: false };
    const refs = new Set();
    for (const line of out.split('\n').filter(Boolean)) {
      const match = /^[a-fA-F0-9]{40}(?:[a-fA-F0-9]{24})?\t(refs\/heads\/[^\x00-\x20\x7f]+)$/.exec(line);
      if (!match || refs.has(match[1])) return { ok: false, exists: false };
      refs.add(match[1]);
    }
    // ls-remote patterns tail-match: another branch ending in this name is insufficient.
    return { ok: true, exists: refs.has(`refs/heads/${branch}`) };
  } catch {
    return { ok: false, exists: false };
  } finally {
    if (probeDir) rmSync(probeDir, { recursive: true, force: true });
  }
}

/** Live remote tip SHAs (one network call, `timeout` guarded like the adjacent `gh` call — #2920). Returns
 *  an EMPTY set on any failure/timeout, so callers fail closed. Thin wrapper over `liveRemoteShasProbe` —
 *  every caller that only ever needs "what's out there" (never "did the probe itself fail") keeps this. */
function liveRemoteShas(repo) {
  return liveRemoteShasProbe(repo).shas;
}

/** #2924 — the LOCAL equivalent of `liveRemoteShas`, network-free. Sound ONLY immediately after a fetch: an
 *  eligible direct tracking tip under the standard fetch mapping is as fresh as that fetch, unlike the
 *  stale-cache case `aheadIsProvablyPushed`'s own docblock warns against (a ref deleted on origin AFTER
 *  landing, whose local remote-tracking ref lingers). Used to re-verify containment right before the
 *  destructive reset, on data no older than the fetch that immediately precedes it — no second network call. */
function localRemoteShas(dir, fetchedSpecs) {
  // A destination's name alone cannot prove that fetch refreshed it: a custom mapping can
  // populate origin/saved from an excluded ops source. Only the standard lane mapping has
  // the freshness semantics below. Fail closed for other positives or negatives (including
  // restricted fetches), rather than treating their possibly stale destinations as proofs.
  // A successful acquire fetch may supply its immediately preceding, unchanged scrub snapshot.
  const fetchConfig = fetchedSpecs === undefined ? tryGit(['config', '--get-all', 'remote.origin.fetch'], dir) : null;
  if (fetchedSpecs === undefined && fetchConfig === null) return new Set();
  const fetchSpecs = fetchedSpecs ?? fetchConfig.split('\n');
  const standardFetch = '+refs/heads/*:refs/remotes/origin/*';
  if (!fetchSpecs.includes(standardFetch) || fetchSpecs.some((spec) =>
    spec !== standardFetch && spec !== '^refs/heads/ops/*')) return new Set();
  // lane-git-diet — `refs/remotes/origin/ops/*` is excluded from the default fetch (negative refspec), so an ops
  // tracking ref a reader fetched by name earlier is NOT refreshed by the fetch this relies on. Leave it out of the
  // "fresh after fetch" set: fewer proofs only ever makes a reset MORE conservative. Symbolic refs are not
  // independently refreshed either: an innocent-looking alias (including origin/HEAD or a multi-hop alias)
  // can resolve to an excluded ops ref or a ref outside origin. With the standard mapping verified,
  // only direct non-ops tracking refs are proofs.
  const out = tryGit(['for-each-ref', '--format=%(objectname) %(refname) %(symref)', 'refs/remotes/origin/'], dir);
  if (out === null) return new Set();
  const shas = new Set();
  for (const line of out.split('\n').filter(Boolean)) {
    const [sha, ref, symref] = line.split(' ');
    if (symref || ref.startsWith('refs/remotes/origin/ops/')) continue;
    shas.add(sha);
  }
  return shas;
}

// Returns { skipped: boolean, dirty, uncommitted, ahead } so callers can tell an actually-reset lane
// (safe to unmap its stale item mapping, #2139) from a skipped one (still serving its in-flight item).
function refreshLane(repo, n, { force = false } = {}) {
  const dir = laneDir(repo, n);
  // A lane that somebody holds is looked at first: its settings are not touched and nothing is fetched into it.
  // #2337(b) — a LIVE lease is an ownership hold (a process is presumed alive within TTL), distinct from the
  // dirty/ahead STALENESS guard below. `--force` exists to recycle stale residue, not to stomp an active
  // consumer, so the lease check runs REGARDLESS of `--force`: a leased lane is always skipped (loud), never
  // reset. The deliberate override is `release --force` (drop the lease), not this flag.
  const lease = liveLease(dir, Date.now(), ttlMsFromFlags());
  if (lease) {
    // #2350 — a RESERVED (permanent) lane is skipped forever; the un-reserve is `release --release-reserved`,
    // never `release --force` (which drops an ordinary hold but leaves a reserved one in place).
    const escape = isReservedLease(lease)
      ? `a PERMANENT reserved lane; --force never resets it (#2350); use \`release --lane=${n} --release-reserved\` to deliberately un-reserve`
      : `LIVE lease; --force does not override it (#2337); use \`release --lane=${n} --force\` first`;
    log(`  lane-${n}: SKIPPED (${describeLease(lease)}) — ${escape}`);
    return { skipped: true, leased: true, dirty: false, uncommitted: 0, ahead: 0 };
  }
  // A lease file that is not complete, or cannot be read, names nobody and still keeps the lane.
  if (!leaseAllowsRefresh(dir)) {
    log(`  lane-${n}: SKIPPED (its lease file is not complete or cannot be read) — inspect it first`);
    return { skipped: true, dirty: false, uncommitted: 0, ahead: 0 };
  }
  // Acquire scrubs before ITS fetch; refresh's fetch ran a lane-set credential helper / `core.gitProxy` (PR #5775 self-review).
  let cloneAgain = false;
  try {
    scrubClaimedLaneConfig(dir, 'before refresh fetch', { refuse: refuseLane, hidden: !force, origin: repo.originUrl });
  } catch (e) {
    // A lane that fetches from elsewhere is a failure of the run, told as one, like an origin that cannot be reached.
    if ((!e?.laneLocalRefusal && !e?.hostFailed) || e.otherOrigin) throw e;
    // A damaged lane that nobody holds and whose settings cannot be read is cloned again, and the old folder is
    // moved aside whole. Nothing is fetched in that folder. A lease file that cannot be read counts as in use, and
    // the hold rule is asked before anything moves.
    if (!e.settingsUnreadable || !leaseAllowsRefresh(dir)
      || diagnoseLane(dir).ok || laneHoldRefuses(dir, 'reset')
      // Asked again just before the move: one failed look can come from a busy host.
      || diagnoseLane(dir).ok) {
      log(`  lane-${n}: SKIPPED (${e.message})`);
      return { skipped: true, dirty: false, uncommitted: 0, ahead: 0 };
    }
    cloneAgain = true;
  }
  try {
    if (cloneAgain) recloneLane(repo, n, 'damaged, and its settings cannot be read', { unheld: true });
    // xj1vryw — self-healing fetch; may quarantine + re-clone a corrupt lane ONLY when no live lease holds it.
    fetchOriginHealing(repo, n, { allowReclone: leaseAllowsRefresh(dir), unheld: true });
  } catch (e) {
    if (!e?.keptDuringClone) throw e;
    log(`  lane-${n}: SKIPPED (${e.message})`);
    return { skipped: true, dirty: false, uncommitted: 0, ahead: 0 };
  }
  gitQuiet(['config', '--local', 'gc.auto', '0'], dir);
  // Asked again after the fetch: the lane may have been taken meanwhile.
  const taken = liveLease(dir, Date.now(), ttlMsFromFlags());
  if (taken) {
    log(`  lane-${n}: SKIPPED (${describeLease(taken)}) — taken during the fetch`);
    return { skipped: true, leased: true, dirty: false, uncommitted: 0, ahead: 0 };
  }
  // A lease file that is not complete, or cannot be read, names nobody and still keeps the lane.
  if (!leaseAllowsRefresh(dir)) {
    log(`  lane-${n}: SKIPPED (its lease file is not complete or cannot be read) — inspect it first`);
    return { skipped: true, dirty: false, uncommitted: 0, ahead: 0 };
  }
  // xbdixjc — not even `refresh --force` resets a lane the hold rule protects (its own setting is the escape).
  if (laneHoldRefuses(dir, 'reset')) return { skipped: true, held: true, dirty: false, uncommitted: 0, ahead: 0 };
  if (!force) {
    // #2267 — dirty/ahead is a property of the TREE (possibly abandoned residue from a dead session), which
    // `--force` exists to recycle. Skippable by `--force`, unlike the lease check above.
    const { dirty, uncommitted, ahead, probeFailed } = laneDirtyOrAhead(dir, repo.branch);
    if (probeFailed || dirty || ahead > 0) {
      log(`  lane-${n}: SKIPPED (dirty/ahead — ${uncommitted} uncommitted, ${ahead} ahead) — use --force to override`);
      return { skipped: true, dirty, uncommitted, ahead };
    }
    // A status does not say everything: an edit in a file marked to be skipped, and an operation stopped part way,
    // are looked for as trim and reclaim do.
    let apart;
    try { apart = contentNotOnDisk(dir).length > 0 || !!operationStopped(dir); }
    catch { apart = true; }
    if (apart) {
      log(`  lane-${n}: SKIPPED (it holds work its status does not list, or that cannot be told) — use --force to override`);
      return { skipped: true, dirty: true, uncommitted: 0, ahead };
    }
  }
  // #4370 — `refresh --force` is an operator's explicit override of the dirty/ahead guard, so it may destroy
  // known unpushed work, journalled LOUD when it does. Unknown snapshot evidence still refuses the reset.
  const before = laneStateSnapshot(dir, `origin/${repo.branch}`);
  const verdict = destructiveActionVerdict({ unpushed: before.unpushed, override: force });
  if (!verdict.allowed) {
    log(`  lane-${n}: SKIPPED (${verdict.reason}) — inspect the lane before retrying`);
    return { skipped: true };
  }
  const fetched = broughtByFetch(dir, repo.branch);
  if (!fetched) {
    log(`  lane-${n}: SKIPPED (${notBrought(repo.branch)})`);
    return { skipped: true };
  }
  // The lane's settings are read again right before the reset: the fetch above takes long enough for them to change.
  try {
    scrubClaimedLaneConfig(dir, 'before refresh reset', { refuse: refuseLane, hidden: !force });
  } catch (e) {
    if (!e?.laneLocalRefusal) throw e;
    log(`  lane-${n}: SKIPPED (${e.message})`);
    return { skipped: true, dirty: false, uncommitted: 0, ahead: 0 };
  }
  git(['reset', '--hard', fetched, '--quiet'], dir);
  git(['clean', '-fd', '--quiet'], dir); // remove untracked, KEEP ignored (node_modules) — no -x
  journalLaneEvent(dir, {
    action: 'refresh-reset', before, headAfter: laneHead(dir),
    reason: force ? `refresh --force (${verdict.reason})` : 'refresh — clean lane fast-forwarded', loud: verdict.loud || undefined,
  });
  cleanIgnoredBuildOutput(dir);
  return { skipped: false, dirty: false, uncommitted: 0, ahead: 0 };
}

/**
 * #4345 — `{ leasedOnly: true }` (from `status --leased-only`) skips every git call for a lane with no LIVE
 * lease: the lease marker itself (a plain fs read, `readLease`) already answers "is anything here worth a git
 * probe" for a reader that only ever consumes leased rows (conveyor-state.mjs / scope-lease-collect.mjs both
 * filter `leased === true` before touching any other field — #4345's own evidence). A LEASED lane still gets the
 * exact same 4 git calls (rev-parse ×2, `status --porcelain`, rev-list) and the exact same row shape as full
 * `status` — this is a skip, never a different answer, for the ONE row a caller actually needs. `deps` stays
 * cheap either way (fs-only, no git) so it is always computed.
 * @param {*} repo
 * @param {number} n
 * @param {{leasedOnly?: boolean}} [opts]
 */
// History quarantine is metadata only: never move/delete the clone, and never gate release/reap on it.
export const HOST_WIDE_GIT_FAILURE_PATTERNS = Object.freeze([
  /\b(?:exit|status|code)(?:\s+(?:status|code))?[\s:=]+69\b/i,
  /agreed to the Xcode license/i, /xcodebuild\s+-license/i, /xcode-select/i, /Xcode license/i,
  /Library not loaded/i, /\bdyld\b/i, /No space left on device/i, /Too many open files/i,
  /cannot fork/i, /Resource temporarily unavailable/i,
]);
export const isHostWideGitFailure = (text) => HOST_WIDE_GIT_FAILURE_PATTERNS.some(pattern => pattern.test(String(text)));

// LANE-PROVISION-HEAL — an acquire refusal that is about ONE lane's own content (an old stash / unpushed work it must
// not wipe, or a broken shared object store) says nothing about the rest of the pool. It is recorded per lane (with its
// cause) so the free list / scan stops offering that lane for a while, and it never disables pool growth or auto-recovery.
const ACQUIRE_REFUSAL_TTL_MS_DEFAULT = 30 * 60_000;
const acquireRefusalTtlMs = () => {
  const v = Number(process.env.LANE_POOL_ACQUIRE_REFUSAL_TTL_MS);
  return Number.isFinite(v) && v >= 0 && process.env.LANE_POOL_ACQUIRE_REFUSAL_TTL_MS !== undefined ? v : ACQUIRE_REFUSAL_TTL_MS_DEFAULT;
};
const acquireRefusalPath = (repo, n) => join(repo.poolDir, `.acquire-refused-lane-${n}.json`);
/** True only for a refusal raised by a check that PROVED a fault of this one lane: a structured flag set at the
 *  refusing check (proven unpushed commits; a failed fsck of the lane's borrowed object store). Message text is never
 *  consulted: anything unclassified stays a pool-wide provisioning failure, exactly as before. */
export function isLaneLocalRefusal(e) {
  return Boolean(e) && e.laneLocalRefusal === true;
}
function recordAcquireRefusal(repo, n, cause, nowMs = Date.now()) {
  try {
    // A flat file directly in poolDir (no subdirectory to swap). Exclusive create of a private temp file ('wx' never
    // follows or reuses an existing path), then rename into place: rename replaces a symlink at the destination
    // instead of following it.
    const tmp = join(repo.poolDir, `.acquire-refused-lane-${n}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`);
    const fd = openSync(tmp, 'wx', 0o600);
    try { writeFileSync(fd, JSON.stringify({ lane: n, cause, at: new Date(nowMs).toISOString(), atMs: nowMs }) + '\n'); }
    finally { closeSync(fd); }
    renameSync(tmp, acquireRefusalPath(repo, n));
  } catch { /* advisory memo: never fail an acquire over it */ }
}
function activeAcquireRefusal(repo, n, nowMs = Date.now()) {
  try {
    const record = JSON.parse(readFileSync(acquireRefusalPath(repo, n), 'utf8'));
    if (typeof record.atMs === 'number' && nowMs - record.atMs < acquireRefusalTtlMs()) return record;
  } catch { /* no record */ }
  return null;
}

const historyQuarantinePath = (repo, n) => join(repo.poolDir, '.quarantine-state', `lane-${n}.json`);
function historyQuarantine(repo, n) {
  const file = historyQuarantinePath(repo, n);
  try {
    const record = JSON.parse(readFileSync(file, 'utf8'));
    if (typeof record.reason !== 'string' || !record.reason) throw new Error('missing reason');
    if (isHostWideGitFailure(Object.hasOwn(record, 'lastError') ? record.firstError : `${record.reason} ${record.firstError ?? ''}`)
        && (!Object.hasOwn(record, 'lastError') || isHostWideGitFailure(record.lastError))) {
      try {
        const dir = laneDir(repo, n);
        const lines = readFileSync(file.replace(/\.json$/, '.evidence.jsonl'), 'utf8').split('\n');
        let evidenceCount = 0;
        for (const line of lines) {
          let evidence;
          try { evidence = JSON.parse(line); } catch { continue; }
          if (!evidence || !Object.hasOwn(evidence, 'sha') || !Object.hasOwn(evidence, 'refs')) {
            throw new Error('incomplete quarantine evidence');
          }
          evidenceCount++;
          const requireCommit = (sha) => {
            if (typeof sha !== 'string' || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(sha)) {
              throw new Error('invalid quarantine evidence sha');
            }
            git(['cat-file', '-e', `${sha}^{commit}`], dir);
          };
          if (evidence.sha) requireCommit(evidence.sha);
          else if (evidence.sha !== null && evidence.sha !== '') throw new Error('invalid quarantine evidence sha');
          if (evidence.refs !== null && typeof evidence.refs !== 'string') throw new Error('invalid quarantine evidence refs');
          for (const ref of (evidence.refs ?? '').split('\n').filter(Boolean)) {
            const match = /^(\S+) (refs\/\S+)$/.exec(ref);
            if (!match) throw new Error('invalid quarantine evidence ref');
            requireCommit(match[1]);
            git(['rev-parse', '--verify', `${match[2]}^{commit}`], dir);
          }
        }
        if (!evidenceCount) throw new Error('missing quarantine evidence');
        git(['--version'], dir);
        probeLaneHistory(dir);
        unlinkSync(file);
        journalLaneEvent(dir, { action: 'quarantine-auto-released', reason: record.reason });
        return null;
      } catch { /* Still unreadable: retain quarantine and its original diagnostic. */ }
    }
    return record;
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    return { reason: 'history quarantine record unreadable; inspect it manually' };
  }
}

// Fail-closed: any read error other than ENOENT (EACCES, ENOTDIR, bad JSON) still counts as quarantined.
const isHistoryQuarantined = (repo, n) => historyQuarantine(repo, n) !== null;

// Use release's honest-history environment and traversal, but no remote proof/fetch: this is readability,
// not a pushed-work verdict. All local branch/stash tips are walked (without exclusions), so an origin
// tip cannot hide a missing ancestor. git() bounds time/output; hitting either bound fails closed too.
function probeLaneHistory(dir) {
  // GIT_SHALLOW_FILE=/dev/null: a .git/shallow boundary must not mask a missing ancestor (a shallow lane fails closed here).
  const read = (args, opts = {}) => git(args, dir, { ...opts, env: { ...releaseEvidenceEnv(args), GIT_SHALLOW_FILE: '/dev/null' } });
  read(['rev-list', '--max-count=200', 'HEAD']);
  // One for-each-ref covers branches AND the stash (acquire's auto-pick pays this probe per picked lane, and
  // the spawn-count ceilings in lane-pool-ahead-provably-pushed-single-spawn / lane-pool-acquire-free-list
  // bound it). HEAD itself is fed to the batch check by name, so an unborn/unresolvable HEAD reads as
  // "HEAD missing" (not a commit) and fails closed without a separate rev-parse spawn.
  const refs = read(['for-each-ref', '--format=%(objectname) %(refname)', 'refs/heads/', 'refs/stash'])
    .split('\n').filter(Boolean).map(line => line.split(' '));
  const stash = refs.filter(([, name]) => name === 'refs/stash').map(([sha]) => sha);
  const reflog = stash.length ? read(['reflog', 'show', '--format=%H', 'refs/stash', '--']) : '';
  const tips = ['HEAD', ...refs.map(([sha]) => sha), ...reflog.split('\n')].filter(Boolean);
  const input = tips.map(sha => `${sha}\n`).join('');
  const opts = { stdio: ['pipe', 'pipe', 'pipe'], input };
  const present = read(['cat-file', '--batch-check=%(objectname) %(objecttype)'], opts).split('\n');
  if (present.length !== tips.length || !present.every(line => / commit$/.test(line))) {
    throw new Error('local history tip missing or not a commit');
  }
  read(['rev-list', '--ignore-missing', '--stdin'], opts);
}

function requireReadableLaneHistory(repo, n, { allowRepair = !flags['no-reset'] } = {}) {
  const dir = laneDir(repo, n);
  refuseForeignGitDir(dir); // asked before any repair: the repair runs its own git
  let firstError, lastError;
  // Exactly one retry, including timeouts/output-limit errors. Preserve the initial diagnostic.
  for (let attempt = 0; attempt < 2; attempt++) {
    try { probeLaneHistory(dir); return; } catch (e) {
      lastError = msgOf(e).replace(/[\x00-\x1f\x7f]/g, ' ').trim().slice(0, 2000);
      firstError ??= lastError;
    }
    if (attempt === 0) {
      const sha = tryGit(['rev-parse', '--verify', '--quiet', 'HEAD'], dir);
      const evidence = {
        lane: n, at: new Date().toISOString(), firstError,
        head: tryGit(['symbolic-ref', '-q', 'HEAD'], dir) || 'HEAD', sha,
        refs: tryGit(['for-each-ref', '--format=%(objectname) %(refname)'], dir),
      };
      // Keep evidence outside the clone (it may be re-cloned), separate from the active quarantine.
      // Flush BEFORE any repair; a failed evidence write refuses acquisition without healing anything.
      mkdirSync(join(repo.poolDir, '.quarantine-state'), { recursive: true });
      writeFileSync(historyQuarantinePath(repo, n).replace(/\.json$/, '.evidence.jsonl'),
        JSON.stringify(evidence) + '\n', { flag: 'a', flush: true });
      if (allowRepair) {
        healLaneRefs(dir, { log });
        // A missing HEAD object already used the corrupt-clone recovery path before this gate.
        // A present tip with missing ancestors must instead fail the second honest-history probe.
        if (sha && tryGit(['cat-file', '-e', `${sha}^{commit}`], dir) === null) {
          recloneLane(repo, n, `HEAD ${sha} missing or not a commit; ${firstError}`);
        }
      }
    }
  }
  const file = historyQuarantinePath(repo, n);
  const reason = `history unreadable after two probes: ${firstError}`;
  mkdirSync(join(repo.poolDir, '.quarantine-state'), { recursive: true });
  writeFileSync(file, JSON.stringify({ lane: n, reason, at: new Date().toISOString(), firstError, lastError }) + '\n');
  throw new Error(`lane-${n} QUARANTINED: ${reason}; host-wide git failures auto-clear on the next acquire/reclaim once git works; for real history corruption, inspect/repair history, then remove ${file} manually`);
}

function laneStatus(repo, n, { leasedOnly = false, statusCache = null } = {}) {
  const dir = laneDir(repo, n);
  if (!existsSync(dir)) return { lane: n, path: dir, exists: false };
  let readError;
  const lease = readLease(dir, (error) => { readError = error.message; });
  // #2275 — surface the hold so a picker can filter (and a human sees who owns a lane). `leased` is only
  // true for a LIVE lease; a stale marker reads as free (reclaimable), matching acquire's own logic.
  const leased = lease ? !isLeaseStale(lease, Date.now(), ttlMsFromFlags()) : false;
  const quarantine = historyQuarantine(repo, n);
  if (quarantine) return {
    lane: n, path: dir, exists: true, deps: depsReady(dir), lease: lease || null, leased,
    ...(readError ? { readError } : {}), status: 'QUARANTINED', reason: quarantine.reason,
    recovery: `Host-wide git failures auto-clear on the next acquire/reclaim once git works; for real history corruption, inspect/repair history, then remove ${historyQuarantinePath(repo, n)} manually`,
  };
  if (leasedOnly && !leased) {
    return {
      lane: n,
      path: dir,
      exists: true,
      deps: depsReady(dir),
      lease: lease || null,
      ...(readError ? { readError } : {}),
      leased: false,
    };
  }
  // Host churn cut (2026-10-04) — reuse a recent probe of this lane when the caller opted in AND its git
  // signature is unchanged (see `we:scripts/lib/lane-status-cache.mjs`); otherwise probe fresh and record it.
  const sig = statusCache ? laneGitSignature(dir, repo.branch) : null;
  const hit = statusCache ? cachedGitFields(statusCache.cache, n, sig, Date.now(), statusCache.maxAgeMs) : null;
  let probe;
  if (hit) {
    probe = hit;
  } else {
    const head = tryGit(['rev-parse', '--short', 'HEAD'], dir);
    const branch = tryGit(['rev-parse', '--abbrev-ref', 'HEAD'], dir);
    const porcelain = tryGit(['status', '--porcelain'], dir);
    const behind = tryGit(['rev-list', '--count', `HEAD..origin/${repo.branch}`], dir);
    probe = { head, branch, clean: porcelain === '', behind: behind === null ? '?' : Number(behind) };
    // Only a COMPLETE probe is recorded, and only against the signature read BEFORE it (a change racing the
    // probe then simply mismatches next time — never a stale row stamped with a newer signature).
    if (statusCache && sig && head !== null && branch !== null && porcelain !== null && behind !== null) {
      statusCache.updates[String(n)] = { sig, ...probe };
    }
  }
  return {
    lane: n,
    path: dir,
    exists: true,
    head: probe.head,
    branch: probe.branch,
    clean: probe.clean,
    behind: probe.behind,
    deps: depsReady(dir),
    lease: lease || null,
    ...(readError ? { readError } : {}),
    leased,
  };
}

// #2426 — the lease/dirty snapshot a lease-aware picker (`list --acquirable`, `provision --acquirable`) needs to
// decide whether a lane is safe to couple an item onto. Shape matches `isLaneAcquirable(info, now, ttl)` in
// lane-lease.mjs: `exists`, the raw `lease` marker, and `dirtyOrAhead` (someone's un-pushed work).
// #3383 — applies the SAME two acquire-time relaxations `cmdAcquire`'s own auto-pick applies
// (`effectiveDirtyOrAhead`: litter-only dirt counts as clean, a squash/rebase-merged or ancestor-contained
// "ahead" commit counts as pushed), via the SAME shared, lazy `remoteShasBox` — so this read-only picker and
// `acquire`'s actual auto-pick can never diverge (a lane reported acquirable here is exactly one `acquire`
// will take). `remoteShasBox` is optional and OMITTED means "no ls-remote" (a getter that always returns an
// empty set, so `aheadIsProvablyPushed` short-circuits `false`) — preserving the original no-network-call
// cost for any caller that doesn't pass one; every caller in THIS file always passes one (see `cmdList`/
// `cmdProvision`), one shared `ls-remote` per whole listing/provision pass, never one per lane.
// #xn432dz — LEASE-FIRST: the marker is read BEFORE any git, and a lane whose LIVE lease already disqualifies it
// (`leaseDisqualifiesAcquire`) is returned with `dirtyOrAhead: null` and no git spawned at all. That is exactly
// verdict-preserving — `isLaneAcquirable` is false for a live lease whatever the tree holds (proved over every
// dirtyOrAhead shape in lane-lease.test.mjs) — and it is where the cost was: on the real pool most lanes are
// leased, yet every scan ran `status --porcelain` + `rev-list` (+ a second porcelain for litter) in each one.
// `nowMs`/`ttlMs` must be the SAME values the caller hands `isLaneAcquirable`, so both reads agree on staleness.
let laneEligibilityProbeFailed = false; // Sticky: local inspection failure never proves capacity exhaustion.
const laneEligibilityProbeErrors = new Map();
function eligibilityProbeCause(dirtyOrAhead, branch) {
  const first = dirtyOrAhead.probeErrors?.[0];
  return first ? `${first.probe}: ${poolEvidenceLine(first.error)}`
    : `git rev-list --count origin/${branch}..HEAD: unparseable output`;
}
function eligibilityProbeSummary() {
  const failures = [...laneEligibilityProbeErrors].sort(([a], [b]) => a - b);
  return failures.slice(0, 3).map(([n, cause]) => `lane-${n} (${cause})`).join(', ')
    + (failures.length > 3 ? `, +${failures.length - 3} more` : '');
}
function laneAcquirableInfo(repo, n, remoteShasBox = null, nowMs = Date.now(), ttlMs = ttlMsFromFlags()) {
  const dir = laneDir(repo, n);
  if (!existsSync(dir)) return { lane: n, exists: false };
  // A vanished checkout is unavailable, not a failed inspection of an existing repository.
  // Only ENOENT proves absence; unreadable/malformed metadata must still fail closed below.
  try { lstatSync(join(dir, '.git')); } catch (e) {
    if (e.code === 'ENOENT') return { lane: n, exists: false };
  }
  const lease = readLease(dir);
  // A history-quarantined lane is never acquirable (acquire would refuse it), so it must not be advertised either.
  if (isHistoryQuarantined(repo, n)) return { lane: n, exists: false, quarantined: true };
  if (leaseDisqualifiesAcquire(lease, nowMs, ttlMs)) return { lane: n, exists: true, lease, dirtyOrAhead: null };
  const getRemoteShas = () => {
    if (!remoteShasBox) return new Set();
    if (remoteShasBox.value === null) {
      // #4025 — record an outright probe FAILURE on the box itself (never on the returned Set, which stays
      // "no SHAs" either way) so a caller deciding whether to GROW the pool (`cmdProvision`'s `--acquirable`
      // branch) can tell "genuinely nothing pushed" from "we couldn't check" and refuse to grow on the latter.
      const probe = liveRemoteShasProbe(repo);
      remoteShasBox.value = probe.shas;
      if (!probe.ok) remoteShasBox.failed = true;
    }
    return remoteShasBox.value;
  };
  const dirtyOrAhead = effectiveDirtyOrAhead(dir, repo.branch, getRemoteShas);
  if (dirtyOrAhead.probeFailed) {
    laneEligibilityProbeFailed = true;
    const cause = eligibilityProbeCause(dirtyOrAhead, repo.branch);
    laneEligibilityProbeErrors.set(n, cause);
    log(`  lane-${n}: eligibility probe failed (${cause}) — growth/recovery blocked; inspect local git status/history, then retry`);
  }
  return { lane: n, exists: true, lease, dirtyOrAhead };
}

// ── output ──────────────────────────────────────────────────────────────────────────────────────────
// Smoke-acquire fix: on macOS a piped stdout/stderr is ASYNC, so `fail()`'s `process.exit()` dropped every
// still-queued line once a long log (a 127-commit reclaim listing) filled the pipe under a slow, loaded reader —
// the live rebuild smoke then saw only the listing and never the `✗` reason. Blocking pipes make every line
// reach the reader before exit. Best-effort: a TTY/file is already synchronous and has no `setBlocking`.
for (const stream of [process.stdout, process.stderr]) {
  try { stream._handle?.setBlocking?.(true); } catch { /* keep the default stream mode */ }
}
const log = (m) => process.stderr.write(m + '\n');
function fail(m, code = 1) {
  process.stderr.write(`✗ ${m}\n`);
  process.exit(code);
}

// ── commands ──────────────────────────────────────────────────────────────────────────────────────
function tryLaneWork(n, work, failedLanes) {
  try {
    return work();
  } catch (error) {
    log(`lane-${n}: FAILED (${error.message || String(error)})`);
    failedLanes.push(n);
    return null;
  }
}

// Provision one lane (clone if missing, refresh, write env, ensure deps). Returns refreshLane's result so the
// caller can tell an actually-reset lane (safe to unmap its stale item mapping) from a skipped/leased one.
function provisionLane(repo, n, force) {
  if (!existsSync(laneDir(repo, n))) cloneLane(repo, n);
  else log(`  lane-${n} exists`);
  const result = refreshLane(repo, n, { force });
  // A lane that was skipped or refused gets nothing written and nothing installed.
  if (result.skipped) return result;
  writeLaneEnv(repo, n);
  writeLaneClaudeSettings(repo, n);
  if (!flags['no-install']) ensureDeps(laneDir(repo, n));
  return result;
}

// #2426 — headroom past --count when growing to N ACQUIRABLE lanes, so a run with many foreign-leased lanes can
// still cover N usable ones without cloning unboundedly (a corrupt lease that never reads acquirable would loop).
// #4025 — this stays as the ABSOLUTE safety ceiling (belt-and-suspenders), but is no longer the practical bound:
// see ACQUIRABLE_PROVISION_MAX_NEW below, which is what actually limits how many BRAND-NEW lanes one call clones.
const ACQUIRABLE_PROVISION_HEADROOM = 32;

// #4025 — live-traced root cause of the 2026-09-23 growth burst (lanes 84-114, 31 new lanes in ~4 minutes): a
// `list --acquirable`-style acquirability probe failed/timed out under load, was read fail-safe as "0
// acquirable", and this branch then cloned all the way to ACQUIRABLE_PROVISION_HEADROOM (32) chasing a count
// that was never really missing. Two independent guards now bound that: (1) a small per-call cap on brand-new
// clones — reaching it just means "ask again" for more capacity, never "clone dozens in one shot"; (2) an
// outright remote-reachability PROBE FAILURE (see `liveRemoteShasProbe`) stops growth entirely rather than
// treating "we don't know" as "grow" — see the loop below. `--max-new=N` overrides the default per call;
// `LANE_POOL_ACQUIRABLE_PROVISION_MAX_NEW` overrides the default globally (e.g. for a daemon that wants a
// different steady-state cap without touching every call site).
const ACQUIRABLE_PROVISION_MAX_NEW_DEFAULT = 4;

function cmdProvision(repo) {
  const count = Number(flags.count);
  if (!Number.isInteger(count) || count < 1) fail('provision needs --count=<positive integer>');
  // #4139 live bug (2026-09-25): `provision --count=86 --dry-run` IGNORED `--dry-run` and really cloned lanes
  // 72-86 — `--dry-run` is in `KNOWN_FLAGS` (accepted, never rejected) but this function never actually READ
  // it anywhere below, in either the `--acquirable` branch or the plain count loop, so both always cloned for
  // real. Fixed by returning a REPORT-ONLY answer before touching disk at all — no `mkdirSync`, no
  // `provisionLane`/`cloneLane`/`refreshLane`, no `ensureDeps` (npm ci), nothing — the exact contract
  // `reclaim --dry-run` already holds elsewhere in this file (see `cmdReclaim`).
  if (flags['dry-run']) {
    log(`clone source: ${repo.originUrl}`);
    const existingCount = existingLanes(repo).length;
    if (flags.acquirable) {
      log(
        `DRY RUN — would provision up to ${count} ACQUIRABLE lane(s) for "${repo.name}" under ${repo.poolDir} ` +
        `(branch ${repo.branch}); ${existingCount} lane(s) exist today. Creates/resets NOTHING (#4139 fix — ` +
        `--dry-run was previously silently ignored here).`,
      );
      if (flags.json) {
        process.stdout.write(`${JSON.stringify({ dryRun: true, acquirable: true, count, existingCount }, null, 2)}\n`);
      }
      return;
    }
    const wouldCreate = Math.max(0, count - existingCount);
    log(
      `DRY RUN — would provision ${count} lane(s) for "${repo.name}" under ${repo.poolDir} (branch ${repo.branch}); ` +
      `${existingCount} exist today, ${wouldCreate} would be newly cloned. Creates/resets NOTHING (#4139 fix — ` +
      `--dry-run was previously silently ignored here).`,
    );
    if (flags.json) {
      process.stdout.write(`${JSON.stringify({ dryRun: true, acquirable: false, count, existingCount, wouldCreate }, null, 2)}\n`);
    }
    return;
  }
  mkdirSync(repo.poolDir, { recursive: true });
  const force = !!flags.force;
  const resetLanes = []; // only lanes actually reset lose their stale mapping — a skipped lane still serves it
  const failedLanes = [];

  // #2426 — `--acquirable` provisions until `count` lanes are ACQUIRABLE (not foreign-leased / busy), growing the
  // pool PAST held lanes rather than stopping at lane-<count>. This is what lets the parallel /workflow couple N
  // items to N usable lanes even when a sibling session holds some of the low-index ones: without it, provision
  // clones lane-1..N, a leased lane among them is skipped (correctly, never clobbered) but still occupies a
  // coupling slot, so its item is carried with zero work.
  if (flags.acquirable) {
    const nowMs = Date.now();
    const ttlMs = ttlMsFromFlags();
    const existingCount = existingLanes(repo).length; // #4025 — snapshot BEFORE this call clones anything: any
    // lane numbered past this is a BRAND-NEW clone this call is responsible for, never a pre-existing one.
    const cap = count + ACQUIRABLE_PROVISION_HEADROOM;
    // An explicit 0 (flag or env) is honored — it pauses new-lane cloning — so parse with the same
    // non-negative-integer guard as `trimCapFor`, never `Number(x) || DEFAULT` (which reads "0" as unset).
    const asNonNegInt = (raw) => {
      if (raw === undefined || raw === '' || raw === true) return null;
      const v = Number(raw);
      return Number.isInteger(v) && v >= 0 ? v : null;
    };
    const maxNew = asNonNegInt(flags['max-new'])
      ?? asNonNegInt(process.env.LANE_POOL_ACQUIRABLE_PROVISION_MAX_NEW)
      ?? ACQUIRABLE_PROVISION_MAX_NEW_DEFAULT;
    log(`provisioning up to ${count} ACQUIRABLE lane(s) for "${repo.name}" under ${repo.poolDir} (branch ${repo.branch}; cap lane-${cap}; new-lane cap ${maxNew} this call)`);
    let acquirable = 0;
    let n = 0;
    let newLanesCloned = 0;
    let growthStoppedReason = null;
    // #3383 — ONE shared lazy `ls-remote` for this whole provisioning pass (see `laneAcquirableInfo`), not one
    // per lane checked. #4025 — `.failed` (see `laneAcquirableInfo`) records an outright probe failure the
    // FIRST time this pass actually needs to check remote reachability (an existing lane read "ahead"); since
    // existing lanes are always evaluated before any brand-new clone (the loop counts up from 1), a failure
    // here is always known BEFORE growth would begin.
    const remoteShasBox = { value: null, failed: false };
    while (acquirable < count && n < cap) {
      const next = n + 1;
      const isNewLane = next > existingCount;
      if (isNewLane) {
        if (remoteShasBox.failed) { growthStoppedReason = 'remote-probe-failed'; break; }
        if (newLanesCloned >= maxNew) { growthStoppedReason = 'new-lane-cap'; break; }
      }
      n = next;
      const result = tryLaneWork(n, () => provisionLane(repo, n, force), failedLanes);
      if (isNewLane) newLanesCloned++;
      if (!result) continue;
      if (!result.skipped) resetLanes.push(n);
      if (isLaneAcquirable(laneAcquirableInfo(repo, n, remoteShasBox, nowMs, ttlMs), nowMs, ttlMs)) acquirable++;
    }
    if (growthStoppedReason === 'remote-probe-failed') {
      log(
        `⚠ #4025 remote reachability probe (git ls-remote) failed while checking an existing lane — refusing to ` +
        `clone MORE new lanes this call (cloned ${newLanesCloned} before stopping, through lane-${n}). This is a ` +
        `deliberate fail-SAFE STOP, never a fail-safe GROW: investigate connectivity/timeouts, then re-run ` +
        `provision --acquirable once the probe can actually answer.`,
      );
    } else if (growthStoppedReason === 'new-lane-cap') {
      log(
        `⚠ reached the per-call new-lane cap (${maxNew}; override with --max-new=N or LANE_POOL_ACQUIRABLE_PROVISION_MAX_NEW) ` +
        `— stopped at lane-${n} having cloned ${newLanesCloned} new lane(s) this call; re-run provision --acquirable ` +
        `again for more capacity rather than cloning dozens in one shot (#4025).`,
      );
    }
    if (acquirable < count) {
      log(`⚠ only ${acquirable}/${count} lane(s) acquirable after provisioning through lane-${n} (rest hold a foreign lease / un-pushed work${growthStoppedReason ? ', or growth was deliberately stopped early — see above' : ''}) — the orchestrator will log the contention and carry the overflow, never double up a lane.`);
    } else {
      log(`ensured ${count} acquirable lane(s) (provisioned through lane-${n}; skipped foreign-leased/busy lanes)`);
    }
  } else {
    log(`provisioning ${count} lane(s) for "${repo.name}" under ${repo.poolDir} (branch ${repo.branch})`);
    for (let n = 1; n <= count; n++) {
      const result = tryLaneWork(n, () => provisionLane(repo, n, force), failedLanes);
      if (result && !result.skipped) resetLanes.push(n);
    }
  }
  unmapLanes(repo, resetLanes); // refreshed lanes lose stale mappings (#2139); skipped lanes keep theirs
  invalidateListCache(repo); // #xn432dz — reset lanes may have gone dirty→clean with no lease change
  ensureRepoSiblings(repo, { force }); // pushable+built constellation siblings at the pool root (#2166/#2282/#2349)
  printStatus(repo);
  if (failedLanes.length) process.exitCode = 1;
}

function cmdRefresh(repo) {
  let lanes = existingLanes(repo);
  if (flags.lane !== undefined) {
    const n = Number(flags.lane);
    if (!lanes.includes(n)) fail(`lane-${flags.lane} does not exist under ${repo.poolDir}`);
    lanes = [n];
  }
  if (lanes.length === 0) fail(`no lanes to refresh under ${repo.poolDir} (run provision first)`);
  log(`refreshing ${lanes.length} lane(s) for "${repo.name}" → origin/${repo.branch}`);
  const force = !!flags.force;
  const resetLanes = []; // only lanes actually reset lose their stale mapping — a skipped lane still serves it
  const failedLanes = [];
  for (const n of lanes) {
    const result = tryLaneWork(n, () => {
      const refreshed = refreshLane(repo, n, { force });
      if (refreshed.skipped) return refreshed; // nothing is written or installed in a lane that was left alone
      writeLaneEnv(repo, n);
      writeLaneClaudeSettings(repo, n);
      if (!flags['no-install']) ensureDeps(laneDir(repo, n));
      return refreshed;
    }, failedLanes);
    if (result && !result.skipped) resetLanes.push(n);
  }
  unmapLanes(repo, resetLanes); // a reset lane no longer renders its old item (#2139); a skipped one still does
  invalidateListCache(repo); // #xn432dz — see cmdProvision
  ensureRepoSiblings(repo, { force }); // keep the WE pool's constellation siblings current on refresh too
  printStatus(repo);
  if (failedLanes.length) process.exitCode = 1;
}

// ── acquire / release (#2275) — the exclusive-lease allocator any flow consumes ─────────────────────
// A consumer (`/drain`, `/merge`, `/batch`, solo `#2123`, `/prepare`, `/decision`) does:
//   export LANE_SESSION=<slug>                                                  # ties acquire↔release together
//   LANE=$(node scripts/lane-pool.mjs acquire --purpose=drain) && cd "$LANE"    # leased, reset to origin/main
//   …work, land its PR…
//   node scripts/lane-pool.mjs release --lane=<n>                              # hand it back to the pool
// The lease is what lets a use-agnostic pool lane safely stand in for the hand-rolled `../we-drain-clean`
// clone: held ⇒ refresh/provision won't reset it out from under the drain (item 2's "a lane may sit on main"
// is just the reset-to-origin/main state below, now protected by the hold).

// `acquire --holder-pid=<n>`: the caller names the long-lived process that will work in the lane, so the lease reaper
// can ask about that process. The start time is read once per command; the value was checked in cmdAcquire.
let holderProcessStamp;
function holderProcessFromFlags() {
  if (flags['holder-pid'] === undefined) return undefined;
  const pid = Number(flags['holder-pid']);
  return (holderProcessStamp ??= { pid, start: pidIdentityStamp(pid).runnerStart });
}

// Try to claim a specific lane's marker atomically (O_EXCL). Returns the claim's minted HOLDER SLUG (a truthy
// string, #2997) iff THIS call created the marker, else null. A live lease owned by someone else ⇒ null (taken
// — #2337(b), NOT overridable by `--force`; the deliberate override is `release --force` then re-acquire, per
// the ruling's "no new flag" contract). A stale marker ⇒ reclaimed (rm + retry, the small documented race).
// An explicit lane request may opt into idempotent re-acquire of its own lease, preserving the holder slug.
// Auto-pick must reject EVERY live lease: stale candidate lists can include a lane just leased by the same
// dispatcher/session, and another auto-acquire means another allocation, not a refresh of that prior hold.
function tryClaimLane(dir, session, nowMs, ttlMs, { allowReacquire = false } = {}) {
  // #2367 — stamp a DURABLE session identity (`CLAUDE_CODE_SESSION_ID`, exposed to this subprocess) so a later
  // guard can tell "my own lease" from another live session's AUTHORITATIVELY — it is stable across a session's
  // separate Bash-tool calls yet distinct between concurrent sessions, and does NOT false-match two independent
  // sessions that merely share an upper process ancestor (terminal / a parallel-lane orchestrator). This is the
  // SOLE ownership signal (r2 removed the pid-ancestry fallback, whose chain overlap over-matched exactly that
  // shared-ancestor topology and so failed open while looking protective — see `isForeignLease`, lane-lease.mjs).
  // `pid` stays as an informational-only field (human-readable `status`/debug), never used for ownership.
  const mintedHolder = mintHolderSlug(dir, flags.purpose);
  const bodyFor = (holder, workerSession) => JSON.stringify(
    leaseBody({
      session, purpose: flags.purpose, acquiredAt: new Date(nowMs).toISOString(), ttlMinutes: ttlMinutesFromFlags(),
      host: hostname(), pid: process.pid,
      ownerSession: process.env.CLAUDE_CODE_SESSION_ID || null,
      // #2997 — the minted PER-HOLDER slug, stamped on EVERY acquire rather than only on a `workflowLane` one.
      // #2413 built this exact channel but gated it on that marker, so every other concurrent topology (ad-hoc
      // subagents, the conveyor's `conveyor-*` dispatch) kept falling back to the `ownerSession` compare that
      // cannot separate siblings. Minting it universally is what lets the guards and `release` demand proof of
      // HOLDING (not merely of belonging to the same session) wherever that compare is provably ambiguous.
      holder,
      // #2997 r2 — the DECLARED OCCUPANT. `ownerSession` above records whoever RAN this acquire, which is the
      // DISPATCHER whenever a lane is leased on an agent's behalf — so it can never answer "who is working
      // here". `--adopt` is how the acquirer says "and I am the one who will work in it"; a dispatcher simply
      // omits it and the worker claims the lane later with `adopt --lane=N`. Omitted unless claimed.
      workerSession,
      // #2413 — `--purpose=workflow-lane` MARKS the lease: it stamps the dedicated `workflowLane: true` field
      // (not free-text purpose) that switches the destructive-op guard fail-closed for this lane, requiring a
      // sibling parallel lane to assert this lease's own minted `session` slug before it can clobber the clone.
      workflowLane: flags.purpose === WORKFLOW_LANE_PURPOSE,
      at: flags.at,
      branch: flags.at !== undefined ? flags.branch : undefined,
      // #2560 — persist the ADVISORY predicted file-scope declared via `acquire --scope=` (omitted when empty,
      // so a scope-less acquire's marker is unchanged). This is the real predicted-scope source the live
      // scope-lease collector/observer reads; it NEVER gates the claim (the O_EXCL marker below is the lock).
      predictedScope: parseScopeFlag(flags.scope),
      // #2350 — `acquire --reserve` stamps a PERMANENT reserved lease: `isLeaseStale` short-circuits it to
      // never-stale, so refresh/provision (even --force) never reset it and auto-pick never couples onto it.
      reserved: !!flags.reserve,
      // #3637 — persist `--base=<ref>` (omitted when absent, so an ordinary acquire's marker is unchanged).
      // Before this the base survived acquire ONLY in the `--json` payload and one stderr line, so a lane
      // forked from a POC branch had nothing durable saying so — and the local branch name cannot say it
      // either, because `checkout -B <repo.branch> <baseRef>` below leaves the lane on a branch named `main`
      // whatever it was based on. `laneBaseRef` is the reader.
      base: typeof flags.base === 'string' ? flags.base : undefined,
      holderProcess: holderProcessFromFlags(),
    }),
    null, 2,
  ) + '\n';
  // #2997 r2 — `--adopt` means "I am also the agent that will WORK this lane", so stamp the occupant now. A
  // dispatcher acquiring on someone else's behalf omits it and the worker runs `adopt --lane=N` at hand-off.
  const adopted = flags.adopt ? (process.env.CLAUDE_CODE_SESSION_ID || null) : null;
  const file = LEASE_MARKER(dir);
  try {
    writeLeaseAtomic(file, bodyFor(mintedHolder, adopted), { exclusive: true }); // atomic create-or-fail — the race-free happy path
    return mintedHolder;
  } catch (e) {
    // #xixn30q — ENOENT means the lane's dir/`.git` vanished out from under this write (a concurrent `trim`
    // deleting it — even with trim's own per-lane claim lock, THIS acquire's cached-scan candidate snapshot
    // was taken before that claim, so it can still hand a since-deleted lane to `tryClaimLane`; any other cause
    // of a lane disappearing mid-acquire hits the same gap). Treat it exactly like "someone else has this one":
    // return null so the caller's existing retry loop (`excluded.add(pick)` then pick the next candidate) moves
    // on, instead of an uncaught throw crashing the whole acquire. Live-caught: wev-review-daemon session
    // review-2549 crashed here writing into a lane `trim` had just removed.
    if (e.code === 'ENOENT' || e.code === 'ELEASEMUTATIONLOCKED') {
      if (e.code === 'ELEASEMUTATIONLOCKED') log(`  ${basename(dir)}: ${e.message}`);
      return null;
    }
    if (e.code !== 'EEXIST') throw e;
  }
  const existing = readLease(dir);
  // A pin is a checkout restriction, not an acquire-time default. Rebuilding its lease from
  // omitted flags would drop the push/freshness protections, especially with --no-reset.
  // Require release (which restores the integration branch) before any new claim, including
  // same-session refresh and stale takeover through explicit, auto-pick or salvage callers.
  if (existing?.at !== undefined || existing?.branch !== undefined) {
    log('  pinned lane must be released before reacquisition; use release for this lane, then acquire again');
    return null;
  }
  if (allowReacquire && leaseOwnedBy(existing, session)) {
    // #2997 — an IDEMPOTENT re-acquire of our own hold KEEPS the existing `holder` slug. Re-minting here would
    // silently invalidate the slug the current holder is already asserting in its commands, turning its next
    // legitimate destructive op into a mismatch deny — a self-inflicted false refusal.
    const holder = laneHolderSlug(existing) || mintedHolder;
    // …and it KEEPS the declared occupant for the same reason: dropping it would silently un-protect a lane an
    // agent is working in. `--adopt` on the re-acquire is the deliberate way to (re-)claim it.
    try { writeLeaseAtomic(file, bodyFor(holder, adopted || laneWorkerSession(existing))); }
    catch (e) {
      if (e.code !== 'ELEASEMUTATIONLOCKED' && e.code !== 'ENOENT') throw e;
      log(`  ${basename(dir)}: ${e.message}`);
      return null;
    }
    return holder;
  }
  if (isLeaseStale(existing, nowMs, ttlMs)) {
    // xbdixjc — a stale lease over a lane the hold rule protects is not taken over (its fixer will resume there).
    if (laneHoldRefuses(dir, 'take-over')) return null;
    // #x96v5hl — was `rmSync(file, {force:true})` then a `wx` create: unconditional unlink-then-create, which let
    // TWO concurrent stale-reclaimers both "win". Both see the same stale `existing`, both `rmSync` (always
    // succeeds, no matter what's currently there), then both `wx`-create — but `rmSync` doesn't check WHAT it is
    // deleting, so the SECOND reclaimer's `rmSync` deletes the FIRST reclaimer's brand-new, live lease, and its
    // own `wx` create then also succeeds. Both calls return a truthy holder slug to their own caller, believing
    // each holds the lane — only one lease file survives, and it may not be the caller that thinks it does.
    // `takeMarkerIf` (already `cmdTrim`'s own fix for the identical TOCTOU) closes it the same way here: the
    // stale marker is moved aside ATOMICALLY (only one renamer can ever win a given inode), and it is kept gone
    // — this call's reclaim to proceed — ONLY if what got moved is still, by identity and renewal version, the exact stale lease
    // just judged; a lease that changed underneath us (a legitimate re-acquire, or another reclaimer that won
    // first) is put back untouched and this call falls through to `null`, exactly like a live lease already does.
    const laneNum = /lane-(\d+)$/.exec(dir)?.[1] ?? '?';
    acquireReclaimTestBarrier();
    if (!takeMarkerIf(dir, (moved) => sameStaleLease(moved, existing, ttlMs), laneNum)) return null;
    // #4370 — the dead holder's lease EXPIRED and was dropped here; the new lease is journalled by the acquire.
    journalLaneEvent(dir, {
      action: 'lease-expire', reason: `stale lease taken over by acquire (${describeLease(existing)})`,
      leaseSession: existing?.session, leaseOwnerSession: existing?.ownerSession || undefined,
    });
    // A reclaim is a NEW hold by a NEW holder, so it mints a fresh slug — the dead owner's slug must not carry
    // over, or a returning zombie would still assert its way past the guard. The dead owner's declared
    // OCCUPANCY is dropped for the same reason (only `--adopt` re-declares it for the new holder).
    try { writeLeaseAtomic(file, bodyFor(mintedHolder, adopted), { exclusive: true }); return mintedHolder; }
    catch (error) { if (error.code === 'ELEASEMUTATIONRELEASE') throw error; return null; }
  }
  return null; // a LIVE lease — auto-pick skips even a matching session, including with --force
}

// #2748 — the acquire-native reaper pass. Reclaims a PROVABLY-DEAD lease in `repo`'s pool before a fresh
// acquire selects a lane. "Provably dead" = a POSITIVE death signal, never absence-of-activity (the #2267
// data-loss hazard): the lease's item PR is merged/closed (the live gh axis), OR the item card reads
// `status: resolved` on origin/main (the offline axis — resolution is MONOTONIC, so a stale local read only
// MISSES a reap, never wrongly reaps) — AND, #3283, the lease is TTL-stale, because a terminal signal about
// the ITEM says nothing about whether anyone is HOLDING the lane (see `signalsFor` below for the full why).
// The reap VERDICT is the standalone reaper's own pure `classifyReap`
// (via `reapPlan`), so this backstop and the periodic reaper can never disagree — and reserved (permanent
// memory) leases are excluded by `classifyReap` on every axis. TTL-stale reclamation is deliberately LEFT to
// acquire's existing path (`tryClaimLane` reclaims a >TTL lease for THIS session, unchanged) — this pass only
// acts on the NEW terminal axes, so it never changes TTL semantics. Everything is best-effort: a gh/git/fs
// hiccup degrades the axis and leaves the lease in place, never blocks the acquire. Returns the reaped indices.
/**
 * #4025 — the PURE-ISH planning half of the acquire-time ghost-lease backstop, extracted so `cmdTrim` (below)
 * can reuse the EXACT SAME dead-lease liveness logic — never a second, separately-maintained "is this lease
 * really dead" check. Computes the full {@link reapPlan} (`reap`/`keep`, each candidate carrying its `reason`)
 * over every HELD lane in the pool, via the same two death signals `reapDeadLeasesInPool` always has: a
 * best-effort `gh pr list` (PR-terminal) and an offline backlog-frontmatter read (item-resolved-on-main).
 * Read-only — never mutates a lease or a lane. `reapDeadLeasesInPool` (the acquire-time MUTATING backstop)
 * calls this and acts on `pr-merged`/`pr-closed` only, leaving `ttl-stale` to acquire's own reclaim; `cmdTrim`
 * instead treats ANY `reap`-classified lease (ttl-stale included) as "no live holder", because a lane trim is
 * about to physically delete has no "acquire falls through to the next lane" recovery path the way a
 * lease-drop does.
 * @param {object} repo
 * @param {number} nowMs
 * @param {number} ttlMs
 * @returns {{reap: Array<{lane:number, dir:string, lease:object, reason:string}>, keep: Array}}
 */
function deadLeasePlan(repo, nowMs, ttlMs) {
  const candidates = [];
  for (const n of existingLanes(repo)) {
    const dir = laneDir(repo, n);
    const lease = readLease(dir);
    if (lease) candidates.push({ lane: n, dir, lease });
  }
  if (candidates.length === 0) return { reap: [], keep: [] };
  // PR-terminal axis (best-effort, one `gh pr list`): a merged/closed PR whose head ref `lane/<num>-*` maps
  // to a lease's item is a positive death signal. Degrades to OFF (null) if gh is absent / not a GitHub repo.
  // #x5wm9ot — TWO Maps from the one fetch: `byItem` (head-ref keyed, for conveyor-/prepare-/prepare-decision-
  // leases) and `byPr` (PR-number keyed, for review-/fix-/ci-heal-/inspect- leases) — see
  // `lease-reaper.mjs#fetchPrStatesForRepo`'s own docblock for why a `fix-<PR>` lease must never be looked up
  // in the item-number-keyed Map by its PR number (the exact bug this split fixes).
  let prStates = null;
  try {
    // `timeout` bounds the worst case: a slow/hung/unauthenticated gh must NEVER stall a dispatch acquire —
    // it degrades the PR axis to OFF (the offline item-resolved axis + TTL still apply), never blocks.
    // #x5n4zn3 — already had `timeout` (reconciled, not double-wrapped); added `killSignal` for the same
    // fail-fast certainty every other call site here now gets.
    // #xkk4lv7 — `mergeCommit` ADDED: the branch-fallback's Fork 2/Option C corroboration (`laneQuietSincePr`,
    // via `resolveLeaseItemNum`) needs a merged PR's own merge-commit sha, which the pre-existing field list
    // never carried (mirrors the identical addition to `lease-reaper.mjs#fetchPrStatesForRepo`).
    // #4415 — was a bare `execFileSync('gh', ['pr','list',…])`: unattributed AND GraphQL-backed, run on every
    // `acquire`/`list --acquirable`. Now the shared REST + ETag-conditional path (#4351), scoped via `cwd`
    // exactly as the old call was (no `--repo` — gh resolves `{owner}/{repo}` off `repo.referencePath`'s own
    // remote, unchanged); `restPullToPrStateShape` reshapes REST's `head.ref`/`merged_at`/`merge_commit_sha`
    // into the fields `prStatesFromList`/`prStatesByPrNumber`/`prDetailsFromList` already read.
    const pulls = ghRestGetPaged('repos/{owner}/{repo}/pulls?state=all', {
      context: repo.referencePath,
      op: 'rest pr-list (lane-pool-reap)',
      maxItems: 400,
      execOpts: { cwd: repo.referencePath, timeout: 20_000, killSignal: 'SIGKILL' },
    });
    const prs = pulls.map(restPullToPrStateShape);
    prStates = { byItem: prStatesFromList(prs), byPr: prStatesByPrNumber(prs), detailsByItem: prDetailsFromList(prs) };
  } catch { prStates = null; }
  // Item-resolved axis (OFFLINE): read the pool's origin/<branch> backlog listing ONCE, then answer
  // "is item <num>'s card status:resolved?" frontmatter-strict. No fetch — a stale read is safe (monotonic).
  const backlogListing = (tryGit(['ls-tree', '-r', '--name-only', `refs/remotes/origin/${repo.branch}`, '--', 'backlog/'], repo.referencePath) || '').split('\n').filter(Boolean);
  const itemResolvedOnMain = (num) => {
    if (!num) return false;
    const path = backlogListing.find((p) => new RegExp(`^backlog/0*${num}-`).test(p));
    if (!path) return false;
    const body = tryGit(['show', `refs/remotes/origin/${repo.branch}:${path}`], repo.referencePath);
    return body != null && isTerminalStatus(readField(body, 'status'));
  };
  const signalsFor = (c) => {
    // #3283 — A TERMINAL SIGNAL ABOUT THE ITEM IS NECESSARY BUT NOT SUFFICIENT. "This lane's item is finished"
    // — its PR merged, or its card resolved on main — answers *is there unlanded work here?* It never answers
    // *is anyone holding this lease?*, and this pass used the first as a proxy for the second. The proxy is
    // sound only once the holder has exited; for every lease whose holder is still working it is simply wrong,
    // so a lane handed out SECONDS ago was reclaimed by the very next acquire — which then returned that same
    // lane. Concurrency collapsed to one lane, and where nothing downstream checks, two agents share a clone.
    //
    // So both axes below are gated on the lease itself looking dead. The one trustworthy liveness signal in
    // today's schema is TTL: `pid` records the short-lived `lane-pool acquire` CLI, not the delivery agent
    // (an LLM has no unix pid — see `lease-reaper.pidAliveForLease`, still the plug-in point for a durable
    // `agentPid`), and `leaseOwnedByCaller` is string equality on every branch, an ownership proof and never
    // a liveness test. This NARROWS #2748 rather than undoing it: a TTL-stale lease whose item is terminal is
    // still reaped HERE, pre-TTL-reclaim and pool-wide, which is the ghost #2748 was built for.
    const holderPresumedGone = isLeaseStale(c.lease, nowMs, ttlMs);
    // #xkk4lv7 — the branch-based fallback (`resolveLeaseItemNum`, imported from `lease-reaper.mjs` rather than
    // re-derived, this card's Risk 5) only matters once the lease already looks TTL-stale: a FRESH lease's item
    // attribution is never consumed below (both `prState` and `itemResolvedOnMain` stay behind the SAME
    // `holderPresumedGone` gate this pass already had), so skip its extra git spawns entirely otherwise — this
    // pass's existing TTL gate on both signals is UNCHANGED, never widened by this fix (per the light plan
    // review's own confirmation that `deadLeasePlan` is already TTL-gated on both).
    const { itemNum, prNum, itemNumSource } = holderPresumedGone
      ? resolveLeaseItemNum(c.lease, c.dir, { repoStates: prStates, nowMs })
      : { itemNum: itemNumFromSession(c.lease?.session), prNum: prNumFromSession(c.lease?.session), itemNumSource: null };
    let prState = null;
    if (holderPresumedGone && prStates) {
      // #x5wm9ot — an item-kind lease (conveyor-/prepare-/prepare-decision-, OR now a branch-attributed one)
      // checks `byItem`; a PR_KIND lease (review-/fix-/ci-heal-/inspect-) checks `byPr` by its OWN PR number.
      prState = itemNum != null ? (prStates.byItem.get(itemNum) ?? null) : prNum != null ? (prStates.byPr.get(prNum) ?? null) : null;
    }
    // Item-resolved is a terminal death signal too — but NEVER override a live (open) PR, mirroring the
    // reaper's "open wins" safety (a same-number retry PR still in flight must not be reaped, #2267).
    // `itemResolvedOnMain` stays item-number-only (a backlog card lookup) — it must never be asked about a
    // PR_KIND lease's PR number, which could coincidentally name an unrelated backlog item and misread as
    // "resolved".
    //
    // #xkk4lv7 — round-1 convergence (standards-conformance + claim-accuracy, independently): `itemNum` is
    // ONLY safe to feed into this SECOND, independent terminal signal when it came from a dispatcher-minted
    // session OR a branch match Fork 2/Option C already corroborated (`itemNumSource` — see
    // `resolveLeaseItemNum`'s own doc). A `'branch-uncorroborated'` guess (an open PR, or no PR at all) carries
    // NO clean-tree/contained-HEAD/quiet-window proof — feeding it here would let a lease on a
    // `lane/2500b-*` retry branch doing genuinely NEW work get reaped just because item 2500's ORIGINAL,
    // already-landed card reads `resolved`, reaching the exact "old branch, new work" hazard this fix's own
    // safety gate exists to rule out through a side door.
    const itemNumTrustedForOfflineAxis = itemNumSource === 'session' || itemNumSource === 'branch-corroborated';
    if (holderPresumedGone && itemNumTrustedForOfflineAxis && prState !== 'open' && prState !== 'merged' && prState !== 'closed' && itemResolvedOnMain(itemNum)) prState = 'merged';
    return { prState, pidAlive: null }; // the pid axis is dormant under today's lease schema (see lease-reaper.pidAliveForLease)
  };
  return reapPlan(candidates, { nowMs, ttlMs, signalsFor });
}

function reapDeadLeasesInPool(repo, nowMs, ttlMs) {
  if (repo.launchLane) { // Reaper evidence comes from lane-controlled refs and gh run in that lane.
    log('reaper skipped: acquire launched from a lane');
    return [];
  }
  if (flags['no-reap']) return [];
  const { reap } = deadLeasePlan(repo, nowMs, ttlMs);
  const reaped = [];
  for (const c of reap) {
    // Only the NEW terminal axes here — leave 'ttl-stale' to acquire's existing reclaim path. 'reserved' can
    // never appear in `reap` (classifyReap short-circuits it), so no memory lane is ever collected.
    if (c.reason !== 'pr-merged' && c.reason !== 'pr-closed') continue;
    try {
      // #x96v5hl — was an unconditional `rmSync`: `deadLeasePlan` judged `c.lease` dead SOME TIME ago (a `gh pr
      // list` + a git ls-tree/show ran since), so by the time this loop reaches it, the real holder may have
      // legitimately released and a brand-new acquirer may already be sitting on this exact lane — a bare
      // `rmSync` would destroy that NEW, live lease, believing it is still reclaiming the old dead one (the same
      // check-then-act TOCTOU `cmdTrim` already closed for its own reap path). `takeMarkerIf` (below, shared
      // with `cmdTrim`) only lets this proceed if the marker still on disk, right now, is BY VALUE the exact
      // lease `deadLeasePlan` judged — anything else (including "already gone") is left untouched.
      if (laneHoldRefuses(c.dir, 'release')) continue; // xbdixjc
      reapTestBarrier();
      if (c.lease.at !== undefined) {
        if (releaseRedirectRefuses(c.dir, `lane-${c.lane}`)) continue;
        const io = realSalvageIo({ repo, preflightLaneDir: c.dir });
        scrubClaimedLaneConfig(c.dir, 'before pinned reap', { refuse: refuseLane, hidden: true, origin: repo.originUrl });
        if (releaseWorkRefuses(c.dir, `lane-${c.lane}`, undefined, {
          io, key: repo.originUrl ? `${repo.name}\0${repo.originUrl}` : null, url: repo.originUrl || null,
        }, { discard: false, setExitCode: false })) continue;
        if (resetPinnedLaneForRelease(repo, c.dir, c.lease, { discard: false })) continue;
      }
      if (!takeMarkerIf(c.dir, (moved) => sameStaleLease(moved, c.lease, ttlMs), c.lane)) continue;
      // #3383 — record the reap in the lane-history ledger (best-effort, after the marker is confirmed ours to drop).
      appendLaneHistory(c.dir, laneHistoryEntry({
        event: 'reap', session: c.lease?.session, ownerSession: c.lease?.ownerSession || null,
        holder: laneHolderSlug(c.lease), item: itemNumFromSession(c.lease?.session), reason: c.reason,
      }));
      journalLaneEvent(c.dir, {
        action: 'reap', reason: c.reason, before: laneStateSnapshot(c.dir, `origin/${repo.branch}`),
        leaseSession: c.lease?.session, leaseOwnerSession: c.lease?.ownerSession || undefined,
      });
      journalLaneEvent(c.dir, { action: 'lease-expire', reason: `acquire reap: ${c.reason}`, leaseSession: c.lease?.session });
      unmapLanes(repo, [c.lane]); // a reaped ghost no longer renders its dead item (#2139)
      log(`  reaped lane-${c.lane} before acquire (${c.reason}; was ${describeLease(c.lease)}) — ghost lease reclaimed (#2748)`);
      reaped.push(c.lane);
    } catch { /* best-effort — a failed reclaim just leaves the lane held (acquire falls through to the next free lane) */ }
  }
  return reaped;
}

/**
 * #3383 — after an acquire's reset, drop the previous holder's verify marker unless it is for the commit the reset
 * landed on ({@link keepMarkerAfterReset}). Without this a new holder's first `verify-lane.mjs` run refused to start
 * over a stranger's terminal record. Best-effort: a failure here never fails the acquire.
 */
function clearForeignVerifyMarker(dir) {
  try {
    const gitDir = join(dir, '.git');
    // Reuse the journal's spawn-free HEAD reader so the config scrub fits acquire's git-spawn budget.
    const head = laneHead(dir);
    if (!head) return; // preserve the marker when HEAD cannot be resolved
    if (!keepMarkerAfterReset(readVerifyMarker(gitDir), head)) rmSync(join(gitDir, VERIFY_FILENAME), { force: true });
  } catch { /* advisory */ }
}

/**
 * xbdixjc — ask the lane hold rule whether `action` may run on this lane. Returns null when allowed, else the
 * refusing verdict (already logged and journalled as `hold-refused`, once per unchanged state). A lane whose fixer
 * is parked awaiting verify, whose verify is running, or that holds a verified unpushed commit is never released,
 * reset, removed or reclaimed by anyone but its holder — not by the reaper, not by acquire, trim or reclaim.
 */
function laneHoldRefuses(dir, action, { byHolder = false, unpushed } = {}) {
  const verdict = checkLaneHold(dir, { action, byHolder, unpushed });
  if (verdict.allowed) return null;
  const n = /lane-(\d+)$/.exec(dir)?.[1] ?? '?';
  log(`  lane-${n}: ${action} REFUSED — ${verdict.reason}`);
  if (action === 'release') log(`    (only the holder may release this lane: pass --session=<the lease's session or its minted holder slug>)`);
  journalLaneEvent(dir, {
    action: 'hold-refused', reason: `${action} refused — ${verdict.reason}`, loud: true,
    ...laneHoldJournalFields(verdict),
  }, { unlessRepeat: true });
  return verdict;
}

/**
 * #3383 — undo a claim that the acquire then refused: put back the lease that was there before when it was a live one
 * (a holder re-acquiring its own lane keeps its hold), otherwise remove the lease the claim just wrote.
 */
function restoreLeaseAfterRefusedClaim(dir, preExisting) {
  try {
    if (preExisting && !isLeaseStale(preExisting, Date.now(), ttlMsFromFlags())) writeLeaseAtomic(LEASE_MARKER(dir), JSON.stringify(preExisting, null, 2) + '\n');
    // journal-exempt: drops only the claim THIS refused acquire just wrote — the lane never changed hands.
    else withLaneLeaseMutation(LEASE_MARKER(dir), () => rmSync(LEASE_MARKER(dir), { force: true }));
  } catch (error) {
    if (error.code === 'ELEASEMUTATIONRELEASE') throw error;
    /* the refusal still stands; a stale lease ages out on its own */
  }
}

/**
 * Landing-freeze fix (lane-leftover-reclaim) — logs the commit(s) a patch-equivalence-based reclaim is about
 * to drop. Only ever called once `provablyPushed` (or an operator's explicit `--force`) already cleared this
 * lane, so nothing here is a NEW decision — it exists purely so the reclaim is auditable after the fact, the
 * same way every other destructive step in this file logs what it is about to do. Best-effort: a `git log`
 * failure never blocks the reclaim itself, it just means fewer details in the log line.
 * @param {string} dir
 * @param {string} branch
 * @param {number} n
 */
const RECLAIM_LOG_MAX_COMMITS = 20;
function logReclaimedAheadCommits(dir, branch, n) {
  const out = tryGit(['log', '--oneline', `refs/remotes/origin/${branch}..HEAD`], dir);
  const lines = out ? out.split('\n').filter(Boolean) : [];
  if (lines.length === 0) return;
  log(
    `  lane-${n}: reclaiming ${lines.length} local commit(s), already patch-equivalent to work pushed elsewhere ` +
      `(no unique content — safe to drop):`,
  );
  // Bounded listing: the journal's `headBefore` (and the line below) keep the whole set recoverable.
  for (const line of lines.slice(0, RECLAIM_LOG_MAX_COMMITS)) log(`    ${line}`);
  if (lines.length > RECLAIM_LOG_MAX_COMMITS) {
    const head = tryGit(['rev-parse', 'HEAD'], dir) || 'HEAD';
    log(`    … and ${lines.length - RECLAIM_LOG_MAX_COMMITS} more (full list: git log --oneline origin/${branch}..${head})`);
  }
}

/**
 * #3407 — land a JUST-CLAIMED lane on `origin/<branch>` (or `--base`) and ready its deps, exactly as a
 * provisioned lane would be. Extracted out of `cmdAcquire` so BOTH claim paths can share one implementation
 * while handling a failure here differently: explicit-lane (its only caller before this split) still fails
 * the whole command outright (the caller named that lane); auto-pick calls this INLINE inside its own picking
 * loop and falls through to the next candidate on a throw instead, per this card's own fix item 2 — a
 * requester never sees "no free lane" just because the FIRST candidate it happened to win failed to provision,
 * as long as another one is still available. THROWS (never `fail()`s directly) so either caller decides its
 * own recovery — the lease this claim wrote is REALLY THERE regardless of which path calls this, so the THROW
 * is what lets a caller roll it back before deciding whether to retry or give up.
 * @param {object} repo
 * @param {number} chosen - the lane number this claim already won
 * @param {boolean} targetWasReserved - skip the reset entirely (an idempotent re-reserve)
 * @returns {string} the lane's directory
 */
/** #4370 — the pre-reset state `provisionClaimedLane` found, per lane, so `cmdAcquire`'s own journal line can
 *  report HEAD before→after across the whole acquire (one process only ever acquires one lane). */
const acquireResetSnapshots = new Map();

const HIDING_SETTING = 'a setting of the lane can hide work';
const PROGRAM_SETTING = 'a filter or hook setting could not be removed, or one that steers the fetch';
const SETTINGS_NOT_LISTED = 'its settings could not be listed';
/** Marks a refusal whose cause is the machine: the lane is not used, and it is not counted as the lane's fault. */
const HOST_FAILED = Object.freeze({ laneLocalRefusal: false, hostFailed: true });
const OTHER_ORIGIN = 'the pool\'s origin address and fetch lines cannot be written into the lane';
const FOREIGN_GIT_DIR = 'its .git is not a folder of its own';

/** The git folders this command has gone through from end to end and found to be the lane's own. */
const WALKED_GIT_DIRS = new Set();

/** The first thing in the git folder `own` that is not that folder's own, or null: a link, a file with a second name, or a
 *  part that cannot be read. Git writes through a link inside just as well. Refs and their logs are looked at whole, the
 *  rest `levels` deep. In an object folder a file may have a second name, since a local clone shares objects that way,
 *  and no file of git's starts with a dot. A folder that cannot be entered leads nowhere: git cannot write through it
 *  either, and the checks of the refs name it. Under `logs` it counts all the same. What is gone by the time it is
 *  looked at does not count. */
function leadsOut(own, levels = Infinity) {
  const under = (path, folder) => path === folder || path.startsWith(`${folder}${sep}`);
  const refs = join(own, 'refs');
  const objects = (folder) => under(folder, join(own, 'objects'))
    || (under(folder, join(own, 'modules')) && `${folder}${sep}`.includes(`${sep}objects${sep}`));
  const enters = (folder) => { try { accessSync(folder, fsConstants.X_OK); return true; } catch { return false; } };
  const first = (folder, depth) => {
    let entries;
    try { entries = readdirSync(folder, { withFileTypes: true }); } catch (e) {
      return e?.code === 'ENOENT' || (folder !== own && !under(folder, join(own, 'logs')) && !enters(folder)) ? null : { path: folder, link: false };
    }
    const shared = objects(folder);
    for (const entry of entries) {
      const path = join(folder, entry.name);
      if (entry.isSymbolicLink()) return { path, link: true };
      let found = null;
      if (entry.isDirectory()) {
        if (depth > 1) found = first(path, ['refs', 'logs'].includes(entry.name) ? Infinity : depth - 1);
      } else if (!shared && !entry.name.startsWith('.')) {
        try { if (lstatSync(path).nlink > 1) found = { path, link: false, secondName: true }; } catch (e) { found = e?.code === 'ENOENT' ? null : { path, link: false }; }
      }
      if (found) return found;
    }
    return null;
  };
  // Open the same paths Git opens: the filesystem may resolve refs/logs to a
  // different spelling than readdir reports (including more than ASCII case).
  return first(own, levels) || first(refs, Infinity) || first(join(own, 'logs'), Infinity);
}

/** Why no git command may run in `dir`: it is a lane or a sibling clone of a pool, and it is a link, or its `.git` is not wholly
 *  its own. A daemon's rebuild candidate (`.candidate-…`) is a linked worktree by design, and never a lane. */
export function foreignGitDir(dir) {
  if (!dir || dirname(dirname(dir)) !== POOL_ROOT || /^\.candidate-[^/]+$/.test(basename(dir))) return false;
  const own = join(dir, '.git');
  const stat = (path) => { try { return lstatSync(path); } catch (e) { return e?.code === 'ENOENT' ? null : e; } };
  // The folder itself may be a link: everything written there lands in the clone it leads to.
  if (stat(dir)?.isSymbolicLink?.()) return true;
  const git = stat(own);
  if (git === null) return false;
  if (!git.isDirectory?.() || stat(join(own, 'commondir')) !== null) return true;
  // Gone through from end to end once per command. After that every call still looks at refs and their logs whole and
  // at the rest two levels deep, since Git writes through a link inside just as well. A watch goes through all of it on
  // each pass.
  if (leadsOut(own, WALKED_GIT_DIRS.has(dir) ? 2 : Infinity)) return true;
  if (!flags.watch) WALKED_GIT_DIRS.add(dir);
  return false;
}

function refuseForeignGitDir(dir) {
  if (foreignGitDir(dir)) refuseLane(dir, FOREIGN_GIT_DIR);
}

/** Before a fetch: the lane gets the pool's own origin address and the standard fetch lines. True when written. */
function restorePoolOrigin(dir, listing, origin, refuse) {
  const fetchLines = [LANE_DEFAULT_FETCH, LANE_OPS_NEGATIVE_FETCH];
  const drift = originDrift(listing, { dir, origin, fetchLines });
  if (!drift.address && !drift.mapping) return false;
  try {
    if (drift.address) git(['config', '--local', '--replace-all', 'remote.origin.url', poolAddress(origin)], dir);
    if (drift.mapping) {
      git(['config', '--local', '--replace-all', 'remote.origin.fetch', fetchLines[0]], dir);
      git(['config', '--local', '--add', 'remote.origin.fetch', fetchLines[1]], dir);
    }
  } catch { /* what did not get written is seen below */ }
  const written = laneConfigListing(dir);
  const left = written === null ? drift : originDrift(written, { dir, origin, fetchLines });
  if (left.address || left.mapping) refuse(dir, OTHER_ORIGIN, { otherOrigin: left.address });
  else log(`  ${basename(dir)}: wrote the pool's origin ${drift.address ? 'address' : 'fetch lines'} back`);
  return true;
}

/** The commit of `origin/<branch>` when the last fetch in `dir` brought it as it stands now, else null. A ref it did
 *  not bring is not used. The caller goes to that commit, not to the name, so a ref moved after this is not followed. */
function broughtByFetch(dir, branch) {
  const tip = tryGit(['rev-parse', '--verify', '--quiet', `refs/remotes/origin/${branch}`], dir);
  let brought = '';
  try { brought = readFileSync(join(dir, '.git', 'FETCH_HEAD'), 'utf8'); } catch { return null; }
  const listed = !!tip && brought.split('\n').some((line) => line.startsWith(`${tip}\t`) && line.includes(`\tbranch '${branch}' of `));
  return listed ? tip : null;
}
/** A branch made or moved to a commit id keeps following origin, as one moved to `origin/<branch>` does. */
export const followOrigin = (dir, branch) => tryGit(['branch', '--quiet', `--set-upstream-to=origin/${branch}`, branch], dir);
const notBrought = (branch) => `origin/${branch} is not what this fetch brought from the pool's origin`;

/** For a reset to what the lane already remembers, after no fetch of its own. This fetch moves no ref of the lane,
 *  and the remembered origin/<branch> must be part of what it brought. null, or why the lane is not reset. */
function fetchBeforeReset(repo, dir) {
  const fetch = ['fetch', '--quiet', '--no-tags', '--refmap=', 'origin', `refs/heads/${repo.branch}`];
  try {
    retryTransientGit(() => git(fetch, dir, { timeout: NETWORK_GIT_TIMEOUT_MS }), { attempts: FETCH_LOCK_RETRY_ATTEMPTS, baseMs: FETCH_LOCK_RETRY_BASE_MS });
  } catch { return 'origin cannot be fetched'; }
  return notPartOfFetch(repo, dir);
}

/** The check of {@link fetchBeforeReset} on its own, for right before the reset: local, no network. */
function notPartOfFetch(repo, dir) {
  // Asked without the files with which a lane can give a commit other parents.
  const part = releaseEvidenceGit(['merge-base', '--is-ancestor', `refs/remotes/origin/${repo.branch}`, 'FETCH_HEAD'], dir);
  return part === null ? notBrought(repo.branch) : null;
}

/** The lane's own settings with their scope, or null when they cannot be read. */
const laneConfigListing = (dir) => releaseEvidenceGit(['config', '--show-scope', '--list', '--includes', '-z'], dir);

/** Is there a setting under which git can report less than the lane holds? An unreadable listing counts. */
function laneMayHideWork(dir) {
  const listing = laneConfigListing(dir);
  return listing === null || hidingLaneSettings(listing).length > 0;
}

/** Refusal for a lane that acquire must not use: auto-pick moves on to the next one. */
function refuseLane(dir, why, more) {
  throw Object.assign(new Error(`${basename(dir)}: ${why} — not used`), { safetyRefusal: true, laneLocalRefusal: true }, more);
}

/** `refuse` is for a caller about to write files. It is told when the lane's settings could not be listed, when a
 *  filter, a hook, a setting that steers a fetch or one that does not belong in a lane stayed behind, when the lane
 *  names another work tree, holds a nested repository or cannot be given the pool's origin, and with `hidden` also
 *  when a setting can hide work. A listing that fails is made once more; if the machine is what failed, the refusal
 *  is not counted as the lane's fault. Without `refuse` the lane is only cleaned. */
function scrubClaimedLaneConfig(dir, reason, { refuse, hidden = false, origin } = {}) {
  WALKED_GIT_DIRS.delete(dir); // looked at afresh: a fetch of this command may have had time to change the folder
  if (foreignGitDir(dir)) {
    if (refuse) return refuse(dir, FOREIGN_GIT_DIR);
    refuseForeignGitDir(dir);
  }
  let dietConfig, listing = null, nested = null;
  // Reuse an unchanged scrub read for the next fetch. Removing an include can also remove diet settings.
  const scrub = () => scrubRiskyLaneConfig(dir, { log, strict: !!refuse, onConfig: (output) => { listing = output; dietConfig = laneDietConfigState(output); } });
  let { removed, kept, listError } = scrub();
  // One failed listing can come from a busy machine, and nothing was cleaned: list and clean once more.
  if (refuse && listing === null) ({ removed, kept, listError } = scrub());
  if (refuse) {
    // Look again only when there was something to clean.
    const after = removed.length || kept.length ? laneConfigListing(dir) : listing;
    if (listing === null) {
      refuse(dir, SETTINGS_NOT_LISTED, failedForTheHost(listError) ? HOST_FAILED : { settingsUnreadable: true });
    } else if (after === null) refuse(dir, SETTINGS_NOT_LISTED, HOST_FAILED);
    else if (namesLanePrograms(after)) {
      // A setting on no list stayed as it was: it is named, without its value, so that a person can look.
      const unknown = unknownLaneSettings(after);
      refuse(dir, unknown.length ? `it has a setting that is not on the list for a lane (${unknown.join(', ')})` : PROGRAM_SETTING);
    }
    // Another work tree is never worked on, `--force` or not: it may be another lane's.
    else if (hidingLaneSettings(listing).some((key) => /^core\.worktree$/i.test(key))) refuse(dir, HIDING_SETTING);
    else if (hidden && (hidingLaneSettings(listing).length || hidingLaneSettings(after).length)) refuse(dir, HIDING_SETTING);
    // A reset or checkout in a lane with a nested repository is never run, `--force` or not.
    else if ((nested = nestedRepositoryReason(nestedRepositoryState(dir, LANE_GIT_ENV)))) refuse(dir, nested);
    else if (origin && restorePoolOrigin(dir, after || listing, origin, refuse)) dietConfig = undefined;
  }
  // A lane config key can embed a credentialed URL (url.<base>.insteadOf, http.<url>.*): journal it redacted.
  if (removed.length) {
    journalLaneEvent(dir, { action: 'config-scrub', removed: removed.map(redactUrlCredentials), kept: kept.map(redactUrlCredentials), reason });
  }
  return removed.length ? undefined : dietConfig;
}

function provisionClaimedLane(repo, chosen, targetWasReserved, { beforeDestructiveStep = () => {}, beforeFetch = () => {}, beforeReset = () => {} } = {}) {
  const dir = laneDir(repo, chosen);
  const dietConfig = scrubClaimedLaneConfig(dir, 'before acquire hand-out', { refuse: refuseLane, hidden: !flags.force, origin: repo.originUrl });
  if (!flags['no-reset'] && !targetWasReserved) {
    // xj1vryw — this process just WON the lane's lease, so it may repair it: a corrupt clone (broken index, missing
    // object, dangling ref) is healed or quarantined + re-provisioned here, so acquire hands out a healthy lane.
    // LAZY on purpose: the health probe costs ~6 git spawns, so a healthy lane (the common case) never pays for it —
    // it runs only once the fetch or the pre-reset checks below actually fail with a corruption-shaped error.
    const fetchForReset = (config) => {
      try {
        return fetchOriginHealing(repo, chosen, { allowReclone: true, dietConfig: config });
      } catch (e) {
        // A missing explicitly mapped ref can abort fetch before the containment re-check.
        // Preserve the cause and refuse the reset just as when fresh refs provide no proof.
        throw new Error(`lane-${chosen} is no longer provably safe to reset: origin fetch failed (${msgOf(e).trim()})`, { cause: e });
      }
    };
    // Local-only (no network) readability check of the preservation evidence before the ordinary fetch moves tracking
    // refs; the fresh post-fetch pre-reset guard (`beforeReset`) still decides whether to reset.
    beforeFetch();
    let fetchedSpecs = fetchForReset(dietConfig);
    const repairUnhealthyClone = () => {
      refuseForeignGitDir(dir); // asked before any repair: the repair runs its own git
      let health = diagnoseLane(dir);
      if (!health.ok) {
        log(`  ⚠ lane-${chosen}: unhealthy clone (${health.problems.join('; ')}) — healing`);
        healLaneRefs(dir, { log });
        health = diagnoseLane(dir);
        if (!health.ok) recloneLane(repo, chosen, health.problems.join('; '));
      }
      fetchedSpecs = fetchForReset();
    };
    const resetToBase = () => {
    // #2924 — re-verify containment on FRESH post-fetch remote-tracking refs, immediately before the
    // destructive reset below. Whatever proved this lane safe to reset — auto-pick's cached-scan candidate
    // check, or nothing at all before #3390's own explicit-lane guard — is up to ~30s stale by the time this line runs
    // (the merge-base fan-out, the O_EXCL claim, the fetch just above). A `lane/*` ref deleted or force-pushed
    // on origin inside that window means the earlier proof no longer holds. Network-free: the fetch above
    // refreshed eligible tracking refs; `localRemoteShas` checks the mapping before using local state.
    let reclaimAhead = false;
    if (!flags.force) {
      const { uncommitted, ahead, probeFailed, probeErrors } = laneDirtyOrAhead(dir, repo.branch);
      // #3383 — re-apply the SAME litter relaxation auto-pick's earlier cached-scan candidate check already
      // granted this lane (or that an explicit `--lane=N` acquire's own pre-claim check just granted it, just above):
      // without this, a litter-only-dirty lane picked exactly because it looked acquirable would immediately
      // fail this re-verify, one line later, on the identical litter it was already cleared for.
      const dirty = resetBlockedByProbe({ dirty: litterAdjustedDirty(dir, uncommitted > 0), probeFailed }); // a failed probe is unknown, never clean
      const provablyPushed = ahead === 0 || aheadIsProvablyPushed(dir, localRemoteShas(dir, fetchedSpecs), repo.branch);
      if (dirty || !provablyPushed) {
        // #3407 — THROWS (was `fail()`, uncatchable) so a caller can restore/drop this claim's lease — and, on
        // auto-pick, fall through to the next candidate — before the process actually exits.
        const refusal = new Error(
          `lane-${chosen} is no longer provably safe to reset as of this fetch (${uncommitted} uncommitted, ` +
            `${ahead} ahead, provably-pushed=${provablyPushed}) — ` +
            (probeFailed
              ? `probe failed: ${probeErrors.map(({ probe, error }) => `${probe}: ${error}`.replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, ' ')).join('; ')}. `
              : `a ref its earlier containment proof relied on may have been deleted or force-pushed in the window since (#2924). `) +
            `Use --force to proceed anyway, ` +
            `or investigate/salvage the tree first.`,
        );
        refusal.safetyRefusal = true; // probe stderr is evidence, not a corruption signal: never repair/reclone on it
        throw refusal;
      }
      // Landing-freeze fix (lane-leftover-reclaim) — a reclaim reached ONLY via the patch-equivalence
      // relaxation just above (never via a genuinely clean lane, where `ahead` is already 0) drops real local
      // commits, even though none of them carry unique content. Log exactly what is being dropped, same spirit
      // as every other destructive step in this file, so the reclaim is auditable after the fact rather than a
      // silent disappearance — shared by BOTH claim routes (explicit `--lane=N` and auto-pick), since both
      // funnel through this one reset. Logged only AFTER every refusal below (bad --base, lane-hold) has passed,
      // right before the reset: a held lane that is then NOT reset must never print "reclaiming … safe to drop"
      // (live 2026-11-01: that line was all the rebuild smoke saw of a hold refusal on lane-33).
      reclaimAhead = ahead > 0;
      // The checkout below writes over files, also over ones that status does not list.
      const unseen = unseenContent(dir);
      // Only a file really found is this lane's own fault. A comparison that fails parks nothing and grows nothing.
      if (unseen) {
        const refusal = unseen.found ? `lane-${chosen} is no longer provably safe to reset` : `lane-${chosen} was not reset`;
        throw Object.assign(new Error(`${refusal}: ${unseen.reason}`), { safetyRefusal: true, laneLocalRefusal: unseen.found });
      }
    }
    const fetched = flags.base ? null : broughtByFetch(dir, repo.branch);
    if (!flags.base && !fetched) refuseLane(dir, notBrought(repo.branch), { safetyRefusal: true });
    const baseRef = flags.base ? resolveBaseRef(dir, flags.base, chosen) : `refs/remotes/origin/${repo.branch}`;
    // #2419 — `checkout -B <branch> <baseRef>`, NOT `reset --hard <baseRef>`. A bare reset moves whatever
    // branch HEAD happens to be attached to (it does not touch which branch that is), so a lane left
    // attached to a STRAY `lane/*` tip (a leftover from an earlier rebase-drop or a manual checkout — #2419's
    // primary cause) stayed attached to that stray branch forever after, just with fresher content. Every
    // downstream reader that assumes a lane sits on `repo.branch` (e.g. the drain's post-land `pull --ff-only`,
    // which needs an attached branch WITH an upstream) then silently no-ops or numbers off the wrong parent.
    // `checkout -B` creates-or-resets `repo.branch` (e.g. `main`) to `baseRef` AND checks it out in the same
    // atomic step, so every reset/acquire always leaves the lane on its own well-known local branch — never a
    // stray one — closing the strand at its source rather than only papering over it downstream. `--force` is
    // REQUIRED here (pre-PR review catch, #2419): unlike `reset --hard`, a bare `checkout -B` still runs the
    // ordinary safe-checkout tree-merge and REFUSES ("local changes would be overwritten by checkout") on a
    // dirty tracked-file conflict — reproduced live against a scratch repo. `acquire` has never gated this
    // reset on tree cleanliness (unlike `refreshLane`'s explicit `laneDirtyOrAhead` guard) — it must
    // unconditionally reclaim a lane regardless of stray edits left by a prior crashed/interrupted session, so
    // `--force` restores that same never-refuses guarantee `reset --hard` always gave it.
    const before = laneStateSnapshot(dir, `origin/${repo.branch}`);
    // xbdixjc — the hold rule, on the fresh pre-reset snapshot. THROWS like the containment re-check above, so
    // auto-pick restores the claim and moves to the next lane; `--force` does not override it.
    const held = laneHoldRefuses(dir, 'reset', { unpushed: before.unpushed ?? undefined });
    if (held) throw Object.assign(new Error(`lane-${chosen} is held — ${held.reason}; not reset (pick another lane)`), { laneHoldRefusal: true });
    // Acquire's all-branches/HEAD/stash unpushed-work guard runs here, AFTER the #2924 fresh-fetch re-verify and
    // the hold rule, so those older refusals keep their own wording and fetch evidence; THROWS like them.
    beforeReset(() => localRemoteShas(dir, fetchedSpecs));
    acquireResetSnapshots.set(chosen, before);
    if (reclaimAhead) logReclaimedAheadCommits(dir, repo.branch, chosen);
    beforeDestructiveStep();
    // The lane's settings are read again right before the checkout: they may have changed since the fetch.
    scrubClaimedLaneConfig(dir, 'before acquire reset', { refuse: refuseLane, hidden: !flags.force });
    // A pinned acquisition never authorizes discarding ignored local configuration,
    // including when the preparatory integration-branch checkout tracks that path.
    git(['checkout', '-B', repo.branch, fetched || baseRef, '--quiet', flags.at !== undefined ? '--no-overwrite-ignore' : '--force'], dir);
    if (fetched && followOrigin(dir, repo.branch) === null) refuseLane(dir, 'origin tracking could not be restored');
    beforeDestructiveStep();
    git(['clean', '-fd', '--quiet'], dir);
      return { before, baseRef };
    };
    let reset;
    try {
      reset = resetToBase();
    } catch (e) {
      if (e?.safetyRefusal || !looksLikeCorruption(msgOf(e))) throw e;
      healSharedStoreFor(repo, e);
      repairUnhealthyClone();
      reset = resetToBase();
    }
    const { before, baseRef } = reset;
    // #4370 — the reset gets its own journal line NOW (a later deps/registry failure must not lose it).
    journalLaneEvent(dir, {
      action: 'acquire-reset', before, headAfter: laneHead(dir),
      reason: `acquire → ${baseRef}${flags.force ? ' (--force)' : ''}`, session: flags.session || process.env.LANE_SESSION || undefined,
      loud: before.unpushed ? true : undefined,
    });
    // Cleanup failures reach claim rollback after journalling, outside the corruption retry.
    cleanIgnoredBuildOutput(dir);
    unmapLanes(repo, [chosen]); // a reset lane no longer renders its old item (#2139)
    clearForeignVerifyMarker(dir);
  }
  writeLaneEnv(repo, chosen);
  writeLaneClaudeSettings(repo, chosen);
  if (!flags['no-install']) ensureDeps(dir);
  return dir;
}

// Event-driven free-lane-list refresh (acquire/release/trim): see free-lane-list.mjs#touchFreeLaneList.
const touchFreeList = (repo, lane, free) => touchFreeLaneList({
  path: resolveFreeLaneListPath({ repoName: repo.name, poolDir: repo.poolDir }), repoName: repo.name, poolDir: repo.poolDir, lane, free,
});

async function cmdAcquire(repo) {
  const selfLane = ownLaneNumber(resolveReal(process.cwd()), resolveReal(repo.poolDir), sep);
  if (repo.launchLane && selfLane !== null && Number(flags.lane) === selfLane) {
    fail(`acquire --lane=${selfLane}: lane-${selfLane} is the lane this acquire runs from`);
  }
  const assertExpectedHolder = (dir) => {
    if (flags['expect-holder'] === undefined) return;
    const expected = flags['expect-holder'];
    const current = readLease(dir)?.holder;
    if (typeof expected !== 'string' || !expected || current !== expected) {
      fail(`${basename(dir)}: expected lease holder ${expected}, found ${current || 'no lease holder'} — refusing acquire; inspect the current lease before retrying.`);
    }
  };
  if (flags['holder-pid'] !== undefined
    && !(/^[1-9]\d*$/.test(String(flags['holder-pid'])) && Number.isSafeInteger(Number(flags['holder-pid'])))) {
    fail('--holder-pid requires the process number of the process that will work in the lane');
  }
  if (flags['expect-holder'] !== undefined) {
    if (flags.lane === undefined) fail('--expect-holder requires an explicit --lane=N');
    assertExpectedHolder(laneDir(repo, Number(flags.lane)));
  }
  // #2386 — `--base` and `--no-reset` are mutually exclusive: `--base=<ref>` means "reset this clone to <ref>",
  // and `--no-reset` skips the reset entirely. Honoring both would skip the reset yet still report the base as
  // applied (log line + JSON `base`), so an orchestrator stacking a serial batch would believe the lane sits on
  // the predecessor tip when HEAD was never moved. Reject the combo BEFORE claiming any lane (touches nothing) —
  // failing loud beats silently misreporting for a primitive other automation trusts.
  if (flags.purpose === 'conveyor-prepare-item' && (flags.at !== undefined || flags['no-reset'] || flags.reserve || (flags.base && flags.base !== 'origin/main'))) {
    fail('prepare-item requires a fresh origin/main lane; no --at, alternate base, reservation, or --no-reset');
  }
  if (flags.base && flags['no-reset']) {
    fail(`--base=${flags.base} and --no-reset are mutually exclusive: --base resets the clone to that ref, which --no-reset would skip. Pass one or the other.`);
  }
  // --branch=main is routine pool configuration: keep its scan network-free and bounded.
  // The ordinary fetch still verifies origin/main before reset. Alternate integration
  // branches need this early existence check so a typo cannot send acquire through the pool.
  if (flags.branch !== undefined && flags.branch !== 'main' && flags.at === undefined) {
    if (typeof flags.branch !== 'string') fail('--branch requires a valid branch name');
    try { git(['check-ref-format', `refs/heads/${flags.branch}`], tmpdir()); }
    catch { fail('--branch requires a valid branch name'); }
    const probe = liveRemoteBranchProbe(repo, flags.branch);
    if (!probe.ok) {
      fail(`acquire --branch=${flags.branch}: could not check origin for ${flags.branch} (ls-remote failed); nothing was touched, retry`);
    }
    if (!probe.exists) {
      fail(`acquire --branch=${flags.branch}: origin has no branch ${flags.branch}. --branch on acquire means "reset the lane to origin/${flags.branch}", so ${flags.branch} must already be pushed. To start a new branch: acquire without --branch, then git checkout -b ${flags.branch} in the lane.`);
    }
  }
  // #2350 — `--reserve` mints a PERMANENT reserved lane, which must be a SPECIFIC, known slot (the dedicated
  // memory-lane), never an auto-picked one — permanently reserving whichever lane happens to be free would be
  // a footgun. Require an explicit `--lane=N` (and a `--session` so the reserved hold has a stable, human-named
  // owner) before anything is claimed.
  if (flags.reserve && flags.lane === undefined) {
    fail('--reserve requires an explicit --lane=N (a permanent reserved lane is a specific, known slot — never auto-picked)');
  }
  if (flags['exact-ttl']) {
    const ttlMinutes = Number(flags['ttl-minutes'] ?? DEFAULT_LEASE_TTL_MINUTES);
    if (!Number.isFinite(ttlMinutes) || ttlMinutes <= 0) {
      fail('--exact-ttl requires --ttl-minutes to be a finite number greater than 0');
    }
  }
  if (!flags.reserve && !flags['exact-ttl'] && ttlMinutesFromFlags() < DEFAULT_LEASE_TTL_MINUTES) {
    log(`  WARNING acquire: --ttl-minutes=${ttlMinutesFromFlags()} raised to ${DEFAULT_LEASE_TTL_MINUTES}; use --exact-ttl for deliberate short leases`);
    flags['ttl-minutes'] = DEFAULT_LEASE_TTL_MINUTES;
  }
  const session = defaultSession();
  const nowMs = Date.now();
  const ttlMs = ttlMsFromFlags();
  // #2748 — REAPER BACKSTOP, native to acquire. BEFORE selecting a lane, reclaim any PROVABLY-DEAD ghost lease
  // in this pool — a lease whose item has merged/resolved, or whose PR is merged/closed — so a finished-but-
  // -unreleased lane (a dead agent's lingering lease that the drain's release-on-land could NOT clear, because
  // no land event ever fired for it) never blocks a fresh dispatch. This makes the pool ACT on the exact ghost
  // the conveyor board's health scan only FLAGS (#2616/#2700). Best-effort; `--no-reap` opts out (tests).
  reapDeadLeasesInPool(repo, nowMs, ttlMs);
  // #2560 — the ADVISORY predicted file-scope this acquire declares (empty when no `--scope`). Persisted into the
  // marker (via tryClaimLane) AND used for the strictly-non-blocking overlap warning below. It NEVER gates.
  const declaredScope = parseScopeFlag(flags.scope);
  const lanes = existingLanes(repo);
  // #3627 follow-up (secondary finding) — name the RESOLVED pool root in the failure: a caller whose cwd sits
  // outside the expected workspace root (e.g. a scratch clone) silently resolves `repo.poolDir` to an empty or
  // wrong location, and "no lanes provisioned" alone gives no way to tell "never provisioned" apart from
  // "looking in the wrong place" (the latter is fixed with `LANE_POOL_ROOT`, but only once it's diagnosable).
  if (lanes.length === 0) fail(`no lanes provisioned for "${repo.name}" under ${repo.poolDir} — run \`provision --count=N\` first (if this pool root looks wrong, see LANE_POOL_ROOT)`);

  let chosen = null;
  // #2350 — was the explicitly-targeted lane ALREADY reserved before this acquire? Captured pre-claim so the
  // reset path below can be skipped for an idempotent re-reserve (never `reset --hard` an already-populated
  // memory lane out from under itself).
  let targetWasReserved = false;
  // #2997 — the per-holder slug this acquire minted, reported back to the acquirer below. It is the ONLY thing
  // that distinguishes this holder from a sibling agent of the same session, so the acquirer must receive it.
  let holderSlug = null;
  // #3407 — what a LATER refusal (past the claim) should restore: the explicit-lane path fills this with the
  // lease that was there before (a live re-acquire of our own hold must survive a later refusal); auto-pick
  // never re-acquires a live lease, so a refusal there has nothing to restore — just
  // drop the lease this claim just wrote. One shared variable so the single rollback below (after the reset/
  // deps block) doesn't need to know which path chose the lane.
  let preClaimLease = null;
  if (flags.lane !== undefined) {
    // Explicit lane: honor it or fail loudly (don't silently divert to another).
    const n = Number(flags.lane);
    const dir = laneDir(repo, n);
    if (!existsSync(dir)) fail(`lane-${n} does not exist (${dir})`);
    const quarantine = historyQuarantine(repo, n);
    if (quarantine) fail(`lane-${n} QUARANTINED: ${quarantine.reason}; host-wide git failures auto-clear on the next acquire/reclaim once git works; for real history corruption, inspect/repair history, then remove ${historyQuarantinePath(repo, n)} manually`);
    // #2350 — a RESERVED lane is off-limits to an ordinary acquire, INCLUDING the OWNING session's own plain
    // re-acquire. Without this pre-claim guard, `tryClaimLane`'s `leaseOwnedBy` self-refresh would rewrite the
    // marker as an ordinary (non-reserved) lease and then the reset path below would `reset --hard` the lane —
    // silently un-reserving it and WIPING the memory it exists to hold (the exact footgun #2350 prevents).
    // Only `--reserve` may touch a reserved lane (an idempotent re-reserve, which keeps `reserved:true`).
    const preExisting = readLease(dir);
    assertExpectedHolder(dir);
    preClaimLease = preExisting;
    if (isReservedLease(preExisting)) {
      if (!flags.reserve) {
        fail(
          `lane-${n} holds a ${describeLease(preExisting)} lease — a PERMANENT reserved lane, off-limits to acquire. ` +
            `Un-reserve it first (\`release --lane=${n} --release-reserved\`) if you truly mean to reclaim it, or pick another lane.`,
        );
      }
      targetWasReserved = true; // an idempotent re-reserve — skip the reset so accrued content survives
    }
    holderSlug = tryClaimLane(dir, session, nowMs, ttlMs, { allowReacquire: true });
    if (!holderSlug) {
      const lease = readLease(dir);
      // #2350 — a RESERVED (permanent) lane is off-limits to an ordinary acquire; point at the deliberate
      // un-reserve (`release --release-reserved`), NOT `release --force` (which never drops a reserved lease).
      if (isReservedLease(lease)) {
        fail(
          `lane-${n} holds a ${describeLease(lease)} lease — a PERMANENT reserved lane, off-limits to acquire. ` +
            `Un-reserve it first (\`release --lane=${n} --release-reserved\`) if you truly mean to reclaim it, or pick another lane.`,
        );
      }
      // #2337(b) — a LIVE lease hard-fails `acquire --lane=N --force` too (force never overrides a live
      // lease); point at the deliberate override (`release --force`) instead of implying --force helps.
      if (lease && !isLeaseStale(lease, nowMs, ttlMs)) {
        fail(
          `lane-${n} is ${describeLease(lease)} — a LIVE lease; --force does not override it (#2337). ` +
            `Release it first (\`release --lane=${n} --force\`), then acquire, or pick another lane.`,
        );
      }
      fail(`lane-${n} is ${describeLease(lease) || 'held'} — pick another lane`);
    }
    // The lane is claimed. Repair missing alternates NOW, before any dirty/ahead refusal below: it only adds a file, so it is
    // safe on a dirty lane, and a lane that is refused for its work still stops re-downloading the repository.
    ensureAlternatesFor(repo, n);
    // Preserve history evidence/repair/quarantine before an unknown ahead count can refuse this lane.
    // Keep this after the claim so a live foreign lease is never repaired, and roll back on failure.
    try {
      requireReadableLaneHistory(repo, n, { allowRepair: !flags['no-reset'] && !targetWasReserved });
    } catch (e) {
      restoreLeaseAfterRefusedClaim(dir, preExisting);
      fail(msgOf(e));
    }
    // #3390 — the explicit-lane path is the ONLY claim route that reaches the destructive reset below with no
    // #2267 dirty/ahead check at all: auto-pick's own candidate source (`isLaneAcquirable`, via the cached
    // scan) never selects a dirty/ahead candidate to begin with, and `refreshLane` calls `laneDirtyOrAhead`
    // explicitly, but a TTL-stale reclaim just above
    // (`tryClaimLane`'s `isLeaseStale` branch) unlinks the old marker and lets this path fall straight through
    // to `checkout -B --force` + `clean -fd`. A lease going stale (a long session, a slow multi-hour task) is
    // NOT evidence the tree holds abandoned garbage. Real incident: lane-11's lease went TTL-stale mid-epic
    // with 4 built-and-tested files sitting as uncommitted/untracked edits; this exact path silently destroyed
    // them (recovered only from Claude Code's own session transcripts, not from anything git-recoverable).
    // Skipped when the reset itself would be skipped (`--no-reset`, or the reserved-lane re-reserve path,
    // which never resets either) so this never blocks an acquire that was never going to touch the tree.
    if (!flags.force && !targetWasReserved && !flags['no-reset']) {
      const { uncommitted, ahead } = laneDirtyOrAhead(dir, repo.branch);
      // #3383 — litter-only "dirty" (known-safe agent scratch, `we:scripts/lib/lane-litter.mjs`'s allowlist)
      // must not force an explicit `--lane=N` acquire into `--force` any more than it forces auto-pick to
      // skip the lane (auto-pick applies the identical relaxation).
      const dirty = litterAdjustedDirty(dir, uncommitted > 0);
      // Landing-freeze fix (lane-leftover-reclaim) — `ahead` USED to stay the raw fact here ("#2452's
      // provably-pushed relaxation is scoped to auto-pick only"), on the reasoning that an explicit target is
      // deliberately named, so it should always demand `--force` if genuinely ahead. Live incident, 2026-09-26
      // (ci-heal-2783): a fix/ci-heal dispatch brief NAMES its lane explicitly (picked by `list --acquirable`,
      // which already applies this exact relaxation via `effectiveDirtyOrAhead`/`aheadIsProvablyPushed`) —
      // `--repo=<LANE_REPO> --lane=<LANE>` in `skills-src/conveyor/fix-agent-brief.md` /
      // `fix-agent-ci-brief.md`. That mismatch — the picker says free, the picked path demands `--force` — left
      // a dispatched session needing `--force` (denied by the auto-mode classifier as "Interfere With
      // Workloads"/"Modify Shared Resources") just to take a lane the pool's own scan already vouched for.
      // `provisionClaimedLane`'s own post-fetch re-verify (below, #2924) already applies this SAME relaxation
      // for both claim routes — this pre-claim guard was the one place still out of step. Only `ahead` is
      // relaxed here, never `dirty`: a patch-equivalent commit is PROVABLY already safe on origin (nothing is
      // lost by dropping it); uncommitted/untracked tree state has no such proof and still needs `--force`.
      const provablyPushed = ahead === 0 || aheadIsProvablyPushed(dir, localRemoteShas(dir), repo.branch);
      if (dirty || !provablyPushed) {
        // #3383 — a refusal hands the lane back: the claim above already wrote OUR lease, and leaving it would hold
        // a lane nobody is using until its TTL (found live 2026-09-24: two refused acquires held lane-1 and lane-11).
        restoreLeaseAfterRefusedClaim(dir, preExisting);
        fail(
          `lane-${n} has ${uncommitted} uncommitted change(s) and is ${ahead} commit(s) ahead of origin/${repo.branch} ` +
            `— acquire --lane=${n} would destroy that work via its reset-to-origin step. Use --force to reclaim it ` +
            `anyway (mirrors every other destructive override in this file), or investigate/salvage the tree first.`,
        );
      }
    }
    chosen = n;
  } else {
    // Auto-pick: lowest acquirable, then atomically claim; on a lost race retry the next candidate.
    //
    // #x3jmao3 — a full pool used to hard-fail on the VERY FIRST reading, no matter how momentary: live-caught
    // 2026-09-04 (PR #1908's independent review) when a background review session's own `acquire` read "42 all
    // held/dirty" and gave up instantly, even though the pool freed up again within minutes under real
    // concurrent load. Poll at ACQUIRE_POLL_MS spacing (no busy-wait) for a short bounded window:
    // 8000ms by default, configurable via LANE_POOL_ACQUIRE_DEFAULT_WAIT_MS. An explicit --wait-ms
    // overrides that default; --wait-ms=0 keeps instant-fail. A genuinely exhausted pool still fails
    // after the bound elapses with the same capacity diagnosis.
    if (flags['wait-ms'] === undefined && acquireDefaultWaitInvalid) {
      process.stderr.write(`lane-pool: invalid LANE_POOL_ACQUIRE_DEFAULT_WAIT_MS=${JSON.stringify(acquireDefaultWaitRaw)}; falling back to ${ACQUIRE_DEFAULT_WAIT_MS}ms\n`);
    }
    const waitMs = flags['wait-ms'] === undefined
      ? acquireDefaultWaitMs
      : Number.isFinite(Number(flags['wait-ms'])) ? Math.max(0, Number(flags['wait-ms'])) : 0;
    const excluded = new Set();
    const holdRefused = new Set(); // parked lanes stay excluded across poll rounds
    let sawNonHoldProvisionFailure = false; // any provision failure that is NOT a lane-hold refusal
    // The caller's OWN lane, if they are standing in one. Auto-pick skips it: acquiring resets the lane to
    // the integration branch, so returning the lane the caller is working in changes their checkout out from
    // under them (observed 2026-09-06 — a bare `acquire --purpose=review-juror` returned the driving lane).
    // Explicit self-acquire is also refused above when the implicit reference is a launching lane.
    // Pool-SCOPED (#1961 finding 3): a lane number only counts as "mine" when the cwd is inside the pool
    // being acquired from. Pure helper so the parsing is under test, not an inline regex nothing exercises.
    // #3383 — CONCURRENCY FIX, live-caught 2026-09-24: with 5 review dispatches acquiring at once, this loop
    // used to recompute `effectiveDirtyOrAhead` (a `git status` + `rev-list` + patch-equivalence probe
    // pipeline) for EVERY unleased lane, from scratch, on EVERY `ACQUIRE_POLL_MS` tick, in EACH caller — no
    // per-iteration time bound at all, so `--wait-ms=30000` bounded only the gaps BETWEEN full-pool rescans,
    // never a rescan itself. One real `acquire --wait-ms=30000` took ~6 minutes and still failed. Fixed by
    // reusing `acquirableListCached` — the exact same single-flight, cached, `--scan-timeout-ms`-bounded scan
    // `list --acquirable` already shares across concurrent callers (#xn432dz) — as the candidate SOURCE here,
    // instead of each acquirer running its own independent uncached scan. It answers with the SAME
    // `isLaneAcquirable`/`laneAcquirableInfo` verdict this loop used to compute inline per lane, so this is
    // not a laxer check, only a shared one. A cached answer can be briefly stale (up to
    // `--cache-ttl-ms`), but that costs at most a lost race on `tryClaimLane` below (excluded and retried) —
    // never a clobbered lane: the destructive reset later in this function re-verifies dirty/ahead fresh,
    // right before it touches the tree (#2924), regardless of how the candidate was found. Candidate snapshots
    // can stay cached across lease churn during contention grace, so the auto-pick claim rejects every live
    // lease, even one with the same session string.
    let grownOnce = false;
    let recoveredOnce = false;
    // #3383 (coordinator follow-up, live-caught 2026-09-24 16:25 ET) — did the MOST RECENT round's scan fail
    // to finish at all (`scanTimeout`), as opposed to finishing and genuinely finding zero candidates? These
    // read identically as "no pickable candidate this round" below, but they are NOT the same fact: 7
    // concurrent `--wait-ms=30000` review dispatches all failed reporting "60 all held/dirty" while ~13 lanes
    // were genuinely acquirable, because the shared scan itself took ~56s under load — a scan that never
    // finished is not evidence the pool is starved, so (a) the eventual failure message must say so, not
    // claim "all held/dirty", and (b) growth-on-empty (below) must refuse to fire on it — cloning MORE
    // capacity on top of an already-overloaded scan would only make the NEXT scan slower still.
    let sawScanTimeout = false;
    // #xj2k2pp — this call gave up WAITING for a DIFFERENT caller's in-flight shared scan/lock because ITS OWN
    // --wait-ms elapsed first (`acquirableListCached`'s new `callerDeadlineMs` bound) — a third fact, distinct
    // from both `sawScanTimeout` (the scan itself never finished at all) and a completed scan finding nothing
    // ("all held/dirty"): the shared scan may well be fine and about to answer for whoever ELSE is waiting on
    // it, it just didn't answer inside THIS caller's own budget. Mirrors `sawScanTimeout`'s fail-SAFE-STOP
    // (never fail-safe-GROW) rationale below — an unanswered lock is no more evidence of a starved pool than an
    // unfinished scan is.
    let sawLockContention = false;
    // #3407 — a candidate excluded because it FAILED TO PROVISION (below) is a different fact from "the scan
    // found nothing" or "every lane is genuinely held/dirty": growth-on-empty exists for the latter two, never
    // as a rescue for the former (that would silently widen this fix's own scope into the SEPARATE
    // growth-on-empty design, unreviewed here). Sticky for the rest of THIS call once any provisioning failure
    // occurs, mirroring `sawScanTimeout`'s own fail-SAFE-STOP-never-fail-safe-GROW rationale just above.
    let sawProvisionFailure = false;
    // LANE-PROVISION-HEAL — every per-lane refusal cause this call saw, repeated in the final "no free lane" error
    // (the per-lane warnings go to stderr lines callers often drop, e.g. a `tail -1` of the acquire output).
    const laneCauses = new Map();
    // Lanes refused as lane-local during THIS call, held in memory too: the disk memo is best-effort (a failed write,
    // zero TTL or expiry must never let auto-recovery salvage/reclaim a lane this very call refused).
    const refusedThisCall = new Set();
    // #xj4tewd — a wall-clock-only proof of "no poll happened" is flaky on a busy runner: plain process/git
    // overhead alone (no polling at all) can exceed one `ACQUIRE_POLL_MS` interval under load (live-caught:
    // 1030/1011/1003ms observed against a 1000ms ceiling, PRs #2596/#2634/#2643). Count actual poll
    // iterations instead — an exact, load-independent fact a test can assert on — and print it to stderr
    // ONLY when opted in (`LANE_POOL_ACQUIRE_DEBUG=1`), so this never changes stdout/stderr for any real
    // caller. `acquirePollCount === 0` is a stronger, deterministic proof that the explicit `--wait-ms=0` path
    // never sleeps at all, which is what that behavior actually guarantees — wall time can only ever be
    // evidence of it, never the fact itself.
    let acquirePollCount = 0;
    const emitAcquirePollCount = () => {
      if (process.env.LANE_POOL_ACQUIRE_DEBUG === '1') process.stderr.write(`__ACQUIRE_POLLS__=${acquirePollCount}\n`);
    };
    // #4122 — THE FREE-LANE LIST FAST PATH. `we:scripts/conveyor/lane-pool-health-watch.mjs` already walks the
    // whole pool every tick and publishes its own `list --acquirable` answer (`we:scripts/lib/free-lane-list.mjs`);
    // read it ONCE here, up front — never re-read per poll iteration, so a health-watch tick landing mid-`--wait-ms`
    // can't change which source this call is committed to partway through. `--no-free-list` (tests; an operator
    // who wants today's scan-only behavior back) or `--free-list-max-age-ms=0` skip it outright. A missing or
    // STALE (older than `--free-list-max-age-ms` / `LANE_POOL_FREE_LIST_MAX_AGE_MS`, default 10 min) list is
    // `null` here, which the loop below treats exactly like "already exhausted" — falls straight to the scan.
    let freeList = null;
    if (!flags['no-free-list'] && freeListMaxAgeMs() > 0) {
      try {
        const raw = readFreeLaneList(resolveFreeLaneListPath({ repoName: repo.name, poolDir: repo.poolDir }));
        if (raw && isFreeLaneListFresh(raw, nowMs, freeListMaxAgeMs())) freeList = raw;
      } catch { freeList = null; } // a corrupt/unreadable file is exactly "no list" — never a hard failure
    }
    // Once every candidate the list named has been tried (claimed-by-someone-else, or claimed-then-failed
    // re-verify) this flips PERMANENTLY — never re-consulted even after `excluded.clear()` below rotates through
    // the SAME static list again on a later poll tick, which would just re-try the identical dead ends until
    // `--wait-ms` ran out instead of ever reaching the scan.
    let freeListExhausted = !freeList;
    // Growth/recovery already identify the lanes they made available. After the default deadline,
    // try those candidates through the ordinary atomic claim + fresh preservation checks below,
    // without starting another full-pool scan. Explicit-wait callers retain their scan policy.
    let retryCandidateDirs = null;
    // The `--no-reset` guard's live remote heads: ONE lazy ls-remote per acquire call (only if a candidate is ahead),
    // shared by every candidate. A failed probe is an empty set, so an ahead lane then fails closed.
    let noResetRemoteShasValue = null;
    const noResetRemoteShas = () => (noResetRemoteShasValue ??= liveRemoteShas(repo));
    // The default bounds polling, not setup/reaping. Preserve explicit --wait-ms timing.
    const waitStartedAt = Date.now();
    const deadline = (flags['wait-ms'] === undefined ? waitStartedAt : nowMs) + waitMs;
    while (chosen === null) {
      // #3383 — the scan's own budget is now the FULL configured/default scan timeout (`--scan-timeout-ms` /
      // `LANE_POOL_LIST_SCAN_TIMEOUT_MS`), never shrunk to this caller's OWN remaining `--wait-ms`: the
      // original cut here tied them together, so a caller with little wait-ms left could truncate a scan a
      // DIFFERENT, longer-lived caller was relying on (the single-flight lock is pool-wide, one scan at a
      // time) — and a caller could itself inherit whichever other caller's smaller budget started the
      // in-flight scan it joined. `--wait-ms` still bounds only how long THIS acquire call may keep polling
      // for a lane to free up (the loop below), never the scan itself.
      const retryingCandidates = retryCandidateDirs !== null;
      const retryRemoteShasBox = { value: null };
      let candidateDirs = retryCandidateDirs;
      retryCandidateDirs = null;
      let usingFreeList = false;
      if (candidateDirs === null && !freeListExhausted) {
        const freeCands = freeLaneCandidates(freeList, { exclude: excluded, nowMs: Date.now(), maxAgeMs: freeListMaxAgeMs() });
        if (freeCands.length) {
          candidateDirs = freeCands.map((n) => laneDir(repo, n));
          usingFreeList = true;
        } else {
          freeListExhausted = true; // this tick's list has nothing left to offer — fall through to the scan below
        }
      }
      if (candidateDirs === null) {
        try {
          // #4122 — once the free list is missing/stale/exhausted, this is EXACTLY today's pre-#4122 candidate
          // source, unchanged: the shared, single-flight, cached full-pool scan (#xn432dz/#3383). An earlier
          // draft tried to also make this fallback stop at the first provably free lane (`limit: 1`); reverted
          // (pre-land, caught by `lane-pool-acquire-vanished-lane.test.mjs` / `lane-pool-acquire-refused-lease.
          // test.mjs` going red) because `scanAcquirable`'s `limit` early-stop is not `excluded`-aware — a
          // `limit: 1` result always names the SAME lowest-index candidate on every retry, so once that one
          // candidate is excluded (claim lost, vanished, failed #2924 re-verify) the picking loop can never
          // reach a second one from the SAME scan snapshot, exactly the fall-through those tests pin. Fixing
          // that needs `scanAcquirable` itself to accept an exclusion set, left for a follow-up card rather than
          // risking it in the fix this incident is actually blocked on.
          // #xj2k2pp — `callerDeadlineMs: deadline` is THIS call's own `--wait-ms` deadline (computed above,
          // from the poll-loop start for an omitted flag, or acquire entry for explicit --wait-ms).
          // It only bounds how long THIS call may sit out a DIFFERENT caller's in-flight scan/lock — never the
          // scan's own `scanTimeoutMs` budget when this call is the one actually running it.
          // Always allow the first scan, including an env default of zero or an exhausted free list.
          // After a poll tick, cached answers remain usable but a new scan may not start past expiry.
          // This never shortens an active scan; explicit --wait-ms retains its existing policy.
          candidateDirs = acquirableListCached(repo, { limit: null, scanTimeoutMs: listScanTimeoutMs(), cacheTtlMs: flags['no-cache'] ? 0 : listCacheTtlMs(), callerDeadlineMs: deadline, scanStartDeadlineMs: flags['wait-ms'] === undefined && acquirePollCount > 0 ? deadline : null, acceptPartial: true });
          sawScanTimeout = false;
          sawLockContention = lastListWasLockPartial; // a running scan's partial answer is NOT proof of capacity (audit)
        } catch (e) {
          // A scan that overran ITS OWN budget, or a lock-wait THIS caller gave up on at its own deadline, is
          // not a hard failure here (unlike `list --acquirable` itself) — each just means "no proven candidate
          // yet, and here is why not"; fall through to the same wait/retry/fail-at-deadline handling as "found
          // nothing free" below, so a slow tick self-heals on the next one. `sawScanTimeout`/`sawLockContention`
          // (above) are what let the eventual message/growth-refusal tell these apart from a completed scan
          // that genuinely found nothing.
          if (e && e.scanStartDeadline) {
            // No scan ran: retain the last scan's capacity evidence. Expiry must not erase a
            // completed empty result when caching is disabled/expired, nor clear timeout or
            // lock-contention refusals. Growth/recovery still recheck candidates before claiming.
            candidateDirs = [];
          } else if (e && e.lockContention) {
            candidateDirs = [];
            sawLockContention = true;
          } else if (e && e.scanTimeout) {
            candidateDirs = [];
            sawScanTimeout = true;
          } else {
            throw e;
          }
        }
      }
      const pickable = candidateDirs
        .map((d) => Number(basename(d).slice(5)))
        .filter((n) => !excluded.has(n) && !holdRefused.has(n) && n !== selfLane && !isHistoryQuarantined(repo, n) && !activeAcquireRefusal(repo, n))
        .sort((a, b) => a - b);
      for (const pick of pickable) {
        let historyChecked = false;
        if (usingFreeList || retryingCandidates) {
          // Hints can outlive their checkout. Only ENOENT proves absence; other metadata
          // errors still take the history evidence/quarantine path and block growth.
          try { lstatSync(join(laneDir(repo, pick), '.git')); } catch (e) {
            if (e.code === 'ENOENT') continue;
          }
          // Preserve the history evidence/repair/quarantine path before eligibility can skip this hint.
          const candidateNow = Date.now();
          if (leaseDisqualifiesAcquire(readLease(laneDir(repo, pick)), candidateNow, ttlMs)) continue;
          try {
            requireReadableLaneHistory(repo, pick);
            historyChecked = true;
          } catch (e) {
            log(`  lane-${pick}: ${msgOf(e)}`);
            sawProvisionFailure = true;
            sawNonHoldProvisionFailure = true;
            excluded.add(pick);
            continue;
          }
          // --force never widens auto-pick eligibility.
          if (!isLaneAcquirable(laneAcquirableInfo(repo, pick, retryRemoteShasBox, candidateNow, ttlMs), candidateNow, ttlMs)) continue;
        }
        const claimed = tryClaimLane(laneDir(repo, pick), session, Date.now(), ttlMs);
        if (!claimed) {
          excluded.add(pick); // a concurrent acquire won this one — try the next candidate
          continue;
        }
        holderSlug = claimed;
        // #3407 fix item 2 — provision THIS candidate right here, inside the picking loop, so a failure falls
        // through to the NEXT candidate instead of failing the whole command: the claim above already won
        // lane `pick`, but that says nothing about whether it can actually be RESET/DEPS-READIED (a network
        // blip, the #2924 re-verify, a bad `--base`, an npm hiccup) — none of which are reasons to give up on
        // every OTHER candidate this pool might still offer.
        try {
          // Probe before --no-reset's safety check too: otherwise unreadable history is merely refused
          // there and retried on every acquire instead of being persistently quarantined.
          if (!historyChecked) requireReadableLaneHistory(repo, pick);
          // `--no-reset` skips every dirty/ahead check inside provisionClaimedLane, but a lane named by the (possibly
          // event-refreshed) free list may have changed since it was published: auto-pick may only hand out a lane
          // PROVEN clean and fully pushed right now. A failed probe is not proof, so it is refused too. The bar is the
          // scan's own (`effectiveDirtyOrAhead`: litter-only dirt is clean; an ahead commit counts as pushed only if a
          // LIVE remote head contains it or it is patch-equivalent, e.g. squash-merged) — never a stricter or looser
          // hand-rolled one, and never a possibly-stale local remote-tracking ref.
          if (flags['no-reset']) {
            const doa = effectiveDirtyOrAhead(laneDir(repo, pick), repo.branch, noResetRemoteShas);
            if (doa.probeFailed || doa.dirty || doa.ahead !== 0) throw new Error(`lane-${pick} is not provably clean and pushed (dirty=${doa.dirty}, ahead=${doa.ahead}, probeFailed=${doa.probeFailed}) — --no-reset will not hand it out`);
          }
          provisionClaimedLane(repo, pick, false, {
            beforeFetch: () => assertReadableLaneEvidence(repo, pick),
            beforeReset: getShas => assertNoUnpushedLaneWork(repo, pick, getShas),
          }); // auto-pick never targets a reserved lane
          chosen = pick;
          break;
        } catch (e) {
          const failure = msgOf(e);
          const laneLocal = !(e && e.laneHoldRefusal === true) && isLaneLocalRefusal(e);
          if (e && e.laneHoldRefusal === true) holdRefused.add(pick); // structural flag, never message text
          else sawNonHoldProvisionFailure = true;
          laneCauses.set(pick, `lane-${pick}: ${String(e && e.message ? e.message : e).split('\n')[0]}`);
          if (laneLocal) { refusedThisCall.add(pick); recordAcquireRefusal(repo, pick, laneCauses.get(pick)); }
          if (failure.includes('index.lock')) {
            // Log only: index.lock text must not change the structural failure classification above.
            log(`lane-${pick}: stale .git/index.lock - skipped; needs cleanup`);
          }
          log(`  ⚠ lane-${pick} claimed but failed to provision (${String(e && e.message ? e.message : e).split('\n')[0]}) — releasing it and trying another candidate`);
          // Auto-pick never re-acquires a live lease, even one with the same session string, so
          // there is never a live lease of ours to restore here — just drop the one this claim just wrote.
          restoreLeaseAfterRefusedClaim(laneDir(repo, pick), null);
          excluded.add(pick);
          holderSlug = null;
          // A lane-local fault (old stash / broken object store) must not stop growth or auto-recovery for the pool.
          if (!laneLocal) sawProvisionFailure = true;
          continue;
        }
      }
      if (chosen !== null) break;
      // Exhaust this snapshot before scanning again. A spent free list falls through to the
      // shared scan once, even when --wait-ms=0, so unlisted healthy lanes still get a chance.
      if (usingFreeList) {
        freeListExhausted = true;
        continue;
      }
      const remainingMs = deadline - Date.now();
      if (remainingMs > 0) {
        sleepSyncMs(Math.min(jitteredDelayMs(ACQUIRE_POLL_MS), remainingMs));
        acquirePollCount++;
        excluded.clear(); // a lane held/dirty a moment ago may have freed (or gone TTL-stale) since
        continue;
      }
      // #3383 — before failing outright, let the pool GROW A LITTLE rather than block every dispatch on a
      // human running `provision` by hand. Bounded two ways, mirroring #4025's provision --acquirable guards
      // exactly: a small per-call cap on brand-new clones (reaching it just means "ask again"), and a hard
      // ceiling well above the trim target that growth may never cross. Growth refuses to fire on ANY of
      // three fail-SAFE-STOP (never fail-safe-GROW) signals, mirroring #4025's own rationale: `sawScanTimeout`
      // (the last scan never proved anything either way), `sawLockContention` (#xj2k2pp — this call gave up on
      // a DIFFERENT caller's lock at its own deadline, which says nothing about the pool's real capacity
      // either), and a fresh, dedicated, ONE-TIME live remote-reachability probe taken only here (never on the
      // hot scan path above) — a network/remote outage must never be misread as "genuinely starved, so clone
      // more".
      if (!grownOnce && !sawScanTimeout && !sawLockContention && !sawProvisionFailure && !laneEligibilityProbeFailed) {
        grownOnce = true;
        // Probe the exact URL growth will clone from (`provisionLane` → `repo.originUrl`, resolved against the
        // same process cwd the clone uses) — never from inside an existing lane: a vanished/corrupted `lanes[0]`
        // (#xixn30q) would fail the probe for a purely LOCAL reason and stickily disable growth against a fully
        // reachable origin.
        const remoteProbeFailed = !liveRemoteShasProbe(repo).ok;
        const added = growPoolOnEmpty(repo, lanes, remoteProbeFailed);
        if (added.length > 0) {
          if (flags['wait-ms'] === undefined) retryCandidateDirs = added.map(n => laneDir(repo, n));
          excluded.clear();
          continue;
        }
      }
      if (!recoveredOnce && recoveryEnabled() && !sawScanTimeout && !sawLockContention && !sawProvisionFailure && !laneEligibilityProbeFailed) {
        recoveredOnce = true;
        try {
          const names = classifyLaneNames(readdirSync(repo.poolDir), acquireHardMaxFor(repo));
          // Recovery would pass the launching lane as --repo/--reference. Keep the
          // shared diagnosis and attention path even when those mutations are skipped.
          if (repo.launchLane) log('recovery skipped: acquire launched from a lane');
          // Auto-recovery must not salvage/reclaim a lane this pool just refused as lane-local (e.g. unpushed work).
          const result = repo.launchLane
            ? { reclaimed: [], skipped: names.valid.map(lane => ({ lane, reason: 'acquire launched from a lane' })) }
            : await recoverRepoPool(repo, names.valid.filter((n) => !refusedThisCall.has(n) && !activeAcquireRefusal(repo, n)));
          if (result.reclaimed.length) {
            invalidateListCache(repo);
            if (flags['wait-ms'] === undefined) retryCandidateDirs = result.reclaimed.map(n => laneDir(repo, n));
            excluded.clear();
            continue; // one retry of recovered candidates; recoveredOnce bounds it
          }
          const verdictByLane = await collectVerdicts({ lanePoolDir: repo.poolDir });
          const diagnosis = diagnosePool({ ...result, verdictByLane, rejected: names.rejected });
          log(diagnosis.summary);
          await emitFullPoolNeedsYou({ repoName: repo.name, poolDir: repo.poolDir, diagnosis });
        } catch (e) { log(`auto-recover failed: ${String(e.message).replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, ' ')}`); }
      }
      // #3383 bug 3b / #xj2k2pp — say WHICH happened: a scan that never finished (never proven "all held/dirty"
      // at all), THIS call giving up on a DIFFERENT caller's lock at its own deadline, and a completed scan
      // that genuinely found nothing acquirable are three distinct facts, each with its own message — never
      // collapsed into one another.
      emitAcquirePollCount(); // #xj4tewd — before fail() exits the process, so a debug-mode caller still sees it
      // Exit 75 (EX_TEMPFAIL) = at least one parked lane-hold refusal was seen and NO other failure kind (non-hold provision failure, scan timeout) was; the rest of the pool was simply busy. Scan-lock contention alone stays exit 1 so a wedged lock still fails the smoke:
      // environmental, never a code defect. Callers (the rebuild smoke) key on this exit code, never on message text.
      const environmentalOnly = !sawNonHoldProvisionFailure && !sawScanTimeout && !sawLockContention
        && holdRefused.size > 0 && lanes.every((n) => n === selfLane || holdRefused.has(n)); // a busy/leased lane is a real "no lane free", never environmental
      // Active memos can exclude a lane before it is offered by the scan/free list. Preserve their causes too,
      // including when the lane is absent from candidateDirs; one entry per lane also bounds repeated poll refusals.
      for (const n of lanes) {
        if (laneCauses.has(n)) continue;
        const refusal = activeAcquireRefusal(repo, n);
        if (!refusal) continue;
        const cause = typeof refusal.cause === 'string'
          ? refusal.cause.replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, ' ').slice(0, 2000)
          : `lane-${n}: recent acquire refusal (cause unavailable)`;
        laneCauses.set(n, cause);
      }
      const causeSuffix = laneCauses.size ? ` | lane causes: ${[...laneCauses.values()].join('; ')}` : '';
      fail(
        (sawScanTimeout
          ? `no free lane in pool "${repo.name}" — the acquirability scan itself did not finish within the ` +
              `wait window (raise --scan-timeout-ms / LANE_POOL_LIST_SCAN_TIMEOUT_MS, or investigate a hung ` +
              `git — #xn432dz); this is NOT necessarily because all ${lanes.length} lane(s) are held/dirty`
          : sawLockContention
            // #xj2k2pp — a DIFFERENT caller held the shared scan lock for longer than THIS call's own
            // --wait-ms; the shared scan itself may be fine (or may finish right after this call gives up) —
            // this is lock CONTENTION, not evidence every lane is held/dirty, and not the scan itself hanging.
            ? `no lane within ${waitMs}ms in pool "${repo.name}" — a different acquire's shared acquirability ` +
                `scan was still running when this call's --wait-ms elapsed (lock contention); this is NOT ` +
                `necessarily because all ${lanes.length} lane(s) are held/dirty — retry, or raise --wait-ms`
            : laneEligibilityProbeFailed
              ? `no free lane in pool "${repo.name}" — local eligibility probe failed; growth/recovery blocked — inspect local git status/history, then retry; failed: ${eligibilityProbeSummary()}`
            : sawProvisionFailure
              // #3407 — every candidate this call tried was claimed but then failed to PROVISION (a network
              // blip, #2924's re-verify, a bad --base, an npm hiccup) — a different fact from "held/dirty", so
              // it gets its own message; each such lane already had its lease released (see the loop above).
              ? `no free lane in pool "${repo.name}" — every candidate this call tried was claimed but failed to provision (see the warnings above); each was released — investigate the underlying failure, or retry`
              : `no free lane in pool "${repo.name}" (${lanes.length} all held/dirty) — release one or \`provision\` more`) + causeSuffix,
        environmentalOnly ? 75 : 1,
      );
    }
    emitAcquirePollCount(); // #xj4tewd — success path (the loop exited via `break`, not `fail`)
  }

  // #2560 (§3i-A4 Fork 1) — ADVISORY, STRICTLY NON-BLOCKING scope-overlap check. Runs AFTER the atomic O_EXCL
  // claim above (the whole-clone lease is the REAL lock): this only WARNS to stderr if the declared scope
  // overlaps a sibling lane's predicted scope. It does NOT gate, block, delay, or change which lane won — the
  // lane is already claimed. Wrapped so a scope-check failure can NEVER throw into the acquire path.
  if (declaredScope.length) {
    const others = existingLanes(repo)
      .filter((n) => n !== chosen)
      .map((n) => ({ n, lease: liveLease(laneDir(repo, n), nowMs, ttlMs) }))
      .filter((x) => x.lease)
      .map((x) => ({ lane: x.n, predictedScope: x.lease.predictedScope ?? [], observedScope: [] }));
    try {
      const res = candidateLaunch({ candidateScope: declaredScope, leases: others });
      if (res.outcome !== 'launch') {
        log(`  ⚠ advisory (non-blocking): lane-${chosen} declared scope overlaps lane(s) ${res.waitOn?.length ? res.waitOn.join(', ') : '(see picture)'} — the whole-clone lease is the real lock; proceeding.`);
      }
    } catch { /* advisory only — never let a scope-check failure affect the acquire */ }
  }

  // Ready the leased lane: land on origin/<branch> (item 2 — a lane may sit on main), regen env + deps so it
  // is immediately gate-able, exactly like a provisioned lane. `--no-reset` keeps HEAD.
  // #2386 — `--base=<ref>` lands the clone at a PREDECESSOR LANE'S TIP instead, the building block for
  // overlap-stacked serial batches (a later lane's work builds on an earlier lane's not-yet-merged commits).
  // Still a pool clone — this never touches the primary checkout (#2219/#104): the ref is resolved and reset
  // to INSIDE this lane's own clone, same as the origin/<branch> default path it replaces.
  // #2350 — an idempotent re-reserve (`acquire --reserve --lane=N` on an already-reserved lane) NEVER resets:
  // resetting would `reset --hard` + `clean -fd` the reserved lane's accrued content (the memory it holds).
  // A FIRST reserve of a not-yet-reserved lane still resets (clean-populate to origin/main), like any acquire.
  const dir = laneDir(repo, chosen);
  // #3407 — the EXPLICIT-LANE path only: auto-pick already provisioned its own `chosen` lane, inline, inside
  // its own picking loop above (falling through to the next candidate on a provisioning failure instead of
  // failing outright — see that loop's own `provisionClaimedLane` call and comment). Calling it again here
  // would silently re-run `fetchOriginPruneWithRetry`/`checkout -B`/`ensureDeps` a second time for no reason.
  if (flags.lane !== undefined) {
    try {
      provisionClaimedLane(repo, chosen, targetWasReserved, {
        beforeFetch: () => assertReadableLaneEvidence(repo, chosen),
        beforeReset: getShas => assertNoUnpushedLaneWork(repo, chosen, getShas),
      });
    } catch (e) {
      restoreLeaseAfterRefusedClaim(dir, preClaimLease);
      fail(e && e.message ? e.message : String(e));
    }
  }
  if (flags.at !== undefined) {
    const currentPinClaim = readLease(dir);
    const pinnedClaim = currentPinClaim?.holder === holderSlug ? currentPinClaim : null;
    try {
      if (!pinnedClaim) throw new Error('pinned claim changed; inspect the current holder');
      const target = `refs/remotes/origin/${flags.branch}`;
      git(['fetch', '--quiet', 'origin', `+refs/heads/${flags.branch}:${target}`], dir);
      const tip = git(['rev-parse', '--verify', target], dir).trim();
      if (!/^[a-f0-9]{40}$/.test(tip) || tip !== flags.at) throw new Error('--at must equal the fetched origin branch tip; inspect the branch and retry');
      git(['cat-file', '-e', `${flags.at}^{commit}`], dir);
      // The lane's push hook runs from its checkout (core.hooksPath=.githooks), so pinning restores the
      // target's own guard. Refuse any target whose guard differs from the integration branch's.
      if (pinnedPushGuardEntries(dir, flags.at) !== pinnedPushGuardEntries(dir, `refs/remotes/origin/${repo.branch}`)) {
        throw new Error(`pinned target push guard differs from origin/${repo.branch} (${PINNED_PUSH_GUARD_PATHS.join(', ')}); merge ${repo.branch} into ${flags.branch} and retry`);
      }
      if (!sameLease(readLease(dir), pinnedClaim)) throw new Error('pinned claim changed before checkout; inspect the current holder');
      scrubClaimedLaneConfig(dir, 'before pinned checkout', { refuse: refuseLane, hidden: !flags.force });
      git(['checkout', '--no-overwrite-ignore', '--detach', flags.at, '--quiet'], dir);
      // Do not execute branch-controlled install/lifecycle scripts in the acquirer's
      // context. Dependencies for a pinned checkout must be prepared during verification.
      journalLaneEvent(dir, { action: 'acquire-detach', headAfter: laneHead(dir), reason: `pinned ${flags.branch} at ${flags.at}` });
    } catch (e) {
      // All target checks precede checkout; restore main even if checkout partially failed,
      // but refuse recovery if it would overwrite ignored local configuration.
      if (!sameLease(readLease(dir), pinnedClaim)) throw new Error('pinned rollback lease changed; inspect the current holder');
      // A refusal here keeps the pinned lease: the lane is not written to.
      scrubClaimedLaneConfig(dir, 'before pinned rollback', { refuse: refuseLane, hidden: !flags.force });
      git(['checkout', '--no-overwrite-ignore', '-B', repo.branch, `refs/remotes/origin/${repo.branch}`, '--quiet'], dir);
      journalLaneEvent(dir, { action: 'acquire-rollback', headAfter: laneHead(dir), reason: 'pinned target refused' });
      // Keep the pinned lease if recovery throws: an off-main lane is not free.
      // owner-operation: roll back only this acquire's own pinned claim.
      if (takeMarkerIf(dir, moved => sameLease(moved, pinnedClaim), chosen)
        && preClaimLease && !isLeaseStale(preClaimLease, Date.now(), ttlMsFromFlags())) {
        try { writeLeaseAtomic(LEASE_MARKER(dir), JSON.stringify(preClaimLease, null, 2) + '\n', { exclusive: true }); }
        catch (error) { if (error.code === 'ELEASEMUTATIONRELEASE') throw error; /* replacement holder wins */ }
      }
      fail(msgOf(e));
    }
  }
  // #2616 — record this lane's item → lane mapping in the PRIMARY checkout's lane-ports registry (the SAME
  // registry #2139's `map` writes and conveyor-state's health-stall scan reverse-derives lane→num from). A
  // conveyor delivery agent acquires its OWN lane and claims its OWN item, so nothing else calls `map` for it —
  // without this the registry stays `{}`, no lane carries a num, and the stall scan is permanently INERT
  // (`assessHealth` always `ok`, a stalled lane never surfaced). Runs HERE, after the reset's
  // `unmapLanes(chosen)`, so the fresh entry is never immediately cleared; the pre-map `unmapLanes` drops any
  // stale item still pointing at this lane (needed on the `--no-reset` path, where the reset's unmap did not run)
  // so lane→num stays 1:1. A band-less pool records `{ lane }` (no page port) — all the health scan needs.
  // Wrapped so a registry-write hiccup can NEVER fail the acquire (advisory, like the scope-overlap check above),
  // and the map log rides stderr so `--json`-less stdout stays the clean lane path (the `LANE=$(…)` contract).
  if (flags.item !== undefined) {
    const items = String(flags.item)
      .split(',')
      .map((s) => s.trim())
      .filter((s) => /^\d+$/.test(s) || /^x[a-z0-9]{5,7}$/i.test(s));
    if (items.length) {
      try {
        unmapLanes(repo, [chosen]); // drop any stale item→this-lane entry first (a no-op right after a reset unmap)
        registerItemsToLane(repo, chosen, items);
        log(`  mapped item(s) ${items.join(', ')} → lane-${chosen} in ${registryPath(repo)} (#2616 health-stall map)`);
      } catch (e) {
        log(`  ⚠ could not record item→lane map (#2616) — the health-stall scan may stay inert for lane-${chosen} (${e.message})`);
      }
    }
  }
  // NOTE: do NOT re-run ensureRepoSiblings here. It resolves each sibling's primary from the *reference*
  // checkout's parent — correct only when run from the primary; run from INSIDE a lane (a consumer's cwd) it
  // mis-points the shared pool-root sibling clones at itself. The pool-root siblings are a provision/refresh
  // concern; a leased lane borrows a pool those already set up. (Regressed a live acquire until caught — #2275.)
  log(`${flags.reserve ? 'RESERVED' : 'acquired'} lane-${chosen} for ${session}${flags.purpose ? ` (${flags.purpose})` : ''}${flags.base ? ` @ base=${flags.base}` : ''}${flags.reserve ? ' — PERMANENT, off-limits to acquire/refresh/provision (#2350)' : ''} → ${dir}`);
  // #2997 — hand the acquirer its minted holder slug. This is the one signal that separates THIS holder from a
  // sibling agent of the same session, so it must reach the acquirer and nowhere else. It is needed only in the
  // CONTESTED topology (another live lease shares this session id), which is exactly when the guards and
  // `release` ask for it — hence "keep it if a sibling is live", not "prefix everything from now on".
  // Rides stderr (`log`) so `--json`-less stdout stays the clean lane path the `LANE=$(…)` contract depends on.
  log(`  holder slug: ${holderSlug} — if a SIBLING agent of your session also holds a lane, prove this one is yours:`);
  log(`    release:        node scripts/lane-pool.mjs release --lane=${chosen} --session=${holderSlug}`);
  log(`    destructive op: LANE_SESSION=${holderSlug} git reset --hard origin/${repo.branch}`);
  // #2997 r2 — OCCUPANCY is a separate declaration from the lease, because `ownerSession` records whoever ran
  // THIS process, which for a dispatched lane is not the agent that will work in it. Say so at the seam.
  const occupant = laneWorkerSession(readLease(dir));
  // #3383 — record this acquire in the lane-history ledger (best-effort; never fails the acquire itself).
  appendLaneHistory(dir, laneHistoryEntry({
    event: flags.reserve ? 'reserve' : 'acquire',
    session,
    ownerSession: process.env.CLAUDE_CODE_SESSION_ID || null,
    workerSession: occupant,
    purpose: flags.purpose,
    item: flags.item,
    holder: holderSlug,
  }));
  {
    // A reset already snapshotted this lane — reuse it and only re-read HEAD (spawn-free), keeping acquire
    // inside its git-spawn budget; a no-reset acquire takes its one snapshot here.
    const before = acquireResetSnapshots.get(chosen) || laneStateSnapshot(dir, `origin/${repo.branch}`);
    journalLaneEvent(dir, {
      action: flags.reserve ? 'reserve' : 'acquire', before, headAfter: laneHead(dir),
      reason: flags.purpose ? `acquire --purpose=${flags.purpose}` : 'acquire', session, holder: holderSlug,
      item: flags.item !== undefined ? String(flags.item) : undefined, workerSession: occupant || undefined,
    });
  }
  if (occupant) log(`  occupant: ${occupant} (--adopt) — Edit/Write from any OTHER session is now refused (#2997)`);
  else log(`  occupant: NOT declared — hand this lane off with \`node scripts/lane-pool.mjs adopt --lane=${chosen}\` run BY the agent that will work in it (or re-run acquire with --adopt if that is you); until then the Edit/Write guard stays fail-open for this lane`);
  touchFreeList(repo, chosen, false);
  if (flags.json) process.stdout.write(JSON.stringify({ lane: chosen, path: dir, session, holder: holderSlug, workerSession: occupant, purpose: flags.purpose || null, branch: flags.at !== undefined ? flags.branch : repo.branch, ...(flags.at !== undefined ? { at: flags.at } : {}), base: flags.base || null, reserved: !!flags.reserve }, null, 2) + '\n');
  else process.stdout.write(dir + '\n'); // stdout = path only, so `LANE=$(… acquire)` captures it clean
}

// #2386 — resolve `--base=<ref>` inside a lane's own clone, AFTER its `fetch origin` so a predecessor lane's
// pushed `lane/*` tip is visible as `origin/<ref>`. Tries `origin/<ref>` FIRST — this is the freshly-fetched,
// authoritative source for "a predecessor lane's PUSHED tip" — falling back to the ref as literally given only
// if that doesn't resolve (a raw SHA, or a ref the caller already fully qualified, e.g. `origin/lane/…`).
// Order matters: trying the bare ref first would resolve `--base=main` to THIS LANE'S OWN stale local `main`
// branch (wherever it was left by the last reset, e.g. a prior `--base` acquire) instead of the origin tip this
// `fetch` just pulled — `fetch` only updates remote-tracking refs, never a checked-out local branch of the same
// name, so a same-named local ref silently shadowing the fresh origin one would be a hard-to-notice stale-data
// bug, not a loud failure. Caught live: acquiring with `--base=main` after origin/main advanced past the lane's
// last reset returned the OLD content with no error until this ordering was flipped.
function resolveBaseRef(dir, ref, laneNum) {
  // In full: the short form names a lane's own tag or branch first.
  const withOrigin = `refs/remotes/origin/${ref.replace(/^origin\//, '')}`;
  if (tryGit(['rev-parse', '--verify', '--quiet', withOrigin], dir)) return withOrigin;
  if (tryGit(['rev-parse', '--verify', '--quiet', ref], dir)) return ref;
  // #3407 — THROWS rather than calling the module's own `fail()` (which `process.exit(1)`s and so can never be
  // caught): this runs from inside `cmdAcquire`'s post-claim reset block, wrapped in a try/catch that rolls the
  // just-won lease claim back before failing. Calling `fail()` directly here (as this used to) would exit the
  // process mid-reset with the fresh/reclaimed lease still on disk — the exact #3407 bug (a refused acquire
  // silently keeps its lane) reintroduced through this one call site alone. This function has exactly one
  // caller (`cmdAcquire`), so throwing here can never surprise some OTHER, unwrapped caller.
  throw new Error(
    `--base=${ref} does not resolve in lane-${laneNum}'s clone (tried "${withOrigin}" and "${ref}") — ` +
      `push it to origin first (a local-only ref on another checkout is not visible here), or pass a ref ` +
      `that already exists on origin.`,
  );
}

// #2350 (review:changes on #745) — `--release-reserved` is the ONE deliberate un-reserve, and it is
// single-lane BY CONTRACT: un-reserving (or removing) the memory lane is a specific, named act, never a side
// effect of a bulk `--all` sweep. Reject the combination so `release --all --release-reserved` (and, with the
// remove-guard escape hatch, `remove --all --release-reserved`) can never set `bypassOwnership` for EVERY
// reserved lease and silently drop the memory lane — require an explicit single `--lane=N`.
function assertReleaseReservedScoped() {
  if (flags['release-reserved'] && flags.all) {
    fail('--release-reserved may not be combined with --all — it is the deliberate single-lane un-reserve; pass an explicit --lane=N');
  }
}

// Only tracked changes are in scope by design; untracked files do not block release, and litter is reaped separately.
// `git status` trusts index flags, so assume-unchanged / skip-worktree entries are compared by mode and content here, and
// `--ignore-submodules=none` overrides a lane's diff.ignoreSubmodules / submodule.*.ignore (fsmonitor is pinned off
// by the lane git env). Returns the change lines ('' when clean), or null when any evidence is unreadable.
// Every release evidence read ignores lane-written history rewrites: a `refs/replace/*` ref or `.git/info/grafts`
// could otherwise make a listed origin sha appear to contain an unpushed commit, or swap HEAD's tree under status.
// A lane-written `.git/objects/info/commit-graph` does the same through its cached parent links, so the graph is off.
// The honest-reporting pins (scripts/lib/health-watch-lane-scan.mjs) also beat a host-level fileMode/ignoreStat that
// would hide lane edits.
const withoutCommitGraph = env => {
  const n = Number.parseInt(String(env.GIT_CONFIG_COUNT ?? '0'), 10);
  const at = Number.isInteger(n) && n > 0 ? n : 0;
  return { ...env, [`GIT_CONFIG_KEY_${at}`]: 'core.commitGraph', [`GIT_CONFIG_VALUE_${at}`]: 'false', GIT_CONFIG_COUNT: String(at + 1) };
};
// Inherited git config env is dropped first (PR #6319 send-back): GIT_CONFIG_PARAMETERS outranks the indexed pins below,
// so an inherited `'core.fileMode'='false'` would hide a chmod from status, and GIT_CONFIG_GLOBAL/SYSTEM can re-scope
// keys. Only the pins installed here (hardening, honest reporting, commit-graph off) are command-scope config.
const releaseEvidenceEnv = (args, extraEnv = {}) => {
  const base = scrubGitRepoEnv(isReadOnlyGit(args) ? { ...LANE_GIT_ENV, GIT_OPTIONAL_LOCKS: '0' } : LANE_GIT_ENV);
  return withoutCommitGraph(withHonestReportingPins(laneGitHardeningEnv({
    ...base, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null', GIT_CONFIG_NOSYSTEM: '1',
    GIT_NO_REPLACE_OBJECTS: '1', GIT_GRAFT_FILE: '/nonexistent', ...extraEnv,
  })));
};
const releaseEvidenceGit = (args, dir, opts = {}, extraEnv = {}) => tryGit(args, dir, { ...opts, env: releaseEvidenceEnv(args, extraEnv) });
// Stat-trust config (core.checkStat / core.trustctime / core.ignoreStat) is pinned to git's defaults by the shared lane
// git env (scripts/lib/lane-git-hardening.mjs), for this read and every earlier refreshing status in the release flow.
// A hand-forged index stat cache is not covered: a full content rehash costs minutes on a large lane (residual,
// tracked as #xuuhfpf).
const HIDDEN_ENTRY_HASH_LIMIT = 1000;
function releaseTrackedChanges(dir) {
  // Lane-owned config that makes status under-report (core.fileMode=false, autocrlf, sparse, …) or points it at another
  // worktree (core.worktree) is refused outright: no clean read on top of it can be trusted.
  // Only the lane's own scopes are inspected; NOSYSTEM drops the system file Apple Git labels scope `unknown`, which
  // the well-formed check (like the health-watch probe it shares) would otherwise refuse on every lane.
  const config = releaseEvidenceGit([...LANE_CONFIG_LIST_ARGS], dir, {}, { GIT_CONFIG_NOSYSTEM: '1' });
  if (config === null || !wellFormedConfigList(config)) return null;
  const masking = [...laneMaskingConfig(config), ...laneRedirectConfig(config).filter(key => /^core\.worktree$/i.test(key))];
  // With another work tree, a status would not describe this lane: the setting alone is the answer.
  if (masking.some(key => /^core\.worktree$/i.test(key))) return masking.map(key => `lane config ${key} can hide tracked changes; unset it`);
  // With a nested repository no status is run (what it holds would not be listed). The index alone is read, so that
  // the refusal still names each path.
  const nested = nestedRepositoryState(dir, LANE_GIT_ENV) === 'nested';
  const status = nested ? '' : releaseEvidenceGit(['status', '--porcelain', '--untracked-files=no', '--ignore-submodules=dirty'], dir);
  const listing = status === null ? null : releaseEvidenceGit(['ls-files', '-z', '-s', '-v'], dir);
  if (listing === null) return null;
  const hidden = masking.map(key => `lane config ${key} can hide tracked changes; unset it`);
  if (nested) hidden.push('tracked status not read: the lane holds a nested repository');
  const compare = [];
  for (const entry of listing.split('\0')) {
    if (!entry) continue;
    const match = /^(\S) (\d{6}) ([a-f0-9]{40}|[a-f0-9]{64}) \d\t([\s\S]+)$/.exec(entry);
    if (!match) return null;
    const [, tag, mode, sha, path] = match;
    // Lowercase tag = assume-unchanged; S/s = skip-worktree. Every other entry is already covered by status.
    const flagged = /^(?:[a-z]|S)$/.test(tag);
    if (nested && mode === '160000' && !flagged) { hidden.push(`${path} (a repository held as a gitlink; not looked into)`); continue; }
    if (!flagged) continue;
    let stat;
    try { stat = lstatSync(join(dir, path)); } catch { hidden.push(`${path} (hidden by index flags: missing from worktree)`); continue; }
    // Links and gitlinks are not content-compared here: a flagged one is reported rather than trusted.
    if (!['100644', '100755'].includes(mode) || !stat.isFile()) { hidden.push(`${path} (hidden by index flags)`); continue; }
    // An executable-bit flip keeps the blob sha, so compare the mode as git records it (owner x bit) before content.
    // core.fileMode=false is refused above as masking config, so the filesystem bit is always meaningful here.
    if (((stat.mode & 0o100) ? '100755' : '100644') !== mode) { hidden.push(`${path} (hidden by index flags: mode changed)`); continue; }
    compare.push({ path, sha });
  }
  if (compare.length > HIDDEN_ENTRY_HASH_LIMIT) return null;
  if (compare.length) {
    const hashes = releaseEvidenceGit(['hash-object', '--no-filters', '--', ...compare.map(({ path }) => path)], dir);
    const lines = hashes === null ? [] : hashes.split('\n');
    if (lines.length !== compare.length) return null;
    compare.forEach(({ path, sha }, i) => { if (lines[i] !== sha) hidden.push(`${path} (hidden by index flags: modified)`); });
  }
  return [status, ...hidden.map(line => `?! ${line}`)].filter(Boolean).join('\n');
}

// A cached backup must still be independently recoverable when release uses it as preservation evidence.
function releaseVerifyStashBundle(dir, bundle, shas) {
  let probeDir;
  try {
    const format = releaseEvidenceGit(['rev-parse', '--show-object-format'], dir);
    if (!['sha1', 'sha256'].includes(format)) return false;
    probeDir = mkdtempSync(join(tmpdir(), 'lane-stash-bundle-'));
    if (releaseEvidenceGit(['init', '--quiet', '--bare', `--object-format=${format}`], probeDir) === null) return false;
    // Verify in an empty repository: lane objects must not fill holes in a cached backup. `verify` checks the
    // header/prerequisites; unbundle also checks the pack, and every recorded stash must be an advertised commit.
    if (releaseEvidenceGit(['bundle', 'verify', bundle], probeDir) === null) return false;
    const heads = releaseEvidenceGit(['bundle', 'unbundle', bundle], probeDir);
    if (heads === null) return false;
    const tips = new Set(heads.split('\n').map(line => line.split(' ')[0]));
    if (!shas.every(sha => tips.has(sha))) return false;
    const objects = releaseEvidenceGit(['cat-file', '--batch-check=%(objectname) %(objecttype)'], probeDir,
      { stdio: ['pipe', 'pipe', 'pipe'], input: shas.map(sha => `${sha}\n`).join('') });
    if (objects !== shas.map(sha => `${sha} commit`).join('\n')) return false;
    // Every tree, blob and parent reachable from the stash commits must be in the bundle too, not only the commit objects.
    // The walk fails on any missing parent, tree or blob. fsck additionally validates the format of every unpacked
    // object (the walk only parses what it reaches), so a bundle carrying a malformed object is refused too.
    return releaseEvidenceGit(['rev-list', '--objects', '--quiet', ...shas], probeDir) !== null
      && releaseEvidenceGit(['fsck', '--full', '--no-dangling', '--no-progress'], probeDir) !== null;
  } catch { return false; }
  finally { if (probeDir) rmSync(probeDir, { recursive: true, force: true }); }
}

// A stash entry is parked work, not a lane branch: release proves it safe by bundling every reflog entry into the
// durable backup root (verified, then recorded) and counting those shas as preserved. Stale stashes pinned lanes
// forever. Returns the preserved shas; a stash that cannot be bundled stays unproven and keeps refusing.
function releaseSalvageStash(dir) {
  if (!recoveryEnabled()) return [];
  const stashRef = releaseEvidenceGit(['for-each-ref', '--format=%(objectname)', 'refs/stash'], dir);
  if (!stashRef) return [];
  const listed = releaseEvidenceGit(['reflog', 'show', '--format=%H', 'refs/stash', '--'], dir);
  const shas = [...new Set([...stashRef.split('\n'), ...(listed ? listed.split('\n') : [])].filter(Boolean))];
  if (!shas.length) return [];
  const root = process.env.WE_LANE_BACKUP_ROOT || join(homedir(), 'workspace', '.operations', 'backup');
  const backupDir = join(root, `${basename(dir)}-preserve`);
  const recordFile = join(backupDir, 'stash-bundles.txt');
  try {
    const recorded = new Map();
    if (existsSync(recordFile)) {
      for (const line of readFileSync(recordFile, 'utf8').split('\n')) {
        const [sha, file] = line.split(' ');
        if (shas.includes(sha) && file) {
          if (basename(file) !== file || !existsSync(join(backupDir, file))) return [];
          recorded.set(sha, file);
        }
      }
    }
    for (const file of new Set(recorded.values())) {
      const members = [...recorded].filter(([, f]) => f === file).map(([sha]) => sha);
      if (!releaseVerifyStashBundle(dir, join(backupDir, file), members)) return [];
    }
    const todo = shas.filter(sha => !recorded.has(sha));
    if (todo.length) {
      mkdirSync(backupDir, { recursive: true });
      const nonce = `${process.pid}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
      // The nonce keeps racing releases from replacing each other's verified bundle.
      const file = `stash-${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}-${todo[0].slice(0, 8)}-${nonce}.bundle`;
      const names = todo.map((_, i) => `refs/release-stash/${nonce}/${i}`);
      try {
        for (const [i, sha] of todo.entries()) {
          if (releaseEvidenceGit(['update-ref', '--no-deref', names[i], sha, ''], dir) === null) return [...recorded.keys()];
        }
        if (releaseEvidenceGit(['bundle', 'create', join(backupDir, file), ...names], dir) === null) return [...recorded.keys()];
      } finally {
        for (const name of names) releaseEvidenceGit(['update-ref', '--no-deref', '-d', name], dir);
      }
      if (!releaseVerifyStashBundle(dir, join(backupDir, file), todo)) return [...recorded.keys()];
      // The index is append-only evidence: earlier lines (including bundles of stash entries since dropped) are never
      // rewritten. One O_APPEND write adds the new lines, so a crash cannot truncate the record and a racing release
      // cannot overwrite another's lines. A missing final newline (torn earlier write) is closed first.
      const torn = existsSync(recordFile) && !readFileSync(recordFile, 'utf8').endsWith('\n') && statSync(recordFile).size > 0;
      appendFileSync(recordFile, `${torn ? '\n' : ''}${todo.map(sha => `${sha} ${file}`).join('\n')}\n`);
      for (const sha of todo) recorded.set(sha, file);
      log(`  ${basename(dir)}: salvaged ${todo.length} stash entr${todo.length === 1 ? 'y' : 'ies'} to ${join(backupDir, file)}`);
    }
    return shas.filter(sha => recorded.has(sha));
  } catch { return []; }
}

// RELEASE and SALVAGE: commits count as preserved only when the canonical origin lists them RIGHT NOW (ls-remote of the
// pool's resolved origin, run in the primary checkout), or when a salvage push verified its remote SHA. No local
// refs/remotes/* ref is proof there: a lane can make one stale, forged or a symbolic alias of its own branch.
// ACQUIRE is the deliberate exception (R903, daemon-tick bound): it runs `acquireBlockingWork`, network-free, against
// the tracking tips its own prune-fetch refreshed immediately before (`localRemoteShas`), exactly like the #2924 re-verify. A listed tip the lane has not
// fetched is skipped (`--ignore-missing`); if that leaves commits unproven, one hardened object-only fetch of the origin
// heads runs (into a private ref namespace it deletes again, never refs/remotes/*) and the check repeats. A failed
// listing or fetch never releases: it keeps the stricter result.
function releaseLocalWorkTips(dir, preservedStash = []) {
  // A stash holds tracked work too: every stash entry (refs/stash and its reflog) is a tip like any branch.
  const stashRef = releaseEvidenceGit(['for-each-ref', '--format=%(objectname)', 'refs/stash'], dir);
  const stashes = stashRef ? releaseEvidenceGit(['reflog', 'show', '--format=%H', 'refs/stash', '--'], dir) : stashRef;
  if (stashes === null) return null;
  // The ref itself too: a stash ref with an expired, deleted or never-written reflog lists no entries.
  // Every local tip is listed explicitly and must have its object: `--ignore-missing` (needed for the unfetched origin
  // tips below) would otherwise silently drop a branch, HEAD or stash tip whose object the lane deleted, and so prove
  // nothing about it. for-each-ref still lists a broken ref, so a missing object is caught here and fails closed.
  // Only HEAD, local branches and the stash are lane work: lane acquire resets the checked-out branch and worktree
  // only, so a commit held under another namespace (refs/tags/*, refs/salvage/*, refs/work/*) stays in the clone.
  const localHeads = releaseEvidenceGit(['for-each-ref', '--format=%(objectname)', 'refs/heads/'], dir);
  const headSha = releaseEvidenceGit(['rev-parse', '--verify', '--quiet', 'HEAD'], dir);
  if (localHeads === null || !headSha) return null;
  // A bundled stash entry is itself preserved, but its first parent (the commit it was made on) is not: it stays a tip,
  // so an unpushed branch commit beneath a stash still needs canonical-origin proof (a `^stash` exclusion would hide it).
  const preservedSet = new Set(preservedStash);
  const stashTips = [...(stashRef ? stashRef.split('\n') : []), ...(stashes ? stashes.split('\n') : [])].filter(Boolean);
  const stashBases = [];
  for (const sha of stashTips) {
    if (!preservedSet.has(sha)) continue;
    const base = releaseEvidenceGit(['rev-parse', '--verify', '--quiet', `${sha}^1`], dir);
    if (!base) return null;
    stashBases.push(base);
  }
  const tips = [headSha, ...localHeads.split('\n'), ...stashBases, ...stashTips.filter(sha => !preservedSet.has(sha))].filter(Boolean);
  const present = releaseEvidenceGit(['cat-file', '--batch-check=%(objectname) %(objecttype)'], dir,
    { stdio: ['pipe', 'pipe', 'pipe'], input: tips.map(sha => `${sha}\n`).join('') });
  const presentLines = present === null ? [] : present.split('\n');
  if (presentLines.length !== tips.length || !presentLines.every(line => / commit$/.test(line))) return null;
  return { tips: [...new Set(tips)], stashes: [...new Set([...(stashRef ? stashRef.split('\n') : []), ...(stashes ? stashes.split('\n') : [])])] };
}

const releaseRemoteHeads = new Map();
function releaseUnprovenCommits(dir, salvage, proof, { allowFetch = true, preservedStash = [] } = {}) {
  // On a refusal without remote proof, name the commits local tracking refs do not cover. This is an operator hint
  // for the message only; it never authorizes a release.
  const refused = why => ({ commits: null, why, hint: releaseEvidenceGit(['rev-list', '--max-count=20', 'HEAD', '--branches', '--not',
    '--exclude=origin/HEAD', '--exclude=origin/ops/*', '--remotes=origin/*'], dir) });
  let heads = proof?.key ? releaseRemoteHeads.get(proof.key) : undefined;
  if (!heads) {
    if (!proof?.io) return refused(proof?.why || 'canonical origin unresolved');
    try { heads = proof.io.remoteHeads(); } catch (e) { return refused(msgOf(e)); }
    if (proof.key) releaseRemoteHeads.set(proof.key, heads);
  }
  const local = releaseLocalWorkTips(dir, preservedStash);
  if (!local) return { commits: null };
  const { tips } = local;
  const input = [...tips, ...[...heads, ...(salvage?.status === 'pushed' ? [salvage.sha] : [])].map(sha => `^${sha}`)]
    .map(line => `${line}\n`).join('');
  const unproven = () => releaseEvidenceGit(['rev-list', '--ignore-missing', '--stdin'], dir,
    { stdio: ['pipe', 'pipe', 'pipe'], input });
  let commits = unproven();
  if (commits === '' || !allowFetch) return { commits };
  // The verification fetch must never move lane work (PR #6319, R639). Refuse up front on a symbolic tracking ref a
  // fetch could write through, snapshot every local branch, the stash and HEAD around the (object-only) fetch, and
  // refuse naming the ref if anything moved — without recomputing the proof against the changed refs.
  const symrefs = releaseEvidenceGit(['for-each-ref', '--format=%(refname)%00%(symref)', 'refs/remotes/origin/'], dir);
  if (symrefs === null) return { commits };
  // Only the ordinary origin/HEAD alias of a plain origin/* ref passes; Git reports a symref's final target, so a chain
  // through another symref is caught too.
  const unsafe = (symrefs ? symrefs.split('\n') : []).map(line => line.split('\0'))
    .filter(([name, target]) => target && !(name === 'refs/remotes/origin/HEAD' && target.startsWith('refs/remotes/origin/') && target !== name))
    .map(([name, target]) => `${name} is a symbolic ref to ${target}`);
  if (unsafe.length) {
    return { commits, note: `${unsafe.slice(0, 5).join('; ')}; a fetch would write through it — remove it (git update-ref --no-deref -d <ref>)` };
  }
  const snapshot = () => {
    const refs = releaseEvidenceGit(['for-each-ref', '--format=%(refname) %(objectname) %(symref)', 'refs/heads/', 'refs/stash'], dir);
    if (refs === null) return null;
    const head = releaseEvidenceGit(['rev-parse', '--verify', '--quiet', 'HEAD'], dir);
    const branch = releaseEvidenceGit(['symbolic-ref', '--quiet', 'HEAD'], dir);
    // The proof protects every stash reflog entry, so record them all: dropping an older entry leaves the tip as is.
    const hasStash = refs ? refs.split('\n').some(line => line.startsWith('refs/stash ')) : false;
    const reflog = hasStash ? releaseEvidenceGit(['reflog', 'show', '--format=%H', 'refs/stash', '--'], dir) : '';
    if (reflog === null) return null;
    return new Map([...(refs ? refs.split('\n') : []), `HEAD ${head ?? '-'} ${branch ?? '-'}`,
      `refs/stash@{reflog} ${reflog.split('\n').filter(Boolean).join(',') || '-'}`].map(line => [line.split(' ')[0], line]));
  };
  const before = snapshot();
  if (!before) return { commits };
  // A failed or refused fetch keeps the unfetched, stricter result and names why (a redirected ref directory, …).
  try { proof.io.fetchVerifyObjects(dir); } catch (e) { return { commits, note: msgOf(e) }; }
  const after = snapshot();
  if (!after) return { commits };
  const moved = [...new Set([...before.keys(), ...after.keys()])].filter(ref => before.get(ref) !== after.get(ref));
  if (moved.length) {
    return { commits, note: `${moved.slice(0, 5).join(', ')}${moved.length > 5 ? ` (+${moved.length - 5} more)` : ''} changed during the verification fetch; inspect the lane manually` };
  }
  return { commits: unproven() };
}

// Acquire and salvage use the release evidence, including ALL branches, HEAD and stash reflog tips.
// Acquire may use the release proof's safe object-only fetch when origin advanced beyond the lane's objects.
// Salvage defaults to read-only evidence so --dry-run never fetches or writes temporary refs.
function unpushedLaneWork(repo, dir, { allowFetch = false } = {}) {
  const redirect = releaseGitDirRedirect(dir);
  if (redirect) return { commits: null, why: redirect };
  const io = repo.originUrl ? realSalvageIo({ repo, preflightLaneDir: dir }) : null;
  return releaseUnprovenCommits(dir, null, { io }, { allowFetch });
}

/** Acquire's view of unpushed work, NETWORK-FREE (R903: acquire runs inside daemon ticks, where a hung `ls-remote` or
 *  verification fetch blew the 90s tick bound). Every branch, HEAD and stash tip must be reachable from `remoteShas`
 *  — the fresh post-fetch tracking tips (`localRemoteShas`, sound only immediately after acquire's own fetch, which
 *  just refreshed and pruned them) — or be patch-equivalent to origin/<branch> (squash-merged work is safe to drop,
 *  the same relaxation `list --acquirable` applies). Unreadable evidence (commits === null), an empty/unverifiable
 *  proof set and any genuinely unmatched commit, stash included, still block. */
function acquireBlockingWork(repo, dir, remoteShas) {
  const redirect = releaseGitDirRedirect(dir);
  if (redirect) return { commits: null, why: redirect };
  const local = releaseLocalWorkTips(dir);
  if (!local) return { commits: null };
  const input = [...local.tips, ...[...(remoteShas ?? [])].map(sha => `^${sha}`)].map(line => `${line}\n`).join('');
  const unproven = releaseEvidenceGit(['rev-list', '--ignore-missing', '--stdin'], dir, { stdio: ['pipe', 'pipe', 'pipe'], input });
  if (unproven === null) return { commits: null };
  if (unproven === '') return { commits: '' };
  const real = new Set();
  for (const tip of local.tips) {
    const out = releaseEvidenceGit(['rev-list', '--right-only', '--cherry-pick', `refs/remotes/origin/${repo.branch}...${tip}`], dir);
    if (out === null) return { commits: unproven };
    for (const sha of out.split('\n')) if (sha) real.add(sha);
  }
  // `proven: true` marks a COMPLETE probe (every patch-equivalence read succeeded); the early returns above are not proof.
  // The proof also needs a successfully read, NON-EMPTY remote-sha set: an empty set (failed probe) proves nothing.
  return { commits: unproven.split('\n').filter(sha => sha && real.has(sha)).join('\n'), proven: (remoteShas?.size ?? 0) > 0 };
}

/** Acquire's pre-fetch step: local-only (no network) and fails closed when the preservation evidence is UNREADABLE.
 *  Unpushed work is deliberately NOT refused yet: the #2924 fresh-fetch re-verify, the hold rule and
 *  `assertNoUnpushedLaneWork` (pre-reset) all re-read it on post-fetch refs and own the refusal wording. */
function assertReadableLaneEvidence(repo, chosen) {
  if (flags.force) return;
  const dir = laneDir(repo, chosen);
  // Unreadable evidence is NOT proof of a lane-local fault (it can be a host I/O problem): no structured tag here.
  if (releaseGitDirRedirect(dir) || !releaseLocalWorkTips(dir)) throw new Error(`lane-${chosen} is no longer provably safe to reset: it holds unpushed work or unreadable preservation evidence — run salvage-unpushed or inspect it manually (or --force to discard)`);
}

/** Acquire's pre-reset refusal: all-branches/HEAD/stash tips must be provably on origin (or patch-equivalent), judged
 *  on the fresh post-fetch tracking refs (`getRemoteShas`) with no network call. `--force` is the documented operator
 *  override, exactly as for the #2924 containment re-verify. */
function assertNoUnpushedLaneWork(repo, chosen, getRemoteShas) {
  if (flags.force) return;
  const work = acquireBlockingWork(repo, laneDir(repo, chosen), getRemoteShas());
  if (work.commits !== '') {
    // Tagged lane-local ONLY on the positive proof (a non-empty list of unproven commits, e.g. an old stash tip);
    // `commits === null` is unreadable evidence and stays an unclassified, pool-wide failure.
    const provenUnpushed = work.proven === true && typeof work.commits === 'string' && work.commits.length > 0;
    throw Object.assign(new Error(`lane-${chosen} is no longer provably safe to reset: it holds unpushed work or unreadable preservation evidence — run salvage-unpushed or inspect it manually (or --force to discard)`), provenUnpushed ? { laneLocalRefusal: true } : {});
  }
}

/** Network-free skip test for the salvage pass: true when every branch, HEAD and stash tip is already reachable from
 *  some local tracking ref (origin/HEAD and origin/ops/* excluded). Stale tracking refs can only HIDE work from this
 *  best-effort park — a skipped lane is left untouched, never reset — so the live `ls-remote` + verification fetch
 *  below only runs for a lane that holds a commit no tracking ref covers. Unreadable evidence is never "covered". */
function laneTipsCoveredByTracking(dir) {
  const local = releaseLocalWorkTips(dir);
  if (!local) return false;
  const out = releaseEvidenceGit(['rev-list', '--ignore-missing', '--max-count=1', '--stdin', '--not', '--exclude=origin/HEAD',
    '--exclude=origin/ops/*', '--remotes=origin/*'], dir, { stdio: ['pipe', 'pipe', 'pipe'], input: local.tips.map(sha => `${sha}\n`).join('') });
  return out === '';
}

/** Park abandoned commits on the canonical remote before recycling a free lane. An exclusive lease spans
 *  the evidence read, every push + SHA verification, and the normal acquire reset. No live holder is touched.
 *  Unknown evidence fails closed: restore/inspect the lane manually, then retry salvage-unpushed. */
async function salvageUnpushed(repo, { lanes = existingLanes(repo), dryRun = false, refBase = (n, stamp) => `lane/salvage-lane-${n}-${stamp}-parked` } = {}) {
  if (flags['no-reset'] || flags.base || flags.force || flags.reserve) throw new Error('salvage-unpushed requires the normal reset (no --no-reset, --base, --force or --reserve)');
  let failed = false;
  for (const n of lanes) {
    const dir = laneDir(repo, n);
    if (liveLease(dir, Date.now(), ttlMsFromFlags())) continue;
    let claim = null;
    try {
      const assertLiveness = () => {
        const liveness = laneLivenessGate({ dir, ignoreLeaseSession: claim?.session });
        if (liveness.eligible !== true) throw new Error(`liveness refused: ${liveness.reason || 'unknown evidence'}`);
      };
      // Check the original holder before replacing a stale lease; an expired lease can still have a live owner.
      assertLiveness();
      if (!dryRun) {
        const session = `salvage-unpushed-${process.pid}-${randomBytes(4).toString('hex')}`;
        if (!tryClaimLane(dir, session, Date.now(), ttlMsFromFlags())) continue;
        const acquired = readLease(dir);
        if (acquired?.session !== session) throw new Error('lease changed before salvage; no reset');
        claim = acquired;
        journalLaneEvent(dir, { action: 'salvage-claim', reason: 'exclusive hold for unpushed-work salvage' });
      }
      // Network-free skip: nothing local-only per the tracking refs means nothing to park (and no reset), so a lane
      // without abandoned work never costs an `ls-remote`.
      if (laneTipsCoveredByTracking(dir)) continue;
      const work = unpushedLaneWork(repo, dir);
      if (work.commits === null) throw new Error(`incomplete preservation evidence: ${work.why || 'unreadable local refs/objects'}; inspect lane manually`);
      if (work.commits === '') continue;
      const local = releaseLocalWorkTips(dir);
      if (!local) throw new Error('unreadable local tips; inspect lane manually');
      // Never erase tracked edits that are not represented by a commit or stash.
      const tracked = releaseTrackedChanges(dir);
      if (tracked !== '') throw new Error('tracked changes or unreadable worktree evidence; commit/stash work and retry');
      const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
      const base = refBase(n, stamp);
      const stashSet = new Set(local.stashes);
      const refs = local.tips.filter(sha => !stashSet.has(sha)).map((sha, i) => ({ sha, ref: i ? `${base}-tip${i}` : base }));
      refs.push(...local.stashes.map((sha, i) => ({ sha, ref: `${base}-stash${i}` })));
      if (dryRun) {
        log(`salvage-unpushed lane-${n}: would push and verify ${refs.map(({ ref, sha }) => `${ref}=${sha}`).join(', ')}, then reset and clear stash`);
        continue;
      }
      assertLiveness();
      const io = realSalvageIo({ repo, preflightLaneDir: dir });
      for (const { ref, sha } of refs) {
        // Refuse known collisions early; the create-only push also closes the race after this inspection.
        if (io.remoteSha(ref) !== null) throw new Error(`salvage ref already exists: ${ref}; retry next second`);
        if ((await io.push(dir, ref, sha, { createOnly: true }))?.ok !== true) throw new Error(`push failed: ${ref}`);
        if (io.remoteSha(ref) !== sha) throw new Error(`remote SHA verification failed: ${ref}`);
        journalLaneEvent(dir, { action: 'salvage-push', reason: `verified ${ref}=${sha}`, salvagedTo: ref });
      }
      const assertSalvageLease = () => {
        const lease = readLease(dir);
        if (!sameLease(lease, claim) || isLeaseStale(lease, Date.now(), ttlMsFromFlags())) {
          throw new Error('lease changed or expired during salvage; no further reset or stash clear');
        }
      };
      assertSalvageLease();
      const current = releaseLocalWorkTips(dir);
      if (!current || JSON.stringify(current) !== JSON.stringify(local)) throw new Error('local tips changed during salvage; no reset');
      assertLiveness();
      journalLaneEvent(dir, { action: 'salvage-verified', reason: `all ${refs.length} remote refs verified before reset`, salvagedTo: base });
      let tipsChecked = false;
      provisionClaimedLane(repo, n, false, { beforeDestructiveStep: () => {
        assertSalvageLease();
        if (tipsChecked) return; // later steps follow our own checkout, which legitimately moves HEAD
        tipsChecked = true;
        // The ordinary fetch runs before this step: a stash/tip added meanwhile must not be reset or cleared.
        const now = releaseLocalWorkTips(dir);
        if (!now || JSON.stringify(now) !== JSON.stringify(local)) throw new Error('local tips or stashes changed during salvage fetch; no reset');
      } });
      assertSalvageLease();
      git(['stash', 'clear'], dir);
      journalLaneEvent(dir, { action: 'salvage-reset', reason: `reset after verified salvage; stash cleared`, salvagedTo: base, headAfter: laneHead(dir) });
      log(`salvage-unpushed lane-${n}: pushed and verified ${refs.length} ref(s) under ${base}; reset, stash cleared`);
    } catch (e) {
      log(`salvage-unpushed lane-${n}: FAILED — ${redactUrlCredentials(msgOf(e)).replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, ' ')}; lane kept, inspect manually`);
      if (!dryRun) journalLaneEvent(dir, { action: 'salvage-refused', reason: 'salvage failed; inspect lane manually', loud: true });
      failed = true;
      process.exitCode = 1;
    } finally {
      if (claim) {
        // owner-operation: release the temporary salvage hold created by this call.
        if (takeMarkerIf(dir, moved => sameLease(moved, claim), n)) {
          journalLaneEvent(dir, { action: 'salvage-unclaim', reason: 'unpushed-work salvage hold released' });
        }
      }
    }
  }
  return !failed;
}

// A lane-written `.git/commondir` (or a `.git` gitfile / symlink) moves refs, objects and config to another
// repository, so every evidence read would judge that repository instead of the lane. Refuse before reading through
// it: the lane's .git must be a real directory with no commondir, and git must resolve both its git dir and common
// dir to it. Returns '' when the lane owns its git dir, else the refusal reason (unreadable counts as redirected).
function releaseGitDirRedirect(dir) {
  const own = join(dir, '.git');
  const present = path => { try { lstatSync(path); return true; } catch (e) { return e?.code !== 'ENOENT'; } };
  let real;
  try {
    if (!lstatSync(own).isDirectory()) return 'lane .git is not a directory (gitfile or symlink); inspect it manually';
    real = realpathSync(own);
  } catch { return 'lane .git is unreadable; inspect it manually'; }
  if (present(join(own, 'commondir'))) return 'lane .git/commondir redirects refs and objects to another repository; remove it';
  // Named here: no git call runs in such a lane, so the read below could not say what is wrong.
  const found = leadsOut(own);
  if (found) {
    const name = relative(dir, found.path).replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' '); // the lane chose the name
    return `${name} ${found.link ? 'is a filesystem symlink' : found.secondName ? 'has a second name' : 'cannot be read'}; inspect it manually`;
  }
  const dirs = releaseEvidenceGit(['rev-parse', '--path-format=absolute', '--absolute-git-dir', '--git-common-dir'], dir);
  const lines = dirs === null ? [] : dirs.split('\n');
  const ownsPath = path => { try { return realpathSync(path) === real; } catch { return false; } };
  if (lines.length !== 2 || !lines.every(ownsPath)) return 'lane git dir does not resolve to its own .git; inspect it manually';
  return '';
}
// Runs before ANY release work (config scrub, litter cleanup, salvage push): through a redirect those would edit the
// other repository's config or push its commits. `--discard` does not override it — the lane is not safe to reuse
// until its own .git is restored. Same contract as the work refusal: exit 1, a loud journal line, the lane in `kept`.
function releaseRedirectRefuses(dir, label) {
  const redirect = releaseGitDirRedirect(dir);
  if (!redirect) return false;
  const details = boundedDetails(`lane git dir redirected: ${redirect}`);
  log(`  ${String(label).replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ')}: KEPT — ${details}; lane and lease kept, no config scrub, ` +
    'litter cleanup or salvage push ran, and --discard does not override this. Restore the lane\'s own .git, then retry release.');
  journalLaneEvent(dir, { action: 'release-refused', reason: `KEPT — ${details}`, loud: true }, { unlessRepeat: true });
  process.exitCode = 1;
  return { reason: 'git-dir-redirected', details };
}

// Every refusal string (the stderr log, the journal line and `--json` details) passes `safe`, which strips URL
// credentials: a failed listing or fetch message carries the origin URL (scripts/lib/lane-pool-salvage-push.mjs).
function releaseWorkRefuses(dir, label, salvage, proof, { discard = !!flags.discard, setExitCode = true } = {}) {
  const safe = value => redactUrlCredentials(String(value)).replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, ' ');
  const quote = value => /^[a-zA-Z0-9_./:-]+$/.test(value) ? value : `'${value.replaceAll("'", "'\\''")}'`;
  const { commits, why, hint, note } = releaseUnprovenCommits(dir, salvage, proof, { preservedStash: discard ? [] : releaseSalvageStash(dir) });
  const tracked = releaseTrackedChanges(dir);
  if (commits === '' && tracked === '') return false;
  const details = [
    note ? `verification fetch refused: ${safe(note).slice(0, 300)}` : '',
    why ? `commits cannot be proven on the canonical origin (${safe(why).slice(0, 300)})${hint
      ? `; local commits not on any origin tracking ref: ${hint.split('\n').map(sha => sha.slice(0, 12)).join(', ')}` : ''}; inspect local history manually`
      : commits === null ? 'commit evidence unreadable or exceeds the Git output limit; inspect local history manually'
      : commits ? `unpushed commits: ${commits.split('\n').map(sha => sha.slice(0, 12)).join(', ')}` : '',
    tracked === null ? 'tracked status unreadable or exceeds the Git output limit; inspect the index and worktree manually'
      : tracked ? `tracked changes: ${safe(tracked)}` : '',
  ].filter(Boolean).join('; ');
  if (discard) {
    log(`  WARNING ${safe(label)}: --discard accepts loss on reuse of ${details}; releasing`);
    return false;
  }
  const branch = tryGit(['symbolic-ref', '--quiet', '--short', 'HEAD'], dir) || `lane/${basename(dir)}-preserve`;
  // Push to the canonical origin the guard proves against: the lane's own `origin` remote is lane-writable, so a push
  // there can land in a repository the retry never lists. Credentials in a URL are never echoed.
  const target = proof?.url ? releasePushTarget(proof.url) : '<canonical-origin-url>';
  log(`  ${safe(label)}: UNPUSHED_WORK — ${details}; lane and lease kept. Preserve work (commit tracked changes first):\n` +
    `    git -C ${quote(safe(dir))} push ${quote(safe(target))} HEAD:refs/heads/${quote(safe(branch))}\n` +
    '    Push other unpushed local branches too, then retry release; pass --discard to deliberately release without preserving this work.');
  // Even when a caller ignores the exit code (the drain's release-on-land, a launch-failure un-reserve, the reaper),
  // the refusal leaves this loud journal line, and `--json` names the kept lane. Callers reading `kept`: #x3h0sng.
  const bounded = boundedDetails(details);
  journalLaneEvent(dir, {
    action: 'release-refused', reason: `UNPUSHED_WORK — ${bounded}`, loud: true, unpushed: true,
  }, { unlessRepeat: true });
  if (setExitCode) process.exitCode = 1;
  return { reason: 'unpushed-work', details: bounded };
}

// The files a lane's pre-push hook executes to refuse a pinned runner's push. Mode, type and blob must
// match the integration branch exactly: a non-executable hook is skipped by Git, an older guard predates
// pins. Both revisions lacking every path compares equal (a pool whose repository has no push guard).
const PINNED_PUSH_GUARD_PATHS = ['.githooks/pre-push', 'scripts/guard-git-push.mjs', 'scripts/lib/lane-lease.mjs'];
function pinnedPushGuardEntries(dir, rev) {
  return git(['ls-tree', '-z', '--full-tree', rev, '--', ...PINNED_PUSH_GUARD_PATHS], dir);
}

// Every path that frees a pinned lease must first return its clone to the integration
// branch. Only --discard permits a HEAD that moved before release; --force still
// changes ownership alone. Recheck work and holder after the caller's origin proof.
function resetPinnedLaneForRelease(repo, dir, lease, { discard = !!flags.discard } = {}) {
  if (lease.at === undefined) return false;
  try {
    if (!sameLease(readLease(dir), lease)) throw new Error('lease changed before pinned release reset; inspect the current holder');
    if (git(['rev-parse', '--verify', 'HEAD'], dir).trim() !== lease.at && !discard) throw new Error('pinned HEAD moved; inspect the lane or release with --discard');
    const dirty = git(['status', '--porcelain', '--untracked-files=all'], dir).trim();
    if (dirty && !discard) throw new Error('pinned lane has new work; inspect it or release with --discard');
    if (!repo?.branch) throw new Error('integration branch unresolved; inspect the pool before release');
    if (!sameLease(readLease(dir), lease)) throw new Error('lease changed before pinned checkout; inspect the current holder');
    scrubClaimedLaneConfig(dir, 'before pinned release reset', { refuse: refuseLane, hidden: !discard });
    git(['checkout', '--no-overwrite-ignore', '-B', repo.branch, `refs/remotes/origin/${repo.branch}`, '--quiet'], dir);
    journalLaneEvent(dir, { action: 'release-reset', headAfter: laneHead(dir), reason: 'return pinned lease to integration branch' });
    return false;
  } catch (e) {
    return { reason: 'reset-failed', details: msgOf(e) };
  }
}

// Bound a refusal's details for the journal and `--json`; a cut is marked so the text never reads as complete.
const RELEASE_DETAILS_LIMIT = 1000;
function boundedDetails(text) {
  const value = String(text);
  return value.length <= RELEASE_DETAILS_LIMIT ? value : `${value.slice(0, RELEASE_DETAILS_LIMIT)}… (truncated)`;
}

// #2667 — cross-pool release-by-session. `release --all-pools --session=<slug>` sweeps EVERY pool under
// POOL_ROOT and hands back every lane that `<slug>` leases — clearing a cross-locus couple's lease in the WE
// pool AND the plateau-app pool in ONE call (the exact toil the auto-release + this selector remove). It is BY
// SESSION on purpose: the lease markers themselves record the owning session at acquire (dispatch) time, so a
// by-session sweep needs no separate `(pool, lane)` ledger — the markers ARE that record. A blanket cross-pool
// `--all` would nuke every session's leases everywhere, so `--all-pools` REQUIRES `--session` and refuses
// `--all`. Reserved (permanent memory) leases are always skipped — a sweep never un-reserves.
async function cmdReleaseAllPools(repo) {
  const session = flags.session || process.env.LANE_SESSION || null;
  // #x2psfwz — an OPTIONAL co-selector alongside `--session`, never alone: a PR_KIND session name (`review-`/
  // `fix-`/`ci-heal-`/`inspect-<PR>`) carries no attempt suffix, so it is REUSED VERBATIM by a round-2 dispatch
  // for the same PR. A caller cleaning up one SPECIFIC round's finished session (e.g. a belated post-completion
  // sweep for round 1, running after round 2 has already been dispatched and acquired its own lease under the
  // identical name) can pass the durable `ownerSession` (`CLAUDE_CODE_SESSION_ID`) that round was dispatched
  // under; when given, a same-named lease minted under a DIFFERENT `ownerSession` (round 2's own live lease) is
  // refused, never released. Omitted, this call's behaviour is byte-identical to before (`--session` alone).
  const ownerSessionFilter = typeof flags['owner-session'] === 'string' && flags['owner-session'] ? flags['owner-session'] : null;
  if (ownerSessionFilter && !session) {
    fail('release --all-pools --owner-session=<id> requires --session=<slug> too — it narrows a by-session release, and means nothing by itself');
  }
  // #2748 — a by-ITEM selector generalizes the #2667 by-session sweep so the DRAIN can release an item's lease
  // across every pool at LAND WITHOUT knowing the exact session slug: it matches every lease whose session
  // ENCODES this item number (`conveyor-<num>` / `prepare-<num>` / `prepare-decision-<num>` — a TRUE backlog
  // item number, per `itemNumFromSession`; #x5wm9ot narrowed this to exclude `fix-<num>`, whose number is a PR's
  // own, a different namespace that used to coincidentally alias onto an unrelated item number here), compared
  // NUMERICALLY so `--item=99` matches `conveyor-99`. This is the universal cleanup key the drain owns: it
  // already has the item number at land (from the queued manifest), for every land path (conveyor / solo /pr /
  // /finish), whereas the exact session slug it does not.
  const itemFlag = flags.item !== undefined ? String(flags.item).trim() : null;
  const wantItem = itemFlag != null && itemFlag !== '' ? Number(itemFlag) : null;
  if (!session && wantItem == null) {
    fail('release --all-pools requires --session=<slug> or --item=<num> — it releases THAT session\'s (or item\'s) leases in every pool; a blanket cross-pool release is deliberately not offered');
  }
  if (session && wantItem != null) {
    fail('release --all-pools takes --session OR --item, not both — pick the one selector for the targeted cross-pool release');
  }
  if (flags.all) {
    fail('release --all-pools --all is not allowed — cross-pool release is BY SESSION / BY ITEM (targeted); pass --session=<slug> or --item=<num> alone');
  }
  // The selector predicate: by exact session (#2667, optionally narrowed by ownerSession, #x2psfwz) or by
  // encoded item number (#2748).
  const selects = (lease) => {
    if (session) {
      if (!leaseOwnedBy(lease, session)) return false; // only THIS session's leases — never a foreign one
      if (ownerSessionFilter && lease.ownerSession !== ownerSessionFilter) return false; // a different round's own lease — not ours to touch
      return true;
    }
    const n = itemNumFromSession(lease.session);       // by-item: the lease's session encodes this item number
    return n != null && Number(n) === wantItem;
  };
  const selectorLabel = session ? `session "${session}"${ownerSessionFilter ? ` (ownerSession=${ownerSessionFilter})` : ''}` : `item #${wantItem}`;
  // #3466 — same registry-must-mirror-reality contract `cmdRelease` was just fixed to keep: `--all-pools` does
  // the identical mutating thing (`rmSync(LEASE_MARKER(dir))`) via a SEPARATE code path, and it is the one the
  // drain's land-time cleanup (`lane-drain.mjs`'s `releaseItemLeases`) and pr-watch's merge-time auto-release
  // (`pr-watch.mjs`'s `releaseSessionAcrossPools`) actually call — the dominant real-world release triggers, not
  // just the reaper's reclaim. Registry cleanup uses the caller's git-toplevel-normalized reference,
  // retained in `registryReferencePath` when --pool selects another primary for origin trust,
  // rather than a raw `resolve(process.cwd())` — round-2 review caught that the raw
  // form computes a WRONG registry path (and so silently no-ops) whenever the caller's cwd is a subdirectory
  // of the checkout, exactly `pr-watch.mjs`'s `releaseSessionAcrossPools` call shape (no `cwd` override on its
  // `execFileSync`, so it inherits whatever directory that process happens to be running from).
  const pools = existingPools();
  const perPool = [];
  const kept = []; // lanes the unpushed-work guard kept, named in --json (the drain reading it: #x3h0sng)
  let released = 0;
  for (const name of pools) {
    const poolDir = join(POOL_ROOT, name);
    const lanes = [];
    let salvageRepo;
    for (const n of laneIndicesIn(poolDir)) {
      const dir = join(poolDir, `lane-${n}`);
      const lease = readLease(dir);
      if (!lease) continue;
      if (!selects(lease)) continue; // only the selected session's / item's leases — never a foreign one
      if (isReservedLease(lease)) {
        // A reserved lane owned by this session is still off-limits to a bulk sweep (its whole point is to
        // survive routine release); un-reserving stays the deliberate single-lane `--release-reserved` act.
        log(`  ${name}/lane-${n}: ${describeLease(lease)} — reserved; skipped (un-reserve is single-lane --release-reserved)`);
        continue;
      }
      const redirected = releaseRedirectRefuses(dir, `${name}/lane-${n}`);
      if (redirected) { kept.push({ pool: name, lane: n, ...redirected }); continue; }
      let salvage, salvageIo, laneIo, proofWhy;
      // Other pools must resolve their own primary's origin; never reuse this pool's URL or a lane remote. The
      // release proof needs that origin even when recovery (salvage) is off.
      try {
        salvageRepo ??= name === repo.name ? repo
          : resolveRepo({ reference: primarySiblingPath(repo, name), pool: name });
        laneIo = realSalvageIo({ repo: salvageRepo, preflightLaneDir: dir });
      } catch (e) {
        proofWhy = `origin of pool ${name} unresolved: ${msgOf(e)}`;
      }
      if (recoveryEnabled()) salvageIo = laneIo;
      const proof = { io: salvageRepo?.originUrl ? laneIo : null, key: salvageRepo?.originUrl ? `${name}\0${salvageRepo.originUrl}` : null, why: proofWhy,
        url: salvageRepo?.originUrl || null };
      scrubClaimedLaneConfig(dir, 'before release work check');
      cleanLaneLitter(dir);
      if (salvageIo) {
        salvage = await salvagePushLane({ lane: n, laneDir: dir, io: salvageIo });
        if (salvage.status === 'failed') log(`  WARNING ${name}/lane-${n}: SALVAGE PUSH FAILED: ${salvage.reason}; checking remaining work before release`);
        else if (salvage.status === 'pushed') log(`  ${name}/lane-${n}: salvaged to ${salvage.ref}`);
      }
      const refusedWork = releaseWorkRefuses(dir, `${name}/lane-${n}`, salvage, proof);
      if (refusedWork) { kept.push({ pool: name, lane: n, ...refusedWork }); continue; }
      releaseTestBarrier();
      const refusedReset = resetPinnedLaneForRelease(salvageRepo, dir, lease);
      if (refusedReset) { kept.push({ pool: name, lane: n, ...refusedReset }); process.exitCode = 1; continue; }
      // owner-operation: explicit release, including the holder's own renewals.
      if (!takeMarkerIf(dir, moved => sameLease(moved, lease), n)) {
        log(`  ${name}/lane-${n}: lease changed during salvage; kept`);
        continue;
      }
      journalLaneEvent(dir, {
        action: 'release', reason: typeof flags.reason === 'string' ? flags.reason : `release --all-pools (${selectorLabel})`,
        before: laneStateSnapshot(dir, 'origin/HEAD'), leaseSession: lease.session, leaseOwnerSession: lease.ownerSession || undefined,
      });
      log(`  released ${name}/lane-${n} (was ${describeLease(lease)})`);
      lanes.push(n);
      released++;
    }
    if (lanes.length) {
      perPool.push({ pool: name, lanes });
      // #3466 — drop THIS pool's released lanes from the shared item→lane registry. `name` (not `repo.name`)
      // is the pool this iteration actually released from — round-2 review caught that `unmapLanes` matches
      // by `repo` field as well as lane number (see its own comment), so passing the wrong pool name here
      // would silently fail to clear this pool's own entries.
      unmapLanes({ referencePath: repo.registryReferencePath || repo.referencePath, name }, lanes);
    }
  }
  if (released === 0 && kept.length === 0) log(`  no leases held by ${selectorLabel} in any pool (${pools.length} pool(s) scanned)`);
  if (flags.json) process.stdout.write(JSON.stringify({ session: session || null, item: wantItem, released, pools: perPool, kept }, null, 2) + '\n');
}

function deliveredLeaseForLane(dir, lease) {
  const porcelain = tryGit(['status', '--porcelain', '--untracked-files=normal'], dir);
  if (porcelain === null) return false;
  const { leaveDirty } = planLitterCleanup(porcelain);
  if (leaveDirty.length) return false;
  const candidates = [tryGit(['rev-parse', 'refs/remotes/origin/main'], dir)];
  try {
    const objects = readFileSync(join(dir, '.git/objects/info/alternates'), 'utf8').split('\n')[0].trim();
    if (objects) candidates.push(tryGit([`--git-dir=${dirname(objects)}`, 'rev-parse', 'refs/remotes/origin/main'], dir));
  } catch { /* No readable alternates owner. */ }
  const available = [...new Set(candidates.filter(Boolean))]
    .filter((sha) => tryGit(['cat-file', '-e', `${sha}^{commit}`], dir) !== null);
  const upstream = pickFreshestTip(available, (a, b) => tryGit(['merge-base', '--is-ancestor', a, b], dir) !== null);
  return isDeliveredLease({
    porcelain: '', // Only the shared cleanup allowlist was set aside; no mutation before ownership.
    headIsAncestorOfUpstream: !!upstream && tryGit(['merge-base', '--is-ancestor', 'HEAD', upstream], dir) !== null,
    headCommitMs: Number.parseInt(tryGit(['log', '-1', '--format=%ct', 'HEAD'], dir) ?? '', 10) * 1000,
    acquiredAtMs: Date.parse(lease.acquiredAt),
    // A clean lane on upstream is also a live lane that only synced to a newer main, or one that committed WIP and
    // reset it away: require a commit the lane itself made since acquire AND that is on upstream (landed).
    authoredSinceAcquire: !!upstream && laneAuthoredSince(
      // `HEAD@{<unix>}` carries the reflog ENTRY time (there is no %-placeholder for it); rewritten to `<unix>\t<sha>\t<subject>`.
      (tryGit(['reflog', 'show', '--date=unix', '--format=%gd%x09%H%x09%gs', 'HEAD'], dir) ?? '').split('\n')
        .map((line) => line.replace(/^[^@]*@\{(\d+)\}/, '$1')).filter(Boolean),
      Date.parse(lease.acquiredAt),
      (sha) => tryGit(['merge-base', '--is-ancestor', sha, upstream], dir) !== null,
    ),
  });
}

function missingLeaseMessage(dir, n, callerSession) {
  const events = [...readLaneHistory(dir), ...readLaneJournalTail(dirname(dir)).filter(e => e.lane === Number(n))];
  const last = events.filter(e => ['lease-expire', 'reap', 'release', 'reclaim-reset', 'salvage-reset'].includes(e.action || e.event)
    && (e.leaseSession || e.session) === callerSession && Number.isFinite(Date.parse(e.ts)))
    .sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts)).at(-1);
  const session = last?.leaseSession || last?.session;
  const expired = last && ['lease-expire', 'reap', 'reclaim-reset', 'salvage-reset'].includes(last.action || last.event)
    && typeof session === 'string' && Number.isFinite(Date.parse(last.ts));
  const clean = value => String(value).replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ').slice(0, 200);
  const removal = ['reclaim-reset', 'salvage-reset'].includes(last?.action) ? 'reclaimed' : 'taken over';
  return `lane-${n}: no lease to release${expired ? ` (lease ${clean(session)} expired and was ${removal} at ${clean(last.ts)})` : ''}`;
}

async function cmdRelease(repo) {
  assertReleaseReservedScoped();
  if (flags['all-pools']) return cmdReleaseAllPools(repo); // #2667 — cross-pool release-by-session
  const session = defaultSession();
  const force = !!flags.force;
  const nowMs = Date.now();
  const ttlMs = ttlMsFromFlags();
  let targets;
  // #2452 review — `targeted` is load-bearing for ownership, not cosmetic: only a release that NAMES one lane
  // may use the durable-`ownerSession` fallback below. A `--all` sweep keeps the exact-`session` rule.
  let targeted;
  if (flags.all) { targets = existingLanes(repo).filter((n) => readLease(laneDir(repo, n))); targeted = false; } // every held lane
  else if (flags.lane !== undefined) { targets = [Number(flags.lane)]; targeted = true; }
  else return fail('release needs --lane=N or --all');
  let released = 0;
  const kept = []; // lanes kept by the work guard, a hold or a failed card save (named in --json for callers)
  for (const n of targets) {
    const dir = laneDir(repo, n);
    const lease = readLease(dir);
    if (!lease) { log(`  ${missingLeaseMessage(dir, n, session)}`); continue; }
    // #2350 — a RESERVED (permanent) lane is NEVER handed back by an ordinary `release` (not even `--force`):
    // its whole point is to be a durable, off-limits slot. Only the deliberate `--release-reserved` un-reserve
    // drops it. This keeps a stray `release --all` / `--force` from silently un-reserving the memory-lane.
    if (isReservedLease(lease) && !flags['release-reserved']) {
      log(`  lane-${n}: ${describeLease(lease)} — a PERMANENT reserved lane; --force does not release it. Pass --release-reserved to deliberately un-reserve.`);
      continue;
    }
    // #2350 — `--release-reserved` bypasses the ownership check ONLY for a RESERVED lease (its reserving owner
    // is a fixed slug, so the human un-reserving is typically a different session). It must NOT double as a
    // `--force` for an ordinary FOREIGN lease — that still requires the explicit `--force`.
    const bypassOwnership = force || (flags['release-reserved'] && isReservedLease(lease));
    // #2452 (Gap 2) — ownership is decided by `leaseOwnedByCaller`, NOT the bare `leaseOwnedBy(lease, session)`
    // exact-string match: `session` here is `defaultSession()`, which falls back to `${hostname()}:${process.ppid}`
    // when no `--session`/`LANE_SESSION` is given, and a shell's ppid differs across separate invocations — so
    // the very session that ACQUIRED a lease read as foreign on a later `release` call and had to `--force`.
    // `leaseOwnedByCaller` still honors an exact `session` match FIRST (the minted slug a MARKED workflow-lane
    // lease requires), then — ONLY for a `--lane=N`-targeted release — falls back to the durable `ownerSession`
    // (`CLAUDE_CODE_SESSION_ID`) signal #2367 already uses for foreign-lease detection, stable across a
    // session's separate Bash-tool calls. #2452 review — the `--all` SWEEP is deliberately excluded: sibling
    // conveyor lanes are UNMARKED yet share one `ownerSession`, so a bare `release --all` would otherwise drop
    // a sibling's live hold with no `--force`. Naming the lane is what makes the intent unambiguous.
    // #2997 — …and `targeted` alone was NOT enough. On 2026-08-14 a subagent ran `release --lane=5` meaning
    // its OWN lease and released a DIFFERENT concurrent holder's: both leases carried the same parent
    // `CLAUDE_CODE_SESSION_ID`, so the step-2 fallback resolved to "same session, therefore mine". Naming a
    // lane proves the caller MEANT that lane, never that it HOLDS it. So when the lease is CONTESTED — another
    // LIVE lease in this pool shares its `ownerSession`, i.e. a sibling agent of mine is holding a lane right
    // now — the ambient id is provably ambiguous and the fallback is refused; ownership must come from the
    // minted `holder` slug (passed as `--session=`/`LANE_SESSION=`) or the explicit `--force`. Nothing was lost
    // in that incident only because the other holder had already finished; a released lane is immediately
    // re-issuable and the next `acquire` resets it, so `release` alone is a data-loss path, not a bookkeeping one.
    const mySessionId = process.env.CLAUDE_CODE_SESSION_ID || null;
    // #2997 r2 (review F2) — staleness-check the SUBJECT lease too, not only the siblings. Without this an
    // EXPIRED lease sharing its `ownerSession` with a live sibling read as CONTESTED and became unreleasable
    // without `--force` — a regression against main, and a direct contradiction of this item's own ruling that
    // "a stale lease reads as no lease, EVERYWHERE" (true in guard-bash.mjs and guard-lane.mjs, false here).
    // A dead holder has nothing to protect: there is no one to be confused with, so nothing to prove.
    const contested = !isLeaseStale(lease, nowMs, ttlMs)
      && isContestedLease({ lease, siblingLeases: liveLeasesInPoolExcept(repo, n, nowMs, ttlMs) });
    const owned = leaseOwnedByCaller({ lease, session, mySessionId, targeted, contested });
    const delivered = !bypassOwnership && !owned && contested && targeted
      && !!mySessionId && lease.ownerSession === mySessionId && deliveredLeaseForLane(dir, lease);
    if (!bypassOwnership && !owned && !delivered) {
      const holder = laneHolderSlug(lease);
      log(
        `  lane-${n}: ${describeLease(lease)} — not yours; pass --force to break` +
        (!targeted && leaseOwnedByCaller({ lease, session, mySessionId, targeted: true, contested })
          ? ` (a --all sweep never releases on the ownerSession match alone — re-run as \`release --lane=${n}\` to release just this one)`
          : '') +
        (contested && holder
          ? `\n    This lease is CONTESTED (#2997): a SIBLING agent of your own session holds another lane right now,` +
            ` so the session id reads "mine" for BOTH of you and cannot tell your lane from theirs — which is how a` +
            ` release meant for one lane dropped another holder's lease on 2026-08-14.` +
            `\n    If lane-${n} really is yours, prove it with the holder slug \`acquire\` printed for it:` +
            `\n      node scripts/lane-pool.mjs release --lane=${n} --session=${holder}` +
            `\n    If it is not, you probably meant the lane YOU acquired — check \`lane-pool.mjs status\` first.`
          : ''),
      );
      continue;
    }
    // #3568 — before dropping the lease, reap the KNOWN-SAFE scratch litter `delivery-agent-brief.md` tells
    // every delivery agent to write inside its lane (`.commit-msg.txt`, `.pr-body.md`, …). This is what makes
    // the released lane immediately re-acquirable rather than reading DIRTY on the very next `status`/auto-pick
    // — the root cause of the 2026-09-07 incident this card documents (46 of 48 lanes DIRTY with only this
    // litter, the other 2 clean-but-ahead — the whole pool read 0 of 48 acquirable at once). Any
    // non-allowlisted dirty state (real uncommitted work) is left completely untouched by this call.
    // The snapshot and litter `status` / `clean` would run a lane-set clean filter, which no env pin reaches (PR #5775).
    // The release proof (releaseWorkRefuses) reads the canonical origin even when recovery (salvage) is off.
    const redirected = releaseRedirectRefuses(dir, `lane-${n}`);
    if (redirected) { kept.push({ lane: n, ...redirected }); continue; }
    const laneIo = repo.originUrl ? realSalvageIo({ repo, preflightLaneDir: dir }) : null;
    const salvageIo = recoveryEnabled() ? laneIo : null;
    scrubClaimedLaneConfig(dir, 'before release snapshot');
    const beforeLitter = laneStateSnapshot(dir, `origin/${repo.branch}`);
    // xbdixjc — a release by anyone but the holder (the reaper's `--force`, a delivered-lease release) may not
    // drop a lane whose fixer is parked awaiting verify or that holds verifying / verified-unpushed work.
    // "The holder" is a STRICT proof: the exact lease `session` or the minted holder slug. `owned` also counts the
    // `ownerSession` fallback, which only says "same Claude session" — an orchestrator and the fixer subagent it
    // spawned share that id, so it cannot tell the holder from a sibling (or from a reaper launched by the same
    // session). Such a caller may still release an unparked lane; it may not drop a parked one.
    const holderProven = leaseOwnedBy(lease, session) || (!!laneHolderSlug(lease) && !!session && laneHolderSlug(lease) === session);
    const held = laneHoldRefuses(dir, 'release', { byHolder: holderProven, unpushed: beforeLitter.unpushed ?? undefined });
    // A hold is deliberate (exit stays 0, the refusal is journalled loud above), but a JSON caller still sees why.
    if (held) { kept.push({ lane: n, reason: 'held', details: String(held.reason).slice(0, 1000) }); continue; }
    const litter = cleanLaneLitter(dir);
    if (litter?.removed?.length) {
      journalLaneEvent(dir, {
        action: 'litter-delete', before: beforeLitter, removed: litter.removed,
        reason: `release reaped known-safe scratch litter: ${litter.removed.join(', ')}`,
        unpushed: Number.isFinite(beforeLitter.unpushedCommits) ? beforeLitter.unpushedCommits > 0 : undefined,
      });
    }
    // R310 — a lane dirty ONLY with leftover backlog card files is saved, then cleaned; never handed back dirty.
    if (!sameLease(readLease(dir), lease)) { log(`  lane-${n}: lease changed since it was read — not releasing; re-run if lane-${n} still looks wrong`); continue; }
    const cards = salvageLaneCards({ dir, lane: n, pool: basename(repo.poolDir), reason: `release of lane-${n} (${lease.purpose || 'no purpose'})`,
      isLeaseCurrent: () => sameLease(readLease(dir), lease) });
    if (cards.status === 'unknown') log(`  WARNING lane-${n}: card salvage skipped (${cards.reason}); checking remaining work before release`);
    if (cards.status === 'failed') {
      log(`  lane-${n}: KEPT — card files could not be saved (${cards.reason}); not releasing a lane that would lose them`);
      // Same contract as the unpushed-work refusal: exit 1, a loud journal line, and the lane named in `kept`.
      const details = boundedDetails(`card files could not be saved: ${String(cards.reason).replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ')}`);
      journalLaneEvent(dir, { action: 'release-refused', reason: `KEPT — ${details}`, loud: true }, { unlessRepeat: true });
      process.exitCode = 1;
      kept.push({ lane: n, reason: 'card-salvage-failed', details });
      continue;
    }
    if (cards.status === 'salvaged') {
      log(`  lane-${n}: saved ${cards.removed.length} leftover card file(s) to ${cards.outDir} and cleaned them`);
      journalLaneEvent(dir, { action: 'card-salvage', before: beforeLitter, removed: cards.removed, salvagedTo: cards.outDir, reason: 'release saved and cleaned leftover backlog card files' });
    }
    // #x96v5hl — was an unconditional `rmSync` right after the ownership/contested decision above, which was
    // made against `lease` as read at the TOP of this loop iteration — `cleanLaneLitter` and every check since
    // ran real fs/git calls in between, real wall-clock time during which the ACTUAL holder could legitimately
    // have released and a brand-new acquirer could already be sitting on this exact lane. An unconditional
    // `rmSync` here would destroy that NEW holder's live lease, not the one this call actually decided to drop
    // — the same check-then-act TOCTOU `cmdTrim` already closed for its own reap path with this exact primitive.
    let salvage;
    if (recoveryEnabled()) {
      if (!repo.originUrl) {
        log(`  WARNING lane-${n}: canonical origin unresolved for pool ${repo.name}; skipping salvage; checking remaining work before release`);
      } else {
        salvage = await salvagePushLane({ lane: n, laneDir: dir, io: salvageIo });
        if (salvage.status === 'failed') log(`  WARNING lane-${n}: SALVAGE PUSH FAILED: ${salvage.reason}; checking remaining work before release`);
        else if (salvage.status === 'pushed') log(`  lane-${n}: salvaged to ${salvage.ref}`);
      }
    }
    const refusedWork = releaseWorkRefuses(dir, `lane-${n}`, salvage, { io: laneIo, key: repo.originUrl ? `${repo.name}\0${repo.originUrl}` : null,
      url: repo.originUrl || null });
    if (refusedWork) { kept.push({ lane: n, ...refusedWork }); continue; }
    releaseTestBarrier();
    const refusedReset = resetPinnedLaneForRelease(repo, dir, lease);
    if (refusedReset) { kept.push({ lane: n, ...refusedReset }); process.exitCode = 1; continue; }
    // owner-operation: explicit release, including the holder's own renewals.
    if (!takeMarkerIf(dir, (moved) => sameLease(moved, lease), n)) {
      log(`  lane-${n}: lease changed since it was read (a new acquire/release raced this one) — not releasing; re-run if lane-${n} still looks wrong`);
      continue;
    }
    if (delivered) log(`  lane-${n}: contested lease released — its work is fully landed (clean tree, HEAD on upstream main), nothing to lose`);
    // The holder is done with this lane, so the parked-fixer records IT wrote are dead: left behind they refuse every
    // acquire / trim / reclaim of the lane for the whole hold window. Cleared only after the lease is confirmed
    // dropped (above), only for the holder's own release, only for records that holder wrote, and never while the
    // lane still holds unpushed work (the await-verify pass pushes the verified sha from the record).
    if (holderProven && beforeLitter.unpushed === false) {
      const clearedAwaits = clearLaneAwaitRecords(dir, { holders: [lease.session, laneHolderSlug(lease), lease.workerSession, session] });
      if (clearedAwaits.length) log(`  lane-${n}: cleared ${clearedAwaits.length} await-verify record(s) of the released holder`);
    }
    // #3383 — record the release in the lane-history ledger (best-effort; the marker is confirmed ours to drop).
    appendLaneHistory(dir, laneHistoryEntry({
      event: 'release', session, ownerSession: lease.ownerSession || null, workerSession: lease.workerSession || null,
      purpose: lease.purpose, item: itemNumFromSession(lease.session), holder: laneHolderSlug(lease),
    }));
    // #4370 — the journal line names the ACTOR (a daemon sets LANE_JOURNAL_ACTOR on this child) and the WHY
    // (`--reason=`, e.g. the reaper's `session-gone`), never just a host:pid.
    journalLaneEvent(dir, {
      action: 'release', before: beforeLitter,
      reason: typeof flags.reason === 'string' ? flags.reason : (force ? 'release --force' : 'release'),
      leaseSession: lease.session, leaseOwnerSession: lease.ownerSession || undefined,
      leaseWorkerSession: lease.workerSession || undefined, item: itemNumFromSession(lease.session) ?? undefined,
    });
    // #3466 — mirror acquire's write: a released lane must stop claiming the item it was working, the same way
    // cmdRefresh/cmdRemove/the acquire-time reset already clear it. Without this a release (or the reaper's
    // `release --force` reclaim, which delegates here) leaves the registry pointing at a lane that is free
    // again, and conveyor-state.mjs's health-stall scan overcounts `building` forever.
    unmapLanes({ ...repo, referencePath: repo.registryReferencePath || repo.referencePath }, [n]);
    // Only a lane PROVEN clean and IN SYNC with the integration branch right now is published as free. Stricter than the
    // scan's bar (an ahead-but-pushed lane is not published; the scan can still find it), so a lane is never over-advertised.
    const afterRelease = isReservedLease(lease) ? null : laneStateSnapshot(dir, `origin/${repo.branch}`);
    touchFreeList(repo, n, isProvablyCleanAndPushed(afterRelease, { requireInSync: true }));
    log(`  released lane-${n} (was ${describeLease(lease)})`);
    released++;
  }
  if (flags.json) process.stdout.write(JSON.stringify({ released, targets, kept }, null, 2) + '\n');
}

function printStatus(repo) {
  // #4345 — `--leased-only`: skip the per-lane git probe for every lane with no live lease (a reader that only
  // consumes leased rows, e.g. conveyor-state.mjs / scope-lease-collect.mjs). A leased lane's row is byte-for-
  // byte identical to a full `status` call; an unleased lane's row just omits the git-derived fields.
  const leasedOnly = !!flags['leased-only'];
  // Host churn cut (2026-10-04): `--max-age-ms=N` / env WE_LANE_STATUS_MAX_AGE_MS (default 45000; 0 = always probe fresh) lets a display-only reader reuse a recent, signature-matched probe.
  const maxAgeMs = resolveStatusMaxAgeMs(flags['max-age-ms']);
  // perf #3 — shared by every status reader (wip, health-watch, review); `--max-age-ms=0` neither reads nor writes it.
  const statusCache = maxAgeMs > 0 ? { maxAgeMs, cache: readStatusCache(repo.poolDir), updates: {} } : null;
  // Filter before probing: a single-lane reader must never spawn git in another lane.
  const lanes = existingLanes(repo).filter((n) => flags.lane === undefined || n === Number(flags.lane));
  const rows = lanes.map((n) => laneStatus(repo, n, { leasedOnly, statusCache }));
  if (statusCache) writeStatusCache(repo.poolDir, statusCache.updates);
  if (flags.json) {
    process.stdout.write(JSON.stringify({ repo: repo.name, root: repo.poolDir, leasedOnly, lanes: rows }, null, 2) + '\n');
    return;
  }
  if (rows.length === 0) {
    log(`(no lanes provisioned for "${repo.name}" under ${repo.poolDir})`);
    return;
  }
  log(`pool "${repo.name}" @ ${repo.poolDir} (integration branch: origin/${repo.branch})${leasedOnly ? ' — leased-only (git-probed rows below only)' : ''}`);
  for (const r of rows) {
    if (r.status === 'QUARANTINED') {
      log(`  lane-${r.lane}: QUARANTINED · ${r.reason}${r.leased ? ` · ${describeLease(r.lease)}` : ''}`);
      log(`    ${r.recovery}`);
      continue;
    }
    if (leasedOnly && !r.leased) {
      log(`  lane-${r.lane}: (unleased — skipped, --leased-only) · deps ${r.deps}`);
      continue;
    }
    log(
      `  lane-${r.lane}: ${r.head} [${r.branch}] ${r.clean ? 'clean' : 'DIRTY'}` +
        ` · ${r.behind === 0 ? 'up-to-date' : `${r.behind} behind`} · deps ${r.deps}` +
        (r.leased ? ` · ${describeLease(r.lease)}` : ''),
    );
  }
  warnPlaceholderIdentity(rows.filter((r) => r.exists).map((r) => ({ lane: r.lane, dir: r.path })));
}

// 2026-10-05..20: the global git config said `test` / `test@test.com` and every lane commit was authored "test"
// with nothing flagging it. Human-readable `status` (and `provision`, which ends in it) now warns. NOT in `--json`:
// the machine readers poll that on every tick and only want lane rows. Git resolves the identity in each lane
// (`git var`, see `laneIdentityReport`), so any per-lane config syntax is covered.
function warnPlaceholderIdentity(lanes) {
  try {
    const env = laneGitHardeningEnv({ ...LANE_GIT_ENV, GIT_OPTIONAL_LOCKS: '0' });
    // REPORT-only here: `status` writes no state (stale-state and other readers pin that); provision/refresh/acquire set it.
    // Same allow-list as writeLaneEnv, so any other status (incl. a non-executable pre-commit → error) is flagged.
    const unhooked = lanes.filter(({ dir }) => !['ok', 'set', 'skipped'].includes(ensureLaneHooksPath(dir, { write: false, log }).status)).map((l) => `lane-${l.lane}`);
    if (unhooked.length) log(`⚠ the pre-commit guards are not verified in ${unhooked.length} lane(s) (${unhooked.slice(0, 5).join(', ')}${unhooked.length > 5 ? ', …' : ''}) — core.hooksPath is not .githooks or the hook is not runnable (per-lane detail above); \`provision\`/\`refresh\`/\`acquire\` repairs it or refuses the lane.`);
    const r = laneIdentityReport({ lanes, readIn: (dir) => readGitIdentity(dir, { env }), lists: resolveGitIdentityPlaceholders() });
    if (r.status === 'ok') return;
    const shown = r.bad.slice(0, 3).map((b) => `lane-${b.lane}: ${b.detail}`).join(' | ');
    log(`⚠ git identity ${r.status.toUpperCase()} in ${r.bad.length} lane(s) — commits there would carry it (the lane pre-commit guard refuses them). ${shown}${r.bad.length > 3 ? ' | …' : ''}`);
    log(`  ${GIT_IDENTITY_FIX_HINT}`);
  } catch { /* a reporting aid never breaks status */ }
}

// ── list --acquirable: single-flight + short result cache (#xn432dz) ─────────────────────────────────
// WHY. Observed live 2026-09-23: fseventsd at ~100% CPU / ~25% RAM because 14 `list --acquirable --json`
// processes (dispatch-plan / the conveyor tick poll it) were scanning the ~129-lane pool AT ONCE, some for 10–71
// minutes — each ran git in every lane, and N concurrent scans made every one of them slower, so they piled up.
// Lease-first (`laneAcquirableInfo`) and GIT_OPTIONAL_LOCKS=0 cut the per-scan cost; this cuts the NUMBER of
// scans: the first caller takes an atomic mkdir lock under the pool dir, scans, and writes the result with a
// timestamp; every caller inside the TTL reuses it, and a caller that arrives mid-scan WAITS for that scan
// instead of starting its own.
//
// CORRECTNESS OF A STALE ANSWER. A cached "acquirable" can be up to TTL old (a lane may since have been leased
// or dirtied). That is acceptable — including for `cmdAcquire`'s own auto-pick, which reads THIS SAME cache as
// its candidate source (#3383) — ONLY because nothing trusts this list to CLAIM a lane on its own: every
// candidate still goes through `tryClaimLane`'s atomic O_EXCL create (a live lease held by anyone else ⇒
// refused, excluded, next candidate tried), and the winning lane is re-verified dirty/ahead right before its
// destructive reset — #3390 for an explicit `--lane=N`, #2924 post-fetch for both paths. So a stale entry
// costs at most a lost race / a retry, never a clobbered lane. `list --acquirable` (read-only) treats it as a
// CAPACITY read (an optimistic upper bound — conveyor-state.mjs already documents it as such), not a lock;
// `acquire`'s own auto-pick layers the atomic claim + re-verify above on top of the exact same answer.
//
// The cache is also invalidated early by (a) a FINGERPRINT of every lane's lease marker (existence + mtime,
// stat-only — no git, no FS events) so any acquire/release/adopt/hand-written lease misses immediately
// (acquire callers tolerate churn for nonempty candidate lists within listContentionGraceMs()), and
// (b) `invalidateListCache` from the commands that reset trees WITHOUT touching a lease (provision/refresh) —
// acquire/release/adopt/remove all change the fingerprint on their own.
const LIST_CACHE_FILE = (repo) => join(repo.poolDir, '.list-acquirable-cache.json');
const LIST_LOCK_DIR = (repo) => join(repo.poolDir, '.list-acquirable.lock');
const DEFAULT_LIST_CACHE_TTL_MS = 30_000;
const DEFAULT_LIST_SCAN_TIMEOUT_MS = 120_000;
const LIST_LOCK_POLL_MS = 200;
// A lock whose owner record is missing/unreadable (holder died between mkdir and the owner write) is treated as
// stale once the dir itself is this old — long enough that a live holder has certainly written its record.
const LIST_LOCK_ORPHAN_GRACE_MS = 10_000;
const numFlagOrEnv = (flag, env, dflt) => {
  const raw = flags[flag] !== undefined ? flags[flag] : process.env[env];
  const n = Number(raw);
  return raw !== undefined && raw !== true && raw !== '' && Number.isFinite(n) && n >= 0 ? n : dflt;
};
const listCacheTtlMs = () => numFlagOrEnv('cache-ttl-ms', 'LANE_POOL_LIST_CACHE_TTL_MS', DEFAULT_LIST_CACHE_TTL_MS);
const listScanTimeoutMs = () => numFlagOrEnv('scan-timeout-ms', 'LANE_POOL_LIST_SCAN_TIMEOUT_MS', DEFAULT_LIST_SCAN_TIMEOUT_MS);
const listContentionGraceMs = () => numFlagOrEnv('list-contention-grace-ms', 'LANE_POOL_LIST_CONTENTION_GRACE_MS', 8_000);
// #4122 — how old the free-lane list may be and still be consulted (`--free-list-max-age-ms` / env); `--no-free-list`
// disables the fast path outright (tests, or an operator who wants today's scan-only behavior back).
const freeListMaxAgeMs = () => numFlagOrEnv('free-list-max-age-ms', FREE_LANE_LIST_MAX_AGE_ENV, DEFAULT_FREE_LANE_LIST_MAX_AGE_MS);

function invalidateListCache(repo) {
  try { rmSync(LIST_CACHE_FILE(repo), { force: true }); } catch { /* best-effort — the fingerprint still guards */ }
  try { rmSync(VERDICT_MEMO_FILE(repo), { force: true }); } catch { /* best-effort — each entry's fingerprint still guards */ }
  try { rmSync(LANE_CLEAN_MEMO_FILE(repo), { force: true }); } catch { /* best-effort — each entry's fingerprint still guards */ }
}

// ── list --acquirable: per-lane "holds un-pushed work" memo ─────────────────────────────────────────
// WHY (live 2026-09-26 22:37Z, load ~25, 133 lanes): the daemon smoke's `list --acquirable --no-cache --limit=1`
// overran its 120s scan budget at lane-47. Traced: lanes 1..46 were UNLEASED but held work (dirty, or commits
// ahead that `aheadIsProvablyPushed` could not prove pushed), so the lease-first skip never applied and every
// scan re-ran the full dirty/ahead proof in each — `status` ×2, `rev-list`, `cherry`, `diff-tree | patch-id`
// (~0.6s/lane idle, ~2.5s/lane under load). The answer for such a lane does not change until its git state
// does, so the scan now remembers it.
//
// SOUNDNESS. Only NEGATIVE verdicts ("work lives here — not acquirable") are memoized, keyed on a STAT-ONLY
// fingerprint read before the probe (HEAD, the branch tip it names, the local `origin/<branch>` ref, packed-refs,
// `.git/index`, the lease marker — no git spawned) plus, for a DIRTY verdict, the stat of every path `git status`
// named (`dirtSignature` — so a clean that never touches `.git`, e.g. deleting untracked scratch, also misses). A reused entry can only under-report capacity, never hand a
// lane with work to `acquire` (and `acquire` re-verifies before any reset anyway, #2924). The staleness that
// remains — work that became pushed/landed on the REMOTE with nothing local changing, or a file deep inside a
// reported untracked DIRECTORY removed without the directory itself changing — is bounded by `--verdict-memo-max-age-ms` / LANE_POOL_VERDICT_MEMO_MAX_AGE_MS
// (default 10 min), staggered per lane so the whole memo never expires in one scan. A verdict computed after the
// scan deadline (a killed git reads as null) or on a failed `ls-remote` is never recorded. `--no-verdict-memo`
// disables it; provision/refresh drop it with the list cache.
const VERDICT_MEMO_FILE = (repo) => join(repo.poolDir, '.acquirable-verdict-memo.json');
const DEFAULT_VERDICT_MEMO_MAX_AGE_MS = 10 * 60_000;
// v2 (soak-main-red): a DIRTY entry also carries the stat signature of the very paths that made it dirty. A v1
// file (dirty entries with no signature) is simply ignored — every lane is re-proven once.
// v3 (card xwn53th): a CLEAN entry `{fp, tree, at, clean:true}` joins the file. A v2 reader treats ANY entry with
// `at`+`fp` as "held / not acquirable", so it would read every clean lane as holding work. Bumping the version
// makes an older lane-pool.mjs discard the file instead. ANY change to the shape or meaning of an entry written by
// `noteVerdict` MUST bump this constant (pinned by `lane-pool-clean-verdict-memo.test.mjs`).
// v4: failed local probes cannot be remembered as held, including litter-only dirt.
const VERDICT_MEMO_VERSION = 4;
// Upper bound on tracked files + directories a clean-lane tree signature will cover; a bigger tree is simply not
// memoized (the full probe runs) rather than turning every hit into a long stat walk.
const TREE_SIG_MAX_ENTRIES = 50_000;
const DIRT_SIG_MAX_PATHS = 200;
// A dirty path modified at/after the probe start could have changed between `git status` and our stat — its
// signature would then describe a tree the probe never saw. Such a verdict is not memoized (git's own "racily
// clean" rule). A whole-second mtime (a 1s-granularity filesystem truncates it down) widens the window by 1s.
const DIRT_SIG_COARSE_MTIME_MARGIN_MS = 1000;

/**
 * soak-main-red — stat signature (mtime + size, or `-` when gone) of the paths `git status` reported dirty. WHY:
 * the stat-only fingerprint above sees only `.git` state, but the commonest way an unleased lane's dirt goes
 * away never touches `.git` at all — an agent deleting its untracked scratch, or an editor/tool writing a
 * tracked file back to its committed content. Every such clean changes one of these paths' stat, so it now
 * misses the memo on the very next scan instead of reading "holds work" for up to the memo's 10-minute max age
 * (live: `lane-acquire-under-load` — a lane freed that way 2s into five callers' 20s acquire waits was never
 * handed out; red on every daemon PR once sharding made the first scan reach it before the free). `null` = no
 * trustworthy signature (unparseable listing, too many paths, or a racy mtime) — the verdict is then not memoized.
 */
function dirtSignature(dir, paths, probeStartMs = null) {
  if (!Array.isArray(paths) || paths.length === 0 || paths.length > DIRT_SIG_MAX_PATHS) return null;
  const parts = [];
  for (const p of [...paths].sort()) {
    let sig = '-';
    try {
      const st = lstatSync(join(dir, p));
      const margin = st.mtimeMs % 1000 === 0 ? DIRT_SIG_COARSE_MTIME_MARGIN_MS : 0;
      if (probeStartMs !== null && st.mtimeMs >= probeStartMs - margin) return null;
      sig = `${st.mtimeMs}:${st.size}`;
    } catch { /* gone — '-' */ }
    parts.push(`${p}=${sig}`);
  }
  return parts.join('|');
}
const verdictMemoMaxAgeMs = () => numFlagOrEnv('verdict-memo-max-age-ms', 'LANE_POOL_VERDICT_MEMO_MAX_AGE_MS', DEFAULT_VERDICT_MEMO_MAX_AGE_MS);

/**
 * Card xwn53th (review round 1) — working-tree signature for a CLEAN verdict: a hash of the stat (mtime, ctime, size,
 * mode, inode; `-` when gone) of every TRACKED file plus every directory that holds one (and the root). The `.git` fingerprint
 * cannot see an unstaged edit to a tracked file (no index change) or a new untracked file; this does — an edit
 * changes the file's stat, a created/removed file changes its directory's mtime. One cheap `git ls-files -z`
 * (index read only: no status, no untracked scan, no network) supplies the file list. `null` = no trustworthy
 * signature (git failed, too many entries, or — when `probeStartMs` is given — an mtime at/after the probe start
 * that could have changed between this stat and the probe: git's own "racily clean" rule), so nothing is memoized.
 */
function treeSignature(dir, probeStartMs = null) {
  const lsArgs = ['ls-files', '-z'];
  let listing;
  try {
    // Keep this NUL-delimited listing raw, including any newline at the end of a path.
    listing = readGit(laneReadArgs(lsArgs), { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'], ...defaultGitTimeoutOpt(), ...readOnlyGitEnv(lsArgs), ...scanTimeoutOpt() });
  } catch { return null; }
  if (listing.includes('�')) return null; // a non-UTF-8 path decoded lossily could not be stat'd: no trustworthy signature
  const files = listing.split('\0').filter(Boolean);
  const dirs = new Set(['.']);
  for (const f of files) {
    let d = dirname(f);
    while (d !== '.' && !dirs.has(d)) { dirs.add(d); d = dirname(d); }
  }
  if (files.length + dirs.size > TREE_SIG_MAX_ENTRIES) return null;
  const h = createHash('sha1');
  for (const p of [...files, ...dirs].sort()) {
    let sig = '-';
    try {
      const st = lstatSync(join(dir, p));
      // ctime and mode too: a `chmod`, or `touch -r`/`cp -p` restoring an old mtime on a changed file, moves ctime
      // (which userspace cannot set) even when mtime+size look untouched — the same reason git's own index stat uses it.
      const newest = Math.max(st.mtimeMs, st.ctimeMs);
      const margin = newest % 1000 === 0 ? DIRT_SIG_COARSE_MTIME_MARGIN_MS : 0;
      if (probeStartMs !== null && newest >= probeStartMs - margin) return null;
      sig = `${st.mtimeMs}:${st.ctimeMs}:${st.size}:${st.mode}:${st.ino}`;
    } catch { /* gone — '-' */ }
    h.update(`${p}\0${sig}\n`);
  }
  return h.digest('hex');
}

/** Stat/read-only fingerprint of the lane state a dirty/ahead verdict depends on. `null` when unreadable. */
function laneVerdictFingerprint(dir, branch) {
  try {
    const gitDir = join(dir, '.git');
    const readRef = (ref) => { try { return readFileSync(join(gitDir, ref), 'utf8').trim(); } catch { return '-'; } };
    const statSig = (p) => { try { const s = statSync(join(gitDir, p)); return `${s.mtimeMs}:${s.size}`; } catch { return '-'; } };
    const head = readFileSync(join(gitDir, 'HEAD'), 'utf8').replace(/\r?\n$/, '');
    const tip = head.startsWith('ref: ') ? readRef(head.slice(5)) : head;
    const index = statSync(join(gitDir, 'index'));
    return [head, tip, readRef(`refs/remotes/origin/${branch}`), statSig('packed-refs'), `${index.mtimeMs}:${index.size}`, statSig(LEASE_FILENAME)].join('|');
  } catch {
    return null;
  }
}

function readVerdictMemo(repo) {
  if (flags['no-verdict-memo'] || verdictMemoMaxAgeMs() <= 0) return null;
  let m = null;
  try { m = JSON.parse(readFileSync(VERDICT_MEMO_FILE(repo), 'utf8')); } catch { /* none yet */ }
  const lanes = m && m.v === VERDICT_MEMO_VERSION && m.branch === repo.branch && m.lanes && typeof m.lanes === 'object' ? m.lanes : {};
  return { lanes, updates: new Map() };
}

/**
 * A lane's memoized verdict, if its fingerprint still matches and it is young enough:
 *   'held'  — a NEGATIVE verdict ("work lives here, not acquirable"; always on),
 *   'clean' — a POSITIVE verdict ("unleased, clean, nothing ahead"; opt-in, see below),
 *   null    — no usable entry, probe the lane.
 */
function verdictMemoState(memo, repo, n, nowMs) {
  const e = memo?.lanes?.[n];
  if (!e || typeof e.at !== 'number' || !e.fp) return null;
  const clean = e.clean === true;
  const maxAgeMs = clean ? cleanVerdictMemoMaxAgeMs() : verdictMemoMaxAgeMs();
  if (maxAgeMs <= 0) return null;
  const maxAge = maxAgeMs * (0.5 + ((n * 37) % 50) / 100); // staggered: 50%–99% of the max age
  if (nowMs - e.at >= maxAge || e.at > nowMs + 1000) return null;
  if (e.fp !== laneVerdictFingerprint(laneDir(repo, n), repo.branch)) return null;
  if (clean) return typeof e.tree === 'string' && e.tree === treeSignature(laneDir(repo, n)) ? 'clean' : null;
  // soak-main-red — a dirty verdict also needs its dirty paths untouched (see `dirtSignature`).
  if (e.dirty) return typeof e.dirt === 'string' && Array.isArray(e.paths) && e.dirt === dirtSignature(laneDir(repo, n), e.paths) ? 'held' : null;
  return 'held';
}

/**
 * Card xwn53th (build-daemon tick overrun) — OPT-IN reuse of a CLEAN lane's acquirable verdict. Off by default
 * (env LANE_POOL_CLEAN_VERDICT_MEMO_MAX_AGE_MS / --clean-verdict-memo-max-age-ms unset or 0), so every existing
 * caller keeps today's behaviour exactly. The build daemon turns it on for its planning read: with ~60 clean
 * lanes, re-running `git status` + `rev-list` in each of them every 120 s tick was ~50 s of the tick.
 * SOUNDNESS. The stat-only fingerprint covers HEAD, the branch tip, origin/<branch>, packed-refs, `.git/index` and
 * the lease marker, so a lease taken, a commit, a stage or a reset all miss. A clean entry ALSO carries a
 * working-tree signature (`treeSignature`: stat of every tracked file and its directories), so an unstaged edit,
 * a deleted tracked file or a new untracked file misses too — a reused clean verdict matches a full scan in those
 * states, not just within a max age. What remains (an untracked file written INSIDE an ignored or untracked-only
 * directory the signature does not list, with the parent unchanged) is bounded by the max age (staggered per lane),
 * and a wrong "acquirable" is caught downstream: `acquire` re-verifies the lane before any reset (#2924). Only
 * fully clean lanes are recorded (no lease, no uncommitted path, nothing ahead, and not an "ahead but provably
 * pushed" lane whose answer depends on the live remote).
 */
const cleanVerdictMemoMaxAgeMs = () => numFlagOrEnv('clean-verdict-memo-max-age-ms', 'LANE_POOL_CLEAN_VERDICT_MEMO_MAX_AGE_MS', 0);

function noteVerdict(memo, n, fp, info, remoteShasBox, dir = null, probeStartMs = null, treeSig = null) {
  if (!memo) return;
  const doa = info?.dirtyOrAhead;
  const holdsWork = !!doa && (doa.dirty || doa.ahead > 0);
  if (!holdsWork && cleanVerdictMemoMaxAgeMs() > 0) {
    const fullyClean = !!doa && fp && treeSig && !doa.probeFailed && info.exists && !info.lease && doa.uncommitted === 0 && doa.ahead === 0 && !doa.aheadPushed;
    memo.updates.set(n, fullyClean ? { fp, tree: treeSig, at: Date.now(), clean: true } : null);
    return;
  }
  // Card xzxi69a — an env-off scan (every `acquire`, any CLI `list`) finds a lane clean but may not RECORD one; it
  // must also not DELETE the opt-in clean entry another caller (the build daemon) wrote. Deleting it made the
  // daemon re-probe the whole pool each tick (83 s cold vs 16 s warm). The entry stays validated on read (env on,
  // fingerprint, tree signature, max age), so leaving it is sound.
  if (!holdsWork) return;
  let provable = holdsWork && !doa.probeFailed && fp && !(doa.ahead > 0 && !doa.dirty && remoteShasBox?.failed);
  let dirt = null;
  if (provable && doa.dirty) {
    dirt = dir ? dirtSignature(dir, doa.dirtyPaths, probeStartMs) : null;
    if (dirt === null) provable = false; // no trustworthy signature ⇒ re-prove next scan rather than risk a stale "dirty"
  }
  memo.updates.set(n, provable
    ? { fp, at: Date.now(), dirty: !!doa.dirty, ahead: doa.ahead, ...(doa.dirty ? { paths: [...doa.dirtyPaths], dirt } : {}) }
    : null);
}

function writeVerdictMemo(repo, memo) {
  if (!memo || memo.updates.size === 0) return;
  const file = VERDICT_MEMO_FILE(repo);
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    // Merge onto the LATEST file (a concurrent scan may have written other lanes meanwhile), then tmp+rename.
    const cur = readVerdictMemo(repo)?.lanes ?? {};
    const lanes = { ...cur };
    for (const [n, e] of memo.updates) {
      if (e) lanes[n] = e;
      else delete lanes[n];
    }
    writeFileSync(tmp, JSON.stringify({ v: VERDICT_MEMO_VERSION, branch: repo.branch, lanes }) + '\n');
    renameSync(tmp, file);
  } catch { try { rmSync(tmp, { force: true }); } catch { /* ignore */ } }
}

// ── list --acquirable: per-lane reuse of a CLEAN verdict (card xkv3p37) ─────────────────────────────
// WHY (live 2026-10-09, load ~18-26, 90-101 lanes): the builder's dispatch-plan read overran its 120s budget,
// planned with zero free lanes and launched nothing. Measured: ~70% of the scan was `git status --porcelain` in
// each of ~64 CLEAN, unleased lanes (~100ms each idle, 3-4x that under a launchd-throttled daemon), redone from
// scratch on EVERY scan. The whole-list cache rarely helps: its fingerprint covers every unleased lane's
// `.git/index`, and agents run read-only git in unleased lanes all the time, so ANY one of them invalidates
// all 90. This memo moves the same idea to per-lane granularity: a lane whose cheap signals are unchanged keeps
// its clean verdict, so a re-scan probes only the lanes that actually changed.
//
// CHEAP SIGNALS, no git spawned: `laneVerdictFingerprint` (HEAD, branch tip, origin/<branch>, packed-refs,
// `.git/index`, lease marker) + `shallowTreeSignature` (stat of the lane root and of every entry directly in
// it). So a lease, a commit, a stage/reset, a new or deleted file at the root or one level down (its directory's
// mtime moves), or an in-place edit of a root-level file all miss and re-probe. What it cannot see — an in-place
// edit of a tracked file two or more levels deep, with nothing else changing — is bounded by the reuse window
// (`--lane-clean-reuse-ms` / LANE_POOL_LIST_LANE_CLEAN_REUSE_MS, default 5 min, staggered per lane).
//
// SOUNDNESS. Same contract as the whole-list cache above: `list --acquirable` is a CAPACITY read, never a claim.
// `acquire` never trusts it — the O_EXCL lease claim plus the fresh dirty/ahead re-verify right before the reset
// (#2924/#3390) still run on every lane it hands out, so a stale "clean" costs at most a refused candidate, never
// a clobbered lane. Only FULLY clean lanes are recorded (no lease marker, nothing uncommitted, nothing ahead, not
// an "ahead but provably pushed" lane whose answer depends on the live remote, no failed probe). Off for
// `--no-cache` and a list-cache TTL of 0 (the soak world): a caller that asked for a fresh scan gets one.
const LANE_CLEAN_MEMO_FILE = (repo) => join(repo.poolDir, '.list-acquirable-clean-memo.json');
const LANE_CLEAN_MEMO_VERSION = 1;
const DEFAULT_LANE_CLEAN_REUSE_MS = 5 * 60_000;
const SHALLOW_SIG_MAX_ENTRIES = 5_000;
const laneCleanReuseMs = () => numFlagOrEnv('lane-clean-reuse-ms', 'LANE_POOL_LIST_LANE_CLEAN_REUSE_MS', DEFAULT_LANE_CLEAN_REUSE_MS);

/**
 * Stat signature of the lane root and every entry directly in it (`.git` excluded — the fingerprint covers it).
 * `null` = no trustworthy signature (unreadable, too many entries, or — with `probeStartMs` — an entry changed
 * at/after the probe start: git's "racily clean" rule, as in `treeSignature`).
 */
function shallowTreeSignature(dir, probeStartMs = null) {
  let names;
  try { names = readdirSync(dir).filter((name) => name !== '.git').sort(); } catch { return null; }
  if (names.length > SHALLOW_SIG_MAX_ENTRIES) return null;
  const h = createHash('sha1');
  for (const name of ['.', ...names]) {
    let sig = '-';
    try {
      const st = lstatSync(join(dir, name));
      const newest = Math.max(st.mtimeMs, st.ctimeMs);
      const margin = newest % 1000 === 0 ? DIRT_SIG_COARSE_MTIME_MARGIN_MS : 0;
      if (probeStartMs !== null && newest >= probeStartMs - margin) return null;
      sig = `${st.mtimeMs}:${st.ctimeMs}:${st.size}:${st.mode}:${st.ino}`;
    } catch { /* gone — '-' */ }
    h.update(`${name}\0${sig}\n`);
  }
  return h.digest('hex');
}

function readLaneCleanMemo(repo) {
  let m = null;
  try { m = JSON.parse(readFileSync(LANE_CLEAN_MEMO_FILE(repo), 'utf8')); } catch { /* none yet */ }
  const lanes = m && m.v === LANE_CLEAN_MEMO_VERSION && m.branch === repo.branch && m.lanes && typeof m.lanes === 'object' ? m.lanes : {};
  return { lanes, updates: new Map(), maxAgeMs: laneCleanReuseMs() };
}

/** Is lane `n`'s recorded clean verdict still usable? Every cheap signal must match, and it must be young enough. */
function laneCleanReusable(cleanMemo, repo, n, nowMs) {
  const e = cleanMemo?.lanes?.[n];
  if (!e || typeof e.at !== 'number' || !e.fp || !e.tree) return false;
  const maxAge = cleanMemo.maxAgeMs * (0.5 + ((n * 37) % 50) / 100); // staggered: 50%–99% of the window
  if (nowMs - e.at >= maxAge || e.at > nowMs + 1000) return false;
  const dir = laneDir(repo, n);
  if (readLease(dir)) return false; // belt and braces: the fingerprint already covers the marker's stat
  return e.fp === laneVerdictFingerprint(dir, repo.branch) && e.tree === shallowTreeSignature(dir);
}

function noteLaneClean(cleanMemo, n, fp, info, tree) {
  if (!cleanMemo) return;
  const doa = info?.dirtyOrAhead;
  const fullyClean = !!doa && !!fp && !!tree && !doa.probeFailed && info.exists && !info.lease &&
    !doa.dirty && doa.uncommitted === 0 && doa.ahead === 0 && !doa.aheadPushed;
  cleanMemo.updates.set(n, fullyClean ? { fp, tree, at: Date.now() } : null);
}

function writeLaneCleanMemo(repo, cleanMemo) {
  if (!cleanMemo || cleanMemo.updates.size === 0) return;
  const file = LANE_CLEAN_MEMO_FILE(repo);
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    // Merge onto the LATEST file (a concurrent scan may have written other lanes meanwhile), then tmp+rename.
    const lanes = { ...readLaneCleanMemo(repo).lanes };
    for (const [n, e] of cleanMemo.updates) {
      if (e) lanes[n] = e;
      else delete lanes[n];
    }
    writeFileSync(tmp, JSON.stringify({ v: LANE_CLEAN_MEMO_VERSION, branch: repo.branch, lanes }) + '\n');
    renameSync(tmp, file);
  } catch { try { rmSync(tmp, { force: true }); } catch { /* ignore */ } }
}
// Stat-only fingerprint of the pool's lease state: which lanes exist + each marker's mtime (0 = no marker).
//
// soak-main-red (2026-09-26) — for an UNLEASED lane, also its `.git/index` stat. An unleased lane holding work
// (dirty, or unpushed-ahead) becomes acquirable when that work is cleaned IN PLACE — `git checkout -- <path>` /
// `git restore` / `git stash` / `reset --hard` / a commit — none of which touch a lease marker, but every one of
// which rewrites the index. Without this the cached "not acquirable" answer outlived the clean for the full
// cache TTL (30s): every `acquire --wait-ms=<W>` caller with W < TTL kept reading the same stale `[]` and gave
// up with "no lane" while a lane sat free — the production (TTL 30s) twin of the per-lane memo bug that turned
// break `lane-acquire-under-load` red (the soak world itself runs with the list cache off, TTL 0, so the soak
// caught only the memo half; this half is pinned by lane-pool-list-cache.test.mjs). The scan's own git runs with
// GIT_OPTIONAL_LOCKS=0, so scanning never rewrites the index itself — no self-invalidation. LEASED lanes are
// deliberately left out: an agent working inside one churns its index constantly, and a live lease already
// excludes the lane regardless of its tree, so including it would only thrash the cache for no answer change.
function leaseFingerprint(repo) {
  return existingLanes(repo)
    .map((n) => {
      let m = 0;
      try { m = statSync(LEASE_MARKER(laneDir(repo, n))).mtimeMs; } catch { /* no marker */ }
      if (m !== 0) return `${n}:${m}`;
      let idx = '-';
      try { const s = statSync(join(laneDir(repo, n), '.git', 'index')); idx = `${s.mtimeMs}/${s.size}`; } catch { /* no index */ }
      return `${n}:0:${idx}`;
    })
    .join(',');
}
// Inputs that change the ANSWER (not just its freshness) — a cache written under a different reader TTL, branch
// or reap setting is a miss, never reused.
const listCacheKey = (repo) => `${repo.branch}|ttl=${ttlMsFromFlags()}|reap=${flags['no-reap'] ? 0 : 1}`;

function readListCache(repo, nowMs, cacheTtlMs, callerDeadlineMs = null) {
  let c;
  try { c = JSON.parse(readFileSync(LIST_CACHE_FILE(repo), 'utf8')); } catch { return null; }
  if (!c || c.v !== 1 || !Array.isArray(c.paths) || typeof c.writtenAt !== 'number') return null;
  if (c.key !== listCacheKey(repo)) return null;
  if (nowMs - c.writtenAt >= cacheTtlMs || c.writtenAt > nowMs + 1000) return null; // expired (or clock-skewed)
  // Acquire only needs candidates: atomic claim + re-verification still decide whether a lane is safe.
  // lane-pool-acquire-contention-grace.test.mjs covers default-grace lease churn and, separately,
  // refusing a stale-listed foreign lease without overwriting it; claim/re-verify regressions cover reset safety.
  // A snapshot with no currently unleased candidates must check its fingerprint so a newly released lane
  // is visible immediately, including to a --wait-ms=0 caller inside the grace window.
  if (callerDeadlineMs !== null && nowMs - c.writtenAt < listContentionGraceMs()
    && c.paths.some((dir) => !liveLease(dir, nowMs, ttlMsFromFlags()))) return c.paths;
  if (c.fingerprint !== leaseFingerprint(repo)) return null; // a lease changed since the scan
  return c.paths;
}
function writeListCache(repo, paths) {
  const file = LIST_CACHE_FILE(repo);
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    // soak-main-red — the fingerprint is the one `scanAcquirable` captured right AFTER its reap and BEFORE its
    // first per-lane probe (`lastScanFingerprint`), never one read after the scan. Read after, a lease released
    // or a tree cleaned MID-scan — after its lane was already probed as not-acquirable — was folded into the
    // fingerprint, so the stale answer then validated for the whole TTL. Read before, any such change reads as a
    // mismatch and the next caller rescans (cheap: the per-lane verdict memo skips every unchanged lane).
    // Falls back to a fresh read only if no scan ran in this process. Then tmp+rename so a concurrent reader
    // never sees a half-written file.
    const fingerprint = lastScanFingerprint ?? leaseFingerprint(repo);
    writeFileSync(tmp, JSON.stringify({ v: 1, writtenAt: Date.now(), key: listCacheKey(repo), fingerprint, paths }) + '\n');
    renameSync(tmp, file);
  } catch { try { rmSync(tmp, { force: true }); } catch { /* ignore */ } }
}

const pidAlive = (pid) => {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
};
function readLockOwner(repo) {
  try { return JSON.parse(readFileSync(join(LIST_LOCK_DIR(repo), 'owner.json'), 'utf8')); } catch { return null; }
}
// Stale = the holder is provably gone (same host, pid dead) OR it has held longer than a scan may run at all
// (the scan timeout makes a live holder give up by then), OR its owner record never appeared.
function listLockIsStale(repo, owner, nowMs, scanTimeoutMs) {
  if (!owner) {
    try { return nowMs - statSync(LIST_LOCK_DIR(repo)).mtimeMs > LIST_LOCK_ORPHAN_GRACE_MS; } catch { return false; }
  }
  if (owner.host === hostname() && !pidAlive(owner.pid)) return true;
  const started = Number(owner.startedAt);
  return !Number.isFinite(started) || nowMs - started > scanTimeoutMs + LIST_LOCK_ORPHAN_GRACE_MS;
}
function tryTakeListLock(repo) {
  try {
    mkdirSync(LIST_LOCK_DIR(repo)); // atomic create-or-fail — exactly one winner
  } catch (e) {
    if (e.code === 'EEXIST') return false;
    throw e;
  }
  try { writeFileSync(join(LIST_LOCK_DIR(repo), 'owner.json'), JSON.stringify({ pid: process.pid, host: hostname(), startedAt: Date.now() }) + '\n'); } catch { /* orphan grace covers it */ }
  return true;
}
function releaseListLock(repo) {
  // Only remove a lock that is still OURS — a waiter may have taken over a lock it judged stale.
  const owner = readLockOwner(repo);
  if (owner && (owner.pid !== process.pid || owner.host !== hostname())) return;
  try { rmSync(LIST_LOCK_DIR(repo), { recursive: true, force: true }); } catch { /* best-effort */ }
}
// Take over a stale lock: re-read the owner right before removing, and only remove it if it is still the SAME
// stale owner — narrows (does not close) the window where two waiters both judge it stale. Losing that race just
// means two scans run; the answer is still correct.
function takeOverStaleListLock(repo, staleOwner) {
  const now = readLockOwner(repo);
  if (JSON.stringify(now) !== JSON.stringify(staleOwner)) return false;
  try { rmSync(LIST_LOCK_DIR(repo), { recursive: true, force: true }); } catch { return false; }
  log(`  list --acquirable: took over a stale scan lock (${staleOwner ? `pid ${staleOwner.pid}@${staleOwner.host}` : 'no owner record'}) (#xn432dz)`);
  return tryTakeListLock(repo);
}

// The actual scan. `limit` stops at N acquirable lanes (a truncated answer — never cached). Fails the whole scan,
// cleanly, if it overruns `scanTimeoutMs` (see `scanDeadlineMs`: a result produced past the deadline may rest on
// a killed git probe, so it is discarded rather than returned).
//
// xkv3p37 — `reuseClean` turns on the per-lane clean-verdict reuse (`LANE_CLEAN_MEMO_FILE`); only cached-mode
// callers pass it. `partialOnOverrun` (only `list --acquirable` itself, never `acquire`) makes an overrun return
// the lanes ALREADY PROVEN acquirable instead of throwing, provided there is at least one: each of those lanes
// finished its whole probe inside the deadline, so the answer is a sound LOWER bound on capacity — only the lane
// in flight at the deadline (whose git may have been killed and read fail-open) is dropped. Live, the builder
// read a thrown overrun as "zero free lanes" and launched nothing; 40 proven lanes are a far truer answer. Such
// a result is flagged in `lastScanPartial` and never cached. Zero proven lanes still throws: then nothing is known.
let lastScanFingerprint = null;
let lastScanPartial = null;
function scanAcquirable(repo, { limit = null, scanTimeoutMs, reuseClean = false, partialOnOverrun = false, publishPartial = null }) {
  const startedMs = Date.now();
  scanDeadlineMs = scanTimeoutMs > 0 ? startedMs + scanTimeoutMs : null;
  lastScanPartial = null;
  const overrun = () => scanDeadlineMs !== null && Date.now() > scanDeadlineMs;
  let memo = null;
  let cleanMemo = null;
  const out = [];
  const publishable = []; // lanes proven acquirable by a SOUND probe: the only ones handed to lock waiters
  const overrunFail = (where) => {
    scanDeadlineMs = null;
    if (partialOnOverrun && out.length > 0) {
      lastScanPartial = { where, proven: out.length };
      throw Object.assign(new Error('partial'), { partialScan: true });
    }
    throw Object.assign(new Error(`list --acquirable scan exceeded its ${scanTimeoutMs}ms budget ${where} (pool "${repo.name}" under ${repo.poolDir}) — refusing to return a partial/unsound answer. Raise --scan-timeout-ms / LANE_POOL_LIST_SCAN_TIMEOUT_MS, or check for a hung git (#xn432dz)`), { scanTimeout: true });
  };
  try {
    const nowMs = startedMs;
    const ttlMs = ttlMsFromFlags();
    // #3449 — run the SAME provably-dead-ghost reap `acquire` runs (`reapDeadLeasesInPool`, #2748) before
    // filtering. Previously only a fresh `acquire` triggered it, so `dispatch-plan.mjs`'s read-only capacity
    // check (`list --acquirable`) could under-report a pool saturated with ghost leases forever: nothing ever
    // called `acquire` to clear them, because the low-capacity reading is exactly what makes nothing call it.
    // `--no-reap` (tests) opts out identically to `acquire`'s own flag. (#xn432dz: with the cache this now runs
    // at most once per cache TTL per pool, not once per caller.)
    reapDeadLeasesInPool(repo, nowMs, ttlMs);
    if (overrun()) overrunFail('during the ghost-lease reap');
    lastScanFingerprint = leaseFingerprint(repo); // soak-main-red — see writeListCache: post-reap, pre-probe
    // #3383 — ONE shared lazy `ls-remote` for this whole `list --acquirable` pass (see `laneAcquirableInfo`),
    // not one per lane — keeps this a cheap, at-most-one-network-call read, same cost shape as `cmdAcquire`'s
    // own auto-pick.
    const remoteShasBox = { value: null };
    memo = readVerdictMemo(repo);
    cleanMemo = reuseClean && laneCleanReuseMs() > 0 ? readLaneCleanMemo(repo) : null;
    for (const n of existingLanes(repo)) {
      let ok = false;
      let probeUnsound = false; // a failed probe may read fail-open; such a lane is never published mid-scan
      const memoState = verdictMemoState(memo, repo, n, Date.now());
      if (memoState === 'clean') ok = true;
      else if (memoState === null && laneCleanReusable(cleanMemo, repo, n, Date.now())) ok = true; // xkv3p37
      else if (memoState === null) {
        const fp = memo || cleanMemo ? laneVerdictFingerprint(laneDir(repo, n), repo.branch) : null;
        const probeStartMs = Date.now();
        // xkv3p37 — like `treeSig` below, read BEFORE the probe; skipped for a leased lane (never recorded clean).
        const shallowSig = cleanMemo && !readLease(laneDir(repo, n)) ? shallowTreeSignature(laneDir(repo, n), probeStartMs) : null;
        // Taken BEFORE the probe (like `fp`): an edit landing after this stat changes the signature, so it can
        // only ever cost a re-probe, never a stale "clean".
        // Skipped for a live-leased lane: its probe returns at once and it is never recorded clean, so the walk
        // would be pure waste on the (many) leased lanes of a real pool.
        const treeSig = memo && cleanVerdictMemoMaxAgeMs() > 0 && !leaseDisqualifiesAcquire(readLease(laneDir(repo, n)), nowMs, ttlMs)
          ? treeSignature(laneDir(repo, n), probeStartMs) : null;
        const info = laneAcquirableInfo(repo, n, remoteShasBox, nowMs, ttlMs);
        ok = isLaneAcquirable(info, nowMs, ttlMs);
        probeUnsound = Boolean(info?.dirtyOrAhead?.probeFailed);
        if (overrun()) overrunFail(`at lane-${n}`); // before noteVerdict: a past-deadline verdict may rest on a killed git
        noteVerdict(memo, n, fp, info, remoteShasBox, laneDir(repo, n), probeStartMs, treeSig);
        noteLaneClean(cleanMemo, n, fp, info, shallowSig);
      }
      if (overrun()) overrunFail(`at lane-${n}`);
      if (ok) {
        out.push(n);
        if (publishPartial && !probeUnsound) {
          publishable.push(n);
          publishPartial(publishable.filter((m) => !isHistoryQuarantined(repo, m)).map((m) => laneDir(repo, m)));
        }
        if (limit !== null && out.length >= limit) break; // #xn432dz --limit: stop once N are found
      }
    }
    return out.filter((n) => !isHistoryQuarantined(repo, n)).map((n) => laneDir(repo, n));
  } catch (e) {
    if (e && e.partialScan) return out.filter((n) => !isHistoryQuarantined(repo, n)).map((n) => laneDir(repo, n)); // xkv3p37 — see `partialOnOverrun` above
    throw e;
  } finally {
    scanDeadlineMs = null;
    // Also on an overrun: every verdict recorded so far finished inside the deadline, so the NEXT scan skips
    // those lanes and gets further — a scan that times out under load still makes the next one cheaper.
    writeVerdictMemo(repo, memo);
    writeLaneCleanMemo(repo, cleanMemo);
  }
}

// Single-flight wrapper: cache hit ⇒ no scan; else take the lock and scan, or wait (bounded) for the holder's
// result. Waiting is bounded by the scan timeout + grace — past that the lock is stale by definition and taken
// over, so a waiter can never outlive a holder that is itself bounded.
//
// #xj2k2pp — `callerDeadlineMs` (optional: an absolute `Date.now()`-comparable deadline, the CALLING acquire's
// own `--wait-ms` bound) additionally bounds ONLY this function's "sit out someone ELSE's lock" branch below —
// never the scan's own `scanTimeoutMs` budget (that stays exactly as `lane-pool-acquire-scan-wait-decouple.
// test.mjs` pins: a genuinely longer-lived sibling caller sharing the SAME lock still gets the full scan; this
// caller shrinking that shared budget to ITS OWN smaller wait-ms would truncate the answer out from under that
// sibling too). Soak-scale live evidence (14 lanes / 5 callers, card xj2k2pp): with no such bound, a caller
// whose OWN `--wait-ms` had long elapsed still sat in the `sleepSyncMs` loop below until either the lock
// holder's scan actually finished or the lock's OWN (far larger) staleness grace elapsed — 3.4x its wait in the
// worst observed case. `null` (the default, e.g. `list --acquirable`'s own direct callers) reproduces the
// prior behavior exactly: no caller-side bound, only the scan/lock's own.
// A quarantine record can land after a list was cached, so every answer (cache hit or fresh) is re-filtered.
function acquirableListCached(repo, opts) {
  const paths = acquirableListCachedRaw(repo, opts); // may wait on a scan lock: snapshot records AFTER it returns
  const quarantined = new Set(existingLanes(repo).filter((n) => isHistoryQuarantined(repo, n)).map((n) => laneDir(repo, n)));
  return quarantined.size ? paths.filter((p) => !quarantined.has(p)) : paths;
}
// True when the last cached-list call returned a RUNNING scan's partial hand-off: capacity is still unknown, so the
// caller must keep treating the scan as unfinished (never grow/recover on it).
let lastListWasLockPartial = false;
function acquirableListCachedRaw(repo, { limit, scanTimeoutMs, cacheTtlMs, callerDeadlineMs = null, scanStartDeadlineMs = null, partialOnOverrun = false, acceptPartial = false }) {
  lastListWasLockPartial = false;
  const slice = (paths) => (limit !== null ? paths.slice(0, limit) : paths);
  const hit = readListCache(repo, Date.now(), cacheTtlMs, callerDeadlineMs);
  if (hit) return slice(hit);
  // xkv3p37 — cached-mode scans reuse per-lane clean verdicts (off when caching itself is off: TTL 0).
  const scanOpts = { scanTimeoutMs, reuseClean: cacheTtlMs > 0, partialOnOverrun };
  const checkScanStartDeadline = () => {
    if (scanStartDeadlineMs !== null && Date.now() >= scanStartDeadlineMs) {
      throw Object.assign(new Error('default acquire deadline elapsed before scan startup'), { scanStartDeadline: true });
    }
  };
  // A --limit caller never scans on the cache's behalf (its answer is truncated); it takes a hit if there is
  // one, else runs its own short early-stopping scan uncached.
  if (limit !== null) {
    checkScanStartDeadline();
    return scanAcquirable(repo, { ...scanOpts, limit });
  }
  const waitDeadline = Date.now() + (scanTimeoutMs > 0 ? scanTimeoutMs : DEFAULT_LIST_SCAN_TIMEOUT_MS) + LIST_LOCK_ORPHAN_GRACE_MS;
  for (;;) {
    let mine = tryTakeListLock(repo);
    if (!mine) {
      const owner = readLockOwner(repo);
      if (listLockIsStale(repo, owner, Date.now(), scanTimeoutMs)) mine = takeOverStaleListLock(repo, owner);
    }
    if (mine) {
      const lockHeldAt = Date.now();
      let scanned = false;
      try {
        // Re-check under the lock: the previous holder may have just written a fresh result.
        const again = readListCache(repo, Date.now(), cacheTtlMs, callerDeadlineMs);
        if (again) return again;
        checkScanStartDeadline();
        scanned = true;
        // Publish each proven-free lane as the scan finds it so waiting `acquire` callers can claim one now.
        const myOwner = readLockOwner(repo);
        const publishPartial = myOwner ? (lanes) => publishPartialFree(LIST_LOCK_DIR(repo), myOwner, lanes) : null;
        const paths = scanAcquirable(repo, { ...scanOpts, limit: null, publishPartial });
        if (!lastScanPartial && !laneEligibilityProbeFailed) writeListCache(repo, paths); // a partial answer is a lower bound — never cached
        return paths;
      } finally {
        releaseListLock(repo);
        if (scanned && process.env.LANE_POOL_ACQUIRE_DEBUG === '1') log(`__SCAN_LOCK_HELD_MS__=${Date.now() - lockHeldAt}`);
      }
    }
    // An acquire waiter takes whatever the running scan has already proven free (candidates only; each is
    // claimed + re-verified fresh by the caller) instead of sitting out the rest of a whole-pool scan.
    if (acceptPartial) {
      const part = readPartialFree(LIST_LOCK_DIR(repo), readLockOwner(repo));
      if (part.length) { lastListWasLockPartial = true; return part; }
    }
    // #xj2k2pp — checked BEFORE the poll sleep, and every iteration: this caller does not own the lock, so
    // every ms spent here is spent waiting on SOMEONE ELSE's scan. That is LOCK CONTENTION, a distinct,
    // reportable reason from "a completed scan found nothing" or "the scan itself hung" — never silently
    // absorbed into either. Thrown, not returned, so `cmdAcquire`'s poll loop treats it exactly like the
    // existing `scanTimeout` signal (candidate list empty this round, deadline re-checked, growth refused).
    if (callerDeadlineMs !== null && Date.now() >= callerDeadlineMs) {
      throw Object.assign(
        new Error('gave up waiting for the shared acquirability-scan lock: this call\'s own --wait-ms elapsed while a different holder\'s scan was still running (lock contention)'),
        { lockContention: true },
      );
    }
    sleepSyncMs(Math.min(jitteredDelayMs(LIST_LOCK_POLL_MS), callerDeadlineMs === null ? Infinity : Math.max(0, callerDeadlineMs - Date.now())));
    const fresh = readListCache(repo, Date.now(), cacheTtlMs, callerDeadlineMs);
    if (fresh) return fresh;
    if (Date.now() > waitDeadline) {
      // Should be unreachable (the lock goes stale first), but never hang: scan ourselves, uncached.
      checkScanStartDeadline();
      log(`  list --acquirable: gave up waiting for the scan lock after ${scanTimeoutMs}ms+grace — scanning uncached (#xn432dz)`);
      return scanAcquirable(repo, { ...scanOpts, limit: null });
    }
  }
}

function cmdList(repo) {
  let paths = existingLanes(repo).map((n) => laneDir(repo, n));
  // #2426 — `--acquirable` drops any lane a picker must not couple an item onto: one holding a LIVE (foreign)
  // lease or someone's un-pushed work. The parallel /workflow dispatch used the bare list and assigned items to
  // held lanes by position, so a foreign-leased lane's item was carried with zero work. Filtering here (same
  // decision core `acquire` uses) is the throughput fix — the batch holds no leases, so every live lease it sees
  // is foreign; `isLaneAcquirable` excludes all live leases, which is exactly the set to skip.
  // An empty/unprovisioned pool has nothing to scan (and maybe no pool dir to hold a lock) — skip straight out.
  if (flags.acquirable && paths.length) {
    let limit = null;
    if (flags.limit !== undefined) {
      limit = Number(flags.limit);
      if (!Number.isInteger(limit) || limit < 1) fail('--limit needs a positive integer (--limit=N)');
    }
    const scanTimeoutMs = listScanTimeoutMs();
    const cacheTtlMs = listCacheTtlMs();
    try {
      if (flags['no-cache'] || cacheTtlMs === 0) {
        // --no-cache forces a fresh scan (no read, no wait). A full fresh scan is still written back — it IS the
        // freshest answer — unless caching is disabled outright (TTL 0) or the answer is --limit-truncated.
        paths = scanAcquirable(repo, { limit, scanTimeoutMs, partialOnOverrun: true });
        if (limit === null && cacheTtlMs > 0 && !lastScanPartial) writeListCache(repo, paths);
      } else {
        paths = acquirableListCached(repo, { limit, scanTimeoutMs, cacheTtlMs, partialOnOverrun: true });
      }
      if (lastScanPartial) {
        log(`  ⚠ list --acquirable: the scan ran out of its ${scanTimeoutMs}ms budget ${lastScanPartial.where} — returning the ` +
          `${lastScanPartial.proven} lane(s) already proven acquirable (a lower bound on capacity; not cached) (xkv3p37)`);
      }
    } catch (e) {
      if (e && e.scanTimeout) fail(e.message);
      throw e;
    }
  }
  if (flags.json) process.stdout.write(JSON.stringify(paths, null, 2) + '\n');
  else paths.forEach((p) => process.stdout.write(p + '\n'));
}

function cmdPath(repo) {
  const n = Number(flags.lane);
  if (!Number.isInteger(n) || n < 1) fail('path needs --lane=<positive integer>');
  const dir = laneDir(repo, n);
  if (!existsSync(dir)) fail(`lane-${n} does not exist (${dir})`);
  process.stdout.write(dir + '\n');
}

function cmdRemove(repo) {
  assertReleaseReservedScoped();
  let targets;
  if (flags.all) targets = existingLanes(repo);
  else if (flags.lane !== undefined) targets = [Number(flags.lane)];
  else return fail('remove needs --lane=N or --all');
  // #2350 (review:changes on #745) — `remove` does an unconditional `rmSync(dir, {recursive,force})`, which
  // would destroy a RESERVED memory lane, its `agent-memory-src`, and all accrued memory — the exact wipe
  // #2350 exists to prevent. So a reserved lane is off-limits to `remove` the same way it is to
  // `refresh`/`release`: skipped (loud), never torn down. The ONE escape hatch is the deliberate
  // `--release-reserved` (single-lane; see assertReleaseReservedScoped). This runs REGARDLESS of any --force:
  // a reserved lane's whole point is to survive routine `remove --all` pool teardown.
  const removable = targets.filter((n) => {
    const lease = readLease(laneDir(repo, n));
    if (isReservedLease(lease) && !flags['release-reserved']) {
      log(`  lane-${n}: ${describeLease(lease)} — a PERMANENT reserved lane; remove refuses it. Pass --release-reserved --lane=${n} to deliberately tear it down.`);
      return false;
    }
    return true;
  });
  const dryRun = !!flags['dry-run'];
  const present = removable.filter((n) => existsSync(laneDir(repo, n)));
  const leases = new Map();
  const unreadableLeases = new Map();
  for (const n of present) {
    try { leases.set(n, readRemovalLease(laneDir(repo, n))); }
    catch (error) { unreadableLeases.set(n, `its lease file cannot be read (${error.message}); inspect it before retrying`); }
  }
  const keep = (n, reason) => {
    log(`  lane-${n}: kept — ${reason}`);
    if (!dryRun) process.exitCode = 1;
  };
  const why = whyBorrowed(repo, present);
  const remoteShasBox = { value: null };
  const free = present.filter((n) => {
    if (unreadableLeases.has(n)) { keep(n, unreadableLeases.get(n)); return false; }
    // Without --discard, refuse a foreign git folder before asking git what the lane holds.
    if (!flags.discard && foreignGitDir(laneDir(repo, n))) {
      keep(n, `${FOREIGN_GIT_DIR}, so unsaved or unpushed work in it cannot be checked; --discard deletes it anyway`);
      return false;
    }
    // No switch of `remove` deletes a lane with another repository in it.
    let nested = heldRepositoryReason(laneDir(repo, n), leases.get(n));
    // Nor one whose own settings put its work tree elsewhere, or cannot be read.
    if (!nested && existsSync(join(laneDir(repo, n), '.git'))) {
      try { laneEnvWithoutOwnFilters(laneDir(repo, n), LANE_GIT_ENV); } catch { nested = 'its work tree is another folder, or its settings cannot be read'; }
    }
    if (nested) { keep(n, nested); return false; }
    if (!flags.discard) {
      const work = newWorkIn(repo, n, remoteShasBox);
      if (work || remoteShasBox.failed) {
        keep(n, work?.reason ?? ORIGIN_UNASKED);
        return false;
      }
    }
    const borrowed = why(n);
    if (borrowed) keep(n, borrowed.reason);
    return !borrowed;
  });
  if (dryRun) {
    for (const n of free) log(`would remove lane-${n} (${laneDir(repo, n)})`);
    return;
  }
  trimTestBarrier('evaluated');
  // A live lease is the lane's lock already. An expired one is not: `acquire` may take it over, so we do that first.
  const { trashed, kept } = moveUnborrowedToTrash(repo, free.map((lane) => {
    const lease = leases.get(lane);
    return isLeaseStale(lease, Date.now(), ttlMsFromFlags()) ? { lane, expired: lease } : { lane, lease };
  }), remoteShasBox, { discard: !!flags.discard });
  for (const [n, { reason }] of kept) keep(n, reason);
  // A torn-down lane must stop receiving proxied page requests (#2139); a kept lane still serves.
  unmapLanes(repo, removable.filter((n) => trashed.has(n) || !present.includes(n)));
  for (const [n, trashDir] of trashed) {
    rmSync(trashDir, { recursive: true, force: true });
    log(`removed lane-${n} (${laneDir(repo, n)})`);
  }
}

// ── borrowed lanes — `remove` and `trim` delete a lane only when no other copy borrows from it ──
//
// The order: look, take the lane's own lock (a new borrower is refused from then on), look again, and only then move
// and delete. Until the second answer is there, a lane stays in its place, so no borrower ever loses its files.

/** One look for all `laneNums`. The answer: `n => null` (nobody borrows from it) or why lane n stays. A look that
 *  could not finish keeps every lane; `failed` then says why. */
function whyBorrowed(repo, laneNums) {
  if (!laneNums.length) return Object.assign(() => null, { failed: null });
  let found;
  try {
    const limitMs = borrowerLookLimitMs();
    log(`  borrower look: limit=${limitMs}ms (${process.env.LANE_POOL_BORROWER_LOOK_MS === undefined ? 'standard' : 'LANE_POOL_BORROWER_LOOK_MS, capped at standard'})`);
    found = findLaneBorrowers({ lanes: laneNums.map((n) => laneDir(repo, n)), ...borrowerPlaces(POOL_ROOT), limitMs });
  } catch (error) {
    found = { ok: false, reason: `borrower places unreadable: ${error.message}; inspect the named place before retrying` };
  }
  if (!found.ok) log(`  ⚠ no lane removed: ${found.reason}`);
  return Object.assign((n) => {
    if (!found.ok) return { kind: 'unknown', reason: `not known whether another copy borrows from it (${found.reason})` };
    const copies = found.borrowers.get(laneDir(repo, n)) || [];
    if (!copies.length) return null;
    return { kind: 'borrowed', reason: `borrowed by ${copies.slice(0, 3).join(', ')}${copies.length > 3 ? ` and ${copies.length - 3} more` : ''}` };
  }, { failed: found.ok ? null : found.reason });
}

/** Why removing the lane at `dir` would take another repository with it, or null. The one check of every removal:
 *  `remove` and `trim` ask it when they judge a lane and again, under the lane's lock, before it is moved. A worktree
 *  of the lane's own has its commits in the lane's git folder. A reserved `lease` is only removed when the lane's whole
 *  contents were given up by name, so its folders are not searched. */
export function heldRepositoryReason(dir, lease) {
  // Deinitialising a submodule empties its work tree, but its only commits may remain here.
  // Check before the reserved-lease exception too; unknown contents must keep the lane.
  const modules = join(dir, '.git', 'modules');
  let modulesStat;
  try { modulesStat = lstatSync(modules); } catch (error) {
    if (error.code !== 'ENOENT') return `its stored submodule repositories cannot be checked (${error.message})`;
  }
  if (modulesStat) {
    if (!modulesStat.isDirectory()) return 'its stored submodule repositories are not an ordinary directory';
    try {
      const entries = opendirSync(modules);
      try {
        if (entries.readSync()) return 'it holds stored submodule repositories (.git/modules)';
      } finally { entries.closeSync(); }
    } catch (error) { return `its stored submodule repositories cannot be read (${error.message})`; }
  }
  const state = nestedRepositoryState(dir, LANE_GIT_ENV);
  const gone = existsSync(join(dir, '.git', 'HEAD')) && !existsSync(join(dir, '.git', 'index'));
  const listed = nestedRepositoryReason(state) ?? (state === 'broken' || gone ? 'its index is damaged or missing' : null);
  if (listed || isReservedLease(lease)) return listed;
  try {
    const root = realpathSync(dir);
    const other = findRepositories(root).find((folder) => !leadsToOwnRecord(root, folder));
    return other ? `it holds another repository (${relative(root, other)})` : null;
  } catch (error) { return `it cannot be searched for repositories (${error.message})`; }
}

/** Lock the lanes, look again, and move those that nobody borrows from. A lane is locked by our own claim, which may
 *  replace the `expired` lease it was judged with, or by the live `lease` it already has (`remove` only). Our claims
 *  come off again from every lane that stays, also when something throws.
 *  @param {Array<{lane: number, expired?: object|null, lease?: object|null}>} picks
 *  @returns {{trashed: Map<number, string>, kept: Map<number, {kind: string, reason: string}>, failed: string|null}} */
function moveUnborrowedToTrash(repo, picks, remoteShasBox = { value: null }, { discard = false } = {}) {
  // Omitting proof is safe by default. Only remove's explicit --discard opts out.
  if (!discard && !remoteShasBox) throw new Error('removal requires preservation evidence');
  // Selection may already have asked origin. The checks under our claims need their own fresh answer.
  if (!discard) remoteShasBox.value = null;
  const trashed = new Map();
  const kept = new Map();
  const held = [];
  try {
    for (const { lane, expired = null, lease = null } of picks) {
      const claim = lease ? { lease } : claimLaneForRemoval(repo, lane, expired, discard ? null : remoteShasBox);
      if (claim.keep) kept.set(lane, claim.keep);
      else { held.push({ lane, ...claim }); trimTestBarrier('claimed'); }
    }
    const why = whyBorrowed(repo, held.map((h) => h.lane));
    trimTestBarrier('looked');
    for (const hold of held) {
      const { lane } = hold;
      const pick = picks.find((p) => p.lane === lane);
      const holds = heldRepositoryReason(laneDir(repo, lane), pick.lease ?? pick.expired);
      const stays = why(lane) || (holds && { kind: 'work', reason: holds }) || (!discard && newWorkIn(repo, lane, remoteShasBox))
        // Also after a later lane's question: once origin could not be asked, the run removes nothing more.
        || (!discard && remoteShasBox.failed ? { kind: 'unknown', reason: ORIGIN_UNASKED } : null)
        || (stillHeld(laneDir(repo, lane), hold) ? null : TRIM_REACQUIRED);
      const moved = stays ? { keep: stays } : moveClaimedLaneToTrash(repo, lane, hold);
      if (moved.keep) kept.set(lane, moved.keep);
      else trashed.set(lane, moved.trashDir);
    }
    return { trashed, kept, failed: why.failed };
  } finally {
    for (const { lane, session } of held) if (session && !trashed.has(lane)) dropOwnClaim(laneDir(repo, lane), session, lane);
  }
}

/** Is the lane still locked the way we locked it: by our claim (`session`), or by the `lease` it had? */
function stillHeld(dir, { session, lease }) {
  const now = readLease(dir);
  return lease ? sameLeaseVersion(now, lease) : now?.session === session;
}

/** May a caller that holds no lease treat the lane as nobody's? A live, incomplete or unreadable lease says no. */
function leaseAllowsRefresh(dir) {
  try {
    const lease = readRemovalLease(dir);
    return !lease || isLeaseStale(lease, Date.now(), ttlMsFromFlags());
  } catch { return false; }
}

/** Destruction requires readable, complete lease evidence; a missing marker alone means unclaimed. */
function readRemovalLease(dir) {
  const lease = readLease(dir, (error) => { throw error; });
  if (lease && (typeof lease.session !== 'string' || !lease.session.trim()
    || typeof lease.acquiredAt !== 'string' || !Number.isFinite(Date.parse(lease.acquiredAt)))) {
    throw new Error('incomplete lease identity or acquisition time');
  }
  return lease;
}

/** Take our own claim off a lane that stays. Another command may hold the short mutation lock just then, so try again
 *  for two seconds; a claim that is left behind would keep the lane out of use until it expires. Neither that nor a
 *  mutation lock that could not be released stops the run, whose moved lanes must still be deleted, but it exits 1. */
function dropOwnClaim(dir, session, n) {
  for (let i = 0; stillHeld(dir, { session }); i++) {
    if (i === 10) {
      process.exitCode = 1;
      return log(`  ⚠ lane-${n}: our own lock could not be taken off; it ends by itself`);
    }
    if (i) sleepSyncMs(200);
    try {
      // owner-operation: abandon this run's own temporary hold, the lane stays.
      takeMarkerIf(dir, (moved) => moved?.session === session, n);
    } catch (error) {
      log(`  lane-${n}: ${error.message}`);
      if (error.code === 'ELEASEMUTATIONRELEASE') process.exitCode = 1;
    }
  }
}

// ── trim (#4025) — shrink a pool that only ever grows toward a cap ──────────────────────────────────
//
// WHY. `provision --acquirable` grows the pool (via ACQUIRABLE_PROVISION_HEADROOM, see above) whenever nothing
// looks free, but nothing ever shrinks it back — the real WE pool grew to 118 lanes / 87GB, and
// `list --acquirable`'s own per-lane scan (bounded per #2547, but still O(pool size)) slowed from ~45s at 83
// lanes to ~90s at 118. `trim` is the missing other half: delete lane directories, oldest-numbered-kept-first
// (i.e. HIGHEST numbers removed first), down toward a cap — SAFE direction always wins, so a lane is only ever
// removed when every one of these holds:
//   • no live lease, or a lease `deadLeasePlan` (this file's shared reaper core, see above) classifies as
//     provably dead — never a bare "no lease" check alone, so a lane whose session died mid-build without
//     releasing is still eligible, exactly like the acquire-time ghost-lease backstop;
//   • never a RESERVED (permanent) lease — no flag overrides this, unlike `remove --release-reserved`; trim's
//     whole point is unattended, periodic, automatic capacity management, so it gets no deliberate-teardown
//     escape hatch;
//   • nothing uncommitted beyond the shared `we:scripts/lib/lane-litter.mjs` scratch allowlist;
//   • every commit ahead of `origin/<branch>` is provably pushed or patch-equivalent (the SAME bounded
//     `aheadIsProvablyPushed`/`effectiveDirtyOrAhead` machinery `list --acquirable` and `provision --acquirable`
//     already use — never a second, unbounded check);
//   • no other copy borrows its git data or its `node_modules` (see `moveUnborrowedToTrash` above).
// A lane failing any of these is left in place and reported — "N lanes hold unpushed/uncommitted work: lane-X…"
// — never silently skipped with no trace.
//
// Wired into `we:scripts/conveyor/lane-pool-health-watch.mjs`'s periodic pass so pools shrink automatically; see
// that file for the per-repo cap and cadence.

/** #4025 — the default lane-count CAP per pool, keyed by `repo.name` (the same key `PORT_BANDS` uses). An
 *  env override (`LANE_POOL_TRIM_MAX`) or an explicit `--max=N` both win over this; unknown pools fall back to
 *  {@link TRIM_DEFAULT_CAP_FALLBACK}. WE's default (60) leaves real headroom over its current live size; the
 *  constellation siblings' (20) leaves headroom over their real live sizes (16 / 13 when this was written) —
 *  see {@link trimCapFor}'s own docblock for how to re-derive these if the live pools grow past them again. */
const TRIM_DEFAULT_CAP = {
  'web-everything': 60,
  webeverything: 60,
  frontierui: 20,
  'plateau-app': 20,
};
const TRIM_DEFAULT_CAP_FALLBACK = 20;

/** `--max=N` > `LANE_POOL_TRIM_MAX` env > {@link TRIM_DEFAULT_CAP}[repo.name] > {@link TRIM_DEFAULT_CAP_FALLBACK}. */
function trimCapFor(repo) {
  if (flags.max !== undefined) {
    const n = Number(flags.max);
    if (!Number.isInteger(n) || n < 0) fail('trim needs --max=<non-negative integer>');
    return n;
  }
  const envRaw = process.env.LANE_POOL_TRIM_MAX;
  if (envRaw !== undefined && envRaw !== '') {
    const n = Number(envRaw);
    if (Number.isInteger(n) && n >= 0) return n;
  }
  return TRIM_DEFAULT_CAP[repo.name] ?? TRIM_DEFAULT_CAP_FALLBACK;
}

// ── acquire growth-on-empty (#3383) ──────────────────────────────────────────────────────────────────
// Live incident 2026-09-24: `trim`'s cap (above) shrinks the pool TOWARD a target, but `acquire`'s auto-pick
// had no corresponding ability to grow PAST it when genuinely starved — a 60-lane pool with only ~3-4
// acquirable lanes (the rest holding real uncommitted work or sitting un-provably-ahead of origin) made every
// single dispatch fail with "no free lane", however long `--wait-ms` waited, because nothing in that path ever
// considered cloning more capacity. This is the separate CEILING growth may push up to — always above the trim
// target, so trim and growth don't fight each other on every tick.
//
// Bounded the same two ways #4025 already bounds `provision --acquirable`'s growth (deliberately reusing that
// design, not inventing a third): a small per-call cap on brand-new clones (reaching it just means "ask
// again", never "clone dozens in one shot"), and an outright live remote-probe FAILURE stops growth entirely
// (fail-SAFE STOP, never fail-safe GROW) rather than risk misreading "we don't know" as "starved, so grow".

/** #3383 — the HARD ceiling `acquire`'s auto-pick may grow a pool up to, keyed by `repo.name` like
 *  {@link TRIM_DEFAULT_CAP}. Deliberately ABOVE the matching trim target (60→90, 20→30) — real headroom for a
 *  burst of concurrent dispatch to self-heal into, without racing trim's own shrink-back-down pass. `--hard-
 *  max=N` or the `LANE_POOL_HARD_MAX` env both override this per pool; unknown pools fall back to
 *  {@link ACQUIRE_HARD_MAX_FALLBACK}. */
const ACQUIRE_HARD_MAX = {
  'web-everything': 90,
  webeverything: 90,
  frontierui: 30,
  'plateau-app': 30,
};
const ACQUIRE_HARD_MAX_FALLBACK = 30;

/** `--hard-max=N` > `LANE_POOL_HARD_MAX` env > {@link ACQUIRE_HARD_MAX}[repo.name] > {@link ACQUIRE_HARD_MAX_FALLBACK}. */
function acquireHardMaxFor(repo) {
  if (flags['hard-max'] !== undefined) {
    const n = Number(flags['hard-max']);
    if (Number.isInteger(n) && n >= 0) return n;
    fail('acquire needs --hard-max=<non-negative integer>');
  }
  const envRaw = process.env.LANE_POOL_HARD_MAX;
  if (envRaw !== undefined && envRaw !== '') {
    const n = Number(envRaw);
    if (Number.isInteger(n) && n >= 0) return n;
  }
  return ACQUIRE_HARD_MAX[repo.name] ?? ACQUIRE_HARD_MAX_FALLBACK;
}

// #3383 — mirrors #4025's `ACQUIRABLE_PROVISION_MAX_NEW_DEFAULT` exactly (same small per-call cap, same
// rationale), but kept as its OWN constant/flag/env rather than shared: `provision --acquirable`'s cap tunes a
// human/orchestrator-driven bulk-provisioning call, this one tunes a single starved `acquire`'s own emergency
// growth — two different callers that happen to want the same default today should stay independently tunable.
const ACQUIRE_GROWTH_MAX_NEW_DEFAULT = 4;

/** `--growth-max-new=N` > `LANE_POOL_ACQUIRE_GROWTH_MAX_NEW` env > {@link ACQUIRE_GROWTH_MAX_NEW_DEFAULT}. An
 *  explicit 0 (flag or env) is honored — it disables acquire's own growth — so this parses like
 *  `trimCapFor`/`acquireHardMaxFor`, never `Number(x) || DEFAULT` (which reads "0" as unset). */
function acquireGrowthMaxNew() {
  const asNonNegInt = (raw) => {
    if (raw === undefined || raw === '' || raw === true) return null;
    const v = Number(raw);
    return Number.isInteger(v) && v >= 0 ? v : null;
  };
  return asNonNegInt(flags['growth-max-new'])
    ?? asNonNegInt(process.env.LANE_POOL_ACQUIRE_GROWTH_MAX_NEW)
    ?? ACQUIRE_GROWTH_MAX_NEW_DEFAULT;
}

/**
 * #3383 — called ONLY from `cmdAcquire`'s auto-pick path, ONLY once the wait/poll window (if any) is exhausted
 * with genuinely no free lane. Clones a bounded number of brand-new lanes (never past `acquireHardMaxFor`,
 * never more than `acquireGrowthMaxNew()` in this one call) and appends their numbers to `lanes` IN PLACE so
 * the caller's very next `chooseFreeLane` pass sees them. Canonical lane names count toward the cap;
 * new lanes fill numbering gaps first. Stray and out-of-range entries are ignored and reported.
 * Returns the numbers of lanes actually added ([] ⇒ the caller's existing "no free lane" failure stands).
 */
function growPoolOnEmpty(repo, lanes, remoteProbeFailed) {
  if (remoteProbeFailed) {
    log(
      `  ⚠ #3383 a live remote-reachability probe (git ls-remote) failed while evaluating this pool's lanes — ` +
        `refusing to grow it (deliberate fail-SAFE STOP, never fail-safe GROW, mirrors #4025). Investigate ` +
        `connectivity/timeouts, then retry \`acquire\` once the probe can actually answer.`,
    );
    return [];
  }
  const hardMax = acquireHardMaxFor(repo);
  const { valid, rejected } = classifyLaneNames(existsSync(repo.poolDir) ? readdirSync(repo.poolDir) : [], hardMax);
  for (const entry of rejected) log(`  ignored pool entry ${JSON.stringify(entry.name)} (${entry.why})`);
  const state = capState(valid, hardMax);
  if (state.atCap) {
    log(
      `  ⚠ pool "${repo.name}" is already at its hard cap (${state.count} lanes ≥ ${hardMax}; override with ` +
        `--hard-max=N or LANE_POOL_HARD_MAX) — acquire cannot grow it further; release a lane or raise the cap.`,
    );
    return [];
  }
  // Disk floor (./lib/disk-floor.mjs, off unless this host configured it): existing lanes stay usable, no new clone.
  const floor = diskFloorAdmission({ gate: 'lane-pool', kind: 'lane', log: () => {} });
  if (!floor.admit) { log(`  ⚠ not growing pool "${repo.name}" — ${floor.why}`); return []; }
  const maxNew = acquireGrowthMaxNew();
  const numbers = nextLaneNumbers(valid, hardMax, maxNew);
  const toAdd = numbers.length;
  if (toAdd <= 0) {
    log(`  ⚠ acquire's per-call growth cap is 0 (--growth-max-new=0 or LANE_POOL_ACQUIRE_GROWTH_MAX_NEW=0) — not growing.`);
    return [];
  }
  log(
    `  no free lane in pool "${repo.name}" (${lanes.length} all held/dirty) — growing by up to ${toAdd} new ` +
      `lane(s) (hard cap ${hardMax}; per-call growth cap ${maxNew}; override with --hard-max/--growth-max-new ` +
      `or LANE_POOL_HARD_MAX/LANE_POOL_ACQUIRE_GROWTH_MAX_NEW)`,
  );
  let added = 0;
  for (let i = 0; i < toAdd; i++) {
    const n = numbers[i];
    try {
      provisionLane(repo, n, false);
      lanes.push(n);
      added++;
    } catch (e) {
      log(`  ⚠ growth: failed to provision lane-${n} (${e?.message || e}) — stopping growth this call`);
      break;
    }
  }
  if (added > 0) {
    lanes.sort((a, b) => a - b);
    invalidateListCache(repo); // #xn432dz — the pool's composition just changed
    log(`  grew pool "${repo.name}" by ${added} lane(s) (through lane-${numbers[added - 1]})`);
  }
  return numbers.slice(0, added);
}

/**
 * Is lane `n` safe to physically remove right now? See the `trim` section header above for the full rule.
 * Returns a `kind` alongside `eligible`/`reason` so `cmdTrim` can bucket its report (reserved / leased / work /
 * ok) without re-deriving the classification from the prose reason string. `cmdTrim` adds `borrowed` and `unknown`,
 * from one look for borrowers over all lanes.
 * @returns {{eligible:boolean, kind:'reserved'|'leased'|'work'|'ok', reason:string}}
 */
function laneRemovalEligibility(repo, n, { remoteShasBox, nowMs, ttlMs, deadReasonByLane }) {
  const dir = laneDir(repo, n);
  let lease;
  try { lease = readRemovalLease(dir); }
  catch (error) { return { eligible: false, kind: 'unknown', reason: `its lease file cannot be read (${error.message}); inspect it before retrying` }; }
  if (isReservedLease(lease)) {
    return { eligible: false, kind: 'reserved', reason: `${describeLease(lease)} — a PERMANENT reserved lane; trim never removes it` };
  }
  if (lease) {
    const deadReason = deadReasonByLane.get(n);
    if (!deadReason) {
      return { eligible: false, kind: 'leased', reason: `held (${describeLease(lease)}) — live lease, not provably dead` };
    }
    // Provably dead (ttl-stale / pr-merged / pr-closed / session-gone, per deadLeasePlan) — fall through to the
    // tree check below rather than trusting the death signal alone: a merged PR proves the PUSHED commits
    // landed, never that the lane's own working tree has no separate uncommitted residue.
  }
  const getRemoteShas = () => {
    if (!remoteShasBox) return new Set();
    if (remoteShasBox.value === null) {
      const origin = liveRemoteShasProbe(repo);
      remoteShasBox.value = origin.shas;
      remoteShasBox.failed = !origin.ok;
    }
    return remoteShasBox.value;
  };
  const held = laneHoldRefuses(dir, 'remove'); // xbdixjc
  if (held) return { eligible: false, kind: 'work', reason: held.reason };
  // Named first: no git call runs in such a lane, so every later look would give another reason.
  if (foreignGitDir(dir)) return { eligible: false, kind: 'work', reason: FOREIGN_GIT_DIR };
  if (laneMayHideWork(dir)) return { eligible: false, kind: 'work', reason: HIDING_SETTING };
  // A lane whose refs cannot all be read is kept before anything is concluded from them.
  const damaged = damagedRefs(dir);
  if (damaged) return { eligible: false, kind: 'work', reason: damaged };
  const { dirty, ahead } = effectiveDirtyOrAhead(dir, repo.branch, getRemoteShas);
  if (dirty) return { eligible: false, kind: 'work', reason: 'uncommitted changes beyond the scratch allowlist' };
  if (ahead > 0) return { eligible: false, kind: 'work', reason: `${ahead} commit(s) ahead of origin/${repo.branch}, not provably pushed` };
  const unseen = unseenContent(dir);
  if (unseen) return { eligible: false, kind: 'work', reason: unseen.reason };
  const stopped = stoppedOperation(dir);
  if (stopped) return { eligible: false, kind: 'work', reason: stopped };
  // A removal takes everything, not only what HEAD and the work tree show.
  const other = holdsOtherWork(repo, n, getRemoteShas);
  // Without origin's answer nothing is known to be the lane's own: that is the reason, not work that may not be there.
  if (other && remoteShasBox?.failed) return { eligible: false, kind: 'unknown', reason: ORIGIN_UNASKED };
  if (other) return { eligible: false, kind: 'work', reason: other };
  const holds = heldRepositoryReason(dir, lease);
  if (holds) return { eligible: false, kind: 'work', reason: holds };
  return {
    eligible: true,
    kind: 'ok',
    reason: lease ? `lease provably dead (${deadReasonByLane.get(n)}) — safe to remove` : 'idle, clean, up to date with origin',
    lease, // the exact (dead) lease judged here — `claimLaneForRemoval` re-checks it is still the one on disk
  };
}

/** Same lease? A re-acquire always rewrites `acquiredAt` (and a reclaim mints a fresh `holder`), so these three
 *  fields tell "the dead lease we judged" apart from "a new hold written since". */
const sameLease = (a, b) => !!a && !!b && a.acquiredAt === b.acquiredAt && a.session === b.session && a.holder === b.holder;
// Identity is sufficient for owner operations; stale verdicts must pin the heartbeat too.
// Compare persisted evidence, including malformed values: unchanged corruption must not strand a stale
// lease, but corruption introduced after the verdict is still a version change. Preserve null vs absent.
const renewalVersion = value => JSON.stringify(value);
const sameLeaseVersion = (a, b) => sameLease(a, b) && renewalVersion(a.renewedAt) === renewalVersion(b.renewedAt);
const sameStaleLease = (moved, judged, ttlMs) => sameLeaseVersion(moved, judged) && isLeaseStale(moved, Date.now(), ttlMs);

const TRIM_REACQUIRED = { kind: 'leased', reason: `re-leased after ${cmd} evaluated it — a live hold now owns it, kept` };

/** Why a lane whose status reads clean may not be reset or removed; null when nothing speaks against it. `found` is
 *  true when a file with content of its own was found, false when the comparison itself could not be made. */
function unseenContent(dir) {
  try {
    const [path] = contentNotOnDisk(dir);
    return path === undefined ? null : { found: true, reason: `${JSON.stringify(path)} holds content that git status does not show` };
  } catch (e) {
    return { found: false, reason: `its files cannot be compared with the index (${String(e?.message ?? e).split('\n')[0]})` };
  }
}

const ORIGIN_UNASKED = 'origin could not be asked for its branches; nothing is removed';

/** Work that appeared in a lane since it was judged, or null. */
function newWorkIn(repo, n, remoteShasBox) {
  const dir = laneDir(repo, n);
  const getRemoteShas = () => {
    if (remoteShasBox.value === null) {
      const origin = liveRemoteShasProbe(repo);
      remoteShasBox.value = origin.shas;
      remoteShasBox.failed = !origin.ok;
    }
    return remoteShasBox.value;
  };
  // `remove` is told which lane to take. `trim` picks for itself, and a worktree in the lane may be somebody's at work.
  const { dirty, ahead } = effectiveDirtyOrAhead(dir, repo.branch, getRemoteShas, { ownWorktrees: cmd === 'remove' });
  const work = laneMayHideWork(dir) || damagedRefs(dir) || dirty || ahead > 0 || unseenContent(dir) || stoppedOperation(dir) || holdsOtherWork(repo, n, getRemoteShas);
  if (remoteShasBox.failed) return { kind: 'unknown', reason: ORIGIN_UNASKED };
  return work
    ? { kind: 'work', reason: work === UNREADABLE_HISTORY ? work : `work appeared after ${cmd} evaluated it (uncommitted or unpushed), kept` } : null;
}

const OTHER_WORK = 'a stash, another branch or another ref holds commits that are not on origin';

const UNCHECKED_SAVES = 'the saves of this lane could not be checked within the time limit, so its refs count as not saved';

/** Why the refs of a lane cannot be taken as listed in full, or null. */
function damagedRefs(dir) {
  try {
    const trouble = refsTrouble(dir);
    return trouble ? `its refs cannot be read cleanly (${trouble})` : null;
  } catch { return 'its refs cannot be read cleanly (git reported a problem)'; }
}

/** Why an operation stopped part way keeps the lane, or null. */
function stoppedOperation(dir) {
  try { return operationStopped(dir) ? 'a rebase, merge, cherry-pick, revert or bisect is stopped part way' : null; }
  catch (e) { return `it cannot be told whether an operation is stopped (${String(e?.code ?? 'git failed')})`; }
}

const WORKTREE_WORK = 'a linked worktree holds changes of its own';

const TAG_TEXT = 'an annotated tag is not on origin';

/** Is `folder` a worktree of the lane at `root` as it was registered: its `.git` a file that leads to a record of the
 *  lane, and that record back to it? Anything else there is a repository of its own. */
function leadsToOwnRecord(root, folder) {
  const text = (path) => {
    const stat = lstatSync(path);
    if (!stat.isFile() || stat.size > 65536) throw new Error('not a small file');
    return readFileSync(path, 'utf8').replace(/^gitdir:/, '').trim();
  };
  try {
    const record = realpathSync(resolve(folder, text(join(folder, '.git'))));
    return dirname(record) === join(root, '.git', 'worktrees') && realpathSync(resolve(record, text(join(record, 'gitdir')))) === join(folder, '.git');
  } catch { return false; }
}

/** Does the linked worktree at `path` hold anything of its own? An unreadable answer counts. */
export function worktreeHoldsWork(path) {
  if (!existsSync(path)) return false;
  // A linked worktree can have settings of its own; check them before trusting its content probes.
  if (laneMayHideWork(path)) return true;
  // The status below does not go into a nested repository.
  if (nestedRepositoryState(path, LANE_GIT_ENV) !== null) return true;
  try {
    if (operationStopped(path) || contentNotOnDisk(path).length) return true;
  } catch { return true; }
  // These refs are a worktree's own: they are listed only from inside it, and go with it.
  if (releaseEvidenceGit(['for-each-ref', '--format=%(refname)', 'refs/worktree', 'refs/bisect', 'refs/rewritten'], path) !== '') return true;
  const status = releaseEvidenceGit(['status', '--porcelain', '--untracked-files=normal'], path);
  return status === null || planLitterCleanup(status).leaveDirty.length > 0;
}

const TRACKING = 'refs/remotes/origin/';
const UNREADABLE_HISTORY = 'its history cannot be read in full (an object is missing or damaged), so nothing shows that its work is saved elsewhere';

let originHistory = null; // { folder, at, asked }: one folder a run, gone at the end of the process

/** The object folder with the history of origin's present branches in `wanted` (name to commit), for a lane that has not
 *  fetched them: a lane that is merely behind must not count as one with work. Each branch is fetched once a run. Nothing
 *  is written to the lane, and none of its settings is used. Null when one cannot be had; the lane then stays. */
function presentObjects(repo, wanted) {
  try {
    if (!originHistory) {
      const shared = repo.referencePath && tryGit(['rev-parse', '--git-common-dir'], repo.referencePath, { timeout: LOCAL_GIT_TIMEOUT_MS });
      if (!shared) return null;
      const folder = mkdtempSync(join(tmpdir(), 'lane-origin-history-'));
      process.once('exit', () => rmSync(folder, { recursive: true, force: true }));
      originHistory = { folder, borrowed: resolve(repo.referencePath, shared, 'objects'), asked: new Set() };
    }
    const { folder, borrowed, asked } = originHistory;
    const branches = [...wanted].filter(([name, tip]) => !asked.has(`${name} ${tip}`)).map(([name]) => name);
    for (const [name, tip] of wanted) asked.add(`${name} ${tip}`);
    if (branches.length) fetchOriginBranches(folder, { originUrl: repo.originUrl, objects: borrowed, branches });
    const tips = [...new Set(wanted.values())];
    return commitsPresent(folder, tips).length === tips.length ? join(folder, 'objects') : null;
  } catch { return null; }
}

/** `OTHER_WORK` with the refs by name, so that nobody has to look for them: two of them, then how many more. */
const otherWorkIn = (names) => (names.length
  ? `${OTHER_WORK} (${names.slice(0, 2).map((name) => JSON.stringify(name.slice(0, 200))).join(', ')}${names.length > 2 ? ` and ${names.length - 2} more` : ''})` : OTHER_WORK);

/** Why work that a removal would lose, and that HEAD and the work tree do not show, keeps the lane; null when there is
 *  none: stash entries and other branches (by acquire's own rule), then every other ref and the heads of linked
 *  worktrees. An unreadable answer counts. */
function holdsOtherWork(repo, n, getRemoteShas) {
  const dir = laneDir(repo, n);
  // The remote is asked only when the tracking refs leave something over.
  if (acquireBlockingWork(repo, dir, new Set()).commits !== '') {
    const { commits } = acquireBlockingWork(repo, dir, getRemoteShas());
    if (commits !== '') {
      const local = commits && releaseEvidenceGit(['for-each-ref', '--format=%(objectname) %(refname)', 'refs/heads', 'refs/stash'], dir);
      return otherWorkIn((local || '').split('\n').filter((line) => line && commits.split('\n').includes(line.split(' ')[0])).map((line) => line.slice(line.indexOf(' ') + 1)));
    }
  }
  const refs = releaseEvidenceGit(['for-each-ref', '--format=%(refname) %(objectname) %(objecttype) %(*objecttype) %(symref) %(*objectname)'], dir);
  const listed = releaseEvidenceGit(['worktree', 'list', '--porcelain', '-z'], dir);
  if (refs === null || listed === null) return OTHER_WORK;
  // The first entry is the lane itself. A list or a record that cannot be read counts as work.
  let linked;
  let gone;
  try {
    if (submoduleRepository(dir)) return 'a submodule repository in the git folder is not proven saved elsewhere';
    linked = parseWorktreeList(listed).slice(1);
    gone = goneWorktreesHolding(dir, { branchRef: `refs/remotes/origin/${repo.branch}`, liveShas: getRemoteShas });
  } catch { return OTHER_WORK; }
  // Any other repository inside the lane goes with it, ignored or not, and nothing here proves its commits saved.
  try {
    const root = realpathSync(dir);
    const worktreePaths = new Set(linked.map((tree) => tree.path).filter((folder) => leadsToOwnRecord(root, folder)));
    const [inner] = findRepositories(root).filter((folder) => !worktreePaths.has(folder));
    if (inner) return `a repository inside the lane is not proven saved elsewhere (${JSON.stringify(relative(root, inner).slice(0, 200))})`;
  } catch { return 'the lane cannot be searched for repositories'; }
  if (gone.length) return `a linked worktree whose folder is gone still holds work (${gone.join(', ')})`;
  if (linked.some((tree) => worktreeHoldsWork(tree.path))) return WORKTREE_WORK;
  // Under refs/remotes/ a symbolic ref to a ref of this list is answered by that ref. Every other one is looked at itself:
  // what excuses a tracking ref below does not excuse a ref of the lane's own that names it.
  const names = new Set(refs.split('\n').map((line) => line.split(' ')[0]));
  const others = refs.split('\n').filter((line) => line && !/^refs\/heads\/|^refs\/stash /.test(line))
    .map((line) => { const [ref, sha, type, peeled, symref, target] = line.split(' '); return { ref, sha, tag: type === 'tag', commit: (peeled || type) === 'commit', symref, target }; })
    .filter((entry) => !(entry.ref.startsWith('refs/remotes/') && names.has(entry.symref)));
  // What an earlier save put in the store, unchanged, is not lost with the lane.
  let overLimit = false;
  const unsaved = notInStore(dir, others, {
    salvageRoot: resolveSalvageRoot(), pool: basename(repo.poolDir), lane: n, onOverLimit: () => { overLimit = true; },
    branchRef: `refs/remotes/origin/${repo.branch}`, liveShas: getRemoteShas,
  });
  // A ref to a file or a tree has no history to look for on origin.
  const odd = unsaved.filter((entry) => !entry.commit);
  if (odd.length) return otherWorkIn(odd.map((entry) => entry.ref));
  // An annotated tag has text of its own, which a commit on origin does not keep: origin must list the tag itself.
  const annotated = unsaved.filter((entry) => entry.tag);
  if (annotated.length) {
    const listed = liveRemoteShasProbe(repo, { tags: true }).shas;
    if (annotated.some((entry) => !listed.has(entry.sha))) return TAG_TEXT;
  }
  const heads = linked.map((tree) => tree.head).filter(Boolean);
  if (!unsaved.length && !heads.length) return null;
  // Only what origin lists now is proof: even the integration tracking ref can outlive a rewrite. The answer: the commits
  // that `tips` do not reach, or null when git cannot say.
  const beyond = (tips, env) => {
    const out = releaseEvidenceGit(['rev-list', '--stdin'], dir, {
      stdio: ['pipe', 'pipe', 'pipe'],
      input: [...unsaved.map((entry) => entry.sha), ...heads, ...tips.map((sha) => `^${sha}`)].map((line) => `${line}\n`).join(''),
    }, env);
    return out === null ? null : new Set(out.split('\n').filter(Boolean));
  };
  const live = getRemoteShas();
  // Unknown remote tips prove no ancestry: a rewrite and a fast-forward look alike until their objects are read.
  const tips = commitsPresent(dir, [...live]);
  let left = beyond(tips);
  if (left?.size === 0) return null;
  // A lane that is behind: origin's present integration branch, then the branches that the refs left over are named for.
  const wanted = new Map();
  const nowAt = (branch) => { const tip = live.byName?.get(`refs/heads/${branch}`); return tip && !tips.includes(tip) ? [[branch, tip]] : []; };
  const holding = () => unsaved.filter((entry) => left.has(entry.target || entry.sha));
  for (const branches of [() => [repo.branch], () => holding().filter((entry) => entry.ref.startsWith(TRACKING)).map((entry) => entry.ref.slice(TRACKING.length))]) {
    if (!left) break;
    const more = branches().flatMap(nowAt).filter(([branch]) => !wanted.has(branch));
    if (!more.length) continue;
    const objects = presentObjects(repo, new Map(more));
    if (!objects) continue;
    for (const [branch, tip] of more) wanted.set(branch, tip);
    left = beyond([...tips, ...wanted.values()], { GIT_ALTERNATE_OBJECT_DIRECTORIES: objects });
    if (left?.size === 0) return null;
  }
  if (overLimit) return UNCHECKED_SAVES;
  if (!left) return UNREADABLE_HISTORY;
  return otherWorkIn([...holding().map((entry) => entry.ref), ...(heads.some((sha) => left.has(sha)) ? ['HEAD of a linked worktree'] : [])]);
}

/** Move lane `dir`'s lease marker aside atomically (only one renamer wins) and keep it gone ONLY if `isMine`
 *  accepts what was moved; otherwise put it back without clobbering a marker written meanwhile (`link` fails if
 *  the name exists). Returns true iff the marker was taken. */
function takeMarkerIf(dir, isMine, n) {
  try { return withLaneLeaseMutation(LEASE_MARKER(dir), () => {
    const file = LEASE_MARKER(dir);
    const aside = `${file}.trim-${process.pid}`;
    try { renameSync(file, aside); } catch { return false; } // gone or replaced since — don't guess
    if (process.env.LANE_POOL_MOVED_LEASE_TEST_BARRIER) pauseForTestBarrier(process.env.LANE_POOL_MOVED_LEASE_TEST_BARRIER);
    let moved = null;
    try { moved = JSON.parse(readFileSync(aside, 'utf8')); } catch { /* unreadable ⇒ not provably ours */ }
    if (isMine(moved)) { rmSync(aside, { force: true }); return true; }
    try {
      linkSync(aside, file);
    } catch {
      log(`  ⚠ lane-${n}: could not restore a lease trim moved aside (another marker appeared) — ${describeLease(moved || {})} lost its marker; check this lane`);
    }
    rmSync(aside, { force: true });
    return false;
  }); } catch (error) {
    if (error.code !== 'ELEASEMUTATIONLOCKED') throw error;
    log(`  lane-${n}: ${error.message}; kept`);
    if (cmd === 'release') process.exitCode = 1;
    return false;
  }
}

/**
 * #4025 r2 — the per-lane TOCTOU guard, run right before each deletion. `cmdTrim` judges the whole pool in one
 * pass and only then deletes, so a real `acquire` (or fresh work) can land on a lane in between. Like
 * `cleanLaneLitter`'s #3568 re-check, this re-verifies from inside the mutation: trim TAKES the lane through the
 * same O_EXCL lease marker `tryClaimLane` uses — an acquire that already won makes our create fail, and one that
 * comes later is refused by our live marker — then re-checks the tree under that hold. A lease judged dead is
 * first compared, then moved aside atomically, and kept unless it is still the SAME lease. {@link
 * removeClaimedLane} then re-confirms the marker is still trim's own after the directory is out of reach, since
 * `tryClaimLane`'s stale-reclaim and own-lease rewrite paths can replace a marker without O_EXCL.
 * A trim killed after claiming leaves only an ordinary TTL lease, which expires like any other.
 * `remove --discard` alone passes no `remoteShasBox`: its operator explicitly gives up the lane's own work.
 * @returns {{session:string} | {keep:{kind:'leased'|'work', reason:string}}}
 */
function claimLaneForRemoval(repo, n, evaluatedLease, remoteShasBox) {
  const dir = laneDir(repo, n);
  const file = LEASE_MARKER(dir);
  if (evaluatedLease) {
    if (!sameStaleLease(readLease(dir), evaluatedLease, ttlMsFromFlags())) return { keep: TRIM_REACQUIRED }; // cheap pre-check
    if (!takeMarkerIf(dir, (moved) => sameStaleLease(moved, evaluatedLease, ttlMsFromFlags()), n)) return { keep: TRIM_REACQUIRED };
    journalLaneEvent(dir, { action: 'lease-expire', leaseSession: evaluatedLease.session, reason: `stale lease claimed by ${cmd}` });
  }
  const session = `lane-pool-${cmd}-${process.pid}-${randomBytes(4).toString('hex')}`;
  const body = JSON.stringify(leaseBody({
    session, purpose: `lane-pool-${cmd}`, acquiredAt: new Date().toISOString(),
    host: hostname(), pid: process.pid, ownerSession: process.env.CLAUDE_CODE_SESSION_ID || null,
  }), null, 2) + '\n';
  try {
    withLaneLeaseMutation(file, () => writeFileSync(file, body, { flag: 'wx' }));
  } catch (error) {
    if (error.code === 'ELEASEMUTATIONRELEASE') throw error;
    if (error.code === 'EEXIST' && readLease(dir)) return { keep: TRIM_REACQUIRED };
    return { keep: { kind: 'leased', reason: `its lock could not be taken (${error.code === 'EEXIST' ? 'its lease file cannot be read' : error.message}), kept` } };
  }
  let work;
  try { work = remoteShasBox && newWorkIn(repo, n, remoteShasBox); }
  catch (error) { dropOwnClaim(dir, session, n); throw error; }
  if (work) {
    // Hand the lane back as it was — no lease, its new work intact — dropping only a marker that is still ours.
    // owner-operation: abandon this trim's temporary hold after work appeared.
    dropOwnClaim(dir, session, n);
    return { keep: work };
  }
  return { session };
}

/** Crash-safe, race-safe removal (#4025): rename the lane dir to a `.trash-<n>-<ts>` SIBLING first (an atomic
 *  rename on the same filesystem). Once renamed, nothing can reach it as `lane-N`, so the lease read inside it is
 *  final: if it is no longer trim's own claim (`session`), a concurrent acquire replaced it and the lane is
 *  renamed back and kept. A process killed mid-`rmSync` leaves an inert `.trash-*` directory — never a
 *  half-deleted `lane-N` that `laneIndicesIn`'s `/^lane-\d+$/` match could misread — which the next trim run's
 *  {@link sweepLeftoverTrash} finishes. `hold` is our claim (`session`) or, for `remove`, the live `lease` the lane had.
 *  Returns the trash dir to delete, or `{keep}`. */
export function moveClaimedLaneToTrash(repo, n, hold) {
  trimTestBarrier('checked');
  const dir = laneDir(repo, n);
  let moved = null;
  try { return withLaneLeaseMutation(LEASE_MARKER(dir), () => {
    if (!stillHeld(dir, hold)) return { keep: TRIM_REACQUIRED };
    const trashDir = join(repo.poolDir, `.trash-${n}-${Date.now()}`);
    try {
      renameSync(dir, trashDir);
    } catch (e) {
      return { keep: { kind: 'leased', reason: `rename-to-trash failed (${e.message}), kept` } };
    }
    trimTestBarrier('moved');
    if (stillHeld(trashDir, hold)) {
      // Keep the confirmed move even if releasing the mutex throws: the batch must still unmap and delete it.
      moved = { trashDir };
      // #4370 — the lane is gone from the pool; the journal (next to the pool, not in the lane) keeps the record.
      // `trim` only ever claims a lane whose work is provably pushed, so this is never an unpushed-work loss.
      journalLaneEvent(dir, { action: `${cmd}-remove`, reason: `${cmd === 'trim' ? 'trim over the pool cap' : 'removed by command'} → ${basename(trashDir)}` });
      return moved;
    }
    try {
      renameSync(trashDir, dir);
    } catch (e) {
      // Never leave a live lane under a `.trash-*` name the next sweep would delete.
      const parked = join(repo.poolDir, `.kept-lane-${n}-${Date.now()}`);
      try { renameSync(trashDir, parked); } catch { /* best-effort */ }
      log(`  ⚠ lane-${n}: re-leased mid-trim but could not be moved back (${e.message}) — parked intact at ${parked}`);
    }
    return { keep: TRIM_REACQUIRED };
  }); } catch (error) {
    if (error.code === 'ELEASEMUTATIONRELEASE') {
      process.exitCode = 1;
      log(`  lane-${n}: ${error.message}`);
      if (moved) return moved;
    }
    return { keep: { kind: 'leased', reason: `removal lock failed (${error.message}), kept; inspect the lane before retrying` } };
  }
}

/** Finish any `.trash-*` directory an earlier trim left behind (killed mid-delete). Real (non-dry-run) only —
 *  a dry-run must never delete anything, including inert trash from a PRIOR run. */
function sweepLeftoverTrash(repo) {
  if (!existsSync(repo.poolDir)) return 0;
  // `readdirSync`, not a shelled `ls -1` (which hides dot-prefixed entries by default and would silently never
  // see a `.trash-*` leftover at all) — this needs to see hidden entries.
  const entries = readdirSync(repo.poolDir).filter((e) => e.startsWith('.trash-'));
  for (const e of entries) {
    try {
      rmSync(join(repo.poolDir, e), { recursive: true, force: true });
      log(`  swept leftover ${e} (an interrupted earlier trim)`);
    } catch { /* best-effort — a stuck leftover just waits for the next run */ }
  }
  return entries.length;
}

/** The shared test-seam wait loop `trimTestBarrier` (and #x96v5hl's own `releaseTestBarrier`/`reapTestBarrier`/
 *  `acquireReclaimTestBarrier` below) all use: write `<path>.ready`, then wait (≤30s) for `<path>.go` — so a
 *  test can land a real, concurrent second CLI invocation exactly inside the race window this call is pausing
 *  in. Unset env var (production) ⇒ every one of these is a no-op; this helper is never reached at all. */
function pauseForTestBarrier(path) {
  writeFileSync(`${path}.ready`, '');
  const deadline = Date.now() + 30_000;
  while (!existsSync(`${path}.go`) && Date.now() < deadline) sleepSyncMs(50);
}

/** Test-only seam: `LANE_POOL_TRIM_TEST_BARRIER=<path>` makes a real trim write `<path>.ready` at `stage`, then
 *  wait (≤30s) for `<path>.go` — so a test can land a real `acquire` exactly inside a race window. `stage` is
 *  `evaluated` (after the batch verdict, before any claim — the default) or `claimed` (after a lane is claimed,
 *  before it is moved to trash), `looked`, `checked` or `moved` (in the trash, hold not yet confirmed), picked by
 *  `LANE_POOL_TRIM_TEST_BARRIER_AT`. Unset (production) ⇒ a no-op. */
function trimTestBarrier(stage) {
  const p = process.env.LANE_POOL_TRIM_TEST_BARRIER;
  if (!p || (process.env.LANE_POOL_TRIM_TEST_BARRIER_AT || 'evaluated') !== stage) return;
  pauseForTestBarrier(p);
}

/** #x96v5hl — test-only seam: `LANE_POOL_RELEASE_TEST_BARRIER=<path>` makes a real `release` pause right before
 *  its final `takeMarkerIf`-guarded deletion (lease already read + ownership/contested decision already made),
 *  so a test can race a real concurrent acquire/release into that exact window. Unset (production) ⇒ a no-op. */
function releaseTestBarrier() {
  const p = process.env.LANE_POOL_RELEASE_TEST_BARRIER;
  if (!p) return;
  pauseForTestBarrier(p);
}

/** #x96v5hl — test-only seam: `LANE_POOL_REAP_TEST_BARRIER=<path>` makes the acquire-native reaper pause right
 *  before EACH candidate's `takeMarkerIf`-guarded deletion (the whole batch already judged dead). Unset
 *  (production) ⇒ a no-op. */
function reapTestBarrier() {
  const p = process.env.LANE_POOL_REAP_TEST_BARRIER;
  if (!p) return;
  pauseForTestBarrier(p);
}

/** #x96v5hl — test-only seam: `LANE_POOL_ACQUIRE_RECLAIM_TEST_BARRIER=<path>` makes `tryClaimLane`'s
 *  stale-lease reclaim pause right before its `takeMarkerIf`-guarded take (the existing lease already judged
 *  stale), so a test can land a SECOND concurrent reclaimer inside that exact window. Unset (production) ⇒ a
 *  no-op. */
function acquireReclaimTestBarrier() {
  const p = process.env.LANE_POOL_ACQUIRE_RECLAIM_TEST_BARRIER;
  if (!p) return;
  pauseForTestBarrier(p);
}

/** How long one trim run judges lanes; `LANE_POOL_TRIM_LIMIT_MS` overrides it. */
const TRIM_RUN_LIMIT_MS = 20 * 60_000;

function cmdTrim(repo) {
  const dryRun = !!flags['dry-run'];
  const max = trimCapFor(repo);
  const laneNums = existingLanes(repo); // ascending
  const total = laneNums.length;

  if (!dryRun) sweepLeftoverTrash(repo);

  if (total <= max) {
    log(`lane-pool trim "${repo.name}": ${total} lane(s), at/under the cap of ${max} — nothing to trim`);
    // Same key set as the compute path below, so a consumer never reads `remaining`/`overCap` as undefined.
    if (flags.json) process.stdout.write(JSON.stringify({ repo: repo.name, root: repo.poolDir, total, max, dryRun, removed: [], kept: [], remaining: total, overCap: 0, lookFailed: null }, null, 2) + '\n');
    return;
  }

  const nowMs = Date.now();
  const ttlMs = ttlMsFromFlags();
  const excess = total - max;
  const { reap: deadLeases } = deadLeasePlan(repo, nowMs, ttlMs);
  const deadReasonByLane = new Map(deadLeases.map((c) => [c.lane, c.reason]));
  const remoteShasBox = { value: null };

  // Evaluate EVERY lane, highest lane number first, so the report always reflects the true priority order —
  // then take only as many eligible ones as needed to reach the cap (highest numbers first, low numbers stay
  // stable), even when the pool's top end is mostly busy and eligible lanes turn up further down.
  const descending = [...laneNums].sort((a, b) => b - a);
  // The run has its own time limit, checked between lanes, so that it ends and reports instead of being stopped.
  const limit = Number(process.env.LANE_POOL_TRIM_LIMIT_MS || TRIM_RUN_LIMIT_MS);
  const until = Date.now() + (Number.isFinite(limit) && limit >= 0 ? limit : TRIM_RUN_LIMIT_MS);
  let notLooked = 0;
  const decisions = descending.map((n) => {
    if (Date.now() >= until) {
      notLooked++;
      return { lane: n, eligible: false, kind: 'unknown', reason: 'not looked at: the time limit of the run is over' };
    }
    return { lane: n, ...laneRemovalEligibility(repo, n, { remoteShasBox, nowMs, ttlMs, deadReasonByLane }) };
  });
  if (notLooked) log(`  ${notLooked} lane(s) not looked at: the time limit of the run is over`);
  // Origin is asked at most once per run; when that read fails, the run removes nothing.
  if (remoteShasBox.failed) {
    for (const d of decisions) {
      if (d.eligible) Object.assign(d, { eligible: false, kind: 'unknown', reason: ORIGIN_UNASKED });
    }
  }
  const why = whyBorrowed(repo, decisions.filter((d) => d.eligible).map((d) => d.lane));
  let lookFailed = why.failed;
  for (const d of decisions) {
    const borrowed = d.eligible ? why(d.lane) : null;
    if (borrowed) Object.assign(d, { eligible: false, ...borrowed });
  }
  const eligibleDesc = decisions.filter((d) => d.eligible);
  const toRemoveSet = new Set(eligibleDesc.slice(0, excess).map((d) => d.lane));

  // #4025 r2 — the batch verdict above is a snapshot; each lane is re-claimed and re-checked right before its
  // deletion (`claimLaneForRemoval` → `moveUnborrowedToTrash`), and one that changed hands, gained work or found a
  // borrower since is kept instead.
  const lostRace = new Map();
  if (!dryRun) {
    trimTestBarrier('evaluated');
    const picks = decisions.filter((d) => toRemoveSet.has(d.lane)).map((d) => ({ lane: d.lane, expired: d.lease }));
    const { trashed, kept, failed } = moveUnborrowedToTrash(repo, picks, remoteShasBox);
    lookFailed ??= failed;
    for (const [n, keep] of kept) lostRace.set(n, keep);
    for (const n of lostRace.keys()) toRemoveSet.delete(n);
    unmapLanes(repo, [...toRemoveSet]); // stop proxying a lane before its files are deleted (#2139)
    for (const t of trashed.values()) rmSync(t, { recursive: true, force: true });
    for (const t of toRemoveSet) touchFreeList(repo, t, false);
    invalidateListCache(repo); // #xn432dz — the pool shape changed
  }

  const rows = decisions
    .map((d) => {
      const lost = lostRace.get(d.lane);
      if (lost) return { lane: d.lane, action: 'keep', kind: lost.kind, reason: lost.reason };
      return {
        lane: d.lane,
        action: toRemoveSet.has(d.lane) ? (dryRun ? 'would-remove' : 'removed') : 'keep',
        kind: d.kind,
        reason: d.eligible && !toRemoveSet.has(d.lane) ? `${d.reason} (cap already reached by higher-numbered removals)` : d.reason,
      };
    })
    .sort((a, b) => a.lane - b.lane);

  for (const r of rows) log(`  lane-${r.lane}: ${r.action} — ${r.reason}`);
  const removedCount = toRemoveSet.size;
  const remaining = total - removedCount;
  const workLanes = rows.filter((r) => r.kind === 'work');
  if (workLanes.length) {
    log(`  ${workLanes.length} lane(s) hold unpushed/uncommitted work, never removed: ${workLanes.map((r) => `lane-${r.lane}`).join(', ')}`);
  }
  log(
    `lane-pool trim "${repo.name}": ${total} lane(s), cap ${max} → ${dryRun ? 'would remove' : 'removed'} ${removedCount}/${excess} needed ` +
    `(${total} → ${remaining})${remaining > max ? ` — ⚠ still ${remaining - max} over cap, not enough safely-removable lanes found` : ''}`,
  );
  if (flags.json) {
    process.stdout.write(JSON.stringify({
      repo: repo.name, root: repo.poolDir, total, max, dryRun,
      removed: rows.filter((r) => r.action === 'removed' || r.action === 'would-remove').map((r) => r.lane),
      kept: rows.filter((r) => r.action === 'keep').map(({ lane, kind, reason }) => ({ lane, kind, reason })),
      remaining, overCap: Math.max(0, remaining - max), lookFailed,
    }, null, 2) + '\n');
  }
}

// ── reclaim (#3383 gap 2 — auto-reclaim) ────────────────────────────────────────────────────────────
//
// THE SPLIT. `lane-whois.mjs`'s `finished-reclaimable` verdict is the READ-ONLY half: card resolved and/or PR
// merged/closed, AND every uncommitted/ahead change provably preserved, AND the owning session dead (holder
// TTL-stale and no live `claude agents` hit) — see that file's own `classifyLaneVerdict`. This command is the
// MUTATION half a caller (today: `we:scripts/conveyor/lane-pool-health-watch.mjs`'s own periodic pass) invokes
// PER LANE once it already trusts that verdict; it never re-derives the card/PR/holder axes itself. What it
// DOES re-derive, unconditionally, every call: the PRESERVATION proof, because that is the one axis a caller's
// scan can go stale on between computing the verdict and this call actually running (a fresh commit, a
// deleted remote branch) — {@link laneReclaimPreservationProof} restricts the shared patch/blob predicates
// to live remote SHAs; a tracking ref alone cannot establish preservation after an excluded ops fetch.
//
// CLAIM DISCIPLINE mirrors `claimLaneForRemoval` above (the SAME O_EXCL lease-marker take `trim` uses): claim,
// re-check UNDER the hold (a race between the read above and the claim itself), then act — never reset a lane
// out from under a lease that appeared in that window. A lost race hands the lane back exactly as found.

/** Re-derive preservation from a fresh origin snapshot on BOTH passes, including under the claim.
 *  No fetch or ref mutation: unavailable remote objects and failed reads leave work unproven. */
function laneReclaimPreservationProof(dir, branch, repo) {
  const branchRef = `refs/remotes/origin/${branch}`;
  const look = () => {
    const { trackedModifiedPaths, untrackedPaths, unread } = gitStatusSummary(dir);
    return { dirtyPaths: [...trackedModifiedPaths, ...untrackedPaths], unread, commits: aheadCommits(dir, branchRef) };
  };
  let seen = look();
  const asks = seen.dirtyPaths.length || seen.commits.length;
  const remoteShas = asks ? liveRemoteShas(repo) : new Set();
  // Origin takes a while to answer: the look that counts is the one after it.
  if (asks) seen = look();
  const { dirtyPaths, unread, commits } = seen;
  const branchSha = tryGit(['rev-parse', '--verify', '--quiet', branchRef], dir);
  const liveBranch = remoteShas.has(branchSha) ? branchSha : null;
  // Disable whois's tracking-ref containment fallback; retain its patch-equivalence proof only
  // against an immutable SHA that origin still advertises. Ops refs, aliases, custom mappings,
  // and refs for other remotes cannot smuggle an old tip into either proof.
  const commitPreserved = liveBranch ? aheadCommitsPreserved(dir, liveBranch, commits, 0) : new Map();
  let containsBudget = Number(process.env.WE_LANE_WHOIS_MAX_CONTAINS_PROBES) || 15;
  for (const { sha } of commits) {
    if (commitPreserved.get(sha)) continue;
    if (remoteShas.has(sha)) { commitPreserved.set(sha, true); continue; }
    if (!remoteShas.size || containsBudget-- <= 0) continue;
    const missing = tryGit(['rev-list', '--ignore-missing', '--max-count=1', sha, '--not', ...remoteShas], dir);
    commitPreserved.set(sha, missing !== null && missing.trim() === '');
  }
  // Keep whois's heavy-dirty cutoff and lane-wide fallback budget, but show only live SHAs.
  const maxRefs = Number(process.env.WE_LANE_WHOIS_MAX_REFS) || 20;
  const otherRefs = dirtyPaths.length <= 25 ? [...remoteShas].filter((sha) => sha !== liveBranch).slice(0, maxRefs) : [];
  let fallbackBudget = Number(process.env.WE_LANE_WHOIS_MAX_FALLBACK_SHOWS) || 40;
  const provenFile = (path) => {
    let local;
    try { local = readFileSync(join(dir, path), 'utf8'); } catch { return false; }
    const refs = otherRefs.slice(0, Math.max(0, fallbackBudget));
    fallbackBudget -= refs.length;
    // When the base is stale, consume the first bounded fallback as the predicate's primary ref.
    const primary = liveBranch || refs.shift();
    return !!primary && filePreservedInMain(dir, path, primary, local, refs);
  };
  // The proof above reads files on disk only. What the index alone holds, or what its flags hide, is listed too.
  // A comparison that fails is a lane not proven empty: it is returned as such, so the caller refuses and releases.
  let apart;
  try { apart = [...contentNotOnDisk(dir), ...[operationStopped(dir)].filter(Boolean)]; }
  catch { apart = ['(the content of the lane cannot be compared)']; }
  const unpreservedFiles = [...new Set([...dirtyPaths.filter((p) => !provenFile(p)), ...apart])];
  // A read that failed counts as unsaved work, never as an empty answer.
  if (unread) unpreservedFiles.push('(the status of the lane cannot be read)');
  if (commits.unread) unpreservedFiles.push('(the commits of the lane cannot be read)');
  const unpreservedCommits = commits.filter((c) => !commitPreserved.get(c.sha));
  const preserved = unpreservedFiles.length === 0 && unpreservedCommits.length === 0;
  const reason = preserved
    ? (dirtyPaths.length === 0 && commits.length === 0
      ? 'no uncommitted/ahead content — nothing to lose'
      : 'every uncommitted/ahead change is provably preserved (identical blob in origin, or a pushed/patch-equivalent commit)')
    : [
      unpreservedFiles.length ? `unpreserved file(s): ${unpreservedFiles.join(', ')}` : null,
      unpreservedCommits.length ? `${unpreservedCommits.length} unpreserved commit(s)` : null,
    ].filter(Boolean).join('; ');
  return {
    preserved, dirtyCount: dirtyPaths.length, aheadCount: commits.length,
    unpreservedFiles, unpreservedCommitShas: unpreservedCommits.map((c) => c.sha), reason,
    // A line of our own, in brackets, says that something could not be looked at.
    unseen: unpreservedFiles.some((line) => /^\(.* cannot be (read|compared)\)$/.test(line)),
  };
}

/** #4370 — journal a reclaim/salvage REFUSAL (loud when the lane holds unpushed work). A periodic caller hits
 *  the same kept lane every tick, so an identical repeat of the lane's previous journal line is skipped. */
function journalReclaimRefusal(dir, repo, reason, { unpushed = false, before = null } = {}) {
  const snap = before || laneStateSnapshot(dir, `origin/${repo.branch}`);
  journalLaneEvent(dir, {
    action: 'reclaim-refused', before: snap, reason, unpushed, loud: unpushed || undefined,
  }, { unlessRepeat: true });
}

/**
 * `node scripts/lane-pool.mjs reclaim --lane=N [--dry-run] [--override] [--json]` — reset ONE unleased lane
 * back to `origin/<branch>`, but only once this call's OWN re-check (never the caller's) proves every
 * uncommitted/ahead change is still preserved. `--dry-run` runs that full re-check and reports what WOULD
 * happen, but never writes the claim marker and never resets — the exact contract a proof run over a REAL pool
 * needs.
 *
 * `--override` (#4139) — the operator's one-click "I looked at this `finished-needs-review` lane myself, force
 * it anyway" action, wired from `we:scripts/operations/operator-queue.mjs`'s LANE RECLAIM section. WITHOUT it,
 * this command already only ever actions a `finished-reclaimable`-shaped lane (preservation genuinely proven)
 * — `--override` is the explicit, logged, NEVER-automatic escape hatch past that gate for the harder case
 * (content the automated proof could not confirm, but a human reviewed by eye and judged safe to drop). It is
 * NEVER wired into any automatic caller (the periodic `we:scripts/conveyor/lane-pool-health-watch.mjs` pass
 * never passes it) — only a human explicitly typing `--override` reaches this branch. It reuses every OTHER
 * existing reclaim guard untouched: it still refuses a LIVE lease outright (the check just above this
 * docblock's function), and it still refuses if UNRELATED new unpreserved content raced in between this call's
 * own initial look and its claim (the re-check under the hold, below) — override only ever forgives the
 * SPECIFIC unpreserved content this call's initial proof already named and logged, never content that shows up
 * later and was never reviewed.
 */
function cmdReclaim(repo) {
  const n = Number(flags.lane);
  if (!Number.isInteger(n) || n < 1) {
    fail('reclaim needs --lane=<positive integer> — it never scans a whole pool itself (that is `lane-whois.mjs`\'s job; a caller picks ONE `finished-reclaimable` lane at a time)');
  }
  const quarantine = historyQuarantine(repo, n);
  if (quarantine) fail(`lane-${n} QUARANTINED: ${quarantine.reason}; host-wide git failures auto-clear on the next acquire/reclaim once git works; for real history corruption, inspect/repair history, then remove ${historyQuarantinePath(repo, n)} manually`);
  const dryRun = !!flags['dry-run'];
  const override = !!flags.override;
  const automaticRecovery = process.env.WE_LANE_RECOVERY_BACKUP !== undefined;
  const requireLiveness = !override || automaticRecovery;
  const dir = laneDir(repo, n);
  if (!existsSync(dir)) fail(`lane-${n} does not exist under ${repo.poolDir}`);
  if (foreignGitDir(dir)) {
    log(`  lane-${n}: KEPT (not reset) — ${FOREIGN_GIT_DIR}; --override does not change this`);
    if (flags.json) writeLineSync(1, JSON.stringify({ lane: n, path: dir, dryRun, reclaimed: false, kept: true, keptReason: FOREIGN_GIT_DIR }, null, 2));
    return;
  }

  const nowMs = Date.now();
  const ttlMs = ttlMsFromFlags();
  const lease = readLease(dir);
  if (lease && !isLeaseStale(lease, nowMs, ttlMs)) {
    fail(`lane-${n} is held (${describeLease(lease)}) — reclaim only ever touches an unleased (or provably-stale-leased) lane; a live lease means someone is using it right now.`);
  }

  // xbdixjc — the hold rule runs before salvage, preservation proofs and `--override` alike.
  const held = laneHoldRefuses(dir, 'reclaim');
  if (held) {
    if (flags.json) process.stdout.write(`${JSON.stringify({ lane: n, path: dir, dryRun, reclaimed: false, kept: true, keptReason: held.reason, hold: held.hold }, null, 2)}\n`);
    return;
  }
  // So does a setting under which the reads below can report less than the lane holds.
  if (laneMayHideWork(dir)) {
    log(`  lane-${n}: KEPT (not reset) — ${HIDING_SETTING}`);
    if (!dryRun) journalReclaimRefusal(dir, repo, `kept — ${HIDING_SETTING}`, { unpushed: true });
    if (flags.json) process.stdout.write(`${JSON.stringify({ lane: n, path: dir, dryRun, reclaimed: false, kept: true, keptReason: HIDING_SETTING }, null, 2)}\n`);
    return;
  }
  const proof = laneReclaimPreservationProof(dir, repo.branch, repo);
  // --override stands for what its user was shown. What could not be looked at was shown to nobody.
  if (override && proof.unseen) {
    log(`  lane-${n}: NOT reclaimed — ${proof.reason}; --override does not cover this`);
    if (!dryRun) journalReclaimRefusal(dir, repo, `not reclaimed — ${proof.reason}`, { unpushed: true });
    if (flags.json) process.stdout.write(`${JSON.stringify({ lane: n, path: dir, dryRun, reclaimed: false, kept: true, keptReason: proof.reason, ...proof }, null, 2)}\n`);
    return;
  }
  // SNAPSHOT-THEN-RECLAIM (`--salvage`): content that is NOT provably on a remote ref is saved durably first
  // (bundle + patch + refs/salvage/*, indexed) and only then reset — see `we:scripts/lib/lane-salvage.mjs`.
  // Its own liveness gate (no live owner session, no process cwd inside the lane, quiet period) runs here,
  // fresh, on every call. `--override` stays the separate human-only escape hatch and is never combined.
  // A list that cannot be read counts as holding some: the save then reads it again and keeps the lane.
  const hasLitterWorktrees = (() => { try { return listLitterWorktrees(dir).length > 0; } catch { return true; } })();
  if ((!proof.preserved || hasLitterWorktrees) && flags.salvage && !override) {
    cmdReclaimSalvage(repo, { n, dir, dryRun, lease, proof });
    return;
  }
  if (!proof.preserved && !override && (!automaticRecovery || dryRun)) {
    log(`  lane-${n}: NOT reclaimed — ${proof.reason}`);
    if (!dryRun) journalReclaimRefusal(dir, repo, `not reclaimed — ${proof.reason}`, { unpushed: true });
    if (flags.json) process.stdout.write(`${JSON.stringify({ lane: n, path: dir, dryRun, reclaimed: false, ...proof }, null, 2)}\n`);
    return;
  }

  // #xl5xhmj — content being PRESERVED (already pushed) never by itself proves the lane is done: its live
  // worker can be mid-verify or mid-PR, having just pushed, with its own lease already gone (see #xbk2is9). The
  // ONLY guard this direct-reset path ran before was the live-LEASE check above — this is the SAME liveness
  // gate `cmdReclaimSalvage` always ran (live owner session / live process cwd / quiet period), now run here
  // too, for every normal or automated reclaim, preserved or not. Only a human `--override` may skip it;
  // WE_LANE_RECOVERY_BACKUP marks an automatic content override, which must still prove the owner is gone.
  // Shared by BOTH liveness-gate call sites below (the initial read here, and the "under the hold" re-check
  // after the claim), so the two KEPT reports (identical log/JSON shape, differing only in the
  // `(re-checked under the hold)` suffix and whether a just-claimed marker needs releasing) can never quietly
  // drift apart. Reports + returns `true` on an ineligible gate; a caller does `if (reportKept(...)) return;`.
  const reportKept = (gate, extra, { underHold, ownSession } = {}) => {
    if (gate.eligible) return false;
    // owner-operation: abandon only this reclaim's temporary hold.
    if (underHold) takeMarkerIf(dir, (moved) => moved?.session === ownSession, n);
    log(`  lane-${n}: KEPT (not reset) — ${gate.reason}${underHold ? ' (re-checked under the hold)' : ''}`);
    if (!dryRun) journalReclaimRefusal(dir, repo, `kept — owner not proven gone: ${gate.reason}`);
    if (flags.json) {
      process.stdout.write(`${JSON.stringify({ lane: n, path: dir, dryRun, reclaimed: false, kept: true, keptReason: gate.reason, ...extra }, null, 2)}\n`);
    }
    return true;
  };
  if (requireLiveness) {
    const liveness = laneLivenessGate({ dir });
    if (reportKept(liveness, proof)) return;
  }

  const overriding = !proof.preserved && override; // explicit + logged (#4139) — never silent, never automatic
  if (overriding) {
    log(`  lane-${n}: OVERRIDE (#4139, operator call) — proceeding despite: ${proof.reason}`);
  }
  if (dryRun) {
    log(`  lane-${n}: WOULD reclaim${overriding ? ' (OVERRIDE)' : ''} — ${proof.reason}`);
    if (flags.json) {
      process.stdout.write(`${JSON.stringify({ lane: n, path: dir, dryRun, reclaimed: false, wouldReclaim: true, override: overriding, ...proof }, null, 2)}\n`);
    }
    return;
  }

  const file = LEASE_MARKER(dir);
  const session = `lane-pool-reclaim-${process.pid}-${randomBytes(4).toString('hex')}`;
  const body = `${JSON.stringify(leaseBody({
    session, purpose: 'lane-pool-reclaim', acquiredAt: new Date().toISOString(),
    host: hostname(), pid: process.pid, ownerSession: process.env.CLAUDE_CODE_SESSION_ID || null,
  }), null, 2)}\n`;
  // PR #2641 review — a dead session never `release`d, so its TTL-stale marker is usually STILL on disk; the
  // O_EXCL create below would always hit it. Take it aside first exactly as `claimLaneForRemoval` does: only if
  // it is still the SAME stale lease judged above (a fresh acquire since then is put back and wins).
  if (process.env.LANE_POOL_RECLAIM_TEST_BARRIER) pauseForTestBarrier(process.env.LANE_POOL_RECLAIM_TEST_BARRIER);
  if (lease && !takeMarkerIf(dir, (moved) => sameStaleLease(moved, lease, ttlMs), n)) {
    fail(`lane-${n}: its lease changed between the read above and the claim attempt — not reclaimed, safe to retry`);
  }
  if (lease) journalLaneEvent(dir, { action: 'lease-expire', leaseSession: lease.session, reason: 'stale lease claimed by reclaim' });
  try {
    withLaneLeaseMutation(file, () => writeFileSync(file, body, { flag: 'wx' }));
  } catch (error) {
    if (error.code === 'ELEASEMUTATIONRELEASE') throw error;
    fail(`lane-${n}: a lease appeared between the read above and the claim attempt — not reclaimed, safe to retry`);
  }
  // Origin is asked before the last looks at the lane, so that they see what is saved while it answers.
  let stays = null;
  const keepLane = (unpushed) => {
    // owner-operation: abandon this reclaim's hold when the lane cannot be reset safely.
    takeMarkerIf(dir, (moved) => moved?.session === session, n);
    log(`  lane-${n}: NOT reclaimed — ${stays}`);
    journalReclaimRefusal(dir, repo, `not reclaimed — ${stays}`, { unpushed, before: laneStateSnapshot(dir, `origin/${repo.branch}`) });
    if (flags.json) process.stdout.write(`${JSON.stringify({ lane: n, path: dir, dryRun, reclaimed: false, kept: true, keptReason: stays }, null, 2)}\n`);
  };
  scrubClaimedLaneConfig(dir, 'before reclaim reset', { refuse: (_dir, why) => { stays = why; }, origin: repo.originUrl });
  if (!stays) stays = fetchBeforeReset(repo, dir);
  if (stays) { keepLane(!proof.preserved); return; }
  // A clean lane can gain staged work after recovery's backup. Diagnose that index
  // under our lease before the generic preservation refusal hides it. This does not
  // authorize new content; the preservation re-check and final backup guard still apply.
  if (automaticRecovery && !proof.preserved && !override) {
    const backup = verifyRecoveryBackup({ laneDir: dir, proof, manifestPath: process.env.WE_LANE_RECOVERY_BACKUP });
    if (!backup.ok) {
      // owner-operation: abandon this reclaim's hold when its backup proof fails.
      takeMarkerIf(dir, (moved) => moved?.session === session, n);
      log(`  lane-${n}: NOT reclaimed — ${backup.error}`);
      return;
    }
  }
  // Re-check UNDER the hold — closes the race window between the first read above and this claim.
  const reproof = laneReclaimPreservationProof(dir, repo.branch, repo);
  // #4139 — `--override` forgives ONLY the specific unpreserved content this call's INITIAL proof already
  // named and logged above (what the operator actually looked at before typing `--override`). If anything NEW
  // and unpreserved raced in during the tiny window between that look and this claim, it was never reviewed by
  // anyone — override must not silently swallow it too. `isSubset` below is true when the re-check's
  // unpreserved sets are entirely contained in the original's (nothing new; some may have even resolved, e.g.
  // a concurrent push finished landing — strictly safer, still allowed).
  const isSubset = (a, b) => a.every((x) => b.includes(x));
  const overrideStillCovers = overriding
    && !reproof.unseen
    && isSubset(reproof.unpreservedFiles, proof.unpreservedFiles)
    && isSubset(reproof.unpreservedCommitShas, proof.unpreservedCommitShas);
  if (!reproof.preserved && !overrideStillCovers) {
    // Hand the lane back with its work intact, dropping only a marker that is still OUR claim (as trim does). A
    // stale lease taken aside above is not restored — it was already dead, exactly like trim's same path.
    // owner-operation: abandon this reclaim's hold after work appeared.
    takeMarkerIf(dir, (moved) => moved?.session === session, n);
    const why = overriding
      ? `NEW unpreserved content appeared after the initial look — override never covers content nobody reviewed (${reproof.reason})`
      : `work appeared after the initial check (${reproof.reason})`;
    log(`  lane-${n}: NOT reclaimed — ${why}`);
    journalReclaimRefusal(dir, repo, `not reclaimed — ${why}`, { unpushed: true });
    if (flags.json) process.stdout.write(`${JSON.stringify({ lane: n, path: dir, dryRun, reclaimed: false, override: overriding, ...reproof }, null, 2)}\n`);
    return;
  }
  // #xl5xhmj — re-check liveness UNDER the hold too, closing the same tiny race the preservation reproof above
  // already closes: a live session could start (or resume) in the window between the initial gate read and
  // this claim. Only human overrides skip this, matching the initial gate above.
  let relive = null;
  if (requireLiveness) {
    relive = laneLivenessGate({ dir, ignoreLeaseSession: session }); // ignore only our temporary hold
    if (reportKept(relive, reproof, { underHold: true, ownSession: session })) return;
  }
  // #4370 fork 3 — the ONE statement of "never destroy unpushed work unless the owner is provably gone (or a
  // human overrode)". Every branch above already enforces it piecewise; this is the final word, right at the
  // reset, and its verdict is what the journal line records.
  const before = laneStateSnapshot(dir, `origin/${repo.branch}`);
  const verdict = destructiveActionVerdict({
    unpushed: !reproof.preserved, ownerGone: relive ? relive.eligible : null, override: overriding, ownerReason: relive?.reason,
  });
  if (!verdict.allowed) {
    // owner-operation: abandon this reclaim's hold when the final destruction gate refuses.
    takeMarkerIf(dir, (moved) => moved?.session === session, n);
    log(`  lane-${n}: NOT reclaimed — ${verdict.reason}`);
    journalReclaimRefusal(dir, repo, `not reclaimed — ${verdict.reason}`, { unpushed: true, before });
    if (flags.json) process.stdout.write(`${JSON.stringify({ lane: n, path: dir, dryRun, reclaimed: false, ...reproof }, null, 2)}\n`);
    return;
  }
  if (process.env.WE_LANE_RECOVERY_BACKUP !== undefined) {
    const backup = verifyRecoveryBackup({ laneDir: dir, proof: () => laneReclaimPreservationProof(dir, repo.branch, repo), manifestPath: process.env.WE_LANE_RECOVERY_BACKUP });
    if (!backup.ok) {
      // owner-operation: abandon this reclaim's hold when final backup verification fails.
      takeMarkerIf(dir, (moved) => moved?.session === session, n);
      log(`  lane-${n}: NOT reclaimed — ${backup.error}`);
      return;
    }
  }
  if (!stays) stays = notPartOfFetch(repo, dir);
  // The lane's settings are read again here, last: the fetch and the looks above take long enough for them to change.
  scrubClaimedLaneConfig(dir, 'before reclaim reset', { refuse: (_dir, why) => { stays = why; } });
  if (stays) { keepLane(!reproof.preserved); return; }
  execFileSync('git', ['reset', '--hard', `refs/remotes/origin/${repo.branch}`], { cwd: dir, stdio: 'ignore', ...defaultGitTimeoutOpt(), env: { ...laneGitHardeningEnv(LANE_GIT_ENV), GIT_WORK_TREE: dir } });
  execFileSync('git', ['clean', '-fd'], { cwd: dir, stdio: 'ignore', ...defaultGitTimeoutOpt(), env: { ...laneGitHardeningEnv(LANE_GIT_ENV), GIT_WORK_TREE: dir } });
  withLaneLeaseMutation(file, () => rmSync(file, { force: true })); // back to the free-pool state — the same end state a normal `release` leaves
  journalLaneEvent(dir, {
    action: 'reclaim-reset', before, headAfter: laneHead(dir),
    leaseSession: lease?.session,
    unpushed: !reproof.preserved, preserved: reproof.preserved, override: overriding || undefined,
    reason: `${typeof flags.reason === 'string' ? `${flags.reason}: ` : ''}${reproof.reason}${relive ? `; ${relive.reason}` : ''}`,
    loud: verdict.loud || undefined,
  });
  log(`  lane-${n}: reclaimed${overriding ? ' (OVERRIDE, #4139 — operator call)' : ''} — reset to origin/${repo.branch} (${reproof.reason})`);
  if (flags.json) process.stdout.write(`${JSON.stringify({ lane: n, path: dir, dryRun, reclaimed: true, override: overriding, ...reproof }, null, 2)}\n`);
}

/**
 * `reclaim --lane=N --salvage [--dry-run]` — the snapshot-then-reclaim path for a lane whose content is NOT
 * provably preserved (`finished-needs-review` / `unknown-work`). Order: liveness gate → claim the lease
 * marker → re-check the gate under the hold → salvage (bundle verified to carry every salvage ref) → remove
 * litter worktrees → reset + clean → release. Any failure before the reset hands the lane back untouched.
 */
function cmdReclaimSalvage(repo, { n, dir, dryRun, lease, proof }) {
  const out = (obj) => { if (flags.json) process.stdout.write(`${JSON.stringify({ lane: n, path: dir, dryRun, ...obj }, null, 2)}\n`); };
  // #xl5xhmj — the SAME shared gate `cmdReclaim`'s own direct-reset path now also runs
  // (`lib/lane-salvage.mjs#laneLivenessGate`), never a second hand-rolled read — the two had drifted apart
  // before this fix (only this salvage path checked liveness at all).
  const gate = (ignoreLeaseSession) => {
    const last = lastLaneHistoryEntry(readLaneHistory(dir)) || {};
    return { ...laneLivenessGate({ dir, ignoreLeaseSession }), last };
  };
  const g = gate();
  if (!g.eligible) {
    log(`  lane-${n}: KEPT (not salvaged) — ${g.reason}`);
    if (!dryRun) journalReclaimRefusal(dir, repo, `kept (not salvaged) — ${g.reason}`, { unpushed: !proof.preserved });
    out({ reclaimed: false, salvaged: false, kept: true, keptReason: g.reason, ...proof });
    return;
  }
  if (dryRun) {
    log(`  lane-${n}: WOULD salvage then reclaim — ${proof.reason}`);
    out({ reclaimed: false, wouldReclaim: true, wouldSalvage: true, ...proof });
    return;
  }
  const file = LEASE_MARKER(dir);
  const session = `lane-pool-salvage-${process.pid}-${randomBytes(4).toString('hex')}`;
  const body = `${JSON.stringify(leaseBody({
    session, purpose: 'lane-pool-salvage', acquiredAt: new Date().toISOString(),
    host: hostname(), pid: process.pid, ownerSession: process.env.CLAUDE_CODE_SESSION_ID || null,
  }), null, 2)}\n`;
  if (process.env.LANE_POOL_RECLAIM_TEST_BARRIER) pauseForTestBarrier(process.env.LANE_POOL_RECLAIM_TEST_BARRIER);
  if (lease && !takeMarkerIf(dir, (moved) => sameStaleLease(moved, lease, ttlMsFromFlags()), n)) {
    fail(`lane-${n}: its lease changed between the read above and the claim attempt — not reclaimed, safe to retry`);
  }
  if (lease) journalLaneEvent(dir, { action: 'lease-expire', leaseSession: lease.session, reason: 'stale lease claimed by salvage' });
  try { withLaneLeaseMutation(file, () => writeFileSync(file, body, { flag: 'wx' })); } catch (error) {
    if (error.code === 'ELEASEMUTATIONRELEASE') throw error;
    fail(`lane-${n}: a lease appeared between the read above and the claim attempt — not reclaimed, safe to retry`);
  }
  // owner-operation: release only this salvage's temporary hold on any later refusal.
  const giveBack = () => takeMarkerIf(dir, (moved) => moved?.session === session, n);
  const g2 = gate(session);
  if (!g2.eligible) {
    giveBack();
    log(`  lane-${n}: KEPT (not salvaged) — ${g2.reason} (re-checked under the hold)`);
    journalReclaimRefusal(dir, repo, `kept (not salvaged) — ${g2.reason} (re-checked under the hold)`, { unpushed: !proof.preserved });
    out({ reclaimed: false, salvaged: false, kept: true, keptReason: g2.reason });
    return;
  }
  // Salvage stages the tree (`add -A`), which runs a lane-set clean filter no env pin can reach: scrub first,
  // under the hold, not only before the reset below (PR #5775 self-review).
  let stays = null;
  scrubClaimedLaneConfig(dir, 'before salvage', { refuse: (_dir, why) => { stays = why; }, origin: repo.originUrl });
  // Origin is asked before the save, so that the save holds what is written while it answers.
  // A fetch that fails still lets the work be saved; the lane is then not reset.
  const unfetched = stays ? null : fetchBeforeReset(repo, dir);
  if (stays) {
    giveBack();
    log(`  lane-${n}: KEPT — ${stays}: nothing was saved, lane untouched`);
    out({ reclaimed: false, salvaged: false, kept: true, keptReason: stays });
    return;
  }
  let salvage;
  try {
    salvage = salvageLane({
      dir, lane: n, pool: basename(repo.poolDir), branchRef: `origin/${repo.branch}`,
      reason: proof.reason,
      meta: {
        lastHolder: g2.last,
        // The same content-based card guess `lane-whois.mjs` uses (dirty backlog paths, HEAD subject, branch).
        cards: (() => {
          try {
            const { trackedModifiedPaths, untrackedPaths } = gitStatusSummary(dir);
            // HEAD's subject only names THIS lane's work when HEAD is not already on origin (else it is main's tip).
            const ahead = Number(readGit(['rev-list', '--count', `refs/remotes/origin/${repo.branch}..HEAD`], { cwd: dir, stdio: ['ignore', 'pipe', 'ignore'], ...readOnlyGitEnv(['rev-list']) }).trim()) || 0;
            const subject = ahead ? readGit(['log', '-1', '--format=%s'], { cwd: dir, stdio: ['ignore', 'pipe', 'ignore'], ...readOnlyGitEnv(['log']) }).trim() : '';
            const branch = readGit(['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: dir, stdio: ['ignore', 'pipe', 'ignore'], ...readOnlyGitEnv(['rev-parse']) }).replace(/\r?\n$/, '');
            return guessCardIds({ paths: [...trackedModifiedPaths, ...untrackedPaths], commitSubject: subject, branch });
          } catch { return []; }
        })(),
      },
    });
  } catch (e) {
    giveBack();
    log(`  lane-${n}: KEPT — salvage failed, lane untouched (${String(e?.message || e).split('\n')[0]})`);
    out({ reclaimed: false, salvaged: false, kept: true, keptReason: `salvage failed: ${String(e?.message || e).split('\n')[0]}` });
    return;
  }
  const before = laneStateSnapshot(dir, `origin/${repo.branch}`);
  const removedWorktrees = removeLitterWorktrees(dir, salvage.worktrees);
  if (!stays) stays = unfetched || notPartOfFetch(repo, dir);
  // The settings are read last, right before the reset.
  scrubClaimedLaneConfig(dir, 'before reclaim reset', { refuse: (_dir, why) => { stays = why; }, origin: repo.originUrl });
  if (stays) {
    giveBack();
    log(`  lane-${n}: saved, NOT reset — ${stays}`);
    out({ reclaimed: false, salvaged: true, kept: true, keptReason: stays });
    return;
  }
  execFileSync('git', ['reset', '--hard', `refs/remotes/origin/${repo.branch}`], { cwd: dir, stdio: 'ignore', ...defaultGitTimeoutOpt(), env: { ...laneGitHardeningEnv(LANE_GIT_ENV), GIT_WORK_TREE: dir } });
  execFileSync('git', ['clean', '-fd'], { cwd: dir, stdio: 'ignore', ...defaultGitTimeoutOpt(), env: { ...laneGitHardeningEnv(LANE_GIT_ENV), GIT_WORK_TREE: dir } });
  // owner-operation: drop only this salvage's temporary claim, under the shared mutation mutex.
  takeMarkerIf(dir, moved => moved?.session === session, n);
  // #4370 — unpushed content here was SAVED first (a verified bundle), and the owner was proven gone (g2).
  journalLaneEvent(dir, {
    action: 'salvage-reset', before, headAfter: laneHead(dir),
    leaseSession: lease?.session,
    unpushed: !proof.preserved, salvagedTo: salvage.bundle || salvage.outDir || undefined,
    reason: `${typeof flags.reason === 'string' ? `${flags.reason}: ` : ''}${proof.reason}; ${g2.reason}`,
    removedWorktrees: removedWorktrees.length ? removedWorktrees : undefined,
  });
  log(`  lane-${n}: salvaged-to ${salvage.bundle || '(nothing unique — patch/index only)'} [${salvage.refs.join(', ') || 'no refs'}]` +
    `${removedWorktrees.length ? `, removed worktree(s) ${removedWorktrees.join(', ')}` : ''} — reset to origin/${repo.branch}`);
  out({ reclaimed: true, salvaged: true, salvage: { bundle: salvage.bundle, outDir: salvage.outDir, refs: salvage.refs, cards: salvage.cards, prs: salvage.prs }, removedWorktrees });
}

// ── keep (#4139) — record "I looked at this queued lane, leave it" so it stops resurfacing ─────────
//
// The other half of the LANE RECLAIM one-click pair. `we:scripts/operations/operator-queue.mjs`'s
// `laneReclaimQueue` lists every `finished-needs-review` / `unknown-work` lane on every tick, forever, until
// something actions it — for a lane the operator has genuinely looked at and decided is fine to leave sitting
// (not worth `--override` reclaiming, not actively in use, just not urgent), there was no way to say so short
// of it silently resurfacing every single run. `keep` writes a small durable marker — mirroring how
// `we:scripts/conveyor/stand-down.mjs` records a terminal marker for a PR, the SAME "a decision needs a
// durable record, not a hope that nobody re-asks" shape, adapted to a LANE (a filesystem directory, not a PR
// comment thread) rather than duplicating that PR-shaped mechanism.
//
// SELF-INVALIDATING BY FINGERPRINT, not by clock. The marker records the lane's CURRENT `headSha` +
// `dirtyPaths` + `aheadShas` ({@link laneFingerprint}) alongside the decision; `we:scripts/lane-whois.mjs`
// re-derives that same fingerprint on every read and only honors the marker when
// `we:scripts/lib/lane-whois-core.mjs#keepMarkerApplies` says it still matches. So `keep` never permanently
// silences a lane number — it silences THIS content, and the moment the lane's content changes (new work
// lands, or a fresh `acquire`/`reclaim` resets it for reuse), the old decision stops applying on its own and
// the lane is free to resurface if it once again needs one.
function cmdKeep(repo) {
  const n = Number(flags.lane);
  if (!Number.isInteger(n) || n < 1) {
    fail('keep needs --lane=<positive integer> — it records a decision about ONE specific lane, never a batch');
  }
  const dir = laneDir(repo, n);
  if (!existsSync(dir)) fail(`lane-${n} does not exist under ${repo.poolDir}`);

  const fingerprint = laneFingerprint(dir, repo.branch);
  const marker = {
    keptAt: new Date().toISOString(),
    keptBy: `${hostname()}:${process.pid}`,
    ownerSession: process.env.CLAUDE_CODE_SESSION_ID || null,
    reason: typeof flags.reason === 'string' ? flags.reason : null,
    fingerprint,
  };
  writeFileSync(KEEP_MARKER(dir), `${JSON.stringify(marker, null, 2)}\n`);
  log(`  lane-${n}: kept — excluded from LANE RECLAIM until its content changes (#4139)${marker.reason ? ` — ${marker.reason}` : ''}`);
  if (flags.json) process.stdout.write(`${JSON.stringify({ lane: n, path: dir, kept: true, ...marker }, null, 2)}\n`);
}

// ── renew — extend the current hold without running acquire or touching the lane tree ────────────

const RENEW_USAGE = 'usage: lane-pool.mjs renew --lane=<positive integer> --session=<holder> [--ttl-minutes=M] [--exact-ttl] [--json]';
function cmdRenew(repo) {
  const n = Number(flags.lane);
  if (typeof flags.lane !== 'string' || !/^[1-9]\d*(?![\s\S])/.test(flags.lane) || !Number.isSafeInteger(n)) fail(RENEW_USAGE);
  const dir = laneDir(repo, n);
  const result = renewLeaseMarker(LEASE_MARKER(dir), {
    session: flags.session, ttlMinutes: flags['ttl-minutes'], exactTtl: !!flags['exact-ttl'], force: flags.force !== undefined,
  }, {
    // Pause-only race seam, as in the existing reclaim/release paths. It grants no authority.
    pause: stage => {
      const barrier = process.env.LANE_POOL_RENEW_TEST_BARRIER;
      if (barrier && (process.env.LANE_POOL_RENEW_TEST_BARRIER_AT || 'judged') === stage) pauseForTestBarrier(barrier);
    },
  });
  if (!result.ok) fail(`lane-${n}: ${poolEvidenceLine(result.reason)}`);
  const { lease, ttlMinutes, wasExpired } = result;
  if (!journalLaneEvent(dir, { action: 'renew', reason: wasExpired ? 'holder renewed an expired lease' : 'holder renewed its lease',
    leaseSession: lease.session, workerSession: lease.workerSession })) {
    log(`WARNING lane-${n}: lease renewed, but renew journal event could not be written`);
  }
  log(`lane-${n}: lease renewed${wasExpired ? ' (had expired)' : ''} until ${new Date(Date.parse(lease.renewedAt) + ttlMinutes * 60_000).toISOString()}`);
  if (flags.json) process.stdout.write(`${JSON.stringify({ lane: n, holder: lease.holder ?? null, session: lease.session,
    renewedAt: lease.renewedAt, ttlMinutes, expiresAt: new Date(Date.parse(lease.renewedAt) + ttlMinutes * 60_000).toISOString(), wasExpired })}\n`);
}

// ── adopt (#2997 r2) — the dispatcher → worker OCCUPANCY hand-off ──────────────────────────────────
//
// WHY THIS EXISTS. `acquire` stamps `ownerSession` from the env of the process that RUNS it. When an operator
// (or any dispatcher) leases a lane on an agent's behalf, that field records the DISPATCHER — the agent then
// sent to work in the lane runs under a session id of its own. So `ownerSession` answers "who leased it",
// never "who is working in it", and the Edit/Write guard cannot safely deny on it (it would refuse the lane's
// own occupant — the F1 finding on PR #1234). `adopt` is the missing half: the WORKER declares itself, the
// marker records it in the dedicated `workerSession` field, and from that moment `guard-lane.mjs` refuses
// Edit/Write from any OTHER session. Idempotent; a lane already occupied by a different LIVE session needs
// `--force` (deliberate takeover), which prints who is being displaced.
function cmdAdopt(repo) {
  const n = Number(flags.lane);
  if (!Number.isInteger(n) || n < 1) fail('adopt needs --lane=<positive integer> — it declares YOU the occupant of that lane');
  const me = process.env.CLAUDE_CODE_SESSION_ID || null;
  if (!me) fail('adopt needs a durable session id (CLAUDE_CODE_SESSION_ID) to stamp — without one there is nothing to declare, and the Edit/Write guard stays fail-open for this lane');
  const dir = laneDir(repo, n);
  const adoption = withLaneLeaseMutation(LEASE_MARKER(dir), () => {
    const lease = readLease(dir);
    if (!lease) return { refusal: `lane-${n} holds no lease to adopt — acquire it first (\`acquire --lane=${n} --purpose=<why> --adopt\`)` };
    if (isLeaseStale(lease, Date.now(), ttlMsFromFlags())) {
      return { refusal: `lane-${n}'s lease is STALE (${describeLease(lease)}) — a stale lease reads as no lease; re-acquire the lane rather than adopting a dead hold` };
    }
    const current = laneWorkerSession(lease);
    if (current && current !== me && !flags.force) {
      return { refusal:
        `lane-${n} is already declared as occupied by session ${current} (${describeLease(lease)}) — adopting it would take it out from under a working agent.\n` +
        `    If that agent is gone, pass --force to take it over deliberately; otherwise acquire your own lane (\`acquire --purpose=<why> --adopt\`).`,
      };
    }
    writeFileSync(LEASE_MARKER(dir), JSON.stringify({ ...lease, workerSession: me }, null, 2) + '\n');
    return { lease, current };
  });
  if (adoption.refusal) fail(adoption.refusal); // Exit only after the mutex has been released.
  const { lease, current } = adoption;
  // #3383 — record the occupancy hand-off in the lane-history ledger (best-effort).
  appendLaneHistory(dir, laneHistoryEntry({ event: 'adopt', ownerSession: me, workerSession: me, session: lease.session }));
  journalLaneEvent(dir, {
    action: 'adopt', reason: current && current !== me ? `took over from ${current}` : 'occupant declared',
    before: laneStateSnapshot(dir, `origin/${repo.branch}`), leaseSession: lease.session, workerSession: me,
  });
  log(`  adopted lane-${n} — occupant session is now ${me}${current && current !== me ? ` (took over from ${current})` : ''}`);
  log('    Edit/Write into this lane from ANY other session is now refused by guard-lane.mjs (#2997).');
  if (flags.json) process.stdout.write(JSON.stringify({ lane: n, path: dir, workerSession: me, previousWorkerSession: current }, null, 2) + '\n');
}

// ── map / unmap (#2139) — maintain the item → lane page-port registry ───────────────────────────────
function cmdMap(repo) {
  const n = Number(flags.lane);
  if (!Number.isInteger(n) || n < 1) fail('map needs --lane=<positive integer>');
  const items = String(flags.item ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => /^\d+$/.test(s));
  if (items.length === 0) fail('map needs --item=NNN[,NNN…]');
  const port = lanePagePort(repo, n);
  if (port === null) fail(`pool "${repo.name}" has no PORT_BANDS entry — no page port to map`);
  registerItemsToLane(repo, n, items);
  log(`mapped ${items.join(', ')} → lane-${n} (port ${port}) in ${registryPath(repo)}`);
}

function cmdUnmap(repo) {
  if (flags.all) {
    writePortRegistry(repo, {});
    log(`cleared ${registryPath(repo)}`);
    return;
  }
  if (flags.lane !== undefined) return unmapLanes(repo, [Number(flags.lane)]);
  const items = String(flags.item ?? '')
    .split(',')
    .map((s) => String(Number(s.trim())))
    .filter((s) => s !== 'NaN');
  if (items.length === 0) fail('unmap needs --item=NNN[,NNN…], --lane=N, or --all');
  const entries = readPortRegistry(repo);
  const dropped = items.filter((num) => num in entries);
  for (const num of dropped) delete entries[num];
  writePortRegistry(repo, entries);
  log(dropped.length ? `unmapped ${dropped.join(', ')}` : '(nothing to unmap)');
}

// ── flag validation ──────────────────────────────────────────────────────────────────────────────────
// Every flag this script reads ANYWHERE, across every command (verified by grepping every `flags.x` /
// `flags['x']` read in this file). The arg parser above (`for (const a of rest) ...`) puts ANY `--foo` into
// `flags` with zero validation, so a typo or unsupported flag silently no-ops instead of erroring — on a
// destructive command like `acquire` that is a real footgun, not a cosmetic one: `acquire --help` (meant to
// print usage) was accepted as a plain `acquire` with an ignored `help` flag, auto-picked a free lane, and
// reset it — no error, no warning, the exact silent-failure shape lane-pool already goes to lengths to avoid
// elsewhere (dirty/ahead guards, live-lease guards). This is a flat, not per-command, allowlist: a command
// reading a flag meant for a different command is a much smaller, less surprising mistake than an
// unrecognized flag vanishing outright, and a flat set can't drift out of sync with which command reads what.
const KNOWN_FLAGS = new Set([
  'max-behind',
  'acquirable', 'adopt', 'all', 'all-pools', 'at', 'base', 'branch', 'count', 'discard', 'force', 'item', 'json', 'lane',
  'name', 'no-install', 'no-reap', 'no-reset', 'origin', 'pool', 'purpose', 'reference', 'release-reserved',
  'repo', 'reserve', 'scope', 'session', 'expect-holder', 'holder-pid', 'ttl-minutes', 'exact-ttl', 'wait-ms',
  // #xn432dz — list --acquirable's single-flight cache / early-stop / bounded-scan knobs.
  'limit', 'no-cache', 'cache-ttl-ms', 'scan-timeout-ms', 'list-contention-grace-ms',
  // list --acquirable's per-lane "holds un-pushed work" memo (see VERDICT_MEMO_FILE).
  'no-verdict-memo', 'verdict-memo-max-age-ms', 'clean-verdict-memo-max-age-ms',
  // xkv3p37 — list --acquirable's per-lane clean-verdict reuse window (see LANE_CLEAN_MEMO_FILE).
  'lane-clean-reuse-ms',
  // #4025 — provision --acquirable's per-call new-lane cap, and trim's own cap/dry-run knobs.
  'max-new', 'max', 'dry-run',
  // #3383 — acquire's own growth-on-empty knobs: hard ceiling and per-call new-lane cap.
  'hard-max', 'growth-max-new',
  // #x2psfwz — release --all-pools --session=<name>'s optional ownerSession co-selector (a reused PR_KIND
  // session name is ambiguous between dispatch rounds; this narrows a by-session release to one specific round).
  'owner-session',
  // #4139 — reclaim's operator override (explicit, logged, never automatic — see cmdReclaim's own docblock),
  // and keep's free-text reason.
  'override', 'reason', 'salvage',
  // #4122 — acquire's free-lane-list fast-path knobs (see `we:scripts/lib/free-lane-list.mjs`'s own header).
  'no-free-list', 'free-list-max-age-ms',
  // #4345 — status --leased-only: skip the 4 git calls per UNLEASED lane (rev-parse ×2, status --porcelain,
  // rev-list) for a reader that only consumes leased rows (conveyor-state.mjs / scope-lease-collect.mjs).
  'leased-only',
  // Host churn cut (2026-10-04) — status's opt-in reuse window for a signature-matched cached probe.
  'max-age-ms',
  'watch', // gc --watch: recurring serialized maintenance, lanes.gc.schedule between passes
]);

// Maintenance may run under an external scheduler (`gc`) or as one recurring process (`gc --watch`).
// Every pass re-resolves policy, checks host load, and takes the same host lock across all lane pools.
const recoveryEnabled = () => process.env.LANE_POOL_AUTO_RECOVER !== '0' && process.env.LANE_POOL_NO_RECOVER !== '1';
async function recoverRepoPool(repo, lanes = classifyLaneNames(readdirSync(repo.poolDir), acquireHardMaxFor(repo)).valid) {
  const io = realRecoverIo({ repo, lanePoolPath: fileURLToPath(import.meta.url),
    isLeased: n => !!liveLease(laneDir(repo, n), Date.now(), ttlMsFromFlags()) });
  const result = await recoverPool({ lanes, io });
  log(`auto-recover: reclaimed ${result.reclaimed.length}, kept-unpushed ${result.keptUnpushed.length}, leased ${result.keptLeased.length}, skipped ${result.skipped.length}, salvaged ${result.salvaged.map(({ lane, ref }) => `lane-${lane}: ${ref}`).join(', ') || 'none'}`);
  return result;
}
async function cmdGc(repo) {
  // A lane whose salvage is refused is KEPT and logged + journaled loud (salvageUnpushed), and the gc recovery
  // below still handles it by its own preservation path — so a per-lane refusal must not flip gc's exit status
  // (gc exited 0 before salvage joined it). A thrown error (bad flags) still fails the run.
  // Preserve GC recovery's established salvage namespace while covering every branch and stash tip.
  const salvage = async (lanes) => { try { const prior = process.exitCode; const ok = await salvageUnpushed(repo, { lanes, dryRun: !!flags['dry-run'], refBase: n => salvageRefName(n, new Date()) }); process.exitCode = prior; return ok; } catch (e) { log(`salvage-unpushed FAILED: ${String(e.message).replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, ' ')}`); process.exitCode = 1; return false; } };
  const heal = () => { try { healSiblings(repo); } catch (e) { log(`heal-siblings skipped: ${String(e.message).replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, ' ')}`); } };
  const pass = () => {
    const lanes = existingLanes(repo);
    const admitted = new Set();
    const result = scheduledLaneGc(lanes.map(n => laneDir(repo, n)), {
      log, interactive: !flags.watch && !!process.stdin.isTTY,
      // Only successful GC executions have passed the shared lock, per-lane schedule and host-load gates.
      exec: (file, args, options) => {
        const output = execFileSync(file, args, options);
        admitted.add(options.cwd);
        return output;
      },
    });
    return { ...result, lanes: lanes.filter(n => admitted.has(laneDir(repo, n))) };
  };
  const recover = async (lanes) => {
    if (!recoveryEnabled()) return;
    if (!repo.originUrl) {
      log('gc recovery skipped: canonical origin unresolved — pass --origin=<url> or --reference=<primary-checkout>');
      return;
    }
    try { await recoverRepoPool(repo, lanes); } catch (e) { log(`gc recovery skipped: ${String(e.message).replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, ' ')}`); }
  };
  const maintain = async () => {
    const result = pass();
    // Partial/unknown passes refuse recovery too; never act on a lane whose own schedule did not admit.
    if (result.ran && !result.reason) {
      heal();
      if (recoveryEnabled()) { await salvage(result.lanes); await recover(result.lanes); }
    }
    return result;
  };
  if (!flags.watch) { const result = await maintain(); log(`gc: ${result.ran ? 'pass completed' : result.reason}`); return; }
  const tick = async () => {
    let interval = 60000; // unreadable policy refuses the pass, then retries policy later
    try {
      interval = loadHostOverloadSettings({ log }).settings.lanes.gc.schedule;
      await maintain();
    } catch (e) { log(`gc skipped: ${e.message}`); }
    setTimeout(tick, Math.min(interval, 2147483647));
  };
  await tick();
}

// ── dispatch ──────────────────────────────────────────────────────────────────────────────────────
// Forwarding entry modules and symlinked scripts also dispatch this CLI on import.
// Importable cleanup helpers live in lib/lane-build-output.mjs instead.
const COMMANDS = {
  // Scheduler entrypoint: safe to invoke every tick; interval + host mutex suppress duplicate passes.
  gc: cmdGc,
  'heal-siblings': cmdHealSiblings,
  'salvage-unpushed': repo => salvageUnpushed(repo, { dryRun: !!flags['dry-run'] }),
  provision: cmdProvision,
  refresh: cmdRefresh,
  status: printStatus,
  list: cmdList,
  path: cmdPath,
  acquire: cmdAcquire,
  renew: cmdRenew,
  adopt: cmdAdopt,
  release: cmdRelease,
  remove: cmdRemove,
  trim: cmdTrim,
  reclaim: cmdReclaim,
  keep: cmdKeep,
  map: cmdMap,
  unmap: cmdUnmap,
};

if (!cmd || cmd === 'help' || cmd === '--help' || !COMMANDS[cmd]) {
  if (cmd && cmd !== 'help' && cmd !== '--help') process.stderr.write(`unknown command: ${cmd}\n`);
  process.stderr.write(
    'usage: lane-pool.mjs <gc|heal-siblings|salvage-unpushed|provision|refresh|status|list|path|acquire|renew|adopt|release|remove|trim|reclaim|keep|map|unmap> [--count=N] [--lane=N] [--all] [--all-pools] [--acquirable] [--max-new=N] ' +
      '[--item=NNN[,NNN…]] [--purpose=<slug>] [--session=<slug>] [--expect-holder=<slug>] [--adopt] [--base=<ref>] [--scope=<repo:path,...>] [--reserve] [--release-reserved] [--ttl-minutes=N] [--exact-ttl] [--no-reset] [--no-reap] [--limit=N] [--no-cache] [--cache-ttl-ms=N] [--scan-timeout-ms=N] [--list-contention-grace-ms=N] [--repo=<path>] [--pool=<name>] [--origin=<url>] ' +
      '[--reference=<path>] [--name=<slug>] [--branch=<ref>] [--no-install] [--force] [--json] [--max=N] [--dry-run] [--override] [--reason=<text>] ' +
      '[--no-free-list] [--free-list-max-age-ms=N] [--leased-only] [--max-behind=N]  # trim: shrink a pool to --max lanes (default per-repo cap; env LANE_POOL_TRIM_MAX)\n' +
      '  # gc [--watch]: serialized maintenance; --watch repeats at lanes.gc.schedule (default 24h), host load may defer a pass\n' +
      '  # heal-siblings [--dry-run] (R817): recreate an absent/dangling pool-root frontierui/plateau-app clone and remove only a dangling symlink at <primary>/<name>; gc calls it each pass\n' +
      '  # salvage-unpushed [--dry-run]: park all abandoned branch/HEAD/stash tips on origin, verify each SHA, then reset; gc calls it each pass\n' +
      '  # gc/acquire auto-recover backed-up lanes; disable with LANE_POOL_AUTO_RECOVER=0 or LANE_POOL_NO_RECOVER=1\n' +
      '  # status --leased-only (#4345): skip git for every unleased lane, keep the full probe only for leased ones\n' +
      '  # acquire (auto-pick, no --lane): on a full pool, grows it by up to --growth-max-new=N new lanes (default 4, env ' +
      'LANE_POOL_ACQUIRE_GROWTH_MAX_NEW) up to a --hard-max=N ceiling (default 90 for web-everything/30 for siblings, env LANE_POOL_HARD_MAX) ' +
      'before failing — refuses to grow on a live remote-probe failure (#3383)\n' +
      '  # acquire --list-contention-grace-ms=N: reuse nonempty cached candidates across lease churn for N ms ' +
      '(env LANE_POOL_LIST_CONTENTION_GRACE_MS, default 8000; 0 disables); empty lists still require a matching fingerprint\n' +
      '  # provision --count=N [--dry-run]: --dry-run reports what WOULD be provisioned and creates/resets nothing (#4139)\n' +
      '  # reclaim --lane=N [--dry-run] [--override] [--json]: reset ONE unleased lane to origin/<branch>, only once this call\'s ' +
      'OWN re-check proves every uncommitted/ahead change is still provably preserved (#3383 gap 2 — the mutation ' +
      'half of lane-whois.mjs\'s finished-reclaimable verdict); --override (#4139) forces past that gate for a ' +
      'finished-needs-review lane the operator reviewed by eye — explicit, logged, never automatic; --salvage snapshots ' +
      'unpreserved content (bundle + patch + refs/salvage/*, indexed under ~/.claude/lane-salvage) THEN resets, only ' +
      'when no live owner/process is in the lane and it has been quiet (WE_LANE_SALVAGE_QUIET_MIN, default 30)\n' +
      '  # keep --lane=N [--reason=<text>] [--json]: record "I looked at this lane, leave it" so operator-queue\'s ' +
      'LANE RECLAIM section excludes it until its content changes (#4139)\n',
  );
  process.exit(cmd && COMMANDS[cmd] === undefined && cmd !== 'help' ? 1 : 0);
}

if (positionals.length) {
  fail(`unexpected extra argument(s) after "${cmd}": ${positionals.join(' ')} — every lane-pool.mjs argument past the command is a --flag`);
}
const unknownFlags = Object.keys(flags).filter((f) => !KNOWN_FLAGS.has(f));
if (unknownFlags.length) {
  fail(
    `unrecognized flag(s): ${unknownFlags.map((f) => `--${f}`).join(', ')} — run \`node scripts/lane-pool.mjs help\` for the ` +
      `full flag list. A silently-ignored flag on a destructive command like \`acquire\` is exactly the footgun this check exists to close.`,
  );
}

// Pinned acquires keep the integration branch at its default; --branch names only the target.
if (flags.at !== undefined) {
  if (cmd !== 'acquire' || typeof flags.at !== 'string' || !/^[a-fA-F0-9]{40}(?![\s\S])/.test(flags.at)) fail('--at requires acquire and a full 40-hex sha');
  if (typeof flags.branch !== 'string' || !flags.branch.startsWith('lane/')) fail('--at requires --branch=lane/<x>');
  try { git(['check-ref-format', `refs/heads/${flags.branch}`], process.cwd()); }
  catch { fail('--at requires a valid --branch=lane/<x>'); }
  for (const flag of ['force', 'base', 'no-reset', 'reserve']) {
    if (flags[flag] !== undefined) fail(`--at is incompatible with --${flag}`);
  }
  flags.at = flags.at.toLowerCase();
}
if (cmd === 'acquire' && flags.at !== undefined && flags.lane === 'auto') delete flags.lane;

// Validate before repo resolution or dispatch so every flags.lane consumer is protected.
// A bare --lane is true, and Number(true) would silently select lane 1 even with --force.
// Use an absolute end assertion: `$` alone also accepts a trailing newline.
if (flags.lane !== undefined && (
  typeof flags.lane !== 'string' || !/^[1-9]\d*(?![\s\S])/.test(flags.lane) ||
  !Number.isSafeInteger(Number(flags.lane))
)) {
  fail(cmd === 'renew' ? RENEW_USAGE : '--lane requires a lane number');
}

// S1a: acquisition remains warn-only. Refuse only stale releases outside the exact own-lease shape,
// before resolving a repo or entering any command's mutation path. Do not alter lease/lock primitives.
const checksToolCheckout = ['acquire', 'release', 'status'].includes(cmd);
if (!checksToolCheckout && flags['max-behind'] !== undefined) {
  fail('--max-behind applies to acquire, release and status only');
}
if (checksToolCheckout) {
  let maxBehind;
  try { maxBehind = resolveMaxBehind(flags['max-behind'], process.env.WE_LANE_POOL_MAX_BEHIND); }
  catch (error) { fail(error.message); }
  const freshness = checkToolCheckout({
    checkoutRoot: SCRIPT_CHECKOUT,
    git: args => tryGit(args, SCRIPT_CHECKOUT, { timeout: LOCAL_GIT_TIMEOUT_MS }),
    env: process.env, realpath: realpathSync, maxBehind,
  });
  if (freshness.stale) {
    process.stderr.write(`${freshness.line.replace('<same command>', cmd)}\n`);
    const ownLeaseRelease = rest.filter(a => a === '--lane' || a.startsWith('--lane=')).length === 1
      && rest.some(a => /^--lane=[1-9]\d*(?![\s\S])/.test(a))
      && rest.filter(a => a === '--session' || a.startsWith('--session=')).length === 1
      && rest.some(a => a.startsWith('--session=') && a.length > '--session='.length)
      && !['--force', '--discard', '--release-reserved', '--all', '--all-pools', '--item']
        .some(flag => rest.some(a => a === flag || a.startsWith(`${flag}=`)));
    if (cmd === 'release' && !ownLeaseRelease) process.exit(3);
  }
}

const repo = resolveRepo();
if ((cmd === 'acquire' || cmd === 'release') && !flags.reference && !flags.repo) {
  repo.launchLane = launchLaneOf(repo);
}
if (process.env.LANE_POOL_TRACE_ORIGIN === '1') {
  log(`lane-pool: bound origin ${repo.originUrl || 'none'} (from ${repo.originSource})`.replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, ' '));
}
try { await COMMANDS[cmd](repo); }
catch (error) {
  if (error.code !== 'ELEASEMUTATIONLOCKED' && error.code !== 'ELEASEMUTATIONRELEASE') throw error;
  fail(error.message);
}
