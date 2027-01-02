/** Fetch-only mirror refresh, with a shared cadence and exclusive lease. */
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmdirSync, statSync, unlinkSync, utimesSync, writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { cascadePolicy } from './policy-cascade.mjs';
import { appendDaemonEvent } from './daemon-events.mjs';
import { resolveTickWatchdogLimit } from '../conveyor/health-watch-tick-limit.mjs';

const positiveInteger = value => Number.isSafeInteger(value) && value > 0;
const nonemptyPath = value => typeof value === 'string' && value.trim().length > 0
  && !/[\x00-\x1f\x7f]/.test(value);
const runGit = (args, { timeoutMs }) => spawnSync('git', args, {
  encoding: 'utf8', timeout: timeoutMs, maxBuffer: 1024 * 1024, shell: false,
});

const PACK_BATCH = 50_000;
// With this many half-written pack files no further join starts, so that cut-off joins cannot fill the disk.
const UNFINISHED_LIMIT = 3;
const memorySize = value => typeof value === 'string' && /^[1-9]\d*[kmg]?$/.test(value);
/** Paths of the loose objects; throws when the object store cannot be read. */
const looseObjects = mirrorPath => {
  const objects = join(mirrorPath, 'objects');
  return readdirSync(objects).filter(dir => /^[0-9a-f]{2}$/.test(dir))
    .flatMap(dir => readdirSync(join(objects, dir))
      .filter(name => /^([0-9a-f]{38}|[0-9a-f]{62})$/.test(name)).map(name => join(objects, dir, name)));
};

export function resolveMirrorSyncPolicy({ config = {}, env = process.env, platform, log } = {}) {
  return cascadePolicy('mirrorSync', config.mirrorSync, {
    standard: {
      intervalMs: 300_000, fetchTimeoutMs: 120_000, packIntervalMs: 21_600_000,
      joinIntervalMs: 900_000, joinTimeoutMs: 60_000, joinBatchBytes: 209_715_200,
      packThreads: 2, packWindowMemory: '400m',
      mirrorPath: join(homedir(), 'workspace', '.mirrors', 'web-everything.git'),
    },
    envValues: {
      intervalMs: env.WE_MIRROR_SYNC_INTERVAL_MS === undefined ? undefined : Number(env.WE_MIRROR_SYNC_INTERVAL_MS),
      fetchTimeoutMs: env.WE_MIRROR_SYNC_TIMEOUT_MS === undefined ? undefined : Number(env.WE_MIRROR_SYNC_TIMEOUT_MS),
      packIntervalMs: env.WE_MIRROR_PACK_INTERVAL_MS === undefined ? undefined : Number(env.WE_MIRROR_PACK_INTERVAL_MS),
      joinIntervalMs: env.WE_MIRROR_JOIN_INTERVAL_MS === undefined ? undefined : Number(env.WE_MIRROR_JOIN_INTERVAL_MS),
      joinTimeoutMs: env.WE_MIRROR_JOIN_TIMEOUT_MS === undefined ? undefined : Number(env.WE_MIRROR_JOIN_TIMEOUT_MS),
      joinBatchBytes: env.WE_MIRROR_JOIN_BATCH_BYTES === undefined ? undefined : Number(env.WE_MIRROR_JOIN_BATCH_BYTES),
      packThreads: env.WE_MIRROR_PACK_THREADS === undefined ? undefined : Number(env.WE_MIRROR_PACK_THREADS),
      packWindowMemory: env.WE_MIRROR_PACK_WINDOW_MEMORY,
      mirrorPath: env.WE_MIRROR_PATH,
    },
    valid: {
      intervalMs: positiveInteger, fetchTimeoutMs: positiveInteger, packIntervalMs: positiveInteger,
      joinIntervalMs: positiveInteger, joinTimeoutMs: positiveInteger, joinBatchBytes: positiveInteger,
      packThreads: positiveInteger, packWindowMemory: memorySize,
      mirrorPath: nonemptyPath,
    },
    platform, env, log,
  });
}

/**
 * Git IO is exclusively run(args, { timeoutMs }); no shell. Lanes and daemon clones borrow this mirror's
 * objects, so nothing may drop one: the only maintenance commands are `--task=loose-objects` and the
 * `multi-pack-index` write, expire and repack calls.
 */
export async function syncMirror({
  mirrorPath, stateDir, now = Date.now(), intervalMs = 300_000, fetchTimeoutMs = 120_000,
  packIntervalMs = 21_600_000,
  joinIntervalMs = 900_000, joinTimeoutMs = 60_000, joinBatchBytes = 209_715_200,
  packThreads = 2, packWindowMemory = '400m',
  // The probe, the fetch, then either two pack calls or three join calls may each consume their full
  // timeout before the lease is released.
  lockStale = 2 * fetchTimeoutMs + Math.max(2 * fetchTimeoutMs, 3 * joinTimeoutMs) + 60_000,
  run = runGit, exists = existsSync,
  log = console.error, emit = () => {}, remainingMs = () => Infinity,
} = {}) {
  let owned = false;
  let result;
  let temporary;
  const token = randomUUID();
  const lockPath = join(stateDir, 'mirror-sync.lock');
  const guardPath = `${lockPath}.guard`;
  const statePath = join(stateDir, 'mirror-sync.json');
  // Share the caller's remaining budget across the probe, fetch and the pack or join calls.
  // A zero spawnSync timeout means unlimited, so refuse exhausted/invalid budgets.
  const callTimeoutMs = (limitMs = fetchTimeoutMs) => {
    const timeoutMs = Math.min(limitMs, Math.floor(remainingMs()));
    if (!positiveInteger(timeoutMs)) throw new Error('mirror refresh deadline exhausted');
    return timeoutMs;
  };
  const runWithinBudget = args => run(args, { timeoutMs: callTimeoutMs() });
  const finish = async (status, reason) => {
    result = { status };
    // Never log child output: authentication failures may contain credentials.
    if (reason) result.reason = reason;
    if (status.startsWith('skipped-')) await emit({ type: 'mirror-sync-skipped', reason });
    else if (status === 'failed') await emit({ type: 'mirror-sync-failed', reason });
    return result;
  };
  // The first run packs the loose objects; the second removes the loose copies now in a pack.
  // A failure never fails the sync and is retried after the next successful fetch.
  const packLooseObjects = async () => {
    try {
      const args = [`--git-dir=${mirrorPath}`, 'maintenance', 'run', '--task=loose-objects', '--quiet'];
      callTimeoutMs(); // Do not scan the object store when maintenance is already out of time.
      const before = looseObjects(mirrorPath);
      let packed = true;
      for (let pass = 0; packed && pass < 2; pass += 1) {
        const outcome = await runWithinBudget([...args]);
        packed = !outcome?.error && outcome?.status === 0;
      }
      // Git skips a locked repository and still exits 0, so exit status alone proves nothing:
      // the loose files must be gone, up to the one batch git packs per run.
      if (packed && before.filter(existsSync).length <= Math.max(0, before.length - PACK_BATCH)) return true;
    } catch { /* Git output may contain credentials; report the fixed message only. */ }
    log('mirror-sync: pack failed; retry after next fetch');
    try { await emit({ type: 'mirror-pack-failed', reason: 'pack failed' }); }
    catch { /* The fetch succeeded; a lost event must not undo it. */ }
    return false;
  };
  // One small step of joining packs. `expire` removes only packs the index takes no object from (those
  // joined by an earlier run) and `repack` joins small packs into a new one, so no object is dropped.
  // A repack cut off at the time limit leaves git's pack-objects running until its pack is complete; the
  // next `write` takes that pack into the index. Returns false when there was nothing to try.
  const joinPacks = async () => {
    const packDir = join(mirrorPath, 'objects', 'pack');
    // Names only: half-written files are counted, never touched, as their writer may still be running.
    const unfinished = () => readdirSync(packDir).filter(name => name.startsWith('tmp_pack_')).length;
    let reason = 'pack join failed';
    try {
      const names = readdirSync(packDir);
      const indexes = names.filter(name => name.endsWith('.idx') && names.includes(`${name.slice(0, -4)}.pack`));
      if (indexes.length < 2) return false;
      if (unfinished() >= UNFINISHED_LIMIT) reason = 'pack join waits';
      else {
        const args = [
          `--git-dir=${mirrorPath}`, '-c', `pack.threads=${packThreads}`,
          '-c', `pack.windowMemory=${packWindowMemory}`, 'multi-pack-index',
        ];
        for (const step of [['write'], ['expire'], ['repack', `--batch-size=${joinBatchBytes}`]]) {
          const outcome = await run([...args, ...step, '--no-progress'], { timeoutMs: callTimeoutMs(joinTimeoutMs) });
          if (outcome?.error || outcome?.status !== 0) throw new Error(reason);
          // Exit status alone proves nothing: the index on disk must name every pack that was there.
          if (step[0] === 'write') {
            const index = readFileSync(join(packDir, 'multi-pack-index'));
            if (!indexes.every(name => index.includes(`${name}\0`))) throw new Error(reason);
          }
        }
        return true;
      }
    } catch (error) {
      if (error.code === 'ENOENT' && !existsSync(packDir)) return false;
      /* Git output may contain credentials; report the fixed message only. */
    }
    try {
      const count = unfinished();
      if (count) reason += `; unfinished pack files: ${count}`;
    } catch { /* The count is extra; the failure is reported either way. */ }
    log(`mirror-sync: ${reason}; retry later`);
    try { await emit({ type: 'mirror-join-failed', reason }); }
    catch { /* The fetch succeeded; a lost event must not undo it. */ }
    return true;
  };
  try {
    if (!nonemptyPath(mirrorPath) || !positiveInteger(intervalMs)
      || !positiveInteger(fetchTimeoutMs) || !positiveInteger(packIntervalMs)
      || !positiveInteger(joinIntervalMs) || !positiveInteger(joinTimeoutMs) || !positiveInteger(joinBatchBytes)
      || !positiveInteger(packThreads) || !memorySize(packWindowMemory)
      || !positiveInteger(lockStale) || !Number.isFinite(now)) {
      return await finish('failed', 'invalid settings');
    }
    mkdirSync(stateDir, { recursive: true });
    // Every lease mutation uses this guard, which is never reclaimed by age. A crashed
    // guard owner therefore requires operator recovery rather than risking concurrent fetches.
    try { mkdirSync(guardPath); }
    catch (error) {
      if (error.code !== 'EEXIST') throw error;
      return await finish('locked', 'lease guard busy; if persistent, stop mirror sync before removing mirror-sync.lock.guard');
    }
    let contended = false;
    try {
      let previous;
      try { previous = statSync(lockPath); }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
      if (previous && now - previous.mtimeMs <= lockStale) {
        contended = true;
      } else {
        if (previous) unlinkSync(lockPath);
        writeFileSync(lockPath, token, { flag: 'wx', mode: 0o600 });
        owned = true;
        // Lease age uses the same injected clock as cadence, including hermetic callers.
        utimesSync(lockPath, now / 1000, now / 1000);
      }
    } finally { rmdirSync(guardPath); }
    if (contended) return await finish('locked');
    let lastSyncAt;
    let lastPackAt;
    let lastJoinAt;
    try { ({ lastSyncAt, lastPackAt, lastJoinAt } = JSON.parse(readFileSync(statePath, 'utf8'))); }
    catch (error) {
      if (error.code && error.code !== 'ENOENT') throw error;
      // Torn JSON is not evidence of a completed fetch.
    }
    if (Number.isFinite(lastSyncAt) && lastSyncAt <= now && now - lastSyncAt < intervalMs) {
      return await finish('rate-limited');
    }
    if (!exists(mirrorPath)) return await finish('skipped-missing', 'missing');
    const args = [`--git-dir=${mirrorPath}`, '-c', 'gc.auto=0', '-c', 'maintenance.auto=false'];
    const bare = await runWithinBudget([...args, 'rev-parse', '--is-bare-repository']);
    if (bare?.error || bare?.status !== 0 || String(bare.stdout).trim() !== 'true') {
      return await finish('skipped-invalid', 'invalid');
    }
    const fetched = await runWithinBudget([...args, 'fetch', '--prune', '--no-auto-gc']);
    if (fetched?.error || fetched?.status !== 0) return await finish('failed', 'fetch failed; retry next tick');
    // Absent, unreadable or future timestamps are not evidence of a pack.
    if (!Number.isFinite(lastPackAt) || lastPackAt > now) lastPackAt = undefined;
    if (!Number.isFinite(lastJoinAt) || lastJoinAt > now) lastJoinAt = undefined;
    if (lastPackAt === undefined || now - lastPackAt >= packIntervalMs) {
      if (await packLooseObjects()) lastPackAt = now;
    // Never both in one run: a join gets a run that the packing did not already use up.
    } else if (lastJoinAt === undefined || now - lastJoinAt >= joinIntervalMs) {
      // A failed join waits for the interval too: its pack-objects may still be running.
      if (await joinPacks()) lastJoinAt = now;
    }
    temporary = `${statePath}.${token}.tmp`;
    writeFileSync(temporary, `${JSON.stringify({ lastSyncAt: now, lastPackAt, lastJoinAt })}\n`, { flag: 'wx', mode: 0o600 });
    renameSync(temporary, statePath);
    temporary = undefined;
    return await finish('synced');
  } catch {
    return await finish('failed', 'mirror refresh unavailable; retry next tick');
  } finally {
    if (temporary) { try { unlinkSync(temporary); } catch { /* Preserve the original failure. */ } }
    if (owned) {
      let guarded = false;
      try {
        mkdirSync(guardPath);
        guarded = true;
        if (readFileSync(lockPath, 'utf8') === token) unlinkSync(lockPath);
      } catch { /* On contention, leave the lease for guarded reclamation next tick. */ }
      finally {
        if (guarded) { try { rmdirSync(guardPath); } catch { /* Operator recovery on persistent guard. */ } }
      }
    }
    log(`mirror-sync: ${result?.status || 'failed'}${result?.reason ? ` (${result.reason})` : ''}`);
  }
}

/** Skipped ticks do not even resolve settings or inspect injected dependencies. */
export async function mirrorSyncForTick({ dryRun, fixtureTick, now, config, env, deps = {} } = {}) {
  if (dryRun || fixtureTick) return null;
  const { value } = resolveMirrorSyncPolicy({ config, env, log: deps.log });
  // Match the parent's raw settings: the tick's merged defaults can mask a shorter
  // platform watchdog budget. Missing config uses the same standard/platform policy.
  let watchdogConfig = {};
  try { watchdogConfig = JSON.parse(readFileSync(join(deps.stateDir, 'config.json'), 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  // Load can only extend the parent's deadline. Use the idle lower bound and reserve
  // up to one normal tick budget for persistence, cleanup and the remaining work.
  const watchdog = resolveTickWatchdogLimit({
    config: watchdogConfig, env, readLoad: () => ({ load1: 0, cores: 1 }),
    log: line => (deps.log ?? console.error)(`mirror-sync budget: ${line}`),
  });
  // Short ceilings must leave room for mirror work too. Reserve at most half the
  // watchdog window; floor keeps even the smallest accepted ceiling usable.
  const reserveMs = Math.min(watchdog.value.tickBudgetMs, Math.floor(watchdog.killAfterMs / 2));
  const uptime = deps.uptime ?? (() => process.uptime());
  return (deps.syncMirror ?? syncMirror)({
    ...value, now, stateDir: deps.stateDir,
    // Worker uptime includes module loading and probes before this call; cadence's
    // injected wall clock must never grant extra watchdog time.
    remainingMs: () => watchdog.killAfterMs - reserveMs - uptime() * 1000,
    ...(deps.run ? { run: deps.run } : {}),
    ...(deps.exists ? { exists: deps.exists } : {}),
    ...(deps.log ? { log: deps.log } : {}),
    emit: deps.emit ?? (event => appendDaemonEvent({
      kind: event.type, daemon: 'health-watch', detail: { reason: event.reason },
    })),
  });
}
