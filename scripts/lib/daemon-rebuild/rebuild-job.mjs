#!/usr/bin/env node
/**
 * @file scripts/lib/daemon-rebuild/rebuild-job.mjs
 * @description #4126 (decision 4120, statute `#daemon-jobs`) — the clone rebuild's candidate build + live smoke
 *   run as a DETACHED DURABLE JOB (the shared job runtime, `../daemon-jobs-runtime.mjs`), so an opted-in daemon's
 *   tick never waits on a smoke. Live harm it removes (2026-10-09): the drain ran `rebuildClone` inline between
 *   passes and merged nothing while one smoke took 421 s, 434 s, then 1,002 s.
 *
 *   One file, two roles:
 *   1. TICK SIDE — {@link rebuildCloneAsJob}, what `rebuildClone` delegates to when the caller is opted in
 *      ({@link resolveRebuildAsJob}). Per tick it consumes finished outcomes, then runs the ordinary rebuild
 *      in ADOPT-ONLY mode before inspecting or reattaching jobs. A passed build wins even when main advanced;
 *      the existing matching and last-good checks still apply. With no ready candidate, it watches an in-flight
 *      job or queues one when the adoption pass says a build is due. It never builds or smokes.
 *   2. JOB CHILD — this file run as a script (the kind's `entry`) from a pinned code snapshot. Its one step spawns
 *      `daemon-rebuild.mjs --ready-only` as an ASYNC child (the smoke's synchronous children never starve this
 *      process's heartbeat), which runs the unchanged prepare → candidate worktree → live smoke → fallback / hold
 *      logic and, on a pass, records the ready candidate WITHOUT moving the clone. The swap is the daemon's next
 *      tick (step c above): a job never moves the tree a running pass reads.
 *
 *   node scripts/lib/daemon-rebuild/rebuild-job.mjs          # the job child (env from the runtime)
 */
import { spawn as spawnChild, execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { hostname } from 'node:os';
import {
  existsSync, mkdirSync, readFileSync, realpathSync, rmSync,
} from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { defineJobKind, kindRegistry } from '../daemon-jobs.mjs';
import {
  createJobStore, createTickClock, enqueueJob, reattachTick, runJob,
} from '../daemon-jobs-runtime.mjs';
import { evictSnapshots, npmCiInstaller } from '../daemon-job-snapshots.mjs';
import { TERMINAL_JOB_STATUSES } from '../../operations/job-record.mjs';
import { daemonJobsDir, deleteRun } from '../../operations/run-store.mjs';
import { cloneKey, appendOverlayEvent } from '../daemon-overlays.mjs';
import { cloneLockDirs } from '../daemon-clone-lock.mjs';
import { lockIdFor } from '../../readiness/file-locks.mjs';
import { readPendingAdoptions, readPendingAdoptionsStrict } from '../overlay-adoption.mjs';
import { recoveryDue, resolveRecovery } from './recovery.mjs';
import { readRebuildState, readReadyCandidate, readRebuildStateStrict, readReadyCandidateStrict, alertsFilePath } from './state.mjs';
import { strictRebuildEvidence } from './evidence-context.mjs';
import { processStartMs } from './lease.mjs';
import { readGit } from '../proc-read.mjs';
import { cascadePolicy } from '../policy-cascade.mjs';
import { writeJsonAtomic } from '../atomic-json-file.mjs';
import { createSmokeTrace, traceEnv, collectChildTrace, logTraceSink, monotonicMs, summarizeJobIntervals, TRACE_LIMITS, TRACE_REASONS } from '../rebuild-smoke-trace.mjs';

const SELF = fileURLToPath(import.meta.url);
const SETTINGS_PATH = resolve(SELF, '..', '..', 'daemon-rebuild-settings.json');

/** Env override: `1` forces job mode on for every caller, `0` forces it off (rollback). */
export const REBUILD_AS_JOB_ENV = 'WE_DAEMON_REBUILD_AS_JOB';
export const DEFAULT_REBUILD_JOB_MIN_INTERVAL_MS = 5 * 60_000;
export const FINISHED_REBUILD_JOB_KEEP_MS = 24 * 60 * 60_000;
export const RESULT_SUFFIX = '.result';
const CONSUMED_FILE = 'consumed.json';
/** The rebuild child gets this long before the job kills it (one smoke took 1,002 s live; three can run). */
export const REBUILD_CHILD_TIMEOUT_MS = 60 * 60_000;

export const REBUILD_JOB_KIND = defineJobKind({
  kind: 'daemon-rebuild',
  entry: 'scripts/lib/daemon-rebuild/rebuild-job.mjs',
  codeMode: 'readonly-tree',
  serial: true,
  nodeModules: true,
  maxAttempts: 2,
});
export const REBUILD_JOB_KINDS = kindRegistry([REBUILD_JOB_KIND]);

/** The `rebuildAsJob` block of daemon-rebuild-settings.json (missing / unreadable = off), as the tool layer over the
 *  team's platform preference `rebuildAsJob` (shared policy cascade, we:scripts/lib/policy-cascade.mjs). */
export function loadRebuildAsJobSettings(path = SETTINGS_PATH, { env = process.env, log = console.error } = {}) {
  try {
    let tool;
    try { tool = JSON.parse(readFileSync(path, 'utf8'))?.rebuildAsJob; } catch { tool = undefined; }
    const resolved = cascadePolicy('rebuildAsJob', tool, { env, log,
      valid: { minIntervalJitterPct: Number.isFinite },
      standard: { entries: [], minIntervalMs: DEFAULT_REBUILD_JOB_MIN_INTERVAL_MS, minIntervalJitterPct: 20 } });
    const raw = resolved.value;
    if (!raw || typeof raw !== 'object') return { entries: [], minIntervalMs: DEFAULT_REBUILD_JOB_MIN_INTERVAL_MS, minIntervalJitterPct: 20 };
    const jitterPct = clampJitterPct(raw.minIntervalJitterPct);
    if (jitterPct !== raw.minIntervalJitterPct) {
      log(`daemon-rebuild-job: minIntervalJitterPct=${jitterPct} (${resolved.sources.minIntervalJitterPct ?? 'standard'}; clamped to 0-100)`);
    }
    return {
      entries: Array.isArray(raw.entries) ? raw.entries.filter((e) => typeof e === 'string' && e) : [],
      minIntervalJitterPct: jitterPct,
      minIntervalMs: Number.isFinite(raw.minIntervalMs) && raw.minIntervalMs >= 0 ? raw.minIntervalMs : DEFAULT_REBUILD_JOB_MIN_INTERVAL_MS,
    };
  } catch {
    return { entries: [], minIntervalMs: DEFAULT_REBUILD_JOB_MIN_INTERVAL_MS, minIntervalJitterPct: 20 };
  }
}

function clampJitterPct(value) {
  return Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 20;
}

/** Stable across restarts and checkout paths; an injected RNG must also stay within the spacing floor. */
export function rebuildJobInterval({ minIntervalMs, minIntervalJitterPct }, entries = [], rng) {
  const pct = clampJitterPct(minIntervalJitterPct);
  if (pct === 0) return minIntervalMs;
  const name = entries.map(e => basename(e)).sort().join('\0');
  const fraction = rng ? rng() : createHash('sha256').update(name).digest().readUInt32BE(0) / 0xffffffff;
  const bounded = Number.isFinite(fraction) ? Math.max(0, Math.min(1, fraction)) : 1;
  return minIntervalMs * (1 + bounded * pct / 100);
}

/**
 * PURE-ish: is this caller opted into job mode? The env override wins; otherwise a caller whose `entries` include
 * a script named in `rebuildAsJob.entries` (matched by basename) is on. No entries = off (the gated foreground
 * callers — `daemon-load-overlay.mjs`, the CLI — stay inline).
 */
export function resolveRebuildAsJob({ entries, env = process.env, settings = loadRebuildAsJobSettings() } = {}) {
  const v = env?.[REBUILD_AS_JOB_ENV];
  if (v === '0') return false;
  if (v === '1') return true;
  const want = new Set((settings?.entries || []).map((e) => basename(e)));
  return (entries || []).some((e) => typeof e === 'string' && want.has(basename(e)));
}

/** `<daemonJobsRoot>/rebuild-<cloneKey>` — one clone's rebuild jobs (every daemon sharing the clone shares it). */
export function rebuildJobsDir(root, env = process.env) {
  return daemonJobsDir(`rebuild-${cloneKey(root)}`, env);
}

/** Snapshot `node_modules` installer: an APFS clone of the clone's own tree when the lockfile matches, else npm ci. */
export function cloneNodeModulesInstaller(sourceRoot, { exec = execFileSync, fallback = npmCiInstaller() } = {}) {
  return (into) => {
    const src = join(sourceRoot, 'node_modules');
    let same = false;
    try { same = readFileSync(join(sourceRoot, 'package-lock.json'), 'utf8') === readFileSync(join(into, 'package-lock.json'), 'utf8'); } catch { same = false; }
    if (same && existsSync(src)) {
      // Copy the resolved directory so destination cleanup cannot follow a source-root symlink.
      const copySource = realpathSync(src);
      try { exec('cp', ['-cR', copySource, join(into, 'node_modules')], { stdio: 'ignore', timeout: 5 * 60_000 }); } catch { // no clonefile
        rmSync(join(into, 'node_modules'), { recursive: true, force: true });
        exec('cp', ['-R', copySource, join(into, 'node_modules')], { stdio: 'ignore', timeout: 10 * 60_000 });
      }
      // New clone-copy stores omit only the copied .vite cache; source and completed stores stay untouched.
      rmSync(join(into, 'node_modules', '.vite'), { recursive: true, force: true });
      return;
    }
    fallback(into);
  };
}

function readConsumed(dir, strict) {
  try {
    const ids = JSON.parse(readFileSync(join(dir, CONSUMED_FILE), 'utf8'));
    if (!Array.isArray(ids) || !ids.every(id => typeof id === 'string' && id)) throw new Error('Invalid consumed jobs');
    return new Set(ids);
  } catch (error) { if (strict && error?.code !== 'ENOENT') throw error; return new Set(); }
}
function writeConsumed(dir, set) {
  try { writeJsonAtomic(join(dir, CONSUMED_FILE), [...set]); } catch { /* best-effort */ }
}
function readResult(dir, id, strict) {
  try {
    const result = JSON.parse(readFileSync(join(dir, `${id}${RESULT_SUFFIX}`), 'utf8'));
    if (!result || typeof result !== 'object' || Array.isArray(result)
      || !(result.reason === null || typeof result.reason === 'string')
      || ('readyRecorded' in result && typeof result.readyRecorded !== 'boolean')) throw new Error('Invalid rebuild result');
    return result;
  } catch (error) { if (strict && error?.code !== 'ENOENT') throw error; return null; }
}
function removeJobFiles(dir, id) {
  try { deleteRun(id, dir); } catch { /* gone */ }
  for (const ext of ['.log', RESULT_SUFFIX, '.json.lock']) rmSync(join(dir, `${id}${ext}`), { force: true });
}
function readHead(root) {
  return readGit(['-C', root, 'rev-parse', 'HEAD'], {
    timeout: 10_000, stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' },
  }).trim();
}

// One tick clock per daemon process (the sleep rule compares consecutive ticks of the SAME process).
const CLOCKS = new Map();
function clockFor(dir) {
  if (!CLOCKS.has(dir)) CLOCKS.set(dir, createTickClock());
  return CLOCKS.get(dir);
}

/**
 * TICK SIDE. Never waits on a smoke. Returns a `rebuildClone`-shaped result (`moved`/`adopted`/`reason`) plus
 * `job` (the in-flight or just-started job) and `finishedJobs` (outcomes consumed this tick).
 * @param {{root: string, env?: object, log?: object, mainOnly?: boolean, entries?: string[],
 *   adopt: (o?: object) => Promise<object>, store?: object, reattach?: Function, clock?: object, now?: () => number,
 *   codeSha?: string, snapshot?: object, settings?: object, evict?: Function, rng?: () => number}} o
 */
export async function rebuildCloneAsJob({
  root, env = process.env, log = console, mainOnly = false, entries = [], adopt,
  store = createJobStore(rebuildJobsDir(root, env)), reattach = reattachTick, clock, now = () => Date.now(),
  urgent = false, launchOnly = false, launchedBy = 'tick-start', waitInFlightTickMs = 0,
  recoverySettings = resolveRecovery({ env, log: m => log.error?.(m) }),
  readState = strictRebuildEvidence(env, launchOnly ? 'early' : launchedBy) ? readRebuildStateStrict : readRebuildState,
  readPending = strictRebuildEvidence(env, launchOnly ? 'early' : launchedBy) ? readPendingAdoptionsStrict : readPendingAdoptions,
  readReady = strictRebuildEvidence(env, launchOnly ? 'early' : launchedBy) ? readReadyCandidateStrict : readReadyCandidate,
  codeSha, snapshot, settings = loadRebuildAsJobSettings(undefined, { env }), evict = evictSnapshots, rng,
}) {
  const say = (m) => log.error?.(`daemon-rebuild-job: ${m}`);
  const strict = strictRebuildEvidence(env, launchOnly ? 'early' : launchedBy);
  if (!strict) say(`strictEvidence=false (source ${env.WE_DAEMON_REBUILD_STRICT_EVIDENCE === '0' ? 'env' : 'default'}; tick-start compatibility)`);
  // Refuse before preparation or reattach can erase evidence or launch an existing job.
  const unreadable = () => {
    say('state-unreadable: rebuild/ready/pending-adoptions/job evidence is unreadable or invalid; repair persisted evidence before retrying');
    return { moved: false, reason: 'state-unreadable' };
  };
  let initialReady;
  let initialState;
  let consumed;
  const results = new Map();
  let initialFinished;
  try {
    initialState = readState(root, env);
    initialReady = readReady(root, env);
    readPending(root, { env });
    consumed = readConsumed(store.dir, strict);
    const listed = store.list();
    if (strict && listed.corrupt?.length) return unreadable();
    initialFinished = listed.records.filter(r => r.job.kind === REBUILD_JOB_KIND.kind
      && TERMINAL_JOB_STATUSES.includes(r.job.status));
    for (const r of initialFinished) results.set(r.id, readResult(store.dir, r.id, strict));
  } catch { return unreadable(); }
  mkdirSync(store.dir, { recursive: true });
  if (strict && store.list().corrupt?.length) return unreadable();
  const kind = REBUILD_JOB_KIND.kind;
  const mine = () => store.list().records.filter((r) => r.job.kind === kind);
  const snap = snapshot ?? { repoDir: root, install: cloneNodeModulesInstaller(root) };
  const tickClock = clock ?? clockFor(store.dir);

  // 1. Consume finished jobs once (oldest first) and say what each did — the job's outcome reaches the daemon log.
  const finishedJobs = [];
  for (const r of initialFinished.filter((x) => !consumed.has(x.id))
    .sort((a, b) => Date.parse(a.job.finishedAt || 0) - Date.parse(b.job.finishedAt || 0))) {
    consumed.add(r.id);
    const res = results.get(r.id);
    const outcome = r.job.status === 'failed'
      ? { id: r.id, status: 'failed', reason: r.job.error ?? 'unknown' }
      : { id: r.id, status: r.job.status, reason: res?.reason ?? 'no-result', readyRecorded: !!res?.readyRecorded, target: res?.target ?? null };
    finishedJobs.push(outcome);
    say(`job ${r.id} finished (${outcome.status}): ${outcome.reason}${outcome.readyRecorded ? ` — smoke passed, ready candidate ${String(outcome.target ?? '?').slice(0, 9)} is adopted at this tick boundary` : ''}`);
  }
  writeConsumed(store.dir, consumed);

  const pass = async () => {
    try {
      return await reattach({ store, kinds: REBUILD_JOB_KINDS, maxConcurrent: 1, clock: tickClock, snapshot: snap, log: say });
    } catch (e) {
      say(`reattach pass failed (${String(e?.message || e).split('\n')[0]}) — the next tick retries`);
      return null;
    }
  };
  const describe = (r) => (r ? { id: r.id, status: r.job.status, attempts: r.job.attempts, handle: r.job.handle ?? null } : null);
  const housekeeping = () => {
    const after = store.list().records;
    const referenced = after.filter((r) => !TERMINAL_JOB_STATUSES.includes(r.job.status)).flatMap((r) => r.job.snapshotKeys || []);
    try { evict({ jobsDir: store.dir, referenced }); } catch (e) { say(`snapshot eviction failed: ${e.message}`); }
    const cons = consumed;
    for (const r of after) {
      if (r.job.kind !== kind || !TERMINAL_JOB_STATUSES.includes(r.job.status) || !cons.has(r.id)) continue;
      if (now() - Date.parse(r.job.finishedAt || 0) < FINISHED_REBUILD_JOB_KEEP_MS) continue;
      removeJobFiles(store.dir, r.id);
      cons.delete(r.id);
    }
    writeConsumed(store.dir, cons);
  };

  // Adoption always precedes reattach: even a queued/retryable job must yield to a passed build.
  // Without a ready record and with a job in flight there is nothing to adopt, so the adopt-only pass (which can reach
  // a versioned inline build) is left until the job settles, exactly as before.
  let inFlight = mine().find((x) => !TERMINAL_JOB_STATUSES.includes(x.job.status)) ?? null;
  let r = launchOnly || (inFlight && !initialReady) ? null : await adopt();
  // Only a completed adoption short-circuits; a ready record that did not adopt must not suppress job recovery below.
  if (r?.moved || r?.adopted) {
    housekeeping();
    return { ...r, finishedJobs };
  }

  // 2. A job in flight: reattach (launch / stalled / dead handling) and tick on the current tree.
  if (inFlight) {
    await pass();
    const cur = store.read(inFlight.id);
    if (cur && !TERMINAL_JOB_STATUSES.includes(cur.job.status)) {
      return { moved: false, reason: 'rebuild-job-running', job: describe(cur), finishedJobs, alerts: [] };
    }
    inFlight = null; // finished during the pass — fall through, the next tick consumes it
  }
  // Between ticks, use the same admission checks without adopting or repairing the live tree.
  r ??= await adopt(launchOnly ? { readyOnly: true, admissionEvidence: { state: initialState, ready: initialReady } } : undefined);
  // Preparation refused: do not evict snapshots or rewrite consumed-job evidence.
  if (launchOnly && !r?.moved && !r?.adopted && r?.reason !== 'needs-build') return { ...r, finishedJobs };
  let recover = false;
  if (!launchOnly && !r?.moved && !r?.adopted
    // Sticky rejections must still wait for changed inputs or operator intervention.
    && ['needs-build', 'up-to-date'].includes(r?.reason)) {
    try {
      recover = recoveryDue({ state: readState(root, env), pending: readPending(root, { env }), nowMs: now(), settings: recoverySettings });
    } catch { return { ...unreadable(), finishedJobs }; }
  }
  if (r?.moved || r?.adopted) {
    housekeeping();
    return { ...r, finishedJobs };
  }

  // Reattach can finish a job and publish a candidate during this call. Keep it for adoption.
  let ready;
  try { if (!launchOnly) readState(root, env); ready = readReady(root, env); }
  catch { return { ...unreadable(), finishedJobs }; }
  if ((r?.reason !== 'needs-build' && !recover) || ready) {
    housekeeping();
    return { ...r, ...(r?.reason === 'needs-build' ? { reason: 'ready-pending' } : {}), finishedJobs };
  }

  // 4. A build is due. Space all recovery launches, and ordinary builds after one without a ready candidate (a
  //    transient hold writes no reject record; without this the job would re-smoke back to back).
  const last = mine().filter((x) => TERMINAL_JOB_STATUSES.includes(x.job.status))
    .sort((a, b) => Date.parse(b.job.finishedAt || 0) - Date.parse(a.job.finishedAt || 0))[0];
  let lastRes;
  try {
    readConsumed(store.dir, strict);
    lastRes = last ? readResult(store.dir, last.id, strict) : null;
  } catch { return { ...unreadable(), finishedJobs }; }
  const sinceMs = last ? now() - Date.parse(last.job.finishedAt || 0) : Infinity;
  const intervalMs = rebuildJobInterval(settings, entries, rng);
  const sameUrgentTarget = last?.input?.urgent === true && last.input.target === (r.plan?.finalSha ?? null);
  const urgentLaunch = urgent && !recover && !sameUrgentTarget;
  if (!urgentLaunch && last && (recover || sameUrgentTarget || !lastRes?.readyRecorded) && sinceMs < intervalMs) {
    housekeeping();
    return {
      moved: false, reason: 'rebuild-job-spaced', retryInMs: intervalMs - sinceMs, plan: r.plan, finishedJobs, alerts: r.alerts ?? [],
    };
  }
  if (urgentLaunch) say('urgent launch — spacing bypassed');
  let queued;
  try {
    queued = enqueueJob({
      store, kindDef: REBUILD_JOB_KIND, codeSha: codeSha ?? readHead(root), now: now(),
      input: { root: resolve(root), entries, ...(urgentLaunch ? { urgent: true } : {}), launchedBy: recover ? 'recovery' : launchedBy, waitInFlightTickMs, mainOnly: !!mainOnly, target: r.plan?.finalSha ?? null,
        daemonReader: { root: resolve(root), owner: `${hostname()}:${process.pid}`, pid: process.pid, startedMs: processStartMs(process.pid) } },
    });
  } catch (e) {
    say(`could not queue a rebuild job (${String(e?.message || e).split('\n')[0]}) — the next tick retries`);
    return { moved: false, reason: 'rebuild-job-queue-failed', finishedJobs, alerts: r.alerts ?? [] };
  }
  say(`queued rebuild job ${queued.id} for ${String(r.plan?.finalSha ?? '?').slice(0, 9)} — build + live smoke run detached; this daemon keeps ticking on its current tree and adopts only a smoke-passed build`);
  await pass();
  housekeeping();
  return {
    moved: false, reason: 'rebuild-job-started', job: describe(store.read(queued.id)), plan: r.plan, finishedJobs, alerts: r.alerts ?? [],
  };
}

// ── job child ────────────────────────────────────────────────────────────────────────────────────────────────

/** PURE: the rebuild CLI argv for a job input. */
export function rebuildChildArgs(input, cliPath) {
  return [
    cliPath, `--clone=${input.root}`, '--ready-only', '--json',
    ...(['early', 'recovery'].includes(input.launchedBy) ? [`--launched-by=${input.launchedBy}`] : []),
    ...(input.entries || []).map((e) => `--entry=${e}`),
    ...(input.mainOnly ? ['--main-only'] : []),
  ];
}

/** PURE: the last JSON object line of the rebuild CLI's stdout (its `--json` result), or null. */
export function parseRebuildChildOutput(stdout) {
  const lines = String(stdout || '').split('\n').map((l) => l.trim()).filter((l) => l.startsWith('{'));
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    try { return JSON.parse(lines[i]); } catch { /* not this one */ }
  }
  return null;
}

/** Run the rebuild CLI as an async child; resolves with its parsed result. Kills it on `timeoutMs`. */
export function runRebuildChild({
  input, cwd = process.cwd(), env = process.env, timeoutMs = REBUILD_CHILD_TIMEOUT_MS, spawnFn = spawnChild, onChild = () => {},
  trace, onTraceRecord = () => {},
}) {
  return new Promise((resolveRun, reject) => {
    const cli = join(cwd, 'scripts', 'lib', 'daemon-rebuild.mjs');
    const traceSpawnMs = trace?.now();
    const child = spawnFn(process.execPath, rebuildChildArgs(input, cli), { cwd, env,
      stdio: trace ? ['ignore', 'pipe', 'inherit', 'pipe'] : ['ignore', 'pipe', 'inherit'] });
    onChild(child);
    const collector = trace ? collectChildTrace({ trace, identity: trace.identity, startedMs: traceSpawnMs, onRecord: onTraceRecord }) : null;
    const observe = event => {
      try { collector?.observe(event); } catch {
        // Failed diagnostics make accounting unknown without interrupting the child result or deadline.
        try { onTraceRecord(null, false, false); } catch { /* Diagnostic callbacks cannot change the child contract. */ }
        try { trace?.emit('trace-incomplete', { reason: TRACE_REASONS.collectorObserverFailed }); } catch { /* A broken sink remains diagnostic only. */ }
      }
    };
    child.stdio?.[3]?.on('data', chunk => observe({ type: 'data', chunk }));
    child.stdio?.[3]?.on('error', () => observe({ type: 'transport-error' }));
    const checkpoint = collector ? setInterval(() => observe({ type: 'checkpoint' }), TRACE_LIMITS.checkpointMs) : null;
    checkpoint?.unref();
    let out = '';
    child.stdout?.on('data', (d) => { out += d; });
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; try { child.kill('SIGTERM'); } catch { /* gone */ } }, timeoutMs);
    child.on('error', (e) => { clearTimeout(timer); if (checkpoint) clearInterval(checkpoint); observe({ type: 'error' }); reject(e); });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      if (checkpoint) clearInterval(checkpoint);
      observe({ type: 'close', code, signal, timedOut });
      const parsed = parseRebuildChildOutput(out);
      if (parsed) resolveRun(parsed);
      else reject(new Error(`rebuild child exited ${code ?? signal} with no JSON result`));
    });
  });
}

/** Pass the persisted target session as well as the live spawner; only ready-only preparation may exclude them. */
export function rebuildChildEnv(env = process.env, { ppid = process.ppid, host = hostname(), daemonReader = null } = {}) {
  const childEnv = { ...env, [REBUILD_AS_JOB_ENV]: '0' };
  for (const k of Object.keys(childEnv)) if (k.startsWith('DAEMON_JOB_')) delete childEnv[k];
  for (const k of ['OPERATION_RUNS_DIR', 'WE_DAEMON_CLONE_LOCK_IGNORE_OWNERS', 'WE_DAEMON_REBUILD_READER', 'WE_DAEMON_REBUILD_JOB_CHILD']) delete childEnv[k];
  childEnv.WE_DAEMON_REBUILD_JOB_CHILD = '1';
  if (ppid > 1) childEnv.WE_DAEMON_CLONE_LOCK_IGNORE_OWNERS = `${host}:${ppid}`;
  if (daemonReader) childEnv.WE_DAEMON_REBUILD_READER = JSON.stringify(daemonReader);
  return childEnv;
}

/** PURE: a reader timeout ends this job with explicit, bounded operator evidence. Missing evidence stays null. */
export function buildReaderWaitOutcome(r, { command = null, readerEntry = null, nowMs = Date.now() } = {}) {
  if (r?.reason !== 'tick-in-progress') return null;
  const match = /^(.+):([1-9]\d*)$/.exec(r.heldBy ?? '');
  const parsedPid = match ? Number(match[2]) : null;
  const pid = Number.isSafeInteger(parsedPid) ? parsedPid : null;
  const stamp = [readerEntry?.heartbeatAt, readerEntry?.acquiredAt].map(Date.parse).find(Number.isFinite);
  return {
    reason: 'reader-wait-timeout',
    detail: {
      pid,
      command: command == null ? null : String(command).replace(/[\x00-\x1f\x7f-\x9f]/g, '').trim().slice(0, 200),
      tickAgeMs: Number.isFinite(stamp) ? Math.max(0, nowMs - stamp) : null,
    },
  };
}

/** Same two audit sinks as auto-rebase's reportNeedsYou; all evidence and reporting IO is injectable. */
export function reportReaderWaitTimeout({
  root, env = process.env, r, io = fs, event = appendOverlayEvent, exec = execFileSync,
  now = Date.now, host = hostname(),
}) {
  if (r?.reason !== 'tick-in-progress') return null;
  let readerEntry = null;
  let command = null;
  const nowMs = now();
  try {
    const { readersRoot } = cloneLockDirs(root, env.WE_DAEMON_CLONE_LOCK_ROOT);
    const entry = JSON.parse(io.readFileSync(join(readersRoot, lockIdFor(r.heldBy), 'lock.json'), 'utf8'));
    if (entry?.owner === r.heldBy) readerEntry = entry;
  } catch { /* unreadable reader evidence stays null */ }
  const initial = buildReaderWaitOutcome(r, { nowMs });
  if (initial.detail.pid && r.heldBy === `${host}:${initial.detail.pid}`) {
    try {
      command = exec('ps', ['-o', 'command=', '-p', String(initial.detail.pid)], {
        encoding: 'utf8', timeout: 5000, maxBuffer: 65536, stdio: ['ignore', 'pipe', 'ignore'],
      });
    } catch { /* exited / unreadable process evidence stays null */ }
  }
  const outcome = buildReaderWaitOutcome(r, { command, readerEntry, nowMs });
  const kind = 'reader-wait-timeout-needs-you';
  try { event(root, { kind, ...outcome.detail }, { env }); } catch { /* alert still attempted */ }
  try {
    const file = alertsFilePath(root, env);
    io.mkdirSync(dirname(file), { recursive: true });
    io.appendFileSync(file, `${JSON.stringify({ at: new Date(nowMs).toISOString(), kind, detail: outcome.detail })}\n`);
  } catch { /* best-effort audit trail; the result file still carries the timeout */ }
  return outcome;
}

/** Job result producer: local reader drain and host smoke capacity remain separate clocks. */
export function buildRebuildJobResult(input, r, timeout, nowMs = Date.now()) {
  // Accept pre-migration child output as well as the explicit CLI timing record.
  const timing = r.timing ?? r;
  return {
    launchedBy: input.launchedBy ?? 'tick-start',
    waitInFlightTickMs: (input.waitInFlightTickMs ?? 0) + (timing.waitInFlightTickMs ?? 0),
    waitSmokeSlotMs: timing.waitSmokeSlotMs ?? null,
    finishedAt: nowMs, reason: r.reason ?? null, ...(r.mutation ? { mutation: r.mutation } : {}),
    readyRecorded: !!r.readyRecorded, target: r.target ?? r.plan?.finalSha ?? null,
    alerts: (r.alerts || []).map((a) => a.kind), ...(timeout ?? {}),
  };
}

export async function jobMain({
  runChild = runRebuildChild, reportTimeout = reportReaderWaitTimeout, env = process.env,
  ppid = process.ppid, host = hostname(),
  traceSink = logTraceSink(process.stderr), traceNow = monotonicMs, traceWall = () => new Date().toISOString(),
} = {}) {
  let child = null;
  for (const sig of ['SIGTERM', 'SIGINT']) {
    process.on(sig, () => { try { child?.kill('SIGTERM'); } catch { /* gone */ } process.exit(143); });
  }
  const dir = env.OPERATION_RUNS_DIR;
  const out = await runJob({
    steps: [{
      name: 'rebuild',
      run: async ({ jobId, input }) => {
        const trace = createSmokeTrace({ identity: { job: jobId, attempt: randomUUID(),
          candidate: /^[a-f0-9]{40,64}$/.test(input.target ?? '') ? input.target : null }, now: traceNow, wall: traceWall, sink: traceSink });
        const started = traceNow(), intervals = [];
        let aligned = true, seen = false, setup = true, complete = false;
        const pending = new Map();
        const onTraceRecord = (record, rootIntact, childComplete) => {
          aligned &&= rootIntact;
          if (typeof childComplete === 'boolean') complete = childComplete;
          if (record?.kind === 'phase-start' && record.phase === 'build-and-smoke' && setup) {
            setup = false;
            trace.emit('phase-end', { phase: 'setup', startMs: started, endMs: record.monoMs });
          }
          if (!record || !['check-start', 'check-end'].includes(record.kind)) return;
          seen = true;
          const key = `${record.producer}:${record.smoke}:${record.check}`;
          if (record.kind === 'check-start') {
            if (pending.size + intervals.length >= TRACE_LIMITS.intervals || pending.has(key)) { aligned = false; return; }
            pending.set(key, record.monoMs);
          } else {
            const start = pending.get(key);
            if (start === undefined || intervals.length >= TRACE_LIMITS.intervals) { aligned = false; return; }
            pending.delete(key); intervals.push({ startMs: start, endMs: record.monoMs });
          }
        };
        trace.emit('job-start', { wall: traceWall() });
        trace.emit('phase-start', { phase: 'setup', startMs: started });
        process.stderr.write(`[rebuild-job ${jobId}] ${new Date().toISOString()} building ${input.target ?? 'main + overlays'} for ${input.root}\n`);
        // Replace any inherited diagnostic identity after reserved runtime variables are stripped.
        const childEnv = traceEnv(rebuildChildEnv(env, { ppid, host, daemonReader: input.daemonReader }), trace.identity);
        let r;
        try { r = await runChild({ input, env: childEnv, trace, onTraceRecord, onChild: (c) => { child = c; } }); }
        catch (error) {
          trace.emit('job-end', { wall: traceWall(), outcome: 'failure', incomplete: !complete, ...summarizeJobIntervals({ startMs: started, endMs: traceNow(),
            intervals, aligned: aligned && seen && pending.size === 0 }) }, true);
          throw error;
        }
        const timeout = reportTimeout({ root: input.root, env, r });
        const result = buildRebuildJobResult(input, r, timeout);
        writeJsonAtomic(join(dir, `${jobId}${RESULT_SUFFIX}`), result);
        trace.emit('job-end', { wall: traceWall(), outcome: 'success', incomplete: !complete, ...summarizeJobIntervals({ startMs: started, endMs: traceNow(),
          intervals, aligned: aligned && seen && pending.size === 0 }), unobservedPhases: ['retry', 'fallback', 'cleanup'] }, true);
        process.stderr.write(`[rebuild-job ${jobId}] ${new Date().toISOString()} done: ${result.reason}${result.mutation ? ` (${result.mutation})` : ''}${result.readyRecorded ? ' (ready candidate recorded)' : ''}\n`);
        return { reason: result.reason, readyRecorded: result.readyRecorded };
      },
    }],
  });
  process.stderr.write(`[rebuild-job] outcome ${out.outcome}${out.error ? `: ${out.error}` : ''}\n`);
  process.exit(out.outcome === 'succeeded' ? 0 : 1);
}

if (process.argv[1] && resolve(process.argv[1]) === SELF) {
  jobMain().catch((e) => {
    process.stderr.write(`[rebuild-job] fatal: ${String(e?.stack || e)}\n`);
    process.exit(1);
  });
}
