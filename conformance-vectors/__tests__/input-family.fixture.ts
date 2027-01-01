/**
 * A logic model of the text, number, date, time, date and time, select and slider fields and the text area. It draws nothing: it works out, from the steps of a case, what a
 * right part would let a driver observe, or what a part with one named fault would. It proves no driver.
 */
import type { ConformanceVector } from '../schema.js';

/** The faulty samples, by the words of their line in the harness contract. */
export const samples = [
  'complains while a day is typed', 'says nothing of a picked day until it is left',
  'loses a half-entered day when a limit changes', 'drops a limit that comes while a day is half entered',
  'writes the year of another calendar',
  'sends the value under another name', 'reads every type as text', 'says an invalid input is valid',
  'says that the check passes', 'keeps an unknown type word', 'gives the field no name',
  'does nothing when the label is pressed', 'hides every label', 'shows a label that is to be hidden',
  'names a hidden label to nobody', 'does not warn about a missing label', 'takes the placeholder as the label',
  'names the field after its placeholder',
  'does not show the help under the field', 'drops the help while an error is shown',
  'does not describe the field with the error', 'does not tell that the field is wrong',
  'says an error that comes twice', 'says an error that comes as an alert', 'keeps the words of an error taken away',
  'keeps telling that the field is wrong', 'does not tell that it is required', 'shows no sign of required',
  'calls an empty required field wrong at once', 'sends events when the page sets the value',
  'does not show the value the page sets', 'sends no change event', 'sends change twice', 'builds the input anew when words change',
  'moves the cursor to the end when words change', 'drops the focus when words change',
  'drops the attributes it does not know', 'lets a read-only field be typed in', 'does not send a read-only field',
  'makes read-only text impossible to copy', 'sends a disabled field', 'lets a disabled field take the focus',
  'draws no focus mark', 'reads an empty field as 0', 'does not pass on badInput', 'calls an empty number field wrong',
  'does not call no number wrong', 'cuts a large number to max', 'raises a small number to min',
  'rounds a number to the step', 'leaves out the next step from between two', 'does not call a number between two steps wrong',
  'does not say what is allowed above max', 'does not say what is allowed below min',
  'does not say what is allowed between steps', 'puts its own words over the error of the page',
  'names the buttons without the label', 'names both buttons alike', 'counts the steps from 0',
  'sends no events from the buttons', 'adds decimals without rounding', 'steps past the ends',
  'does not say that a button is at its end', 'does not take the arrow keys', 'keeps the buttons with no-steps',
  'changes the number on scroll', 'does not show the unit', 'does not tell the unit', 'sends the unit with the value',
  'starts the steps at the value attribute before min', 'counts the steps from the number in the field',
  'takes the type the page gives', 'does not pass aria-label to the input',
  'does not warn when only aria-label names the field', 'loses a half-entered value when words change',
  'keeps a text that is no day or time', 'does not warn about a text that is no day or time',
  'warns when the page empties the field', 'reads a day as it is written on the screen',
  'calls a half-entered field missing', 'says nothing about a half-entered field',
  'moves a day to UTC', 'reads a day as midnight in UTC', 'moves an hour that the clocks leave out',
  'sends the value with a zone', 'writes the month as a number', 'writes the day in English on every page',
  'calls a value on a limit wrong', 'does not let a span go over midnight', 'takes only the late part of a night',
  'takes only the early part of a night', 'calls every time right in a span over midnight',
  'names the ends of a night the other way round', 'does not take a limit that the page changes',
  'stays wrong once it was wrong', 'takes the fields out of their group', 'sets the limits of the other field itself',
  'tells only the first field of a span wrong', 'tells only the second field of a span wrong',
  'reads the label as markup', 'reads the help as markup', 'reads the error as markup',
  'draws its own list in place of the platform select', 'says that a required value is missing',
  'says Choose one in English on every page', 'says nothing when a required choice is left out',
  'does not call a required choice wrong after it was left', 'does not warn about readonly on a select',
  'lets readonly stop the choice', 'lets the own options win over the property',
  'mixes the own options and the property', 'does not take the options property',
  'does not take the options of the page', 'drops the groups', 'makes two groups of a group in two pieces',
  'offers a choice that is off', 'reads the labels of choices as markup',
  'takes the last of two choices with one value', 'does not warn about two choices with one value',
  'leaves the options of the page seen and told', 'shows the options of the page until its script has run',
  'moves the options of the page into its control', 'does not follow an option that the page adds',
  'does not follow an option that the page removes', 'keeps the old words of a choice',
  'puts the option marked selected over the value attribute', 'takes the first option marked selected',
  'puts the placeholder over the option marked selected', 'takes the first choice though there is a placeholder',
  'takes the first choice though it is off', 'takes an empty value attribute for none',
  'reads no choice as an empty text', 'sends an empty text when no choice is on', 'lets the placeholder be picked again',
  'does not show the placeholder in the control', 'keeps the choice when the form is reset',
  'sends events when the form is reset', 'takes the first choice for a value that is not there',
  'keeps the old choice for a value that is not there', 'warns at once about a value that is not there',
  'warns before the choices are there', 'does not warn about a value that no choice has',
  'forgets the value that waits for its choice', 'brings back the waiting value after the reader has chosen',
  'brings back the waiting value after the page has set another',
  'takes the first choice after the choices are set anew', 'keeps a choice that is gone',
  'goes back to the start when a value the page set is gone',
  'leaves no choice on when the choice of the reader is gone', 'sends events when the page sets the choices',
  'drops the focus when the choices are set anew', 'builds every choice anew', 'writes the choices anew by their place',
  'sends no input event for a choice', 'sends events when the chosen one is chosen again',
  'sends no events for a choice by keys', 'lets a long choice widen the page', 'lets a long choice widen the control',
  'lets a long label widen the page', 'cuts the words of a choice off in the list',
  'does not warn about required on a slider', 'does not warn about readonly on a slider',
  'makes a slider required', 'calls a required slider wrong', 'lets readonly stop a slider',
  'draws the thumb away from the value', 'reads the value of a slider as text',
  'starts a slider without a value at its min', 'starts a slider without a value at 50',
  'keeps a value outside the limits', 'keeps a value between two steps', 'loses the last step of a slider with decimals',
  'cuts a value to the limit of before', 'does not show the words',
  'tells the number though the page gives words', 'shows the number though the page gives words',
  'tells nothing without words', 'shows nothing without words', 'keeps the words that were taken away',
  'shows the words though they are to be hidden', 'does not tell the words that are hidden from sight',
  'tells the words of the value before', 'keeps the words after a key', 'keeps the words after a pull',
  'puts the old words back while the pull goes on, once the page has heard input',
  'keeps the words after the page sets the value', 'asks for the words after the page hears input',
  'does not ask again when the same function is set', 'does not take a plain text set anew',
  'gives the function the value as text', 'reads the words for the value as markup', 'announces the seen words',
  'sends change for each value of a pull', 'sends input only when a pull ends', 'sends events at the end of the line',
  'sends events when the page changes a limit', 'moves the value to the end when max grows',
  'keeps a value above a max that falls', 'starts in the middle again when a limit changes',
  'keeps the value when min moves the steps', 'drops the focus when a limit changes',
  'cuts a pull off when a limit changes', 'draws a right to left slider from the left',
  'turns up and down around on a right to left page', 'makes the thumb too small to press',
  'draws a faint line', 'draws a faint thumb', 'draws a faint line on a dark page',
  'lets long words widen the page', 'lets long words widen the control',
  'takes the text between the tags over the value attribute', 'takes the text between the tags as the value',
  'does not warn about text between the tags', 'does not call an empty required field wrong after it was left',
  'calls a filled required field wrong after it was left', 'does not pass the placeholder to the control',
  'shows 2 lines without rows', 'does not keep rows as the least', 'does not grow with its text',
  'grows past max-rows', 'grows without max-rows', 'does not grow when the page sets the value',
  'does not shrink again', 'lets max-rows win below rows', 'takes a rows that is no number as 1',
  'takes a rows of 0 as 1', 'grows without limit for a max-rows that is no number',
  'does not warn about a bad rows', 'does not warn about a bad max-rows', 'counts only the line breaks',
  'does not grow for a long placeholder', 'keeps the height of the placeholder once there is text',
  'keeps the height when the width changes', 'keeps the height when the typeface arrives',
  'cuts off the text that does not fit', 'grows after the reader has pulled it',
  'shrinks after the reader has pulled it', 'cannot be pulled higher', 'can be pulled wider',
  'sends the form on Enter', 'sends the form on Enter in a read-only field', 'makes no line on Enter',
  'takes Tab as a character', 'keeps the carriage returns of the page', 'keeps the carriage returns of a paste',
  'keeps a carriage return that stands alone', 'joins the lines in what it sends', 'trims the start of the value',
  'trims the end of the value', 'trims the text when the reader leaves', 'reads the value as markup',
  'does not scroll a read-only field with the keys', 'keeps the focus out of a read-only field',
  'does not pass focus() to the control', 'does not pass select() to the control', 'tells the page no selection',
  'does not pass on the cursor place that the page sets', 'lets a long word widen the page',
  'lets a long word scroll the field sideways',
  'does not follow content written anew', 'loses its control when the content is written anew',
  'leaves the content written anew seen and told', 'keeps the start it took before all settings were given',
  'shows the first choice until the turn after a reset', 'forgets at the next change what the browser put back',
  'takes what the browser puts back as set by the page', 'loses at the next change what the page set through the form',
  'offers a hidden option', 'does not start at a hidden option', 'does not follow the value setting once it is in the page',
  'lets a held back limit in when a second finger lifts', 'ends the pull at a second finger',
  'keeps holding a limit after the reader lets go', 'keeps the words of before when the function fails',
  'tells nothing when the function fails', 'shows what the function gives though it is no text',
  // a check by the page, the page's own listener and the width of a text area
  'takes a check by the page for a try to send', 'keeps the choice of the reader over what the page set at input',
  'puts the choice of the reader back at the next change of a setting',
  'lets the text set the width in a table cell', 'lets the text set the width in a shared row',
  'makes a text area narrower than a text field in a table cell',
  'makes a text area narrower than a text field in a shared row',
  'does not warn about words it cannot use', 'warns at every value about words it cannot use',
  // days and times that do not exist, limits with minutes, steps of days, half entries
  'keeps a day or time that does not exist', 'rolls a day or time that does not exist over',
  'compares a limit that does not exist as text', 'rolls a limit that does not exist over',
  'takes a time limit by its whole hour', 'counts the steps of a time from the whole hour',
  'does not call a day between two steps wrong', 'ignores the step of a date and time',
  'says that a half entry is valid', 'gives the page a half entry as a value',
  // own options turned off or moved, touched choices, missing choices and words with markup
  'does not follow an option that the page turns off', 'goes back to the start when the chosen option is turned off',
  'does not follow an option that the page moves', 'keeps the choice by its place when options move',
  'rewrites every choice in place', 'says nothing about a missing choice in German',
  'takes an empty first choice as filled in', 'takes every empty value as not filled in',
  'calls an empty first choice not valid though it is not required',
  'reads the name of a group as markup', 'reads the placeholder as markup',
  'gives the input an unknown attribute only at the start', 'never takes an unknown attribute off the input',
  'keeps the first value of an unknown attribute',
  // a half entry and the limits that come, words after a limit, markup, the checks of a slider
  'loses a half-entered day when min comes', 'loses a half-entered day when step comes',
  'keeps holding a limit after the day is filled in', 'keeps holding a limit after the field is emptied',
  'keeps holding a limit after the page writes the value',
  'keeps the words after a new max moves the value', 'keeps the words after a new min moves the value',
  'keeps the words after a new step moves the value', 'reads a plain text of words as markup',
  'calls a slider given a value outside its limits invalid', 'takes the error of the page as the validity of a slider',
  'does not pass checkValidity on to a slider', 'does not pass reportValidity on to a slider',
  'sends an invalid event at a check of a valid slider', 'moves the focus to a valid slider at reportValidity',
  // one branch of a rule alone: the other fields, elements, starts and reasons
  'shows what is missing at a check by the page though the field is not told wrong',
  'shows what is missing at a check by the page to the eye only',
  'tells what is missing at a check by the page to assistive technology only',
  'takes a year before 100 for one of the nineteen hundreds',
  'knows no type but text and email', 'does not pass checkValidity on to a field',
  'does not pass reportValidity on to a field', 'only checks at reportValidity and tells the reader nothing',
  'tells the reader at checkValidity', 'takes no required on a time or date and time field',
  'takes no disabled on a time or date and time field', 'takes no readonly on a time or date and time field',
  'shows a hidden label on a time or date and time field',
  'does not warn about a missing label on a time or date and time field', 'complains while a time is typed',
  'shows the hidden label of a select field', 'takes the own options again once the page changes them',
  'does not follow an option that the page turns on', 'takes an empty value that the page sets for none',
  'forgets at a reset the option that was marked selected', 'goes to the first choice at a reset though it is off',
  'shows the words again at the next value though they are hidden', 'keeps the place of the thumb when min falls',
  'cuts a pull off when min moves', 'names a text area after its placeholder',
  'fits anew after a pull when the width changes', 'fits anew after a pull when the typeface arrives',
  'trims the value that the attribute gives', 'sets only the cursor when the page sets a selection',
  'tells the new value only when it is let go', 'moves the cursor to the end when the field becomes required',
  'writes the number anew when a limit changes', 'loses what is typed when it is switched off',
  'moves the cursor to the end when the type changes', 'takes a step below a millionth for none',
  // the year 0000
  'takes year 0000 for a year in a day', 'takes year 0000 for a year in a date and time',
  // the number properties of a slider
  'does not take min set as a property', 'does not take max set as a property',
  'does not take step set as a property', 'gives no default where a number property has no setting',
  'gives a number property as text', 'keeps what a number property gave first',
  'sends events when a number property is set',
  'cuts a number property set by script to a whole number', 'gives a number property without its fraction',
] as const;
export type Sample = (typeof samples)[number];

type Attributes = Record<string, string | boolean | null>;
type Part = 'text-field' | 'text-area' | 'number-field' | 'date-field' | 'time-field' | 'datetime-field'
  | 'select-field' | 'slider';
/** The words a page gives for the value of a slider. */
type ValueWords = {
  text?: string; made?: { before: string; add: number; after: string; noted?: boolean };
  broken?: 'throws' | 'nothing' | 'number';
};
type Choice = { value: string; label: string; group?: string; disabled?: boolean; selected?: boolean; hidden?: boolean };
type Drawn = Choice & { off?: boolean; element: number };
/** What the choice that is on comes from: the start, the page or the reader. */
type Intent = { from: 'start' | 'reader' | 'nothing' } | { from: 'page'; value: string };
/** The places of a select field: what the render step says beside the attributes. */
type Spec = {
  part?: Part; attributes?: Attributes; own?: Choice[]; options?: Choice[]; room?: 'narrow'; script?: 'not run';
  valueText?: ValueWords | null; direction?: 'rtl'; scheme?: 'dark';
  /** A text area: the text written between its tags, and how many lines its long line folds onto. */
  between?: string; folds?: number;
  /** What the field stands in, and the value the page's own `input` listener sets. */
  place?: 'cell' | 'row'; setsBack?: string;
  /** A select field: the property `options` is set first, the settings after it. */
  optionsFirst?: boolean;
};
type Step = {
  do: string;
  part?: Part;
  attributes?: Attributes;
  lang?: string;
  zone?: string;
  group?: string;
  second?: { part: Part; attributes: Attributes };
  field?: 1 | 2;
  leaveOut?: string;
  typed?: boolean;
  text?: string;
  button?: 'less' | 'more';
  key?: 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight' | 'Enter' | 'Tab' | 'PageDown';
  folds?: number;
  lines?: number;
  wider?: boolean;
  method?: 'focus' | 'select' | 'checkValidity' | 'reportValidity';
  valueText?: ValueWords | null;
  same?: boolean;
  /** A slider: the number property that a `set` step sets in place of `value`. */
  property?: 'min' | 'max' | 'step';
  value?: string | number;
  at?: number;
  of?: string[];
  words?: string;
  to?: string | number;
  by?: 'keys';
  choice?: Choice;
  choices?: Choice[];
  options?: Choice[];
  steps?: Step[];
};

const types = ['text', 'search', 'email', 'url', 'tel', 'password'];
const passedOn = ['maxlength', 'autocomplete', 'inputmode', 'data-row'];
const nativeTypes: Record<string, string | undefined> = {
  'date-field': 'date', 'time-field': 'time', 'datetime-field': 'datetime-local',
};
/** The hours that the zones of the cases are ahead of UTC, on the days of the cases. */
const offsets: Record<string, number> = { 'Pacific/Auckland': 13, 'America/Los_Angeles': -8, 'America/New_York': -5 };
const monthsEn = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October',
  'November', 'December'];
const monthsDe = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober',
  'November', 'Dezember'];
const monthsTh = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน',
  'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
const two = (n: number) => String(n).padStart(2, '0');
const shapes: Record<string, RegExp> = {
  date: /^\d{4}-\d{2}-\d{2}$/, time: /^\d{2}:\d{2}$/, 'datetime-local': /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/,
};
/** Set for the one faulty sample that reads a year before 100 as `Date.UTC` does. */
let earlyYearsMoved = false;
/** The milliseconds of a day, a time or a moment; numbers that are too large run over into the next ones. */
const instant = (type: string, text: string) => {
  const day = type === 'time' ? '1970-01-01' : text.slice(0, 10);
  const clock = type === 'date' ? '00:00' : type === 'time' ? text : text.slice(11);
  const [year, month, date] = day.split('-').map(Number) as [number, number, number];
  const [hour, minute] = clock.split(':').map(Number) as [number, number];
  if (earlyYearsMoved) return Date.UTC(year, month - 1, date, hour, minute);
  /* `Date.UTC` takes the years 0 to 99 for 1900 to 1999; these setters keep the year as given. */
  const at = new Date(0);
  at.setUTCFullYear(year, month - 1, date);
  at.setUTCHours(hour, minute, 0, 0);
  return at.getTime();
};
const spelled = (type: string, at: number) => {
  const iso = new Date(at).toISOString();
  return type === 'date' ? iso.slice(0, 10) : type === 'time' ? iso.slice(11, 16) : iso.slice(0, 16);
};
/** The model knows the short spellings that the cases use, not every one that a platform takes. */
const shaped = (type: string, text: string) => shapes[type]!.test(text);
/** Set for the faulty samples that take year 0000 for a year, in a day or in a date and time. */
let yearZeroTaken: 'date' | 'datetime-local' | undefined;
/** A day, a time or a moment that exists. There is no year 0000 for the platform's date fields; 0001 is the first. */
const wellFormed = (type: string, text: string) => shaped(type, text) && spelled(type, instant(type, text)) === text
  && !(type !== 'time' && text.startsWith('0000') && type !== yearZeroTaken);
/** A time of day is counted in seconds, a day in days. */
const units = (type: string, text: string) => instant(type, text) / (type === 'date' ? 86400000 : 1000);
const epochs: Record<string, string> = { date: '1970-01-01', time: '00:00', 'datetime-local': '1970-01-01T00:00' };
const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const onScreen = (text: string) => {
  const [year, month, date] = text.slice(0, 10).split('-');
  return `${date}/${month}/${year}${text.slice(10).split('T').join(' ')}`;
};
/** A day or a moment moved by some hours; a day without a time counts from its midnight. A time alone stays. */
const shifted = (text: string, hours: number) => {
  if (!text.includes('-')) return text;
  const moment = text.includes('T');
  const at = new Date(Date.parse(`${moment ? text : `${text}T00:00`}:00Z`) + hours * 3600000).toISOString();
  return at.slice(0, moment ? 16 : 10);
};
/** The words without their markup, as a part that reads them as markup would show them. */
const unmarked = (text: string) => text.split('<').map((piece, i) => (i ? piece.slice(piece.indexOf('>') + 1) : piece)).join('');

const numeric = /^-?(\d+(\.\d+)?|\.\d+)$/;
/** How many decimals a number has, also one that is written with an exponent, such as 1e-7. */
const decimals = (n: number) => {
  const [digits, power = '0'] = String(n).split('e');
  return Math.max(0, (digits.split('.')[1]?.length ?? 0) - Number(power));
};
/** A number as a reader would type it, a small one without an exponent, however many decimals it has. */
const written = (n: number) => {
  const [digits, power] = String(n).split('e-');
  if (power === undefined) return String(n);
  return `${n < 0 ? '-' : ''}0.${'0'.repeat(Number(power) - 1)}${digits.replace('-', '').replace('.', '')}`;
};
/** The number with no more than that many decimals. A double has at most 17 digits that count. */
const rounded = (n: number, places: number) => {
  const digits = Number(n.toExponential().split('e')[1]) + 1 + places;
  if (n === 0 || digits > 17) return n;
  if (digits > 0) return Number(n.toPrecision(digits));
  return digits === 0 && Math.abs(n) >= Number(`5e${-places - 1}`) ? Math.sign(n) * Number(`1e${-places}`) : 0;
};

/** One field of the render step. Every field of every case takes this one path. */
function makeField(vector: ConformanceVector, first: Step, spec: Spec, fault?: Sample) {
  const is = (sample: Sample) => fault === sample;
  const isNumber = spec.part === 'number-field';
  const isSelect = spec.part === 'select-field';
  const isSlider = spec.part === 'slider';
  const isArea = spec.part === 'text-area';
  const temporal = nativeTypes[spec.part!];
  const lang = first.lang ?? 'en';
  const zone = first.zone ?? 'UTC';
  let attributes: Attributes = { ...spec.attributes };
  /** The first and the latest value that each attribute has had. */
  const firstGiven: Attributes = {};
  const latest: Attributes = {};
  const keep = (given: Attributes = {}) => {
    for (const [name, value] of Object.entries(given)) {
      if (value === null) continue;
      firstGiven[name] ??= value;
      latest[name] = value;
    }
  };
  keep(spec.attributes);
  /** An attribute that the field does not know, as it stands on the input; `undefined`: not on it. */
  const onIt = (name: string): string | boolean | undefined => {
    const now = attributes[name] ?? undefined;
    if (is('gives the input an unknown attribute only at the start')) return spec.attributes?.[name] ?? undefined;
    if (is('never takes an unknown attribute off the input')) return latest[name] ?? undefined;
    if (is('keeps the first value of an unknown attribute') && now !== undefined) return firstGiven[name] ?? undefined;
    return now;
  };
  const attr =(name: string) => {
    const got = attributes[name];
    return typeof got === 'string' ? got : undefined;
  };
  /** A faulty part may read a setting on some of its elements alone. */
  const dated = temporal === 'time' || temporal === 'datetime-local';
  const ignored = (name: string) => dated && ((name === 'required' && is('takes no required on a time or date and time field'))
    || (name === 'disabled' && is('takes no disabled on a time or date and time field'))
    || (name === 'readonly' && is('takes no readonly on a time or date and time field'))
    || (name === 'label-hidden' && is('shows a hidden label on a time or date and time field')));
  const has = (name: string) => attributes[name] !== undefined && attributes[name] !== null && !ignored(name);
  const num = (name: string) => (attr(name) === undefined ? undefined : Number(attr(name)));

  /** A half-entered day or time: the input holds no value and is not empty for the reader. */
  let partial = false;
  /** The limits that a half entry holds back. */
  let heldBack: Attributes = {};
  const letIn = (by: 'day is filled in' | 'field is emptied' | 'page writes the value') => {
    if (is(`keeps holding a limit after the ${by}`)) return;
    attributes = { ...attributes, ...heldBack };
    heldBack = {};
  };
  /** The limit that a change of the page has just moved on a slider. */
  let movedBy: 'min' | 'max' | 'step' | null = null;
  const answers: (boolean | null)[] = [];
  let invalidEvents = 0;
  /** What the reader has typed of a half entry. */
  let halfText = '';
  /** The reader has typed in a date or time field and has not left it since: the part says nothing of its own yet. */
  let typing = false;
  let valueWarning = false;
  let wasWrong = false;
  /** What the input of a date or time field holds when the page gives it that text. */
  const taken = (given: string) => {
    if (!temporal || wellFormed(temporal, given)) return given;
    if (shaped(temporal, given)) {
      if (is('keeps a day or time that does not exist')) return given;
      if (is('rolls a day or time that does not exist over')) return spelled(temporal, instant(temporal, given));
    }
    if (given === '') {
      if (is('warns when the page empties the field')) valueWarning = true;
      return '';
    }
    if (!is('does not warn about a text that is no day or time')) valueWarning = true;
    return is('keeps a text that is no day or time') ? given : '';
  };
  /** What a text area makes of a text on its way in: every line break is one `\n`. */
  const broken = (text: string, from: 'page' | 'paste') => {
    if (!isArea) return text;
    if (from === 'page' && is('keeps the carriage returns of the page')) return text;
    if (from === 'paste' && is('keeps the carriage returns of a paste')) return text;
    const pairs = text.split('\r\n').join('\n');
    return is('keeps a carriage return that stands alone') ? pairs : pairs.split('\r').join('\n');
  };
  const markedUp = (text: string) => (is('reads the value as markup') ? unmarked(text) : text);
  let content = markedUp(broken(taken(attr('value') ?? ''), 'page'));
  if (attr('value') === undefined) valueWarning = false;
  if (isArea && is('trims the value that the attribute gives')) content = content.trim();
  if (spec.between !== undefined) {
    if (is('takes the text between the tags as the value') && attr('value') === undefined) content = spec.between;
    if (is('takes the text between the tags over the value attribute') && attr('value') !== undefined) {
      content = spec.between;
    }
    if (!is('does not warn about text between the tags')) valueWarning = true;
  }
  let caret = content.length;
  /** The end of a selection; `null`: nothing is selected, only the cursor stands. */
  let until: number | null = null;
  let submits = 0;
  let scrolled = false;
  let widened = false;
  let pulled: number | undefined;
  let folds = spec.folds;
  let height = 0;
  let focused: string | null = null;
  let changed = false;
  let readerTyped = false;
  let copied: string | null = null;
  const events: string[] = [];
  const announced: { words: string; politeness: string }[] = [];
  const readings: Record<string, unknown>[] = [];
  const heard: { value: unknown; told: string; shown: string }[] = [];
  const send = (name: string) => {
    events.push(name);
    if (isSlider && name === 'input') {
      hearing = true;
      heard.push({ value: value(), told: told(), shown: shownValue() });
      hearing = false;
    }
    if (name === 'input') listener();
  };
  const formChecks: boolean[] = [];
  let askedByPage = false;
  /** The last thing the reader entered that the page's listener set back. */
  let readerPick: string | null = null;
  /** The page's own `input` listener, where it has one: it sets the value back. */
  const listener = () => {
    const back = spec.setsBack;
    if (back === undefined || value() === back) return;
    if (is('keeps the choice of the reader over what the page set at input')) return;
    readerPick = isSelect ? on : content;
    const step: Step = { do: 'set', value: back };
    if (isSelect) applySelect(step);
    else apply(step);
  };

  /* The select field: the page's own options, the property, what is drawn and which choice is on. */
  let ownPage: Choice[] = [...(spec.own ?? [])];
  let ownFollowed: Choice[] = [...ownPage];
  let property = spec.options;
  let scripted = spec.script !== 'not run';
  let drawn: Drawn[] = [];
  let elements = 0;
  let on: string | null = null;
  let onWords = '';
  let intent: Intent = { from: 'start' };
  let waiting: string | undefined;
  let left = false;
  let marked = new Map<string, number>();
  /* The choices as they were at the last mark, by value, and those a faulty part has written again since. */
  let before = new Map<string, string>();
  const rewritten = new Set<string>();
  const drawnAs = () => new Map(drawn.map((d) => [d.value, JSON.stringify([d.element, d.label, Boolean(d.off)])]));
  const touched = () => {
    const now = drawnAs();
    return [...new Set([...before.keys(), ...now.keys()])]
      .filter((v) => before.get(v) !== now.get(v) || rewritten.has(v)).sort();
  };
  /* What the page or the browser did that a faulty part gets wrong later. */
  let gone = false;
  let unhidden = false;
  let restored = false;
  let throughForm = false;
  let pendingReset = false;
  let startTouched = false;
  let hadChoices = false;
  /** A faulty part has lost which option was marked selected. */
  let unmarkedStart = false;

  const choices = (): Choice[] => {
    if (!scripted || gone) return [];
    const own = is('does not take the options of the page') ? [] : ownFollowed;
    const given = is('does not take the options property') ? undefined : property;
    if (!given) return own;
    if (is('mixes the own options and the property')) return [...own, ...given];
    return is('lets the own options win over the property') && own.length ? own : given;
  };
  const draw = () => {
    const before = drawn;
    drawn = choices().filter((c) => !(c.hidden && is('does not start at a hidden option'))).map((choice, place) => {
      const same = before.find((d) => d.value === choice.value && d.label === choice.label);
      const sameValue = before.find((d) => d.value === choice.value);
      const old = is('builds every choice anew') ? undefined
        : is('writes the choices anew by their place') ? before[place] : same;
      const label = is('keeps the old words of a choice') && sameValue ? sameValue.label : choice.label;
      const off = choice.disabled && !is('offers a choice that is off');
      return { ...choice, label, off, element: old?.element ?? ++elements };
    });
  };
  const find = (wanted: string) => {
    const all = drawn.filter((d) => d.value === wanted);
    return is('takes the last of two choices with one value') ? all[all.length - 1] : all[0];
  };
  const noValue = () => is('takes an empty value attribute for none') && attr('value') === '';
  const startValue = (): string | null => {
    const marks = unmarkedStart ? [] : drawn.filter((d) => d.selected);
    const selected = is('takes the first option marked selected') ? marks[0] : marks[marks.length - 1];
    const attribute = noValue() ? undefined : attr('value');
    if (attribute !== undefined && !(selected && is('puts the option marked selected over the value attribute'))) {
      return attribute;
    }
    const placeholder = has('placeholder') && !is('takes the first choice though there is a placeholder');
    if (placeholder && (!selected || is('puts the placeholder over the option marked selected'))) return null;
    if (selected) return selected.value;
    return drawn.find((d) => !d.off || is('takes the first choice though it is off'))?.value ?? null;
  };
  /** The choice to have on, when the one wanted isn't there. */
  const instead = (wanted: string, old: string | null): string | null => {
    waiting = wanted;
    if (is('forgets the value that waits for its choice')) intent = { from: 'nothing' };
    if (is('takes the first choice for a value that is not there')) return drawn[0]?.value ?? null;
    return is('keeps the old choice for a value that is not there') ? old : null;
  };
  const take = (next: string | null) => {
    on = next;
    if (next === null) onWords = '';
    else onWords = find(next)?.label ?? onWords;
  };
  /** Which choice is on once the choices are drawn; `anew`: they were there before and have been set again. */
  const settle = (anew: boolean) => {
    const bringBack = is('brings back the waiting value after the reader has chosen')
      || is('brings back the waiting value after the page has set another');
    if (bringBack && waiting !== undefined && find(waiting)) return take(waiting);
    if (!drawn.length) {
      const wanted = intent.from === 'page' ? intent.value : attr('value');
      if (wanted !== undefined && is('forgets the value that waits for its choice')) intent = { from: 'nothing' };
      return take(is('keeps a choice that is gone') ? on : null);
    }
    if (anew && is('takes the first choice after the choices are set anew')) return take(drawn[0].value);
    if (on !== null) {
      if (find(on)) return take(on);
      if (is('keeps a choice that is gone')) return undefined;
      if (intent.from === 'reader') {
        if (is('leaves no choice on when the choice of the reader is gone')) return take(null);
        intent = { from: 'start' };
      } else if (intent.from === 'page') {
        if (!is('goes back to the start when a value the page set is gone')) return take(instead(intent.value, on));
        intent = { from: 'start' };
      }
    }
    if (intent.from === 'nothing') return take(null);
    const wanted = intent.from === 'page' ? intent.value : startValue();
    if (wanted === null) return take(null);
    return take(find(wanted) ? wanted : instead(wanted, on));
  };
  /* The slider: the number that is wanted, the one that is on, the words last asked for and a pull under way. */
  let wanted: number | null = attr('value') === undefined ? null : Number(attr('value'));
  let current = 0;
  let started = false;
  let given: ValueWords | null = spec.valueText ?? null;
  let note = '';
  let said: string | null = null;
  /* `held`: the limits the input keeps while the pull goes on. */
  type Limits = { min: string | null; max: string | null };
  let pull: { from: number; held?: Limits; words: string } | null = null;
  /* Whether the page's listener for `input` is running. */
  let hearing = false;
  let stuck: Limits | undefined;
  let wordWarnings = 0;
  const limitsNow = (): Limits => ({ min: attr('min') ?? null, max: attr('max') ?? null });
  /* What a faulty part goes on keeping after a limit has moved. */
  let keepOver = false;
  let keepSteps = false;
  const lowest = () => num('min') ?? 0;
  const highest = () => num('max') ?? 100;
  /** The allowed number nearest to this one; `as`: which of the two checks are left out. */
  const allowed = (n: number, as: { free?: boolean; loose?: boolean } = {}) => {
    const [min, max, step] = [lowest(), highest(), num('step') ?? 1];
    if (max < min) return min;
    let out = as.free ? n : Math.min(max, Math.max(min, n));
    const off = as.free && (out < min || out > max);
    if (!off && !as.loose && !is('keeps a value between two steps')) {
      out = min + Math.round((out - min) / step) * step;
      const places = Math.max(decimals(step), decimals(min));
      if (!is('loses the last step of a slider with decimals')) out = rounded(out, places);
      if (out > max) out = rounded(out - step, places);
      out = rounded(out, places);
    }
    return out;
  };
  const middle = () => {
    if (is('starts a slider without a value at its min')) return lowest();
    if (is('starts a slider without a value at 50')) return 50;
    return (lowest() + highest()) / 2;
  };
  /** The words for one number, from what the page gave; `null`: the page gave none. */
  const ask = (n: number): string | null => {
    if (!given) return null;
    const made = given.made;
    let out: string;
    if (given.broken) {
      if (is('warns at every value about words it cannot use')) wordWarnings++;
      else if (!is('does not warn about words it cannot use')) wordWarnings = 1;
      if (is('keeps the words of before when the function fails')) return said;
      if (is('tells nothing when the function fails')) return '';
      if (given.broken !== 'throws' && is('shows what the function gives though it is no text')) {
        return given.broken === 'nothing' ? 'undefined' : '7';
      }
      return null;
    }
    if (made) {
      const got: number | string = is('gives the function the value as text') ? String(n) : n;
      out = `${made.before}${(got as number) + made.add}${made.after}${made.noted ? note : ''}`;
    } else out = given.text!;
    const asMarkup = is('reads the words for the value as markup')
      || (!made && is('reads a plain text of words as markup'));
    return asMarkup ? unmarked(out) : out;
  };
  function told(): string {
    if (pull && is('tells the new value only when it is let go')) return pull.words;
    if (pull && !hearing && is('puts the old words back while the pull goes on, once the page has heard input')) {
      return pull.words;
    }
    if (is('tells the number though the page gives words')) return String(current);
    if (said === null) return is('tells nothing without words') ? '' : String(current);
    if (has('value-hidden') && is('does not tell the words that are hidden from sight')) return String(current);
    return said;
  }
  function shownValue(): string {
    if (!isSlider) return '';
    if (has('value-hidden') && !is('shows the words though they are to be hidden')
      && !(readerTyped && is('shows the words again at the next value though they are hidden'))) return '';
    if (said === null) return is('shows nothing without words') ? '' : String(current);
    if (is('shows the number though the page gives words') || is('does not show the words')) {
      return is('does not show the words') ? '' : String(current);
    }
    return said;
  }
  type Why = 'start' | 'set' | 'key' | 'pull' | 'limit' | 'words';
  /** Asks for the words again; `before`: the value that was on until now. */
  const refresh = (why: Why, before = current) => {
    const old = shownValue();
    const kept = (why === 'key' && is('keeps the words after a key'))
      || (why === 'pull' && is('keeps the words after a pull'))
      || (why === 'set' && is('keeps the words after the page sets the value'))
      || (why === 'set' && movedBy !== null && is(`keeps the words after a new ${movedBy} moves the value`));
    if (!kept) said = ask(is('tells the words of the value before') && why !== 'words' && why !== 'start' ? before : current);
    if (why !== 'start' && shownValue() !== old && is('announces the seen words')) {
      announced.push({ words: shownValue(), politeness: 'polite' });
    }
  };
  /** At the end of a turn: the number that is wanted becomes the nearest allowed one. */
  function settleNumber(why: Why = 'set') {
    if (!isSlider) return;
    const before = current;
    const next = allowed(wanted ?? middle(), { free: is('keeps a value outside the limits') || keepOver, loose: keepSteps });
    current = next;
    wanted = next;
    content = String(current);
    if (!started) {
      started = true;
      refresh('start');
    } else if (current !== before) refresh(why, before);
    movedBy = null;
  }
  /* A part that cuts at once takes the value while the limits are still the platform's own. */
  if (isSlider && wanted !== null && is('cuts a value to the limit of before')) {
    wanted = Math.min(100, Math.max(0, wanted));
  }

  /** The reader moves the thumb to that number, by a key or a pull. */
  const readerMoves = (next: number, why: 'key' | 'pull') => {
    const before = current;
    current = next;
    wanted = next;
    content = String(current);
    readerTyped = true;
    if (is('asks for the words after the page hears input')) {
      send('input');
      refresh(why, before);
    } else {
      refresh(why, before);
      if (!(why === 'pull' && is('sends input only when a pull ends'))) send('input');
    }
  };
  const changeSent = () => {
    if (!is('sends no change event')) send('change');
    if (is('sends change twice')) send('change');
  };
  const bothSent = () => {
    send('input');
    send('change');
  };
  /** What the properties `min`, `max` and `step` of a slider give. */
  const numberProperties = (): Record<string, number | string | null> => Object.fromEntries(
    ([['min', 0], ['max', 100], ['step', 1]] as const).map(([name, fallback]) => {
      const got = num(name) ?? (is('gives no default where a number property has no setting') ? null : fallback);
      if (got !== null && is('gives a number property without its fraction')) return [name, Math.trunc(got)];
      return [name, got !== null && is('gives a number property as text') ? String(got) : got];
    }),
  );
  const firstProperties = isSlider ? numberProperties() : null;
  const applySlider = (asWritten: Step) => {
    let step = asWritten;
    if (step.do === 'set' && step.property !== undefined) {
      /* The page sets `min`, `max` or `step`: it counts as that setting, and no event goes out. */
      if (is(`does not take ${step.property} set as a property`)) return;
      if (is('sends events when a number property is set')) bothSent();
      const to = is('cuts a number property set by script to a whole number') ? Math.trunc(Number(step.value)) : step.value;
      step = { do: 'change', attributes: { [step.property]: String(to) } };
    }
    const stopped = !usable() || (has('readonly') && is('lets readonly stop a slider'));
    if (step.do === 'key') {
      if (stopped || is('does not take the arrow keys')) return;
      let by = step.key === 'ArrowUp' || step.key === 'ArrowRight' ? 1 : -1;
      if (spec.direction === 'rtl' && (step.key === 'ArrowLeft' || step.key === 'ArrowRight')) by = -by;
      else if (spec.direction === 'rtl' && is('turns up and down around on a right to left page')) by = -by;
      const next = allowed(current + by * (num('step') ?? 1));
      if (next === current) {
        if (is('sends events at the end of the line')) bothSent();
        return;
      }
      readerMoves(next, 'key');
      changeSent();
    } else if (step.do === 'take') {
      if (!stopped) pull = { from: current, held: limitsNow(), words: told() };
    } else if (step.do === 'secondFinger') {
      if (pull && is('lets a held back limit in when a second finger lifts')) pull.held = undefined;
      if (is('ends the pull at a second finger')) pull = null;
    } else if (step.do === 'move') {
      if (!pull) return;
      const to = step.to === 'start' ? lowest() : step.to === 'end' ? highest() : allowed(Number(step.to));
      if (to === current) return;
      readerMoves(to, 'pull');
      if (is('sends change for each value of a pull')) send('change');
    } else if (step.do === 'letGo') {
      if (pull && current !== pull.from) {
        if (is('sends input only when a pull ends')) send('input');
        if (!is('sends change for each value of a pull')) changeSent();
      }
      if (pull && is('keeps holding a limit after the reader lets go')) stuck = pull.held;
      pull = null;
    } else if (step.do === 'set') {
      if (!is('does not show the value the page sets')) wanted = Number(step.value);
      if (is('cuts a value to the limit of before')) settleNumber();
      if (is('sends events when the page sets the value')) bothSent();
    } else if (step.do === 'setValueText') {
      if (step.same) {
        if (!is('does not ask again when the same function is set')) refresh('words');
        return;
      }
      if (step.valueText === null && is('keeps the words that were taken away')) return;
      if (given && step.valueText?.text !== undefined && is('does not take a plain text set anew')) return;
      given = step.valueText!;
      refresh('words');
    } else if (step.do === 'setNote') note = step.text!;
    else if (step.do === 'reset') {
      if (is('keeps the choice when the form is reset')) return;
      wanted = attr('value') === undefined ? null : Number(attr('value'));
      settleNumber();
      if (is('sends events when the form is reset')) bothSent();
    } else {
      const [min, max] = [lowest(), highest()];
      apply(step);
      if (step.do !== 'change') return;
      if (is('builds the input anew when words change')) wanted = null;
      /* The `value` setting counts like the property. */
      const newValue = 'value' in step.attributes! && !is('does not follow the value setting once it is in the page');
      if (newValue) wanted = attr('value') === undefined ? null : Number(attr('value'));
      if (newValue && is('cuts a value to the limit of before')) settleNumber();
      const moved = lowest() !== min || highest() !== max;
      if (!moved && !('step' in step.attributes!)) return;
      movedBy = lowest() !== min ? 'min' : highest() !== max ? 'max' : 'step';
      if (highest() > max && is('moves the value to the end when max grows')) wanted = highest();
      if (highest() < max && current > highest() && is('keeps a value above a max that falls')) keepOver = true;
      if (moved && is('starts in the middle again when a limit changes')) wanted = null;
      if (lowest() < min && is('keeps the place of the thumb when min falls')) {
        wanted = lowest() + ((current - min) / (max - min)) * (highest() - lowest());
      }
      if (lowest() !== min && pull && is('cuts a pull off when min moves')) {
        if (current !== pull.from) changeSent();
        pull = null;
      }
      if (lowest() !== min && is('keeps the value when min moves the steps')) keepSteps = true;
      if (moved && is('drops the focus when a limit changes')) focused = null;
      if (moved && is('sends events when the page changes a limit')) bothSent();
      if (moved && pull && is('cuts a pull off when a limit changes')) {
        if (current !== pull.from) changeSent();
        pull = null;
      }
      if (is('cuts a value to the limit of before')) settleNumber('limit');
    }
  };
  const requirable = () => has('required') && (!isSlider || is('makes a slider required'));
  /** Where the thumb stands, as a share of its way from the left end. */
  const thumbAt = () => {
    if (is('draws the thumb away from the value')) return 0.5;
    const span = highest() - lowest();
    let share = span > 0 ? Math.min(1, Math.max(0, (current - lowest()) / span)) : 0;
    if (spec.direction === 'rtl' && !is('draws a right to left slider from the left')) share = 1 - share;
    return Math.round(share * 10) / 10;
  };

  /** At the end of a turn: what the developer is warned about. */
  const warn = () => {
    if (!isSelect || !scripted) return;
    const wanted = intent.from === 'page' ? intent.value
      : intent.from === 'start' && !noValue() ? attr('value') : undefined;
    if (wanted !== undefined && (drawn.length || is('warns before the choices are there')) && !find(wanted)
      && !is('does not warn about a value that no choice has')) valueWarning = true;
    if (new Set(drawn.map((d) => d.value)).size < drawn.length && !is('does not warn about two choices with one value')) {
      valueWarning = true;
    }
  };
  const readerSends = (by?: 'keys') => {
    if (by === 'keys' && is('sends no events for a choice by keys')) return;
    if (!is('sends no input event for a choice')) send('input');
    if (!is('sends no change event')) send('change');
    if (is('sends change twice')) send('change');
  };
  const choicesAnew = () => {
    draw();
    if (is('rewrites every choice in place')) for (const d of drawn) rewritten.add(d.value);
    if (restored) {
      restored = false;
      on = null;
      intent = { from: 'start' };
    }
    settle(true);
    if (is('sends events when the page sets the choices')) {
      send('input');
      send('change');
    }
    if (is('drops the focus when the choices are set anew')) focused = null;
  };
  if (isSelect) {
    draw();
    if (spec.optionsFirst && is('keeps the start it took before all settings were given')) {
      const all = attributes;
      attributes = { ...all, value: null, placeholder: null };
      settle(false);
      attributes = all;
    } else settle(false);
  }

  /** A text as a faulty part hands it on: cut at one of its ends. */
  const trimmed = (text: string) => {
    const start = is('trims the start of the value') ? text.trimStart() : text;
    return is('trims the end of the value') ? start.trimEnd() : start;
  };

  /* The text area: the lines a text takes, and the lines the field shows. */
  const longRun = 30;
  /** How many lines a text takes at the width the field has now. */
  const linesOf = (words: string) => words.split('\n').reduce((sum, line) => sum + (
    line.length <= longRun || is('counts only the line breaks') ? 1 : folds ?? Math.ceil(line.length / 20)), 0);
  const needed = () => {
    const hint = attr('placeholder');
    if (hint === undefined) return linesOf(content);
    if (is('keeps the height of the placeholder once there is text')) return Math.max(linesOf(content), linesOf(hint));
    if (content !== '' || is('does not grow for a long placeholder')) return linesOf(content);
    return linesOf(hint);
  };
  const leastLines = () => {
    const given = attr('rows');
    if (given === undefined) return is('shows 2 lines without rows') ? 2 : 3;
    const n = Number(given);
    if (n >= 1) return n;
    if (!is('does not warn about a bad rows')) valueWarning = true;
    if (Number.isNaN(n) && is('takes a rows that is no number as 1')) return 1;
    return n === 0 && is('takes a rows of 0 as 1') ? 1 : 3;
  };
  const mostLines = (least: number) => {
    const given = attr('max-rows');
    if (given === undefined) return is('grows without max-rows') ? Infinity : undefined;
    const n = Number(given);
    if (n >= 1) {
      if (is('grows past max-rows')) return Infinity;
      return is('lets max-rows win below rows') ? n : Math.max(n, least);
    }
    if (!is('does not warn about a bad max-rows')) valueWarning = true;
    return Number.isNaN(n) && is('grows without limit for a max-rows that is no number') ? Infinity : undefined;
  };
  type Fit = 'start' | 'typed' | 'set' | 'attributes' | 'width' | 'typeface' | 'pull';
  /** Sets the height of the text area anew; a faulty part leaves some of the reasons out. */
  const fitHeight = (why: Fit) => {
    if (!isArea) return;
    if (why === 'width' && is('keeps the height when the width changes')) return;
    if (why === 'typeface' && is('keeps the height when the typeface arrives')) return;
    const least = leastLines();
    const most = mostLines(least);
    const need = needed();
    const forgotten = (why === 'width' && is('fits anew after a pull when the width changes'))
      || (why === 'typeface' && is('fits anew after a pull when the typeface arrives'));
    if (pulled !== undefined && !forgotten) {
      if (need > pulled && is('grows after the reader has pulled it')) height = Math.min(need, most ?? pulled);
      else if (need < pulled && is('shrinks after the reader has pulled it')) height = Math.max(need, least);
      else height = pulled;
      return;
    }
    let next = most === undefined ? least : Math.min(most, Math.max(least, need));
    if (is('does not keep rows as the least')) next = Math.min(most ?? least, need);
    if (is('does not grow with its text')) next = least;
    if (is('does not shrink again')) next = Math.max(height, next);
    if (why === 'set' && is('does not grow when the page sets the value')) next = Math.min(height, next);
    height = next;
  };
  const tooMuch = () => linesOf(content) > height && !is('cuts off the text that does not fit');
  const longWord = () => spec.room === 'narrow'
    && content.split(' ').some((word) => word.length > longRun);
  /** Puts a text in where the cursor is. */
  const insert = (words: string) => {
    content = content.slice(0, caret) + words + content.slice(until ?? caret);
    caret += words.length;
    until = null;
    changed = true;
    readerTyped = true;
  };
  const leaveField = () => {
    if (focused === 'field') left = true;
    done();
    typing = false;
    if (changed && !is('sends no change event')) send('change');
    if (changed && is('sends change twice')) send('change');
    changed = false;
    focused = null;
  };
  /** The reader presses Enter in a text area. */
  const enterKey = () => {
    if (!usable()) return;
    if (is('sends the form on Enter') || (has('readonly') && is('sends the form on Enter in a read-only field'))) {
      submits++;
    }
    if (locked() || is('makes no line on Enter')) return;
    focused = 'field';
    insert('\n');
    send('input');
  };
  const areaKey = (name: string) => {
    if (name === 'Enter') enterKey();
    else if (focused !== 'field') return;
    else if (name === 'Tab') {
      if (!is('takes Tab as a character')) leaveField();
      else if (!locked()) {
        insert('\t');
        send('input');
      }
    } else if (name === 'PageDown') {
      if (has('readonly') && is('does not scroll a read-only field with the keys')) return;
      if (tooMuch()) scrolled = true;
    }
  };

  const value = (): string | number | null => {
    if (partial && is('gives the page a half entry as a value')) return halfText;
    if (isSlider) return is('reads the value of a slider as text') ? String(current) : current;
    if (isSelect) {
      if (on !== null) return on;
      if (is('reads an empty field as 0')) return 0;
      return is('reads no choice as an empty text') ? '' : null;
    }
    if (temporal) {
      if (content === '') return is('reads an empty field as 0') ? 0 : '';
      if (is('reads a day as it is written on the screen') && temporal !== 'time') return onScreen(content);
      return moved(content);
    }
    if (!isNumber) return trimmed(content);
    if (content === '') return is('reads an empty field as 0') ? 0 : null;
    return numeric.test(content) ? Number(content) : null;
  };
  const badInput = () => partial || (isNumber && content !== '' && !numeric.test(content));
  /** What a faulty part makes of a day or time on its way out, by the time zone of the machine. */
  const moved = (text: string) => {
    const hours = offsets[zone] ?? 0;
    if (is('moves a day to UTC') && hours > 0) return shifted(text, -hours);
    if (is('reads a day as midnight in UTC') && hours < 0) return shifted(text, hours);
    if (is('moves an hour that the clocks leave out') && zone === 'America/New_York'
      && text.startsWith('2027-03-14T02:')) return shifted(text, 1);
    return text;
  };
  /** Where the steps start: `min`, else the `value` attribute, else 0. */
  const base = (): number => {
    if (is('counts the steps from 0')) return 0;
    const min = num('min');
    const given = num('value');
    if (is('starts the steps at the value attribute before min') && Number.isFinite(given)) return given!;
    if (min !== undefined) return min;
    if (is('counts the steps from the number in the field')) return Number(value() ?? 0);
    return Number.isFinite(given) ? given! : 0;
  };
  /** A limit as the field takes it: one that no day or time is, is none. */
  const limitOf = (which: 'min' | 'max') => {
    const given = attr(which);
    if (!temporal || given === undefined) return given;
    if (wellFormed(temporal, given)) {
      return temporal === 'time' && is('takes a time limit by its whole hour') ? `${given.slice(0, 2)}:00` : given;
    }
    if (!shaped(temporal, given)) return undefined;
    if (is('compares a limit that does not exist as text')) return given;
    return is('rolls a limit that does not exist over') ? spelled(temporal, instant(temporal, given)) : undefined;
  };
  const temporalOutOfRange = (): 'above' | 'below' | 'between' | 'outside' | null => {
    if (!temporal || !wellFormed(temporal, content)) return null;
    const max = limitOf('max');
    const min = limitOf('min');
    const step = num('step');
    const onLimit = is('calls a value on a limit wrong');
    const past = (a: string, b: string) => (onLimit ? a >= b : a > b);
    const short = (a: string, b: string) => (onLimit ? a <= b : a < b);
    if (temporal === 'time' && min !== undefined && max !== undefined && min > max) {
      if (is('calls every time right in a span over midnight')) return null;
      if (is('does not let a span go over midnight')) return past(content, max) || short(content, min) ? 'outside' : null;
      if (is('takes only the late part of a night')) return short(content, min) ? 'outside' : null;
      if (is('takes only the early part of a night')) return past(content, max) ? 'outside' : null;
      return past(content, max) && short(content, min) ? 'outside' : null;
    }
    if (max !== undefined && past(content, max)) return 'above';
    if (min !== undefined && short(content, min)) return 'below';
    if (step !== undefined) {
      if (temporal === 'date' && is('does not call a day between two steps wrong')) return null;
      if (temporal === 'datetime-local' && is('ignores the step of a date and time')) return null;
      const start = attr('value');
      let from = is('counts the steps from 0') ? epochs[temporal]!
        : min ?? (start !== undefined && wellFormed(temporal, start) ? start : epochs[temporal]!);
      if (temporal === 'time' && is('counts the steps of a time from the whole hour')) from = `${from.slice(0, 2)}:00`;
      if ((units(temporal, content) - units(temporal, from)) % step !== 0) return 'between';
    }
    return null;
  };
  const outOfRange = (): 'above' | 'below' | 'between' | 'outside' | null => {
    if (temporal) return temporalOutOfRange();
    const n = value();
    if (!isNumber || typeof n !== 'number' || content === '') return null;
    const max = num('max');
    const min = num('min');
    const step = num('step');
    if (max !== undefined && n > max) return 'above';
    if (min !== undefined && n < min) return 'below';
    if (step !== undefined) {
      const steps = (n - base()) / step;
      if (Math.abs(steps - Math.round(steps)) > 1e-7) return 'between';
    }
    return null;
  };
  const limit = (text: string) => {
    if (!temporal || temporal === 'time') return text;
    const [year, month, date] = text.slice(0, 10).split('-');
    const clock = text.slice(11);
    if (is('writes the month as a number')) return `${date}/${month}/${year} ${clock}`;
    const names = is('writes the day in English on every page') ? monthsEn
      : lang === 'de' ? monthsDe : lang === 'th' ? monthsTh : monthsEn;
    const shown = lang === 'th' && is('writes the year of another calendar') ? Number(year) + 543 : year;
    return `${Number(date)} ${names[Number(month) - 1]} ${shown} ${clock}`;
  };
  /** Whether nothing is filled in; an empty first choice counts as nothing, as the platform has it. */
  const empty = () => {
    if (!isSelect) return content === '';
    if (on === null) return true;
    if (on !== '') return false;
    if (is('takes every empty value as not filled in')) return true;
    const first = drawn[0];
    return !has('placeholder') && first?.value === '' && !first.group && !is('takes an empty first choice as filled in');
  };
  /** A required choice that is left out, once the reader has left the field. */
  const missingChoice = () => isSelect && has('required') && empty()
    && (left || askedByPage || is('calls an empty required field wrong at once'))
    && !is('does not call a required choice wrong after it was left');
  const ownWords = () => {
    if (temporal && typing) return undefined;
    if (missingChoice()) {
      if (is('says nothing when a required choice is left out')) return undefined;
      if (is('says that a required value is missing')) return 'A value is missing';
      if (lang === 'de' && is('says nothing about a missing choice in German')) return '';
      return lang === 'de' && !is('says Choose one in English on every page') ? 'Bitte wählen' : 'Choose one';
    }
    if (temporal && partial) {
      if (is('says nothing about a half-entered field')) return undefined;
      return is('calls a half-entered field missing') ? 'A value is missing' : 'The entry is not complete';
    }
    const where = outOfRange();
    if (temporal) {
      const [min, max] = [limitOf('min'), limitOf('max')];
      if (where === 'above' && !is('does not say what is allowed above max')) return `At most ${limit(max!)}`;
      if (where === 'below' && !is('does not say what is allowed below min')) return `At least ${limit(min!)}`;
      if (where === 'between' && !is('does not say what is allowed between steps')) {
        return temporal === 'date' ? `In steps of ${num('step')} days` : `In steps of ${num('step')! / 60} minutes`;
      }
      if (where !== 'outside') return undefined;
      return is('names the ends of a night the other way round')
        ? `Between ${max} and ${min}` : `Between ${min} and ${max}`;
    }
    if (where === 'above' && !is('does not say what is allowed above max')) return `At most ${attr('max')}`;
    if (where === 'below' && !is('does not say what is allowed below min')) return `At least ${attr('min')}`;
    if (where === 'between' && !is('does not say what is allowed between steps')) return `In steps of ${attr('step')}`;
    return undefined;
  };
  const errorWords = () => {
    if (is('puts its own words over the error of the page')) return ownWords() ?? attr('error');
    return attr('error') ?? ownWords();
  };
  /** Words the page took away that a faulty part still shows and says. */
  let stale: string | undefined;

  /** The words of a setting as the field shows them: as they are, unless a faulty part reads them as markup. */
  const plain = (name: 'label' | 'help' | 'error', text: string | undefined) => (
    text !== undefined && is(`reads the ${name} as markup`) ? unmarked(text) : text);
  const label = () => plain('label', attr('label'))
    ?? (is('takes the placeholder as the label') ? attr('placeholder') : undefined);
  const hidden = () => has('label-hidden') && !is('shows a label that is to be hidden')
    && !(isSelect && is('shows the hidden label of a select field'));
  const labelSeen = () => label() !== undefined && !hidden() && !is('hides every label');
  const helpWords = () => (errorWords() && is('drops the help while an error is shown')
    ? undefined : plain('help', attr('help')));
  const shownError = () => plain('error', errorWords());
  const words = (list: (string | undefined)[]) => list.filter((w): w is string => w !== undefined);
  /** Words that a faulty part shows after a check by the page, without calling the field wrong. */
  const checkWords = (to: 'eye' | 'told') => (!isSelect && formChecks.length && has('required') && empty()
    && (is('shows what is missing at a check by the page though the field is not told wrong')
      || is(to === 'eye' ? 'shows what is missing at a check by the page to the eye only'
        : 'tells what is missing at a check by the page to assistive technology only'))
    ? 'A value is missing' : undefined);
  const seenWords = () => words([
    labelSeen() ? label() : undefined, helpWords(), shownError(), stale, checkWords('eye'),
    is('does not show the unit') ? undefined : attr('unit'),
    requirable() && !is('shows no sign of required') ? 'required' : undefined,
  ]);
  const description = () => words([
    helpWords(), has('help') && is('does not describe the field with the error') ? undefined : shownError(), stale,
    checkWords('told'), is('does not tell the unit') ? undefined : attr('unit'),
  ]);
  const name = () => {
    if (!has('label-hidden') && !has('placeholder') && is('gives the field no name')) return '';
    if (has('label-hidden') && is('names a hidden label to nobody')) return '';
    if (has('label') && has('placeholder') && is('names the field after its placeholder')) return attr('placeholder')!;
    if (isArea && has('label') && has('placeholder') && is('names a text area after its placeholder')) {
      return attr('placeholder')!;
    }
    const aria = is('does not pass aria-label to the input') ? undefined : attr('aria-label');
    return label() ?? aria ?? '';
  };
  const wrong = () => {
    if (is('does not tell that the field is wrong') && attr('error') !== undefined) return false;
    if (stale !== undefined && is('keeps telling that the field is wrong')) return true;
    if (temporal && typing) return errorWords() !== undefined;
    if (badInput()) return !is('does not call no number wrong');
    if (outOfRange() === 'between' && is('does not call a number between two steps wrong')) return false;
    if (errorWords() !== undefined || outOfRange() || missingChoice()) return true;
    if (isSlider && has('required') && is('calls a required slider wrong')) return true;
    if (left && has('required') && !empty() && is('calls a filled required field wrong after it was left')) return true;
    if (isArea && left && has('required') && empty()) {
      return !is('does not call an empty required field wrong after it was left');
    }
    if (has('required') && empty()) return askedByPage || is('calls an empty required field wrong at once');
    return isNumber && content === '' && is('calls an empty number field wrong');
  };
  const invalid = () => {
    const now = wrong();
    if (now) wasWrong = true;
    return now || (wasWrong && is('stays wrong once it was wrong'));
  };
  const inputType = () => {
    if (isSlider) return is('reads every type as text') ? 'text' : 'range';
    if (temporal) {
      if (is('reads every type as text')) return 'text';
      const given = attr('type');
      if (given !== undefined && is('takes the type the page gives')) return given;
      if (given !== undefined && !types.includes(given) && is('keeps an unknown type word')) return given;
      return temporal;
    }
    if (isNumber) return 'number';
    if (isArea) {
      if (is('reads every type as text')) return 'text';
      const word = attr('type');
      if (word !== undefined && is('takes the type the page gives')) return word;
      return word !== undefined && !types.includes(word) && is('keeps an unknown type word') ? word : 'textarea';
    }
    const given = attr('type') ?? 'text';
    if (is('reads every type as text')) return 'text';
    if (is('knows no type but text and email') && given !== 'email') return 'text';
    return types.includes(given) || is('keeps an unknown type word') ? given : 'text';
  };
  /** Whether a faulty slider calls itself invalid; a right one never does. */
  const sliderRefused = () => {
    if (!isSlider) return false;
    const given = num('value');
    if (given !== undefined && (given > highest() || given < lowest())
      && is('calls a slider given a value outside its limits invalid')) return true;
    return has('error') && is('takes the error of the page as the validity of a slider');
  };
  const validInput = () => (temporal !== undefined && partial && is('says that a half entry is valid'))
    || !(has('required') && empty())
    && !(isSelect && on === '' && empty() && is('calls an empty first choice not valid though it is not required'))
    && !(!isNumber && !isArea && attr('type') === 'email' && content !== '' && !content.includes('@'))
    && !badInput() && !outOfRange() && !(temporal && content !== '' && !wellFormed(temporal, content));

  const usable = () => !has('disabled');
  const locked = () => !usable() || (has('readonly') && !is('lets a read-only field be typed in'));

  const stepBy = (by: 1 | -1, pressed = false) => {
    if (locked()) return;
    const at = value();
    if (typeof at !== 'number') return;
    const step = num('step') ?? 1;
    const min = num('min');
    const max = num('max');
    const start = base();
    let next = at + by * step;
    const along = (next - start) / step;
    if (Math.abs(along - Math.round(along)) > 1e-7) {
      const down = by > 0 !== is('leaves out the next step from between two');
      next = start + (down ? Math.floor(along) : Math.ceil(along)) * step;
    }
    /* A faulty part counts no decimals in a number that the language writes with an exponent. */
    const places = (n: number) => (is('takes a step below a millionth for none')
      ? (String(n).split('.')[1]?.split('e')[0]?.length ?? 0) : decimals(n));
    if (!is('adds decimals without rounding')) next = rounded(next, Math.max(places(step), places(start)));
    if (!is('steps past the ends') && ((max !== undefined && next > max) || (min !== undefined && next < min))) return;
    content = written(next);
    caret = content.length;
    if (!(pressed && !has('max') && is('sends no events from the buttons'))) {
      send('input');
      send('change');
    }
  };
  const atEnd = () => {
    const at = value();
    if (typeof at !== 'number' || is('does not say that a button is at its end')) return [];
    const step = num('step') ?? 1;
    const min = num('min');
    const max = num('max');
    return [
      ...(min !== undefined && at - step < min ? ['less'] : []),
      ...(max !== undefined && at + step > max ? ['more'] : []),
    ];
  };

  /** What the field does when the reader is done with what they typed. */
  const done = () => {
    if (is('trims the text when the reader leaves')) content = content.trim();
    const where = temporal ? outOfRange() : null;
    if ((where === 'above' || where === 'outside') && is('cuts a large number to max')) content = attr('max')!;
    if ((where === 'below' || where === 'outside') && is('raises a small number to min')) content = attr('min')!;
    if (where === 'between' && is('rounds a number to the step')) {
      const size = num('step')! * (temporal === 'date' ? 86400000 : 1000);
      content = spelled(temporal!, Math.round(instant(temporal!, content) / size) * size);
    }
    const n = value();
    if (!isNumber || typeof n !== 'number') return;
    const max = num('max');
    const min = num('min');
    const step = num('step');
    if (max !== undefined && n > max && is('cuts a large number to max')) content = String(max);
    if (min !== undefined && n < min && is('raises a small number to min')) content = String(min);
    if (step !== undefined && is('rounds a number to the step')) content = String(Math.round(n / step) * step);
  };

  /** Whether the focus can be put on the field. */
  const takesFocus = () => (usable() || is('lets a disabled field take the focus'))
    && !(has('readonly') && is('keeps the focus out of a read-only field'));
  const apply = (step: Step) => {
    if (step.do === 'call' && (step.method === 'checkValidity' || step.method === 'reportValidity')) {
      const passed = isSlider ? !sliderRefused() : validInput() || is('says that the check passes');
      const kind = isSlider ? 'slider' : 'field';
      const lost = is(`does not pass ${step.method} on to a ${kind}` as Sample);
      answers.push(lost ? null : passed);
      if (!passed || is('sends an invalid event at a check of a valid slider')) invalidEvents++;
      if (step.method === 'reportValidity' && is('moves the focus to a valid slider at reportValidity')) focused = 'field';
      /* A check that is reported takes the reader to a field that is not valid. */
      const reports = step.method === 'reportValidity'
        ? !is('only checks at reportValidity and tells the reader nothing') : is('tells the reader at checkValidity');
      if (!isSlider && !passed && !lost && reports) focused = 'field';
      return;
    }
    if (step.do === 'empty') {
      if (locked()) return;
      focused = 'field';
      changed = true;
      partial = false;
      content = '';
      letIn('field is emptied');
      return;
    }
    if (step.do === 'focus') {
      if (takesFocus()) focused = 'field';
    } else if (step.do === 'leave') {
      leaveField();
    } else if (step.do === 'call') {
      if (step.method === 'focus') {
        if (takesFocus() && !is('does not pass focus() to the control')) focused = 'field';
      } else if (!is('does not pass select() to the control')) {
        caret = 0;
        until = content.length;
      }
    } else if (step.do === 'setCaret') {
      if (is('does not pass on the cursor place that the page sets')) return;
      caret = step.at!;
      until = step.to === undefined || is('sets only the cursor when the page sets a selection') ? null : Number(step.to);
    } else if (step.do === 'paste') {
      if (locked()) return;
      focused = 'field';
      insert(broken(step.text!, 'paste'));
      send('input');
    } else if (step.do === 'stretch') {
      if (is('cannot be pulled higher')) return;
      pulled = step.lines;
      widened = step.wider === true && is('can be pulled wider');
    } else if (step.do === 'width' || step.do === 'typefaceArrives') folds = step.folds;
    else if (step.do === 'key' && isArea) areaKey(step.key!);
    else if (step.do === 'pressLabel') {
      if (!is('does nothing when the label is pressed')) focused = 'field';
    } else if (step.do === 'enter') {
      if (locked()) return;
      focused = 'field';
      changed = true;
      readerTyped = true;
      partial = step.leaveOut !== undefined;
      halfText = partial ? String(step.value) : '';
      typing = (partial || step.typed === true || is('says nothing of a picked day until it is left'))
        && !is('complains while a day is typed') && !(temporal === 'time' && is('complains while a time is typed'));
      content = partial ? '' : String(step.value);
      if (!partial) {
        letIn('day is filled in');
        send('input');
      }
    } else if (step.do === 'type') {
      if (locked()) return;
      focused = 'field';
      for (const letter of step.text!) {
        if (isArea && letter === '\n') enterKey();
        else {
          insert(letter);
          send('input');
        }
      }
    } else if (step.do === 'caret') {
      caret = step.at!;
      until = null;
    } else if (step.do === 'set') {
      if (!is('does not show the value the page sets')) {
        content = markedUp(broken(taken(String(step.value)), 'page'));
        partial = false;
        typing = false;
        letIn('page writes the value');
      }
      caret = content.length;
      until = null;
      if (is('sends events when the page sets the value')) {
        send('input');
        send('change');
      }
    } else if (step.do === 'change') {
      const before = attr('error');
      const limitComes = ['min', 'max', 'step'].some((k) => k in step.attributes!);
      const kept = is('does not take a limit that the page changes')
        || (partial && is('drops a limit that comes while a day is half entered'))
        ? Object.fromEntries(Object.entries(step.attributes!).filter(([k]) => k !== 'min' && k !== 'max'))
        : step.attributes;
      const limits = ['min', 'max', 'step'];
      const coming = Object.entries(kept!);
      if (partial) {
        heldBack = { ...heldBack, ...Object.fromEntries(coming.filter(([k]) => limits.includes(k))) };
        attributes = { ...attributes, ...Object.fromEntries(coming.filter(([k]) => !limits.includes(k))) };
      } else attributes = { ...attributes, ...kept };
      if ('min' in step.attributes! && is('loses a half-entered day when min comes')) partial = false;
      if ('step' in step.attributes! && is('loses a half-entered day when step comes')) partial = false;
      keep(kept);
      if (limitComes && is('loses a half-entered day when a limit changes')) partial = false;
      if (is('loses a half-entered value when words change')) partial = false;
      if (is('drops the attributes it does not know')) attributes = { ...attributes, maxlength: null };
      const after = attr('error');
      /* A faulty part that has dropped the half entry holds nothing back any more. */
      const dropped = !partial || is('builds the input anew when words change');
      if (dropped) {
        attributes = { ...attributes, ...heldBack };
        heldBack = {};
      }
      if (before !== undefined && after === undefined
        && (is('keeps the words of an error taken away') || is('keeps telling that the field is wrong'))) {
        stale = is('keeps the words of an error taken away') ? before : '';
      }
      if (after !== undefined && after !== before && focused === 'field') {
        const politeness = is('says an error that comes as an alert') ? 'assertive' : 'polite';
        announced.push({ words: after, politeness });
        if (is('says an error that comes twice')) announced.push({ words: after, politeness });
      }
      if (is('builds the input anew when words change')) {
        partial = false;
        content = '';
        caret = 0;
      }
      if (is('moves the cursor to the end when words change')) caret = content.length;
      if ('required' in step.attributes! && is('moves the cursor to the end when the field becomes required')) {
        caret = content.length;
      }
      if (isNumber && readerTyped && limitComes && is('writes the number anew when a limit changes')) content = '';
      if (step.attributes!.disabled === true && is('loses what is typed when it is switched off')) {
        content = '';
        caret = 0;
      }
      if ('type' in step.attributes! && is('moves the cursor to the end when the type changes')) caret = content.length;
      if (is('drops the focus when words change') && step.attributes!.label !== undefined) focused = null;
    } else if (step.do === 'scroll') {
      if (is('changes the number on scroll')) stepBy(1);
    } else if (step.do === 'copy') copied = is('makes read-only text impossible to copy') ? '' : content;
    else if (step.do === 'press') stepBy(step.button === 'more' ? 1 : -1, true);
    else if (step.do === 'key') {
      if (!is('does not take the arrow keys')) stepBy(step.key === 'ArrowUp' ? 1 : -1);
    }
  };

  const expected = vector.expect as Record<string, unknown>;
  const asked = (k: string) => (expected[k] ?? []) as string[];
  const within = (list: string[], entry: string) => list.some((w) => w.includes(entry));
  /** Whether there are words of the field's own among those seen under it, or in its description. */
  const hasOwnWords = (to: 'eye' | 'told') => {
    const words = attr('error') === undefined ? shownError() ?? checkWords(to) : undefined;
    return words !== undefined && words !== '' && (to === 'eye' ? seenWords() : description()).includes(words);
  };

  const sent = (): Record<string, string> => {
    if (has('disabled') && !is('sends a disabled field')) return {};
    if (has('readonly') && is('does not send a read-only field')) return {};
    const under = readerTyped && is('sends the value under another name') ? 'field' : attr('name')!;
    if (isSelect) {
      if (on !== null) return { [under]: on };
      return is('sends an empty text when no choice is on') ? { [under]: '' } : {};
    }
    const out = is('sends the unit with the value') && has('unit') ? `${content} ${attr('unit')}` : sentText();
    return { [under]: is('joins the lines in what it sends') ? out.split('\n').join(' ') : out };
  };
  const buttons = () => (isNumber && (!has('no-steps') || is('keeps the buttons with no-steps')) ? ['less', 'more'] : []);
  const buttonName = (button: string) => {
    if (is('names both buttons alike')) return label() ?? '';
    const what = button === 'less' ? 'Less' : 'More';
    return is('names the buttons without the label') ? what : `${what} ${label() ?? ''}`;
  };
  const missing = attr('label') === undefined;
  const labelWarning = () => missing && !(dated && is('does not warn about a missing label on a time or date and time field'))
    && !(!has('placeholder') && is('does not warn about a missing label'))
    && !(has('placeholder') && is('takes the placeholder as the label'))
    && !(has('aria-label') && is('does not warn when only aria-label names the field'));
  const inOrder = () => {
    const shown = seenWords().join(' ');
    let from = 0;
    return asked('textInOrder').filter((entry) => {
      const at = shown.indexOf(entry, from);
      if (at >= 0) from = at + entry.length;
      return at >= 0;
    });
  };
  const sentText = () => {
    if (!temporal || content === '') return trimmed(content);
    return is('sends the value with a zone') ? `${moved(content)}Z` : moved(content);
  };

  const inList = (words: string) => {
    const shown = is('reads the labels of choices as markup') ? unmarked(words) : words;
    return is('cuts the words of a choice off in the list') ? shown.slice(0, 20) : shown;
  };
  const list = () => {
    type Entry = { label: string; value: string; off?: boolean };
    const all: (Entry | { group: string; choices: Entry[] })[] = [];
    if (scripted && has('placeholder') && is('lets the placeholder be picked again')) {
      all.push({ label: attr('placeholder')!, value: '' });
    }
    for (const d of drawn) {
      if (d.hidden && !is('offers a hidden option')) continue;
      const entry = { label: inList(d.label), value: d.value, ...(d.off ? { off: true } : {}) };
      const heading = d.group && is('reads the name of a group as markup') ? unmarked(d.group) : d.group;
      if (!d.group || is('drops the groups')) {
        all.push(entry);
        continue;
      }
      const last = all[all.length - 1];
      let group = is('makes two groups of a group in two pieces')
        ? (last && 'group' in last && last.group === heading ? last : undefined)
        : all.find((one): one is { group: string; choices: Entry[] } => 'group' in one && one.group === heading);
      if (!group || !('group' in group)) {
        group = { group: heading!, choices: [] };
        all.push(group);
      }
      group.choices.push(entry);
    }
    return all;
  };
  const shownWords = () => {
    if (!scripted) return '';
    if (on !== null) {
      const words = find(on)?.label ?? onWords;
      return is('reads the labels of choices as markup') ? unmarked(words) : words;
    }
    const hint = attr('placeholder') ?? '';
    if (is('does not show the placeholder in the control')) return '';
    return is('reads the placeholder as markup') ? unmarked(hint) : hint;
  };
  /** The words of the page's own options that are seen or told beside the control and its list. */
  const stray = () => {
    const bare = is('leaves the options of the page seen and told') || gone || unhidden
      || (!scripted && is('shows the options of the page until its script has run'));
    return bare ? ownPage.map((c) => c.label) : [];
  };
  const longChoice = () => spec.room === 'narrow' && drawn.some((d) => d.label.length > 30);
  const longLabel = () => spec.room === 'narrow' && (attr('label')?.length ?? 0) > 30;
  const longWords = () => isSlider && spec.room === 'narrow' && shownValue().length > 30;

  const otherWarning = () => labelWarning() || valueWarning
    || (isSelect && has('readonly') && !is('does not warn about readonly on a select'))
    || (isSlider && has('required') && !is('does not warn about required on a slider'))
    || (isSlider && has('readonly') && !is('does not warn about readonly on a slider'));

  /** What a driver would read from this field now. */
  const observe = (): Record<string, unknown> => ({
    answers: [...answers],
    invalidEvents,
    sent: sent(),
    touched: touched(),
    wordsOfItsOwn: hasOwnWords('eye') && hasOwnWords('told'),
    ownWordsSeen: hasOwnWords('eye'),
    ownWordsTold: hasOwnWords('told'),
    inputType: inputType(),
    valid: (validInput() && !sliderRefused()) || is('says an invalid input is valid'),
    checkPasses: validInput() || is('says that the check passes'),
    name: name(),
    labelSeen: labelSeen(),
    focused,
    warned: otherWarning() || wordWarnings > 0,
    warnings: (otherWarning() ? 1 : 0) + wordWarnings,
    native: !is('draws its own list in place of the platform select'),
    shown: shownWords(),
    list: list(),
    stray: stray(),
    ownKept: is('moves the options of the page into its control') ? [] : ownPage.map((c) => c.label),
    stillThere: asked('stillThere').filter((words) => drawn.some((d) => d.label === words && marked.get(words) === d.element)),
    lines: height,
    scrollsInside: tooMuch(),
    scrolled,
    submits,
    selected: content.slice(caret, until ?? caret),
    pageSelection: is('tells the page no selection') ? [0, 0] : [caret, until ?? caret],
    fieldSideways: longWord() && is('lets a long word scroll the field sideways'),
    widthChanged: widened
      || (readerTyped && spec.place === 'cell' && is('lets the text set the width in a table cell'))
      || (readerTyped && spec.place === 'row' && is('lets the text set the width in a shared row')),
    asWideAsText: !(spec.place === 'cell' && is('makes a text area narrower than a text field in a table cell'))
      && !(spec.place === 'row' && is('makes a text area narrower than a text field in a shared row')),
    formChecks: [...formChecks],
    sideways: (longWord() && is('lets a long word widen the page'))
      || (longChoice() && is('lets a long choice widen the page'))
      || (longLabel() && is('lets a long label widen the page'))
      || (longWords() && is('lets long words widen the page')),
    inPlace: !(longChoice() && (is('lets a long choice widen the page') || is('lets a long choice widen the control')))
      && !(longWords() && (is('lets long words widen the page') || is('lets long words widen the control')))
      && !widened && !(longWord() && is('lets a long word widen the page')),
    textInOrder: inOrder(),
    badInput: badInput() && !is('does not pass on badInput'),
    atEnd: atEnd(),
    text: asked('text').filter((e) => within(seenWords(), e)),
    noText: asked('noText').filter((e) => !within(seenWords(), e)),
    seenBelow: is('does not show the help under the field') ? [] : asked('seenBelow').filter((e) => within(seenWords(), e)),
    descriptionHas: asked('descriptionHas').filter((e) => within(description(), e)),
    notSaid: asked('notSaid').filter((e) => !within([name(), ...seenWords(), ...description()], e)),
    toldHas: asked('toldHas').filter((e) => within([name(), ...description()], e)),
    invalid: invalid(),
    announced: [...announced],
    requiredTold: requirable() && !is('does not tell that it is required'),
    requiredSeen: within(seenWords(), 'required'),
    value: value(),
    numberProperties: is('keeps what a number property gave first') ? firstProperties
      : isSlider ? numberProperties() : null,
    typed: content,
    caret,
    events: [...events],
    onInput: Object.fromEntries([...passedOn, ...(isArea ? ['placeholder'] : [])]
      .filter((k) => onIt(k) !== undefined && !is('drops the attributes it does not know')
        && !(k === 'placeholder' && is('does not pass the placeholder to the control')))
      .map((k) => [k, onIt(k)])),
    copied,
    focusSeen: !is('draws no focus mark'),
    readings,
    namedWithLabel: buttons().filter((b) => buttonName(b).includes(label()!)),
    namesDiffer: buttonName('less') !== buttonName('more'),
    buttons: buttons(),
    told: told(),
    shownValue: shownValue(),
    heard: [...heard],
    thumbAt: thumbAt(),
    target: !is('makes the thumb too small to press'),
    standsOut: ['line', 'thumb'].filter((what) => !is(`draws a faint ${what}` as Sample)
      && !(what === 'line' && spec.scheme === 'dark' && is('draws a faint line on a dark page'))),
  });

  /** The steps that only a select field has, and those that mean something else there. */
  const applySelect = (step: Step): boolean => {
    if (step.do === 'choose') {
      if (!scripted || !usable() || (has('readonly') && is('lets readonly stop the choice'))) return true;
      focused = 'field';
      const choice = drawn.find((d) => inList(d.label) === step.words && (!d.hidden || is('offers a hidden option')));
      if (!choice && step.words === attr('placeholder') && is('lets the placeholder be picked again')) {
        intent = { from: 'reader' };
        take(null);
        readerSends(step.by);
      }
      if (!choice || choice.off) return true;
      if (choice.value === on && !is('sends events when the chosen one is chosen again')) return true;
      intent = { from: 'reader' };
      if (!is('brings back the waiting value after the reader has chosen')) waiting = undefined;
      take(choice.value);
      readerTyped = true;
      readerSends(step.by);
    } else if (step.do === 'browserPutsBack') {
      const back = String(step.value);
      take(back);
      waiting = undefined;
      readerTyped = true;
      intent = is('takes what the browser puts back as set by the page') ? { from: 'page', value: back } : { from: 'reader' };
      if (is('forgets at the next change what the browser put back')) {
        intent = { from: 'start' };
        restored = true;
      }
    } else if (step.do === 'set' || step.do === 'setThroughForm') {
      if (step.do === 'setThroughForm') throughForm = true;
      if (!is('does not show the value the page sets')) {
        const wanted = String(step.value);
        intent = { from: 'page', value: wanted };
        if (!is('brings back the waiting value after the page has set another')) waiting = undefined;
        if (wanted === '' && is('takes an empty value that the page sets for none')) {
          intent = { from: 'nothing' };
          take(null);
        } else take(find(wanted) ? wanted : instead(wanted, on));
      }
      if (is('sends events when the page sets the value')) {
        send('input');
        send('change');
      }
    } else if (step.do === 'setOptions') {
      property = step.options;
      choicesAnew();
    } else if (step.do === 'addOwn') {
      ownPage = [...ownPage, step.choice!];
      if (!is('does not follow an option that the page adds')) ownFollowed = [...ownFollowed, step.choice!];
      if (is('takes the own options again once the page changes them')) property = undefined;
      choicesAnew();
    } else if (step.do === 'removeOwn') {
      ownPage = ownPage.filter((c) => c.label !== step.words);
      if (!is('does not follow an option that the page removes')) {
        ownFollowed = ownFollowed.filter((c) => c.label !== step.words);
      }
      choicesAnew();
    } else if (step.do === 'rewordOwn') {
      const reworded = (c: Choice) => (c.label === step.words ? { ...c, label: String(step.to) } : c);
      ownPage = ownPage.map(reworded);
      ownFollowed = ownFollowed.map(reworded);
      choicesAnew();
    } else if (step.do === 'rewriteOwn') {
      const before = ownFollowed;
      ownPage = [...step.choices!];
      let next = [...ownPage];
      if (is('does not follow an option that the page adds')) {
        next = next.filter((c) => before.some((b) => b.value === c.value));
      }
      if (is('does not follow an option that the page removes')) {
        next = [...next, ...before.filter((b) => !ownPage.some((c) => c.value === b.value))];
      }
      ownFollowed = is('does not follow content written anew') ? before : next;
      gone = is('loses its control when the content is written anew');
      unhidden = is('leaves the content written anew seen and told');
      choicesAnew();
    } else if (step.do === 'reset') {
      if (is('keeps the choice when the form is reset')) return true;
      intent = { from: 'start' };
      waiting = undefined;
      on = null;
      if (is('forgets at a reset the option that was marked selected')) unmarkedStart = true;
      settle(false);
      if (is('goes to the first choice at a reset though it is off') && !has('value') && !has('placeholder')
        && !drawn.some((d) => d.selected)) take(drawn[0]?.value ?? null);
      if (is('shows the first choice until the turn after a reset')) {
        take(drawn.find((d) => !d.off)?.value ?? null);
        pendingReset = true;
      }
      if (is('sends events when the form is reset')) {
        send('input');
        send('change');
      }
    } else if (step.do === 'turnOffOwn') {
      const off = (c: Choice) => (c.label === step.words ? { ...c, disabled: true } : c);
      ownPage = ownPage.map(off);
      if (!is('does not follow an option that the page turns off')) ownFollowed = ownFollowed.map(off);
      choicesAnew();
      if (drawn.find((d) => d.value === on)?.off && is('goes back to the start when the chosen option is turned off')) {
        take(startValue());
      }
    } else if (step.do === 'turnOnOwn') {
      const usableAgain = (c: Choice) => (c.label === step.words ? { ...c, disabled: false } : c);
      ownPage = ownPage.map(usableAgain);
      if (!is('does not follow an option that the page turns on')) ownFollowed = ownFollowed.map(usableAgain);
      choicesAnew();
    } else if (step.do === 'moveOwn') {
      const place = drawn.findIndex((d) => d.value === on);
      const moved = (list: Choice[]) => {
        const one = list.filter((c) => c.label === step.words);
        const rest = list.filter((c) => c.label !== step.words);
        return [...rest.slice(0, Number(step.to)), ...one, ...rest.slice(Number(step.to))];
      };
      ownPage = moved(ownPage);
      if (!is('does not follow an option that the page moves')) ownFollowed = moved(ownFollowed);
      choicesAnew();
      if (is('keeps the choice by its place when options move')) take(drawn[place]?.value ?? null);
    } else if (step.do === 'mark') {
      marked = new Map(drawn.map((d) => [d.label, d.element]));
      before = drawnAs();
      rewritten.clear();
    }
    else if (step.do === 'run') {
      scripted = true;
      draw();
      settle(false);
    } else {
      if (step.do === 'leave' && focused === 'field') left = true;
      if (step.do === 'change') {
        if ('value' in step.attributes! || 'placeholder' in step.attributes!) startTouched = true;
        if (restored || (throughForm && is('loses at the next change what the page set through the form'))) {
          apply(step);
          restored = false;
          throughForm = false;
          intent = { from: 'start' };
          on = null;
          settle(false);
          return true;
        }
      }
      if (step.do === 'change' && is('builds the input anew when words change')) {
        intent = { from: 'start' };
        on = null;
        drawn = [];
        draw();
        settle(false);
      }
      return false;
    }
    return true;
  };

  fitHeight('start');

  /** Why the height of a text area is set anew after a step. */
  const reasons: Record<string, Fit> = {
    set: 'set', change: 'attributes', width: 'width', typefaceArrives: 'typeface', stretch: 'pull',
  };

  return {
    apply: (step: Step) => {
      if (step.do === 'checkForm') {
        formChecks.push(validInput() || is('says that the check passes'));
        if (is('takes a check by the page for a try to send')) askedByPage = true;
      } else if (isSlider) applySlider(step);
      else if (!(isSelect && applySelect(step))) apply(step);
      if (step.do === 'change' && readerPick !== null && is('puts the choice of the reader back at the next change of a setting')) {
        if (isSelect) take(readerPick);
        else content = readerPick;
      }
      fitHeight(reasons[step.do] ?? 'typed');
      if (is('warns at once about a value that is not there')) warn();
    },
    endOfTurn: () => {
      /* The settings of the start that came in one turn with the first choices count as if they came before them. */
      if (isSelect && startTouched && !hadChoices && intent.from === 'start'
        && !is('keeps the start it took before all settings were given')) {
        on = null;
        settle(false);
      }
      if (pendingReset) {
        pendingReset = false;
        on = null;
        settle(false);
      }
      startTouched = false;
      hadChoices = drawn.length > 0;
      settleNumber();
      warn();
    },
    observe,
    name,
    value,
    invalid,
    limits: () => stuck ?? pull?.held ?? limitsNow(),
    setLimit: (which: 'min' | 'max', text: string) => {
      attributes = { ...attributes, [which]: text };
    },
  };
}

export function runVector(vector: ConformanceVector, fault?: Sample): Record<string, unknown> {
  earlyYearsMoved = fault === 'takes a year before 100 for one of the nineteen hundreds';
  yearZeroTaken = fault === 'takes year 0000 for a year in a day' ? 'date'
    : fault === 'takes year 0000 for a year in a date and time' ? 'datetime-local' : undefined;
  const steps = vector.steps as unknown as Step[];
  const is = (sample: Sample) => fault === sample;
  const first = steps[0];
  const fields = [first, ...(first.second ? [first.second] : [])].map((spec) => makeField(vector, first, spec, fault));
  const readings: Record<string, unknown>[] = [];
  const endOfTurn = () => fields.forEach((one) => one.endOfTurn());
  endOfTurn();

  /** What a faulty part does on its own to the other field of a span. */
  const couple = () => {
    if (fields.length < 2 || !is('sets the limits of the other field itself')) return;
    const [from, to] = fields.map((one) => one.value());
    if (typeof to === 'string' && to !== '') fields[0].setLimit('max', to);
    if (typeof from === 'string' && from !== '') fields[1].setLimit('min', from);
  };
  const observe = (): Record<string, unknown> => {
    const wrong = fields.flatMap((one, i) => (one.invalid() ? [i + 1] : []));
    const onlyOne = fields.length > 1 && wrong.length > 0;
    return {
      ...fields[0].observe(),
      values: fields.map((one) => one.value()),
      wrongFields: onlyOne && is('tells only the first field of a span wrong') ? wrong.filter((n) => n === 1)
        : onlyOne && is('tells only the second field of a span wrong') ? wrong.filter((n) => n === 2) : wrong,
      limits: fields.map((one) => one.limits()),
      group: first.group === undefined ? null : {
        name: first.group,
        inputs: is('takes the fields out of their group') ? [] : fields.map((one) => one.name()),
      },
    };
  };

  const note = (step: Step) => {
    const now = observe();
    readings.push(Object.fromEntries(step.of!.map((k) => [k, now[k]])));
  };
  for (const step of steps.slice(1)) {
    if (step.do === 'read') note(step);
    else {
      for (const one of step.do === 'together' ? step.steps! : [step]) {
        /* A `read` in one turn with other steps notes at that very moment. */
        if (one.do === 'read') note(one);
        else fields[(one.field ?? 1) - 1].apply(one);
        couple();
      }
      endOfTurn();
    }
  }
  return { ...observe(), readings };
}
