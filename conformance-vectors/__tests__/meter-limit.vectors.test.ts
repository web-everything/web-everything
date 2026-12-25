import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { meterSuite } from '../meter.vectors.js';
import { assertConformanceSuite } from '../schema.js';
import { drawings, observe, samples, type Sample } from './meter-limit.fixture.js';

const short = (id: string) => id.replace('meter/limit/', '');
const cases = meterSuite.vectors.filter((v) => v.id.startsWith('meter/limit/'));
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const [plain] = Object.values(drawings);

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
    const quoted = (cell: string) => [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
    return { words: words as Sample, where: quoted(where), keys: quoted(keys) };
  });

describe('the limit of a meter on the model', () => {
  it('is a well-formed suite', () => {
    expect(() => assertConformanceSuite(meterSuite)).not.toThrow();
    expect(cases).toHaveLength(45);
  });

  for (const [how, drawing] of Object.entries(drawings)) {
    it.each(cases.map((v) => [short(v.id), v] as const))(`${how} passes %s`, (_, v) => {
      expect(broken(v, observe(v, drawing))).toEqual([]);
    });
  }

  it('a part that returns nothing passes no case', () => {
    expect(cases.filter((v) => broken(v, {}).length === 0).map((v) => v.id)).toEqual([]);
  });

  it('every faulty sample has a line, and every line a faulty sample', () => {
    expect(lines.map((line) => line.words).sort()).toEqual([...samples].sort());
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

  it('every key of every case is broken by a line of its own', () => {
    const left = cases.flatMap((v) => v.observeVia
      .filter((key) => !lines.some((line) => line.where.includes(short(v.id)) && line.keys.includes(key)))
      .map((key) => `${short(v.id)} ${key}`));
    expect(left).toEqual([]);
  });
});
