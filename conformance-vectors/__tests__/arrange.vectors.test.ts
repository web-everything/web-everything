import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { arrangeSuite } from '../arrange.vectors.js';
import { assertConformanceSuite } from '../schema.js';
import { conformanceSuites } from '../index.js';
import { otherThemes, runVector, samples, tooEarly, unread, type Sample } from './arrange.fixture.js';

const short = (id: string) => id.replace('arrange/roles/', '');
const cases = arrangeSuite.vectors;
const sorted = (value: unknown) => JSON.stringify(value, (_, v: unknown) => (v && typeof v === 'object' && !Array.isArray(v)
  ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)))
  : v));

/** The keys of the case that do not come out as expected. */
function broken(v: (typeof cases)[number], got: Record<string, unknown>) {
  return v.observeVia.filter((key) => sorted(got[key]) !== sorted((v.expect as Record<string, unknown>)[key]));
}

const contractPath = join(dirname(fileURLToPath(import.meta.url)), '../arrange-harness-contract.md');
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
    const [, words = '', where = '', keys = ''] = line.split('|').map((cell) => cell.trim());
    return { words: words as Sample, where: quoted(where), keys: quoted(keys) };
  });
const results = new Map(samples.map((words) => [words, cases.map((v) => runVector(v, words))]));

describe('the layout roles on the model', () => {
  it('is a well-formed suite, and registered', () => {
    expect(() => assertConformanceSuite(arrangeSuite)).not.toThrow();
    expect(conformanceSuites).toContain(arrangeSuite);
    expect(cases).toHaveLength(185);
  });

  it.each(cases.map((v) => [short(v.id), v] as const))('a right implementation passes %s', (_, v) => {
    const got = runVector(v);
    expect(unread(got, v.expect as Record<string, unknown>)).toEqual([]);
    expect(broken(v, got)).toEqual([]);
  });

  it.each(Object.entries(otherThemes))('a right implementation passes every case with a theme of %s', (_, theme) => {
    expect(cases.filter((v) => broken(v, runVector(v, undefined, theme)).length > 0).map((v) => short(v.id))).toEqual([]);
  });

  it('accepts grid minima that are shares of the room with upper limits', () => {
    const theme = otherThemes['minimum cells that grow with the room up to a limit']!;
    const grids = cases.filter((v) => /^grid-min-cell-/.test(short(v.id)));
    expect(grids).toHaveLength(5);
    expect(grids.filter((v) => broken(v, runVector(v, undefined, theme)).length > 0).map((v) => short(v.id))).toEqual([]);
    for (const v of grids) {
      expect(broken(v, runVector(v, 'fits one cell fewer than fit', theme))).toContain('fitsAsMany');
      expect(broken(v, runVector(v, 'fits one cell more than fit', theme))).toContain('neverNarrower');
    }
  });

  it.each(['stack', 'cluster', 'grid', 'switcher', 'sidebar'])('checks hidden and closed hosts for %s with role-specific faults', (role) => {
    for (const [name, fault] of [
      ['hidden-host-stays-hidden', `shows a hidden host with ${role}`],
      ['closed-dialog-stays-closed', `shows a closed dialog with ${role}`],
      ['closed-popover-stays-closed', `shows a closed popover with ${role}`],
    ]) {
      const v = cases.find((one) => short(one.id) === `${role}-${name}`);
      expect(v, `${role}-${name}`).toBeDefined();
      expect(broken(v!, runVector(v!))).toEqual([]);
      expect(broken(v!, runVector(v!, fault as Sample))).toContain('hostHidden');
    }
  });

  it('a theme with two steps alike, or a smaller one after a larger, fails the case of its list', () => {
    const [usual] = Object.values(otherThemes) as [NonNullable<Parameters<typeof runVector>[2]>];
    const of = { gaps: 'gap-steps-never-get-smaller', cells: 'grid-larger-min-cell-never-narrower', thresholds: 'switcher-larger-threshold-never-narrower', sides: 'sidebar-larger-width-never-narrower' } as const;
    for (const [list, name] of Object.entries(of) as [keyof typeof of, string][]) {
      for (const less of [0, 1]) {
        const previous = usual[list]['lg']!;
        if (typeof previous !== 'number') throw new Error('this check needs a theme with fixed sizes');
        const theme = { ...usual, [list]: { ...usual[list], xl: previous - less } };
        const v = cases.find((one) => short(one.id) === name)!;
        expect([list, less, broken(v, runVector(v, undefined, theme))]).toEqual([list, less, ['readings']]);
      }
    }
  });

  it('shows a switch that begins only above the size only where a swept width equals a threshold', () => {
    const [first] = Object.values(otherThemes) as [NonNullable<Parameters<typeof runVector>[2]>];
    const between = { ...first, thresholds: { xs: 200.5, sm: 320.5, md: 480.5, lg: 640.5, xl: 900.5 } };
    const fails = (fault?: Sample, theme?: typeof first) => cases.filter((v) => broken(v, runVector(v, fault, theme)).length > 0);
    expect(fails(undefined, between)).toEqual([]);
    expect(fails('switches only above the threshold', between)).toEqual([]);
    expect(fails('switches only above the threshold').length).toBeGreaterThan(0);
  });

  it('fails a switcher beside one pixel too early where the size jumps just above the switching room', () => {
    const theme = otherThemes['thresholds that jump one pixel above a width where they fit']!;
    const v = cases.find((one) => short(one.id) === 'switcher-threshold-xs')!;
    expect(broken(v, runVector(v, undefined, theme))).toEqual([]);
    expect(broken(v, runVector(v, tooEarly, theme))).toContain('besideFromThreshold');
  });

  it('reports a key that it cannot read as incomplete, by its name', () => {
    const first = cases[0]!;
    const got = runVector({ ...first, observeVia: [...first.observeVia, 'colour'] });
    expect(unread(got)).toEqual(['colour']);
    const onTheWay = runVector({ ...first, steps: [...first.steps, { do: 'read', of: ['lines', 'colour'] }] });
    expect(unread(onTheWay)).toEqual(['colour']);
    const two = cases.find((v) => short(v.id) === 'stack-in-two-rooms')!;
    expect(unread(runVector({ ...two, observeVia: ['lines', 'colour'] }))).toEqual(['colour']);
    expect(unread({ lines: { first: [], second: undefined } })).toEqual(['lines']);
    expect(unread({ lines: { first: [], second: null } })).toEqual([]);
    const expected = two.expect as Record<string, unknown>;
    // A room that a driver leaves out, also where writing the result as text dropped it.
    const dropped = JSON.parse(JSON.stringify({ lines: { first: [], second: undefined }, fill: {} })) as Record<string, unknown>;
    expect(unread(dropped, expected)).toEqual(['lines', 'fill']);
    expect(unread({ readings: [{ lines: { first: [] } }] }, { readings: [expected] })).toEqual(['lines']);
  });

  it('every faulty sample has a line, and every line a faulty sample', () => {
    expect([...new Set(lines.map((line) => line.words))].sort()).toEqual([...samples].sort());
  });

  it.each(samples)('fails the cases of its lines and no other: %s', (words) => {
    const named = lines.filter((line) => line.words === words).flatMap((line) => line.where);
    const got = results.get(words)!;
    expect(cases.filter((v, i) => broken(v, got[i]!).length > 0).map((v) => short(v.id)).sort()).toEqual([...named].sort());
  });

  it.each(lines.map((line) => [line.words, line.where.join(' '), line] as const))('%s breaks exactly the keys of its line in %s', (words, _, line) => {
    expect(line.where).toHaveLength(1);
    const at = cases.findIndex((one) => short(one.id) === line.where[0]);
    expect(broken(cases[at]!, results.get(words)![at]!).sort()).toEqual([...line.keys].sort());
  });

  it('no two samples give the same result everywhere', () => {
    expect(new Set([...results.values()].map(sorted)).size).toBe(samples.length);
  });

  it('every case has a sample of its own', () => {
    expect(cases.map((v) => short(v.id)).filter((name) => !lines.some((line) => line.where.includes(name)))).toEqual([]);
  });

  it('every key is defined once and broken by a sample', () => {
    const defined = section('## What a driver returns').filter((line) => line.startsWith('| `'))
      .map((line) => quoted(line.split('|')[1]!)[0]!);
    const asked = [...new Set(cases.flatMap((v) => v.observeVia))];
    const readOnTheWay = cases.flatMap((v) => v.steps.flatMap((step) => (step.do === 'read' ? step['of'] as string[] : [])));
    expect([...defined].sort()).toEqual([...new Set([...asked, ...readOnTheWay])].sort());
    expect(asked.filter((key) => !lines.some((line) => line.keys.includes(key)))).toEqual([]);
  });

  it('every case stands in a rule line', () => {
    const named = section('## Rules, their cases').flatMap((line) => quoted(line.split('|')[2]!));
    expect([...new Set(named)].sort()).toEqual(cases.map((v) => short(v.id)).sort());
  });
});
