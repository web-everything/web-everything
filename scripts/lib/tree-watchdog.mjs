/**
 * Verify-only worker watchdog. Keep its runtime-selected worker/heartbeat imports out of bounded-child.mjs:
 * that shared daemon library must retain a statically knowable import closure.
 */
import { readFileSync, readdirSync, lstatSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import { killProcessTree, ownProcessGroup, descendantPids, listMarkedPids } from './bounded-child.mjs';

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

// flag[0]: -1 cancelled, 0 armed, 1 fired (escape sweeps running), 2 swept, 3 remote signal stage.
// flag[1]: 1 when a ps listing needed for the kill could not be read in full.
// `ownGroup`, `selfPid` and `killTree` are test seams only; production passes none of them.
export function fireTreeKill({ pid, kill, flag, afterTree = () => {}, ownGroup = ownProcessGroup, selfPid = process.pid,
  killTree = killProcessTree }) {
  // Cancellation and firing compete on the same word: a stop during worker startup must disarm the ceiling too.
  if (Atomics.compareExchange(flag, 0, 0, 1) !== 0 && Atomics.compareExchange(flag, 0, 3, 1) !== 3) return;
  const onUnreadable = () => { if (flag.length > 1) Atomics.store(flag, 1, 1); };
  const pgid = kill.orphansOfOwnGroup ? ownGroup() : null;
  if (kill.orphansOfOwnGroup && pgid === null) onUnreadable();
  // Orphans of this group only when this process LEADS it (every member is then provably ours).
  killTree(pid, 'SIGKILL', { orphansOfGroup: pgid === selfPid ? pgid : null, marker: kill.marker ?? null, outputFds: kill.outputFds ?? [], afterTree, onUnreadable });
  Atomics.store(flag, 0, 2);
}

/** Claim the signal stage before any IO. Unknown evidence skips SIGTERM, retaining the hard kill. */
export function signalRemoteWrappers({pid, kill, flag, deadline}, {
  listProcesses = () => execFileSync('ps', ['-A', '-o', 'pid=,ppid=,pgid='], {encoding:'utf8', timeout:2000, maxBuffer:1048576}),
  listMarked = listMarkedPids, sendSignal = (pid, signal) => process.kill(pid, signal), now = Date.now,
} = {}) {
  if (Atomics.compareExchange(flag, 0, 0, 3) !== 0) return null;
  const result = {type:'stage1', pids:[], markers:[], skipped:[]};
  const skip = (reason, marker = null) => result.skipped.push({reason, marker});
  let names, text;
  try {
    names = readdirSync(kill.remoteCancel.root).filter(n => /^slot-\d+\.unconfirmed$/.test(n)).sort();
    if (names.length > 4096) throw Error('marker listing exceeds 4096');
  } catch { skip('marker-root-unreadable'); return result; }
  if (!names.length) { skip('no-remote-markers'); return result; }
  const live = new Set();
  try {
    text = listProcesses();
    if (typeof text !== 'string' || !text.trim() || Buffer.byteLength(text) > 1048576) throw Error('invalid listing');
    for (const line of text.trim().split('\n')) {
      if (!/^\s*\d+\s+\d+\s+\d+\s*$/.test(line)) throw Error('malformed process');
      const [id, parent, group] = line.trim().split(/\s+/).map(Number);
      if (!Number.isSafeInteger(id) || id <= 0 || !Number.isSafeInteger(parent) || !Number.isSafeInteger(group) || live.has(id)) throw Error('ambiguous process');
      live.add(id);
    }
  } catch { skip('process-list-unreadable'); return result; }
  const descendants = new Set(descendantPids(pid, text));
  let marked = new Set();
  if (typeof kill.marker === 'string' && kill.marker.includes('=')) {
    // The synchronous environment listing can take 30s. Leave room for it and
    // retain the hard kill when the signal stage starts late or has no deadline.
    if (!Number.isFinite(deadline) || deadline - now() < 35000) skip('escape-scan-no-time');
    else {
      try { marked = new Set(listMarked(kill.marker)); }
      catch { skip('escape-list-unreadable'); }
    }
  }
  const owners = new Map();
  for (const name of names) {
    let owner;
    try {
      const file = join(kill.remoteCancel.root, name), st = lstatSync(file);
      if (!st.isFile() || st.size > 65536) throw Error('invalid marker');
      owner = JSON.parse(readFileSync(file, 'utf8'))?.pid;
      if (!Number.isSafeInteger(owner) || owner <= 1) throw Error('invalid pid');
    } catch { skip('marker-unreadable', name); continue; }
    if (!live.has(owner) || (!descendants.has(owner) && !marked.has(owner))) { skip('pid-outside-phase', name); continue; }
    if (!owners.has(owner)) owners.set(owner, []);
    owners.get(owner).push(name);
  }
  for (const [owner, markers] of owners) {
    try { sendSignal(owner, 'SIGTERM'); result.pids.push(owner); result.markers.push(...markers); }
    catch { skip('signal-failed', markers.join(',')); }
  }
  return result;
}

/** Worker entry of {@link startTreeWatchdog}. Not for direct use. */
export async function runTreeWatchdog({ pid, deadline, kill, heartbeat, flag }, port, {
  fire = fireTreeKill, now = Date.now, exit = () => process.exit(0),
  isAlive = pid => { try { process.kill(pid, 0); return true; } catch (e) { return e.code !== 'ESRCH'; } },
  ...signalIO
} = {}) {
  let beat = null;
  let stageTimer = null;
  let waitTimer = null;
  let signalling = false;
  let loading = false;
  let stopRequested = false;
  const cleanup = () => {
    clearTimeout(timer);
    clearTimeout(stageTimer);
    clearTimeout(waitTimer);
    clearInterval(beat);
    // Do not tear down an isolate during ESM evaluation (Node 22 can abort in AsyncModuleExecutionFulfilled).
    // Exit only after imports and any escape sweeps finish. Closing the port alone leaves heartbeat-owned
    // handles alive, so stop() would hang after the deadline fired just as it would during cancellation.
    if (!loading) exit(); // Ends only this worker thread, including the module's live handles.
  };
  const finishKill = () => {
    clearInterval(beat);
    fire({ pid, kill, flag, afterTree: () => port.postMessage('fired') });
    if (Atomics.load(flag, 0) === 2) port.postMessage('swept');
    cleanup();
  };
  const stop = () => {
    stopRequested = true;
    if (Atomics.load(flag, 0) === 3) { if (!signalling) finishKill(); return; }
    if (loading) return;
    cleanup();
  };
  port.on('message', (message) => { if (message === 'stop') stop(); });
  const timer = setTimeout(finishKill, Math.max(0, deadline - now()));
  if (kill.remoteCancel) {
    stageTimer = setTimeout(() => {
      signalling = true;
      const result = signalRemoteWrappers({pid,kill,flag,deadline}, {...signalIO,now});
      signalling = false;
      if (!result) return;
      clearInterval(beat);
      port.postMessage(result);
      const wait = () => {
        if (stopRequested || now() >= deadline || (result.pids.length > 0 && result.pids.every(pid => !isAlive(pid)))) { finishKill(); return; }
        waitTimer = setTimeout(wait, Math.min(100, Math.max(0, deadline - now())));
      };
      wait();
    }, Math.max(0, deadline - kill.remoteCancel.graceMs - now()));
  }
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
    else if (state !== 0 && state !== 3) cleanup();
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
  onStage1 = () => {}, killTree = killProcessTree, clock = Date.now,
  warn = (m) => { try { process.stderr.write(m); } catch { /* logging only */ } }, moduleUrl = OWN_SOURCE_URL }) {
  const flag = new Int32Array(new SharedArrayBuffer(8));
  const deadline = clock() + timeoutMs;
  let fallback = null;
  let stopped = false;
  let markSwept = () => {};
  const swept = new Promise((r) => { markSwept = r; });
  const fire = () => { const state = Atomics.load(flag, 0); if ((state === 0 && !stopped) || state === 3) { fireTreeKill({ pid, kill, flag, killTree }); markSwept(); onFire(); } };
  const fallBack = (why) => {
    if (Atomics.load(flag, 0) === 3) {
      warn(`⚠ tree watchdog: worker failed in signal stage (${String(why?.message ?? why).split('\n')[0]}); killing now and sweeping; any unconfirmed markers remain for the reaper\n`);
      clearTimeout(fallback); fire(); return;
    }
    if (Atomics.load(flag, 0) === 2) markSwept();
    if (stopped || fallback || Atomics.load(flag, 0) !== 0) return;
    warn(`⚠ tree watchdog: its thread failed (${String(why?.message ?? why).split('\n')[0]}) — the ceiling falls back to a main-thread timer, which a blocked event loop cannot run\n`);
    fallback = setTimeout(fire, Math.max(0, deadline - clock()));
    fallback.unref();
  };
  let worker = null;
  let workerExited = Promise.resolve();
  try {
    if (!moduleUrl) throw new Error('own module source unavailable');
    worker = new Worker(WATCHDOG_SOURCE, { eval: true, workerData: { module: moduleUrl, pid, deadline, kill, heartbeat, flag } });
    workerExited = new Promise((r) => worker.once('exit', () => r()));
    worker.on('message', (m) => { if (m === 'fired' && !stopped) onFire(); if (m === 'swept') markSwept(); if (m?.type === 'stage1') onStage1(m); });
    worker.on('error', fallBack);
    worker.on('exit', () => { if (Atomics.load(flag, 0) === 3) fallBack('worker exited in signal stage'); else markSwept(); });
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
        if ([-1, 3].includes(Atomics.load(flag, 0))) worker.postMessage('stop');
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
