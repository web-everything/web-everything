import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { recordStripSuite } from '../record-strip.vectors.js';
import { assertConformanceSuite } from '../schema.js';
import { runVector, samples, type Sample } from './record-strip.fixture.js';

const short = (id: string) => id.replace('record-strip/', '');
const cases = recordStripSuite.vectors;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The keys of the case that do not come out as expected. */
function broken(v: (typeof cases)[number], got: Record<string, unknown>) {
  return v.observeVia.filter((key) => !same(got[key], (v.expect as Record<string, unknown>)[key]));
}

const contractPath = join(dirname(fileURLToPath(import.meta.url)), '../record-strip-harness-contract.md');
const contract = readFileSync(contractPath, 'utf8');
const rows = (from: string, to: string | undefined, head: string) => contract
  .slice(contract.indexOf(from), to === undefined ? contract.length : contract.indexOf(to))
  .split('\n')
  .filter((line) => line.startsWith('| ') && !line.startsWith(head))
  .map((line) => line.split('|').map((cell) => cell.trim()).slice(1));
const quoted = (cell = '') => [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1] ?? '');
const lines = rows('## Faulty samples', '## Not graded', '| Faulty')
  .map((row) => {
    // Three columns, each filled, and what stands after the last bar. A row without its keys must not pass as one that names none.
    if (row.length !== 4 || row.slice(0, 3).includes('')) throw new Error(`not a row of three columns: ${row.join(' | ')}`);
    return row;
  })
  .map(([words, where, keys]) => ({ words: words as Sample, where: quoted(where), keys: quoted(keys) }));

describe('record strip on the model', () => {
  it('is a well-formed suite', () => {
    expect(() => assertConformanceSuite(recordStripSuite)).not.toThrow();
    expect(cases).toHaveLength(87);
  });

  it.each(cases.map((v) => [short(v.id), v] as const))('running %s twice gives the same result and leaves the case as it was', (_, v) => {
    const before = JSON.stringify(v);
    const first = runVector(v);
    expect(runVector(v)).toEqual(first);
    expect(JSON.stringify(v)).toBe(before);
  });

  it.each(cases.map((v) => [short(v.id), v] as const))('a right part passes %s', (_, v) => {
    expect(broken(v, runVector(v))).toEqual([]);
  });

  it('every faulty sample has a line, and every line a faulty sample', () => {
    expect([...new Set(lines.map((line) => line.words))].sort()).toEqual([...samples].sort());
    for (const line of lines) expect(line.where).toHaveLength(1);
  });

  it.each([...samples])('%s fails the cases and keys of its lines, and no other case', (words) => {
    const own = lines.filter((line) => line.words === words);
    const failing = cases.filter((v) => broken(v, runVector(v, words)).length > 0).map((v) => short(v.id));
    expect(failing.sort()).toEqual(own.map((line) => line.where[0]).sort());
    for (const line of own) {
      const v = cases.find((one) => short(one.id) === line.where[0])!;
      const wrong = broken(v, runVector(v, words));
      expect(line.keys.filter((key) => !wrong.includes(key))).toEqual([]);
    }
  });

  it('every case has a sample of its own', () => {
    expect(cases.map((v) => short(v.id)).filter((name) => !lines.some((line) => line.where.includes(name)))).toEqual([]);
  });

  it('every key is broken by a sample, and has one row', () => {
    const asked = [...new Set(cases.flatMap((v) => v.observeVia))].sort();
    expect(asked.filter((key) => !lines.some((line) => line.keys.includes(key)))).toEqual([]);
    const defined = rows('## What a driver returns', '**Web only:**', '| Key').filter(([key = '']) => !key.startsWith('---'))
      .map(([key]) => quoted(key)[0] ?? '');
    expect([...defined].sort()).toEqual(asked);
  });

  it('every rule has a line under rules and cases', () => {
    const named = rows('## Rules and cases', undefined, '| Rule').map(([rule]) => rule);
    for (let n = 1; n <= 9; n += 1) expect(named).toContain(`RP-${n}`);
  });
});
