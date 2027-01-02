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
  parent?: unknown; done?: string; risk?: string; actions?: unknown;
};
const LIST: Record<keyof Step, string> = {
  label: 'labels', text: 'texts', key: 'keys', link: 'links', absence: 'absences', tone: 'tones', start: 'starts',
  end: 'ends', work: 'works', from: 'workFrom', waits: 'waitsFor', needs: 'needs', realStart: 'realStarts',
  realEnd: 'realEnds', rounds: 'rounds', firstEnd: 'firstEnds', dropped: 'dropped', parent: 'parents',
  done: 'doneWhen', risk: 'risks', actions: 'actions',
};

type Extra = {
  width?: number; readerZone?: string; deviceNow?: string; attributes?: Record<string, string>;
  /** The keys that the page sets as open before the part is in place. */
  opened?: string[];
  /** The kinds of action of the whole plan. */
  kinds?: unknown[];
  /** A window too low for the whole plan. */
  window?: 'low';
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
  ...(extra.window ? { window: extra.window } : {}),
  attributes: Object.fromEntries(Object.entries({ label: 'Release', from: on(1), to: on(11), zone: 'UTC', ...extra.attributes })
    .filter(([name]) => !extra.without?.includes(name))),
  properties: {
    ...lists(steps), ...(extra.kinds ? { kinds: extra.kinds } : {}), ...(extra.opened ? { opened: extra.opened } : {}),
  },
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

/** Lists as the page gives them, not made equally long: the first step is the same in all of these cases. */
const uneven = (id: string, more: Record<string, unknown[]>, expect: Record<string, unknown>) => vector(`text/${id}`, [{
  ...render([]), properties: { labels: ['Build'], starts: [on(2)], ends: [on(4)], ...more },
}], expect);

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

/** One step whose link object is resolved and complete, with an address that RV-6 refuses. */
const resolvedButRefused = (id: string, href: string) => plan(`reading/${id}`, [
  { label: 'Seven', link: { kind: 'address', state: 'resolved', href, origin: 'https://other.example' }, start: on(2), end: on(3) },
], { linkTargets: [], tabStops: [], originsShown: [null], refusedSaid: [true], rowLabels: ['Seven'] });

/** Three weeks with a step of one hour, on a narrow box. */
const narrow = (width: number) => plan(`narrow/three-weeks-at-${width}`, [
  { label: 'Prepare everything that the release needs', start: on(1), end: on(15), work: 'PT20H' },
  { label: 'Sign', start: on(21, 23), end: on(22) },
], {
  sideways: false, wordsWhole: true, namesAbove: true, wordsBelow: true, barsSeen: true, barsInside: true,
  markPlaces: [0, 1],
}, { width, attributes: { to: on(22) } });

/** A press on the button that opens the step at place `record` among the steps seen. */
const press = (record: number) => ({ do: 'press', record, on: 'button' });
const read = (...of: string[]) => ({ do: 'read', of });
const setOpened = (opened: string[]) => ({ do: 'set', properties: { opened } });

/** A step of a plan with keys; `parent` is the key of the step it stands in. */
const node = (key: string, label: string, start: number, end: number, more: Step = {}): Step => (
  { key, label, start: on(start), end: on(end), ...more });

/** Build with two steps inside it, then Ship. */
const tree: Step[] = [
  node('a', 'Build', 2, 6), node('b', 'Compile', 2, 3, { parent: 'a' }), node('c', 'Test', 3, 5, { parent: 'a' }),
  node('d', 'Ship', 6, 8),
];
const linked = (steps: Step[]) => steps.map((step) => ({ ...step, link: `/steps/${String(step.key)}` }));
/** A step in a step in a step in a step. */
const deep: Step[] = [
  node('a', 'Prepare everything that the release needs', 2, 9), node('b', 'Check all the parts again', 2, 8, { parent: 'a' }),
  node('c', 'Read the security report', 2, 6, { parent: 'b' }),
  node('d', 'Sign the report and send it back', 2, 4, { parent: 'c', work: 'PT3H' }),
];
/** The tree of `tree` given anew, in another order. */
const anew = (order: number[], of: Step[]) => ({ do: 'set', properties: lists(order.map((i) => of[i]!)) });
const flat: [number, null][] = [[0, null], [0, null], [0, null]];
/** Two steps keyed by numbers, the first of them by 0. */
const zeroKeyed: Step[] = [
  { label: 'Sign', key: 0, start: on(2), end: on(3), done: 'Signed by two' },
  { label: 'Pour', key: 1, start: on(3), end: on(4) },
];
/** Eight steps, each with a link, more than a low window holds. */
const long: Step[] = Array.from({ length: 8 }, (_, i) => node(`s${i}`, `Stage ${i + 1}`, i + 1, i + 2, { link: `/stages/${i}` }));
/** A hidden step with one step inside, hidden in one of the two ways. */
const secret = (absence: unknown): Step[] => [
  node('a', 'Zed clinic', 2, 6, { absence, link: '/visits/zed-5521' }), node('b', 'Scan', 2, 3, { parent: 'a' }),
];
const hiddenOuter = (id: string, absence: unknown) => vector(id, [render(secret(absence)), read('rowPlaces'), press(0)], {
  before: { rowPlaces: [0] }, rowPlaces: [0, 1], rowLabels: [null, 'Scan'], buttonNames: ['hidden', null],
  nowhere: ['Zed clinic', 'zed-5521'], linkTargets: [],
});

/** Steps inside steps: the tree, what a closed step says, the scale, an estimate and the narrow box. */
const inside = [
  plan('inside/one-level', tree, {
    rowPlaces: [0, 1, 2, 3], readPlaces: [0, 1, 2, 3], tree: [[0, null], [1, 0], [1, 0], [0, null]],
    planBars: [[0, 0.1, 0.5], [1, 0.1, 0.2], [2, 0.2, 0.4], [3, 0.5, 0.7]], tracksAlike: true, setInFault: [],
    warned: false,
  }, { opened: ['a'] }),
  plan('inside/three-levels', deep, {
    rowPlaces: [0, 1, 2, 3], tree: [[0, null], [1, 0], [2, 1], [3, 2]], tracksAlike: true, setInFault: [],
  }, { opened: ['a', 'b', 'c'] }),
  plan('inside/an-inner-step-before-its-outer-one', [
    node('b', 'Compile', 2, 3, { parent: 'a' }), node('d', 'Plan', 1, 2), node('a', 'Build', 2, 6),
    node('c', 'Test', 3, 5, { parent: 'a' }),
  ], {
    rowPlaces: [1, 2, 0, 3], rowLabels: ['Plan', 'Build', 'Compile', 'Test'], tree: [[0, null], [0, null], [1, 1], [1, 1]],
    warned: false,
  }, { opened: ['a'] }),
  plan('inside/siblings-keep-the-given-order', [
    node('a', 'Build', 2, 6), node('b', 'Later', 4, 5, { parent: 'a' }), node('c', 'Sooner', 2, 3, { parent: 'a' }),
  ], { rowLabels: ['Build', 'Later', 'Sooner'] }, { opened: ['a'] }),
  plan('inside/a-parent-that-is-not-in-the-list', [
    node('a', 'Build', 2, 4), node('b', 'Test', 4, 6, { parent: 'key-zz9' }),
  ], { rowPlaces: [0, 1], tree: [[0, null], [0, null]], nowhere: ['key-zz9'], warned: true }),
  plan('inside/a-parent-key-that-two-steps-have', [
    node('x', 'Build', 2, 4), node('x', 'Sign', 2, 3), node('b', 'Test', 3, 4, { parent: 'x' }),
  ], { rowPlaces: [0, 1, 2], tree: flat, buttonNames: [null, null, null], warned: true }),
  plan('inside/a-step-that-is-its-own-parent', [
    node('a', 'Build', 2, 4, { parent: 'a' }), node('b', 'Test', 4, 6),
  ], { rowPlaces: [0, 1], tree: [[0, null], [0, null]], buttonNames: [null, null], warned: true }),
  plan('inside/a-circle-of-two-parents', [
    node('a', 'Build', 2, 4, { parent: 'b' }), node('b', 'Test', 4, 6, { parent: 'a' }), node('c', 'Ship', 6, 7),
  ], { rowPlaces: [0, 1, 2], tree: flat, buttonNames: [null, null, null], warned: true }),
  plan('inside/parents-without-keys', [
    { label: 'Build', start: on(2), end: on(6) }, { label: 'Compile', start: on(2), end: on(3), parent: 'Build' },
    { label: 'Test', start: on(3), end: on(4), parent: 'Build' },
  ], { rowPlaces: [0, 1, 2], tree: flat, buttonNames: [null, null, null], warnings: 1 }),
  plan('inside/the-steps-in-a-dropped-step-are-dropped', [
    node('a', 'Build', 2, 8, { dropped: true }), node('b', 'Compile', 2, 8, { parent: 'a' }),
    node('c', 'Link', 2, 8, { parent: 'b' }), node('d', 'Ship', 3, 4),
  ], { droppedSaid: [true, true, true, false], daysSaid: [null, at(4), at(10)], roomSaid: ['room', 8640] },
  { opened: ['a', 'b'], attributes: { latest: on(10) } }),
  hiddenOuter('inside/an-outer-step-with-a-hidden-name', hidden),
  hiddenOuter('inside/an-outer-step-with-hidden-true', { hidden: true }),
  plan('inside/a-need-of-a-step-in-a-closed-step', [
    node('a', 'Build', 2, 4), node('b', 'Compile', 2, 3, { parent: 'a' }), node('d', 'Ship', 4, 6, { needs: ['b'] }),
  ], { rowPlaces: [0, 2], needsSaid: [[], ['Compile']], warned: false }),
  plan('inside/a-step-that-needs-the-step-it-stands-in', [
    node('a', 'Build', 2, 6), node('b', 'Compile', 2, 5, { parent: 'a' }), node('c', 'Link', 2, 3, { parent: 'b', needs: ['a'] }),
  ], { rowPlaces: [0, 1, 2], warned: true }, { opened: ['a', 'b'] }),
  plan('inside/an-outer-step-that-needs-its-inner-one', [
    node('a', 'Build', 2, 6, { needs: ['b'] }), node('b', 'Compile', 2, 3, { parent: 'a' }),
  ], { rowPlaces: [0], warned: true }),

  vector('inside/done-counts-the-steps-directly-inside', [
    render([
      node('a', 'Build', 2, 8), node('b', 'Compile', 2, 4, { parent: 'a', realStart: on(2), realEnd: on(4) }),
      node('c', 'Test', 4, 6, { parent: 'a', realStart: on(4) }),
      node('e', 'Old', 2, 3, { parent: 'a', dropped: true, realStart: on(2), realEnd: on(3) }),
      node('f', 'Pack', 6, 7, { parent: 'a', realStart: on(6), realEnd: on(7) }),
      node('g', 'Parse', 2, 3, { parent: 'b', realStart: on(2), realEnd: on(3) }),
      node('h', 'Emit', 3, 4, { parent: 'b' }),
    ]),
    read('rowPlaces', 'innerDone'),
    press(0),
  ], {
    before: { rowPlaces: [0], innerDone: [[2, 3]] },
    rowPlaces: [0, 1, 2, 3, 4], innerDone: [[2, 3], [1, 2], null, null, null],
  }),
  plan('inside/none-done', [
    node('a', 'Build', 2, 6), node('b', 'Compile', 2, 3, { parent: 'a', realStart: on(2) }),
    node('c', 'Test', 3, 5, { parent: 'a' }),
  ], { innerDone: [[0, 2]] }),
  plan('inside/all-done', [
    node('a', 'Build', 2, 6), node('b', 'Compile', 2, 3, { parent: 'a', realStart: on(2), realEnd: on(3) }),
    node('c', 'Test', 3, 5, { parent: 'a', realStart: on(3), realEnd: on(5) }),
  ], { innerDone: [[2, 2]] }),
  vector('inside/a-step-running-past-its-end-needs-a-look', [
    render([
      node('a', 'Build', 2, 9), node('b', 'Compile', 2, 4, { parent: 'a', realStart: on(2) }),
      node('c', 'Test', 4, 8, { parent: 'a', realStart: on(4) }),
    ]),
    read('needLook', 'lookSigned'),
    { do: 'set', attributes: { now: on(5) } },
  ], { before: { needLook: [0], lookSigned: [null] }, needLook: [1], lookSigned: [true] }),
  plan('inside/an-end-after-the-outer-end-needs-a-look', [
    node('a', 'Build', 2, 5), node('b', 'Compile', 2, 6, { parent: 'a' }), node('c', 'Test', 3, 5, { parent: 'a' }),
  ], { rowPlaces: [0], needLook: [1], lookSigned: [true] }),
  plan('inside/a-warning-or-an-error-needs-a-look', [
    node('a', 'Build', 2, 8), node('b', 'Compile', 2, 3, { parent: 'a', tone: 'warning' }),
    node('c', 'Test', 3, 4, { parent: 'a', tone: 'error' }), node('e', 'Pack', 4, 5, { parent: 'a', tone: 'success' }),
    node('f', 'Note', 5, 6, { parent: 'a', tone: 'info' }), node('d', 'Ship', 8, 9, { tone: 'error' }),
  ], { rowPlaces: [0, 5], needLook: [2, 0], lookSigned: [true, null] }),
  vector('inside/a-look-from-two-levels-down', [
    render([
      node('a', 'Build', 2, 8), node('b', 'Compile', 2, 6, { parent: 'a' }),
      node('c', 'Link', 2, 4, { parent: 'b', tone: 'error' }),
    ]),
    read('rowPlaces', 'needLook'),
    press(0),
  ], { before: { rowPlaces: [0], needLook: [1] }, rowPlaces: [0, 1], needLook: [1, 1], lookSigned: [true, true] }),
  plan('inside/a-step-with-two-reasons-is-counted-once', [
    node('a', 'Build', 2, 4), node('b', 'Compile', 2, 6, { parent: 'a', tone: 'error', realStart: on(2) }),
  ], { needLook: [1] }, { attributes: { now: on(7) } }),
  vector('inside/a-finished-plan-asks-for-no-look', [
    render([
      node('a', 'Build', 2, 6, { realStart: on(2), realEnd: on(8) }),
      node('b', 'Compile', 2, 4, { parent: 'a', realStart: on(2), realEnd: on(7) }),
      node('c', 'Test', 4, 6, { parent: 'a', realStart: on(4), realEnd: on(6) }),
    ], { attributes: { now: on(10) } }),
    read('needLook', 'innerDone', 'lookSigned'),
    press(0),
  ], {
    before: { needLook: [0], innerDone: [[2, 2]], lookSigned: [null] },
    needLook: [0, 0, 0], endDiff: [2880, 4320, 0],
  }),

  vector('inside/scale-opening-moves-no-bar', [
    render(tree), read('planBars'), press(0),
  ], {
    before: { planBars: [[0, 0.1, 0.5], [3, 0.5, 0.7]] },
    planBars: [[0, 0.1, 0.5], [1, 0.1, 0.2], [2, 0.2, 0.4], [3, 0.5, 0.7]], tracksAlike: true,
  }),
  plan('inside/scale-an-inner-time-stretches-the-window', [
    node('a', 'Build', 2, 4), node('b', 'Compile', 2, 10, { parent: 'a' }),
  ], { rowPlaces: [0], windowSaid: [at(2), at(10)], planBars: [[0, 0, 0.25]] }, { without: ['from', 'to'] }),
  vector('inside/scale-an-outer-step-outside-the-window-stays', [
    render([node('a', 'Build', 12, 14), node('b', 'Compile', 3, 4, { parent: 'a' }), node('d', 'Ship', 6, 7)]),
    read('rowPlaces', 'leftOut'),
    press(0),
  ], { before: { rowPlaces: [0, 2], leftOut: {} }, rowPlaces: [0, 1, 2], rowLabels: ['Build', 'Compile', 'Ship'] }),
  vector('inside/scale-left-out-inner-steps-are-counted-once', [
    render([
      node('a', 'Build', 2, 6), node('b', 'Late', 12, 13, { parent: 'a' }), node('c', 'Test', 3, 4, { parent: 'a' }),
      node('x', 'Next year', 14, 15), node('y', 'Part of it', 16, 17, { parent: 'x' }),
    ]),
    read('rowPlaces', 'leftOut', 'innerDone'),
    press(0),
  ], {
    before: { rowPlaces: [0], leftOut: { outside: 3 }, innerDone: [[0, 2]] },
    rowPlaces: [0, 2], leftOut: { outside: 3 },
  }),
  plan('inside/scale-the-last-planned-end-is-an-inner-one', [
    node('a', 'Build', 2, 4), node('b', 'Compile', 3, 8, { parent: 'a' }), node('d', 'Ship', 5, 6),
  ], { rowPlaces: [0, 2], daysSaid: [null, at(8), at(10)], roomSaid: ['room', 2880] }, { attributes: { latest: on(10) } }),

  plan('inside/estimate-alone', [
    { key: 'a', label: 'Build', work: 'PT1H', from: 'estimated' },
    { key: 'b', label: 'Compile', parent: 'a', work: 'PT30M', from: 'estimated' },
  ], {
    planState: [null, null], workSaid: [[60, 0], [30, 0]], sourceSaid: ['estimated', 'estimated'], planBars: [],
    warned: false,
  }, { opened: ['a'] }),
  plan('inside/estimate-neither-time-nor-hours', [
    node('a', 'Build', 2, 4), { key: 'b', label: 'Compile', parent: 'a' }, { key: 'd', label: 'Later' },
  ], {
    planState: [null, null, 'no time'], times: [[at(2), at(4)], [null, null], [null, null]], workSaid: [null, null, null],
  }, { opened: ['a'] }),

  plan('inside/narrow-three-levels-at-320', deep, {
    tree: [[0, null], [1, 0], [2, 1], [3, 2]], sideways: false, wordsWhole: true, namesAbove: true, wordsBelow: true,
    tracksAlike: true, setInFault: [],
  }, { width: 320, opened: ['a', 'b', 'c'] }),
];

/** Opening and closing. */
const opening = [
  plan('open/all-closed-at-first', tree, {
    rowPlaces: [0, 3], readPlaces: [0, 3], buttonNames: ['Build', null], buttonStates: ['closed', null], openedRead: [],
    events: [],
  }),
  vector('open/a-press-opens', [render(tree), read('rowPlaces', 'buttonStates'), press(0)], {
    before: { rowPlaces: [0, 3], buttonStates: ['closed', null] },
    rowPlaces: [0, 1, 2, 3], readPlaces: [0, 1, 2, 3], buttonStates: ['open', null, null, null], openedRead: ['a'],
    events: [['a', true]], aroundEvents: [['a', true]], focusOn: 0, focusIs: 'button', announced: [], beforeStayed: true,
  }),
  vector('open/a-second-press-closes', [render(tree), press(0), read('rowPlaces'), press(0)], {
    before: { rowPlaces: [0, 1, 2, 3] },
    rowPlaces: [0, 3], readPlaces: [0, 3], buttonStates: ['closed', null], openedRead: [],
    events: [['a', true], ['a', false]], focusOn: 0, focusIs: 'button',
  }),
  vector('open/a-press-on-a-later-step-moves-nothing-above-it', [
    render([node('d', 'Plan', 1, 2), node('a', 'Build', 2, 6), node('b', 'Compile', 2, 3, { parent: 'a' })]),
    read('rowPlaces'),
    press(1),
  ], { before: { rowPlaces: [0, 1] }, rowPlaces: [0, 1, 2], beforeStayed: true, focusOn: 1, focusIs: 'button' }),
  vector('open/the-page-opens', [render(tree), read('rowPlaces'), setOpened(['a'])], {
    before: { rowPlaces: [0, 3] },
    rowPlaces: [0, 1, 2, 3], buttonStates: ['open', null, null, null], openedRead: ['a'], events: [], announced: [],
  }),
  vector('open/the-page-closes', [render(tree, { opened: ['a'] }), read('rowPlaces'), setOpened([])], {
    before: { rowPlaces: [0, 1, 2, 3] }, rowPlaces: [0, 3], buttonStates: ['closed', null], openedRead: [], events: [],
  }),
  vector('open/a-change-makes-a-new-list', [
    render([...tree.slice(0, 3), node('d', 'Ship', 6, 8, { done: 'Sent' })], { opened: ['a'] }),
    read('openedRead'),
    press(3),
  ], { before: { openedRead: ['a'] }, openedRead: ['a', 'd'], pageList: ['a'], openedIsPageList: false }),
  vector('open/a-key-that-no-step-has-is-kept', [
    render(tree, { opened: ['z'] }), read('openedRead', 'rowPlaces'), press(0),
  ], { before: { openedRead: ['z'], rowPlaces: [0, 3] }, openedRead: ['a', 'z'], warned: false }),
  vector('open/lists-that-bring-the-key', [
    render(tree, { opened: ['z'] }),
    read('rowPlaces'),
    { do: 'set', properties: lists([node('z', 'Deploy', 2, 6), node('y', 'Copy', 2, 3, { parent: 'z' })]) },
  ], {
    before: { rowPlaces: [0, 3] },
    rowPlaces: [0, 1], buttonStates: ['open', null], openedRead: ['z'], events: [],
  }),
  vector('open/lists-set-anew-keep-it-open', [
    render(tree), press(0), read('rowPlaces'), anew([3, 0, 1, 2], tree),
  ], {
    before: { rowPlaces: [0, 1, 2, 3] },
    rowPlaces: [0, 1, 2, 3], rowLabels: ['Ship', 'Build', 'Compile', 'Test'], buttonStates: [null, 'open', null, null],
    openedRead: ['a'], events: [['a', true]],
  }),
  vector('open/the-focus-inside-stays-with-its-step', [
    render(linked(tree), { opened: ['a'] }), { do: 'focus', record: 2 }, read('focusOn'), anew([3, 0, 1, 2], linked(tree)),
  ], { before: { focusOn: 2 }, focusOn: 3, focusIs: 'link', rowLabels: ['Ship', 'Build', 'Compile', 'Test'] }),
  vector('open/the-page-closes-around-the-focus', [
    render(linked(tree), { opened: ['a'] }), { do: 'focus', record: 2 }, read('focusOn', 'focusIs'), setOpened([]),
  ], { before: { focusOn: 2, focusIs: 'link' }, rowPlaces: [0, 3], focusOn: 0, focusIs: 'button', events: [] }),
  vector('open/a-step-without-a-key', [
    render([{ label: 'Sign', start: on(2), end: on(3), done: 'Signed by two' }, { label: 'Pour', start: on(3), end: on(4) }]),
    press(0),
    read('doneSaid', 'openedRead'),
    press(0),
  ], {
    before: { doneSaid: ['Signed by two', null], openedRead: [] }, doneSaid: [null, null], buttonStates: ['closed', null],
    openedRead: [], events: [],
  }),
  // RV-16: the number 0 is a key like any other.
  vector('open/a-step-keyed-zero', [
    render(zeroKeyed), press(0), read('openedRead', 'events', 'doneSaid'), anew([1, 0], zeroKeyed),
  ], {
    before: { openedRead: [0], events: [[0, true]], doneSaid: ['Signed by two', null] },
    openedRead: [0], events: [[0, true]], doneSaid: [null, 'Signed by two'], buttonStates: [null, 'open'],
    rowLabels: ['Pour', 'Sign'],
  }),
  vector('open/a-step-without-a-key-closes-at-new-lists', [
    render([{ label: 'Sign', start: on(2), end: on(3), done: 'Signed by two' }]),
    press(0),
    read('doneSaid', 'openedRead'),
    { do: 'set', properties: { labels: ['Seal'] } },
  ], {
    before: { doneSaid: ['Signed by two'], openedRead: [] }, doneSaid: [null], rowLabels: ['Seal'], buttonStates: ['closed'],
    openedRead: [],
  }),
  vector('open/a-step-without-a-key-stays-open-at-new-actions', [
    render([{ label: 'Sign', start: on(2), end: on(3), done: 'Signed by two' }]),
    press(0),
    read('doneSaid', 'buttonStates', 'openedRead'),
    { do: 'set', properties: { actions: [[{ kind: 'sign', time: 'PT1H' }]], kinds: [{ kind: 'sign', label: 'Signs' }] } },
  ], {
    before: { doneSaid: ['Signed by two'], buttonStates: ['open'], openedRead: [] },
    actionsSaid: [[['Signs', 60, false, null, null]]], doneSaid: ['Signed by two'], buttonStates: ['open'], openedRead: [],
  }),
  ...([
    ['actions', { actions: [[{ kind: 'sign', time: 'PT2H' }]] }, [['Signs', 120, false, null, null]]],
    ['kinds', { kinds: [{ kind: 'sign', label: 'Signatures' }] }, [['Signatures', 60, false, null, null]]],
  ] as const).map(([name, properties, actionsSaid]) => vector(`open/a-step-without-a-key-stays-open-at-new-${name}-alone`, [
    render([{ label: 'Sign', start: on(2), end: on(3), done: 'Signed by two', actions: [{ kind: 'sign', time: 'PT1H' }] }], {
      kinds: [{ kind: 'sign', label: 'Signs' }],
    }),
    press(0),
    read('doneSaid', 'buttonStates', 'openedRead'),
    { do: 'set', properties },
  ], {
    before: { doneSaid: ['Signed by two'], buttonStates: ['open'], openedRead: [] },
    actionsSaid: [actionsSaid], doneSaid: ['Signed by two'], buttonStates: ['open'], openedRead: [],
  })),
  vector('open/tab-reaches-links-and-buttons-in-order', [
    render([
      node('a', 'Build', 2, 4, { link: '/a' }), node('b', 'Compile', 2, 3, { parent: 'a', link: '/b' }),
      node('c', 'Test', 3, 4, { parent: 'a', done: 'Green' }), node('d', 'Ship', 4, 6, { link: '/d' }),
      node('e', 'Copy', 4, 5, { parent: 'd', link: '/e' }),
    ], { opened: ['a'] }),
  ], {
    rowPlaces: [0, 1, 2, 3],
    tabOrder: [[0, 'link'], [0, 'button'], [1, 'link'], [2, 'button'], [3, 'link'], [3, 'button']],
  }),
  vector('open/what-done-means-and-the-risks', [
    render([
      node('a', 'Sign', 2, 3, { done: 'Signed by two' }), node('b', 'Pour', 3, 4, { risk: 'Rain may stop it' }),
      node('c', 'Dry', 4, 5),
    ]),
    read('doneSaid', 'risksSaid', 'noText', 'buttonNames'),
    press(0),
    press(1),
  ], {
    before: {
      doneSaid: [null, null, null], risksSaid: [null, null, null], noText: ['Signed by two', 'Rain may stop it'],
      buttonNames: ['Sign', 'Pour', null],
    },
    doneSaid: ['Signed by two', null, null], risksSaid: [null, 'Rain may stop it', null],
    text: ['Signed by two', 'Rain may stop it'], events: [['a', true], ['b', true]],
  }),
  plan('open/markup-in-both-texts-stays-text', [
    node('a', 'Sign', 2, 3, { done: '<i>signed</i>', risk: '<em>rain</em>' }),
  ], {
    noElement: ['i', 'em'], text: ['<i>signed</i>', '<em>rain</em>'], doneSaid: ['<i>signed</i>'],
    risksSaid: ['<em>rain</em>'],
  }, { opened: ['a'] }),
  vector('open/the-scale-stays-in-sight', [
    render(long, { window: 'low' }), { do: 'scroll', to: 'last' },
  ], { hasTicks: true, scaleInSight: true }),
  vector('open/the-scale-goes-with-the-plan', [
    render(long, { window: 'low' }), read('scaleInSight'), { do: 'scroll', to: 'past' },
  ], { before: { scaleInSight: true }, scaleInSight: false }),
  vector('open/tab-back-up-with-nothing-covered', [
    render(long, { window: 'low' }), { do: 'scroll', to: 'last' },
  ], { backStops: [7, 6, 5, 4, 3, 2, 1, 0].map((record) => [record, false]) }),
];

/** Kinds of action: three of work and two of waiting. */
const WRITE = 'AI writes';
const JUDGE = 'AI reads and judges';
const TESTS = 'Tests run';
const OTHER = 'Waits for another session';
const HOUR = 'Waits for a fixed hour';
const kinds = [
  { kind: 'write', label: WRITE }, { kind: 'judge', label: JUDGE }, { kind: 'test', label: TESTS },
  { kind: 'other', label: OTHER, waiting: true }, { kind: 'hour', label: HOUR, waiting: true },
];
/** One action; a length left out is not known. */
const act = (kind: string, time?: string, more: { from?: string; text?: string } = {}) => (
  { kind, ...(time === undefined ? {} : { time }), ...more });
/** A step from 2 to 6 March with these actions. */
const doing = (actions: unknown, more: Step = {}): Step => ({ key: 'a', label: 'Build', start: on(2), end: on(6), actions, ...more });
/** What the words say of one action or one sum. */
const said = (kind: string, time: number | string | null, atLeast = false, source: string | null = null,
  words: string | null = null) => [kind, time, atLeast, source, words];
const acting = (id: string, steps: Step[], expect: Record<string, unknown>, extra: Extra = {}) =>
  plan(`actions/${id}`, steps, expect, { kinds, ...extra });

const nine = Array.from({ length: 9 }, (_, i) => ({ kind: `w${i + 1}`, label: `Kind of work ${i + 1}` }));
const many = Array.from({ length: 200 }, (_, i) => ({ kind: `m${i + 1}`, label: `Kind ${i + 1}` }));
/** A kind that is hidden, in one of the two ways, beside one that is not. */
const hiddenKind = (id: string, absence: unknown) => acting(id, [doing([act('zk-clinic', 'PT1H'), act('write', 'PT2H')])], {
  actionsSaid: [[said('other', 60), said(WRITE, 120)]], legendKinds: [WRITE], actionPieces: [[0, WRITE, 0, 1]],
  nowhere: ['Zed clinic', 'zk-clinic', 'Zq'], warned: true,
}, { opened: ['a'], kinds: [{ kind: 'zk-clinic', label: 'Zed clinic', sign: 'Zq', absence }, ...kinds] });

const mixed = [
  act('test', 'PT1H', { from: 'estimated' }), act('write', 'PT9M', { from: 'measured' }), act('write'),
  act('test', 'PT2H', { from: 'estimated' }), act('judge', 'PT1M', { from: 'measured' }),
  act('judge', 'PT1M', { from: 'estimated' }),
];
const mixedSums = [said(WRITE, 9, true, 'measured'), said(JUDGE, 2), said(TESTS, 180, false, 'estimated')];

/** An outer step over two levels of inner ones. */
const nested: Step[] = [
  node('a', 'Build', 2, 9), node('b', 'Compile', 2, 8, { parent: 'a' }),
  node('c', 'Link', 2, 4, { parent: 'b', actions: [act('write', 'PT9M'), act('test', 'PT24M')] }),
  node('d', 'Check', 4, 6, { parent: 'a', actions: [act('write', 'PT18M'), act('other')] }),
  node('e', 'Old', 4, 6, { parent: 'a', dropped: true, actions: [act('write', 'PT1H')] }),
];

/** What kind of action each step holds. */
const actions = [
  acting('work-and-waiting', [
    doing([act('write', 'PT2H'), act('other', 'PT6H')]),
    { key: 'b', label: 'Ship', start: on(6), end: on(8), actions: [act('write', 'PT1H')] },
  ], {
    actionsSaid: [[said(WRITE, 120), said(OTHER, 360)], [said(WRITE, 60)]], innerSumsSaid: [false, false],
    actionPieces: [[0, WRITE, 0, 0.25], [0, OTHER, 0.25, 1], [1, WRITE, 0, 0.13]],
    actionsBelow: true, actionsThinner: true, piecesSeen: true, piecesInside: true, actionMarks: 0, actionBarHidden: true,
    nowAt: [[0, 0.4], [1, 0.4]], latestAt: [[0, 0.9], [1, 0.9]],
    legendKinds: [WRITE, OTHER], legendSigns: [[WRITE, 'pattern'], [OTHER, '4']], legendOutlined: [OTHER],
    pieceSigns: [[0, WRITE, 'pattern'], [0, OTHER, '4'], [1, WRITE, 'pattern']], kindsApart: true, legendGroups: 2,
    saysHowMuch: true, saysUnknownLength: false, unknownLook: null, buttonStates: ['closed', null], warned: false,
  }, { attributes: { now: on(5), latest: on(10) } }),
  acting('two-kinds-of-waiting', [doing([act('other', 'PT4H'), act('hour', 'PT4H')])], {
    legendSigns: [[OTHER, '4'], [HOUR, '5']], legendOutlined: [OTHER, HOUR],
    pieceSigns: [[0, OTHER, '4'], [0, HOUR, '5']], kindsApart: true,
  }),
  acting('nine-kinds', [doing(nine.map((entry) => act(entry.kind, 'PT1H')))], {
    legendKinds: nine.map((entry) => entry.label),
    legendSigns: nine.map((entry, i) => [entry.label, i < 8 ? 'pattern' : '9']), legendOutlined: [],
    pieceSigns: nine.map((entry, i) => [0, entry.label, i < 8 ? 'pattern' : '9']), kindsApart: true,
  }, { kinds: nine }),
  acting('an-own-sign-on-work-and-on-waiting', [doing([act('write', 'PT4H'), act('other', 'PT4H')])], {
    legendSigns: [[WRITE, '✓'], [OTHER, '⏳']], legendOutlined: [OTHER], pieceSigns: [[0, WRITE, '✓'], [0, OTHER, '⏳']],
    kindsApart: true, warned: false,
  }, { kinds: [{ kind: 'write', label: WRITE, sign: '✓' }, { kind: 'other', label: OTHER, waiting: true, sign: '⏳' }] }),
  acting('own-signs-that-cannot-be-used', [doing([act('write', 'PT2H'), act('other', 'PT2H'), act('hour', 'PT2H')])], {
    legendSigns: [[WRITE, 'pattern'], [OTHER, '2'], [HOUR, '3']], kindsApart: true, warned: true,
  }, {
    kinds: [
      { kind: 'write', label: WRITE, sign: 'abc' }, { kind: 'other', label: OTHER, waiting: true, sign: '!' },
      { kind: 'hour', label: HOUR, waiting: true, sign: '!' },
    ],
  }),
  acting('two-entries-of-one-kind', [doing([act('write', 'PT1H'), act('test', 'PT1H')])], {
    legendKinds: [WRITE, TESTS], legendSigns: [[WRITE, 'pattern'], [TESTS, 'pattern']], nowhere: ['Second name'],
    warned: true,
  }, { kinds: [{ kind: 'write', label: WRITE }, { kind: 'write', label: 'Second name' }, { kind: 'test', label: TESTS }] }),
  acting('a-kind-without-a-label', [doing([act('zk-bare', 'PT1H'), act('write', 'PT2H'), act('zk-lost', 'PT1H')])], {
    actionsSaid: [[said('other', 60), said(WRITE, 120), said('other', 60)]], legendKinds: [WRITE],
    actionPieces: [[0, WRITE, 0, 1]], nowhere: ['zk-bare', 'zk-lost'], warned: true,
  }, { opened: ['a'], kinds: [{ kind: 'zk-bare' }, ...kinds, { kind: 'zk-lost', absence: { reason: 'unknown' } }] }),
  hiddenKind('a-kind-label-hidden-by-reason', hidden),
  hiddenKind('a-kind-label-with-hidden-true', { hidden: true }),
  acting('actions-without-kinds', [doing([act('zk-write', 'PT1H'), act('zk-wait')])], {
    actionsSaid: [[said('other', 60), said('other', 'unknown')]], actionPieces: [], legendKinds: [],
    nowhere: ['zk-write', 'zk-wait'], buttonStates: ['open'], warned: true,
  }, { opened: ['a'], kinds: [] }),
  acting('the-legend-takes-the-order-of-the-kinds', [
    doing([act('test', 'PT2H')]), { key: 'b', label: 'Ship', start: on(6), end: on(8), actions: [act('write', 'PT2H')] },
  ], { legendKinds: [WRITE, TESTS], legendSigns: [[WRITE, 'pattern'], [TESTS, 'pattern']], nowhere: [HOUR, OTHER, JUDGE] }),
  acting('markup-stays-text', [doing([act('write', 'PT1H', { text: '<s>long</s>' }), act('test', 'PT1H')])], {
    noElement: ['u', 's'], text: ['<u>AI</u> writes', '<s>long</s>'],
  }, { opened: ['a'], kinds: [{ kind: 'write', label: '<u>AI</u> writes' }, { kind: 'test', label: TESTS }] }),

  acting('each-source', [doing([
    act('write', 'PT1H', { from: 'estimated' }), act('judge', 'PT2H', { from: 'measured' }),
    act('test', 'PT3H', { from: 'earlier' }), act('other', 'PT4H'),
  ])], {
    actionsSaid: [[said(WRITE, 60, false, 'estimated'), said(JUDGE, 120, false, 'measured'),
      said(TESTS, 180, false, 'earlier'), said(OTHER, 240)]], warned: false,
  }, { opened: ['a'] }),
  acting('an-unknown-source-word', [doing([act('write', 'PT1H', { from: 'zk-guess' })])], {
    actionsSaid: [[said(WRITE, 60)]], nowhere: ['zk-guess'], warned: true,
  }),
  acting('a-time-that-cannot-be-read', [doing([act('write', 'P1D'), act('test', 'PT1H')])], {
    actionsSaid: [[said(WRITE, 'unreadable'), said(TESTS, 60)]],
    actionPieces: [[0, TESTS, 0, 1], [0, 'unknown', 1, null]], warned: true,
  }, { opened: ['a'] }),
  acting('no-time-on-work-and-on-waiting', [doing([act('write'), act('test', 'PT1H'), act('other')])], {
    actionsSaid: [[said(WRITE, 'unknown'), said(TESTS, 60), said(OTHER, 'unknown')]],
    actionPieces: [[0, TESTS, 0, 1], [0, 'unknown', 1, null]], saysUnknownLength: true, unknownLook: 'not known',
    piecesInside: true, warned: false,
  }, { opened: ['a'] }),
  acting('words-in-place-of-the-length', [doing([act('write', 'PT30M', { text: '5 to 60 min' }),
    act('test', undefined, { text: 'a short run' })])], {
    actionsSaid: [[said(WRITE, null, false, null, '5 to 60 min'), said(TESTS, null, false, null, 'a short run')]],
    actionPieces: [[0, WRITE, 0, 1], [0, 'unknown', 1, null]], warned: false,
  }, { opened: ['a'] }),
  acting('words-without-a-time-make-a-sum-at-least', [doing([act('write', 'PT9M'), act('write', undefined, { text: 'a while' })])], {
    actionsSaid: [[said(WRITE, 9, true)]], actionPieces: [[0, WRITE, 0, 1], [0, 'unknown', 1, null]],
  }),
  acting('a-time-of-nothing', [doing([act('write', 'PT0M'), act('test', 'PT1H')])], {
    actionsSaid: [[said(WRITE, 0), said(TESTS, 60)]], actionPieces: [[0, TESTS, 0, 1]], legendKinds: [TESTS], warned: false,
  }, { opened: ['a'] }),
  acting('an-entry-that-is-not-a-list', [
    doing(act('write', 'PT9M')), { key: 'b', label: 'Ship', start: on(6), end: on(8), actions: [act('test', 'PT1H')] },
  ], { actionsSaid: [[], [said(TESTS, 60)]], actionPieces: [[1, TESTS, 0, 1]], rowLabels: ['Build', 'Ship'], warned: true }),
  acting('two-of-one-kind-in-one-step', [doing([act('test', 'PT4H'), act('write', 'PT2H'), act('write', 'PT2H')])], {
    actionsSaid: [[said(TESTS, 240), said(WRITE, 120), said(WRITE, 120)]],
    actionPieces: [[0, WRITE, 0, 0.5], [0, TESTS, 0.5, 1]],
  }, { opened: ['a'] }),
  vector('actions/no-actions-says-nothing', [
    render([doing([act('write', 'PT1H')]), { key: 'b', label: 'Ship', start: on(6), end: on(8) }], { kinds }),
    read('actionsSaid', 'actionPieces', 'legendKinds', 'saysHowMuch'),
    { do: 'set', properties: { actions: [null, []] } },
  ], {
    before: { actionsSaid: [[said(WRITE, 60)], []], actionPieces: [[0, WRITE, 0, 1]], legendKinds: [WRITE], saysHowMuch: true },
    actionsSaid: [[], []], actionPieces: [], legendKinds: [], saysHowMuch: false,
  }),

  vector('actions/one-measure-and-opening-moves-nothing', [
    render([
      node('a', 'Build', 2, 6, { actions: [act('write', 'PT1H'), act('test', 'PT1H')] }),
      node('b', 'Compile', 2, 3, { parent: 'a', actions: [act('write', 'PT8H')] }),
      node('d', 'Ship', 6, 8, { actions: [act('test', 'PT2H')] }),
    ], { kinds }),
    read('actionPieces'),
    press(0),
  ], {
    before: { actionPieces: [[0, WRITE, 0, 0.13], [0, TESTS, 0.13, 0.25], [2, TESTS, 0, 0.25]] },
    actionPieces: [[0, WRITE, 0, 0.13], [0, TESTS, 0.13, 0.25], [1, WRITE, 0, 1], [2, TESTS, 0, 0.25]],
  }),
  acting('a-long-wait-beside-minutes-at-360', [
    doing([act('write', 'PT9M'), act('judge', 'PT1M'), act('test', 'PT2M'), act('other', 'PT35H')]),
    { key: 'b', label: 'Ship', start: on(6), end: on(8), actions: [act('write', 'PT9M')] },
  ], {
    piecesSeen: true, piecesInside: true, sideways: false, pieceSigns: [[0, OTHER, '4']],
    actionPieces: [[0, WRITE, 0, 0], [0, JUDGE, 0, 0], [0, TESTS, 0, 0.01], [0, OTHER, 0.01, 1], [1, WRITE, 0, 0]],
  }, { width: 360 }),
  acting('unknown-pieces-are-alike', [
    doing([act('other')]),
    { key: 'b', label: 'Ship', start: on(6), end: on(8), actions: [act('write', 'PT8H'), act('hour'), act('test')] },
    { key: 'c', label: 'Tell', start: on(8), end: on(9), actions: [act('write', 'PT1H'), act('write')] },
  ], {
    actionPieces: [[0, 'unknown', 0, null], [1, WRITE, 0, 1], [1, 'unknown', 1, null], [2, WRITE, 0, 0.13],
      [2, 'unknown', 0.13, null]],
    unknownAlike: true, unknownLook: 'not known', saysUnknownLength: true, piecesInside: true, piecesSeen: true,
  }),
  vector('actions/a-window-that-cannot-be-used-keeps-the-actions', [
    render([doing([act('write', 'PT1H'), act('test', 'PT1H')])], { kinds }),
    read('drawing', 'planBars', 'actionPieces'),
    { do: 'set', attributes: { from: on(11), to: on(1) } },
  ], {
    before: { drawing: true, planBars: [[0, 0.1, 0.5]], actionPieces: [[0, WRITE, 0, 0.5], [0, TESTS, 0.5, 1]] },
    drawing: false, planBars: [], actionPieces: [[0, WRITE, 0, 0.5], [0, TESTS, 0.5, 1]], legendKinds: [WRITE, TESTS],
  }),

  vector('actions/sums-of-inner-steps-at-two-depths', [
    render(nested, { kinds }), read('rowPlaces', 'actionsSaid', 'innerSumsSaid'), press(0),
  ], {
    before: {
      rowPlaces: [0], actionsSaid: [[said(WRITE, 27), said(TESTS, 24), said(OTHER, 'unknown')]], innerSumsSaid: [true],
    },
    rowPlaces: [0, 1, 3, 4],
    actionsSaid: [[said(WRITE, 27), said(TESTS, 24), said(OTHER, 'unknown')], [said(WRITE, 9), said(TESTS, 24)],
      [said(WRITE, 18), said(OTHER, 'unknown')], [said(WRITE, 60)]],
    innerSumsSaid: [true, true, false, false],
    actionPieces: [[0, WRITE, 0, 0.45], [0, TESTS, 0.45, 0.85], [0, 'unknown', 0.85, null], [1, WRITE, 0, 0.15],
      [1, TESTS, 0.15, 0.55], [3, WRITE, 0, 0.3], [3, 'unknown', 0.3, null], [4, WRITE, 0, 1]],
  }),
  acting('own-actions-win-over-inner-ones', [
    node('a', 'Build', 2, 6, { actions: [act('judge', 'PT1H'), act('judge', 'PT1H')] }),
    node('b', 'Compile', 2, 3, { parent: 'a', actions: [act('write', 'PT9M')] }),
  ], {
    actionsSaid: [[said(JUDGE, 120)]], innerSumsSaid: [false], actionPieces: [[0, JUDGE, 0, 1]], legendKinds: [WRITE, JUDGE],
  }),
  vector('actions/closed-says-sums-and-open-one-by-one', [
    render([doing(mixed)], { kinds }), read('actionsSaid'), press(0),
  ], {
    before: { actionsSaid: [mixedSums] },
    actionsSaid: [[said(TESTS, 60, false, 'estimated'), said(WRITE, 9, false, 'measured'), said(WRITE, 'unknown'),
      said(TESTS, 120, false, 'estimated'), said(JUDGE, 1, false, 'measured'), said(JUDGE, 1, false, 'estimated')]],
    innerSumsSaid: [false], events: [['a', true]],
  }),
  acting('a-button-from-two-actions', [
    doing([act('write', 'PT1H'), act('test', 'PT1H')]),
    { key: 'b', label: 'Ship', start: on(6), end: on(8), actions: [act('write', 'PT1H')] },
    { key: 'c', label: 'Tell', start: on(8), end: on(9) },
  ], { buttonStates: ['closed', null, null], buttonNames: ['Build', null, null], actionsSaid: [[said(WRITE, 60), said(TESTS, 60)],
    [said(WRITE, 60)], []] }),
  acting('work-stays-apart', [doing([act('write', 'PT1H'), act('test', 'PT1H')], { work: 'PT6H' })], {
    workSaid: [[360, 5400]], actionsSaid: [[said(WRITE, 60), said(TESTS, 60)]], warned: false,
  }),
  acting('a-hidden-name-keeps-its-actions', [doing([act('write', 'PT1H'), act('test', 'PT1H')], { label: 'Zed audit', absence: hidden })], {
    rowLabels: [null], actionsSaid: [[said(WRITE, 60), said(TESTS, 60)]],
    actionPieces: [[0, WRITE, 0, 0.5], [0, TESTS, 0.5, 1]], nowhere: ['Zed audit'],
  }),
  acting('a-left-out-step-does-not-count', [
    { key: 'z', label: 'Later', start: on(12), end: on(13), actions: [act('hour', 'PT10H')] },
    doing([act('write', 'PT1H')]),
  ], { rowPlaces: [1], leftOut: { outside: 1 }, actionPieces: [[1, WRITE, 0, 1]], legendKinds: [WRITE] }),
  // PL-17: 200 pieces of 2 pixels need more than any track in a box 320 wide has.
  // PL-9: the track does not grow to hold them.
  acting('more-pieces-than-the-track-has-room-for', [doing(many.map((entry) => act(entry.kind, 'PT1H')))], {
    pieceCounts: [[0, 200]], piecesInside: true, sideways: false, tracksInBox: true,
  }, { width: 320, kinds: many }),
];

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
    // PL-1: there are as many steps as the longest of five lists.
    uneven('more-names-than-times', { labels: ['Build', 'Deploy'] }, {
      rowPlaces: [0, 1], rowLabels: ['Build', 'Deploy'], times: [[at(2), at(4)], [null, null]], noText: ['undefined', 'null'],
    }),
    uneven('more-planned-starts-than-names', { starts: [on(2), on(6)] }, {
      rowPlaces: [0, 1], rowLabels: ['Build', null], times: [[at(2), at(4)], [at(6), 'missing']], noText: ['undefined', 'null'],
    }),
    uneven('more-planned-ends-than-names', { ends: [on(4), on(7)] }, {
      rowPlaces: [0, 1], rowLabels: ['Build', null], times: [[at(2), at(4)], ['missing', at(7)]], noText: ['undefined', 'null'],
    }),
    uneven('more-real-starts-than-names', { realStarts: [null, on(6)] }, {
      rowPlaces: [0, 1], rowLabels: ['Build', null], times: [[at(2), at(4)], [null, null]], noText: ['undefined', 'null'],
    }),
    uneven('more-real-ends-than-names', { realEnds: [null, on(7)] }, {
      rowPlaces: [0, 1], rowLabels: ['Build', null], times: [[at(2), at(4)], [null, null]], noText: ['undefined', 'null'],
    }),
    uneven('more-texts-than-steps', { texts: [null, 'by the night team'], tones: [null, 'error'], works: [null, 'PT2H'] }, {
      rowPlaces: [0], rowLabels: ['Build'], times: [[at(2), at(4)]], noText: ['undefined', 'null', 'by the night team'],
    }),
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
    plan('reading/link-objects', [
      { label: 'Seven', link: { kind: 'address', state: 'resolved', href: 'https://other.example/7', origin: 'https://other.example' }, start: on(2), end: on(3) },
      { label: 'Refused', link: { kind: 'address', state: 'refused', reason: 'login', href: '/refused' }, start: on(3), end: on(4) },
      { label: 'Absent', link: { kind: 'address', state: 'absent', href: '/absent' }, start: on(4), end: on(5) },
      { label: 'Lacking', link: { kind: 'address', state: 'resolved', href: '/lacking' }, start: on(5), end: on(6) },
      { label: 'Shapeless', link: { href: '/shapeless' }, start: on(6), end: on(7) },
    ], {
      linkTargets: ['https://other.example/7'], tabStops: [0], originsShown: ['https://other.example', null, null, null, null],
      refusedSaid: [false, true, false, false, true], rowLabels: ['Seven', 'Refused', 'Absent', 'Lacking', 'Shapeless'],
    }),
    // RV-6 holds for a resolved link object too, whatever origin it claims.
    resolvedButRefused('a-link-object-with-a-script-address', 'javascript:void(0)'),
    resolvedButRefused('a-link-object-with-a-user-name', ['https://', 'someone', '@other.example/7'].join('')),
    resolvedButRefused('a-link-object-with-a-password-alone', ['https://', ':secret', '@other.example/7'].join('')),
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

    ...inside,
    ...opening,
    ...actions,
  ],
};
