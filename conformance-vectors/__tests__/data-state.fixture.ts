/**
 * A logic model of the state of the data. It draws nothing: it works out, from the steps of a case, what a driver would
 * read from a part that keeps the rules, or from one with a single fault. Every case takes the one path below, and every
 * fault is at work in every case.
 */
import type { ConformanceVector } from '../schema.js';

export const samples = [
  // DS-1: what is there
  'does not say what is there', 'says something of its own for whole', 'takes an unknown word for whole',
  'shows an unknown word as it is given', 'does not tell of an unknown word', 'says the same for empty and unread',
  'says the same for withheld and empty', 'says the same for reading and unread', 'writes a zero for empty',
  'never says how many', 'shows any counts it is given', 'does not tell of counts that it cannot use',
  'takes a count of 0 for none', 'shows the counts of any state', 'keeps the first state',
  'says its words in English on every page', 'keeps the words of the old language', 'warns about every line',
  // DS-2: how old
  'says no age', 'says an age of now without as-of', 'rounds the age', 'does not count the age on',
  'takes only a T between the date and the time', 'takes only an offset with a colon', 'takes small letters',
  'takes a time without a zone', 'does not tell of a time that is no moment', 'is never late',
  'is late ten seconds early', 'is late ten seconds after the limit', 'does not become late by itself',
  'does not look again after the background', 'stays late at a new as-of', 'warns as soon as it is late', 'never warns',
  'counts late from as-of although heard-at is set', 'shows the age of heard-at', 'does not say when it was last heard',
  'says when it was heard although it is not late', 'says nothing of heard-at without as-of', 'does not read from',
  'keeps from after it is taken away', 'ignores very-late-after without late-after',
  'takes late-after although very-late-after is smaller', 'does not tell of limits that do not fit',
  'takes a limit that is no number for 0', 'does not tell of a limit that is no number',
  'does not tell of a heard-at that is no moment', 'takes a heard-at that is no moment for a sign of life',
  'does not tell of a from that is no moment', 'sends nothing when from is no moment',
  // DS-3: both at once
  'says late in place of what is there', 'does not say late beside what is there', 'drops the age of unread data',
  // DS-4: why
  'does not show why', 'shows why before the words', 'reads why as markup', 'keeps why after it is taken away',
  'shows why only beside other words',
  // DS-5: what it is about
  'describes nothing', 'describes only the first of the ids', 'replaces the description of the page',
  'puts its words before the description of the page', 'takes the whole description away with for',
  'keeps the description after for is taken away', 'keeps the first words in the description',
  'lets the last line replace the others', 'puts the line that changed last', 'does not find a thing drawn anew',
  'does not find a thing that comes later', 'does not tell of a for that names nothing',
  'does not tell of a for that names plain text', 'describes plain text', 'shows the whole line in the short form',
  'shows why in the short form', 'draws no mark in the short form', 'tells only the short form',
  'describes with the short form', 'keeps the short form', 'drops late in the short form when something is missing',
  'drops what is there in the short form when late', 'draws a mark for each word of the short form',
  // DS-6: in place of a figure
  'shows the counts with unread data', 'writes a zero where the figure would stand',
  // DS-7: quiet, and the event
  'says each change', 'says that it has become late', 'makes the line a live region', 'sends no data-late',
  'sends data-late each time the page draws', 'sends data-late once in its life', 'sends nothing when a setting makes it late',
  'sends nothing when it becomes late by itself', 'sends an event that does not bubble',
  'sends data-late with from', 'sends one data-late for many lines', 'puts the words into the event',
  'sends data-late again when very late',
  // DS-8: tone, long words, without script
  'tells a warning by colour alone', 'warns for withheld', 'warns for reading', 'warns for empty', 'warns for part',
  'does not warn for unread', 'lets what is there hold over very late',
  'lets a long word push the page sideways', 'lets a long word leave its place', 'cuts a long word off',
  'keeps room when it has nothing to say', 'takes no room for its words', 'hides the words inside without script',
  'draws its own words without script',
  // DS-1: an empty state, and counts without a state
  'takes an empty state for whole', 'does not tell of an empty state', 'takes the attribute away at a property set to null',
  'takes the attribute away at a property set to undefined', 'does not take used alone for part',
  'does not take of alone for part', 'keeps whole although fewer were used',
  // DS-2: the age that is not known
  'says nothing where the age is not known', 'takes an as-of ahead for now', 'takes a minute ahead for unknown',
  'allows two minutes ahead', 'does not look at from for a moment ahead', 'keeps a moment ahead for unknown',
  'does not warn where the age is not known', 'does not tell where the age is not known',
  'asks for no age at a limit without a moment', 'asks for an age only at late-after',
  'asks for an age only with whole', 'adds age not known to every state',
  // DS-1: whole beside counts
  'does not tell of whole with counts that do not fit', 'does not tell of unsettled with counts that do not fit',
  'does not tell of whole with counts below', 'tells of whole with all of them used', 'tells of whole at any count',
  'tells of whole with fewer used at every drawing', 'tells of whole with fewer used only once in its life',
  'stays part when the counts agree again', 'takes whole for part with all of them used',
  'takes whole for part with more used than there are', 'takes whole for part with one count alone',
  'takes whole for part with counts it cannot read', 'takes every state for part with fewer used',
  // DS-2 and DS-5: a limit that cannot be read
  'says nothing of the age at a limit it cannot read', 'says the age twice at a limit it cannot read',
  'warns at a limit it cannot read although the age is known',
  'says age not known at a limit it cannot read although the age is known',
  'does not ask for an age at a limit it cannot read', 'lets heard-at stand for the age at a limit it cannot read',
  'asks for an age at a limit it cannot read only for late-after', 'takes one limit of two that cannot be read for both',
  'keeps the age in the short form when the limit can be read', 'keeps the age in the short form when the limit is gone',
  'keeps the first age in the short form', 'drops what is there for the age in the short form',
  'puts the age before what is there in the short form',
  'takes a heard-at ahead for a sign of life', 'takes a heard-at a minute ahead for none',
  'tells of a heard-at ahead only when late', 'counts late from heard-at although as-of is later',
  'says last heard although as-of is later', 'says last heard at the same moment',
  'does not judge by heard-at when as-of is unknown', 'says late in place of age not known',
  'drops age not known in the short form', 'puts age not known before what is there in the short form',
  // DS-7: the task of its own, and a line drawn anew
  'sends data-late while the setting is made', 'sends data-late again in the same task',
  'does not send again for a line drawn anew', 'sends data-late for a line that is fresh again',
  // Further branches of DS-1, DS-2, DS-5, DS-7 and DS-8, and the properties
  'takes any total', 'takes withheld and reading for part with fewer used',
  'says the full words for empty, withheld and reading in the short form',
  'draws a mark where the short form has nothing to say', 'stands still at a from that is no moment',
  'tells what it first drew', 'reads why as markup where it is only told', 'does not take a group for a thing with a role',
  'stays on the thing named before although for names another', 'does not send again after a sign of life',
  'lets late hold over unread', 'draws the words inside beside its own', 'has no properties for its attributes',
  'does not write the attribute at a property set',
  // DS-1: what is counted
  'ignores what', 'puts what before the counts', 'shows what without counts', 'shows what with any state',
  'reads what as markup', 'drops what in the short form', 'keeps what after it is taken away',
  'drops what where whole counts as part',
  // DS-1: unsettled
  'takes unsettled for an unknown word', 'takes unsettled for whole', 'says being read for unsettled',
  'says part of it for unsettled', 'shows the counts with unsettled', 'keeps unsettled although fewer were used',
  'takes unsettled for part with all of them used', 'takes unsettled for part with counts it cannot read',
  'does not tell of unsettled with counts below', 'asks for no age of unsettled', 'warns for unsettled',
  'says the full words for unsettled in the short form',
  // DS-8: a tone that the page gives
  'ignores tone', 'takes error for warning', 'lets a weaker tone calm the line', 'drops the tone on a late line',
  'takes an unknown tone word for a warning', 'does not tell of an unknown tone word', 'tells of a weaker tone word',
  'does not tell of a tone without why', 'tells of a tone although why is there', 'says a word of its own for the tone',
  'tells nothing of a sign drawn alone', 'says warning for a sign of error', 'keeps the word of a tone that is gone',
  'keeps telling the word of the tone beside a why that comes later',
  'tells the word of the tone only where the line has no other words', 'tells the word of a tone that changes nothing',
  'tells no word of a tone on a line that warns by itself', 'tells the word of a tone beside why',
  'draws a word of its own for a warning tone that changes nothing',
  'puts the word of the tone behind the words', 'tells no word of a tone in the short form',
  'shows the tone of the page by colour alone', 'draws no sign on a line with nothing to say',
  'draws no tone in the short form', 'keeps the tone after it is taken away', 'leaves what and tone out of the properties',
  // DS-1: part without counts
  'tells of a part without counts although why says it', 'takes any why that is written for words',
  'takes a why of blanks for words', 'lets why excuse one count alone', 'lets why excuse counts that cannot be used',
  'looks only at used for a part without counts', 'remembers a why that is gone', 'tells of a part that why explains in the short form',
  // DS-2: the exact time
  'does not read full', 'always writes the day with the exact time', 'never writes the day with the exact time',
  'leaves the year out of the exact time', 'judges today by UTC', 'writes the exact time in UTC',
  'judges today by the clock although from is set', 'keeps full after it is taken away',
  'keeps the exact time of the first as-of', 'judges today only when a setting changes',
  'writes the exact time of a moment that is ahead', 'writes the exact time of heard-at where no age is said',
  'writes the time of now where no age is said', 'writes the exact time of heard-at beside the age',
  'writes the exact time before the age', 'writes the exact time behind why', 'drops the exact time when late',
  'shows the exact time in the short form', 'tells no exact time in the short form',
  'keeps full at a property set to false', 'leaves full out of the properties',
  // DS-2: the source gives no time
  'tells of the word unknown', 'takes any capitals of unknown', 'takes unknown with blanks around it',
  'takes an empty as-of for unknown', 'takes unknown for no as-of', 'says nothing for unknown',
  'does not warn at the word unknown', 'does not judge by heard-at at the word unknown',
  'says age not known twice at a limit for unknown', 'tells of unknown at a limit without heard-at',
  'adds age not known to unread at unknown', 'adds age not known to reading and withheld at unknown',
  'takes unknown as a word of heard-at too', 'keeps the age that unknown replaced', 'keeps unknown after a good moment',
  // DS-1: a count property set to no value
  'takes a count set to null for 0', 'writes NaN for a count set to undefined',
  // DS-1: a count that is written empty
  'reads an empty count as 0',
  // DS-2: a limit that is written empty
  'reads an empty late-after as 0', 'reads an empty very-late-after as 0',
  // DS-2: the word unknown elsewhere, and beside the states that add no age for it
  'takes unknown as a word of from too', 'stands still at unknown in from', 'takes the warning of unread away at unknown',
  'does not judge by heard-at for reading at unknown', 'does not judge by heard-at for withheld at unknown',
  'takes an empty as-of of reading for unknown', 'takes an empty as-of of withheld for unknown',
  // DS-2: a day or a time that does not exist
  'takes a day that does not exist', 'takes a month that does not exist', 'takes a time that does not exist',
  'takes no 29 February for a day',
  // DS-2: the word in the short form, the exact time beside now and after the age is gone; DS-1: a count of 0 alone
  'says nothing for unknown in the short form', 'drops the exact time when the age is now',
  'keeps the exact time when the age becomes unknown', 'takes a count of 0 alone for no count',
  // DS-1: several changes in one turn, one count set to no value, and a total of 0
  'judges what it tells before the turn has ended', 'takes both counts away when one is set to no value',
  'leaves the attribute of a count that is set to no value', 'takes a total of 0 for none',
  // DS-2: a limit of 0, and a limit that is written empty
  'takes a limit of 0 for none', 'takes a very-late-after of 0 for none',
  'does not tell of a limit that is an empty text', 'does not tell of a limit of blanks',
  // DS-7, DS-8 and the property full
  'sends no data-late for a line that is reading or withheld',
  'keeps telling the word of the tone when the line warns by itself',
  'shows full set by a property without writing the attribute',
] as const;
export type Sample = (typeof samples)[number];
/** Things that a right part may also do. Each passes every case. */
export const variants = [
  'sends the events of many lines in the other order', 'draws the word of a warning on a line that warns by itself',
] as const;
export type Variant = (typeof variants)[number];

type Attributes = Record<string, string | boolean | null>;
type Spec = { id: string; attributes: Attributes; inside?: string };
type Thing = { id: string; kind: string; description?: string };
type Step = {
  do: string; lines?: Spec[]; things?: Thing[]; thing?: Thing; lang?: string; room?: string; script?: string; on?: string;
  attributes?: Attributes; steps?: Step[]; ms?: number; to?: string | number | boolean; of?: string[]; property?: string;
  value?: string;
  zone?: string;
  redrawAtLate?: number;
};
type Sent = { line: string; detail: unknown; bubbles: boolean };
type Ago = { n: number; unit: string } | 'now';
/** What an exact time is written with: the time alone, with the day, or with the day and the year. */
type Shown = 'time' | 'day' | 'year';
type Code = {
  own: string; word?: string; used?: number; of?: number; ago?: Ago;
  /** The moment of an exact time, what it shows, and the zone that the part wrote it in. */
  at?: string; shown?: Shown; zone?: string;
};
/** One piece of what a line draws or tells: words of the part (with the language they are in), or words of the page. */
type Piece = { code: Code; lang: string } | { page: string };
type Line = {
  id: string; attributes: Attributes; inside?: string;
  /** The time that the part takes it to be, for the age and for lateness. */
  clock: number;
  lateClock: number;
  wasLate: boolean; sentEver: boolean; wasWarning: boolean;
  firstState?: string | null; lang: string; keptWhat?: string; keptTone?: string; keptWhy?: string; keptFrom?: string; keptShort?: boolean; stuck?: boolean;
  /** The things that `for` was found to name. */
  found: Map<string, Thing>;
  missed: Set<string>;
  firstWords?: Piece[];
  firstTold?: Piece[];
  /** The `as-of` for which an event was last sent, for a faulty part that sends once for each. */
  sentFor?: string;
  /** For faulty parts: the counts whose attributes stayed, and `full` that was never written. */
  stale?: Attributes;
  fullUnwritten?: boolean;
  changed: number;
  lastPieces?: string;
  /** The texts that were once too far ahead, for a faulty part that keeps them so. */
  wasAhead: Set<string>;
  /** Whether a limit could not be read once, and the first age it then showed, for faulty parts. */
  wasBroken?: boolean;
  firstAge?: Ago;
  /** Whether `whole` stood beside fewer used at the last look, and whether the developer was ever told of it. */
  wasFewer?: boolean;
  toldFewer?: boolean;
  /** For faulty parts: `full` once set, the first exact time and its day, and the age that `unknown` replaced. */
  keptFull?: boolean;
  firstExact?: Code;
  lastExact?: Code;
  settledShown?: Shown;
  keptAsOf?: string;
  wasDeclared?: boolean;
  /** For faulty parts: the word of a tone that was once told for a sign drawn alone. */
  toldTone?: string;
};

const start = Date.parse('2026-12-30T12:00:00Z');
const words = ['whole', 'part', 'unsettled', 'empty', 'unread', 'withheld', 'reading'];
/** The tones that a page can give a line, and the other words for a tone, which change nothing. */
const STRONG = ['warning', 'error'];
const WEAK = ['neutral', 'info', 'success'];
const RANK = ['neutral', 'warning', 'error'];
/** Each property, its attribute and its kind. */
const PROPERTIES = [
  ['state', 'state', 'text'], ['used', 'used', 'number'], ['of', 'of', 'number'], ['what', 'what', 'text'],
  ['asOf', 'as-of', 'text'],
  ['heardAt', 'heard-at', 'text'], ['lateAfter', 'late-after', 'number'], ['veryLateAfter', 'very-late-after', 'number'],
  ['from', 'from', 'text'], ['why', 'why', 'text'], ['tone', 'tone', 'text'], ['htmlFor', 'for', 'text'],
  ['short', 'short', 'text'], ['full', 'full', 'text'],
] as const;

/** The platform's formatters, kept: making one costs far more than using it, and a case may look thousands of times. */
const formatters = new Map<string, unknown>();
function kept<T>(kind: string, lang: string, options: object, make: () => T): T {
  const key = `${kind} ${lang} ${JSON.stringify(options)}`;
  let found = formatters.get(key) as T | undefined;
  if (found === undefined) formatters.set(key, found = make());
  return found;
}
const dates = (lang: string, options: Intl.DateTimeFormatOptions) =>
  kept('date', lang, options, () => new Intl.DateTimeFormat(lang, options));
const relatives = (lang: string, options: Intl.RelativeTimeFormatOptions) =>
  kept('relative', lang, options, () => new Intl.RelativeTimeFormat(lang, options));
/** The day of a moment in a zone, kept for each quarter of an hour: no zone changes its day within one. */
const days = new Map<string, { year: string; day: string }>();
const numbers = (lang: string) => kept('number', lang, {}, () => new Intl.NumberFormat(lang));

export function runVector(vector: ConformanceVector, fault?: Sample, variant?: Variant): Record<string, unknown> {
  const is = (sample: Sample) => fault === sample;
  const also = (way: Variant) => variant === way;
  const steps = vector.steps as unknown as Step[];
  const page = steps[0]!;
  const scripted = page.script !== 'not run';
  let lang = page.lang ?? 'en';
  /** The reader's zone. */
  const readerZone = page.zone ?? 'UTC';
  let now = start;
  let away = false;
  let wasAway = false;
  let warned = false;
  let contradictions = 0;
  let order = 0;
  const lines: Line[] = [];
  const things: Thing[] = (page.things ?? []).map((thing) => ({ ...thing }));
  /** Descriptions that stay on a thing after the part should have taken its own away. */
  const left = new Map<string, { line: string; words: unknown[] }>();
  /** The events that the page has got, and those that wait for a task of their own. */
  const events: Sent[] = [];
  let pending: Sent[] = [];
  let redraws = 0;
  const said: unknown[] = [];
  const readings: Record<string, unknown>[] = [];

  const value = (l: Line, name: string): string | undefined => {
    const given = l.attributes[name];
    return typeof given === 'string' ? given : undefined;
  };
  const set = (l: Line, name: string) => l.attributes[name] !== undefined && l.attributes[name] !== null;
  const short = (l: Line) => (is('keeps the short form') ? l.keptShort === true : set(l, 'short'));
  const warn = () => { warned = true; };
  /** A count or a limit as it is written. An absent one, an empty text and blanks alone are no number. */
  const numberOf = (l: Line, name: string): number => {
    const given = value(l, name);
    const zero = name === 'late-after' ? is('reads an empty late-after as 0')
      : name === 'very-late-after' ? is('reads an empty very-late-after as 0') : is('reads an empty count as 0');
    if (given === undefined || (given.trim() === '' && !zero)) return NaN;
    return Number(given);
  };

  /** Whether `as-of` says that the source gives no time. */
  const declares = (l: Line): boolean => {
    const given = value(l, 'as-of');
    if (given === undefined) return false;
    return given === 'unknown' || (is('takes any capitals of unknown') && given.toLowerCase() === 'unknown')
      || (is('takes unknown with blanks around it') && given.trim() === 'unknown')
      || (is('takes an empty as-of for unknown') && given === '')
      || (is('takes an empty as-of of reading for unknown') && given === '' && value(l, 'state') === 'reading')
      || (is('takes an empty as-of of withheld for unknown') && given === '' && value(l, 'state') === 'withheld');
  };

  /** The moments read so far: a case may look at the same text thousands of times. */
  const moments = new Map<string, number>();
  /** A moment, or nothing. */
  const moment = (l: Line, name: string): number | undefined => {
    const asGiven = value(l, name);
    if (asGiven === undefined) return undefined;
    if (name === 'as-of' && declares(l)) {
      if (is('tells of the word unknown')) warn();
      return undefined;
    }
    if (name === 'heard-at' && asGiven === 'unknown' && is('takes unknown as a word of heard-at too')) return undefined;
    if (name === 'from' && asGiven === 'unknown' && is('takes unknown as a word of from too')) return undefined;
    const known = moments.get(asGiven);
    if (known !== undefined) return known;
    const keep = (at: number) => { moments.set(asGiven, at); return at; };
    let given = is('takes small letters') ? asGiven.toUpperCase() : asGiven;
    if (!is('takes only a T between the date and the time')) given = given.replace(/^(\d{4}-\d\d-\d\d) /, '$1T');
    if (given.includes('T') && !is('takes only an offset with a colon')) given = given.replace(/([+-]\d\d)(\d\d)$/, '$1:$2');
    const missing = () => {
      const silent = is('does not tell of a time that is no moment')
        || (name === 'heard-at' && is('does not tell of a heard-at that is no moment'))
        || (name === 'from' && is('does not tell of a from that is no moment'));
      if (!silent) warn();
      return name === 'heard-at' && is('takes a heard-at that is no moment for a sign of life') ? l.clock : undefined;
    };
    /* The day and the time must exist: the platform would roll some of them over, and read others as no number. */
    const fields = /^(\d{4})-(\d\d)-(\d\d)(?:T(\d\d):(\d\d)(?::(\d\d)(?:\.\d+)?)?(?:Z|([+-])(\d\d):(\d\d))?)?$/.exec(given);
    if (fields) {
      const [year = 0, month = 0, day = 0, hour = 0, minute = 0, second = 0] = fields.slice(1, 7).map((f) => Number(f ?? 0));
      const offsetHour = Number(fields[8] ?? 0);
      const offsetMinute = Number(fields[9] ?? 0);
      const noMonth = month < 1 || month > 12;
      const noDay = day < 1 || (!noMonth && day > new Date(Date.UTC(year, month, 0)).getUTCDate())
        || (month === 2 && day === 29 && is('takes no 29 February for a day'));
      const noTime = hour > 23 || minute > 59 || second > 59 || offsetHour > 23 || offsetMinute > 59;
      if (noMonth || noDay || noTime) {
        const taken = (!noMonth || is('takes a month that does not exist'))
          && (!noDay || is('takes a day that does not exist')) && (!noTime || is('takes a time that does not exist'));
        if (!taken) return missing();
        const offset = (fields[7] === '-' ? -1 : 1) * (offsetHour * 60 + offsetMinute);
        return keep(Date.UTC(year, month - 1, day, hour, minute - offset, second));
      }
    }
    const zoned = /T\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:\d\d)$/.test(given);
    const read = zoned ? Date.parse(given) : NaN;
    if (Number.isFinite(read)) return keep(read);
    const zoneless = Date.parse(given.includes('T') ? `${given}Z` : `${given}T00:00:00Z`);
    if (is('takes a time without a zone') && !Number.isNaN(zoneless)) return keep(zoneless);
    return missing();
  };

  const limit = (l: Line, name: string): number | undefined => {
    const given = value(l, name);
    if (given === undefined) return undefined;
    const n = numberOf(l, name);
    if (n === 0 && name === 'very-late-after' && is('takes a very-late-after of 0 for none')) return undefined;
    if (Number.isFinite(n) && n >= 0 && !(n === 0 && is('takes a limit of 0 for none'))) return n;
    const silent = is('does not tell of a limit that is no number')
      || (given === '' && is('does not tell of a limit that is an empty text'))
      || (given !== '' && given.trim() === '' && is('does not tell of a limit of blanks'));
    if (!silent) warn();
    return is('takes a limit that is no number for 0') ? 0 : undefined;
  };

  /** The limits from which the data is late, and from which the line warns. */
  const limits = (l: Line) => {
    const lateAfter = limit(l, 'late-after');
    const veryAfter = limit(l, 'very-late-after');
    let from = lateAfter;
    if (veryAfter !== undefined && (lateAfter === undefined || veryAfter < lateAfter)) {
      if (!is('does not tell of limits that do not fit')) warn();
      if (lateAfter === undefined) from = is('ignores very-late-after without late-after') ? undefined : veryAfter;
      else from = is('takes late-after although very-late-after is smaller') ? lateAfter : veryAfter;
    }
    return { late: from, very: from === undefined ? undefined : veryAfter };
  };

  const stateOf = (l: Line): string => {
    const given = is('keeps the first state') ? l.firstState ?? undefined : value(l, 'state');
    const counted = (set(l, 'used') && !is('does not take used alone for part'))
      || (set(l, 'of') && !is('does not take of alone for part'));
    if (given === undefined) return counted ? 'part' : 'whole';
    if (given === '') {
      if (is('takes an empty state for whole')) return 'whole';
      if (!is('does not tell of an empty state')) warn();
      return 'unread';
    }
    const used = numberOf(l, 'used');
    const of = numberOf(l, 'of');
    const count = (n: number) => Number.isInteger(n) && n >= 0;
    const read = count(used) && count(of);
    const fewer = read && used < of;
    /** Both are given, and they can't be right: the line stays, the developer learns it. */
    const unfit = set(l, 'used') && set(l, 'of') && (!read || used > of);
    if (given === 'unsettled') {
      if (is('takes unsettled for an unknown word')) {
        warn();
        return 'unread';
      }
      if (is('takes unsettled for whole')) return 'whole';
      if (fewer && !is('does not tell of unsettled with counts below')) warn();
      if (unfit && !is('does not tell of unsettled with counts that do not fit')) warn();
      if (fewer && !is('keeps unsettled although fewer were used')) return 'part';
      if ((read && used === of && is('takes unsettled for part with all of them used'))
        || (set(l, 'used') && set(l, 'of') && !read && is('takes unsettled for part with counts it cannot read'))) return 'part';
      return 'unsettled';
    }
    if (fewer && given !== 'whole' && is('takes every state for part with fewer used')) return 'part';
    if (fewer && (given === 'withheld' || given === 'reading')
      && is('takes withheld and reading for part with fewer used')) return 'part';
    if (given === 'whole') {
      if (unfit && !is('does not tell of whole with counts that do not fit')) warn();
      if ((fewer && !is('does not tell of whole with counts below'))
        || (read && used === of && is('tells of whole with all of them used'))
        || (counted && is('tells of whole at any count'))) warn();
      if (fewer && !is('keeps whole although fewer were used')) return 'part';
      if ((read && used === of && is('takes whole for part with all of them used'))
        || (read && used > of && is('takes whole for part with more used than there are'))
        || (set(l, 'used') !== set(l, 'of') && is('takes whole for part with one count alone'))
        || (set(l, 'used') && set(l, 'of') && !read && is('takes whole for part with counts it cannot read'))
        || (l.toldFewer === true && is('stays part when the counts agree again'))) return 'part';
    }
    if (words.includes(given)) return given;
    if (!is('does not tell of an unknown word')) warn();
    return is('takes an unknown word for whole') ? 'whole' : 'unread';
  };

  const fromOf = (l: Line): number | undefined => {
    if (is('does not read from')) return undefined;
    const given = moment(l, 'from');
    if (given !== undefined) return given;
    /* What such a part keeps is a moment: a text that never was one is not kept. */
    const last = Date.parse(l.keptFrom ?? '');
    return is('keeps from after it is taken away') && !Number.isNaN(last) ? last : undefined;
  };

  /** Seconds from a moment to the one that is counted to. */
  const since = (l: Line, at: number, clock = l.clock) => Math.max(0, ((fromOf(l) ?? clock) - at) / 1000);
  const agoOf = (seconds: number): Ago => {
    const cut = is('rounds the age') ? Math.round : Math.floor;
    if (seconds < 60) return 'now';
    if (seconds < 3600) return { n: cut(seconds / 60), unit: 'minute' };
    if (seconds < 86400) return { n: cut(seconds / 3600), unit: 'hour' };
    return { n: cut(seconds / 86400), unit: 'day' };
  };

  /** A moment that can be used: one, and not more than a minute ahead of what is counted to. */
  const usable = (l: Line, name: 'as-of' | 'heard-at'): { at: number | undefined; ahead: boolean } => {
    const at = moment(l, name);
    if (at === undefined) return { at, ahead: false };
    const to = is('does not look at from for a moment ahead') ? l.clock : fromOf(l) ?? l.clock;
    let most = 60;
    if (is('allows two minutes ahead')) most = 120;
    if (name === 'as-of' && is('takes a minute ahead for unknown')) most = 59;
    if (name === 'heard-at' && is('takes a heard-at a minute ahead for none')) most = 59;
    if ((name === 'as-of' && is('takes an as-of ahead for now'))
      || (name === 'heard-at' && is('takes a heard-at ahead for a sign of life'))) most = Infinity;
    const text = `${name} ${value(l, name)}`;
    const ahead = (at - to) / 1000 > most || (is('keeps a moment ahead for unknown') && l.wasAhead.has(text));
    if (ahead) l.wasAhead.add(text);
    return { at: ahead ? undefined : at, ahead };
  };

  const judge = (l: Line) => {
    const asOfRead = usable(l, 'as-of');
    const heardRead = usable(l, 'heard-at');
    const declared = declares(l);
    let asOf = asOfRead.at;
    if (declared && is('keeps the age that unknown replaced') && l.keptAsOf !== undefined) asOf = Date.parse(l.keptAsOf);
    const heardAt = heardRead.at;
    const { late, very } = limits(l);
    const given = set(l, 'as-of') && !(declared && is('takes unknown for no as-of'));
    /* The last sign of life: the later of the two. */
    const signs = [asOf, heardAt].filter((at): at is number => at !== undefined);
    let counted = signs.length > 0 ? Math.max(...signs) : undefined;
    if (is('counts late from as-of although heard-at is set')) counted = asOf ?? heardAt;
    if (is('counts late from heard-at although as-of is later')) counted = heardAt ?? asOf;
    if (given && asOf === undefined && is('does not judge by heard-at when as-of is unknown')) counted = undefined;
    if (declared && is('does not judge by heard-at at the word unknown')) counted = undefined;
    if (declared && value(l, 'state') === 'reading' && is('does not judge by heard-at for reading at unknown')) counted = undefined;
    if (declared && value(l, 'state') === 'withheld' && is('does not judge by heard-at for withheld at unknown')) counted = undefined;
    const reached = (seconds: number | undefined) => {
      if (seconds === undefined || counted === undefined || is('is never late')) return false;
      const bound = is('is late ten seconds early') ? seconds - 10
        : is('is late ten seconds after the limit') ? seconds + 10 : seconds;
      return since(l, counted, l.lateClock) >= bound;
    };
    const isLate = reached(late) || (is('stays late at a new as-of') && l.stuck === true);
    const warning = !is('never warns') && (reached(very) || (is('warns as soon as it is late') && isLate));

    let limited = late !== undefined;
    if (is('asks for an age only at late-after')) limited = limit(l, 'late-after') !== undefined;
    /* A limit is given, and none of those given can be read. */
    const names = ['late-after', 'very-late-after'].filter((name) => set(l, name));
    const unreadable = names.filter((name) => limit(l, name) === undefined);
    let broken = unreadable.length > 0 && unreadable.length === names.length;
    if (is('takes one limit of two that cannot be read for both')) broken = unreadable.length > 0;
    if (is('asks for an age at a limit it cannot read only for late-after')) broken = broken && set(l, 'late-after');
    if (broken) l.wasBroken = true;
    const state = stateOf(l);
    let asks = state === 'whole' || state === 'part' || state === 'empty'
      || (state === 'unsettled' && !is('asks for no age of unsettled'));
    if (is('asks for an age only with whole')) asks = state === 'whole';
    if (is('adds age not known to every state')) asks = true;
    const noLimit = broken && !is('does not ask for an age at a limit it cannot read')
      && !(heardAt !== undefined && is('lets heard-at stand for the age at a limit it cannot read'));
    const unjudged = !given && asks && ((heardAt === undefined && limited) || noLimit)
      && !is('asks for no age at a limit without a moment');
    /* The source gives no time: where nothing is there to be old, nothing is added. */
    const silenced = declared && (is('says nothing for unknown')
      || (state === 'unread' && !is('adds age not known to unread at unknown'))
      || ((state === 'reading' || state === 'withheld') && !is('adds age not known to reading and withheld at unknown')));
    const unknown = !is('says nothing where the age is not known') && !silenced
      && ((given && asOf === undefined) || unjudged
        || (broken && asOf !== undefined && is('says age not known at a limit it cannot read although the age is known'))
        || (l.wasDeclared === true && set(l, 'as-of') && is('keeps unknown after a good moment')));
    if (declared && limited && heardAt === undefined && is('tells of unknown at a limit without heard-at')) warn();
    if ((asOfRead.ahead || unjudged) && !is('does not tell where the age is not known')) warn();
    if (heardRead.ahead && (isLate || !is('tells of a heard-at ahead only when late'))) warn();
    /* The age that the short form says, since nobody can tell whether it is late. */
    const known = asOf !== undefined && !unknown;
    const kept = l.wasBroken === true
      && ((is('keeps the age in the short form when the limit can be read') && names.length > 0 && !broken)
        || (is('keeps the age in the short form when the limit is gone') && names.length === 0));
    const aged = known && (broken || kept) && !is('says nothing of the age at a limit it cannot read');
    const doubted = broken && known && is('warns at a limit it cannot read although the age is known');
    return {
      asOf, heardAt, isLate, warning: warning || doubted, unknown, broken, aged,
      declared, limited, ahead: asOfRead.ahead,
    };
  };

  const piece = (l: Line, code: Code): Piece => ({ code, lang: is('says its words in English on every page') ? 'en' : l.lang });

  /** A `part` with neither count whose `why` has words: the sentence says what there is, so nobody is told. */
  const explained = (l: Line): boolean => {
    let none = !set(l, 'used') && !set(l, 'of');
    if (is('lets why excuse one count alone')) none = !(set(l, 'used') && set(l, 'of'));
    if (is('looks only at used for a part without counts')) none = !set(l, 'used');
    if (is('lets why excuse counts that cannot be used')) none = true;
    if (is('takes a count of 0 alone for no count')) {
      none = (!set(l, 'used') || numberOf(l, 'used') === 0) && (!set(l, 'of') || numberOf(l, 'of') === 0);
    }
    const sentence = is('remembers a why that is gone') ? value(l, 'why') ?? l.keptWhy : whyOf(l);
    if (!none || sentence === undefined) return false;
    let worded = sentence.trim() !== '';
    if (is('takes a why of blanks for words')) worded = sentence !== '';
    if (is('takes any why that is written for words')) worded = true;
    return worded && !is('tells of a part without counts although why says it')
      && !(short(l) && is('tells of a part that why explains in the short form'));
  };

  /** The day of a moment in a zone. */
  const dayIn = (at: number, zone: string) => {
    const key = `${zone} ${Math.floor(at / 900_000)}`;
    const found = days.get(key);
    if (found) return found;
    const parts = dates('en-US', { timeZone: zone, year: 'numeric', month: 'numeric', day: 'numeric' }).formatToParts(at);
    const of = (type: string) => parts.find((p) => p.type === type)!.value;
    const made = { year: of('year'), day: `${of('year')}-${of('month')}-${of('day')}` };
    days.set(key, made);
    return made;
  };
  const fullOn = (l: Line) => !is('does not read full')
    && (set(l, 'full') || (is('keeps full after it is taken away') && l.keptFull === true));
  /** The exact time of a moment, with the day and the year as far as they are needed. */
  const exactCode = (l: Line, at: string): Code => {
    const todayZone = is('judges today by UTC') ? 'UTC' : readerZone;
    const counted = is('judges today by the clock although from is set') ? l.clock : fromOf(l) ?? l.clock;
    const then = dayIn(Date.parse(at), todayZone);
    const today = dayIn(counted, todayZone);
    let shown: Shown = then.day === today.day ? 'time' : 'day';
    if (then.year !== today.year && !is('leaves the year out of the exact time')) shown = 'year';
    if (shown === 'time' && is('always writes the day with the exact time')) shown = 'day';
    if (is('never writes the day with the exact time')) shown = 'time';
    if (is('judges today only when a setting changes')) shown = l.settledShown ??= shown;
    const code: Code = { own: 'exact', at, shown, zone: is('writes the exact time in UTC') ? 'UTC' : readerZone };
    return is('keeps the exact time of the first as-of') ? (l.firstExact ??= code) : code;
  };

  /** What is there, as pieces. */
  const statePieces = (l: Line): Piece[] => {
    const state = stateOf(l);
    const given = value(l, 'state');
    if (is('shows an unknown word as it is given') && given && !words.includes(given)) return [{ page: given }];
    const counts = () => {
      const used = numberOf(l, 'used');
      const of = numberOf(l, 'of');
      const whole = (n: number) => Number.isInteger(n) && n >= 0;
      const usable = (is('takes any total') ? set(l, 'of') && whole(used) && !(used > of)
        : whole(used) && whole(of) && used <= of) && !(of === 0 && is('takes a total of 0 for none'));
      if (!usable && state === 'part' && !is('does not tell of counts that it cannot use') && !explained(l)) warn();
      if (is('never says how many') || (is('takes a count of 0 for none') && used === 0)) return undefined;
      const anyGiven = is('shows any counts it is given') && set(l, 'used') && set(l, 'of');
      return usable || anyGiven ? piece(l, { own: 'count', used, of }) : undefined;
    };
    if (is('shows the counts of any state') && state !== 'part' && set(l, 'used')) {
      const found = counts();
      if (found) return [found];
    }
    if (state === 'whole') return is('says something of its own for whole') ? [piece(l, { own: 'whole' })] : [];
    if (state === 'unsettled') {
      if (is('says being read for unsettled')) return [piece(l, { own: 'reading' })];
      if (is('says part of it for unsettled')) return [piece(l, { own: 'part' })];
      if (is('shows the counts with unsettled') && set(l, 'used')) {
        const found = counts();
        if (found) return [piece(l, { own: 'unsettled' }), found];
      }
    }
    if (is('does not say what is there')) return [];
    if (state === 'part') return [counts() ?? piece(l, { own: 'part' })];
    if (state === 'unread') {
      if (is('says the same for empty and unread')) return [piece(l, { own: 'empty' })];
      if (is('shows the counts with unread data') && set(l, 'used')) {
        return [piece(l, { own: 'unread' }), piece(l, { own: 'count', used: numberOf(l, 'used'), of: numberOf(l, 'of') })];
      }
      if (is('writes a zero where the figure would stand') && !set(l, 'as-of')) {
        return [{ page: '0' }, piece(l, { own: 'unread' })];
      }
    }
    if (state === 'withheld' && is('says the same for withheld and empty')) return [piece(l, { own: 'empty' })];
    if (state === 'reading' && is('says the same for reading and unread')) return [piece(l, { own: 'unread' })];
    if (state === 'empty' && is('writes a zero for empty')) return [{ page: '0' }, piece(l, { own: 'empty' })];
    return [piece(l, { own: state })];
  };

  const readAsMarkup = (text: string) => text.split('<')
    .map((part, i) => (i === 0 ? part : part.slice(part.indexOf('>') + 1))).join('');
  const isCount = (p: Piece) => 'code' in p && p.code.own === 'count';
  const whatOf = (l: Line): string | undefined => (is('ignores what') ? undefined
    : value(l, 'what') ?? (is('keeps what after it is taken away') ? l.keptWhat : undefined));
  const whatPiece = (l: Line): Piece | undefined => {
    const what = whatOf(l);
    if (what === undefined) return undefined;
    if (is('drops what where whole counts as part') && value(l, 'state') === 'whole') return undefined;
    return { page: is('reads what as markup') ? readAsMarkup(what) : what };
  };
  /** What is there, with the page's words for what is counted. */
  const withWhat = (l: Line, there: Piece[]): Piece[] => {
    const what = whatPiece(l);
    if (!what) return there;
    const at = there.findIndex(isCount);
    const partly = there.some((p) => 'code' in p && p.code.own === 'part');
    if (at < 0) {
      return is('shows what with any state') || (partly && is('shows what without counts')) ? [...there, what] : there;
    }
    const out = [...there];
    out.splice(is('puts what before the counts') ? at : at + 1, 0, what);
    return out;
  };

  const whyOf = (l: Line): string | undefined => value(l, 'why') ?? (is('keeps why after it is taken away') ? l.keptWhy : undefined);
  /** The whole line: what is there, late, last heard, the age, why. */
  const full = (l: Line): Piece[] => {
    const { asOf, heardAt, isLate, unknown, broken, declared, limited, ahead } = judge(l);
    let there = withWhat(l, statePieces(l));
    const out: Piece[] = [];
    if (isLate && is('says late in place of what is there')) there = [];
    out.push(...there);
    if (isLate && !(there.length > 0 && is('does not say late beside what is there'))) out.push(piece(l, { own: 'late' }));
    const later = heardAt !== undefined && (asOf === undefined || heardAt > asOf
      || is('says last heard although as-of is later') || (heardAt === asOf && is('says last heard at the same moment')));
    if (heardAt !== undefined && later && !is('does not say when it was last heard')
      && (isLate || is('says when it was heard although it is not late'))
      && !(asOf === undefined && is('says nothing of heard-at without as-of'))) {
      out.push(piece(l, { own: 'heard', ago: agoOf(since(l, heardAt)) }));
      if (fullOn(l) && is('writes the exact time of heard-at beside the age')) {
        out.push(piece(l, exactCode(l, value(l, 'heard-at')!)));
      }
    }
    const shown = is('shows the age of heard-at') && heardAt !== undefined ? heardAt : asOf;
    const drop = stateOf(l) === 'unread' && is('drops the age of unread data');
    if (unknown && !(isLate && is('says late in place of age not known'))) out.push(piece(l, { own: 'age-unknown' }));
    else if (shown !== undefined && !is('says no age') && !drop) {
      out.push(piece(l, { own: 'as-of', ago: agoOf(since(l, shown)) }));
      const given = value(l, 'as-of');
      if (fullOn(l) && asOf !== undefined && given !== undefined && !(isLate && is('drops the exact time when late'))
        && !(agoOf(since(l, shown)) === 'now' && is('drops the exact time when the age is now'))) {
        const exact = piece(l, exactCode(l, declared ? l.keptAsOf! : given));
        if ('code' in exact) l.lastExact = exact.code;
        if (is('writes the exact time before the age')) out.splice(out.length - 1, 0, exact);
        else out.push(exact);
      }
    } else if (asOf === undefined && is('says an age of now without as-of')) out.push(piece(l, { own: 'as-of', ago: 'now' }));
    if (unknown && declared && limited && heardAt === undefined && is('says age not known twice at a limit for unknown')) {
      out.push(piece(l, { own: 'age-unknown' }));
    }
    /* Faulty parts that write an exact time where no age is said. */
    if (fullOn(l)) {
      if (unknown && l.lastExact !== undefined && is('keeps the exact time when the age becomes unknown')) {
        out.push(piece(l, l.lastExact));
      }
      if (ahead && is('writes the exact time of a moment that is ahead')) {
        out.push(piece(l, exactCode(l, value(l, 'as-of')!)));
      }
      if (asOf === undefined && heardAt !== undefined && is('writes the exact time of heard-at where no age is said')) {
        out.push(piece(l, exactCode(l, value(l, 'heard-at')!)));
      }
      if (!set(l, 'as-of') && is('writes the time of now where no age is said')) {
        out.push(piece(l, exactCode(l, new Date(l.clock).toISOString().replace('.000Z', 'Z'))));
      }
    }
    if (broken && asOf !== undefined && is('says the age twice at a limit it cannot read')) {
      out.push(piece(l, { own: 'as-of', ago: agoOf(since(l, asOf)) }));
    }
    if (is('says a word of its own for the tone') && STRONG.includes(value(l, 'tone') ?? '')) {
      out.push({ page: value(l, 'tone')! });
    }
    const why = whyOf(l);
    if (why !== undefined && why.trim() !== '' && !is('does not show why')
      && !(out.length === 0 && is('shows why only beside other words'))) {
      const drawn: Piece = { page: is('reads why as markup') ? readAsMarkup(why) : why };
      const exactAt = out.findIndex((p) => 'code' in p && p.code.own === 'exact');
      if (is('shows why before the words')) out.unshift(drawn);
      else if (exactAt >= 0 && is('writes the exact time behind why')) out.splice(exactAt, 0, drawn);
      else out.push(drawn);
    }
    return out;
  };

  /** The short form: one word for what is there, then one for late. */
  const brief = (l: Line): Piece[] => {
    const state = stateOf(l);
    const [there] = statePieces(l);
    const { asOf, isLate, unknown, aged, declared } = judge(l);
    const out: Piece[] = [];
    if (there && 'code' in there && !(isLate && is('drops what is there in the short form when late'))) {
      const long = (['empty', 'withheld', 'reading'].includes(there.code.own)
        && is('says the full words for empty, withheld and reading in the short form'))
        || (there.code.own === 'unsettled' && is('says the full words for unsettled in the short form'));
      const word = there.code.own === 'count' || long ? there : piece(l, { own: 'short', word: there.code.own });
      out.push(...(is('drops what in the short form') ? [word] : withWhat(l, [word])));
    }
    if (isLate && !(out.length > 0 && is('drops late in the short form when something is missing'))) {
      out.push(piece(l, { own: 'short', word: 'late' }));
    }
    if (unknown && !is('drops age not known in the short form')
      && !(declared && is('says nothing for unknown in the short form'))
      && !(isLate && is('says late in place of age not known'))) {
      const word = piece(l, { own: 'age-unknown' });
      if (is('puts age not known before what is there in the short form')) out.unshift(word);
      else out.push(word);
    }
    if (aged && asOf !== undefined) {
      const ago = agoOf(since(l, asOf));
      l.firstAge ??= ago;
      const age = piece(l, { own: 'as-of', ago: is('keeps the first age in the short form') ? l.firstAge : ago });
      if (is('drops what is there for the age in the short form')) out.length = 0;
      if (is('puts the age before what is there in the short form')) out.unshift(age);
      else out.push(age);
    }
    if (fullOn(l) && asOf !== undefined && !unknown && is('shows the exact time in the short form')) {
      out.push(piece(l, exactCode(l, value(l, 'as-of')!)));
    }
    const why = whyOf(l);
    if (why !== undefined && state !== 'whole' && is('shows why in the short form')) out.push({ page: why });
    return out;
  };

  const drawnOf = (l: Line): Piece[] => {
    if (!scripted) {
      if (is('hides the words inside without script')) return [];
      if (is('draws its own words without script')) return full(l);
      return l.inside === undefined ? [] : [{ page: l.inside }];
    }
    const drawn = short(l) && !is('shows the whole line in the short form') ? brief(l) : full(l);
    if (l.inside !== undefined && is('draws the words inside beside its own')) return [...drawn, { page: l.inside }];
    return withSign(l, drawn);
  };
  /** A right part may draw the word of a warning as the sign of a line that warns by itself. */
  const withSign = (l: Line, pieces: Piece[]): Piece[] => (
    pieces.length > 0 && warnsByItself(l) && (also('draws the word of a warning on a line that warns by itself')
      || (is('draws a word of its own for a warning tone that changes nothing') && value(l, 'tone') === 'warning'))
      ? [piece(l, { own: 'warning' }), ...pieces] : pieces);
  const toldNow = (l: Line): Piece[] => {
    if (!scripted || !short(l)) return drawnOf(l);
    if (is('tells only the short form')) return withSign(l, brief(l));
    return withSign(l, is('tells no exact time in the short form')
      ? full(l).filter((p) => !('code' in p && p.code.own === 'exact')) : full(l));
  };
  const toldOf = (l: Line): Piece[] => {
    let told = toldNow(l);
    if (is('tells what it first drew')) told = l.firstTold ?? told;
    if (short(l) && is('reads why as markup where it is only told')) {
      told = told.map((p) => ('page' in p ? { page: readAsMarkup(p.page) } : p));
    }
    /* Where the page's tone makes the line stronger and no `why` says it, the tone's word is told before the words. */
    const given = scripted ? pageTone(l) : undefined;
    const strong = given !== undefined && STRONG.includes(given);
    const stronger = strong && (is('tells the word of a tone that changes nothing')
      || RANK.indexOf(given) > RANK.indexOf(ownTone(l)));
    const bare = (whyOf(l) ?? '').trim() === '' || is('tells the word of a tone beside why');
    const word = (tone: string) => piece(l, { own: is('says warning for a sign of error') ? 'warning' : tone });
    const withWord = (tone: string) => (is('puts the word of the tone behind the words')
      ? [...told, word(tone)] : [word(tone), ...told]);
    const left = (told.length === 0 && is('tells nothing of a sign drawn alone'))
      || (told.length > 0 && is('tells the word of the tone only where the line has no other words'))
      || (stronger && ownTone(l) !== 'neutral' && is('tells no word of a tone on a line that warns by itself'))
      || (short(l) && is('tells no word of a tone in the short form'));
    if (stronger && bare && !left) {
      l.toldTone = given;
      return withWord(given);
    }
    if (l.toldTone !== undefined) {
      if (strong && !stronger && bare && is('keeps telling the word of the tone when the line warns by itself')) {
        return withWord(l.toldTone);
      }
      if (value(l, 'tone') === undefined && is('keeps the word of a tone that is gone')) return withWord(l.toldTone);
      if (stronger && !bare && is('keeps telling the word of the tone beside a why that comes later')) {
        return withWord(l.toldTone);
      }
    }
    return told;
  };

  /* The words of the part, as a driver is told them; what it reads is turned back into codes. */
  const text = (p: Piece): string => {
    if ('page' in p) return p.page;
    const de = p.lang === 'de';
    const { own, ago, used, of, word } = p.code;
    const format = relatives(p.lang, { style: 'short', numeric: 'always' });
    const age = ago === undefined ? '' : ago === 'now'
      ? relatives(p.lang, { numeric: 'auto' }).format(0, 'second')
      : format.format(-ago.n, ago.unit as Intl.RelativeTimeFormatUnit);
    const number = numbers(p.lang);
    const table: Record<string, string> = de
      ? { warning: 'Warnung', error: 'Fehler', whole: 'vollständig', part: 'ein Teil davon', unsettled: 'kann sich noch ändern', empty: 'nichts vorhanden', unread: 'nicht lesbar', withheld: 'hier nicht mitgeschickt', reading: 'wird gelesen', late: 'verspätet', 'age-unknown': 'Alter nicht bekannt' }
      : { warning: 'warning', error: 'error', whole: 'complete', part: 'part of it', unsettled: 'can still change', empty: 'nothing there', unread: "couldn't be read", withheld: 'not sent here', reading: 'being read', late: 'late', 'age-unknown': 'age not known' };
    const briefs: Record<string, string> = de
      ? { part: 'teilweise', unsettled: 'noch offen', empty: 'nichts', unread: 'nicht gelesen', withheld: 'nicht mitgeschickt', reading: 'liest', late: 'verspätet' }
      : { part: 'part', unsettled: 'may change', empty: 'none', unread: 'not read', withheld: 'not sent', reading: 'reading', late: 'late' };
    if (own === 'count') return `${number.format(used!)} ${de ? 'von' : 'of'} ${number.format(of!)}`;
    if (own === 'heard') return `${de ? 'zuletzt gehört' : 'last heard'} ${age}`;
    if (own === 'as-of') return `${de ? 'Stand' : 'as of'} ${age}`;
    if (own === 'short') return briefs[word!]!;
    if (own === 'exact') {
      const { at, shown, zone } = p.code;
      return dates(p.lang, {
        hour: 'numeric', minute: '2-digit', ...(shown === 'time' ? {} : { day: 'numeric' as const, month: 'short' as const }),
        ...(shown === 'year' ? { year: 'numeric' as const } : {}), timeZone: zone!,
      }).format(Date.parse(at!));
    }
    return table[own]!;
  };
  /** The words of the part in the page's language come back as codes; anything else comes back as it stands. */
  const code = (p: Piece) => {
    if ('page' in p) return { page: p.page };
    if (p.code.own !== 'exact') return text(p) === text({ code: p.code, lang }) ? p.code : { page: text(p) };
    const { own, at, shown } = p.code;
    const right = text({ code: { ...p.code, zone: readerZone }, lang });
    return text(p) === right ? { own, at, shown } : { page: text(p) };
  };

  const idsOf = (l: Line): string[] => {
    const ids = (value(l, 'for') ?? '').split(/\s+/).filter(Boolean);
    return is('describes only the first of the ids') ? ids.slice(0, 1) : ids;
  };
  /** A thing has a role, unless it is plain text. */
  const takes = (thing: Thing) => (thing.kind !== 'text' || is('describes plain text'))
    && !(thing.kind === 'group' && is('does not take a group for a thing with a role'));

  /** Looks up what `for` names. */
  const link = (l: Line, first: boolean) => {
    for (const id of idsOf(l)) {
      const thing = things.find((t) => t.id === id);
      if (thing) {
        const missedBefore = l.missed.has(id) && is('does not find a thing that comes later');
        const drawnAnew = l.found.has(id) && is('does not find a thing drawn anew');
        if (!missedBefore && !drawnAnew) l.found.set(id, thing);
        if (thing.kind === 'text' && !is('does not tell of a for that names plain text')) warn();
        if (thing.kind === 'group' && is('does not take a group for a thing with a role')) warn();
      } else if (first) {
        l.missed.add(id);
      }
    }
  };

  /** What each thing is described by: the page's own description, then the lines, in page order. */
  const described = () => things.map((thing) => {
    const own: unknown[] = thing.description === undefined ? [] : [{ page: thing.description }];
    let ours: { line: string; words: unknown[] }[] = lines
      .filter((l) => scripted && !is('describes nothing') && idsOf(l).includes(thing.id) && l.found.get(thing.id) === thing
        && takes(thing))
      .sort((a, b) => (is('puts the line that changed last') ? a.changed - b.changed : 0))
      .map((l) => {
        const now_ = is('describes with the short form') && short(l) ? brief(l) : toldOf(l);
        const pieces = is('keeps the first words in the description') ? l.firstWords ??= now_ : now_;
        return { line: l.id, words: sansSign(l, pieces).map(code) };
      })
      .filter((entry) => entry.words.length > 0);
    if (is('lets the last line replace the others')) ours = ours.slice(-1);
    const stays = left.get(thing.id);
    if (stays && ours.length === 0) ours = [stays];
    let parts: unknown[] = [...own, ...ours];
    if (ours.length && is('replaces the description of the page')) parts = ours;
    if (is('puts its words before the description of the page')) parts = [...ours, ...own];
    if (is('takes the whole description away with for') && lines.some((l) => l.found.has(thing.id) && !set(l, 'for'))) parts = [];
    return { id: thing.id, by: parts };
  });

  /** What the developer is told of a tone that the page gives. */
  const tellTone = (l: Line) => {
    const tone = value(l, 'tone');
    if (tone === undefined) return;
    if (STRONG.includes(tone)) {
      const bare = (value(l, 'why') ?? '').trim() === '';
      if ((bare && !is('does not tell of a tone without why')) || (!bare && is('tells of a tone although why is there'))) warn();
    } else if (WEAK.includes(tone)) {
      if (is('tells of a weaker tone word')) warn();
    } else if (!is('does not tell of an unknown tone word')) warn();
  };

  /** The end of a turn: each line looks at what is there and how old it is. */
  const turn = () => {
    if (!scripted) return;
    let many = false;
    for (const l of lines) {
      const frozen = (is('does not look again after the background') && (away || wasAway))
        || (is('stands still at a from that is no moment') && value(l, 'from') !== undefined && fromOf(l) === undefined)
        || (is('stands still at unknown in from') && value(l, 'from') === 'unknown');
      if (!is('does not count the age on') && !frozen) l.clock = now;
      if (!is('does not become late by itself') && !frozen) l.lateClock = now;
      if (is('warns about every line')) warn();
      link(l, false);
      const used = numberOf(l, 'used');
      const of = numberOf(l, 'of');
      const whole = value(l, 'state') === 'whole';
      const fewer = (whole || value(l, 'state') === 'unsettled')
        && [used, of].every((n) => Number.isInteger(n) && n >= 0) && used < of;
      const anew = whole && is('tells of whole with fewer used at every drawing') ? fewer : fewer && !l.wasFewer
        && !(whole && l.toldFewer === true && is('tells of whole with fewer used only once in its life'));
      if (anew && !(whole && is('does not tell of whole with counts below'))
        && !(!whole && is('does not tell of unsettled with counts below'))) {
        contradictions++;
        l.toldFewer = true;
      }
      l.wasFewer = fewer;
      tellTone(l);
      const { isLate, warning } = judge(l);
      if (isLate) l.stuck = true;
      const held = fromOf(l) !== undefined
        || (value(l, 'from') !== undefined && is('sends nothing when from is no moment'));
      const counts = isLate && (!held || is('sends data-late with from'));
      const again = is('sends data-late again when very late') && warning && !l.wasWarning;
      if ((counts && !l.wasLate) || (counts && again)) {
        const stop = is('sends no data-late') || (is('sends data-late once in its life') && l.sentEver)
          || (is('does not send again after a sign of life') && l.sentEver && l.sentFor === value(l, 'as-of'))
          || (many && is('sends one data-late for many lines'))
          || (['reading', 'withheld'].includes(stateOf(l)) && is('sends no data-late for a line that is reading or withheld'));
        const bubbles = !is('sends an event that does not bubble');
        if (!stop) {
          pending.push({ line: l.id, detail: is('puts the words into the event') ? full(l).map(code) : null, bubbles });
        }
        l.sentEver = true;
        l.sentFor = value(l, 'as-of');
        many = true;
        if (is('says that it has become late')) said.push({ line: l.id, words: full(l).map(code) });
      } else if (counts && is('sends data-late each time the page draws')) {
        pending.push({ line: l.id, detail: null, bubbles: true });
      }
      l.wasLate = counts;
      l.wasWarning = warning;
      const drawn = JSON.stringify(drawnOf(l).map(text));
      if (is('says each change') && l.lastPieces !== undefined && l.lastPieces !== drawn) {
        said.push({ line: l.id, words: drawnOf(l).map(code) });
      }
      l.lastPieces = drawn;
      if (is('tells what it first drew')) l.firstTold ??= toldNow(l);
    }
  };

  /**
   * The tasks in which the page gets its events. Its listener may draw the line anew, as often as the case says; what
   * the new line sends waits for a task of its own.
   */
  const deliver = () => {
    while (pending.length > 0) {
      const batch = also('sends the events of many lines in the other order') ? [...pending].reverse() : pending;
      pending = [];
      let drawn = false;
      for (const sent of batch) {
        events.push(sent);
        /* The page's listener is on the document: only an event that bubbles reaches it. */
        if (sent.bubbles && redraws < (page.redrawAtLate ?? 0)) {
          redraws++;
          drawn = true;
          drawAnew(sent.line);
        }
      }
      if (drawn) turn();
    }
  };

  const make = (spec: Spec): Line => ({
    id: spec.id, attributes: { ...spec.attributes }, inside: spec.inside, clock: now, lateClock: now, wasLate: false,
    sentEver: false, wasWarning: false, lang, found: new Map(), missed: new Set(), changed: 0, wasAhead: new Set(),
  });

  const connect = (l: Line) => {
    l.firstState = value(l, 'state') ?? null;
    settle(l, is('sends nothing when a setting makes it late'));
    link(l, true);
  };

  /** A new line with the same settings, in the place of the old one. */
  function drawAnew(id: string) {
    const at = lines.findIndex((l) => l.id === id);
    if (at < 0) return;
    const old = lines[at]!;
    const l = make({ id, attributes: old.attributes, inside: old.inside });
    lines[at] = l;
    connect(l);
    if (is('does not send again for a line drawn anew') && judge(l).isLate) l.wasLate = true;
  }

  /** A line is told of a new setting. */
  const settle = (l: Line, silently: boolean) => {
    l.clock = now;
    l.lateClock = now;
    l.changed = ++order;
    l.keptWhy = value(l, 'why') ?? l.keptWhy;
    l.keptWhat = value(l, 'what') ?? l.keptWhat;
    l.keptTone = value(l, 'tone') ?? l.keptTone;
    l.keptFrom = value(l, 'from') ?? l.keptFrom;
    l.keptShort = set(l, 'short') || l.keptShort;
    l.keptFull = set(l, 'full') || l.keptFull;
    l.settledShown = undefined;
    const given = value(l, 'as-of');
    if (given === 'unknown') l.wasDeclared = true;
    else if (given !== undefined && !Number.isNaN(Date.parse(given))) l.keptAsOf = given;
    if (silently && judge(l).isLate && !l.wasLate) l.wasLate = true;
  };

  const apply = (s: Step) => {
    if (s.do === 'change') {
      const l = lines.find((one) => one.id === s.on);
      if (!l) return;
      const before = [...idsOf(l)];
      for (const [name, given] of Object.entries(s.attributes!)) l.attributes[name] = given;
      for (const id of before.filter((one) => !idsOf(l).includes(one))) {
        const thing = things.find((t) => t.id === id);
        if (thing && is('keeps the description after for is taken away')) {
          left.set(id, { line: l.id, words: full(l).map(code) });
        }
        if (thing && set(l, 'for') && is('stays on the thing named before although for names another')) {
          left.set(id, { line: l.id, words: full(l).map(code) });
        }
      }
      settle(l, is('sends nothing when a setting makes it late'));
      link(l, true);
      if (is('sends data-late for a line that is fresh again') && !l.wasLate && judge(l).isLate && fromOf(l) === undefined) {
        pending.push({ line: l.id, detail: null, bubbles: true });
        l.wasLate = true;
      }
      if (is('sends data-late while the setting is made')) {
        turn();
        deliver();
      }
    } else if (s.do === 'set') {
      const l = lines.find((one) => one.id === s.on);
      if (!l) return;
      if (s.to !== undefined) {
        if (is('does not write the attribute at a property set')) return;
        const name = PROPERTIES.find(([property]) => property === s.property)![1];
        if (name === 'full' && s.to === false && is('keeps full at a property set to false')) return;
        l.attributes[name] = s.to === true ? true : s.to === false ? null : String(s.to);
        if (name === 'full' && s.to === true && is('shows full set by a property without writing the attribute')) {
          l.fullUnwritten = true;
        }
        settle(l, false);
        link(l, true);
        return;
      }
      /* No value: a count is then absent, and `state` is written empty. */
      let written: string | null = null;
      if (s.property === 'state') {
        const gone = is(s.value === 'null' ? 'takes the attribute away at a property set to null'
          : 'takes the attribute away at a property set to undefined');
        written = gone ? null : '';
      } else if (s.value === 'null') {
        if (is('takes a count set to null for 0')) written = '0';
      } else if (is('writes NaN for a count set to undefined')) written = 'NaN';
      if (s.property !== 'state' && is('leaves the attribute of a count that is set to no value')) {
        const old = l.attributes[s.property!];
        if (old !== undefined && old !== null) (l.stale ??= {})[s.property!] = old;
      }
      l.attributes[s.property!] = written;
      if (s.property !== 'state' && is('takes both counts away when one is set to no value')) {
        l.attributes.used = null;
        l.attributes.of = null;
      }
      settle(l, false);
    } else if (s.do === 'together') {
      for (const inner of s.steps!) {
        apply(inner);
        if (is('judges what it tells before the turn has ended')) turn();
      }
    } else if (s.do === 'pass') {
      for (let done = 0; done < s.ms!; done += 500) {
        now += 500;
        if (is('sends nothing when it becomes late by itself')) {
          for (const l of lines) {
            l.clock = now;
            l.lateClock = now;
            if (judge(l).isLate) l.wasLate = true;
          }
        }
        turn();
        deliver();
      }
    } else if (s.do === 'background') away = true;
    else if (s.do === 'return') { away = false; wasAway = true; }
    else if (s.do === 'language') {
      lang = String(s.to);
      for (const l of lines) if (!is('keeps the words of the old language')) l.lang = lang;
    } else if (s.do === 'redraw') {
      const at = things.findIndex((t) => t.id === s.on);
      if (at >= 0) things[at] = { ...things[at]! };
      else drawAnew(s.on!);
    } else if (s.do === 'add') things.push({ ...s.thing! });
    else if (s.do === 'read') {
      const view = observe();
      readings.push(Object.fromEntries(s.of!.map((k) => [k, view[k]!()])));
    }
  };

  /** `unread` warns and very late warns. */
  const ownTone = (l: Line): string => {
    const state = stateOf(l);
    const forced = (state === 'withheld' && is('warns for withheld')) || (state === 'reading' && is('warns for reading'))
      || (state === 'empty' && is('warns for empty')) || (state === 'part' && is('warns for part'))
      || (state === 'unsettled' && is('warns for unsettled'));
    const unreadWarns = state === 'unread' && !is('does not warn for unread')
      && !(is('lets late hold over unread') && judge(l).isLate);
    const calm = state !== 'whole' && state !== 'unread' && is('lets what is there hold over very late');
    const { warning, unknown, declared } = judge(l);
    const unknownWarns = unknown && !is('does not warn where the age is not known')
      && !(declared && is('does not warn at the word unknown'));
    if (state === 'unread' && declared && is('takes the warning of unread away at unknown')) return 'neutral';
    return forced || unreadWarns || unknownWarns || (warning && !calm) ? 'warning' : 'neutral';
  };
  /** The tone that the page gives, where the part takes one. */
  const pageTone = (l: Line): string | undefined => {
    const given = value(l, 'tone') ?? (is('keeps the tone after it is taken away') ? l.keptTone : undefined);
    if (given === undefined || is('ignores tone')) return undefined;
    if (short(l) && is('draws no tone in the short form')) return undefined;
    if (is('drops the tone on a late line') && judge(l).isLate) return undefined;
    if (STRONG.includes(given)) return is('takes error for warning') ? 'warning' : given;
    if (WEAK.includes(given)) return is('lets a weaker tone calm the line') ? 'calm' : undefined;
    return is('takes an unknown tone word for a warning') ? 'warning' : undefined;
  };
  /** The strongest holds. */
  const toneOf = (l: Line): string => {
    const own = ownTone(l);
    const given = pageTone(l);
    if (given === 'calm') return 'neutral';
    return given !== undefined && RANK.indexOf(given) > RANK.indexOf(own) ? given : own;
  };
  /** Whether a line that has no words still draws the sign of the page's tone. */
  const signAlone = (l: Line) => scripted && pageTone(l) !== undefined && toneOf(l) !== 'neutral'
    && !is('draws no sign on a line with nothing to say');
  const longWords = () => lines.some((l) => drawnOf(l).map(text).join(' ').split(' ').some((word) => word.length > 40));
  /* The driver's own reading of a word of a warning that is drawn as a sign: it is no word of the line. */
  function warnsByItself(l: Line): boolean {
    return ownTone(l) === 'warning' && pageTone(l) !== 'error';
  }
  const isWarningWord = (p: Piece) => 'code' in p && p.code.own === 'warning';
  /** Whether the line draws the word of a warning, also where the page gives it no tone of a warning (DS-8). */
  const drawsWarningItself = (l: Line) => drawnOf(l).some(isWarningWord)
    && (value(l, 'tone') !== 'warning' || drawnOf({ ...l, attributes: { ...l.attributes, tone: null } }).some(isWarningWord));
  /** The pieces without the one word of a warning that is seen on a line that warns by itself. */
  function sansSign(l: Line, pieces: Piece[]): Piece[] {
    if (!scripted || !warnsByItself(l) || !drawsWarningItself(l)) return pieces;
    const at = pieces.findIndex(isWarningWord);
    return pieces.filter((_, i) => i !== at);
  }
  const wordsOf = (l: Line) => sansSign(l, drawnOf(l));
  const seen = () => lines.map((l) => wordsOf(l).map(code));
  const observe = (): Record<string, () => unknown> => ({
    seen,
    told: () => lines.map((l) => sansSign(l, toldOf(l)).map(code)),
    takesRoom: () => lines.map((l) => (drawnOf(l).length === 0
      ? signAlone(l) || is('keeps room when it has nothing to say') : !is('takes no room for its words'))),
    digits: () => lines.map((l) => wordsOf(l).map(text).join(' ').replace(/\D/g, '')),
    alike: () => {
      const drawn = lines.map((l) => wordsOf(l).map(text).join(' '));
      return lines.flatMap((a, i) => lines.slice(i + 1)
        .filter((_, j) => drawn[i] === drawn[i + j + 1]).map((b) => [a.id, b.id]));
    },
    mark: () => lines.map((l) => {
      if (!short(l) || is('draws no mark in the short form')) return 0;
      if (drawnOf(l).length === 0) return signAlone(l) || is('draws a mark where the short form has nothing to say') ? 1 : 0;
      return is('draws a mark for each word of the short form') ? drawnOf(l).length : 1;
    }),
    tone: () => lines.map(toneOf),
    // The words of unread and of an unknown age tell the warning; a very late line needs a sign of its own.
    toneWithoutColour: () => lines.map((l) => {
      if (is('shows the tone of the page by colour alone') && pageTone(l) !== undefined) return ownTone(l);
      return is('tells a warning by colour alone') && stateOf(l) !== 'unread' && !judge(l).unknown ? 'neutral' : toneOf(l);
    }),
    /* One entry for each event after the first that the page's listener got. */
    apart: () => events.filter((e) => e.bubbles).slice(1).map(() => !is('sends data-late again in the same task')),
    described,
    /* By line, in page order; the events of one line stay in the order in which they came. */
    events: () => [...events].sort((a, b) => lines.findIndex((l) => l.id === a.line) - lines.findIndex((l) => l.id === b.line))
      .map((e) => ({ ...e })),
    said: () => [...said],
    lineLive: () => is('makes the line a live region'),
    warned: () => warned,
    contradictions: () => contradictions,
    noElement: () => (((vector.expect as Record<string, unknown>).noElement ?? ['b', 'i']) as string[])
      .filter((tag) => !lines.some((l) => ((is('reads why as markup') || (short(l) && is('reads why as markup where it is only told')))
        && ((value(l, 'why') ?? '').includes(`<${tag}>`) || (l.keptWhy ?? '').includes(`<${tag}>`)))
        || (is('reads what as markup') && (value(l, 'what') ?? '').includes(`<${tag}>`)))),
    properties: () => lines.map((l) => (is('has no properties for its attributes') ? {} : Object.fromEntries(
      PROPERTIES.filter(([, name]) => (set(l, name) || l.stale?.[name] !== undefined)
        && !(['what', 'tone'].includes(name) && is('leaves what and tone out of the properties'))
        && !(name === 'full' && (l.fullUnwritten === true || is('leaves full out of the properties'))))
        .map(([property, name, kind]) => [
          property, l.stale?.[name] !== undefined ? Number(l.stale[name])
            : kind === 'number' ? numberOf(l, name) : l.attributes[name],
        ]),
    ))),
    sideways: () => longWords() && is('lets a long word push the page sideways'),
    inPlace: () => !(longWords() && is('lets a long word leave its place')),
    cutOff: () => (longWords() && is('cuts a long word off') ? seen() : []),
  });

  for (const spec of page.lines!) lines.push(make(spec));
  if (scripted) {
    for (const l of lines) {
      connect(l);
      for (const id of idsOf(l)) {
        if (!things.some((t) => t.id === id) && !is('does not tell of a for that names nothing')) warn();
      }
    }
  }
  turn();
  deliver();
  for (const s of steps.slice(1)) {
    apply(s);
    turn();
    deliver();
  }

  return { ...Object.fromEntries(Object.entries(observe()).map(([k, f]) => [k, f()])), readings };
}
