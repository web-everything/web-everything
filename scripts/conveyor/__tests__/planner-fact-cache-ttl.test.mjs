/** @repo-scanning-test scope=files — scans a temporary mirror of the review daemon source. */
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ts from 'typescript';
import daemonSource from '../../../skills-src/conveyor/review-daemon.mjs?raw';
import { scopedScanFiles } from '../../lib/repo-scan-tests.mjs';
import { createPlannerFactCache, mainFactKey, prFactKey, readThroughShadow } from '../planner-fact-cache.mjs';
import { defaultReadPrs } from '../reconcile-pass.mjs';

vi.mock('../../lib/review-facts.mjs', async original => ({
  ...await original(), warmReviewFacts: async () => ({ skipped: 'test' }),
}));

const START = 1_800_000_000_000;
const LONG_TTL = 1_560_000;
const DAEMON_PATH = 'skills-src/conveyor/review-daemon.mjs';
const fact = (overrides = {}) => ({
  repo: 'org/fixture', number: 1, state: 'OPEN', headRefOid: 'head-1',
  baseSha: 'base-1', baseRefName: 'main', labels: [], comments: [], commits: [],
  statusCheckRollup: [{ name: 'gate', status: 'COMPLETED', conclusion: 'SUCCESS', completedAt: 'fixed-time' }],
  ...overrides,
});
let root;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'planner-cache-ttl-'));
  vi.useFakeTimers();
  vi.setSystemTime(START);
  vi.spyOn(process, 'cwd').mockReturnValue(root);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  rmSync(root, { recursive: true, force: true });
});

function harness(options = {}) {
  let at = START;
  const cache = createPlannerFactCache({ ...options, now: () => at });
  return { cache, setAge: age => { at = START + age; } };
}
const store = (cache, row = fact()) => {
  expect(cache.store(prFactKey(row), row, { complete: true })).toBe(true);
};

describe('review daemon planner cache TTL', () => {
  it('T1 derives rounded millisecond TTLs from the review interval', async () => {
    const { plannerCacheTtlMs } = await import('../planner-fact-cache.mjs');
    for (const [interval, expected] of [[120_000, 1_560_000], [300_000, 2_100_000],
      [60_000, 1_380_000], [150_000.5, 1_650_002]]) {
      expect(plannerCacheTtlMs(interval)).toBe(expected);
    }
  });

  it('T2 entry written one tick gap earlier still hits', async () => {
    const { plannerCacheOptions } = await import('../planner-fact-cache.mjs');
    const { cache, setAge } = harness(plannerCacheOptions({ intervalMs: 120_000, selfRoot: root }));
    store(cache);
    setAge(1_130_000);
    expect(cache.lookup(prFactKey(fact()))).toEqual(fact());
  });

  it.each([1_560_001, 15_600_000])('T3 expired entry still misses at age %s', age => {
    const { cache, setAge } = harness({ ttlMs: 1_560_000 });
    store(cache);
    setAge(age);
    expect(cache.lookup(prFactKey(fact()))).toBeNull();
  });

  it('T4 the exact TTL boundary misses after the last fresh millisecond hits', () => {
    const { cache, setAge } = harness({ ttlMs: 1_560_000 });
    store(cache);
    setAge(1_559_999);
    expect(cache.lookup(prFactKey(fact()))).toEqual(fact());
    setAge(1_560_000);
    expect(cache.lookup(prFactKey(fact()))).toBeNull();
  });

  it.each([undefined, 0, -1, NaN, Infinity, '120000', Number.MAX_VALUE,
    (Number.MAX_SAFE_INTEGER - 1_200_000) / 3 + 1])('T5 invalid or overflowing interval %s falls back to 600 seconds', async interval => {
    const { plannerCacheTtlMs } = await import('../planner-fact-cache.mjs');
    expect(plannerCacheTtlMs(interval)).toBe(600_000);
  });

  it.each([0, -1, NaN, Infinity, '1'])('T5 invalid constructor ttlMs %s keeps the default expiry', ttlMs => {
    const { cache, setAge } = harness({ ttlMs });
    store(cache);
    setAge(599_999);
    expect(cache.lookup(prFactKey(fact()))).toEqual(fact());
    setAge(600_000);
    expect(cache.lookup(prFactKey(fact()))).toBeNull();
  });

  it.each([0, -1, NaN, Infinity, 1.5, '3', Number.MAX_SAFE_INTEGER + 1])('T5 invalid maxEntries %s uses the safe default', maxEntries => {
    const { cache } = harness({ maxEntries });
    const rows = Array.from({ length: 4 }, (_, i) => fact({ number: i + 1 }));
    for (const row of rows) store(cache, row);
    for (const row of rows) expect(cache.lookup(prFactKey(row))).toEqual(row);
    expect(cache.capEvictions).toBe(0);
  });

  it.each([
    ['head', { headRefOid: 'head-2' }], ['base', { baseSha: 'base-2' }],
    ['labels', { labels: ['changed'] }],
    ['check hash', { statusCheckRollup: [{ name: 'gate', conclusion: 'FAILURE' }] }],
  ])('T6 a changed %s misses under the long TTL', (_name, change) => {
    const { cache, setAge } = harness({ ttlMs: 1_560_000 });
    store(cache);
    setAge(60_000);
    expect(cache.lookup(prFactKey(fact(change)))).toBeNull();
  });

  it('T6 another main SHA misses under the long TTL', () => {
    const { cache, setAge } = harness({ ttlMs: 1_560_000 });
    expect(cache.store(mainFactKey({ repo: 'org/fixture', mainSha: 'main-1' }), { commits: [] }, { complete: true })).toBe(true);
    setAge(60_000);
    expect(cache.lookup(mainFactKey({ repo: 'org/fixture', mainSha: 'main-2' }))).toBeNull();
  });

  it.each([
    [false, {}], [undefined, {}], [true, { discoveryIncomplete: true }],
    [true, { readFailed: true }], [true, { 'read-failed': true }],
    [true, { outcome: 'read-failed' }], [true, { deferred: true }],
    [true, { commits: null }], [true, { comments: null }],
  ])('T7 refuses incomplete or failed reads (%s, %j)', (complete, change) => {
    const { cache } = harness({ ttlMs: 1_560_000 });
    const row = fact(change);
    expect(cache.store(prFactKey(row), row, { complete })).toBe(false);
    expect(cache.lookup(prFactKey(row))).toBeNull();
    expect(cache.stats().refused).toBe(1);
  });

  it('T8 production options keep shadow mode and the clone-local snapshot path', async () => {
    const { plannerCacheOptions, plannerCacheTtlMs } = await import('../planner-fact-cache.mjs');
    for (const intervalMs of [60_000, 120_000, 300_000, 150_000.5, undefined]) {
      expect(plannerCacheOptions({ intervalMs, selfRoot: root })).toEqual({
        mode: 'shadow', snapshotPath: join(root, '.conveyor', 'planner-facts.json'),
        ttlMs: plannerCacheTtlMs(intervalMs),
      });
    }
  });

  it('T9 changed comments log a shadow diff and the planner still receives fresh comments', () => {
    const { cache, setAge } = harness({ ttlMs: 1_560_000 });
    const comments = Array.from({ length: 100 }, (_, id) => ({ id, body: `comment ${id}` }));
    const listing = fact({ comments });
    const readComments = vi.fn().mockReturnValueOnce([...comments, { id: 101, body: 'old' }])
      .mockReturnValueOnce([...comments, { id: 101, body: 'fresh' }]);
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const read = () => defaultReadPrs({ repo: listing.repo,
      exec: () => JSON.stringify([listing]), readCommits: () => [], readComments, factCache: cache });
    expect(read()[0].comments.at(-1).body).toBe('old');
    setAge(1_130_000);
    expect(read()[0].comments.at(-1).body).toBe('fresh');
    expect(cache.stats().hits).toBe(1);
    expect(cache.diffCount).toBe(1);
    expect(readComments).toHaveBeenCalledTimes(2);
    expect(log).toHaveBeenCalledWith(expect.stringMatching(/^planner-cache-diff .*comments\.100\.body/));
  });

  it.each([[600_000, 1_560_000, true], [1_560_000, 600_000, false]])(
    'T10 restart applies receiving TTL (%s to %s) without renewing storedAt', async (from, to, kept) => {
      const snapshotPath = join(root, 'restart.json');
      const first = harness({ ttlMs: from, snapshotPath });
      store(first.cache);
      await first.cache.saveSnapshot();
      const second = harness({ ttlMs: to, snapshotPath });
      second.setAge(900_000);
      await second.cache.loadSnapshot();
      expect(second.cache.lookup(prFactKey(fact()))).toEqual(kept ? fact() : null);
      if (kept) {
        second.setAge(LONG_TTL);
        expect(second.cache.lookup(prFactKey(fact()))).toBeNull();
      }
    },
  );

  it('T11 store cap evicts oldest storedAt, preserves scopes and counts only resource evictions', () => {
    const { cache, setAge } = harness({ ttlMs: 1_560_000, maxEntries: 3 });
    const rows = [1, 2, 3, 4].map(number => fact({ number }));
    let age = 0;
    const put = row => { setAge(++age); store(cache, row); };
    rows.slice(0, 3).forEach(put);
    put(rows[0]);
    expect(cache.capEvictions).toBe(0);
    put(rows[3]);
    expect(cache.capEvictions).toBe(1);
    expect(cache.stats().evictions).toBe(0);
    const next2 = { ...rows[1], headRefOid: 'new-head-2' };
    put(next2);
    expect(cache.capEvictions).toBe(2);
    expect(cache.stats().evictions).toBe(0);
    const next4 = { ...rows[3], headRefOid: 'new-head-4' };
    put(next4);
    expect(cache.capEvictions).toBe(2);
    expect(cache.stats().evictions).toBe(1);
    for (const row of [rows[0], next2, next4]) expect(cache.lookup(prFactKey(row))).toEqual(row);
    for (const row of [rows[1], rows[2], rows[3]]) expect(cache.lookup(prFactKey(row))).toBeNull();
    cache.resetStats();
    expect(cache.capEvictions).toBe(2);
    expect(cache.stats()).not.toHaveProperty('capEvictions');
  });

  it('T12 oversized snapshot keeps newest storedAt rows and persists cumulative cap evictions', async () => {
    const snapshotPath = join(root, 'oversized.json');
    const first = harness({ ttlMs: 1_560_000 });
    const rows = [1, 2, 3, 4, 5].map(number => fact({ number }));
    rows.forEach((row, i) => { first.setAge(i + 1); store(first.cache, row); });
    // Deliberately scrambled Map order: freshness, not insertion order, defines the survivors.
    const entries = [rows[3], rows[0], rows[4], rows[1], rows[2]].map(row =>
      [prFactKey(row), { row, storedAt: START + row.number }]);
    writeFileSync(snapshotPath, JSON.stringify({ version: 1, entries,
      capEvictions: 99, evidence: { firstShadowAt: null, passes: 0, diffs: 0 } }));
    const second = harness({ ttlMs: 1_560_000, maxEntries: 3, snapshotPath });
    second.setAge(10);
    await second.cache.loadSnapshot();
    expect(second.cache.capEvictions).toBe(2);
    for (const row of rows.slice(2)) expect(second.cache.lookup(prFactKey(row))).toEqual(row);
    for (const row of rows.slice(0, 2)) expect(second.cache.lookup(prFactKey(row))).toBeNull();
    second.cache.resetStats();
    await second.cache.saveSnapshot();
    expect(JSON.parse(readFileSync(snapshotPath, 'utf8'))).toMatchObject({ entries: expect.any(Array), capEvictions: 2 });
    expect(JSON.parse(readFileSync(snapshotPath, 'utf8')).entries).toHaveLength(3);
    await second.cache.loadSnapshot();
    expect(second.cache.capEvictions).toBe(2);
  });

  it('capacity eviction refuses promotion after lost comparisons, stats reset and restart on both insertion paths', async () => {
    const matureAge = 48 * 3_600_000;
    const rows = [1, 2, 3].map(number => fact({ number }));
    for (const insertion of ['store', 'snapshot']) {
      let snapshot;
      const options = {
        ttlMs: LONG_TTL, maxEntries: insertion === 'store' ? 2 : 3,
        snapshotPath: join(root, `${insertion}.json`),
        readFile: async () => snapshot,
        writeFile: async (_path, data) => { snapshot = data; },
      };
      const first = harness(options);
      for (let pass = 0; pass < 100; pass++) {
        first.cache.resetStats();
        first.cache.compareShadow(rows[0], rows[0]);
        first.cache.recordPass({ diffCount: first.cache.diffCount, compared: first.cache.stats().compared });
      }
      rows.slice(0, 2).forEach((row, index) => {
        first.setAge(matureAge + index);
        store(first.cache, row);
      });
      store(first.cache, rows[1]); // Re-storing a held key loses no coverage.
      store(first.cache, { ...rows[1], headRefOid: 'next-head' }); // Scope replacement also remains eligible.
      expect(first.cache.capEvictions).toBe(0);
      expect(first.cache.stats().evictions).toBe(1);
      expect(first.cache.shadowEndRule()).toMatchObject({ met: true, diffs: 0, comparedPasses: 100 });
      await first.cache.saveSnapshot();
      const cleanSnapshot = snapshot;
      const clean = harness({ ...options, maxEntries: 2 });
      clean.setAge(matureAge + 2);
      await clean.cache.loadSnapshot();
      expect(clean.cache.shadowEndRule().met).toBe(true);

      first.setAge(matureAge + 2);
      store(first.cache, rows[2]);
      let active = first;
      if (insertion === 'snapshot') {
        expect(first.cache.capEvictions).toBe(0);
        await first.cache.saveSnapshot();
        active = harness({ ...options, maxEntries: 2 });
        active.setAge(matureAge + 2);
        await active.cache.loadSnapshot();
      }
      const cache = active.cache;
      expect(cache.capEvictions).toBe(1);
      expect.soft(cache.shadowEndRule().met, `${insertion}: lost coverage refuses promotion`).toBe(false);
      expect.soft(cache.shadowEndRule().reason).toMatch(/unload.*report/i);

      const changed = { ...rows[0], comments: [{ body: 'changed while baseline was evicted' }] };
      const missed = readThroughShadow({ cache, key: prFactKey(changed), readFresh: () => changed, complete: true });
      expect(missed.row).toBe(changed);
      expect(missed.shadow).toEqual({ hit: false, same: true, diffs: [] });
      for (let pass = 0; pass < 100; pass++) {
        cache.resetStats();
        const compared = readThroughShadow({ cache, key: prFactKey(rows[2]), readFresh: () => rows[2], complete: true });
        expect(compared.shadow).toEqual({ hit: true, same: true, diffs: [] });
        cache.recordPass({ diffCount: cache.diffCount, compared: cache.stats().compared });
      }
      expect.soft(cache.shadowEndRule()).toMatchObject({ met: false, diffs: 0, comparedPasses: 200 });
      await cache.saveSnapshot();
      const restarted = harness({ ...options, maxEntries: 2 });
      restarted.setAge(matureAge + 2);
      await restarted.cache.loadSnapshot();
      expect(restarted.cache.capEvictions).toBe(0); // Resource accounting still starts afresh per process.
      expect.soft(restarted.cache.shadowEndRule()).toMatchObject({ met: false, diffs: 0, comparedPasses: 200 });
      expect.soft(restarted.cache.shadowEndRule().reason).toMatch(/unload.*report/i);

      snapshot = cleanSnapshot;
      await cache.loadSnapshot(); // Loading clean evidence must not erase a process's capacity failure.
      expect.soft(cache.shadowEndRule().met).toBe(false);
      await cache.saveSnapshot();
      await restarted.cache.loadSnapshot();
      expect.soft(restarted.cache.shadowEndRule().met).toBe(false);

      for (const capacityComplete of [undefined, null, 'true', 1, false]) {
        const legacy = JSON.parse(cleanSnapshot);
        legacy.evidence.capacityComplete = capacityComplete;
        legacy.capEvictions = 99; // Historical counters are not restored as process accounting.
        snapshot = JSON.stringify(legacy);
        const unknown = harness({ ...options, maxEntries: 2 });
        unknown.setAge(matureAge + 2);
        await unknown.cache.loadSnapshot();
        expect(unknown.cache.capEvictions).toBe(0);
        expect(unknown.cache.lookup(prFactKey(rows[0]))).toEqual(rows[0]);
        expect.soft(unknown.cache.shadowEndRule()).toMatchObject({ met: false, passes: 100, diffs: 0 });
        expect.soft(unknown.cache.shadowEndRule().reason).toMatch(/unload.*report/i);
      }
    }
  });

  it('E1 evicting an already expired row at the cap keeps capacity coverage', async () => {
    let snapshot;
    const { cache, setAge } = harness({ ttlMs: LONG_TTL, maxEntries: 2,
      snapshotPath: join(root, 'expired.json'), writeFile: async (_path, data) => { snapshot = data; } });
    const rows = [1, 2, 3].map(number => fact({ number }));
    store(cache, rows[0]);
    setAge(1); store(cache, rows[1]);
    setAge(LONG_TTL); store(cache, rows[2]);
    expect(cache.capEvictions).toBe(0);
    for (const row of rows.slice(1)) expect(cache.lookup(prFactKey(row))).toEqual(row);
    expect(cache.lookup(prFactKey(rows[0]))).toBeNull();
    expect(cache.shadowEndRule().reason).not.toMatch(/unload/i);
    await cache.saveSnapshot();
    expect(JSON.parse(snapshot)).toMatchObject({ capEvictions: 0, evidence: { capacityComplete: true } });
  });

  it.each([false, true])('%s: E2 promotion stays met after expired rows leave at the cap / E3 a restart keeps the clean coverage', async restart => {
    let snapshot;
    const options = { ttlMs: LONG_TTL, maxEntries: 2, snapshotPath: join(root, 'promotion.json'),
      readFile: async () => snapshot, writeFile: async (_path, data) => { snapshot = data; } };
    const first = harness(options);
    const rows = [1, 2, 3].map(number => fact({ number }));
    for (let pass = 0; pass < 100; pass++) {
      first.cache.resetStats();
      first.cache.compareShadow(rows[0], rows[0]);
      first.cache.recordPass({ diffCount: first.cache.diffCount, compared: first.cache.stats().compared });
    }
    const matureAge = 48 * 3_600_000;
    first.setAge(matureAge);
    rows.slice(0, 2).forEach(row => store(first.cache, row));
    first.setAge(matureAge + LONG_TTL + 1);
    store(first.cache, rows[2]);
    let active = first;
    if (restart) {
      await first.cache.saveSnapshot();
      active = harness(options);
      active.setAge(matureAge + LONG_TTL + 1);
      await active.cache.loadSnapshot();
    }
    expect(active.cache.shadowEndRule()).toMatchObject({ met: true, diffs: 0, comparedPasses: 100 });
    expect(active.cache.capEvictions).toBe(0);
  });

  it('E4 a fresh oldest row is still a capacity loss', () => {
    const { cache, setAge } = harness({ ttlMs: LONG_TTL, maxEntries: 2 });
    const rows = [1, 2, 3].map(number => fact({ number }));
    rows.forEach((row, age) => { setAge(age); store(cache, row); });
    expect(cache.capEvictions).toBe(1);
    expect(cache.lookup(prFactKey(rows[0]))).toBeNull();
    expect(cache.shadowEndRule().reason).toMatch(/unload.*report/i);
  });

  it('E5 the sweep drops only expired rows', () => {
    const { cache, setAge } = harness({ ttlMs: LONG_TTL, maxEntries: 3 });
    const rows = [1, 2, 3, 4, 5].map(number => fact({ number }));
    store(cache, rows[0]);
    setAge(LONG_TTL - 10); store(cache, rows[1]);
    setAge(LONG_TTL - 5); store(cache, rows[2]);
    setAge(LONG_TTL); store(cache, rows[3]);
    expect(cache.capEvictions).toBe(0);
    for (const row of rows.slice(1, 4)) expect(cache.lookup(prFactKey(row))).toEqual(row);
    expect(cache.lookup(prFactKey(rows[0]))).toBeNull();
    setAge(LONG_TTL + 1); store(cache, rows[4]);
    expect(cache.capEvictions).toBe(1);
    expect(cache.lookup(prFactKey(rows[1]))).toBeNull();
  });

  it('E6 a future-dated row is dropped, not a fresh one', async () => {
    let snapshot;
    const { cache, setAge } = harness({ ttlMs: LONG_TTL, maxEntries: 2,
      snapshotPath: join(root, 'future.json'), writeFile: async (_path, data) => { snapshot = data; } });
    const rows = [1, 2, 3].map(number => fact({ number }));
    setAge(1_000); store(cache, rows[0]);
    setAge(0); store(cache, rows[1]); store(cache, rows[2]);
    expect(cache.capEvictions).toBe(0);
    for (const row of rows.slice(1)) expect(cache.lookup(prFactKey(row))).toEqual(row);
    await cache.saveSnapshot();
    expect(JSON.parse(snapshot).evidence.capacityComplete).toBe(true);
  });

  it('E7 the sweep uses the lookup boundary', () => {
    const rows = [1, 2, 3].map(number => fact({ number }));
    for (const [age, expected] of [[LONG_TTL - 1, 1], [LONG_TTL, 0]]) {
      const { cache, setAge } = harness({ ttlMs: LONG_TTL, maxEntries: 2 });
      store(cache, rows[0]);
      setAge(2); store(cache, rows[1]);
      setAge(age); store(cache, rows[2]);
      expect(cache.capEvictions, `inserting at age ${age}`).toBe(expected);
    }
  });

  it('E8 stats shape and scope evictions unchanged', () => {
    const { cache, setAge } = harness({ ttlMs: LONG_TTL, maxEntries: 2 });
    const rows = [1, 2, 3].map(number => fact({ number }));
    store(cache, rows[0]);
    setAge(1); store(cache, rows[1]);
    setAge(LONG_TTL); store(cache, rows[2]);
    expect(Object.keys(cache.stats()).sort()).toEqual(['compared', 'evictions', 'hits', 'misses', 'refused', 'stores']);
    expect(cache.stats().evictions).toBe(0);
    expect(cache.stats().misses).toBe(0);
  });

  it('T13 daemon constructs its sole cache from production options and logs interval and TTL', () => {
    for (const path of scopedScanFiles([DAEMON_PATH])) {
      const file = join(root, path);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, daemonSource);
      const source = ts.createSourceFile(path, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
      expect(source.parseDiagnostics).toHaveLength(0);
      const calls = [], options = [], logs = [];
      const walk = node => {
        if (ts.isCallExpression(node) && node.expression.getText(source) === 'createPlannerFactCache') calls.push(node);
        if (ts.isVariableDeclaration(node) && node.initializer && ts.isCallExpression(node.initializer)
          && node.initializer.expression.getText(source) === 'plannerCacheOptions') options.push(node);
        if (ts.isTemplateExpression(node) && node.head.text.includes('planner-cache mode=')) logs.push(node.getText(source));
        ts.forEachChild(node, walk);
      };
      walk(source);
      expect(calls).toHaveLength(1);
      expect(options).toHaveLength(1);
      expect(options[0].parent.flags & ts.NodeFlags.Const).toBeTruthy();
      expect(options[0].initializer.arguments.map(arg => arg.getText(source).replace(/\s/g, ''))).toEqual(['{intervalMs,selfRoot}']);
      expect(calls[0].arguments.map(arg => arg.getText(source))).toEqual([options[0].name.getText(source)]);
      expect(logs).toHaveLength(1);
      expect(logs[0]).toMatch(/ intervalMs=\$\{intervalMs\} ttlMs=\$\{[^}]+\.ttlMs\}`$/);
    }
  });
});
