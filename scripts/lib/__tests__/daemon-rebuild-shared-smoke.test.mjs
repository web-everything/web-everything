// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join } from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import * as shared from '../daemon-rebuild/shared-smoke.mjs';
import { renderGhShimScript } from '../gh-app-shim.mjs';
import { makeGit } from '../daemon-rebuild/shared.mjs';
const { sharedSmokeIdentity, sharedRunEnv, readSharedPass, publishSharedPass, sharedSmoke } = shared;

const sha = 'a'.repeat(40), tree = 'b'.repeat(40), harnessTree = 'c'.repeat(40);
const hash = value => createHash('sha256').update(value).digest('hex');
const blob = value => createHash('sha1').update(`blob ${Buffer.byteLength(value)}\0`).update(value).digest('hex');
const pass = () => ({ verdict: 'pass', smoke: { results: [
  { name: 'reconcile-dry-run', ok: true }, { name: 'dispatch-dry-run', ok: true },
  { name: 'env', ok: true },
] } });
// S2 supplies the complete local-write predicate; this fixture's full table has three rows.
const canPublish = r => r?.verdict === 'pass' && !r.cached && !r.disabled
  && r.smoke.results.length === 3 && r.smoke.results.every(x => x.ok && !x.skipped && !x.skipReason);
const settings = Object.freeze({ enabled: true, passTtlMs: 7200000, followerMaxWaitMs: 1500000,
  followerPollMs: 5000, ownRunMinMs: 1200000, leaderHeartbeatMs: 30000, leaderStaleMs: 180000 });
let base, f;
const write = (p, bytes = 'fixture') => { fs.mkdirSync(dirname(p), { recursive: true }); fs.writeFileSync(p, bytes); return p; };
const absent = () => Object.assign(new Error('fixture absent'), { code: 'ENOENT' });
const denied = () => Object.assign(new Error('fixture denied'), { code: 'EACCES' });
function ioFault(method, predicate, error = denied()) {
  const port = fixtureFs();
  return { ...port, [method]: (...args) => { if (predicate(...args)) throw error; return port[method](...args); } };
}
const native = text => Buffer.concat([Buffer.from('cffaedfe', 'hex'), Buffer.from(text)]);
const pins = { WE_GH_DAEMON_CALLER: 'rebuild-smoke', XPC_SERVICE_NAME: 'com.we.rebuild-smoke' };
// No probe escapes this fixture, including ancestor resolution and host PATH realpaths.
function fixtureFs() {
  return new Proxy(fs, { get(target, key) {
    if (!['lstatSync', 'statSync', 'realpathSync', 'readFileSync', 'readdirSync', 'openSync', 'readlinkSync', 'accessSync'].includes(key)) return target[key];
    return (p, ...args) => {
      if (typeof p === 'number') return target[key](p, ...args);
      if (String(p).startsWith(base + '/') || String(p) === base) return target[key](p, ...args);
      if (key === 'realpathSync' && ['/usr/bin', '/bin', '/usr/sbin', '/sbin', '/opt/homebrew/bin', '/opt/homebrew/sbin', '/usr/local/bin'].includes(p)) return p;
      if (String(p).endsWith('/node_modules') || ['/etc/gitconfig', '/usr/etc/gitconfig', '/usr/lib/node'].includes(p)) throw absent();
      throw new Error(`unhermetic ${String(key)} probe`);
    };
  } });
}
function fixture() {
  const root = join(base, 'clone'), candidatePath = join(root, 'candidate'), runningRoot = join(base, 'harness');
  const bins = join(base, 'node-prefix/bin'), deps = join(root, 'node_modules');
  const operator = join(base, 'operator.json'), platform = join(base, 'platform.json');
  const repos = new Map();
  for (const dir of [root, candidatePath, runningRoot]) {
    fs.mkdirSync(join(dir, '.git'), { recursive: true });
    write(join(dir, '.git/config'), '[core]\nrepositoryformatversion = 0\nfilemode = true\nbare = false\n');
    write(join(dir, 'entry.mjs'), 'export const a = 1;');
    fs.mkdirSync(join(dir, 'scripts/settings'), { recursive: true });
    repos.set(dir, { tree: dir === runningRoot ? harnessTree : tree, status: '', flags: 'H entry.mjs\0',
      entries: `100644 blob ${blob('export const a = 1;')}\tentry.mjs\0`, gitDir: join(dir, '.git'), commonDir: join(dir, '.git') });
  }
  write(join(deps, 'package/a.js'), 'export const a = 1;');
  fs.symlinkSync(deps, join(candidatePath, 'node_modules'));
  for (const name of ['node', 'git', 'gh']) fs.chmodSync(write(join(bins, name), native(name)), 0o755);
  const env = { ...pins, PATH: bins, HOME: base, WE_DAEMON_MANAGED_CLONE: '1', WE_SMOKE_LIVE_CLONE: root,
    LANE_POOL_ROOT: join(base, 'pool'), WE_GITHUB_APP_ROLE: 'worker', USER: 'fixture-private-secret-value' };
  fs.mkdirSync(env.LANE_POOL_ROOT);
  let time = Date.parse('2026-11-27T12:00:00.000Z');
  const now = () => time, advance = ms => { time += ms; };
  const git = vi.fn((args, opts) => {
    expect(args[0]).toBe('--no-replace-objects');
    expect(opts.env).toEqual({ ...env, GIT_AUTHOR_NAME: 'daemon-rebuild', GIT_AUTHOR_EMAIL: 'daemon-rebuild@localhost',
      GIT_COMMITTER_NAME: 'daemon-rebuild', GIT_COMMITTER_EMAIL: 'daemon-rebuild@localhost', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' });
    const at = args[2], repo = repos.get(at) ?? repos.get(fs.realpathSync(at));
    let a = args.slice(3);
    if (a[0] === '-c') {
      expect(a.slice(0, 3)).toEqual(['-c', 'core.fsmonitor=false', 'status']);
      a = a.slice(2);
    }
    if (!repo) throw new Error('unknown fixture repo');
    let stdout;
    if (a[0] === 'rev-parse') stdout = (a.includes('--git-dir') ? repo.gitDir : a.includes('--git-common-dir') ? repo.commonDir : repo.tree) + '\n';
    else if (a[0] === 'status') stdout = repo.status;
    else if (a[0] === 'ls-files') stdout = repo.flags;
    else if (a[0] === 'ls-tree') stdout = repo.entries;
    else if (a[0] === 'version') stdout = 'git version fixture';
    else throw new Error('unexpected fixture git argv');
    return { status: 0, stdout };
  });
  const logs = [], alerts = [];
  const options = { git, fs: fixtureFs(), sha, root, candidatePath, runningRoot, runEnv: env, now,
    operatorOverrides: () => operator, operatorPreferences: () => platform, nodeVersion: 'v22.fixture', execPath: join(bins, 'node'),
    osRelease: () => 'fixture-release', osVersion: () => 'fixture-version', tempDir: () => base,
    log: line => logs.push(line), alert: (name, detail) => alerts.push({ name, ...detail }) };
  const key = extra => {
    const input = { ...options, ...extra };
    return sharedSmokeIdentity({ ...input, git: shared.sharedSmokeGit({ run: (command, args, opts) => { expect(command).toBe('git'); return input.git(args, opts); }, runEnv: input.runEnv }) });
  };
  const stateDir = join(base, 'state');
  const common = { stateDir, now, treeOf: value => { expect(value).toBe(sha); return tree; },
    alert: options.alert, host: 'fixture-host', pid: 123, stateKey: 'fixture-daemon' };
  const store = extra => ({ ...common, identity: key(), reuseHours: 12, passTtlMs: settings.passTtlMs, ...extra });
  const run = vi.fn(async () => pass()), runEnvironment = vi.fn(async () => pass());
  const smoke = extra => sharedSmoke({ ...common, env, root, identity: () => key(), run, runEnvironment, canPublish, settings,
    reuseEnabled: true, gateEnabled: true, changedFiles: null, reuseHours: 12, deadline: now() + 3000000,
    sleep: async ms => advance(ms), pidAlive: () => true, log: options.log, ...extra });
  return { ...options, env, bins, deps, repos, operator, platform, key, advance, logs, alerts, stateDir, common, store, smoke, run, runEnvironment };
}
beforeEach(() => { base = fs.mkdtempSync(join(tmpdir(), 'shared-smoke-')); f = fixture(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); fs.rmSync(base, { recursive: true, force: true }); });

describe('allowlist identity', () => {
  it('allowlist identity: valid classified inputs produce a digest', () => {
    const identity = f.key();
    expect(identity?.key).toMatch(/^[a-f0-9]{64}$/);
  });
});

// Exercise every byte-read path in a classified fixture, including linked-worktree
// metadata, settings, hooks, runtime binaries, credentials and operator files.
function identityReadInputs() {
  const gitDir = linked();
  write(join(gitDir, 'config.worktree'), '[core]\nfilemode = true\n');
  write(join(gitDir, 'hooks/pre-commit'), '# fixture hook\n');
  write(join(f.root, '.git/packed-refs'), '# pack-refs with: peeled\n');
  write(join(base, '.gitconfig'), '[user]\nname = Fixture\n');
  for (const dir of [f.candidatePath, f.runningRoot]) write(join(dir, 'scripts/settings/fixture.json'), '{}');
  write(f.operator, '{"capacity":1}'); write(f.platform, '{"preference":"fixture"}');
  f.env.SHELL = write(join(base, 'shell'), 'fixture shell');
  f.env.WE_GITHUB_APP_KEY_DIR = dirname(write(join(base, 'keys/key.pem'), 'fixture key'));
  const paths = new Set();
  const port = { ...f.fs, openSync: (p, ...args) => { paths.add(p); return f.fs.openSync(p, ...args); } };
  expect(f.key({ fs: port })?.key).toMatch(/^[a-f0-9]{64}$/);
  expect(paths.has(join(f.candidatePath, '.git'))).toBe(true);
  expect(paths.has(join(gitDir, 'commondir'))).toBe(true);
  expect(paths.has(f.platform)).toBe(true);
  return [...paths];
}

function identityReadProbe(kind) {
    const paths = identityReadInputs(), special = join(base, 'special');
    if (kind === 'fifo') {
      const made = spawnSync('/usr/bin/mkfifo', [special], { cwd: base, env: {}, timeout: 1000, maxBuffer: 4096 });
      expect(made.error).toBeUndefined(); expect(made.status).toBe(0);
    }
    // A separate native process bounds the actual pre-fix blocking open. No writer
    // is opened, and the swap happens after lstat, immediately before openSync.
    const script = `
      import * as fs from 'node:fs';
      import { join } from 'node:path';
      import { createServer } from 'node:net';
      import { sharedSmokeIdentity, sharedSmokeGit } from ${JSON.stringify(new URL('../daemon-rebuild/shared-smoke.mjs', import.meta.url).href)};
      const input = JSON.parse(fs.readFileSync(0, 'utf8')), { base, paths, special, kind, repos, options } = input;
      const fixturePort = new Proxy(fs, { get(target, key) {
        if (!['lstatSync', 'statSync', 'realpathSync', 'readFileSync', 'readdirSync', 'openSync', 'readlinkSync', 'accessSync'].includes(key)) return target[key];
        return (p, ...args) => {
          if (typeof p === 'number' || p === base || String(p).startsWith(base + '/')) return target[key](p, ...args);
          if (key === 'realpathSync' && ['/usr/bin', '/bin', '/usr/sbin', '/sbin', '/opt/homebrew/bin', '/opt/homebrew/sbin', '/usr/local/bin'].includes(p)) return p;
          if (String(p).endsWith('/node_modules') || ['/etc/gitconfig', '/usr/etc/gitconfig', '/usr/lib/node'].includes(p)) throw Object.assign(new Error('fixture absent'), { code: 'ENOENT' });
          throw new Error('unhermetic filesystem probe');
        };
      } });
      const results = [], server = kind === 'socket' ? createServer() : undefined;
      // Bind using a relative path from the injected cwd: macOS truncates long
      // absolute Unix socket paths, including otherwise-valid temporary paths.
      if (server) await new Promise((resolve, reject) => { server.once('error', reject); server.listen('special', resolve); });
      if (kind === 'directory') fs.mkdirSync(special);
      const git = sharedSmokeGit({ runEnv: options.runEnv, run: (command, args) => {
        if (command !== 'git' || args[0] !== '--no-replace-objects') throw new Error('unclassified command');
        const repo = repos.find(([dir]) => dir === args[2])?.[1];
        let a = args.slice(3);
        if (a[0] === '-c') {
          if (a[1] !== 'core.fsmonitor=false' || a[2] !== 'status') throw new Error('unclassified git config override');
          a = a.slice(2);
        }
        if (!repo) throw new Error('unknown fixture repo');
        const stdout = a[0] === 'rev-parse' ? (a.includes('--git-dir') ? repo.gitDir : a.includes('--git-common-dir') ? repo.commonDir : repo.tree) + '\\n'
          : a[0] === 'status' ? repo.status : a[0] === 'ls-files' ? repo.flags : a[0] === 'ls-tree' ? repo.entries
          : a[0] === 'version' ? 'git version fixture' : undefined;
        if (stdout === undefined) throw new Error('unclassified git argv');
        return { status: 0, stdout };
      } });
      for (const path of paths) {
        const saved = path + '.saved'; let swapped = false, flags; const alerts = [];
        const port = { ...fixturePort, openSync: (p, mode, ...args) => {
          if (p === path && !swapped) { fs.renameSync(p, saved); fs.renameSync(special, p); swapped = true; flags = mode; }
          return fixturePort.openSync(p, mode, ...args);
        } };
        const started = performance.now();
        try {
          const identity = sharedSmokeIdentity({ ...options, git, fs: port, now: () => 1000,
            operatorOverrides: () => input.operator, operatorPreferences: () => input.platform,
            osRelease: () => 'fixture-release', osVersion: () => 'fixture-version', tempDir: () => base,
            alert: (name, detail) => alerts.push({ name, ...detail }) });
          const off = alerts.at(-1);
          results.push({ swapped, flags, refused: identity === null, name: off?.name, reason: off?.reason,
            pathNamed: off?.names?.[0] === path, ms: performance.now() - started });
        } finally { if (swapped) { fs.renameSync(path, special); fs.renameSync(saved, path); } }
      }
      if (server) await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
      process.stdout.write(JSON.stringify(results));
    `;
    const options = { sha, root: f.root, candidatePath: f.candidatePath, runningRoot: f.runningRoot,
      runEnv: f.env, execPath: f.execPath, nodeVersion: f.nodeVersion };
    const child = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
      cwd: base, env: { HOME: base, TMPDIR: base, PATH: f.bins }, timeout: 3000, killSignal: 'SIGKILL', maxBuffer: 65536,
      encoding: 'utf8', input: JSON.stringify({ base, paths, special, kind, repos: [...f.repos], options, operator: f.operator, platform: f.platform }),
    });
    expect(child.error?.code, `identity ${kind} probe must finish without a writer`).toBeUndefined();
    expect(child.status, child.stderr.replaceAll(base, '<fixture>')).toBe(0);
    const results = JSON.parse(child.stdout);
    expect(results).toHaveLength(paths.length);
    for (const result of results) {
      expect(result).toMatchObject({ swapped: true, refused: true, name: 'smoke-shared-off', reason: kind === 'socket' ? expect.stringContaining('identity-unreadable') : 'file-changed', pathNamed: true,
        flags: fs.constants.O_RDONLY | fs.constants.O_NONBLOCK | fs.constants.O_NOFOLLOW });
      expect(result.ms).toBeLessThan(500);
    }
    return paths.length;
}

describe('v5b identity reads', () => {
  it('identity-read-fifo-refuses-without-hang', () => {
    const count = identityReadProbe('fifo');
    console.log(`live-proof: identity FIFO swaps refused within 500ms at all ${count} fixture read paths`);
  }, 10000);

  it.each(['socket', 'directory'])('identity-read-socket-and-directory-refuse: %s', kind => { identityReadProbe(kind); }, 10000);

  it('identity-read-regular-file-still-passes', () => {
    const paths = identityReadInputs(), opens = [], descriptors = new Set();
    const port = { ...f.fs, openSync: (p, flags, ...args) => {
      opens.push([p, flags]); const fd = f.fs.openSync(p, flags, ...args); descriptors.add(fd); return fd;
    }, fstatSync: fd => { const st = f.fs.fstatSync(fd); expect(st.isFile()).toBe(true); return st; },
    closeSync: fd => { f.fs.closeSync(fd); descriptors.delete(fd); } };
    equal(f.key(), f.key({ fs: port }));
    expect(new Set(opens.map(([p]) => p))).toEqual(new Set(paths));
    expect(opens.every(([, flags]) => flags === (fs.constants.O_RDONLY | fs.constants.O_NONBLOCK | fs.constants.O_NOFOLLOW))).toBe(true);
    expect(descriptors.size).toBe(0);
  });

  it('identity-read-symlink-refuses', () => {
    for (const path of identityReadInputs()) {
      const saved = path + '.saved'; let swapped = false;
      const port = { ...f.fs, openSync: (p, ...args) => {
        if (p === path && !swapped) { fs.renameSync(p, saved); fs.symlinkSync(saved, p); swapped = true; }
        return f.fs.openSync(p, ...args);
      } };
      try {
        expect(f.key({ fs: port })).toBeNull(); expect(swapped).toBe(true);
        expect(f.alerts.at(-1)).toMatchObject({ name: 'smoke-shared-off', names: [path] });
      } finally { if (swapped) { fs.unlinkSync(path); fs.renameSync(saved, path); } }
    }
  });

  it('preferences-path-uses-runenv-home', () => {
    const parentHome = join(base, 'parent-home'), childHome = join(base, 'child-home');
    const parentPreferences = write(join(parentHome, '.claude/platform-preferences.json'), '{"preference":"parent"}');
    const childPreferences = write(join(childHome, '.claude/platform-preferences.json'), '{"preference":"child"}');
    vi.stubEnv('HOME', parentHome); f.env.HOME = childHome;
    const probes = [], port = { ...f.fs, lstatSync: p => { probes.push(p); return f.fs.lstatSync(p); } };
    const actual = () => f.key({ fs: port, operatorPreferences: undefined });
    const a = actual();
    equal(a, f.key({ operatorPreferences: () => childPreferences }));
    expect(probes).toContain(childPreferences); expect(probes).not.toContain(parentPreferences);
    write(parentPreferences, '{"preference":"parent-changed"}'); equal(a, actual());
    write(childPreferences, '{"preference":"child-changed"}'); different(a, actual());
    console.log('live-proof: identity binds child preferences; parent preferences do not affect it');
  });

  it('preferences-path-missing-runenv-home-fails-closed', () => {
    const parentHome = join(base, 'parent-home');
    write(join(parentHome, '.claude/platform-preferences.json'), '{"preference":"parent"}');
    vi.stubEnv('HOME', parentHome); delete f.env.HOME;
    const open = vi.fn((...args) => f.fs.openSync(...args));
    refusal('env-location-unbound', { operatorPreferences: undefined, fs: { ...f.fs, openSync: open } });
    expect(f.alerts.at(-1).names).toEqual(['HOME']); expect(open).not.toHaveBeenCalled(); expect(f.git).not.toHaveBeenCalled();
  });
});

// Virtual host paths resolve exclusively into this test's temporary tree.
function hostInputs() {
  const hostRoot = join(base, 'host');
  const map = p => typeof p === 'string' && /^\/(?:usr|opt|etc|bin|sbin)(?:\/|$)/.test(p)
    ? join(hostRoot, p) : p;
  const methods = new Set(['lstatSync', 'statSync', 'openSync', 'readFileSync', 'readdirSync', 'readlinkSync', 'accessSync']);
  const reads = [], walks = [];
  const port = new Proxy(f.fs, { get(target, name) {
    if (name === 'realpathSync') return p => map(p) !== p ? (fs.realpathSync(map(p)), p) : target[name](p);
    if (!methods.has(name)) return target[name];
    return (p, ...args) => {
      reads.push([name, p]); if (name === 'readdirSync') walks.push(p);
      return map(p) !== p ? fs[name](map(p), ...args) : target[name](p, ...args);
    };
  } });
  return { map, port, reads, walks };
}

describe('v5 audit amendments', () => {
  it.each(['home', 'xdg', 'system', 'prefix', 'apple'])('host-git-config-bound: %s bytes and includes', kind => {
    const h = hostInputs();
    const paths = { home: join(base, '.gitconfig'), xdg: join(base, '.config/git/config'), system: '/etc/gitconfig',
      prefix: join(dirname(f.bins), 'etc/gitconfig'), apple: join(base, 'developer/usr/share/git-core/gitconfig') };
    let execPath = f.execPath;
    if (kind === 'apple') {
      for (const name of ['node', 'git', 'gh']) fs.chmodSync(write(h.map('/usr/bin/' + name), native(name)), 0o755);
      f.env.PATH = '/usr/bin'; execPath = '/usr/bin/node'; f.env.DEVELOPER_DIR = join(base, 'developer');
      write(join(f.env.DEVELOPER_DIR, 'usr/bin/git'), native('developer-git'));
    }
    const target = h.map(paths[kind]); write(target, '[user]\nname = Fixture\n');
    const a = f.key({ fs: h.port, execPath }); expect(a?.key).toMatch(/^[a-f0-9]{64}$/);
    write(target, '[user]\nname = Fixturf\n'); different(a, f.key({ fs: h.port, execPath }));
    for (const section of ['include', 'includeIf "gitdir:fixture"']) {
      write(target, `[${section}]\npath = other\n`); refusal('git-config-unlisted', { fs: h.port, execPath });
    }
  });
  it.each(['symlink', 'directory', 'oversized', 'unreadable'])('host-git-config-bound refuses %s', kind => {
    const h = hostInputs(), target = join(base, '.gitconfig');
    if (kind === 'symlink') fs.symlinkSync(write(join(base, 'other-config'), '[user]\nname = Fixture\n'), target);
    else if (kind === 'directory') fs.mkdirSync(target);
    else write(target, kind === 'oversized' ? Buffer.alloc(4 * 1024 ** 2 + 1) : '[user]\nname = Fixture\n');
    const port = kind === 'unreadable' ? { ...h.port, lstatSync: p => { if (p === target) throw denied(); return h.port.lstatSync(p); } } : h.port;
    expect(f.key({ fs: port })).toBeNull(); expect(f.git).not.toHaveBeenCalled();
  });
  it.each(['/usr', '/usr/local', '/opt/homebrew'])('host-prefix-lib-node: %s is absent without a walk', prefix => {
    const h = hostInputs();
    for (const name of ['node', 'git', 'gh']) fs.chmodSync(write(h.map('/usr/local/bin/' + name), native(name)), 0o755);
    fs.chmodSync(write(h.map('/usr/bin/node'), native('literal-exec')), 0o755);
    fs.chmodSync(write(h.map('/opt/homebrew/bin/node'), native('real-exec')), 0o755);
    const realpathSync = p => p === '/usr/bin/node' ? '/opt/homebrew/bin/node' : h.port.realpathSync(p);
    const port = { ...h.port, realpathSync };
    f.env.PATH = '/usr/local/bin'; const extra = { fs: port, execPath: '/usr/bin/node' };
    expect(f.key(extra)?.key).toMatch(/^[a-f0-9]{64}$/);
    expect(h.reads).toContainEqual(['lstatSync', prefix + '/lib/node']);
    expect(h.walks.some(p => ['/usr', '/usr/local', '/opt/homebrew'].includes(p))).toBe(false);
    fs.mkdirSync(h.map(prefix + '/lib/node'), { recursive: true }); refusal('deps-global-folder', extra);
  });
  it('host-prefix-lib-node: unreadable absence evidence names the required refusal', () => {
    const h = hostInputs();
    for (const name of ['node', 'git', 'gh']) fs.chmodSync(write(h.map('/usr/local/bin/' + name), native(name)), 0o755);
    f.env.PATH = '/usr/local/bin';
    const port = { ...h.port, lstatSync: p => { if (p === '/usr/local/lib/node') throw denied(); return h.port.lstatSync(p); } };
    refusal('deps-global-folder', { fs: port, execPath: '/usr/local/bin/node' });
    expect(f.git).not.toHaveBeenCalled();
  });
  it.each(['identity', 'invalid identity', 'record', 'expiry'])('hit-drift-after-environment: %s withdraws reuse', async kind => {
    const identity = f.key(); expect(publishSharedPass({ ...f.store(), result: pass(), canPublish })).toBe(true);
    const runEnvironment = vi.fn(async () => {
      if (kind === 'identity') write(join(f.deps, 'package/a.js'), 'changed during environment smoke');
      if (kind === 'invalid identity') f.env.FOO = 'unlisted';
      if (kind === 'record') fs.unlinkSync(join(f.stateDir, 'smoke-shared', identity.key + '.pass.json'));
      if (kind === 'expiry') f.advance(settings.passTtlMs);
      return pass();
    });
    const result = await f.smoke({ runEnvironment, fs: f.fs });
    expect(runEnvironment).toHaveBeenCalledTimes(1);
    expect(f.run).toHaveBeenCalledTimes(1); expect(f.run).toHaveBeenCalledWith({ role: 'own', reuseCode: false });
    expect(result).toMatchObject({ role: 'own', hit: false, published: false, result: pass() });
    expect(f.alerts.some(x => x.name === 'smoke-shared-inputs-changed')).toBe(true);
    expect(f.alerts.some(x => x.name === 'smoke-shared-hit')).toBe(false);
  });
  it.each(['fifo', 'oversized', 'symlink'])('owner-json-hostile: %s runs own at the bound', async kind => {
    const lock = join(f.stateDir, 'smoke-shared', f.key().key + '.lock'), path = join(lock, 'owner.json');
    fs.mkdirSync(lock, { recursive: true });
    const owner = { token: 'd'.repeat(32), host: 'fixture-host', pid: 456, stateKey: 'other', startedAt: f.now(), heartbeatAt: f.now() };
    if (kind === 'fifo') {
      const made = spawnSync('/usr/bin/mkfifo', [path], { cwd: base, env: {}, timeout: 1000, maxBuffer: 4096 });
      expect(made.error).toBeUndefined(); expect(made.status).toBe(0);
    } else if (kind === 'oversized') write(path, JSON.stringify(owner).padEnd(5120));
    else fs.symlinkSync(write(join(base, 'owner-target'), JSON.stringify(owner)), path);
    // Prevent a pre-fix synchronous FIFO read from hanging the worker; production must
    // open nonblocking and inspect the descriptor before any bounded content read.
    const readFileSync = vi.fn((p, ...args) => {
      if (p === path) throw new Error('owner content requires a bounded descriptor read');
      return f.fs.readFileSync(p, ...args);
    });
    const openSync = vi.fn((p, flags, ...args) => {
      if (p === path) expect(flags).toBe(fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
      return f.fs.openSync(p, flags, ...args);
    });
    const result = await f.smoke({ fs: { ...f.fs, openSync, readFileSync }, settings: { ...settings, followerMaxWaitMs: 10000 } });
    expect(result).toMatchObject({ role: 'own', waitedMs: 10000, hit: false });
    expect(f.run).toHaveBeenCalledTimes(1); expect(f.run).toHaveBeenCalledWith({ role: 'own', reuseCode: false });
    expect(openSync.mock.calls.some(([p]) => p === path)).toBe(true);
    expect(readFileSync.mock.calls.some(([p]) => p === path)).toBe(false);
    expect(fs.lstatSync(path).isSymbolicLink()).toBe(kind === 'symlink');
  }, 2000);
  it.each(['token', 'host', 'pid', 'stateKey', 'startedAt', 'heartbeatAt', 'extra'])('owner-json-hostile: invalid %s holds without reclamation', async field => {
    const lock = join(f.stateDir, 'smoke-shared', f.key().key + '.lock');
    const owner = { token: 'd'.repeat(32), host: 'fixture-host', pid: 456, stateKey: 'other', startedAt: f.now(), heartbeatAt: f.now() - settings.leaderStaleMs };
    if (field === 'extra') owner.extra = true; else if (field === 'token') owner.token = 'short'; else delete owner[field];
    const path = write(join(lock, 'owner.json'), JSON.stringify(owner)), bytes = fs.readFileSync(path);
    const result = await f.smoke({ fs: f.fs, settings: { ...settings, followerMaxWaitMs: 10000 } });
    expect(result).toMatchObject({ role: 'own', waitedMs: 10000 }); expect(fs.readFileSync(path)).toEqual(bytes);
  });
});

function equal(a, b) { expect(a?.key).toMatch(/^[a-f0-9]{64}$/); expect(b?.key).toBe(a.key); }
function different(a, b) { expect(a?.key).toMatch(/^[a-f0-9]{64}$/); expect(b?.key).toMatch(/^[a-f0-9]{64}$/); expect(b.key).not.toBe(a.key); }
function refusal(reason, extra) { expect(f.key(extra)).toBeNull(); expect(f.alerts.at(-1)).toMatchObject({ name: 'smoke-shared-off', reason: expect.stringContaining(reason) }); }
function linked() {
  const dir = join(f.root, '.git/worktrees/candidate');
  fs.rmSync(join(f.candidatePath, '.git'), { recursive: true });
  write(join(f.candidatePath, '.git'), `gitdir: ${dir}\n`);
  write(join(dir, 'commondir'), '../..\n');
  Object.assign(f.repos.get(f.candidatePath), { gitDir: dir, commonDir: join(f.root, '.git') });
  return dir;
}
function tracked(dir, rel, bytes, mode = '100644') {
  const p = write(join(dir, rel), bytes); fs.chmodSync(p, mode === '100755' ? 0o755 : 0o644);
  f.repos.get(dir).entries += `${mode} blob ${blob(bytes)}\t${rel}\0`;
  f.repos.get(dir).flags += `H ${rel}\0`;
  return p;
}
function shim(changes = {}) {
  vi.stubEnv('WE_CONTROL_CLONE', f.runningRoot);
  for (const rel of ['scripts/lib/gh-throttle.mjs', 'scripts/lib/github-app-refresh-cli.mjs', 'scripts/lib/alternate.mjs']) {
    if (!fs.existsSync(join(f.runningRoot, rel))) tracked(f.runningRoot, rel, `// fixture ${rel}`);
  }
  const dir = changes.dir ?? join(base, 'shim');
  const options = { realGhPath: join(f.bins, 'gh'), cachePath: join(base, 'token-cache'),
    ghThrottleCliPath: join(f.runningRoot, 'scripts/lib/gh-throttle.mjs'), refreshCliPath: join(f.runningRoot, 'scripts/lib/github-app-refresh-cli.mjs'),
    roleTable: {}, callerRoles: {}, personalFallbackPolicy: { personalFallback: 'refuse', source: { personalFallback: 'fixture' } }, ...changes };
  delete options.dir;
  fs.chmodSync(write(join(dir, 'gh'), renderGhShimScript(options)), 0o755);
  f.env.PATH = dir + ':' + f.bins;
  return { dir, path: join(dir, 'gh'), options };
}
function snapshot() {
  const dir = join(base, '.snapshots/code', 'd'.repeat(40));
  write(join(dir, '.snapshot-complete'), 'time one'); write(join(dir, 'entry.mjs'), 'snapshot bytes');
  fs.symlinkSync(f.deps, join(dir, 'node_modules')); return dir;
}

describe('v5c identity walk exclusions', () => {
  it('symlink-to-snapshot-complete-marker-yields-null-identity', () => {
    const dir = snapshot();
    expect(f.key({ runningRoot: dir })?.key).toMatch(/^[a-f0-9]{64}$/);
    fs.symlinkSync('.snapshot-complete', join(dir, 'marker-alias.mjs'));
    refusal('deps-symlink-unbound', { runningRoot: dir });
  });

  it('symlink-into-each-excluded-entry-yields-null-identity', () => {
    const dir = snapshot(), entries = shared.SHARED_SMOKE_WALK_EXCLUDED;
    expect(entries).toBeDefined();
    expect(entries.map(entry => entry.path)).toEqual([...shared.SHARED_SMOKE_FS_EXCLUDED, '.snapshot-complete']);
    for (const entry of entries) {
      const root = entry.kind === 'snapshot' ? dir : f.deps;
      for (const suffix of entry.presenceOnly ? [''] : ['', '/code.mjs']) {
        const target = join(root, entry.path + suffix), alias = join(root, 'excluded-alias.mjs');
        if (!entry.presenceOnly) {
          if (suffix) write(target, 'export const unbound = 1;');
          else fs.mkdirSync(target, { recursive: true });
        }
        expect(f.key({ runningRoot: dir })?.key, entry.path + suffix).toMatch(/^[a-f0-9]{64}$/);
        fs.symlinkSync(target, alias);
        refusal('deps-symlink-unbound', { runningRoot: dir });
        fs.unlinkSync(alias);
      }
    }
  });

  it('changing-code-behind-an-alias-changes-or-refuses-the-key', () => {
    const dir = snapshot(), marker = join(dir, '.snapshot-complete');
    write(marker, 'export const version = 1;'); fs.chmodSync(marker, 0o755);
    fs.symlinkSync('.snapshot-complete', join(dir, 'executable-alias.mjs'));
    const before = f.key({ runningRoot: dir });
    write(marker, 'export const version = 2;');
    const after = f.key({ runningRoot: dir });
    console.info('snapshot-marker-alias-probe:', JSON.stringify({ before: before?.key ?? null, after: after?.key ?? null,
      identicalKeys: before !== null && after !== null && before.key === after.key }));
    expect(before).toBeNull(); expect(after).toBeNull();
  });

  it('plain-symlink-inside-hashed-root-still-hashes', () => {
    const dir = snapshot();
    fs.symlinkSync('entry.mjs', join(dir, 'entry-alias.mjs'));
    const before = f.key({ runningRoot: dir });
    equal(before, f.key({ runningRoot: dir }));
    write(join(dir, 'entry.mjs'), 'changed bound code');
    different(before, f.key({ runningRoot: dir }));
  });

  it('snapshot-dependency-symlink-into-excluded-entry-yields-null-identity', () => {
    const dir = snapshot();
    write(join(dir, '.vite/package/code.mjs'), 'export const unbound = 1;');
    expect(f.key({ runningRoot: dir })?.key).toMatch(/^[a-f0-9]{64}$/);
    fs.unlinkSync(join(dir, 'node_modules'));
    fs.symlinkSync('.vite', join(dir, 'node_modules'));
    refusal('deps-symlink-unbound', { runningRoot: dir });
  });
});

const allowedConfig = `[core]
repositoryformatversion = 1
filemode = false
bare = false
logallrefupdates = true
ignorecase = false
precomposeunicode = true
[remote "origin"]
url = https://example.invalid/team/repo.git
pushurl = git@example.invalid:team/repo.git
fetch = +refs/heads/*:refs/remotes/origin/*
push = refs/heads/main:refs/heads/main
tagopt = --no-tags
prune = true
prunetags = false
mirror = false
skipdefaultupdate = false
[branch "main"]
remote = origin
pushremote = .
merge = refs/heads/main
rebase = false
[extensions]
worktreeconfig = false
[gc]
auto = 0
autopacklimit = 2147483647
autodetach = false
[maintenance]
auto = false
[user]
name = Fixture
email = fixture@example.invalid
`;
describe('allowlist identity: config grammar', () => {
  it('config-allowed-sections: every key in common and linked worktree config', () => {
    const dir = linked(); write(join(f.root, '.git/config'), allowedConfig); write(join(dir, 'config.worktree'), allowedConfig);
    expect(f.key()?.key).toMatch(/^[a-f0-9]{64}$/);
    const a = f.key(); fs.appendFileSync(join(dir, 'config.worktree'), '# comment\n'); different(a, f.key());
  });
  it.each(['core', 'remote "origin"', 'branch "main"', 'extensions', 'gc', 'maintenance', 'user'])('config-unknown-per-section: %s', section => {
    const dir = linked(); for (const target of [join(f.root, '.git/config'), join(dir, 'config.worktree')]) {
      const old = fs.existsSync(target) ? fs.readFileSync(target) : null;
      write(target, `[${section}]\nunknown = value\n`); refusal('git-config-unlisted');
      if (old) write(target, old); else fs.unlinkSync(target);
    }
  });
  it.each([['core', 'bare', 'yes'], ['remote "origin"', 'url', 'ext::sh'], ['branch "main"', 'merge', 'refs/tags/x'], ['extensions', 'worktreeconfig', 'yes'],
    ['gc', 'auto', '2147483648'], ['maintenance', 'auto', 'yes'], ['user', 'name', 'bad!']])('config-invalid-value-per-section: %s', (section, key, value) => {
    const dir = linked(); for (const target of [join(f.root, '.git/config'), join(dir, 'config.worktree')]) {
      write(target, `[${section}]\n${key} = ${value}\n`); refusal('git-config-unlisted'); write(target, '[core]\nbare = false\n');
    }
  });
  it.each(['[filter "x"]\nclean = helper', '[include]\npath = config', '[core]\nfsmonitor = helper', '[core]\nhooksPath = hooks',
    '[core "extra"]\nbare = false', '[remote]\nurl = https://example.invalid', '[remote "bad/name"]\nurl = https://example.invalid',
    '[branch]\nremote = origin', '[unknown]\nkey = value', '[core]\nbare', '[core]\nbare = "false"', '[core]\nbare = false # comment',
    '[core]\nbare = fal\\\nse', '[core]\nbare = fal\\se', '[core]\nbare = false\n[CORE]\nBARE = false',
    '[core]\nbare = false\0', '[core', '[gc]\nauto = 01', '[user]\nname = non ascii é',
    '[remote "origin"]\nurl = https://-host/path', '[remote "origin"]\nurl = https://.host/path', '[remote "origin"]\nurl = https://host/-path',
    '[remote "origin"]\nurl = https://user@host/path', '[remote "origin"]\nurl = https://host/path?query', '[remote "origin"]\nurl = https://host/p%61th',
    '[remote "origin"]\nfetch = refs/heads/*:refs/heads/main', '[remote "origin"]\nfetch = refs/heads/a..b:refs/heads/a',
    '[remote "origin"]\nfetch = refs/heads/.x:refs/heads/x', '[remote "origin"]\nfetch = refs/heads/x.:refs/heads/x',
    '[remote "origin"]\nfetch = refs//x:refs/heads/x'])('config-grammar-boundaries refuses %j', text => {
    write(join(f.root, '.git/config'), text + '\n'); refusal('git-config-unlisted'); expect(f.git).not.toHaveBeenCalled();
  });
  it('config invalid UTF-8', () => { write(join(f.root, '.git/config'), Buffer.from([0xff])); refusal('git-config-unlisted'); });
  it.each(['uploadpack', 'receivepack', 'vcs', 'executableunknown'])('config-remote-executable-keys: %s', key => {
    const dir = linked(); for (const target of [join(f.root, '.git/config'), join(dir, 'config.worktree')]) {
      write(target, `[remote "origin"]\n${key} = helper\n`); refusal('git-config-unlisted'); write(target, '[core]\nbare = false\n');
    }
  });
  it('candidate-worktree-dangerous-config and worktreeConfig requirement', () => {
    const dir = linked(); for (const key of ['fsmonitor', 'hooksPath']) { write(join(dir, 'config.worktree'), `[core]\n${key} = helper\n`); refusal('git-config-unlisted'); }
    fs.unlinkSync(join(dir, 'config.worktree')); write(join(f.root, '.git/config'), '[extensions]\nworktreeConfig = false\n'); expect(f.key()).not.toBeNull();
    write(join(f.root, '.git/config'), '[extensions]\nworktreeConfig = true\n'); refusal('git-config-unlisted');
    write(join(dir, 'config.worktree'), '[core]\nbare = false\n'); expect(f.key()).not.toBeNull();
  });
});

describe('allowlist identity: deps, snapshots and runtime', () => {
  it('identity-equality-and-sensitivity and v4 tuple', () => {
    const id = f.key(); equal(id, f.key()); expect(Object.keys(id.components)).toEqual(['tree', 'harness', 'deps', 'env', 'files', 'runtime']);
    for (const value of Object.values(id.components)) expect(value).toMatch(/^[a-f0-9]{64}$/);
    expect(id.key).toBe(hash(JSON.stringify(['smoke-shared/2', id.tree, ...Object.values(id.components).slice(1)])));
    write(join(f.deps, 'package/a.js'), 'changed'); different(id, f.key());
  });
  it.each(['.node_modules', '.node_libraries'])('deps-global-folder: %s', name => { fs.mkdirSync(join(base, name)); refusal('deps-global-folder'); });
  it('deps-ancestor-and-content: candidate inside root has the walked-store exception', () => {
    expect(f.key()).not.toBeNull(); write(join(base, 'node_modules/a'), 'unbound'); refusal('deps-ancestor');
  });
  it('real-and-lexical-ancestors: a symlinked workspace cannot hide ancestor deps', () => {
    const aliasParent = join(base, 'alias-parent'), alias = join(aliasParent, 'workspace'); fs.mkdirSync(aliasParent); fs.symlinkSync(f.root, alias);
    const a = f.key({ root: alias }); expect(a).not.toBeNull(); write(join(aliasParent, 'node_modules/a'), 'unbound'); refusal('deps-ancestor', { root: alias });
  });
  it.each(['path', 'exec'])('all-node-prefix-ancestors: %s', kind => {
    const exec = write(join(base, 'other/node-prefix/bin/node'), native('exec')); fs.chmodSync(exec, 0o755);
    const extra = { execPath: exec }; expect(f.key(extra)).not.toBeNull();
    write(join(base, kind === 'path' ? 'node_modules/a' : 'other/node_modules/a'), 'unbound'); refusal('deps-ancestor', extra);
  });
  it('deps-symlink-escape and excluded .vite target', () => {
    const p = join(f.deps, 'link'); fs.symlinkSync(write(join(base, 'outside'), 'x'), p); expect(f.key()).toBeNull();
    fs.unlinkSync(p); fs.symlinkSync(write(join(f.deps, '.vite/a'), 'x'), p); expect(f.key()).toBeNull();
  });
  it('skips only top-level .vite and binds nested caches', () => {
    const a = f.key(); write(join(f.deps, '.vite/results'), 'ignored'); equal(a, f.key());
    write(join(f.deps, 'package/.vite/a'), 'bound'); const b = f.key(); different(a, b);
    write(join(f.deps, '.cache/a'), 'bound'); different(b, f.key());
  });
  it('snapshot-content-equality, presence-only marker and content-bound dependency store', () => {
    const dir = snapshot(), a = f.key({ runningRoot: dir }); equal(a, f.key({ runningRoot: dir }));
    write(join(dir, '.snapshot-complete'), 'time two'); equal(a, f.key({ runningRoot: dir }));
    write(join(dir, 'entry.mjs'), 'changed'); const b = f.key({ runningRoot: dir }); different(a, b);
    write(join(f.deps, 'package/a.js'), 'changed deps'); different(b, f.key({ runningRoot: dir }));
    fs.unlinkSync(join(dir, '.snapshot-complete')); refusal('harness-unknown', { runningRoot: dir });
  });
  it.each(['', 'relative', f => f.bins + '/', f => f.bins + '/./', f => join(base, 'unclassified')])('path-unlisted / path-relative / canonical: %s', value => {
    f.env.PATH = typeof value === 'function' ? value(f) : value; expect(f.key()).toBeNull();
  });
  it.each(['node', 'git', 'gh'])('path-nonnative-node and native magic: %s', name => {
    write(join(f.bins, name), '#!/bin/sh\nexit 0'); refusal(name === 'gh' ? 'runtime-shim-layout' : 'runtime-script');
  });
  it('path-order-bound: host entries retain ordering and duplicates', () => {
    f.env.PATH += ':/usr/bin:/bin'; const a = f.key(); f.env.PATH = f.bins + ':/bin:/usr/bin'; const b = f.key(); different(a, b);
    f.env.PATH += ':/usr/bin'; different(b, f.key());
  });
  it('path-node-prefix-binding: npm, npx and lib/node are bound', () => {
    let a = f.key(); for (const rel of ['bin/npm', 'bin/npx', 'lib/node/module']) { write(join(base, 'node-prefix', rel), 'new'); const b = f.key(); different(a, b); a = b; }
    fs.symlinkSync(base, join(base, 'node-prefix/escape')); expect(f.key()).toBeNull();
  });
  it('exec-prefix-isolation: same native bytes in separate prefixes bind paths and lib/node', () => {
    const a = f.key(), p = write(join(base, 'other-prefix/bin/node'), native('node')); fs.chmodSync(p, 0o755);
    const b = f.key({ execPath: p }); different(a, b); write(join(base, 'other-prefix/lib/node/a'), 'new'); different(b, f.key({ execPath: p }));
  });
  it('node-host-alias-split: PATH alias is rejected; execPath host realpath is exempt', () => {
    const alias = join(base, 'alias-bin'), port = { ...f.fs, realpathSync: p => p === f.bins || p === alias ? '/usr/bin' : f.fs.realpathSync(p) };
    refusal('runtime-path-unlisted', { fs: port });
    f.env.PATH = '/usr/bin';
    const exec = join(base, 'host-exec'), map = p => p.startsWith('/usr/bin/') ? join(f.bins, p.slice('/usr/bin/'.length)) : p;
    const hostPort = { ...f.fs, statSync: p => f.fs.statSync(map(p)), accessSync: p => f.fs.accessSync(map(p)),
      realpathSync: p => p === exec ? join(f.bins, 'node') : p === '/usr/bin' ? f.bins : f.fs.realpathSync(map(p)) };
    expect(f.key({ fs: hostPort, execPath: exec })).not.toBeNull();
  });
  it.each(['/', '/usr', '/usr/local', '/opt/homebrew'])('path-canonical-host-boundary refuses host prefix %s before walk', prefix => {
    const port = { ...f.fs, realpathSync: p => p === dirname(f.bins) ? prefix : f.fs.realpathSync(p) };
    refusal('runtime-path-unlisted', { fs: port });
  });
  it('unreadable-input and external call failure never produce keys', () => {
    expect(f.key({ fs: ioFault('openSync', p => p === join(f.deps, 'package/a.js')) })).toBeNull();
    expect(f.key({ git: () => ({ status: 1, stdout: tree }) })).toBeNull();
    expect(f.key({ git: () => ({ status: null, error: new Error('timeout'), stdout: tree }) })).toBeNull();
  });
  it('os-version-throws', () => { expect(f.key({ osVersion: () => { throw new Error('unavailable'); } })).toBeNull(); });
  it('live-proof-child-env: system git requires an absolute DEVELOPER_DIR and native developer Git', () => {
    const map = p => p === '/usr/bin/git' ? join(f.bins, 'git') : p;
    const port = { ...f.fs, lstatSync: p => f.fs.lstatSync(map(p)), openSync: (p, ...args) => f.fs.openSync(map(p), ...args),
      realpathSync: p => p === join(f.bins, 'git') ? '/usr/bin/git' : f.fs.realpathSync(p) };
    expect(f.key({ fs: port })).toBeNull();
    for (const value of [42, 'relative']) { f.env.DEVELOPER_DIR = value; expect(f.key({ fs: port })).toBeNull(); }
    f.env.DEVELOPER_DIR = join(base, 'developer'); write(join(f.env.DEVELOPER_DIR, 'usr/bin/git'), native('developer git'));
    expect(f.key({ fs: port })?.key).toMatch(/^[a-f0-9]{64}$/);
  });
  it('time-cap-boundary: at 120 seconds is accepted, over is refused', () => {
    for (const elapsed of [120000, 120001]) { let calls = 0; const id = f.key({ now: () => f.now() + (calls++ ? elapsed : 0) });
      if (elapsed === 120000) expect(id).not.toBeNull(); else expect(id).toBeNull(); }
  });
  it('oversized-file-before-allocation', () => {
    const path = join(f.deps, 'package/a.js'), open = vi.fn((...args) => f.fs.openSync(...args));
    const port = { ...f.fs, openSync: open, lstatSync: p => p === path ? new Proxy(f.fs.lstatSync(p), { get: (st, k) => k === 'size' ? 8 * 1024 ** 3 + 1 : typeof st[k] === 'function' ? st[k].bind(st) : st[k] }) : f.fs.lstatSync(p) };
    refusal('key-size-limit', { fs: port }); expect(open.mock.calls.some(([p]) => p === path)).toBe(false);
  });
});

// Opt-in real Git/renderer proof. Preparation copies inputs into an isolated temporary
// bundle; this test never scans the build checkout or reads live clones/dependencies.
describe.skipIf(process.env.SMOKE_SHARED_LIVE_PROOF !== '1')('live-proof', () => {
  it('live-proof: global-fsmonitor-helper-never-executes', () => {
    const bundle = process.env.SMOKE_SHARED_FIXTURE_BUNDLE;
    expect(typeof bundle).toBe('string'); expect(isAbsolute(bundle)).toBe(true);
    const gitBinary = join(bundle, 'bin/git'), repo = join(base, 'global-config-repo'), home = join(base, 'hostile-home');
    const template = join(base, 'empty-template'), marker = join(home, 'fsmonitor-marker');
    for (const dir of [repo, home, template]) fs.mkdirSync(dir, { recursive: true });
    const runEnv = { ...pins, HOME: home, PATH: join(bundle, 'bin') };
    const call = (args, env) => {
      const r = spawnSync(gitBinary, ['--no-replace-objects', '-C', repo, ...args], { env, encoding: 'utf8', timeout: 5000, maxBuffer: 1024 ** 2 });
      if (r.error || r.status !== 0) throw new Error(`fixture Git failed: ${r.error?.code ?? r.stderr}`); return r;
    };
    call(['init', '--quiet', `--template=${template}`], { ...runEnv, GIT_CONFIG_NOSYSTEM: '1' });
    write(join(repo, 'entry'), 'tracked fixture'); call(['add', 'entry'], { ...runEnv, GIT_CONFIG_NOSYSTEM: '1' });
    const helper = write(join(home, 'fsmonitor-helper'), '#!/bin/sh\nprintf executed > "$HOME/fsmonitor-marker"\nprintf \'fixture-token\\0\'\n');
    fs.chmodSync(helper, 0o755); write(join(home, '.gitconfig'), `[core]\nfsmonitor = ${helper}\n`);
    // Positive control: this exact temporary global config really executes its helper.
    call(['status', '--porcelain'], { ...runEnv, GIT_CONFIG_NOSYSTEM: '1' });
    expect(fs.readFileSync(marker, 'utf8')).toBe('executed'); fs.unlinkSync(marker);
    const calls = [], git = shared.sharedSmokeGit({ runEnv, run: (command, args, opts) => {
      expect(command).toBe('git'); calls.push(opts.env); return spawnSync(gitBinary, args, opts);
    } });
    for (const args of [['status', '--porcelain'], ['ls-files', '-v'], ['rev-parse', '--git-dir'], ['version'], ['status', '--porcelain']]) {
      const r = git.run('git', ['--no-replace-objects', '-C', repo, ...args], { encoding: 'utf8', timeout: 5000, maxBuffer: 1024 ** 2,
        env: git.env });
      expect(r.error).toBeUndefined(); expect(r.status).toBe(0);
      expect(fs.existsSync(marker)).toBe(false);
    }
    for (const env of calls) { expect(env.GIT_CONFIG_NOSYSTEM).toBe('1'); expect(env.GIT_CONFIG_GLOBAL).toBe('/dev/null'); }
  });
  it('live-proof: stable non-null evidence and a changed non-executable worktree hook', async () => {
    const bundle = process.env.SMOKE_SHARED_FIXTURE_BUNDLE;
    expect(typeof bundle).toBe('string'); expect(isAbsolute(bundle)).toBe(true);
    expect(fs.existsSync(join(bundle, 'control/.git'))).toBe(false);
    const control = join(base, 'control'), root = join(base, 'live-root'), candidate = join(root, 'candidate');
    const bins = join(base, 'live-prefix/bin'), store = join(base, 'dependency-store'), home = join(base, 'home'), empty = join(base, 'empty-template');
    for (const dir of [root, home, store, empty]) fs.mkdirSync(dir, { recursive: true });
    fs.cpSync(join(bundle, 'control'), control, { recursive: true }); fs.cpSync(join(bundle, 'bin'), bins, { recursive: true });
    write(join(store, 'package/index.js'), 'export {};');
    const setupEnv = { HOME: home, TMPDIR: base, PATH: bins, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(home, 'global-config'),
      GIT_AUTHOR_NAME: 'Fixture', GIT_AUTHOR_EMAIL: 'fixture@example.invalid', GIT_COMMITTER_NAME: 'Fixture', GIT_COMMITTER_EMAIL: 'fixture@example.invalid' };
    write(setupEnv.GIT_CONFIG_GLOBAL, '');
    const command = (dir, args, env = setupEnv) => {
      const r = spawnSync(join(bins, 'git'), ['--no-replace-objects', '-C', dir, ...args], { env, encoding: 'utf8', timeout: 10000, maxBuffer: 16 * 1024 ** 2 });
      if (r.error || r.status !== 0) throw new Error(`fixture Git ${args[0]} failed: ${r.error?.code ?? r.stderr}`); return r;
    };
    for (const dir of [root, control]) {
      write(join(dir, '.gitignore'), 'node_modules\ncandidate\n');
      command(dir, ['init', '--quiet', '--initial-branch=main', `--template=${empty}`]); command(dir, ['add', '.']); command(dir, ['commit', '--quiet', '-m', 'fixture']);
      fs.symlinkSync(store, join(dir, 'node_modules'));
      expect(command(dir, ['status', '--porcelain']).stdout).toBe('');
    }
    const head = command(root, ['rev-parse', 'HEAD']).stdout.trim(); command(root, ['worktree', 'add', '--quiet', '--detach', candidate, head]);
    fs.symlinkSync(store, join(candidate, 'node_modules'));
    const candidateGit = command(candidate, ['rev-parse', '--git-dir']).stdout.trim(); const hook = write(join(candidateGit, 'hooks/pre-commit'), '# harmless fixture\n');
    // Check the copied renderer/CLI closure against the bundle manifest before importing it.
    const manifest = JSON.parse(fs.readFileSync(join(bundle, 'manifest.json'), 'utf8'));
    for (const [rel, expected] of Object.entries(manifest)) expect(hash(fs.readFileSync(join(control, rel)))).toBe(expected);
    vi.stubEnv('HOME', home); vi.stubEnv('WE_CONTROL_CLONE', control);
    const { renderGhShimScript: render } = await import(/* @vite-ignore */ pathToFileURL(join(control, 'scripts/lib/gh-app-shim.mjs')).href);
    const shimDir = join(base, 'live-shim');
    const rendered = render({ realGhPath: join(bins, 'gh'), cachePath: join(base, 'token-cache'), ghThrottleCliPath: join(control, 'scripts/lib/gh-throttle.mjs'),
      refreshCliPath: join(control, 'scripts/lib/github-app-refresh-cli.mjs'), roleTable: {}, callerRoles: {}, personalFallbackPolicy: { personalFallback: 'refuse', source: { personalFallback: 'fixture' } } });
    const independent = JSON.parse(rendered.match(/^const REAL_GH_THROTTLE_CLI = (.+);$/m)[1]);
    expect(fs.realpathSync(independent)).toBe(join(control, 'scripts/lib/gh-throttle.mjs'));
    const recordedBlob = command(control, ['ls-tree', 'HEAD', '--', 'scripts/lib/gh-throttle.mjs']).stdout.split(' ')[2].split('\t')[0];
    expect(blob(fs.readFileSync(independent))).toBe(recordedBlob);
    fs.chmodSync(write(join(shimDir, 'gh'), rendered), 0o755);
    const env = { ...pins, HOME: home, TMPDIR: base, PATH: `${shimDir}:${bins}`, WE_SMOKE_LIVE_CLONE: root, DEVELOPER_DIR: join(base, 'developer'),
      WE_DAEMON_SMOKE_STATE_DIR: join(base, 'shared-store') };
    const options = { ...f, root, candidatePath: candidate, runningRoot: control, sha: head, runEnv: env, execPath: join(bins, 'node'), renderShim: render,
      git: (args, opts) => { expect(opts.env).toEqual({ ...env, GIT_AUTHOR_NAME: 'daemon-rebuild', GIT_AUTHOR_EMAIL: 'daemon-rebuild@localhost', GIT_COMMITTER_NAME: 'daemon-rebuild', GIT_COMMITTER_EMAIL: 'daemon-rebuild@localhost', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' });
        return spawnSync(join(bins, 'git'), args, opts); } };
    const identity = () => sharedSmokeIdentity({ ...options, git: shared.sharedSmokeGit({ run: (command, args, opts) => { expect(command).toBe('git'); return options.git(args, opts); }, runEnv: env }) }), a = identity(); equal(a, identity());
    console.log(`live-proof: stable ${a.key}`);
    const old = fs.readFileSync(hook);
    try { fs.appendFileSync(hook, '# changed\n'); const b = identity(); different(a, b); console.log(`live-proof: hook-changed ${b.key}`); }
    finally { write(hook, old); }
    for (const name of ['daemon-state-a', 'daemon-state-b']) { const p = join(base, name); fs.mkdirSync(p); env.WE_DAEMON_STATE_DIR = p; equal(a, identity()); }
    env.WE_DAEMON_SMOKE_STATE_DIR = join(base, 'another-shared-store'); different(a, identity());
  }, 60000);
});

describe('allowlist identity: renderer equality', () => {
  it('shim-real-renderer and shim-cache-location-equality', () => {
    shim(); const a = f.key(); const s = shim({ dir: join(base, 'other-shim'), cachePath: join(base, 'other-cache') }); equal(a, f.key());
    write(join(s.dir, 'extra'), 'x'); refusal('runtime-path-unlisted');
  });
  it.each(['REAL_GH', 'GH_THROTTLE_CLI', 'APP_REFRESH_CLI', 'REAL_GH_THROTTLE_CLI'])('shim-parameter-missing, duplicate and malformed-json: %s', name => {
    const s = shim(), bytes = fs.readFileSync(s.path, 'utf8'), line = bytes.split('\n').find(v => v.startsWith(`const ${name} = `));
    for (const value of [bytes.replace(line, ''), bytes + '\n' + line, bytes.replace(line, `const ${name} = invalid;`)]) { write(s.path, value); refusal('runtime-shim-layout'); }
  });
  it.each(['CACHE_PATH', 'ROLE_IDENTITIES', 'CALLER_ROLES', 'PERSONAL_FALLBACK_POLICY'])('shim-parameter-layout: %s', name => {
    const s = shim(), bytes = fs.readFileSync(s.path, 'utf8'), line = bytes.split('\n').find(v => v.startsWith(`const ${name} = `));
    write(s.path, bytes.replace(line, '')); refusal('runtime-shim-layout');
  });
  it.each(['\n// extra', "\nrequire('node:child_process').spawnSync('unbound');", "\nimport('outside');"])('shim-appended-spawn or extra imports: %s', extra => {
    const s = shim(); fs.appendFileSync(s.path, extra); refusal('runtime-shim-mismatch');
  });
  it('shim-marker-only', () => { const s = shim(); write(s.path, '#!/usr/bin/env node\n// AUTO-GENERATED by\n'); refusal('runtime-shim-layout'); });
  it('render-shim-throws', () => { shim(); expect(f.key({ renderShim: () => { throw new Error('render failed'); } })).toBeNull(); });
  it('shim-real-gh-script', () => { const s = shim(); write(s.options.realGhPath, '#!/bin/sh\nexit 0'); refusal('runtime-script'); });
  it.each(['realGhPath', 'ghThrottleCliPath', 'refreshCliPath'])('absolute-path-inputs in shim: %s', name => {
    for (const value of [42, 'relative']) { shim({ [name]: value }); expect(f.key()).toBeNull(); }
  });
  it.each(['ghThrottleCliPath', 'refreshCliPath', 'realThrottle'])('shim-cli-excluded-targets and real-gh-throttle-target-boundary: %s', name => {
    shim();
    for (const rel of ['.operations/cli', '.conveyor/cli', 'node_modules/.vite/cli', '.snapshot-complete', 'untracked-cli']) {
      const target = write(join(f.runningRoot, rel), 'unbound');
      const s = shim(name === 'realThrottle' ? {} : { [name]: target });
      // The independent renderer target is controlled by an injected, deterministic renderer port.
      let extra = {};
      if (name === 'realThrottle') { const real = fs.readFileSync(s.path, 'utf8').replace(/^const REAL_GH_THROTTLE_CLI = .+;$/m, `const REAL_GH_THROTTLE_CLI = ${JSON.stringify(target)};`); write(s.path, real); extra = { renderShim: () => real }; }
      refusal('runtime-target-unbound', extra);
      const alias = join(base, 'target-alias'); fs.symlinkSync(target, alias); shim({ [name === 'realThrottle' ? 'ghThrottleCliPath' : name]: alias }); refusal('runtime-target-unbound'); fs.unlinkSync(alias);
    }
  });
  it('shim-target-outside', () => { shim({ ghThrottleCliPath: write(join(base, 'outside-cli'), 'x') }); refusal('runtime-target-unbound'); });
  it('shim-target-sensitivity: policy, tables and native bytes', () => {
    shim(); let a = f.key();
    for (const changes of [{ roleTable: { worker: {} } }, { callerRoles: { smoke: 'worker' } }, { personalFallbackPolicy: { personalFallback: 'allow' } }]) {
      shim(changes); const b = f.key(); different(a, b); a = b;
    }
    write(join(f.bins, 'gh'), native('changed native gh')); different(a, f.key());
  });
  it.each(['realGhPath', 'ghThrottleCliPath', 'refreshCliPath', 'realThrottle'])('shim-lexical-target-binding: %s', name => {
    const s = shim(), a = f.key(), target = name === 'realThrottle' ? s.options.ghThrottleCliPath : s.options[name];
    const alias = join(base, 'lexical-target'); fs.symlinkSync(target, alias);
    if (name === 'realThrottle') { const rendered = fs.readFileSync(s.path, 'utf8').replace(/^const REAL_GH_THROTTLE_CLI = .+;$/m, `const REAL_GH_THROTTLE_CLI = ${JSON.stringify(alias)};`); write(s.path, rendered); different(a, f.key({ renderShim: () => rendered })); }
    else { shim({ [name]: alias }); different(a, f.key()); }
  });
});

describe('allowlist identity: frozen classes', () => {
  it('pins the exact environment, path and filesystem classes', () => {
    const values = 'USER LOGNAME HOME TMPDIR GIT_OPTIONAL_LOCKS XPC_FLAGS __CF_USER_TEXT_ENCODING OSLogRateLimit SSH_AUTH_SOCK DEVELOPER_DIR WE_DAEMON_MANAGED_CLONE WE_DAEMON_REBUILD_AS_JOB WE_DAEMON_RESTART_MIN_INTERVAL_MS WE_GITHUB_APP_ID WE_GITHUB_APP_INSTALLATION_ID WE_GITHUB_APP_ROLE WE_GH_AUTH_SOURCE WE_GH_AUTH_INSTALLATION LANE_POOL_CANONICAL_ORIGIN LANE_POOL_ROOT WE_DISPATCH_CWD_ROOT WE_DAEMON_SMOKE_STATE_DIR'.split(' ');
    expect(shared.SHARED_SMOKE_ENV_ALLOW).toEqual(Object.fromEntries([
      ...values.map(k => [k, 'value']), ...Object.keys(pins).map(k => [k, 'pinned']),
      ['SHELL', 'file'], ['WE_GITHUB_APP_PRIVATE_KEY_PATH', 'file'], ['WE_GITHUB_APP_KEY_DIR', 'dir'],
      ['GH_TOKEN', 'credential'], ['WE_GH_AUTH_TOKEN_HASH', 'credential'],
      ['WE_SMOKE_LIVE_CLONE', 'location'], ['WE_DAEMON_STATE_DIR', 'location'], ['PATH', 'path'],
    ]));
    expect(shared.SHARED_SMOKE_ENV_PINNED).toEqual(pins);
    expect(shared.SHARED_SMOKE_ENV_DELETED).toEqual(['WE_DAEMON_CLONE_LOCK_IGNORE_OWNERS', 'WE_DAEMON_REBUILD_READER']);
    expect(shared.SHARED_SMOKE_ENV_LOCATION).toEqual(['WE_SMOKE_LIVE_CLONE', 'WE_DAEMON_STATE_DIR']);
    expect(shared.SHARED_SMOKE_ENV_CREDENTIAL).toEqual(['GH_TOKEN', 'WE_GH_AUTH_TOKEN_HASH']);
    expect(shared.SHARED_SMOKE_GIT_CONFIG_ENV).toEqual({ GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' });
    expect(shared.SHARED_SMOKE_PATH_HOST).toEqual(['/usr/bin', '/bin', '/usr/sbin', '/sbin', '/opt/homebrew/bin', '/opt/homebrew/sbin', '/usr/local/bin']);
    expect(shared.SHARED_SMOKE_FS_EXCLUDED).toEqual(['.vite']);
    expect(shared.SHARED_SMOKE_IGNORED_STATE).toEqual(['.conveyor', '.operations', 'node_modules']);
    for (const [name, value] of Object.entries(shared)) if (name.startsWith('SHARED_SMOKE_')) expect(Object.isFrozen(value), name).toBe(true);
    const source = { ...f.env, WE_DAEMON_REBUILD_READER: 'reader', WE_DAEMON_CLONE_LOCK_IGNORE_OWNERS: 'owners' };
    const child = sharedRunEnv(source); expect(child).not.toBe(source); expect(child).toMatchObject(pins);
    for (const name of shared.SHARED_SMOKE_ENV_DELETED) expect(child).not.toHaveProperty(name);
    expect(source.WE_DAEMON_REBUILD_READER).toBe('reader');
  });
  it('pins every Git section, key and value rule', () => {
    expect(shared.SHARED_SMOKE_GIT_SECTIONS).toEqual(['core', 'remote', 'branch', 'extensions', 'gc', 'maintenance', 'user']);
    for (const [section, keys] of Object.entries({ CORE: ['repositoryformatversion', 'filemode', 'bare', 'logallrefupdates', 'ignorecase', 'precomposeunicode'],
      REMOTE: ['url', 'pushurl', 'fetch', 'push', 'tagopt', 'prune', 'prunetags', 'mirror', 'skipdefaultupdate'],
      BRANCH: ['remote', 'pushremote', 'merge', 'rebase'], EXTENSIONS: ['worktreeconfig'], GC: ['auto', 'autopacklimit', 'autodetach'], MAINTENANCE: ['auto'], USER: ['name', 'email'] })) {
      expect(shared[`SHARED_SMOKE_GIT_${section}_KEYS`]).toEqual(keys);
    }
    expect(shared.SHARED_SMOKE_GIT_VALUE_RULES).toEqual({ boolean: '^(true|false)$', format: '^[01]$', integer: '^(0|[1-9][0-9]*)$;max=2147483647',
      name: '^[A-Za-z0-9_-]+$', user: '^[A-Za-z0-9._@+-]+$', merge: '^refs/heads/[A-Za-z0-9_-]+$',
      url: 'https://host[/path] or git@host:path;host=[A-Za-z0-9._-]+,not-leading-dot-or-dash;path=[A-Za-z0-9._/-]+,not-leading-dash',
      refspec: '\\+?refs/[A-Za-z0-9._/*-]+:refs/[A-Za-z0-9._/*-]+;zero-or-one-star-per-side;no-..-//-@{-or-dot-components',
      tagopt: '--tags|--no-tags', branchRemote: 'name|.' });
  });
});

describe('allowlist identity: env and credentials', () => {
  it.each(['NODE_PATH', 'NODE_OPTIONS', 'LD_PRELOAD', 'DYLD_INSERT_LIBRARIES', 'GITHUB_TOKEN', 'FOO', 'GIT_CONFIG_COUNT', 'GIT_CONFIG_NOSYSTEM', 'GIT_CONFIG_GLOBAL', 'WE_DAEMON_REBUILD_READER'])('env-unlisted-cases: %s refuses before Git', name => {
    f.env[name] = name === 'LD_PRELOAD' ? '/a.so:/b.so' : ''; refusal('env-unlisted'); expect(f.git).not.toHaveBeenCalled();
    expect(f.logs.join('')).not.toContain('/a.so');
  });
  it.each(Object.keys(pins))('pinned-env-literals: %s rejects missing and different values', name => {
    delete f.env[name]; refusal('env-pin-mismatch'); f.env[name] = 'wrong'; refusal('env-pin-mismatch');
  });
  it.each(['SHELL', 'WE_GITHUB_APP_PRIVATE_KEY_PATH'])('env-class-binding file: %s', name => {
    f.env[name] = write(join(base, name), 'one'); const a = f.key(); write(f.env[name], 'two'); different(a, f.key());
    f.env[name] = 'relative'; refusal('env-file-unbound'); f.env[name] = base; refusal('env-file-unbound');
    f.env[name] = write(join(base, 'large'), Buffer.alloc(4 * 1024 ** 2 + 1)); refusal('env-file-unbound');
  });
  it('key-dir-location-bound and env-class-binding dir', () => {
    const a = join(base, 'keys-a'), b = join(base, 'keys-b'); write(join(a, 'key'), 'one'); write(join(b, 'key'), 'one');
    f.env.WE_GITHUB_APP_KEY_DIR = a; const before = f.key(); f.env.WE_GITHUB_APP_KEY_DIR = b; different(before, f.key());
    const after = f.key(); write(join(b, 'key'), 'two'); different(after, f.key()); fs.mkdirSync(join(b, 'nested')); refusal('env-dir-unbound');
  });
  it.each(['USER', 'WE_GITHUB_APP_ROLE', 'WE_DAEMON_SMOKE_STATE_DIR'])('env-class-binding value: %s', name => {
    const a = f.key(); f.env[name] = 'different'; different(a, f.key());
  });
  it.each(['GH_TOKEN', 'WE_GH_AUTH_TOKEN_HASH'])('credential-provenance: absent, minted, inherited and empty %s', name => {
    const absentKey = f.key(); f.env[name] = 'one'; const inherited = f.key();
    const minted = f.key({ refresh: { applied: true, before: {}, after: { [name]: 'one' } } });
    different(absentKey, inherited); different(absentKey, minted); different(inherited, minted);
    f.env[name] = 'two'; equal(minted, f.key({ refresh: { applied: true, before: { [name]: 'one' }, after: { [name]: 'two' } } }));
    f.env[name] = ''; const empty = f.key(); different(minted, empty); different(absentKey, empty);
    for (const before of [{}, { [name]: 'nonempty' }]) equal(empty, f.key({ refresh: { applied: true, before, after: { [name]: '' } } }));
    equal(empty, f.key({ refresh: { applied: false, before: {}, after: { [name]: '' } } }));
  });
  it('state-dir-location-equality and isolated equal-key proof', () => {
    f.env.WE_DAEMON_STATE_DIR = base;
    const a = f.key(); for (const name of ['state-a', 'state-b']) { const dir = join(base, name); fs.mkdirSync(dir); f.env.WE_DAEMON_STATE_DIR = dir; equal(a, f.key()); }
    f.env.WE_DAEMON_STATE_DIR = f.root; equal(a, f.key());
    refusal('env-location-unbound', { tempDir: () => f.runningRoot });
    f.env.WE_DAEMON_SMOKE_STATE_DIR = join(base, 'shared-a'); const b = f.key(); f.env.WE_DAEMON_SMOKE_STATE_DIR = join(base, 'shared-b'); different(b, f.key());
  });
  it.each(['HOME', 'WE_SMOKE_LIVE_CLONE', 'WE_DAEMON_STATE_DIR'])('absolute-path-inputs: %s', name => {
    for (const value of [42, 'relative']) { f.env[name] = value; expect(f.key()).toBeNull(); }
    delete f.env[name]; if (name === 'HOME') expect(f.key()).toBeNull();
  });
  it('env location realpath must match the owner', () => { f.env.WE_SMOKE_LIVE_CLONE = f.candidatePath; refusal('env-location-unbound'); });
  it('location presence separates check behavior while validated path aliases share identity', async () => {
    for (const name of shared.SHARED_SMOKE_ENV_LOCATION) {
      fs.rmSync(join(f.stateDir, 'smoke-shared'), { recursive: true, force: true });
      f.env[name] = name === 'WE_SMOKE_LIVE_CLONE' ? f.root : base;
      const present = f.key(), alias = join(base, name + '-alias');
      fs.symlinkSync(f.env[name], alias); f.env[name] = alias; equal(present, f.key());
      expect(publishSharedPass({ ...f.store(), result: pass(), canPublish })).toBe(true);
      delete f.env[name]; different(present, f.key());
      f.run.mockClear(); f.runEnvironment.mockClear();
      await f.smoke();
      expect(f.run).toHaveBeenCalledWith(expect.objectContaining({ reuseCode: false }));
      expect(f.runEnvironment).not.toHaveBeenCalled();
    }
  });
});

describe('allowlist identity: preflight and Git evidence', () => {
  it('post-preflight config swaps cannot execute fsmonitor and still refuse a dirty candidate', () => {
    const dir = f.candidatePath, template = join(base, 'empty-template'), marker = join(base, 'fsmonitor-marker');
    fs.mkdirSync(template);
    const env = { HOME: base, PATH: '/usr/bin:/bin', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' };
    const nativeGit = args => {
      const result = spawnSync('git', args, { env, encoding: 'utf8', timeout: 5000, maxBuffer: 1024 ** 2 });
      expect(result.error).toBeUndefined(); expect(result.status, result.stderr).toBe(0); return result;
    };
    nativeGit(['-C', dir, 'init', '--quiet', `--template=${template}`]);
    const local = join(dir, '.git/config'), worktree = join(dir, '.git/config.worktree');
    const clean = fs.readFileSync(local, 'utf8') + '\n[extensions]\nworktreeConfig = true\n';
    const helper = write(join(base, 'fsmonitor-helper'), '#!/bin/sh\nprintf executed > "$HOME/fsmonitor-marker"\nprintf \'fixture-token\\0\'\n');
    fs.chmodSync(helper, 0o755);
    for (const target of [local, worktree]) {
      write(local, clean); write(worktree, '[core]\nfilemode = true\n');
      const saved = fs.readFileSync(target, 'utf8'), hostile = saved + `\n[core]\nfsmonitor = ${helper}\n`;
      // Positive control proves this config and helper execute without the override.
      write(target, hostile); nativeGit(['-C', dir, 'status', '--porcelain']);
      expect(fs.readFileSync(marker, 'utf8')).toBe('executed'); fs.unlinkSync(marker); write(target, saved);
      let swapped = false;
      const identity = f.key({ git: (args, opts) => {
        if (args[2] === dir && args.includes('status')) {
          // The identity preflight has already accepted the benign config.
          write(target, hostile); swapped = true;
          return nativeGit(args);
        }
        return f.git(args, opts);
      } });
      expect(swapped).toBe(true);
      expect(fs.existsSync(marker)).toBe(false);
      expect(identity).toBeNull();
      expect(f.alerts.at(-1)).toMatchObject({ name: 'smoke-shared-off', reason: 'candidate-dirty' });
      write(target, saved);
    }
  });
  it('global-config-isolation-before-every-git-probe', () => {
    const spawns = [];
    expect(f.key({ git: (args, opts) => { spawns.push(opts.env); return f.git(args, opts); } })?.key).toMatch(/^[a-f0-9]{64}$/);
    expect(spawns.length).toBeGreaterThan(0);
    for (const env of spawns) {
      expect(env.GIT_CONFIG_NOSYSTEM).toBe('1'); expect(env.GIT_CONFIG_GLOBAL).toBe('/dev/null');
    }
  });
  it('git-port-exact-env rejects an opaque makeGit port with inherited additions before its first spawn', () => {
    const spawn = vi.fn((args, opts) => f.git(args, opts));
    const git = makeGit({ run: spawn, cwd: f.root, env: { ...f.env, GIT_CONFIG_COUNT: '1' } });
    expect(sharedSmokeIdentity({ ...f, runEnv: f.env, git })).toBeNull();
    expect(spawn).not.toHaveBeenCalled();
  });
  it('git-port-exact-env refuses a stale port after refresh; a reconstructed port uses only refreshed names', () => {
    const run = vi.fn((args, opts) => f.git(args, opts)), old = shared.sharedSmokeGit({ run: (command, args, opts) => { expect(command).toBe('git'); return run(args, opts); }, runEnv: f.env });
    f.env.GH_TOKEN = 'refreshed';
    expect(sharedSmokeIdentity({ ...f, runEnv: f.env, git: old })).toBeNull(); expect(run).not.toHaveBeenCalled();
    const git = shared.sharedSmokeGit({ run: (command, args, opts) => { expect(command).toBe('git'); return run(args, opts); }, runEnv: f.env }); expect(sharedSmokeIdentity({ ...f, runEnv: f.env, git })).not.toBeNull();
    for (const [, opts] of run.mock.calls) expect(opts.env.GH_TOKEN).toBe('refreshed');
  });
  it('git-port-exact-env: an inherited base extra is never forwarded', () => {
    const baseEnv = { ...f.env, BASE_EXTRA: 'unbound' }, spawns = [];
    const git = (args, opts) => { spawns.push(opts.env); return f.git(args, opts); };
    expect(f.key({ env: baseEnv, git })?.key).toMatch(/^[a-f0-9]{64}$/);
    expect(spawns.length).toBeGreaterThan(0); for (const env of spawns) expect(env).not.toHaveProperty('BASE_EXTRA');
  });
  it('preflight-before-git: linked candidate fsmonitor never spawns', () => {
    const dir = linked(); write(join(dir, 'config.worktree'), '[core]\nfsmonitor = marker\n');
    refusal('git-config-unlisted'); expect(f.git).not.toHaveBeenCalled();
  });
  it('linked-worktree-git-files accepts missing local config and binds present files', () => {
    const dir = linked(), a = f.key(); expect(a).not.toBeNull();
    write(join(dir, 'config'), '[user]\nname = Fixture\n'); const b = f.key(); different(a, b);
    write(join(dir, 'hooks/pre-commit'), 'arbitrary non-config bytes'); different(b, f.key());
    fs.unlinkSync(join(f.root, '.git/config')); expect(f.key()).toBeNull();
  });
  it.each(['symlink', 'file'])('hooks-directory-lstat rejects %s before readdir', kind => {
    const hooks = join(f.root, '.git/hooks'); if (kind === 'symlink') fs.symlinkSync(base, hooks); else write(hooks);
    const readdir = vi.fn(p => { if (p === hooks) throw new Error('must not readdir'); return f.fs.readdirSync(p); });
    expect(f.key({ fs: { ...f.fs, readdirSync: readdir } })).toBeNull(); expect(readdir.mock.calls.some(([p]) => p === hooks)).toBe(false);
  });
  it.each(['config', 'config.worktree', 'hooks/pre-commit'])('linked-worktree-git-files rejects nonregular %s', rel => {
    const dir = linked(); for (const kind of ['symlink', 'directory']) {
      const p = join(dir, rel); fs.mkdirSync(dirname(p), { recursive: true });
      if (kind === 'symlink') fs.symlinkSync(join(f.root, '.git/config'), p); else fs.mkdirSync(p);
      expect(f.key()).toBeNull(); fs.rmSync(p, { recursive: true });
    }
  });
  it('preflight rejects git-dir disagreement after filesystem discovery', () => {
    linked(); f.repos.get(f.candidatePath).gitDir = f.root; expect(f.key()).toBeNull();
  });
  it.each(['loose', 'packed', 'malformed packed'])('replace-tree-substitution: %s', kind => {
    if (kind === 'loose') write(join(f.root, '.git/refs/replace', tree), 'd'.repeat(40));
    else write(join(f.root, '.git/packed-refs'), kind === 'packed' ? `${sha} refs/replace/${tree}\n` : 'not packed refs\n');
    refusal('git-replace-unbound'); expect(f.git).not.toHaveBeenCalled();
  });
  it.each(['candidate', 'harness'])('raw-blob-oid: %s bytes cannot be transformed by a clean filter', kind => {
    const dir = kind === 'candidate' ? f.candidatePath : f.runningRoot; expect(f.key()).not.toBeNull();
    write(join(dir, 'entry.mjs'), 'modified bytes'); expect(f.key()).toBeNull();
    expect(f.git.mock.calls.every(([args]) => !args.includes('hash-object'))).toBe(true);
  });
  it('harness-filemode-false-chmod refuses executable drift even with clean status', () => {
    write(join(f.runningRoot, '.git/config'), '[core]\nfilemode = false\n');
    const a = f.key(); fs.chmodSync(join(f.runningRoot, 'entry.mjs'), 0o755); refusal('harness-dirty');
    fs.chmodSync(join(f.runningRoot, 'entry.mjs'), 0o644); equal(a, f.key());
  });
  it.each(['dirty', 'untracked'])('harness-dirty: %s', kind => { f.repos.get(f.runningRoot).status = kind === 'dirty' ? ' M entry.mjs\0' : '?? new\0'; refusal('harness-dirty'); });
  it.each(['120000', '160000'])('refuses tracked external symlinks and submodules: %s', mode => {
    f.repos.get(f.runningRoot).entries = `${mode} blob ${sha}\tentry.mjs\0`; expect(f.key()).toBeNull();
  });
  it.each(['h', 'S'])('hidden index flags: %s', flag => { f.repos.get(f.candidatePath).flags = `${flag} entry.mjs\0`; refusal('candidate-index-flags'); });
  it('untracked dependencies and actual candidate bytes', () => { f.repos.get(f.candidatePath).status = '?? node_modules\0'; refusal('candidate-dirty'); });
  it('nonexecutable-hook-bound and hook-unbound-local-helper', () => {
    const hook = write(join(f.root, '.git/hooks/pre-commit'), '#!/bin/sh\nhelper\n'), a = f.key();
    fs.appendFileSync(hook, '# harmless\n'); different(a, f.key());
    fs.chmodSync(hook, 0o755); f.git.mockClear(); refusal('hook-executable-unbound'); expect(f.git).not.toHaveBeenCalled();
    write(join(f.root, '.git/helper'), 'changed helper'); refusal('hook-executable-unbound');
  });
});

describe('v4 store compatibility and bounds', () => {
  it('size-cap-boundary: 8 GiB is valid, one byte over refuses', () => {
    const budget = shared.sharedSmokeBudget(f.now); budget.consume(8 * 1024 ** 3); expect(budget.remaining()).toBe(0);
    expect(f.key()?.key).toMatch(/^[a-f0-9]{64}$/); expect(() => budget.consume(1)).toThrow('key-size-limit');
  });
  it('entry-cap-boundary: 500,000 entries are valid, the next refuses', () => {
    const budget = shared.sharedSmokeBudget(f.now);
    for (let n = 0; n < 500000; n++) budget.entry();
    expect(() => budget.check()).not.toThrow(); expect(() => budget.entry()).toThrow('key-size-limit');
  });
  it('preflight-runtime rejects unclassified PATH before any Git spawn', () => {
    f.env.PATH = 'relative'; expect(f.key()).toBeNull(); expect(f.git).not.toHaveBeenCalled();
  });
  it('v4 digest-only roundtrip rejects changed deps, changed keys and v3 records', () => {
    const i = f.key(), options = { ...f.store(), result: pass(), canPublish };
    expect(publishSharedPass(options)).toBe(true);
    const path = join(f.stateDir, 'smoke-shared', `${i.key}.pass.json`), record = JSON.parse(fs.readFileSync(path));
    expect(Object.keys(record.components)).toEqual(['tree', 'harness', 'deps', 'env', 'files', 'runtime']);
    expect(readSharedPass(f.store())).toEqual(record);
    for (const change of [r => { r.components.deps = 'f'.repeat(64); }, r => { r.key = 'f'.repeat(64); },
      r => { r.components.nodeModules = r.components.deps; delete r.components.deps; },
      r => { r.key = hash(JSON.stringify(['smoke-shared/1', r.tree, ...Object.values(r.components).slice(1)])); }]) {
      const r = structuredClone(record); change(r); write(path, JSON.stringify(r)); expect(readSharedPass(f.store())).toBeNull();
    }
  });
  it('quarantine-pruning: young empty and every nonempty quarantine survive', () => {
    const options = { ...f.store(), result: pass(), canPublish }; expect(publishSharedPass(options)).toBe(true);
    const dir = join(f.stateDir, 'smoke-shared'), prefix = options.identity.key + '.lock.stale-';
    const young = join(dir, prefix + '00000001'), old = join(dir, prefix + '00000002'), nonempty = join(dir, prefix + '00000003');
    fs.mkdirSync(young); fs.mkdirSync(old); write(join(nonempty, 'owner.json'), 'evidence');
    fs.utimesSync(young, 0, new Date(f.now() - 86399999));
    for (const p of [old, nonempty]) fs.utimesSync(p, 0, new Date(f.now() - 86400000));
    expect(publishSharedPass(options)).toBe(true); expect(fs.existsSync(young)).toBe(true); expect(fs.existsSync(old)).toBe(false);
    expect(fs.readFileSync(join(nonempty, 'owner.json'), 'utf8')).toBe('evidence');
  });
  it('file-growth-bounded-read refuses growth without allocating the reported size', () => {
    const p = join(f.deps, 'package/a.js'), reads = [], fds = new Set();
    const port = { ...f.fs, openSync: (path, ...args) => { const fd = f.fs.openSync(path, ...args); if (path === p) fds.add(fd); return fd; },
      readSync: (fd, buffer, offset, length, position) => { if (fds.has(fd)) { reads.push(length); buffer.fill(0x61, offset, offset + length); return length; } return f.fs.readSync(fd, buffer, offset, length, position); },
      closeSync: fd => { fds.delete(fd); return f.fs.closeSync(fd); } };
    expect(f.key({ fs: port })).toBeNull(); expect(Math.max(...reads)).toBeLessThanOrEqual(fs.statSync(p).size + 1);
  });
});

describe('K4: role eligibility precedes identity and store IO', () => {
  it.each(['kill switch', 'disabled', 'reuse disabled', 'gate disabled', 'comparison', 'unproven changed files', 'unmanaged',
    'pool root', 'lane component', 'cross-field settings', 'missing settings', 'missing managed root'])('off: %s', async kind => {
    let extra = {};
    if (kind === 'kill switch') f.env.WE_REBUILD_SMOKE_SHARED = '0';
    if (kind === 'disabled') extra.settings = { ...settings, enabled: false };
    if (kind === 'reuse disabled') extra.reuseEnabled = false;
    if (kind === 'gate disabled') extra.gateEnabled = false;
    if (kind === 'comparison') extra.label = 'freshComparison';
    if (kind === 'unproven changed files') extra.changedFiles = [];
    if (kind === 'unmanaged') delete f.env.WE_DAEMON_MANAGED_CLONE;
    if (kind === 'pool root') extra.root = write(join(f.env.LANE_POOL_ROOT, 'managed/.keep')) && dirname(join(f.env.LANE_POOL_ROOT, 'managed/.keep'));
    if (kind === 'lane component') { extra.root = join(base, 'lane-3/managed'); fs.mkdirSync(extra.root, { recursive: true }); }
    if (kind === 'cross-field settings') extra.settings = { ...settings, leaderHeartbeatMs: 100000, leaderStaleMs: 180000 };
    if (kind === 'missing settings') extra.settings = undefined;
    if (kind === 'missing managed root') extra.root = join(base, 'missing');
    const identity = vi.fn(() => { throw new Error('must not compute identity'); });
    const outcome = await f.smoke({ ...extra, identity });
    expect(outcome.role).toBe('off'); expect(outcome.reason).toEqual(expect.any(String)); expect(identity).not.toHaveBeenCalled();
    expect(fs.existsSync(f.stateDir)).toBe(false); expect(f.alerts.some(x => x.name === 'smoke-shared-off')).toBe(true);
  });
  // Cascade fallback itself belongs to S2. S1 refuses unresolved invalid leaves, never guessing a value.
  it.each([['passTtlMs', -1], ['passTtlMs', 86400001], ['followerMaxWaitMs', -1], ['followerMaxWaitMs', 86400001],
    ['followerPollMs', 999], ['followerPollMs', 60001], ['ownRunMinMs', -1], ['ownRunMinMs', 3000001],
    ['leaderHeartbeatMs', 999], ['leaderHeartbeatMs', 300001], ['leaderStaleMs', 9999], ['leaderStaleMs', 3600001],
    ['enabled', 'true'], ['followerPollMs', 1000.5]])('invalid %s=%j disables sharing', async (key, value) => {
    const result = await f.smoke({ settings: { ...settings, [key]: value } }); expect(result).toMatchObject({ role: 'off', reason: 'settings-invalid' });
  });
});

describe('F1: durable pass-only store', () => {
  const publish = extra => publishSharedPass({ ...f.store(), result: pass(), canPublish, ...extra });
  const file = () => join(f.stateDir, 'smoke-shared', `${f.key().key}.pass.json`);
  it('record replacement and concurrent growth miss with bounded descriptor reads and run full smoke', async () => {
    for (const kind of ['fifo', 'growth', 'oversized']) {
      expect(publish()).toBe(true);
      const path = file(), descriptors = new Set(), closed = [], reads = [];
      let grew = false;
      if (kind === 'oversized') fs.writeFileSync(path, Buffer.alloc(65537));
      const port = { ...f.fs,
        openSync: (p, flags, ...args) => {
          if (p === path && typeof flags === 'number') {
            expect(flags & fs.constants.O_NONBLOCK).toBe(fs.constants.O_NONBLOCK);
            expect(flags & fs.constants.O_NOFOLLOW).toBe(fs.constants.O_NOFOLLOW);
            const fd = fs.openSync(p, flags, ...args); descriptors.add(fd); return fd;
          }
          return f.fs.openSync(p, flags, ...args);
        },
        fstatSync: fd => {
          const st = fs.fstatSync(fd);
          // Model a FIFO substituted between lstat and the nonblocking open.
          return descriptors.has(fd) && kind === 'fifo' ? { ...st, isFile: () => false } : st;
        },
        readFileSync: (p, ...args) => {
          if (p === path || descriptors.has(p)) throw new Error('unbounded record read');
          return f.fs.readFileSync(p, ...args);
        },
        readSync: (fd, bytes, offset, length, position) => {
          if (descriptors.has(fd)) {
            reads.push(length);
            if (kind === 'growth' && !grew) { grew = true; fs.appendFileSync(path, Buffer.alloc(65537)); }
          }
          return fs.readSync(fd, bytes, offset, length, position);
        },
        closeSync: fd => { if (descriptors.delete(fd)) closed.push(fd); return fs.closeSync(fd); },
      };
      expect(readSharedPass(f.store({ fs: port }))).toBeNull();
      expect(closed.length).toBe(1); expect(descriptors.size).toBe(0);
      if (kind === 'growth') { expect(grew).toBe(true); expect(reads.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(65537); }
      else expect(reads).toEqual([]);
      f.run.mockClear(); f.runEnvironment.mockClear();
      await f.smoke({ fs: port });
      expect(f.run).toHaveBeenCalledWith(expect.objectContaining({ reuseCode: false }));
      expect(f.runEnvironment).not.toHaveBeenCalled();
    }
  });
  it('pruning preserves unrecognized, foreign-owned and directory evidence and only unlinks owned generated files', () => {
    expect(publish()).toBe(true);
    const dir = dirname(file()), generated = `.${'d'.repeat(64)}.pass.json.123.12345678.tmp`;
    const removable = write(join(dir, generated), 'partial');
    const foreign = write(join(dir, generated.replace('.123.', '.456.')), 'foreign');
    const unknown = write(join(dir, 'operator.tmp'), 'operator');
    const nested = join(dir, 'unrecognized.tmp'), generatedDir = join(dir, generated.replace('.123.', '.789.'));
    const passDir = join(dir, 'c'.repeat(64) + '.pass.json');
    for (const p of [nested, generatedDir, passDir]) write(join(p, 'evidence'), 'keep');
    for (const p of [removable, foreign, unknown, nested, generatedDir, passDir]) fs.utimesSync(p, 0, new Date(f.now() - 86400001));
    const unlinked = [], recursivePrune = vi.fn(() => { throw new Error('recursive prune forbidden'); }), port = { ...f.fs,
      lstatSync: p => { const st = f.fs.lstatSync(p); return p === foreign ? { ...st, isFile: () => true, uid: st.uid + 1 } : st; },
      unlinkSync: p => { unlinked.push(p); return fs.unlinkSync(p); },
      rmSync: recursivePrune,
    };
    expect(publish({ fs: port })).toBe(true);
    expect(recursivePrune).not.toHaveBeenCalled();
    expect(unlinked).toContain(removable); expect(fs.existsSync(removable)).toBe(false);
    for (const p of [foreign, unknown]) expect(fs.readFileSync(p, 'utf8')).toBe(p === foreign ? 'foreign' : 'operator');
    for (const p of [nested, generatedDir, passDir]) expect(fs.readFileSync(join(p, 'evidence'), 'utf8')).toBe('keep');
  });
  it('round trips a digest-only record and uses the stricter TTL', () => {
    expect(publish()).toBe(true); const r = readSharedPass(f.store()); expect(r?.key).toBe(f.key().key);
    expect(Object.keys(r)).toEqual(['schema', 'key', 'sha', 'tree', 'passedAt', 'components', 'leader', 'timings']);
    const bytes = fs.readFileSync(file(), 'utf8');
    for (const value of [base, f.env.USER, 'worker', 'native node bytes', 'export const a = 1;']) expect(bytes).not.toContain(value);
    f.advance(3600000); expect(readSharedPass(f.store({ reuseHours: 1 }))).toBeNull();
  });
  it.each(['json', 'schema', 'filename key', 'computed key', 'sha', 'tree', 'future', 'expired', 'invalid date', 'missing component', 'tmp only', 'git failure'])('misses %s', kind => {
    publish(); const path = file(), r = JSON.parse(fs.readFileSync(path, 'utf8')); let extra = {};
    if (kind === 'json') fs.writeFileSync(path, '{');
    else if (kind === 'tmp only') fs.renameSync(path, path + '.tmp');
    else {
      if (kind === 'schema') r.schema = 2;
      if (kind === 'filename key') r.key = 'f'.repeat(64);
      if (kind === 'computed key') extra.identity = { ...f.key(), key: 'e'.repeat(64) };
      if (kind === 'sha') r.sha = 'not sha';
      if (kind === 'tree') r.tree = 'f'.repeat(40);
      if (kind === 'future') r.passedAt = new Date(f.now() + 1).toISOString();
      if (kind === 'expired') r.passedAt = new Date(f.now() - settings.passTtlMs).toISOString();
      if (kind === 'invalid date') r.passedAt = 'invalid';
      if (kind === 'missing component') delete r.components.env;
      if (kind === 'git failure') extra.treeOf = () => { throw new Error('git failed'); };
      fs.writeFileSync(path, JSON.stringify(r));
    }
    expect(readSharedPass(f.store(extra))).toBeNull();
  });
  it.each(['failed', 'cached', 'disabled', 'skipped', 'incomplete', 'unauthorized'])('does not publish %s', kind => {
    const result = pass();
    if (kind === 'failed') result.verdict = 'code';
    if (kind === 'cached') result.cached = true;
    if (kind === 'disabled') result.disabled = true;
    if (kind === 'skipped') result.smoke.results[0].skipped = true;
    if (kind === 'incomplete') result.smoke.results.pop();
    expect(publish({ result, canPublish: kind === 'unauthorized' ? undefined : canPublish })).toBe(false);
    expect(fs.existsSync(file())).toBe(false);
  });
  it.each(['mkdirSync', 'renameSync', 'fsyncSync'])('reports %s failure, never exposing an incomplete file', method => {
    expect(publish({ fs: ioFault(method, () => true) })).toBe(false);
    expect(readSharedPass(f.store())).toBeNull(); expect(f.alerts.some(x => x.name === 'smoke-shared-store-error')).toBe(true);
  });
  it('fsyncs file before rename and directory after, pruning only aged recognized entries', () => {
    const order = [], spyFs = { ...fs, fsyncSync: fd => { order.push('sync'); fs.fsyncSync(fd); },
      renameSync: (...args) => { order.push('rename'); fs.renameSync(...args); } };
    expect(publish({ fs: spyFs })).toBe(true); expect(order).toEqual(['sync', 'rename', 'sync']);
    const dir = dirname(file()), oldPass = write(join(dir, 'e'.repeat(64) + '.pass.json'), '{}'), oldTmp = write(join(dir, `.${'e'.repeat(64)}.pass.json.123.12345678.tmp`), 'partial');
    const oldLock = join(dir, 'f'.repeat(64) + '.lock.stale-12345678'); fs.mkdirSync(oldLock);
    const keep = write(join(dir, 'operator.txt'), 'keep'), fresh = write(join(dir, `.${'e'.repeat(64)}.pass.json.123.87654321.tmp`), 'fresh');
    for (const p of [oldPass, oldTmp, oldLock, keep]) fs.utimesSync(p, 0, new Date(f.now() - 86400001));
    fs.utimesSync(fresh, 0, new Date(f.now())); publish();
    for (const p of [oldPass, oldTmp, oldLock]) expect(fs.existsSync(p)).toBe(false);
    expect(fs.existsSync(keep)).toBe(true); expect(fs.existsSync(fresh)).toBe(true);
  });
  it('preserves the previous pass bytes and mtime on a failed run', () => {
    publish(); const before = fs.readFileSync(file()), mtime = fs.statSync(file()).mtimeMs;
    expect(publish({ result: { verdict: 'code' } })).toBe(false);
    expect(fs.readFileSync(file())).toEqual(before); expect(fs.statSync(file()).mtimeMs).toBe(mtime);
  });
});

describe('F2: bounded single-flight with token ownership', () => {
  const lockPath = () => join(f.stateDir, 'smoke-shared', `${f.key().key}.lock`);
  function owner({ heartbeatAt = f.now(), host = 'fixture-host', pid = 456, token = 'd'.repeat(32), ...rest } = {}) {
    write(join(lockPath(), 'owner.json'), JSON.stringify({ token, host, pid, stateKey: 'other-daemon', startedAt: f.now(), heartbeatAt, ...rest }));
  }
  it.each([true, false])('concurrent deferred leader pass=%s', async succeeds => {
    let finish, started;
    const began = new Promise(r => { started = r; }), result = new Promise(r => { finish = r; });
    const run = vi.fn(async () => { started(); return result; });
    const leader = f.smoke({ run }); await began;
    const follower = f.smoke({ run: f.run, sleep: async ms => { finish(succeeds ? pass() : { verdict: 'code' }); await leader; f.advance(ms); } });
    const [a, b] = await Promise.all([leader, follower]);
    expect(a.role).toBe('leader'); expect(b.role).toBe(succeeds ? 'follower' : 'leader');
    expect(b.hit).toBe(succeeds); expect(run.mock.calls.length + f.run.mock.calls.length).toBe(succeeds ? 1 : 2);
  });
  it.each(['dead pid', 'stale heartbeat', 'ownerless expired'])('reclaims %s', async kind => {
    if (kind === 'ownerless expired') { fs.mkdirSync(lockPath(), { recursive: true }); fs.utimesSync(lockPath(), 0, new Date(f.now() - 60000)); }
    else owner({ heartbeatAt: kind === 'stale heartbeat' ? f.now() - settings.leaderStaleMs : f.now() });
    const result = await f.smoke({ pidAlive: () => kind !== 'dead pid' });
    expect(result.role).toBe('leader'); expect(f.run).toHaveBeenCalledTimes(1); expect(fs.existsSync(lockPath())).toBe(false);
  });
  it.each(['live', 'ownerless young', 'malformed owner', 'unreadable owner', 'unknown pid'])('holds %s and runs own at bound', async kind => {
    if (kind === 'ownerless young') { fs.mkdirSync(lockPath(), { recursive: true }); fs.utimesSync(lockPath(), 0, new Date(f.now())); }
    else owner();
    if (kind === 'malformed owner') fs.writeFileSync(join(lockPath(), 'owner.json'), '{');
    const extra = kind === 'unreadable owner' ? { fs: ioFault('openSync', p => p === join(lockPath(), 'owner.json')) }
      : kind === 'unknown pid' ? { pidAlive: () => { throw denied(); } } : {};
    const result = await f.smoke({ ...extra, settings: { ...settings, followerMaxWaitMs: 10000 } });
    expect(result).toMatchObject({ role: 'own', waitedMs: 10000 }); expect(f.run).toHaveBeenCalledTimes(1);
    expect(f.alerts.some(x => x.name === 'smoke-shared-wait-timeout')).toBe(true);
  });
  it('never renames prepared ownership over an existing empty lock', async () => {
    fs.mkdirSync(lockPath(), { recursive: true }); fs.utimesSync(lockPath(), 0, new Date(f.now())); const renamed = [];
    await f.smoke({ deadline: f.now() + settings.ownRunMinMs, fs: { ...fs,
      existsSync: p => p === lockPath() ? true : fs.existsSync(p), renameSync: (a, b) => { renamed.push(b); fs.renameSync(a, b); } } });
    expect(renamed).not.toContain(lockPath());
  });
  it('zero wait budget goes own without sleeping', async () => {
    owner(); const sleep = vi.fn(); const result = await f.smoke({ deadline: f.now() + settings.ownRunMinMs, sleep });
    expect(result).toMatchObject({ role: 'own', waitedMs: 0 }); expect(sleep).not.toHaveBeenCalled();
  });
  it('recomputes the whole identity at hit use after a wait', async () => {
    owner(); let slept = false;
    const result = await f.smoke({ sleep: async ms => {
      expect(slept).toBe(false); slept = true;
      publishSharedPass({ ...f.store(), result: pass(), canPublish });
      write(join(f.runningRoot, 'scripts/settings/changed.json'), '{}'); fs.rmSync(lockPath(), { recursive: true }); f.advance(ms);
    } });
    expect(result.hit).toBe(false); expect(f.run).toHaveBeenCalledTimes(1);
  });
  it('never publishes post-run drift or failed identity', async () => {
    const run = async () => { write(join(f.deps, 'package/a.js'), 'drift'); return pass(); };
    const result = await f.smoke({ run }); expect(result.published).toBe(false);
    expect(f.alerts.some(x => x.name === 'smoke-shared-inputs-changed')).toBe(true);
    expect(readSharedPass(f.store())).toBeNull();
  });
  it('does not publish when recomputation becomes unreadable', async () => {
    await f.smoke({ run: async () => { f.repos.get(f.candidatePath).status = '?? surprise\0'; return pass(); } });
    expect(f.alerts.some(x => x.name === 'smoke-shared-inputs-changed')).toBe(true);
    expect(fs.readdirSync(join(f.stateDir, 'smoke-shared')).filter(x => x.endsWith('.pass.json'))).toEqual([]);
  });
  it('two own passes on one key leave one valid record', async () => {
    owner(); const options = { deadline: f.now() + settings.ownRunMinMs };
    const results = await Promise.all([f.smoke(options), f.smoke(options)]);
    expect(results.map(r => r.role)).toEqual(['own', 'own']); expect(readSharedPass(f.store())).not.toBeNull();
    expect(fs.readdirSync(join(f.stateDir, 'smoke-shared')).filter(x => x.endsWith('.pass.json'))).toHaveLength(1);
  });
  it('run throws release the lock without publishing', async () => {
    await expect(f.smoke({ run: async () => { throw new Error('smoke failed'); } })).rejects.toThrow('smoke failed');
    expect(fs.existsSync(lockPath())).toBe(false); expect(readSharedPass(f.store())).toBeNull();
  });
  it('heartbeats only while its token matches and release cannot delete a replacement owner', async () => {
    vi.useFakeTimers();
    await f.smoke({ run: async () => {
      const path = join(lockPath(), 'owner.json'), initial = JSON.parse(fs.readFileSync(path));
      f.advance(30000); await vi.advanceTimersByTimeAsync(30000);
      expect(JSON.parse(fs.readFileSync(path)).heartbeatAt).toBe(f.now());
      owner({ token: 'replacement' }); const bytes = fs.readFileSync(path);
      await vi.advanceTimersByTimeAsync(30000); expect(fs.readFileSync(path)).toEqual(bytes);
      expect(initial.token).not.toBe('replacement'); return pass();
    } });
    expect(JSON.parse(fs.readFileSync(join(lockPath(), 'owner.json'))).token).toBe('replacement');
    expect(readSharedPass(f.store())).not.toBeNull(); expect(vi.getTimerCount()).toBe(0);
  });
  it('a replacement-owner reclaim race loses no complete result', async () => {
    owner({ heartbeatAt: f.now() - settings.leaderStaleMs }); let replaced = false;
    const injected = { ...fs, renameSync: (a, b) => {
      if (a === lockPath() && b.includes('.stale-')) { owner({ token: 'B' }); replaced = true; }
      fs.renameSync(a, b);
    } };
    const result = await f.smoke({ fs: injected, settings: { ...settings, followerMaxWaitMs: 0 } });
    expect(replaced).toBe(true); expect(result.role).toBe('own');
    expect(JSON.parse(fs.readFileSync(join(lockPath(), 'owner.json'))).token).toBe('B');
    expect(publishSharedPass({ ...f.store(), result: pass(), canPublish })).toBe(true);
    expect(readSharedPass(f.store())).not.toBeNull();
  });
  it('store failure preserves the smoke result and emits an actionable reason', async () => {
    const result = await f.smoke({ fs: ioFault('mkdirSync', p => p.includes('smoke-shared')) });
    expect(result.result).toEqual(pass()); expect(result.published).toBe(false);
    expect(f.alerts.some(x => x.name === 'smoke-shared-store-error')).toBe(true);
  });
});



describe('inherited ownership audit regressions', () => {
  it('publish never removes a quarantined lock', () => {
    const options = { ...f.store(), result: pass(), canPublish };
    const lock = join(f.stateDir, 'smoke-shared', `${options.identity.key}.lock`), moved = `${lock}.stale-12345678`;
    const owner = write(join(moved, 'owner.json'), '{"token":"replacement"}');
    fs.mkdirSync(`${lock}.guard`);
    fs.utimesSync(moved, 0, new Date(f.now() - 86400001));
    const remove = vi.fn((...args) => fs.rmSync(...args));
    expect(publishSharedPass({ ...options, fs: { ...fs, rmSync: remove } })).toBe(true);
    expect(remove.mock.calls.some(([path]) => path === moved)).toBe(false);
    expect(fs.readFileSync(owner, 'utf8')).toBe('{"token":"replacement"}');
    expect(fs.existsSync(`${lock}.guard`)).toBe(true);
  });
  it('preserves aged quarantined ownership evidence without a guard', () => {
    const options = { ...f.store(), result: pass(), canPublish };
    const moved = join(f.stateDir, 'smoke-shared', `${options.identity.key}.lock.stale-12345678`);
    const owner = write(join(moved, 'owner.json'), '{"token":"replacement"}');
    fs.utimesSync(moved, 0, new Date(f.now() - 86400001));
    expect(publishSharedPass(options)).toBe(true);
    expect(fs.readFileSync(owner, 'utf8')).toBe('{"token":"replacement"}');
  });
  it('rechecks the environment on an hour-old hit and preserves refusals and missing-runner fallback', async () => {
    expect(publishSharedPass({ ...f.store(), result: pass(), canPublish })).toBe(true);
    f.advance(3600000);
    const refused = { verdict: 'auth-broken', smoke: { results: [{ name: 'env', ok: false }] } };
    f.runEnvironment.mockResolvedValue(refused);
    const result = await f.smoke();
    expect(f.runEnvironment).toHaveBeenCalledTimes(1);
    expect(f.runEnvironment).toHaveBeenCalledWith({ role: 'follower', reuseCode: true });
    expect(result.result).toEqual(refused); expect(result.published).toBe(false);
    expect(f.run).not.toHaveBeenCalled();
    await f.smoke({ runEnvironment: undefined });
    expect(f.run).toHaveBeenCalledWith({ role: 'follower', reuseCode: false });
  });
  it('preserves replacement owners at reclaim, release and heartbeat mutation boundaries', async () => {
    vi.useFakeTimers();
    const lock = join(f.stateDir, 'smoke-shared', `${f.key().key}.lock`), path = join(lock, 'owner.json');
    const replace = () => write(path, JSON.stringify({ token: 'replacement', host: 'fixture-host', pid: 456,
      heartbeatAt: f.now(), startedAt: f.now() }));
    write(path, JSON.stringify({ token: 'e'.repeat(32), host: 'fixture-host', pid: 456, stateKey: 'old-daemon',
      heartbeatAt: f.now() - settings.leaderStaleMs, startedAt: f.now() }));
    let raced = false;
    const io = { ...fs, renameSync: (a, b) => {
      if (a === lock && b.includes('.stale-')) { replace(); raced = true; }
      fs.renameSync(a, b);
    } };
    const first = await f.smoke({ fs: io, settings: { ...settings, followerMaxWaitMs: 0 } });
    expect(raced).toBe(true); expect(first.role).toBe('own');
    expect(JSON.parse(fs.readFileSync(path)).token).toBe('replacement');
    // Clear only fixture-owned state and record: force new leadership for each mutation boundary.
    fs.rmSync(f.stateDir, { recursive: true });
    await f.smoke({ fs: io });
    expect(JSON.parse(fs.readFileSync(path)).token).toBe('replacement');
    fs.rmSync(f.stateDir, { recursive: true }); raced = false;
    await f.smoke({ fs: io, run: async () => {
      f.advance(settings.leaderHeartbeatMs); await vi.advanceTimersByTimeAsync(settings.leaderHeartbeatMs);
      expect(raced).toBe(true); expect(JSON.parse(fs.readFileSync(path)).token).toBe('replacement');
      return pass();
    } });
    expect(JSON.parse(fs.readFileSync(path)).token).toBe('replacement');
    expect(vi.getTimerCount()).toBe(0);
    fs.rmSync(f.stateDir, { recursive: true });
    fs.mkdirSync(`${lock}.guard`, { recursive: true });
    const held = await f.smoke({ settings: { ...settings, followerMaxWaitMs: 0 } });
    expect(held.role).toBe('own'); expect(fs.existsSync(`${lock}.guard`)).toBe(true);
    expect(f.alerts.some(row => row.reason?.includes('operator may inspect abandoned guard'))).toBe(true);
  });
});
