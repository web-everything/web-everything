/**
 * Behavioral conformance vectors for Record Plan, from the plan rules (PL) of its page and the record value rules (RV)
 * and styling names (RS) of the Record Table page. Steps and keys: `record-plan-harness-contract.md`.
 */
import type { ConformanceVectorSuite } from './schema.js';

const contract = '@webeverything/record-plan';

/** One step, by the names of its lists. */
type Step = {
  label?: unknown; text?: string; key?: unknown; link?: unknown; absence?: unknown; tone?: string;
  start?: unknown; end?: unknown; work?: unknown; from?: unknown; waits?: string; needs?: unknown;
  realStart?: unknown; realEnd?: unknown; rounds?: unknown; firstEnd?: unknown; dropped?: unknown;
};
const LIST: Record<keyof Step, string> = {
  label: 'labels', text: 'texts', key: 'keys', link: 'links', absence: 'absences', tone: 'tones', start: 'starts',
  end: 'ends', work: 'works', from: 'workFrom', waits: 'waitsFor', needs: 'needs', realStart: 'realStarts',
  realEnd: 'realEnds', rounds: 'rounds', firstEnd: 'firstEnds', dropped: 'dropped',
};

type Extra = {
  width?: number; readerZone?: string; deviceNow?: string; attributes?: Record<string, string>;
  /** Attributes to leave off the usual window and zone. */
  without?: string[];
};

/** A time on a day of March 2026, in UTC. */
const on = (day: number, hour = 0, minute = 0) =>
  `2026-03-${String(day).padStart(2, '0')}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00Z`;
/** The same moment as the part's words give it in UTC. */
const at = (day: number, hour = 0, minute = 0) => on(day, hour, minute).slice(0, 16).replace('T', ' ');

/** Only the lists of which some step has an entry are given. */
const lists = (steps: Step[]) => Object.fromEntries((Object.keys(LIST) as (keyof Step)[])
  .filter((name) => steps.some((step) => step[name] !== undefined))
  .map((name) => [LIST[name], steps.map((step) => step[name] ?? null)]));

/** The usual window is the ten days from 1 March to 11 March 2026, written in UTC. */
const render = (steps: Step[], extra: Extra = {}) => ({
  do: 'render',
  width: extra.width ?? 800,
  ...(extra.readerZone ? { readerZone: extra.readerZone } : {}),
  ...(extra.deviceNow ? { deviceNow: extra.deviceNow } : {}),
  attributes: Object.fromEntries(Object.entries({ label: 'Release', from: on(1), to: on(11), zone: 'UTC', ...extra.attributes })
    .filter(([name]) => !extra.without?.includes(name))),
  properties: lists(steps),
});

const vector = (id: string, steps: ConformanceVectorSuite['vectors'][number]['steps'], expect: Record<string, unknown>) => {
  const deep = Object.keys(expect).filter((key) => typeof expect[key] === 'object' && expect[key] !== null);
  return {
    id: `record-plan/${id}`,
    contract,
    steps,
    expect: { ...expect, matchers: Object.fromEntries(deep.map((key) => [key, 'deep-equal' as const])) },
    observeVia: Object.keys(expect),
  };
};

const plan = (id: string, steps: Step[], expect: Record<string, unknown>, extra: Extra = {}) =>
  vector(id, [render(steps, extra)], expect);

const hidden = { reason: 'hidden' };
const unknown = { reason: 'unknown' };

/** Two steps: 2 to 4 March and 6 to 7 March. */
const two: Step[] = [{ label: 'Build', start: on(2), end: on(4) }, { label: 'Deploy', start: on(6), end: on(7) }];
/** One step of the window's first half. */
const half = (more: Step = {}): Step[] => [{ label: 'Build', start: on(2), end: on(6), ...more }];
/** A first step and a second one that needs it. */
const chain = (first: Step, second: Step): Step[] => [
  { label: 'Check', key: 'a', start: on(2), end: on(4), ...first },
  { label: 'Ship', key: 'b', start: on(4), end: on(6), needs: ['a'], ...second },
];

const redraw = (id: string, nextKeys: string[], nextLabels: string[], expect: Record<string, unknown>) =>
  vector(`redraw/${id}`, [
    render([
      { label: 'Build', key: 'a', link: '/builds', start: on(2), end: on(3) },
      { label: 'Deploy', key: 'b', link: '/deploys', start: on(5), end: on(6) },
    ]),
    { do: 'focus', record: 1 },
    { do: 'read', of: ['rowLabels', 'focusOn'] },
    { do: 'set', properties: { keys: nextKeys, labels: nextLabels, links: nextKeys.map((key) => `/${key}`) } },
  ], { before: { rowLabels: ['Build', 'Deploy'], focusOn: 1 }, ...expect });

/** Three weeks with a step of one hour, on a narrow box. */
const narrow = (width: number) => plan(`narrow/three-weeks-at-${width}`, [
  { label: 'Prepare everything that the release needs', start: on(1), end: on(15), work: 'PT20H' },
  { label: 'Sign', start: on(21, 23), end: on(22) },
], {
  sideways: false, wordsWhole: true, namesAbove: true, wordsBelow: true, barsSeen: true, barsInside: true,
  markPlaces: [0, 1],
}, { width, attributes: { to: on(22) } });

export const recordPlanSuite: ConformanceVectorSuite = {
  standard: 'record-plan',
  contract,
  vectors: [
    // Text.
    plan('text/names-planned-times-and-zone', two, {
      figures: 1, figureName: 'Release', captionShown: true, lists: 1, rowLabels: ['Build', 'Deploy'],
      times: [[at(2), at(4)], [at(6), at(7)]], windowSaid: [at(1), at(11)], zoneSaid: 'UTC', rowPlaces: [0, 1],
    }),
    plan('text/without-a-label-the-steps-are-still-read', two, {
      rowLabels: ['Build', 'Deploy'], times: [[at(2), at(4)], [at(6), at(7)]], noText: ['undefined', 'null'],
    }, { without: ['label'] }),
    plan('text/a-second-text-stands-at-its-step', [{ ...two[0], text: 'by the night team' }, two[1]!], {
      rowTexts: ['by the night team', null],
    }),
    plan('text/a-hidden-caption-still-names-the-plan', two, {
      figureName: 'Release', captionShown: false,
    }, { attributes: { 'caption-hidden': '' } }),
    plan('text/an-empty-plan-says-so-and-keeps-the-counts', [], {
      figureName: 'Release', text: ['No steps yet'], rowLabels: [], leftOut: { hidden: 2 },
    }, { attributes: { empty: 'No steps yet', 'hidden-count': '2' } }),
    plan('text/the-smallest-plan-says-nothing-more', two, {
      workSaid: [null, null], sourceSaid: [null, null], needsSaid: [[], []], endDiff: [null, null],
      runningSaid: [null, null], roomSaid: null, daysSaid: null, waiting: [], realBars: [], hourNotes: 0,
    }),
    plan('text/host-text-is-never-markup', [{ label: '<i>Build</i>', text: '<b>x</b>', waits: '<s>y</s>', start: on(2), end: on(4) }], {
      noElement: ['u', 'i', 'b', 's'], text: ['<u>Release</u>', '<i>Build</i>', '<b>x</b>', '<s>y</s>'],
    }, { attributes: { label: '<u>Release</u>' } }),
    plan('text/steps-outside-the-window-are-counted', [
      { label: 'Later', start: on(12), end: on(13) },
      { label: 'Earlier', start: '2026-02-02T00:00:00Z', end: '2026-02-03T00:00:00Z' }, two[0]!,
    ], { rowPlaces: [2], rowLabels: ['Build'], leftOut: { outside: 2 } }),
    plan('text/the-counts-of-the-host-are-added', [{ label: 'Later', start: on(12), end: on(13) }, two[0]!], {
      leftOut: { outside: 4, unreadable: 4, hidden: 5 },
    }, { attributes: { outside: '3', unreadable: '4', 'hidden-count': '5' } }),

    // One scale.
    plan('scale/two-steps-on-one-scale', two, {
      drawing: true, planBars: [[0, 0.1, 0.3], [1, 0.5, 0.6]], hasTicks: true, ticksWrong: [], ticksApart: true,
    }),
    plan('scale/a-window-not-given-comes-from-the-times', [
      { label: 'Build', start: on(2), end: on(4), realStart: on(1), realEnd: on(5) },
      { label: 'Deploy', start: on(6), end: on(7) },
    ], { windowSaid: [at(1), at(9)], planBars: [[0, 0.13, 0.38], [1, 0.63, 0.75]] },
    { without: ['from', 'to'], attributes: { latest: on(9) } }),
    plan('scale/now-does-not-stretch-the-window', two, {
      windowSaid: [at(2), at(7)], nowAt: [], nowSaid: 'after',
    }, { without: ['from', 'to'], attributes: { now: on(20) } }),
    plan('scale/a-day-of-23-hours', [
      { label: 'Short day', start: '2026-03-08T00:00:00-05:00', end: '2026-03-09T00:00:00-04:00' },
      { label: 'Full day', start: '2026-03-09T00:00:00-04:00', end: '2026-03-10T00:00:00-04:00' },
    ], { planBars: [[0, 0, 0.49], [1, 0.49, 1]], hasTicks: true, ticksWrong: [], zoneSaid: 'America/New_York' },
    { without: ['from', 'to'], attributes: { zone: 'America/New_York' } }),
    plan('scale/marks-never-overlap', two, {
      hasTicks: true, ticksWrong: [], ticksApart: true,
    }, { width: 320, attributes: { to: '2026-04-12T00:00:00Z' } }),
    plan('scale/a-window-that-ends-before-it-starts', half(), {
      saysWindowFault: true, drawing: false, planBars: [], rowLabels: ['Build'], zoneSaid: 'UTC', countsSaid: [],
    }, { attributes: { from: on(11), to: on(1) } }),
    plan('scale/a-bound-that-cannot-be-read', half(), {
      saysWindowFault: true, drawing: false, rowLabels: ['Build'],
    }, { attributes: { from: 'next week' } }),
    plan('scale/a-zone-not-given-is-the-readers', half(), {
      zoneSaid: 'Asia/Tokyo', times: [[at(2, 9), at(6, 9)]],
    }, { readerZone: 'Asia/Tokyo', without: ['zone'] }),
    plan('scale/an-unknown-zone-name', half(), {
      saysUnknownZone: true, saysReaderZone: true, times: [[at(2, 9), at(6, 9)]], drawing: false,
    }, { readerZone: 'Asia/Tokyo', attributes: { zone: 'Nowhere/Unnamed' } }),

    // Work and waiting.
    plan('work/a-share-of-the-bar', half({ work: 'PT24H' }), {
      waiting: [[0, 0.75]], workSaid: [[1440, 4320]], waitingLook: 'outline', keyNames: ['work', 'waiting'], hourNotes: 1,
    }),
    plan('work/no-work-at-all', half({ work: 'PT0M' }), { waiting: [[0, 1]], workSaid: [[0, 5760]] }),
    plan('work/more-work-than-the-step-is-long', half({ work: 'PT120H' }), { waiting: [], workSaid: [[7200, 0]] }),
    plan('work/minutes-alone', half({ work: 'PT90M' }), { workSaid: [[90, 5670]], warned: false }),
    plan('work/a-length-that-cannot-be-read', [...half({ work: 'P1D' }), { label: 'Test', start: on(7), end: on(9), work: 'PT12H' }], {
      workSaid: [null, [720, 2160]], waiting: [[1, 0.75]], warned: true,
    }),
    plan('work/each-source-of-the-hours', [
      { label: 'A', start: on(2), end: on(3), work: 'PT3H', from: 'estimated' },
      { label: 'B', start: on(3), end: on(4), work: 'PT3H', from: 'measured' },
      { label: 'C', start: on(4), end: on(5), work: 'PT3H', from: 'earlier' },
      { label: 'D', start: on(5), end: on(6), work: 'PT3H' },
    ], { sourceSaid: ['estimated', 'measured', 'earlier', null] }),
    plan('work/an-unknown-source-word', half({ work: 'PT3H', from: 'guessed-zk' }), {
      sourceSaid: [null], workSaid: [[180, 5580]], nowhere: ['guessed-zk'], warned: true,
    }),
    plan('work/what-it-waits-for', [
      { label: 'A', start: on(2), end: on(3), work: 'PT3H', waits: 'tests and reviews' },
      { label: 'B', start: on(3), end: on(4), waits: 'a signature' },
    ], { waitsForSaid: ['tests and reviews', 'a signature'], workSaid: [[180, 1260], null] }),
    plan('work/a-narrow-bar-is-whole-and-the-words-tell-both', [
      { label: 'Sign', start: on(2), end: on(2, 1), work: 'PT30M' },
    ], { waiting: [], workSaid: [[30, 30]], barsSeen: true, markPlaces: [0] }, { width: 360 }),

    // Needs.
    plan('needs/one', chain({}, {}), { needsSaid: [[], ['Check']], earlyNeeds: [[], []] }),
    plan('needs/two-and-one-of-them-twice', [
      ...chain({}, {}).slice(0, 1), { label: 'Sign', key: 'c', start: on(2), end: on(3) },
      { label: 'Ship', key: 'b', start: on(4), end: on(6), needs: ['a', 'c', 'a'] },
    ], { needsSaid: [[], [], ['Check', 'Sign']] }),
    plan('needs/a-step-with-a-hidden-name', chain({ label: 'Zed audit', absence: hidden }, {}), {
      needsSaid: [[], ['hidden']], nowhere: ['Zed audit'], rowLabels: [null, 'Ship'],
    }),
    plan('needs/a-step-with-an-unknown-name', chain({ label: null, absence: unknown }, {}), {
      needsSaid: [[], ['unknown']], rowLabels: [null, 'Ship'],
    }),
    plan('needs/a-step-that-is-not-in-the-list', chain({}, { needs: ['key-zz9'] }), {
      needsSaid: [[], ['not shown']], nowhere: ['key-zz9'], warned: true,
    }),
    plan('needs/itself', chain({}, { needs: ['b'] }), { warned: true, rowLabels: ['Check', 'Ship'] }),
    plan('needs/a-circle-of-two', chain({ needs: ['b'] }, {}), {
      warned: true, needsSaid: [['Ship'], ['Check']],
    }),
    plan('needs/a-dropped-step', chain({ dropped: true }, { start: on(3) }), {
      needsSaid: [[], ['Check']], droppedNeeds: [[], ['Check']], earlyNeeds: [[], []], droppedSaid: [true, false],
    }),
    plan('needs/two-steps-with-one-key', [
      ...chain({}, {}).slice(0, 1), { label: 'Sign', key: 'a', start: on(2), end: on(3) },
      { label: 'Ship', key: 'b', start: on(4), end: on(6), needs: ['a'] },
    ], { needsSaid: [[], [], ['not shown']], warned: true }),
    plan('needs/without-keys', [
      { label: 'Check', start: on(2), end: on(4) },
      { label: 'Ship', start: on(4), end: on(6), needs: ['a'] },
      { label: 'Tell', start: on(6), end: on(7), needs: ['b'] },
    ], { needsSaid: [[], ['not shown'], ['not shown']], warnings: 1 }),
    plan('needs/starts-before-the-need-ends', chain({ end: on(5) }, { start: on(4, 22), realStart: on(5) }), {
      earlyNeeds: [[], [['Check', 120]]], needsSaid: [[], ['Check']],
    }),
    plan('needs/starts-just-as-the-need-ends', chain({ realEnd: on(5), realStart: on(2) }, {}), {
      earlyNeeds: [[], []], needsSaid: [[], ['Check']],
    }),
    plan('needs/starts-after-the-need-ends', chain({}, { start: on(5) }), { earlyNeeds: [[], []], needsSaid: [[], ['Check']] }),

    // Now.
    plan('now/inside-the-window', two, {
      nowAt: [[0, 0.4], [1, 0.4]], nowSaid: null, scaleWords: ['now'],
    }, { attributes: { now: on(5) } }),
    plan('now/before-the-window', two, {
      nowAt: [], nowSaid: 'before', scaleWords: [],
    }, { attributes: { now: '2026-02-01T00:00:00Z' } }),
    plan('now/not-given-the-clock-is-not-read', half({ realStart: on(2) }), {
      nowAt: [], nowSaid: null, scaleWords: [], realBars: [], runningSaid: [0],
    }, { deviceNow: on(8) }),
    vector('now/moved-later-nothing-is-said-aloud', [
      render(two, { attributes: { now: on(5) } }),
      { do: 'read', of: ['nowAt'] },
      { do: 'set', attributes: { now: on(8) } },
    ], { before: { nowAt: [[0, 0.4], [1, 0.4]] }, nowAt: [[0, 0.7], [1, 0.7]], announced: [] }),
    plan('now/a-value-that-cannot-be-read', two, {
      saysUnreadable: ['now'], nowAt: [],
    }, { attributes: { now: 'today' } }),

    // Real times.
    plan('real/earlier-on-time-and-later', [
      { label: 'A', start: on(2), end: on(3), realStart: on(2), realEnd: on(2, 20) },
      { label: 'B', start: on(3), end: on(4), realStart: on(3), realEnd: on(4) },
      { label: 'C', start: on(4), end: on(5), realStart: on(4), realEnd: on(5, 5) },
    ], {
      endDiff: [-240, 0, 300], realSaid: [[at(2), at(2, 20)], [at(3), at(4)], [at(4), at(5, 5)]],
      keyNames: ['planned', 'real'], runningSaid: [null, null, null],
    }),
    plan('real/a-second-bar-below-the-planned-one', half({ realStart: on(3), realEnd: on(8) }), {
      planBars: [[0, 0.1, 0.5]], realBars: [[0, 0.2, 0.7]], realBelow: true,
    }),
    plan('real/running-before-its-planned-end', half({ realStart: on(3) }), {
      runningSaid: [0], realBars: [[0, 0.2, 0.3]], endDiff: [null],
    }, { attributes: { now: on(4) } }),
    plan('real/running-past-its-planned-end', half({ realStart: on(3) }), {
      runningSaid: [1740], realBars: [[0, 0.2, 0.62]], endDiff: [null],
    }, { attributes: { now: on(7, 5) } }),
    plan('real/running-without-now', half({ realStart: on(3) }), {
      runningSaid: [0], realBars: [], realSaid: [[at(3), null]],
    }),
    plan('real/only-a-real-end', half({ realEnd: on(6, 5) }), {
      realSaid: [[null, at(6, 5)]], realBars: [], endDiff: [300], runningSaid: [null],
    }),
    plan('real/a-real-time-that-cannot-be-read', half({ realStart: 'monday' }), {
      realSaid: [['unreadable', null]], realBars: [], runningSaid: [null], planBars: [[0, 0.1, 0.5]],
    }, { attributes: { now: on(8) } }),
    plan('real/not-planned', [...two, { label: 'Fix', realStart: on(8), realEnd: on(9) }], {
      planState: [null, null, 'not planned'], planBars: [[0, 0.1, 0.3], [1, 0.5, 0.6]], realBars: [[2, 0.7, 0.8]],
      endDiff: [null, null, null], times: [[at(2), at(4)], [at(6), at(7)], [null, null]],
    }),
    plan('real/an-unreadable-plan-keeps-the-real-bar', half({ start: 'soon', realStart: on(3), realEnd: on(8) }), {
      times: [['unreadable', at(6)]], planBars: [], realBars: [[0, 0.2, 0.7]], planState: [null],
    }),
    plan('real/a-missing-planned-end', [{ label: 'Build', start: on(2) }, two[1]!], {
      times: [[at(2), 'missing'], [at(6), at(7)]], planBars: [[1, 0.5, 0.6]], rowLabels: ['Build', 'Deploy'],
    }),
    plan('real/a-planned-end-before-its-start', half({ start: on(6), end: on(2) }), {
      times: [['unreadable', 'unreadable']], planBars: [], rowLabels: ['Build'],
    }),
    plan('real/no-time-at-all', [two[0]!, { label: 'Later' }], {
      planState: [null, 'no time'], markPlaces: [0], rowLabels: ['Build', 'Later'],
    }),
    plan('real/rounds', [
      { label: 'A', start: on(2), end: on(3), rounds: 1 }, { label: 'B', start: on(3), end: on(4), rounds: 3 },
    ], { roundsSaid: [null, 3], warned: false }),
    plan('real/rounds-that-cannot-be-read', [
      { label: 'A', start: on(2), end: on(3), rounds: 2.5 }, { label: 'B', start: on(3), end: on(4), rounds: 2 },
    ], { roundsSaid: [null, 2], warned: true }),
    plan('real/a-planned-end-that-moved', half({ firstEnd: on(4), realStart: on(2), realEnd: on(6, 3) }), {
      movedSaid: [[at(4), at(6)]], endDiff: [180], planBars: [[0, 0.1, 0.5]],
    }),
    plan('real/a-first-end-that-is-the-same', half({ firstEnd: on(6) }), { movedSaid: [null] }),
    plan('real/a-first-end-that-cannot-be-read', half({ firstEnd: 'friday' }), { movedSaid: [null], warned: true }),
    plan('real/dropped', half({ dropped: true }), {
      droppedSaid: [true], planBars: [[0, 0.1, 0.5]], endDiff: [null], runningSaid: [null],
    }, { attributes: { now: on(8) } }),
    plan('real/dropped-with-real-times', half({ dropped: true, realStart: on(3), realEnd: on(8) }), {
      droppedSaid: [true], endDiff: [null], realBars: [[0, 0.2, 0.7]], runningSaid: [null],
    }),
    plan('real/dropped-while-it-ran', half({ dropped: true, realStart: on(3) }), {
      droppedSaid: [true], runningSaid: [null], realBars: [], realSaid: [[at(3), null]],
    }, { attributes: { now: on(8) } }),

    // Earliest, planned, latest.
    plan('latest/room-to-spare', two, {
      daysSaid: [null, at(7), at(10)], roomSaid: ['room', 4320], roomDrawn: [0.6, 0.9], latestAt: [[0, 0.9], [1, 0.9]],
      scaleWords: ['latest'], overSigned: false,
    }, { attributes: { latest: on(10) } }),
    plan('latest/no-room', two, { roomSaid: ['room', 0], roomDrawn: null }, { attributes: { latest: on(7) } }),
    plan('latest/after-it', two, {
      roomSaid: ['over', 1440], overSigned: true, roomDrawn: null,
    }, { attributes: { latest: on(6) } }),
    plan('latest/room-is-rounded-down', two, {
      roomBounds: [['room', 2880, 4290]],
    }, { attributes: { latest: on(9, 23, 30) } }),
    plan('latest/lateness-is-rounded-up', two, {
      roomBounds: [['over', 90, 1440]],
    }, { attributes: { latest: on(6, 22, 30) } }),
    plan('latest/the-last-step-really-ended-later', [two[0]!, { ...two[1], realStart: on(6), realEnd: on(8, 2) }], {
      daysSaid: [null, at(7), at(8)], roomSaid: ['over', 120],
    }, { attributes: { latest: on(8) } }),
    plan('latest/the-last-step-was-dropped', [two[0]!, { ...two[1], dropped: true }], {
      daysSaid: [null, at(4), at(8)], roomSaid: ['room', 5760],
    }, { attributes: { latest: on(8) } }),
    plan('latest/earliest-and-latest', two, {
      daysSaid: [at(5), at(7), at(10)], earliestAt: [[0, 0.4], [1, 0.4]], scaleWords: ['earliest', 'latest'], warned: false,
    }, { attributes: { earliest: on(5), latest: on(10) } }),
    plan('latest/earliest-alone', two, {
      daysSaid: [at(5), at(7), null], roomSaid: null, roomDrawn: null, scaleWords: ['earliest'],
    }, { attributes: { earliest: on(5) } }),
    plan('latest/earliest-after-the-planned-end', two, {
      daysSaid: [at(8), at(7), at(10)], warned: true,
    }, { attributes: { earliest: on(8), latest: on(10) } }),
    plan('latest/earliest-after-latest', [{ label: 'Build', start: on(2), end: on(9) }], {
      daysSaid: [at(8), at(9), at(7)], warned: true,
    }, { attributes: { earliest: on(8), latest: on(7) } }),
    plan('latest/a-value-that-cannot-be-read', two, {
      saysUnreadable: ['latest'], roomSaid: null, latestAt: [],
    }, { attributes: { latest: 'friday' } }),

    // Signs and tones.
    plan('signs/each-kind-differs-without-colour', [
      { label: 'A', start: on(2), end: on(4), work: 'PT12H', realStart: on(2), realEnd: on(4) },
      { label: 'B', start: on(4), end: on(6) },
      { label: 'C', start: on(6), end: on(7), dropped: true },
    ], {
      toldApart: ['work', 'waiting', 'room', 'planned', 'real', 'dropped'], waitingLook: 'outline',
    }, { attributes: { latest: on(10) } }),
    plan('signs/a-tone-is-a-sign-at-the-name', [{ ...two[0], tone: 'error' }, { ...two[1], tone: 'success' }], {
      toneSaid: ['error', 'success'], toneSeen: true, barsAsToneless: true, tonesMarked: ['error', 'success'],
    }),
    plan('signs/an-unknown-tone-word', half({ tone: 'urgent' }), { tonesMarked: [null], noText: ['urgent'] }),

    // Narrow.
    narrow(320),
    narrow(360),

    // Reading.
    plan('reading/one-list-no-name-twice', two, {
      lists: 1, nameCounts: [1, 1], drawingHidden: true, textRead: ['Build', 'Deploy'], tabStops: [],
    }),
    plan('reading/only-links-take-the-tab-key', [{ ...two[0], link: '//other.example/steps/7' }, two[1]!], {
      tabStops: [0], linkTargets: ['https://other.example/steps/7'], originsShown: ['https://other.example', null],
      linkNames: ['Build'],
    }),
    plan('reading/refused-addresses', [
      { label: 'Script', link: 'javascript:void(0)', start: on(2), end: on(3) },
      { label: 'User', link: 'https://someone@other.example/7', start: on(3), end: on(4) },
      { label: 'Word', link: 'https://:secret@other.example/7', start: on(4), end: on(5) },
      { label: 'No', link: false, start: on(5), end: on(6) },
    ], {
      linkTargets: [], tabStops: [], originsShown: [null, null, null, null], refusedSaid: [true, true, true, true],
      rowLabels: ['Script', 'User', 'Word', 'No'],
    }),
    plan('reading/a-hidden-name', [{ ...two[0], label: 'Zed clinic', absence: hidden, link: '/visits/zed-5521', tone: 'error' }, two[1]!], {
      rowLabels: [null, 'Deploy'], reasonsSaid: ['hidden'], nowhere: ['Zed clinic', 'zed-5521', 'error'], linkTargets: [],
      tonesMarked: [null, null], times: [[at(2), at(4)], [at(6), at(7)]],
    }),
    plan('reading/an-entry-with-hidden-true', [{ ...two[0], label: 'Zed clinic', absence: { hidden: true }, link: '/visits/zed-5521' }, two[1]!], {
      rowLabels: [null, 'Deploy'], reasonsSaid: ['hidden'], nowhere: ['Zed clinic', 'zed-5521'], linkTargets: [],
    }),
    plan('reading/names-for-styling', [
      { ...two[0], label: null, absence: unknown, work: 'PT3H' }, { label: 'Later', start: on(12), end: on(13) },
    ], {
      piecesHeld: ['caption', 'row', 'name', 'track', 'mark', 'key', 'axis', 'absence', 'left-out'], foreignPieces: [],
      missingOn: [['unknown', 'unknown']], markPlaces: [0],
    }),
    plan('reading/a-key-is-never-shown', half({ key: 'key-zq91' }), { nowhere: ['key-zq91'] }),

    // Redraw.
    redraw('keys-keep-the-focus-on-the-step', ['b', 'a'], ['Deploy', 'Build'], { rowLabels: ['Deploy', 'Build'], focusOn: 0 }),
    redraw('a-step-that-is-gone-leaves-the-focus-on-the-part', ['a', 'c'], ['Build', 'Test'], {
      rowLabels: ['Build', 'Test'], focusOn: 'part', focusName: 'Release',
    }),
    vector('redraw/changes-in-one-turn-are-one-redraw', [
      render(two),
      { do: 'read', of: ['rowLabels'] },
      { do: 'set', properties: { labels: ['Test', 'Tell'], texts: ['on call', null] } },
    ], { before: { rowLabels: ['Build', 'Deploy'] }, rowLabels: ['Test', 'Tell'], redraws: 1 }),
  ],
};
