/**
 * Behavioral conformance vectors for Record Strip, from the strip rules (RP) of its page and the record value rules (RV)
 * of the Record Table page that those rules name. Steps and keys: `record-strip-harness-contract.md`.
 */
import type { ConformanceVectorSuite } from './schema.js';

const contract = '@webeverything/record-strip';

type Extra = { width?: number; direction?: 'rtl'; attributes?: Record<string, string>; properties?: Record<string, unknown> };

const render = (properties: Record<string, unknown>, extra: Extra = {}) => ({
  do: 'render',
  width: extra.width ?? 800,
  ...(extra.direction ? { direction: extra.direction } : {}),
  attributes: { label: 'Nightly check', ...extra.attributes },
  properties,
});

const vector = (id: string, steps: ConformanceVectorSuite['vectors'][number]['steps'], expect: Record<string, unknown>) => {
  const deep = Object.keys(expect).filter((key) => expect[key] !== null && typeof expect[key] === 'object');
  return {
    id: `record-strip/${id}`,
    contract,
    steps,
    expect: { ...expect, matchers: Object.fromEntries(deep.map((key) => [key, 'deep-equal' as const])) },
    observeVia: Object.keys(expect),
  };
};

const strip = (id: string, properties: Record<string, unknown>, expect: Record<string, unknown>, extra: Extra = {}) =>
  vector(id, [render(properties, extra)], expect);

const share = (id: string, properties: Record<string, unknown>, expect: Record<string, unknown>, extra: Extra = {}) =>
  strip(id, properties, expect, { ...extra, attributes: { shape: 'share', label: 'Where the time went', ...extra.attributes } });

const hidden = { reason: 'hidden' };
const unknown = { reason: 'unknown' };

/** `count` texts that all differ. */
const steps = (count: number) => Array.from({ length: count }, (_, i) => `step ${String.fromCharCode(97 + Math.floor(i / 26))}${String.fromCharCode(97 + (i % 26))}`);
const from = (first: number, last: number) => Array.from({ length: last - first + 1 }, (_, i) => first + i);

export const recordStripSuite: ConformanceVectorSuite = {
  standard: 'record-strip',
  contract,
  vectors: [
    // One picture, one name.
    strip('name/the-label-then-each-cell', { labels: ['Mon', 'Tue', 'Wed'], texts: ['passed', 'failed', 'skipped'] }, {
      images: 1, nameStart: 'Nightly check', nameItems: [['Mon', 'passed', 1], ['Tue', 'failed', 1], ['Wed', 'skipped', 1]],
    }),
    strip('name/equal-neighbours-are-taken-together', { texts: ['passed', 'passed', 'passed', 'failed', 'passed'] }, {
      nameItems: [[null, 'passed', 3], [null, 'failed', 1], [null, 'passed', 1]], places: [0, 1, 2, 3, 4],
    }),
    strip('name/a-summary-stands-for-the-list', {
      texts: ['passed', null, null, null], values: [1, null, 'many', 4], absences: [null, unknown, null, hidden],
    }, {
      nameStart: 'Nightly check', nameHas: ['Help step 2 of 4'], nameItems: [],
      nameCounts: { 'not-read': 1, unreadable: 1, hidden: 1 },
    }, { attributes: { summary: 'Help step 2 of 4' } }),
    vector('name/without-a-label', [{ do: 'render', width: 800, attributes: {}, properties: { texts: ['yes', 'no'] } }], {
      images: 1, nameStart: null, nameItems: [[null, 'yes', 1], [null, 'no', 1]],
    }),
    strip('name/many-groups-are-all-accounted-for', { texts: steps(14) }, { listComplete: true }),

    // Missing is not none; a hidden value gives nothing away.
    strip('values/what-has-no-value-does-not-look-like-zero', {
      values: [0, null, 'many', 'vault-q8'], absences: [null, unknown, null, hidden],
    }, {
      unlikeZero: [true, true, true], nameCounts: { 'not-read': 1, unreadable: 1, hidden: 1 }, places: [0, 1, 2, 3],
    }),
    strip('hidden/a-hidden-value-gives-nothing-away', {
      values: [3, 73519, 10], texts: [null, 'zed-5521 runs', null], absences: [null, hidden, null],
    }, {
      nowhere: ['73519', '73,519', 'zed-5521'], sameFillsWithout: true, places: [0, 1, 2], nameCounts: { hidden: 1 },
    }),
    strip('shade/darker-for-more-and-none-at-zero', { values: [40, 0, 5] }, { fills: [2, 0, 1] }),
    strip('tones/are-told-apart-without-colour', {
      texts: ['passed', 'failed', 'late', 'waiting'], tones: ['success', 'error', 'warning', 'neutral'],
    }, { toldApart: true }),

    // Equal cells.
    strip('equal/all-cells-have-one-width-and-the-last-are-kept', { texts: ['ok', 'a much longer state', 'late', 'no', 'yes'] }, {
      sameWidth: true, places: [2, 3, 4], leftOutSaid: 2, nameCounts: { 'left-out': 2 },
    }, { attributes: { 'max-cells': '3' } }),
    strip('equal/fourteen-cells-when-not-given', { texts: steps(17) }, {
      places: from(3, 16), leftOutSaid: 3, nameCounts: { 'left-out': 3 }, piecesHeld: ['cell', 'left-out'],
    }),
    strip('equal/a-max-cells-that-cannot-be-read-counts-as-not-given', { texts: steps(16) }, {
      places: from(2, 15), leftOutSaid: 2,
    }, { attributes: { 'max-cells': 'many' } }),

    // Shares.
    share('share/widths-follow-the-sizes-and-none-is-left-out', { texts: ['pack', 'wait', 'road'], sizes: [5, 3, 2] }, {
      tenths: [5, 3, 2], places: [0, 1, 2], leftOutSaid: null,
    }, { attributes: { 'max-cells': '2' } }),
    share('share/a-larger-whole-leaves-the-rest-empty', { texts: ['pack', 'wait'], sizes: [10, 6] }, {
      tenths: [5, 3], cellsDrawn: 2,
    }, { attributes: { whole: '20' } }),
    share('share/a-smaller-whole-is-not-used', { texts: ['pack', 'wait', 'road'], sizes: [5, 3, 2] }, {
      tenths: [5, 3, 2], warned: true,
    }, { attributes: { whole: '4' } }),
    share('share/a-whole-that-cannot-be-read-counts-as-not-given', { texts: ['pack', 'wait', 'road'], sizes: [5, 3, 2] }, {
      tenths: [5, 3, 2],
    }, { attributes: { whole: 'many' } }),
    share('share/a-tiny-size-beside-a-large-one-is-seen', { texts: ['pack', 'sign', 'road'], sizes: [1000, 1, 999] }, {
      places: [0, 1, 2], wideEnough: true,
    }),
    share('share/more-cells-than-the-place-can-hold', {
      texts: steps(60), sizes: from(1, 60).map(() => 1), tones: from(1, 60).map((n) => (n % 2 ? 'success' : 'error')),
    }, {
      wideEnough: true, cutOff: false, mixedCells: true, mixedUnlikeTones: true, listComplete: true,
    }, { width: 100 }),
    share('share/a-size-of-zero-is-said-and-not-drawn', { texts: ['pack', 'customs', 'road'], sizes: [5, 0, 5] }, {
      places: [0, 2], nameHas: ['customs'],
    }),
    share('share/a-size-that-cannot-be-drawn-is-unreadable', { texts: ['pack', 'wait', 'sign', 'road'], sizes: [5, -3, 'many', 5] }, {
      places: [0, 3], tenths: [5, 5], nameCounts: { unreadable: 2 },
    }),
    share('share/a-known-gap-is-a-cell-and-not-missing', {
      texts: ['up', 'not watched', 'down'], tones: ['success', null, 'error'], sizes: [5, 3, 2],
    }, { places: [0, 1, 2], nameHas: ['not watched'], nameCounts: {} }),
    share('share/what-is-not-known-keeps-its-width', {
      texts: ['pack', null, 'road'], sizes: [5, 3, 2], absences: [null, unknown, null],
    }, { tenths: [5, 3, 2], nameCounts: { 'not-read': 1 } }),
    share('share/a-hidden-size-stops-the-shares', {
      texts: ['pack', 'wait', 'road'], sizes: [73519, 4111, 2390], absences: [hidden, null, null],
    }, {
      sameDrawingWhenSizesChange: true, numbersInName: [1], nameCounts: { hidden: 1 },
      nowhere: ['73519', '73,519', '4111', '4,111', '2390', '2,390'],
    }),
    share('share/a-hidden-size-beside-a-whole-leaves-no-rest', {
      texts: ['pack', 'wait', 'road'], sizes: [73519, 4111, 2390], absences: [hidden, null, null],
    }, {
      sameDrawingWhenSizesChange: true, numbersInName: [1], nameCounts: { hidden: 1 },
      nowhere: ['73519', '73,519', '4111', '4,111', '2390', '2,390', '100000', '100,000', '19980', '19,980'],
    }, { attributes: { whole: '100000' } }),

    // Direction and room.
    strip('room/equal-cells-shrink-in-a-narrow-place', { texts: steps(14) }, {
      wraps: false, cutOff: false, wideEnough: true,
    }, { width: 120 }),
    strip('room/equal-cells-then-go-on-in-a-second-line', { texts: steps(30) }, {
      wraps: true, cutOff: false, wideEnough: true, places: from(0, 29),
    }, { width: 80, attributes: { 'max-cells': '30' } }),
    share('room/shares-shrink-with-the-place', { texts: ['pack', 'wait', 'road'], sizes: [5, 3, 2] }, {
      tenths: [5, 3, 2], cutOff: false,
    }, { width: 60 }),
    strip('direction/the-first-cell-stands-where-a-line-starts', { texts: ['yes', 'no', 'late'] }, {
      startSide: 'right', places: [0, 1, 2],
    }, { direction: 'rtl' }),

    // Empty, and nothing to press.
    strip('empty/says-the-empty-text-and-draws-no-strip', { texts: [] }, {
      text: ['No runs yet'], images: 0, cellsDrawn: 0,
    }, { attributes: { empty: 'No runs yet' } }),
    strip('empty/says-that-there-is-nothing', {}, { saysSomething: true, images: 0, cellsDrawn: 0 }),
    strip('reader/nothing-stops-the-tab-key-or-can-be-pressed', {
      labels: ['Mon', 'Tue'], texts: ['passed', 'failed'], tones: ['success', 'error'],
    }, { stops: 0, pressable: 0 }),

    // Text is text.
    strip('text/host-text-is-never-markup', { labels: ['<i>Mon</i>'], texts: ['<b>passed</b>'] }, {
      noElement: ['u', 'b', 'i'], nameHas: ['<u>Check</u>', '<i>Mon</i>', '<b>passed</b>'],
    }, { attributes: { label: '<u>Check</u>' } }),

    // Redraw.
    vector('redraw/lists-changed-in-one-turn-are-one-redraw', [
      render({ texts: ['passed'], tones: ['success'], keys: ['key-zq81'] }),
      { do: 'set', properties: { texts: ['passed', 'failed'], tones: ['success', 'error'], keys: ['key-zq81', 'key-zq82'] } },
    ], {
      redraws: 1, nameItems: [[null, 'passed', 1], [null, 'failed', 1]], places: [0, 1],
      nowhere: ['key-zq81', 'key-zq82'],
    }),
    vector('redraw/a-changed-attribute-draws-again', [
      render({ texts: ['a', 'b', 'c', 'd'] }),
      { do: 'set', attributes: { 'max-cells': '2' } },
    ], { places: [2, 3], leftOutSaid: 2 }),
  ],
};
