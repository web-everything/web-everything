/** Read-only evidence. RS-7336-2 must re-check current handlers before acting. */
import fs from 'node:fs';
import { homedir, hostname } from 'node:os';
import { join } from 'node:path';
import { resolveCoordinationRoot } from '../operations/coordination-root.mjs';
import { repoKeyForSlug, repoKeyForSlugTag } from '../lib/constellation-repos.mjs';

export const OWED_FIX_STALE_MS = 1800000;
export const OWED_FIX_MODE = 'shadow';
export const OWED_FIX_BUDGET_MS = 250;
export const OWED_FIX_MAX_ROWS = 200;
export const OWED_FIX_MAX_CLAIMS = 500;
export const OWED_FIX_MAX_SNAPSHOT_BYTES = 1048576;
export const OWED_FIX_MAX_CLAIM_BYTES = 65536;
const statuses = new WeakMap();
const plain = value => value !== null && typeof value === 'object'
  && [Object.prototype, null].includes(Object.getPrototypeOf(value));
const nonnegative = value => Number.isSafeInteger(value) && value >= 0;
const stamp = value => typeof value === 'string' && Number.isFinite(Date.parse(value)) ? Date.parse(value) : null;
const sha = value => typeof value === 'string' && /^[a-f0-9]{40}$/.test(value);

export function owedRowsFromSnapshot(snapshot, headOf, now) {
  const empty = status => ({ status, rows: [], generatedAt: null });
  if (snapshot === undefined) return empty('snapshot-unreadable');
  if (!plain(snapshot) || !plain(snapshot.prs) || !nonnegative(snapshot.covered) || !nonnegative(snapshot.total)
    || stamp(snapshot.generatedAt) === null || !Number.isFinite(now)) return empty('snapshot-invalid');
  const generatedAt = stamp(snapshot.generatedAt);
  if (snapshot.stale !== false || snapshot.covered !== snapshot.total
    || now - generatedAt < 0 || now - generatedAt > OWED_FIX_STALE_MS) return empty('snapshot-stale');
  const rows = Object.entries(snapshot.prs).map(([key, entry]) => {
    const match = /^([a-z]+)#([1-9][0-9]{0,9})$/.exec(key);
    if (!match || !plain(entry) || !sha(entry.head)) return { key, sortKey: key, pr: 0, reason: 'row-malformed' };
    const [, short, number] = match;
    const repo = repoKeyForSlug(short) ?? (short ? repoKeyForSlugTag(short) : null);
    const pr = Number(number);
    return { key, sortKey: repo ?? short, repo, pr, ...(repo ? {} : { reason: 'repo-unmapped' }),
      owed: entry.stage === 'fix', owedHead: entry.head, owedSince: stamp(entry.stageSince),
      checkerUnhandled: entry.cls === 'unhandled', head: repo ? headOf(repo, pr) : null };
  });
  return { status: 'ok', rows, generatedAt };
}

export function detectOwedWithoutFixer(rows, { now, liveFixer, clock }) {
  const start = clock();
  const detected = [], skipped = [];
  const ordered = [...rows].sort((a, b) => a.sortKey < b.sortKey ? -1 : a.sortKey > b.sortKey ? 1 : a.pr - b.pr);
  let exhausted = !Number.isFinite(start) || !Number.isFinite(now);
  for (const [index, row] of ordered.entries()) {
    let reason = index >= OWED_FIX_MAX_ROWS ? 'budget-exceeded' : row.reason;
    let liveness = false;
    if (!reason) {
      reason = !row.owed ? 'not-owed' : !sha(row.head) ? 'head-unknown'
        : row.owedHead !== row.head ? 'head-moved' : !Number.isFinite(row.owedSince) ? 'no-owed-since'
          : now - row.owedSince < OWED_FIX_STALE_MS ? 'young' : !row.checkerUnhandled ? 'checker-handled' : null;
    }
    if (!reason) {
      liveness = true;
      const elapsed = clock() - start;
      exhausted ||= !Number.isFinite(elapsed) || elapsed > OWED_FIX_BUDGET_MS;
      if (exhausted) reason = 'budget-exceeded';
      else {
        try {
          const verdict = liveFixer(row);
          reason = verdict === 'live' ? 'fixer-live' : verdict === 'none' ? null : 'liveness-unknown';
        } catch { reason = 'liveness-error'; }
      }
    }
    if (reason) skipped.push({ ...row, reason, liveness });
    else detected.push({ ...row, ageMs: now - row.owedSince });
  }
  return { detected, skipped, capped: Math.max(0, ordered.length - OWED_FIX_MAX_ROWS) };
}

/** Signal zero only; no process-group targets. Identity stays unverified. */
export function kill0Probe(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 1) return { alive: null, identity: 'unverified' };
  try { process.kill(pid, 0); return { alive: true, identity: 'unverified' }; }
  catch (error) {
    return { alive: error?.code === 'ESRCH' ? false : error?.code === 'EPERM' ? true : null, identity: 'unverified' };
  }
}

function readBounded(file, maxBytes) {
  const stat = fs.statSync(file);
  if (!stat.isFile() || stat.size > maxBytes) throw new Error('evidence-file-invalid');
  const buffer = Buffer.alloc(maxBytes + 1);
  const fd = fs.openSync(file, 'r');
  try {
    let bytes = 0;
    // Each non-EOF read advances; allocation and total bytes read stay capped even after file growth.
    while (bytes < buffer.length) {
      const length = buffer.length - bytes;
      const count = fs.readSync(fd, buffer, bytes, length, bytes);
      if (!Number.isSafeInteger(count) || count < 0 || count > length) throw new Error('evidence-read-invalid');
      if (count === 0) break;
      bytes += count;
    }
    if (bytes > maxBytes) throw new Error('evidence-file-oversized');
    return JSON.parse(buffer.toString('utf8', 0, bytes));
  } finally { fs.closeSync(fd); }
}

/** One index per invocation token, including invocations at identical timestamps.
 * The soft budget is checked between reads; byte and count limits bound the work structurally. */
export function defaultOwedFixIo({ snapshotPath = join(homedir(), 'workspace', '.operations', 'handoff', 'state', 'pr-handled.json'),
  claimsDir = join(resolveCoordinationRoot(), 'fix-dispatch-claims'), probe = kill0Probe, clock = Date.now } = {}) {
  let previousPass, index;
  const scan = () => {
    const claims = [];
    try {
      const start = clock();
      let names;
      try { names = fs.readdirSync(claimsDir); }
      catch (error) { return error?.code === 'ENOENT' ? { claims } : { unknown: true }; }
      if (!Number.isFinite(start) || names.length > OWED_FIX_MAX_CLAIMS) return { unknown: true };
      for (const name of names.sort()) {
        const elapsed = clock() - start;
        if (!Number.isFinite(elapsed) || elapsed > OWED_FIX_BUDGET_MS) return { unknown: true };
        const claim = readBounded(join(claimsDir, name, 'lock.json'), OWED_FIX_MAX_CLAIM_BYTES);
        const meta = claim?.meta;
        const repo = plain(meta) && typeof meta.repo === 'string' ? repoKeyForSlug(meta.repo) : null;
        const pr = Number(meta?.pr);
        if (!plain(claim) || !repo || !['number', 'string'].includes(typeof meta.pr)
          || !Number.isSafeInteger(pr) || pr <= 0) return { unknown: true };
        claims.push({ claim, repo, pr });
      }
      return { claims };
    } catch { return { unknown: true }; }
  };
  const claimVerdict = (claim, now) => {
    const meta = claim.meta;
    if (!meta.host || meta.host !== hostname()) return 'unknown';
    const stamped = Object.hasOwn(meta, 'runnerPid');
    const pid = stamped ? meta.runnerPid : claim.pid;
    if (!Number.isSafeInteger(pid) || pid <= 1) return 'unknown';
    let result;
    try { result = probe(pid); } catch { return 'unknown'; }
    if (!result || ![true, false].includes(result.alive)
      || !['match', 'mismatch', 'unverified'].includes(result.identity)) return 'unknown';
    if (stamped) {
      if (!result.alive) return 'dead';
      return result.identity === 'mismatch' && meta.runnerStart && meta.runnerArgv ? 'dead' : 'live';
    }
    if (result.alive) return 'live';
    const heartbeat = stamp(claim.heartbeatAt);
    return heartbeat !== null && now - heartbeat < 900000 ? 'unknown' : 'dead';
  };
  return {
    clock,
    readSnapshot() { try { return readBounded(snapshotPath, OWED_FIX_MAX_SNAPSHOT_BYTES); } catch { return undefined; } },
    liveFixer({ repo, pr, now, pass = {} }) {
      if (!index || previousPass !== pass) { previousPass = pass; index = scan(); }
      if (index.unknown || !Number.isFinite(now)) return 'unknown';
      let unknown = false;
      for (const entry of index.claims) {
        if (entry.repo !== repo || entry.pr !== pr) continue;
        const verdict = claimVerdict(entry.claim, now);
        if (verdict === 'live') return 'live';
        unknown ||= verdict === 'unknown';
      }
      return unknown ? 'unknown' : 'none';
    },
  };
}

export function shadowRow(result, previousStatus) {
  const { status, detected, skipped, capped, now, generatedAt } = result;
  const unknown = skipped.filter(row => row.liveness && ['liveness-unknown', 'liveness-error', 'budget-exceeded'].includes(row.reason)).length;
  const snap = status === 'ok' ? `${Math.floor((now - generatedAt) / 60000)}m` : '-';
  const prefix = `owed-fix-shadow: mode=${OWED_FIX_MODE} status=${status} detected=${detected.length}`;
  if (detected.length) return `${prefix} ${detected.map(row => `${row.repo}#${row.pr}@${row.head.slice(0, 7)} age=${Math.floor(row.ageMs / 60000)}m`).join(' ')}; snap=${snap} unknown=${unknown} capped=${capped}`;
  return status === previousStatus ? null : `${prefix} rows=${skipped.length} unknown=${unknown} capped=${capped} snap=${snap}`;
}

export function runOwedFixShadow(plannerInput, io, log) {
  const { now, prs, repo } = plannerInput;
  const repoKey = repoKeyForSlug(repo);
  const heads = new Map();
  for (const pr of prs) {
    // Duplicate PR evidence is ambiguous even when the reported heads agree.
    heads.set(pr.number, heads.has(pr.number) ? null : pr.headRefOid);
  }
  const mapped = owedRowsFromSnapshot(io.readSnapshot(), (key, pr) => key === repoKey ? heads.get(pr) ?? null : null, now);
  const pass = {};
  const result = { ...mapped, now, ...detectOwedWithoutFixer(mapped.rows, {
    now, clock: io.clock, liveFixer: row => io.liveFixer({ repo: row.repo, pr: row.pr, now, pass }),
  }) };
  const line = shadowRow(result, statuses.get(io));
  statuses.set(io, result.status);
  if (line) { try { log(line); } catch { /* Logging cannot alter the planner. */ } }
  return result;
}
