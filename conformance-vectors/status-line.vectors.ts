/**
 * Behavioral conformance vectors for the status line (LS-1 to LS-10).
 * Steps and keys: `status-line-harness-contract.md`.
 */
import type { ConformanceStep, ConformanceVectorSuite } from './schema.js';

const contract = '@webeverything/status-line';

type Attributes = Record<string, string | boolean | null>;
type Line = { id: string; attributes: Attributes; inside?: string; in?: 'dialog'; around?: string; properties?: Attributes };
type Page = {
  shared?: 'takes' | 'listens' | 'none'; dialog?: true | 'shadow'; room?: 'narrow'; script?: 'not run'; lang?: null;
};

const line = (
  attributes: Attributes = { text: 'Paused' },
  rest: { id?: string; inside?: string; in?: 'dialog'; around?: string; properties?: Attributes } = {},
): Line => ({ id: 'one', attributes, ...rest });
const set = (property: string, to: string | boolean | null): ConformanceStep => ({ do: 'set', on: 'one', property, to });
const openFromAPart: ConformanceStep = { do: 'openDialog', modal: true, from: 'part' };
const render = (lines: Line[] = [line()], page: Page = {}): ConformanceStep => (
  { do: 'render', part: 'status-line', lines, shared: 'none', ...page });
/** One line in a page with a shared region that takes what the line sends. */
const shared = (lines: Line[] = [line()], page: Page = {}) => render(lines, { shared: 'takes', ...page });
/** One line that waits until the reader rests. */
const idle = (attributes: Attributes = {}, page: Page = {}) =>
  render([line({ text: 'Paused', wait: 'idle', ...attributes })], page);
/** One line with the key `job`. */
const keyed = (attributes: Attributes = {}, page: Page = {}) =>
  render([line({ text: 'Paused', key: 'job', ...attributes })], page);
const again = (attributes: Attributes) => line({ key: 'job', ...attributes }, { id: 'new' });

const change = (attributes: Attributes, on = 'one'): ConformanceStep => ({ do: 'change', on, attributes });
const text = (words: string, on = 'one') => change({ text: words }, on);
const say = (words: string | null) => change({ say: words });
const inside = (words: string): ConformanceStep => ({ do: 'inside', on: 'one', words });
const together = (...steps: ConformanceStep[]): ConformanceStep => ({ do: 'together', steps });
const pass = (ms: number): ConformanceStep => ({ do: 'pass', ms });
/** More than a second after the first line came: from here a part knows that a reader who did nothing is at rest. */
const settled = pass(1500);
const key: ConformanceStep = { do: 'key', key: 'a' };
const press: ConformanceStep = { do: 'press' };
const scroll: ConformanceStep = { do: 'scroll' };
const move: ConformanceStep = { do: 'move' };
const background: ConformanceStep = { do: 'background' };
const back: ConformanceStep = { do: 'return' };
const remove = (on = 'one'): ConformanceStep => ({ do: 'remove', on });
const add = (added: Line): ConformanceStep => ({ do: 'add', line: added });
const rebuild = (added: Line, order?: 'new-first'): ConformanceStep => (
  { do: 'rebuild', on: 'one', line: added, ...(order ? { order } : {}) });
const otherKeys = (count: number): ConformanceStep => ({ do: 'otherKeys', count });
const openDialog = (modal: boolean): ConformanceStep => ({ do: 'openDialog', modal });
const closeDialog: ConformanceStep = { do: 'closeDialog' };
const other: ConformanceStep = { do: 'other', kind: 'error', words: 'Not saved' };
const read = (...of: string[]): ConformanceStep => ({ do: 'read', of });
/** The reader presses a key again and again, `gap` milliseconds apart: each press and each pause is a step. */
const typing = (times: number, gap: number): ConformanceStep[] =>
  Array.from({ length: times }, () => [pass(gap), key]).flat();

const one = (id: string, steps: ConformanceStep[], expect: Record<string, unknown>) => {
  const deep = Object.keys(expect).filter((k) => typeof expect[k] === 'object' && expect[k] !== null);
  return {
    id: `status-line/line/${id}`,
    contract,
    steps,
    expect: { ...expect, matchers: Object.fromEntries(deep.map((k) => [k, 'deep-equal' as const])) },
    observeVia: Object.keys(expect),
  };
};

const own = (...words: string[]) => words.map((w) => ({ words: w, from: 'own' }));
const through = (...words: string[]) => words.map((w) => ({ words: w, from: 'shared' }));
/** A message of a line, with the language of the line; `null`: the detail has none. */
const sent = (words: string, tag = 1, lang: string | null = 'en') => (
  { kind: 'count', words, tag, bubbles: true, cancelable: true, ...(lang === null ? {} : { lang }) });
/** Two lines with a key each, for a list whose rows are used again. */
const rows = () => [line({ text: 'Paused', key: 'a' }), line({ text: 'Queued', key: 'b' }, { id: 'two' })];
const longWord = 'Pneumonoultramicroscopicsilicovolcanoconiosisandthensomemorelettersthatneverbreakanywhere';
const tones = ['neutral', 'info', 'success', 'warning', 'error'];
const lost = 'Connection lost, trying again';
/** One line with a tone. */
const toned = (tone: string, words = 'Live', page: Page = {}) => render([line({ text: words, tone })], page);
const tone = (word: string | null) => change({ tone: word });
const behind = line({ text: 'Paused' });
const within = line({ text: 'Paused' }, { id: 'in', in: 'dialog' });

export const statusLineSuite: ConformanceVectorSuite = {
  standard: 'status-line',
  contract,
  vectors: [
    // LS-1 Seen.
    one('the-text-is-seen', [render()], { seen: ['Paused'], takesRoom: [true] }),
    one('markup-is-seen-as-text', [
      render([line({ text: '<b>Paused</b>' })]), read('seen', 'noElement'), text('<i>Saved</i>'), pass(500),
    ], {
      readings: [{ seen: ['<b>Paused</b>'], noElement: ['b', 'i'] }], seen: ['<i>Saved</i>'], noElement: ['b', 'i'],
      said: own('<i>Saved</i>'),
    }),
    one('no-text-takes-no-room', [render([line({ text: '' })])], { seen: [''], takesRoom: [false] }),
    one('an-emptied-line-takes-no-room', [render(), read('seen', 'takesRoom'), text('')], {
      readings: [{ seen: ['Paused'], takesRoom: [true] }], seen: [''], takesRoom: [false],
    }),
    one('keep-room-keeps-it', [
      render([line({ text: 'Paused', 'keep-room': true })]), read('seen', 'takesRoom'), text(''),
    ], { readings: [{ seen: ['Paused'], takesRoom: [true] }], seen: [''], takesRoom: [true] }),
    one('keep-room-taken-away', [
      render([line({ text: '', 'keep-room': true })]), read('takesRoom'), change({ 'keep-room': null }),
    ], { readings: [{ takesRoom: [true] }], takesRoom: [false] }),
    one('the-words-inside-are-the-text', [render([line({}, { inside: 'Paused' })]), pass(500)], {
      seen: ['Paused'], takesRoom: [true], said: [],
    }),
    one('changed-words-inside-are-said', [render([line({}, { inside: 'Paused' })]), inside('Saved'), pass(500)], {
      seen: ['Saved'], said: own('Saved'),
    }),
    one('the-words-inside-are-not-shown-twice', [
      render([line({ text: 'Paused' }, { inside: 'Paused' })]), read('seen'), text('Saved'),
    ], { readings: [{ seen: ['Paused'] }], seen: ['Saved'] }),
    one('words-inside-under-a-text-are-not-said', [
      render([line({ text: 'Paused' }, { inside: 'Loading' })]), inside('Ready'), pass(500),
    ], { seen: ['Paused'], said: [] }),
    one('say-without-text', [
      render([line({ say: 'Saved' })]), pass(500), read('seen', 'takesRoom', 'said'), say('Saved again'), pass(500),
    ], {
      readings: [{ seen: [''], takesRoom: [false], said: [] }], seen: [''], takesRoom: [false], said: own('Saved again'),
    }),

    one('a-text-taken-away-gives-the-words-inside', [
      render([line({ text: 'Paused' }, { inside: 'Loading' })]), change({ text: null }), pass(500),
    ], { seen: ['Loading'], said: own('Loading') }),
    one('an-empty-text-does-not-bring-back-the-words-inside', [
      render([line({ text: 'Paused' }, { inside: 'Paused' })]), text(''),
    ], { seen: [''], takesRoom: [false] }),
    one('the-text-set-by-script', [render(), set('text', 'Saving'), pass(500)], {
      seen: ['Saving'], said: own('Saving'),
    }),
    one('keep-room-set-by-script', [render([line({ text: '' })]), read('takesRoom'), set('keepRoom', true)], {
      readings: [{ takesRoom: [false] }], takesRoom: [true],
    }),

    // LS-2 Said.
    one('said-through-the-shared-region', [shared(), text('Saving'), pass(500)], {
      said: through('Saving'), politeness: ['polite'], sent: [sent('Saving')], lineLive: false,
    }),
    one('said-by-a-region-of-the-lines-without-a-shared-one', [render(), text('Saving'), pass(500)], {
      said: own('Saving'), politeness: ['polite'], emptyFirst: [true], regions: 1, lineLive: false,
    }),
    one('said-once', [render(), text('Saving'), pass(5000)], { said: own('Saving') }),
    one('heard-but-not-taken', [render([line()], { shared: 'listens' }), text('Saving'), pass(500)], {
      said: own('Saving'), sent: [sent('Saving')], emptyFirst: [true],
    }),
    one('two-lines-use-one-region', [
      render([line(), line({ text: 'Queued' }, { id: 'two' })]), text('Saving'), pass(1000), text('Running', 'two'), pass(1000),
    ], { said: own('Saving', 'Running'), regions: 1, emptyFirst: [true], lineLive: false }),

    one('said-in-the-language-of-the-line', [
      render([line({ text: 'Angehalten', lang: 'de' })]), text('Gespeichert'), pass(500),
    ], { said: own('Gespeichert'), saidIn: ['de'] }),
    one('said-in-the-language-of-what-stands-round-the-line', [
      render([line({ text: 'En pause' }, { around: 'fr' })]), text('En cours'), pass(500),
    ], { said: own('En cours'), saidIn: ['fr'] }),
    one('the-shared-region-gets-the-language', [
      shared([line({ text: 'Angehalten', lang: 'de' })]), text('Gespeichert'), pass(500),
    ], { said: through('Gespeichert'), saidIn: ['de'], sent: [sent('Gespeichert', 1, 'de')] }),
    one('the-words-of-say-are-in-the-language-of-the-line', [
      render([line({ text: '12 s', say: 'Läuft', lang: 'de' })]), say('Fertig'), pass(500),
    ], { said: own('Fertig'), saidIn: ['de'] }),
    one('without-a-language-none-is-named', [shared([line()], { lang: null }), text('Saving'), pass(500)], {
      said: through('Saving'), saidIn: [null], sent: [sent('Saving', 1, null)],
    }),
    one('the-language-of-one-line-does-not-stay-for-the-next', [
      render([line({ text: 'Angehalten', lang: 'de' }), line({ text: 'Queued' }, { id: 'two' })], { lang: null }),
      text('Gespeichert'), pass(1000), text('Running', 'two'), pass(1000),
    ], { said: own('Gespeichert', 'Running'), saidIn: ['de', null] }),
    one('a-changed-language-alone-says-nothing', [
      render(), change({ lang: 'fr' }), pass(500), read('said'), text('En cours'), pass(500),
    ], { readings: [{ said: [] }], said: own('En cours'), saidIn: ['fr'] }),

    // LS-3 Not said.
    one('the-first-text-is-not-said', [render(), pass(5000)], { seen: ['Paused'], said: [] }),
    one('say-first-says-it', [render([line({ text: 'Paused', 'say-first': true })]), pass(500)], {
      said: own('Paused'), emptyFirst: [true],
    }),
    one('say-first-says-the-words-of-say', [
      render([line({ text: '12 s', say: 'Working', 'say-first': true })]), pass(500),
    ], { seen: ['12 s'], said: own('Working') }),
    one('the-same-text-again-is-not-said', [render(), text('Saving'), pass(500), read('said'), text('Saving'), pass(500)], {
      readings: [{ said: own('Saving') }], seen: ['Saving'], said: own('Saving'),
    }),
    one('the-first-text-set-again-is-not-said', [render(), text('Paused'), pass(500)], { seen: ['Paused'], said: [] }),
    one('earlier-words-that-come-back-are-said', [
      render(), text('Saving'), pass(500), text('Paused'), pass(500),
    ], { said: own('Saving', 'Paused') }),
    one('an-empty-text-takes-back-what-waits', [
      idle(), settled, key, text('Saving'), pass(500), read('said', 'seen'), text(''), pass(3000),
    ], { readings: [{ said: [], seen: ['Saving'] }], seen: [''], said: [] }),
    one('an-empty-text-takes-back-from-the-shared-region', [
      shared(), text('Saving'), pass(50), read('said', 'sent'), text(''), pass(1000),
    ], { readings: [{ said: [], sent: [sent('Saving')] }], said: [], sent: [sent('Saving'), sent('')] }),
    one('an-empty-text-with-nothing-waiting-says-nothing', [
      render(), text('Saving'), pass(500), read('said'), text(''), pass(1000),
    ], { readings: [{ said: own('Saving') }], seen: [''], said: own('Saving') }),
    one('of-quick-changes-in-one-turn-the-latest', [
      render(), together(text('One'), text('Two'), text('Three')), pass(500),
    ], { seen: ['Three'], said: own('Three') }),
    one('of-quick-changes-the-shared-region-says-the-latest', [
      shared(), text('One'), pass(50), text('Two'), pass(50), text('Three'), pass(500),
    ], { said: through('Three'), sent: [sent('One'), sent('Two'), sent('Three')] }),

    one('words-that-come-back-in-one-turn-are-not-said', [
      render(), together(text('Saving'), text('Paused')), pass(500),
    ], { seen: ['Paused'], said: [] }),
    one('words-that-come-back-in-one-turn-are-not-sent', [
      shared(), together(text('Saving'), text('Paused')), pass(500),
    ], { seen: ['Paused'], said: [], sent: [] }),
    one('words-that-come-back-while-the-reader-is-busy-are-not-said', [
      idle(), settled, key, text('Saving'), read('said', 'seen'), text('Paused'), pass(3000),
    ], { readings: [{ said: [], seen: ['Saving'] }], seen: ['Paused'], said: [] }),
    one('the-words-said-last-that-come-back-are-not-said-again', [
      idle(), settled, text('Saving'), pass(2000), read('said'), key, text('Paused'), text('Saving'), pass(2000),
    ], { readings: [{ said: own('Saving') }], seen: ['Saving'], said: own('Saving') }),
    one('words-that-come-back-in-the-background-are-not-said', [
      idle(), settled, background, text('Saving'), pass(500), read('said', 'seen'), text('Paused'), back, pass(1300),
    ], { readings: [{ said: [], seen: ['Saving'] }], seen: ['Paused'], said: [] }),
    one('words-that-come-back-behind-a-dialog-are-not-said', [
      render([behind], { dialog: true }), openDialog(true), text('Saving'), pass(500), read('said', 'seen'),
      text('Paused'), pass(500), closeDialog, pass(500),
    ], { readings: [{ said: [], seen: ['Saving'] }], seen: ['Paused'], said: [] }),
    one('words-that-come-back-after-the-shared-region-got-others-are-said', [
      shared(), text('Saving'), pass(50), read('said', 'sent'), text('Paused'), pass(500),
    ], {
      readings: [{ said: [], sent: [sent('Saving')] }], said: through('Paused'), sent: [sent('Saving'), sent('Paused')],
    }),

    one('words-said-before-the-line-was-emptied-are-said-again', [
      render(), text('Saving'), pass(500), text(''), pass(500), read('said', 'seen'), text('Saving'), pass(500),
    ], { readings: [{ said: own('Saving'), seen: [''] }], seen: ['Saving'], said: own('Saving', 'Saving') }),
    one('words-taken-back-before-they-were-written-are-said-again', [
      shared(), text('Saving'), pass(50), text(''), pass(500), read('said', 'sent'), text('Saving'), pass(500),
    ], {
      readings: [{ said: [], sent: [sent('Saving'), sent('')] }], said: through('Saving'),
      sent: [sent('Saving'), sent(''), sent('Saving')],
    }),
    one('emptied-and-back-within-one-turn-says-nothing', [
      render(), text('Saving'), pass(500), read('said'), together(text(''), text('Saving')), pass(500),
    ], { readings: [{ said: own('Saving') }], seen: ['Saving'], said: own('Saving') }),

    one('say-first-set-by-script', [
      render([]), add(line({ text: 'Paused' }, { properties: { sayFirst: true } })), pass(500),
    ], { said: own('Paused') }),
    one('the-same-say-again-is-not-said', [
      render([line({ text: '3 s', say: 'Working' })]), say('Done'), pass(500), read('said'), say('Done'), pass(500),
    ], { readings: [{ said: own('Done') }], said: own('Done') }),
    one('an-empty-say-takes-back-what-waits', [
      idle({ say: 'Working' }), settled, key, say('Done'), pass(500), read('said'), say(''), pass(3000),
    ], { readings: [{ said: [] }], said: [] }),
    one('an-empty-say-takes-back-from-the-shared-region', [
      shared([line({ text: '3 s', say: 'Working' })]), say('Done'), pass(50), read('said', 'sent'), say(''), pass(500),
      read('said'), say('Done'), pass(500),
    ], {
      readings: [{ said: [], sent: [sent('Done')] }, { said: [] }], said: through('Done'),
      sent: [sent('Done'), sent(''), sent('Done')],
    }),
    one('the-first-words-are-said-after-the-line-was-emptied', [
      render(), text(''), pass(500), text('Paused'), pass(500),
    ], { seen: ['Paused'], said: own('Paused') }),

    // LS-4 Other words to say.
    one('say-set-and-taken-away-by-script', [
      render([line({ text: '3 s', say: 'Working' })]), set('say', 'Done'), pass(500), read('said'), set('say', null),
      pass(500),
    ], { readings: [{ said: own('Done') }], said: own('Done', '3 s') }),
    one('say-taken-away-over-the-same-words-says-nothing', [
      render([line({ text: 'Done', say: 'Working' })]), say('Done'), pass(500), read('said'), say(null), pass(500),
    ], { readings: [{ said: own('Done') }], said: own('Done') }),
    one('a-changed-text-under-say-is-not-said', [
      render([line({ text: '1 s', say: 'Working' })]), text('2 s'), pass(1000), text('3 s'), pass(1000),
    ], { seen: ['3 s'], said: [] }),
    one('a-changed-say-is-said', [render([line({ text: '3 s', say: 'Working' })]), say('Done'), pass(500)], {
      seen: ['3 s'], said: own('Done'),
    }),
    one('an-empty-say-is-never-said', [
      render([line({ text: 'Paused', say: 'Working' })]), say(''), pass(500), text('Saved'), pass(500),
    ], { seen: ['Saved'], said: [] }),
    one('an-empty-say-is-not-said-first', [
      render([line({ text: 'Paused', say: '', 'say-first': true })]), pass(500),
    ], { seen: ['Paused'], said: [] }),
    one('say-taken-away', [
      render([line({ text: '12 s', say: 'Working' })]), text('13 s'), pass(500), read('said'), say(null), pass(500),
      text('14 s'), pass(500),
    ], { readings: [{ said: [] }], said: own('13 s', '14 s') }),
    one('say-given-later', [render(), say('Waiting'), pass(500), text('Still paused'), pass(500)], {
      seen: ['Still paused'], said: own('Waiting'),
    }),

    // LS-5 Redraw.
    one('a-line-built-anew-with-the-same-words-says-nothing', [
      keyed(), text('Saving'), pass(500), rebuild(again({ text: 'Saving' })), pass(500),
    ], { seen: ['Saving'], said: own('Saving'), warned: false }),
    one('a-line-built-anew-with-other-words-says-them', [
      keyed(), text('Saving'), pass(500), rebuild(again({ text: 'Saved' })), pass(500),
    ], { seen: ['Saved'], said: own('Saving', 'Saved') }),
    one('a-line-built-anew-without-a-key-says-nothing', [
      render(), rebuild(line({ text: 'Saved' }, { id: 'new' })), pass(500),
    ], { seen: ['Saved'], said: [] }),
    one('the-new-line-comes-before-the-old-one-goes', [
      keyed(), rebuild(again({ text: 'Saved' }), 'new-first'), pass(500),
    ], { seen: ['Saved'], said: own('Saved'), warned: false }),
    one('waiting-words-are-taken-over', [
      keyed({ wait: 'idle' }), settled, key, text('Saving'), rebuild(again({ text: 'Saving', wait: 'idle' })), read('said'), pass(2000),
    ], { readings: [{ said: [] }], said: own('Saving') }),
    one('waiting-words-give-way-to-those-of-the-new-line', [
      keyed({ wait: 'idle' }), settled, key, text('Saving'), rebuild(again({ text: 'Saved', wait: 'idle' })), pass(2000),
    ], { seen: ['Saved'], said: own('Saved') }),
    one('a-new-line-that-brings-back-what-was-said-drops-what-waits', [
      keyed({ wait: 'idle' }), settled, key, text('Saving'), read('said', 'seen'),
      rebuild(again({ text: 'Paused', wait: 'idle' })), pass(2000),
    ], { readings: [{ said: [], seen: ['Saving'] }], seen: ['Paused'], said: [] }),
    one('waiting-words-are-kept-until-the-new-line-comes', [
      keyed({ wait: 'idle' }), settled, key, text('Saving'), remove(), pass(200), add(again({ text: 'Saving', wait: 'idle' })), pass(2000),
    ], { said: own('Saving') }),
    one('say-first-says-nothing-again-for-a-known-key', [
      keyed({ 'say-first': true }), pass(500), read('said'), rebuild(again({ text: 'Paused', 'say-first': true })), pass(500),
    ], { readings: [{ said: own('Paused') }], said: own('Paused') }),
    one('a-key-long-gone-still-counts', [
      keyed(), text('Saving'), pass(500), remove(), pass(600000), add(again({ text: 'Saved' })), pass(500),
    ], { said: own('Saving', 'Saved') }),
    one('the-last-hundred-keys-are-kept', [
      keyed(), remove(), otherKeys(99), add(again({ text: 'Saved' })), pass(500),
    ], { said: own('Saved') }),
    one('an-older-key-is-forgotten', [
      keyed(), remove(), otherKeys(100), add(again({ text: 'Saved' })), pass(500),
    ], { seen: ['Saved'], said: [] }),
    one('two-lines-with-one-key', [
      render([line({ text: 'Paused', key: 'job' }), line({ text: 'Queued', key: 'job' }, { id: 'two' })]), read('warned'),
      remove(), remove('two'), add(again({ text: 'Paused' })), pass(500),
    ], { readings: [{ warned: true }], said: [], warned: true }),

    one('rows-that-change-places-say-nothing', [
      render(rows()), together(text('Queued'), text('Paused', 'two'), change({ key: 'b' }), change({ key: 'a' }, 'two')),
      pass(500),
    ], { seen: ['Queued', 'Paused'], said: [], warned: false }),
    one('rows-that-change-places-say-nothing-when-the-keys-are-written-first', [
      render(rows()), together(change({ key: 'b' }), change({ key: 'a' }, 'two'), text('Queued'), text('Paused', 'two')),
      pass(500),
    ], { seen: ['Queued', 'Paused'], said: [], warned: false }),
    one('a-row-with-new-words-among-rows-that-change-places', [
      shared(rows()), text('Saving'), pass(500), text('Loading', 'two'), pass(500),
      together(text('Running'), change({ key: 'b' }), text('Saving', 'two'), change({ key: 'a' }, 'two')), pass(500),
    ], {
      seen: ['Running', 'Saving'], said: through('Saving', 'Loading', 'Running'),
      sent: [sent('Saving'), sent('Loading', 2), sent('Running', 2)], warned: false,
    }),

    one('the-key-set-by-script', [
      keyed(), text('Saving'), pass(500), rebuild(line({}, { id: 'new', properties: { key: 'job', text: 'Saved' } })),
      pass(500),
    ], { seen: ['Saved'], said: own('Saving', 'Saved') }),
    one('a-line-given-a-new-key-says-nothing', [
      keyed(), together(change({ key: 'other' }), text('Saved')), pass(500),
    ], { seen: ['Saved'], said: [] }),

    // LS-6 It waits.
    one('wait-set-by-script', [
      render(), set('wait', 'idle'), settled, key, text('Saving'), pass(900), read('said'), pass(400),
    ], { readings: [{ said: [] }], said: own('Saving') }),
    one('a-later-line-waits-for-a-use-before-it-came', [
      render(), settled, key, pass(200), add(line({ text: 'Queued', wait: 'idle', 'say-first': true }, { id: 'new' })),
      pass(500), read('said'), pass(1000),
    ], { readings: [{ said: [] }], said: own('Queued') }),
    one('after-a-key-it-waits-a-second', [idle(), settled, key, text('Saving'), pass(900), read('said'), pass(400)], {
      readings: [{ said: [] }], said: own('Saving'),
    }),
    one('after-a-press-it-waits-a-second', [idle(), settled, press, text('Saving'), pass(900), read('said'), pass(400)], {
      readings: [{ said: [] }], said: own('Saving'),
    }),
    one('after-scrolling-it-waits-a-second', [idle(), settled, scroll, text('Saving'), pass(900), read('said'), pass(400)], {
      readings: [{ said: [] }], said: own('Saving'),
    }),
    one('the-shared-region-gets-it-after-the-rest', [
      idle({}, { shared: 'takes' }), settled, key, text('Saving'), pass(900), read('said', 'sent'), pass(400),
    ], { readings: [{ said: [], sent: [] }], said: through('Saving'), sent: [sent('Saving')] }),
    one('a-mouse-that-only-moves-does-not-count', [idle(), settled, move, text('Saving'), move, pass(300)], {
      said: own('Saving'),
    }),
    one('a-reader-at-rest-is-not-waited-for', [idle(), pass(2000), text('Saving'), pass(300)], { said: own('Saving') }),
    one('the-second-counts-from-the-last-use', [
      idle(), settled, key, text('Saving'), pass(600), key, pass(900), read('said'), pass(400),
    ], { readings: [{ said: [] }], said: own('Saving') }),
    one('later-words-replace-the-waiting-ones', [
      idle(), settled, key, text('One'), pass(500), key, text('Two'), pass(500), key, pass(1500),
    ], { said: own('Two') }),
    one('after-thirty-seconds-it-is-said-all-the-same', [
      idle(), settled, key, text('Saving'), ...typing(36, 800), read('said'), ...typing(2, 800),
    ], { readings: [{ said: [] }], said: own('Saving') }),
    one('new-words-do-not-start-the-thirty-seconds-again', [
      idle(), settled, key, text('One'), ...typing(12, 800), text('Two'), ...typing(12, 800), text('Three'), ...typing(12, 800),
      read('said'), ...typing(2, 800),
    ], { readings: [{ said: [] }], said: own('Three') }),
    one('without-wait-the-reader-is-not-waited-for', [render(), key, text('Saving'), pass(300)], { said: own('Saving') }),
    one('in-the-background-the-words-wait', [
      idle(), settled, background, text('One'), pass(1000), text('Two'), pass(60000), read('said'), back, pass(1300),
    ], { readings: [{ said: [] }], said: own('Two') }),

    one('a-first-line-that-says-first-waits-for-a-reader-who-was-busy-before', [
      render([]), key, pass(200), add(line({ text: 'Paused', wait: 'idle', 'say-first': true })), pass(500), read('said'),
      pass(1000),
    ], { readings: [{ said: [] }], said: own('Paused') }),
    one('a-first-line-that-changes-at-once-waits-for-a-reader-who-was-busy-before', [
      render([]), key, pass(200), add(line({ text: 'Paused', wait: 'idle' })), text('Saving'), pass(500), read('said'),
      pass(1000),
    ], { readings: [{ said: [] }], said: own('Saving') }),

    // LS-7 Polite, never at once.
    one('words-about-an-error-are-polite', [render(), text('Upload failed'), pass(500)], {
      said: own('Upload failed'), politeness: ['polite'],
    }),
    one('polite-while-another-source-speaks', [shared(), other, text('Saving'), pass(500)], {
      said: through('Not saved', 'Saving'), politeness: ['polite', 'polite'],
    }),
    one('two-lines-at-one-time', [
      render([line(), line({ text: 'Queued' }, { id: 'two' })]), together(text('Saving'), text('Running', 'two')), pass(2000),
    ], { saidByWords: own('Running', 'Saving'), politeness: ['polite', 'polite'], regions: 1 }),

    // LS-8 Without script.
    one('without-script-the-words-inside-are-seen', [
      render([line({}, { inside: 'Paused' })], { script: 'not run' }), pass(500),
    ], { seen: ['Paused'], takesRoom: [true], said: [] }),
    one('without-script-the-words-inside-are-seen-beside-a-text', [
      render([line({ text: 'Paused' }, { inside: 'Paused since noon' })], { script: 'not run' }),
    ], { seen: ['Paused since noon'] }),

    // LS-9 Modal dialogs.
    one('in-a-modal-dialog-it-is-said-inside-it', [
      render([within], { dialog: true }), openDialog(true), text('Saving', 'in'), pass(500),
    ], { said: own('Saving'), unheard: [] }),
    one('in-a-modal-dialog-the-region-outside-is-not-used', [
      shared([within], { dialog: true }), openDialog(true), text('Saving', 'in'), pass(500),
    ], { said: own('Saving'), unheard: [] }),
    one('behind-a-modal-dialog-the-latest-words-wait', [
      render([behind], { dialog: true }), openDialog(true), text('Saving'), pass(500), text('Saved'), pass(5000),
      read('said', 'seen'), closeDialog, pass(500),
    ], { readings: [{ said: [], seen: ['Saved'] }], said: own('Saved'), unheard: [] }),
    one('behind-a-modal-dialog-with-a-shared-region', [
      shared([behind], { dialog: true }), openDialog(true), text('Saving'), pass(500), text('Saved'), pass(5000),
      read('said'), closeDialog, pass(500),
    ], { readings: [{ said: [] }], said: through('Saved'), unheard: [] }),
    one('behind-a-dialog-that-is-not-modal-it-does-not-wait', [
      render([behind], { dialog: true }), openDialog(false), text('Saving'), pass(500),
    ], { said: own('Saving'), unheard: [] }),
    one('one-line-in-the-dialog-and-one-behind-it', [
      render([behind, within], { dialog: true }), openDialog(true), text('Behind'), text('Inside', 'in'), pass(500),
      read('said'), closeDialog, pass(500),
    ], { readings: [{ said: own('Inside') }], said: own('Inside', 'Behind'), unheard: [] }),

    one('behind-a-dialog-in-a-shadow-tree-it-waits', [
      render([behind], { dialog: 'shadow' }), openDialog(true), text('Saving'), pass(2000), read('said', 'seen'),
      closeDialog, pass(500),
    ], { readings: [{ said: [], seen: ['Saving'] }], said: own('Saving'), unheard: [] }),

    one('behind-a-dialog-that-another-part-opens', [
      render([behind], { dialog: true }), openFromAPart, text('Saving'), pass(2000), read('said', 'seen'), closeDialog,
      pass(500),
    ], { readings: [{ said: [], seen: ['Saving'] }], said: own('Saving'), unheard: [] }),

    // LS-10 A connection: the tone and its sign, and what is said.
    one('each-tone-has-its-sign', [
      render(tones.map((word) => line({ text: 'Live', tone: word }, { id: word }))),
    ], { sign: tones, signsApart: true, told: tones.map(() => 'Live'), seen: tones.map(() => 'Live'), warned: false }),
    one('a-line-without-a-tone-has-no-sign', [
      render([line({ text: 'Live', tone: 'neutral' }), line({ text: 'Live' }, { id: 'two' })]),
    ], { sign: ['neutral', ''], signsApart: true, told: ['Live', 'Live'], warned: false }),
    one('a-tone-taken-away-takes-the-sign', [toned('success'), read('sign'), tone(null), pass(500)], {
      readings: [{ sign: ['success'] }], sign: [''], told: ['Live'], warned: false, said: [],
    }),
    one('a-tone-changed-to-an-unknown-word-gives-none', [toned('success'), read('sign', 'warned'), tone('danger'), pass(500)], {
      readings: [{ sign: ['success'], warned: false }], sign: [''], seen: ['Live'], told: ['Live'], warned: true, said: [],
    }),
    one('an-unknown-tone-from-the-start', [
      render([line({ text: 'Live', tone: 'bright' }), line({ text: 'Live', tone: 'neutral' }, { id: 'two' })]),
    ], { sign: ['', 'neutral'], signsApart: true, told: ['Live', 'Live'], warned: true }),
    one('a-second-unknown-word-gives-no-sign-either', [toned('bright'), read('tonesTold'), tone('bright'), tone('danger'), pass(500)], {
      readings: [{ tonesTold: ['bright'] }], sign: [''], tonesTold: ['bright', 'danger'],
    }),
    one('the-tone-set-by-script', [toned('success'), read('sign'), set('tone', 'warning'), pass(500)], {
      readings: [{ sign: ['success'] }], sign: ['warning'], said: [],
    }),
    one('an-emptied-line-draws-no-sign', [toned('success'), read('sign'), text('')], {
      readings: [{ sign: ['success'] }], sign: [''], takesRoom: [false],
    }),
    one('a-changed-tone-alone-says-nothing', [toned('success'), read('sign'), tone('warning'), pass(5000)], {
      readings: [{ sign: ['success'] }], sign: ['warning'], said: [],
    }),
    one('a-changed-tone-alone-sends-nothing', [shared([line({ text: 'Live', tone: 'success' })]), tone('warning'), pass(500)], {
      sign: ['warning'], said: [], sent: [],
    }),
    one('a-change-of-text-and-tone-in-one-turn-says-the-words-once', [
      toned('success'), together(text(lost), tone('warning')), pass(500),
    ], { sign: ['warning'], said: own(lost) }),
    one('a-tone-that-comes-after-the-words-says-nothing-more', [
      toned('success'), text(lost), pass(500), read('said', 'sign'), tone('warning'), pass(500),
    ], { readings: [{ said: own(lost), sign: ['success'] }], sign: ['warning'], said: own(lost) }),
    one('words-that-wait-stay-when-only-the-tone-changes', [
      idle({ tone: 'success' }), settled, key, text('Saving'), pass(300), tone('warning'), pass(300), read('said', 'sign'),
      pass(1000),
    ], { readings: [{ said: [], sign: ['warning'] }], said: own('Saving') }),
    one('words-at-the-shared-region-stay-when-only-the-tone-changes', [
      shared([line({ text: 'Live', tone: 'success' })]), text(lost), pass(50), tone('warning'), pass(500),
    ], { sign: ['warning'], said: through(lost), sent: [sent(lost)] }),
    one('a-line-built-anew-with-another-tone-says-nothing', [
      keyed({ tone: 'success' }), read('sign'), rebuild(again({ text: 'Paused', tone: 'warning' })), pass(500),
    ], { readings: [{ sign: ['success'] }], sign: ['warning'], said: [] }),
    one('lost-and-live-again-are-each-said-once', [
      toned('neutral', 'Connecting'), pass(2000), read('said', 'sign'), together(text(lost), tone('warning')), pass(5000),
      read('said', 'sign'), together(text(lost), tone('warning')), pass(5000), together(text('Live'), tone('success')), pass(500),
    ], {
      readings: [{ said: [], sign: ['neutral'] }, { said: own(lost), sign: ['warning'] }], seen: ['Live'], sign: ['success'],
      said: own(lost, 'Live'),
    }),

    // PP-3 and PP-5: long words.
    one('a-long-word-in-the-text', [render([line({ text: longWord })], { room: 'narrow' })], {
      sideways: false, inPlace: true, cutOff: [], seen: [longWord],
    }),
    one('a-long-word-inside-the-tag', [render([line({}, { inside: longWord })], { room: 'narrow' })], {
      sideways: false, inPlace: true, cutOff: [], seen: [longWord],
    }),
  ],
};
