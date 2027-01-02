import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { recordSeriesSuite } from '../record-series.vectors.js';
import { assertConformanceSuite } from '../schema.js';
import { rightKinds, runVector, samples, type Sample } from './record-series.fixture.js';

const short = (id: string) => id.replace('record-series/small/', '');
const cases = recordSeriesSuite.vectors;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The keys of the case that do not come out as expected. */
function broken(v: (typeof cases)[number], got: Record<string, unknown>) {
  return v.observeVia.filter((key) => !same(got[key], (v.expect as Record<string, unknown>)[key]));
}

const contractPath = join(dirname(fileURLToPath(import.meta.url)), '../record-series-harness-contract.md');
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

describe('small form of record series on the model', () => {
  it('is a well-formed suite', () => {
    expect(() => assertConformanceSuite(recordSeriesSuite)).not.toThrow();
    expect(cases).toHaveLength(74);
  });

  it.each(rightKinds)('a right part built another way passes every case: %s', (kind) => {
    expect(cases.flatMap((v) => broken(v, runVector(v, undefined, kind)).map((key) => `${short(v.id)} ${key}`))).toEqual([]);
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

  it('no list or object of one case is shared with its expected values or with another case', () => {
    const seen = new Map<object, string>();
    const shared: string[] = [];
    const visit = (value: unknown, where: string) => {
      if (typeof value !== 'object' || value === null) return;
      if (seen.has(value)) shared.push(`${seen.get(value)} and ${where}`);
      seen.set(value, where);
      for (const [key, inner] of Object.entries(value)) visit(inner, `${where}.${key}`);
    };
    for (const v of cases) {
      visit(v.steps, `${short(v.id)} steps`);
      visit(v.expect, `${short(v.id)} expect`);
    }
    expect(shared).toEqual([]);
  });

  it('every host wording in thousands states the number it stands for (RC-11)', () => {
    const off = cases.flatMap((v) => {
      const p = (v.steps[0] as unknown as { properties: { values?: unknown[]; texts?: unknown[] } }).properties;
      return (p.texts ?? []).flatMap((text, i) => (typeof text === 'string' && /^[\d.]+k$/.test(text)
        && Math.round(parseFloat(text) * 1000) !== p.values?.[i] ? [`${short(v.id)} ${text} for ${p.values?.[i]}`] : []));
    });
    expect(off).toEqual([]);
  });

  it('every faulty sample has a line, and every line a faulty sample', () => {
    expect([...new Set(lines.map((line) => line.words))].sort()).toEqual([...samples].sort());
  });

  it.each(samples)('fails the cases and keys of its lines and no other: %s', (words) => {
    const due = lines.filter((line) => line.words === words)
      .flatMap((line) => line.where.map((name) => `${name} ${[...line.keys].sort().join(' ')}`));
    const got = cases.map((v) => [short(v.id), broken(v, runVector(v, words)).sort()] as const)
      .filter(([, keys]) => keys.length > 0).map(([name, keys]) => `${name} ${keys.join(' ')}`);
    expect(got.sort()).toEqual(due.sort());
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
