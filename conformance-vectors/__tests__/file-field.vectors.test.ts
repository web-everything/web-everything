import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fileFieldSuite } from '../file-field.vectors.js';
import { assertConformanceSuite } from '../schema.js';
import { holds, runVector, samples, type Sample } from './file-field.fixture.js';

const short = (id: string) => id.replace('file-field/field/', '');
const cases = fileFieldSuite.vectors;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The keys of the case that do not come out as expected. */
function broken(v: (typeof cases)[number], got: Record<string, unknown>) {
  return v.observeVia.filter((key) => !same(got[key], (v.expect as Record<string, unknown>)[key]));
}

const contractPath = join(dirname(fileURLToPath(import.meta.url)), '../file-field-harness-contract.md');
const contract = readFileSync(contractPath, 'utf8');
const section = (heading: string) => {
  const from = contract.indexOf(heading);
  const to = contract.indexOf('\n## ', from + heading.length);
  return contract.slice(from, to < 0 ? undefined : to).split('\n').filter((line) => line.startsWith('| '));
};
const quoted = (cell: string) => [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
const lines = section('## Faulty samples')
  .filter((line) => !line.startsWith('| Faulty'))
  .map((line) => {
    const [, words, where, keys] = line.split('|').map((cell) => cell.trim());
    return { words: words as Sample, where: quoted(where), keys: quoted(keys) };
  });

describe('the file field on the model', () => {
  it('is a well-formed suite', () => {
    expect(() => assertConformanceSuite(fileFieldSuite)).not.toThrow();
    expect(cases).toHaveLength(128);
  });

  it.each(cases.map((v) => [short(v.id), v] as const))('a right part passes %s', (_, v) => {
    expect(broken(v, runVector(v))).toEqual([]);
  });

  it.each([
    ['writes a size with one decimal', { oneDecimal: true }],
    ['has a small button to take away with room round it', { smallButtonWithRoom: true }],
    ['draws a large label at 3.5 to 1', { largeLabelAtThree: true }],
  ] as const)('so does one that %s', (_, right) => {
    expect(cases.filter((v) => broken(v, runVector(v, undefined, right)).length > 0).map((v) => short(v.id))).toEqual([]);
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
    expect(broken(v, runVector(v, words))).toEqual(line.keys);
  });

  it.each([
    ['at most 5 MB', '5 MB', true], ['at most 5.0 MB', '5 MB', true], ['5MB', '5 MB', true],
    ['5,000,000 bytes', '5 MB', true], ['5000 kB', '5 MB', true],
    ['4 MB', '5 MB', false], ['4.9 MB', '5 MB', false], ['15 MB', '5 MB', false], ['5.1 MB', '5 MB', false],
    ['1,5 MB', '5 MB', false], ['1.5 MB', '5 MB', false], ['1e5 MB', '5 MB', false], ['v5 MB', '5 MB', false],
    ['5 MBit', '5 MB', false], ['no size', '5 MB', false],
    ['5.99 MB', '5999999 B', true], ['5.9 MB', '5999999 B', true], ['5 MB', '5999999 B', true],
    ['6 MB', '5999999 B', false], ['6.0 MB', '5999999 B', false],
    ['5.9999994 MB', '5999999 B', false], ['5.9999990 MB', '5999999 B', true], ['5.9999991 MB', '5999999 B', false],
    ['at most 5.9 MB; it has 15 MB', '5999999 B', true], ['<b>bold.txt', '<b>', true],
    ['0 MB', '1 B', false], ['0 MB', '2 kB', false], ['0.0 MB', '1 B', false], ['0 kB', '999 B', false],
    ['0.9 kB', '999 B', true], ['-5 MB', '5 MB', false], ['at most -5 MB', '5 MB', false], ['(−5 MB)', '5 MB', false],
    ['-5,000,000 bytes', '5 MB', false], ['up to – 5 MB', '5 MB', true], ['up to - 5 MB', '5 MB', true],
    ['up to –5 MB', '5 MB', true], ['PDF-5 MB', '5 MB', true], ['1-5 MB', '5 MB', true],
  ] as const)('whether “%s” holds “%s”: %s', (words, entry, held) => {
    expect(holds(words, entry)).toBe(held);
  });

  it.each([['0 MB', '1 B'], ['-5 MB', '5 MB']] as const)('“%s” still counts as written where “%s” must be absent', (words, entry) => {
    expect(holds(words, entry, true)).toBe(true);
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
      .map((line) => quoted(line.split('|')[1])[0]);
    const asked = [...new Set(cases.flatMap((v) => v.observeVia))];
    expect([...defined].sort()).toEqual([...asked].sort());
    expect(asked.filter((key) => !lines.some((line) => line.keys.includes(key)))).toEqual([]);
  });
});
