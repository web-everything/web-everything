import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { notificationSuite } from '../notification.vectors.js';
import { assertConformanceSuite } from '../schema.js';
import { runVector, samples, type Sample } from './notification.fixture.js';

const short = (id: string) => id.replace('notification/region/', '');
const cases = notificationSuite.vectors;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The keys of the case that do not come out as expected. */
function broken(v: (typeof cases)[number], got: Record<string, unknown>) {
  return v.observeVia.filter((key) => !same(got[key], (v.expect as Record<string, unknown>)[key]));
}

const contractPath = join(dirname(fileURLToPath(import.meta.url)), '../notification-harness-contract.md');
const contract = readFileSync(contractPath, 'utf8');
const section = (heading: string) => {
  const from = contract.indexOf(heading);
  const to = contract.indexOf('\n## ', from + heading.length);
  return contract.slice(from, to < 0 ? undefined : to).split('\n').filter((line) => line.startsWith('| '));
};
const quoted = (cell: string) => [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
const lines = section('## Faulty samples')
  .filter((line) => !line.startsWith('| Faulty'))
  .map((line) => {
    const [, words, where, keys] = line.split('|').map((cell) => cell.trim());
    return { words: words as Sample, where: quoted(where), keys: quoted(keys) };
  });

describe('notification on the model', () => {
  it('is a well-formed suite', () => {
    expect(() => assertConformanceSuite(notificationSuite)).not.toThrow();
    expect(cases).toHaveLength(33);
  });

  it.each(cases.map((v) => [short(v.id), v] as const))('a right part passes %s', (_, v) => {
    expect(broken(v, runVector(v))).toEqual([]);
  });

  it('an id that is made up is never one that the page gave', () => {
    const got = runVector({
      ...cases.find((v) => short(v.id) === 'ids')!,
      steps: [
        { do: 'render', attributes: { 'stack-limit': '5' } },
        { do: 'show', message: 'One', id: 'made-2' },
        ...['Two', 'Three', 'Four'].map((message) => ({ do: 'show', message })),
      ],
      expect: {},
      observeVia: ['shown'],
    } as unknown as (typeof cases)[number]);
    expect(got.shown).toEqual(['One', 'Two', 'Three', 'Four']);
  });

  it('every faulty sample has a line, and every line a faulty sample', () => {
    expect(lines.map((line) => line.words).sort()).toEqual([...samples].sort());
  });

  it.each(lines.map((line) => [line.words, line] as const))('%s fails its own case and no other', (words, line) => {
    expect(line.where).toHaveLength(1);
    const wrong = cases.flatMap((v) => {
      const keys = broken(v, runVector(v, words));
      return keys.length ? [{ name: short(v.id), keys }] : [];
    });
    expect(wrong.map((w) => w.name)).toEqual(line.where);
    expect(line.keys.filter((key) => !wrong[0].keys.includes(key))).toEqual([]);
  });

  it('every case has a sample of its own', () => {
    expect(cases.map((v) => short(v.id)).filter((name) => !lines.some((line) => line.where.includes(name)))).toEqual([]);
  });

  it('every key is defined once and broken by a sample', () => {
    const defined = section('## What a driver returns').filter((line) => line.startsWith('| `'))
      .map((line) => quoted(line.split('|')[1])[0]);
    const asked = [...new Set(cases.flatMap((v) => v.observeVia))];
    expect([...defined].sort()).toEqual([...asked].sort());
    expect(asked.filter((key) => !lines.some((line) => line.keys.includes(key)))).toEqual([]);
  });
});
