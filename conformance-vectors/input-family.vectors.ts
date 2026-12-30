/**
 * Behavioral conformance vectors for the text field and the number field (IN-1 to IN-13) and for the date, time, and
 * date and time fields (DT-1 to DT-6), for the select field (SE-1 to SE-7), for the slider (SL-1 to SL-7) and for the
 * large text box (TA-1 to TA-6). Steps and keys: `input-family-harness-contract.md`.
 */
import type { ConformanceStep, ConformanceVectorSuite } from './schema.js';

const contract = '@webeverything/input-family';

type Attributes = Record<string, string | boolean | null>;

const text = (attributes: Attributes = {}, page: Record<string, unknown> = {}): ConformanceStep => ({
  do: 'render', part: 'text-field', attributes: { label: 'Email', name: 'email', ...attributes }, ...page,
});
const number = (attributes: Attributes = {}): ConformanceStep => ({
  do: 'render', part: 'number-field', attributes: { label: 'Seats', name: 'seats', ...attributes },
});
const bare = (attributes: Attributes): ConformanceStep => ({ do: 'render', part: 'text-field', attributes });
const focus: ConformanceStep = { do: 'focus' };
const leave: ConformanceStep = { do: 'leave' };
const scroll: ConformanceStep = { do: 'scroll' };
const checkForm: ConformanceStep = { do: 'checkForm' };
const type = (words: string): ConformanceStep => ({ do: 'type', text: words });
const press = (button: 'less' | 'more'): ConformanceStep => ({ do: 'press', button });
const key = (name: 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight'): ConformanceStep => ({ do: 'key', key: name });
const change = (attributes: Attributes): ConformanceStep => ({ do: 'change', attributes });
const read = (...of: string[]): ConformanceStep => ({ do: 'read', of });

const day = (attributes: Attributes = {}, page: Record<string, unknown> = {}): ConformanceStep => ({
  do: 'render', part: 'date-field', attributes: { label: 'Arrival', name: 'arrival', ...attributes }, ...page,
});
const time = (attributes: Attributes = {}, page: Record<string, unknown> = {}): ConformanceStep => ({
  do: 'render', part: 'time-field', attributes: { label: 'Start', name: 'start', ...attributes }, ...page,
});
const moment = (attributes: Attributes = {}, page: Record<string, unknown> = {}): ConformanceStep => ({
  do: 'render', part: 'datetime-field', attributes: { label: 'Meeting', name: 'meeting', ...attributes }, ...page,
});
/** Two date fields in a group that the page names. */
const stay = (from: Attributes = {}, to: Attributes = {}): ConformanceStep => day(
  { label: 'From', name: 'from', ...from },
  { group: 'Stay', second: { part: 'date-field', attributes: { label: 'To', name: 'to', ...to } } },
);
const enter = (value: string, which?: 2): ConformanceStep => ({ do: 'enter', value, ...(which ? { field: which } : {}) });
const half = (value: string, leaveOut: string): ConformanceStep => ({ do: 'enter', value, leaveOut });
const typed = (value: string): ConformanceStep => ({ do: 'enter', value, typed: true });
const set = (value: string): ConformanceStep => ({ do: 'set', value });
const changeSecond = (attributes: Attributes): ConformanceStep => ({ do: 'change', field: 2, attributes });

/** A day outside these two is outside the limits of the date cases. */
const limits = { min: '2027-03-11', max: '2027-03-24' };
/** A night: the span from 22:00 to 06:00. */
const night = { min: '22:00', max: '06:00' };
const british = { lang: 'en-GB' };

const field = (id: string, steps: ConformanceStep[], expect: Record<string, unknown>) => {
  const deep = Object.keys(expect).filter((k) => typeof expect[k] === 'object' && expect[k] !== null);
  return {
    id: `input-family/field/${id}`,
    contract,
    steps,
    expect: { ...expect, matchers: Object.fromEntries(deep.map((k) => [k, 'deep-equal' as const])) },
    observeVia: Object.keys(expect),
  };
};

const help = 'We only write about your order';
const error = 'This address has no at sign';

type Choice = { value: string; label: string; group?: string; disabled?: boolean; selected?: boolean; hidden?: boolean };
const apple: Choice = { value: 'a', label: 'Apple' };
const banana: Choice = { value: 'b', label: 'Banana' };
const cherry: Choice = { value: 'c', label: 'Cherry' };
const fruit = [apple, banana, cherry];
const lemon: Choice = { value: 'l', label: 'Lemon', group: 'Citrus' };
const lime: Choice = { value: 'm', label: 'Lime', group: 'Citrus', disabled: true };
/** The list as a driver returns it, for choices without a group. */
const listed = (...choices: Choice[]) => choices.map(({ label, value, disabled }) => ({ label, value, ...(disabled ? { off: true } : {}) }));
/** A select field with the page's own options, unless the page properties say otherwise. */
const select = (attributes: Attributes = {}, page: Record<string, unknown> = { own: fruit }): ConformanceStep => ({
  do: 'render', part: 'select-field', attributes: { label: 'Fruit', name: 'fruit', ...attributes }, ...page,
});
const choose = (words: string, by?: 'keys'): ConformanceStep => ({ do: 'choose', words, ...(by ? { by } : {}) });
const offer = (...options: Choice[]): ConformanceStep => ({ do: 'setOptions', options });
const together = (...steps: ConformanceStep[]): ConformanceStep => ({ do: 'together', steps });
const addOwn = (choice: Choice): ConformanceStep => ({ do: 'addOwn', choice });
const removeOwn = (words: string): ConformanceStep => ({ do: 'removeOwn', words });
const rewordOwn = (words: string, to: string): ConformanceStep => ({ do: 'rewordOwn', words, to });
const reset: ConformanceStep = { do: 'reset' };
const rewriteOwn = (...choices: Choice[]): ConformanceStep => ({ do: 'rewriteOwn', choices });
const browserPutsBack = (value: string): ConformanceStep => ({ do: 'browserPutsBack', value });
const setThroughForm = (value: string): ConformanceStep => ({ do: 'setThroughForm', value });
const secondFinger: ConformanceStep = { do: 'secondFinger' };
const date: Choice = { value: 'd', label: 'Date' };
const unlisted: Choice = { value: 'n', label: 'None yet', hidden: true, selected: true };
const mark: ConformanceStep = { do: 'mark' };
const pick = 'Pick one';
const long = 'A very long name of a fruit that does not fit into a narrow place, however hard it tries';

/** The words a page gives for the value of a slider: a plain text, or a function as the contract describes it. */
type ValueWords = { text: string } | { made: { before: string; add: number; after: string; noted?: boolean } }
  | { broken: 'throws' | 'nothing' | 'number' };
const slider = (attributes: Attributes = {}, page: Record<string, unknown> = {}): ConformanceStep => ({
  do: 'render', part: 'slider', attributes: { label: 'Volume', name: 'volume', ...attributes }, ...page,
});
/** A slider whose limits are written out, for the cases that read them. */
const bounded = (attributes: Attributes = {}, page: Record<string, unknown> = {}): ConformanceStep => (
  slider({ min: '0', max: '100', ...attributes }, page));
const percent: ValueWords = { made: { before: '', add: 0, after: ' percent' } };
const worded = (attributes: Attributes = {}, valueText: ValueWords = percent): ConformanceStep => (
  slider({ value: '30', ...attributes }, { valueText }));
const giveWords = (valueText: ValueWords | null): ConformanceStep => ({ do: 'setValueText', valueText });
const sameWords: ConformanceStep = { do: 'setValueText', same: true };
const setNumber = (value: number): ConformanceStep => ({ do: 'set', value });
const take: ConformanceStep = { do: 'take' };
const move = (to: number | 'start' | 'end'): ConformanceStep => ({ do: 'move', to });
const letGo: ConformanceStep = { do: 'letGo' };
const once = ['input', 'change'];
const heard = (value: number) => ({ value, told: `${value} percent`, shown: `${value} percent` });
const longWords = 'A very long wording of how loud that is, far longer than a narrow place can hold in one line';
/** Words that work, then a function the slider cannot use, then two keys: the number, and one warning. */
const badWords = (broken: 'throws' | 'nothing' | 'number'): [ConformanceStep[], Record<string, unknown>] => [
  [
    worded(), read('told', 'shownValue', 'warnings'), giveWords({ broken }), read('told', 'shownValue', 'warnings'),
    focus, key('ArrowRight'), key('ArrowRight'),
  ],
  {
    readings: [
      { told: '30 percent', shownValue: '30 percent', warnings: 0 }, { told: '30', shownValue: '30', warnings: 1 },
    ],
    value: 32, told: '32', shownValue: '32', warnings: 1, events: [...once, ...once],
  },
];
/** A value and a limit that the page changes as settings, on a slider that is in the page. */
const past = (...steps: ConformanceStep[]): ConformanceStep[] => [bounded({ value: '50' }), read('value'), ...steps];
const pastExpected = { readings: [{ value: 50 }], value: 150, limits: [{ min: '0', max: '200' }], events: [] };

const area = (attributes: Attributes = {}, page: Record<string, unknown> = {}): ConformanceStep => ({
  do: 'render', part: 'text-area', attributes: { label: 'Note', name: 'note', ...attributes }, ...page,
});
const bareArea = (attributes: Attributes): ConformanceStep => ({ do: 'render', part: 'text-area', attributes });
const enterKey: ConformanceStep = { do: 'key', key: 'Enter' };
const call = (method: 'focus' | 'select'): ConformanceStep => ({ do: 'call', method });
/** That many short lines, `line 1` and on. */
const rowsOfText = (count: number) => Array.from({ length: count }, (_, i) => `line ${i + 1}`).join('\n');
const noteHelp = 'Where to leave the parcel';
const noteError = 'This note names no place';
const longLine = 'Please leave the parcel with the neighbour at number twelve if nobody opens the door';
const longWord = 'a'.repeat(200);

export const inputFamilySuite: ConformanceVectorSuite = {
  standard: 'input-family',
  contract,
  vectors: [
    field('form-sends-under-name', [text(), type('ada@example.org'), leave], { sent: { email: 'ada@example.org' } }),
    field('checks-are-the-inputs', [text({ type: 'email' }), type('ada'), leave], {
      inputType: 'email', valid: false, checkPasses: false,
    }),
    field('unknown-type-is-text', [text({ type: 'date' })], { inputType: 'text' }),
    field('label-seen-and-pressed', [text(), { do: 'pressLabel' }], {
      name: 'Email', labelSeen: true, focused: 'field',
    }),
    field('label-hidden', [text({ 'label-hidden': true })], { name: 'Email', labelSeen: false }),
    field('label-missing', [bare({ name: 'q' })], { warned: true }),
    field('placeholder-is-no-label', [bare({ name: 'q', placeholder: 'Find a person' })], {
      warned: true, labelSeen: false,
    }),
    field('placeholder-beside-a-label', [text({ placeholder: 'ada@example.org' })], { name: 'Email' }),
    field('help-and-error-told', [text({ help, error })], {
      text: [help, error], seenBelow: [help], descriptionHas: [help, error], invalid: true,
    }),
    field('error-comes-while-in-field', [text({ help }), focus, change({ error }), change({ help: 'Work or home' })], {
      announced: [{ words: error, politeness: 'polite' }], focused: 'field',
    }),
    field('error-taken-away', [text({ help, error }), change({ error: null })], {
      noText: [error], notSaid: [error], invalid: false, text: [help],
    }),
    field('required-not-wrong-at-start', [text({ required: true }), focus], {
      requiredTold: true, requiredSeen: true, invalid: false,
    }),
    field('value-set-by-the-page', [text(), { do: 'set', value: 'ada@example.org' }], {
      value: 'ada@example.org', typed: 'ada@example.org', events: [],
    }),
    field('typing-sends-events', [text(), type('ada'), leave], {
      value: 'ada', events: ['input', 'input', 'input', 'change'],
    }),
    field('words-change-while-typing', [
      text(), focus, type('ada@'), { do: 'caret', at: 2 },
      change({ label: 'Email address' }), change({ error }), change({ help }),
    ], { typed: 'ada@', caret: 2, focused: 'field' }),
    field('other-attributes-reach-the-input', [
      text({ maxlength: '40', autocomplete: 'email', inputmode: 'email', 'data-row': '1' }),
      change({ maxlength: '60' }),
    ], { onInput: { maxlength: '60', autocomplete: 'email', inputmode: 'email', 'data-row': '1' } }),
    field('read-only-sent-and-copied', [
      text({ readonly: true, value: 'ada@example.org' }), focus, type('x'), { do: 'copy' },
    ], { typed: 'ada@example.org', sent: { email: 'ada@example.org' }, copied: 'ada@example.org' }),
    field('disabled-not-sent', [text({ disabled: true, value: 'ada@example.org' }), focus, type('x')], {
      sent: {}, focused: null, typed: 'ada@example.org',
    }),
    field('focus-is-seen', [text(), focus], { focused: 'field', focusSeen: true }),
    field('empty-and-no-number', [
      number(), focus, leave, read('value', 'badInput', 'invalid'), type('1e'), leave,
      read('value', 'badInput', 'invalid'),
    ], {
      readings: [
        { value: null, badInput: false, invalid: false },
        { value: null, badInput: true, invalid: true },
      ],
    }),
    field('number-too-large', [number({ min: '3', max: '40' }), type('120'), leave], {
      typed: '120', value: 120, invalid: true, text: ['40'], descriptionHas: ['40'],
    }),
    field('number-too-small', [number({ min: '3', max: '40' }), type('2'), leave], {
      typed: '2', value: 2, invalid: true, text: ['3'], descriptionHas: ['3'],
    }),
    field('number-between-two-steps', [number({ min: '0', step: '25' }), type('30'), leave], {
      typed: '30', value: 30, invalid: true, text: ['25'], descriptionHas: ['25'],
    }),
    field('page-error-wins', [number({ max: '40', error: 'Too many for this room' }), type('120'), leave], {
      text: ['Too many for this room'], noText: ['40'], descriptionHas: ['Too many for this room'],
    }),
    field('less-and-more', [number({ min: '1', step: '5', value: '6' }), press('more'), read('value'), press('less')], {
      namedWithLabel: ['less', 'more'], namesDiffer: true, readings: [{ value: 11 }], value: 6,
      events: ['input', 'change', 'input', 'change'],
    }),
    field('decimals-of-the-step', [
      number({ min: '0', step: '0.1', value: '0' }), press('more'), press('more'), press('more'),
    ], { value: 0.3, typed: '0.3' }),
    field('stops-at-the-ends', [
      number({ min: '0', max: '2', value: '1' }), press('more'), press('more'), read('value', 'atEnd'),
      press('less'), press('less'), press('less'), read('value', 'atEnd'),
    ], {
      readings: [{ value: 2, atEnd: ['more'] }, { value: 0, atEnd: ['less'] }],
      events: ['input', 'change', 'input', 'change', 'input', 'change'],
    }),
    field('arrow-keys-step', [
      number({ min: '0', step: '2', value: '4' }), focus, key('ArrowUp'), key('ArrowUp'), key('ArrowDown'),
    ], { value: 6, events: ['input', 'change', 'input', 'change', 'input', 'change'], focused: 'field' }),
    field('steps-start-at-the-value-attribute', [
      number({ step: '2', value: '1' }), press('more'), read('value', 'invalid'), { do: 'set', value: 4 },
      read('value', 'invalid'), press('more'), read('value', 'invalid'),
    ], {
      readings: [{ value: 3, invalid: false }, { value: 4, invalid: true }, { value: 5, invalid: false }],
    }),
    field('min-starts-the-steps-before-the-value', [
      number({ min: '0', step: '2', value: '1' }), read('value', 'invalid'), press('more'), read('value', 'invalid'),
    ], { readings: [{ value: 1, invalid: true }, { value: 2, invalid: false }] }),
    field('less-goes-to-the-step-below', [
      number({ min: '0', step: '2', value: '3' }), press('less'), read('value', 'invalid'), press('less'),
    ], { readings: [{ value: 2, invalid: false }], value: 0, events: ['input', 'change', 'input', 'change'] }),
    field('steps-start-at-0-without-min-and-value', [
      number({ step: '2' }), type('3'), leave, read('value', 'invalid'), press('more'), read('value', 'invalid'),
    ], { readings: [{ value: 3, invalid: true }, { value: 4, invalid: false }] }),
    field('no-steps', [number({ 'no-steps': true })], { buttons: [] }),
    field('scrolling-changes-nothing', [number({ value: '7' }), focus, scroll], { value: 7, events: [] }),
    field('unit-beside-the-number', [number({ label: 'Weight', name: 'weight', unit: 'kg', value: '12' })], {
      text: ['kg'], toldHas: ['kg'], value: 12, sent: { weight: '12' },
    }),

    // DT-1: the same field
    field('date-label-seen-and-pressed', [day(), { do: 'pressLabel' }], {
      inputType: 'date', name: 'Arrival', labelSeen: true, focused: 'field', focusSeen: true,
    }),
    field('time-label-seen-and-pressed', [time(), { do: 'pressLabel' }], {
      inputType: 'time', name: 'Start', labelSeen: true, focused: 'field', focusSeen: true,
    }),
    field('datetime-label-seen-and-pressed', [moment(), { do: 'pressLabel' }], {
      inputType: 'datetime-local', name: 'Meeting', labelSeen: true, focused: 'field', focusSeen: true,
    }),
    field('date-entered-and-sent', [day(), focus, enter('2026-12-30'), leave], {
      value: '2026-12-30', typed: '2026-12-30', sent: { arrival: '2026-12-30' }, events: ['input', 'change'],
    }),
    field('time-entered-and-sent', [time(), focus, enter('07:40'), leave], {
      value: '07:40', typed: '07:40', sent: { start: '07:40' }, events: ['input', 'change'],
    }),
    field('datetime-entered-and-sent', [moment(), focus, enter('2026-12-30T07:40'), leave], {
      value: '2026-12-30T07:40', typed: '2026-12-30T07:40', sent: { meeting: '2026-12-30T07:40' },
      events: ['input', 'change'],
    }),
    field('date-type-from-the-page', [day({ type: 'text' }), read('inputType'), change({ type: 'search' })], {
      readings: [{ inputType: 'date' }], inputType: 'date',
    }),
    field('time-type-from-the-page', [time({ type: 'date' }), read('inputType'), change({ type: 'text' })], {
      readings: [{ inputType: 'time' }], inputType: 'time',
    }),
    field('datetime-type-from-the-page', [moment({ type: 'text' }), read('inputType'), change({ type: 'date' })], {
      readings: [{ inputType: 'datetime-local' }], inputType: 'datetime-local',
    }),
    field('date-help-and-error-told', [day({ help: 'The day you get here', error: 'The house is full that day' })], {
      text: ['The day you get here', 'The house is full that day'], seenBelow: ['The day you get here'],
      descriptionHas: ['The day you get here', 'The house is full that day'], invalid: true,
    }),
    field('date-error-comes-while-in-field', [day(), focus, change({ error: 'The house is full that day' })], {
      announced: [{ words: 'The house is full that day', politeness: 'polite' }], focused: 'field',
    }),
    field('date-error-taken-away', [
      day({ help: 'The day you get here', error: 'The house is full that day' }), read('invalid'), change({ error: null }),
    ], {
      readings: [{ invalid: true }], noText: ['The house is full that day'], notSaid: ['The house is full that day'],
      invalid: false, text: ['The day you get here'],
    }),
    field('date-required-not-wrong-at-start', [day({ required: true }), focus], {
      requiredTold: true, requiredSeen: true, invalid: false,
    }),
    field('date-disabled-later', [
      day({ value: '2026-12-30' }), focus, read('focused', 'sent'), leave, change({ disabled: true }), focus,
      enter('2027-01-05'),
    ], {
      readings: [{ focused: 'field', sent: { arrival: '2026-12-30' } }], sent: {}, focused: null, value: '2026-12-30',
    }),
    field('date-read-only-later', [
      day(), focus, enter('2027-01-05'), read('value'), change({ readonly: true }), focus, enter('2027-02-06'),
    ], { readings: [{ value: '2027-01-05' }], value: '2027-01-05', sent: { arrival: '2027-01-05' } }),
    field('date-words-change-while-in-field', [
      day(), focus, enter('2026-12-30'), change({ label: 'Arrival day' }), read('value', 'name', 'focused'),
      half('2027-01-05', 'year'), change({ help: 'Local day' }), read('value', 'badInput', 'focused'),
    ], {
      readings: [
        { value: '2026-12-30', name: 'Arrival day', focused: 'field' },
        { value: '', badInput: true, focused: 'field' },
      ],
      text: ['Local day'],
    }),
    field('date-label-missing', [{ do: 'render', part: 'date-field', attributes: { name: 'arrival' } }], {
      warned: true,
    }),
    field('date-aria-label-names', [
      { do: 'render', part: 'date-field', attributes: { name: 'arrival', 'aria-label': 'Arrival' } },
    ], { name: 'Arrival', labelSeen: false, warned: true }),
    field('date-label-hidden', [day({ 'label-hidden': true })], { name: 'Arrival', labelSeen: false, warned: false }),
    field('date-other-attributes-reach-the-input', [
      day({ autocomplete: 'bday', 'data-row': '1' }), change({ autocomplete: 'off' }),
    ], { onInput: { autocomplete: 'off', 'data-row': '1' } }),

    // DT-2: the value
    field('date-set-by-the-page', [day(), set('2026-12-30')], {
      value: '2026-12-30', typed: '2026-12-30', sent: { arrival: '2026-12-30' }, events: [],
    }),
    field('time-set-by-the-page', [time(), set('07:40')], {
      value: '07:40', typed: '07:40', sent: { start: '07:40' }, events: [],
    }),
    field('datetime-set-by-the-page', [moment(), set('2026-12-30T07:40')], {
      value: '2026-12-30T07:40', typed: '2026-12-30T07:40', sent: { meeting: '2026-12-30T07:40' }, events: [],
    }),
    field('date-no-day-as-attribute', [day({ value: '30.12.2026' })], { value: '', typed: '', warned: true }),
    field('date-no-day-as-property', [day(), set('2026-12-30'), read('value', 'warned'), set('30.12.2026')], {
      readings: [{ value: '2026-12-30', warned: false }], value: '', typed: '', warned: true,
    }),
    field('time-no-time-as-property', [time(), set('07:40'), read('value', 'warned'), set('7.40 pm')], {
      readings: [{ value: '07:40', warned: false }], value: '', typed: '', warned: true,
    }),
    field('datetime-no-moment-as-property', [
      moment(), set('2026-12-30T07:40'), read('value', 'warned'), set('tomorrow'),
    ], { readings: [{ value: '2026-12-30T07:40', warned: false }], value: '', typed: '', warned: true }),
    field('date-emptied-by-the-page', [day(), set('2026-12-30'), read('value'), set('')], {
      readings: [{ value: '2026-12-30' }], value: '', typed: '', warned: false,
    }),
    field('date-half-entered', [
      day(), read('value', 'badInput', 'invalid'), focus, half('2026-12-30', 'year'), leave,
      read('value', 'badInput', 'invalid'),
    ], {
      readings: [{ value: '', badInput: false, invalid: false }, { value: '', badInput: true, invalid: true }],
      text: ['complete'], descriptionHas: ['complete'], noText: ['missing'],
    }),
    field('date-half-entered-required', [
      day({ required: true }), read('value', 'badInput', 'invalid'), focus, half('2026-12-30', 'day'), leave,
      read('value', 'badInput', 'invalid'),
    ], {
      readings: [{ value: '', badInput: false, invalid: false }, { value: '', badInput: true, invalid: true }],
      text: ['complete'], descriptionHas: ['complete'], noText: ['missing'],
    }),
    field('date-half-entered-not-left', [day(), focus, half('2026-12-30', 'year'), read('badInput')], {
      readings: [{ badInput: true }], value: '', invalid: false, noText: ['complete'],
    }),
    field('date-limit-comes-while-half-entered', [
      day(), focus, half('2027-04-16', 'year'), leave, change({ max: '2027-03-24' }), read('value', 'badInput', 'invalid'),
      focus, enter('2027-04-16'), leave,
    ], {
      readings: [{ value: '', badInput: true, invalid: true }], value: '2027-04-16', invalid: true, text: ['24', 'March'],
    }),

    // DT-3: no time zone
    field('date-east-of-utc', [
      day({ value: '2026-12-30' }, { zone: 'Pacific/Auckland' }), read('value', 'sent'), focus, enter('2027-01-01'), leave,
    ], {
      readings: [{ value: '2026-12-30', sent: { arrival: '2026-12-30' } }], value: '2027-01-01',
      sent: { arrival: '2027-01-01' },
    }),
    field('date-west-of-utc', [
      day({ value: '2026-12-30' }, { zone: 'America/Los_Angeles' }), read('value', 'sent'), focus, enter('2027-01-01'),
      leave,
    ], {
      readings: [{ value: '2026-12-30', sent: { arrival: '2026-12-30' } }], value: '2027-01-01',
      sent: { arrival: '2027-01-01' },
    }),
    field('datetime-east-of-utc', [
      moment({ value: '2026-12-30T07:40' }, { zone: 'Pacific/Auckland' }), read('value', 'sent'), focus,
      enter('2027-01-01T00:15'), leave,
    ], {
      readings: [{ value: '2026-12-30T07:40', sent: { meeting: '2026-12-30T07:40' } }], value: '2027-01-01T00:15',
      sent: { meeting: '2027-01-01T00:15' },
    }),
    field('datetime-hour-the-clocks-leave-out', [
      moment({ value: '2027-03-14T02:30' }, { zone: 'America/New_York' }), read('value', 'sent'), focus,
      enter('2027-03-14T02:45'), leave,
    ], {
      readings: [{ value: '2027-03-14T02:30', sent: { meeting: '2027-03-14T02:30' } }], value: '2027-03-14T02:45',
      sent: { meeting: '2027-03-14T02:45' },
    }),

    // DT-4: limits
    field('date-before-min', [day(limits), focus, enter('2027-03-05'), leave], {
      value: '2027-03-05', typed: '2027-03-05', invalid: true, valid: false, checkPasses: false,
      text: ['11', 'March'], descriptionHas: ['11', 'March'],
    }),
    field('date-after-max', [day(limits), focus, enter('2027-04-16'), leave], {
      value: '2027-04-16', typed: '2027-04-16', invalid: true, text: ['24', 'March'], descriptionHas: ['24', 'March'],
    }),
    field('date-on-the-limits', [
      day(limits), focus, enter('2027-03-11'), leave, read('value', 'invalid'), focus, enter('2027-03-24'), leave,
      read('value', 'invalid'),
    ], {
      readings: [{ value: '2027-03-11', invalid: false }, { value: '2027-03-24', invalid: false }],
      valid: true,
    }),
    field('date-limit-in-german', [day({ ...limits, value: '2027-03-05' }, { lang: 'de' })], {
      invalid: true, text: ['11', 'März'], descriptionHas: ['11', 'März'],
    }),
    field('date-page-error-wins', [day({ ...limits, value: '2027-03-05', error: 'Closed that week' })], {
      text: ['Closed that week'], noText: ['March'], descriptionHas: ['Closed that week'],
    }),
    field('datetime-before-min', [
      moment({ min: '2027-03-11T09:00' }), focus, enter('2027-03-11T08:00'), leave,
    ], { value: '2027-03-11T08:00', invalid: true, text: ['11', 'March'], descriptionHas: ['11', 'March'] }),
    field('time-between-two-steps', [
      time({ min: '09:00', step: '900' }, british), focus, enter('09:30'), leave, read('value', 'invalid'), focus,
      enter('09:20'), leave,
    ], {
      readings: [{ value: '09:30', invalid: false }], value: '09:20', typed: '09:20', invalid: true,
      text: ['15'], descriptionHas: ['15'],
    }),
    field('time-late-in-a-night', [time(night, british), focus, enter('23:00'), leave], {
      value: '23:00', typed: '23:00', invalid: false,
    }),
    field('time-early-in-a-night', [time(night, british), focus, enter('05:00'), leave], {
      value: '05:00', typed: '05:00', invalid: false,
    }),
    field('time-outside-a-night', [time(night, british), focus, enter('12:00'), leave], {
      value: '12:00', typed: '12:00', invalid: true, textInOrder: ['22:00', '06:00'],
      descriptionHas: ['22:00', '06:00'],
    }),
    field('date-limit-changed-by-the-page', [
      day({ min: '2027-03-11', value: '2027-03-15' }), read('value', 'invalid'), change({ min: '2027-03-18' }),
    ], {
      readings: [{ value: '2027-03-15', invalid: false }], value: '2027-03-15', invalid: true,
      text: ['18', 'March'], descriptionHas: ['18', 'March'],
    }),
    field('date-typed-past-max-not-left', [day(limits), focus, typed('2027-04-16')], {
      value: '2027-04-16', invalid: false, noText: ['March'],
    }),
    field('date-typed-past-max-and-left', [day(limits), focus, typed('2027-04-16'), leave], {
      value: '2027-04-16', invalid: true, text: ['24', 'March'],
    }),
    field('date-picked-past-max', [day(limits), focus, enter('2027-04-16')], {
      value: '2027-04-16', invalid: true, text: ['24', 'March'],
    }),
    field('date-limit-in-thai', [day({ ...limits, value: '2027-03-05' }, { lang: 'th' })], {
      invalid: true, text: ['11', 'มีนาคม', '2027'], noText: ['2570'],
    }),

    // DT-5: two fields for a span
    field('span-two-named-fields', [stay()], { group: { name: 'Stay', inputs: ['From', 'To'] }, wrongFields: [] }),
    field('span-no-limit-of-its-own', [stay(), enter('2027-03-20'), enter('2027-03-11', 2), leave], {
      values: ['2027-03-20', '2027-03-11'], wrongFields: [],
      limits: [{ min: null, max: null }, { min: null, max: null }],
    }),
    field('span-from-later-than-to', [
      stay({ value: '2027-03-11', max: '2027-03-24' }, { value: '2027-03-24', min: '2027-03-11' }),
      read('values', 'wrongFields'), enter('2027-03-30'), changeSecond({ min: '2027-03-30' }),
      read('values', 'wrongFields'), enter('2027-04-02', 2), change({ max: '2027-04-02' }),
    ], {
      readings: [
        { values: ['2027-03-11', '2027-03-24'], wrongFields: [] },
        { values: ['2027-03-30', '2027-03-24'], wrongFields: [1, 2] },
      ],
      values: ['2027-03-30', '2027-04-02'], wrongFields: [],
    }),
    field('span-one-limit-set', [
      stay({ value: '2027-03-11', max: '2027-03-24' }, { value: '2027-03-24' }), enter('2027-03-30'),
    ], {
      values: ['2027-03-30', '2027-03-24'], wrongFields: [1],
      limits: [{ min: null, max: '2027-03-24' }, { min: null, max: null }],
    }),
    field('span-limit-comes-while-from-is-half-entered', [
      stay(), focus, half('2027-03-11', 'day'), leave, enter('2027-03-24', 2), change({ max: '2027-03-24' }),
    ], { values: ['', '2027-03-24'], wrongFields: [1], text: ['complete'] }),

    // DT-6: words stay words
    field('date-markup-stays-words', [
      day({ label: '<b>Arrival</b>', help: '<i>Local</i> day', error: '<u>Full</u> that day' }),
    ], {
      name: '<b>Arrival</b>', text: ['<b>Arrival</b>', '<i>Local</i> day', '<u>Full</u> that day'],
      descriptionHas: ['<i>Local</i> day', '<u>Full</u> that day'],
    }),

    // SE-1: the same field
    field('select-label-seen-and-pressed', [select(), { do: 'pressLabel' }], {
      native: true, name: 'Fruit', labelSeen: true, focused: 'field', focusSeen: true,
    }),
    field('select-chosen-and-sent', [select(), focus, choose('Banana'), leave], {
      value: 'b', shown: 'Banana', sent: { fruit: 'b' },
    }),
    field('select-help-and-error-told', [select({ help: 'The one you like best', error: 'That one is sold out' })], {
      text: ['The one you like best', 'That one is sold out'], seenBelow: ['The one you like best'],
      descriptionHas: ['The one you like best', 'That one is sold out'], invalid: true,
    }),
    field('select-error-comes-and-goes', [
      select({ help: 'The one you like best' }), focus, change({ error: 'That one is sold out' }),
      read('invalid', 'announced', 'focused'), change({ error: null }),
    ], {
      readings: [{
        invalid: true, announced: [{ words: 'That one is sold out', politeness: 'polite' }], focused: 'field',
      }],
      noText: ['That one is sold out'], notSaid: ['That one is sold out'], invalid: false,
      text: ['The one you like best'],
    }),
    field('select-required-not-wrong-at-start', [select({ required: true, placeholder: pick }), focus], {
      requiredTold: true, requiredSeen: true, invalid: false, shown: pick,
    }),
    field('select-required-wrong-after-leaving', [
      select({ required: true, placeholder: pick }), focus, read('invalid'), leave,
    ], {
      readings: [{ invalid: false }], invalid: true, valid: false, checkPasses: false, text: ['Choose one'],
      descriptionHas: ['Choose one'], noText: ['missing'],
    }),
    field('select-required-filled-in', [
      select({ required: true, placeholder: pick }), focus, leave, read('invalid'), focus, choose('Banana'), leave,
    ], {
      readings: [{ invalid: true }], invalid: false, valid: true, checkPasses: true, noText: ['Choose one'],
      value: 'b',
    }),
    field('select-required-words-in-german', [
      select({ required: true, placeholder: 'Bitte wählen' }, { own: fruit, lang: 'de' }), focus, leave,
    ], { invalid: true, noText: ['Choose one'] }),
    field('select-disabled-later', [
      select({ value: 'b' }), focus, read('focused', 'sent'), leave, change({ disabled: true }), focus, choose('Cherry'),
    ], {
      readings: [{ focused: 'field', sent: { fruit: 'b' } }], sent: {}, focused: null, value: 'b', events: [],
    }),
    field('select-label-missing', [{ do: 'render', part: 'select-field', attributes: { name: 'fruit' }, own: fruit }], {
      warned: true,
    }),
    field('select-other-attributes-reach-the-control', [
      select({ autocomplete: 'country', 'data-row': '1' }), change({ autocomplete: 'off' }),
    ], { onInput: { autocomplete: 'off', 'data-row': '1' } }),
    field('select-read-only-warns', [
      select(), read('warned', 'value'), change({ readonly: true }), focus, choose('Banana'),
    ], { readings: [{ warned: false, value: 'a' }], warned: true, value: 'b' }),
    field('select-words-change-while-in-field', [
      select({ help: 'Pick well' }), focus, choose('Banana'), change({ label: 'Snack' }),
      change({ error: 'That one is sold out' }), change({ help: 'Pick fast' }),
    ], { value: 'b', shown: 'Banana', focused: 'field', name: 'Snack', events: ['input', 'change'] }),

    // SE-2: the choices
    field('select-own-options-with-a-group', [
      select({}, { own: [apple, lemon, lime] }), focus, choose('Lemon'), read('value'), choose('Lime'),
    ], {
      list: [...listed(apple), { group: 'Citrus', choices: listed(lemon, lime) }],
      readings: [{ value: 'l' }], value: 'l', events: ['input', 'change'],
    }),
    field('select-options-from-the-property', [select({}, { options: [apple, lemon, lime] })], {
      list: [...listed(apple), { group: 'Citrus', choices: listed(lemon, lime) }], value: 'a', shown: 'Apple',
    }),
    field('select-property-wins-over-own-options', [
      select({}, { own: fruit, options: [{ value: 'k', label: 'Kiwi' }, { value: 'f', label: 'Fig' }] }),
    ], { list: listed({ value: 'k', label: 'Kiwi' }, { value: 'f', label: 'Fig' }), value: 'k', stray: [] }),
    field('select-markup-stays-words', [select({}, { options: [{ value: 'x', label: '<b>Bold</b>' }] })], {
      list: listed({ value: 'x', label: '<b>Bold</b>' }), shown: '<b>Bold</b>',
    }),
    field('select-two-choices-with-one-value', [
      select({}, { options: [apple, { value: 'a', label: 'Apricot' }, banana] }), { do: 'set', value: 'b' },
      { do: 'set', value: 'a' },
    ], { warned: true, value: 'a', shown: 'Apple' }),
    field('select-group-in-two-pieces', [
      select({}, { options: [lemon, banana, { value: 'o', label: 'Orange', group: 'Citrus' }] }),
    ], {
      list: [{ group: 'Citrus', choices: listed(lemon, { value: 'o', label: 'Orange' }) }, ...listed(banana)],
    }),
    field('select-own-options-stay-unseen-and-untold', [select()], {
      stray: [], ownKept: ['Apple', 'Banana', 'Cherry'], list: listed(apple, banana, cherry),
    }),
    field('select-own-options-before-the-script', [
      select({}, { own: fruit, script: 'not run' }), read('stray', 'list'), { do: 'run' },
    ], { readings: [{ stray: [], list: [] }], stray: [], list: listed(apple, banana, cherry) }),
    field('select-own-option-added', [select(), read('list'), addOwn({ value: 'd', label: 'Date' })], {
      readings: [{ list: listed(apple, banana, cherry) }],
      list: listed(apple, banana, cherry, { value: 'd', label: 'Date' }), value: 'a', events: [], stray: [],
    }),
    field('select-own-option-removed', [select(), read('list'), removeOwn('Cherry')], {
      readings: [{ list: listed(apple, banana, cherry) }], list: listed(apple, banana), value: 'a', events: [],
    }),
    field('select-own-option-reworded', [select(), mark, rewordOwn('Apple', 'Green apple')], {
      list: listed({ value: 'a', label: 'Green apple' }, banana, cherry), shown: 'Green apple', value: 'a',
      stillThere: ['Banana', 'Cherry'], events: [], stray: [],
    }),

    field('select-content-written-anew', [
      select(), focus, choose('Banana'), read('value'), rewriteOwn(date, banana, apple),
      read('value', 'shown', 'list', 'stray'), choose('Date'),
    ], {
      readings: [{ value: 'b' }, { value: 'b', shown: 'Banana', list: listed(date, banana, apple), stray: [] }],
      value: 'd', shown: 'Date', sent: { fruit: 'd' }, events: [...once, ...once],
    }),
    field('select-content-written-anew-without-the-choice', [
      select({ value: 'c' }), focus, choose('Banana'), read('value'), rewriteOwn(apple, cherry, date),
      read('value', 'shown', 'list', 'stray'), choose('Date'),
    ], {
      readings: [{ value: 'b' }, { value: 'c', shown: 'Cherry', list: listed(apple, cherry, date), stray: [] }],
      value: 'd', shown: 'Date', sent: { fruit: 'd' }, events: [...once, ...once],
    }),
    field('select-hidden-option-is-the-start', [
      select({}, { own: [apple, unlisted, banana] }), read('value', 'shown', 'sent', 'list'), focus, choose('Banana'),
      choose('None yet'),
    ], {
      readings: [{ value: 'n', shown: 'None yet', sent: { fruit: 'n' }, list: listed(apple, banana) }],
      value: 'b', shown: 'Banana', list: listed(apple, banana), events: once,
    }),

    // SE-3: the value and the start
    field('select-start-with-the-options-set-first', [
      select({ placeholder: pick, required: true }, { options: fruit, optionsFirst: true }),
    ], { value: null, shown: pick, sent: {}, checkPasses: false }),
    field('select-start-with-settings-in-one-turn', [
      select({}, {}), read('value'), together(offer(...fruit), change({ placeholder: pick, required: true })),
    ], {
      readings: [{ value: null }], value: null, shown: pick, sent: {}, checkPasses: false,
      list: listed(apple, banana, cherry),
    }),
    field('select-reset-and-read-in-one-turn', [
      select({ value: 'b' }), focus, choose('Cherry'), read('value', 'sent'), together(reset, read('value', 'sent')),
    ], {
      readings: [{ value: 'c', sent: { fruit: 'c' } }, { value: 'b', sent: { fruit: 'b' } }], value: 'b',
      shown: 'Banana', events: once,
    }),
    field('select-starts-at-the-value-attribute', [select({ value: 'b' })], {
      value: 'b', shown: 'Banana', sent: { fruit: 'b' },
    }),
    field('select-value-attribute-before-selected', [
      select({ value: 'b' }, { own: [apple, banana, { ...cherry, selected: true }] }),
    ], { value: 'b', shown: 'Banana' }),
    field('select-starts-at-the-last-selected', [
      select({}, { own: [apple, { ...banana, selected: true }, { ...cherry, selected: true }] }),
    ], { value: 'c', shown: 'Cherry' }),
    field('select-selected-before-placeholder', [
      select({ placeholder: pick }, { own: [apple, banana, { ...cherry, selected: true }] }),
    ], { value: 'c', shown: 'Cherry' }),
    field('select-placeholder-starts-with-none', [select({ placeholder: pick })], {
      value: null, shown: pick, sent: {}, list: listed(apple, banana, cherry),
    }),
    field('select-placeholder-not-picked-again', [
      select({ placeholder: pick }), focus, choose('Banana'), read('value'), choose(pick),
    ], { readings: [{ value: 'b' }], value: 'b', shown: 'Banana', events: ['input', 'change'] }),
    field('select-first-choice-that-is-not-off', [
      select({}, { own: [{ ...apple, disabled: true }, banana, cherry] }),
    ], { value: 'b', shown: 'Banana' }),
    field('select-empty-value-with-its-choice', [
      select({ value: '' }, { own: [apple, { value: '', label: 'Any' }] }),
    ], { value: '', shown: 'Any', sent: { fruit: '' }, warned: false }),
    field('select-empty-value-without-its-choice', [select({ value: '' })], {
      value: null, shown: '', sent: {}, warned: true,
    }),
    field('select-reset-goes-back-to-the-start', [
      select({ value: 'b' }), focus, choose('Cherry'), read('value'), reset,
    ], {
      readings: [{ value: 'c' }], value: 'b', shown: 'Banana', sent: { fruit: 'b' }, events: ['input', 'change'],
    }),
    field('select-reset-goes-back-to-the-placeholder', [
      select({ placeholder: pick }), focus, choose('Cherry'), read('value'), reset,
    ], { readings: [{ value: 'c' }], value: null, shown: pick, sent: {}, events: ['input', 'change'] }),

    // SE-4: a value that isn't there
    field('select-value-set-by-the-page', [select(), { do: 'set', value: 'b' }], {
      value: 'b', shown: 'Banana', sent: { fruit: 'b' }, events: [], warned: false,
    }),
    field('select-value-that-no-choice-has', [select(), read('value', 'warned'), { do: 'set', value: 'z' }], {
      readings: [{ value: 'a', warned: false }], value: null, shown: '', sent: {}, warned: true,
    }),
    field('select-value-before-choices-in-one-turn', [
      select({}, { options: [apple, banana] }),
      together({ do: 'set', value: 'c' }, offer(apple, banana, cherry)),
    ], { value: 'c', shown: 'Cherry', warned: false }),
    field('select-choices-before-value-in-one-turn', [
      select({ value: 'a' }, { options: [apple, banana] }), together(offer(banana, cherry), { do: 'set', value: 'c' }),
    ], { value: 'c', shown: 'Cherry', warned: false }),
    field('select-start-waits-for-its-choice', [
      select({ value: 'b' }, {}), read('value', 'warned'), offer(apple, banana),
    ], {
      readings: [{ value: null, warned: false }], value: 'b', shown: 'Banana', warned: false, events: [],
    }),
    field('select-first-is-on-when-choices-come', [select({}, {}), read('value', 'sent'), offer(apple, banana)], {
      readings: [{ value: null, sent: {} }], value: 'a', shown: 'Apple', events: [],
    }),
    field('select-choices-come-and-none-fits', [select({ value: 'z' }, {}), read('warned'), offer(apple, banana)], {
      readings: [{ warned: false }], value: null, warned: true,
    }),
    field('select-wanted-value-comes-later', [
      select({}, { options: [apple, banana] }), { do: 'set', value: 'c' }, read('value', 'warned'),
      offer(apple, banana, cherry),
    ], { readings: [{ value: null, warned: true }], value: 'c', shown: 'Cherry', events: [] }),
    field('select-reader-chose-meanwhile', [
      select({}, { options: [apple, banana] }), { do: 'set', value: 'c' }, focus, choose('Banana'),
      offer(apple, banana, cherry),
    ], { value: 'b', shown: 'Banana' }),
    field('select-page-set-another-meanwhile', [
      select({}, { options: [apple, banana] }), { do: 'set', value: 'c' }, { do: 'set', value: 'b' },
      offer(apple, banana, cherry),
    ], { value: 'b', shown: 'Banana' }),

    field('select-browser-puts-back', [
      select({ value: 'a' }, { options: fruit }), browserPutsBack('c'), change({ help: 'Pick well' }),
      read('value', 'shown', 'sent'), offer(...fruit, date), read('value', 'shown'), offer(apple, banana),
    ], {
      readings: [{ value: 'c', shown: 'Cherry', sent: { fruit: 'c' } }, { value: 'c', shown: 'Cherry' }],
      value: 'a', shown: 'Apple', warned: false,
    }),
    field('select-value-set-through-the-form', [
      select({ value: 'a' }), setThroughForm('b'), read('value', 'shown'), change({ help: 'Pick well' }),
    ], {
      readings: [{ value: 'b', shown: 'Banana' }], value: 'b', shown: 'Banana', sent: { fruit: 'b' }, events: [],
    }),

    // SE-5: choices set anew
    field('select-same-value-with-new-words', [
      select({}, { options: fruit }), focus, choose('Banana'), offer(apple, { value: 'b', label: 'Bananas' }, cherry),
    ], { value: 'b', shown: 'Bananas', events: ['input', 'change'], focused: 'field' }),
    field('select-reader-choice-gone', [
      select({ value: 'c' }, { options: fruit }), focus, choose('Banana'), read('value'), offer(apple, cherry),
    ], { readings: [{ value: 'b' }], value: 'c', shown: 'Cherry', events: ['input', 'change'], focused: 'field' }),
    field('select-reader-choice-gone-to-the-placeholder', [
      select({ placeholder: pick }, { options: fruit }), focus, choose('Banana'), read('value'), offer(apple, cherry),
    ], { readings: [{ value: 'b' }], value: null, shown: pick, events: ['input', 'change'], focused: 'field' }),
    field('select-page-value-gone', [
      select({ value: 'c' }, { options: fruit }), focus, { do: 'set', value: 'b' }, read('value'), offer(apple, cherry),
    ], { readings: [{ value: 'b' }], value: null, shown: '', warned: true, events: [], focused: 'field' }),
    field('select-page-value-comes-back', [
      select({}, { options: fruit }), { do: 'set', value: 'b' }, offer(apple, cherry), read('value'),
      offer(apple, banana, cherry),
    ], { readings: [{ value: null }], value: 'b', shown: 'Banana', events: [] }),
    field('select-same-choices-touch-nothing', [
      select({}, { options: fruit }), focus, choose('Banana'), mark, offer(apple, banana, cherry),
    ], {
      stillThere: ['Apple', 'Banana', 'Cherry'], value: 'b', events: ['input', 'change'], focused: 'field',
    }),
    field('select-one-of-three-changed', [
      select({}, { options: fruit }), mark, offer(apple, { value: 'b', label: 'Bananas' }, cherry),
    ], { stillThere: ['Apple', 'Cherry'], list: listed(apple, { value: 'b', label: 'Bananas' }, cherry) }),
    field('select-choice-added-in-front', [
      select({}, { options: fruit }), focus, choose('Banana'), mark, offer({ value: 'd', label: 'Date' }, ...fruit),
    ], { stillThere: ['Apple', 'Banana', 'Cherry'], value: 'b', focused: 'field' }),

    // SE-6: events
    field('select-choice-sends-events', [select(), focus, choose('Banana'), choose('Cherry')], {
      value: 'c', events: ['input', 'change', 'input', 'change'],
    }),
    field('select-choice-that-is-on-sends-none', [
      select(), focus, choose('Banana'), read('value', 'events'), choose('Banana'),
    ], { readings: [{ value: 'b', events: ['input', 'change'] }], events: ['input', 'change'] }),
    field('select-choice-by-keys', [select(), focus, choose('Banana', 'keys')], {
      value: 'b', events: ['input', 'change'],
    }),
    field('select-script-sends-no-events', [
      select({}, { options: fruit }), { do: 'set', value: 'b' }, read('value'),
      offer(apple, cherry),
    ], { readings: [{ value: 'b' }], events: [] }),

    // SE-7: shared
    field('select-long-choice-in-a-narrow-place', [
      select({}, { options: [{ value: 'x', label: long }, apple], room: 'narrow' }),
    ], { sideways: false, inPlace: true, list: listed({ value: 'x', label: long }, apple) }),
    field('select-long-label-in-a-narrow-place', [
      select({ label: long }, { own: fruit, room: 'narrow' }),
    ], { sideways: false, inPlace: true, name: long }),

    // SL-1: the same field
    field('slider-label-seen-and-pressed', [slider(), { do: 'pressLabel' }], {
      native: true, inputType: 'range', name: 'Volume', labelSeen: true, focused: 'field', focusSeen: true,
    }),
    field('slider-label-hidden', [slider({ 'label-hidden': true })], {
      name: 'Volume', labelSeen: false, warned: false,
    }),
    field('slider-label-missing', [{ do: 'render', part: 'slider', attributes: { name: 'volume' } }], { warned: true }),
    field('slider-moved-and-sent', [slider({ value: '30' }), focus, key('ArrowRight'), leave], {
      sent: { volume: '31' },
    }),
    field('slider-help-and-error-told', [slider({ help: 'For this room only', error: 'Too loud at night' })], {
      text: ['For this room only', 'Too loud at night'], seenBelow: ['For this room only'],
      descriptionHas: ['For this room only', 'Too loud at night'], invalid: true,
    }),
    field('slider-error-comes-and-goes', [
      slider({ help: 'For this room only' }), focus, change({ error: 'Too loud at night' }),
      read('invalid', 'announced', 'focused'), change({ error: null }),
    ], {
      readings: [{
        invalid: true, announced: [{ words: 'Too loud at night', politeness: 'polite' }], focused: 'field',
      }],
      noText: ['Too loud at night'], notSaid: ['Too loud at night'], invalid: false, text: ['For this room only'],
    }),
    field('slider-disabled-later', [
      slider({ value: '40' }), focus, read('focused', 'sent'), leave, change({ disabled: true }), focus,
      key('ArrowRight'),
    ], {
      readings: [{ focused: 'field', sent: { volume: '40' } }], sent: {}, focused: null, value: 40, events: [],
    }),
    field('slider-words-change-while-in-field', [
      slider({ value: '40', 'data-row': '1' }), focus, key('ArrowRight'), change({ label: 'Loudness' }),
      change({ help: 'For this room only' }), change({ 'data-row': '2' }),
    ], {
      name: 'Loudness', focused: 'field', value: 41, events: once, onInput: { 'data-row': '2' },
      text: ['For this room only'],
    }),
    field('slider-required-warns', [
      slider({ value: '40' }), read('warned'), change({ required: true }), focus, key('ArrowRight'),
    ], {
      readings: [{ warned: false }], warned: true, requiredTold: false, requiredSeen: false, invalid: false, value: 41,
      events: once,
    }),
    field('slider-read-only-warns', [
      slider({ value: '40' }), read('warned'), change({ readonly: true }), focus, key('ArrowRight'),
    ], { readings: [{ warned: false }], warned: true, value: 41, events: once }),
    field('slider-reset-goes-back-to-the-start', [
      slider({ value: '30' }), focus, key('ArrowRight'), read('value'), reset,
    ], { readings: [{ value: 31 }], value: 30, thumbAt: 0.3, sent: { volume: '30' }, events: once }),
    field('slider-reset-goes-back-to-the-middle', [slider(), setNumber(80), read('value'), reset], {
      readings: [{ value: 80 }], value: 50, events: [],
    }),

    // SL-2: the value
    field('slider-starts-in-the-middle', [slider()], { value: 50, thumbAt: 0.5, sent: { volume: '50' } }),
    field('slider-starts-in-the-middle-of-its-limits', [slider({ min: '10', max: '30' })], {
      value: 20, thumbAt: 0.5,
    }),
    field('slider-starts-at-the-value', [slider({ value: '30' })], { value: 30, thumbAt: 0.3 }),
    field('slider-start-above-max', [slider({ value: '150' })], { value: 100, thumbAt: 1, sent: { volume: '100' } }),
    field('slider-start-below-min', [slider({ min: '10', max: '30', value: '-5' })], { value: 10, thumbAt: 0 }),
    field('slider-start-between-two-steps', [slider({ step: '10', value: '37' })], {
      value: 40, sent: { volume: '40' },
    }),
    field('slider-page-sets-outside-and-between', [
      slider({ step: '10' }), setNumber(150), read('value'), setNumber(-50), read('value'), setNumber(37),
    ], { readings: [{ value: 100 }, { value: 0 }], value: 40, events: [] }),
    field('slider-start-far-above-100', [
      slider({ value: '1700000000000', max: '2000000000000', min: '1000000000000' }),
    ], { value: 1700000000000, thumbAt: 0.7 }),
    field('slider-value-before-limits-in-one-turn', [
      bounded({ value: '10' }),
      together(setNumber(1700000000000), change({ max: '2000000000000' }), change({ min: '1000000000000' })),
    ], {
      value: 1700000000000, thumbAt: 0.7, limits: [{ min: '1000000000000', max: '2000000000000' }], events: [],
    }),
    field('slider-limits-before-value-in-one-turn', [
      bounded({ value: '10' }),
      together(change({ min: '1000000000000' }), change({ max: '2000000000000' }), setNumber(1700000000000)),
    ], {
      value: 1700000000000, thumbAt: 0.7, limits: [{ min: '1000000000000', max: '2000000000000' }], events: [],
    }),
    field('slider-lower-limits-and-value-in-one-turn', [
      slider({ min: '1000', max: '2000', value: '1500' }), read('value'),
      together(setNumber(5), change({ max: '10' }), change({ min: '0' })),
    ], { readings: [{ value: 1500 }], value: 5, thumbAt: 0.5, limits: [{ min: '0', max: '10' }], events: [] }),
    field('slider-step-and-value-in-one-turn', [
      slider({ step: '10', value: '20' }), read('value'), together(setNumber(25), change({ step: '5' })), read('value'),
      together(change({ step: '1' }), setNumber(27)),
    ], { readings: [{ value: 20 }, { value: 25 }], value: 27, events: [] }),

    field('slider-max-then-value-setting-in-one-turn', past(
      together(change({ max: '200' }), change({ value: '150' })),
    ), pastExpected),
    field('slider-value-setting-before-max-in-one-turn', past(
      together(change({ value: '150' }), change({ max: '200' })),
    ), pastExpected),
    field('slider-value-setting-in-a-later-turn', past(
      change({ max: '200' }), change({ value: '150' }),
    ), pastExpected),

    // SL-3: what the value means
    field('slider-words-function-that-throws', ...badWords('throws')),
    field('slider-words-function-that-gives-nothing', ...badWords('nothing')),
    field('slider-words-function-that-gives-no-text', ...badWords('number')),
    field('slider-words-from-a-function', [worded()], {
      value: 30, told: '30 percent', shownValue: '30 percent',
    }),
    field('slider-words-as-a-plain-text', [worded({}, { text: 'About a third' })], {
      told: 'About a third', shownValue: 'About a third',
    }),
    field('slider-words-hidden-from-sight', [
      worded(), read('told', 'shownValue'), change({ 'value-hidden': true }),
    ], { readings: [{ told: '30 percent', shownValue: '30 percent' }], told: '30 percent', shownValue: '' }),
    field('slider-number-without-words', [
      slider({ value: '30' }), read('told', 'shownValue'), focus, key('ArrowRight'),
    ], { readings: [{ told: '30', shownValue: '30' }], told: '31', shownValue: '31' }),
    field('slider-words-taken-away', [worded(), read('told', 'shownValue'), giveWords(null)], {
      readings: [{ told: '30 percent', shownValue: '30 percent' }], told: '30', shownValue: '30',
    }),
    field('slider-words-after-a-key', [worded(), read('told', 'shownValue'), focus, key('ArrowRight')], {
      readings: [{ told: '30 percent', shownValue: '30 percent' }], told: '31 percent', shownValue: '31 percent',
    }),
    field('slider-words-after-a-pull', [worded(), read('told'), focus, take, move(60), letGo], {
      readings: [{ told: '30 percent' }], value: 60, told: '60 percent', shownValue: '60 percent',
    }),
    field('slider-words-after-a-set', [worded(), read('told'), setNumber(70)], {
      readings: [{ told: '30 percent' }], value: 70, told: '70 percent', shownValue: '70 percent',
    }),
    field('slider-words-heard-with-a-key', [worded(), focus, key('ArrowRight')], { heard: [heard(31)] }),
    field('slider-words-heard-during-a-pull', [worded(), focus, take, move(40), move(50), letGo], {
      heard: [heard(40), heard(50)],
    }),
    field('slider-same-function-asked-anew', [
      worded({}, { made: { before: '', add: 0, after: ' percent', noted: true } }), read('told'),
      { do: 'setNote', text: ' of full' }, sameWords,
    ], {
      readings: [{ told: '30 percent' }], told: '30 percent of full', shownValue: '30 percent of full', value: 30,
      events: [],
    }),
    field('slider-another-plain-text', [
      worded({}, { text: 'About a third' }), read('told'), giveWords({ text: 'Nearly a third' }),
    ], {
      readings: [{ told: 'About a third' }], told: 'Nearly a third', shownValue: 'Nearly a third', value: 30,
      events: [],
    }),
    field('slider-function-gets-a-number', [
      worded({}, { made: { before: 'Seat ', add: 1, after: '' } }), read('told'), setNumber(40),
    ], { readings: [{ told: 'Seat 31' }], told: 'Seat 41', shownValue: 'Seat 41' }),
    field('slider-words-with-markup-stay-words', [worded({}, { made: { before: '<b>', add: 0, after: '</b>' } })], {
      told: '<b>30</b>', shownValue: '<b>30</b>',
    }),
    field('slider-seen-words-are-not-announced', [worded(), focus, key('ArrowRight'), setNumber(60)], {
      shownValue: '60 percent', announced: [],
    }),

    // SL-4: events
    field('slider-arrow-keys', [
      slider({ value: '30' }), focus, key('ArrowRight'), read('value'), key('ArrowUp'), read('value'), key('ArrowLeft'),
      read('value'), key('ArrowDown'),
    ], {
      readings: [{ value: 31 }, { value: 32 }, { value: 31 }], value: 30,
      events: ['input', 'change', 'input', 'change', 'input', 'change', 'input', 'change'],
    }),
    field('slider-pull', [
      slider({ value: '20' }), focus, take, move(30), move(40), move(60), read('value', 'events'), letGo,
    ], {
      readings: [{ value: 60, events: ['input', 'input', 'input'] }], value: 60, thumbAt: 0.6,
      events: ['input', 'input', 'input', 'change'],
    }),
    field('slider-key-at-the-upper-end', [
      slider({ value: '99' }), focus, key('ArrowRight'), read('value', 'events'), key('ArrowRight'), key('ArrowUp'),
    ], { readings: [{ value: 100, events: once }], value: 100, events: once }),
    field('slider-key-at-the-lower-end', [
      slider({ value: '1' }), focus, key('ArrowLeft'), read('value', 'events'), key('ArrowLeft'), key('ArrowDown'),
    ], { readings: [{ value: 0, events: once }], value: 0, events: once }),
    field('slider-script-sends-no-events', [
      worded(), setNumber(60), read('value'), change({ max: '50' }), read('value'), change({ min: '10' }),
      change({ step: '15' }), giveWords({ text: 'Half' }),
    ], {
      readings: [{ value: 60 }, { value: 50 }], value: 40, limits: [{ min: '10', max: '50' }], told: 'Half', events: [],
    }),

    // SL-5: limits that move
    field('slider-max-grows', [bounded({ value: '60' }), focus, change({ max: '200' })], {
      value: 60, thumbAt: 0.3, limits: [{ min: '0', max: '200' }], focused: 'field', events: [],
    }),
    field('slider-max-falls-below-the-value', [bounded({ value: '60' }), focus, change({ max: '40' })], {
      value: 40, thumbAt: 1, limits: [{ min: '0', max: '40' }], focused: 'field', events: [],
    }),
    field('slider-min-rises-above-the-value', [bounded({ value: '30' }), focus, change({ min: '70' })], {
      value: 70, thumbAt: 0, limits: [{ min: '70', max: '100' }], focused: 'field', events: [],
    }),
    field('slider-min-moves-by-half-a-step', [
      bounded({ step: '10', value: '30' }), focus, change({ min: '5' }),
    ], { value: 35, limits: [{ min: '5', max: '100' }], focused: 'field', events: [] }),
    field('slider-max-grows-during-a-pull', [
      bounded({ value: '20' }), focus, take, move(40), change({ max: '200' }), read('value'), move('start'), letGo,
    ], {
      readings: [{ value: 40 }], value: 0, events: ['input', 'input', 'change'], limits: [{ min: '0', max: '200' }],
      focused: 'field',
    }),
    field('slider-max-falls-during-a-pull', [
      bounded({ value: '20' }), focus, take, move(80), change({ max: '50' }), move('start'), letGo,
    ], {
      value: 0, events: ['input', 'input', 'change'], limits: [{ min: '0', max: '50' }], focused: 'field',
    }),

    field('slider-second-finger-during-a-pull', [
      bounded({ value: '20' }), focus, take, move(40), change({ max: '200' }), secondFinger, read('limits', 'value'),
      move(60), letGo,
    ], {
      readings: [{ limits: [{ min: '0', max: '100' }], value: 40 }], value: 60, events: ['input', 'input', 'change'],
      limits: [{ min: '0', max: '200' }], focused: 'field',
    }),

    // SL-6: right to left
    field('slider-right-to-left-starts-on-the-right', [
      slider({ value: '0' }, { direction: 'rtl' }), read('thumbAt'), setNumber(80),
    ], { readings: [{ thumbAt: 1 }], value: 80, thumbAt: 0.2 }),
    field('slider-right-to-left-up-and-down', [
      slider({ value: '30', step: '10' }, { direction: 'rtl' }), focus, key('ArrowUp'), read('value', 'thumbAt'),
      key('ArrowDown'), key('ArrowDown'),
    ], {
      readings: [{ value: 40, thumbAt: 0.6 }], value: 20, thumbAt: 0.8,
      events: ['input', 'change', 'input', 'change', 'input', 'change'],
    }),

    // SL-7: shared
    field('slider-thumb-large-enough', [slider()], { target: true }),
    field('slider-line-and-thumb-stand-out', [slider()], { standsOut: ['line', 'thumb'] }),
    field('slider-line-and-thumb-stand-out-on-a-dark-page', [slider({}, { scheme: 'dark' })], {
      standsOut: ['line', 'thumb'],
    }),
    field('slider-long-label-in-a-narrow-place', [slider({ label: long }, { room: 'narrow' })], {
      sideways: false, inPlace: true, name: long,
    }),
    field('slider-long-words-in-a-narrow-place', [
      slider({ value: '30' }, { room: 'narrow', valueText: { text: longWords } }),
    ], { sideways: false, inPlace: true, told: longWords, shownValue: longWords }),
    field('slider-long-label-and-words-in-a-narrow-place', [
      slider({ label: long, value: '30' }, { room: 'narrow', valueText: { text: longWords } }),
    ], { sideways: false, inPlace: true, name: long, shownValue: longWords }),

    // TA-1: the same field
    field('area-label-seen-and-pressed', [area(), { do: 'pressLabel' }], {
      inputType: 'textarea', name: 'Note', labelSeen: true, focused: 'field',
    }),
    field('area-label-hidden', [area({ 'label-hidden': true })], { name: 'Note', labelSeen: false }),
    field('area-label-missing', [bareArea({ name: 'note' })], { warned: true }),
    field('area-placeholder-is-no-label', [bareArea({ name: 'note', placeholder: 'Anything else' })], {
      warned: true, labelSeen: false,
    }),
    field('area-help-and-error-told', [area({ help: noteHelp, error: noteError })], {
      text: [noteHelp, noteError], seenBelow: [noteHelp], descriptionHas: [noteHelp, noteError], invalid: true,
    }),
    field('area-error-comes-while-in-field', [area(), focus, change({ error: noteError })], {
      announced: [{ words: noteError, politeness: 'polite' }], focused: 'field',
    }),
    field('area-error-taken-away', [
      area({ help: noteHelp, error: noteError }), read('invalid'), change({ error: null }),
    ], {
      readings: [{ invalid: true }], noText: [noteError], notSaid: [noteError], invalid: false, text: [noteHelp],
    }),
    field('area-required-not-wrong-at-start', [area({ required: true }), focus], {
      requiredTold: true, requiredSeen: true, invalid: false,
    }),
    field('area-required-wrong-after-leaving', [area({ required: true }), focus, read('invalid'), leave], {
      readings: [{ invalid: false }], invalid: true,
    }),
    field('area-required-filled-is-not-wrong', [area({ required: true }), focus, type('a'), leave], {
      value: 'a', invalid: false,
    }),
    field('area-checks-are-the-controls', [
      area({ required: true }), read('valid', 'checkPasses'), focus, type('a'),
    ], { readings: [{ valid: false, checkPasses: false }], valid: true, checkPasses: true }),
    field('area-sent-under-its-name', [area(), focus, type('a\nb'), leave], {
      sent: { note: 'a\nb' }, value: 'a\nb',
    }),
    field('area-disabled-later', [
      area({ value: 'one' }), focus, read('focused', 'sent'), leave, change({ disabled: true }), focus, type('x'),
    ], { readings: [{ focused: 'field', sent: { note: 'one' } }], sent: {}, focused: null, typed: 'one' }),
    field('area-value-set-by-the-page', [area(), set('one\ntwo')], {
      value: 'one\ntwo', typed: 'one\ntwo', events: [],
    }),
    field('area-typing-sends-events', [area(), focus, type('a\nb'), leave], {
      value: 'a\nb', events: ['input', 'input', 'input', 'change'],
    }),
    field('area-other-attributes-reach-the-control', [
      area({ placeholder: 'Anything else', maxlength: '200' }), change({ maxlength: '300' }),
    ], { onInput: { maxlength: '300', placeholder: 'Anything else' } }),
    field('area-type-changes-nothing', [area({ type: 'password' }), read('inputType'), change({ type: 'number' })], {
      readings: [{ inputType: 'textarea' }], inputType: 'textarea',
    }),
    field('area-attributes-change-while-typing', [
      area(), focus, type('one\ntwo'), { do: 'caret', at: 2 }, read('lines'),
      change({ label: 'Longer note' }), change({ rows: '5' }),
    ], {
      readings: [{ lines: 3 }], typed: 'one\ntwo', caret: 2, focused: 'field', name: 'Longer note', lines: 5,
    }),
    field('area-text-between-the-tags', [area({}, { between: 'Written by the page' })], {
      value: '', typed: '', warned: true,
    }),
    field('area-value-attribute-before-the-text-between-the-tags', [
      area({ value: 'one\ntwo' }, { between: 'Written by the page' }),
    ], { value: 'one\ntwo', typed: 'one\ntwo', warned: true }),
    field('area-focus-is-seen', [area(), focus], { focused: 'field', focusSeen: true }),

    // TA-2: height, in lines
    field('area-rows-without-text', [area({ rows: '5' })], { lines: 5, scrollsInside: false, warned: false }),
    field('area-three-lines-without-rows', [area()], { lines: 3, warned: false }),
    field('area-grows-to-max-rows', [
      area({ rows: '2', 'max-rows': '4' }), read('lines'), focus, type('a\nb'), read('lines'), type('\nc'),
      read('lines'), type('\nd'), read('lines', 'scrollsInside'), type('\ne'),
    ], {
      readings: [{ lines: 2 }, { lines: 2 }, { lines: 3 }, { lines: 4, scrollsInside: false }],
      lines: 4, scrollsInside: true,
    }),
    field('area-does-not-grow-without-max-rows', [area({ rows: '2' }), focus, type('a\nb\nc\nd')], {
      lines: 2, scrollsInside: true, typed: 'a\nb\nc\nd',
    }),
    field('area-grows-and-shrinks-with-the-page', [
      area({ rows: '2', 'max-rows': '8' }), set(rowsOfText(5)), read('lines'), set('a'),
    ], { readings: [{ lines: 5 }], lines: 2, value: 'a' }),
    field('area-max-rows-below-rows', [area({ rows: '4', 'max-rows': '2' }), set(rowsOfText(6))], {
      lines: 4, scrollsInside: true,
    }),
    field('area-rows-not-a-number', [area({ rows: 'many' })], { lines: 3, warned: true }),
    field('area-rows-below-one', [area({ rows: '0' })], { lines: 3, warned: true }),
    field('area-max-rows-not-a-number', [area({ rows: '2', 'max-rows': 'many' }), set(rowsOfText(5))], {
      lines: 2, scrollsInside: true, warned: true,
    }),
    field('area-max-rows-below-one', [area({ rows: '2', 'max-rows': '0' }), set(rowsOfText(5))], {
      lines: 2, scrollsInside: true, warned: true,
    }),
    field('area-long-line-wraps', [
      area({ rows: '2', 'max-rows': '8' }, { folds: 4 }), read('lines'), set(longLine),
    ], { readings: [{ lines: 2 }], lines: 4 }),
    field('area-width-changes', [
      area({ rows: '2', 'max-rows': '8', value: longLine }, { folds: 3 }), read('lines'), { do: 'width', folds: 5 },
      read('lines'), { do: 'width', folds: 3 },
    ], { readings: [{ lines: 3 }, { lines: 5 }], lines: 3 }),
    field('area-typeface-arrives', [
      area({ rows: '2', 'max-rows': '8', value: longLine }, { folds: 3 }), read('lines'),
      { do: 'typefaceArrives', folds: 5 },
    ], { readings: [{ lines: 3 }], lines: 5 }),
    field('area-long-placeholder-counts', [
      area({ rows: '2', 'max-rows': '8', placeholder: longLine }, { folds: 4 }), read('lines'), focus, type('a'),
    ], { readings: [{ lines: 4 }], lines: 2, typed: 'a' }),
    field('area-pulled-higher-not-wider', [area(), read('lines'), { do: 'stretch', lines: 7, wider: true }], {
      readings: [{ lines: 3 }], lines: 7, widthChanged: false, inPlace: true,
    }),
    field('area-pulled-height-stays', [
      area({ rows: '2', 'max-rows': '10', value: rowsOfText(4) }), { do: 'stretch', lines: 6 }, read('lines'),
      set(rowsOfText(9)), read('lines'), set('a'),
    ], { readings: [{ lines: 6 }, { lines: 6 }], lines: 6, value: 'a' }),

    field('area-width-in-a-table-cell', [area({}, { place: 'cell' }), focus, type(longLine)], {
      typed: longLine, widthChanged: false, asWideAsText: true,
    }),
    field('area-width-in-a-shared-row', [area({}, { place: 'row' }), focus, type(longLine)], {
      typed: longLine, widthChanged: false, asWideAsText: true,
    }),

    // TA-3: keys
    field('area-enter-makes-a-line', [area(), focus, type('a'), enterKey, type('b')], {
      typed: 'a\nb', value: 'a\nb', submits: 0, focused: 'field',
    }),
    field('area-enter-in-read-only-sends-nothing', [
      area({ readonly: true, value: 'a' }), focus, read('focused'), enterKey,
    ], { readings: [{ focused: 'field' }], submits: 0, typed: 'a' }),
    field('area-tab-leaves', [area({ value: 'a' }), focus, read('focused'), { do: 'key', key: 'Tab' }], {
      readings: [{ focused: 'field' }], focused: null, typed: 'a',
    }),

    // TA-4: lines in the value
    field('area-breaks-from-the-page', [area(), set('one\r\ntwo\rthree')], {
      value: 'one\ntwo\nthree', typed: 'one\ntwo\nthree',
    }),
    field('area-breaks-from-the-attribute', [area({ value: 'one\r\ntwo\rthree' })], {
      value: 'one\ntwo\nthree', typed: 'one\ntwo\nthree',
    }),
    field('area-breaks-from-a-paste', [area(), focus, { do: 'paste', text: 'one\r\ntwo\rthree' }], {
      value: 'one\ntwo\nthree', typed: 'one\ntwo\nthree', events: ['input'],
    }),
    field('area-blanks-and-empty-lines-stay', [area(), set('\n\n  one  \n\n')], {
      value: '\n\n  one  \n\n', sent: { note: '\n\n  one  \n\n' },
    }),
    field('area-typed-blanks-stay', [area(), focus, type('  one  \n'), leave], {
      value: '  one  \n', sent: { note: '  one  \n' },
    }),
    field('area-markup-stays-text', [area(), set('<b>one</b> &amp; two')], {
      value: '<b>one</b> &amp; two', typed: '<b>one</b> &amp; two',
    }),

    // TA-5: reading and copying
    field('area-read-only-sent-and-copied', [
      area({ readonly: true, value: 'one\ntwo' }), focus, type('x'), { do: 'copy' },
    ], { focused: 'field', typed: 'one\ntwo', sent: { note: 'one\ntwo' }, copied: 'one\ntwo' }),
    field('area-read-only-later', [area(), focus, type('a'), change({ readonly: true }), type('b')], {
      value: 'a', typed: 'a',
    }),
    field('area-read-only-scrolls-with-keys', [
      area({ readonly: true, rows: '2', value: rowsOfText(8) }), focus, read('scrolled'), { do: 'key', key: 'PageDown' },
    ], { readings: [{ scrolled: false }], scrolled: true, typed: rowsOfText(8) }),
    field('area-page-focuses-and-selects', [
      area({ value: 'one\ntwo' }), call('focus'), read('focused'), call('select'),
    ], { readings: [{ focused: 'field' }], selected: 'one\ntwo', pageSelection: [0, 7] }),
    field('area-page-sets-the-cursor', [
      area({ value: 'abcd' }), call('focus'), { do: 'setCaret', at: 2 }, read('caret', 'pageSelection'), type('X'),
    ], { readings: [{ caret: 2, pageSelection: [2, 2] }], typed: 'abXcd' }),
    field('area-page-reads-the-cursor', [area(), focus, type('abc'), { do: 'caret', at: 1 }], {
      caret: 1, pageSelection: [1, 1],
    }),

    // TA-6: shared
    field('area-long-word-wraps', [
      area({ rows: '2', 'max-rows': '10', value: longWord }, { room: 'narrow' }),
    ], { sideways: false, fieldSideways: false, inPlace: true, value: longWord }),

    // IN-5: a check by the page that isn't meant to be reported
    field('check-by-the-page-shows-nothing', [text({ required: true }), checkForm], {
      formChecks: [false], invalid: false, announced: [],
    }),
    field('select-check-by-the-page-shows-nothing', [select({ required: true, placeholder: pick }), checkForm], {
      formChecks: [false], invalid: false, noText: ['Choose one'], notSaid: ['Choose one'], announced: [], shown: pick,
    }),

    // IN-6, SE-4: the page's own listener sets the value back
    field('value-set-back-by-a-listener-of-the-page', [
      text({ value: 'ada' }, { setsBack: 'ada' }), focus, type('m'), read('value', 'typed'), change({ help }),
    ], {
      readings: [{ value: 'ada', typed: 'ada' }], value: 'ada', typed: 'ada', sent: { email: 'ada' }, events: ['input'],
      text: [help],
    }),
    field('select-value-set-back-by-a-listener-of-the-page', [
      select({ value: 'a' }, { own: fruit, setsBack: 'a' }), focus, choose('Banana'), read('value', 'shown'),
      change({ help }),
    ], {
      readings: [{ value: 'a', shown: 'Apple' }], value: 'a', shown: 'Apple', sent: { fruit: 'a' }, events: once,
      text: [help],
    }),
  ],
};
