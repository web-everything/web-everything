import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { relativeTimeSuite } from '../relative-time.vectors.js';
import { assertConformanceSuite } from '../schema.js';
import { conformanceSuites } from '../index.js';
import {
  declaredBy, germanForm, germanWordings, germanWords, runVector, samples, unfitWords, wordingsToCheck, type OwnWords,
  type Sample,
} from './relative-time.fixture.js';

const short = (id: string) => id.replace('relative-time/time/', '');
const cases = relativeTimeSuite.vectors;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

type Count = { n: number; unit: string };
type Value = {
  ago?: Count; ahead?: Count; now?: true; day?: { at: string; year: boolean }; length?: Count; underMinute?: true;
  notKnown?: true; exact?: { at: string; shown: string }; tip?: string; lang?: string; zone?: string;
};

/** A word value of a case in words, as the contract says; `german` is what the binding gives for German. */
function words(value: unknown, german: OwnWords): unknown {
  if (value === null || typeof value !== 'object') return value;
  const v = value as Value;
  const lang = v.lang ?? 'en';
  const timeZone = v.zone ?? 'UTC';
  const relative = (n: number, unit: string, numeric: 'always' | 'auto' = 'always') =>
    new Intl.RelativeTimeFormat(lang, { style: 'short', numeric }).format(n, unit as Intl.RelativeTimeFormatUnit);
  const date = (at: string, options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(lang, { ...options, timeZone }).format(Date.parse(at));
  if (v.tip !== undefined) return date(v.tip, { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const parts: string[] = [];
  if (v.ago) parts.push(relative(-v.ago.n, v.ago.unit));
  if (v.ahead) parts.push(relative(v.ahead.n, v.ahead.unit));
  if (v.now) parts.push(relative(0, 'second', 'auto'));
  if (v.day) parts.push(date(v.day.at, { day: 'numeric', month: 'short', ...(v.day.year ? { year: 'numeric' as const } : {}) }));
  if (v.length) {
    parts.push(new Intl.NumberFormat(lang, { style: 'unit', unit: v.length.unit, unitDisplay: 'long' }).format(v.length.n));
  }
  if (v.underMinute) parts.push(lang === 'de' ? german.underMinute : 'under a minute');
  if (v.notKnown) parts.push(lang === 'de' ? german.notKnown : 'not known');
  if (v.exact) {
    const { at, shown } = v.exact;
    parts.push(date(at, {
      hour: 'numeric', minute: '2-digit', ...(shown !== 'time' ? { day: 'numeric' as const, month: 'short' as const } : {}),
      ...(shown === 'year' ? { year: 'numeric' as const } : {}),
    }));
  }
  return parts.join(', ');
}

/** What a key of a case expects, with its word values in words. */
function wanted(key: string, value: unknown, german: OwnWords): unknown {
  if (key === 'seen' || key === 'tip') return (value as unknown[]).map((one) => words(one, german));
  if (key === 'readings') {
    return (value as Record<string, unknown>[]).map((r) => Object.fromEntries(
      Object.entries(r).map(([k, v]) => [k, wanted(k, v, german)]),
    ));
  }
  return value;
}

/** The keys of the case that do not come out as expected. */
function broken(v: (typeof cases)[number], got: Record<string, unknown>, german: OwnWords = germanWords) {
  return v.observeVia.filter((key) => !same(got[key], wanted(key, (v.expect as Record<string, unknown>)[key], german)));
}

/** The keys that do not pass for a faulty sample: wrong, or with a German wording for a person to check. */
function notPassed(v: (typeof cases)[number], sample: Sample) {
  const got = runVector(v, sample);
  const check = wordingsToCheck(v, got).map((one) => one.key);
  const wrong = broken(v, got, declaredBy(sample));
  return v.observeVia.filter((key) => wrong.includes(key) || check.includes(key));
}

const contractPath = join(dirname(fileURLToPath(import.meta.url)), '../relative-time-harness-contract.md');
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
    const [, sample = '', where = '', keys = ''] = line.split('|').map((cell) => cell.trim());
    return { words: sample as Sample, where: quoted(where), keys: quoted(keys) };
  });

describe('the relative time on the model', () => {
  it.each([
    ['ordinary tags', '<i>soon</i>', 'soon'],
    ['double-quoted delimiters', '<i title="later > now">soon</i>', 'soon'],
    ['single-quoted delimiters', "<i title='later > now'>soon</i>", 'soon'],
    ['nested script delimiters', '<scr<script>ipt>soon</scr<script>ipt>', 'iptsoonipt'],
    ['nested delimiters', 'before <i<i>>soon</i<i>> after', 'before soon after'],
    ['unfinished tags', 'before <marker', 'before marker'],
    ['an unfinished tag with a quoted delimiter', 'before <a title="x>y', 'before a title="xy'],
    ['an unfinished tag with a second opening delimiter', 'before <one <two', 'before one two'],
    ['a lone closing delimiter', 'soon > later', 'soon  later'],
    ['encoded delimiters', '&lt;i&gt;soon&lt;/i&gt;', '&lt;i&gt;soon&lt;/i&gt;'],
  ])('keeps %s as text and removes markup delimiters in the faulty sample', (_, inside, stripped) => {
    const source = cases.find((v) => short(v.id) === 'markup-inside-is-words')!;
    const vector = {
      ...source,
      steps: [{
        do: 'render', now: '2026-06-15T12:00:00Z', zone: 'UTC', lang: 'en',
        times: [{ id: 'one', attributes: { datetime: 'soon' }, inside }],
      }],
    };
    expect(runVector(vector).seen).toEqual([inside]);
    const got = runVector(vector, 'reads the words inside as markup');
    expect(got.seen).toEqual([stripped]);
    expect((got.seen as string[])[0]).not.toMatch(/[<>]/);
  });

  it('is a well-formed suite, and registered', () => {
    expect(() => assertConformanceSuite(relativeTimeSuite)).not.toThrow();
    expect(conformanceSuites).toContain(relativeTimeSuite);
    expect(cases).toHaveLength(88);
  });

  it.each(cases.map((v) => [short(v.id), v] as const))('a right part passes %s', (_, v) => {
    expect(broken(v, runVector(v))).toEqual([]);
  });

  it('a right part with other German words of its own passes every case', () => {
    const other = { underMinute: 'keine Minute', notKnown: 'unbekannt' };
    expect(cases.filter((v) => broken(v, runVector(v, undefined, other), other).length > 0).map((v) => short(v.id))).toEqual([]);
  });

  it.each([
    ['the model has', germanWords, []],
    ['another part has', { underMinute: 'keine Minute', notKnown: 'unbekannt' }, []],
    ['hold those letters inside a word', { underMinute: 'Bananenminute', notKnown: 'unbekannt' }, []],
    ['lack one', { underMinute: 'keine Minute' }, ['notKnown']],
    ['are empty', { underMinute: '', notKnown: ' ' }, ['underMinute', 'notKnown']],
    ['are no text', { underMinute: 0, notKnown: 'unbekannt' }, ['underMinute']],
    ['are a dash', { underMinute: 'keine Minute', notKnown: '\u2014' }, ['notKnown']],
    ['are a hyphen', { underMinute: 'keine Minute', notKnown: '-' }, ['notKnown']],
    ['are the English for under a minute', { underMinute: 'Under a minute', notKnown: 'unbekannt' }, ['underMinute']],
    ['are the English for not known', { underMinute: 'keine Minute', notKnown: 'not known' }, ['notKnown']],
    ['are the English of the other', { underMinute: 'not known', notKnown: 'unbekannt' }, ['underMinute']],
    ['do not differ', { underMinute: 'unbekannt', notKnown: 'unbekannt' }, ['underMinute', 'notKnown']],
    ['hold a digit', { underMinute: 'unter 1 Minute', notKnown: 'unbekannt' }, ['underMinute']],
    ['hold NaN', { underMinute: 'NaN Minuten', notKnown: 'unbekannt' }, ['underMinute']],
  ] as const)('own German words that %s', (_, given, unfit) => {
    expect(unfitWords(given)).toEqual(unfit);
  });

  it('the contract and the judge list the same German wordings', () => {
    const from = contract.indexOf('### German wordings');
    const listed = contract.slice(from, contract.indexOf('\n## ', from)).split('\n').filter((line) => line.startsWith('| `'))
      .map((line) => {
        const [, form = '', wordings = ''] = line.split('|');
        return [quoted(form)[0] ?? '', quoted(wordings)] as const;
      });
    expect(Object.fromEntries(listed)).toEqual(germanWordings);
  });

  it('the list holds what this platform writes, and a row for every German form of the cases', () => {
    const values = (value: unknown): unknown[] => (value !== null && typeof value === 'object'
      ? [value, ...Object.values(value).flatMap(values)] : []);
    const forms = new Set(cases.flatMap((v) => values(v.expect)).map(germanForm).filter((form) => form !== null));
    expect([...forms].sort()).toEqual(Object.keys(germanWordings).sort());
    expect(cases.flatMap((v) => wordingsToCheck(v, runVector(v)))).toEqual([]);
  });

  it('a wrong German wording that is drawn is reported with its form and wording', () => {
    const found = (sample: Sample) => cases.flatMap((v) => wordingsToCheck(v, runVector(v, sample)));
    expect(found('writes a wrong German plural for one day')).toContainEqual(
      { key: 'seen', form: 'ago 1 day', wording: 'vor 1 Tage' },
    );
    expect(found('declares a German word of its own with the wrong number')).toContainEqual(
      { key: 'seen', form: 'underMinute', wording: 'weniger als eine Minuten' },
    );
  });

  it('a wording off the list is complete only with a name and a date beside it', () => {
    const other = { underMinute: 'keine Minute', notKnown: 'unbekannt' };
    const v = cases.find((one) => short(one.id) === 'a-length-in-german')!;
    const got = runVector(v, undefined, other);
    const open = [{ key: 'seen', form: 'underMinute', wording: 'keine Minute' }];
    const entry = { form: 'underMinute', wording: 'keine Minute', by: 'A. Reader', date: '2026-01-02' };
    expect(broken(v, got, other)).toEqual([]);
    expect(wordingsToCheck(v, got)).toEqual(open);
    expect(wordingsToCheck(v, got, [entry])).toEqual([]);
    for (const wrong of [{ by: ' ' }, { date: '' }, { date: '2026-02-30' }, { form: 'notKnown' }, { wording: 'keine' }]) {
      expect(wordingsToCheck(v, got, [{ ...entry, ...wrong }])).toEqual(open);
    }
  });

  it('every faulty sample has a line, and every line a faulty sample', () => {
    expect([...new Set(lines.map((line) => line.words))].sort()).toEqual([...samples].sort());
  });

  it.each(samples)('fails the cases of its lines and no other: %s', (sample) => {
    const named = lines.filter((line) => line.words === sample).flatMap((line) => line.where);
    expect(cases.filter((v) => notPassed(v, sample).length > 0).map((v) => short(v.id)).sort()).toEqual([...named].sort());
  });

  it.each(lines.map((line) => [line.words, line.where.join(' '), line] as const))('%s breaks exactly the keys of its line in %s', (sample, _, line) => {
    expect(line.where).toHaveLength(1);
    const v = cases.find((one) => short(one.id) === line.where[0])!;
    expect(notPassed(v, sample).sort()).toEqual([...line.keys].sort());
  });

  it('no two samples give the same result everywhere', () => {
    const results = samples.map((sample) => JSON.stringify(cases.map((v) => runVector(v, sample))));
    expect(new Set(results).size).toBe(samples.length);
  });

  it('every case has a sample of its own', () => {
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
