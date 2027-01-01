/**
 * Behavioral conformance vectors for the sectioned navigation (SN-1 to SN-7), with the rules that it takes over
 * (RV-6, RV-10, PP-3 to PP-5). Steps and keys: `sectioned-nav-harness-contract.md`.
 */
import type { ConformanceStep, ConformanceVectorSuite } from './schema.js';

const contract = '@webeverything/sectioned-nav';

type Link = { label: string; href?: string; current?: boolean; note?: string };
type Section = { id: string; label?: string; open?: boolean; links: Link[] };

const link = (label: string, href?: string, more: Partial<Link> = {}): Link => ({
  label, ...(href === undefined ? {} : { href }), ...more,
});
const section = (id: string, label: string | undefined, links: Link[], open?: boolean): Section => ({
  id, ...(label === undefined ? {} : { label }), ...(open === undefined ? {} : { open }), links,
});
const here = (one: Link): Link => ({ ...one, current: true });

const guide = link('Guide', '/guide');
const api = link('API', '/api');
const cart = link('Cart', '/cart');
const home = link('Home', '/home');
const people = link('People', '/people');

/** A section that is open at the start, one that is closed, one without a head. */
const docs = (links: Link[] = [guide, api]) => section('docs', 'Docs', links, true);
const shop = (links: Link[] = [cart], open?: boolean) => section('shop', 'Shop', links, open);
const more = (links: Link[] = [home]) => section('more', undefined, links);
const team = (links: Link[] = [people]) => section('team', 'Team', links);

const site = 'https://site.example';

const nav = (sections: Section[], page: Record<string, unknown> = {}, attributes: Record<string, string> = { label: 'Main' }): ConformanceStep => ({
  do: 'render', part: 'sectioned-nav', attributes, sections, ...page,
});
const set = (...sections: Section[]): ConformanceStep => ({ do: 'set', sections });
const press = (on: string, more_: Record<string, unknown> = {}): ConformanceStep => ({ do: 'press', on, ...more_ });
const focusOn = (on: string): ConformanceStep => ({ do: 'focusOn', on });
const key = (name: 'Enter' | 'Space' | 'Escape'): ConformanceStep => ({ do: 'key', key: name });
const tabThrough: ConformanceStep = { do: 'tabThrough' };
const mark: ConformanceStep = { do: 'mark' };
const read = (...of: string[]): ConformanceStep => ({ do: 'read', of });

const item = (id: string, steps: ConformanceStep[], expect: Record<string, unknown>) => {
  const deep = Object.keys(expect).filter((k) => typeof expect[k] === 'object' && expect[k] !== null);
  return {
    id: `sectioned-nav/sections/${id}`,
    contract,
    steps,
    expect: { ...expect, matchers: Object.fromEntries(deep.map((k) => [k, 'deep-equal' as const])) },
    observeVia: Object.keys(expect),
  };
};

const longWord = 'Pneumonoultramicroscopicsilicovolcanoconiosisandthensomemorelettersthatneverbreakanywhere';
const toggled = (id: string, open: boolean) => ({ id, open });
/** Both sections of `docs()` and `shop()`, all of them seen. */
const all = ['head:docs', 'docs/1:Guide', 'docs/2:API', 'head:shop', 'shop/1:Cart'];
const docsOnly = ['head:docs', 'docs/1:Guide', 'docs/2:API', 'head:shop'];

export const sectionedNavSuite: ConformanceVectorSuite = {
  standard: 'sectioned-nav',
  contract,
  vectors: [
    // SN-1: a landmark with a name
    item('a-named-navigation', [nav([docs(), shop()])], { landmark: 'Main', landmarkCount: 1, warned: false }),
    item('a-navigation-without-a-label', [nav([docs(), shop()], {}, {})], { landmark: '', landmarkCount: 1, warned: true }),

    // SN-2: content
    item('order-of-the-content', [nav([docs(), more(), shop([cart], true)])], {
      shown: ['head:docs', 'docs/1:Guide', 'docs/2:API', 'more/1:Home', 'head:shop', 'shop/1:Cart'],
      told: ['head:docs', 'docs/1:Guide', 'docs/2:API', 'more/1:Home', 'head:shop', 'shop/1:Cart'],
      headWords: ['Docs', 'Shop'], buttonsTold: ['docs', 'shop'], expanded: ['docs', 'shop'], warned: false,
    }),
    item('a-section-without-a-head', [nav([section('more', undefined, [home], false), shop()]), tabThrough], {
      shown: ['more/1:Home', 'head:shop'], told: ['more/1:Home', 'head:shop'], headWords: ['Shop'], buttonsTold: ['shop'],
      reached: ['more/1:Home', 'head:shop'], expanded: [],
    }),
    item('a-section-loses-its-links', [nav([docs(), shop([cart], true)]), read('shown'), set(docs(), shop([], true))], {
      readings: [{ shown: all }], shown: ['head:docs', 'docs/1:Guide', 'docs/2:API'], buttonsTold: ['docs'],
    }),
    item('without-open-a-section-starts-closed', [nav([shop()])], { expanded: [], toldClosed: ['shop'], shown: ['head:shop'], told: ['head:shop'] }),
    item('with-open-a-section-starts-open', [nav([shop([cart], true)])], {
      expanded: ['shop'], shown: ['head:shop', 'shop/1:Cart'], told: ['head:shop', 'shop/1:Cart'],
    }),
    item('two-sections-with-one-id', [nav([docs(), section('docs', 'Again', [cart], true)])], {
      warned: true, shown: ['head:docs', 'docs/1:Guide', 'docs/2:API'], headWords: ['Docs'],
    }),
    item('an-id-with-a-blank', [
      nav([section('our', 'Our', [guide]), section('our docs', 'Our docs', [api])]), press('head:our docs'),
    ], {
      expanded: ['our docs'], events: [toggled('our docs', true)], shown: ['head:our', 'head:our docs', 'our docs/1:API'],
      warned: false,
    }),
    item('a-note-of-a-link', [nav([docs([link('Guide', '/guide', { note: 'New' }), api])])], {
      notesSeen: { 'docs/1:Guide': 'New' }, notesTold: { 'docs/1:Guide': 'New' },
      shown: ['head:docs', 'docs/1:Guide', 'docs/2:API'],
    }),
    item('markup-stays-words', [
      nav([section('docs', '<i>Docs</i>', [link('<u>Guide</u>', '/guide', { note: '<s>New</s>' })], true)], {}, { label: '<b>Main</b>' }),
    ], {
      landmark: '<b>Main</b>', headWords: ['<i>Docs</i>'], shown: ['head:docs', 'docs/1:<u>Guide</u>'],
      notesSeen: { 'docs/1:<u>Guide</u>': '<s>New</s>' },
    }),
    item('two-navigations-with-the-same-ids', [
      nav([shop()], { second: { attributes: { label: 'Extra' }, sections: [shop()] } }), press('head:shop'),
    ], { expanded: ['shop'], second: { expanded: [], shown: ['head:shop'] }, warned: false }),
    item('opening-in-the-second-navigation', [
      nav([shop()], { second: { attributes: { label: 'Extra' }, sections: [shop()] } }), press('head:shop', { nav: 1 }),
    ], { expanded: [], second: { expanded: ['shop'], shown: ['head:shop', 'shop/1:Cart'] } }),

    // SN-3: links
    item('a-press-follows-a-link', [nav([docs()]), press('docs/1:Guide')], {
      clicks: ['docs/1:Guide'], cancelledBefore: [], followed: ['docs/1:Guide'], events: [],
    }),
    item('enter-follows-a-link', [nav([docs()]), focusOn('docs/2:API'), key('Enter')], {
      clicks: ['docs/2:API'], cancelledBefore: [], followed: ['docs/2:API'], events: [],
    }),
    item('a-held-key-opens-a-new-tab', [nav([docs()]), press('docs/1:Guide', { held: 'Control' })], {
      followed: ['docs/1:Guide in a new tab'], cancelledBefore: [], events: [],
    }),
    item('the-page-cancels-a-click', [nav([docs()], { cancels: true }), press('docs/1:Guide')], {
      clicks: ['docs/1:Guide'], cancelledBefore: [], followed: [], events: [],
    }),
    item('full-and-relative-addresses', [
      nav([section('docs', 'Docs', [
        link('Full', 'https://other.example/x'), link('Root', '/guide'), link('Near', 'two'),
        link('Plain', 'http://other.example/y'),
      ], true)]),
    ], {
      linked: {
        'docs/1:Full': 'https://other.example/x', 'docs/2:Root': `${site}/guide`, 'docs/3:Near': `${site}/app/two`,
        'docs/4:Plain': 'http://other.example/y',
      },
      warned: false, fetched: [],
    }),
    item('an-address-refused-when-set-anew', [nav([docs()]), set(docs([guide, link('Run', 'javascript:alert(3)')]))], {
      shown: ['head:docs', 'docs/1:Guide', 'docs/2:Run'], linked: { 'docs/1:Guide': `${site}/guide` },
      warned: true, inWarnings: [],
    }),
    item('markup-in-words-without-a-link', [
      nav([docs([link('<u>Soon</u>', undefined, { note: '<s>New</s>' }), link('<b>Run</b>', 'javascript:alert(1)')])]),
    ], {
      shown: ['head:docs', 'docs/1:<u>Soon</u>', 'docs/2:<b>Run</b>'],
      notesSeen: { 'docs/1:<u>Soon</u>': '<s>New</s>' }, notesTold: { 'docs/1:<u>Soon</u>': '<s>New</s>' },
    }),
    item('an-address-with-a-script-scheme', [nav([docs([link('Run', 'javascript:alert(1)'), guide])]), tabThrough], {
      shown: ['head:docs', 'docs/1:Run', 'docs/2:Guide'], linked: { 'docs/2:Guide': `${site}/guide` },
      reached: ['head:docs', 'docs/2:Guide'], warned: true, inWarnings: [],
    }),
    item('an-address-with-another-scheme', [nav([docs([link('Mail', 'mailto:made-up@other.example'), guide])])], {
      shown: ['head:docs', 'docs/1:Mail', 'docs/2:Guide'], linked: { 'docs/2:Guide': `${site}/guide` },
      warned: true, inWarnings: [],
    }),
    item('an-address-with-a-user-name', [nav([docs([link('Login', 'https://madeupuser@other.example/x'), guide])])], {
      shown: ['head:docs', 'docs/1:Login', 'docs/2:Guide'], linked: { 'docs/2:Guide': `${site}/guide` },
      warned: true, inWarnings: [],
    }),
    item('an-address-with-a-password', [nav([docs([link('Secret', 'https://:madeup%20pass%20word@other.example/x'), guide])])], {
      shown: ['head:docs', 'docs/1:Secret', 'docs/2:Guide'], linked: { 'docs/2:Guide': `${site}/guide` },
      warned: true, inWarnings: [],
    }),
    item('a-link-without-an-address', [nav([docs([link('Soon'), link('Later', ''), guide])]), tabThrough], {
      shown: ['head:docs', 'docs/1:Soon', 'docs/2:Later', 'docs/3:Guide'], linked: { 'docs/3:Guide': `${site}/guide` },
      reached: ['head:docs', 'docs/3:Guide'], warned: false,
    }),
    item('a-press-on-words-without-a-link', [nav([docs([link('Soon'), guide])]), press('docs/1:Soon')], {
      clicks: [], followed: [], events: [],
    }),

    // SN-4: heads
    item('a-press-opens-a-section', [nav([shop()], { around: 'cancels' }), press('head:shop')], {
      expanded: ['shop'], shown: ['head:shop', 'shop/1:Cart'], told: ['head:shop', 'shop/1:Cart'],
      events: [toggled('shop', true)], openAtEvent: [true], aroundEvents: [toggled('shop', true)], cancelTook: [false],
    }),
    item('a-press-closes-a-section', [nav([docs()]), read('expanded', 'shown'), press('head:docs'), tabThrough], {
      readings: [{ expanded: ['docs'], shown: ['head:docs', 'docs/1:Guide', 'docs/2:API'] }],
      expanded: [], toldClosed: ['docs'], shown: ['head:docs'], told: ['head:docs'], reached: ['head:docs'], events: [toggled('docs', false)],
      openAtEvent: [false],
    }),
    item('enter-opens-a-section', [nav([shop()]), focusOn('head:shop'), key('Enter'), tabThrough], {
      expanded: ['shop'], events: [toggled('shop', true)], openAtEvent: [true], shown: ['head:shop', 'shop/1:Cart'],
      told: ['head:shop', 'shop/1:Cart'], reached: ['head:shop', 'shop/1:Cart'],
    }),
    item('enter-closes-a-section', [nav([docs()]), read('expanded', 'shown'), focusOn('head:docs'), key('Enter'), tabThrough], {
      readings: [{ expanded: ['docs'], shown: ['head:docs', 'docs/1:Guide', 'docs/2:API'] }],
      expanded: [], toldClosed: ['docs'], shown: ['head:docs'], told: ['head:docs'], reached: ['head:docs'],
      events: [toggled('docs', false)],
    }),
    item('space-opens-a-section', [nav([shop()]), focusOn('head:shop'), key('Space'), tabThrough], {
      expanded: ['shop'], events: [toggled('shop', true)], shown: ['head:shop', 'shop/1:Cart'],
      told: ['head:shop', 'shop/1:Cart'], reached: ['head:shop', 'shop/1:Cart'],
    }),
    item('space-closes-a-section', [nav([docs()]), read('expanded', 'shown'), focusOn('head:docs'), key('Space'), tabThrough], {
      readings: [{ expanded: ['docs'], shown: ['head:docs', 'docs/1:Guide', 'docs/2:API'] }],
      expanded: [], toldClosed: ['docs'], shown: ['head:docs'], told: ['head:docs'], reached: ['head:docs'],
      events: [toggled('docs', false)],
    }),
    item('two-presses-two-events', [nav([shop()]), press('head:shop'), press('head:shop')], {
      expanded: [], events: [toggled('shop', true), toggled('shop', false)], openAtEvent: [true, false],
    }),
    item('opening-one-leaves-the-others', [nav([docs(), shop()]), press('head:shop')], {
      expanded: ['docs', 'shop'], toldClosed: [], shown: all, events: [toggled('shop', true)],
    }),
    item('links-of-a-closed-section', [nav([shop(), docs()]), tabThrough], {
      shown: ['head:shop', 'head:docs', 'docs/1:Guide', 'docs/2:API'],
      told: ['head:shop', 'head:docs', 'docs/1:Guide', 'docs/2:API'],
      reached: ['head:shop', 'head:docs', 'docs/1:Guide', 'docs/2:API'],
    }),
    item('escape-in-a-link', [nav([docs()], { around: 'listens' }), focusOn('docs/1:Guide'), key('Escape')], {
      expanded: ['docs'], keysLeft: [true], pageHeard: ['Escape'], focused: 'docs/1:Guide', events: [],
    }),
    item('escape-on-an-open-head', [nav([docs()], { around: 'listens' }), focusOn('head:docs'), key('Escape')], {
      expanded: ['docs'], keysLeft: [true], pageHeard: ['Escape'], focused: 'head:docs', events: [],
    }),
    item('escape-on-a-closed-head', [nav([shop()], { around: 'listens' }), focusOn('head:shop'), key('Escape')], {
      expanded: [], keysLeft: [true], pageHeard: ['Escape'], focused: 'head:shop', events: [],
    }),
    item('escape-reaches-the-drawer', [
      nav([docs()], { inside: 'dialog' }), read('outerOpen'), focusOn('docs/1:Guide'), key('Escape'),
    ], { readings: [{ outerOpen: true }], outerOpen: false, expanded: ['docs'] }),

    item('escape-in-a-section-without-a-head', [
      nav([more()], { around: 'listens' }), focusOn('more/1:Home'), key('Escape'),
    ], { shown: ['more/1:Home'], keysLeft: [true], pageHeard: ['Escape'], focused: 'more/1:Home' }),

    // SN-5: the present page
    item('the-present-page',[nav([docs([guide, here(api)])])], {
      currentTold: ['docs/2:API'], currentMarked: ['docs/2:API'], headSays: [], warned: false,
    }),
    item('the-present-page-in-a-section-without-a-head', [nav([more([here(home)]), shop()])], {
      currentTold: ['more/1:Home'], currentMarked: ['more/1:Home'], headSays: [],
    }),
    item('two-present-pages-in-two-sections', [nav([shop([here(cart)]), team([here(people)])])], {
      warned: true, currentTold: ['shop/1:Cart'], currentMarked: ['shop/1:Cart'], expanded: ['shop'],
      shown: ['head:shop', 'shop/1:Cart', 'head:team'],
    }),
    item('two-present-pages-in-one-section', [nav([docs([here(guide), here(api)])])], {
      warned: true, currentTold: ['docs/1:Guide'], currentMarked: ['docs/1:Guide'],
    }),
    item('the-section-of-the-present-page-starts-open', [nav([shop([here(cart)], false)])], {
      expanded: ['shop'], shown: ['head:shop', 'shop/1:Cart'], currentTold: ['shop/1:Cart'], events: [], headSays: [],
    }),
    item('the-present-page-moves-into-a-section', [
      nav([docs([here(guide)]), shop()]), read('expanded'), set(docs([guide]), shop([here(cart)])),
    ], {
      readings: [{ expanded: ['docs'] }], expanded: ['docs', 'shop'], currentTold: ['shop/1:Cart'],
      currentMarked: ['shop/1:Cart'], events: [], headSays: [],
    }),
    item('the-present-page-comes-into-a-section-the-reader-closed', [
      nav([shop([cart], true)]), press('head:shop'), read('expanded'), set(shop([here(cart)])),
    ], {
      readings: [{ expanded: [] }], expanded: ['shop'], currentTold: ['shop/1:Cart'], events: [toggled('shop', false)],
      headSays: [],
    }),
    item('the-present-page-moves-into-a-section-the-reader-closed', [
      nav([docs([here(guide)]), shop([cart], true)]), press('head:shop'), read('expanded'),
      set(docs([guide]), shop([here(cart)])),
    ], {
      readings: [{ expanded: ['docs'] }], expanded: ['docs', 'shop'], currentTold: ['shop/1:Cart'],
      events: [toggled('shop', false)], headSays: [],
    }),
    item('the-present-page-comes', [nav([shop()]), read('expanded'), set(shop([here(cart)]))], {
      readings: [{ expanded: [] }], expanded: ['shop'], currentTold: ['shop/1:Cart'], events: [],
    }),
    item('the-present-page-moves-within-a-closed-section', [
      nav([docs([here(guide), api])]), press('head:docs'), set(docs([guide, here(api)])), read('expanded', 'headSays'),
      press('head:docs'),
    ], {
      readings: [{ expanded: [], headSays: ['docs'] }], currentTold: ['docs/2:API'], headSays: [],
      events: [toggled('docs', false), toggled('docs', true)],
    }),
    item('a-closed-head-says-that-the-page-is-inside', [
      nav([docs([here(guide)]), shop()]), read('headSays'), press('head:docs'),
    ], { readings: [{ headSays: [] }], headSays: ['docs'], expanded: [], events: [toggled('docs', false)] }),
    item('opening-again-ends-the-word', [
      nav([docs([here(guide)])]), press('head:docs'), read('headSays'), press('head:docs'),
    ], { readings: [{ headSays: ['docs'] }], headSays: [], expanded: ['docs'] }),
    item('the-present-page-leaves-a-closed-section', [
      nav([docs([here(guide)]), shop()]), press('head:docs'), read('headSays'), set(docs([guide]), shop([here(cart)])),
    ], { readings: [{ headSays: ['docs'] }], headSays: [], expanded: ['shop'], currentTold: ['shop/1:Cart'] }),
    item('the-present-page-goes-away', [
      nav([docs([here(guide)])]), press('head:docs'), read('headSays'), set(docs([guide])),
    ], { readings: [{ headSays: ['docs'] }], headSays: [], expanded: [] }),
    item('the-same-present-page-set-again', [
      nav([docs([here(guide)])]), press('head:docs'), set(section('docs', 'Documents', [here(guide)], true)),
    ], { expanded: [], headWords: ['Documents'], headSays: ['docs'], events: [toggled('docs', false)] }),

    // SN-6: set anew
    item('opened-by-the-reader-and-the-page-says-closed', [
      nav([section('shop', 'Shop', [cart], false)]), press('head:shop'),
      set(section('shop', 'Store', [cart], false)),
    ], { expanded: ['shop'], headWords: ['Store'], shown: ['head:shop', 'shop/1:Cart'], events: [toggled('shop', true)] }),
    item('closed-by-the-reader-and-the-page-says-open', [
      nav([docs()]), press('head:docs'), set(section('docs', 'Documents', [guide, api], true)),
    ], { expanded: [], headWords: ['Documents'], shown: ['head:docs'], events: [toggled('docs', false)] }),
    item('open-counts-only-at-the-start', [nav([shop()]), set(section('shop', 'Store', [cart], true))], {
      expanded: [], headWords: ['Store'], shown: ['head:shop'], events: [],
    }),
    item('a-new-section-that-says-open', [nav([docs()]), set(docs(), shop([cart], true))], {
      expanded: ['docs', 'shop'], shown: ['head:docs', 'docs/1:Guide', 'docs/2:API', 'head:shop', 'shop/1:Cart'], events: [],
    }),
    item('focus-stays-on-a-reworded-head', [
      nav([docs(), shop()]), focusOn('head:shop'), set(docs(), section('shop', 'Store', [cart])),
    ], { headWords: ['Docs', 'Store'], focused: 'head:shop' }),
    item('the-label-changes', [nav([docs()]), read('landmark'), { do: 'setLabel', to: 'Side' }], {
      readings: [{ landmark: 'Main' }], landmark: 'Side',
    }),
    item('sections-in-a-new-order',[nav([shop(), docs()]), press('head:shop'), set(team(), docs(), shop())], {
      expanded: ['docs', 'shop'], shown: ['head:team', 'head:docs', 'docs/1:Guide', 'docs/2:API', 'head:shop', 'shop/1:Cart'],
      events: [toggled('shop', true)],
    }),
    item('a-new-section-between-two', [nav([docs(), shop()]), mark, set(docs(), team(), shop())], {
      shown: ['head:docs', 'docs/1:Guide', 'docs/2:API', 'head:team', 'head:shop'], expanded: ['docs'],
      stillThere: ['head:docs', 'docs/1:Guide', 'docs/2:API', 'head:shop'],
    }),
    item('the-same-sections-set-again', [nav([docs(), shop()]), mark, set(docs(), shop())], {
      shown: docsOnly, expanded: ['docs'], events: [], stillThere: ['head:docs', 'docs/1:Guide', 'docs/2:API', 'head:shop'],
    }),
    item('one-link-of-two-reworded', [
      nav([docs(), shop()]), mark, set(docs([guide, link('Reference', '/api')]), shop()),
    ], {
      shown: ['head:docs', 'docs/1:Guide', 'docs/2:Reference', 'head:shop'],
      stillThere: ['head:docs', 'docs/1:Guide', 'head:shop'],
    }),
    item('focus-stays-on-its-link', [
      nav([docs()]), focusOn('docs/2:API'), set(docs([link('Manual', '/guide'), api])),
    ], { shown: ['head:docs', 'docs/1:Manual', 'docs/2:API'], focused: 'docs/2:API' }),
    item('focus-follows-the-address', [
      nav([docs()]), focusOn('docs/2:API'), set(docs([link('API', '/other'), link('Reference', '/api')])),
    ], { focused: 'docs/2:Reference' }),
    item('focus-follows-the-words-when-the-address-changes', [
      nav([docs([guide, link('API', '/api?v=1')])]), focusOn('docs/2:API'),
      set(docs([cart, guide, link('API', '/api?v=2')])),
    ], { linked: { 'docs/1:Cart': `${site}/cart`, 'docs/2:Guide': `${site}/guide`, 'docs/3:API': `${site}/api?v=2` }, focused: 'docs/3:API' }),
    item('two-links-with-one-address', [
      nav([docs([link('Report', '/x'), link('Copy', '/x')])]), focusOn('docs/2:Copy'),
      set(docs([guide, link('Report new', '/x'), link('Copy new', '/x')])),
    ], { focused: 'docs/3:Copy new' }),
    item('a-focused-link-goes', [nav([shop([cart], true), docs()]), focusOn('docs/2:API'), set(shop([cart], true), docs([guide]))], {
      shown: ['head:shop', 'shop/1:Cart', 'head:docs', 'docs/1:Guide'], focused: 'head:docs',
    }),
    item('a-focused-link-goes-from-a-section-without-a-head', [
      nav([docs(), more([home, people])]), focusOn('more/2:People'), set(docs(), more([home])),
    ], { shown: ['head:docs', 'docs/1:Guide', 'docs/2:API', 'more/1:Home'], focused: 'head:docs' }),
    item('a-focused-link-moves-to-another-section', [
      nav([shop([cart], true), docs()]), focusOn('docs/2:API'), set(shop([cart, api], true), docs([guide])),
    ], { focused: 'head:docs' }),
    item('a-focused-link-is-refused', [
      nav([shop([cart], true), docs()]), focusOn('docs/2:API'), set(shop([cart], true), docs([guide, link('API', 'javascript:alert(2)')])),
    ], { focused: 'head:docs', linked: { 'shop/1:Cart': `${site}/cart`, 'docs/1:Guide': `${site}/guide` } }),
    item('focus-stays-on-a-head', [nav([docs(), shop()]), focusOn('head:shop'), set(team(), docs(), shop())], {
      shown: ['head:team', 'head:docs', 'docs/1:Guide', 'docs/2:API', 'head:shop'], focused: 'head:shop',
    }),
    item('the-focused-head-goes', [nav([docs(), shop()]), focusOn('head:shop'), set(team(), docs())], {
      shown: ['head:team', 'head:docs', 'docs/1:Guide', 'docs/2:API'], focused: 'head:team',
    }),
    item('the-section-of-the-focused-link-goes', [
      nav([docs(), shop([cart], true)]), focusOn('shop/1:Cart'), set(more([home]), docs()),
    ], { shown: ['more/1:Home', 'head:docs', 'docs/1:Guide', 'docs/2:API'], focused: 'more/1:Home' }),

    // SN-7: look
    item('a-long-word-in-a-link', [nav([docs([link(longWord, '/long'), guide])], { room: 'narrow' })], {
      sideways: false, inPlace: true, cutOff: [], shown: ['head:docs', `docs/1:${longWord}`, 'docs/2:Guide'],
    }),
    item('a-long-word-in-a-head', [nav([section('docs', longWord, [guide], true)], { room: 'narrow' })], {
      sideways: false, inPlace: true, cutOff: [], headWords: [longWord],
    }),
    item('a-long-word-in-a-note', [nav([docs([link('Guide', '/guide', { note: longWord }), api])], { room: 'narrow' })], {
      sideways: false, inPlace: true, cutOff: [], notesSeen: { 'docs/1:Guide': longWord },
    }),
    item('large-enough-to-press',[nav([docs(), shop()])], { smallTargets: [], shown: docsOnly }),
    item('colours-come-from-named-values', [nav([docs(), shop()], { theme: true })], { ownColours: [], shown: docsOnly }),
  ],
};
