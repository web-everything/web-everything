/**
 * Behavioral conformance vectors for the text field and the number field (IN-1 to IN-13). Steps and keys:
 * `input-family-harness-contract.md`.
 */
import type { ConformanceStep, ConformanceVectorSuite } from './schema.js';

const contract = '@webeverything/input-family';

type Attributes = Record<string, string | boolean | null>;

const text = (attributes: Attributes = {}): ConformanceStep => ({
  do: 'render', part: 'text-field', attributes: { label: 'Email', name: 'email', ...attributes },
});
const number = (attributes: Attributes = {}): ConformanceStep => ({
  do: 'render', part: 'number-field', attributes: { label: 'Seats', name: 'seats', ...attributes },
});
const bare = (attributes: Attributes): ConformanceStep => ({ do: 'render', part: 'text-field', attributes });
const focus: ConformanceStep = { do: 'focus' };
const leave: ConformanceStep = { do: 'leave' };
const scroll: ConformanceStep = { do: 'scroll' };
const type = (words: string): ConformanceStep => ({ do: 'type', text: words });
const press = (button: 'less' | 'more'): ConformanceStep => ({ do: 'press', button });
const key = (name: 'ArrowUp' | 'ArrowDown'): ConformanceStep => ({ do: 'key', key: name });
const change = (attributes: Attributes): ConformanceStep => ({ do: 'change', attributes });
const read = (...of: string[]): ConformanceStep => ({ do: 'read', of });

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
  ],
};
