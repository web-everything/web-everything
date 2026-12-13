import { pidIdentity, pidIdentityStamp, holderStartedBy } from '../lib/pid-alive.mjs';
/**
 * @file scripts/conveyor/fix-dispatch-claim.mjs
 * FIX-RUNNER-1 (S1): no fix or ci-heal launch while a runner stamped on either PR claim is live.
 * One table serves dispatch, the sweep and why: same-host kernel/identity proof decides death; unknown
 * identity stays live without expiry. Foreign-host runners use only their heartbeat TTL (10 minutes by
 * default), which this host never refreshes. Both passes and dispatchers refuse before admission effects.
 * A fix-run releases only its own pid/host stamp. A head moved during the CI wait ends superseded:
 * no agent, repair-attempt record, escalation or claim release. Two dispatcher processes racing in one
 * spawn window and runner-side leases remain outside S1 (FIX-RUNNER-LEASE).
 * @description #x0jphk5 (parent #4075, epic #3383) — THE REAL PER-(REPO, KIND, PR) CLAIM the fix-dispatch
 *   path was missing (see the CORRECTED section below, dup-heal-dispatch: the key was originally `(repo, pr,
 *   headSha)` — a real live incident proved that wrong, and this is the fixed shape). `we:skills-src/conveyor/reconcile-fix-dispatch-daemon.mjs`'s own header used to claim this
 *   was already covered by `we:scripts/operations/action-store.mjs`'s durable atomic ledger — FALSE on `main`
 *   (see that file's corrected header): `we:scripts/conveyor/reconcile-fix-dispatch.mjs`'s own dispatch
 *   decision never imported `action-store.mjs` at all, and its ONLY double-dispatch guard was a session-NAME
 *   match against a `claude agents --json --all` listing measured (`we:scripts/operations/dispatch-lane-io.mjs`)
 *   to lag 26+ seconds behind the real spawn. Two dispatchers reading that stale listing within the lag window
 *   (the new daemon plus `we:skills-src/conveyor/runner.mjs`'s own mechanical pass, deliberately run side by
 *   side for a bake period; or a restarted daemon racing a still-live prior instance) could both decide
 *   "nothing live" and both dispatch the same `fix-<pr>` / `ci-heal-<pr>`.
 *
 * THE PRIMITIVE IS REUSED, NOT REINVENTED. This is exactly `we:scripts/readiness/file-locks.mjs`'s own
 * O_EXCL-mkdir / heartbeat-TTL-lease / dead-holder-reclaim design (#1936) — that file's own header already
 * argues the correctness case (atomic across separate invocations with no daemon; TTL as the reclaim floor).
 * This module is a THIN naming/keying layer over it: the "path" `file-locks.mjs` locks is, here, a synthetic
 * resource key `fix-dispatch:<repo>:<kind>:<pr>`, never a real file on disk — `file-locks.mjs` never
 * assumes its `path` argument is openable, only that it is a stable string to key a lock dir off.
 *
 * ROOT: THE SHARED COORDINATION SIDECAR, NOT A CHECKOUT-LOCAL DIR. `file-locks.mjs`'s own default root
 * (`.claude/locks` under a checkout) is deliberately checkout-local — it exists to serialize EDITS to files in
 * ONE central checkout. This claim instead has to be seen by every dispatcher regardless of which checkout it
 * runs from (the daemon's own clone, a lane, a CI runner), so it is pinned under
 * `we:scripts/operations/coordination-root.mjs`'s own `resolveCoordinationRoot()` — the SAME operator-owned,
 * `WE_COORDINATION_ROOT`-overridable sidecar `action-store.mjs` itself uses ("all checkouts coordinate through
 * one operator-owned sidecar, never checkout-local state" — that file's own header).
 *
 * WHY PID-LIVENESS FAST-RECLAIM IS DELIBERATELY NEVER USED HERE (the one place this module intentionally
 * departs from a typical `file-locks.mjs` caller). `reclaimDecision`'s PID fast path exists for a lock held BY
 * the process that would still be doing the work if it were alive — here it is the opposite: the DISPATCHER
 * process that wins this claim exits normally, on purpose, moments after a successful spawn
 * (`reconcile-fix-dispatch.mjs` and `ci-heal-pr-dispatch.mjs` are both documented ONE-SHOT passes). Its pid
 * going away is completion, not a crash — treating that as evidence the claim is reclaimable would defeat the
 * whole point of holding the claim past the synchronous spawn call (the 26+s LISTING LAG is exactly the gap
 * this module exists to close). So `pidLiveness` is always passed as `'unknown'` here: only the TTL governs an
 * unreleased claim's reclaim, and only an explicit {@link releaseFixDispatchClaim} call (a refused/failed
 * attempt that spawned nothing, or — see the note below — a completion/reap signal) frees one early.
 *
 * Confirmed terminal sessions are released by the daemon's pre-dispatch refresh sweep.
 * Missing sessions retain the TTL grace; historical terminal rows cannot settle a new claim.
 *
 * CORRECTED (dup-heal-dispatch, 2026-09-27 LIVE INCIDENT): the resource key used to be `(repo, pr, headSha)` —
 * a NEW push to the SAME pr was, deliberately, a free/independent slot (see the old version of {@link
 * fixDispatchResource}'s own docblock: "a new head sha is free to claim its own slot rather than being blocked
 * by a stale claim for a commit that's no longer current"). That reasoning is right for a commit pushed by
 * SOMEONE ELSE after the original work is done, and WRONG for the commit the SAME still-working dispatched
 * session pushes as part of doing its own job — which is exactly what a `ci-heal`/`fix` agent does (it commits
 * a repair, `git push`es, CI reruns). LIVE-CAUGHT 22:16 ET: three concurrent `ci-heal-2784` sessions and three
 * `ci-heal-2783` (replay of the real recovered claim files under `~/workspace/.operations/coordination/
 * fix-dispatch-claims/` shows 3-4 DISTINCT claims per PR, each on a DIFFERENT `headSha`, each held by a
 * DIFFERENT daemon pid across a few restarts within the same hour) — every one of those pushes rotated the
 * claim's own resource key out from under the still-live session that made the push, reopening the exact
 * listing-lag window this claim exists to close, every time.
 *
 * THE FIX: the resource key drops `headSha` — it is now `(repo, kind, pr)` (`headSha` stays recorded in
 * `meta` for diagnostics only, never part of the identity). `kind` (`'fix'` | `'ci-heal'`, mirroring
 * `we:scripts/conveyor/reconcile-core.mjs#bindAgents`'s own name-based PATH 2 population) is ALSO new — the
 * pre-incident key carried no kind at all, so a `fix` claim and a `ci-heal` claim for the same PR would have
 * silently shared one slot; today's two real dispatch call sites (`we:scripts/conveyor/
 * reconcile-fix-dispatch.mjs#dispatchFix`/`#tryResumeFix` pass `'fix'`, `we:scripts/operations/
 * ci-heal-pr-dispatch.mjs#dispatchCiHeal` passes `'ci-heal'`) now say so explicitly.
 *
 * TTL TIED TO SESSION LIVENESS, PLUS THE SPAWN-LISTING-LAG GRACE THE PLAIN TTL ALREADY GAVE. Dropping `headSha`
 * from the key makes the claim outlive an in-flight session's own commits, but a session that runs LONGER than
 * `DEFAULT_FIX_DISPATCH_CLAIM_TTL_MINUTES` would still see its own claim go stale and get reclaimed out from
 * under it. {@link refreshLiveFixDispatchClaims} is the fix: called once per daemon tick (see
 * `we:skills-src/conveyor/reconcile-fix-dispatch-daemon.mjs`'s own IO shell), it reads every held claim, checks
 * — via the SAME name-based liveness `bindAgents`'s own PATH 2 already trusts ({@link isClaimSessionLive}) —
 * whether a live, non-terminal session still carries that `(repo, kind, pr)`'s own session name, and
 * heartbeat-refreshes ONLY those. A terminal session from the current dispatch releases its claim;
 * an unknown/missing session retains the plain TTL to cover spawn-listing lag. Old terminal sessions
 * sharing the same name cannot release a new dispatch's claim.
 */
import { makeAwaitingVerifyResolver } from './await-verify.mjs';
import { hostname } from 'node:os';
import {
  reserve, readLockEntry, releaseLockDir, releaseLockDirIf, heartbeat, isLeaseExpired, lockDirFor,
} from '../readiness/file-locks.mjs';
import {
  DEFAULT_FIX_DISPATCH_CLAIM_TTL_MINUTES, fixDispatchClaimRoot, fixDispatchResource, readFixDispatchClaim,
  fixDispatchSessionName, listFixDispatchClaims, MAX_FIX_DISPATCH_CLAIM_REFRESH_MS,
} from './fix-claim-store.mjs';
import { defaultListAgents } from '../operations/dispatch-lane-io.mjs';
import { listWrappedWorkerAgents } from '../operations/worker-wrapper-launch.mjs';
import { startedAtMs } from './reconcile-core.mjs';
import { readdirSync, statSync, readFileSync, writeFileSync, renameSync, unlinkSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { dirname, join as joinPath, basename } from 'node:path';

/** Newest activity (ms) of the holder: the SAME transcript-tail read the hung detector uses for the main transcript
 *  (so a missing, unreadable or partly unparseable transcript is unknown, exactly as `readHungInfo` treats it), and the
 *  newest mtime of any bound subagent transcript. Null = unknown; callers fail closed and keep the claim. */
export function transcriptActivityMs(row, { tail = readTranscriptTailActivity, stat = statSync, list = readdirSync } = {}) {
  let t;
  try { t = tail(row, { tailLines: 15, maxBytes: 400_000, fieldMax: 200 }); } catch { return null; }
  if (!t || t.hadUnparseableLine || !Number.isFinite(t.lastActivityMs)) return null;
  const file = t.file;
  let newest = t.lastActivityMs;
  const subDir = joinPath(dirname(file), basename(file, '.jsonl'), 'subagents');
  let names;
  try { names = list(subDir); } catch (e) {
    if (e?.code === 'ENOENT' || e?.code === 'ENOTDIR') return newest; // no subagents were ever bound
    return null; // unreadable child activity is unknown: fail closed
  }
  for (const f of names) {
    if (!f.endsWith('.jsonl')) continue;
    try { newest = Math.max(newest, stat(joinPath(subDir, f)).mtimeMs); } catch (e) {
      if (e?.code === 'ENOENT') continue; // vanished between listing and stat
      return null;
    }
  }
  return newest;
}
import { readHungInfo, readTranscriptTailActivity, resolveHungThresholdMs, PENDING_CALL_GRACE_MULTIPLIER } from './hung-session.mjs';
import { isPidAlive } from '../lib/dispatch-throttle.mjs';
import { cascadePolicy, readPlatformPreferences } from '../lib/policy-cascade.mjs';
import { execFileSyncThrottled } from '../lib/gh-throttle.mjs';
import { sleepSyncMs } from '../readiness/drain-lock.mjs';
import { ghRepoSlug } from '../lib/constellation-repos.mjs';
import { appendDaemonEvent } from '../lib/daemon-events.mjs';

/** Resolve the idle-head release window and retain its effective policy provenance. */
export function resolveIdleClaimRelease({ env = process.env, platform } = {}) {
  if (platform === undefined) platform = readPlatformPreferences({ env }).prefs;
  const rawMinutes = env?.WE_IDLE_CLAIM_RELEASE_MINUTES;
  const rawEnabled = env?.WE_IDLE_CLAIM_RELEASE_ENABLED;
  const c = cascadePolicy('fixLoop.idleClaimRelease', null, {
    env, platform: platform?.fixLoop?.idleClaimRelease ?? null,
    standard: { enabled: true, idleMinutes: 30 },
    envValues: {
      enabled: rawEnabled === '1' ? true : rawEnabled === '0' ? false : rawEnabled,
      idleMinutes: typeof rawMinutes === 'string' && rawMinutes.trim() ? Number(rawMinutes) : rawMinutes,
    },
    valid: {
      enabled: v => typeof v === 'boolean',
      idleMinutes: v => typeof v === 'number' && Number.isFinite(v) && v > 0,
    },
  });
  return { ...c.value, sources: c.sources, invalid: c.invalid };
}

export function readPrHead({ repo, pr }) {
  try {
    const data = JSON.parse(execFileSyncThrottled('gh', [
      'pr', 'view', String(pr), '--repo', ghRepoSlug(repo), '--json', 'headRefOid',
    ], { encoding: 'utf8', timeout: 30_000, maxBuffer: 1024 * 1024 }));
    return typeof data?.headRefOid === 'string' && data.headRefOid.trim() ? data.headRefOid : null;
  } catch { return null; }
}

// Closure is optional evidence: spend at most one former per-read timeout across the whole sweep.
const PR_STATE_SWEEP_BUDGET_MS = 30_000;
const QUARANTINE_RECORD_WAIT_MS = 30_000;

export function readPrState({ repo, pr }, { remainingMs = null } = {}) {
  try {
    const options = { encoding: 'utf8', timeout: 30_000, maxBuffer: 1024 * 1024 };
    if (remainingMs !== null) {
      const timeLeft = () => {
        const left = Math.floor(remainingMs());
        if (!Number.isFinite(left) || left <= 0) throw new Error('PR-state sweep budget exhausted');
        return Math.min(30_000, left);
      };
      options.timeout = timeLeft();
      options.throttle = {
        acquireTimeoutMs: options.timeout,
        // Admission, retries, diagnostic probes and nested gh shims share this deadline.
        execOptions: current => ({ ...current, timeout: Math.min(current.timeout ?? Infinity, timeLeft()) }),
        sleep: ms => { sleepSyncMs(Math.min(ms, timeLeft())); timeLeft(); },
      };
    }
    const data = JSON.parse(execFileSyncThrottled('gh', [
      'pr', 'view', String(pr), '--repo', ghRepoSlug(repo), '--json', 'state',
    ], options));
    return ['OPEN', 'CLOSED', 'MERGED'].includes(data?.state) ? data.state : null;
  } catch { return null; } // unknown closure evidence retains the claim
}

/** Existing callers may ignore the result; quarantine waits for the writer's success contract. */
export function recordIdleRelease(event, recordEvent = appendDaemonEvent) {
  try { return Promise.resolve(recordEvent(event)).then(value => value !== false, () => false); }
  catch { return Promise.resolve(false); } // event storage never interrupts the sweep
}

// Overlapping sweeps share a pending record for at most 30 seconds, then retry without a success stamp.
const quarantineInFlight = new Map();
const quarantineIdentity = current => ({
  owner: current.owner,
  claimedAt: current.meta.claimedAt,
  runnerPid: ['number', 'string'].includes(typeof current.meta.runnerPid) ? current.meta.runnerPid : null,
  headSha: current.meta.headSha ?? null,
});
function matchesQuarantineStamp(stamp, identity) {
  return stamp !== null && typeof stamp === 'object' && !Array.isArray(stamp)
    && typeof stamp.owner === 'string' && typeof stamp.claimedAt === 'string'
    && (stamp.runnerPid === null || ['number', 'string'].includes(typeof stamp.runnerPid))
    && (stamp.headSha === null || typeof stamp.headSha === 'string')
    && Object.keys(identity).every(field => stamp[field] === identity[field]);
}

function writeQuarantineStamp(dir, identity, nowIso, stampFs) {
  const temp = joinPath(dir, `quarantined.json.${process.pid}.${randomUUID()}.tmp`);
  try {
    stampFs.writeFileSync(temp, `${JSON.stringify({ ...identity, at: nowIso() })}\n`, 'utf8');
    stampFs.renameSync(temp, joinPath(dir, 'quarantined.json'));
  } catch {
    // Missing directory or failed persistence leaves no stamp: retry emission on the next sweep.
    try { stampFs.unlinkSync(temp); } catch { /* best effort after a partial write or vanished directory */ }
  }
}

// The light store helpers live in `fix-claim-store.mjs` (no dispatch graph — see its header); re-exported here so
// every existing importer of this module is unchanged.
export {
  DEFAULT_FIX_DISPATCH_CLAIM_TTL_MINUTES, fixDispatchClaimRoot, fixDispatchResource, readFixDispatchClaim,
  fixDispatchSessionName, listFixDispatchClaims, MAX_FIX_DISPATCH_CLAIM_REFRESH_MS,
};

/** This PROCESS's own claim identity — `hostname:pid`, mirroring `file-locks.mjs`'s own documented convention
 *  ("owner already uniquely names one process for its whole lifetime… embeds the pid"). Two different real
 *  dispatcher processes — even on the same host — never collide on this string, so a genuine second dispatcher
 *  is never mistaken for a reentrant "already mine" re-acquire. */
export function fixDispatchClaimOwner({ host = hostname(), pid = process.pid } = {}) {
  return `${host}:${pid}`;
}

/** First matching row wins. Unknown local probes retain the runner; never probe a foreign pid locally. */
export function runnerVerdict(rec, { thisHost = hostname(), alive = isPidAlive, identity = pidIdentity, nowMs = Date.now() } = {}) {
  const { pid, host, runnerStart, runnerArgv, heartbeatAt, ttlMinutes = DEFAULT_FIX_DISPATCH_CLAIM_TTL_MINUTES } = rec;
  if (!Number.isSafeInteger(pid) || pid <= 0) return { live: false, row: 'R1', reason: `runner-pid-invalid (${pid})` };
  if (!host || host !== thisHost) {
    const heartbeatMs = Date.parse(heartbeatAt ?? '');
    const age = Number.isFinite(heartbeatMs) ? nowMs - heartbeatMs : Infinity;
    const live = age <= ttlMinutes * 60_000;
    return { live, row: 'R2', reason: live ? null : `runner-ttl-expired (host ${host})` };
  }
  try {
    if (alive(pid) === false) return { live: false, row: 'R3',
      reason: `${rec.borrowed ? 'borrowed' : 'wrapped'}-runner-dead (pid ${pid} is gone)` };
    const expectations = { expectStart: runnerStart, expectArgv: runnerArgv };
    if (!runnerStart || !runnerArgv) {
      // An incomplete best-effort stamp still has an upper bound on the runner's birth.
      // Legacy claims use their last heartbeat; the sweep pins it before renewing.
      const stampedMs = Date.parse(rec.runnerStampedAt ?? '');
      const startedBy = Number.isFinite(stampedMs) ? stampedMs : Date.parse(heartbeatAt ?? '');
      expectations.startedBy = Number.isFinite(startedBy) ? startedBy : null;
    }
    const verdict = identity(pid, expectations);
    if (verdict?.alive === false) return { live: false, row: 'R4', reason: `runner-identity-dead (${verdict.reason})` };
  } catch { return { live: true, row: 'R5', reason: 'runner-probe-unknown' }; }
  return { live: true, row: 'R5', reason: null };
}

export function runnerLiveness(rec, options) {
  return runnerVerdict(rec, options).live ? 'live' : 'dead';
}

/** Read both dispatch kinds: a live fix runner also holds off ci-heal, and vice versa. */
export function readLiveFixRunner({ repo, pr, claimRoot = fixDispatchClaimRoot(),
  thisHost = hostname(), alive = isPidAlive, identity = pidIdentity, nowMs = Date.now() } = {}) {
  for (const kind of ['fix', 'ci-heal']) {
    const entry = readFixDispatchClaim({ repo, pr, kind, lockRoot: claimRoot });
    if (!Number.isInteger(entry?.meta?.runnerPid)) continue;
    const meta = entry.meta;
    const verdict = runnerVerdict({ pid: meta.runnerPid, host: meta.host, runnerStart: meta.runnerStart,
      runnerArgv: meta.runnerArgv, runnerStampedAt: meta.runnerStampedAt, heartbeatAt: entry.heartbeatAt,
      ttlMinutes: meta.leaseMinutes ?? DEFAULT_FIX_DISPATCH_CLAIM_TTL_MINUTES, borrowed: meta.borrowed },
    { thisHost, alive, identity, nowMs });
    if (verdict.live) return { live: true, source: 'claim', kind, pid: meta.runnerPid, holder: entry.owner, row: verdict.row };
  }
  return { live: false };
}

/**
 * Take the claim for one `(repo, kind, pr)`. Atomic (`O_EXCL` mkdir, via {@link reserve}) across separate
 * processes with no daemon of its own; a stale (TTL-expired) claim is reclaimed automatically — see this
 * file's own header for why that TTL, not PID liveness, is the ONLY reclaim floor here (and for
 * {@link refreshLiveFixDispatchClaims}, which is what keeps a genuinely still-working session's claim from
 * ever reaching that TTL in the first place).
 * @param {{repo:string, pr:number, kind?:string, headSha?:string|null, scope?:string[]|null, owner?:string, sessionId?:string|null,
 *   pid?:number, host?:string, nowMs?:number, nowIso?:string, leaseMinutes?:number, lockRoot?:string}} o
 * @returns {{ok:boolean, reason:string, heldBy:string|null, resource:string, lockRoot:string}}
 */
export function acquireFixDispatchClaim({
  repo, pr, kind = 'fix', headSha = null, scope = null, borrowed = null, owner = fixDispatchClaimOwner(), sessionId = null,
  pid = process.pid, host = hostname(), nowMs = Date.now(), nowIso = new Date(nowMs).toISOString(),
  leaseMinutes = DEFAULT_FIX_DISPATCH_CLAIM_TTL_MINUTES, lockRoot = fixDispatchClaimRoot(),
} = {}) {
  if (!owner) throw new TypeError('acquireFixDispatchClaim requires an owner');
  const resource = fixDispatchResource({ repo, pr, kind });
  // `headSha` rides in `meta` only (diagnostics — which commit was in flight) — never part of the resource
  // identity above (see this file's own header for the live incident that made keying on it wrong).
  // `claimedAt` anchors {@link MAX_FIX_DISPATCH_CLAIM_REFRESH_MS}; a heartbeat re-writes `meta` verbatim, so it
  // survives every refresh. A reentrant same-owner re-acquire of a STILL-LIVE lease keeps the original
  // `claimedAt`; an expired leftover entry (claims are not released on success, and the daemon's `host:pid`
  // owner never changes) is a NEW dispatch and starts a fresh clock.
  const prior = readLockEntry(lockRoot, fixDispatchResource({ repo, pr, kind }));
  const claimedAt = prior?.owner === owner && prior?.meta?.claimedAt && !isLeaseExpired(prior, nowMs, leaseMinutes)
    ? prior.meta.claimedAt : nowIso;
  const meta = {
    host, sessionId, repo, pr, kind, headSha: headSha ?? null, claimedAt, leaseMinutes,
    // #4295 — declared scope (repo-qualified) so build/fix dispatch can serialize on overlap; omitted when unknown.
    ...(Array.isArray(scope) && scope.length ? { scope: scope.map(String) } : {}),
    // Card 87 — this fix runs in a BORROWED builder slot (`{executor, reason}`); the build daemon counts it there.
    ...(borrowed && typeof borrowed === 'object' && borrowed.executor ? { borrowed: { executor: String(borrowed.executor), reason: String(borrowed.reason ?? 'borrowed-build-slot') } } : {}),
  };
  // `pidLiveness` is ALWAYS 'unknown' — see this file's own header for why a fast PID-dead reclaim would be
  // actively wrong here (the acquiring dispatcher's own exit is expected completion, not a crash).
  const result = reserve(lockRoot, resource, owner, nowMs, nowIso, pid, 'unknown', leaseMinutes, meta);
  return { ...result, resource, lockRoot };
}

// Identity probes can block while another dispatcher replaces the claim or stamps a runner. Re-read only
// after probing and require the same dispatch and runner before using this fresh entry in a write/release.
function readUnchangedClaim(lockRoot, resource, expected) {
  const current = readLockEntry(lockRoot, resource);
  return current && current.owner === expected.owner
    && current.meta?.claimedAt === expected.meta?.claimedAt
    && current.meta?.runnerPid === expected.meta?.runnerPid ? current : null;
}

// A skipped observation breaks the idle window without renewing the lease. The store's rewrite accepts
// an explicit timestamp: retain the freshly read heartbeat rather than recording this sweep's time.
function clearClaimIdleHead(lockRoot, resource, expected) {
  if (!Object.hasOwn(expected.meta ?? {}, 'idleHead')) return;
  const current = readUnchangedClaim(lockRoot, resource, expected);
  if (!current || !Object.hasOwn(current.meta ?? {}, 'idleHead')) return;
  const meta = { ...current.meta };
  delete meta.idleHead;
  heartbeat(lockRoot, resource, current.owner, current.heartbeatAt, current.pid ?? null, meta);
}

/**
 * Stamp the borrowed runner's pid onto the claim it was launched under, so the cap and the claim sweep can tell a live
 * borrowed fix from a dead one. Owner-checked (never rewrites a claim someone else now holds). Best effort.
 * @returns {boolean} whether the stamp landed
 */
export function stampBorrowedRunnerPid({
  repo, pr, kind = 'fix', owner, pid, runnerStart, runnerArgv, identityOf = pidIdentityStamp,
  nowIso = new Date().toISOString(), lockRoot = fixDispatchClaimRoot(),
} = {}) {
  if (!owner || !Number.isInteger(pid) || pid <= 0) return false;
  const resource = fixDispatchResource({ repo, pr, kind });
  const entry = readLockEntry(lockRoot, resource);
  if (!entry || entry.owner !== owner) return false;
  if (runnerStart == null || runnerArgv == null) {
    let stamp;
    try { stamp = identityOf(pid); } catch { stamp = null; }
    runnerStart ??= stamp?.runnerStart ?? null;
    runnerArgv ??= stamp?.runnerArgv ?? null;
  }
  const current = readUnchangedClaim(lockRoot, resource, entry);
  if (!current) return false;
  return heartbeat(lockRoot, resource, owner, nowIso, current.pid ?? null, {
    ...(current.meta ?? {}), runnerPid: pid, runnerStart, runnerArgv, runnerStampedAt: nowIso,
  });
}

/** Release only dispatch claims minted for the session that just posted its stand-down. */
export function releaseSessionFixDispatchClaims({ repo, pr, who, runnerPid, host, fsDeps, lockRoot = fixDispatchClaimRoot() } = {}) {
  const released = [];
  const skipped = [];
  for (const kind of ['fix', 'ci-heal']) {
    const entry = readFixDispatchClaim({ repo, pr, kind, lockRoot });
    if (!entry) { skipped.push({ kind, reason: 'absent' }); continue; }
    let name;
    try { name = fixDispatchSessionName({ repo, pr, kind }); }
    catch { skipped.push({ kind, reason: 'unknown-session' }); continue; }
    if (name !== who) { skipped.push({ kind, reason: 'session-mismatch' }); continue; }
    if (runnerPid !== undefined) {
      if (!Number.isSafeInteger(runnerPid) || runnerPid <= 0 || !host
        || entry.meta?.runnerPid !== runnerPid || entry.meta?.host !== host) {
        skipped.push({ kind, reason: 'runner-mismatch' }); continue;
      }
      if (releaseLockDirIf(lockRoot, fixDispatchResource({ repo, pr, kind }), entry, fsDeps)) released.push({ kind, owner: entry.owner });
      else skipped.push({ kind, reason: 'claim-changed' });
      continue;
    }
    const result = releaseFixDispatchClaim({ repo, pr, kind, owner: entry.owner, lockRoot });
    if (result.released) released.push({ kind, owner: entry.owner });
    else skipped.push({ kind, reason: result.reason });
  }
  return { released, skipped };
}

/**
 * Release a claim this `owner` holds. A no-op (never throws, never touches a lock it does not own) when the
 * claim is already gone or owned by someone else — the caller learns why via `reason`, but nothing is torn
 * down out from under a legitimate different holder (e.g. one that reclaimed it after our own TTL lapsed).
 * @param {{repo:string, pr:number, kind?:string, owner:string, lockRoot?:string}} o
 * @returns {{released:boolean, reason?:string, heldBy?:string|null}}
 */
export function releaseFixDispatchClaim({
  repo, pr, kind = 'fix', owner, lockRoot = fixDispatchClaimRoot(),
} = {}) {
  if (!owner) throw new TypeError('releaseFixDispatchClaim requires an owner');
  const resource = fixDispatchResource({ repo, pr, kind });
  const current = readLockEntry(lockRoot, resource);
  if (!current) return { released: false, reason: 'absent' };
  if (current.owner !== owner) return { released: false, reason: 'not-owner', heldBy: current.owner };
  releaseLockDir(lockRoot, resource);
  return { released: true };
}

/** we:scripts/conveyor/fix-dispatch-claim.mjs#isClaimSessionLive — is there a LIVE, non-terminal session
 *  still carrying `(repo, kind, pr)`'s own dispatched name, in a `claude agents --json --all`-shaped listing?
 *  `'done'`/`'stopped'`/`'failed'` are terminal — mirrors `we:scripts/conveyor/health-smells/
 *  red-pr-unattended.mjs`'s own exact liveness convention (`state !== 'done' && state !== 'stopped' && state
 *  !== 'failed'`), reused rather than re-derived so "live" means the same thing everywhere this repo asks it.
 *  Pure — the caller supplies `agentsAll` (a real caller reads it fresh; a test hands in a fixture).
 * @param {{repo:string, pr:number, kind?:string, agentsAll:Array<object>}} o
 * @returns {boolean}
 */
export function isClaimSessionLive({ repo, pr, kind = 'fix', agentsAll, name: nameOverride = null }) {
  // fix-procedure: a `kind:'fixing'` claim names its session in `meta.who` (any fixer identity), not a minted
  // `<kind>-<pr>` slug — `mintSessionSlug` would throw on the kind — so the caller passes the name directly.
  const name = nameOverride ?? fixDispatchSessionName({ repo, pr, kind });
  return (Array.isArray(agentsAll) ? agentsAll : []).some((a) => (
    a && String(a.name ?? '') === name
    && a.state !== 'done' && a.state !== 'stopped' && a.state !== 'failed'
    // PR #2789 review: raw `state` lies for a HUNG session (it keeps reading 'working' until reaped). Honor the
    // same upstream AGENT-level finished verdicts `reconcile-core.mjs#assessLiveness` already trusts.
    && a.hung !== true && a.selfReportedDone !== true && a.authExpired !== true
  ));
}

/** Absolute ceiling on how long {@link refreshLiveFixDispatchClaims} keeps ONE claim alive, measured from its
 *  original acquire (`meta.claimedAt`). A backstop for a session that reads live forever while not actually
 *  progressing and that no hung detector caught: past this, the refresh stops and the plain TTL reclaims it.
 *  Well above any real fix/ci-heal run, and above `hung-session.mjs`'s own 30-min hung threshold. */
// MAX_FIX_DISPATCH_CLAIM_REFRESH_MS is shared with the strict store reader.

/** Missing owners can be released only after this spawn/listing-lag grace and a readable listing.
 * Unknown evidence retains the claim for the existing TTL/operator inspection path. */
export const STALE_GONE_GRACE_MS = 30 * 60 * 1000;

/** Twenty minutes covers the observed 7–14 minute gaps between live daemon sweeps.
 * A longer gap (daemon down or machine asleep) is unobserved time and must not count toward the idle release window. */
export const MAX_IDLE_CLAIM_OBSERVATION_GAP_MS = 20 * 60_000;

// Preserve source-level completeness evidence when joining the two inventories.
function listFreshClaimAgents() {
  const sources = [defaultListAgents({ all: true, fresh: true }), listWrappedWorkerAgents()];
  const rows = sources.flatMap(source => Array.isArray(source) ? source : []);
  if (sources.some(source => !Array.isArray(source) || source.incomplete != null)) {
    Object.defineProperty(rows, 'incomplete', { value: sources.map(source => source?.incomplete ?? 'unreadable source') });
  }
  return rows;
}

/**
 * we:scripts/conveyor/fix-dispatch-claim.mjs#refreshLiveFixDispatchClaims — THE FIX for a claim outliving a
 * genuinely still-working session past its own TTL (see this file's own header). Called once per daemon tick
 * (the IO shell, `we:skills-src/conveyor/reconcile-fix-dispatch-daemon.mjs`), BEFORE that tick's own
 * `fix`/`ci-heal` dispatch attempts: reads every held claim ({@link listFixDispatchClaims}), and for each one
 * whose `(repo, kind, pr)` still names a LIVE, non-terminal session ({@link isClaimSessionLive}, ONE shared
 * `agentsAll` read for the whole sweep — never one `claude agents --json --all` call per claim),
 * heartbeat-refreshes it (`file-locks.mjs#heartbeat`) so its TTL never lapses while the session is real. A
 * claim with a terminal session from this dispatch is released before overlap admission, even while its PR
 * remains in review. A readable non-empty listing with no owner row releases a runnerless claim after
 * {@link STALE_GONE_GRACE_MS} since both acquire and last heartbeat, and after the configured lease expires;
 * fixing claims are exempt. Incomplete or unknown evidence retains the TTL/operator inspection fallback. Old terminal rows cannot release
 * a new dispatch sharing their name. PR labels/head changes alone never release a live session's claim.
 *
 * A held claim without an integer runnerPid that reaches a quarantine site past grace is first checked for
 * PR closure and released as `pr-closed` only with proof that its worker stopped, when its PR is MERGED,
 * or CLOSED with a non-`fixing` kind; otherwise
 * `stale-claim-quarantined` is recorded once per (owner, claimedAt, runnerPid, headSha) identity for as long as
 * that identity's sidecar stamp persists, retried on later sweeps until recordEvent reports success, with no
 * durable-delivery guarantee beyond recordEvent's own. `quarantined.json` never rewrites `lock.json`.
 * Failed/unknown PR reads retain the claim. A synchronous throw, rejected Promise or exactly false record
 * result leaves it unstamped; failed stamp persistence after success permits another emit next sweep.
 * An unsettled record stops suppressing retries after 30 seconds; only recorded success earns a stamp.
 * Recording and stamping settle asynchronously; this sweep and its return value stay synchronous.
 * Live, awaiting-verification and unproven workers stay held on closure. PR-state reads follow the heartbeat
 * pass, sharing a 30-second deadline further bounded by every refreshed claim's remaining lease (with one
 * second reserved for returning to the dispatcher), including throttle waits and retries. Exhaustion logs
 * the retained-claim/operator-inspection fallback and defers remaining closure checks to the next sweep.
 * At the nameless branch, session-gone keeps precedence and its fixing exemption; without worker-stop proof
 * PR closure cannot release a fixing claim, and that branch stays silent. Integer runnerPid
 * claims remain exclusively governed by the existing runner branch (and its preceding ceiling).
 *
 * PR #2789 review hardening:
 *  - HUNG: every candidate agent row is first run through `hung-session.mjs#readHungInfo` (injectable as
 *    `hungInfoFor`) — the SAME detector `reconcile-pass.mjs` feeds `markHungSessions` — so a session stuck at
 *    `state: 'working'` with a stale transcript is not "live" here either.
 *  - CEILING: past {@link MAX_FIX_DISPATCH_CLAIM_REFRESH_MS} since `meta.claimedAt`, a claim is never refreshed.
 *  - OWNERSHIP: after all identity probes, the entry is RE-READ immediately before each heartbeat/release and
 *    skipped unless owner, claimedAt and runnerPid still match the probed entry. A replaced dispatch or newly
 *    stamped runner is skipped, not overwritten/released. (Read-then-write, not atomic: the residual window is
 *    the microseconds between that re-read and the write.)
 *  - A session judged hung, or older than the ceiling, deliberately LOSES its claim to the plain TTL — so a
 *    genuinely slow-but-alive run past those bounds can be re-dispatched. That matches the reaper's own view.
 *  - SYNC ONLY: `listAgentsAll` must return an array; a Promise throws, rather than reading as "no agents".
 * Await records (we:scripts/conveyor/await-verify.mjs) keep deliberately ended turns live for their own
 * PR. They bypass terminal release but retain the owner re-read and four-hour refresh ceiling; successful
 * await heartbeats are also reported under `awaiting` (omitted when empty).
 *
 * When every non-terminal session row is idle, a readable PR head starts an `idleHead` clock in claim
 * metadata. An unchanged head for the configured window releases the owner-checked claim and records an
 * event. Head movement or an observation gap beyond 20 minutes restarts the clock; this bound covers the
 * observed 7–14 minute live sweep cadence while excluding longer downtime or sleep gaps.
 * Any sweep without an idle observation clears it without extending the lease on skipped claims, so recovery
 * starts a full new window. Legacy clocks without
 * `lastSeen` also restart. Runner-pid and awaiting-verify claims are exempt from idle release.
 * @param {{lockRoot?:string, listAgentsAll?:Function, hungInfoFor?:Function, hungThresholdMs?:number,
 *   awaitingVerifyFor?:Function|null, idleRelease?:object, prHeadFor?:Function, prStateFor?:Function,
 *   recordEvent?:Function, stampFs?:object,
 *   nowMs?:number, nowIso?:()=>string, monotonicNow?:()=>number}} [o]
 * @returns {{checked:number, refreshed:Array<{repo:string, pr:number, kind:string, headSha:string|null, owner:string}>}}
 */
export function refreshLiveFixDispatchClaims({
  lockRoot = fixDispatchClaimRoot(),
  listAgentsAll = listFreshClaimAgents,
  hungInfoFor = readHungInfo,
  awaitingVerifyFor = makeAwaitingVerifyResolver(),
  hungThresholdMs = resolveHungThresholdMs(),
  alive = isPidAlive,
  identity = pidIdentity,
  thisHost = hostname(),
  activityMsFor = transcriptActivityMs,
  idleRelease = resolveIdleClaimRelease(),
  prHeadFor = readPrHead,
  prStateFor = readPrState,
  recordEvent = appendDaemonEvent,
  stampFs = { writeFileSync, renameSync, unlinkSync },
  nowIso = () => new Date().toISOString(),
  nowMs = Date.parse(nowIso()),
  monotonicNow = () => performance.now(),
} = {}) {
  const claims = listFixDispatchClaims(lockRoot);
  if (!claims.length) return { checked: 0, refreshed: [] };
  const listed = listAgentsAll();
  if (listed && typeof listed.then === 'function') {
    throw new TypeError('refreshLiveFixDispatchClaims: listAgentsAll must be synchronous (got a Promise)');
  }
  const refreshed = [];
  const released = [];
  const awaiting = [];
  const pendingPrChecks = [];
  const protectedClaims = new Map();
  const prStates = new Map();
  const prStateDeadline = monotonicNow() + PR_STATE_SWEEP_BUDGET_MS;
  const remainingMs = () => {
    let leaseDeadline = Infinity;
    // Re-read every renewed lease before admission, each child execution and each throttle wait.
    // Unknown/replaced ownership or lease evidence defers optional closure reads, never a heartbeat.
    for (const [resource, entry] of protectedClaims) {
      const current = readUnchangedClaim(lockRoot, resource, entry);
      if (!current) return 0;
      const lease = current.meta.leaseMinutes ?? current.meta.ttlMinutes ?? DEFAULT_FIX_DISPATCH_CLAIM_TTL_MINUTES;
      const heartbeatMs = Date.parse(current.heartbeatAt);
      if (typeof lease !== 'number' || !Number.isFinite(lease) || lease <= 0 || !Number.isFinite(heartbeatMs)) return 0;
      leaseDeadline = Math.min(leaseDeadline, heartbeatMs + lease * 60_000 - 1_000);
    }
    const at = Date.parse(nowIso());
    if (!Number.isFinite(at)) return 0;
    return Math.floor(Math.min(prStateDeadline - monotonicNow(), leaseDeadline - at));
  };
  let prStateBudgetWarned = false;
  const stateFor = (repo, pr) => {
    const key = JSON.stringify([repo, pr]);
    if (!prStates.has(key)) {
      let state = null;
      try {
        if (remainingMs() > 0) {
          const value = prStateFor({ repo, pr }, { remainingMs });
          if (['OPEN', 'CLOSED', 'MERGED'].includes(value)) state = value;
        }
      } catch { /* failed PR evidence retains ownership; operator inspection remains available */ }
      if (!(remainingMs() > 0)) {
        state = null;
        if (!prStateBudgetWarned) {
          prStateBudgetWarned = true;
          console.warn('reconcile-fix-dispatch: PR-state sweep or live-lease budget exhausted; claims retained, closure checks deferred to next sweep; operator inspection remains available');
        }
      }
      prStates.set(key, state);
    }
    return prStates.get(key);
  };
  // Empty or malformed listings cannot prove absence. Require actual named rows, not just array length.
  const readableListing = Array.isArray(listed) && listed.incomplete == null && listed.length > 0
    && listed.every(a => a && a.incomplete == null && typeof a.name === 'string' && a.name.trim());
  for (const entry of claims) {
    const { repo, pr, kind, headSha = null, claimedAt = null } = entry.meta;
    const resource = fixDispatchResource({ repo, pr, kind });
    const claimedMs = Date.parse(claimedAt ?? '');
    const pastGoneGrace = Number.isFinite(claimedMs) && nowMs - claimedMs > STALE_GONE_GRACE_MS;
    const releaseStale = (reason, includeReason = true) => {
      if (!readUnchangedClaim(lockRoot, resource, entry)) return;
      const result = releaseFixDispatchClaim({ repo, pr, kind, owner: entry.owner, lockRoot });
      if (!result.released) return;
      protectedClaims.delete(resource);
      for (const rows of [refreshed, awaiting]) {
        const index = rows.findIndex(row => row.repo === repo && row.pr === pr && row.kind === kind && row.owner === entry.owner);
        if (index !== -1) rows.splice(index, 1);
      }
      released.push({ repo, pr, kind, owner: entry.owner, ...(includeReason ? { reason } : {}) });
      recordIdleRelease({ kind: 'stale-claim-released', repo, pr, daemon: 'reconcile-fix-dispatch',
        detail: { kind, reason, owner: entry.owner } }, recordEvent);
    };
    const quarantine = () => {
      if (!pastGoneGrace) return;
      // Finish all normal heartbeats before any synchronous closure read can stall the sweep.
      pendingPrChecks.push(() => {
        // Closure precedes dedup so an already stamped OPEN claim can still be released later.
        const state = stateFor(repo, pr);
        if ((state === 'MERGED' || (state === 'CLOSED' && kind !== 'fixing')) && workerStopped()) {
          releaseStale('pr-closed');
          return;
        }
        const current = readUnchangedClaim(lockRoot, resource, entry);
        if (!current) return;
        const identity = quarantineIdentity(current);
        const dir = lockDirFor(lockRoot, resource);
        try {
          if (matchesQuarantineStamp(JSON.parse(readFileSync(joinPath(dir, 'quarantined.json'), 'utf8')), identity)) return;
        } catch { /* absent/unreadable/malformed stamp is no delivery evidence: retry */ }
        const pendingKey = JSON.stringify([dir, identity.owner, identity.claimedAt, identity.runnerPid, identity.headSha]);
        if (quarantineInFlight.has(pendingKey)) return;
        const attempt = {};
        quarantineInFlight.set(pendingKey, attempt);
        const timer = setTimeout(() => {
          if (quarantineInFlight.get(pendingKey) === attempt) quarantineInFlight.delete(pendingKey);
        }, QUARANTINE_RECORD_WAIT_MS);
        timer.unref?.();
        const recorded = recordIdleRelease({ kind: 'stale-claim-quarantined', repo, pr, daemon: 'reconcile-fix-dispatch',
          detail: { kind, reason: 'owner-row-retained', owner: entry.owner } }, recordEvent);
        void recorded.then(success => {
          try { if (success) writeQuarantineStamp(dir, identity, nowIso, stampFs); }
          finally {
            clearTimeout(timer);
            if (quarantineInFlight.get(pendingKey) === attempt) quarantineInFlight.delete(pendingKey);
          }
        });
      });
    };
    // fix-procedure (`kind:'fixing'`, `we:scripts/conveyor/fix-procedure.mjs`): the holder's session name is
    // `meta.who`, not a minted slug — minting one would THROW on the unknown kind and crash this whole sweep.
    // A claim whose name cannot be resolved is skipped (left to its own TTL), never thrown over.
    let name = null;
    if (kind === 'fixing') name = entry.meta.who ? String(entry.meta.who) : null;
    else { try { name = fixDispatchSessionName({ repo, pr, kind }); } catch { name = null; } }
    if (!name) {
      clearClaimIdleHead(lockRoot, resource, entry);
      continue;
    }
    const namedRows = (Array.isArray(listed) ? listed : []).filter(a => a && String(a.name ?? '') === name);
    const workerStopped = () => {
      // Exact session bindings remain worker evidence after a rename. Keep named rows too:
      // an ambiguous/live sibling must still prevent a terminal row from proving a stop.
      const workerRows = (Array.isArray(listed) ? listed : []).filter(a => a
        && (String(a.name ?? '') === name || (entry.meta.sessionId && a.sessionId === entry.meta.sessionId)));
      if (!readableListing || !workerRows.length) return false;
      // Await records deliberately outlive a terminal turn. Failed verification evidence holds too.
      if (typeof awaitingVerifyFor === 'function') {
        for (const row of workerRows) {
          try { if (awaitingVerifyFor(row, { pr })?.awaiting === true) return false; }
          catch { return false; }
        }
      }
      const bound = row => entry.meta.sessionId ? row.sessionId === entry.meta.sessionId
        : Number.isFinite(claimedMs) && startedAtMs(row.startedAt) >= claimedMs;
      if (!workerRows.some(row => !['done', 'stopped', 'failed'].includes(row.state))
        && workerRows.some(row => ['done', 'stopped', 'failed'].includes(row.state) && bound(row))) return true;
      const active = workerRows.filter(row => !['done', 'stopped', 'failed'].includes(row.state));
      if (!active.length || !active.every(row => bound(row) && Number.isInteger(row.pid))) return false;
      return active.every(row => {
        try { return identity(row.pid, { startedBy: holderStartedBy(row, startedAtMs) })?.alive === false; }
        catch { return false; }
      });
    };
    const boundSessionPresent = entry.meta.sessionId && Array.isArray(listed)
      && listed.some(a => a?.sessionId === entry.meta.sessionId);
    // A bound session under another name proves presence, but does not authorize name-based lifecycle actions.
    if (namedRows.length === 0 && boundSessionPresent && !Number.isInteger(entry.meta.runnerPid)) {
      quarantine();
      clearClaimIdleHead(lockRoot, resource, entry);
      continue;
    }
    const heartbeatMs = Date.parse(entry.heartbeatAt);
    const leaseMinutes = entry.meta.leaseMinutes ?? DEFAULT_FIX_DISPATCH_CLAIM_TTL_MINUTES;
    const staleHeartbeat = Number.isFinite(heartbeatMs) && nowMs - heartbeatMs > STALE_GONE_GRACE_MS
      && typeof leaseMinutes === 'number' && Number.isFinite(leaseMinutes) && leaseMinutes > 0
      && nowMs - heartbeatMs > leaseMinutes * 60_000;
    // Malformed runner metadata can still use session liveness, but never proves runner absence.
    if (!Number.isInteger(entry.meta.runnerPid) && namedRows.length === 0) {
      if (kind !== 'fixing' && entry.meta.runnerPid == null && readableListing && pastGoneGrace && staleHeartbeat) releaseStale('session-gone');
      clearClaimIdleHead(lockRoot, resource, entry);
      continue;
    }
    if (Number.isFinite(claimedMs) && nowMs - claimedMs > MAX_FIX_DISPATCH_CLAIM_REFRESH_MS) {
      if (!Number.isInteger(entry.meta.runnerPid) && namedRows.length) quarantine();
      clearClaimIdleHead(lockRoot, resource, entry);
      continue;
    }
    // A BORROWED (non-Claude) fix, or (117 S3b) a Claude fix / ci-heal run through the detached worker wrapper, has no
    // `claude agents` row: its liveness is its runner pid. Dead -> release now, with a reason; alive -> heartbeat.
    // (No pid stamped yet -> falls through to the plain TTL like any new claim.)
    if (Number.isInteger(entry.meta.runnerPid)) {
      const verdict = runnerVerdict({ pid: entry.meta.runnerPid, host: entry.meta.host,
        runnerStart: entry.meta.runnerStart, runnerArgv: entry.meta.runnerArgv, runnerStampedAt: entry.meta.runnerStampedAt,
        heartbeatAt: entry.heartbeatAt, ttlMinutes: leaseMinutes, borrowed: entry.meta.borrowed },
      { thisHost, alive, identity, nowMs });
      // A foreign heartbeat belongs to its own host. Local observation never extends that lease.
      if (verdict.live && verdict.row === 'R2') continue;
      const heartbeatAt = verdict.live ? nowIso() : null;
      const cur = readUnchangedClaim(lockRoot, resource, entry);
      if (!cur) continue;
      if (!verdict.live) {
        releaseStale(verdict.reason);
      } else {
        const meta = { ...cur.meta };
        if (!Number.isFinite(Date.parse(meta.runnerStampedAt ?? ''))) meta.runnerStampedAt = cur.heartbeatAt;
        delete meta.idleHead;
        if (heartbeat(lockRoot, resource, cur.owner, heartbeatAt, cur.pid ?? null, meta)) {
          protectedClaims.set(resource, entry);
          refreshed.push({ repo, pr, kind, headSha, owner: entry.owner });
        }
      }
      continue;
    }
    // Idle release only speaks for rows POSITIVELY bound to this claim (same sessionId, or — for a claim without
    // one — started at/after the claim): an older same-named idle session must never release a newer dispatch.
    const boundToClaim = (a) => (entry.meta.sessionId
      ? a.sessionId === entry.meta.sessionId
      : Number.isFinite(claimedMs) && startedAtMs(a.startedAt) >= claimedMs);
    const agentsAll = namedRows
      .map((a) => {
        let info = null;
        try { info = hungInfoFor(a, nowMs, hungThresholdMs); } catch { info = null; }
        if (info?.hung !== true) return a;
        // The real hung detector flags a silent idle holder after the hung threshold (30 min by default), long
        // before the idle-release quiet floor (90 min): marking it hung here would drop the row out of
        // isClaimSessionLive and skip the idle-release code below forever. An idle row bound to THIS claim with no
        // pending tool call is owned by that path (quietLongEnough, awaiting-verify and unchanged-head checks keep
        // it fail closed). A hung verdict that names a pending call past its grace is kept as hung. The exemption defers
        // to the idle-release path, so it only applies while that path is enabled: with it off (platform setting or
        // WE_IDLE_CLAIM_RELEASE_ENABLED) a silent holder stays hung and its claim falls to the TTL, never held forever.
        if (idleRelease.enabled && a.state === 'idle' && boundToClaim(a) && info.reason === 'stale-no-activity') return a;
        return { ...a, hung: true };
      });
    const isAwaiting = typeof awaitingVerifyFor === 'function' && agentsAll.some((row) => {
      try { return awaitingVerifyFor(row, { pr })?.awaiting === true; } catch { return false; }
    });
    if (!isAwaiting && !isClaimSessionLive({ repo, pr, kind, agentsAll, name })) {
      // A terminal row must belong to THIS dispatch, not an older round with the
      // same reusable name. Missing/failed listings and the spawn-listing lag
      // are handled above. A live sibling always wins over old rows.
      // #3964 (2026-10-05): a fixer's own session starts before its fixing claim;
      // an exact sessionId match settles that claim regardless of start time.
      const settled = agentsAll.some((a) =>
        ['done', 'stopped', 'failed'].includes(a.state)
        && ((entry.meta.sessionId && a.sessionId === entry.meta.sessionId)
          || (Number.isFinite(claimedMs) && startedAtMs(a.startedAt) >= claimedMs)));
      if (settled) {
        releaseStale('settled-terminal-row', false);
      } else quarantine();
      clearClaimIdleHead(lockRoot, resource, entry);
      continue;
    }
    // A stale working row may point at a dead process, but reusable names alone cannot associate it with
    // this claim during listing lag. Every non-terminal row must belong to this claim; only claims without
    // a sessionId can fall back to start time. Ambiguous rows, unknown identities or missing pids retain it.
    const nonTerminal = agentsAll.filter((a) => !['done', 'stopped', 'failed'].includes(a.state));
    if (!isAwaiting && nonTerminal.length && nonTerminal.every((a) =>
      ((entry.meta.sessionId && a.sessionId === entry.meta.sessionId)
        || (!entry.meta.sessionId && Number.isFinite(claimedMs) && startedAtMs(a.startedAt) >= claimedMs))
      && Number.isInteger(a.pid))) {
      const identities = nonTerminal.map((a) => {
        // startedBy arms the pid-reuse guard (a process that launched after this row did is a different one);
        // an unreadable start time passes null, which skips only that check — unknown identity still retains.
        // (a wrapped worker's startedAt is its first launch, not its resumed child's: holderStartedBy returns null for it)
        try { return identity(a.pid, { startedBy: holderStartedBy(a, startedAtMs) }); } catch { return null; }
      });
      if (identities.every((verdict) => verdict?.alive === false)) {
        releaseStale(`session-identity-dead (${identities[0].reason})`);
        clearClaimIdleHead(lockRoot, resource, entry);
        continue;
      }
    }
    // A holder whose transcript (or a bound subagent's) changed inside the idle window is working, however idle it
    // reads at each sample; unreadable activity is unknown, so the claim is kept (fail closed).
    const quietLongEnough = (a) => {
      let at = null;
      try { at = activityMsFor(a); } catch { at = null; }
      // Minimum quiet = the hung detector's own pending-tool-call grace (threshold x multiplier, 90 min by default):
      // a transcript is silent during a long foreground call, which is not idleness.
      const quietMs = Math.max(idleRelease.idleMinutes * 60_000, hungThresholdMs * PENDING_CALL_GRACE_MULTIPLIER);
      return Number.isFinite(at) && nowMs - at >= quietMs;
    };
    const isIdle = nonTerminal.length > 0
      && nonTerminal.every((a) => a.state === 'idle' && boundToClaim(a) && quietLongEnough(a));
    let idleHeadSha = null;
    if (!isAwaiting && idleRelease.enabled && isIdle) {
      try {
        const sha = prHeadFor({ repo, pr });
        if (typeof sha === 'string' && sha.trim()) idleHeadSha = sha;
      } catch { /* unknown head: retain the claim and reset its idle clock below */ }
    }
    const heartbeatAt = nowIso();
    const current = readUnchangedClaim(lockRoot, resource, entry);
    if (!current) continue;
    // Write back the FRESHLY re-read entry (not the listing snapshot); a pre-`claimedAt` claim is stamped now so
    // the ceiling applies to it from here on.
    const meta = { ...(current.meta ?? entry.meta), claimedAt: current.meta?.claimedAt || heartbeatAt };
    if (idleHeadSha === null) delete meta.idleHead;
    if (idleHeadSha !== null) {
      const idleSince = meta.idleHead?.since;
      const idleSinceMs = typeof idleSince === 'string' ? Date.parse(idleSince) : NaN;
      const lastSeen = meta.idleHead?.lastSeen;
      const lastSeenMs = typeof lastSeen === 'string' ? Date.parse(lastSeen) : NaN;
      const restart = meta.idleHead?.sha !== idleHeadSha || !Number.isFinite(idleSinceMs)
        || !Number.isFinite(lastSeenMs) || lastSeenMs < idleSinceMs || nowMs < lastSeenMs
        || nowMs - lastSeenMs > MAX_IDLE_CLAIM_OBSERVATION_GAP_MS;
      const observedAt = new Date(nowMs).toISOString();
      meta.idleHead = { sha: idleHeadSha, since: restart ? observedAt : idleSince, lastSeen: observedAt };
      if (!restart && nowMs - idleSinceMs >= idleRelease.idleMinutes * 60_000) {
        const result = releaseFixDispatchClaim({ repo, pr, kind, owner: entry.owner, lockRoot });
        if (result.released) {
          released.push({ repo, pr, kind, owner: entry.owner,
            reason: `idle-head-unmoved (${Math.floor((nowMs - idleSinceMs) / 60_000)}m, ${idleRelease.idleMinutes} from ${idleRelease.sources.idleMinutes})` });
          recordIdleRelease({ kind: 'idle-claim-released', repo, pr, daemon: 'reconcile-fix-dispatch',
            detail: { kind, idleMinutes: idleRelease.idleMinutes, sources: idleRelease.sources,
              headSha: idleHeadSha, idleSince, owner: entry.owner } }, recordEvent);
        }
        continue;
      }
    }
    if (!heartbeat(lockRoot, resource, current.owner, heartbeatAt, current.pid ?? null, meta)) continue;
    protectedClaims.set(resource, entry);
    quarantine();
    if (isAwaiting) awaiting.push({ repo, pr, kind, owner: entry.owner });
    refreshed.push({
      repo, pr, kind, headSha, owner: entry.owner,
    });
  }
  for (const check of pendingPrChecks) check();
  return { checked: claims.length, refreshed, ...(released.length ? { released } : {}), ...(awaiting.length ? { awaiting } : {}) };
}
