/**
 * A logic model of the file field. It draws nothing: it works out, from the steps of a case, what a right part would let
 * a driver observe, or what a part with one named fault would. It proves no driver.
 */
import type { ConformanceVector } from '../schema.js';

/** The faulty samples, by the words of their line in the harness contract. */
export const samples = [
  // FF-1
  'takes the files in a zone of its own', 'gives the field no name', 'hides every label',
  'shows a label that is to be hidden', 'does not warn about a missing label', 'does nothing when the label is pressed',
  'does not show the help under the field', 'does not describe the field with the help',
  'drops the help while an error is shown', 'does not describe the field with the error',
  'does not tell that the field is wrong', 'says an error that comes twice', 'says an error that comes as an alert',
  'keeps the words of an error taken away', 'does not tell that it is required', 'shows no sign of required',
  'calls an empty required field wrong at once', 'does not call it wrong after it was left',
  'does not call it wrong after trying to send', 'stays wrong once a file is there', 'keeps required once it was set',
  'keeps the first name of the field', 'lets a disabled field take files', 'sends a disabled field',
  'lets a disabled field take the focus', 'takes a disabled field into the Tab order',
  'stays disabled once it was disabled', 'does not warn about readonly', 'lets readonly stop the choice',
  'has a second stop for Tab', 'does not pass accept to the dialog', 'does not tell the dialog to take several',
  'does not pass capture to the dialog', 'keeps what the dialog asks from the start',
  'drops the attributes it does not know', 'drops the files when words change', 'drops the focus when words change',
  'draws no focus mark', 'leaves the words of the platform in sight',
  // FF-2
  'gives only the first file', 'sends only the first file', 'sends the value under another name',
  'puts all names on one line', 'does not show the names', 'does not tell the names', 'reads a name as markup', 'cuts a long name off',
  'lets a long name widen the page', 'lets a long name widen the field', 'lets a long label widen the page',
  'lets a long label widen the field', 'adds a new choice to the old one', 'keeps the old names after a new choice',
  'gives the value with a path', 'shows the path the platform gives', 'gives the last name as the value',
  'sends no input event for a choice', 'sends no change event for a choice', 'sends change twice for a choice',
  'does not open the dialog by keys',
  // FF-3
  'keeps the files on clear', 'does not take an empty value', 'sends events when the page empties the field',
  'warns when the page empties the field', 'does not warn about another text', 'takes the files away for another text',
  'does not warn about the name it has', 'takes another text as the value of an empty field',
  'keeps the files on a reset', 'sends events on a reset', 'keeps the fault after a clear',
  'keeps the fault after a reset',
  // FF-4
  'does not check accept', 'matches endings with their case', 'does not take image/* as any image',
  'reads only the first entry of accept', 'does not take a file by its type', 'refuses an unknown kind whatever accept names',
  'lets every unknown kind through', 'refuses every unknown kind', 'refuses another name of a kind',
  'takes any ending for a kind it does not know', 'goes by the ending alone', 'refuses a file of exactly the largest size', 'lets one byte too many through',
  'compares with the limit rounded up',
  'does not check the size', 'checks only the first file', 'names only the first bad file',
  'does not name the bad file', 'drops the bad file', 'says a field with a bad file is valid',
  'says that the check passes', 'sends the form with a bad file', 'sends a bad file when the page gives the words', 'does not say which kinds are allowed',
  'does not say what size is allowed', 'counts 1 MB as 1,048,576 bytes', 'rounds the size up',
  'takes a max-size that is no number as a limit', 'takes a max-size below 1 as a limit',
  'does not warn about a bad max-size', 'does not take 1 as a max-size', 'puts its own words over the error of the page',
  'checks only when the files are chosen', 'keeps the words after a good choice', 'does not say a fault that comes',
  // FF-5
  'shows the button while nothing is chosen', 'never shows a button to take away', 'names the button without the label',
  'puts a small button to take away against the field', 'sends no events when the files are taken away',
  'drops the focus after taking away', 'still sends the files that were taken away', 'keeps the fault after taking away',
  'keeps the button when disabled', 'does not bring the button back', 'does not take away by keys',
  // FF-6
  'sends change when the dialog is closed', 'empties the field when the dialog is closed',
  // FF-7
  'draws the one button as an ordinary field', 'writes its own words on the one button',
  'shows the names beside the one button', 'tells the names beside the one button',
  'shows a button to take away beside the one button', 'does not empty the one button before the dialog',
  'keeps the files of the one button after a closed dialog', 'does not say the error on the one button',
  'does not name the bad file on the one button', 'keeps the words after a closed dialog on the one button',
  'keeps the words after a clear on the one button', 'drops the error of the page after a closed dialog',
  'does not show the error of the page on the one button', 'cuts the words of the button off',
  'lets a long button widen the page', 'does not warn about an unknown as', 'draws every as word as a button',
  // names, kinds, presses beside the field and a page that sends on input
  'does not take */* as any kind', 'takes */* only as the whole of accept',
  'refuses an unknown kind though accept names */*', 'stays wrong after a refused name with a line break',
  'shows a line break in a name as a break', 'shows turning characters as they are',
  'replaces only the characters U+202A to U+202E', 'leaves turning characters out without a sign',
  'shows turning characters in the words about a refused file',
  'takes turning characters out of the name that files gives', 'writes a right-to-left name from left to right',
  'lets a right-to-left name turn the words around it', 'lets its unseen input reach beside the field',
  'lets the unseen input of the one button reach beside it', 'lies above what the page draws over it',
  'tells that the field is wrong only after the page has heard input',
  // PP
  'draws faint words', 'draws faint words on a dark page', 'draws ordinary words as faint as large ones may be',
  // a size in the words, and a page that sends on input after an earlier choice
  'says a size in MB that is ten above the limit', 'says a size in kB that is a whole unit below the limit',
  'tells a page that sends on input of the choice before',
  'says a size under one MB as 0 MB', 'writes a minus before a size in MB or in bytes',
  // a check by the page, given text, and what is taken away, emptied or comes again
  'takes a check by the page for a try to send', 'says an error only the first time it comes',
  'reads the label as markup', 'reads the help as markup', 'reads the error as markup',
  'reads the words of the button as markup', 'reads a name as markup in the words about a refused file',
  'keeps the fault after an empty value', 'says only the first reason', 'skips the size where accept names */*',
  'keeps a limit that was taken away', 'loses its own words once the page gave an error',
  'keeps the old name of the button to take away', 'takes away the first file only',
  'keeps the words after an empty value on the one button', 'keeps the words after a reset on the one button',
  'drops the error of the page at a clear', 'lets a disabled one button take files',
  // the size before the page hears input, and one announcement at one politeness
  'checks the size only at change', 'says an error politely and again as an alert',
] as const;
export type Sample = (typeof samples)[number];

type Attributes = Record<string, string | boolean | null>;
type File = { name: string; type: string; size: number };
type Step = {
  do: string;
  attributes?: Attributes;
  files?: File[];
  by?: 'keys';
  value?: string;
  of?: string[];
  room?: 'narrow';
  scheme?: 'dark';
  menu?: 'beside' | 'over';
  sendsOnInput?: boolean;
};

const longest = 60;
const turning = ['\u202A', '\u202B', '\u202C', '\u202D', '\u202E', '\u2066', '\u2067', '\u2068', '\u2069', '\u200E', '\u200F', '\u061C'];
const hasBreak = (name: string) => name.includes('\r') || name.includes('\n');
const rightToLeft = (name: string) => /[\u0590-\u08FF]/.test(name);

const units: Record<string, number> = { B: 1, byte: 1, bytes: 1, kB: 1000, MB: 1000000 };

/**
 * Whether the words hold an entry. An entry that is a size stands for a limit, not for its letters: the words hold it
 * when a size in them is that limit rounded down at its last digit. It is worked out in whole numbers. A limit above
 * zero is not held by zero or by a number with a minus, unless `anySize` asks only what is written, by its digits.
 */
export function holds(words: string, entry: string, anySize = false): boolean {
  const asked = /^(\d+) (B|kB|MB)$/.exec(entry);
  if (!asked) return words.includes(entry);
  const limit = BigInt(asked[1]!) * BigInt(units[asked[2]!]!);
  const sizes = words.matchAll(/(?<![\p{L}\d.,])(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))? ?(bytes|byte|B|kB|MB)\b/gu);
  /* A hyphen or a minus sign right before the number, with no letter or digit before it. */
  const minus = /(?<![\p{L}\d])[-\u2010\u2011\u2212\uFE63\uFF0D]$/u;
  return [...sizes].some((written) => {
    if (!anySize && limit > BigInt(0)) {
      if (minus.test(words.slice(0, written.index)) || !/[1-9]/.test(written[1]! + (written[2] ?? ''))) return false;
    }
    const decimals = written[2] ?? '';
    const digits = BigInt(written[1]!.split(',').join('') + decimals);
    const unit = BigInt(units[written[3]!]!);
    const parts = BigInt(`1${'0'.repeat(decimals.length)}`);
    return digits * unit <= limit * parts && limit * parts < (digits + BigInt(1)) * unit;
  });
}

/** Other ways of being right: what a rule allows beside what the model does else. */
export type Right = { oneDecimal?: true; smallButtonWithRoom?: true; largeLabelAtThree?: true };

/** Runs the steps of a case on the model and returns one value for each key of `observeVia`. */
export function runVector(vector: ConformanceVector, sample?: Sample, right: Right = {}): Record<string, unknown> {
  const has = (name: Sample) => sample === name;
  const attributes: Attributes = {};
  let page: Step = { do: 'render' };
  let atStart: Attributes = {};
  let files: File[] = [];
  /** What the field still shows or sends of an earlier choice, where a fault keeps it. */
  let oldNames: string[] = [];
  let ghost: File[] = [];
  let stuckFault = '';
  let checkedAtChoice: File[] | null = null;
  let focused: 'field' | null = null;
  let tried = false;
  let wasWrong = false;
  let wasDisabled = false;
  let wasRequired = false;
  let warned = false;
  let typedValue = '';
  let hadError = false;
  const unmarked = (words: string) => words.split('<')
    .map((part, i) => (i ? part.slice(part.indexOf('>') + 1) : part)).join('');
  const events: string[] = [];
  const announced: { words: string; politeness: string }[] = [];
  const readings: Record<string, unknown>[] = [];
  const submits: (Record<string, string[]> | null)[] = [];
  const menuPressed: string[] = [];

  const on = (name: string) => name in attributes;
  const text = (name: string) => (on(name) ? String(attributes[name]) : '');
  const isButton = () => {
    if (has('draws every as word as a button')) return on('as');
    return text('as') === 'button' && !has('draws the one button as an ordinary field');
  };
  const disabled = () => on('disabled') || (has('stays disabled once it was disabled') && wasDisabled);
  const required = () => on('required') || (has('keeps required once it was set') && wasRequired);
  const multiple = () => on('multiple') && !has('does not tell the dialog to take several');

  /** The largest size in bytes, or none. */
  const limit = (): number | null => {
    if (!on('max-size') || has('does not check the size')) return null;
    const number = Number(text('max-size'));
    if (Number.isNaN(number)) return has('takes a max-size that is no number as a limit') ? 0 : null;
    if (number === 1 && has('does not take 1 as a max-size')) return null;
    if (number >= 1) return number;
    return has('takes a max-size below 1 as a limit') ? number : null;
  };
  const badLimit = () => on('max-size') && !(Number(text('max-size')) >= 1);

  /** The kinds that the model knows, each with its usual endings. The browser may report another name for one of them. */
  const known: Record<string, string[]> = {
    'application/pdf': ['.pdf'], 'text/plain': ['.txt'], 'image/png': ['.png'], 'audio/mp4': ['.m4a', '.mp4'],
  };
  const usualEnding = (file: File, entry: string) => (known[entry] ?? []).some((end) => file.name.toLowerCase().endsWith(end));
  const fitsKind = (file: File): boolean => {
    let entries = text('accept').split(',').map((entry) => entry.trim()).filter(Boolean);
    if (!entries.length || has('does not check accept')) return true;
    if (has('reads only the first entry of accept')) entries = entries.slice(0, 1);
    const cased = (words: string) => (has('matches endings with their case') ? words : words.toLowerCase());
    const matches = entries.some((entry) => {
      if (entry.startsWith('.')) return cased(file.name).endsWith(cased(entry));
      if (has('does not take a file by its type')) return false;
      if (entry === '*/*' && !has('does not take */* as any kind')
        && !(has('takes */* only as the whole of accept') && text('accept') !== '*/*')) return true;
      if (entry.endsWith('/*') && !has('does not take image/* as any image')) return file.type.startsWith(entry.slice(0, -1));
      if (file.type === entry) return true;
      if (file.type === '' || has('refuses another name of a kind')) return false;
      if (has('goes by the ending alone')) return usualEnding(file, entry);
      return known[file.type] === undefined && (usualEnding(file, entry) || has('takes any ending for a kind it does not know'));
    });
    if (file.type === '' && has('refuses every unknown kind')) return false;
    if (file.type === '' && entries.includes('*/*') && has('refuses an unknown kind though accept names */*')) return false;
    if (matches) return true;
    if (file.type !== '') return false;
    if (has('lets every unknown kind through')) return true;
    return !has('refuses an unknown kind whatever accept names') && entries.some((entry) => !entry.startsWith('.'));
  };
  const fitsSize = (file: File): boolean => {
    const most = limit();
    if (most === null) return true;
    if (has('skips the size where accept names */*') && text('accept').includes('*/*')) return true;
    if (has('refuses a file of exactly the largest size')) return file.size < most;
    if (has('lets one byte too many through')) return file.size <= most + 1;
    if (has('compares with the limit rounded up')) {
      const unit = most >= 1e6 ? 1e6 : most >= 1000 ? 1000 : 1;
      return file.size <= Math.ceil(most / unit) * unit;
    }
    return file.size <= most;
  };
  const badFiles = (): File[] => {
    if (checkedAtChoice) return checkedAtChoice.filter((file) => files.includes(file));
    const looked = has('checks only the first file') ? files.slice(0, 1) : files;
    return looked.filter((file) => !fitsKind(file) || !fitsSize(file));
  };
  const sizeWords = (bytes: number): string => {
        const thousand = has('counts 1 MB as 1,048,576 bytes') ? 1024 : 1000;
    const [per, unit] = bytes >= 1e6 ? [thousand * thousand, 'MB'] : bytes >= 1000 ? [thousand, 'kB'] : [1, 'B'];
    const round = has('rounds the size up') ? Math.ceil : Math.floor;
    let number = round((bytes / per) * 10) / 10;
    if (unit === 'MB' && has('says a size in MB that is ten above the limit')) number += 10;
    if (unit === 'kB' && has('says a size in kB that is a whole unit below the limit')) number = Math.floor(number) - 1;
    if (bytes < 1e6 && has('says a size under one MB as 0 MB')) return '0 MB';
    const sign = unit !== 'kB' && has('writes a minus before a size in MB or in bytes') ? '-' : '';
    return `${sign}${right.oneDecimal && unit !== 'B' ? number.toFixed(1) : number} ${unit}`;
  };
  /** A name as the field shows it, in the list of names or in the words about what is wrong. */
  const shownName = (name: string, where: 'list' | 'words'): string => {
    let out = name;
    if (!has('shows turning characters as they are')
      && !(where === 'words' && has('shows turning characters in the words about a refused file'))) {
      const known = has('replaces only the characters U+202A to U+202E') ? turning.slice(0, 5) : turning;
      for (const sign of known) out = out.split(sign).join(has('leaves turning characters out without a sign') ? '' : '\uFFFD');
    }
    if (!has('shows a line break in a name as a break')) out = out.split('\r').join(' ').split('\n').join(' ');
    if (where === 'words' && has('reads a name as markup in the words about a refused file')) out = unmarked(out);
    return out;
  };
  const ownWords = (): string => {
    const bad = badFiles();
    if (!bad.length) return '';
    if (has('loses its own words once the page gave an error') && hadError && !text('error')) return '';
    const onlyKind = has('says only the first reason') && !fitsKind(bad[0]!);
    const onlySize = has('says only the first reason') && fitsKind(bad[0]!);
    const named = has('names only the first bad file') ? bad.slice(0, 1) : bad;
    const who = has('does not name the bad file')
      || (isButton() && has('does not name the bad file on the one button')) ? 'A file' : named.map((file) => shownName(file.name, 'words')).join(', ');
    const allowed = [
      text('accept') && !onlySize && !has('does not say which kinds are allowed') ? text('accept') : '',
      limit() !== null && !onlyKind && !has('does not say what size is allowed') ? `at most ${sizeWords(limit()!)}` : '',
    ].filter(Boolean).join(', ');
    return `${who} can't be used. Allowed: ${allowed}`;
  };
  const missing = () => required() && !files.length && !disabled();
  const calledMissing = () => missing() && (tried || has('calls an empty required field wrong at once'));
  /** The words that say what is wrong, as seen. */
  const wrong = (): string => {
    const own = ownWords();
    const given = has('reads the error as markup') ? unmarked(text('error')) : text('error');
    if (given) return has('puts its own words over the error of the page') && own ? own : given;
    if (own) return own;
    if (calledMissing() || (has('stays wrong once a file is there') && wasWrong)) return 'Choose a file';
    return stuckFault;
  };
  const invalid = () => !has('does not tell that the field is wrong') && wrong() !== '';
  const valid = () => disabled() || (badFiles().length === 0 && !missing()
    && !(has('stays wrong once a file is there') && wasWrong));

  const names = () => (ghost.length ? ghost : files).map((file) => file.name);
  const sent = (): Record<string, string[]> => {
    if (disabled() && !has('sends a disabled field')) return {};
    let list = names();
    if (has('sends only the first file')) list = list.slice(0, 1);
    if (!list.length) return {};
    let name = text('name');
    if (has('keeps the first name of the field')) name = String(atStart.name);
    if (has('sends the value under another name')) name = `${name}-file`;
    return { [name]: list };
  };
  const givenName = (name: string) => (has('takes turning characters out of the name that files gives')
    ? turning.reduce((out, sign) => out.split(sign).join(''), name) : name);
  const value = (): string => {
    if (typedValue) return typedValue;
    if (!files.length) return '';
    const file: File = (has('gives the last name as the value') ? files[files.length - 1] : files[0])!;
    return has('gives the value with a path') ? `C:\\fakepath\\${file.name}` : givenName(file.name);
  };
  const buttons = (): string[] => {
    if (has('never shows a button to take away')) return [];
    if (isButton() && !has('shows a button to take away beside the one button')) return [];
    if (has('shows the button while nothing is chosen')) return disabled() ? [] : ['take-away'];
    if (has('does not bring the button back') && wasDisabled) return [];
    if (disabled() && !has('keeps the button when disabled')) return [];
    return files.length ? ['take-away'] : [];
  };
  /** WCAG 2.5.8 for the button to take away: 24 by 24, or a circle 24 across on it that reaches nothing else. */
  const buttonMeets = (): boolean => {
    const small = has('puts a small button to take away against the field');
    const side = small || right.smallButtonWithRoom ? 16 : 24;
    const gap = right.smallButtonWithRoom ? 8 : 0;
    return side >= 24 || side / 2 + gap >= 12;
  };
  /** Each size of words that is drawn, with its contrast against what is behind it. */
  const drawnWords = (): { large: boolean; ratio: number }[] => {
    const faint = page.scheme === 'dark' ? has('draws faint words on a dark page') : has('draws faint words');
    const ordinary = faint ? 2.5 : has('draws ordinary words as faint as large ones may be') ? 3.5 : 7;
    const label = right.largeLabelAtThree ? { large: true, ratio: faint ? 2.5 : 3.5 } : { large: false, ratio: ordinary };
    return [label, { large: false, ratio: ordinary }];
  };
  const tabStops = (): string[] => {
    if (disabled() && !has('takes a disabled field into the Tab order')) return [];
    const stops = has('has a second stop for Tab') ? ['field', 'field'] : ['field'];
    return [...stops, ...buttons()];
  };
  const nameLines = (): string[] => {
    if (has('does not show the names')) return [];
    if (isButton() && !has('shows the names beside the one button')) return [];
    let list = (has('keeps the old names after a new choice') && oldNames.length ? oldNames : files.map((file) => file.name))
      .map((name) => shownName(name, 'list'));
    if (has('shows a line break in a name as a break')) list = list.flatMap((name) => name.split('\r').join('\n').split('\n'));
    if (has('reads a name as markup')) list = list.map((name) => name.split('<').map((part) => part.slice(part.indexOf('>') + 1)).join(''));
    if (has('cuts a long name off')) list = list.map((name) => (name.length > longest ? `${name.slice(0, longest)}…` : name));
    return has('puts all names on one line') && list.length ? [list.join(', ')] : list;
  };
  const labelSeen = () => text('label') !== '' && !has('hides every label')
    && (!on('label-hidden') || has('shows a label that is to be hidden'));
  const buttonWords = (): string => {
    if (!isButton()) return '';
    if (has('writes its own words on the one button')) return 'Choose a file';
    const words = has('reads the words of the button as markup') ? unmarked(text('label')) : text('label');
    return has('cuts the words of the button off') && words.length > longest ? `${words.slice(0, longest)}…` : words;
  };
  const helpSeen = () => (has('drops the help while an error is shown') && wrong() !== '' ? ''
    : has('reads the help as markup') ? unmarked(text('help')) : text('help'));
  const labelText = () => (has('reads the label as markup') ? unmarked(text('label')) : text('label'));
  const wrongSeen = (): string => {
    if (isButton() && text('error') && has('does not show the error of the page on the one button')) return '';
    return wrong();
  };
  const platformWords = (): string => {
    if (!has('leaves the words of the platform in sight')) return '';
    return files.length === 0 ? 'No file chosen' : files.length > 1 ? `${files.length} files` : files[0]!.name;
  };
  const seen = () => [
    isButton() ? buttonWords() : labelSeen() ? labelText() : '',
    helpSeen(), wrongSeen(), ...nameLines(), required() && !has('shows no sign of required') ? '*' : '', platformWords(),
    has('shows the path the platform gives') && files.length ? `C:\\fakepath\\${files[0]!.name}` : '',
  ].join('\n');
  const name = () => (has('gives the field no name') ? '' : labelText());
  const description = () => [
    has('does not describe the field with the help') ? '' : helpSeen(),
    has('does not describe the field with the error') || (isButton() && has('does not say the error on the one button'))
      ? '' : wrongSeen(),
    ...((isButton() && !has('tells the names beside the one button')) || has('does not tell the names') ? [] : names()),
  ].join('\n');
  const told = () => `${name()}\n${description()}`;

  const observe = (key: string, expected: unknown): unknown => {
    const entries = (Array.isArray(expected) ? expected : []) as string[];
    const narrow = page.room === 'narrow';
    const longName = files.some((file) => file.name.length > longest);
    const longLabel = text('label').length > longest;
    switch (key) {
      case 'native': return !has('takes the files in a zone of its own');
      case 'name': return name();
      case 'labelSeen': return labelSeen();
      case 'drawnAs': return isButton() ? 'button' : 'field';
      case 'buttonWords': return buttonWords();
      case 'warned': return warned;
      case 'text': return entries.filter((entry) => holds(seen(), entry));
      case 'noText': return entries.filter((entry) => !holds(seen(), entry, true));
      case 'seenBelow': return has('does not show the help under the field') ? [] : entries.filter((entry) => holds(seen(), entry));
      case 'descriptionHas': return entries.filter((entry) => holds(description(), entry));
      case 'toldHas': return entries.filter((entry) => holds(told(), entry));
      case 'notSaid': return entries.filter((entry) => !holds(`${seen()}\n${told()}`, entry, true));
      case 'invalid': return invalid();
      case 'valid': return has('says a field with a bad file is valid') ? true : valid();
      case 'checkPasses': return has('says that the check passes') || has('says a field with a bad file is valid') ? true : valid();
      case 'wrongWords': return entries.filter((entry) => holds(wrongSeen(), entry));
      case 'saidAllowed': return entries.filter((entry) => wrongSeen().toLowerCase().includes(entry));
      case 'wrongShown': return wrongSeen() !== '';
      case 'announced': return [...announced];
      case 'politely': return entries.filter((entry) => {
        /* Every announcement of it counts, whatever its politeness; the only one is polite. */
        const written = announced.filter((one) => holds(one.words, entry, true));
        return written.length === 1 && written[0]!.politeness === 'polite' && holds(written[0]!.words, entry);
      });
      case 'requiredTold': return required() && !has('does not tell that it is required');
      case 'requiredSeen': return required() && !has('shows no sign of required');
      case 'focused': return focused;
      case 'focusSeen': return focused === 'field' && !has('draws no focus mark');
      case 'sent': return sent();
      case 'submits': return [...submits];
      case 'files': return (has('gives only the first file') ? files.slice(0, 1) : files)
        .map((file) => ({ ...file, name: givenName(file.name) }));
      case 'menuPressed': return [...menuPressed];
      case 'namesReadable': return entries.filter((entry) => seen().includes(entry)
        && !(rightToLeft(entry) && has('writes a right-to-left name from left to right')));
      case 'wordsInOrder': return entries.filter((entry) => wrongSeen().includes(entry)
        && !(rightToLeft(entry) && has('lets a right-to-left name turn the words around it')));
      case 'value': return value();
      case 'nameLines': return nameLines();
      case 'events': return [...events];
      case 'tabStops': return tabStops();
      case 'buttons': return buttons();
      case 'namedWithLabel': return has('names the button without the label')
        || (has('keeps the old name of the button to take away') && text('label') !== String(atStart.label)) ? [] : buttons();
      case 'largeEnough': return ['field', ...(buttonMeets() ? buttons() : [])];
      case 'dialogAsks': {
        const from = has('keeps what the dialog asks from the start') ? atStart : attributes;
        return {
          accept: from.accept && !has('does not pass accept to the dialog') ? String(from.accept) : '',
          multiple: from.multiple !== undefined && !has('does not tell the dialog to take several'),
          capture: from.capture && !has('does not pass capture to the dialog') ? String(from.capture) : '',
        };
      }
      case 'onInput': return has('drops the attributes it does not know') ? {} : { 'data-row': text('data-row') };
      case 'sideways': return narrow && ((longName && has('lets a long name widen the page'))
        || (longLabel && has('lets a long label widen the page'))
        || (longLabel && isButton() && has('lets a long button widen the page')));
      case 'inPlace': return !(narrow && ((longName && has('lets a long name widen the field'))
        || (longLabel && has('lets a long label widen the field'))));
      case 'readable': return drawnWords().every((words) => words.ratio >= (words.large ? 3 : 4.5));
      case 'readings': return [...readings];
      default: throw new Error(`the model does not know the key ${key}`);
    }
  };

  /** What a part says on its own when the words about what is wrong change under the reader. */
  const say = (before: string) => {
    const words = wrong();
    if (!focused || !words || words === before || has('does not say a fault that comes')) return;
    if (has('says an error only the first time it comes') && announced.some((one) => one.words === words)) return;
    const politeness = has('says an error that comes as an alert') ? 'assertive' : 'polite';
    announced.push({ words, politeness });
    if (has('says an error that comes twice')) announced.push({ words, politeness });
    if (has('says an error politely and again as an alert')) announced.push({ words, politeness: 'assertive' });
  };

  /**
   * The form is asked to be sent; `early`: before the field has been told to be wrong; `stale`: the field still says
   * what it said of the choice before.
   */
  const send = (early: boolean, stale?: boolean) => {
    if (!has('does not call it wrong after trying to send')) tried = true;
    submits.push(early || (stale ?? valid()) || has('sends the form with a bad file')
      || (has('sends a bad file when the page gives the words') && text('error') !== '') ? sent() : null);
  };

  /** The reader opens the dialog and gives it these files, or closes it (`null`). */
  const dialog = (given: File[] | null) => {
    if (disabled() && !has('lets a disabled field take files')
      && !(isButton() && has('lets a disabled one button take files'))) return;
    if (on('readonly') && has('lets readonly stop the choice')) return;
    const before = files;
    const validBefore = valid();
    if (isButton() && given === null) {
      if (has('keeps the words after a closed dialog on the one button')) stuckFault = ownWords();
      if (has('drops the error of the page after a closed dialog')) delete attributes.error;
    }
    if (isButton() && !has('does not empty the one button before the dialog')
      && !(given === null && has('keeps the files of the one button after a closed dialog'))) files = [];
    if (given === null) {
      if (has('empties the field when the dialog is closed')) files = [];
      if (has('sends change when the dialog is closed')) events.push('change');
      return;
    }
    let taken = multiple() ? given : given.slice(0, 1);
    if (has('drops the bad file')) taken = taken.filter((file) => fitsKind(file) && fitsSize(file));
    // The platform sends nothing when the dialog gives what the control already holds.
    if (files.length && JSON.stringify(files) === JSON.stringify(taken)) return;
    oldNames = before.map((file) => file.name);
    files = has('adds a new choice to the old one') ? [...files, ...taken] : taken;
    ghost = [];
    typedValue = '';
    if (checkedAtChoice || has('checks only when the files are chosen')) {
      checkedAtChoice = null;
      checkedAtChoice = badFiles();
    }
    if (has('keeps the words after a good choice')) {
      if (ownWords()) stuckFault = ownWords();
    }
    if (has('stays wrong after a refused name with a line break') && badFiles().some((file) => hasBreak(file.name))) {
      stuckFault = ownWords();
    }
    if (!has('sends no input event for a choice')) {
      events.push('input');
      if (page.sendsOnInput) {
        send(has('tells that the field is wrong only after the page has heard input')
          || (has('checks the size only at change') && files.every(fitsKind) && !files.every(fitsSize)),
          has('tells a page that sends on input of the choice before') ? validBefore : undefined);
      }
    }
    if (!has('sends no change event for a choice')) events.push('change');
    if (has('sends change twice for a choice')) events.push('change');
  };

  /** The files are gone by a clear, a reset or the button. */
  const empty = (keepFault: boolean) => {
    if (keepFault) stuckFault = ownWords();
    files = [];
    oldNames = [];
    typedValue = '';
    wasWrong = false;
  };

  for (const step of vector.steps as unknown as Step[]) {
    const before = wrong();
    switch (step.do) {
      case 'render':
        page = step;
        Object.assign(attributes, step.attributes);
        atStart = { ...attributes };
        if ((!text('label') && !has('does not warn about a missing label'))
          || (badLimit() && !has('does not warn about a bad max-size'))
          || (on('as') && text('as') !== 'button' && !has('does not warn about an unknown as'))) warned = true;
        break;
      case 'focus':
        if (!disabled() || has('lets a disabled field take the focus')) focused = 'field';
        break;
      case 'leave':
        if (focused && !has('does not call it wrong after it was left')) tried = true;
        focused = null;
        break;
      case 'choose':
        if (step.by !== 'keys' || !has('does not open the dialog by keys')) dialog(step.files!);
        break;
      case 'pressLabel':
        if (!has('does nothing when the label is pressed')) dialog(step.files!);
        break;
      case 'dismiss':
        dialog(null);
        break;
      case 'checkForm':
        if (has('takes a check by the page for a try to send')) tried = true;
        break;
      case 'clear':
        if (has('drops the error of the page at a clear')) delete attributes.error;
        if (!has('keeps the files on clear')) empty(has('keeps the fault after a clear')
          || (isButton() && has('keeps the words after a clear on the one button')));
        if (has('sends events when the page empties the field')) events.push('input', 'change');
        if (has('warns when the page empties the field')) warned = true;
        break;
      case 'set':
        if (step.value === '') {
          if (!has('does not take an empty value')) {
            empty(has('keeps the fault after an empty value')
              || (isButton() && has('keeps the words after an empty value on the one button')));
          }
          if (has('sends events when the page empties the field')) events.push('input', 'change');
          if (has('warns when the page empties the field')) warned = true;
          break;
        }
        if (files.length && step.value === files[0]!.name) {
          if (!has('does not warn about the name it has')) warned = true;
          break;
        }
        if (!files.length && has('takes another text as the value of an empty field')) typedValue = step.value!;
        else if (!has('does not warn about another text')) warned = true;
        if (has('takes the files away for another text')) empty(false);
        break;
      case 'reset':
        if (!has('keeps the files on a reset')) {
          empty(has('keeps the fault after a reset')
            || (isButton() && has('keeps the words after a reset on the one button')));
        }
        tried = false;
        if (has('sends events on a reset')) events.push('input', 'change');
        break;
      case 'submit':
        send(false);
        break;
      case 'pressMenu': {
        const taken = page.menu === 'over' ? has('lies above what the page draws over it')
          : isButton() ? has('lets the unseen input of the one button reach beside it')
            : has('lets its unseen input reach beside the field');
        if (!taken) menuPressed.push(...(page.menu === 'over' ? ['over'] : ['above', 'right', 'below', 'left']));
        break;
      }
      case 'press': {
        if (!buttons().includes('take-away') || (step.by === 'keys' && has('does not take away by keys'))) break;
        if (has('still sends the files that were taken away')) ghost = files;
        if (has('takes away the first file only')) files = files.slice(1);
        else empty(has('keeps the fault after taking away'));
        if (!has('sends no events when the files are taken away')) events.push('input', 'change');
        focused = has('drops the focus after taking away') ? null : 'field';
        break;
      }
      case 'change': {
        for (const [key, to] of Object.entries(step.attributes!)) {
          if (to === null) {
            if (key === 'error' && has('keeps the words of an error taken away')) continue;
            if ((key === 'accept' || key === 'max-size') && has('keeps a limit that was taken away')) continue;
            delete attributes[key];
          } else attributes[key] = to;
        }
        if ('disabled' in step.attributes! && on('disabled')) {
          wasDisabled = true;
          focused = null;
        }
        if ('label' in step.attributes! || 'help' in step.attributes!) {
          if (has('drops the files when words change')) files = [];
          if (has('drops the focus when words change')) focused = null;
        }
        if (on('readonly') && !has('does not warn about readonly')) warned = true;
        break;
      }
      case 'read': {
        const expected = (vector.expect.readings as Record<string, unknown>[])[readings.length];
        readings.push(Object.fromEntries(step.of!.map((key) => [key, observe(key, expected![key])])));
        break;
      }
      default:
        throw new Error(`the model does not know the step ${step.do}`);
    }
    if (on('error')) hadError = true;
    if (on('required')) wasRequired = true;
    if (on('disabled')) wasDisabled = true;
    if (calledMissing()) wasWrong = true;
    say(before);
  }

  return Object.fromEntries(vector.observeVia.map((key) => [key, observe(key, vector.expect[key])]));
}
