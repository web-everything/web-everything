/**
 * @file The disk floor: below the floor no daemon starts anything new, starts resume at the higher number, an unreadable
 *   disk holds loudly, and a host that never configured it keeps its behaviour. Every reading is injected; no test fills a disk.
 * Fixed-source contract test; dependency imports select it (see DEFERRED_SCAN_TESTS).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createDiskFloorMemory, decideDiskFloor, dfStatfs, diskFloorAdmission, diskFloorReport, loadDiskFloorSettings, probeDiskSpace, readFreeGib, workVolume, DISK_READ_FAILED_CACHE_MS } from '../disk-floor.mjs';
import { createDispatchThrottle, gateHost } from '../dispatch-throttle.mjs';
import { createResourceFixThrottle, cutoverDecision, gateLaunch } from '../resource-gate.mjs';
import { hostLoadAdmission } from '../host-load.mjs';
import diskSmell from '../../conveyor/health-smells/disk-space.mjs';
import shippedSource from '../../settings/disk-floor.json?raw';
import mergeSource from '../../merge-ai-prs.mjs?raw';
import landSource from '../../pr-land.mjs?raw';
import contractSource from './disk-floor.test.mjs?raw';
import { buildReverseImportGraph, selectRelatedTests } from '../related-test-selection.mjs';

const fixtureIo = vi.hoisted(() => ({ root: null, full: false }));
// Gate settings and preferences are fixture inputs, including calls through the real cascade.
vi.mock('node:fs', async original => {
  const actual = await original();
  const read = (path, ...args) => {
    const name = String(path);
    const fixture = name.endsWith('/scripts/dispatch-settings.json') ? 'dispatch.json'
      : name.endsWith('/scripts/settings/disk-floor.json') ? 'tool.json' : null;
    return actual.readFileSync(fixture ? `${fixtureIo.root}/${fixture}` : path, ...args);
  };
  const write = (path, ...args) => {
    if (fixtureIo.full && String(path).includes('disk-floor.json.')) throw Object.assign(Error('ENOSPC'), { code: 'ENOSPC' });
    return actual.writeFileSync(path, ...args);
  };
  return { ...actual, readFileSync: read, writeFileSync: write,
    default: { ...actual.default, readFileSync: read, writeFileSync: write } };
});
vi.mock('../policy-cascade.mjs', async original => {
  const actual = await original();
  const envFor = env => ({ ...env, WE_PLATFORM_PREFERENCES_FILE: `${fixtureIo.root}/prefs.json` });
  return { ...actual,
    readPlatformPreferences: options => actual.readPlatformPreferences({ ...options, env: envFor(options?.env) }),
    cascadePolicy: (key, tool, options) => actual.cascadePolicy(key, tool, { ...options, operatorOverride: {}, env: envFor(options?.env) }),
  };
});

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const ON = { enabled: true, minFreeGib: 60, resumeFreeGib: 65, errors: [], invalid: [] };
let dir;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'disk-floor-'));
  fixtureIo.root = dir;
  fixtureIo.full = false;
  writeFileSync(join(dir, 'dispatch.json'), '{}');
  writeFileSync(join(dir, 'prefs.json'), '{}');
  writeFileSync(join(dir, 'tool.json'), shippedSource);
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-22T12:00:00Z'));
  vi.spyOn(process, 'cwd').mockReturnValue(dir);
});
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); rmSync(dir, { recursive: true, force: true }); });

/** One simulated host: `at(free)` asks the floor once, a minute after the previous question. */
function host({ settings = () => ON, memory = createDiskFloorMemory(), stateDir = dir } = {}) {
  let nowMs = Date.parse('2026-12-22T12:00:00Z');
  const lines = [];
  const ask = (read) => diskFloorAdmission({ gate: 'g', kind: 'fix', env: { WE_DISK_FLOOR_STATE_DIR: stateDir }, settings, memory, log: (l) => lines.push(l),
    nowMs: (nowMs += DISK_READ_FAILED_CACHE_MS + 1000), read });
  return { lines, at: (free) => ask(() => free), fail: (message = 'df: broken') => ask(() => { throw Error(message); }), ask,
    state: () => JSON.parse(readFileSync(join(stateDir, 'disk-floor.json'), 'utf8')) };
}
const held = { admit: false, enabled: true, freeGib: 59, kind: 'host-load', signal: 'disk-floor', why: 'disk-floor: 59.0 GiB free' };
const diskHeld = () => held;
const idle = { sample: () => ({ ok: true, idlePct: 90, memFreePct: 80 }) };

it('selects disk-floor for every fixed-source contract dependency', () => {
  const test = 'scripts/lib/__tests__/disk-floor.test.mjs';
  const dependencies = ['scripts/settings/disk-floor.json', 'scripts/merge-ai-prs.mjs', 'scripts/pr-land.mjs'];
  // Use only the real direct imports; transitive edges must not mask a missing source import.
  const reverse = buildReverseImportGraph({
    files: [test, ...dependencies],
    readFile: file => file === test ? contractSource : '',
  });
  for (const dependency of dependencies) {
    const selection = selectRelatedTests({ changedFiles: [dependency], reverse, maxTests: 10, maxDepth: 1 });
    expect(selection.tests, dependency).toContain(test);
  }
});

describe('the floor and its resume band', () => {
  it('61 allows, 59 holds, 62 after a hold still holds, 65 allows, 61 then allows again', () => {
    const h = host();
    expect(h.at(61).admit).toBe(true);
    expect(h.at(59)).toMatchObject({ admit: false, kind: 'host-load', signal: 'disk-floor', why: expect.stringMatching(/59\.0 GiB free, below the 60 GiB floor/) });
    expect(h.at(62)).toMatchObject({ admit: false, why: expect.stringMatching(/until 65 GiB/) });
    expect(h.at(65).admit).toBe(true);
    expect(h.at(61).admit).toBe(true);
  });
  it('exactly 60 is not below the floor', () => {
    expect(decideDiskFloor({ free: 60, minFreeGib: 60, resumeFreeGib: 65 }).held).toBe(false);
    expect(decideDiskFloor({ free: 64.99, minFreeGib: 60, resumeFreeGib: 65, wasLow: true }).held).toBe(true);
  });
  it('another process, or a restarted daemon, continues the same hold from the state file', () => {
    host().at(59);
    expect(host().at(62).admit).toBe(false);
    expect(host().at(66).admit).toBe(true);
    expect(host().at(62).admit).toBe(true);
  });
  it('keeps the hold in memory when the state file cannot be written (a full disk)', () => {
    writeFileSync(join(dir, 'a-file'), '');
    const h = host({ stateDir: join(dir, 'a-file', 'below') });
    expect(h.at(59).admit).toBe(false);
    expect(h.at(62).admit).toBe(false);
    expect(h.at(65).admit).toBe(true);
  });
  it('logs the hold once, not on every question, and logs the resume', () => {
    const h = host();
    h.at(59); h.at(58); h.at(57); h.at(70);
    expect(h.lines.map((l) => l.trim())).toEqual([expect.stringMatching(/^disk-floor: HOLD gate=g kind=fix 59\.0 GiB/), expect.stringMatching(/^disk-floor: starts resume: 70\.0 GiB/)]);
  });
  it('one pass with several starts costs one reading', () => {
    const read = vi.fn(() => 80);
    const memory = createDiskFloorMemory();
    for (let i = 0; i < 3; i += 1) diskFloorAdmission({ env: { WE_DISK_FLOOR_STATE_DIR: dir }, settings: () => ON, memory, read, nowMs: 1_000_000 + i });
    expect(read).toHaveBeenCalledTimes(1);
  });
});

describe('an unreadable disk', () => {
  it('holds, says so in the reason, the log and the state file, and clears by itself', () => {
    const h = host();
    expect(h.at(80).admit).toBe(true);
    expect(h.fail()).toMatchObject({ admit: false, unreadable: true, why: expect.stringMatching(/unreadable since .*df: broken/) });
    expect(h.lines.at(-1)).toMatch(/HOLD .*unreadable/);
    expect(h.state()).toMatchObject({ held: true, low: false, freeGib: null, error: 'df: broken', unreadableSince: expect.any(String) });
    // It was not low before the failure, so 62 is enough again.
    expect(h.at(62).admit).toBe(true);
    expect(h.state()).toMatchObject({ held: false, unreadableSince: null });
  });
  it('a failure during a low hold does not end that hold early', () => {
    const h = host();
    h.at(59); h.fail();
    expect(h.at(62).admit).toBe(false);
  });
  it('a df that fails at once, or is killed after five seconds, means no start; the next good reading admits', () => {
    const failing = { 'spawn /bin/df ENOENT': {}, 'spawnSync /bin/df ETIMEDOUT': { code: 'ETIMEDOUT', signal: 'SIGKILL' } };
    for (const [message, extra] of Object.entries(failing)) {
      const h = host();
      const exec = vi.fn(() => { throw Object.assign(Error(message), extra); });
      const answer = h.ask(() => readFreeGib({ path: dir, df: (p) => dfStatfs(p, { exec }) }));
      expect(answer).toMatchObject({ admit: false, unreadable: true, freeGib: null, why: expect.stringContaining(message) });
      expect(exec).toHaveBeenCalledTimes(1); // one try, and nothing else reads the disk instead
      expect(exec).toHaveBeenCalledWith('/bin/df', ['-Pk', dir], expect.objectContaining({ timeout: 5000, killSignal: 'SIGKILL' }));
      expect(gateHost({ kind: 'build', env: {}, ...idle, diskFloor: () => answer })).toMatchObject({ admit: false, signal: 'disk-floor' });
      expect(h.at(70).admit).toBe(true);
    }
  });
  it('reads the available column of df; output without one is a failed reading', () => {
    const exec = () => 'Filesystem 1024-blocks Used Available Capacity Mounted on\n/dev/disk3s5 100 1 1048576 1% /x\n';
    expect(readFreeGib({ path: '/x', df: (p) => dfStatfs(p, { exec }) })).toBe(1);
    expect(() => readFreeGib({ path: '/x', df: (p) => dfStatfs(p, { exec: () => 'garbage' }) })).toThrow(/no available-space column/);
  });
  it('reads the data volume on macOS and the root elsewhere', () => {
    expect([workVolume('darwin'), workVolume('linux')]).toEqual(['/System/Volumes/Data', '/']);
  });
});

describe('settings: off unless this host configured it', () => {
  const load = (env, platform, tool = null, ambient = {}) => loadDiskFloorSettings({ env, platform, tool, ambient });
  it('not configured = never reads the disk, writes nothing, admits', () => {
    const read = vi.fn();
    expect(diskFloorAdmission({ env: { WE_DISK_FLOOR_STATE_DIR: dir }, read, settings: () => load({}, null), memory: createDiskFloorMemory() })).toMatchObject({ admit: true, enabled: false });
    expect(read).not.toHaveBeenCalled();
    expect(existsSync(join(dir, 'disk-floor.json'))).toBe(false);
  });
  it('ships off with 60 and 65; one platform key turns it on, and the host may set its own numbers', () => {
    const shipped = JSON.parse(readFileSync(join(dir, 'tool.json'), 'utf8')).diskFloor;
    expect(shipped).toEqual({}); // Host numbers must not be masked by tool defaults.
    expect(load({}, null, shipped)).toMatchObject({ enabled: false, minFreeGib: 60, resumeFreeGib: 65 });
    expect(load({}, { enabled: true }, shipped)).toMatchObject({ enabled: true, minFreeGib: 60, resumeFreeGib: 65 });
    expect(load({}, { enabled: true, minFreeGib: 257, resumeFreeGib: 260 }, shipped)).toMatchObject({ enabled: true, minFreeGib: 257, resumeFreeGib: 260 });
    // Real fixture files through the loader; disk evidence stays injected.
    const prefs = join(dir, 'prefs.json');
    writeFileSync(prefs, JSON.stringify({ diskFloor: { enabled: true, minFreeGib: 1e9, resumeFreeGib: 2e9 } }));
    const env = { WE_DISK_FLOOR_STATE_DIR: dir };
    const look = diskFloorReport({ env, settings: options => loadDiskFloorSettings({ ...options, ambient: {} }),
      path: dir, df: () => ({ bavail: 80 * 1024 ** 2, bsize: 1024 }) });
    expect(look).toMatchObject({ floor: 'ON', newStarts: 'wait', minFreeGib: 1e9, resumeFreeGib: 2e9 });
  });
  it('CI and test runs ignore the host setting; only the explicit env switch turns it on there', () => {
    expect(load({ CI: 'true' }, { enabled: true }).enabled).toBe(false);
    expect(load({}, { enabled: true }, null, { VITEST: '1' }).enabled).toBe(false);
    // ...and they never touch the host's own state file.
    host().at(59);
    expect(diskFloorAdmission({ env: { WE_DISK_FLOOR_STATE_DIR: dir } })).toEqual({ admit: true, enabled: false, ignored: true });
    expect(existsSync(join(dir, 'disk-floor.json'))).toBe(true);
    expect(load({ CI: 'true', WE_DISK_FLOOR: 'on' }, null).enabled).toBe(true);
    expect(load({ WE_DISK_FLOOR: 'off' }, { enabled: true }).enabled).toBe(false);
  });
  it('bad numbers fall back to the defaults, resume is never under the floor, and a mistyped switch is not "off"', () => {
    expect(load({ WE_DISK_FLOOR_MIN_FREE_GIB: 'abc' }, { enabled: true, resumeFreeGib: -1 })).toMatchObject({ minFreeGib: 60, resumeFreeGib: 65 });
    expect(load({ WE_DISK_FLOOR_MIN_FREE_GIB: '90' }, { enabled: true })).toMatchObject({ minFreeGib: 90, resumeFreeGib: 90 });
    expect(load({}, { enabled: 'yes' }).enabled).toBe(true);
  });
  it('a host that had the floor on keeps its last numbers when its settings cannot be read', () => {
    host().at(80);
    const h = host({ settings: () => ({ enabled: false, minFreeGib: 60, resumeFreeGib: 65, errors: ['prefs: bad json'], invalid: [] }) });
    expect(h.at(59).admit).toBe(false);
    expect(h.lines[0]).toMatch(/settings unreadable .*keeping the last known floor 60\/65/);
  });
  it.each([
    ['on', 'saved'], ['  TRUE ', 'saved'], ['1', 'saved'],
    [undefined, 'saved'], ['', 'saved'], ['typo', 'saved'],
    ['on', 'restarted'], ['on', 'unsaved'],
  ])('settings read errors retain configured thresholds with switch %s and %s state', (switched, state) => {
    const prefs = join(dir, 'prefs.json');
    const thresholds = { minFreeGib: 100, resumeFreeGib: 105 };
    writeFileSync(prefs, JSON.stringify({ diskFloor: { enabled: true, ...thresholds } }));
    // The tool can keep the floor enabled even after the platform layer fails.
    writeFileSync(join(dir, 'tool.json'), JSON.stringify({ diskFloor: { enabled: true } }));
    const env = { WE_DISK_FLOOR_STATE_DIR: dir, ...(switched === undefined ? {} : { WE_DISK_FLOOR: switched }) };
    let memory = createDiskFloorMemory();
    let nowMs = Date.now();
    const lines = [];
    const at = free => diskFloorAdmission({ env, memory, read: () => free,
      settings: options => loadDiskFloorSettings({ ...options, ambient: {} }),
      nowMs: (nowMs += DISK_READ_FAILED_CACHE_MS + 1000), log: line => lines.push(line) });
    if (state === 'unsaved') {
      host({ settings: () => ({ ...ON, minFreeGib: 10, resumeFreeGib: 15 }) }).at(80);
      fixtureIo.full = true;
    }
    expect(at(80)).toMatchObject({ admit: false, enabled: true, freeGib: 80 });
    if (state === 'restarted') memory = createDiskFloorMemory();
    writeFileSync(prefs, '{bad json');
    expect(at(80)).toMatchObject({ admit: false, enabled: true, freeGib: 80 });
    expect(memory.state).toMatchObject({ ...thresholds, low: true, held: true });
    expect(lines.join('\n')).toMatch(/settings unreadable .*keeping the last known floor 100\/105/);
    expect(at(104).admit).toBe(false);
    fixtureIo.full = false;
    expect(at(105).admit).toBe(true);
    expect(JSON.parse(readFileSync(join(dir, 'disk-floor.json'), 'utf8'))).toMatchObject({ ...thresholds, held: false });
    // A successful settings read can replace the retained thresholds.
    writeFileSync(prefs, JSON.stringify({ diskFloor: { enabled: true, minFreeGib: 110, resumeFreeGib: 115 } }));
    expect(at(105).admit).toBe(false);
    expect(memory.state).toMatchObject({ minFreeGib: 110, resumeFreeGib: 115 });
  });
  it.each(['off', '  FALSE ', '0'])('an explicit %s switch bypasses unreadable settings without changing saved thresholds', switched => {
    const h = host({ settings: () => ({ ...ON, minFreeGib: 100, resumeFreeGib: 105 }) });
    h.at(80);
    const before = h.state();
    writeFileSync(join(dir, 'prefs.json'), '{bad json');
    const read = vi.fn();
    expect(diskFloorAdmission({ env: { WE_DISK_FLOOR_STATE_DIR: dir, WE_DISK_FLOOR: switched }, read,
      settings: options => loadDiskFloorSettings({ ...options, ambient: {} }), memory: createDiskFloorMemory() }))
      .toMatchObject({ admit: true, enabled: false });
    expect(read).not.toHaveBeenCalled();
    expect(h.state()).toEqual(before);
  });
  it.each([
    ['absent', false], ['stale', false], ['absent', true], ['stale', true],
  ])('unreadable settings retain the unsaved in-memory floor over %s disk state after ENOSPC (throws=%s)', (saved, throws) => {
    if (saved === 'stale') host({ settings: () => ({ ...ON, minFreeGib: 10, resumeFreeGib: 15 }) }).at(80);
    const memory = createDiskFloorMemory();
    let broken = false;
    const h = host({ memory, settings: () => {
      if (broken && throws) throw Error('prefs: bad json');
      if (broken) return { ...ON, enabled: false, errors: ['prefs: bad json'] };
      return ON;
    } });
    fixtureIo.full = true;
    expect(h.at(1)).toMatchObject({ admit: false, enabled: true });
    expect(memory.unsaved).toBe(true);
    broken = true;
    expect(h.at(1)).toMatchObject({ admit: false, enabled: true });
    expect(h.at(62)).toMatchObject({ admit: false, enabled: true });
    expect(memory.state).toMatchObject({ minFreeGib: 60, resumeFreeGib: 65, low: true });
    expect(h.lines.join('\n')).toMatch(/settings unreadable .*keeping the last known floor 60\/65/);
    fixtureIo.full = false;
    expect(h.at(65)).toMatchObject({ admit: true, enabled: true });
    expect(memory.unsaved).toBe(false);
    expect(h.state()).toMatchObject({ minFreeGib: 60, resumeFreeGib: 65, held: false });
  });
  it('switching the floor off on purpose ends the hold and removes the old state', () => {
    host().at(59);
    const h = host({ settings: () => ({ ...ON, enabled: false }) });
    expect(h.at(59)).toMatchObject({ admit: true, enabled: false });
    expect(existsSync(join(dir, 'disk-floor.json'))).toBe(false);
  });
  it('a successful settings disable clears unsaved memory before a later settings error', () => {
    const memory = createDiskFloorMemory();
    let settings = ON;
    const h = host({ memory, settings: () => settings });
    fixtureIo.full = true;
    expect(h.at(1).admit).toBe(false);
    expect(memory.unsaved).toBe(true);
    expect(diskFloorAdmission({ env: { WE_DISK_FLOOR_STATE_DIR: dir, WE_DISK_FLOOR: 'off' },
      memory, settings: () => ({ ...ON, enabled: false, errors: ['prefs unreadable'] }) }))
      .toMatchObject({ admit: true, enabled: false });
    expect(memory.unsaved).toBe(true); // An environment override leaves the host's state alone.
    settings = { ...ON, enabled: false };
    expect(h.at(1)).toMatchObject({ admit: true, enabled: false });
    expect(memory.state).toBeNull();
    expect(memory.unsaved).toBe(false);
    settings = { ...settings, errors: ['prefs unreadable'] };
    expect(h.at(1)).toMatchObject({ admit: true, enabled: false });
  });
});

it('importing the module never looks up the caller\'s first argument', () => {
  const code = `await import(${JSON.stringify(pathToFileURL(join(REPO, 'scripts/lib/disk-floor.mjs')).href)}); console.log('ok')`;
  expect(execFileSync(process.execPath, ['--input-type=module', '-e', code, 'someword'], {
    cwd: dir, env: { HOME: dir, TMPDIR: dir, PATH: process.env.PATH, WE_PLATFORM_PREFERENCES_FILE: join(dir, 'prefs.json') },
    timeout: 5000, maxBuffer: 64 * 1024, encoding: 'utf8',
  })).toBe('ok\n');
});

describe('the dry look', () => {
  it('shows the reading, the settings and the answer, and writes nothing', () => {
    const at = (gib) => () => ({ bavail: gib * 1024 ** 2, bsize: 1024 });
    const look = (enabled, df) => diskFloorReport({ env: { WE_DISK_FLOOR_STATE_DIR: dir }, settings: () => ({ ...ON, enabled }), df });
    expect(look(false, at(59))).toMatchObject({ floor: 'OFF', newStarts: expect.stringMatching(/^allowed .*would wait/), freeGib: 59, savedState: null });
    expect(look(true, at(61))).toMatchObject({ floor: 'ON', newStarts: 'allowed' });
    const broken = () => { throw Error('EIO'); };
    expect(look(true, broken)).toMatchObject({ newStarts: 'wait', freeGib: null, readError: 'EIO' });
    expect(existsSync(join(dir, 'disk-floor.json'))).toBe(false);
  });
});

describe('every admission point asks it', () => {
  const refusal = { admit: false, kind: 'host-load', signal: 'disk-floor', why: held.why };
  it('builds and the main-red heal: gateHost refuses on an otherwise idle host', () => {
    expect(gateHost({ kind: 'build', env: {}, ...idle }).admit).toBe(true);
    expect(gateHost({ kind: 'build', env: {}, ...idle, diskFloor: diskHeld })).toEqual(refusal);
  });
  it('fixes, light prepares and runner builds: cutoverDecision refuses in enforce AND in shadow mode, before the shared decision', () => {
    const admitFn = vi.fn(() => ({ verdict: 'admit', reason: 'quiet' }));
    for (const mode of ['enforce', 'shadow']) {
      expect(cutoverDecision({ gate: 'g', kind: 'fix', mode, env: {}, admitFn, shadow: () => undefined, log: () => {}, diskFloor: diskHeld }))
        .toMatchObject({ ...refusal, decidedBy: 'admit', admission: { verdict: 'hold' } });
    }
    expect(admitFn).not.toHaveBeenCalled();
    expect(cutoverDecision({ gate: 'g', kind: 'fix', env: {}, admitFn, shadow: () => undefined, log: () => {} }).admit).toBe(true);
    // Exercise the default gateLaunch wiring with a cached, injected floor reading.
    const env = { WE_DISK_FLOOR: 'on', WE_DISK_FLOOR_MIN_FREE_GIB: '1000000000', WE_DISK_FLOOR_STATE_DIR: dir };
    diskFloorAdmission({ env, read: () => 59, log: () => {} });
    expect(gateLaunch({ kind: 'fix', env, ...idle, log: () => {}, nowMs: Date.now(),
      settings: { cutover: 'shadow' } })).toMatchObject({ admit: false, signal: 'disk-floor' });
  });
  it('a full fixer cap does not hide the floor: red-main work may pass the cap, never the disk', () => {
    const claims = () => Array.from({ length: 50 }, (_, i) => ({ meta: { kind: 'fix', pr: i } }));
    expect(createDispatchThrottle({ listClaims: claims, env: {}, ...idle }).tryAdmit('ci-heal').kind).toBe('fix-cap');
    expect(createDispatchThrottle({ listClaims: claims, env: {}, ...idle, diskFloor: diskHeld }).tryAdmit('ci-heal')).toMatchObject(refusal);
    expect(createResourceFixThrottle({ listClaims: claims, env: {}, sendBackReservedSlots: 0,
      settings: { cutover: 'shadow', fixCap: { floor: 2 } }, log: () => {}, diskFloor: diskHeld }).tryAdmit('fix')).toMatchObject(refusal);
  });
});

describe('what must go on', () => {
  it('housekeeping admission (lane cleanup frees space) does not ask the floor', () => {
    const env = { WE_DISK_FLOOR: 'on', WE_DISK_FLOOR_MIN_FREE_GIB: '1000000000', WE_DISK_FLOOR_STATE_DIR: dir };
    expect(hostLoadAdmission({ env, interactive: false, log: () => {},
      policy: { settings: { host: { maxLoadPerCore: 2, minMemoryHeadroomMb: 2048 } }, sources: {} },
      load: () => [0], cores: () => 4, memory: () => 8000,
    }).admitted).toBe(true);
    expect(existsSync(join(dir, 'disk-floor.json'))).toBe(false);
  });
  it('the merge path never asks it: accepted PRs still merge', () => {
    const sources = { 'scripts/merge-ai-prs.mjs': mergeSource, 'scripts/pr-land.mjs': landSource };
    for (const [file, source] of Object.entries(sources)) {
      mkdirSync(dirname(join(dir, file)), { recursive: true });
      writeFileSync(join(dir, file), source);
    }
    for (const file of Object.keys(sources)) {
      expect(readFileSync(join(dir, file), 'utf8')).not.toMatch(/disk-floor|resource-gate|dispatch-throttle|gateHost|gateLaunch/);
    }
  });
});

describe('the health watch reports a hold above the old 30 GiB warning', () => {
  it('opens on a held floor at 59 GiB and on an unreadable disk, stays quiet otherwise', () => {
    const probe = (admission, statfs) => probeDiskSpace({ statfs, floor: true, admission });
    const at = (gib) => () => ({ bavail: gib * 1024 ** 2, bsize: 1024 });
    const [low] = diskSmell.evaluate({ diskSpace: probe(diskHeld, at(59)) });
    expect(low).toMatchObject({ breach: true, measure: { freeGb: 59, floorHeld: true }, summary: expect.stringMatching(/No new review, fix, verify run or build starts/) });
    const again = vi.fn();
    const [blind] = diskSmell.evaluate({ diskSpace: probe(() => ({ ...held, unreadable: true, why: 'disk-floor: free space unreadable' }), again) });
    expect(again).not.toHaveBeenCalled(); // a hung volume must not freeze the watch
    expect(blind).toMatchObject({ breach: true, measure: { freeGb: null, floorUnreadable: true } });
    expect(diskSmell.evaluate({ diskSpace: probe(() => ({ admit: true, enabled: true }), at(61)) })[0].breach).toBe(false);
    // A CI or test process says nothing about the floor.
    expect(probe(() => ({ admit: true, enabled: false, ignored: true }), at(59))).toEqual({ freeGb: 59 });
  });
  it('a floor that is off on a host that runs the watch opens its own finding, with plenty of space too, and closes once it is on', () => {
    const find = (enabled) => diskSmell.evaluate({ diskSpace: probeDiskSpace({ floor: true, statfs: () => ({ bavail: 200 * 1024 ** 2, bsize: 1024 }),
      admission: () => ({ admit: true, enabled, why: 'not switched on in its settings' }) }) }).map((r) => [r.subject, r.breach]);
    expect(find(false)).toEqual([['data-volume', false], ['disk-floor', true]]);
    expect(find(true)).toEqual([['data-volume', false], ['disk-floor', false]]);
    const [, off] = diskSmell.evaluate({ diskSpace: { freeGb: 200, floor: { held: false, off: true, why: 'settings unreadable: x' } } });
    expect(off).toMatchObject({ summary: expect.stringMatching(/OFF on this host \(settings unreadable: x\)/), escalation: { status: 'needs-you' } });
  });
});
