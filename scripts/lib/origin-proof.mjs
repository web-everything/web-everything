/**
 * @file scripts/lib/origin-proof.mjs
 * @description Asks origin itself what it holds, from an empty folder in which no setting of a lane or clone takes part.
 *   A tracking ref only says what origin held at the last fetch: a branch can have been rewritten since.
 */
import { lstatSync, mkdtempSync, opendirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { boundedGitCommand, BOUNDED_GIT_GRACE_MS } from './git-bounded.mjs';
import { laneGitHardeningEnv, scrubGitRepoEnv } from './lane-git-hardening.mjs';
import { execRead, readGit } from './proc-read.mjs';

const ASK_MS = 20_000;
const FETCH_MS = 120_000;

const ask = (args, cwd, opts = {}) => {
  try { return readGit(args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: ASK_MS, ...opts }).replace(/\r?\n$/, ''); } catch { return null; }
};

/** How a git call in the empty folder `probeDir` reaches `originUrl`: no setting of a lane takes part. Null when unknown. */
export function isolatedOrigin(originUrl, probeDir, run = ask) {
  const env = laneGitHardeningEnv({ ...scrubGitRepoEnv(process.env), GIT_OPTIONAL_LOCKS: '0', GIT_CEILING_DIRECTORIES: dirname(probeDir) }, { remoteProbe: true });
  // Expand aliases outside the lane before deciding whether the origin is caller-relative.
  // This read performs no transport and uses the same scrubbed config as the live proof.
  const effectiveOrigin = run(['ls-remote', '--get-url', '--', originUrl], probeDir, { timeout: ASK_MS, env });
  if (!effectiveOrigin) return null;
  const remote = /^[^/]*:/.test(effectiveOrigin) || isAbsolute(effectiveOrigin)
    ? originUrl : resolve(effectiveOrigin);
  // Explicit local pool origins are supported too. Permit file transport only for that canonical
  // path, in this isolated process; lane protocol settings never participate in this decision.
  // GIT_ALLOW_PROTOCOL overrides even per-protocol inherited config and a parent's wider allowlist.
  env.GIT_ALLOW_PROTOCOL = 'https:http:git:ssh';
  if (isAbsolute(effectiveOrigin) || !/^[^/]*:/.test(effectiveOrigin) || effectiveOrigin.startsWith('file://')) {
    env.GIT_ALLOW_PROTOCOL += ':file';
    const i = Number(env.GIT_CONFIG_COUNT);
    env[`GIT_CONFIG_KEY_${i}`] = 'protocol.file.allow';
    env[`GIT_CONFIG_VALUE_${i}`] = 'always';
    env.GIT_CONFIG_COUNT = String(i + 1);
  }
  return { remote, env, effectiveOrigin };
}

/** Make `folder` an empty repository that borrows the objects in `objects` and holds the history of origin's `branches`.
 *  Only what those objects lack is fetched, and nothing is written outside `folder`. Throws when it cannot be had. */
export function fetchOriginBranches(folder, { originUrl, objects, branches }) {
  const at = isolatedOrigin(originUrl, folder);
  if (!at) throw new Error('origin has no address that can be asked');
  return fetchBranches(folder, at, { objects, branches });
}

/** Without `objects` nothing is borrowed: origin has to send, and Git to check, every object of the history. */
function fetchBranches(folder, at, { objects, branches }) {
  const options = { cwd: folder, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: at.env };
  readGit(['init', '--quiet', '--bare'], { ...options, timeout: ASK_MS });
  if (objects) writeFileSync(join(folder, 'objects', 'info', 'alternates'), `${realpathSync(objects)}\n`);
  // Unpacking duplicate loose objects freshens their mtimes in alternates. Keep the received pack here instead.
  const fetch = boundedGitCommand(['-c', 'protocol.ext.allow=never', '-c', 'fetch.unpackLimit=1', 'fetch', '--upload-pack=git-upload-pack', '--no-recurse-submodules', '--quiet', '--no-tags', '--', at.remote,
    ...branches.map((branch) => `+refs/heads/${branch}:refs/heads/${branch}`)], FETCH_MS);
  execRead(fetch.file, fetch.args, { ...options, timeout: FETCH_MS + BOUNDED_GIT_GRACE_MS });
  return at.env;
}

/** Local proof requires a standalone store: shared stores and any object links keep the clone. Inspect fanout,
 *  pack and info entries without following links or reading alternates; unknown layouts or excessive work also keep it. */
export function standaloneObjects(common) {
  const objects = join(common, 'objects');
  if (!lstatSync(objects).isDirectory()) return false;
  const pending = [{ path: objects, depth: 0 }];
  let entries = 0;
  while (pending.length) {
    const { path, depth } = pending.pop();
    const dir = opendirSync(path);
    try {
      let entry;
      while ((entry = dir.readSync()) !== null) {
        if (++entries > 1_000_000 || entry.isSymbolicLink()) return false;
        if (path === join(objects, 'info') && entry.name === 'alternates') return false;
        if (path === join(objects, 'pack') && entry.name.endsWith('.promisor')) return false;
        if (entry.isDirectory()) {
          if (depth >= 1 || pending.length >= 1024) return false;
          pending.push({ path: join(path, entry.name), depth: depth + 1 });
        } else if (!entry.isFile()) return false;
      }
    } finally { dir.closeSync(); }
  }
  return true;
}

/** Missing is acceptable only when the filesystem positively reports absence. */
function absent(path) {
  try { lstatSync(path); return false; }
  catch (error) { if (error.code === 'ENOENT') return true; throw error; }
}

/** A local origin must hold the remembered history itself, without shallow boundaries, promises or linked refs.
 *  Unknown layouts, failed reads and bounds keep the clone. No objects from the clone enter this check. */
function completeLocalOrigin(common, tracked, env) {
  if (!absent(join(common, 'shallow')) || !absent(join(common, 'info', 'grafts'))) return false;
  const packed = join(common, 'packed-refs');
  if (!absent(packed) && !lstatSync(packed).isFile()) return false;
  const refs = join(common, 'refs');
  if (!lstatSync(refs).isDirectory()) return false;
  const pending = [{ path: refs, depth: 0 }];
  let entries = 0;
  while (pending.length) {
    const { path, depth } = pending.pop();
    const dir = opendirSync(path);
    try {
      let entry;
      while ((entry = dir.readSync()) !== null) {
        if (++entries > 1_000_000 || entry.isSymbolicLink()) return false;
        if (entry.isDirectory()) {
          if (depth >= 64 || pending.length >= 1024) return false;
          pending.push({ path: join(path, entry.name), depth: depth + 1 });
        } else if (!entry.isFile()) return false;
      }
    } finally { dir.closeSync(); }
  }
  const options = { env: { ...env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1',
    GIT_NO_LAZY_FETCH: '1', GIT_NO_REPLACE_OBJECTS: '1', GIT_ALLOW_PROTOCOL: '' }, maxBuffer: 16 * 1024 * 1024 };
  const config = ask(['--git-dir', common, 'config', '--null', '--list', '--includes'], common, options);
  if (!config || config.split('\0').some((entry) =>
    /^(?:extensions\.partialclone|remote\..*\.(?:promisor|partialclonefilter))(?:\n|$)/is.test(entry))) return false;
  const reachable = ask(['--git-dir', common, '-c', 'core.commitGraph=false', 'rev-list', '--objects', '--no-object-names', '--missing=error', tracked, '--'], common, options);
  return reachable !== null && reachable.split('\n').includes(tracked);
}

/** Returns the exact Git directory to fetch from for a local origin, or its remote address. Unknown identity or
 *  object independence keeps the clone. Never approve a parent repository discovered above the supplied address. */
function independentLocalOrigin(dir, address, tracked, env) {
  if (!isAbsolute(address) && /^[^/]*:/.test(address) && !address.startsWith('file:')) return address;
  try {
    const clone = realpathSync(dir);
    const insideClone = (path) => {
      const rel = relative(clone, path);
      return rel === '' || (!isAbsolute(rel) && rel !== '..' && !rel.startsWith(`..${sep}`));
    };
    let path = address;
    if (address.startsWith('file:')) {
      path = fileURLToPath(address);
      // Git treats these as filesystem paths: URL normalization must not make us check a different repository.
      if (pathToFileURL(path).href !== address) return false;
    }
    const origin = realpathSync(resolve(path));
    if (insideClone(origin)) return false;
    const common = ask(['rev-parse', '--path-format=absolute', '--git-common-dir'], origin, { env });
    const ownCommon = ask(['rev-parse', '--path-format=absolute', '--git-common-dir'], dir, { env });
    if (!common || !ownCommon) return false;
    const originCommon = realpathSync(common);
    if (insideClone(originCommon) || originCommon === realpathSync(ownCommon)) return false;
    if (originCommon !== origin && originCommon !== realpathSync(join(origin, '.git'))) return false;
    return standaloneObjects(originCommon) && completeLocalOrigin(originCommon, tracked, env) ? originCommon : false;
  } catch { return false; }
}

/** The commit that the clone at `dir` remembers as origin's `branch`, when origin's present `branch` still holds it: what
 *  that commit reaches is then not lost with the clone. Throws when origin cannot be asked, or no longer holds it. */
export function trackedBranchOnOrigin(dir, branch) {
  const env = laneGitHardeningEnv(scrubGitRepoEnv(process.env));
  const tracked = ask(['rev-parse', '--verify', '--quiet', `refs/remotes/origin/${branch}^{commit}`], dir, { env });
  const address = ask(['config', '--get-all', 'remote.origin.url'], dir, { env })?.split('\n')[0];
  const objects = ask(['rev-parse', '--git-path', 'objects'], dir, { env });
  if (!tracked || !address || !objects) throw new Error(`no origin/${branch} is known here to compare with origin`);
  const folder = mkdtempSync(join(tmpdir(), 'lane-origin-proof-'));
  try {
    const originUrl = /^[^/]*:/.test(address) || isAbsolute(address) ? address : resolve(dir, address);
    const at = isolatedOrigin(originUrl, folder);
    const remote = at && independentLocalOrigin(dir, at.effectiveOrigin, tracked, at.env);
    if (!remote) {
      throw new Error(`origin could not be asked for ${branch} independently of this clone; the clone stays`);
    }
    // Local identity was checked after alias expansion. Do not let a second rewrite or Git's .git suffix lookup
    // choose another repository at fetch time: use the verified common directory with account rewrites disabled.
    const local = isAbsolute(remote);
    const proof = local ? { remote, env: { ...at.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' } } : at;
    let isolated;
    // The walk over a local origin proves that each object is there, not that it can be read: an empty or damaged
    // file passes it. So a local origin sends the whole history, and this clone's own objects fill no gap.
    try { isolated = fetchBranches(folder, proof, { objects: local ? null : resolve(dir, objects), branches: [branch] }); }
    catch { throw new Error(`origin could not be asked for ${branch}; the clone stays`); }
    if (ask(['merge-base', '--is-ancestor', tracked, `refs/heads/${branch}`], folder, { env: isolated }) === null) {
      throw new Error(`origin's ${branch} no longer holds what this clone remembers of it; the clone stays`);
    }
    return tracked;
  } finally { rmSync(folder, { recursive: true, force: true }); }
}
