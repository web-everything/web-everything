import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync,
  rmSync, utimesSync, writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import {
  cascadePolicy, formatCascadeSourcesLine, resetCascadeLogForTest,
} from '../policy-cascade.mjs';
// Deliberately unresolved: this contract must fail red until the module is implemented.
import { mirrorSyncForTick, resolveMirrorSyncPolicy, syncMirror } from '../mirror-sync.mjs';

vi.mock('../policy-cascade.mjs', async (importOriginal) => ({
  ...await importOriginal(), cascadePolicy: vi.fn((...args) => realCascade(...args)),
}));
// Keep the shared cascade real, while observing that the new reader delegates to it.
const { cascadePolicy: realCascade } = await vi.importActual('../policy-cascade.mjs');

// Any accidental subprocess bypass fails without invoking Git (or any host command).
const subprocess = vi.hoisted(() => Object.fromEntries(
  ['exec', 'execSync', 'execFile', 'execFileSync', 'spawn', 'spawnSync', 'fork'].map(name => [
    name, vi.fn(() => { throw new Error('Use the injected run(args, options)'); }),
  ]),
));
vi.mock('node:child_process', () => ({ ...subprocess, default: subprocess }));

const INTERVAL = 300_000;
const TIMEOUT = 120_000;
const LOCK_STALE = 60_000;
const START = 1_800_000_000_000;
const A = 'a'.repeat(40);
const B = 'b'.repeat(40);
let roots;
let fixtures;

beforeEach(() => {
  roots = [];
  fixtures = [];
  vi.clearAllMocks();
  resetCascadeLogForTest();
});

const packArgs = f => [`--git-dir=${f.mirrorPath}`, 'maintenance', 'run', '--task=loose-objects', '--quiet'];

function assertNoGc(f) {
  for (const [args, options] of f.run.mock.calls) {
    expect(Array.isArray(args)).toBe(true);
    expect(args).toContain(`--git-dir=${f.mirrorPath}`);
    expect(args).not.toEqual(expect.arrayContaining(['git']));
    for (const command of ['gc', 'repack', 'prune']) {
      expect(args).not.toContain(command);
    }
    // Only the one loose-objects pack call is allowed: it never drops an object.
    if (args.includes('maintenance')) expect(args).toEqual(packArgs(f));
    if (args.includes('--prune')) expect(args).toContain('fetch');
    if (args.includes('fetch')) {
      expect(args).toEqual(expect.arrayContaining(['fetch', '--prune', '--no-auto-gc']));
      expect(args).toEqual(expect.arrayContaining(['-c', 'gc.auto=0', 'maintenance.auto=false']));
      expect(args[args.indexOf('gc.auto=0') - 1]).toBe('-c');
      expect(args[args.indexOf('maintenance.auto=false') - 1]).toBe('-c');
      expect(options).toMatchObject({ timeoutMs: f.expectedFetchTimeoutMs ?? f.fetchTimeoutMs });
    }
  }
}

afterEach(() => {
  try {
    for (const f of fixtures) assertNoGc(f); // NO GC EVER, including negative paths.
    for (const fn of Object.values(subprocess)) expect(fn).not.toHaveBeenCalled();
  } finally {
    for (const root of roots) rmSync(root, { recursive: true, force: true });
  }
});

function fixture() {
  // The task runner supplies TMPDIR; never fall back to a host checkout or shared scratch.
  const root = mkdtempSync(join(process.env.TMPDIR, 'mirror-sync-'));
  roots.push(root);
  const f = {
    mirrorPath: join(root, 'custom-setting.git'),
    stateDir: join(root, 'state'),
    now: START,
    fetchTimeoutMs: TIMEOUT,
    mirrorMain: A,
    originMain: B,
    bare: { status: 0, stdout: 'true\n', stderr: '' },
    fetchResult: { status: 0, stdout: '', stderr: '' },
    packResult: { status: 0, stdout: '', stderr: '' },
    emit: vi.fn(),
  };
  mkdirSync(join(f.mirrorPath, 'objects'), { recursive: true });
  mkdirSync(f.stateDir);
  f.exists = vi.fn(path => {
    expect(path).toBe(f.mirrorPath);
    return existsSync(path);
  });
  f.run = vi.fn(async args => {
    if (args.includes('rev-parse')) {
      expect(args.slice(-2)).toEqual(['rev-parse', '--is-bare-repository']);
      return f.bare;
    }
    if (args.includes('fetch')) {
      const result = f.onFetch ? await f.onFetch() : f.fetchResult;
      if (result.status === 0) f.mirrorMain = f.originMain;
      return result;
    }
    if (args.includes('maintenance')) return f.onPack ? f.onPack() : f.packResult;
    throw new Error(`Unexpected injected Git command: ${JSON.stringify(args)}`);
  });
  f.sync = async (overrides = {}, { logLines = 1 } = {}) => {
    const log = vi.fn();
    f.log = log;
    const result = await syncMirror({
      mirrorPath: f.mirrorPath, stateDir: f.stateDir, now: f.now,
      intervalMs: INTERVAL, fetchTimeoutMs: f.fetchTimeoutMs,
      run: f.run, exists: f.exists, log, emit: f.emit, lockStale: LOCK_STALE,
      ...overrides,
    });
    expect(log).toHaveBeenCalledTimes(logLines);
    for (const call of log.mock.calls) {
      expect(call).toHaveLength(1);
      expect(call[0]).not.toMatch(/[\r\n]/);
    }
    expect(log.mock.calls.at(-1)[0]).toEqual(expect.stringContaining(result.status));
    return result;
  };
  fixtures.push(f);
  return f;
}

const fetchCalls = f => f.run.mock.calls.filter(([args]) => args.includes('fetch'));

// Observe the persisted contract without imposing a particular state filename.
function state(f) {
  const candidates = readdirSync(f.stateDir).map(name => {
    const path = join(f.stateDir, name);
    try { return { path, value: JSON.parse(readFileSync(path, 'utf8')) }; }
    catch { return null; }
  }).filter(entry => entry?.value && Object.hasOwn(entry.value, 'lastSyncAt'));
  expect(candidates).toHaveLength(1);
  return candidates[0];
}

function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

describe('syncMirror', () => {
  it('stale-then-synced: custom mirror main A catches origin B and records lastSyncAt', async () => {
    const f = fixture();
    expect(f.mirrorMain).toBe(A);
    expect(f.originMain).toBe(B);
    expect(await f.sync()).toMatchObject({ status: 'synced' });
    expect(f.mirrorMain).toBe(B);
    expect(fetchCalls(f)).toHaveLength(1);
    expect(state(f).value.lastSyncAt).toBe(START);
    expect(f.exists).toHaveBeenCalledWith(f.mirrorPath);
    expect(f.emit).not.toHaveBeenCalled();
    expect(readdirSync(f.stateDir)).toHaveLength(1); // State remains; lock is released.
  });

  it('lock contention: second concurrent call is locked and only one fetch runs', async () => {
    const f = fixture();
    const entered = deferred();
    const release = deferred();
    f.onFetch = () => { entered.resolve(); return release.promise; };
    const first = f.sync();
    try {
      await entered.promise;
      expect(await f.sync()).toMatchObject({ status: 'locked' });
      expect(fetchCalls(f)).toHaveLength(1);
    } finally {
      release.resolve(f.fetchResult);
      await expect(first).resolves.toMatchObject({ status: 'synced' });
    }
    expect(fetchCalls(f)).toHaveLength(1);
    expect(readdirSync(f.stateDir)).toEqual([state(f).path.split(/[/\\]/).at(-1)]);
  });

  it('lock contention: stale lock is taken over after lockStale', async () => {
    const f = fixture();
    const entered = deferred();
    const release = deferred();
    f.onFetch = () => { entered.resolve(); return release.promise; };
    const first = f.sync();
    let lockPath;
    let lockBytes;
    try {
      await entered.promise;
      const names = readdirSync(f.stateDir);
      expect(names).toHaveLength(1); // Before first successful state write, only the lock exists.
      lockPath = join(f.stateDir, names[0]);
      lockBytes = readFileSync(lockPath);
    } finally {
      release.resolve(f.fetchResult);
      await first;
    }
    // Recreate an abandoned lock using its actual representation, with an expired lease.
    rmSync(state(f).path);
    writeFileSync(lockPath, lockBytes);
    utimesSync(lockPath, START / 1000, START / 1000);
    f.onFetch = undefined;
    f.now += LOCK_STALE + 1;
    expect(await f.sync()).toMatchObject({ status: 'synced' });
    expect(fetchCalls(f)).toHaveLength(2);
    expect(existsSync(lockPath)).toBe(false);
  });

  it('lock contention: lock released after failed fetch permits an immediate retry', async () => {
    const f = fixture();
    f.fetchResult = { status: 1, stdout: '', stderr: 'network refused' };
    expect(await f.sync()).toMatchObject({ status: 'failed' });
    expect(readdirSync(f.stateDir)).toHaveLength(0);
    f.fetchResult = { status: 0, stdout: '', stderr: '' };
    expect(await f.sync()).toMatchObject({ status: 'synced' });
    expect(fetchCalls(f)).toHaveLength(2);
  });

  it('rate-limited skip: within interval makes no run call; at the interval syncs', async () => {
    const f = fixture();
    await f.sync();
    const callsBeforeSkip = f.run.mock.calls.length;
    f.now += INTERVAL - 1;
    expect(await f.sync()).toMatchObject({ status: 'rate-limited' });
    expect(f.run).toHaveBeenCalledTimes(callsBeforeSkip);
    expect(state(f).value.lastSyncAt).toBe(START);
    f.now += 1;
    expect(await f.sync()).toMatchObject({ status: 'synced' });
    expect(fetchCalls(f)).toHaveLength(2);
    expect(state(f).value.lastSyncAt).toBe(f.now);
  });

  it('rate-limited skip: failed fetch does not advance lastSyncAt', async () => {
    const f = fixture();
    await f.sync();
    f.now += INTERVAL;
    f.fetchResult = { status: 1, stdout: '', stderr: 'offline' };
    expect(await f.sync()).toMatchObject({ status: 'failed' });
    expect(state(f).value.lastSyncAt).toBe(START);
    f.fetchResult = { status: 0, stdout: '', stderr: '' };
    expect(await f.sync()).toMatchObject({ status: 'synced' });
    expect(fetchCalls(f)).toHaveLength(3);
  });

  it('corrupt state file is no state: fetch proceeds within the previous interval', async () => {
    const f = fixture();
    await f.sync();
    writeFileSync(state(f).path, '{torn');
    f.now += 1;
    expect(await f.sync()).toMatchObject({ status: 'synced' });
    expect(fetchCalls(f)).toHaveLength(2);
    expect(state(f).value.lastSyncAt).toBe(f.now);
  });

  it('missing mirror: fails closed, emits skipped-missing and never runs Git', async () => {
    const f = fixture();
    f.exists.mockReturnValue(false);
    expect(await f.sync()).toMatchObject({ status: 'skipped-missing' });
    expect(f.run).not.toHaveBeenCalled();
    expect(f.emit).toHaveBeenCalledTimes(1);
    expect(f.emit).toHaveBeenCalledWith({ type: 'mirror-sync-skipped', reason: 'missing' });
  });

  it.each([
    ['not bare', { status: 0, stdout: 'false\n', stderr: '' }],
    ['incomplete evidence', { status: 0, stdout: '', stderr: '' }],
    ['misleading substring', { status: 0, stdout: 'not true\n', stderr: '' }],
    ['failed rev-parse', { status: 128, stdout: 'true\n', stderr: 'unreadable' }],
  ])('invalid mirror (%s): fails closed with skipped-invalid and emits', async (_label, bare) => {
    const f = fixture();
    f.bare = bare;
    expect(await f.sync()).toMatchObject({ status: 'skipped-invalid' });
    expect(f.run).toHaveBeenCalledTimes(1);
    expect(fetchCalls(f)).toHaveLength(0);
    expect(f.emit).toHaveBeenCalledTimes(1);
    expect(f.emit).toHaveBeenCalledWith({ type: 'mirror-sync-skipped', reason: 'invalid' });
  });

  it.each(['returned timeout', 'thrown timeout'])('fetch timeout: %s is failed with one log line and no retained lock', async mode => {
    const f = fixture();
    f.fetchTimeoutMs = 4321;
    f.onFetch = () => {
      if (mode === 'thrown timeout') throw Object.assign(new Error('timed out'), { code: 'ETIMEDOUT' });
      return { status: null, stdout: '', stderr: 'timed out' };
    };
    expect(await f.sync()).toMatchObject({ status: 'failed' });
    expect(fetchCalls(f)).toHaveLength(1);
    expect(fetchCalls(f)[0][1]).toMatchObject({ timeoutMs: 4321 });
    expect(readdirSync(f.stateDir)).toHaveLength(0);
  });
});

const PACK_INTERVAL = 21_600_000;
const packCalls = f => f.run.mock.calls.filter(([args]) => args.includes('maintenance'));
const seed = (f, value) => writeFileSync(join(f.stateDir, 'mirror-sync.json'), JSON.stringify(value));

describe('syncMirror loose-object packing', () => {
  it('90s fetch plus a 100s pack shares the remaining tick budget and releases the lease', async () => {
    const f = fixture();
    let elapsed = 0;
    const run = f.run.getMockImplementation();
    f.run.mockImplementation(async (args, options) => {
      const duration = args.includes('fetch') ? 90_000 : args.includes('maintenance') ? 100_000 : 0;
      elapsed += Math.min(duration, options.timeoutMs);
      if (duration > options.timeoutMs) return { status: null, error: new Error('ETIMEDOUT') };
      return run(args, options);
    });
    expect(await f.sync({ remainingMs: () => 120_000 - elapsed }, { logLines: 2 }))
      .toEqual({ status: 'synced' });
    expect(packCalls(f)).toHaveLength(1);
    expect(packCalls(f)[0][1]).toEqual({ timeoutMs: 30_000 });
    expect(elapsed).toBe(120_000);
    expect(state(f).value).toEqual({ lastSyncAt: START });
    expect(readdirSync(f.stateDir)).toEqual(['mirror-sync.json']);
    expect(f.emit).toHaveBeenCalledWith({ type: 'mirror-pack-failed', reason: 'pack failed' });
    f.run.mockImplementation(run);
    f.now += INTERVAL;
    await f.sync({ remainingMs: () => 120_000 });
    expect(state(f).value).toEqual({ lastSyncAt: f.now, lastPackAt: f.now });
  });

  it('a slow probe reduces the fetch timeout and leaves no lease or sync state on exhaustion', async () => {
    const f = fixture();
    let elapsed = 0;
    f.expectedFetchTimeoutMs = 75_000;
    f.run.mockImplementation(async (args, options) => {
      if (args.includes('rev-parse')) {
        elapsed += 45_000;
        return f.bare;
      }
      elapsed += Math.min(90_000, options.timeoutMs);
      return { status: null, error: new Error('ETIMEDOUT') };
    });
    expect(await f.sync({ remainingMs: () => 120_000 - elapsed })).toMatchObject({ status: 'failed' });
    expect(fetchCalls(f)[0][1]).toEqual({ timeoutMs: 75_000 });
    expect(packCalls(f)).toHaveLength(0);
    expect(elapsed).toBe(120_000);
    expect(readdirSync(f.stateDir)).toEqual([]);
  });

  it('both pack passes can succeed with decreasing timeouts inside one budget', async () => {
    const f = fixture();
    let remaining = 40_000;
    f.fetchTimeoutMs = 40_000;
    f.onPack = () => { remaining -= 10_000; return f.packResult; };
    expect(await f.sync({ remainingMs: () => remaining })).toEqual({ status: 'synced' });
    expect(packCalls(f).map(([, options]) => options.timeoutMs)).toEqual([40_000, 30_000]);
    expect(state(f).value).toEqual({ lastSyncAt: START, lastPackAt: START });
  });

  it('recomputes the budget before the second pack and never turns an exhausted budget into an unlimited timeout', async () => {
    const f = fixture();
    let remaining = 40_000;
    f.onPack = () => { remaining = 0; return f.packResult; };
    // Fetch is immediate; its timeout must share the same bound as maintenance.
    f.fetchTimeoutMs = 40_000;
    expect(await f.sync({ remainingMs: () => remaining }, { logLines: 2 })).toEqual({ status: 'synced' });
    expect(packCalls(f)).toHaveLength(1);
    expect(state(f).value).toEqual({ lastSyncAt: START });
    expect(readdirSync(f.stateDir)).toEqual(['mirror-sync.json']);
  });

  it.each([0, 0.5, -1, NaN])('no Git call starts with an exhausted or invalid remaining budget (%s)', async remaining => {
    const f = fixture();
    expect(await f.sync({ remainingMs: () => remaining })).toMatchObject({ status: 'failed' });
    expect(f.run).not.toHaveBeenCalled();
    expect(readdirSync(f.stateDir)).toEqual([]);
  });

  it('due: exactly two pack calls after the fetch, exact args and timeout, then records lastPackAt', async () => {
    const f = fixture();
    f.onPack = () => {
      // Crash window: nothing is persisted until both runs have succeeded.
      expect(readdirSync(f.stateDir)).not.toContain('mirror-sync.json');
      return f.packResult;
    };
    expect(await f.sync()).toMatchObject({ status: 'synced' });
    expect(f.run.mock.calls.map(([args]) => (args.includes('fetch') ? 'fetch' : args.includes('maintenance') ? 'pack' : 'probe')))
      .toEqual(['probe', 'fetch', 'pack', 'pack']);
    for (const [args, options] of packCalls(f)) {
      expect(args).toEqual(packArgs(f));
      expect(options).toEqual({ timeoutMs: TIMEOUT });
    }
    expect(state(f).value).toEqual({ lastSyncAt: START, lastPackAt: START });
  });

  it('not due: no pack call and lastPackAt is carried forward; due again at the interval', async () => {
    const f = fixture();
    await f.sync();
    f.now = START + PACK_INTERVAL - 1;
    expect(await f.sync()).toMatchObject({ status: 'synced' });
    expect(packCalls(f)).toHaveLength(2);
    expect(state(f).value).toEqual({ lastSyncAt: f.now, lastPackAt: START });
    f.now = START + PACK_INTERVAL - 1 + INTERVAL;
    await f.sync();
    expect(packCalls(f)).toHaveLength(4);
    expect(state(f).value.lastPackAt).toBe(f.now);
  });

  it('honours a configured packIntervalMs', async () => {
    const f = fixture();
    seed(f, { lastSyncAt: START - INTERVAL, lastPackAt: START - 1000 });
    await f.sync({ packIntervalMs: 1000 });
    expect(packCalls(f)).toHaveLength(2);
  });

  it.each([
    ['absent', undefined], ['not a number', String(START)], ['null', null], ['in the future', START + 1],
  ])('lastPackAt %s is never treated as packed: due', async (_label, lastPackAt) => {
    const f = fixture();
    seed(f, { lastSyncAt: START - INTERVAL, lastPackAt });
    await f.sync();
    expect(packCalls(f)).toHaveLength(2);
    expect(state(f).value.lastPackAt).toBe(START);
  });

  it.each([
    ['fetch failed', f => { f.fetchResult = { status: 1, stdout: '', stderr: 'offline' }; }, 'failed'],
    ['missing mirror', f => { f.exists.mockReturnValue(false); }, 'skipped-missing'],
    ['invalid mirror', f => { f.bare = { status: 0, stdout: 'false\n', stderr: '' }; }, 'skipped-invalid'],
    ['rate-limited', f => seed(f, { lastSyncAt: START }), 'rate-limited'],
    ['locked', f => {
      writeFileSync(join(f.stateDir, 'mirror-sync.lock'), 'other');
      utimesSync(join(f.stateDir, 'mirror-sync.lock'), START / 1000, START / 1000);
    }, 'locked'],
  ])('%s: never packs', async (_label, arrange, status) => {
    const f = fixture();
    arrange(f);
    expect(await f.sync()).toMatchObject({ status });
    expect(packCalls(f)).toHaveLength(0);
  });

  const SECRET = 'https://token@example.invalid secret-git-output';
  const bad = { status: 1, stdout: SECRET, stderr: SECRET };
  const timedOut = () => { throw Object.assign(new Error(SECRET), { code: 'ETIMEDOUT' }); };

  it.each([
    ['first run fails', [() => bad], 1],
    ['first run times out (returned)', [() => ({ status: null, error: new Error(SECRET), stderr: SECRET })], 1],
    ['first run throws', [timedOut], 1],
    ['second run fails', [() => ({ status: 0 }), () => bad], 2],
    ['second run throws', [() => ({ status: 0 }), timedOut], 2],
    ['run returns nothing', [() => undefined], 1],
  ])('pack %s: sync stays synced, lastPackAt unchanged, lease released', async (_label, steps, calls) => {
    const f = fixture();
    seed(f, { lastSyncAt: START - PACK_INTERVAL, lastPackAt: START - PACK_INTERVAL });
    let step = 0;
    f.onPack = () => steps[step++]();
    expect(await f.sync({}, { logLines: 2 })).toEqual({ status: 'synced' });
    expect(packCalls(f)).toHaveLength(calls);
    expect(state(f).value).toEqual({ lastSyncAt: START, lastPackAt: START - PACK_INTERVAL });
    expect(readdirSync(f.stateDir)).toEqual(['mirror-sync.json']);
    expect(f.emit).toHaveBeenCalledTimes(1);
    expect(f.emit).toHaveBeenCalledWith({ type: 'mirror-pack-failed', reason: 'pack failed' });
    expect(f.log.mock.calls[0][0]).toBe('mirror-sync: pack failed; retry after next fetch');
    expect(JSON.stringify(f.log.mock.calls)).not.toContain('secret-git-output');
  });

  // A locked repository makes git skip with exit 0, even if the lock appears between the two runs.
  it('exit 0 that left the loose objects in place is a failed pack', async () => {
    const f = fixture();
    const loose = join(f.mirrorPath, 'objects', 'aa');
    mkdirSync(loose);
    writeFileSync(join(loose, 'b'.repeat(38)), '');
    expect(await f.sync({}, { logLines: 2 })).toEqual({ status: 'synced' });
    expect(packCalls(f)).toHaveLength(2);
    expect(state(f).value).toEqual({ lastSyncAt: START });
    expect(f.emit).toHaveBeenCalledWith({ type: 'mirror-pack-failed', reason: 'pack failed' });
  });

  it('a backlog above one git batch counts as packed once a full batch is gone', async () => {
    const f = fixture();
    const loose = join(f.mirrorPath, 'objects', 'aa');
    mkdirSync(loose);
    const names = Array.from({ length: 50_001 }, (_, i) => i.toString(16).padStart(38, '0'));
    for (const name of names) writeFileSync(join(loose, name), '');
    f.onPack = () => {
      for (const name of names.splice(0, 50_000)) rmSync(join(loose, name));
      return f.packResult;
    };
    await f.sync();
    expect(state(f).value.lastPackAt).toBe(START);
  }, 120_000);

  it('unreadable object store is a failed pack', async () => {
    const f = fixture();
    rmSync(join(f.mirrorPath, 'objects'), { recursive: true });
    expect(await f.sync({}, { logLines: 2 })).toEqual({ status: 'synced' });
    expect(state(f).value).toEqual({ lastSyncAt: START });
  });

  it('pack failure with no earlier pack leaves no lastPackAt and retries after the next fetch', async () => {
    const f = fixture();
    f.packResult = bad;
    await f.sync({}, { logLines: 2 });
    expect(state(f).value).toEqual({ lastSyncAt: START });
    f.packResult = { status: 0 };
    f.now += INTERVAL;
    await f.sync();
    expect(state(f).value.lastPackAt).toBe(f.now);
  });

  it('a throwing emit on pack failure still leaves the fetch recorded as synced', async () => {
    const f = fixture();
    f.packResult = bad;
    f.emit.mockImplementation(() => { throw new Error('event store down'); });
    expect(await f.sync({}, { logLines: 2 })).toEqual({ status: 'synced' });
    expect(state(f).value).toEqual({ lastSyncAt: START });
  });

  it.each([0, -1, 1.5, NaN])('invalid packIntervalMs %s fails closed without Git', async packIntervalMs => {
    const f = fixture();
    expect(await f.sync({ packIntervalMs })).toEqual({ status: 'failed', reason: 'invalid settings' });
    expect(f.run).not.toHaveBeenCalled();
  });

  it('default lease outlives four full-length Git calls', async () => {
    const f = fixture();
    const lock = join(f.stateDir, 'mirror-sync.lock');
    writeFileSync(lock, 'other');
    utimesSync(lock, START / 1000, START / 1000);
    f.now = START + 4 * TIMEOUT + 60_000;
    expect(await f.sync({ lockStale: undefined })).toMatchObject({ status: 'locked' });
    f.now += 1;
    expect(await f.sync({ lockStale: undefined })).toMatchObject({ status: 'synced' });
  });

  it('real Git: loose objects are packed and every object survives, the unreachable one included', async () => {
    const { spawnSync } = await vi.importActual('node:child_process');
    const root = mkdtempSync(join(process.env.TMPDIR, 'mirror-pack-real-'));
    roots.push(root);
    const env = {
      PATH: process.env.PATH, HOME: root, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.invalid',
      GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.invalid',
    };
    const run = (args, { timeoutMs = TIMEOUT, input = '' } = {}) => spawnSync('git', args, {
      encoding: 'utf8', timeout: timeoutMs, env, input,
    });
    const git = (args, input) => {
      const out = run(args, { input });
      expect(out.status, `${args.join(' ')}: ${out.stderr}`).toBe(0);
      return out.stdout.trim();
    };
    const mirror = join(root, 'mirror.git');
    const origin = join(root, 'origin.git');
    git(['init', '--bare', '--quiet', origin]);
    git(['init', '--bare', '--quiet', mirror]);
    const at = `--git-dir=${mirror}`;
    git([at, 'remote', 'add', 'origin', origin]);
    const blob = git([at, 'hash-object', '-w', '--stdin'], 'kept\n');
    const tree = git([at, 'mktree'], `100644 blob ${blob}\tfile\n`);
    const commit = git([at, 'commit-tree', tree, '-m', 'c']);
    git([at, 'update-ref', 'refs/heads/main', commit]);
    const unreachable = git([at, 'hash-object', '-w', '--stdin'], 'no ref points here\n');
    const counts = () => Object.fromEntries(git([at, 'count-objects', '-v']).split('\n').map(line => line.split(': ')));
    expect(counts().count).toBe('4');

    const sync = now => syncMirror({
      mirrorPath: mirror, stateDir: join(root, 'state'), now, run, log: vi.fn(), emit: vi.fn(),
    });
    const persisted = () => JSON.parse(readFileSync(join(root, 'state', 'mirror-sync.json'), 'utf8'));
    // Real git skips a locked repository with exit 0: that must not count as a pack.
    writeFileSync(join(mirror, 'objects', 'maintenance.lock'), '');
    expect(await sync(START)).toEqual({ status: 'synced' });
    expect(persisted()).toEqual({ lastSyncAt: START });
    expect(counts().count).toBe('4');
    rmSync(join(mirror, 'objects', 'maintenance.lock'));
    expect(await sync(START + INTERVAL)).toEqual({ status: 'synced' });

    expect(counts()).toMatchObject({ count: '0', 'prune-packable': '0', 'in-pack': '4' });
    for (const object of [blob, tree, commit, unreachable]) git([at, 'cat-file', '-e', object]);
    expect(persisted().lastPackAt).toBe(START + INTERVAL);
  });
});

describe('resolveMirrorSyncPolicy', () => {
  function resolve(options = {}) {
    const log = vi.fn();
    const result = resolveMirrorSyncPolicy({
      config: {}, platform: null, ...options,
      env: { WE_POLICY_CASCADE_LOG: '1', ...options.env }, log,
    });
    expect(cascadePolicy).toHaveBeenCalledTimes(1);
    expect(cascadePolicy.mock.calls[0][0]).toBe('mirrorSync');
    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith(formatCascadeSourcesLine('mirrorSync', result));
    return result;
  }

  it('default 5min: every leaf has source standard', () => {
    expect(resolve()).toMatchObject({
      value: { intervalMs: INTERVAL, fetchTimeoutMs: TIMEOUT, mirrorPath: join(homedir(), 'workspace', '.mirrors', 'web-everything.git') },
      sources: { intervalMs: 'standard', fetchTimeoutMs: 'standard', mirrorPath: 'standard' },
    });
  });

  it('env override: custom path and timing have source env', () => {
    const mirrorPath = join('settings', 'custom.git');
    expect(resolve({ env: {
      WE_MIRROR_SYNC_INTERVAL_MS: '6000', WE_MIRROR_SYNC_TIMEOUT_MS: '7000', WE_MIRROR_PATH: mirrorPath,
    } })).toMatchObject({
      value: { intervalMs: 6000, fetchTimeoutMs: 7000, mirrorPath },
      sources: { intervalMs: 'env', fetchTimeoutMs: 'env', mirrorPath: 'env' },
    });
  });

  it.each(['nope', '-1', '0', 'Infinity', 'NaN', '6000junk', '9007199254740992'])(
    'invalid env (%s) falls back to standard', value => {
      expect(resolve({ env: {
        WE_MIRROR_SYNC_INTERVAL_MS: value, WE_MIRROR_SYNC_TIMEOUT_MS: value, WE_MIRROR_PATH: '   ',
      } })).toMatchObject({
        value: { intervalMs: INTERVAL, fetchTimeoutMs: TIMEOUT, mirrorPath: join(homedir(), 'workspace', '.mirrors', 'web-everything.git') },
        sources: { intervalMs: 'standard', fetchTimeoutMs: 'standard', mirrorPath: 'standard' },
      });
    },
  );

  it('packIntervalMs: 6h standard default, env override, invalid env falls back', () => {
    expect(resolve()).toMatchObject({ value: { packIntervalMs: PACK_INTERVAL }, sources: { packIntervalMs: 'standard' } });
    cascadePolicy.mockClear();
    resetCascadeLogForTest();
    expect(resolve({ env: { WE_MIRROR_PACK_INTERVAL_MS: '9000' } }))
      .toMatchObject({ value: { packIntervalMs: 9000 }, sources: { packIntervalMs: 'env' } });
    cascadePolicy.mockClear();
    resetCascadeLogForTest();
    expect(resolve({ env: { WE_MIRROR_PACK_INTERVAL_MS: '0' } }))
      .toMatchObject({ value: { packIntervalMs: PACK_INTERVAL }, sources: { packIntervalMs: 'standard' } });
  });

  it('platform and tool layers resolve each leaf independently', () => {
    expect(resolve({
      platform: { intervalMs: 6000, fetchTimeoutMs: 7000 },
      config: { mirrorSync: { fetchTimeoutMs: 8000, mirrorPath: join('tool', 'mirror.git') } },
    })).toMatchObject({
      value: { intervalMs: 6000, fetchTimeoutMs: 8000, mirrorPath: join('tool', 'mirror.git') },
      sources: { intervalMs: 'platform', fetchTimeoutMs: 'tool', mirrorPath: 'tool' },
    });
  });
});

describe('mirrorSyncForTick', () => {
  it.each([
    ['environment equal to tick budget', {}, {}, { WE_HEALTH_TICK_KILL_CEILING_MS: '60000' }, 30_000],
    ['environment below tick budget', {}, {}, { WE_HEALTH_TICK_KILL_CEILING_MS: '50000' }, 25_000],
    ['tool ceiling', { tickKillCeilingMs: 50_000 }, {}, {}, 25_000],
    ['platform ceiling', {}, { tickKillCeilingMs: 50_000 }, {}, 25_000],
    ['oversized tick budget', { tickBudgetMs: 2_147_483_647 }, {}, {}, 270_000],
    ['smallest accepted ceiling', {}, {}, { WE_HEALTH_TICK_KILL_CEILING_MS: '1' }, 1],
  ])('%s leaves bounded mirror work and persists successful sync', async (_label, rawConfig, platform, extraEnv, budget) => {
    const f = fixture();
    const prefs = join(f.stateDir, 'preferences.json');
    writeFileSync(prefs, JSON.stringify({ healthWatchTickWatchdog: platform }));
    writeFileSync(join(f.stateDir, 'config.json'), JSON.stringify(rawConfig));
    f.expectedFetchTimeoutMs = Math.min(TIMEOUT, budget);
    expect(await mirrorSyncForTick({
      now: START, config: { tickBudgetMs: 60_000, ...rawConfig },
      env: { WE_POLICY_CASCADE_LOG: '0', WE_PLATFORM_PREFERENCES_FILE: prefs, WE_MIRROR_PATH: f.mirrorPath, ...extraEnv },
      deps: { stateDir: f.stateDir, run: f.run, log: vi.fn(), emit: f.emit, uptime: () => 0 },
    })).toEqual({ status: 'synced' });
    expect(f.run.mock.calls.map(([, options]) => options.timeoutMs)).toEqual(Array(4).fill(f.expectedFetchTimeoutMs));
    expect(state(f).value).toEqual({ lastSyncAt: START, lastPackAt: START });
    expect(readdirSync(f.stateDir).sort()).toEqual(['config.json', 'mirror-sync.json', 'preferences.json']);
  });

  it.each([10, 25])('a short ceiling subtracts %ss worker uptime without granting a fresh budget', async uptime => {
    const f = fixture();
    f.expectedFetchTimeoutMs = 15_000;
    const result = await mirrorSyncForTick({
      now: START, env: {
        WE_POLICY_CASCADE_LOG: '0', WE_PLATFORM_PREFERENCES_FILE: join(f.stateDir, 'absent.json'),
        WE_MIRROR_PATH: f.mirrorPath, WE_HEALTH_TICK_KILL_CEILING_MS: '50000',
      },
      deps: { stateDir: f.stateDir, run: f.run, log: vi.fn(), emit: f.emit, uptime: () => uptime },
    });
    if (uptime === 10) {
      expect(result).toEqual({ status: 'synced' });
      expect(f.run.mock.calls.map(([, options]) => options.timeoutMs)).toEqual(Array(4).fill(15_000));
      expect(state(f).value).toEqual({ lastSyncAt: START, lastPackAt: START });
    } else {
      expect(result).toMatchObject({ status: 'failed' });
      expect(f.run).not.toHaveBeenCalled();
      expect(readdirSync(f.stateDir)).toEqual([]);
    }
  });

  it('a short ceiling shares its budget across fetch and packing while preserving cleanup time', async () => {
    const f = fixture();
    let uptime = 5;
    f.expectedFetchTimeoutMs = 20_000;
    const run = f.run.getMockImplementation();
    f.run.mockImplementation(async (args, options) => {
      if (args.includes('fetch')) uptime += 10;
      if (args.includes('maintenance')) {
        expect(options.timeoutMs).toBe(10_000);
        uptime += options.timeoutMs / 1000;
      }
      return run(args, options);
    });
    expect(await mirrorSyncForTick({
      now: START, env: {
        WE_POLICY_CASCADE_LOG: '0', WE_PLATFORM_PREFERENCES_FILE: join(f.stateDir, 'absent.json'),
        WE_MIRROR_PATH: f.mirrorPath, WE_HEALTH_TICK_KILL_CEILING_MS: '50000',
      },
      deps: { stateDir: f.stateDir, run: f.run, log: vi.fn(), emit: f.emit, uptime: () => uptime },
    })).toEqual({ status: 'synced' });
    expect(f.run.mock.calls.map(([, options]) => options.timeoutMs)).toEqual([20_000, 20_000, 10_000]);
    expect(uptime).toBe(25);
    expect(state(f).value).toEqual({ lastSyncAt: START });
    expect(readdirSync(f.stateDir)).toEqual(['mirror-sync.json']);
    expect(f.emit).toHaveBeenCalledWith({ type: 'mirror-pack-failed', reason: 'pack failed' });
  });

  it.each([
    ['platform budget', {}, {}, 40_000],
    ['explicit tool budget', { tickBudgetMs: 10_000 }, {}, 20_000],
    ['environment ceiling', {}, { WE_HEALTH_TICK_KILL_CEILING_MS: '50000' }, 30_000],
  ])('uses the parent watchdog settings for %s, even when the tick has merged defaults', async (_label, rawConfig, extraEnv, budget) => {
    const f = fixture();
    const prefs = join(f.stateDir, 'preferences.json');
    writeFileSync(prefs, JSON.stringify({ healthWatchTickWatchdog: { tickBudgetMs: 20_000 } }));
    writeFileSync(join(f.stateDir, 'config.json'), JSON.stringify(rawConfig));
    f.expectedFetchTimeoutMs = budget;
    expect(await mirrorSyncForTick({
      now: START, config: { tickBudgetMs: 60_000, ...rawConfig },
      env: { WE_POLICY_CASCADE_LOG: '0', WE_PLATFORM_PREFERENCES_FILE: prefs, WE_MIRROR_PATH: f.mirrorPath, ...extraEnv },
      deps: { stateDir: f.stateDir, run: f.run, log: vi.fn(), emit: f.emit, uptime: () => 0 },
    })).toEqual({ status: 'synced' });
    expect(f.run.mock.calls.map(([, options]) => options.timeoutMs)).toEqual([budget, budget, budget, budget]);
    expect(state(f).value).toEqual({ lastSyncAt: START, lastPackAt: START });
  });

  it('an already spent worker budget defers the mirror without Git or a stranded lease', async () => {
    const f = fixture();
    expect(await mirrorSyncForTick({
      now: START, env: {
        WE_POLICY_CASCADE_LOG: '0', WE_PLATFORM_PREFERENCES_FILE: join(f.stateDir, 'absent.json'),
        WE_MIRROR_PATH: f.mirrorPath,
      },
      deps: { stateDir: f.stateDir, run: f.run, log: vi.fn(), emit: f.emit, uptime: () => 121 },
    })).toMatchObject({ status: 'failed' });
    expect(f.run).not.toHaveBeenCalled();
    expect(readdirSync(f.stateDir)).toEqual([]);
  });

  it('unreadable watchdog settings cannot grant a fresh mirror budget', async () => {
    const f = fixture();
    writeFileSync(join(f.stateDir, 'config.json'), '{torn');
    await expect(mirrorSyncForTick({
      now: START, env: {
        WE_POLICY_CASCADE_LOG: '0', WE_PLATFORM_PREFERENCES_FILE: join(f.stateDir, 'absent.json'),
        WE_MIRROR_PATH: f.mirrorPath,
      },
      deps: { stateDir: f.stateDir, run: f.run, log: vi.fn(), emit: f.emit, uptime: () => 0 },
    })).rejects.toThrow();
    expect(f.run).not.toHaveBeenCalled();
    expect(readdirSync(f.stateDir)).toEqual(['config.json']);
  });

  it('wires the idle watchdog budget through real sync, including worker startup and earlier probes', async () => {
    const f = fixture();
    let uptime = 85;
    const run = f.run.getMockImplementation();
    f.run.mockImplementation(async (args, options) => {
      expect(options.timeoutMs).toBeLessThanOrEqual(35_000);
      if (args.includes('fetch')) uptime += 10;
      if (args.includes('maintenance')) {
        expect(options.timeoutMs).toBe(25_000);
        uptime += options.timeoutMs / 1000;
        return { status: null, error: new Error('ETIMEDOUT') };
      }
      return run(args, options);
    });
    // The watchdog is 180s on an idle host. Reserve 60s for the rest of the tick.
    // Startup/prior probes have already spent 85s, leaving 35s for the mirror.
    f.fetchTimeoutMs = 35_000;
    expect(await mirrorSyncForTick({
      now: START, config: {}, env: {
        WE_POLICY_CASCADE_LOG: '0',
        WE_PLATFORM_PREFERENCES_FILE: join(f.stateDir, 'absent-preferences.json'),
        WE_MIRROR_PATH: f.mirrorPath,
      },
      deps: { stateDir: f.stateDir, run: f.run, log: vi.fn(), emit: f.emit, uptime: () => uptime },
    })).toEqual({ status: 'synced' });
    expect(uptime).toBe(120);
    expect(packCalls(f)).toHaveLength(1);
    expect(state(f).value).toEqual({ lastSyncAt: START });
    expect(readdirSync(f.stateDir)).toEqual(['mirror-sync.json']);
  });

  it.each([
    ['dryRun', { dryRun: true, fixtureTick: false }],
    ['fixtureTick', { dryRun: false, fixtureTick: true }],
  ])('%s: returns null and calls nothing, including policy resolution', async (_label, mode) => {
    const touch = vi.fn(() => { throw new Error('Skipped tick must not read dependencies or settings'); });
    const untouched = new Proxy({}, { get: touch });
    expect(await mirrorSyncForTick({
      ...mode, flags: untouched, deps: untouched, config: untouched, env: untouched, now: START,
    })).toBeNull();
    expect(touch).not.toHaveBeenCalled();
    expect(cascadePolicy).not.toHaveBeenCalled();
  });

  it('runs otherwise: resolves settings and forwards the custom path, clock and injected IO', async () => {
    const f = fixture();
    const sync = vi.fn().mockResolvedValue({ status: 'synced' });
    const log = vi.fn();
    const result = await mirrorSyncForTick({
      flags: {}, fixtureTick: false, dryRun: false, now: f.now,
      config: {}, env: {
        WE_PLATFORM_PREFERENCES_FILE: join(f.stateDir, 'absent-preferences.json'),
        WE_MIRROR_PATH: f.mirrorPath, WE_MIRROR_SYNC_INTERVAL_MS: '6000', WE_MIRROR_SYNC_TIMEOUT_MS: '7000',
      },
      deps: { syncMirror: sync, stateDir: f.stateDir, run: f.run, exists: f.exists, log, emit: f.emit, uptime: () => 0 },
    });
    expect(result).toEqual({ status: 'synced' });
    expect(cascadePolicy).toHaveBeenCalledTimes(2);
    expect(sync).toHaveBeenCalledTimes(1);
    expect(sync).toHaveBeenCalledWith(expect.objectContaining({
      mirrorPath: f.mirrorPath, intervalMs: 6000, fetchTimeoutMs: 7000, now: f.now,
      stateDir: f.stateDir, run: f.run, exists: f.exists, log, emit: f.emit,
    }));
    expect(sync.mock.calls[0][0].remainingMs()).toBe(120_000);
    expect(f.run).not.toHaveBeenCalled();
  });

  it('runs otherwise: defaults to the real syncMirror with injected Git when no override is supplied', async () => {
    const f = fixture();
    const log = vi.fn();
    expect(await mirrorSyncForTick({
      flags: {}, fixtureTick: false, dryRun: false, now: f.now, config: {},
      env: {
        WE_POLICY_CASCADE_LOG: '0',
        WE_PLATFORM_PREFERENCES_FILE: join(f.stateDir, 'absent-preferences.json'),
        WE_MIRROR_PATH: f.mirrorPath,
      },
      deps: { stateDir: f.stateDir, run: f.run, exists: f.exists, log, emit: f.emit, uptime: () => 0 },
    })).toMatchObject({ status: 'synced' });
    expect(fetchCalls(f)).toHaveLength(1);
    expect(state(f).value.lastSyncAt).toBe(START);
    expect(log).toHaveBeenCalledTimes(3);
    expect(log.mock.calls.at(-1)[0]).toContain('synced');
  });
});
