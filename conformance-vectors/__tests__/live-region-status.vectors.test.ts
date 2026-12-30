import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { liveRegionStatusSuite } from '../live-region-status.vectors.js';
import { assertConformanceSuite } from '../schema.js';
import { observe, samples, type Sample } from './live-region-status.fixture.js';

const short = (id: string) => id.replace('live-region-status/', '');
const cases = liveRegionStatusSuite.vectors;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The keys of the case that do not come out as expected. */
const broken = (v: (typeof cases)[number], got: Record<string, unknown>) =>
  v.observeVia.filter((key) => !same(got[key], (v.expect as Record<string, unknown>)[key]));

const contractPath = join(dirname(fileURLToPath(import.meta.url)), '../live-region-status-harness-contract.md');
const contract = readFileSync(contractPath, 'utf8');
const lines = contract
  .slice(contract.indexOf('## Faulty samples'), contract.indexOf('## Running them'))
  .split('\n')
  .filter((line) => line.startsWith('| ') && !line.startsWith('| Faulty'))
  .map((line) => {
    const [, words, where, keys] = line.split('|').map((cell) => cell.trim());
    const quoted = (cell: string) => [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
    return { words: words as Sample, where: quoted(where), keys: quoted(keys) };
  });

describe('the announcer of a live region on the model', () => {
  it('is a well-formed suite', () => {
    expect(() => assertConformanceSuite(liveRegionStatusSuite)).not.toThrow();
    expect(cases).toHaveLength(49);
  });

  it.each(cases.map((v) => [short(v.id), v] as const))('the model passes %s', (_, v) => {
    expect(broken(v, observe(v))).toEqual([]);
  });

  it.each([1, 2, 5, 10])('an announcer whose own number is %i passes every case', (own) => {
    expect(cases.filter((v) => broken(v, observe(v, undefined, own)).length > 0).map((v) => short(v.id))).toEqual([]);
  });

  it('an announcer that says nothing passes no case', () => {
    expect(cases.filter((v) => broken(v, {}).length === 0).map((v) => v.id)).toEqual([]);
  });

  it('every faulty sample has a line, and every line a faulty sample', () => {
    expect([...new Set(lines.map((line) => line.words))].sort()).toEqual([...samples].sort());
    const pairs = lines.flatMap((line) => line.where.map((name) => `${line.words} ${name}`));
    expect(pairs).toEqual([...new Set(pairs)]);
  });

  it('reads nothing that is written after the deadline, and nothing from a region written too often', () => {
    const v = cases.find((one) => short(one.id) === 'commit/goes-before-a-lost-text')!;
    const [mount, ...sends] = v.steps;
    const withMount = (more: object) => ({ ...v, steps: [{ ...mount, ...more }, ...sends] }) as typeof v;
    expect(observe(withMount({ untilMs: 1200 })).said).toEqual(['Not saved', 'A dropped']);
    expect(observe(withMount({ maxWrites: 3 }))).toEqual({});
  });

  it.each(lines.map((line) => [line.words, line] as const))('an announcer that %s fails each case of its line', (words, line) => {
    expect(line.where.length).toBeGreaterThan(0);
    for (const name of line.where) {
      const v = cases.find((one) => short(one.id) === name);
      expect(v, name).toBeDefined();
      const wrong = broken(v!, observe(v!, words));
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
