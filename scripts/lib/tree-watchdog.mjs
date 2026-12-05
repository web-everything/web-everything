/**
 * Verify-only worker watchdog. Keep its runtime-selected worker/heartbeat imports out of bounded-child.mjs:
 * that shared daemon library must retain a statically knowable import closure.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import { killProcessTree, ownProcessGroup } from './bounded-child.mjs';

// The worker runs THIS module's code as captured when it loaded, as a data: URL — never a fresh read from disk, so a
// tree switch or edit while a gate runs cannot hand the watchdog different (or missing) code.
let OWN_SOURCE_URL = null;
try {
  // Capture the helper module too: a worker started after a tree edit must use the same kill implementation.
  // Resolve its sole relative import to the captured data URL so the snapshot needs no on-disk dependencies.
  // Use a filesystem path: Vite's browser transform rewrites relative new URL(..., import.meta.url) as an asset URL.
  const helperPath = join(dirname(fileURLToPath(import.meta.url)), 'bounded-child.mjs');
  const helperUrl = `data:text/javascript;base64,${readFileSync(helperPath).toString('base64')}`;
  const source = readFileSync(fileURLToPath(import.meta.url), 'utf8')
    .replace("from './bounded-child.mjs'", `from '${helperUrl}'`);
  OWN_SOURCE_URL = `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
} catch { /* the fallback timer covers it */ }
// Eval workers inherit the caller's --input-type on newer Node releases. Dynamic imports work in both
// CommonJS and ESM, so a module-mode caller must not downgrade the ceiling to the main-thread fallback.
// Keep startup promise-based so stop() can drain a heartbeat import without top-level await.
const WATCHDOG_SOURCE = `import('node:worker_threads').then(({ workerData, parentPort }) =>
  import(workerData.module).then((m) => m.runTreeWatchdog(workerData, parentPort)));`;

// flag[0]: -1 cancelled, 0 armed, 1 fired (escape sweeps running), 2 swept (the kill is complete).
// flag[1]: 1 when a ps listing needed for the kill could not be read in full.
// `ownGroup`, `selfPid` and `killTree` are test seams only; production passes none of them.
export function fireTreeKill({ pid, kill, flag, afterTree = () => {}, ownGroup = ownProcessGroup, selfPid = process.pid,
  killTree = killProcessTree }) {
  // Cancellation and firing compete on the same word: a stop during worker startup must disarm the ceiling too.
  if (Atomics.compareExchange(flag, 0, 0, 1) !== 0) return;
  const onUnreadable = () => { if (flag.length > 1) Atomics.store(flag, 1, 1); };
  const pgid = kill.orphansOfOwnGroup ? ownGroup() : null;
  if (kill.orphansOfOwnGroup && pgid === null) onUnreadable();
  // Orphans of this group only when this process LEADS it (every member is then provably ours).
  killTree(pid, 'SIGKILL', { orphansOfGroup: pgid === selfPid ? pgid : null, marker: kill.marker ?? null, outputFds: kill.outputFds ?? [], afterTree, onUnreadable });
  Atomics.store(flag, 0, 2);
}

/** Worker entry of {@link startTreeWatchdog}. Not for direct use. */
export async function runTreeWatchdog({ pid, deadline, kill, heartbeat, flag }, port) {
  let beat = null;
  let loading = false;
  let stopRequested = false;
  const cleanup = () => {
    clearTimeout(timer);
    clearInterval(beat);
    // Do not tear down an isolate during ESM evaluation (Node 22 can abort in AsyncModuleExecutionFulfilled).
    // Exit only after imports and any escape sweeps finish. Closing the port alone leaves heartbeat-owned
    // handles alive, so stop() would hang after the deadline fired just as it would during cancellation.
    if (!loading) process.exit(0); // Ends only this worker thread, including the module's live handles.
  };
  const stop = () => {
    stopRequested = true;
    if (loading) return;
    cleanup();
  };
  port.on('message', (message) => { if (message === 'stop') stop(); });
  const timer = setTimeout(() => {
    clearInterval(beat);
    fireTreeKill({ pid, kill, flag, afterTree: () => port.postMessage('fired') });
    if (Atomics.load(flag, 0) === 2) port.postMessage('swept');
    cleanup();
  }, Math.max(0, deadline - Date.now()));
  if (Atomics.load(flag, 0) !== 0) {
    if (Atomics.load(flag, 0) === -1) stop(); else cleanup();
    return;
  }
  if (heartbeat) {
    // The ceiling above is already armed and must survive a heartbeat module that fails to load.
    let fn = null;
    loading = true;
    try { fn = (await import(heartbeat.module))[heartbeat.exportName]; } catch { /* no heartbeat; the ceiling still holds */ }
    loading = false;
    if (typeof fn === 'function' && Atomics.load(flag, 0) === 0) beat = setInterval(() => { try { fn(heartbeat.args); } catch { /* best-effort */ } }, heartbeat.everyMs);
    const state = Atomics.load(flag, 0);
    if (stopRequested || state === -1) stop();
    else if (state !== 0) cleanup();
  }
}

/**
 * Arm a hard ceiling for child `pid` on its OWN thread (PR #5768). The caller forwards the child's output with
 * synchronous writes, so a reader that stops reading blocks the caller's event loop, and a main-thread timer (or slot
 * heartbeat) would never run. At the ceiling the worker kills the tree (with `kill`: `{ orphansOfOwnGroup, marker,
 * outputFds }`, see {@link killProcessTree}), sets `fired()`, and posts to `onFire` (which runs once the caller's loop
 * is free). `heartbeat` (`{ module, exportName, args, everyMs }`) is called on that thread until the ceiling, then
 * stops, so a caller still stuck after the kill no longer keeps its slot. If the worker cannot run, the same ceiling
 * falls back to a main-thread timer, which a blocked main thread defeats — so that downgrade is logged through `warn`.
 * Unref'd while armed; await `stop()` to drain a cancelled worker before exiting the caller.
 * Read `treeKillUnverified()` after `settled()` so later sweeps and incomplete kills are accounted for.
 * @returns {{ fired: () => boolean, treeKillUnverified: () => boolean, settled: (maxWaitMs?: number) => Promise<void>, stop: () => Promise<void> }}
 */
export function startTreeWatchdog({ pid, timeoutMs, kill = {}, heartbeat = null, onFire = () => {},
  warn = (m) => { try { process.stderr.write(m); } catch { /* logging only */ } }, moduleUrl = OWN_SOURCE_URL }) {
  const flag = new Int32Array(new SharedArrayBuffer(8));
  const deadline = Date.now() + timeoutMs;
  let fallback = null;
  let stopped = false;
  let markSwept = () => {};
  const swept = new Promise((r) => { markSwept = r; });
  const fire = () => { if (!stopped && Atomics.load(flag, 0) === 0) { fireTreeKill({ pid, kill, flag }); markSwept(); onFire(); } };
  const fallBack = (why) => {
    if (Atomics.load(flag, 0) === 2) markSwept();
    if (stopped || fallback || Atomics.load(flag, 0) !== 0) return;
    warn(`⚠ tree watchdog: its thread failed (${String(why?.message ?? why).split('\n')[0]}) — the ceiling falls back to a main-thread timer, which a blocked event loop cannot run\n`);
    fallback = setTimeout(fire, Math.max(0, deadline - Date.now()));
    fallback.unref();
  };
  let worker = null;
  let workerExited = Promise.resolve();
  try {
    if (!moduleUrl) throw new Error('own module source unavailable');
    worker = new Worker(WATCHDOG_SOURCE, { eval: true, workerData: { module: moduleUrl, pid, deadline, kill, heartbeat, flag } });
    workerExited = new Promise((r) => worker.once('exit', () => r()));
    worker.on('message', (m) => { if (m === 'fired' && !stopped) onFire(); if (m === 'swept') markSwept(); });
    worker.on('error', fallBack);
    worker.on('exit', () => markSwept());
    worker.unref();
  } catch (e) {
    fallBack(e);
  }
  return {
    fired: () => Atomics.load(flag, 0) >= 1,
    treeKillUnverified: () => Atomics.load(flag, 0) >= 1 && (Atomics.load(flag, 1) === 1 || Atomics.load(flag, 0) !== 2),
    // After a fire, the kill is complete only once the escape sweeps ran: a caller must await this before it
    // reports the phase done or exits (an exit, or `stop()`, would cut the sweeps short). Bounded by `maxWaitMs`.
    // The wait timer is REF'd on purpose: the child has closed and the worker is unref'd, so without it nothing keeps
    // the caller's event loop alive and Node would exit mid-await, before the caller records its result.
    settled: (maxWaitMs = 60_000) => {
      if (Atomics.load(flag, 0) <= 0) return Promise.resolve();
      let hold = null;
      return Promise.race([swept, new Promise((r) => { hold = setTimeout(r, maxWaitMs); })]).finally(() => clearTimeout(hold));
    },
    // Disarm synchronously even if the worker is still loading. Let pending ESM imports settle instead of
    // Worker.terminate(), which can crash the entire host process. A fired worker keeps its escape sweeps.
    stop: () => {
      stopped = true;
      clearTimeout(fallback);
      Atomics.compareExchange(flag, 0, 0, -1);
      if (worker) {
        worker.ref();
        if (Atomics.load(flag, 0) === -1) worker.postMessage('stop');
      }
      return workerExited;
    },
  };
}

/** Preserve the timeout verdict and all evidence while reporting incomplete process-list evidence. */
export function markTreeKillUnverified(infrastructure) {
  if (!['verify-timeout', 'budget-exceeded'].includes(infrastructure?.reason)) return infrastructure;
  if (infrastructure.reason === 'budget-exceeded') return { ...infrastructure, treeKill: 'unverified',
    detail: `verification infrastructure failure: tree kill UNVERIFIED after the ${infrastructure.budgetMs}ms sized vitest budget (${infrastructure.testCount} tests); the process list could not be read in full, so descendants may still be running; no test verdict. Check for leftover processes before retrying.` };
  const { ceilingMs, phase } = infrastructure;
  return { ...infrastructure, treeKill: 'unverified',
    detail: `verification infrastructure failure: tree kill UNVERIFIED after the ${ceilingMs}ms ${phase}-phase ceiling; the process list could not be read in full, so descendants may still be running; no test verdict. Check for leftover processes before retrying.` };
}
