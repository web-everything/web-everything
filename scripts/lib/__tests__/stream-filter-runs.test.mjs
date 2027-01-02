import { describe, it, expect } from 'vitest';
import { readFilteredInOrder } from '../stream-filter-runs.mjs';

// The reference: today's array form. Each case must throw the same error or return the same hits.
const arrayForm = (ids, read, keep) => ids.map(read).filter(keep);
const outcome = (fn) => { try { return { value: fn() }; } catch (error) { return { error: error.message }; } };

describe('readFilteredInOrder (xwu9oxh S1a)', () => {
  const runs = { a: { n: 1, ok: true }, b: { n: 2, ok: false }, c: { n: 3, ok: true } };
  const read = (log) => (id) => { log.push(id); if (!(id in runs)) throw new Error(`no run ${id}`); return runs[id]; };

  it('returns the same hits in id order and reads every id once, in order', () => {
    const logA = []; const logB = [];
    const keep = (r) => r.ok;
    expect(readFilteredInOrder(['a', 'b', 'c'], read(logA), keep)).toEqual(arrayForm(['a', 'b', 'c'], read(logB), keep));
    expect(logA).toEqual(['a', 'b', 'c']);
  });

  it('a read error throws at the same id, even after a keep error', () => {
    const keep = (r) => { if (r.n === 1) throw new Error('keep broke'); return true; };
    const ids = ['a', 'b', 'missing', 'c'];
    expect(outcome(() => readFilteredInOrder(ids, read([]), keep))).toEqual(outcome(() => arrayForm(ids, read([]), keep)));
    expect(outcome(() => readFilteredInOrder(ids, read([]), keep)).error).toBe('no run missing');
  });

  it('the first keep error is thrown once every read succeeded; later runs are not tested', () => {
    const tested = [];
    const keep = (r) => { tested.push(r.n); if (r.n >= 2) throw new Error(`keep broke at ${r.n}`); return true; };
    const ids = ['a', 'b', 'c'];
    expect(outcome(() => readFilteredInOrder(ids, read([]), keep))).toEqual(outcome(() => arrayForm(ids, read([]), (r) => keep(r))));
    tested.length = 0;
    expect(() => readFilteredInOrder(ids, read([]), keep)).toThrow('keep broke at 2');
    expect(tested).toEqual([1, 2]);
  });

  it('projects matching runs with their id', () => {
    expect(readFilteredInOrder(['a', 'b', 'c'], read([]), (r) => r.ok, (run, id) => ({ id, run })))
      .toEqual([{ id: 'a', run: runs.a }, { id: 'c', run: runs.c }]);
  });
});

import { findNewestMatchingRun, MAX_RUN_RECORDS_PARSED } from '../stream-filter-runs.mjs';
describe('findNewestMatchingRun bounded newest-first scan', () => {
  it('stats 5000 candidates but parses only the cap; older evidence explicitly holds for operator inspection', () => {
    const ids = Array.from({ length: 5000 }, (_, i) => String(i));
    let reads = 0, stats = 0;
    const options = { ids, stat: id => { stats++; return { mtimeMs: Number(id) }; },
      read: id => { reads++; return { id }; }, keep: run => run.id === '0' };
    expect(findNewestMatchingRun(options)).toMatchObject({ ok: false, reason: 'scan-capped' });
    expect(stats).toBe(5000);
    expect(reads).toBe(MAX_RUN_RECORDS_PARSED);
    reads = 0;
    expect(findNewestMatchingRun({ ...options, keep: run => run.id === '4998' })).toMatchObject({ id: '4998', at: 4998 });
    expect(reads).toBe(2);
  });
  it.each([[undefined, 'a'], ['id-asc', 'a'], ['id-desc', 'b']])('matches exhaustive selection below the cap with tieBreak=%s', (tieBreak, expectedId) => {
    const ids = ['a', 'b', 'c'];
    const runs = { a: { ok: true }, b: { ok: true }, c: { ok: false } };
    const expected = ids.map(id => ({ id, run: runs[id], at: 1 })).filter(r => r.run.ok)
      .sort((a, b) => b.at - a.at || (tieBreak === 'id-desc' ? b.id.localeCompare(a.id) : a.id.localeCompare(b.id)))[0];
    expect(expected.id).toBe(expectedId);
    expect(findNewestMatchingRun({ ids, read: id => runs[id], stat: () => ({ mtimeMs: 1 }), keep: r => r.ok, tieBreak })).toEqual(expected);
  });
  it('refuses unreadable candidate metadata and unreadable newest records', () => {
    expect(() => findNewestMatchingRun({ ids: ['a'], stat: () => { throw Error('stat failed'); } })).toThrow('stat failed');
    expect(() => findNewestMatchingRun({ ids: ['a'], stat: () => ({ mtimeMs: 1 }), read: () => { throw Error('torn'); }, keep: () => true })).toThrow('torn');
  });
});

import { createNewestRunFinder } from '../stream-filter-runs.mjs';
it('continues the same scan after a match without rereads or exceeding the shared cap', () => {
  let reads = 0;
  const find = createNewestRunFinder({ ids: Array.from({ length: 5000 }, (_, i) => String(i)),
    stat: id => ({ mtimeMs: Number(id) }), read: id => { reads++; return id; } });
  expect(find(run => run === '4999')).toMatchObject({ id: '4999' });
  expect(reads).toBe(1);
  expect(find(run => run === '4998')).toMatchObject({ id: '4998' });
  expect(reads).toBe(2);
  expect(find(() => false)).toMatchObject({ ok: false, reason: 'scan-capped' });
  expect(find(() => true)).toMatchObject({ ok: false, reason: 'scan-capped' });
  expect(reads).toBe(MAX_RUN_RECORDS_PARSED);
});
it('tells keep the mtime of the first unscanned candidate so a caller can stop early', () => {
  const seen = [];
  const find = createNewestRunFinder({ ids: ['1', '2', '3'], stat: id => ({ mtimeMs: Number(id) * 10 }), read: id => id, maxParses: 5 });
  expect(find((run, id, at, nextAt) => { seen.push([id, at, nextAt]); return false; })).toBeNull();
  expect(seen).toEqual([['3', 30, 20], ['2', 20, 10], ['1', 10, -Infinity]]);
});
it('refuses unknown mtimes', () => {
  expect(() => findNewestMatchingRun({ ids: ['a'], stat: () => ({ mtimeMs: NaN }) })).toThrow('unreadable mtime');
});

it('refuses an unknown tie-break policy', () => {
  expect(() => createNewestRunFinder({ ids: [], tieBreak: 'unknown' })).toThrow('unknown run tieBreak');
});

import { resolveRunScanSettings } from '../stream-filter-runs.mjs';
import { readSettings } from '../settings-files.mjs';
describe('runs.scan.maxParses policy setting', () => {
  it('declares the setting and resolves standard, platform and tool with provenance', () => {
    expect(readSettings().runs.scan).toEqual({});
    const standard = resolveRunScanSettings({ file: {}, platform: {}, env: {} });
    expect(standard.value.scan.maxParses).toBe(300);
    expect(standard.sources['scan.maxParses']).toBe('standard');
    const platform = resolveRunScanSettings({ file: {}, platform: { scan: { maxParses: 7 } }, env: {} });
    expect(platform.value.scan.maxParses).toBe(7);
    expect(platform.sources['scan.maxParses']).toBe('platform');
    const tool = resolveRunScanSettings({ file: { runs: { scan: { maxParses: 2 } } }, platform: { scan: { maxParses: 7 } }, env: {} });
    expect(tool.value.scan.maxParses).toBe(2);
    expect(tool.sources['scan.maxParses']).toBe('tool');
  });
  it('scan budget exposes no environment override', () => {
    const env = { WE_RUNS_SCAN_MAX_PARSES: '5000', RUNS_SCAN_MAX_PARSES: '5000', WE_RUNS_SCAN_MAXPARSES: '5000',
      WE_POLICY_RUNS: JSON.stringify({ scan: { maxParses: 5000 } }) };
    const standard = resolveRunScanSettings({ file: {}, platform: {}, env });
    expect(standard.value.scan.maxParses).toBe(300);
    expect(standard.sources['scan.maxParses']).toBe('standard');
    const platform = resolveRunScanSettings({ file: {}, platform: { scan: { maxParses: 7 } }, env });
    expect(platform.value.scan.maxParses).toBe(7);
    expect(platform.sources['scan.maxParses']).toBe('platform');
  });
  it.each([0, -1, 1.5, '4', null, Infinity])('rejects invalid maxParses=%s, keeping the valid lower layer', maxParses => {
    const resolved = resolveRunScanSettings({ file: { runs: { scan: { maxParses } } }, platform: { scan: { maxParses: 7 } }, env: {} });
    expect(resolved.value.scan.maxParses).toBe(7);
    expect(resolved.invalid.length).toBeGreaterThan(0);
  });
  it('bounds parsing by the configured value, warns once with the fallback, and distinguishes exhaustion', () => {
    const warnings = []; let reads = 0;
    const find = createNewestRunFinder({ ids: ['a', 'b', 'c'], stat: () => ({ mtimeMs: 1 }),
      read: id => { reads++; return id; }, maxParses: 2, warn: message => warnings.push(message) });
    expect(find(() => false)).toEqual({ ok: false, reason: 'scan-capped' });
    expect(find(() => false)).toEqual({ ok: false, reason: 'scan-capped' });
    expect(reads).toBe(2);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(/runs.scan.maxParses=2.*inspect/i);
    expect(findNewestMatchingRun({ ids: ['a', 'b'], stat: () => ({ mtimeMs: 1 }), read: id => id,
      maxParses: 2, keep: () => false })).toBeNull();
  });
  it('throws for a corrupt record inside a configured window even after a non-match', () => {
    expect(() => findNewestMatchingRun({ ids: ['a', 'b', 'c'], stat: () => ({ mtimeMs: 1 }),
      maxParses: 2, read: id => { if (id === 'b') throw Error('unreadable run'); return id; }, keep: () => false })).toThrow('unreadable run');
  });
});

it('logs the effective scan setting and its source through the shared cascade', () => {
  const lines = [];
  resolveRunScanSettings({ file: { runs: { scan: { maxParses: 17 } } }, platform: {},
    env: { WE_POLICY_CASCADE_LOG: '1' }, log: line => lines.push(line) });
  expect(lines.join('\n')).toContain('scan.maxParses=17 (tool)');
});

import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
// Resource guarantee: 300 payloads of ~2 MiB each (~600 MiB in all) scanned in a child whose
// old-space heap is 128 MiB. The review import graph alone uses about 60 MiB, so a 64 MiB
// old-space budget left too little room for the scan on some Node versions. Bound young space
// too, so heap sizing stays independent of host memory. Each payload fits; keeping them all
// cannot. The `retain` control proves the bound catches a scan that keeps what it read.
// Without incremental marking: what is allocated while V8 marks beside the program outlives that
// collection, so on a slow machine dead payloads alone could fill the heap.
describe('finder releases nonmatching payloads between reads', () => {
  const lib = name => JSON.stringify(pathToFileURL(join(process.cwd(), 'scripts/lib', name)).href);
  const scan = (mode, dir) => spawnSync(process.execPath, ['--max-old-space-size=128', '--max-semi-space-size=4', '--no-incremental-marking', '--input-type=module', '-e', `
    const { createNewestRunFinder } = await import(${lib('stream-filter-runs.mjs')});
    const { readDrainRedTeamEvidence } = await import(${lib('drain-red-team-evidence.mjs')});
    const ids = Array.from({ length: 300 }, (_, i) => 'review-pr-' + i);
    const stat = id => ({ mtimeMs: Number(String(id).match(/(\\d+)(\\.json)?$/)[1]) });
    let reads = 0;
    const blob = () => { reads++; return new Array(1 << 18).fill(1); }; // ~2 MiB per payload
    const kept = [];
    let result;
    if ($mode === 'drain') {
      // Same-repo runs for another PR: the review lookup must keep none of them.
      const r = readDrainRedTeamEvidence({ repo: 'o/r', pr: 1, head: 'b'.repeat(40), env: { WE_SHARED_RUNS_DIR: ${JSON.stringify(dir)} },
        runsDir: ${JSON.stringify(dir)}, list: () => ids, stat,
        read: () => ({ op: 'review-pr', input: { repo: 'o/r', pr: 2 }, blob: blob() }),
        readScorecards: () => [], scanSettings: { file: {}, platform: {}, env: {} }, warn: () => {} });
      result = r.ok === false ? r.reason : 'evidence';
    } else {
      const find = createNewestRunFinder({ ids, stat, read: blob, maxParses: 300, warn: () => {} });
      result = String(find(run => { if ($mode === 'retain') kept.push(run); return false; }));
    }
    process.stdout.write(JSON.stringify({ result, reads }));
  `.replaceAll('$mode', JSON.stringify(mode))], { encoding: 'utf8', timeout: 120_000 });
  it('scans payloads whose total exceeds the heap when each one fits', () => {
    const child = scan('finder');
    expect(child.stderr).not.toMatch(/out of memory|Error/);
    expect(child.status).toBe(0);
    expect(JSON.parse(child.stdout)).toEqual({ result: 'null', reads: 300 });
  });
  it('the review-run lookup keeps no payload of another PR', () => {
    const dir = mkdtempSync(join(tmpdir(), 'finder-heap-'));
    try {
      const child = scan('drain', dir);
      expect(child.stderr).not.toMatch(/out of memory|Error/);
      expect(child.status).toBe(0);
      expect(JSON.parse(child.stdout)).toEqual({ result: 'evidence', reads: 300 });
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  it('control: the same heap runs out when the caller keeps every payload', () => {
    const child = scan('retain');
    expect(child.status).not.toBe(0);
    expect(child.stderr).toMatch(/heap out of memory/i);
  });
});

describe('createNewestRunFinder id-asc tie order', () => {
  it('breaks equal-mtime ties by code-unit order like the pre-bound sorted listing, not locale order', async () => {
    const { createNewestRunFinder } = await import('../stream-filter-runs.mjs');
    const find = createNewestRunFinder({ ids: ['review-pr-a', 'review-pr-A'], stat: () => ({ mtimeMs: 5 }), read: id => id, maxParses: 5 });
    expect(find(() => true).id).toBe('review-pr-A');
  });
});
