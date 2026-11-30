/** Opt-in review evidence. One daemon lease owns review.json. Only complete
 * ticks enter the window; every dropped iteration still consumes a sequence.
 * The operator creates wedge-input; this writer never creates that directory.
 */
import * as nodeFs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { cloneKeyOf, daemonConveyorStateRoot, daemonStateDir } from './daemon-last-good.mjs';
import { PreStartDispatchRefusalError } from './main-staleness.mjs';

export const WEDGE_MAX_TICKS = 64;
export const WEDGE_MAX_BYTES = 65_536;
const sha = value => typeof value === 'string' && /^[a-f0-9]{40}$/.test(value);
const count = value => Number.isSafeInteger(value) && value >= 0;

// Open once and read at most the bound + 1, including files that grow after stat.
function readJson(file, fs) {
  const fd = fs.openSync(file, nodeFs.constants.O_RDONLY | nodeFs.constants.O_NONBLOCK);
  try {
    if (!fs.fstatSync(fd).isFile()) throw Error('not a file');
    const buffer = Buffer.alloc(WEDGE_MAX_BYTES + 1);
    let size = 0, got;
    do {
      got = fs.readSync(fd, buffer, size, buffer.length - size, null);
      size += got;
    } while (got && size < buffer.length);
    if (size > WEDGE_MAX_BYTES) throw Error('oversize');
    return JSON.parse(buffer.subarray(0, size).toString('utf8'));
  } finally { fs.closeSync(fd); }
}

function rebuildEvidence(state) {
  if (!sha(state?.adopted?.head)) return null;
  return { adoptedHead: state.adopted.head,
    held: state.held != null, building: state.building != null,
    rejected: state.rejected != null, inProgress: state.inProgress != null,
    quarantine: state.quarantine != null };
}

/** Consumer bounds: complete ticks from the last 64 sequence positions,
 * <=64 KiB UTF-8, safe integer counts,
 * strictly increasing sequence (gaps allowed), one boot/adopted-head generation.
 * Refusal totals exactly account for eligible attempts that did not start.
 * Invalid input returns ok:false; consumers must escalate/repair evidence rather
 * than interpret an unreadable snapshot as an idle or healthy window.
 */
export function inspectWedgeSnapshot(file, { fs = nodeFs } = {}) {
  try {
    const s = readJson(file, fs);
    if (s?.v !== 1 || !/^[a-f0-9]{16}$/.test(s.cloneKey) || !count(s.seq)
      || !sha(s.generation?.adoptedHead) || typeof s.generation?.bootId !== 'string'
      || !s.generation.bootId.length || s.generation.bootId.length > 128
      || !Array.isArray(s.ticks) || s.ticks.length > WEDGE_MAX_TICKS) throw Error('schema');
    let previous = 0;
    for (const t of s.ticks) {
      const refused = t.refused;
      if (!count(t.seq) || t.seq <= previous || t.seq > s.seq || t.seq <= s.seq - WEDGE_MAX_TICKS
        || !count(t.startMs) || !count(t.endMs) || t.endMs < t.startMs
        || !count(t.eligible) || !count(t.started)
        || !['clone_stale', 'clone_reexec_required', 'other'].every(k => count(refused?.[k]))
        || t.started + refused.clone_stale + refused.clone_reexec_required + refused.other !== t.eligible
        || t.rebuild?.adoptedHead !== s.generation.adoptedHead
        || !['held', 'building', 'rejected', 'inProgress', 'quarantine'].every(k => typeof t.rebuild[k] === 'boolean')) throw Error('tick');
      previous = t.seq;
    }
    return { ok: true, cloneKey: s.cloneKey, generation: s.generation, seq: s.seq, ticks: s.ticks.length };
  } catch { return { ok: false, reason: 'unreadable-or-invalid-snapshot' }; }
}

export function createWedgeProducer({ root = process.cwd(), env = process.env,
  stateRoot = daemonConveyorStateRoot(env), log = console, now = Date.now,
  bootId = randomUUID(), fs = nodeFs,
  readRebuild = () => readJson(join(daemonStateDir(env), `${cloneKeyOf(root)}.rebuild.json`), fs),
} = {}) {
  const cloneKey = cloneKeyOf(root);
  const directory = join(stateRoot, 'wedge-input');
  const file = join(directory, 'review.json');
  let pass = null, seq = 0, ticks = [], identity = null, adoptedHead = null, warned = false;
  const directoryIdentity = () => {
    try {
      const st = fs.lstatSync(directory);
      return st.isDirectory() ? `${st.dev}:${st.ino}:${st.birthtimeMs}` : null;
    } catch { return null; }
  };
  const observe = () => {
    const next = directoryIdentity();
    if (next !== identity || next === null) ticks = [];
    identity = next;
    if (identity === null) { adoptedHead = null; return { identity, rebuild: null }; }
    let rebuild = null;
    try { rebuild = rebuildEvidence(readRebuild()); } catch { /* unavailable evidence drops this tick */ }
    if (rebuild?.adoptedHead !== adoptedHead) ticks = [];
    adoptedHead = rebuild?.adoptedHead ?? null;
    return { identity, rebuild };
  };
  const warn = () => {
    if (!warned) {
      warned = true;
      try { log.error('review-daemon: wedge snapshot write failed — repair wedge-input storage; evidence unavailable'); } catch { /* closed log */ }
    }
  };
  const publish = () => {
    if (!identity) return;
    // Gaps age old healthy evidence out too: the window is 64 iterations,
    // not 64 successes collected over an arbitrarily long failure period.
    ticks = ticks.filter(t => t.seq > seq - WEDGE_MAX_TICKS);
    const temp = join(directory, `.review-${randomUUID()}.tmp`);
    try {
      const payload = JSON.stringify({ v: 1, cloneKey, generation: { bootId, adoptedHead }, seq, ticks });
      if (Buffer.byteLength(payload) > WEDGE_MAX_BYTES) throw Error('oversize');
      fs.writeFileSync(temp, payload, { flag: 'wx', mode: 0o600 });
      if (directoryIdentity() !== identity) throw Error('directory changed');
      fs.renameSync(temp, file);
      warned = false;
    } catch { ticks = []; warn(); }
    finally { try { fs.unlinkSync(temp); } catch { /* renamed, absent or removed with activation directory */ } }
  };
  const finish = complete => {
    const current = pass;
    pass = null;
    const end = observe();
    const endMs = now();
    if (complete && current && current.identity && end.identity === current.identity
      && end.rebuild && current.rebuild?.adoptedHead === end.rebuild.adoptedHead
      && count(endMs) && endMs >= current.startMs) {
      ticks.push({ seq: current.seq, startMs: current.startMs, endMs,
        eligible: current.eligible, started: current.started, refused: current.refused, rebuild: end.rebuild });
      ticks = ticks.slice(-WEDGE_MAX_TICKS);
    }
    publish();
  };
  const producer = {
    get active() { return directoryIdentity() !== null; },
    cloneKey,
    begin() {
      if (pass) finish(false);
      const start = observe();
      pass = { seq: ++seq, startMs: now(), ...start, eligible: 0, started: 0,
        refused: { clone_stale: 0, clone_reexec_required: 0, other: 0 }, pending: 0, staged: false };
    },
    dispatch(dispatch, args) {
      // Capture this pass; a late promise may never update a later tick.
      const current = pass;
      if (current) { current.eligible++; current.pending++; }
      const success = result => {
        if (current) {
          current.pending--;
          if (!result?.skipped && !result?.refused
            && ((Number.isSafeInteger(result?.jobPid) && result.jobPid > 0)
              || (typeof result?.agentId === 'string' && result.agentId.trim()))) current.started++;
          else current.refused.other++;
        }
        return result;
      };
      const failure = error => {
        if (current) {
          current.pending--;
          const reason = error instanceof PreStartDispatchRefusalError
            && ['clone_stale', 'clone_reexec_required'].includes(error.cloneReason) ? error.cloneReason : 'other';
          current.refused[reason]++;
        }
        throw error;
      };
      let result;
      try { result = dispatch(args); } catch (error) { return failure(error); }
      return result && typeof result.then === 'function' ? Promise.resolve(result).then(success, failure) : success(result);
    },
    stage(result) {
      if (!pass) return;
      pass.staged = false;
      try {
        pass.staged = !!result && !result.skipped && count(result.reviewsOwed) && Array.isArray(result.repos)
          && (!result.reconcileFailed || (Array.isArray(result.reconcileFailed) && !result.reconcileFailed.length))
          && !result.repos.some(r => !r || r.error || r.result?.reconcileFailed?.length)
          && !(result.failed ?? []).some(f => String(f?.error ?? '').includes('dispatch lease lost'));
      } catch { /* malformed settlement is a gap, never a failure of the real tick */ }
    },
    commit() {
      if (!pass) return;
      finish(pass.staged && pass.pending === 0 && count(pass.startMs));
    },
    gap() {
      if (!pass) ++seq; // outer withSelfSync skip/error, before the inner tick began
      finish(false);
    },
  };
  return producer;
}
