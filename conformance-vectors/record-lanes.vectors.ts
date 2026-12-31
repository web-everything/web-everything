/**
 * Behavioral conformance vectors for Record Lanes, from the lane rules (RN) of its page and the record value rules (RV)
 * and styling names (RS) of the Record Table page. Steps and keys: `record-lanes-harness-contract.md`.
 */
import type { ConformanceVectorSuite } from './schema.js';

const contract = '@webeverything/record-lanes';

type Extra = {
  width?: number; readerZone?: string; attributes?: Record<string, string>; properties?: Record<string, unknown>;
  /** Attributes to leave off the usual window and zone. */
  without?: string[];
};
/** One record: its lane, start, end and label, and whether it is said to be still running. */
type Mark = [unknown, unknown, unknown, unknown, (boolean | null)?];

/** A time on a day of March 2026, in UTC. */
const on = (day: number, hour = 0) => `2026-03-${String(day).padStart(2, '0')}T${String(hour).padStart(2, '0')}:00:00Z`;

const lists = (records: Mark[], properties: Record<string, unknown> = {}) => ({
  lanes: records.map((r) => r[0]),
  starts: records.map((r) => r[1]),
  ends: records.map((r) => r[2]),
  labels: records.map((r) => r[3]),
  opens: records.map((r) => r[4] ?? null),
  ...properties,
});

/** The usual window is the ten days from 1 March to 11 March 2026, written in UTC. */
const render = (records: Mark[], extra: Extra = {}) => ({
  do: 'render',
  width: extra.width ?? 800,
  ...(extra.readerZone ? { readerZone: extra.readerZone } : {}),
  attributes: Object.fromEntries(Object.entries({ label: 'Shifts', from: on(1), to: on(11), zone: 'UTC', ...extra.attributes })
    .filter(([name]) => !extra.without?.includes(name))),
  properties: lists(records, extra.properties),
});

const vector = (id: string, steps: ConformanceVectorSuite['vectors'][number]['steps'], expect: Record<string, unknown>) => {
  const deep = Object.keys(expect).filter((key) => typeof expect[key] === 'object' && expect[key] !== null);
  return {
    id: `record-lanes/${id}`,
    contract,
    steps,
    expect: { ...expect, matchers: Object.fromEntries(deep.map((key) => [key, 'deep-equal' as const])) },
    observeVia: Object.keys(expect),
  };
};

const lanes = (id: string, records: Mark[], expect: Record<string, unknown>, extra: Extra = {}) =>
  vector(id, [render(records, extra)], expect);

const hidden = { reason: 'hidden' };
const unknown = { reason: 'unknown' };
const one: Mark[] = [['Ada', on(2), on(4), 'Cover']];

const redraw = (
  id: string,
  keys: unknown[],
  next: { keys: unknown[]; labels: string[]; links: string[] },
  expect: Record<string, unknown>,
) => vector(`redraw/${id}`, [
  render([['Ada', on(2), on(3), 'Build'], ['Ada', on(5), on(6), 'Deploy']], {
    properties: { keys, links: ['/builds', '/deploys'] },
  }),
  { do: 'focus', record: 1 },
  { do: 'set', properties: { keys: next.keys, labels: next.labels, links: next.links } },
], expect);

export const recordLanesSuite: ConformanceVectorSuite = {
  standard: 'record-lanes',
  contract,
  vectors: [
    // Hidden values give nothing away.
    lanes('hidden/a-hidden-label-is-nowhere', [['Ada', on(2), on(4), 'Zed clinic'], ['Ada', on(5), on(6), 'Cover']], {
      rowLabels: [null, 'Cover'], nowhere: ['Zed clinic', 'zed-5521'], linkTargets: [],
    }, { properties: { absences: [hidden, null], links: ['/visits/zed-5521', null] } }),
    // A list of entries hides when any one of them says so, not only the first.
    lanes('hidden/a-hidden-entry-after-another-hides-too', [['Ada', on(2), on(4), 'Zed clinic'], ['Ada', on(5), on(6), 'Cover']], {
      rowLabels: [null, 'Cover'], reasonsSaid: ['hidden'], nowhere: ['Zed clinic', 'zed-5521'], linkTargets: [],
    }, { properties: { absences: [[unknown, hidden], null], links: ['/visits/zed-5521', null] } }),
    // An entry may say hidden without giving it as the reason.
    lanes('hidden/an-entry-with-hidden-true-hides-too', [['Ada', on(2), on(4), 'Zed clinic'], ['Ada', on(5), on(6), 'Cover']], {
      rowLabels: [null, 'Cover'], reasonsSaid: ['hidden'], nowhere: ['Zed clinic', 'zed-5521'], linkTargets: [],
    }, { properties: { absences: [{ hidden: true }, null], links: ['/visits/zed-5521', null] } }),
    lanes('values/each-reason-a-label-is-missing-is-said', [
      ['Ada', on(2), on(3), null], ['Ada', on(3), on(4), null], ['Ada', on(4), on(5), ''], ['Ada', on(5), on(6), { code: 7 }],
    ], {
      reasonsSaid: ['hidden', 'unknown', 'none', 'unreadable'],
    }, { properties: { absences: [hidden, unknown, null, null] } }),

    // Nothing dropped without a word.
    lanes('left-out/records-outside-the-window-are-counted', [
      ['Ada', on(12), on(13), 'Later'], ['Ada', '2026-02-02T00:00:00Z', '2026-02-03T00:00:00Z', 'Earlier'], ...one,
    ], { leftOut: { outside: 2 }, rowPlaces: [2] }),
    lanes('left-out/the-counts-of-the-host-are-said', one, {
      leftOut: { outside: 3, unreadable: 4, hidden: 5 },
    }, { attributes: { outside: '3', unreadable: '4', 'hidden-count': '5' } }),
    lanes('left-out/a-count-of-zero-is-not-said', one, {
      countsSaid: [],
    }, { attributes: { outside: '0', unreadable: '0', 'hidden-count': '0' } }),
    lanes('left-out/the-counts-of-the-host-and-the-part-are-added', [
      ['Ada', on(12), on(13), 'Later'], ['Ada', '2026-03-02T09:00:00', on(4), 'Loose'], ...one,
    ], {
      leftOut: { outside: 4, unreadable: 3 },
    }, { attributes: { outside: '3', unreadable: '2' } }),
    lanes('lanes/the-order-of-the-keys-with-a-lane-that-has-nothing', [['b', on(2), on(4), 'Cover']], {
      laneNames: ['Ada', 'Ben'], emptyLanes: ['period', null],
    }, { properties: { laneKeys: ['a', 'b'], laneLabels: ['Ada', 'Ben'] } }),
    lanes('lanes/two-keys-with-one-name-stay-two', [['a', on(2), on(4), 'Cover'], ['b', on(3), on(5), 'Relief']], {
      laneNames: ['Ada', 'Ada'], rowLanes: ['Ada', 'Ada'],
    }, { properties: { laneKeys: ['a', 'b'], laneLabels: ['Ada', 'Ada'] } }),
    lanes('lanes/without-any-labels-a-key-is-the-name', [['North', on(2), on(4), 'Cover']], {
      laneNames: ['North'],
    }, { properties: { laneKeys: ['North'] } }),
    lanes('lanes/a-key-without-a-label-is-never-shown', [['key-zq81', on(2), on(4), 'Cover'], ['b', on(3), on(5), 'Relief']], {
      laneNames: [null, 'Ben'], nowhere: ['key-zq81'],
    }, { properties: { laneKeys: ['key-zq81', 'b'], laneLabels: [null, 'Ben'] } }),
    lanes('lanes/a-record-of-an-unknown-lane-is-counted', [['z', on(2), on(4), 'Stray'], ['a', on(3), on(5), 'Cover']], {
      countsSaid: [1], laneNames: ['Ada'], rowPlaces: [1],
    }, { properties: { laneKeys: ['a'], laneLabels: ['Ada'] } }),

    // What is drawn is also said.
    lanes('said/every-mark-has-a-row', [
      ['Ada', on(2), on(4), 'Cover'], ['Ben', on(3), on(5), 'Relief'], ['Ada', on(6), on(7), 'Training'],
    ], {
      markPlaces: [0, 1, 2], rowPlaces: [0, 1, 2], rowLanes: ['Ada', 'Ben', 'Ada'],
      rowLabels: ['Cover', 'Relief', 'Training'],
      times: [['2026-03-02 00:00', '2026-03-04 00:00'], ['2026-03-03 00:00', '2026-03-05 00:00'], ['2026-03-06 00:00', '2026-03-07 00:00']],
      toneSaid: ['warning', null, null], rowTexts: [null, 'on call', null],
    }, { properties: { tones: ['warning', null, null], texts: [null, 'on call', null] } }),
    lanes('said/the-drawing-is-kept-from-assistive-technology', one, {
      drawingHidden: true, textRead: ['Cover'],
    }),
    lanes('drawn/marks-that-overlap-are-all-drawn', [
      ['Ada', on(2), on(6), 'Cover'], ['Ada', on(3), on(5), 'Relief'], ['Ada', on(3), on(5), 'Relief'],
    ], { markPlaces: [0, 1, 2] }),

    // Time.
    lanes('time/the-window-is-said-with-its-zone-and-years', one, {
      windowSaid: ['2025-12-30 09:00', '2026-03-11 17:00'], zoneSaid: 'America/New_York', yearsSaid: ['2025', '2026'],
    }, { attributes: { from: '2025-12-30T09:00:00-05:00', to: '2026-03-11T17:00:00-04:00', zone: 'America/New_York' } }),
    lanes('time/a-bound-not-given-comes-from-the-records', [
      ['Ada', on(2), on(8), 'Cover'], ['Ben', on(4), null, 'Relief'],
    ], { windowSaid: ['2026-03-02 00:00', '2026-03-08 00:00'] }, { without: ['from', 'to'] }),
    lanes('time/a-zone-not-given-is-the-readers', one, {
      zoneSaid: 'Asia/Tokyo', times: [['2026-03-02 09:00', '2026-03-04 09:00']],
    }, { readerZone: 'Asia/Tokyo', without: ['zone'] }),
    lanes('time/an-unknown-zone-name-is-said', one, {
      saysUnknownZone: true, saysReaderZone: true, times: [['2026-03-02 09:00', '2026-03-04 09:00']], drawing: false,
    }, { readerZone: 'Asia/Tokyo', attributes: { zone: 'Nowhere/Unnamed' } }),
    lanes('time/a-bound-that-cannot-be-read-is-said', one, {
      saysWindowFault: true, drawing: false,
    }, { attributes: { from: 'next week' } }),
    lanes('time/a-window-that-ends-before-it-starts-cannot-be-used', one, {
      saysWindowFault: true, drawing: false, rowsOpen: true, zoneSaid: 'UTC', countsSaid: [],
    }, { attributes: { from: on(11), to: on(1) } }),
    lanes('time/a-time-without-an-offset-is-unreadable', [['Ada', '2026-03-02T09:00:00', on(4), 'Loose'], ...one], {
      leftOut: { unreadable: 1 }, rowPlaces: [1],
    }),
    lanes('time/an-end-before-its-start-is-unreadable', [['Ada', on(6), on(4), 'Backwards'], ...one], {
      leftOut: { unreadable: 1 }, rowPlaces: [1],
    }),
    lanes('time/a-record-with-no-end-is-still-running', [['Ada', on(6), null, 'Cover']], {
      stillRunning: [true], times: [['2026-03-06 00:00']], drawn: [[0, 0.5, 1]],
    }),
    lanes('time/a-record-that-does-not-stay-open-is-a-point', [['Ada', on(6), null, 'Call', false]], {
      stillRunning: [false], times: [['2026-03-06 00:00']], points: [[0, 0.5]],
    }),
    lanes('time/still-running-with-an-end', [['Ada', on(2), on(6), 'Cover', true]], {
      stillRunning: [true], times: [['2026-03-02 00:00', '2026-03-06 00:00']],
    }),
    lanes('time/a-span-over-an-edge-keeps-its-times-and-says-so', [
      ['Ada', '2026-02-27T00:00:00Z', on(3), 'Before'], ['Ada', on(8), on(15), 'After'],
      ['Ben', '2026-02-27T00:00:00Z', on(15), 'Both'], ['Cy', '2026-02-27T00:00:00Z', null, 'Running'],
    ], {
      edgesSaid: ['start', 'end', 'both', 'start'],
      times: [['2026-02-27 00:00', '2026-03-03 00:00'], ['2026-03-08 00:00', '2026-03-15 00:00'],
        ['2026-02-27 00:00', '2026-03-15 00:00'], ['2026-02-27 00:00']],
      drawn: [[0, 0, 0.2], [1, 0.7, 1], [2, 0, 1], [3, 0, 1]],
    }),
    lanes('time/the-clips-of-the-host-win', [['Ada', on(2), on(4), 'Cover'], ['Ada', '2026-02-27T00:00:00Z', on(3), 'Early']], {
      edgesSaid: ['end', 'none'],
    }, { properties: { clips: ['end', 'none'] } }),

    // Structure.
    lanes('structure/a-figure-named-by-its-label', one, {
      figures: 1, figureName: 'Shifts', captionShown: true,
    }),
    lanes('structure/a-hidden-caption-still-names-the-figure', one, {
      figureName: 'Shifts', captionShown: false,
    }, { attributes: { 'caption-hidden': '' } }),
    lanes('structure/empty-says-so-and-keeps-the-counts', [], {
      text: ['No shifts'], leftOut: { hidden: 2 },
    }, { attributes: { empty: 'No shifts', 'hidden-count': '2' } }),

    // Tones, links and text.
    lanes('tones/a-tone-is-said-and-seen-without-opening-the-rows', [
      ['Ada', on(2), on(4), 'Cover'], ['Ada', on(5), on(7), 'Relief'],
    ], { toneSaid: ['error', 'success'], toneSeen: true }, { properties: { tones: ['error', 'success'] } }),
    lanes('tones/a-record-without-a-label-keeps-its-tone', [['Ada', on(2), on(4), null]], {
      toneSaid: ['error'], toneSeen: true, tonesMarked: [['error', 'error']],
    }, { properties: { tones: ['error'], absences: [unknown] } }),
    // A hidden label takes the tone with it. The third record shows that tones are drawn and said here.
    lanes('tones/a-record-with-a-hidden-label-has-no-tone', [
      ['Ada', on(2), on(3), 'Zed clinic'], ['Ada', on(5), on(6), 'Yew ward'], ['Ada', on(8), on(9), 'Cover'],
    ], {
      toneSaid: [null, null, 'success'], tonesMarked: [[null, null], [null, null], ['success', 'success']], marksAlike: true,
      nowhere: ['error'],
    }, { properties: { tones: ['error', null, 'success'], absences: [hidden, hidden, null] } }),
    lanes('tones/an-unknown-tone-word-adds-nothing', one, {
      tonesMarked: [[null, null]], noText: ['urgent'],
    }, { properties: { tones: ['urgent'] } }),
    lanes('links/only-a-web-address-is-linked-and-says-where-it-leads', [
      ['Ada', on(2), on(4), 'Elsewhere'], ['Ada', on(5), on(7), 'Script'],
    ], {
      linkTargets: ['https://other.example/shifts/7'], originsShown: ['https://other.example', null],
      refusedSaid: [false, true],
    }, { properties: { links: ['//other.example/shifts/7', 'javascript:void(0)'] } }),
    lanes('links/a-refused-link-keeps-its-label-and-says-so', one, {
      linkTargets: [], rowLabels: ['Cover'], refusedSaid: [true],
    }, { properties: { links: [false] } }),
    lanes('links/a-refused-address-is-not-followed', [
      ['Ada', on(2), on(4), 'With a user'], ['Ada', on(5), on(7), 'Mail'],
    ], {
      linkTargets: [], rowLabels: ['With a user', 'Mail'], originsShown: [null, null],
      refusedSaid: [true, true],
    }, { properties: { links: ['https://someone@other.example/shifts/7', 'mailto:review@example.invalid'] } }),
    lanes('links/an-address-with-a-password-alone-is-not-followed', [['Ada', on(2), on(4), 'With a password']], {
      linkTargets: [], rowLabels: ['With a password'], originsShown: [null], refusedSaid: [true],
    }, { properties: { links: ['https://:secret@other.example/shifts/7'] } }),
    lanes('text/host-text-is-never-markup', [['<b>Ada</b>', on(2), on(4), '<i>Cover</i><ellipse></ellipse>']], {
      noElement: ['u', 'b', 'i', 'ellipse'], text: ['<u>Shifts</u>', '<b>Ada</b>', '<i>Cover</i><ellipse></ellipse>'],
    }, { attributes: { label: '<u>Shifts</u>' } }),

    // Names for styling.
    lanes('names/what-is-drawn-carries-its-name', [
      ['Ada', on(2), on(4), null], ['Ada', on(12), on(13), 'Later'],
    ], {
      piecesHeld: ['caption', 'track', 'mark', 'name', 'table', 'header', 'row', 'absence', 'left-out'], foreignPieces: [],
      missingOn: [['hidden', 'hidden']],
    }, { properties: { absences: [hidden, null] } }),

    // Redraw.
    redraw('keys-keep-the-focus-on-the-record', ['a', 'b'],
      { keys: ['b', 'a'], labels: ['Deploy', 'Build'], links: ['/deploys', '/builds'] },
      { focusOn: 0, foldKept: true }),
    redraw('a-key-finds-the-record-under-another-name-and-address', ['a', 'b'],
      { keys: ['b', 'c'], labels: ['Release', 'Deploy'], links: ['/releases', '/deploys'] },
      { focusOn: 0 }),
    redraw('a-record-that-is-gone-leaves-the-focus-on-the-part', ['a', 'b'],
      { keys: ['a', 'c'], labels: ['Build', 'Release'], links: ['/builds', '/releases'] },
      { focusOn: 'part', focusName: 'Shifts' }),
    vector('redraw/changes-in-one-turn-are-one-redraw', [
      render(one),
      { do: 'set', properties: { labels: ['Relief'], texts: ['on call'] } },
    ], { redraws: 1, rowLabels: ['Relief'] }),
    lanes('redraw/a-key-is-never-shown', [['Ada', on(2), on(4), 'Cover']], {
      nowhere: ['key-zq91'],
    }, { properties: { keys: ['key-zq91'] } }),

    // One case with all three: only the hidden label takes the tone.
    lanes('tones/only-a-hidden-label-takes-the-tone', [
      ['Ada', on(2), on(3), 'Zed clinic'], ['Ada', on(5), on(6), null], ['Ada', on(8), on(9), 'Cover'],
    ], {
      toneSaid: [null, 'warning', 'success'], tonesMarked: [[null, null], ['warning', 'warning'], ['success', 'success']],
      nowhere: ['error'],
    }, { properties: { tones: ['error', 'warning', 'success'], absences: [hidden, unknown, null] } }),
  ],
};
