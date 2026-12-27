/**
 * Behavioral conformance vectors for Record Treemap, from the tree map rules (RM) of its page and the record value
 * rules (RV) of the Record Table page. Steps and keys: `record-treemap-harness-contract.md`.
 */
import type { ConformanceVectorSuite } from './schema.js';

const contract = '@webeverything/record-treemap';

type Lists = Record<string, unknown>;
type Extra = { width?: number; textSize?: number; direction?: 'rtl'; motion?: 'reduce'; attributes?: Record<string, string> };

const render = (properties: Lists, extra: Extra = {}) => ({
  do: 'render',
  width: extra.width ?? 800,
  ...(extra.textSize ? { textSize: extra.textSize } : {}),
  ...(extra.direction ? { direction: extra.direction } : {}),
  ...(extra.motion ? { motion: extra.motion } : {}),
  attributes: { label: 'Where the hours went', 'root-label': 'All work', ...extra.attributes },
  properties,
});
const press = (...on: unknown[]) => ({ do: 'press', on });
const focus = (...on: unknown[]) => ({ do: 'focus', on });
const key = (name: 'Enter' | ' ') => ({ do: 'key', key: name });
const set = (change: { attributes?: Record<string, string>; properties?: Lists }) => ({ do: 'set', ...change });

const vector = (id: string, steps: ConformanceVectorSuite['vectors'][number]['steps'], expect: Record<string, unknown>) => {
  const deep = Object.keys(expect).filter((name) => expect[name] !== null && typeof expect[name] === 'object');
  return {
    id: `record-treemap/${id}`,
    contract,
    steps,
    expect: { ...expect, matchers: Object.fromEntries(deep.map((name) => [name, 'deep-equal' as const])) },
    observeVia: Object.keys(expect),
  };
};

const map = (id: string, properties: Lists, expect: Record<string, unknown>, extra: Extra = {}) =>
  vector(id, [render(properties, extra)], expect);

/** Records with no parent, with made-up names and keys. */
const flat = (values: unknown[], more: Lists = {}): Lists => ({
  keys: values.map((_, i) => `zq-${String.fromCharCode(97 + i)}`),
  labels: ['Search', 'Billing', 'Reports', 'Exports', 'Alerts', 'Logins'].slice(0, values.length),
  values,
  ...more,
});

/** Search (2 of its own) holds Index and Rank; Index holds Tokens and Grams; Billing (1 of its own) holds Invoices. */
const tree = (more: Lists = {}): Lists => ({
  keys: ['zq-a', 'zq-b', 'zq-c', 'zq-d', 'zq-e', 'zq-f', 'zq-g', 'zq-h'],
  labels: ['Search', 'Billing', 'Index', 'Rank', 'Reports', 'Tokens', 'Grams', 'Invoices'],
  parents: [null, null, 'zq-a', 'zq-a', null, 'zq-c', 'zq-c', 'zq-b'],
  values: [2, 1, null, 3, 4, 4, 1, 5],
  ...more,
});

/** `list`-shaped entries: nothing, but `entry` at place `at`. */
const at = (place: number, entry: unknown) => Array.from({ length: place + 1 }, (_, i) => (i === place ? entry : null));

/** The tree with one amount of 73519 that is hidden, far inside, and Billing a little larger. */
const withHidden = () => tree({ values: [2, 2, null, 3, 4, 73519, 1, 5], absences: at(5, { reason: 'hidden' }) });
const hiddenNumbers = ['73519', '73,519', '73520', '73,520', '73525', '73,525'];

/** One box with five boxes in it. */
const five = (): Lists => ({
  keys: ['zq-p', 'zq-a', 'zq-b', 'zq-c', 'zq-d', 'zq-e'],
  labels: ['Work', 'Search', 'Billing', 'Reports', 'Exports', 'Alerts'],
  parents: [null, 'zq-p', 'zq-p', 'zq-p', 'zq-p', 'zq-p'],
  values: [null, 9, 7, 5, 3, 1],
});

const intoSearch = { trail: ['All work', 'Search'], boxes: [2, 3, 0], events: [[null, 'zq-a']] };

export const recordTreemapSuite: ConformanceVectorSuite = {
  standard: 'record-treemap',
  contract,
  vectors: [
    // Amounts.
    map('amounts/a-box-shows-its-own-and-all-below', tree(), {
      boxes: [0, 1, 4], areas: [5, 3, 2], amounts: { 0: 10, 1: 6, 4: 4 }, shares: { 0: 50, 1: 30, 4: 20 }, opens: [0, 1],
    }),
    map('amounts/an-open-box-shows-itself', tree(), {
      boxes: [2, 3, 0], areas: [5, 3, 2], boxNames: ['Index', 'Rank', 'setup'], opens: [2], trail: ['All work', 'Search'],
    }, { attributes: { level: 'zq-a', 'own-label': 'setup' } }),
    map('amounts/nothing-itself-is-no-gap', tree(), {
      boxes: [5, 6], areas: [8, 2], aside: {}, atLeast: [],
    }, { attributes: { level: 'zq-c' } }),
    map('amounts/a-leaf-without-an-amount-and-a-zero', flat([5, null, 0, 3]), {
      boxes: [0, 3], areas: [6, 4], aside: { 1: 'none' }, amounts: { 0: 5, 1: null, 2: 0, 3: 3 },
    }),
    map('amounts/below-zero-has-no-area', flat([5, -7, 3]), { boxes: [0, 2], areas: [6, 4], asideRecords: [1] }),
    map('amounts/unreadable-has-no-area', flat([5, 'many', 3]), {
      boxes: [0, 2], areas: [6, 4], aside: { 1: 'unreadable' },
    }),
    map('amounts/something-missing-below-says-at-least', tree({
      values: [2, 2, null, 3, 4, null, 1, 5], absences: at(5, { reason: 'unknown' }),
    }), { atLeast: [0], amounts: { 0: 6, 1: 7, 4: 4 } }),
    map('amounts/coverage-says-at-least', tree({
      coverage: [null, null, null, null, { used: 2, of: 3, missing: 1 }, null, null, { used: 1, of: 2, missing: 1 }],
    }), { atLeast: [1, 4], covered: { 4: [2, 3] } }),

    // Hidden amounts.
    map('hidden/every-sum-above-says-so', withHidden(), {
      hiddenSaid: [0], amounts: { 0: 6, 1: 7, 4: 4 }, nowhere: hiddenNumbers, sameWhateverHidden: true,
    }),
    map('hidden/the-level-between', withHidden(), {
      hiddenSaid: [2], boxes: [3, 0, 2], areas: [5, 3, 2], amounts: { 0: 2, 2: 1, 3: 3 }, shares: { 0: 33, 2: 17, 3: 50 },
      nowhere: hiddenNumbers, sameWhateverHidden: true,
    }, { attributes: { level: 'zq-a' } }),
    map('hidden/the-box-itself', withHidden(), {
      boxes: [6], areas: [10], aside: { 5: 'hidden' }, amounts: { 5: null, 6: 1 }, nowhere: hiddenNumbers,
      sameWhateverHidden: true,
    }, { attributes: { level: 'zq-c' } }),

    // Areas and order.
    map('areas/largest-first', flat([2, 9, 4, 7]), { boxes: [1, 3, 2, 0], areas: [4, 3, 2, 1], rowOrder: [1, 3, 2, 0] }),
    map('areas/what-is-too-small-goes-into-other', flat([600000, 400000, 1, 2]), {
      boxes: [0, 1, 'other'], otherSays: [2, 3], amounts: { 0: 600000, 1: 400000, 2: 1, 3: 2 },
    }),
    map('areas/max-boxes-does-the-same-by-count', flat([9, 7, 5, 3, 1]), {
      boxes: [0, 1, 'other'], areas: [4, 3, 4], otherSays: [3, 9],
    }, { attributes: { 'max-boxes': '3' } }),
    map('areas/a-max-boxes-that-cannot-be-read-counts-as-not-given', flat([9, 7, 5, 3, 1]), {
      boxes: [0, 1, 2, 3, 4],
    }, { attributes: { 'max-boxes': 'many' } }),
    vector('areas/other-is-opened-and-the-level-stays', [
      render(five(), { attributes: { level: 'zq-p', 'max-boxes': '3' } }), press('other'),
    ], { boxes: [3, 4, 5], areas: [6, 3, 1], events: [], level: 'zq-p' }),

    // Unassigned.
    map('unassigned/comes-last-and-looks-neutral', flat([3, 9, 2], {
      labels: ['Search', 'no team', 'Billing'], unassigned: at(1, true),
    }), { boxes: [0, 2, 1], areas: [2, 1, 6], rowOrder: [0, 2, 1], neutralApart: true }),
    map('unassigned/inside-a-box', {
      keys: ['zq-a', 'zq-b', 'zq-c'], labels: ['Search', 'Index', 'no step'], parents: [null, 'zq-a', 'zq-a'],
      values: [2, 1, 6], unassigned: at(2, true),
    }, { boxes: [0, 1, 2], areas: [2, 1, 7], neutralApart: true }, { attributes: { level: 'zq-a' } }),

    // Wrong trees.
    map('wrong/no-parent-there', flat([5, 3, 4], { parents: [null, null, 'zq-z'] }), {
      boxes: [0, 1], unplaced: [[2, 4]], warned: true,
    }),
    map('wrong/a-circle-and-an-own-parent', flat([5, 3, 4, 1, 2], { parents: [null, null, 'zq-d', 'zq-c', 'zq-e'] }), {
      boxes: [0, 1], unplaced: [[2, 4], [3, 1], [4, 2]], warned: true,
    }),
    map('wrong/a-key-twice', flat([5, 3, 4], { keys: ['zq-a', 'zq-b', 'zq-a'] }), {
      boxes: [0, 1], unplaced: [[2, 4]], amounts: { 0: 5, 1: 3 }, warned: true,
    }),

    // Opening.
    vector('open/a-press-on-a-box', [render(tree()), press('box', 0)], {
      ...intoSearch, eventsAfterChange: true, focusOn: ['box', 2],
    }),
    vector('open/enter-on-a-box', [render(tree()), focus('box', 0), key('Enter')], { ...intoSearch, focusOn: ['box', 2] }),
    vector('open/a-blank-on-a-box', [render(tree()), focus('box', 0), key(' ')], { ...intoSearch, focusOn: ['box', 2] }),
    vector('open/a-press-in-a-row', [render(tree()), press('row', 0)], { ...intoSearch, focusOn: 'rows' }),
    vector('open/enter-in-a-row', [render(tree()), focus('row', 0), key('Enter')], { ...intoSearch, focusOn: 'rows' }),
    vector('open/a-blank-in-a-row', [render(tree()), focus('row', 0), key(' ')], { ...intoSearch, focusOn: 'rows' }),
    vector('open/where-no-box-opens', [render(tree(), { attributes: { level: 'zq-a' } }), press('box', 2)], {
      boxes: [5, 6], events: [['zq-a', 'zq-c']], focusOn: 'drawing', focusName: 'Index',
    }),
    vector('open/the-page-sets-the-level', [render(tree()), set({ attributes: { level: 'zq-a' } })], {
      trail: ['All work', 'Search'], boxes: [2, 3, 0], events: [],
    }),
    map('open/an-unknown-level-shows-the-whole', tree(), { boxes: [0, 1, 4], events: [], warned: true }, {
      attributes: { level: 'zq-z' },
    }),

    // Back.
    vector('back/to-the-box-one-came-from', [render(tree()), press('box', 1), press('trail', 'All work')], {
      boxes: [0, 1, 4], events: [[null, 'zq-b'], ['zq-b', null]], focusOn: ['box', 1],
    }),
    vector('back/two-levels-at-once', [render(tree()), press('box', 0), press('box', 2), press('trail', 'All work')], {
      boxes: [0, 1, 4], events: [[null, 'zq-a'], ['zq-a', 'zq-c'], ['zq-c', null]], focusOn: ['box', 0],
    }),
    vector('back/and-in-again', [render(tree()), press('box', 0), press('trail', 'All work'), press('box', 0)], {
      ...intoSearch, events: [[null, 'zq-a'], ['zq-a', null], [null, 'zq-a']],
    }),

    // The rows.
    map('rows/what-a-row-says', tree({
      notes: ['two teams'], links: [null, 'https://app.example/billing'],
    }), {
      rowOrder: [0, 1, 4], rowNames: ['Search', 'Billing', 'Reports'], amounts: { 0: 10, 1: 6, 4: 4 }, unitWritten: true,
      shares: { 0: 50, 1: 30, 4: 20 }, notes: { 0: 'two teams' }, linkTargets: { 1: 'https://app.example/billing' },
      rowOpens: [0, 1],
    }, { attributes: { unit: 'h' } }),
    vector('rows/a-tiny-box-is-opened-from-its-row', [
      render({
        keys: ['zq-a', 'zq-b', 'zq-c'], labels: ['Search', 'Tiny', 'Speck'], parents: [null, null, 'zq-b'],
        values: [100000, null, 1],
      }),
      press('row', 1),
    ], { trail: ['All work', 'Tiny'], boxes: [2], events: [[null, 'zq-b']], focusOn: 'rows' }),
    map('rows/a-long-name-is-cut-in-its-box-only', flat([5, 3], {
      labels: ['Everything that has to do with the quarterly billing run and its exceptions', 'Search'],
    }), {
      rowNames: ['Everything that has to do with the quarterly billing run and its exceptions', 'Search'], spills: false,
    }, { width: 240 }),

    // Looks and room.
    map('look/edges-are-seen-without-colour', flat([5, 5, 5, 5]), { edgesSeen: true }),
    map('room/a-narrow-window', tree(), { cutOff: false, stacked: true }, { width: 240 }),
    map('room/large-text', tree(), { cutOff: false, rowsReached: [0, 1, 4] }, { width: 320, textSize: 200 }),
    map('room/right-to-left', tree(), { trailStart: 'right', cutOff: false, boxes: [2, 3, 0] }, {
      direction: 'rtl', attributes: { level: 'zq-a' },
    }),
    vector('room/less-movement', [render(tree(), { motion: 'reduce' }), press('box', 0)], { ...intoSearch, moves: false }),

    // Redraw.
    vector('redraw/new-amounts-keep-level-and-focus', [
      render(tree()), press('box', 0),
      set({ properties: { values: [2, 1, null, 9, 4, 4, 1, 5], notes: at(3, 'grew') } }),
    ], {
      trail: ['All work', 'Search'], boxes: [3, 2, 0], areas: [6, 3, 1], events: [[null, 'zq-a']], focusOn: ['box', 2], redraws: 1,
    }),
    vector('redraw/the-open-box-is-gone', [
      render(tree()), press('box', 0), press('box', 2),
      set({
        properties: {
          keys: ['zq-a', 'zq-b', 'zq-d', 'zq-e', 'zq-h'], labels: ['Search', 'Billing', 'Rank', 'Reports', 'Invoices'],
          parents: [null, null, 'zq-a', null, 'zq-b'], values: [2, 1, 3, 4, 5],
        },
      }),
    ], { trail: ['All work', 'Search'], boxes: [2, 0], areas: [6, 4] }),

    // Empty.
    map('empty/says-the-empty-text', flat([]), { text: ['No work yet'], boxes: [], rowOrder: [] }, {
      attributes: { empty: 'No work yet' },
    }),
    map('empty/says-that-there-is-nothing', {}, { saysSomething: true, boxes: [] }),
    map('empty/a-sum-of-zero', flat([0, 0]), { saysSomething: true, boxes: [], amounts: { 0: 0, 1: 0 } }),

    // Name, pieces and host text.
    map('name/the-label-is-seen-and-is-the-name', tree(), { partName: 'Where the hours went', captionShown: true }),
    map('name/hidden-from-sight-only', tree(), { partName: 'Where the hours went', captionShown: false }, {
      attributes: { 'caption-hidden': '' },
    }),
    map('pieces/carry-their-names', flat([5, null, 4, 1], {
      parents: [null, null, 'zq-z', 'zq-a'], notes: ['two teams'], links: ['https://app.example/search'],
    }), {
      piecesHeld: ['caption', 'mark', 'action', 'row', 'name', 'value', 'note', 'link', 'absence', 'left-out'], foreignPieces: [],
    }),
    map('text/host-text-is-never-markup', {
      keys: ['zq-a', 'zq-b'], labels: ['<i>Search</i>', 'Index'], parents: [null, 'zq-a'], values: [2, 3],
      notes: [null, '<b>late</b>'],
    }, {
      noElement: ['u', 'i', 'b', 's', 'em'],
      text: ['<u>Hours</u>', '<i>Search</i>', '<em>All</em>', '<b>setup</b>', '<s>h</s>', '<b>late</b>'],
    }, {
      attributes: {
        label: '<u>Hours</u>', 'root-label': '<em>All</em>', 'own-label': '<b>setup</b>', unit: '<s>h</s>', level: 'zq-a',
      },
    }),
    vector('text/keys-are-never-shown', [render(tree()), press('box', 0)], {
      ...intoSearch, nowhere: ['zq-a', 'zq-b', 'zq-c', 'zq-d', 'zq-e', 'zq-f', 'zq-g', 'zq-h'],
    }),
  ],
};
