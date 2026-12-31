import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { recordTableSuite } from '../record-table.vectors.js';
import { assertConformanceSuite } from '../schema.js';
import { runVector, samples, type Sample } from './record-table.fixture.js';
import { eachOnItsOwnPage } from './refused-presses.js';

const short = (id: string) => id.replace('record-table/', '');
const cases = recordTableSuite.vectors;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The keys of the case that do not come out as expected. */
function broken(v: (typeof cases)[number], got: Record<string, unknown>) {
  return v.observeVia.filter((key) => !same(got[key], (v.expect as Record<string, unknown>)[key]));
}

const contractPath = join(dirname(fileURLToPath(import.meta.url)), '../record-table-harness-contract.md');
const contract = readFileSync(contractPath, 'utf8');
const rows = (from: string, to: string, head: string) => contract
  .slice(contract.indexOf(from), contract.indexOf(to))
  .split('\n')
  .filter((line) => line.startsWith('| ') && !line.startsWith(head))
  .map((line) => line.split('|').map((cell) => cell.trim()).slice(1));
const quoted = (cell: string) => [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
const lines = rows('## Faulty samples', '## Not graded', '| Faulty')
  .map(([words, where, keys]) => ({ words: words as Sample, where: quoted(where), keys: quoted(keys) }));

describe('record table on the model', () => {
  it('is a well-formed suite', () => {
    expect(() => assertConformanceSuite(recordTableSuite)).not.toThrow();
    expect(cases).toHaveLength(81);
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

  describe.each(['wraps', 'opens'] as const)('a right part that %s', (way) => {
    it.each(cases.map((v) => [short(v.id), v] as const))('passes %s', (_, v) => {
      expect(broken(v, runVector(v, undefined, undefined, way))).toEqual([]);
    });
  });

  describe('beside an element, the other cells follow the rules of a table without one', () => {
    const element = (name: string) => cases.find((v) => short(v.id) === `element/${name}`)!;
    const withColumn = (name: string, at: number, properties: Record<string, unknown>) => {
      const v = element(name);
      const first = v.steps[0] as unknown as { columns: { properties: Record<string, unknown> }[] };
      const columns = first.columns.map((c, i) => (i === at ? { ...c, properties: { ...c.properties, ...properties } } : c));
      return runVector({ ...v, steps: [{ ...v.steps[0], columns }, ...v.steps.slice(1)] });
    };

    it.each([[{ hidden: true }], [[{ reason: 'none' }, { reason: 'hidden' }]]])('hidden wins, however it is given: %j', (entry) => {
      expect(withColumn('hidden-wins', 1, { absences: [entry] })).toMatchObject({ elementsIn: [], whyNot: ['hidden'], warned: true });
    });

    const refusals = [false, { kind: 'address', state: 'refused', reason: 'policy' }, { href: '/reviews/7' }];
    const inPlaceOfTheLink = (link: unknown, change: Record<string, unknown>) => {
      const v = element('a-refused-link-does-not-come-back-in-an-element');
      const first = v.steps[0] as unknown as { columns: { properties: Record<string, unknown> }[]; elements: Record<string, unknown>[] };
      const columns = first.columns.map((c, i) => (i === 1 ? { ...c, properties: { ...c.properties, links: [link, link] } } : c));
      const elements = first.elements.map((one, i) => (i === 0 ? { ...one, ...change } : one));
      return runVector({ ...v, steps: [{ ...v.steps[0], columns, elements }] });
    };

    it.each(refusals)('a link refused as %j does not come back in a link or a closed element', (link) => {
      const kept = { elementsIn: [[1, 'review', 'm']], linkTargets: [], warned: true };
      expect(inPlaceOfTheLink(link, {})).toMatchObject({ ...kept, whyNot: [], refusedSaid: [true, true] });
      expect(inPlaceOfTheLink(link, { kind: 'closed' })).toMatchObject({ ...kept, whyNot: ['unreadable'] });
      expect(inPlaceOfTheLink(link, { kind: 'closed', name: 'Price rounding' })).toMatchObject({ ...kept, whyNot: [] });
    });

    it('an absent link refuses nothing', () => {
      expect(inPlaceOfTheLink({ kind: 'address', state: 'absent' }, {})).toMatchObject({
        elementsIn: [[0, 'review', 'l'], [1, 'review', 'm']], refusedSaid: [false, false], warned: false,
      });
    });

    it('draws as many records as the longest list has', () => {
      expect(withColumn('a-button-works', 1, { values: [null, 'later'] })).toMatchObject({
        elementsIn: [[0, 'act', 'b']], whyNot: ['none'], rowHeaders: ['Ada', ''],
      });
    });

    it.each([[null, ['none']], [Number.NaN, ['unreadable']], [true, []]] as const)('says a value that is no text: %s', (value, whyNot) => {
      const got = withColumn('a-button-works', 0, { values: [value] });
      expect(got.whyNot).toEqual(whyNot);
      expect(got.rowHeaders).toEqual([value === true ? 'Yes' : '']);
    });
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
    expect(line.keys.length).toBeGreaterThan(0);
    const v = cases.find((one) => short(one.id) === line.where[0])!;
    expect(line.keys.filter((key) => !v.observeVia.includes(key))).toEqual([]);
    const wrong = broken(v, runVector(v, words));
    expect(line.keys.filter((key) => !wrong.includes(key))).toEqual([]);
  });

  it('a driver that presses each refused link once, on a page of its own, misses one that is followed later', () => {
    const later: Sample = 'follows a refused address on a later press only';
    const own = lines.filter((line) => line.words === later);
    expect(own.length).toBeGreaterThan(0);
    for (const line of own) {
      const v = cases.find((one) => short(one.id) === line.where[0])!;
      expect(broken(v, runVector(v, later, eachOnItsOwnPage))).toEqual([]);
      expect(broken(v, runVector(v, later))).toEqual(['linkTargets']);
      expect(broken(v, runVector(v, 'follows a refused address by a script', eachOnItsOwnPage))).toEqual(['linkTargets']);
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

  it('every rule of the page has a line under rules and cases', () => {
    const named = rows('## Rules and cases', '## Running them', '| Rule').map(([rule]) => rule);
    for (const [prefix, count] of [['RV', 18],['RS', 4], ['RT', 11]] as const) {
      for (let n = 1; n <= count; n += 1) expect(named).toContain(`${prefix}-${n}`);
    }
  });
});
