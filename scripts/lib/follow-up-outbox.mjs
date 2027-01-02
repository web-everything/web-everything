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
import { lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmdirSync, rmSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { withFileLock, writeJsonAtomic } from './atomic-json-file.mjs';
import { pidAlive, pidStartTime } from './pid-alive.mjs';

/** Claims of one record before a person is told and it is no longer retried. */
export const OUTBOX_MAX_TRIES = 3;
/**
 * Receipts older than this, of a run no record names, are removed. Far longer than what reads them: a queued one
 * answers for six hours, and one with a card only spares a retry of the same commit the look for that card.
 */
export const RECEIPT_MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000;
/** Receipt folders looked at per start; the next start goes on from there. */
export const RECEIPT_FOLDERS_PER_START = 50;
const RECEIPT_FILE_RE = /^[0-9a-f]{64}\.json$/;
const KEY_RE = /^[0-9a-f]{64}$/;

const digest = (value) => createHash('sha256').update(String(value)).digest('hex');

/** The record key of one card part. PURE. */
export const outboxKey = ({ repo, pr, head = null, part }) =>
  createHash('sha256').update(JSON.stringify([String(repo), String(pr), head ?? '', String(part)])).digest('hex');

const text = (v) => typeof v === 'string';
const absentOr = (v, is) => v === undefined || v === null || is(v);
/** Is this in the form of a receipt? */
const receiptShaped = (r) => Boolean(r) && typeof r === 'object' && !Array.isArray(r) && text(r.at)
  && absentOr(r.fingerprint, text) && absentOr(r.head, text) && absentOr(r.path, text)
  && absentOr(r.queued, (v) => typeof v === 'boolean') && absentOr(r.identities, (v) => Array.isArray(v) && v.every(text));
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
  /** Does a live claim hold one of these findings of the same request and commit under another name? */
  const heldElsewhere = (key, { repo, pr, head, keys }) => Boolean(keys) && backend.keys().some((other) => {
    if (other === key) return false;
    let r;
    try { r = backend.read(other); } catch { return false; }
    return Boolean(r) && r.repo === repo && r.pr === pr && r.head === head && live(r.claim) && Boolean(r.keys?.some((k) => keys.includes(k)));
  });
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
     * The one step that decides who files: refused while a live claim stands on this record or on one of its findings,
     * and for a `spent` record (a card may exist, so it is not repeated); otherwise ours. Throws when it cannot write.
     * `overlapping`: the claim only writes down a job that is already at work, so the other records do not refuse it.
     */
    claim(ident, runId, { limit = Infinity, overlapping = false } = {}) {
      const key = outboxKey(ident);
      // The time of this try; the record's own `at` is the time of the debt.
      const self = { ...identity(pid), token: randomUUID(), at: now() };
      return backend.locked(() => {
        const record = withRun(backend.read(key) ?? fresh(ident), runId);
        const spent = record.spent === true || record.tries >= limit;
        const ok = !spent && !live(record.claim) && (overlapping || !heldElsewhere(key, record));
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
      change(key, (r) => (holder.start && carries(r, token) && r.claim.pid === pid
        ? { ...r, claim: { ...holder, token, at: r.claim.at } }
        : null));
    },
    /** The filing job takes the claim it was started for. False: the claim is no longer that one, so it files nothing. */
    adopt(key, token) {
      const self = { ...identity(pid), token };
      return change(key, (r) => (carries(r, token) ? { ...r, claim: { ...self, at: r.claim.at } } : null));
    },
    /** A failed try, told by the holder. `spent`: a card may exist, so no further try is made and a person is told. */
    release(key, kind, { token, spent = false } = {}) {
      change(key, (r) => (carries(r, token) && r.claim.pid === pid
        ? { ...r, claim: null, kind, spent: spent || r.spent === true, tries: spent ? Math.max(r.tries, OUTBOX_MAX_TRIES) : r.tries }
        : null));
    },
    /** A person was told: of spent tries (`alerted`), or of a filing that runs too long (`liveAlerted`). */
    alerted(key, what = 'alerted') { change(key, (r) => ({ ...r, [what]: true })); },
    /** Where a bounded walk over the outbox stopped; null when unknown. */
    cursor: (name) => backend.cursor(name),
    moveCursor(name, value) { backend.moveCursor(name, value); },
    /** Remove old receipts that no record can ask for. `runIds`: the runs the records name. */
    pruneReceipts(runIds) { backend.prune(new Set(runIds.map(digest)), Date.parse(now()) - RECEIPT_MAX_AGE_MS); },
    /**
     * The receipts of a filing, kept beside the records and not on the run: one entry each, written once, so no writer
     * of a receipt or of a run can overwrite another's.
     */
    keep(runId, receipt) {
      backend.keep(digest(runId), digest(JSON.stringify(receipt)), receipt);
    },
    /** The receipts kept for a run, oldest first. */
    kept: (runId) => backend.kept(digest(runId)).filter(receiptShaped).sort((a, b) => a.at.localeCompare(b.at)),
    /** A durable destination has the card. */
    remove(key) { backend.locked(() => backend.remove(key)); },
    /** For a caller that only looked at the record: removed unless a live claim holds it now. */
    removeIdle(key) {
      backend.locked(() => { if (!live(backend.read(key)?.claim)) backend.remove(key); });
    },
    /**
     * The debt of one record goes on under other names, in one step: with its runs, its tries and its marks, so what was
     * given up or unclear stays so. The old record goes unless it is one of the names. False, and nothing written: it is
     * gone, or a live claim holds it now.
     */
    move(key, idents) {
      return backend.locked(() => {
        const from = backend.read(key);
        if (!from || live(from.claim)) return false;
        const names = idents.map(outboxKey);
        idents.forEach((ident, i) => {
          if (names[i] === key) return;
          const to = from.runs.reduce(withRun, backend.read(names[i]) ?? fresh(ident));
          const marks = Object.fromEntries(['spent', 'alerted', 'liveAlerted'].filter((m) => from[m] || to[m]).map((m) => [m, true]));
          backend.write(names[i], { ...to, ...marks, tries: Math.max(from.tries, to.tries), kind: to.kind ?? from.kind });
        });
        if (!names.includes(key)) backend.remove(key);
        return true;
      });
    },
    /**
     * The filing job ends with its card: the runs get the card's own receipt, under the claim the job held, and the
     * record goes. `mentioned`: no card was needed, every finding is recorded already, and the receipt says so.
     * With neither there is nothing to show, and only the record goes. Only the process that holds the claim does this.
     */
    carded(key, { num = null, path = null, mentioned = false, token } = {}) {
      backend.locked(() => {
        const record = backend.read(key);
        if (!record || !carries(record, token) || record.claim.pid !== pid) return;
        for (const runId of path || mentioned ? record.runs : []) {
          const receipt = { head: record.head, fingerprint: record.part, num, path, queued: false, handle: null, at: now(),
            ...(record.keys ? { identities: record.keys } : {}), ...(path ? {} : { mentioned: true }), owed: true,
            claim: record.claim.token ?? null };
          backend.keep(digest(runId), digest(JSON.stringify(receipt)), receipt);
        }
        backend.remove(key);
      });
    },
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
  // Not `.json`: a cursor is no record.
  const cursorPath = (name) => join(dir, `${name}.cursor`);
  const cursor = (name) => { try { return JSON.parse(readFileSync(cursorPath(name), 'utf8')); } catch { return null; } };
  const moveCursor = (name, value) => { mkdirSync(dir, { recursive: true }); writeJsonAtomic(cursorPath(name), value); };
  const namesIn = (folder) => {
    try { return readdirSync(folder); } catch (e) { if (e.code === 'ENOENT') return []; throw e; }
  };
  // Only what `keep` wrote, by its exact name form; anything else stays, and so does the folder that holds it.
  const prune = (named, before) => {
    const root = join(dir, 'receipts');
    const groups = namesIn(root).filter((n) => KEY_RE.test(n)).sort();
    if (!groups.length) return;
    const from = cursor('receipts');
    const later = groups.filter((n) => !(n <= from));
    const turn = [...later, ...groups.slice(0, groups.length - later.length)].slice(0, RECEIPT_FOLDERS_PER_START);
    moveCursor('receipts', turn.at(-1));
    for (const group of turn.filter((n) => !named.has(n))) {
      const folder = join(root, group);
      try {
        if (!lstatSync(folder).isDirectory()) continue;
        for (const name of readdirSync(folder).filter((n) => RECEIPT_FILE_RE.test(n))) {
          const file = join(folder, name);
          const at = lstatSync(file);
          if (at.isFile() && at.mtimeMs < before) rmSync(file, { force: true });
        }
        if (!readdirSync(folder).length) rmdirSync(folder);
      } catch { /* another start got there first; what is left is looked at again */ }
    }
  };
  return createOutbox({
    cursor,
    moveCursor,
    prune,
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
    // Atomic writes of names that are never rewritten with other content: no lock is needed.
    keep: (group, name, value) => {
      mkdirSync(join(dir, 'receipts', group), { recursive: true });
      writeJsonAtomic(join(dir, 'receipts', group, `${name}.json`), value);
    },
    kept: (group) => {
      let names;
      try { names = readdirSync(join(dir, 'receipts', group)); } catch (e) { if (e.code === 'ENOENT') return []; throw e; }
      // Only a file with the name form and the content `keep` wrote. Any other is left where it is and answers nothing.
      return names.filter((n) => RECEIPT_FILE_RE.test(n)).flatMap((n) => {
        try {
          const value = JSON.parse(readFileSync(join(dir, 'receipts', group, n), 'utf8'));
          return n === `${digest(JSON.stringify(value))}.json` ? [value] : [];
        } catch { return []; }
      });
    },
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
  const groups = new Map();
  const cursors = new Map();
  return createOutbox({
    cursor: (name) => cursors.get(name) ?? null,
    moveCursor: (name, value) => cursors.set(name, value),
    // Dies with the process, so nothing grows old.
    prune: () => {},
    keep: (group, name, value) => groups.set(group, (groups.get(group) ?? new Map()).set(name, JSON.stringify(value))),
    kept: (group) => [...(groups.get(group)?.values() ?? [])].map((v) => JSON.parse(v)),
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
