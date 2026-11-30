import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import * as fs from 'node:fs';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hostname } from 'node:os';
import ts from 'typescript';
import { renewLeaseMarker, withLaneLeaseMutation } from '../lib/lane-lease.mjs';
import { leasePool } from '../conveyor/soak/breaks/lease-keeps-while-renewed.mjs';

// leasePool's bootstrap Git calls that omit cwd must also stay inside the fixture.
const ports = vi.hoisted(() => ({ cwd: undefined, env: undefined }));
vi.mock('../lib/proc-read.mjs', async (original) => {
  const actual = await original();
  return { ...actual, readGit: (args, opts = {}) => actual.readGit(args,
    { ...opts, cwd: opts.cwd ?? ports.cwd, env: ports.env }) };
});

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const script = join(root, 'scripts/lane-pool.mjs');
const nowMs = Date.parse('2026-11-30T12:00:00Z');
const initial = {
  session: 'dispatch-slug', holder: 'holder-one', ownerSession: 'dispatcher', workerSession: 'worker',
  acquiredAt: '2026-11-30T11:00:00Z', ttlMinutes: 240, purpose: 'renew-proof',
  base: 'origin/feature', predictedScope: ['we:scripts/example.mjs'], custom: { retained: true },
};
let pool, scratch, env, preload, gitLog;
const bytes = () => fs.existsSync(pool.marker) ? fs.readFileSync(pool.marker, 'utf8') : null;
const marker = () => JSON.parse(bytes());
const seed = (lease = initial) => fs.writeFileSync(pool.marker, JSON.stringify(lease, null, 2) + '\n');
const argv = (command, extra) => [preload, script, command, ...pool.args, `--repo=${pool.reference}`, ...extra];
function run(command, extra = [], { cwd = pool.reference, environment = {} } = {}) {
  const result = spawnSync(process.execPath, argv(command, extra), {
    cwd, env: { ...env, ...environment }, encoding: 'utf8', timeout: 15_000, maxBuffer: 1024 * 1024,
  });
  expect(result.error, result.stderr).toBeUndefined();
  expect(result.signal, result.stderr).toBeNull();
  return result;
}
const renew = (extra = [], opts) => run('renew', ['--lane=1', '--session=holder-one', ...extra], opts);
function refused(result, before, reason) {
  expect(result.status, result.stdout + result.stderr).toBe(1);
  if (reason) expect(result.stderr).toMatch(reason);
  expect(bytes()).toBe(before);
}
const git = (args) => execFileSync('git', args, {
  cwd: pool.dir, env, encoding: 'utf8', timeout: 10_000, maxBuffer: 1024 * 1024,
}).trim();

beforeAll(() => {
  scratch = fs.mkdtempSync(join(process.env.TMPDIR, 'renew-test-'));
  const home = join(scratch, 'home'), bin = join(scratch, 'bin');
  fs.mkdirSync(home); fs.mkdirSync(bin);
  const empty = join(scratch, 'empty'); fs.writeFileSync(empty, '');
  const preferences = join(scratch, 'preferences.json'); fs.writeFileSync(preferences, '{}');
  // Every host process/daemon probe is injected, never inherited from PATH.
  for (const name of ['gh', 'pgrep', 'ps', 'launchctl', 'claude', 'lsof', 'sysctl', 'uptime']) {
    fs.writeFileSync(join(bin, name), '#!/bin/sh\necho "fixture: no host probe" >&2\nexit 1\n', { mode: 0o755 });
  }
  const realGit = execFileSync('sh', ['-c', 'command -v git'], {
    cwd: scratch, encoding: 'utf8', timeout: 5000, maxBuffer: 4096,
  }).trim();
  gitLog = join(scratch, 'git-calls');
  fs.writeFileSync(join(bin, 'git'), '#!/bin/sh\nprintf "%s\\n" "$*" >> "$RENEW_GIT_LOG"\nexec "$RENEW_REAL_GIT" "$@"\n', { mode: 0o755 });
  const isolated = {
    HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: home, XDG_CACHE_HOME: home,
    TMPDIR: scratch, PATH: `${bin}:${process.env.PATH}`, GIT_CONFIG_GLOBAL: empty, GIT_CONFIG_SYSTEM: empty,
    GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_COUNT: '0', GIT_ALLOW_PROTOCOL: 'file', GIT_TERMINAL_PROMPT: '0',
    WE_PLATFORM_PREFERENCES: preferences, WE_PLATFORM_PREFERENCES_FILE: preferences, WE_TOOL_PREFERENCES: preferences, WE_TELEMETRY: '0',
    CLAUDE_CODE_SESSION_ID: 'fixture-session', RENEW_GIT_LOG: gitLog, RENEW_REAL_GIT: realGit,
    WE_COORDINATION_ROOT: join(scratch, 'coordination'),
  };
  for (const [key, value] of Object.entries(isolated)) vi.stubEnv(key, value);
  ports.cwd = scratch; ports.env = { ...process.env };
  pool = leasePool();
  env = { ...pool.env, ...isolated };
  const clock = join(scratch, 'clock.cjs');
  fs.writeFileSync(clock, `const RealDate = Date; const start = performance.now();
    class Clock extends RealDate {
      constructor(...args) { super(...(args.length ? args : [Clock.now()])); }
      static now() { return ${nowMs} + Math.floor(performance.now() - start); }
    } global.Date = Clock;
    const os = require('node:os');
    os.hostname = () => 'fixture-host'; os.homedir = () => process.env.HOME;
    os.userInfo = () => ({ username: 'fixture', uid: 1000, gid: 1000, shell: 'fixture', homedir: process.env.HOME });
    os.loadavg = () => [0, 0, 0]; os.freemem = () => 8 * 1024 ** 3; os.totalmem = () => 16 * 1024 ** 3;
    const cp = require('node:child_process'), realExec = cp.execFileSync;
    cp.execFileSync = function(file, args, ...rest) {
      if (process.env.RENEW_EXIT_AT_CLONE && args.includes('clone')) process.exit(73);
      if (process.env.RENEW_REPLACE_AT_CLONE && args.includes('clone')) {
        require('node:fs').writeFileSync(process.env.RENEW_REPLACE_AT_CLONE, process.env.RENEW_REPLACEMENT_BODY);
      }
      return realExec.call(this, file, args, ...rest);
    };
    require('node:module').syncBuiltinESMExports();`);
  preload = `--require=${clock}`;
}, 30_000);
beforeEach(() => {
  seed();
  for (const file of [join(pool.dir, '.git/lane-history.jsonl'), join(pool.dir, '../.lane-journal.jsonl')]) {
    fs.rmSync(file, { recursive: true, force: true });
  }
  fs.writeFileSync(gitLog, '');
});
afterEach(() => { vi.restoreAllMocks(); });
afterAll(() => { pool?.close(); vi.unstubAllEnvs(); fs.rmSync(scratch, { recursive: true, force: true }); });

it('importing renewLeaseMarker performs no repository probes or command dispatch', () => {
  const lib = join(root, 'scripts/lib/lane-lease.mjs');
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import cp from 'node:child_process';
    import { syncBuiltinESMExports } from 'node:module';
    let probes = 0, dispatches = 0;
    const forbidden = () => { probes++; throw new Error('unexpected subprocess probe'); };
    cp.execSync = cp.execFileSync = cp.spawnSync = cp.exec = cp.execFile = cp.spawn = forbidden;
    syncBuiltinESMExports();
    process.exit = () => { dispatches++; throw new Error('unexpected command dispatch'); };
    process.argv = ['node', 'forwarder.mjs', 'acquire'];
    const { renewLeaseMarker } = await import(${JSON.stringify(lib)});
    if (typeof renewLeaseMarker !== 'function') throw new Error('missing renewal primitive');
    process.stdout.write(JSON.stringify({ probes, dispatches }) + '\\n');
  `], { cwd: scratch, env, encoding: 'utf8', timeout: 5000, maxBuffer: 4096 });
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toBe('{"probes":0,"dispatches":0}\n'); expect(result.stderr).toBe('');
  expect(fs.readFileSync(gitLog, 'utf8')).toBe('');
});

it('auto-pick acquire skips a lane whose mutation lock is held', () => {
  const second = join(dirname(pool.dir), 'lane-2');
  const lock = join(dirname(pool.dir), '.lane-1.lease-mutation-lock');
  fs.unlinkSync(pool.marker);
  execFileSync('git', ['clone', '-q', pool.origin, second], { env, timeout: 10_000 });
  fs.mkdirSync(lock);
  try {
    const r = run('acquire', ['--session=taker', '--no-reset', '--no-reap', '--no-free-list']);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout.trim()).toBe(second);
    expect(r.stderr).not.toMatch(/at (?:tryClaimLane|lockLaneLeaseMutation)/);
    expect(bytes()).toBeNull();
  } finally { fs.rmSync(lock, { recursive: true }); fs.rmSync(second, { recursive: true }); }
});

it.each(['release', 'trim'])('%s refuses mutation-lock contention without a stack trace', command => {
  if (command === 'trim') seed({ ...initial, acquiredAt: '2020-01-01T00:00:00Z' });
  const before = bytes(), lock = join(dirname(pool.dir), '.lane-1.lease-mutation-lock');
  fs.mkdirSync(lock);
  try {
    const r = run(command, command === 'release' ? ['--lane=1', '--session=holder-one'] : ['--max=0', '--json']);
    expect(r.status, r.stderr).toBe(command === 'release' ? 1 : 0);
    expect(r.stderr).not.toMatch(/at (?:takeMarkerIf|lockLaneLeaseMutation)/);
    expect(bytes()).toBe(before);
    expect(fs.existsSync(pool.dir)).toBe(true);
  } finally { fs.rmSync(lock, { recursive: true }); }
});

// A structural rule complements command races: every raw marker write/remove must be lexically
// inside the shared mutex. Resolve local aliases as well as direct LEASE_MARKER(...) arguments.
const cliTree = ts.createSourceFile(script, fs.readFileSync(script, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
function underMutex(node) {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if ((ts.isArrowFunction(parent) || ts.isFunctionExpression(parent))
      && ts.isCallExpression(parent.parent)
      && parent.parent.expression.getText(cliTree) === 'withLaneLeaseMutation'
      && parent.parent.arguments[1] === parent) return true;
  }
  return false;
}
const markerFunctions = ['writeLeaseAtomic', 'recloneLane', 'takeMarkerIf',
  'claimLaneForRemoval', 'cmdReclaim', 'cmdReclaimSalvage', 'cmdAdopt'];
function rawMarkerMutations(fn) {
  const name = fn.name?.text;
  const aliases = new Set(name === 'writeLeaseAtomic' ? ['file'] : []);
  const containsMarker = node => {
    if (ts.isIdentifier(node) && aliases.has(node.text)) return true;
    if (ts.isCallExpression(node) && node.expression.getText(cliTree) === 'LEASE_MARKER') return true;
    return ts.forEachChild(node, containsMarker) === true;
  };
  const declarations = [];
  const collect = node => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) declarations.push(node);
    ts.forEachChild(node, collect);
  };
  collect(fn);
  for (let pass = 0; pass <= declarations.length; pass++) {
    for (const node of declarations) if (containsMarker(node.initializer)) aliases.add(node.name.text);
  }
  const mutations = [];
  const inspect = node => {
    if (ts.isCallExpression(node) && ['writeFileSync', 'rmSync', 'unlinkSync', 'renameSync', 'linkSync'].includes(node.expression.getText(cliTree))
      && node.arguments.some(containsMarker)) {
      mutations.push(node);
    }
    ts.forEachChild(node, inspect);
  };
  inspect(fn);
  return mutations;
}
it.each(markerFunctions)('all raw marker mutations in %s require the shared mutex', name => {
  const fn = cliTree.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name);
  expect(fn, `missing function ${name}`).toBeDefined();
  const mutations = rawMarkerMutations(fn);
  expect(mutations.length, `${name}: rule must check a marker mutation`).toBeGreaterThan(0);
  for (const node of mutations) expect(underMutex(node), `${name}: unprotected ${node.getText(cliTree)}`).toBe(true);
});
it('new CLI marker writers also require the mutation mutex', () => {
  // Include top-level statements and arrow functions as well as named function declarations.
  for (const statement of cliTree.statements) {
    for (const node of rawMarkerMutations(statement)) {
      expect(underMutex(node), `unprotected marker mutation: ${node.getText(cliTree)}`).toBe(true);
    }
  }
});
it('exclusive lease claim catch sites handle mutation-lock contention', () => {
  const fn = cliTree.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'tryClaimLane');
  const catches = [];
  const inspect = node => {
    if (ts.isCatchClause(node) && node.getText(cliTree).includes("'EEXIST'")) catches.push(node.getText(cliTree));
    ts.forEachChild(node, inspect);
  };
  inspect(fn);
  expect(catches.length).toBeGreaterThan(0);
  for (const clause of catches) expect(clause).toContain("'ELEASEMUTATIONLOCKED'");
});
it('mutation callbacks never exit directly or call the known exiting clone helper', () => {
  const inspect = node => {
    if (ts.isCallExpression(node) && underMutex(node)) {
      expect(['fail', 'process.exit', 'cloneLane']).not.toContain(node.expression.getText(cliTree));
    }
    ts.forEachChild(node, inspect);
  };
  inspect(cliTree);
});
it('the reclone network operation precedes the locked marker carry', () => {
  const fn = cliTree.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'recloneLane');
  const calls = [];
  const collect = node => {
    if (ts.isCallExpression(node)) calls.push(node);
    ts.forEachChild(node, collect);
  };
  collect(fn);
  const clone = calls.find(node => node.expression.getText(cliTree) === 'cloneLane');
  const locked = calls.find(node => node.expression.getText(cliTree) === 'withLaneLeaseMutation');
  expect(clone).toBeDefined(); expect(locked).toBeDefined();
  expect(underMutex(clone)).toBe(false); expect(clone.pos).toBeLessThan(locked.pos);
});
it('records the mutation owner and releases the lock after a thrown action', () => {
  const lock = join(dirname(pool.dir), '.lane-1.lease-mutation-lock');
  expect(() => withLaneLeaseMutation(pool.marker, () => {
    expect(JSON.parse(fs.readFileSync(join(lock, 'owner.json'), 'utf8'))).toEqual({ pid: process.pid, host: hostname() });
    throw new Error('fixture action failed');
  })).toThrow('fixture action failed');
  expect(fs.existsSync(lock)).toBe(false);
});
it.each(['alive', 'dead', 'foreign', 'malformed', 'oversized'])('reports a %s mutation owner without reaping its lock', state => {
  const lock = join(dirname(pool.dir), '.lane-1.lease-mutation-lock');
  const owner = state === 'malformed' ? { pid: -1 } : { pid: 12345, host: state === 'foreign' ? 'foreign-host' : hostname() };
  fs.mkdirSync(lock); fs.writeFileSync(join(lock, 'owner.json'), state === 'oversized' ? ' '.repeat(8192) : JSON.stringify(owner));
  const probe = vi.spyOn(process, 'kill').mockImplementation(() => {
    if (state === 'dead') throw Object.assign(new Error('gone'), { code: 'ESRCH' });
    return true;
  });
  try {
    const r = renewLeaseMarker(pool.marker, { session: initial.holder }, { now: () => nowMs });
    expect(r.ok).toBe(false);
    expect(r.reason).toContain(['alive', 'dead'].includes(state) ? `pid 12345 is ${state}` : 'owner unknown');
    expect(probe.mock.calls).toEqual(['alive', 'dead'].includes(state) ? [[12345, 0]] : []);
    expect(fs.existsSync(lock)).toBe(true);
  } finally { fs.rmSync(lock, { recursive: true }); }
});
it('an exiting reclone leaves the original lane and lease present without a mutation lock', () => {
  const index = join(pool.dir, '.git/index'), head = join(pool.dir, '.git/refs/heads/main');
  const originalIndex = fs.readFileSync(index), originalHead = fs.readFileSync(head);
  try {
    fs.writeFileSync(index, 'garbage-not-an-index');
    fs.writeFileSync(head, '6b284a65a58521515c0bdcf9550484df3964df2c\n');
    const r = run('acquire', ['--lane=1', `--session=${initial.session}`, '--no-reap'],
      { environment: { RENEW_EXIT_AT_CLONE: '1' } });
    expect(r.status, r.stderr).toBe(73);
    expect(fs.existsSync(join(pool.dir, '.git'))).toBe(true);
    expect(marker().holder).toBe(initial.holder);
    expect(fs.existsSync(join(dirname(pool.dir), '.lane-1.lease-mutation-lock'))).toBe(false);
  } finally { fs.writeFileSync(index, originalIndex); fs.writeFileSync(head, originalHead); }
});
it('a refused staged reclone and its rollback preserve a replacement holder', () => {
  const index = join(pool.dir, '.git/index'), head = join(pool.dir, '.git/refs/heads/main');
  const originalIndex = fs.readFileSync(index), originalHead = fs.readFileSync(head);
  const replacement = JSON.stringify({ ...initial, session: 'replacement', holder: 'replacement-holder' });
  try {
    fs.writeFileSync(index, 'garbage-not-an-index');
    fs.writeFileSync(head, '6b284a65a58521515c0bdcf9550484df3964df2c\n');
    const r = run('acquire', ['--lane=1', `--session=${initial.session}`, '--no-reap'],
      { environment: { RENEW_REPLACE_AT_CLONE: pool.marker, RENEW_REPLACEMENT_BODY: replacement } });
    refused(r, replacement, /lease changed while staging reclone/);
    expect(fs.readFileSync(index, 'utf8')).toBe('garbage-not-an-index');
    expect(fs.existsSync(join(dirname(pool.dir), '.lane-1.lease-mutation-lock'))).toBe(false);
  } finally { fs.writeFileSync(index, originalIndex); fs.writeFileSync(head, originalHead); }
});

it('holder renews its own live lease, preserves every other field, reports JSON and adds no lane history', () => {
  const history = join(pool.dir, '.git/lane-history.jsonl');
  fs.writeFileSync(history, '{"event":"acquire"}\n');
  const r = renew(['--json']);
  expect(r.status, r.stderr).toBe(0);
  const written = marker(), json = JSON.parse(r.stdout);
  expect(written).toEqual({ ...initial, renewedAt: written.renewedAt });
  expect(Date.parse(written.renewedAt)).toBeGreaterThanOrEqual(nowMs);
  expect(json).toEqual({ lane: 1, holder: initial.holder, session: initial.session,
    renewedAt: written.renewedAt, ttlMinutes: 240, wasExpired: false,
    expiresAt: new Date(Date.parse(written.renewedAt) + 240 * 60_000).toISOString() });
  expect(fs.readFileSync(history, 'utf8')).toBe('{"event":"acquire"}\n');
  const events = fs.readFileSync(join(pool.dir, '../.lane-journal.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  expect(events.map(e => e.action)).toEqual(['renew']);
  expect(events[0].leaseSession).toBe(initial.session);
});
it('holder renews its own expired lease', () => {
  const expired = { ...initial, acquiredAt: '2020-01-01T00:00:00Z' }; seed(expired);
  const r = renew(['--json']);
  expect(r.status, r.stderr).toBe(0);
  expect(JSON.parse(r.stdout).wasExpired).toBe(true);
  expect(r.stderr).toMatch(/expired/i);
  expect(marker()).toEqual({ ...expired, renewedAt: marker().renewedAt });
  const renewed = bytes();
  refused(run('acquire', ['--lane=1', '--session=taker', '--no-reset', '--no-reap']), renewed, /leased|held/i);
});
it('renew refuses a lane taken by someone else', () => {
  seed({ ...initial, acquiredAt: '2020-01-01T00:00:00Z' });
  const taken = run('acquire', ['--lane=1', '--session=taker', '--no-reset', '--no-reap', '--json']);
  expect(taken.status, taken.stderr).toBe(0);
  expect(marker().holder).not.toBe(initial.holder);
  const holder = marker().holder;
  refused(renew(), bytes(), new RegExp(holder));
});
it('release then acquire with the old session slug mints a new holder and refuses the old holder', () => {
  const released = run('release', ['--lane=1', '--session=holder-one']);
  expect(released.status, released.stderr).toBe(0);
  expect(bytes()).toBeNull();
  expect(run('acquire', ['--lane=1', `--session=${initial.session}`, '--no-reset', '--no-reap']).status).toBe(0);
  expect(marker().holder).not.toBe(initial.holder);
  refused(renew(), bytes(), new RegExp(marker().holder));
});
it.each([initial.acquiredAt, '2020-01-01T00:00:00Z'])('same-session reacquire without release keeps the holder and stays renewable (acquired %s)', acquiredAt => {
  seed({ ...initial, acquiredAt });
  const r = run('acquire', ['--lane=1', `--session=${initial.session}`, '--no-reset', '--no-reap']);
  expect(r.status, r.stderr).toBe(0);
  expect(marker().holder).toBe(initial.holder);
  expect(renew().status).toBe(0);
});
it.each(['dispatch-slug', 'dispatcher', 'worker', 'different-holder'])('refuses non-holder identity %s', session => {
  refused(renew([`--session=${session}`]), bytes(), /holder-one/);
});
it('accepts lease.session only for a legacy marker with no holder', () => {
  const legacy = { ...initial }; delete legacy.holder; seed(legacy);
  const r = renew([`--session=${legacy.session}`, '--json']);
  expect(r.status, r.stderr).toBe(0);
  expect(marker()).toEqual({ ...legacy, renewedAt: marker().renewedAt });
  expect(JSON.parse(r.stdout).holder).toBeNull();
});
it.each([[], ['--session'], ['--session=']].map(flags => ({ flags })))('requires explicit nonempty --session: $flags, ignoring LANE_SESSION', ({ flags }) => {
  refused(run('renew', ['--lane=1', ...flags], { environment: { LANE_SESSION: initial.holder } }), bytes(), /--session/);
});
it.each([[], ['--lane'], ['--lane=0'], ['--lane=abc']].map(flags => ({ flags })))('refuses missing or invalid lane $flags', ({ flags }) => {
  refused(run('renew', [...flags, '--session=holder-one']), bytes(), /--lane/);
});
it.each(['--lane', '--lane=true', '--lane=0', '--lane=-1', '--lane=abc', '--lane=1.0', '--lane=1e0', '--lane=0x1', '--lane=1\n'])(
  'requires a positive integer string and prints renew usage for %j', flag => {
    refused(run('renew', [flag, '--session=holder-one']), bytes(), /usage:.*renew.*--lane=<positive integer>/);
  });
it.each(['', '0', '-1', 'abc', 'Infinity', '1441'])('refuses invalid requested TTL %j even with exact-ttl', ttl => {
  refused(renew([`--ttl-minutes=${ttl}`, '--exact-ttl']), bytes(), /ttl-minutes/);
});
it('refuses bare --ttl-minutes', () => { refused(renew(['--ttl-minutes']), bytes(), /ttl-minutes/); });
it.each(['--force', '--force=false'])('refuses any explicit force flag %s', flag => {
  refused(renew([flag]), bytes(), /--force/);
});
it.each([[[], 17], [['--ttl-minutes=30'], 240], [['--ttl-minutes=30', '--exact-ttl'], 30], [['--ttl-minutes=1440'], 1440]])(
  'TTL flags %j produce %s minutes', (flags, ttl) => {
    seed({ ...initial, ttlMinutes: 17 });
    const r = renew(flags); expect(r.status, r.stderr).toBe(0); expect(marker().ttlMinutes).toBe(ttl);
  });
it('keeps an absent legacy TTL absent while reporting the default expiry', () => {
  const legacy = { ...initial }; delete legacy.ttlMinutes; seed(legacy);
  const r = renew(['--json']); expect(r.status, r.stderr).toBe(0);
  expect(marker()).not.toHaveProperty('ttlMinutes'); expect(JSON.parse(r.stdout).ttlMinutes).toBe(240);
});
it.each([
  ['reserved', { reserved: true }], ['unparseable acquiredAt', { acquiredAt: 'bad-date' }],
  ['zero stored TTL', { ttlMinutes: 0 }], ['negative stored TTL', { ttlMinutes: -5 }],
  ['string stored TTL', { ttlMinutes: '240' }], ['null stored TTL', { ttlMinutes: null }],
  ['malformed holder', { holder: 42 }],
])('refuses %s without repairing it via a requested TTL', (_label, values) => {
  seed({ ...initial, ...values }); refused(renew(['--ttl-minutes=240']), bytes());
});
it.each(['[]', 'null', 'true', '42', '"text"', '{bad json'])('refuses malformed or non-object marker %s', body => {
  fs.writeFileSync(pool.marker, body); refused(renew(), body);
});
it('refuses a released lane without creating a marker', () => {
  fs.unlinkSync(pool.marker); refused(renew(), null, /lease|marker/i);
});
it('refuses an unreadable marker without changing it', () => {
  fs.chmodSync(pool.marker, 0);
  try {
    const r = renew(); expect(r.status, r.stderr).toBe(1); expect(r.stderr).toMatch(/lease|marker|EACCES/i);
  } finally { fs.chmodSync(pool.marker, 0o600); }
  expect(bytes()).toBe(JSON.stringify(initial, null, 2) + '\n');
});
it('refuses an oversized marker with an operator inspection fallback', () => {
  fs.appendFileSync(pool.marker, ' '.repeat(64 * 1024));
  refused(renew(), bytes(), /64 KiB.*inspect.*manually/);
});
it('warns but succeeds when the journal cannot be written', () => {
  fs.mkdirSync(join(pool.dir, '../.lane-journal.jsonl'));
  const r = renew(); expect(r.status, r.stderr).toBe(0);
  expect(marker().renewedAt).toBeDefined(); expect(r.stderr).toMatch(/warn.*journal/i);
});
it('pads a shorter rewrite without trailing JSON and writes only once at offset zero', () => {
  fs.appendFileSync(pool.marker, ' '.repeat(4096)); const oldLength = fs.statSync(pool.marker).size;
  const write = vi.fn(fs.writeSync);
  const result = renewLeaseMarker(pool.marker, { session: initial.holder }, { fs: { ...fs, writeSync: write }, now: () => nowMs });
  expect(result.ok, result.reason).toBe(true);
  expect(fs.statSync(pool.marker).size).toBe(oldLength);
  expect(write).toHaveBeenCalledTimes(1); expect(write.mock.calls[0].slice(2)).toEqual([0, oldLength, 0]);
  expect(marker().renewedAt).toBe(new Date(nowMs).toISOString());
});
it.each(['open failure', 'read failure', 'write failure', 'failed re-read', 'stat failure', 'close failure', 'unconfirmed fields', 'stale confirmation', 'invalid confirmation clock'])(
  'IO helper fails closed on %s', fault => {
    let reads = 0, clocks = 0;
    const io = { ...fs, openSync: vi.fn(fs.openSync), writeSync: vi.fn(fs.writeSync), closeSync: vi.fn(fs.closeSync) };
    const denied = () => { throw new Error(`fixture ${fault}`); };
    if (fault === 'open failure') io.openSync = vi.fn(denied);
    if (fault === 'read failure') io.readFileSync = denied;
    if (fault === 'write failure') io.writeSync = vi.fn(denied);
    if (fault === 'stat failure') io.statSync = denied;
    if (fault === 'close failure') io.closeSync = vi.fn(fd => { fs.closeSync(fd); denied(); });
    if (['failed re-read', 'unconfirmed fields', 'stale confirmation'].includes(fault)) {
      io.readFileSync = (file, ...args) => {
        if (++reads === 1) return fs.readFileSync(file, ...args);
        if (fault === 'failed re-read') return denied();
        const value = JSON.parse(fs.readFileSync(file, ...args));
        return JSON.stringify(fault === 'unconfirmed fields' ? { ...value, holder: 'replacement' } : { ...value, acquiredAt: 'bad-date' });
      };
    }
    const before = bytes();
    const r = renewLeaseMarker(pool.marker, { session: initial.holder }, {
      fs: io, now: () => fault === 'invalid confirmation clock' && ++clocks > 1 ? NaN : nowMs,
    });
    expect(r.ok).toBe(false); expect(r.reason).toMatch(/renew not confirmed/);
    if (['open failure', 'read failure'].includes(fault)) expect(bytes()).toBe(before);
    if (fault !== 'open failure') expect(io.closeSync).toHaveBeenCalledTimes(1);
  });

it.each(['short write', 'interrupted write'])('a real %s leaves the original marker unchanged and readable as a lease', fault => {
  const before = bytes();
  const write = vi.fn((fd, data, offset, length, position) => {
    fs.ftruncateSync(fd, 0);
    const written = fs.writeSync(fd, data, offset, Math.floor(length / 2), position);
    if (fault === 'interrupted write') throw new Error('fixture interrupted write');
    return written;
  });
  const r = renewLeaseMarker(pool.marker, { session: initial.holder }, { fs: { ...fs, writeSync: write }, now: () => nowMs });
  expect(r.ok).toBe(false);
  expect(r.reason).toMatch(/renew not confirmed.*(short marker write|interrupted write)/);
  expect(write).toHaveBeenCalledTimes(1);
  expect(bytes()).toBe(before);
  expect(marker()).toEqual(initial);
});
it('fsyncs a same-directory temporary lease before atomically renaming it over the marker', () => {
  const before = bytes(), events = [];
  const io = {
    ...fs,
    writeSync: (...args) => { events.push('write'); return fs.writeSync(...args); },
    fsyncSync: fd => { events.push('fsync'); fs.fsyncSync(fd); },
    renameSync: (from, to) => {
      events.push('rename');
      expect(from).not.toBe(pool.marker); expect(dirname(from)).toBe(dirname(pool.marker)); expect(to).toBe(pool.marker);
      expect(bytes()).toBe(before);
      expect(JSON.parse(fs.readFileSync(from, 'utf8'))).toEqual({ ...initial, renewedAt: new Date(nowMs).toISOString() });
      fs.renameSync(from, to);
    },
  };
  const r = renewLeaseMarker(pool.marker, { session: initial.holder }, { fs: io, now: () => nowMs });
  expect(r.ok, r.reason).toBe(true);
  expect(events).toEqual(['write', 'fsync', 'rename']);
  expect(marker()).toEqual({ ...initial, renewedAt: new Date(nowMs).toISOString() });
});
it.each(['fsyncSync', 'renameSync'])('refuses %s failure without modifying the original marker or leaving a temporary file', operation => {
  const before = bytes(), files = fs.readdirSync(dirname(pool.marker));
  const r = renewLeaseMarker(pool.marker, { session: initial.holder }, {
    fs: { ...fs, [operation]: () => { throw new Error(`fixture ${operation} failed`); } }, now: () => nowMs,
  });
  expect(r.ok).toBe(false); expect(r.reason).toContain(`fixture ${operation} failed`);
  expect(bytes()).toBe(before); expect(marker()).toEqual(initial);
  expect(fs.readdirSync(dirname(pool.marker))).toEqual(files);
});
it('preserves a replacement lease immediately before rename', () => {
  let release, acquisition, replacement;
  const r = renewLeaseMarker(pool.marker, { session: initial.holder }, {
    now: () => nowMs,
    fs: { ...fs, renameSync: (from, to) => {
      release = run('release', ['--lane=1', '--session=holder-one']);
      if (release.status === 0) {
        acquisition = run('acquire', ['--lane=1', '--session=replacement', '--no-reset', '--no-reap']);
        replacement = bytes();
      }
      fs.renameSync(from, to);
    } },
  });
  expect(release).toBeDefined();
  if (release.status === 0) {
    expect(acquisition.status, acquisition.stderr).toBe(0);
    expect(bytes()).toBe(replacement);
    expect(r.ok).toBe(false);
  } else {
    expect(release.status).toBe(1); expect(release.stderr).toMatch(/lease mutation lock.*held/);
    expect(r.ok, r.reason).toBe(true);
    expect(run('release', ['--lane=1', '--session=holder-one']).status).toBe(0);
    const acquired = run('acquire', ['--lane=1', '--session=replacement', '--no-reset', '--no-reap']);
    expect(acquired.status, acquired.stderr).toBe(0);
    expect(marker().session).toBe('replacement');
  }
});
it('does not recreate a marker released immediately before rename', () => {
  let release;
  const r = renewLeaseMarker(pool.marker, { session: initial.holder }, {
    now: () => nowMs,
    fs: { ...fs, renameSync: (from, to) => {
      release = run('release', ['--lane=1', '--session=holder-one']);
      fs.renameSync(from, to);
    } },
  });
  expect(release).toBeDefined();
  if (release.status === 0) {
    expect(bytes()).toBeNull();
    expect(r.ok).toBe(false);
  } else {
    expect(release.status).toBe(1); expect(release.stderr).toMatch(/lease mutation lock.*held/);
    expect(r.ok, r.reason).toBe(true);
    const released = run('release', ['--lane=1', '--session=holder-one']);
    expect(released.status, released.stderr).toBe(0);
    expect(bytes()).toBeNull();
  }
});
it.each(['acquire', 'adopt'])('blocks %s at the renewal rename boundary', command => {
  let mutation;
  const r = renewLeaseMarker(pool.marker, { session: initial.holder }, {
    now: () => nowMs,
    fs: { ...fs, renameSync: (from, to) => {
      mutation = run(command, ['--lane=1', ...(command === 'acquire'
        ? [`--session=${initial.session}`, '--no-reset', '--no-reap'] : ['--force'])]);
      fs.renameSync(from, to);
    } },
  });
  expect(mutation).toBeDefined(); expect(mutation.status, mutation.stderr).toBe(1);
  expect(mutation.stderr).toMatch(/lease mutation lock.*held/);
  expect(r.ok, r.reason).toBe(true);
  expect(marker()).toEqual({ ...initial, renewedAt: new Date(nowMs).toISOString() });
});
it.each(['directory', 'file'])('refuses an existing mutation lock %s with an operator fallback and leaves it intact', kind => {
  const lock = join(dirname(pool.dir), `.${basename(pool.dir)}.lease-mutation-lock`);
  const before = bytes();
  if (kind === 'directory') fs.mkdirSync(lock); else fs.writeFileSync(lock, 'unknown lock');
  try {
    const r = renewLeaseMarker(pool.marker, { session: initial.holder }, { now: () => nowMs });
    expect(r.ok).toBe(false); expect(r.reason).toMatch(/lease mutation lock.*held.*inspect.*stopped/);
    expect(bytes()).toBe(before); expect(fs.existsSync(lock)).toBe(true);
    if (kind === 'file') expect(fs.readFileSync(lock, 'utf8')).toBe('unknown lock');
  } finally { fs.rmSync(lock, { recursive: true, force: true }); }
});
it('refuses a lock creation error without changing the lease', () => {
  const before = bytes();
  const r = renewLeaseMarker(pool.marker, { session: initial.holder }, {
    now: () => nowMs, fs: { ...fs, mkdirSync: () => { throw new Error('fixture lock creation refused'); } },
  });
  expect(r.ok).toBe(false); expect(r.reason).toContain('fixture lock creation refused'); expect(bytes()).toBe(before);
});
it('releases the mutation lock when adopt refuses another occupant', () => {
  const before = bytes();
  const adoption = run('adopt', ['--lane=1']);
  refused(adoption, before, /already declared as occupied/);
  const r = renew();
  expect(r.status, r.stderr).toBe(0);
  expect(marker().workerSession).toBe(initial.workerSession);
});

// A separate FIFO reader announces arrival without polling or leaving a blocked Vitest IO thread.
async function paused(command, args, seam, at, action) {
  const barrier = join(scratch, `barrier-${command}-${at}-${Math.random()}`);
  execFileSync('mkfifo', [`${barrier}.ready`], { cwd: scratch, env, timeout: 5000, maxBuffer: 4096 });
  const observer = spawn(process.execPath, ['-e',
    'require("node:fs").readFileSync(process.argv[1]); process.stdout.write("ready");', `${barrier}.ready`], {
    cwd: scratch, env, stdio: ['ignore', 'pipe', 'pipe'], timeout: 10_000,
  });
  let timer, child;
  const ready = new Promise((done, reject) => {
    observer.stdout.once('data', data => data.toString() === 'ready' ? done() : reject(new Error('invalid barrier signal')));
    observer.once('error', reject);
    observer.once('close', (code, signal) => {
      if (code !== 0) reject(new Error(`barrier observer failed: code=${code}, signal=${signal}`));
    });
    timer = setTimeout(() => reject(new Error('fixture barrier not reached')), 8000);
  });
  try {
    child = spawn(process.execPath, argv(command, args), {
      cwd: pool.reference, env: { ...env, [seam]: barrier, LANE_POOL_RENEW_TEST_BARRIER_AT: at },
      timeout: 12_000, stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '', stderr = '';
    for (const [stream, collect] of [[child.stdout, s => { stdout += s; }], [child.stderr, s => { stderr += s; }]]) {
      stream.on('data', data => {
        collect(data.toString());
        if (stdout.length + stderr.length > 1024 * 1024) child.kill('SIGKILL');
      });
    }
    const done = new Promise((finish, reject) => {
      child.once('error', reject); child.once('close', (status, signal) => finish({ status, signal }));
    });
    await Promise.race([ready, done.then(() => { throw new Error(`child exited before barrier: ${stderr}`); })]);
    clearTimeout(timer); await action(); fs.writeFileSync(`${barrier}.go`, '');
    return { ...await done, stdout, stderr };
  } finally {
    clearTimeout(timer);
    if (observer.exitCode === null) observer.kill('SIGKILL');
    if (child?.exitCode === null) child.kill('SIGKILL');
  }
}
it.each(['judged', 'written'])('refuses replacement after %s without overwriting the new marker', async at => {
  const replacement = JSON.stringify({ ...initial, holder: 'new-holder' });
  const r = await paused('renew', ['--lane=1', '--session=holder-one'], 'LANE_POOL_RENEW_TEST_BARRIER', at, () => {
    fs.renameSync(pool.marker, `${pool.marker}.moved-${at}`); fs.writeFileSync(pool.marker, replacement);
  });
  expect(r.signal).toBeNull(); refused(r, replacement, /renew not confirmed/);
}, 20_000);
it.each(['judged', 'written'])('refuses removal after %s without recreating the marker', async at => {
  const r = await paused('renew', ['--lane=1', '--session=holder-one'], 'LANE_POOL_RENEW_TEST_BARRIER', at, () => fs.unlinkSync(pool.marker));
  expect(r.signal).toBeNull(); refused(r, null, /renew not confirmed/);
}, 20_000);
it('refuses renew when an adopt changes the lease after the initial read and preserves workerSession', async () => {
  const unadopted = { ...initial }; delete unadopted.workerSession; seed(unadopted);
  let adopted;
  const r = await paused('renew', ['--lane=1', '--session=holder-one'], 'LANE_POOL_RENEW_TEST_BARRIER', 'judged', () => {
    const adoption = run('adopt', ['--lane=1'], { environment: { CLAUDE_CODE_SESSION_ID: 'new-worker' } });
    expect(adoption.status, adoption.stderr).toBe(0);
    expect(marker().workerSession).toBe('new-worker'); adopted = bytes();
  });
  expect(r.signal).toBeNull(); refused(r, adopted, /lease changed during renew; retry/);
  expect(marker().workerSession).toBe('new-worker');
}, 20_000);
it('a stale reclaim paused before takeover refuses a concurrent successful renewal', async () => {
  seed({ ...initial, acquiredAt: '2020-01-01T00:00:00Z' }); let renewed;
  const r = await paused('acquire', ['--lane=1', '--session=taker', '--no-reset', '--no-reap'],
    'LANE_POOL_ACQUIRE_RECLAIM_TEST_BARRIER', 'judged', () => {
      const result = renew(); expect(result.status, result.stderr).toBe(0); renewed = bytes();
    });
  expect(r.signal).toBeNull(); refused(r, renewed);
}, 20_000);
it('renew from a dirty lane leaves HEAD, index and working tree unchanged and runs no lane git', () => {
  const tracked = join(pool.dir, 'backlog/9999-item.md');
  const original = fs.readFileSync(tracked);
  try {
    fs.writeFileSync(tracked, 'staged work\n'); git(['add', 'backlog/9999-item.md']);
    fs.writeFileSync(tracked, 'working work\n'); fs.writeFileSync(join(pool.dir, 'dirty.txt'), 'untracked work\n');
    const snapshot = () => [fs.readFileSync(join(pool.dir, '.git/HEAD'), 'utf8'),
      fs.readFileSync(join(pool.dir, '.git/index')).toString('hex'), fs.readFileSync(tracked, 'utf8'),
      fs.readFileSync(join(pool.dir, 'dirty.txt'), 'utf8')];
    const before = snapshot(); fs.writeFileSync(gitLog, '');
    const r = renew([], { cwd: pool.dir }); expect(r.status, r.stderr).toBe(0);
    expect(snapshot()).toEqual(before);
    const calls = fs.readFileSync(gitLog, 'utf8').trim().split('\n');
    expect(calls).toHaveLength(2);
    expect(calls.every(c => c.includes('rev-parse --show-toplevel'))).toBe(true);
  } finally {
    fs.writeFileSync(tracked, original); git(['add', 'backlog/9999-item.md']); fs.unlinkSync(join(pool.dir, 'dirty.txt'));
  }
});
