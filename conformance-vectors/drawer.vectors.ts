/**
 * Behavioral conformance vectors for the drawer, a dialog at an edge of the window (DW-1 to DW-5). Steps and keys:
 * `drawer-harness-contract.md`. A drawer also has to pass every case of the dialog suite; the contract says how.
 */
import type { ConformanceStep, ConformanceVectorSuite } from './schema.js';

const contract = '@webeverything/drawer';

type Attributes = Record<string, string | boolean | null>;
type Item = {
  id: string; kind: 'field' | 'button' | 'text' | 'link' | 'tick'; words: string; fills?: true;
  opens?: 'new-tab' | 'same-page'; takesFocus?: true; cancels?: true;
};
type Page = { window?: number; direction?: 'rtl'; motion?: 'reduced'; slow?: true };

const note: Item = { id: 'note', kind: 'field', words: 'Note' };
/** A check box, for what is pending in a form besides typed words. */
const keep: Item = { id: 'keep', kind: 'tick', words: 'Keep a copy' };
const more: Item = { id: 'more', kind: 'button', words: 'More' };
const done: Item = { id: 'done', kind: 'button', words: 'Done' };
const help: Item = { id: 'help', kind: 'link', words: 'Help' };
const place: Item = { id: 'place', kind: 'link', words: 'Terms', opens: 'same-page' };
/** Running text that alone is higher than the window. */
const long: Item = { id: 'text', kind: 'text', words: 'This can take a while. ', fills: true };
/** A short line of text, for a finger to move over. */
const line: Item = { id: 'line', kind: 'text', words: 'This can take a while.' };
/** Stands after an item, so that there is enough below it to scroll it to the top. */
const below: Item = { id: 'below', kind: 'text', words: 'This can take a while. ', fills: true };

const render = (side?: string, content: Item[] = [note], page: Page = {}): ConformanceStep => ({
  do: 'render', part: 'drawer', attributes: { label: 'Filters', ...(side === undefined ? {} : { side }) }, content,
  actions: [done], ...page,
});
const focus = (on: string): ConformanceStep => ({ do: 'focus', on });
const open: ConformanceStep = { do: 'set', property: 'open', to: true };
/** The page opens it, and the driver goes on at once, without waiting for any movement to end. */
const openAndGoOn: ConformanceStep = { do: 'set', property: 'open', to: true, wait: false };
const change = (attributes: Attributes): ConformanceStep => ({ do: 'change', attributes });
const press = (on: string, held?: 'Control'): ConformanceStep => ({ do: 'press', on, ...(held ? { held } : {}) });
const beside: ConformanceStep = { do: 'press-beside' };
const key = (name: 'Enter' | 'Escape', held?: 'Control'): ConformanceStep => ({ do: 'key', key: name, ...(held ? { held } : {}) });
const escape = key('Escape');
const enter = key('Enter');
const stop: ConformanceStep = { do: 'stop', event: 'dialog-cancel' };
const type = (on: string, words: string): ConformanceStep => ({ do: 'type', on, words });
const scroll = (on: string): ConformanceStep => ({ do: 'scroll', on });
const swipe = (on: string, toward: 'left' | 'right' | 'bottom'): ConformanceStep => ({ do: 'swipe', on, toward });
const read = (...of: string[]): ConformanceStep => ({ do: 'read', of });

const one = (id: string, steps: ConformanceStep[], expect: Record<string, unknown>) => {
  const deep = Object.keys(expect).filter((k) => typeof expect[k] === 'object' && expect[k] !== null);
  return {
    id: `drawer/edge/${id}`,
    contract,
    steps,
    expect: { ...expect, matchers: Object.fromEntries(deep.map((k) => [k, 'deep-equal' as const])) },
    observeVia: Object.keys(expect),
  };
};

/** The drawer is opened from the button `opener`, and seen to be open. */
const opened = (side?: string, content?: Item[], page?: Page): ConformanceStep[] =>
  [render(side, content, page), focus('opener'), open, read('shown')];
const wasShown = { shown: ['first'] };

const left = ['left', 'top', 'bottom'];
const right = ['top', 'right', 'bottom'];
const lower = ['left', 'right', 'bottom'];
const once = ['dialog-opened'];
const byPart = ['dialog-opened', 'dialog-closed'];
const byReader = ['dialog-opened', 'dialog-cancel', 'dialog-closed'];
const asked = ['dialog-opened', 'dialog-cancel'];

/** What a followed link leaves behind, apart from where the focus ends up. */
const linkClosed = {
  readings: [wasShown], shown: [], openProperty: false, events: byPart, reasons: ['link'], cancelReasons: [],
  clicks: ['help'], shownAtClick: [[]], focusAtClick: ['opener'],
};
const followed = { ...linkClosed, followed: ['help'], focused: 'opener' };
/** A swipe leaves the drawer as it was. */
const stillOpen = { readings: [wasShown], shown: ['first'], events: once, cancelReasons: [] };
/** A link that the reader opened somewhere else. */
const elsewhere = {
  readings: [wasShown], shown: ['first'], events: once, clicks: ['help'], followed: ['help in a new tab'], focused: 'help',
};

export const drawerSuite: ConformanceVectorSuite = {
  standard: 'drawer',
  contract,
  vectors: [
    // DW-1 A dialog at an edge (the dialog's own cases are run besides these).
    one('at-the-end-close-asks-and-closes', [...opened('end'), press('close')], {
      readings: [wasShown], shown: [], events: byReader, cancelReasons: ['explicit'], reasons: ['explicit'],
      focused: 'opener',
    }),
    one('at-the-bottom-a-stopped-escape-keeps-it', [...opened('bottom'), stop, escape], {
      readings: [wasShown], shown: ['first'], events: asked, cancelReasons: ['escape'],
    }),
    one('a-press-above-a-sheet-closes-it', [...opened('bottom'), beside], {
      readings: [wasShown], shown: [], events: byReader, reasons: ['outside'], focused: 'opener',
    }),
    one('a-swipe-at-the-start-leaves-it-open', [...opened('start', [line]), swipe('line', 'left')], { ...stillOpen }),
    one('a-swipe-at-the-end-leaves-it-open', [...opened('end', [line]), swipe('line', 'right')], { ...stillOpen }),
    one('a-swipe-down-leaves-a-sheet-open', [...opened('bottom', [line]), swipe('line', 'bottom')], { ...stillOpen }),

    // DW-2 Edge.
    one('without-side-it-stands-at-the-start', [...opened()], {
      readings: [wasShown], touches: left, warned: false, sideProperty: 'start',
    }),
    one('start-from-right-to-left-is-the-right-edge', [...opened('start', [note], { direction: 'rtl' })], {
      readings: [wasShown], touches: right, warned: false,
    }),
    one('end-is-the-far-edge', [...opened('end')], { readings: [wasShown], touches: right, warned: false }),
    one('end-from-right-to-left-is-the-left-edge', [...opened('end', [note], { direction: 'rtl' })], {
      readings: [wasShown], touches: left, warned: false,
    }),
    one('bottom-is-the-lower-edge', [...opened('bottom')], { readings: [wasShown], touches: lower, warned: false }),
    one('bottom-from-right-to-left-is-the-lower-edge', [...opened('bottom', [note], { direction: 'rtl' })], {
      readings: [wasShown], touches: lower, warned: false,
    }),
    one('an-unknown-word-is-start-and-warns', [...opened('middle')], {
      readings: [wasShown], touches: left, warned: true, sideProperty: 'start',
    }),
    one('the-edge-changes-while-it-is-open', [
      ...opened('start', [long, note, below]), press('note'), type('note', 'Milk'), scroll('note'), read('touches'),
      change({ side: 'end' }),
    ], {
      readings: [wasShown, { touches: left }], touches: right, shown: ['first'], focused: 'note', scrollPlace: 'note',
      typed: 'Milk', events: once,
    }),
    one('it-turns-into-a-sheet-while-it-is-open', [
      ...opened('end', [long, note, below]), press('note'), type('note', 'Milk'), scroll('note'), read('touches'),
      change({ side: 'bottom' }),
    ], {
      readings: [wasShown, { touches: right }], touches: lower, shown: ['first'], focused: 'note', scrollPlace: 'note',
      typed: 'Milk', events: once,
    }),
    one('a-sheet-turns-to-a-side-while-the-focus-is-on-close', [
      ...opened('bottom', [note]), press('done'), { do: 'focus', on: 'close' }, read('touches', 'focused'),
      change({ side: 'start' }),
    ], {
      readings: [wasShown, { touches: lower, focused: 'close' }], touches: left, focused: 'close', events: once,
    }),
    one('an-unknown-word-while-it-is-open-is-start', [
      ...opened('end'), read('touches', 'sideProperty'), change({ side: 'left' }),
    ], {
      readings: [wasShown, { touches: right, sideProperty: 'end' }], touches: left, warned: true,
      sideProperty: 'start', events: once,
    }),
    one('an-unknown-word-set-by-the-property-is-start-and-warns', [
      ...opened('end'), read('touches', 'warned', 'sideProperty'), { do: 'set', property: 'side', to: 'left' },
    ], {
      readings: [wasShown, { touches: right, warned: false, sideProperty: 'end' }], touches: left, warned: true,
      sideProperty: 'start', events: once,
    }),

    // DW-3 Room.
    one('at-320-the-start-leaves-a-strip', [...opened('start', [note], { window: 320 })], {
      readings: [wasShown], touches: left, strip: true,
    }),
    one('at-320-the-end-leaves-a-strip', [...opened('end', [note], { window: 320 })], {
      readings: [wasShown], touches: right, strip: true,
    }),
    one('wide-the-start-leaves-a-strip', [...opened('start', [long], { window: 1440 })], {
      readings: [wasShown], strip: true,
    }),
    one('wide-the-end-leaves-a-strip', [...opened('end', [long], { window: 1440 })], {
      readings: [wasShown], strip: true,
    }),
    one('a-press-on-the-strip-closes-at-the-start', [...opened('start', [long], { window: 320 }), beside], {
      readings: [wasShown], shown: [], events: byReader, reasons: ['outside'], focused: 'opener',
    }),
    one('a-press-on-the-strip-closes-at-the-end', [...opened('end', [long], { window: 320 }), beside], {
      readings: [wasShown], shown: [], events: byReader, reasons: ['outside'], focused: 'opener',
    }),
    one('below-320-nothing-is-lost', [...opened('start', [long, note], { window: 280 })], {
      readings: [wasShown], closeSeen: true, inWindow: true, reachable: ['text', 'note'],
    }),
    one('a-sheet-with-little-content-is-as-high-as-it', [...opened('bottom')], {
      readings: [wasShown], heightFollowsContent: true, withinNineTenths: true, touches: lower,
    }),
    one('a-sheet-with-much-content-stops-at-nine-tenths', [...opened('bottom', [long, note])], {
      readings: [wasShown], withinNineTenths: true, touches: lower, inSight: ['title', 'close', 'done'],
      reachable: ['text', 'note'],
    }),

    // DW-4 Links.
    one('a-link-pressed-closes-it-at-the-start', [...opened(undefined, [note, help]), press('help')], {
      ...followed, pageScrolls: true, bubbled: [],
    }),
    one('a-link-followed-by-enter-closes-it-at-the-start', [...opened(undefined, [note, help]), focus('help'), enter], {
      ...followed,
    }),
    one('a-link-pressed-closes-it-at-the-end', [...opened('end', [note, help]), press('help')], { ...followed }),
    one('a-link-followed-by-enter-closes-it-at-the-end', [...opened('end', [note, help]), focus('help'), enter], {
      ...followed,
    }),
    one('a-link-pressed-closes-a-sheet', [...opened('bottom', [note, help]), press('help')], {
      ...followed, pageScrolls: true,
    }),
    one('a-link-followed-by-enter-closes-a-sheet', [...opened('bottom', [note, help]), focus('help'), enter], {
      ...followed,
    }),
    one('the-page-can-move-the-focus-on-from-a-link', [
      ...opened('start', [{ ...help, takesFocus: true }]), press('help'),
    ], { ...linkClosed, followed: ['help'], focused: 'field' }),
    one('the-page-can-move-the-focus-on-from-a-link-in-a-sheet', [
      ...opened('bottom', [{ ...help, takesFocus: true }]), focus('help'), enter,
    ], { ...linkClosed, followed: ['help'], focused: 'field' }),
    one('a-link-closes-it-although-the-page-stops-dialog-cancel', [
      ...opened('start', [help]), stop, press('help'),
    ], { ...followed }),
    one('a-click-that-the-page-cancels-closes-it-all-the-same', [
      ...opened('start', [{ ...help, cancels: true }]), press('help'),
    ], { ...linkClosed, followed: [], focused: 'opener' }),
    one('what-was-typed-is-there-again-after-a-cancelled-click', [
      ...opened('start', [note, keep, { ...help, cancels: true }]), press('note'), type('note', 'Milk'), press('keep'),
      read('typed', 'ticked'), press('help'), read('shown'), open,
    ], {
      readings: [wasShown, { typed: 'Milk', ticked: true }, { shown: [] }], shown: ['first'], typed: 'Milk',
      ticked: true, followed: [],
    }),
    one('a-link-to-a-place-in-the-same-page-closes-it', [...opened('start', [place]), press('place')], {
      readings: [wasShown], shown: [], events: byPart, reasons: ['link'], followed: ['place'], shownAtClick: [[]],
      pageScrolls: true,
    }),
    one('a-link-with-a-modifier-key-leaves-it-open', [...opened('start', [help]), press('help', 'Control')], {
      ...elsewhere,
    }),
    one('enter-with-a-modifier-key-leaves-a-sheet-open', [
      ...opened('bottom', [help]), focus('help'), key('Enter', 'Control'),
    ], { ...elsewhere }),
    one('a-link-that-opens-a-new-tab-leaves-it-open', [
      ...opened('end', [{ ...help, opens: 'new-tab' }]), press('help'),
    ], { ...elsewhere }),
    one('a-press-on-what-is-no-link-leaves-it-open', [
      ...opened('start', [long, more, help]), press('text'), read('shown'), press('more'),
    ], { readings: [wasShown, wasShown], shown: ['first'], events: once, focused: 'more', followed: [] }),

    // DW-5 Movement.
    one('no-slide-when-the-reader-asks-for-less', [...opened('start', [note], { motion: 'reduced' })], {
      readings: [wasShown], moved: false,
    }),
    one('a-sheet-does-not-slide-when-the-reader-asks-for-less', [...opened('bottom', [note], { motion: 'reduced' })], {
      readings: [wasShown], moved: false,
    }),
    one('the-focus-is-in-while-it-slides', [
      render('start', [note], { slow: true }), focus('opener'), openAndGoOn, read('shown', 'focused'),
    ], { readings: [{ shown: ['first'], focused: 'title' }], focused: 'title' }),
    one('escape-closes-while-it-slides', [
      render('start', [note], { slow: true }), focus('opener'), openAndGoOn, read('shown'), escape,
    ], { readings: [wasShown], shown: [], events: byReader, reasons: ['escape'], focused: 'opener' }),
    one('close-closes-while-it-slides', [
      render('end', [note], { slow: true }), focus('opener'), openAndGoOn, read('shown'), press('close'),
    ], { readings: [wasShown], shown: [], events: byReader, reasons: ['explicit'], focused: 'opener' }),
    one('close-closes-a-sheet-while-it-slides', [
      render('bottom', [note], { slow: true }), focus('opener'), openAndGoOn, read('shown'), press('close'),
    ], { readings: [wasShown], shown: [], events: byReader, reasons: ['explicit'], focused: 'opener' }),
    one('a-press-beside-closes-while-it-slides', [
      render('start', [note], { slow: true }), focus('opener'), openAndGoOn, read('shown'), beside,
    ], { readings: [wasShown], shown: [], events: byReader, reasons: ['outside'], focused: 'opener' }),
    one('a-link-closes-it-while-it-slides', [
      render('start', [note, help], { slow: true }), focus('opener'), openAndGoOn, read('shown'), press('help'),
    ], { readings: [wasShown], shown: [], events: byPart, reasons: ['link'], followed: ['help'], focused: 'opener' }),

    // Branches: the property, the side taken away, the room after a change, and links in other places
    one('the-page-sets-the-side-by-the-property', [
      ...opened('start'), { do: 'set', property: 'side', to: 'end' },
    ], { readings: [wasShown], touches: right, sideProperty: 'end', sideAttribute: 'end', events: once }),
    one('the-side-taken-away-while-it-is-open-is-start', [
      ...opened('end'), read('touches', 'sideProperty'), change({ side: null }),
    ], {
      readings: [wasShown, { touches: right, sideProperty: 'end' }], touches: left, warned: false,
      sideProperty: 'start', events: once,
    }),
    one('a-sheet-turned-to-a-side-leaves-a-strip', [...opened('bottom', [note], { window: 320 }), change({ side: 'start' })], {
      readings: [wasShown], touches: left, strip: true,
    }),
    one('a-side-turned-into-a-sheet-stops-at-nine-tenths', [
      ...opened('start', [long, note]), change({ side: 'bottom' }),
    ], { readings: [wasShown], touches: lower, withinNineTenths: true }),
    one('a-link-among-the-actions-closes-it', [
      { ...render('start', [note]), actions: [help] } as ConformanceStep, focus('opener'), open, read('shown'),
      press('help'),
    ], { ...followed }),
    one('a-link-added-while-it-is-open-closes-it', [
      ...opened('start', [note]), { do: 'add', item: help }, press('help'),
    ], { ...followed }),
  ],
};
