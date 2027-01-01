/**
 * Behavioral conformance vectors for the state of the data (DS-1 to DS-8).
 * Steps and keys: `data-state-harness-contract.md`.
 */
import type { ConformanceStep, ConformanceVectorSuite } from './schema.js';

const contract = '@webeverything/data-state';

type Attributes = Record<string, string | boolean | null>;
type Line = { id: string; attributes: Attributes; inside?: string };
type Thing = { id: string; kind: 'table' | 'panel' | 'group' | 'text'; description?: string };
type Page = { lang?: string; zone?: string; things?: Thing[]; room?: 'narrow'; script?: 'not run'; redrawAtLate?: number };

/** The page's clock at the start of every case. */
const start = Date.parse('2026-12-30T12:00:00Z');
/** The moment that lies `seconds` before the start of the case. */
const before = (seconds: number) => new Date(start - seconds * 1000).toISOString().replace('.000Z', 'Z');

const line = (attributes: Attributes, id = 'one', inside?: string): Line => (
  { id, attributes, ...(inside === undefined ? {} : { inside }) });
const render = (lines: Line[], page: Page = {}): ConformanceStep => (
  { do: 'render', part: 'data-state', lines, ...page });
/** One line. */
const solo = (attributes: Attributes, page: Page = {}) => render([line(attributes)], page);
const table: Thing = { id: 'orders', kind: 'table' };
const panel: Thing = { id: 'totals', kind: 'panel' };

const change = (attributes: Attributes, on = 'one'): ConformanceStep => ({ do: 'change', on, attributes });
const pass = (ms: number): ConformanceStep => ({ do: 'pass', ms });
const together = (...steps: ConformanceStep[]): ConformanceStep => ({ do: 'together', steps });
const background: ConformanceStep = { do: 'background' };
const back: ConformanceStep = { do: 'return' };
const language = (to: string): ConformanceStep => ({ do: 'language', to });
const redraw = (on: string): ConformanceStep => ({ do: 'redraw', on });
const add = (thing: Thing): ConformanceStep => ({ do: 'add', thing });
const read = (...of: string[]): ConformanceStep => ({ do: 'read', of });
/** The page sets the property `state` to no value. */
const unset = (value: 'null' | 'undefined'): ConformanceStep => ({ do: 'set', on: 'one', property: 'state', value });
/** The page sets the property `used` or `of` of a line to no value. */
const noCount = (name: 'used' | 'of', value: 'null' | 'undefined', on = 'one'): ConformanceStep => (
  { do: 'set', on, property: name, value });
/** A moment that lies `seconds` after the start of the case. */
const after = (seconds: number) => before(-seconds);
/** The page sets a property of the line. */
const property = (name: string, to: string | number | boolean): ConformanceStep => (
  { do: 'set', on: 'one', property: name, to });

/* The part's own words, as codes. A driver turns them into the words of the implementation. */
const own = (word: string) => ({ own: word });
const count = (used: number, of: number) => ({ own: 'count', used, of });
const asOf = (n: number, unit: string) => ({ own: 'as-of', ago: { n, unit } });
const asOfNow = { own: 'as-of', ago: 'now' };
const heard = (n: number, unit: string) => ({ own: 'heard', ago: { n, unit } });
const brief = (word: string) => ({ own: 'short', word });
/** Words of the page, as they are. */
const page = (words: string) => ({ page: words });
const late = own('late');
const unread = own('unread');
const part = own('part');
const unknown = own('age-unknown');
/** The exact time of a moment: the time alone, with the day, or with the day and the year. */
const exact = (at: string, shown: 'time' | 'day' | 'year' = 'time') => ({ own: 'exact', at, shown });
const by = (words: unknown[], id = 'one') => ({ line: id, words });
const described = (...things: [string, ...unknown[]][]) => things.map(([id, ...parts]) => ({ id, by: parts }));
const event = (id = 'one') => ({ line: id, detail: null, bubbles: true });

const one = (id: string, steps: ConformanceStep[], expect: Record<string, unknown>) => {
  const deep = Object.keys(expect).filter((k) => typeof expect[k] === 'object' && expect[k] !== null);
  return {
    id: `data-state/line/${id}`,
    contract,
    steps,
    expect: { ...expect, matchers: Object.fromEntries(deep.map((k) => [k, 'deep-equal' as const])) },
    observeVia: Object.keys(expect),
  };
};

const why = 'Some records stay on your computer';
/** The page's words for what is counted. */
const what = 'logs read';
const unsettled = own('unsettled');
/** One line that describes the table, and what the table is then described by. */
const onTable = (attributes: Attributes, more: Page = {}) => solo({ ...attributes, for: 'orders' }, { things: [table], ...more });
const describes = (...words: unknown[]) => described(['orders', by(words)]);
const describesFirst = (...words: unknown[]) => described(['orders', by(words, 's0')]);
/** A line for each of the seven states, each with the tone and the page's sentence. */
const states = ['whole', 'part', 'unsettled', 'empty', 'unread', 'withheld', 'reading'];
const everyState = (tone: string) => render(
  states.map((state, i) => line({ state, tone, why, ...(state === 'part' ? { used: '3', of: '9' } : {}), ...(i === 0 ? { for: 'orders' } : {}) }, `s${i}`)),
  { things: [table] },
);
const everySeen = [
  [page(why)], [count(3, 9), page(why)], [unsettled, page(why)], [own('empty'), page(why)], [unread, page(why)],
  [own('withheld'), page(why)], [own('reading'), page(why)],
];
const longWord = 'Pneumonoultramicroscopicsilicovolcanoconiosisandthensomemorelettersthatneverbreakanywhere';
const longWhy = `${'Some of these records stay on your computer and are not sent here. '.repeat(4)}${longWord}`;
const ids = Array.from({ length: 20 }, (_, i) => `n${String(i + 1).padStart(2, '0')}`);

/** A line that is fresh for two more seconds: its age is 298 s and its limit 300 s. */
const nearly = (more: Attributes = {}) => solo({ 'as-of': before(298), 'late-after': '300', ...more });
/** A line that is late from the start: its age is 420 s and its limit 300 s. */
const old = (more: Attributes = {}) => solo({ 'as-of': before(420), 'late-after': '300', ...more });
const counts = (more: Attributes, page: Page = {}) => solo({ state: 'part', ...more }, page);
/** Three lines, one for each word that never warns. */
const calm = render([
  line({ state: 'withheld' }), line({ state: 'reading' }, 'two'), line({ state: 'empty' }, 'three'),
]);

export const dataStateSuite: ConformanceVectorSuite = {
  standard: 'data-state',
  contract,
  vectors: [
    // DS-1 What is there.
    one('whole-says-nothing', [solo({ state: 'whole' })], { seen: [[]], takesRoom: [false], warned: false }),
    one('no-state-is-whole', [solo({ 'as-of': before(242) })], { seen: [[asOf(4, 'minute')]], warned: false }),
    one('part-says-how-many', [counts({ used: '18', of: '36' })], {
      seen: [[count(18, 36)]], takesRoom: [true], warned: false,
    }),
    one('empty-says-that-there-is-nothing', [solo({ state: 'empty' })], { seen: [[own('empty')]], digits: [''], warned: false }),
    one('unread-says-that-it-could-not-be-read', [solo({ state: 'unread' })], { seen: [[unread]], warned: false }),
    one('withheld-says-that-it-is-not-given', [solo({ state: 'withheld' })], { seen: [[own('withheld')]], warned: false }),
    one('reading-says-that-it-is-being-read', [solo({ state: 'reading' })], { seen: [[own('reading')]], warned: false }),
    one('an-unknown-word-is-unread', [solo({ state: 'ready' })], { seen: [[unread]], warned: true }),
    one('four-words-that-are-never-alike', [render([
      line({ state: 'empty' }), line({ state: 'unread' }, 'two'), line({ state: 'withheld' }, 'three'),
      line({ state: 'reading' }, 'four'),
    ])], {
      seen: [[own('empty')], [unread], [own('withheld')], [own('reading')]], alike: [], digits: ['', '', '', ''],
    }),
    one('part-without-counts', [counts({})], { seen: [[part]], warned: true }),
    one('part-with-used-alone', [counts({ used: '18' })], { seen: [[part]], digits: [''], warned: true }),
    one('part-with-of-alone', [counts({ of: '36' })], { seen: [[part]], digits: [''], warned: true }),
    one('part-with-a-count-that-is-no-number', [counts({ used: 'many', of: '36' })], { seen: [[part]], warned: true }),
    one('part-with-a-count-that-is-not-whole', [counts({ used: '1.5', of: '36' })], { seen: [[part]], warned: true }),
    one('part-with-a-count-below-nothing', [counts({ used: '-1', of: '36' })], { seen: [[part]], warned: true }),
    one('part-with-more-used-than-there-are', [counts({ used: '40', of: '36' })], { seen: [[part]], warned: true }),
    one('part-with-all-of-them', [counts({ used: '36', of: '36' })], { seen: [[count(36, 36)]], warned: false }),
    one('part-with-none-used', [counts({ used: '0', of: '36' })], { seen: [[count(0, 36)]], warned: false }),
    one('counts-belong-to-part-alone', [solo({ state: 'empty', used: '18', of: '36' })], {
      seen: [[own('empty')]], digits: [''],
    }),
    one('counts-that-change', [
      counts({ used: '18', of: '36' }), read('seen'), change({ used: '20' }), read('seen'), change({ used: null }),
    ], { readings: [{ seen: [[count(18, 36)]] }, { seen: [[count(20, 36)]] }], seen: [[part]], warned: true }),
    one('a-state-that-changes', [
      solo({ state: 'reading' }), read('seen'), change({ state: 'unread' }), read('seen'), change({ state: 'empty' }),
      read('seen'), change({ state: 'withheld' }), read('seen'), change({ state: 'part', used: '2', of: '3' }),
      read('seen'), change({ state: 'whole', used: null, of: null }),
    ], {
      readings: [
        { seen: [[own('reading')]] }, { seen: [[unread]] }, { seen: [[own('empty')]] }, { seen: [[own('withheld')]] },
        { seen: [[count(2, 3)]] },
      ],
      seen: [[]], takesRoom: [false], warned: false,
    }),
    one('a-state-taken-away-is-whole', [solo({ state: 'unread' }), read('seen'), change({ state: null })], {
      readings: [{ seen: [[unread]] }], seen: [[]], takesRoom: [false],
    }),
    one('the-words-in-german', [render([
      line({ state: 'empty' }), line({ state: 'unread' }, 'two'), line({ state: 'withheld' }, 'three'),
      line({ state: 'reading' }, 'four'), line({ state: 'part' }, 'five'),
      line({ state: 'part', used: '18', of: '36', 'as-of': before(900), 'heard-at': before(750), 'late-after': '600' }, 'six'),
      line({ 'as-of': '' }, 'seven'),
    ], { lang: 'de' })], {
      seen: [
        [own('empty')], [unread], [own('withheld')], [own('reading')], [part],
        [count(18, 36), late, heard(12, 'minute'), asOf(15, 'minute')], [unknown],
      ],
      alike: [],
    }),
    one('the-language-changes', [
      old({ state: 'unread' }), read('seen'), language('de'),
    ], { readings: [{ seen: [[unread, late, asOf(7, 'minute')]] }], seen: [[unread, late, asOf(7, 'minute')]] }),

    one('an-empty-state-is-unread', [solo({ state: '' })], { seen: [[unread]], warned: true }),
    one('an-empty-state-with-counts-is-unread', [solo({ state: '', used: '18', of: '36' })], {
      seen: [[unread]], digits: [''],
    }),
    one('the-property-set-to-null-is-unread', [solo({}), read('seen', 'warned'), unset('null')], {
      readings: [{ seen: [[]], warned: false }], seen: [[unread]], warned: true,
    }),
    one('the-property-set-to-undefined-is-unread', [solo({ state: 'whole' }), read('seen'), unset('undefined')], {
      readings: [{ seen: [[]] }], seen: [[unread]], warned: true,
    }),
    one('used-without-a-state-is-part', [solo({ used: '18' })], { seen: [[part]], warned: true }),
    one('of-without-a-state-is-part', [solo({ of: '36' })], { seen: [[part]], warned: true }),
    one('counts-without-a-state-are-part', [solo({ used: '18', of: '36' })], { seen: [[count(18, 36)]], warned: false }),
    one('whole-with-fewer-used-is-part', [solo({ state: 'whole', used: '18', of: '36' })], {
      seen: [[count(18, 36)]], told: [[count(18, 36)]], takesRoom: [true], tone: ['neutral'], warned: true,
      contradictions: 1,
    }),
    one('whole-again-when-the-counts-agree', [
      solo({ state: 'whole', used: '18', of: '36' }), pass(60000), change({ used: '19' }), read('seen', 'contradictions'),
      change({ used: '36' }), read('seen', 'contradictions'), change({ used: '20' }),
    ], {
      readings: [{ seen: [[count(19, 36)]], contradictions: 1 }, { seen: [[]], contradictions: 1 }],
      seen: [[count(20, 36)]], contradictions: 2,
    }),
    one('whole-with-all-of-them-used-tells-nothing', [solo({ state: 'whole', used: '36', of: '36' })], {
      seen: [[]], warned: false,
    }),
    one('whole-with-more-used-than-there-are-stays-whole', [solo({ state: 'whole', used: '40', of: '36' })], {
      seen: [[]], warned: true,
    }),
    one('whole-with-one-count-alone-tells-nothing', [
      render([line({ state: 'whole', used: '18' }), line({ state: 'whole', of: '36' }, 'two')]),
    ], { seen: [[], []], warned: false }),
    one('whole-with-a-count-that-cannot-be-read-stays-whole', [solo({ state: 'whole', used: 'many', of: '36' })], {
      seen: [[]], warned: true,
    }),
    one('whole-taken-away-from-counts-is-part', [
      solo({ state: 'whole', used: '36', of: '36' }), read('seen'), change({ state: null }),
    ], { readings: [{ seen: [[]] }], seen: [[count(36, 36)]] }),

    // DS-2 How old.
    one('the-age-is-said', [solo({ 'as-of': before(242) })], {
      seen: [[asOf(4, 'minute')]], takesRoom: [true], warned: false,
    }),
    one('the-age-is-cut-not-rounded', [solo({ 'as-of': before(7140) })], { seen: [[asOf(1, 'hour')]] }),
    one('under-a-minute-is-now', [solo({ 'as-of': before(40) })], { seen: [[asOfNow]] }),
    one('the-age-counts-on', [solo({ 'as-of': before(242) }), read('seen'), pass(60000)], {
      readings: [{ seen: [[asOf(4, 'minute')]] }], seen: [[asOf(5, 'minute')]],
    }),
    one('without-as-of-nothing-of-the-age', [counts({ used: '18', of: '36' }), pass(600000)], {
      seen: [[count(18, 36)]], events: [], warned: false,
    }),
    one('as-of-taken-away', [old(), read('seen'), change({ 'as-of': null })], {
      readings: [{ seen: [[late, asOf(7, 'minute')]] }], seen: [[unknown]], tone: ['warning'], warned: true,
    }),
    one('as-of-taken-away-without-a-limit', [solo({ 'as-of': before(242) }), read('seen'), change({ 'as-of': null })], {
      readings: [{ seen: [[asOf(4, 'minute')]] }], seen: [[]], takesRoom: [false], warned: false,
    }),
    // The forms of a moment that RE-1 of the Relative Time takes.
    one('a-blank-for-the-t-and-an-offset-without-a-colon', [
      solo({ 'as-of': '2026-12-30 11:00:00Z', 'heard-at': '2026-12-30T17:28:00+0530', 'late-after': '60' }),
    ], { seen: [[late, heard(2, 'minute'), asOf(1, 'hour')]], warned: false }),
    one('small-letters-are-no-moment', [solo({ 'as-of': '2026-12-30t11:00:00z' })], {
      seen: [[unknown]], tone: ['warning'], warned: true,
    }),
    one('a-time-without-a-zone-is-no-moment', [solo({ 'as-of': '2026-12-30T11:00:00', 'late-after': '300' })], {
      seen: [[unknown]], tone: ['warning'], events: [], warned: true,
    }),
    one('a-day-alone-is-no-moment', [solo({ state: 'unread', 'as-of': '2026-12-29' })], {
      seen: [[unread, unknown]], digits: [''], warned: true,
    }),
    // A day or a time that does not exist is no moment, also where the platform would roll it over (RE-1).
    one('a-day-that-does-not-exist-is-no-moment', [solo({ 'as-of': '2026-02-30T11:00:00Z', 'late-after': '300' })], {
      seen: [[unknown]], tone: ['warning'], events: [], warned: true,
    }),
    one('a-29th-of-february-of-a-leap-year-is-a-moment', [
      solo({ 'as-of': '2024-02-29T11:00:00Z', from: '2024-02-29T12:00:00Z' }),
    ], { seen: [[asOf(1, 'hour')]], tone: ['neutral'], warned: false }),
    one('a-month-that-does-not-exist-is-no-moment', [solo({ 'as-of': '2025-13-01T11:00:00Z' })], {
      seen: [[unknown]], tone: ['warning'], warned: true,
    }),
    one('a-minute-or-an-offset-that-does-not-exist-is-no-moment', [render([
      line({ 'as-of': '2026-12-30T10:60:00Z' }), line({ 'as-of': '2026-12-29T10:00:00+24:00' }, 'two'),
    ])], { seen: [[unknown], [unknown]], tone: ['warning', 'warning'], warned: true }),
    one('a-heard-at-at-a-time-that-does-not-exist', [
      solo({ 'as-of': before(7300), 'heard-at': '2026-12-30T11:60:00Z', 'late-after': '600' }),
    ], { seen: [[late, asOf(2, 'hour')]], events: [event()], warned: true }),

    one('an-empty-as-of', [solo({ 'as-of': '' })], {
      seen: [[unknown]], tone: ['warning'], toneWithoutColour: ['warning'], warned: true,
    }),
    one('an-as-of-a-minute-ahead-is-now', [solo({ 'as-of': after(60) })], {
      seen: [[asOfNow]], tone: ['neutral'], warned: false,
    }),
    one('an-as-of-more-than-a-minute-ahead', [solo({ 'as-of': after(61) })], {
      seen: [[unknown]], tone: ['warning'], toneWithoutColour: ['warning'], warned: true,
    }),
    one('an-as-of-a-minute-after-from-is-now', [solo({ 'as-of': before(7140), from: before(7200) })], {
      seen: [[asOfNow]], warned: false,
    }),
    one('an-as-of-more-than-a-minute-after-from', [solo({ 'as-of': before(7139), from: before(7200) })], {
      seen: [[unknown]], tone: ['warning'], warned: true,
    }),
    one('an-as-of-ahead-gets-known-by-itself', [solo({ 'as-of': after(90) }), read('seen', 'tone'), pass(32000)], {
      readings: [{ seen: [[unknown]], tone: ['warning'] }], seen: [[asOfNow]], tone: ['neutral'],
    }),
    one('a-good-as-of-ends-the-unknown-age', [
      solo({ 'as-of': '' }), read('seen', 'tone'), change({ 'as-of': before(242) }),
    ], { readings: [{ seen: [[unknown]], tone: ['warning'] }], seen: [[asOf(4, 'minute')]], tone: ['neutral'] }),
    one('a-late-limit-without-a-moment', [solo({ 'late-after': '300' })], {
      seen: [[unknown]], tone: ['warning'], events: [], warned: true,
    }),
    one('a-very-late-limit-without-a-moment', [solo({ 'very-late-after': '300' })], {
      seen: [[unknown]], tone: ['warning'],
    }),
    one('a-limit-without-a-moment-beside-part', [counts({ used: '18', of: '36', 'late-after': '300' })], {
      seen: [[count(18, 36), unknown]], tone: ['warning'], warned: true,
    }),
    one('a-limit-without-a-moment-beside-empty', [solo({ state: 'empty', 'late-after': '300' })], {
      seen: [[own('empty'), unknown]], warned: true,
    }),
    one('no-age-is-asked-of-unread-reading-or-withheld', [render([
      line({ state: 'unread', 'late-after': '300' }), line({ state: 'reading', 'late-after': '300' }, 'two'),
      line({ state: 'withheld', 'late-after': '300' }, 'three'),
    ])], { seen: [[unread], [own('reading')], [own('withheld')]], warned: false }),
    one('an-unreadable-limit-without-a-moment-says-age-not-known', [solo({ 'late-after': 'soon' })], {
      seen: [[unknown]], tone: ['warning'], warned: true,
    }),
    one('an-unreadable-very-late-limit-without-a-moment', [solo({ 'very-late-after': '1h', short: true })], {
      seen: [[unknown]], tone: ['warning'], told: [[unknown]],
    }),
    one('an-unreadable-limit-without-a-moment-beside-part', [
      counts({ used: '18', of: '36', 'late-after': '10m', short: true }),
    ], { seen: [[count(18, 36), unknown]], tone: ['warning'], told: [[count(18, 36), unknown]], warned: true }),
    one('an-unreadable-limit-without-a-moment-beside-empty', [solo({ state: 'empty', 'late-after': '10m' })], {
      seen: [[own('empty'), unknown]], tone: ['warning'],
    }),
    one('a-source-heard-of-cannot-be-judged-by-an-unreadable-limit', [
      render([
        line({ 'heard-at': before(62), 'late-after': '10m' }),
        line({ 'heard-at': before(62), 'late-after': '10m', short: true }, 'two'),
      ]),
    ], { seen: [[unknown], [unknown]], tone: ['warning', 'warning'], warned: true }),
    one('an-unreadable-limit-asks-no-age-of-unread-reading-or-withheld', [render([
      line({ state: 'unread', 'late-after': '10m' }), line({ state: 'reading', 'late-after': '10m' }, 'two'),
      line({ state: 'withheld', 'late-after': '10m' }, 'three'),
    ])], { seen: [[unread], [own('reading')], [own('withheld')]], warned: true }),
    one('an-unreadable-limit-leaves-the-whole-line-as-it-is', [solo({ 'as-of': before(242), 'late-after': '10m' })], {
      seen: [[asOf(4, 'minute')]], tone: ['neutral'], events: [], warned: true,
    }),
    one('the-short-form-says-the-age-at-an-unreadable-limit', [
      counts({ used: '18', of: '36', 'as-of': before(259260), 'late-after': '10m', short: true }),
    ], {
      seen: [[count(18, 36), asOf(3, 'day')]], tone: ['neutral'], mark: [1], told: [[count(18, 36), asOf(3, 'day')]],
      warned: true,
    }),
    one('the-short-form-says-the-age-alone-with-whole', [
      solo({ 'as-of': before(242), 'very-late-after': '1h', short: true }),
    ], { seen: [[asOf(4, 'minute')]], tone: ['neutral'], mark: [1], warned: true }),
    one('the-short-form-says-the-age-behind-unread', [
      solo({ state: 'unread', 'as-of': before(242), 'late-after': '10m', 'very-late-after': '1h', short: true }),
    ], { seen: [[brief('unread'), asOf(4, 'minute')]], told: [[unread, asOf(4, 'minute')]] }),
    one('a-readable-very-late-limit-counts-alone', [
      counts({ used: '18', of: '36', 'as-of': before(242), 'late-after': '10m', 'very-late-after': '600', short: true }),
    ], { seen: [[count(18, 36)]], warned: true }),
    one('a-readable-late-limit-counts-alone', [
      counts({ used: '18', of: '36', 'as-of': before(242), 'late-after': '600', 'very-late-after': '1h', short: true }),
    ], { seen: [[count(18, 36)]], warned: true }),
    one('a-readable-limit-of-two-is-met-by-heard-at', [
      solo({ 'heard-at': before(62), 'late-after': '600', 'very-late-after': '1h' }),
    ], { seen: [[]], tone: ['neutral'], warned: true }),
    one('a-limit-that-can-be-read-again-ends-the-age-in-the-short-form', [
      counts({ used: '18', of: '36', 'as-of': before(242), 'late-after': '10m', short: true }), read('seen'),
      change({ 'late-after': '600' }),
    ], { readings: [{ seen: [[count(18, 36), asOf(4, 'minute')]] }], seen: [[count(18, 36)]] }),
    one('a-limit-taken-away-ends-the-age-in-the-short-form', [
      counts({ used: '18', of: '36', 'as-of': before(242), 'late-after': '10m', short: true }), read('seen'),
      change({ 'late-after': null }),
    ], { readings: [{ seen: [[count(18, 36), asOf(4, 'minute')]] }], seen: [[count(18, 36)]] }),
    one('the-age-in-the-short-form-counts-on', [
      solo({ 'as-of': before(242), 'late-after': '10m', short: true }), read('seen'), pass(60000),
    ], { readings: [{ seen: [[asOf(4, 'minute')]] }], seen: [[asOf(5, 'minute')]] }),
    one('a-heard-at-a-minute-ahead-counts', [
      solo({ 'as-of': before(7300), 'heard-at': after(60), 'late-after': '600' }),
    ], { seen: [[asOf(2, 'hour')]], events: [], warned: false }),
    one('a-heard-at-more-than-a-minute-ahead', [
      solo({ 'as-of': before(7300), 'heard-at': after(61), 'late-after': '600' }),
    ], { seen: [[late, asOf(2, 'hour')]], events: [event()], warned: true }),
    one('a-heard-at-ahead-is-told-while-fresh', [
      solo({ 'as-of': before(62), 'heard-at': after(61), 'late-after': '600' }),
    ], { seen: [[asOf(1, 'minute')]], events: [], warned: true }),
    one('a-heard-at-a-minute-after-from-counts', [
      solo({ 'as-of': before(7900), 'heard-at': before(7140), from: before(7200), 'late-after': '600' }),
    ], { seen: [[asOf(11, 'minute')]], warned: false }),
    one('a-heard-at-more-than-a-minute-after-from', [
      solo({ 'as-of': before(7900), 'heard-at': before(7139), from: before(7200), 'late-after': '600' }),
    ], { seen: [[late, asOf(11, 'minute')]], warned: true }),
    one('a-heard-at-ahead-counts-by-itself-later', [
      solo({ 'as-of': before(7300), 'heard-at': after(90), 'late-after': '600' }), read('seen'), pass(32000),
    ], { readings: [{ seen: [[late, asOf(2, 'hour')]] }], seen: [[asOf(2, 'hour')]] }),
    one('a-heard-at-ahead-is-no-moment-to-judge-by', [solo({ 'heard-at': after(61), 'late-after': '600' })], {
      seen: [[unknown]], warned: true,
    }),
    one('a-new-as-of-with-an-old-heard-at-is-not-late', [
      solo({ 'as-of': before(62), 'heard-at': before(3600), 'late-after': '600' }),
    ], { seen: [[asOf(1, 'minute')]], events: [] }),
    one('late-with-a-later-as-of-says-no-last-heard', [
      solo({ 'as-of': before(750), 'heard-at': before(3600), 'late-after': '600' }),
    ], { seen: [[late, asOf(12, 'minute')]], events: [event()] }),
    one('two-moments-that-are-the-same', [
      solo({ 'as-of': before(750), 'heard-at': before(750), 'late-after': '600' }),
    ], { seen: [[late, asOf(12, 'minute')]] }),
    one('an-unknown-as-of-is-judged-by-heard-at', [
      solo({ 'as-of': '', 'heard-at': before(750), 'late-after': '600' }),
    ], { seen: [[late, heard(12, 'minute'), unknown]], tone: ['warning'], events: [event()], warned: true }),
    one('an-unknown-as-of-with-a-fresh-heard-at', [
      solo({ 'as-of': after(61), 'heard-at': before(62), 'late-after': '600' }),
    ], { seen: [[unknown]], events: [] }),
    one('an-unknown-as-of-gets-late-by-heard-at', [
      solo({ 'as-of': '', 'heard-at': before(598), 'late-after': '600' }), read('seen'), pass(3000),
    ], { readings: [{ seen: [[unknown]] }], seen: [[late, heard(10, 'minute'), unknown]], events: [event()] }),

    one('just-before-the-limit-it-is-fresh', [nearly()], {
      seen: [[asOf(4, 'minute')]], tone: ['neutral'], events: [],
    }),
    one('at-the-limit-it-is-late-by-itself', [nearly(), read('seen'), pass(3000)], {
      readings: [{ seen: [[asOf(4, 'minute')]] }], seen: [[late, asOf(5, 'minute')]], tone: ['neutral'],
    }),
    one('very-late-warns', [
      solo({ 'as-of': before(898), 'late-after': '300', 'very-late-after': '900' }), read('seen', 'tone', 'toneWithoutColour'),
      pass(3000),
    ], {
      readings: [{ seen: [[late, asOf(14, 'minute')]], tone: ['neutral'], toneWithoutColour: ['neutral'] }],
      seen: [[late, asOf(15, 'minute')]], tone: ['warning'], toneWithoutColour: ['warning'], warned: false,
    }),
    one('a-new-as-of-ends-it', [
      old({ 'very-late-after': '400' }), read('seen', 'tone'), change({ 'as-of': before(62) }),
    ], {
      readings: [{ seen: [[late, asOf(7, 'minute')]], tone: ['warning'] }], seen: [[asOf(1, 'minute')]], tone: ['neutral'],
    }),
    one('a-source-heard-of-late-is-not-late', [
      solo({ 'as-of': before(10900), 'heard-at': before(62), 'late-after': '600' }),
    ], { seen: [[asOf(3, 'hour')]], tone: ['neutral'], events: [] }),
    one('a-source-not-heard-of-says-both', [
      solo({ 'as-of': before(10900), 'heard-at': before(750), 'late-after': '600' }),
    ], { seen: [[late, heard(12, 'minute'), asOf(3, 'hour')]], events: [event()] }),
    one('a-quiet-source-gets-late-by-itself', [
      solo({ 'as-of': before(10900), 'heard-at': before(598), 'late-after': '600' }), read('seen'), pass(3000),
    ], {
      readings: [{ seen: [[asOf(3, 'hour')]] }], seen: [[late, heard(10, 'minute'), asOf(3, 'hour')]], events: [event()],
    }),
    one('a-sign-of-life-ends-it', [
      solo({ 'as-of': before(10900), 'heard-at': before(750), 'late-after': '600' }), read('seen'),
      change({ 'heard-at': before(5) }),
    ], { readings: [{ seen: [[late, heard(12, 'minute'), asOf(3, 'hour')]] }], seen: [[asOf(3, 'hour')]] }),
    one('heard-of-with-no-as-of', [
      solo({ 'heard-at': before(598), 'late-after': '600' }), read('seen'), pass(3000),
    ], { readings: [{ seen: [[]] }], seen: [[late, heard(10, 'minute')]], events: [event()], warned: false }),
    one('from-makes-age-and-lateness-stand-still', [
      solo({ 'as-of': before(7450), from: before(7200), 'late-after': '300' }), read('seen'), pass(3600000),
    ], { readings: [{ seen: [[asOf(4, 'minute')]] }], seen: [[asOf(4, 'minute')]], events: [], warned: false }),
    one('late-as-seen-from-another-time', [
      solo({ 'as-of': before(7900), from: before(7200), 'late-after': '600' }), pass(3600000),
    ], { seen: [[late, asOf(11, 'minute')]], events: [] }),
    one('from-taken-away', [
      solo({ 'as-of': before(7450), from: before(7200), 'late-after': '300' }), read('seen'), change({ from: null }),
    ], { readings: [{ seen: [[asOf(4, 'minute')]] }], seen: [[late, asOf(2, 'hour')]], events: [event()] }),
    one('very-late-after-alone', [
      solo({ 'as-of': before(298), 'very-late-after': '300' }), read('seen', 'tone'), pass(3000),
    ], {
      readings: [{ seen: [[asOf(4, 'minute')]], tone: ['neutral'] }], seen: [[late, asOf(5, 'minute')]],
      tone: ['warning'], warned: true,
    }),
    one('very-late-after-smaller-than-late-after', [
      solo({ 'as-of': before(298), 'late-after': '900', 'very-late-after': '300' }), read('seen', 'tone'), pass(3000),
    ], {
      readings: [{ seen: [[asOf(4, 'minute')]], tone: ['neutral'] }], seen: [[late, asOf(5, 'minute')]],
      tone: ['warning'], warned: true,
    }),
    one('a-heard-at-that-is-no-moment', [
      solo({ 'as-of': before(7300), 'heard-at': '2026-12-30T11:59:00', 'late-after': '600' }),
    ], { seen: [[late, asOf(2, 'hour')]], events: [event()], warned: true }),
    one('a-from-that-is-no-moment', [old({ from: '2026-12-30' })], {
      seen: [[late, asOf(7, 'minute')]], events: [event()], warned: true,
    }),
    one('a-limit-that-is-no-number', [
      solo({ 'as-of': before(7300), 'late-after': 'soon' }),
    ], { seen: [[asOf(2, 'hour')]], events: [], warned: true }),
    one('a-very-late-limit-that-is-no-number', [old({ 'very-late-after': 'later' })], {
      seen: [[late, asOf(7, 'minute')]], tone: ['neutral'], warned: true,
    }),

    // DS-3 Both at once.
    one('late-and-part', [old({ state: 'part', used: '18', of: '36' })], {
      seen: [[count(18, 36), late, asOf(7, 'minute')]],
    }),
    one('late-and-unread', [old({ state: 'unread' })], { seen: [[unread, late, asOf(7, 'minute')]] }),
    one('late-and-empty', [old({ state: 'empty' })], { seen: [[own('empty'), late, asOf(7, 'minute')]] }),
    one('unread-with-older-data', [solo({ state: 'unread', 'as-of': before(7300) })], {
      seen: [[unread, asOf(2, 'hour')]], digits: ['2'], warned: false,
    }),

    // DS-4 Why.
    one('why-stands-after-the-words', [counts({ used: '18', of: '36', why, 'as-of': before(242) })], {
      seen: [[count(18, 36), asOf(4, 'minute'), page(why)]],
    }),
    one('why-is-text', [solo({ state: 'unread', why: '<b>Offline</b>' }), read('seen', 'noElement'), change({ why: '<i>Back</i>' })], {
      readings: [{ seen: [[unread, page('<b>Offline</b>')]], noElement: ['b', 'i'] }],
      seen: [[unread, page('<i>Back</i>')]], noElement: ['b', 'i'],
    }),
    one('why-alone-with-whole', [solo({ why })], { seen: [[page(why)]], takesRoom: [true], warned: false }),
    one('why-taken-away', [solo({ state: 'withheld', why }), read('seen'), change({ why: null })], {
      readings: [{ seen: [[own('withheld'), page(why)]] }], seen: [[own('withheld')]],
    }),

    // DS-5 What it is about.
    one('for-describes-the-thing', [counts({ used: '18', of: '36', for: 'orders' }, { things: [table] })], {
      described: described(['orders', by([count(18, 36)])]), seen: [[count(18, 36)]], warned: false,
    }),
    one('for-describes-each-of-two-things', [
      solo({ state: 'withheld', for: 'orders totals' }, { things: [table, panel] }),
    ], { described: described(['orders', by([own('withheld')])], ['totals', by([own('withheld')])]), warned: false }),
    one('a-description-of-the-page-stays-before', [
      solo({ state: 'unread', for: 'orders' }, { things: [{ ...table, description: 'All orders' }] }),
    ], { described: described(['orders', page('All orders'), by([unread])]) }),
    one('for-taken-away-leaves-the-description-of-the-page', [
      solo({ state: 'unread', for: 'orders' }, { things: [{ ...table, description: 'All orders' }] }),
      read('described'), change({ for: null }),
    ], {
      readings: [{ described: described(['orders', page('All orders'), by([unread])]) }],
      described: described(['orders', page('All orders')]),
    }),
    one('the-description-follows-the-line', [
      solo({ state: 'reading', for: 'orders' }, { things: [table] }), read('described'), change({ state: 'unread' }),
      read('described'), change({ state: 'whole' }),
    ], {
      readings: [
        { described: described(['orders', by([own('reading')])]) }, { described: described(['orders', by([unread])]) },
      ],
      described: described(['orders']),
    }),
    one('two-lines-for-one-thing', [
      render([line({ state: 'unread', for: 'orders' }), line({ state: 'withheld', for: 'orders' }, 'two')], { things: [table] }),
    ], { described: described(['orders', by([unread]), by([own('withheld')], 'two')]) }),
    one('the-first-line-keeps-its-place', [
      render([line({ state: 'reading', for: 'orders' }), line({ state: 'withheld', for: 'orders' }, 'two')], { things: [table] }),
      change({ state: 'unread' }),
    ], { described: described(['orders', by([unread]), by([own('withheld')], 'two')]) }),
    one('the-thing-drawn-anew', [
      solo({ state: 'unread', for: 'orders' }, { things: [table] }), read('described'), redraw('orders'),
    ], {
      readings: [{ described: described(['orders', by([unread])]) }], described: described(['orders', by([unread])]),
      warned: false,
    }),
    one('the-thing-that-comes-later', [
      solo({ state: 'unread', for: 'orders' }), add(table),
    ], { described: described(['orders', by([unread])]) }),
    one('for-names-nothing', [counts({ used: '18', of: '36', for: 'ordres' }, { things: [table] })], {
      described: described(['orders']), seen: [[count(18, 36)]], warned: true,
    }),
    one('for-names-plain-text', [
      counts({ used: '18', of: '36', for: 'note' }, { things: [{ id: 'note', kind: 'text' }] }),
    ], { described: described(['note']), warned: true }),
    one('the-short-form-of-a-count', [counts({ used: '18', of: '36', why, short: true })], {
      seen: [[count(18, 36)]], mark: [1], told: [[count(18, 36), page(why)]],
    }),
    one('the-short-form-of-a-late-figure', [old({ short: true })], {
      seen: [[brief('late')]], mark: [1], told: [[late, asOf(7, 'minute')]],
    }),
    one('the-short-form-of-a-late-count', [old({ state: 'part', used: '18', of: '36', short: true })], {
      seen: [[count(18, 36), brief('late')]], mark: [1], told: [[count(18, 36), late, asOf(7, 'minute')]],
    }),
    one('the-short-form-of-late-and-unread', [old({ state: 'unread', short: true })], {
      seen: [[brief('unread'), brief('late')]], mark: [1], told: [[unread, late, asOf(7, 'minute')]],
    }),
    one('the-short-form-of-an-unknown-age', [solo({ 'as-of': '', short: true })], {
      seen: [[unknown]], mark: [1], told: [[unknown]],
    }),
    one('the-short-form-of-a-count-with-an-unknown-age', [counts({ used: '18', of: '36', 'as-of': '', short: true })], {
      seen: [[count(18, 36), unknown]], mark: [1], told: [[count(18, 36), unknown]],
    }),
    one('the-short-form-of-unread-late-and-unknown', [
      solo({ state: 'unread', 'as-of': '', 'heard-at': before(750), 'late-after': '600', short: true }),
    ], {
      seen: [[brief('unread'), brief('late'), unknown]], mark: [1],
      told: [[unread, late, heard(12, 'minute'), unknown]],
    }),
    one('the-short-form-of-unread', [
      solo({ state: 'unread', why, short: true, for: 'totals' }, { things: [panel] }),
    ], {
      seen: [[brief('unread')]], mark: [1], told: [[unread, page(why)]],
      described: described(['totals', by([unread, page(why)])]),
    }),
    one('the-short-form-taken-away', [counts({ used: '18', of: '36', why, short: true }), read('seen'), change({ short: null })], {
      readings: [{ seen: [[count(18, 36)]] }], seen: [[count(18, 36), page(why)]],
    }),

    // DS-6 In place of a figure.
    one('unread-shows-no-figure', [solo({ state: 'unread', used: '0', of: '36' })], {
      seen: [[unread]], digits: [''], told: [[unread]],
    }),

    // DS-7 Quiet, and the event.
    one('a-change-is-not-said', [
      solo({ state: 'reading' }), change({ state: 'unread' }), change({ state: 'part', used: '1', of: '2' }),
      change({ why }), pass(5000),
    ], { seen: [[count(1, 2), page(why)]], said: [], lineLive: false }),
    one('one-event-at-the-limit-and-no-more', [
      nearly(), read('events'), pass(3000), read('events'), pass(60000), pass(60000), pass(60000),
    ], { readings: [{ events: [] }, { events: [event()] }], events: [event()], said: [], lineLive: false }),
    one('one-event-when-late-from-the-start', [old(), pass(120000)], { events: [event()], said: [] }),
    one('a-setting-that-makes-it-late', [
      solo({ 'as-of': before(62), 'late-after': '300' }), read('events'), change({ 'as-of': before(420) }),
    ], { readings: [{ events: [] }], events: [event()], said: [] }),
    one('a-smaller-limit-makes-it-late', [
      solo({ 'as-of': before(242), 'late-after': '300' }), read('events'), change({ 'late-after': '120' }),
    ], { readings: [{ events: [] }], seen: [[late, asOf(4, 'minute')]], events: [event()] }),
    one('very-late-sends-no-second-event', [
      solo({ 'as-of': before(898), 'late-after': '300', 'very-late-after': '900' }), read('events'), pass(3000),
    ], { readings: [{ events: [event()] }], tone: ['warning'], events: [event()] }),
    one('a-second-event-after-it-was-fresh', [
      old(), change({ 'as-of': before(62) }), read('seen', 'events'), pass(300000),
    ], {
      readings: [{ seen: [[asOf(1, 'minute')]], events: [event()] }], seen: [[late, asOf(6, 'minute')]],
      events: [event(), event()],
    }),
    one('late-while-in-the-background', [
      nearly(), background, pass(60000), back,
    ], { seen: [[late, asOf(5, 'minute')]], events: [event()], said: [] }),
    one('twenty-lines-in-one-turn', [
      render(ids.map((id) => line({ 'as-of': before(62), 'late-after': '300' }, id))), read('events'),
      together(...ids.map((id) => change({ 'as-of': before(420) }, id))), pass(5000),
    ], { readings: [{ events: [] }], events: ids.map((id) => event(id)), said: [], lineLive: false }),
    one('no-event-with-from', [
      solo({ 'as-of': before(7900), from: before(7200), 'late-after': '900' }), change({ 'late-after': '600' }),
      pass(5000),
    ], { seen: [[late, asOf(11, 'minute')]], events: [], said: [] }),

    one('the-event-comes-after-the-change', [
      solo({ 'as-of': before(62), 'late-after': '300' }),
      together(change({ 'as-of': before(420) }), read('events')),
    ], { readings: [{ events: [] }], events: [event()] }),
    one('a-line-drawn-anew-sends-again', [old(), read('events'), redraw('one')], {
      readings: [{ events: [event()] }], events: [event(), event()], said: [],
    }),
    one('a-listener-that-draws-anew-ends', [
      solo({ 'as-of': before(420), 'late-after': '300' }, { redrawAtLate: 3 }), pass(5000),
    ], { events: [event(), event(), event(), event()], apart: [true, true, true] }),

    // DS-8 Shared: tone, long words, without script.
    one('unread-warns', [solo({ state: 'unread' })], {
      seen: [[unread]], tone: ['warning'], toneWithoutColour: ['warning'],
    }),
    one('part-is-neutral', [counts({ used: '18', of: '36' })], { seen: [[count(18, 36)]], tone: ['neutral'] }),
    one('late-and-part-is-neutral', [old({ state: 'part', used: '18', of: '36' })], {
      seen: [[count(18, 36), late, asOf(7, 'minute')]], tone: ['neutral'],
    }),
    one('very-late-warns-also-with-withheld', [old({ state: 'withheld', 'very-late-after': '400' })], {
      seen: [[own('withheld'), late, asOf(7, 'minute')]], tone: ['warning'], toneWithoutColour: ['warning'],
    }),
    one('words-that-never-warn', [calm], {
      seen: [[own('withheld')], [own('reading')], [own('empty')]], tone: ['neutral', 'neutral', 'neutral'],
    }),
    one('long-words', [solo({ state: 'unread', why: longWhy }, { room: 'narrow' })], {
      seen: [[unread, page(longWhy)]], sideways: false, inPlace: true, cutOff: [],
    }),
    one('long-words-in-the-short-form', [solo({ state: 'unread', why: longWhy, short: true }, { room: 'narrow' })], {
      seen: [[brief('unread')]], told: [[unread, page(longWhy)]], sideways: false, inPlace: true,
    }),
    one('without-script-the-words-inside-are-seen', [
      render([line({ state: 'unread', 'as-of': before(420), 'late-after': '300' }, 'one', 'Read at 11:53')], { script: 'not run' }),
      pass(600000),
    ], { seen: [[page('Read at 11:53')]], takesRoom: [true], events: [], warned: false }),

    // DS-1, again: the other count, the other words, and the short form's word for each state.
    one('part-with-a-total-that-is-no-count', [
      render([
        line({ state: 'part', used: '18', of: '36.5' }), line({ state: 'part', used: '18', of: 'many' }, 'two'),
      ]),
    ], { seen: [[part], [part]], warned: true }),
    one('counts-do-not-change-withheld-or-reading', [
      render([
        line({ state: 'withheld', used: '18', of: '36' }), line({ state: 'reading', used: '18', of: '36' }, 'two'),
      ]),
    ], { seen: [[own('withheld')], [own('reading')]], warned: false }),
    one('the-short-form-has-a-word-for-each-state', [
      render([
        line({ state: 'empty', short: true }), line({ state: 'withheld', short: true }, 'two'),
        line({ state: 'reading', short: true }, 'three'), line({ state: 'part', short: true }, 'four'),
        line({ state: 'whole', short: true }, 'five'),
      ]),
    ], {
      seen: [[brief('empty')], [brief('withheld')], [brief('reading')], [brief('part')], []],
      told: [[own('empty')], [own('withheld')], [own('reading')], [part], []],
      mark: [1, 1, 1, 1, 0], takesRoom: [true, true, true, true, false],
    }),

    // DS-2, again: a `from` that is no moment holds nothing still.
    one('with-a-from-that-is-no-moment-the-age-counts-on', [
      solo({ 'as-of': before(242), from: '2026-12-30' }), read('seen'), pass(60000),
    ], { readings: [{ seen: [[asOf(4, 'minute')]] }], seen: [[asOf(5, 'minute')]] }),

    // DS-5 and DS-8, again: what is told follows the line, a group, a `for` that moves, why where it is only told.
    one('what-is-told-follows-the-line', [
      render([
        line({ 'as-of': before(298), 'late-after': '300', for: 'orders' }),
        line({ 'as-of': before(298), 'late-after': '300', short: true }, 'two'),
      ], { things: [table] }),
      read('told', 'described'), pass(3000),
    ], {
      readings: [{
        told: [[asOf(4, 'minute')], [asOf(4, 'minute')]], described: described(['orders', by([asOf(4, 'minute')])]),
      }],
      told: [[late, asOf(5, 'minute')], [late, asOf(5, 'minute')]],
      described: described(['orders', by([late, asOf(5, 'minute')])]),
    }),
    one('why-is-text-where-it-is-only-told', [
      solo({ state: 'unread', why: '<b>Offline</b>', short: true, for: 'orders' }, { things: [table] }),
    ], {
      told: [[unread, page('<b>Offline</b>')]], described: described(['orders', by([unread, page('<b>Offline</b>')])]),
      noElement: ['b', 'i'],
    }),
    one('for-describes-a-group', [
      counts({ used: '18', of: '36', for: 'sales' }, { things: [{ id: 'sales', kind: 'group' }] }),
    ], { described: described(['sales', by([count(18, 36)])]), warned: false }),
    one('for-that-names-another-thing', [
      solo({ state: 'unread', for: 'orders' }, { things: [table, panel] }), read('described'), change({ for: 'totals' }),
    ], {
      readings: [{ described: described(['orders', by([unread])], ['totals']) }],
      described: described(['orders'], ['totals', by([unread])]),
    }),

    // DS-7, again: a sign of life makes it fresh, so it can be late once more.
    one('late-and-fresh-again-in-one-turn', [
      solo({ 'as-of': before(62), 'late-after': '300' }), together(change({ 'as-of': before(420) }), change({ 'as-of': before(5) })),
    ], { seen: [[asOfNow]], events: [] }),
    one('a-sign-of-life-lets-it-be-late-again', [
      solo({ 'as-of': before(10900), 'heard-at': before(750), 'late-after': '600' }), read('events'),
      change({ 'heard-at': before(5) }), pass(600000),
    ], {
      readings: [{ events: [event()] }], seen: [[late, heard(10, 'minute'), asOf(3, 'hour')]], events: [event(), event()],
    }),

    // DS-8, again: with late the stronger tone holds; with script the words inside are not drawn.
    one('late-and-unread-warns', [old({ state: 'unread' })], {
      seen: [[unread, late, asOf(7, 'minute')]], tone: ['warning'], toneWithoutColour: ['warning'],
    }),
    one('with-script-the-words-inside-are-not-seen', [
      render([line({ state: 'unread' }, 'one', 'Read at 11:53')]),
    ], { seen: [[unread]], told: [[unread]] }),

    // DS-1: what is counted. Each case also asks what the described thing gets (DS-5).
    one('what-stands-behind-the-counts', [onTable({ state: 'part', used: '3', of: '9', what })], {
      seen: [[count(3, 9), page(what)]], described: describes(count(3, 9), page(what)), warned: false,
    }),
    one('what-comes-before-late-the-age-and-why', [
      onTable({ state: 'part', used: '3', of: '9', what, why, 'as-of': before(420), 'late-after': '300' }),
    ], {
      seen: [[count(3, 9), page(what), late, asOf(7, 'minute'), page(why)]],
      described: describes(count(3, 9), page(what), late, asOf(7, 'minute'), page(why)),
    }),
    one('what-without-counts-is-not-shown', [onTable({ state: 'part', what })], {
      seen: [[part]], described: describes(part), warned: true,
    }),
    one('what-with-used-alone-is-not-shown', [onTable({ state: 'part', used: '3', what })], {
      seen: [[part]], described: describes(part), warned: true,
    }),
    one('what-says-nothing-in-other-states', [
      render([
        line({ state: 'whole', used: '9', of: '9', what, for: 'orders' }), line({ state: 'empty', used: '3', of: '9', what }, 'two'),
        line({ state: 'unread', used: '3', of: '9', what }, 'three'), line({ state: 'withheld', used: '3', of: '9', what }, 'four'),
        line({ state: 'reading', used: '3', of: '9', what }, 'five'),
      ], { things: [table] }),
    ], {
      seen: [[], [own('empty')], [unread], [own('withheld')], [own('reading')]], described: described(['orders']),
    }),
    one('what-is-text', [onTable({ state: 'part', used: '3', of: '9', what: '<b>logs</b> read' })], {
      seen: [[count(3, 9), page('<b>logs</b> read')]], described: describes(count(3, 9), page('<b>logs</b> read')),
      noElement: ['b', 'i'],
    }),
    one('what-in-the-short-form', [onTable({ state: 'part', used: '3', of: '9', what, why, short: true })], {
      seen: [[count(3, 9), page(what)]], mark: [1], told: [[count(3, 9), page(what), page(why)]],
      described: describes(count(3, 9), page(what), page(why)),
    }),
    one('what-with-whole-and-fewer-used', [onTable({ state: 'whole', used: '3', of: '9', what })], {
      seen: [[count(3, 9), page(what)]], described: describes(count(3, 9), page(what)), warned: true,
    }),
    one('what-taken-away', [
      onTable({ state: 'part', used: '3', of: '9', what }), read('seen', 'described'), change({ what: null }),
    ], {
      readings: [{ seen: [[count(3, 9), page(what)]], described: describes(count(3, 9), page(what)) }],
      seen: [[count(3, 9)]], described: describes(count(3, 9)),
    }),
    one('what-in-german', [onTable({ state: 'part', used: '3', of: '9', what: 'Protokolle gelesen' }, { lang: 'de' })], {
      seen: [[count(3, 9), page('Protokolle gelesen')]], described: describes(count(3, 9), page('Protokolle gelesen')),
    }),

    // DS-1: all there, not yet checked.
    one('unsettled-says-that-it-can-still-change', [onTable({ state: 'unsettled' })], {
      seen: [[unsettled]], described: describes(unsettled), tone: ['neutral'], takesRoom: [true], warned: false,
    }),
    one('unsettled-is-never-alike', [
      render([
        line({ state: 'unsettled', for: 'orders' }), line({ state: 'part' }, 'two'), line({ state: 'reading' }, 'three'),
        line({ state: 'unread' }, 'four'),
      ], { things: [table] }),
    ], {
      seen: [[unsettled], [part], [own('reading')], [unread]], alike: [], described: describes(unsettled),
    }),
    one('unsettled-with-why', [onTable({ state: 'unsettled', why })], {
      seen: [[unsettled, page(why)]], described: describes(unsettled, page(why)), warned: false,
    }),
    one('unsettled-with-equal-counts', [onTable({ state: 'unsettled', used: '9', of: '9', what })], {
      seen: [[unsettled]], digits: [''], described: describes(unsettled), warned: false, contradictions: 0,
    }),
    one('unsettled-with-more-used-than-there-are', [onTable({ state: 'unsettled', used: '10', of: '9' })], {
      seen: [[unsettled]], digits: [''], described: describes(unsettled), warned: true,
    }),
    one('unsettled-with-a-count-that-cannot-be-read', [onTable({ state: 'unsettled', used: 'many', of: '9' })], {
      seen: [[unsettled]], described: describes(unsettled), warned: true,
    }),
    one('unsettled-with-fewer-used-is-part', [onTable({ state: 'unsettled', used: '3', of: '9', what })], {
      seen: [[count(3, 9), page(what)]], described: describes(count(3, 9), page(what)), tone: ['neutral'],
      warned: true, contradictions: 1,
    }),
    one('unsettled-again-when-the-counts-agree', [
      onTable({ state: 'unsettled', used: '3', of: '9' }), read('seen', 'contradictions'), change({ used: '9' }),
    ], {
      readings: [{ seen: [[count(3, 9)]], contradictions: 1 }], seen: [[unsettled]], described: describes(unsettled),
      contradictions: 1,
    }),
    one('unsettled-and-late', [onTable({ state: 'unsettled', 'as-of': before(420), 'late-after': '300' })], {
      seen: [[unsettled, late, asOf(7, 'minute')]], described: describes(unsettled, late, asOf(7, 'minute')),
      tone: ['neutral'],
    }),
    one('unsettled-asks-for-an-age-at-a-limit', [onTable({ state: 'unsettled', 'late-after': '300' })], {
      seen: [[unsettled, unknown]], described: describes(unsettled, unknown), tone: ['warning'], warned: true,
    }),
    one('unsettled-in-the-short-form', [onTable({ state: 'unsettled', why, short: true })], {
      seen: [[brief('unsettled')]], mark: [1], told: [[unsettled, page(why)]], described: describes(unsettled, page(why)),
    }),
    one('unsettled-and-late-in-the-short-form', [
      onTable({ state: 'unsettled', 'as-of': before(420), 'late-after': '300', short: true }),
    ], {
      seen: [[brief('unsettled'), brief('late')]], told: [[unsettled, late, asOf(7, 'minute')]],
      described: describes(unsettled, late, asOf(7, 'minute')),
    }),
    one('unsettled-in-german', [onTable({ state: 'unsettled' }, { lang: 'de' })], {
      seen: [[unsettled]], described: describes(unsettled),
    }),

    // DS-8: a tone that the page gives.
    one('tone-warning-on-every-state', [everyState('warning')], {
      seen: everySeen, tone: Array(7).fill('warning'), toneWithoutColour: Array(7).fill('warning'),
      described: describesFirst(page(why)), warned: false,
    }),
    one('tone-error-on-every-state', [everyState('error')], {
      seen: everySeen, tone: Array(7).fill('error'), toneWithoutColour: Array(7).fill('error'),
      described: describesFirst(page(why)), warned: false,
    }),
    one('a-weaker-tone-on-unread', [
      render([
        line({ state: 'unread', tone: 'neutral', why, for: 'orders' }), line({ state: 'unread', tone: 'info', why }, 'two'),
        line({ state: 'unread', tone: 'success', why }, 'three'),
      ], { things: [table] }),
    ], {
      tone: ['warning', 'warning', 'warning'], toneWithoutColour: ['warning', 'warning', 'warning'],
      described: describes(unread, page(why)), warned: false,
    }),
    one('a-weaker-tone-on-a-very-late-line', [
      onTable({ 'as-of': before(420), 'late-after': '300', 'very-late-after': '400', tone: 'neutral', why }),
    ], {
      seen: [[late, asOf(7, 'minute'), page(why)]], tone: ['warning'],
      described: describes(late, asOf(7, 'minute'), page(why)), warned: false,
    }),
    one('the-words-of-a-weaker-tone-change-nothing', [
      render([
        line({ state: 'part', used: '3', of: '9', tone: 'success', why, for: 'orders' }),
        line({ state: 'part', used: '3', of: '9', tone: 'info' }, 'two'),
      ], { things: [table] }),
    ], {
      tone: ['neutral', 'neutral'], described: describes(count(3, 9), page(why)), warned: false,
    }),
    one('a-warning-tone-on-a-late-line', [
      onTable({ 'as-of': before(420), 'late-after': '300', tone: 'warning', why }),
    ], {
      seen: [[late, asOf(7, 'minute'), page(why)]], tone: ['warning'], toneWithoutColour: ['warning'],
      described: describes(late, asOf(7, 'minute'), page(why)),
    }),
    one('an-error-tone-on-a-very-late-line', [
      onTable({ 'as-of': before(420), 'late-after': '300', 'very-late-after': '400', tone: 'error', why }),
    ], {
      tone: ['error'], toneWithoutColour: ['error'], described: describes(late, asOf(7, 'minute'), page(why)),
    }),
    one('an-unknown-tone-word', [onTable({ state: 'part', used: '3', of: '9', tone: 'loud', why })], {
      seen: [[count(3, 9), page(why)]], tone: ['neutral'], described: describes(count(3, 9), page(why)), warned: true,
    }),
    one('an-empty-tone', [onTable({ state: 'part', used: '3', of: '9', tone: '', why })], {
      tone: ['neutral'], described: describes(count(3, 9), page(why)), warned: true,
    }),
    one('a-tone-without-why-gives-the-sign-alone', [onTable({ state: 'part', used: '3', of: '9', tone: 'error' })], {
      seen: [[count(3, 9)]], tone: ['error'], toneWithoutColour: ['error'], told: [[own('error'), count(3, 9)]],
      described: describes(own('error'), count(3, 9)), warned: true,
    }),
    one('a-warning-tone-beside-counts', [onTable({ state: 'part', used: '3', of: '9', tone: 'warning' })], {
      seen: [[count(3, 9)]], tone: ['warning'], told: [[own('warning'), count(3, 9)]],
      described: describes(own('warning'), count(3, 9)), warned: true,
    }),
    one('the-tone-word-goes-when-the-line-warns-by-itself', [
      onTable({ 'as-of': before(298), 'late-after': '300', 'very-late-after': '300', tone: 'warning' }),
      read('told', 'described'), pass(3000),
    ], {
      readings: [{
        told: [[own('warning'), asOf(4, 'minute')]], described: describes(own('warning'), asOf(4, 'minute')),
      }],
      told: [[late, asOf(5, 'minute')]], described: describes(late, asOf(5, 'minute')),
    }),
    one('a-warning-tone-on-a-line-that-warns-by-itself',[onTable({ state: 'unread', tone: 'warning' })], {
      seen: [[unread]], tone: ['warning'], told: [[unread]], described: describes(unread), warned: true,
    }),
    one('an-error-tone-on-a-line-that-warns-by-itself', [onTable({ state: 'unread', tone: 'error' })], {
      seen: [[unread]], tone: ['error'], told: [[own('error'), unread]], described: describes(own('error'), unread),
      warned: true,
    }),
    one('the-tone-word-in-the-short-form', [onTable({ state: 'unsettled', tone: 'warning', short: true })], {
      seen: [[brief('unsettled')]], mark: [1], tone: ['warning'], told: [[own('warning'), unsettled]],
      described: describes(own('warning'), unsettled), warned: true,
    }),
    one('a-tone-on-a-line-with-nothing-to-say', [onTable({ tone: 'warning' })], {
      seen: [[]], takesRoom: [true], tone: ['warning'], toneWithoutColour: ['warning'],
      told: [[own('warning')]], described: describes(own('warning')), warned: true,
    }),
    one('the-tone-word-in-german', [onTable({ tone: 'error' }, { lang: 'de' })], {
      seen: [[]], takesRoom: [true], tone: ['error'], told: [[own('error')]], described: describes(own('error')),
      warned: true,
    }),
    one('the-tone-word-goes-with-the-tone', [
      onTable({ tone: 'error' }), read('takesRoom', 'told', 'described'), change({ tone: null }),
    ], {
      readings: [{ takesRoom: [true], told: [[own('error')]], described: describes(own('error')) }],
      takesRoom: [false], tone: ['neutral'], told: [[]], described: described(['orders']), warned: true,
    }),
    one('the-tone-word-gives-way-to-why', [onTable({ tone: 'warning' }), read('told', 'described'), change({ why })], {
      readings: [{ told: [[own('warning')]], described: describes(own('warning')) }],
      seen: [[page(why)]], told: [[page(why)]], described: describes(page(why)), tone: ['warning'],
    }),
    one('tone-in-the-short-form', [onTable({ state: 'part', used: '3', of: '9', tone: 'error', why, short: true })], {
      seen: [[count(3, 9)]], mark: [1], tone: ['error'], toneWithoutColour: ['error'], told: [[count(3, 9), page(why)]],
      described: describes(count(3, 9), page(why)), warned: false,
    }),
    one('tone-in-the-short-form-without-why', [onTable({ tone: 'warning', short: true })], {
      seen: [[]], mark: [1], tone: ['warning'], toneWithoutColour: ['warning'],
      told: [[own('warning')]], described: describes(own('warning')), warned: true,
    }),
    one('tone-taken-away', [
      onTable({ state: 'part', used: '3', of: '9', tone: 'error', why }), read('tone', 'described'), change({ tone: null }),
    ], {
      readings: [{ tone: ['error'], described: describes(count(3, 9), page(why)) }],
      tone: ['neutral'], described: describes(count(3, 9), page(why)),
    }),
    one('the-properties-what-and-tone-are-set', [
      onTable({ state: 'part', used: '3', of: '9' }), read('seen', 'tone'), property('what', what),
      property('why', why), property('tone', 'error'),
    ], {
      readings: [{ seen: [[count(3, 9)]], tone: ['neutral'] }],
      seen: [[count(3, 9), page(what), page(why)]], tone: ['error'],
      described: describes(count(3, 9), page(what), page(why)),
    }),

    // The properties: each is its attribute.
    one('the-properties-are-the-attributes', [
      solo({
        state: 'part', used: '18', of: '36', what, 'as-of': before(242), 'heard-at': before(62), 'late-after': '600',
        'very-late-after': '900', from: before(10), why, tone: 'error', for: 'orders', short: true,
      }, { things: [table] }),
    ], {
      properties: [{
        state: 'part', used: 18, of: 36, what, asOf: before(242), heardAt: before(62), lateAfter: 600,
        veryLateAfter: 900, from: before(10), why, tone: 'error', htmlFor: 'orders', short: true,
      }],
    }),
    one('a-property-that-is-set-counts', [
      solo({}, { things: [table] }),
      property('state', 'part'), property('used', 18), property('of', 36), property('why', why),
      property('htmlFor', 'orders'), property('asOf', before(242)), read('seen', 'described'),
      property('lateAfter', 200), property('veryLateAfter', 240), read('seen', 'tone'),
      property('heardAt', before(15)), read('seen'),
      property('from', before(10)), read('seen'),
      property('short', true),
    ], {
      readings: [
        {
          seen: [[count(18, 36), asOf(4, 'minute'), page(why)]],
          described: described(['orders', by([count(18, 36), asOf(4, 'minute'), page(why)])]),
        },
        { seen: [[count(18, 36), late, asOf(4, 'minute'), page(why)]], tone: ['warning'] },
        { seen: [[count(18, 36), asOf(4, 'minute'), page(why)]] },
        { seen: [[count(18, 36), asOf(3, 'minute'), page(why)]] },
      ],
      seen: [[count(18, 36)]], mark: [1],
    }),

    // DS-1: a part without counts that the page's sentence explains.
    one('part-without-counts-with-why', [counts({ why })], { seen: [[part, page(why)]], warned: false }),
    one('part-with-an-empty-why', [counts({ why: '' })], { seen: [[part]], warned: true }),
    one('part-with-a-why-of-blanks', [counts({ why: '   ' })], { seen: [[part]], warned: true }),
    one('part-with-used-alone-and-why', [counts({ used: '18', why })], { seen: [[part, page(why)]], warned: true }),
    one('part-with-a-count-of-0-alone-and-why', [counts({ used: '0', why })], {
      seen: [[part, page(why)]], warned: true,
    }),
    one('part-with-of-alone-and-why', [counts({ of: '36', why })], { seen: [[part, page(why)]], warned: true }),
    one('part-with-a-count-that-cannot-be-read-and-why', [counts({ used: 'many', of: '36', why })], {
      seen: [[part, page(why)]], warned: true,
    }),
    one('part-with-more-used-than-there-are-and-why', [counts({ used: '40', of: '36', why })], {
      seen: [[part, page(why)]], warned: true,
    }),
    one('why-taken-away-from-a-part-without-counts', [
      counts({ why }), read('seen', 'warned'), change({ why: null }),
    ], { readings: [{ seen: [[part, page(why)]], warned: false }], seen: [[part]], warned: true }),
    one('part-without-counts-with-why-in-the-short-form', [counts({ why, short: true })], {
      seen: [[brief('part')]], mark: [1], told: [[part, page(why)]], warned: false,
    }),

    // DS-2: the exact time beside the age.
    one('full-today-says-the-time', [
      render([line({ 'as-of': before(7200), full: true }), line({ 'as-of': before(30), full: true }, 'two')]),
    ], {
      seen: [[asOf(2, 'hour'), exact(before(7200))], [asOfNow, exact(before(30))]], warned: false,
    }),
    one('full-on-another-day-says-the-day', [solo({ 'as-of': before(90000), full: true })], {
      seen: [[asOf(1, 'day'), exact(before(90000), 'day')]],
    }),
    one('full-judges-today-in-the-readers-zone', [
      solo({ 'as-of': before(7200), full: true }, { zone: 'Pacific/Auckland' }),
    ], { seen: [[asOf(2, 'hour'), exact(before(7200), 'day')]] }),
    one('full-says-the-year-counted-from-from', [
      solo({ 'as-of': '2025-12-31T23:30:00Z', from: '2026-01-01T00:30:00Z', full: true }),
    ], { seen: [[asOf(1, 'hour'), exact('2025-12-31T23:30:00Z', 'year')]], warned: false }),
    one('full-with-from-judges-today-by-from', [
      solo({ 'as-of': before(90240), from: before(90000), full: true }),
    ], { seen: [[asOf(4, 'minute'), exact(before(90240))]] }),
    one('full-beside-late', [old({ full: true })], {
      seen: [[late, asOf(7, 'minute'), exact(before(420))]], events: [event()],
    }),
    one('full-stands-before-why', [counts({ used: '18', of: '36', 'as-of': before(242), full: true, why })], {
      seen: [[count(18, 36), asOf(4, 'minute'), exact(before(242)), page(why)]],
    }),
    one('full-moves-with-a-new-as-of', [
      solo({ 'as-of': before(242), full: true }), read('seen'), change({ 'as-of': before(7200) }), read('seen'),
      change({ 'as-of': 'unknown' }),
    ], {
      readings: [
        { seen: [[asOf(4, 'minute'), exact(before(242))]] }, { seen: [[asOf(2, 'hour'), exact(before(7200))]] },
      ],
      seen: [[unknown]], warned: false,
    }),
    one('full-gets-the-day-when-midnight-passes', [
      solo({ 'as-of': before(240), full: true }, { zone: 'Pacific/Guadalcanal' }), read('seen'), pass(3601000),
    ], {
      readings: [{ seen: [[asOf(4, 'minute'), exact(before(240))]] }],
      seen: [[asOf(1, 'hour'), exact(before(240), 'day')]],
    }),
    one('full-taken-away', [solo({ 'as-of': before(242), full: true }), read('seen'), change({ full: null })], {
      readings: [{ seen: [[asOf(4, 'minute'), exact(before(242))]] }], seen: [[asOf(4, 'minute')]],
    }),
    one('full-without-as-of-adds-nothing', [counts({ used: '18', of: '36', full: true })], {
      seen: [[count(18, 36)]], warned: false,
    }),
    one('full-with-heard-at-alone-adds-nothing', [
      solo({ 'heard-at': before(750), 'late-after': '600', full: true }),
    ], { seen: [[late, heard(12, 'minute')]] }),
    one('full-leaves-the-time-of-heard-at-relative', [
      solo({ 'as-of': before(10900), 'heard-at': before(750), 'late-after': '600', full: true }),
    ], { seen: [[late, heard(12, 'minute'), asOf(3, 'hour'), exact(before(10900))]] }),
    one('full-with-an-empty-as-of-adds-nothing', [solo({ 'as-of': '', full: true })], {
      seen: [[unknown]], warned: true,
    }),
    one('full-with-an-as-of-ahead-adds-nothing', [solo({ 'as-of': after(61), full: true })], {
      seen: [[unknown]], warned: true,
    }),
    one('full-in-the-short-form', [onTable({ 'as-of': before(420), 'late-after': '300', full: true, short: true })], {
      seen: [[brief('late')]], mark: [1], told: [[late, asOf(7, 'minute'), exact(before(420))]],
      described: describes(late, asOf(7, 'minute'), exact(before(420))),
    }),
    one('full-in-the-short-form-at-an-unreadable-limit', [
      counts({ used: '18', of: '36', 'as-of': before(259260), 'late-after': '10m', full: true, short: true }),
    ], {
      seen: [[count(18, 36), asOf(3, 'day')]], told: [[count(18, 36), asOf(3, 'day'), exact(before(259260), 'day')]],
    }),
    one('full-in-german', [onTable({ 'as-of': before(242), full: true }, { lang: 'de' })], {
      seen: [[asOf(4, 'minute'), exact(before(242))]], described: describes(asOf(4, 'minute'), exact(before(242))),
    }),
    one('full-set-by-script', [
      solo({ 'as-of': before(242) }), read('seen'), property('full', true), read('seen', 'properties'),
      property('full', false),
    ], {
      readings: [
        { seen: [[asOf(4, 'minute')]] },
        { seen: [[asOf(4, 'minute'), exact(before(242))]], properties: [{ asOf: before(242), full: true }] },
      ],
      seen: [[asOf(4, 'minute')]], properties: [{ asOf: before(242) }],
    }),
    one('the-property-full-is-the-attribute', [solo({ 'as-of': before(242), full: true })], {
      properties: [{ asOf: before(242), full: true }],
    }),

    // DS-2: the source gives no time.
    one('unknown-says-that-the-age-is-not-known', [
      render([line({ 'as-of': 'unknown' }), line({ 'as-of': 'unknown', short: true }, 'two')]),
    ], {
      seen: [[unknown], [unknown]], told: [[unknown], [unknown]], mark: [0, 1], tone: ['warning', 'warning'],
      toneWithoutColour: ['warning', 'warning'], takesRoom: [true, true], warned: false,
    }),
    one('unknown-beside-part-empty-and-unsettled', [render([
      line({ state: 'part', used: '18', of: '36', 'as-of': 'unknown' }), line({ state: 'empty', 'as-of': 'unknown' }, 'two'),
      line({ state: 'unsettled', 'as-of': 'unknown' }, 'three'),
    ])], {
      seen: [[count(18, 36), unknown], [own('empty'), unknown], [unsettled, unknown]],
      tone: ['warning', 'warning', 'warning'], warned: false,
    }),
    one('unknown-adds-nothing-to-unread', [solo({ state: 'unread', 'as-of': 'unknown' })], {
      seen: [[unread]], warned: false,
    }),
    one('unknown-adds-nothing-to-reading-or-withheld', [render([
      line({ state: 'reading', 'as-of': 'unknown' }), line({ state: 'withheld', 'as-of': 'unknown' }, 'two'),
    ])], { seen: [[own('reading')], [own('withheld')]], tone: ['neutral', 'neutral'], warned: false }),
    one('unknown-is-judged-by-heard-at', [
      solo({ 'as-of': 'unknown', 'heard-at': before(598), 'late-after': '600' }), read('seen', 'events'), pass(3000),
    ], {
      readings: [{ seen: [[unknown]], events: [] }], seen: [[late, heard(10, 'minute'), unknown]], events: [event()],
      warned: false,
    }),
    one('unknown-at-a-limit-without-heard-at-is-said-once', [solo({ 'as-of': 'unknown', 'late-after': '300' })], {
      seen: [[unknown]], tone: ['warning'], events: [], warned: false,
    }),
    one('unknown-with-full-adds-no-time', [solo({ 'as-of': 'unknown', full: true })], {
      seen: [[unknown]], warned: false,
    }),
    one('unknown-with-a-capital-is-told', [solo({ 'as-of': 'Unknown' })], { seen: [[unknown]], warned: true }),
    one('unknown-with-blanks-round-it-is-told', [solo({ 'as-of': ' unknown ' })], { seen: [[unknown]], warned: true }),
    one('unknown-is-no-word-for-heard-at', [solo({ 'as-of': before(242), 'heard-at': 'unknown' })], {
      seen: [[asOf(4, 'minute')]], warned: true,
    }),
    one('unknown-replaced-by-a-moment', [
      solo({ 'as-of': 'unknown' }), read('seen', 'tone'), change({ 'as-of': before(242) }),
    ], {
      readings: [{ seen: [[unknown]], tone: ['warning'] }], seen: [[asOf(4, 'minute')]], tone: ['neutral'], warned: false,
    }),
    one('a-moment-replaced-by-unknown', [old(), read('seen', 'tone'), change({ 'as-of': 'unknown' })], {
      readings: [{ seen: [[late, asOf(7, 'minute')]], tone: ['neutral'] }], seen: [[unknown]], tone: ['warning'],
      warned: false,
    }),

    // A count property set to no value takes its attribute away, so the count is absent. Line one gets null, line two
    // undefined. Lines three and four, where the counts change nothing, lose one count each and keep the other.
    one('counts-set-to-no-value-are-like-counts-that-are-absent', [
      render([
        line({ state: 'part', used: '18', of: '36', why }), line({ state: 'part', used: '18', of: '36', why }, 'two'),
        line({ state: 'empty', used: '18', of: '36' }, 'three'), line({ state: 'empty', used: '18', of: '36' }, 'four'),
      ]),
      read('seen', 'warned'),
      together(
        noCount('used', 'null'), noCount('of', 'null'), noCount('used', 'undefined', 'two'), noCount('of', 'undefined', 'two'),
        noCount('used', 'null', 'three'), noCount('of', 'undefined', 'four'),
      ),
    ], {
      readings: [{
        seen: [[count(18, 36), page(why)], [count(18, 36), page(why)], [own('empty')], [own('empty')]], warned: false,
      }],
      seen: [[part, page(why)], [part, page(why)], [own('empty')], [own('empty')]], warned: false,
      properties: [{ state: 'part', why }, { state: 'part', why }, { state: 'empty', of: 36 }, { state: 'empty', used: 18 }],
    }),

    // DS-1: an empty text, or blanks alone, is no whole number from 0, and never a 0.
    one('part-with-an-empty-count-says-no-number', [render([
      line({ state: 'part', used: '', of: '36' }), line({ state: 'part', used: '0', of: '' }, 'two'),
      line({ state: 'part', used: '   ', of: '36' }, 'three'),
    ])], { seen: [[part], [part], [part]], digits: ['', '', ''], warned: true }),
    one('whole-with-an-empty-count-stays-whole', [solo({ state: 'whole', used: '', of: '36' })], {
      seen: [[]], warned: true, contradictions: 0,
    }),

    // DS-2: a limit that is an empty text, or blanks alone, is no number: it counts as not given, never as 0.
    // `warned` speaks for the whole page, so each spelling has a case of its own for each limit.
    one('an-empty-late-after-is-no-limit', [solo({ 'as-of': before(242), 'late-after': '' })], {
      seen: [[asOf(4, 'minute')]], tone: ['neutral'], events: [], warned: true,
    }),
    one('a-late-after-of-blanks-is-no-limit', [solo({ 'as-of': before(242), 'late-after': '   ' })], {
      seen: [[asOf(4, 'minute')]], tone: ['neutral'], events: [], warned: true,
    }),
    one('an-empty-very-late-after-is-no-limit', [
      solo({ 'as-of': before(242), 'late-after': '600', 'very-late-after': '' }),
    ], { seen: [[asOf(4, 'minute')]], tone: ['neutral'], events: [], warned: true }),
    one('a-very-late-after-of-blanks-is-no-limit', [solo({ 'as-of': before(242), 'very-late-after': '   ' })], {
      seen: [[asOf(4, 'minute')]], tone: ['neutral'], events: [], warned: true,
    }),

    // A limit of 0 and a total of 0 are readable: lines one and two are late at once, line two warns, line three has
    // none of none.
    one('a-limit-and-a-total-of-0-count', [render([
      line({ 'as-of': before(242), 'late-after': '0' }),
      line({ 'as-of': before(242), 'late-after': '0', 'very-late-after': '0' }, 'two'),
      line({ state: 'part', used: '0', of: '0' }, 'three'),
    ])], {
      seen: [[late, asOf(4, 'minute')], [late, asOf(4, 'minute')], [count(0, 0)]],
      tone: ['neutral', 'warning', 'neutral'], events: [event(), event('two')], warned: false,
    }),

    // DS-2: the word is declared for `as-of` alone, and an empty text is not the word.
    one('unknown-is-no-word-for-from', [
      solo({ 'as-of': before(242), from: 'unknown' }), read('seen', 'warned'), pass(60000),
    ], { readings: [{ seen: [[asOf(4, 'minute')]], warned: true }], seen: [[asOf(5, 'minute')]], warned: true }),
    one('unknown-leaves-unread-a-warning', [solo({ state: 'unread', 'as-of': 'unknown' })], {
      seen: [[unread]], tone: ['warning'], toneWithoutColour: ['warning'], warned: false,
    }),
    one('unknown-with-reading-or-withheld-is-very-late-by-heard-at', [render([
      line({ state: 'reading', 'as-of': 'unknown', 'heard-at': before(750), 'late-after': '300', 'very-late-after': '600' }),
      line({ state: 'withheld', 'as-of': 'unknown', 'heard-at': before(750), 'late-after': '300', 'very-late-after': '600' }, 'two'),
    ])], {
      seen: [[own('reading'), late, heard(12, 'minute')], [own('withheld'), late, heard(12, 'minute')]],
      tone: ['warning', 'warning'], toneWithoutColour: ['warning', 'warning'], events: [event(), event('two')],
      warned: false,
    }),
    one('an-empty-as-of-beside-reading-is-not-unknown', [solo({ state: 'reading', 'as-of': '' })], {
      seen: [[own('reading'), unknown]], tone: ['warning'], toneWithoutColour: ['warning'], warned: true,
    }),
    one('an-empty-as-of-beside-withheld-is-not-unknown', [solo({ state: 'withheld', 'as-of': '' })], {
      seen: [[own('withheld'), unknown]], tone: ['warning'], toneWithoutColour: ['warning'], warned: true,
    }),
  ],
};
