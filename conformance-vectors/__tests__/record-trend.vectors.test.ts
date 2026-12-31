import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { recordTrendSuite } from '../record-trend.vectors.js';
import { assertConformanceSuite } from '../schema.js';
import { runVector, samples, type Sample } from './record-trend.fixture.js';

const short = (id: string) => id.replace('record-trend/', '');
const cases = recordTrendSuite.vectors;
/** Equal, also for sets of pairs whose order differs. */
const same = (a: unknown, b: unknown): boolean => {
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return a === b;
  const names = Object.keys(a);
  return Array.isArray(a) === Array.isArray(b) && names.length === Object.keys(b).length
    && names.every((name) => same((a as Record<string, unknown>)[name], (b as Record<string, unknown>)[name]));
};

/** The keys of the case that do not come out as expected. */
function broken(v: (typeof cases)[number], got: Record<string, unknown>) {
  return v.observeVia.filter((key) => !same(got[key], (v.expect as Record<string, unknown>)[key]));
}

const contractPath = join(dirname(fileURLToPath(import.meta.url)), '../record-trend-harness-contract.md');
const contract = readFileSync(contractPath, 'utf8');
const rows = (from: string, to: string | undefined, head: string) => contract
  .slice(contract.indexOf(from), to === undefined ? contract.length : contract.indexOf(to))
  .split('\n')
  .filter((line) => line.startsWith('| ') && !line.startsWith(head))
  .map((line) => line.split('|').map((cell) => cell.trim()).slice(1));
const quoted = (cell: string) => [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
const lines = rows('## Faulty samples', '## Not graded', '| Faulty')
  .map(([words, where, keys]) => ({ words: words as Sample, where: quoted(where), keys: quoted(keys) }));

describe('record trend on the model', () => {
  it('is a well-formed suite', () => {
    expect(() => assertConformanceSuite(recordTrendSuite)).not.toThrow();
    expect(cases).toHaveLength(43);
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
    const defined = rows('## What a driver returns', '**Web only:**', '| Key').filter(([key]) => !key.startsWith('---'))
      .map(([key]) => quoted(key)[0]);
    expect([...defined].sort()).toEqual(asked);
  });

  it('every rule has a line under rules and cases', () => {
    const named = rows('## Rules and cases', undefined, '| Rule').map(([rule]) => rule);
    for (let n = 1; n <= 9; n += 1) expect(named).toContain(`RD-${n}`);
  });
});
