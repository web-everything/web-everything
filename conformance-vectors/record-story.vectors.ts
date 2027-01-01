/**
 * Behavioral conformance vectors for Record Story, a record list whose entries have a time (RO-1 to RO-10).
 * Steps and keys: `record-story-harness-contract.md`.
 */
import type { ConformanceStep, ConformanceVectorSuite } from './schema.js';

const contract = '@webeverything/record-story';

/** A time on the second or a later day of March 2026, in UTC. */
const at = (time: string, day = 2) => `2026-03-0${day}T${time}:00Z`;

/** One row (`we-record-row`) of a story. Its `id` is only how a case and a driver name it. */
const row = (id: string, attributes: Record<string, string>, properties: Record<string, unknown> = {}) => ({
  id,
  attributes: { title: `Try ${id.slice(1)}`, ...attributes },
  properties,
});
type Row = ReturnType<typeof row>;

/** Rows `e1`, `e2` and so on, one for each time, all on one day. */
const atTimes = (...times: string[]) => times.map((time, i) => row(`e${i + 1}`, { at: at(time) }));

interface Given {
  readonly attributes?: Record<string, string | undefined>;
  readonly width?: number;
  readonly readerZone?: string;
  readonly then?: ConformanceStep[];
}

const story = (id: string, rows: Row[], expect: Record<string, unknown>, given: Given = {}) => {
  const deep = Object.keys(expect).filter((key) => expect[key] !== null && typeof expect[key] === 'object');
  return {
    id: `record-story/entries/${id}`,
    contract,
    steps: [{
      do: 'render',
      width: given.width ?? 800,
      readerZone: given.readerZone ?? 'UTC',
      // An attribute given as `undefined` is not set at all.
      attributes: Object.fromEntries(Object.entries({ label: 'Tries', zone: 'UTC', ...given.attributes })
        .filter(([, value]) => value !== undefined)),
      rows,
    }, ...(given.then ?? [])],
    expect: { ...expect, matchers: Object.fromEntries(deep.map((key) => [key, 'deep-equal' as const])) },
    observeVia: Object.keys(expect),
  };
};

const read = (...of: string[]): ConformanceStep => ({ do: 'read', of });
const set = (attributes: Record<string, string | null>, rows: { id: string; properties: Record<string, unknown> }[] = []): ConformanceStep =>
  ({ do: 'set', attributes, rows });

const hidden = { reason: 'hidden' };

const twoDays = [row('e1', { at: at('09:00') }), row('e2', { at: at('11:00') }), row('e3', { at: at('10:00', 3) })];
/** Three hours lie between the two. */
const apart = atTimes('09:00', '12:00');
const linked = atTimes('09:00', '10:00').map((one) => ({
  ...one, attributes: { ...one.attributes, href: `/tries/${one.id.slice(1)}` },
}));

export const recordStorySuite: ConformanceVectorSuite = {
  standard: 'record-story',
  contract,
  vectors: [
    // RO-1, and the row as in a Record List.
    story('a-named-ordered-list', atTimes('09:00', '10:00'), {
      lists: [['e1', 'e2']], listNames: ['Tries'], ordered: true, groupName: null, warned: false,
    }),
    story('a-missing-label-is-warned', atTimes('09:00', '10:00'), {
      lists: [['e1', 'e2']], warned: true,
    }, { attributes: { label: undefined } }),
    story('a-row-reads-as-in-a-list', [
      row('e1', { at: at('09:00'), note: 'In checkout', state: 'Failed', href: '/tries/1', action: 'Review', 'action-href': '/reviews/1' },
        { notes: ['Holds 3 steps'] }),
    ], {
      textInOrder: ['Try 1', 'In checkout', 'Holds 3 steps', 'Failed', 'Review'],
      tabStops: ['Try 1', 'Review: Try 1'], timeFirst: ['e1'],
    }),
    story('a-refused-link-and-a-hidden-title-as-in-a-list', [
      row('e1', { at: at('09:00'), href: '/tries/1' }, { link: false }),
      row('e2', { at: at('10:00') }, { absence: hidden }),
    ], {
      tabStops: [], text: ['Try 1'], noText: ['Try 2'], saysRefused: ['e1'], hiddenTitles: ['e2'],
      when: { e1: '2026-03-02 09:00', e2: '2026-03-02 10:00' },
    }),

    story('a-hidden-title-is-given-away-nowhere', [
      row('e1', { at: at('09:00') }, { absence: hidden }),
      row('e2', { at: at('10:00'), href: '/tries/2', action: 'Review', 'action-href': '/reviews/2' }, { absence: hidden }),
    ], {
      hiddenTitles: ['e1', 'e2'], noText: ['Try 1', 'Try 2'], text: ['Review'], nowhere: ['Try 1', 'Try 2', '/tries/2'],
    }),

    // RO-2: time.
    story('a-time-with-an-offset-is-written-in-the-parts-zone', [
      row('e1', { at: '2026-03-02T09:00:00+02:00' }),
    ], {
      when: { e1: '2026-03-02 16:00' }, machine: { e1: '2026-03-02T07:00Z' }, timeFirst: ['e1'], headings: [],
    }, { attributes: { zone: 'Asia/Tokyo' }, readerZone: 'America/New_York' }),
    story('an-unknown-zone-is-said', atTimes('09:00'), {
      when: { e1: '2026-03-02 18:00' }, zoneSaid: { unknown: true, readers: true },
    }, { attributes: { zone: 'Moon/Base' }, readerZone: 'Asia/Tokyo' }),
    story('a-time-without-an-offset-is-unreadable', [
      row('e1', { at: at('09:00') }), row('e2', { at: '2026-03-02T10:00:00' }), row('e3', { at: '2026-02-30T10:00:00Z' }),
    ], {
      lists: [['e1', 'e2', 'e3']], when: { e1: '2026-03-02 09:00', e2: 'unreadable', e3: 'unreadable' },
      machine: { e1: '2026-03-02T09:00Z' },
    }),
    story('a-date-alone-stays-a-date', [row('e1', { at: '2026-03-02' })], {
      when: { e1: '2026-03-02' }, machine: { e1: '2026-03-02' },
    }, { attributes: { zone: 'America/New_York' }, readerZone: 'America/New_York' }),
    story('until-says-how-long', [
      row('e1', { at: '2026-03-02T10:00:00+01:00', until: '2026-03-02T11:00:00Z' }), row('e2', { at: at('12:00') }),
    ], {
      when: { e1: '2026-03-02 09:00', e2: '2026-03-02 12:00' }, took: { e1: 7200 }, goesOn: [],
    }),
    story('an-end-before-its-start-is-unreadable', [
      row('e1', { at: at('11:00'), until: at('09:00') }),
    ], {
      when: { e1: '2026-03-02 11:00' }, took: {}, ends: { e1: 'unreadable' },
    }),
    story('ongoing-says-that-it-goes-on', [
      row('e1', { at: at('08:00') }), row('e2', { at: at('09:00'), 'goes-on': '' }),
    ], {
      goesOn: ['e2'], took: {}, changed: false,
    }, { then: [{ do: 'wait', seconds: 7200 }] }),
    story('an-end-and-ongoing-both-given', [
      row('e1', { at: at('09:00'), until: at('11:00'), 'goes-on': '' }),
    ], {
      took: { e1: 7200 }, goesOn: [],
    }),

    // RO-3: a time that is not there.
    story('a-missing-time-keeps-its-place', [
      row('e1', { at: at('09:00') }), row('e2', {}), row('e3', { at: at('11:00') }),
    ], {
      lists: [['e1', 'e2', 'e3']], when: { e1: '2026-03-02 09:00', e2: 'none', e3: '2026-03-02 11:00' }, warned: false,
    }),
    story('an-unknown-time-says-why', [
      row('e1', { at: at('09:00') }), row('e2', {}, { absence: { at: { reason: 'unknown' } } }),
    ], {
      lists: [['e1', 'e2']], when: { e1: '2026-03-02 09:00', e2: 'unknown' },
    }),
    story('a-hidden-time-is-given-away-nowhere', [
      row('e1', { at: at('09:00') }),
      row('e2', { at: '2026-03-07T04:05:00Z', until: '2026-03-09T05:05:00Z' }, { absence: { at: hidden } }),
      row('e3', { at: at('12:00') }),
    ], {
      lists: [['e1', 'e2', 'e3']], when: { e1: '2026-03-02 09:00', e2: 'hidden', e3: '2026-03-02 12:00' },
      machine: { e1: '2026-03-02T09:00Z', e3: '2026-03-02T12:00Z' }, took: {}, gaps: [], headings: [],
      nowhere: ['2026-03-07', '04:05', 'March 7', 'Mar 7'],
    }, { attributes: { 'gap-over': '3600' } }),
    story('a-time-hidden-later-is-taken-away', [
      row('e1', { at: at('09:00') }), row('e2', { at: '2026-03-07T04:05:00Z' }),
    ], {
      readings: [{ when: { e1: '09:00', e2: '04:05' }, headings: [{ day: '2026-03-02', level: 3 }, { day: '2026-03-07', level: 3 }] }],
      when: { e1: '2026-03-02 09:00', e2: 'hidden' }, headings: [], machine: { e1: '2026-03-02T09:00Z' },
      nowhere: ['2026-03-07', '04:05', 'March 7', 'Mar 7'],
    }, { then: [read('when', 'headings'), set({}, [{ id: 'e2', properties: { absence: { at: hidden } } }])] }),
    story('a-hidden-end-gives-no-length', [
      row('e1', { at: at('09:00'), until: at('11:00') }, { absence: { until: hidden } }), row('e2', { at: at('16:00') }),
    ], {
      when: { e1: '2026-03-02 09:00', e2: '2026-03-02 16:00' }, ends: { e1: 'hidden' }, took: {}, gaps: [],
      nowhere: ['11:00'],
    }, { attributes: { 'gap-over': '3600' } }),
    story('an-unreadable-time-keeps-its-place', [
      row('e1', { at: at('09:00') }), row('e2', { at: 'soon' }), row('e3', { at: at('11:00'), until: 'later' }),
    ], {
      lists: [['e1', 'e2', 'e3']], when: { e1: '2026-03-02 09:00', e2: 'unreadable', e3: '2026-03-02 11:00' },
      ends: { e3: 'unreadable' }, took: {},
    }),

    // RO-4: order.
    story('oldest-first-when-no-order-is-given', atTimes('09:00', '10:00', '11:00'), {
      lists: [['e1', 'e2', 'e3']], warned: false,
    }),
    story('newest-first-as-the-page-gives-it', atTimes('11:00', '10:00', '09:00'), {
      lists: [['e1', 'e2', 'e3']], warned: false,
    }, { attributes: { order: 'newest-first' } }),
    story('an-entry-against-the-order-stays', atTimes('09:00', '12:00', '08:00', '14:00', '18:00'), {
      lists: [['e1', 'e2', 'e3', 'e4', 'e5']], gaps: [{ before: 'e2', seconds: 10800 }, { before: 'e5', seconds: 14400 }],
      warned: true,
    }, { attributes: { 'gap-over': '3600' } }),
    story('two-entries-at-one-time', atTimes('09:00', '09:00'), {
      lists: [['e1', 'e2']], when: { e1: '2026-03-02 09:00', e2: '2026-03-02 09:00' }, warned: false,
    }),

    // RO-5: days.
    story('two-days-stand-under-their-headings', twoDays, {
      headings: [{ day: '2026-03-02', level: 3 }, { day: '2026-03-03', level: 3 }], lists: [['e1', 'e2'], ['e3']],
      listNames: ['2026-03-02', '2026-03-03'], groupName: 'Tries', ordered: true,
      when: { e1: '09:00', e2: '11:00', e3: '10:00' },
    }),
    story('one-day-has-no-heading', atTimes('09:00', '10:00'), {
      headings: [], lists: [['e1', 'e2']], listNames: ['Tries'], groupName: null,
      when: { e1: '2026-03-02 09:00', e2: '2026-03-02 10:00' },
    }),
    story('days-off-takes-the-headings-away', twoDays, {
      readings: [{ headings: [{ day: '2026-03-02', level: 3 }, { day: '2026-03-03', level: 3 }] }],
      headings: [], lists: [['e1', 'e2', 'e3']], listNames: ['Tries'], groupName: null,
      when: { e1: '2026-03-02 09:00', e2: '2026-03-02 11:00', e3: '2026-03-03 10:00' },
    }, { then: [read('headings'), set({ days: 'off' })] }),
    story('the-level-of-the-day-headings', twoDays, {
      headings: [{ day: '2026-03-02', level: 5 }, { day: '2026-03-03', level: 5 }],
    }, { attributes: { 'heading-level': '5' } }),
    story('midnight-of-the-parts-zone-divides-the-days', [
      row('e1', { at: at('23:30') }), row('e2', { at: at('00:30', 3) }),
    ], {
      headings: [{ day: '2026-03-02', level: 3 }, { day: '2026-03-03', level: 3 }], lists: [['e1'], ['e2']],
      when: { e1: '23:30', e2: '00:30' },
    }, { readerZone: 'America/New_York' }),
    story('an-entry-without-a-time-stays-under-the-day-before-it', [
      row('e1', { at: at('09:00') }), row('e2', {}), row('e3', { at: at('10:00', 3) }),
    ], {
      headings: [{ day: '2026-03-02', level: 3 }, { day: '2026-03-03', level: 3 }], lists: [['e1', 'e2'], ['e3']],
      when: { e1: '09:00', e2: 'none', e3: '10:00' },
    }),
    story('a-first-entry-without-a-readable-time-stands-under-the-first-day', [
      row('e1', { at: 'soon' }), row('e2', { at: at('09:00') }), row('e3', { at: at('10:00', 3) }),
    ], {
      headings: [{ day: '2026-03-02', level: 3 }, { day: '2026-03-03', level: 3 }], lists: [['e1', 'e2'], ['e3']],
      when: { e1: 'unreadable', e2: '09:00', e3: '10:00' },
    }),
    story('a-date-alone-under-its-day', [
      row('e1', { at: '2026-03-02' }), row('e2', { at: at('10:00', 3) }),
    ], {
      headings: [{ day: '2026-03-02', level: 3 }, { day: '2026-03-03', level: 3 }], lists: [['e1'], ['e2']],
      when: { e1: '', e2: '10:00' }, machine: { e1: '2026-03-02', e2: '2026-03-03T10:00Z' },
    }),
    story('days-newest-first', [...twoDays].reverse(), {
      headings: [{ day: '2026-03-03', level: 3 }, { day: '2026-03-02', level: 3 }], lists: [['e3'], ['e2', 'e1']],
      warned: false,
    }, { attributes: { order: 'newest-first' } }),

    // RO-6: gaps.
    story('a-stretch-of-exactly-gap-over-is-not-said', atTimes('09:00', '11:00', '14:00'), {
      gaps: [{ before: 'e3', seconds: 10800 }], gapsToldFirst: ['e3'], gapsBetween: ['e3'], lists: [['e1', 'e2', 'e3']],
      timeFirst: ['e1', 'e2', 'e3'],
    }, { attributes: { 'gap-over': '7200' } }),
    story('a-stretch-just-over-gap-over-is-said', atTimes('09:00', '11:00'), {
      gaps: [{ before: 'e2', seconds: 7200 }],
    }, { attributes: { 'gap-over': '7199' } }),
    story('without-gap-over-no-gap-is-said', apart, {
      readings: [{ gaps: [{ before: 'e2', seconds: 10800 }] }], gaps: [], warned: false,
    }, { attributes: { 'gap-over': '3600' }, then: [read('gaps'), set({ 'gap-over': null })] }),
    story('an-unreadable-gap-over-counts-as-not-given', apart, {
      readings: [{ gaps: [{ before: 'e2', seconds: 10800 }], warned: false }], gaps: [], warned: true,
    }, { attributes: { 'gap-over': '3600' }, then: [read('gaps', 'warned'), set({ 'gap-over': 'an hour' })] }),
    story('a-gap-over-a-change-of-day', [row('e1', { at: at('20:00') }), row('e2', { at: at('08:00', 3) })], {
      gaps: [{ before: 'e2', seconds: 43200 }], gapsToldFirst: ['e2'], gapsBetween: ['e2'], lists: [['e1'], ['e2']],
    }, { attributes: { 'gap-over': '3600' } }),
    story('a-gap-newest-first', atTimes('18:00', '17:00', '12:00'), {
      gaps: [{ before: 'e3', seconds: 18000 }], gapsToldFirst: ['e3'], gapsBetween: ['e3'],
    }, { attributes: { order: 'newest-first', 'gap-over': '3600' } }),
    story('a-gap-after-an-entry-inside-a-longer-one', [
      row('e1', { at: at('09:00'), until: at('17:00') }), row('e2', { at: at('10:00'), until: at('11:00') }),
      row('e3', { at: at('19:00') }),
    ], {
      gaps: [{ before: 'e3', seconds: 7200 }], took: { e1: 28800, e2: 3600 },
    }, { attributes: { 'gap-over': '3600' } }),
    story('no-gap-beside-a-missing-time', [
      row('e1', { at: at('09:00') }), row('e2', {}), row('e3', { at: at('15:00') }), row('e4', { at: at('19:00') }),
    ], {
      gaps: [{ before: 'e4', seconds: 14400 }],
    }, { attributes: { 'gap-over': '3600' } }),
    story('an-end-counts-though-its-start-is-missing', [
      row('e1', { until: at('20:00') }), row('e2', { at: at('09:00') }), row('e3', { at: at('18:00') }),
      row('e4', { at: at('23:00') }), row('e5', { at: at('23:10'), until: at('02:00', 3) }, { absence: { at: hidden } }),
      row('e6', { at: at('23:30') }), row('e7', { at: at('05:00', 3) }),
    ], {
      gaps: [{ before: 'e4', seconds: 10800 }, { before: 'e7', seconds: 10800 }],
    }, { attributes: { 'gap-over': '3600' } }),
    story('no-gap-after-an-end-that-cannot-be-read', [
      row('e1', { at: at('09:00'), until: 'later' }), row('e2', { at: at('15:00') }), row('e3', { at: at('19:00') }),
    ], {
      gaps: [{ before: 'e3', seconds: 14400 }], ends: { e1: 'unreadable' },
    }, { attributes: { 'gap-over': '3600' } }),
    story('no-gap-until-the-day-of-an-end-is-over', [
      row('e1', { at: at('09:00'), until: '2026-03-04' }), row('e2', { at: at('09:00', 3) }),
      row('e3', { at: at('20:00', 3) }), row('e4', { at: at('09:00', 5) }), row('e5', { at: at('20:00', 5) }),
    ], {
      gaps: [{ before: 'e5', seconds: 39600 }],
    }, { attributes: { 'gap-over': '3600' } }),
    story('no-gap-beside-a-date-alone', [
      row('e1', { at: at('09:00') }), row('e2', { at: '2026-03-03' }), row('e3', { at: at('09:00', 3) }),
      row('e4', { at: at('13:00', 3) }),
    ], {
      gaps: [{ before: 'e4', seconds: 14400 }],
    }, { attributes: { 'gap-over': '3600' } }),
    story('no-gap-after-the-start-of-an-ongoing-entry', [
      row('e1', { at: at('08:00') }), row('e2', { at: at('12:00'), 'goes-on': '' }), row('e3', { at: at('14:00') }),
      row('e4', { at: at('20:00') }),
    ], {
      gaps: [{ before: 'e2', seconds: 14400 }], goesOn: ['e2'],
    }, { attributes: { 'gap-over': '3600' } }),

    // RO-7: cut.
    story('earlier-entries-left-out', apart, {
      cuts: [{ place: 'above', end: 'older', count: 12 }], lists: [['e1', 'e2']], gaps: [{ before: 'e2', seconds: 10800 }],
    }, { attributes: { before: '12', 'gap-over': '3600' } }),
    story('newer-entries-left-out', atTimes('09:00', '10:00'), {
      cuts: [{ place: 'below', end: 'newer', count: 3 }], lists: [['e1', 'e2']],
    }, { attributes: { after: '3' } }),
    story('both-ends-left-out-newest-first', atTimes('12:00', '09:00'), {
      cuts: [{ place: 'above', end: 'newer', count: 3 }, { place: 'below', end: 'older', count: 12 }],
      gaps: [{ before: 'e2', seconds: 10800 }], lists: [['e1', 'e2']],
    }, { attributes: { order: 'newest-first', before: '12', after: '3', 'gap-over': '3600' } }),
    story('a-count-that-cannot-be-read', atTimes('09:00', '10:00'), {
      cuts: [{ place: 'above', end: 'older', count: 'unknown' }],
    }, { attributes: { before: 'many' } }),

    // RO-8: who.
    story('who-stands-before-the-title-each-time', [
      row('e1', { at: at('09:00'), who: 'Ada Kerr' }), row('e2', { at: at('10:00'), who: 'Ada Kerr' }),
      row('e3', { at: at('11:00') }),
    ], {
      who: { e1: 'Ada Kerr', e2: 'Ada Kerr' }, whoBeforeTitle: ['e1', 'e2'], timeFirst: ['e1', 'e2', 'e3'],
    }),
    story('a-hidden-who-is-said-to-be-hidden', [
      row('e1', { at: at('09:00'), who: 'Ada Kerr' }, { absence: { who: hidden } }),
    ], {
      who: { e1: 'hidden' }, whoBeforeTitle: ['e1'], nowhere: ['Ada Kerr'], when: { e1: '2026-03-02 09:00' },
    }),

    // RV-1: `hidden: true` hides as much as the reason does.
    story('hidden-said-by-a-flag-hides-too', [
      row('e1', { at: at('09:00') }, { absence: { hidden: true } }),
      row('e2', { at: '2026-03-07T04:05:00Z' }, { absence: { at: { hidden: true } } }),
      row('e3', { at: at('12:00'), until: at('13:17'), who: 'Ada Kerr' }, { absence: { until: { hidden: true }, who: { hidden: true } } }),
    ], {
      hiddenTitles: ['e1'], noText: ['Try 1'], when: { e1: '2026-03-02 09:00', e2: 'hidden', e3: '2026-03-02 12:00' },
      ends: { e3: 'hidden' }, took: {}, who: { e3: 'hidden' }, headings: [],
      nowhere: ['2026-03-07', '04:05', 'March 7', 'Mar 7', '13:17', 'Ada Kerr'],
    }),

    // RO-9: empty and changes.
    story('empty-says-the-pages-words', [], {
      emptySaid: 'No tries yet', lists: [],
    }, { attributes: { empty: 'No tries yet' } }),
    story('empty-without-words-says-that-nothing-is-recorded', [], {
      emptySaid: 'own', lists: [],
    }),
    story('the-words-for-empty-with-markup-stay-words', [], {
      emptySaid: '<s>No tries yet</s>', noElement: ['s'],
    }, { attributes: { empty: '<s>No tries yet</s>' } }),
    story('entries-added-keep-the-focus-and-the-place', linked, {
      lists: [['e1', 'e2', 'e3']], focused: 'e2', placeKept: true, announced: [], emptySaid: null,
    }, { then: [{ do: 'focus', row: 'e2' }, { do: 'add', at: 'end', rows: [row('e3', { at: at('11:00') })] }] }),
    story('entries-added-above-the-focus', [...linked].reverse(), {
      lists: [['e3'], ['e2', 'e1']], headings: [{ day: '2026-03-03', level: 3 }, { day: '2026-03-02', level: 3 }],
      focused: 'e1', placeKept: true, announced: [],
    }, {
      attributes: { order: 'newest-first' },
      then: [{ do: 'focus', row: 'e1' }, { do: 'add', at: 'start', rows: [row('e3', { at: at('11:00', 3) })] }],
    }),
    // RO-7: more entries at the older end, after a press for more (RL-9).
    story('earlier-entries-shown-stand-above-in-their-order', [
      row('e3', { at: at('11:00') }), row('e4', { at: at('12:00') }),
    ], {
      readings: [{ lists: [['e3', 'e4']], cuts: [{ place: 'above', end: 'older', count: 2 }] }],
      lists: [['e1', 'e2', 'e3', 'e4']], cuts: [], entryFocused: 'e1', warned: false,
    }, {
      attributes: { before: '2' },
      then: [read('lists', 'cuts'), {
        do: 'add', at: 'start', rows: atTimes('09:00', '10:00'), attributes: { before: null }, focus: 'e1',
      }],
    }),
    story('earlier-entries-shown-stand-below-in-their-order-newest-first', atTimes('12:00', '11:00'), {
      readings: [{ lists: [['e1', 'e2']], cuts: [{ place: 'below', end: 'older', count: 5 }] }],
      lists: [['e1', 'e2', 'e3', 'e4']], cuts: [{ place: 'below', end: 'older', count: 3 }], entryFocused: 'e3', warned: false,
    }, {
      attributes: { order: 'newest-first', before: '5' },
      then: [read('lists', 'cuts'), {
        do: 'add', at: 'end', rows: [row('e3', { at: at('10:00') }), row('e4', { at: at('09:00') })],
        attributes: { before: '3' }, focus: 'e3',
      }],
    }),

    // RO-10: shared.
    story('words-with-markup-in-them-stay-words', [
      row('e1', { at: at('09:00'), who: '<i>Ada</i>', title: '<b>Packed</b>' }),
    ], {
      listNames: ['<u>Tries</u>'], who: { e1: '<i>Ada</i>' }, text: ['<i>Ada</i>', '<b>Packed</b>'],
      noElement: ['u', 'i', 'b'],
    }, { attributes: { label: '<u>Tries</u>' } }),
    story('a-narrow-window', [
      row('e1', { at: at('09:00'), title: 'price_rounding_for_checkout_totals_and_refunds_second_try', who: 'Ada Kerr', state: 'Failed' }),
      row('e2', { at: at('12:00') }),
    ], {
      timeAbove: ['e1', 'e2'], sideScroll: false, cutOff: false, gaps: [{ before: 'e2', seconds: 10800 }],
    }, { width: 320, attributes: { 'gap-over': '3600' } }),
    story('names-for-styling', [
      row('e1', { at: at('09:00') }), row('e2', { at: at('12:00') }), row('e3', { at: at('10:00', 3) }),
    ], {
      pieces: { day: 2, gap: 2, time: 3 },
    }, { attributes: { 'gap-over': '3600' } }),
    story('the-state-is-said-in-a-word', [
      row('e1', { at: at('09:00'), state: 'Failed', tone: 'error' }), row('e2', { at: at('10:00'), state: 'Passed', tone: 'success' }),
    ], {
      states: { e1: 'Failed', e2: 'Passed' },
    }),

    // The row's tone goes with a hidden title, as in a Record List (RL-4), unless a state word says the state.
    // e4 has a state word, so its own tone need not be said and may be (RV-5): `toneSaid` leaves it out either way.
    story('only-a-hidden-title-takes-the-tone', [
      row('e1', { at: at('09:00'), tone: 'error' }, { absence: hidden }),
      row('e2', { at: at('10:00'), title: '', tone: 'warning' }, { absence: { reason: 'unknown' } }),
      row('e3', { at: at('11:00'), tone: 'success' }),
      row('e4', { at: at('12:00'), tone: 'info', state: 'Failed' }, { absence: hidden }),
    ], {
      tonesMarked: { e2: 'warning', e3: 'success', e4: 'info' }, toneSaid: { e2: 'warning', e3: 'success' },
      looksToned: ['e2', 'e3', 'e4'], nowhere: ['error'],
    }),
  ],
};
