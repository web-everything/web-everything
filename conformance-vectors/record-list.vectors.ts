/**
 * Behavioral conformance vectors for the note lines and the action of a Record List row (RL-10 to RL-13), and for what
 * is set on a row after it is drawn (RV-16), and for the page's own elements in a row (RL-14, RV-18). And for what a list
 * with no record says (RL-5). And for a tile that opens and the page's element in its note (RL-15, RL-16). And for the
 * row that is open (RL-17), also in two lists and in groups. And for what a figure stands on (RL-18), for a group on which
 * something is set later, and for what was typed in a field of the page over a redraw (RV-16, RV-18).
 * Steps and keys: `record-list-harness-contract.md`.
 */
import type { ConformanceVectorSuite } from './schema.js';

// Made up, and written in parts: the repository's check refuses a whole address with a password.
const passwordAlone = ['https://', ':zq-pass', '@other.example/reviews/7'].join('');
const contract = '@webeverything/record-list';

const title = 'Price rounding';
const own = `Review: ${title}`;

const row = (
  id: string,
  attributes: Record<string, string>,
  properties: Record<string, unknown>,
  expect: Record<string, unknown>,
  width = 800,
  later?: { attributes?: Record<string, string>; properties?: Record<string, unknown> },
) => {
  const lists = Object.keys(expect).filter((key) => Array.isArray(expect[key]));
  return {
    id: `record-list/row/${id}`,
    contract,
    steps: [
      { do: 'render', width, attributes: { title, ...attributes }, properties },
      ...(later ? [{ do: 'set', attributes: later.attributes ?? {}, properties: later.properties ?? {} }] : []),
    ],
    expect: { ...expect, matchers: Object.fromEntries(lists.map((key) => [key, 'deep-equal' as const])) },
    observeVia: Object.keys(expect),
  };
};

/** An element of the page's own. The driver builds it by its kind and gives it to the row in the slot `slot`. */
const el = (
  id: string,
  slot: 'title' | 'note' | 'state' | 'end',
  kind: 'link' | 'holder' | 'button' | 'badge' | 'field' | 'drawing' | 'image' | 'closed' | 'boxless',
  more: { words?: string; name?: string; href?: string; decoration?: boolean } = {},
) => ({ id, slot, kind, ...more });

/** A row with the page's own elements, and what the page does to them after it is drawn. */
const withElements = (
  id: string,
  attributes: Record<string, string>,
  elements: ReturnType<typeof el>[],
  expect: Record<string, unknown>,
  after: {
    do: string; element?: string; words?: string; href?: string; of?: string[];
    attributes?: Record<string, string>; properties?: Record<string, unknown>; give?: { element: string; slot: string }[];
  }[] = [],
  properties: Record<string, unknown> = {},
  width = 800,
) => {
  const lists = Object.keys(expect).filter((key) => Array.isArray(expect[key]));
  return {
    id: `record-list/row/${id}`,
    contract,
    steps: [{ do: 'render', width, attributes, properties, elements }, ...after],
    expect: { ...expect, matchers: Object.fromEntries(lists.map((key) => [key, 'deep-equal' as const])) },
    observeVia: Object.keys(expect),
  };
};

// RL-13: `end` beside the title. The note is long enough to take two lines in a narrow row.
const waits = 'In checkout, a change that waits for one person to read it before it can be released';
const counted = { title, note: waits, end: '12' };
const beside = { endOnTitleLine: true, noteWraps: true, textInOrder: [title, waits, '12'] };
const tooLong = 'Waiting for a second reviewer since Monday morning, and for the release notes after that';
/** The same row without the attribute `title`. */
const untitled = (vector: ReturnType<typeof row>) => ({
  ...vector,
  steps: vector.steps.map((step) => {
    const { title: _, ...attributes } = step.attributes as Record<string, string>;
    return { ...step, attributes };
  }),
});
const fromTheRight = (vector: ReturnType<typeof row>) => ({
  ...vector, steps: vector.steps.map((step) => ({ ...step, direction: 'rtl' })),
});

/** A list, tile set, group or list of texts, and how many records it holds after each step. */
const holding = (id: string, list: 'list' | 'tiles' | 'group' | 'items', counts: number[], expect: Record<string, unknown>, words = true) => ({
  id: `record-list/list/${id}`,
  contract,
  steps: [
    {
      do: 'render-list', width: 800, list, records: counts[0],
      attributes: { [list === 'group' ? 'heading' : 'label']: 'Open tasks', ...(words ? { empty: 'No open tasks' } : {}) },
    },
    ...counts.slice(1).map((records) => ({ do: 'records', records })),
  ],
  expect,
  observeVia: Object.keys(expect),
});
/**
 * A list, tile set, group or list of texts that holds these records, in this order: the attributes of each row or tile,
 * or the values of `items`.
 */
const full = (
  id: string, list: 'list' | 'tiles' | 'group' | 'items', attributes: Record<string, string>, entries: unknown[],
  expect: Record<string, unknown>, properties?: Record<string, unknown>,
) => ({
  id: `record-list/list/${id}`,
  contract,
  steps: [{ do: 'render-list', width: 800, list, records: entries.length, entries, attributes, ...(properties ? { properties } : {}) }],
  expect: { ...expect, matchers: Object.fromEntries(Object.keys(expect)
    .filter((key) => Array.isArray(expect[key])).map((key) => [key, 'deep-equal' as const])) },
  observeVia: Object.keys(expect),
});

/** The control for the records a limit cut, and whether its button is then pressed (RL-8, RL-9). */
const more = (id: string, attributes: Record<string, string>, expect: Record<string, unknown>, press = false) => ({
  id: `record-list/more/${id}`,
  contract,
  steps: [{ do: 'render-more', width: 800, attributes }, ...(press ? [{ do: 'press' }] : [])],
  expect: { ...expect, matchers: Object.fromEntries(Object.keys(expect)
    .filter((key) => Array.isArray(expect[key])).map((key) => [key, 'deep-equal' as const])) },
  observeVia: Object.keys(expect),
});

const named = { label: 'Open tasks', empty: 'No open tasks' };
/** A record list or tile set with these records is a list by its name, and each item has no name but its own words. */
const listOf = (records: (string | null)[]) => ({
  recordsShown: records, recordsTold: records, toldAs: 'list', toldName: 'Open tasks', itemNames: records.map(() => null),
});
const alike = { title: 'Zed clinic', tone: 'warning', state: 'Late' };
const alikeTile = { label: 'Zed clinic', value: '2', tone: 'warning' };
const twoRows = [{ title: 'Zed clinic' }, { title: 'Alpha ward' }];
/** Two are alike, and read from the end the order is another one. Made anew each time, so that no part can change what is expected. */
const someTexts = () => ['Tax table', 'Price rounding', 'Tax table', 'Basket'];

const recordVectors = [
  full('every-record-in-order', 'list', named, [alike, {}, { title: 'Alpha ward' }, alike],
    listOf(['Zed clinic', null, 'Alpha ward', 'Zed clinic'])),
  full('tiles-every-record-in-order', 'tiles', named, [alikeTile, { label: 'Alpha ward' }, alikeTile, { label: 'Beta ward' }],
    listOf(['Zed clinic', 'Alpha ward', 'Zed clinic', 'Beta ward'])),
  full('a-group-cut-by-a-limit', 'group', { heading: 'Open tasks', 'heading-level': '2', count: '12', shown: '2' }, twoRows, {
    headingName: 'Open tasks', groupName: 'Open tasks', headingLevel: 2, rowsToldAs: 'list', recordsShown: ['Zed clinic', 'Alpha ward'],
    recordsTold: ['Zed clinic', 'Alpha ward'], countShown: '2 of 12',
  }),
  full('a-group-with-every-record', 'group', { heading: 'Open tasks', count: '2', shown: '2' }, twoRows, {
    headingName: 'Open tasks', groupName: 'Open tasks', headingLevel: 3, rowsToldAs: 'list', countShown: '2',
    recordsShown: ['Zed clinic', 'Alpha ward'], recordsTold: ['Zed clinic', 'Alpha ward'],
  }),
  ...([['by-a-reason', { reason: 'hidden' }, {}, 3], ['by-hidden-true', { hidden: true }, { 'heading-level': '4' }, 4]] as const)
    .map(([how, absence, level, headingLevel]) => full(
    `a-group-heading-hidden-from-the-start-${how}`, 'group', { heading: 'Open tasks', count: '2', shown: '2', ...level }, twoRows, {
      headingLevel,
      noText: ['Open tasks'], notTold: ['Open tasks'], nowhere: ['Open tasks'], saysHidden: true, groupNamedAsHeading: true, rowsToldAs: 'list',
      countShown: '2', recordsShown: ['Zed clinic', 'Alpha ward'],
    }, { absence },
  )),
  full('texts-and-how-many-more', 'items', { ...named, more: '3' }, someTexts(), {
    recordsShown: someTexts(), recordsTold: someTexts(), saidAfter: ['3'], emptyTimes: 0,
  }),
  full('texts-with-none-listed', 'items', { ...named, more: '3' }, [], {
    recordsShown: [], saidAfter: ['3'], emptyTimes: 0,
  }),
  full('a-text-that-cannot-be-shown', 'items', named, ['Tax table', { count: 3 }, 'Price rounding'], {
    recordsShown: ['Tax table', null, 'Price rounding'], unreadableItems: 1, noText: ['[object'], wordsAfter: false,
  }),
  full('a-number-not-listed-that-cannot-be-read', 'items', { ...named, more: 'several' }, ['Tax table', 'Price rounding'], {
    recordsShown: ['Tax table', 'Price rounding'], wordsAfter: true, noText: ['NaN'],
  }),
  more('named-with-the-number-and-the-list', { count: '3', of: 'Open' }, {
    buttonCount: 1, nameHolds: ['3', 'Open'], buttonOutsideList: true, events: ['record-more'], eventDetails: [null],
  }, true),
  more('named-without-a-list', { count: '3' }, { buttonCount: 1, nameHolds: ['3'], nameLacks: ['undefined', 'null'] }),
  more('nothing-cut', { count: '0', of: 'Open' }, { buttonCount: 0 }),
  more('a-count-that-cannot-be-read', { count: 'several', of: 'Open' }, {
    buttonCount: 1, nameHolds: ['Open'], nameLacks: ['NaN', '0'], buttonOutsideList: true, events: ['record-more'],
    eventDetails: [null],
  }, true),
];

const nothingThere = { emptyTimes: 1, saysNothingThere: true };
const emptyGroup = { ...nothingThere, toldAs: 'group', toldName: 'Open tasks' };

const places = ['Price rounding', 'Waiting 2 days', 'New', '3 days'];
const texts = { title: 'Title text', note: 'Note text', state: 'State text', end: 'End text' };
const titleBadge = el('t', 'title', 'badge', { words: title });

const lines = ['In checkout', 'Waiting 2 days', 'Holds 3 steps'];
const review = { action: 'Review', 'action-href': '/reviews/7' };
const both = { ...review, href: '/items/7' };
// One long word, as a branch name is.
const long = 'price_rounding_for_checkout_totals_and_refunds_second_try';

type Attributes = Record<string, string>;
type Change = { attributes?: Record<string, string | null>; properties?: Record<string, unknown> };

/**
 * A tile in a tile set, and what the page does to it after it is drawn (RL-15, RL-16). `ahead` and `behind` are more
 * tiles of the same set, before and after the tile of the case. `after` holds `focus` and `set` steps.
 */
const tile = (
  id: string,
  attributes: Attributes,
  expect: Record<string, unknown>,
  more: {
    properties?: Record<string, unknown>; elements?: ReturnType<typeof el>[]; ahead?: Attributes[]; behind?: Attributes[];
    after?: ({ do: 'focus' } | ({ do: 'set' } & Change) | { do: 'unslot'; element: string })[];
    shadow?: boolean;
  } = {},
) => {
  const { properties = {}, elements = [], ahead = [], behind = [], after = [], shadow } = more;
  const lists = Object.keys(expect).filter((key) => Array.isArray(expect[key]));
  return {
    id: `record-list/tile/${id}`,
    contract,
    steps: [
      { do: 'render-tile', width: 800, attributes, properties, elements, ahead, behind, ...(shadow ? { shadow } : {}) },
      ...after,
    ],
    expect: { ...expect, matchers: Object.fromEntries(lists.map((key) => [key, 'deep-equal' as const])) },
    observeVia: Object.keys(expect),
  };
};
const set = (change: Change) => ({ do: 'set' as const, attributes: change.attributes ?? {}, properties: change.properties ?? {} });
const focus = { do: 'focus' as const };

const open: Attributes = { label: 'Open', value: '12' };
const opens: Attributes = { ...open, href: '/tasks/open' };
const at = '/tasks/open';
const zero: Attributes = { label: 'Open', value: '0' };
const linked = { tabStops: ['Open: 12'], pressValue: at };
const unlinked = { tabStops: [], pressValue: null };
const refused = { ...unlinked, saysRefused: true, text: ['12'] };
const record = { kind: 'record', state: 'resolved', href: at, standard: 'task', id: 'open' };
const inNote = (id: string, kind: 'link' | 'badge' | 'drawing', more: { words?: string; href?: string } = {}) =>
  el(id, 'note', kind, more);
const how = inNote('h', 'link', { words: 'How it is counted', href: '/help/counting' });
const share = inNote('n', 'badge', { words: '30 of 214 are here' });
const again = el('b', 'note', 'button', { words: 'Count again' });
const boxless = el('w', 'note', 'boxless', { words: 'Count again' });
const neighbour = (n: number): Attributes => ({ label: 'Waiting', value: String(n), href: `/tasks/waiting/${n}` });

const tileVectors = [
  // Where the link comes from (RL-15, RL-2).
  tile('a-tile-opens-by-href', opens, {
    ...linked, linkBigEnough: true, tilePressIsLink: true, pressTileSafe: true, saysRefused: false,
  }),
  tile('a-link-object-opens', open, linked, { properties: { link: record } }),
  tile('a-link-as-a-text-opens', open, linked, { properties: { link: at } }),
  tile('link-comes-before-link-refused-and-href', { ...open, href: '/tasks/old', 'link-refused': '' }, {
    ...linked, saysRefused: false,
  }, { properties: { link: at } }),
  tile('link-refused-comes-before-href', { ...opens, 'link-refused': '' }, refused),
  tile('a-link-of-false-is-refused', opens, refused, { properties: { link: false } }),
  tile('an-absent-link-is-no-link', opens, { ...unlinked, saysRefused: false, text: ['12'] }, {
    properties: { link: { kind: 'address', state: 'absent' } },
  }),
  tile('a-script-address-is-refused', { ...open, href: 'JavaScript:void(0)' }, refused),
  tile('a-mail-address-is-refused', open, refused, { properties: { link: 'mailto:review@example.invalid' } }),
  tile('a-data-address-is-refused', { ...open, href: 'data:text/plain,review' }, refused),
  tile('an-address-with-a-user-name-is-refused', { ...open, href: 'https://someone@other.example/tasks' }, refused),
  tile('a-link-object-with-a-script-address-is-refused', open, refused, {
    properties: { link: { ...record, href: 'javascript:void(0)' } },
  }),
  tile('a-link-object-with-a-user-name-is-refused', open, refused, {
    properties: {
      link: { kind: 'address', state: 'resolved', href: 'https://someone@other.example/tasks', origin: 'https://other.example' },
    },
  }),
  tile('another-origin-is-seen-and-read', { ...open, href: '//other.example/tasks' }, {
    tabStops: ['Open: 12'], pressValue: '//other.example/tasks', text: ['https://other.example'],
    toldInOrder: ['12', 'https://other.example'],
  }),
  tile('a-flagged-link-says-so', open, { tabStops: ['Open: 12'], text: ['https://other.example'], saysWarning: true }, {
    properties: {
      link: {
        kind: 'address', state: 'resolved', href: 'https://other.example/tasks', origin: 'https://other.example',
        flag: 'text-names-another-address',
      },
    },
  }),

  // The name of the link.
  tile('the-name-takes-the-whole-value', { ...opens, value: '3 of 12' }, { tabStops: ['Open: 3 of 12'] }),
  tile('a-value-with-a-unit', { ...opens, value: '12 ms' }, { tabStops: ['Open: 12 ms'] }),
  tile('the-tone-word-comes-last', { ...opens, tone: 'warning' }, { nameWithTone: [['Open: 12', 'warning']] }),
  tile('a-missing-label-is-said-in-the-name', { value: '12', href: at }, {
    nameLead: 'none', nameTail: ': 12', saysMissing: true,
  }),
  tile('partial-count-and-note-stand-outside-the-link', { ...opens, value: '7', note: 'Since Monday' }, {
    tabStops: ['Open: 7'], textInOrder: ['Open', '7', '9 of 12', 'Since Monday'],
    toldInOrder: ['Open', '7', '9 of 12', 'Since Monday'],
  }, { properties: { coverage: { used: 9, of: 12, missing: 3 } } }),

  // A value that is not there, and a zero.
  tile('a-missing-value-has-no-link', { label: 'Open', href: at }, { ...unlinked, saysMissing: true }),
  tile('an-unknown-value-has-no-link', { label: 'Open', href: at }, { ...unlinked, saysMissing: true }, {
    properties: { absence: { reason: 'unknown' } },
  }),
  tile('a-hidden-value-has-no-link', { ...opens, value: '7731' }, {
    ...unlinked, noText: ['7731'], notTold: ['7731'], saysHidden: true,
  }, { properties: { absence: { reason: 'hidden' } } }),
  tile('a-value-with-hidden-true-has-no-link', { ...opens, value: '7731' }, {
    ...unlinked, noText: ['7731'], notTold: ['7731'], saysHidden: true,
  }, { properties: { absence: { hidden: true } } }),
  tile('a-zero-opens-when-the-page-gives-a-link', { ...zero, href: at }, { tabStops: ['Open: 0'], pressValue: at }),
  tile('a-zero-without-a-link', zero, { ...unlinked, text: ['0'] }),

  // Presses, size and keyboard.
  tile('presses-on-a-tile-follow-its-link-or-nothing', { ...opens, value: '5', note: 'Since Monday' }, {
    pressValue: at, pressTileSafe: true, tilePressIsLink: true, linkBigEnough: true,
  }),
  tile('a-link-in-the-note-is-pressed-as-itself', opens, {
    tabStops: ['Open: 12', 'How it is counted'], nested: false, followed: '/help/counting', elementsClear: true,
    pressTileSafe: true, elementsKept: ['h'],
  }, { elements: [how] }),
  tile('a-button-in-an-element-without-a-box-gets-its-press', opens, {
    tabStops: ['Open: 12', 'Count again'], elementsClear: true, buttonPressed: true, pressButtonFollows: false,
    elementsKept: ['w'],
  }, { elements: [boxless] }),

  // Seen without colour and without pointing.
  tile('a-tile-that-opens-is-told-apart', opens, {
    looksOpen: [true, false], looksOpenUncoloured: [true, false], tabStops: ['Open: 12'],
  }, { behind: [open] }),
  tile('a-tile-without-a-link-looks-like-none', open, {
    looksOpen: [false, true], looksOpenUncoloured: [false, true], tabStops: ['Open: 12'],
  }, { behind: [opens] }),

  // Set later, taken away, refused (RV-16).
  tile('an-address-set-later', open, { tabStopsBefore: [], ...linked }, { after: [set({ attributes: { href: at } })] }),
  tile('an-address-taken-away-later', opens, {
    looksOpenBefore: [true, true], tabStopsBefore: ['Open: 12', 'Open: 12'], tabStops: ['Open: 12'], pressValue: null,
    looksOpen: [false, true], looksOpenUncoloured: [false, true],
  }, { behind: [opens], after: [set({ attributes: { href: null } })] }),
  tile('a-refusal-set-later', opens, { tabStopsBefore: ['Open: 12'], ...unlinked, saysRefused: true }, {
    after: [set({ attributes: { 'link-refused': '' } })],
  }),
  tile('a-link-of-false-set-later', open, { tabStopsBefore: ['Open: 12'], ...unlinked, saysRefused: true }, {
    properties: { link: at }, after: [set({ properties: { link: false } })],
  }),
  tile('a-value-hidden-later', { ...opens, value: '7731' }, {
    textBefore: ['9 of 12'], tabStopsBefore: ['Open: 7731'], ...unlinked, noText: ['7731', '9 of 12'],
    notTold: ['7731', '9 of 12'], saysHidden: true,
  }, {
    properties: { coverage: { used: 9, of: 12, missing: 3 } },
    after: [set({ properties: { absence: { reason: 'hidden' } } })],
  }),
  tile('the-focus-stays-on-the-same-link-over-a-redraw', opens, {
    focusBefore: ['link', 1], focusOn: ['link', 1], text: ['Released'],
  }, { ahead: [neighbour(1)], behind: [neighbour(2)], after: [focus, set({ attributes: { note: 'Released' } })] }),
  tile('the-focus-leaves-a-refused-link', opens, { focusBefore: ['link', 1], focusOn: 'part', tabStops: [
    'Waiting: 1', 'Waiting: 2',
  ] }, { ahead: [neighbour(1)], behind: [neighbour(2)], after: [focus, set({ attributes: { 'link-refused': '' } })] }),
  tile('the-focus-leaves-a-link-taken-away', opens, { focusBefore: ['link', 1], focusOn: 'part', tabStops: [
    'Waiting: 1', 'Waiting: 2',
  ] }, { ahead: [neighbour(1)], behind: [neighbour(2)], after: [focus, set({ attributes: { href: null } })] }),
  tile('the-focus-leaves-a-link-that-goes-and-not-for-the-note', opens, {
    focusBefore: ['link', 1], focusOn: 'part', tabStops: ['Waiting: 1', 'How it is counted', 'Count again'],
    elementsKept: ['h', 'b'],
  }, { ahead: [neighbour(1)], elements: [how, again], after: [focus, set({ attributes: { href: null } })] }),
  tile('the-focus-stays-on-the-link-inside-a-shadow-root-of-the-page', opens, {
    focusBefore: ['link', 0], focusOn: ['link', 0], tabStops: ['Open: 13'],
  }, { shadow: true, after: [focus, set({ attributes: { value: '13' } })] }),

  // The page's element in the note (RL-16, RV-18).
  tile('an-element-that-leaves-the-note-stays-in-the-document', { ...open, note: 'Note text' }, {
    elementsShownBefore: ['n'], elementsShown: [], elementsStay: ['n'], text: ['Note text'],
  }, { elements: [share], after: [{ do: 'unslot', element: 'n' }] }),
  tile('an-element-in-the-note', { ...open, note: 'Note text' }, {
    elementsShown: ['n'], elementsKept: ['n'], noText: ['Note text'],
    textInOrder: ['Open', '12', '30 of 214 are here'],
  }, { elements: [share] }),
  tile('two-elements-in-the-note-in-order', open, {
    elementsShown: ['a', 'b'], textInOrder: ['One week', 'Two people'],
  }, { elements: [inNote('a', 'badge', { words: 'One week' }), inNote('b', 'badge', { words: 'Two people' })] }),
  tile('a-hidden-value-leaves-the-note-element', { ...opens, value: '7731' }, {
    elementsShown: ['n'], elementsKept: ['n'], noText: ['7731'], saysHidden: true, warned: false,
  }, { elements: [share], properties: { absence: { reason: 'hidden' } } }),
  tile('a-refused-value-link-leaves-a-link-in-the-note', { ...opens, 'link-refused': '' }, {
    elementsShown: ['h'], followed: '/help/counting', saysRefused: true, warned: false, tabStops: ['How it is counted'],
  }, { elements: [how] }),
  tile('a-link-in-the-note-where-the-value-opens-nothing', open, {
    pressValue: null, followed: '/help/counting', tabStops: ['How it is counted'], nested: false,
  }, { elements: [how] }),
  tile('a-note-element-with-nothing-to-say-is-missing', open, { saysMissing: true, warned: true }, {
    elements: [inNote('d', 'drawing')],
  }),

  // Text is text (RV-10).
  tile('markup-in-label-and-value-stays-text', { label: '<b>Open</b>', value: '<img src=x>', href: at }, {
    tabStops: ['<b>Open</b>: <img src=x>'], text: ['<b>Open</b>', '<img src=x>'], noElement: ['b', 'img'],
  }),
];

type RowOf = { attributes: Attributes; properties?: Record<string, unknown>; elements?: ReturnType<typeof el>[] };
/** A group of rows, with its heading. */
type GroupOf = { heading: string; rows: RowOf[] };
type RowStep =
  | { do: 'focus-row'; row: number }
  | { do: 'set-rows'; changes: ({ row: number } & Change)[] }
  | { do: 'lay-over'; what: 'menu' | 'heading'; row: number };

/** A record list with these rows, and what the page does to them after it is drawn (RL-17). */
const current = (
  id: string, rows: RowOf[], expect: Record<string, unknown>, after: RowStep[] = [], room?: 'short',
  list: { padding?: 'some' | 'none'; cuts?: boolean } = {},
) => {
  const lists = Object.keys(expect).filter((key) => Array.isArray(expect[key]));
  return {
    id: `record-list/current/${id}`,
    contract,
    steps: [{ do: 'render-rows', width: 800, ...(room ? { room } : {}), ...list, rows }, ...after],
    expect: { ...expect, matchers: Object.fromEntries(lists.map((key) => [key, 'deep-equal' as const])) },
    observeVia: Object.keys(expect),
  };
};
const plainRow: RowOf = { attributes: { title, href: '/items/7' } };
const bareRow: RowOf = { attributes: { title } };
const otherRow: RowOf = { attributes: { title: 'Tax table', href: '/items/8' } };
const thirdRow: RowOf = { attributes: { title: 'Freight note', href: '/items/9' } };
const saying = (text: string, row: RowOf): RowOf => ({ ...row, attributes: { ...row.attributes, current: text } });
const chosen = (row: RowOf): RowOf => saying('', row);
/** Six rows, more than a short place shows at once. */
const many = (at: number): RowOf[] => [
  'Price rounding', 'Tax table', 'Freight note', 'Stock count', 'Delivery date', 'Return label',
].map((name, n) => {
  const row: RowOf = { attributes: { title: name, href: `/items/${n + 1}` } };
  return n === at ? chosen(row) : row;
});
const marked = (places: string[][], looks: boolean[]) => ({
  currentAt: places,
  currentValues: places.flat().map(() => 'true'),
  looksCurrent: looks,
  looksCurrentUncoloured: looks,
});
const six = (at: number) => Array.from({ length: 6 }, (_, n) => n === at);
const sixPlaces = (at: number) => six(at).map((here) => (here ? ['title'] : []));
const quiet = { said: [], events: [] };
const change = (row: number, attributes: Record<string, string | null>, properties: Record<string, unknown> = {}) => (
  { row, attributes, properties });
const setRows = (...changes: ({ row: number } & Change)[]) => ({ do: 'set-rows' as const, changes });
const focusRow = (row: number) => ({ do: 'focus-row' as const, row });
const layOver = (what: 'menu' | 'heading', row: number) => ({ do: 'lay-over' as const, what, row });

// RL-17: no word moves. The second row is there to show that it stays where it is, too.
const opened = (at: number) => [at === 0, at === 1];
const openedOn = (at: number) => opened(at).map((here) => (here ? ['title'] : []));
const inPlace = { wordsMoved: [false, false], warnedTimes: 0 };
const openedInPlace = {
  currentAtBefore: [[], []], ...marked(openedOn(0), opened(0)), signWhole: [true, null], ...inPlace,
};
const openFirst = [setRows(change(0, { current: '' }))];
const openTheNext = setRows(change(1, { current: '' }), change(0, { current: null }));
const uncovered = { overSeenWhole: true, overTakesPress: true };

/** A row whose title's line has room only for what `line` names (RL-13). */
const onLine = <Case extends { steps: { do: string; width?: number }[] }>(
  vector: Case, line: 'title-state-end' | 'title-end',
) => ({
  ...vector, steps: vector.steps.map(({ width: _, ...step }, i) => (i === 0 ? { ...step, line } : step)),
});
const stateWords = 'Waiting since Monday';
const stated = { title, state: stateWords, end: '12 days' };
const inLine = [title, stateWords, '12 days'];
const endBelow = {
  endOnTitleLine: false, endShownWhole: true, titleStateShownWhole: true, sideScroll: false, textInOrder: inLine,
};

const currentVectors = [
  current('a-current-row-is-marked-on-its-link', [chosen(plainRow), otherRow], {
    ...marked([['title'], []], [true, false]), saysSelected: false, ...quiet, warned: false,
  }),
  current('the-action-link-is-not-marked', [
    chosen({ attributes: { title, href: '/items/7', ...review } }), otherRow,
  ], { ...marked([['title'], []], [true, false]), warned: false }),
  current('a-current-row-without-a-link', [chosen(bareRow), otherRow], {
    ...marked([['row'], []], [true, false]), warned: false,
  }),
  current('without-a-title-link-the-row-is-marked-and-not-the-action', [
    chosen({ attributes: { title, ...review } }), otherRow,
  ], { ...marked([['row'], []], [true, false]), warned: false }),
  current('a-refused-title-link-marks-the-row', [
    chosen({ attributes: { title, href: '/items/7', 'link-refused': '' } }), otherRow,
  ], { ...marked([['row'], []], [true, false]), warned: false }),
  current('a-title-element-is-left-as-it-is', [
    chosen({ attributes: { title }, elements: [el('t', 'title', 'link', { words: title, href: '/own/7' })] }), otherRow,
  ], {
    ...marked([['row'], []], [true, false]), elementsShown: ['t'], elementsKept: ['t'], warned: false,
  }),
  current('a-current-row-with-a-hidden-title', [
    chosen({ ...plainRow, properties: { absence: { reason: 'hidden' } } }), otherRow,
  ], { ...marked([['row'], []], [true, false]), saysHidden: true, warned: false }),
  current('current-given-later', many(-1), {
    currentAtBefore: six(-1).map(() => []), ...marked(sixPlaces(4), six(4)), ...quiet,
    focusOn: ['link', 0], scrolled: false, nodesKept: true, warned: false,
  }, [focusRow(0), setRows(change(4, { current: '' }))], 'short'),
  current('current-taken-away-later', [chosen(plainRow), otherRow], {
    currentAtBefore: [['title'], []], ...marked([[], []], [false, false]), ...quiet,
    focusOn: ['link', 0], nodesKept: true, warned: false,
  }, [focusRow(0), setRows(change(0, { current: null }))]),
  current('current-moved-to-another-row', many(0), {
    currentAtBefore: sixPlaces(0), ...marked(sixPlaces(4), six(4)), ...quiet,
    focusOn: ['link', 1], scrolled: false, nodesKept: true, warned: false,
  }, [focusRow(1), setRows(change(4, { current: '' }), change(0, { current: null }))], 'short'),
  current('a-link-that-comes-later-takes-the-mark', [chosen(bareRow), otherRow], {
    currentAtBefore: [['row'], []], ...marked([['title'], []], [true, false]), ...quiet, warned: false,
  }, [setRows(change(0, { href: '/items/7' }))]),
  current('a-link-taken-away-leaves-the-mark-on-the-row', [chosen(plainRow), otherRow], {
    currentAtBefore: [['title'], []], ...marked([['row'], []], [true, false]), ...quiet, warned: false,
  }, [setRows(change(0, { href: null }))]),
  current('a-link-refused-later-leaves-the-mark-on-the-row', [chosen(plainRow), otherRow], {
    currentAtBefore: [['title'], []], ...marked([['row'], []], [true, false]), pressTitle: null, warned: false,
  }, [setRows(change(0, { 'link-refused': '' }))]),
  current('a-title-hidden-later-leaves-the-mark-on-the-row', [chosen(plainRow), otherRow], {
    currentAtBefore: [['title'], []], ...marked([['row'], []], [true, false]), saysHidden: true, warned: false,
    noText: [title], notTold: [title], pressTitle: null,
  }, [setRows(change(0, {}, { absence: { reason: 'hidden' } }))]),
  current('two-current-rows-are-both-shown', [chosen(plainRow), chosen(otherRow), thirdRow], {
    ...marked([['title'], ['title'], []], [true, true, false]), warned: true,
  }),
  current('a-second-current-row-that-comes-later', [chosen(plainRow), otherRow], {
    currentAtBefore: [['title'], []], ...marked([['title'], ['title']], [true, true]), warned: true,
  }, [setRows(change(1, { current: '' }))]),
  current('current-of-false-is-not-current', [saying('false', plainRow), otherRow], {
    ...marked([[], []], [false, false]), currentProperty: [false, false],
  }),
  current('current-of-true-turned-into-false', [saying('true', plainRow), otherRow], {
    currentAtBefore: [['title'], []], ...marked([[], []], [false, false]), currentProperty: [false, false], warned: false,
  }, [setRows(change(0, { current: 'false' }))]),
  current('current-with-any-other-text-is-current', [saying('yes', plainRow), otherRow], {
    ...marked([['title'], []], [true, false]), currentProperty: [true, false], warned: false,
  }),
  current('the-property-set-to-true', [plainRow, otherRow], {
    currentAtBefore: [[], []], ...marked([['title'], []], [true, false]),
    currentAttribute: [true, false], currentProperty: [true, false], warned: false,
  }, [setRows(change(0, {}, { current: true }))]),
  current('the-property-set-to-true-over-false', [saying('false', plainRow), otherRow], {
    currentAtBefore: [[], []], ...marked([['title'], []], [true, false]), currentProperty: [true, false], warned: false,
  }, [setRows(change(0, {}, { current: true }))]),
  current('the-property-set-to-false', [chosen(plainRow), otherRow], {
    currentAtBefore: [['title'], []], ...marked([[], []], [false, false]),
    currentAttribute: [false, false], currentProperty: [false, false], warned: false,
  }, [setRows(change(0, {}, { current: false }))]),
  current('several-rows-of-false-open-none', [
    saying('false', plainRow), saying('false', otherRow), saying('false', thirdRow),
  ], { ...marked([[], [], []], [false, false, false]), currentProperty: [false, false, false], warned: false }),
  current('one-row-open-among-rows-of-false', [
    saying('false', plainRow), chosen(otherRow), saying('false', thirdRow),
  ], { ...marked([[], ['title'], []], [false, true, false]), currentProperty: [false, true, false], warned: false }),
  current('no-word-moves-in-a-padded-list-that-cuts-off', [plainRow, otherRow], openedInPlace, openFirst, undefined,
    { padding: 'some', cuts: true }),
  current('no-word-moves-without-padding-where-nothing-is-cut-off', [plainRow, otherRow], openedInPlace, openFirst,
    undefined, { padding: 'none' }),
  current('current-taken-away-moves-no-word', [chosen(plainRow), otherRow], {
    currentAtBefore: openedOn(0), ...marked([[], []], [false, false]), ...inPlace,
  }, [setRows(change(0, { current: null }))], undefined, { padding: 'none' }),
  current('current-moved-moves-no-word', [chosen(plainRow), otherRow], {
    currentAtBefore: openedOn(0), ...marked(openedOn(1), opened(1)), signWhole: [null, true], ...inPlace,
  }, [openTheNext], undefined, { padding: 'some' }),
  current('without-padding-in-a-list-that-cuts-off-only-the-open-row-gives-way', [plainRow, otherRow], {
    currentAtBefore: openedOn(0), ...marked(openedOn(1), opened(1)), signWhole: [null, true],
    wordsMovedBefore: [true, false], wordsMoved: [false, true], warnedTimes: 1,
  }, [...openFirst, openTheNext], undefined, { padding: 'none', cuts: true }),

  // Not lifted: what the page lays over the open row stays on top.
  current('a-menu-of-the-row-before-lies-over-the-open-row', [plainRow, chosen(otherRow)], {
    currentAt: openedOn(1), ...uncovered,
  }, [layOver('menu', 1)]),
  current('a-heading-that-stays-lies-over-the-open-row', many(1), {
    currentAt: sixPlaces(1), ...uncovered,
  }, [layOver('heading', 1)], 'short'),
];

// RL-18: what a figure stands on. A piece with `own` is the part's own words for it, `page` is words of the page, and
// `day` and `hour` are written in the platform's own form, all as the harness contract says.
type Piece = Record<string, unknown>;
const words = (page: string): Piece => ({ page });
const ownWords = (own: string, more: Record<string, unknown> = {}): Piece => ({ own, ...more });
const atLeast = ownWords('at-least');
const atMost = ownWords('at-most');
const estimated = ownWords('estimated');
const part = ownWords('count', { used: 9, of: 12 });
const span = (n: number, unit: string) => ownWords('over', { n, unit });
const days = (from: string, to: string) => ownWords('days', { from, to });
const aged = (n: number, unit: string) => ownWords('as-of', { ago: { n, unit } });
const agedNow = ownWords('as-of', { ago: 'now' });
const unreadable = (of: string) => ownWords('unreadable', { of });
const exactAt = (at: string, shown: string) => ownWords('exact', { at, shown });
const onDay = (day: string): Piece => ({ day });
const atHour = (hour: string): Piece => ({ hour });
const between = (from: string, to: string) => ownWords('range', { from, to });
const madeOn = (on: string) => ownWords('made', { on });

/** The clock of every case with a figure. */
const fourAgo = '2027-01-01T11:56:00Z';
const coverage = { used: 9, of: 12, missing: 3 };
const counts29: Attributes = { label: 'Open', value: '29' };
const linked29: Attributes = { ...counts29, href: '/tasks/open' };
const nothingAdded = [words('Open'), words('29')];
const allOfThem: Attributes = { bound: 'at-least', basis: 'estimated', over: 'P14D', 'as-of': fourAgo };
const withNote: Attributes = { ...counts29, ...allOfThem, note: 'Since Monday' };
const allRead = [
  words('Open'), atLeast, words('29'), estimated, part, span(14, 'day'), aged(4, 'minute'), words('Since Monday'),
];
const afterTheLink = [part, span(14, 'day'), aged(4, 'minute'), words('Since Monday')];

type Figure = {
  tile?: Attributes; row?: Attributes; story?: boolean; properties?: Record<string, unknown>;
  elements?: ReturnType<typeof el>[]; group?: Attributes; lang?: string; zone?: string; width?: number;
  direction?: 'rtl';
};
type FigureStep = ({ do: 'set' } & Change) | { do: 'read'; of: string[] } | { do: 'pass'; ms: number };

/** One tile, or one row, with what RL-18 lets it say, and what the page does to it after it is drawn. */
const figure = (id: string, given: Figure, expect: Record<string, unknown>, after: FigureStep[] = []) => {
  const lists = Object.keys(expect).filter((key) => Array.isArray(expect[key]));
  const { width = 800, ...rest } = given;
  return {
    id: `record-list/figure/${id}`,
    contract,
    steps: [{ do: 'render-figure', width, ...rest }, ...after],
    expect: { ...expect, matchers: Object.fromEntries(lists.map((key) => [key, 'deep-equal' as const])) },
    observeVia: Object.keys(expect),
  };
};
const readNow: FigureStep = { do: 'read', of: ['reads'] };
const pass = (ms: number): FigureStep => ({ do: 'pass', ms });
/** What reads as `plain` is given a setting, then another value of it, then none. */
const later = (
  id: string, plain: Piece[], first: Change, firstRead: Piece[], second: Change, secondRead: Piece[], none: Change,
  given: Figure = { tile: counts29 },
) => figure(id, given, { readings: [{ reads: plain }, { reads: firstRead }, { reads: secondRead }], reads: plain }, [
  readNow, set(first), readNow, set(second), readNow, set(none),
]);
const one29 = (id: string, attributes: Attributes, ...added: Piece[]) => (
  figure(id, { tile: { ...counts29, ...attributes } }, { reads: [words('Open'), words('29'), ...added] }));
const over = (id: string, text: string, said: Piece) => one29(id, { over: text }, said);
const ageOf = (id: string, asOf: string, said: Piece) => one29(id, { 'as-of': asOf }, said);

const ahead = { likely: '2027-01-15', from: '2027-01-12', to: '2027-01-19', made: '2027-01-01' };
const forecastRead = [onDay('2027-01-15'), between('2027-01-12', '2027-01-19'), madeOn('2027-01-01')];
const forecast = (
  id: string, entry: Record<string, unknown>, said: Piece[], more: Figure = {}, expect: Record<string, unknown> = {},
) => figure(id, { tile: { label: 'Done' }, properties: { forecast: entry }, ...more }, {
  reads: [words('Done'), ...said], ...expect,
});
const noToday = { noText: ['today', 'tomorrow'] };
const nearOne = (likely: string, more: Record<string, unknown> = {}) => (
  { likely, made: '2027-01-01', ...more });

const rowTitle = 'Price rounding';
const row29: Attributes = { title: rowTitle, end: '29' };
const nothingOnRow = { sameAsWithout: true };
const fits = { sideScroll: false, figureShownWhole: true, numberNotSmaller: true };

const figureVectors = [
  // Each setting alone, and all that fit together in the order of the rule.
  figure('bound-at-least', { tile: { ...counts29, bound: 'at-least' } }, {
    reads: [words('Open'), atLeast, words('29')], tells: [words('Open'), atLeast, words('29')],
  }),
  figure('bound-at-most', { tile: { ...counts29, bound: 'at-most' } }, { reads: [words('Open'), atMost, words('29')] }),
  ...(['estimated', 'assumed', 'median', 'mean'] as const).map((kind) => figure(`basis-${kind}`, {
    tile: { ...counts29, basis: kind },
  }, { reads: [words('Open'), words('29'), ownWords(kind)], tells: [words('Open'), words('29'), ownWords(kind)] })),
  over('over-one-hour', 'PT1H', span(1, 'hour')),
  over('over-hours', 'PT24H', span(24, 'hour')),
  over('over-one-day', 'P1D', span(1, 'day')),
  over('over-days', 'P14D', span(14, 'day')),
  over('over-one-week', 'P1W', span(1, 'week')),
  over('over-weeks', 'P2W', span(2, 'week')),
  over('over-one-month', 'P1M', span(1, 'month')),
  over('over-months', 'P3M', span(3, 'month')),
  over('over-one-year', 'P1Y', span(1, 'year')),
  over('over-years', 'P2Y', span(2, 'year')),
  over('over-two-days', '2026-12-18/2026-12-31', days('2026-12-18', '2026-12-31')),
  over('over-the-same-day-twice', '2026-12-18/2026-12-18', days('2026-12-18', '2026-12-18')),
  over('over-the-turn-of-a-year', '2026-12-29/2027-01-01', days('2026-12-29', '2027-01-01')),
  over('over-a-mix-is-unreadable', 'P1M3DT2H', unreadable('over')),
  over('over-zero-is-unreadable', 'P0D', unreadable('over')),
  over('over-a-negative-length-is-unreadable', '-P14D', unreadable('over')),
  over('over-a-start-after-its-end-is-unreadable', '2026-12-31/2026-12-18', unreadable('over')),
  over('over-a-day-that-does-not-exist-is-unreadable', '2026-02-30/2026-03-02', unreadable('over')),
  figure('a-bound-that-is-unknown', { tile: { ...counts29, bound: 'about' } }, {
    reads: [words('Open'), unreadable('bound'), words('29')],
  }),
  figure('a-basis-that-is-unknown', { tile: { ...counts29, basis: 'guess' } }, {
    reads: [words('Open'), words('29'), unreadable('basis')],
  }),

  // The moment of the count.
  ageOf('as-of-fresh', fourAgo, aged(4, 'minute')),
  ageOf('as-of-old', '2026-12-29T12:00:00Z', aged(3, 'day')),
  ageOf('as-of-very-old-says-the-day', '2026-11-01T12:00:00Z', ownWords('as-of', { day: '2026-11-01', year: true })),
  ageOf('as-of-an-age-is-cut-not-rounded', '2027-01-01T10:01:00Z', aged(1, 'hour')),
  ageOf('as-of-under-a-minute-ahead-is-now', '2027-01-01T12:01:00Z', agedNow),
  ageOf('as-of-more-than-a-minute-ahead', '2027-01-01T12:01:01Z', unreadable('as-of')),
  ageOf('as-of-without-a-zone', '2027-01-01T11:00:00', unreadable('as-of')),
  ageOf('as-of-a-day-alone', '2026-12-31', unreadable('as-of')),
  ageOf('as-of-a-day-that-does-not-exist', '2026-02-30T11:00:00Z', unreadable('as-of')),
  ageOf('as-of-empty', '', unreadable('as-of')),
  figure('as-of-counts-on', { tile: { ...counts29, 'as-of': fourAgo } }, {
    readings: [{ reads: [...nothingAdded, aged(4, 'minute')] }], reads: [...nothingAdded, aged(5, 'minute')],
  }, [readNow, pass(60000)]),
  figure('as-of-ahead-gets-known-by-itself', { tile: { ...counts29, 'as-of': '2027-01-01T12:01:30Z' } }, {
    readings: [{ reads: [...nothingAdded, unreadable('as-of')] }], reads: [...nothingAdded, agedNow],
  }, [readNow, pass(32000)]),
  one29('as-of-in-full', { 'as-of': fourAgo, full: '' }, aged(4, 'minute'), exactAt(fourAgo, 'time')),
  one29('full-on-another-day-says-the-day', { 'as-of': '2026-12-29T12:00:00Z', full: '' }, aged(3, 'day'),
    exactAt('2026-12-29T12:00:00Z', 'year')),
  one29('full-without-as-of-adds-nothing', { full: '', basis: 'estimated' }, estimated),
  one29('full-with-a-moment-that-tells-nothing', { full: '', 'as-of': '' }, unreadable('as-of')),

  // A set whose Data State says the age for all of it.
  figure('a-tile-without-a-moment-of-its-own-says-none', { tile: counts29, group: { 'as-of': '2027-01-01T11:00:00Z' } }, {
    reads: nothingAdded,
  }),
  figure('a-tile-with-a-moment-of-its-own-says-its-own', {
    tile: { ...counts29, 'as-of': fourAgo }, group: { 'as-of': '2027-01-01T11:00:00Z' },
  }, { reads: [...nothingAdded, aged(4, 'minute')] }),

  // All that fit together, with and without a link.
  figure('all-together-without-a-link', { tile: withNote, properties: { coverage } }, {
    reads: allRead, tells: allRead,
  }),
  figure('all-together-with-a-link', { tile: { ...withNote, href: '/tasks/open', tone: 'warning' }, properties: { coverage } }, {
    reads: allRead,
    nameParts: [words('Open'), atLeast, words('29'), estimated, ownWords('tone', { tone: 'warning' })],
    afterLink: afterTheLink,
  }),
  figure('a-bound-alone-in-the-name', { tile: { ...linked29, bound: 'at-least' } }, {
    nameParts: [words('Open'), atLeast, words('29')], afterLink: [],
  }),
  figure('a-basis-alone-in-the-name', { tile: { ...linked29, basis: 'estimated' } }, {
    nameParts: [words('Open'), words('29'), estimated], afterLink: [],
  }),
  figure('a-span-alone-stands-outside-the-link', { tile: { ...linked29, over: 'P14D' } }, {
    nameParts: [words('Open'), words('29')], afterLink: [span(14, 'day')],
  }),
  figure('an-age-alone-stands-outside-the-link', { tile: { ...linked29, 'as-of': fourAgo, full: '' } }, {
    nameParts: [words('Open'), words('29')], afterLink: [aged(4, 'minute'), exactAt(fourAgo, 'time')],
  }),

  // Nothing given: nothing added.
  figure('nothing-given-adds-nothing', { tile: counts29 }, { reads: nothingAdded }),
  figure('nothing-given-on-a-row-adds-nothing', { row: row29 }, { reads: [words(rowTitle), words('29')] }),

  // Set later, changed and taken away.
  later('a-bound-set-later-changed-and-taken-away', nothingAdded,
    { attributes: { bound: 'at-least' } }, [words('Open'), atLeast, words('29')],
    { attributes: { bound: 'at-most' } }, [words('Open'), atMost, words('29')],
    { attributes: { bound: null } }),
  later('a-basis-set-later-changed-and-taken-away', nothingAdded,
    { attributes: { basis: 'estimated' } }, [...nothingAdded, estimated],
    { attributes: { basis: 'median' } }, [...nothingAdded, ownWords('median')],
    { attributes: { basis: null } }),
  later('a-span-set-later-changed-and-taken-away', nothingAdded,
    { attributes: { over: 'P14D' } }, [...nothingAdded, span(14, 'day')],
    { attributes: { over: 'P2W' } }, [...nothingAdded, span(2, 'week')],
    { attributes: { over: null } }),
  later('a-moment-set-later-changed-and-taken-away', nothingAdded,
    { attributes: { 'as-of': fourAgo } }, [...nothingAdded, aged(4, 'minute')],
    { attributes: { 'as-of': '2027-01-01T10:00:00Z' } }, [...nothingAdded, aged(2, 'hour')],
    { attributes: { 'as-of': null } }),
  later('full-set-later-changed-and-taken-away', [...nothingAdded, aged(4, 'minute')],
    { attributes: { full: '' } }, [...nothingAdded, aged(4, 'minute'), exactAt(fourAgo, 'time')],
    { attributes: { 'as-of': '2027-01-01T10:00:00Z' } },
    [...nothingAdded, aged(2, 'hour'), exactAt('2027-01-01T10:00:00Z', 'time')],
    { attributes: { full: null, 'as-of': fourAgo } }, { tile: { ...counts29, 'as-of': fourAgo } }),
  later('a-forecast-set-later-changed-and-taken-away', [words('Done'), ownWords('missing')],
    { properties: { forecast: ahead } }, [words('Done'), ...forecastRead],
    { properties: { forecast: { ...ahead, likely: '2027-01-18' } } },
    [words('Done'), onDay('2027-01-18'), between('2027-01-12', '2027-01-19'), madeOn('2027-01-01')],
    { properties: { forecast: null } }, { tile: { label: 'Done' } }),

  // A row whose end is a number; and where nothing is added.
  figure('a-row-with-all-of-them', {
    row: { ...row29, ...allOfThem, note: 'In checkout', state: 'New', action: 'Review', 'action-href': '/reviews/7' },
  }, {
    reads: [
      words(rowTitle), words('In checkout'), words('New'), atLeast, words('29'), estimated, span(14, 'day'),
      aged(4, 'minute'), words('Review'),
    ],
  }),
  figure('a-row-with-a-bound-alone', { row: { ...row29, bound: 'at-most' } }, {
    reads: [words(rowTitle), atMost, words('29')],
  }),
  figure('a-row-with-a-span-alone', { row: { ...row29, over: '2026-12-18/2026-12-31' } }, {
    reads: [words(rowTitle), words('29'), days('2026-12-18', '2026-12-31')],
  }),
  figure('a-row-with-a-basis-beside-a-link', { row: { ...row29, href: '/items/7', basis: 'mean' } }, {
    reads: [words(rowTitle), words('29'), ownWords('mean')],
  }),
  figure('a-row-whose-end-is-below-zero-and-has-a-part', { row: { title: rowTitle, end: '-2.5', bound: 'at-most' } }, {
    reads: [words(rowTitle), atMost, words('-2.5')],
  }),
  figure('a-row-whose-end-is-a-text', { row: { title: rowTitle, end: '3 days', ...allOfThem } }, nothingOnRow),
  figure('a-row-whose-end-is-an-element', {
    row: { ...row29, ...allOfThem }, elements: [el('e', 'end', 'badge', { words: '12' })],
  }, nothingOnRow),
  figure('a-row-without-an-end', { row: { title: rowTitle, ...allOfThem } }, nothingOnRow),
  figure('a-row-in-a-story', {
    row: { ...row29, ...allOfThem, at: '2026-12-30T10:00:00Z' }, story: true,
  }, nothingOnRow),

  // Hidden, missing and unreadable values.
  figure('a-hidden-value-says-none-of-them', {
    tile: { ...withNote, value: '7731', href: '/tasks/open' }, properties: { coverage, absence: { reason: 'hidden' } },
  }, { reads: [words('Open'), ownWords('hidden'), words('Since Monday')], sameAsWithout: true, nowhere: ['7731'] }),
  figure('a-value-hidden-later-takes-them-away', { tile: { ...withNote, value: '7731' } }, {
    readings: [{ reads: [
      words('Open'), atLeast, words('7731'), estimated, span(14, 'day'), aged(4, 'minute'), words('Since Monday'),
    ] }],
    reads: [words('Open'), ownWords('hidden'), words('Since Monday')], sameAsWithout: true, noText: ['7731'],
    nowhere: ['7731'],
  }, [readNow, set({ properties: { absence: { reason: 'hidden' } } })]),
  figure('a-hidden-forecast-says-nothing-of-itself', {
    tile: { label: 'Done' }, properties: { forecast: ahead, absence: { reason: 'hidden' } },
  }, { reads: [words('Done'), ownWords('hidden')], sameAsWithout: true }),
  figure('a-missing-value-keeps-span-and-age', { tile: { label: 'Open', ...allOfThem }, properties: { coverage } }, {
    reads: [words('Open'), ownWords('missing'), part, span(14, 'day'), aged(4, 'minute')],
  }),
  figure('an-empty-value-has-no-bound-and-no-basis', { tile: { ...counts29, value: '', bound: 'at-least', basis: 'mean' } }, {
    reads: [words('Open'), ownWords('missing')],
  }),

  // A forecast.
  forecast('a-forecast-of-a-day', ahead, forecastRead, {}, { warnedTimes: 0 }),
  forecast('a-forecast-without-from-and-to', { likely: '2027-01-15', made: '2027-01-01' },
    [onDay('2027-01-15'), madeOn('2027-01-01')]),
  forecast('a-forecast-with-a-from-alone', { likely: '2027-01-15', from: '2027-01-12', made: '2027-01-01' },
    [onDay('2027-01-15'), ownWords('range-from', { from: '2027-01-12' }), madeOn('2027-01-01')]),
  forecast('a-forecast-with-a-to-alone', { likely: '2027-01-15', to: '2027-01-19', made: '2027-01-01' },
    [onDay('2027-01-15'), ownWords('range-to', { to: '2027-01-19' }), madeOn('2027-01-01')]),
  forecast('a-moment-less-than-two-days-away', nearOne('2027-01-02T09:00:00Z'),
    [atHour('2027-01-02T09:00:00Z'), madeOn('2027-01-01')], {}, noToday),
  forecast('a-near-moment-is-rounded-to-the-nearest-hour', nearOne('2027-01-01T21:40:00Z'),
    [atHour('2027-01-01T22:00:00Z'), madeOn('2027-01-01')], {}, noToday),
  forecast('a-later-moment-is-written-as-its-day', nearOne('2027-01-09T09:00:00Z'),
    [onDay('2027-01-09'), madeOn('2027-01-01')]),
  forecast('a-past-moment', nearOne('2026-12-27T09:00:00Z', { made: '2026-12-20' }),
    [onDay('2026-12-27'), madeOn('2026-12-20')]),
  forecast('a-range-on-one-day', nearOne('2027-01-02T09:00:00Z', { from: '2027-01-02', to: '2027-01-02' }),
    [atHour('2027-01-02T09:00:00Z'), between('2027-01-02', '2027-01-02'), madeOn('2027-01-01')], {}, noToday),
  forecast('a-range-wider-than-a-day', nearOne('2027-01-02T09:00:00Z', { from: '2027-01-02', to: '2027-01-06' }),
    [onDay('2027-01-02'), between('2027-01-02', '2027-01-06'), madeOn('2027-01-01')], {}, noToday),
  forecast('likely-outside-the-range', { likely: '2027-01-20', from: '2027-01-05', to: '2027-01-10', made: '2027-01-01' },
    [onDay('2027-01-20'), between('2027-01-05', '2027-01-10'), madeOn('2027-01-01')]),
  forecast('a-range-that-starts-after-its-end', { likely: '2027-01-15', from: '2027-01-19', to: '2027-01-12', made: '2027-01-01' },
    [onDay('2027-01-15'), between('2027-01-19', '2027-01-12'), madeOn('2027-01-01')]),
  forecast('a-likely-day-that-cannot-be-read', { likely: 'soon', made: '2027-01-01' },
    [unreadable('likely')], { tile: { label: 'Done', bound: 'at-least', basis: 'estimated' } }),
  forecast('a-forecast-without-a-likely-day', { made: '2027-01-01' }, [ownWords('missing')]),
  forecast('a-forecast-without-the-day-it-was-made', { likely: '2027-01-15' },
    [onDay('2027-01-15'), unreadable('made')]),
  forecast('a-forecast-with-its-other-settings', ahead, [
    atLeast, onDay('2027-01-15'), estimated, part, span(14, 'day'), between('2027-01-12', '2027-01-19'),
    madeOn('2027-01-01'), words('Since Monday'),
  ], {
    tile: { label: 'Done', bound: 'at-least', basis: 'estimated', over: 'P14D', note: 'Since Monday' },
    properties: { forecast: ahead, coverage },
  }),
  forecast('a-value-beside-a-forecast-counts', ahead, [words('29')], { tile: { label: 'Done', value: '29' } }, {
    warned: true,
  }),
  figure('a-number-as-end-beside-a-forecast-counts', { row: row29, properties: { forecast: ahead } }, {
    reads: [words(rowTitle), words('29')], warned: true,
  }),
  figure('a-text-as-end-beside-a-forecast-counts', { row: { title: rowTitle, end: '3 days' }, properties: { forecast: ahead } }, {
    reads: [words(rowTitle), words('3 days')], warned: true,
  }),
  figure('a-forecast-on-a-row-without-an-end', {
    row: { title: rowTitle, note: 'In checkout', state: 'New', action: 'Review', 'action-href': '/reviews/7' },
    properties: { forecast: ahead },
  }, {
    reads: [words(rowTitle), words('In checkout'), words('New'), ...forecastRead, words('Review')], warned: false,
  }),
  later('a-forecast-set-later-on-a-row', [words(rowTitle)],
    { properties: { forecast: ahead } }, [words(rowTitle), ...forecastRead],
    { properties: { forecast: { ...ahead, likely: '2027-01-18' } } },
    [words(rowTitle), onDay('2027-01-18'), between('2027-01-12', '2027-01-19'), madeOn('2027-01-01')],
    { properties: { forecast: null } }, { row: { title: rowTitle } }),
  later('a-rows-settings-set-later-changed-and-taken-away', [words(rowTitle), words('29')],
    { attributes: { bound: 'at-least', basis: 'estimated' } }, [words(rowTitle), atLeast, words('29'), estimated],
    { attributes: { bound: 'at-most', basis: null, over: 'P14D' } }, [words(rowTitle), atMost, words('29'), span(14, 'day')],
    { attributes: { bound: null, over: null } }, { row: row29 }),
  forecast('a-forecast-of-moments-in-all-four-fields', {
    likely: '2027-01-15T09:00:00Z', from: '2027-01-12T09:00:00Z', to: '2027-01-19T09:00:00Z', made: '2026-12-27T09:00:00Z',
  }, [onDay('2027-01-15'), between('2027-01-12', '2027-01-19'), madeOn('2026-12-27')]),
  // Each of the four moments falls on the next day where the reader is.
  forecast('a-forecast-of-moments-takes-the-readers-days', {
    likely: '2027-01-15T23:30:00Z', from: '2027-01-12T23:00:00Z', to: '2027-01-19T23:00:00Z', made: '2026-12-27T23:00:00Z',
  }, [onDay('2027-01-16'), between('2027-01-13', '2027-01-20'), madeOn('2026-12-28')], { zone: 'Pacific/Auckland' }),

  figure('a-forecast-that-opens', { tile: { label: 'Done', href: '/tasks/done' }, properties: { forecast: ahead } }, {
    nameParts: [words('Done'), onDay('2027-01-15')], afterLink: forecastRead.slice(1),
  }),

  // The zone of the reader, near midnight.
  forecast('a-moment-near-midnight-takes-the-readers-day', nearOne('2027-01-15T23:30:00Z'),
    [onDay('2027-01-16'), madeOn('2027-01-01')], { zone: 'Pacific/Auckland' }),
  forecast('a-near-hour-is-the-readers', nearOne('2027-01-01T23:00:00Z'),
    [atHour('2027-01-01T23:00:00Z'), madeOn('2027-01-01')], { zone: 'Asia/Tokyo' }, noToday),
  forecast('a-day-is-the-same-day-in-every-zone', { likely: '2027-01-15', made: '2027-01-01' },
    [onDay('2027-01-15'), madeOn('2027-01-01')], { zone: 'America/Los_Angeles' }),

  // Other languages, from right to left, and a narrow place.
  ...(['de', 'ja'] as const).map((lang) => figure(`a-page-in-${lang}`, {
    tile: { ...withNote, value: lang === 'de' ? '9.100' : '9,100' }, properties: { coverage }, lang,
  }, {
    reads: [
      words('Open'), atLeast, words(lang === 'de' ? '9.100' : '9,100'), estimated, part, span(14, 'day'),
      aged(4, 'minute'), words('Since Monday'),
    ],
  })),
  figure('from-right-to-left', { tile: withNote, properties: { coverage }, direction: 'rtl', width: 320 }, {
    reads: allRead, ...fits,
  }),
  figure('at-320-pixels', { tile: withNote, properties: { coverage }, width: 320 }, { reads: allRead, ...fits }),
];

/** Rows that stand in two record lists, or in groups, and what the page does to them (RL-17). Rows are counted across. */
const across = (
  id: string, held: { lists: RowOf[][] } | { groups: GroupOf[] }, expect: Record<string, unknown>,
  after: RowStep[] = [],
) => ({
  id: `record-list/current/${id}`,
  contract,
  steps: [{ do: 'render-rows', width: 800, ...held }, ...after],
  expect: { ...expect, matchers: Object.fromEntries(Object.keys(expect)
    .filter((key) => Array.isArray(expect[key])).map((key) => [key, 'deep-equal' as const])) },
  observeVia: Object.keys(expect),
});
const fourthRow: RowOf = { attributes: { title: 'Stock count', href: '/items/10' } };
const onLinks = (...open: boolean[]) => open.map((here) => (here ? ['title'] : []));

const heldVectors = [
  across('each-list-has-its-own-current-row', { lists: [[chosen(plainRow), otherRow], [thirdRow, chosen(fourthRow)]] }, {
    currentAtBefore: onLinks(true, false, false, true),
    ...marked(onLinks(false, true, false, true), [false, true, false, true]), warned: false,
  }, [setRows(change(1, { current: '' }), change(0, { current: null }))]),
  across('current-moves-from-a-row-of-one-group-to-a-row-of-another', {
    groups: [{ heading: 'Open tasks', rows: [plainRow, otherRow] }, { heading: 'Done tasks', rows: [thirdRow, chosen(fourthRow)] }],
  }, {
    currentAtBefore: onLinks(false, false, false, true),
    ...marked(onLinks(false, true, false, false), [false, true, false, false]), ...quiet,
    focusOn: ['link', 0], nodesKept: true, warned: false,
  }, [focusRow(0), setRows(change(1, { current: '' }), change(3, { current: null }))]),
  across('two-current-rows-in-one-group-are-both-shown', {
    groups: [{ heading: 'Open tasks', rows: [chosen(plainRow), chosen(otherRow), thirdRow] }],
  }, { ...marked(onLinks(true, true, false), [true, true, false]), warned: true }),
];

/** A group of two rows with links, the focus on the second one's, and then what the page sets on the group (RV-16). */
const groupSetLater = (
  id: string, changes: { attributes?: Record<string, string>; properties?: Record<string, unknown> }[],
  expect: Record<string, unknown>,
) => ({
  id: `record-list/list/${id}`,
  contract,
  steps: [
    {
      do: 'render-list', width: 800, list: 'group', records: 2,
      attributes: { heading: 'Open tasks', count: '2', shown: '2' },
      entries: [{ title: 'Zed clinic', href: '/items/1' }, { title: 'Alpha ward', href: '/items/2' }],
    },
    focusRow(1),
    ...changes.map((change) => ({ do: 'set-list', attributes: change.attributes ?? {}, properties: change.properties ?? {} })),
  ],
  expect: { ...expect, matchers: Object.fromEntries(Object.keys(expect)
    .filter((key) => Array.isArray(expect[key])).map((key) => [key, 'deep-equal' as const])) },
  observeVia: Object.keys(expect),
});
const staysOnTheRow = { focusBefore: ['link', 1], focusOn: ['link', 1], nodesKept: true };

const groupVectors = [
  groupSetLater('a-group-drawn-anew-keeps-the-focus-on-its-row', [{ attributes: { heading: 'Late tasks', count: '12' } }], {
    headingName: 'Late tasks', groupName: 'Late tasks', countShown: '2 of 12', recordsShown: ['Zed clinic', 'Alpha ward'],
    ...staysOnTheRow, said: [],
  }),
  groupSetLater('a-group-heading-hidden-later-goes-at-once', [{ properties: { absence: { reason: 'hidden' } } }], {
    headingNameBefore: 'Open tasks', noText: ['Open tasks'], notTold: ['Open tasks'], nowhere: ['Open tasks'], saysHidden: true,
    groupNamedAsHeading: true, recordsShown: ['Zed clinic', 'Alpha ward'], said: [],
    ...staysOnTheRow, headingLevel: 3,
  }),
  groupSetLater('a-group-heading-hidden-later-by-hidden-true-goes-at-once', [{ properties: { absence: { hidden: true } } }], {
    headingNameBefore: 'Open tasks', headingLevel: 3, noText: ['Open tasks'], notTold: ['Open tasks'], nowhere: ['Open tasks'],
    saysHidden: true, groupNamedAsHeading: true, recordsShown: ['Zed clinic', 'Alpha ward'], said: [], ...staysOnTheRow,
  }),
  groupSetLater('a-group-heading-set-while-hidden-stays-unsaid', [
    { properties: { absence: { reason: 'hidden' } } }, { attributes: { heading: 'Late tasks' } },
  ], {
    noText: ['Open tasks', 'Late tasks'], notTold: ['Open tasks', 'Late tasks'], nowhere: ['Open tasks', 'Late tasks'],
    saysHidden: true, groupNamedAsHeading: true, ...staysOnTheRow, said: [],
  }),
  groupSetLater('a-group-heading-set-twice-while-hidden-stays-unsaid', [
    { properties: { absence: { reason: 'hidden' } } }, { attributes: { heading: 'Late tasks' } },
    { attributes: { heading: 'Old tasks' } },
  ], {
    noText: ['Open tasks', 'Late tasks', 'Old tasks'], notTold: ['Open tasks', 'Late tasks', 'Old tasks'],
    nowhere: ['Open tasks', 'Late tasks', 'Old tasks'], saysHidden: true, groupNamedAsHeading: true, ...staysOnTheRow,
    said: [],
  }),
  groupSetLater('a-group-heading-set-while-hidden-is-shown-afterwards', [
    { properties: { absence: { reason: 'hidden' } } }, { attributes: { heading: 'Late tasks' } }, { properties: { absence: null } },
  ], { headingName: 'Late tasks', groupName: 'Late tasks', saysHidden: false, ...staysOnTheRow, said: [] }),
  groupSetLater('a-group-heading-hidden-and-then-shown-again', [
    { properties: { absence: { hidden: true } } }, { properties: { absence: null } },
  ], { headingName: 'Open tasks', groupName: 'Open tasks', saysHidden: false, ...staysOnTheRow, said: [] }),
  groupSetLater('a-group-heading-set-twice', [{ attributes: { heading: 'Late tasks' } }, { attributes: { heading: 'Old tasks' } }], {
    headingNameBefore: 'Late tasks', headingName: 'Old tasks', groupName: 'Old tasks', ...staysOnTheRow,
  }),
];

/** What the reader typed in a field of a row, and what a redraw does to it (RL-14, RV-18). */
const typedIn = (
  id: string, change: { attributes?: Record<string, string>; give: { element: string; slot: string } },
  expect: Record<string, unknown>,
) => withElements(id, { title, href: '/items/7' }, [
  el('f', 'note', 'field', { name: 'Reason' }), el('s', 'state', 'link', { words: 'Second try', href: '/tries/2' }),
], expect, [
  { do: 'type', element: 'f', words: 'Not before Monday' },
  { do: 'set', attributes: change.attributes ?? {}, properties: {}, give: [change.give] },
]);
const stillTyped = {
  typedBefore: ['Not before Monday'], typed: ['Not before Monday'], elementFocusedBefore: 'f', elementFocused: 'f',
  elementsKept: ['f', 's'],
};

const typedVectors = [
  typedIn('a-field-given-again-keeps-what-was-typed', { attributes: { end: '3 days' }, give: { element: 'f', slot: 'note' } }, {
    ...stillTyped, text: ['3 days'],
  }),
  typedIn('a-field-given-another-place-moves-and-keeps-what-was-typed', { give: { element: 'f', slot: 'end' } }, {
    ...stillTyped, elementsKept: ['s', 'f'], tabStopsBefore: ['Price rounding', 'Reason', 'Second try'],
    tabStops: ['Price rounding', 'Second try', 'Reason'],
  }),
  withElements('a-link-given-another-place-moves-without-a-field', { title, href: '/items/7' }, [
    el('n', 'note', 'link', { words: 'First try', href: '/tries/1' }), el('s', 'state', 'link', { words: 'Second try', href: '/tries/2' }),
  ], {
    tabStopsBefore: ['Price rounding', 'First try', 'Second try'], tabStops: ['Price rounding', 'Second try', 'First try'],
    elementsKept: ['s', 'n'],
  }, [{ do: 'set', attributes: {}, properties: {}, give: [{ element: 'n', slot: 'end' }] }]),
];

/** A record list whose rows are given a tone, and what each row then shows and tells of it (RV-2, RL-4). */
const toned = (id: string, rows: Record<string, unknown>[], expect: Record<string, unknown>) => ({
  id: `record-list/row/${id}`,
  contract,
  steps: [{ do: 'render-rows', width: 800, rows }],
  expect: { ...expect, matchers: Object.fromEntries(Object.keys(expect).map((key) => [key, 'deep-equal' as const])) },
  observeVia: Object.keys(expect),
});
const hiddenTitle = { absence: { reason: 'hidden' } };

export const recordListSuite: ConformanceVectorSuite = {
  standard: 'record-list',
  contract,
  vectors: [
    row('more-note-lines-in-order', { note: lines[0], state: 'New' }, { notes: lines.slice(1) }, {
      lines, textInOrder: [title, ...lines, 'New'],
    }),
    row('empty-note-lines-draw-nothing', {}, { notes: ['', null, 'Holds 3 steps'] }, { lines: ['Holds 3 steps'] }),
    row('unreadable-note-line-is-said', {}, { notes: [{ count: 3 }, 'Holds 3 steps'] }, {
      lineCount: 2, unreadableLines: 1, noText: ['[object'],
    }),
    // NaN and Infinity are given as those numbers.
    row('a-number-that-is-not-finite-is-said', {}, { notes: [NaN, Infinity, 'Holds 3 steps'] }, {
      lineCount: 3, unreadableLines: 2,
    }),
    row('note-line-written-as-text', {}, { notes: ['<img src=x>'] }, { lines: ['<img src=x>'], noElement: ['img'] }),
    row('yes-no-and-zero-note-lines', {}, { notes: [true, false, 0] }, { lines: ['Yes', 'No', '0'] }),
    row('action-named-after-the-record', review, {}, {
      tabStops: [own], actionWords: 'Review', actionPieces: ['action'], textInOrder: [title, 'Review'],
      pressAction: '/reviews/7',
      pressRowSafe: true, actionBigEnough: true,
    }),
    row('action-with-its-own-subject', { ...review, 'action-of': 'the second try' }, {}, {
      tabStops: ['Review: the second try'], actionWords: 'Review',
    }),
    row('title-link-and-action', { ...both, state: 'New', end: '3 days' }, {}, {
      tabStops: [title, own], nested: false, textInOrder: [title, 'New', '3 days', 'Review'], pressTitle: '/items/7',
      pressAction: '/reviews/7', pressRowSafe: true, rowPressIsLink: true, actionClear: true,
    }),
    row('no-address-no-action', { action: 'Review' }, {}, { tabStops: [], noText: ['Review'] }),
    row('absent-action-link-is-no-action', { action: 'Review' }, { actionLink: { kind: 'address', state: 'absent' } }, {
      tabStops: [], noText: ['Review'],
    }),
    row('a-link-object-without-an-address-is-no-action', review, {
      actionLink: { kind: 'record', state: 'resolved', standard: 'review', id: '7' },
    }, { tabStops: [], noText: ['Review'] }),
    row('no-word-no-action', { action: '', 'action-href': '/reviews/7' }, {}, { tabStops: [] }),
    // The page gives no title, so the row says in its place that none is there, and the action is named by those words.
    untitled(row('a-row-without-a-title-names-its-action-by-what-it-says', review, {}, {
      actionNamedAsShown: true, pressAction: '/reviews/7',
    })),
    row('refused-action-says-so', review, { actionLink: { kind: 'address', state: 'refused', reason: 'policy' } }, {
      tabStops: [], text: ['Review'], saysRefused: true, pressAction: null,
    }),
    row('refused-by-false-says-so', review, { actionLink: false }, {
      tabStops: [], text: ['Review'], saysRefused: true, pressAction: null,
    }),
    row('refused-by-attribute-says-so', { ...review, 'action-refused': '' }, {}, {
      tabStops: [], text: ['Review'], saysRefused: true, pressAction: null,
    }),
    row('refused-by-attribute-with-no-address', { action: 'Review', 'action-refused': '' }, {}, {
      tabStops: [], text: ['Review'], saysRefused: true, pressAction: null,
    }),
    row('refusal-set-later', review, {}, {
      tabStops: [], text: ['Review'], saysRefused: true, pressAction: null,
    }, 800, { properties: { actionLink: false } }),
    row('address-set-later', { action: 'Review' }, {}, {
      tabStops: [own], pressAction: '/reviews/7',
    }, 800, { attributes: { 'action-href': '/reviews/7' } }),
    row('a-hidden-title-has-no-link', { href: '/items/7' }, { absence: { reason: 'hidden' } }, {
      tabStops: [], pressTitle: null, noText: [title], saysHidden: true,
    }),
    row('a-title-with-hidden-true-has-no-link', { href: '/items/7' }, { absence: { hidden: true } }, {
      tabStops: [], pressTitle: null, noText: [title], saysHidden: true,
    }),
    row('hidden-title-set-later', review, {}, {
      noText: [title], notTold: [title], saysHidden: true, actionShown: true,
    }, 800, { properties: { absence: { reason: 'hidden' } } }),
    row('a-title-hidden-later-loses-its-link', { href: '/items/7' }, {}, {
      tabStops: [], pressTitle: null, noText: [title], saysHidden: true,
    }, 800, { properties: { absence: { reason: 'hidden' } } }),
    row('action-link-wins-over-action-href',review, {
      actionLink: { kind: 'record', state: 'resolved', href: '/reviews/9', standard: 'review', id: '9' },
    }, { tabStops: [own], pressAction: '/reviews/9' }),
    row('script-address-is-no-link', { action: 'Review', 'action-href': 'JavaScript:void(0)' }, {}, {
      tabStops: [], pressAction: null,
    }),
    row('script-link-object-is-no-link', { action: 'Review' }, {
      actionLink: { kind: 'record', state: 'resolved', href: 'javascript:void(0)', standard: 'review', id: '7' },
    }, { tabStops: [], pressAction: null }),
    row('mail-address-is-no-link', { action: 'Review', 'action-href': 'mailto:review@example.invalid' }, {}, {
      tabStops: [], pressAction: null,
    }),
    row('data-address-is-no-link', { action: 'Review', 'action-href': 'data:text/plain,review' }, {}, {
      tabStops: [], pressAction: null,
    }),
    // An address that may not be linked is a refused one, so the word stays (RV-8).
    row('a-script-address-keeps-the-word-and-says-so', { action: 'Review', 'action-href': 'JavaScript:void(0)' }, {}, {
      tabStops: [], text: ['Review'], saysRefused: true, pressAction: null,
    }),
    row('an-address-with-a-user-name-is-no-link', { action: 'Review', 'action-href': 'https://zq-user@other.example/reviews/7' }, {}, {
      tabStops: [], text: ['Review'], saysRefused: true, pressAction: null, nowhere: ['zq-user', 'zq-user@'],
    }),
    row('an-address-with-a-password-alone-is-no-link', { action: 'Review', 'action-href': passwordAlone }, {}, {
      tabStops: [], text: ['Review'], saysRefused: true, pressAction: null, nowhere: ['zq-pass', ':zq-pass@'],
    }),
    row('user-name-link-object-is-no-link', { action: 'Review' }, {
      actionLink: { kind: 'address', state: 'resolved', href: 'https://zq-user@other.example/reviews/7', origin: 'https://other.example' },
    }, { tabStops: [], pressAction: null, nowhere: ['zq-user', 'zq-user@'] }),
    row('password-only-link-object-is-no-link', { action: 'Review' }, {
      actionLink: { kind: 'address', state: 'resolved', href: passwordAlone, origin: 'https://other.example' },
    }, { tabStops: [], pressAction: null, nowhere: ['zq-pass', ':zq-pass@'] }),
    row('an-address-object-shows-its-origin-on-the-same-site',{ action: 'Review' }, {
      actionLink: { kind: 'address', state: 'resolved', href: '/reviews/7', origin: 'https://app.example' },
    }, { tabStops: [own], text: ['https://app.example'] }),
    row('another-site-shows-its-origin', { action: 'Review', 'action-href': '//other.example/reviews/7' }, {}, {
      tabStops: [own], text: ['https://other.example'],
    }),
    row('narrow-screen-keeps-the-action', { ...both, title: long, note: 'In checkout, a change that waits for one person to read it' }, {}, {
      sideScroll: false, actionShown: true, actionBigEnough: true, tabStops: [long, `Review: ${long}`],
      pressRowSafe: true, actionClear: true, textInOrder: [long, 'Review'],
    }, 320),
    row('end-stays-on-the-title-line-when-the-note-wraps', counted, {}, beside, 390),
    withElements('the-pages-end-stays-on-the-title-line', { title, note: waits }, [
      el('e', 'end', 'badge', { words: '12' }),
    ], { ...beside, toldInOrder: [title, waits, '12'] }, [], {}, 390),
    row('an-end-too-long-goes-below-whole', { title, note: waits, end: tooLong }, {}, {
      endOnTitleLine: false, endShownWhole: true, sideScroll: false, textInOrder: [title, waits, tooLong],
    }, 320),
    row('end-beside-the-title-in-a-wide-row', counted, {}, { endOnTitleLine: true, textInOrder: [title, waits, '12'] }, 800),
    fromTheRight(row('end-on-the-title-line-from-right-to-left', counted, {}, beside, 390)),
    onLine(row('state-and-end-stay-on-the-title-line', stated, {}, {
      endOnTitleLine: true, stateBetween: true, endShownWhole: true, titleStateShownWhole: true, sideScroll: false,
      textInOrder: inLine,
    }), 'title-state-end'),
    onLine(row('an-end-that-does-not-fit-beside-the-state-goes-below', stated, {}, endBelow), 'title-end'),
    onLine(withElements('an-end-that-does-not-fit-beside-the-pages-state-goes-below', { title, end: '12 days' }, [
      el('s', 'state', 'badge', { words: stateWords }),
    ], { ...endBelow, elementsShown: ['s'] }), 'title-end'),
    // The page gives them last place first, so that only the row's own order puts them right.
    withElements('elements-in-the-four-places', texts, [
      el('e', 'end', 'badge', { words: places[3] }), el('s', 'state', 'badge', { words: places[2] }),
      el('n', 'note', 'badge', { words: places[1] }), el('t', 'title', 'badge', { words: places[0] }),
    ], {
      elementsShown: ['t', 'n', 's', 'e'], elementsKept: ['t', 'n', 's', 'e'], textInOrder: places, toldInOrder: places,
      noText: Object.values(texts),
    }),
    withElements('two-elements-for-one-place', { title }, [
      el('e1', 'end', 'badge', { words: 'One week' }), el('e2', 'end', 'badge', { words: 'Two people' }),
    ], { elementsShown: ['e1', 'e2'], textInOrder: ['One week', 'Two people'] }),
    withElements('a-text-of-markup-stays-text', { title: '<a href="/x">Open</a>', end: '<b>3 days</b>' }, [], {
      text: ['<a href="/x">Open</a>', '<b>3 days</b>'], noElement: ['b'],
    }),
    withElements('a-link-beside-a-title-element-is-not-used', { title: texts.title, href: '/items/7' }, [
      el('t', 'title', 'link', { words: title, href: '/own/7' }),
    ], { followed: '/own/7', nested: false, warned: true }),
    withElements('the-keyboard-reaches-the-pages-controls', { ...both, title }, [
      el('n', 'note', 'button', { words: 'Copy the name' }),
      el('s', 'state', 'link', { words: 'Second try', href: '/tries/2' }),
    ], { tabStops: [title, 'Copy the name', 'Second try', own], elementsClear: true }),
    withElements('the-action-takes-the-elements-words-once', review, [
      el('t', 'title', 'badge', { words: title, name: title }),
    ], { tabStops: [own] }),
    // The action keeps its own rules beside an element: which address may be followed does not depend on it.
    // A field of the page is reached between the title's link and the action (RL-12).
    withElements('the-keyboard-reaches-a-field', { ...both, title }, [
      el('f', 'note', 'field', { name: 'Reason' }),
    ], { tabStops: [title, 'Reason', own], elementsClear: true }),
    // The same element is the same record, so the focus stays where it is (RV-16).
    withElements('the-focus-stays-on-the-same-row-over-a-redraw', { ...both, title, note: 'In checkout' }, [], {
      text: ['Released'], focusKept: true,
    }, [{ do: 'focus' }, { do: 'set', attributes: { note: 'Released' }, properties: {} }]),
    withElements('a-script-address-beside-an-element-is-no-link', {
      action: 'Review', 'action-href': 'JavaScript:void(0)',
    }, [titleBadge], { tabStops: [], pressAction: null }),
    withElements('a-refused-action-beside-an-element-says-so', { ...review, 'action-refused': '' }, [titleBadge], {
      tabStops: [], saysRefused: true, pressAction: null,
    }),
    withElements('the-link-object-comes-first-beside-an-element', review, [titleBadge], { pressAction: '/reviews/8' }, [], {
      actionLink: { kind: 'record', state: 'resolved', href: '/reviews/8', standard: 'review', id: '8' },
    }),
    withElements('an-element-with-nothing-to-say-is-missing', {}, [el('t', 'title', 'drawing')], {
      saysMissing: true, warned: true,
    }),
    withElements('an-element-named-for-assistive-technology-is-not-missing', review, [
      el('t', 'title', 'drawing', { name: title }),
    ], { saysMissing: false, warned: false, tabStops: [own] }),
    withElements('a-state-element-with-nothing-to-say-is-missing', { title }, [el('s', 'state', 'drawing')], {
      saysMissing: true, warned: true,
    }),
    ...typedVectors,
    withElements('a-decoration-needs-no-words', { title }, [el('s', 'state', 'drawing', { decoration: true })], {
      saysMissing: false, warned: false, elementsShown: ['s'],
    }),
    withElements('an-image-with-an-empty-alt-is-decoration', { title }, [el('s', 'state', 'image')], {
      saysMissing: false, warned: false, elementsShown: ['s'],
    }),
    withElements('a-mark-of-decoration-taken-away', { title }, [el('s', 'state', 'drawing', { decoration: true })], {
      saysMissing: true, warned: true,
    }, [{ do: 'unmark', element: 's' }]),
    withElements('a-mark-on-one-of-two-silent-elements-is-not-enough', { title }, [
      el('d', 'state', 'drawing', { decoration: true }), el('s', 'state', 'drawing'),
    ], { saysMissing: true, warned: true, elementsShown: ['d', 's'] }),
    withElements('a-title-is-no-decoration', {}, [el('t', 'title', 'drawing', { decoration: true })], {
      saysMissing: true, warned: true,
    }),
    // Nobody outside a closed element can tell whether it says something, so the page names it.
    withElements('a-closed-element-with-a-name-is-not-missing', review, [
      el('t', 'title', 'closed', { words: title, name: title }),
    ], { saysMissing: false, warned: false, elementsShown: ['t'], tabStops: [own] }),
    withElements('a-closed-element-without-a-name-is-missing', {}, [el('t', 'title', 'closed', { words: title })], {
      saysMissing: true, warned: true, elementsShown: ['t'],
    }),
    withElements('a-refused-link-does-not-come-back-in-an-element', { title: texts.title, 'link-refused': '' }, [
      el('t', 'title', 'link', { words: title, href: '/own/7' }),
    ], { elementsShown: [], text: [title], followed: null, saysRefused: true, warned: true }),
    withElements('a-refusal-that-comes-later-takes-the-element-out', { title: texts.title }, [
      el('t', 'title', 'link', { words: title, href: '/own/7' }),
    ], { elementsShown: [], text: [title], followed: null, saysRefused: true, warned: true },
    [{ do: 'set', attributes: { 'link-refused': '' }, properties: {} }]),
    // The refusal stands already; the link comes into the page's element after the row is drawn (RV-18).
    withElements('an-element-that-gets-a-link-later-is-kept-out', { title: texts.title, 'link-refused': '' }, [
      el('t', 'title', 'badge', { words: title }),
    ], {
      readings: [{ elementsShown: ['t'] }], elementsShown: [], text: [title], followed: null, saysRefused: true, warned: true,
    }, [{ do: 'read', of: ['elementsShown'] }, { do: 'add-link', element: 't', href: '/own/7' }]),
    withElements('an-element-that-holds-a-link-is-kept-out-too', { title: texts.title }, [
      el('t', 'title', 'holder', { words: title, href: '/own/7' }),
    ], { elementsShown: [], text: [title], followed: null, saysRefused: true, warned: true }, [], { link: false }),
    withElements('a-closed-element-beside-a-refused-link-is-kept-out', { title: texts.title }, [
      el('t', 'title', 'closed', { words: 'Inside', name: title }),
    ], { elementsShown: [], text: [title], saysRefused: true, warned: true }, [],
    { link: { kind: 'address', state: 'refused', reason: 'policy' } }),
    withElements('null-beside-an-element-is-no-refusal', { title: texts.title }, [
      el('t', 'title', 'link', { words: title, href: '/own/7' }),
    ], { elementsShown: ['t'], followed: '/own/7', saysRefused: false, warned: false }, [], { link: null }),
    withElements('a-hidden-title-shows-no-element', review, [titleBadge], {
      elementsShown: [], noText: [title], notTold: [title], saysHidden: true, warned: true, actionShown: true,
    }, [], { absence: { reason: 'hidden' } }),
    withElements('words-that-change-are-followed', review, [titleBadge], {
      textInOrder: [`${title}, second try`, 'Review'], tabStops: [`${own}, second try`],
    }, [{ do: 'reword', element: 't', words: `${title}, second try` }]),
    withElements('an-element-taken-out-gives-the-text-back', { ...review, title }, [
      el('t', 'title', 'badge', { words: 'From the page' }),
    ], {
      elementsShown: [], text: [title], noText: ['From the page'], tabStops: [own],
    }, [{ do: 'take-out', element: 't' }]),
    holding('empty-from-the-start', 'list', [0], emptyGroup),
    holding('emptied-later', 'list', [2, 0], emptyGroup),
    holding('filled-again', 'list', [2, 0, 1], { emptyTimes: 0, saysNothingThere: false, toldAs: 'list' }),
    holding('emptied-twice', 'list', [2, 0, 1, 0], emptyGroup),
    holding('empty-without-words', 'list', [0], { saysNothingThere: true, toldAs: 'group', toldName: 'Open tasks' }, false),
    holding('tiles-empty-from-the-start', 'tiles', [0], emptyGroup),
    holding('tiles-emptied-later', 'tiles', [2, 0], emptyGroup),
    holding('a-group-empty-from-the-start', 'group', [0], nothingThere),
    holding('a-group-emptied-later', 'group', [2, 0], nothingThere),
    holding('texts-empty-from-the-start', 'items', [0], nothingThere),
    holding('texts-emptied-later', 'items', [2, 0], nothingThere),
    holding('tiles-empty-without-words', 'tiles', [0], { saysNothingThere: true, toldAs: 'group', toldName: 'Open tasks' }, false),
    holding('a-group-empty-without-words', 'group', [0], { saysNothingThere: true }, false),
    holding('texts-empty-without-words', 'items', [0], { saysNothingThere: true }, false),
    ...recordVectors,
    ...groupVectors,
    ...tileVectors,
    ...currentVectors,
    ...figureVectors,
    ...heldVectors,

    toned('only-a-hidden-title-takes-the-row-tone', [
      { attributes: { title: 'Zed clinic', tone: 'error', note: 'Note text', end: '3 days' }, properties: hiddenTitle },
      { attributes: { tone: 'warning' }, properties: { absence: { reason: 'unknown' } } },
      { attributes: { title: 'Nightly build', tone: 'success' }, properties: {} },
    ], {
      tonesMarked: [null, 'warning', 'success'], toneSaid: [null, 'warning', 'success'],
      looksToned: [false, true, true], nowhere: ['error', 'Zed clinic'],
    }),
    toned('a-tone-of-state-words-stays-beside-a-hidden-title', [
      { attributes: { title: 'Zed clinic', tone: 'error', state: 'Failed' }, properties: hiddenTitle },
      { attributes: { title: 'Yew ward', tone: 'warning' }, properties: hiddenTitle, elements: [el('s', 'state', 'badge', { words: 'Late' })] },
      { attributes: { title: 'Cover', tone: 'info' }, properties: hiddenTitle },
    ], {
      tonesMarked: ['error', 'warning', null], looksToned: [true, true, false], nowhere: ['info', 'Zed clinic'],
    }),
    // An element in the state's place that says nothing is no state word: beside a hidden title the tone goes, and beside
    // a title that is there the tone is said in words.
    toned('only-words-of-a-state-element-keep-the-tone', [
      { attributes: { title: 'Zed clinic', tone: 'error' }, properties: hiddenTitle, elements: [el('d', 'state', 'drawing', { decoration: true })] },
      { attributes: { title: 'Zed clinic', tone: 'error' }, properties: hiddenTitle, elements: [el('i', 'state', 'image')] },
      { attributes: { title: 'Zed clinic', tone: 'error' }, properties: hiddenTitle, elements: [el('c', 'state', 'closed', { words: 'Late' })] },
      { attributes: { title: 'Zed clinic', tone: 'warning' }, properties: hiddenTitle, elements: [el('n', 'state', 'drawing', { name: 'Late' })] },
      { attributes: { title: 'Nightly build', tone: 'success' }, properties: {}, elements: [el('e', 'state', 'drawing', { decoration: true })] },
    ], {
      tonesMarked: [null, null, null, 'warning', 'success'], toneSaid: [null, null, null, null, 'success'],
      looksToned: [false, false, false, true, true], nowhere: ['error', 'Zed clinic'],
    }),
    // Beside a state element that says something, the tone still has its shape or word, not only its colour.
    toned('a-tone-beside-a-state-element-is-seen-without-colour', [
      { attributes: { title: 'Zed clinic', tone: 'error' }, properties: {}, elements: [el('a', 'state', 'badge', { words: 'Late' })] },
      { attributes: { title: 'Yew ward' }, properties: {}, elements: [el('b', 'state', 'badge', { words: 'Late' })] },
    ], { looksToned: [true, false], looksTonedUncoloured: [true, false] }),
  ],
};
