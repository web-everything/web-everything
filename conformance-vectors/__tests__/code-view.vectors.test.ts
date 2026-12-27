import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { codeViewSuite } from '../code-view.vectors.js';
import { assertConformanceSuite } from '../schema.js';
import { reportVector, runVector, samples, type Sample } from './code-view.fixture.js';

const short = (id: string) => id.replace('code-view/block/', '');
const cases = codeViewSuite.vectors;

/** The keys of the case that do not come out as expected. */
function broken(v: (typeof cases)[number], got: Record<string, unknown>) {
  const report = reportVector(v, got);
  return [...report.wrong, ...report.incomplete];
}

const contractPath = join(dirname(fileURLToPath(import.meta.url)), '../code-view-harness-contract.md');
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

describe('code view on the model', () => {
  it('is a well-formed suite', () => {
    expect(() => assertConformanceSuite(codeViewSuite)).not.toThrow();
    expect(cases).toHaveLength(28);
  });

  it.each(cases.map((v) => [short(v.id), v] as const))('a right part passes %s', (_, v) => {
    expect(broken(v, runVector(v))).toEqual([]);
  });

  it.each(['missing', 'undefined', 'inherited'] as const)(
    'reports a case as incomplete, never passed, and names each %s observation', (way) => {
      for (const v of cases) {
        const right = runVector(v);
        for (const key of v.observeVia) {
          const observed: Record<string, unknown> = { ...right, passed: true };
          if (way === 'undefined') observed[key] = undefined;
          else {
            delete observed[key];
            if (way === 'inherited') Object.setPrototypeOf(observed, { [key]: right[key] });
          }
          expect(reportVector(v, observed), `${v.id}: ${key}`).toEqual({
            id: v.id, passed: false, incomplete: [key], wrong: [],
          });
        }
        // A driver that skips the whole case must name every requested key too.
        expect(reportVector(v, { passed: true })).toEqual({
          id: v.id, passed: false, incomplete: [...v.observeVia], wrong: [],
        });
      }
    },
  );

  it('reports readable failures alongside every unreadable key', () => {
    const v = cases.find((one) => short(one.id) === 'wide-source-scrolls')!;
    const observed: Record<string, unknown> = { ...runVector(v), scrolls: false };
    delete observed.pageScrolls;
    delete observed.sourceStop;
    expect(reportVector(v, observed)).toEqual({
      id: v.id, passed: false, incomplete: ['pageScrolls', 'sourceStop'], wrong: ['scrolls'],
    });
  });

  it('passes complete observations including false, null and lists, and fails readable faults', () => {
    for (const v of cases) {
      expect(reportVector(v, runVector(v))).toEqual({
        id: v.id, passed: true, incomplete: [], wrong: [],
      });
    }
    const v = cases.find((one) => short(one.id) === 'source-as-text')!;
    expect(reportVector(v, runVector(v, 'leaves out the indent of code'))).toEqual({
      id: v.id, passed: false, incomplete: [], wrong: ['source'],
    });
  });

  it.each([
    ['before <script', 'before '],
    ['before <ScRiPt src="unfinished"', 'before '],
    ['before <<script', 'before '],
    ['before <b>text</b><script', 'before text'],
    ['before <script>text</script', 'before text'],
    ['before <<script>script>after', 'before script>after'],
    ['before <b>text</b> &amp; after', 'before text & after'],
  ])('the markup-reading sample removes tag starts from %j', (source, expected) => {
    const vector = {
      ...cases[0],
      steps: [{ do: 'render', code: source }],
    };
    expect(runVector(vector).source).toBe(source);
    const got = runVector(vector, 'reads the source as markup');
    expect(got.source).toBe(expected);
    expect(got.source).not.toContain('<');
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
