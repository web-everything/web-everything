/**
 * @file scripts/lib/verdict-ledger-parts.mjs
 * @description THE PARTS FORM OF A VERDICT LEDGER (C-2050). PURE: no I/O.
 *
 * A ledger is either one file `verdict-ledger/<slug>.jsonl`, or a directory of that name:
 *   `0001.jsonl`, `0002.jsonl`, ... and `parts.json`.
 * The parts, one after the other, are the ledger byte for byte. Only the last part (`open`) is written to; the
 * others (`finished`) never change again and `parts.json` states their length and sha256. For the open part it
 * states only a length it can never fall under (`atLeast`), so an append does not rewrite `parts.json`.
 * `parts.json` and the parts it describes are always changed in ONE commit.
 *
 * Anything else in the directory, or anything that does not match `parts.json`, THROWS: a ledger that cannot be
 * proven whole is unreadable, never shorter.
 */
import { createHash } from 'node:crypto';

export const LEDGER_PARTS_INDEX = 'parts.json';
export const LEDGER_PARTS_VERSION = 1;
/** Standard limit for the sum of all parts (each part also has the per-file read cap). */
export const DEFAULT_LEDGER_READ_MAX_TOTAL_BYTES = 256 * 1024 * 1024;
export const LEDGER_PARTS_DAMAGED_CODE = 'LEDGER_PARTS_DAMAGED';
export const LEDGER_READ_CAP_CODE = 'LEDGER_READ_CAP';

export const ledgerPartName = (n) => `${String(n).padStart(4, '0')}.jsonl`;
export const ledgerPartSha256 = (text) => createHash('sha256').update(text).digest('hex');

const damaged = (why) => {
  const e = new Error(`verdict-ledger-parts: ${why}`);
  e.code = LEDGER_PARTS_DAMAGED_CODE;
  return e;
};
const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const hasOnly = (o, keys) => isPlainObject(o) && Object.keys(o).length === keys.length && keys.every((k) => Object.hasOwn(o, k));
const isLength = (v) => Number.isSafeInteger(v) && v >= 0;

/** The bytes of `parts.json`. */
export function formatLedgerPartsIndex({ finished, open }) {
  return `${JSON.stringify({ version: LEDGER_PARTS_VERSION, finished, open }, null, 2)}\n`;
}

/** Parse and check `parts.json`. Throws on anything but the exact shape. */
export function parseLedgerPartsIndex(text) {
  let index;
  try { index = JSON.parse(text); } catch { throw damaged(`${LEDGER_PARTS_INDEX} is not JSON`); }
  if (!hasOnly(index, ['version', 'finished', 'open']) || index.version !== LEDGER_PARTS_VERSION || !Array.isArray(index.finished)) {
    throw damaged(`${LEDGER_PARTS_INDEX} does not have the expected shape`);
  }
  index.finished.forEach((part, i) => {
    if (!hasOnly(part, ['name', 'bytes', 'sha256']) || part.name !== ledgerPartName(i + 1)
      || !isLength(part.bytes) || !/^[0-9a-f]{64}$/.test(String(part.sha256))) {
      throw damaged(`${LEDGER_PARTS_INDEX} entry ${i + 1} is wrong`);
    }
  });
  const { open } = index;
  if (!hasOnly(open, ['name', 'atLeast']) || open.name !== ledgerPartName(index.finished.length + 1) || !isLength(open.atLeast)) {
    throw damaged(`${LEDGER_PARTS_INDEX} names the wrong part to write to`);
  }
  return index;
}

/**
 * Join a parts directory into the ledger's text.
 * @param {{entries: Array<{name: string, isFile: boolean, size?: number}>, read: (name: string) => string,
 *          maxTotalBytes?: number}} o  `entries` is everything in the directory; `read` returns one file's text.
 * @returns {{text: string, index: object, openText: string}}
 * @throws {Error} code LEDGER_PARTS_DAMAGED, or LEDGER_READ_CAP when the parts together exceed `maxTotalBytes`.
 */
export function readLedgerParts({ entries, read, maxTotalBytes = DEFAULT_LEDGER_READ_MAX_TOTAL_BYTES }) {
  const names = new Set();
  for (const entry of entries) {
    if (!entry.isFile) throw damaged(`${entry.name} is not a plain file`);
    names.add(entry.name);
  }
  if (!names.has(LEDGER_PARTS_INDEX)) throw damaged(`${LEDGER_PARTS_INDEX} is missing`);
  const index = parseLedgerPartsIndex(read(LEDGER_PARTS_INDEX));
  const expected = [...index.finished.map((p) => p.name), index.open.name];
  const missing = expected.find((name) => !names.has(name));
  if (missing) throw damaged(`part ${missing} is missing`);
  const extra = [...names].find((name) => name !== LEDGER_PARTS_INDEX && !expected.includes(name));
  if (extra) throw damaged(`unexpected file ${extra}`);
  const checkTotal = (total) => {
    if (total <= maxTotalBytes) return;
    const e = new Error(`verdict-ledger-parts: the parts are ${total} bytes together, which exceeds the read limit verdictLedger.readMaxTotalBytes=${maxTotalBytes}`);
    e.code = LEDGER_READ_CAP_CODE;
    throw e;
  };
  // Refuse on the listed sizes before any part is loaded, and again on what was really read.
  checkTotal(entries.reduce((sum, e) => sum + (e.name === LEDGER_PARTS_INDEX ? 0 : (e.size ?? 0)), 0));
  const texts = [];
  let total = 0;
  for (const part of index.finished) {
    const text = read(part.name);
    const bytes = Buffer.byteLength(text);
    if (bytes !== part.bytes) throw damaged(`part ${part.name} is ${bytes} bytes, expected ${part.bytes}`);
    if (ledgerPartSha256(text) !== part.sha256) throw damaged(`part ${part.name} does not match its sha256`);
    if (text && !text.endsWith('\n')) throw damaged(`part ${part.name} does not end at a line end`);
    checkTotal(total += bytes);
    texts.push(text);
  }
  const openText = read(index.open.name);
  const openBytes = Buffer.byteLength(openText);
  if (openBytes < index.open.atLeast) throw damaged(`part ${index.open.name} is ${openBytes} bytes, expected at least ${index.open.atLeast}`);
  checkTotal(total + openBytes);
  texts.push(openText);
  return { text: texts.join(''), index, openText };
}
