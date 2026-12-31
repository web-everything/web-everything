/**
 * Behavioral conformance vectors for the field with suggestions (AC-1 to AC-9), with the rules that it takes over
 * (IN-1 to IN-8, PP-3 to PP-5). Steps and keys: `autocomplete-harness-contract.md`.
 */
import type { ConformanceStep, ConformanceVectorSuite } from './schema.js';

const contract = '@webeverything/autocomplete';

type Attributes = Record<string, string | boolean | null>;
type Suggestion = { id: string; label: string; note?: string; group?: string; disabled?: boolean };
type Name = 'ArrowDown' | 'ArrowUp' | 'ArrowLeft' | 'ArrowRight' | 'Home' | 'End' | 'Enter' | 'Escape' | 'Tab' | 'Backspace';

const paris: Suggestion = { id: 'p', label: 'Paris' };
const parma: Suggestion = { id: 'm', label: 'Parma' };
const porto: Suggestion = { id: 'o', label: 'Porto' };
const cities = [paris, parma, porto];
const off = (one: Suggestion): Suggestion => ({ ...one, disabled: true });
const many = ['Aix', 'Bari', 'Cork', 'Dijon', 'Essen', 'Faro', 'Genoa', 'Hull'].map((label) => ({ id: label, label }));
const french: Suggestion = { ...paris, note: 'Capital of France', group: 'France' };
const lyon: Suggestion = { id: 'l', label: 'Lyon', group: 'France' };
const rome: Suggestion = { id: 'r', label: 'Rome', group: 'Italy' };

/** The list as a driver returns it, for suggestions without a group. */
const listed = (...all: Suggestion[]) => all.map(({ label, note, disabled }) => (
  { label, ...(note !== undefined ? { note } : {}), ...(disabled ? { off: true } : {}) }));

/** A field with the three cities, unless the page properties say otherwise. */
const field_ = (attributes: Attributes = {}, page: Record<string, unknown> = {}): ConformanceStep => ({
  do: 'render', part: 'autocomplete', attributes: { label: 'City', name: 'city', ...attributes }, suggestions: cities, ...page,
});
const bare = (attributes: Attributes = {}) => field_(attributes, { suggestions: [] });
const long_ = (attributes: Attributes = {}, page: Record<string, unknown> = {}) => (
  field_(attributes, { suggestions: many, room: 3, ...page }));
const firstMarked = (attributes: Attributes = {}, page: Record<string, unknown> = {}) => (
  field_({ 'mark-first': true, ...attributes }, page));

const tab: ConformanceStep = { do: 'tab' };
const leave: ConformanceStep = { do: 'leave' };
const focus: ConformanceStep = { do: 'focus' };
const pressLabel: ConformanceStep = { do: 'pressLabel' };
const pause: ConformanceStep = { do: 'pause' };
const key = (name: Name): ConformanceStep => ({ do: 'key', key: name });
const down = key('ArrowDown');
const up = key('ArrowUp');
const enter = key('Enter');
const escape = key('Escape');
const type = (words: string): ConformanceStep => ({ do: 'type', words });
const compose = (words: string): ConformanceStep => ({ do: 'compose', words });
const offer = (...suggestions: Suggestion[]): ConformanceStep => ({ do: 'offer', suggestions });
const offerAgain: ConformanceStep = { do: 'offerAgain' };
const set = (value: string): ConformanceStep => ({ do: 'set', value });
const change = (attributes: Attributes): ConformanceStep => ({ do: 'change', attributes });
const point = (on: string): ConformanceStep => ({ do: 'point', on });
const press = (on: string): ConformanceStep => ({ do: 'press', on });
const swipe = (on: string, to: string): ConformanceStep => ({ do: 'swipe', on, to });
const scroll = (to: string): ConformanceStep => ({ do: 'scroll', to });
const read = (...of: string[]): ConformanceStep => ({ do: 'read', of });

const field = (id: string, steps: ConformanceStep[], expect: Record<string, unknown>) => {
  const deep = Object.keys(expect).filter((k) => typeof expect[k] === 'object' && expect[k] !== null);
  return {
    id: `autocomplete/field/${id}`,
    contract,
    steps,
    expect: { ...expect, matchers: Object.fromEntries(deep.map((k) => [k, 'deep-equal' as const])) },
    observeVia: Object.keys(expect),
  };
};

const help = 'Where you start from';
const error = 'We do not go there';
const longWord = 'Pneumonoultramicroscopicsilicovolcanoconiosisandthensomemorelettersthatneverbreakanywhere';
const results = '3 of 20 results';
const reading = 'Still reading';
/** What a field shows when the suggestion of those words is marked, or none is. */
const marks = (...words: string[]) => ({ marked: words, seenMarked: words });
/** Whether the list is open: seen, and told as open. */
const open = (is: boolean) => ({ shown: is, expanded: is });
const pick = (one: Suggestion) => ({ id: one.id, label: one.label, field: one.label, bubbles: true, cancelable: false });

export const autocompleteSuite: ConformanceVectorSuite = {
  standard: 'autocomplete',
  contract,
  vectors: [
    // AC-1: the same field
    field('label-names-the-field', [field_()], { name: 'City', labelSeen: true, warned: false }),
    field('label-pressed', [field_(), pressLabel], { focused: 'field', ...open(true) }),
    field('label-hidden', [field_({ 'label-hidden': true })], { name: 'City', labelSeen: false, warned: false }),
    field('label-missing', [{ do: 'render', part: 'autocomplete', attributes: { name: 'city', placeholder: 'City' } }], {
      warned: true,
    }),
    field('placeholder-is-not-the-name', [field_({ placeholder: 'Type a town' })], { name: 'City', warned: false }),
    field('help-and-error-told', [field_({ help, error })], {
      text: [help, error], seenBelow: [help, error], descriptionHas: [help, error], invalid: true,
    }),
    field('error-comes-while-in-the-field', [field_({ help }), tab, change({ error })], {
      announced: [{ words: error, politeness: 'polite' }], focused: 'field', text: [help, error],
    }),
    field('error-taken-away', [field_({ help, error }), read('invalid'), change({ error: null })], {
      readings: [{ invalid: true }], noText: [error], notSaid: [error], invalid: false, text: [help],
    }),
    field('required-not-wrong-at-start', [field_({ required: true }), tab], {
      requiredTold: true, requiredSeen: true, invalid: false,
    }),
    field('required-wrong-after-leaving', [field_({ required: true }), tab, read('invalid'), leave], {
      readings: [{ invalid: false }], invalid: true,
    }),
    field('required-empty-is-not-sent', [
      field_({ required: true }), tab, enter, read('formSends', 'invalid', 'valid'), type('Oslo'), offer(), enter,
    ], { readings: [{ formSends: 0, invalid: true, valid: false }], formSends: 1, valid: true }),
    field('the-check-is-passed-on', [
      field_({ type: 'email' }), tab, type('a'), read('valid', 'checkPasses'), type('@b.de'),
    ], { readings: [{ valid: false, checkPasses: false }], valid: true, checkPasses: true }),
    field('a-wrong-email-fails-the-check', [field_({ type: 'email' }), tab, type('a')], {
      valid: false, checkPasses: false,
    }),
    field('unknown-type-is-text',[field_({ type: 'zzz' })], { inputType: 'text' }),
    field('search-type-is-kept', [field_({ type: 'search' })], { inputType: 'search' }),
    field('sent-under-its-name', [field_({ value: 'Oslo' })], {
      value: 'Oslo', inField: 'Oslo', sent: { city: 'Oslo' },
    }),
    field('own-text-stays-and-is-sent', [field_(), tab, type('Zzz'), offer(...cities), leave], {
      inField: 'Zzz', value: 'Zzz', sent: { city: 'Zzz' },
    }),
    field('value-set-by-the-page', [field_(), set('Oslo')], {
      value: 'Oslo', inField: 'Oslo', events: [], picked: [],
    }),
    field('platform-events-reach-the-page', [bare(), tab, type('ab'), leave], {
      events: ['input', 'input', 'change'],
    }),
    field('readonly-has-no-list', [
      field_({ value: 'Oslo' }), tab, read('shown'), leave, change({ readonly: true }), focus, type('x'), down,
    ], { readings: [{ shown: true }], focused: 'field', ...open(false), inField: 'Oslo', sent: { city: 'Oslo' } }),
    field('readonly-while-open', [field_(), tab, read('shown'), change({ readonly: true })], {
      readings: [{ shown: true }], ...open(false),
    }),
    field('disabled-later', [
      field_({ value: 'Oslo' }), tab, read('shown', 'sent'), leave, change({ disabled: true }), tab,
    ], { readings: [{ shown: true, sent: { city: 'Oslo' } }], focused: 'after', ...open(false), sent: {} }),
    field('platform-memory-is-off', [field_()], { memory: 'off' }),
    field('platform-memory-when-the-page-names-something', [
      field_(), read('memory'), change({ autocomplete: 'country-name' }),
    ], { readings: [{ memory: 'off' }], memory: 'country-name' }),
    field('words-change-while-typing', [
      field_(), tab, type('Pa'), key('ArrowLeft'), change({ label: 'Town', help }), type('x'),
    ], { inField: 'Pxa', cursor: 2, focused: 'field', name: 'Town', text: ['Town', help] }),
    field('unknown-attribute-reaches-the-input', [field_({ maxlength: '4' }), tab, type('abcdef')], { inField: 'abcd' }),

    // AC-2: suggestions come from the page
    field('order-kept-and-nothing-filtered', [bare(), tab, type('zz'), offer(porto, paris, parma)], {
      list: listed(porto, paris, parma),
    }),
    field('a-note', [field_({}, { suggestions: [{ ...paris, note: 'Capital of France' }, parma] }), tab], {
      list: listed({ ...paris, note: 'Capital of France' }, parma),
    }),
    field('groups-in-one-piece', [field_({}, { suggestions: [french, lyon, rome] }), tab], {
      list: [{ group: 'France', choices: listed(french, lyon) }, { group: 'Italy', choices: listed(rome) }],
    }),
    field('group-in-two-pieces', [field_({}, { suggestions: [french, rome, lyon] }), tab], {
      list: [{ group: 'France', choices: listed(french, lyon) }, { group: 'Italy', choices: listed(rome) }],
    }),
    field('one-that-is-off', [field_({}, { suggestions: [paris, off(parma)] }), tab], {
      list: listed(paris, off(parma)),
    }),
    field('two-with-one-id', [field_({}, { suggestions: [paris, { ...porto, id: 'p' }, parma] }), tab], {
      list: listed(paris, parma), warned: true,
    }),
    field('markup-stays-words', [
      field_({}, { suggestions: [{ id: 'x', label: '<b>Paris</b>', note: '<i>big</i>', group: '<u>France</u>' }] }), tab,
    ], { list: [{ group: '<u>France</u>', choices: [{ label: '<b>Paris</b>', note: '<i>big</i>' }] }] }),

    // AC-3: when the list is seen
    field('opens-with-the-focus', [field_(), tab], { ...open(true) }),
    field('opens-when-the-page-moves-the-focus', [field_(), focus], { focused: 'field', ...open(true) }),
    field('suggestions-come-while-in-the-field', [bare(), tab, read('shown'), offer(...cities)], {
      readings: [{ shown: false }], ...open(true),
    }),
    field('suggestions-come-while-elsewhere', [bare(), offer(...cities), read('shown'), focus], {
      readings: [{ shown: false }], ...open(true),
    }),
    field('no-suggestions-no-box', [bare(), tab], { ...open(false) }),
    field('suggestions-taken-away', [field_(), tab, read('shown'), offer()], {
      readings: [{ shown: true }], ...open(false),
    }),
    field('typing-opens-again', [field_(), tab, escape, read('shown'), type('x')], {
      readings: [{ shown: false }], ...open(true),
    }),
    field('arrow-down-opens-again', [field_(), tab, escape, read('shown'), down], {
      readings: [{ shown: false }], ...open(true),
    }),
    field('arrow-up-opens-again', [field_(), tab, escape, read('shown'), up], {
      readings: [{ shown: false }], ...open(true),
    }),
    field('picking-closes', [field_(), tab, read('shown'), press('Paris')], {
      readings: [{ shown: true }], ...open(false),
    }),
    field('picked-stays-closed-when-set-anew', [field_(), tab, read('shown'), press('Paris'), read('shown'), offer(...cities)], {
      readings: [{ shown: true }, { shown: false }], ...open(false), focused: 'field',
    }),
    field('escape-closes', [field_(), tab, read('shown'), escape], { readings: [{ shown: true }], ...open(false) }),
    field('escaped-stays-closed-when-set-anew', [field_(), tab, read('shown'), escape, offer(porto, paris)], {
      readings: [{ shown: true }], ...open(false), focused: 'field',
    }),
    field('leaving-closes', [field_(), tab, read('shown'), leave], {
      readings: [{ shown: true }], ...open(false), focused: 'after',
    }),
    field('left-stays-closed-when-set-anew', [field_(), tab, read('shown'), leave, offer(porto, paris)], {
      readings: [{ shown: true }], ...open(false), focused: 'after',
    }),
    field('first-escape-keeps-the-text', [field_({ value: 'Pa' }), tab, read('shown'), escape], {
      readings: [{ shown: true }], inField: 'Pa', ...open(false), escapes: 0,
    }),
    field('first-escape-in-a-search-field', [field_({ value: 'Pa', type: 'search' }), tab, read('shown'), escape], {
      readings: [{ shown: true }], inField: 'Pa', ...open(false), escapes: 0,
    }),
    field('first-escape-inside-a-dialog', [field_({}, { inside: 'dialog' }), tab, read('shown'), escape], {
      readings: [{ shown: true }], ...open(false), outerOpen: true,
    }),
    field('second-escape-closes-the-dialog', [field_({}, { inside: 'dialog' }), tab, escape, read('outerOpen'), escape], {
      readings: [{ outerOpen: true }], outerOpen: false,
    }),
    field('second-escape-reaches-the-page', [field_(), tab, escape, read('escapes'), escape], {
      readings: [{ escapes: 0 }], escapes: 1,
    }),
    field('escape-without-a-list-reaches-the-page', [bare(), tab, escape], { escapes: 1 }),

    // AC-4: keys
    field('none-marked-at-the-start', [field_(), tab], { ...marks(), ...open(true) }),
    field('arrow-down-marks-the-first', [field_(), tab, down], { ...marks('Paris'), focused: 'field' }),
    field('arrow-down-goes-on', [field_(), tab, down, down], { ...marks('Parma'), focused: 'field' }),
    field('arrow-up-goes-back', [field_(), tab, down, down, up], { ...marks('Paris') }),
    field('arrow-up-from-none-marks-the-last', [field_(), tab, up], { ...marks('Porto') }),
    field('arrow-down-over-the-end', [field_(), tab, down, down, down, read('marked'), down], {
      readings: [{ marked: ['Porto'] }], ...marks('Paris'),
    }),
    field('arrow-up-over-the-start', [field_(), tab, down, read('marked'), up], {
      readings: [{ marked: ['Paris'] }], ...marks('Porto'),
    }),
    field('arrow-down-passes-one-that-is-off', [field_({}, { suggestions: [paris, off(parma), porto] }), tab, down, down], {
      ...marks('Porto'),
    }),
    field('arrow-up-passes-one-that-is-off', [field_({}, { suggestions: [paris, off(parma), porto] }), tab, up, up], {
      ...marks('Paris'),
    }),
    field('enter-picks-the-marked-one', [field_(), tab, down, enter], {
      picked: [pick(paris)], inField: 'Paris', formSends: 0,
    }),
    field('enter-with-none-marked-sends', [field_({ value: 'Pa' }), tab, enter], {
      picked: [], inField: 'Pa', formSends: 1,
    }),
    field('enter-after-escape-sends', [field_({ value: 'Pa' }), tab, down, read('marked'), escape, enter], {
      readings: [{ marked: ['Paris'] }], picked: [], inField: 'Pa', formSends: 1,
    }),
    field('left-and-home-move-in-the-text', [
      field_({ value: 'Pa' }), tab, key('ArrowLeft'), read('cursor'), key('Home'),
    ], { readings: [{ cursor: 1 }], cursor: 0, ...marks(), picked: [], focused: 'field' }),
    field('right-and-end-move-in-the-text', [
      field_({ value: 'Pa' }), tab, key('Home'), key('ArrowRight'), read('cursor'), key('End'),
    ], { readings: [{ cursor: 1 }], cursor: 2, ...marks(), picked: [], focused: 'field' }),
    field('tab-picks-nothing', [field_(), tab, down, read('marked'), key('Tab')], {
      readings: [{ marked: ['Paris'] }], picked: [], inField: '', focused: 'after', ...open(false),
    }),
    field('enter-while-composing', [
      firstMarked(), tab, compose('pa'), offer(...cities), read('marked'), enter,
    ], { readings: [{ marked: ['Paris'] }], picked: [], inField: 'pa', formSends: 0 }),
    field('arrow-while-composing', [firstMarked(), tab, compose('pa'), offer(...cities), read('marked'), down], {
      readings: [{ marked: ['Paris'] }], ...marks('Paris'),
    }),
    field('enter-while-composing-does-not-send', [field_(), tab, compose('pa'), offer(...cities), enter], {
      picked: [], formSends: 0, inField: 'pa',
    }),
    field('pointer-over-marks-nothing', [field_(), tab, point('Parma'), read('marked'), enter], {
      readings: [{ marked: [] }], picked: [], formSends: 1,
    }),
    field('pointer-over-another-keeps-the-mark', [field_(), tab, down, point('Porto'), read('marked'), enter], {
      readings: [{ marked: ['Paris'] }], picked: [pick(paris)],
    }),
    field('press-keeps-the-focus', [field_(), tab, press('Parma')], { focused: 'field', picked: [pick(parma)] }),
    field('press-on-one-that-is-off', [field_({}, { suggestions: [paris, off(parma)] }), tab, press('Parma')], {
      picked: [], inField: '', focused: 'field', ...open(true),
    }),
    field('finger-scroll-picks-nothing', [long_(), tab, read('inSight'), swipe('Cork', 'Cork')], {
      readings: [{ inSight: ['Aix', 'Bari', 'Cork'] }], inSight: ['Cork', 'Dijon', 'Essen'], picked: [], focused: 'field',
    }),
    field('mark-first-marks-at-once', [firstMarked(), tab], { ...marks('Paris') }),
    field('mark-first-passes-one-that-is-off', [firstMarked({}, { suggestions: [off(paris), parma] }), tab], {
      ...marks('Parma'),
    }),
    field('mark-first-enter-picks', [firstMarked(), tab, enter], {
      picked: [pick(paris)], formSends: 0, inField: 'Paris',
    }),

    // AC-5: never an old one by accident
    field('enter-before-the-answer', [field_(), tab, down, read('marked'), type('x'), enter], {
      readings: [{ marked: ['Paris'] }], ...marks(), picked: [], inField: 'x', formSends: 1,
    }),
    field('mark-first-enter-before-the-answer', [firstMarked(), tab, read('marked'), type('x'), enter], {
      readings: [{ marked: ['Paris'] }], ...marks(), picked: [], inField: 'x', formSends: 0,
    }),
    field('arrows-while-waiting', [field_(), tab, type('x'), down, read('marked'), up], {
      readings: [{ marked: [] }], ...marks(), ...open(true),
    }),
    field('erasing-waits-too', [firstMarked({ value: 'Pa' }), tab, read('marked'), key('Backspace'), enter], {
      readings: [{ marked: ['Paris'] }], picked: [], inField: 'P', formSends: 0,
    }),
    field('same-ones-end-the-waiting', [field_(), tab, type('x'), offer(...cities), down, enter], {
      picked: [pick(paris)], formSends: 0,
    }),
    field('the-same-list-set-again-ends-the-waiting', [
      field_(), tab, type('x'), down, read('marked'), offerAgain, down, enter,
    ], { readings: [{ marked: [] }], picked: [pick(paris)], formSends: 0 }),
    field('mark-first-answer-marks-again', [
      firstMarked(), tab, type('x'), read('marked'), offer(...cities), read('marked'), enter,
    ], { readings: [{ marked: [] }, { marked: ['Paris'] }], picked: [pick(paris)] }),
    field('press-on-an-old-one-counts', [field_(), tab, type('x'), press('Parma')], {
      picked: [pick(parma)], inField: 'Parma',
    }),

    // AC-6: picking
    field('picking-by-enter', [field_(), tab, down, down, enter], {
      picked: [pick(parma)], inField: 'Parma', value: 'Parma', events: ['suggestion-pick'], ...open(false),
    }),
    field('picking-by-press', [field_(), tab, press('Porto')], {
      picked: [pick(porto)], inField: 'Porto', value: 'Porto', events: ['suggestion-pick'], sent: { city: 'Porto' },
    }),
    field('picking-sends-no-input', [bare(), tab, type('P'), offer(...cities), press('Paris')], {
      events: ['input', 'suggestion-pick'],
    }),
    field('change-on-leaving-after-picking', [field_(), tab, press('Paris'), read('events'), leave], {
      readings: [{ events: ['suggestion-pick'] }], events: ['suggestion-pick', 'change'],
    }),
    field('change-after-picking-and-typing-on', [field_(), tab, press('Paris'), type('x'), offer(), leave], {
      inField: 'Parisx', events: ['suggestion-pick', 'input', 'change'],
    }),
    field('no-change-when-the-text-is-back', [field_({ value: 'Oslo' }), tab, type('x'), key('Backspace'), leave], {
      inField: 'Oslo', events: ['input', 'input'],
    }),
    field('no-change-when-picking-brings-the-text-back', [
      field_({ value: 'Paris' }), tab, type('x'), offer(...cities), press('Paris'), leave,
    ], { inField: 'Paris', events: ['input', 'suggestion-pick'] }),
    field('one-change-over-two-visits', [bare(), tab, type('a'), leave, focus, leave], {
      events: ['input', 'change'],
    }),

    // AC-7: set anew
    field('marked-stays-at-another-place', [field_(), tab, down, down, offer(porto, parma, paris)], {
      ...marks('Parma'), list: listed(porto, parma, paris),
    }),
    field('marked-gone', [field_(), tab, down, read('marked'), offer(parma, porto)], {
      readings: [{ marked: ['Paris'] }], ...marks(), list: listed(parma, porto),
    }),
    field('marked-gone-with-mark-first', [firstMarked(), tab, down, read('marked'), offer(porto, paris)], {
      readings: [{ marked: ['Parma'] }], ...marks('Porto'),
    }),
    field('marked-turns-off', [field_(), tab, down, read('marked'), offer(off(paris), parma)], {
      readings: [{ marked: ['Paris'] }], ...marks(),
    }),
    field('list-stays-where-it-was-scrolled', [long_(), tab, scroll('Cork'), read('inSight'), offer(...many)], {
      readings: [{ inSight: ['Cork', 'Dijon', 'Essen'] }], inSight: ['Cork', 'Dijon', 'Essen'],
    }),
    field('after-typing-the-list-is-at-its-top', [long_(), tab, scroll('Cork'), read('inSight'), type('x'), offer(...many)], {
      readings: [{ inSight: ['Cork', 'Dijon', 'Essen'] }], inSight: ['Aix', 'Bari', 'Cork'],
    }),

    // AC-8: told
    field('says-that-it-has-a-list', [field_(), tab, read('hasList', 'expanded'), escape], {
      readings: [{ hasList: true, expanded: true }], hasList: true, expanded: false,
    }),
    field('marked-told-with-note-and-group', [field_({}, { suggestions: [french, lyon] }), tab, down], {
      ...marks('Paris'), markedHas: ['Paris', 'Capital of France', 'France'],
    }),
    field('count-said-after-a-pause', [bare(), tab, type('abc'), offer(...cities), read('announced'), pause], {
      readings: [{ announced: [] }], announced: [{ count: 3, politeness: 'polite' }],
    }),
    field('count-of-one', [bare(), tab, type('a'), offer(paris), pause], {
      announced: [{ count: 1, politeness: 'polite' }],
    }),
    field('count-once-across-answers', [bare(), tab, type('a'), offer(...cities), type('b'), offer(paris, parma), pause], {
      announced: [{ count: 2, politeness: 'polite' }],
    }),
    field('status-seen-and-said-instead-of-the-count', [
      bare(), tab, type('a'), offer(...cities), change({ status: results }), pause,
    ], { underList: results, announced: [{ words: results, politeness: 'polite' }], ...open(true) }),
    field('status-with-no-suggestions', [field_(), tab, type('a'), offer(), change({ status: reading }), pause], {
      underList: reading, announced: [{ words: reading, politeness: 'polite' }], ...open(false), hasList: true,
    }),

    field('count-said-at-each-pause', [
      bare(), tab, type('a'), offer(...cities), pause, type('b'), offer(paris), pause,
    ], { announced: [{ count: 3, politeness: 'polite' }, { count: 1, politeness: 'polite' }] }),
    field('status-changed-and-then-taken-away', [
      bare(), tab, type('a'), offer(...cities), change({ status: results }), pause, change({ status: reading }), pause,
      read('underList', 'announced'), change({ status: null }),
    ], {
      readings: [{ underList: reading, announced: [
        { words: results, politeness: 'polite' }, { words: reading, politeness: 'polite' }] }],
      underList: '',
    }),

    // One branch of a rule each
    field('a-quiet-check-changes-nothing', [field_({ required: true }), tab, read('checkPasses')], {
      readings: [{ checkPasses: false }], invalid: false,
    }),
    field('the-reported-check-is-passed-on', [
      field_({ type: 'email' }), tab, type('a'), read('reportPasses'), type('@b.de'),
    ], { readings: [{ reportPasses: false }], reportPasses: true }),
    field('the-other-types-are-kept', [
      field_({ type: 'url' }), read('inputType'), change({ type: 'tel' }), read('inputType'), change({ type: 'password' }),
    ], { readings: [{ inputType: 'url' }, { inputType: 'tel' }], inputType: 'password' }),
    field('an-error-is-said-once', [
      field_(), tab, change({ error }), change({ help }), offer(paris), change({ label: 'Town' }),
    ], { announced: [{ words: error, politeness: 'polite' }] }),
    field('markup-in-the-words-around-the-field', [
      field_({ label: '<b>City</b>', help: '<i>From</i>', error: '<u>No</u>', status: '<s>Soon</s>' }), tab,
    ], { name: '<b>City</b>', text: ['<i>From</i>', '<u>No</u>'], underList: '<s>Soon</s>' }),
    field('placeholder-in-the-empty-field', [
      field_({ placeholder: '<i>Town</i>' }), read('hint'), tab, type('P'),
    ], { readings: [{ hint: '<i>Town</i>' }], hint: '' }),
    field('no-box-after-typing-or-an-arrow', [
      bare(), tab, type('a'), offer(), read('shown', 'expanded'), down, up,
    ], { readings: [{ shown: false, expanded: false }], ...open(false) }),
    field('picked-by-enter-stays-closed-when-set-anew', [field_(), tab, down, enter, read('shown'), offer(...cities)], {
      readings: [{ shown: false }], ...open(false),
    }),
    field('typing-opens-again-after-picking', [field_(), tab, press('Paris'), read('shown'), type('x')], {
      readings: [{ shown: false }], ...open(true),
    }),
    field('coming-back-opens-again', [field_(), tab, escape, leave, read('shown'), focus], {
      readings: [{ shown: false }], ...open(true),
    }),
    field('arrow-down-over-the-end-past-one-that-is-off', [
      field_({}, { suggestions: [off(paris), parma, porto] }), tab, down, down, read('marked'), down,
    ], { readings: [{ marked: ['Porto'] }], ...marks('Parma') }),
    field('arrow-up-over-the-start-past-one-that-is-off', [
      field_({}, { suggestions: [paris, parma, off(porto)] }), tab, down, read('marked'), up,
    ], { readings: [{ marked: ['Paris'] }], ...marks('Parma') }),
    field('none-marked-in-a-closed-list', [field_(), tab, down, read('marked'), escape], {
      readings: [{ marked: ['Paris'] }], ...marks(), ...open(false),
    }),
    field('home-and-end-with-one-marked', [
      field_({ value: 'Pa' }), tab, down, down, read('marked'), key('Home'), read('cursor', 'marked'), key('End'),
    ], { readings: [{ marked: ['Parma'] }, { cursor: 0, marked: ['Parma'] }], cursor: 2, ...marks('Parma') }),
    field('arrow-up-while-composing', [firstMarked(), tab, compose('pa'), offer(...cities), read('marked'), up], {
      readings: [{ marked: ['Paris'] }], ...marks('Paris'),
    }),
    field('mark-first-marks-suggestions-that-come', [firstMarked({}, { suggestions: [] }), tab, offer(...cities)], {
      ...marks('Paris'), ...open(true),
    }),
    field('an-empty-answer-ends-the-waiting', [firstMarked(), tab, type('x'), offer(), enter], {
      picked: [], formSends: 1, ...open(false),
    }),
    field('marked-stays-with-mark-first', [firstMarked(), tab, down, offer(porto, parma, paris)], {
      ...marks('Parma'),
    }),
    field('marked-turns-off-with-mark-first', [
      firstMarked(), tab, down, read('marked'), offer(paris, off(parma), porto),
    ], { readings: [{ marked: ['Parma'] }], ...marks('Paris') }),
    field('marked-that-moves-is-brought-into-sight', [long_(), tab, down, offer(...[...many].reverse())], {
      ...marks('Aix'), markedInSight: true,
    }),

    // AC-9: look
    field('marked-in-sight-going-up', [long_(), tab, up, up, up, up, up, up], {
      ...marks('Cork'), markedInSight: true,
    }),
    field('colours-come-from-named-values', [
      field_({ help, status: results }, { suggestions: [french, lyon], theme: true }), tab, down,
    ], { ownColours: [], ...open(true) }),
    field('list-lies-over-the-page', [field_(), tab], { pageMoved: false, inWindow: true, ...open(true) }),
    field('many-in-little-room', [long_(), tab], {
      inWindow: true, scrollsInside: true, inSight: ['Aix', 'Bari', 'Cork'],
    }),
    field('marked-in-sight-going-down', [long_(), tab, down, down, down, down, down], {
      ...marks('Essen'), markedInSight: true, inWindow: true,
    }),
    field('marked-in-sight-over-the-end', [long_(), tab, up], { ...marks('Hull'), markedInSight: true }),
    field('inside-the-window-above-the-keyboard', [long_({}, { keyboard: 'up' }), tab], {
      inWindow: true, ...open(true),
    }),
    field('long-words-wrap', [
      field_({}, { suggestions: [{ id: 'a', label: longWord }, { id: 'b', label: 'B', note: `n${longWord}` },
        { id: 'c', label: 'C', group: `g${longWord}` }] }), tab,
    ], { cutOff: [], sideways: false }),
    field('long-status-wraps', [field_({ status: longWord }), tab], { cutOff: [], sideways: false }),
    field('mark-is-not-told-by-colour-alone', [field_(), tab, down], { ...marks('Paris'), moreThanColour: true }),
    field('large-enough-to-press', [field_({}, { suggestions: [french, lyon] }), tab], {
      smallTargets: [], ...open(true),
    }),
    field('readable-on-a-light-page', [field_({ help }, { suggestions: [french, lyon] }), tab, down], {
      faint: [], ...open(true),
    }),
    field('readable-on-a-dark-page', [field_({ help }, { suggestions: [french, lyon], look: 'dark' }), tab, down], {
      faint: [], ...open(true),
    }),
  ],
};
