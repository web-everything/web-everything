/**
 * Hermetic tests: live-write fence.
 * WRITE_OPS below covers path-based content, metadata and directory-entry writes, plus createWriteStream.
 * Recursive copies check each destination through Node's filter before copying that entry.
 * Entry mutations follow parent symlinks only; content follows both entry and referent. The resolution walk
 * follows dangling links through missing suffixes; backtracking after ENOENT, other errors, or >40 hops
 * are unresolved/refused.
 * Descriptors and FileHandles are excluded: inherited/pre-opened descriptors can write content; metadata
 * operations on ALL descriptors (including read-only opens after installation) are outside this contract.
 * Pre-existing hard links, internal bindings and non-node writers are also outside this contract.
 * Setup replaces live fixture roots, preloads children, and on hermetic-off writes back only
 * WE_TEST_HERMETIC=0 and removes this exact preload token. Report/debt still record AND refuse writes.
 */
import nodeFs from 'node:fs';
import promises from 'node:fs/promises';
import os from 'node:os';
import { syncBuiltinESMExports } from 'node:module';
import { basename, dirname, isAbsolute, join, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildGuardContext, DEFAULT_REPO_ROOT, HermeticAccessError, isHermetic, loadHermeticSettings, urlToFsPath } from './hermetic-tests.mjs';
import { isUnderTest } from './under-test.mjs';

const within = (p, root) => p === root || p.startsWith(root.endsWith(sep) ? root : root + sep);
const absolute = p => {
  if (typeof p === 'number' || p == null) return undefined; // descriptor operations are outside the contract
  const s = p instanceof URL ? fileURLToPath(p) : Buffer.isBuffer(p) ? p.toString() : p;
  if (typeof s !== 'string') throw new TypeError('live-write-fence: invalid path');
  return isAbsolute(s) ? s : process.cwd() + sep + s;
};
function walk(path, { stop } = {}) {
  const abs = absolute(path);
  if (!abs || stop?.(abs)) return null;
  let todo = abs.split(sep).filter(Boolean), current = sep, hops = 0;
  while (todo.length) {
    const part = todo.shift();
    if (part === '.') continue;
    if (part === '..') { current = dirname(current); continue; }
    const prefix = join(current, part);
    if (stop?.(prefix)) return null;
    try {
      if (nodeFs.lstatSync(prefix).isSymbolicLink()) {
        if (++hops > 40) return null;
        const target = nodeFs.readlinkSync(prefix);
        const next = isAbsolute(target) ? target : current + sep + target;
        if (stop?.(next)) return null;
        todo = [...next.split(sep).filter(Boolean), ...todo]; current = sep;
      } else current = prefix;
    } catch (error) {
      if (error.code !== 'ENOENT') return null;
      // Recursive mkdir can create this missing component, then backtrack into an existing symlink.
      // The suffix is inert only without backtracking; otherwise require a resolved fixture path.
      if (todo.includes('..')) return null;
      return join(prefix, ...todo);
    }
  }
  return current;
}
export const referentPath = (p, options) => walk(p, options);
export function entryPath(p, options) {
  const abs = absolute(p);
  if (!abs || options?.stop?.(abs)) return null;
  if (abs.endsWith(sep)) return walk(abs, options);
  const parent = walk(dirname(abs), options);
  return parent === null ? null : join(parent, basename(abs));
}
export function fenceContext({ realHome, repoRoot, settings, ids = ['lane-pool'], extraRoots = '', stop }) {
  const ctx = buildGuardContext({ home: realHome, repoRoot, settings });
  const roots = [...ctx.roots.filter(r => ids.includes(r.id)), ...extraRoots.split(':').filter(p => p && isAbsolute(p)).map(path => ({ id: 'lane-pool', path }))];
  return { ...ctx, roots: roots.flatMap(r => { const real = walk(r.path, { stop }); if (!real && !stop) throw new Error(`live-write-fence unresolved-root: ${r.path}; inject a readable fixture root`); return real && real !== r.path ? [r, { ...r, path: real }] : [r]; }),
    canonicalExempt: ctx.exempt.map(p => walk(p, { stop })).filter(Boolean), stop };
}
function targetHit(forms, ctx) {
  for (const p of forms) {
    if (p === null) return { id: 'unresolved' };
    if ([...ctx.exempt, ...(ctx.canonicalExempt || [])].some(e => within(p, e))) continue;
    const root = ctx.roots.find(r => within(p, r.path));
    if (root) return { id: root.id, root: root.path };
  }
  return null;
}
export function liveWriteTarget(path, ctx, kind) {
  if (typeof path === 'number' || path == null) return null;
  return targetHit([entryPath(path, ctx), ...(kind === 'entry' ? [] : [referentPath(path, ctx)])], ctx);
}
export const fixtureRootValue = ({ inherited, privatePath, ctx }) => inherited === undefined || liveWriteTarget(inherited, ctx, 'content') ? privatePath : inherited;
const token = `--import=${pathToFileURL(join(dirname(urlToFsPath(import.meta.url)), 'live-write-fence-preload.mjs')).href}`;
export function fenceNodeOptions(value = '', { enabled = true } = {}) {
  // Match whole raw arguments: a token-looking string inside a quoted value is inert.
  const matches = [...value.matchAll(/(?:[^\s"\\]|\\.|"(?:[^"\\]|\\.)*")+/g)].filter(m => m[0] === token);
  if (enabled) return matches.length ? value : value + (value ? ' ' : '') + token;
  for (const m of matches.reverse()) {
    const end = m.index + token.length, start = end === value.length && value[m.index - 1] === ' ' ? m.index - 1 : m.index;
    value = value.slice(0, start) + value.slice(end);
  }
  return value;
}
export const WRITE_OPS = Object.freeze(['writeFile', 'appendFile', 'truncate', 'open', 'copyFile', 'cp', 'chmod', 'chown', 'utimes', 'mkdir', 'mkdtemp', 'rmdir', 'rm', 'unlink', 'rename', 'symlink', 'link', 'lchmod', 'lchown', 'lutimes']);
const ENTRY = new Set(['mkdir', 'mkdtemp', 'rmdir', 'rm', 'unlink', 'rename', 'symlink', 'lchmod', 'lchown', 'lutimes']);
const writable = flags => typeof flags === 'number' ? Boolean(flags & (nodeFs.constants.O_WRONLY | nodeFs.constants.O_RDWR | nodeFs.constants.O_APPEND | nodeFs.constants.O_CREAT | nodeFs.constants.O_TRUNC)) : /[wa+]/.test(flags ?? 'r');
export function installLiveWriteFence({ fs = nodeFs, fsPromises = promises, env = process.env, ctx, record } = {}) {
  if (!isUnderTest(env) || !isHermetic(env)) return null;
  ctx ??= fenceContext({ realHome: os.userInfo().homedir, repoRoot: DEFAULT_REPO_ROOT, settings: loadHermeticSettings(), extraRoots: env.LIVE_FENCE_EXTRA_ROOTS });
  const mkdir = fs.mkdirSync, append = fs.appendFileSync;
  const check = (op, name, args) => {
    if (op === 'open' && !writable(args[1])) return;
    if (op === 'createWriteStream' && !writable(args[1]?.flags ?? 'w')) return;
    const paths = op === 'rename' ? [[args[0], 'entry'], [args[1], 'entry']] : op === 'link' ? [[args[0], 'referent'], [args[1], 'entry']]
      : [[args[['copyFile', 'cp', 'symlink'].includes(op) ? 1 : 0], ENTRY.has(op) ? 'entry' : 'content']];
    for (const [path, kind] of paths) {
      const hit = kind === 'referent' ? targetHit([referentPath(path, ctx)], ctx) : liveWriteTarget(path, ctx, kind);
      if (!hit) continue;
      const v = { kind: `fs.${name}`, target: `${String(path)} (${hit.id})` };
      const clean = s => String(s).replace(/[\x00-\x1f\x7f]/g, c => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
      const line = `${clean(env.WE_HERMETIC_TEST_ID || 'unattributed')}\t${v.kind}\t${clean(v.target)}\n`;
      try {
        if (record) record(v);
        else { mkdir(env.WE_HERMETIC_VIOLATIONS_DIR, { recursive: true }); append(join(env.WE_HERMETIC_VIOLATIONS_DIR, 'violations.tsv'), line); }
      } catch (error) { process.stderr.write(`live-write-fence record-failed: ${clean(error.message)}\n${line}`); process.exitCode = 1; }
      throw new HermeticAccessError(v);
    }
  };
  for (const op of [...WRITE_OPS, 'createWriteStream']) {
    for (const [host, name, async] of [[fs, op, false], [fs, op + 'Sync', false], [fsPromises, op, true]]) {
      const original = host[name];
      if (typeof original !== 'function') continue;
      host[name] = function liveWriteFence(...args) {
        try { check(op, name, args); } catch (error) { if (async) return Promise.reject(error); throw error; }
        if (op === 'cp' && args[2]?.recursive) {
          const filter = args[2].filter;
          const inspect = (source, destination, allowed) => {
            if (allowed) check('copyFile', name, [source, destination]);
            return allowed;
          };
          // Node's recursive implementation bypasses the public fs wrappers. Its filter is invoked for
          // every entry; check after the caller's filter in case it changes a destination symlink.
          args[2] = { ...args[2], filter: name === 'cpSync'
            ? (source, destination) => inspect(source, destination, filter ? filter(source, destination) : true)
            : async (source, destination) => inspect(source, destination, filter ? await filter(source, destination) : true) };
        }
        return original.apply(this, args);
      };
    }
  }
  syncBuiltinESMExports();
  return ctx;
}
