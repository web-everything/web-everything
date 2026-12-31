/**
 * Behavioral conformance vectors for the relative time (RE-1 to RE-8).
 * Steps, keys and word values: `relative-time-harness-contract.md`.
 */
import type { ConformanceStep, ConformanceVectorSuite } from './schema.js';

const contract = '@webeverything/relative-time';

type Attributes = Record<string, string | boolean | null>;
type Time = { id: string; attributes: Attributes; inside?: string; lang?: string; in?: 'link' | 'button' };
type Page = { now?: string; zone?: string; lang?: string; place?: string; script?: 'not run' };

/** The moment at which every case starts, unless it names another. */
const START = Date.parse('2026-06-15T12:00:00Z');
const S = 1000;
const M = 60 * S;
const H = 60 * M;
const D = 24 * H;
const iso = (ms: number) => new Date(ms).toISOString().replace('.000Z', 'Z');
/** A moment so long before the start, and one so long after it. */
const before = (ms: number) => iso(START - ms);
const after = (ms: number) => iso(START + ms);

const time = (datetime: string | null, more: Attributes = {}, rest: Omit<Time, 'id' | 'attributes'> & { id?: string } = {}): Time => ({
  id: 'one', attributes: { ...(datetime === null ? {} : { datetime }), ...more }, inside: 'earlier', ...rest,
});
/** Times with ids of their own, in this order. */
const times = (...given: Time[]) => given.map((t, i) => ({ ...t, id: `t${i + 1}` }));
const render = (list: Time[], page: Page = {}): ConformanceStep => (
  { do: 'render', part: 'relative-time', times: list, now: iso(START), zone: 'UTC', lang: 'en', ...page });
const single = (t: Time, page: Page = {}) => render([t], page);

const change = (attributes: Attributes, on = 'one'): ConformanceStep => ({ do: 'change', on, attributes });
const language = (to: string, on: 'page' | 'place' = 'page'): ConformanceStep => ({ do: 'language', on, to });
const pass = (ms: number): ConformanceStep => ({ do: 'pass', ms });
const background: ConformanceStep = { do: 'background' };
const comeBack: ConformanceStep = { do: 'return' };
const leave: ConformanceStep = { do: 'leave' };
const restore: ConformanceStep = { do: 'restore' };
const sleep = (ms: number): ConformanceStep => ({ do: 'sleep', ms });
const setClock = (ms: number): ConformanceStep => ({ do: 'setClock', ms });
const focus: ConformanceStep = { do: 'focus', on: 'one' };
const tab: ConformanceStep = { do: 'tab' };
const press: ConformanceStep = { do: 'press', on: 'one' };
const select = (of: 'elsewhere' | 'time'): ConformanceStep => ({ do: 'select', of });
const read = (...of: string[]): ConformanceStep => ({ do: 'read', of });
const property = (name: string, to: string | boolean): ConformanceStep => ({ do: 'set', on: 'one', property: name, to });

/** Word values: what the driver turns into words (see the contract). */
type Unit = 'minute' | 'hour' | 'day';
const ago = (n: number, unit: Unit) => ({ ago: { n, unit } });
const ahead = (n: number, unit: Unit) => ({ ahead: { n, unit } });
const now = { now: true };
const length = (n: number, unit: Unit) => ({ length: { n, unit } });
const underMinute = { underMinute: true };
const notKnown = { notKnown: true };
const day = (at: string, year = false) => ({ day: { at, year } });
const exact = (at: string, shown: 'time' | 'day' | 'year' = 'time') => ({ exact: { at, shown } });
const tip = (at: string) => ({ tip: at });
const de = <T extends object>(value: T) => ({ ...value, lang: 'de' });
const inZone = <T extends object>(value: T, zone: string) => ({ ...value, zone });
const zoneFine = { unknown: false, readers: false };

const one = (id: string, steps: ConformanceStep[], expect: Record<string, unknown>) => {
  const deep = Object.keys(expect).filter((k) => typeof expect[k] === 'object' && expect[k] !== null);
  return {
    id: `relative-time/time/${id}`,
    contract,
    steps,
    expect: { ...expect, matchers: Object.fromEntries(deep.map((k) => [k, 'deep-equal' as const])) },
    observeVia: Object.keys(expect),
  };
};

const fourAgo = before(4 * M);
const local = '2026-06-15T11:56:00';
const wrong = ['2026-06-15T11:56:00', '2026-06-15', 'soon', '2026-02-30T10:00:00Z'];

export const relativeTimeSuite: ConformanceVectorSuite = {
  standard: 'relative-time',
  contract,
  vectors: [
    // RE-1 The moment.
    one('a-moment-with-z-and-one-with-an-offset', [
      render(times(time(fourAgo), time('2026-06-15T13:56:00+02:00'))),
    ], { seen: [ago(4, 'minute'), ago(4, 'minute')], warned: false }),
    one('a-blank-for-the-t-and-an-offset-without-a-colon', [
      render(times(time('2026-06-15 11:56:00Z'), time('2026-06-15T13:56:00+0200'), time('2026-06-15 17:26+0530'))),
    ], {
      seen: [ago(4, 'minute'), ago(4, 'minute'), ago(4, 'minute')], moment: [fourAgo, fourAgo, fourAgo], warned: false,
    }),
    one('small-letters-are-no-moment', [
      render(times(
        time('2026-06-15t11:56:00Z', {}, { inside: 'before noon' }), time('2026-06-15T11:56:00z', {}, { inside: '11:56' }),
      )),
    ], { seen: ['before noon', '11:56'], moment: [null, null], warned: true }),
    one('the-time-element-carries-the-moment', [
      render(times(time(fourAgo), time('2026-06-15T13:56:00+02:00'), time(local))),
    ], { moment: [fourAgo, fourAgo, null] }),
    one('without-a-zone-the-words-inside-stay', [single(time(local, {}, { inside: '11:56' }))], {
      seen: ['11:56'], moment: [null], tip: [null], warned: true,
    }),
    one('a-day-alone-is-no-moment', [single(time('2026-06-15', {}, { inside: 'today' }))], {
      seen: ['today'], moment: [null], warned: true,
    }),
    one('no-date-at-all-is-no-moment', [single(time('soon', {}, { inside: 'a moment' }))], {
      seen: ['a moment'], moment: [null], warned: true,
    }),
    one('a-day-that-does-not-exist-is-no-moment', [
      single(time('2026-02-30T10:00:00Z', {}, { inside: '30 February' })),
    ], { seen: ['30 February'], moment: [null], warned: true }),
    one('a-time-that-does-not-exist-is-no-moment', [
      render(times(
        time('2026-06-15T11:60:00Z', {}, { inside: 'minute 60' }), time('2026-06-15T11:56:60Z', {}, { inside: 'second 60' }),
        time('2026-06-15T24:00:00Z', {}, { inside: 'hour 24' }), time('2026-06-15T11:56:00+01:60', {}, { inside: 'offset 1:60' }),
        time('2026-06-15T11:56:00+24:00', {}, { inside: 'offset 24' }),
      )),
    ], { seen: ['minute 60', 'second 60', 'hour 24', 'offset 1:60', 'offset 24'], moment: [null, null, null, null, null], warned: true }),
    one('with-nothing-inside-it-says-not-known', [
      render(times(...wrong.map((w) => time(w, {}, { inside: '' })))),
    ], { seen: [notKnown, notKnown, notKnown, notKnown], warned: true }),
    one('not-known-is-in-the-language', [single(time('soon', {}, { inside: '' }), { lang: 'de' })], {
      seen: [de(notKnown)],
    }),
    one('a-datetime-set-later', [
      single(time(null, {}, { inside: 'soon' })), read('seen', 'moment', 'warned'), change({ datetime: fourAgo }),
    ], {
      readings: [{ seen: ['soon'], moment: [null], warned: false }], seen: [ago(4, 'minute')], moment: [fourAgo],
    }),
    one('a-datetime-taken-away', [
      single(time(fourAgo, {}, { inside: '11:56' })), read('seen', 'moment'), change({ datetime: null }),
    ], { readings: [{ seen: [ago(4, 'minute')], moment: [fourAgo] }], seen: ['11:56'], moment: [null], tip: [null] }),
    one('a-datetime-taken-away-with-nothing-inside', [
      single(time(fourAgo, {}, { inside: '' })), read('seen'), change({ datetime: null }),
    ], { readings: [{ seen: [ago(4, 'minute')] }], seen: [notKnown] }),
    one('a-datetime-changed-from-wrong-to-right', [
      single(time('soon', {}, { inside: '11:56' })), read('seen', 'warned'), change({ datetime: fourAgo }),
    ], { readings: [{ seen: ['11:56'], warned: true }], seen: [ago(4, 'minute')], moment: [fourAgo] }),

    // RE-2 The words.
    one('under-a-minute-is-now', [
      render(times(time(before(0)), time(before(20 * S)), time(before(59 * S)), time(before(60 * S)))),
    ], { seen: [now, now, now, ago(1, 'minute')] }),
    one('minutes-to-sixty-then-hours', [
      render(times(time(before(59 * M + 59 * S)), time(before(60 * M)), time(before(119 * M)))),
    ], { seen: [ago(59, 'minute'), ago(1, 'hour'), ago(1, 'hour')] }),
    one('hours-to-twenty-four-then-days', [
      render(times(time(before(23 * H + 59 * M)), time(before(24 * H)), time(before(25 * H)), time(before(47 * H)))),
    ], { seen: [ago(23, 'hour'), ago(1, 'day'), ago(1, 'day'), ago(1, 'day')] }),
    one('days-to-thirty-then-the-day', [
      render(times(time(before(29 * D)), time(before(30 * D - S)), time(before(30 * D)), time(before(45 * D)))),
    ], { seen: [ago(29, 'day'), ago(29, 'day'), day(before(30 * D)), day(before(45 * D))] }),
    one('another-year-is-written', [
      render(times(time('2025-12-20T12:00:00Z'), time('2026-01-10T12:00:00Z'), time('2027-03-01T12:00:00Z'))),
    ], { seen: [day('2025-12-20T12:00:00Z', true), day('2026-01-10T12:00:00Z'), day('2027-03-01T12:00:00Z', true)] }),
    one('the-day-is-the-day-of-the-zone', [
      single(time('2026-05-01T20:00:00Z', { zone: 'Asia/Tokyo' })),
    ], { seen: [inZone(day('2026-05-01T20:00:00Z'), 'Asia/Tokyo')] }),
    one('ahead-under-a-minute-and-minutes', [
      render(times(time(after(59 * S)), time(after(60 * S)), time(after(59 * M + 59 * S)), time(after(60 * M)), time(after(119 * M)))),
    ], { seen: [now, ahead(1, 'minute'), ahead(59, 'minute'), ahead(1, 'hour'), ahead(1, 'hour')] }),
    one('ahead-hours-days-and-the-day', [
      render(times(time(after(23 * H)), time(after(24 * H)), time(after(47 * H)), time(after(29 * D)), time(after(30 * D)))),
    ], { seen: [ahead(23, 'hour'), ahead(1, 'day'), ahead(1, 'day'), ahead(29, 'day'), day(after(30 * D))] }),
    one('the-words-of-the-language', [
      render(times(time(fourAgo), time(before(25 * H)), time(after(2 * H)), time(before(5 * S)), time(before(45 * D))), { lang: 'de' }),
    ], { seen: [de(ago(4, 'minute')), de(ago(1, 'day')), de(ahead(2, 'hour')), de(now), de(day(before(45 * D)))] }),
    one('the-nearest-language-counts', [
      render(times(time(fourAgo), time(fourAgo, {}, { lang: 'en' })), { place: 'de' }),
    ], { seen: [de(ago(4, 'minute')), ago(4, 'minute')] }),
    one('a-changed-language-of-a-place', [
      single(time(fourAgo), { place: 'de' }), read('seen'), language('en', 'place'),
    ], { readings: [{ seen: [de(ago(4, 'minute'))] }], seen: [ago(4, 'minute')] }),
    one('a-changed-language-of-the-page', [single(time(fourAgo)), read('seen'), language('de')], {
      readings: [{ seen: [ago(4, 'minute')] }], seen: [de(ago(4, 'minute'))],
    }),

    // RE-3 It stays right.
    one('the-words-change-at-the-limit', [
      single(time(before(50 * S))), pass(9999), read('seen'), pass(1001),
    ], { readings: [{ seen: [now] }], seen: [ago(1, 'minute')] }),
    one('words-ahead-change-at-the-limit', [
      single(time(after(70 * S))), pass(9999), read('seen'), pass(1001),
    ], { readings: [{ seen: [ahead(1, 'minute')] }], seen: [now] }),
    one('each-of-many-at-its-own-limit', [
      render(times(time(before(55 * S)), time(before(50 * S)), time(before(H - 20 * S)))),
      pass(6000), read('seen'), pass(5000), read('seen'), pass(10000),
    ], {
      readings: [
        { seen: [ago(1, 'minute'), now, ago(59, 'minute')] },
        { seen: [ago(1, 'minute'), ago(1, 'minute'), ago(59, 'minute')] },
      ],
      seen: [ago(1, 'minute'), ago(1, 'minute'), ago(1, 'hour')],
    }),
    one('the-day-gets-its-year-when-the-year-turns', [
      single(time('2026-05-01T12:00:00Z'), { now: '2026-12-31T23:59:30Z' }), read('seen'), pass(31000),
    ], { readings: [{ seen: [day('2026-05-01T12:00:00Z')] }], seen: [day('2026-05-01T12:00:00Z', true)] }),
    one('right-as-soon-as-the-page-is-seen-again', [
      single(time(fourAgo)), background, pass(10 * M), comeBack,
    ], { seen: [ago(14, 'minute')] }),
    one('right-when-the-page-comes-back-by-back', [
      single(time(fourAgo)), leave, pass(10 * M), restore,
    ], { seen: [ago(14, 'minute')] }),
    one('right-within-thirty-seconds-after-sleep', [
      single(time(before(4 * M))), sleep(3 * H), pass(30 * S),
    ], { seen: [ago(3, 'hour')] }),
    one('right-within-thirty-seconds-after-the-clock-went-on', [
      single(time(fourAgo)), setClock(2 * D), pass(30 * S),
    ], { seen: [ago(2, 'day')] }),
    one('right-within-thirty-seconds-after-the-clock-went-back', [
      single(time(before(2 * H))), setClock(-H), pass(30 * S),
    ], { seen: [ago(1, 'hour')] }),
    one('a-new-datetime-counts-at-once', [single(time(fourAgo)), read('seen'), change({ datetime: before(2 * H) })], {
      readings: [{ seen: [ago(4, 'minute')] }], seen: [ago(2, 'hour')], moment: [before(2 * H)],
    }),

    // RE-4 Quietly.
    one('a-change-of-the-words-says-nothing', [single(time(before(50 * S))), pass(11 * S)], {
      seen: [ago(1, 'minute')], said: [],
    }),
    one('the-focus-on-a-link-round-it-stays', [
      single(time(before(50 * S), {}, { in: 'link' })), focus, read('focused'), pass(11 * S),
    ], { readings: [{ focused: 'link' }], seen: [ago(1, 'minute')], focused: 'link' }),
    one('a-selection-elsewhere-stays', [
      single(time(before(50 * S))), select('elsewhere'), read('selected'), pass(11 * S),
    ], { readings: [{ selected: 'elsewhere' }], seen: [ago(1, 'minute')], selected: 'elsewhere' }),
    one('a-selection-that-covers-the-time-stays', [
      single(time(before(50 * S))), select('time'), read('selected'), pass(11 * S),
    ], { readings: [{ selected: 'time' }], seen: [ago(1, 'minute')], selected: 'time' }),
    one('tab-passes-it', [single(time(fourAgo, { full: true })), tab], { focused: 'after' }),
    one('tab-reaches-the-link-round-it-only', [
      single(time(fourAgo, {}, { in: 'link' })), tab, read('focused'), tab,
    ], { readings: [{ focused: 'link' }], focused: 'after' }),
    one('a-press-on-it-presses-the-button-round-it', [
      single(time(fourAgo, {}, { in: 'button' })), press,
    ], { pressed: 1 }),

    // RE-5 The full time.
    one('the-tip-is-in-the-readers-zone', [single(time(fourAgo), { zone: 'America/New_York' })], {
      tip: [inZone(tip(fourAgo), 'America/New_York')],
    }),
    one('the-tip-is-in-the-zone-of-zone', [single(time(fourAgo, { zone: 'Asia/Tokyo' }))], {
      tip: [inZone(tip(fourAgo), 'Asia/Tokyo')], zoneSaid: [zoneFine],
    }),
    one('zone-taken-away', [
      single(time(fourAgo, { zone: 'Asia/Tokyo' })), read('tip'), change({ zone: null }),
    ], { readings: [{ tip: [inZone(tip(fourAgo), 'Asia/Tokyo')] }], tip: [tip(fourAgo)] }),
    one('an-unknown-zone-is-said', [
      single(time(fourAgo, { zone: 'Mars/Olympus' }), { zone: 'America/New_York' }),
    ], { tip: [inZone(tip(fourAgo), 'America/New_York')], zoneSaid: [{ unknown: true, readers: true }] }),
    one('full-today-has-no-day', [single(time(fourAgo, { full: true }))], {
      seen: [{ ...ago(4, 'minute'), ...exact(fourAgo) }], tip: [tip(fourAgo)],
    }),
    one('full-on-another-day-has-the-day', [single(time(before(25 * H), { full: true }))], {
      seen: [{ ...ago(1, 'day'), ...exact(before(25 * H), 'day') }],
    }),
    one('full-judges-today-by-the-zone', [
      single(time(before(H), { full: true, zone: 'Pacific/Auckland' })),
    ], { seen: [inZone({ ...ago(1, 'hour'), ...exact(before(H), 'day') }, 'Pacific/Auckland')] }),
    one('full-past-thirty-days-gives-the-day-once', [
      render(times(time(before(45 * D), { full: true }), time('2025-12-20T12:00:00Z', { full: true }))),
    ], { seen: [exact(before(45 * D), 'day'), exact('2025-12-20T12:00:00Z', 'year')] }),
    one('full-taken-away', [single(time(fourAgo, { full: true })), read('seen'), change({ full: null })], {
      readings: [{ seen: [{ ...ago(4, 'minute'), ...exact(fourAgo) }] }], seen: [ago(4, 'minute')],
    }),
    one('midnight-passes-while-the-page-is-open', [
      single(time('2026-06-15T23:00:00Z', { full: true }), { now: '2026-06-15T23:59:30Z' }), read('seen'), pass(31 * S),
    ], {
      readings: [{ seen: [{ ...ago(59, 'minute'), ...exact('2026-06-15T23:00:00Z') }] }],
      seen: [{ ...ago(1, 'hour'), ...exact('2026-06-15T23:00:00Z', 'day') }],
    }),

    // RE-6 What it counts from.
    one('with-from-the-words-count-from-it', [
      single(time('2026-06-14T11:56:00Z', { from: '2026-06-14T12:00:00Z' })),
    ], { seen: [ago(4, 'minute')], warned: false }),
    one('with-from-the-words-stand-still', [
      single(time('2026-06-14T11:56:00Z', { from: '2026-06-14T12:00:00Z' })), read('seen'), pass(H),
    ], { readings: [{ seen: [ago(4, 'minute')] }], seen: [ago(4, 'minute')] }),
    one('from-taken-away', [
      single(time('2026-06-14T11:56:00Z', { from: '2026-06-14T12:00:00Z' })), read('seen'), change({ from: null }),
    ], { readings: [{ seen: [ago(4, 'minute')] }], seen: [ago(1, 'day')] }),
    one('past-with-a-moment-a-little-ahead', [single(time(after(20 * S), { past: true }))], {
      seen: [now], warned: false,
    }),
    one('past-with-a-moment-far-ahead', [
      single(time(after(5 * M), { past: true })), read('seen', 'warnedTimes'), pass(2 * M),
    ], { readings: [{ seen: [now], warnedTimes: 1 }], seen: [now], warned: true, warnedTimes: 1 }),
    one('past-counts-what-has-been', [single(time(before(5 * M), { past: true }))], { seen: [ago(5, 'minute')], warned: false }),
    one('a-moment-ahead-that-past-has-reached', [
      single(time(after(5 * M), { past: true })), read('seen'), pass(10 * M + S),
    ], { readings: [{ seen: [now] }], seen: [ago(5, 'minute')] }),
    one('a-from-that-is-no-moment', [single(time(fourAgo, { from: '2026-06-14' }))], {
      seen: [ago(4, 'minute')], warned: true,
    }),
    one('a-from-at-a-time-that-does-not-exist', [single(time(fourAgo, { from: '2026-06-15T12:60:00Z' }))], {
      seen: [ago(4, 'minute')], warned: true,
    }),

    // RE-7 Without script.
    one('without-script-the-words-inside-are-seen', [
      render(times(time(fourAgo, {}, { inside: '11:56' }), time(fourAgo, { full: true }, { inside: '15 June' })),
        { script: 'not run' }), pass(M),
    ], { seen: ['11:56', '15 June'] }),

    // RE-8 A length.
    one('a-length-in-each-unit', [
      render(times(
        time(before(4 * M), { length: true }), time(before(119 * M), { length: true }), time(before(47 * H), { length: true }),
      )),
    ], { seen: [length(4, 'minute'), length(1, 'hour'), length(1, 'day')], warned: false }),
    one('a-length-past-thirty-days-goes-on-in-days', [
      render(times(time(before(30 * D), { length: true }), time(before(400 * D), { length: true }))),
    ], { seen: [length(30, 'day'), length(400, 'day')] }),
    one('a-length-under-a-minute', [
      render(times(
        time(before(20 * S), { length: true }), time(before(59 * S), { length: true }), time(before(60 * S), { length: true }),
      )),
    ], { seen: [underMinute, underMinute, length(1, 'minute')] }),
    one('a-length-to-a-moment-ahead', [single(time(after(5 * M), { length: true }))], {
      seen: [length(5, 'minute')], warned: false,
    }),
    one('a-length-with-past-and-a-moment-ahead', [single(time(after(5 * M), { length: true, past: true }))], {
      seen: [underMinute], warnedTimes: 1,
    }),
    one('a-length-with-from-stands-still', [
      single(time('2026-06-11T12:00:00Z', { length: true, from: '2026-06-14T12:00:00Z' })), read('seen'), pass(D),
    ], { readings: [{ seen: [length(3, 'day')] }], seen: [length(3, 'day')] }),
    one('a-length-moves-on', [single(time(before(50 * S), { length: true })), read('seen'), pass(11 * S)], {
      readings: [{ seen: [underMinute] }], seen: [length(1, 'minute')],
    }),
    one('a-length-with-full', [single(time(fourAgo, { length: true, full: true }))], {
      seen: [length(4, 'minute')], warned: true,
    }),
    one('length-taken-away', [single(time(fourAgo, { length: true })), read('seen'), change({ length: null })], {
      readings: [{ seen: [length(4, 'minute')] }], seen: [ago(4, 'minute')],
    }),
    one('a-length-in-german', [
      render(times(time(before(3 * D), { length: true }), time(before(5 * S), { length: true })), { lang: 'de' }),
    ], { seen: [de(length(3, 'day')), de(underMinute)] }),

    // RE-1, again: a datetime that goes wrong, the words inside as words, and no datetime with no words.
    one('a-datetime-changed-from-right-to-wrong', [
      single(time(fourAgo, {}, { inside: '11:56' })), read('seen'), change({ datetime: 'soon' }),
    ], { readings: [{ seen: [ago(4, 'minute')] }], seen: ['11:56'], moment: [null], tip: [null], warned: true }),
    one('markup-inside-is-words', [
      render(times(time('soon', {}, { inside: '<i>soon</i>' }), time(fourAgo, {}, { inside: '<b>11:56</b>' }))),
      change({ datetime: null }, 't2'),
    ], { seen: ['<i>soon</i>', '<b>11:56</b>'] }),
    one('no-datetime-and-nothing-inside-tells-nothing', [single(time(null, {}, { inside: '' }))], {
      seen: [notKnown], warned: false,
    }),

    // RE-2 and RE-5, again: the reader's zone where no zone is named, another year, and a tip that follows.
    one('the-day-is-the-day-of-the-readers-zone', [
      render(times(time('2025-12-31T20:00:00Z'), time('2026-05-01T20:00:00Z')), { zone: 'Asia/Tokyo' }),
    ], {
      seen: [
        inZone(day('2025-12-31T20:00:00Z'), 'Asia/Tokyo'), inZone(day('2026-05-01T20:00:00Z'), 'Asia/Tokyo'),
      ],
    }),
    one('full-is-in-the-readers-zone', [single(time(fourAgo, { full: true }), { zone: 'Asia/Tokyo' })], {
      seen: [inZone({ ...ago(4, 'minute'), ...exact(fourAgo) }, 'Asia/Tokyo')],
    }),
    one('full-of-a-time-in-another-year', [
      single(time('2025-12-31T23:30:00Z', { full: true }), { now: '2026-01-01T00:30:00Z' }),
    ], { seen: [{ ...ago(1, 'hour'), ...exact('2025-12-31T23:30:00Z', 'year') }] }),
    one('the-tip-and-the-full-time-follow-a-new-datetime', [
      single(time(fourAgo, { full: true })), read('tip'), change({ datetime: before(2 * H) }),
    ], {
      readings: [{ tip: [tip(fourAgo)] }], tip: [tip(before(2 * H))],
      seen: [{ ...ago(2, 'hour'), ...exact(before(2 * H)) }],
    }),

    // RE-4, again: a link round it.
    one('a-press-on-it-follows-the-link-round-it', [single(time(fourAgo, {}, { in: 'link' })), press], { pressed: 1 }),

    // RE-6, again: the day and the year are counted from `from`; without a usable `from` the words move on.
    one('the-day-and-the-year-are-counted-from-from', [
      render(times(
        time('2025-10-01T12:00:00Z', { from: '2025-12-10T12:00:00Z' }),
        time('2025-12-10T11:00:00Z', { from: '2025-12-10T12:00:00Z', full: true }),
      )),
    ], { seen: [day('2025-10-01T12:00:00Z'), { ...ago(1, 'hour'), ...exact('2025-12-10T11:00:00Z') }] }),
    one('with-a-from-that-is-no-moment-the-words-move-on', [
      single(time(fourAgo, { from: '2026-06-14' })), read('seen'), pass(M + S),
    ], { readings: [{ seen: [ago(4, 'minute')] }], seen: [ago(5, 'minute')] }),
    one('from-taken-away-and-time-goes-on', [
      single(time('2026-06-14T11:56:00Z', { from: '2026-06-14T12:00:00Z' })), change({ from: null }), read('seen'), pass(D),
    ], { readings: [{ seen: [ago(1, 'day')] }], seen: [ago(2, 'day')] }),

    // The properties: each is its attribute.
    one('the-properties-are-the-attributes', [
      single(time(fourAgo, { full: true, length: true, past: true, from: iso(START), zone: 'Asia/Tokyo' })),
    ], {
      properties: [{ dateTime: fourAgo, full: true, length: true, past: true, from: iso(START), zone: 'Asia/Tokyo' }],
    }),
    one('a-property-that-is-set-counts', [
      single(time(null, {}, { inside: 'soon' })),
      property('dateTime', fourAgo), read('seen'),
      property('full', true), read('seen'),
      property('full', false), property('zone', 'Asia/Tokyo'), read('tip'),
      property('length', true), read('seen'),
      property('length', false), property('from', '2026-06-15T11:57:00Z'), read('seen'),
      property('dateTime', after(5 * M)), property('past', true),
    ], {
      readings: [
        { seen: [ago(4, 'minute')] }, { seen: [{ ...ago(4, 'minute'), ...exact(fourAgo) }] },
        { tip: [inZone(tip(fourAgo), 'Asia/Tokyo')] }, { seen: [length(4, 'minute')] }, { seen: [ago(1, 'minute')] },
      ],
      seen: [now],
    }),
    one('a-property-that-is-set-is-written-to-its-attribute', [
      single(time(null, {}, { inside: 'soon' })),
      property('dateTime', fourAgo), read('attributes'),
      property('full', true), read('attributes'),
      property('full', false), read('attributes'), property('zone', 'Asia/Tokyo'), read('attributes'),
      property('length', true), read('attributes'),
      property('length', false), read('attributes'),
      property('from', '2026-06-15T11:57:00Z'), read('attributes'),
      property('dateTime', after(5 * M)), read('attributes'), property('past', true),
    ], {
      readings: [
        { attributes: [{ datetime: fourAgo }] },
        { attributes: [{ datetime: fourAgo, full: true }] },
        { attributes: [{ datetime: fourAgo }] },
        { attributes: [{ datetime: fourAgo, zone: 'Asia/Tokyo' }] },
        { attributes: [{ datetime: fourAgo, length: true, zone: 'Asia/Tokyo' }] },
        { attributes: [{ datetime: fourAgo, zone: 'Asia/Tokyo' }] },
        { attributes: [{ datetime: fourAgo, from: '2026-06-15T11:57:00Z', zone: 'Asia/Tokyo' }] },
        { attributes: [{ datetime: after(5 * M), from: '2026-06-15T11:57:00Z', zone: 'Asia/Tokyo' }] },
      ],
      attributes: [{ datetime: after(5 * M), past: true, from: '2026-06-15T11:57:00Z', zone: 'Asia/Tokyo' }],
    }),
  ],
};
