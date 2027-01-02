/**
 * Behavioral conformance vectors for the small form of Record Series. Steps and keys:
 * `record-series-harness-contract.md`.
 */
import type { ConformanceVector, ConformanceVectorSuite } from './schema.js';

const contract = '@webeverything/record-series';

/** A time on the day of every case. */
const at = (time: string) => `2026-03-02T${time}:00Z`;
const hours = (...times: string[]) => times.map(at);

interface Readings {
  readonly times: readonly string[];
  readonly values: readonly unknown[];
  readonly texts?: readonly string[];
  readonly absences?: readonly unknown[];
  readonly series?: readonly string[];
}

const small = (
  id: string,
  attributes: Record<string, string | undefined>,
  properties: Readings,
  expect: Record<string, unknown>,
  /** The reader's time zone, where the case turns on it. */
  readerZone?: string,
) => {
  const lists = Object.keys(expect).filter((key) => Array.isArray(expect[key]));
  return {
    id: `record-series/small/${id}`,
    contract,
    steps: [{
      do: 'render',
      ...(readerZone ? { readerZone } : {}),
      // An attribute given as `undefined` is not set at all.
      attributes: Object.fromEntries(Object.entries({
        label: 'Disk', form: 'small', zone: 'UTC', from: at('08:00'), to: at('12:00'), ...attributes,
      }).filter(([, value]) => value !== undefined)),
      properties,
    }],
    expect: { ...expect, matchers: Object.fromEntries(lists.map((key) => [key, 'deep-equal' as const])) },
    observeVia: Object.keys(expect),
  };
};

const two: Readings = { times: hours('09:00', '10:00'), values: [40, 60] };
const low: Readings = { times: hours('09:00', '10:00'), values: [4, 10] };
const high: Readings = { times: hours('09:00', '10:00'), values: [50, 100] };
const three: Readings = { times: hours('08:00', '09:00', '10:00'), values: [2, 4, 3] };
const apart: Readings = { times: hours('08:00', '09:00', '11:00'), values: [40, 50, 60] };

/** A copy of its own: a part that changes a list it is given changes no other case and no expected value. */
const ownLists = (v: ConformanceVector): ConformanceVector => ({
  ...v,
  steps: structuredClone(v.steps),
  expect: Object.fromEntries(Object.entries(v.expect).map(([key, due]) => [key, structuredClone(due)])),
});

export const recordSeriesSuite: ConformanceVectorSuite = {
  standard: 'record-series',
  contract,
  vectors: [
    small('look/nothing-but-the-line', {}, { times: hours('08:00', '09:00', '10:00'), values: [40, 60, 55] }, {
      images: 1, noRole: 'table', otherMarks: 0, visibleWords: false, focusable: false, height: 56,
      strokes: [[0, 1, 2]], between: 'straight', places: [0, 1, 2], across: [0, 0.25, 0.5],
    }),
    {
      id: 'record-series/small/redraw/a-new-list-draws-again',
      contract,
      steps: [
        { do: 'render', attributes: { label: 'Disk', form: 'small', zone: 'UTC', from: at('08:00'), to: at('12:00') }, properties: two },
        { do: 'set', properties: { times: hours('09:00', '10:00', '11:00'), values: [40, 60, 55] } },
      ],
      expect: {
        strokes: [[0, 1, 2]], nameHas: ['55'],
        matchers: { strokes: 'deep-equal' as const, nameHas: 'deep-equal' as const },
      },
      observeVia: ['strokes', 'nameHas'],
    },
    small('name/latest-value-and-time', { unit: '%' }, { times: hours('08:00', '09:00', '10:00'), values: [40, 41, 82] }, {
      nameHas: ['Disk', '82', '%'], nameTimes: hours('10:00'), nameLacks: ['41'],
    }),
    small('name/latest-by-time-not-by-place', {}, { times: hours('11:00', '09:00', '10:00'), values: [82, 41, 60] }, {
      nameHas: ['82'], nameTimes: hours('11:00'), nameLacks: ['60'], strokes: [[1, 2, 0]],
    }),
    small('name/newest-missing-is-said', {}, { times: hours('09:00', '10:00'), values: [82, null] }, {
      nameHas: ['82'], nameTimes: hours('10:00', '09:00'), newestSaid: true,
    }),
    small('name/newest-unreadable-is-said', {}, { times: hours('09:00', '10:00'), values: [82, 'full'] }, {
      nameHas: ['82'], nameTimes: hours('10:00', '09:00'), newestSaid: true, newestSaidUnreadable: true,
    }),
    small('name/newest-hidden-is-said', {}, {
      times: hours('09:00', '10:00'), values: [82, 777], texts: ['82', '777'], absences: [null, { reason: 'hidden' }],
    }, {
      nameHas: ['82'], nameTimes: hours('10:00', '09:00'), newestSaid: true, nowhere: ['777'],
    }),
    small('name/host-wording', {}, { times: hours('10:00'), values: [82000], texts: ['82k'] }, {
      nameHas: ['82k'], nameLacks: ['82000', '82,000'],
    }),
    // In New York the clock goes from 2:00 to 3:00 on 8 March 2026: the two readings are one hour apart, not two.
    small('name/in-the-readers-zone', {
      zone: undefined, from: '2026-03-08T05:00:00Z', to: '2026-03-08T09:00:00Z', silence: '3600',
    }, { times: ['2026-03-08T01:30:00-05:00', '2026-03-08T03:30:00-04:00'], values: [40, 60] }, {
      nameHas: ['60'], nameTimes: ['2026-03-08T07:30:00Z'], strokes: [[0, 1]], across: [0.375, 0.625],
    }, 'America/New_York'),
    // The times are written in UTC and the reader is in Auckland, so that 11:00 reads as midnight on 3 March.
    small('name/in-the-readers-zone-from-another-offset', { zone: undefined }, { times: hours('10:00', '11:00'), values: [40, 60] }, {
      nameHas: ['60'], nameTimes: hours('11:00'),
    }, 'Pacific/Auckland'),
    // 11:00 UTC is midnight at the start of 3 March in Auckland.
    small('name/in-the-zone-of-the-part', { zone: 'Pacific/Auckland' }, { times: hours('10:00', '11:00'), values: [40, 60] }, {
      nameHas: ['60'], nameTimes: hours('11:00'),
    }, 'America/New_York'),
    small('limit/drawn-and-named', { limit: '90' }, two, {
      nameHas: ['90'], limitDrawn: true, limitDiffers: true, limitOverHigh: 1.5, otherMarks: 0,
    }),
    small('limit/three-times-is-drawn', { limit: '30' }, low, {
      limitDrawn: true, limitDiffers: true,
    }),
    small('limit/negative-values-three-times-from-zero', { limit: '-30' }, { times: hours('09:00', '10:00'), values: [-4, -10] }, {
      limitDrawn: true,
    }),
    small('limit/above-three-times-is-said', { limit: '31' }, low, {
      limitDrawn: false, text: ['31'], wordsRead: true, nameLacks: ['31'],
    }),
    small('limit/unreadable-is-said', { limit: 'full' }, two, {
      limitDrawn: false, visibleWords: true, strokes: [[0, 1]],
    }),
    small('limit/empty-is-no-limit', { limit: '' }, two, {
      limitDrawn: false, visibleWords: false,
    }),
    small('limit/blanks-only-is-no-limit', { limit: '   ' }, two, {
      limitDrawn: false, visibleWords: false,
    }),
    small('limit/below-a-raised-start-is-said',{ limit: '20', 'from-lowest': '' }, { times: hours('09:00', '10:00'), values: [50, 60] }, {
      limitDrawn: false, text: ['20'],
    }),
    small('scale/from-zero', {}, high, { lowOverHigh: 0.5 }),
    small('scale/a-domain-max-fixes-the-top', { 'domain-max': '200' }, { times: hours('09:00', '10:00'), values: [50, 100] }, {
      highUnderLow: 0.67,
    }),
    small('scale/above-a-domain-max-is-drawn-at-the-edge-and-said', { 'domain-max': '40' },
      { times: hours('08:00', '09:00', '10:00'), values: [20, 200, 100] }, {
        lowOverHigh: 0.5, highUnderLow: 0, aboveCount: 2, visibleWords: true, wordsRead: true,
      }),
    small('limit/above-a-domain-max-is-said', { limit: '90', 'domain-max': '80' }, two, {
      limitDrawn: false, text: ['90'], nameLacks: ['90'], visibleWords: true,
    }),
    small('limit/far-from-the-readings-under-a-domain-max', { limit: '90', 'domain-max': '100' }, low, { limitDrawn: true }),
    small('limit/below-the-start-under-a-domain-max-is-said', { limit: '-10', 'domain-max': '100' },
      { times: hours('09:00', '10:00'), values: [10, 20] }, {
        limitDrawn: false, text: ['-10'], nameLacks: ['-10'], visibleWords: true,
      }),
    small('scale/a-domain-max-below-zero-leaves-zero-out', { 'domain-max': '-50' }, { times: hours('09:00', '10:00'), values: [-60, -100] }, {
      highUnderLow: 0.2,
      text: ['-50'], visibleWords: true, wordsRead: true,
    }),
    small('scale/a-domain-max-that-cannot-be-read-is-not-used', { 'domain-max': 'full' }, { times: hours('09:00', '10:00'), values: [50, 100] }, {
      strokes: [[0, 1]], lowOverHigh: 0.5, aboveCount: 0, warned: true,
    }),
    small('scale/a-domain-max-not-above-the-start-is-not-used', { 'domain-max': '50', 'from-lowest': '' }, { times: hours('09:00', '10:00'), values: [50, 100] }, {
      aboveCount: 0, warned: true,
    }),
    small('scale/all-below-zero-takes-in-zero', {}, { times: hours('09:00', '10:00'), values: [-50, -100] }, {
      highUnderLow: 0.5,
    }),
    small('scale/from-lowest-and-said', { 'from-lowest': '' }, high, {
      lowOverHigh: 0, text: ['50'], visibleWords: true, wordsRead: true,
    }),
    small('scale/from-lowest-all-equal', { 'from-lowest': '' }, { times: hours('09:00', '10:00'), values: [50, 50] }, {
      strokes: [[0, 1]], text: ['50'],
    }),
    small('gap/missing-value-breaks', {}, {
      times: hours('08:00', '08:30', '09:00', '09:30', '10:00'),
      values: [40, 50, 777, 60, 70],
      absences: [null, null, { hidden: true }, null, null],
    }, {
      strokes: [[0, 1], [3, 4]], places: [0, 1, 3, 4], missingCount: 1, reasonsSaid: ['hidden'], nowhere: ['777'],
      highInUpperHalf: true,
    }),
    small('gap/one-of-several-entries-says-hidden', {}, {
      times: hours('08:00', '09:00', '10:00'), values: [40, 777, 60],
      absences: [null, [{ reason: 'unknown' }, { reason: 'hidden' }], null],
    }, { strokes: [[0], [2]], missingCount: 1, reasonsSaid: ['hidden'], nowhere: ['777'] }),
    // Hidden wins wherever it stands among the entries (RV-1).
    small('gap/hidden-before-another-entry', {}, {
      times: hours('08:00', '09:00', '10:00'), values: [40, 777, 60],
      absences: [null, [{ reason: 'hidden' }, { reason: 'unknown' }], null],
    }, { strokes: [[0], [2]], missingCount: 1, reasonsSaid: ['hidden'], nowhere: ['777'] }),
    // Hidden wins over a value that could not be read: it is missing for that reason, not left out.
    small('gap/hidden-over-an-unreadable-value', {}, {
      times: hours('08:00', '09:00', '10:00'), values: [40, 'full 777', 60],
      absences: [null, { reason: 'hidden' }, null],
    }, { strokes: [[0], [2]], missingCount: 1, reasonsSaid: ['hidden'], leftOutCount: 0, nowhere: ['full 777'] }),
    small('gap/unknown-value-says-why', {}, {
      times: hours('08:00', '09:00', '10:00'), values: [40, '', 60], absences: [null, { reason: 'unknown' }, null],
    }, {
      strokes: [[0], [2]], missingCount: 1, reasonsSaid: ['unknown'],
    }),
    // An entry that says neither hidden nor unknown is no value (RV-1).
    small('gap/a-reason-that-is-neither-hidden-nor-unknown', {}, {
      times: hours('08:00', '09:00', '10:00'), values: [40, null, 60], absences: [null, { reason: 'not taken' }, null],
    }, {
      missingCount: 1, reasonsSaid: ['none'],
    }),
    // NaN and Infinity are given as those numbers.
    small('gap/a-number-that-is-not-finite-breaks', {}, {
      times: hours('08:00', '08:30', '09:00', '09:30', '10:00'), values: [40, NaN, 60, Infinity, 70],
    }, {
      strokes: [[0], [2], [4]], leftOutCount: 2,
    }),
    small('gap/unreadable-value-breaks', {}, { times: hours('08:00', '09:00', '10:00'), values: [40, 'full', 60] }, {
      strokes: [[0], [2]], leftOutCount: 1,
    }),
    small('gap/long-silence-breaks', { silence: '3600' }, apart, {
      strokes: [[0, 1], [2]], visibleWords: true, wordsRead: true, wordsBelow: true,
    }),
    small('gap/no-silence-given-joins', {}, apart, { strokes: [[0, 1, 2]] }),
    small('steps/level-then-jump', { stepped: '' }, three, {
      between: 'level', strokes: [[0, 1, 2]], strokeEnds: hours('10:00'),
    }),
    small('steps/held-until', { stepped: '', until: at('11:30') }, three, { strokeEnds: hours('11:30') }),
    small('steps/until-past-the-end-is-cut', { stepped: '', until: at('13:00') }, three, { strokeEnds: hours('12:00') }),
    small('steps/early-until-adds-nothing', { stepped: '', until: at('08:30') }, three, { strokeEnds: hours('10:00') }),
    small('steps/held-up-to-a-missing-reading', { stepped: '' }, { times: hours('08:00', '09:00', '10:00', '11:00'), values: [2, 4, null, 3] }, {
      strokes: [[0, 1], [3]], strokeEnds: hours('10:00', '11:00'),
    }),
    small('steps/held-no-longer-than-the-silence', { stepped: '', silence: '3600' }, apart, {
      strokes: [[0, 1], [2]], strokeEnds: hours('10:00', '11:00'), visibleWords: true,
    }),
    small('steps/silence-ends-the-line-before-until', { stepped: '', silence: '3600', until: at('11:30') }, three, {
      strokeEnds: hours('11:00'), visibleWords: true,
    }),
    small('steps/without-silence-held-to-the-next-reading', { stepped: '' }, apart, {
      strokes: [[0, 1, 2]], strokeEnds: hours('11:00'),
    }),
    small('left-out/outside-the-period', {}, { times: hours('07:00', '09:00', '10:00'), values: [30, 40, 60] }, {
      strokes: [[1, 2]], leftOutCount: 1,
    }),
    small('left-out/unreadable-time', {}, { times: [...hours('09:00', '10:00'), 'soon'], values: [40, 60, 50] }, {
      strokes: [[0, 1]], leftOutCount: 1,
    }),
    // After `to`: not drawn, counted, and not the latest, though its time is the latest of all.
    small('left-out/after-the-period', {}, { times: hours('09:00', '10:00', '13:00'), values: [40, 60, 82] }, {
      strokes: [[0, 1]], leftOutCount: 1, nameHas: ['60'], nameTimes: hours('10:00'), nameLacks: ['82'],
    }),
    // A reading at `to` is inside the period: drawn, not counted, and the latest.
    small('left-out/a-reading-at-the-end', {}, { times: hours('09:00', '10:00', '12:00'), values: [40, 60, 82] }, {
      strokes: [[0, 1, 2]], leftOutCount: 0, nameHas: ['82'], nameTimes: hours('12:00'),
    }),
    // Times are compared as instants, whatever their offset (SS-1, SS-3, SS-9): 09:00, 10:00, 11:00 and 16:30 UTC.
    small('left-out/times-with-other-offsets', {}, {
      times: ['2026-03-02T10:00:00+01:00', '2026-03-02T05:00:00-05:00', '2026-03-02T16:30:00+05:30', '2026-03-02T11:30:00-05:00'],
      values: [40, 60, 50, 82],
    }, {
      strokes: [[0, 1, 2]], across: [0.25, 0.5, 0.75], leftOutCount: 1, nameHas: ['50'], nameTimes: hours('11:00'),
      nameLacks: ['82'],
    }),
    // A time is a date and time with an offset (SS-1).
    small('left-out/time-without-an-offset', {}, { times: [...hours('09:00', '10:00'), '2026-03-02T11:00'], values: [40, 60, 82] }, {
      strokes: [[0, 1]], leftOutCount: 1, nameHas: ['60'], nameTimes: hours('10:00'), nameLacks: ['82'],
    }),
    small('steps/a-reading-before-the-start-is-not-carried-in', { stepped: '' },
      { times: hours('07:00', '09:00', '10:00'), values: [30, 40, 60] }, {
        strokes: [[1, 2]], strokeStarts: hours('09:00'), leftOutCount: 1,
      }),
    small('input/no-start', { from: undefined }, two, { noRole: 'img', strokes: [], visibleWords: true }),
    small('input/no-end', { to: undefined }, two, { noRole: 'img', strokes: [], visibleWords: true }),
    small('input/unreadable-end', { to: 'soon' }, two, { noRole: 'img', strokes: [], visibleWords: true }),
    small('input/start-after-end', { from: at('12:00'), to: at('08:00') }, two, { noRole: 'img', strokes: [], visibleWords: true }),
    small('input/unreadable-silence', { silence: 'an hour' }, two, { noRole: 'img', strokes: [], visibleWords: true }),
    small('input/silence-of-zero', { silence: '0' }, two, { noRole: 'img', strokes: [], visibleWords: true }),
    small('input/endless-silence', { silence: 'Infinity' }, two, { noRole: 'img', strokes: [], visibleWords: true }),
    small('input/unreadable-until', { stepped: '', until: 'soon' }, two, { noRole: 'img', strokes: [], visibleWords: true }),
    small('input/unreadable-start', { from: 'soon' }, two, { noRole: 'img', strokes: [], visibleWords: true }),
    small('input/unreadable-until-without-steps', { until: 'soon' }, two, { noRole: 'img', strokes: [], visibleWords: true }),
    small('input/silence-below-zero', { silence: '-3600' }, two, { noRole: 'img', strokes: [], visibleWords: true }),
    // The reader's zone is UTC here, so that a part that reads such a time as the reader's clock draws a line.
    small('input/start-without-an-offset', { from: '2026-03-02T08:00' }, two,
      { noRole: 'img', strokes: [], visibleWords: true }, 'UTC'),
    small('input/end-without-an-offset', { to: '2026-03-02T12:00' }, two,
      { noRole: 'img', strokes: [], visibleWords: true }, 'UTC'),
    small('input/until-without-an-offset', { stepped: '', until: '2026-03-02T11:30' }, two,
      { noRole: 'img', strokes: [], visibleWords: true }, 'UTC'),
    small('empty/no-readings', { empty: 'No readings yet' }, { times: [], values: [] }, {
      noRole: 'img', text: ['No readings yet'],
    }),
    small('empty/every-value-missing', { empty: 'Nothing measured' }, { times: hours('09:00', '10:00'), values: [null, null] }, {
      noRole: 'img', text: ['Nothing measured'], missingCount: 2,
    }),
    small('empty/no-readings-and-no-words-from-the-page', {}, { times: [], values: [] }, {
      noRole: 'img', visibleWords: true,
    }),
    small('series/more-than-one-draws-no-line', {}, { ...two, series: ['a', 'b'] }, {
      noRole: 'img', strokes: [], visibleWords: true,
    }),
    small('series/one-name-draws-the-line', {}, { ...two, series: ['a', 'a'] }, { strokes: [[0, 1]] }),
  ].map(ownLists),
};
