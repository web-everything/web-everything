/** Canonical audit-waiver store: append operator rulings; prune explicitly. Invalid or unreadable evidence grants no waiver. */
import nodeFs from 'node:fs';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { basename, dirname, join, resolve } from 'node:path';
import { withLedgerAppendLock } from '../lib/ledger-append-lock.mjs';

export const findingsHash = findings => createHash('sha256').update(JSON.stringify(findings)).digest('hex');

/** Conservative ownership key. Different origin spellings retain entries rather than risk deleting them.
 * Resolve local relative origins against their checkout; never persist credentials from remote URLs.
 */
export function waiverRepository(repo, { exec = spawnSync } = {}) {
  try {
    const result = exec('git', ['-C', repo, 'remote', 'get-url', 'origin'],
      { encoding: 'utf8', timeout: 30000, maxBuffer: 64 * 1024 });
    const origin = String(result.stdout ?? '').trim();
    if (result.error || result.status !== 0 || !origin || /[\s\x00-\x1f]/.test(origin)) return null;
    const remote = /^[a-z][a-z0-9+.-]*:\/\//i.test(origin) || /^[^/]+:/.test(origin);
    return createHash('sha256').update(remote ? origin : resolve(repo, origin)).digest('hex');
  } catch { return null; }
}

export function storePath(env = process.env) {
  if (typeof env.HOME !== 'string' || !env.HOME.trim()) throw new Error('ruled-weakened store requires HOME');
  return join(env.HOME, 'workspace/.operations/coordination/ruled-weakened.jsonl');
}
const nonblank = (v) => typeof v === 'string' && v.trim().length > 0;
const bareRef = ref => String(ref ?? '').replace(/\s*\(.*\)\s*$/, '').trim().replace(/^refs\/heads\//, '');
const revocationKey = e => JSON.stringify([bareRef(e.ref), String(e.sha ?? '').toLowerCase()]);
const isoTime = at => typeof at === 'string'
  && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(at) ? Date.parse(at) : NaN;

/** JSON.parse validates syntax; this iterative token pass rejects decoded duplicate keys at any depth. */
function parseUnique(text) {
  const parsed = JSON.parse(text), stack = [];
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === '{') stack.push(new Set());
    else if (char === '[') stack.push(null);
    else if (char === '}' || char === ']') stack.pop();
    else if (char === '"') {
      const start = i++;
      for (; i < text.length && text[i] !== '"'; i++) if (text[i] === '\\') i++;
      let next = i + 1;
      while (next < text.length && /[ \t\r\n]/.test(text[next])) next++;
      if (text[next] !== ':') continue;
      const key = JSON.parse(text.slice(start, i + 1)), keys = stack.at(-1);
      if (keys.has(key)) throw new Error('duplicate JSON key');
      keys.add(key);
    }
  }
  return parsed;
}

/** Git ref-format rules with bare branch names allowed; never ask Git or the host for attribution. */
export function strictRef(value) {
  if (typeof value !== 'string' || /[\x00-\x1f\x7f]/.test(value)) return null;
  const ref = bareRef(value);
  if (ref.startsWith('refs/')) return null;
  if (!ref || /[^\x21-\x7e]|[~^:?*\[\\]/.test(ref) || ref === '@'
    || ref.includes('..') || ref.includes('@{') || ref.includes('//')
    || ref.startsWith('/') || /[/.]$/.test(ref)
    || ref.split('/').some(part => part.startsWith('.') || part.endsWith('.lock'))) return null;
  return ref;
}

const withdrawalClaim = request => Object.hasOwn(request, 'withdrawn') || request.ruling === 'WITHDRAWN';
export const waiverRequestPath = env => join(dirname(storePath(env)), '../handoff/waiver-requests.jsonl');
const plainObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const fullSha = value => typeof value === 'string' && value.length === 40 && /^[a-f0-9]{40}$/i.test(value);

/** Pure, bounded framing/classification. First matching row wins; blank physical lines are skipped.
 * Supported damage: truncation, interleaving, raw newline splitting. Deliberate marker/ref edits
 * are out of model (xa8zmkj); authenticated log integrity remains deferred.
 */
export function scanWaiverRequests(body) {
  if (typeof body !== 'string') throw Error('waiver request log is not text; restore readability and retry');
  if (Buffer.byteLength(body) > 16 * 1024 * 1024) throw Error('Input exceeds 16 MiB; archive old records and retry');
  const lines = body.split('\n'), records = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) continue;
    let count = 1, parsed, rejoined = false;
    try { parsed = parseUnique(line); } catch {
      // Retain the existing recovery bound: at most three following physical lines.
      for (let k = 1; k <= 3 && i + k < lines.length; k++) {
        try {
          parsed = parseUnique(lines.slice(i, i + k + 1).map(l => l.replace(/\r$/, '')).join('\\n'));
          count = k + 1; rejoined = true; break;
        } catch { /* exhausted reconstruction is class D, never raw-text attribution */ }
      }
    }
    const object = plainObject(parsed), ref = object ? strictRef(parsed.ref) : null;
    const record = { line: i + 1, endLine: i + count, ref, parsed, class: 'D' };
    // (a) Unparseable/duplicate-key or non-object evidence stays D.
    if (!object) {
      record.class = 'D';
    } else if (rejoined) {
      // (b) Damage is attribution only. Never swallow an independently valid JSON value.
      const swallowed = lines.slice(i, i + count).some(physical => {
        try { JSON.parse(physical); return true; } catch { return false; }
      });
      record.class = !swallowed && ref !== null ? 'C' : 'D';
    } else if (withdrawalClaim(parsed)) {
      // (c) Exact marker only; a damaged claim never revokes by timestamp.
      record.class = ref !== null && fullSha(parsed.sha)
        && (parsed.withdrawn === true || (parsed.ruling === 'WITHDRAWN' && !Object.hasOwn(parsed, 'withdrawn')))
        ? 'A' : ref !== null ? 'C' : 'D';
    } else if (ref !== null) {
      // (d) Intact requests grant/revoke nothing, even for the planned ref; extra keys are free.
      record.class = fullSha(parsed.sha)
        && (!Object.hasOwn(parsed, 'ruling') || parsed.ruling === null || typeof parsed.ruling === 'string') ? 'B' : 'C';
    } else {
      // (e) Legacy non-empty free-form refs cannot equal any strict planned/waiver ref.
      record.class = typeof parsed.ref === 'string' && bareRef(parsed.ref).length > 0 ? 'B' : 'D';
    }
    if (record.class === 'C' || record.class === 'D') {
      record.kind = rejoined ? 'split-record' : parsed === undefined ? 'syntax' : 'invalid-record';
    }
    records.push(record);
    i += count - 1;
  }
  return records;
}

export function waiverDamageMessage(record) {
  const span = record.line === record.endLine ? `line ${record.line}` : `lines ${record.line}-${record.endLine}`;
  return `WARNING: waiver request log ${span}: class ${record.class}; restore valid evidence and retry.`;
}

/** Admission-time revocations for every waiver layer. Unreadable evidence revokes all waivers. */
export function withdrawnRevocations({ env = process.env, fs = nodeFs, warn = console.warn, scopeRef, warnOther = console.warn,
  onMalformed = () => {} } = {}) {
  const path = waiverRequestPath(env);
  let records;
  try { records = scanWaiverRequests(fs.readFileSync(path, 'utf8')); }
  catch (e) {
    // Never echo exception messages: they may contain log contents or host paths.
    const cause = ['ENOENT', 'EACCES', 'EPERM', 'EISDIR', 'EIO', 'ETIMEDOUT'].includes(e?.code) ? e.code
      : e?.message === 'Input exceeds 16 MiB; archive old records and retry' ? 'Input exceeds 16 MiB' : 'unreadable';
    warn(`WARNING: waiver request log handoff/waiver-requests.jsonl unreadable (${cause}); no waivers loaded. Restore log readability (archive oversized logs) and retry.`);
    return () => true;
  }
  const withdrawn = new Map(), blockedRefs = new Set();
  let blockAll = false;
  for (const record of records) {
    const request = record.parsed;
    if (record.class === 'A') {
      // Preserve origin/main: maximum per key; missing/invalid at is indefinite and outranks dates.
      const key = revocationKey(request), time = isoTime(request.at);
      withdrawn.set(key, Math.max(withdrawn.get(key) ?? -Infinity, Number.isFinite(time) ? time : Infinity));
    } else if (record.class !== 'B') {
      if (record.class === 'D') blockAll = true;
      else blockedRefs.add(record.ref);
      const other = record.class === 'C' && strictRef(scopeRef) !== null && record.ref !== strictRef(scopeRef);
      onMalformed({ source: 'waiver-requests', line: record.line, endLine: record.endLine, kind: record.kind,
        ref: record.class === 'D' ? null : record.ref, blocking: !other });
      (other ? warnOther : warn)(waiverDamageMessage(record));
    }
  }
  // No later record of any class clears an A revocation or C/D block.
  return entry => {
    const ref = strictRef(entry?.ref);
    if (ref === null || blockAll || blockedRefs.has(ref)) return true;
    const time = withdrawn.get(revocationKey(entry)) ?? -Infinity;
    return time !== -Infinity && !(isoTime(entry.at) > time);
  };
}
const entryFields = new Set(['ref', 'sha', 'ruling', 'findings', 'actor', 'at', 'quote', 'fingerprint', 'repository']);
export function validateEntry(e) {
  return !!e && typeof e === 'object' && !Array.isArray(e)
    && Object.keys(e).every(key => entryFields.has(key))
    && (!Object.hasOwn(e, 'repository') || (typeof e.repository === 'string' && /^[a-f0-9]{64}$/.test(e.repository)))
    && (!Object.hasOwn(e, 'fingerprint') || (typeof e.fingerprint === 'string' && /^[a-f0-9]{64}$/i.test(e.fingerprint)))
    && nonblank(e.ref) && typeof e.sha === 'string' && /^[a-f0-9]{40}$/i.test(e.sha)
    && typeof e.ruling === 'string' && /^R\d+[a-z]?(?:\+R\d+[a-z]?)*$/.test(e.ruling)
    && Array.isArray(e.findings) && e.findings.length > 0 && e.findings.every(nonblank)
    && nonblank(e.actor) && nonblank(e.quote) && typeof e.at === 'string'
    && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(e.at)
    && Number.isFinite(Date.parse(e.at));
}

export function readStore({ path = storePath(), fs = nodeFs, warn = console.warn } = {}) {
  let body;
  try { body = fs.readFileSync(path, 'utf8'); }
  catch (e) { return { entries: [], error: e.code === 'ENOENT' ? null : String(e.message ?? e) }; }
  const entries = [];
  String(body).split(/\r?\n/).forEach((line, i, lines) => {
    if (!line && i === lines.length - 1) return;
    try {
      const entry = JSON.parse(line);
      if (!validateEntry(entry)) throw new Error('invalid entry');
      const { ref, sha, ruling, findings, actor, at, quote } = entry;
      entries.push({ ref, sha, ruling, findings, actor, at, quote,
        ...(Object.hasOwn(entry, 'repository') ? { repository: entry.repository } : {}),
        ...(Object.hasOwn(entry, 'fingerprint') ? { fingerprint: entry.fingerprint } : {}) });
    } catch { warn(`WARNING: ruled-weakened store line ${i + 1}: malformed JSON or invalid entry; ignored`); }
  });
  return { entries, error: null };
}

/** Share one lock across append and the entire prune transaction, independent of checkout/TMPDIR.
 * The parent realpath stays stable when the store inode is replaced. Busy/unreadable locks refuse writes.
 */
export function withRuledWeakenedLock(path, fn, options = {}) {
  const parent = dirname(resolve(path));
  nodeFs.mkdirSync(parent, { recursive: true });
  const dir = nodeFs.realpathSync(parent);
  return withLedgerAppendLock(join(dir, basename(path)), fn, { ...options, dir });
}

export function appendEntry(entry, { path = storePath(), fs = nodeFs, now = () => new Date(), lockOptions, dedupe = false } = {}) {
  const value = { ...entry, at: new Date(typeof now === 'function' ? now() : now).toISOString() };
  if (!validateEntry(value)) throw new Error('invalid ruled-weakened entry: requires ref, full sha, ruling (R12 or R12+R13), findings, actor, quote and ISO at');
  return withRuledWeakenedLock(path, () => {
    if (dedupe) {
      const store = readStore({ path, fs, warn: message => { throw Error(message); } });
      if (store.error) throw Error(`Cannot deduplicate unreadable store: ${store.error}; restore readability and retry`);
      const sameTuple = e => e.ref === value.ref && e.sha.toLowerCase() === value.sha.toLowerCase() && e.ruling === value.ruling;
      let index = store.entries.findIndex(e => e.repository === value.repository && sameTuple(e));
      // The initial recorder snapshot may predate a legacy row; apply the same fallback while locked.
      if (index < 0) index = store.entries.findIndex(e => !e.repository && sameTuple(e));
      if (index >= 0) {
        const prior = store.entries[index];
        if (prior.fingerprint || !value.fingerprint || JSON.stringify(prior.findings) !== JSON.stringify(value.findings)) return null;
        // Enrich only missing carry proof; preserve approval time, findings and ownership under the same lock.
        const upgraded = { ...prior, fingerprint: value.fingerprint };
        store.entries[index] = upgraded;
        rewriteStore({ entries: store.entries, path, fs });
        return upgraded;
      }
    }
    fs.mkdirSync(dirname(path), { recursive: true });
    let separator = '';
    try {
      const existing = fs.readFileSync(path, 'utf8');
      if (existing.length && !existing.endsWith('\n')) separator = '\n';
    } catch (e) { if (e.code !== 'ENOENT') throw e; }
    // Include any missing separator in the same append write, preserving every existing byte.
    fs.appendFileSync(path, `${separator}${JSON.stringify(value)}\n`, { encoding: 'utf8', flag: 'a' });
    return value;
  }, lockOptions);
}

/** PURE: unknown lookup/carry evidence retains the original entry for operator inspection. */
export function pruneEntries(entries, { repository, headOf, isMerged, carries }) {
  const kept = [], dropped = [];
  for (const entry of entries) {
    // A branch name (even a colliding live one) does not establish repository ownership.
    if (!repository || entry.repository !== repository) { kept.push(entry); continue; }
    let drop = false;
    try {
      const head = headOf(entry.ref);
      if (head === null) drop = true;
      else if (typeof head !== 'string' || !/^[a-f0-9]{40}$/i.test(head)) throw Error('unknown ref head');
      else {
        const merged = isMerged(entry.ref);
        if (typeof merged !== 'boolean') throw Error('unknown merge status');
        drop = merged || (entry.sha.toLowerCase() !== head.toLowerCase() && carries(entry, head) === false);
      }
    } catch { /* Lookup errors are never proof that a waiver is obsolete. */ }
    (drop ? dropped : kept).push(entry);
  }
  return { kept, dropped };
}

/** IO: validate before replacing; a failed write/rename leaves the original store intact. */
export function rewriteStore({ entries, path = storePath(), fs = nodeFs }) {
  if (!Array.isArray(entries) || !entries.every(validateEntry)) throw Error('invalid ruled-weakened entries');
  fs.mkdirSync(dirname(path), { recursive: true });
  const tmp = fs.mkdtempSync(`${path}.rewrite-`);
  try {
    const file = join(tmp, 'store.jsonl');
    fs.writeFileSync(file, entries.map(e => `${JSON.stringify(e)}\n`).join(''), { encoding: 'utf8', flag: 'wx', mode: 0o600 });
    fs.renameSync(file, path);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}
