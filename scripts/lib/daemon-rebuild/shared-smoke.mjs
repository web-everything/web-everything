/** Shared smoke evidence, version 2. Unknown inputs always select ordinary full smoke.
 * `git` must be constructed with sharedSmokeGit from a raw argv runner. The factory
 * owns the complete child environment; opaque makeGit ports refuse before any spawn.
 * S2 must reconstruct this port from the exact child runEnv after every refresh.
 */
import * as FS from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import { hostname, homedir, release, version, tmpdir, devNull } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve, sep, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { operatorOverridesPath } from '../operator-override-reader.mjs';
import { renderGhShimScript } from '../gh-app-shim.mjs';
import { REBUILD_IDENTITY_ENV } from './shared.mjs';

export const RUNNING_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
export const SHARED_SMOKE_ENV_DELETED = Object.freeze(['WE_DAEMON_CLONE_LOCK_IGNORE_OWNERS', 'WE_DAEMON_REBUILD_READER']);
export const SHARED_SMOKE_ENV_PINNED = Object.freeze({ WE_GH_DAEMON_CALLER: 'rebuild-smoke', XPC_SERVICE_NAME: 'com.we.rebuild-smoke' });
export const SHARED_SMOKE_ENV_LOCATION = Object.freeze(['WE_SMOKE_LIVE_CLONE', 'WE_DAEMON_STATE_DIR']);
export const SHARED_SMOKE_ENV_CREDENTIAL = Object.freeze(['GH_TOKEN', 'WE_GH_AUTH_TOKEN_HASH']);
// Probe-only enforcement, applied after runEnv. Operator-supplied Git configuration
// variables remain unlisted; these fixed values never widen the smoke environment.
export const SHARED_SMOKE_GIT_CONFIG_ENV = Object.freeze({ GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: devNull });
export const SHARED_SMOKE_FS_EXCLUDED = Object.freeze(['.vite']);
// Hashing and symlink validation share this list, including presence-only files.
export const SHARED_SMOKE_WALK_EXCLUDED = Object.freeze([
  ...SHARED_SMOKE_FS_EXCLUDED.map(path => Object.freeze({ path, kind: 'deps', presenceOnly: false })),
  Object.freeze({ path: '.snapshot-complete', kind: 'snapshot', presenceOnly: true }),
]);
export const SHARED_SMOKE_IGNORED_STATE = Object.freeze(['.conveyor', '.operations', 'node_modules']);
export const SHARED_SMOKE_PATH_HOST = Object.freeze(['/usr/bin', '/bin', '/usr/sbin', '/sbin', '/opt/homebrew/bin', '/opt/homebrew/sbin', '/usr/local/bin']);
export const SHARED_SMOKE_ENV_ALLOW = Object.freeze({
  USER: 'value', LOGNAME: 'value', HOME: 'value', TMPDIR: 'value', GIT_OPTIONAL_LOCKS: 'value', XPC_FLAGS: 'value',
  __CF_USER_TEXT_ENCODING: 'value', OSLogRateLimit: 'value', SSH_AUTH_SOCK: 'value', DEVELOPER_DIR: 'value',
  WE_DAEMON_MANAGED_CLONE: 'value', WE_DAEMON_REBUILD_AS_JOB: 'value', WE_DAEMON_RESTART_MIN_INTERVAL_MS: 'value',
  WE_GITHUB_APP_ID: 'value', WE_GITHUB_APP_INSTALLATION_ID: 'value', WE_GITHUB_APP_ROLE: 'value', WE_GH_AUTH_SOURCE: 'value',
  WE_GH_AUTH_INSTALLATION: 'value', LANE_POOL_CANONICAL_ORIGIN: 'value', LANE_POOL_ROOT: 'value', WE_DISPATCH_CWD_ROOT: 'value',
  WE_DAEMON_SMOKE_STATE_DIR: 'value', WE_GH_DAEMON_CALLER: 'pinned', XPC_SERVICE_NAME: 'pinned',
  SHELL: 'file', WE_GITHUB_APP_PRIVATE_KEY_PATH: 'file', WE_GITHUB_APP_KEY_DIR: 'dir',
  GH_TOKEN: 'credential', WE_GH_AUTH_TOKEN_HASH: 'credential', WE_SMOKE_LIVE_CLONE: 'location', WE_DAEMON_STATE_DIR: 'location', PATH: 'path',
});
export const SHARED_SMOKE_GIT_SECTIONS = Object.freeze(['core', 'remote', 'branch', 'extensions', 'gc', 'maintenance', 'user']);
export const SHARED_SMOKE_GIT_CORE_KEYS = Object.freeze(['repositoryformatversion', 'filemode', 'bare', 'logallrefupdates', 'ignorecase', 'precomposeunicode']);
export const SHARED_SMOKE_GIT_REMOTE_KEYS = Object.freeze(['url', 'pushurl', 'fetch', 'push', 'tagopt', 'prune', 'prunetags', 'mirror', 'skipdefaultupdate']);
export const SHARED_SMOKE_GIT_BRANCH_KEYS = Object.freeze(['remote', 'pushremote', 'merge', 'rebase']);
export const SHARED_SMOKE_GIT_EXTENSIONS_KEYS = Object.freeze(['worktreeconfig']);
export const SHARED_SMOKE_GIT_GC_KEYS = Object.freeze(['auto', 'autopacklimit', 'autodetach']);
export const SHARED_SMOKE_GIT_MAINTENANCE_KEYS = Object.freeze(['auto']);
export const SHARED_SMOKE_GIT_USER_KEYS = Object.freeze(['name', 'email']);
export const SHARED_SMOKE_GIT_VALUE_RULES = Object.freeze({ boolean: '^(true|false)$', format: '^[01]$', integer: '^(0|[1-9][0-9]*)$;max=2147483647',
  name: '^[A-Za-z0-9_-]+$', user: '^[A-Za-z0-9._@+-]+$', merge: '^refs/heads/[A-Za-z0-9_-]+$',
  url: 'https://host[/path] or git@host:path;host=[A-Za-z0-9._-]+,not-leading-dot-or-dash;path=[A-Za-z0-9._/-]+,not-leading-dash',
  refspec: '\\+?refs/[A-Za-z0-9._/*-]+:refs/[A-Za-z0-9._/*-]+;zero-or-one-star-per-side;no-..-//-@{-or-dot-components',
  tagopt: '--tags|--no-tags', branchRemote: 'name|.' });
const gitKeys = Object.freeze({ core: SHARED_SMOKE_GIT_CORE_KEYS, remote: SHARED_SMOKE_GIT_REMOTE_KEYS, branch: SHARED_SMOKE_GIT_BRANCH_KEYS,
  extensions: SHARED_SMOKE_GIT_EXTENSIONS_KEYS, gc: SHARED_SMOKE_GIT_GC_KEYS, maintenance: SHARED_SMOKE_GIT_MAINTENANCE_KEYS, user: SHARED_SMOKE_GIT_USER_KEYS });
const digest = v => createHash('sha256').update(v).digest('hex'), pack = v => digest(JSON.stringify(v));
const hex = (v, n) => typeof v === 'string' && new RegExp(`^[a-f0-9]{${n}}$`).test(v);
const fail = (reason, name) => { throw Object.assign(new Error(reason), { reason, ...(name ? { inputName: name } : {}) }); };
const inside = (root, p) => { const r = relative(root, p); return r === '' || (!r.startsWith(`..${sep}`) && r !== '..' && !isAbsolute(r)); };
const maybe = fn => { try { return fn(); } catch (e) { if (e.code === 'ENOENT') return undefined; throw e; } };
const notice = (o, name, data = {}) => { o.alert?.(name, data); o.log?.(`daemon-rebuild: ${name} ${JSON.stringify(data)}`); };
const absolute = p => typeof p === 'string' && isAbsolute(p);
const utf8 = (b, reason) => { try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { fail(reason); } };
export function sharedRunEnv(env) { const out = { ...env, ...SHARED_SMOKE_ENV_PINNED }; for (const k of SHARED_SMOKE_ENV_DELETED) delete out[k]; return out; }
const identityGitEnvironments = new WeakMap();
/** Inject a raw child runner `run(command, argv, options)` with a complete options.env.
 * Do not pass an already-bound makeGit runner: its inherited base cannot be removed.
 * Only this constructor's ports carry evidence of their complete environment.
 */
export function sharedSmokeGit({ run, runEnv }) {
  if (typeof run !== 'function' || !runEnv || typeof runEnv !== 'object') fail('identity-git-env-unbound');
  const env = Object.freeze({ ...runEnv, ...REBUILD_IDENTITY_ENV, ...SHARED_SMOKE_GIT_CONFIG_ENV });
  const port = Object.freeze({ run, env });
  identityGitEnvironments.set(port, env); return port;
}

/** Fixed accounting primitive, shared by every identity read. No caller-selected limits. */
export function sharedSmokeBudget(now = Date.now) {
  const started = now(); let bytes = 0, entries = 0;
  const check = () => {
    const t = now(); if (!Number.isFinite(started) || !Number.isFinite(t) || t < started || t - started > 120000) fail('key-timeout: run full smoke; inspect hashing cost');
    if (bytes > 8 * 1024 ** 3 || entries > 500000) fail('key-size-limit: run full smoke; inspect oversized input');
  };
  return Object.freeze({ check, entry() { entries++; check(); },
    consume(n) { if (!Number.isSafeInteger(n) || n < 0) fail('key-size-limit: run full smoke; inspect oversized input'); bytes += n; check(); },
    remaining() { check(); return 8 * 1024 ** 3 - bytes; }, entriesLeft() { check(); return 500000 - entries; } });
}

// Validate every result; command execution stays visible at each literal port site.
function checkedOutput(r, check) {
  check(); if (r?.status !== 0 || r.error || typeof r.stdout !== 'string' || Buffer.byteLength(r.stdout) > 64 * 1024 ** 2) fail('git-unreadable');
  return r.stdout;
}
function nul(s) { if (s && !s.endsWith('\0')) fail('git-list-malformed'); return s ? s.slice(0, -1).split('\0') : []; }
function validUrl(v) {
  const m = v.match(/^(?:https:\/\/([A-Za-z0-9._-]+)(?:\/([A-Za-z0-9._/-]+))?|git@([A-Za-z0-9._-]+):([A-Za-z0-9._/-]+))$/);
  return !!m && !/^[.-]/.test(m[1] ?? m[3]) && !(m[2] ?? m[4] ?? '').startsWith('-');
}
function validRefspec(v) {
  if (!/^\+?refs\/[A-Za-z0-9._/*-]+:refs\/[A-Za-z0-9._/*-]+$/.test(v) || /\.\.|\/\/|@\{/.test(v)) return false;
  const sides = v.replace(/^\+/, '').split(':'), stars = sides.map(s => (s.match(/\*/g) ?? []).length);
  return stars[0] === stars[1] && stars[0] <= 1 && sides.every(s => s.split('/').every(c => !c.startsWith('.') && !c.endsWith('.')));
}
function configValues(section, key, v) {
  const bool = /^(true|false)$/.test(v), name = /^[A-Za-z0-9_-]+$/.test(v);
  if (section === 'core') return key === 'repositoryformatversion' ? /^[01]$/.test(v) : bool;
  if (section === 'remote') {
    if (['url', 'pushurl'].includes(key)) return validUrl(v);
    if (['fetch', 'push'].includes(key)) return validRefspec(v);
    if (key === 'tagopt') return ['--tags', '--no-tags'].includes(v);
    return bool;
  }
  if (section === 'branch') return ['remote', 'pushremote'].includes(key) ? name || v === '.' : key === 'merge' ? /^refs\/heads\/[A-Za-z0-9_-]+$/.test(v) : bool;
  if (section === 'gc' && key !== 'autodetach') return /^(0|[1-9][0-9]*)$/.test(v) && Number(v) <= 2147483647;
  return section === 'user' ? /^[A-Za-z0-9._@+-]+$/.test(v) : bool;
}
function config(b) {
  const text = utf8(b, 'git-config-unlisted'); if (text.includes('\0')) fail('git-config-unlisted');
  let section, subsection, worktree = false; const seen = new Set();
  for (const line of text.split(/\r?\n/)) {
    if (/^[\t ]*(?:[#;].*)?$/.test(line)) continue;
    const h = line.match(/^[\t ]*\[([A-Za-z]+)(?: "([A-Za-z0-9_-]+)")?\][\t ]*$/);
    if (h) { section = h[1].toLowerCase(); subsection = h[2];
      if (!SHARED_SMOKE_GIT_SECTIONS.includes(section) || (['remote', 'branch'].includes(section) !== (subsection !== undefined))) fail('git-config-unlisted');
      continue;
    }
    const m = line.match(/^[\t ]*([A-Za-z][A-Za-z0-9]*)[\t ]*=[\t ]*([!-~]+?)[\t ]*$/);
    if (!m || !section || /["'\\#;]/.test(m[2])) fail('git-config-unlisted');
    const key = m[1].toLowerCase(), value = m[2], id = JSON.stringify([section, subsection, key]);
    if (!gitKeys[section].includes(key) || seen.has(id) || !configValues(section, key, value)) fail('git-config-unlisted');
    seen.add(id); if (section === 'extensions' && key === 'worktreeconfig' && value === 'true') worktree = true;
  }
  return worktree;
}

/** All reads, including metadata/config/runtime reads, share fixed time/entry/byte bounds.
 * Files are sized before opening and read in bounded chunks, with a one-byte growth probe.
 * Ports for OS/runtime/paths are explicit so unit fixtures never inspect the host.
 */
export function sharedSmokeIdentity(o) {
  const { git, sha, root, candidatePath, runEnv, runningRoot = RUNNING_ROOT, fs = FS, now = Date.now,
    operatorOverrides = operatorOverridesPath, operatorPreferences = env => join(env.HOME, '.claude', 'platform-preferences.json'), nodeVersion = process.version,
    execPath = process.execPath, osRelease = release, osVersion = version, tempDir = tmpdir, renderShim = renderGhShimScript } = o;
  let budget;
  const check = () => budget.check();
  const stat = p => { check(); return maybe(() => fs.lstatSync(p)); };
  const count = () => budget.entry();
  const read = (p, max = 8 * 1024 ** 3, consume) => {
    let fd; const chunks = []; let size = 0;
    try {
      count(); const st = fs.lstatSync(p), remaining = Math.min(max, budget.remaining());
      if (!st.isFile()) fail('filesystem-type');
      if (!Number.isSafeInteger(st.size) || st.size < 0 || st.size > remaining) fail('key-size-limit: run full smoke; inspect oversized input');
      // The pathname can be swapped after lstat; never wait for a FIFO writer or
      // follow a replacement symlink before validating the opened descriptor.
      fd = fs.openSync(p, FS.constants.O_RDONLY | FS.constants.O_NONBLOCK | FS.constants.O_NOFOLLOW); const opened = fs.fstatSync(fd);
      if (!opened.isFile() || opened.size !== st.size || opened.dev !== st.dev || opened.ino !== st.ino) fail('file-changed');
      const chunk = Buffer.alloc(Math.min(1024 * 1024, st.size + 1));
      for (;;) {
        check(); const n = fs.readSync(fd, chunk, 0, Math.min(chunk.length, st.size - size + 1), null);
        if (!Number.isInteger(n) || n < 0 || n > chunk.length) fail('file-changed');
        if (!n) break; size += n; budget.consume(n); if (size > st.size) fail('file-changed');
        if (consume) consume(chunk.subarray(0, n)); else chunks.push(Buffer.from(chunk.subarray(0, n)));
      }
      if (size !== st.size) fail('file-changed'); const after = fs.fstatSync(fd);
      if (after.size !== st.size || after.mode !== st.mode || after.mtimeMs !== st.mtimeMs) fail('file-changed');
      return consume ? size : Buffer.concat(chunks, size);
    } catch (e) { throw Object.assign(e, { inputName: p }); }
    finally { if (fd !== undefined) fs.closeSync(fd); }
  };
  const fileHash = p => { const h = createHash('sha256'); read(p, undefined, b => h.update(b)); return h.digest('hex'); };
  const dirs = new Map(), stores = new Map(), prefixes = new Map(), hostPrefixes = new Map(), prefixInputs = new Set(), boundHarness = new Set();
  const walk = (dir, kind = 'deps') => {
    const real = fs.realpathSync(dir), h = createHash('sha256');
    const visit = (rel, depth) => {
      const excluded = SHARED_SMOKE_WALK_EXCLUDED.find(entry => entry.kind === kind && entry.path === rel);
      if (excluded && !excluded.presenceOnly) return;
      count(); if (depth > 128) fail('key-depth-limit: run full smoke; inspect nested input');
      const p = join(real, rel), st = fs.lstatSync(p);
      const target = st.isSymbolicLink() ? fs.realpathSync(p) : undefined;
      if (target !== undefined && SHARED_SMOKE_WALK_EXCLUDED.some(entry => inside(join(real, entry.path), target))) fail('deps-symlink-unbound');
      if (excluded) { if (!st.isFile()) fail('harness-unknown'); h.update(`P\0${rel}\0`); }
      else if (kind === 'snapshot' && rel === 'node_modules') {
        if (!st.isSymbolicLink()) fail('snapshot-deps-mismatch'); h.update(`S\0node_modules\0${deps(p)}\0`);
      } else if (st.isSymbolicLink()) {
        if (!inside(real, target)) fail('deps-symlink-unbound');
        h.update(`L\0${rel}\0${fs.readlinkSync(p)}\0`);
      } else if (st.isDirectory()) {
        h.update(`D\0${rel}\0`); const names = fs.readdirSync(p).sort();
        if (names.length > budget.entriesLeft()) fail('key-size-limit: run full smoke; inspect oversized input');
        for (const name of names) {
          if (!name || name === '.' || name === '..' || name.includes('/')) fail('filesystem-type');
          visit(rel ? `${rel}/${name}` : name, depth + 1);
        }
      } else if (st.isFile()) {
        h.update(`F\0${rel}\0${st.mode & 0o111}\0${st.size}\0`); read(p, undefined, b => h.update(b));
        if (kind === 'snapshot') boundHarness.add(fs.realpathSync(p));
      } else fail('filesystem-type');
    };
    visit('', 0); return h.digest('hex');
  };
  const deps = p => {
    if (!stat(p)) return 'absent'; const real = fs.realpathSync(p);
    if (!fs.lstatSync(real).isDirectory()) fail('deps-not-directory');
    if (!stores.has(real)) stores.set(real, walk(real)); return stores.get(real);
  };
  const checkAncestors = p => {
    for (const start of new Set([resolve(p), fs.realpathSync(p)])) {
      let parent = dirname(start);
      for (let depth = 0; ; depth++) {
        check(); if (depth > 256) fail('deps-ancestor'); const module = join(parent, 'node_modules');
        if (stat(module) && !stores.has(fs.realpathSync(module))) fail('deps-ancestor');
        if (dirname(parent) === parent) break; parent = dirname(parent);
      }
    }
  };
  const discover = dir => {
    const dot = join(dir, '.git'), st = stat(dot); if (!st) return undefined;
    let gitDir;
    if (st.isDirectory()) gitDir = fs.realpathSync(dot);
    else if (st.isFile()) {
      const m = utf8(read(dot, 65536), 'git-layout-unbound').match(/^gitdir: ([^\r\n\0]+)\n?$/);
      if (!m) fail('git-layout-unbound'); gitDir = fs.realpathSync(resolve(dir, m[1]));
    } else fail('git-layout-unbound');
    if (!fs.lstatSync(gitDir).isDirectory()) fail('git-layout-unbound');
    const commonFile = join(gitDir, 'commondir'); let commonDir = gitDir;
    if (stat(commonFile)) { const m = utf8(read(commonFile, 65536), 'git-layout-unbound').match(/^([^\r\n\0]+)\n?$/);
      if (!m) fail('git-layout-unbound'); commonDir = fs.realpathSync(resolve(gitDir, m[1])); }
    if (!fs.lstatSync(commonDir).isDirectory()) fail('git-layout-unbound');
    return { gitDir, commonDir };
  };
  const preflight = dir => {
    const layout = discover(dir); if (!layout) fail('git-layout-unbound');
    let worktree = false; const records = [];
    for (const d of new Set([layout.commonDir, layout.gitDir])) {
      const files = [];
      for (const name of ['config', 'config.worktree']) {
        const p = join(d, name), st = stat(p);
        if (!st) { if (name === 'config' && d === layout.commonDir) fail('git-config-unlisted'); files.push([name, 'absent']); continue; }
        if (!st.isFile()) fail('git-config-unlisted'); const b = read(p, 4 * 1024 ** 2);
        worktree = config(b) || worktree; files.push([name, digest(b)]);
      }
      const hooks = join(d, 'hooks'), st = stat(hooks);
      if (!st) files.push(['hooks', 'absent']);
      else {
        if (!st.isDirectory()) fail('git-hooks-unbound'); const names = fs.readdirSync(hooks).sort(); if (names.length > budget.entriesLeft()) fail('key-size-limit: run full smoke; inspect oversized input');
        const hooksBound = names.map(name => { count(); const p = join(hooks, name), entry = fs.lstatSync(p);
          if (!entry.isFile()) fail('git-hooks-unbound'); if (entry.mode & 0o111) fail('hook-executable-unbound'); return [name, fileHash(p), entry.mode & 0o111]; });
        files.push(['hooks', hooksBound]);
      }
      records.push(files);
    }
    const replaces = join(layout.commonDir, 'refs/replace'), replaceStat = stat(replaces);
    if (replaceStat && (!replaceStat.isDirectory() || fs.readdirSync(replaces).length)) fail('git-replace-unbound');
    const packed = join(layout.commonDir, 'packed-refs');
    if (stat(packed)) {
      const text = utf8(read(packed, 64 * 1024 ** 2), 'git-replace-unbound'); let previous = false;
      for (const line of text.split('\n')) {
        if (!line || /^# pack-refs with: [A-Za-z -]+$/.test(line)) { previous = false; continue; }
        if (/^\^[a-f0-9]{40}$/.test(line) && previous) { previous = false; continue; }
        if (!/^[a-f0-9]{40} refs\/[A-Za-z0-9._/-]+$/.test(line) || line.includes(' refs/replace/') || /\.\.|\/\//.test(line)) fail('git-replace-unbound');
        previous = true;
      }
    }
    dirs.set(dir, { ...layout, records }); return worktree;
  };
  const port = git;
  const rev = (dir, value) => {
    check();
    const s = checkedOutput(port.run('git', ['--no-replace-objects', '-C', dir, 'rev-parse', '--verify', '--end-of-options', value],
      { env: port.env, encoding: 'utf8', timeout: 10000, killSignal: 'SIGKILL', maxBuffer: 64 * 1024 ** 2 }), check).trim();
    if (!hex(s, 40)) fail('git-tree-malformed'); return s;
  };
  const checkout = (dir, kind) => {
    check();
    // Config can change after preflight; status must never execute its fsmonitor helper.
    const status = nul(checkedOutput(port.run('git', ['--no-replace-objects', '-C', dir, '-c', 'core.fsmonitor=false', 'status', '--porcelain=v1', '-z', '--untracked-files=all', '--ignored=matching'],
      { env: port.env, encoding: 'utf8', timeout: 10000, killSignal: 'SIGKILL', maxBuffer: 64 * 1024 ** 2 }), check));
    if (status.some(s => kind === 'candidate' ? s !== '!! node_modules' : !SHARED_SMOKE_IGNORED_STATE.some(n => s === `!! ${n}` || s === `!! ${n}/`))) fail(`${kind}-dirty`);
    check();
    const flags = nul(checkedOutput(port.run('git', ['--no-replace-objects', '-C', dir, 'ls-files', '-v', '-z'],
      { env: port.env, encoding: 'utf8', timeout: 10000, killSignal: 'SIGKILL', maxBuffer: 64 * 1024 ** 2 }), check));
    if (flags.some(row => !/^H [\s\S]+$/.test(row))) fail(`${kind}-index-flags`);
    check();
    const rows = nul(checkedOutput(port.run('git', ['--no-replace-objects', '-C', dir, 'ls-tree', '-r', '-z', '--full-tree', 'HEAD'],
      { env: port.env, encoding: 'utf8', timeout: 10000, killSignal: 'SIGKILL', maxBuffer: 64 * 1024 ** 2 }), check)), seen = new Set();
    for (const row of rows) {
      count(); const m = row.match(/^(100644|100755) blob ([a-f0-9]{40})\t([\s\S]+)$/);
      if (!m) fail(`${kind}-tracked-type`); const [, mode, oid, rel] = m;
      if (isAbsolute(rel) || rel.split('/').some(p => !p || p === '.' || p === '..') || seen.has(rel)) fail('tracked-list-malformed');
      seen.add(rel); const p = join(dir, rel), st = fs.lstatSync(p);
      if (!st.isFile() || !inside(fs.realpathSync(dir), fs.realpathSync(dirname(p)))) fail(`${kind}-tracked-type`);
      const actualMode = st.mode & 0o111 ? '100755' : '100644';
      const h = createHash('sha1').update(`blob ${st.size}\0`); read(p, undefined, b => h.update(b));
      if (h.digest('hex') !== oid || mode !== actualMode) fail(kind === 'harness' ? 'harness-dirty' : 'candidate-bytes-mismatch');
      if (kind === 'harness') boundHarness.add(fs.realpathSync(p));
    }
    if (flags.length !== seen.size || flags.some(row => !seen.has(row.slice(2)))) fail(`${kind}-index-flags`);
    return rev(dir, 'HEAD^{tree}');
  };
  try {
    budget = sharedSmokeBudget(now); check();
    if (!runEnv || typeof runEnv !== 'object' || Array.isArray(runEnv)) fail('env-unlisted');
    const portEnv = identityGitEnvironments.get(git), expectedEnv = { ...runEnv, ...REBUILD_IDENTITY_ENV, ...SHARED_SMOKE_GIT_CONFIG_ENV };
    if (!portEnv || Object.keys(portEnv).length !== Object.keys(expectedEnv).length
      || Object.entries(expectedEnv).some(([name, value]) => portEnv[name] !== value)) fail('identity-git-env-unbound');
    for (const name of Object.keys(runEnv)) {
      // S2 owns this fixed enforcement value, never an operator-selected Git option.
      if (name === 'GIT_NO_REPLACE_OBJECTS' && runEnv[name] === '1') continue;
      if (!Object.hasOwn(SHARED_SMOKE_ENV_ALLOW, name)) fail('env-unlisted', name);
    }
    for (const [name, value] of Object.entries(SHARED_SMOKE_ENV_PINNED)) if (runEnv[name] !== value) fail('env-pin-mismatch', name);
    if (!absolute(runEnv.HOME)) fail('env-location-unbound', 'HOME');
    const envParts = [];
    for (const name of Object.keys(runEnv).sort()) {
      const v = runEnv[name], kind = SHARED_SMOKE_ENV_ALLOW[name];
      if (name === 'GIT_NO_REPLACE_OBJECTS') continue;
      if (kind === 'location') {
        if (!absolute(v)) fail('env-location-unbound', name); const real = fs.realpathSync(v);
        if (name === 'WE_SMOKE_LIVE_CLONE' ? real !== fs.realpathSync(root) : !inside(fs.realpathSync(tempDir()), real)) fail('env-location-unbound', name);
        envParts.push([name, 'present']);
      } else if (kind === 'file') {
        if (!absolute(v) || !stat(v)?.isFile() || fs.lstatSync(v).size > 4 * 1024 ** 2) fail('env-file-unbound', name);
        envParts.push([name, v, fileHash(v)]);
      } else if (kind === 'dir') {
        if (!absolute(v) || !stat(v)?.isDirectory()) fail('env-dir-unbound', name);
        const names = fs.readdirSync(v).sort(); if (names.length > budget.entriesLeft()) fail('key-size-limit: run full smoke; inspect oversized input');
        const list = names.map(n => { const p = join(v, n), st = fs.lstatSync(p); if (!st.isFile() || st.size > 4 * 1024 ** 2) fail('env-dir-unbound', name); return [n, fileHash(p)]; });
        envParts.push([name, v, list]);
      } else if (kind !== 'credential' && kind !== 'path') { if (typeof v !== 'string') fail('env-value-invalid', name); envParts.push([name, v]); }
    }
    for (const name of SHARED_SMOKE_ENV_CREDENTIAL) {
      if (!Object.hasOwn(runEnv, name)) { envParts.push([name, 'absent']); continue; }
      const v = runEnv[name], refresh = o.refresh; if (typeof v !== 'string') fail('env-value-invalid', name);
      const minted = refresh?.applied === true && typeof refresh.after?.[name] === 'string' && refresh.after[name] !== ''
        && refresh.after[name] !== refresh.before?.[name] && refresh.after[name] === v;
      envParts.push(minted ? [name, 'minted'] : [name, 'value', digest(v)]);
    }
    const env = pack(envParts);
    for (const name of ['.node_modules', '.node_libraries']) if (stat(join(runEnv.HOME, name))) fail('deps-global-folder');
    if (!hex(sha, 40) || ![root, candidatePath, runningRoot, execPath].every(absolute)) fail('identity-input-unbound');
    let worktree = preflight(root); worktree = preflight(candidatePath) || worktree;
    const harnessGit = discover(runningRoot);
    if (harnessGit) worktree = preflight(runningRoot) || worktree;
    if (worktree && !stat(join(dirs.get(candidatePath).gitDir, 'config.worktree'))) fail('git-config-unlisted');
    const path = typeof runEnv.PATH === 'string' ? runEnv.PATH.split(':') : [];
    if (!path.length || path.some(p => !absolute(p))) fail('runtime-path-relative');
    if (path.some(p => p !== posix.normalize(p) || p.endsWith('/'))) fail('runtime-path-unlisted');
    const hostReal = new Set(SHARED_SMOKE_PATH_HOST.map(p => maybe(() => fs.realpathSync(p))).filter(Boolean));
    const matches = ['node', 'git', 'gh'].map(name => {
      for (const dir of path) {
        check(); const p = join(dir, name), st = maybe(() => fs.statSync(p));
        if (!st?.isFile() || !(st.mode & 0o111)) continue;
        try { fs.accessSync(p, FS.constants.X_OK); } catch (e) { if (e.code === 'EACCES') continue; throw e; }
        return { name, dir, real: fs.realpathSync(p) };
      }
      fail('runtime-missing');
    });
    const native = p => {
      const h = createHash('sha256'); let magic;
      read(p, undefined, b => { if (magic === undefined) magic = b.subarray(0, 4).toString('hex'); h.update(b); });
      if (!['cffaedfe', 'cafebabe', '7f454c46'].includes(magic)) fail('runtime-script'); return h.digest('hex');
    };
    const nodeDir = matches[0].dir;
    if (!SHARED_SMOKE_PATH_HOST.includes(nodeDir) && hostReal.has(fs.realpathSync(nodeDir))) fail('runtime-path-unlisted');
    const prefix = (dir, host) => {
      if (host) {
        const p = dirname(dir);
        let st;
        try { st = stat(join(p, 'lib/node')); } catch { fail('deps-global-folder'); }
        if (st) fail('deps-global-folder');
        hostPrefixes.set(p, 'absent'); return;
      }
      prefixInputs.add(dirname(dir));
      const real = fs.realpathSync(dirname(dir)); if (['/', '/usr', '/usr/local', '/opt/homebrew'].includes(real)) fail('runtime-path-unlisted');
      if (!prefixes.has(real)) prefixes.set(real, walk(real));
    };
    prefix(nodeDir, SHARED_SMOKE_PATH_HOST.includes(nodeDir));
    const realExec = fs.realpathSync(execPath), execDir = dirname(realExec), literalExecDir = dirname(execPath);
    if (SHARED_SMOKE_PATH_HOST.includes(literalExecDir) || hostReal.has(literalExecDir)) prefix(literalExecDir, true);
    prefix(execDir, hostReal.has(execDir));
    const runtimes = [], shimDirs = new Set();
    for (const m of matches) {
      if (m.name !== 'gh') { runtimes.push([m.name, m.dir, m.real, native(m.real)]); continue; }
      const b = read(m.real);
      if (['cffaedfe', 'cafebabe', '7f454c46'].includes(b.subarray(0, 4).toString('hex'))) { runtimes.push([m.name, m.dir, m.real, digest(b)]); continue; }
      const text = utf8(b, 'runtime-shim-layout'), values = {};
      for (const name of ['REAL_GH', 'CACHE_PATH', 'GH_THROTTLE_CLI', 'APP_REFRESH_CLI', 'ROLE_IDENTITIES', 'CALLER_ROLES', 'PERSONAL_FALLBACK_POLICY', 'REAL_GH_THROTTLE_CLI']) {
        const lines = text.split('\n').filter(s => s.startsWith(`const ${name} = `));
        if (lines.length !== 1) fail('runtime-shim-layout'); const line = lines[0].match(new RegExp(`^const ${name} = (.+);$`));
        if (!line) fail('runtime-shim-layout'); try { values[name] = JSON.parse(line[1]); } catch { fail('runtime-shim-layout'); }
      }
      for (const name of ['REAL_GH', 'GH_THROTTLE_CLI', 'APP_REFRESH_CLI', 'REAL_GH_THROTTLE_CLI']) if (!absolute(values[name])) fail('runtime-target-unbound');
      const rendered = renderShim({ realGhPath: values.REAL_GH, cachePath: values.CACHE_PATH, ghThrottleCliPath: values.GH_THROTTLE_CLI,
        refreshCliPath: values.APP_REFRESH_CLI, roleTable: values.ROLE_IDENTITIES, callerRoles: values.CALLER_ROLES, personalFallbackPolicy: values.PERSONAL_FALLBACK_POLICY });
      if (!b.equals(Buffer.from(rendered))) fail('runtime-shim-mismatch');
      const targets = ['GH_THROTTLE_CLI', 'APP_REFRESH_CLI', 'REAL_GH_THROTTLE_CLI'].map(name => {
        const p = values[name], real = fs.realpathSync(p);
        const rel = relative(fs.realpathSync(runningRoot), real);
        if (!fs.lstatSync(real).isFile() || ['.operations', '.conveyor', 'node_modules', '.snapshot-complete'].includes(rel.split(sep)[0])) fail('runtime-target-unbound');
        return [name, p, real];
      });
      const realGh = fs.realpathSync(values.REAL_GH);
      runtimes.push(['gh-shim', values.REAL_GH, realGh, native(realGh), targets, values.ROLE_IDENTITIES, values.CALLER_ROLES, values.PERSONAL_FALLBACK_POLICY]);
      if (JSON.stringify(fs.readdirSync(m.dir).sort()) !== '["gh"]') fail('runtime-path-unlisted'); shimDirs.add(m.dir);
    }
    if (path.some(p => !SHARED_SMOKE_PATH_HOST.includes(p) && p !== nodeDir && !shimDirs.has(p))) fail('runtime-path-unlisted');
    const gitMatch = matches[1]; let developerGit = 'absent';
    const hostConfigPaths = [join(runEnv.HOME, '.gitconfig'), join(runEnv.HOME, '.config/git/config'), '/etc/gitconfig',
      join(dirname(dirname(gitMatch.real)), 'etc/gitconfig')];
    if (gitMatch.real === '/usr/bin/git') {
      if (!absolute(runEnv.DEVELOPER_DIR)) fail('runtime-developer-unbound');
      developerGit = native(join(runEnv.DEVELOPER_DIR, 'usr/bin/git'));
      hostConfigPaths.push(join(runEnv.DEVELOPER_DIR, 'usr/share/git-core/gitconfig'));
    }
    const hostConfigs = [...new Set(hostConfigPaths)].map(p => {
      const st = stat(p); if (!st) return [p, 'absent'];
      if (!st.isFile()) fail('git-config-unlisted'); const b = read(p, 4 * 1024 ** 2);
      config(b); return [p, digest(b)];
    });
    for (const [dir, layout] of dirs) {
      check();
      const common = checkedOutput(port.run('git', ['--no-replace-objects', '-C', dir, 'rev-parse', '--git-common-dir'],
        { env: port.env, encoding: 'utf8', timeout: 10000, killSignal: 'SIGKILL', maxBuffer: 64 * 1024 ** 2 }), check);
      if (!/^[^\r\n\0]+\n?$/.test(common) || fs.realpathSync(resolve(dir, common.trim())) !== layout.commonDir) fail('git-layout-mismatch');
      check();
      const local = checkedOutput(port.run('git', ['--no-replace-objects', '-C', dir, 'rev-parse', '--git-dir'],
        { env: port.env, encoding: 'utf8', timeout: 10000, killSignal: 'SIGKILL', maxBuffer: 64 * 1024 ** 2 }), check);
      if (!/^[^\r\n\0]+\n?$/.test(local) || fs.realpathSync(resolve(dir, local.trim())) !== layout.gitDir) fail('git-layout-mismatch');
    }
    const tree = rev(root, `${sha}^{tree}`); if (checkout(candidatePath, 'candidate') !== tree) fail('candidate-tree-mismatch');
    const ownerDeps = join(root, 'node_modules'), candidateDeps = join(candidatePath, 'node_modules');
    if (stat(ownerDeps) || stat(candidateDeps)) {
      if (!stat(ownerDeps) || !stat(candidateDeps)?.isSymbolicLink() || fs.realpathSync(ownerDeps) !== fs.realpathSync(candidateDeps)) fail('candidate-deps-mismatch');
    }
    const depsParts = [deps(ownerDeps)];
    if (fs.realpathSync(root) !== fs.realpathSync(runningRoot)) depsParts.push(deps(join(runningRoot, 'node_modules')));
    let harness;
    if (harnessGit) harness = pack(['git', checkout(runningRoot, 'harness')]);
    else {
      if (!/\/\.snapshots\/code\/[a-f0-9]{40}$/.test(fs.realpathSync(runningRoot)) || !stat(join(runningRoot, '.snapshot-complete'))?.isFile()) fail('harness-unknown');
      harness = pack(['snapshot', walk(runningRoot, 'snapshot')]);
    }
    const settings = dir => stat(dir) ? walk(dir, 'settings') : 'absent';
    const external = p => stat(p) ? fileHash(p) : 'absent';
    const files = pack([settings(join(candidatePath, 'scripts/settings')), settings(join(runningRoot, 'scripts/settings')),
      external(operatorOverrides()), external(operatorPreferences(runEnv)), [...dirs.values()].map(d => d.records), hostConfigs]);
    for (const runtime of runtimes) if (runtime[0] === 'gh-shim') for (const target of runtime[4]) {
      if (!boundHarness.has(target[2])) fail('runtime-target-unbound');
    }
    check();
    const gitVersion = checkedOutput(port.run('git', ['--no-replace-objects', '-C', root, 'version'],
      { env: port.env, encoding: 'utf8', timeout: 10000, killSignal: 'SIGKILL', maxBuffer: 64 * 1024 ** 2 }), check);
    for (const p of [root, candidatePath, runningRoot, ...stores.keys(), ...prefixInputs, ...prefixes.keys()]) checkAncestors(p);
    const depsDigest = pack([depsParts, [...prefixes].sort(([a], [b]) => a.localeCompare(b)), [...hostPrefixes].sort(([a], [b]) => a.localeCompare(b))]);
    const releaseValue = osRelease(), versionValue = osVersion();
    if (![nodeVersion, releaseValue, versionValue].every(v => typeof v === 'string' && v.length)) fail('runtime-unreadable');
    const runtime = pack([nodeVersion, native(realExec), releaseValue, versionValue, path.map(p => shimDirs.has(p) ? '<gh-shim>' : p), runtimes, gitVersion, developerGit]);
    check(); const components = { tree: digest(tree), harness, deps: depsDigest, env, files, runtime };
    return { key: pack(['smoke-shared/2', tree, harness, depsDigest, env, files, runtime]), sha, tree, components };
  } catch (e) {
    notice(o, 'smoke-shared-off', { reason: e.reason ?? 'identity-unreadable: run full smoke; inspect inputs', ...(e.inputName ? { names: [e.inputName] } : {}) });
    return null;
  }
}
const validIdentity = i => i && hex(i.key, 64) && hex(i.sha, 40) && hex(i.tree, 40) && Object.keys(i.components ?? {}).length === 6 && ['tree', 'harness', 'deps', 'env', 'files', 'runtime'].every(k => hex(i.components?.[k], 64)) && i.components.tree === digest(i.tree) && i.key === pack(['smoke-shared/2', i.tree, ...['harness', 'deps', 'env', 'files', 'runtime'].map(k => i.components[k])]);
const storeDir = o => join(o.stateDir ?? o.env?.WE_DAEMON_SMOKE_STATE_DIR ?? join(homedir(), '.claude/daemon-self-sync-state'), 'smoke-shared');
/** The caller supplies live tree resolution; unavailable evidence is always a miss. */
export function readSharedPass(o) {
  const fs = o.fs ?? FS; let fd;
  try {
    const { identity: i, now = Date.now, passTtlMs, reuseHours, treeOf } = o; if (!validIdentity(i) || !Number.isFinite(passTtlMs) || !Number.isFinite(reuseHours)) return null;
    const p = join(storeDir(o), `${i.key}.pass.json`), before = fs.lstatSync(p); if (!before.isFile()) return null;
    // A pathname may become a FIFO after lstat. Open without blocking or following
    // links, then bind the type and size checks to the descriptor we actually read.
    fd = fs.openSync(p, FS.constants.O_RDONLY | FS.constants.O_NOFOLLOW | FS.constants.O_NONBLOCK);
    const st = fs.fstatSync(fd);
    if (!st.isFile() || st.dev !== before.dev || st.ino !== before.ino || !Number.isSafeInteger(st.size) || st.size < 0 || st.size > 65536) fail('record-invalid');
    const bytes = Buffer.alloc(65537); let size = 0;
    while (size < bytes.length) {
      const n = fs.readSync(fd, bytes, size, bytes.length - size, null);
      if (n === 0) break; size += n;
    }
    const after = fs.fstatSync(fd);
    if (size > 65536 || size !== st.size || after.size !== st.size || after.mtimeMs !== st.mtimeMs || after.ctimeMs !== st.ctimeMs) fail('record-invalid');
    const r = JSON.parse(bytes.subarray(0, size).toString('utf8')), age = now() - Date.parse(r.passedAt);
    return r.schema === 1 && r.key === i.key && hex(r.sha, 40) && r.tree === i.tree && treeOf(r.sha) === r.tree && validIdentity(r)
      && JSON.stringify(r.components) === JSON.stringify(i.components) && Number.isFinite(age) && age >= 0 && age < Math.min(passTtlMs, reuseHours * 3600000) ? r : null;
  } catch (e) { if (e.code !== 'ENOENT') notice(o, 'smoke-shared-store-miss', { reason: 'record-unreadable-or-invalid; run full smoke; inspect store' }); return null; }
  finally { if (fd !== undefined) fs.closeSync(fd); }
}
function atomic(fs, p, value, sync = false) {
  const tmp = join(dirname(p), `.${p.split(sep).at(-1)}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`); let fd;
  try { fd = fs.openSync(tmp, 'wx', 0o600); fs.writeFileSync(fd, JSON.stringify(value)); if (sync) fs.fsyncSync(fd); fs.closeSync(fd); fd = undefined; fs.renameSync(tmp, p); if (sync) { fd = fs.openSync(dirname(p), 'r'); fs.fsyncSync(fd); } }
  finally { if (fd !== undefined) fs.closeSync(fd); maybe(() => fs.unlinkSync(tmp)); }
}
export function publishSharedPass(o) {
  const { fs = FS, identity: i, result, canPublish, now = Date.now } = o;
  if (!validIdentity(i) || !canPublish || result?.verdict !== 'pass' || result.disabled || result.cached || canPublish(result) !== true) return false;
  try {
    const dir = storeDir(o); fs.mkdirSync(dir, { recursive: true });
    const r = { schema: 1, key: i.key, sha: i.sha, tree: i.tree, passedAt: new Date(now()).toISOString(), components: i.components,
      leader: { host: o.host ?? hostname(), pid: o.pid ?? process.pid, stateKey: o.stateKey }, timings: o.timings ?? { ms: 0, reconcileMs: 0, dispatchMs: 0 } };
    atomic(fs, join(dir, `${i.key}.pass.json`), r, true); notice(o, 'smoke-shared-published', { key: i.key });
    try { const names = fs.readdirSync(dir); if (names.length > 10000) notice(o, 'smoke-shared-prune-deferred', { reason: 'entry-limit; operator should prune aged records' });
      for (const name of names.slice(0, 10000)) { const p = join(dir, name), st = maybe(() => fs.lstatSync(p)); if (!st) continue; const age = now() - st.mtimeMs;
        // Only empty abandoned lock directories are disposable. Never recursively
        // remove quarantined ownership evidence, even when its mtime is old.
        if (/^[a-f0-9]{64}\.lock\.stale-[a-f0-9]{8}$/.test(name) && st.isDirectory() && age >= 86400000) maybe(() => fs.rmdirSync(p));
        // Atomic pass temporaries are regular files owned by this user. Prepared
        // lock directories and unrecognized names are evidence, never prune targets.
        const ownedFile = st.isFile() && typeof process.getuid === 'function' && st.uid === process.getuid();
        if (ownedFile && ((/^[a-f0-9]{64}\.pass\.json$/.test(name) && age >= 86400000)
          || (/^\.[a-f0-9]{64}\.pass\.json\.[1-9][0-9]*\.[a-f0-9]{8}\.tmp$/.test(name) && age >= 3600000))) maybe(() => fs.unlinkSync(p)); }
    } catch { notice(o, 'smoke-shared-prune-deferred', { reason: 'prune-unreadable; operator should inspect store' }); }
    return true;
  } catch (e) { notice(o, 'smoke-shared-store-error', { reason: 'publish-or-prune-failed: run full smoke; inspect store permissions and disk' }); return false; }
}
const ranges = { passTtlMs: [0, 86400000], followerMaxWaitMs: [0, 86400000], followerPollMs: [1000, 60000], ownRunMinMs: [0, 3000000], leaderHeartbeatMs: [1000, 300000], leaderStaleMs: [10000, 3600000] };
function eligibility(o, fs) {
  const s = o.settings, env = o.env; if (env?.WE_REBUILD_SMOKE_SHARED === '0' || s?.enabled === false) return 'disabled';
  if (!s || typeof s.enabled !== 'boolean' || Object.entries(ranges).some(([k, [a, b]]) => !Number.isInteger(s[k]) || s[k] < a || s[k] > b) || s.leaderHeartbeatMs * 3 > s.leaderStaleMs) return 'settings-invalid';
  if (o.reuseEnabled !== true || o.gateEnabled !== true || o.label != null || o.changedFiles !== null || env?.WE_DAEMON_MANAGED_CLONE !== '1') return 'ineligible';
  if (!Number.isFinite(o.deadline) || !Number.isFinite(o.reuseHours) || o.reuseHours < 0) return 'budget-or-reuse-unknown';
  try { const root = fs.realpathSync(o.root); if (!env.LANE_POOL_ROOT) return 'lane-root-unknown'; if (root.split(sep).some(x => /^lane-\d+$/.test(x)) || inside(fs.realpathSync(env.LANE_POOL_ROOT), root)) return 'lane'; } catch { return 'root-unreadable'; }
  return null;
}
/** run receives {reuseCode, role}; canPublish is S2's complete local-write predicate, never a default approval.
 * runEnvironment, when provided, must be the ordinary smoke runner with code-only reuse;
 * its full current result (including every environment refusal) is returned on cache hits.
 * Omitting that port runs full smoke even on a hit.
 */
export async function sharedSmoke(o) {
  const { fs = FS, now = Date.now, sleep = ms => new Promise(r => setTimeout(r, ms)), host = hostname(), pid = process.pid, settings: s } = o;
  const started = now(), reason = eligibility(o, fs), announce = (role, i, extra = {}) => { const data = { role, key: i?.key, components: i?.components, waitedMs: now() - started, ...extra }; o.log?.(`daemon-rebuild: smoke-shared ${JSON.stringify(data)}`); return data; };
  if (reason) { notice(o, 'smoke-shared-off', { reason }); return { ...announce('off'), reason, result: await o.run({ role: 'off', reuseCode: false }), published: false }; }
  const fresh = () => { try { return typeof o.identity === 'function' ? o.identity() : fail('identity-recompute-required'); } catch { notice(o, 'smoke-shared-off', { reason: 'identity-unreadable; run full smoke' }); return null; } }; let i = fresh();
  if (!validIdentity(i)) { notice(o, 'smoke-shared-off', { reason: 'identity-unavailable' }); return { ...announce('off'), reason: 'identity-unavailable', result: await o.run({ role: 'off', reuseCode: false }), published: false }; }
  let lock, token, timer, role = 'own', storeError = false; const opts = () => ({ ...o, fs, now, host, pid, identity: i, passTtlMs: s.passTtlMs, reuseHours: o.reuseHours ?? 12 });
  const ownerAt = path => {
    let fd;
    try {
      fd = fs.openSync(join(path, 'owner.json'), FS.constants.O_RDONLY | FS.constants.O_NOFOLLOW | FS.constants.O_NONBLOCK);
      const st = fs.fstatSync(fd);
      if (!st.isFile() || !Number.isSafeInteger(st.size) || st.size < 0 || st.size > 4096) fail('owner-invalid');
      const bytes = Buffer.alloc(4097); let size = 0;
      while (size < bytes.length) {
        const n = fs.readSync(fd, bytes, size, bytes.length - size, null);
        if (!Number.isInteger(n) || n < 0 || n > bytes.length - size) fail('owner-invalid');
        if (!n) break; size += n;
      }
      const after = fs.fstatSync(fd);
      if (size !== st.size || size > 4096 || after.size !== st.size || after.mtimeMs !== st.mtimeMs) fail('owner-invalid');
      const owner = JSON.parse(utf8(bytes.subarray(0, size), 'owner-invalid'));
      if (!owner || Array.isArray(owner) || Object.keys(owner).sort().join(',') !== 'heartbeatAt,host,pid,startedAt,stateKey,token'
        || !hex(owner.token, 32) || typeof owner.host !== 'string' || !owner.host.length
        || !Number.isInteger(owner.pid) || owner.pid <= 0 || typeof owner.stateKey !== 'string' || !owner.stateKey.length
        || !Number.isFinite(owner.startedAt) || !Number.isFinite(owner.heartbeatAt)) fail('owner-invalid');
      fs.closeSync(fd); fd = undefined;
      return owner;
    } catch (e) {
      if (e.code === 'ENOENT' && fd === undefined) return undefined;
      notice(o, 'smoke-shared-lock-held', { reason: 'owner-unreadable-or-invalid; wait bounded then run own' }); return null;
    } finally { if (fd !== undefined) fs.closeSync(fd); }
  };
  // Every cooperating acquisition, reclamation, heartbeat and release holds this mutex.
  // Never steal it by age: a crashed mutation forces bounded own-smoke fallback until
  // an operator verifies no writer remains and removes the abandoned .guard directory.
  const guarded = action => {
    const guard = `${lock}.guard`;
    try { fs.mkdirSync(guard); } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      notice(o, 'smoke-shared-lock-held', { reason: 'mutation-held; run own at bound; operator may inspect abandoned guard' });
      return false;
    }
    try { return action(); } finally { fs.rmdirSync(guard); }
  };
  const observation = path => {
    const st = fs.lstatSync(path);
    if (!st.isDirectory() || st.isSymbolicLink()) fail('lock-type');
    return { dev: st.dev, ino: st.ino, owner: ownerAt(path) };
  };
  const sameOwner = (a, b) => a.dev === b.dev && a.ino === b.ino && a.owner !== null && b.owner !== null
    && JSON.stringify(a.owner) === JSON.stringify(b.owner);
  // Move first, then verify the actual moved directory before mutating it. A replacement
  // at the rename boundary is restored intact while still holding the mutation mutex.
  const mutateObserved = (observed, action) => {
    const moved = `${lock}.stale-${randomBytes(4).toString('hex')}`;
    if (!sameOwner(observed, observation(lock))) return false;
    fs.renameSync(lock, moved);
    let restore = true;
    try {
      if (!sameOwner(observed, observation(moved))) return false;
      action(moved); restore = false; return true;
    } finally {
      if (restore) {
        if (maybe(() => fs.lstatSync(lock))) fail('lock-restore-conflict: operator must inspect quarantined owner');
        fs.renameSync(moved, lock);
      }
    }
  };
  const release = () => { try { guarded(() => {
    const observed = observation(lock);
    if (observed.owner?.token === token) mutateObserved(observed, moved => fs.rmSync(moved, { recursive: true }));
  }); } catch { notice(o, 'smoke-shared-store-error', { reason: 'release-failed; inspect lock or await stale reclaim' }); } };
  const useHit = async hit => {
    // The environment runner must run the ordinary smoke with code-only reuse. Without
    // that explicit port, run every check. Never synthesize a pass from the stored row.
    const result = typeof o.runEnvironment === 'function'
      ? await o.runEnvironment({ role: 'follower', reuseCode: true })
      : await o.run({ role: 'follower', reuseCode: false });
    const after = fresh();
    if (!validIdentity(after) || after.key !== i.key || JSON.stringify(readSharedPass(opts())) !== JSON.stringify(hit)) {
      notice(o, 'smoke-shared-inputs-changed', { names: [] });
      return { ...announce('own', i), hit: false, result: await o.run({ role: 'own', reuseCode: false }), published: false };
    }
    notice(o, 'smoke-shared-hit', { passedAt: hit.passedAt, timings: hit.timings });
    return { ...announce('follower', i), hit: true, record: hit, result, published: false };
  };
  const until = started + Math.max(0, Math.min(s.followerMaxWaitMs, o.deadline - started - s.ownRunMinMs));
  try {
    for (let polls = 0; polls <= Math.ceil(s.followerMaxWaitMs / s.followerPollMs) + 2; polls++) {
      const current = fresh(); if (!validIdentity(current) || current.key !== i.key) { notice(o, 'smoke-shared-inputs-changed', { names: [] }); break; }
      i = current; const hit = readSharedPass(opts()); if (hit) return useHit(hit);
      lock = join(storeDir(o), `${i.key}.lock`); const prepared = `${lock}.${randomBytes(4).toString('hex')}.tmp`; token = randomBytes(16).toString('hex');
      try {
        fs.mkdirSync(prepared, { recursive: true }); fs.writeFileSync(join(prepared, 'owner.json'), JSON.stringify({ token, host, pid, stateKey: o.stateKey, startedAt: now(), heartbeatAt: now() }));
        guarded(() => {
          if (!maybe(() => fs.lstatSync(lock))) { fs.renameSync(prepared, lock); role = 'leader'; return; }
          const observed = observation(lock), own = observed.owner, st = fs.lstatSync(lock);
          let stale = own === undefined && now() - st.mtimeMs >= 60000;
          if (own && typeof own.token === 'string' && typeof own.host === 'string' && Number.isInteger(own.pid) && own.pid > 0 && Number.isFinite(own.heartbeatAt) && own.heartbeatAt <= now()) {
            stale = now() - own.heartbeatAt >= s.leaderStaleMs;
            if (!stale && own.host === host) {
              try { stale = (o.pidAlive ?? (p => { try { process.kill(p, 0); return true; } catch (e) { if (e.code === 'ESRCH') return false; throw e; } }))(own.pid) === false; }
              catch { notice(o, 'smoke-shared-lock-held', { reason: 'pid-unknown; wait bounded then run own' }); }
            }
          }
          if (stale && mutateObserved(observed, moved => fs.rmSync(moved, { recursive: true }))) {
            fs.renameSync(prepared, lock); role = 'leader';
          }
        });
      } finally { fs.rmSync(prepared, { recursive: true, force: true }); }
      if (role === 'leader') { const hit = readSharedPass({ ...opts(), identity: fresh() }); if (hit) { release(); return useHit(hit); } break; }
      if (now() >= until) break; await sleep(Math.min(s.followerPollMs, until - now()));
    }
  } catch { storeError = true; notice(o, 'smoke-shared-store-error', { reason: 'coordination-unreadable: run full smoke; inspect store' }); }
  const data = announce(role, i); notice(o, role === 'leader' ? 'smoke-shared-lead' : 'smoke-shared-wait-timeout', { key: i.key });
  if (role === 'leader') { timer = setInterval(() => { try {
    guarded(() => {
      const observed = observation(lock);
      if (observed.owner?.token !== token) { clearInterval(timer); return; }
      if (!mutateObserved(observed, moved => {
        atomic(fs, join(moved, 'owner.json'), { ...observed.owner, heartbeatAt: now() });
        fs.renameSync(moved, lock);
      })) clearInterval(timer);
    });
  } catch { clearInterval(timer); notice(o, 'smoke-shared-store-error', { reason: 'heartbeat-failed; follower may run own' }); } }, s.leaderHeartbeatMs); timer.unref?.(); }
  try {
    const result = await o.run({ role, reuseCode: false }), after = fresh(), drift = !validIdentity(after) || after.key !== i.key;
    if (drift) notice(o, 'smoke-shared-inputs-changed', { names: [] });
    const ms = now() - started, rowMs = name => result?.smoke?.results?.find(r => r.name === name)?.ms ?? 0;
    return { ...data, hit: false, result, published: !storeError && !drift && publishSharedPass({ ...opts(), result, timings: { ms, reconcileMs: rowMs('reconcile-dry-run'), dispatchMs: rowMs('dispatch-dry-run') } }) };
  } finally { if (timer) clearInterval(timer); if (role === 'leader') release(); }
}
