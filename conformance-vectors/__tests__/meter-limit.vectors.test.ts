import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { meterSuite } from '../meter.vectors.js';
import { assertConformanceSuite } from '../schema.js';
import { progressSuite } from '../progress.vectors.js';
import { drawings, fillSamples, limits, observe, samples, type Sample } from './meter-limit.fixture.js';

const short = (id: string) => id.replace('meter/limit/', '');
const cases = meterSuite.vectors.filter((v) => v.id.startsWith('meter/limit/'));
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const plain = Object.values(drawings)[0]!;

/** The keys of the case that do not come out as expected. */
const broken = (v: (typeof cases)[number], got: Record<string, unknown>) =>
  v.observeVia.filter((key) => !same(got[key], (v.expect as Record<string, unknown>)[key]));

const contractPath = join(dirname(fileURLToPath(import.meta.url)), '../plain-parts-harness-contract.md');
const contract = readFileSync(contractPath, 'utf8');
const lines = contract
  .slice(contract.indexOf('## Faulty samples for a meter'), contract.indexOf('## Running them'))
  .split('\n')
  .filter((line) => line.startsWith('| ') && !line.startsWith('| Faulty'))
  .map((line) => {
    const [, words, where, keys] = line.split('|').map((cell) => cell.trim());
    const quoted = (cell: string) => [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1] ?? '');
    return { words: words as Sample, where: quoted(where ?? ''), keys: quoted(keys ?? '') };
  });

describe('the limit of a meter on the model', () => {
  it('is a well-formed suite', () => {
    expect(() => assertConformanceSuite(meterSuite)).not.toThrow();
    expect(cases).toHaveLength(66);
  });

  for (const [how, drawing] of Object.entries(drawings)) {
    it.each(cases.map((v) => [short(v.id), v] as const))(`${how} passes %s`, (_, v) => {
      expect(broken(v, observe(v, drawing))).toEqual([]);
    });
  }

  // Each limit of the contract: just below it, at it and just above it, so a narrower and a wider one both fail here.
  it('the line is where it is expected within 1 CSS pixel', () => {
    const near = (px: number) => limits.lineAsDue(99.9 + px, 99.9);
    expect([0.99, 1, -1, 1.004, 1.006, -1.02].map(near)).toEqual([true, true, true, true, false, false]);
  });

  it('the line reaches past the bar from 1.75 CSS pixels', () => {
    expect([1.74, 1.749, 1.75, 1.76].map(limits.lineReaches)).toEqual([false, false, true, true]);
  });

  it('the line stands out from a contrast of 3 to 1', () => {
    expect([2.999, 3, 3.001].map(limits.contrastEnough)).toEqual([false, true, true]);
  });

  it('a part that returns nothing passes no case', () => {
    expect(cases.filter((v) => broken(v, {}).length === 0).map((v) => v.id)).toEqual([]);
  });

  it('every faulty sample has a line, and every line a faulty sample', () => {
    expect([...new Set(lines.map((line) => line.words))].sort()).toEqual([...samples].sort());
  });

  it.each(lines.map((line) => [line.words, line] as const))('%s breaks its keys in each case of its line', (words, line) => {
    expect(line.where.length).toBeGreaterThan(0);
    for (const name of line.where) {
      const v = cases.find((one) => short(one.id) === name);
      expect(v, name).toBeDefined();
      // Every key of the line is asked by the case: a key that a case drops fails here.
      expect([name, line.keys.filter((key) => !v!.observeVia.includes(key))]).toEqual([name, []]);
      const wrong = broken(v!, observe(v!, plain, words));
      expect([name, line.keys.filter((key) => !wrong.includes(key))]).toEqual([name, []]);
    }
  });

  it.each([...samples])('%s fails the cases and keys of its lines, and no other case', (words) => {
    const wrong = cases.flatMap((v) => {
      const keys = broken(v, observe(v, plain!, words));
      return keys.length ? [`${short(v.id)}: ${[...keys].sort().join(' ')}`] : [];
    });
    const due = lines.filter((line) => line.words === words)
      .flatMap((line) => line.where.map((name) => `${name}: ${[...line.keys].sort().join(' ')}`));
    expect(wrong.sort()).toEqual(due.sort());
  });

  it('every key of every case is broken by a line of its own', () => {
    const left = cases.flatMap((v) => v.observeVia
      .filter((key) => !lines.some((line) => line.where.includes(short(v.id)) && line.keys.includes(key)))
      .map((key) => `${short(v.id)} ${key}`));
    expect(left).toEqual([]);
  });
});

describe('a small and an almost full share (PG-7) on the model', () => {
  const fills = [...meterSuite.vectors, ...progressSuite.vectors].filter((v) => v.id.includes('/fill/'));
  const from = contract.indexOf('## Faulty samples for the filled part');
  const rows = contract
    .slice(from, contract.indexOf('| Rule |', from))
    .split('\n')
    .filter((line) => line.startsWith('| ') && !line.startsWith('| Faulty'))
    .map((line) => {
      const [, words = '', where = '', keys = ''] = line.split('|').map((cell) => cell.trim());
      const quoted = (cell: string) => [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1] ?? '');
      return { words: words as Sample, where: quoted(where), keys: quoted(keys) };
    });
  const limitCases = meterSuite.vectors.filter((v) => v.id.startsWith('meter/limit/'));

  it('has nine cases for each of the two parts', () => {
    expect(fills).toHaveLength(18);
  });

  for (const [how, drawing] of Object.entries(drawings)) {
    it.each(fills.map((v) => [v.id, v] as const))(`${how} passes %s`, (_, v) => {
      expect(broken(v, observe(v, drawing))).toEqual([]);
    });
  }

  it('every faulty sample has a line, and every line a faulty sample', () => {
    expect([...new Set(rows.map((row) => row.words))].sort()).toEqual([...fillSamples].sort());
    for (const row of rows) expect(row.where).toHaveLength(1);
  });

  it.each([...fillSamples])('%s breaks the cases and keys of its lines, and no other case', (words) => {
    const wrong = [...limitCases, ...fills].flatMap((v) => {
      const keys = broken(v, observe(v, plain!, words));
      return keys.length ? [`${v.id}: ${[...keys].sort().join(' ')}`] : [];
    });
    const due = rows.filter((row) => row.words === words).map((row) => `${row.where[0]}: ${[...row.keys].sort().join(' ')}`);
    expect(wrong.sort()).toEqual(due.sort());
  });

  it('a sample of the limit leaves these cases as they are', () => {
    const hit = samples.filter((words) => fills.some((v) => broken(v, observe(v, plain!, words)).length > 0));
    expect(hit).toEqual([]);
  });

  it('every case and every key is broken by a sample', () => {
    const left = fills.flatMap((v) => v.observeVia
      .filter((key) => key !== 'valueNow' && key !== 'valueText')
      .filter((key) => !rows.some((row) => row.where[0] === v.id && row.keys.includes(key)))
      .map((key) => `${v.id} ${key}`));
    expect(left).toEqual([]);
    expect(fills.filter((v) => !rows.some((row) => row.where[0] === v.id))).toEqual([]);
    for (const key of ['valueNow', 'valueText']) expect(rows.some((row) => row.keys.includes(key))).toBe(true);
  });
});
