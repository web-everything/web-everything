#!/usr/bin/env node
/**
 * @file scripts/lib/gh-throttle.mjs
 * @description A TRANSPARENT local queue/throttle for `gh` CLI calls (we:backlog/3621's "Amendment (2026-09-08,
 *   later same day)", Idea 1) — built to stop the real, live incident it names: many concurrent dispatched
 *   agents plus the conveyor runner independently calling `gh` tripped GitHub's SECONDARY (burst) rate limit
 *   tonight (100 concurrent requests / 900 REST points-per-min / 2000 GraphQL points-per-min, a SHARED,
 *   per-account ceiling — confirmed separate from and NOT reflected in the primary 5,000/hr `core`/`graphql`
 *   quota: `gh api rate_limit` showed 0 used there while calls were actively failing). Grepping this repo that
 *   night found 84 files invoking `gh` via a subprocess call with no shared gate at all.
 *
 * SCOPE, STATED PLAINLY (do not read this as "the 84 sites are migrated"): this module builds and proves the
 * WRAPPER only. It is wired into a handful of the conveyor runner's own highest-volume `gh`-calling paths (see
 * the wiring note at the bottom of this file) as the first real adopter — proof the mechanism works under real
 * concurrent load, not a full migration. Migrating the remaining call sites is separate, larger follow-up work
 * (filed; see the item this module's own PR body links).
 *
 * MECHANISM — MIRRORS `we:scripts/readiness/heavy-admission.mjs` (#3461/#3456) RATHER THAN REIMPLEMENTING IT.
 * That module already built a cross-process-safe counting semaphore on top of `file-locks.mjs`'s atomic
 * mkdir/O_EXCL primitives (the exact "single managed chokepoint... gating/serializing them" pattern #3621's
 * amendment names as the model to follow) — round-robin over `cap` independent single-holder locks, a
 * heartbeat-TTL lease as the correctness floor, and a same-machine PID-liveness fast path layered on top so a
 * crashed holder never strands the cap for the full TTL. This module does NOT re-derive any of that: it calls
 * `heavy-admission.mjs`'s own `tryAcquireSlot` / `releaseOwnedSlot` against a SEPARATE lock root
 * (`.admission/gh`, a sibling of `.admission/heavy`) with its OWN cap, so `gh`-call concurrency and
 * heavy-command concurrency are two independent pools sharing one proven mechanism, not two copies of it. A
 * second implementation of that policy would be exactly what #2607 forbids (heavy-admission.mjs's own header).
 *
 * THE CAP IS DELIBERATELY WELL UNDER GitHub's 100-concurrent secondary ceiling (`DEFAULT_GH_CONCURRENCY_CAP`,
 * overridable via `WE_GH_THROTTLE_CAP`) — conservative by the same design principle heavy-admission.mjs states
 * for its own cap (below measured/documented capacity, never near-full-utilization), leaving headroom for
 * whatever else on the host also calls `gh` outside this wrapper (the 84 not-yet-migrated sites).
 *
 * BACKOFF/RETRY ON A RATE-LIMIT-SHAPED FAILURE — reuses, rather than re-guesses, this repo's own ALREADY
 * incident-grounded classifier: `we:scripts/conveyor/infra-blocked.mjs#classifyPrOpenFailure` (built for the
 * 2026-07-24 GitHub outage / #3573's rate-limit research) already matches `/\b(rate limit|secondary rate|abuse
 * detection|api rate)\b/` against `gh` stderr — the real phrasing GitHub's API returns for both its primary
 * ("API rate limit exceeded…") and secondary ("You have exceeded a secondary rate limit…"/"…abuse detection
 * mechanism…") limits, both served as HTTP 403 or 429, sometimes carrying a `Retry-After` header (confirmed
 * against GitHub's own rate-limit documentation, 2026-09; exact wording not independently re-triggered here —
 * doing so on purpose would itself be an abusive load test against a live account, which is the failure mode
 * this module exists to prevent). {@link isRateLimitShaped} is a thin, exported alias over that same classifier
 * so this module and `infra-blocked.mjs` can never drift into two different opinions about what "rate limited"
 * means. On a match, {@link runGhSync} releases its semaphore slot (so a slow backoff never idles a scarce
 * concurrency slot other callers could use), sleeps a BOUNDED exponential backoff ({@link retryBackoffMs},
 * shaped like `infra-blocked.mjs`'s own `backoffMs` — doubling, capped, never instant and never unbounded),
 * re-acquires, and retries — up to `DEFAULT_RETRY_MAX_ATTEMPTS` (`WE_GH_THROTTLE_RETRY_MAX_ATTEMPTS`) total
 * attempts, after which the LAST real failure is re-thrown unchanged (never a synthetic error) — so a
 * genuinely exhausted retry looks, to the caller, exactly like an ordinary failed `gh` invocation.
 *
 * TWO TRANSPARENT INTEGRATION SHAPES, per #3621's ask that existing 84 callers be able to adopt this WITHOUT
 * their own call-site logic changing:
 *
 *   1. {@link runGhSync} — an IMPORTABLE, drop-in replacement for `execFileSync('gh', args, opts)`. Same
 *      signature shape (`(args, opts)`), same success return (whatever `execFileSync` would return — a
 *      string/Buffer of stdout, per `opts.encoding`), same THROWN error shape on failure (`error.status`,
 *      `error.stdout`, `error.stderr`, `error.message` — because on the non-retried path it delegates straight
 *      to a real `execFileSync('gh', args, opts)` call with `opts` passed through UNCHANGED, aside from an
 *      optional, separately-namespaced `opts.throttle` bag this module reads and strips before the real
 *      call — so it can never collide with a genuine `execFileSync` option). Wired as `createGhProvider`'s
 *      default `exec` in `we:scripts/lib/review-label-provider.mjs` and as `ci-queue-watch.mjs#defaultListRuns`'s
 *      default `exec` (see the wiring note below) — a caller using either seam gets the throttle for free with
 *      no call-site change at all.
 *   2. The CLI (`node scripts/lib/gh-throttle.mjs <same argv gh would take>`) — a full PROCESS-level
 *      transparent pass-through: same stdout bytes, same stderr bytes, same exit code, same stdin behavior
 *      (`stdio[0]` is `inherit`, so a caller piping input to `gh` sees it reach the real `gh` unchanged) as
 *      invoking the real `gh` binary directly. Internally this uses `child_process.spawnSync` (not
 *      `execFileSync`) specifically because `execFileSync` silently discards a SUCCESSFUL call's stderr
 *      (Node's own documented behavior — it returns only stdout on success), which would break byte-for-byte
 *      parity for any `gh` invocation that writes a warning to stderr while still exiting 0; `spawnSync`
 *      surfaces both streams unconditionally, on success or failure alike, which is what full-process
 *      transparency and the retry classifier both need. A caller that currently shells
 *      `execFileSync('gh', args, opts)` can swap to `execFileSync('node', ['scripts/lib/gh-throttle.mjs',
 *      ...args], opts)` with no other change — the retry loop lives entirely inside the child, so the parent's
 *      own call stays fully synchronous either way.
 *
 * KNOWN, STATED LIMITATION (not a silent gap): a retry re-spawns `gh` from scratch, so an invocation whose
 * `stdin` is a single-read, non-seekable pipe (rare for `gh` — almost every mutating call takes a
 * `--body-file`/`--*-file` flag instead, the same reason `we:scripts/lib/review-label-provider.mjs` posts
 * comments via a temp file rather than piped stdin) will NOT see the same stdin bytes on a second attempt. This
 * mirrors an inherent limit of retrying any subprocess call with piped input; it is not special to this module.
 *
 * ================================================================================================
 * #3670'S ADDITION (2026-09-22): a PER-MINUTE POINTS BUDGET, and CALL-VOLUME/EXHAUSTED-RETRY RECORDING. The
 * concurrency cap above bounds how many `gh` calls run AT ONCE; it says nothing about how many GitHub REST
 * "points" are spent over time, and a cap-6 semaphore alone still lets 6 calls a second sail past GitHub's
 * 900-points-per-minute secondary ceiling. {@link acquireGhPointsSync} adds that second, independent gate —
 * a fixed 60s window token bucket — using the SAME reuse discipline as the concurrency semaphore above: it
 * does not invent a new cross-process primitive, it calls `file-locks.mjs`'s existing `reserve`/`releaseLockDir`
 * (the same atomic mkdir/O_EXCL + heartbeat-TTL mutex heavy-admission.mjs's own slots are built from) as a
 * plain single-holder mutex guarding a tiny read-modify-write of one shared JSON state file
 * (`points-budget-state.json`, a sibling of the concurrency semaphore's own slot dirs under `.admission/gh`) —
 * so the budget is HOST-SHARED across every lane/process on the box, exactly like the concurrency cap, not a
 * per-process guess that many concurrent lanes could each independently blow past.
 *
 * THE DEFAULT (`DEFAULT_GH_POINTS_BUDGET_PER_MIN`, overridable via `WE_GH_THROTTLE_POINTS_BUDGET_PER_MIN`) is
 * derived, not invented — see that constant's own doc comment for the full methodology.
 *
 * POINTS-PER-CALL is a per-call declaration (`opts.throttle.points`, default 1 — the cost of the majority
 * shape, a single-item view), because different `gh` calls cost GitHub different points (card #3670's own
 * measurement: a single-PR view is 1 point, a 100-PR open list is 4). This module does not maintain a
 * per-subcommand cost table — that would need re-deriving GitHub's own points formula — a caller that knows
 * its call costs more than the default passes `throttle.points` explicitly.
 *
 * A CALL BEYOND BUDGET WAITS, IT DOES NOT FIRE — {@link acquireGhPointsSync} polls (bounded, fail OPEN on
 * timeout) until the current window has room or a
 * new window rolls over, exactly the shape `acquireGhSlotSync` already uses for the concurrency slot.
 *
 * RECORDING — {@link recordGhCallLogEntry} appends one JSON line per `gh` attempt (`calls.jsonl`, a sibling of
 * the budget state file) so the load estimates #3699 used stay honest going forward: this module used to have
 * no memory of how much it was actually called. A `retry_exhausted` line is appended in addition, on the
 * attempt that finally gives up — best-effort (never throws past the call, mirrors `recordGhThrottleMetric`'s
 * own discipline elsewhere in this codebase): a logging failure must never turn a working `gh` call into a
 * broken one.
 *
 * SELF-CALIBRATION AGAINST GitHub'S REAL LIVE RATE-LIMIT SIGNALS (epic #3383's git-manager vision, first real
 * slice — the guessed exponential backoff above was the whole story until now; a `gh pr create` that failed
 * TWICE in one day with no automatic retry at all is what motivated closing that gap).
 *
 * THREE signals exist, and they are NEVER conflated — doing so would misclassify the exact failure that hit us:
 *   1. PRIMARY limit (REST) — `x-ratelimit-remaining` / `x-ratelimit-reset` RESPONSE HEADERS on every REST call.
 *      `remaining: 0` means THIS quota (core/graphql/search/…) is exhausted until `reset` (a UNIX-epoch-seconds
 *      seconds timestamp).
 *   2. PRIMARY limit (GraphQL) — the SAME numbers, but IN-BAND: a `rateLimit { limit cost remaining resetAt }`
 *      field in the response BODY, present ONLY when the query itself asks for it (GitHub never attaches it
 *      unrequested). {@link parseGraphQLRateLimit} reads it for a future caller that does; none of this pass's
 *      wired call sites query for it (`gh pr create` is REST).
 *   3. SECONDARY (abuse/burst) limit — the ~100-concurrent / 900-REST-points-per-minute ceiling this module's
 *      concurrency cap already exists to avoid (see above), and the one that actually hit us twice. GitHub's own
 *      docs are explicit that this is a DIFFERENT mechanism from the primary quota — it is NEVER reported by
 *      `x-ratelimit-*`, and is knowable only REACTIVELY, from a `Retry-After` header on the 403/429 response that
 *      triggered it. {@link classifyRateLimitSignal} checks for `retry-after` FIRST and treats its presence as
 *      secondary UNCONDITIONALLY, so a response that carried both header families would still resolve to the one
 *      that actually told us how long to wait — the conflation risk named up front, closed by construction
 *      rather than by convention.
 *
 * HOW THE SIGNAL REACHES US AT ALL. `gh` is a subprocess we shell out to — this module never makes the HTTP call
 * itself — so the only way to see its real response headers is `GH_DEBUG=api`, which makes `gh` print a full
 * request/response trace to STDERR (empirically confirmed, 2026-09: a successful call's STDOUT is byte-for-byte
 * untouched, so this is invisible to the common case; only a FAILURE's `stderr` gains the extra trace text, and
 * the Authorization header is redacted by `gh` itself before it ever reaches this trace). {@link
 * parseGhDebugResponseHeaders} parses that trace's response-header block back into a plain header map.
 *
 * THIS IS WHY HEADER CALIBRATION IS OPT-IN PER CALL (`opts.throttle.calibrateHeaders`), NEVER THE DEFAULT.
 * `runGhSync`'s existing contract — proven for real against the live `gh` binary in
 * `gh-throttle.fidelity.test.mjs` — is that a THROWN error's `.stderr` is byte-identical to a raw `execFileSync`
 * throw. Turning `GH_DEBUG` on unconditionally would break that promise for every one of this wrapper's current
 * adopters (`review-label-provider.mjs`, `ci-queue-watch.mjs`, `runner.mjs`), none of which asked for it. Only
 * the ONE call site this pass wires in — `forge-land-provider.mjs#createGhLandProvider`'s `create()`, i.e. the
 * exact `gh pr create` that failed twice today — opts in. Every other call through this module keeps its
 * existing GUESSED backoff ({@link retryBackoffMs}) exactly as before: {@link calibratedBackoffMs} falls back to
 * it whenever no real header was available, which is automatically true whenever `calibrateHeaders` is off (no
 * `GH_DEBUG` trace exists to parse), so the fallback path is not a separate case to keep in sync — it IS the
 * pre-existing behavior, reached the same way it always was.
 *
 * TELEMETRY (the recorded vision's own "must include telemetry" requirement) — every classified rate-limit hit
 * records `gh.throttle.rate_limited` (+ `gh.throttle.backoff_ms` on a retry, `gh.throttle.exhausted` on a final
 * give-up) via `operations/telemetry-store.mjs`'s existing recorder, tagged with WHICH signal source calibrated
 * the wait — so a later capacity read can tell "we backed off using GitHub's own told wait" from "we were still
 * guessing," across every adopter of this module, not just the one call site with headers turned on.
 *
 * #4309 — SPEND ACCOUNTING. The CLI passthrough ({@link runGhCliPassthrough}, the path every agent session's `gh`
 * takes via the gh App shim) now turns `GH_DEBUG=api` on by default, reads each response's free `X-Ratelimit-*`
 * headers into the `calls.jsonl` line's `rl` field, and strips its own trace back out ({@link stripGhDebug})
 * before relaying stderr — a caller that set its own `GH_DEBUG` is never stripped. Kill switch:
 * `WE_GH_THROTTLE_COST_HEADERS=0`. Both entry points log `id` (auth identity), `inv` (invocation id) and
 * `resource`. `gh-spend.mjs` rolls it up.
 *
 * #4375 — {@link runGhSync} (the daemons' import path) captures too, on EVERY call, success or failure: its real
 * exec is {@link spawnWithGhDebugCapture} + {@link settleLikeExecFileSync}, a `spawnSync` emulation of
 * `execFileSync` (which, on success, gives the caller no stderr to read headers from), so the return value, the
 * thrown error's fields and message, and the stderr relayed to this process all read as an uncaptured call's
 * would. Same kill switch; skipped for a caller-set `GH_DEBUG` or a non-piped stderr. `calibrateHeaders` above is
 * unchanged: it still leaves its trace in the thrown stderr, and is simply never stripped.
 * ================================================================================================
 */

import { execFileSync, spawnSync } from 'node:child_process';
import { AsyncLocalStorage } from 'node:async_hooks';
import { appendFileSync, mkdirSync, readFileSync, writeFileSync, renameSync, unlinkSync, existsSync, openSync, readSync, closeSync, statSync, accessSync, constants } from 'node:fs';
import { homedir, constants as osConstants } from 'node:os';
import { join, resolve, basename, delimiter } from 'node:path';
import { URL as NodeURL, fileURLToPath, pathToFileURL } from 'node:url';
import { randomUUID, createHash } from 'node:crypto';

import { tryAcquireSlot, releaseOwnedSlot, admissionStatus, ADMISSION_LEASE_MINUTES } from '../readiness/heavy-admission.mjs';
import { reserve, releaseLockDir } from '../readiness/file-locks.mjs';
import { defaultPoolRoot } from './lane-pool-paths.mjs';
import { sleepSyncMs } from '../readiness/drain-lock.mjs';
import { classifyPrOpenFailure } from '../conveyor/infra-blocked.mjs';
import { writeAllSync } from './write-all-sync.mjs';
import { retryAfterMs } from '../readiness/model-proposer.mjs';
import { createTelemetryRecorder } from '../operations/telemetry-store.mjs';
import { isGhDeferred } from './gh-deferred.mjs';
import { readGithubAuthPolicy, personalAllowed } from './github-auth-policy.mjs';
export { isGhDeferred, isGhThrottled } from './gh-deferred.mjs';
import { markPrSnapshotDirty, repoFromGhArgs } from './pr-snapshot-store.mjs';
import { cascadePolicy } from './policy-cascade.mjs';
import { readOperatorOverrides } from './operator-override-reader.mjs';
import { readRebuildStateFile } from './daemon-last-good.mjs';
import { resolveFinishedCiCacheSettings, finishedCiAuthScope, classifyFinishedCiRead, finishedCiCacheable, finishedCiStorable, finishedCiProofArgs, recordFinishedCiProof, finishedCiCacheGeneration, lookupFinishedCi, storeFinishedCi, invalidateForWrite } from './finished-ci-cache.mjs';

// ── TUNING (env-overridable, mirroring heavy-admission.mjs's own resolve*() convention) ────────────────────

/** Concurrency cap for `gh` calls routed through this wrapper — conservative against GitHub's 100-concurrent
 *  secondary ceiling, leaving headroom for callers not yet migrated. Overridden by the tool's ghThrottle.cap,
 *  then `WE_GH_THROTTLE_CAP` (integer 1..50). */
export const DEFAULT_GH_CONCURRENCY_CAP = 6;

/** How often a blocked caller re-polls for a free slot (`gh` calls are far shorter than a heavy command, so
 *  this polls faster than heavy-admission.mjs's 2000ms default). */
export const DEFAULT_ACQUIRE_POLL_MS = 250;

/** Priority CONCURRENCY-slot wait; background reads use GH_SLOT_WAIT_STANDARD.backgroundWaitMs.
 *  A timeout returns retryable throttling by default (card 308), with an explicit `ungated` opt-out.
 *  Overridable via `WE_GH_THROTTLE_ACQUIRE_TIMEOUT_MS`; also bounds the separate budget gates. */
export const DEFAULT_ACQUIRE_TIMEOUT_MS = 2 * 60_000;

/** Backoff base for a RATE-LIMIT retry (distinct from the acquire-poll interval above — this is the wait AFTER
 *  `gh` itself reports a secondary-limit-shaped failure). Overridable via `WE_GH_THROTTLE_RETRY_BASE_MS`. */
export const DEFAULT_RETRY_BASE_MS = 2_000;
/** Backoff multiplier per retry attempt (doubling, mirroring `infra-blocked.mjs#DEFAULT_FACTOR`). */
export const DEFAULT_RETRY_FACTOR = 2;
/** Backoff ceiling — no single retry wait exceeds this however many attempts have failed. Overridable via
 *  `WE_GH_THROTTLE_RETRY_CAP_MS`. */
export const DEFAULT_RETRY_CAP_MS = 60_000;
/** Total attempts (including the first) before a rate-limit-shaped failure is given up on and re-thrown
 *  unchanged. Overridable via `WE_GH_THROTTLE_RETRY_MAX_ATTEMPTS`. */
export const DEFAULT_RETRY_MAX_ATTEMPTS = 5;

/** {@link runGhCliPassthrough}'s own internal captured-output cap — mirrors `gh-app-shim.mjs`'s own
 *  `SHIM_CAPTURE_MAX_BUFFER` (#4064): Node's `spawnSync` default `maxBuffer` is 1MB, which would silently
 *  ENOBUFS/truncate a real `gh pr view`/`gh api` payload over that size. This module's CLI is now a hop INSIDE
 *  the gh App shim's own call chain (`gh-app-shim.mjs#renderGhShimScript`, #4064) rather than only a standalone
 *  direct invocation, so it must never be the layer that reintroduces the exact truncation bug the shim itself
 *  was fixed for (#x8mpubm follow-up, review-2578/2601). Overridable per-call via `throttle.maxBuffer`. */
export const DEFAULT_GH_CLI_MAX_BUFFER = 1024 * 1024 * 1024;

/** The points-budget window — fixed, not sliding (mirrors GitHub's own "per minute" framing). Not currently
 *  overridable: unlike the tuning above, changing the window size changes what the budget NUMBER means, so a
 *  caller that wants a different window should also reconsider the budget rather than flip one env var. */
export const GH_POINTS_WINDOW_MS = 60_000;

/**
 * Per-minute GitHub REST "points" budget for `gh` calls routed through this wrapper — distinct from
 * `DEFAULT_GH_CONCURRENCY_CAP` above: that bounds how many calls run AT ONCE, this bounds how many POINTS are
 * spent over a rolling 60s window (see the module header's #3670 section). Overridable via
 * `WE_GH_THROTTLE_POINTS_BUDGET_PER_MIN`, then the operator capacity leaf
 * `gh.throttle.pointsBudgetPerMin` (integer 1..600), else 300. Env keeps its >=1
 * validation and fractional flooring; values above 600 warn and use 300.
 * Operator reads are lock-free; invalid/unreadable overrides use 300.
 * Provenance and warnings go to `points-budget-settings.jsonl` under the throttle lock root,
 * keeping stdout/stderr transparent for the shim and callers that parse GitHub errors.
 *
 * DERIVED 2026-09-22, from three inputs, not invented:
 *   1. GitHub's documented secondary ceiling — 900 REST points/minute, ACCOUNT-WIDE (this module header's own
 *      opening paragraph; also #3670's own text).
 *   2. This item's own measured call costs (#3670: a single-PR view is 1 point, a 100-PR open list is 4) and
 *      #3699's own load estimate from those costs: today's WE watchers (`pr-watch`/`wait-green`/the conveyor's
 *      review-reconcile pass) cost roughly 24-56 points/minute STEADY STATE at their current poll intervals.
 *   3. This wrapper's lock root is HOST-SHARED (the concurrency cap already proves this — see the module
 *      header), so ONE default here is spent by every lane/process on the box combined, not per-process; but
 *      it is NOT account-wide across every host, and NOT every `gh`-calling site is migrated onto this wrapper
 *      yet (#3670's own remaining ~78-of-84, filed as this item's slice-2 follow-on) — calls outside the
 *      wrapper spend from the SAME 900-point ceiling without this budget ever seeing them.
 *
 * 300 (one third of the documented 900-point ceiling) sits 5-12x above today's measured steady-state load
 * (headroom for the `merge-ai-prs.mjs` volume #3670 adds and for legitimate bursts), while leaving roughly 600
 * points/minute of the real ceiling for callers not yet migrated onto this wrapper — the same "conservative,
 * not near-full-utilization, leave headroom for the unmigrated sites" principle `DEFAULT_GH_CONCURRENCY_CAP`
 * already states for itself (6 of GitHub's 100-concurrent ceiling). Revisit once slice-2's migration and/or
 * #3699's state-feed adoption change how much of this account's quota this wrapper actually owns.
 */
export const DEFAULT_GH_POINTS_BUDGET_PER_MIN = 300;

let pointsBudgetSourceLogged = false;
export function resolveGhPointsBudgetPerMin(env = process.env, { overrideFile, lockRoot } = {}) {
  const log = entry => {
    try {
      const root = lockRoot || ghThrottleLockRoot(undefined, env);
      mkdirSync(root, { recursive: true });
      recordGhCallLogEntry(join(root, 'points-budget-settings.jsonl'), { op: 'points-budget', ...entry });
    } catch { /* diagnostics never change a call or its output */ }
  };
  const warn = message => log({ outcome: 'settings_warning', message });
  const n = Number(env.WE_GH_THROTTLE_POINTS_BUDGET_PER_MIN);
  let budget = DEFAULT_GH_POINTS_BUDGET_PER_MIN;
  let source = 'default';
  if (Number.isFinite(n) && n > 600) {
    warn('gh-throttle: env pointsBudgetPerMin exceeds 600; using 300');
  } else if (Number.isFinite(n) && n >= 1) {
    budget = Math.floor(n);
    source = 'env';
  } else {
    const overrides = readOperatorOverrides({ file: overrideFile, log: warn });
    const value = overrides.values['gh.throttle.pointsBudgetPerMin'];
    if (overrides.readable && value !== undefined) {
      budget = value;
      source = 'override';
    }
  }
  if (!pointsBudgetSourceLogged) {
    pointsBudgetSourceLogged = true;
    log({ outcome: 'settings', pointsBudgetPerMin: budget, source });
  }
  return budget;
}

/**
 * Per-minute WRITE-ONLY budget — a THIRD, independent gate ({@link classifyGhWrite} decides membership), never
 * consulted for a read. #gh-write-burst (live 2026-09-27 03:5x-04:00Z landing freeze): the points budget above
 * alone did NOT stop that storm — every call in this module defaults to costing 1 point regardless of whether
 * it reads or writes, so a run of cheap mutations (a label flip, a posted comment) stays well inside a
 * 300-points-per-minute budget while still hammering GitHub's secondary limit, which is explicitly an ABUSE/
 * burst detector keyed on repeated MUTATIONS, not on generic REST-point spend (this module's own header, THREE
 * signals section). Reads and writes are not the same risk, so they get separate ceilings.
 *
 * DERIVED from that same incident, not invented: `calls.jsonl`'s own burst breakdown was `pr edit` x~80 + `pr
 * comment` x~75 in the ten minutes before the freeze (the third op in that burst, `api --method` x152, turned
 * out on inspection to be `--method GET` reads from `parked-pr-conflict-watch.mjs#computeConflictDisposition`,
 * NOT mutations — the exact ambiguity {@link classifyGhWrite} exists to resolve for every future read of this
 * log, not just this one). That is a real, sustained mutation rate of roughly 15/min for ten straight minutes —
 * `DEFAULT_GH_WRITE_BUDGET_PER_MIN` sits at roughly half that storm rate, well above any single legitimate
 * multi-PR write burst this repo's own passes produce today (a merge-orphan-sweep landing a handful of PRs back
 * to back, a label sweep touching a dozen PRs in one tick), while making a repeat of THIS incident's shape queue
 * instead of hammering GitHub. Overridable via `WE_GH_THROTTLE_WRITE_BUDGET_PER_MIN`.
 */
export const DEFAULT_GH_WRITE_BUDGET_PER_MIN = 40;

export function resolveGhWriteBudgetPerMin(env = process.env) {
  const n = Number(env.WE_GH_THROTTLE_WRITE_BUDGET_PER_MIN);
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : DEFAULT_GH_WRITE_BUDGET_PER_MIN;
}

/**
 * Classify a `gh` invocation's argv as a MUTATION ("write") or not, for the write-budget gate above — completely
 * independent of {@link isRateLimitShaped}/the concurrency cap. PURE: argv in, boolean out. Reuses `gh`'s own
 * documented method-inference rule for `gh api` (an explicit `--method` wins; absent that, `gh` itself switches
 * to `POST` the instant any `-f`/`-F`/`--field`/`--raw-field`/`--input` flag is present — the exact rule
 * `we:scripts/lib/review-label-provider.mjs`'s own header already names for `readPrFiles`'s `--method GET`) —
 * never re-guessed here. Every current `gh api --method ...` call site in this repo passes `GET` (confirmed by
 * grep, 2026-09-27; see {@link DEFAULT_GH_WRITE_BUDGET_PER_MIN}'s own doc comment) — this classifier is what
 * keeps that true going forward instead of being an unwritten convention nobody checks.
 * @param {string[]} args
 * @returns {boolean}
 */
export function classifyGhWrite(args) {
  const a = Array.isArray(args) ? args : [];
  // Command words by gh's own parse, so a leading `-R o/r` cannot hide a mutation from the write budget.
  const words = ghCommandWords(a);
  const [cmd, sub] = words.map((w) => w.word);
  if (cmd === 'pr') return ['edit', 'comment', 'close', 'merge', 'reopen', 'ready', 'create', 'review'].includes(sub);
  if (cmd === 'issue') return ['edit', 'comment', 'close', 'reopen', 'create'].includes(sub);
  if (cmd === 'label') return ['create', 'delete', 'edit'].includes(sub);
  if (cmd === 'run') return ['cancel', 'rerun'].includes(sub);
  if (cmd === 'api') {
    // One pflag parse of everything but the `api` word (see parseGhApiArgs): every method/payload spelling, and
    // a flag value that looks like a flag (`-H -XPOST`) stays a value. pflag keeps the LAST method.
    const p = parseGhApiArgs(a.filter((_, i) => i !== words[0].at));
    const method = p.methods.length ? p.methods[p.methods.length - 1] || null : null;
    if (method) return method !== 'GET' && method !== 'HEAD';
    if (!p.payload) return false;
    // `gh api graphql -f query=…` is POST only because of the flag. Read exemption is an ALLOWLIST: the endpoint
    // is `graphql`, there is no `--input`, and EVERY `query` field (any spelling; gh sends the last) is inline
    // text with no mutation. A `query=@file` value or `--input` hides the text, so it stays a write.
    const queries = p.fields.filter((f) => f.startsWith('query=')).map((f) => f.slice(6));
    // Leading global flag values are not endpoints; retain the full parse above for method/payload flags.
    const endpoint = parseGhApiArgs(a.slice(words[0].at + 1)).positionals[0];
    if (endpoint === 'graphql' && !p.input && queries.length && queries.every((q) => !q.startsWith('@') && !/\bmutation\b/i.test(q))) return false;
    return true;
  }
  return false;
}

// ── the short-term gh READ/App-WRITE identity split (we:backlog/xhcgdce) ───────────────────────────────────
//
// The whole fleet's `gh` calls authenticate as ONE GitHub App installation, sharing its 5,000-point/hour
// GraphQL budget — exhausted fleet-wide 3+ times in one day. The operator's own `gh` CLI login is a SEPARATE
// GitHub identity with its own separate 5,000/hour allowance. {@link classifyGhRead} below is a CONSERVATIVE
// allowlist (unknown/ambiguous always resolves to `false` — a write, staying on the App) used by
// both execution paths to route a classified read onto that personal identity instead, while every
// write stays on the App exactly as before. See the card for the full design/MVP-cut/sunset.

/**
 * Global `gh` flags that can appear BEFORE the subcommand and would otherwise shift `args[0]`/`args[1]` out
 * of position for a positional classifier (`gh -R owner/repo pr list`, `gh --hostname ghe.example.com pr
 * view`). Stripped defensively; an UNRECOGNIZED leading flag stops the strip rather than guessing past it —
 * the caller then sees the ORIGINAL `args[0]` (not a subcommand), which {@link classifyGhRead} already treats
 * as "unknown" (never a read — the safety direction only ever runs one way).
 * @param {string[]} args
 * @returns {string[]}
 */
const GH_GLOBAL_FLAGS_WITH_VALUE = new Set(['-R', '--repo', '--hostname']);
export function stripLeadingGhGlobalFlags(args) {
  const out = Array.isArray(args) ? args.slice() : [];
  while (out.length && String(out[0]).startsWith('-')) {
    const flag = String(out[0]);
    if (GH_GLOBAL_FLAGS_WITH_VALUE.has(flag)) { out.shift(); out.shift(); continue; }
    if (/^(?:-R|--repo|--hostname)=/.test(flag)) { out.shift(); continue; }
    break; // an unrecognized leading flag — stop rather than guess past it (see doc comment above)
  }
  return out;
}

/**
 * Scan a `gh api` argv the way pflag parses it, so no spelling of a method or payload flag slips past a read
 * allowlist (PR #2885 review: `--input=FILE`, attached `-fkey=v`/`-Fkey=v`, a clustered `-iXPOST`, and a
 * repeated `--method` — pflag keeps the LAST one — were all missed by exact-token matching). Handles:
 *   - long flags, bare or `=`-joined: `--method`, `--input`, `--field`, `--raw-field`;
 *   - short flags alone, attached (`-XPOST`, `-ftitle=x`) or clustered behind a bool (`-iXPOST`, `-if k=v`);
 *   - a `--` never stops the scan (pflag can read it as a long flag's value — see below).
 * `methods` lists EVERY method given, in order; `payload` is true for any payload flag; `unknown` is true for a
 * short letter this scanner does not recognize (the caller treats that as unsafe, never as a read).
 * @param {string[]} args
 * @returns {{methods: string[], payload: boolean, unknown: boolean}}
 */
export function scanGhApiFlags(args) {
  const { methods, payload, unknown } = parseGhApiArgs(args);
  return { methods, payload, unknown };
}

/**
 * `gh api`'s effective HTTP method (pflag: the LAST one given wins), however it was spelled — see
 * {@link scanGhApiFlags}. `null` when no method flag is present at all (gh's own default is GET).
 * @param {string[]} args
 * @returns {string|null}
 */
export function extractGhApiMethod(args) {
  const { methods } = scanGhApiFlags(args);
  return methods.length ? methods[methods.length - 1] || null : null;
}

/**
 * Is a `gh api` payload flag (`-f`/`-F`/`--field`/`--raw-field`/`--input`, any spelling — see {@link
 * scanGhApiFlags}) present? These are `gh`'s own trigger for inferring a mutating POST (see {@link
 * classifyGhWrite}) UNLESS an explicit `--method GET`/`HEAD` is also present, in which case `gh` itself treats
 * `-f`/`-F` as URL query parameters, not a body — a real, common shape (`we:scripts/lib/review-label-provider.mjs`'s
 * own `readPrFiles` uses `--method GET … -F per_page=…`). {@link classifyGhRead}'s own allowlist is DELIBERATELY
 * more conservative than that distinction — see its doc comment — so this helper's result is used
 * unconditionally there, not only when the method is unknown.
 * @param {string[]} args
 * @returns {boolean}
 */
export function hasGhApiPayloadFlag(args) {
  return scanGhApiFlags(args).payload;
}

/**
 * A CONSERVATIVE read allowlist for routing a `gh` call onto the operator's PERSONAL GitHub identity instead
 * of the shared App installation (we:backlog/xhcgdce). UNKNOWN OR AMBIGUOUS ALWAYS RESOLVES TO `false`
 * (write/App) — a bug in this list can only strand a read on the shared budget, never route a mutation to
 * the wrong identity.
 *
 * DELIBERATELY NARROWER than {@link classifyGhWrite}'s own inverse would be: `gh api --method GET … -F
 * per_page=100` (used by `readPrFiles`) IS a real, safe read (`gh` treats `-f`/`-F` as query params under an
 * explicit GET), but this allowlist still says `false` for it, because the card names the boundary literally
 * as "`api` GET without `--method`/`-X`/`-f`/`-F`" — expanding it to parse GET-vs-payload intent is exactly
 * the kind of judgment call a conservative allowlist is written to avoid at MVP. Likewise `gh api graphql -f
 * query='...'` (a GraphQL QUERY, not a mutation) also resolves `false` here — distinguishing a query from a
 * mutation needs parsing the query text itself, which this MVP does not attempt. Both are documented,
 * deliberate false negatives (stay on the App), named in the card's "Explicit MVP cut", never a false
 * positive.
 * @param {string[]} argvRaw
 * @returns {boolean}
 */
export function classifyGhRead(argvRaw) {
  const args = stripLeadingGhGlobalFlags(Array.isArray(argvRaw) ? argvRaw.map(String) : []);
  const cmd = args[0];
  const sub = args[1];
  if (cmd === 'pr') return ['list', 'view', 'checks'].includes(sub);
  if (cmd === 'run') return ['list', 'view'].includes(sub);
  if (cmd === 'search') return true;
  if (cmd === 'api') {
    // EVERY method given must be GET/HEAD (not just the one pflag keeps), no payload, no unrecognized flag.
    const { methods, payload, unknown } = scanGhApiFlags(args);
    if (unknown || payload) return false;
    // `every` is true for an EMPTY list ON PURPOSE: no method + no payload is gh's own GET, and requiring an
    // explicit `--method GET` would push every plain `gh api repos/o/n` read onto the App budget.
    return methods.every((m) => m === 'GET' || m === 'HEAD');
  }
  return false;
}

/** Memo-only GraphQL query allowlist; never changes identity routing or budget/write gates. */
export function isGhGraphqlReadQuery(args) {
  if (!Array.isArray(args) || args[0] !== 'api' || args[1] !== 'graphql') return false;
  let query = null;
  const fields = new Set(['-f', '-F', '--field', '--raw-field']);
  const values = new Set(['--jq', '-q', '--cache', '-H', '--header']);
  const switches = new Set(['--paginate', '-i', '--include']);
  for (let i = 2; i < args.length; i++) {
    if (typeof args[i] !== 'string') return false;
    const equals = args[i].indexOf('=');
    const flag = equals < 0 ? args[i] : args[i].slice(0, equals);
    if (switches.has(flag)) {
      if (equals >= 0) return false;
      continue;
    }
    if (!fields.has(flag) && !values.has(flag)) return false;
    const value = equals < 0 ? args[++i] : args[i].slice(equals + 1);
    if (typeof value !== 'string' || !value || value.startsWith('-')) return false;
    if (fields.has(flag)) {
      const separator = value.indexOf('=');
      if (separator <= 0) return false;
      if (value.slice(0, separator) === 'query') {
        if (query !== null) return false;
        query = value.slice(separator + 1);
      }
    }
  }
  if (query === null) return false;
  // Remove comments and strings together so '#' and braces inside strings cannot hide an operation.
  const text = query.replace(/"""(?:\\[\s\S]|(?!""")[\s\S])*"""|"(?:\\[\s\S]|[^"\\])*"|#[^\r\n]*/g, ' ').trim();
  if (!/^(?:query\b|\{)/.test(text)) return false;
  // Only document-level operation keywords count: names/fields can legally be 'mutation'.
  const stack = [];
  let operationStart = true;
  for (const token of text.match(/[A-Za-z_][A-Za-z_0-9]*|[{}()[\]]/g) || []) {
    if (!stack.length && operationStart) {
      if (token === 'mutation' || token === 'subscription') return false;
      operationStart = false;
    }
    if (['{', '(', '['].includes(token)) stack.push(token);
    else if (['}', ')', ']'].includes(token)) {
      if (stack.pop() !== { '}': '{', ')': '(', ']': '[' }[token]) return false;
      if (!stack.length && token === '}') operationStart = true;
    }
  }
  return stack.length === 0;
}

/**
 * Is this `gh` call answered from local state alone (no GitHub request)? `gh auth token` reads the stored login
 * from the local keyring/hosts file. Such a call spends no budget, so the shared budget-block gate must never
 * fail it: live 2026-10-07 17:09Z a primary-budget block on the `default` identity made `gh auth token` throw
 * instantly, so missing-run recovery failed "during credential" for PR #4244 and the PR stayed without checks.
 * Deliberately NOT `auth status` (it calls the API). PURE.
 * @param {string[]} argvRaw
 * @returns {boolean}
 */
export function isGhLocalOnly(argvRaw) {
  const args = stripLeadingGhGlobalFlags(Array.isArray(argvRaw) ? argvRaw.map(String) : []);
  return (args[0] === 'auth' && args[1] === 'token') || args[0] === 'version' || args[0] === '--version';
}

/**
 * Best-effort caller attribution for a `gh` call, recorded on every `calls.jsonl` line (see {@link
 * recordGhCallLogEntry}) so the NEXT burst is traceable in one grep instead of the forensic, multi-log,
 * multi-transcript correlation the 2026-09-27 incident needed. Precedence, most to least specific:
 *   1. `throttle.caller` — an explicit override a call site passes (tests, a future precise adopter).
 *   2. `GH_CALLER` env — set by `we:skills-src/conveyor/pass-daemon.mjs` to the exact manifest pass name
 *      (e.g. "parked-pr-conflict-watch-we") before spawning each daemon+pass's child process; also settable by
 *      hand for an ad hoc invocation.
 *   3. `process.argv[1]`'s basename — free attribution for EVERY caller that runs as its OWN node process
 *      (every mechanical pass spawned by pass-daemon.mjs, and the standalone CLI's own direct invocations):
 *      `process.argv[1]` in that process IS the pass's own script path, no env needed. Only uninformative for
 *      one population — the standalone CLI passthrough used by the gh App shim (#4064), where argv[1] is always
 *      this module itself — which is exactly why (2) exists.
 *   4. `'unknown'` — never blank; a caller field that could be absent is one nobody greps reliably.
 * @param {{caller?:string}} throttle
 * @param {NodeJS.ProcessEnv} env
 * @returns {string}
 */
export function deriveGhCaller(throttle, env) {
  if (throttle && throttle.caller) return String(throttle.caller);
  if (env && env.GH_CALLER) return String(env.GH_CALLER);
  const argv1 = process.argv[1];
  if (argv1) {
    const b = basename(argv1);
    if (b && b !== 'gh-throttle.mjs') return b;
  }
  return 'unknown';
}

/** Operator ruling 2026-09-30: reserve GraphQL headroom for reviews and landing. */
export const GH_PRIORITY_THRESHOLDS = Object.freeze({ background: 0.25, normal: 0.10, critical: 0 });
function normalizeGhCaller(caller) {
  return basename(String(caller).replace(/^we:/, '')).replace(/\.mjs(?=:|$)/, '');
}
export function ghCallerPriority(caller, args = []) {
  const name = normalizeGhCaller(caller);
  if (/^(review-daemon|review-set-label|review-pr|merge-ai-prs)(:|$)/.test(name)) return 'critical';
  if (/^pr-land(:|$)/.test(name) && (name.includes(':land') || ghCommandPath(args).join(' ') === 'pr merge')) return 'critical';
  if (/^ci-heal(?:-run|-pr-dispatch)?(:|$)/.test(name) && (name.includes(':push') || classifyGhWrite(args))) return 'critical';
  if (/^(dispatch-plan|parked-pr-conflict-watch|parked-pr-progress-watch|active-progress-watch|progress-board|lane-whois|reconcile-pass|reconcile-fix-dispatch|reconcile-snapshot)(:|$)/.test(name)) return 'background';
  return 'normal';
}

/**
 * Card 308: background reads wait briefly; priority calls keep the long slot wait.
 * Slot timeouts default to retryable `throttled`; `ungated` explicitly restores fail-open.
 * Points/write budget timeouts and acquire exceptions retain their existing policies.
 */
export const GH_SLOT_WAIT_STANDARD = Object.freeze({
  backgroundWaitMs: 8000,
  onSlotTimeout: 'throttled',
  priorityCallers: Object.freeze(['^(ci-red-recovery|main-ci-red|red-main|main-red|enqueue)']),
  backgroundCallers: Object.freeze(['^(lane-pool-health-watch|parked-pr-|load-flake-reverify|advisory-label-sweep|merge-orphan-sweep|health-watch|build-dispatch-daemon|already-done-refresh|lease-reaper|rebuild-smoke|reconcile-fix-dispatch-daemon)']),
  // Per-caller BACKGROUND slot wait: caller regex -> wait ms (0..120000). The standard sets none, so every background
  // caller waits backgroundWaitMs; a layer (e.g. the tool file scripts/settings/gh-throttle.json) may lengthen one
  // caller's wait without promoting it to the priority class. Invalid values are ignored (standard applies).
  callerWaitMs: Object.freeze({}),
});

/** Upper bound for any slot wait set through the cascade (equals the priority DEFAULT_ACQUIRE_TIMEOUT_MS). */
export const GH_SLOT_WAIT_MAX_MS = 120000;
const validSlotWaitMs = n => Number.isInteger(n) && n >= 0 && n <= GH_SLOT_WAIT_MAX_MS;

// The TOOL layer contributes ONLY `callerWaitMs`, read fresh from scripts/settings/gh-throttle.json on each resolve
// (one small file, like the platform file the cascade already reads per call). Every other ghThrottleSlotWait leaf
// (class lists, onSlotTimeout, backgroundWaitMs) stays standard/platform/env exactly as on main.
// Resolved from this module's own location, NOT imported from settings-files.mjs: gh-throttle is imported by nearly
// every script, and a test that stubs settings-files.mjs with a partial factory would otherwise throw on a missing export.
// NodeURL, not the global URL: happy-dom (the unit-test environment) replaces the global, and fileURLToPath rejects its instances.
export const GH_SLOT_WAIT_TOOL_FILE = fileURLToPath(new NodeURL('../settings/gh-throttle.json', import.meta.url));
function slotWaitToolBlock(path = GH_SLOT_WAIT_TOOL_FILE) {
  try {
    const block = JSON.parse(readFileSync(path, 'utf8'))?.ghThrottleSlotWait;
    return pickToolCallerWait(block);
  } catch { return undefined; }
}
const pickToolCallerWait = block => (block && typeof block === 'object' && !Array.isArray(block) && block.callerWaitMs !== undefined
  ? { callerWaitMs: block.callerWaitMs } : undefined);
const allStandardSources = () => Object.fromEntries(Object.keys(GH_SLOT_WAIT_STANDARD).map(k => [k, 'standard']));

export function resolveGhSlotWait(env = process.env, { tool } = {}) {
  // A null / non-object input names no configuration at all: the pure standard, no file layers.
  if (!env || typeof env !== 'object') return { ...GH_SLOT_WAIT_STANDARD, source: allStandardSources() };
  try {
    const raw = env?.WE_GH_THROTTLE_BACKGROUND_WAIT_MS;
    const r = cascadePolicy('ghThrottleSlotWait', tool !== undefined ? pickToolCallerWait(tool) : slotWaitToolBlock(), {
      env, standard: GH_SLOT_WAIT_STANDARD,
      envValues: {
        backgroundWaitMs: raw != null && String(raw).trim() !== '' ? Number(raw) : undefined,
        onSlotTimeout: env?.WE_GH_THROTTLE_ON_SLOT_TIMEOUT,
      },
      valid: {
        backgroundWaitMs: validSlotWaitMs,
        callerWaitMs: validSlotWaitMs,
        onSlotTimeout: v => v === 'throttled' || v === 'ungated',
        backgroundCallers: v => Array.isArray(v) && v.every(x => typeof x === 'string'),
        priorityCallers: v => Array.isArray(v) && v.every(x => typeof x === 'string'),
      },
    });
    return { ...GH_SLOT_WAIT_STANDARD, ...(r.value || {}), source: r.sources || {} };
  } catch {
    return { ...GH_SLOT_WAIT_STANDARD, source: allStandardSources() };
  }
}

/**
 * PURE: the slot wait (ms) for one call, with the layer it came from. Priority calls keep `acquireTimeoutMs`; a
 * background call takes an env `WE_GH_THROTTLE_BACKGROUND_WAIT_MS` when set, else the first matching `callerWaitMs` entry (valid leaves only — the cascade already dropped
 * invalid ones; a non-object block or a malformed regex is skipped), else `backgroundWaitMs`.
 * @returns {{waitMs:number, source:string, key:string}}
 */
export function ghSlotWaitMs({ caller, waitClass, settings = GH_SLOT_WAIT_STANDARD, acquireTimeoutMs = DEFAULT_ACQUIRE_TIMEOUT_MS }) {
  if (waitClass !== 'background') return { waitMs: acquireTimeoutMs, source: 'acquireTimeoutMs', key: 'acquireTimeoutMs' };
  const name = normalizeGhCaller(caller);
  const map = settings?.callerWaitMs;
  // The env override (highest layer) of backgroundWaitMs wins over every lower-layer per-caller wait.
  const envWins = settings?.source?.backgroundWaitMs === 'env';
  if (!envWins && map && typeof map === 'object' && !Array.isArray(map)) {
    for (const [pattern, ms] of Object.entries(map)) {
      if (!validSlotWaitMs(ms)) continue;
      let hit = false;
      try { hit = new RegExp(pattern).test(name); } catch { hit = false; }
      if (hit) return { waitMs: ms, source: settings.source?.[`callerWaitMs.${pattern}`] ?? 'standard', key: `callerWaitMs.${pattern}` };
    }
  }
  const ms = validSlotWaitMs(settings?.backgroundWaitMs) ? settings.backgroundWaitMs : GH_SLOT_WAIT_STANDARD.backgroundWaitMs;
  return { waitMs: ms, source: settings?.source?.backgroundWaitMs ?? 'standard', key: 'backgroundWaitMs' };
}

/** The one caller allowed the reserved slot: the drain's shared-freeze read. */
export const GH_RESERVED_SLOT_CALLER = 'red-main-freeze-read';
const RESERVED_WAIT_DEFAULT_MS = 20000;
const reservedThrottledMessage = () => 'gh-throttle: throttled — reserved read exhausted its call bound; retry next tick\n';
/** A reserved read that cannot be admitted is THROTTLED (fail closed): never the ungated or exception fail-open paths. */
const RESERVED_CLOSED = Object.freeze({ ok: false, timedOut: true, waitedMs: 0 });
/**
 * PURE: may this call take the ONE reserved slot above the cap? Only the named freeze-read caller, only a plain
 * `gh api -i [-H hdr] repos/{o}/{r}/(git/ref/heads|git/commits|git/trees|contents)/...` GET (no method override, no body/field flags, no other endpoint), never a write.
 * Anything else (including an unparseable argv) stays in the ordinary queue.
 */
export function ghReservedSlotEligible({ throttle, caller, args, isWrite }) {
  if (throttle?.reservedSlot !== true || isWrite || normalizeGhCaller(caller) !== GH_RESERVED_SLOT_CALLER) return false;
  const a = Array.isArray(args) ? args.map(String) : [];
  if (a[0] !== 'api') return false;
  let paths = 0;
  for (let i = 1; i < a.length; i += 1) {
    if (a[i] === '-i') continue;
    if (a[i] === '-H') { i += 1; if (i >= a.length) return false; continue; }
    if (a[i].startsWith('-') || !/^repos\/[\w.-]+\/[\w.-]+\/(git\/ref\/heads\/|git\/commits\/|git\/trees\/|contents\/)/.test(a[i])) return false;
    paths += 1;
  }
  return paths === 1;
}
/** A reserved read never waits for the slot longer than its own call timeout (the freeze read's remaining deadline). */
function ghReservedWaitCapMs(opts) {
  const t = Number(opts?.timeout);
  return Number.isFinite(t) && t > 0 ? t : RESERVED_WAIT_DEFAULT_MS;
}

/** PURE slot-wait classification; malformed regex entries never interrupt a caller. */
export function ghSlotWaitClass({ caller, args = [], isWrite, settings = GH_SLOT_WAIT_STANDARD }) {
  if (isWrite || classifyGhWrite(args)) return 'priority';
  const priority = ghCallerPriority(caller, args);
  if (priority === 'critical') return 'priority';
  const name = normalizeGhCaller(caller);
  const matches = patterns => Array.isArray(patterns) && patterns.some(pattern => {
    if (typeof pattern !== 'string') return false;
    try { return new RegExp(pattern).test(name); } catch { return false; }
  });
  if (matches(settings.priorityCallers)) return 'priority';
  if (priority === 'background' || matches(settings.backgroundCallers)) return 'background';
  return 'priority';
}

function headroomPath(lockRoot, identity) {
  return join(lockRoot, `headroom-${String(identity).replace(/[^A-Za-z0-9_-]/g, '_')}-graphql.json`);
}

/** Persist the last captured GraphQL response, separately for each authentication bucket. */
export function recordGhHeadroom(lockRoot, identity, records) {
  for (const r of records || []) {
    if (r.res !== 'graphql' || !Number.isFinite(r.rem) || !Number.isFinite(r.limit) || r.limit <= 0 || !Number.isFinite(r.reset)) continue;
    try {
      mkdirSync(lockRoot, { recursive: true });
      const path = headroomPath(lockRoot, identity);
      const key = `headroom-${identity}`;
      const nowMs = Date.now();
      const locked = reserve(lockRoot, key, `${process.pid}:${randomUUID()}`, nowMs, new Date(nowMs).toISOString(), process.pid, 'unknown', 1);
      if (!locked.ok) continue;
      try {
        let previous;
        try { previous = JSON.parse(readFileSync(path, 'utf8')); } catch { /* first observation */ }
        if (previous?.reset > r.reset || previous?.reset === r.reset && previous.rem <= r.rem) continue;
        const tmp = `${path}.${randomUUID()}.tmp`;
        writeFileSync(tmp, JSON.stringify(r));
        renameSync(tmp, path);
      } finally { releaseLockDir(lockRoot, key); }
    } catch { /* best effort: missing evidence never invents exhaustion */ }
  }
}

/** A non-error admission result; never a successful empty query or mutation. */
export function ghPriorityAdmission({ lockRoot, identity, resource, caller, args, nowMs = Date.now(), deferrable = false }) {
  const priority = ghCallerPriority(caller, args);
  if (resource !== 'graphql' || priority === 'critical') return null;
  // Only READ-ONLY discovery lists (or a whole-pass boundary, empty args) may be skipped: a deferred mutation would
  // read as a completed write, and a deferred `pr view`-style read would hand a gate an object missing its fields.
  const a = Array.isArray(args) ? args : [];
  if (a.length && !((a[0] === 'pr' || a[0] === 'issue') && a[1] === 'list')) return null;
  // Deferral is OPT-IN per call (`throttle.deferrable`): an unaudited `pr list` caller (a guard reading "no PRs" as
  // safe, pr-land's existing-PR check) keeps its old run-or-throw behaviour instead of parsing a success-shaped
  // deferral object. A whole-pass boundary (empty args) is itself the opt-in.
  if (a.length && !deferrable) return null;
  let budget;
  try { budget = JSON.parse(readFileSync(headroomPath(lockRoot, identity), 'utf8')); } catch { return null; }
  if (!(budget.reset * 1000 > nowMs) || !(budget.limit > 0) || !Number.isFinite(budget.rem) || budget.rem < 0) return null;
  if (budget.rem / budget.limit >= GH_PRIORITY_THRESHOLDS[priority]) return null;
  return { outcome: 'deferred-low-budget', deferred: true, priority, remaining: budget.rem, limit: budget.limit, reset: budget.reset };
}

/** Optional pass boundary: skip a discovery pass before local decisions can use incomplete GitHub facts. */
export function deferGhPass(caller, { env = process.env, repo = process.cwd(), nowMs = Date.now(), warn } = {}) {
  const lockRoot = ghThrottleLockRoot(repo, env);
  return deferGhCall({ lockRoot, identity: ghAuthIdentity(env), resource: 'graphql', caller, args: [], nowMs, logPath: ghThrottleLogPath(lockRoot), op: 'discovery pass' }, warn);
}

function deferGhCall(context, warn = (message) => process.stderr.write(message)) {
  const result = ghPriorityAdmission(context);
  if (!result) return null;
  recordGhCallLogEntry(context.logPath, { ...result, op: context.op, caller: context.caller, resource: context.resource, id: context.identity, attempt: 0, points: 0 });
  const message = `gh-throttle: deferred-low-budget caller=${context.caller} priority=${result.priority} GraphQL=${result.remaining}/${result.limit}; skip this pass\n`;
  warn(message);
  return { ...result, message };
}

const SUBDIR = join('.admission', 'gh');
const POINTS_BUDGET_LOCK_KEY = 'points-budget';
const POINTS_BUDGET_LOCK_LEASE_MINUTES = 1; // short — the mutex is held only across one tiny JSON read/write
const POINTS_BUDGET_STATE_FILENAME = 'points-budget-state.json';
// Best-effort observational counter: UTC-hour buckets retain timestamps for an exact
// trailing-60-minute count across the hour boundary. Never delays a GitHub call.
const SECONDARY_HITS_FILENAME = 'gh-secondary-hits.json';
const HOUR_MS = 3600000;
const utcHour = ms => new Date(ms).toISOString().slice(0, 13);
function secondaryHitBuckets(lockRoot, nowMs) {
  try {
    const stored = JSON.parse(readFileSync(join(lockRoot, SECONDARY_HITS_FILENAME), 'utf8'));
    const buckets = {};
    for (const [hour, hits] of Object.entries(stored)) {
      if (!Array.isArray(hits)) continue;
      const recent = hits.filter(ms => Number.isFinite(ms) && ms > nowMs - 48 * HOUR_MS && ms <= nowMs && utcHour(ms) === hour);
      if (recent.length) buckets[hour] = recent;
    }
    return buckets;
  } catch { return {}; }
}
/** Lock-free, fail-open telemetry read; missing/unreadable evidence returns zero counts. */
export function readGhSecondaryHits({ lockRoot = ghThrottleLockRoot(), nowMs = Date.now() } = {}) {
  const buckets = secondaryHitBuckets(lockRoot, nowMs);
  return {
    currentHour: buckets[utcHour(nowMs)]?.length || 0,
    last60Min: Object.values(buckets).reduce((sum, hits) => sum + hits.filter(ms => ms > nowMs - HOUR_MS).length, 0),
  };
}
function recordGhSecondaryHit({ lockRoot, nowMs }) {
  let tmp;
  try {
    mkdirSync(lockRoot, { recursive: true });
    const key = 'gh-secondary-hits';
    const locked = reserve(lockRoot, key, `${process.pid}:${randomUUID()}`, nowMs, new Date(nowMs).toISOString(), process.pid, 'unknown', 1);
    if (!locked.ok) return; // fail-open: telemetry never waits for a busy writer
    try {
      const buckets = secondaryHitBuckets(lockRoot, nowMs);
      (buckets[utcHour(nowMs)] ??= []).push(nowMs);
      const path = join(lockRoot, SECONDARY_HITS_FILENAME);
      tmp = `${path}.${randomUUID()}.tmp`;
      writeFileSync(tmp, JSON.stringify(buckets));
      renameSync(tmp, path);
    } finally { releaseLockDir(lockRoot, key); }
  } catch { /* fail-open: counter failure must not change a call or its backoff */ }
  finally { if (tmp) { try { unlinkSync(tmp); } catch { /* published or unavailable */ } } }
}
const CALL_LOG_FILENAME = 'calls.jsonl';
const WRITE_BUDGET_LOCK_KEY = 'write-budget';
const WRITE_BUDGET_STATE_FILENAME = 'write-budget-state.json';

/** Resolve default → tool → env, retaining provenance. `tool` injects the ghThrottle block;
 *  `toolFile` injects its JSON file. Read fresh on every call; missing files contribute no override. */
export function resolveGhCapDetailed(env = process.env, { tool, toolFile = GH_SLOT_WAIT_TOOL_FILE } = {}) {
  let result = { cap: DEFAULT_GH_CONCURRENCY_CAP, source: 'default' };
  const warn = source => process.stderr.write(`gh-throttle: invalid ${source} ghThrottle.cap; expected an integer 1..50; falling back to lower layer\n`);
  if (tool === undefined) {
    try {
      tool = JSON.parse(readFileSync(toolFile, 'utf8'))?.ghThrottle;
    } catch (error) {
      if (error.code !== 'ENOENT') warn('tool');
    }
  }
  const apply = (raw, source) => {
    // Only env strings are coerced: JSON booleans/null/strings are not integer settings.
    const n = source === 'env' && typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : raw;
    if (Number.isInteger(n) && n >= 1 && n <= 50) result = { cap: n, source };
    else warn(source);
  };
  if (tool && Object.hasOwn(tool, 'cap')) apply(tool.cap, 'tool');
  if (env && Object.hasOwn(env, 'WE_GH_THROTTLE_CAP')) apply(env.WE_GH_THROTTLE_CAP, 'env');
  return result;
}

export function resolveGhCap(env = process.env, options = {}) {
  return resolveGhCapDetailed(env, options).cap;
}

export function resolveAcquireTimeoutMs(env = process.env) {
  const n = Number(env.WE_GH_THROTTLE_ACQUIRE_TIMEOUT_MS);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : DEFAULT_ACQUIRE_TIMEOUT_MS;
}

export function resolveRetryMaxAttempts(env = process.env) {
  const n = Number(env.WE_GH_THROTTLE_RETRY_MAX_ATTEMPTS);
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : DEFAULT_RETRY_MAX_ATTEMPTS;
}

function resolveRetryTuning(env = process.env) {
  const baseMs = Number(env.WE_GH_THROTTLE_RETRY_BASE_MS);
  const capMs = Number(env.WE_GH_THROTTLE_RETRY_CAP_MS);
  return {
    baseMs: Number.isFinite(baseMs) && baseMs >= 0 ? baseMs : DEFAULT_RETRY_BASE_MS,
    factor: DEFAULT_RETRY_FACTOR,
    capMs: Number.isFinite(capMs) && capMs >= 0 ? capMs : DEFAULT_RETRY_CAP_MS,
  };
}

/** Env override for {@link ghThrottleLockRoot} — an absolute path (a leading `~` expands to `$HOME`). */
export const GH_THROTTLE_LOCK_ROOT_ENV = 'WE_GH_THROTTLE_LOCK_ROOT';

/** The host-shared lock root for `gh`-call admission — `.admission/gh`, never inside heavy-admission.mjs's own
 *  `.admission/heavy` root: the two pools are independent caps over the same proven mechanism.
 *
 *  CWD-INDEPENDENT (live 2026-09-27 ~04:10Z landing freeze): this used to be `defaultPoolRoot(process.cwd())`,
 *  i.e. derived from whatever directory the CALLER happened to be in. Every `gh` call runs through this module
 *  (via the gh App shim), so a call made from `/tmp` (a smoke candidate worktree, a scratch dir) derived
 *  `/private/.lanes/.admission/gh`, hit EACCES on mkdir, and crashed instead of running `gh`. Resolution order:
 *    1. `WE_GH_THROTTLE_LOCK_ROOT` — explicit host override;
 *    2. `LANE_POOL_ROOT` — the existing pool override (tests isolate the throttle with it) → `<pool>/.admission/gh`;
 *    3. `$HOME/workspace/.lanes/.admission/gh` — a fixed host path, the same place the old derivation produced
 *       for every caller already inside the workspace, so live callers on older code share the SAME semaphore.
 *  `_checkoutRoot` is accepted for signature compatibility and deliberately ignored. */
export function ghThrottleLockRoot(_checkoutRoot, env = process.env) {
  const home = env.HOME || homedir();
  const expand = (p) => (p && p.startsWith('~') ? join(home, p.slice(1)) : p);
  const override = expand(String(env[GH_THROTTLE_LOCK_ROOT_ENV] || '').trim());
  if (override) return resolve(override);
  if (env.LANE_POOL_ROOT) return join(defaultPoolRoot(home, env), SUBDIR);
  return join(home, 'workspace', '.lanes', SUBDIR);
}

let failOpenWarned = false;
/** Test seam: re-arm the once-per-process fail-open warning. @test-only-export-ok */
export function resetGhThrottleFailOpenWarning() { failOpenWarned = false; }

/**
 * FAIL OPEN: run one throttle SETUP step (`mkdir` of the lock root, a points/slot acquire, a slot release). If
 * it throws, warn once on stderr, best-effort log a `fail_open` line (the `gh-call-failures` health smell reads
 * it), and return `fallback` — the caller then runs `gh` ungated. A throttle is a courtesy to GitHub's rate
 * limits. Batch and reserved reads instead use an explicit closed fallback; their executor never runs.
 */
export function failOpenGate(stage, fn, { fallback, warn, logPath, op, pointsClosed, points } = {}) {
  try {
    return fn();
  } catch (e) {
    const reason = String((e && e.message) || e).split('\n')[0];
    if (pointsClosed) {
      if (logPath) recordGhCallLogEntry(logPath, { op: op || 'unknown', outcome: 'points_throttled', stage, reason });
      return fallback;
    }
    if (points != null && stage === 'acquire' && logPath) recordGhCallLogEntry(logPath, { op: op || 'unknown', outcome: 'points_bypass_uncharged', reason: 'gate-exception', points });
    if (warn) warn(stage, reason);
    else if (!failOpenWarned) {
      failOpenWarned = true;
      try { process.stderr.write(`⚠ gh-throttle: ${stage} failed (${reason}) — running gh unthrottled (fail-open)\n`); } catch { /* ignore */ }
    }
    if (logPath) recordGhCallLogEntry(logPath, { op: op || 'unknown', outcome: 'fail_open', stage, reason });
    return fallback;
  }
}

/** Where the points-budget window state lives — a sibling of the concurrency semaphore's own slot dirs, under
 *  the SAME host-shared lock root (never a separate root: one `.admission/gh` for both gates). */
export function ghPointsBudgetStatePath(lockRoot) {
  return join(lockRoot, POINTS_BUDGET_STATE_FILENAME);
}

/** The sidecar call/retry-exhausted log's path (#3670) — a sibling of the budget state file, same lock root. */
export function ghThrottleLogPath(lockRoot) {
  return join(lockRoot, CALL_LOG_FILENAME);
}

// ── rate-limit classification (reused, not re-guessed — see module header) ─────────────────────────────────

/**
 * Is `text` (a `gh` invocation's captured stderr/message) shaped like GitHub's PRIMARY or SECONDARY rate-limit
 * failure? A thin alias over `infra-blocked.mjs#classifyPrOpenFailure`'s already-incident-grounded classifier,
 * kept as its own named export so this module's call sites read intent-first rather than reaching through a
 * PR-open-flavored function name.
 * @param {string|null|undefined} text
 * @returns {boolean}
 */
export function isRateLimitShaped(text) {
  return classifyPrOpenFailure(text).cause === 'GitHub rate limit';
}

/**
 * Bounded exponential backoff for retry attempt `attempt` (1-based — the wait BEFORE the (attempt+1)th try).
 * PURE. Mirrors `infra-blocked.mjs#backoffMs`'s doubling-capped shape at a much shorter timescale (seconds, not
 * minutes) — a `gh` secondary-limit window clears in seconds, not the 30-minute outage ceiling that module caps
 * PR-open retries at.
 * @param {number} attempt
 * @param {{baseMs?:number, factor?:number, capMs?:number}} [tuning]
 * @returns {number}
 */
export function retryBackoffMs(attempt, { baseMs = DEFAULT_RETRY_BASE_MS, factor = DEFAULT_RETRY_FACTOR, capMs = DEFAULT_RETRY_CAP_MS } = {}) {
  const n = Math.max(1, Math.floor(attempt));
  const raw = baseMs * Math.pow(factor, n - 1);
  return Math.min(capMs, Math.round(raw));
}

// ── self-calibration against GitHub's REAL rate-limit signals (see the module header) ──────────────────────

/** Ceiling on a HEADER-DERIVED wait (a real `Retry-After` or a primary-limit reset) — GitHub can legitimately
 *  ask for a wait longer than the GUESSED backoff's own cap (a primary quota's reset can be most of an hour
 *  away), but a malformed or bogus header must never stall a caller indefinitely. Overridable via
 *  `WE_GH_THROTTLE_HEADER_WAIT_CAP_MS`. */
export const DEFAULT_HEADER_WAIT_CAP_MS = 10 * 60_000;

export function resolveHeaderWaitCapMs(env = process.env) {
  const n = Number(env.WE_GH_THROTTLE_HEADER_WAIT_CAP_MS);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : DEFAULT_HEADER_WAIT_CAP_MS;
}

/**
 * Parse `GH_DEBUG=api`'s response-header trace lines (`< Header-Name: value`) out of a `gh` invocation's
 * stderr — the ONLY way to see GitHub's real rate-limit headers when shelling `gh` as a subprocess (see the
 * module header). Takes the LAST `< HTTP/… <status>` block in the text (`gh` can retry internally before the
 * failure it finally surfaces to us, so an earlier block's headers would not describe the actual error), and
 * reads header lines until the block ends (the first line that does not start with `<` — the blank separator
 * before the response body). Pure — text in, a lowercased header map out; `{}` on no match. Never throws.
 * @param {string|null|undefined} text
 * @returns {Record<string,string>}
 */
export function parseGhDebugResponseHeaders(text) {
  const lines = String(text ?? '').split('\n');
  let start = -1;
  for (let i = 0; i < lines.length; i++) {
    if (/^<\s*HTTP\/\S+\s+\d+/.test(lines[i])) start = i; // keep updating — the LAST response block wins
  }
  if (start === -1) return {};
  const headers = {};
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line.startsWith('<')) break; // block ends at the blank line separating headers from the body
    const m = line.match(/^<\s*([A-Za-z0-9-]+):\s*(.*)$/);
    if (m) headers[m[1].toLowerCase()] = m[2].trim();
  }
  return headers;
}

// ── cost-header capture (#4309) — free `X-Ratelimit-*` headers via `GH_DEBUG=api`, stripped before relay ────────

/** Kill switch for the cost-header capture ({@link runGhCliPassthrough}, and {@link runGhSync} since #4375): `WE_GH_THROTTLE_COST_HEADERS=0` turns it
 *  off (the call then runs with no `GH_DEBUG` and logs no `rl`; `gh-spend.mjs` falls back to estimates). */
export const GH_COST_HEADERS_ENV = 'WE_GH_THROTTLE_COST_HEADERS';

export function resolveCostHeaderCapture(env = process.env) {
  return String(env[GH_COST_HEADERS_ENV] ?? '').trim() !== '0';
}

/** Capture headroom: the `GH_DEBUG=api` trace repeats each request and response body (pretty-printed) on stderr,
 *  so a capturing spawn gets this multiple of the caller's `maxBuffer`. Memory is only used as output arrives. */
export const DEBUG_CAPTURE_BUFFER_FACTOR = 8;

/** The error a capturing spawn raises when stdout alone exceeds the caller's own `maxBuffer` — the same
 *  `ENOBUFS` shape a non-capturing spawn would have thrown, so the widened child buffer never loosens that cap. */
function captureStdoutOverflow(bin, argv) {
  const err = new Error(`spawnSync ${bin} ENOBUFS (stdout exceeded maxBuffer)`);
  err.code = 'ENOBUFS';
  err.syscall = `spawnSync ${bin}`;
  err.path = bin;
  err.spawnargs = argv;
  return err;
}

/** The `[git remote -v]`-shaped line gh prints for every git subprocess it runs while `GH_DEBUG` is set. */
const GH_DEBUG_GIT_LINE = /^\[(\S*\/)?git( [^\n]*)?\]$/;

/**
 * Remove the trace `GH_DEBUG=api` adds to a `gh` invocation's stderr, and return the response headers it
 * carried. PURE. Shapes observed on the real binary (gh 2.95.0, fixtures in `__tests__/fixtures/gh-debug/`):
 *   - one block per HTTP request: `* Request at …`, `* Request to …`, `> ` request headers, a blank line, the
 *     request body (the GraphQL query), a blank line, `< HTTP/2.0 <status>`, `< ` response headers, a blank line,
 *     the response BODY (pretty-printed JSON), a blank line, `* Request took …`. A block is everything from its
 *     `* Request at` line through its `* Request took` line, inclusive;
 *   - a paginated or multi-request command prints several blocks back to back;
 *   - `[git …]` lines, one per git subprocess gh runs (repo resolution) — also debug-only, also stripped;
 *   - gh's own real stderr (e.g. `GraphQL: Could not resolve …`) comes after the last block and is kept.
 * An UNCLOSED block (gh died mid-request: a signal, a spawn-side buffer overflow) fails closed: everything from its
 * `* Request at` line to the next block's start (or end of input) is dropped, because its request body can hold
 * sensitive text. gh's own error text after a cut trace is lost from the relayed stderr; the exit status carries it.
 * Header/body parsing is section-aware: marker-shaped lines inside a response body never change status or headers.
 * @param {string|null|undefined} text
 * @returns {{stderr:string, responses:Array<{status:number, headers:Record<string,string>}>}}
 */
export function stripGhDebug(text) {
  const lines = String(text ?? '').split('\n');
  const kept = [];
  const responses = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (GH_DEBUG_GIT_LINE.test(line)) { i += 1; continue; }
    if (!line.startsWith('* Request at ')) { kept.push(line); i += 1; continue; }
    // Section-aware scan: request side → (`< HTTP/` status) → response headers until the first blank line →
    // response body. Only the header section may set status/headers, and only a `* Request took` that follows a
    // blank line closes a block once its body began, so marker-shaped lines in a body are inert.
    let end = -1;
    let stop = lines.length; // exclusive end of an UNCLOSED block: the next block's start, else end of input
    let status = null;
    let headers = null;
    let lastHeaderLine = i;
    let section = 'req';
    for (let j = i + 1; j < lines.length; j++) {
      const l = lines[j];
      if (section === 'body') {
        if (l.startsWith('* Request took ') && lines[j - 1] === '') { end = j; break; }
        continue;
      }
      if (l.startsWith('* Request took ')) { end = j; break; }
      if (l.startsWith('* Request at ')) { stop = j; break; }
      if (section === 'req') {
        const m = l.match(/^<\s*HTTP\/\S+\s+(\d+)/);
        if (m) { status = Number(m[1]); headers = {}; lastHeaderLine = j; section = 'hdr'; }
        continue;
      }
      if (l === '') { lastHeaderLine = j; section = 'body'; continue; }
      if (!l.startsWith('< ')) { lastHeaderLine = j - 1; section = 'body'; continue; }
      lastHeaderLine = j;
      const h = l.match(/^<\s*([A-Za-z0-9-]+):\s*(.*)$/);
      if (h) headers[h[1].toLowerCase()] = h[2].trim();
    }
    // Fail closed: an unclosed block is dropped whole (its request body can hold sensitive text).
    const blockEnd = end === -1 ? stop - 1 : end;
    if (status != null) {
      // Parse only the response JSON, never persist payloads, variables or credentials.
      let cost = null;
      try {
        const body = JSON.parse(lines.slice(lastHeaderLine + 1, blockEnd).join('\n').trim());
        const value = body?.data?.rateLimit?.cost;
        if (Number.isInteger(value) && value >= 0) cost = value;
      } catch { /* truncated/non-JSON response: cost remains unknown */ }
      const queryStart = lines.slice(i, blockEnd).indexOf('GraphQL query:');
      const queryEnd = lines.slice(i, blockEnd).findIndex((l) => l.startsWith('GraphQL variables:'));
      let shape = queryStart >= 0 && queryEnd > queryStart
        ? createHash('sha256').update(lines.slice(i + queryStart + 1, i + queryEnd).join('\n')).digest('hex').slice(0, 16) : null;
      if (!shape) {
        // gh api prints its JSON request rather than the native GraphQL query/variables form.
        const beforeResponse = lines.slice(i + 1, blockEnd).join('\n').split(/\n< HTTP\//)[0];
        const jsonStart = beforeResponse.indexOf('\n{');
        if (jsonStart >= 0) {
          try {
            const request = JSON.parse(beforeResponse.slice(jsonStart).trim());
            if (typeof request.query === 'string') shape = createHash('sha256').update(request.query).digest('hex').slice(0, 16);
          } catch { /* non-JSON request or partial trace */ }
        }
      }
      responses.push({ status, headers, ...(cost !== null ? { cost } : {}), ...(shape ? { shape } : {}) });
    }
    i = blockEnd + 1;
  }
  return { stderr: kept.join('\n'), responses };
}

/** The compact per-response record a `calls.jsonl` line carries in `rl` — one per response with rate-limit
 *  headers (about 80 bytes). `res` is GitHub's own `X-Ratelimit-Resource` (`graphql`, `core`, …). */
export function rateLimitRecords(responses) {
  const out = [];
  for (const r of responses || []) {
    const h = r && r.headers;
    if (!h || h['x-ratelimit-used'] == null) continue;
    const num = (k) => (h[k] != null && Number.isFinite(Number(h[k])) ? Number(h[k]) : null);
    out.push({ used: num('x-ratelimit-used'), rem: num('x-ratelimit-remaining'), limit: num('x-ratelimit-limit'), reset: num('x-ratelimit-reset'), res: h['x-ratelimit-resource'] || null, ...(Number.isInteger(r.cost) && r.cost >= 0 ? { cost: r.cost } : {}), ...(r.shape ? { shape: r.shape } : {}) });
  }
  return out;
}

// ── #4375 — the same capture for {@link runGhSync}: an `execFileSync` emulation over `spawnSync` ──────────────

/** `execFileSync`'s own default `maxBuffer` (Node's `spawnSync` default) — the cap a capturing spawn re-applies
 *  to stdout when the caller did not pass one. */
export const EXEC_SYNC_DEFAULT_MAX_BUFFER = 1024 * 1024;

/**
 * Whether an `execFileSync` `stdio` option leaves the child's stderr PIPED — the only case a capture can read the
 * trace and strip it before anything reaches a terminal. Unset / `'pipe'` / `'overlapped'` (as a string, or as
 * `stdio[2]`, where a missing or nullish entry also defaults to a pipe) → true; `'inherit'`, `'ignore'`, an fd
 * number or a stream → false (that call runs uncaptured, exactly as before #4375). Pure.
 */
export function stdioPipesStderr(stdio) {
  const s = Array.isArray(stdio) ? stdio[2] : stdio;
  return s == null || s === 'pipe' || s === 'overlapped';
}

/**
 * Run `file args` via `spawnSync` with `GH_DEBUG=api`, read the trace's response headers and (when `strip`) remove
 * the trace from stderr — returning a `spawnSync`-shaped result that reads as if the call had run WITHOUT debug.
 * The child gets {@link DEBUG_CAPTURE_BUFFER_FACTOR}× the caller's `maxBuffer` for the trace; stdout's own cap is
 * re-applied afterwards as the `ENOBUFS` error an uncaptured call would have raised. Every other option (`input`,
 * `stdio`, `cwd`, `timeout`, `encoding`, …) reaches `spawn` unchanged — `execFileSync` is `spawnSync` underneath,
 * so stdin is handled exactly as before.
 * @returns {{result:object, responses:Array<{status:number, headers:Record<string,string>}>, rawStderrText:string}}
 */
export function spawnWithGhDebugCapture(file, args, opts = {}, { spawn = spawnSync, strip = true } = {}) {
  const maxBuffer = opts.maxBuffer != null ? opts.maxBuffer : EXEC_SYNC_DEFAULT_MAX_BUFFER;
  const ret = spawn(file, args, { ...opts, maxBuffer: maxBuffer * DEBUG_CAPTURE_BUFFER_FACTOR, env: { ...(opts.env || process.env), GH_DEBUG: 'api' } });
  const raw = ret.stderr;
  const rawStderrText = raw == null ? '' : String(raw);
  const parsed = stripGhDebug(rawStderrText);
  // Byte-for-byte: the original stderr value is kept whenever nothing was stripped (no utf8 round trip).
  const stderr = strip && parsed.stderr !== rawStderrText
    ? (typeof raw === 'string' ? parsed.stderr : Buffer.from(parsed.stderr, 'utf8'))
    : raw;
  const result = { ...ret, stderr, output: Array.isArray(ret.output) ? ret.output.map((o, i) => (i === 2 ? stderr : o)) : ret.output };
  const stdoutBytes = ret.stdout == null ? 0 : (typeof ret.stdout === 'string' ? Buffer.byteLength(ret.stdout) : ret.stdout.length);
  if (!result.error && stdoutBytes > maxBuffer) result.error = captureStdoutOverflow(file, args);
  return { result, responses: parsed.responses, rawStderrText };
}

/**
 * Settle a `spawnSync` result exactly the way Node's own `execFileSync` does (node 22 `child_process.js`): relay
 * stderr to this process's stderr when the caller set no `stdio`; throw `ret.error` with the result's fields
 * assigned onto it; throw `Command failed: <file args>[\n<stderr>]` with the same fields on a non-zero exit; else
 * return stdout. Kept in lockstep with that source so a caller can never tell the two paths apart.
 */
export function settleLikeExecFileSync(file, args, opts, ret) {
  if (!opts.stdio && ret.stderr) process.stderr.write(ret.stderr);
  if (ret.error) throw Object.assign(ret.error, ret);
  if (ret.status !== 0) {
    let msg = `Command failed: ${[opts.argv0 || file, ...args].join(' ')}`;
    if (ret.stderr && ret.stderr.length > 0) msg += `\n${ret.stderr.toString()}`;
    throw Object.assign(new Error(msg), ret);
  }
  return ret.stdout;
}

/** Env var {@link runGhSync} sets on its real `gh` child so a nested passthrough (the gh App shim → this CLI)
 *  records `outer: <inv>` and the pair counts as ONE invocation, not two. */
export const GH_OUTER_INV_ENV = 'WE_GH_THROTTLE_OUTER_INV';
/** Per-call retry ceiling carried through a nested shim; this is transport metadata, not a setting. */
export const GH_OUTER_MAX_ATTEMPTS_ENV = 'WE_GH_THROTTLE_OUTER_MAX_ATTEMPTS';
function outerRetryCeiling(env) {
  const raw = env[GH_OUTER_MAX_ATTEMPTS_ENV];
  if (raw == null) return Infinity;
  if (!/^[1-9][0-9]*$/.test(raw) || !Number.isSafeInteger(Number(raw))) throw new Error('invalid outer gh retry ceiling — refuse execution');
  return Number(raw);
}
/** Env var {@link runGhSync} sets beside {@link GH_OUTER_INV_ENV}: the outer exec's EFFECTIVE timeout in ms
 *  (`0` = none). The nested passthrough applies it instead of its own default hold limit, so an explicit outer
 *  `timeout: 0` or `timeout: 300000` is not cut short by the nested 90s default (PR #5326 red team). */
export const GH_OUTER_TIMEOUT_ENV = 'WE_GH_THROTTLE_OUTER_TIMEOUT_MS';
/** Env var beside {@link GH_OUTER_TIMEOUT_ENV}: the outer exec's kill signal, so the nested child is stopped the
 *  way the outer caller asked (e.g. `SIGKILL`), not with the nested default `SIGTERM`. */
export const GH_OUTER_KILL_SIGNAL_ENV = 'WE_GH_THROTTLE_OUTER_KILL_SIGNAL';
/** The outer timeout options a nested passthrough must honour, or null (un-nested, absent or unparseable → its own
 *  default). An unknown signal is dropped (spawn would throw on it) and the node default applies. */
function outerExecLimits(outer, env) {
  if (!outer) return null;
  const read = (name) => env[name] ?? process.env[name];
  const rawTimeout = read(GH_OUTER_TIMEOUT_ENV);
  if (typeof rawTimeout !== 'string' || !/^\d+$/.test(rawTimeout) || !Number.isSafeInteger(Number(rawTimeout))) return null;
  const rawSignal = read(GH_OUTER_KILL_SIGNAL_ENV);
  const signal = typeof rawSignal !== 'string' ? null
    : /^\d+$/.test(rawSignal) ? (Object.values(osConstants.signals).includes(Number(rawSignal)) ? Number(rawSignal) : null)
      : (Object.hasOwn(osConstants.signals, rawSignal) ? rawSignal : null);
  return { timeout: Number(rawTimeout), ...(signal !== null ? { killSignal: signal } : {}) };
}

/**
 * Extract a GraphQL response body's IN-BAND `rateLimit` field — GitHub attaches it only when the query itself
 * requests one (`rateLimit { limit cost remaining resetAt }` or similar), never automatically, unlike the REST
 * headers {@link parseGhDebugResponseHeaders} reads. None of this pass's wired call sites query for it (`gh pr
 * create` is REST) — this exists so a future GraphQL-based caller has ONE shared parse to reuse rather than
 * re-deriving its own. Pure. Returns null on anything unparseable/absent.
 * @param {string|object|null|undefined} body  a parsed JSON object, or its raw text
 * @returns {{limit:(number|null), remaining:number, resetEpochSec:(number|null), cost:(number|null)}|null}
 */
export function parseGraphQLRateLimit(body) {
  try {
    const obj = typeof body === 'string' ? JSON.parse(body) : body;
    const rl = obj?.data?.rateLimit;
    if (!rl || typeof rl.remaining !== 'number') return null;
    const resetEpochSec = rl.resetAt ? Math.floor(Date.parse(rl.resetAt) / 1000) : null;
    return { limit: rl.limit ?? null, remaining: rl.remaining, resetEpochSec, cost: rl.cost ?? null };
  } catch {
    return null;
  }
}

/**
 * Classify a header map (from {@link parseGhDebugResponseHeaders}, or hand-built by a test/caller) into which
 * of the two DISTINCT rate-limit mechanisms it evidences — never both, never conflated (see the module
 * header). `retry-after` is checked FIRST and is UNCONDITIONALLY secondary: GitHub only ever sends that header
 * on the abuse/burst-limit response, never on an ordinary 200 with headroom to spare. Pure.
 * @param {Record<string,string>} headers
 * @returns {{kind:('secondary'|'primary'|'none'), retryAfterRaw?:string, remaining?:number, resetEpochSec?:number}}
 */
export function classifyRateLimitSignal(headers) {
  const h = headers || {};
  if (h['retry-after'] != null) return { kind: 'secondary', retryAfterRaw: h['retry-after'] };
  const remaining = h['x-ratelimit-remaining'] != null ? Number(h['x-ratelimit-remaining']) : null;
  const resetEpochSec = h['x-ratelimit-reset'] != null ? Number(h['x-ratelimit-reset']) : null;
  if (remaining === 0 && Number.isFinite(resetEpochSec)) return { kind: 'primary', remaining, resetEpochSec };
  return { kind: 'none' };
}

/**
 * The self-calibrated wait before the next retry — GitHub's OWN told wait when a real signal is available,
 * falling back to the existing GUESSED exponential backoff ({@link retryBackoffMs}) only when it is not (no
 * header calibration for this call, or a trace that carried neither signal). NEVER re-derives the primary/
 * secondary distinction itself — it branches on {@link classifyRateLimitSignal}'s verdict alone, so this
 * function and that one can never disagree about which failure is which. Pure.
 * @param {{headers?:object, attempt:number, tuning?:object, nowMs?:number, headerCapMs?:number}} o
 * @returns {{ms:number, source:('secondary-retry-after'|'primary-reset'|'guessed-backoff')}}
 */
export function calibratedBackoffMs({ headers = {}, attempt, tuning = {}, nowMs = Date.now(), headerCapMs = DEFAULT_HEADER_WAIT_CAP_MS } = {}) {
  const signal = classifyRateLimitSignal(headers);
  if (signal.kind === 'secondary') {
    const ms = retryAfterMs(signal.retryAfterRaw, nowMs); // reused from model-proposer.mjs — not re-derived
    if (ms != null) return { ms: Math.min(ms, headerCapMs), source: 'secondary-retry-after' };
  }
  if (signal.kind === 'primary') {
    const ms = Math.max(0, signal.resetEpochSec * 1000 - nowMs);
    return { ms: Math.min(ms, headerCapMs), source: 'primary-reset' };
  }
  return { ms: retryBackoffMs(attempt, tuning), source: 'guessed-backoff' };
}

/**
 * Best-effort telemetry for a rate-limit hit/backoff (epic #3383's "must include telemetry" ask) — reuses
 * `operations/telemetry-store.mjs`'s existing recorder rather than inventing a second store. NEVER throws
 * past this call (the recorder's own purity discipline already guarantees this; the try/catch here is cheap,
 * redundant insurance against a future change to that contract) — a telemetry hiccup must never turn a
 * successful retry loop into a broken one.
 * @param {string} name  one of `gh.throttle.rate_limited` | `gh.throttle.backoff_ms` | `gh.throttle.exhausted`
 * @param {number} value
 * @param {{op?:string, attempt?:number, source?:string, outcome?:string, unit?:string}} [o]
 */
function recordGhThrottleMetric(name, value, { op, attempt, source, outcome, unit = 'count' } = {}) {
  try {
    const tel = createTelemetryRecorder({ kind: 'gh-throttle' });
    tel.recordMetric(name, value, { unit, attributes: { op: op || 'unknown', attempt, source, ...(outcome ? { outcome } : {}) } });
  } catch {
    /* best-effort — see docblock */
  }
}

// Card 338: slot holder record, hold reaping and per-caller cap live in their own module (imported here, not
// in the header import block, to keep this change's hunks clear of the open gh-throttle PRs).
import { classifyGhResource, parseGhApiArgs } from './gh-argv.mjs';
export { classifyGhResource } from './gh-argv.mjs';
import { acquireGhHolderSlot, ghHolderPolicy, ghHolderMeta, ghExecOptions, ghCallHoldFields, isGhWatch, ghHoldersSummary, ghOpLabel, ghCommandPath, ghCommandWords, sanitizeGhHolder } from './gh-throttle-holders.mjs';

// ── the concurrency semaphore — thin orchestration over heavy-admission.mjs's own primitives ────────────────

/**
 * Poll for a free `gh`-call slot until one is won or `timeoutMs` elapses (`{ ok:false, timedOut:true }`).
 * The runners decide whether to throttle or opt into ungated execution. Uses a SYNCHRONOUS sleep
 * (`sleepSyncMs`, from `we:scripts/readiness/drain-lock.mjs`) rather than an async one, since `runGhSync` (this
 * module's whole point) must stay a synchronous, execFileSync-shaped call — the same reason `gh` calls
 * themselves run via `execFileSync`/`spawnSync`, not an async `exec`.
 */
export function acquireGhSlotSync({
  lockRoot, cap, owner, pid = process.pid,
  pollMs = DEFAULT_ACQUIRE_POLL_MS, timeoutMs = DEFAULT_ACQUIRE_TIMEOUT_MS,
  now = () => Date.now(), sleep = sleepSyncMs,
  meta = ghHolderMeta({ caller: 'unknown', args: [], pid }), policy = ghHolderPolicy(), logPath, warn,
}) {
  return acquireGhHolderSlot({ lockRoot, cap, owner, pid, pollMs, timeoutMs, now, sleep, meta, policy,
    trySlot: (opts) => tryAcquireSlot({ ...opts, leaseMinutes: ADMISSION_LEASE_MINUTES }),
    onReap: (holder) => {
      recordGhCallLogEntry(logPath || ghThrottleLogPath(lockRoot), { outcome: 'slot_reaped', ...holder });
      try { (warn || ((m) => process.stderr.write(m + '\n')))(`gh-throttle: reaped slot ${holder.slot} — holders: ${ghHoldersSummary([holder])}`); } catch { /* best-effort */ }
      recordGhThrottleMetric('gh.throttle.slot_reaped', 1, { op: holder.op, source: 'max-hold' });
    },
  });
}

/** Release whichever `gh`-call slot `owner` holds (idempotent — a no-op if it holds none). */
export function releaseGhSlotSync({ lockRoot, cap, owner }) {
  return releaseOwnedSlot({ lockRoot, cap, owner });
}

/**
 * Read-only snapshot of the gh-call admission pool, for diagnostics — the same shape the heavy-admission
 * module's own status reader returns. Exercised directly by this module's own unit tests as an
 * operator-facing diagnostic seam; the standalone CLI intentionally exposes no status subcommand of its own
 * (it stays a pure passthrough of whatever argv gh itself takes, by design — see the module header).
 * @test-only-export-ok: operator diagnostic seam mirroring an existing wired one, no internal caller yet
 */
export function ghThrottleStatus({ lockRoot, cap }) {
  return admissionStatus({ lockRoot, cap });
}

// ── the per-minute points budget (#3670) — a SECOND, independent gate over SPEND, not concurrency ────────────

function readGhPointsBudgetState(lockRoot) {
  try {
    const parsed = JSON.parse(readFileSync(ghPointsBudgetStatePath(lockRoot), 'utf8'));
    if (Number.isFinite(parsed.windowStartMs) && Number.isFinite(parsed.spent)) return parsed;
  } catch {
    /* absent or corrupt — decideGhPointsSpend treats a null state as a fresh window */
  }
  return null;
}

/**
 * PURE decision: may `points` be spent right now against `state` (the current window's `{windowStartMs,
 * spent}`, or `null` for a never-yet-written one), and if not, how long until it may. A window whose age has
 * reached `windowMs` is treated as freshly rolled over (spent resets to 0) BEFORE checking whether `points`
 * fits — so a caller that arrives just past the boundary spends against the new window, not the exhausted one.
 * @returns {{allowed:boolean, nextState:{windowStartMs:number, spent:number}, waitMs?:number}}
 */
export function decideGhPointsSpend({ state, points, nowMs, budgetPerMin, windowMs = GH_POINTS_WINDOW_MS }) {
  const priorStart = state && Number.isFinite(state.windowStartMs) ? state.windowStartMs : nowMs;
  const priorSpent = state && Number.isFinite(state.spent) ? state.spent : 0;
  const rolledOver = nowMs - priorStart >= windowMs;
  const windowStartMs = rolledOver ? nowMs : priorStart;
  const spent = rolledOver ? 0 : priorSpent;
  if (spent + points <= budgetPerMin) {
    return { allowed: true, nextState: { windowStartMs, spent: spent + points } };
  }
  return { allowed: false, nextState: { windowStartMs, spent }, waitMs: windowMs - (nowMs - windowStartMs) };
}

const GH_BUCKET_SIZE = 60;
const validGhPoints = p => Number.isSafeInteger(p) && p >= 1 && p <= GH_BUCKET_SIZE;
const GH_POINTS_STANDARD = Object.freeze({ pointsAlgorithm: 'bucket', pointsClasses: { batch: ['^rebuild-smoke'] },
  pointsBucketAdoption: { requiredHead: '', daemons: [] } });

/** Read every decision: rollback must reach already-running waiters. */
export function resolveGhPointsSettings(env = process.env, { tool, toolFile = GH_SLOT_WAIT_TOOL_FILE } = {}) {
  if (tool === undefined) {
    try { tool = JSON.parse(readFileSync(toolFile, 'utf8'))?.ghThrottle; } catch { tool = {}; }
  }
  const r = cascadePolicy('ghThrottle', tool, { env, standard: GH_POINTS_STANDARD,
    envValues: { pointsAlgorithm: env.WE_GH_THROTTLE_POINTS_ALGORITHM },
    valid: { pointsAlgorithm: v => v === 'bucket' || v === 'window',
      pointsClasses: v => v && Array.isArray(v.batch) && v.batch.every(p => typeof p === 'string'),
      'pointsClasses.batch': v => Array.isArray(v) && v.every(p => typeof p === 'string'),
      'pointsBucketAdoption.requiredHead': v => typeof v === 'string' && (v === '' || /^[a-f0-9]{40}$/.test(v)),
      'pointsBucketAdoption.daemons': v => Array.isArray(v) && v.every(p => typeof p === 'string' && p.length > 0) },
  });
  return { ...GH_POINTS_STANDARD, ...r.value, source: r.sources };
}

export function classifyGhPoints({ caller, args = [], reserved = false, settings = GH_POINTS_STANDARD } = {}) {
  if (reserved || classifyGhWrite(args) || ghCallerPriority(caller, args) === 'critical') return 'priority';
  for (const pattern of settings.pointsClasses?.batch ?? []) {
    try { if (new RegExp(pattern).test(normalizeGhCaller(caller))) return 'batch'; } catch { /* skip bad regex */ }
  }
  return 'standard';
}

/** Unknown adoption evidence always retains compat. The roster must enumerate every daemon clone. */
export function ghPointsBucketAdopted(settings, { env = process.env,
  readAdopted = root => readRebuildStateFile(root, env)?.adopted,
  // Read-only ancestry probe (merge-base --is-ancestor); never a push, so the binary is a plain name, not a literal 'git' call site.
  isAncestor = (required, head, root) => spawnSync(process.platform === 'win32' ? 'git.exe' : 'git', ['--no-replace-objects', '-C', root,
    'merge-base', '--is-ancestor', required, head], { encoding: 'utf8', timeout: 2000, maxBuffer: 65536,
      env: { PATH: process.env.PATH, HOME: process.env.HOME, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' } }).status === 0,
} = {}) {
  try {
    if (typeof settings?.requiredHead !== 'string' || !/^[a-f0-9]{40}$/.test(settings.requiredHead)
      || !Array.isArray(settings.daemons) || !settings.daemons.length) return false;
    // Iteration visits sparse entries too: an omitted daemon is unknown evidence, never adoption.
    for (const root of settings.daemons) {
      if (typeof root !== 'string' || !root.trim()) return false;
      const head = readAdopted(root)?.head;
      if (typeof head !== 'string' || !/^[a-f0-9]{40}$/.test(head)
        || isAncestor(settings.requiredHead, head, root) !== true) return false;
    }
    return true;
  } catch { return false; }
}

const ghPidAlive = pid => {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code !== 'ESRCH'; }
};
// Total validator: a null/primitive/array/sparse entry is invalid state (conservative reset), never a throw.
// Array.from turns holes into undefined, which `every` would otherwise skip.
const ghRecord = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const bucketStateValid = s => ghRecord(s) && Number.isFinite(s.tokens) && s.tokens >= -60 && s.tokens <= 60
  && Number.isFinite(s.lastRefillMs) && ['compat', 'bucket'].includes(s.mode)
  && Number.isFinite(s.legacyWindowStartMs) && Number.isFinite(s.legacyChargedByNew) && s.legacyChargedByNew >= 0
  && Array.isArray(s.batchLog) && Array.from(s.batchLog).every(e => ghRecord(e) && Number.isFinite(e.ms) && validGhPoints(e.p))
  && Array.isArray(s.tickets) && Array.from(s.tickets).every(t => ghRecord(t) && typeof t.owner === 'string'
    && Number.isSafeInteger(t.pid) && t.pid > 0 && Number.isFinite(t.since) && validGhPoints(t.p));
const resetGhBucket = ms => ({ tokens: -60, lastRefillMs: ms, batchLog: [{ ms, p: 60 }], tickets: [],
  mode: 'compat', legacyWindowStartMs: ms, legacyChargedByNew: 0 });

/** Pure refill/eligibility/charge core. No partial charge at the debt floor. */
export function decideGhBucketSpend({ state, points = 1, pointClass = 'standard', nowMs, budgetPerMin,
  owner, pid = process.pid, startedAt = nowMs, isPidAlive = ghPidAlive, bypass = false, eligible = true }) {
  const s = bucketStateValid(state) ? { ...state } : resetGhBucket(nowMs);
  s.tokens = Math.min(60, s.tokens + Math.max(0, nowMs - s.lastRefillMs) * budgetPerMin / 60000);
  s.lastRefillMs = Math.max(nowMs, s.lastRefillMs);
  s.batchLog = s.batchLog.filter(e => nowMs - e.ms < 60000);
  s.tickets = s.tickets.filter(t => nowMs - t.since < 60000 && isPidAlive(t.pid)).sort((a, b) => a.since - b.since);
  const batch = pointClass === 'batch', age = Math.max(0, nowMs - startedAt);
  if (batch && age >= 20000 && age < 60000 && !s.tickets.some(t => t.owner === owner))
    s.tickets = [...s.tickets, { owner, pid, since: startedAt, p: points }];
  s.tickets.sort((a, b) => a.since - b.since);
  const oldest = s.tickets[0], ticketed = s.tickets.some(t => t.owner === owner);
  // Aged batch work must fit at capacity even when its cost leaves less than the usual reserve.
  const floor = pointClass === 'priority' ? 0 : batch ? (ticketed ? Math.min(10, GH_BUCKET_SIZE - points) : 30) : 10 + (oldest?.p ?? 0);
  const batchSpent = s.batchLog.reduce((n, e) => n + e.p, 0);
  const normal = eligible && validGhPoints(points) && s.tokens - points >= floor
    && (!batch || (batchSpent + points <= 60 && (!oldest || oldest.owner === owner)));
  const forced = bypass && !batch && validGhPoints(points);
  const allowed = normal || forced, charged = normal || (forced && s.tokens - points >= -60);
  if (charged) {
    s.tokens -= points;
    if (batch) s.batchLog = [...s.batchLog, { ms: nowMs, p: points }];
  }
  if (allowed) s.tickets = s.tickets.filter(t => t.owner !== owner);
  const deficitMs = Math.ceil(Math.max(0, floor + points - s.tokens) * 60000 / budgetPerMin);
  let capMs = 0, remaining = batchSpent;
  if (batch && remaining + points > 60) for (const e of [...s.batchLog].sort((a, b) => a.ms - b.ms)) {
    remaining -= e.p; capMs = Math.max(0, e.ms + 60000 - nowMs);
    if (remaining + points <= 60) break;
  }

  return { allowed, charged, nextState: s, bypass: bypass && !normal ? (charged ? 'charged' : 'overflow') : undefined,
    waitMs: Math.max(1, Math.min(Math.max(deficitMs, capMs), batch && age < 20000 ? 20000 - age : Infinity)) };
}

function writeGhPointsAtomic(path, state) {
  const temp = `${path}.tmp-${process.pid}-${randomUUID()}`;
  try { writeFileSync(temp, JSON.stringify(state) + '\n', { encoding: 'utf8', flag: 'wx' }); renameSync(temp, path); }
  finally { try { unlinkSync(temp); } catch { /* renamed or never created */ } }
}
function readGhPointsJson(path) { try { return JSON.parse(readFileSync(path, 'utf8')); } catch { return null; } }
const validLegacyPoints = s => s && Number.isFinite(s.windowStartMs) && Number.isFinite(s.spent) && s.spent >= 0;

/** Same mutex as old builds; pendingLegacy journals a charge before either ledger can authorize another call.
 * The separate second argument is a test-only evidence seam; production wrappers never forward it. */
export function acquireGhPointsSync({
  lockRoot, points = 1, budgetPerMin = DEFAULT_GH_POINTS_BUDGET_PER_MIN, owner, pid = process.pid,
  now = () => Date.now(), sleep = sleepSyncMs, pollMs = DEFAULT_ACQUIRE_POLL_MS,
  timeoutMs = DEFAULT_ACQUIRE_TIMEOUT_MS, windowMs = GH_POINTS_WINDOW_MS,
  pointClass = 'standard', reserved = false, env = process.env, pointsAlgorithm, toolFile,
  jitter = Math.random, isPidAlive = ghPidAlive, afterBucketWrite,
}, { testOnlyAdoptionCheck } = {}) {
  if (!validGhPoints(points) || !Number.isFinite(budgetPerMin) || budgetPerMin <= 0)
    return { ok: false, closed: true, reason: 'invalid-cost', timedOut: true, waitedMs: 0 };
  mkdirSync(lockRoot, { recursive: true });
  const startedAt = now(), batch = pointClass === 'batch', closed = batch || reserved;
  const deadlineMs = Math.min(timeoutMs, batch ? 60000 : 120000);
  const bucketPath = join(lockRoot, 'points-bucket-state.json'), legacyPath = ghPointsBudgetStatePath(lockRoot);
  const log = entry => recordGhCallLogEntry(ghThrottleLogPath(lockRoot), { op: 'points-budget', class: pointClass, ...entry });
  let provenance;
  for (;;) {
    const nowMs = now(), waitedMs = Math.max(0, nowMs - startedAt), expired = waitedMs >= deadlineMs;
    const settings = resolveGhPointsSettings(env, { toolFile });
    const algorithm = pointsAlgorithm ?? settings.pointsAlgorithm;
    // Ancestry can invoke local git; never hold the shared ledger mutex across that work.
    let adopted = false;
    if (algorithm === 'bucket') try { adopted = (testOnlyAdoptionCheck ? testOnlyAdoptionCheck(settings.pointsBucketAdoption)
      : ghPointsBucketAdopted(settings.pointsBucketAdoption, { env })) === true; } catch { /* unknown retains compat */ }
    const currentProvenance = JSON.stringify([algorithm, settings.source]);
    if (provenance !== currentProvenance) { recordGhCallLogEntry(join(lockRoot, 'points-admission-settings.jsonl'), { outcome: 'points_settings', pointsAlgorithm: algorithm,
      pointsClasses: settings.pointsClasses, source: settings.source }); provenance = currentProvenance; }
    const locked = reserve(lockRoot, POINTS_BUDGET_LOCK_KEY, owner, nowMs, new Date(nowMs).toISOString(), pid,
      entry => ghPidAlive(entry.pid) ? 'alive' : 'dead', POINTS_BUDGET_LOCK_LEASE_MINUTES);
    let decision;
    if (locked.ok) {
      try {
        if (algorithm === 'window') {
          decision = decideGhPointsSpend({ state: readGhPointsBudgetState(lockRoot), points, nowMs, budgetPerMin, windowMs });
          if (decision.allowed) { writeGhPointsAtomic(legacyPath, decision.nextState); return { ok: true, waitedMs, timedOut: false }; }
        } else {
          let s = readGhPointsJson(bucketPath), legacy = readGhPointsJson(legacyPath);
          // A never-written bucket is a first start: full bucket (compat still checks the legacy window).
          // Only an existing but unreadable/invalid file is conservative (-60 tokens, batch cap full).
          if (s == null && !existsSync(bucketPath)) s = { ...resetGhBucket(nowMs), tokens: 60, batchLog: [] };
          else if (!bucketStateValid(s)) { s = resetGhBucket(nowMs); log({ outcome: 'points_state_reset' }); }
          const conservativeLegacy = () => {
            // Recovery is unknown spend, never a charge attributable to this bucket build.
            s.legacyChargedByNew = 0;
            // Clear attribution durably first: a crash after the legacy rename must stay in compat.
            writeGhPointsAtomic(bucketPath, s);
            return { windowStartMs: nowMs, spent: budgetPerMin };
          };
          if (s.pendingLegacy) {
            // A crash may precede OR follow the legacy rename. Max, never add, makes repair idempotent.
            const pending = s.pendingLegacy;
            if (!validLegacyPoints(pending)) { s = resetGhBucket(nowMs); legacy = conservativeLegacy(); }
            else if (!validLegacyPoints(legacy)) {
              // An absent ledger is an interrupted first write. An existing invalid ledger is full,
              // even if its journal is old: never coerce bad spent values or serialize NaN as null.
              legacy = existsSync(legacyPath) ? conservativeLegacy() : { ...pending };
            } else if (legacy.windowStartMs === pending.windowStartMs)
              legacy = { windowStartMs: pending.windowStartMs, spent: Math.max(legacy.spent, pending.spent) };
            else legacy = conservativeLegacy();
            writeGhPointsAtomic(legacyPath, legacy);
            delete s.pendingLegacy;
          }
          const legacyCorrupt = !validLegacyPoints(legacy) && existsSync(legacyPath);
          if (legacyCorrupt) {
            legacy = conservativeLegacy();
            // Persist once even when admission is refused, so retries share an expiring window.
            writeGhPointsAtomic(legacyPath, legacy);
          }
          const oldSpend = legacyCorrupt || (validLegacyPoints(legacy) && legacy.spent > 0
            && (legacy.windowStartMs !== s.legacyWindowStartMs || legacy.spent > s.legacyChargedByNew));
          const mode = !oldSpend && adopted ? 'bucket' : 'compat';
          if (s.mode !== mode) log({ outcome: 'points_mode', mode, reason: oldSpend ? 'old-spend' : 'adoption' });
          s.mode = mode;
          const legacyDecision = decideGhPointsSpend({ state: legacy, points, nowMs, budgetPerMin, windowMs });
          decision = decideGhBucketSpend({ state: s, points, pointClass, nowMs, budgetPerMin, owner, pid,
            startedAt, isPidAlive, bypass: expired && !closed,
            eligible: (!closed || !expired || waitedMs === 0) && (mode === 'bucket' || legacyDecision.allowed) });
          const admitted = decision.allowed;
          let next = decision.nextState;
          if (!admitted && expired) next.tickets = next.tickets.filter(t => t.owner !== owner);
          if (admitted) {
            const start = legacyDecision.nextState.windowStartMs;
            const spent = legacyDecision.nextState.spent + (legacyDecision.allowed ? 0 : points);
            next.legacyChargedByNew = (start === s.legacyWindowStartMs ? s.legacyChargedByNew : 0) + points;
            next.legacyWindowStartMs = start;
            next.pendingLegacy = { windowStartMs: start, spent };
            writeGhPointsAtomic(bucketPath, next);
            afterBucketWrite?.();
            writeGhPointsAtomic(legacyPath, next.pendingLegacy);
            delete next.pendingLegacy;
          }
          writeGhPointsAtomic(bucketPath, next);
          if (admitted) {
            if (decision.bypass) log({ outcome: decision.bypass === 'charged' ? 'points_bypass' : 'points_bypass_overflow', reason: 'timeout', points });
            return { ok: true, waitedMs, timedOut: expired, bypass: decision.bypass };
          }
          decision = { allowed: false, waitMs: Math.min(Math.max(decision.waitMs, mode === 'compat' && !legacyDecision.allowed ? legacyDecision.waitMs : 0), batch && waitedMs < 20000 ? 20000 - waitedMs : Infinity) };
        }
      } finally { releaseLockDir(lockRoot, POINTS_BUDGET_LOCK_KEY); }
    }
    if (expired) {
      if (algorithm === 'window') return { ok: false, waitedMs, timedOut: true }; // legacy shape, unchanged
      if (closed) return { ok: false, closed, waitedMs, timedOut: true };
      log({ outcome: 'points_bypass_uncharged', reason: 'lock-timeout', points });
      return { ok: true, waitedMs, timedOut: true, bypass: 'uncharged' };
    }
    sleep(Math.min(Math.max(1, deadlineMs - waitedMs), Math.min(pollMs, Math.max(1, decision?.waitMs ?? pollMs)) + Math.floor(jitter() * 100)));
  }
}

// ── the per-minute WRITE budget (#gh-write-burst) — a SEPARATE gate over MUTATIONS only, never a read ─────────

/** Where the write-budget window state lives — a sibling of the points-budget state file, own lock key, so a
 *  write-budget wait never blocks (or is blocked by) an ordinary read's points-budget accounting. */
export function ghWriteBudgetStatePath(lockRoot) {
  return join(lockRoot, WRITE_BUDGET_STATE_FILENAME);
}

function readGhWriteBudgetState(lockRoot) {
  try {
    const parsed = JSON.parse(readFileSync(ghWriteBudgetStatePath(lockRoot), 'utf8'));
    if (parsed && typeof parsed === 'object' && Number.isFinite(parsed.windowStartMs) && parsed.windowStartMs >= 0 && Number.isFinite(parsed.spent) && parsed.spent >= 0) return { state: parsed };
  } catch (error) {
    return error.code === 'ENOENT' ? { state: null } : { unreadable: error.code || 'invalid' };
  }
  return { unreadable: 'invalid' };
}

function writeGhWriteBudgetState(lockRoot, state) {
  writeFileSync(ghWriteBudgetStatePath(lockRoot), JSON.stringify(state) + '\n', 'utf8');
}

/**
 * Cross-process-safe WRITE-budget gate — the IDENTICAL fixed-window token-bucket shape as {@link
 * acquireGhPointsSync} (reusing its pure decision core, {@link decideGhPointsSpend}, unchanged: a spend
 * decision is a spend decision regardless of which ledger it is checked against), over its OWN state file and
 * lock key so exhausting the write budget never blocks a read and vice versa. A caller QUEUES here (spins,
 * bounded, injectable `sleep`/`now` for tests) rather than firing — the #gh-write-burst fix's whole point:
 * a write past budget waits for the window instead of hammering GitHub. A timed-out write is throttled
 * by default (card 308), unless the caller explicitly opts into ungated execution. Cost is always 1 per call (write calls are not weighted by REST points —
 * unlike the points budget, this ledger counts MUTATIONS, not spend).
 * Only valid state or ENOENT admits writes. Bad state persists a full window; an unwritable reset
 * returns throttled without throwing. Retry after the window, or explicitly opt into ungated execution.
 */
export function acquireGhWriteBudgetSync({
  lockRoot, budgetPerMin, owner, pid = process.pid,
  now = () => Date.now(), sleep = sleepSyncMs, pollMs = DEFAULT_ACQUIRE_POLL_MS,
  timeoutMs = DEFAULT_ACQUIRE_TIMEOUT_MS, windowMs = GH_POINTS_WINDOW_MS,
}) {
  mkdirSync(lockRoot, { recursive: true });
  const startedAt = now();
  for (;;) {
    const nowMs = now();
    const nowIso = new Date(nowMs).toISOString();
    const locked = reserve(lockRoot, WRITE_BUDGET_LOCK_KEY, owner, nowMs, nowIso, pid, 'unknown', POINTS_BUDGET_LOCK_LEASE_MINUTES);
    let decision = null;
    if (locked.ok) {
      try {
        let { state, unreadable } = readGhWriteBudgetState(lockRoot);
        if (unreadable) {
          recordGhCallLogEntry(ghThrottleLogPath(lockRoot), { op: 'write-budget', outcome: 'write_state_reset', reason: unreadable });
          state = { windowStartMs: nowMs, spent: budgetPerMin };
          try { writeGhPointsAtomic(ghWriteBudgetStatePath(lockRoot), state); }
          catch { return { ok: false, timedOut: true, waitedMs: nowMs - startedAt, reason: 'write-state-unwritable' }; }
        }
        decision = decideGhPointsSpend({ state, points: 1, nowMs, budgetPerMin, windowMs });
        if (decision.allowed) writeGhWriteBudgetState(lockRoot, decision.nextState);
      } finally {
        releaseLockDir(lockRoot, WRITE_BUDGET_LOCK_KEY);
      }
    }
    if (decision && decision.allowed) return { ok: true, waitedMs: nowMs - startedAt, timedOut: false };
    if (nowMs - startedAt >= timeoutMs) return { ok: false, waitedMs: nowMs - startedAt, timedOut: true };
    sleep(decision ? Math.min(pollMs, Math.max(1, decision.waitMs)) : pollMs);
  }
}

// ── the SHARED primary-budget backoff (#gh-graphql-budget) — one exhausted call backs EVERYONE off ──────────────
//
// Live 2026-09-27 04:31-05:20Z: the App installation's GraphQL budget (6100 points/hour) hit 0 and every caller
// kept retrying on its OWN guessed backoff (2s, 4s, 8s, 16s — `retry_exhausted` x21 for the drain's `pr list`
// alone), none of which can succeed before the hourly reset: GitHub answers "API rate limit ALREADY exceeded"
// until then. A PRIMARY exhaustion is a fact about the whole identity's bucket, not about one call — so the first
// caller to see it records the bucket's real reset time (read from the in-band GraphQL `rateLimit` field — NOT
// the REST `/rate_limit` endpoint, whose `graphql` entry reported 6059/6100 remaining at the same moment the
// GraphQL bucket itself said 0/6100, with a different reset: a separate, non-authoritative window) and every
// later call on that identity+resource fails FAST, without touching the network, until then.

/** Fallback block length when the reset time cannot be read (the probe itself failed). */
export const DEFAULT_BUDGET_BLOCK_FALLBACK_MS = 5 * 60_000;
/** Ceiling on any recorded block — a primary window is an hour; a bogus reset must never park the fleet longer. */
export const MAX_BUDGET_BLOCK_MS = 65 * 60_000;

/**
 * Is `text` GitHub's PRIMARY (hourly budget) exhaustion — never the secondary/abuse limit, which clears in
 * seconds and keeps its own retry path — and for which resource? PURE.
 * @param {string|null|undefined} text
 * @returns {'graphql'|'core'|null}
 */
export function primaryExhaustedResource(text) {
  const s = String(text ?? '');
  if (/secondary rate limit|abuse detection/i.test(s)) return null;
  if (!/API rate limit (already )?exceeded/i.test(s)) return null;
  return /GraphQL:/i.test(s) ? 'graphql' : 'core';
}

/** A non-secret bucket label: bound installation ID, Actions repository, unknown installation (`app`),
 *  a hash for personal tokens, or `default` for gh's own stored login. */
export function ghAuthIdentity(env = process.env) {
  const token = String((env && (env.GH_TOKEN || env.GITHUB_TOKEN)) || '');
  if (!token) return 'default';
  if (token.startsWith('ghs_')) {
    const hash = createHash('sha256').update(token).digest('hex');
    if (env.WE_GH_AUTH_TOKEN_HASH === hash && /^\d+$/.test(env.WE_GH_AUTH_INSTALLATION || '')) {
      return `app-installation-${env.WE_GH_AUTH_INSTALLATION}`;
    }
    if (env.GITHUB_ACTIONS === 'true' && token === env.GITHUB_TOKEN && /^[\w.-]+\/[\w.-]+$/.test(env.GITHUB_REPOSITORY || '')) {
      return `actions-${env.GITHUB_REPOSITORY}`;
    }
    return 'app'; // legacy/unknown installation, never inferred from configured App credentials
  }
  return `t-${createHash('sha256').update(token).digest('hex').slice(0, 12)}`;
}

/** The first line `we:scripts/lib/gh-app-shim.mjs` writes into every generated `gh` shim. */
const WE_GH_SHIM_MARKER = 'AUTO-GENERATED by we:scripts/lib/gh-app-shim.mjs';
const shimProbeCache = new Map();
/**
 * Does `bin` (a bare name resolved on `env.PATH`, or a path) run the WE App shim? The shim chooses the credential
 * per call, so a caller without its own token cannot label the bucket (see runGhSync's `shimRouted`). Reads at most
 * 512 bytes once per resolved file per process. Never throws: anything unreadable is "not a shim" (the old gate).
 * `fresh` is the cache's stricter auth check: follow executable PATH candidates, re-read the marker, and treat
 * an unknown/unreadable executable as a possible shim, so it cannot authorize a cache hit.
 */
export function ghBinIsWeShim(bin = 'gh', env = process.env, { fresh = false } = {}) {
  try {
    let file = null;
    if (String(bin).includes('/')) file = String(bin);
    else {
      for (const dir of String((env && env.PATH) || '').split(delimiter)) {
        if (!dir) continue;
        const candidate = join(dir, bin);
        if (fresh) {
          try { if (!statSync(candidate).isFile()) continue; accessSync(candidate, constants.X_OK); }
          catch { continue; }
        } else if (!existsSync(candidate)) continue;
        file = candidate; break;
      }
    }
    if (!file) return fresh;
    if (!fresh && shimProbeCache.has(file)) return shimProbeCache.get(file);
    const fd = openSync(file, 'r');
    let head = '';
    try { const buf = Buffer.alloc(512); head = buf.subarray(0, readSync(fd, buf, 0, 512, 0)).toString('utf8'); } finally { closeSync(fd); }
    const yes = head.includes(WE_GH_SHIM_MARKER);
    if (!fresh) shimProbeCache.set(file, yes);
    return yes;
  } catch {
    return fresh;
  }
}

/** Allowlisted, non-secret provenance for the effective child credential. */
export function ghAuthProvenance(env = process.env) {
  const id = ghAuthIdentity(env);
  if (id.startsWith('app-installation-')) return { kind: 'installation', installationId: id.slice(17),
    source: ['mint', 'cache'].includes(env.WE_GH_AUTH_SOURCE) ? env.WE_GH_AUTH_SOURCE : 'inherited' };
  if (id.startsWith('actions-')) return { kind: 'actions', repository: id.slice(8) };
  if (id === 'app') return { kind: 'installation', installationId: null, source: 'unknown' };
  return { kind: id === 'default' ? 'stored-login' : 'personal-token' };
}

/** Env keys that, per `gh`'s own documented precedence, make `gh auth token` echo back an EXPLICIT env token
 *  instead of reading the operator's stored CLI login — stripped before the real-gh shell-out below, or it
 *  would just hand back whatever token this process already has (typically the App token) instead of the
 *  operator's own personal one. */
const GH_TOKEN_ENV_KEYS = ['GH_TOKEN', 'GITHUB_TOKEN'];

let personalTokenCache; // undefined = not yet resolved this process; a resolved value (incl. null) is cached
/** Test seam: re-arm {@link personalGhToken}'s per-process cache. @test-only-export-ok */
export function resetPersonalGhTokenCacheForTest() { personalTokenCache = undefined; }

/**
 * The operator's OWN `gh` CLI login token (we:backlog/xhcgdce) — read straight from `gh`'s local credential
 * store via the REAL `gh` binary (`bin`, resolved the same way {@link runGhCliPassthrough} already resolves
 * the real binary — see {@link parseThrottleEnvBin} — so this can never recurse back through the App shim
 * that shadows a bare `gh` on `PATH`), with {@link GH_TOKEN_ENV_KEYS} stripped from that ONE child's env
 * first.
 *
 * NEVER THROWS, NEVER LOGS THE TOKEN. Any failure (gh missing, not logged in, empty output) resolves to
 * `null` so a caller can fall back to the shared App identity transparently — the "missing personal token"
 * half of this card's stated fallback contract. Cached for the lifetime of THIS process (one real, local,
 * no-network `gh auth token` shell-out per process, not per `gh` call).
 * @param {{bin?:string, exec?:Function}} [o]
 * @returns {string|null}
 */
export function personalGhToken({ bin = 'gh', exec = execFileSync } = {}) {
  if (personalTokenCache !== undefined) return personalTokenCache;
  let token = null;
  try {
    const cleanEnv = { ...process.env };
    for (const k of GH_TOKEN_ENV_KEYS) delete cleanEnv[k];
    const out = exec(bin, ['auth', 'token'], { env: cleanEnv, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    const trimmed = String(out == null ? '' : out).trim();
    token = trimmed || null;
  } catch {
    token = null;
  }
  personalTokenCache = token;
  return token;
}

/**
 * Is `text` shaped like GitHub rejecting a TOKEN (not a rate limit)? The SAME regex
 * `~/.claude/github-app-token/gh-shim/gh`'s generated shim already uses for its own App-token fallback
 * (`looksLikeAppTokenAuthFailure`), named here rather than re-derived so the two can never drift into
 * different opinions about what "the token itself is bad" looks like. Used by {@link runGhCliPassthrough} to
 * fall back from a REJECTED personal token to the App identity — the "invalid personal token" half of this
 * card's fallback contract (a MISSING token is handled earlier, by {@link personalGhToken} simply returning
 * `null`, so this is never reached for that case).
 * @param {string|null|undefined} text
 * @returns {boolean}
 */
export function looksLikeGhAuthFailure(text) {
  const s = String(text ?? '');
  return /HTTP 401/.test(s) || /Bad credentials/i.test(s);
}

/**
 * Is `text` the personal identity being unable to SERVE a read — HTTP 404 (repo/resource invisible to the
 * personal login) or an HTTP 403 that is NOT a rate limit (SSO/SAML, no access)? The personal identity is only
 * a BONUS bucket, so such a read takes the same once-only App fallback as a rejected token (what the App path
 * did before routing was enabled). A rate-limit 403 is excluded: it keeps its own budget path.
 * @param {string|null|undefined} text
 * @returns {boolean}
 */
export function looksLikePersonalAccessDenial(text) {
  const s = String(text ?? '');
  if (isRateLimitShaped(s)) return false;
  return /HTTP 404/.test(s) || /HTTP 403/.test(s);
}

/**
 * Env kill-switch / opt-in for routing a classified read onto the operator's personal identity (see
 * {@link runGhCliPassthrough}) — OFF BY DEFAULT. Unlike this module's other `WE_GH_THROTTLE_*` tuning (which
 * only adjusts an already-active behavior), this changes WHICH GitHub account a call authenticates as, so it
 * stays inert until explicitly turned on (`WE_GH_THROTTLE_PERSONAL_ROUTE=1`) — every existing caller/test, and
 * every host that has not opted in, sees byte-identical behavior to before this card landed.
 *
 * SCOPE (TOLERATED, not endorsed): opting in routes reads of ANY repo/search the operator's personal login can
 * reach onto that login — routing is not pinned to `-R/--repo` or the App's installation repos. The opt-in is
 * the only guard; tightening it is a tracked follow-up (pinned by a test so the change is a visible diff).
 *
 * GATED BY THE `github.auth` POLICY (operator ruling 2026-10-09 ~21:20 ET, `we:scripts/lib/github-auth-policy.mjs`):
 * daemons use the App by default, so the env flag alone no longer turns the route on — the policy must also allow
 * the `reads` personal exception (or be `auth: personal`). A plist that still carries the flag stays on the App.
 * @param {NodeJS.ProcessEnv} env
 * @param {{policy?:{auth:string, personalExceptions:object}}} [o] - injected policy (tests); default reads the live one
 * @returns {boolean}
 */
export function resolvePersonalRouteEnabled(env = process.env, { policy } = {}) {
  const v = String((env && env.WE_GH_THROTTLE_PERSONAL_ROUTE) ?? '').trim().toLowerCase();
  if (!(v === '1' || v === 'true' || v === 'on' || v === 'yes')) return false;
  return personalAllowed(policy ?? readGithubAuthPolicy({ env: env ?? {} }), 'reads');
}

/** Shared read routing for both execution paths (including execFileSyncThrottled via runGhSync).
 * Eligibility uses the child's original credential; the switch uses the throttle configuration.
 * Never mutate the caller's env or log a credential. Explicit personal credentials stay untouched.
 */
function resolveGhPersonalRoute(args, { env, throttle, bin, configEnv = env, layerProcessEnv = true }) {
  const enabled = throttle.personalRoute != null ? !!throttle.personalRoute : resolvePersonalRouteEnabled(configEnv);
  const originalIdentity = ghAuthIdentity(env);
  if (!enabled || !classifyGhRead(args) || !(originalIdentity === 'app' || originalIdentity.startsWith('app-installation-') || originalIdentity === 'default')) {
    return { callEnv: env, usedPersonalToken: false };
  }
  const personal = throttle.personalToken !== undefined ? throttle.personalToken : personalGhToken({ bin, exec: throttle.personalTokenExec });
  if (!personal) return { callEnv: env, usedPersonalToken: false };
  // Preserve PATH/HOME when a passthrough caller supplied a partial throttle.env. An explicit child env
  // (`layerProcessEnv: false`) stays exactly as narrow as the caller made it — only the token is swapped.
  const callEnv = { ...(layerProcessEnv ? process.env : {}), ...env, GH_TOKEN: personal };
  delete callEnv.GITHUB_TOKEN;
  return { callEnv, usedPersonalToken: true };
}

export function budgetBlockPath(lockRoot, identity, resource) {
  return join(lockRoot, `budget-block-${String(identity).replace(/[^A-Za-z0-9_-]/g, '_')}-${resource}.json`);
}

/** The active block for identity+resource at `nowMs`, or null (absent, corrupt, or already past). Never throws. */
export function readBudgetBlock(lockRoot, identity, resource, nowMs = Date.now()) {
  try {
    const b = JSON.parse(readFileSync(budgetBlockPath(lockRoot, identity, resource), 'utf8'));
    return Number.isFinite(b?.untilMs) && b.untilMs > nowMs ? b : null;
  } catch {
    return null;
  }
}

/** Record a block (best-effort, never throws). `untilMs` is clamped to (now, now + MAX_BUDGET_BLOCK_MS]. */
export function writeBudgetBlock(lockRoot, identity, resource, { untilMs, nowMs = Date.now(), source = 'probe', op = null, caller = null } = {}) {
  const until = Math.min(nowMs + MAX_BUDGET_BLOCK_MS, Number.isFinite(untilMs) && untilMs > nowMs ? untilMs : nowMs + DEFAULT_BUDGET_BLOCK_FALLBACK_MS);
  const rec = { identity, resource, untilMs: until, until: new Date(until).toISOString(), detectedAt: new Date(nowMs).toISOString(), source, op, caller };
  try { mkdirSync(lockRoot, { recursive: true }); writeFileSync(budgetBlockPath(lockRoot, identity, resource), JSON.stringify(rec) + '\n', 'utf8'); } catch { /* best-effort */ }
  return rec;
}

/** The argv that reads the bucket's REAL remaining+reset (the GraphQL `rateLimit` field answers even at 0). */
export function budgetProbeArgs(resource) {
  return resource === 'graphql'
    ? ['api', 'graphql', '-f', 'query=query{rateLimit{limit remaining resetAt}}']
    : ['api', 'rate_limit', '--jq', '.resources.core'];
}

/** Parse a {@link budgetProbeArgs} response → `{remaining, resetMs}` or null. PURE. */
export function parseBudgetProbe(resource, stdout) {
  try {
    const j = JSON.parse(String(stdout ?? ''));
    if (resource === 'graphql') {
      const rl = j?.data?.rateLimit;
      return rl && typeof rl.remaining === 'number' ? { remaining: rl.remaining, resetMs: Date.parse(rl.resetAt) } : null;
    }
    return typeof j?.remaining === 'number' ? { remaining: j.remaining, resetMs: Number(j.reset) * 1000 } : null;
  } catch {
    return null;
  }
}

/** The one-line stderr a budget-blocked call returns instead of calling GitHub — still rate-limit shaped, so
 *  every existing classifier (`isRateLimitShaped`, the drain's gh-error text) reads it exactly as before. */
export function budgetBlockedMessage(block) {
  return `gh-throttle: GitHub ${block.resource} API rate limit exceeded for this identity — shared backoff until ${block.until}, call not sent (#gh-graphql-budget)\n`;
}

/** Resolve `untilMs` for a primary exhaustion: GitHub's own reset header when the failure carried one, else the
 *  probe. Returns null when the probe shows budget left (the exhaustion already cleared → no block). */
function resolveBudgetBlockUntil({ headers, resource, probe }) {
  const signal = classifyRateLimitSignal(headers);
  if (signal.kind === 'primary' && Number.isFinite(signal.resetEpochSec)) return { untilMs: signal.resetEpochSec * 1000, source: 'header' };
  let parsed = null;
  try { parsed = parseBudgetProbe(resource, probe(budgetProbeArgs(resource))); } catch { parsed = null; }
  if (parsed && parsed.remaining > 0) return null;
  if (parsed && Number.isFinite(parsed.resetMs)) return { untilMs: parsed.resetMs, source: 'probe' };
  return { untilMs: NaN, source: 'fallback' };
}

// ── call-volume / exhausted-retry recording (#3670) ────────────────────────────────────────────────────────

/**
 * Append one line to the sidecar call log (`calls.jsonl`) — best-effort, mirrors `recordGhThrottleMetric`'s
 * own discipline: a logging failure must never turn a working `gh` call into a broken one, so this never
 * throws past the call. `outcome` is `'call'` for every attempt (success or failure alike — the point is
 * VOLUME, not just failures) or `'retry_exhausted'` for the one extra line appended when a rate-limit-shaped
 * failure gives up after `maxAttempts`.
 * #gh-write-burst — `caller` (see {@link deriveGhCaller}) and `w` (whether {@link classifyGhWrite} classified
 * this call as a mutation) are recorded on every line so the NEXT burst is attributable and its write-share
 * visible directly from `calls.jsonl`, without the multi-log/multi-transcript correlation this incident needed.
 * @param {string} logPath
 * @param {{op:string, attempt:number, points:number, outcome:('call'|'retry_exhausted'|'fail_open'), ok?:boolean, caller?:string, w?:boolean}} entry
 */
/**
 * A concurrency-slot acquire that TIMED OUT used to proceed ungated with no trace at all — the 2026-10-07 stall
 * cost every gh call on the host 2 minutes and nothing said so. The explicit `ungated` opt-out records a
 * `slot_timeout` line and warning here; the default refusal records `slot_throttled` instead (card 308).
 */
export function noteSlotTimeout(logPath, acq, entry, warn) {
  if (!acq || !acq.timedOut) return false;
  recordGhCallLogEntry(logPath, { ...entry, points: 0, outcome: 'slot_timeout', waitedMs: acq.waitedMs ?? null, holders: (acq.holders ?? []).map(sanitizeGhHolder) });
  const msg = `gh-throttle: waited ${Math.round((acq.waitedMs ?? 0) / 1000)}s for a gh concurrency slot (pool full) — running this call ungated; holders: ${ghHoldersSummary(acq.holders)}`;
  try { (warn || ((m) => process.stderr.write(m + '\n')))(msg); } catch { /* best-effort */ }
  return true;
}

/** Card 308: refuse a timed-out slot before entering the subprocess retry loop. */
function slotTimeoutMessage(logPath, acq, entry, settings, waitClass, warn, pick) {
  if (!acq?.timedOut) return null;
  if (settings.onSlotTimeout === 'ungated') {
    noteSlotTimeout(logPath, acq, entry, warn);
    return null;
  }
  const waitedMs = acq.waitedMs ?? 0;
  const waitFrom = pick ? { waitMs: pick.waitMs, waitSource: `${pick.key}:${pick.source}` } : {};
  recordGhCallLogEntry(logPath, { ...entry, points: 0, outcome: 'slot_throttled', waitedMs, class: waitClass, ...waitFrom });
  const message = `gh-throttle: throttled — no gh slot within ${waitedMs / 1000}s (class=${waitClass}); retry next tick\n`;
  try { (warn || (m => process.stderr.write(m)))(message); } catch { /* best-effort */ }
  return message;
}

/** gh-budget-burn: the call log had grown to 640 MB with no rotation. Past this size it is renamed to
 *  `<log>.1` (one generation kept, the previous `.1` replaced) and a `log_rotated` line opens the new file.
 *  Env `WE_GH_CALL_LOG_MAX_BYTES` (>= 1 MiB) overrides; readers (gh-spend's cursor) already treat a new inode
 *  as a rotation and restart from byte 0. */
export const DEFAULT_GH_CALL_LOG_MAX_BYTES = 64 * 1024 * 1024;
export function resolveGhCallLogMaxBytes(env = process.env) {
  const n = Number(env.WE_GH_CALL_LOG_MAX_BYTES);
  return Number.isFinite(n) && n >= 1024 * 1024 ? Math.floor(n) : DEFAULT_GH_CALL_LOG_MAX_BYTES;
}

/** Rotate `logPath` when it exceeds `maxBytes`. Best-effort, never throws; returns true when it rotated. */
export function rotateGhCallLogIfLarge(logPath, { maxBytes = resolveGhCallLogMaxBytes(), nowIso = new Date().toISOString() } = {}) {
  try {
    const size = statSync(logPath).size;
    if (size <= maxBytes) return false;
    renameSync(logPath, `${logPath}.1`);
    appendFileSync(logPath, JSON.stringify({ ts: nowIso, outcome: 'log_rotated', rotatedBytes: size, maxBytes, kept: `${basename(logPath)}.1` }) + '\n', 'utf8');
    return true;
  } catch {
    return false; // missing log, or another process rotated first
  }
}

// ── truncated-JSON retry (live 2026-10-10, wev-fix-daemon) ───────────────────────────────────────────────────
// The reconcile smoke's `gh pr list … --json …,files,comments,statusCheckRollup` failed ~1 in 3 under load with
// gh's own `unexpected end of JSON input` (GitHub cut the response off). Nothing retried it, so the smoke rejected
// main, every overlay and the fix alike. A READ (classifyGhRead's conservative allowlist; never a write) whose gh
// failure is a JSON-parse of a cut-off response is retried `retries` times after `backoffMs`, each logged as an
// `outcome:'retry'` line with its reason. Policy `ghJsonParseRetry` (platform / env over standard).
export const GH_JSON_PARSE_FAILURE_PATTERNS = Object.freeze([
  /unexpected end of JSON input/i,
  /invalid character '.{1,4}' looking for beginning of value/i,
]);
export const GH_JSON_RETRY_STANDARD = Object.freeze({ retries: 1, backoffMs: 2000 });
/** @returns {{retries:number, backoffMs:number, source:Record<string,string>}} */
export function resolveGhJsonParseRetry(env = process.env) {
  const int = (k) => { const v = env?.[k]; const n = Number(v); return v != null && v !== '' && Number.isInteger(n) && n >= 0 ? n : undefined; };
  try {
    const r = cascadePolicy('ghJsonParseRetry', undefined, {
      env, standard: GH_JSON_RETRY_STANDARD,
      envValues: { retries: int('WE_GH_JSON_RETRIES'), backoffMs: int('WE_GH_JSON_RETRY_BACKOFF_MS') },
      valid: { retries: (n) => Number.isInteger(n) && n >= 0 && n <= 5, backoffMs: (n) => Number.isInteger(n) && n >= 0 && n <= 60_000 },
    });
    return { ...GH_JSON_RETRY_STANDARD, ...(r.value || {}), source: r.sources || {} };
  } catch { return { ...GH_JSON_RETRY_STANDARD, source: {} }; }
}
// Live 2026-10-10 23:31Z: the same heavy read also came back `HTTP 504: 504 Gateway Timeout (…/graphql)` — GitHub
// gave up on the query. Gateway/availability errors and GraphQL's own "may be the result of a timeout" are
// transient server faults; a plain 500 is not assumed transient.
export const GH_TRANSIENT_SERVER_PATTERNS = Object.freeze([
  /HTTP 50[234]\b/,
  /\b50[234] (Bad Gateway|Service Unavailable|Gateway Timeout)\b/i,
  /GraphQL: Something went wrong while executing your query/i,
]);
/** PURE: why this failed READ may be retried (`'truncated-json'` | `'server-5xx'`), or null. Never a write. */
export function ghTransientRetryReason(args, text) {
  if (!classifyGhRead(args)) return null;
  const s = String(text ?? '');
  if (GH_JSON_PARSE_FAILURE_PATTERNS.some((re) => re.test(s))) return 'truncated-json';
  if (GH_TRANSIENT_SERVER_PATTERNS.some((re) => re.test(s))) return 'server-5xx';
  return null;
}
/** PURE: may this failed call be retried as a transient read failure? */
export function isRetryableGhJsonFailure(args, text) {
  return ghTransientRetryReason(args, text) !== null;
}

// ── wait log (R795): one small JSONL line per throttled call, to attribute `freeze-read: deadline` misses to
// slot waits. Records ONLY the low-cardinality op label (ghOpLabel of the argv, never throttle.op or args), so no
// token-bearing argument can reach it. Append-only, rotated to `<log>.1` past 5 MB, and a failure never fails a call.
export const GH_WAITLOG_FILENAME = 'gh-waitlog.jsonl';
export const GH_WAITLOG_MAX_BYTES = 5 * 1024 * 1024;
/** Caller label for the wait log: keeps only a short identifier-shaped label, so a credential that ended up in
 *  `GH_CALLER`/`throttle.caller` can never reach the log. */
export function ghWaitLogCaller(caller) {
  const s = String(caller ?? '').slice(0, 200);
  if (/(?:gh[pousr]_|github_pat_)/i.test(s) || /[A-Za-z0-9+/_=-]{32,}/.test(s) || !/^[A-Za-z0-9._:@/-]{1,80}$/.test(s)) return 'redacted';
  return s;
}
export function recordGhWaitLogEntry(logPath, entry) {
  try {
    let size = 0;
    try { size = statSync(logPath).size; } catch { /* missing log */ }
    if (size > GH_WAITLOG_MAX_BYTES) {
      try { renameSync(logPath, `${logPath}.1`); } catch { return; } // cannot rotate: drop the line, never grow past the cap
    }
    appendFileSync(logPath, JSON.stringify(entry) + '\n', 'utf8');
  } catch {
    /* best-effort — logging must never fail the call */
  }
}

export function recordGhCallLogEntry(logPath, entry) {
  try {
    rotateGhCallLogIfLarge(logPath);
    appendFileSync(logPath, JSON.stringify({ ts: new Date().toISOString(), ...entry }) + '\n', 'utf8');
  } catch {
    /* best-effort — see docblock */
  }
}

// ── the transparent, importable, drop-in replacement for `execFileSync('gh', args, opts)` ───────────────────

export const WE_GH_READ_MEMO_DIR = 'WE_GH_READ_MEMO_DIR';

function ghReadMemoContext(execOpts, throttle, env) {
  // The executor inherits process.env unless opts.env is explicit; throttle.env configures gates only.
  const childEnv = execOpts.env || process.env;
  const cwd = resolve(execOpts.cwd || process.cwd());
  const bin = throttle.bin || 'gh';
  const probeBin = bin.includes('/') ? resolve(cwd, bin) : bin;
  const probeEnv = { ...childEnv, PATH: (childEnv.PATH || '').split(delimiter).map(path => resolve(cwd, path)).join(delimiter) };
  // The App shim can choose a credential from its caller map even when a token was supplied.
  const callerSelectsAuth = (!bin.includes('/') && !childEnv.PATH) || ghBinIsWeShim(probeBin, probeEnv);
  const contextEnv = bag => Object.fromEntries(Object.keys(bag).sort()
    .filter(key => (key !== 'GH_CALLER' || callerSelectsAuth) && key !== WE_GH_READ_MEMO_DIR
      && (/^(?:GH_|GITHUB_|GIT_|WE_GH_|WE_GITHUB_)/.test(key) || ['HOME', 'XDG_CONFIG_HOME', 'PATH'].includes(key)))
    .map(key => [key, bag[key]]));
  // Hash all credential material: ghAuthIdentity deliberately groups unknown App tokens into one bucket.
  return createHash('sha256').update(JSON.stringify({
    identity: ghAuthIdentity(childEnv), cwd,
    bin: throttle.bin || 'gh', childEnv: contextEnv(childEnv), configEnv: contextEnv(env),
    personalRoute: throttle.personalRoute, personalToken: throttle.personalToken,
  })).digest('hex');
}

function ghReadMemoHasFileInput(args) {
  return args.some((arg, i) => arg === '--input' || arg.startsWith('--input=')
    || ((args[i - 1] === '-F' || args[i - 1] === '--field' || arg.startsWith('-F') || arg.startsWith('--field='))
      && /=@/.test(arg)));
}

function finishedCiContext(throttle, childEnv, bin, cwd = process.cwd()) {
  const env = throttle.finishedCiCacheDir
    ? { ...(throttle.env || process.env), WE_FINISHED_CI_CACHE_DIR: throttle.finishedCiCacheDir }
    : throttle.env || process.env;
  const settings = resolveFinishedCiCacheSettings(env);
  const nowMs = (throttle.now || Date.now)();
  if (!settings.enabled) return { env, authScope: null, settings, nowMs };
  const absCwd = resolve(cwd instanceof NodeURL ? fileURLToPath(cwd) : cwd || process.cwd());
  const probeBin = bin.includes('/') ? resolve(absCwd, bin) : bin;
  const probeEnv = { ...childEnv, PATH: (childEnv.PATH || '').split(delimiter).map(path => resolve(absCwd, path)).join(delimiter) };
  // A keychain login, routing fallback, or App shim can change credentials without changing the caller's env.
  const dynamicAuth = (throttle.personalRoute ?? resolvePersonalRouteEnabled(env))
    || throttle.shimRouted || (!bin.includes('/') && !childEnv.PATH) || ghBinIsWeShim(probeBin, probeEnv, { fresh: true });
  return { env, authScope: dynamicAuth ? null : finishedCiAuthScope(childEnv), settings, nowMs };
}
function logFinishedCiHit(args, cls, throttle, env) {
  const lockRoot = throttle.lockRoot || ghThrottleLockRoot(throttle.repo || process.cwd(), env);
  recordGhCallLogEntry(throttle.logPath || ghThrottleLogPath(lockRoot), {
    outcome: 'ci_cache_hit', op: args.join(' '), caller: deriveGhCaller(throttle, env), kind: cls.kind, points: 0,
  });
}

/**
 * Run `gh` with `args`, gated by the concurrency semaphore and retried with bounded backoff on a rate-limit-
 * shaped failure. TRANSPARENT: on the attempt that finally returns or throws, this behaves EXACTLY like a
 * direct `execFileSync('gh', args, opts)` call — `opts` (everything except the separately-namespaced
 * `opts.throttle` bag below) is passed through UNCHANGED, so the return value and the thrown-error shape
 * (`.status`, `.stdout`, `.stderr`, `.message`) are byte-identical to the real binary's.
 *
 * @param {string[]} args           the `gh` argv (exactly what `execFileSync('gh', args, opts)` would take)
 * @param {object} [opts]           execFileSync options, passed through verbatim, PLUS:
 * @param {object} [opts.throttle]  wrapper-only config, stripped before the real call reaches `execFileSync`:
 *   @param {string} [opts.throttle.owner]           slot-holder identity (default: a fresh random id per call)
 *   @param {string} [opts.throttle.repo]             IGNORED for the lock root (now cwd-independent — see ghThrottleLockRoot)
 *   @param {object} [opts.throttle.env]               env bag for the `resolve*` tuning reads (default: process.env)
 *   @param {string} [opts.throttle.lockRoot]         override the derived lock root (tests)
 *   @param {number} [opts.throttle.cap]              override the concurrency cap (tests)
 *   @param {number} [opts.throttle.acquireTimeoutMs] override the acquire-timeout (tests)
 *   @param {number} [opts.throttle.pollMs]           override the acquire poll interval (tests)
 *   @param {number} [opts.throttle.maxAttempts]      override the retry attempt cap (tests)
 *   @param {number} [opts.throttle.retryBaseMs]      override the backoff base (tests)
 *   @param {number} [opts.throttle.retryCapMs]       override the backoff cap (tests)
 *   @param {(ms:number)=>void} [opts.throttle.sleep]  injectable sleep (tests — no real waiting)
 *   @param {()=>number} [opts.throttle.now]           injectable clock (tests)
 *   @param {(args:string[], opts:object)=>*} [opts.throttle.exec]  injectable `gh` exec (tests — mocks the real
 *     `execFileSync('gh', …)` call so no `gh` binary is needed to prove the semaphore/backoff logic)
 *   @param {(opts:object)=>object} [opts.throttle.execOptions] refresh execution bounds after admission,
 *     on every real execution (including retries/probes), before creating nested-shim timeout metadata
 *   @param {number} [opts.throttle.points]            REST points this call costs (default 1 — see the module
 *     header's #3670 section; pass the real cost for a known-heavier call, e.g. a 100-item list is 4)
 *   @param {number} [opts.throttle.budgetPerMin]      override the points-budget-per-minute (tests)
 *   @param {string} [opts.throttle.op]                low-cardinality label for the sidecar log (default:
 *     derived from `args`, e.g. "pr view")
 *   @param {string} [opts.throttle.logPath]           override the sidecar call-log path (tests)
 *   @param {string} [opts.throttle.bin]               the executable the real exec runs (default `'gh'`; tests)
 *   @param {Function} [opts.throttle.spawn]           `spawnSync` stand-in for the #4375 capture path (tests)
 *   @param {Function} [opts.throttle.execFileSync]    remote-read subprocess stand-in when cost-header capture is disabled;
 *     retains execution bounds and nested-shim metadata (unlike `throttle.exec`)
 * @returns {Buffer|string} whatever the underlying `exec`/`execFileSync` call returns on success
 * card 300 (live 2026-10-14: dispatch-dry-run 676s, reconcile-dry-run 215s on wev-health-watch).
 */
// Optional hooks, with no new dependency in this module's fixture-pinned import graph.
const ghObservation = new AsyncLocalStorage();
export function withGhObservation(observer, fn) { return observer ? ghObservation.run(observer, fn) : fn(); }
function observeGh(method, values, fn = () => {}) {
  const observer = ghObservation.getStore();
  if (!observer?.[method]) return fn();
  // The hook must never replace a command result/error, even if it throws before/after invoking it.
  let called = false, failed = false, value, failure;
  const run = () => {
    if (called) { if (failed) throw failure; return value; }
    called = true;
    try { value = fn(); return value; } catch (e) { failed = true; failure = e; throw e; }
  };
  try { observer[method](...values, run); } catch { /* Observation is never an IO failure. */ }
  if (!called) run();
  if (failed) throw failure;
  return value;
}
export function runGhSync(args, opts = {}) {
  return observeGh('invoke', [args, 'requested'], () => runGhSyncObserved(args, opts));
}
function runGhSyncObserved(args, opts = {}) {
  const { throttle = {}, ...execOpts } = opts;
  if (isGhLocalOnly(args)) return runGhSyncUnmemoized(args, opts);
  const childEnv = execOpts.env || process.env;
  const cache = finishedCiContext(throttle, childEnv, throttle.bin || 'gh', execOpts.cwd);
  const candidate = cache.settings.enabled && cache.settings.maxBytes > 0 && cache.authScope && !throttle.exec && execOpts.input === undefined ? classifyFinishedCiRead(args) : null;
  const cls = finishedCiCacheable(candidate) ? candidate : null;
  if (cls?.kind === 'run-jobs') cache.runGeneration = finishedCiCacheGeneration(cache);
  if (cls) {
    const hit = lookupFinishedCi(cls, cache);
    if (hit !== null) {
      observeGh('cache', ['finished-ci']);
      logFinishedCiHit(args, cls, throttle, cache.env);
      return execOpts.encoding && execOpts.encoding !== 'buffer' ? hit.toString(execOpts.encoding) : hit;
    }
  }
  let completedBeforeRead = false;
  const proofArgs = finishedCiProofArgs(cls, cache);
  if (proofArgs) {
    try {
      const proof = observeGh('invoke', [proofArgs, 'proof'], () => runGhSyncUnmemoized(proofArgs, { ...opts, encoding: 'utf8' }));
      completedBeforeRead = !isGhDeferred(proof) && JSON.parse(String(proof))?.status === 'completed';
    } catch { /* Failed proof never fails the requested read. */ }
    recordFinishedCiProof(cls, completedBeforeRead, { ...cache, nowMs: (throttle.now || Date.now)() });
  }
  // Eligible CI reads bypass the smoke memo: it must not defeat revalidation or cache running CI.
  const result = cls ? runGhSyncUnmemoized(args, opts) : runGhSyncReadMemo(args, opts);
  if (!isGhDeferred(result)) invalidateForWrite(args, cache);
  if (cls && (typeof result === 'string' || Buffer.isBuffer(result)) && !isGhDeferred(result)) {
    const storable = cls.kind === 'job-log' ? completedBeforeRead : finishedCiStorable(cls, result, { runCompleted: completedBeforeRead });
    const stored = storable && storeFinishedCi(cls, Buffer.isBuffer(result) ? result : Buffer.from(result, execOpts.encoding || 'utf8'),
      { ...cache, nowMs: (throttle.now || Date.now)() });
    if (completedBeforeRead && !stored) recordFinishedCiProof(cls, false, { ...cache, nowMs: (throttle.now || Date.now)() });
  }
  return result;
}
function runGhSyncReadMemo(args, opts = {}) {
  const { throttle = {}, ...execOpts } = opts;
  const env = throttle.env || process.env;
  const dir = env[WE_GH_READ_MEMO_DIR];
  if (throttle.noMemo === true || !dir || throttle.exec || execOpts.input !== undefined || ghReadMemoHasFileInput(args)
      || isGhLocalOnly(args) || !(classifyGhRead(args) || isGhGraphqlReadQuery(args))
      // Personal routing can fall back to another identity as budget/access state changes.
      || (classifyGhRead(args) && (throttle.personalRoute ?? resolvePersonalRouteEnabled(env)))) {
    return runGhSyncUnmemoized(args, opts);
  }
  let key, path;
  try {
    const context = ghReadMemoContext(execOpts, throttle, env);
    // Exact argv preserves conditional validators: 304 for one ETag is not a 200 body for another.
    key = createHash('sha256').update(JSON.stringify({ args, context })).digest('hex');
    path = join(dir, `${key}.json`);
  } catch { return runGhSyncUnmemoized(args, opts); } // Unsupported context disables optional memoization.
  const encoding = execOpts.encoding && execOpts.encoding !== 'buffer' ? execOpts.encoding : null;
  try {
    const entry = JSON.parse(readFileSync(path, 'utf8'));
    if (entry.key === key && JSON.stringify(entry.args) === JSON.stringify(args) && typeof entry.stdout === 'string'
        && Buffer.isEncoding(entry.encoding)
        && (entry.encoding !== 'base64' || Buffer.from(entry.stdout, 'base64').toString('base64') === entry.stdout)) {
      const bytes = Buffer.from(entry.stdout, entry.encoding);
      const result = encoding ? bytes.toString(encoding) : bytes;
      observeGh('cache', ['memo']);
      const lockRoot = throttle.lockRoot || ghThrottleLockRoot(throttle.repo || process.cwd(), env);
      recordGhCallLogEntry(throttle.logPath || ghThrottleLogPath(lockRoot), {
        outcome: 'memo_hit', op: throttle.op || ghOpLabel(args), caller: deriveGhCaller(throttle, env), points: 0,
      });
      return result;
    }
  } catch { /* Unreadable entries are misses. */ }

  const result = runGhSyncUnmemoized(args, opts);
  if (isGhDeferred(result) || !(typeof result === 'string' || Buffer.isBuffer(result))) return result;
  const tmp = `${path}.${randomUUID()}.tmp`;
  try {
    // The smoke owns directory creation/removal. A late reader must never resurrect it.
    writeFileSync(tmp, JSON.stringify({ key, args, stdout: Buffer.isBuffer(result) ? result.toString('base64') : result,
      encoding: Buffer.isBuffer(result) ? 'base64' : encoding || 'utf8' }), { mode: 0o600, flag: 'wx' });
    renameSync(tmp, path);
  } catch { /* Memo storage must not fail a successful read. */ }
  finally {
    try { unlinkSync(tmp); } catch { /* Renamed or never created. */ }
  }
  return result;
}

function runGhSyncUnmemoized(args, opts = {}) {
  const { throttle = {}, ...execOpts } = opts;
  // Local-only calls (see isGhLocalOnly) bypass every gate: no GitHub budget, slot or block applies to them.
  if (isGhLocalOnly(args)) return observeGh('attempt', [], () => throttle.exec ? throttle.exec(args, execOpts) : execFileSync(throttle.bin || 'gh', args, execOpts));
  const env = throttle.env || process.env;
  const repo = throttle.repo || process.cwd();
  const lockRoot = throttle.lockRoot || ghThrottleLockRoot(repo, env);
  const cap = throttle.cap != null ? throttle.cap : resolveGhCap(env);
  const acquireTimeoutMs = throttle.acquireTimeoutMs != null ? throttle.acquireTimeoutMs : resolveAcquireTimeoutMs(env);
  const pollMs = throttle.pollMs != null ? throttle.pollMs : DEFAULT_ACQUIRE_POLL_MS;
  const maxAttempts = throttle.maxAttempts != null ? throttle.maxAttempts : resolveRetryMaxAttempts(env);
  const retryTuning = { ...resolveRetryTuning(env), ...(throttle.retryBaseMs != null ? { baseMs: throttle.retryBaseMs } : {}), ...(throttle.retryCapMs != null ? { capMs: throttle.retryCapMs } : {}) };
  const sleep = throttle.sleep || sleepSyncMs;
  const now = throttle.now || (() => Date.now());
  const pid = throttle.pid || process.pid;
  const owner = throttle.owner || `${pid}:${randomUUID()}`;
  // #4309 — one invocation id across every retry of this call. Only the REAL exec passes it down (so a nested
  // shim → passthrough record says `outer: <inv>`); an injected test exec still sees `opts` byte-unchanged.
  const inv = randomUUID().slice(0, 12);
  // #4375 — cost-header capture on the REAL exec, success or failure (the passthrough's #4309 capture, same kill
  // switch). Skipped for an injected `exec` (tests keep their execFileSync-shaped mock), for a caller that set its
  // own `GH_DEBUG` (never overridden, never stripped), and for a caller whose stderr is not piped (the trace would
  // reach the terminal before it could be stripped). `calibrateHeaders` callers keep their trace in stderr, as
  // before — they are captured but never stripped. `throttle.bin`/`throttle.spawn` are test seams.
  const bin = throttle.bin || 'gh';
  const capture = !throttle.exec && resolveCostHeaderCapture(env) && !(execOpts.env || process.env).GH_DEBUG && stdioPipesStderr(execOpts.stdio);
  let lastCapture = null;
  const exec = throttle.exec || ((a, o) => {
    if (throttle.execOptions) o = throttle.execOptions(o);
    const held = ghExecOptions(o, a, ghHolderPolicy(env));
    const childOpts = { ...held, env: { ...(o.env || process.env), [GH_OUTER_INV_ENV]: inv, [GH_OUTER_TIMEOUT_ENV]: String(held.timeout ?? 0),
      ...(throttle.maxAttempts != null ? { [GH_OUTER_MAX_ATTEMPTS_ENV]: String(Math.min(maxAttempts, outerRetryCeiling(o.env || process.env))) } : {}),
      ...(held.killSignal != null ? { [GH_OUTER_KILL_SIGNAL_ENV]: String(held.killSignal) } : {}) } };
    if (!capture) return (throttle.execFileSync || execFileSync)(bin, a, childOpts);
    lastCapture = spawnWithGhDebugCapture(bin, a, childOpts, { spawn: throttle.spawn || spawnSync, strip: !calibrateHeaders });
    return settleLikeExecFileSync(bin, a, o, lastCapture.result);
  });
  const points = throttle.points != null ? throttle.points : 1;
  const budgetPerMin = throttle.budgetPerMin != null ? throttle.budgetPerMin : resolveGhPointsBudgetPerMin(env, { lockRoot });
  const pointsWindowMs = throttle.pointsWindowMs != null ? throttle.pointsWindowMs : GH_POINTS_WINDOW_MS;
  const logPath = throttle.logPath || ghThrottleLogPath(lockRoot);
  // Header self-calibration is OPT-IN per call (see the module header) — OFF unless a caller explicitly asks,
  // so every existing adopter's byte-identical-stderr contract (proven in gh-throttle.fidelity.test.mjs) is
  // unaffected by default. `opLabel` is the low-cardinality telemetry tag; a caller may override it
  // (`throttle.op`), else it derives from the gh subcommand itself (e.g. "pr create", "pr view").
  const calibrateHeaders = !!throttle.calibrateHeaders;
  const headerCapMs = throttle.headerCapMs != null ? throttle.headerCapMs : resolveHeaderWaitCapMs(env);
  const opLabel = throttle.op || ghOpLabel(args);
  const gateOpts = { warn: throttle.warn, logPath, op: opLabel };
  // #gh-write-burst — a THIRD, independent gate over MUTATIONS only (see DEFAULT_GH_WRITE_BUDGET_PER_MIN's own
  // doc comment), plus best-effort caller attribution recorded on every log line below.
  const isWrite = classifyGhWrite(args);
  const writeBudgetPerMin = throttle.writeBudgetPerMin != null ? throttle.writeBudgetPerMin : resolveGhWriteBudgetPerMin(env);
  const caller = deriveGhCaller(throttle, env);
  const slotWait = resolveGhSlotWait(env);
  const waitClass = ghSlotWaitClass({ caller, args: args, isWrite, settings: slotWait });
  const slotWaitPick = throttle.acquireTimeoutMs != null
    ? { waitMs: throttle.acquireTimeoutMs, source: 'explicit', key: 'acquireTimeoutMs' }
    : ghSlotWaitMs({ caller, waitClass, settings: slotWait, acquireTimeoutMs });
  const slotTimeoutMs = slotWaitPick.waitMs;
  // Reserved priority slot (drain freeze read): ONE extra slot above the cap that only an explicit read-only `throttle.reservedSlot` call may take; the points budget still applies.
  const reserved = ghReservedSlotEligible({ throttle, caller, args: args, isWrite });
  const pointsClass = classifyGhPoints({ caller, args: args, reserved, settings: resolveGhPointsSettings(env, { toolFile: throttle.pointsToolFile }) });
  const pointsClosed = reserved || pointsClass === 'batch' || !validGhPoints(points);
  Object.assign(gateOpts, { pointsClosed, points });
  const slotCap = cap + (reserved ? 1 : 0);
  // The reserved read's whole budget (points wait + slot wait + child run) is its own call timeout, measured from here.
  const reservedCapMs = reserved ? ghReservedWaitCapMs(execOpts) : 0, reservedStartMs = reserved ? now() : 0;
  const reservedLeftMs = () => Math.max(1, reservedCapMs - (now() - reservedStartMs));
  // #gh-graphql-budget — the shared primary-budget backoff (see that section above).
  const resource = classifyGhResource(args);
  // The credential the child really uses: the caller's explicit env, else — a config-only `throttle.env` carries
  // no credential and never reaches the child — what it inherits from process.env.
  const hasCredential = (e) => !!(e && (e.GH_TOKEN || e.GITHUB_TOKEN));
  const originalEnv = execOpts.env || (hasCredential(env) ? env : process.env);
  let { callEnv, usedPersonalToken } = resolveGhPersonalRoute(args, { env: originalEnv, configEnv: env, throttle, bin: throttle.bin || env.WE_GH_THROTTLE_GH_BIN || bin, layerProcessEnv: !execOpts.env });
  if (!usedPersonalToken) callEnv = originalEnv;
  let identity = ghAuthIdentity(callEnv);
  if (usedPersonalToken && readBudgetBlock(lockRoot, identity, resource, now())) {
    recordGhCallLogEntry(logPath, { op: opLabel, attempt: 0, points: 0, outcome: 'personal_budget_blocked', resource, caller, w: isWrite, id: identity });
    callEnv = originalEnv;
    usedPersonalToken = false;
    identity = ghAuthIdentity(callEnv);
  }
  const effectiveExecOpts = () => callEnv === originalEnv ? execOpts : { ...execOpts, env: callEnv };
  const throwIfBlocked = (blocked, attempt = 0) => {
    if (!blocked) return;
    recordGhCallLogEntry(logPath, { op: opLabel, attempt, points: 0, outcome: 'budget_blocked', resource, caller, w: isWrite, id: identity });
    const e = new Error(budgetBlockedMessage(blocked).trim());
    e.status = 1; e.stderr = budgetBlockedMessage(blocked); e.stdout = ''; e.budgetBlocked = blocked;
    throw e;
  };
  const fallbackToOriginal = (attempt, exhausted = resource) => {
    callEnv = originalEnv;
    usedPersonalToken = false;
    identity = ghAuthIdentity(callEnv);
    throwIfBlocked(readBudgetBlock(lockRoot, identity, resource, now()) || readBudgetBlock(lockRoot, identity, exhausted, now()), attempt);
  };
  // gh-budget-burn (live 2026-10-10 20:25Z/21:28Z): with no credential of its own and the WE App shim as its `gh`,
  // this layer cannot know which bucket the call spends — the shim picks the App installation per owner, or falls
  // back to the personal login. Labelled `default`, a PERSONAL exhaustion blocked every App-routed call (267 in
  // 5 min while the App had ~11,500 left). The nested passthrough inside the shim gates on the real credential,
  // so this outer layer neither reads nor writes budget blocks for such a call.
  const shimRouted = !usedPersonalToken && !hasCredential(callEnv)
    && (throttle.shimRouted != null ? !!throttle.shimRouted : ghBinIsWeShim(bin, callEnv));
  const deferred = deferGhCall({ lockRoot, identity, resource, caller, args, nowMs: now(), logPath, op: opLabel, deferrable: !!throttle.deferrable }, throttle.warn);
  if (deferred) return execOpts?.encoding && execOpts.encoding !== 'buffer' ? JSON.stringify(deferred) : Buffer.from(JSON.stringify(deferred));
  if (!shimRouted) throwIfBlocked(readBudgetBlock(lockRoot, identity, resource, now()));

  // FAIL OPEN (see `failOpenGate`): an unusable lock root means this call runs ungated, never not at all.
  const gated = failOpenGate('lock-root setup', () => { mkdirSync(lockRoot, { recursive: true }); return true; }, { ...gateOpts, fallback: false, logPath: null });
  const jsonRetry = { ...resolveGhJsonParseRetry(env), used: 0 };

  let attempt = 0;
  for (;;) {
    attempt += 1;
    // The write-budget gate (writes only) and the points-budget gate both run BEFORE the concurrency slot — a
    // call waiting out either budget must not hold a scarce concurrency slot idle while it waits (same
    // reasoning as releasing the slot before a backoff sleep, below).
    const waitStartedMs = Date.now();
    const acq = observeGh('waitFor', ['queue'], () => gated ? failOpenGate('acquire', () => {
      const writeGate = isWrite && acquireGhWriteBudgetSync({ lockRoot, budgetPerMin: writeBudgetPerMin, owner, pid, now, sleep, pollMs, timeoutMs: acquireTimeoutMs, windowMs: pointsWindowMs });
      if (writeGate?.timedOut) {
        if (slotWait.onSlotTimeout !== 'ungated') return { ok: false, timedOut: true, waitedMs: writeGate.waitedMs };
        noteSlotTimeout(logPath, writeGate, { op: opLabel, attempt, caller, w: isWrite, resource, id: identity, inv }, throttle.warn);
      }
      const pointsGate = acquireGhPointsSync({ lockRoot, points, budgetPerMin, owner, pid, now, sleep, pollMs, timeoutMs: reserved ? Math.min(acquireTimeoutMs, reservedCapMs) : acquireTimeoutMs, windowMs: pointsWindowMs, pointClass: pointsClass, reserved, env, pointsAlgorithm: throttle.pointsAlgorithm, toolFile: throttle.pointsToolFile, jitter: throttle.jitter });
      // A reserved read FAILS CLOSED if the points budget did not clear inside its own call bound (the freeze then holds).
      if (pointsGate?.closed || (pointsClosed && pointsGate?.ok === false)) return { ok: false, timedOut: true, waitedMs: pointsGate.waitedMs };
      return isGhWatch(args) ? { ok: false } : acquireGhSlotSync({ lockRoot, cap: slotCap, owner, pid, pollMs, timeoutMs: reserved ? Math.max(0, Math.min(slotTimeoutMs, reservedCapMs - (now() - reservedStartMs))) : slotTimeoutMs, now, sleep, meta: ghHolderMeta({ caller, args, pid, nowMs: now(), timeoutMs: ghExecOptions(execOpts, args, ghHolderPolicy(env)).timeout ?? 0 }), policy: ghHolderPolicy(env), logPath, warn: throttle.warn });
    }, { ...gateOpts, fallback: pointsClosed ? RESERVED_CLOSED : { ok: false } }) : (pointsClosed ? RESERVED_CLOSED : { ok: false }));
    const throttledMessage = slotTimeoutMessage(logPath, acq, { op: opLabel, attempt, caller, w: isWrite, resource, id: identity, inv }, pointsClosed ? { ...slotWait, onSlotTimeout: 'throttled' } : slotWait, waitClass, throttle.warn, slotWaitPick);
    if (throttledMessage) {
      recordGhWaitLogEntry(throttle.waitLogPath || join(lockRoot, GH_WAITLOG_FILENAME), { at: new Date(waitStartedMs).toISOString(), caller: ghWaitLogCaller(caller), op: ghOpLabel(args), waitMs: Date.now() - waitStartedMs, durMs: 0, ok: false });
      const error = new Error(throttledMessage);
      Object.assign(error, { status: 1, stdout: '', stderr: throttledMessage, ghThrottled: { class: waitClass, waitedMs: acq.waitedMs ?? 0 } });
      throw error;
    }
    const waitMs = Date.now() - waitStartedMs;
    const execStartedMs = Date.now();
    let result;
    let failure = null;
    try {
      const deferred = deferGhCall({ lockRoot, identity, resource, caller, args, nowMs: now(), logPath, op: opLabel, deferrable: !!throttle.deferrable }, throttle.warn);
      if (deferred) return execOpts?.encoding && execOpts.encoding !== 'buffer' ? JSON.stringify(deferred) : Buffer.from(JSON.stringify(deferred));
      // `GH_DEBUG=api` is added ONLY when this call opted into header calibration, and ONLY if the caller
      // did not already ask for a specific debug mode of its own — never silently overridden. It changes
      // nothing about a SUCCESSFUL call's stdout (see the module header). The #4375 capture, when on, lives
      // inside the real `exec` itself and records what it read in `lastCapture`.
      if (reserved && now() - reservedStartMs >= reservedCapMs) throw Object.assign(new Error(reservedThrottledMessage()), { status: 1, stdout: '', stderr: reservedThrottledMessage(), ghThrottled: { class: waitClass, waitedMs: reservedCapMs } });
      const routedOpts = effectiveExecOpts();
      const boundedOpts = reserved ? { ...routedOpts, timeout: reservedLeftMs() } : routedOpts;
      const callExecOpts = calibrateHeaders ? withDebugEnv(boundedOpts) : boundedOpts;
      lastCapture = null;
      result = observeGh(shimRouted ? 'wrapper' : 'attempt', [], () => exec(args, callExecOpts));
    } catch (e) {
      failure = e;
    } finally {
      if (acq.ok) failOpenGate('release', () => releaseGhSlotSync({ lockRoot, cap: slotCap, owner }), gateOpts);
    }
    if (!failure && isGhDeferred(result)) return result; // nested CLI deferral is not a landed write
    recordGhWaitLogEntry(throttle.waitLogPath || join(lockRoot, GH_WAITLOG_FILENAME), { at: new Date(execStartedMs).toISOString(), caller: ghWaitLogCaller(caller), op: ghOpLabel(args), waitMs, durMs: Date.now() - execStartedMs, ok: !failure });
    const captured = lastCapture;
    if (captured) recordGhHeadroom(lockRoot, identity, rateLimitRecords(captured.responses));
    recordGhCallLogEntry(logPath, {
      op: opLabel, attempt, points, outcome: 'call', ok: !failure, caller, priority: ghCallerPriority(caller, args), w: isWrite, resource, id: identity, auth: ghAuthProvenance(callEnv), inv,
      ...ghCallHoldFields(args, failure), ...(shimRouted ? { via: 'shim' } : {}),
      ...(captured ? { rl: rateLimitRecords(captured.responses) } : {}),
    });
    if (!failure) {
      // #gh-graphql-budget — a landed write makes the shared open-PR snapshot stale for that repo.
      if (isWrite) markPrSnapshotDirty({ repo: repoFromGhArgs(args), env });
      return result;
    }

    const text = `${failure && failure.stderr ? String(failure.stderr) : ''}\n${failure && failure.message ? String(failure.message) : ''}`;
    if (usedPersonalToken && (looksLikeGhAuthFailure(text) || looksLikePersonalAccessDenial(text))) {
      recordGhCallLogEntry(logPath, { op: opLabel, attempt, points: 0, outcome: 'personal_token_rejected', caller, w: isWrite, resource, id: identity, auth: ghAuthProvenance(callEnv), inv });
      fallbackToOriginal(attempt);
      continue;
    }
    const transient = !reserved && jsonRetry.used < jsonRetry.retries ? ghTransientRetryReason(args, text) : null;
    if (transient) {
      jsonRetry.used += 1;
      recordGhCallLogEntry(logPath, { op: opLabel, attempt, points: 0, outcome: 'retry', reason: transient, caller, w: isWrite, resource, id: identity, inv });
      observeGh('waitFor', ['backoff'], () => sleep(jsonRetry.backoffMs));
      continue;
    }
    if (!isRateLimitShaped(text)) throw failure;

    // A REAL signal (the #4375 capture's pre-strip trace, else a `calibrateHeaders` trace left in this failure's
    // stderr) beats the guessed backoff — see `calibratedBackoffMs`'s own docblock for the fallback contract.
    // `text` above is the STRIPPED stderr, so a response body mentioning a rate limit never classifies as one.
    const headers = parseGhDebugResponseHeaders(captured ? captured.rawStderrText : failure && failure.stderr);
    if (classifyRateLimitSignal(headers).kind === 'secondary' || /secondary rate limit|abuse detection/i.test(text)) {
      recordGhSecondaryHit({ lockRoot, nowMs: now() });
    }

    // #gh-graphql-budget — a PRIMARY exhaustion cannot clear before the bucket's reset: record the shared block
    // and give up NOW instead of spending the retry ladder on calls GitHub will refuse.
    const exhausted = primaryExhaustedResource(text);
    // Shim-routed: the nested layer already recorded the block under the identity it really spent; retrying here
    // would only re-ask a bucket GitHub (or that block) refuses until its reset.
    if (exhausted && shimRouted) throw failure;
    if (exhausted) {
      const probe = probeArgs => observeGh('invoke', [probeArgs, 'proof'], () => observeGh('attempt', [], () =>
        throttle.probeBudget ? throttle.probeBudget(probeArgs) : exec(probeArgs, { ...effectiveExecOpts(), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })));
      // Strict-budget background readers cannot spend an extra diagnostic request; use headers/fallback.
      // A reserved read never spends the extra diagnostic request: it would run past the read's own call bound. Headers/fallback decide the block instead.
      const until = resolveBudgetBlockUntil({ headers, resource: exhausted, probe: reserved || env.WE_GH_THROTTLE_NO_BUDGET_PROBE === '1' ? () => '' : probe });
      if (until) {
        const rec = writeBudgetBlock(lockRoot, identity, exhausted, { untilMs: until.untilMs, nowMs: now(), source: until.source, op: opLabel, caller });
        recordGhCallLogEntry(logPath, { op: opLabel, attempt, points, outcome: 'budget_exhausted', resource: exhausted, until: rec.until, caller, w: isWrite, id: identity });
        recordGhThrottleMetric('gh.throttle.exhausted', 1, { op: opLabel, attempt, source: `primary-${exhausted}` });
        if (usedPersonalToken) {
          fallbackToOriginal(attempt, exhausted);
          continue;
        }
        throw failure;
      }
    }

    // A reserved read makes exactly ONE attempt: no retry ladder or backoff can run it past its call bound (the freeze holds; the next tick re-reads). Budget-block recording above still runs.
    if (attempt >= maxAttempts || reserved) {
      recordGhCallLogEntry(logPath, { op: opLabel, attempt, points, outcome: 'retry_exhausted', caller, w: isWrite, id: identity });
      recordGhThrottleMetric('gh.throttle.rate_limited', 1, { op: opLabel, attempt, source: classifyRateLimitSignal(headers).kind, outcome: 'exhausted' });
      recordGhThrottleMetric('gh.throttle.exhausted', 1, { op: opLabel, attempt });
      throw failure;
    }

    const backoff = calibratedBackoffMs({ headers, attempt, tuning: retryTuning, nowMs: now(), headerCapMs });
    recordGhThrottleMetric('gh.throttle.rate_limited', 1, { op: opLabel, attempt, source: backoff.source, outcome: 'retry' });
    recordGhThrottleMetric('gh.throttle.backoff_ms', backoff.ms, { op: opLabel, attempt, source: backoff.source, unit: 'ms' });

    // Sleep OUTSIDE the held slot — a multi-second backoff must not idle a scarce concurrency slot other
    // pending `gh` calls could use in the meantime.
    observeGh('waitFor', ['backoff'], () => sleep(backoff.ms));
  }
}

/** Merge `GH_DEBUG=api` into an `execFileSync` opts bag, UNLESS the caller already set its own `GH_DEBUG` (an
 *  explicit caller choice always wins — this never overrides one). Used only when a call opted into header
 *  calibration (`throttle.calibrateHeaders`); see the module header for why this is never the default. */
function withDebugEnv(execOpts) {
  const baseEnv = execOpts.env || process.env;
  if (baseEnv.GH_DEBUG) return execOpts;
  return { ...execOpts, env: { ...baseEnv, GH_DEBUG: 'api' } };
}

// Pass-local observation follows async phases without changing downstream call sites.
const commandTiming = new AsyncLocalStorage();
export function withCommandTiming(context, fn) {
  return commandTiming.run(context, fn);
}

/**
 * The SAME throttle, shaped as an `execFileSync(file, args, opts)`-compatible 3-arg function — for a caller
 * (e.g. `ci-queue-watch.mjs#defaultListRuns`) whose injectable `exec` default is `execFileSync` itself rather
 * than a pre-bound `(args, opts) => execFileSync('gh', args, opts)` closure. Delegates to {@link runGhSync}
 * when `file === 'gh'`; falls through to the real `execFileSync` for anything else (defensive — every known
 * caller of this adapter only ever passes `'gh'`).
 * @param {string} file
 * @param {string[]} args
 * @param {object} [opts]
 */
export function execFileSyncThrottled(file, args, opts = {}) {
  const context = commandTiming.getStore();
  let start;
  try { if (context && (file === 'gh' || file === 'git')) start = context.now(); } catch { /* Observation must not affect IO. */ }
  try {
    if (file === 'gh') return runGhSync(args, opts);
    return execFileSync(file, args, opts);
  } finally {
    try {
      if (start !== undefined) context.record(file, args, context.now() - start);
    } catch { /* Preserve the command's original return value or error. */ }
  }
}

// ── the standalone CLI passthrough — full-process transparency, including a SUCCESSFUL call's stderr ────────

/**
 * Run `gh` with `argv`, gated + retried exactly like {@link runGhSync}, then relay the child's stdout, stderr,
 * and exit code to THIS process's own real stdout/stderr/exit code, byte for byte. Uses `spawnSync` rather than
 * `execFileSync` specifically because `execFileSync` DISCARDS a successful call's stderr (Node's documented
 * behavior: it returns only stdout on success) — that would silently drop a real `gh` warning printed to
 * stderr on an otherwise-successful call, breaking the "same stderr" half of the transparency contract.
 * `stdio[0]` stays `'inherit'` so piped/typed stdin reaches the real `gh` unchanged on the FIRST attempt (see
 * the module header's stated retry-vs-piped-stdin limitation).
 *
 * `bin` (#4064) — the executable to actually run, in place of the literal string `'gh'`. Lets a caller that
 * already resolved the REAL `gh` binary itself (`gh-app-shim.mjs#renderGhShimScript`'s generated shim, which
 * bakes in an absolute `REAL_GH` path at generation time specifically to never re-resolve `gh` off `PATH` —
 * see that module's header) hand this function that exact path, so the throttle's own internal spawn can
 * never accidentally re-resolve `gh` through the shim's own `PATH` override and recurse into itself. Default
 * `'gh'` (a PATH search) is unchanged for every existing direct/CLI caller.
 * @returns {{status:number, stdout:Buffer, stderr:Buffer}}
 */
export function runGhCliPassthrough(argv, options = {}) {
  const nested = options.throttle?.env?.[GH_OUTER_INV_ENV] || process.env[GH_OUTER_INV_ENV];
  return observeGh(nested ? 'nested' : 'invoke', nested ? [] : [argv, 'requested'], () => runGhCliPassthroughObserved(argv, options));
}
/** The exit code for "the real gh was ended before it answered" (a signal, or our time limit): a write may have
 *  arrived. The same code `run-in-group.mjs` uses; gh's own refusals are ordinary codes and are handed on as they are. */
export const GH_ENDED_UNANSWERED_EXIT = 124;
const ghExitStatus = (r) => r.status ?? (r.signal ? GH_ENDED_UNANSWERED_EXIT : 1);

function runGhCliPassthroughObserved(argv,{ throttle = {}, spawn = spawnSync, bin = 'gh' } = {}) {
  // With routing inactive the passthrough inherits process.env, even when throttle.env configures gates.
  const cache = finishedCiContext(throttle, process.env, bin);
  const candidate = cache.settings.enabled && cache.settings.maxBytes > 0 && cache.authScope && !isGhLocalOnly(argv) ? classifyFinishedCiRead(argv) : null;
  const cls = finishedCiCacheable(candidate) ? candidate : null;
  if (cls?.kind === 'run-jobs') cache.runGeneration = finishedCiCacheGeneration(cache);
  if (cls) {
    const hit = lookupFinishedCi(cls, cache);
    if (hit !== null) {
      observeGh('cache', ['finished-ci']);
      logFinishedCiHit(argv, cls, throttle, cache.env);
      return { status: 0, stdout: hit, stderr: Buffer.alloc(0) };
    }
  }
  let completedBeforeRead = false;
  const proofArgs = finishedCiProofArgs(cls, cache);
  if (proofArgs) {
    try {
      const proof = observeGh('invoke', [proofArgs, 'proof'], () => runGhCliPassthroughUncached(proofArgs, { throttle, spawn, bin }));
      completedBeforeRead = proof.status === 0 && !proof.deferred && !isGhDeferred(proof.stdout)
        && JSON.parse(String(proof.stdout))?.status === 'completed';
    } catch { /* Preserve the requested read even if proof fails. */ }
    recordFinishedCiProof(cls, completedBeforeRead, { ...cache, nowMs: (throttle.now || Date.now)() });
  }
  const result = runGhCliPassthroughUncached(argv, { throttle, spawn, bin });
  if (result.status === 0 && !result.deferred && !isGhDeferred(result.stdout)) {
    invalidateForWrite(argv, cache);
    if (cls) {
      const storable = cls.kind === 'job-log' ? completedBeforeRead : finishedCiStorable(cls, result.stdout, { runCompleted: completedBeforeRead });
      const stored = storable && storeFinishedCi(cls, result.stdout, { ...cache, nowMs: (throttle.now || Date.now)() });
      if (completedBeforeRead && !stored) recordFinishedCiProof(cls, false, { ...cache, nowMs: (throttle.now || Date.now)() });
    }
  }
  return result;
}
function runGhCliPassthroughUncached(argv, { throttle = {}, spawn = spawnSync, bin = 'gh' } = {}) {
  const env = throttle.env || process.env;
  const repo = throttle.repo || process.cwd();
  const lockRoot = throttle.lockRoot || ghThrottleLockRoot(repo, env);
  const cap = throttle.cap != null ? throttle.cap : resolveGhCap(env);
  const maxBuffer = throttle.maxBuffer != null ? throttle.maxBuffer : DEFAULT_GH_CLI_MAX_BUFFER;
  const acquireTimeoutMs = throttle.acquireTimeoutMs != null ? throttle.acquireTimeoutMs : resolveAcquireTimeoutMs(env);
  const pollMs = throttle.pollMs != null ? throttle.pollMs : DEFAULT_ACQUIRE_POLL_MS;
  const maxAttempts = Math.min(throttle.maxAttempts ?? resolveRetryMaxAttempts(env), outerRetryCeiling(env));
  const retryTuning = { ...resolveRetryTuning(env), ...(throttle.retryBaseMs != null ? { baseMs: throttle.retryBaseMs } : {}), ...(throttle.retryCapMs != null ? { capMs: throttle.retryCapMs } : {}) };
  const sleep = throttle.sleep || sleepSyncMs;
  const now = throttle.now || (() => Date.now());
  const pid = throttle.pid || process.pid;
  const owner = throttle.owner || `${pid}:${randomUUID()}`;
  const points = throttle.points != null ? throttle.points : 1;
  const budgetPerMin = throttle.budgetPerMin != null ? throttle.budgetPerMin : resolveGhPointsBudgetPerMin(env, { lockRoot });
  const pointsWindowMs = throttle.pointsWindowMs != null ? throttle.pointsWindowMs : GH_POINTS_WINDOW_MS;
  const logPath = throttle.logPath || ghThrottleLogPath(lockRoot);
  const headerCapMs = throttle.headerCapMs != null ? throttle.headerCapMs : resolveHeaderWaitCapMs(env);
  const opLabel = throttle.op || ghOpLabel(argv);
  const gateOpts = { warn: throttle.warn, logPath, op: opLabel };
  // #gh-write-burst — see runGhSync's identical wiring for the full rationale.
  const isWrite = classifyGhWrite(argv);
  const writeBudgetPerMin = throttle.writeBudgetPerMin != null ? throttle.writeBudgetPerMin : resolveGhWriteBudgetPerMin(env);
  const caller = deriveGhCaller(throttle, env);
  const slotWait = resolveGhSlotWait(env);
  const waitClass = ghSlotWaitClass({ caller, args: argv, isWrite, settings: slotWait });
  const slotWaitPick = throttle.acquireTimeoutMs != null
    ? { waitMs: throttle.acquireTimeoutMs, source: 'explicit', key: 'acquireTimeoutMs' }
    : ghSlotWaitMs({ caller, waitClass, settings: slotWait, acquireTimeoutMs });
  const slotTimeoutMs = slotWaitPick.waitMs;
  // Reserved priority slot (drain freeze read): ONE extra slot above the cap that only an explicit read-only `throttle.reservedSlot` call may take; the points budget still applies.
  const reserved = ghReservedSlotEligible({ throttle, caller, args: argv, isWrite });
  const pointsClass = classifyGhPoints({ caller, args: argv, reserved, settings: resolveGhPointsSettings(env, { toolFile: throttle.pointsToolFile }) });
  const pointsClosed = reserved || pointsClass === 'batch' || !validGhPoints(points);
  Object.assign(gateOpts, { pointsClosed, points });
  const slotCap = cap + (reserved ? 1 : 0);
  // The reserved read's whole budget (points wait + slot wait + child run) is its own call timeout, measured from here.
  const reservedCapMs = reserved ? ghReservedWaitCapMs({ timeout: throttle.reservedTimeoutMs }) : 0, reservedStartMs = reserved ? now() : 0;
  const reservedLeftMs = () => Math.max(1, reservedCapMs - (now() - reservedStartMs));
  // #gh-graphql-budget — the shared primary-budget backoff (see runGhSync's identical wiring).
  const resource = classifyGhResource(argv);

  let { callEnv, usedPersonalToken } = resolveGhPersonalRoute(argv, { env, throttle, bin });
  let identity = ghAuthIdentity(callEnv);
  // The personal identity is only ever a BONUS bucket: when it is already blocked, the read falls back to the
  // App bucket (checked below exactly as an unrouted call would be), never fails fast while the App may still
  // have budget (PR #2885 review).
  if (usedPersonalToken && readBudgetBlock(lockRoot, identity, resource, now())) {
    recordGhCallLogEntry(logPath, { op: opLabel, attempt: 0, points: 0, outcome: 'personal_budget_blocked', resource, caller, w: isWrite, id: identity });
    callEnv = env;
    usedPersonalToken = false;
    identity = ghAuthIdentity(callEnv);
  }
  const deferred = deferGhCall({ lockRoot, identity, resource, caller, args: argv, nowMs: now(), logPath, op: opLabel }, () => {});
  if (deferred) return { status: 0, deferred: true, stdout: Buffer.from(JSON.stringify(deferred)), stderr: Buffer.from(deferred.message) };
  const blocked = readBudgetBlock(lockRoot, identity, resource, now());
  if (blocked) {
    recordGhCallLogEntry(logPath, { op: opLabel, attempt: 0, points: 0, outcome: 'budget_blocked', resource, caller, w: isWrite, id: identity });
    return { status: 1, stdout: Buffer.alloc(0), stderr: Buffer.from(budgetBlockedMessage(blocked)) };
  }

  // FAIL OPEN (see `failOpenGate`): an unusable lock root means this call runs ungated, never not at all.
  const gated = failOpenGate('lock-root setup', () => { mkdirSync(lockRoot, { recursive: true }); return true; }, { ...gateOpts, fallback: false, logPath: null });

  // #4309 — cost-header capture. The child inherits `process.env` (or, when the read-routing above swapped in
  // the operator's personal token, `callEnv` — itself layered over `process.env`), so THAT is where a caller's
  // own `GH_DEBUG` would be: when set, it is left alone and relayed untouched (never stripped). Otherwise this
  // turns `GH_DEBUG=api` on, reads the free `X-Ratelimit-*` headers, and strips ONLY its own trace back out.
  const capture = resolveCostHeaderCapture(env) && !process.env.GH_DEBUG;
  const inv = randomUUID().slice(0, 12);
  const outer = env[GH_OUTER_INV_ENV] || process.env[GH_OUTER_INV_ENV] || null;
  const outerLimits = outerExecLimits(outer, env);
  const jsonRetry = { ...resolveGhJsonParseRetry(env), used: 0 };

  let attempt = 0;
  let appFallbackTried = false;
  for (;;) {
    attempt += 1;
    // The trace echoes every request and response body, pretty-printed, into stderr — so a payload that fits
    // `maxBuffer` can still overflow it through stderr alone and fail a call that succeeds without capture
    // (PR #2851 review). The child gets headroom for the trace; stdout's own cap is re-applied after the spawn.
    // Recomputed every attempt (not hoisted, as before we:backlog/xhcgdce) because `callEnv` can change
    // mid-loop — the one auth-fallback retry below reverts it from the personal token back to the original
    // env. The non-capture branch omits an explicit `env` key entirely (byte-identical to every call this
    // module made before this card — proven by `gh-throttle.fidelity.test.mjs`'s own `env` assertions) UNLESS
    // `callEnv` actually diverges from `env` (i.e. a classified read just swapped in the personal token) —
    // an unconditional explicit `env: callEnv` would otherwise change what every OTHER caller's mocked
    // `spawn` sees, even when nothing about its own call changed.
    const spawnOpts = capture
      ? { stdio: ['inherit', 'pipe', 'pipe'], maxBuffer: maxBuffer * DEBUG_CAPTURE_BUFFER_FACTOR, env: { ...(callEnv === env ? process.env : callEnv), GH_DEBUG: 'api' } }
      : (callEnv === env
        ? { stdio: ['inherit', 'pipe', 'pipe'], maxBuffer }
        : { stdio: ['inherit', 'pipe', 'pipe'], maxBuffer, env: callEnv });
    // NESTED (live 2026-10-07 13:39-14:06Z conveyor stall): an `outer` invocation is a {@link runGhSync} in some
    // parent process that ALREADY passed every gate and HOLDS a concurrency slot for THIS exact call — its real
    // `gh` resolved to the App shim, which landed here. Acquiring a second slot was hold-and-wait: five daemon
    // ticks/smokes each held one slot while their nested child waited for another, the cap (6) was exhausted by
    // holders that could never release, and EVERY gh call on the host paid the full 2-minute acquire timeout.
    // The fix daemon's tick ran 25+ min with its log silent, the drain's live smoke took 25 min and was rejected.
    // A nested call rides the outer's slot (and its already-charged points/write budget) — one call, one slot.
    const acq = observeGh('waitFor', ['queue'], () => gated && !outer ? failOpenGate('acquire', () => {
      const writeGate = isWrite && acquireGhWriteBudgetSync({ lockRoot, budgetPerMin: writeBudgetPerMin, owner, pid, now, sleep, pollMs, timeoutMs: acquireTimeoutMs, windowMs: pointsWindowMs });
      if (writeGate?.timedOut) {
        if (slotWait.onSlotTimeout !== 'ungated') return { ok: false, timedOut: true, waitedMs: writeGate.waitedMs };
        noteSlotTimeout(logPath, writeGate, { op: opLabel, attempt, caller, w: isWrite, resource, id: identity, inv }, throttle.warn);
      }
      const pointsGate = acquireGhPointsSync({ lockRoot, points, budgetPerMin, owner, pid, now, sleep, pollMs, timeoutMs: reserved ? Math.min(acquireTimeoutMs, reservedCapMs) : acquireTimeoutMs, windowMs: pointsWindowMs, pointClass: pointsClass, reserved, env, pointsAlgorithm: throttle.pointsAlgorithm, toolFile: throttle.pointsToolFile, jitter: throttle.jitter });
      // A reserved read FAILS CLOSED if the points budget did not clear inside its own call bound (the freeze then holds).
      if (pointsGate?.closed || (pointsClosed && pointsGate?.ok === false)) return { ok: false, timedOut: true, waitedMs: pointsGate.waitedMs };
      return isGhWatch(argv) ? { ok: false } : acquireGhSlotSync({ lockRoot, cap: slotCap, owner, pid, pollMs, timeoutMs: reserved ? Math.max(0, Math.min(slotTimeoutMs, reservedCapMs - (now() - reservedStartMs))) : slotTimeoutMs, now, sleep, meta: ghHolderMeta({ caller, args: argv, pid, nowMs: now(), timeoutMs: ghExecOptions(spawnOpts, argv, ghHolderPolicy(env)).timeout ?? 0 }), policy: ghHolderPolicy(env), logPath, warn: throttle.warn });
    }, { ...gateOpts, fallback: pointsClosed ? RESERVED_CLOSED : { ok: false } }) : (outer ? { ok: false } : pointsClosed ? RESERVED_CLOSED : { ok: false }));
    const throttledMessage = slotTimeoutMessage(logPath, acq, { op: opLabel, attempt, caller, w: isWrite, resource, id: identity, inv, ...(outer ? { outer } : {}) }, pointsClosed ? { ...slotWait, onSlotTimeout: 'throttled' } : slotWait, waitClass, throttle.warn, slotWaitPick);
    if (throttledMessage) return { status: 1, throttled: true, stdout: Buffer.alloc(0), stderr: Buffer.from(throttledMessage) };
    let r;
    try {
      const deferred = deferGhCall({ lockRoot, identity, resource, caller, args: argv, nowMs: now(), logPath, op: opLabel }, () => {});
      if (deferred) return { status: 0, deferred: true, stdout: Buffer.from(JSON.stringify(deferred)), stderr: Buffer.from(deferred.message) };
      if (reserved && now() - reservedStartMs >= reservedCapMs) return { status: 1, throttled: true, stdout: Buffer.alloc(0), stderr: Buffer.from(reservedThrottledMessage()) };
      // A nested call runs under the outer exec's timeout and kill signal, never its own default over the outer's.
      r = observeGh('attempt', [], () => spawn(bin, argv, ghExecOptions(outerLimits === null ? (reserved ? { ...spawnOpts, timeout: reservedLeftMs() } : spawnOpts) : { ...spawnOpts, ...outerLimits }, argv, ghHolderPolicy(env))));
    } finally {
      if (acq.ok) failOpenGate('release', () => releaseGhSlotSync({ lockRoot, cap: slotCap, owner }), gateOpts);
    }
    if (r.error) { recordGhCallLogEntry(logPath, { op: opLabel, attempt, points, outcome: 'call', ok: false, caller, inv, ...ghCallHoldFields(argv, r.error), ...(outer ? { outer } : {}) }); if (r.signal || r.error.code === 'ETIMEDOUT') r.error.ghEndedUnanswered = true; throw r.error; } // e.g. `gh` not on PATH — not a `gh`-level failure to retry
    const stdoutOverflow = capture && r.stdout && r.stdout.length > maxBuffer;
    const rawStderrText = r.stderr ? r.stderr.toString('utf8') : '';
    // Classify on the STRIPPED text (what the caller would have seen without debug): the raw trace includes
    // response bodies, and a PR title saying "API rate limit exceeded" must never trigger a retry or a block.
    const stripped = capture ? stripGhDebug(rawStderrText) : null;
    if (stripped) recordGhHeadroom(lockRoot, identity, rateLimitRecords(stripped.responses));
    const stderrText = stripped ? stripped.stderr : rawStderrText;
    // Byte-for-byte: the original buffer is relayed whenever nothing was stripped (no utf8 round trip).
    const stderrOut = stripped && stripped.stderr !== rawStderrText ? Buffer.from(stripped.stderr, 'utf8') : (r.stderr || Buffer.alloc(0));
    const failed = typeof r.status === 'number' && r.status !== 0;

    // we:backlog/xhcgdce — the personal token is PRESENT but REJECTED (a MISSING token is handled earlier —
    // {@link personalGhToken} just returns `null` and this branch is never reached for that case). Fall back
    // to the original (App) identity ONCE, transparently — but check that identity's own budget block FIRST,
    // so a personal-token rejection can never turn into a second, doomed call against an App bucket already
    // known exhausted (review-2026-09-28 finding).
    if (failed && usedPersonalToken && !appFallbackTried && (looksLikeGhAuthFailure(stderrText) || looksLikePersonalAccessDenial(stderrText))) {
      appFallbackTried = true;
      recordGhCallLogEntry(logPath, { op: opLabel, attempt, points: 0, outcome: 'personal_token_rejected', caller, w: isWrite, resource, id: identity, auth: ghAuthProvenance(callEnv), inv, ...(outer ? { outer } : {}) });
      callEnv = env;
      usedPersonalToken = false;
      identity = ghAuthIdentity(callEnv);
      const appBlocked = readBudgetBlock(lockRoot, identity, resource, now());
      if (appBlocked) {
        recordGhCallLogEntry(logPath, { op: opLabel, attempt, points: 0, outcome: 'budget_blocked', resource, caller, w: isWrite, id: identity });
        return { status: 1, stdout: Buffer.alloc(0), stderr: Buffer.from(budgetBlockedMessage(appBlocked)) };
      }
      continue; // re-loop and retry the SAME call under the reverted (App) identity
    }

    recordGhCallLogEntry(logPath, {
      op: opLabel, attempt, points, outcome: 'call', ok: !failed && !stdoutOverflow, caller, priority: ghCallerPriority(caller, argv), w: isWrite, resource, id: identity, auth: ghAuthProvenance(callEnv), inv,
      ...ghCallHoldFields(argv), ...(outer ? { outer } : {}), ...(stripped ? { rl: rateLimitRecords(stripped.responses) } : {}),
    });
    // The call ran and spent points, so it is logged above before the overflow is raised.
    if (stdoutOverflow) throw captureStdoutOverflow(bin, argv);
    if (!failed && isWrite) markPrSnapshotDirty({ repo: repoFromGhArgs(argv), env }); // #gh-graphql-budget
    // A nested call leaves the truncated-JSON retry to its outer runGhSync (one retry per logical call).
    const transient = failed && !outer && !reserved && jsonRetry.used < jsonRetry.retries ? ghTransientRetryReason(argv, stderrText) : null;
    if (transient) {
      jsonRetry.used += 1;
      recordGhCallLogEntry(logPath, { op: opLabel, attempt, points: 0, outcome: 'retry', reason: transient, caller, w: isWrite, resource, id: identity, inv });
      observeGh('waitFor', ['backoff'], () => sleep(jsonRetry.backoffMs));
      continue;
    }
    if (!failed || !isRateLimitShaped(stderrText)) {
      return { status: ghExitStatus(r),stdout: r.stdout || Buffer.alloc(0), stderr: stderrOut };
    }
    const headers = parseGhDebugResponseHeaders(rawStderrText); // the LAST response block's headers, pre-strip
    if (classifyRateLimitSignal(headers).kind === 'secondary' || /secondary rate limit|abuse detection/i.test(stderrText)) {
      recordGhSecondaryHit({ lockRoot, nowMs: now() });
    }
    // #gh-graphql-budget — PRIMARY exhaustion → record the shared block and return now (see runGhSync).
    const exhausted = primaryExhaustedResource(stderrText);
    if (exhausted) {
      const probe = throttle.probeBudget || ((probeArgs) => {
        const probeOpts = callEnv === env
          ? { stdio: ['ignore', 'pipe', 'pipe'], maxBuffer }
          : { stdio: ['ignore', 'pipe', 'pipe'], maxBuffer, env: callEnv };
        const pr = spawn(bin, probeArgs, probeOpts);
        return pr && pr.status === 0 && pr.stdout ? pr.stdout.toString('utf8') : '';
      });
      // Strict-budget background readers cannot spend an extra diagnostic request; use headers/fallback.
      // A reserved read never spends the extra diagnostic request (same rule as runGhSync): headers/fallback decide the block.
      const until = resolveBudgetBlockUntil({ headers, resource: exhausted, probe: reserved || env.WE_GH_THROTTLE_NO_BUDGET_PROBE === '1' ? () => '' : probe });
      if (until) {
        const rec = writeBudgetBlock(lockRoot, identity, exhausted, { untilMs: until.untilMs, nowMs: now(), source: until.source, op: opLabel, caller });
        recordGhCallLogEntry(logPath, { op: opLabel, attempt, points, outcome: 'budget_exhausted', resource: exhausted, until: rec.until, caller, w: isWrite, id: identity });
        recordGhThrottleMetric('gh.throttle.exhausted', 1, { op: opLabel, attempt, source: `primary-${exhausted}` });
        // we:backlog/xhcgdce — the PERSONAL bucket just ran dry mid-call (its block is recorded above, probed
        // under the personal token). Retry the read ONCE on the App — after checking the App's own block, same
        // as the rejected-token fallback (PR #2885 review).
        if (usedPersonalToken && !appFallbackTried) {
          appFallbackTried = true;
          callEnv = env;
          usedPersonalToken = false;
          identity = ghAuthIdentity(callEnv);
          const appBlocked = readBudgetBlock(lockRoot, identity, resource, now()) || readBudgetBlock(lockRoot, identity, exhausted, now());
          if (appBlocked) {
            recordGhCallLogEntry(logPath, { op: opLabel, attempt, points: 0, outcome: 'budget_blocked', resource, caller, w: isWrite, id: identity });
            return { status: 1, stdout: Buffer.alloc(0), stderr: Buffer.from(budgetBlockedMessage(appBlocked)) };
          }
          continue;
        }
        return { status: ghExitStatus(r), stdout: r.stdout || Buffer.alloc(0), stderr: stderrOut };
      }
    }
    // A reserved read makes exactly ONE attempt: no retry ladder or backoff can run it past its call bound (the freeze holds; the next tick re-reads). Budget-block recording above still runs.
    if (attempt >= maxAttempts || reserved) {
      recordGhCallLogEntry(logPath, { op: opLabel, attempt, points, outcome: 'retry_exhausted', caller, w: isWrite, id: identity });
      recordGhThrottleMetric('gh.throttle.rate_limited', 1, { op: opLabel, attempt, source: classifyRateLimitSignal(headers).kind, outcome: 'exhausted' });
      recordGhThrottleMetric('gh.throttle.exhausted', 1, { op: opLabel, attempt });
      return { status: ghExitStatus(r), stdout: r.stdout || Buffer.alloc(0), stderr: stderrOut };
    }
    const backoff = calibratedBackoffMs({ headers, attempt, tuning: retryTuning, nowMs: now(), headerCapMs });
    recordGhThrottleMetric('gh.throttle.rate_limited', 1, { op: opLabel, attempt, source: backoff.source, outcome: 'retry' });
    recordGhThrottleMetric('gh.throttle.backoff_ms', backoff.ms, { op: opLabel, attempt, source: backoff.source, unit: 'ms' });
    observeGh('waitFor', ['backoff'], () => sleep(backoff.ms));
  }
}

function parseThrottleEnvRepo() {
  return process.env.WE_GH_THROTTLE_OWNER_REPO || process.cwd();
}

/** #4064 — `gh-app-shim.mjs`'s generated shim invokes this CLI with the REAL `gh` binary's own absolute path
 *  in `WE_GH_THROTTLE_GH_BIN` (never the bare string `'gh'`, which would resolve back through the shim's own
 *  `PATH` override and recurse). Every other caller (a direct `node scripts/lib/gh-throttle.mjs <argv>`
 *  invocation, unchanged) leaves this unset and gets the pre-existing `'gh'` PATH search. */
function parseThrottleEnvBin() {
  return process.env.WE_GH_THROTTLE_GH_BIN || 'gh';
}

async function main(argv) {
  const repo = parseThrottleEnvRepo();
  const owner = process.env.WE_GH_THROTTLE_OWNER || `${process.pid}:${randomUUID()}`;
  const bin = parseThrottleEnvBin();
  // #gh-write-burst — `argv[1]` for THIS process is always `gh-throttle.mjs` itself (see `deriveGhCaller`), so
  // the standalone CLI passthrough (the gh App shim's own call path, #4064) is the one population that needs an
  // explicit caller signal from its invoker rather than getting it for free from its own script path.
  const caller = process.env.WE_GH_THROTTLE_CALLER || undefined;
  const { status, stdout, stderr } = runGhCliPassthrough(argv, { throttle: { repo, owner, caller }, bin });
  if (stdout && stdout.length) writeAllSync(1, stdout);
  if (stderr && stderr.length) writeAllSync(2, stderr);
  process.exitCode = status;
}

// Run the IO shell only when invoked directly (`node scripts/lib/gh-throttle.mjs <gh argv>`) — never on import,
// so every function above stays importable with no subprocess side effect.
if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main(process.argv.slice(2)).catch((e) => { process.stderr.write(`✗ gh-throttle error: ${String(e && e.stack || e)}\n`); process.exitCode = e?.ghEndedUnanswered ? GH_ENDED_UNANSWERED_EXIT : 1; });
}

// ── WIRING NOTE (the conveyor runner's own first real adoption — #3621) ──────────────────────────────────────
// This module wires into THREE real call sites, all inside the headless conveyor runner's every-tick mechanical
// passes (`skills-src/conveyor/runner.mjs#makeCliMechanicalPasses`, ticking every ~120s per
// `DEFAULT_TICK_INTERVAL_MS`) — the highest-volume, most-concurrent-with-itself population of `gh` callers on a
// busy host, per the incident this module exists to fix:
//   1. `we:scripts/lib/review-label-provider.mjs#createGhProvider`'s default `exec` — used, unmodified at their
//      own call sites, by THREE mechanical passes that run every tick: `conveyor/parked-pr-conflict-watch.mjs`
//      (sweep), `conveyor/review-round-tag.mjs`, and `conveyor/review-status-tag.mjs` (both dispatched per
//      review-owed PR inside the review-reconcile pass).
//   2. `we:scripts/conveyor/ci-queue-watch.mjs#defaultListRuns`'s default `exec` — the #3574 CI queue-wait
//      sample (`gh run list`), also run every tick.
//   3. `skills-src/conveyor/runner.mjs`'s own direct `gh repo view` slug resolution inside
//      `makeCliMechanicalPasses` (only paid when review work is actually owed, but on the runner's own hot
//      path, not a script it merely shells).
// See each file's own header/diff for how the seam was wired. The remaining ~79 of the 84 originally-grepped
// `gh`-calling files are NOT touched here — that migration is separate, larger follow-up work.
//
//   4. #4064 — `we:scripts/lib/gh-app-shim.mjs#renderGhShimScript`'s GENERATED shim (the `PATH`-shadowing `gh`
//      wrapper every dispatched session resolves a bare `gh` command to) now routes BOTH of its own real-`gh`
//      invocations (the tokened attempt and the inherited-auth fallback) through THIS CLI, via
//      `WE_GH_THROTTLE_GH_BIN=<the shim's own resolved REAL_GH path>` (see {@link parseThrottleEnvBin} above) —
//      so every `gh` call ANY dispatched session makes is now both on the App login AND paced by this same
//      cross-process cap, with no call-site migration needed at all (unlike adopters 1-3 above, which each
//      had to import and call this module themselves).
