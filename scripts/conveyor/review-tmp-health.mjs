// Per-tick backstop for abandoned read-only review checkouts and their backlog caches.
import { lstatSync, readdirSync, readFileSync, rmSync, statfsSync } from 'node:fs';
import { join, relative, isAbsolute, sep } from 'node:path';
import { realpath as resolveRealpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { spawn } from 'node:child_process';
import { readBusyTopLevel } from './tmp-sweep.mjs';
import { isReviewScratchName, reviewScratchOwnerPath } from '../lib/review-scratch.mjs';
const positive = (v, fallback) => typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : fallback;
const alive = pid => {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code !== 'ESRCH'; }
};
function bytes(path) {
  const st = lstatSync(path);
  if (!st.isDirectory()) return st.size;
  return readdirSync(path).reduce((n, name) => n + bytes(join(path, name)), 0);
}
export function sweepReviewTmp({ tmpRoot, config = {}, now = Date.now(), busy, dryRun = false, log = console.error } = {}) {
  const ttlMs = positive(config.tmp?.reviewSeatTtlMin, 120) * 60000;
  const maxBytes = positive(config.tmp?.backlogIndexMaxMb, 2048) * 1024 ** 2;
  const result = { directories: 0, files: 0, bytesFreed: 0, busy: 0, errors: 0 };
  let busyScanned = busy !== undefined;
  const cache = [];
  for (const name of readdirSync(tmpRoot)) {
    const path = join(tmpRoot, name);
    try {
      const st = lstatSync(path);
      if (!st.isDirectory()) continue; // never follow a top-level symlink
      if (isReviewScratchName(name)) {
        if (now - st.mtimeMs < ttlMs) continue;
        let owner;
        try { owner = JSON.parse(readFileSync(reviewScratchOwnerPath(path), 'utf8')).pid; } catch { /* legacy checkout */ }
        if (alive(owner)) { result.busy++; continue; }
        // lsof is expensive. Observe once, only when an expired candidate needs it.
        // Unknown observation preserves checkouts without preventing cache capping.
        if (!busyScanned) {
          busyScanned = true;
          try { busy = readBusyTopLevel(tmpRoot); } catch { busy = null; }
        }
        if (!busy || busy.has(name)) { result.busy++; continue; }
        const size = bytes(path);
        if (!dryRun) {
          rmSync(path, { recursive: true, force: true });
          rmSync(reviewScratchOwnerPath(path), { force: true });
        }
        result.directories++; result.bytesFreed += size;
      } else if (/^we-backlog-index-[\w-]+$/.test(name)) {
        for (const file of readdirSync(path)) {
          const entry = join(path, file); const info = lstatSync(entry);
          if (info.isFile()) cache.push({ path: entry, size: info.size, mtime: info.mtimeMs });
        }
      }
    } catch { result.errors++; }
  }
  let total = cache.reduce((n, f) => n + f.size, 0);
  for (const file of cache.sort((a, b) => a.mtime - b.mtime || a.path.localeCompare(b.path))) {
    if (total <= maxBytes) break;
    try {
      if (!dryRun) rmSync(file.path, { force: true });
      total -= file.size; result.files++; result.bytesFreed += file.size;
    } catch { result.errors++; }
  }
  log(`review-tmp: ${dryRun ? 'would free' : 'freed'} ${result.bytesFreed} bytes, ${result.directories} directories, ${result.files} cache files; busy ${result.busy}, errors ${result.errors}`);
  return result;
}
export function probeDiskSpace({ path = process.cwd(), statfs = statfsSync } = {}) {
  // Probe the checkout's filesystem: on macOS this is the writable data volume.
  const stat = statfs(path);
  return { freeGb: Number(stat.bavail) * Number(stat.bsize) / 1024 ** 3 };
}

const DU_MAX_BYTES = 8 * 1024 ** 2;
const scanTimeout = () => Object.assign(new Error('disk-consumers: timeout'), { code: 'ETIMEDOUT' });
const beneath = (parent, child) => {
  const rel = relative(parent, child);
  return rel !== '' && !isAbsolute(rel) && rel !== '..' && !rel.startsWith(`..${sep}`);
};

/** The production runner drains bounded output and observes child close after SIGKILL. */
function runDu(bin, args, { timeoutMs, maxBuffer, signal, spawnChild, stops }) {
  let child;
  const stopped = new Promise(resolve => {
    let stdout = '', size = 0, timedOut = false, failed = false, settled = false;
    let timer, closeTimer;
    const finish = (code = null, childSignal = null) => {
      if (settled) return;
      settled = true; clearTimeout(timer); clearTimeout(closeTimer);
      signal.removeEventListener('abort', abort);
      resolve({ code, signal: childSignal, timedOut, failed, stdout: timedOut || failed ? '' : stdout });
    };
    const kill = () => {
      if (!child || settled) return;
      try { if (!child.kill('SIGKILL')) failed = true; }
      catch { failed = true; }
      // Closing pipe handles must not hold the alert indefinitely even after a failed kill.
      closeTimer ??= setTimeout(() => {
        child.stdout?.destroy(); child.stderr?.destroy();
        failed = true; finish(null, 'SIGKILL');
      }, 900);
    };
    const abort = () => { timedOut = true; kill(); };
    try {
      child = spawnChild(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
      child.stdout.setEncoding('utf8');
      child.stdout.on('data', chunk => {
        size += Buffer.byteLength(chunk);
        if (size > maxBuffer) { failed = true; stdout = ''; kill(); }
        else if (!failed && !timedOut) stdout += chunk.toString();
      });
      // Drain stderr without retaining untrusted, potentially unbounded diagnostics.
      child.stderr.on('data', () => {});
      child.stdout.on('error', () => { failed = true; kill(); });
      child.stderr.on('error', () => { failed = true; kill(); });
      child.on('error', () => { failed = true; finish(); });
      child.on('close', (code, childSignal) => finish(code, childSignal));
      signal.addEventListener('abort', abort, { once: true });
      timer = setTimeout(abort, timeoutMs);
      if (signal.aborted) abort();
    } catch { failed = true; finish(); }
  });
  stops.push(stopped);
  return stopped;
}

/** Bounded observation only. IO, roots, clock and subprocess creation are injectable. */
export async function probeDiskConsumers({ run, now = Date.now, deadlineMs = 20000, rootCapMs = 15000,
  tmpRoot = tmpdir(), realpath = resolveRealpath, spawnChild = spawn } = {}) {
  const skipped = { status: 'skipped', reason: 'budget', roots: {}, n: 0, k: 0, top: [] };
  if (!Number.isFinite(deadlineMs) || deadlineMs <= 0 || !Number.isFinite(rootCapMs) || rootCapMs <= 0) return skipped;
  const start = now();
  if (!Number.isFinite(start) || start < 0) return skipped;
  const end = start + Math.min(deadlineMs, 20000);
  const controller = new AbortController(), stops = [], records = [];
  const timer = setTimeout(() => controller.abort(), Math.min(deadlineMs, 20000));
  const bounded = async work => {
    if (controller.signal.aborted || now() >= end) throw scanTimeout();
    let abort;
    const timedOut = new Promise((_, reject) => {
      abort = () => reject(scanTimeout());
      controller.signal.addEventListener('abort', abort, { once: true });
    });
    try { return await Promise.race([Promise.resolve().then(work), timedOut]); }
    finally { controller.signal.removeEventListener('abort', abort); }
  };
  const observe = async (root, depth, resolveTmp = false) => {
    const record = { root, status: 'timeout', rows: [] }; records.push(record);
    let canonical;
    try {
      canonical = await bounded(() => realpath(root));
      if (typeof canonical !== 'string' || !isAbsolute(canonical)) throw new Error('disk-consumers: invalid root realpath');
      if (resolveTmp && canonical === '/private/tmp') { records.splice(records.indexOf(record), 1); return; }
    } catch (error) {
      record.status = error.code === 'ENOENT' && !resolveTmp ? 'missing' : error.code === 'ETIMEDOUT' ? 'timeout' : 'failed';
      return;
    }
    try {
      const timeoutMs = Math.min(rootCapMs, end - now());
      if (timeoutMs <= 0) throw scanTimeout();
      const rootController = new AbortController();
      const abort = () => rootController.abort();
      controller.signal.addEventListener('abort', abort, { once: true });
      let rootTimer;
      const rootExpiry = new Promise((_, reject) => {
        rootTimer = setTimeout(() => { rootController.abort(); reject(scanTimeout()); }, timeoutMs);
      });
      let result;
      try {
        result = await bounded(() => Promise.race([
          (run ?? runDu)('du', ['-x', '-k', '-d', String(depth), canonical],
            { timeoutMs, maxBuffer: DU_MAX_BYTES, signal: rootController.signal, spawnChild, stops }), rootExpiry,
        ]));
      } finally { clearTimeout(rootTimer); controller.signal.removeEventListener('abort', abort); }
      if (result?.timedOut) throw scanTimeout();
      if (!result || result.failed || result.signal || ![0, 1].includes(result.code)
        || typeof result.stdout !== 'string' || Buffer.byteLength(result.stdout) > DU_MAX_BYTES) throw new Error('disk-consumers: du failed');
      const candidates = [];
      let parseable = false;
      for (const line of result.stdout.split('\n')) {
        const match = /^(\d+(?:\.\d+)?)\s+([^\r\n]+)$/.exec(line);
        if (!match || !Number.isFinite(Number(match[1]))) continue;
        const path = match[2], rel = relative(canonical, path);
        if (isAbsolute(path)) parseable = true;
        if (!isAbsolute(path) || !beneath(canonical, path) || rel.split(sep).length !== depth) continue;
        if (root === '/private/tmp' && rel.split(sep)[0] === 'claude-501') continue;
        try {
          const resolved = await bounded(() => realpath(path));
          if (typeof resolved === 'string' && isAbsolute(resolved)) candidates.push({ path: resolved, gib: Number(match[1]) / 2 ** 20 });
        } catch (error) {
          if (error.code === 'ETIMEDOUT') throw error;
          // A disappearing or unreadable row is not evidence about any other row.
        }
      }
      if (!parseable) throw new Error('disk-consumers: no parseable output');
      record.rows = candidates; record.status = 'ok';
    } catch (error) { record.status = error.code === 'ETIMEDOUT' ? 'timeout' : 'failed'; record.rows = []; }
  };
  try {
    await Promise.all([observe('/private/tmp', 1), observe('/private/tmp/claude-501', 2), observe(tmpRoot, 1, true)]);
    // runDu's bounded close observation proves the children have terminated before returning.
    await Promise.all(stops);
  } finally { clearTimeout(timer); }
  return diskConsumersOutcome(records);
}

/** One outcome table for non-skipped roots (duplicate scan roots are removed beforehand). */
export function diskConsumersOutcome(records) {
  const roots = Object.fromEntries(records.map(record => [record.root, record.status]));
  const n = records.length, k = records.filter(record => ['ok', 'missing'].includes(record.status)).length;
  const reason = records.some(record => record.status === 'timeout') ? 'timeout'
    : records.some(record => record.status === 'failed') ? 'failed' : null;
  const eligible = records.filter(record => record.status === 'ok').flatMap(record => record.rows);
  const distinct = new Map();
  for (const row of eligible) {
    // Equal canonical paths retain the larger observation (root scans can race).
    if (!distinct.has(row.path) || distinct.get(row.path).gib < row.gib) distinct.set(row.path, row);
  }
  const disjoint = [];
  for (const row of [...distinct.values()].sort((a, b) => a.path + sep < b.path + sep ? -1 : a.path + sep > b.path + sep ? 1 : 0)) {
    if (!disjoint.length || !beneath(disjoint.at(-1).path, row.path)) disjoint.push(row);
  }
  const top = disjoint.sort((a, b) => b.gib - a.gib || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)).slice(0, 3);
  return { status: k === n ? 'ok' : k ? 'partial' : 'unknown', reason, roots, n, k, top };
}
