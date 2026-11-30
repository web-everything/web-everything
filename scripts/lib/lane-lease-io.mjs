/** Filesystem lease mutation and renewal; pure decisions stay in lane-lease.mjs. */
import * as leaseFs from 'node:fs';
import { randomBytes } from 'node:crypto';
import { dirname, basename, join } from 'node:path';
import { hostname } from 'node:os';
import { isLeaseStale, leaseRenewalDecision, renewedLease } from './lane-lease.mjs';

const isPlainRecord = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);

// All lane-pool marker mutations share this mutex. Keep it outside the clone so a reclone cannot
// remove a held mutex. Unlike a TTL lock, a stalled holder never loses exclusion mid-rename.
// Reap only a recorded, provably dead local PID. Unknown/foreign owners require inspection;
// an age or TTL never permits taking a mutex away from a stalled but still-running writer.
const localPidDead = pid => {
  try { process.kill(pid, 0); return false; }
  catch (error) { return error.code === 'ESRCH'; }
};
function deadMutationOwner(owner, host, isDead) {
  return isPlainRecord(owner) && owner.host === host && typeof owner.token === 'string' && owner.token.length > 0
    && Number.isSafeInteger(owner.pid) && owner.pid > 0 && isDead(owner.pid);
}
function readMutationOwner(lock, fs) {
  const file = join(lock, 'owner.json');
  const stat = fs.statSync(file);
  if (!stat.isFile() || stat.size > 4096) throw new Error('mutation lock owner is not a small regular file; inspect manually');
  const text = fs.readFileSync(file, 'utf8');
  if (Buffer.byteLength(text) > 4096) throw new Error('mutation lock owner exceeds 4 KiB; inspect manually');
  return JSON.parse(text);
}
function reapDeadMutationLock(lock, fs, host, isDead) {
  let owner;
  try { owner = readMutationOwner(lock, fs); }
  catch { return false; }
  if (!deadMutationOwner(owner, host, isDead)) return false;
  try { if (fs.readdirSync(lock).some(name => name !== 'owner.json')) return false; }
  catch { return false; }
  // Serialize reapers INSIDE the old directory. After obtaining this claim, re-read the
  // owner: a previous reaper could have moved the old directory and a new writer won.
  const claim = join(lock, '.reaping');
  try { fs.mkdirSync(claim); } catch { return false; }
  let moved;
  try {
    const current = readMutationOwner(lock, fs);
    if (current.token !== owner.token || !deadMutationOwner(current, host, isDead)) return false;
    if (fs.readdirSync(lock).some(name => name !== 'owner.json' && name !== '.reaping')) return false;
    const destination = `${lock}.dead-${process.pid}-${randomBytes(8).toString('hex')}`;
    fs.renameSync(lock, destination);
    moved = destination;
    return true;
  } catch {
    return false;
  } finally {
    // Never remove the public lock path after the rename: a new writer may own it now.
    fs.rmdirSync(moved ? join(moved, '.reaping') : claim);
    if (moved) {
      fs.unlinkSync(join(moved, 'owner.json'));
      fs.rmdirSync(moved);
    }
  }
}
export function lockLaneLeaseMutation(file, fs = leaseFs, { host = hostname(), isDead = localPidDead } = {}) {
  const lane = dirname(dirname(file));
  const lock = join(dirname(lane), `.${basename(lane)}.lease-mutation-lock`);
  try { fs.mkdirSync(lock, { mode: 0o700 }); }
  catch (error) {
    if (error.code !== 'EEXIST') throw error;
    if (reapDeadMutationLock(lock, fs, host, isDead)) {
      // One bounded retry; a competing writer may already have taken the recovered lane.
      return lockLaneLeaseMutation(file, fs, { host, isDead: () => false });
    }
    let owner = 'unknown owner';
    try {
      const record = readMutationOwner(lock, fs);
      owner = `pid=${record.pid} host=${record.host}`.replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, ' ').slice(0, 200);
    } catch { /* ownerless locks are never guessed dead */ }
    throw Object.assign(new Error(`lease mutation lock held (${owner}); inspect the lane and remove the lock only after all mutators have stopped; retry (lock: ${lock})`), {
      code: 'ELEASEMUTATIONLOCKED',
    });
  }
  try {
    fs.writeFileSync(join(lock, 'owner.json'), JSON.stringify({ pid: process.pid, host, token: randomBytes(16).toString('hex') }), { flag: 'wx', mode: 0o600 });
  } catch (error) {
    try { fs.unlinkSync(join(lock, 'owner.json')); } catch (cleanup) { if (cleanup.code !== 'ENOENT') throw cleanup; }
    fs.rmdirSync(lock);
    throw error;
  }
  return lock;
}
const releaseWaitBuffer = new Int32Array(new SharedArrayBuffer(4));
const waitForReaper = () => Atomics.wait(releaseWaitBuffer, 0, 0, 10);
export function releaseLaneLeaseMutation(lock, fs = leaseFs, { wait = waitForReaper } = {}) {
  // Bound delayed-reaper retries to 200 ms. Cleanup failures must never look like
  // pre-action contention: a caller might otherwise apply the action on another lane.
  try {
    for (let attempt = 0; ; attempt++) {
      try { releaseMutationGeneration(lock, fs); return; }
      catch (error) {
        if (error.code !== 'ELEASEMUTATIONLOCKED' || attempt >= 20) throw error;
        wait();
      }
    }
  } catch (cause) {
    throw Object.assign(new Error(`lease mutation lock release failed; action may already be applied; inspect ${lock} after all mutators have stopped: ${cause.message}`, { cause }), {
      code: 'ELEASEMUTATIONRELEASE',
    });
  }
}
function releaseMutationGeneration(lock, fs) {
  // Use the reaper's claim too: a delayed reaper may have read the previous generation's
  // owner before this lock was created. Never strip our owner record while it is checking.
  const claim = join(lock, '.reaping');
  try { fs.mkdirSync(claim); }
  catch (error) {
    if (error.code !== 'EEXIST') throw error;
    throw Object.assign(new Error('lease mutation lock held by an owner check; retry release'), { code: 'ELEASEMUTATIONLOCKED' });
  }
  const retired = `${lock}.released-${process.pid}-${randomBytes(8).toString('hex')}`;
  try { fs.renameSync(lock, retired); }
  catch (error) { fs.rmdirSync(claim); throw error; }
  // The public path can now belong to another writer. Clean only our private generation.
  fs.unlinkSync(join(retired, 'owner.json'));
  fs.rmdirSync(join(retired, '.reaping'));
  fs.rmdirSync(retired);
}
export function withLaneLeaseMutation(file, action, { fs = leaseFs, wait = waitForReaper } = {}) {
  const lock = lockLaneLeaseMutation(file, fs);
  try { return action(); }
  finally { releaseLaneLeaseMutation(lock, fs, { wait }); }
}
/** Bounded heartbeat contention retries; an action or release failure is never retried. */
export function withLaneLeaseMutationRetry(file, action, {
  attempts = 20, spacingMs = 100, sleep = ms => Atomics.wait(releaseWaitBuffer, 0, 0, ms), fs = leaseFs,
} = {}) {
  if (!Number.isInteger(attempts) || attempts < 1 || attempts > 100
    || !Number.isInteger(spacingMs) || spacingMs < 0 || spacingMs > 1000) {
    throw new TypeError('lease mutation retry requires attempts 1..100 and spacingMs 0..1000, both integers');
  }
  for (let attempt = 0; attempt < attempts; attempt++) {
    let lock;
    try { lock = lockLaneLeaseMutation(file, fs); }
    catch (error) {
      if (error.code !== 'ELEASEMUTATIONLOCKED') throw error;
      if (attempt + 1 < attempts) sleep(spacingMs);
      continue;
    }
    try { return { locked: true, value: action() }; }
    finally { releaseLaneLeaseMutation(lock, fs); }
  }
  return { locked: false };
}
/** Stage and fsync the renewal, then compare the live marker with the judged snapshot before rename.
 * A replacement/release refuses the swap; after it, confirm the staged inode and live lease contents.
 * Hold the shared mutation mutex from the final comparison through confirmation and descriptor close.
 */
export function renewLeaseMarker(file, options, {
  fs = leaseFs, now = Date.now, pause = () => {},
} = {}) {
  let fd, temporary, lock, result;
  const unconfirmed = reason => ({ ok: false, reason: `renew not confirmed: ${reason}; inspect the current marker before retrying` });
  try {
    const candidate = `${file}.renew-${process.pid}-${randomBytes(8).toString('hex')}`;
    fd = fs.openSync(candidate, 'wx', 0o600);
    temporary = candidate; // Only clean up a temporary file this call successfully created.
    const opened = fs.statSync(file); // Missing/unreadable is refusal; never create the marker.
    if (!opened.isFile()) throw new Error('lease marker is not a regular file');
    // Lease markers are small. Bound parsing/padding cost; an oversized marker needs operator inspection.
    if (opened.size > 64 * 1024) throw new Error('lease marker exceeds 64 KiB; inspect it manually');
    const original = fs.readFileSync(file, 'utf8');
    if (Buffer.byteLength(original) > 64 * 1024) throw new Error('lease marker exceeds 64 KiB; inspect it manually');
    const lease = JSON.parse(original);
    const nowMs = now();
    const decision = leaseRenewalDecision(lease, { ...options, nowMs });
    if (!decision.ok) result = decision;
    else {
      const renewed = renewedLease(lease, new Date(nowMs).toISOString());
      if (options.ttlMinutes !== undefined) renewed.ttlMinutes = decision.ttlMinutes;
      const json = `${JSON.stringify(renewed, null, 2)}\n`;
      const data = Buffer.from(json + ' '.repeat(Math.max(0, Buffer.byteLength(original) - Buffer.byteLength(json))));
      pause('judged');
      // A short or interrupted write affects only the temporary file, leaving the old lease intact.
      const written = fs.writeSync(fd, data, 0, data.length, 0);
      if (written !== data.length) throw new Error(`short marker write (${written}/${data.length} bytes)`);
      fs.fsyncSync(fd);
      const staged = fs.fstatSync(fd);
      const sameInode = (stat, expected = staged) => stat.dev === expected.dev && stat.ino === expected.ino && stat.isFile();
      lock = lockLaneLeaseMutation(file, fs);
      // Adopt may change fields without replacing the inode. Compare every byte immediately before the swap.
      const current = fs.statSync(file);
      if (!sameInode(current, opened) || current.size !== Buffer.byteLength(original) || fs.readFileSync(file, 'utf8') !== original) {
        throw new Error('lease changed during renew; retry');
      }
      fs.renameSync(temporary, file);
      temporary = undefined;
      pause('written');
      if (!sameInode(fs.statSync(file))) throw new Error('lease marker was replaced');
      const reread = JSON.parse(fs.readFileSync(file, 'utf8'));
      const confirmedAt = now();
      if (!Number.isFinite(confirmedAt) || !Number.isFinite(new Date(confirmedAt).getTime())) {
        throw new Error('confirmation clock is unreadable or invalid');
      }
      if (!reread || typeof reread !== 'object' || Array.isArray(reread)
        || reread.holder !== renewed.holder || reread.session !== renewed.session
        || reread.renewedAt !== renewed.renewedAt || reread.ttlMinutes !== renewed.ttlMinutes
        || isLeaseStale(reread, confirmedAt) || !sameInode(fs.statSync(file))) {
        throw new Error('lease marker no longer confirms this renewal');
      }
      result = { ok: true, lease: renewed, ...decision };
    }
  } catch (error) {
    result = unconfirmed(error.message);
  } finally {
    if (fd !== undefined) {
      try { fs.closeSync(fd); }
      catch (error) { result = unconfirmed(`marker close failed: ${error.message}`); }
    }
    if (temporary !== undefined) {
      try { fs.unlinkSync(temporary); }
      catch (error) { result = unconfirmed(`temporary marker cleanup failed: ${error.message}`); }
    }
    if (lock !== undefined) {
      try { releaseLaneLeaseMutation(lock, fs); }
      catch (error) { result = unconfirmed(`lease mutation lock release failed: ${error.message}; inspect the lock after all mutators have stopped`); }
    }
  }
  return result;
}
