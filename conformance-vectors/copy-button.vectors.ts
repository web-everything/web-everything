/**
 * Behavioral conformance vectors for the copy button (CB-1 to CB-8), with PP-3 to PP-5 of a plain part.
 * Steps and keys: `copy-button-harness-contract.md`.
 */
import type { ConformanceStep, ConformanceVectorSuite } from './schema.js';

const contract = '@webeverything/copy-button';

type Attributes = Record<string, string | boolean | null>;
type Source = {
  id: string; kind: 'element' | 'blocks' | 'breaks' | 'marked' | 'input' | 'textarea' | 'password' | 'radio-group';
  text?: string; lines?: string[]; in?: 'outside';
};
type Page = {
  sources?: Source[]; clipboard?: 'refuses' | 'none' | 'waits'; lang?: string; inside?: 'dialog' | 'popover' | 'drawer';
  room?: 'narrow'; beside?: 'touching'; script?: 'not run'; look?: 'dark' | 'other colours'; shadow?: true;
};

const command = 'npm start';
const exact = '  git commit -m "fix"\n\t<b>x</b> &amp; y  \n\n\u{1D11E} end  ';
const lines = 'one\ntwo <b>bold</b>\n  three';
const many = Array.from({ length: 40 }, (_, i) => `line ${i + 1}`).join('\n');
const secret = 'open-sesame-4821';
const longWord = 'Pneumonoultramicroscopicsilicovolcanoconiosisandthensomemorelettersthatneverbreakanywhere';

const render = (attributes: Attributes = { value: command }, page: Page = {}): ConformanceStep => ({
  do: 'render', part: 'copy-button', attributes, ...page,
});
const element = (text: string, more: Partial<Source> = {}): Source => ({ id: 'cmd', kind: 'element', text, ...more });
const from = (source: Source, page: Page = {}, attributes: Attributes = {}) => render(
  { from: source.id, ...attributes }, { sources: [source], ...page },
);
const press = (how: 'click' | 'Enter' | 'Space' = 'Enter', takesFocus?: false): ConformanceStep => (
  { do: 'activate', with: how, ...(takesFocus === false ? { takesFocus } : {}) });
const click = press('click');
const quietClick = press('click', false);
const focus: ConformanceStep = { do: 'focus', on: 'control' };
const away: ConformanceStep = { do: 'move', to: 'after' };
const elsewhere: ConformanceStep = { do: 'press-beside' };
const wait: ConformanceStep = { do: 'wait', seconds: 600 };
const answer = (write: number, ok = true): ConformanceStep => ({ do: 'answer', write, ok });
const clipboardNow = (to: 'works' | 'refuses' | 'waits'): ConformanceStep => ({ do: 'clipboard', to });
const escape: ConformanceStep = { do: 'key', key: 'Escape' };
const heldEscape: ConformanceStep = { do: 'key', key: 'Escape', held: 5 };
const set = (value: string): ConformanceStep => ({ do: 'set', property: 'value', to: value });
const setProperty = (property: string, to: string | true): ConformanceStep => ({ do: 'set', property, to });
const choose = (value: string): ConformanceStep => ({ do: 'choose', on: 'cmd', value });
const change = (attributes: Attributes): ConformanceStep => ({ do: 'change', attributes });
const type = (words: string): ConformanceStep => ({ do: 'type', on: 'cmd', words });
const rewrite = (words: string): ConformanceStep => ({ do: 'content', on: 'cmd', text: words });
const retype = (to: 'input' | 'password'): ConformanceStep => ({ do: 'retype', on: 'cmd', to });
const language = (to: string): ConformanceStep => ({ do: 'language', to });
const takeOut: ConformanceStep = { do: 'take-out' };
const putBack: ConformanceStep = { do: 'put-back' };
const run: ConformanceStep = { do: 'run' };
const read = (...of: string[]): ConformanceStep => ({ do: 'read', of });

const one = (id: string, steps: ConformanceStep[], expect: Record<string, unknown>) => {
  const deep = Object.keys(expect).filter((k) => typeof expect[k] === 'object' && expect[k] !== null);
  return {
    id: `copy-button/part/${id}`,
    contract,
    steps,
    expect: { ...expect, matchers: Object.fromEntries(deep.map((k) => [k, 'deep-equal' as const])) },
    observeVia: Object.keys(expect),
  };
};

const ok = { ok: true };
const no = { ok: false };
const refused: Page = { clipboard: 'refuses' };
const waits: Page = { clipboard: 'waits' };

const two: Source[] = [element(command), element('npm test', { id: 'other' })];

/** The changes after which what stands beside the button is no longer about it, and the part each case starts from. */
const changes: { name: string; start: (page: Page) => ConformanceStep; step: ConformanceStep }[] = [
  { name: 'the-value-attribute', start: (page) => render({ value: command }, page), step: change({ value: 'npm test' }) },
  { name: 'the-value-set-by-script', start: (page) => render({ value: command }, page), step: set('npm test') },
  { name: 'from', start: (page) => render({ from: 'cmd' }, { sources: two, ...page }), step: change({ from: 'other' }) },
  { name: 'label', start: (page) => render({ value: command, label: 'Copy one' }, page), step: change({ label: 'Copy two' }) },
];
const afterAChange = changes.flatMap(({ name, start, step }) => [
  one(`the-words-go-when-${name}-changes`, [start({}), focus, press(), read('saidSeen'), step], {
    readings: [{ saidSeen: 'copied' }], saidSeen: null, saidToAt: null, announced: ['copied'], focused: 'control',
    events: [ok],
  }),
  one(`the-field-goes-when-${name}-changes`, [start(refused), focus, press(), read('fields', 'focused'), step], {
    readings: [{ fields: 1, focused: 'field' }], fields: 0, field: null, saidSeen: null, announced: ['failed'],
    focused: 'control',
  }),
  one(`the-focus-stays-elsewhere-when-${name}-changes`, [start(refused), focus, press(), away, read('fields'), step], {
    readings: [{ fields: 1 }], fields: 0, saidSeen: null, focused: 'after',
  }),
]);

export const copyButtonSuite: ConformanceVectorSuite = {
  standard: 'copy-button',
  contract,
  vectors: [
    // CB-1: what is copied
    one('value-copied-exactly', [render({ value: exact }), click], {
      clipboard: exact, writes: [exact], warned: false, saidSeen: 'copied', fields: 0,
    }),
    one('value-set-by-script-is-not-written-to-the-attribute', [render({}), set('npm test'), click], {
      clipboard: 'npm test', valueAttribute: null,
    }),
    one('value-set-by-script-before-the-press', [render(), set('npm test'), click], {
      clipboard: 'npm test', writes: ['npm test'], valueAttribute: command,
    }),
    one('value-attribute-changed-before-the-press', [render(), change({ value: 'npm test' }), click], {
      clipboard: 'npm test', writes: ['npm test'],
    }),
    one('from-an-element', [from(element(exact)), click], { clipboard: exact, warned: false }),
    one('from-is-read-at-the-press', [from(element('old words')), rewrite('new words'), click], {
      clipboard: 'new words', writes: ['new words'],
    }),
    one('from-a-field-that-the-reader-has-changed', [from({ id: 'cmd', kind: 'input', text: 'draft' }), type('final'), click], {
      clipboard: 'final',
    }),
    one('from-a-field-of-several-lines', [from({ id: 'cmd', kind: 'textarea', text: 'a' }), type('b\nc'), click], {
      clipboard: 'b\nc',
    }),
    one('from-a-part-of-the-standard-with-a-value', [from({ id: 'cmd', kind: 'radio-group', text: 'b' }), click], {
      clipboard: 'b',
    }),
    one('from-blocks-makes-no-line-breaks', [from({ id: 'cmd', kind: 'blocks', lines: ['one', 'two'] }), click], {
      clipboard: 'onetwo',
    }),
    one('from-br-makes-no-line-breaks', [from({ id: 'cmd', kind: 'breaks', lines: ['one', 'two'] }), click], {
      clipboard: 'onetwo',
    }),
    one('from-an-element-gives-text-and-no-markup', [
      from({ id: 'cmd', kind: 'marked', lines: ['npm ', 'run', ' build'] }), click,
    ], { clipboard: 'npm run build' }),
    one('from-an-id-in-the-same-shadow-root', [
      render({ from: 'cmd' }, { shadow: true, sources: [element('inside'), element('outside', { in: 'outside' })] }), click,
    ], { clipboard: 'inside', warned: false }),
    one('from-an-id-outside-the-shadow-root-is-not-found', [
      from(element('outside', { in: 'outside' }), { shadow: true }), click,
    ], { writes: [], saidSeen: 'empty', warned: true, events: [no] }),
    one('value-wins-over-from-and-warns', [
      render({ value: 'from-value-7', from: 'cmd' }, { sources: [element('from-element-9')] }), click,
    ], { clipboard: 'from-value-7', warned: true, warningsLack: ['from-value-7', 'from-element-9'] }),
    one('value-set-by-script-wins-over-from', [from(element('from-element-9')), set('from-script-3'), click], {
      clipboard: 'from-script-3', warned: true,
    }),
    one('an-empty-value-wins-over-from', [render({ value: '', from: 'cmd' }, { sources: [element(command)] }), click], {
      writes: [], saidSeen: 'empty', events: [no],
    }),
    one('from-a-part-whose-choice-the-reader-has-changed', [
      from({ id: 'cmd', kind: 'radio-group', text: 'b' }), choose('a'), click,
    ], { clipboard: 'a' }),

    // CB-2: nothing to copy
    one('no-text-at-all', [render({}), click], {
      writes: [], clipboard: null, saidSeen: 'empty', saidToAt: 'empty', announced: ['empty'], events: [no],
    }),
    one('an-empty-value', [render({ value: '' }), click], {
      writes: [], saidSeen: 'empty', events: [no],
    }),
    one('from-names-nothing', [render({ from: 'nothing' }), click], {
      writes: [], clipboard: null, saidSeen: 'empty', warned: true, events: [no],
    }),
    one('from-an-element-without-text', [from(element('')), click], {
      writes: [], saidSeen: 'empty', events: [no], fields: 0,
    }),
    one('blanks-are-text', [render({ value: '   ' }), click], {
      clipboard: '   ', writes: ['   '], saidSeen: 'copied', events: [ok],
    }),
    one('value-emptied-after-a-copy', [render(), click, read('saidSeen', 'clipboard'), set(''), click], {
      readings: [{ saidSeen: 'copied', clipboard: command }], writes: [command], clipboard: command,
      saidSeen: 'empty', announced: ['copied', 'empty'], events: [ok, no],
    }),

    // CB-3: said in words
    one('copied-and-said', [render(), focus, press()], {
      writes: [command], saidSeen: 'copied', saidToAt: 'copied', announced: ['copied'], focused: 'control',
      name: 'own', buttonText: 'own', events: [ok],
    }),
    one('pressed-with-a-pointer', [render(), click], { writes: [command], saidSeen: 'copied', focused: 'control' }),
    one('pressed-with-space', [render(), focus, press('Space')], {
      writes: [command], saidSeen: 'copied', focused: 'control', events: [ok],
    }),
    one('said-again-the-second-time', [render(), focus, press(), press()], {
      writes: [command, command], announced: ['copied', 'copied'], events: [ok, ok], saidSeen: 'copied',
    }),
    one('the-words-go-at-the-next-press', [render(), focus, press(), read('saidSeen'), clipboardNow('waits'), press()], {
      readings: [{ saidSeen: 'copied' }], saidSeen: null,
    }),
    one('the-words-go-when-the-focus-leaves', [render(), focus, press(), read('saidSeen'), away], {
      readings: [{ saidSeen: 'copied' }], saidSeen: null, focused: 'after',
    }),
    one('the-words-go-at-a-press-elsewhere', [render(), quietClick, read('saidSeen', 'focused'), elsewhere], {
      readings: [{ saidSeen: 'copied', focused: null }], saidSeen: null,
    }),
    one('no-clock-takes-the-words', [render(), focus, press(), wait], { saidSeen: 'copied', focused: 'control' }),
    one('nothing-says-copied-before-the-answer', [render({ value: command }, waits), focus, press()], {
      writes: [command], saidSeen: null, saidToAt: null, announced: [], events: [], fields: 0,
    }),
    one('copied-once-the-clipboard-answers', [render({ value: command }, waits), focus, press(), answer(1)], {
      clipboard: command, saidSeen: 'copied', announced: ['copied'], events: [ok], atEvent: { clipboard: command },
    }),
    one('the-older-answer-comes-last-and-is-a-refusal', [
      from(element('first'), waits), focus, press(), rewrite('second'), press(), answer(2), answer(1, false),
    ], {
      clipboard: 'second', saidSeen: 'copied', announced: ['copied'], events: [ok, no], fields: 0, focused: 'control',
    }),
    one('the-older-answer-comes-last-and-is-a-yes', [
      from(element('first'), waits), focus, press(), rewrite('second'), press(), answer(2, false), answer(1),
    ], { saidSeen: 'failed', field: 'second', announced: ['failed'], events: [no, ok] }),
    one('the-older-answer-comes-first', [
      from(element('first'), waits), focus, press(), rewrite('second'), press(), answer(1),
      read('saidSeen', 'announced', 'events'), answer(2),
    ], {
      readings: [{ saidSeen: null, announced: [], events: [ok] }],
      saidSeen: 'copied', announced: ['copied'], events: [ok, ok],
    }),
    one('an-older-refusal-shows-nothing-while-the-newer-is-out', [
      from(element('first'), waits), focus, press(), rewrite('second'), press(), answer(1, false),
      read('saidSeen', 'saidToAt', 'announced', 'fields', 'focused', 'events'), answer(2),
    ], {
      readings: [{ saidSeen: null, saidToAt: null, announced: [], fields: 0, focused: 'control', events: [no] }],
      saidSeen: 'copied', fields: 0, events: [no, ok],
    }),
    one('an-older-yes-leaves-the-standing-field', [
      from(element('first'), refused), focus, press(), clipboardNow('waits'), rewrite('second'), press(),
      rewrite('third'), press(), answer(2), read('field', 'announced', 'events'), answer(3),
    ], {
      readings: [{ field: 'first', announced: ['failed'], events: [no, ok] }],
      fields: 0, saidSeen: 'copied', events: [no, ok, ok],
    }),

    // CB-3: what the words and the field are about changes
    ...afterAChange,
    one('the-same-value-set-again-keeps-the-words', [
      render(), focus, press(), read('saidSeen'), set(command), change({ value: command }),
    ], { readings: [{ saidSeen: 'copied' }], saidSeen: 'copied', announced: ['copied'] }),
    one('the-same-value-set-again-keeps-the-field', [
      render({ value: command }, refused), focus, press(), read('fields'), set(command), change({ value: command }),
    ], { readings: [{ fields: 1 }], fields: 1, saidSeen: 'failed', focused: 'field' }),
    one('the-same-from-and-label-set-again-keep-the-field', [
      render({ from: 'cmd', label: 'Copy one' }, { ...refused, sources: two }), focus, press(), read('fields'),
      change({ from: 'cmd' }), change({ label: 'Copy one' }),
    ], { readings: [{ fields: 1 }], fields: 1, field: command, saidSeen: 'failed', focused: 'field' }),
    one('a-yes-after-a-change-shows-nothing', [
      render({ value: command }, waits), focus, press(), change({ value: 'npm test' }), answer(1),
    ], { clipboard: command, saidSeen: null, saidToAt: null, announced: [], events: [ok], fields: 0 }),
    one('a-refusal-after-a-change-shows-nothing', [
      render({ value: command }, waits), focus, press(), change({ label: 'Copy two' }), answer(1, false),
    ], { fields: 0, saidSeen: null, announced: [], events: [no], focused: 'control' }),
    one('a-rewritten-element-leaves-the-words', [
      from(element(command)), focus, press(), read('saidSeen'), rewrite('npm test'),
    ], { readings: [{ saidSeen: 'copied' }], saidSeen: 'copied', clipboard: command }),
    one('a-rewritten-element-leaves-the-field', [
      from(element(command), refused), focus, press(), read('fields'), rewrite('npm test'),
    ], { readings: [{ fields: 1 }], fields: 1, field: command, saidSeen: 'failed', focused: 'field' }),

    // CB-3: each way the text and the button can become another one, and each outcome
    one('a-yes-after-a-value-set-by-script-shows-nothing', [
      render({ value: command }, waits), focus, press(), set('npm test'), answer(1),
    ], { saidSeen: null, announced: [], events: [ok] }),
    one('a-refusal-after-from-changes-shows-nothing', [
      render({ from: 'cmd' }, { ...waits, sources: two }), focus, press(), change({ from: 'other' }), answer(1, false),
    ], { fields: 0, saidSeen: null, announced: [], events: [no], focused: 'control' }),
    one('from-set-by-script', [
      render({ from: 'cmd' }, { sources: two }), focus, press(), read('saidSeen'), setProperty('from', 'other'),
      read('saidSeen'), press(),
    ], { readings: [{ saidSeen: 'copied' }, { saidSeen: null }], clipboard: 'npm test' }),
    one('label-set-by-script', [
      render({ value: command, label: 'Copy one' }), focus, press(), read('saidSeen'), setProperty('label', 'Copy two'),
    ], { readings: [{ saidSeen: 'copied' }], saidSeen: null, name: 'Copy two', buttonText: 'Copy two' }),
    one('the-button-keeps-its-name-after-a-refusal', [render({ value: command }, refused), focus, press()], {
      name: 'own', buttonText: 'own', saidSeen: 'failed',
    }),
    one('the-button-keeps-its-name-after-an-empty-press', [render({}), focus, press()], {
      name: 'own', buttonText: 'own', saidSeen: 'empty',
    }),
    one('no-clock-takes-the-field-or-its-words', [
      render({ value: command }, refused), focus, press(), read('fields', 'saidSeen'), wait,
    ], { readings: [{ fields: 1, saidSeen: 'failed' }], fields: 1, field: command, saidSeen: 'failed' }),

    // CB-4: refused
    one('refused-shows-the-text-in-a-field', [render({ value: lines }, refused), focus, press()], {
      writes: [lines], clipboard: null, field: lines, fields: 1, fieldReadOnly: true, fieldName: 'own',
      fieldSelected: true, focused: 'field', noElement: ['b'], saidSeen: 'failed', saidToAt: 'failed',
      announced: ['failed'], events: [no], oldWay: 0,
    }),
    one('no-clipboard-shows-the-field', [render({ value: command }, { clipboard: 'none' }), focus, press('Space')], {
      writes: [], field: command, fieldSelected: true, focused: 'field', saidSeen: 'failed', events: [no], oldWay: 0,
    }),
    one('refused-for-an-element-shows-the-field', [from(element('echo hello'), refused), click], {
      field: 'echo hello', focused: 'field',
    }),
    one('a-long-text-scrolls-inside-the-field', [render({ value: many }, refused), click], {
      field: many, fieldScrolls: true, sideways: false,
    }),
    one('refused-with-the-focus-nowhere', [render({ value: command }, refused), quietClick], {
      field: command, fieldSelected: true, focused: 'field',
    }),
    one('the-focus-moved-before-the-refusal-stays', [
      render({ value: command }, waits), focus, press(), away, answer(1, false),
    ], { field: command, focused: 'after', saidSeen: 'failed', saidToAt: 'failed' }),
    one('a-second-refusal-puts-the-new-text-in-the-field', [
      from(element('first'), refused), focus, press(), read('field'), rewrite('second'), press(),
    ], {
      readings: [{ field: 'first' }], field: 'second', fields: 1, fieldSelected: true, focused: 'field',
      announced: ['failed', 'failed'], events: [no, no],
    }),
    one('a-later-press-that-works-takes-the-field-away', [
      render({ value: command }, refused), focus, press(), read('fields'), clipboardNow('works'), press(),
    ], { readings: [{ fields: 1 }], fields: 0, field: null, saidSeen: 'copied', focused: 'control', clipboard: command }),
    one('a-later-press-without-focus-gives-the-focus-back', [
      render({ value: command }, refused), focus, press(), read('focused'), clipboardNow('works'), quietClick,
    ], { readings: [{ focused: 'field' }], fields: 0, focused: 'control' }),
    one('an-empty-press-takes-the-field', [
      from(element(command), refused), focus, press(), read('fields'), rewrite(''), press(),
    ], {
      readings: [{ fields: 1 }], fields: 0, field: null, saidSeen: 'empty', saidToAt: 'empty',
      announced: ['failed', 'empty'], events: [no, no], focused: 'control',
    }),
    one('an-empty-press-without-focus-gives-the-focus-back', [
      from(element(command), refused), focus, press(), read('fields', 'focused'), rewrite(''), quietClick,
    ], { readings: [{ fields: 1, focused: 'field' }], fields: 0, saidSeen: 'empty', focused: 'control' }),
    one('escape-from-elsewhere-leaves-the-field', [
      render({ value: command }, refused), focus, press(), away, read('fields', 'focused'), escape,
    ], { readings: [{ fields: 1, focused: 'after' }], fields: 1, field: command, saidSeen: 'failed', focused: 'after' }),
    one('the-failed-words-stay-while-the-field-stands', [
      render({ value: command }, refused), focus, press(), away,
    ], { field: command, saidSeen: 'failed', focused: 'after' }),
    one('the-failed-words-stay-at-a-press-elsewhere', [render({ value: command }, refused), click, elsewhere], {
      field: command, saidSeen: 'failed',
    }),
    one('escape-takes-the-field', [render({ value: command }, refused), focus, press(), read('fields'), escape], {
      readings: [{ fields: 1 }], fields: 0, saidSeen: null, focused: 'control',
    }),
    one('escape-on-the-button-takes-the-field', [
      render({ value: command }, refused), focus, press(), focus, read('fields', 'focused'), escape,
    ], { readings: [{ fields: 1, focused: 'control' }], fields: 0, focused: 'control' }),
    one('a-dialog-does-not-hear-escape', [
      render({ value: command }, { ...refused, inside: 'dialog' }), focus, press(), read('fields', 'outerOpen'), escape,
    ], {
      readings: [{ fields: 1, outerOpen: true }], fields: 0, outerOpen: true, escapes: 0, focused: 'control',
    }),
    one('a-popover-does-not-hear-escape', [
      render({ value: command }, { ...refused, inside: 'popover' }), focus, press(), read('fields', 'outerOpen'), escape,
    ], { readings: [{ fields: 1, outerOpen: true }], fields: 0, outerOpen: true, escapes: 0 }),
    one('a-drawer-does-not-hear-escape', [
      render({ value: command }, { ...refused, inside: 'drawer' }), focus, press(), read('fields', 'outerOpen'), escape,
    ], { readings: [{ fields: 1, outerOpen: true }], fields: 0, outerOpen: true, escapes: 0 }),
    one('a-held-escape-counts-once', [
      render({ value: command }, { ...refused, inside: 'dialog' }), focus, press(), read('fields'), heldEscape,
    ], { readings: [{ fields: 1 }], fields: 0, outerOpen: true, escapes: 0 }),
    one('a-second-escape-closes-the-dialog', [
      render({ value: command }, { ...refused, inside: 'dialog' }), focus, press(), read('fields'), escape,
      read('fields', 'outerOpen'), escape,
    ], { readings: [{ fields: 1 }, { fields: 0, outerOpen: true }], outerOpen: false, escapes: 1 }),
    one('escape-without-a-field-is-left-alone', [
      render({ value: command }, { inside: 'dialog' }), focus, press(), read('outerOpen'), escape,
    ], { readings: [{ outerOpen: true }], outerOpen: false, escapes: 1 }),

    // CB-5: the page is told
    one('the-page-is-told-of-a-copy', [render(), click], {
      events: [ok], eventBubbles: true, eventCancelable: false, atEvent: { clipboard: command }, notOnEvent: [command],
    }),
    one('the-page-is-told-of-a-refusal', [render({ value: command }, refused), click], {
      events: [no], eventBubbles: true, eventCancelable: false, notOnEvent: [command],
    }),
    one('taken-out-before-the-answer', [
      render({ value: command }, waits), focus, press(), takeOut, answer(1), putBack,
    ], { writes: [command], events: [], announced: [], saidSeen: null, fields: 0, drawn: true }),
    one('taken-out-before-a-refusal', [
      render({ value: command }, waits), focus, press(), takeOut, answer(1, false), putBack,
    ], { events: [], announced: [], saidSeen: null, fields: 0 }),

    one('put-back-before-the-answer', [
      render({ value: command }, waits), focus, press(), takeOut, read('drawn'), putBack, answer(1),
    ], {
      readings: [{ drawn: false }], drawn: true, writes: [command], clipboard: command, events: [], announced: [],
      saidSeen: null, fields: 0,
    }),
    one('put-back-before-a-refusal', [
      render({ value: command }, waits), focus, press(), takeOut, read('drawn'), putBack, answer(1, false),
    ], { readings: [{ drawn: false }], drawn: true, writes: [command], events: [], announced: [], saidSeen: null, fields: 0 }),

    // CB-6: hidden text
    one('no-field-refused-says-only-that', [render({ value: secret, 'no-field': true }, refused), focus, press()], {
      saidSeen: 'not-copied', saidToAt: 'not-copied', fields: 0, noText: [secret], notSaid: [secret],
      focused: 'control', events: [no], notOnEvent: [secret],
    }),
    one('no-field-words-go-when-the-focus-leaves', [
      render({ value: secret, 'no-field': true }, refused), focus, press(), read('saidSeen'), away,
    ], { readings: [{ saidSeen: 'not-copied' }], saidSeen: null }),
    one('the-text-is-nowhere-before-a-press', [render({ value: secret })], { noText: [secret], notSaid: [secret] }),
    one('the-text-is-nowhere-after-a-copy', [render({ value: secret }), focus, press()], {
      clipboard: secret, noText: [secret], notSaid: [secret], fields: 0,
    }),
    one('the-text-is-nowhere-while-the-answer-is-out', [render({ value: secret }, waits), focus, press()], {
      noText: [secret], notSaid: [secret], fields: 0,
    }),

    one('no-field-taken-away-after-the-press-still-counts', [
      render({ value: secret, 'no-field': true }, waits), focus, press(), change({ 'no-field': null }), answer(1, false),
    ], { saidSeen: 'not-copied', fields: 0, noText: [secret], notSaid: [secret], events: [no], notOnEvent: [secret] }),
    one('no-field-set-after-the-press-counts', [
      render({ value: secret }, waits), focus, press(), change({ 'no-field': true }), answer(1, false),
    ], {
      saidSeen: 'not-copied', saidToAt: 'not-copied', fields: 0, noText: [secret], notSaid: [secret], events: [no],
      notOnEvent: [secret],
    }),
    one('no-field-copy-that-works-tells-no-text', [
      render({ value: secret, 'no-field': true }), focus, press(),
    ], { clipboard: secret, saidSeen: 'copied', fields: 0, events: [ok], notOnEvent: [secret] }),
    one('no-field-set-while-the-field-stands-takes-it', [
      render({ value: secret }, refused), focus, press(), read('field', 'focused'), change({ 'no-field': true }),
    ], {
      readings: [{ field: secret, focused: 'field' }], fields: 0, saidSeen: 'not-copied', saidToAt: 'not-copied',
      noText: [secret], notSaid: [secret], focused: 'control',
    }),
    one('no-field-set-while-the-focus-is-elsewhere-leaves-it-there', [
      render({ value: secret }, refused), focus, press(), away, read('fields'), change({ 'no-field': true }),
    ], { readings: [{ fields: 1 }], fields: 0, saidSeen: 'not-copied', focused: 'after' }),
    one('a-password-field-is-copied', [from({ id: 'cmd', kind: 'password', text: secret }), focus, press()], {
      clipboard: secret, saidSeen: 'copied', warned: false, noText: [secret], notSaid: [secret], events: [ok],
      notOnEvent: [secret],
    }),
    one('a-refused-password-shows-no-field', [
      from({ id: 'cmd', kind: 'password', text: secret }, refused), focus, press(),
    ], { saidSeen: 'not-copied', fields: 0, noText: [secret], notSaid: [secret], events: [no], notOnEvent: [secret] }),
    one('a-field-made-a-password-field-after-the-press', [
      from({ id: 'cmd', kind: 'input', text: secret }, waits), focus, press(), retype('password'), answer(1, false),
    ], {
      writes: [secret], saidSeen: 'not-copied', fields: 0, noText: [secret], notSaid: [secret], events: [no],
      notOnEvent: [secret],
    }),
    one('a-password-field-at-the-press-counts-after-it-changes', [
      from({ id: 'cmd', kind: 'password', text: secret }, waits), focus, press(), retype('input'), answer(1, false),
    ], { saidSeen: 'not-copied', fields: 0, noText: [secret], notSaid: [secret], events: [no], notOnEvent: [secret] }),
    // The same two changes, with an answer that is a yes: the event still carries no text.
    one('a-field-made-a-password-field-and-then-copied', [
      from({ id: 'cmd', kind: 'input', text: secret }, waits), focus, press(), retype('password'), answer(1, true),
    ], { clipboard: secret, saidSeen: 'copied', events: [ok], notOnEvent: [secret] }),
    one('a-password-field-made-another-field-and-then-copied', [
      from({ id: 'cmd', kind: 'password', text: secret }, waits), focus, press(), retype('input'), answer(1, true),
    ], { clipboard: secret, saidSeen: 'copied', events: [ok], notOnEvent: [secret] }),

    one('no-field-set-by-script', [
      render({ value: secret }, refused), focus, press(), read('field'), setProperty('noField', true),
    ], { readings: [{ field: secret }], fields: 0, saidSeen: 'not-copied', noText: [secret], notSaid: [secret] }),

    // CB-7: words
    one('copied-label-set-by-script', [render(), setProperty('copiedLabel', 'Row 7: got it'), click], {
      saidSeen: 'Row 7: got it',
    }),
    one('failed-label-and-field-label-set-by-script', [
      render({ value: command }, refused), setProperty('failedLabel', 'Row 7: take it from here'),
      setProperty('fieldLabel', 'Row 7: the command'), click,
    ], { saidSeen: 'Row 7: take it from here', fieldName: 'Row 7: the command' }),
    one('empty-label-set-by-script', [render({ value: '' }), setProperty('emptyLabel', 'Row 7: no address yet'), click], {
      saidSeen: 'Row 7: no address yet',
    }),
    one('the-words-told-follow-the-language', [render(), focus, press(), read('saidToAt'), language('de')], {
      readings: [{ saidToAt: 'copied' }], saidSeen: 'copied', saidToAt: 'copied',
    }),
    one('words-with-markup-of-nothing-to-copy', [render({ value: '', 'empty-label': '<em>None</em>' }), click], {
      saidSeen: '<em>None</em>', noElement: ['em'],
    }),
    one('words-with-markup-after-a-refusal-without-a-field', [
      render({ value: command, 'failed-label': '<u>No</u>', 'no-field': true }, refused), click,
    ], { saidSeen: '<u>No</u>', noElement: ['u'], fields: 0 }),
    one('own-words-in-german', [render({ value: command }, { lang: 'de' }), focus, press()], {
      name: 'own', buttonText: 'own', saidSeen: 'copied', saidToAt: 'copied',
    }),
    one('own-words-of-a-refusal-in-german', [render({ value: command }, { ...refused, lang: 'de' }), click], {
      saidSeen: 'failed', fieldName: 'own',
    }),
    one('own-words-of-a-refusal-without-a-field-in-german', [
      render({ value: command, 'no-field': true }, { ...refused, lang: 'de' }), click,
    ], { saidSeen: 'not-copied' }),
    one('own-words-of-nothing-to-copy-in-german', [render({}, { lang: 'de' }), click], { saidSeen: 'empty' }),
    one('copied-label-set', [render({ value: command, 'copied-label': 'Row 7: got it' }), click], {
      saidSeen: 'Row 7: got it', saidToAt: 'Row 7: got it', announced: ['Row 7: got it'],
    }),
    one('failed-label-set', [render({ value: command, 'failed-label': 'Row 7: take it from here' }, refused), click], {
      saidSeen: 'Row 7: take it from here', saidToAt: 'Row 7: take it from here', fieldName: 'own',
    }),
    one('failed-label-set-without-a-field', [
      render({ value: command, 'failed-label': 'Row 7: no luck', 'no-field': true }, refused), click,
    ], { saidSeen: 'Row 7: no luck', saidToAt: 'Row 7: no luck', fields: 0 }),
    one('empty-label-set', [render({ value: '', 'empty-label': 'Row 7: no address yet' }), click], {
      saidSeen: 'Row 7: no address yet', saidToAt: 'Row 7: no address yet',
    }),
    one('field-label-set', [render({ value: command, 'field-label': 'Row 7: the command' }, refused), click], {
      fieldName: 'Row 7: the command', saidSeen: 'failed',
    }),
    one('label-names-the-button', [render({ value: command, label: 'Copy the command for Tuesday' })], {
      name: 'Copy the command for Tuesday', buttonText: 'Copy the command for Tuesday',
    }),
    one('label-changed-later', [render({ value: command, label: 'Copy one' }), read('name'), change({ label: 'Copy two' })], {
      readings: [{ name: 'Copy one' }], name: 'Copy two', buttonText: 'Copy two',
    }),
    one('label-taken-away', [render({ value: command, label: 'Copy one' }), read('name'), change({ label: null })], {
      readings: [{ name: 'Copy one' }], name: 'own', buttonText: 'own',
    }),
    one('the-language-changes-while-the-words-stand', [
      render(), focus, press(), read('saidSeen'), language('de'),
    ], { readings: [{ saidSeen: 'copied' }], saidSeen: 'copied', name: 'own', buttonText: 'own' }),
    one('the-language-changes-while-the-field-stands', [
      render({ value: command }, refused), focus, press(), read('saidSeen', 'fieldName'), language('de'),
    ], { readings: [{ saidSeen: 'failed', fieldName: 'own' }], saidSeen: 'failed', fieldName: 'own', field: command }),
    one('set-words-stay-when-the-language-changes', [
      render({ value: command, 'copied-label': 'Row 7: got it', label: 'Row 7: take it' }), focus, press(), language('de'),
    ], { saidSeen: 'Row 7: got it', name: 'Row 7: take it' }),
    one('words-with-markup-on-the-button', [render({ value: command, label: '<b>Go</b>' })], {
      name: '<b>Go</b>', buttonText: '<b>Go</b>', noElement: ['b'],
    }),
    one('words-with-markup-after-a-copy', [render({ value: command, 'copied-label': '<i>Done</i>' }), click], {
      saidSeen: '<i>Done</i>', noElement: ['i'],
    }),
    one('words-with-markup-after-a-refusal', [
      render({ value: command, 'failed-label': '<u>No</u>', 'field-label': '<s>Text</s>' }, refused), click,
    ], { saidSeen: '<u>No</u>', fieldName: '<s>Text</s>', noElement: ['u', 's'] }),

    // CB-8: without script
    one('without-script-nothing-is-drawn', [
      from(element(command), { script: 'not run' }), read('drawn'), run,
    ], { readings: [{ drawn: false }], drawn: true }),

    // PP-3 to PP-5: room, size, colours, part names
    one('long-words-on-the-button', [render({ value: command, label: longWord }, { room: 'narrow' })], {
      name: longWord, sideways: false, cutOff: [],
    }),
    one('long-words-after-a-press', [render({ value: command, 'copied-label': longWord }, { room: 'narrow' }), click], {
      saidSeen: longWord, sideways: false, cutOff: [],
    }),
    one('a-long-word-in-the-field', [render({ value: longWord }, { ...refused, room: 'narrow' }), click], {
      field: longWord, sideways: false, cutOff: [],
    }),
    one('large-enough-to-press', [render({ value: command }, { beside: 'touching' }), click], { smallTargets: [], saidSeen: 'copied' }),
    one('readable-on-a-light-page', [render({ value: command }, refused), click], { faint: [], fields: 1 }),
    one('readable-on-a-dark-page', [render({ value: command }, { ...refused, look: 'dark' }), click], {
      faint: [], fields: 1,
    }),
    one('the-colours-of-the-theme', [render({ value: command }, { ...refused, look: 'other colours' }), click], {
      ownColours: [], fields: 1,
    }),
    one('the-part-names-after-a-copy', [render(), click], { parts: ['button', 'status'] }),
    one('the-part-names-after-a-refusal', [render({ value: command }, refused), click], {
      parts: ['button', 'status', 'field'],
    }),
  ],
};
