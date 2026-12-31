import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { recordLanesSuite } from '../record-lanes.vectors.js';
import { assertConformanceSuite } from '../schema.js';
import { runVector, samples, type Sample } from './record-lanes.fixture.js';
import { eachOnItsOwnPage } from './refused-presses.js';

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
    expect(cases).toHaveLength(47);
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

  const hides = (entry: unknown): boolean => Array.isArray(entry)
    ? entry.some(hides)
    : entry !== null && typeof entry === 'object'
      && (('reason' in entry && entry.reason === 'hidden') || ('hidden' in entry && entry.hidden === true));
  const hiddenCases = cases.filter((v) => v.steps.some((step) =>
    (step.properties as { absences?: unknown[] } | undefined)?.absences?.some(hides)));

  describe.each([
    ['reason', { reason: 'hidden' }],
    ['flag', { hidden: true }],
    ['later entry', [{ reason: 'unknown' }, { reason: 'hidden' }]],
    ['later flag', [{ reason: 'unknown' }, { hidden: true }]],
  ] as const)('hidden labels expressed by %s', (_, absence) => {
    it.each(hiddenCases.map((v) => [short(v.id), v] as const))('preserves every hidden effect in %s', (_, v) => {
      const equivalent = {
        ...v,
        steps: v.steps.map((step) => {
          const properties = step.properties as Record<string, unknown> | undefined;
          const absences = properties?.absences as unknown[] | undefined;
          return absences ? {
            ...step,
            properties: { ...properties, absences: absences.map((entry) => hides(entry) ? absence : entry) },
          } : step;
        }),
      };
      expect(broken(equivalent, runVector(equivalent))).toEqual([]);
      expect(runVector(equivalent)).toEqual(runVector(v));
    });
  });

  const withLink = (link: string) => {
    const v = cases.find((one) => short(one.id) === 'links/a-refused-link-keeps-its-label-and-says-so')!;
    const step = v.steps[0];
    return { ...v, steps: [{ ...step, properties: { ...(step.properties as Record<string, unknown>), links: [link] } }] };
  };

  it.each([
    'javascript:void(0)', 'JaVaScRiPt:void(0)', 'java\nscript:void(0)',
    'data:text/html,<script></script>', 'vbscript:msgbox(1)', 'mailto:review@example.invalid',
    'ftp://other.example/shifts/7', 'custom:record',
    'https://someone@other.example/shifts/7', 'https://:secret@other.example/shifts/7',
  ])('refuses %s and detects a script following it', (link) => {
    const v = withLink(link);
    expect(runVector(v)).toMatchObject({ linkTargets: [], originsShown: [null], rowLabels: ['Cover'] });
    expect(runVector(v, 'follows a refused address by a script').linkTargets).toEqual(['refused, but followed']);
  });

  it.each([
    ['/shifts/7', 'https://app.example/shifts/7'],
    ['//other.example/shifts/7', 'https://other.example/shifts/7'],
    ['http://other.example/shifts/7', 'http://other.example/shifts/7'],
    ['HTTPS://other.example/shifts/7', 'https://other.example/shifts/7'],
  ])('opens the allowed web address %s', (link, target) => {
    const v = withLink(link);
    expect(runVector(v).linkTargets).toEqual([target]);
    expect(runVector(v, 'follows a refused address by a script').linkTargets).toEqual([target]);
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
    for (const [prefix, count] of [['RN', 10], ['RV', 18], ['RS', 4]] as const) {
      for (let n = 1; n <= count; n += 1) expect(named).toContain(`${prefix}-${n}`);
    }
  });
});
