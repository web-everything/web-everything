// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { chmodSync, constants, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { assignByTime, balanceRatio, predictedBalance, staleRatio, median, ambiguousFilters, timingsFromReports, parseShardArg, listUnitTestFiles, listTestFiles, loadTimings, assertTimingKeys, formatUpdatedTimings, REPO_ROOT } from '../shard-assign.mjs';
import * as planner from '../shard-assign.mjs';

beforeEach(() => {
  vi.stubEnv('GITHUB_ACTIONS', 'true');
  vi.stubEnv('GITHUB_WORKFLOW', 'Refresh CI test timings');
});
afterEach(() => vi.unstubAllEnvs());

describe('shard-assign — balance by measured time (card 11)', () => {
  const files = ['a', 'b', 'c', 'd', 'e', 'f'];
  const timings = { a: 60, b: 30, c: 30, d: 20, e: 10, f: 10 };

  it('puts every file in exactly one shard', () => {
    const shards = assignByTime(files, timings, 3);
    const flat = shards.flat();
    expect(flat.sort()).toEqual([...files].sort());
  });

  it('keeps shard loads within the heaviest single file of each other', () => {
    const shards = assignByTime(files, timings, 3);
    const loads = shards.map((s) => s.reduce((n, f) => n + timings[f], 0));
    expect(Math.max(...loads) - Math.min(...loads)).toBeLessThanOrEqual(Math.max(...Object.values(timings)));
    expect(Math.max(...loads)).toBe(60); // 160 total / 3 shards, the 60s file alone is the floor
  });

  it('is deterministic and independent of input order', () => {
    expect(assignByTime([...files].reverse(), timings, 3)).toEqual(assignByTime(files, timings, 3));
  });

  it('assigns an unknown file exactly once using its suite median', () => {
    const timings = { a: 9, b: 5, c: 1 };
    const files = ['a', 'b', 'c', 'new'];
    const shards = assignByTime(files, timings, 2);
    expect(median(Object.values(timings))).toBe(5);
    expect(shards).toEqual([['a', 'c'], ['b', 'new']]);
    expect(shards).toEqual(assignByTime(files, { ...timings, new: 5 }, 2));
    expect(shards.flat().filter(file => file === 'new')).toHaveLength(1);
    expect(shards.flat().sort()).toEqual([...files].sort());
  });

  it('more shards than files leaves extra shards empty, not erroring', () => {
    expect(assignByTime(['a'], { a: 1 }, 3).filter((s) => s.length === 0).length).toBe(2);
  });

  it('rejects a bad shard count', () => {
    expect(() => assignByTime(files, timings, 0)).toThrow();
  });
});

describe('shard-assign — vitest substring-filter guard', () => {
  it('flags a filter that is a substring of another test path', () => {
    expect(ambiguousFilters(['x/a.test.ts'], ['x/a.test.ts', 'x/a.test.tsx'])).toEqual([['x/a.test.ts', 'x/a.test.tsx']]);
    expect(ambiguousFilters(['x/a.test.ts'], ['x/a.test.ts', 'x/b.test.ts'])).toEqual([]);
  });
});

describe('shard-assign — timings from vitest json reports', () => {
  it('rejects report filenames outside the checkout instead of storing parent-traversing keys', () => {
    const report = { testResults: [{ name: '/other-checkout/a.test.mjs', startTime: 0, endTime: 1000 }] };
    expect(() => timingsFromReports([report], '/repo')).toThrow(/repository-relative/);
  });

  it.each(['/absolute.test.mjs', '../outside.test.mjs', 'a/../../outside.test.mjs', 'C:/checkout/a.test.mjs', 'a\\b.test.mjs'])('rejects nonportable persisted timing key %s in the shared standards guard and writer', (key) => {
    const unit = { [key]: 1 };
    expect(() => assertTimingKeys({ unit })).toThrow(/repository-relative/);
    expect(() => formatUpdatedTimings({ unit: {}, soak: {} }, 'unit', unit)).toThrow(/repository-relative/);
    expect(() => assertTimingKeys({ soak: unit })).toThrow(/repository-relative/);
    expect(() => assertTimingKeys({ integration: unit })).toThrow(/repository-relative/);
  });

  it('maps absolute names to repo-relative seconds, keeping the largest sample', () => {
    const root = '/repo';
    const r1 = { testResults: [{ name: '/repo/a/x.test.mjs', startTime: 0, endTime: 2500 }] };
    const r2 = { testResults: [{ name: '/repo/a/x.test.mjs', startTime: 0, endTime: 1000 }, { name: '/repo/b.test.ts', startTime: 10, endTime: 510 }] };
    expect(timingsFromReports([r1, r2], root)).toEqual({ 'a/x.test.mjs': 2.5, 'b.test.ts': 0.5 });
  });

  it('parses --shard=i/N and rejects a bad index', () => {
    expect(parseShardArg(['--shard=2/4'])).toEqual({ shard: 2, total: 4 });
    expect(() => parseShardArg(['--shard=5/4'])).toThrow();
  });
});


describe('shard-assign — persisted unit timing freshness', () => {
  it('committed unit timing keys match tests discovered in a blocking suite', async () => {
    // A test may move to integration before the bot refresh drops its old unit timing.
    // Require actual suite discovery: deleted files and files excluded from both still fail.
    const files = new Set([
      ...await listUnitTestFiles(),
      ...await listTestFiles(REPO_ROOT, 'vitest.integration.config.ts'),
    ]);
    const unit = loadTimings().unit;
    expect(Object.keys(unit).filter(file => !files.has(file))).toEqual([]);
  }, 30_000);

  it('discovers migrated integration tests but rejects deleted or unassigned timing keys', async () => {
    const root = mkdtempSync(join(tmpdir(), 'shard-migration-'));
    try {
      mkdirSync(join(root, 'tests'));
      symlinkSync(join(REPO_ROOT, 'node_modules'), join(root, 'node_modules'), 'dir');
      for (const file of ['unit', 'moved', 'unassigned']) {
        writeFileSync(join(root, 'tests', `${file}.test.mjs`), 'throw new Error("discovery must not execute tests");\n');
      }
      writeFileSync(join(root, 'vitest.config.ts'), 'export default { test: { include: ["tests/*.test.mjs"], exclude: ["tests/moved.test.mjs", "tests/unassigned.test.mjs"] } };\n');
      writeFileSync(join(root, 'vitest.integration.config.ts'), 'export default { test: { include: ["tests/*.test.mjs"], exclude: ["tests/unit.test.mjs", "tests/unassigned.test.mjs"] } };\n');
      const unit = await listUnitTestFiles(root);
      const integration = await listTestFiles(root, 'vitest.integration.config.ts');
      expect(unit).toEqual(['tests/unit.test.mjs']);
      expect(integration).toEqual(['tests/moved.test.mjs']);
      const files = new Set([...unit, ...integration]);
      const timings = { 'tests/unit.test.mjs': 1, 'tests/moved.test.mjs': 2, 'tests/deleted.test.mjs': 3, 'tests/unassigned.test.mjs': 4 };
      expect(Object.keys(timings).filter(file => !files.has(file))).toEqual(['tests/deleted.test.mjs', 'tests/unassigned.test.mjs']);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, 30_000);

  it('discovery preserves include/exclude rules without executing tests, setupFiles or globalSetup', async () => {
    const root = mkdtempSync(join(tmpdir(), 'shard-discovery-'));
    try {
      const sentinels = join(root, 'sentinels');
      mkdirSync(sentinels);
      const touch = (name) => `import { writeFileSync } from 'node:fs';\nwriteFileSync(${JSON.stringify(join(sentinels, name))}, '');\n`;
      for (const dir of ['tests/deep', 'tests/skip', 'other']) mkdirSync(join(root, dir), { recursive: true });
      for (const [file, name] of [['tests/a.test.mjs', 'a'], ['tests/deep/b.test.mjs', 'b'], ['tests/skip/c.test.mjs', 'c'], ['other/d.test.mjs', 'd'], ['tests/helper.mjs', 'helper']]) {
        writeFileSync(join(root, file), touch(name));
      }
      writeFileSync(join(root, 'setup.mjs'), touch('setup'));
      writeFileSync(join(root, 'global.mjs'), `${touch('global')}export default () => {};\n`);
      writeFileSync(join(root, 'vitest.config.ts'), `export default { test: ${JSON.stringify({
        include: ['tests/**/*.test.mjs'], exclude: ['tests/skip/**'], setupFiles: ['./setup.mjs'], globalSetup: ['./global.mjs'],
      })} };\n`);
      symlinkSync(join(REPO_ROOT, 'node_modules'), join(root, 'node_modules'), 'dir');
      expect(await listUnitTestFiles(root)).toEqual(['tests/a.test.mjs', 'tests/deep/b.test.mjs']);
      expect(readdirSync(sentinels)).toEqual([]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, 30_000);
});


describe('integration timing persistence', () => {
  it.each(['unit', 'soak', 'integration'])('updating %s round-trips all three sections', (suite) => {
    const dir = mkdtempSync(join(tmpdir(), 'timing-roundtrip-'));
    try {
      const file = join(dir, 'timings.json');
      const original = { unit: { 'u.test.mjs': 1 }, soak: { 's.test.mjs': 2 }, integration: { 'i.test.mjs': 3 } };
      writeFileSync(file, formatUpdatedTimings(original, suite, { 'new.test.mjs': 4 }));
      expect(loadTimings(file)).toEqual({ ...original, [suite]: { 'new.test.mjs': 4 } });
      expect(loadTimings(join(dir, 'missing'))).toEqual({ unit: {}, soak: {}, integration: {} });
      writeFileSync(file, JSON.stringify({ unit: original.unit, soak: original.soak }));
      expect(loadTimings(file).integration).toEqual({}); // persisted pre-TT1 format
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('CLI --update --suite=integration writes timings and refuses assignment or an empty update', () => {
    const dir = mkdtempSync(join(tmpdir(), 'integration-update-'));
    try {
      const script = join(dir, 'shard-assign.mjs');
      const file = join(dir, 'test-timings.json');
      const report = join(dir, 'report.json');
      writeFileSync(script, readFileSync(new URL('../shard-assign.mjs', import.meta.url)));
      const original = { unit: { 'u.test.mjs': 1 }, soak: { 's.test.mjs': 2 }, integration: {} };
      writeFileSync(file, JSON.stringify(original));
      // The copied CLI resolves its root two directories above its location.
      writeFileSync(report, JSON.stringify({ testResults: [{ name: join(dir, 'i.test.mjs'), startTime: 0, endTime: 2500 }] }));
      for (const env of [
        { GITHUB_ACTIONS: 'false', GITHUB_WORKFLOW: 'Refresh CI test timings' },
        { GITHUB_ACTIONS: 'true', GITHUB_WORKFLOW: 'CI' },
        { GITHUB_ACTIONS: '', GITHUB_WORKFLOW: '' },
      ]) {
        const denied = spawnSync(process.execPath, [script, '--suite=integration', `--update=${report}`], {
          env: { ...process.env, ...env }, encoding: 'utf8', timeout: 5000,
        });
        expect(denied.status).toBe(2);
        expect(denied.stderr).toMatch(/bot owns.*test-timings.json.*ci-timings-refresh/);
        expect(loadTimings(file)).toEqual(original);
      }
      execFileSync(process.execPath, [script, '--suite=integration', `--update=${report}`], { timeout: 5000 });
      const updated = loadTimings(file);
      expect(updated.unit).toEqual(original.unit);
      expect(updated.soak).toEqual(original.soak);
      expect(Object.values(updated.integration)).toEqual([2.5]);
      for (const args of [[], ['--shard=1/2'], [`--update=${report}`, '--shard=1/2'], ['--update='], [`--update=${report}`, '--group=covered']]) {
        const result = spawnSync(process.execPath, [script, '--suite=integration', ...args], { encoding: 'utf8', timeout: 5000 });
        expect(result.status).toBe(2);
        expect(result.stderr).toMatch(/requires|forbids/);
      }
      expect(loadTimings(file)).toEqual(updated);
      writeFileSync(report, JSON.stringify({ testResults: [{ name: join(dir, 'i.test.mjs'), startTime: 5, endTime: 1 }] }));
      expect(spawnSync(process.execPath, [script, '--suite=integration', `--update=${report}`], { encoding: 'utf8', timeout: 5000 }).status).toBe(2);
      writeFileSync(report, '{}');
      const empty = spawnSync(process.execPath, [script, '--suite=integration', `--update=${report}`], { encoding: 'utf8', timeout: 5000 });
      expect(empty.status).toBe(2);
      expect(empty.stderr).toMatch(/refusing to overwrite/);
      expect(loadTimings(file)).toEqual(updated);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});

describe('shard balance metrics', () => {
  it('computes max/mean with median fallback for missing timings', () => {
    expect(balanceRatio([['a', 'missing'], ['b']], { a: 6, b: 2 })).toBeCloseTo(10 / 6);
    expect(() => balanceRatio([[], []], {})).toThrow(/positive shard loads/);
  });

  it('balances skewed synthetic timings within 1.2 using LPT', () => {
    const timings = { a: 100, b: 50, c: 40, d: 30, e: 20, f: 10, g: 10, h: 10 };
    expect(predictedBalance(Object.keys(timings), timings, 3)).toBeLessThanOrEqual(1.2);
  });

  it('detects drift in the old assignment while a fresh assignment stays balanced', () => {
    const old = { a: 1, b: 1, c: 1, d: 1 };
    const fresh = { a: 10, b: 1, c: 10, d: 1 };
    expect(staleRatio(Object.keys(old), old, fresh, 2)).toBeCloseTo(20 / 11);
    expect(predictedBalance(Object.keys(old), fresh, 2)).toBe(1);
  });

  it('refuses a balance check whose assignment leaves a shard empty', () => {
    const timings = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`t${i}`, 1]));
    expect(() => predictedBalance(Object.keys(timings), timings, 9)).toThrow(/empty/);
  });

  it('refuses a balance check with negative timings', () => {
    expect(() => predictedBalance(['a', 'b'], { a: 1, b: -1 }, 2)).toThrow(/negative/);
  });

  it('refuses a balance check without measurements', () => {
    expect(() => predictedBalance(['a', 'b'], {}, 2)).toThrow(/measured timings/);
  });

  it('refuses a balance check when any file is unmeasured, and passes a fully measured skewed set under 1.2', () => {
    expect(() => predictedBalance(['a', 'b', 'c'], { a: 1, b: 1 }, 2)).toThrow(/measured timings/);
    const timings = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`t${i}`, i % 7 === 0 ? 90 : 1 + (i % 5)]));
    expect(predictedBalance(Object.keys(timings), timings, 9)).toBeLessThanOrEqual(1.2);
  });
});

describe('opt-in cached timings', () => {
  const limit = 2097152;
  const inventory = Array.from({ length: 10 }, (_, i) => `tests/f${i}.test.mjs`);
  const seedDoc = { unit: Object.fromEntries(inventory.map((f, i) => [f, i === 0 ? 10 : 1])), soak: {}, integration: {} };
  const cacheDoc = { unit: Object.fromEntries(inventory.map((f, i) => [f, i === 9 ? 50 : 1])) };
  const keys = ['', '/abs.test.mjs', 'C:/x.test.mjs', 'a//b.test.mjs', 'a/b/', 'a/../b.test.mjs', './a.test.mjs', 'a/./b.test.mjs', 'a\\b.test.mjs', `a${String.fromCharCode(0)}b.test.mjs`];
  const digest = bytes => createHash('sha256').update(bytes).digest('hex').slice(0, 12);
  let root, script, seedPath, cachePath;
  const bytes = doc => typeof doc === 'string' ? doc : JSON.stringify(doc);
  const snapshot = dir => Object.fromEntries(readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name)).map(entry =>
    [entry.name, entry.isDirectory() ? snapshot(join(dir, entry.name)) : readFileSync(join(dir, entry.name)).toString('base64')]));
  const writeCache = doc => writeFileSync(cachePath, bytes(doc));
  const writeSeed = doc => writeFileSync(seedPath, bytes(doc));
  const select = (options = {}) => planner.selectTimings({ cachePath, seedPath, inventory, ...options });
  const cli = (args = [], { flag = true, snapshotFiles = true, preload } = {}) => {
    const before = snapshotFiles ? snapshot(root) : null;
    const result = spawnSync(process.execPath, [...(preload ? ['--import', preload] : []), script, ...args, ...(flag ? [`--timings-cache=${cachePath}`] : [])], {
      cwd: root, env: { PATH: '', TMPDIR: root, GITHUB_ACTIONS: 'true', GITHUB_WORKFLOW: 'Refresh CI test timings' },
      encoding: 'utf8', timeout: 10_000, maxBuffer: 1024 * 1024,
    });
    expect(result.error).toBeUndefined();
    if (snapshotFiles) expect(snapshot(root)).toEqual(before);
    if (flag) {
      expect(result.stderr.trim().split('\n')).toHaveLength(1);
      expect(result.stderr).toMatch(/^timings: /);
      expect(result.stdout).not.toContain('timings:');
      if (!args.some(a => a.startsWith('--update='))) {
        for (const file of result.stdout.trim().split('\n').filter(Boolean)) expect(inventory).toContain(file);
      }
    } else expect(result.stderr).not.toContain('timings:');
    return result;
  };
  const plan = (args = [], options) => cli(['--suite=unit', '--shard=1/2', ...args], options);
  const line = (source, reason, seed, hash = 'none') => `timings: source=${source} reason=${reason} seed=${seed} sha256=${hash}\n`;
  const expectSelection = (result, source, reason, seed, selectedBytes) => {
    expect(result).toMatchObject({ source, reason, seed, sha256: selectedBytes === undefined ? 'none' : digest(selectedBytes) });
  };

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'timings-cache-'));
    const ci = join(root, 'scripts', 'ci');
    mkdirSync(ci, { recursive: true });
    script = join(ci, 'shard-assign.mjs');
    seedPath = join(ci, 'test-timings.json');
    cachePath = join(root, 'cache.json');
    // Copy the CLI under test; all discovery, classification and soak dependencies are fixture modules.
    writeFileSync(script, readFileSync(new URL('../shard-assign.mjs', import.meta.url)));
    writeFileSync(join(root, 'inventory.json'), JSON.stringify(inventory));
    const vitest = join(root, 'node_modules', 'vitest');
    mkdirSync(vitest, { recursive: true });
    writeFileSync(join(vitest, 'package.json'), JSON.stringify({ type: 'module', exports: { './node': './node.mjs' } }));
    writeFileSync(join(vitest, 'node.mjs'), `import { readFileSync } from 'node:fs'; import { join } from 'node:path';
export async function createVitest(_mode, options) { return { globTestFiles: async () => JSON.parse(readFileSync(join(options.dir, 'inventory.json'))).map(f => [null, join(options.dir, f)]), close: async () => {} }; }`);
    writeFileSync(join(ci, 'coverage-reach.mjs'), 'export async function classifyTests(files) { return { covered: files.slice(0, 6), nocov: files.slice(6) }; }');
    mkdirSync(join(root, 'scripts', 'conveyor', 'soak'), { recursive: true });
    writeFileSync(join(root, 'scripts', 'conveyor', 'soak', 'shard-files.mjs'), `export function shardFiles() { return [${JSON.stringify(inventory[9])}]; }`);
    writeSeed(seedDoc);
    writeCache(cacheDoc);
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  describe('audit regressions', () => {
    it.each([
      ['parse', '{'],
      ['shape', { ...seedDoc, unit: { '../outside.test.mjs': 1 } }],
      ['unreadable', null],
      ['size', ' '.repeat(limit + 1)],
    ])('audit R1 invalid or unreadable seed refuses planning: %s', (reason, doc) => {
      rmSync(cachePath);
      if (doc === null) {
        rmSync(seedPath);
        mkdirSync(seedPath);
      } else writeSeed(doc);
      const result = plan();
      expect(result.status).toBe(2);
      expect(result.stdout).toBe('');
      expect(result.stderr).toBe(`timings: error=seed-${reason}; repair the committed seed before planning\n`);
      expect(() => select()).toThrow(`timings: error=seed-${reason}`);
    });

    it('audit R2 all-zero cache leaves no shard empty in the actual CLI plan', () => {
      writeCache({ unit: Object.fromEntries(inventory.map(file => [file, 0])) });
      for (const group of ['', 'covered', 'nocov']) {
        const args = ['--suite=unit', ...(group ? [`--group=${group}`] : [])];
        expect(cli([...args, '--balance', '--total=3', '--max-ratio=3'], { flag: false }).status).toBe(0);
        const results = [1, 2, 3].map(shard => cli([...args, `--shard=${shard}/3`]));
        expect(results.map(result => result.status)).toEqual([0, 0, 0]);
        const shards = results.map(result => result.stdout.trim().split('\n').filter(Boolean));
        expect(shards.every(shard => shard.length > 0)).toBe(true);
        const files = group === 'covered' ? inventory.slice(0, 6) : group === 'nocov' ? inventory.slice(6) : inventory;
        expect(shards.flat().sort()).toEqual(files);
        expect(shards).toEqual(assignByTime(files, seedDoc.unit, 3));
        for (const result of results) expect(result.stderr).toBe(line('seed', 'empty-shard', 'ok', digest(bytes(seedDoc))));
      }
    });

    it('audit R3 cache cannot add avoidable empty shards when shards outnumber files', () => {
      const zeroDoc = { unit: Object.fromEntries(inventory.map(file => [file, 0])) };
      writeCache(zeroDoc);
      for (const [group, files] of [['', inventory], ['covered', inventory.slice(0, 6)], ['nocov', inventory.slice(6)]]) {
        const total = files.length + 1;
        expect(assignByTime(files, zeroDoc.unit, total).filter(shard => shard.length)).toHaveLength(1);
        const expected = assignByTime(files, seedDoc.unit, total);
        expect(expected.filter(shard => shard.length)).toHaveLength(files.length);
        expectSelection(select({ files, total }), 'seed', 'empty-shard', 'ok', bytes(seedDoc));
        const results = Array.from({ length: total }, (_, i) => cli([
          '--suite=unit', ...(group ? [`--group=${group}`] : []), `--shard=${i + 1}/${total}`,
        ]));
        for (const result of results) expect(result).toMatchObject({
          status: 0, stderr: line('seed', 'empty-shard', 'ok', digest(bytes(seedDoc))),
        });
        const shards = results.map(result => result.stdout.trim().split('\n').filter(Boolean));
        expect(shards).toEqual(expected);
        expect(shards.filter(shard => shard.length)).toHaveLength(files.length);
        expect(shards.flat().sort()).toEqual(files);
      }
    });
  });

  describe('existing-behavior', () => {
    it('T9 no flag: stdout unchanged and no timings line', () => {
      // Recorded on the unchanged CLI with this exact fixture inventory and seed.
      for (const [args, stdout] of [
        [[], 'tests/f0.test.mjs\n'],
        [['--group=covered'], 'tests/f0.test.mjs\n'],
        [['--group=nocov'], 'tests/f6.test.mjs\ntests/f8.test.mjs\n'],
      ]) {
        const result = plan(args, { flag: false });
        expect(result).toMatchObject({ status: 0, stdout, stderr: '' });
      }
    });

    it('T21 no flag: update, balance and soak modes unchanged', () => {
      expect(cli(['--suite=unit', '--balance', '--total=2'], { flag: false })).toMatchObject({ status: 0, stdout: 'predicted slowest/average 1.05\n', stderr: '' });
      expect(cli(['--suite=soak', '--shard=1/2'], { flag: false })).toMatchObject({ status: 0, stdout: 'tests/f9.test.mjs\n', stderr: '' });
      const report = join(root, 'report.json');
      writeFileSync(report, JSON.stringify({ testResults: [{ name: join(root, inventory[0]), startTime: 0, endTime: 1000 }] }));
      expect(cli(['--suite=unit', `--update=${report}`], { flag: false, snapshotFiles: false })).toMatchObject({ status: 0, stdout: 'updated unit: 1 files\n', stderr: '' });
      expect(loadTimings(seedPath)).toEqual({ ...seedDoc, unit: { [inventory[0]]: 1 } });
    });
  });

  describe('new-flag', () => {
    it.each([
      ['parse', '{'],
      ['shape', { ...seedDoc, unit: { '../outside.test.mjs': 1 } }],
      ['unreadable', null],
      ['size', ' '.repeat(limit + 1)],
    ])('T26(b) bad seed refuses planning before opening a valid cache: %s', (reason, doc) => {
      if (doc === null) {
        rmSync(seedPath);
        mkdirSync(seedPath);
      } else writeSeed(doc);
      const message = `timings: error=seed-${reason}; repair the committed seed before planning`;
      expect(plan()).toMatchObject({ status: 2, stdout: '', stderr: `${message}\n` });
      const open = vi.fn(openSync);
      expect(() => select({ io: { open } })).toThrow(message);
      expect(open.mock.calls.map(([file]) => file)).toEqual([seedPath]);
    });

    it.each(['open', 'fstat', 'read'])('T26(b) seed %s failure refuses without opening cache and closes opened descriptors', stage => {
      const io = {
        open: vi.fn(() => { if (stage === 'open') throw new Error('EACCES'); return 7; }),
        fstat: vi.fn(() => { if (stage === 'fstat') throw new Error('EIO'); return { size: 10, isFile: () => true }; }),
        read: vi.fn(() => { throw new Error('EIO'); }),
        close: vi.fn(),
      };
      expect(() => select({ io })).toThrow('timings: error=seed-unreadable; repair the committed seed before planning');
      expect(io.open.mock.calls).toEqual([[seedPath, constants.O_RDONLY | constants.O_NONBLOCK]]);
      expect(io.fstat).toHaveBeenCalledTimes(stage === 'open' ? 0 : 1);
      expect(io.read).toHaveBeenCalledTimes(stage === 'read' ? 1 : 0);
      expect(io.close.mock.calls).toEqual(stage === 'open' ? [] : [[7]]);
    });

    it('T26(b) validates and closes the seed before opening a valid cache', () => {
      const opened = [];
      const closed = [];
      const io = {
        open: vi.fn((file, flags) => {
          expect(flags).toBe(constants.O_RDONLY | constants.O_NONBLOCK);
          if (file === cachePath) expect(closed).toEqual([seedPath]);
          opened.push(file);
          return file;
        }),
        fstat: vi.fn(() => ({ size: 10, isFile: () => true })),
        read: vi.fn((file, buffer, offset) => {
          if (offset) return 0;
          return buffer.write(bytes(file === seedPath ? seedDoc : cacheDoc));
        }),
        close: vi.fn(file => closed.push(file)),
      };
      expectSelection(select({ io }), 'cache', 'ok', 'skipped', bytes(cacheDoc));
      expect(opened).toEqual([seedPath, cachePath]);
      expect(closed).toEqual([seedPath, cachePath]);
      expect(plan()).toMatchObject({ status: 0, stderr: line('cache', 'ok', 'skipped', digest(bytes(cacheDoc))) });
    });

    it('T1 cache used when valid; T10 stdout purity; T11 flag never writes', () => {
      const result = plan();
      expect(result).toMatchObject({ status: 0, stdout: `${inventory[9]}\n`, stderr: line('cache', 'ok', 'skipped', digest(bytes(cacheDoc))) });
    });

    it('missing or corrupt cached timings fall back to committed data then equal weights', () => {
      const baseline = plan([], { flag: false });
      rmSync(cachePath);
      expect(plan()).toMatchObject({ status: 0, stdout: baseline.stdout, stderr: line('seed', 'missing', 'ok', digest(bytes(seedDoc))) });
      writeCache('{');
      expect(plan()).toMatchObject({ status: 0, stdout: baseline.stdout, stderr: line('seed', 'parse', 'ok', digest(bytes(seedDoc))) });
      writeSeed('{');
      expect(plan()).toMatchObject({ status: 2, stdout: '', stderr: 'timings: error=seed-parse; repair the committed seed before planning\n' });
      // Equal weights require an absent seed; corrupt committed data must refuse planning.
      rmSync(seedPath);
      const shards = [1, 2, 3].map(i => cli(['--suite=unit', `--shard=${i}/3`]));
      expect(shards.every(r => r.status === 0 && r.stderr === line('equal', 'parse', 'missing'))).toBe(true);
      expect(shards.map(r => r.stdout.trim().split('\n')).flat().sort()).toEqual(inventory);
      expect(shards.map(r => r.stdout.trim().split('\n'))).toEqual(assignByTime(inventory, {}, 3));
    });

    const malformed = [
      ['top-level array', []], ['top-level null', null], ['string value', { unit: { x: '1' } }],
      ['negative value', { unit: { x: -1 } }], ['infinite value', '{"unit":{"x":1e999}}'],
      ['null unit', { unit: null }], ['array unit', { unit: [] }], ['missing unit', {}],
      ['unknown suite', { ...cacheDoc, extra: {} }], ['non-string metadata', { ...cacheDoc, _doc: 1 }],
      ...['soak', 'integration'].flatMap(suite => [
        [`null ${suite}`, { ...cacheDoc, [suite]: null }], [`array ${suite}`, { ...cacheDoc, [suite]: [] }],
        [`negative ${suite}`, { ...cacheDoc, [suite]: { x: -1 } }],
        ...keys.map((key, i) => [`${suite} key ${i}`, { ...cacheDoc, [suite]: { [key]: 1 } }]),
      ]),
      ...keys.map((key, i) => [`unit key ${i}`, { unit: { ...cacheDoc.unit, [key]: 1 } }]),
    ];
    it.each(malformed)('T4 wrong cache shape falls back to seed: %s', (_name, doc) => {
      writeCache(doc);
      expect(plan()).toMatchObject({ status: 0, stderr: line('seed', 'shape', 'ok', digest(bytes(seedDoc))) });
    });

    it('T4 string metadata and absent optional suites are accepted', () => {
      const doc = { ...cacheDoc, _doc: 'fixture metadata' };
      writeCache(doc);
      expect(plan().stderr).toBe(line('cache', 'ok', 'skipped', digest(bytes(doc))));
    });

    it('T5 size bound: rejects limit + 1 and accepts exactly 2097152 bytes', () => {
      writeCache(bytes(cacheDoc).padEnd(limit + 1));
      expect(plan().stderr).toBe(line('seed', 'size', 'ok', digest(bytes(seedDoc))));
      const exact = bytes(cacheDoc).padEnd(limit);
      writeCache(exact);
      expect(plan().stderr).toBe(line('cache', 'ok', 'skipped', digest(exact)));
    });

    it('T6 coverage boundary: rejects 89%, accepts exactly 90%, ignores stale keys', () => {
      const all = [...inventory, ...Array.from({ length: 90 }, (_, i) => `tests/t${i}.test.mjs`)];
      writeFileSync(join(root, 'inventory.json'), JSON.stringify(all));
      for (const count of [89, 90]) {
        const doc = { unit: Object.fromEntries([...all.slice(0, count), 'stale.test.mjs'].map(f => [f, 1])) };
        writeCache(doc);
        const result = cli(['--suite=unit', '--shard=1/100']);
        expect(result.status).toBe(0);
        expect(result.stderr).toBe(count === 89 ? line('seed', 'coverage', 'ok', digest(bytes(seedDoc))) : line('cache', 'ok', 'skipped', digest(bytes(doc))));
      }
    });

    it('T8 seed copy as cache equals no-flag output over covered 1..9 and nocov 1/1', () => {
      // Nine covered shards need at least nine covered files for cache acceptance.
      writeFileSync(join(root, 'scripts', 'ci', 'coverage-reach.mjs'), 'export async function classifyTests(files) { return { covered: files.slice(0, 9), nocov: files.slice(9) }; }');
      writeCache(readFileSync(seedPath, 'utf8'));
      const flat = [];
      for (const [group, total] of [['covered', 9], ['nocov', 1]]) {
        for (let shard = 1; shard <= total; shard++) {
          const args = ['--suite=unit', `--group=${group}`, `--shard=${shard}/${total}`];
          const baseline = cli(args, { flag: false });
          const result = cli(args);
          expect(result).toMatchObject({ status: baseline.status, stdout: baseline.stdout, stderr: line('cache', 'ok', 'skipped', digest(bytes(seedDoc))) });
          flat.push(...result.stdout.trim().split('\n').filter(Boolean));
        }
      }
      expect(flat.sort()).toEqual(inventory);
    });

    it.skipIf(process.getuid?.() === 0)('T12 unreadable cache (permissions case skipped as root)', () => {
      const before = snapshot(root);
      chmodSync(cachePath, 0o000);
      try { expect(plan([], { snapshotFiles: false }).stderr).toBe(line('seed', 'unreadable', 'ok', digest(bytes(seedDoc)))); }
      finally { chmodSync(cachePath, 0o600); }
      expect(snapshot(root)).toEqual(before);
    });

    it('T13 directory at cache path', () => {
      rmSync(cachePath);
      mkdirSync(cachePath);
      expect(plan().stderr).toBe(line('seed', 'unreadable', 'ok', digest(bytes(seedDoc))));
    });

    const unsupported = [
      [['--update=absent.json'], 'update'], [['--suite=soak'], 'soak'], [['--balance'], 'balance'],
      [['--update=absent.json', '--suite=soak'], 'update'], [['--update=absent.json', '--balance'], 'update'],
      [['--suite=soak', '--balance'], 'soak'], [['--update=absent.json', '--suite=soak', '--balance'], 'update'],
    ];
    it.each(unsupported)('T14/T23 unsupported selectors rejected before I/O: %j', (selectors, mode) => {
      const preload = join(root, 'no-open.mjs');
      writeFileSync(preload, `import fs from 'node:fs'; import { syncBuiltinESMExports } from 'node:module';
fs.openSync = () => { process.exit(91); }; fs.readFileSync = () => { process.exit(92); }; syncBuiltinESMExports();`);
      for (const args of [selectors, [...selectors].reverse()]) {
        const result = cli([...(selectors.includes('--suite=soak') ? [] : ['--suite=unit']), '--shard=1/2', ...args], { preload });
        expect(result).toMatchObject({ status: 2, stdout: '', stderr: `timings: error=unsupported-mode mode=${mode}\n` });
      }
    });

    it('T15 coverage denominator is the complete inventory for both groups and ungrouped', () => {
      for (const [count, start, source, reason] of [[6, 0, 'seed', 'coverage'], [9, 1, 'cache', 'ok']]) {
        const doc = { unit: Object.fromEntries(inventory.slice(start, start + count).map(f => [f, 1])) };
        writeCache(doc);
        for (const args of [[], ['--group=covered'], ['--group=nocov']]) {
          expect(plan(args).stderr).toBe(line(source, reason, source === 'cache' ? 'skipped' : 'ok', digest(bytes(source === 'cache' ? doc : seedDoc))));
        }
      }
    });

    it('T16 missing seed gives deterministic equal weights', () => {
      rmSync(seedPath);
      rmSync(cachePath);
      for (let i = 0; i < 2; i++) expect(plan()).toMatchObject({ status: 0, stdout: `${assignByTime(inventory, {}, 2)[0].join('\n')}\n`, stderr: line('equal', 'missing', 'missing') });
    });

    it('T17 seed coverage is not checked', () => {
      rmSync(cachePath);
      const doc = { unit: Object.fromEntries(inventory.slice(0, 5).map(f => [f, 1])) };
      writeSeed(doc);
      expect(plan()).toMatchObject({ status: 0, stdout: plan([], { flag: false }).stdout, stderr: line('seed', 'missing', 'ok', digest(bytes(doc))) });
    });

    it.each(malformed.filter(([name]) => name.startsWith('unit key') || name.startsWith('negative') || /^(null|array|soak key|integration key)/.test(name)))('T18 malformed seed nested map: %s', (_name, doc) => {
      rmSync(cachePath);
      writeSeed(doc);
      expect(plan()).toMatchObject({ status: 2, stdout: '', stderr: 'timings: error=seed-shape; repair the committed seed before planning\n' });
      expect(() => select()).toThrow('timings: error=seed-shape');
    });

    it('T19 mixed failures and seed digest', () => {
      writeCache(' '.repeat(limit + 1));
      expect(plan().stderr).toBe(line('seed', 'size', 'ok', digest(bytes(seedDoc))));
      rmSync(cachePath);
      writeSeed('{');
      expect(plan()).toMatchObject({ status: 2, stdout: '', stderr: 'timings: error=seed-parse; repair the committed seed before planning\n' });
    });

    it.each(['growth', 'read-error', 'fifo', 'fstat-error', 'success', 'close-error', 'read-and-close-error', 'open-error', 'missing'])('T20 bounded read with injected IO: %s', kind => {
      const data = Buffer.from(bytes(cacheDoc));
      let cursor = 0;
      const io = {
        open: vi.fn(() => { if (kind === 'open-error' || kind === 'missing') throw Object.assign(new Error('open'), { code: kind === 'missing' ? 'ENOENT' : 'EACCES' }); return 7; }),
        fstat: vi.fn(() => { if (kind === 'fstat-error') throw new Error('EIO'); return { size: 10, isFile: () => kind !== 'fifo' }; }),
        read: vi.fn((_fd, buffer, offset, length) => {
          expect(buffer.length).toBeLessThanOrEqual(limit + 1);
          expect(length).toBeLessThanOrEqual(buffer.length - offset);
          if (kind.includes('read-')) throw new Error('EIO');
          if (kind === 'growth') { buffer.fill(32, offset, offset + length); return length; }
          const count = Math.min(7, length, data.length - cursor);
          data.copy(buffer, offset, cursor, cursor + count);
          cursor += count;
          return count;
        }),
        close: vi.fn(() => { if (kind.includes('close-error')) throw new Error('EIO'); }),
      };
      // A failed cache uses a missing seed; each attempted open is independently accounted for.
      const firstOpen = io.open;
      io.open = vi.fn((file, flags) => { if (file === seedPath) throw Object.assign(new Error('missing'), { code: 'ENOENT' }); return firstOpen(file, flags); });
      const result = select({ io });
      expect(firstOpen).toHaveBeenCalledWith(cachePath, constants.O_RDONLY | constants.O_NONBLOCK);
      expect(io.close).toHaveBeenCalledTimes(['open-error', 'missing'].includes(kind) ? 0 : 1);
      if (io.close.mock.calls.length) expect(io.close).toHaveBeenCalledWith(7);
      if (['fifo', 'fstat-error'].includes(kind)) expect(io.read).not.toHaveBeenCalled();
      const success = ['success', 'close-error'].includes(kind);
      expectSelection(result, success ? 'cache' : 'equal', success ? 'ok' : kind === 'growth' ? 'size' : kind === 'missing' ? 'missing' : 'unreadable', success ? 'skipped' : 'missing', success ? data : undefined);
      if (success) expect(result.timings).toEqual({ ...cacheDoc, soak: {}, integration: {} });
      const preload = join(root, 'close-error.mjs');
      writeFileSync(preload, `import fs from 'node:fs'; import { syncBuiltinESMExports } from 'node:module';
const open = fs.openSync, close = fs.closeSync, read = fs.readSync, tracked = new Set();
fs.openSync = (file, ...args) => { const fd = open(file, ...args); if (file === ${JSON.stringify(cachePath)}) tracked.add(fd); return fd; };
fs.readSync = (fd, ...args) => { if (${JSON.stringify(kind === 'read-and-close-error')} && tracked.has(fd)) throw new Error('EIO'); return read(fd, ...args); };
fs.closeSync = fd => { close(fd); if (tracked.delete(fd)) throw new Error('EIO'); }; syncBuiltinESMExports();`);
      expect(plan([], { preload })).toMatchObject({ status: 0, stderr: kind === 'read-and-close-error'
        ? line('seed', 'unreadable', 'ok', digest(bytes(seedDoc))) : line('cache', 'ok', 'skipped', digest(data)) });
    });

    it('T22 ungrouped unit planning selects cache and preserves seed-copy output', () => {
      expect(cli(['--suite=unit', '--shard=1/1'])).toMatchObject({ status: 0, stdout: `${inventory.join('\n')}\n`, stderr: line('cache', 'ok', 'skipped', digest(bytes(cacheDoc))) });
      writeCache(bytes(seedDoc));
      const args = ['--suite=unit', '--shard=1/1'];
      expect(cli(args).stdout).toBe(cli(args, { flag: false }).stdout);
    });

    it('T24 empty inventory fails cache coverage and preserves baseline result', () => {
      writeFileSync(join(root, 'inventory.json'), '[]');
      const baseline = plan([], { flag: false });
      expect(plan()).toMatchObject({ status: baseline.status, stdout: baseline.stdout, stderr: line('seed', 'coverage', 'ok', digest(bytes(seedDoc))) });
    });

    it('T25 validator and loader agree for accepted docs and reject every invalid key', () => {
      const docs = [cacheDoc, { ...cacheDoc, _doc: 'metadata' }, bytes(cacheDoc).padEnd(limit), { unit: Object.fromEntries(inventory.slice(0, 9).map(f => [f, 1])) }, seedDoc];
      for (const doc of docs) {
        writeCache(doc);
        const normalized = planner.validateTimingsDoc(JSON.parse(bytes(doc)), inventory);
        expect(normalized).toEqual(loadTimings(cachePath));
        expect(select().timings).toEqual(normalized);
      }
      for (const suite of ['unit', 'soak', 'integration']) for (const key of keys) {
        expect(planner.validateTimingsDoc({ ...cacheDoc, [suite]: { [key]: 1 } }, inventory)).toBeNull();
      }
      expect(plan().stderr).toBe(line('cache', 'ok', 'skipped', digest(bytes(seedDoc))));
    });
  });
});
