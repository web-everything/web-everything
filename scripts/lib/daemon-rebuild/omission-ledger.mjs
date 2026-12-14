/** Versioned omission sets. Unknown reads require caller refusal/repair, never an empty-ledger fallback. */
import * as nodeFs from 'node:fs';
import { randomBytes } from 'node:crypto';

const MAX_BYTES = 1048576;
const brands = new WeakSet(), stores = new WeakMap();
const unknown = reason => ({ status: 'unknown', reason });
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const keys = (value, names) => object(value) && Object.keys(value).length === names.length
  && names.every(name => Object.hasOwn(value, name));
const validRef = ref => typeof ref === 'string' && ref.length > 0 && ref.length <= 255
  && /^[A-Za-z0-9_][A-Za-z0-9._/-]*$(?![\s\S])/.test(ref)
  && !ref.includes('..') && !ref.includes('//') && !/[/.]$/.test(ref)
  && !ref.endsWith('.lock') && !ref.split('/').some(segment => segment.startsWith('.'));
const validSha = sha => typeof sha === 'string' && sha.length === 40 && /^[0-9a-f]{40}$/.test(sha);
function brand(store) {
  const ledger = Object.freeze({});
  brands.add(ledger); stores.set(ledger, store);
  return ledger;
}
function storeOf(ledger) {
  if (!brands.has(ledger)) throw new TypeError('Expected a branded omission ledger');
  return stores.get(ledger);
}
const sortedEntries = store => [...store.keys()].sort().map(ref => ({ ref, shas: [...store.get(ref)].sort() }));

export function emptyLedger() { return brand(new Map()); }

export function parseLedger(text) {
  let value;
  try { value = JSON.parse(text); } catch { return unknown('malformed'); }
  if (!object(value)) return unknown('malformed');
  if (Object.hasOwn(value, 'v') && value.v !== 1) return unknown('legacy-version');
  if (!keys(value, ['v', 'entries']) || !Array.isArray(value.entries)) return unknown('malformed');
  const store = new Map();
  for (const entry of value.entries) {
    if (!keys(entry, ['ref', 'shas']) || !validRef(entry.ref) || store.has(entry.ref)
      || !Array.isArray(entry.shas) || entry.shas.length === 0
      || !entry.shas.every(validSha) || new Set(entry.shas).size !== entry.shas.length) return unknown('malformed');
    store.set(entry.ref, new Set(entry.shas));
  }
  return { status: 'known', ledger: brand(store) };
}

export function readLedger(path, fs = nodeFs) {
  let stat, fd, text, failure;
  try { stat = fs.statSync(path); }
  catch (error) { return unknown(error?.code === 'ENOENT' ? 'missing' : 'unreadable'); }
  if (stat.size > MAX_BYTES) return unknown('oversized');
  try {
    fd = fs.openSync(path, 'r');
    const buffer = Buffer.alloc(MAX_BYTES + 1);
    let size = 0;
    while (size < buffer.length) {
      const remaining = buffer.length - size;
      const count = fs.readSync(fd, buffer, size, remaining, size);
      if (!Number.isSafeInteger(count) || count < 0 || count > remaining) throw new TypeError('Invalid ledger read count');
      if (count === 0) break;
      size += count;
    }
    text = buffer.subarray(0, size);
  } catch { failure = unknown('unreadable'); }
  finally {
    if (fd !== undefined) try { fs.closeSync(fd); } catch { failure = unknown('unreadable'); }
  }
  if (failure) return failure;
  if (text.length > MAX_BYTES) return unknown('oversized');
  return parseLedger(text);
}

export function serializeLedger(ledger) {
  return JSON.stringify({ v: 1, entries: sortedEntries(storeOf(ledger)) });
}

export function addOmitted(ledger, ref, sha) {
  const previous = storeOf(ledger);
  if (!validRef(ref) || !validSha(sha)) throw new TypeError('Invalid omitted ref or sha');
  const store = new Map([...previous].map(([key, shas]) => [key, new Set(shas)]));
  if (!store.has(ref)) store.set(ref, new Set());
  store.get(ref).add(sha);
  return brand(store);
}

export function isOmitted(ledger, ref, sha) { return storeOf(ledger).get(ref)?.has(sha) === true; }

export function omittedShas(ledger) {
  return [...new Set([...storeOf(ledger).values()].flatMap(shas => [...shas]))].sort();
}

/** Only exact true proves ancestry; errors/ambiguous evidence retain omissions with named reasons. */
export function prune(ledger, inMain) {
  const entries = sortedEntries(storeOf(ledger)), store = new Map(), removed = [], kept = [];
  if (typeof inMain !== 'function') throw new TypeError('Expected an ancestry predicate');
  for (const { ref, shas } of entries) for (const sha of shas) {
    let result, reason;
    try { result = inMain(sha); } catch { reason = 'threw'; }
    if (result === true) { removed.push({ ref, sha }); continue; }
    kept.push({ ref, sha, reason: reason ?? (result === false ? 'not-in-main' : 'non-boolean') });
    if (!store.has(ref)) store.set(ref, new Set());
    store.get(ref).add(sha);
  }
  return { ledger: brand(store), removed, kept };
}

/** Atomic replacement only. Callers must serialize read/modify/write under their clone write lock. */
export function writeLedger(path, ledger, fs = nodeFs) {
  const text = serializeLedger(ledger);
  const tmp = `${path}.tmp-${process.pid}-${randomBytes(4).toString('hex')}`;
  let fd, created = false;
  try {
    fd = fs.openSync(tmp, 'wx', 0o600);
    created = true;
    fs.writeFileSync(fd, text);
    fs.closeSync(fd);
    fd = undefined;
    fs.renameSync(tmp, path);
  } catch (error) {
    if (created) {
      if (fd !== undefined) try { fs.closeSync(fd); } catch { /* Preserve the original failure. */ }
      try { fs.unlinkSync(tmp); } catch { /* Best effort; the original failure remains actionable. */ }
    }
    throw error;
  }
}
