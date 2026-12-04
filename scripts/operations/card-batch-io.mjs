/** Durable card admission: exclusive lease, isolated Git objects, remote recovery, atomic membership. */
import { execFileSync } from 'node:child_process';
import {
  appendFileSync, closeSync, linkSync, lstatSync, mkdirSync, mkdtempSync, openSync, readFileSync,
  realpathSync, renameSync, rmSync, statSync, truncateSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { setImmediate } from 'node:timers/promises';
import { capDayET, checkCapLedger, mergeMembers, planAdmit, planBatchCap } from './card-batch.mjs';
import { automationStateRoot } from '../lib/automation-home.mjs';
import { execFileSyncThrottled } from '../lib/gh-throttle.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
/**
 * Batch state is SHARED by every clone that files cards (review, fix, health, build daemons and lanes): a
 * per-clone directory would give each clone its own idea of the open batch, and two clones would then race the
 * same `lane/card-batch-<kind>-<n>` ref. So it lives in the automation state home, outside every git tree
 * (`WE_CARD_BATCH_STATE_DIR` overrides it).
 */
export function cardBatchStateDir(env = process.env) {
  return env?.WE_CARD_BATCH_STATE_DIR || join(automationStateRoot(env), 'card-batch');
}
const MARKER = 'Card-Batch: ';
export const AI_TRAILER = 'Co-Authored-By: Claude <noreply@anthropic.com>';
const refuse = reason => ({ action: 'refuse', reason });
const readJSON = path => {
  try { return JSON.parse(readFileSync(path, 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
};
const ms = value => value instanceof Date ? value.getTime() : typeof value === 'number' ? value : Date.parse(value);
const COMMIT_ID = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/;

/** The lock as found on disk: its lease (null when empty/unparseable) and mtime; undefined when absent. */
function readLock(path) {
  let mtimeMs;
  try { mtimeMs = statSync(path).mtimeMs; } catch (error) { if (error.code === 'ENOENT') return undefined; throw error; }
  try {
    const lease = JSON.parse(readFileSync(path, 'utf8'));
    return { lease: lease && typeof lease === 'object' ? lease : null, mtimeMs };
  } catch (error) {
    if (error.code === 'ENOENT') return undefined;
    return { lease: null, mtimeMs };
  }
}
/** A lock with no readable expiry (a producer died between creating and writing it) ages out by mtime. */
const lockExpiry = (lock, leaseMs) => Number.isFinite(ms(lock.lease?.expiresAt)) ? ms(lock.lease.expiresAt) : lock.mtimeMs + leaseMs;
/** Token of the lease currently on disk; any unreadable lock reads as nobody's. */
export const tokenOf = path => readLock(path)?.lease?.token;

/** Git runner whose captured output is bounded at 16 MiB; `maxBuffer` follows `...options`, so a caller cannot raise it. */
export const gitIn = cwd => (args, options = {}) => execFileSync('git', args, {
  cwd, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], ...options, maxBuffer: 16 * 1024 * 1024,
  env: { ...process.env, GIT_AUTHOR_NAME: 'Card batch', GIT_AUTHOR_EMAIL: 'card-batch@localhost',
    GIT_COMMITTER_NAME: 'Card batch', GIT_COMMITTER_EMAIL: 'card-batch@localhost',
    GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' },
});

/**
 * The seal worker WRITES to the PR (body, hold label, ready/undo), so it must play the worker App role. A read-only
 * caller (health-watch is the `observer` role, and its auth setup exports WE_GITHUB_APP_ROLE=observer) would otherwise
 * hand its role to the detached child through the inherited env, and every write fails "Resource not accessible by
 * integration" forever (live 2026-10-21: #5790 stuck draft-withdrawn, #5794 stuck at record-sealed).
 */
export const sealJobEnv = (env = process.env) => ({ ...env, WE_GITHUB_APP_ROLE: 'worker' });

/** A token prevents a finishing, expired producer from releasing its successor's lease. */
export function acquireLease(path, owner, now, leaseMs, hook) {
  const lease = { owner, expiresAt: now + leaseMs, token: randomUUID() };
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const fd = openSync(path, 'wx');
      try { writeFileSync(fd, JSON.stringify(lease)); } finally { closeSync(fd); }
      return lease;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      const held = readLock(path);
      if (!held) continue;
      if (lockExpiry(held, leaseMs) > now) return null;
      hook?.('before-stale-removal');
      // Rename the lock away so only one contender can claim it, then judge what was actually claimed: if a successor
      // replaced the stale lock first, put the live one back instead of destroying it. The lock is briefly absent in
      // that case; every holder checks its token before writing, so the cost is a spurious `lease-held`, never a
      // second writer.
      const claimed = `${path}.stale-${randomUUID()}`;
      try { renameSync(path, claimed); } catch (error) { if (error.code === 'ENOENT') continue; throw error; }
      try {
        const taken = readLock(claimed);
        if (taken && lockExpiry(taken, leaseMs) > now) {
          try { linkSync(claimed, path); } catch (error) { if (error.code !== 'EEXIST') throw error; }
        }
      } finally { rmSync(claimed, { force: true }); }
    }
  }
  return null;
}

export function atomicRecord(path, state) {
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    writeFileSync(temporary, `${JSON.stringify(state, null, 2)}\n`, { flag: 'wx' });
    renameSync(temporary, path);
  } finally { rmSync(temporary, { force: true }); }
}

const defaultCapPage = ({ repo, query }) => JSON.parse(execFileSyncThrottled('gh', [
  'api', `repos/${repo}/pulls?${query}&per_page=100`, '--jq', '[.[] | {ref: .head.ref, repo: .head.repo.full_name, created: .created_at}]',
], { encoding: 'utf8', timeout: 15_000, maxBuffer: 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] }));

function validateLedger(ledgerText) {
  if (checkCapLedger({ ledgerText, prs: [], since: '1970-01-01T00:00:00Z' }).status !== 'pass') {
    throw new Error('card-batch ledger: bad-ledger-record; retain the card for operator investigation');
  }
}

/** Inspect complete records without changing evidence; only an incomplete final line is repairable. */
function readLedger(path) {
  let bytes;
  try { bytes = readFileSync(path); } catch (error) { if (error.code !== 'ENOENT') throw error; bytes = Buffer.alloc(0); }
  const end = bytes.length && bytes.at(-1) !== 10 ? bytes.lastIndexOf(10) + 1 : bytes.length;
  const complete = bytes.subarray(0, end).toString('utf8');
  validateLedger(complete);
  const records = complete ? complete.slice(0, -1).split('\n').map(line => JSON.parse(line)) : [];
  return { bytes, end, records };
}

/** Called only under the coordinator lease. A torn tail cannot consume the next complete record. */
function appendLedger(path, record, log, stillHeld) {
  if (!stillHeld()) return false;
  const { bytes, end, records } = readLedger(path);
  validateLedger(`${JSON.stringify(record)}\n`);
  if (!stillHeld()) return false;
  if (end !== bytes.length) {
    truncateSync(path, end);
    log(`card-batch ledger: torn tail cut (${bytes.length - end} bytes)`);
  }
  if (record.decision === 'opened' && records.some(row => row.decision === 'opened' && row.batchRef === record.batchRef)) return true;
  if (!stillHeld()) return false;
  appendFileSync(path, `${JSON.stringify(record)}\n`);
  return true;
}

/** Returns admission/dedupe/refusal; injected crashes throw CARD_BATCH_CRASH at the named boundary. */
export async function admitCard(input, {
  stateDir = cardBatchStateDir(), remote = 'origin', clock = Date.now,
  owner = `${process.pid}:${randomUUID()}`, policy, leaseMs = 60_000, crashAt, hook,
  batchCap, readCapPage = defaultCapPage, log = line => console.error(line),
} = {}) {
  const now = () => ms(clock());
  const initial = planAdmit({ state: null, input, policy, now: now(), owner });
  if (initial.action === 'refuse') return initial;
  if (!Number.isFinite(leaseMs) || leaseMs <= 0) throw new TypeError('leaseMs must be positive');
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(input.source?.repo ?? '')
    || typeof input.idemKey !== 'string' || !input.idemKey || typeof input.cardId !== 'string' || !input.cardId) {
    throw new TypeError('source.repo, cardId and idemKey are required');
  }
  // Values below reach git as positional argv: a leading `--` would parse as an option (e.g. --upload-pack=<cmd>).
  if (typeof input.baseSha !== 'string' || !COMMIT_ID.test(input.baseSha)) throw new TypeError('baseSha must be a full commit id');
  if (typeof remote !== 'string' || !remote || remote.startsWith('-')) throw new TypeError('remote must not be empty or start with "-"');
  const repoDir = resolve(input.laneDir ?? ROOT);
  const statePath = join(stateDir, `${input.source.repo.replaceAll('/', '-')}-${input.kind}.json`);
  const lockPath = `${statePath}.lock`;
  mkdirSync(stateDir, { recursive: true });
  const lease = acquireLease(lockPath, owner, now(), leaseMs, hook);
  if (!lease) return refuse('lease-held');
  const auditLease = { owner: lease.owner, expiresAt: lease.expiresAt };
  let scratch;
  const stillHeld = () => tokenOf(lockPath) === lease.token && now() < lease.expiresAt;
  const crash = point => {
    hook?.(point);
    if (crashAt === point) {
      const error = new Error(`card batch injected crash: ${point}`);
      error.code = 'CARD_BATCH_CRASH';
      error.point = point;
      throw error;
    }
  };
  try {
    // Permit independent producers to contend even when Git itself is synchronous.
    await setImmediate();
    const recorded = readJSON(statePath);
    if (recorded?.batchRef && !COMMIT_ID.test(String(recorded.headSha))) return refuse('head-mismatch');
    // The lockfile is authoritative. State's lease is the audit snapshot of its last writer.
    let plan = planAdmit({ state: recorded && { ...recorded, lease: auditLease }, input, policy, now: now(), owner });
    if (plan.action === 'refuse') return plan;
    const seq = recorded?.batchRef ? recorded.seq : (recorded?.seq ?? 0) + 1;
    const ref = `refs/heads/${recorded?.batchRef ?? `lane/card-batch-${input.kind}-${seq}`}`;
    scratch = mkdtempSync(join(tmpdir(), 'card-batch-'));
    const git = gitIn(scratch);
    // Resolve remote aliases in the producer repo; all writes happen in this private repository.
    let target = remote;
    const aliases = git(['remote'], { cwd: repoDir }).trim().split('\n');
    if (aliases.includes(remote)) target = git(['remote', 'get-url', '--push', remote], { cwd: repoDir }).trim();
    if (!isAbsolute(target) && !/^[\w+.-]+:\/\//.test(target) && !/^[^/]+:/.test(target)) target = resolve(repoDir, target);
    if (target.startsWith('-')) throw new TypeError('remote url must not start with "-"');
    git(['init', '--bare', '-q', scratch]);
    git(['fetch', '--no-tags', repoDir, `+${input.baseSha}:refs/card-batch/base`]);
    const baseSha = git(['rev-parse', 'refs/card-batch/base^{commit}']).trim();
    const advertised = git(['ls-remote', '--refs', target, ref]).trim();
    let remoteHead = null;
    if (advertised) {
      git(['fetch', '--no-tags', target, `+${ref}:refs/card-batch/remote`]);
      remoteHead = git(['rev-parse', 'refs/card-batch/remote^{commit}']).trim();
    }
    let state = recorded?.batchRef ? { ...recorded, lease: auditLease } : {
      batchRef: ref.slice('refs/heads/'.length), seq, headSha: baseSha,
      openedAt: new Date(now()).toISOString(), lease: auditLease, members: [],
    };
    let entries = [];
    if (remoteHead && remoteHead !== state.headSha) {
      // Only a continuous suffix of coordinator commits can repair a missing record.
      try {
        git(['merge-base', '--is-ancestor', state.headSha, remoteHead]);
        const commits = git(['rev-list', '--reverse', `${state.headSha}..${remoteHead}`]).trim().split('\n');
        entries = commits.map(commitSha => {
          const parents = git(['show', '-s', '--format=%P', commitSha]).trim().split(' ');
          const message = git(['show', '-s', '--format=%B', commitSha]);
          const lines = message.split('\n').filter(line => line.startsWith(MARKER));
          if (parents.length !== 1 || lines.length !== 1) throw new Error('unrecognized commit');
          const data = JSON.parse(lines[0].slice(MARKER.length));
          const changed = git(['diff-tree', '--no-commit-id', '--name-status', '-r', '-z', commitSha]).split('\0');
          const tree = git(['ls-tree', commitSha, '--', data.cardPath]).trim();
          if (changed.length !== 3 || changed[0] !== 'A' || changed[1] !== data.cardPath
            || !tree.startsWith('100644 blob ') || data.source?.repo !== input.source.repo
            || data.kind !== input.kind || !Number.isFinite(Date.parse(data.admittedAt))) throw new Error('invalid card evidence');
          return { commitSha, parentSha: parents[0], batchRef: data.batchRef, cardPath: data.cardPath, cap: data.cap,
            member: { cardId: data.cardId, idemKey: data.idemKey, commitSha, source: data.source, admittedAt: data.admittedAt } };
        });
      } catch { return refuse('head-mismatch'); }
    }
    plan = planAdmit({ state, input: { ...input,
      remoteHead: remoteHead ?? (recorded?.batchRef ? null : baseSha), remoteLogEntries: entries,
    }, policy, now: now(), owner });
    const recovered = plan.action === 'reconcile';
    if (recovered) {
      state = plan.state;
      if (!recorded?.batchRef) state.openedAt = entries[0].member.admittedAt;
      plan = planAdmit({ state, input, policy, now: now(), owner });
    }
    if (plan.action === 'refuse') return plan;
    if (!stillHeld()) return refuse('lease-held');
    const capEnabled = batchCap !== undefined && batchCap !== null && input.kind === 'prevention';
    const opening = !recorded?.batchRef && !recovered && !remoteHead;
    let cap;
    const confirmOpening = (confirmedBy, evidence) => appendLedger(`${statePath}.cap.log`, {
      at: new Date(now()).toISOString(), decision: 'opened', confirmedBy, seq, batchRef: state.batchRef,
      cap: evidence ?? null, ...(evidence === undefined ? { legacy: true } : {}),
    }, log, stillHeld);
    if (capEnabled && recovered && !recorded?.batchRef && !confirmOpening('recovery', entries[0].cap)) return refuse('lease-held');
    if (capEnabled && opening) {
      cap = { openPrs: null, createdToday: null, maxOpenPrs: batchCap.maxOpenPrs, maxPerDay: batchCap.maxPerDay };
      let reason = planBatchCap({ ...cap, openPrs: 0, createdToday: 0 });
      let detail = reason === 'batch-cap-unknown' ? 'invalid-cap' : 'zero';
      const today = capDayET(now());
      if (!today) { reason = 'batch-cap-unknown'; detail = 'bad-clock'; }
      if (!reason && (cap.maxPerDay !== null || cap.maxOpenPrs !== null) && lease.expiresAt - now() < 35_000) return refuse('lease-held');
      for (const kind of ['day', 'open']) {
        if (reason || (kind === 'day' ? cap.maxPerDay : cap.maxOpenPrs) === null) continue;
        let rows;
        try { rows = await readCapPage({ repo: input.source.repo, query: kind === 'day' ? 'state=all&sort=created&direction=desc' : 'state=open' }); }
        catch { reason = 'batch-cap-unknown'; detail = 'read-failed'; }
        if (!stillHeld()) return refuse('lease-held');
        if (reason) break;
        if (capDayET(now()) !== today) { reason = 'batch-cap-unknown'; detail = 'day-changed'; break; }
        if (!Array.isArray(rows)) { reason = 'batch-cap-unknown'; detail = 'read-failed'; break; }
        if (rows.some(row => typeof row?.ref !== 'string')) { reason = 'batch-cap-unknown'; detail = 'bad-row'; break; }
        const coordinatorHeads = rows.filter(row => /^lane\/card-batch-prevention-\d+(?:-r\d+)?$/.test(row.ref));
        if (coordinatorHeads.some(row => typeof row.repo !== 'string' || !/^[a-z\d-]+\/[a-z\d_.-]+(?![\s\S])/i.test(row.repo))) {
          reason = 'batch-cap-unknown'; detail = 'bad-repo'; break;
        }
        const repositoryHeads = coordinatorHeads.filter(row => row.repo.toLowerCase() === input.source.repo.toLowerCase());
        if (kind === 'day') {
          const heads = repositoryHeads.filter(row => /^lane\/card-batch-prevention-\d+$/.test(row.ref));
          if (heads.some(row => typeof row.created !== 'string' || !capDayET(row.created))) {
            reason = 'batch-cap-unknown'; detail = 'bad-created'; break;
          }
          const lastDay = rows.length ? capDayET(rows.at(-1).created) : null;
          if (rows.length > 100 || rows.length === 100 && (!lastDay || lastDay >= today)) {
            reason = 'batch-cap-unknown'; detail = 'day-incomplete'; break;
          }
          cap.createdToday = heads.filter(row => capDayET(row.created) === today).length;
          reason = planBatchCap({ ...cap, openPrs: 0 });
        } else {
          if (rows.length >= 100) { reason = 'batch-cap-unknown'; detail = 'page-full'; break; }
          cap.openPrs = repositoryHeads.length;
          reason = planBatchCap(cap);
        }
        detail = 'at-bound';
      }
      if (reason) {
        if (!appendLedger(`${statePath}.cap.log`, { at: new Date(now()).toISOString(), decision: 'refused', reason, detail, seq, cap }, log, stillHeld)) return refuse('lease-held');
        return refuse(reason);
      }
    }
    if (!stillHeld()) return refuse('lease-held');
    if (plan.action === 'dedupe') {
      if (recovered) atomicRecord(statePath, state);
      return { ...plan, state };
    }
    // Read bytes without filters; build a tree from exactly one new regular blob.
    const card = resolve(repoDir, input.cardPath);
    if (!lstatSync(card).isFile() || (statSync(card).mode & 0o111)
      || !realpathSync(card).startsWith(`${realpathSync(repoDir)}${sep}`)
      || git(['ls-tree', state.headSha, '--', input.cardPath]).trim()) return refuse('ineligible-change');
    const bytes = readFileSync(card);
    git(['read-tree', state.headSha]);
    const blob = git(['hash-object', '-w', '--stdin'], { input: bytes }).trim();
    git(['update-index', '--add', '--cacheinfo', '100644', blob, input.cardPath]);
    const tree = git(['write-tree']).trim();
    const admittedAt = new Date(now()).toISOString();
    const metadata = { cardPath: input.cardPath, cardId: input.cardId, idemKey: input.idemKey,
      source: input.source, kind: input.kind, batchRef: state.batchRef, admittedAt, ...(cap ? { cap } : {}) };
    // The trailer marks the commit as AI-authored, so the drain's AI-generated gate can land the batch PR.
    const message = `Admit card ${JSON.stringify(input.cardId)} (idemKey ${JSON.stringify(input.idemKey)})\n\n${MARKER}${JSON.stringify(metadata)}\n\n${AI_TRAILER}\n`;
    const commitSha = git(['commit-tree', tree, '-p', state.headSha], { input: message }).trim();
    crash('after-commit');
    if (!stillHeld()) return refuse('lease-held');
    // Known ledger corruption must block publication; later append failures still recover from commit metadata.
    if (cap) {
      readLedger(`${statePath}.cap.log`);
      if (!stillHeld()) return refuse('lease-held');
    }
    try { git(['push', target, `${commitSha}:${ref}`]); }
    catch (error) {
      if (/\[rejected\]|non-fast-forward|fetch first|cannot lock ref/.test(String(error.stderr))) return refuse('ff-reject');
      throw error;
    }
    crash('after-push');
    if (!stillHeld()) return refuse('lease-held');
    if (cap && !confirmOpening('push', cap)) return refuse('lease-held');
    if (cap) crash('after-ledger');
    if (!stillHeld()) return refuse('lease-held');
    const member = { cardId: input.cardId, idemKey: input.idemKey, commitSha, source: input.source, admittedAt };
    state = { ...state, headSha: commitSha, members: mergeMembers(state.members, [member]) };
    atomicRecord(statePath, state);
    crash('after-record');
    return { action: 'admit', batchRef: state.batchRef, member, state };
  } finally {
    if (scratch) rmSync(scratch, { recursive: true, force: true });
    if (tokenOf(lockPath) === lease.token) rmSync(lockPath, { force: true });
  }
}
