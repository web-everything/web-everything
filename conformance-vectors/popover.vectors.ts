/**
 * Behavioral conformance vectors for the popover, a panel that a button opens (PO-1 to PO-9).
 * Steps and keys: `popover-harness-contract.md`.
 */
import type { ConformanceStep, ConformanceVectorSuite } from './schema.js';

const contract = '@webeverything/popover';

type Attributes = Record<string, string | boolean | null>;
type Item = {
  id: string; kind: 'field' | 'button' | 'text' | 'link' | 'inner'; words: string; autofocus?: boolean;
  opens?: 'new-tab' | 'menu' | 'dialog'; takesFocus?: boolean; cancels?: boolean;
};
type Page = {
  window?: number; main?: false; raised?: true; inside?: 'dialog'; at?: 'edge' | 'clipped' | 'bar'; textSize?: 'large';
  motion?: 'reduced'; script?: 'off';
};

const note: Item = { id: 'note', kind: 'field', words: 'Note' };
const more: Item = { id: 'more', kind: 'button', words: 'More' };
const text: Item = { id: 'text', kind: 'text', words: 'This can take a while. '.repeat(80).trim() };
/** Stands after an item, so that there is enough below it to scroll it to the top. */
const below: Item = { id: 'below', kind: 'text', words: text.words };
const last: Item = { id: 'last', kind: 'button', words: 'Done' };
const help: Item = { id: 'help', kind: 'link', words: 'Help' };
const share: Item = { id: 'share', kind: 'inner', words: 'Share', opens: 'menu' };
const ask: Item = { id: 'ask', kind: 'inner', words: 'Sign out', opens: 'dialog' };
const settings = ['Settings'];

const panel = (
  content: Item[] = [note, more], page: Page = {}, attributes: Attributes = { label: 'Your settings' },
  buttons: string[] = settings,
): ConformanceStep => ({ do: 'render', part: 'popover', attributes, buttons, content, ...page });
/** The same panel in a window that is narrow by the default. */
const sheet = (content: Item[] = [note, more], page: Page = {}, attributes?: Attributes, buttons?: string[]) =>
  panel(content, { window: 320, ...page }, attributes, buttons);

const press = (on: string, held?: 'Control'): ConformanceStep => ({ do: 'press', on, ...(held ? { held } : {}) });
const button = press('button');
const beside: ConformanceStep = { do: 'press-beside' };
const key = (name: 'Enter' | ' ' | 'Escape'): ConformanceStep => ({ do: 'key', key: name });
const escape = key('Escape');
const tab: ConformanceStep = { do: 'tab' };
const backTab: ConformanceStep = { do: 'back-tab' };
const focus = (on: string): ConformanceStep => ({ do: 'focus', on });
const set = (to: boolean): ConformanceStep => ({ do: 'set', property: 'open', to });
const change = (attributes: Attributes): ConformanceStep => ({ do: 'change', attributes });
const width = (to: number): ConformanceStep => ({ do: 'width', to });
const type = (on: string, words: string): ConformanceStep => ({ do: 'type', on, words });
const scroll = (to: string): ConformanceStep => ({ do: 'scroll', to });
const add = (item: Item): ConformanceStep => ({ do: 'add', item });
const remove = (id: string): ConformanceStep => ({ do: 'remove', id });
const hide = (id: string): ConformanceStep => ({ do: 'hide', id });
const removePart: ConformanceStep = { do: 'remove-part' };
const leaveWindow: ConformanceStep = { do: 'leave-window' };
const stop: ConformanceStep = { do: 'stop', event: 'open-change' };
const read = (...of: string[]): ConformanceStep => ({ do: 'read', of });

const one = (id: string, steps: ConformanceStep[], expect: Record<string, unknown>) => {
  const deep = Object.keys(expect).filter((k) => typeof expect[k] === 'object' && expect[k] !== null);
  return {
    id: `popover/panel/${id}`,
    contract,
    steps,
    expect: { ...expect, matchers: Object.fromEntries(deep.map((k) => [k, 'deep-equal' as const])) },
    observeVia: Object.keys(expect),
  };
};

const opened = { open: true, reason: 'button' };
const closed = (reason: string) => ({ open: false, reason });
const both = ['before', 'after'];

export const popoverSuite: ConformanceVectorSuite = {
  standard: 'popover',
  contract,
  vectors: [
    // PO-1 Button.
    one('the-button-is-told-whether-it-is-open', [
      panel(), read('buttonTold', 'shown'), button, read('buttonTold', 'shown'), button,
    ], {
      readings: [{ buttonTold: 'closed', shown: false }, { buttonTold: 'open', shown: true }], buttonTold: 'closed',
      shown: false, warned: false,
    }),
    one('no-button-warns', [panel([note], {}, { label: 'Your settings' }, [])], { warned: true }),
    one('of-two-buttons-the-first-counts', [
      panel([note], {}, {}, ['Settings', 'Other']), press('button-2'), read('shown'), button,
    ], { warned: true, readings: [{ shown: false }], shown: true, name: 'Settings' }),

    // PO-2 Name.
    one('the-buttons-words-name-the-panel', [panel([note], {}, {}), button], {
      name: 'Settings', heading: '', warned: false,
    }),
    one('the-label-comes-before-the-buttons-words', [panel(), button], {
      name: 'Your settings', heading: '', warned: false,
    }),
    one('the-label-is-the-heading-of-the-sheet', [sheet(), button], {
      name: 'Your settings', heading: 'Your settings',
    }),
    one('the-buttons-words-are-the-heading-of-the-sheet', [sheet([note], {}, {}), button], {
      name: 'Settings', heading: 'Settings', warned: false,
    }),
    one('neither-label-nor-words-warns', [panel([note], {}, {}, [''])], { warned: true }),

    // PO-3 Two forms.
    one('just-below-600-is-a-sheet', [panel([note], { window: 599 }), button], { form: 'sheet' }),
    one('at-600-it-lies-beside', [panel([note], { window: 600 }), button], { form: 'beside' }),
    one('narrow-below-moves-the-limit-up', [
      panel([note], { window: 799 }, { label: 'Your settings', 'narrow-below': '800' }), button,
    ], { form: 'sheet' }),
    one('at-narrow-below-it-lies-beside', [
      panel([note], { window: 400 }, { label: 'Your settings', 'narrow-below': '400' }), button,
    ], { form: 'beside' }),
    one('a-narrow-below-that-cannot-be-read-is-the-default', [
      panel([note], { window: 599 }, { label: 'Your settings', 'narrow-below': 'small' }), button, read('form'),
      width(600),
    ], { readings: [{ form: 'sheet' }], form: 'beside' }),
    one('the-window-becomes-narrow-while-it-is-open', [
      panel([text, note, below]), button, press('note'), type('note', 'Milk'), scroll('note'),
      read('form', 'pointerReaches'), width(320),
    ], {
      readings: [{ form: 'beside', pointerReaches: both }], form: 'sheet', shown: true, typed: 'Milk',
      scrollPlace: 'note', focused: 'note', pointerReaches: [], events: [opened],
    }),
    one('the-window-becomes-wide-while-it-is-open', [
      sheet([text, note, below]), button, press('note'), type('note', 'Milk'), scroll('note'),
      read('form', 'pointerReaches'), width(1024),
    ], {
      readings: [{ form: 'sheet', pointerReaches: [] }], form: 'beside', shown: true, typed: 'Milk',
      scrollPlace: 'note', focused: 'note', pointerReaches: both, events: [opened],
    }),
    one('narrow-the-focus-goes-from-the-button-to-the-heading', [
      panel(), button, read('form', 'focused'), width(320),
    ], { readings: [{ form: 'beside', focused: 'button' }], form: 'sheet', focused: 'title', events: [opened] }),
    one('narrow-a-focus-elsewhere-on-the-page-goes-to-the-heading', [
      panel(), focus('before'), set(true), read('shown', 'form', 'focused'), width(320),
    ], {
      readings: [{ shown: true, form: 'beside', focused: 'before' }], form: 'sheet', focused: 'title', focusInPanel: true,
      events: [],
    }),
    one('wide-the-focus-goes-from-the-heading-to-the-button', [
      sheet(), button, read('form', 'focused'), width(1024),
    ], { readings: [{ form: 'sheet', focused: 'title' }], form: 'beside', focused: 'button', events: [opened] }),
    one('wide-the-focus-goes-from-close-to-the-button', [
      sheet(), button, tab, read('form', 'focused'), width(1024),
    ], { readings: [{ form: 'sheet', focused: 'close' }], form: 'beside', focused: 'button', events: [opened] }),
    one('the-window-changes-while-it-is-closed', [
      panel(), button, read('form'), button, width(320), read('shown', 'events'), button,
    ], {
      readings: [{ form: 'beside' }, { shown: false, events: [opened, closed('button')] }], form: 'sheet',
      events: [opened, closed('button'), opened],
    }),

    // PO-4 Wide.
    one('wide-it-lies-over-the-page-beside-its-button', [panel([note], { raised: true }), button], {
      shown: true, onTop: true, byButton: true, pageMoved: false,
    }),
    one('it-is-not-cut-off-by-what-it-stands-in', [panel([note], { at: 'clipped' }), button], {
      shown: true, cutOff: false, inWindow: true,
    }),
    one('it-stays-in-the-window', [panel([note], { at: 'edge' }), button], {
      shown: true, inWindow: true, byButton: true,
    }),
    one('above-a-button-in-a-bar-with-narrow-below-0', [
      panel([note], { window: 320, at: 'bar' }, { label: 'Your settings', 'narrow-below': '0' }), button,
    ], {
      shown: true, form: 'beside', role: 'group', above: true, inWindow: true, byButton: true, pointerReaches: both,
      reachable: ['note'],
    }),
    one('long-content-scrolls-inside-the-panel', [panel([text, note]), button], {
      reachable: ['text', 'note'], inWindow: true,
    }),
    one('wide-the-page-behind-stays-usable', [panel(), button], {
      shown: true, pointerReaches: both, readerReaches: both, pageScrolls: true,
    }),
    one('wide-it-is-a-named-group-after-the-button', [panel(), button], {
      role: 'group', name: 'Your settings', readerOrder: ['before', 'button', 'panel', 'after'],
    }),
    one('tab-goes-from-the-button-into-the-panel', [
      panel(), button, tab, read('focused'), tab,
    ], { readings: [{ focused: 'note' }], focused: 'more', shown: true }),

    // PO-5 Narrow.
    one('narrow-the-page-behind-is-out-of-reach', [
      sheet([note], { raised: true }), read('pointerReaches', 'readerReaches', 'pageScrolls'), button,
    ], {
      readings: [{ pointerReaches: both, readerReaches: both, pageScrolls: true }], pointerReaches: [],
      readerReaches: [], pageScrolls: false, onTop: true,
    }),
    one('the-sheet-stands-at-the-lower-edge-with-close', [sheet(), button], {
      role: 'dialog', atLowerEdge: true, closeSeen: true,
    }),
    one('tab-stays-in-the-sheet', [
      sheet(), button, tab, read('focused'), tab, read('focused'), tab, read('focused'), tab,
    ], {
      readings: [{ focused: 'close' }, { focused: 'note' }, { focused: 'more' }], focused: 'close', shown: true,
    }),
    one('shift-tab-from-the-first-place-stays-in-the-sheet', [sheet(), button, tab, read('focused'), backTab], {
      readings: [{ focused: 'close' }], focusInPanel: true, shown: true,
    }),
    one('shift-tab-from-the-heading-stays-in-the-sheet', [sheet(), button, read('focused'), backTab], {
      readings: [{ focused: 'title' }], focusInPanel: true, shown: true,
    }),
    one('long-content-scrolls-inside-the-sheet', [sheet([text, note], { textSize: 'large' }), button], {
      inSight: ['title', 'close'], reachable: ['text', 'note'], inWindow: true,
    }),

    // PO-6 Open and focus.
    one('a-press-opens-and-the-focus-stays-on-the-button', [panel(), button], {
      shown: true, focused: 'button', events: [opened],
    }),
    one('enter-opens-and-closes', [panel(), focus('button'), key('Enter'), read('shown'), key('Enter')], {
      readings: [{ shown: true }], shown: false, events: [opened, closed('button')], focused: 'button',
    }),
    one('a-blank-opens-and-closes', [panel(), focus('button'), key(' '), read('shown'), key(' ')], {
      readings: [{ shown: true }], shown: false, events: [opened, closed('button')], focused: 'button',
    }),
    one('autofocus-takes-the-focus-at-the-buttons-opening', [panel([note, { ...more, autofocus: true }]), button], {
      shown: true, focused: 'more',
    }),
    one('autofocus-takes-no-focus-when-the-page-opens-it', [
      panel([note, { ...more, autofocus: true }]), focus('before'), set(true),
    ], { shown: true, focused: 'before' }),
    one('in-the-sheet-the-focus-goes-to-the-heading', [sheet(), button], { shown: true, focused: 'title' }),
    one('in-the-sheet-autofocus-takes-the-focus', [sheet([note, { ...more, autofocus: true }]), button], {
      shown: true, focused: 'more',
    }),
    one('a-sheet-that-the-page-opens-takes-the-focus', [sheet(), focus('before'), set(true)], {
      shown: true, form: 'sheet', focused: 'title', events: [],
    }),
    one('a-sheet-that-the-page-opens-looks-for-autofocus', [
      sheet([note, { ...more, autofocus: true }]), focus('before'), set(true),
    ], { shown: true, form: 'sheet', focused: 'more', events: [] }),

    one('without-a-label-the-focus-goes-to-the-heading', [sheet([note], {}, {}), button], {
      shown: true, form: 'sheet', heading: 'Settings', focused: 'title',
    }),
    one('without-a-label-a-sheet-that-the-page-opens-takes-the-focus', [
      sheet([note], {}, {}), focus('before'), set(true),
    ], { shown: true, form: 'sheet', heading: 'Settings', focused: 'title', events: [] }),

    // PO-7 Close.
    one('escape-closes-the-panel-and-not-what-it-stands-in', [
      panel([note], { inside: 'dialog' }), button, press('note'), read('shown', 'outerOpen'), escape,
    ], {
      readings: [{ shown: true, outerOpen: true }], shown: false, outerOpen: true, focused: 'button',
      events: [opened, closed('escape')],
    }),
    one('escape-closes-the-sheet', [sheet(), button, read('shown'), escape], {
      readings: [{ shown: true }], shown: false, focused: 'button', events: [opened, closed('escape')],
    }),
    one('wide-a-press-beside-leaves-the-focus-where-it-put-it', [
      panel(), button, press('note'), read('shown'), press('after'),
    ], { readings: [{ shown: true }], shown: false, focused: 'after', events: [opened, closed('outside')] }),
    one('narrow-a-press-beside-gives-the-focus-to-the-button', [
      sheet(), button, press('note'), read('shown'), press('after'),
    ], { readings: [{ shown: true }], shown: false, focused: 'button', events: [opened, closed('outside')] }),
    one('it-closes-when-the-focus-goes-on-at-the-end', [
      panel(), button, tab, tab, read('shown', 'focused'), tab,
    ], {
      readings: [{ shown: true, focused: 'more' }], shown: false, focused: 'after', events: [opened, closed('focus')],
    }),
    one('it-closes-when-the-focus-goes-back-past-the-button', [panel(), button, read('shown'), backTab], {
      readings: [{ shown: true }], shown: false, focused: 'before', events: [opened, closed('focus')],
    }),
    one('another-window-does-not-close-it', [panel(), button, press('note'), leaveWindow], {
      windowLeft: true, shown: true, events: [opened],
    }),
    one('a-link-followed-in-place-closes-it', [panel([help]), button, read('shown'), press('help')], {
      readings: [{ shown: true }], shown: false, focused: 'button', focusAtClick: ['button'], followed: ['help'],
      events: [opened, closed('link')],
    }),
    one('the-page-can-move-the-focus-on-from-a-link', [
      panel([{ ...help, takesFocus: true }]), button, read('shown'), press('help'),
    ], { readings: [{ shown: true }], shown: false, focused: 'field', events: [opened, closed('link')] }),
    one('a-link-with-a-modifier-key-leaves-it-open', [panel([help]), button, press('help', 'Control')], {
      shown: true, followed: ['help in a new tab'], events: [opened],
    }),
    one('a-link-that-opens-a-new-tab-leaves-it-open', [panel([{ ...help, opens: 'new-tab' }]), button, press('help')], {
      shown: true, followed: ['help in a new tab'], events: [opened],
    }),
    one('a-click-that-the-page-cancels-leaves-it-open', [panel([{ ...help, cancels: true }]), button, press('help')], {
      shown: true, clicks: ['help'], followed: [], events: [opened],
    }),
    one('another-press-inside-leaves-it-open', [sheet([text, more]), button, press('more'), read('focused'), press('text')], {
      readings: [{ focused: 'more' }], shown: true, events: [opened],
    }),
    one('close-closes-the-sheet', [sheet(), button, read('shown'), press('close')], {
      readings: [{ shown: true }], shown: false, focused: 'button', events: [opened, closed('close')],
    }),
    one('escape-closes-only-what-was-opened-from-inside', [
      panel([share]), button, press('share'), read('shown', 'innerOpen'), escape,
    ], { readings: [{ shown: true, innerOpen: true }], innerOpen: false, shown: true, events: [opened] }),
    one('a-press-closes-only-what-was-opened-from-inside', [
      sheet([ask]), button, press('ask'), read('shown', 'innerOpen'), beside,
    ], { readings: [{ shown: true, innerOpen: true }], innerOpen: false, shown: true, events: [opened] }),

    // PO-8 State and event.
    one('the-property-opens-and-closes-without-an-event', [
      panel(), focus('after'), set(true), read('shown', 'openAttribute', 'buttonTold', 'focused'), set(false),
    ], {
      readings: [{ shown: true, openAttribute: true, buttonTold: 'open', focused: 'after' }], shown: false,
      openAttribute: false, focused: 'after', events: [],
    }),
    one('the-attribute-opens-and-closes-without-an-event', [
      panel(), focus('before'), change({ open: true }), read('shown', 'openProperty', 'focused'), change({ open: null }),
    ], {
      readings: [{ shown: true, openProperty: true, focused: 'before' }], shown: false, openProperty: false,
      focused: 'before', events: [],
    }),
    one('open-from-the-start', [panel([note], {}, { label: 'Your settings', open: true })], {
      shown: true, openProperty: true, buttonTold: 'open', events: [],
    }),
    one('each-change-sends-one-event-after-it', [
      panel(), button, read('openProperty', 'openAttribute'), button, button, escape,
    ], {
      readings: [{ openProperty: true, openAttribute: true }], openProperty: false, openAttribute: false,
      events: [opened, closed('button'), opened, closed('escape')], openAtEvent: [true, false, true, false],
    }),
    one('the-event-cannot-be-stopped', [panel(), stop, button, read('shown'), escape], {
      readings: [{ shown: true }], shown: false, events: [opened, closed('escape')],
    }),

    one('the-event-bubbles', [panel(), button, read('shown'), escape], {
      readings: [{ shown: true }], shown: false, events: [opened, closed('escape')],
      bubbled: [opened, closed('escape')],
    }),

    // PO-9 Shared.
    one('content-and-label-change-while-it-is-open', [
      sheet([note]), button, press('note'), type('note', 'Milk'), read('heading'), add(more),
      change({ label: 'Account' }),
    ], {
      readings: [{ heading: 'Your settings' }], heading: 'Account', name: 'Account', reachable: ['note', 'more'],
      typed: 'Milk', focused: 'note', shown: true,
    }),
    one('a-label-changed-later-is-never-markup', [
      sheet([note]), button, read('heading'), change({ label: '<i>My</i> account' }),
    ], {
      readings: [{ heading: 'Your settings' }], name: '<i>My</i> account', heading: '<i>My</i> account', noElement: ['i'],
      shown: true,
    }),
    one('a-label-is-never-markup', [sheet([note], {}, { label: '<i>Your</i> settings' }), button], {
      name: '<i>Your</i> settings', heading: '<i>Your</i> settings', noElement: ['i'],
    }),
    one('the-buttons-words-are-never-markup', [sheet([note], {}, {}, ['<b>Settings</b>']), button], {
      name: '<b>Settings</b>', heading: '<b>Settings</b>', noElement: ['b'],
    }),
    one('taken-out-of-the-page-while-open', [sheet(), button, read('shown', 'pointerReaches', 'pageScrolls'), removePart], {
      readings: [{ shown: true, pointerReaches: [], pageScrolls: false }], shown: false, pointerReaches: both,
      pageScrolls: true, events: [opened],
    }),
    one('the-button-goes-while-it-is-open', [panel(), button, press('note'), read('shown'), remove('button')], {
      readings: [{ shown: true }], shown: false, openProperty: false, focused: 'main', events: [opened],
    }),
    one('the-button-is-hidden-while-the-sheet-is-open', [
      sheet([note], { main: false }), button, read('shown'), hide('button'),
    ], {
      readings: [{ shown: true }], shown: false, openProperty: false, focused: 'start', pointerReaches: both,
      events: [opened],
    }),
    one('no-movement-when-the-reader-asks-for-less', [
      sheet([note], { motion: 'reduced' }), button, read('shown'), escape,
    ], { readings: [{ shown: true }], shown: false, moved: false }),
    one('without-script-the-content-follows-the-button', [panel([note, more], { script: 'off' })], {
      seenOrder: ['before', 'button', 'note', 'more', 'after'],
    }),
    one('the-part-names-for-styling', [sheet(), button], { shown: true, parts: ['panel', 'title', 'close'] }),
    one('close-is-large-enough', [sheet([note], { textSize: 'large' }), button], {
      closeSeen: true, smallTargets: [],
    }),
  ],
};
