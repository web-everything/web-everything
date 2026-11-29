/**
 * R755: abandonment is a sidecar; never rewrite a run record.
 * A record mtime NEWER than its tombstone wins (alive); equal or older means abandoned.
 * Version-bound tombstones additionally require the exact observed record stat identity; a mismatch is alive.
 * Unreadable/malformed evidence fails closed toward alive. Creation is exclusive; only a STALE sidecar (one that
 * no longer abandons its record) is replaced, atomically — never a valid one.
 */
import * as nodeFs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { runPath, resolveRunsDir } from '../operations/run-store.mjs';
import { validateRunRecord } from '../operations/run-record.mjs';

export function abandonedPath(id, dir = resolveRunsDir()) {
  return runPath(id, dir).replace(/\.json$/, '.abandoned.json');
}

/**
 * Creation is exclusive. An existing sidecar that is still a VALID tombstone for the current record (a concurrent
 * reaper's) is kept: `alreadyAbandoned`. One that no longer abandons the record is STALE: a resumed run whose record
 * version or mtime moved, or an empty/partial file left by a crash between open and write. Left in place it would make
 * the run permanently un-reapable, so it is replaced atomically (temp file + rename, never a partial overwrite).
 */
export function markRunAbandoned({ id, dir, reason, probes, by, now = Date.now(), fs = nodeFs }) {
  const body = JSON.stringify({ at: new Date(now).toISOString(), reason, probes, by }) + '\n';
  const path = abandonedPath(id, dir);
  let fd;
  try { fd = fs.openSync(path, 'wx'); }
  catch (e) {
    if (e.code !== 'EEXIST') throw e;
    if ((by === 'reap-dead-review-runs' ? isReaperTombstone : isRunAbandoned)(id, dir, { fs })) return { written: false, alreadyAbandoned: true };
    // A poisoned sidecar (a directory, EACCES, ENOSPC) must not abort a whole sweep: report it so the caller keeps this id.
    try { replaceStaleTombstone(fs, path, body); }
    catch (err) { return { written: false, alreadyAbandoned: false, staleUnreplaceable: String(err?.code ?? err?.message ?? 'unknown') }; }
    return { written: true, alreadyAbandoned: false, replacedStale: true };
  }
  try { fs.writeFileSync(fd, body, 'utf8'); }
  finally { fs.closeSync(fd); }
  return { written: true, alreadyAbandoned: false };
}

function replaceStaleTombstone(fs, path, body) {
  // The suffix keeps the temp out of listRunIds and out of the reaper's `<id>.json.<pid>.<x>.tmp` writer match.
  const tmp = `${path}.${process.pid}.${randomUUID()}.tmp`;
  try {
    fs.writeFileSync(tmp, body, { encoding: 'utf8', flag: 'wx' });
    fs.renameSync(tmp, path);
  } catch (e) {
    try { fs.rmSync(tmp, { force: true }); } catch { /* best-effort; the original error is what matters */ }
    throw e;
  }
}

export function isAbandonedGivenStats(tombstoneMtimeMs, recordMtimeMs) {
  return Number.isFinite(tombstoneMtimeMs) && Number.isFinite(recordMtimeMs)
    && recordMtimeMs <= tombstoneMtimeMs;
}

/** Shared record identity for the reaper snapshot and tombstone reader (including atomic replacements). */
export function runRecordVersion(stat) {
  const fields = [stat.dev, stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs];
  if (!fields.every(Number.isFinite)) throw new TypeError('unreadable run record version');
  return JSON.stringify(fields);
}

export function isRunAbandoned(id, dir, { fs = nodeFs } = {}) {
  try {
    const path = abandonedPath(id, dir);
    const t = JSON.parse(fs.readFileSync(path, 'utf8'));
    if (!t || typeof t !== 'object' || Array.isArray(t) || typeof t.at !== 'string'
      || !Number.isFinite(Date.parse(t.at)) || typeof t.reason !== 'string' || !t.reason
      || typeof t.by !== 'string' || !t.by || !t.probes || typeof t.probes !== 'object' || Array.isArray(t.probes)) return false;
    const recordStat = fs.statSync(runPath(id, dir));
    // Older, unbound sidecars retain the original mtime rule. A present but invalid binding fails closed.
    if (Object.hasOwn(t.probes, 'recordVersion') && (typeof t.probes.recordVersion !== 'string'
      || t.probes.recordVersion !== runRecordVersion(recordStat))) return false;
    return isAbandonedGivenStats(fs.statSync(path).mtimeMs, recordStat.mtimeMs);
  } catch { return false; }
}

export function isRunTerminalOrAbandoned(record, id, dir, isTerminal) {
  return !!isTerminal(record) || isRunAbandoned(id, dir);
}

/** Strict R755 evidence. The caller may supply the stat belonging to its payload snapshot. */
export function isReaperTombstone(id, dir, { fs = nodeFs, recordStat } = {}) {
  try {
    const t = JSON.parse(fs.readFileSync(abandonedPath(id, dir), 'utf8'));
    const st = recordStat ?? fs.statSync(runPath(id, dir));
    return t?.by === 'reap-dead-review-runs' && typeof t.at === 'string' && Number.isFinite(Date.parse(t.at))
      && typeof t.reason === 'string' && !!t.reason && typeof t.probes?.recordVersion === 'string'
      && t.probes.recordVersion === runRecordVersion(st)
      && isAbandonedGivenStats(fs.statSync(abandonedPath(id, dir)).mtimeMs, st.mtimeMs);
  } catch { return false; }
}

/**
 * Only the initial read is disposable. Any later finding can contain an unreduced juror answer;
 * keep even clean/malformed answers and unknown step names rather than duplicate the verdict reducer.
 * Legacy startable records may omit findings; a present malformed container still holds.
 */
export function hasRecordedReviewAnswer(record) {
  const findings = record.findings;
  if (findings === undefined) return false;
  if (!findings || typeof findings !== 'object' || Array.isArray(findings)) return true;
  return Object.keys(findings).some(step => step !== 'read');
}

/** Structural and semantic permission to ignore evidence; a tombstone never erases an answer/verdict/effect. */
export function reaperReviewShape(record) {
  if (!validateRunRecord(record).ok || record.op !== 'review-pr' || record.verdict != null
    || record.outcome === 'refused' || record.resumeOf != null || record.resumedAt != null
    || hasRecordedReviewAnswer(record)) return false;
  const p = record.pending;
  return (p == null || p.kind === 'judge')
    && !(p && (Array.isArray(p.options) || Object.hasOwn(p, 'asks') || Object.hasOwn(p, 'of')))
    && p?.step !== 'mandatoryReferrals'
    && record.effects.every(e => e.status === 'applied' && e.step !== 'mandatoryReferrals');
}

export function isReapedReviewSnapshot(record, id, dir, recordStat, { stat = nodeFs.statSync, fs = nodeFs } = {}) {
  try {
    return reaperReviewShape(record) && record.id === id
      && isReaperTombstone(id, dir, { fs, recordStat })
      && runRecordVersion(stat(runPath(id, dir))) === runRecordVersion(recordStat);
  } catch { return false; }
}
