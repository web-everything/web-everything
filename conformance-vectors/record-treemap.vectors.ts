/**
 * Behavioral conformance vectors for Record Treemap, from the tree map rules (RM) of its page and the record value
 * rules (RV) of the Record Table page. Steps and keys: `record-treemap-harness-contract.md`.
 */
import type { ConformanceVectorSuite } from './schema.js';

const contract = '@webeverything/record-treemap';

type Lists = Record<string, unknown>;
type Fit = Record<number, 'all' | 'name-and-share' | 'name' | 'none' | 'nothing'>;
type Extra = {
  lang?: string; width?: number; window?: number; fit?: Fit; size?: Record<number, [number, number]>; textSize?: number; direction?: 'rtl'; motion?: 'reduce';
  attributes?: Record<string, string>;
};

const render = (properties: Lists, extra: Extra = {}) => ({
  do: 'render',
  width: extra.width ?? 800,
  ...(extra.window ? { window: extra.window } : {}),
  ...(extra.fit ? { fit: extra.fit } : {}),
  ...(extra.size ? { size: extra.size } : {}),
  ...(extra.textSize ? { textSize: extra.textSize } : {}),
  ...(extra.lang ? { lang: extra.lang } : {}),
  ...(extra.direction ? { direction: extra.direction } : {}),
  ...(extra.motion ? { motion: extra.motion } : {}),
  attributes: { label: 'Where the hours went', 'root-label': 'All work', ...extra.attributes },
  properties,
});
const press = (...on: unknown[]) => ({ do: 'press', on });
const focus = (...on: unknown[]) => ({ do: 'focus', on });
const key = (name: 'Enter' | ' ') => ({ do: 'key', key: name });
const hover = (...on: unknown[]) => ({ do: 'hover', on });
const set = (change: { attributes?: Record<string, string | null>; properties?: Lists; width?: number }) => ({ do: 'set', ...change });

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

const off = { attributes: { 'table-hidden': '' } };

/** The rows of the tree with its links, as they are when the part has its own table. */
const linked = () => tree({ links: [null, '/billing', null, null, '/reports'] });
const withTable = {
  rowOrder: [0, 1, 4], rowsReached: [0, 1, 4], rowOpens: [0, 1], amounts: { 0: 10, 1: 6, 4: 4 },
  linkTargets: { 1: 'https://app.example/billing', 4: 'https://app.example/reports' },
};
const withoutTable = { rowOrder: [], rowsReached: [], rowOpens: [], amounts: {}, linkTargets: {} };

const search = 'https://app.example/search';

const everyPart = ['name', 'amount', 'share'];
const fullText = ['name', 'amount', 'share', 'note'];
/** Two records with a note on the first, and a unit. */
const noted = () => flat([5, 3], { notes: ['two teams'] });
const hours = { unit: 'h' };
const bothFit: Fit = { 0: 'all', 1: 'all' };
/** Room for every word in the three boxes of the top level. */
const threeFit: Fit = { 0: 'all', 1: 'all', 4: 'all' };
const noWords: Fit = { 0: 'none', 1: 'none' };
/** A link to another site whose text names another address. */
const otherName = {
  kind: 'address', state: 'resolved', href: 'https://other.example/billing', origin: 'https://other.example',
  flag: 'text-names-another-address',
};
/** A link on the page's own site whose text names another address: a warning and no origin. */
const ownName = {
  kind: 'record', state: 'resolved', href: '/exports/8', standard: 'export', id: '8', flag: 'text-names-another-address',
};
const leading = ['name', 'amount', 'share', 'origin', 'warning'];
/** The tree with signs of markup in the name and in the note of Search. */
const marked = () => tree({
  labels: ['<i>Search</i>', 'Billing', 'Index', 'Rank', 'Reports', 'Tokens', 'Grams', 'Invoices'], notes: ['<b>late</b>'],
});
const treeKeys = ['zq-a', 'zq-b', 'zq-c', 'zq-d', 'zq-e', 'zq-f', 'zq-g', 'zq-h'];
/** A row for each of the two records, with everything whole. */
const wholeRows = {
  rowNames: ['Search', 'Billing'], amounts: { 0: 5, 1: 3 }, shares: { 0: 63, 1: 38 }, notes: { 0: 'two teams' },
};

/*
 * An amount that a case expects to be written: the number and its form. The words are never in a case: a driver makes
 * them with the platform's own number forms in the language of the page (see the contract).
 */
const full = (n: number) => [n, 'full'];
const short = (n: number) => [n, 'short'];
const cut = (n: number) => [n, 'short, cut down'];

const compact = { number: 'compact' };
const sumOff = { 'sum-hidden': '' };
/** Two large amounts; their sum is 281856789. */
const large = () => flat([158400000, 123456789]);
/** Room in both boxes for all their words, made by the driver. */
const roomy = { fit: { 0: 'all', 1: 'all' } } as const;
const bothFull = { 0: full(158400000), 1: full(123456789) };
const bothShort = { 0: short(158400000), 1: short(123456789) };
/** One amount and a record beside it whose amount is not known, so the sum says "at least". */
const justUnder = () => flat([999999, null], { absences: at(1, { reason: 'unknown' }) });
/** Two large records and two that share the box for several records; the amount of record `partly` is partly known. */
const withOther = (partly: number) => flat([3000000, 2000000, 600000, 399999], {
  coverage: at(partly, { used: 1, of: 2, missing: 1 }),
});
/** The tree with an amount that is not known, far inside: the whole adds up to 17, Index to 1, Billing to 7. */
const holed = () => tree({ values: [2, 2, null, 3, 4, null, 1, 5], absences: at(5, { reason: 'unknown' }) });
/** The tree with a number on the top records only, and on Index where `index` is given. */
const coloured = (index: unknown = null) => tree({ series: [4, 5, index, null, 2] });
/** The tree with Search in colour 3 and a thing that is no number on Index, inside it. */
const noNumber = (entry: unknown) => tree({ series: [3, 5, entry, null, 2] });
const ofSearch = { boxes: [2, 3, 0], boxColours: { 0: 3, 2: 3, 3: 3 }, boxSeries: { 0: 2, 2: 2, 3: 2 }, warnings: 1 };
const inSearch = { attributes: { level: 'zq-a' } };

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
    vector('hidden/the-text-on-hover-gives-no-hidden-number', [
      render(withHidden(), { fit: { 0: 'none', 1: 'all', 4: 'all' } }), hover('box', 0),
    ], { hiddenSaid: [0], tipBefore: {}, tip: { 0: everyPart }, nowhere: hiddenNumbers, sameWhateverHidden: true }),
    vector('hidden/the-text-on-focus-gives-no-hidden-number', [
      render(withHidden(), { fit: { 0: 'none', 1: 'all', 4: 'all' } }), focus('box', 0),
    ], { hiddenSaid: [0], tipBefore: {}, tip: { 0: everyPart }, nowhere: hiddenNumbers, sameWhateverHidden: true }),
    map('hidden/a-hidden-amount-shows-no-partial-count', flat([5, 73519], {
      absences: [null, { reason: 'hidden' }], coverage: [{ used: 2, of: 3, missing: 1 }, { used: 37, of: 58, missing: 21 }],
    }), { covered: { 0: [2, 3] }, amounts: { 0: 5, 1: null }, nowhere: ['37', '58', '21'] }),
    vector('hidden/an-amount-that-is-hidden-later', [
      render(flat([50000, 73519])), set({ properties: { absences: [null, { reason: 'hidden' }] } }),
    ], {
      boxesBefore: [1, 0], boxes: [0], aside: { 1: 'hidden' }, amounts: { 0: 50000, 1: null },
      sumSeenBefore: full(123519), sumSeen: full(50000), sumSeenSays: ['hidden'], sumTold: full(50000),
      sumToldSays: ['hidden'], nowhere: [...hiddenNumbers, '123519', '123,519'], sameWhateverHidden: true,
    }),
    // Both rows have a link first; the row of the amount that is hidden later loses its one (RM-8).
    vector('hidden/a-link-goes-with-an-amount-hidden-later', [
      render(flat([50000, 73519], { links: ['/search', '/pay/zed-5521'] })),
      set({ properties: { absences: [null, { reason: 'hidden' }] } }),
    ], {
      linkTargetsBefore: { 0: search, 1: 'https://app.example/pay/zed-5521' }, linkTargets: { 0: search },
      aside: { 1: 'hidden' }, nowhere: ['zed-5521', ...hiddenNumbers], sameWhateverHidden: true,
    }),
    map('amounts/the-open-box-says-what-it-lacks', tree({ absences: at(2, { reason: 'unknown' }) }), {
      boxes: [5, 6], aside: { 2: 'unknown' }, asideRecords: [2], amounts: { 2: null, 5: 4, 6: 1 },
    }, { attributes: { level: 'zq-c' } }),
    map('amounts/the-open-box-says-its-partial-count', tree({ coverage: at(0, { used: 1, of: 2, missing: 1 }) }), {
      boxes: [2, 3, 0], atLeast: [0], covered: { 0: [1, 2] },
    }, { attributes: { level: 'zq-a' } }),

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
    ], {
      boxes: [3, 4, 5], areas: [6, 3, 1], events: [], level: 'zq-p', rowOrder: [3, 4, 5], shares: { 3: 56, 4: 33, 5: 11 },
    }),
    vector('areas/the-way-back-from-other', [
      render(five(), { attributes: { level: 'zq-p', 'max-boxes': '3' } }), press('other'), press('trail', 'Work'),
    ], {
      boxesBefore: [3, 4, 5], boxes: [1, 2, 'other'], areas: [4, 3, 4], rowOrder: [1, 2, 3, 4, 5], events: [],
      focusOn: ['box', 'other'],
    }),

    // Unassigned.
    map('unassigned/comes-last-and-looks-neutral', flat([3, 9, 2], {
      labels: ['Search', 'no team', 'Billing'], unassigned: at(1, true),
    }), { boxes: [0, 2, 1], areas: [2, 1, 6], rowOrder: [0, 2, 1], neutralApart: true }),
    map('unassigned/large-stands-by-itself-after-other', flat([3, 9, 2, 1], {
      labels: ['Search', 'no team', 'Billing', 'Reports'], unassigned: at(1, true),
    }), {
      boxes: [0, 'other', 1], areas: [2, 2, 6], boxNames: ['Search', 'no team'], otherSays: [2, 3], unassignedBeside: {},
      rowOrder: [0, 2, 3, 1],
    }, { attributes: { 'max-boxes': '3' } }),
    map('unassigned/small-goes-into-other-and-is-named', flat([9, 7, 5, 1], {
      labels: ['Search', 'Billing', 'Reports', 'no team'], unassigned: at(3, true),
    }), {
      boxes: [0, 1, 'other'], areas: [4, 3, 3], otherSays: [2, 6], unassignedBeside: { 3: 5 },
    }, { attributes: { 'max-boxes': '3' } }),
    map('unassigned/too-small-is-alone-in-other', flat([600000, 400000, 1], {
      labels: ['Search', 'Billing', 'no team'], unassigned: at(2, true),
    }), { boxes: [0, 1, 'other'], otherSays: [1, 1], unassignedBeside: { 2: 0 } }),
    map('unassigned/the-share-beside-the-map-leaves-out-what-is-hidden', flat([9, 7, 5, 73519, 1], {
      labels: ['Search', 'Billing', 'Reports', 'Exports', 'no team'], unassigned: at(4, true),
      absences: at(3, { reason: 'hidden' }),
    }), {
      boxes: [0, 1, 'other'], otherSays: [2, 6], unassignedBeside: { 4: 5 }, nowhere: hiddenNumbers,
      sameWhateverHidden: true,
    }, { attributes: { 'max-boxes': '3' } }),
    map('unassigned/inside-a-box', {
      keys: ['zq-a', 'zq-b', 'zq-c'], labels: ['Search', 'Index', 'no step'], parents: [null, 'zq-a', 'zq-a'],
      values: [2, 1, 6], unassigned: at(2, true),
    }, { boxes: [0, 1, 2], areas: [2, 1, 7], neutralApart: true }, { attributes: { level: 'zq-a' } }),

    // Wrong trees.
    map('hidden/a-record-that-could-not-be-placed-keeps-its-amount-out', flat([5, 73519], {
      parents: [null, 'zq-missing'], absences: at(1, { reason: 'hidden' }),
    }), { unplaced: [[1, null]], leftOutAmounts: {}, nowhere: hiddenNumbers, sameWhateverHidden: true }),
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
    vector('open/a-box-with-nothing-in-it-does-nothing', [render(tree()), press('box', 4), press('box', 0)], {
      ...intoSearch,
    }),

    vector('open/the-part-writes-no-level', [render(tree(), { attributes: { level: 'zq-a' } }), press('box', 2)], {
      boxes: [5, 6], events: [['zq-a', 'zq-c']], level: 'zq-a',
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
    map('rows/the-way-in-from-a-row-is-large-enough', tree(), {
      smallBoxes: [0, 4], rowOpens: [0, 1], rowControlsTooSmall: [],
    }, { size: { 0: [23, 40], 1: [24, 24], 4: [40, 23] } }),
    vector('rows/a-box-just-under-24-is-opened-from-its-row', [
      render(tree(), { size: { 0: [23, 23] } }), press('row', 0),
    ], { smallBoxesBefore: [0], ...intoSearch }),
    vector('rows/a-box-of-24-is-opened-by-a-press', [render(tree(), { size: { 1: [24, 24] } }), press('box', 1)], {
      smallBoxesBefore: [], trail: ['All work', 'Billing'], boxes: [7, 1], events: [[null, 'zq-b']],
    }),

    // Words in a box.
    map('words/all-fit', noted(), {
      boxWords: { 0: everyPart, 1: everyPart }, boxPartWords: [], boxSays: { 0: fullText, 1: everyPart },
    }, { attributes: hours, fit: { 0: 'all', 1: 'all' } }),
    map('words/the-amount-is-left-out-first', noted(), {
      boxWords: { 0: ['name', 'share'], 1: everyPart }, boxPartWords: [],
    }, { attributes: hours, fit: { 0: 'name-and-share', 1: 'all' } }),
    map('words/then-the-share', noted(), {
      boxWords: { 0: ['name'], 1: everyPart }, boxPartWords: [],
    }, { attributes: hours, fit: { 0: 'name', 1: 'all' } }),
    map('words/the-name-is-left-out-last', noted(), {
      boxWords: { 0: [], 1: [] }, boxPartWords: [], boxSays: { 0: fullText, 1: everyPart }, edgesSeen: true, ...wholeRows,
    }, { attributes: hours, fit: { 0: 'none', 1: 'none' } }),
    map('words/a-long-name-of-one-word-is-never-broken', flat([5, 3], {
      labels: ['Quarterlybillingrunreconciliationexceptionsandfollowupsofthewholeyear', 'Search'],
    }), {
      rowNames: ['Quarterlybillingrunreconciliationexceptionsandfollowupsofthewholeyear', 'Search'], spills: false,
      boxWords: { 0: [], 1: everyPart }, boxPartWords: [],
    }, { width: 240, fit: { 0: 'none', 1: 'all' } }),
    map('words/a-long-name-of-several-words-is-never-cut', flat([5, 3], {
      labels: ['Everything that has to do with the quarterly billing run and its exceptions', 'Search'],
    }), {
      rowNames: ['Everything that has to do with the quarterly billing run and its exceptions', 'Search'], spills: false,
      boxWords: { 0: [], 1: everyPart }, boxPartWords: [],
    }, { width: 240, fit: { 0: 'none', 1: 'all' } }),
    vector('words/the-full-text-on-hover', [
      render(noted(), { attributes: hours, fit: { 0: 'none', 1: 'all' } }), hover('box', 0),
    ], { tipBefore: {}, tip: { 0: fullText } }),
    vector('words/the-full-text-on-focus', [
      render(tree({ notes: ['two teams'] }), { attributes: hours, fit: { 0: 'none', 1: 'all', 4: 'all' } }),
      focus('box', 0),
    ], { tipBefore: {}, tip: { 0: fullText }, focusOn: ['box', 0] }),
    vector('words/the-full-text-on-hover-when-all-words-fit', [
      render(noted(), { attributes: hours, fit: bothFit }), hover('box', 0),
    ], { boxWords: { 0: everyPart, 1: everyPart }, tipBefore: {}, tip: { 0: fullText } }),
    vector('words/the-full-text-on-focus-when-all-words-fit', [
      render(tree({ notes: ['two teams'] }), { attributes: hours, fit: { 0: 'all', 1: 'all', 4: 'all' } }), focus('box', 0),
    ], { boxWords: { 0: everyPart, 1: everyPart, 4: everyPart }, tipBefore: {}, tip: { 0: fullText }, focusOn: ['box', 0] }),
    vector('words/where-a-box-without-words-leads-on-hover', [
      render(flat([5, 3], { links: [null, otherName] }), { fit: noWords }), hover('box', 1),
    ], {
      boxWords: { 0: [], 1: [] }, boxSays: { 0: everyPart, 1: leading }, boxOrigins: { 1: 'https://other.example' },
      boxWarnings: [1], tipBefore: {},
      tip: { 1: leading }, boxLinkNames: { 1: 'Billing' },
    }),
    vector('words/where-a-box-without-words-leads-on-focus', [
      render(flat([5, 3], { links: [null, otherName] }), { fit: noWords }), focus('box', 1),
    ], {
      boxWords: { 0: [], 1: [] }, boxSays: { 0: everyPart, 1: leading }, boxOrigins: { 1: 'https://other.example' },
      boxWarnings: [1], tipBefore: {},
      tip: { 1: leading }, focusOn: ['box', 1], boxLinkNames: { 1: 'Billing' },
    }),
    vector('words/another-site-and-no-warning', [
      render(flat([5, 3], { links: ['https://other.example/search'] }), { fit: noWords }), hover('box', 0),
    ], {
      boxSays: { 0: [...everyPart, 'origin'], 1: everyPart }, boxOrigins: { 0: 'https://other.example' }, boxWarnings: [],
      tip: { 0: [...everyPart, 'origin'] }, boxLinkNames: { 0: 'Search' },
    }),
    vector('words/a-warning-and-no-other-site', [
      render(flat([5, 3], { links: [null, ownName] }), { fit: noWords }), focus('box', 1),
    ], {
      boxSays: { 0: everyPart, 1: [...everyPart, 'warning'] }, boxOrigins: {}, boxWarnings: [1],
      tip: { 1: [...everyPart, 'warning'] }, boxLinkNames: { 1: 'Billing' },
    }),
    // Some words fit and some do not: one box with the name alone, one with the name and the share.
    vector('words/a-partially-fitting-linked-box-keeps-only-the-record-name', [
      render(flat([5, 3], { links: ['/search', '/billing'] }), { fit: { 0: 'name', 1: 'name-and-share' } }),
    ], {
      boxWords: { 0: ['name'], 1: ['name', 'share'] }, boxLinkNames: { 0: 'Search', 1: 'Billing' },
      boxSays: { 0: everyPart, 1: everyPart },
    }),
    vector('words/the-text-on-hover-is-never-markup', [
      render(marked(), { fit: { 0: 'none', 1: 'all', 4: 'all' } }), hover('box', 0),
    ], { tip: { 0: fullText }, noElement: ['i', 'b'], nowhere: treeKeys }),
    vector('words/the-text-on-focus-is-never-markup', [
      render(marked(), { fit: { 0: 'none', 1: 'all', 4: 'all' } }), focus('box', 0),
    ], { tip: { 0: fullText }, noElement: ['i', 'b'], nowhere: treeKeys }),
    vector('words/a-box-without-words-still-opens', [
      render(tree(), { fit: { 0: 'none', 1: 'none', 4: 'none' } }), press('box', 0),
    ], { boxWordsBefore: { 0: [], 1: [], 4: [] }, ...intoSearch }),
    vector('words/a-box-without-words-still-leads', [
      render(flat([5, 3], { links: [null, '/billing'] }), { fit: { 0: 'none', 1: 'none' } }), focus('box', 1),
    ], {
      boxWords: { 0: [], 1: [] }, boxStops: [1], boxLinks: { 1: 'https://app.example/billing' },
      boxKeyLinks: { 1: 'https://app.example/billing' },
    }),

    // Looks and room.
    map('look/edges-are-seen-without-colour', flat([5, 5, 5, 5]), { edgesSeen: true }),
    map('room/a-narrow-window', tree(), { cutOff: false, stacked: true }, { width: 240 }),
    map('room/at-480-the-boxes-share-the-width', tree(), { boxes: [0, 1, 4], stacked: false }, { width: 480 }),
    map('room/below-480-one-below-the-other', tree(), {
      stacked: true, wholeWidth: true, topDown: [0, 1, 4], cutOff: false,
    }, { width: 479 }),
    map('room/a-narrow-part-in-a-wide-window', tree(), { stacked: true, wholeWidth: true }, { width: 400, window: 1280 }),
    map('room/a-window-of-320-reaches-everything', tree(), {
      stacked: true, cutOff: false, boxStops: [0, 1], rowsReached: [0, 1, 4], rowOpens: [0, 1],
    }, { width: 320, window: 320 }),
    map('room/a-low-amount-is-still-44-high', flat([900, 90, 2]), {
      boxes: [0, 1, 2], topDown: [0, 1, 2], lowBoxes: [], heightsInOrder: true, higherForMore: true,
    }, { width: 320 }),
    map('room/other-is-as-high-as-its-amount-asks', flat([9, 7, 6, 4, 2]), {
      topDown: [0, 1, 'other'], lowBoxes: [], heightsInOrder: true,
    }, { width: 320, attributes: { 'max-boxes': '3' } }),
    vector('room/side-by-side-again-when-it-grows', [render(tree(), { width: 400 }), set({ width: 800 })], {
      stackedBefore: true, stacked: false, events: [],
    }),
    map('room/large-text', tree(), { cutOff: false, rowsReached: [0, 1, 4] }, { width: 320, textSize: 200 }),
    map('room/right-to-left', tree(), { trailStart: 'right', cutOff: false, boxes: [2, 3, 0] }, {
      direction: 'rtl', attributes: { level: 'zq-a' },
    }),
    vector('room/less-movement', [render(tree(), { motion: 'reduce' }), press('box', 0)], { ...intoSearch, moves: false }),

    // Redraw.
    vector('redraw/new-amounts-keep-level-and-focus', [
      render(tree()), press('box', 0),
      set({ properties: { values: [2, 1, null, 9, 4, 4, 1, 5], notes: at(3, 'grew') } }),
    ], { announced: false,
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
      notes: [null, '<b>late</b><ellipse></ellipse>'],
    }, {
      noElement: ['u', 'i', 'b', 's', 'em', 'ellipse'],
      text: ['<u>Hours</u>', '<i>Search</i>', '<em>All</em>', '<b>setup</b>', '<s>h</s>', '<b>late</b><ellipse></ellipse>'],
    }, {
      attributes: {
        label: '<u>Hours</u>', 'root-label': '<em>All</em>', 'own-label': '<b>setup</b>', unit: '<s>h</s>', level: 'zq-a',
      },
    }),
    vector('text/keys-are-never-shown', [render(tree()), press('box', 0)], {
      ...intoSearch, nowhere: ['zq-a', 'zq-b', 'zq-c', 'zq-d', 'zq-e', 'zq-f', 'zq-g', 'zq-h'],
    }),

    // The table left out.
    vector('table/set-leaves-it-out', [render(linked()), set(off)], {
      rowsBefore: [0, 1, 4], ...withoutTable, boxes: [0, 1, 4], events: [],
    }),
    vector('table/taken-away-brings-it-back', [render(linked(), off), set({ attributes: { 'table-hidden': null } })], {
      rowsBefore: [], ...withTable, boxes: [0, 1, 4], events: [],
    }),
    map('table/the-words-beside-the-map-stay', flat([5, null, 73519, 3, 4], {
      parents: [null, null, null, null, 'zq-z'], absences: [null, { reason: 'unknown' }, { reason: 'hidden' }],
    }), {
      rowOrder: [], boxes: [0, 3], aside: { 1: 'unknown', 2: 'hidden' }, asideRecords: [1, 2], unplaced: [[4, 4]],
      warned: true, nowhere: hiddenNumbers,
    }, off),
    map('table/a-box-too-small-to-press-gets-no-row', {
      keys: ['zq-a', 'zq-b', 'zq-c'], labels: ['Search', 'Tiny', 'Speck'], parents: [null, null, 'zq-b'],
      values: [100000, null, 1],
    }, { boxes: [0, 'other'], otherSays: [1, 1], rowOrder: [], rowOpens: [] }, off),

    // A box that is a link.
    map('links/a-box-that-opens-nothing-is-its-link', flat([5, 3, 2], {
      links: ['/search', 'https://other.example/billing'],
    }), {
      boxLinks: { 0: search, 1: 'https://other.example/billing' }, boxLinkNames: { 0: 'Search', 1: 'Billing' },
      boxSays: { 0: everyPart, 1: [...everyPart, 'origin'], 2: everyPart },
      boxOrigins: { 1: 'https://other.example' }, rowOrigins: { 1: 'https://other.example' }, boxStops: [0, 1], opens: [], noHandle: true, originOnly: true,
      askedFor: false,
    }),
    vector('links/the-keyboard-follows-the-link-of-a-box', [
      render(flat([5, 3], { links: [null, '/billing'] })), focus('box', 1),
    ], {
      focusOn: ['box', 1], boxStops: [1], boxKeyLinks: { 1: 'https://app.example/billing' },
      boxLinkNames: { 1: 'Billing' },
    }),
    map('links/a-refused-address-leaves-a-plain-box', flat([9, 7, 5, 3, 1], {
      links: ['javascript:void(0)', 'mailto:review@example.invalid', 'https://someone@other.example/x', false, '/search'],
    }), {
      boxes: [0, 1, 2, 3, 4], boxStops: [4], boxLinks: { 4: search }, boxKeyLinks: { 4: search },
      boxLinkNames: { 4: 'Alerts' }, linkTargets: { 4: search }, rowRefused: [0, 1, 2, 3],
    }),
    map('links/a-password-or-another-scheme-is-refused', flat([9, 7, 5, 3], {
      links: ['https://:word@other.example/x', 'data:text/plain,x', {
        kind: 'address', state: 'resolved', href: 'https://someone@other.example/x', origin: 'https://other.example',
      }, '/search'],
    }), {
      boxStops: [3], boxLinks: { 3: search }, boxKeyLinks: { 3: search }, linkTargets: { 3: search }, rowRefused: [0, 1, 2],
    }),
    map('links/nothing-to-link-leaves-a-plain-box', flat([9, 7, 5, 3, 1], {
      labels: ['Search', 'Billing', 'Reports', 'Exports', null],
      links: [null, '', { kind: 'address', state: 'absent' }, '/search', '/alerts'],
    }), {
      boxes: [0, 1, 2, 3, 4], boxStops: [3], boxLinks: { 3: search }, boxKeyLinks: { 3: search },
      linkTargets: { 3: search }, rowRefused: [],
    }),
    map('links/an-object-says-where-it-leads', flat([9, 7, 5, 3], {
      links: [
        { kind: 'address', state: 'resolved', href: search, origin: 'https://app.example' },
        {
          kind: 'address', state: 'resolved', href: 'https://other.example/billing', origin: 'https://other.example',
          flag: 'text-names-another-address',
        },
        { kind: 'record', state: 'resolved', href: 'https://other.example/reports/7', standard: 'report', id: '7' },
        { kind: 'record', state: 'resolved', href: '/exports/8', standard: 'export', id: '8' },
      ],
    }), {
      boxLinks: {
        0: search, 1: 'https://other.example/billing', 2: 'https://other.example/reports/7', 3: 'https://app.example/exports/8',
      },
      boxOrigins: { 0: 'https://app.example', 1: 'https://other.example', 2: 'https://other.example' }, boxWarnings: [1],
      rowOrigins: { 0: 'https://app.example', 1: 'https://other.example', 2: 'https://other.example' }, rowWarnings: [1],
    }),
    map('links/an-object-that-lacks-something-is-no-link', flat([9, 7, 5, 3, 1, 1], {
      links: [
        { kind: 'address', state: 'resolved', href: '/billing' },
        { kind: 'record', state: 'resolved', href: '/reports/7', standard: 'report' },
        { kind: 'record', state: 'resolved', href: '/exports/8', id: '8' },
        { kind: 'record', state: 'resolved', standard: 'alert', id: '9' },
        { kind: 'address', state: 'resolved', href: '', origin: 'https://app.example' },
      ],
    }), {
      boxes: [0, 1, 2, 3, 4, 5], boxStops: [], boxLinks: {}, boxKeyLinks: {}, linkTargets: {}, rowRefused: [],
    }),
    map('links/an-object-of-another-form-is-no-link', flat([9, 7, 5, 3, 1], {
      links: [
        { kind: 'page', state: 'resolved', href: '/billing', origin: 'https://app.example' },
        { kind: 'address', href: '/reports', origin: 'https://app.example' },
        { kind: 'address', state: 'refused', reason: 'not allowed here' }, { kind: 'address', state: 'refused' }, '/search',
      ],
    }), {
      boxes: [0, 1, 2, 3, 4], boxStops: [4], boxLinks: { 4: search }, boxKeyLinks: { 4: search }, linkTargets: { 4: search },
      rowRefused: [0, 1, 2],
    }),
    vector('links/a-box-that-opens-stays-what-it-is', [
      render(tree({ links: ['/search'] })), press('box', 0), press('trail', 'All work'),
    ], {
      events: [[null, 'zq-a'], ['zq-a', null]], boxes: [0, 1, 4], opens: [0, 1], boxStops: [0, 1], boxLinks: {},
      boxKeyLinks: {}, boxLinkNames: {}, linkTargets: { 0: search },
    }),
    map('links/the-link-of-a-hidden-record-is-given-nowhere', flat([5, 73519], {
      absences: [null, { reason: 'hidden' }], links: ['/search', '/pay/zed-5521'],
    }), {
      nowhere: ['zed-5521', ...hiddenNumbers], boxLinks: { 0: search }, linkTargets: { 0: search },
      sameWhateverHidden: true,
    }),
    map('links/a-hidden-record-that-opens-gives-no-link', tree({ absences: at(0, { reason: 'hidden' }), links: ['/pay/zed-5521'] }), {
      opens: [0, 1], linkTargets: {}, nowhere: ['zed-5521'],
    }),
    map('links/a-record-hidden-in-the-other-way-gives-no-link', flat([5, 73519], {
      absences: [null, { hidden: true }], links: ['/search', '/pay/zed-5521'],
    }), {
      aside: { 1: 'hidden' }, nowhere: ['zed-5521', ...hiddenNumbers], boxLinks: { 0: search }, linkTargets: { 0: search },
      sameWhateverHidden: true,
    }),
    map('links/an-amount-that-is-not-known-keeps-the-link', flat([5, null], {
      absences: at(1, { reason: 'unknown' }), links: [null, '/search'],
    }), { boxes: [0], aside: { 1: 'unknown' }, linkTargets: { 1: search } }),

    // One entry of several, and how a number is written.
    map('hidden/one-of-several-entries-says-so', flat([50000, 73519], {
      absences: [null, [{ reason: 'unknown' }, { reason: 'hidden' }]],
    }), { boxes: [0], areas: [10], aside: { 1: 'hidden' }, nowhere: hiddenNumbers, sameWhateverHidden: true }),
    map('hidden/said-in-the-other-way', flat([50000, 73519], { absences: [null, { hidden: true }] }), {
      boxes: [0], areas: [10], aside: { 1: 'hidden' }, sumSeen: full(50000), sumSeenSays: ['hidden'],
      nowhere: hiddenNumbers, sameWhateverHidden: true,
    }),
    map('text/the-empty-text-is-never-markup', {}, { noElement: ['i'], text: ['<i>None</i>'] }, {
      attributes: { empty: '<i>None</i>' },
    }),
    map('text/numbers-in-the-language-of-the-page', flat([1234.5, 1]), { text: ['1.234,5'], nowhere: ['1,234.5'] }, { lang: 'de' }),
    map('text/a-small-number-is-not-zero', flat([0.0004]), { boxes: [0], readsZero: [] }),

    // Short numbers.
    map('short/a-hidden-amount-stays-out', withHidden(), {
      boxAmounts: { 0: short(6), 1: short(7), 4: short(4) }, sumSeen: short(17), sumTold: full(17), sumInTableIfAny: full(17),
      nowhere: hiddenNumbers, sameWhateverHidden: true,
    }, { fit: threeFit, attributes: compact }),
    vector('short/the-text-on-hover-gives-no-hidden-number', [
      render(withHidden(), { fit: threeFit, attributes: compact }), hover('box', 0),
    ], { tipBefore: {}, tip: { 0: everyPart }, tipAmounts: { 0: full(6) }, nowhere: hiddenNumbers, sameWhateverHidden: true }),
    vector('short/the-text-on-focus-gives-no-hidden-number', [
      render(withHidden(), { fit: threeFit, attributes: compact }), focus('box', 0),
    ], { tipBefore: {}, tip: { 0: everyPart }, tipAmounts: { 0: full(6) }, nowhere: hiddenNumbers, sameWhateverHidden: true }),
    map('short/a-sub-1e-20-value-stays-nonzero', flat([1e-21]), {
      boxAmounts: { 0: full(1e-21) }, sumSeen: full(1e-21), sumTold: full(1e-21), sumInTableIfAny: full(1e-21),
    }, { fit: { 0: 'all' }, attributes: compact }),
    vector('short/an-unknown-word-warns-once-across-redraws', [
      render(large(), { attributes: { number: 'short' } }),
      set({ properties: { values: [160000000, 120000000] } }), set({ width: 700 }),
    ], { warnings: 1 }),
    map('short/without-number-everything-is-full', large(), {
      boxAmounts: bothFull, sumSeen: full(281856789), sumUnit: true, warnings: 0,
    }, { ...roomy, attributes: hours }),
    map('short/boxes-and-sum-are-short', large(), {
      boxAmounts: bothShort, sumSeen: short(281856789), sumTold: full(281856789), sumInTable: full(281856789),
      sumUnit: true, warnings: 0,
    }, { ...roomy, attributes: { ...hours, ...compact } }),
    map('short/a-german-page', large(), { boxAmounts: bothShort, sumSeen: short(281856789) },
      { ...roomy, attributes: compact, lang: 'de' }),
    map('short/a-japanese-page', large(), { boxAmounts: bothShort, sumSeen: short(281856789) },
      { ...roomy, attributes: compact, lang: 'ja' }),
    map('short/what-german-writes-in-full-stays', flat([999999, 654321]), {
      boxAmounts: { 0: full(999999), 1: full(654321) }, sumSeen: short(1654320),
    }, { ...roomy, attributes: compact, lang: 'de' }),
    map('short/what-japanese-writes-in-full-stays', flat([9999, 4321]), {
      boxAmounts: { 0: full(9999), 1: full(4321) }, sumSeen: short(14320),
    }, { ...roomy, attributes: compact, lang: 'ja' }),
    map('short/a-fraction-below-a-thousand-stays', flat([999.7, 812.5]), {
      boxAmounts: { 0: full(999.7), 1: full(812.5) }, sumSeen: short(1812.2),
    }, { ...roomy, attributes: compact }),
    map('short/zero-and-a-small-fraction', flat([0, 0.0004]), {
      boxes: [1], boxAmounts: { 1: short(0.0004) }, sumSeen: short(0.0004), readsZero: [0],
    }, { ...roomy, attributes: compact }),
    map('short/an-unknown-word-writes-in-full', large(), {
      boxAmounts: bothFull, sumSeen: full(281856789), warned: true, warnings: 1,
    }, { ...roomy, attributes: { number: 'short' } }),
    map('short/beside-at-least-it-is-cut-down', justUnder(), {
      boxAmounts: { 0: short(999999) }, sumSeen: cut(999999), sumSeenSays: ['at-least'], sumTold: full(999999),
      sumToldSays: ['at-least'], sumInTable: full(999999),
    }, { ...roomy, attributes: compact }),
    map('short/the-amount-of-other-is-short', withOther(0), {
      boxes: [0, 1, 'other'], atLeast: [0], otherSays: [2, 999999], otherSaysAtLeast: false,
      otherAmountIfAny: short(999999),
    }, { attributes: { ...compact, 'max-boxes': '3' } }),
    map('short/the-amount-of-other-is-cut-down-when-partly-known', withOther(3), {
      boxes: [0, 1, 'other'], atLeast: [3], otherSays: [2, 999999], otherSaysAtLeast: true,
      otherAmountIfAny: cut(999999),
    }, { attributes: { ...compact, 'max-boxes': '3' } }),
    map('short/what-is-missing-below-cuts-the-box-down', flat([999999, null], {
      parents: [null, 'zq-a'], absences: at(1, { reason: 'unknown' }),
    }), {
      boxes: [0], atLeast: [0], boxAmounts: { 0: cut(999999) }, sumSeen: cut(999999), sumSeenSays: ['at-least'],
    }, { fit: { 0: 'all' }, attributes: compact }),
    map('short/what-is-missing-below-cuts-the-box-for-others-down', flat([3000000, 2000000, 600000, 399999, null], {
      parents: [null, null, null, null, 'zq-d'], absences: at(4, { reason: 'unknown' }),
    }), {
      boxes: [0, 1, 'other'], atLeast: [3], otherSays: [2, 999999], otherSaysAtLeast: true,
      otherAmountIfAny: cut(999999),
    }, { attributes: { ...compact, 'max-boxes': '3' } }),
    map('short/what-is-left-out-is-full', flat([158400000, 123456789, 2500000], { parents: [null, null, 'zq-z'] }), {
      boxAmounts: bothShort, leftOutAmounts: { 2: full(2500000) }, warned: true,
    }, { ...roomy, attributes: compact }),
    map('short/the-name-of-a-box-and-the-rows-are-full', large(), {
      boxAmounts: bothShort, boxSays: { 0: everyPart, 1: everyPart }, boxNameAmounts: bothFull,
      amounts: { 0: 158400000, 1: 123456789 },
    }, { ...roomy, attributes: compact }),
    map('short/the-name-of-a-link-is-full', flat([158400000, 123456789], { links: ['/search', '/billing'] }), {
      boxAmounts: bothShort, boxNameAmounts: bothFull,
    }, { ...roomy, attributes: compact }),
    vector('short/the-text-on-hover-is-full', [render(large(), { ...roomy, attributes: compact }), hover('box', 0)], {
      boxAmounts: bothShort, tipBefore: {}, tip: { 0: everyPart }, tipAmounts: { 0: full(158400000) },
    }),
    vector('short/the-text-on-focus-is-full', [render(flat([158400000, 123456789], { links: ['/search'] }), { ...roomy, attributes: compact }), focus('box', 0)], {
      boxAmounts: bothShort, tipBefore: {}, tip: { 0: everyPart }, tipAmounts: { 0: full(158400000) },
    }),
    map('short/room-for-the-name-alone', large(), {
      boxWords: { 0: ['name'], 1: everyPart }, boxPartWords: [], boxAmounts: { 1: short(123456789) },
      boxNameAmounts: bothFull,
    }, { attributes: compact, fit: { 0: 'name', 1: 'all' } }),
    map('short/no-room-even-for-the-short-form', large(), {
      boxWords: { 0: [], 1: everyPart }, boxPartWords: [], boxAmounts: { 1: short(123456789) },
      boxSays: { 0: everyPart, 1: everyPart }, boxNameAmounts: bothFull,
    }, { attributes: compact, fit: { 0: 'nothing', 1: 'all' } }),
    map('short/with-the-table-left-out', large(), {
      rowOrder: [], boxAmounts: bothShort, sumSeen: short(281856789), sumTold: full(281856789),
    }, { ...roomy, attributes: { ...compact, 'table-hidden': '' } }),
    vector('short/set-later', [render(large(), roomy), set({ attributes: compact })], {
      boxAmountsBefore: bothFull, boxAmounts: bothShort, sumSeenBefore: full(281856789), sumSeen: short(281856789),
      events: [],
    }),
    vector('short/taken-away-later', [render(large(), { ...roomy, attributes: compact }), set({ attributes: { number: null } })], {
      boxAmountsBefore: bothShort, boxAmounts: bothFull, sumSeenBefore: short(281856789), sumSeen: full(281856789),
      events: [],
    }),

    // A colour that stays.
    map('colour/one-number-each', flat([9, 7, 5], { series: [3, 5, 2] }), {
      boxColours: { 0: 3, 1: 5, 2: 2 }, boxSeries: { 0: 2, 1: 4, 2: 1 }, rowSeries: { 0: 2, 1: 4, 2: 1 },
      looksAsWithoutSeries: false, warnings: 0,
    }),
    vector('colour/stays-when-the-order-changes', [
      render(flat([9, 7, 5], { series: [3, 5, 2] })), set({ properties: { values: [1, 7, 9] } }),
    ], {
      boxesBefore: [0, 1, 2], boxes: [2, 1, 0], boxColoursBefore: { 0: 3, 1: 5, 2: 2 }, boxColours: { 0: 3, 1: 5, 2: 2 },
      boxSeries: { 0: 2, 1: 4, 2: 1 },
    }),
    map('colour/from-the-record-above-two-levels', coloured(), {
      boxes: [5, 6], boxColours: { 5: 4, 6: 4 }, boxSeries: { 5: 3, 6: 3 }, rowSeries: { 5: 3, 6: 3 },
    }, { attributes: { level: 'zq-c' } }),
    map('colour/from-the-nearest-record-above', coloured(6), {
      boxes: [5, 6], boxColours: { 5: 6, 6: 6 }, boxSeries: { 5: 5, 6: 5 },
    }, { attributes: { level: 'zq-c' } }),
    map('colour/its-own-number-before-the-one-above', coloured(6), {
      boxes: [2, 3, 0], boxColours: { 0: 4, 2: 6, 3: 4 }, boxSeries: { 0: 3, 2: 5, 3: 3 }, rowSeries: { 0: 3, 2: 5, 3: 3 },
    }, inSearch),
    vector('colour/stays-when-a-level-opens', [render(coloured()), press('box', 0)], {
      ...intoSearch, boxColoursBefore: { 0: 4, 1: 5, 4: 2 }, boxColours: { 0: 4, 2: 4, 3: 4 },
      boxSeries: { 0: 3, 2: 3, 3: 3 },
    }),
    map('colour/above-six-begins-again', flat([9, 7], { series: [7, 1] }), {
      boxColours: { 0: 1, 1: 1 }, boxSeries: { 0: 6, 1: 0 }, rowSeries: { 0: 6, 1: 0 }, edgesSeen: true, warnings: 0,
    }),
    map('colour/neighbours-of-one-colour-have-an-edge', flat([5, 5, 5, 5], { series: [2, 2, 2, 2] }), {
      boxColours: { 0: 2, 1: 2, 2: 2, 3: 2 }, edgesSeen: true,
    }),
    map('colour/zero-is-no-number', noNumber(0), ofSearch, inSearch),
    map('colour/a-fraction-is-no-number', noNumber(2.5), ofSearch, inSearch),
    map('colour/a-text-is-no-number', noNumber('4'), ofSearch, inSearch),
    map('colour/below-zero-is-no-number', noNumber(-4), ofSearch, inSearch),
    map('colour/other-and-the-unassigned-stay-neutral', flat([3, 9, 2, 1], {
      labels: ['Search', 'no team', 'Billing', 'Reports'], unassigned: at(1, true), series: [2, 5, 3, 4],
    }), {
      boxes: [0, 'other', 1], boxColours: { 0: 2, other: 'neutral', 1: 'neutral' }, boxSeries: { 0: 1, 1: 4 },
      rowSeries: { 0: 1, 1: 4, 2: 2, 3: 3 },
    }, { attributes: { 'max-boxes': '3' } }),
    map('colour/no-number-anywhere', flat([9, 7, 5], { series: [null, null, null] }), {
      boxes: [0, 1, 2], looksAsWithoutSeries: true, warnings: 0,
    }),
    map('colour/mixed-records-use-positional-fallback', flat([9, 7, 5, 3], { series: [4, null, 2, null] }), {
      boxes: [0, 1, 2, 3], boxColours: { 0: 4, 1: 2, 2: 2, 3: 4 },
    }),
    vector('colour/a-bad-series-entry-warns-once-across-redraws', [
      render(noNumber(0), inSearch), set({ properties: { values: [2, 1, null, 3, 4, 5, 1, 5] } }), set({ width: 700 }),
    ], { warnings: 1 }),
    vector('colour/two-bad-series-entries-warn-once-each', [
      render(flat([9, 7, 5], { series: [0, 4, 2.5] })), set({ properties: { values: [8, 7, 5] } }), set({ width: 700 }),
    ], { boxColours: { 0: 1, 1: 4, 2: 3 }, warnings: 2 }),
    vector('colour/one-bad-value-on-two-records-warns-for-each', [
      render(flat([9, 7, 5], { series: [0, 4, 0] })), set({ properties: { values: [8, 7, 5] } }), set({ width: 700 }),
    ], { boxColours: { 0: 1, 1: 4, 2: 3 }, warnings: 2 }),
    vector('colour/set-later', [render(flat([9, 7, 5])), set({ properties: { series: [3, 5, 2] } })], {
      boxColours: { 0: 3, 1: 5, 2: 2 }, boxSeries: { 0: 2, 1: 4, 2: 1 }, events: [],
    }),
    vector('colour/taken-away-later', [
      render(flat([9, 7, 5], { series: [3, 5, 2] })), set({ properties: { series: [] } }),
    ], { boxColoursBefore: { 0: 3, 1: 5, 2: 2 }, looksAsWithoutSeries: true, events: [] }),

    // The sum.
    vector('sum/of-opened-other', [
      render(five(), { attributes: { level: 'zq-p', 'max-boxes': '3' } }), press('other'),
    ], { sumSeen: full(9), sumTold: full(9) }),
    vector('sum/of-opened-other-with-what-the-open-record-has-itself', [
      render({ ...five(), values: [2, 9, 7, 5, 3, 1] }, { attributes: { level: 'zq-p', 'max-boxes': '3' } }), press('other'),
    ], { boxes: [3, 4, 0, 5], sumSeen: full(11), sumTold: full(11) }),
    vector('sum/of-opened-other-with-the-open-record-partly-known', [
      render({ ...five(), values: [2, 9, 7, 5, 3, 1], coverage: at(0, { used: 1, of: 2, missing: 1 }) },
        { attributes: { level: 'zq-p', 'max-boxes': '3' } }), press('other'),
    ], {
      boxes: [3, 4, 0, 5], sumSeen: full(11), sumSeenSays: ['at-least'], sumTold: full(11), sumToldSays: ['at-least'],
    }),
    vector('sum/of-opened-other-leaves-out-what-is-missing-outside-it', [
      render({ ...five(), coverage: at(1, { used: 1, of: 2, missing: 1 }) },
        { attributes: { level: 'zq-p', 'max-boxes': '3' } }), press('other'),
    ], {
      boxes: [3, 4, 5], sumSeenSaysBefore: ['at-least'], sumSeen: full(9), sumSeenSays: [], sumTold: full(9),
      sumToldSays: [],
    }),
    vector('sum/of-opened-other-with-something-missing-stays-in-sight', [
      render({ ...five(), coverage: at(3, { used: 1, of: 2, missing: 1 }) },
        { attributes: { level: 'zq-p', 'max-boxes': '3', ...sumOff } }), press('other'),
    ], {
      boxes: [3, 4, 5], sumSeenSaysBefore: ['at-least'], sumSeen: full(9), sumSeenSays: ['at-least'], sumTold: full(9),
      sumToldSays: ['at-least'],
    }),
    vector('sum/follows-new-amounts', [
      render(large(), { attributes: compact }), set({ properties: { values: [258400000, 123456789] } }),
    ], {
      sumSeenBefore: short(281856789), sumSeen: short(381856789), sumTold: full(381856789), sumInTable: full(381856789), events: [],
    }),
    map('sum/something-missing-and-something-hidden', tree({
      values: [2, 2, null, null, 4, 73519, 1, 5], absences: [null, null, null, { reason: 'unknown' }, null, { reason: 'hidden' }],
    }), {
      atLeast: [0], hiddenSaid: [0], sumSeen: full(14), sumSeenSays: ['at-least', 'hidden'], sumTold: full(14),
      sumToldSays: ['at-least', 'hidden'], nowhere: hiddenNumbers, sameWhateverHidden: true,
    }),
    map('sum/something-hidden-on-an-opened-level-keeps-it-in-sight', withHidden(), {
      sumSeen: full(1), sumSeenSays: ['hidden'], sumTold: full(1), sumToldSays: ['hidden'],
      nowhere: hiddenNumbers, sameWhateverHidden: true,
    }, { attributes: { ...sumOff, level: 'zq-c' } }),
    map('sum/stands-above-the-map', tree(), {
      sumSeen: full(20), sumSeenSays: [], sumTold: full(20), sumToldSays: [], sumUnit: true,
    }, { attributes: hours }),
    map('sum/of-an-opened-level', tree(), { sumSeen: full(10), sumTold: full(10) }, inSearch),
    map('sum/counts-what-is-in-other', five(), { boxes: [1, 2, 'other'], sumSeen: full(25) },
      { attributes: { level: 'zq-p', 'max-boxes': '3' } }),
    vector('sum/set-out-of-sight', [render(tree()), set({ attributes: sumOff })], {
      sumSeenBefore: full(20), sumSeen: null, sumTold: full(20), trail: ['All work'], events: [],
    }),
    vector('sum/taken-away-comes-back-into-sight', [
      render(tree(), { attributes: sumOff }), set({ attributes: { 'sum-hidden': null } }),
    ], { sumSeenBefore: null, sumSeen: full(20), events: [] }),
    vector('sum/out-of-sight-on-an-opened-level-too', [render(tree(), { attributes: sumOff }), press('box', 0)], {
      ...intoSearch, sumSeenBefore: null, sumSeen: null, sumTold: full(10),
    }),
    vector('sum/and-still-out-of-sight-back-at-the-whole', [
      render(tree(), { attributes: sumOff }), press('box', 0), press('trail', 'All work'),
    ], { events: [[null, 'zq-a'], ['zq-a', null]], sumSeenBefore: null, sumSeen: null, sumTold: full(20) }),
    map('sum/something-missing-keeps-it-in-sight', holed(), {
      sumSeen: full(17), sumSeenSays: ['at-least'], sumTold: full(17), sumToldSays: ['at-least'],
    }, { attributes: sumOff }),
    map('sum/coverage-keeps-it-in-sight', tree({
      coverage: [null, null, null, null, null, null, null, { used: 1, of: 2, missing: 1 }],
    }), { sumSeen: full(20), sumSeenSays: ['at-least'] }, { attributes: sumOff }),
    map('sum/something-hidden-keeps-it-in-sight', withHidden(), {
      sumSeen: full(17), sumSeenSays: ['hidden'], sumTold: full(17), sumToldSays: ['hidden'], nowhere: hiddenNumbers,
      sameWhateverHidden: true,
    }, { attributes: sumOff }),
    map('sum/missing-on-an-opened-level-keeps-it-in-sight', holed(), { sumSeen: full(1), sumSeenSays: ['at-least'] },
      { attributes: { ...sumOff, level: 'zq-c' } }),
    map('sum/a-whole-level-beside-a-missing-amount', holed(), { sumSeen: null, sumTold: full(7), sumToldSays: [] },
      { attributes: { ...sumOff, level: 'zq-b' } }),
    map('sum/short-and-out-of-sight', large(), {
      boxAmounts: bothShort, sumSeen: null, sumTold: full(281856789), sumInTableIfAny: full(281856789),
    }, { ...roomy, attributes: { ...compact, ...sumOff } }),
    map('sum/short-and-incomplete-stays-in-sight', justUnder(), {
      sumSeen: cut(999999), sumSeenSays: ['at-least'], sumTold: full(999999), sumInTable: full(999999),
    }, { attributes: { ...compact, ...sumOff } }),
    map('sum/short-over-a-tree-with-something-hidden', tree({
      values: [2000000, 2000000, null, 3000000, 4000000, 73519, 1000000, 5000000], absences: at(5, { reason: 'hidden' }),
    }), {
      sumSeen: short(17000000), sumSeenSays: ['hidden'], sumTold: full(17000000), sumToldSays: ['hidden'],
      sumInTable: full(17000000),
      nowhere: hiddenNumbers, sameWhateverHidden: true,
    }, { attributes: compact }),
  ],
};
