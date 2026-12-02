// @vitest-environment node
/** DISK-HYGIENE.S4: pure folds, bounded consumer scans and the production publisher.
 * All host IO is fenced; only fixture files and explicitly spawned test children are real.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EventEmitter } from 'node:events';
import { emptyHealthState, runHealthTick, MINUTE, HOUR } from '../health-watch-core.mjs';
import disk from '../health-smells/disk-space.mjs';
import { probeDiskConsumers, diskConsumersOutcome } from '../review-tmp-health.mjs';
import { tick, runTickWithWatchdog, resolveTickWatchdogLimit } from '../health-watch.mjs';
import { replay, unacknowledged, publishAttention, sanitizeForFeed } from '../../operations/needs-you-feed.mjs';
import { decide } from '../health-responder-core.mjs';
import { keepAliveScript } from '../../lib/test-keepalive.mjs';

const io = vi.hoisted(() => ({ active: false, root: '', free: 40, stamp: 0, throwProbe: false, fds: new Set() }));
vi.mock('node:fs', async original => {
  const real = await original();
  const absent = path => { throw Object.assign(new Error(`fixture: missing ${path}`), { code: 'ENOENT' }); };
  const wrapped = Object.fromEntries(['readFileSync', 'readdirSync', 'statSync', 'lstatSync', 'realpathSync',
    'openSync', 'existsSync', 'mkdirSync', 'writeFileSync', 'appendFileSync', 'renameSync', 'unlinkSync']
    .map(name => [name, (path, ...args) => {
      if (!io.active || String(path) === io.root || String(path).startsWith(io.root + '/') || io.fds.has(path)) {
        const value = real[name](path, ...args);
        if (name === 'openSync') io.fds.add(value);
        return value;
      }
      if (name === 'existsSync') return false;
      if (name === 'readdirSync') return [];
      return absent(path);
    }]));
  wrapped.realpathSync.native = wrapped.realpathSync;
  return { ...real, ...wrapped, default: { ...real.default, ...wrapped } };
});
vi.mock('node:child_process', async original => {
  const real = await original();
  const wrapped = Object.fromEntries(['execFileSync', 'execSync', 'spawn', 'spawnSync', 'execFile', 'exec', 'fork']
    .map(name => [name, (...args) => {
      if (io.active) throw new Error('fixture: host subprocess refused');
      return real[name](...args);
    }]));
  return { ...real, ...wrapped, default: { ...real.default, ...wrapped } };
});
vi.mock('node:os', async original => {
  const real = await original();
  return { ...real, homedir: () => io.active ? join(io.root, 'home') : real.homedir(),
    hostname: () => 'fixture-host', cpus: () => [{}, {}], loadavg: () => [0, 0, 0] };
});
vi.mock('../health-watch-section.mjs', async original => ({
  ...await original(), healthDir: root => join(root ?? io.root, 'health'),
}));
vi.mock('../review-tmp-health.mjs', async original => ({
  ...await original(), probeDiskSpace: ({ path }) => {
    expect(path).toBe(join(io.root, 'repo'));
    if (io.throwProbe) throw new Error('fixture disk failed');
    return io.free === undefined ? undefined : { freeGb: io.free };
  },
}));
vi.mock('../needs-you-feed-job.mjs', () => ({ superviseNeedsYouFeed: () => ({ enqueued: false }) }));
vi.mock('../../operations/card-batch-seal-io.mjs', () => ({ sealDueBatches: () => [] }));
vi.mock('../pr-sweep-job.mjs', async original => ({ ...await original(), prSweepTickAllowed: () => false }));
vi.mock('../nightly-coroner-job.mjs', async original => ({ ...await original(), nightlyCoronerTickAllowed: () => false }));
vi.mock('../../lib/quiet-hours-io.mjs', async original => ({ ...await original(), flushDigest: () => {} }));
vi.mock('../../lib/ledger-readiness-daily.mjs', async original => ({ ...await original(), runDailyReadinessCheck: () => null }));

const START = Date.parse('2026-12-01T19:00:00Z');
const key = subject => `disk-space::${subject}`;
const fold = (state, freeGb, at = START, config = {}) => runHealthTick(state, { diskSpace: { freeGb } }, [disk], at, { config });
const rateState = (from = 50, age = 20 * MINUTE) => ({ ...emptyHealthState(), diskSamples: [{ at: START - age, freeGb: from }] });
const fall = result => result.state.episodes[key('data-volume-fall')];
const rows = entries => entries.map(([path, gib]) => `${gib * 2 ** 20}\t${path}`).join('\n');
const err = code => Object.assign(new Error(code), { code });
const top = [{ path: '/private/tmp/large', gib: 148 }, { path: '/private/tmp/next', gib: 20 },
  { path: '/private/tmp/claude-501/project/session', gib: 8.4 }];
const outcome = (status = 'ok', entries = top, reason = null, k = 3, n = 3) => ({ status, reason, roots: {}, n, k, top: entries });
const scan = (options = {}) => probeDiskConsumers({ deadlineMs: 2000, tmpRoot: '/fixture/tmp',
  realpath: async path => path, run: async (_bin, args) => ({ code: 0, stdout: rows([[args.at(-1), 0]]) }), ...options });

let root;
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'disk-fall-')));
  io.root = root; io.free = 40; io.throwProbe = false; io.stamp = START;
  io.fds.clear(); vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(START);
});
afterEach(() => { io.active = false; vi.useRealTimers(); vi.unstubAllEnvs(); rmSync(root, { recursive: true, force: true }); });

describe('disk samples and independent episodes', () => {
  it.each(['data-volume-fall', 'data-volume-critical'])('%s is observation-only in the responder', subject => {
    const ep = fold(rateState(), 9).state.episodes[key(subject)];
    expect(ep).toBeDefined();
    const [decision] = decide({ episodes: [ep], watchGeneration: { valid: true, completedAt: START }, now: START,
      config: { version: 1, enabled: true, mode: 'shadow', smells: { 'disk-space': true } } });
    expect(decision).toMatchObject({ decision: 'noop', rule: 'observation-only', applied: false, actionFamily: null });
  });
  it('opens data-volume-fall on the 12-01 fall: 27.3 to 11 GiB in 40 min', () => {
    let state = emptyHealthState();
    for (let i = 0; i <= 8; i++) {
      const result = fold(state, 27.3 - 16.3 * i / 8, START + i * 5 * MINUTE);
      state = result.state;
      if (i < 3) expect(fall(result)).toBeUndefined();
      if (i === 3) {
        expect(result.transitions).toContainEqual(expect.objectContaining({ type: 'opened', key: key('data-volume-fall') }));
        expect(fall(result).measure.windowMin).toBe(15);
        expect(fall(result).measure.fallGb).toBeCloseTo(6.1125, 10);
        expect(fall(result).measure.fallGbPerHour).toBeCloseTo(24.45, 2);
      }
    }
    expect(state.episodes[key('data-volume-fall')].measure).toMatchObject({ windowMin: 40, fallGb: 16.3 });
    expect(state.diskFall.fallGbPerHour).toBeCloseTo(24.45, 2);
    expect(state.diskSamples).toHaveLength(9);
  });
  it.each([[15, true], [14.99, false], [60, true], [60.01, false]])('sample age %s minutes qualifies=%s', (age, qualifies) => {
    expect(fold(rateState(60, age * MINUTE), 40).state.diskFall.fallGbPerHour !== null).toBe(qualifies);
  });
  it('no rate with under 15 minutes of samples; lost state needs 15 new minutes', () => {
    const first = fold(emptyHealthState(), 60);
    expect(first.state.diskFall).toEqual({ fallGbPerHour: null, windowMin: null, fallGb: null, freeGb: 60, valid: true });
    expect(fall(fold(first.state, 40, START + 14 * MINUTE))).toBeUndefined();
    expect(fall(fold(emptyHealthState(), 20, START + HOUR))).toBeUndefined();
    expect(fall(fold(first.state, 40, START + 15 * MINUTE))).toBeDefined();
  });
  it.each([NaN, Infinity, -1, undefined, '20'])('invalid current free %s is dropped and records nullable invalid diskFall', free => {
    const result = fold(rateState(), free);
    expect(result.state.diskSamples).toHaveLength(1);
    expect(result.state.diskFall).toEqual({ fallGbPerHour: null, windowMin: null, fallGb: null, freeGb: null, valid: false });
    expect(fall(result)).toBeUndefined();
  });
  it.each([NaN, Infinity, -1])('invalid time %s is dropped', at => {
    const result = fold(rateState(), 100, at);
    expect(result.state.diskSamples).toHaveLength(1);
    expect(result.state.diskFall.valid).toBe(false);
  });
  it('duplicate timestamps keep the latest, out-of-order samples are dropped', () => {
    const state = fold(emptyHealthState(), 60).state;
    const duplicate = fold(state, 55).state;
    expect(duplicate.diskSamples).toEqual([{ at: START, freeGb: 55 }]);
    const old = fold(duplicate, 1, START - 1);
    expect(old.state.diskSamples).toEqual(duplicate.diskSamples);
    expect(fall(old)).toBeUndefined();
    expect(old.state.diskFall.valid).toBe(false);
  });
  it('samples older than 2 h are pruned and the 48-sample cap drops the oldest', () => {
    const state = { ...emptyHealthState(), diskSamples: [{ at: START - 2 * HOUR - 1, freeGb: 70 },
      ...Array.from({ length: 48 }, (_, i) => ({ at: START - (48 - i) * MINUTE, freeGb: 60 }))] };
    const result = fold(state, 40);
    expect(result.state.diskSamples).toHaveLength(48);
    expect(result.state.diskSamples[0].at).toBe(START - 47 * MINUTE);
  });
  it('malformed persisted samples are dropped rather than producing a rate', () => {
    const result = fold({ ...emptyHealthState(), diskSamples: [null, { at: START - 20 * MINUTE, freeGb: -1 },
      { at: '0', freeGb: 50 }] }, 40);
    expect(result.state.diskSamples).toEqual([{ at: START, freeGb: 40 }]);
    expect(fall(result)).toBeUndefined();
  });
  it('a sample exactly 2 h old is retained and one older by 1 ms is pruned', () => {
    const result = fold({ ...emptyHealthState(), diskSamples: [
      { at: START - 2 * HOUR - 1, freeGb: 80 }, { at: START - 2 * HOUR, freeGb: 70 },
    ] }, 60);
    expect(result.state.diskSamples).toEqual([{ at: START - 2 * HOUR, freeGb: 70 }, { at: START, freeGb: 60 }]);
  });
  it('logs effective threshold values and their standard, platform and tool provenance', () => {
    const log = vi.fn();
    const resolved = disk.configure({ diskFallMinGb: 6 }, { env: {}, platform: { diskFallGbPerHour: 15 }, log });
    expect(resolved.value).toMatchObject({ diskFallMinGb: 6, diskFallGbPerHour: 15, diskFallWatchBelowGb: 100 });
    expect(log).toHaveBeenCalledWith(expect.stringContaining('diskFallMinGb=6 (tool)'));
    expect(log).toHaveBeenCalledWith(expect.stringContaining('diskFallGbPerHour=15 (platform)'));
    expect(log).toHaveBeenCalledWith(expect.stringContaining('diskFallWatchBelowGb=100 (standard)'));
    const bad = disk.configure({ diskFallGbPerHour: '1' }, { env: {}, platform: { diskFallGbPerHour: 15 }, log });
    expect(bad.value.diskFallGbPerHour).toBe(12); expect(bad.sources.diskFallGbPerHour).toBe('standard');
  });
  it.each([40, 60])('a rising or flat disk never breaches (%s)', free => {
    const result = fold(rateState(40), free);
    expect(result.state.diskFall.fallGbPerHour).toBeLessThanOrEqual(0);
    expect(fall(result)).toBeUndefined();
  });
  it('rate exactly diskFallGbPerHour breaches, just below does not', () => {
    expect(fall(fold(rateState(44, 20 * MINUTE), 40))).toBeDefined();
    expect(fall(fold(rateState(44, 20 * MINUTE + 1), 40))).toBeUndefined();
  });
  it('fall exactly diskFallMinGb breaches, just below does not even at a high rate', () => {
    expect(fall(fold(rateState(44, 15 * MINUTE), 40))).toBeDefined();
    expect(fall(fold(rateState(43.999, 15 * MINUTE), 40))).toBeUndefined();
  });
  it('free exactly diskFallWatchBelowGb does not breach, just below does', () => {
    expect(fall(fold(rateState(110), 100))).toBeUndefined();
    expect(fall(fold(rateState(110), 99.999))).toBeDefined();
    expect(fall(fold(rateState(150), 110))).toBeUndefined();
  });
  for (const setting of ['diskFallGbPerHour', 'diskFallMinGb', 'diskFallWatchBelowGb']) {
    it.each([NaN, Infinity, '1', 0, 0.99])(`${setting}: %s takes the default`, value => {
      expect(fold(rateState(), 40, START, { health: { [setting]: value } }).state.diskFall).toEqual(fold(rateState(), 40).state.diskFall);
      expect(fall(fold(rateState(), 40, START, { health: { [setting]: value } })).measure[setting])
        .toBe({ diskFallGbPerHour: 12, diskFallMinGb: 4, diskFallWatchBelowGb: 100 }[setting]);
    });
  }
  it('a configured value exactly 1 is accepted for all three settings', () => {
    const result = fold(rateState(1, HOUR), 0, START,
      { health: { diskFallGbPerHour: 1, diskFallMinGb: 1, diskFallWatchBelowGb: 1 } });
    expect(fall(result).measure).toMatchObject({ diskFallGbPerHour: 1, diskFallMinGb: 1, diskFallWatchBelowGb: 1 });
  });
  it('opens data-volume-critical below 10 GiB while data-volume is already open', () => {
    const state = fold(emptyHealthState(), 20).state;
    const result = fold(state, 9, START + MINUTE);
    expect(result.transitions.map(t => t.key)).toEqual([key('data-volume-critical')]);
    expect(result.state.episodes[key('data-volume')].openedAt).toBe(START);
  });
  it.each(['data-volume-fall', 'data-volume-critical'])('recovery closes %s and a later breach reopens a new episode', subject => {
    const initial = subject.endsWith('fall') ? rateState() : emptyHealthState();
    const low = subject.endsWith('fall') ? 40 : 9;
    const opened = fold(initial, low);
    const closed = fold(opened.state, 60, START + MINUTE);
    expect(closed.transitions).toContainEqual(expect.objectContaining({ type: 'closed', key: key(subject) }));
    const reopened = fold(closed.state, low, START + 20 * MINUTE);
    expect(reopened.state.episodes[key(subject)].openedAt).toBe(START + 20 * MINUTE);
  });
});

describe('bounded consumers probe', () => {
  it.each(['', 'not a du listing'])('empty or malformed-only successful stdout is unknown: %j', async stdout => {
    const result = await scan({ run: async () => ({ code: 0, stdout }) });
    expect(result).toMatchObject({ status: 'unknown', reason: 'failed', n: 3, k: 0, top: [] });
  });
  it('a root-total listing without eligible children is ok with an empty top', async () => {
    expect(await scan()).toMatchObject({ status: 'ok', reason: null, n: 3, k: 3, top: [] });
  });
  it('names the top 3 consumers, sorts ties by path and drops malformed du lines', async () => {
    const result = await scan({ run: async (_bin, args) => ({ code: 0, stdout: args.at(-1) === '/private/tmp'
      ? rows([['/private/tmp/large', 148], ['/private/tmp/z', 20], ['/private/tmp/a', 20], ['/private/tmp/small', 1]]) + '\ninvalid\n-1\t/private/tmp/bad'
      : rows([[args.at(-1), 0]]) }) });
    expect(result.top).toEqual([{ path: '/private/tmp/large', gib: 148 }, { path: '/private/tmp/a', gib: 20 }, { path: '/private/tmp/z', gib: 20 }]);
  });
  it('raw du root totals, slug totals and sessions yield only eligible session rows and root-1 children', async () => {
    const result = await scan({ tmpRoot: '/private/tmp', run: async (_bin, args) => ({ code: 0, stdout: args.at(-1) === '/private/tmp'
      ? rows([['/private/tmp', 999], ['/private/tmp/claude-501', 400], ['/private/tmp/claude-501/slug', 300], ['/private/tmp/other', 20]])
      : rows([['/private/tmp/claude-501', 400], ['/private/tmp/claude-501/slug', 300], ['/private/tmp/claude-501/slug/one', 148], ['/private/tmp/claude-501/slug/two', 8.4]]) }) });
    expect(result.top).toEqual([{ path: '/private/tmp/claude-501/slug/one', gib: 148 },
      { path: '/private/tmp/other', gib: 20 }, { path: '/private/tmp/claude-501/slug/two', gib: 8.4 }]);
    expect(result).toMatchObject({ n: 2, k: 2, status: 'ok' });
  });
  it('tmpdir resolving to /private/tmp/foo lists only that ancestor, never also /private/tmp/foo/bar', async () => {
    const result = await scan({ tmpRoot: '/fixture/tmp', realpath: async p => p === '/fixture/tmp' ? '/private/tmp/foo' : p,
      run: async (_bin, args) => ({ code: 0, stdout: args.at(-1) === '/private/tmp' ? rows([['/private/tmp/foo', 10]])
        : args.at(-1) === '/private/tmp/foo' ? rows([['/private/tmp/foo/bar', 20]]) : rows([[args.at(-1), 0]]) }) });
    expect(result.top).toEqual([{ path: '/private/tmp/foo', gib: 10 }]);
  });
  it('overlapping and equal canonical paths dedupe; fewer than three entries lists those', async () => {
    const result = await scan({ realpath: async p => p === '/fixture/tmp/same' ? '/private/tmp/a' : p,
      run: async (_bin, args) => ({ code: 0, stdout: args.at(-1) === '/private/tmp' ? rows([['/private/tmp/a', 10]])
        : args.at(-1) === '/fixture/tmp' ? rows([['/fixture/tmp/same', 10]]) : rows([[args.at(-1), 0]]) }) });
    expect(result.top).toEqual([{ path: '/private/tmp/a', gib: 10 }]);
  });
  it('ancestor dedupe survives lexically adjacent sibling names with a shared prefix', () => {
    const result = diskConsumersOutcome([{ root: '/fixture/tmp', status: 'ok', rows: [
      { path: '/fixture/a', gib: 10 }, { path: '/fixture/a-b', gib: 20 }, { path: '/fixture/a/child', gib: 30 },
    ] }]);
    expect(result.top).toEqual([{ path: '/fixture/a-b', gib: 20 }, { path: '/fixture/a', gib: 10 }]);
  });
  it('all roots missing gives ok with an empty top; a duplicate tmpdir is removed from n', async () => {
    const result = await scan({ tmpRoot: '/fixture/alias', realpath: async p => {
      if (p === '/fixture/alias') return '/private/tmp';
      throw err('ENOENT');
    } });
    expect(result).toMatchObject({ status: 'ok', reason: null, n: 2, k: 2, top: [],
      roots: { '/private/tmp': 'missing', '/private/tmp/claude-501': 'missing' } });
  });
  it('an exit-1 listing whose only eligible row disappears still keeps that root ok', async () => {
    const result = await scan({ realpath: async p => { if (p.endsWith('/gone')) throw err('ENOENT'); return p; },
      run: async () => ({ code: 1, stdout: rows([['/private/tmp/gone', 10]]) }) });
    expect(result).toMatchObject({ status: 'ok', top: [] });
  });
  it('every combination of the four root states over n = 3 and n = 2 yields exactly the one permitted result', async () => {
    for (const n of [2, 3]) for (let bits = 0; bits < 4 ** n; bits++) {
      const states = Array.from({ length: n }, (_, i) => ['ok', 'missing', 'timeout', 'failed'][(bits >> (2 * i)) & 3]);
      const result = diskConsumersOutcome(states.map((status, i) => ({ root: `/fixture/root-${i}`, status, rows: [] })));
      const k = states.filter(s => s === 'ok' || s === 'missing').length;
      const reason = states.includes('timeout') ? 'timeout' : states.includes('failed') ? 'failed' : null;
      expect(result, states.join(',')).toMatchObject({ n, k, status: k === n ? 'ok' : k ? 'partial' : 'unknown', reason, top: [] });
    }
    expect(await scan({ deadlineMs: 0 })).toMatchObject({ status: 'skipped', reason: 'budget', top: [] });
  });
  it('accepts exit 1 with parseable stdout; other exits and signals fail only that root', async () => {
    const result = await scan({ run: async (_bin, args) => args.at(-1) === '/private/tmp'
      ? { code: 1, stdout: rows([['/private/tmp/a', 10]]) } : { code: 2, stdout: rows([['/fixture/tmp/ignored', 100]]) } });
    expect(result).toMatchObject({ status: 'partial', reason: 'failed', n: 3, k: 1, top: [{ path: '/private/tmp/a', gib: 10 }] });
    expect((await scan({ run: async () => ({ code: 0, signal: 'SIGTERM', stdout: '' }) })).status).toBe('unknown');
  });
  it('realpath of os.tmpdir failing marks that root failed', async () => {
    expect(await scan({ realpath: async p => { if (p === '/fixture/tmp') throw err('EACCES'); return p; } }))
      .toMatchObject({ status: 'partial', reason: 'failed', k: 2, n: 3, roots: { '/fixture/tmp': 'failed' } });
  });
  it.each(['ENOENT', 'EACCES', 'ELOOP'])('a row realpath %s discards that row and keeps the root ok', async code => {
    const result = await scan({ realpath: async p => { if (p.endsWith('/gone')) throw err(code); return p; },
      run: async () => ({ code: 0, stdout: rows([['/private/tmp/gone', 100]]) }) });
    expect(result).toMatchObject({ status: 'ok', top: [] });
  });
  it.each(['root', 'row'])('%s resolution counts against the aggregate deadline', async where => {
    const result = await scan({ deadlineMs: 30, realpath: async p => where === 'root' || p.endsWith('/stalled') ? new Promise(() => {}) : p,
      run: async () => ({ code: 0, stdout: rows([['/private/tmp/stalled', 100]]) }) });
    expect(result).toMatchObject({ reason: 'timeout' });
  });
  it('each root receives the smaller of its cap and remaining aggregate budget', async () => {
    const run = vi.fn(async (_bin, args) => ({ code: 0, stdout: rows([[args.at(-1), 0]]) }));
    await scan({ run, rootCapMs: 100, deadlineMs: 500 });
    expect(run.mock.calls.every(([, args, opts]) => args.includes('-x') && args.includes('-k') && opts.timeoutMs <= 100 && opts.maxBuffer === 8 * 1024 ** 2)).toBe(true);
  });
  it('du stdout above 8 MiB kills the child and marks the root failed', async () => {
    const { spawn } = await vi.importActual('node:child_process');
    const children = [];
    const result = await scan({ deadlineMs: 2500, spawnChild: (_bin, _args, opts) => {
      const child = spawn(process.execPath, ['-e', keepAliveScript({ anchorPid: process.pid, maxLifetimeMs: 5000,
        prelude: 'process.stdout.write("x".repeat(9*1024*1024));' })], { ...opts, cwd: root });
      children.push(child); return child;
    }, run: undefined });
    expect(result).toMatchObject({ status: 'unknown', reason: 'failed' });
    for (const child of children) expect(() => process.kill(child.pid, 0)).toThrow(expect.objectContaining({ code: 'ESRCH' }));
  }, 5000);
});

describe('exact summary and feed strings', () => {
  const prefixes = { F: 'Disk falling 24.5 GiB/h to 11.0 GiB free', W: 'Warning: 11.0 GiB free (warn 40)', C: 'CRITICAL: 11.0 GiB free (critical <10)' };
  const details = { F: 'Disk falling 24.5 GiB/h (27.3 -> 11.0 GiB in 40.0 min).',
    W: 'Disk free 11.0 GiB (warn 40, critical <10).', C: 'Disk free 11.0 GiB (critical <10).' };
  const subjects = { F: 'data-volume-fall', W: 'data-volume', C: 'data-volume-critical' };
  const m = { freeGb: 11, minGb: 40, fallGbPerHour: 24.45, fallGb: 16.3, windowMin: 40 };
  const cells = [
    [1, outcome(), '; top /private/tmp/large 148.0 GiB', 'Top: /private/tmp/large 148.0 GiB, /private/tmp/next 20.0 GiB, /private/tmp/claude-501/project/session 8.4 GiB.'],
    [2, outcome('ok', []), '; no consumers found', 'Top: none found.'],
    [3, outcome('partial', top, 'timeout', 1), '; top /private/tmp/large 148.0 GiB (partial 1 of 3)', 'Top (partial: 1 of 3 roots scanned): /private/tmp/large 148.0 GiB, /private/tmp/next 20.0 GiB, /private/tmp/claude-501/project/session 8.4 GiB.'],
    [4, outcome('partial', [], 'failed', 1, 2), '; no consumers found (partial 1 of 2)', 'Top (partial: 1 of 2 roots scanned): none found.'],
    [5, outcome('unknown', [], 'failed', 0), '; consumers unknown (scan failed)', 'Top consumers unknown (scan failed).'],
    [6, outcome('unknown', [], 'timeout', 0), '; consumers unknown (scan timed out)', 'Top consumers unknown (scan timed out).'],
    [7, outcome('skipped', [], 'budget', 0), '; consumers unknown (tick budget)', 'Top consumers unknown (scan skipped: tick budget).'],
  ];
  for (const letter of ['F', 'W', 'C']) for (const [cell, consumers, suffix, tail] of cells) {
    it(`headline ${letter}${cell}: exact sanitized combined string`, () => {
      const summary = disk.summarize({ subject: subjects[letter], measure: m }, consumers);
      const expected = `${prefixes[letter]}${suffix}\n${details[letter]} ${tail}`;
      expect(summary).toBe(expected);
      expect(sanitizeForFeed(summary, 100)).toBe(sanitizeForFeed(expected, 100));
    });
    if ([1, 3].includes(cell)) it(`headline ${letter}${cell}: long and control-character paths survive exact feed sanitization`, () => {
      const path = '/private/tmp/claude-501/very-long-project-name-with-control\u0001-and-long-slug/session-directory-with-many-segments';
      const summary = disk.summarize({ subject: subjects[letter], measure: m }, { ...consumers, top: [{ path, gib: 148 }] });
      const [headline, detail] = summary.split('\n');
      const suffix = ` 148.0 GiB${cell === 3 ? ' (partial 1 of 3)' : ''}`;
      const fixed = `${prefixes[letter]}; top `;
      const pathSize = 100 - fixed.length - suffix.length;
      const elided = `/private/tmp/…${path.slice(-(pathSize - '/private/tmp/…'.length))}`;
      expect(headline).toBe(`${fixed}${elided}${suffix}`);
      expect(headline).toHaveLength(100);
      expect(detail).toContain(path);
      expect(sanitizeForFeed(summary, 100)).toBe(sanitizeForFeed(`${headline}\n${detail}`, 100));
      expect(sanitizeForFeed(summary, 100)).not.toMatch(/[\u0000-\u001f\u007f]/);
    });
  }
  it('headline W0: without an outcome keeps the existing configured warning summary', () => {
    const r = disk.evaluate({ diskSpace: { freeGb: 11 } }, { config: { health: { diskFreeMinGb: 40 } } })[0];
    expect(r.summary).toBe('Warning: data volume has 11.0 GiB free (warning below 40, critical below 10).');
  });
  it('headline C0: critical without an outcome', () => {
    const r = disk.evaluate({ diskSpace: { freeGb: 9 } }).find(r => r.subject === 'data-volume-critical');
    expect(r.summary).toBe('CRITICAL: 9.0 GiB free (critical <10).');
  });
});

function production({ state = {}, config = {}, consumers = {}, hard = true } = {}) {
  const hd = join(root, 'health'); mkdirSync(hd, { recursive: true });
  const feed = join(root, 'events.jsonl');
  const sentinel = join(root, 'unrelated-state.json'); writeFileSync(sentinel, 'unrelated state');
  const sentinelFeed = join(root, 'unrelated-feed.jsonl'); writeFileSync(sentinelFeed, 'unrelated feed');
  const before = [readFileSync(sentinel), readFileSync(sentinelFeed)];
  writeFileSync(join(hd, 'state.json'), JSON.stringify(state));
  writeFileSync(join(hd, 'config.json'), JSON.stringify({ tmpSweepEnabled: false, claudeJobsArchiveEnabled: false, ...config }));
  vi.stubEnv('WE_NEEDS_YOU_FEED', feed); vi.stubEnv('WE_NEEDS_YOU_FEED_ALLOW_PRIMARY', '1');
  vi.stubEnv('WE_PLATFORM_PREFERENCES_FILE', join(root, 'platform.json')); writeFileSync(join(root, 'platform.json'), '{}');
  const run = vi.fn(async (_bin, args) => ({ code: 0, stdout: args.at(-1) === '/private/tmp'
    ? rows(top.filter(r => !r.path.includes('claude-501')).map(r => [r.path, r.gib]))
    : args.at(-1) === '/private/tmp/claude-501' ? rows([[top[2].path, top[2].gib]]) : rows([[args.at(-1), 0]]) }));
  const probe = vi.fn(opts => probeDiskConsumers({ ...opts, run, realpath: async p => p, tmpRoot: '/fixture/tmp', ...consumers }));
  const deps = { smells: [disk], repoRoot: join(root, 'repo'), clock: () => io.stamp, probeDiskConsumers: probe,
    tickDeadline: hard ? { killAfterMs: 180000, parentStartedAt: START } : {},
    ensureNeedsYouFeedJob: () => ({ enqueued: false }) };
  const defaultDeadline = deps.tickDeadline;
  const flags = { 'logs-dir': join(root, 'logs'), 'lock-root': join(root, 'locks'), 'self-sync-dir': join(root, 'sync'),
    'no-gh': true, 'no-diagnose': true, 'no-notify': true, 'no-investigate': true, 'no-file': true };
  io.active = true;
  return { feed, hd, run, probe, deps, flags, state: () => JSON.parse(readFileSync(join(hd, 'state.json'), 'utf8')),
    tick: async (free, at = START, extra = {}) => {
      io.free = free; io.stamp = at;
      vi.setSystemTime(at);
      if (deps.tickDeadline === defaultDeadline && hard) deps.tickDeadline.parentStartedAt = at;
      const result = await tick({ ...flags, now: new Date(at).toISOString(), ...extra }, deps);
      expect(result.probeErrors.diskSpaceNeedsYou).toBeUndefined();
      expect(readFileSync(sentinel)).toEqual(before[0]); expect(readFileSync(sentinelFeed)).toEqual(before[1]);
      return result;
    } };
}

describe('production tick and persisted feed', () => {
  it('tick() folds samples, persists state, detects the fall, enriches with consumers and publishes the feed event together', async () => {
    const p = production();
    for (let i = 0; i <= 8; i++) await p.tick(27.3 - 16.3 * i / 8, START + i * 5 * MINUTE);
    const state = p.state(), ep = state.episodes[key('data-volume-fall')];
    expect(state.diskSamples).toHaveLength(9); expect(state.diskFall.fallGbPerHour).toBeCloseTo(24.45, 2);
    expect(ep.openedAt).toBe(START + 15 * MINUTE);
    for (const { path } of top) expect(ep.summary).toContain(path);
    const events = replay({ path: p.feed }).filter(e => e.head.startsWith('data-volume-fall:'));
    expect(events).toHaveLength(1);
    expect(events[0].reason).toBe(sanitizeForFeed(disk.summarize({ subject: 'data-volume-fall',
      measure: { freeGb: 21.1875, fallGb: 6.1125, fallGbPerHour: 24.45, windowMin: 15 } }, outcome()), 100));
    expect(events[0].reason).not.toContain(top[1].path);
    await p.tick(12, START + 45 * MINUTE);
    expect(p.state().diskSamples).toHaveLength(10);
  });
  it('long-path feed truncation keeps rate and elided top-1 while all three full paths persist in state', async () => {
    const longTop = top.map((r, i) => ({ ...r, path: `/private/tmp/claude-501/project-with-a-realistically-long-repository-slug-${i}/a-long-session-directory-${i}` }));
    const p = production({ state: rateState(56.3, 40 * MINUTE), consumers: { run: async (_bin, args) => ({ code: 0,
      stdout: args.at(-1) === '/private/tmp/claude-501' ? rows(longTop.map(r => [r.path, r.gib])) : rows([[args.at(-1), 0]]) }) } });
    await p.tick(40);
    const ep = p.state().episodes[key('data-volume-fall')];
    const expected = disk.summarize(ep, outcome('ok', longTop));
    expect(ep.summary).toBe(expected);
    expect(expected.split('\n')[0]).toHaveLength(100);
    const event = replay({ path: p.feed })[0];
    expect(event.reason).toBe(sanitizeForFeed(expected, 100));
    expect(event.reason).toContain('24');
    expect(unacknowledged({ path: p.feed })[0]).toEqual(event);
    for (const { path } of longTop) expect(ep.summary).toContain(path);
  });
  it('the consumers probe does not run on a quiet disk', async () => {
    const p = production(); await p.tick(120); expect(p.probe).not.toHaveBeenCalled();
  });
  it('a successful scan runs at most once per 30 minutes and expires exactly at 30', async () => {
    const p = production(); await p.tick(20); await p.tick(20, START + 30 * MINUTE - 1);
    expect(p.probe).toHaveBeenCalledTimes(1);
    await p.tick(20, START + 30 * MINUTE); expect(p.probe).toHaveBeenCalledTimes(2);
  });
  it('a cached timeout keeps its reason and expires exactly at 5 minutes', async () => {
    const p = production({ consumers: { run: async () => ({ timedOut: true }) } });
    await p.tick(20); await p.tick(20, START + 5 * MINUTE - 1);
    expect(p.probe).toHaveBeenCalledTimes(1); expect(p.state().diskConsumers.outcome.reason).toBe('timeout');
    expect(p.state().episodes[key('data-volume')].summary).toContain('scan timed out');
    await p.tick(20, START + 5 * MINUTE); expect(p.probe).toHaveBeenCalledTimes(2);
  });
  it.each([START + 1, -1, NaN, '0', undefined])('cached timestamp %s is rejected and rescanned without suppressing publication', async at => {
    const p = production({ state: { diskConsumers: { at, outcome: outcome() } } });
    await p.tick(20); expect(p.probe).toHaveBeenCalledTimes(1); expect(replay({ path: p.feed })).toHaveLength(1);
  });
  it.each([{ status: 'other', top: [] }, { status: 'ok', top: null }, { status: 'ok', top: [null] },
    outcome('ok', [], null, 0, 3), outcome('partial', [], 'budget', 0, 3), outcome('ok', [], null, 4, 4),
  ])('malformed cache %j is rejected', async value => {
    const p = production({ state: { diskConsumers: { at: START, outcome: value } } });
    await p.tick(20); expect(p.probe).toHaveBeenCalledTimes(1);
  });
  it('at equal to now is a valid cache entry with age 0', async () => {
    const p = production({ state: { diskConsumers: { at: START, outcome: outcome() } } });
    await p.tick(20); expect(p.probe).not.toHaveBeenCalled();
  });
  it.each(['data-volume', 'data-volume-fall', 'data-volume-critical'])('the fourth and fifth opening of %s publish once, with unchanged flap hysteresis', async subject => {
    const p = production({ state: subject.endsWith('fall') ? rateState() : {} });
    for (let opening = 0; opening < 5; opening++) {
      const at = START + opening * 20 * MINUTE;
      if (subject.endsWith('fall') && opening) {
        const state = p.state(); state.diskSamples = [{ at: at - 15 * MINUTE, freeGb: 60 }];
        writeFileSync(join(p.hd, 'state.json'), JSON.stringify(state));
      }
      const free = subject.endsWith('fall') ? 40 : subject.endsWith('critical') ? 9 : 20;
      const opened = await p.tick(free, at);
      expect(opened.transitions).toContainEqual({ type: opening >= 3 ? 'flapping' : 'opened', key: key(subject) });
      const events = () => replay({ path: p.feed }).filter(e => e.head.startsWith(subject + ':'));
      expect(events()).toHaveLength(opening + 1);
      await p.tick(free, at + 1); expect(events()).toHaveLength(opening + 1);
      if (opening >= 3) expect(p.state().episodes[key(subject)].status).toBe('flapping');
      const cleans = opening >= 3 ? 12 : 1;
      for (let clean = 0; clean < cleans; clean++) {
        await p.tick(120, at + 2 + clean);
        if (clean < cleans - 1) expect(p.state().episodes[key(subject)]).toBeDefined();
      }
      expect(p.state().episodes[key(subject)]).toBeUndefined();
    }
  });
  it('a non-disk flapping opening publishes no disk feed event', async () => {
    const smell = { ...disk, id: 'fixture', probes: [], evaluate: () => [{ subject: 'a', breach: true }] };
    const p = production({ state: { opens: { 'fixture::a': [START - 3, START - 2, START - 1] } } });
    p.deps.smells = [smell]; await p.tick(120);
    expect(p.state().episodes['fixture::a'].status).toBe('flapping'); expect(replay({ path: p.feed })).toEqual([]);
  });
  for (const subject of ['data-volume', 'data-volume-fall', 'data-volume-critical']) for (const status of ['open', 'flapping']) {
    it.each(['missing', 'throwing'])(`a %s disk probe preserves ${status} ${subject} with no clean count or event`, async mode => {
      const original = fold(rateState(), 9).state;
      original.episodes[key(subject)].status = status;
      const p = production({ state: original }); io.throwProbe = mode === 'throwing';
      const result = await p.tick(undefined, START + MINUTE);
      expect(p.state().episodes[key(subject)]).toEqual(original.episodes[key(subject)]);
      expect(result.transitions).toEqual([]); expect(replay({ path: p.feed })).toEqual([]);
      if (mode === 'throwing') expect(result.probeErrors.diskSpace).toContain('fixture disk failed');
    });
  }
  it('a present invalid probe closes warning exactly as today; no qualifying history counts clean for fall', async () => {
    const state = fold(rateState(), 20).state; state.diskSamples = [];
    const p = production({ state });
    await p.tick(NaN); expect(p.state().episodes).toEqual({});
  });
  it('an evaluated fall with no history needs the extra clean observations when flapping', async () => {
    const state = fold(rateState(), 40).state; state.diskSamples = []; state.episodes[key('data-volume-fall')].status = 'flapping';
    const p = production({ state });
    for (let i = 0; i < 12; i++) {
      await p.tick(40, START + i);
      expect(!!p.state().episodes[key('data-volume-fall')]).toBe(i < 11);
    }
  });
  it('two same-minute subjects survive queue reads and the same subject and openedAt deduplicates', async () => {
    const p = production(); await p.tick(9);
    const events = replay({ path: p.feed }); expect(events).toHaveLength(2);
    expect(new Set(events.map(e => e.head)).size).toBe(2);
    publishAttention(events[0], { now: START });
    expect(unacknowledged({ path: p.feed })).toHaveLength(2);
  });
  it.each(['state-root', 'dry-run'])('%s suppresses publication for both new subjects', async flag => {
    const p = production({ state: rateState() });
    const result = await p.tick(9, START, { [flag]: flag === 'state-root' ? root : true });
    expect(result.transitions).toContainEqual({ type: 'opened', key: key('data-volume-fall') });
    expect(result.transitions).toContainEqual({ type: 'opened', key: key('data-volume-critical') });
    expect(replay({ path: p.feed })).toEqual([]);
  });
  it('a scan that throws still publishes the alert and saves a failed outcome', async () => {
    const p = production(); p.deps.probeDiskConsumers = () => { throw err('EACCES'); };
    await p.tick(20);
    expect(replay({ path: p.feed })[0].reason).toContain('scan failed');
    expect(p.state().diskConsumers.outcome).toMatchObject({ status: 'unknown', reason: 'failed' });
  });
  it('a stalled real scan is killed at its aggregate deadline, publishes unknown and saves state', async () => {
    const { spawn } = await vi.importActual('node:child_process');
    const children = [];
    const p = production();
    p.deps.probeDiskConsumers = opts => probeDiskConsumers({ ...opts, deadlineMs: 60, tmpRoot: '/fixture/tmp',
      realpath: async p => p, spawnChild: (_bin, _args, opts) => {
        const child = spawn(process.execPath, ['-e', keepAliveScript({ anchorPid: process.pid, maxLifetimeMs: 5000 })], { ...opts, cwd: root });
        children.push(child); return child;
      } });
    const started = performance.now(); await p.tick(20);
    expect(performance.now() - started).toBeLessThan(1060);
    expect(children.length).toBeGreaterThan(0);
    for (const child of children) expect(() => process.kill(child.pid, 0)).toThrow(expect.objectContaining({ code: 'ESRCH' }));
    expect(replay({ path: p.feed })[0].reason).toContain('scan timed out');
    expect(p.state().diskConsumers.outcome.reason).toBe('timeout');
  }, 5000);
  it.each([
    ['10 seconds remaining minus reserve skips', 60000, 180000, 50000, null],
    ['25 seconds remaining admits a 10 second scan', 60000, 180000, 35000, 10000],
    ['60 second soft budget, 30 second watchdog and 20 elapsed skips', 60000, 30000, 20000, null],
    ['large loadScale makes soft budget decide', 60000, 540000, 30000, 15000],
  ])('%s', async (_name, budget, hard, elapsed, deadline) => {
    const p = production({ config: { tickBudgetMs: budget } });
    p.deps.tickDeadline = { killAfterMs: hard, parentStartedAt: START - elapsed };
    let calls = 0; p.deps.clock = () => START + (calls++ ? elapsed : 0);
    await p.tick(20);
    if (deadline === null) {
      expect(p.probe).not.toHaveBeenCalled();
      expect(p.state().diskConsumers.outcome).toMatchObject({ status: 'skipped', reason: 'budget' });
      expect(p.state().episodes[key('data-volume')].summary).toContain('scan skipped: tick budget');
    } else expect(p.probe).toHaveBeenCalledWith(expect.objectContaining({ deadlineMs: deadline }));
    expect(replay({ path: p.feed })).toHaveLength(1);
  });
  it('a worker without propagated parent deadline skips the scan', async () => {
    const p = production({ hard: false }); await p.tick(20);
    expect(p.probe).not.toHaveBeenCalled(); expect(p.state().diskConsumers.outcome.reason).toBe('budget');
  });
  it('the parent passes its start and effective watchdog limit to the worker', async () => {
    const child = new EventEmitter(); child.kill = vi.fn();
    const spawnChild = vi.fn(() => { queueMicrotask(() => child.emit('exit', 0)); return child; });
    const result = resolveTickWatchdogLimit({ config: { tickBudgetMs: 60000, tickKillCeilingMs: 30000 }, env: {}, platform: {},
      readLoad: () => ({ load1: 200, cores: 2 }), log: () => {} });
    expect(result.killAfterMs).toBe(30000);
    await runTickWithWatchdog(['tick'], { dir: root, killAfterMs: result.killAfterMs, spawnChild, now: () => START, env: {} });
    expect(spawnChild.mock.calls[0][2].env).toMatchObject({ WE_HEALTH_TICK_KILL_AFTER_MS: '30000', WE_HEALTH_TICK_STARTED_AT_MS: String(START) });
  });
  it('the worker reads the propagated parent deadline once', async () => {
    const p = production({ hard: false }); delete p.deps.tickDeadline;
    vi.stubEnv('WE_HEALTH_TICK_KILL_AFTER_MS', '30000'); vi.stubEnv('WE_HEALTH_TICK_STARTED_AT_MS', String(START - 20000));
    await p.tick(20); expect(p.probe).not.toHaveBeenCalled(); expect(p.state().diskConsumers.outcome.reason).toBe('budget');
  });
});
