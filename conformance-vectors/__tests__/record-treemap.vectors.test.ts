import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { recordTreemapSuite } from '../record-treemap.vectors.js';
import { assertConformanceSuite } from '../schema.js';
import { amountText, choices, runVector, samples, type Sample } from './record-treemap.fixture.js';
import { asTheContractSays, eachOnItsOwnPage } from './refused-presses.js';

const short = (id: string) => id.replace('record-treemap/', '');
const cases = recordTreemapSuite.vectors;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The keys of the case that do not come out as expected. */
function broken(v: (typeof cases)[number], got: Record<string, unknown>) {
  return v.observeVia.filter((key) => !same(got[key], (v.expect as Record<string, unknown>)[key]));
}

const contractPath = join(dirname(fileURLToPath(import.meta.url)), '../record-treemap-harness-contract.md');
const contract = readFileSync(contractPath, 'utf8');
const rows = (from: string, to: string | undefined, head: string) => contract
  .slice(contract.indexOf(from), to === undefined ? contract.length : contract.indexOf(to))
  .split('\n')
  .filter((line) => line.startsWith('| ') && !line.startsWith(head))
  .map((line) => line.split('|').map((cell) => cell.trim()).slice(1));
const quoted = (cell: string) => [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
const lines = rows('## Faulty samples', '## Not graded', '| Faulty')
  .map(([words, where, keys]) => ({ words: words as Sample, where: quoted(where), keys: quoted(keys) }));

describe('record treemap on the model', () => {
  // The sum drawn in these three is not short, or not in sight: the table may leave it out, but not get it wrong.
  it.each([
    ['short/a-hidden-amount-stays-out', undefined],
    ['short/a-sub-1e-20-value-stays-nonzero', 'writes a tiny sum in its table as zero'],
    ['sum/short-and-out-of-sight', 'writes the short sum in its table'],
  ] as const)('%s takes a table without the sum and rejects a wrong sum there', (id, wrong) => {
    const v = cases.find((one) => short(one.id) === id)!;
    expect(broken(v, runVector(v, 'puts no full sum in its table'))).toEqual([]);
    if (wrong) expect(broken(v, runVector(v, wrong))).toContain('sumInTableIfAny');
  });

  it('amountText-preserves-sub-1e-20-values', () => {
    for (const n of [1e-20, 1e-21, 1.2345e-25, Number.MIN_VALUE]) {
      for (const lang of ['en', 'de', 'ja']) {
        for (const form of ['full', 'short', 'short, cut down'] as const) {
          const written = amountText([n, form], lang);
          expect(Number(written.replace(',', '.'))).toBe(n);
        }
      }
    }
  });

  it('is a well-formed suite', () => {
    expect(() => assertConformanceSuite(recordTreemapSuite)).not.toThrow();
    expect(cases).toHaveLength(188);
  });

  it('reports the series on an unassigned box instead of filtering it out', () => {
    const v = cases.find((one) => short(one.id) === 'colour/other-and-the-unassigned-stay-neutral')!;
    const got = runVector(v, 'colours the unassigned by its number');
    expect(got.boxSeries).toEqual({ 0: 1, 1: 4 });
    expect(broken(v, got)).toContain('boxColours');
  });

  it('asks for the zero-based series on an unassigned box whose colour stays neutral', () => {
    const v = cases.find((one) => short(one.id) === 'colour/other-and-the-unassigned-stay-neutral')!;
    const got = runVector(v);
    expect([got.boxSeries, got.rowSeries]).toEqual([{ 0: 1, 1: 4 }, { 0: 1, 1: 4, 2: 2, 3: 3 }]);
    expect(broken(v, got)).toEqual([]);
    expect(broken(v, runVector(v, 'leaves the number off beside something unassigned'))).toContain('boxSeries');
  });

  it.each([...choices])('a right part that %s passes every case', (choice) => {
    for (const v of cases) expect(broken(v, runVector(v, undefined, asTheContractSays, [choice])), short(v.id)).toEqual([]);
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

  it('every amount-format attribute has a hidden-absence invariance case', () => {
    const changes = new Set(cases.flatMap((v) => v.steps.flatMap((step) => {
      const attributes = (step as { attributes?: Record<string, unknown> }).attributes ?? {};
      return Object.keys(attributes).filter((key) => key === 'number');
    })));
    expect([...changes]).toEqual(['number']);
    for (const attribute of changes) {
      expect(cases.some((v) => {
        const render = v.steps[0] as { attributes?: Record<string, unknown>; properties?: { absences?: unknown[] } };
        return render.attributes?.[attribute] === 'compact' && (JSON.stringify(render.properties?.absences) ?? '').includes('hidden')
          && v.expect.sameWhateverHidden === true;
      }), attribute).toBe(true);
    }
  });

  it('no returned observation contains a hidden amount', () => {
    for (const v of cases) {
      const changed = structuredClone(v);
      const render = changed.steps[0] as { lang?: string; properties?: { absences?: unknown[]; values?: unknown[] } };
      const properties = render.properties;
      const sentinels: number[] = [];
      properties?.values?.forEach((_, i, values) => {
        if (/"reason":"hidden"|"hidden":true/.test(JSON.stringify(properties.absences?.[i]) ?? '')) {
          const sentinel = 9876543210123 + i;
          values[i] = sentinel;
          sentinels.push(sentinel);
        }
      });
      if (!sentinels.length) continue;
      const got = runVector(changed);
      expect(got, short(v.id)).toEqual(runVector(v));
      for (const sentinel of sentinels) {
        for (const [key, observation] of Object.entries(got)) {
          expect(JSON.stringify(observation), `${short(v.id)}:${key}`).not.toContain(String(sentinel));
          expect(JSON.stringify(observation), `${short(v.id)}:${key}`)
            .not.toContain(amountText([sentinel, 'full'], render.lang ?? 'en'));
        }
      }
    }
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

  it('a part that draws every box opens nothing for "other", and its sum keeps its words', () => {
    const v = cases.find((one) => short(one.id) === 'sum/of-opened-other-with-the-open-record-partly-known')!;
    const got = runVector(v, 'ignores max-boxes');
    expect([got.sumSeenSays, got.sumToldSays]).toEqual([v.expect.sumSeenSays, v.expect.sumToldSays]);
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

  it('every rule has a line under rules and cases', () => {
    const named = rows('## Rules and cases', undefined, '| Rule').map(([rule]) => rule);
    for (let n = 1; n <= 13; n += 1) expect(named).toContain(`RM-${n}`);
    expect(named).toContain('RV-19');
  });
});
