/**
 * Behavioral conformance vectors for Record Table, from the record value rules (RV), the styling names (RS) and the
 * table rules (RT) of its page, the page's own element in a cell among them (RV-18, RT-11).
 * Steps and keys: `record-table-harness-contract.md`.
 */
import type { ConformanceVectorSuite } from './schema.js';

const contract = '@webeverything/record-table';

type Properties = Record<string, unknown>;
type Column = { attributes: Record<string, string>; properties: Properties };

const column = (key: string, label: string, values: unknown[], properties: Properties = {}, attributes: Record<string, string> = {}): Column =>
  ({ attributes: { key, label, ...attributes }, properties: { values, ...properties } });

/** The first column of most cases: the record's name. */
const names = (values: unknown[], properties: Properties = {}) => column('name', 'Name', values, properties);

const render = (columns: Column[], extra: { width?: number; readerZone?: string; attributes?: Record<string, string>; properties?: Properties } = {}) => ({
  do: 'render',
  width: extra.width ?? 800,
  ...(extra.readerZone ? { readerZone: extra.readerZone } : {}),
  attributes: { caption: 'Reviews', ...extra.attributes },
  properties: extra.properties ?? {},
  columns,
});

const vector = (id: string, steps: ConformanceVectorSuite['vectors'][number]['steps'], expect: Record<string, unknown>) => {
  const lists = Object.keys(expect).filter((key) => Array.isArray(expect[key]));
  return {
    id: `record-table/${id}`,
    contract,
    steps,
    expect: { ...expect, matchers: Object.fromEntries(lists.map((key) => [key, 'deep-equal' as const])) },
    observeVia: Object.keys(expect),
  };
};

const table = (id: string, columns: Column[], expect: Record<string, unknown>, extra: Parameters<typeof render>[1] = {}) =>
  vector(id, [render(columns, extra)], expect);

const hidden = { reason: 'hidden' };
const unknown = { reason: 'unknown' };
const refused = { kind: 'address', state: 'refused', reason: 'policy' };

/** Columns wide enough, together, to be wider than the space. */
const wide = (first: Column) => [first, ...Array.from({ length: 9 }, (_, i) =>
  column(`more${i}`, `Measure number ${i + 1}`, (first.properties.values as unknown[])
    .map((_value, record) => `reading_${i + 1}_of_record_${record + 1}_in_full`)))];

/** So many columns that no wrapping fits them into a narrow space. */
const tooWide = [names(['Ada review']), ...Array.from({ length: 59 }, (_, i) =>
  column(`more${i}`, `Measure number ${i + 1}`, [`reading_${i + 1}_in_full`]))];

const redraw = (
  id: string,
  keys: unknown[] | undefined,
  records: string[],
  links: string[],
  place: number,
  next: { keys?: unknown[]; records: string[]; links: string[] },
  expect: Record<string, unknown>,
) => vector(`redraw/${id}`, [
  render(wide(names(records, { links })), { width: 600, properties: keys ? { keys } : {} }),
  { do: 'focus', record: place, column: 'name' },
  { do: 'scroll' },
  // Every column is given anew, so that all of them hold the same number of records.
  {
    do: 'set',
    properties: next.keys ? { keys: next.keys } : {},
    columns: Object.fromEntries(wide(names(next.records, { links: next.links }))
      .map((one) => [String(one.attributes.key), one.properties])),
  },
], expect);

/** Records with the numbers `first` to `last`, each with a key, a name and a link of its own. */
const many = (first: number, last: number) => {
  const numbers = Array.from({ length: last - first + 1 }, (_, i) => first + i + 100);
  return { keys: numbers.map((n) => `k${n}`), records: numbers.map((n) => `Run ${n}`), links: numbers.map((n) => `/runs/${n}`) };
};

/** The records of several runs of numbers, one run after the other. */
const runs = (...spans: [number, number][]) => {
  const parts = spans.map(([first, last]) => many(first, last));
  return {
    keys: parts.flatMap((p) => p.keys), records: parts.flatMap((p) => p.records), links: parts.flatMap((p) => p.links),
  };
};

/** An element inside an element of the page, that carries a part name, with a look that the page gives it. */
type Inside = { piece: 'cell' | 'value'; words: string; width: number; height: number; padding: number; border: number };

/**
 * An element of the page's own, and the places of `values` where the driver puts it. The column holds `null` there.
 * One `id` is one element, wherever and however often a case names it.
 */
const el = (
  id: string,
  kind: 'link' | 'holder' | 'button' | 'badge' | 'field' | 'drawing' | 'image' | 'closed',
  more: { words?: string; name?: string; href?: string; decoration?: boolean; inside?: Inside[] },
  ...places: [string, number][]
) => ({ id, kind, ...more, places: places.map(([column, record]) => ({ column, record })) });

const withElements = (
  id: string,
  columns: Column[],
  elements: ReturnType<typeof el>[],
  expect: Record<string, unknown>,
  after: ConformanceVectorSuite['vectors'][number]['steps'] = [],
  properties: Properties = {},
) => vector(`element/${id}`, [{ ...render(columns, { properties }), elements }, ...after], expect);

/** Two records, each with a field for a note in its row. */
const noteFields = (first: number, second: number) => [
  el('f1', 'field', { name: 'Note on Ada' }, ['note', first]),
  el('f2', 'field', { name: 'Note on Ben' }, ['note', second]),
];
const noted = (who: string[]) => [column('who', 'Who', who), column('note', 'Note', [null, null])];
/** One element that holds a link and one that cannot be looked into. */
const linkedElements = [
  el('h', 'holder', { words: 'Price rounding', href: '/reviews/7' }, ['review', 0]),
  el('c', 'closed', { words: 'Inside', name: 'Late' }, ['review', 1]),
];
const linkAndBadge = [
  el('l', 'link', { words: 'Price rounding', href: '/reviews/7' }, ['review', 0]),
  el('m', 'badge', { words: 'Late' }, ['review', 1]),
];
const refusedLater = [names(['Ada', 'Ben']), column('review', 'Review', [null, null])];
const typeInTheSecond = [{ do: 'focus', record: 1, column: 'note' }, { do: 'type', element: 'f2', text: 'half a sentence' }];

export const recordTableSuite: ConformanceVectorSuite = {
  standard: 'record-table',
  contract,
  vectors: [
    // Hidden values give nothing away.
    table('hidden/a-value-beside-a-hidden-entry-is-nowhere', [
      names(['Ada', 'Ben']),
      column('pay', 'Pay', [73519, 42], { absences: [hidden, null], links: ['/pay/zed-5521', null] }, { format: 'number' }),
    ], { nowhere: ['73519', '73,519', 'zed-5521'], linkTargets: [] }),
    table('hidden/hidden-is-not-called-unreadable', [
      column('due', 'Due', ['ledger-q7', { code: 'vault-q8' }], {
        absences: [{ hidden: true }, [unknown, hidden]],
      }, { format: 'date-time' }),
    ], { whyNot: ['hidden', 'hidden'], reasonsSaid: ['hidden', 'hidden'], nowhere: ['ledger-q7', 'vault-q8'] }),
    table('hidden/a-hidden-figure-shows-no-partial-count', [
      column('rate', 'Rate', [null], { absences: [hidden], coverage: [{ used: 37, of: 58, missing: 21 }] }, { format: 'number' }),
    ], { covered: [null], nowhere: ['37', '58', '21'] }),

    // Nothing dropped or invented.
    table('values/every-record-in-the-order-given', [names(['Gamma', 'Alpha', 'Gamma', 'Beta'])], {
      rows: [['Gamma'], ['Alpha'], ['Gamma'], ['Beta']], drawnInTurn: true,
    }),
    table('values/a-shorter-list-gives-missing-places', [
      names(['Ada', 'Ben', 'Cy']), column('hours', 'Hours', [4], {}, { format: 'number' }),
    ], { rows: [['Ada', '4'], ['Ben', null], ['Cy', null]], whyNot: ['none', 'none'] }),
    table('values/each-of-the-three-reasons-is-said', [
      column('owner', 'Owner', [null, null, null], { absences: [hidden, unknown, { reason: 'retired' }] }),
    ], { reasonsSaid: ['hidden', 'unknown', 'none'], whyNot: ['hidden', 'unknown', 'none'] }),
    table('values/an-empty-text-is-missing', [names(['Ada']), column('owner', 'Owner', [''])], {
      rows: [['Ada', null]], whyNot: ['none'],
    }),
    table('values/zero-false-and-the-text-0-are-values', [
      column('count', 'Count', [0, '0', false], {}, { format: 'number' }),
    ], { rows: [['0'], ['0'], ['No']], whyNot: [] }),
    table('values/unreadable-is-said-and-not-called-missing', [
      column('title', 'Title', [{ count: 3 }]),
      column('took', 'Took', [-5], {}, { format: 'number', duration: 'largest' }),
      column('due', 'Due', ['2026-02-30'], {}, { format: 'date-time' }),
    ], {
      rows: [[null, null, null]], whyNot: ['unreadable', 'unreadable', 'unreadable'],
      reasonsSaid: ['unreadable', 'unreadable', 'unreadable'],
    }),
    table('values/a-partial-figure-says-how-many-of-how-many', [
      column('rate', 'Rate', [4.5, null], {
        absences: [null, unknown], coverage: [{ used: 9, of: 12, missing: 3 }, { used: 2, of: 7, missing: 5 }],
      }, { format: 'number' }),
    ], { covered: [[9, 12], [2, 7]] }),
    table('values/no-partial-count-when-nothing-is-missing', [
      column('rate', 'Rate', [4.5], { coverage: [{ used: 12, of: 12, missing: 0 }] }, { format: 'number' }),
    ], { covered: [null], noText: ['12 of 12'] }),
    table('values/a-column-of-hidden-values-stays', [
      names(['Ada', 'Ben']), column('rate', 'Rate', [null, null], { absences: [hidden, hidden] }),
    ], { columnHeaders: ['Name', 'Rate'] }),

    // Links.
    table('links/only-a-plain-web-address-is-linked', [
      names(['Disguised', 'Mail', 'Script', 'With a user'], {
        links: ['JaVa\tScRiPt:void(0)', 'mailto:review@example.invalid', 'javascript:void(0)', 'https://someone@other.example/reviews/7'],
      }),
    ], { linkTargets: [], rows: [['Disguised'], ['Mail'], ['Script'], ['With a user']], refusedSaid: [true, true, true, true] }),
    table('links/a-refused-link-keeps-its-text-and-says-so', [
      names(['By false', 'By the object', 'Unknown object'], {
        links: [false, refused, { state: 'resolved', href: '/reviews/7' }],
      }),
    ], { rows: [['By false'], ['By the object'], ['Unknown object']], refusedSaid: [true, true, true], linkTargets: [] }),
    // A resolved object gives an address like any other: the scheme and the credentials are still checked.
    table('links/an-address-that-may-not-be-linked-is-refused-however-it-comes', [
      names(['Script object', 'User object', 'With a password'], {
        links: [
          { kind: 'address', state: 'resolved', href: 'javascript:void(0)', origin: 'null' },
          { kind: 'address', state: 'resolved', href: 'https://someone@other.example/reviews/7', origin: 'https://other.example' },
          'https://:secret@other.example/reviews/7',
        ],
      }),
    ], { linkTargets: [], rows: [['Script object'], ['User object'], ['With a password']], refusedSaid: [true, true, true] }),
    table('links/another-origin-is-shown', [
      names(['Address object', 'Text address'], {
        links: [{
          kind: 'address', state: 'resolved', href: 'https://app.example/reviews/8', origin: 'https://app.example',
        }, '//other.example/reviews/7'],
      }),
    ], {
      linkTargets: ['https://app.example/reviews/8', 'https://other.example/reviews/7'],
      originsShown: ['https://app.example', 'https://other.example'],
    }),
    table('links/text-that-names-another-address-is-said', [
      names(['bank.example'], {
        links: [{
          kind: 'address', state: 'resolved', href: 'https://other.example/pay', origin: 'https://other.example',
          flag: 'text-names-another-address',
        }],
      }),
    ], { warnsAddress: true }),
    table('links/nothing-to-link-says-nothing', [
      names([null, 'Absent', 'Empty address'], {
        links: ['/reviews/7', { kind: 'address', state: 'absent' }, ''], notes: ['Waiting', null, null],
      }),
    ], { linkTargets: [], refusedSaid: [false, false, false], originsShown: [null, null, null], text: ['Waiting'] }),
    table('links/the-followed-page-gets-no-handle', [names(['Price rounding'], { links: ['/reviews/7'] })], {
      noHandle: true, originOnly: true, askedFor: false,
    }),

    // Text is text.
    table('text/host-text-is-never-markup', [
      column('name', '<b>Name</b>', ['<img src=x>'], { notes: ['<i>new</i>'] }),
    ], { noElement: ['u', 'b', 'img', 'i'], text: ['<u>Open</u>', '<b>Name</b>', '<img src=x>', '<i>new</i>'] }, {
      attributes: { caption: '<u>Open</u>' },
    }),
    table('text/a-boolean-is-said-as-yes-or-no', [column('ready', 'Ready', [true, false])], { rows: [['Yes'], ['No']] }),

    // Structure.
    table('structure/a-table-with-column-and-row-headers', [
      names(['Ada review', 'Price rounding']), column('owner', 'Owner', ['Ada', 'Ben']), column('state', 'State', ['New', 'Old']),
    ], {
      tables: 1, columnHeaders: ['Name', 'Owner', 'State'], rowHeaders: ['Ada review', 'Price rounding'], tabStops: [],
      tableName: 'Reviews', captionShown: true,
    }),
    table('structure/a-hidden-caption-still-names-the-table', [names(['Ada review'])], {
      tableName: 'Reviews', captionShown: false,
    }, { attributes: { 'caption-hidden': '' } }),
    table('structure/empty-keeps-the-headers', [names([]), column('owner', 'Owner', [])], {
      columnHeaders: ['Name', 'Owner'], emptyAcross: 'No reviews yet', places: [],
    }, { attributes: { empty: 'No reviews yet' } }),
    table('structure/empty-with-no-column', [], { text: ['Reviews', 'No reviews yet'] }, {
      attributes: { empty: 'No reviews yet' },
    }),
    table('structure/a-wide-table-scrolls-in-a-reachable-region', wide(names(['Ada review'])), {
      scrollsInside: true, regionReachedIfScrolled: true,
    }, { width: 600 }),
    table('structure/a-table-too-wide-to-fit-scrolls-or-opens', tooWide, {
      scrollsInside: true, madeRoom: true, regionReachedIfScrolled: true,
    }, { width: 320 }),

    // Tones.
    table('tones/a-tone-is-said-and-seen', [
      column('open', 'Open', [12, 40], { tones: ['error', 'success'] }, { format: 'number' }),
    ], { toneSaid: ['error', 'success'], toneSeen: true }),
    table('tones/the-shape-stands-in-the-state-word', [
      column('result', 'Result', ['Failed', 'Passed'], { tones: ['error', 'success'] }, { format: 'status' }),
    ], { rows: [['Failed'], ['Passed']], cellTones: [['error'], ['success']], piecesHeld: ['state'], stateWords: [1, 1], markersOutside: 0 }),
    table('tones/an-unknown-word-or-a-missing-value-has-no-tone', [
      column('open', 'Open', [12, null], { tones: ['urgent', 'error'] }, { format: 'number' }),
    ], { cellTones: [[null], [null]], noText: ['urgent'] }),

    // Durations, dates and the zone.
    table('figures/a-duration-is-cut-never-rounded-up', [
      column('largest', 'Largest', [259199.9], {}, { format: 'number', duration: 'largest' }),
      column('two', 'Two', [93599.9], {}, { format: 'number', duration: 'two' }),
      column('clock', 'Clock', [90061.9], {}, { format: 'number', duration: 'clock' }),
    ], { rows: [['2d', '1d 1h', '25:01:01']] }),
    table('figures/a-duration-keeps-a-zero-part', [
      column('largest', 'Largest', [0, 172800, 2040, 59], {}, { format: 'number', duration: 'largest' }),
      column('two', 'Two', [0, 172800, 2040, 59], {}, { format: 'number', duration: 'two' }),
      column('clock', 'Clock', [0, 172800, 2040, 59], {}, { format: 'number', duration: 'clock' }),
    ], { rows: [['0s', '0s', '0:00:00'], ['2d', '2d 0h', '48:00:00'], ['34m', '34m 0s', '0:34:00'], ['59s', '59s', '0:00:59']] }),
    table('figures/a-date-alone-stays-that-day', [column('due', 'Due', ['2026-03-02'], {}, { format: 'date-time' })], {
      times: ['2026-03-02'],
    }, { readerZone: 'America/Los_Angeles', attributes: { zone: 'America/Los_Angeles' } }),
    table('figures/a-time-is-written-in-the-zone-of-the-part', [
      column('due', 'Due', ['2026-03-02T10:00:00-05:00'], {}, { format: 'date-time' }),
    ], { times: ['2026-03-02 15:00'] }, { readerZone: 'America/New_York', attributes: { zone: 'UTC' } }),
    table('figures/an-unknown-zone-name-is-said', [
      column('due', 'Due', ['2026-03-02T10:00:00-05:00'], {}, { format: 'date-time' }),
    ], { times: ['2026-03-03 00:00'], saysUnknownZone: true, saysReaderZone: true }, {
      readerZone: 'Asia/Tokyo', attributes: { zone: 'Nowhere/Unnamed' },
    }),

    // Trend lines.
    table('trend/a-gap-stays-a-gap', [
      column('open', 'Open', [6], { trends: [[3, 4, null, 2, 'x', 5, 6]] }, { format: 'number' }),
    ], { strokes: [[0, 1], [3], [5, 6]], gapSaid: true }),
    table('trend/the-line-is-decoration-beside-its-text', [
      column('open', 'Open', ['12 open'], { trends: [[1, 2, 3]] }, { 'trend-text-hidden': '' }),
    ], { images: 0, textRead: ['12 open'], noText: ['12 open'] }),
    table('trend/hidden-trend-text-never-hides-a-missing-value', [
      column('open', 'Open', [null], { absences: [unknown], trends: [[1, 2]] }, { 'trend-text-hidden': '' }),
    ], { reasonsSaid: ['unknown'], strokes: [] }),
    vector('trend/the-last-mark-is-for-the-newest-reading-only', [
      render([column('open', 'Open', [2], { trends: [[3, 4, 2]] }, { format: 'number' })]),
      { do: 'set', properties: {}, columns: { open: { trends: [[3, 4, 2, null]] } } },
    ], { markedBefore: [2], marked: [], strokes: [[0, 1, 2]] }),
    table('trend/an-unreadable-newest-reading-passes-its-mark-to-no-other', [
      column('open', 'Open', [2], { trends: [[3, 4, 'x']] }, { format: 'number' }),
    ], { marked: [], strokes: [[0, 1]], gapSaid: true }),

    // Narrow space.
    table('narrow/values-stay-reachable-and-said-where', [
      names(['Ada review']), column('owner', 'Owner', ['night shift'], {}, { 'wide-only': '' }),
    ], { reached: ['night shift'], whereSaid: true }, { width: 320 }),

    // Names for styling and finding a record.
    table('names/each-record-carries-its-place', [names(['Alpha', 'Beta', 'Gamma'])], {
      places: [0, 1, 2], recordsHold: true,
    }),
    table('names/what-is-drawn-carries-its-name', [
      names(['Ada review'], {
        links: [{ kind: 'address', state: 'resolved', href: 'https://other.example/1', origin: 'https://other.example' }],
      }),
      column('rate', 'Rate', [null], { absences: [unknown], coverage: [{ used: 9, of: 12, missing: 3 }] }, { format: 'number' }),
    ], {
      piecesHeld: ['caption', 'table', 'header', 'records', 'row', 'cell', 'absence', 'coverage', 'link-note'],
      foreignPieces: [],
    }),
    table('names/columns-and-missing-values-are-marked', [
      column('who', 'Who', ['Ada']), column('rate', 'Rate', [null], { absences: [unknown] }),
    ], { columnsMarked: [['who', 'rate'], ['who', 'rate']], missingOn: [['unknown', 'unknown']] }),

    // Redraw.
    redraw('keys-keep-focus-and-scroll-place', ['a', 'b', 'c'],
      ['Build', 'Build', 'Deploy'], ['/builds', '/builds', '/deploys'], 1,
      { keys: ['c', 'a', 'b'], records: ['Deploy', 'Build', 'Build'], links: ['/deploys', '/builds', '/builds'] },
      { focusOn: [2, 'name'], scrollKept: true }),
    redraw('a-record-that-is-gone-leaves-the-focus-on-the-part', ['a', 'b'],
      ['Build', 'Deploy'], ['/builds', '/deploys'], 1,
      { keys: ['a', 'c'], records: ['Build', 'Release'], links: ['/builds', '/releases'] },
      { focusOn: 'part', focusName: 'Reviews' }),
    // The key of the record with the focus comes to stand on two records, whose names and links still tell them apart.
    redraw('a-key-that-occurs-twice-leaves-the-focus-on-the-part', ['a', 'b'],
      ['Build', 'Deploy'], ['/builds', '/deploys'], 1,
      { keys: ['b', 'b'], records: ['Build', 'Deploy'], links: ['/builds', '/deploys'] },
      { focusOn: 'part' }),
    redraw('two-alike-without-keys-leave-the-focus-on-the-part', undefined,
      ['Build', 'Build'], ['/builds', '/builds'], 1,
      { records: ['Build', 'Build'], links: ['/builds', '/builds'] },
      { focusOn: 'part' }),
    redraw('without-keys-link-and-name-find-the-record', undefined,
      ['Alpha', 'Beta'], ['/alpha', '/beta'], 1,
      { records: ['Beta', 'Alpha'], links: ['/beta', '/alpha'] },
      { focusOn: [0, 'name'] }),
    redraw('without-keys-the-same-name-alone-is-not-enough', undefined,
      ['Build', 'Deploy'], ['/builds', '/deploys'], 1,
      { records: ['Deploy', 'Build'], links: ['/releases', '/builds'] },
      { focusOn: 'part' }),
    redraw('without-keys-an-address-that-one-record-had-is-enough', undefined,
      ['Build', 'Deploy'], ['/builds', '/deploys'], 1,
      { records: ['Deploy to the new host', 'Build'], links: ['/deploys', '/builds'] },
      { focusOn: [0, 'name'] }),
    redraw('without-keys-an-address-that-two-records-had-is-not-enough', undefined,
      ['Build', 'Deploy'], ['/runs', '/runs'], 1,
      { records: ['Deploy to the new host', 'Build'], links: ['/runs', '/builds'] },
      { focusOn: 'part' }),
    redraw('without-keys-an-address-that-two-records-have-now-is-not-enough', undefined,
      ['Build', 'Deploy'], ['/builds', '/deploys'], 1,
      { records: ['Deploy to the new host', 'Build'], links: ['/deploys', '/deploys'] },
      { focusOn: 'part' }),
    redraw('a-key-finds-the-record-under-another-name-and-address',['a', 'b'],
      ['Build', 'Deploy'], ['/builds', '/deploys'], 1,
      { keys: ['b', 'a', 'c'], records: ['Release', 'Build', 'Deploy'], links: ['/releases', '/builds', '/deploys'] },
      { focusOn: [0, 'name'] }),
    redraw('records-that-come-above-do-not-move-the-record-with-the-focus', many(0, 59).keys, many(0, 59).records, many(0, 59).links, 40,
      many(-5, 59), { focusOn: [45, 'name'], rowStays: true }),
    redraw('records-that-go-above-do-not-move-the-record-with-the-focus', many(0, 79).keys, many(0, 79).records, many(0, 79).links, 40,
      many(5, 79), { focusOn: [35, 'name'], rowStays: true }),
    // Five records go above and three come; below, ten go and ten come.
    redraw('records-that-come-and-go-above-and-below-at-once', many(0, 59).keys, many(0, 59).records, many(0, 59).links, 40,
      runs([-3, -1], [5, 49], [60, 69]), { focusOn: [38, 'name'], rowStays: true }),
    // Nothing changes above; below, five go and ten come.
    redraw('records-that-come-and-go-below-leave-the-row-where-it-is', many(0, 59).keys, many(0, 59).records, many(0, 59).links, 40,
      runs([0, 44], [50, 69]), { focusOn: [40, 'name'], rowStays: true, text: ['Run 169'], nowhere: ['Run 145'] }),
    // Rows that come and go: one row per record, in the order given (RT-4), drawn again after a change (RT-5).
    vector('redraw/a-record-that-is-added-gets-its-row', [
      render([names(['Ada', 'Cy']), column('owner', 'Owner', ['Eve', 'Gus'])]),
      { do: 'read', of: ['rows'] },
      { do: 'set', properties: {}, columns: { name: { values: ['Ada', 'Bo', 'Cy'] }, owner: { values: ['Eve', 'Fay', 'Gus'] } } },
    ], {
      readings: [{ rows: [['Ada', 'Eve'], ['Cy', 'Gus']] }], rows: [['Ada', 'Eve'], ['Bo', 'Fay'], ['Cy', 'Gus']],
      drawnInTurn: true,
    }),
    vector('redraw/a-record-that-is-taken-away-loses-its-row', [
      render([names(['Ada', 'Bo', 'Cy']), column('owner', 'Owner', ['Eve', 'Fay', 'Gus'])]),
      { do: 'read', of: ['rows'] },
      { do: 'set', properties: {}, columns: { name: { values: ['Ada', 'Cy'] }, owner: { values: ['Eve', 'Gus'] } } },
    ], {
      readings: [{ rows: [['Ada', 'Eve'], ['Bo', 'Fay'], ['Cy', 'Gus']] }], rows: [['Ada', 'Eve'], ['Cy', 'Gus']],
      nowhere: ['Bo', 'Fay'], drawnInTurn: true,
    }),
    vector('redraw/changes-in-one-turn-are-one-redraw', [
      render([names(['Ada']), column('owner', 'Owner', ['Ben'])]),
      { do: 'set', properties: {}, columns: { name: { values: ['Cy'] }, owner: { values: ['Dee'] } } },
    ], { redraws: 1, rows: [['Cy', 'Dee']], drawnInTurn: true }),
    table('redraw/a-key-is-never-shown', [names(['Ada', 'Ben'])], { nowhere: ['key-zq81', 'key-zq82'] }, {
      properties: { keys: ['key-zq81', 'key-zq82'] },
    }),

    // The page's own elements.
    withElements('a-drawing-with-a-name-is-read', [
      names(['Ada']), column('trend', 'Trend', [null], { notes: ['Since Monday'], tones: ['warning'] }),
    ], [el('d', 'drawing', { name: 'Rising' }, ['trend', 0])], {
      elementsIn: [[0, 'trend', 'd']], textRead: ['Rising', 'Since Monday'], imageNames: ['Rising'], whyNot: [], cellTones: [[null, 'warning']],
    }),
    // RT-9: beside a trend line the page's picture stays one, with its name (RV-18), and the line stays decoration.
    withElements('a-trend-cell-that-is-an-element-is-told-by-its-name', [
      names(['Ada']), column('trend', 'Trend', [null], { trends: [[1, 2, 3]] }),
    ], [el('d', 'drawing', { name: 'Rising' }, ['trend', 0])], {
      textRead: ['Rising'], strokes: [[0, 1, 2]], imageNames: ['Rising'],
    }),
    withElements('a-button-works',[names(['Ada']), column('act', 'Act', [null])], [
      el('b', 'button', { words: 'Copy' }, ['act', 0]),
    ], { elementsIn: [[0, 'act', 'b']], tabStops: ['Copy'], pressed: ['b'] }, [{ do: 'press', element: 'b' }]),
    withElements('a-described-element-and-one-in-another-format-are-unreadable', [
      names(['Ada']),
      column('plain', 'Plain', [{ element: 'button', words: 'Copy' }]),
      column('count', 'Count', [null], {}, { format: 'number' }),
    ], [el('n', 'badge', { words: '12' }, ['count', 0])], {
      elementsIn: [], tabStops: [], whyNot: ['unreadable', 'unreadable'],
    }),
    withElements('hidden-wins', [
      names(['Ada']), column('pay', 'Pay', [null], { absences: [hidden] }),
    ], [el('p', 'badge', { words: 'vault-q9' }, ['pay', 0])], {
      elementsIn: [], nowhere: ['vault-q9'], whyNot: ['hidden'], warned: true,
    }),
    withElements('the-tables-styles-stop-at-an-element', [names(['Ada']), column('strip', 'Days', [null])], [
      el('s', 'badge', {
        words: 'Passed', inside: [
          { piece: 'cell', words: 'Mon', width: 40, height: 20, padding: 3, border: 2 },
          { piece: 'value', words: 'Passed', width: 60, height: 20, padding: 1, border: 1 },
        ],
      }, ['strip', 0]),
    ], {
      elementsIn: [[0, 'strip', 's']],
      insideLooks: [
        ['s', 'cell', ['size', 'padding', 'border', 'background']],
        ['s', 'value', ['size', 'padding', 'border', 'background']],
      ],
    }),
    withElements('a-refused-address-does-not-come-back-in-an-element', [
      names(['Ada', 'Ben']),
      column('review', 'Review', [null, null], { links: ['javascript:void(0)', 'https://someone@other.example/reviews/7'] }),
    ], [
      el('l', 'link', { words: 'Price rounding', href: '/reviews/7' }, ['review', 0]),
      el('m', 'badge', { words: 'Late' }, ['review', 1]),
    ], {
      elementsIn: [[1, 'review', 'm']], linkTargets: [], textRead: ['Price rounding', 'Late'], refusedSaid: [true, true],
      warned: true,
    }),
    withElements('a-refused-address-that-comes-later-takes-the-elements-out', refusedLater, linkedElements, {
      elementsIn: [], linkTargets: [], textRead: ['Price rounding', 'Late'], refusedSaid: [true, true], warned: true,
    }, [{
      do: 'set', properties: {}, columns: { review: { links: ['javascript:void(0)', 'mailto:review@example.invalid'] } },
      elements: linkedElements,
    }]),
    withElements('the-first-columns-element-names-the-row', [
      column('name', 'Name', [null], { links: ['/other/7'] }), column('owner', 'Owner', ['night shift']),
    ], [el('l', 'link', { words: 'Price rounding', href: '/reviews/7' }, ['name', 0])], {
      rowHeaders: ['Price rounding'], linkTargets: ['https://app.example/reviews/7'], warned: true,
    }),
    withElements('a-redraw-keeps-the-focus-and-what-was-typed', noted(['Ada', 'Ben']), noteFields(0, 1), {
      elementsKept: ['f1', 'f2'], textRead: ['Benedict'], focusOn: [1, 'note'], typed: 'half a sentence',
    }, [...typeInTheSecond, {
      do: 'set', properties: { keys: ['a', 'b'] }, columns: { who: { values: ['Ada', 'Benedict'] } }, elements: noteFields(0, 1),
    }], { keys: ['a', 'b'] }),
    withElements('records-in-another-order-move-the-element', noted(['Ada', 'Ben']), noteFields(0, 1), {
      elementsIn: [[0, 'note', 'f2'], [1, 'note', 'f1']], focusOn: [0, 'note'], typed: 'half a sentence',
    }, [...typeInTheSecond, {
      do: 'set', properties: { keys: ['b', 'a'] }, columns: { who: { values: ['Ben', 'Ada'] } }, elements: noteFields(1, 0),
    }], { keys: ['a', 'b'] }),
    withElements('one-element-given-for-two-cells-stands-once', [
      names(['Ada', 'Ben']), column('flag', 'Flag', [null, null]),
    ], [el('x', 'badge', { words: 'Late' }, ['flag', 0], ['flag', 1])], {
      elementsIn: [[0, 'flag', 'x']], whyNot: ['unreadable'],
    }),
    withElements('a-refused-link-does-not-come-back-in-an-element', [
      names(['Ada', 'Ben']), column('review', 'Review', [null, null], { links: [false, false] }),
    ], [
      el('l', 'link', { words: 'Price rounding', href: '/reviews/7' }, ['review', 0]),
      el('m', 'badge', { words: 'Late' }, ['review', 1]),
    ], {
      elementsIn: [[1, 'review', 'm']], linkTargets: [], textRead: ['Price rounding', 'Late'], refusedSaid: [true, true],
      warned: true,
    }),
    withElements('a-refusal-that-comes-later-takes-the-elements-out', refusedLater, linkedElements, {
      elementsIn: [], linkTargets: [], textRead: ['Price rounding', 'Late'], refusedSaid: [true, true], warned: true,
    }, [{ do: 'set', properties: {}, columns: { review: { links: [false, refused] } }, elements: linkedElements }]),
    // An element that holds a link, beside a link that is refused from the start; the other place holds no link.
    withElements('a-holder-of-a-link-is-kept-out-from-the-first-drawing', [
      names(['Ada', 'Ben']), column('review', 'Review', [null, null], { links: [false, false] }),
    ], [
      el('h', 'holder', { words: 'Price rounding', href: '/reviews/7' }, ['review', 0]),
      el('m', 'badge', { words: 'Late' }, ['review', 1]),
    ], {
      elementsIn: [[1, 'review', 'm']], linkTargets: [], textRead: ['Price rounding', 'Late'], refusedSaid: [true, true],
      warned: true,
    }),
    // One of two places is refused after both elements stood there.
    withElements('a-link-element-goes-when-its-link-is-refused-later', refusedLater, linkAndBadge, {
      readings: [{ elementsIn: [[0, 'review', 'l'], [1, 'review', 'm']] }], elementsIn: [[1, 'review', 'm']],
      linkTargets: [], textRead: ['Price rounding', 'Late'], refusedSaid: [true, false], warned: true,
    }, [
      { do: 'read', of: ['elementsIn'] },
      { do: 'set', properties: {}, columns: { review: { links: [false, null] } }, elements: linkAndBadge },
    ]),
    // The refusal stands already; the link comes into the page's element after it is drawn (RV-18).
    withElements('an-element-that-gets-a-link-later-is-kept-out', [
      names(['Ada', 'Ben']), column('review', 'Review', [null, null], { links: [false, false] }),
    ], [
      el('m', 'badge', { words: 'Late' }, ['review', 0]),
      el('n', 'badge', { words: 'Waiting' }, ['review', 1]),
    ], {
      readings: [{ elementsIn: [[0, 'review', 'm'], [1, 'review', 'n']] }], elementsIn: [[1, 'review', 'n']],
      linkTargets: [], textRead: ['Late', 'Waiting'], refusedSaid: [true, true], warned: true,
    }, [{ do: 'read', of: ['elementsIn'] }, { do: 'add-link', element: 'm', href: '/reviews/7' }]),
    withElements('an-element-that-goes-leaves-the-focus-on-the-part', noted(['Ada', 'Ben']), noteFields(0, 1), {
      elementsIn: [[0, 'note', 'f1']], focusOn: 'part',
    }, [...typeInTheSecond, {
      do: 'set', properties: { keys: ['a', 'b'] }, columns: {}, elements: noteFields(0, 1).slice(0, 1),
    }], { keys: ['a', 'b'] }),
    withElements('an-element-with-nothing-to-say-is-missing', [names(['Ada']), column('trend', 'Trend', [null])], [
      el('d', 'drawing', {}, ['trend', 0]),
    ], { elementsIn: [[0, 'trend', 'd']], whyNot: ['none'], warned: true }),
    withElements('a-decoration-needs-no-words', [names(['Ada']), column('mark', 'Mark', [null])], [
      el('d', 'drawing', { decoration: true }, ['mark', 0]),
    ], { elementsIn: [[0, 'mark', 'd']], whyNot: [], warned: false }),
    withElements('an-image-with-an-empty-alt-is-decoration', [names(['Ada']), column('mark', 'Mark', [null])], [
      el('i', 'image', {}, ['mark', 0]),
    ], { elementsIn: [[0, 'mark', 'i']], whyNot: [], warned: false }),
    withElements('a-given-reason-stands-beside-a-decoration', [
      names(['Ada']), column('mark', 'Mark', [null], { absences: [unknown] }),
    ], [el('d', 'drawing', { decoration: true }, ['mark', 0])], {
      elementsIn: [[0, 'mark', 'd']], whyNot: ['unknown'], reasonsSaid: ['unknown'], warned: false,
    }),
    withElements('what-names-a-row-is-no-decoration', [column('name', 'Name', [null]), column('owner', 'Owner', ['night shift'])], [
      el('d', 'drawing', { decoration: true }, ['name', 0]),
    ], { whyNot: ['none'], warned: true }),

    // A tone belongs to its cell (RT-12): a hidden name takes it from no other cell, and keeps none of its own (RV-2).
    table('tones/a-hidden-name-has-no-tone-and-takes-none-from-other-cells', [
      names([null, null, 'Cy'], { absences: [hidden, unknown, null], tones: ['info', 'neutral', 'success'] }),
      column('open', 'Open', [12, 40, 7], { tones: ['error', 'warning', 'success'] }, { format: 'number' }),
    ], {
      cellTones: [[null, 'error'], [null, 'warning'], ['success', 'success']],
      cellLooksToned: [[false, true], [false, true], [true, true]],
      toneSaid: [null, null, 'success'], nowhere: ['info'],
    }),
  ],
};
