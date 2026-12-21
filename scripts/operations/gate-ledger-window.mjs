#!/usr/bin/env node
/** S1.4: complete, stable ledger evidence including gh-throttle's single .1 rotation. */
import * as nodeFs from 'node:fs';
import { basename } from 'node:path';
import { pathToFileURL } from 'node:url';
const MAX_BYTES = 16 * 1024 * 1024;
const validTime = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(s)
  && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().replace('.000Z', 'Z') === s.replace('.000Z', 'Z');
const bound = (v) => Number.isSafeInteger(v) && v >= 0;
const refuse = (reason) => ({ code: 2, reason });
const same = (a, b) => a && b && a.dev === b.dev && a.ino === b.ino && a.size === b.size && a.mtimeMs === b.mtimeMs;
// Only gh-throttle's exact five-key rotation line for this ledger is housekeeping.
// ts is validated before this exemption; ledger excerpts must retain their basename.
const rotationLine = (r, kept) => Object.keys(r).sort().join(',') === 'kept,maxBytes,outcome,rotatedBytes,ts'
  && r.outcome === 'log_rotated'
  && Number.isSafeInteger(r.maxBytes) && r.maxBytes >= 0
  && Number.isSafeInteger(r.rotatedBytes) && r.rotatedBytes > r.maxBytes
  && r.kept === kept;
export function checkWindow(path, { caller, start, end, min = 1, max = Number.MAX_SAFE_INTEGER, fs = nodeFs } = {}) {
  if (!bound(min) || !bound(max) || min > max) return refuse('invalid-bound');
  if (!validTime(start) || !validTime(end) || Date.parse(start) >= Date.parse(end) || typeof caller !== 'string' || !caller) return refuse('invalid-window');
  const kept = basename(path) + '.1';
  const paths = [path + '.1', path], before = [], data = [];
  const stat = (p) => { try { return fs.lstatSync(p); } catch (error) { if (error.code === 'ENOENT') return null; throw error; } };
  try {
    for (const p of paths) before.push(stat(p));
    if (!before[1]) return refuse('ledger-unreadable');
    for (let i = 0; i < paths.length; i++) {
      if (!before[i]) { data.push(''); continue; }
      const fd = fs.openSync(paths[i], nodeFs.constants.O_RDONLY | nodeFs.constants.O_NOFOLLOW | nodeFs.constants.O_NONBLOCK);
      try {
        const s = fs.fstatSync(fd);
        if (!s.isFile()) return refuse('ledger-unreadable');
        if (s.size > MAX_BYTES) return { ...refuse('ledger-oversize'), fallback: 'archive ledger and select a bounded complete window' };
        if (!same(s, before[i])) return refuse('ledger-changed');
        const bytes = Buffer.alloc(MAX_BYTES + 1);
        const length = fs.readSync(fd, bytes, 0, bytes.length, 0);
        if (length > MAX_BYTES) return { ...refuse('ledger-oversize'), fallback: 'archive ledger and select a bounded complete window' };
        if (length !== s.size) return refuse('ledger-short-read');
        data.push(bytes.subarray(0, length).toString('utf8'));
      } finally { fs.closeSync(fd); }
    }
    for (let i = 0; i < paths.length; i++) {
      const after = stat(paths[i]);
      if (before[i] ? !same(before[i], after) : after !== null) return refuse('ledger-changed');
    }
  } catch { return refuse('ledger-unreadable'); }
  let calls = 0, notOk = 0, uncallered = 0, unparsed = 0, oldestAt = Infinity, latest = -Infinity;
  const oldestIndex = before[0] ? 0 : 1;
  const events = Object.create(null), from = Date.parse(start), to = Date.parse(end);
  for (const [index, raw] of data.entries()) {
    const lines = raw.split('\n'); if (lines.at(-1) === '') lines.pop();
    for (const line of lines) {
      let r;
      try { r = JSON.parse(line); if (!r || !validTime(r.ts)) throw new Error('invalid-record'); }
      catch { unparsed++; continue; }
      const at = Date.parse(r.ts); if (index === oldestIndex) oldestAt = Math.min(oldestAt, at); latest = Math.max(latest, at);
      if (at < from || at >= to) continue;
      if (typeof r.caller !== 'string' || !r.caller) {
        if (!rotationLine(r, kept)) { uncallered++; const event = String(r.event ?? r.outcome ?? 'unknown'); events[event] = (events[event] ?? 0) + 1; }
        continue;
      }
      if (r.caller !== caller) continue;
      calls++; if (r.ok !== true) { notOk++; const event = String(r.event ?? r.outcome ?? 'unknown'); events[event] = (events[event] ?? 0) + 1; }
    }
  }
  const coverage = oldestAt <= from && latest >= to;
  const pass = coverage && unparsed === 0 && notOk === 0 && uncallered === 0 && calls >= min && calls <= max;
  return { code: pass ? 0 : 1, reason: pass ? 'pass' : !coverage ? 'no-coverage' : uncallered > 0 ? 'uncallered-record' : 'ledger-failed', calls, notOk, uncallered, unparsed, coverage, events };
}
export function main(argv = process.argv.slice(2), { out = (s) => process.stdout.write(s + '\n'), fs = nodeFs } = {}) {
  const flags = {}, files = [];
  if (argv.length > 32) { out(JSON.stringify(refuse('too-many-arguments'))); return 2; }
  const finish = (r) => { out(JSON.stringify(r)); return r.code; };
  for (let i = 0; i < argv.length; i++) {
    const word = argv[i]; if (!word.startsWith('--')) { files.push(word); continue; }
    const at = word.indexOf('='), key = word.slice(2, at < 0 ? undefined : at);
    if (!['caller', 'start', 'end', 'min', 'max'].includes(key)) return finish(refuse('unknown-flag'));
    if (at < 0 && (!argv[i + 1] || argv[i + 1].startsWith('--'))) return finish(refuse('missing-flag-value'));
    const value = at < 0 ? argv[++i] : word.slice(at + 1);
    if (!value) return finish(refuse('missing-flag-value'));
    if (Object.hasOwn(flags, key)) return finish(refuse('duplicate-flag')); flags[key] = value;
  }
  for (const key of ['min', 'max']) if (Object.hasOwn(flags, key)) {
    if (!/^\d+$/.test(flags[key]) || !bound(Number(flags[key]))) return finish(refuse('invalid-bound'));
    flags[key] = Number(flags[key]);
  }
  if (files.length !== 1) return finish(refuse('missing-ledger'));
  return finish(checkWindow(files[0], { ...flags, fs }));
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main();
