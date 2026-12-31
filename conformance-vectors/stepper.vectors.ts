/**
 * Behavioral conformance vectors for the Stepper (ST-1 to ST-8). Steps and keys: `stepper-harness-contract.md`.
 */
import type { ConformanceStep, ConformanceVectorSuite } from './schema.js';

const contract = '@webeverything/stepper';

type Field = { id: string; as: 'line' | 'text'; required?: boolean; check?: 'mail'; value?: string };
type Page = {
  id: string;
  name: string | null;
  off?: boolean;
  heading?: string;
  fields?: Field[];
  inner?: { label: string; steps: Page[] };
};

const line = (id: string, more: Partial<Field> = {}): Field => ({ id, as: 'line', ...more });
const must = (id: string, value?: string): Field => line(id, { required: true, ...(value ? { value } : {}) });

const a: Page = { id: 'a', name: 'Account', fields: [line('user')] };
const b: Page = { id: 'b', name: 'Address', fields: [line('street')] };
const c: Page = { id: 'c', name: 'Payment', fields: [line('card')] };
const d: Page = { id: 'd', name: 'Review', fields: [line('note')] };
const z: Page = { id: 'z', name: 'Welcome', fields: [line('code')] };
const three = [a, b, c];
const four = [a, b, c, d];
const e: Page = { id: 'e', name: 'Invoice', fields: [line('vat')] };
/** A second step with the name of `b`. */
const f: Page = { id: 'f', name: 'Address', fields: [line('flat')] };
const words = ['Account', 'Address', 'Payment'];
const twins = (more: Record<string, unknown> = {}): ConformanceStep =>
  freely({ steps: [a, b, f, c], marks: ['Account', 'Address', 'Address', 'Payment', 'Review'], ...more });
const fourWords = [...words, 'Review'];

const inner: Page = {
  id: 'a', name: 'Account',
  inner: { label: 'Parts', steps: [{ id: 'x', name: 'First', fields: [line('xf')] }, { id: 'y', name: 'Second', fields: [line('yf')] }] },
};

const innerWith = (x: Field[], y: Field[]): Page => ({
  id: 'a', name: 'Account',
  inner: { label: 'Parts', steps: [{ id: 'x', name: 'First', fields: x }, { id: 'y', name: 'Second', fields: y }] },
});

const render = (more: Record<string, unknown> = {}): ConformanceStep => ({
  do: 'render', label: 'Sign up', attributes: {}, steps: three, ...more,
});
const marked = (more: Record<string, unknown> = {}): ConformanceStep => render({ marks: words, place: true, ...more });
const freely = (more: Record<string, unknown> = {}): ConformanceStep =>
  marked({ attributes: { progression: 'free' }, ...more });
const press = (on: string): ConformanceStep => ({ do: 'press', on });
const next = press('next');
const prev = press('prev');
const focus = (on: string): ConformanceStep => ({ do: 'focus', on });
const key = (name: string): ConformanceStep => ({ do: 'key', key: name });
const type = (field: string, text: string): ConformanceStep => ({ do: 'type', field, text });
const set = (to: unknown): ConformanceStep => ({ do: 'set', property: 'step', to });
const add = (at: number, step: Page): ConformanceStep => ({ do: 'add', at, step });
const remove = (id: string): ConformanceStep => ({ do: 'remove', id });
const off = (id: string, to: boolean): ConformanceStep => ({ do: 'off', id, to });
const swap = (steps: Page[]): ConformanceStep => ({ do: 'swap', steps });
const read = (...of: string[]): ConformanceStep => ({ do: 'read', of });
const tab: ConformanceStep = { do: 'tab' };
const backTab: ConformanceStep = { do: 'back-tab' };

const request = (from: number, to: number) => `step-request ${from}>${to}`;
const change = (from: number, to: number) => `step-change ${from}>${to}`;
const blocked = (from: number, to: number | 'none', why: 'fields' | 'page' | 'locked') =>
  `step-blocked ${from}>${to} ${why}`;
const moved = (from: number, to: number) => [request(from, to), change(from, to)];
const stands = (name: string, shown: string, at: number) => ({
  name, shown: [shown], current: [`mark${at}`], step: at, place: `${at} of 3`,
});

const group = (id: string, steps: ConformanceStep[], expect: Record<string, unknown>) => {
  const deep = Object.keys(expect).filter((k) => typeof expect[k] === 'object' && expect[k] !== null);
  return {
    id: `stepper/steps/${id}`,
    contract,
    steps,
    expect: { ...expect, matchers: Object.fromEntries(deep.map((k) => [k, 'deep-equal' as const])) },
    observeVia: Object.keys(expect),
  };
};

export const stepperSuite: ConformanceVectorSuite = {
  standard: 'stepper',
  contract,
  vectors: [
    // ST-1 Steps
    group('the-first-drawing', [marked()], {
      shown: ['a'], told: ['a'], partName: 'Sign up', stepName: ['Step 1 of 3: Account'], step: 1, place: '1 of 3',
      current: ['mark1'], markTold: ['button', 'button', 'button'], events: [], said: [], focused: 'before', warned: false,
    }),
    group('no-label-warns', [marked({ label: null })], { partName: '', warned: true, shown: ['a'] }),
    group('a-step-without-a-name-is-counted', [marked({ steps: [a, { ...b, name: null }, c] }), next], {
      shown: ['b'], stepName: ['Step 2 of 3'], place: '2 of 3', warned: true,
    }),
    group('what-was-typed-stays', [
      marked(), type('user', 'ada'), next, type('street', 'Elm'), prev, next,
    ], { typed: { user: 'ada', street: 'Elm', card: '' }, shown: ['b'], told: ['b'] }),

    // ST-2 Moving
    group('next-goes-one-on', [marked(), next], {
      shown: ['b'], told: ['b'], step: 2, events: moved(1, 2), warned: false,
    }),
    group('previous-goes-one-back', [marked(), next, read('shown', 'step'), prev], {
      readings: [{ shown: ['b'], step: 2 }], shown: ['a'], step: 1, events: [...moved(1, 2), change(2, 1)],
    }),
    group('a-mark-goes-to-its-step', [freely(), press('mark3')], {
      shown: ['c'], step: 3, events: [change(1, 3)], current: ['mark3'],
    }),
    group('step-set-by-the-page-goes-one-on', [marked(), set(2)], {
      shown: ['b'], step: 2, events: moved(1, 2), done: ['mark1'],
    }),
    group('previous-on-the-first-step-does-nothing', [marked(), prev], {
      shown: ['a'], step: 1, events: [], unavailable: ['prev', 'mark2', 'mark3'],
    }),
    group('previous-is-available-after-next', [marked(), read('unavailable'), next], {
      readings: [{ unavailable: ['prev', 'mark2', 'mark3'] }], unavailable: ['mark3'],
    }),
    group('the-buttons-of-an-inner-stepper', [marked({ steps: [inner, b], marks: ['Account', 'Address'] }), press('inner-next')], {
      innerShown: ['y'], innerStep: 2, innerEvents: moved(1, 2), shown: ['a'], step: 1, events: [], place: '1 of 2',
    }),
    group('the-buttons-of-the-outer-stepper', [marked({ steps: [inner, b], marks: ['Account', 'Address'] }), next], {
      shown: ['b'], step: 2, events: moved(1, 2), innerStep: 1, innerEvents: [], place: '2 of 2',
    }),
    group('an-inner-stepper-finishes-alone', [
      render({ steps: [inner, b] }), press('inner-next'), press('inner-next'),
    ], { innerEvents: [...moved(1, 2), 'flow-complete'], events: [], shown: ['a'], innerStep: 2 }),
    group('step-zero-is-no-step', [marked(), next, set(0)], {
      step: 2, shown: ['b'], events: moved(1, 2), warned: true,
    }),
    group('a-step-past-the-end-is-no-step', [marked(), next, set(4)], {
      step: 2, shown: ['b'], events: moved(1, 2), warned: true,
    }),
    group('a-step-that-is-no-number', [marked(), next, set('last')], {
      step: 2, shown: ['b'], events: moved(1, 2), warned: true,
    }),

    // ST-3 Locked or free
    group('locked-a-mark-ahead-does-nothing', [marked(), press('mark3')], {
      shown: ['a'], events: [], unavailable: ['prev', 'mark2', 'mark3'], step: 1,
    }),
    group('locked-the-page-cannot-jump-ahead', [marked(), set(3)], {
      shown: ['a'], step: 1, events: [blocked(1, 3, 'locked')],
    }),
    group('locked-back-to-any-earlier-step', [marked(), next, next, press('mark1')], {
      shown: ['a'], step: 1, events: [...moved(1, 2), ...moved(2, 3), change(3, 1)],
    }),
    group('locked-forward-again-to-the-first-not-left', [
      marked(), next, next, press('mark1'), read('unavailable'), press('mark3'),
    ], {
      readings: [{ unavailable: ['prev'] }], shown: ['c'], step: 3,
      events: [...moved(1, 2), ...moved(2, 3), change(3, 1), ...moved(1, 3)],
    }),
    group('locked-not-beyond-the-first-not-left', [
      marked({ steps: four, marks: fourWords }), next, next, press('mark1'), press('mark4'), read('shown', 'unavailable'),
      press('mark3'),
    ], {
      readings: [{ shown: ['a'], unavailable: ['prev', 'mark4'] }], shown: ['c'], unavailable: ['mark4'],
      events: [...moved(1, 2), ...moved(2, 3), change(3, 1), ...moved(1, 3)],
    }),
    group('free-any-step-at-any-time', [
      freely({ steps: four, marks: fourWords }), press('mark4'), read('shown'), press('mark2'),
    ], { readings: [{ shown: ['d'] }], shown: ['b'], unavailable: [], events: [change(1, 4), change(4, 2)] }),
    group('free-the-page-can-jump', [freely(), set(3)], { shown: ['c'], step: 3, events: [change(1, 3)] }),
    group('free-the-following-step-set-by-the-page-asks', [freely(), set(2)], {
      shown: ['b'], step: 2, events: moved(1, 2),
    }),
    group('free-a-mark-to-the-following-step-asks-nothing', [
      freely({ steps: [{ ...a, fields: [must('user')] }, b, c] }), press('mark2'),
    ], { shown: ['b'], events: [change(1, 2)] }),
    group('free-a-jump-asks-nothing', [
      freely({ steps: [{ ...a, fields: [must('user')] }, b, c] }), press('mark3'),
    ], { shown: ['c'], events: [change(1, 3)] }),
    group('free-next-still-asks', [freely({ steps: [{ ...a, fields: [must('user')] }, b, c] }), next], {
      shown: ['a'], events: [blocked(1, 2, 'fields')], focused: 'user',
    }),
    group('free-finishing-shows-a-faulty-step', [
      freely({ steps: [{ ...a, fields: [must('user')] }, b, c] }), press('mark3'), next,
    ], { shown: ['a'], focused: 'user', events: [change(1, 3), change(3, 1), blocked(1, 'none', 'fields')] }),
    group('free-finishing-asks-the-shown-step-first', [
      freely({ steps: [{ ...a, fields: [must('user')] }, b, { ...c, fields: [must('card')] }] }), press('mark3'), next,
    ], { shown: ['c'], focused: 'card', events: [change(1, 3), blocked(3, 'none', 'fields')] }),
    group('free-finishing-shows-the-first-faulty-step', [
      freely({ steps: [a, { ...b, fields: [must('street')] }, { ...c, fields: [must('card')] }, d], marks: fourWords }),
      press('mark4'), next,
    ], { shown: ['b'], focused: 'street', events: [change(1, 4), change(4, 2), blocked(2, 'none', 'fields')] }),

    // ST-4 Is the step all right?
    group('a-faulty-field-stops-next', [marked({ steps: [{ ...a, fields: [must('user')] }, b, c] }), next], {
      shown: ['a'], step: 1, focused: 'user', events: [blocked(1, 2, 'fields')], done: [],
    }),
    group('a-field-that-holds-the-wrong-thing-stops-next', [
      marked({ steps: [{ ...a, fields: [line('user'), line('mail', { check: 'mail', value: 'ada' })] }, b, c] }), next,
      read('shown', 'focused', 'events'), type('mail', 'ada@example.org'), next,
    ], {
      readings: [{ shown: ['a'], focused: 'mail', events: [blocked(1, 2, 'fields')] }], shown: ['b'], focused: 'step:b',
      events: [blocked(1, 2, 'fields'), ...moved(1, 2)],
    }),
    group('the-first-faulty-field-gets-the-focus', [
      marked({ steps: [{ ...a, fields: [must('user', 'ada'), must('mail'), must('zip')] }, b, c] }), next,
    ], { focused: 'mail', events: [blocked(1, 2, 'fields')], shown: ['a'] }),
    group('right-fields-let-the-step-go', [marked({ steps: [{ ...a, fields: [must('user', 'ada')] }, b, c] }), next], {
      shown: ['b'], events: moved(1, 2),
    }),
    group('only-the-fields-of-this-step', [
      marked({ steps: [{ ...a, fields: [must('user', 'ada')] }, { ...b, fields: [must('street')] }, c] }), next,
    ], { shown: ['b'], events: moved(1, 2) }),
    group('the-page-says-no', [marked({ cancels: 'all' }), next], {
      shown: ['a'], step: 1, events: [request(1, 2), blocked(1, 2, 'page')], done: [],
    }),
    group('going-back-with-a-faulty-field', [
      marked({ steps: [a, { ...b, fields: [must('street')] }, c] }), next, read('shown'), prev,
    ], { readings: [{ shown: ['b'] }], shown: ['a'], events: [...moved(1, 2), change(2, 1)] }),
    group('going-back-asks-the-page-nothing', [marked({ cancels: 'later' }), next, read('shown'), prev], {
      readings: [{ shown: ['b'] }], shown: ['a'], events: [...moved(1, 2), change(2, 1)],
    }),
    group('the-page-says-no-to-a-step-that-it-set', [marked({ cancels: 'all' }), set(2)], {
      shown: ['a'], step: 1, events: [request(1, 2), blocked(1, 2, 'page')],
    }),
    group('cancel-and-set-the-step-later', [marked({ cancels: 'first' }), next, read('shown', 'done'), set(2)], {
      readings: [{ shown: ['a'], done: [] }], shown: ['b'], done: ['mark1'],
      events: [request(1, 2), blocked(1, 2, 'page'), ...moved(1, 2)],
    }),
    group('the-page-brings-the-reader-back', [
      marked({ steps: [{ ...a, fields: [must('user', 'ada')] }, { ...b, fields: [must('street', 'Elm')] }, c] }),
      set(2), set(3),
    ], {
      shown: ['c'], step: 3, done: ['mark1', 'mark2'], typed: { user: 'ada', street: 'Elm', card: '' }, unavailable: [],
    }),
    group('a-step-set-by-the-page-asks-the-fields', [marked({ steps: [{ ...a, fields: [must('user')] }, b, c] }), set(2)], {
      shown: ['a'], focused: 'user', events: [blocked(1, 2, 'fields')],
    }),
    group('a-jump-forward-over-done-steps-asks', [
      marked({ steps: [{ ...a, fields: [must('user', 'ada')] }, b, c] }), next, next, press('mark1'), type('user', ''),
      press('mark3'),
    ], {
      shown: ['a'], focused: 'user',
      events: [...moved(1, 2), ...moved(2, 3), change(3, 1), blocked(1, 3, 'fields')],
    }),
    group('a-jump-stops-at-a-faulty-step-between', [
      marked({ steps: [a, { ...b, fields: [must('street', 'Elm')] }, c] }), next, next, prev, type('street', ''), prev,
      press('mark3'),
    ], {
      shown: ['b'], focused: 'street',
      events: [...moved(1, 2), ...moved(2, 3), change(3, 2), change(2, 1), ...moved(1, 2), blocked(2, 3, 'fields')],
    }),
    group('the-page-says-no-to-a-jump-that-would-stop-between', [
      marked({ steps: [a, { ...b, fields: [must('street', 'Elm')] }, c], cancels: 3 }), next, next, prev,
      type('street', ''), prev, press('mark3'),
    ], {
      shown: ['a'],
      events: [
        ...moved(1, 2), ...moved(2, 3), change(3, 2), change(2, 1), request(1, 2), blocked(1, 2, 'page'),
      ],
    }),
    group('finishing-shows-a-faulty-step', [
      marked({ steps: [a, b] }), next, add(0, { ...z, fields: [must('code')] }), next,
    ], {
      shown: ['z'], focused: 'code', events: [...moved(1, 2), change(3, 1), blocked(1, 'none', 'fields')],
    }),
    group('the-shown-step-of-an-inner-stepper-is-asked', [
      marked({ steps: [innerWith([must('xf')], [line('yf')]), b], marks: ['Account', 'Address'] }), next,
    ], { shown: ['a'], focused: 'xf', events: [blocked(1, 2, 'fields')], innerEvents: [] }),
    group('a-hidden-step-of-an-inner-stepper-is-not-asked', [
      marked({ steps: [innerWith([line('xf')], [must('yf')]), b], marks: ['Account', 'Address'] }), next,
    ], { shown: ['b'], events: moved(1, 2), innerEvents: [] }),
    group('enter-in-a-one-line-field-means-next', [marked({ form: true }), press('user'), key('Enter')], {
      shown: ['b'], formSent: 0, events: moved(1, 2),
    }),
    group('enter-on-the-last-step-finishes', [marked({ form: true }), next, next, press('card'), key('Enter')], {
      shown: ['c'], formSent: 0, events: [...moved(1, 2), ...moved(2, 3), 'flow-complete'],
    }),
    group('enter-with-a-faulty-field', [
      marked({ form: true, steps: [{ ...a, fields: [must('user')] }, b, c] }), press('user'), key('Enter'),
    ], { shown: ['a'], formSent: 0, focused: 'user', events: [blocked(1, 2, 'fields')] }),
    group('enter-in-a-many-line-field', [
      marked({ form: true, steps: [{ ...a, fields: [{ id: 'story', as: 'text' }] }, b, c] }), press('story'),
      type('story', 'one'), key('Enter'),
    ], { typed: { story: 'one\n', street: '', card: '' }, shown: ['a'], events: [], formSent: 0 }),
    group('enter-on-previous-goes-back', [marked(), next, focus('prev'), key('Enter')], {
      shown: ['a'], events: [...moved(1, 2), change(2, 1)],
    }),
    group('enter-on-next-goes-one-step', [marked(), focus('next'), key('Enter')], {
      shown: ['b'], events: moved(1, 2),
    }),
    group('enter-in-a-field-of-an-inner-stepper', [
      marked({ steps: [inner, b], marks: ['Account', 'Address'] }), press('xf'), key('Enter'),
    ], { innerShown: ['y'], innerEvents: moved(1, 2), shown: ['a'], events: [] }),

    // ST-5 Marks
    group('the-current-mark-alone', [marked(), next, next, read('current'), prev], {
      readings: [{ current: ['mark3'] }], current: ['mark2'],
    }),
    group('done-says-so-in-words', [marked(), next, next], {
      done: ['mark1', 'mark2'], markWords: words, parts: ['mark1', 'mark2'], markTold: ['button', 'button', 'button'],
    }),
    group('done-stays-after-going-back', [marked(), next, next, prev], {
      done: ['mark1', 'mark2'], current: ['mark2'],
    }),
    group('a-step-left-by-a-mark-is-not-done', [freely(), next, press('mark3'), read('shown'), press('mark1')], {
      readings: [{ shown: ['c'] }], done: ['mark1'], shown: ['a'],
    }),
    group('a-blocked-step-is-not-done', [marked({ steps: [a, { ...b, fields: [must('street')] }, c] }), next, next], {
      done: ['mark1'], shown: ['b'], unavailable: ['mark3'],
    }),
    group('marks-become-available', [
      marked({ steps: four, marks: fourWords }), read('unavailable'), next, next, press('mark1'),
    ], { readings: [{ unavailable: ['prev', 'mark2', 'mark3', 'mark4'] }], unavailable: ['prev', 'mark4'] }),
    group('the-place-in-words', [marked(), next, next, read('place'), prev], {
      readings: [{ place: '3 of 3' }], place: '2 of 3',
    }),

    // ST-6 After a change
    group('what-stands-at-each-event', [marked(), next], {
      atEvents: [stands(request(1, 2), 'a', 1), stands(change(1, 2), 'b', 2)],
    }),
    group('what-stands-when-blocked', [marked({ cancels: 'all' }), next], {
      atEvents: [stands(request(1, 2), 'a', 1), stands(blocked(1, 2, 'page'), 'a', 1)],
    }),
    group('the-focus-goes-to-the-step', [marked(), next], {
      focused: 'step:b', stepName: ['Step 2 of 3: Address'], said: [],
    }),
    group('the-step-is-no-tab-stop', [render(), next, tab, read('focused'), backTab], {
      readings: [{ focused: 'street' }], focused: 'before',
    }),
    group('flow-complete-once-for-each-press', [marked(), next, next, next, next], {
      events: [...moved(1, 2), ...moved(2, 3), 'flow-complete', 'flow-complete'], shown: ['c'], step: 3,
      done: ['mark1', 'mark2'], focused: 'next',
    }),
    group('a-faulty-last-step-does-not-finish', [
      marked({ steps: [a, b, { ...c, fields: [must('card')] }] }), next, next, next,
    ], { events: [...moved(1, 2), ...moved(2, 3), blocked(3, 'none', 'fields')], focused: 'card', shown: ['c'] }),
    group('no-event-when-nothing-changes', [marked(), set(1), press('mark1')], {
      events: [], shown: ['a'], said: [],
    }),
    group('the-events-bubble', [marked({ steps: [a, b], marks: ['Account', 'Address'], cancels: 'first' }), next, next, next], {
      events: [request(1, 2), blocked(1, 2, 'page'), ...moved(1, 2), 'flow-complete'],
      aroundEvents: [request(1, 2), blocked(1, 2, 'page'), ...moved(1, 2), 'flow-complete'],
    }),
    group('headings-stay-as-written', [
      marked({ steps: [{ ...a, heading: 'Your account' }, { ...b, heading: 'Where you live' }, c] }),
      read('headings'), next,
    ], { readings: [{ headings: ['Your account'] }], headings: ['Where you live'], focused: 'step:b' }),

    // ST-7 Steps that come and go
    group('a-step-added-before', [marked(), next, add(0, z)], {
      shown: ['b'], step: 3, place: '3 of 4', current: ['mark3'], done: ['mark2'], stepName: ['Step 3 of 4: Address'],
      events: moved(1, 2),
    }),
    group('a-step-added-after', [marked(), next, add(3, d)], {
      shown: ['b'], step: 2, place: '2 of 4', stepName: ['Step 2 of 4: Address'], events: moved(1, 2),
    }),
    group('a-step-turned-off-and-on', [marked(), off('c', true), read('place', 'stepName'), off('c', false)], {
      readings: [{ place: '1 of 2', stepName: ['Step 1 of 2: Account'] }], place: '1 of 3', shown: ['a'], events: [],
    }),
    group('a-step-that-is-off-from-the-start', [marked({ steps: [a, { ...b, off: true }, c] }), next], {
      shown: ['c'], stepName: ['Step 2 of 2: Payment'], place: '2 of 2', events: moved(1, 2), warned: false,
    }),
    group('the-current-step-removed-with-the-focus-in-it', [marked(), next, press('street'), remove('b')], {
      shown: ['c'], focused: 'step:c', place: '2 of 2', step: 2, events: moved(1, 2),
    }),
    group('the-current-step-removed-with-the-focus-elsewhere', [marked(), next, focus('beside'), remove('b')], {
      shown: ['c'], focused: 'beside', events: moved(1, 2),
    }),
    group('the-current-step-turned-off', [marked(), next, off('b', true)], {
      shown: ['c'], focused: 'step:c', place: '2 of 2', events: moved(1, 2),
    }),
    group('the-last-step-removed', [marked(), next, next, remove('c')], {
      shown: ['b'], step: 2, focused: 'step:b', place: '2 of 2', events: [...moved(1, 2), ...moved(2, 3)],
    }),
    group('no-step-left', [marked(), next, read('shown'), remove('b'), remove('c'), remove('a'), next], {
      readings: [{ shown: ['b'] }], shown: [], told: [], place: '', events: moved(1, 2),
      warned: false, threw: false,
    }),
    group('no-step-left-with-the-focus-in-it', [
      marked({ steps: [a] }), press('user'), remove('a'),
    ], { shown: [], focused: null, events: [], threw: false }),
    group('redrawn-steps-are-the-same-steps', [marked(), next, next, prev, swap(three)], {
      shown: ['b'], step: 2, done: ['mark1', 'mark2'], unavailable: [], focused: 'step:b',
      events: [...moved(1, 2), ...moved(2, 3), change(3, 2)],
    }),
    group('redrawn-with-a-step-more-before', [marked(), next, swap([z, a, b, c])], {
      shown: ['b'], step: 3, done: ['mark2'], place: '3 of 4', focused: 'step:b', events: moved(1, 2),
    }),
    group('redrawn-with-the-focus-elsewhere', [marked(), next, focus('beside'), swap(three)], {
      shown: ['b'], done: ['mark1'], focused: 'beside', events: moved(1, 2),
    }),
    group('another-step-in-the-place-of-the-current', [marked(), next, next, prev, swap([a, e, c])], {
      shown: ['e'], step: 2, done: ['mark1'], unavailable: ['mark3'], focused: 'step:e',
      events: [...moved(1, 2), ...moved(2, 3), change(3, 2)],
    }),
    group('redrawn-without-the-last-step', [marked(), next, next, swap([a, b])], {
      shown: ['b'], step: 2, place: '2 of 2', focused: 'step:b', events: [...moved(1, 2), ...moved(2, 3)],
    }),

    group('redrawn-two-of-one-name-the-second-stays-current', [twins(), press('mark3'), swap([z, a, b, f, c])], {
      shown: ['f'], step: 4, current: ['mark4'], done: [], place: '4 of 5',
    }),
    group('redrawn-two-of-one-name-the-second-stays-done', [
      twins(), press('mark3'), next, press('mark2'), read('done'), swap([z, a, b, f, c]),
    ], {
      readings: [{ done: ['mark3'] }], shown: ['b'], step: 3, current: ['mark3'], done: ['mark4'], place: '3 of 5',
    }),
    group('redrawn-two-of-one-name-in-other-places', [
      twins(), press('mark2'), next, read('shown', 'done'), swap([c, a, b, f]),
    ], {
      readings: [{ shown: ['f'], done: ['mark2'] }], shown: ['f'], step: 4, current: ['mark4'], done: ['mark3'],
      place: '4 of 4',
    }),
    // The current step was the last of three, and none of them comes back.
    group('redrawn-with-fewer-and-only-new-steps', [marked(), next, next, swap([e])], {
      shown: ['e'], step: 1, place: '1 of 1', done: [], focused: 'step:e', events: [...moved(1, 2), ...moved(2, 3)],
    }),

    // ST-8 Shared
    group('names-with-markup-stay-words', [
      marked({ label: '<b>Sign</b> up', steps: [{ ...a, name: '<i>Account</i>' }, b, c] }),
    ], { partName: '<b>Sign</b> up', stepName: ['Step 1 of 3: <i>Account</i>'] }),
    group('the-name-for-styling', [marked(), read('parts'), next], { readings: [{ parts: [] }], parts: ['mark1'] }),
  ],
};
