/**
 * Behavioral conformance vectors for the menu behind a button (MN-1 to MN-10). Steps and keys:
 * `menu-harness-contract.md`.
 */
import type { ConformanceStep, ConformanceVectorSuite } from './schema.js';

const contract = '@webeverything/menu';

type Attributes = Record<string, string | boolean | null>;
type Item = {
  id: string; words?: string; as?: 'link' | 'separator' | 'other'; group?: string; off?: 'aria' | 'native';
  takesFocus?: boolean; wrapped?: number;
};
type Page = { button?: string; inside?: 'dialog'; at?: 'edge' | 'clipped'; width?: 'narrow'; text?: 'large' };
type Name = 'Enter' | ' ' | 'ArrowUp' | 'ArrowDown' | 'Home' | 'End' | 'Escape' | 'Tab' | 'c' | 'd' | 'r';
type Held = 'Control' | 'Alt' | 'Meta';

const edit: Item = { id: 'edit', words: 'Edit' };
const copy: Item = { id: 'copy', words: 'Copy' };
const del: Item = { id: 'delete', words: 'Delete' };
const duplicate: Item = { id: 'duplicate', words: 'Duplicate' };
const help: Item = { id: 'help', words: 'Help', as: 'link' };
const rename: Item = { id: 'rename', words: 'Rename', takesFocus: true };
const line: Item = { id: 'line', as: 'separator' };
const note: Item = { id: 'note', words: 'Last saved today', as: 'other' };
const share = (id: string, words: string): Item => ({ id, words, group: 'Share' });
const off = (item: Item, how: 'aria' | 'native' = 'aria'): Item => ({ ...item, off: how });
const many: Item[] = [
  'Open in a new window', 'Copy the address of this entry', 'Move to another folder', 'Download as a file',
  'Print this entry', 'Show the history of changes', 'Give it to somebody else', 'Remove from this list',
].map((words, at) => ({ id: `long-${at + 1}`, words }));

const menu = (attributes: Attributes = {}, items: Item[] = [edit, copy, del], page: Page = {}): ConformanceStep => ({
  do: 'render', part: 'menu', attributes: { label: 'More actions', ...attributes }, items, ...page,
});

const tab: ConformanceStep = { do: 'tab' };
const press = (on: string, held?: Held): ConformanceStep => ({ do: 'press', on, ...(held ? { held } : {}) });
const key = (name: Name, held?: Held): ConformanceStep => ({ do: 'key', key: name, ...(held ? { held } : {}) });
const assign = (to: boolean): ConformanceStep => ({ do: 'set', property: 'open', to });
const change = (attributes: Attributes): ConformanceStep => ({ do: 'change', attributes });
const add = (item: Item): ConformanceStep => ({ do: 'add', item });
const remove = (id: string): ConformanceStep => ({ do: 'remove', id });
const reword = (id: string, words: string): ConformanceStep => ({ do: 'reword', id, words });
const hold = (name: Name): ConformanceStep => ({ do: 'hold', key: name });
const replace = (items: Item[]): ConformanceStep => ({ do: 'replace', items });
const read = (...of: string[]): ConformanceStep => ({ do: 'read', of });

const one = (id: string, steps: ConformanceStep[], expect: Record<string, unknown>) => {
  const deep = Object.keys(expect).filter((k) => typeof expect[k] === 'object' && expect[k] !== null);
  return {
    id: `menu/button/${id}`,
    contract,
    steps,
    expect: { ...expect, matchers: Object.fromEntries(deep.map((k) => [k, 'deep-equal' as const])) },
    observeVia: Object.keys(expect),
  };
};

export const menuSuite: ConformanceVectorSuite = {
  standard: 'menu',
  contract,
  vectors: [
    // MN-1 Button.
    one('says-that-it-opens-a-menu', [
      menu(), read('expanded', 'shown'), tab, press('button'), read('expanded', 'shown', 'menuName'), key('Escape'),
    ], {
      buttonTold: true, opensMenu: true, buttonName: 'More actions', buttonShows: 'More actions', warned: false,
      readings: [{ expanded: false, shown: false }, { expanded: true, shown: true, menuName: 'More actions' }],
      expanded: false, shown: false,
    }),
    one('no-label-warns', [{ do: 'render', part: 'menu', attributes: {}, items: [edit, copy] }], { warned: true }),
    one('something-else-is-seen-on-the-button', [menu({}, [edit, copy], { button: '⋯' }), press('button')], {
      buttonShows: '⋯', buttonName: 'More actions', menuName: 'More actions',
    }),

    // MN-2 Items.
    one('the-pages-buttons-and-links-are-items', [menu({}, [edit, copy, help]), press('button')], {
      items: ['edit', 'copy', 'help'], itemNames: ['Edit', 'Copy', 'Help'], warned: false,
    }),
    one('a-separator-and-a-named-group', [
      menu({}, [edit, line, share('mail', 'Mail'), share('address', 'Address')]), tab, key('ArrowDown'),
      read('focused'), key('ArrowDown'), read('focused'), key('ArrowDown'), read('focused'), key('ArrowDown'),
      read('focused'),
    ], {
      items: ['edit', 'mail', 'address'], separators: 1, groups: ['Share'], warned: false,
      readings: [{ focused: 'edit' }, { focused: 'mail' }, { focused: 'address' }, { focused: 'edit' }],
    }),
    one('an-element-that-is-no-item', [menu({}, [edit, note, copy]), tab, key('ArrowDown'), key('ArrowDown')], {
      items: ['edit', 'copy'], kept: ['note'], warned: true, focused: 'copy',
    }),

    one('items-at-any-depth', [
      menu({}, [edit, { ...copy, wrapped: 1 }, { ...del, wrapped: 2 }]), tab, key('ArrowDown'), read('focused'),
      key('ArrowDown'), read('focused'), key('ArrowDown'), read('focused'),
    ], {
      items: ['edit', 'copy', 'delete'], warned: false,
      readings: [{ focused: 'edit' }, { focused: 'copy' }, { focused: 'delete' }],
    }),

    // MN-3 Open.
    one('a-press-opens-at-the-first', [menu(), press('button')], {
      shown: true, expanded: true, focused: 'edit', clicks: [], events: ['open'],
    }),
    one('enter-opens-at-the-first', [menu(), tab, key('Enter')], {
      shown: true, focused: 'edit', clicks: [], events: ['open'],
    }),
    one('space-opens-at-the-first', [menu(), tab, key(' ')], {
      shown: true, focused: 'edit', clicks: [], events: ['open'],
    }),
    one('arrow-down-opens-at-the-first', [menu(), tab, key('ArrowDown')], { shown: true, focused: 'edit' }),
    one('arrow-up-opens-at-the-last', [menu(), tab, key('ArrowUp')], { shown: true, focused: 'delete' }),
    one('enter-held-down-chooses-nothing', [menu(), tab, hold('Enter')], {
      shown: true, focused: 'edit', clicks: [], events: ['open'],
    }),
    one('space-held-down-chooses-nothing', [menu(), tab, hold(' ')], {
      shown: true, focused: 'edit', clicks: [], events: ['open'],
    }),
    one('the-page-opens-it-by-property-and-the-focus-stays', [menu(), assign(true)], {
      shown: true, expanded: true, openProperty: true, openAttribute: true, focused: 'before', events: ['open'],
    }),
    one('the-page-opens-it-by-attribute-and-the-focus-stays', [menu(), change({ open: true })], {
      shown: true, expanded: true, openProperty: true, focused: 'before', events: ['open'],
    }),
    one('the-page-opens-it-while-the-button-has-the-focus', [menu(), tab, assign(true)], {
      shown: true, focused: 'edit',
    }),
    one('the-page-closes-it-by-property', [
      menu(), assign(true), read('shown', 'expanded'), assign(false),
    ], {
      readings: [{ shown: true, expanded: true }], shown: false, expanded: false, openAttribute: false,
      focused: 'before', events: ['open', 'closed'],
    }),
    one('the-page-closes-it-by-attribute', [
      menu(), change({ open: true }), read('shown', 'expanded'), change({ open: null }),
    ], {
      readings: [{ shown: true, expanded: true }], shown: false, expanded: false, openProperty: false,
      focused: 'before', events: ['open', 'closed'],
    }),
    one('starts-open', [menu({ open: true })], {
      shown: true, expanded: true, openProperty: true, focused: 'before',
    }),
    one('open-follows-the-reader', [
      menu(), tab, press('button'), read('openAttribute', 'openProperty'), press('beside'),
      read('openAttribute', 'openProperty'),
    ], {
      readings: [{ openAttribute: true, openProperty: true }, { openAttribute: false, openProperty: false }],
      openAttribute: false,
    }),

    one('menu-with-open-attribute-and-no-item', [menu({ open: true }, []), read('shown'), add(edit)], {
      readings: [{ shown: false }], shown: true, items: ['edit'], focused: 'before',
    }),
    one('menu-with-open-property-and-no-item', [menu({}, []), assign(true), read('shown'), add(edit)], {
      readings: [{ shown: false }], shown: true, items: ['edit'], focused: 'before',
    }),

    // MN-4 Move.
    one('the-arrows-go-round', [
      menu(), tab, key('ArrowDown'), key('ArrowDown'), read('focused'), key('ArrowDown'), read('focused'),
      key('ArrowDown'), read('focused'), key('ArrowUp'), read('focused'), key('ArrowUp'), read('focused'),
    ], {
      readings: [
        { focused: 'copy' }, { focused: 'delete' }, { focused: 'edit' }, { focused: 'delete' }, { focused: 'copy' },
      ],
    }),
    one('home-and-end', [
      menu(), tab, key('ArrowDown'), key('ArrowDown'), key('End'), read('focused'), key('Home'), read('focused'),
    ], { readings: [{ focused: 'delete' }, { focused: 'edit' }] }),
    one('a-letter', [menu(), tab, key('ArrowDown'), key('c')], { focused: 'copy', clicks: [], shown: true }),
    one('a-letter-that-two-items-begin-with', [
      menu({}, [edit, del, copy, duplicate]), tab, key('ArrowDown'), key('d'), read('focused'), key('d'),
      read('focused'), key('d'), read('focused'),
    ], { readings: [{ focused: 'delete' }, { focused: 'duplicate' }, { focused: 'delete' }] }),
    one('keys-with-a-modifier-stay-the-browsers', [
      menu(), tab, key('ArrowDown'), key('ArrowDown', 'Control'), key('End', 'Alt'), key('c', 'Meta'),
      key('ArrowUp', 'Control'),
    ], { focused: 'edit', shown: true, keysLeft: [true, true, true, true] }),

    // MN-5 Choose.
    one('a-press-chooses', [menu(), tab, press('button'), read('shown'), press('copy')], {
      readings: [{ shown: true }], clicks: ['copy'], atClick: [{ shown: false, focused: 'button' }], shown: false,
      expanded: false, focused: 'button', events: ['open', 'closed'],
    }),
    one('enter-chooses', [menu(), tab, key('ArrowDown'), key('ArrowDown'), read('shown', 'focused'), key('Enter')], {
      readings: [{ shown: true, focused: 'copy' }], clicks: ['copy'], atClick: [{ shown: false, focused: 'button' }],
      shown: false, focused: 'button', events: ['open', 'closed'],
    }),
    one('space-chooses', [menu(), tab, key('ArrowDown'), key('ArrowDown'), read('shown', 'focused'), key(' ')], {
      readings: [{ shown: true, focused: 'copy' }], clicks: ['copy'], atClick: [{ shown: false, focused: 'button' }],
      shown: false, focused: 'button', events: ['open', 'closed'],
    }),
    one('the-focus-that-the-page-moved-after-a-press', [menu({}, [edit, rename]), press('button'), press('rename')], {
      clicks: ['rename'], shown: false, focused: 'field',
    }),
    one('the-focus-that-the-page-moved-after-a-key', [
      menu({}, [edit, rename]), tab, key('ArrowUp'), key('Enter'),
    ], { clicks: ['rename'], shown: false, focused: 'field' }),
    one('a-link-is-followed', [menu({}, [edit, help]), tab, key('ArrowUp'), key('Enter')], {
      followed: ['help'], clicks: ['help'], atClick: [{ shown: false, focused: 'button' }], shown: false,
      focused: 'button',
    }),
    one('space-on-a-link', [menu({}, [edit, help]), tab, key('ArrowUp'), key(' ')], {
      followed: ['help'], clicks: ['help'], atClick: [{ shown: false, focused: 'button' }], shown: false,
      focused: 'button',
    }),
    one('a-press-on-a-link', [menu({}, [edit, help]), tab, press('button'), read('shown'), press('help')], {
      readings: [{ shown: true }], followed: ['help'], clicks: ['help'], atClick: [{ shown: false, focused: 'button' }],
      shown: false, focused: 'button',
    }),
    one('a-link-in-a-new-tab', [menu({}, [edit, help]), press('button'), press('help', 'Control')], {
      followed: ['help in a new tab'], clicks: ['help'],
    }),

    // MN-6 Close.
    one('escape-closes-the-menu-only', [
      menu({}, [edit, copy, del], { inside: 'dialog' }), tab, key('ArrowDown'), read('shown', 'outerOpen'),
      key('Escape'),
    ], {
      readings: [{ shown: true, outerOpen: true }], shown: false, expanded: false, outerOpen: true, focused: 'button',
      clicks: [], events: ['open', 'closed'],
    }),
    one('tab-closes-and-goes-on', [menu(), tab, key('ArrowDown'), read('shown'), key('Tab')], {
      readings: [{ shown: true }], shown: false, focused: 'after', clicks: [], events: ['open', 'closed'],
    }),
    one('a-press-beside-closes', [menu(), tab, key('ArrowDown'), read('shown'), press('beside')], {
      readings: [{ shown: true }], shown: false, focused: 'beside', clicks: [], events: ['open', 'closed'],
    }),

    one('a-press-on-the-button-closes', [menu(), tab, press('button'), read('shown', 'focused'), press('button')], {
      readings: [{ shown: true, focused: 'edit' }], shown: false, expanded: false, focused: 'button', clicks: [],
      events: ['open', 'closed'],
    }),
    one('closed-by-property-while-the-focus-is-in-the-list', [
      menu(), tab, press('button'), read('shown', 'focused'), assign(false),
    ], { readings: [{ shown: true, focused: 'edit' }], shown: false, focused: 'button' }),
    one('closed-by-attribute-while-the-focus-is-in-the-list', [
      menu(), tab, press('button'), read('shown', 'focused'), change({ open: null }),
    ], { readings: [{ shown: true, focused: 'edit' }], shown: false, focused: 'button' }),

    // MN-7 Disabled.
    one('an-aria-disabled-item-is-reached-and-does-nothing', [
      menu({}, [edit, off(copy), del]), tab, key('ArrowDown'), key('ArrowDown'), read('focused'), key('Enter'),
      key(' '), press('copy'),
    ], {
      readings: [{ focused: 'copy' }], disabledTold: ['copy'], disabledSeen: ['copy'], clicks: [], shown: true,
      focused: 'copy',
    }),
    one('an-aria-disabled-link-is-not-followed', [
      menu({}, [edit, off(help)]), tab, key('ArrowUp'), read('focused'), key('Enter'), press('help'),
    ], { readings: [{ focused: 'help' }], followed: [], clicks: [], shown: true }),
    one('a-disabled-link-and-the-space-bar', [
      menu({}, [edit, off(help)]), tab, key('ArrowUp'), read('shown', 'focused'), key(' '),
    ], {
      readings: [{ shown: true, focused: 'help' }], followed: [], clicks: [], shown: true, focused: 'help',
      events: ['open'],
    }),
    one('a-disabled-link-pressed-with-control', [
      menu({}, [edit, off(help)]), tab, key('ArrowUp'), read('shown', 'focused'), press('help', 'Control'),
    ], {
      readings: [{ shown: true, focused: 'help' }], followed: [], clicks: [], shown: true, focused: 'help',
      events: ['open'],
    }),
    one('a-disabled-link-and-enter-with-control', [
      menu({}, [edit, off(help)]), tab, key('ArrowUp'), read('shown', 'focused'), key('Enter', 'Control'),
    ], {
      readings: [{ shown: true, focused: 'help' }], followed: [], clicks: [], shown: true, focused: 'help',
      events: ['open'],
    }),
    one('a-press-on-a-natively-disabled-button', [
      menu({}, [edit, off(copy, 'native'), del]), press('button'), read('shown'), press('copy'),
    ], { readings: [{ shown: true }], clicks: [], shown: true, expanded: true, events: ['open'] }),
    one('a-natively-disabled-button-is-passed-over', [
      menu({}, [off(edit, 'native'), copy, off(duplicate, 'native'), del]), tab, key('ArrowDown'), read('focused'),
      key('ArrowDown'), read('focused'), key('ArrowDown'), read('focused'), key('ArrowUp'), read('focused'),
    ], {
      readings: [{ focused: 'copy' }, { focused: 'delete' }, { focused: 'copy' }, { focused: 'delete' }],
      disabledTold: ['edit', 'duplicate'], disabledSeen: ['edit', 'duplicate'],
    }),

    // MN-8 Place.
    one('near-the-edge-of-the-window', [menu({}, many, { at: 'edge' }), press('button')], {
      shown: true, pageMoved: false, inWindow: true, reachable: many.map((item) => item.id),
    }),
    one('inside-something-that-cuts-off', [menu({}, many, { at: 'clipped' }), press('button')], {
      shown: true, pageMoved: false, reachable: many.map((item) => item.id),
    }),
    one('narrow-with-large-text', [menu({}, many, { width: 'narrow', text: 'large' }), press('button')], {
      shown: true, inWindow: true, reachable: many.map((item) => item.id),
    }),

    // MN-9 Come and go.
    one('the-focused-item-removed', [
      menu(), tab, key('ArrowDown'), key('ArrowDown'), read('focused'), remove('copy'),
    ], { readings: [{ focused: 'copy' }], items: ['edit', 'delete'], focused: 'delete', shown: true }),
    one('the-focused-last-item-removed', [menu(), tab, key('ArrowUp'), read('focused'), remove('delete')], {
      readings: [{ focused: 'delete' }], items: ['edit', 'copy'], focused: 'copy', shown: true,
    }),
    one('an-item-added-while-open', [
      menu({}, [edit, copy]), tab, key('ArrowDown'), add(del), read('items', 'focused'), key('End'),
    ], { readings: [{ items: ['edit', 'copy', 'delete'], focused: 'edit' }], focused: 'delete' }),
    one('an-item-changed-while-open', [
      menu(), tab, key('ArrowDown'), reword('delete', 'Remove'), read('itemNames'), key('r'),
    ], { readings: [{ itemNames: ['Edit', 'Copy', 'Remove'] }], focused: 'delete' }),
    one('no-item-left', [
      menu({}, [edit]), tab, key('ArrowDown'), read('shown', 'focused'), remove('edit'), read('focused', 'shown'),
      press('button'),
    ], {
      readings: [{ shown: true, focused: 'edit' }, { focused: 'button', shown: false }], buttonTold: true,
      shown: false,
    }),

    one('all-items-replaced', [
      menu(), tab, key('ArrowDown'), key('ArrowDown'), read('focused'),
      replace([{ id: 'cut', words: 'Cut' }, { id: 'paste', words: 'Paste' }, { id: 'undo', words: 'Undo' }]),
    ], { readings: [{ focused: 'copy' }], items: ['cut', 'paste', 'undo'], focused: 'paste', shown: true }),

    // The event.
    one('one-toggle-for-each-opening-and-closing', [
      menu(), assign(false), read('events'), tab, press('button'), assign(true), change({ open: true }),
      read('events'), key('Escape'), assign(false), read('events'), press('button'), press('beside'),
    ], {
      readings: [{ events: [] }, { events: ['open'] }, { events: ['open', 'closed'] }],
      events: ['open', 'closed', 'open', 'closed'],
    }),

    // MN-10 Shared.
    one('the-part-names-for-styling', [menu(), press('button')], { shown: true, parts: ['button', 'list'] }),
    one('the-size-of-a-control', [menu(), press('button')], { shown: true, smallTargets: [] }),
  ],
};
