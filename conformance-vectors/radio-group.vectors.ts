/**
 * Behavioral conformance vectors for the radio group (RG-1 to RG-7), with the rules of a field that it takes over
 * (IN-1 to IN-5, IN-7, IN-8, SE-1 to SE-5). Steps and keys: `radio-group-harness-contract.md`.
 */
import type { ConformanceStep, ConformanceVectorSuite } from './schema.js';

const contract = '@webeverything/radio-group';

type Attributes = Record<string, string | boolean | null>;
type Choice = {
  value: string; label: string; help?: string; group?: string; disabled?: boolean; selected?: boolean; hidden?: boolean;
};

const apple: Choice = { value: 'a', label: 'Apple' };
const banana: Choice = { value: 'b', label: 'Banana' };
const cherry: Choice = { value: 'c', label: 'Cherry' };
const fruit = [apple, banana, cherry];
const crisp = 'Crisp and sour';
const soft = 'Soft and sweet';
const helped: Choice[] = [{ ...apple, help: crisp }, { ...banana, help: soft }, cherry];
const lemon: Choice = { value: 'l', label: 'Lemon', group: 'Citrus' };
const lime: Choice = { value: 'm', label: 'Lime', group: 'Citrus', disabled: true };
const kiwi: Choice = { value: 'k', label: 'Kiwi' };
const fig: Choice = { value: 'f', label: 'Fig' };
const off = (choice: Choice): Choice => ({ ...choice, disabled: true });
const marked = (choice: Choice): Choice => ({ ...choice, selected: true });

/** The list as a driver returns it, for choices without a group. */
const listed = (...choices: Choice[]) => choices.map(({ label, value, disabled }) => ({ label, value, ...(disabled ? { off: true } : {}) }));

/** A radio group with the page's own options, unless the page properties say otherwise. */
const group = (attributes: Attributes = {}, page: Record<string, unknown> = { own: fruit }): ConformanceStep => ({
  do: 'render', part: 'radio-group', attributes: { label: 'Fruit', name: 'fruit', ...attributes }, ...page,
});
/** A second group after the first, with words of its own for its choices. */
const two = (attributes: Attributes, second: Attributes, page: Record<string, unknown> = {}): ConformanceStep => group(
  attributes, { own: fruit, second: { attributes: { label: 'Extra', name: 'fruit', ...second }, own: [kiwi, fig] }, ...page },
);

const focus: ConformanceStep = { do: 'focus' };
const leave: ConformanceStep = { do: 'leave' };
const tab: ConformanceStep = { do: 'tab' };
const shiftTab: ConformanceStep = { do: 'shiftTab' };
const pressLabel: ConformanceStep = { do: 'pressLabel' };
const send: ConformanceStep = { do: 'send' };
const checkForm: ConformanceStep = { do: 'checkForm' };
const reset: ConformanceStep = { do: 'reset' };
const mark: ConformanceStep = { do: 'mark' };
const key = (
  name: 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight' | 'Space' | 'Enter' | 'Tab' | 'ShiftTab',
): ConformanceStep => (
  { do: 'key', key: name });
const choose = (words: string, at?: 'help' | 'beside'): ConformanceStep => ({ do: 'choose', words, ...(at ? { at } : {}) });
const change = (attributes: Attributes): ConformanceStep => ({ do: 'change', attributes });
const read = (...of: string[]): ConformanceStep => ({ do: 'read', of });
const set = (value: string): ConformanceStep => ({ do: 'set', value });
const offer = (...options: Choice[]): ConformanceStep => ({ do: 'setOptions', options });
const together = (...steps: ConformanceStep[]): ConformanceStep => ({ do: 'together', steps });
const addOwn = (choice: Choice): ConformanceStep => ({ do: 'addOwn', choice });
const removeOwn = (words: string): ConformanceStep => ({ do: 'removeOwn', words });
const rewordOwn = (words: string, to: string): ConformanceStep => ({ do: 'rewordOwn', words, to });
const changeOwn = (words: string, to: { help?: string; disabled?: boolean }): ConformanceStep => (
  { do: 'changeOwn', words, ...to }
);
const rewriteOwn =(...choices: Choice[]): ConformanceStep => ({ do: 'rewriteOwn', choices });
const browserPutsBack = (value: string): ConformanceStep => ({ do: 'browserPutsBack', value });
const setThroughForm = (value: string): ConformanceStep => ({ do: 'setThroughForm', value });
const date: Choice = { value: 'd', label: 'Date' };
const unlisted: Choice = { value: 'n', label: 'None yet', hidden: true, selected: true };

const field = (id: string, steps: ConformanceStep[], expect: Record<string, unknown>) => {
  const deep = Object.keys(expect).filter((k) => typeof expect[k] === 'object' && expect[k] !== null);
  return {
    id: `radio-group/field/${id}`,
    contract,
    steps,
    expect: { ...expect, matchers: Object.fromEntries(deep.map((k) => [k, 'deep-equal' as const])) },
    observeVia: Object.keys(expect),
  };
};

const help = 'We pack it the same day';
const error = 'That one is sold out';
const missing = 'Choose one';
const once = ['input', 'change'];
const longWord = 'Pneumonoultramicroscopicsilicovolcanoconiosisandthensomemorelettersthatneverbreakanywhere';
/** What a group shows when the choice of those words is on, or none is. */
const chosen = (value: string | null, ...words: string[]) => ({ value, on: words, seenOn: words });

export const radioGroupSuite: ConformanceVectorSuite = {
  standard: 'radio-group',
  contract,
  vectors: [
    // RG-1: a field with several controls
    field('label-names-the-group', [group()], {
      groupTold: true, name: 'Fruit', labelSeen: true, choiceNames: ['Apple', 'Banana', 'Cherry'], warned: false,
    }),
    field('label-pressed', [group(), pressLabel], { focused: 'Apple', value: null, events: [] }),
    field('label-hidden', [group({ 'label-hidden': true })], { name: 'Fruit', labelSeen: false, warned: false }),
    field('label-missing', [{ do: 'render', part: 'radio-group', attributes: { name: 'fruit' }, own: fruit }], {
      warned: true,
    }),
    field('help-and-error-told', [group({ help, error })], {
      text: [help, error], seenBelow: [help], descriptionHas: [help, error], invalid: true, toldOnChoices: [],
    }),
    field('error-comes-while-in-group', [group({ help }), focus, change({ error }), change({ help: 'Order by noon' })], {
      announced: [{ words: error, politeness: 'polite' }], focused: 'Apple', text: ['Order by noon', error],
    }),
    field('error-taken-away', [group({ help, error }), read('invalid'), change({ error: null })], {
      readings: [{ invalid: true }], noText: [error], notSaid: [error], invalid: false, text: [help],
    }),
    field('required-not-wrong-at-start', [group({ required: true }), focus], {
      requiredTold: true, requiredSeen: true, invalid: false, toldOnChoices: [],
    }),
    field('required-wrong-after-leaving', [group({ required: true }), focus, read('invalid'), leave], {
      readings: [{ invalid: false }], invalid: true, text: [missing], descriptionHas: [missing], toldOnChoices: [],
    }),
    field('required-wrong-after-sending', [group({ required: true }), send], {
      invalid: true, text: [missing], sent: {},
    }),
    field('required-filled-in', [group({ required: true }), send, read('invalid'), choose('Banana')], {
      readings: [{ invalid: true }], invalid: false, noText: [missing], value: 'b',
    }),
    field('required-words-in-german', [group({ required: true }, { own: fruit, lang: 'de' }), send], {
      invalid: true, noText: [missing],
    }),
    field('required-with-nothing-on-fails-the-check', [group({ required: true })], {
      valid: false, checkPasses: false,
    }),
    field('required-with-a-choice-passes-the-check', [
      group({ required: true }), read('valid', 'checkPasses'), choose('Banana'),
    ], { readings: [{ valid: false, checkPasses: false }], valid: true, checkPasses: true }),
    field('reset-takes-the-choice-and-fails-the-check-again', [
      group({ required: true }), choose('Banana'), read('valid', 'checkPasses'), reset,
    ], { readings: [{ valid: true, checkPasses: true }], value: null, valid: false, checkPasses: false }),
    field('required-form-is-not-sent-until-chosen', [
      group({ required: true }), send, read('submits'), choose('Banana'), send,
    ], { readings: [{ submits: false }], submits: true }),
    field('not-required-with-nothing-on-passes-the-check', [group(), send], {
      valid: true, checkPasses: true, submits: true,
    }),
    field('disabled-later', [
      group({ value: 'b' }), focus, read('focused', 'sent'), leave, change({ disabled: true }), tab, read('focused'), choose('Cherry'),
    ], {
      readings: [{ focused: 'Banana', sent: { fruit: 'b' } }, { focused: 'after' }], sent: {}, value: 'b', events: [],
    }),
    field('read-only-warns', [group(), read('warned', 'value'), change({ readonly: true }), choose('Banana')], {
      readings: [{ warned: false, value: null }], warned: true, value: 'b',
    }),
    field('chosen-and-sent', [group(), choose('Banana'), leave], { ...chosen('b', 'Banana'), sent: { fruit: 'b' } }),
    field('words-change-while-in-group', [
      group({ help }), focus, key('ArrowDown'), change({ label: 'Snack' }), change({ error }), change({ help: 'Pick fast' }),
    ], { value: 'b', focused: 'Banana', name: 'Snack', text: ['Snack', error, 'Pick fast'], events: once }),
    field('focus-goes-to-the-one-that-is-on', [group({ value: 'b' }), focus], { focused: 'Banana', events: [] }),
    field('focus-goes-to-the-first-that-is-not-off', [group({}, { own: [off(apple), banana, cherry] }), focus], {
      focused: 'Banana', value: null,
    }),

    // RG-2: the choices
    field('own-options-with-a-group', [group({}, { own: [apple, lemon, lime] }), choose('Lemon'), choose('Lime')], {
      list: [...listed(apple), { group: 'Citrus', choices: listed(lemon, lime) }], value: 'l', events: once,
    }),
    field('options-from-the-property', [group({}, { options: [apple, lemon, lime] })], {
      list: [...listed(apple), { group: 'Citrus', choices: listed(lemon, lime) }], value: null,
    }),
    field('property-wins-over-own-options', [group({}, { own: fruit, options: [kiwi, fig] })], {
      list: listed(kiwi, fig), stray: [],
    }),
    field('own-options-stay-unseen-and-untold', [group()], {
      stray: [], ownKept: ['Apple', 'Banana', 'Cherry'], list: listed(apple, banana, cherry),
    }),
    field('own-options-before-the-script', [
      group({}, { own: fruit, script: 'not run' }), read('stray', 'list'), { do: 'run' },
    ], { readings: [{ stray: [], list: [] }], stray: [], list: listed(apple, banana, cherry) }),
    field('help-of-an-own-option', [group({}, { own: helped })], {
      helpUnder: { Apple: crisp, Banana: soft }, helpTold: { Apple: crisp, Banana: soft },
      choiceNames: ['Apple', 'Banana', 'Cherry'],
    }),
    field('help-of-a-choice-of-the-property', [group({}, { options: helped })], {
      helpUnder: { Apple: crisp, Banana: soft }, helpTold: { Apple: crisp, Banana: soft },
      choiceNames: ['Apple', 'Banana', 'Cherry'],
    }),
    field('markup-in-a-label-stays-words', [group({}, { options: [{ value: 'x', label: '<b>Bold</b>', help: soft }] })], {
      choiceNames: ['<b>Bold</b>'], helpUnder: { '<b>Bold</b>': soft },
    }),
    field('markup-in-a-help-stays-words', [group({}, { options: [{ ...apple, help: '<i>Slanted</i>' }] })], {
      choiceNames: ['Apple'], helpUnder: { Apple: '<i>Slanted</i>' }, helpTold: { Apple: '<i>Slanted</i>' },
    }),
    field('two-choices-with-one-value', [
      group({}, { options: [apple, { value: 'a', label: 'Apricot' }, banana] }), set('b'), set('a'),
    ], { warned: true, ...chosen('a', 'Apple') }),
    field('group-in-two-pieces', [group({}, { options: [lemon, banana, { value: 'o', label: 'Orange', group: 'Citrus' }] })], {
      list: [{ group: 'Citrus', choices: listed(lemon, { value: 'o', label: 'Orange' }) }, ...listed(banana)],
    }),
    field('own-option-added', [group(), read('list'), addOwn({ value: 'd', label: 'Date', help: soft })], {
      readings: [{ list: listed(apple, banana, cherry) }],
      list: listed(apple, banana, cherry, { value: 'd', label: 'Date' }), helpUnder: { Date: soft }, stray: [],
    }),
    field('own-option-removed', [group(), read('list'), removeOwn('Cherry')], {
      readings: [{ list: listed(apple, banana, cherry) }], list: listed(apple, banana), events: [],
    }),
    field('own-option-reworded', [group({ value: 'a' }), mark, rewordOwn('Apple', 'Green apple')], {
      list: listed({ value: 'a', label: 'Green apple' }, banana, cherry), ...chosen('a', 'Green apple'),
      stillThere: ['Banana', 'Cherry'], events: [], stray: [],
    }),

    field('own-content-written-anew', [
      group(), choose('Banana'), read('value'), rewriteOwn(date, banana, apple), read('value', 'on', 'list', 'stray'),
      choose('Date'),
    ], {
      readings: [{ value: 'b' }, { value: 'b', on: ['Banana'], list: listed(date, banana, apple), stray: [] }],
      ...chosen('d', 'Date'), sent: { fruit: 'd' }, events: [...once, ...once],
    }),
    field('own-content-written-anew-without-the-choice', [
      group({ value: 'c' }), choose('Banana'), read('value'), rewriteOwn(apple, cherry, date),
      read('value', 'on', 'list', 'stray'), choose('Date'),
    ], {
      readings: [{ value: 'b' }, { value: 'c', on: ['Cherry'], list: listed(apple, cherry, date), stray: [] }],
      ...chosen('d', 'Date'), sent: { fruit: 'd' }, events: [...once, ...once],
    }),
    field('hidden-option-is-the-start', [
      group({}, { own: [apple, unlisted, banana] }), read('value', 'on', 'seenOn', 'sent', 'list'), choose('None yet'),
      choose('Banana'),
    ], {
      readings: [{ value: 'n', on: [], seenOn: [], sent: { fruit: 'n' }, list: listed(apple, banana) }],
      ...chosen('b', 'Banana'), list: listed(apple, banana), events: once,
    }),

    // RG-3: the start
    field('start-with-the-options-set-first', [group({ value: 'b' }, { options: fruit, optionsFirst: true })], {
      ...chosen('b', 'Banana'), sent: { fruit: 'b' },
    }),
    field('start-with-settings-in-one-turn', [
      group({}, {}), read('value'), together(offer(...fruit), change({ value: 'b' })),
    ], {
      readings: [{ value: null }], ...chosen('b', 'Banana'), sent: { fruit: 'b' }, list: listed(apple, banana, cherry),
    }),
    field('reset-and-read-in-one-turn', [
      group({ value: 'b' }), choose('Cherry'), read('value', 'sent'), together(reset, read('value', 'sent')),
    ], {
      readings: [{ value: 'c', sent: { fruit: 'c' } }, { value: 'b', sent: { fruit: 'b' } }],
      ...chosen('b', 'Banana'), events: once,
    }),
    field('nothing-on-at-the-start', [group()], { ...chosen(null), sent: {}, warned: false }),
    field('nothing-on-when-choices-come', [group({}, {}), read('value', 'sent'), offer(apple, banana)], {
      readings: [{ value: null, sent: {} }], ...chosen(null), sent: {},
    }),
    field('starts-at-the-value-attribute', [group({ value: 'b' })], { ...chosen('b', 'Banana'), sent: { fruit: 'b' } }),
    field('starts-at-the-selected-option', [group({}, { own: [apple, banana, marked(cherry)] })], {
      ...chosen('c', 'Cherry'), sent: { fruit: 'c' },
    }),
    field('starts-at-the-last-selected', [group({}, { own: [apple, marked(banana), marked(cherry)] })], {
      ...chosen('c', 'Cherry'),
    }),
    field('value-attribute-before-selected', [group({ value: 'b' }, { own: [apple, banana, marked(cherry)] })], {
      ...chosen('b', 'Banana'),
    }),
    field('empty-value-with-its-choice', [group({ value: '' }, { own: [apple, { value: '', label: 'Any' }] })], {
      ...chosen('', 'Any'), sent: { fruit: '' }, warned: false,
    }),
    field('empty-value-without-its-choice', [group({ value: '' })], { ...chosen(null), sent: {}, warned: true }),
    field('reset-goes-back-to-the-value', [group({ value: 'b' }), choose('Cherry'), read('value'), reset], {
      readings: [{ value: 'c' }], ...chosen('b', 'Banana'), sent: { fruit: 'b' }, events: once,
    }),
    field('reset-goes-back-to-the-selected-option', [
      group({}, { own: [apple, marked(banana), cherry] }), choose('Cherry'), read('value'), reset,
    ], { readings: [{ value: 'c' }], ...chosen('b', 'Banana'), events: once }),
    field('reset-goes-back-to-nothing', [group(), choose('Cherry'), read('value'), reset], {
      readings: [{ value: 'c' }], ...chosen(null), sent: {}, events: once,
    }),

    // RG-4: values that aren't there, choices set anew
    field('value-set-by-the-page', [group(), set('b')], {
      ...chosen('b', 'Banana'), sent: { fruit: 'b' }, events: [], warned: false,
    }),
    field('value-that-no-choice-has', [group({ value: 'a' }), read('value', 'warned'), set('z')], {
      readings: [{ value: 'a', warned: false }], ...chosen(null), sent: {}, warned: true,
    }),
    field('value-before-choices-in-one-turn', [
      group({}, { options: [apple, banana] }), together(set('c'), offer(apple, banana, cherry)),
    ], { ...chosen('c', 'Cherry'), warned: false }),
    field('choices-before-value-in-one-turn', [
      group({ value: 'a' }, { options: [apple, banana] }), together(offer(banana, cherry), set('c')),
    ], { ...chosen('c', 'Cherry'), warned: false }),
    field('start-waits-for-its-choice', [group({ value: 'b' }, {}), read('value', 'warned'), offer(apple, banana)], {
      readings: [{ value: null, warned: false }], ...chosen('b', 'Banana'), warned: false, events: [],
    }),
    field('choices-come-and-none-fits', [group({ value: 'z' }, {}), read('warned'), offer(apple, banana)], {
      readings: [{ warned: false }], value: null, warned: true,
    }),
    field('wanted-value-comes-later', [
      group({}, { options: [apple, banana] }), set('c'), read('value', 'warned'), offer(apple, banana, cherry),
    ], { readings: [{ value: null, warned: true }], ...chosen('c', 'Cherry'), events: [] }),
    field('reader-chose-meanwhile', [
      group({}, { options: [apple, banana] }), set('c'), choose('Banana'), offer(apple, banana, cherry),
    ], { ...chosen('b', 'Banana'), list: listed(apple, banana, cherry) }),
    field('page-set-another-meanwhile', [
      group({}, { options: [apple, banana] }), set('c'), set('b'), offer(apple, banana, cherry),
    ], { ...chosen('b', 'Banana'), list: listed(apple, banana, cherry) }),
    field('same-value-with-new-words', [
      group({}, { options: fruit }), focus, key('ArrowDown'), offer(apple, { value: 'b', label: 'Bananas' }, cherry),
    ], { ...chosen('b', 'Bananas'), events: once, focused: 'Bananas' }),
    field('reader-choice-gone-to-the-start', [
      group({ value: 'c' }, { options: fruit }), focus, key('ArrowUp'), read('value'), offer(apple, cherry),
    ], { readings: [{ value: 'b' }], ...chosen('c', 'Cherry'), events: once, focused: 'Cherry' }),
    field('reader-choice-gone-to-nothing', [
      group({}, { options: fruit }), focus, key('ArrowDown'), read('value'), offer(apple, cherry),
    ], { readings: [{ value: 'b' }], ...chosen(null), events: once, focused: 'Apple' }),
    field('page-value-gone', [
      group({ value: 'c' }, { options: fruit }), set('b'), focus, read('value'), offer(apple, cherry),
    ], { readings: [{ value: 'b' }], ...chosen(null), warned: true, events: [], focused: 'Apple' }),
    field('page-value-comes-back', [
      group({}, { options: fruit }), set('b'), offer(apple, cherry), read('value'), offer(apple, banana, cherry),
    ], { readings: [{ value: null }], ...chosen('b', 'Banana'), events: [] }),
    field('same-choices-touch-nothing', [
      group({}, { options: fruit }), focus, key('ArrowDown'), mark, offer(apple, banana, cherry),
    ], { stillThere: ['Apple', 'Banana', 'Cherry'], value: 'b', events: once, focused: 'Banana' }),
    field('one-of-three-changed', [
      group({}, { options: fruit }), mark, offer(apple, { value: 'b', label: 'Bananas' }, cherry),
    ], { stillThere: ['Apple', 'Cherry'], list: listed(apple, { value: 'b', label: 'Bananas' }, cherry) }),
    field('choice-added-in-front', [
      group({}, { options: fruit }), focus, key('ArrowDown'), mark, offer({ value: 'd', label: 'Date' }, ...fruit),
    ], { stillThere: ['Apple', 'Banana', 'Cherry'], value: 'b', focused: 'Banana' }),

    field('browser-puts-back', [
      group({ value: 'a' }, { options: fruit }), browserPutsBack('c'), change({ help }), read('value', 'on', 'sent'),
      offer(...fruit, date), read('value', 'on'), offer(apple, banana),
    ], {
      readings: [{ value: 'c', on: ['Cherry'], sent: { fruit: 'c' } }, { value: 'c', on: ['Cherry'] }],
      ...chosen('a', 'Apple'), warned: false,
    }),
    field('value-set-through-the-form', [
      group({ value: 'a' }), setThroughForm('b'), read('value', 'on'), change({ help }),
    ], {
      readings: [{ value: 'b', on: ['Banana'] }], ...chosen('b', 'Banana'), sent: { fruit: 'b' }, events: [],
    }),

    // RG-5: keys
    field('tab-goes-to-the-one-that-is-on', [group({ value: 'b' }), tab], { focused: 'Banana', events: [] }),
    field('tab-goes-to-the-first-when-none-is-on', [group(), tab], { focused: 'Apple', ...chosen(null), events: [] }),
    field('tab-passes-a-first-choice-that-is-off', [group({}, { own: [off(apple), banana, cherry] }), tab], {
      focused: 'Banana', value: null,
    }),
    field('shift-tab-goes-to-the-one-that-is-on', [group({ value: 'b' }), shiftTab], { focused: 'Banana' }),
    field('tab-leaves', [group({ value: 'b' }), tab, read('focused'), key('Tab')], {
      readings: [{ focused: 'Banana' }], focused: 'after',
    }),
    field('tab-leaves-when-none-is-on', [group(), tab, read('focused'), key('Tab')], {
      readings: [{ focused: 'Apple' }], focused: 'after', value: null,
    }),
    field('shift-tab-leaves', [group({ value: 'b' }), tab, read('focused'), key('ShiftTab')], {
      readings: [{ focused: 'Banana' }], focused: 'before',
    }),
    field('arrow-down-goes-on', [group({ value: 'a' }), tab, key('ArrowDown')], { focused: 'Banana', ...chosen('b', 'Banana') }),
    field('arrow-right-goes-on', [group({ value: 'a' }), tab, key('ArrowRight')], { focused: 'Banana', value: 'b' }),
    field('arrow-up-goes-back', [group({ value: 'b' }), tab, key('ArrowUp')], { focused: 'Apple', value: 'a' }),
    field('arrow-left-goes-back', [group({ value: 'b' }), tab, key('ArrowLeft')], { focused: 'Apple', value: 'a' }),
    field('arrow-goes-over-the-last', [group({ value: 'c' }), tab, key('ArrowDown')], { focused: 'Apple', value: 'a' }),
    field('arrow-goes-over-the-first', [group({ value: 'a' }), tab, key('ArrowUp')], { focused: 'Cherry', value: 'c' }),
    field('arrow-passes-a-choice-that-is-off', [group({ value: 'a' }, { own: [apple, off(banana), cherry] }), tab, key('ArrowDown')], {
      focused: 'Cherry', value: 'c',
    }),
    field('arrow-back-passes-a-choice-that-is-off', [
      group({ value: 'c' }, { own: [apple, off(banana), cherry] }), tab, key('ArrowUp'),
    ], { focused: 'Apple', value: 'a' }),
    field('arrow-over-the-end-passes-a-choice-that-is-off', [
      group({ value: 'c' }, { own: [off(apple), banana, cherry] }), tab, key('ArrowDown'),
    ], { focused: 'Banana', value: 'b' }),
    field('arrow-from-none-chooses-the-next', [group(), tab, key('ArrowDown')], {
      focused: 'Banana', ...chosen('b', 'Banana'), events: once,
    }),
    field('space-chooses', [group(), tab, key('Space')], { ...chosen('a', 'Apple'), events: once }),
    field('space-on-the-one-that-is-on', [group({ value: 'a' }), tab, key('Space')], { ...chosen('a', 'Apple'), events: [] }),

    // RG-6: events
    field('each-press-sends-input-and-change', [group(), choose('Banana'), choose('Cherry')], {
      value: 'c', events: [...once, ...once],
    }),
    field('each-arrow-key-sends-input-and-change', [group({ value: 'a' }), tab, key('ArrowDown'), key('ArrowDown')], {
      value: 'c', events: [...once, ...once],
    }),
    field('a-press-on-the-one-that-is-on-sends-none', [
      group(), choose('Banana'), read('value', 'events'), choose('Banana'),
    ], { readings: [{ value: 'b', events: once }], ...chosen('b', 'Banana'), events: once }),
    field('script-sends-no-events', [
      group({ value: 'a' }, { options: fruit }), set('b'), read('value'), offer(apple, cherry), set('c'), reset,
    ], { readings: [{ value: 'b' }], value: 'a', events: [] }),

    // RG-5: Enter
    field('enter-sends-with-a-required-choice-on', [group({ required: true, value: 'b' }), tab, key('Enter')], {
      submits: true, sent: { fruit: 'b' }, ...chosen('b', 'Banana'), events: [], focused: 'Banana',
    }),
    field('enter-sends-with-nothing-on-and-nothing-required', [group(), tab, key('Enter')], {
      submits: true, sent: {}, ...chosen(null), events: [], focused: 'Apple',
    }),
    field('enter-does-not-send-a-required-group-with-nothing-on', [group({ required: true }), tab, key('Enter')], {
      submits: false, invalid: true, text: [missing], ...chosen(null), events: [], focused: 'Apple',
    }),
    field('tab-stops-when-a-hidden-option-is-the-start', [group({}, { own: [unlisted, off(apple), banana] }), tab], {
      focused: 'Banana', value: 'n', on: [], events: [],
    }),

    // RG-1: read-only takes nothing from required; a check by the page; the page's own listener
    field('required-with-read-only-is-not-sent', [group({ required: true, readonly: true }), send], {
      submits: false, warned: true, value: null, valid: false, checkPasses: false, invalid: true,
    }),
    field('check-by-the-page-shows-nothing', [group({ required: true }), checkForm], {
      formChecks: [false], invalid: false, noText: [missing], notSaid: [missing], announced: [],
    }),
    field('value-set-back-by-a-listener-of-the-page', [
      group({ value: 'a' }, { own: fruit, setsBack: 'a' }), choose('Banana'), read('value', 'on'), change({ help }),
    ], {
      readings: [{ value: 'a', on: ['Apple'] }], ...chosen('a', 'Apple'), sent: { fruit: 'a' }, events: once,
      text: [help],
    }),

    // RG-7: look, and two groups
    field('one-under-the-other', [group()], { stacked: true }),
    field('pressed-beside-the-words', [group({ value: 'a' }), choose('Banana', 'beside')], {
      ...chosen('b', 'Banana'), events: once,
    }),
    field('pressed-on-the-help', [group({ value: 'a' }, { own: helped }), choose('Banana', 'help')], {
      ...chosen('b', 'Banana'), events: once,
    }),
    field('a-row-that-is-off-takes-no-press', [
      group({ value: 'a' }, { own: [apple, off(banana), cherry] }), choose('Banana', 'beside'),
    ], { value: 'a', events: [] }),
    field('large-enough-to-press', [group({}, { own: helped })], { smallTargets: [] }),
    field('chosen-is-not-told-by-colour-alone', [group({ value: 'b' })], { seenOn: ['Banana'], moreThanColour: true }),
    field('two-groups-with-one-name-outside-a-form', [
      two({}, {}, { forms: 'none' }), choose('Apple'), choose('Fig'),
    ], { values: ['a', 'f'], on: ['Apple', 'Fig'], seenOn: ['Apple', 'Fig'], warned: false }),
    field('two-groups-keep-their-start-outside-a-form', [two({ value: 'a' }, { value: 'f' }, { forms: 'none' })], {
      values: ['a', 'f'], on: ['Apple', 'Fig'],
    }),
    field('two-groups-with-one-name-in-two-forms', [
      two({}, {}, { forms: 'two' }), choose('Apple'), choose('Fig'),
    ], { values: ['a', 'f'], sent: [{ fruit: 'a' }, { fruit: 'f' }], warned: false }),
    field('two-groups-with-two-names-in-one-form', [two({}, { name: 'extra' }), choose('Apple'), choose('Fig')], {
      values: ['a', 'f'], sent: { fruit: 'a', extra: 'f' }, warned: false,
    }),
    field('two-groups-with-one-name-in-one-form', [two({}, {})], { warned: true }),
    field('arrows-stay-in-their-group', [
      two({ value: 'c' }, { value: 'f' }, { forms: 'none' }), tab, key('ArrowDown'),
    ], { focused: 'Apple', values: ['a', 'f'] }),
    field('each-group-has-its-own-stop', [
      two({ value: 'b' }, { value: 'f' }, { forms: 'none' }), tab, read('focused'), key('Tab'),
    ], { readings: [{ focused: 'Banana' }], focused: 'Fig' }),
    field('a-long-word-in-a-choice', [group({}, { options: [{ value: 'x', label: longWord }, apple], room: 'narrow' })], {
      sideways: false, inPlace: true, cutOff: [], choiceNames: [longWord, 'Apple'],
    }),
    field('a-long-word-in-a-help', [group({}, { options: [{ ...apple, help: longWord }], room: 'narrow' })], {
      sideways: false, inPlace: true, cutOff: [], helpUnder: { Apple: longWord },
    }),
    field('a-long-word-in-the-label', [group({ label: longWord }, { own: fruit, room: 'narrow' })], {
      sideways: false, inPlace: true, cutOff: [], name: longWord,
    }),
    field('a-long-word-in-the-help-of-the-group', [group({ help: longWord }, { own: fruit, room: 'narrow' })], {
      sideways: false, inPlace: true, cutOff: [], text: [longWord],
    }),
    field('a-long-word-in-the-error', [group({ error: longWord }, { own: fruit, room: 'narrow' })], {
      sideways: false, inPlace: true, cutOff: [], text: [longWord],
    }),

    // Branches: given text stays text, what is taken away or comes again, and what is followed after a change
    field('markup-in-the-words-of-the-group-stays-words', [
      group({ label: '<b>Fruit</b>', help: '<i>Daily</i>', error: '<u>Sold</u>' }),
    ], { name: '<b>Fruit</b>', text: ['<b>Fruit</b>', '<i>Daily</i>', '<u>Sold</u>'] }),
    field('markup-in-the-words-of-a-group-of-choices-stays-words', [
      group({}, { options: [{ ...lemon, group: '<b>Citrus</b>' }] }),
    ], { list: [{ group: '<b>Citrus</b>', choices: listed(lemon) }] }),
    field('error-comes-again', [
      group(), focus, change({ error }), change({ error: null }), change({ error }),
    ], {
      announced: [{ words: error, politeness: 'polite' }, { words: error, politeness: 'polite' }], focused: 'Apple',
    }),
    field('required-taken-away', [
      group({ required: true }), send, read('invalid', 'submits'), change({ required: null }), send,
    ], {
      readings: [{ invalid: true, submits: false }], submits: true, invalid: false, noText: [missing],
      requiredTold: false, requiredSeen: false,
    }),
    field('disabled-taken-away', [
      group({ disabled: true }), read('sent'), change({ disabled: null }), choose('Banana'),
    ], { readings: [{ sent: {} }], ...chosen('b', 'Banana'), sent: { fruit: 'b' }, events: once }),
    field('the-reported-check', [group({ required: true }), read('reportPasses'), choose('Banana')], {
      readings: [{ reportPasses: false }], reportPasses: true,
    }),
    field('hidden-option-that-is-not-the-start', [
      group({}, { own: [apple, { value: 'h', label: 'Hazel', hidden: true }, banana] }),
    ], { list: listed(apple, banana), ...chosen(null) }),
    field('own-option-changed-in-place', [
      group(), read('list'), changeOwn('Banana', { help: soft, disabled: true }),
    ], {
      readings: [{ list: listed(apple, banana, cherry) }], list: listed(apple, off(banana), cherry),
      helpUnder: { Banana: soft }, helpTold: { Banana: soft },
    }),
    field('reader-chose-while-the-start-waited', [
      group({ value: 'c' }, { options: [apple, banana] }), choose('Banana'), offer(apple, banana, cherry),
    ], { ...chosen('b', 'Banana'), list: listed(apple, banana, cherry), events: once }),
    field('tab-goes-to-the-one-the-page-set', [group(), set('c'), tab], { focused: 'Cherry', events: [] }),
  ],
};
