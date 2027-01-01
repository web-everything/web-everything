/**
 * Behavioral conformance vectors for Record Heat, from the grid rules (RH) of its page and the record value rules (RV)
 * and styling names (RS) of the Record Table page. Steps and keys: `record-heat-harness-contract.md`.
 */
import type { ConformanceVectorSuite } from './schema.js';

const contract = '@webeverything/record-heat';

/** One record: its row name, column name and value. */
type Entry = [unknown, unknown, unknown];
type Extra = { width?: number; attributes?: Record<string, string>; properties?: Record<string, unknown> };

const lists = (records: Entry[], properties: Record<string, unknown> = {}) => ({
  rows: records.map((r) => r[0]),
  columns: records.map((r) => r[1]),
  values: records.map((r) => r[2]),
  ...properties,
});

const render = (records: Entry[], extra: Extra = {}) => ({
  do: 'render',
  width: extra.width ?? 800,
  attributes: { caption: 'Hours by day', ...extra.attributes },
  properties: lists(records, extra.properties),
});

const vector = (id: string, steps: ConformanceVectorSuite['vectors'][number]['steps'], expect: Record<string, unknown>) => {
  const deep = Object.keys(expect).filter((key) => Array.isArray(expect[key]));
  return {
    id: `record-heat/${id}`,
    contract,
    steps,
    expect: { ...expect, matchers: Object.fromEntries(deep.map((key) => [key, 'deep-equal' as const])) },
    observeVia: Object.keys(expect),
  };
};

const grid = (id: string, records: Entry[], expect: Record<string, unknown>, extra: Extra = {}) =>
  vector(id, [render(records, extra)], expect);

const hidden = { reason: 'hidden' };
const unknown = { reason: 'unknown' };

/** Enough columns, each named with one long word, that a grid does not fit the space unless it is made to wrap. */
const wide: Entry[] = Array.from({ length: 12 }, (_, i): Entry => ['Ada', `Working_day_number_${i + 1}`, i + 1]);

/** So many columns that no wrapping fits them into a narrow space. */
const tooWide: Entry[] = Array.from({ length: 60 }, (_, i): Entry => ['Ada', `Day_${i + 1}`, i + 101]);

export const recordHeatSuite: ConformanceVectorSuite = {
  standard: 'record-heat',
  contract,
  vectors: [
    // Hidden values give nothing away.
    grid('hidden/a-hidden-value-is-nowhere', [['Ada', 'Mon', 73519], ['Ada', 'Tue', 4]], {
      cells: [[null, '4']], nowhere: ['73519', '73,519', 'zed-5521'],
    }, { properties: { absences: [hidden, null], texts: ['zed-5521 hours', null] } }),
    grid('hidden/a-hidden-value-sets-no-shade', [['Ada', 'Mon', 73519], ['Ada', 'Tue', 10], ['Ada', 'Wed', 5]], {
      darkestSaid: '10', sameFillsWithout: true, fills: [[0, 2, 1]],
    }, { properties: { absences: [hidden, null, null] } }),
    grid('hidden/hidden-is-not-called-unreadable', [['Ada', 'Mon', 'ledger-q7'], ['Ada', 'Tue', { code: 'vault-q8' }]], {
      whyNot: ['hidden', 'hidden'], reasonsSaid: ['hidden', 'hidden'], nowhere: ['ledger-q7', 'vault-q8'],
    }, { properties: { absences: [{ hidden: true }, [unknown, hidden]] } }),

    // What is drawn is also said.
    grid('values/every-value-is-written', [['Ada', 'Mon', 0], ['Ada', 'Tue', 3], ['Ben', 'Mon', 8], ['Ben', 'Tue', 8]], {
      cells: [['0', '3'], ['8', '8']],
    }),
    grid('values/a-wording-of-the-host-is-written', [['Ada', 'Mon', 3], ['Ada', 'Tue', 5]], {
      cells: [['3 hours', '5']],
    }, { properties: { texts: ['3 hours', null] } }),
    grid('values/a-number-that-is-not-zero-never-reads-as-zero', [['Ada', 'Mon', 0.00001], ['Ada', 'Tue', 0]], {
      zeroRead: [false, true],
    }),
    grid('shade/runs-from-none-at-zero-to-the-largest', [['Ada', 'Mon', 40], ['Ada', 'Tue', 0], ['Ada', 'Wed', 5]], {
      fills: [[2, 0, 1]],
    }),
    grid('shade/the-darkest-shade-is-said', [['Ada', 'Mon', 7], ['Ada', 'Tue', 19], ['Ada', 'Wed', 2]], {
      darkestSaid: '19',
    }),
    grid('shade/no-darkest-shade-without-a-value-above-zero', [['Ada', 'Mon', 0], ['Ada', 'Tue', 0]], {
      fills: [[0, 0]],
    }),
    grid('shade/every-number-stays-readable', [0, 25, 50, 75, 100].map((n): Entry => ['Ada', `Day ${n}`, n]), {
      readable: true,
    }),

    // Nothing dropped without a word.
    grid('gaps/a-cell-with-no-record-says-so', [['Ada', 'Mon', 3], ['Ben', 'Tue', 5]], {
      cells: [['3', null], [null, '5']], reasonsSaid: ['none', 'none'], fills: [[1, 0], [0, 2]],
    }),
    grid('gaps/each-of-the-three-reasons-is-said', [['Ada', 'Mon', null], ['Ada', 'Tue', null], ['Ada', 'Wed', null]], {
      reasonsSaid: ['hidden', 'unknown', 'none'], whyNot: ['hidden', 'unknown', 'none'],
    }, { properties: { absences: [hidden, unknown, { reason: 'retired' }] } }),
    grid('gaps/a-value-below-zero-or-no-number-is-unreadable', [['Ada', 'Mon', -4], ['Ada', 'Tue', 'many'], ['Ada', 'Wed', 6]], {
      cells: [[null, null, '6']], whyNot: ['unreadable', 'unreadable'], reasonsSaid: ['unreadable', 'unreadable'],
      fills: [[0, 0, 1]],
    }),
    grid('places/a-record-without-a-name-is-counted', [['Ada', 'Mon', 3], [null, 'Mon', 4], ['Ada', '', 5]], {
      countsSaid: [2], rowHeaders: ['Ada'], columnHeaders: ['Mon'],
    }),
    grid('places/the-first-record-of-a-cell-is-shown', [['Ada', 'Mon', 3], ['Ada', 'Mon', 9]], {
      cells: [['3']],
    }),
    grid('places/repeats-are-counted', [['Ada', 'Mon', 3], ['Ada', 'Mon', 9], ['Ada', 'Mon', 3]], {
      countsSaid: [2],
    }),

    // Structure.
    grid('structure/a-table-with-headers-in-order-of-appearance', [['Ben', 'Tue', 1], ['Ada', 'Mon', 2], ['Ben', 'Mon', 3]], {
      tables: 1, rowHeaders: ['Ben', 'Ada'], columnHeaders: ['Tue', 'Mon'], tableName: 'Hours by day', captionShown: true,
    }),
    grid('structure/the-headers-are-said-to-be-what-they-are', [['Ada', 'Mon', 2]], {
      textRead: ['Person', 'Weekday'],
    }, { attributes: { 'row-label': 'Person', 'column-label': 'Weekday' } }),
    grid('structure/a-hidden-caption-keeps-the-name-and-the-unit', [['Ada', 'Mon', 2]], {
      tableName: 'Hours by day', captionShown: false, text: ['billable hours'],
    }, { attributes: { 'caption-hidden': '', unit: 'billable hours' } }),
    grid('structure/a-wide-grid-scrolls-in-a-reachable-region', wide, {
      scrollsInside: true, regionStop: true,
    }, { width: 600 }),
    grid('structure/a-grid-too-wide-to-fit-scrolls-inside', tooWide, {
      scrollsInside: true, regionReached: true,
    }, { width: 320 }),
    grid('structure/empty-says-so', [], {
      text: ['Hours by day', 'No hours yet'],
    }, { attributes: { empty: 'No hours yet' } }),
    grid('structure/empty-still-counts-what-was-left-out', [[null, 'Mon', 3], ['Ada', null, 4]], {
      countsSaid: [2],
    }, { attributes: { empty: 'No hours yet' } }),

    // Text is text.
    grid('text/host-text-is-never-markup', [['<b>Ada</b>', '<i>Mon</i>', 2]], {
      noElement: ['u', 'b', 'i'], text: ['<u>Hours</u>', '<b>Ada</b>', '<i>Mon</i>'],
    }, { attributes: { caption: '<u>Hours</u>' } }),

    // Names for styling and finding a record.
    grid('names/each-cell-carries-its-record', [['Ada', 'Mon', 1], ['Ben', 'Mon', 2], ['Ada', 'Tue', 3], [null, 'Tue', 4]], {
      places: [0, 2, 1],
    }),
    grid('names/what-is-drawn-carries-its-name', [['Ada', 'Mon', 1], ['Ben', 'Tue', 2], [null, 'Tue', 3]], {
      piecesHeld: ['caption', 'region', 'table', 'header', 'cell', 'absence', 'left-out'], foreignPieces: [],
      missingOn: [['none', 'none'], ['none', 'none']],
    }),

    // Redraw.
    vector('redraw/the-region-keeps-focus-and-scroll-place', [
      // No wrapping fits this grid, so there is something to focus and to scroll however the part lays it out.
      render(tooWide, { width: 320 }),
      { do: 'focus', on: 'region' },
      { do: 'scroll' },
      // As wide as the values before, so that the place can stay exactly where it was.
      { do: 'set', properties: { values: tooWide.map((_, i) => i + 201) } },
    ], { focusOn: 'region', scrollKept: true, cells: [tooWide.map((_, i) => String(i + 201))] }),
    vector('redraw/changes-in-one-turn-are-one-redraw', [
      render([['Ada', 'Mon', 1]]),
      { do: 'set', properties: lists([['Ben', 'Tue', 2]]) },
    ], { redraws: 1, cells: [['2']] }),
    grid('redraw/a-key-is-never-shown', [['Ada', 'Mon', 1], ['Ben', 'Mon', 2]], {
      nowhere: ['key-zq81', 'key-zq82'],
    }, { properties: { keys: ['key-zq81', 'key-zq82'] } }),
  ],
};
