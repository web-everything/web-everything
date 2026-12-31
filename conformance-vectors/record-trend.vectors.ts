/**
 * Behavioral conformance vectors for Record Trend, from the trend rules (RD) of its page and the record value rules (RV)
 * of the Record Table page. Steps and keys: `record-trend-harness-contract.md`.
 */
import type { ConformanceVectorSuite } from './schema.js';

const contract = '@webeverything/record-trend';

type Lists = Record<string, unknown>;
type Extra = { lang?: string; lineRoom?: number; direction?: 'rtl'; motion?: 'reduce'; attributes?: Record<string, string> };

const render = (properties: Lists, extra: Extra = {}) => ({
  do: 'render',
  lineRoom: extra.lineRoom ?? 200,
  ...(extra.lang ? { lang: extra.lang } : {}),
  ...(extra.direction ? { direction: extra.direction } : {}),
  ...(extra.motion ? { motion: extra.motion } : {}),
  attributes: { label: 'Calls', ...extra.attributes },
  properties,
});
const set = (change: { attributes?: Record<string, string>; properties?: Lists }) => ({ do: 'set', ...change });
const resize = (lineRoom: number) => ({ do: 'resize', lineRoom });

const vector = (id: string, steps: ConformanceVectorSuite['vectors'][number]['steps'], expect: Record<string, unknown>) => {
  const deep = Object.keys(expect).filter((name) => expect[name] !== null && typeof expect[name] === 'object');
  return {
    id: `record-trend/${id}`,
    contract,
    steps,
    expect: { ...expect, matchers: Object.fromEntries(deep.map((name) => [name, 'deep-equal' as const])) },
    observeVia: Object.keys(expect),
  };
};

const trend = (id: string, properties: Lists, expect: Record<string, unknown>, extra: Extra = {}) =>
  vector(id, [render(properties, extra)], expect);

/** A list that is nothing but `entry` at place `place`. */
const only = (place: number, entry: unknown) => Array.from({ length: place + 1 }, (_, i) => (i === place ? entry : null));

const hiddenNumbers = ['73519', '73,519'];
const hiddenAt = (place: number) => only(place, { reason: 'hidden' });

export const recordTrendSuite: ConformanceVectorSuite = {
  standard: 'record-trend',
  contract,
  vectors: [
    // The name.
    trend('name/the-label-and-the-readings', { values: [4, 10, 6] }, {
      images: 1, stops: 0, nameOrder: ['label', 'last', 'range'], nameLast: 6, lastUnit: true,
      nameRange: [4, 10], nameHas: ['Calls'],
    }, { attributes: { unit: 'ms' } }),
    trend('name/a-summary-stands-for-the-readings', { values: [4, null, 10, 6] }, {
      nameHas: ['Calls', 'Held steady all week'], nameOrder: ['label', 'summary', 'last'], nameLast: 6, lastUnit: true,
      nameRange: null, nameCounts: { missing: 1 },
    }, { attributes: { summary: 'Held steady all week', unit: 'ms' } }),
    trend('name/a-summary-keeps-a-hidden-last-reading-hidden', { values: [4, 10, 73519], absences: hiddenAt(2) }, {
      nameOrder: ['label', 'summary', 'last'], nameLast: 'hidden', nameRange: null, nameCounts: { hidden: 1 },
      nowhere: hiddenNumbers,
    }, { attributes: { summary: 'Held steady all week' } }),

    // The last reading.
    trend('last/stands-beside-the-line', { values: [4, 10, 6] }, {
      textSaid: 6, textUnit: true, saidTimes: 1, marked: [2], images: 1,
    }, { attributes: { unit: 'ms' } }),
    vector('last/text-hidden-from-sight-only', [
      render({ values: [4, 10, 6] }), set({ attributes: { 'text-hidden': '' } }),
    ], { textBefore: 6, textSaid: null, saidTimes: 1, nameLast: 6, lineDrawn: true }),
    trend('last/text-hidden-never-hides-a-missing-one', { values: [4, 10, null] }, {
      textSaid: 'none', nameLast: 'none', marked: [], strokes: [[0, 1]],
    }, { attributes: { 'text-hidden': '' } }),
    trend('last/text-hidden-never-hides-a-hidden-one', { values: [4, 10, 73519], absences: hiddenAt(2) }, {
      textSaid: 'hidden', nameLast: 'hidden', marked: [], nowhere: hiddenNumbers,
    }, { attributes: { 'text-hidden': '' } }),
    trend('last/text-hidden-never-hides-an-unreadable-one', { values: [4, 10, 'many'] }, {
      textSaid: 'unreadable', nameLast: 'unreadable', marked: [], strokes: [[0, 1]],
    }, { attributes: { 'text-hidden': '' } }),

    trend('last/not-known-is-said', { values: [4, 10, null], absences: only(2, { reason: 'unknown' }) }, {
      textSaid: 'unknown', nameLast: 'unknown', marked: [], strokes: [[0, 1]], nameCounts: { missing: 1 },
    }),
    trend('last/a-small-number-is-not-zero', { values: [1, 0.0004] }, { readsZero: false, marked: [1] }),

    // Seconds in the three duration forms.
    trend('format/largest', { values: [600, -5, 5400] }, {
      textSaid: '1h', nameLast: '1h', nameRange: ['10m', '1h'], nameCounts: { unreadable: 1 }, strokes: [[0], [2]],
    }, { attributes: { format: 'largest' } }),
    trend('format/two', { values: [600, -5, 5400] }, {
      textSaid: '1h 30m', nameRange: ['10m 0s', '1h 30m'], nameCounts: { unreadable: 1 }, strokes: [[0], [2]],
    }, { attributes: { format: 'two' } }),
    trend('format/clock', { values: [600, -5, 5400] }, {
      textSaid: '1:30:00', nameRange: ['0:10:00', '1:30:00'], nameCounts: { unreadable: 1 }, strokes: [[0], [2]],
    }, { attributes: { format: 'clock' } }),

    // Gaps.
    trend('gaps/at-the-start-inside-and-at-the-end', { values: [null, 2, 4, null, 6, 'many', 8, 10, null] }, {
      strokes: [[1, 2], [4], [6, 7]], heights: { 1: 2, 2: 4, 4: 6, 6: 8, 7: 10 }, marked: [],
      textSaid: 'none', nameCounts: { missing: 3, unreadable: 1 },
    }),

    // Hidden.
    trend('hidden/gives-nothing-away', { values: [3, 73519, 10], absences: hiddenAt(1) }, {
      strokes: [[0], [2]], heights: { 0: 3, 2: 10 }, across: { 0: 0, 2: 10 }, nameRange: [3, 10],
      nameCounts: { hidden: 1 }, nowhere: hiddenNumbers, sameWhateverHidden: true,
    }),

    trend('hidden/one-of-several-entries-says-so', {
      values: [3, 73519, 10], absences: [null, [{ reason: 'unknown' }, { reason: 'hidden' }]],
    }, {
      strokes: [[0], [2]], heights: { 0: 3, 2: 10 }, nameRange: [3, 10], nameCounts: { hidden: 1 }, nowhere: hiddenNumbers,
      sameWhateverHidden: true,
    }),

    trend('hidden/an-entry-can-say-hidden-true', { values: [3, 73519, 10], absences: only(1, { hidden: true }) }, {
      strokes: [[0], [2]], heights: { 0: 3, 2: 10 }, nameRange: [3, 10], nameCounts: { hidden: 1 }, nowhere: hiddenNumbers,
      sameWhateverHidden: true,
    }),

    // Height.
    trend('height/zero-is-inside-the-range', { values: [2, 4, 10] }, {
      heights: { 0: 2, 1: 4, 2: 10 }, across: { 0: 0, 1: 5, 2: 10 }, nameBegins: null,
    }),
    trend('height/all-below-zero', { values: [-10, -6, -2] }, { heights: { 0: 0, 1: 4, 2: 8 }, nameRange: [-10, -2] }),
    trend('height/readings-on-both-sides-of-zero', { values: [-5, 0, 5] }, { heights: { 0: 0, 1: 5, 2: 10 } }),
    trend('height/min-and-max-fix-the-ends', { values: [12, 15, 18] }, {
      heights: { 0: 2, 1: 5, 2: 8 }, nameBegins: 10, nameEnds: null, nameRange: [12, 18],
    }, { attributes: { min: '10', max: '20' } }),
    trend('height/a-max-below-zero-is-said', { values: [-10, -6] }, {
      heights: { 0: 0, 1: 8 }, nameEnds: -5, nameBegins: null, nameRange: [-10, -6],
    }, { attributes: { max: '-5' } }),
    trend('height/a-reading-beyond-each-end', { values: [5, 15, 25] }, {
      heights: { 0: 0, 1: 5, 2: 10 }, nameRange: [5, 25], nameCounts: { below: 1, above: 1 },
    }, { attributes: { min: '10', max: '20' } }),
    trend('height/a-min-not-below-max-drops-both', { values: [2, 4, 10] }, {
      heights: { 0: 2, 1: 4, 2: 10 }, nameBegins: null, warned: true,
    }, { attributes: { min: '20', max: '20' } }),

    // Many and few.
    trend('many/the-last-are-kept', { values: [1, 2, 4, 6, 10] }, {
      strokes: [[2, 3, 4]], across: { 2: 0, 3: 5, 4: 10 }, nameRange: [4, 10], nameCounts: { 'left-out': 2 },
    }, { attributes: { 'max-readings': '3' } }),
    trend('few/one-reading-is-a-mark', { values: [5] }, { strokes: [[0]], onlyMark: true, marked: [0] }),
    trend('few/all-equal-give-a-level-line', { values: [5, 5, 5] }, { strokes: [[0, 1, 2]], level: true }),
    trend('few/all-zero-give-a-level-line', { values: [0, 0, 0] }, {
      strokes: [[0, 1, 2]], level: true, nameRange: [0, 0],
    }),

    // Direction and room.
    trend('room/right-to-left', { values: [2, 4, 10] }, {
      across: { 0: 0, 1: 5, 2: 10 }, heights: { 0: 2, 1: 4, 2: 10 },
    }, { direction: 'rtl' }),
    vector('room/the-line-goes-below-24-pixels', [render({ values: [4, 10, 6] }, { lineRoom: 24 }), resize(23)], {
      lineDrawnBefore: true, lineDrawn: false, textSaid: 6, cutOff: false,
    }),
    vector('room/the-line-stays-when-the-text-is-hidden', [
      render({ values: [4, 10, 6] }, { lineRoom: 24, attributes: { 'text-hidden': '' } }), resize(23),
    ], { lineDrawnBefore: true, lineDrawn: true, textSaid: null, cutOff: false }),

    // Empty.
    trend('empty/says-the-empty-text', { values: [] }, { lineDrawn: false, text: ['No calls yet'] }, {
      attributes: { empty: 'No calls yet' },
    }),
    trend('empty/says-that-there-is-nothing', {}, { lineDrawn: false, saysSomething: true }),
    trend('empty/all-hidden-says-so', { values: [73519, 73519], absences: [{ reason: 'hidden' }, { reason: 'hidden' }] }, {
      lineDrawn: false, textSaid: 'hidden', emptySaid: false, nowhere: hiddenNumbers,
    }, { attributes: { empty: 'No calls yet' } }),
    trend('empty/all-unreadable-says-so', { values: ['many', 'few'] }, {
      lineDrawn: false, textSaid: 'unreadable', emptySaid: false,
    }, { attributes: { empty: 'No calls yet' } }),
    trend('empty/says-the-empty-text-when-all-are-missing', { values: [null, null] }, {
      lineDrawn: false, textSaid: null, emptySaid: true,
    }, { attributes: { empty: 'No calls yet' } }),
    trend('empty/one-hidden-reading-keeps-the-empty-text-away', { values: [73519, null], absences: hiddenAt(0) }, {
      lineDrawn: false, textSaid: 'none', emptySaid: false, nowhere: hiddenNumbers,
    }, { attributes: { empty: 'No calls yet' } }),
    vector('empty/the-readings-are-taken-away', [
      render({ values: [4, 10, 6] }, { attributes: { empty: 'No calls yet' } }), set({ properties: { values: [] } }),
    ], { lineDrawnBefore: true, lineDrawn: false, text: ['No calls yet'] }),

    // Redraw.
    vector('redraw/a-new-reading-with-less-movement', [
      render({ values: [4, 10] }, { motion: 'reduce' }), set({ properties: { values: [4, 10, 6] } }),
    ], { strokes: [[0, 1, 2]], textSaid: 6, nameLast: 6, announced: false, moves: false }),

    // Host text and names for styling.
    trend('text/host-text-is-never-markup', { values: [4, 10] }, {
      noElement: ['u', 'i', 's', 'ellipse'], nameHas: ['<u>Calls</u>', '<i>steady</i><ellipse></ellipse>'], text: ['<s>ms</s>'],
    }, { attributes: { label: '<u>Calls</u>', unit: '<s>ms</s>', summary: '<i>steady</i><ellipse></ellipse>' } }),
    trend('text/the-empty-text-is-never-markup', { values: [] }, { noElement: ['s'], text: ['<s>None yet</s>'] }, {
      attributes: { empty: '<s>None yet</s>' },
    }),
    trend('text/numbers-in-the-language-of-the-page', { values: [1, 1234.5] }, {
      text: ['1.234,5'], nameHas: ['1.234,5'], nowhere: ['1,234.5'],
    }, { lang: 'de' }),
    trend('pieces/carry-their-names', { values: [4, 10] }, {
      piecesHeld: ['trend', 'mark', 'value'], foreignPieces: [],
    }),
  ],
};
