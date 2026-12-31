import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { drawerSuite } from '../drawer.vectors.js';
import { dialogSuite } from '../dialog.vectors.js';
import { assertConformanceSuite } from '../schema.js';
import { conformanceSuites } from '../index.js';
import { runVector as runDialog, samples as dialogSamples } from './dialog.fixture.js';
import { runVector, samples, type Sample } from './drawer.fixture.js';

const short = (id: string) => id.replace('drawer/edge/', '');
const cases = drawerSuite.vectors;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The keys of the case that do not come out as expected. */
function broken(v: (typeof cases)[number], got: Record<string, unknown>) {
  return v.observeVia.filter((key) => !same(got[key], (v.expect as Record<string, unknown>)[key]));
}

const contractPath = join(dirname(fileURLToPath(import.meta.url)), '../drawer-harness-contract.md');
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
    const [, words, where, keys] = line.split('|').map((cell) => cell.trim()) as [string, string, string, string];
    return { words: words as Sample, where: quoted(where), keys: quoted(keys) };
  });

describe('the drawer on the model', () => {
  it('is a well-formed suite, and registered', () => {
    expect(() => assertConformanceSuite(drawerSuite)).not.toThrow();
    expect(conformanceSuites).toContain(drawerSuite);
    expect(cases).toHaveLength(57);
  });

  it('every step has only the fields that the contract names for it', () => {
    const named = new Map(section('## Steps').filter((line) => line.startsWith('| `'))
      .map((line) => {
        const cells = line.split('|');
        return [quoted(cells[1] ?? '')[0] ?? '', quoted(cells[2] ?? '')] as const;
      }));
    const unnamed = cases.flatMap((v) => (v.steps as unknown as Record<string, unknown>[]).flatMap((step) => {
      const fields = named.get(String(step.do));
      return Object.keys(step).filter((field) => field !== 'do' && !fields?.includes(field))
        .map((field) => `${short(v.id)}: ${String(step.do)}.${field}`);
    }));
    expect(unnamed).toEqual([]);
  });

  it.each([
    'a "made up secret" with blanks', 'made_up_name=abc', 'made up\nover two lines', 'made-up-va',
  ])('the error for a scroll without `on` repeats nothing of the step: %j', (value) => {
    const steps = [cases[0]!.steps[0], { do: 'scroll', to: value }] as unknown as (typeof cases)[number]['steps'];
    expect(() => runVector({ ...cases[0]!, steps })).toThrow(/^a scroll step has no `on`$/);
  });

  const sliding = cases.filter((v) => v.id.endsWith('while-it-slides'));

  it.each(sliding.map((v) => [short(v.id), v] as const))('%s acts while the drawer is moving', (_, v) => {
    const steps = v.steps as unknown as { do: string; wait?: boolean }[];
    const after = steps.slice(steps.findIndex((step) => step.wait === false) + 1).map((step) => step.do);
    const whileMoving: string[] = [];
    runVector(v, undefined, whileMoving);
    expect(after.length).toBeGreaterThan(0);
    expect(whileMoving).toEqual(after);
  });

  it('the movement has ended after the first step that waits', () => {
    const v = cases.find((one) => short(one.id) === 'escape-closes-while-it-slides')!;
    const steps = [...v.steps] as unknown as Record<string, unknown>[];
    steps.splice(steps.length - 1, 0, { do: 'focus', on: 'note' });
    const whileMoving: string[] = [];
    const got = runVector(
      { ...v, steps: steps as unknown as (typeof v)['steps'] }, 'does not hear Escape until it has slid in', whileMoving,
    );
    expect(whileMoving).toEqual(['read', 'focus']);
    expect(got.shown).toEqual([]);
  });

  it.each(cases.map((v) => [short(v.id), v] as const))('a right part passes %s', (_, v) => {
    expect(broken(v, runVector(v))).toEqual([]);
  });

  it.each(dialogSuite.vectors.map((v) => [v.id, v] as const))('a right drawer passes %s', (_, v) => {
    expect(broken(v, runVector(v))).toEqual([]);
  });

  it.each(dialogSamples)('a fault of the dialog shows on the drawer as on the dialog: %s', (words) => {
    for (const v of dialogSuite.vectors) expect(broken(v, runVector(v, words))).toEqual(broken(v, runDialog(v, words)));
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
      .map((line) => quoted(line.split('|')[1]!)[0]!);
    const asked = [...new Set(cases.flatMap((v) => v.observeVia))];
    expect([...defined].sort()).toEqual([...asked].sort());
    expect(asked.filter((key) => !lines.some((line) => line.keys.includes(key)))).toEqual([]);
  });

  it('every case stands in a rule line', () => {
    const named = section('## Rules, their cases').filter((line) => line.startsWith('| DW'))
      .flatMap((line) => quoted(line.split('|')[2]!));
    expect([...new Set(named)].sort()).toEqual(cases.map((v) => short(v.id)).sort());
  });
});
