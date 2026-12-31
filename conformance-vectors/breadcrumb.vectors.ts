/**
 * Behavioral conformance vectors for the breadcrumb, a trail that folds its earlier items behind one button (BC-1 to BC-9).
 * Steps and keys: `breadcrumb-harness-contract.md`.
 */
import type { ConformanceStep, ConformanceVectorSuite } from './schema.js';

const contract = '@webeverything/breadcrumb';

type Item = { id: string; words?: string; href?: string } | string;
/** A list, or what a page gives by mistake in its place. */
type Given = Item[] | string;
type Room = 'wide' | 'just' | 'one' | 'two' | 'most' | 'cut' | 'tiny';
type Page = {
  room?: Room; inside?: 'dialog'; as?: 'attribute'; opened?: 'login'; cancels?: true; linkStyle?: true;
};
type Attributes = Record<string, string>;

const home = { id: 'home', words: 'Home page', href: '/' };
const products = { id: 'products', words: 'All products', href: '/products/' };
const tools = { id: 'tools', words: 'Garden tools', href: '/products/tools/' };
const saws = { id: 'saws', words: 'Pruning saws', href: '/products/tools/saws/' };
const blade = { id: 'blade', words: 'Folding saw, long blade' };
const longHome = { ...home, words: 'Front page of the garden and orchard supply shop' };
const longSaws = { ...saws, words: 'Pruning saws and pole saws' };
const textHome = { id: 'home', words: 'Home page' };
const textProducts = { id: 'products', words: 'All products' };
const five: Item[] = [home, products, tools, saws, blade];
const three: Item[] = [home, tools, blade];
const two: Item[] = [home, blade];
const six: Item[] = [home, products, tools, saws, { id: 'folding', words: 'Folding saws', href: '/folding/' }, blade];
const named: Attributes = { label: 'Where you are' };

const trail = (items: Given = five, page: Page = {}, attributes: Attributes = named): ConformanceStep =>
  ({ do: 'render', part: 'breadcrumb', attributes, items, ...page });

/** Five items in a place where one of them is folded away. */
const folded = (page: Page = {}, items: Given = five) => trail(items, { room: 'one', ...page });

const press = (on: string, held?: 'Control'): ConformanceStep => ({ do: 'press', on, ...(held ? { held } : {}) });
const key = (name: 'Enter' | 'Space' | 'Escape'): ConformanceStep => ({ do: 'key', key: name });
const focus = (on: string): ConformanceStep => ({ do: 'focus', on });
const walk: ConformanceStep = { do: 'walk' };
const room = (to: Room): ConformanceStep => ({ do: 'room', to });
const textSize: ConformanceStep = { do: 'text', to: 'large' };
const typeface: ConformanceStep = { do: 'typeface', to: 'wide' };
const items = (to: Given, as?: 'attribute'): ConformanceStep => ({ do: 'items', to, ...(as ? { as } : {}) });
const label = (to: string | null): ConformanceStep => ({ do: 'label', to });
const read = (...of: string[]): ConformanceStep => ({ do: 'read', of });

const ids = (list: Item[]) => list.map((item) => (typeof item === 'string' ? item : item.id));
const words = (list: Item[]) => list.map((item) => (typeof item === 'string' ? item : item.words));
const all = ids(five);
const links = ['home', 'products', 'tools', 'saws'];
const oneFolded = ['home', 'button', 'tools', 'saws', 'blade'];
const twoFolded = ['home', 'button', 'saws', 'blade'];
const mostFolded = ['button', 'saws', 'blade'];

const one = (id: string, steps: ConformanceStep[], expect: Record<string, unknown>) => {
  const deep = Object.keys(expect).filter((k) => typeof expect[k] === 'object' && expect[k] !== null);
  return {
    id: `breadcrumb/trail/${id}`,
    contract,
    steps,
    expect: { ...expect, matchers: Object.fromEntries(deep.map((k) => [k, 'deep-equal' as const])) },
    observeVia: Object.keys(expect),
  };
};

/** An item whose address a part may not link: the words stay, nothing is followed, the developer is warned. */
const refused = (name: string, href: string) => {
  const bad = { id: 'bad', words: 'Saved search', href };
  return one(name, [trail([home, bad, blade]), press('bad'), read('followed', 'clicks'), press('bad')], {
    drawn: ['home', 'bad', 'blade'], links: ['home'], readings: [{ followed: [], clicks: [] }], followed: [], clicks: [],
    warned: true, inWarning: [],
  });
};

/** Something else than a list of items that each have words: nothing is drawn, and the developer is warned. */
const wrong = (name: string, given: Given, page: Page = {}) =>
  one(name, [trail(given, page)], { drawn: [], landmark: null, warned: true });

export const breadcrumbSuite: ConformanceVectorSuite = {
  standard: 'breadcrumb',
  contract,
  vectors: [
    // BC-1 Trail.
    one('a-named-trail-in-an-ordered-list', [trail()], {
      landmark: 'Where you are', listTold: 'ordered', drawn: all, toldNames: words(five), button: false, warned: false,
    }),
    one('without-a-label-a-name-of-its-own', [trail(five, {}, {})], { namedBy: 'own', drawn: all, warned: false }),
    one('a-label-of-blanks-only', [trail(five, {}, { label: '   ' })], { namedBy: 'own', drawn: all }),
    one('one-item-is-nothing', [trail([home])], { drawn: [], landmark: null, listTold: null, warned: false }),
    one('no-item-is-nothing', [trail([])], { drawn: [], landmark: null, listTold: null, warned: false }),
    one('two-items-are-a-trail', [trail(two)], { drawn: ['home', 'blade'], landmark: 'Where you are', warned: false }),
    one('items-as-an-attribute', [trail(five, { as: 'attribute' })], { drawn: all, links, warned: false }),
    wrong('a-text-in-place-of-the-list', 'Home page, Saws'),
    wrong('an-attribute-that-holds-no-list', 'Home page, Saws', { as: 'attribute' }),
    wrong('an-item-without-words', [home, { id: 'x', href: '/x/' }, blade]),
    wrong('an-item-with-blanks-for-words', [home, { id: 'x', words: '   ', href: '/x/' }, blade]),
    wrong('an-entry-that-is-no-item', [home, 'Saws', blade]),

    // BC-2 Items.
    one('the-last-item-is-the-current-page-also-with-an-address', [
      trail([home, tools, { ...blade, href: '/blade/' }]), press('blade'),
    ], { links: ['home', 'tools'], currentTold: ['blade'], clicks: [], followed: [] }),
    one('an-item-without-an-address-is-text', [trail([home, textProducts, tools, blade]), press('products')], {
      drawn: ['home', 'products', 'tools', 'blade'], links: ['home', 'tools'], currentTold: ['blade'], clicks: [],
      followed: [], warned: false,
    }),
    one('an-empty-address-is-no-link', [trail([home, { ...products, href: '' }, blade]), press('products')], {
      drawn: ['home', 'products', 'blade'], links: ['home'], followed: [], warned: false,
    }),
    one('a-press-leads-where-the-item-says', [trail(), press('tools'), press('home', 'Control')], {
      clicks: ['tools', 'home'], followed: ['/products/tools/', '/ in a new tab'], cancelledBefore: [], events: [],
    }),
    one('a-press-that-the-page-cancels', [trail(five, { cancels: true }), press('tools')], {
      clicks: ['tools'], followed: [], cancelledBefore: [],
    }),

    // BC-3 Addresses.
    refused('a-script-address-is-refused', 'javascript:alert(1)'),
    refused('a-mail-address-is-refused', 'mailto:help@example.org'),
    refused('a-user-name-in-the-address-is-refused', 'https://sam@example.org/'),
    refused('a-password-in-the-address-is-refused', 'https://sam:made-up-word@example.org/'),
    // What counts is the address that the browser makes of it, not how the text begins.
    refused('a-user-name-in-an-address-without-a-scheme-is-refused', '//sam@example.org/'),
    refused('a-script-address-after-a-space-is-refused', ' javascript:alert(1)'),
    refused('a-script-address-with-a-tab-in-it-is-refused', 'java\tscript:alert(1)'),
    one('relative-and-https-addresses-are-linked', [
      trail([{ id: 'shop', words: 'Shop front', href: '/shop/' }, { id: 'help', words: 'Help pages', href: 'https://example.org/help/' }, blade]),
      press('help'),
    ], { links: ['shop', 'help'], followed: ['https://example.org/help/'], warned: false }),
    one('the-login-of-the-page-refuses-no-link', [
      trail([home, { id: 'near', words: 'Near by', href: 'saws/' }, blade], { opened: 'login' }),
    ], { drawn: ['home', 'near', 'blade'], links: ['home', 'near'], warned: false }),
    one('the-login-of-the-page-allows-no-login', [
      trail([home, { id: 'bad', words: 'Saved search', href: 'https://sam:word@shop.example/' }, blade], { opened: 'login' }),
      press('bad'),
    ], { drawn: ['home', 'bad', 'blade'], links: ['home'], followed: [], warned: true, inWarning: [] }),

    // BC-4 Text is text.
    one('markup-in-words-stays-words', [
      trail([{ ...home, words: '<b>Shop</b>' }, { ...blade, words: '<i>Saw</i>' }], {}, { label: '<u>Path</u>' }),
    ], {
      landmark: '<u>Path</u>', toldNames: ['<b>Shop</b>', '<i>Saw</i>'], shownWords: ['<b>Shop</b>', '<i>Saw</i>'],
      noElement: ['b', 'i', 'u'],
    }),
    one('markup-in-a-folded-item-stays-words', [
      folded({}, [home, { ...products, words: '<em>All products</em>' }, tools, saws, blade]), read('drawn'),
      press('button'),
    ], {
      readings: [{ drawn: oneFolded }],
      shownWords: ['Home page', '<em>All products</em>', 'Garden tools', 'Pruning saws', blade.words],
      noElement: ['em'],
    }),

    // BC-5 Separator.
    one('a-separator-between-each-two', [trail()], {
      separators: ['home+products', 'products+tools', 'tools+saws', 'saws+blade'], toldExtra: [],
    }),
    one('separators-beside-the-button', [folded()], {
      drawn: oneFolded, separators: ['home+button', 'button+tools', 'tools+saws', 'saws+blade'], toldExtra: [],
    }),
    one('no-separator-before-a-button-that-comes-first', [trail(five, { room: 'most' })], {
      drawn: mostFolded, separators: ['button+saws', 'saws+blade'], toldExtra: [],
    }),

    // BC-6 One line.
    one('room-for-all', [trail(five, { room: 'just' })], {
      drawn: all, button: false, rows: 'one', cut: [], inPlace: true, scrolls: false,
    }),
    one('room-for-all-but-one', [folded(), walk], {
      drawn: oneFolded, rows: 'one', cut: [], toldNames: ['Home page', 'Garden tools', 'Pruning saws', blade.words],
      tabItems: ['home', 'tools', 'saws'],
    }),
    one('room-for-all-but-two', [trail(five, { room: 'two' }), walk], {
      drawn: twoFolded, rows: 'one', cut: [], toldNames: ['Home page', 'Pruning saws', blade.words],
      tabItems: ['home', 'saws'],
    }),
    one('room-for-the-parent-and-the-current-only', [trail(five, { room: 'most' }), walk], {
      drawn: mostFolded, rows: 'one', cut: [], toldNames: ['Pruning saws', blade.words], tabItems: ['saws'],
    }),
    one('room-for-less-than-the-current', [trail(five, { room: 'cut' })], {
      drawn: mostFolded, rows: 'one', cut: ['blade'], cutSign: ['blade'], hoverShows: ['blade'],
      toldNames: ['Pruning saws', blade.words], parentCut: false, scrolls: false, inPlace: true,
    }),
    one('room-for-less-than-the-parent', [trail(five, { room: 'tiny' })], {
      drawn: mostFolded, parentCut: false, parentReached: true, scrolls: true, inPlace: true,
    }),
    one('a-press-shows-a-cut-item-in-full', [trail(five, { room: 'cut' }), read('cut'), press('button')], {
      readings: [{ cut: ['blade'] }], drawn: all, cut: [], rows: 'more', inPlace: true,
    }),
    one('three-items-fold-the-first', [trail(three, { room: 'most' })], {
      drawn: ['button', 'tools', 'blade'], cut: [],
    }),
    one('three-items-cut-the-current', [trail(three, { room: 'cut' })], {
      drawn: ['button', 'tools', 'blade'], cut: ['blade'], cutSign: ['blade'], parentCut: false,
    }),
    one('two-items-never-fold', [trail(two, { room: 'cut' })], {
      drawn: ['home', 'blade'], button: false, cut: ['blade'], cutSign: ['blade'], hoverShows: ['blade'],
      toldNames: ['Home page', blade.words],
    }),
    one('two-items-in-less-than-the-first', [trail(two, { room: 'tiny' })], {
      drawn: ['home', 'blade'], button: false, parentCut: false, parentReached: true, scrolls: true,
    }),
    one('narrower-and-wider-again', [
      trail(five, { room: 'just' }), read('drawn'), room('most'), read('drawn'), room('one'), read('drawn'), room('just'),
    ], { readings: [{ drawn: all }, { drawn: mostFolded }, { drawn: oneFolded }], drawn: all, button: false }),
    one('the-cut-goes-when-there-is-room', [trail(two, { room: 'cut' }), read('cut'), room('wide')], {
      readings: [{ cut: ['blade'] }], cut: [], cutSign: [],
    }),
    one('larger-text', [trail(five, { room: 'just' }), read('button'), textSize], {
      readings: [{ button: false }], button: true, rows: 'one',
    }),
    one('a-typeface-that-comes-late', [trail(five, { room: 'just' }), read('button'), typeface], {
      readings: [{ button: false }], button: true, rows: 'one',
    }),
    one('longer-items-fold', [trail(three, { room: 'just' }), read('button'), items(five)], {
      readings: [{ button: false }], button: true, rows: 'one',
    }),
    one('shorter-items-unfold', [folded(), read('button'), items(three)], {
      readings: [{ button: true }], button: false, drawn: ids(three),
    }),
    one('a-focused-link-that-folds-away-gives-the-button-the-focus', [
      trail(five, { room: 'just' }), focus('tools'), read('focused', 'drawn'), room('most'),
    ], { readings: [{ focused: 'tools', drawn: all }], focused: 'button', button: true, drawn: mostFolded }),
    one('a-focused-link-that-larger-text-folds-away-gives-the-button-the-focus', [
      trail(five, { room: 'just' }), focus('tools'), read('focused', 'button'), textSize,
    ], { readings: [{ focused: 'tools', button: false }], focused: 'button', button: true }),
    one('a-focused-link-that-a-late-typeface-folds-away-gives-the-button-the-focus', [
      trail(five, { room: 'just' }), focus('tools'), read('focused', 'button'), typeface,
    ], { readings: [{ focused: 'tools', button: false }], focused: 'button', button: true }),
    one('a-focused-link-that-folds-into-a-button-already-there', [
      folded(), focus('tools'), read('focused', 'button'), room('most'),
    ], { readings: [{ focused: 'tools', button: true }], focused: 'button', drawn: mostFolded }),

    // BC-7 Button.
    one('the-button-says-closed-and-then-open', [folded(), read('expanded', 'drawn'), press('button')], {
      readings: [{ expanded: false, drawn: oneFolded }], expanded: true, drawn: all, rows: 'more', buttonTold: true,
      buttonNamed: true,
    }),
    one('the-items-that-came-are-reached-with-tab', [folded(), press('button'), walk], {
      drawn: all, tabItems: links,
    }),
    one('the-first-item-that-came-has-the-focus', [folded(), press('button')], { focused: 'products', drawn: all }),
    one('the-first-of-several-that-came-has-the-focus', [trail(five, { room: 'most' }), press('button')], {
      focused: 'home', drawn: all,
    }),
    one('a-first-item-that-is-text-takes-the-focus', [
      trail([home, textProducts, tools, saws, blade], { room: 'two' }), press('button'), read('focused'), walk,
    ], { readings: [{ focused: 'products' }], tabItems: ['home', 'tools', 'saws'] }),
    one('enter-opens', [folded(), focus('button'), key('Enter')], { expanded: true, drawn: all, focused: 'products' }),
    one('space-opens', [folded(), focus('button'), key('Space')], { expanded: true, drawn: all, focused: 'products' }),
    one('a-second-press-folds', [folded(), press('button'), read('expanded', 'drawn'), press('button')], {
      readings: [{ expanded: true, drawn: all }], expanded: false, drawn: oneFolded, focused: 'button',
    }),
    one('escape-from-an-item-folds-and-closes-nothing-else', [
      folded({ inside: 'dialog' }), press('button'), read('expanded', 'focused', 'outerOpen'), key('Escape'),
    ], {
      readings: [{ expanded: true, focused: 'products', outerOpen: true }], expanded: false, drawn: oneFolded,
      focused: 'button', outerOpen: true,
    }),
    one('escape-from-the-button-folds-and-closes-nothing-else', [
      folded({ inside: 'dialog' }), press('button'), focus('button'), read('expanded', 'outerOpen'), key('Escape'),
    ], {
      readings: [{ expanded: true, outerOpen: true }], expanded: false, drawn: oneFolded, focused: 'button',
      outerOpen: true,
    }),
    one('a-press-beside-leaves-it-open', [folded(), press('button'), read('expanded'), press('beside')], {
      readings: [{ expanded: true }], expanded: true, drawn: all, focused: 'beside',
    }),
    one('tab-out-leaves-it-open', [folded(), press('button'), read('expanded'), walk], {
      readings: [{ expanded: true }], expanded: true, drawn: all, focused: 'after',
    }),
    one('escape-outside-the-trail-leaves-it-open', [
      folded(), press('button'), press('beside'), read('expanded'), key('Escape'),
    ], { readings: [{ expanded: true }], expanded: true, drawn: all, focused: 'beside' }),
    one('stays-open-when-it-gets-narrower', [
      folded(), press('button'), read('expanded'), room('cut'), read('expanded', 'drawn', 'rows', 'cut'), press('button'),
    ], {
      readings: [{ expanded: true }, { expanded: true, drawn: all, rows: 'more', cut: [] }], expanded: false,
      drawn: mostFolded, cut: ['blade'],
    }),
    one('stays-open-when-the-items-change', [folded(), press('button'), read('expanded'), items(six)], {
      readings: [{ expanded: true }], expanded: true, drawn: ids(six),
    }),
    one('everything-fits-and-the-button-with-the-focus-goes', [
      folded(), press('button'), focus('button'), read('expanded', 'focused'), room('just'),
    ], {
      readings: [{ expanded: true, focused: 'button' }], button: false, focused: 'home', drawn: all, rows: 'one',
    }),
    one('everything-fits-and-a-link-keeps-the-focus', [
      folded(), press('button'), focus('tools'), read('expanded', 'focused'), room('wide'),
    ], { readings: [{ expanded: true, focused: 'tools' }], button: false, focused: 'tools', drawn: all }),
    one('not-open-any-more-when-it-folds-again', [
      folded(), press('button'), read('expanded'), room('wide'), read('button'), room('one'),
    ], { readings: [{ expanded: true }, { button: false }], expanded: false, drawn: oneFolded }),
    one('the-closed-button-with-the-focus-goes', [
      folded(), focus('button'), read('button', 'focused'), room('just'),
    ], { readings: [{ button: true, focused: 'button' }], button: false, focused: 'home' }),
    one('the-focus-goes-to-the-first-link-not-to-text', [
      trail([textHome, products, tools, saws, blade], { room: 'one' }), focus('button'), read('focused'), room('wide'),
    ], { readings: [{ focused: 'button' }], button: false, focused: 'products' }),
    one('the-items-fit-while-open', [
      folded(), press('button'), focus('button'), read('expanded', 'focused'), items(three),
    ], { readings: [{ expanded: true, focused: 'button' }], button: false, focused: 'home', drawn: ids(three) }),
    one('an-open-trail-that-is-taken-away-comes-back-folded', [
      trail(five, { room: 'most' }), press('button'), focus('button'), read('expanded', 'focused'), items([home]),
      read('drawn', 'button', 'focused'), items(three),
    ], {
      readings: [{ expanded: true, focused: 'button' }, { drawn: [], button: false, focused: null }],
      expanded: false, drawn: ['button', 'tools', 'blade'], focused: null,
    }),

    // BC-8 Changes.
    one('the-focused-link-that-is-still-there-keeps-the-focus', [
      trail(), focus('tools'), read('focused'), items([home, tools, saws, blade]),
    ], { readings: [{ focused: 'tools' }], focused: 'tools', drawn: ['home', 'tools', 'saws', 'blade'] }),
    // Long words at both ends of the fold, so that how many items fold does not hang on the typeface.
    one('new-items-fold-the-focused-link-and-the-button-gets-the-focus', [
      trail([longHome, tools, blade], { room: 'just' }), focus('tools'), read('focused', 'button'),
      items([longHome, products, tools, longSaws, blade]),
    ], { readings: [{ focused: 'tools', button: false }], focused: 'button', drawn: mostFolded }),
    // The focused link is gone, and the last link left stands among the folded ones.
    one('the-last-link-is-folded-and-the-button-gets-the-focus', [
      trail(five, { room: 'most' }), focus('saws'), read('focused'),
      items([home, products, tools, { id: 'saws', words: 'Pruning saws' }, blade]),
    ], { readings: [{ focused: 'saws' }], focused: 'button', drawn: mostFolded }),
    one('without-the-focused-link-the-last-link-gets-it', [
      trail(), focus('tools'), read('focused'), items([home, products, saws, blade]),
    ], { readings: [{ focused: 'tools' }], focused: 'saws', drawn: ['home', 'products', 'saws', 'blade'] }),
    one('the-same-words-with-another-address-are-not-the-same-item', [
      trail(), focus('tools'), read('focused'),
      items([home, { ...tools, id: 'moved', href: '/other/' }, saws, blade]),
    ], { readings: [{ focused: 'tools' }], focused: 'saws', drawn: ['home', 'moved', 'saws', 'blade'] }),
    one('the-same-address-with-other-words-is-not-the-same-item', [
      trail(), focus('tools'), read('focused'),
      items([home, { ...tools, id: 'renamed', words: 'Hand tools' }, saws, blade]),
    ], { readings: [{ focused: 'tools' }], focused: 'saws', drawn: ['home', 'renamed', 'saws', 'blade'] }),
    one('the-button-keeps-the-focus', [
      folded(), focus('button'), read('focused'),
      items([home, products, tools, saws, { id: 'axe', words: 'Felling axe, new shaft' }]),
    ], { readings: [{ focused: 'button' }], focused: 'button', button: true, currentTold: ['axe'] }),
    one('with-no-link-left-the-focus-goes-nowhere', [
      trail(), focus('tools'), read('focused'), items([textHome, blade]),
    ], { readings: [{ focused: 'tools' }], focused: null, links: [], drawn: ['home', 'blade'] }),
    one('the-focus-elsewhere-stays', [trail(), press('beside'), read('focused'), items(three)], {
      readings: [{ focused: 'beside' }], focused: 'beside', drawn: ids(three),
    }),
    one('items-set-anew-are-drawn', [trail(two), read('drawn'), items(three)], {
      readings: [{ drawn: ['home', 'blade'] }], drawn: ids(three), toldNames: words(three),
    }),
    one('items-set-anew-as-an-attribute', [
      trail(two, { as: 'attribute' }), read('drawn'), items(three, 'attribute'),
    ], { readings: [{ drawn: ['home', 'blade'] }], drawn: ids(three) }),
    one('a-label-set-anew', [trail(), read('landmark'), label('Your place')], {
      readings: [{ landmark: 'Where you are' }], landmark: 'Your place',
    }),
    one('a-label-that-is-taken-away', [trail(), read('namedBy'), label(null)], {
      readings: [{ namedBy: 'label' }], namedBy: 'own',
    }),
    one('items-set-to-one-take-the-trail-away', [trail(three), read('drawn', 'landmark'), items([home])], {
      readings: [{ drawn: ids(three), landmark: 'Where you are' }], drawn: [], landmark: null, warned: false,
    }),
    one('items-set-wrong-take-the-trail-away', [
      trail(three), read('drawn', 'warned'), items('Home page, Saws'),
    ], { readings: [{ drawn: ids(three), warned: false }], drawn: [], landmark: null, warned: true }),
    one('items-that-come-later-are-drawn', [trail([]), read('drawn', 'landmark'), items(three)], {
      readings: [{ drawn: [], landmark: null }], drawn: ids(three), landmark: 'Where you are',
    }),

    // BC-9 Shared.
    one('the-size-of-a-control', [folded(), read('smallTargets'), press('button')], {
      readings: [{ smallTargets: [] }], smallTargets: [], drawn: all,
    }),
    one('the-part-names-for-styling', [trail(five, { room: 'just' }), read('parts'), room('one')], {
      readings: [{ parts: ['breadcrumb', 'item', 'current', 'separator'] }],
      parts: ['breadcrumb', 'item', 'current', 'separator', 'button'],
    }),
    one('the-link-styles-of-the-page-reach-the-links', [folded({ linkStyle: true }), press('button')], {
      drawn: all, styledLinks: links,
    }),
  ],
};
