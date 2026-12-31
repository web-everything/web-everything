/**
 * Behavioral conformance vectors for the page frame (AS-1 to AS-7), with the rules that it takes over (DW-4 of the
 * drawer, RV-6 and RV-10 of the record table, PP-3 to PP-5 of the badge). Steps and keys:
 * `app-shell-harness-contract.md`.
 */
import type { ConformanceStep, ConformanceVectorSuite } from './schema.js';

const contract = '@webeverything/app-shell';

type Attributes = Record<string, string | boolean | null>;
type Config = { title: string; href: string; slotMain?: boolean };
type Page = {
  slots?: string[]; config?: Config; lang?: string; width?: number; height?: number; controls?: 'many';
  words?: 'long'; theme?: true; scrollPadding?: string; partLater?: true; script?: 'not run'; navEnd?: 'words';
};

const all = ['brand', 'controls', 'nav', 'content', 'footer'];
const but = (...names: string[]) => all.filter((name) => !names.includes(name));
const render = (attributes: Attributes = {}, page: Page = {}): ConformanceStep => (
  { do: 'render', part: 'app-shell', attributes, slots: all, ...page });
const narrow = (attributes: Attributes = {}, page: Page = {}) => render(attributes, { width: 400, ...page });
const config: Config = { title: 'Atlas', href: '/' };

const resize = (width: number, height?: number): ConformanceStep => (
  { do: 'resize', width, ...(height ? { height } : {}) });
const change = (attributes: Attributes): ConformanceStep => ({ do: 'change', attributes });
const read = (...of: string[]): ConformanceStep => ({ do: 'read', of });
const press = (on: string, held?: 'Control'): ConformanceStep => ({ do: 'press', on, ...(held ? { held } : {}) });
const focusOn = (on: string): ConformanceStep => ({ do: 'focusOn', on });
const enter: ConformanceStep = { do: 'key', key: 'Enter' };
const tab: ConformanceStep = { do: 'tab' };
const tabThrough: ConformanceStep = { do: 'tabThrough' };
const type = (on: string, words: string): ConformanceStep => ({ do: 'type', on, words });
const scrollNav: ConformanceStep = { do: 'scrollNav' };
const scrollPage: ConformanceStep = { do: 'scrollPage' };
const mark: ConformanceStep = { do: 'mark' };
const add = (item: string): ConformanceStep => ({ do: 'add', item });
const remove = (item: string): ConformanceStep => ({ do: 'remove', item });
const addPart: ConformanceStep = { do: 'add-part' };
const removePart: ConformanceStep = { do: 'remove-part' };

const frame = (id: string, steps: ConformanceStep[], expect: Record<string, unknown>) => {
  const deep = Object.keys(expect).filter((k) => typeof expect[k] === 'object' && expect[k] !== null);
  return {
    id: `app-shell/frame/${id}`,
    contract,
    steps,
    expect: { ...expect, matchers: Object.fromEntries(deep.map((k) => [k, 'deep-equal' as const])) },
    observeVia: Object.keys(expect),
  };
};

const regions = ['banner', 'main', 'contentinfo'];
const noFooter = ['banner', 'main'];
const holds = (header: string[], main: string[], footer: string[]) => ({ header, main, footer });
const full = holds(['brand', 'controls'], ['content'], ['footer']);
const fromConfig = holds(['c-brand', 'c-control'], ['c-main'], ['c-footer']);
const closed = { name: 'Menu', expanded: false };
const opened = { name: 'Menu', expanded: true };
const drawer = { title: 'Menu', edge: 'start' };
const behind = ['brand', 'content'];
const stops = ['skip', 'brand', 'controls', 'nav-head', 'nav-link', 'nav-field', 'content', 'to-part', 'upper', 'footer'];
const everything = ['brand', 'controls', 'nav', 'content', 'footer'];
const inNav = { opened: true, typed: 'tea', scrolled: true };
/** What the reader does in the navigation before the form changes. */
const used = [press('nav-head'), type('nav-field', 'tea'), scrollNav];
const parts = ['skip', 'header', 'brand', 'controls', 'menu', 'nav', 'main', 'footer'];

export const appShellSuite: ConformanceVectorSuite = {
  standard: 'app-shell',
  contract,
  vectors: [
    // AS-1: regions
    frame('with-everything', [render()], {
      regions, holds: full, navAt: 'side', navLandmarks: ['Main'], warned: false,
    }),
    frame('without-footer', [render({}, { slots: but('footer') })], {
      regions: noFooter, holds: holds(['brand', 'controls'], ['content'], []), warned: false,
    }),
    frame('footer-taken-away', [render(), read('regions'), remove('footer')], {
      readings: [{ regions }], regions: noFooter,
    }),
    frame('without-navigation', [render({}, { slots: but('nav') })], {
      regions, navAt: null, navLandmarks: [], menu: null, columnBeside: false, warned: false,
    }),
    frame('navigation-taken-away-when-narrow', [narrow(), read('menu'), remove('nav')], {
      readings: [{ menu: closed }], menu: null, drawer: null,
    }),
    frame('navigation-taken-away-when-wide', [render(), read('columnBeside'), remove('nav')], {
      readings: [{ columnBeside: true }], columnBeside: false, navAt: null, navLandmarks: [],
    }),
    frame('without-brand', [render({}, { slots: but('brand') })], {
      regions, holds: holds(['controls'], ['content'], ['footer']), warned: false,
    }),
    frame('without-controls', [render({}, { slots: but('controls') })], {
      regions, holds: holds(['brand'], ['content'], ['footer']), warned: false,
    }),
    frame('config-alone-draws', [render({}, { slots: [], config })], {
      regions, holds: fromConfig, navLandmarks: ['Main'], brandWords: 'Atlas', brandLink: 'https://site.example/', warned: false,
    }),
    frame('slots-win-over-config', [render({}, { config })], { holds: full, warned: true }),
    frame('one-slot-wins-over-config', [render({}, { slots: ['footer'], config })], {
      holds: holds([], [], ['footer']), warned: true,
    }),
    frame('config-with-the-content-of-the-page', [
      render({}, { slots: ['content'], config: { ...config, slotMain: true } }),
    ], { holds: holds(['c-brand', 'c-control'], ['content'], ['c-footer']), warned: false }),
    frame('config-words-are-words', [render({}, { slots: [], config: { title: '<em>Atlas</em>', href: '/' } })], {
      brandWords: '<em>Atlas</em>', warned: false,
    }),
    frame('config-address-empty', [render({}, { slots: [], config: { title: 'Atlas', href: '' } })], {
      brandWords: 'Atlas', brandLink: null, warned: false,
    }),
    frame('config-address-refused', [
      render({}, { slots: [], config: { title: 'Atlas', href: 'javascript:alert(1)' } }),
    ], { brandWords: 'Atlas', brandLink: null, warned: true }),
    frame('config-address-with-a-login', [
      render({}, { slots: [], config: { title: 'Atlas', href: 'https://sam:word@atlas.example/' } }),
    ], { brandWords: 'Atlas', brandLink: null, warned: true }),
    frame('config-address-with-only-a-password', [
      render({}, { slots: [], config: { title: 'Atlas', href: 'https://:word@atlas.example/' } }),
    ], { brandWords: 'Atlas', brandLink: null, warned: true }),
    frame('config-address-that-is-relative', [render({}, { slots: [], config: { title: 'Atlas', href: 'start/' } })], {
      brandWords: 'Atlas', brandLink: 'https://site.example/app/start/', warned: false,
    }),

    // AS-2: skip
    frame('the-first-stop-is-the-skip-link', [render(), read('skipSeen', 'focused'), tab], {
      readings: [{ skipSeen: false, focused: 'start' }], focused: 'skip', skipSeen: true,
    }),
    frame('the-skip-link-goes-out-of-sight', [render(), tab, read('skipSeen'), tab], {
      readings: [{ skipSeen: true }], focused: 'brand', skipSeen: false,
    }),
    frame('the-skip-link-moves-the-focus-only', [render(), tab, read('focused'), enter], {
      readings: [{ focused: 'skip' }], focused: 'main', address: 'https://site.example/app/page', historyAdded: 0,
      visits: 0,
    }),
    frame('tab-goes-on-into-the-content', [render(), tab, enter, tab], { focused: 'content' }),
    frame('the-content-region-is-no-stop', [render(), tabThrough], { reached: stops }),
    frame('its-words-in-english', [narrow()], { englishWords: ['Skip to content', 'Menu'], unnamed: [] }),
    frame('its-words-in-german', [narrow({}, { lang: 'de' })], { englishWords: [], unnamed: [] }),

    // AS-3: two forms
    frame('just-above-the-default', [render({}, { width: 801 })], { navAt: 'side', menu: null }),
    frame('at-the-default', [render({}, { width: 800 })], { navAt: 'side', menu: null }),
    frame('just-below-the-default', [render({}, { width: 799 })], {
      navAt: null, menu: closed, navLandmarks: [], drawer: null, warned: false,
    }),
    frame('just-below-a-given-width', [render({ 'narrow-below': '1000' }, { width: 999 })], {
      navAt: null, menu: closed, warned: false,
    }),
    frame('at-a-given-width', [render({ 'narrow-below': '1000' }, { width: 1000 })], {
      navAt: 'side', menu: null, warned: false,
    }),
    frame('a-width-that-is-no-number-is-narrow-at-799', [render({ 'narrow-below': '600px' }, { width: 799 })], {
      navAt: null, menu: closed, warned: true,
    }),
    frame('a-width-that-is-no-number-is-wide-at-801', [render({ 'narrow-below': 'wide' }, { width: 801 })], {
      navAt: 'side', menu: null, warned: true,
    }),
    frame('narrow-below-changed', [render({}, { width: 900 }), read('menu'), change({ 'narrow-below': '1000' })], {
      readings: [{ menu: null }], menu: closed, navAt: null,
    }),
    frame('the-navigation-scrolls-by-itself-and-stays', [render(), scrollPage], {
      navStays: true, navScrolls: true,
    }),
    frame('nav-place-side', [render({ 'nav-place': 'side' })], { navAt: 'side', columnBeside: true, warned: false }),
    frame('nav-place-header', [render({ 'nav-place': 'header' })], {
      navAt: 'header', columnBeside: false, menu: null, navLandmarks: ['Main'], warned: false,
    }),
    frame('nav-place-header-when-narrow', [narrow({ 'nav-place': 'header' }), read('menu', 'navAt'), press('menu')], {
      readings: [{ menu: closed, navAt: null }], drawer,
    }),
    frame('nav-place-unknown', [render({ 'nav-place': 'top' })], { navAt: 'side', columnBeside: true, warned: true }),
    frame('nav-place-changed', [render(), read('navAt'), change({ 'nav-place': 'header' })], {
      readings: [{ navAt: 'side' }], navAt: 'header', columnBeside: false,
    }),
    frame('a-nav-label-names-button-and-drawer', [narrow({ 'nav-label': 'Sections' }), press('menu')], {
      menu: { name: 'Sections', expanded: true }, drawer: { title: 'Sections', edge: 'start' }, navLandmarks: ['Main'],
    }),
    frame('the-controls-stay-in-the-header-when-narrow', [narrow()], { holds: full, menu: closed }),
    frame('the-button-is-told-closed-and-open', [
      narrow(), read('menu'), press('menu'), read('menu'), press('close'),
    ], { readings: [{ menu: closed }, { menu: opened }], menu: closed, focused: 'menu' }),
    frame('the-drawer-holds-the-reader', [
      narrow(), read('drawer', 'pointerReaches', 'readerReaches', 'pageScrolls'), press('menu'),
    ], {
      readings: [{ drawer: null, pointerReaches: behind, readerReaches: behind, pageScrolls: true }],
      drawer, pointerReaches: [], readerReaches: [], pageScrolls: false,
    }),
    frame('a-link-closes-the-drawer', [narrow(), press('menu'), read('drawer'), press('nav-link')], {
      readings: [{ drawer }], drawer: null, focusedAtClick: 'menu', pageScrolls: true,
    }),

    // AS-4: changing form
    frame('wide-to-narrow-and-back', [
      render(), ...used, mark, resize(400), press('menu'), read('drawer', 'navState', 'stillThere'), press('close'),
      resize(1200),
    ], { readings: [{ drawer, navState: inNav, stillThere: everything }], navState: inNav, stillThere: everything, taken: [] }),
    frame('narrow-to-wide-and-back', [
      narrow(), press('menu'), ...used, mark, press('close'), resize(1200),
      read('navAt', 'navState', 'stillThere'), resize(400), press('menu'),
    ], { readings: [{ navAt: 'side', navState: inNav, stillThere: everything }], navState: inNav, stillThere: everything, taken: [] }),
    frame('open-drawer-when-it-becomes-wide', [
      narrow(), press('menu'), read('drawer', 'pageScrolls', 'pointerReaches'), resize(1200),
    ], {
      readings: [{ drawer, pageScrolls: false, pointerReaches: [] }],
      atFirstFrame: { drawer: null, pageScrolls: true, pointerReaches: behind }, cancels: 0, navAt: 'side',
    }),
    frame('the-focus-in-the-drawer-stays-when-wide', [
      narrow(), press('menu'), focusOn('nav-field'), read('focused', 'drawer'), resize(1200),
    ], { readings: [{ focused: 'nav-field', drawer }], focused: 'nav-field', drawer: null }),
    frame('closed-again-after-wide-and-narrow', [
      narrow(), press('menu'), read('drawer'), resize(1200), resize(400),
    ], {
      readings: [{ drawer }], drawer: null, menu: closed, pageScrolls: true,
    }),
    frame('the-focus-in-the-navigation-goes-to-the-button', [
      render(), focusOn('nav-link'), read('focused'), resize(400),
    ], { readings: [{ focused: 'nav-link' }], focused: 'menu', drawer: null }),
    frame('the-focus-elsewhere-stays-when-narrow', [render(), focusOn('content'), resize(400)], {
      focused: 'content', menu: closed,
    }),
    frame('the-focus-elsewhere-stays-when-wide', [narrow(), focusOn('content'), resize(1200)], {
      focused: 'content', navAt: 'side',
    }),

    frame('the-focus-on-the-button-goes-into-the-navigation', [
      narrow(), focusOn('menu'), read('focused', 'drawer'), resize(1200),
    ], { readings: [{ focused: 'menu', drawer: null }], focused: 'nav-head', navAt: 'side' }),
    frame('the-focus-on-the-drawer-title-goes-into-the-navigation', [
      narrow(), press('menu'), read('focused', 'drawer'), resize(1200),
    ], { readings: [{ focused: 'title', drawer }], focused: 'nav-head', drawer: null, navAt: 'side' }),
    frame('the-focus-on-close-goes-into-the-navigation', [
      narrow(), press('menu'), focusOn('close'), read('focused', 'drawer'), resize(1200),
    ], { readings: [{ focused: 'close', drawer }], focused: 'nav-head', drawer: null, navAt: 'side' }),
    frame('the-focus-goes-into-a-navigation-in-the-header', [
      narrow({ 'nav-place': 'header' }), press('menu'), read('focused', 'drawer'), resize(1200),
    ], { readings: [{ focused: 'title', drawer }], focused: 'nav-head', drawer: null, navAt: 'header' }),

    frame('the-focus-from-the-drawer-goes-to-a-thing-in-sight', [
      narrow(), press('menu'), ...used, focusOn('close'), read('focused', 'drawer', 'navState'), resize(1200),
    ], {
      readings: [{ focused: 'close', drawer, navState: inNav }], focused: 'nav-link', navFocusSeen: true, navState: inNav,
      navAt: 'side',
    }),
    frame('the-focus-from-the-button-goes-to-a-thing-in-sight', [
      narrow(), press('menu'), ...used, press('close'), read('focused', 'drawer'), resize(1200),
    ], {
      readings: [{ focused: 'menu', drawer: null }], focused: 'nav-link', navFocusSeen: true, navState: inNav, navAt: 'side',
    }),

    // AS-5: header
    frame('the-header-stays', [render(), scrollPage], { headerStays: true }),
    frame('scroll-header-lets-it-scroll', [render({ 'scroll-header': true }), scrollPage], { headerStays: false }),
    frame('scroll-header-added', [
      render({}, { scrollPadding: '12px' }), read('headerStays'), scrollPage, change({ 'scroll-header': true }),
    ], { readings: [{ headerStays: true }], headerStays: false, rootPadding: 'page' }),
    frame('scroll-header-taken-away', [
      render({ 'scroll-header': true }), read('headerStays', 'rootPadding'), scrollPage, change({ 'scroll-header': null }),
      scrollPage, focusOn('upper'),
    ], {
      readings: [{ headerStays: false, rootPadding: 'none' }], focused: 'upper', headerStays: true, underHeader: false,
    }),
    frame('the-focus-is-not-under-the-header', [render(), scrollPage, focusOn('upper')], {
      focused: 'upper', underHeader: false, headerStays: true,
    }),
    // The page's own padding is lower than the header, so it does not keep the focus in sight by itself.
    frame('the-focus-is-not-under-the-header-with-a-padding-of-the-page', [
      render({}, { scrollPadding: '12px' }), scrollPage, focusOn('upper'),
    ], { focused: 'upper', underHeader: false, headerStays: true }),
    frame('a-link-target-is-not-under-the-header', [render(), press('to-part')], {
      underHeader: false, headerStays: true,
    }),
    // The same for each way in which the header comes to stay, and beside a padding of the page that is too low.
    frame('a-link-target-is-not-under-the-header-with-a-padding-of-the-page', [
      render({}, { scrollPadding: '12px' }), press('to-part'),
    ], { underHeader: false, headerStays: true }),
    frame('a-link-target-is-not-under-a-header-that-stays-again', [
      render({ 'scroll-header': true }), read('headerStays'), change({ 'scroll-header': null }), press('to-part'),
    ], { readings: [{ headerStays: false }], underHeader: false, headerStays: true }),
    frame('a-link-target-is-not-under-a-header-that-is-low-again', [
      render({}, { width: 320, height: 256 }), add('controls'), read('headerStays'), remove('controls'), press('to-part'),
    ], { readings: [{ headerStays: false }], underHeader: false, headerStays: true }),
    frame('a-link-target-is-not-under-a-header-that-comes-later', [render({}, { partLater: true }), addPart, press('to-part')], {
      underHeader: false, headerStays: true,
    }),
    // The rest of the grid: each way the header comes to stay, with and without a lower padding of the page.
    frame('a-link-target-is-not-under-a-header-that-stays-again-with-a-padding-of-the-page', [
      render({ 'scroll-header': true }, { scrollPadding: '12px' }), read('headerStays'),
      change({ 'scroll-header': null }), press('to-part'),
    ], { readings: [{ headerStays: false }], underHeader: false, headerStays: true }),
    frame('a-link-target-is-not-under-a-header-that-is-low-again-with-a-padding-of-the-page', [
      render({}, { width: 320, height: 256, scrollPadding: '12px' }), add('controls'), read('headerStays'),
      remove('controls'), press('to-part'),
    ], { readings: [{ headerStays: false }], underHeader: false, headerStays: true }),
    frame('a-link-target-is-not-under-a-header-that-comes-later-with-a-padding-of-the-page', [
      render({}, { partLater: true, scrollPadding: '12px' }), addPart, press('to-part'),
    ], { underHeader: false, headerStays: true }),
    frame('the-focus-is-not-under-a-header-that-stays-again-with-a-padding-of-the-page', [
      render({ 'scroll-header': true }, { scrollPadding: '12px' }), read('headerStays'), scrollPage,
      change({ 'scroll-header': null }), scrollPage, focusOn('upper'),
    ], { readings: [{ headerStays: false }], focused: 'upper', underHeader: false, headerStays: true }),
    frame('the-focus-is-not-under-a-header-that-is-low-again', [
      render({}, { width: 320, height: 256 }), add('controls'), read('headerStays'), scrollPage,
      remove('controls'), scrollPage, focusOn('upper'),
    ], { readings: [{ headerStays: false }], focused: 'upper', underHeader: false, headerStays: true }),
    frame('the-focus-is-not-under-a-header-that-comes-later', [
      render({}, { partLater: true }), addPart, scrollPage, focusOn('upper'),
    ], { focused: 'upper', underHeader: false, headerStays: true }),
    frame('the-focus-after-a-link-is-not-under-the-header', [render(), press('to-part'), focusOn('upper')], {
      focused: 'upper', underHeader: false, headerStays: true,
    }),
    frame('the-page-gets-its-scroll-padding-back', [
      render({}, { partLater: true, scrollPadding: '12px' }), read('rootPadding'), addPart, scrollPage,
      focusOn('upper'), read('headerStays', 'underHeader'), scrollPage, removePart,
    ], { readings: [{ rootPadding: 'page' }, { headerStays: true, underHeader: false }], rootPadding: 'page' }),
    frame('no-scroll-padding-is-left-behind', [render(), read('headerStays'), scrollPage, removePart], {
      readings: [{ headerStays: true }], rootPadding: 'none',
    }),
    frame('scroll-header-sets-nothing', [render({ 'scroll-header': true }, { scrollPadding: '12px' })], {
      rootPadding: 'page',
    }),

    // AS-6: without script
    frame('without-script', [render({}, { script: 'not run' }), tabThrough], {
      order: everything, reached: stops.filter((s) => s !== 'skip'),
    }),
    frame('without-script-in-a-small-window', [render({}, { script: 'not run', width: 400 })], { order: everything }),

    // AS-7: shared
    frame('long-words-when-wide', [render({}, { words: 'long' })], { sideways: false, cutOff: [] }),
    frame('long-words-in-the-drawer', [render({}, { words: 'long', width: 320 }), press('menu')], {
      sideways: false, cutOff: [], drawer,
    }),
    frame('a-tall-header-scrolls-away', [
      render({}, { width: 320, height: 256, controls: 'many', scrollPadding: '12px' }), scrollPage,
    ], { headerStays: false, rootPadding: 'page', sideways: false }),
    frame('a-low-header-stays', [render({}, { width: 320, height: 256 }), scrollPage], { headerStays: true }),
    frame('a-header-that-grows-goes', [
      render({}, { width: 320, height: 256 }), read('headerStays'), scrollPage, add('controls'), scrollPage,
    ], { readings: [{ headerStays: true }], headerStays: false }),
    frame('a-header-that-shrinks-stays-again', [
      render({}, { width: 320, height: 256, controls: 'many' }), read('headerStays'), scrollPage, remove('controls'), scrollPage,
    ], { readings: [{ headerStays: false }], headerStays: true }),
    frame('the-window-shrinks-and-the-header-settles', [
      render({}, { controls: 'many', scrollPadding: '12px' }), read('headerStays'), scrollPage, mark, resize(320, 256),
    ], { readings: [{ headerStays: true }], headerStays: false, switches: 1, rootPadding: 'page' }),
    frame('large-enough-to-press', [narrow(), tab], { smallTargets: [] }),
    frame('colours-come-from-named-values', [narrow({}, { theme: true }), tab], { ownColours: [] }),
    frame('the-part-names-for-styling', [narrow()], { partNames: parts }),

    // Branches: what comes later or is set again, each slot beside config, other ways to close, and given text
    frame('footer-added-later', [render({}, { slots: but('footer') }), read('regions'), add('footer')], {
      readings: [{ regions: noFooter }], regions, holds: full,
    }),
    frame('navigation-added-when-narrow', [narrow({}, { slots: but('nav') }), read('menu'), add('nav')], {
      readings: [{ menu: null }], menu: closed,
    }),
    frame('a-brand-slot-wins-over-config', [render({}, { slots: ['brand'], config })], {
      holds: holds(['brand'], [], []), warned: true,
    }),
    frame('a-controls-slot-wins-over-config', [render({}, { slots: ['controls'], config })], {
      holds: holds(['controls'], [], []), warned: true,
    }),
    frame('a-navigation-slot-wins-over-config', [render({}, { slots: ['nav'], config })], {
      holds: holds([], [], []), navLandmarks: ['Main'], warned: true,
    }),
    frame('config-set-again', [
      render({}, { slots: [], config }), read('brandWords'),
      { do: 'setConfig', config: { title: 'Borealis', href: 'b/' } } as ConformanceStep,
    ], {
      readings: [{ brandWords: 'Atlas' }], brandWords: 'Borealis', brandLink: 'https://site.example/app/b/', warned: false,
    }),
    frame('config-address-of-another-scheme', [
      render({}, { slots: [], config: { title: 'Atlas', href: 'mailto:sam@atlas.example' } }),
    ], { brandWords: 'Atlas', brandLink: null, warned: true }),
    frame('config-address-over-http', [
      render({}, { slots: [], config: { title: 'Atlas', href: 'http://atlas.example/' } }),
    ], { brandLink: 'http://atlas.example/', warned: false }),
    frame('markup-in-the-nav-label-stays-words', [narrow({ 'nav-label': '<b>Go</b>' }), press('menu')], {
      menu: { name: '<b>Go</b>', expanded: true }, drawer: { title: '<b>Go</b>', edge: 'start' },
    }),
    frame('nav-label-changed-and-taken-away', [
      narrow(), change({ 'nav-label': 'Sections' }), read('menu'), press('menu'), read('drawer'), press('close'),
      change({ 'nav-label': null }),
    ], {
      readings: [{ menu: { name: 'Sections', expanded: false } }, { drawer: { title: 'Sections', edge: 'start' } }],
      menu: closed,
    }),
    frame('nav-place-changed-to-an-unknown-word', [
      render({ 'nav-place': 'header' }), read('navAt', 'warned'), change({ 'nav-place': 'top' }),
    ], { readings: [{ navAt: 'header', warned: false }], navAt: 'side', columnBeside: true, warned: true }),
    frame('narrow-below-taken-away', [
      render({ 'narrow-below': '1000' }, { width: 900 }), read('menu'), change({ 'narrow-below': null }),
    ], { readings: [{ menu: closed }], menu: null, navAt: 'side' }),
    frame('escape-tells-the-button-closed', [narrow(), press('menu'), read('menu'), { do: 'key', key: 'Escape' }], {
      readings: [{ menu: opened }], menu: closed, drawer: null, focused: 'menu', pageScrolls: true,
    }),
    frame('a-link-tells-the-button-closed', [narrow(), press('menu'), read('menu'), press('nav-link')], {
      readings: [{ menu: opened }], menu: closed, drawer: null,
    }),
    frame('with-nothing-in-sight-the-navigation-shows-the-focus', [
      narrow({}, { navEnd: 'words' }), press('menu'), { do: 'scrollNavToEnd' }, focusOn('close'),
      read('focused', 'drawer'), resize(1200),
    ], { readings: [{ focused: 'close', drawer }], focused: 'nav-head', navFocusSeen: true, navAt: 'side' }),
    frame('the-scroll-padding-follows-the-header', [
      render({}, { width: 320, height: 256, scrollPadding: '12px' }), read('headerStays'), scrollPage,
      add('controls'), read('headerStays', 'rootPadding'), scrollPage, remove('controls'), scrollPage, focusOn('upper'),
    ], {
      readings: [{ headerStays: true }, { headerStays: false, rootPadding: 'page' }], focused: 'upper',
      headerStays: true, underHeader: false,
    }),
    frame('a-header-stays-again-when-the-window-grows', [
      render({}, { width: 320, height: 256, controls: 'many' }), read('headerStays'), scrollPage, resize(1200, 900), scrollPage,
    ], { readings: [{ headerStays: false }], headerStays: true }),
  ],
};
