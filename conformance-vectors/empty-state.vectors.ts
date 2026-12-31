/**
 * Behavioral conformance vectors for the empty page or panel (EP-1 to EP-8).
 * Steps and keys: `empty-state-harness-contract.md`.
 */
import type { ConformanceStep, ConformanceVectorSuite } from './schema.js';

const contract = '@webeverything/empty-state';

type Attributes = Record<string, string | null>;
type Thing = { kind: 'button' | 'link' | 'element' | 'text'; id?: string; words: string };
type Part = { id: string; attributes: Attributes; content?: Thing[] };
/** An element of the page outside the parts. `in: 'document'`: outside the tree in which the parts stand. */
type Other = { id: string; words: string; in?: 'document' };
type Page = { lang?: string; room?: 'narrow'; script?: 'not run'; others?: Other[]; tree?: 'shadow' };

const reasons = [
  'none', 'no-match', 'part', 'unread', 'withheld', 'reading', 'not-connected', 'not-chosen',
] as const;
type Reason = (typeof reasons)[number];
const camel: Record<Reason, string> = {
  none: 'noneLabel', 'no-match': 'noMatchLabel', part: 'partLabel', unread: 'unreadLabel', withheld: 'withheldLabel',
  reading: 'readingLabel', 'not-connected': 'notConnectedLabel', 'not-chosen': 'notChosenLabel',
};

const part = (attributes: Attributes, content?: Thing[], id = 'one'): Part => (
  { id, attributes, ...(content === undefined ? {} : { content }) });
const render = (parts: Part[], page: Page = {}): ConformanceStep => (
  { do: 'render', part: 'empty-state', parts, ...page });
/** One part with the label "Orders" and the settings of the case. */
const orders = (more: Attributes, content?: Thing[], page: Page = {}) => render(
  [part({ label: 'Orders', ...more }, content)], page);
/** One part with these settings and no others. */
const bare = (attributes: Attributes, content?: Thing[], page: Page = {}) => render([part(attributes, content)], page);
/** One part for each reason, all with the same label. */
const eight = (page: Page = {}, attributes: (reason: Reason) => Attributes = () => ({})) => render(
  reasons.map((reason) => part({ label: 'Orders', reason, ...attributes(reason) }, undefined, reason)), page);

const change = (attributes: Attributes, on = 'one'): ConformanceStep => ({ do: 'change', on, attributes });
const set = (property: string, to: string | number | null, on = 'one'): ConformanceStep => (
  { do: 'set', on, property, to });
const together = (...steps: ConformanceStep[]): ConformanceStep => ({ do: 'together', steps });
const language = (to: string): ConformanceStep => ({ do: 'language', to });
const read = (...of: string[]): ConformanceStep => ({ do: 'read', of });
const run: ConformanceStep = { do: 'run' };
const add = (thing: Thing, on = 'one'): ConformanceStep => ({ do: 'add', on, thing });
const focus = (on: string): ConformanceStep => ({ do: 'focus', on });
const activate = (on: string): ConformanceStep => ({ do: 'activate', on, with: 'click' });

const button = (id: string, words: string): Thing => ({ kind: 'button', id, words });
const link = (id: string, words: string): Thing => ({ kind: 'link', id, words });
const element = (id: string, words: string): Thing => ({ kind: 'element', id, words });
const words = (text: string): Thing => ({ kind: 'text', words: text });
/** The characters that nobody can see: zero-width space, non-joiner, joiner, word joiner, no-break mark, soft hyphen. */
const unseen = ['\u200B', '\u200C', '\u200D', '\u2060', '\uFEFF', '\u00AD'];
/** Each of them alone, and a mix of them with blanks. */
const nothingToSee = [...unseen, ` ${unseen.join(' ')} `];
/** Letters with one such character between each two. */
const between = (letters: string) => [...letters].map((letter, i) => (i === 0 ? '' : unseen[(i - 1) % 6]) + letter).join('');
const addFirst = link('add', 'Add the first order');
const help = link('help', 'How orders come in');
const retry = button('retry', 'Try again');
const put = (other: Other): ConformanceStep => ({ do: 'put', other });
const ordersTitle: Other = { id: 'orders-title', words: 'Orders' };
/** One part with no label and this reference, beside these elements of the page. */
const referred = (reference: string, others: Other[], more: Page = {}) => bare(
  { reason: 'none', 'aria-labelledby': reference }, undefined, { others, ...more });

/* The part's own words, as codes. A driver turns them into the words of the implementation. */
const own = (reason: Reason) => ({ own: reason });
/** Words of the page, as they are. */
const page = (text: string) => ({ page: text });
/** An element of the page, by its `id`. */
const child = (id: string) => ({ child: id });
const title = page('Orders');
const heading = (level: number, text = 'Orders') => ({ level, words: text });
const told = (setting: 'reason' | 'label', id = 'one') => ({ part: id, setting });

const one = (id: string, steps: ConformanceStep[], expect: Record<string, unknown>) => {
  const deep = Object.keys(expect).filter((k) => typeof expect[k] === 'object' && expect[k] !== null);
  return {
    id: `empty-state/part/${id}`,
    contract,
    steps,
    expect: { ...expect, matchers: Object.fromEntries(deep.map((k) => [k, 'deep-equal' as const])) },
    observeVia: Object.keys(expect),
  };
};

/** A reason of its own: the title, the part's words, nothing told. */
const says = (reason: Reason) => one(`the-reason-${reason}`, [orders({ reason })], {
  seen: [[title, own(reason)]], told: [[title, own(reason)]], warnings: [],
});

/** The page's own words for one reason stand in place of the part's. */
const ownWords = (reason: Reason, text: string) => one(`the-page-words-for-${reason}`, [
  orders({ reason, [`${reason}-label`]: text }),
], { seen: [[title, page(text)]], told: [[title, page(text)]], marked: ['page'], warnings: [] });

const longWord = 'Pneumonoultramicroscopicsilicovolcanoconiosisandthensomemorelettersthatneverbreakanywhere';
const longText = `${'Orders show here as soon as one is placed by a customer. '.repeat(4)}${longWord}`;
const markup = { label: '<b>Orders</b>', text: '<i>Soon</i>', 'none-label': '<img src=x>' };

export const emptyStateSuite: ConformanceVectorSuite = {
  standard: 'empty-state',
  contract,
  vectors: [
    // EP-1 and EP-4: what it is, and the order.
    one('title-reason-sentence-and-children-in-order', [
      orders({ reason: 'none', text: 'Nothing has been placed this week.' }, [addFirst, help]),
    ], {
      seen: [[title, own('none'), page('Nothing has been placed this week.'), child('add'), child('help')]],
      told: [[title, own('none'), page('Nothing has been placed this week.'), child('add'), child('help')]],
      heading: [heading(3)], warnings: [],
    }),
    one('without-text-there-is-no-sentence', [orders({ reason: 'none' }, [addFirst])], {
      seen: [[title, own('none'), child('add')]], heading: [heading(3)], warnings: [],
    }),
    one('without-a-label-the-reason-comes-first', [bare({ reason: 'none', 'heading-level': '2' }, [addFirst])], {
      seen: [[own('none'), child('add')]], heading: [null], warnings: [told('label')],
    }),
    one('text-without-a-label', [bare({ reason: 'none', text: 'Nothing yet.' })], {
      seen: [[own('none'), page('Nothing yet.')]], heading: [null], warnings: [told('label')],
    }),
    one('an-empty-label-gives-no-heading', [bare({ label: '', reason: 'none' })], {
      seen: [[own('none')]], heading: [null], warnings: [told('label')],
    }),
    one('a-label-of-blanks-gives-no-heading', [bare({ label: '   ', reason: 'none' })], {
      seen: [[own('none')]], heading: [null], warnings: [told('label')],
    }),
    one('a-label-that-nobody-can-see-gives-no-heading', [
      render(nothingToSee.map((label, i) => part({ label, reason: 'none' }, undefined, `p${i}`))),
    ], {
      seen: nothingToSee.map(() => [own('none')]), heading: nothingToSee.map(() => null),
      warnings: nothingToSee.map((_, i) => told('label', `p${i}`)),
    }),
    one('a-label-with-unseen-characters-between-letters-is-kept', [
      bare({ label: between('Ordersx'), reason: 'none', 'none-label': between('Nothing') }),
    ], {
      seen: [[page(between('Ordersx')), page(between('Nothing'))]], heading: [heading(3, between('Ordersx'))],
      warnings: [],
    }),
    one('a-label-taken-away-takes-the-heading', [
      orders({ reason: 'none' }), read('heading', 'warnings'), change({ label: null }),
    ], {
      readings: [{ heading: [heading(3)], warnings: [] }], seen: [[own('none')]], heading: [null],
      warnings: [told('label')],
    }),
    one('a-label-that-comes-later-draws-the-heading', [
      bare({ reason: 'none' }), read('heading', 'warnings'), change({ label: 'Orders' }),
    ], {
      readings: [{ heading: [null], warnings: [told('label')] }], seen: [[title, own('none')]], heading: [heading(3)],
      warnings: [told('label')],
    }),
    one('a-label-set-in-the-same-turn-is-not-missed', [
      together(bare({ reason: 'none' }), change({ label: 'Orders' })),
    ], { seen: [[title, own('none')]], heading: [heading(3)], warnings: [], drawings: [[[title, own('none')]]] }),
    // EP-4: without a label, a reference to words of the page spares the warning and draws no heading.
    one('a-reference-instead-of-a-label', [referred('orders-title', [ordersTitle])], {
      seen: [[own('none')]], heading: [null], warnings: [],
    }),
    one('a-reference-to-no-element-is-told', [referred('gone', [ordersTitle])], {
      heading: [null], warnings: [told('label')],
    }),
    one('a-reference-to-an-element-without-words-is-told', [
      referred('orders-title', [{ id: 'orders-title', words: '   ' }]),
    ], { heading: [null], warnings: [told('label')] }),
    one('one-of-several-references-is-enough', [referred('gone orders-title', [ordersTitle])], {
      heading: [null], warnings: [],
    }),
    one('a-reference-in-the-parts-own-tree', [referred('orders-title', [ordersTitle], { tree: 'shadow' })], {
      heading: [null], warnings: [],
    }),
    one('a-reference-into-another-tree-is-told', [
      referred('orders-title', [{ ...ordersTitle, in: 'document' }], { tree: 'shadow' }),
    ], { heading: [null], warnings: [told('label')] }),
    one('a-referenced-heading-that-comes-in-the-same-turn', [
      together(referred('orders-title', []), put(ordersTitle)),
    ], { seen: [[own('none')]], heading: [null], warnings: [] }),
    one('a-reference-that-comes-to-lead-nowhere-is-told', [
      referred('orders-title', [ordersTitle]), read('warnings'), change({ 'aria-labelledby': 'gone' }),
    ], { readings: [{ warnings: [] }], heading: [null], warnings: [told('label')] }),
    one('a-reference-taken-away-is-told', [
      referred('orders-title', [ordersTitle]), read('warnings'), change({ 'aria-labelledby': null }),
    ], { readings: [{ warnings: [] }], heading: [null], warnings: [told('label')] }),
    one('a-label-taken-away-leaves-the-reference', [
      orders({ reason: 'none', 'aria-labelledby': 'orders-title' }, undefined, { others: [ordersTitle] }),
      read('heading'), change({ label: null }),
    ], { readings: [{ heading: [heading(3)] }], seen: [[own('none')]], heading: [null], warnings: [] }),
    one('a-label-beside-a-reference-is-the-heading', [
      orders({ reason: 'none', 'aria-labelledby': 'stock' }, undefined, { others: [{ id: 'stock', words: 'Stock' }] }),
    ], { seen: [[title, own('none')]], heading: [heading(3)], warnings: [] }),
    one('heading-level-2', [orders({ reason: 'none', 'heading-level': '2' })], { heading: [heading(2)] }),
    one('heading-level-6', [orders({ reason: 'none', 'heading-level': '6' })], { heading: [heading(6)] }),
    one('heading-level-below-2-is-3', [orders({ reason: 'none', 'heading-level': '1' })], { heading: [heading(3)] }),
    one('heading-level-above-6-is-3', [orders({ reason: 'none', 'heading-level': '7' })], { heading: [heading(3)] }),
    one('heading-level-that-is-no-number-is-3', [orders({ reason: 'none', 'heading-level': 'two' })], {
      heading: [heading(3)],
    }),
    one('heading-level-that-is-not-whole-is-3', [orders({ reason: 'none', 'heading-level': '2.5' })], {
      heading: [heading(3)],
    }),
    one('a-heading-level-that-changes', [
      orders({ reason: 'none', 'heading-level': '2' }), read('heading'), change({ 'heading-level': '4' }),
    ], { readings: [{ heading: [heading(2)] }], heading: [heading(4)] }),
    one('two-parts-with-one-label', [
      render([part({ label: 'Orders', reason: 'none' }), part({ label: 'Orders', reason: 'unread' }, undefined, 'two')]),
    ], {
      seen: [[title, own('none')], [title, own('unread')]], heading: [heading(3), heading(3)], labelIds: [],
      warnings: [],
    }),
    one('two-children-keep-their-order', [orders({ reason: 'none' }, [help, addFirst])], {
      seen: [[title, own('none'), child('help'), child('add')]], children: [['help', 'add']],
      controls: [['help', 'add']],
    }),
    one('the-part-draws-no-control', [orders({ reason: 'unread' })], { seen: [[title, own('unread')]], controls: [[]] }),
    one('the-action-is-the-control-of-the-page', [orders({ reason: 'unread' }, [retry]), activate('retry')], {
      controls: [['retry']], presses: ['retry'],
    }),

    // EP-2: the reason, and when it counts.
    ...reasons.map(says),
    one('an-unknown-reason-is-unread', [orders({ reason: 'missing' })], {
      seen: [[title, own('unread')]], warnings: [told('reason')], tone: ['warning'],
    }),
    one('an-empty-reason-is-unread', [orders({ reason: '' })], {
      seen: [[title, own('unread')]], warnings: [told('reason')], tone: ['warning'],
    }),
    one('no-reason-is-unread', [orders({})], {
      seen: [[title, own('unread')]], warnings: [told('reason')], tone: ['warning'],
    }),
    one('a-reason-is-told-once', [
      orders({ reason: 'missing' }), read('warnings'), change({ text: 'Soon.' }), language('de'),
    ], {
      readings: [{ warnings: [told('reason')] }], seen: [[title, own('unread'), page('Soon.')]],
      warnings: [told('reason')],
    }),
    one('a-reason-taken-away-is-unread', [
      orders({ reason: 'none' }), read('seen', 'warnings'), change({ reason: null }),
    ], {
      readings: [{ seen: [[title, own('none')]], warnings: [] }], seen: [[title, own('unread')]],
      warnings: [told('reason')],
    }),
    one('a-reason-set-in-the-same-turn', [together(orders({}), change({ reason: 'none' }))], {
      seen: [[title, own('none')]], drawings: [[[title, own('none')]]], warnings: [], said: [],
    }),
    one('a-bad-reason-set-right-in-the-same-turn', [
      orders({ reason: 'none' }), together(change({ reason: 'missing' }), change({ reason: 'withheld' })),
    ], {
      seen: [[title, own('withheld')]], drawings: [[[title, own('none')], [title, own('withheld')]]], warnings: [],
    }),
    one('a-reason-set-after-the-turn', [
      orders({}), read('seen', 'warnings'), change({ reason: 'none' }),
    ], {
      readings: [{ seen: [[title, own('unread')]], warnings: [told('reason')] }], seen: [[title, own('none')]],
      warnings: [told('reason')],
    }),
    one('a-reason-that-changes', [
      orders({ reason: 'none' }), read('seen'), change({ reason: 'no-match' }), read('seen'), change({ reason: 'part' }),
      read('seen'), change({ reason: 'unread' }), read('seen'), change({ reason: 'withheld' }), read('seen'),
      change({ reason: 'reading' }), read('seen'), change({ reason: 'not-connected' }), read('seen'),
      change({ reason: 'not-chosen' }),
    ], {
      readings: reasons.slice(0, 7).map((reason) => ({ seen: [[title, own(reason)]] })),
      seen: [[title, own('not-chosen')]], warnings: [],
    }),

    // EP-3: the words.
    one('eight-reasons-worded-differently', [eight()], {
      seen: reasons.map((reason) => [title, own(reason)]), alike: [], digits: reasons.map(() => ''),
    }),
    one('the-words-in-german', [eight({ lang: 'de' })], {
      seen: reasons.map((reason) => [title, own(reason)]), alike: [], marked: reasons.map(() => 'page'),
    }),
    one('text-never-replaces-the-reason', [orders({ reason: 'unread', text: 'All is well.' })], {
      seen: [[title, own('unread'), page('All is well.')]], told: [[title, own('unread'), page('All is well.')]],
    }),
    ownWords('none', 'No orders yet'),
    ownWords('no-match', 'No order matches your filter'),
    ownWords('part', 'Nothing in what was read'),
    ownWords('unread', 'We could not get your orders'),
    ownWords('withheld', 'You are not given these orders'),
    ownWords('reading', 'Fetching orders'),
    ownWords('not-connected', 'No shop is linked'),
    ownWords('not-chosen', 'Pick an order'),
    one('words-for-another-reason-are-not-shown', [
      orders({ reason: 'none', 'unread-label': 'Failed', 'no-match-label': 'No match' }),
    ], { seen: [[title, own('none')]], told: [[title, own('none')]] }),
    one('reading-takes-no-words-for-nothing', [
      orders({ reason: 'reading', 'none-label': 'No orders yet' }),
    ], { seen: [[title, own('reading')]], drawings: [[[title, own('reading')]]] }),
    one('unread-label-with-an-unknown-reason', [orders({ reason: 'missing', 'unread-label': 'Failed' })], {
      seen: [[title, page('Failed')]], warnings: [told('reason')],
    }),
    one('unread-label-with-an-empty-reason', [orders({ reason: '', 'unread-label': 'Failed' })], {
      seen: [[title, page('Failed')]], warnings: [told('reason')],
    }),
    one('unread-label-with-no-reason', [orders({ 'unread-label': 'Failed' })], {
      seen: [[title, page('Failed')]], warnings: [told('reason')],
    }),
    one('emptied-words-give-the-parts-own', [
      orders({ reason: 'none', 'none-label': 'No orders yet' }), read('seen'), change({ 'none-label': '' }),
    ], { readings: [{ seen: [[title, page('No orders yet')]] }], seen: [[title, own('none')]] }),
    one('blank-words-give-the-parts-own', [
      orders({ reason: 'none', 'none-label': 'No orders yet' }), read('seen'), change({ 'none-label': '  ' }),
    ], { readings: [{ seen: [[title, page('No orders yet')]] }], seen: [[title, own('none')]] }),
    one('words-that-nobody-can-see-give-the-parts-own', [
      render(nothingToSee.map((_, i) => part(
        { label: 'Orders', reason: 'none', 'none-label': 'No orders yet' }, undefined, `p${i}`))),
      read('seen'), ...nothingToSee.map((text, i) => change({ 'none-label': text }, `p${i}`)),
    ], {
      readings: [{ seen: nothingToSee.map(() => [title, page('No orders yet')]) }],
      seen: nothingToSee.map(() => [title, own('none')]),
    }),
    one('words-taken-away-give-the-parts-own', [
      orders({ reason: 'unread', 'unread-label': 'Failed' }), read('seen'), change({ 'unread-label': null }),
    ], { readings: [{ seen: [[title, page('Failed')]] }], seen: [[title, own('unread')]] }),
    one('the-old-words-go-with-the-old-reason', [
      orders({ reason: 'none', 'none-label': 'No orders yet' }), read('seen'), change({ reason: 'unread' }),
      read('seen'), change({ reason: 'none' }),
    ], {
      readings: [{ seen: [[title, page('No orders yet')]] }, { seen: [[title, own('unread')]] }],
      seen: [[title, page('No orders yet')]],
    }),
    one('the-words-of-the-new-reason', [
      orders({ reason: 'reading', 'reading-label': 'Fetching', 'none-label': 'No orders yet' }), read('seen'),
      change({ reason: 'none' }),
    ], { readings: [{ seen: [[title, page('Fetching')]] }], seen: [[title, page('No orders yet')]] }),
    one('words-that-change', [
      orders({ reason: 'none', 'none-label': 'No orders yet' }), read('seen'), change({ 'none-label': 'Still none' }),
    ], { readings: [{ seen: [[title, page('No orders yet')]] }], seen: [[title, page('Still none')]] }),
    one('a-language-without-words', [orders({ reason: 'none' }, undefined, { lang: 'tlh' })], {
      seen: [[title, own('none')]], marked: ['own'],
    }),
    one('page-words-on-a-language-without-words', [
      orders({ reason: 'none', 'none-label': 'pagh' }, undefined, { lang: 'tlh' }),
    ], { seen: [[title, page('pagh')]], marked: ['page'] }),
    one('the-language-changes', [
      orders({ reason: 'none' }), read('seen', 'marked'), language('de'), read('seen', 'marked'), language('tlh'),
    ], {
      readings: [
        { seen: [[title, own('none')]], marked: ['page'] }, { seen: [[title, own('none')]], marked: ['page'] },
      ],
      seen: [[title, own('none')]], marked: ['own'],
    }),
    one('markup-is-text', [orders({ reason: 'none', ...markup })], {
      seen: [[page('<b>Orders</b>'), page('<img src=x>'), page('<i>Soon</i>')]],
      heading: [heading(3, '<b>Orders</b>')], noElement: ['b', 'i', 'img'],
    }),

    // EP-5: the tone.
    one('unread-warns', [orders({ reason: 'unread' })], { tone: ['warning'], toneWithoutColour: ['warning'] }),
    one('unread-warns-with-words-of-the-page', [orders({ reason: 'unread', 'unread-label': 'Failed' })], {
      seen: [[title, page('Failed')]], tone: ['warning'], toneWithoutColour: ['warning'],
    }),
    one('the-other-reasons-are-neutral', [
      render(reasons.filter((r) => r !== 'unread').map((reason) => part({ label: 'Orders', reason }, undefined, reason))),
    ], {
      seen: reasons.filter((r) => r !== 'unread').map((reason) => [title, own(reason)]),
      tone: Array.from({ length: 7 }, () => 'neutral'), toneWithoutColour: Array.from({ length: 7 }, () => 'neutral'),
    }),
    one('the-warning-ends-with-the-reason', [
      orders({ reason: 'unread' }), read('tone'), change({ reason: 'none' }),
    ], { readings: [{ tone: ['warning'] }], seen: [[title, own('none')]], tone: ['neutral'] }),
    one('the-warning-comes-with-the-reason', [
      orders({ reason: 'none' }), read('tone'), change({ reason: 'unread' }),
    ], { readings: [{ tone: ['neutral'] }], seen: [[title, own('unread')]], tone: ['warning'] }),

    // EP-6: a change.
    one('the-focus-stays-in-a-child', [
      orders({ reason: 'unread' }, [retry, help]), focus('retry'), read('focused'), change({ reason: 'reading' }),
    ], {
      readings: [{ focused: 'retry' }], seen: [[title, own('reading'), child('retry'), child('help')]],
      children: [['retry', 'help']], focused: 'retry',
    }),
    one('the-same-child-takes-a-press-after-a-change', [
      orders({ reason: 'unread' }, [retry]), activate('retry'), change({ reason: 'reading' }), activate('retry'),
      change({ reason: 'unread' }), activate('retry'),
    ], { seen: [[title, own('unread'), child('retry')]], presses: ['retry', 'retry', 'retry'] }),
    one('the-focus-stays-while-settings-change', [
      orders({ reason: 'none', 'heading-level': '2' }, [addFirst]), focus('add'), read('focused'),
      change({ label: null, text: 'Soon.', 'heading-level': '4' }),
    ], {
      readings: [{ focused: 'add' }], seen: [[own('none'), page('Soon.'), child('add')]], focused: 'add',
      children: [['add']],
    }),
    one('a-new-button-takes-the-focus-in-the-same-turn', [
      orders({ reason: 'reading' }), together(change({ reason: 'unread' }), add(retry), focus('retry')),
    ], {
      seen: [[title, own('unread'), child('retry')]], children: [['retry']], focused: 'retry',
    }),
    one('a-button-takes-the-focus-in-the-same-turn', [
      orders({ reason: 'reading' }, [retry]), together(change({ reason: 'unread' }), focus('retry')),
    ], {
      seen: [[title, own('unread'), child('retry')]], children: [['retry']], focused: 'retry',
    }),
    one('a-failure-is-not-said-by-the-part', [
      orders({ reason: 'reading' }), change({ reason: 'unread' }),
    ], { seen: [[title, own('unread')]], said: [], partLive: false }),

    // EP-7: waiting, and what stands inside the tag.
    one('before-the-script-the-words-inside-are-seen', [
      orders({ reason: 'reading' }, [words('Loading orders')], { script: 'not run' }),
    ], {
      seen: [[page('Loading orders')]], told: [[page('Loading orders')]], drawings: [[[page('Loading orders')]]],
      warnings: [],
    }),
    one('with-the-script-the-words-inside-are-gone', [
      orders({ reason: 'none' }, [words('Loading orders')], { script: 'not run' }), read('seen'), run,
    ], {
      readings: [{ seen: [[page('Loading orders')]] }], seen: [[title, own('none')]], told: [[title, own('none')]],
    }),
    one('elements-inside-stay', [
      orders({ reason: 'none' }, [words('Loading'), element('note', 'A note'), words('…'), addFirst],
        { script: 'not run' }),
      read('seen'), run,
    ], {
      readings: [{ seen: [[page('Loading'), child('note'), page('…'), child('add')]] }],
      seen: [[title, own('none'), child('note'), child('add')]], children: [['note', 'add']],
    }),
    one('a-blank-between-two-elements-stays-a-gap', [orders({ reason: 'none' }, [help, words(' '), addFirst])], {
      seen: [[title, own('none'), child('help'), child('add')]], told: [[title, own('none'), child('help'), child('add')]],
      gaps: [[true]],
    }),
    one('words-between-two-elements-go-and-the-gap-stays', [
      orders({ reason: 'none' }, [help, words(' or '), addFirst]),
    ], {
      seen: [[title, own('none'), child('help'), child('add')]], told: [[title, own('none'), child('help'), child('add')]],
      gaps: [[true]],
    }),
    one('words-inside-that-come-later-are-not-seen', [
      orders({ reason: 'none' }, [addFirst]), add(words('Loading orders')),
    ], { seen: [[title, own('none'), child('add')]], told: [[title, own('none'), child('add')]] }),
    one('words-inside-that-come-later-stay-unseen-at-a-change', [
      orders({ reason: 'reading' }), add(words('Loading orders')), change({ reason: 'none' }),
    ], { seen: [[title, own('none')]], told: [[title, own('none')]] }),
    one('an-element-that-comes-later-stays', [
      orders({ reason: 'reading' }, [help]), add(retry), change({ reason: 'unread' }),
    ], {
      seen: [[title, own('unread'), child('help'), child('retry')]], children: [['help', 'retry']],
    }),
    one('reading-then-none', [
      orders({ reason: 'reading' }), read('seen'), change({ reason: 'none' }),
    ], {
      readings: [{ seen: [[title, own('reading')]] }], seen: [[title, own('none')]],
      drawings: [[[title, own('reading')], [title, own('none')]]], said: [],
    }),
    one('reading-never-says-that-there-is-nothing', [
      together(orders({}, [words('Loading orders')]), change({ reason: 'reading' })),
    ], { seen: [[title, own('reading')]], drawings: [[[title, own('reading')]]], warnings: [] }),
    one('reading-before-the-script-says-only-the-words-inside', [
      orders({ reason: 'reading' }, [words('Loading orders')], { script: 'not run' }), read('seen'), run,
    ], {
      readings: [{ seen: [[page('Loading orders')]] }], seen: [[title, own('reading')]],
      drawings: [[[page('Loading orders')], [title, own('reading')]]],
    }),

    // EP-8: shared.
    one('long-words', [
      render([part({ label: longWord, reason: 'none', text: longText, 'none-label': longWord })], { room: 'narrow' }),
    ], {
      seen: [[page(longWord), page(longWord), page(longText)]], sideways: false, inPlace: true, cutOff: [],
    }),

    // The properties: each is its attribute.
    one('the-properties-are-the-attributes', [
      orders({
        reason: 'none', text: 'Soon.', 'heading-level': '2',
        ...Object.fromEntries(reasons.map((reason) => [`${reason}-label`, `words for ${reason}`])),
      }),
    ], {
      properties: [{
        reason: 'none', label: 'Orders', text: 'Soon.', headingLevel: 2,
        ...Object.fromEntries(reasons.map((reason) => [camel[reason], `words for ${reason}`])),
      }],
    }),
    one('properties-that-are-set-count', [
      bare({ reason: 'none' }), set('label', 'Orders'), set('text', 'Soon.'), set('headingLevel', 2),
      read('seen', 'heading'), set('reason', 'unread'),
    ], {
      readings: [{ seen: [[title, own('none'), page('Soon.')]], heading: [heading(2)] }],
      seen: [[title, own('unread'), page('Soon.')]], heading: [heading(2)],
    }),
    one('the-reason-property-set-to-null-is-unread', [
      orders({ reason: 'none' }), read('seen'), set('reason', null),
    ], {
      readings: [{ seen: [[title, own('none')]] }], seen: [[title, own('unread')]], warnings: [told('reason')],
    }),
    one('the-words-set-by-their-properties', [
      eight(), read('seen'), ...reasons.map((reason) => set(camel[reason], `words for ${reason}`, reason)),
    ], {
      readings: [{ seen: reasons.map((reason) => [title, own(reason)]) }],
      seen: reasons.map((reason) => [title, page(`words for ${reason}`)]),
    }),
  ],
};
