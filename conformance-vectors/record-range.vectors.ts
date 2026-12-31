/**
 * Behavioral conformance vectors for Record Range, from the range rules (RA) of its page and the record value rules (RV)
 * and styling names (RS) of the Record Table page. Steps and keys: `record-range-harness-contract.md`.
 */
import type { ConformanceVectorSuite } from './schema.js';

const contract = '@webeverything/record-range';

type Input = {
  attributes?: Record<string, string>; properties?: Record<string, unknown>; width?: number; readerZone?: string;
  now?: string; without?: string[]; then?: ({ do: string } & Record<string, unknown>)[];
};

/** A day of March 2026, as a date alone. */
const day = (d: number) => `2026-03-${String(d).padStart(2, '0')}`;
/** The place of a value on a log scale between two ends, as a share of the width. */
const logPlace = (value: number, from: number, to: number) => Math.log(value / from) / Math.log(to / from);
/** Midnight of that day, in UTC. */
const at = (d: number) => `${day(d)}T00:00:00Z`;

const range = (id: string, input: Input, expect: Record<string, unknown>) => {
  const deep = Object.keys(expect).filter((key) => typeof expect[key] === 'object' && expect[key] !== null);
  return {
    id: `record-range/${id}`,
    contract,
    steps: [
      {
        do: 'render',
        width: input.width ?? 800,
        now: input.now ?? '2026-03-06T00:00:00Z',
        readerZone: input.readerZone ?? 'UTC',
        attributes: Object.fromEntries(Object.entries({ label: 'Steps', ...input.attributes })
          .filter(([name]) => !input.without?.includes(name))),
        // A copy of its own: a part that changes a list it is given changes no other case and no expected value.
        properties: structuredClone(input.properties ?? {}),
      },
      ...structuredClone(input.then ?? []),
    ],
    expect: { ...structuredClone(expect), matchers: Object.fromEntries(deep.map((key) => [key, 'deep-equal' as const])) },
    observeVia: Object.keys(expect),
  };
};

const two = { labels: ['Build', 'Test'], lows: [2, 10], highs: [20, 42] };
const one = { labels: ['Build'], lows: [2], highs: [20] };
const dates = { labels: ['Reports'], lows: [day(1)], highs: [day(11)] };
const hours = { labels: ['A'], lows: ['2026-03-02T14:00:00Z'], highs: ['2026-03-02T22:30:00Z'] };
const hidden = { hidden: true };
const largest = { duration: 'largest' };
/** One hidden end of a row: its high. */
const hiddenHigh = [null, null, hidden];
const unknown = { reason: 'unknown' };
const links = ['/steps/1', '/steps/2'];
const pair = { labels: ['Build', 'Deploy'], lows: [1, 2], highs: [5, 9], keys: ['a', 'b'], links };
const focusSecond = { do: 'focus', record: 1 };

export const recordRangeSuite: ConformanceVectorSuite = {
  standard: 'record-range',
  contract,
  vectors: [
    // Every figure as text.
    range('text/each-row-says-name-low-middle-and-high', {
      attributes: { unit: 'ms' },
      properties: { labels: ['Load', 'Paint'], lows: [12, 30], middles: [20, 40], highs: [90, 60] },
    }, {
      rows: [['Load', 12, 20, 90], ['Paint', 30, 40, 60]], namedAs: [['low', 'middle', 'high'], ['low', 'middle', 'high']],
      unitsSaid: [['ms', 'ms', 'ms'], ['ms', 'ms', 'ms']], rowNotes: [null, null], figures: 1, figureName: 'Steps',
      captionShown: true,
    }),
    range('text/the-page-names-the-values', {
      attributes: { 'low-label': 'typical', 'middle-label': 'usual', 'high-label': 'slow' },
      properties: { ...one, middles: [8] },
    }, { namedAs: [['typical', 'usual', 'slow']], rows: [['Build', 2, 8, 20]] }),
    range('text/durations', {
      attributes: { duration: 'two' }, properties: { labels: ['A'], lows: [5400], highs: [93600] },
    }, { rows: [['A', '1h 30m', '1d 2h']], namedAs: [['low', 'high']], endsSaid: ['1h 30m', '1d 2h'] }),
    range('text/a-date-is-the-same-day-everywhere', {
      attributes: { kind: 'date' }, properties: dates, readerZone: 'Pacific/Honolulu',
    }, { rows: [['Reports', day(1), day(11)]], endsSaid: [day(1), day(11)] }),
    range('text/times-in-the-zone-of-the-part', {
      attributes: { kind: 'time', zone: 'America/New_York' }, properties: hours, readerZone: 'Asia/Tokyo',
    }, {
      rows: [['A', '2026-03-02 09:00', '2026-03-02 17:30']], endsSaid: ['2026-03-02 09:00', '2026-03-02 17:30'],
      saysUnknownZone: false, saysReaderZone: false,
    }),
    range('text/an-unknown-zone-name-is-said', {
      attributes: { kind: 'time', zone: 'Nowhere/Unnamed' }, properties: hours, readerZone: 'Asia/Tokyo',
    }, { rows: [['A', '2026-03-02 23:00', '2026-03-03 07:30']], saysUnknownZone: true, saysReaderZone: true }),
    range('text/without-a-label-the-rows-stay', { properties: one, without: ['label'] }, {
      figures: 1, figureName: null, rows: [['Build', 2, 20]], drawing: true,
    }),
    range('text/a-hidden-caption-still-names-the-figure', { attributes: { 'caption-hidden': '' }, properties: one }, {
      figureName: 'Steps', captionShown: false,
    }),
    range('text/no-record-says-the-empty-text', { attributes: { empty: 'Nothing timed yet' } }, {
      text: ['Nothing timed yet', 'Steps'], rows: [], drawing: false, endsSaid: [],
    }),
    range('text/notes-and-partial-counts-stand-in-the-row', {
      properties: {
        labels: ['A', 'B', 'C'], lows: [2, null, 3], highs: [8, 9, 7], notes: ['night runs', null, null],
        coverage: [{ used: 9, of: 12, missing: 3 }, { used: 4, of: 6, missing: 2 }, { used: 5, of: 5, missing: 0 }],
      },
    }, { rowNotes: ['night runs', null, null], covered: [[9, 12], [4, 6], null] }),
    range('text/the-drawing-is-kept-from-assistive-technology', {
      attributes: { 'low-label': 'typical' }, properties: one,
    }, { drawingHidden: true, textRead: ['Build', 'typical'], drawing: true }),
    range('text/host-text-is-never-markup', {
      attributes: { label: '<u>Steps</u>', 'low-label': '<i>typical</i><ellipse></ellipse>' },
      properties: { ...one, labels: ['<b>Build</b>'], notes: ['<s>old</s>'] },
    }, {
      noElement: ['u', 'b', 'i', 'ellipse', 's'],
      text: ['<u>Steps</u>', '<b>Build</b>', '<i>typical</i><ellipse></ellipse>', '<s>old</s>'],
    }),
    range('text/what-cannot-be-read-is-said', { properties: { labels: ['A', 'B'], lows: ['many', 2], highs: [9, 'lots'] } }, {
      rows: [['A', null, 9], ['B', 2, null]], whyNot: ['unreadable', 'unreadable'], points: [[0, 1], [1, 0]],
      openEnds: [[0, 'low'], [1, 'high']], endsSaid: [2, 9],
    }),
    range('text/a-date-that-does-not-exist-is-unreadable', {
      attributes: { kind: 'date' },
      properties: { labels: ['A', 'B'], lows: ['2026-02-30', day(1)], highs: [day(11), '2026-03-05T10:00:00Z'] },
    }, { rows: [['A', null, day(11)], ['B', day(1), null]], whyNot: ['unreadable', 'unreadable'], endsSaid: [day(1), day(11)] }),
    range('text/a-duration-below-zero-is-unreadable', {
      attributes: { duration: 'largest' }, properties: { labels: ['A', 'B'], lows: [-5, 10], highs: [20, 30] },
    }, { rows: [['A', null, '20s'], ['B', '10s', '30s']], whyNot: ['unreadable'], points: [[0, 0.5]], drawn: [[1, 0, 1]] }),

    range('text/a-time-without-an-offset-is-unreadable', {
      attributes: { kind: 'time', zone: 'UTC' }, properties: { labels: ['A'], lows: ['2026-03-02T09:00:00'], highs: [at(3)] },
    }, { rows: [['A', null, '2026-03-03 00:00']], whyNot: ['unreadable'] }),
    range('text/a-shorter-list-is-missing', { properties: { labels: ['A', 'B'], lows: [1], highs: [5, 9] } }, {
      rows: [['A', 1, 5], ['B', null, 9]], whyNot: ['none'], openEnds: [[1, 'low']],
    }),
    range('text/values-of-a-row-that-differ-are-written-finer', {
      attributes: largest, properties: { labels: ['A', 'B'], lows: [3600, 60], highs: [7100, 120] },
    }, {
      rows: [['A', '1h 0m', '1h 58m'], ['B', '1m 0s', '2m 0s']], endsSaid: ['1m 0s', '1h 58m'], differSaid: [],
    }),
    range('text/ends-that-differ-are-written-finer', {
      attributes: largest, properties: { labels: ['A', 'B'], lows: [3600, 7100], highs: [3600, 7100] },
    }, {
      rows: [['A', '1h 0m', '1h 0m'], ['B', '1h 58m', '1h 58m']], endsSaid: ['1h 0m', '1h 58m'], differSaid: [],
    }),
    range('text/a-value-past-an-end-is-written-finer', {
      attributes: { ...largest, max: '3600' }, properties: { labels: ['A'], lows: [1800], highs: [3700] },
    }, {
      rows: [['A', '30m 0s', '1h 1m']], endsSaid: ['30m 0s', '1h 0m'], outsideSaid: [['high']], differSaid: [],
    }),
    range('text/a-value-past-the-start-is-written-finer', {
      attributes: { ...largest, min: '3700' }, properties: { labels: ['A'], lows: [3600], highs: [7200] },
    }, {
      rows: [['A', '1h 0m', '2h 0m']], endsSaid: ['1h 1m', '2h 0m'], outsideSaid: [['low']], differSaid: [],
    }),
    range('text/a-value-past-the-mark-is-written-finer', {
      attributes: { ...largest, mark: '3600' }, properties: { labels: ['A'], lows: [60], highs: [3700] },
    }, { rows: [['A', '1m 0s', '1h 1m']], markSaid: [null, '1h 0m'], differSaid: [] }),
    range('text/a-mark-past-an-end-is-written-finer', {
      attributes: { ...largest, max: '3600', mark: '3700' }, properties: { labels: ['A'], lows: [1800], highs: [3000] },
    }, {
      rows: [['A', '30m 0s', '50m 0s']], endsSaid: ['30m 0s', '1h 0m'], markSaid: [null, '1h 1m'], saysMarkOutside: true,
    }),
    range('text/finer-again-until-they-differ', {
      attributes: largest, properties: { labels: ['A'], lows: [90000], highs: [90100] },
    }, { rows: [['A', '25:00:00', '25:01:40']], endsSaid: ['25:00:00', '25:01:40'], differSaid: [] }),
    range('text/closer-than-the-finest-step-is-said-in-words', {
      attributes: largest, properties: { labels: ['A'], lows: [3600.2], highs: [3600.7] },
    }, { rows: [['A', '1:00:00', '1:00:00']], endsSaid: ['1:00:00', '1:00:00'], differSaid: [0, 'ends'] }),
    range('text/numbers-that-differ-get-more-digits', {
      properties: { labels: ['A'], lows: [1.00001], highs: [1.00002] },
    }, { rows: [['A', 1.00001, 1.00002]], endsSaid: [1.00001, 1.00002], differSaid: [] }),
    range('text/times-that-differ-get-seconds', {
      attributes: { kind: 'time', zone: 'UTC' },
      properties: { labels: ['A'], lows: ['2026-03-02T09:00:10Z'], highs: ['2026-03-02T09:00:40Z'] },
    }, {
      rows: [['A', '2026-03-02 09:00:10', '2026-03-02 09:00:40']],
      endsSaid: ['2026-03-02 09:00:10', '2026-03-02 09:00:40'],
    }),
    range('text/equal-values-stay-short', {
      attributes: { ...largest, mark: '3600' }, properties: { labels: ['A'], lows: [3600], highs: [3600] },
    }, { rows: [['A', '1h', '1h']], endsSaid: ['1h'], markSaid: [null, '1h'], differSaid: [] }),
    range('text/a-hidden-value-makes-nothing-finer', {
      attributes: largest,
      properties: { labels: ['A', 'B'], lows: [3600, 1800], highs: [7100, 1800], absences: [hiddenHigh, null] },
    }, { rows: [['A', '1h', null], ['B', '30m', '30m']], endsSaid: ['30m', '1h'], differSaid: [] }),
    // The clocks of New York go back on 1 November 2026: the hour after 01:00 comes twice.
    range('text/a-time-in-an-hour-that-comes-twice-has-its-offset', {
      attributes: { kind: 'time', zone: 'America/New_York' },
      properties: {
        labels: ['A', 'B'], lows: ['2026-11-01T05:50:00Z', '2026-11-01T08:00:00Z'],
        highs: ['2026-11-01T06:10:00Z', '2026-11-01T08:00:00Z'],
      },
    }, {
      rows: [
        ['A', '2026-11-01 01:50 -04:00', '2026-11-01 01:10 -05:00'], ['B', '2026-11-01 03:00', '2026-11-01 03:00'],
      ],
      endsSaid: ['2026-11-01 01:50 -04:00', '2026-11-01 03:00'], drawn: [[0, 0, 20 / 130]], points: [[1, 1]],
    }),

    // One scale.
    range('scale/the-ends-come-from-the-values', { properties: two }, {
      endsSaid: [2, 42], drawn: [[0, 0, 0.45], [1, 0.2, 1]], points: [], openEnds: [], cutEnds: [], markSaid: null,
      markAt: null, saysScaleFault: false, unevenSaid: 0, rowPlaces: [0, 1], markPlaces: [0, 1],
    }),
    range('scale/min-and-max-set-it', { attributes: { min: '0', max: '50' }, properties: two }, {
      endsSaid: [0, 50], drawn: [[0, 0.04, 0.4], [1, 0.2, 0.84]], cutEnds: [], saysScaleFault: false,
    }),
    range('scale/min-alone', { attributes: { min: '0' }, properties: two }, {
      endsSaid: [0, 42], drawn: [[0, 2 / 42, 20 / 42], [1, 10 / 42, 1]],
    }),
    range('scale/max-alone', { attributes: { max: '82' }, properties: two }, {
      endsSaid: [2, 82], drawn: [[0, 0, 18 / 80], [1, 0.1, 0.5]],
    }),
    range('scale/max-now-puts-today-at-the-edge', {
      attributes: { kind: 'date', zone: 'UTC', max: 'now', mark: 'now', 'mark-label': 'Today' }, now: at(11),
      properties: { labels: ['Reports'], lows: [day(1)], highs: [day(6)] },
    }, {
      endsSaid: [day(1), day(11)], drawn: [[0, 0, 0.5]], markAt: 1, markSaid: ['Today', day(11)], saysMarkOutside: false,
      saysScaleFault: false,
    }),
    range('scale/min-now', {
      attributes: { kind: 'time', zone: 'UTC', min: 'now' }, now: at(2),
      properties: { labels: ['A'], lows: [at(4)], highs: [at(6)] },
    }, { endsSaid: ['2026-03-02 00:00', '2026-03-06 00:00'], drawn: [[0, 0.5, 1]], saysScaleFault: false }),
    range('scale/a-value-outside-is-said-and-drawn-to-the-edge', {
      attributes: { min: '10', max: '20' }, properties: { labels: ['A'], lows: [5], middles: [15], highs: [30] },
    }, {
      endsSaid: [10, 20], drawn: [[0, 0, 1]], middles: [[0, 0.5]], cutEnds: [[0, 'start'], [0, 'end']],
      outsideSaid: [['low', 'high']], rows: [['A', 5, 15, 30]],
    }),
    range('scale/a-range-wholly-outside-and-one-at-the-ends', {
      attributes: { min: '10', max: '20' }, properties: { labels: ['A', 'B'], lows: [1, 10], highs: [4, 20] },
    }, {
      points: [[0, 0]], drawn: [[1, 0, 1]], cutEnds: [[0, 'start']], outsideSaid: [['low', 'high'], []], openEnds: [],
    }),
    range('scale/all-in-one-point', { properties: { labels: ['A'], lows: [7], highs: [7] } }, {
      points: [[0, 0.5]], drawn: [], endsSaid: [7], marksSeen: true, saysScaleFault: false,
    }),
    range('scale/middles-count-for-the-ends', { properties: { labels: ['A'], lows: [10], middles: [30], highs: [20] } }, {
      endsSaid: [10, 30], drawn: [[0, 0, 0.5]], middles: [[0, 1]], middleOutsideSaid: [true],
    }),
    range('scale/min-above-max', { attributes: { min: '20', max: '10' }, properties: two }, {
      saysScaleFault: true, drawing: false, endsSaid: [], rows: [['Build', 2, 20], ['Test', 10, 42]],
    }),
    range('scale/min-equal-to-max', { attributes: { min: '10', max: '10' }, properties: two }, {
      saysScaleFault: true, drawing: false,
    }),
    range('scale/one-end-beyond-every-value', { attributes: { min: '100' }, properties: two }, {
      saysScaleFault: true, drawing: false, rows: [['Build', 2, 20], ['Test', 10, 42]],
    }),
    range('scale/an-end-it-cannot-read-is-said', { attributes: { min: 'soon' }, properties: one }, {
      saysScaleFault: true, drawing: true, endsSaid: [2, 20],
    }),
    range('scale/an-unknown-scale-word-is-even', {
      attributes: { scale: 'ratio' }, properties: { labels: ['A', 'B'], lows: [1, 100], highs: [10, 1000] },
    }, { drawn: [[0, 0, 9 / 999], [1, 99 / 999, 1]], unevenSaid: 0 }),
    range('scale/an-unknown-kind-is-a-number', { attributes: { kind: 'money' }, properties: one }, {
      rows: [['Build', 2, 20]], drawn: [[0, 0, 1]], drawing: true,
    }),
    range('scale/a-hidden-row-changes-nothing', {
      properties: {
        labels: ['A', 'B'], lows: [2, 9000], middles: [10, null], highs: [20, 9999], absences: [null, { reason: 'hidden' }],
      },
    }, {
      endsSaid: [2, 20], drawn: [[0, 0, 1]], points: [], scaleKept: true, rows: [['A', 2, 10, 20], ['B', null]],
      nowhere: ['9000', '9,000', '9999', '9,999'],
    }),
    range('scale/one-hidden-end-keeps-the-rest', {
      properties: {
        labels: ['A', 'B'], lows: [2, 4], middles: [10, 8], highs: [20, 9999], links,
        absences: [null, [null, null, hidden]], coverage: [null, { used: 95, of: 154, missing: 59 }],
      },
    }, {
      rows: [['A', 2, 10, 20], ['B', 4, 8, null]], drawn: [[0, 0, 1]], points: [[1, 2 / 18]], openEnds: [[1, 'high']],
      middles: [[0, 8 / 18], [1, 6 / 18]], endsSaid: [2, 20], scaleKept: true, whyNot: ['hidden'],
      covered: [null, null], nowhere: ['9999', '9,999', '95', '154', '59'], linkTargets: ['https://app.example/steps/1', 'https://app.example/steps/2'],
    }),

    // A scale that is not even.
    range('log/ten-times-as-large-stands-the-same-step-further', {
      attributes: { scale: 'log' }, properties: { labels: ['A', 'B'], lows: [1, 100], highs: [10, 1000] },
    }, {
      drawn: [[0, 0, 1 / 3], [1, 2 / 3, 1]], endsSaid: [1, 1000], ticksAt: [[10, 1 / 3], [100, 2 / 3]], unevenSaid: 1,
    }),
    range('log/durations-write-the-round-values', {
      attributes: { scale: 'log', duration: 'largest' },
      properties: { labels: ['A', 'B'], lows: [60, 7200], highs: [600, 172800] },
    }, {
      rows: [['A', '1m', '10m'], ['B', '2h', '2d']],
      drawn: [[0, 0, logPlace(600, 60, 172800)], [1, logPlace(7200, 60, 172800), 1]],
      ticksAt: [[3600, logPlace(3600, 60, 172800)], [86400, logPlace(86400, 60, 172800)]], unevenSaid: 1,
    }),
    range('log/zero-and-below-are-said-and-not-drawn', {
      attributes: { scale: 'log' }, properties: { labels: ['A', 'B', 'C'], lows: [0, -5, 10], highs: [100, -1, 1000] },
    }, {
      points: [[0, 0.5]], openEnds: [[0, 'low']], drawn: [[2, 0, 1]], endsSaid: [10, 1000],
      notDrawnSaid: [['low'], ['low', 'high'], []], rows: [['A', 0, 100], ['B', -5, -1], ['C', 10, 1000]],
    }),
    range('log/an-end-at-zero-cannot-be-used', {
      attributes: { scale: 'log', min: '0' }, properties: { labels: ['A'], lows: [1], highs: [100] },
    }, { saysScaleFault: true, endsSaid: [1, 100], drawn: [[0, 0, 1]] }),
    range('log/dates-have-no-such-scale', {
      attributes: { kind: 'date', scale: 'log' },
      properties: { labels: ['A', 'B'], lows: [day(1), day(5)], highs: [day(3), day(11)] },
    }, { drawn: [[0, 0, 0.2], [1, 0.4, 1]], unevenSaid: 0, drawing: true }),

    // The range and its middle.
    range('band/a-low-equal-to-its-high-is-seen', { properties: { labels: ['A', 'B'], lows: [5, 1], highs: [5, 9] } }, {
      points: [[0, 0.5]], drawn: [[1, 0, 1]], marksSeen: true, openEnds: [],
    }),
    range('band/a-low-above-its-high-is-not-turned-round', {
      properties: { labels: ['A', 'B'], lows: [30, 1], middles: [20, 5], highs: [10, 9] },
    }, {
      rows: [['A', null, 20, null], ['B', 1, 5, 9]], whyNot: ['unreadable', 'unreadable'], drawn: [[1, 0, 1]], points: [],
      middles: [[1, 0.5]], endsSaid: [1, 9],
    }),
    range('band/the-middle-differs-by-shape', { properties: { labels: ['A'], lows: [0], middles: [5], highs: [10] } }, {
      middleByShape: true, middles: [[0, 0.5]], drawn: [[0, 0, 1]], middleOutsideSaid: [false],
    }),
    range('band/a-middle-outside-is-said-and-drawn-where-it-is', {
      properties: { labels: ['A', 'B'], lows: [10, 10], middles: [5, 15], highs: [20, 20] },
    }, { drawn: [[0, 1 / 3, 1], [1, 1 / 3, 1]], middles: [[0, 0], [1, 2 / 3]], middleOutsideSaid: [true, false] }),

    // What is missing.
    range('missing/no-low', { properties: { labels: ['A', 'B'], lows: [null, 2], highs: [9, 4] } }, {
      rows: [['A', null, 9], ['B', 2, 4]], points: [[0, 1]], openEnds: [[0, 'low']], drawn: [[1, 0, 2 / 7]],
      whyNot: ['none'], endsSaid: [2, 9],
    }),
    range('missing/no-high', { properties: { labels: ['A', 'B'], lows: [4, 2], highs: ['', 10] } }, {
      rows: [['A', 4, null], ['B', 2, 10]], points: [[0, 0.25]], openEnds: [[0, 'high']], drawn: [[1, 0, 1]],
      whyNot: ['none'], endsSaid: [2, 10],
    }),
    range('missing/neither-end', {
      properties: { labels: ['A', 'B'], lows: [null, 2], middles: [5, 4], highs: [null, 8] },
    }, {
      rows: [['A', null, 5, null], ['B', 2, 4, 8]], points: [], drawn: [[1, 0, 1]], middles: [[1, 1 / 3]], markPlaces: [1],
      whyNot: ['none', 'none'], endsSaid: [2, 8],
    }),
    range('missing/no-middle', {
      properties: { labels: ['A'], lows: [2], middles: [null], highs: [8], absences: [[null, unknown, null]] },
    }, { rows: [['A', 2, null, 8]], middles: [], whyNot: ['unknown'], drawn: [[0, 0, 1]] }),
    range('missing/an-open-end-says-why-in-the-words-of-the-page', {
      properties: {
        labels: ['A', 'B'], lows: [60, 30], highs: [null, 300],
        absences: [[null, null, { reason: 'unknown', text: 'later than 12 months' }], null],
      },
    }, {
      rows: [['A', 60, null], ['B', 30, 300]], absenceTexts: [['later than 12 months'], []], openEnds: [[0, 'high']],
      points: [[0, 1 / 9]], whyNot: ['unknown'],
    }),
    range('missing/three-entries-for-one-row', {
      properties: {
        labels: ['A', 'B'], lows: [null, 1], middles: [5, 5], highs: [null, 9],
        absences: [[{ text: 'not before May' }, null, { reason: 'hidden', text: 'bought by Zed' }], null],
      },
    }, {
      rows: [['A', null, 5, null], ['B', 1, 5, 9]], whyNot: ['none', 'hidden'], absenceTexts: [['not before May'], []],
      nowhere: ['bought by Zed'], drawn: [[1, 0, 1]],
    }),
    range('missing/one-hidden-entry-hides-the-row', {
      properties: {
        labels: ['A', 'B'], lows: [1, 500], highs: [9, 900], absences: [null, hidden],
        coverage: [null, { used: 95, of: 154, missing: 59 }],
      },
    }, {
      rows: [['A', 1, 9], ['B', null]], whyNot: ['hidden'], covered: [null, null], nowhere: ['500', '900', '95', '154', '59'],
      scaleKept: true, drawn: [[0, 0, 1]], endsSaid: [1, 9],
    }),
    range('missing/a-hidden-entry-says-no-words-of-the-page', {
      properties: {
        labels: ['A', 'B'], lows: [500, 1], highs: [900, 9],
        absences: [{ reason: 'hidden', text: 'called off by Zed' }, null],
      },
    }, {
      absenceTexts: [[], []], nowhere: ['called off by Zed', '500', '900'], whyNot: ['hidden'],
      rows: [['A', null], ['B', 1, 9]],
    }),
    range('missing/a-row-with-no-range-on-purpose', {
      properties: { labels: ['A', 'B'], lows: [null, 2], highs: [null, 8], absences: [{ text: 'Finished' }, null] },
    }, {
      rows: [['A', null], ['B', 2, 8]], absenceTexts: [['Finished'], []], whyNot: ['none'], drawn: [[1, 0, 1]], points: [],
      markPlaces: [1],
    }),

    // A mark for all.
    range('mark/a-number', {
      attributes: { mark: '20', 'mark-label': 'Limit' },
      properties: { labels: ['A', 'B', 'C'], lows: [10, 30, null], highs: [25, 40, null] },
    }, {
      markSaid: ['Limit', 20], markAt: 1 / 3, markRows: [0, 1, 2], saysMarkOutside: false, saysMarkNotDrawn: false,
      toneSaid: [null, null, null],
      tonesMarked: [[null, null], [null, null], [null, null]],
    }),
    range('mark/a-date', {
      attributes: { kind: 'date', mark: day(6), 'mark-label': 'Due' }, properties: dates,
    }, { markSaid: ['Due', day(6)], markAt: 0.5, markRows: [0] }),
    range('mark/today-is-the-day-of-the-zone', {
      attributes: { kind: 'date', zone: 'America/New_York', mark: 'now', 'mark-label': 'Today' },
      now: '2026-03-05T02:00:00Z', readerZone: 'Asia/Tokyo', properties: dates,
    }, { markSaid: ['Today', day(4)], markAt: 0.3 }),
    range('mark/now-in-times', {
      attributes: { kind: 'time', zone: 'UTC', mark: 'now', 'mark-label': 'Now' },
      properties: { labels: ['A'], lows: [at(1)], highs: [at(11)] },
    }, { markSaid: ['Now', '2026-03-06 00:00'], markAt: 0.5 }),
    range('mark/at-the-end-of-the-scale', { attributes: { mark: '20' }, properties: one }, {
      markAt: 1, saysMarkOutside: false,
    }),
    range('mark/outside-is-said-and-not-drawn', { attributes: { mark: '90', 'mark-label': 'Limit' }, properties: one }, {
      markSaid: ['Limit', 90], saysMarkOutside: true, markAt: null, endsSaid: [2, 20], drawn: [[0, 0, 1]],
    }),
    range('mark/without-a-name', { attributes: { mark: '11' }, properties: one }, {
      markSaid: [null, 11], markAt: 0.5,
    }),
    range('mark/a-mark-it-cannot-read', { attributes: { mark: 'soon' }, properties: one }, {
      saysMarkFault: true, markAt: null, markSaid: null, drawing: true,
    }),
    range('mark/now-is-no-number', { attributes: { mark: 'now', min: 'now' }, properties: one }, {
      saysMarkFault: true, markAt: null, saysScaleFault: true, endsSaid: [2, 20],
    }),
    range('mark/today-does-not-move-by-itself', {
      attributes: { kind: 'date', zone: 'UTC', mark: 'now', 'mark-label': 'Today' }, properties: dates, now: at(6),
      then: [{ do: 'read', of: ['markSaid', 'markAt'] }, { do: 'clock', now: at(8) }],
    }, {
      before: { markSaid: ['Today', day(6)], markAt: 0.5 }, clock: at(8), markSaid: ['Today', day(6)], markAt: 0.5,
    }),
    range('mark/no-row-to-draw-between-given-ends', {
      attributes: { min: '0', max: '50', mark: '20', 'mark-label': 'Limit' },
      properties: { labels: ['A'], lows: [null], highs: [null] },
    }, {
      markSaid: ['Limit', 20], saysMarkNotDrawn: true, markAt: null, markRows: [], drawing: false, saysMarkOutside: false,
    }),
    range('mark/no-row-to-draw-and-no-end-given', {
      attributes: { mark: '20' }, properties: { labels: ['A', 'B'], lows: [null, null], highs: [null, null] },
    }, { markSaid: [null, 20], saysMarkNotDrawn: true, markAt: null, drawing: false }),

    // Tone.
    range('tones/a-tone-is-said-and-seen', {
      properties: { labels: ['A', 'B'], lows: [1, 2], highs: [5, 9], tones: ['error', 'success'] },
    }, {
      toneSaid: ['error', 'success'], toneSeen: true, tonesMarked: [['error', 'error'], ['success', 'success']],
    }),
    range('tones/an-unknown-tone-word-adds-nothing', { properties: { ...one, tones: ['urgent'] } }, {
      toneSaid: [null], tonesMarked: [[null, null]], noText: ['urgent'],
    }),
    range('tones/a-hidden-row-has-no-tone', {
      properties: {
        labels: ['A', 'B', 'C'], lows: [500, 2, 4], highs: [900, 9, 8], tones: ['error', 'success', 'warning'],
        absences: [hidden, null, hiddenHigh],
      },
    }, {
      toneSaid: [null, 'success', null], tonesMarked: [[null, null], ['success', 'success'], [null, null]],
      noText: ['error', 'warning'],
    }),
    range('tones/a-row-with-a-hidden-value-has-no-tone', {
      properties: {
        labels: ['A', 'B', 'C'], lows: [1, 4, 2], middles: [3, 6, 5], highs: [9, 8, 7], tones: ['success', 'warning', 'error'],
        absences: [null, hiddenHigh, [null, hidden, null]],
      },
    }, {
      toneSaid: ['success', null, null], tonesMarked: [['success', 'success'], [null, null], [null, null]],
      noText: ['warning', 'error'],
    }),
    range('tones/a-row-with-a-missing-or-unreadable-value-keeps-its-tone', {
      properties: { labels: ['A', 'B'], lows: [4, 'many'], highs: [null, 7], tones: ['warning', 'error'] },
    }, { toneSaid: ['warning', 'error'], tonesMarked: [['warning', 'warning'], ['error', 'error']] }),
    range('tones/a-row-hidden-value-by-value-has-no-tone-and-no-link', {
      properties: {
        labels: ['A', 'B'], lows: [500, 2], highs: [900, 9], tones: ['error', 'success'],
        absences: [[hidden, null, hidden], null], links: ['/visits/zed-5521', '/steps/2'],
      },
    }, {
      toneSaid: [null, 'success'], tonesMarked: [[null, null], ['success', 'success']],
      linkTargets: ['https://app.example/steps/2'], nowhere: ['zed-5521'],
    }),

    // Narrow.
    range('narrow/whole-words-over-the-band', {
      width: 320, attributes: { duration: 'two', 'low-label': 'typical', 'high-label': 'slow' },
      properties: { labels: ['Waiting for the second reader to answer', 'Build'], lows: [5400, 60], highs: [180000, 300] },
    }, {
      sideways: false, wordsWhole: true, wordsOver: true, drawing: true,
      text: ['Waiting for the second reader to answer', 'typical', 'slow'],
    }),

    // A row that opens.
    range('links/the-name-carries-the-link', {
      properties: { labels: ['Build', 'Test'], lows: [1, 2], highs: [5, 9], links: ['//other.example/steps/7', '/steps/2'] },
    }, {
      linkTargets: ['https://other.example/steps/7', 'https://app.example/steps/2'], linkNames: ['Build', 'Test'],
      originsShown: ['https://other.example', null], refusedSaid: [false, false],
    }),
    range('links/a-refused-link-keeps-its-name-and-says-so', {
      properties: {
        labels: ['A', 'B', 'C'], lows: [1, 2, 3], highs: [5, 9, 7],
        links: [false, 'javascript:void(0)', 'https://someone@other.example/steps/7'],
      },
    }, {
      linkTargets: [], refusedSaid: [true, true, true], rows: [['A', 1, 5], ['B', 2, 9], ['C', 3, 7]], linkNames: [],
    }),
    range('links/a-hidden-name-has-no-link', {
      properties: {
        labels: ['Zed clinic', 'Build'], labelAbsences: [hidden, null], lows: [1, 2], highs: [5, 9],
        links: ['/visits/zed-5521', '/steps/2'],
      },
    }, {
      rows: [[null, 1, 5], ['Build', 2, 9]], linkTargets: ['https://app.example/steps/2'],
      nowhere: ['Zed clinic', 'zed-5521'], nameReasons: ['hidden'],
    }),
    range('links/a-row-without-a-name-has-no-link', {
      properties: { labels: [null, 'Build'], lows: [1, 2], highs: [5, 9], links: ['/visits/zed-5521', '/steps/2'] },
    }, {
      rows: [[null, 1, 5], ['Build', 2, 9]], linkTargets: ['https://app.example/steps/2'], nameReasons: ['none'],
    }),
    range('links/a-hidden-row-has-no-link', {
      properties: {
        labels: ['A', 'B'], lows: [500, 2], highs: [900, 9], absences: [hidden, null],
        links: ['/visits/zed-5521', '/steps/2'],
      },
    }, {
      rows: [['A', null], ['B', 2, 9]], linkTargets: ['https://app.example/steps/2'], nowhere: ['zed-5521'],
    }),

    // Names for styling and places.
    range('names/what-is-drawn-carries-its-name', {
      properties: { labels: ['A', 'B'], lows: [1, 500], highs: [9, 900], absences: [null, hidden] },
    }, {
      piecesHeld: ['caption', 'axis', 'track', 'row', 'name', 'value', 'mark', 'absence'], foreignPieces: [],
      missingOn: [['hidden', 'hidden']], rowPlaces: [0, 1], markPlaces: [0],
    }),

    // Redraw.
    range('redraw/keys-keep-the-focus-on-the-record', {
      properties: pair,
      then: [{ do: 'read', of: ['rows', 'drawn'] }, focusSecond, {
        do: 'set',
        properties: { labels: ['Deploy', 'Build'], lows: [3, 1], highs: [9, 5], keys: ['b', 'a'], links: ['/steps/2', '/steps/1'] },
      }],
    }, {
      before: { rows: [['Build', 1, 5], ['Deploy', 2, 9]], drawn: [[0, 0, 0.5], [1, 1 / 8, 1]] },
      rows: [['Deploy', 3, 9], ['Build', 1, 5]], drawn: [[0, 0.25, 1], [1, 0, 0.5]], focusOn: 0, redraws: 1,
    }),
    range('redraw/a-record-that-is-gone-leaves-the-focus-on-the-part', {
      properties: pair,
      then: [{ do: 'read', of: ['rows'] }, focusSecond, {
        do: 'set', properties: { labels: ['Build', 'Release'], keys: ['a', 'c'], links: ['/steps/1', '/steps/3'] },
      }],
    }, {
      before: { rows: [['Build', 1, 5], ['Deploy', 2, 9]] }, rows: [['Build', 1, 5], ['Release', 2, 9]],
      focusOn: 'part', focusName: 'Steps',
    }),
    range('redraw/changes-in-one-turn-are-one-redraw', {
      properties: one,
      then: [{ do: 'read', of: ['rows'] }, { do: 'set', properties: { labels: ['Test'], lows: [4], highs: [8] } }],
    }, { before: { rows: [['Build', 2, 20]] }, rows: [['Test', 4, 8]], redraws: 1 }),
    range('redraw/a-value-that-becomes-hidden-leaves', {
      properties: { labels: ['A', 'B'], lows: [1, 500], highs: [9, 900] },
      then: [{ do: 'read', of: ['rows', 'drawn', 'endsSaid'] }, { do: 'set', properties: { absences: [null, hidden] } }],
    }, {
      before: { rows: [['A', 1, 9], ['B', 500, 900]], drawn: [[0, 0, 8 / 899], [1, 499 / 899, 1]], endsSaid: [1, 900] },
      rows: [['A', 1, 9], ['B', null]], drawn: [[0, 0, 1]], endsSaid: [1, 9], nowhere: ['500', '900'],
    }),
    range('redraw/a-key-is-never-shown', { properties: { ...one, keys: ['key-zq91'] } }, {
      nowhere: ['key-zq91'],
    }),

    range('tones/only-a-hidden-name-takes-the-tone', {
      properties: {
        labels: ['Zed clinic', null, 'C'], labelAbsences: [hidden, { reason: 'unknown' }, null],
        lows: [1, 4, 2], highs: [9, 8, 7], tones: ['error', 'warning', 'success'],
      },
    }, {
      toneSaid: [null, 'warning', 'success'],
      tonesMarked: [[null, null], ['warning', 'warning'], ['success', 'success']],
      looksToned: [false, true, true], nowhere: ['error', 'Zed clinic'],
    }),
  ],
};
