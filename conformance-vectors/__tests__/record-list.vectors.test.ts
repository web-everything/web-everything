import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { recordListSuite } from '../record-list.vectors.js';
import { assertConformanceSuite } from '../schema.js';
import { hides, type Absence } from './absence.js';
import { limits, rightKinds, runVector, samples, type Sample } from './record-list.fixture.js';

const short = (id: string) => id.replace('record-list/row/', '').replace('record-list/', '');
const cases = recordListSuite.vectors;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The keys of the case that do not come out as expected. */
function broken(v: (typeof cases)[number], got: Record<string, unknown>) {
  return v.observeVia.filter((key) => !same(got[key], (v.expect as Record<string, unknown>)[key]));
}

const contractPath = join(dirname(fileURLToPath(import.meta.url)), '../record-list-harness-contract.md');
const contract = readFileSync(contractPath, 'utf8');
const lines = contract
  .slice(contract.indexOf('## Faulty samples'), contract.indexOf('## Not graded'))
  .split('\n')
  .filter((line) => line.startsWith('| ') && !line.startsWith('| Faulty'))
  .map((line) => {
    const [, words, where, keys] = line.split('|').map((cell) => cell.trim());
    const quoted = (cell: string) => [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
    return { words: words as Sample, where: quoted(where), keys: quoted(keys) };
  });

describe('a record list row, a tile that opens and an empty list on the model', () => {
  it('is a well-formed suite', () => {
    expect(() => assertConformanceSuite(recordListSuite)).not.toThrow();
    expect(cases).toHaveLength(303);
    // Each stands in the table of the rules.
    const rows = contract.split('\n').filter((line) => /^\| R[LVS]-\d/.test(line)).map((line) => line.split('|')[3]).join('\n');
    expect(cases.map((v) => short(v.id)).filter((id) => !rows.includes(`\`${id}\``))).toEqual([]);
  });

  it.each(samples)('fails the cases of its lines and no other: %s', (words) => {
    const named = lines.filter((line) => line.words === words).flatMap((line) => line.where);
    expect(cases.filter((v) => broken(v, runVector(v, words)).length > 0).map((v) => short(v.id)).sort()).toEqual([...named].sort());
  });

  it.each(rightKinds)('a right part built another way passes every case: %s', (kind) => {
    expect(cases.flatMap((v) => broken(v, runVector(v, undefined, kind)).map((key) => `${short(v.id)} ${key}`))).toEqual([]);
  });

  it.each([
    ['draws a link in place of the button', '3'],
    ['draws a link in place of the button', 'unknown'],
    ['draws no button when a limit cut records', '3'],
    ['drops the button when the count cannot be read', 'unknown'],
    [undefined, '0'],
  ] as const)('a press step with no eligible button produces no events: %s, count=%s', (fault, count) => {
    const v = cases.find((one) => short(one.id) === 'more/named-with-the-number-and-the-list')!;
    const got = runVector({
      ...v,
      steps: [
        { do: 'render-more', width: 800, attributes: { count, of: 'Open' } },
        { do: 'press' },
      ],
    }, fault);
    expect(got.buttonCount).toBe(0);
    expect(got.events).toEqual([]);
    expect(got.eventDetails).toEqual([]);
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

  const hiddenBy = (step: unknown) => hides((step as { properties?: { absence?: Absence } }).properties?.absence);
  it.each(cases.filter((v) => v.steps.some(hiddenBy)).map((v) => [short(v.id), v] as const))('hides what is said to be hidden in either way: %s', (_, v) => {
    for (const absence of [{ reason: 'hidden' }, { hidden: true }]) {
      const steps = v.steps.map((step) => (hiddenBy(step)
        ? { ...step, properties: { ...(step.properties as Record<string, unknown>), absence } } : step));
      expect(runVector({ ...v, steps })).toEqual(runVector(v));
    }
  });

  describe.each(['action-href', 'actionLink'] as const)('URL schemes from %s', (source) => {
    const withAddress = (address: string) => ({
      ...cases.find((v) => short(v.id) === 'action-named-after-the-record')!,
      steps: [{
        do: 'render', width: 800,
        attributes: {
          title: 'Price rounding', action: 'Review',
          'action-href': source === 'action-href' ? address : '/reviews/fallback',
        },
        properties: source === 'actionLink'
          ? { actionLink: { kind: 'record', state: 'resolved', href: address, standard: 'review', id: '7' } }
          : {},
      }],
    });

    it.each([
      'javascript:void(0)', 'JaVaScRiPt:void(0)', 'java\tscript:void(0)',
      'data:text/plain,review', 'DaTa:text/plain,review', 'vbscript:review', ' VbScRiPt:review',
      'mailto:review@example.invalid', 'ftp://example.invalid/review', 'custom:review',
    ])('does not offer an action for a non-web scheme: %s', (address) => {
      const got = runVector(withAddress(address));
      expect(got.tabStops).toEqual([]);
      // A text address is refused and keeps the word; a link object that gives no link is no address (RL-11).
      expect(got.actionShown).toBe(source === 'action-href');
    });

    it.each([
      'https://someone@other.example/reviews/7',
      'https://:secret@other.example/reviews/7',
      'https://someone:secret@other.example/reviews/7',
    ])('does not link an address with credentials: %s', (address) => {
      const got = runVector(withAddress(address));
      expect(got.tabStops).toEqual([]);
      expect(got.pressAction).toBeNull();
    });

    it.each([
      '/reviews/7', '../reviews/7', '?review=7', '#review',
      'http://other.example/reviews/7', 'HTTPS://other.example/reviews/7', '//other.example/reviews/7',
    ])('keeps a web action: %s', (address) => {
      const got = runVector(withAddress(address));
      expect(got.tabStops).toEqual(['Review: Price rounding']);
      expect(got.actionShown).toBe(true);
      expect(got.pressAction).toBe(address);
    });

    it.each([
      'vbscript:review', 'custom:review',
      'mailto:someone-else@example.invalid', 'data:text/plain,another-record',
    ])('keeps the scheme fault limited to its witness inputs: %s', (address) => {
      const got = runVector(withAddress(address), 'blocks script addresses only');
      expect(got.tabStops).toEqual([]);
      expect(got.actionShown).toBe(source === 'action-href');
      expect(got.pressAction).toBeNull();
    });
  });

  it.each([
    'javascript:void(0)', 'java\tscript:void(0)', 'data:text/plain,review', ' VbScRiPt:review',
    'mailto:review@example.invalid', 'custom:review',
  ])('offers no action for a non-web scheme beside an element: %s', (address) => {
    const v = cases.find((one) => short(one.id) === 'a-script-address-beside-an-element-is-no-link')!;
    const first = v.steps[0] as unknown as { attributes: Record<string, string> };
    const got = runVector({ ...v, steps: [{ ...v.steps[0], attributes: { ...first.attributes, 'action-href': address } }] });
    expect(got.tabStops).toEqual([]);
    expect(got.pressAction).toBeNull();
  });

  // The limit of the contract: just below it, at it and just above it, so a narrower and a wider one both fail here.
  it('a press area is big enough from 24 by 24 CSS pixels', () => {
    for (const [width, height, enough] of [
      [24, 24, true], [23.996, 24, true], [24, 23.996, true], [24, 24.01, true],[23.994, 24, false], [24, 23.994, false], [23.98, 24, false],
    ] as const) expect(limits.pressAreaBigEnough(width, height), `${width} by ${height}`).toBe(enough);
  });

  it('every faulty sample has a line, and every line a faulty sample', () => {
    expect([...new Set(lines.map((line) => line.words))].sort()).toEqual([...samples].sort());
  });

  it.each(lines.map((line) => [line.words, line.where.join(' '), line] as const))('%s breaks exactly its keys in %s', (words, _, line) => {
    expect(line.where).toHaveLength(1);
    const v = cases.find((one) => short(one.id) === line.where[0])!;
    expect(broken(v, runVector(v, words)).sort()).toEqual([...line.keys].sort());
  });

  it('a key that is `null` in one case has another value in some other case', () => {
    const values = (key: string) => cases.filter((v) => v.observeVia.includes(key)).map((v) => (v.expect as Record<string, unknown>)[key]);
    const keys = [...new Set(cases.flatMap((v) => v.observeVia))].filter((key) => values(key).includes(null));
    expect(keys).toContain('pressTitle');
    expect(keys.filter((key) => values(key).every((value) => value === null))).toEqual([]);
  });

  it('every key of every case is broken by a line of its own', () => {
    const left = cases.flatMap((v) => v.observeVia
      .filter((key) => !lines.some((line) => line.where.includes(short(v.id)) && line.keys.includes(key)))
      .map((key) => `${short(v.id)} ${key}`));
    expect(left).toEqual([]);
  });
});
