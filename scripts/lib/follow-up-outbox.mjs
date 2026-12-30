/**
 * @file scripts/lib/follow-up-outbox.mjs
 * @description The follow-up filings still owed: one record per repository, request, commit and card part. A request may
 * merge with small findings open only because each of them lands on a card, so the debt is written down before the
 * accept is published and removed only when the card is durably there. Records hold ids, counts and states — never
 * finding text or failure text: the findings are on the run record the entry names.
 *
 * A CLAIM says who is filing: process id AND process start time (an id is reused). A live claim is never taken over, a
 * dead one is. Every read-modify-write happens under one file lock; nothing here touches the network.
 *
 * Every claim also carries a random token of its own. The filing job is started with it, and a later step of a claim
 * (hand over, adopt, release) changes the record only while that token is still on it. A job started without a token
 * (by the older code) matches only a claim written without one; otherwise it files nothing and the record stays.
 */
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { withFileLock, writeJsonAtomic } from './atomic-json-file.mjs';
import { pidAlive, pidStartTime } from './pid-alive.mjs';

/** Claims of one record before a person is told and it is no longer retried. */
export const OUTBOX_MAX_TRIES = 3;
const KEY_RE = /^[0-9a-f]{64}$/;

/** The record key of one card part. PURE. */
export const outboxKey = ({ repo, pr, head = null, part }) =>
  createHash('sha256').update(JSON.stringify([String(repo), String(pr), head ?? '', String(part)])).digest('hex');

const text = (v) => typeof v === 'string';
const valid = (r) => Boolean(r) && text(r.repo) && text(r.part) && Array.isArray(r.runs)
  && Number.isInteger(r.pr) && (r.head === null || text(r.head))
  && (r.keys === undefined || (Array.isArray(r.keys) && r.keys.length > 0 && r.keys.every(text)))
  && Number.isInteger(r.tries) && (r.claim === null || Number.isInteger(r.claim?.pid));

function createOutbox(backend, { pid = process.pid, startOf = pidStartTime, alive = pidAlive, now = () => new Date().toISOString() } = {}) {
  const identity = (of) => ({ pid: of, start: startOf(of) });
  /** Is the holder of this claim still running? An unreadable start time counts as running. */
  const live = (claim) => {
    if (!claim || !alive(claim.pid)) return false;
    const start = startOf(claim.pid);
    return !claim.start || !start || start === claim.start;
  };
  const withRun = (record, runId) => (runId && !record.runs.includes(runId) ? { ...record, runs: [...record.runs, runId] } : record);
  // `keys` are the part's findings, so another split that carded them all shows the debt is paid.
  const fresh = ({ repo, pr, head = null, part, keys }) => ({ v: 1, repo: String(repo), pr: Number(pr), head, part,
    ...(keys ? { keys } : {}), runs: [], tries: 0, alerted: false, claim: null, kind: null, at: now() });
  // Changes a record that exists; a removed one is never brought back. `fn` answers null to leave it as it is.
  const change = (key, fn) => backend.locked(() => {
    const record = backend.read(key);
    const next = record ? fn(record) : null;
    if (next) backend.write(key, next);
    return Boolean(next);
  });
  const carries = (record, token) => Boolean(record.claim) && record.claim.token === token;
  return {
    live,
    pathFor: (key) => backend.pathFor(key),
    has: (ident) => backend.read(outboxKey(ident)) !== null,
    /** Write the debt down (or add the run to it). Throws when it cannot be written. */
    owe(ident, runId) {
      const key = outboxKey(ident);
      backend.locked(() => backend.write(key, withRun(backend.read(key) ?? fresh(ident), runId)));
      return key;
    },
    /**
     * The one step that decides who files: refused while a live claim stands, and for a `spent` record (a card may
     * exist, so it is not repeated); otherwise ours. Throws when it cannot write.
     */
    claim(ident, runId, { limit = Infinity } = {}) {
      const key = outboxKey(ident);
      const self = { ...identity(pid), token: randomUUID() };
      return backend.locked(() => {
        const record = withRun(backend.read(key) ?? fresh(ident), runId);
        const spent = record.spent === true || record.tries >= limit;
        const ok = !spent && !live(record.claim);
        backend.write(key, ok ? { ...record, claim: self, tries: record.tries + 1 } : record);
        return { ok, spent, key, first: ok && record.tries === 0, token: ok ? self.token : null, alerted: record.alerted };
      });
    },
    /**
     * The filing goes on in another process: the claim is its own from here. Only the holder hands over, and not to a
     * process whose start time cannot be read (it has ended already).
     */
    handOver(key, to, token) {
      const holder = identity(to);
      change(key, (r) => (holder.start && carries(r, token) && r.claim.pid === pid ? { ...r, claim: { ...holder, token } } : null));
    },
    /** The filing job takes the claim it was started for. False: the claim is no longer that one, so it files nothing. */
    adopt(key, token) {
      const self = { ...identity(pid), token };
      return change(key, (r) => (carries(r, token) ? { ...r, claim: self } : null));
    },
    /** A failed try, told by the holder. `spent`: a card may exist, so no further try is made and a person is told. */
    release(key, kind, { token, spent = false } = {}) {
      change(key, (r) => (carries(r, token) && r.claim.pid === pid
        ? { ...r, claim: null, kind, spent: spent || r.spent === true, tries: spent ? Math.max(r.tries, OUTBOX_MAX_TRIES) : r.tries }
        : null));
    },
    alerted(key) { change(key, (r) => ({ ...r, alerted: true })); },
    /** A durable destination has the card. */
    remove(key) { backend.locked(() => backend.remove(key)); },
    /** Out of the listing from here; for an unreadable record, once a person has been told. */
    setAside(key) { backend.locked(() => backend.setAside(key)); },
    /** Every record, oldest first; one that cannot be read is named and left where it is, and the others are still listed. */
    list() {
      return backend.locked(() => {
        const records = [];
        const unreadable = [];
        for (const key of backend.keys()) {
          try { records.push({ ...backend.read(key), key }); } catch { unreadable.push(key); }
        }
        return { records: records.sort((a, b) => String(a.at).localeCompare(String(b.at))), unreadable };
      });
    },
  };
}

/** The durable outbox: one file per record under `dir`. */
export function createFileOutbox(dir, o) {
  const path = (key) => join(dir, `${key}.json`);
  return createOutbox({
    pathFor: path,
    locked: (fn) => { mkdirSync(dir, { recursive: true }); return withFileLock(join(dir, '.lock'), fn); },
    read: (key) => {
      let text;
      try { text = readFileSync(path(key), 'utf8'); } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
      const record = JSON.parse(text);
      if (!valid(record)) throw new Error('follow-up outbox: unreadable record');
      return record;
    },
    write: (key, record) => writeJsonAtomic(path(key), record),
    remove: (key) => rmSync(path(key), { force: true }),
    keys: () => readdirSync(dir).filter((n) => n.endsWith('.json') && KEY_RE.test(n.slice(0, -5))).map((n) => n.slice(0, -5)),
    setAside: (key) => renameSync(path(key), `${path(key)}.unreadable`),
  }, o);
}

/** The outbox and key a filing job was started with, from the record path it was given; null for any other path. */
export function outboxAt(recordPath, o) {
  const name = basename(String(recordPath ?? ''));
  const key = name.slice(0, -'.json'.length);
  if (!name.endsWith('.json') || !KEY_RE.test(key)) return null;
  return { outbox: createFileOutbox(dirname(String(recordPath)), o), key };
}

/** An outbox that lives and dies with the process — beside an in-memory run store. It asks the OS for no start time. */
export function createMemoryOutbox(o) {
  const map = new Map();
  return createOutbox({
    pathFor: () => null,
    locked: (fn) => fn(),
    read: (key) => (map.has(key) ? JSON.parse(map.get(key)) : null),
    write: (key, record) => map.set(key, JSON.stringify(record)),
    remove: (key) => map.delete(key),
    keys: () => [...map.keys()],
    setAside: (key) => map.delete(key),
  }, { startOf: () => 'not asked', ...o });
}

const beside = new WeakMap();
/** The default for a caller that names none: one memory outbox per run store. The CLI passes the durable one. */
export function outboxBeside(store) {
  if (!beside.has(store)) beside.set(store, createMemoryOutbox());
  return beside.get(store);
}
