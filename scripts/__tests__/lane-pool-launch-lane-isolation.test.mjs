// @vitest-environment node
// @repo-scanning-test scope=files
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runInNewContext } from 'node:vm';
import { scanRoot, scopedScanFiles } from '../lib/repo-scan-tests.mjs';
import { laneGitHardeningEnv, scrubGitRepoEnv } from '../lib/lane-git-hardening.mjs';

// Read code under test by module location; all operational state and CLI code live in a disposable tree.
const sourceRoot = fileURLToPath(new URL('../../', import.meta.url));
const inScope = scopedScanFiles(['scripts/lane-pool.mjs']).length > 0;
const source = inScope ? readFileSync(join(scanRoot(sourceRoot), 'scripts/lane-pool.mjs'), 'utf8') : '';
const NOW = Date.parse('2026-12-05T12:00:00Z');
let fixture, runtime, base, env, poolDir, primary, origin, script, preload;
const lane = n => join(poolDir, `lane-${n}`);
const leaseFile = n => join(lane(n), '.git', '.lane-lease');
const registry = cwd => join(cwd, '.claude', 'lane-ports.json');
const registryEntries = { 7001: { lane: 1, repo: 'web-everything' }, 7002: { lane: 2, repo: 'web-everything' } };
// The only snapshot exclusion: registry writes retain main's behavior in this slice.
const SNAPSHOT_EXCLUDED_PATH = join('.claude', 'lane-ports.json');
function expectRegistryDropped(...numbers) {
  expect(JSON.parse(readFileSync(registry(lane(3)), 'utf8'))).toEqual(
    Object.fromEntries(Object.entries(registryEntries).filter(([, entry]) => !numbers.includes(entry.lane))));
}

function extracted(name, seams, from = source) {
  const body = from.match(new RegExp(`(?:async )?function ${name}\\([^]*?\\n\\}`))?.[0];
  if (!body) throw Error(`missing function ${name}`);
  return runInNewContext(`(${body})`, seams);
}

// This walks ONLY a fixture lane, including ignored files and every byte of .git; no git status side effects.
function snapshot(root) {
  const entries = [];
  function walk(path, relative) {
    if (relative === SNAPSHOT_EXCLUDED_PATH) return;
    const stat = lstatSync(path);
    const type = stat.isSymbolicLink() ? 'symlink' : stat.isDirectory() ? 'directory' : 'file';
    const value = type === 'symlink' ? readlinkSync(path) : type === 'file'
      ? createHash('sha256').update(readFileSync(path)).digest('hex') : null;
    entries.push({ path: relative, type, mode: stat.mode, value });
    if (type === 'directory') for (const name of readdirSync(path).sort()) walk(join(path, name), join(relative, name));
  }
  walk(root, '.');
  return entries;
}

function git(args, cwd = base, input) {
  return execFileSync('git', args, { cwd, env, input, encoding: 'utf8', timeout: 10_000,
    maxBuffer: 8 * 1024 * 1024 }).trim();
}
function cliArgs(command, args) {
  return [script, command, `--origin=${origin}`, '--branch=main', '--no-install', '--no-free-list',
    '--json', '--wait-ms=0', '--hard-max=3', ...args];
}
function options(cwd, session, extra = {}) {
  return { cwd, env: { ...env, NODE_OPTIONS: `--import=${pathToFileURL(preload).href}`,
    CLAUDE_CODE_SESSION_ID: session, ...extra }, encoding: 'utf8', timeout: 30_000,
    killSignal: 'SIGKILL', maxBuffer: 8 * 1024 * 1024 };
}
function run(command, args = [], cwd = lane(3), session = 'launch-session', extra = {}) {
  const result = spawnSync(process.execPath, cliArgs(command, args), options(cwd, session, extra));
  expect(result.error, result.stderr).toBeUndefined();
  expect(result.signal, result.stderr).toBeNull();
  return result;
}
function success(result) {
  expect(result.status, result.stderr).toBe(0);
  return JSON.parse(result.stdout);
}
function acquire(args = [], cwd = lane(3), session = 'launch-session', extra = {}) {
  return run('acquire', [`--session=${session}`, ...args], cwd, session, extra);
}
function hold(n, session = 'fixture-holder') {
  success(acquire([`--lane=${n}`, '--no-reap'], primary, session));
}
function seedRegistry(cwd = lane(3), entries = registryEntries) {
  writeFileSync(registry(cwd), JSON.stringify(entries, null, 2) + '\n');
}
function addLane(n) { git(['clone', '--quiet', origin, lane(n)]); }
function ghost() {
  hold(1, 'conveyor-7001');
  const file = leaseFile(1), value = JSON.parse(readFileSync(file, 'utf8'));
  value.item = 7001;
  value.acquiredAt = new Date(NOW - 2 * 60 * 60_000).toISOString();
  value.ttlMinutes = 1;
  writeFileSync(file, JSON.stringify(value) + '\n');
  return readFileSync(file, 'utf8');
}
function independent(numbers) {
  for (const n of numbers) {
    const file = join(lane(n), '.git/objects/info/alternates');
    expect(existsSync(file) ? readFileSync(file, 'utf8').trim() : '').toBe('');
  }
  renameSync(lane(3), `${lane(3)}.aside`);
  try { for (const n of numbers) git(['fsck', '--connectivity-only'], lane(n)); }
  finally { renameSync(`${lane(3)}.aside`, lane(3)); }
}
function concurrentAcquire(session) {
  return new Promise((resolveResult, reject) => {
    const child = spawn(process.execPath, cliArgs('acquire', [`--session=${session}`, '--hard-max=4',
      '--growth-max-new=1', '--wait-ms=8000']), options(lane(3), session));
    let stdout = '', stderr = '';
    child.stdout.on('data', value => { stdout += value; if (stdout.length > 8 * 1024 * 1024) child.kill('SIGKILL'); });
    child.stderr.on('data', value => { stderr += value; if (stderr.length > 8 * 1024 * 1024) child.kill('SIGKILL'); });
    const timer = setTimeout(() => child.kill('SIGKILL'), 30_000);
    child.on('error', error => { clearTimeout(timer); reject(error); });
    child.on('close', (status, signal) => { clearTimeout(timer); resolveResult({ status, signal, stdout, stderr }); });
  });
}

beforeAll(() => {
  if (!inScope) return;
  fixture = mkdtempSync(join(tmpdir(), 'launch-lane-code-'));
  runtime = join(fixture, 'cli');
  // Copy runtime sources, never use the real checkout as an operational repo or settings home.
  cpSync(join(sourceRoot, 'scripts'), join(runtime, 'scripts'), {
    recursive: true, filter: path => !['__tests__', 'node_modules', '.cache'].includes(basename(path)),
  });
  cpSync(join(sourceRoot, 'skills-src'), join(runtime, 'skills-src'), { recursive: true });
  cpSync(join(sourceRoot, 'schemas'), join(runtime, 'schemas'), { recursive: true });
  symlinkSync(join(sourceRoot, 'node_modules'), join(runtime, 'node_modules'), 'dir');
  script = join(runtime, 'scripts/lane-pool.mjs');
  writeFileSync(script, source);
});
afterAll(() => { if (fixture) rmSync(fixture, { recursive: true, force: true }); });

describe.skipIf(!inScope)('launch-lane isolation (scratch CLI)', () => {
beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'launch-lane-case-'));
  const home = join(base, 'home'), temp = join(base, 'tmp'), bin = join(base, 'bin');
  for (const dir of [home, temp, bin]) mkdirSync(dir);
  poolDir = join(base, 'lanes/web-everything');
  mkdirSync(poolDir, { recursive: true });
  env = { PATH: `${bin}:${process.env.PATH}`, HOME: home, TMPDIR: temp, XDG_CONFIG_HOME: home,
    ...(process.env.DEVELOPER_DIR ? { DEVELOPER_DIR: process.env.DEVELOPER_DIR } : {}),
    GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0', GIT_ALLOW_PROTOCOL: 'file',
    GIT_AUTHOR_NAME: 'Fixture', GIT_COMMITTER_NAME: 'Fixture', GIT_AUTHOR_EMAIL: ['fixture', 'example.com'].join('@'),
    GIT_COMMITTER_EMAIL: ['fixture', 'example.com'].join('@'), GIT_AUTHOR_DATE: '2026-12-01T12:00:00Z', GIT_COMMITTER_DATE: '2026-12-01T12:00:00Z',
    VITEST: 'true', WE_UNDER_TEST: '1', WE_DELIVERY_IDENTITY: 'none', WE_TELEMETRY: '0',
    WE_COORDINATION_ROOT: join(base, 'coord'), WE_GH_THROTTLE_LOCK_ROOT: join(base, 'gh-throttle'),
    WE_DAEMON_STATE_DIR: join(base, 'daemon-state'), WE_NEEDS_YOU_FEED: join(base, 'needs-you.jsonl'),
    WE_LANE_BACKUP_ROOT: join(base, 'backup'), WE_TEST_HOST_LOAD1: '0', WE_TEST_HOST_MEMORY_MB: '1000000',
    LANE_POOL_ROOT: dirname(poolDir), LANE_POOL_AUTO_RECOVER: '0', LANE_POOL_FREE_LIST_FILE: join(base, 'free.json'),
    WE_CHILD_TIMEOUT_MS: '10000', FIXTURE_BASE: base, FIXTURE_HOME: home, FIXTURE_NOW: String(NOW),
  };
  // Descendants see stubs too. Git transport is injected by the file:// fixture and protocol allowlist.
  writeFileSync(join(bin, 'gh'), `#!${process.execPath}\nrequire('node:fs').appendFileSync(process.env.FIXTURE_BASE + '/gh.jsonl',
    JSON.stringify({ args: process.argv.slice(2), cwd: process.cwd() }) + '\\n'); process.stdout.write('[]\\n');\n`, { mode: 0o755 });
  for (const name of ['ps', 'pgrep', 'launchctl']) writeFileSync(join(bin, name), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  preload = join(base, 'io.mjs');
  writeFileSync(preload, `import os from 'node:os'; import cp from 'node:child_process';
import fs from 'node:fs'; import { syncBuiltinESMExports } from 'node:module';
import { performance } from 'node:perf_hooks';
const RealDate = Date, start = performance.now(), epoch = Number(process.env.FIXTURE_NOW);
globalThis.Date = class extends RealDate { constructor(...args) { super(...(args.length ? args : [epoch + performance.now() - start])); }
  static now() { return Math.floor(epoch + performance.now() - start); } };
os.homedir = () => process.env.FIXTURE_HOME; os.userInfo = () => ({ homedir: process.env.FIXTURE_HOME, username: 'fixture' });
os.hostname = () => 'fixture-host'; os.loadavg = () => [0, 0, 0]; os.freemem = () => 2 ** 40; os.totalmem = () => 2 ** 40;
const exec = cp.execFileSync, spawnSync = cp.spawnSync;
cp.execFileSync = (file, args, opts = {}) => {
  if (file === 'gh') { fs.appendFileSync(process.env.FIXTURE_BASE + '/gh.jsonl', JSON.stringify({ args, cwd: opts.cwd }) + '\\n'); return '[]\\n'; }
  if (['ps', 'pgrep', 'launchctl'].includes(file.split('/').at(-1))) { const e = Error('fixture: no host processes'); e.status = 1; throw e; }
  return exec(file, args, opts);
};
cp.spawnSync = (file, args, opts = {}) => {
  if (['ps', 'pgrep', 'launchctl'].includes(file.split('/').at(-1))) return { status: 1, signal: null, stdout: '', stderr: '' };
  return spawnSync(file, args, opts);
}; syncBuiltinESMExports();`);
  const seed = join(base, 'seed');
  mkdirSync(join(seed, '.claude'), { recursive: true });
  mkdirSync(join(seed, 'backlog'));
  writeFileSync(join(seed, '.claude/settings.json'), '{}\n');
  writeFileSync(join(seed, '.gitignore'), '.env.local\n.claude/settings.local.json\n.claude/lane-ports.json\n');
  writeFileSync(join(seed, 'backlog/7001-ghost.md'), '---\nstatus: resolved\n---\n\n# Ghost\n');
  writeFileSync(join(seed, 'seed.txt'), 'main\n');
  git(['init', '--quiet', '--initial-branch=main'], seed);
  git(['add', '.'], seed);
  git(['commit', '--quiet', '-m', 'seed'], seed);
  git(['checkout', '--quiet', '-b', 'decoy'], seed);
  writeFileSync(join(seed, 'seed.txt'), 'decoy\n');
  git(['commit', '--quiet', '-am', 'decoy'], seed);
  git(['checkout', '--quiet', 'main'], seed);
  git(['clone', '--quiet', '--bare', seed, join(base, 'web-everything.git')]);
  origin = pathToFileURL(join(base, 'web-everything.git')).href;
  primary = join(base, 'primary');
  git(['clone', '--quiet', origin, primary]);
  addLane(1); addLane(3);
  hold(3, 'launch-session');
  seedRegistry();
});
afterEach(() => { if (base) rmSync(base, { recursive: true, force: true }); });

  it.each(['file URL', 'relative path', 'insteadOf alias', 'insteadOf absolute path',
    'insteadOf relative path', 'insteadOf scp alias', 'insteadOf branch'])('L1 growth from a lane clones without sharing (%s)', kind => {
    const originPath = fileURLToPath(origin);
    hold(1);
    if (kind === 'relative path') origin = relative(lane(3), originPath);
    if (kind.startsWith('insteadOf')) {
      // Live proofs deliberately discard GIT_CONFIG_GLOBAL overrides. Put the fixture's
      // operator config in its isolated HOME so clone and proof see the same rewrite.
      env.GIT_CONFIG_GLOBAL = join(env.HOME, '.gitconfig');
      const alias = kind === 'insteadOf scp alias' ? 'mirror:repos/' : 'mirror/';
      const replacement = kind === 'insteadOf absolute path' ? dirname(originPath) + '/'
        : kind === 'insteadOf relative path' ? `./${relative(lane(3), dirname(originPath))}/`
          : pathToFileURL(dirname(originPath)).href + '/';
      git(['config', '--global', `url.${replacement}.insteadOf`, alias]);
      git(['config', '--global', 'url.file:///missing/.insteadOf', 'mir']);
      if (kind === 'insteadOf alias') {
        git(['config', '--global', 'url.file:///second-rewrite-missing/.insteadOf', replacement]);
      }
      origin = `${alias}web-everything.git`;
      // A lane-owned rewrite must not affect either isolated probe or the new clone.
      git(['config', '--local', 'url.file:///lane-controlled-missing/.insteadOf', origin], lane(3));
    }
    const before = snapshot(lane(3));
    const branch = kind === 'insteadOf branch' ? 'decoy' : 'main';
    const result = acquire(['--hard-max=4', '--growth-max-new=1', `--branch=${branch}`]);
    expect(success(result).path).toBe(lane(2));
    expect(git(['remote', 'get-url', 'origin'], lane(2))).toBe(
      ['relative path', 'insteadOf absolute path', 'insteadOf relative path'].includes(kind) ? originPath : pathToFileURL(originPath).href);
    expect(git(['rev-parse', 'HEAD'], lane(2))).toBe(git(['rev-parse', `origin/${branch}`], primary));
    independent([2]);
    expect(snapshot(lane(3))).toEqual(before);
    expect(result.stderr).toContain('reference is a lane; no object sharing');
    expectRegistryDropped(2);
  });

  it.each(['file URL', 'absolute path', 'relative path', 'relative special path',
    'insteadOf file URL', 'insteadOf absolute path', 'insteadOf relative path', 'insteadOf scp alias'])
  ('L2 reclone of a corrupt lane from a lane has no reference (%s)', kind => {
    let originPath = fileURLToPath(origin);
    if (kind === 'relative special path') {
      const parent = join(base, 'origin space é \' ` $()');
      mkdirSync(parent);
      const renamed = join(parent, 'web-everything.git');
      renameSync(originPath, renamed);
      originPath = renamed;
    }
    if (kind !== 'file URL') origin = kind === 'absolute path' ? originPath : `./${relative(lane(3), originPath)}`;
    if (kind.startsWith('insteadOf')) {
      env.GIT_CONFIG_GLOBAL = join(base, 'gitconfig');
      const alias = kind === 'insteadOf scp alias' ? 'mirror:repos/' : 'mirror/';
      const replacement = kind === 'insteadOf file URL' || kind === 'insteadOf scp alias'
        ? pathToFileURL(dirname(originPath)).href + '/'
        : kind === 'insteadOf absolute path' ? dirname(originPath) + '/'
          : `./${relative(lane(3), dirname(originPath))}/`;
      git(['config', '--global', `url.${replacement}.insteadOf`, alias]);
      // Git must pick the longest matching prefix, rather than the first configured rule.
      git(['config', '--global', 'url.file:///missing/.insteadOf', 'mir']);
      if (kind === 'insteadOf file URL') {
        // A rewrite's output must not be rewritten a second time when fetch runs.
        git(['config', '--global', 'url.file:///second-rewrite-missing/.insteadOf', replacement]);
      }
      origin = `${alias}web-everything.git`;
      expect(git(['ls-remote', '--exit-code', origin, 'refs/heads/main'], lane(3))).toContain('refs/heads/main');
      // An agent-owned rule in the launching lane must not override the global mapping.
      git(['config', '--local', 'url.file:///lane-controlled-missing/.insteadOf', origin], lane(3));
    }
    const head = git(['rev-parse', 'HEAD'], lane(1));
    const packs = join(lane(1), '.git/objects/pack');
    for (const name of readdirSync(packs).filter(name => name.endsWith('.pack'))) {
      const pack = readFileSync(join(packs, name));
      renameSync(join(packs, name), join(base, name));
      renameSync(join(packs, name.replace(/\.pack$/, '.idx')), join(base, name.replace(/\.pack$/, '.idx')));
      git(['unpack-objects'], lane(1), pack);
    }
    rmSync(join(lane(1), '.git/objects', head.slice(0, 2), head.slice(2)));
    const before = snapshot(lane(3));
    expect(success(acquire(['--lane=1'])).path).toBe(lane(1));
    const expectedOrigin = ['file URL', 'insteadOf file URL', 'insteadOf scp alias'].includes(kind)
      ? pathToFileURL(originPath).href : originPath;
    expect(git(['remote', 'get-url', 'origin'], lane(1))).toBe(expectedOrigin);
    expect(readFileSync(join(poolDir, '.lane-journal.jsonl'), 'utf8')).toContain('quarantine-reclone');
    expect(readdirSync(join(poolDir, '.quarantine')).length).toBeGreaterThan(0);
    independent([1]);
    expect(snapshot(lane(3))).toEqual(before);
    expectRegistryDropped(1);
  });

  // Inject failure before the initial checkout in both staging and the old live destination, so reverting
  // staging still exercises failed-fetch cleanup. Ignore ordinary refresh fetches after publication.
  function stagingFetchShim() {
    const real = execFileSync('which', ['git'], { env: process.env, encoding: 'utf8' }).trim();
    writeFileSync(join(base, 'bin/git'), `#!/bin/sh
case "$(pwd -P)" in
  */.clone-*|*/lane-2)
    for a in "$@"; do
      if [ "$a" = fetch ] && ! "${real}" rev-parse --verify HEAD >/dev/null 2>&1; then
        { echo "--- fetch"; ls -a "${poolDir}"; } >> "${base}/fetch-listing.txt"
        if [ -f "${base}/fail-fetch" ]; then echo 'fixture: fetch killed' >&2; exit 1; fi
      fi
    done;;
esac
exec "${real}" "$@"
`, { mode: 0o755 });
  }

  it('L1c lane-launched growth builds in staging: a failed fetch leaves no lane-N and the next acquire succeeds', () => {
    hold(1);
    stagingFetchShim();
    writeFileSync(join(base, 'fail-fetch'), '');
    const failed = acquire(['--hard-max=4', '--growth-max-new=1']);
    expect(failed.status, failed.stderr).not.toBe(0);
    expect(failed.stderr).toContain('fixture: fetch killed');
    expect(existsSync(lane(2))).toBe(false);
    expect(readdirSync(poolDir).filter(name => name.startsWith('.clone-'))).toEqual([]);
    rmSync(join(base, 'fail-fetch'));
    expect(success(acquire(['--hard-max=4', '--growth-max-new=1'])).path).toBe(lane(2));
    // Mid-fetch (both attempts): the live path was never created, so a scan by a primary checkout sees no lane-2.
    const attempts = readFileSync(join(base, 'fetch-listing.txt'), 'utf8').split('--- fetch\n').filter(Boolean);
    expect(attempts.length).toBeGreaterThanOrEqual(2);
    for (const listing of attempts) {
      const names = listing.split('\n');
      expect(names.some(name => name.startsWith('.clone-'))).toBe(true);
      expect(names).not.toContain('lane-2');
    }
    expect(readdirSync(poolDir).filter(name => name.startsWith('.clone-'))).toEqual([]);
  });

  it('L1e lane-launched growth checks out before the rename: a failed checkout leaves no unborn lane-N', () => {
    hold(1);
    const real = execFileSync('which', ['git'], { env: process.env, encoding: 'utf8' }).trim();
    // Fails the branch-pinning checkout wherever it runs (staging or the live path) and records the pool listing.
    writeFileSync(join(base, 'bin/git'), `#!/bin/sh
case "$(pwd -P)" in
  */.clone-*|*/lane-2)
    if [ -f "${base}/fail-checkout" ] && [ "$1" = checkout ]; then
      ls -a "${poolDir}" >> "${base}/checkout-listing.txt"
      env | grep '^GIT_CONFIG_' > "${base}/checkout-env.txt"
      echo 'fixture: checkout killed' >&2; exit 1
    fi;;
esac
exec "${real}" "$@"
`, { mode: 0o755 });
    writeFileSync(join(base, 'fail-checkout'), '');
    const failed = acquire(['--hard-max=4', '--growth-max-new=1']);
    expect(failed.status, failed.stderr).not.toBe(0);
    const names = readFileSync(join(base, 'checkout-listing.txt'), 'utf8').split('\n');
    expect(names.some(name => name.startsWith('.clone-'))).toBe(true);
    expect(names).not.toContain('lane-2');
    // The staging checkout keeps the lane git hardening: no global or template post-checkout hook can run.
    const checkoutEnv = readFileSync(join(base, 'checkout-env.txt'), 'utf8');
    const pin = checkoutEnv.match(/^GIT_CONFIG_KEY_(\d+)=core\.hooksPath$/im);
    expect(pin, checkoutEnv).not.toBeNull();
    expect(checkoutEnv).toContain(`GIT_CONFIG_VALUE_${pin[1]}=/dev/null`);
    expect(existsSync(lane(2))).toBe(false);
    expect(readdirSync(poolDir).filter(name => name.startsWith('.clone-'))).toEqual([]);
    rmSync(join(base, 'fail-checkout'));
    expect(success(acquire(['--hard-max=4', '--growth-max-new=1'])).path).toBe(lane(2));
  });

  it('L1d cloneLane never creates or initialises the live lane path (source check)', () => {
    const body = source.match(/function cloneLane\([^]*?\n\}/)?.[0];
    expect(body).toBeTruthy();
    expect(body).not.toMatch(/mkdirSync\(dest\b/);
    for (const verb of ['init', 'remote', 'fetch']) expect(body).not.toMatch(new RegExp(`\\['${verb}'[^\\n]*\\], dest\\)`));
  });

  it('L1f a primary acquire during lane-launched fetch succeeds and survives the losing rename', () => {
    hold(1);
    const real = execFileSync('which', ['git'], { env: process.env, encoding: 'utf8' }).trim();
    const marker = join(base, 'primary-acquire.json');
    const winnerLease = join(base, 'winner-lease.txt');
    const primaryArgs = cliArgs('acquire', ['--session=primary-contender', '--no-reap', '--no-cache',
      '--hard-max=4', '--growth-max-new=1']);
    // A synchronous barrier at fetch entry: the first clone cannot finish until the primary has scanned
    // the pool and attempted growth. Intercept the old live destination too, so this catches a regression.
    writeFileSync(join(base, 'bin/git'), `#!${process.execPath}
const { spawnSync } = require('node:child_process');
const { existsSync, readFileSync, writeFileSync } = require('node:fs');
const { basename } = require('node:path');
const args = process.argv.slice(2), dir = basename(process.cwd());
if (args.includes('fetch') && (dir.startsWith('.clone-') || dir === 'lane-2') && !existsSync(${JSON.stringify(marker)})) {
  writeFileSync(${JSON.stringify(marker)}, '{}');
  const result = spawnSync(process.execPath, ${JSON.stringify(primaryArgs)}, {
    cwd: ${JSON.stringify(primary)}, env: { ...process.env, CLAUDE_CODE_SESSION_ID: 'primary-contender' },
    encoding: 'utf8', timeout: 15000, maxBuffer: 2 * 1024 * 1024,
  });
  writeFileSync(${JSON.stringify(marker)}, JSON.stringify({ status: result.status, signal: result.signal,
    error: result.error?.message, stdout: result.stdout, stderr: result.stderr }));
  if (result.status === 0) writeFileSync(${JSON.stringify(winnerLease)}, readFileSync(${JSON.stringify(leaseFile(2))}));
}
const result = spawnSync(${JSON.stringify(real)}, args, { stdio: 'inherit', timeout: 15000 });
process.exit(result.status ?? 1);
`, { mode: 0o755 });
    const before = snapshot(lane(3));
    const loser = acquire(['--hard-max=4', '--growth-max-new=1', '--no-cache']);
    const winner = JSON.parse(readFileSync(marker, 'utf8'));
    expect(winner.error, winner.stderr).toBeUndefined();
    expect(winner.signal, winner.stderr).toBeNull();
    expect(success(winner).path).toBe(lane(2));
    expect(winner.stderr).not.toContain('eligibility probe failed');
    expect(loser.status, loser.stderr).not.toBe(0);
    expect(loser.stderr).toMatch(/ENOTEMPTY|EEXIST/);
    expect(readFileSync(leaseFile(2), 'utf8')).toBe(readFileSync(winnerLease, 'utf8'));
    expect(git(['rev-parse', 'HEAD'], lane(2))).toBe(git(['rev-parse', 'origin/main'], primary));
    expect(readdirSync(poolDir).filter(name => name.startsWith('.clone-'))).toEqual([]);
    expect(snapshot(lane(3))).toEqual(before);
  }, 40_000);

  it('L3 contention: the loser grows, and both lanes are isolated', async () => {
    const before = snapshot(lane(3));
    const results = await Promise.all([concurrentAcquire('contender-a'), concurrentAcquire('contender-b')]);
    for (const result of results) expect(result.signal, result.stderr).toBeNull();
    expect(results.map(result => success(result).path).sort()).toEqual([lane(1), lane(2)]);
    independent([1, 2]);
    expect(snapshot(lane(3))).toEqual(before);
    // Main's unlocked concurrent unmaps may lose an update; every surviving entry must be intact.
    const entries = JSON.parse(readFileSync(registry(lane(3)), 'utf8'));
    expect(entries).not.toBeNull();
    expect(Array.isArray(entries)).toBe(false);
    for (const [key, entry] of Object.entries(entries)) {
      expect(registryEntries).toHaveProperty(key);
      expect(entry).toEqual(registryEntries[key]);
    }
  }, 40_000);

  it('L3b serialized acquires keep exact registry cleanup', () => {
    const before = snapshot(lane(3));
    expect(success(acquire()).path).toBe(lane(1));
    expectRegistryDropped(1);
    expect(success(acquire(['--hard-max=4', '--growth-max-new=1'], lane(3), 'second-holder')).path).toBe(lane(2));
    expectRegistryDropped(1, 2);
    expect(snapshot(lane(3))).toEqual(before);
  });

  it('L4 reaping: a lane-launched acquire skips the reaper and preserves the ghost map', () => {
    addLane(2);
    const marker = ghost(), before = snapshot(lane(3));
    const result = acquire(['--lane=2']);
    expect(success(result).path).toBe(lane(2));
    expect(readFileSync(leaseFile(1), 'utf8')).toBe(marker);
    expect(result.stderr).toContain('reaper skipped: acquire launched from a lane');
    const calls = existsSync(join(base, 'gh.jsonl')) ? readFileSync(join(base, 'gh.jsonl'), 'utf8').trim().split('\n').map(JSON.parse) : [];
    expect(calls.filter(call => call.cwd === lane(3))).toEqual([]);
    expectRegistryDropped(2);
    expect(snapshot(lane(3))).toEqual(before);
  });

  it('L4 control: the same ghost is reaped from a non-lane checkout', () => {
    addLane(2); ghost();
    const result = acquire(['--lane=2'], primary, 'primary-session');
    success(result);
    expect(existsSync(leaseFile(1))).toBe(false);
    expect(result.stderr).toContain('reaped lane-1 before acquire');
  });

  it.each(['absent', 'lane remote', 'unrelated smoke owner', 'pool-scoped inherited origin'])
  ('L5 implicit lane acquire refuses without eligible canonical origin (%s)', kind => {
    if (kind === 'absent') git(['remote', 'remove', 'origin'], lane(3));
    const extra = kind === 'unrelated smoke owner' ? { WE_SMOKE_LIVE_CLONE: primary }
      : kind === 'pool-scoped inherited origin' ? { LANE_POOL_CANONICAL_ORIGIN: origin } : {};
    const args = kind === 'pool-scoped inherited origin' ? ['--pool=web-everything'] : [];
    const before = snapshot(poolDir), bytes = readFileSync(registry(lane(3)), 'utf8');
    const result = spawnSync(process.execPath,
      cliArgs('acquire', ['--session=launch-session', ...args]).filter(arg => !arg.startsWith('--origin=')),
      options(lane(3), 'launch-session', extra));
    expect(result.error, result.stderr).toBeUndefined();
    expect(result.signal, result.stderr).toBeNull();
    expect(result.status, result.stderr).toBe(1);
    expect(result.stderr).toContain('acquire requires a canonical origin outside lane config');
    expect(result.stderr).toContain('--origin=<url> or --reference=<primary-checkout>');
    expect(snapshot(poolDir)).toEqual(before);
    expect(readFileSync(registry(lane(3)), 'utf8')).toBe(bytes);
  });

  it('L6 existing-lane adopt from a lane', () => {
    const before = snapshot(lane(3));
    expect(success(acquire(['--lane=1', '--adopt'])).path).toBe(lane(1));
    expectRegistryDropped(1);
    expect(snapshot(lane(3))).toEqual(before);
  });

  it.each([true, false])('L7 the launching lane is never claimed (explicit=%s)', explicit => {
    addLane(2); hold(1); hold(2); rmSync(leaseFile(3));
    const before = snapshot(lane(3)), bytes = readFileSync(registry(lane(3)), 'utf8');
    const result = acquire(explicit ? ['--lane=3'] : []);
    expect(result.status, result.stderr).toBe(1);
    expect(result.stderr).toContain(explicit ? 'acquire --lane=3: lane-3 is the lane this acquire runs from' : 'no free lane');
    expect(existsSync(join(poolDir, '.quarantine-state/lane-3.evidence.jsonl'))).toBe(false);
    expect(existsSync(leaseFile(3))).toBe(false);
    expect(snapshot(lane(3))).toEqual(before);
    expect(readFileSync(registry(lane(3)), 'utf8')).toBe(bytes);
  });

  it('L7b recovery never reaches the launching lane', () => {
    addLane(2); hold(1); hold(2); rmSync(leaseFile(3));
    const before = snapshot(lane(3)), bytes = readFileSync(registry(lane(3)), 'utf8');
    const result = acquire([], lane(3), 'launch-session', { LANE_POOL_AUTO_RECOVER: '1' });
    expect(result.status, result.stderr).toBe(1);
    expect(result.stderr).toContain('no free lane');
    expect(result.stderr).toContain('recovery skipped: acquire launched from a lane');
    // The skip message alone survives a removed guard; recovery logs even when it reclaims nothing.
    expect(result.stderr).not.toContain('auto-recover:');
    expect(existsSync(join(base, 'backup')) ? readdirSync(join(base, 'backup')) : []).toEqual([]);
    expect(readFileSync(join(poolDir, '.lane-journal.jsonl'), 'utf8')).not.toMatch(/"action":"reclaim"/);
    expect(existsSync(leaseFile(3))).toBe(false);
    expect(snapshot(lane(3))).toEqual(before);
    expect(readFileSync(registry(lane(3)), 'utf8')).toBe(bytes);
  });

  it('L7c a lane-launched starved acquire still emits the full-pool needs-you event', () => {
    addLane(2); hold(1); hold(2); rmSync(leaseFile(3));
    const before = snapshot(lane(3)), bytes = readFileSync(registry(lane(3)), 'utf8');
    const result = acquire([], lane(3), 'launch-session', { LANE_POOL_AUTO_RECOVER: '1' });
    expect(result.status, result.stderr).toBe(1);
    expect(result.stderr).toContain('recovery skipped: acquire launched from a lane');
    expect(result.stderr).not.toContain('auto-recover:');
    expect(result.stderr).toContain('Full pool:');
    const feed = readFileSync(env.WE_NEEDS_YOU_FEED, 'utf8');
    expect(feed).toContain('NEEDS-YOU web-everything#0 needs-you:');
    expect(feed).toContain('lane-pool-full');
    expect(feed).toContain('Full pool:');
    expect(snapshot(lane(3))).toEqual(before);
    expect(readFileSync(registry(lane(3)), 'utf8')).toBe(bytes);
  });

  it('L7d a primary-launched starved acquire observably runs recovery', () => {
    addLane(2); hold(1); hold(2);
    const result = acquire([], primary, 'primary-session', { LANE_POOL_AUTO_RECOVER: '1' });
    expect(result.status, result.stderr).toBe(1);
    expect(result.stderr).toContain('no free lane');
    expect(result.stderr).toContain('auto-recover: reclaimed 0, kept-unpushed 0, leased 3');
    expect(result.stderr).not.toContain('recovery skipped: acquire launched from a lane');
  });

  it('L10 non-lane growth keeps object sharing and the reaper', () => {
    hold(1);
    const result = acquire(['--hard-max=4', '--growth-max-new=1'], primary, 'primary-session');
    expect(success(result).path).toBe(lane(2));
    expect(readFileSync(join(lane(2), '.git/objects/info/alternates'), 'utf8').trim()).toBe(join(primary, '.git/objects'));
    const calls = readFileSync(join(base, 'gh.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
    expect(calls.some(call => call.cwd === primary)).toBe(true);
  });

  it('L10 non-lane pre-clear still writes its registry', () => {
    seedRegistry(primary, { 7201: { lane: 1, repo: 'web-everything' } });
    expect(success(acquire(['--lane=1'], primary, 'primary-session')).path).toBe(lane(1));
    expect(JSON.parse(readFileSync(registry(primary), 'utf8'))).toEqual({});
  });

  it('L10b list --acquirable from a lane still reaps (matrix exception)', () => {
    ghost();
    const result = run('list', ['--acquirable']);
    success(result);
    expect(existsSync(leaseFile(1))).toBe(false);
    expect(result.stderr).not.toContain('reaper skipped');
    expectRegistryDropped(1);
  });

  it('L11 release from the launching lane keeps main registry cleanup', () => {
    const acquired = success(acquire(['--lane=1']));
    // Re-seed after acquire: release must independently perform main's unmap.
    seedRegistry();
    const before = snapshot(lane(3));
    const result = run('release', ['--lane=1', `--session=${acquired.session}`]);
    expect(success(result).released).toBe(1);
    expectRegistryDropped(1);
    expect(existsSync(leaseFile(1))).toBe(false);
    expect(snapshot(lane(3))).toEqual(before);
  });

  it('L13 --branch=main from a lane ignores the lane origin/HEAD', () => {
    git(['symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/decoy'], lane(3));
    const before = snapshot(lane(3)), main = git(['rev-parse', 'origin/main'], primary);
    expect(success(acquire(['--lane=1'])).path).toBe(lane(1));
    expect(git(['rev-parse', 'HEAD'], lane(1))).toBe(main);
    expect(git(['symbolic-ref', '--short', 'HEAD'], lane(1))).toBe('main');
    expectRegistryDropped(1);
    expect(snapshot(lane(3))).toEqual(before);
  });

  it('L22 item maps retain the launching checkout registry and complete entry', () => {
    const before = snapshot(lane(3));
    success(acquire(['--lane=1', '--item=7301']));
    expect(JSON.parse(readFileSync(registry(lane(3)), 'utf8'))).toEqual({
      7002: registryEntries[7002], 7301: { port: 3110, lane: 1, repo: 'web-everything' },
    });
    expect(existsSync(join(poolDir, '.launch-registry'))).toBe(false);
    expect(snapshot(lane(3))).toEqual(before);
  });
});

describe.skipIf(!inScope)('launch-lane guard sinks', () => {
  describe.each(['liveRemoteShasProbe', 'liveRemoteBranchProbe'])('%s alias proofs', name => {
    function probeHarness(effectiveOrigin, { transportFails = false, resolutionThrows = false } = {}) {
      const calls = [], removed = [];
      const seams = {
        tryGit: (args, cwd, options) => {
          calls.push({ args, cwd, options: { ...options, env: { ...options.env } } });
          if (args.includes('--get-url')) {
            if (resolutionThrows) throw Error('unreadable config');
            return effectiveOrigin;
          }
          if (transportFails || !options.env.GIT_ALLOW_PROTOCOL.split(':').includes('file')) return null;
          return `${'a'.repeat(40)}\trefs/heads/decoy`;
        },
        mkdtempSync: () => '/fixture/probe', tmpdir: () => '/fixture', join, dirname, isAbsolute,
        resolve: path => resolve('/fixture/caller', path), rmSync: path => removed.push(path),
        laneGitHardeningEnv, scrubGitRepoEnv, process: { env: {
          GIT_CONFIG_GLOBAL: '/lane/config', GIT_CONFIG_SYSTEM: '/lane/system', GIT_DIR: '/lane/.git',
          GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'protocol.ext.allow', GIT_CONFIG_VALUE_0: 'always',
          GIT_ALLOW_PROTOCOL: 'ext:file',
        } },
      };
      seams.isolatedOrigin = extracted('isolatedOrigin', { ...seams, ASK_MS: 20_000 }, readFileSync(new URL('../lib/origin-proof.mjs', import.meta.url), 'utf8'));
      const probe = extracted(name, seams);
      const result = probe({ originUrl: 'mirror/web-everything.git' }, 'decoy');
      return { result, calls, removed };
    }

    it.each([
      ['file:///fixture/origin.git', 'mirror/web-everything.git'],
      ['/fixture/origin.git', 'mirror/web-everything.git'],
      ['../origin.git', '/fixture/origin.git'],
    ])('expands %s before path classification and preserves one rewrite', (effectiveOrigin, remote) => {
      const h = probeHarness(effectiveOrigin);
      expect(h.result.ok).toBe(true);
      expect(h.calls).toHaveLength(2);
      expect(h.calls[0].args).toEqual(['ls-remote', '--get-url', '--', 'mirror/web-everything.git']);
      expect(h.calls[1].args).toEqual(['ls-remote', '--heads', '--', remote,
        ...(name === 'liveRemoteBranchProbe' ? ['refs/heads/decoy'] : [])]);
      for (const call of h.calls) {
        expect(call.cwd).toBe('/fixture/probe');
        expect(call.options.timeout).toBe(20_000);
        expect(call.options.env.GIT_CONFIG_GLOBAL).toBeUndefined();
        expect(call.options.env.GIT_CONFIG_SYSTEM).toBeUndefined();
        expect(call.options.env.GIT_DIR).toBeUndefined();
        expect(call.options.env.GIT_CONFIG_VALUE_0).not.toBe('always');
      }
      expect(h.calls[1].options.env.GIT_ALLOW_PROTOCOL).toBe('https:http:git:ssh:file');
      expect(h.removed).toEqual(['/fixture/probe']);
    });

    it.each([
      { effectiveOrigin: null, count: 1 }, { effectiveOrigin: '', count: 1 },
      { effectiveOrigin: '/fixture/origin.git', resolutionThrows: true, count: 1 },
      { effectiveOrigin: '/fixture/origin.git', transportFails: true, count: 2 },
      { effectiveOrigin: 'ext::untrusted-helper', count: 2 },
    ])('fails closed and cleans up on $effectiveOrigin / $transportFails / $resolutionThrows', ({ effectiveOrigin, count, ...options }) => {
      const h = probeHarness(effectiveOrigin, options);
      expect(h.result.ok).toBe(false);
      expect(name === 'liveRemoteBranchProbe' ? h.result.exists : h.result.shas.size).toBe(name === 'liveRemoteBranchProbe' ? false : 0);
      expect(h.calls).toHaveLength(count);
      if (effectiveOrigin === 'ext::untrusted-helper') expect(h.calls[1].options.env.GIT_ALLOW_PROTOCOL).toBe('https:http:git:ssh');
      expect(h.removed).toEqual(['/fixture/probe']);
    });
  });

  it('L8 launchLaneOf classifies lexical, real and registry paths without git reads', () => {
    const tryGit = vi.fn(() => { throw Error('unexpected git read'); });
    for (const [referencePath, registryReferencePath, real, expected] of [
      ['/pool/web-everything/lane-3', undefined, undefined, true],
      ['/work/x', undefined, '/pool/web-everything/lane-3', true],
      ['/pool/web-everything/lane-3', undefined, undefined, true],
      ['/w/other', '/pool/web-everything/lane-3', undefined, true],
      ['/w/other', '/work/alias', '/pool/web-everything/lane-3', true],
      ['/w/ext-wt', undefined, undefined, false],
      ['/w/lane-9/ext-wt', undefined, undefined, true],
      ['/pool/.candidate-abc', undefined, undefined, false],
      ['/w/primary', undefined, undefined, false],
      ['/w/xlane-3/a', undefined, undefined, false],
      ['/w/lane-3x', undefined, undefined, false],
    ]) {
      const classify = extracted('launchLaneOf', { sep, resolveReal: path => real || path, tryGit });
      expect(classify({ referencePath, registryReferencePath })).toBe(expected);
    }
    expect(tryGit).not.toHaveBeenCalled();
  });

  it('L9 shared commit-graph heal is skipped for a launch lane', () => {
    const heal = vi.fn(() => ({ healed: true }));
    const run = extracted('healSharedStoreFor', { healSharedCommitGraph: heal, msgOf: error => error.message,
      looksLikeCommitGraphError: () => true, join, log: vi.fn() });
    expect(run({ launchLane: true, referencePath: '/fixture', poolDir: '/pool' }, Error('commit-graph corrupt'))).toBe(false);
    expect(heal).not.toHaveBeenCalled();
    expect(run({ launchLane: false, referencePath: '/fixture', poolDir: '/pool' }, Error('commit-graph corrupt'))).toBe(true);
    expect(heal).toHaveBeenCalledTimes(1);
  });

  const commands = ['acquire', 'release', 'gc', 'heal-siblings', 'salvage-unpushed', 'provision',
    'refresh', 'status', 'list', 'path', 'renew', 'adopt', 'remove', 'trim', 'reclaim', 'keep', 'map', 'unmap'];
  it.each(commands.flatMap(cmd => [
    { selection: 'implicit', flags: {} },
    { selection: 'reference', flags: { reference: '/fixture' } },
    { selection: 'repo', flags: { repo: '/fixture' } },
  ].flatMap(row => [true, false].map(classified => ({ cmd, ...row, classified })))))
  ('command matrix: $cmd / $selection / lane=$classified', ({ cmd, flags, classified }) => {
    const start = source.lastIndexOf('const repo = resolveRepo();');
    expect(start).toBeGreaterThan(0);
    const wiring = source.slice(start, source.indexOf('if (process.env.LANE_POOL_TRACE_ORIGIN', start));
    const repo = { poolDir: '/pool/web-everything' }, classify = vi.fn(() => classified);
    const ownLaneNumber = vi.fn(() => 3), resolveReal = vi.fn(path => path);
    expect(() => runInNewContext(wiring, { resolveRepo: () => repo, launchLaneOf: classify, cmd, flags,
      ownLaneNumber, resolveReal, process: { cwd: () => '/pool/web-everything/lane-3' }, sep })).not.toThrow();
    const eligible = ['acquire', 'release'].includes(cmd) && !flags.reference && !flags.repo;
    expect(classify).toHaveBeenCalledTimes(eligible ? 1 : 0);
    expect(repo.launchLane).toBe(eligible ? classified : undefined);
    expect(repo).not.toHaveProperty('selfLane');
    expect(ownLaneNumber).not.toHaveBeenCalled();
    expect(resolveReal).not.toHaveBeenCalled();
  });

  it('T0 snapshot observes all lane bytes except the one registry path', () => {
    const root = mkdtempSync(join(tmpdir(), 'lane-snapshot-'));
    try {
      mkdirSync(join(root, '.claude'));
      mkdirSync(join(root, '.git/refs/heads'), { recursive: true });
      mkdirSync(join(root, '.git/objects/info'), { recursive: true });
      const files = ['.claude/settings.json', '.claude/new.json', '.git/refs/heads/main', '.git/objects/info/alternates'];
      for (const file of files.filter(file => file !== '.claude/new.json')) writeFileSync(join(root, file), 'before');
      writeFileSync(join(root, SNAPSHOT_EXCLUDED_PATH), '{}');
      const before = snapshot(root);
      for (const file of files) {
        const path = join(root, file), present = existsSync(path), bytes = present ? readFileSync(path) : null;
        writeFileSync(path, 'after');
        expect(snapshot(root), file).not.toEqual(before);
        if (present) writeFileSync(path, bytes); else rmSync(path);
        expect(snapshot(root)).toEqual(before);
      }
      writeFileSync(join(root, SNAPSHOT_EXCLUDED_PATH), '{"changed":true}');
      expect(snapshot(root)).toEqual(before);
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
});
