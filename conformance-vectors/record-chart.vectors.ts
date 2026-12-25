/**
 * Behavioral conformance vectors for the split bars and columns of Record Chart (RC-12 to RC-19). Steps and keys:
 * `record-chart-harness-contract.md`.
 */
import type { ConformanceVectorSuite } from './schema.js';

const contract = '@webeverything/record-chart';

const names = ['Passed', 'Sent back'];
const days = ['Mon', 'Tue', 'Wed'];

const split = (
  id: string,
  form: 'bars' | 'columns' | 'line' | 'parts',
  properties: Record<string, unknown>,
  expect: Record<string, unknown>,
  resize?: number,
) => {
  const lists = Object.keys(expect).filter((key) => Array.isArray(expect[key]));
  return {
    id: `record-chart/split/${id}`,
    contract,
    steps: [
      {
        do: 'render',
        attributes: { label: 'Reviews', form },
        properties: { labels: days, partLabels: names, ...properties },
        ...(resize ? { width: 900 } : {}),
      },
      ...(resize ? [{ do: 'resize', width: resize }] : []),
    ],
    expect: { ...expect, matchers: Object.fromEntries(lists.map((key) => [key, 'deep-equal' as const])) },
    observeVia: Object.keys(expect),
  };
};

const whole = [[8, 3], [4, 1], [6, 0]];
const gap = [[8, 3], [4, null], [6, 0]];
const wholeRows = [['Mon', 8, 3], ['Tue', 4, 1], ['Wed', 6, 0]];
const gapRows = [['Mon', 8, 3], ['Tue', 4, null], ['Wed', 6, 0]];
const wholeMarks = [[0, 1], [0, 1], [0]];
const gapMarks = [[0, 1], [0], [0]];
const month = Array.from({ length: 30 }, (_, i) => String(i + 1));
const seven = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
const sevenOnes = days.map(() => seven.map(() => 1));
const sevenMarks = days.map(() => seven.map((_, part) => part));
// Each mark of `whole`, as a share of the longest stack.
const wholePartLengths = [[0.73, 0.27], [0.36, 0.09], [0.55]];
const plain = [8, 4, 6];
const plainRows = [['Mon', 8], ['Tue', 4], ['Wed', 6]];
// A host wording for the total that would give the hidden 777 away.
const hostTotal = [null, ['4', '777', '781'], null];

export const recordChartSuite: ConformanceVectorSuite = {
  standard: 'record-chart',
  contract,
  vectors: [
    split('columns-one-order-one-key', 'columns', { values: whole }, {
      keys: 1, key: names, partOrder: names, marks: wholeMarks, lengths: [1, 0.45, 0.55], signsMatch: true,
      coloursMatch: true, images: 0, rows: wholeRows, totals: [11, 5, 6], foldKeyboard: true,
      partLengths: wholePartLengths,
    }),
    split('bars-say-every-part-and-total', 'bars', { values: whole }, {
      keys: 1, key: names, partOrder: names, marks: wholeMarks, lengths: [1, 0.45, 0.55], signsMatch: true,
      rows: wholeRows, totals: [11, 5, 6], partLengths: wholePartLengths,
    }),
    split('order-kept-when-the-first-part-is-zero', 'columns', { values: [[0, 3], [8, 1], [0, 2]] }, {
      key: names, marks: [[1], [0, 1], [1]], signsMatch: true, coloursMatch: true,
      rows: [['Mon', 0, 3], ['Tue', 8, 1], ['Wed', 0, 2]],
    }),
    split('a-part-zero-everywhere-stays-in-the-key', 'columns', { values: [[8, 0], [4, 0], [6, 0]] }, {
      key: names, marks: [[0], [0], [0]], totals: [8, 4, 6],
    }),
    split('a-very-small-part-is-seen-and-signed-or-named', 'columns', {
      partLabels: [...names, 'Blocked', 'Waiting'],
      values: [[250, 0, 0, 0], [497, 1, 1, 1], [250, 0, 0, 0]],
    }, {
      marks: [[0], [0, 1, 2, 3], [0]], marksSeen: true, lengths: [0.5, 1, 0.5], signOrName: true,
    }),
    split('a-record-too-short-for-its-marks', 'columns', { values: [[500, 500], [1, 1], [400, 100]] }, {
      marks: [[0, 1], [0, 1], [0, 1]], marksSeen: true, longerSaid: true,
    }),
    split('a-part-small-in-three-records-is-signed-or-named', 'columns', { values: [[600, 1], [600, 1], [600, 1]] }, {
      signOrName: true,
    }),
    split('a-month-of-narrow-columns', 'columns', { labels: month, values: month.map(() => [8, 3]) }, {
      signsMatch: true, namedBeside: [], patternsClear: true,
    }),
    split('a-part-small-in-many-records-is-signed-or-named', 'columns', { labels: month, values: month.map(() => [600, 1]) }, {
      signsMatch: true, signOrName: true,
    }),
    split('the-key-follows-a-narrower-width', 'columns', { labels: month, values: month.map(() => [8, 3]) }, {
      signsMatch: true,
    }, 300),
    split('columns-missing-part-is-not-zero', 'columns', { values: gap }, {
      marks: gapMarks, rows: gapRows, totals: [11, 4, 6], partial: [null, [1, 2], null], namedBeside: [['Tue', 'Sent back']],
      summarySums: [18, 3], summaryPartial: [null, [2, 3]], whyNot: ['none'],
    }),
    split('bars-missing-part-is-not-zero', 'bars', { values: [[8, 3], [4, ''], [6, 0]] }, {
      marks: gapMarks, rows: gapRows, totals: [11, 4, 6], partial: [null, [1, 2], null], whyNot: ['none'],
    }),
    split('unknown-part-says-so', 'bars', { values: gap, absences: [null, [null, { reason: 'unknown' }], null] }, {
      rows: gapRows, whyNot: ['unknown'],
    }),
    split('whole-record-missing', 'columns', { values: [[8, 3], null, [6, 0]] }, {
      marks: [[0, 1], [], [0]], rows: [['Mon', 8, 3], ['Tue', null, null], ['Wed', 6, 0]], totals: [11, null, 6],
      namedBeside: [['Tue']], summaryPartial: [[2, 3], [2, 3]], whyNot: ['none', 'none'],
    }),
    split('a-shorter-list-is-missing', 'bars', { values: [[8, 3], [4], [6, 0]] }, {
      rows: gapRows, totals: [11, 4, 6], partial: [null, [1, 2], null], whyNot: ['none'],
    }),
    split('hidden-part-counts-nowhere', 'columns', { values: [[8, 3], [4, 777], [6, 0]], absences: [null, [null, { reason: 'hidden' }], null] }, {
      marks: gapMarks, rows: gapRows, totals: [11, 4, 6], partial: [null, [1, 2], null], summarySums: [18, 3], nowhere: ['777'],
      whyNot: ['hidden'], lengths: [1, 0.36, 0.55], namedBeside: [['Tue', 'Sent back']], drawnLonger: [],
    }),
    split('hidden-true-counts-nowhere', 'bars', {
      values: [[8, 3], [4, 777], [6, 0]], texts: [null, ['4', '777'], null], absences: [null, [null, { hidden: true }], null],
    }, {
      marks: gapMarks, rows: gapRows, totals: [11, 4, 6], nowhere: ['777'], whyNot: ['hidden'],
    }),
    // NaN and Infinity are given as those numbers.
    split('a-number-that-is-not-finite-counts-nowhere', 'bars', { values: [[8, 3], [4, NaN], [Infinity, 0]] }, {
      marks: [[0, 1], [0], []], rows: [['Mon', 8, 3], ['Tue', 4, null], ['Wed', null, 0]], totals: [11, 4, 0],
      whyNot: ['unreadable', 'unreadable'],
    }),
    split('unreadable-part-is-not-zero', 'bars', { values: [[8, 3], [4, 'many'], [6, 0]] }, {
      marks: gapMarks, rows: gapRows, totals: [11, 4, 6], partial: [null, [1, 2], null], whyNot: ['unreadable'],
    }),
    split('below-zero-part-keeps-its-number', 'columns', { values: [[8, 3], [4, -2], [6, 0]] }, {
      marks: gapMarks, rows: [['Mon', 8, 3], ['Tue', 4, -2], ['Wed', 6, 0]], totals: [11, 4, 6],
      partial: [null, [1, 2], null], namedBeside: [['Tue', 'Sent back']],
    }),
    split('columns-one-sentence', 'columns', { values: whole }, {
      summaryNames: names, summarySums: [18, 4], summaryPartial: [null, null],
    }),
    split('bars-one-sentence', 'bars', { values: whole }, {
      summaryNames: names, summarySums: [18, 4], summaryPartial: [null, null],
    }),
    split('host-wording', 'columns', { values: [[8200, 300], [4100, 100], [6000, 0]], texts: [['8k', '300', '8.5k'], null, null] }, {
      rows: [['Mon', '8k', 300], ['Tue', 4100, 100], ['Wed', 6000, 0]], totals: ['8.5k', 4200, 6000],
    }),
    split('toned-parts', 'columns', { values: whole, partTones: ['success', 'warning'], tones: ['error', 'error', 'error'] }, {
      markTones: ['success', 'warning'], signsMatch: true, coloursMatch: true,
    }),
    split('two-parts-of-one-tone', 'columns', { values: whole, partTones: ['neutral', 'neutral'] }, {
      markTones: ['neutral', 'neutral'], signsMatch: true,
    }),
    split('a-seventh-part-is-drawn', 'columns', { partLabels: seven, values: sevenOnes }, {
      key: seven, marks: sevenMarks, signsMatch: true, coloursMatch: true, firstColourAgain: true,
    }),
    split('two-parts-of-one-name', 'bars', { partLabels: ['Other', 'Other'], values: whole }, {
      key: ['Other', 'Other'], marks: wholeMarks,
    }),
    split('a-longer-list-is-counted', 'bars', { values: [[8, 3, 5], [4, 1], [6, 0]] }, {
      totals: [11, 5, 6], leftOutCount: 1,
    }),
    split('a-number-is-not-a-list', 'bars', { values: [[8, 3], 5, [6, 0]] }, {
      marks: [[0, 1], [], [0]], rows: [['Mon', 8, 3], ['Tue', null, null], ['Wed', 6, 0]], totals: [11, null, 6],
      whyNot: ['unreadable', 'unreadable'],
    }),
    split('a-part-with-nothing-to-add-has-no-sum', 'bars', { values: [[8, null], [4, null], [6, null]] }, {
      key: names, summarySums: [18, null],
    }),
    split('coverage-stands-with-the-total', 'bars', { values: whole, coverage: [{ used: 9, of: 12, missing: 3 }, null, null] }, {
      partial: [null, null, null], covered: [[9, 12], null, null],
    }),
    split('coverage-beside-a-missing-part', 'bars', {
      values: [[8, 3], [4, null], [null, null]],
      coverage: [{ used: 12, of: 12, missing: 0 }, { used: 9, of: 12, missing: 3 }, { used: 0, of: 5, missing: 5 }],
    }, {
      totals: [11, 4, null], partial: [null, [1, 2], null], covered: [null, [9, 12], [0, 5]], countsToldApart: true,
      summaryOwnPartial: [[1, 2]],
    }),
    split('sentence-says-a-record-is-partial', 'bars', { values: whole, coverage: [{ used: 9, of: 12, missing: 3 }, null, null] }, {
      summaryOwnPartial: [[1, 3]],
    }),
    split('sentence-says-nothing-when-no-record-is-partial', 'bars', {
      values: whole, coverage: [{ used: 12, of: 12, missing: 0 }, null, null],
    }, {
      summaryOwnPartial: [],
    }),
    split('a-part-tone-is-said-in-words', 'bars', {
      partLabels: ['Team A', 'Team B'], values: whole, partTones: ['error', 'urgent'],
    }, {
      toneSaid: ['error', null], markTones: ['error', null], nowhere: ['urgent'],
    }),
    split('coverage-on-columns-names-the-record', 'columns', {
      values: [[8, 3], [4, 3], [6, 0]],
      coverage: [{ used: 9, of: 12, missing: 3 }, { used: 12, of: 12, missing: 0 }, null],
    }, {
      covered: [[9, 12], null, null], namedBeside: [['Mon']], summaryOwnPartial: [[1, 3]],
    }),
    split('an-unknown-entry-for-the-record-is-unknown-for-every-part', 'bars', {
      values: [[8, 3], null, [6, 0]], absences: [null, { reason: 'unknown' }, null],
    }, {
      whyNot: ['unknown', 'unknown'],
    }),
    split('an-entry-for-the-record-hides-every-part', 'columns', {
      values: [[8, 3], [4, 777], [6, 0]], absences: [null, { hidden: true }, null],
    }, {
      marks: [[0, 1], [], [0]], rows: [['Mon', 8, 3], ['Tue', null, null], ['Wed', 6, 0]], totals: [11, null, 6],
      nowhere: ['777'], whyNot: ['hidden', 'hidden'], lengths: [1, 0, 0.55], summarySums: [14, 3],
      summaryPartial: [[2, 3], [2, 3]],
    }),
    split('a-hidden-part-drops-the-host-total', 'bars', {
      values: [[8, 3], [4, 777], [6, 0]], texts: hostTotal, absences: [null, [null, { hidden: true }], null],
    }, {
      rows: gapRows, totals: [11, 4, 6], partial: [null, [1, 2], null], nowhere: ['777', '781'], lengths: [1, 0.36, 0.55],
      summarySums: [18, 3],
    }),
    split('a-hidden-record-drops-the-host-total', 'bars', {
      values: [[8, 3], [4, 777], [6, 0]], texts: hostTotal, absences: [null, { hidden: true }, null],
    }, {
      rows: [['Mon', 8, 3], ['Tue', null, null], ['Wed', 6, 0]], totals: [11, null, 6], nowhere: ['777', '781'],
      lengths: [1, 0, 0.55], summarySums: [14, 3],
    }),
    split('a-record-with-no-total-drops-the-host-total', 'bars', {
      values: [[8, 3], null, [6, 0]], texts: [null, ['', '', '9.9k'], null],
    }, {
      totals: [11, null, 6], nowhere: ['9.9k'],
    }),
    split('an-empty-list-of-part-names-is-none', 'columns', { partLabels: [], values: plain }, {
      keys: 0, rows: plainRows,
    }),
    split('a-line-ignores-part-names', 'line', { values: plain }, {
      rows: plainRows, nowhere: names,
    }),
    split('parts-ignore-part-names', 'parts', { values: plain }, {
      rows: plainRows, nowhere: names,
    }),
    split('record-tones-give-parts-no-tone', 'bars', { values: whole, tones: ['error', 'success', 'warning'] }, {
      markTones: [null, null], toneSaid: [null, null],
    }),
    split('markup-in-host-text-is-text', 'bars', {
      partLabels: ['<b>Passed</b>', '<img src=x>'], values: whole, texts: [['<i>8</i>', '3'], null, null],
    }, {
      key: ['<b>Passed</b>', '<img src=x>'], partOrder: ['<b>Passed</b>', '<img src=x>'],
      rows: [['Mon', '<i>8</i>', 3], ['Tue', 4, 1], ['Wed', 6, 0]], noElement: ['b', 'i', 'img'],
    }),
  ],
};
