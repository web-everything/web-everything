import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { dataStateSuite } from '../data-state.vectors.js';
import { assertConformanceSuite } from '../schema.js';
import { conformanceSuites } from '../index.js';
import { runVector, samples, variants, type Sample } from './data-state.fixture.js';

const short = (id: string) => id.replace('data-state/line/', '');
const cases = dataStateSuite.vectors;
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

const contractPath = join(dirname(fileURLToPath(import.meta.url)), '../data-state-harness-contract.md');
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

describe('the state of the data on the model', () => {
  it('is a well-formed suite, and registered', () => {
    expect(() => assertConformanceSuite(dataStateSuite)).not.toThrow();
    expect(conformanceSuites).toContain(dataStateSuite);
    expect(cases).toHaveLength(278);
  });

  it.each(cases.map((v) => [short(v.id), v] as const))('a right part passes %s', (_, v) => {
    expect(broken(v, runVector(v))).toEqual([]);
  });

  it.each(variants)('passes every case: a right part that %s', (way) => {
    expect(cases.filter((v) => broken(v, runVector(v, undefined, way)).length > 0).map((v) => short(v.id))).toEqual([]);
  });

  it.each([
    ['Europe/Paris', '1900-01-01T23:49:00Z', '1900-01-01T23:51:00Z', ['1900-1-1', '1900-1-2']],
    ['Europe/Paris', '1900-12-31T23:49:00Z', '1900-12-31T23:51:00Z', ['1900-12-31', '1901-1-1']],
    ['Africa/Monrovia', '1971-06-01T00:44:00Z', '1971-06-01T00:44:45Z', ['1971-5-31', '1971-6-1']],
    ['Europe/Paris', '1900-01-02T23:50:38.999Z', '1900-01-02T23:50:39.000Z', ['1900-1-2', '1900-1-3']],
    ['UTC', '1900-01-01T23:49:00Z', '1900-01-01T23:51:00Z', ['1900-1-1', '1900-1-1']],
  ] as const)('keeps distinct local days within one UTC quarter-hour: %s %s', (zone, before, after, expectedDays) => {
    const day = (at: string) => {
      const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: zone, year: 'numeric', month: 'numeric', day: 'numeric',
      }).formatToParts(Date.parse(at));
      const of = (type: string) => parts.find((part) => part.type === type)!.value;
      return { year: of('year'), day: `${of('year')}-${of('month')}-${of('day')}` };
    };
    expect([day(before).day, day(after).day]).toEqual(expectedDays);
    // Repeat both comparisons so the shared cache is exercised on warm reads too.
    for (const from of [before, after, after, before]) {
      const then = day(before);
      const today = day(from);
      const shown = then.year !== today.year ? 'year' : then.day !== today.day ? 'day' : 'time';
      const got = runVector({
        ...cases[0]!,
        steps: [{ do: 'render', part: 'data-state', zone, lines: [{
          id: 'one', attributes: { 'as-of': before, from, full: true },
        }] }],
        observeVia: ['seen'],
        expect: {},
      });
      expect(got.seen).toEqual([expect.arrayContaining([
        { own: 'exact', at: before, shown },
      ])]);
    }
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
  });
});
