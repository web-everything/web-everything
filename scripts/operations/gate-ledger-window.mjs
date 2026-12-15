#!/usr/bin/env node
/** Bounded, rotation-aware evidence for the GH-POINTS-RELIEF acceptance window. */
import * as nodeFs from 'node:fs';
import { pathToFileURL } from 'node:url';
const utcTime = (text) => {
  if (typeof text !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(text)) return NaN;
  const time = Date.parse(text);
  return Number.isFinite(time) && new Date(time).toISOString() === (text.includes('.') ? text : text.replace('Z', '.000Z')) ? time : NaN;
};

export function checkLedgerWindow({ path, caller, start, end, min = 1, max = Number.MAX_SAFE_INTEGER,
  fs = nodeFs, maxBytes = 16 * 1024 * 1024 } = {}) {
  const result = { code: 1, calls: 0, notOk: 0, unparsed: 0, coverage: false, events: {} };
  const begin = utcTime(start), finish = utcTime(end);
  if (typeof path !== 'string' || !path || typeof caller !== 'string' || !caller
    || !Number.isFinite(begin) || !Number.isFinite(finish) || begin >= finish
    || !Number.isSafeInteger(min) || min < 1 || !Number.isSafeInteger(max) || max < min
    || !Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > 16 * 1024 * 1024) return { ...result, code: 2, reason: 'invalid-ledger-window' };
  const snapshot = (file, optional = false) => {
    try {
      const s = fs.lstatSync(file);
      if (!s.isFile()) throw new Error('ledger-not-regular');
      if (s.size > maxBytes) throw new Error('ledger-oversize; archive a stable bounded window and retry');
      return { dev: s.dev, ino: s.ino, size: s.size, mtimeMs: s.mtimeMs, ctimeMs: s.ctimeMs };
    } catch (e) { if (optional && e.code === 'ENOENT') return null; throw e; }
  };
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  try {
    const files = [path + '.1', path];
    const before = files.map((f, i) => snapshot(f, i === 0));
    let earliest = Infinity, latest = -Infinity;
    let oldestFirst = Infinity, oldestSeen = false;
    for (let i = 0; i < files.length; i++) {
      if (!before[i]) continue;
      let fd; let raw;
      try {
        fd = fs.openSync(files[i], fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
        const opened = fs.fstatSync(fd);
        if (!opened.isFile() || opened.dev !== before[i].dev || opened.ino !== before[i].ino || opened.size !== before[i].size) throw new Error('ledger-changed-during-read');
        const bytes = Buffer.alloc(before[i].size + 1);
        const n = fs.readSync(fd, bytes, 0, bytes.length, 0);
        if (n !== before[i].size) throw new Error('ledger-changed-during-read');
        raw = bytes.subarray(0, n).toString('utf8');
      } finally { if (fd !== undefined) fs.closeSync(fd); }
      const lines = raw.split('\n');
      if (lines.at(-1) === '') lines.pop();
      else if (raw.length) { result.unparsed++; lines.pop(); }
      let firstInFile = Infinity;
      for (const line of lines) {
        let record;
        try {
          record = JSON.parse(line);
          if (!record || typeof record.ts !== 'string' || !Number.isFinite(utcTime(record.ts))) throw new Error('invalid timestamp');
        } catch { result.unparsed++; continue; }
        const time = Date.parse(record.ts);
        firstInFile = Math.min(firstInFile, time);
        earliest = Math.min(earliest, time); latest = Math.max(latest, time);
        if (record.caller !== caller || time < begin || time >= finish) continue;
        result.calls++;
        if (record.ok !== true) {
          result.notOk++;
          const event = typeof record.event === 'string' ? record.event : typeof record.outcome === 'string' ? record.outcome : 'unknown';
          Object.defineProperty(result.events, event, { value: (Object.hasOwn(result.events, event) ? result.events[event] : 0) + 1,
            enumerable: true, writable: true, configurable: true });
        }
      }
      if (!oldestSeen) { oldestSeen = true; oldestFirst = firstInFile; }
    }
    const after = files.map((f, i) => snapshot(f, i === 0));
    if (!same(before, after)) throw new Error('ledger-changed-during-read');
    result.coverage = oldestFirst <= begin && earliest <= begin && latest >= finish;
    result.code = result.coverage && !result.unparsed && !result.notOk && result.calls >= min && result.calls <= max ? 0 : 1;
    result.reason = result.code === 0 ? 'ledger-window-proven' : 'ledger-window-incomplete; collect a stable covered window and retry';
  } catch (e) { result.code = 2; result.reason = e.code ?? e.message; }
  return result;
}

export function main(argv, deps = {}) {
  const refuse = (reason) => { console.error(`gate-ledger-window: ${reason}`); return 2; };
  if (!Array.isArray(argv) || argv.length > 16 || argv.some((v) => typeof v !== 'string')) return refuse('invalid-argv');
  const flags = {}; let path;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--')) {
      const equal = argv[i].indexOf('=');
      const key = argv[i].slice(2, equal === -1 ? undefined : equal);
      const value = equal === -1 ? undefined : argv[i].slice(equal + 1);
      if (!['caller', 'start', 'end', 'min', 'max'].includes(key) || Object.hasOwn(flags, key)) return refuse('unknown-or-duplicate-flag');
      flags[key] = value ?? argv[++i];
    } else if (path) return refuse('multiple-ledger-paths'); else path = argv[i];
  }
  const result = checkLedgerWindow({ ...flags, path, min: flags.min === undefined ? 1 : Number(flags.min),
    max: flags.max === undefined ? Number.MAX_SAFE_INTEGER : Number(flags.max), ...deps });
  console.log(JSON.stringify(result)); return result.code;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main(process.argv.slice(2));
