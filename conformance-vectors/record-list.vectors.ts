/**
 * Behavioral conformance vectors for the note lines and the action of a Record List row (RL-10 to RL-13), and for what
 * is set on a row after it is drawn (RV-16). Steps and keys: `record-list-harness-contract.md`.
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
      tabStops: [title, own], nested: false, textInOrder: [title, 'New', '3 days', 'Review'], pressAction: '/reviews/7',
      pressRowSafe: true, rowPressIsLink: true, actionClear: true,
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
    row('hidden-title-set-later', {}, {}, {
      noText: [title], saysHidden: true,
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
    row('another-site-shows-its-origin', { action: 'Review', 'action-href': '//other.example/reviews/7' }, {}, {
      tabStops: [own], text: ['https://other.example'],
    }),
    row('narrow-screen-keeps-the-action', { ...both, title: long, note: 'In checkout, a change that waits for one person to read it' }, {}, {
      sideScroll: false, actionShown: true, actionBigEnough: true, tabStops: [long, `Review: ${long}`],
      pressRowSafe: true, actionClear: true, textInOrder: [long, 'Review'],
    }, 320),
  ],
};
