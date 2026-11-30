/** Frozen review wedge v1 producer. Only a committed, trustworthy iteration can
 * publish. A dropped iteration consumes one sequence and clears the window.
 * The operator owns activation; this module never creates the input directory.
 */
import * as fs from 'node:fs';
import { join } from 'node:path';
import { hostname } from 'node:os';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { PreStartDispatchRefusalError, readHeadSha } from './main-staleness.mjs';
import { cloneKey as cloneKeyForRoot } from './daemon-overlays.mjs';
import { readRebuildStateStrict } from './daemon-rebuild/state.mjs';
import { buildHeartbeatPath, processStartMs } from './daemon-rebuild/lease.mjs';
import { handoffHome } from './handoff-path.mjs';

export const WEDGE_WINDOW = 64;
export const WEDGE_MAX_BYTES = 1048576;
const int = v => Number.isSafeInteger(v) && v >= 0;
const hex = (v, n) => typeof v === 'string' && new RegExp(`^[a-f0-9]{${n}}$`).test(v);
const exact = (v, keys) => v && typeof v === 'object' && !Array.isArray(v)
  && Object.keys(v).join(',') === keys.join(',');
const time = v => { const ms = typeof v === 'string' ? Date.parse(v) : NaN; if (!int(ms)) throw Error('timestamp'); return ms; };
const digest = text => createHash('sha256').update(text).digest('hex');
const identity = (path, io) => {
  const s = io.lstatSync(path);
  return s.isDirectory() && !s.isSymbolicLink() ? `${s.dev}:${s.ino}` : null;
};

/** No producer-side duration, gap or freshness bounds: the consumer owns them. */
function validateSnapshot(s) {
  const errors = [];
  if (!exact(s, ['version', 'daemon', 'cloneKey', 'generation', 'ticks']) || s.version !== 1 || s.daemon !== 'review'
    || !hex(s.cloneKey, 16) || !exact(s.generation, ['adoptedHead', 'adoptedAtMs', 'bootId'])
    || !hex(s.generation.adoptedHead, 40) || !int(s.generation.adoptedAtMs) || !hex(s.generation.bootId, 32)
    || !Array.isArray(s.ticks) || !s.ticks.length || s.ticks.length > WEDGE_WINDOW) return ['schema'];
  let previous;
  for (const t of s.ticks) {
    if (!exact(t, ['seq', 'startMs', 'endMs', 'complete', 'eligible', 'started', 'refused', 'rebuild'])
      || ![t.seq, t.startMs, t.endMs].every(int) || t.startMs > t.endMs || t.startMs < s.generation.adoptedAtMs
      || t.complete !== true || !exact(t.refused, ['clone_stale', 'clone_reexec_required', 'other'])
      || ![t.eligible, t.started, ...Object.values(t.refused)].every(v => int(v) && v <= 10000)
      || t.started + t.refused.clone_stale + t.refused.clone_reexec_required + t.refused.other !== t.eligible
      || (previous && (t.seq !== previous.seq + 1 || t.startMs < previous.endMs))) errors.push('tick');
    const r = t.rebuild;
    if (r !== null && (!exact(r, ['token', 'pid', 'hostId', 'startedAtMs', 'heartbeatAtMs', 'processStartMs', 'processAlive', 'adoptOnly', 'targetHead'])
      || typeof r.token !== 'string' || !r.token.length || r.token.length > 128 || !int(r.pid) || !r.pid
      || !hex(r.hostId, 64) || !int(r.startedAtMs) || !int(r.heartbeatAtMs)
      || typeof r.processAlive !== 'boolean' || typeof r.adoptOnly !== 'boolean' || !hex(r.targetHead, 40)
      || (r.processAlive ? !int(r.processStartMs) : r.processStartMs !== null))) errors.push('rebuild');
    previous = t;
  }
  return errors;
}

/** Bounded regular-file read, also used for the lease heartbeat sidecar. */
function readJson(path, io = fs) {
  let fd;
  try {
    fd = io.openSync(path, fs.constants.O_RDONLY | fs.constants.O_NONBLOCK | fs.constants.O_NOFOLLOW);
    const stat = io.fstatSync(fd);
    if (!stat.isFile() || stat.size > WEDGE_MAX_BYTES) throw Error('size');
    const buffer = Buffer.alloc(WEDGE_MAX_BYTES + 1);
    const bytes = io.readSync(fd, buffer, 0, buffer.length, 0);
    if (bytes > WEDGE_MAX_BYTES) throw Error('size');
    return JSON.parse(buffer.subarray(0, bytes).toString('utf8'));
  } finally { if (fd !== undefined) { try { io.closeSync(fd); } catch { /* preserve read verdict */ } } }
}

/** Operator sampler API, intentionally path-based and independent of consumer bounds. */
export function inspectWedgeSnapshot(path) {
  try {
    const s = readJson(path);
    const errors = validateSnapshot(s);
    return { ok: !errors.length, errors, seqMin: s.ticks?.[0]?.seq ?? null, seqMax: s.ticks?.at(-1)?.seq ?? null,
      bootId: s.generation?.bootId ?? null, adoptedHead: s.generation?.adoptedHead ?? null, ticks: s.ticks ?? [] };
  } catch { return { ok: false, errors: ['unreadable'], seqMin: null, seqMax: null, bootId: null, adoptedHead: null, ticks: [] }; }
}

export function createWedgeProducer({ root = process.cwd(), env = process.env,
  directory = join(handoffHome(), 'state', 'wedge-input'), cloneKey = cloneKeyForRoot(root),
  bootId = randomBytes(16).toString('hex'), readHead = () => readHeadSha(root), readState = () => readRebuildStateStrict(root, env),
  readHeartbeat = token => readJson(buildHeartbeatPath(root, env, token)), host = hostname(),
  probe = pid => process.kill(pid, 0), startTimeOf = processStartMs,
  log = console, now = Date.now, io: overrides = {}, fault = () => {} } = {}) {
  const io = { ...fs, ...overrides };
  let generation = null, offReason = null;
  try {
    const state = readState(), head = readHead();
    if (!hex(head, 40) || state?.adopted?.head !== head || !hex(cloneKey, 16) || !hex(bootId, 32)) throw Error('boot-evidence');
    generation = { adoptedHead: head, adoptedAtMs: time(state.adopted.at), bootId };
  } catch { offReason = 'boot-evidence'; }
  let seq = 0, pass = null, settled = false, managedIteration = false, ticks = [], observedId = null, publishedId = null, lastWriteError = null;
  const safeLog = message => { try { fault('log'); log.error(message); } catch { /* logging never poisons evidence */ } };
  const dirId = () => { try { return identity(directory, io); } catch { return null; } };
  const drop = () => { ticks = []; publishedId = null; };
  const sameAdoption = state => {
    if (state?.adopted?.head !== generation.adoptedHead || time(state.adopted.at) !== generation.adoptedAtMs) {
      offReason = 'adoption-changed'; throw Error(offReason);
    }
  };
  const rebuildEvidence = state => {
    const lease = state.building;
    if (lease === null || lease === undefined) return null;
    if (typeof lease.token !== 'string' || lease.token.length > 128 || !/^\d+-[0-9a-f]{8}$/.test(lease.token)
      || !int(lease.pid) || lease.pid === 0 || lease.host !== host || !hex(lease.target, 40)) throw Error('lease');
    const heartbeat = readHeartbeat(lease.token);
    if (!heartbeat || ['token', 'pid', 'host', 'startedAt'].some(k => heartbeat[k] !== lease[k])) throw Error('heartbeat');
    const startedAtMs = time(lease.startedAt), heartbeatAtMs = time(heartbeat.at);
    let alive = true;
    try { probe(lease.pid); } catch (e) {
      if (e?.code === 'ESRCH') alive = false;
      else if (e?.code !== 'EPERM') throw e;
    }
    const processStart = alive ? startTimeOf(lease.pid) : null;
    if (alive && !int(processStart)) throw Error('process-start');
    return { token: lease.token, pid: lease.pid, hostId: digest(lease.host), startedAtMs, heartbeatAtMs,
      processStartMs: processStart, processAlive: alive, adoptOnly: lease.adoptOnly === true, targetHead: lease.target };
  };
  const publish = id => {
    const output = join(directory, 'review.json');
    let temporary, fileFd, dirFd;
    try {
      fault('publish');
      const snapshot = { version: 1, daemon: 'review', cloneKey, generation: { ...generation }, ticks };
      if (validateSnapshot(snapshot).length) throw Error('schema');
      const json = `${JSON.stringify(snapshot)}\n`;
      if (Buffer.byteLength(json) > WEDGE_MAX_BYTES) throw Error('size');
      temporary = join(directory, `.review-${randomUUID()}.tmp`);
      fileFd = io.openSync(temporary, 'wx', 0o600);
      io.writeFileSync(fileFd, json, 'utf8'); io.fsyncSync(fileFd);
      io.closeSync(fileFd); fileFd = undefined;
      if (dirId() !== id) { drop(); throw Error('directory'); }
      io.renameSync(temporary, output); temporary = undefined;
      dirFd = io.openSync(directory, fs.constants.O_RDONLY | fs.constants.O_DIRECTORY);
      io.fsyncSync(dirFd); io.closeSync(dirFd); dirFd = undefined;
      if (dirId() !== id) {
        try { io.unlinkSync(output); } catch { /* best effort invalidation */ }
        drop(); throw Error('directory');
      }
      publishedId = id; lastWriteError = null;
    } catch {
      // A publication failure does not change a settled dispatch result. Keep valid
      // in-memory ticks for the next atomic replacement; identity changes clear them.
      const currentId = dirId();
      if (currentId !== id) { observedId = currentId; drop(); }
      if (lastWriteError !== 'write-failed') safeLog('review-daemon: wedge snapshot write failed');
      lastWriteError = 'write-failed';
    } finally {
      if (fileFd !== undefined) { try { io.closeSync(fileFd); } catch { /* best effort */ } }
      if (dirFd !== undefined) { try { io.closeSync(dirFd); } catch { /* best effort */ } }
      if (temporary) { try { io.unlinkSync(temporary); } catch { /* best effort */ } }
    }
  };
  const settle = complete => {
    if (settled) return;
    settled = true;
    const current = pass; pass = null;
    if (!current) seq += 1;
    try {
      if (!complete || !current?.staged || current.poison || current.pending || offReason || !generation) throw Error('drop');
      const id = dirId();
      if (!id || current.id !== id || current.directoryChanged || (publishedId && publishedId !== id)) {
        observedId = id; throw Error('directory');
      }
      const state = readState(); sameAdoption(state);
      const tick = { seq: current.seq, startMs: current.startMs, endMs: current.endMs, complete: true,
        eligible: current.eligible, started: current.started, refused: { ...current.refused }, rebuild: rebuildEvidence(state) };
      const next = [...ticks, tick].slice(-WEDGE_WINDOW);
      const snapshot = { version: 1, daemon: 'review', cloneKey, generation: { ...generation }, ticks: next };
      if (validateSnapshot(snapshot).length) throw Error('schema');
      ticks = next; publish(id);
    } catch { drop(); }
  };
  return {
    get active() { return !offReason && !!dirId(); },
    get reason() { return offReason ?? (dirId() ? null : 'input-directory-absent'); },
    // Called by runDaemonLoop even if self-sync never invokes the inner tick.
    iteration() { if (pass && !settled) settle(false); pass = null; settled = false; managedIteration = true; },
    begin() {
      if (pass && !settled) {
        // Self-sync may retry the inner tick inside one outer iteration. A second
        // begin poisons that iteration and reuses its sequence instead of inventing
        // a second loop iteration's evidence.
        if (managedIteration) { pass.poison = true; return; }
        settle(false);
      }
      settled = false;
      pass = { seq: ++seq, eligible: 0, started: 0, refused: { clone_stale: 0, clone_reexec_required: 0, other: 0 }, pending: 0, poison: false, staged: false };
      try {
        pass.startMs = now(); pass.id = dirId();
        pass.directoryChanged = observedId !== null && observedId !== pass.id;
        if (!pass.id || pass.directoryChanged) { drop(); lastWriteError = null; }
        observedId = pass.id;
      } catch { pass.poison = true; }
    },
    dispatch(dispatch, args) {
      const current = pass;
      try { if (current) { fault('before_dispatch'); current.eligible++; current.pending++; } }
      catch { if (current) current.poison = true; }
      const record = (result, error, failed) => {
        try {
          if (!current) return;
          current.pending--;
          fault(failed ? 'after_refusal' : 'after_success');
          if (!failed && result && typeof result === 'object' && !result.skipped && !result.refused
            && ((Number.isSafeInteger(result.jobPid) && result.jobPid > 0)
              || (typeof result.agentId === 'string' && !!result.agentId.trim()))) current.started++;
          else if (failed && error instanceof PreStartDispatchRefusalError && ['clone_stale', 'clone_reexec_required'].includes(error.cloneReason)) current.refused[error.cloneReason]++;
          else current.refused.other++;
          if (failed && String(error?.message ?? '').includes('dispatch lease lost')) current.poison = true;
        } catch { if (current) current.poison = true; }
      };
      let result;
      // The real dispatch is called once, outside every recorder try.
      try { result = dispatch(args); }
      catch (error) { record(null, error, true); throw error; }
      let async = false;
      try { async = result && typeof result.then === 'function'; } catch { if (current) current.poison = true; }
      if (async) return Promise.resolve(result).then(value => { record(value, null, false); return value; }, error => { record(null, error, true); throw error; });
      record(result, null, false); return result;
    },
    stage(result) {
      if (!pass) return;
      try {
        pass.endMs = now();
        const bad = r => r?.error || r?.reconcileError || r?.reconcileFailed?.length
          || [...(r?.failed ?? []), ...(r?.refused ?? [])].some(e => String(e?.error ?? e?.reason ?? '').includes('dispatch lease lost'));
        pass.staged = !!result && !result.skipped && Array.isArray(result.repos)
          && !bad(result) && !result.repos.some(r => !r || bad(r) || bad(r.result)) && pass.pending === 0;
      } catch { pass.poison = true; }
    },
    commit() { settle(true); },
    gap() { settle(false); },
  };
}
