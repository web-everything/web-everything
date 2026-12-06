/**
 * Under hermetic test, a launcher-set root env (fixtureRootEnv) that is live is
 * replaced by the per-file temp root, and every node child preloads a fence:
 * a write into a fenced live root (S1: lane-pool) is recorded against the running
 * test and throws, so the write does not happen in any mode; in enforcing mode
 * only, the test also fails even if the writer swallows the error (report mode
 * and hermeticDebt files do not fail the test). Outside test nothing is installed.
 */
import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import os from 'node:os';
import { constants } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildGuardContext, loadHermeticSettings, DEFAULT_REPO_ROOT, HermeticAccessError, isHermetic } from './hermetic-tests.mjs';
import { isUnderTest } from './under-test.mjs';

const realpath = fs.realpathSync;
/** Resolve symlinked existing ancestors, including when the leaf is not created yet. */
export function canonical(path) {
  let current = resolve(path?.protocol === 'file:' ? fileURLToPath(path) : String(path));
  const missing = [];
  for (;;) {
    try { return join(realpath(current), ...missing); }
    catch (error) {
      if (!['ENOENT', 'ENOTDIR'].includes(error.code)) throw error;
      const parent = dirname(current);
      if (parent === current) throw error;
      missing.unshift(current.slice(parent.length + (parent.endsWith(sep) ? 0 : 1)));
      current = parent;
    }
  }
}
export function fenceContext({ realHome = os.userInfo().homedir, repoRoot = DEFAULT_REPO_ROOT, settings = loadHermeticSettings(repoRoot), ids = ['lane-pool'] } = {}) {
  const ctx = buildGuardContext({ home: realHome, repoRoot, settings });
  return { ...ctx, roots: ctx.roots.filter(root => ids.includes(root.id)) };
}
const within = (path, root) => path === root || path.startsWith(root.endsWith(sep) ? root : root + sep);
// Entry mutations follow parent symlinks, but operate on the final link itself.
function canonicalEntry(path) {
  const absolute = resolve(path?.protocol === 'file:' ? fileURLToPath(path) : String(path));
  return join(canonical(dirname(absolute)), basename(absolute));
}
export function liveWriteTarget(path, ctx, entry = false) {
  if (path === undefined || path === null || typeof path === 'number') return null;
  const target = entry ? canonicalEntry(path) : canonical(path);
  if (ctx.exempt.some(root => within(target, canonical(root)))) return null;
  const root = ctx.roots.find(root => within(target, canonical(root.path))
    || entry && within(target, canonicalEntry(root.path)));
  return root ? { id: root.id, root: root.path } : null;
}
export function fixtureRootValue({ inherited, privatePath, ctx }) {
  return inherited === undefined || liveWriteTarget(inherited, ctx) ? privatePath : inherited;
}
export function fenceNodeOptions(current = '') {
  const option = `--import=${pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), 'live-write-fence-preload.mjs')).href}`;
  return current.includes(option) ? current : `${current}${current ? ' ' : ''}${option}`;
}
const targets = {
  writeFile: [0], appendFile: [0], mkdir: [0], rename: [0, 1], copyFile: [1], cp: [1],
  rm: [0], rmdir: [0], unlink: [0], symlink: [1], truncate: [0], createWriteStream: [0], open: [0],
};
const entryMutations = new Set(['rename', 'rm', 'rmdir', 'unlink', 'symlink']);
const writes = flags => typeof flags === 'number'
  ? Boolean(flags & (constants.O_WRONLY | constants.O_RDWR | constants.O_CREAT | constants.O_TRUNC | constants.O_APPEND))
  : /[wa+]/.test(String(flags ?? 'r'));
export function installLiveWriteFence({ fs: host = fs, fsPromises: promises = fsPromises, env = process.env, ctx, record } = {}) {
  if (!isUnderTest(env) || !isHermetic(env)) return null;
  ctx ??= fenceContext();
  ctx = { ...ctx, roots: [...ctx.roots, ...(env.LIVE_FENCE_EXTRA_ROOTS || '').split(':').filter(Boolean).map(path => ({ id: 'lane-pool', path }))] };
  const mkdir = host.mkdirSync, append = host.appendFileSync;
  const recordViolation = record || (violation => {
    const line = `${env.WE_HERMETIC_TEST_ID || 'unattributed'}\t${violation.kind}\t${violation.target}\n`;
    try {
      if (!env.WE_HERMETIC_VIOLATIONS_DIR) throw new Error('missing violations directory');
      mkdir(env.WE_HERMETIC_VIOLATIONS_DIR, { recursive: true });
      append(join(env.WE_HERMETIC_VIOLATIONS_DIR, 'violations.tsv'), line);
    } catch {
      process.stderr.write(line);
      process.exitCode = 1;
    }
  });
  for (const [base, indexes] of Object.entries(targets)) {
    for (const [object, name] of [[host, base], [host, `${base}Sync`], [promises, base]]) {
      const original = object[name];
      if (typeof original !== 'function') continue;
      object[name] = function (...args) {
        const writeFlags = base === 'createWriteStream' ? args[1]?.flags ?? 'w' : args[1];
        if (base !== 'open' && base !== 'createWriteStream' || writes(writeFlags)) {
          for (const index of indexes) {
            const hit = liveWriteTarget(args[index], ctx, entryMutations.has(base));
            if (!hit) continue;
            const violation = { kind: `fs.${name}`, target: `${args[index]} (${hit.id})` };
            try { recordViolation(violation); }
            finally { throw new HermeticAccessError(violation); }
          }
        }
        return Reflect.apply(original, this, args);
      };
    }
  }
  syncBuiltinESMExports();
  return ctx;
}
