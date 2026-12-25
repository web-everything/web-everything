import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { recordChartSuite } from '../record-chart.vectors.js';
import { assertConformanceSuite } from '../schema.js';
import { rightKinds, runVector, samples, type Sample } from './record-chart.fixture.js';

const short = (id: string) => id.replace('record-chart/split/', '');
const cases = recordChartSuite.vectors;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The keys of the case that do not come out as expected. */
function broken(v: (typeof cases)[number], got: Record<string, unknown>) {
  return v.observeVia.filter((key) => !same(got[key], (v.expect as Record<string, unknown>)[key]));
}

const contractPath = join(dirname(fileURLToPath(import.meta.url)), '../record-chart-harness-contract.md');
const contract = readFileSync(contractPath, 'utf8');
const lines = contract
  .slice(contract.indexOf('## Faulty samples'), contract.indexOf('## Not graded'))
  .split('\n')
  .filter((line) => line.startsWith('| ') && !line.startsWith('| Faulty'))
  .map((line) => {
    const [, words, where, keys] = line.split('|').map((cell) => cell.trim());
    const quoted = (cell: string) => [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
    return { words: words as Sample, where: quoted(where), keys: quoted(keys) };
  });

describe('split bars and columns of record chart on the model', () => {
  it('is a well-formed suite', () => {
    expect(() => assertConformanceSuite(recordChartSuite)).not.toThrow();
    expect(cases).toHaveLength(38);
  });

  it.each(rightKinds)('a right part built another way passes every case: %s', (kind) => {
    expect(cases.flatMap((v) => broken(v, runVector(v, undefined, kind)).map((key) => `${short(v.id)} ${key}`))).toEqual([]);
  });

  it.each(cases.map((v) => [short(v.id), v] as const))('a right part passes %s', (_, v) => {
    expect(broken(v, runVector(v))).toEqual([]);
  });

  it('every faulty sample has a line, and every line a faulty sample', () => {
    expect(lines.map((line) => line.words).sort()).toEqual([...samples].sort());
  });

  it.each(lines.map((line) => [line.words, line] as const))('%s breaks its keys in each case of its line', (words, line) => {
    expect(line.where.length).toBeGreaterThan(0);
    for (const name of line.where) {
      const v = cases.find((one) => short(one.id) === name);
      expect(v, name).toBeDefined();
      const due = line.keys.filter((key) => v!.observeVia.includes(key));
      expect(due.length, name).toBeGreaterThan(0);
      const wrong = broken(v!, runVector(v!, words));
      expect([name, due.filter((key) => !wrong.includes(key))]).toEqual([name, []]);
    }
  });

  it('every key of every case is broken by a line of its own', () => {
    const left = cases.flatMap((v) => v.observeVia
      .filter((key) => !lines.some((line) => line.where.includes(short(v.id)) && line.keys.includes(key)))
      .map((key) => `${short(v.id)} ${key}`));
    expect(left).toEqual([]);
  });
});
