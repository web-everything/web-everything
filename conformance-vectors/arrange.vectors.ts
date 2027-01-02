/**
 * Behavioral conformance vectors for the layout roles on a plain element (LA-1 to LA-9). A case is plain data: a
 * window, one or two rooms in it, the settings of each element and its children with the size each needs. Steps and
 * keys: `arrange-harness-contract.md`.
 */
import type { ConformanceStep, ConformanceVectorSuite } from './schema.js';

const contract = '@webeverything/arrange';

type Kind = 'box' | 'paragraph' | 'button' | 'picture' | 'item' | 'dialog' | 'popover';
type Settings = Record<string, string | null>;
type Child = {
  id: string; kind: Kind; width: number; height: number; hidden?: true;
  holds?: { settings: Settings; children: Child[] };
};
type Room = {
  name: string; width: number; height?: number; hidden?: true; element?: 'list' | 'dialog' | 'popover'; settings: Settings;
  children: Child[];
};

const child = (kind: Kind) => (id: string, width = 100, height = 40): Child => ({ id, kind, width, height });
const box = child('box');
const para = child('paragraph');
const button = child('button');
const picture = child('picture');
const item = child('item');
const closedDialog = child('dialog');
const closedPopover = child('popover');
const hidden = (one: Child): Child => ({ ...one, hidden: true });

const boxes = (ids: string, width = 100, height = 40) => ids.split(' ').map((id) => box(id, width, height));
const paras = (ids: string, width = 100, height = 40) => ids.split(' ').map((id) => para(id, width, height));

const room = (settings: Settings, children: Child[], width = 1600, more: Partial<Room> = {}): Room => (
  { name: 'first', width, settings, children, ...more });
const two = (a: Room, b: Room): Room[] => [a, { ...b, name: 'second' }];

type Render = { window?: number; direction?: 'rtl'; script?: 'off' };
const render = (rooms: Room | Room[], more: Render = {}): ConformanceStep => (
  { do: 'render', window: 1700, ...more, rooms: Array.isArray(rooms) ? rooms : [rooms] });
const resize = (width: number): ConformanceStep => ({ do: 'resize-room', width });
const change = (settings: Settings, at: 'first' | 'second' = 'first'): ConformanceStep => (
  { do: 'change', room: at, settings });
const hide = (one: string): ConformanceStep => ({ do: 'hide', child: one });
const remove = (one: string): ConformanceStep => ({ do: 'remove', child: one });
const add = (one: Child): ConformanceStep => ({ do: 'add', child: one });
const open: ConformanceStep = { do: 'open' };
const read = (...of: string[]): ConformanceStep => ({ do: 'read', of });
const keep = (of: 'distance' | 'side-width' | 'first-lines'): ConformanceStep => ({ do: 'keep', of });
const sweep: ConformanceStep = { do: 'sweep', from: 60, to: 1600 };
const pageDistance = (amount: number, of: 'element' | 'every element' = 'element'): ConformanceStep => (
  { do: 'page-style', value: 'distance', of, amount });
const pageChild = (value: 'child-margin' | 'child-width', one: string, amount: number): ConformanceStep => (
  { do: 'page-style', value, child: one, amount });

const arrange = (id: string, steps: ConformanceStep[], expect: Record<string, unknown>) => {
  const deep = Object.keys(expect).filter((k) => typeof expect[k] === 'object' && expect[k] !== null);
  return {
    id: `arrange/roles/${id}`,
    contract,
    steps,
    expect: { ...expect, matchers: Object.fromEntries(deep.map((k) => [k, 'deep-equal' as const])) },
    observeVia: Object.keys(expect),
  };
};

const role = (name: string, more: Settings = {}): Settings => ({ arrange: name, ...more });
const stack = (more: Settings = {}) => role('stack', more);
const cluster = (more: Settings = {}) => role('cluster', more);
const grid = (more: Settings = {}) => role('grid', more);
const switcher = (more: Settings = {}) => role('switcher', more);
const sidebar = (more: Settings = {}) => role('sidebar', more);

const own = (names: string) => names.split(' ').map((id) => [id]);
const line = (names: string) => [names.split(' ')];
const ids = (names: string) => names.split(' ');
const inTwo = (first: unknown, second: unknown) => ({ first, second });
const roles = { stack, cluster, grid, switcher, sidebar };

const words = {
  gap: ['none', 'xs', 'sm', 'md', 'lg', 'xl'],
  justify: ['start', 'center', 'end', 'space-between'],
  align: ['start', 'center', 'end', 'baseline'],
  size: ['xs', 'sm', 'md', 'lg', 'xl'],
  limit: [2, 3, 4, 5],
};

/** Five small boxes that a room of 380 holds three to a line. */
const five = boxes('a b c d e');
const threeAndTwo = [ids('a b c'), ids('d e')];
const tall = [para('a', 100, 40), button('b', 100, 70), para('c', 100, 40)];
/** Boxes that each need another width, so that equal widths are the role's doing. */
const many = (n: number) => 'abcdefgh'.slice(0, n).split('').map((id, i) => box(id, 40 + 2 * i));

/** What a walk up a list of steps reads at each step. */
const compared = ['larger'];
const larger = { larger: true };

const justified = (word: string) => (word === 'space-between' ? 'whole' : word);
const alignedBy = { start: 'tops', center: 'middles', end: 'bottoms', baseline: 'words' } as const;

/** Two rooms alike but for one setting; then the second loses it, or gets a word that is not known. */
const asDefault = (
  setting: string, name: string, base: Settings, value: string, other: string, children: Child[], how: 'missing' | 'unknown',
  more: Partial<Room> = {}, swept = false, width = 1600,
) => arrange(`${name}-${how}`, [
  render(two(room({ ...base, [setting]: value }, children, width, more), room({ ...base, [setting]: other }, children, width, more))),
  ...(swept ? [sweep] : []), read('alike'), change({ [setting]: how === 'missing' ? null : 'huge' }, 'second'),
  ...(swept ? [sweep] : []),
], { readings: [{ alike: false }], alike: true });

const defaults = (['missing', 'unknown'] as const).flatMap((how) => [
  asDefault('gap', 'gap', cluster(), 'md', 'none', five, how, {}, false, 380),
  asDefault('justify', 'justify', cluster(), 'start', 'end', five, how, {}, false, 380),
  asDefault('align', 'align', cluster(), 'center', 'start', tall, how),
  asDefault('min-cell', 'min-cell', grid(), 'md', 'xl', boxes('a b c d e f g h'), how, {}, true),
  asDefault('equal-height', 'equal-height', grid(), 'true', 'false', [box('a', 40, 40), box('b', 40, 90)], how),
  asDefault('threshold', 'threshold', switcher(), 'md', 'xl', many(2), how, {}, true),
  asDefault('limit', 'limit', switcher(), '3', '5', many(4), how),
  asDefault('side', 'side', sidebar(), 'start', 'end', boxes('a b', 40), how),
  asDefault('side-width', 'side-width', sidebar(), 'md', 'xl', boxes('a b', 40), how),
]);

/** A word that only starts as a number is not known either. */
const startsAsNumber = arrange('limit-unknown-that-starts-as-a-number', [
  render(two(room(switcher({ limit: '3' }), many(4)), room(switcher({ limit: '5' }), many(4)))),
  read('alike'), change({ limit: '4px' }, 'second'),
], { readings: [{ alike: false }], alike: true });

/** What each role draws in a room that is surely wide enough and in one that surely is not. */
const wideAndNarrow = [
  arrange('stack-wide-then-narrow', [
    render(room(stack(), [box('a'), picture('b', 50, 40), button('c')])), read('lines', 'fill', 'ownWidth'), resize(320),
  ], {
    readings: [{ lines: own('a b c'), fill: ids('a c'), ownWidth: ids('b') }],
    lines: own('a b c'), fill: ids('a c'), ownWidth: ids('b'), outside: [],
  }),
  arrange('cluster-wide-then-narrow', [render(room(cluster(), five)), read('lines', 'ownWidth'), resize(380)], {
    readings: [{ lines: line('a b c d e'), ownWidth: ids('a b c d e') }], lines: threeAndTwo, ownWidth: ids('a b c d e'),
  }),
  arrange('grid-wide-then-narrow', [render(room(grid(), boxes('a b c', 40))), read('lines', 'oneWidth', 'where'), resize(60)], {
    readings: [{ lines: line('a b c'), oneWidth: true, where: ['whole'] }],
    lines: own('a b c'), fill: ids('a b c'), outside: [],
  }),
  arrange('switcher-wide-then-narrow', [render(room(switcher(), many(3))), read('lines', 'oneWidth'), resize(60)], {
    readings: [{ lines: line('a b c'), oneWidth: true }], lines: own('a b c'), outside: [],
  }),
  arrange('sidebar-wide-then-narrow', [render(room(sidebar(), boxes('a b', 40))), read('lines', 'where'), resize(60)], {
    readings: [{ lines: line('a b'), where: ['whole'] }], lines: own('a b'), fill: ids('a b'), outside: [],
  }),
  arrange('stack-in-two-rooms', [render(two(room(stack(), boxes('a b'), 900), room(stack(), boxes('a b'), 300)))], {
    lines: inTwo(own('a b'), own('a b')), fill: inTwo(ids('a b'), ids('a b')),
  }),
  arrange('cluster-in-two-rooms', [render(two(room(cluster(), five, 900), room(cluster(), five, 380)))], {
    lines: inTwo(line('a b c d e'), threeAndTwo),
  }),
  arrange('grid-in-two-rooms', [render(two(room(grid(), boxes('a b c', 40), 1600), room(grid(), boxes('a b c', 40), 60)))], {
    lines: inTwo(line('a b c'), own('a b c')),
  }),
  arrange('switcher-in-two-rooms', [render(two(room(switcher(), many(3), 1600), room(switcher(), many(3), 60)))], {
    lines: inTwo(line('a b c'), own('a b c')),
  }),
  arrange('sidebar-in-two-rooms', [render(two(room(sidebar(), boxes('a b', 40), 1600), room(sidebar(), boxes('a b', 40), 60)))], {
    lines: inTwo(line('a b'), own('a b')),
  }),
];

/** A child that is turned off or taken away leaves no hole. */
const rooms380 = { stack: 1600, cluster: 380, grid: 1600, switcher: 1600 };
const kids = (name: string) => (name === 'switcher' ? many(3) : boxes('a b c'));
const without = (name: 'stack' | 'cluster' | 'grid' | 'switcher', how: 'hidden-in-the-middle' | 'hidden-at-the-end' | 'removed') => {
  const gone = how === 'hidden-at-the-end' ? 'c' : 'b';
  const rest = how === 'hidden-at-the-end' ? 'a b' : 'a c';
  const lines = (names: string) => (name === 'stack' ? own(names) : line(names));
  return arrange(`${name}-${how}`, [
    render(room(roles[name](), kids(name), rooms380[name])), read('lines'), keep('distance'),
    how === 'removed' ? remove(gone) : hide(gone),
  ], {
    readings: [{ lines: lines('a b c') }], lines: lines(rest), notSeen: how === 'removed' ? [] : [gone], sameAsKept: true,
    outer: { top: 'none', bottom: 'none' }, ...(name === 'grid' ? { where: ['whole'] } : {}),
  });
};
const holes = (['stack', 'cluster', 'grid', 'switcher'] as const)
  .flatMap((name) => (['hidden-in-the-middle', 'hidden-at-the-end', 'removed'] as const).map((how) => without(name, how)));

const sidebarHoles = [
  arrange('sidebar-one-of-two-hidden', [render(room(sidebar(), boxes('a b', 40))), read('lines'), hide('b')], {
    readings: [{ lines: line('a b') }], lines: own('a'), fill: ids('a'), notSeen: ids('b'),
  }),
  arrange('sidebar-one-of-two-removed', [render(room(sidebar(), boxes('a b', 40))), read('lines'), remove('a')], {
    readings: [{ lines: line('a b') }], lines: own('b'), fill: ids('b'),
  }),
  arrange('sidebar-hidden-between-the-two', [render(room(sidebar(), [box('a', 40), hidden(box('x', 40)), box('b', 40)]))], {
    lines: line('a b'), where: ['whole'], notSeen: ids('x'),
  }),
];

const sidebarAmongThree = ([
  ['sidebar-first-of-three-hidden', 'start', [hidden(box('x', 40)), box('a', 40), box('b', 40)], 'a'],
  ['sidebar-last-of-three-hidden-side-end', 'end', [box('a', 40), box('b', 40), hidden(box('x', 40))], 'b'],
] as const).map(([name, side, children, fixed]) => arrange(name, [render(room(sidebar({ side }), [...children]))], {
  lines: line('a b'), sideAsStep: [fixed], where: ['whole'], notSeen: ids('x'),
}));

/** One role beside a cluster, both in rooms of one width: every named step is the same distance in both. */
const asInACluster = (['stack', 'grid', 'switcher', 'sidebar'] as const).map((name) => {
  const children = name === 'sidebar' ? boxes('a b', 40) : kids(name);
  const steps = words.gap.slice(1);
  return arrange(`${name}-gap-steps-as-in-a-cluster`, [
    render(two(room(cluster({ gap: steps[0]! }), children), room(roles[name]({ gap: steps[0]! }), children))),
    read('distancesAgree'),
    ...steps.slice(1).flatMap((step) => [change({ gap: step }), change({ gap: step }, 'second'), read('distancesAgree')]),
  ], { readings: steps.map(() => ({ distancesAgree: true })) });
});

const gapSteps = [
  arrange('gap-none', [render(room(cluster({ gap: 'lg' }), five, 380)), read('gaps'), change({ gap: 'none' })], {
    readings: [{ gaps: 'even' }], gaps: 'none', lines: threeAndTwo,
  }),
  ...words.gap.slice(1).map((step) => arrange(`gap-${step}`, [render(room(cluster({ gap: step }), five, 380))], {
    gaps: 'even', lines: threeAndTwo,
  })),
  arrange('gap-steps-never-get-smaller', [
    render(room(cluster({ gap: 'none' }), five, 380)),
    ...words.gap.slice(1).flatMap((step) => [keep('distance'), change({ gap: step }), read(...compared)]),
  ], { readings: words.gap.slice(1).map(() => larger), gaps: 'even' }),
  arrange('gap-same-step-same-distance', [render(two(room(cluster({ gap: 'lg' }), five, 380), room(stack({ gap: 'lg' }), five, 380)))], {
    distancesAgree: true,
  }),
  ...(['stack', 'cluster', 'grid', 'switcher', 'sidebar'] as const).map((name) => {
    const children = name === 'sidebar' ? boxes('a b', 40) : kids(name);
    const width = name === 'cluster' ? 250 : 1600;
    return arrange(`${name}-gap-taken-away`, [
      render(room(roles[name]({ gap: 'lg' }), children, width)), read('gaps'), change({ gap: 'none' }),
    ], { readings: [{ gaps: 'even' }], gaps: 'none' });
  }),
];

const margins = (['stack', 'cluster', 'grid', 'switcher', 'sidebar'] as const).flatMap((name) => {
  const n = name === 'sidebar' ? 'a b' : 'a b c';
  return [
    arrange(`${name}-paragraphs-stand-as-boxes-do`, [
      render(two(room(roles[name](), boxes(n, 40)), room(roles[name](), paras(n, 40)))),
    ], { alike: true, outer: inTwo({ top: 'none', bottom: 'none' }, { top: 'none', bottom: 'none' }) }),
    arrange(`${name}-paragraphs-with-no-gap`, [
      render(room(roles[name]({ gap: 'none' }), paras(n, 40))),
    ], { gaps: 'none', outer: { top: 'none', bottom: 'none' } }),
  ];
});

const space = [
  ...([['stack', stack, boxes('a b c'), 1600], ['cluster', cluster, five, 380], ['grid', grid, boxes('a b'), 1600]] as const)
    .map(([name, settings, children, width]) => arrange(`${name}-in-a-higher-room`, [
      render(two(room(settings(), children, width), room(settings(), children, width, { height: 600 }))),
    ], { alike: true, outer: inTwo({ top: 'none', bottom: 'none' }, { top: 'none', bottom: 'some' }) })),
  arrange('a-margin-of-the-page-counts', [
    render(room(stack({ gap: 'sm' }), boxes('a b c'))), read('extraBefore'), pageChild('child-margin', 'b', 24),
  ], { readings: [{ extraBefore: {} }], extraBefore: { b: 24 } }),
];

const structure = [
  arrange('a-list-stays-a-list', [
    render(room(cluster({ justify: 'end' }), [item('a'), item('b'), item('c')], 290, { element: 'list' })),
  ], { list: true, marks: ids('a b c'), readOut: ids('a b c'), lines: [ids('a b'), ids('c')] }),
  arrange('a-list-stays-a-list-in-a-grid', [
    render(room(grid({ 'min-cell': 'xs' }), [item('a'), item('b'), item('c')], 1600, { element: 'list' })),
  ], { list: true, marks: ids('a b c'), readOut: ids('a b c'), lines: line('a b c') }),
  arrange('order-and-names-stay', [
    render(room(cluster(), [button('a'), para('b'), picture('c')])), read('readOut'),
    change({ justify: 'space-between' }), resize(110),
  ], {
    readings: [{ readOut: ids('a b c') }], readOut: ids('a b c'), lines: own('a b c'),
    toldAs: { a: 'button a', b: 'paragraph b', c: 'image c' },
  }),
  ...Object.entries(roles).flatMap(([name, settings]) => [
    arrange(`${name}-hidden-host-stays-hidden`, [
      render(room(settings(), boxes('a b'), 1600, { hidden: true })),
    ], { hostHidden: true, notSeen: ids('a b'), lines: [] }),
    ...(['dialog', 'popover'] as const).map((element) => arrange(`${name}-closed-${element}-stays-closed`, [
      render(room(settings(), boxes('a b'), 1600, { element })),
    ], { hostHidden: true, notSeen: ids('a b'), lines: [] })),
  ]),
  ...(['dialog', 'popover'] as const).map((element) =>
    arrange(`an-open-${element}-stays-where-the-browser-puts-it`, [
      render(room(cluster(), boxes('a b'), 1600, { element })), read('notSeen'), open,
    ], { readings: [{ notSeen: ids('a b') }], notSeen: [], lines: line('a b'), placedByBrowser: true }),
  ),
  ...([['dialog', closedDialog], ['popover', closedPopover]] as const).map(([name, make]) => arrange(`a-closed-${name}-among-the-children`, [
    render(room(stack(), [box('a'), make('m'), box('b'), box('c')])), keep('distance'),
  ], { lines: own('a b c'), notSeen: ids('m'), sameAsKept: true, extraBefore: {} })),
  ...([['dialog', closedDialog], ['popover', closedPopover]] as const).flatMap(([name, make]) => [
    arrange(`a-closed-${name}-before-the-children`, [
      render(room(stack(), [make('m'), box('a'), box('b'), box('c')])),
    ], { lines: own('a b c'), notSeen: ids('m'), outer: { top: 'none', bottom: 'none' }, extraBefore: {} }),
    arrange(`a-closed-${name}-among-grid-children`, [
      render(room(grid(), [box('a'), make('m'), box('b'), box('c')])),
    ], { lines: line('a b c'), notSeen: ids('m'), where: ['whole'], extraBefore: {} }),
  ]),
  arrange('a-second-role-is-for-an-element-inside', [
    render(room(stack(), [
      { ...box('a', 400), holds: { settings: cluster(), children: boxes('m n', 40) } },
      box('b'),
    ])),
  ], { lines: own('a b'), linesInside: line('m n') }),
  arrange('what-is-inside-a-child-is-not-arranged', [
    render(room(cluster(), [{ ...box('a', 400), holds: { settings: {}, children: boxes('m n', 40) } }, box('b')])),
  ], { lines: line('a b'), linesInside: own('m n') }),
];

const unknown = [
  arrange('an-unknown-role-changes-nothing', [
    render(room(cluster({ gap: 'lg' }), [box('a'), para('b'), button('c')])), read('untouched'), change({ arrange: 'pile' }),
  ], { readings: [{ untouched: false }], untouched: true }),
  arrange('the-settings-without-a-role-change-nothing', [
    render(room(cluster({ gap: 'lg', justify: 'end' }), [box('a'), para('b'), button('c')])), read('untouched'),
    change({ arrange: null }),
  ], { readings: [{ untouched: false }], untouched: true }),
];

/** A width for a child that every allowed theme has room for in a room of 320. */
const narrowest = { stack: 200, cluster: 200, grid: 60, switcher: 60, sidebar: 40 };

const small = (['stack', 'cluster', 'grid', 'switcher', 'sidebar'] as const).map((name) => arrange(`${name}-in-a-window-of-320`, [
  render(room(roles[name](), boxes(name === 'sidebar' ? 'a b' : 'a b c', narrowest[name]), 320), { window: 320 }),
], { outside: [], cutOff: [], sideways: false }));

const tooWide = (['stack', 'cluster', 'grid', 'switcher', 'sidebar'] as const).map((name) => arrange(`${name}-with-a-child-too-wide`, [
  render(room(roles[name](), [box('a', 900), ...boxes(name === 'sidebar' ? 'b' : 'b c', narrowest[name])], 320), { window: 320 }),
], { outside: [], cutOff: [] }));

const theRoom = [
  arrange('the-room-decides-not-the-window', [
    render(room(switcher(), many(2), 1600), { window: 1700 }), read('lines'), resize(60),
  ], { readings: [{ lines: line('a b') }], lines: own('a b') }),
];

const pageWins = [
  arrange('a-value-of-the-page-goes-first', [
    render(room(cluster({ gap: 'sm', justify: 'end' }), five, 290)), read('where', 'pageDistance'), pageDistance(40),
  ], { readings: [{ where: ['end', 'end', 'end'], pageDistance: null }], pageDistance: true, where: ['end', 'end', 'end'] }),
  arrange('a-rule-for-every-element-goes-first', [
    render(room(stack({ gap: 'xs' }), boxes('a b c'))), pageDistance(40, 'every element'),
  ], { pageDistance: true, fill: ids('a b c') }),
  arrange('a-width-that-the-page-gives-a-child', [
    render(room(stack({ gap: 'none' }), boxes('a b c'))), read('fill'), pageChild('child-width', 'b', 70),
  ], { readings: [{ fill: ids('a b c') }], pageWidths: ids('b'), fill: ids('a c'), gaps: 'none' }),
  arrange('without-a-script', [
    render(room(cluster({ justify: 'center' }), five, 380), { script: 'off' }),
  ], { lines: threeAndTwo, where: ['center', 'center'], gaps: 'even' }),
  arrange('stack-without-a-script', [
    render(room(stack(), boxes('a b c')), { script: 'off' }),
  ], { lines: own('a b c'), fill: ids('a b c'), gaps: 'even' }),
  arrange('grid-without-a-script', [
    render(two(room(grid(), boxes('a b c', 40), 1600), room(grid(), boxes('a b c', 40), 60)), { script: 'off' }),
  ], { lines: inTwo(line('a b c'), own('a b c')), gaps: inTwo('even', 'even') }),
  arrange('switcher-without-a-script', [
    render(two(room(switcher(), many(3), 1600), room(switcher(), many(3), 60)), { script: 'off' }),
  ], { lines: inTwo(line('a b c'), own('a b c')), gaps: inTwo('even', 'even') }),
  arrange('sidebar-without-a-script', [
    render(two(room(sidebar(), boxes('a b', 40), 1600), room(sidebar(), boxes('a b', 40), 60)), { script: 'off' }),
  ], { lines: inTwo(line('a b'), own('a b')), gaps: inTwo('even', 'even') }),
];

const clusterCases = [
  ...words.justify.map((word) => arrange(`cluster-justify-${word}`, [render(room(cluster({ justify: word }), five, 380))], {
    lines: threeAndTwo, where: [justified(word), justified(word)], ownWidth: ids('a b c d e'),
  })),
  ...words.align.map((word) => arrange(`cluster-align-${word}`, [render(room(cluster({ align: word }), tall))], {
    lines: line('a b c'), aligned: [[alignedBy[word as keyof typeof alignedBy]]], ownHeight: ids('a b c'),
  })),
  arrange('cluster-over-more-than-one-line', [
    render(room(cluster({ align: 'end' }), [button('a', 100, 40), button('b', 100, 70), button('c', 100, 50), button('d', 100, 80)], 250)),
  ], { lines: [ids('a b'), ids('c d')], aligned: [['bottoms'], ['bottoms']], gaps: 'even' }),
];

const gridCases = [
  ...words.size.map((step) => arrange(`grid-min-cell-${step}`, [
    render(room(grid({ 'min-cell': step }), boxes('a b c d e f g h', 40))), sweep,
  ], { fitsAsMany: true, neverNarrower: true, oneWidthAlways: true })),
  arrange('grid-larger-min-cell-never-narrower', [
    render(room(grid({ 'min-cell': 'xs' }), boxes('a b c d e f g h', 40))), sweep,
    ...words.size.slice(1).flatMap((step) => [keep('first-lines'), change({ 'min-cell': step }), sweep, read(...compared)]),
  ], { readings: words.size.slice(1).map(() => larger) }),
  arrange('grid-with-fewer-children-than-fit', [render(room(grid({ 'min-cell': 'xs' }), boxes('a b')))], {
    lines: line('a b'), oneWidth: true, where: ['whole'],
  }),
  arrange('grid-in-a-room-narrower-than-a-cell', [render(room(grid({ 'min-cell': 'xs' }), boxes('a b', 40), 60))], {
    lines: own('a b'), fill: ids('a b'), outside: [],
  }),
  arrange('grid-cells-equally-high', [render(room(grid({ 'equal-height': 'true' }), [box('a', 40, 40), box('b', 40, 90), box('c', 40, 60)]))], {
    lines: line('a b c'), sameHeight: true,
  }),
  arrange('grid-cells-of-their-own-height', [
    render(room(grid(), [box('a', 40, 40), box('b', 40, 90), box('c', 40, 60)])), read('sameHeight'),
    change({ 'equal-height': 'false' }),
  ], { readings: [{ sameHeight: true }], sameHeight: false, ownHeight: ids('a b c') }),
];

const switcherCases = [
  ...words.size.map((step) => arrange(`switcher-threshold-${step}`, [
    render(room(switcher({ threshold: step }), many(3))), sweep,
  ], { forms: ['below', 'beside'], atTheEdge: ['below', 'beside', 'beside'], oneWidthAlways: true, besideFromThreshold: true })),
  arrange('switcher-larger-threshold-never-narrower', [
    render(room(switcher({ threshold: 'xs' }), many(2))), sweep,
    ...words.size.slice(1).flatMap((step) => [keep('first-lines'), change({ threshold: step }), sweep, read(...compared)]),
  ], { readings: words.size.slice(1).map(() => larger) }),
  ...words.limit.map((n) => arrange(`switcher-limit-${n}`, [
    render(room(switcher({ limit: String(n) }), many(n + 1))), read('lines'), hide('abcdefgh'[n]!),
  ], {
    readings: [{ lines: own('a b c d e f'.split(' ').slice(0, n + 1).join(' ')) }],
    lines: line('a b c d e'.split(' ').slice(0, n).join(' ')), oneWidth: true,
  })),
  arrange('switcher-with-two-children-more-than-the-limit', [
    render(room(switcher({ limit: '2' }), many(4))),
  ], { lines: own('a b c d') }),
  arrange('switcher-over-the-limit-and-the-first-is-hidden', [
    render(room(switcher({ limit: '3' }), many(4))), read('lines'), hide('a'),
  ], { readings: [{ lines: own('a b c d') }], lines: line('b c d'), oneWidth: true }),
  arrange('switcher-over-the-limit-without-a-script', [
    render(two(room(switcher({ limit: '3' }), many(4)), room(switcher({ limit: '3' }), [...many(3), hidden(box('d'))])), { script: 'off' }),
  ], { lines: inTwo(own('a b c d'), line('a b c')) }),
  arrange('switcher-other-limits-without-a-script', [
    render(two(room(switcher({ limit: '2' }), many(3)), room(switcher({ limit: '4' }), many(4))), { script: 'off' }),
  ], { lines: inTwo(own('a b c'), line('a b c d')) }),
  arrange('switcher-one-taken-from-the-middle-and-one-added', [
    render(room(switcher({ limit: '3' }), many(4))), read('lines'), remove('b'), read('lines'), add(box('e')),
  ], { readings: [{ lines: own('a b c d') }, { lines: line('a c d') }], lines: own('a c d e') }),
  arrange('switcher-with-one-child-more-taken-away', [
    render(room(switcher({ limit: '2' }), many(3))), read('lines'), remove('c'),
  ], { readings: [{ lines: own('a b c') }], lines: line('a b') }),
];

const sidebarCases = [
  ...(['start', 'end'] as const).map((side) => arrange(`sidebar-side-${side}`, [
    render(room(sidebar({ side }), boxes('a b', 40))),
  ], { lines: line('a b'), narrowest: side === 'start' ? 'a' : 'b', where: ['whole'] })),
  ...words.size.map((step) => arrange(`sidebar-width-${step}-the-same-in-two-rooms`, [
    render(two(room(sidebar({ 'side-width': step }), boxes('a b', 40), 1600), room(sidebar({ 'side-width': step }), boxes('a b', 40), 1200))),
  ], { sideAsStep: inTwo(ids('a'), ids('a')), where: inTwo(['whole'], ['whole']), lines: inTwo(line('a b'), line('a b')) })),
  arrange('sidebar-larger-width-never-narrower', [
    render(room(sidebar({ 'side-width': 'xs' }), boxes('a b', 40))),
    ...words.size.slice(1).flatMap((step) => [keep('side-width'), change({ 'side-width': step }), read(...compared)]),
  ], { readings: words.size.slice(1).map(() => larger) }),
  ...(['start', 'end'] as const).map((side) => arrange(`sidebar-the-other-keeps-half-side-${side}`, [
    render(room(sidebar({ side }), boxes('a b', 40))), sweep,
  ], { forms: ['below', 'beside'], atTheEdge: ['below', 'beside', 'beside'], halfAlways: true, halfAtEdge: 'half' })),
  arrange('sidebar-with-one-child', [render(room(sidebar(), boxes('a')))], { lines: own('a'), fill: ids('a') }),
];

const leftToRight = [...clusterCases, ...gridCases, ...switcherCases, ...sidebarCases];

/** One case of each kind of LA-9 again, from right to left. */
const mirrored = [
  'cluster-justify-end', 'cluster-align-start', 'cluster-over-more-than-one-line', 'grid-with-fewer-children-than-fit',
  'grid-in-a-room-narrower-than-a-cell', 'grid-cells-of-their-own-height', 'switcher-threshold-md', 'switcher-limit-3',
  'sidebar-side-start', 'sidebar-width-md-the-same-in-two-rooms', 'sidebar-the-other-keeps-half-side-end',
  'sidebar-with-one-child',
].map((name) => {
  const found = leftToRight.find((one) => one.id === `arrange/roles/${name}`)!;
  const [first, ...rest] = found.steps;
  return { ...found, id: `${found.id}-right-to-left`, steps: [{ ...first!, direction: 'rtl' }, ...rest] };
});

const rightToLeft = [
  ...mirrored,
  arrange('sidebar-one-of-two-hidden-right-to-left', [
    render(room(sidebar(), boxes('a b', 40)), { direction: 'rtl' }), read('lines'), hide('b'),
  ], { readings: [{ lines: line('a b') }], lines: own('a'), fill: ids('a') }),
];

export const arrangeSuite: ConformanceVectorSuite = {
  standard: 'arrange',
  contract,
  vectors: [
    ...wideAndNarrow, ...holes, ...sidebarHoles, ...sidebarAmongThree, ...gapSteps, ...asInACluster, ...defaults, startsAsNumber, ...unknown, ...margins, ...space,
    ...structure, ...small, ...tooWide, ...theRoom, ...pageWins, ...leftToRight, ...rightToLeft,
  ],
};
