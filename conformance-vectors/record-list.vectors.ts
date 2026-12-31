/**
 * Behavioral conformance vectors for the note lines and the action of a Record List row (RL-10 to RL-13), and for what
 * is set on a row after it is drawn (RV-16), and for the page's own elements in a row (RL-14, RV-18). And for what a list
 * with no record says (RL-5).
 * Steps and keys: `record-list-harness-contract.md`.
 */
import type { ConformanceVectorSuite } from './schema.js';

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
  kind: 'link' | 'holder' | 'button' | 'badge' | 'field' | 'drawing' | 'image' | 'closed',
  more: { words?: string; name?: string; href?: string; decoration?: boolean } = {},
) => ({ id, slot, kind, ...more });

/** A row with the page's own elements, and what the page does to them after it is drawn. */
const withElements = (
  id: string,
  attributes: Record<string, string>,
  elements: ReturnType<typeof el>[],
  expect: Record<string, unknown>,
  after: { do: string; element?: string; words?: string; attributes?: Record<string, string>; properties?: Record<string, unknown> }[] = [],
  properties: Record<string, unknown> = {},
) => {
  const lists = Object.keys(expect).filter((key) => Array.isArray(expect[key]));
  return {
    id: `record-list/row/${id}`,
    contract,
    steps: [{ do: 'render', width: 800, attributes, properties, elements }, ...after],
    expect: { ...expect, matchers: Object.fromEntries(lists.map((key) => [key, 'deep-equal' as const])) },
    observeVia: Object.keys(expect),
  };
};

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
    row('an-address-with-a-user-name-is-no-link', { action: 'Review', 'action-href': 'https://someone@other.example/reviews/7' }, {}, {
      tabStops: [], text: ['Review'], saysRefused: true, pressAction: null,
    }),
    row('an-address-with-a-password-alone-is-no-link', { action: 'Review', 'action-href': 'https://:secret@other.example/reviews/7' }, {}, {
      tabStops: [], text: ['Review'], saysRefused: true, pressAction: null,
    }),
    row('user-name-link-object-is-no-link', { action: 'Review' }, {
      actionLink: { kind: 'address', state: 'resolved', href: 'https://someone@other.example/reviews/7' },
    }, { tabStops: [], pressAction: null }),
    row('password-only-link-object-is-no-link', { action: 'Review' }, {
      actionLink: { kind: 'address', state: 'resolved', href: 'https://:secret@other.example/reviews/7' },
    }, { tabStops: [], pressAction: null }),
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
  ],
};
