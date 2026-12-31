/**
 * Behavioral conformance vectors for the dialog (DG-1 to DG-11). Steps and keys: `dialog-harness-contract.md`.
 */
import type { ConformanceStep, ConformanceVectorSuite } from './schema.js';

const contract = '@webeverything/dialog';

type Item = {
  id: string; kind: 'field' | 'button' | 'text' | 'form-button' | 'library-button' | 'send-button'; words: string;
  value?: string; autofocus?: boolean;
};
type Name = 'panel' | 'title' | 'close' | 'content' | 'actions';
type Page = { main?: false; raised?: true; width?: 'narrow'; textSize?: 'large'; motion?: 'reduced' };

const note: Item = { id: 'note', kind: 'field', words: 'Note' };
const more: Item = { id: 'more', kind: 'button', words: 'More' };
const done: Item = { id: 'done', kind: 'button', words: 'Done' };
const text: Item = { id: 'text', kind: 'text', words: 'This can take a while. '.repeat(80).trim() };
const keep: Item = { id: 'keep', kind: 'form-button', words: 'Keep', value: 'kept' };
const drop: Item = { id: 'drop', kind: 'form-button', words: 'Drop', value: 'dropped' };
const search: Item = { id: 'search', kind: 'send-button', words: 'Search' };

const render = (
  content: Item[] = [note], page: Page = {}, attributes: Record<string, string | boolean> = { label: 'New note' },
  actions: Item[] = [done],
): ConformanceStep => ({ do: 'render', part: 'dialog', attributes, content, actions, ...page });
const second: ConformanceStep = {
  do: 'render-second', part: 'dialog', attributes: { label: 'Are you sure' }, content: [], actions: [{ id: 'yes', kind: 'button', words: 'Yes' }],
};
const focus: ConformanceStep = { do: 'focus', on: 'opener' };
const open: ConformanceStep = { do: 'set', property: 'open', to: true };
const shut: ConformanceStep = { do: 'set', property: 'open', to: false };
const change = (attributes: Record<string, string | boolean | null>): ConformanceStep => ({ do: 'change', attributes });
const openSecond: ConformanceStep = { do: 'set', of: 'second', property: 'open', to: true };
const tab: ConformanceStep = { do: 'tab' };
const press = (on: string): ConformanceStep => ({ do: 'press', on });
const beside: ConformanceStep = { do: 'press-beside' };
const drag: ConformanceStep = { do: 'drag', from: 'inside', to: 'beside' };
const escape: ConformanceStep = { do: 'key', key: 'Escape' };
const back: ConformanceStep = { do: 'back' };
const stop: ConformanceStep = { do: 'stop', event: 'dialog-cancel' };
const type = (on: string, words: string): ConformanceStep => ({ do: 'type', on, words });
const add = (item: Item): ConformanceStep => ({ do: 'add', item });
const removeDialog: ConformanceStep = { do: 'remove-dialog' };
const removeElement = (id: string): ConformanceStep => ({ do: 'remove', id });
const removeOpener = removeElement('opener');
const putBack: ConformanceStep = { do: 'put-back' };
const stopForms: ConformanceStep = { do: 'stop', event: 'submit' };
const pressOpener: ConformanceStep = { do: 'press-page', on: 'opener', takesFocus: false };
const inner: ConformanceStep = { ...second, inside: 'first' };
const read = (...of: string[]): ConformanceStep => ({ do: 'read', of });

const one = (id: string, steps: ConformanceStep[], expect: Record<string, unknown>) => {
  const deep = Object.keys(expect).filter((k) => typeof expect[k] === 'object' && expect[k] !== null);
  return {
    id: `dialog/modal/${id}`,
    contract,
    steps,
    expect: { ...expect, matchers: Object.fromEntries(deep.map((k) => [k, 'deep-equal' as const])) },
    observeVia: Object.keys(expect),
  };
};

const all = ['opener', 'behind'];
const names: Name[] = ['panel', 'title', 'close', 'content', 'actions'];
const opened = ['dialog-opened'];
const closedByReader = ['dialog-opened', 'dialog-cancel', 'dialog-closed'];
const closedByPage = ['dialog-opened', 'dialog-closed'];
const asked = ['dialog-opened', 'dialog-cancel'];
const askedTwice = ['dialog-opened', 'dialog-cancel', 'dialog-cancel'];

export const dialogSuite: ConformanceVectorSuite = {
  standard: 'dialog',
  contract,
  vectors: [
    one('the-label-is-the-title-and-the-name', [render(), focus, open], {
      title: 'New note', name: 'New note', warned: false, closeSeen: true,
    }),
    one('no-label-warns', [render([note], {}, {})], { warned: true }),
    one('open-from-the-start', [render([note], {}, { label: 'New note', open: true })], {
      shown: ['first'], openProperty: true, pointerReaches: [],
    }),
    one('opened-by-property', [render(), focus, read('shown'), open], {
      readings: [{ shown: [] }], shown: ['first'], openProperty: true, events: opened,
    }),
    one('opened-by-attribute', [render(), focus, read('shown'), change({ open: true })], {
      readings: [{ shown: [] }], shown: ['first'], openProperty: true, events: opened,
    }),
    one('the-page-behind-is-out-of-reach', [
      render([note], { raised: true }), focus, read('pointerReaches', 'readerReaches'), open,
    ], {
      readings: [{ pointerReaches: all, readerReaches: all }], pointerReaches: [], readerReaches: [], onTop: true,
    }),
    one('the-page-behind-does-not-scroll', [render(), focus, read('pageScrolls'), open], {
      readings: [{ pageScrolls: true }], pageScrolls: false,
    }),
    one('the-focus-goes-to-the-title', [render(), focus, open], { focused: 'title' }),
    one('the-focus-goes-to-autofocus', [render([note, { ...more, autofocus: true }]), focus, open], {
      focused: 'more',
    }),
    one('without-a-title-the-focus-goes-to-close', [render([note], {}, {}), focus, open], { focused: 'close' }),
    one('tab-stays-in-the-dialog', [render([note]), focus, open, tab, tab, tab, tab], {
      tabReached: ['close', 'done', 'note'], tabAgain: true, contentFirst: true,
    }),
    one('the-close-control-closes', [render(), focus, open, read('shown'), press('close')], {
      readings: [{ shown: ['first'] }], shown: [], openProperty: false, events: closedByReader,
      reasons: ['explicit'], focused: 'opener', focusAtClosed: ['opener'],
    }),
    one('escape-closes', [render(), focus, open, read('shown'), escape], {
      readings: [{ shown: ['first'] }], shown: [], events: closedByReader, reasons: ['escape'], focused: 'opener',
    }),
    one('a-press-beside-closes', [render(), focus, open, read('shown'), beside], {
      readings: [{ shown: ['first'] }], shown: [], events: closedByReader, reasons: ['outside'], focused: 'opener',
    }),
    one('a-press-begun-inside-does-not-close', [render(), focus, open, drag], {
      shown: ['first'], events: opened,
    }),
    one('back-to-the-control-pressed-last', [
      render(), { do: 'focus', on: 'behind' }, read('focused'), pressOpener, read('shown'), escape,
    ], { readings: [{ focused: 'behind' }, { shown: ['first'] }], shown: [], focused: 'opener' }),
    one('gone-and-a-dialog-below', [
      render([more]), second, focus, open, press('more'), openSecond, read('focusIn'), removeElement('more'), escape,
    ], { readings: [{ focusIn: 'second' }], shown: ['first'], focusIn: 'first' }),
    one('escape-stopped', [render(), focus, open, type('note', 'Milk'), stop, escape], {
      shown: ['first'], openProperty: true, events: asked, cancelReasons: ['escape'], typed: 'Milk', focused: 'note',
    }),
    one('a-press-beside-stopped', [render(), focus, open, type('note', 'Milk'), stop, beside], {
      shown: ['first'], events: asked, cancelReasons: ['outside'], typed: 'Milk', focused: 'note',
    }),
    one('the-close-control-stopped', [render(), focus, open, type('note', 'Milk'), stop, press('close')], {
      shown: ['first'], events: asked, cancelReasons: ['explicit'], typed: 'Milk', focused: 'close',
    }),
    one('the-back-gesture-is-asked-first', [render(), focus, open, stop, back], {
      shown: ['first'], events: asked, cancelReasons: ['escape'],
    }),
    one('closed-by-property-asks-nothing', [render(), focus, open, read('shown'), stop, shut], {
      readings: [{ shown: ['first'] }], shown: [], events: closedByPage, reasons: ['explicit'], focused: 'opener', focusAtClosed: ['opener'],
    }),
    one('closed-by-attribute-asks-nothing', [
      render(), focus, change({ open: true }), read('shown', 'openProperty'), stop, change({ open: null }),
    ], {
      readings: [{ shown: ['first'], openProperty: true }], shown: [], openProperty: false, events: closedByPage,
      reasons: ['explicit'], focused: 'opener',
    }),
    one('the-earlier-element-is-gone', [render(), focus, open, read('shown'), removeOpener, escape], {
      readings: [{ shown: ['first'] }], shown: [], focused: 'main', focusAtClosed: ['main'],
    }),
    one('gone-and-no-main-content', [
      render([note], { main: false }), focus, open, read('shown'), removeOpener, escape,
    ], {
      readings: [{ shown: ['first'] }], shown: [], focused: 'start', focusAtClosed: ['start'],
    }),
    one('a-dialog-form-closes-with-the-value', [
      render([], {}, { label: 'New note' }, [drop, keep]), focus, open, read('shown'), press('keep'),
    ], {
      readings: [{ shown: ['first'] }], shown: [], openProperty: false, returnValue: 'kept', events: closedByPage, reasons: ['explicit'],
      submitted: [], focused: 'opener',
    }),
    one('a-form-sends-no-cancel', [
      render([], {}, { label: 'New note' }, [keep]), focus, open, read('shown'), stop, press('keep'),
    ], { readings: [{ shown: ['first'] }], shown: [], events: closedByPage, cancelReasons: [] }),
    one('a-form-that-the-page-stops', [
      render([], {}, { label: 'New note' }, [keep]), focus, open, stopForms, press('keep'),
    ], { shown: ['first'], openProperty: true, returnValue: '', events: opened }),
    one('the-value-is-empty-at-each-opening', [
      render([], {}, { label: 'New note' }, [keep]), focus, open, press('keep'), read('returnValue'), open,
      read('returnValue'), escape,
    ], { readings: [{ returnValue: 'kept' }, { returnValue: '' }], shown: [], returnValue: '' }),
    one('another-form-works-as-anywhere', [render([note, search]), focus, open, press('search')], {
      shown: ['first'], events: opened, submitted: ['search'],
    }),
    one('escape-closes-the-one-on-top', [
      render(), second, focus, open, press('note'), openSecond, read('shown'), escape,
    ], { readings: [{ shown: ['first', 'second'] }], shown: ['first'], focused: 'note' }),
    one('a-press-beside-closes-the-one-on-top', [
      render([note, more]), second, focus, open, press('more'), openSecond, read('shown'), beside,
    ], { readings: [{ shown: ['first', 'second'] }], shown: ['first'], focused: 'more' }),
    one('the-page-closes-the-lower-one', [
      render([more]), inner, focus, open, press('more'), openSecond, read('shown'), shut,
    ], {
      readings: [{ shown: ['first', 'second'] }], shown: [], closedOrder: ['second', 'first'],
      reasons: ['explicit', 'explicit'], cancelReasons: [], pointerReaches: all, focused: 'opener',
    }),
    one('the-page-closes-the-lower-one-with-one-opened-from-it', [
      render([more]), second, focus, open, press('more'), openSecond, read('shown'), shut,
    ], { readings: [{ shown: ['first', 'second'] }], shown: [], closedOrder: ['second', 'first'] }),
    one('long-content-scrolls-inside', [render([text, note]), focus, open], {
      inSight: ['title', 'close', 'done'], reachable: ['text', 'note'], inWindow: true, pageScrolls: false,
    }),
    one('narrow-with-large-text', [render([text, note], { width: 'narrow', textSize: 'large' }), focus, open], {
      inSight: ['title', 'close', 'done'], reachable: ['text', 'note'], inWindow: true, smallTargets: [],
    }),
    one('content-and-label-change-while-open', [
      render(), focus, open, type('note', 'Milk'), read('title', 'focused'), add(more), change({ label: 'Old note' }),
    ], {
      readings: [{ title: 'New note', focused: 'note' }], title: 'Old note', name: 'Old note',
      reachable: ['note', 'more'], focused: 'note', typed: 'Milk',
    }),
    one('removed-while-open', [
      render(), focus, open, read('pointerReaches', 'readerReaches', 'pageScrolls'), removeDialog,
    ], {
      readings: [{ pointerReaches: [], readerReaches: [], pageScrolls: false }],
      pointerReaches: all, readerReaches: all, pageScrolls: true, shown: [],
    }),
    one('put-back-it-is-open-again', [
      render(), focus, open, read('shown'), removeDialog, read('shown', 'events'), putBack,
    ], {
      readings: [{ shown: ['first'] }, { shown: [], events: opened }], shown: ['first'], openProperty: true,
      pointerReaches: [],
    }),
    one('no-movement-when-the-reader-asks-for-less', [
      render([note], { motion: 'reduced' }), focus, open, read('shown'), escape,
    ], { readings: [{ shown: ['first'] }], shown: [], moved: false }),
    one('the-part-names-for-styling', [render(), focus, open], { shown: ['first'], parts: names }),
    one('the-events-do-not-bubble', [render(), focus, open, escape], { events: closedByReader, bubbled: [] }),

    one('escape-stopped-twice', [
      render(), focus, open, type('note', 'Milk'), stop, escape, read('shown', 'events'), escape,
    ], {
      readings: [{ shown: ['first'], events: asked }], shown: ['first'], openProperty: true, events: askedTwice,
      cancelReasons: ['escape', 'escape'], typed: 'Milk', focused: 'note',
    }),
    one('a-press-beside-stopped-twice', [
      render(), focus, open, type('note', 'Milk'), stop, beside, read('shown', 'events'), beside,
    ], {
      readings: [{ shown: ['first'], events: asked }], shown: ['first'], openProperty: true, events: askedTwice,
      cancelReasons: ['outside', 'outside'], typed: 'Milk', focused: 'note',
    }),
    one('the-back-gesture-closes', [render(), focus, open, read('shown'), back], {
      readings: [{ shown: ['first'] }], shown: [], openProperty: false, events: closedByReader,
      cancelReasons: ['escape'], reasons: ['escape'], focused: 'opener', focusAtClosed: ['opener'],
    }),

    one('closed-by-the-reader-it-reads-closed-and-opens-again', [
      render(), focus, open, escape, read('openProperty', 'shown'), open, read('openProperty', 'shown'), beside,
    ], {
      readings: [{ openProperty: false, shown: [] }, { openProperty: true, shown: ['first'] }], openProperty: false,
      shown: [], events: [...closedByReader, ...closedByReader],
    }),
    one('open-from-the-start-holds-the-reader-as-any-opening', [
      render([note], {}, { label: 'New note', open: true }),
    ], { shown: ['first'], focused: 'title', readerReaches: [], pageScrolls: false }),
    one('a-button-of-the-library-gives-its-value', [
      render([], {}, { label: 'New note' }, [{ id: 'keep', kind: 'library-button', words: 'Keep', value: 'kept' }]),
      focus, open, read('shown', 'returnValue'), press('keep'),
    ], {
      readings: [{ shown: ['first'], returnValue: '' }], shown: [], returnValue: 'kept', events: closedByPage,
      reasons: ['explicit'],
    }),
  ],
};
