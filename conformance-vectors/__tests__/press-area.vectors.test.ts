import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { pressAreaSuite } from '../press-area.vectors.js';
import { assertConformanceSuite } from '../schema.js';
import { conformanceSuites } from '../index.js';
import { runVector, samples, type Sample } from './press-area.fixture.js';

const short = (id: string) => id.replace('press-area/part/', '');
const cases = pressAreaSuite.vectors;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** What each faulty sample gives in every case, worked out once: several tests ask for it. */
const results = new Map<Sample, Record<string, unknown>[]>();
function resultsOf(words: Sample) {
  const found = results.get(words) ?? cases.map((v) => runVector(v, words));
  results.set(words, found);
  return found;
}

/** The keys of the case that do not come out as expected. */
function broken(v: (typeof cases)[number], got: Record<string, unknown>) {
  return v.observeVia.filter((key) => !same(got[key], (v.expect as Record<string, unknown>)[key]));
}

const contractPath = join(dirname(fileURLToPath(import.meta.url)), '../press-area-harness-contract.md');
const contract = readFileSync(contractPath, 'utf8');
const section = (heading: string) => {
  const from = contract.indexOf(heading);
  const to = contract.indexOf('\n## ', from + heading.length);
  return contract.slice(from, to < 0 ? undefined : to).split('\n').filter((line) => line.startsWith('| '));
};
const quoted = (cell: string) => [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1]!);
const lines = section('## Faulty samples')
  .filter((line) => !line.startsWith('| Faulty'))
  .map((line) => {
    const cells = line.split('|').map((cell) => cell.trim());
    return { words: cells[1] as Sample, where: quoted(cells[2] ?? ''), keys: quoted(cells[3] ?? '') };
  });

describe('the press area on the model', () => {
  it('is a well-formed suite, and registered', () => {
    expect(() => assertConformanceSuite(pressAreaSuite)).not.toThrow();
    expect(conformanceSuites).toContain(pressAreaSuite);
    expect(cases).toHaveLength(145);
  });

  it.each(cases.map((v) => [short(v.id), v] as const))('a right part passes %s', (_, v) => {
    expect(broken(v, runVector(v))).toEqual([]);
  });

  it.each(cases.map((v) => [short(v.id), v] as const))('so does one that does nothing where a press gives way: %s', (_, v) => {
    expect(broken(v, runVector(v, undefined, { givesWay: 'nothing' }))).toEqual([]);
  });

  it('every faulty sample has a line, and every line a faulty sample', () => {
    expect([...new Set(lines.map((line) => line.words))].sort()).toEqual([...samples].sort());
  });

  it.each(samples)('fails the cases of its lines and no other: %s', (words) => {
    const named = lines.filter((line) => line.words === words).flatMap((line) => line.where);
    expect(cases.filter((v, at) => broken(v, resultsOf(words)[at]!).length > 0).map((v) => short(v.id)).sort()).toEqual([...named].sort());
  });

  it.each(lines.map((line) => [line.words, line.where.join(' '), line] as const))('%s breaks exactly the keys of its line in %s', (words, _, line) => {
    expect(line.where).toHaveLength(1);
    const at = cases.findIndex((one) => short(one.id) === line.where[0]);
    expect(broken(cases[at]!, resultsOf(words)[at]!).sort()).toEqual([...line.keys].sort());
  });

  it('no two samples give the same result everywhere', () => {
    const written = samples.map((words) => JSON.stringify(resultsOf(words)));
    expect(new Set(written).size).toBe(samples.length);
  });

  it('every case has a sample of its own', () => {
    expect(cases.map((v) => short(v.id)).filter((name) => !lines.some((line) => line.where.includes(name)))).toEqual([]);
  });

  it('every key is defined once and broken by a sample', () => {
    const defined = section('## What a driver returns').filter((line) => line.startsWith('| `'))
      .map((line) => quoted(line.split('|')[1] ?? '')[0]);
    const asked = [...new Set(cases.flatMap((v) => v.observeVia))];
    expect([...defined].sort()).toEqual([...asked].sort());
    expect(asked.filter((key) => !lines.some((line) => line.keys.includes(key)))).toEqual([]);
  });

  it('every case stands in a rule line', () => {
    const named = section('## Rules, their cases').flatMap((line) => quoted(line.split('|')[2] ?? ''));
    expect([...named].sort()).toEqual(cases.map((v) => short(v.id)).sort());
    expect(section('## Rules, their cases').filter((line) => line.startsWith('| PA-'))).toHaveLength(9);
  });
});
