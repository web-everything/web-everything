import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { contextsSuite } from '../contexts.vectors.js';
import { assertConformanceSuite, type ConformanceVector } from '../schema.js';
import { conformanceSuites } from '../index.js';
import { runVector, samples, type Sample } from './contexts.fixture.js';

const short = (id: string) => id.replace('contexts/', '');
const cases = contextsSuite.vectors;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The keys of the case that do not come out as expected. */
function broken(v: (typeof cases)[number], got: Record<string, unknown>) {
  return v.observeVia.filter((key) => !same(got[key], (v.expect as Record<string, unknown>)[key]));
}

const contractPath = join(dirname(fileURLToPath(import.meta.url)), '../contexts-harness-contract.md');
const contract = readFileSync(contractPath, 'utf8');
const section = (heading: string) => {
  const from = contract.indexOf(heading);
  const to = contract.indexOf('\n## ', from + heading.length);
  return contract.slice(from, to < 0 ? undefined : to).split('\n').filter((line) => line.startsWith('| '));
};
const quoted = (cell: string) => [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1] ?? '');
const lines = section('## Faulty samples')
  .filter((line) => !line.startsWith('| Faulty'))
  .map((line) => {
    const [, words = '', where = '', keys = ''] = line.split('|').map((cell) => cell.trim());
    return { words: words as Sample, where: quoted(where), keys: quoted(keys) };
  });

describe('contexts on the model', () => {
  it('is a well-formed suite, and registered', () => {
    expect(() => assertConformanceSuite(contextsSuite)).not.toThrow();
    expect(conformanceSuites).toContain(contextsSuite);
    expect(cases).toHaveLength(96);
  });

  it.each(cases.map((v) => [short(v.id), v] as const))('a right build passes %s', (_, v) => {
    expect(broken(v, runVector(v))).toEqual([]);
  });

  it('a driver that records the calls of the steps that the row of `calls` names passes every case', () => {
    const row = section('## What a driver returns').find((line) => line.startsWith('| `calls`')) ?? '';
    const recording = quoted(row);
    const failed = cases.filter((v) => v.observeVia.includes('calls')).filter((v) => {
      const steps = v.steps as unknown as { do: string; id?: string; as?: string }[];
      const names = new Set(steps.filter((step) => recording.includes(step.do)).map((step) => step.as ?? step.id));
      const got = runVector(v);
      const calls = Object.entries(got.calls as Record<string, unknown>).filter(([name]) => names.has(name));
      return broken(v, { ...got, calls: Object.fromEntries(calls) }).length > 0;
    });
    expect(failed.map((v) => short(v.id))).toEqual([]);
  });

  describe.each(['plain', 'row', 'condition'] as const)('CX-8 addresses in a %s reader', (kind) => {
    const safe = '/contexts/recovered';
    const vector = (address: string): ConformanceVector => {
      const link = { box: 'go', attribute: { name: 'href', path: kind === 'row' ? 'item.link' : 'note.link' } };
      const holder = kind === 'row'
        ? { box: 'holder', list: { path: 'note.rows', key: 'id', row: [link] } }
        : kind === 'condition' ? { box: 'holder', when: { path: 'note.open', boxes: [link] } } : link;
      const value = (link: string) => ({ link, open: true, rows: [{ id: 'a', link }] });
      return {
        id: 'contexts/cx-8/address-regression', contract: contextsSuite.contract,
        steps: [
          { do: 'render', page: { box: 'page', boxes: [holder] },
            contexts: [{ id: 'n', name: 'note', at: 'page', value: value(address) }] },
          { do: 'read', of: ['attributes'] },
          { do: 'assign', values: [{ context: 'n', value: value(safe) }] },
          { do: 'read', of: ['attributes'] },
          { do: 'assign', values: [{ context: 'n', value: value(address) }] },
          { do: 'read', of: ['attributes'] },
          { do: 'assign', values: [{ context: 'n', value: value(safe) }] },
        ],
        expect: {}, observeVia: ['readings', 'attributes'],
      };
    };
    const attributes = (address: string | null) => ({ [kind === 'row' ? 'go@1' : 'go']: address });

    it.each([
      'javascript:alert(1)', ' JaVaScRiPt:alert(1)', 'ja\tva\nsc\rript:alert(1)',
      'data:text/plain,hello', ' DaTa:text/plain,hello', '\u001fda\tta\n:text/plain,hello',
      'vbscript:msgbox(1)', ' VbScRiPt:msgbox(1)', 'vb\tsc\nri\rpt:msgbox(1)',
    ])('refuses %j on first drawing and update, and recovers', (address) => {
      expect(runVector(vector(address))).toEqual({
        readings: [{ attributes: attributes(null) }, { attributes: attributes(safe) }, { attributes: attributes(null) }],
        attributes: attributes(safe),
      });
    });

    it.each([
      '/contexts/next', '../next', '#details', '?view=next',
      'https://example.invalid/contexts', 'http://example.invalid/contexts', 'mailto:reader@example.invalid',
    ])('preserves %j on first drawing and update', (address) => {
      expect(runVector(vector(address))).toEqual({
        readings: [{ attributes: attributes(address) }, { attributes: attributes(safe) }, { attributes: attributes(address) }],
        attributes: attributes(safe),
      });
    });
  });

  it.each([
    'markup-stays-text-in-a-keyed-row',
    'markup-stays-text-in-a-positional-row',
    'markup-stays-text-in-a-condition',
    'a-script-address-with-repeated-characters-is-refused',
    'a-script-address-in-a-condition-is-refused',
  ])('CX-8 covers %s', (name) => {
    const vector = cases.find((v) => short(v.id) === `cx-8/${name}`);
    expect(vector).toBeDefined();
    expect(broken(vector!, runVector(vector!))).toEqual([]);
  });

  it.each([
    'a-script-address-with-repeated-characters-is-refused',
    'a-script-address-in-a-condition-is-refused',
  ])('CX-8 repeats each address control character in %s', (name) => {
    const vector = cases.find((v) => short(v.id) === `cx-8/${name}`)!;
    const contexts = vector.steps[0].contexts as { value: { link: string } }[];
    const address = contexts[0].value.link;
    for (const character of ['\t', '\n', '\r']) {
      expect(address.split(character).length - 1).toBeGreaterThanOrEqual(2);
    }
  });

  it.each([
    'a-script-address-with-repeated-characters-is-refused',
    'a-script-address-in-a-condition-is-refused',
  ])('CX-8 rejects one removal per character type in %s', (name) => {
    const vector = cases.find((v) => short(v.id) === `cx-8/${name}`)!;
    expect(broken(vector, runVector(vector, 'removes only one of each address control character')))
      .toEqual(['readings', 'attributes']);
  });

  it.each([
    'reads the first text as markup', 'only trims a script address',
    'checks addresses only after the first drawing', 'checks no address in a row',
    'reads the first row text as markup', 'reads an updated row text as markup',
    'reads the first conditional text as markup', 'reads an updated conditional text as markup',
    'removes only the first address control character',
    'removes only one of each address control character',
    'checks no address on first conditional drawing', 'checks no address on conditional update',
  ] as const)('CX-8 distinguishes %s from a right build', (fault) => {
    expect(cases.filter((v) => broken(v, runVector(v, fault)).length > 0).map((v) => short(v.id))).not.toEqual([]);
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

  it('every case has a sample that fails it', () => {
    expect(cases.map((v) => short(v.id)).filter((name) => !lines.some((line) => line.where.includes(name)))).toEqual([]);
  });

  it('every key is defined once and broken by a sample', () => {
    const defined = section('## What a driver returns').filter((line) => line.startsWith('| `'))
      .map((line) => quoted(line.split('|')[1] ?? '')[0]);
    const asked = [...new Set(cases.flatMap((v) => v.observeVia))];
    expect([...defined].sort()).toEqual([...asked].sort());
    expect(asked.filter((key) => !lines.some((line) => line.keys.includes(key)))).toEqual([]);
  });

  it('every case stands in a rule line', () => {
    const named = section('## Rules, their cases').flatMap((line) => quoted(line.split('|')[2] ?? ''));
    expect([...named].sort()).toEqual(cases.map((v) => short(v.id)).sort());
  });
});
