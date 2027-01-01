/**
 * Behavioral conformance vectors for the file field (FF-1 to FF-7, with the field rules IN-1 to IN-5, IN-7, IN-8 and
 * IN-10 that it takes over). Steps and keys: `file-field-harness-contract.md`.
 */
import type { ConformanceStep, ConformanceVectorSuite } from './schema.js';

const contract = '@webeverything/file-field';

type Attributes = Record<string, string | boolean | null>;
type File = { name: string; type: string; size: number };

const file = (name: string, type: string, size: number): File => ({ name, type, size });
const pdf = file('report.pdf', 'application/pdf', 1000);
const notes = file('notes.txt', 'text/plain', 200);
const photo = file('photo.png', 'image/png', 3000);
/** One byte more than 5 MB. */
const big = file('scan.pdf', 'application/pdf', 5000001);
/** Exactly 5 MB. */
const exact = file('exact.pdf', 'application/pdf', 5000000);
const unknown = file('data.bin', '', 100);
/** No slash: it stands between the parts of a path, so no name that the dialog gives holds one. */
const marked = file('<b>bold.txt', 'text/plain', 10);
const longFile = file(`${'annual-report-of-all-departments-'.repeat(5)}final.pdf`, 'application/pdf', 100);
/** A name with two line breaks in it, and the same name as it is to be seen. */
const broken = file('first\rsecond\nthird.txt', 'text/plain', 10);
const brokenSeen = 'first second third.txt';
/** A name with a character that turns the direction of writing, and the same name as it is to be seen. */
const turned = file('invoice\u202Efdp.exe', 'application/octet-stream', 10);
const turnedSeen = 'invoice\uFFFDfdp.exe';
/** Every character that turns the direction of writing, each between two letters. */
const turning = ['\u202A', '\u202B', '\u202C', '\u202D', '\u202E', '\u2066', '\u2067', '\u2068', '\u2069', '\u200E', '\u200F', '\u061C'];
const between = (signs: string[]) => `${signs.map((sign, i) => 'abcdefghijkl'[i] + sign).join('')}m.exe`;
const allTurned = file(between(turning), 'application/octet-stream', 10);
const allSeen = between(turning.map(() => '\uFFFD'));
/** A name in Hebrew letters: "report 2". */
const hebrew = file('\u05D3\u05D5\u05D7 2.pdf', 'application/pdf', 10);

const render = (attributes: Attributes = {}, page: Record<string, unknown> = {}): ConformanceStep => ({
  do: 'render', attributes: { label: 'Attachment', name: 'attachment', ...attributes }, ...page,
});
const importer = (attributes: Attributes = {}, page: Record<string, unknown> = {}): ConformanceStep => (
  render({ label: 'Import', name: 'import', as: 'button', ...attributes }, page));
const choose = (...files: File[]): ConformanceStep => ({ do: 'choose', files });
const chooseByKeys = (...files: File[]): ConformanceStep => ({ do: 'choose', files, by: 'keys' });
const pressLabel = (...files: File[]): ConformanceStep => ({ do: 'pressLabel', files });
const dismiss: ConformanceStep = { do: 'dismiss' };
const focus: ConformanceStep = { do: 'focus' };
const leave: ConformanceStep = { do: 'leave' };
const clear: ConformanceStep = { do: 'clear' };
const set = (value: string): ConformanceStep => ({ do: 'set', value });
const reset: ConformanceStep = { do: 'reset' };
const submit: ConformanceStep = { do: 'submit' };
const takeAway: ConformanceStep = { do: 'press', button: 'take-away' };
const takeAwayByKeys: ConformanceStep = { do: 'press', button: 'take-away', by: 'keys' };
const pressMenu: ConformanceStep = { do: 'pressMenu' };
const change = (attributes: Attributes): ConformanceStep => ({ do: 'change', attributes });
const read = (...of: string[]): ConformanceStep => ({ do: 'read', of });

const help = 'PDF files from this year';
const error = 'Send the signed form';
const long = 'A very long label for a file that does not fit into a narrow place, however hard it tries';
const fileLimit = '5000000';
const pair = ['input', 'change'];
const twice = ['input', 'change', 'input', 'change'];
const names = (...files: File[]) => files.map((one) => one.name);
const ownWords = ['No file chosen', 'No files chosen'];

const field = (id: string, steps: ConformanceStep[], expect: Record<string, unknown>) => {
  const deep = Object.keys(expect).filter((k) => typeof expect[k] === 'object' && expect[k] !== null);
  return {
    id: `file-field/field/${id}`,
    contract,
    steps,
    expect: { ...expect, matchers: Object.fromEntries(deep.map((k) => [k, 'deep-equal' as const])) },
    observeVia: Object.keys(expect),
  };
};

export const fileFieldSuite: ConformanceVectorSuite = {
  standard: 'file-field',
  contract,
  vectors: [
    // FF-1: the same field
    field('label-seen', [render()], {
      native: true, name: 'Attachment', labelSeen: true, warned: false, drawnAs: 'field',
    }),
    field('label-pressed', [render(), pressLabel(pdf)], { files: [pdf], events: pair }),
    field('label-hidden', [render({ 'label-hidden': true })], { name: 'Attachment', labelSeen: false, warned: false }),
    field('label-missing', [{ do: 'render', attributes: { name: 'attachment' } }], { warned: true }),
    field('help-seen-and-told', [render({ help })], {
      text: [help], seenBelow: [help], descriptionHas: [help], invalid: false,
    }),
    field('help-and-error-told', [render({ help, error })], {
      text: [help, error], descriptionHas: [help, error], invalid: true,
    }),
    field('error-comes-while-in-field', [render({ help }), focus, change({ error }), change({ help: 'One file only' })], {
      announced: [{ words: error, politeness: 'polite' }], focused: 'field', text: ['One file only'],
    }),
    field('error-taken-away', [render({ help, error }), read('invalid'), change({ error: null })], {
      readings: [{ invalid: true }], noText: [error], notSaid: [error], invalid: false, text: [help],
    }),
    field('required-not-wrong-at-start', [render({ required: true }), focus], {
      requiredTold: true, requiredSeen: true, invalid: false,
    }),
    field('required-wrong-after-leaving', [render({ required: true }), focus, leave], {
      invalid: true, valid: false, checkPasses: false,
    }),
    field('required-wrong-after-trying-to-send', [render({ required: true }), submit], {
      submits: [null], invalid: true,
    }),
    field('required-right-with-a-file', [
      render({ required: true }), focus, leave, read('invalid'), choose(pdf), submit,
    ], { readings: [{ invalid: true }], invalid: false, valid: true, submits: [{ attachment: ['report.pdf'] }] }),
    field('required-taken-away', [
      render({ required: true }), focus, leave, read('invalid', 'requiredTold'), change({ required: null }),
    ], {
      readings: [{ invalid: true, requiredTold: true }], invalid: false, requiredTold: false, requiredSeen: false,
    }),
    field('sent-under-its-name', [render(), choose(pdf), read('sent'), change({ name: 'proof' })], {
      readings: [{ sent: { attachment: ['report.pdf'] } }], sent: { proof: ['report.pdf'] },
    }),
    field('disabled-takes-no-file', [render({ disabled: true }), focus, choose(pdf)], {
      files: [], sent: {}, focused: null, events: [], tabStops: [],
    }),
    field('disabled-later', [
      render(), choose(pdf), read('sent'), leave, change({ disabled: true }), focus,
    ], { readings: [{ sent: { attachment: ['report.pdf'] } }], sent: {}, focused: null, files: [pdf] }),
    field('enabled-again', [
      render({ disabled: true }), choose(pdf), read('files'), change({ disabled: null }), choose(notes),
    ], { readings: [{ files: [] }], files: [notes], sent: { attachment: ['notes.txt'] } }),
    field('read-only-warns', [render(), read('warned'), change({ readonly: true }), choose(pdf)], {
      readings: [{ warned: false }], warned: true, files: [pdf], sent: { attachment: ['report.pdf'] },
    }),
    field('one-stop-for-tab', [render()], { tabStops: ['field'], buttons: [] }),
    field('dialog-asks-as-the-page-says', [
      render({ accept: '.pdf,image/*', multiple: true, capture: 'environment' }),
    ], { dialogAsks: { accept: '.pdf,image/*', multiple: true, capture: 'environment' } }),
    field('dialog-asks-anew-after-a-change', [
      render(), read('dialogAsks'), change({ accept: '.pdf', multiple: true, capture: 'user' }),
    ], {
      readings: [{ dialogAsks: { accept: '', multiple: false, capture: '' } }],
      dialogAsks: { accept: '.pdf', multiple: true, capture: 'user' },
    }),
    field('other-attributes-reach-the-input', [render({ 'data-row': '1' }), change({ 'data-row': '2' })], {
      onInput: { 'data-row': '2' },
    }),
    field('words-change-after-a-choice', [
      render(), choose(pdf), focus, change({ label: 'Proof' }), change({ help }),
    ], { name: 'Proof', text: [help], files: [pdf], nameLines: ['report.pdf'], focused: 'field', events: pair }),
    field('focus-is-seen', [render(), focus], { focused: 'field', focusSeen: true }),
    field('no-words-of-the-platform', [render({ multiple: true }), read('noText', 'notSaid'), choose(pdf, notes)], {
      readings: [{ noText: ownWords, notSaid: ownWords }], noText: ['2 files'], notSaid: ['2 files'],
    }),

    // FF-2: what is chosen
    field('one-file', [render(), choose(pdf)], {
      files: [pdf], value: 'report.pdf', nameLines: ['report.pdf'], toldHas: ['report.pdf'], events: pair,
      noText: ['fakepath'], notSaid: ['fakepath'],
    }),
    field('several-files', [render({ multiple: true }), choose(pdf, notes, photo)], {
      files: [pdf, notes, photo], value: 'report.pdf', nameLines: names(pdf, notes, photo),
      toldHas: names(pdf, notes, photo), sent: { attachment: names(pdf, notes, photo) },
    }),
    field('name-with-markup', [render(), choose(marked)], {
      nameLines: [marked.name], toldHas: [marked.name], value: marked.name,
    }),
    field('very-long-name-in-a-narrow-place', [render({}, { room: 'narrow' }), choose(longFile)], {
      nameLines: [longFile.name], sideways: false, inPlace: true,
    }),
    field('long-label-in-a-narrow-place', [render({ label: long }, { room: 'narrow' })], {
      name: long, sideways: false, inPlace: true,
    }),
    field('new-choice-replaces-the-names', [render(), choose(pdf), read('nameLines'), choose(notes)], {
      readings: [{ nameLines: ['report.pdf'] }], files: [notes], value: 'notes.txt', nameLines: ['notes.txt'],
      noText: ['report.pdf'], notSaid: ['report.pdf'],
    }),
    field('chosen-by-keys', [render(), focus, chooseByKeys(pdf)], { files: [pdf], events: pair }),

    // FF-3: the page can only empty it
    field('clear-takes-the-files-away', [render(), choose(pdf), read('files', 'value'), clear], {
      readings: [{ files: [pdf], value: 'report.pdf' }], files: [], value: '', nameLines: [], sent: {}, events: pair,
      buttons: [],
    }),
    field('empty-value-takes-the-files-away', [render(), choose(pdf), read('files'), set('')], {
      readings: [{ files: [pdf] }], files: [], value: '', nameLines: [], sent: {}, events: pair, warned: false,
    }),
    field('another-text-changes-nothing', [render(), choose(pdf), read('warned'), set('other.txt')], {
      readings: [{ warned: false }], warned: true, files: [pdf], value: 'report.pdf', events: pair,
    }),
    field('the-same-name-changes-nothing-and-warns', [render(), choose(pdf), read('warned'), set('report.pdf')], {
      readings: [{ warned: false }], warned: true, files: [pdf], value: 'report.pdf',
    }),
    field('a-text-into-an-empty-field', [render(), read('warned'), set('other.txt')], {
      readings: [{ warned: false }], warned: true, files: [], value: '', events: [],
    }),
    field('reset-empties-it', [render(), choose(pdf), read('files'), reset], {
      readings: [{ files: [pdf] }], files: [], value: '', nameLines: [], sent: {}, events: pair, buttons: [],
    }),
    field('clear-on-an-empty-field', [render(), clear], { files: [], events: [], warned: false }),
    field('clear-ends-the-fault', [render({ accept: '.pdf' }), choose(notes), read('invalid'), clear], {
      readings: [{ invalid: true }], invalid: false, noText: ['notes.txt'],
    }),
    field('reset-ends-the-fault', [render({ accept: '.pdf' }), choose(notes), read('invalid'), reset], {
      readings: [{ invalid: true }], invalid: false, noText: ['notes.txt'],
    }),

    // FF-4: a file that doesn't fit
    field('ending-does-not-fit', [render({ accept: '.pdf' }), choose(notes)], {
      files: [notes], invalid: true, valid: false, checkPasses: false, wrongWords: ['notes.txt'],
      descriptionHas: ['notes.txt'], saidAllowed: ['pdf'],
    }),
    field('ending-fits-in-any-case', [render({ accept: '.pdf' }), choose(file('SCAN.PDF', 'application/pdf', 10))], {
      invalid: false, valid: true,
    }),
    field('type-does-not-fit', [render({ accept: 'application/pdf' }), choose(notes)], {
      invalid: true, wrongWords: ['notes.txt'], saidAllowed: ['pdf'],
    }),
    field('type-fits-without-an-ending', [
      render({ accept: 'application/pdf' }), choose(file('report', 'application/pdf', 10)),
    ], { invalid: false }),
    field('any-image-fits', [render({ accept: 'image/*' }), choose(photo)], { invalid: false }),
    field('not-an-image', [render({ accept: 'image/*' }), choose(notes)], {
      invalid: true, wrongWords: ['notes.txt'], saidAllowed: ['image'],
    }),
    field('each-file-fits-one-of-the-list', [
      render({ accept: '.pdf,image/png', multiple: true }), choose(pdf, photo),
    ], { invalid: false, valid: true }),
    field('one-of-two-does-not-fit', [render({ accept: '.pdf', multiple: true }), choose(pdf, notes)], {
      invalid: true, files: [pdf, notes], wrongWords: ['notes.txt'],
    }),
    field('two-bad-files-both-named', [render({ accept: '.pdf', multiple: true }), choose(notes, photo)], {
      invalid: true, wrongWords: ['notes.txt', 'photo.png'],
    }),
    field('exactly-the-largest-size', [render({ 'max-size': fileLimit }), choose(exact), submit], {
      invalid: false, valid: true, submits: [{ attachment: ['exact.pdf'] }],
    }),
    field('one-byte-too-large', [render({ 'max-size': fileLimit }), choose(big)], {
      invalid: true, valid: false, files: [big], wrongWords: ['scan.pdf', '5 MB'], descriptionHas: ['5 MB'],
    }),
    field('one-of-two-too-large', [render({ 'max-size': fileLimit, multiple: true }), choose(pdf, big)], {
      invalid: true, wrongWords: ['scan.pdf', '5 MB'],
    }),
    field('size-is-rounded-down', [
      render({ 'max-size': '5999999' }), choose(file('wide.pdf', 'application/pdf', 7000000)),
    ], { wrongWords: ['5999999 B'], noText: ['6 MB'] }),
    // One byte above a limit that is no round size: the limit itself is compared, not the size that is said.
    field('one-byte-above-a-limit-that-is-not-round', [
      render({ 'max-size': '5999999' }), choose(file('wide.pdf', 'application/pdf', 6000000)),
    ], { invalid: true, valid: false }),
    field('size-in-thousands', [render({ 'max-size': '2000' }), choose(file('a.txt', 'text/plain', 2001))], {
      wrongWords: ['2 kB'],
    }),
    field('max-size-that-is-no-number', [render({ 'max-size': 'large' }), choose(big)], {
      warned: true, invalid: false, valid: true,
    }),
    field('max-size-of-zero', [render({ 'max-size': '0' }), choose(pdf)], { warned: true, invalid: false }),
    field('max-size-below-one', [render({ 'max-size': '0.5' }), choose(pdf)], { warned: true, invalid: false }),
    field('max-size-of-one', [render({ 'max-size': '1' }), choose(pdf)], {
      warned: false, invalid: true, wrongWords: ['1 B'],
    }),
    field('unknown-kind-with-endings-only', [render({ accept: '.pdf' }), choose(unknown)], {
      invalid: true, wrongWords: ['data.bin'],
    }),
    field('unknown-kind-with-a-type', [render({ accept: 'application/pdf' }), choose(unknown)], { invalid: false }),
    field('unknown-kind-with-a-type-among-endings', [render({ accept: '.pdf,image/*' }), choose(unknown)], {
      invalid: false, valid: true,
    }),
    // One kind has several names: a voice memo comes as audio/x-m4a from one browser and as audio/mp4 from another.
    field('another-name-of-a-kind-with-its-ending', [
      render({ accept: 'audio/mp4' }), choose(file('memo.m4a', 'audio/x-m4a', 10)), submit,
    ], { invalid: false, valid: true, submits: [{ attachment: ['memo.m4a'] }] }),
    field('another-name-of-a-kind-with-another-ending', [
      render({ accept: 'audio/mp4' }), choose(file('memo.txt', 'audio/x-no-such-kind', 10)),
    ], { invalid: true, wrongWords: ['memo.txt'] }),
    field('a-known-wrong-kind-with-a-fitting-ending', [
      render({ accept: 'application/pdf' }), choose(file('scan.pdf', 'text/plain', 10)),
    ], { invalid: true, wrongWords: ['scan.pdf'] }),
    field('unknown-kind-with-a-fitting-ending', [render({ accept: '.pdf' }), choose(file('a.pdf', '', 10))], {
      invalid: false,
    }),
    field('page-error-wins', [
      render({ 'max-size': fileLimit, error }), choose(big), submit,
    ], { wrongWords: [error], noText: ['5 MB'], descriptionHas: [error], invalid: true, submits: [null] }),
    field('not-sent-with-a-bad-file', [render({ accept: '.pdf' }), choose(notes), submit], {
      submits: [null], invalid: true,
    }),
    field('right-again-after-a-good-choice', [
      render({ accept: '.pdf' }), choose(notes), read('invalid'), choose(pdf), submit,
    ], {
      readings: [{ invalid: true }], invalid: false, noText: ['notes.txt'],
      submits: [{ attachment: ['report.pdf'] }],
    }),
    field('accept-narrowed-after-the-choice', [
      render(), choose(notes), read('invalid'), change({ accept: '.pdf' }),
    ], { readings: [{ invalid: false }], invalid: true, wrongWords: ['notes.txt'], files: [notes] }),
    field('accept-widened-after-the-choice', [
      render({ accept: '.pdf' }), choose(notes), read('invalid'), change({ accept: '.pdf,.txt' }),
    ], { readings: [{ invalid: true }], invalid: false, wrongShown: false, valid: true }),
    field('max-size-lowered-after-the-choice', [
      render(), choose(big), read('invalid'), change({ 'max-size': fileLimit }),
    ], { readings: [{ invalid: false }], invalid: true, wrongWords: ['5 MB'] }),
    field('max-size-raised-after-the-choice', [
      render({ 'max-size': fileLimit }), choose(big), read('invalid'), change({ 'max-size': '6000000' }),
    ], { readings: [{ invalid: true }], invalid: false, wrongShown: false, valid: true }),
    field('fault-said-once-while-in-field', [render({ 'max-size': fileLimit }), focus, choose(big)], {
      politely: ['5 MB'],
    }),

    field('every-kind-next-to-other-entries', [
      render({ accept: '.pdf, */* ', multiple: true }), choose(notes, photo),
    ], { files: [notes, photo], invalid: false, valid: true, wrongShown: false }),
    field('every-kind-alone-with-an-unknown-kind', [
      render({ accept: '*/*', multiple: true }), choose(unknown, notes),
    ], { files: [unknown, notes], invalid: false, valid: true, wrongShown: false }),
    field('right-again-after-a-refused-name-with-a-line-break', [
      render({ accept: '.pdf' }), choose(broken), read('invalid', 'nameLines', 'wrongWords'), choose(pdf), submit,
    ], {
      readings: [{ invalid: true, nameLines: [brokenSeen], wrongWords: [brokenSeen] }], invalid: false, wrongShown: false,
      nameLines: ['report.pdf'], submits: [{ attachment: ['report.pdf'] }], wrongWords: [],
    }),
    field('turning-characters-in-the-list-of-names', [render(), choose(allTurned)], {
      files: [allTurned], value: allTurned.name, nameLines: [allSeen], noText: turning, namesReadable: [allSeen],
    }),
    field('turning-characters-in-the-words-about-a-refused-file', [render({ accept: '.pdf' }), choose(turned)], {
      files: [turned], value: turned.name, invalid: true, wrongWords: [turnedSeen], noText: ['\u202E'],
      namesReadable: [turnedSeen], wordsInOrder: [turnedSeen],
    }),
    field('name-in-hebrew-letters', [render({ accept: '.txt' }), choose(hebrew)], {
      files: [hebrew], nameLines: [hebrew.name], wrongWords: [hebrew.name], namesReadable: [hebrew.name],
      wordsInOrder: [hebrew.name],
    }),

    // FF-1: what isn't seen takes no press
    field('menu-beside-the-field', [render({}, { menu: 'beside' }), pressMenu, choose(pdf)], {
      menuPressed: ['above', 'right', 'below', 'left'], files: [pdf], events: pair,
    }),
    field('menu-over-the-field', [render({}, { menu: 'over' }), pressMenu], {
      menuPressed: ['over'], files: [], events: [],
    }),
    field('menu-beside-the-one-button', [importer({}, { menu: 'beside' }), pressMenu, choose(pdf)], {
      menuPressed: ['above', 'right', 'below', 'left'], files: [pdf], events: pair,
    }),

    // FF-4: told before the page hears input
    field('refused-file-not-sent-by-a-page-that-sends-on-input', [
      render({ accept: '.pdf' }, { sendsOnInput: true }), choose(notes),
    ], { files: [notes], submits: [null], invalid: true, events: pair }),
    field('file-too-large-not-sent-by-a-page-that-sends-on-input', [
      render({ 'max-size': fileLimit }, { sendsOnInput: true }), choose(big),
    ], { files: [big], submits: [null], invalid: true, events: pair }),
    field('right-file-sent-by-a-page-that-sends-on-input', [
      render({ accept: '.pdf' }, { sendsOnInput: true }), choose(pdf),
    ], { files: [pdf], submits: [{ attachment: ['report.pdf'] }], invalid: false, events: pair }),
    field('refused-file-after-a-right-one-not-sent-on-input', [
      render({ accept: '.pdf' }, { sendsOnInput: true }), choose(pdf), read('submits'), choose(notes),
    ], {
      readings: [{ submits: [{ attachment: ['report.pdf'] }] }], submits: [{ attachment: ['report.pdf'] }, null],
      files: [notes], invalid: true, events: twice,
    }),
    field('right-file-after-a-refused-one-sent-on-input', [
      render({ accept: '.pdf' }, { sendsOnInput: true }), choose(notes), read('submits'), choose(pdf),
    ], {
      readings: [{ submits: [null] }], submits: [null, { attachment: ['report.pdf'] }], files: [pdf], invalid: false,
      events: twice,
    }),

    // FF-5: take away
    field('button-to-take-away', [render(), read('buttons'), choose(pdf)], {
      readings: [{ buttons: [] }], buttons: ['take-away'], namedWithLabel: ['take-away'],
      largeEnough: ['field', 'take-away'],
    }),
    field('take-away', [render(), choose(pdf), read('buttons'), takeAway], {
      readings: [{ buttons: ['take-away'] }], files: [], value: '', events: twice, focused: 'field', buttons: [],
      sent: {}, nameLines: [], tabStops: ['field'],
    }),
    field('take-away-by-keys', [render(), choose(pdf), takeAwayByKeys], {
      files: [], events: twice, focused: 'field', focusSeen: true,
    }),
    field('nothing-sent-after-taking-away', [render(), choose(pdf), read('sent'), takeAway, submit], {
      readings: [{ sent: { attachment: ['report.pdf'] } }], submits: [{}],
    }),
    field('take-away-ends-the-fault', [render({ accept: '.pdf' }), choose(notes), read('invalid'), takeAway], {
      readings: [{ invalid: true }], invalid: false, noText: ['notes.txt'],
    }),
    field('disabled-has-no-button', [render(), choose(pdf), read('buttons'), change({ disabled: true })], {
      readings: [{ buttons: ['take-away'] }], buttons: [], files: [pdf],
    }),
    field('button-back-when-enabled', [
      render(), choose(pdf), change({ disabled: true }), read('buttons'), change({ disabled: null }),
    ], { readings: [{ buttons: [] }], buttons: ['take-away'] }),

    // FF-6: closing the dialog
    field('dialog-closed-with-nothing-chosen', [render(), dismiss], { files: [], value: '', events: [] }),
    field('dialog-closed-keeps-the-files', [render(), choose(pdf), dismiss], {
      files: [pdf], nameLines: ['report.pdf'], events: pair,
    }),

    // FF-7: only a button
    field('one-button', [importer()], {
      drawnAs: 'button', buttonWords: 'Import', name: 'Import', native: true, tabStops: ['field'], warned: false,
    }),
    field('button-shows-no-name', [importer(), choose(pdf)], {
      files: [pdf], events: pair, nameLines: [], noText: ['report.pdf'], notSaid: ['report.pdf'], buttons: [],
    }),
    field('button-with-several-files', [importer({ multiple: true }), choose(pdf, notes)], {
      files: [pdf, notes], nameLines: [], noText: names(pdf, notes), notSaid: names(pdf, notes),
    }),
    field('button-takes-the-same-file-twice', [importer(), choose(pdf), read('events'), choose(pdf)], {
      readings: [{ events: pair }], events: twice, files: [pdf],
    }),
    field('button-is-empty-after-a-closed-dialog', [importer(), choose(pdf), read('files'), dismiss], {
      readings: [{ files: [pdf] }], files: [], events: pair,
    }),
    field('button-error-seen-and-told', [importer({ 'max-size': fileLimit }), choose(big)], {
      invalid: true, wrongWords: ['scan.pdf', '5 MB'], descriptionHas: ['scan.pdf', '5 MB'],
    }),
    field('button-error-goes-with-a-closed-dialog', [
      importer({ 'max-size': fileLimit }), choose(big), read('invalid', 'wrongShown'), dismiss,
    ], { readings: [{ invalid: true, wrongShown: true }], invalid: false, wrongShown: false }),
    field('button-error-goes-when-the-page-empties-it', [
      importer({ 'max-size': fileLimit }), choose(big), read('invalid', 'wrongShown'), clear,
    ], { readings: [{ invalid: true, wrongShown: true }], invalid: false, wrongShown: false, files: [] }),
    field('button-page-error-stays-after-a-closed-dialog', [
      importer({ error }), choose(pdf), read('files'), dismiss,
    ], { readings: [{ files: [pdf] }], files: [], text: [error], descriptionHas: [error], invalid: true }),
    field('button-page-error', [importer({ error })], { text: [error], descriptionHas: [error], invalid: true }),
    field('button-by-keys', [importer(), focus, chooseByKeys(pdf)], { files: [pdf], events: pair }),
    field('button-with-a-long-label', [importer({ label: long }, { room: 'narrow' })], {
      buttonWords: long, sideways: false, inPlace: true,
    }),
    field('unknown-as-is-a-field', [render({ as: 'link' }), choose(pdf)], {
      warned: true, drawnAs: 'field', nameLines: ['report.pdf'],
    }),

    // Shared: PP-4, PP-5
    field('words-readable-on-a-light-page', [render({ help, error }), choose(pdf)], { readable: true }),
    field('words-readable-on-a-dark-page', [render({ help, error }, { scheme: 'dark' }), choose(pdf)], {
      readable: true,
    }),

    // Branches: a check by the page, given text stays text, and what is taken away, emptied or comes again
    field('check-by-the-page-shows-nothing', [render({ required: true }), { do: 'checkForm' }], {
      invalid: false, wrongShown: false, checkPasses: false, announced: [],
    }),
    field('error-comes-again', [render(), focus, change({ error }), change({ error: null }), change({ error })], {
      announced: [{ words: error, politeness: 'polite' }, { words: error, politeness: 'polite' }],
    }),
    field('markup-in-the-words-of-the-field-stays-words', [
      render({ label: '<b>Proof</b>', help: '<i>Recent</i>', error: '<u>Unsigned</u>' }),
    ], { name: '<b>Proof</b>', text: ['<b>Proof</b>', '<i>Recent</i>', '<u>Unsigned</u>'] }),
    field('markup-in-the-words-of-the-button', [importer({ label: '<b>Import</b>' })], {
      buttonWords: '<b>Import</b>', name: '<b>Import</b>',
    }),
    field('markup-in-the-name-of-a-refused-file', [render({ accept: '.pdf' }), choose(marked)], {
      wrongWords: [marked.name], descriptionHas: [marked.name],
    }),
    field('empty-value-ends-the-fault', [render({ accept: '.pdf' }), choose(notes), read('invalid'), set('')], {
      readings: [{ invalid: true }], invalid: false, noText: ['notes.txt'],
    }),
    field('a-wrong-kind-and-a-file-too-large', [
      render({ accept: '.pdf', 'max-size': fileLimit, multiple: true }), choose(notes, big),
    ], { invalid: true, wrongWords: ['notes.txt', 'scan.pdf', '5 MB'], saidAllowed: ['pdf'] }),
    field('every-kind-still-has-a-largest-size', [render({ accept: '*/*', 'max-size': fileLimit }), choose(big)], {
      invalid: true, wrongWords: ['scan.pdf', '5 MB'],
    }),
    field('limits-taken-away-after-the-choice', [
      render({ accept: '.pdf', 'max-size': fileLimit, multiple: true }), choose(notes, big), read('invalid'),
      change({ accept: null, 'max-size': null }),
    ], { readings: [{ invalid: true }], invalid: false, wrongShown: false, valid: true }),
    field('page-error-taken-away-leaves-the-file-refused', [
      render({ accept: '.pdf', error }), choose(notes), read('wrongWords'), change({ error: null }),
    ], { readings: [{ wrongWords: [error] }], wrongWords: ['notes.txt'], invalid: true, noText: [error] }),
    field('button-to-take-away-has-the-new-label', [render(), choose(pdf), change({ label: 'Proof' })], {
      name: 'Proof', namedWithLabel: ['take-away'],
    }),
    field('take-away-takes-all-the-files', [render({ multiple: true }), choose(pdf, notes), takeAway], {
      files: [], value: '', nameLines: [], sent: {},
    }),
    field('button-error-goes-when-the-page-sets-an-empty-value', [
      importer({ 'max-size': fileLimit }), choose(big), read('invalid'), set(''),
    ], { readings: [{ invalid: true }], invalid: false, wrongShown: false, files: [] }),
    field('button-error-goes-at-a-reset', [importer({ 'max-size': fileLimit }), choose(big), read('invalid'), reset], {
      readings: [{ invalid: true }], invalid: false, wrongShown: false, files: [],
    }),
    field('button-page-error-stays-when-the-page-empties-it', [importer({ error }), choose(pdf), clear], {
      files: [], text: [error], descriptionHas: [error], invalid: true,
    }),
    field('disabled-one-button-takes-no-file', [importer({ disabled: true }), focus, choose(pdf)], {
      files: [], sent: {}, focused: null, events: [], tabStops: [],
    }),
  ],
};
