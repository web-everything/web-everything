/**
 * Behavioral conformance vectors for the segmented control (SG-1 to SG-8). Steps and keys:
 * `segmented-control-harness-contract.md`.
 */
import type { ConformanceStep, ConformanceVectorSuite } from './schema.js';

const contract = '@webeverything/segmented-control';

type Attributes = Record<string, string | boolean | null>;
type Option = { value: string; words: string; disabled?: boolean };
type Name = 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown' | 'Home' | 'End' | ' ';
type Held = 'Control' | 'Alt' | 'Meta';

const list: Option = { value: 'list', words: 'List' };
const grid: Option = { value: 'grid', words: 'Grid' };
const map: Option = { value: 'map', words: 'Map' };
const off = (option: Option): Option => ({ ...option, disabled: true });

const row = (
  attributes: Attributes = {}, options: Option[] = [list, grid, map], page: { dir?: 'rtl'; width?: 'narrow' | 'wide' } = {},
): ConformanceStep => ({
  do: 'render', part: 'segmented-control', attributes: { label: 'View', name: 'view', ...attributes }, options, ...page,
});

const tab: ConformanceStep = { do: 'tab' };
const press = (on: string): ConformanceStep => ({ do: 'press', on });
const key = (name: Name, held?: Held): ConformanceStep => ({ do: 'key', key: name, ...(held ? { held } : {}) });
const assign = (to: string): ConformanceStep => ({ do: 'set', property: 'value', to });
const change = (attributes: Attributes): ConformanceStep => ({ do: 'change', attributes });
const add = (option: Option): ConformanceStep => ({ do: 'add', option });
const remove = (value: string): ConformanceStep => ({ do: 'remove', value });
const redraw: ConformanceStep = { do: 'redraw' };
const reset: ConformanceStep = { do: 'reset' };
const read = (...of: string[]): ConformanceStep => ({ do: 'read', of });

const one = (id: string, steps: ConformanceStep[], expect: Record<string, unknown>) => {
  const deep = Object.keys(expect).filter((k) => typeof expect[k] === 'object' && expect[k] !== null);
  return {
    id: `segmented-control/row/${id}`,
    contract,
    steps,
    expect: { ...expect, matchers: Object.fromEntries(deep.map((k) => [k, 'deep-equal' as const])) },
    observeVia: Object.keys(expect),
  };
};

export const segmentedControlSuite: ConformanceVectorSuite = {
  standard: 'segmented-control',
  contract,
  vectors: [
    one('a-named-group-of-choices', [row({ value: 'list' })], {
      groupTold: true, groupName: 'View', choices: ['list', 'grid', 'map'], chosen: ['list'], seenChosen: ['list'],
      moreThanColour: true, warned: false,
    }),
    one('no-name-warns', [{ do: 'render', part: 'segmented-control', attributes: { name: 'view' }, options: [list, grid] }], {
      warned: true,
    }),
    one('no-value-none-chosen', [row(), tab], { chosen: [], focused: 'list', stops: ['list'] }),
    one('unknown-value-none-chosen', [row({ value: 'table' }), tab], { chosen: [], focused: 'list' }),
    one('a-disabled-one-is-never-the-start', [row({ value: 'list' }, [off(list), grid, map]), tab], {
      chosen: [], focused: 'grid', stops: ['grid'],
    }),
    one('one-stop-at-the-chosen', [row({ value: 'grid' }), tab], { focused: 'grid', stops: ['grid'] }),
    one('arrows-choose-and-go-round', [
      row({ value: 'map' }), tab, key('ArrowRight'), read('chosen', 'focused'), key('ArrowLeft'),
      read('chosen', 'focused'),
    ], {
      readings: [{ chosen: ['list'], focused: 'list' }, { chosen: ['map'], focused: 'map' }],
      events: ['input', 'change', 'input', 'change'],
    }),
    one('the-stop-goes-with-the-arrows', [row({ value: 'map' }), tab, key('ArrowRight')], {
      chosen: ['list'], stops: ['list'],
    }),
    one('right-to-left', [
      row({ value: 'list' }, [list, grid, map], { dir: 'rtl' }), tab, key('ArrowLeft'), read('chosen'),
      key('ArrowRight'), read('chosen'),
    ], { readings: [{ chosen: ['grid'] }, { chosen: ['list'] }] }),
    one('up-and-down-in-a-right-to-left-page', [
      row({ value: 'list' }, [list, grid, map], { dir: 'rtl' }), tab, key('ArrowDown'), read('chosen'), key('ArrowUp'),
      read('chosen'),
    ], { readings: [{ chosen: ['grid'] }, { chosen: ['list'] }] }),
    one('space-chooses-when-none-is-chosen', [row(), tab, key(' '), read('chosen', 'events'), key(' ')], {
      readings: [{ chosen: ['list'], events: ['input', 'change'] }], chosen: ['list'], events: ['input', 'change'],
    }),
    one('home-and-end', [row({ value: 'grid' }), tab, key('End'), read('chosen'), key('Home'), read('chosen')], {
      readings: [{ chosen: ['map'] }, { chosen: ['list'] }],
    }),
    one('keys-with-a-modifier-stay-the-browsers', [
      row({ value: 'grid' }), tab, key('ArrowRight', 'Control'), key('ArrowLeft', 'Alt'), key('Home', 'Meta'),
      key('End', 'Control'),
    ], { chosen: ['grid'], events: [], keysLeft: [true, true, true, true] }),
    one('choosing-sends-input-and-change-once', [row({ value: 'list' }), press('grid')], {
      chosen: ['grid'], value: 'grid', events: ['input', 'change'],
    }),
    one('pressing-the-chosen-sends-nothing', [row({ value: 'grid' }), press('grid')], {
      chosen: ['grid'], events: [],
    }),
    one('set-by-property', [row({ value: 'list' }), assign('grid')], {
      chosen: ['grid'], seenChosen: ['grid'], value: 'grid', events: [],
    }),
    one('set-by-attribute', [row({ value: 'list' }), change({ value: 'grid' })], {
      chosen: ['grid'], value: 'grid', events: [],
    }),
    one('value-taken-away', [row({ value: 'grid' }), read('chosen'), change({ value: null })], {
      readings: [{ chosen: ['grid'] }], chosen: [], events: [],
    }),
    one('unknown-value-by-property-changes-nothing', [row({ value: 'grid' }), assign('table')], {
      chosen: ['grid'], value: 'grid', events: [],
    }),
    one('unknown-value-by-attribute-changes-nothing', [row({ value: 'grid' }), change({ value: 'table' })], {
      chosen: ['grid'], sent: { view: ['grid'] }, events: [],
    }),
    one('a-disabled-one-is-passed-over', [
      row({ value: 'list' }, [list, off(grid), map]), tab, key('ArrowRight'), read('chosen', 'focused'),
      key('ArrowLeft'), press('grid'), read('chosen', 'focused'),
    ], {
      readings: [{ chosen: ['map'], focused: 'map' }, { chosen: ['list'], focused: 'list' }],
      events: ['input', 'change', 'input', 'change'],
    }),
    one('a-disabled-one-is-not-chosen-by-the-property', [row({}, [list, off(grid), map]), assign('grid')], {
      chosen: [], value: null, sent: {}, events: [],
    }),
    one('a-disabled-one-is-not-chosen-by-the-attribute', [row({}, [list, off(grid), map]), change({ value: 'grid' })], {
      chosen: [], sent: {}, events: [],
    }),
    one('the-whole-control-disabled', [
      row({ value: 'list' }), read('chosen', 'sent', 'stops'), change({ disabled: true }), press('grid'),
      read('chosen', 'sent', 'stops'),
    ], {
      readings: [
        { chosen: ['list'], sent: { view: ['list'] }, stops: ['list'] },
        { chosen: ['list'], sent: {}, stops: [] },
      ],
      events: [],
    }),
    one('a-form-sends-the-chosen-value', [row(), press('grid')], { sent: { view: ['grid'] } }),
    one('a-reset-goes-back-to-the-value-attribute', [row({ value: 'grid' }), press('map'), read('chosen', 'sent'), reset], {
      readings: [{ chosen: ['map'], sent: { view: ['map'] } }], chosen: ['grid'], sent: { view: ['grid'] },
      events: ['input', 'change'],
    }),
    one('none-chosen-nothing-sent', [row()], { sent: {} }),
    one('wide-every-option-is-seen-at-once', [row({ value: 'list' }, [list, grid, map], { width: 'wide' })],
      { seenAtOnce: ['list', 'grid', 'map'] }),
    one('narrow-every-option-can-be-reached', [row({ value: 'list' }, [
      { value: 'list', words: 'List of all entries' }, { value: 'grid', words: 'Grid of small cards' },
      { value: 'map', words: 'Map of every place' }, { value: 'chart', words: 'Chart of the totals' },
    ], { width: 'narrow' })], { reachable: ['list', 'grid', 'map', 'chart'], inPlace: true }),
    one('an-option-added', [
      row({ value: 'list' }), add({ value: 'table', words: 'Table' }), read('choices', 'chosen'), press('table'),
      read('chosen'),
    ], {
      readings: [{ choices: ['list', 'grid', 'map', 'table'], chosen: ['list'] }, { chosen: ['table'] }],
    }),
    one('a-value-before-its-option', [
      row({ value: 'table' }), read('chosen'), add({ value: 'table', words: 'Table' }),
    ], { readings: [{ chosen: [] }], chosen: ['table'], events: [] }),
    one('options-drawn-anew-keep-the-choice', [row({ value: 'list' }), press('grid'), redraw], {
      chosen: ['grid'], events: ['input', 'change'],
    }),
    one('the-chosen-one-removed', [
      row({ value: 'grid' }), remove('map'), read('chosen', 'events'), remove('grid'), read('chosen', 'events'), tab,
    ], {
      readings: [{ chosen: ['grid'], events: [] }, { chosen: [], events: ['change'] }],
      sent: {},
      stops: ['list'],
    }),
  ],
};
