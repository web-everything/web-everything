import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { inputFamilySuite } from '../input-family.vectors.js';
import { assertConformanceSuite } from '../schema.js';
import { runVector, samples, type Sample } from './input-family.fixture.js';

const short = (id: string) => id.replace('input-family/field/', '');
const cases = inputFamilySuite.vectors;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The keys of the case that do not come out as expected. */
function broken(v: (typeof cases)[number], got: Record<string, unknown>) {
  return v.observeVia.filter((key) => !same(got[key], (v.expect as Record<string, unknown>)[key]));
}

const contractPath = join(dirname(fileURLToPath(import.meta.url)), '../input-family-harness-contract.md');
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

describe('text field and number field on the model', () => {
  it('is a well-formed suite', () => {
    expect(() => assertConformanceSuite(inputFamilySuite)).not.toThrow();
    expect(cases).toHaveLength(34);
  });

  it.each(cases.map((v) => [short(v.id), v] as const))('a right part passes %s', (_, v) => {
    expect(broken(v, runVector(v))).toEqual([]);
  });

  it('a very small step is neither lost nor written with an exponent', () => {
    const tiny = (value: string) => ({
      ...cases.find((v) => short(v.id) === 'decimals-of-the-step')!,
      steps: [
        { do: 'render', part: 'number-field', attributes: { label: 'Rate', min: '0', step: '0.0000001', value } },
        { do: 'press', button: 'more' },
      ],
      expect: {},
      observeVia: ['value', 'typed'],
    }) as unknown as (typeof cases)[number];
    expect(runVector(tiny('0'))).toMatchObject({ value: 1e-7, typed: '0.0000001' });
    expect(runVector(tiny('0.0000002'))).toMatchObject({ value: 3e-7, typed: '0.0000003' });
  });

  it('a step past 100 decimal places is taken and written in full', () => {
    const got = runVector({
      ...cases.find((v) => short(v.id) === 'decimals-of-the-step')!,
      steps: [
        { do: 'render', part: 'number-field', attributes: { label: 'Rate', min: '0', step: '1e-101', value: '0' } },
        { do: 'press', button: 'more' },
      ],
      expect: {},
      observeVia: ['value', 'typed'],
    } as unknown as (typeof cases)[number]);
    expect(got).toMatchObject({ value: 1e-101, typed: `0.${'0'.repeat(100)}1` });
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
    expect(line.keys.filter((key) => !broken(v, runVector(v, words)).includes(key))).toEqual([]);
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
