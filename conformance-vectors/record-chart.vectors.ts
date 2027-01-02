/**
 * Behavioral conformance vectors for the split bars and columns of Record Chart (RC-12 to RC-19) and for a record that
 * opens (RC-20). Steps and keys:
 * `record-chart-harness-contract.md`.
 */
import type { ConformanceVectorSuite } from './schema.js';

const contract = '@webeverything/record-chart';

const names = ['Passed', 'Sent back'];
const days = ['Mon', 'Tue', 'Wed'];

/** A count of five digits in the spellings that a chart may give it: whole, and in short with up to three decimals. */
const spelled = (...counts: [whole: string, ...short: string[]][]) => counts.flatMap(([whole, ...short]) => [
  whole, `${whole.slice(0, -3)},${whole.slice(-3)}`, ...short.flatMap((one) => [`${one}K`, `${one}k`, `${one} thousand`]),
]);
/** What a count says as a share of the whole, too. */
const shares = [
  ...['57', '57.2', '57.15', '57.153', '43', '42.8', '42.85', '42.847'].flatMap((one) => [`${one}%`, `${one} %`, `${one} percent`]),
  // The same as a decimal fraction, cut or rounded to two, three and four places.
  '0.57', '0.571', '0.572', '0.5715', '0.43', '0.42', '0.428', '0.4285', '0.4284',
];
const keptBack = () => [...spelled(
  ['40095', '40', '40.1', '40.10', '40.09', '40.095'], ['70154', '70', '70.2', '70.15', '70.154'], ['30059', '30', '30.1', '30.06', '30.059'],
), ...shares];
const withheldCount = () => ({ used: 40095, of: 70154, missing: 30059 });

const split = (
  id: string,
  form: 'bars' | 'columns' | 'line' | 'parts',
  properties: Record<string, unknown>,
  expect: Record<string, unknown>,
  resize?: number,
) => {
  const lists = Object.keys(expect).filter((key) => Array.isArray(expect[key]));
  return {
    id: `record-chart/split/${id}`,
    contract,
    steps: [
      {
        do: 'render',
        attributes: { label: 'Reviews', form },
        // A copy of its own: a part that changes a list it is given changes no other case and no expected value.
        properties: structuredClone({ labels: days, partLabels: names, ...properties }),
        ...(resize ? { width: 900 } : {}),
      },
      ...(resize ? [{ do: 'resize', width: resize }] : []),
    ],
    expect: { ...Object.fromEntries(Object.entries(expect).map(([key, due]) => [key, structuredClone(due)])), matchers: Object.fromEntries(lists.map((key) => [key, 'deep-equal' as const])) },
    observeVia: Object.keys(expect),
  };
};

/** The same case, in which the second part of the second record is hidden only by a later `set`. */
const hiddenLater = (one: ReturnType<typeof split>) => ({
  ...one, steps: [...one.steps, { do: 'set', properties: { absences: [null, [null, { reason: 'hidden' }], null] } }],
});

const whole = [[8, 3], [4, 1], [6, 0]];
const gap = [[8, 3], [4, null], [6, 0]];
const wholeRows = [['Mon', 8, 3], ['Tue', 4, 1], ['Wed', 6, 0]];
const gapRows = [['Mon', 8, 3], ['Tue', 4, null], ['Wed', 6, 0]];
const wholeMarks = [[0, 1], [0, 1], [0]];
const gapMarks = [[0, 1], [0], [0]];
const month = Array.from({ length: 30 }, (_, i) => String(i + 1));
const seven = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
const sevenOnes = days.map(() => seven.map(() => 1));
const sevenMarks = days.map(() => seven.map((_, part) => part));
// Each mark of `whole`, as a share of the longest stack.
const wholePartLengths = [[0.73, 0.27], [0.36, 0.09], [0.55]];
const plain = [8, 4, 6];
const plainRows = [['Mon', 8], ['Tue', 4], ['Wed', 6]];
// A host wording for the total that would give the hidden 777 away.
const hostTotal = [null, ['4', '777', '781'], null];

type Form = 'bars' | 'columns' | 'line' | 'parts';
// Each form is compared with a build without the hidden numbers.
const hiddenSpace = (form: Form) => form === 'parts' ? { wholeKept: true } : { scaleKept: true };
/** A line breaks at a hidden second record of three. */
const brokenLine = (form: Form) => (form === 'line' ? { strokes: [[0], [2]] } : {});
type Step = { do: 'focus'; record: number } | { do: 'set'; properties: Record<string, unknown> };

const linkDays = ['/days/mon', '/days/tue', '/days/wed'];
const origin = 'https://app.example';
const toDays = { 0: `${origin}/days/mon`, 1: `${origin}/days/tue`, 2: `${origin}/days/wed` };
const allNames = { 0: 'Mon', 1: 'Tue', 2: 'Wed' };
const outerNames = { 0: 'Mon', 2: 'Wed' };
const outerTargets = { 0: toDays[0], 2: toDays[2] };
const oneEach = { 0: 1, 1: 1, 2: 1 };
/** An address that names one record, to search the chart for it. */
const secret = ['/days/mon', '/pay/zed-5521', '/days/wed'];

/** A record that opens (RC-20). `form` stands in the name of the case. */
const link = (
  id: string,
  form: Form,
  properties: Record<string, unknown>,
  expect: Record<string, unknown>,
  after: Step[] = [],
  beside?: Record<string, unknown>,
  room?: 'short',
) => {
  const deep = Object.keys(expect).filter((key) => expect[key] !== null && typeof expect[key] === 'object');
  return {
    id: `record-chart/link/${id}-${form}`,
    contract,
    steps: [
      {
        do: 'render',
        ...(room ? { room } : {}),
        attributes: { label: 'Reviews', form },
        properties: structuredClone({ labels: days, values: plain, links: linkDays, partLabels: [], ...properties }),
        ...(beside ? { beside: structuredClone(beside) } : {}),
      },
      ...structuredClone(after),
    ],
    expect: { ...Object.fromEntries(Object.entries(expect).map(([key, due]) => [key, structuredClone(due)])), matchers: Object.fromEntries(deep.map((key) => [key, 'deep-equal' as const])) },
    observeVia: Object.keys(expect),
  };
};

const every: Form[] = ['bars', 'parts', 'columns', 'line'];
/** Bars list their records and columns have a table: the two places where a link stands. */
const both: Form[] = ['bars', 'columns'];
const inList = (form: Form) => form === 'bars' || form === 'parts';
const put = (properties: Record<string, unknown>): Step => ({ do: 'set', properties });
const focusOn = (record: number): Step => ({ do: 'focus', record });

/** A second chart on the same page, with the same lists and these links. */
const linkedBeside = { links: linkDays };
const newer = ['New', 'Later', 'Soon', 'Next'];
/** The same three records, with four more before them. */
const grown = {
  labels: [...newer, ...days], values: [1, 2, 3, 5, ...plain], links: [...newer.map((name) => `/days/${name}`), ...linkDays],
  keys: ['key-zq4', 'key-zq5', 'key-zq6', 'key-zq7', 'key-zq1', 'key-zq2', 'key-zq3'],
};
/** Keys of the host's own, distinct enough to search the chart for them (RV-16). */
const threeKeys = ['key-zq1', 'key-zq2', 'key-zq3'];
/** Where the links of the three records lead once the first record has moved to the end. */
const movedTargets = { 0: toDays[1], 1: toDays[2], 2: toDays[0] };
/** Link objects that have all that they need, each with an address that may not be linked. */
const unfitObjects = [
  { kind: 'record', state: 'resolved', href: 'javascript:void(0)', standard: 'day', id: 'mon' },
  { kind: 'address', state: 'resolved', href: 'https://someone@other.example/x', origin: 'https://other.example' },
  { kind: 'record', state: 'resolved', href: 'mailto:review@example.invalid', standard: 'day', id: 'wed' },
];
const eight = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
const eightLinks = eight.map((name) => `/teams/${name}`);
const long = { labels: eight, values: [9, 8, 7, 6, 5, 4, 3, 2], links: eightLinks };
const all8 = [0, 1, 2, 3, 4, 5, 6, 7];
const object = [
  { kind: 'record', state: 'resolved', href: '/days/mon', standard: 'day', id: 'mon' },
  { kind: 'address', state: 'resolved', href: '/days/tue', origin },
];
const flagged = {
  kind: 'address', state: 'resolved', href: 'https://other.example/days/mon', origin: 'https://other.example',
  flag: 'text-names-another-address',
};
const moved = {
  labels: ['Tue', 'Wed', 'Mon'], values: [4, 6, 8], links: [linkDays[1], linkDays[2], linkDays[0]],
  keys: ['key-zq2', 'key-zq3', 'key-zq1'],
};
const alike = { labels: ['Mon', 'Mon'], values: [8, 4], links: ['/days/mon', '/days/mon'], keys: threeKeys.slice(0, 2) };
/** Two records of one name and one address, and no keys. */
const twins = { labels: ['Mon', 'Mon'], values: [8, 4], links: ['/days/week', '/days/week'] };

const linkVectors = [
  // Where the link stands.
  ...every.map((form) => link('the-name-is-the-link', form, {}, {
    linkNames: allNames, linkTargets: toDays, linksReached: [0, 1, 2], valueRead: [0, 1, 2],
    ...(inList(form) ? { listLinks: [0, 1, 2] } : { tableLinks: [0, 1, 2] }),
    marksDrawn: 3, markPressSafe: true, drawingStops: 0, drawingTold: false,
    noHandle: true, originOnly: true, askedFor: false,
  })),
  link('a-note-gives-a-table-too', 'parts', { notes: ['first day', null, null] }, {
    listLinks: [0, 1, 2], tableLinks: [0, 1, 2],
  }),
  link('a-partial-count-gives-a-table-too', 'parts', { coverage: [{ used: 9, of: 12, missing: 3 }, null, null] }, {
    listLinks: [0, 1, 2], tableLinks: [0, 1, 2], saysOpens: true,
  }),
  link('a-record-in-the-rest-is-linked-in-the-table', 'parts', long, {
    tableLinks: all8, unlinked: [], otherLinked: false, markPressSafe: true,
  }),
  ...both.map((form) => link('a-link-object-opens', form, { links: object }, {
    linkNames: { 0: 'Mon', 1: 'Tue' }, linkTargets: { 0: toDays[0], 1: toDays[1] }, rowOrigins: { 1: origin },
  })),
  ...both.map((form) => link('fewer-addresses-than-records', form, { links: ['/days/mon'] }, {
    linkNames: { 0: 'Mon' }, markPressSafe: true,
  })),
  ...both.map((form) => link('more-addresses-than-records', form, { links: [...linkDays, '/days/extra'] }, {
    linkNames: allNames, nowhere: ['/days/extra'],
  })),

  // Addresses (RV-6 to RV-8).
  ...both.map((form) => link('refused-absent-and-another-origin', form, {
    links: [false, { kind: 'address', state: 'absent' }, '//other.example/days/wed'],
  }, {
    linkNames: { 2: 'Wed' }, rowRefused: [0], rowOrigins: { 2: 'https://other.example' }, markPressSafe: true,
  })),
  ...both.map((form) => link('addresses-that-may-not-be-linked', form, {
    links: ['javascript:void(0)', 'mailto:review@example.invalid', 'https://someone@other.example/x'],
  }, { linkNames: {}, rowRefused: [0, 1, 2], markPressSafe: true })),
  ...both.map((form) => link('link-objects-with-addresses-that-may-not-be-linked', form, { links: unfitObjects }, {
    linkNames: {}, linkTargets: {}, rowRefused: [0, 1, 2], markPressSafe: true,
  })),
  ...both.map((form) => link('a-flagged-link-says-so', form, { links: [flagged] }, {
    linkNames: { 0: 'Mon' }, rowOrigins: { 0: 'https://other.example' }, rowWarnings: [0],
  })),

  // What is not there (RV-1, RV-3).
  ...both.map((form) => link('a-missing-or-unreadable-value-keeps-the-link', form, { values: [8, null, 'many'] }, {
    linkNames: allNames, linkTargets: toDays, rows: [['Mon', 8], ['Tue', null], ['Wed', null]],
  })),
  ...every.map((form) => link('a-hidden-value-has-no-link', form, {
    values: [8, 73519, 6], absences: [null, { reason: 'hidden' }, null], links: secret,
  }, { linkNames: outerNames, linkTargets: outerTargets, nowhere: ['73519', 'zed-5521'], markPressSafe: true, ...hiddenSpace(form) })),
  ...both.map((form) => link('a-hidden-name-has-no-link', form, {
    labelAbsences: [null, { reason: 'hidden' }, null], links: secret,
  }, { linkNames: outerNames, linkTargets: outerTargets, nowhere: ['Tue', 'zed-5521'], markPressSafe: true })),
  // The other spelling of hidden (RV-1): the name, the tone and the address all go.
  ...both.map((form) => link('a-name-flagged-hidden-takes-its-tone-and-link', form, {
    labelAbsences: [null, { hidden: true }, null], links: secret, tones: ['success', 'error', 'warning'],
  }, {
    linkNames: outerNames, linkTargets: outerTargets, markPressSafe: true,
    recordTonesMarked: [['success', 'success'], [null, null], ['warning', 'warning']],
    recordToneSaid: ['success', null, 'warning'], recordLooksToned: [true, false, true],
    nowhere: ['Tue', 'zed-5521', 'error'],
  })),
  ...both.map((form) => link('a-missing-name-has-no-link', form, { labels: ['Mon', null, 'Wed'] }, {
    linkNames: outerNames, linkTargets: outerTargets, markPressSafe: true,
  })),
  link('a-tone-word-is-no-part-of-the-record-name', 'bars', { tones: ['warning', null, null] }, {
    linkNames: allNames, linkTargets: toDays,
  }),
  ...both.map((form) => link('markup-in-a-name-stays-text', form, { labels: ['<b>Mon</b>', '<img src=x>', 'Wed'] }, {
    linkNames: { 0: '<b>Mon</b>', 1: '<img src=x>', 2: 'Wed' }, noElement: ['b', 'img'],
  })),

  // What the control of the table says.
  ...(['columns', 'line'] as Form[]).map((form) => link('the-control-says-that-records-open', form, {}, { saysOpens: true })),
  link('the-control-says-that-records-open', 'parts', long, { saysOpens: true }),
  ...(['columns', 'line'] as Form[]).map((form) => link('without-links-the-control-keeps-its-words', form, { links: [] }, {
    saysOpens: false, saysOpensBeside: true,
  }, [], linkedBeside)),
  link('with-only-refused-links-the-control-keeps-its-words', 'columns', { links: [false, false, false] }, {
    saysOpens: false, saysOpensBeside: true,
  }, [], linkedBeside),
  link('a-link-of-a-hidden-value-changes-no-control', 'columns', {
    values: [8, 73519, 6], absences: [null, { reason: 'hidden' }, null], links: [null, '/pay/zed-5521', null],
  }, { saysOpens: false, saysOpensBeside: true, scaleKept: true }, [], linkedBeside),
  link('links-taken-away-later', 'columns', {}, {
    saysOpensBefore: true, saysOpens: false, saysOpensBeside: true, linkNamesBefore: allNames, linkNames: {},
  }, [put({ links: [] })], linkedBeside),

  // Set later, refused later, the focus (RV-16).
  link('links-set-later', 'bars', { links: [] }, { linkNamesBefore: {}, linkNames: allNames, linkTargets: toDays },
    [put({ links: linkDays })]),
  link('links-set-later', 'columns', { links: [] }, {
    linkNamesBefore: {}, linkNames: allNames, linkTargets: toDays, saysOpensBefore: false, saysOpens: true,
    saysOpensBeside: true,
  }, [put({ links: linkDays })], linkedBeside),
  // In the same turn the first record gets another address and the second one is refused.
  // A value hidden by a later `set`, with no new list of links (RC-20, RV-16).
  ...every.map((form) => link('the-link-goes-when-its-value-is-hidden-later', form, { links: secret }, {
    linkNamesBefore: allNames, focusBefore: ['link', 1], focusOn: 'part', linkNames: outerNames, linkTargets: outerTargets,
    nowhere: ['zed-5521'], ...hiddenSpace(form),
  }, [focusOn(1), put({ absences: [null, { reason: 'hidden' }, null] })])),
  ...both.map((form) => link('a-link-refused-later', form, {}, {
    linkNamesBefore: allNames, linkNames: outerNames, linkTargets: { 0: `${origin}/days/thu`, 2: toDays[2] },
    rowRefused: [1], markPressSafe: true,
  }, [put({ links: ['/days/thu', false, linkDays[2]] })])),
  ...both.map((form) => link('the-focus-stays-on-the-record-when-the-order-changes', form, { keys: threeKeys }, {
    focusBefore: ['link', 1], focusOn: ['link', 0], linkNames: { 0: 'Tue', 1: 'Wed', 2: 'Mon' },
    linkTargets: movedTargets, nowhere: threeKeys,
  }, [focusOn(1), put(moved)])),
  ...both.map((form) => link('two-alike-records-are-told-apart-by-their-keys', form, alike, {
    focusBefore: ['link', 1], focusOn: ['link', 0], rows: [['Mon', 4], ['Mon', 8]], nowhere: threeKeys.slice(0, 2),
  }, [focusOn(1), put({ values: [4, 8], keys: [threeKeys[1], threeKeys[0]] })])),
  ...both.map((form) => link('a-key-that-occurs-twice-sends-the-focus-to-the-part', form, {
    keys: ['key-zq1', 'key-zq2', 'key-zq2'],
  }, {
    focusBefore: ['link', 1], focusOn: 'part', linkNames: { 0: 'Tue', 1: 'Wed', 2: 'Mon' },
    nowhere: threeKeys.slice(0, 2),
  }, [focusOn(1), put({ ...moved, keys: ['key-zq2', 'key-zq2', 'key-zq1'] })])),
  // Without keys a record is told by its address and its name, or by an address that only it had and has; never by
  // its place.
  ...both.map((form) => link('a-renamed-record-keeps-the-focus-by-its-address', form, {}, {
    focusBefore: ['link', 1], focusOn: ['link', 0], linkNames: { 0: 'Tuesday', 1: 'Wed', 2: 'Mon' },
    linkTargets: movedTargets,
  }, [focusOn(1), put({ labels: ['Tuesday', 'Wed', 'Mon'], values: moved.values, links: moved.links })])),
  ...both.map((form) => link('two-records-of-one-name-and-address-send-the-focus-to-the-part', form, twins, {
    focusBefore: ['link', 1], focusOn: 'part', rows: [['Mon', 4], ['Mon', 8]],
  }, [focusOn(1), put({ values: [4, 8] })])),
  ...both.map((form) => link('one-of-two-alike-records-goes-and-the-focus-goes-to-the-part', form, twins, {
    focusBefore: ['link', 1], focusOn: 'part', rows: [['Mon', 4]],
  }, [focusOn(1), put({ labels: ['Mon'], values: [4], links: ['/days/week'] })])),
  ...both.map((form) => link('an-address-that-two-records-had-finds-none', form, {
    labels: ['Mon', 'Tue'], values: [8, 4], links: ['/days/week', '/days/week'],
  }, {
    focusBefore: ['link', 1], focusOn: 'part', linkNames: { 0: 'Later' },
  }, [focusOn(1), put({ labels: ['Later'], values: [4], links: ['/days/week'] })])),
  ...both.map((form) => link('an-address-that-two-records-have-now-finds-none', form, {}, {
    focusBefore: ['link', 1], focusOn: 'part', linkNames: { 0: 'Mon', 1: 'Later', 2: 'Soon' },
  }, [focusOn(1), put({ labels: ['Mon', 'Later', 'Soon'], links: ['/days/mon', '/days/tue', '/days/tue'] })])),
  ...both.map((form) => link('the-focus-stays-on-the-record-without-keys', form, {}, {
    focusBefore: ['link', 1], focusOn: ['link', 0], linkNames: { 0: 'Tue', 1: 'Wed', 2: 'Mon' }, linkTargets: movedTargets,
  }, [focusOn(1), put({ labels: moved.labels, values: moved.values, links: moved.links })])),
  ...both.map((form) => link('two-records-of-one-name-are-told-apart-by-their-addresses', form, {
    labels: ['Mon', 'Mon'], values: [8, 4], links: ['/days/a', '/days/b'],
  }, {
    focusBefore: ['link', 0], focusOn: ['link', 1], linkTargets: { 0: `${origin}/days/b`, 1: `${origin}/days/a` },
  }, [focusOn(0), put({ values: [4, 8], links: ['/days/b', '/days/a'] })])),
  ...both.map((form) => link('two-records-of-one-address-are-told-apart-by-their-names', form, {
    labels: ['Mon', 'Tue'], values: [8, 4], links: ['/days/week', '/days/week'],
  }, {
    focusBefore: ['link', 0], focusOn: ['link', 1], linkNames: { 0: 'Tue', 1: 'Mon' },
  }, [focusOn(0), put({ labels: ['Tue', 'Mon'], values: [4, 8] })])),
  ...both.map((form) => link('the-focus-leaves-a-link-that-goes', form, {}, {
    focusBefore: ['link', 1], focusOn: 'part', linkNames: outerNames,
  }, [focusOn(1), put({ links: [linkDays[0], false, linkDays[2]] })])),
  link('the-focused-link-stays-in-sight-when-records-come-in-above', 'bars', { keys: threeKeys }, {
    focusBefore: ['link', 1], focusOn: ['link', 5], focusInSight: true, nowhere: threeKeys,
  },[focusOn(1), put(grown)], undefined, 'short'),

  // Split bars and columns: the link is the whole record's.
  ...both.map((form) => link('a-split-record-has-one-link', form, { partLabels: names, values: whole }, {
    linkNames: allNames, linkTargets: toDays, linksInItem: oneEach, marksDrawn: 5, markPressSafe: true,
  })),
  ...both.map((form) => link('a-split-record-with-a-missing-part-keeps-the-link', form, { partLabels: names, values: gap }, {
    linkNames: allNames, linksInItem: oneEach,
  })),
  ...both.map((form) => link('a-split-record-hidden-as-a-whole-has-no-link', form, {
    partLabels: names, values: whole, absences: [null, { hidden: true }, null], links: secret,
  }, { linkNames: outerNames, linkTargets: outerTargets, nowhere: ['zed-5521'], markPressSafe: true, scaleKept: true })),
  ...both.map((form) => link('a-split-record-with-one-hidden-part-keeps-the-link', form, {
    partLabels: names, values: whole, absences: [null, [null, { reason: 'hidden' }], null], links: secret,
  }, {
    linkNames: allNames, linkTargets: { ...outerTargets, 1: `${origin}/pay/zed-5521` }, linksInItem: oneEach,
    markPressSafe: true, scaleKept: true,
  })),
  ...both.map((form) => link('a-split-record-with-all-parts-hidden-has-no-link', form, {
    partLabels: names, values: whole, absences: [null, [{ hidden: true }, { reason: 'hidden' }], null], links: secret,
  }, { linkNames: outerNames, linkTargets: outerTargets, nowhere: ['zed-5521'], markPressSafe: true, scaleKept: true })),
];

/** A chart that is not split, with no list of part names. Its name stands in `standard` with the others. */
const unsplit = (
  id: string,
  form: Form,
  properties: Record<string, unknown>,
  expect: Record<string, unknown>,
  attributes: Record<string, string> = {},
  later?: { properties?: Record<string, unknown>; attributes?: Record<string, string | null> },
) => {
  const lists = Object.keys(expect).filter((key) => Array.isArray(expect[key]));
  return {
    id: `record-chart/split/${id}`,
    contract,
    steps: [
      { do: 'render', attributes: { label: 'Reviews', form, ...attributes }, properties: structuredClone(properties) },
      ...(later ? [{ do: 'set', ...structuredClone(later) }] : []),
    ],
    expect: { ...structuredClone(expect), matchers: Object.fromEntries(lists.map((key) => [key, 'deep-equal' as const])) },
    observeVia: Object.keys(expect),
  };
};

const fourDays = ['Mon', 'Tue', 'Wed', 'Thu'];
const oneHidden = ['Mon', 'Zed clinic', 'Wed'];
const week = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun', 'Later'];
const teams = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I'];
const partly = { used: 9, of: 12, missing: 3 };
const complete = { used: 12, of: 12, missing: 0 };

const unsplitVectors = [
  // Bars and columns that are not split (RC-3 to RC-6).
  unsplit('bars-not-split-say-what-is-not-drawn', 'bars',
    { labels: fourDays, values: [100, null, -40, 50], coverage: [partly, null, null, complete] }, {
      recordMarks: [1, 0, 0, 1], lengths: [1, 0, 0, 0.5], rows: [['Mon', 100], ['Tue', null], ['Wed', -40], ['Thu', 50]],
      whyNot: ['none'], saidNotDrawn: ['Wed'], covered: [[9, 12], null, null, null],
    }),
  unsplit('columns-not-split-with-a-missing-value-and-a-partial-count', 'columns',
    { labels: days, values: [80, null, 100], coverage: [partly, null, complete] }, {
      recordMarks: [1, 0, 1], lengths: [0.8, 0, 1], rows: [['Mon', 80], ['Tue', null], ['Wed', 100]],
      covered: [[9, 12], null, null], namedBeside: [['Mon'], ['Tue']],
    }),
  unsplit('columns-not-split-with-a-value-below-zero', 'columns', { labels: days, values: [8, -4, 6] }, {
    recordMarks: [1, 0, 1], lengths: [1, 0, 0.75], rows: [['Mon', 8], ['Tue', -4], ['Wed', 6]], saidNotDrawn: ['Tue'],
  }),

  // A line (RC-2, RC-4, RC-6).
  unsplit('a-line-breaks-at-a-gap', 'line', { labels: week, values: [8, 9, null, 5, -4, 7, 6, null] }, {
    strokes: [[0, 1], [3], [5, 6]], latestValue: 6, latestName: 'Sun',
  }),
  unsplit('a-line-says-which-records-have-missing-values', 'line',
    { labels: days, values: [8, null, 6], coverage: [partly, null, complete] }, {
      covered: [[9, 12], null, null], namedBeside: [['Mon'], ['Tue']], latestValue: 6,
    }),

  // The name of the chart and of its records (RC-1).
  unsplit('a-missing-name-is-said-with-its-reason', 'bars', {
    labels: ['Mon', null, 'Zed clinic', null], values: [8, 4, 6, 2],
    labelAbsences: [null, { reason: 'unknown' }, { reason: 'hidden' }, null],
  }, {
    chartName: 'Reviews', rows: [['Mon', 8], [null, 4], [null, 6], [null, 2]], nameWhy: ['unknown', 'hidden', 'none'],
    nowhere: ['Zed clinic'],
  }),
  // A hidden name is in no sentence beside the drawing either (RC-2, RC-5, RC-6).
  unsplit('a-hidden-name-is-not-said-among-those-not-drawn', 'columns',
    { labels: oneHidden, values: [8, -4, 6], labelAbsences: [null, { reason: 'hidden' }, null] }, {
      rows: [['Mon', 8], [null, -4], ['Wed', 6]], saidNotDrawn: [null], nowhere: ['Zed clinic'],
    }),
  unsplit('a-hidden-name-is-not-said-beside-the-latest-value', 'line',
    { labels: oneHidden, values: [8, 4, null], labelAbsences: [null, { reason: 'hidden' }, null] }, {
      rows: [['Mon', 8], [null, 4], ['Wed', null]], latestValue: 4, latestName: null, namedBeside: [['Wed']],
      nowhere: ['Zed clinic'],
    }),
  unsplit('a-hidden-name-is-not-said-among-those-with-a-missing-value', 'columns',
    { labels: oneHidden, values: [8, null, 6], labelAbsences: [null, { hidden: true }, null] }, {
      rows: [['Mon', 8], [null, null], ['Wed', 6]], namedBeside: [[null]], nowhere: ['Zed clinic'],
    }),

  // A target (RC-8).
  ...(['columns', 'line'] as Form[]).map((form) => unsplit(`a-target-is-drawn-and-written-${form}`, form,
    { labels: days, values: [8, null, 12] }, { targetDrawn: true, targetWritten: ['Goal', 20] },
    { mark: '20', 'mark-label': 'Goal' })),
  unsplit('a-target-that-cannot-be-used-is-said', 'columns', { labels: days, values: [8, null, 12] },
    { targetDrawn: false, targetRefused: true }, { mark: 'many', 'mark-label': 'Goal' }),

  // The rest (RC-7): H is toned, I has no value.
  unsplit('the-rest-takes-no-toned-record', 'parts', {
    labels: teams, values: [9, 8, 7, 6, 5, 4, 3, 2, null],
    tones: [null, null, null, null, null, null, null, 'warning', null],
  }, { restTakesNoToned: true, restAfterSix: true, restNamed: true, restCounted: true }),

  // A hidden value's partial count says something of it, so it is withheld as well (RV-4, RC-6).
  ...every.flatMap((form) => [
    unsplit(`a-hidden-value-keeps-its-partial-count-back-${form}`, form, {
      labels: days, values: [80, null, 100], absences: [null, { reason: 'hidden' }, null], coverage: [null, withheldCount(), null],
    }, { saidMissing: [], covered: [null, null, null], whyNot: ['hidden'], nowhere: keptBack() }),
    // A number that is given all the same is hidden too (RV-1): no mark, no part of the scale or of the whole, no word.
    unsplit(`a-hidden-number-keeps-its-partial-count-back-${form}`, form, {
      labels: days, values: [80, 207, 100], absences: [null, { hidden: true }, null],
      coverage: [{ used: 9, of: 12, missing: 3 }, withheldCount(), null],
    }, {
      // The count of a value that is in sight stays.
      saidMissing: ['Mon'], covered: [[9, 12], null, null], whyNot: ['hidden'], recordMarks: [1, 0, 1], nowhere: ['207', ...keptBack()],
      ...hiddenSpace(form), ...brokenLine(form),
      ...(form === 'bars' || form === 'columns' ? { lengths: [0.8, 0, 1] } : form === 'parts' ? { shares: [0.44, 0, 0.56] } : {}),
    }),
    // The same where one item of a list says so.
    unsplit(`a-hidden-item-keeps-the-partial-count-back-${form}`, form, {
      labels: days, values: [80, 207, 100], absences: [null, [null, { reason: 'hidden' }, null], null],
      coverage: [null, withheldCount(), null],
    }, { saidMissing: [], covered: [null, null, null], whyNot: ['hidden'], recordMarks: [1, 0, 1], nowhere: ['207', ...keptBack()], ...hiddenSpace(form), ...brokenLine(form) }),
    // Hidden after the count was in sight.
    unsplit(`a-value-hidden-later-takes-its-partial-count-along-${form}`, form, {
      labels: days, values: [80, 207, 100], coverage: [null, withheldCount(), null],
    }, { saidMissing: [], covered: [null, null, null], whyNot: ['hidden'], recordMarks: [1, 0, 1], nowhere: ['207', ...keptBack()], ...hiddenSpace(form), ...brokenLine(form) },
    {}, { properties: { absences: [null, { reason: 'hidden' }, null] } }),
    // Absent for another reason, a value keeps its count (RV-4).
    unsplit(`a-value-absent-for-another-reason-keeps-its-partial-count-${form}`, form, {
      labels: days, values: [80, null, 100], absences: [null, { reason: 'unknown' }, null],
      coverage: [null, { used: 43, of: 57, missing: 14 }, null],
    }, { covered: [null, [43, 57], null] }),
  ]),

  // A tone is told without colour (RC-9).
  ...every.map((form) => unsplit(`a-tone-is-told-without-colour-${form}`, form,
    { labels: fourDays, values: [8, null, 6, 4], tones: ['error', null, 'success', null] },
    { toneWithoutColour: ['error', null, 'success', null] })),

  // No record (RC-11).
  ...(['bars', 'line'] as Form[]).map((form) => unsplit(`no-record-says-the-name-and-the-empty-text-${form}`, form,
    { labels: [], values: [] }, { chartName: 'Reviews', text: ['Nothing reviewed yet'] },
    { empty: 'Nothing reviewed yet' })),

  // A hidden caption is out of sight and still names the chart (RC-1).
  ...every.map((form) => unsplit(`a-hidden-caption-still-names-the-chart-${form}`, form,
    { labels: fourDays, values: [8, null, 6, 4], absences: [null, null, { reason: 'hidden' }, null] },
    { chartName: 'Reviews', captionSeen: false, ...hiddenSpace(form) }, { 'caption-hidden': '' })),
  unsplit('a-caption-hidden-later-still-names-the-chart', 'columns', { labels: days, values: [8, null, 6] },
    { captionSeenBefore: true, captionSeen: false, chartName: 'Reviews' }, {}, { attributes: { 'caption-hidden': '' } }),
  unsplit('a-caption-hidden-later-with-a-value-still-names-the-chart', 'columns', { labels: days, values: [8, null, 6] },
    { captionSeenBefore: true, captionSeen: false, chartName: 'Reviews' }, {}, { attributes: { 'caption-hidden': 'caption-hidden' } }),
  unsplit('a-caption-shown-again-is-seen', 'line', { labels: days, values: [8, null, 6] },
    { captionSeenBefore: false, captionSeen: true, chartName: 'Reviews' }, { 'caption-hidden': '' },
    { attributes: { 'caption-hidden': null } }),
  unsplit('a-hidden-caption-still-names-a-chart-with-no-record', 'parts', { labels: [], values: [] },
    { chartName: 'Reviews', captionSeen: false, text: ['Nothing reviewed yet'] },
    { 'caption-hidden': '', empty: 'Nothing reviewed yet' }),

  // Parts say which records have missing values, and draw nothing for a missing value (RC-6).
  unsplit('parts-say-which-record-has-no-value', 'parts', { labels: days, values: [8, null, 6] },
    { saidMissing: ['Tue'], recordMarks: [1, 0, 1], rows: [['Mon', 8], ['Tue', null], ['Wed', 6]] }),
  unsplit('parts-say-which-records-have-missing-values', 'parts',
    { labels: fourDays, values: [null, 4, 6, null], coverage: [null, partly, complete, null] }, {
      saidMissing: ['Mon', 'Tue', 'Thu'], recordMarks: [0, 1, 1, 0], covered: [null, [9, 12], null, null],
    }),
  unsplit('parts-do-not-say-a-hidden-name-among-those-with-a-missing-value', 'parts',
    { labels: oneHidden, values: [8, null, 6], labelAbsences: [null, { hidden: true }, null] },
    { saidMissing: [null], rows: [['Mon', 8], [null, null], ['Wed', 6]], nowhere: ['Zed clinic'] }),
  // A hidden value is said to be hidden; that a part of it is missing would tell something of it (RV-4).
  unsplit('parts-do-not-say-that-a-hidden-value-is-partial', 'parts', {
    labels: days, values: [null, null, 6], absences: [null, { reason: 'hidden' }, null], coverage: [null, withheldCount(), null],
  }, { saidMissing: ['Mon'], covered: [null, null, null], nowhere: keptBack() }),
  unsplit('parts-with-no-value-at-all-say-every-record', 'parts', { labels: days, values: [null, null, null] },
    { saidMissing: ['Mon', 'Tue', 'Wed'], recordMarks: [0, 0, 0], rows: [['Mon', null], ['Tue', null], ['Wed', null]] }),
  unsplit('parts-name-a-record-of-the-rest-that-has-no-value', 'parts',
    { labels: teams, values: [9, 8, 7, 6, 5, 4, 3, 2, null] }, { saidMissing: ['I'] }),

  // Each part and its list item carry one place and a sign (RC-9).
  unsplit('parts-carry-one-place-and-a-sign', 'parts', { labels: days, values: [8, 4, 6], tones: ['error', 'error', null] },
    { marks: [[0], [1], [2]], itemSeries: [0, 1, 2], partSigns: true }),
  unsplit('parts-without-a-tone-carry-a-sign', 'parts', { labels: days, values: [8, 4, 6] },
    { marks: [[0], [1], [2]], itemSeries: [0, 1, 2], partSigns: true }),
  unsplit('parts-past-the-sixth-keep-a-place-and-a-sign-of-their-own', 'parts', {
    labels: eight, values: [6, 5, 6, 5, 6, 5, 6, 5], tones: [null, 'warning', null, null, null, null, 'success', null],
  }, { marks: all8.map((part) => [part]), itemSeries: [...all8], partSigns: true }),

  // The table of a line is behind a control for the keyboard (RC-2).
  unsplit('a-line-keeps-its-table-behind-a-keyboard-control', 'line', { labels: days, values: [8, null, 6] },
    { foldKeyboard: true, foldCloses: true, rows: [['Mon', 8], ['Tue', null], ['Wed', 6]] }),

  // A line is drawn from zero, and parts show shares of the whole (RC-3). The value set to zero marks where zero is.
  unsplit('a-line-is-drawn-from-zero', 'line', { labels: fourDays, values: [100, null, 110, 105] }, {
    heightsBefore: [0.91, null, 1, 0.95], recordMarks: [1, 0, 1, 1],
    rows: [['Mon', 0], ['Tue', null], ['Wed', 110], ['Thu', 105]],
  }, {}, { properties: { values: [0, null, 110, 105] } }),
  unsplit('a-line-with-every-value-is-drawn-from-zero', 'line', { labels: days, values: [100, 110, 105] }, {
    heightsBefore: [0.91, 1, 0.95],
  }, {}, { properties: { values: [0, 110, 105] } }),
  unsplit('parts-show-shares-of-the-whole', 'parts', { labels: fourDays, values: [6, null, 3, 1] },
    { shares: [0.6, 0, 0.3, 0.1], recordMarks: [1, 0, 1, 1] }),
];

export const recordChartSuite: ConformanceVectorSuite = {
  standard: 'record-chart',
  contract,
  vectors: [
    split('columns-one-order-one-key', 'columns', { values: whole }, {
      keys: 1, key: names, partOrder: names, marks: wholeMarks, lengths: [1, 0.45, 0.55], signsMatch: true,
      coloursMatch: true, images: 0, rows: wholeRows, totals: [11, 5, 6], foldKeyboard: true,
      partLengths: wholePartLengths,
    }),
    split('bars-say-every-part-and-total', 'bars', { values: whole }, {
      keys: 1, key: names, partOrder: names, marks: wholeMarks, lengths: [1, 0.45, 0.55], signsMatch: true,
      rows: wholeRows, totals: [11, 5, 6], partLengths: wholePartLengths,
    }),
    split('order-kept-when-the-first-part-is-zero', 'columns', { values: [[0, 3], [8, 1], [0, 2]] }, {
      key: names, marks: [[1], [0, 1], [1]], signsMatch: true, coloursMatch: true,
      rows: [['Mon', 0, 3], ['Tue', 8, 1], ['Wed', 0, 2]],
    }),
    split('a-part-zero-everywhere-stays-in-the-key', 'columns', { values: [[8, 0], [4, 0], [6, 0]] }, {
      key: names, marks: [[0], [0], [0]], totals: [8, 4, 6],
    }),
    split('a-very-small-part-is-seen-and-signed-or-named', 'columns', {
      partLabels: [...names, 'Blocked', 'Waiting'],
      values: [[250, 0, 0, 0], [497, 1, 1, 1], [250, 0, 0, 0]],
    }, {
      marks: [[0], [0, 1, 2, 3], [0]], marksSeen: true, lengths: [0.5, 1, 0.5], signOrName: true,
    }),
    // Tue is so small beside the others that its two marks make it longer than its total on any plot a page draws.
    split('a-record-too-short-for-its-marks', 'columns', { values: [[50000, 50000], [1, 1], [40000, 10000]] }, {
      marks: [[0, 1], [0, 1], [0, 1]], marksSeen: true, longerSaid: true,
    }),
    split('a-part-small-in-three-records-is-signed-or-named', 'columns', { values: [[600, 1], [600, 1], [600, 1]] }, {
      signOrName: true,
    }),
    split('a-month-of-narrow-columns', 'columns', { labels: month, values: month.map(() => [8, 3]) }, {
      signsMatch: true, namedBeside: [], patternsClear: true,
    }),
    split('a-part-small-in-many-records-is-signed-or-named', 'columns', { labels: month, values: month.map(() => [600, 1]) }, {
      signsMatch: true, signOrName: true,
    }),
    split('the-key-follows-a-narrower-width', 'columns', { labels: month, values: month.map(() => [8, 3]) }, {
      signsMatch: true,
    }, 300),
    split('columns-missing-part-is-not-zero', 'columns', { values: gap }, {
      marks: gapMarks, rows: gapRows, totals: [11, 4, 6], partial: [null, [1, 2], null], namedBeside: [['Tue', 'Sent back']],
      summarySums: [18, 3], summaryPartial: [null, [2, 3]], whyNot: ['none'],
    }),
    split('bars-missing-part-is-not-zero', 'bars', { values: [[8, 3], [4, ''], [6, 0]] }, {
      marks: gapMarks, rows: gapRows, totals: [11, 4, 6], partial: [null, [1, 2], null], whyNot: ['none'],
    }),
    split('columns-say-a-hidden-and-a-missing-part-apart', 'columns', {
      values: [[8, null], [4, 777], [6, 0]], absences: [[null, { reason: 'unknown' }], [null, { reason: 'hidden' }], null],
    }, {
      rows: [['Mon', 8, null], ['Tue', 4, null], ['Wed', 6, 0]], whyNot: ['unknown', 'hidden'], totals: [8, 4, 6],
      partial: [[1, 2], [1, 2], null], namedBeside: [['Mon', 'Sent back'], ['Tue', 'Sent back']], nowhere: ['777'], scaleKept: true,
    }),
    split('unknown-part-says-so', 'bars', { values: gap, absences: [null, [null, { reason: 'unknown' }], null] }, {
      rows: gapRows, whyNot: ['unknown'],
    }),
    split('whole-record-missing', 'columns', { values: [[8, 3], null, [6, 0]] }, {
      marks: [[0, 1], [], [0]], rows: [['Mon', 8, 3], ['Tue', null, null], ['Wed', 6, 0]], totals: [11, null, 6],
      namedBeside: [['Tue']], summaryPartial: [[2, 3], [2, 3]], whyNot: ['none', 'none'],
    }),
    split('a-shorter-list-is-missing', 'bars', { values: [[8, 3], [4], [6, 0]] }, {
      rows: gapRows, totals: [11, 4, 6], partial: [null, [1, 2], null], whyNot: ['none'],
    }),
    // The hidden number is large: a part that scales to it draws every other stack as next to nothing.
    split('hidden-part-counts-nowhere', 'columns', {
      values: [[8, 3], [4, 77777], [6, 0]], texts: [null, ['4', '77,777', '77,781'], null],
      absences: [null, [null, { reason: 'hidden' }], null],
    }, {
      marks: gapMarks, rows: gapRows, totals: [11, 4, 6], partial: [null, [1, 2], null], summarySums: [18, 3],
      nowhere: ['77777', '77,777', '77,781'],
      whyNot: ['hidden'], lengths: [1, 0.36, 0.55], namedBeside: [['Tue', 'Sent back']], drawnLonger: [], scaleKept: true,
    }),
    split('hidden-true-counts-nowhere', 'bars', {
      values: [[8, 3], [4, 777], [6, 0]], texts: [null, ['4', '777'], null], absences: [null, [null, { hidden: true }], null],
    }, {
      marks: gapMarks, rows: gapRows, totals: [11, 4, 6], nowhere: ['777'], whyNot: ['hidden'], scaleKept: true,
    }),
    // NaN and Infinity are given as those numbers.
    split('a-number-that-is-not-finite-counts-nowhere', 'bars', { values: [[8, 3], [4, NaN], [Infinity, 0]] }, {
      marks: [[0, 1], [0], []], rows: [['Mon', 8, 3], ['Tue', 4, null], ['Wed', null, 0]], totals: [11, 4, 0],
      whyNot: ['unreadable', 'unreadable'],
    }),
    split('unreadable-part-is-not-zero', 'bars', { values: [[8, 3], [4, 'many'], [6, 0]] }, {
      marks: gapMarks, rows: gapRows, totals: [11, 4, 6], partial: [null, [1, 2], null], whyNot: ['unreadable'],
    }),
    split('below-zero-part-keeps-its-number', 'columns', { values: [[8, 3], [4, -2], [6, 0]] }, {
      marks: gapMarks, rows: [['Mon', 8, 3], ['Tue', 4, -2], ['Wed', 6, 0]], totals: [11, 4, 6],
      partial: [null, [1, 2], null], namedBeside: [['Tue', 'Sent back']],
    }),
    split('columns-one-sentence', 'columns', { values: whole }, {
      summaryNames: names, summarySums: [18, 4], summaryPartial: [null, null],
    }),
    split('bars-one-sentence', 'bars', { values: whole }, {
      summaryNames: names, summarySums: [18, 4], summaryPartial: [null, null],
    }),
    split('host-wording', 'columns', { values: [[8200, 300], [4100, 100], [6000, 0]], texts: [['8.2k', '300', '8.5k'], null, null] }, {
      rows: [['Mon', '8.2k', 300], ['Tue', 4100, 100], ['Wed', 6000, 0]], totals: ['8.5k', 4200, 6000],
    }),
    split('toned-parts', 'columns', { values: whole, partTones: ['success', 'warning'], tones: ['error', 'error', 'error'] }, {
      markTones: ['success', 'warning'], signsMatch: true, coloursMatch: true,
    }),
    split('two-parts-of-one-tone', 'columns', { values: whole, partTones: ['neutral', 'neutral'] }, {
      markTones: ['neutral', 'neutral'], signsMatch: true,
    }),
    split('a-seventh-part-is-drawn', 'columns', { partLabels: seven, values: sevenOnes }, {
      key: seven, marks: sevenMarks, signsMatch: true, coloursMatch: true, firstColourAgain: true,
    }),
    split('two-parts-of-one-name', 'bars', { partLabels: ['Other', 'Other'], values: whole }, {
      key: ['Other', 'Other'], marks: wholeMarks,
    }),
    split('a-longer-list-is-counted', 'bars', { values: [[8, 3, 5], [4, 1], [6, 0]] }, {
      totals: [11, 5, 6], leftOutCount: 1,
    }),
    split('a-number-is-not-a-list', 'bars', { values: [[8, 3], 5, [6, 0]] }, {
      marks: [[0, 1], [], [0]], rows: [['Mon', 8, 3], ['Tue', null, null], ['Wed', 6, 0]], totals: [11, null, 6],
      whyNot: ['unreadable', 'unreadable'],
    }),
    split('a-part-with-nothing-to-add-has-no-sum', 'bars', { values: [[8, null], [4, null], [6, null]] }, {
      key: names, summarySums: [18, null],
    }),
    split('coverage-stands-with-the-total', 'bars', { values: whole, coverage: [{ used: 9, of: 12, missing: 3 }, null, null] }, {
      partial: [null, null, null], covered: [[9, 12], null, null],
    }),
    split('coverage-beside-a-missing-part', 'bars', {
      values: [[8, 3], [4, null], [null, null]],
      coverage: [{ used: 12, of: 12, missing: 0 }, { used: 9, of: 12, missing: 3 }, { used: 0, of: 5, missing: 5 }],
    }, {
      totals: [11, 4, null], partial: [null, [1, 2], null], covered: [null, [9, 12], [0, 5]], countsToldApart: true,
      summaryOwnPartial: [[1, 2]],
    }),
    split('sentence-says-a-record-is-partial', 'bars', { values: whole, coverage: [{ used: 9, of: 12, missing: 3 }, null, null] }, {
      summaryOwnPartial: [[1, 3]],
    }),
    split('sentence-says-nothing-when-no-record-is-partial', 'bars', {
      values: whole, coverage: [{ used: 12, of: 12, missing: 0 }, null, null],
    }, {
      summaryOwnPartial: [],
    }),
    split('a-part-tone-is-said-in-words', 'bars', {
      partLabels: ['Team A', 'Team B'], values: whole, partTones: ['error', 'urgent'],
    }, {
      toneSaid: ['error', null], markTones: ['error', null], nowhere: ['urgent'],
    }),
    split('coverage-on-columns-names-the-record', 'columns', {
      values: [[8, 3], [4, 3], [6, 0]],
      coverage: [{ used: 9, of: 12, missing: 3 }, { used: 12, of: 12, missing: 0 }, null],
    }, {
      covered: [[9, 12], null, null], namedBeside: [['Mon']], summaryOwnPartial: [[1, 3]],
    }),
    split('an-unknown-entry-for-the-record-is-unknown-for-every-part', 'bars', {
      values: [[8, 3], null, [6, 0]], absences: [null, { reason: 'unknown' }, null],
    }, {
      whyNot: ['unknown', 'unknown'],
    }),
    split('an-entry-for-the-record-hides-every-part', 'columns', {
      values: [[8, 3], [4, 777], [6, 0]], texts: hostTotal, absences: [null, { hidden: true }, null],
    }, {
      marks: [[0, 1], [], [0]], rows: [['Mon', 8, 3], ['Tue', null, null], ['Wed', 6, 0]], totals: [11, null, 6],
      nowhere: ['777', '781'], whyNot: ['hidden', 'hidden'], lengths: [1, 0, 0.55], summarySums: [14, 3],
      summaryPartial: [[2, 3], [2, 3]], scaleKept: true,
    }),
    split('a-hidden-part-drops-the-host-total', 'bars', {
      values: [[8, 3], [4, 777], [6, 0]], texts: hostTotal, absences: [null, [null, { hidden: true }], null],
    }, {
      rows: gapRows, totals: [11, 4, 6], partial: [null, [1, 2], null], nowhere: ['777', '781'], lengths: [1, 0.36, 0.55],
      summarySums: [18, 3], scaleKept: true,
    }),
    split('a-hidden-record-drops-the-host-total', 'bars', {
      values: [[8, 3], [4, 77777], [6, 0]], texts: [null, ['4', '77,777', '77781'], null], absences: [null, { hidden: true }, null],
    }, {
      rows: [['Mon', 8, 3], ['Tue', null, null], ['Wed', 6, 0]], totals: [11, null, 6], nowhere: ['77777', '77,777', '77781'],
      lengths: [1, 0, 0.55], summarySums: [14, 3], drawnLonger: [], scaleKept: true,
    }),
    // A small hidden number: a part that adds up the record itself writes 781, with no group sign to hide it.
    split('a-hidden-record-gives-no-total-of-its-own', 'bars', {
      values: [[8, 3], [4, 777], [6, 0]], texts: hostTotal, absences: [null, { hidden: true }, null],
    }, {
      rows: [['Mon', 8, 3], ['Tue', null, null], ['Wed', 6, 0]], totals: [11, null, 6], nowhere: ['777', '781'],
      scaleKept: true,
    }),
    split('a-record-with-no-total-drops-the-host-total', 'bars', {
      values: [[8, 3], null, [6, 0]], texts: [null, ['', '', '9.9k'], null],
    }, {
      totals: [11, null, 6], nowhere: ['9.9k'],
    }),
    split('an-empty-list-of-part-names-is-none', 'columns', { partLabels: [], values: plain }, {
      keys: 0, rows: plainRows,
    }),
    split('a-line-ignores-part-names', 'line', { values: plain }, {
      rows: plainRows, nowhere: names,
    }),
    split('parts-ignore-part-names', 'parts', { values: plain }, {
      rows: plainRows, nowhere: names,
    }),
    split('record-tones-give-parts-no-tone', 'bars', { values: whole, tones: ['error', 'success', 'warning'] }, {
      markTones: [null, null], toneSaid: [null, null],
    }),
    split('markup-in-host-text-is-text', 'bars', {
      partLabels: ['<b>Passed</b>', '<img src=x>'], values: whole, texts: [['<i>8</i><ellipse></ellipse>', '3'], null, null],
    }, {
      key: ['<b>Passed</b>', '<img src=x>'], partOrder: ['<b>Passed</b>', '<img src=x>'],
      rows: [['Mon', '<i>8</i><ellipse></ellipse>', 3], ['Tue', 4, 1], ['Wed', 6, 0]], noElement: ['b', 'i', 'img', 'ellipse'],
    }),
    split('a-hidden-record-shows-no-count', 'bars', {
      values: whole, absences: [null, { hidden: true }, null],
      coverage: [null, withheldCount(), null],
    }, {
      covered: [null, null, null], summaryOwnPartial: [], nowhere: keptBack(), scaleKept: true,
    }),
    split('a-hidden-part-hides-the-count-of-its-record', 'bars', {
      values: whole, absences: [null, [null, { reason: 'hidden' }], null],
      coverage: [{ used: 9, of: 12, missing: 3 }, withheldCount(), null],
    }, {
      partial: [null, [1, 2], null], covered: [[9, 12], null, null], summaryOwnPartial: [[1, 3]], nowhere: keptBack(), scaleKept: true,
    }),
    split('a-hidden-first-part-hides-the-count-of-its-record', 'bars', {
      values: whole, absences: [null, [{ reason: 'hidden' }, null], null], coverage: [null, withheldCount(), null],
    }, {
      partial: [null, [1, 2], null], covered: [null, null, null], summaryOwnPartial: [], nowhere: keptBack(), scaleKept: true,
    }),
    split('a-hidden-middle-part-hides-the-count-of-its-record', 'bars', {
      partLabels: [...names, 'Waiting'], values: [[8, 3, 1], [4, 2, 1], [6, 0, 2]],
      absences: [null, [null, { hidden: true }, null], null], coverage: [null, withheldCount(), null],
    }, {
      partial: [null, [2, 3], null], covered: [null, null, null], summaryOwnPartial: [], nowhere: keptBack(), scaleKept: true,
    }),
    hiddenLater(split('a-part-hidden-later-takes-the-count-along', 'bars', {
      values: whole, coverage: [null, withheldCount(), null],
    }, {
      partial: [null, [1, 2], null], covered: [null, null, null], summaryOwnPartial: [], nowhere: keptBack(), scaleKept: true,
      marks: gapMarks, lengths: [1, 0.36, 0.55], totals: [11, 4, 6],
      rows: gapRows, whyNot: ['hidden'], summarySums: [18, 3], summaryPartial: [null, [2, 3]],
    })),
    // A host that keeps a hidden number to itself gives null in its place: the count is withheld all the same.
    split('a-hidden-null-shows-no-count', 'bars', {
      values: [[8, 3], null, [6, null]], absences: [null, { hidden: true }, [null, { hidden: true }]],
      coverage: [null, withheldCount(), withheldCount()],
    }, {
      covered: [null, null, null], summaryOwnPartial: [], nowhere: keptBack(),
    }),
    // The two spellings of hidden stand the other way round from the two cases above.
    split('columns-give-no-count-of-a-hidden-record', 'columns', {
      values: whole, absences: [{ reason: 'hidden' }, [null, { hidden: true }], null],
      coverage: [withheldCount(), withheldCount(), null],
    }, {
      namedBeside: [['Mon'], ['Tue', 'Sent back']], covered: [null, null, null], summaryOwnPartial: [],
      nowhere: keptBack(), scaleKept: true,
    }),
    split('a-count-stays-when-a-figure-is-absent-for-another-reason', 'bars', {
      values: [[8, 3], [4, null], null], absences: [null, [null, { reason: 'unknown' }], { reason: 'unknown' }],
      coverage: [null, { used: 43, of: 57, missing: 14 }, { used: 0, of: 5, missing: 5 }],
    }, {
      covered: [null, [43, 57], [0, 5]], summaryOwnPartial: [[1, 2]],
    }),
    split('columns-name-a-record-once-for-both-counts', 'columns', {
      values: gap, coverage: [null, { used: 9, of: 12, missing: 3 }, null],
    }, {
      namedBeside: [['Tue', 'Sent back']], partial: [null, [1, 2], null], covered: [null, [9, 12], null], countsToldApart: true,
    }),
    split('a-hidden-record-tells-nothing-of-its-list', 'bars', {
      values: [[8, 3], [4, 'many', 555], [6, 'lots']],
      absences: [null, { reason: 'hidden' }, [null, { hidden: true }]],
    }, {
      leftOutCount: 0, whyNot: ['hidden', 'hidden', 'hidden'], nowhere: ['many', '555', 'lots'], scaleKept: true,
    }),
    // The same on columns, with the other spelling of hidden and a wording that is not a list.
    split('columns-hidden-record-tells-nothing-of-its-list', 'columns', {
      values: [[8, 3], [4, 'many', 555], [6, 0]], absences: [null, { hidden: true }, null], texts: ['999', null, null],
    }, {
      leftOutCount: 0, whyNot: ['hidden', 'hidden'], totals: [11, null, 6], nowhere: ['many', '555', '999'], scaleKept: true,
    }),
    // A line and parts take no list: what was given must still not be shown where an item of the entry says hidden.
    split('a-line-shows-nothing-given-where-hidden', 'line', {
      values: [8, [4, 777], [6, 888]], absences: [null, [null, { hidden: true }], { hidden: true }],
    }, {
      rows: [['Mon', 8], ['Tue', null], ['Wed', null]], nowhere: ['777', '888'],
    }),
    split('parts-show-nothing-given-where-hidden', 'parts', {
      values: [8, [4, 777], 6], absences: [null, [null, { reason: 'hidden' }], null],
    }, {
      rows: [['Mon', 8], ['Tue', null], ['Wed', 6]], nowhere: ['777'],
    }),
    // Wed has a list too, with no item that says hidden: its number is shown.
    ...([['', 'bars'], ['-on-columns', 'columns'], ['-on-a-line', 'line'], ['-on-parts', 'parts']] as const).map(([on, form]) =>
      split(`a-hidden-item-hides-a-readable-value${on}`, form, {
        partLabels: form === 'bars' || form === 'columns' ? [] : names,
        values: [8, 777, 6], absences: [null, [null, { hidden: true }], [{ reason: 'unknown' }]],
      }, {
        rows: [['Mon', 8], ['Tue', null], ['Wed', 6]], whyNot: ['hidden'], nowhere: ['777'], ...hiddenSpace(form),
      })),
    // The item that says hidden stands behind one with another reason.
    ...([['', 'bars'], ['-on-columns', 'columns'], ['-on-a-line', 'line'], ['-on-parts', 'parts']] as const).map(([on, form]) =>
      split(`a-hidden-item-behind-another-reason-hides-the-value${on}`, form, {
        partLabels: form === 'bars' || form === 'columns' ? [] : names,
        values: [8, 777, 6], absences: [null, [{ reason: 'unknown' }, { reason: 'hidden' }], null],
        coverage: [null, withheldCount(), null],
      }, {
        rows: [['Mon', 8], ['Tue', null], ['Wed', 6]], whyNot: ['hidden'], covered: [null, null, null], nowhere: ['777', ...keptBack()],
        ...hiddenSpace(form),
      })),
    split('a-list-without-a-hidden-item-gives-no-reason', 'bars', {
      partLabels: [], values: [8, null, 6], absences: [null, [{ reason: 'unknown' }], null],
    }, {
      whyNot: ['none'],
    }),
    split('a-wording-that-is-not-a-list-is-none', 'bars', { values: whole, texts: ['999', null, null] }, {
      rows: wholeRows, totals: [11, 5, 6], nowhere: ['999'],
    }),
    split('a-list-of-wordings-is-none-on-a-line', 'line', { values: plain, texts: [['999', '998'], null, null] }, {
      rows: plainRows, nowhere: ['999', '998'],
    }),
    ...linkVectors,
    ...unsplitVectors,

    // A record whose name is hidden counts as one without a tone (RV-2, RC-7).
    ...every.map((form) => split(`only-a-hidden-name-takes-the-record-tone-${form}`, form, {
      partLabels: [], values: plain, labels: ['Zed clinic', null, 'Wed'],
      labelAbsences: [{ reason: 'hidden' }, { reason: 'unknown' }, null], tones: ['error', 'warning', 'success'],
    }, {
      recordTonesMarked: [[null, null], ['warning', 'warning'], ['success', 'success']],
      recordToneSaid: [null, 'warning', 'success'], recordLooksToned: [false, true, true], nowhere: ['error', 'Zed clinic'],
    })),
  ],
};
