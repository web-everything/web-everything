/**
 * @file scripts/lib/remote-fallback-log.mjs
 * @description Best-effort row in `<lockRoot>/remote-fallbacks.jsonl` when verify-lane takes a LOCAL heavy slot, so
 *   the heavy report no longer shows "NO FALLBACK LOGGED". Same row shape as heavy-admission's recorder
 *   (ts, reason, detail, lane, kind). Logging only: never throws, changes no routing decision.
 *   Also reads JSONL and summarizes real fallback causes separately from advisory warnings.
 *   Under test (`isUnderTest`), a row whose lock root is a host pool lock root (the real user's
 *   `workspace/.lanes`, or this module's checkout's workspace `.lanes`, each with `.admission/heavy`,
 *   compared as canonical paths) is not written; root discovery runs only under test, inside the never-throw
 *   guard, and is complete only when both roots are found; an incomplete or failed discovery refuses every
 *   row, whatever its lock root.
 *   A reason in `decideRemote`'s text form that names a local-by-design or unreadable-load outcome
 *   (`remote.enabled=false…`, `…; loadPerCore=x <= y`, `…; load-unreadable`) is logged as its class
 *   (`local-remote-disabled`, `local-below-threshold`, `local-load-unreadable`) with the original text as
 *   `detail` when no detail was given; every other reason is logged unchanged.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir as osHomedir, userInfo as osUserInfo } from 'node:os';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { refineKind, holderLabel } from '../readiness/heavy-queue-projection.mjs';
import { canonicalPath } from '../readiness/heavy-admission.mjs';
import { isUnderTest } from './under-test.mjs';
import { workspaceFor } from './lane-pool-paths.mjs';

const MAX_BYTES = 512 * 1024;
const bounded = value => String(value).replace(/[\x00-\x1f\x7f-\x9f\u2028\u2029]/g, '?').slice(0, 4096);
const absoluteRoot = value => typeof value === 'string' && value.trim() !== '' && isAbsolute(value);

/** Both host pool origins are required; partial discovery cannot protect the missing origin. Never throws. */
export function hostFallbackLockRoots(options = {}) {
  try {
    const { userInfo = osUserInfo, homedir = osHomedir, moduleRoot } = options;
    let home;
    try { home = userInfo().homedir; } catch { /* the OS homedir fallback must still succeed */ }
    if (!absoluteRoot(home)) home = homedir();
    const checkout = moduleRoot === undefined ? resolve(dirname(fileURLToPath(import.meta.url)), '../..') : moduleRoot;
    if (!absoluteRoot(home) || !absoluteRoot(checkout)) return null;
    return [
      canonicalPath(join(home, 'workspace', '.lanes', '.admission', 'heavy')),
      canonicalPath(join(workspaceFor(checkout), '.lanes', '.admission', 'heavy')),
    ];
  } catch { return null; }
}

/** Only these local decision forms are classes; eligible-but-local and unknown reasons remain visible. */
export function normalizeFallbackReason(reason) {
  if (typeof reason !== 'string') return reason;
  if (/^remote\.enabled=false\b/.test(reason)) return 'local-remote-disabled';
  if (/^remote\.enabled=true\b.*; load-unreadable$/.test(reason)) return 'local-load-unreadable';
  if (/^remote\.enabled=true\b.*; loadPerCore=\S+ <= \S+$/.test(reason)) return 'local-below-threshold';
  return reason;
}

export function unloggedPathReason(caller) {
  return `unlogged-path:${typeof caller === 'string' && caller.trim() ? bounded(caller.trim()) : 'unknown'}`;
}

export const ADVISORY_REASONS = new Set(['credential-warn']);
/** R830/R823: the exact reasons heavy-admission logs for a run that is local by design. Each is a reason, not a failed
 *  remote attempt. Any other reason (a failed load read, an unrouted run, an unknown `local-*`) stays a visible real cause. */
export const LOCAL_BY_DESIGN_REASONS = new Set(['local-flag', 'local-container', 'local-remote-disabled', 'local-below-threshold']);
export const isLocalByDesignReason = reason => LOCAL_BY_DESIGN_REASONS.has(reason);

/** Pure aggregation. Unknown reasons remain real; ties keep the first encountered cause. */
export function summarize(rows) {
  const realCounts = new Map();
  const advisoryCounts = new Map();
  let total = 0;
  let advisory = 0;
  for (const row of rows) {
    if (!row || typeof row !== 'object' || Array.isArray(row)) continue;
    const reason = typeof row.reason === 'string' && row.reason ? row.reason : 'unknown';
    const isAdvisory = ADVISORY_REASONS.has(reason) || isLocalByDesignReason(reason);
    const counts = isAdvisory ? advisoryCounts : realCounts;
    counts.set(reason, (counts.get(reason) ?? 0) + 1);
    total++;
    if (isAdvisory) advisory++;
  }
  let topReal = null;
  for (const [reason, count] of realCounts) {
    if (!topReal || count > topReal.count) topReal = { reason, count };
  }
  return { total, advisory, real: total - advisory, byReason: Object.fromEntries(realCounts),
    advisoryByReason: Object.fromEntries(advisoryCounts), topReal };
}

/** IO boundary: expose missing/corrupt evidence and count an interrupted final append separately. */
export function readFallbackLog(file) {
  let raw;
  try { raw = readFileSync(file, 'utf8'); } catch (error) {
    if (error.code === 'ENOENT') return { rows: [], invalid: 0, missing: true, partial: 0 };
    throw error;
  }
  const rows = [];
  let invalid = 0;
  let partial = 0;
  const lines = raw.split('\n');
  for (const [index, line] of lines.entries()) {
    if (!line.trim()) continue;
    let row;
    try { row = JSON.parse(line); } catch {
      if (index === lines.length - 1 && !raw.endsWith('\n')) partial++;
      else invalid++;
      continue;
    }
    if (row === null || typeof row !== 'object' || Array.isArray(row)) invalid++;
    else rows.push(row);
  }
  return { rows, invalid, missing: false, partial };
}

/** Compatibility view for callers that only need valid rows. */
export function readFallbackRows(file) {
  return readFallbackLog(file).rows;
}

/** FB1: the slot's duration row refines a missing/`other` kind from the holder label (heavy-admission refineKind), so the
 *  fallback row must carry the same refined kind or the report join (lane + kind) misses it. Only `other` is refined. */
export function refinedFallbackKind(kind, argv = process.argv) {
  return kind == null || kind === 'other' ? refineKind(kind, { holder: holderLabel(argv) }) : kind;
}

export function recordLocalSlotFallback({ lockRoot, reason, detail, repo, kind: rawKind, now = () => Date.now(),
  env = process.env, hostRoots = hostFallbackLockRoots } = {}) {
  try {
    if (isUnderTest(env)) {
      const roots = hostRoots();
      // Refuse unknown roots before any write, even when the supplied lock root looks private.
      if (!Array.isArray(roots) || roots.length === 0 || !roots.every(absoluteRoot)) return null;
      const target = canonicalPath(lockRoot);
      if (roots.some(root => canonicalPath(root) === target)) return null;
    }
    const normalizedReason = normalizeFallbackReason(reason);
    if (normalizedReason !== reason && detail == null) detail = reason;
    const kind = rawKind == null ? rawKind : refinedFallbackKind(rawKind);
    const file = join(lockRoot, 'remote-fallbacks.jsonl');
    const row = { ts: new Date(now()).toISOString(), reason: bounded(normalizedReason ?? 'unknown'), detail: detail == null ? null : bounded(detail), lane: basename(String(repo)), kind: kind == null ? null : bounded(kind) };
    mkdirSync(lockRoot, { recursive: true });
    // Append (atomic for one small write); trim only when oversized, so concurrent writers never rewrite each other.
    if (existsSync(file) && statSync(file).size > MAX_BYTES) {
      // Keep whole rows only: drop the partial line the slice may start in.
      const tail = readFileSync(file, 'utf8').slice(-MAX_BYTES / 2);
      writeFileSync(file, tail.includes('\n') ? tail.slice(tail.indexOf('\n') + 1) : '', 'utf8');
    }
    appendFileSync(file, JSON.stringify(row) + '\n', 'utf8');
    return row;
  } catch { return null; }
}
