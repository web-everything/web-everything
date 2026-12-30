/**
 * Behavioral conformance vectors for pagination, previous and next with the range, and numbers with shortening
 * (PG-1 to PG-8). Steps and keys: `pagination-harness-contract.md`.
 */
import type { ConformanceStep, ConformanceVectorSuite } from './schema.js';

const contract = '@webeverything/pagination';

type Values = Record<string, string | boolean | null>;
type Page = {
  lang?: 'de'; address?: string; room?: 'wide' | 'just' | 'short'; cancels?: string[];
};

/** A part of 25 pages (500 records, 20 to a page), on page 1, unless the case says otherwise; `null` leaves one out. */
const pager = (values: Values = {}, page: Page = {}): ConformanceStep => ({
  do: 'render',
  part: 'pagination',
  attributes: Object.fromEntries(
    Object.entries({ label: 'Orders', page: '1', 'page-size': '20', total: '500', ...values }).filter(([, v]) => v !== null),
  ),
  ...page,
});
/** Without a total. */
const open = (values: Values = {}, page: Page = {}) => pager({ total: null, ...values }, page);
const numbered = (values: Values = {}, page: Page = {}) => pager({ numbered: true, ...values }, page);
/** `pages` pages of 20 records, numbered, on `page`. */
const pages = (count: number, page: number, settings: Page = {}) =>
  numbered({ page: String(page), total: String(count * 20) }, settings);

const set = (values: Values): ConformanceStep => ({ do: 'set', values });
const setProperty = (values: Record<string, number | boolean>): ConformanceStep => ({ do: 'set', by: 'property', values });
const press = (on: string): ConformanceStep => ({ do: 'press', on });
const tabTo = (on: string): ConformanceStep => ({ do: 'tab-to', on });
const enter: ConformanceStep = { do: 'key', key: 'Enter' };
const room = (to: 'wide' | 'just' | 'short'): ConformanceStep => ({ do: 'room', to });
const read = (...of: string[]): ConformanceStep => ({ do: 'read', of });

/** The signs of a row of numbers: every page number, and `gap` for what is left out. */
const G = 'gap';
const names = (...numbers: number[]) => numbers.map((n) => `Page ${n}`);
const one = (id: string, steps: ConformanceStep[], expect: Record<string, unknown>) => {
  const deep = Object.keys(expect).filter((k) => typeof expect[k] === 'object' && expect[k] !== null);
  return {
    id: `pagination/pages/${id}`,
    contract,
    steps,
    expect: { ...expect, matchers: Object.fromEntries(deep.map((k) => [k, 'deep-equal' as const])) },
    observeVia: Object.keys(expect),
  };
};

const address = '/orders?sort=name&page=3&tag=a&tag=b#top';
const at = (page: number) => `/orders?page=${page}&sort=name&tag=a&tag=b`;
const asked = (page: number) => ({ page });

export const paginationSuite: ConformanceVectorSuite = {
  standard: 'pagination',
  contract,
  vectors: [
    // PG-1 Inputs.
    one('with-a-total', [pager()], {
      form: 'controls', range: '1–20 of 500', landmark: 'Orders', warned: false,
    }),
    one('without-a-total', [open({ page: '2' })], {
      form: 'controls', range: '21–40', landmark: 'Orders', warned: false,
    }),
    one('a-page-that-cannot-be-read', [pager({ page: '2' }), read('form', 'warned'), set({ page: '2.5' })], {
      readings: [{ form: 'controls', warned: false }], form: 'none', landmark: null, warned: true,
    }),
    one('a-page-size-that-cannot-be-read', [pager(), read('form', 'warned'), set({ 'page-size': '20x' })], {
      readings: [{ form: 'controls', warned: false }], form: 'none', warned: true,
    }),
    one('a-page-size-of-0', [pager(), read('form', 'warned'), set({ 'page-size': '0' })], {
      readings: [{ form: 'controls', warned: false }], form: 'none', warned: true,
    }),
    one('a-total-that-cannot-be-read', [pager(), read('form', 'warned'), set({ total: 'many' })], {
      readings: [{ form: 'controls', warned: false }], form: 'none', warned: true,
    }),
    one('page-0', [pager({ page: '2' }), read('form', 'warned'), set({ page: '0' })], {
      readings: [{ form: 'controls', warned: false }], form: 'none', warned: true,
    }),
    one('a-page-past-the-end', [numbered({ page: '99', total: '100' })], {
      form: 'controls', range: '81–100 of 100', unavailable: ['next'], current: [5], warned: true,
    }),
    one('page-and-total-set-in-one-turn', [
      pager({ page: '5', total: '100' }), read('warned', 'said'), set({ page: '12', total: '500' }),
    ], {
      readings: [{ warned: false, said: [] }], range: '221–240 of 500', drawnBetween: [false, false],
      said: ['Page 12 of 25, 221–240 of 500'], warned: false,
    }),
    one('total-and-page-set-in-one-turn', [
      pager({ page: '20' }), read('warned', 'said'), set({ total: '100', page: '2' }),
    ], {
      readings: [{ warned: false, said: [] }], range: '21–40 of 100', drawnBetween: [false, false],
      said: ['Page 2 of 5, 21–40 of 100'], warned: false,
    }),

    // PG-2 What stands there.
    one('the-first-page', [pager(), press('previous')], {
      form: 'controls', unavailable: ['previous'], events: [], stops: ['next'], warned: false,
    }),
    one('a-middle-page', [pager({ page: '3' })], {
      form: 'controls', unavailable: [], stops: ['previous', 'next'],
    }),
    one('the-last-page', [pager({ page: '25' }), press('next')], {
      form: 'controls', unavailable: ['next'], events: [], stops: ['previous'],
    }),
    one('one-page', [pager({ total: '45', 'page-size': '20' }), read('form', 'landmark'), set({ total: '5' })], {
      readings: [{ form: 'controls', landmark: 'Orders' }], form: 'range', range: '1–5 of 5', landmark: null,
    }),
    one('a-total-of-0', [pager(), read('form', 'landmark', 'warned'), set({ total: '0' })], {
      readings: [{ form: 'controls', landmark: 'Orders', warned: false }], form: 'none', range: null, landmark: null,
      warned: false,
    }),
    one('no-label', [pager({ label: null })], { landmark: '', warned: true, form: 'controls' }),
    one('the-focus-on-next-when-it-turns-unavailable', [
      pager({ page: '24' }), tabTo('next'), read('unavailable', 'focused'), set({ page: '25' }), enter,
    ], {
      readings: [{ unavailable: [], focused: 'next' }], unavailable: ['next'], focused: 'next', events: [],
    }),
    one('the-focus-on-previous-when-it-turns-unavailable', [
      pager({ page: '2' }), tabTo('previous'), read('unavailable', 'focused'), set({ page: '1' }), enter,
    ], {
      readings: [{ unavailable: [], focused: 'previous' }], unavailable: ['previous'], focused: 'previous', events: [],
    }),
    one('the-controls-that-go-take-the-focus-with-them', [
      pager(), tabTo('next'), read('focused'), set({ total: '5' }),
    ], { readings: [{ focused: 'next' }], form: 'range', focused: null }),
    one('a-total-of-0-takes-the-focus-with-it', [
      pager(), tabTo('next'), read('focused', 'form'), set({ total: '0' }),
    ], { readings: [{ focused: 'next', form: 'controls' }], form: 'none', focused: null }),
    one('the-last-page-without-a-total', [
      open({ page: '3' }), read('unavailable', 'range'), set({ last: true }), press('next'),
    ], {
      readings: [{ unavailable: [], range: '41–60' }], unavailable: ['next'], range: 'from 41', events: [],
    }),
    one('last-counts-for-nothing-with-a-total', [pager({ last: true })], {
      unavailable: ['previous'], range: '1–20 of 500',
    }),

    // PG-3 Range.
    one('a-full-page', [pager({ page: '2' })], { range: '21–40 of 500' }),
    one('a-short-last-page', [pager({ page: '3', total: '50' })], { range: '41–50 of 50' }),
    one('one-record-on-the-last-page', [pager({ page: '3', total: '41' })], { range: '41 of 41' }),
    one('a-page-without-a-total', [open({ page: '3' })], { range: '41–60' }),
    one('the-last-page-without-a-total-says-from', [open({ page: '3', last: true })], { range: 'from 41' }),
    one('one-page-without-a-total', [open({ page: '1' }), read('form'), set({ last: true })], {
      readings: [{ form: 'controls' }], form: 'range', range: 'from 1',
    }),
    one('thousands-in-english', [pager({ page: '51', total: '5000' })], { range: '1,001–1,020 of 5,000' }),
    one('thousands-in-german', [pager({ page: '51', total: '5000' }, { lang: 'de' })], {
      rangeNumbers: ['1.001', '1.020', '5.000'],
    }),

    // PG-4 A press.
    one('a-press-asks-and-changes-nothing', [pager({ page: '3' }), press('next')], {
      roles: { previous: 'button', next: 'button' }, events: [asked(4)], range: '41–60 of 500', said: [], warned: false,
    }),
    one('previous-asks-for-the-page-before', [pager({ page: '3' }), press('previous')], {
      events: [asked(2)], range: '41–60 of 500',
    }),
    one('two-presses-before-the-host-answers', [pager({ page: '3' }), press('next'), press('next')], {
      events: [asked(4), asked(4)], range: '41–60 of 500',
    }),
    one('the-host-sets-the-page', [pager({ page: '3' }), press('next'), read('range'), setProperty({ page: 4 })], {
      readings: [{ range: '41–60 of 500' }], range: '61–80 of 500', events: [asked(4)],
    }),
    one('the-event-bubbles', [pager({ page: '3' }), press('next')], {
      events: [asked(4)], aroundEvents: [asked(4)],
    }),

    // PG-5 Links.
    one('the-controls-are-links', [pager({ page: '3', param: 'page' }, { address })], {
      roles: { previous: 'link', next: 'link' }, goes: { previous: at(2), next: at(4) },
    }),
    one('a-link-without-a-query', [pager({ page: '2', param: 'page' }, { address: '/orders' })], {
      goes: { previous: '/orders?page=1', next: '/orders?page=3' },
    }),
    one('a-parameter-of-another-name', [pager({ page: '2', param: 'p' }, { address: '/orders?page=9' })], {
      goes: { previous: '/orders?p=1&page=9', next: '/orders?p=3&page=9' },
    }),
    one('a-query-with-signs-in-a-value', [pager({ page: '3', param: 'page' }, { address: '/orders?tag=a?b&page=3&rule=x=y' })], {
      goes: { previous: '/orders?page=2&rule=x=y&tag=a?b', next: '/orders?page=4&rule=x=y&tag=a?b' },
    }),
    one('a-query-with-an-ampersand-in-a-value', [pager({ page: '3', param: 'page' }, { address: '/orders?tag=a%26z%3Db&page=3' })], {
      goes: { previous: '/orders?page=2&tag=a%26z=b', next: '/orders?page=4&tag=a%26z=b' },
    }),
    one('the-old-parameter-in-another-spelling', [pager({ page: '3', param: 'page' }, { address: '/orders?%70age=3&tag=a' })], {
      goes: { previous: '/orders?page=2&tag=a', next: '/orders?page=4&tag=a' },
    }),
    one('a-query-with-a-number-sign-and-a-percent-sign', [
      pager({ page: '3', param: 'page' }, { address: '/orders?a%3Db=1&page=3&rate=5%25&tag=x%23y' }),
    ], {
      goes: { previous: '/orders?a%3Db=1&page=2&rate=5%25&tag=x%23y', next: '/orders?a%3Db=1&page=4&rate=5%25&tag=x%23y' },
    }),
    one('following-a-link-sends-no-event',[pager({ page: '3', param: 'page' }, { address }), press('next')], {
      clicks: ['next'], followed: [at(4)], cancelledBefore: [], events: [], range: '41–60 of 500',
    }),
    one('the-page-cancels-the-click', [
      pager({ page: '3', param: 'page' }, { address, cancels: ['next'] }), press('next'),
    ], { clicks: ['next'], followed: [], events: [] }),
    one('a-link-that-is-not-available', [pager({ param: 'page' }, { address }), press('previous')], {
      goes: { previous: null, next: at(2) }, unavailable: ['previous'], stops: ['next'], followed: [], events: [],
    }),
    one('the-focus-on-a-link-that-turns-unavailable', [
      pager({ page: '24', param: 'page' }, { address }), tabTo('next'), read('focused', 'goes'), set({ page: '25' }),
    ], {
      readings: [{ focused: 'next', goes: { previous: at(23), next: at(25) } }],
      goes: { previous: at(24), next: null }, unavailable: ['next'], focused: 'next',
      same: { previous: true, next: true },
    }),

    // PG-6 After a change.
    one('the-first-drawing-says-nothing', [pager({ page: '3' })], { range: '41–60 of 500', said: [] }),
    one('a-change-is-said-once', [pager(), read('said'), set({ page: '3' })], {
      readings: [{ said: [] }], range: '41–60 of 500', said: ['Page 3 of 25, 41–60 of 500'],
    }),
    one('the-same-value-says-nothing', [pager({ page: '3' }), set({ page: '3' })], {
      said: [], range: '41–60 of 500', warned: false,
    }),
    one('a-new-page-size-is-said', [pager(), read('said'), set({ 'page-size': '50' })], {
      readings: [{ said: [] }], range: '1–50 of 500', said: ['Page 1 of 10, 1–50 of 500'],
    }),
    one('a-new-total-is-said', [pager(), read('said'), set({ total: '480' })], {
      readings: [{ said: [] }], range: '1–20 of 480', said: ['Page 1 of 24, 1–20 of 480'],
    }),
    one('a-change-without-a-total-is-said', [open(), read('saidNumbers'), set({ page: '3' })], {
      readings: [{ saidNumbers: [] }], range: '41–60', saidNumbers: [['3', '41', '60']],
    }),
    one('the-focus-stays-on-next-to-the-last-page', [
      pager({ total: '60' }), tabTo('next'), enter, set({ page: '2' }), read('focused'), enter, set({ page: '3' }),
      read('focused'), enter,
    ], {
      readings: [{ focused: 'next' }, { focused: 'next' }], events: [asked(2), asked(3)], focused: 'next',
      unavailable: ['next'], same: { previous: true, next: true },
    }),
    one('the-focus-elsewhere-stays', [pager(), press('field'), set({ page: '2' })], {
      focused: 'field', range: '21–40 of 500',
    }),
    one('the-focus-on-a-number-that-stays', [
      pages(100, 1), tabTo('page-100'), read('focused'), set({ page: '50' }),
    ], { readings: [{ focused: 'page-100' }], places: [1, G, 49, 50, 51, G, 100], focused: 'page-100' }),
    one('the-focus-on-a-number-that-goes', [
      pages(100, 1), tabTo('page-2'), read('focused'), set({ page: '50' }),
    ], { readings: [{ focused: 'page-2' }], places: [1, G, 49, 50, 51, G, 100], focused: 'page-50' }),

    // PG-7 Numbers.
    one('two-pages', [pages(2, 1)], { places: [1, 2], numberNames: names(1, 2), current: [1] }),
    one('seven-pages-at-the-start', [pages(7, 1)], { places: [1, 2, 3, 4, 5, 6, 7], current: [1] }),
    one('seven-pages-at-the-end', [pages(7, 7)], { places: [1, 2, 3, 4, 5, 6, 7], current: [7] }),
    one('eight-pages-at-the-start', [pages(8, 1)], { places: [1, 2, 3, 4, 5, G, 8], current: [1] }),
    one('eight-pages-past-the-middle', [pages(8, 5)], { places: [1, G, 4, 5, 6, 7, 8], current: [5] }),
    one('a-hundred-pages-at-the-start', [pages(100, 1)], {
      places: [1, 2, 3, 4, 5, G, 100], numberNames: names(1, 2, 3, 4, 5, 100), current: [1], gapsTold: 0,
    }),
    one('a-hundred-pages-near-the-start', [pages(100, 4)], { places: [1, 2, 3, 4, 5, G, 100], current: [4] }),
    one('a-hundred-pages-in-the-middle', [pages(100, 50)], {
      places: [1, G, 49, 50, 51, G, 100], numberNames: names(1, 49, 50, 51, 100), current: [50], gapsTold: 0,
    }),
    one('a-hundred-pages-near-the-end', [pages(100, 97)], { places: [1, G, 96, 97, 98, 99, 100], current: [97] }),
    one('a-hundred-pages-at-the-end', [pages(100, 100)], { places: [1, G, 96, 97, 98, 99, 100], current: [100] }),
    one('a-very-large-total', [numbered({ page: '2147483648', 'page-size': '1', total: '4294967296' })], {
      form: 'controls', range: '2,147,483,648 of 4,294,967,296',
      places: [1, G, 2147483647, 2147483648, 2147483649, G, 4294967296], warned: false,
    }),
    one('as-many-places-on-every-page', [
      pages(100, 1), read('places'), set({ page: '4' }), read('places'), set({ page: '5' }), read('places'),
      set({ page: '97' }),
    ], {
      readings: [
        { places: [1, 2, 3, 4, 5, G, 100] }, { places: [1, 2, 3, 4, 5, G, 100] }, { places: [1, G, 4, 5, 6, G, 100] },
      ],
      places: [1, G, 96, 97, 98, 99, 100],
    }),
    one('one-page-has-no-numbers', [pages(2, 1), read('places'), set({ total: '20' })], {
      readings: [{ places: [1, 2] }], places: [], form: 'range',
    }),
    one('a-number-asks-for-its-page', [pages(100, 50), press('page-51')], {
      events: [asked(51)], range: '981–1,000 of 2,000', current: [50],
    }),
    one('a-press-on-the-current-number-and-on-the-sign', [pages(100, 50), press('page-50'), press(G)], {
      events: [], stops: ['previous', 'page-1', 'page-49', 'page-50', 'page-51', 'page-100', 'next'],
    }),
    one('the-numbers-are-links', [numbered({ param: 'page', total: '60' }, { address: '/orders' })], {
      numberGoes: ['/orders?page=1', '/orders?page=2', '/orders?page=3'], current: [1],
    }),
    one('a-row-of-numbers-that-just-fits', [pages(100, 50, { room: 'just' })], {
      places: [1, G, 49, 50, 51, G, 100], range: '981–1,000 of 2,000',
    }),
    one('no-room-for-the-numbers', [pages(100, 50), read('places'), room('short')], {
      readings: [{ places: [1, G, 49, 50, 51, G, 100] }], places: [], form: 'controls', range: '981–1,000 of 2,000',
      roles: { previous: 'button', next: 'button' },
    }),
    one('room-again', [pages(100, 50, { room: 'short' }), read('places'), room('wide')], {
      readings: [{ places: [] }], places: [1, G, 49, 50, 51, G, 100],
    }),
    one('the-focus-when-the-numbers-go', [pages(100, 50), tabTo('page-49'), read('focused', 'places'), room('short')], {
      readings: [{ focused: 'page-49', places: [1, G, 49, 50, 51, G, 100] }], places: [], focused: 'next',
    }),
    one('the-focus-when-the-numbers-go-on-the-last-page', [
      pages(100, 100), tabTo('page-99'), read('focused'), room('short'),
    ], { readings: [{ focused: 'page-99' }], places: [], focused: 'previous' }),
    one('numbered-without-a-total', [open({ numbered: true, page: '2' }), press('next')], {
      places: [], form: 'controls', warned: true, events: [asked(3)],
    }),

    // PG-8 Shared.
    one('a-label-with-markup-stays-words', [pager({ label: '<b>Orders</b>' })], {
      landmark: '<b>Orders</b>', noElement: ['b'],
    }),
    one('the-size-of-the-controls', [pages(100, 50)], { places: [1, G, 49, 50, 51, G, 100], smallTargets: [] }),
    one('the-names-for-styling', [pages(100, 50), read('pieces'), set({ total: '20', page: '1' })], {
      readings: [{ pieces: ['pagination', 'range', 'previous', 'next', 'page', 'gap'] }], pieces: ['pagination', 'range'],
    }),
  ],
};
