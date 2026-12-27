import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buttonSuite } from '../button.vectors.js';
import { assertConformanceSuite } from '../schema.js';
import { observe, samples, type Sample } from './button.fixture.js';

const short = (id: string) => id.replace('button/', '');
const cases = buttonSuite.vectors;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The keys of the case that do not come out as expected. */
const broken = (v: (typeof cases)[number], got: Record<string, unknown>) =>
  v.observeVia.filter((key) => !same(got[key], (v.expect as Record<string, unknown>)[key]));

const contractPath = join(dirname(fileURLToPath(import.meta.url)), '../plain-parts-harness-contract.md');
const contract = readFileSync(contractPath, 'utf8');
const lines = contract
  .slice(contract.indexOf('### Faulty samples for the button'))
  .split('\n')
  .filter((line) => line.startsWith('| ') && !line.startsWith('| Faulty'))
  .map((line) => {
    const [, words, where, keys] = line.split('|').map((cell) => cell.trim());
    const quoted = (cell: string) => [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
    return { words: words as Sample, where: quoted(where), keys: quoted(keys) };
  });

describe('the button on the model', () => {
  it('is a well-formed suite', () => {
    expect(() => assertConformanceSuite(buttonSuite)).not.toThrow();
    expect(cases).toHaveLength(29);
  });

  it.each(cases.map((v) => [short(v.id), v] as const))('the model passes %s', (_, v) => {
    expect(broken(v, observe(v))).toEqual([]);
  });

  it('a part that returns nothing passes no case', () => {
    expect(cases.filter((v) => broken(v, {}).length === 0).map((v) => v.id)).toEqual([]);
  });

  it('every faulty sample has a line, and every line a faulty sample', () => {
    expect(lines.map((line) => line.words).sort()).toEqual([...samples].sort());
  });

  it.each(lines.map((line) => [line.words, line] as const))('a button that %s fails its case only', (words, line) => {
    expect(line.where).toHaveLength(1);
    const failed = cases.filter((v) => broken(v, observe(v, words)).length > 0);
    expect(failed.map((v) => short(v.id))).toEqual(line.where);
    expect(line.keys.filter((key) => !broken(failed[0], observe(failed[0], words)).includes(key))).toEqual([]);
  });

  it('every case has a faulty sample, and every key is broken by one', () => {
    expect(cases.map((v) => short(v.id)).filter((id) => !lines.some((line) => line.where.includes(id)))).toEqual([]);
    const keys = [...new Set(cases.flatMap((v) => v.observeVia))];
    expect(keys.filter((key) => !lines.some((line) => line.keys.includes(key)))).toEqual([]);
  });
});
