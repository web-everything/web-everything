import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { recordLanesSuite } from '../record-lanes.vectors.js';
import { assertConformanceSuite } from '../schema.js';
import { runVector, samples, type Sample } from './record-lanes.fixture.js';

const short = (id: string) => id.replace('record-lanes/', '');
const cases = recordLanesSuite.vectors;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The keys of the case that do not come out as expected. */
function broken(v: (typeof cases)[number], got: Record<string, unknown>) {
  return v.observeVia.filter((key) => !same(got[key], (v.expect as Record<string, unknown>)[key]));
}

const contractPath = join(dirname(fileURLToPath(import.meta.url)), '../record-lanes-harness-contract.md');
const contract = readFileSync(contractPath, 'utf8');
const rows = (from: string, to: string | undefined, head: string) => contract
  .slice(contract.indexOf(from), to === undefined ? contract.length : contract.indexOf(to))
  .split('\n')
  .filter((line) => line.startsWith('| ') && !line.startsWith(head))
  .map((line) => line.split('|').map((cell) => cell.trim()).slice(1));
const quoted = (cell: string) => [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
const lines = rows('## Faulty samples', '## Not graded', '| Faulty')
  .map(([words, where, keys]) => ({ words: words as Sample, where: quoted(where), keys: quoted(keys) }));

describe('record lanes on the model', () => {
  it('is a well-formed suite', () => {
    expect(() => assertConformanceSuite(recordLanesSuite)).not.toThrow();
    expect(cases).toHaveLength(41);
  });

  it.each(cases.map((v) => [short(v.id), v] as const))('a right part passes %s', (_, v) => {
    expect(broken(v, runVector(v))).toEqual([]);
  });

  it('every faulty sample has a line, and every line a faulty sample', () => {
    expect([...new Set(lines.map((line) => line.words))].sort()).toEqual([...samples].sort());
  });

  it.each(samples)('fails the cases of its lines and no other: %s', (words) => {
    const named = lines.filter((line) => line.words === words).flatMap((line) => line.where);
    expect(cases.filter((v) => broken(v, runVector(v, words)).length > 0).map((v) => short(v.id)).sort()).toEqual([...named].sort());
  });

  it.each(lines.map((line) => [line.words, line.where.join(' '), line] as const))('%s breaks every key of its line in %s', (words, _, line) => {
    expect(line.where).toHaveLength(1);
    const v = cases.find((one) => short(one.id) === line.where[0])!;
    const wrong = broken(v, runVector(v, words));
    expect(line.keys.filter((key) => !wrong.includes(key))).toEqual([]);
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
    for (const [prefix, count] of [['RN', 10], ['RV', 17], ['RS', 4]] as const) {
      for (let n = 1; n <= count; n += 1) expect(named).toContain(`${prefix}-${n}`);
    }
  });
});
