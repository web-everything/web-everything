import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { recordPlanSuite } from '../record-plan.vectors.js';
import { assertConformanceSuite } from '../schema.js';
import { runVector, samples, type Sample } from './record-plan.fixture.js';

const short = (id: string) => id.replace('record-plan/', '');
const cases = recordPlanSuite.vectors;

/** The keys of the case that do not come out as expected. */
function broken(v: (typeof cases)[number], got: Record<string, unknown>) {
  return v.observeVia.filter((key) => JSON.stringify(got[key]) !== JSON.stringify((v.expect as Record<string, unknown>)[key]));
}

const contractPath = join(dirname(fileURLToPath(import.meta.url)), '../record-plan-harness-contract.md');
const contract = readFileSync(contractPath, 'utf8');
const section = (from: string, to: string) => contract.slice(contract.indexOf(from), contract.indexOf(to));
const quoted = (cell: string) => [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1] ?? '');
const lines = section('## Faulty samples', '## Not graded')
  .split('\n')
  .filter((line) => line.startsWith('| ') && !line.startsWith('| Faulty'))
  .map((line) => {
    const [, words = '', where = '', keys = ''] = line.split('|').map((cell) => cell.trim());
    return { words: words as Sample, name: quoted(where)[0] ?? '', keys: quoted(keys) };
  });

/** What each faulty sample gives in every case, worked out once: two tests ask for it. */
const results = new Map<Sample, Record<string, unknown>[]>();
function resultsOf(sample: Sample) {
  const found = results.get(sample) ?? cases.map((v) => runVector(v, sample));
  results.set(sample, found);
  return found;
}

describe('record plan on the model', () => {
  it('is a well-formed suite', () => {
    expect(() => assertConformanceSuite(recordPlanSuite)).not.toThrow();
    expect(cases).toHaveLength(191);
    expect(samples).toHaveLength(293);
  });

  it('every text that must be nowhere and names something hidden stands in the inputs of its case', () => {
    for (const v of cases) {
      const { nowhere = [] } = v.expect as { nowhere?: string[] };
      const inputs = JSON.stringify(v.steps);
      for (const text of nowhere) {
        if (text === 'error') continue; // the tone's word, which the part writes by itself
        expect(inputs, `${short(v.id)} ${text}`).toContain(text);
      }
    }
  });

  it.each(cases.map((v) => [short(v.id), v] as const))('a right part passes %s', (_, v) => {
    expect(broken(v, runVector(v))).toEqual([]);
  });

  it('every faulty sample has a line, and every line a faulty sample', () => {
    expect([...new Set(lines.map((line) => line.words))].sort()).toEqual([...samples].sort());
  });

  it.each([...samples])('%s fails exactly the cases and keys of its lines', (sample) => {
    const due = lines.filter((line) => line.words === sample).map((line) => `${line.name} ${line.keys.join(' ')}`);
    const got = cases.flatMap((v, at) => {
      const keys = broken(v, resultsOf(sample)[at]!);
      return keys.length ? [`${short(v.id)} ${keys.join(' ')}`] : [];
    });
    expect(got).toEqual(due);
  });

  it('every case and every key is broken by a sample', () => {
    expect(cases.map((v) => short(v.id)).filter((name) => !lines.some((line) => line.name === name))).toEqual([]);
    const keys = [...new Set(cases.flatMap((v) => v.observeVia))];
    expect(keys.filter((key) => !lines.some((line) => line.keys.includes(key)))).toEqual([]);
  });

  it('no two faulty samples give the same result everywhere', () => {
    const written = samples.map((sample) => JSON.stringify(resultsOf(sample)));
    expect(new Set(written).size).toBe(samples.length);
  });

  it('every case stands under a rule, and the table names only cases that exist', () => {
    const table = section('## Rules and cases', '| RS-3, RS-4');
    const named = quoted(table).filter((name) => name.includes('/'));
    const covers = (name: string, id: string) => (name.endsWith('/*') ? id.startsWith(name.slice(0, -1)) : id === name);
    expect(named.filter((name) => !cases.some((v) => covers(name, short(v.id))))).toEqual([]);
    expect(cases.map((v) => short(v.id)).filter((id) => !named.some((name) => covers(name, id)))).toEqual([]);
    for (let rule = 1; rule <= 17; rule += 1) expect(table).toContain(`| PL-${rule} |`);
  });

  it('every key of every case has a row that defines it', () => {
    const table = section('## What a driver returns', '## Faulty samples');
    const keys = [...new Set(cases.flatMap((v) => v.observeVia))];
    expect(keys.filter((key) => table.split(`\n| \`${key}\` |`).length !== 2)).toEqual([]);
  });
});
