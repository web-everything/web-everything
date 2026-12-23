/**
 * @file scripts/lib/private-publish-policy.mjs
 * @description Private policy contract. S3 owns publication wiring; no caller is wired here.
 * Discovery uses only WE_PRIVATE_PUBLISH_POLICY_FILE, never a tracked cascade or cwd default.
 * The canonical file must be owner-only, regular, outside every git checkout, under directories
 * replaceable only by the effective UID or root. Open no-follow/nonblocking; recheck every
 * ancestor and target before and after bounded positional reads (65537 bytes, chunks <=4096).
 * Rechecks repeat ownership, mode, type and checkout exclusion checks; final target
 * size, mtime and ctime must also match both the initial target and opened descriptor.
 * Strict UTF-8/duplicate-free JSON and the schema below also govern Rust private-match.
 * Literal ASCII-folded matching returns private-email/private-service in that order.
 * Failures expose only closed codes/reasons, never policy paths, values or hashes.
 * Usage: loadPrivatePolicy({ env, io, euid, platform }); privateReasons(text, policy).
 */
import fs from 'node:fs';
import { isAbsolute, dirname, join, parse } from 'node:path';
import { hasDuplicateProperties } from './settings-registry.mjs';

export const PRIVATE_POLICY_ENV = 'WE_PRIVATE_PUBLISH_POLICY_FILE';
export const PRIVATE_POLICY_LIMITS = Object.freeze({ fileBytes: 65536, readChunk: 4096,
  patternsMin: 2, patternsMax: 128, valueBytesTotal: 16384, valueMin: 3, valueMax: 254, textBytes: 1048576 });
const branded = new WeakSet();
export class PrivatePolicyError extends Error {
  constructor(code, reason) {
    super(`${code} (${reason}); reprovision private policy or split input; rerun`);
    this.name = 'PrivatePolicyError'; this.code = code; this.reason = reason;
  }
}
const refuse = reason => { throw new PrivatePolicyError('private-policy-unavailable', reason); };
const inputRefuse = reason => { throw new PrivatePolicyError('private-input-refused', reason); };
const keys = (o, expected) => o !== null && typeof o === 'object' && !Array.isArray(o)
  && Object.keys(o).length === expected.length && expected.every(k => Object.hasOwn(o, k));
const fold = text => text.replace(/[A-Z]/g, c => String.fromCharCode(c.charCodeAt(0) + 32));
const hostname = v => v.split('.').length >= 2 && v.split('.').every(label =>
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label));

export function parsePrivatePolicy(bytes) {
  if (!(bytes instanceof Uint8Array)) refuse('invalid');
  if (bytes.byteLength > PRIVATE_POLICY_LIMITS.fileBytes) refuse('limit');
  let p;
  try {
    const raw = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    p = JSON.parse(raw);
    if (hasDuplicateProperties(raw)) refuse('invalid');
  } catch { refuse('invalid'); }
  if (!keys(p, ['version', 'patterns']) || p.version !== 1 || !Array.isArray(p.patterns)) refuse('invalid');
  if (p.patterns.length < 2) refuse('invalid');
  if (p.patterns.length > 128) refuse('limit');
  const seen = new Set(), categories = new Set(); let total = 0;
  for (const row of p.patterns) {
    if (!keys(row, ['category', 'value']) || !['email', 'service'].includes(row.category)
      || typeof row.value !== 'string') refuse('invalid');
    const v = row.value;
    if (v.length < 3 || v.length > 254 || !/^[\x21-\x7e]+$/.test(v) || /[A-Z]/.test(v)) refuse('invalid');
    if (row.category === 'email' ? !/^[^@]+@[^@]+$/.test(v) : !hostname(v)) refuse('invalid');
    const key = `${row.category}:${v}`;
    if (seen.has(key)) refuse('invalid');
    seen.add(key); categories.add(row.category); total += v.length;
  }
  if (total > 16384) refuse('limit');
  if (categories.size !== 2) refuse('invalid');
  for (const row of p.patterns) Object.freeze(row);
  Object.freeze(p.patterns); Object.freeze(p); branded.add(p); return p;
}

export function loadPrivatePolicy({ env = process.env, io = fs, euid, platform = process.platform } = {}) {
  const path = env[PRIVATE_POLICY_ENV];
  if (!path) refuse('unset');
  if (platform === 'win32' || (euid === undefined && typeof process.geteuid !== 'function')) refuse('untrusted');
  euid ??= process.geteuid();
  let fd;
  try {
    if (typeof path !== 'string' || !isAbsolute(path)) refuse('untrusted');
    const canonical = io.realpathSync.native ? io.realpathSync.native(path) : io.realpathSync(path);
    if (path !== canonical) refuse('untrusted');
    const dirs = []; let current = dirname(path);
    while (true) { dirs.unshift(current); if (current === parse(current).root) break; current = dirname(current); }
    const ancestors = dirs.map(p => [p, io.lstatSync(p)]);
    const target = io.lstatSync(path);
    const owned = s => s.uid === euid || s.uid === 0;
    const hasGit = p => {
      try { io.lstatSync(join(p, '.git')); return true; }
      catch (error) { if (error.code === 'ENOENT') return false; throw error; }
    };
    const checkAncestors = (entries, file) => {
      for (let i = 0; i < entries.length; i++) {
        const [p, s] = entries[i], next = entries[i + 1]?.[1] ?? file;
        if (!s.isDirectory() || s.isSymbolicLink() || !owned(s)
          || ((s.mode & 0o022) !== 0 && !((s.mode & 0o1000) !== 0 && owned(next)))
          || hasGit(p)) refuse('untrusted');
      }
    };
    checkAncestors(ancestors, target);
    if (!target.isFile() || target.isSymbolicLink()) refuse('untrusted');
    const c = fs.constants;
    fd = io.openSync(path, c.O_RDONLY | c.O_NOFOLLOW | c.O_NONBLOCK | c.O_NOCTTY);
    const opened = io.fstatSync(fd);
    const same = (a, b) => a.dev === b.dev && a.ino === b.ino;
    if (!opened.isFile() || opened.uid !== euid || (opened.mode & 0o077) !== 0 || !same(opened, target)) refuse('untrusted');
    const recheck = after => {
      const checked = [];
      try {
        for (const [p, stat] of [...ancestors, [path, target]]) {
          const now = io.lstatSync(p);
          if (!same(now, stat) || (p === path && (!same(now, opened)
            || (after && (now.size !== target.size || now.mtimeMs !== target.mtimeMs
              || now.ctimeMs !== target.ctimeMs || now.size !== opened.size
              || now.mtimeMs !== opened.mtimeMs || now.ctimeMs !== opened.ctimeMs))))) refuse('changed');
          checked.push([p, now]);
        }
      } catch (error) { if (error.code === 'ENOENT') refuse('changed'); throw error; }
      const file = checked.pop()[1];
      checkAncestors(checked, file);
      if (!file.isFile() || file.isSymbolicLink() || file.uid !== euid || (file.mode & 0o077) !== 0) refuse('untrusted');
    };
    recheck(false);
    if (opened.size > 65536) refuse('limit');
    const buffer = Buffer.alloc(65537); let position = 0;
    while (position < buffer.length) {
      const n = io.readSync(fd, buffer, position, Math.min(4096, buffer.length - position), position);
      if (!Number.isInteger(n) || n < 0 || n > Math.min(4096, buffer.length - position)) refuse('read');
      if (n === 0) break;
      position += n;
    }
    if (position > 65536) refuse('limit');
    recheck(true);
    return parsePrivatePolicy(buffer.subarray(0, position));
  } catch (error) {
    if (error instanceof PrivatePolicyError) throw error;
    refuse('read');
  } finally {
    if (fd !== undefined) { try { io.closeSync(fd); } catch { refuse('read'); } }
  }
}

export function privateReasons(text, policy) {
  if (!branded.has(policy)) refuse('invalid');
  if (typeof text !== 'string') inputRefuse('input-invalid');
  if (Buffer.byteLength(text, 'utf8') > PRIVATE_POLICY_LIMITS.textBytes) inputRefuse('input-limit');
  const haystack = fold(text);
  return ['email', 'service'].filter(category => policy.patterns.some(p => p.category === category && haystack.includes(p.value)))
    .map(category => `private-${category}`);
}
export function encodePrivatePolicyFrame(policy, text) {
  privateReasons(text, policy);
  const canonical = Buffer.from(JSON.stringify({ version: 1, patterns: policy.patterns.map(({ category, value }) => ({ category, value })) }));
  return Buffer.concat([Buffer.from(`${canonical.length}\n`), canonical, Buffer.from(text)]);
}
export function privatePolicySourceLine(env) {
  return env[PRIVATE_POLICY_ENV] ? 'private-policy: configured (environment)' : 'private-policy: unavailable (standard)';
}
