// @vitest-environment node
// @repo-scanning-test scope=files
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runInNewContext } from 'node:vm';
import { scanRoot, scopedScanFiles } from '../lib/repo-scan-tests.mjs';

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
const poolRegistry = () => join(poolDir, '.launch-registry/lane-3.json');
function expectNoPoolFiles() {
  const dir = dirname(poolRegistry());
  expect(existsSync(dir) ? readdirSync(dir) : []).toEqual([]);
}

function extracted(name, seams) {
  const body = source.match(new RegExp(`(?:async )?function ${name}\\([^]*?\\n\\}`))?.[0];
  if (!body) throw Error(`missing function ${name}`);
  return runInNewContext(`(${body})`, seams);
}

// This walks ONLY a fixture lane, including ignored files and every byte of .git; no git status side effects.
function snapshot(root) {
  const entries = [];
  function walk(path, relative) {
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
    child.on('error', reject);
    child.on('close', (status, signal) => resolveResult({ status, signal, stdout, stderr }));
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
const exec = cp.execFileSync;
cp.execFileSync = (file, args, opts = {}) => {
  if (file === 'gh') { fs.appendFileSync(process.env.FIXTURE_BASE + '/gh.jsonl', JSON.stringify({ args, cwd: opts.cwd }) + '\\n'); return '[]\\n'; }
  if (['ps', 'pgrep', 'launchctl'].includes(file.split('/').at(-1))) { const e = Error('fixture: no host processes'); e.status = 1; throw e; }
  return exec(file, args, opts);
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

  it('L1 growth from a lane clones with no reference to the launching lane', () => {
    hold(1);
    const before = snapshot(lane(3));
    const result = acquire(['--hard-max=4', '--growth-max-new=1']);
    expect(success(result).path).toBe(lane(2));
    independent([2]);
    expect(snapshot(lane(3))).toEqual(before);
    expect(result.stderr).toContain('reference is a lane; no object sharing');
  });

  it('L2 reclone of a corrupt lane from a lane has no reference', () => {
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
    expect(readFileSync(join(poolDir, '.lane-journal.jsonl'), 'utf8')).toContain('quarantine-reclone');
    expect(readdirSync(join(poolDir, '.quarantine')).length).toBeGreaterThan(0);
    independent([1]);
    expect(snapshot(lane(3))).toEqual(before);
  });

  it('L3 contention: the loser grows, and both lanes are isolated', async () => {
    const before = snapshot(lane(3));
    const results = await Promise.all([concurrentAcquire('contender-a'), concurrentAcquire('contender-b')]);
    for (const result of results) expect(result.signal, result.stderr).toBeNull();
    expect(results.map(result => success(result).path).sort()).toEqual([lane(1), lane(2)]);
    independent([1, 2]);
    expect(snapshot(lane(3))).toEqual(before);
  }, 40_000);

  it('L4 reaping: a lane-launched acquire skips the reaper and leaves the registry', () => {
    addLane(2);
    const marker = ghost(), before = snapshot(lane(3));
    const result = acquire(['--lane=2']);
    expect(success(result).path).toBe(lane(2));
    expect(readFileSync(leaseFile(1), 'utf8')).toBe(marker);
    expect(result.stderr).toContain('reaper skipped: acquire launched from a lane');
    const calls = existsSync(join(base, 'gh.jsonl')) ? readFileSync(join(base, 'gh.jsonl'), 'utf8').trim().split('\n').map(JSON.parse) : [];
    expect(calls.filter(call => call.cwd === lane(3))).toEqual([]);
    expect(snapshot(lane(3))).toEqual(before);
    expectNoPoolFiles();
  });

  it('L4 control: the same ghost is reaped from a non-lane checkout', () => {
    addLane(2); ghost();
    const result = acquire(['--lane=2'], primary, 'primary-session');
    success(result);
    expect(existsSync(leaseFile(1))).toBe(false);
    expect(result.stderr).toContain('reaped lane-1 before acquire');
  });

  it('L6 existing-lane adopt from a lane', () => {
    const before = snapshot(lane(3));
    expect(success(acquire(['--lane=1', '--adopt'])).path).toBe(lane(1));
    expect(snapshot(lane(3))).toEqual(before);
    expectNoPoolFiles();
  });

  it.each([true, false])('L7 the launching lane is never claimed (explicit=%s)', explicit => {
    addLane(2); hold(1); hold(2); rmSync(leaseFile(3));
    const before = snapshot(lane(3));
    const result = acquire(explicit ? ['--lane=3'] : []);
    expect(result.status, result.stderr).toBe(1);
    expect(result.stderr).toContain(explicit ? 'acquire --lane=3: lane-3 is the lane this acquire runs from' : 'no free lane');
    expect(existsSync(join(poolDir, '.quarantine-state/lane-3.evidence.jsonl'))).toBe(false);
    expect(existsSync(leaseFile(3))).toBe(false);
    expect(snapshot(lane(3))).toEqual(before);
  });

  it('L7b recovery never reaches the launching lane', () => {
    addLane(2); hold(1); hold(2); rmSync(leaseFile(3));
    const before = snapshot(lane(3));
    const result = acquire([], lane(3), 'launch-session', { LANE_POOL_AUTO_RECOVER: '1' });
    expect(result.status, result.stderr).toBe(1);
    expect(result.stderr).toContain('no free lane');
    expect(result.stderr).toContain('recovery skipped: acquire launched from a lane');
    expect(existsSync(join(base, 'backup')) ? readdirSync(join(base, 'backup')) : []).toEqual([]);
    expect(readFileSync(join(poolDir, '.lane-journal.jsonl'), 'utf8')).not.toMatch(/"action":"reclaim"/);
    expect(existsSync(leaseFile(3))).toBe(false);
    expect(snapshot(lane(3))).toEqual(before);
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
  });

  it('L11 release from the launching lane leaves its registry', () => {
    const acquired = success(acquire(['--lane=1']));
    // Re-seed after acquire: baseline pre-clear removes 7001. Release must itself preserve these bytes.
    seedRegistry();
    const before = snapshot(lane(3));
    const result = run('release', ['--lane=1', `--session=${acquired.session}`]);
    expect(success(result).released).toBe(1);
    expect(existsSync(leaseFile(1))).toBe(false);
    expect(snapshot(lane(3))).toEqual(before);
    expectNoPoolFiles();
  });

  it('L13 --branch=main from a lane ignores the lane origin/HEAD', () => {
    git(['symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/decoy'], lane(3));
    const before = snapshot(lane(3)), main = git(['rev-parse', 'origin/main'], primary);
    expect(success(acquire(['--lane=1'])).path).toBe(lane(1));
    expect(git(['rev-parse', 'HEAD'], lane(1))).toBe(main);
    expect(git(['symbolic-ref', '--short', 'HEAD'], lane(1))).toBe('main');
    expect(snapshot(lane(3))).toEqual(before);
    expectNoPoolFiles();
  });

  it('L14 an --item map from a lane goes to the pool file', () => {
    const before = snapshot(lane(3)), bytes = readFileSync(registry(lane(3)), 'utf8');
    const result = acquire(['--lane=1', '--item=7301'], lane(3), 'l14-holder');
    const acquired = success(result);
    expect(JSON.parse(readFileSync(poolRegistry(), 'utf8'))['7301']).toMatchObject({ lane: 1, repo: 'web-everything' });
    expect(result.stderr.split('\n').find(line => line.includes('mapped item(s) 7301'))).toContain(poolRegistry());
    expect(readFileSync(registry(lane(3)), 'utf8')).toBe(bytes);
    expect(snapshot(lane(3))).toEqual(before);
    expect(success(run('release', ['--lane=1', `--session=${acquired.session}`])).released).toBe(1);
    expect(JSON.parse(readFileSync(poolRegistry(), 'utf8'))).not.toHaveProperty('7301');
    expect(snapshot(lane(3))).toEqual(before);
  });

  it('L15 release --all-pools from a lane unmaps the pool file and preserves the launch lease', () => {
    const before = snapshot(lane(3)), marker = readFileSync(leaseFile(3), 'utf8');
    success(acquire(['--lane=1', '--item=7301'], lane(3), 'l15-holder'));
    expect(JSON.parse(readFileSync(poolRegistry(), 'utf8'))).toHaveProperty('7301');
    expect(success(run('release', ['--all-pools', '--session=l15-holder'])).released).toBe(1);
    expect(existsSync(leaseFile(1))).toBe(false);
    expect(readFileSync(leaseFile(3), 'utf8')).toBe(marker);
    expect(JSON.parse(readFileSync(poolRegistry(), 'utf8'))).not.toHaveProperty('7301');
    expect(snapshot(lane(3))).toEqual(before);
  });

  it('L18 release --all-pools cleans the other pool launch file and preserves this pool map', () => {
    hold(1, 'l18-holder');
    const otherPool = join(dirname(poolDir), 'other-repo');
    cpSync(lane(1), join(otherPool, 'lane-1'), { recursive: true });
    // The other pool resolves a primary beside the launching lane, as in L16 (f).
    git(['clone', '--quiet', origin, join(poolDir, 'other-repo')]);
    success(run('release', ['--lane=1', '--session=l18-holder'], primary));
    hold(1, 'l18-web-holder');
    const otherFile = join(otherPool, '.launch-registry/lane-none.json');
    mkdirSync(dirname(otherFile), { recursive: true });
    writeFileSync(otherFile, JSON.stringify({ 7302: { lane: 1, repo: 'other-repo' } }) + '\n');
    mkdirSync(dirname(poolRegistry()), { recursive: true });
    writeFileSync(poolRegistry(), JSON.stringify({ 7303: { lane: 1, repo: 'web-everything' } }) + '\n');
    const before = snapshot(lane(3)), marker = readFileSync(leaseFile(3), 'utf8');
    const bytes = readFileSync(poolRegistry(), 'utf8');
    expect(success(run('release', ['--all-pools', '--session=l18-holder'])).released).toBe(1);
    expect(existsSync(join(otherPool, 'lane-1/.git/.lane-lease'))).toBe(false);
    expect(JSON.parse(readFileSync(otherFile, 'utf8'))).toEqual({});
    expect(readFileSync(poolRegistry(), 'utf8')).toBe(bytes);
    expect(readFileSync(leaseFile(3), 'utf8')).toBe(marker);
    expect(snapshot(lane(3))).toEqual(before);
  });

  it.each(['a primary', 'b lane-5', 'c reset'])(
    'L19 unmap sweeps the lane-3 map from %s', kind => {
      success(acquire(['--no-reset', '--lane=1', '--item=7301'], lane(3), 'l19-holder'));
      expect(JSON.parse(readFileSync(poolRegistry(), 'utf8'))).toHaveProperty('7301');
      // Match by lane AND repo in every file, and preserve unrelated entries.
      writeFileSync(poolRegistry(), JSON.stringify({
        ...JSON.parse(readFileSync(poolRegistry(), 'utf8')),
        7398: { lane: 1, repo: 'other-repo' }, 7399: { lane: 2, repo: 'web-everything' },
      }) + '\n');
      seedRegistry(primary, { 7201: { lane: 1, repo: 'web-everything' } });
      const before = snapshot(lane(3));
      if (kind === 'b lane-5') addLane(5);
      const result = kind === 'c reset'
        ? acquire(['--lane=1', `--reference=${primary}`], primary, 'l19-holder')
        : run('release', ['--lane=1', '--session=l19-holder', ...(kind === 'a primary' ? [`--reference=${primary}`] : [])],
          kind === 'b lane-5' ? lane(5) : primary);
      const value = success(result);
      if (kind !== 'c reset') expect(value.released).toBe(1);
      expect(JSON.parse(readFileSync(poolRegistry(), 'utf8'))).toEqual({
        7398: { lane: 1, repo: 'other-repo' }, 7399: { lane: 2, repo: 'web-everything' },
      });
      expect(result.stderr).toContain(`unmapped item(s) 7301 (lane 1) from ${poolRegistry()}`);
      if (kind !== 'b lane-5') expect(readFileSync(registry(primary), 'utf8')).toBe('{}\n');
      expect(readdirSync(dirname(poolRegistry()))).toEqual(['lane-3.json']);
      expect(snapshot(lane(3))).toEqual(before);
    });

  it.each(['a file link', 'b directory link', 'c malformed files', 'd absent directory'])(
    'L19b sweep never follows links or fails release (%s)', kind => {
      hold(1, 'l19b-holder');
      addLane(5);
      seedRegistry(lane(5), { 7301: { lane: 1, repo: 'web-everything' } });
      const dir = dirname(poolRegistry()), target = join(lane(5), '.claude');
      let skipped;
      if (kind === 'a file link') {
        mkdirSync(dir);
        skipped = join(dir, 'lane-5.json');
        symlinkSync(registry(lane(5)), skipped);
      } else if (kind === 'b directory link') {
        skipped = dir;
        symlinkSync(target, dir);
      } else if (kind === 'c malformed files') {
        mkdirSync(join(dir, 'lane-7.json'), { recursive: true });
        writeFileSync(join(dir, 'lane-8.json'), '{bad json\n');
      }
      const targetBefore = snapshot(target), before = existsSync(dir) ? snapshot(dir) : undefined;
      const result = run('release', ['--lane=1', '--session=l19b-holder', `--reference=${primary}`], primary);
      expect(success(result).released).toBe(1);
      expect(existsSync(leaseFile(1))).toBe(false);
      expect(snapshot(target)).toEqual(targetBefore);
      if (before) expect(snapshot(dir)).toEqual(before);
      else expect(existsSync(dir)).toBe(false);
      if (skipped) expect(result.stderr).toContain(`launch registry sweep skipped: ${skipped}`);
    });

  it.each(['a directory link', 'b file link', 'c dangling directory', 'd dangling file', 'e release', 'f all-pools'])(
    'L16 refuses a pool registry before lease mutation (%s)', kind => {
      const releasing = kind.startsWith('e') || kind.startsWith('f');
      if (releasing) success(acquire(['--lane=1'], lane(3), 'l16-holder'));
      const second = join(dirname(poolDir), 'other-repo/lane-1');
      if (kind.startsWith('f')) cpSync(lane(1), second, { recursive: true });
      const leaseBefore = releasing ? readFileSync(leaseFile(1), 'utf8') : undefined;
      const secondBefore = kind.startsWith('f') ? readFileSync(join(second, '.git/.lane-lease'), 'utf8') : undefined;
      const before = snapshot(lane(3)), marker = readFileSync(leaseFile(3), 'utf8');
      const fileLink = kind.startsWith('b') || kind.startsWith('d');
      const refused = fileLink ? poolRegistry() : dirname(poolRegistry());
      const missing = kind.startsWith('c') ? join(base, 'missing-dir') : join(lane(3), '.claude/missing.json');
      const target = kind.startsWith('c') || kind.startsWith('d') ? missing
        : fileLink ? registry(lane(3)) : join(lane(3), '.claude');
      if (fileLink) mkdirSync(dirname(poolRegistry()), { recursive: true });
      symlinkSync(target, refused);
      const registryBefore = snapshot(dirname(poolRegistry()));
      const result = releasing ? run('release', [kind.startsWith('f') ? '--all-pools' : '--lane=1', '--session=l16-holder'])
        : acquire(['--no-reset', '--lane=1', '--item=7301'], lane(3), 'l16-holder');
      expect(result.status, result.stderr).not.toBe(0);
      expect(result.stderr).toContain(refused);
      if (releasing) expect(readFileSync(leaseFile(1), 'utf8')).toBe(leaseBefore);
      else expect(existsSync(leaseFile(1))).toBe(false);
      if (kind.startsWith('f')) expect(readFileSync(join(second, '.git/.lane-lease'), 'utf8')).toBe(secondBefore);
      expect(readFileSync(leaseFile(3), 'utf8')).toBe(marker);
      expect(snapshot(lane(3))).toEqual(before);
      expect(existsSync(missing)).toBe(false);
      expect(snapshot(dirname(poolRegistry()))).toEqual(registryBefore);
    });

  it('L17 an ordinary registry error stays advisory after the lease is taken', () => {
    mkdirSync(poolRegistry(), { recursive: true });
    const before = snapshot(lane(3));
    const result = acquire(['--no-reset', '--lane=1', '--item=7301'], lane(3), 'l17-holder');
    success(result);
    expect(JSON.parse(readFileSync(leaseFile(1), 'utf8')).session).toBe('l17-holder');
    expect(result.stderr).toContain('could not record item→lane map');
    expect(result.stderr).toContain(poolRegistry());
    expect(snapshot(lane(3))).toEqual(before);
  });
});

describe.skipIf(!inScope)('launch-lane guard sinks', () => {
  it('L8 launchLaneOf classifies lexical, real and registry paths without git reads', () => {
    const tryGit = vi.fn(() => { throw Error('unexpected git read'); });
    for (const [referencePath, registryReferencePath, real, expected] of [
      ['/pool/web-everything/lane-3', undefined, undefined, true],
      ['/work/x', undefined, '/pool/web-everything/lane-3', true],
      ['/pool/web-everything/lane-3', undefined, '/pool/web-everything/lane-3', true],
      ['/w/other', '/pool/web-everything/lane-3', undefined, true],
      ['/w/other', '/work/alias', '/pool/web-everything/lane-3', true],
      ['/w/ext-wt', undefined, undefined, false],
      ['/w/lane-9/ext-wt', undefined, undefined, true],
      ['/pool/.candidate-abc', undefined, undefined, false],
      ['/w/primary', undefined, undefined, false],
    ]) {
      const classify = extracted('launchLaneOf', { sep, resolveReal: path => real || path, tryGit });
      expect(classify({ referencePath, registryReferencePath })).toBe(expected);
    }
    expect(tryGit).not.toHaveBeenCalled();
  });

  const launchRepo = { launchLane: true, poolDir: '/pool/web-everything', selfLane: 3, referencePath: '/fixture/lane-3' };
  const poolFile = '/pool/web-everything/.launch-registry/lane-3.json';
  const missingStat = () => { throw Object.assign(Error('fixture missing'), { code: 'ENOENT' }); };
  function registryIO(overrides = {}) {
    const io = { join, dirname: vi.fn(dirname), existsSync: vi.fn(() => true),
      readFileSync: vi.fn(() => '{"7301":{"lane":1}}'), mkdirSync: vi.fn(), writeFileSync: vi.fn(),
      lstatSync: vi.fn(missingStat), ...overrides };
    io.registryPath = extracted('registryPath', io);
    io.assertLaunchRegistry = extracted('assertLaunchRegistry', io);
    return io;
  }
  function expectNoRegistryIO(io) {
    for (const fn of [io.readFileSync, io.mkdirSync, io.writeFileSync]) expect(fn).not.toHaveBeenCalled();
  }

  it.each([true, false])('L8 launch-lane pool-file calls inspect missing paths before existsSync (%s)', present => {
    const io = registryIO({ existsSync: vi.fn(() => present) });
    expect(extracted('readPortRegistry', io)(launchRepo)).toEqual(present ? { 7301: { lane: 1 } } : {});
    extracted('writePortRegistry', io)(launchRepo, { 7301: {} });
    expect(io.lstatSync.mock.calls.map(([path]) => path)).toEqual([dirname(poolFile), poolFile, dirname(poolFile), poolFile]);
    expect(io.existsSync).toHaveBeenCalledWith(poolFile);
    if (present) expect(io.readFileSync).toHaveBeenCalledWith(poolFile, 'utf8');
    expect(io.mkdirSync).toHaveBeenCalledWith(dirname(poolFile), { recursive: true });
    expect(io.writeFileSync).toHaveBeenCalledWith(poolFile, JSON.stringify({ 7301: {} }, null, 2) + '\n');
    expect(io.dirname).toHaveBeenCalledWith(poolFile);
  });

  it.each([[true, true], [true, false], [false, true], [false, false]])(
    'L8 refuses symlinks before registry IO (directory=%s, exists=%s)', (directory, present) => {
      const refused = directory ? dirname(poolFile) : poolFile;
      const io = registryIO({ existsSync: vi.fn(() => present), lstatSync: vi.fn(path => ({ isSymbolicLink: () => path === refused })) });
      for (const name of ['readPortRegistry', 'writePortRegistry']) {
        expect(() => extracted(name, io)(launchRepo, {})).toThrow(refused);
        expectNoRegistryIO(io);
      }
      expect(io.existsSync).not.toHaveBeenCalled();
    });

  it.each([dirname(poolFile), poolFile])('L8 refuses lstatSync errors naming path and EACCES (%s)', refused => {
    const io = registryIO({ lstatSync: vi.fn(path => {
      if (path === refused) throw Object.assign(Error('denied'), { code: 'EACCES' });
      return { isSymbolicLink: () => false };
    }) });
    for (const name of ['readPortRegistry', 'writePortRegistry']) {
      expect(() => extracted(name, io)(launchRepo, {})).toThrow(refused);
      expect(() => extracted(name, io)(launchRepo, {})).toThrow('EACCES');
      expectNoRegistryIO(io);
    }
  });

  it('L8 ENOENT permits an empty read and mkdirSync of dirname(file)', () => {
    const io = registryIO({ existsSync: vi.fn(() => false) });
    expect(extracted('readPortRegistry', io)(launchRepo)).toEqual({});
    extracted('writePortRegistry', io)(launchRepo, {});
    expect(io.mkdirSync).toHaveBeenCalledWith(dirname(poolFile), { recursive: true });
  });

  it('L8 late refusal after a clean precheck prevents both registry functions doing IO', () => {
    let calls = 0;
    const io = registryIO({ lstatSync: vi.fn(path => {
      if (++calls <= 2) return missingStat();
      return { isSymbolicLink: () => path === poolFile };
    }) });
    io.assertLaunchRegistry(launchRepo);
    for (const name of ['readPortRegistry', 'writePortRegistry']) {
      expect(() => extracted(name, io)(launchRepo, {})).toThrow(poolFile);
      expectNoRegistryIO(io);
    }
  });

  it('L8 post-check boundary names only the pool registry, never a lane directory', () => {
    const io = registryIO();
    extracted('readPortRegistry', io)(launchRepo);
    extracted('writePortRegistry', io)(launchRepo, {});
    for (const fn of [io.readFileSync, io.mkdirSync, io.writeFileSync]) {
      expect(fn).toHaveBeenCalledTimes(1);
      for (const [path] of fn.mock.calls) {
        expect([poolFile, dirname(poolFile)]).toContain(path);
        expect(path.split(sep).some(part => /^lane-\d+$/.test(part))).toBe(false);
        expect(path.startsWith(launchRepo.referencePath)).toBe(false);
      }
    }
  });

  it.each([[3, '3'], [null, 'none'], [-1, 'none'], [2 ** 60, 'none'], ['../x', 'none'], ['3/../../x', 'none']])(
    'L8 real registryPath bounds selfLane (%s)', (selfLane, suffix) => {
      const path = extracted('registryPath', { join })({ ...launchRepo, selfLane });
      expect(path).toBe(`/pool/web-everything/.launch-registry/lane-${suffix}.json`);
      expect(dirname(path)).toBe(dirname(poolFile));
    });
  it('L8 real registryPath refuses a missing poolDir', () => {
    const path = extracted('registryPath', { join });
    expect(() => path({ launchLane: true, selfLane: 3 })).toThrow();
  });

  it('L8 non-lane registry reads and writes retain their IO', () => {
    const io = { registryPath: vi.fn(() => '/fixture/.claude/lane-ports.json'), existsSync: vi.fn(() => true),
      readFileSync: vi.fn(() => '{"7001":{"lane":1}}'), mkdirSync: vi.fn(), writeFileSync: vi.fn(), join, dirname, lstatSync: vi.fn() };
    io.assertLaunchRegistry = extracted('assertLaunchRegistry', io);
    const repo = { launchLane: false, referencePath: '/fixture' };
    const entries = extracted('readPortRegistry', io)(repo);
    expect(entries).toEqual({ 7001: { lane: 1 } });
    extracted('writePortRegistry', io)(repo, entries);
    for (const fn of [io.existsSync, io.readFileSync, io.mkdirSync, io.writeFileSync]) expect(fn).toHaveBeenCalledTimes(1);
    expect(io.existsSync).toHaveBeenCalledWith('/fixture/.claude/lane-ports.json');
    expect(io.readFileSync).toHaveBeenCalledWith('/fixture/.claude/lane-ports.json', 'utf8');
    expect(io.mkdirSync).toHaveBeenCalledWith('/fixture/.claude', { recursive: true });
    expect(io.writeFileSync).toHaveBeenCalledWith('/fixture/.claude/lane-ports.json', JSON.stringify(entries, null, 2) + '\n');
    expect(io.lstatSync).not.toHaveBeenCalled();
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

  it.each(['acquire', 'release', 'gc', 'list', 'provision', 'refresh', 'remove', 'trim', 'reclaim', 'salvage-unpushed', 'map', 'unmap'])(
    'classification is confined to implicit acquire/release references (%s)', cmd => {
      // Execute the real entry wiring with injected resolver, flags and command (no CLI or host reads).
      const wiring = source.slice(source.lastIndexOf('const repo = resolveRepo();'), source.indexOf("if (process.env.LANE_POOL_TRACE_ORIGIN", source.lastIndexOf('const repo = resolveRepo();')));
      for (const [flags, classified, cwd, laneNumber] of [
        [{}, true, '/pool/web-everything/lane-3', 3],
        [{}, true, '/w/lane-9/ext-wt', null],
        [{}, false, '/w/primary', null],
        [{ reference: '/fixture' }, true, '/pool/web-everything/lane-3', 3],
        [{ repo: '/fixture' }, true, '/pool/web-everything/lane-3', 3],
      ]) {
        const repo = { poolDir: '/pool/web-everything' }, classify = vi.fn(() => classified);
        const ownLaneNumber = vi.fn(() => laneNumber), resolveReal = vi.fn(path => `resolved:${path}`);
        runInNewContext(wiring, { resolveRepo: () => repo, launchLaneOf: classify, cmd, flags,
          ownLaneNumber, resolveReal, process: { cwd: () => cwd }, sep });
        const eligible = ['acquire', 'release'].includes(cmd) && !flags.reference && !flags.repo;
        const expected = eligible && classified;
        expect(classify).toHaveBeenCalledTimes(eligible ? 1 : 0);
        expect(repo.launchLane).toBe(eligible ? classified : undefined);
        expect(repo.selfLane).toBe(expected ? laneNumber : undefined);
        expect(ownLaneNumber).toHaveBeenCalledTimes(expected ? 1 : 0);
        expect(resolveReal.mock.calls).toEqual(expected ? [[cwd], [repo.poolDir]] : []);
        if (expected) {
          expect(ownLaneNumber).toHaveBeenCalledWith(`resolved:${cwd}`, `resolved:${repo.poolDir}`, sep);
          if (laneNumber === null) expect(extracted('registryPath', { join })(repo)).toBe('/pool/web-everything/.launch-registry/lane-none.json');
        }
      }
    });
});
