import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { describe, expect, it } from 'vitest';
import { recordStorySuite } from '../record-story.vectors.js';
import { assertConformanceSuite } from '../schema.js';
import { runVector, samples, type Sample } from './record-story.fixture.js';

const short = (id: string) => id.replace('record-story/entries/', '');
const cases = recordStorySuite.vectors;

/** The keys of the case that do not come out as expected. */
function broken(v: (typeof cases)[number], got: Record<string, unknown>) {
  return v.observeVia.filter((key) => !isDeepStrictEqual(got[key], (v.expect as Record<string, unknown>)[key]));
}

const contractPath = join(dirname(fileURLToPath(import.meta.url)), '../record-story-harness-contract.md');
const contract = readFileSync(contractPath, 'utf8');
const lines = contract
  .slice(contract.indexOf('## Faulty samples'), contract.indexOf('## Rules and their cases'))
  .split('\n')
  .filter((line) => line.startsWith('| ') && !line.startsWith('| Faulty'))
  .map((line) => {
    const [, words, where, keys] = line.split('|').map((cell) => cell.trim());
    const quoted = (cell: string) => [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
    return { words: words as Sample, where: quoted(where)[0], keys: quoted(keys) };
  });

describe('record story on the model', () => {
  it('is a well-formed suite', () => {
    expect(() => assertConformanceSuite(recordStorySuite)).not.toThrow();
    expect(cases).toHaveLength(63);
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

  it('every faulty sample has a line, and every line a faulty sample', () => {
    expect([...new Set(lines.map((line) => line.words))].sort()).toEqual([...samples].sort());
  });

  it.each(samples)('%s fails exactly the cases and keys of its lines', (words) => {
    const failed = cases.flatMap((v) => broken(v, runVector(v, words)).map((key) => `${short(v.id)} ${key}`));
    const due = lines.filter((line) => line.words === words).flatMap((line) => line.keys.map((key) => `${line.where} ${key}`));
    expect(failed.sort()).toEqual(due.sort());
  });

  it('every key of every case is broken by a line', () => {
    const left = cases.flatMap((v) => v.observeVia
      .filter((key) => !lines.some((line) => line.where === short(v.id) && line.keys.includes(key)))
      .map((key) => `${short(v.id)} ${key}`));
    expect(left).toEqual([]);
  });

  it('every case stands in the table of rules', () => {
    const table = contract.slice(contract.indexOf('## Rules and their cases'));
    expect(cases.map((v) => short(v.id)).filter((name) => !table.includes(`\`${name}\``))).toEqual([]);
  });
});
