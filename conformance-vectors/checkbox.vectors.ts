/**
 * Behavioral conformance vectors for the checkbox and the checkbox group (CB-1 to CB-6). Steps and keys:
 * `checkbox-harness-contract.md`.
 */
import type { ConformanceStep, ConformanceVectorSuite } from './schema.js';

const contract = '@webeverything/checkbox';

type Attributes = Record<string, string | boolean | null>;
type Option = { value: string; checked?: boolean; disabled?: boolean };

const box = (attributes: Attributes = {}): ConformanceStep => ({
  do: 'render', part: 'checkbox', attributes: { label: 'Weekly news', name: 'news', ...attributes },
});
const set = (of: Option[], attributes: Attributes = {}): ConformanceStep => ({
  do: 'render', part: 'checkbox-group', attributes: { label: 'Extras', name: 'extra', ...attributes }, options: of,
});
const all = (of: Option[]) => set(of, { 'select-all': 'All extras' });

const focus: ConformanceStep = { do: 'focus' };
const pressLabel: ConformanceStep = { do: 'pressLabel' };
const press = (on = 'box'): ConformanceStep => ({ do: 'press', on });
const key = (name: ' ' | 'Enter'): ConformanceStep => ({ do: 'key', key: name });
const change = (attributes: Attributes): ConformanceStep => ({ do: 'change', attributes });
const assign = (property: 'checked' | 'indeterminate', to: boolean, on = 'box'): ConformanceStep => ({
  do: 'set', on, property, to,
});
const read = (...of: string[]): ConformanceStep => ({ do: 'read', of });

const vector = (part: 'box' | 'group') => (id: string, steps: ConformanceStep[], expect: Record<string, unknown>) => {
  const deep = Object.keys(expect).filter((k) => typeof expect[k] === 'object' && expect[k] !== null);
  return {
    id: `checkbox/${part}/${id}`,
    contract,
    steps,
    expect: { ...expect, matchers: Object.fromEntries(deep.map((k) => [k, 'deep-equal' as const])) },
    observeVia: Object.keys(expect),
  };
};
const single = vector('box');
const group = vector('group');

const three: Option[] = [{ value: 'a' }, { value: 'b' }, { value: 'c' }];

export const checkboxSuite: ConformanceVectorSuite = {
  standard: 'checkbox',
  contract,
  vectors: [
    single('form-sends-the-value', [box({ value: 'weekly' }), press()], {
      inputType: 'checkbox', checked: true, sent: { news: ['weekly'] },
    }),
    single('on-without-value-and-off', [box({ checked: true }), read('sent'), press(), read('sent')], {
      readings: [{ sent: { news: ['on'] } }, { sent: {} }],
    }),
    single('disabled-is-not-sent', [
      box({ checked: true, value: 'weekly' }), read('checked', 'sent'), change({ disabled: true }), press(),
      read('checked', 'sent'),
    ], {
      readings: [{ checked: true, sent: { news: ['weekly'] } }, { checked: true, sent: {} }],
      events: [],
    }),
    single('label-seen-and-pressed', [box(), pressLabel], {
      name: 'Weekly news', labelSeen: true, checked: true,
    }),
    single('each-press-sends-input-and-change', [box(), press(), press()], {
      checked: false, events: ['input', 'change', 'input', 'change'],
    }),
    single('set-by-property', [box(), assign('checked', true)], {
      checked: true, sign: 'on', events: [],
    }),
    single('set-by-attribute', [box({ checked: true }), read('checked'), change({ checked: null }), read('checked')], {
      readings: [{ checked: true }, { checked: false }], events: [],
    }),
    single('space-changes-enter-does-not', [
      box(), focus, key(' '), read('checked'), key('Enter'), read('checked'),
    ], {
      readings: [{ checked: true }, { checked: true }], events: ['input', 'change'], enterLeft: [true],
      focused: 'box',
    }),
    single('partly-on-told-seen-not-sent', [box({ indeterminate: true })], {
      told: 'mixed', sign: 'mixed', sent: {},
    }),
    single('press-ends-partly-on', [box({ indeterminate: true }), read('told'), press(), read('told', 'sign')], {
      readings: [{ told: 'mixed' }, { told: 'on', sign: 'on' }], checked: true,
    }),
    single('partly-on-set-by-property', [box(), assign('indeterminate', true)], {
      told: 'mixed', sign: 'mixed', checked: false, events: [],
    }),
    single('partly-on-taken-by-attribute', [
      box({ indeterminate: true }), read('told'), change({ indeterminate: null }), read('told'),
    ], { readings: [{ told: 'mixed' }, { told: 'off' }] }),
    single('changed-later-keeps-focus-and-state', [
      box({ value: 'weekly' }), focus, key(' '), change({ label: 'Daily news' }), change({ value: 'daily' }),
      change({ name: 'digest' }),
    ], {
      focused: 'box', checked: true, name: 'Daily news', sent: { digest: ['daily'] },
    }),
    group('named-by-its-label', [set(three)], {
      groupTold: true, groupName: 'Extras', labelSeen: true,
    }),
    group('sends-the-values-that-are-on', [
      set([{ value: 'a', checked: true }, { value: 'b' }, { value: 'c', checked: true }]),
    ], { sent: { extra: ['a', 'c'] } }),
    group('box-above-says-none-some-all', [
      all([{ value: 'a' }, { value: 'b' }]), read('selectAll'), press('a'), read('selectAll'), press('b'),
      read('selectAll'),
    ], { selectAllName: 'All extras', readings: [{ selectAll: 'off' }, { selectAll: 'mixed' }, { selectAll: 'on' }] }),
    group('box-above-sets-every-box', [
      all(three), press('selectAll'), read('boxes', 'sent'), press('selectAll'), read('boxes', 'sent'),
    ], {
      readings: [{ boxes: ['a', 'b', 'c'], sent: { extra: ['a', 'b', 'c'] } }, { boxes: [], sent: {} }],
      changes: ['group', 'group'],
      values: [['a', 'b', 'c'], []],
    }),
    group('box-above-passes-a-disabled-box-that-is-off', [
      all([{ value: 'a', checked: true }, { value: 'b' }, { value: 'c', disabled: true }]), press('selectAll'),
    ], { boxes: ['a', 'b'], values: [['a', 'b']] }),
    group('box-above-passes-a-disabled-box-that-is-on', [
      all([{ value: 'a', checked: true }, { value: 'b', checked: true }, { value: 'c', checked: true, disabled: true }]),
      read('boxes', 'sent'), press('selectAll'), read('boxes', 'sent'),
    ], {
      readings: [{ boxes: ['a', 'b', 'c'], sent: { extra: ['a', 'b'] } }, { boxes: ['c'], sent: {} }],
      changes: ['group'],
    }),
    group('one-change-from-the-group', [set([{ value: 'a', checked: true }, { value: 'b' }]), press('b')], {
      changes: ['group'], values: [['a', 'b']], sent: { extra: ['a', 'b'] },
    }),
    group('box-above-follows-the-page', [
      all([{ value: 'a' }, { value: 'b' }]), assign('checked', true, 'a'),
    ], { selectAll: 'mixed', boxes: ['a'], changes: [] }),
  ],
};
