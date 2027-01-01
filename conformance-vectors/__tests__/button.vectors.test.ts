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
    expect(cases).toHaveLength(53);
  });

  it.each(cases.map((v) => [short(v.id), v] as const))('the model passes %s', (_, v) => {
    expect(broken(v, observe(v))).toEqual([]);
  });

  describe('URL schemes', () => {
    const withAddress = (address: string) => ({
      ...cases.find((v) => short(v.id) === 'kind/address-makes-a-link')!,
      steps: [
        { do: 'render', attributes: { label: 'Docs', href: address } },
        { do: 'activate', with: 'click' },
      ],
      expect: {},
      observeVia: ['anyRole', 'linkTo', 'clicks', 'partWords'],
    });
    const refused = { anyRole: null, linkTo: null, clicks: 0, partWords: true };
    const otherRefusedAddresses = [
      'vbscript:docs', ' VbScRiPt:docs', 'vb\tscript:docs',
      'javascript:void(0)', 'JaVaScRiPt:void(0)', 'java\tscript:void(0)',
      'data:text/plain,docs', 'DaTa:text/plain,docs',
      'ftp://example.com/docs', 'custom:docs',
    ];

    it.each(otherRefusedAddresses)('refuses an address outside the allowlist: %s', (address) => {
      expect(observe(withAddress(address))).toEqual(refused);
    });

    describe.each([
      'allows a javascript address',
      'finds javascript only where it is written plainly',
      'allows a data address',
      'refuses a mailto address',
      'refuses only javascript and data',
      'refuses a tel address',
      'refuses a relative address',
    ] as const)('the fault that %s', (fault) => {
      it.each(otherRefusedAddresses)('keeps a non-witness refused: %s', (address) => {
        expect(observe(withAddress(address), fault)).toEqual(refused);
      });

      it('keeps a non-witness mailto address allowed', () => {
        const address = 'mailto:docs@example.com';
        expect(observe(withAddress(address), fault)).toEqual({
          anyRole: 'link', linkTo: address, clicks: 1, partWords: false,
        });
      });
    });

    it.each([
      'http://example.com/docs', 'HTTPS://example.com/docs',
      'mailto:docs@example.com', 'tel:+15551234567',
      '/docs', '../docs', '?docs=1', '#docs', '//example.com/docs',
    ])('keeps an allowed address: %s', (address) => {
      expect(observe(withAddress(address))).toEqual({
        anyRole: 'link', linkTo: address, clicks: 1, partWords: false,
      });
    });
  });

  it('a part that returns nothing passes no case', () => {
    expect(cases.filter((v) => broken(v, {}).length === 0).map((v) => v.id)).toEqual([]);
  });

  it('every faulty sample has a line, and every line a faulty sample', () => {
    expect([...new Set(lines.map((line) => line.words))].sort()).toEqual([...samples].sort());
  });

  it.each(samples)('fails the cases of its lines and no other: %s', (words) => {
    const named = lines.filter((line) => line.words === words).flatMap((line) => line.where);
    expect(cases.filter((v) => broken(v, observe(v, words)).length > 0).map((v) => short(v.id)).sort()).toEqual([...named].sort());
  });

  it.each(lines.map((line) => [line.words, line.where.join(' '), line] as const))('a button that %s breaks every key of its line in %s', (words, _, line) => {
    expect(line.where).toHaveLength(1);
    expect(line.keys.length).toBeGreaterThan(0);
    const v = cases.find((one) => short(one.id) === line.where[0])!;
    expect(line.keys.filter((key) => !v.observeVia.includes(key))).toEqual([]);
    const wrong = broken(v, observe(v, words));
    expect(line.keys.filter((key) => !wrong.includes(key))).toEqual([]);
  });

  it('every case has a faulty sample, and every key is broken by one', () => {
    expect(cases.map((v) => short(v.id)).filter((id) => !lines.some((line) => line.where.includes(id)))).toEqual([]);
    const keys = [...new Set(cases.flatMap((v) => v.observeVia))];
    expect(keys.filter((key) => !lines.some((line) => line.keys.includes(key)))).toEqual([]);
  });
});
