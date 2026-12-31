import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { statusLineSuite } from '../status-line.vectors.js';
import { assertConformanceSuite } from '../schema.js';
import { conformanceSuites } from '../index.js';
import { runVector, samples, type Sample } from './status-line.fixture.js';

const short = (id: string) => id.replace('status-line/line/', '');
const cases = statusLineSuite.vectors;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The keys of the case that do not come out as expected. */
function broken(v: (typeof cases)[number], got: Record<string, unknown>) {
  return v.observeVia.filter((key) => !same(got[key], (v.expect as Record<string, unknown>)[key]));
}

const contractPath = join(dirname(fileURLToPath(import.meta.url)), '../status-line-harness-contract.md');
const contract = readFileSync(contractPath, 'utf8');
const section = (heading: string) => {
  const from = contract.indexOf(heading);
  const to = contract.indexOf('\n## ', from + heading.length);
  return contract.slice(from, to < 0 ? undefined : to).split('\n').filter((line) => line.startsWith('| '));
};
const quoted = (cell: string) => [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1] ?? '');
const lines = section('## Faulty samples')
  .filter((line) => !line.startsWith('| Faulty'))
  .map((line) => {
    const [, words = '', where = '', keys = ''] = line.split('|').map((cell) => cell.trim());
    return { words: words as Sample, where: quoted(where), keys: quoted(keys) };
  });

describe('the status line on the model', () => {
  it('is a well-formed suite, and registered', () => {
    expect(() => assertConformanceSuite(statusLineSuite)).not.toThrow();
    expect(conformanceSuites).toContain(statusLineSuite);
    expect(cases).toHaveLength(126);
  });

  it.each(cases.map((v) => [short(v.id), v] as const))('a right part passes %s', (_, v) => {
    expect(broken(v, runVector(v))).toEqual([]);
  });

  it.each(cases.map((v) => [short(v.id), v] as const))('so does one that had heard the reader before its first line: %s', (_, v) => {
    expect(broken(v, runVector(v, undefined, true))).toEqual([]);
  });

  it.each(cases.map((v) => [short(v.id), v] as const))('so does one where the last line in the page speaks first: %s', (_, v) => {
    expect(broken(v, runVector(v, undefined, false, true))).toEqual([]);
  });

  it('every faulty sample has a line, and every line a faulty sample', () => {
    expect([...new Set(lines.map((line) => line.words))].sort()).toEqual([...samples].sort());
  });

  it.each(samples)('fails the cases of its lines and no other: %s', (words) => {
    const named = lines.filter((line) => line.words === words).flatMap((line) => line.where);
    expect(cases.filter((v) => broken(v, runVector(v, words)).length > 0).map((v) => short(v.id)).sort()).toEqual([...named].sort());
  });

  it.each(lines.map((line) => [line.words, line.where.join(' '), line] as const))('%s breaks exactly the keys of its line in %s', (words, _, line) => {
    expect(line.where).toHaveLength(1);
    const v = cases.find((one) => short(one.id) === line.where[0])!;
    expect(broken(v, runVector(v, words)).sort()).toEqual([...line.keys].sort());
  });

  it('no two samples give the same result everywhere', () => {
    const results = samples.map((words) => JSON.stringify(cases.map((v) => runVector(v, words))));
    expect(new Set(results).size).toBe(samples.length);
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
  });
});
