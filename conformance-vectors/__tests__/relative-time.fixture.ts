/**
 * A logic model of the relative time. It draws nothing: it works out, from the steps of a case, what a driver would read
 * from a part that keeps the rules, or from one with a single fault. Every case takes the one path below, and every
 * fault is at work in every case.
 */
import type { ConformanceVector } from '../schema.js';

export const samples = [
  // RE-1: the moment
  'takes only a T between the date and the time', 'takes only an offset with a colon', 'takes small letters',
  'ignores the offset', 'takes a moment without a zone', 'takes a day alone', 'takes a day that does not exist',
  'takes a time that does not exist',
  'shows a dash for no moment', 'drops the words inside at no moment', 'writes NaN for no date',
  'does not tell of a text that is no moment', 'tells of every moment', 'says not known in English only',
  'gives the time element a text that is no moment', 'draws no time element', 'does not notice a datetime set later',
  'keeps the old words when datetime is taken away',
  // RE-2: the words
  'rounds to the nearest', 'shows seconds under a minute', 'goes to hours after ninety minutes',
  'goes to days after two days', 'says yesterday', 'never gives the day', 'gives the day after a week',
  'gives the day only after thirty one days', 'leaves the year out', 'always writes the year',
  'writes the day in the zone of the reader', 'rounds up what is ahead', 'says what is ahead as past',
  'uses the long words', 'speaks English whatever the language', 'takes the language of the page only',
  'does not notice a changed language',
  // RE-3: it stays right
  'never looks again', 'looks again once a minute', 'changes a second early', 'moves only the first of many',
  'waits for its next look after the background', 'waits for its next look after Back', 'counts on its own timer only',
  'never counts less than before', 'waits for its next look after a new datetime',
  // RE-4: quietly
  'says each change', 'takes the focus away at a change', 'ends a selection elsewhere', 'ends a selection over the time',
  'is a stop for Tab', 'takes the press for itself',
  // RE-5: the full time
  'has no tip', 'gives the tip in the zone of the reader', 'takes UTC for an unknown zone',
  'does not say that the zone is unknown', 'does not say that the zone of the reader is used', 'does not read full',
  'always writes the day with the full time', 'never writes the day with the full time',
  'leaves the year out of the full time', 'keeps full after it is taken away', 'judges today by the zone of the reader',
  'keeps the full time it first worked out', 'writes the day twice',
  // RE-6: what it counts from
  'does not read from', 'moves on although from is set', 'keeps from after it is taken away', 'does not read past',
  'shows now for everything under past', 'tells of a moment a little ahead', 'tells at every look',
  'does not tell of a moment far ahead', 'says not known when from is no moment', 'does not tell of a wrong from',
  // RE-7: without script
  'hides the words inside without script', 'says not known without script',
  // RE-8: a length
  'does not read length', 'gives a length in the words for ago', 'rounds a length', 'says zero minutes under a minute',
  'gives a day for a long length', 'does not read past for a length', 'adds the full time to a length',
  'does not tell of full with a length', 'says under a minute in English only', 'uses short units for a length',
  'keeps length after it is taken away',
  // Branches of RE-1, RE-2 and RE-4 to RE-6, and the properties
  'keeps the old moment when the new datetime is none', 'reads the words inside as markup',
  'tells of a missing datetime with nothing inside', 'writes the day in UTC without a zone',
  'judges the year of the day in UTC', 'writes the full time in UTC without a zone',
  'writes the year of the full time only with the day as words', 'keeps the tip it first worked out',
  'takes the press inside a link', 'judges the year by the clock although from is set',
  'judges today by the clock although from is set', 'stands still at a from that is no moment',
  'stands still for good once from was set', 'has no properties for its attributes',
  'does not write the attribute at a property set', 'ignores a property that is set',
  'keeps the attribute at a property set to false',
  // German words that are wrong
  'writes a wrong German plural for one day', 'declares a German word of its own with the wrong number',
] as const;
export type Sample = (typeof samples)[number];

type Attributes = Record<string, string | boolean | null>;
type Spec = { id: string; attributes: Attributes; inside?: string; lang?: string; in?: 'link' | 'button' };
type Step = {
  do: string; times?: Spec[]; now?: string; zone?: string; lang?: string; place?: string; script?: string;
  on?: string; attributes?: Attributes; to?: string | boolean; ms?: number; of?: string | string[]; property?: string;
};
type Drawn = {
  words: string; tip: string | null; moment: string | null; zoneSaid: { unknown: boolean; readers: boolean };
};
type Time = Spec & {
  drawn: Drawn; told: Set<string>; kept: Attributes; due: number; full?: string; largest: number; seenElapsed: boolean;
  /** Settings that a faulty part draws by without having written them to the attributes. */
  unwritten: Attributes;
  /** The tip that a faulty part first worked out, and the zone it worked it out for. */
  firstTip?: { zone: string; tip: string };
};

/** The German words that this model's part has for itself; a right part may have others (see the contract). */
export const germanWords = { underMinute: 'weniger als eine Minute', notKnown: 'nicht bekannt' };
export type OwnWords = typeof germanWords;

/** The words that this model's part tells its driver, with the fault it has. */
export const declaredBy = (fault?: Sample): OwnWords => (fault === 'declares a German word of its own with the wrong number'
  ? { ...germanWords, underMinute: 'weniger als eine Minuten' } : germanWords);

/** The accepted German wordings by form, as the contract lists them. */
export const germanWordings: Record<string, readonly string[]> = {
  'ago 4 minute': ['vor 4 Min.', 'vor 4 Minuten'],
  'ago 1 day': ['vor 1 Tag', 'vor einem Tag'],
  'ahead 2 hour': ['in 2 Std.', 'in 2 Stunden'],
  now: ['jetzt'],
  'length 3 day': ['3 Tage'],
  underMinute: ['weniger als eine Minute', 'unter einer Minute'],
  notKnown: ['nicht bekannt', 'unbekannt', 'Zeit unbekannt', 'Zeitpunkt unbekannt'],
};

/** One entry of the driver's own file: a wording that a person has read and accepted for a form. */
export type Confirmed = { form: string; wording: string; by: string; date: string };
export type ToCheck = { key: string; form: string; wording: string };

type Count = { n: number; unit: string };
type Value = {
  lang?: string; ago?: Count; ahead?: Count; length?: Count; now?: true; day?: unknown; underMinute?: true; notKnown?: true;
};

/** The form that a word value of a case draws in German; `null`: no wording of its own to look up. */
export function germanForm(value: unknown): string | null {
  if (value === null || typeof value !== 'object') return null;
  const v = value as Value;
  if (v.lang !== 'de' || v.day !== undefined) return null;
  for (const kind of ['ago', 'ahead', 'length'] as const) {
    const count = v[kind];
    if (count) return `${kind} ${count.n} ${count.unit}`;
  }
  return v.now ? 'now' : v.underMinute ? 'underMinute' : v.notKnown ? 'notKnown' : 'other';
}

/** A name, and a day that exists. */
const signed = (entry: Confirmed) => entry.by.trim() !== '' && /^\d{4}-\d\d-\d\d$/.test(entry.date)
  && !Number.isNaN(Date.parse(entry.date)) && new Date(Date.parse(entry.date)).toISOString().startsWith(entry.date);

/** The drawn German wordings of a case that neither the list nor a person's entry covers. */
export function wordingsToCheck(
  vector: ConformanceVector, got: Record<string, unknown>, confirmed: readonly Confirmed[] = [],
): ToCheck[] {
  const expect = vector.expect as Record<string, unknown>;
  const found: ToCheck[] = [];
  const look = (key: string, wanted: unknown, drawn: unknown) => {
    if (!Array.isArray(wanted) || !Array.isArray(drawn)) return;
    wanted.forEach((value, i) => {
      const form = germanForm(value);
      const given: unknown = drawn[i];
      if (form === null || typeof given !== 'string') return;
      const wording = given.trim();
      if (germanWordings[form]?.includes(wording)) return;
      if (confirmed.some((entry) => entry.form === form && entry.wording === wording && signed(entry))) return;
      found.push({ key, form, wording });
    });
  };
  for (const key of vector.observeVia) {
    if (key === 'seen') look(key, expect[key], got[key]);
    if (key === 'readings') {
      (expect[key] as Record<string, unknown>[]).forEach((reading, i) => {
        look(key, reading.seen, (got[key] as Record<string, unknown>[] | undefined)?.[i]?.seen);
      });
    }
  }
  return found;
}

/** The keys whose text is missing or breaks a limit that the contract sets on a part's own words in another language. */
export function unfitWords(given: Partial<Record<keyof OwnWords, unknown>>): (keyof OwnWords)[] {
  const plain = (word: unknown) => (typeof word === 'string' ? word.trim().toLowerCase() : '');
  const alike = plain(given.underMinute) === plain(given.notKnown);
  return (['underMinute', 'notKnown'] as const).filter((key) => {
    const word = plain(given[key]);
    return word === '' || /^\p{Pd}+$/u.test(word) || ['under a minute', 'not known'].includes(word)
      || /\p{Nd}|\bnan\b/u.test(word) || alike;
  });
}

const S = 1000;
const M = 60 * S;
const H = 60 * M;
const D = 24 * H;

const moment = (text: string): number => Date.parse(text);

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
const numbers = (lang: string, options: Intl.NumberFormatOptions) =>
  kept('number', lang, options, () => new Intl.NumberFormat(lang, options));

/** Model tag removal without ever copying a markup delimiter into the returned text. */
function withoutMarkup(source: string): string {
  const text: string[] = [];
  let tag: string[] | undefined;
  let quote: string | undefined;
  for (const char of source) {
    if (char === '<') {
      tag ??= [];
    } else if (char === '>' && quote === undefined) {
      tag = undefined;
    } else if (tag !== undefined) {
      if (char === quote) quote = undefined;
      else if (quote === undefined && (char === '"' || char === "'")) quote = char;
      if (char !== '>') tag.push(char);
    } else {
      text.push(char);
    }
  }
  // Keep the words of an unfinished tag, as the model did before, excluding its delimiters.
  return text.join('') + (tag?.join('') ?? '');
}

export function runVector(vector: ConformanceVector, fault?: Sample, german: OwnWords = declaredBy(fault)): Record<string, unknown> {
  const is = (sample: Sample) => fault === sample;
  const steps = vector.steps as unknown as Step[];
  const page = steps[0]!;
  const scripted = page.script !== 'not run';
  const readerZone = page.zone!;
  let pageLang = page.lang!;
  let placeLang = page.place;
  /** The device's clock, and the time that the page's timers count. */
  let wall = moment(page.now!);
  let mono = 0;
  let hidden = false;
  let focused: string | null = 'before';
  let selected: string | null = null;
  let pressed = 0;
  let warnedTimes = 0;
  const said: string[] = [];
  const readings: Record<string, unknown>[] = [];
  const times: Time[] = [];

  const has = (t: Time, name: string) => t.attributes[name] !== undefined && t.attributes[name] !== null;
  /** The settings that count, with those that a faulty part keeps after they are taken away. */
  const setting = (t: Time, name: string): string | boolean | undefined => {
    if (name in t.unwritten) return t.unwritten[name] ?? undefined;
    if (has(t, name)) return t.attributes[name] as string | boolean;
    if (name === 'full' && is('keeps full after it is taken away')) return t.kept.full ?? undefined;
    if (name === 'from' && is('keeps from after it is taken away')) return t.kept.from ?? undefined;
    if (name === 'length' && is('keeps length after it is taken away')) return t.kept.length ?? undefined;
    return undefined;
  };

  const tell = (t: Time, reason: string) => {
    if (reason === 'past' && is('tells at every look')) { warnedTimes++; return; }
    if (t.told.has(reason)) return;
    t.told.add(reason);
    warnedTimes++;
  };

  /** A moment as the rules take it: a date and a time with a zone, that exists. */
  const readMoment = (given: string | null | undefined): number | null => {
    // Taken away: a `null` of the page.
    if (given === undefined || given === null) return null;
    let text = is('takes small letters') ? given.toUpperCase() : given;
    if (!is('takes only a T between the date and the time')) text = text.replace(/^(\d{4}-\d\d-\d\d) /, '$1T');
    if (!is('takes only an offset with a colon')) text = text.replace(/([+-]\d\d)(\d\d)$/, (all, hours: string, minutes: string) => (
      text.includes('T') ? `${hours}:${minutes}` : all));
    const found = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)(?::(\d\d)(?:\.\d+)?)?(Z|[+-]\d\d:\d\d)?$/.exec(text);
    if (!found) {
      if (/^\d{4}-\d\d-\d\d$/.test(text) && is('takes a day alone')) return moment(`${text}T00:00:00Z`);
      return null;
    }
    const [, y = '', mo = '', d = '', h = '', mi = '', s = '0', zone] = found;
    if (!zone && !is('takes a moment without a zone')) return null;
    const [, sign, offHours = '0', offMinutes = '0'] = /([+-])(\d\d):(\d\d)$/.exec(zone ?? '') ?? [];
    if ([h, offHours].some((n) => Number(n) > 23) || [mi, s, offMinutes].some((n) => Number(n) > 59)) {
      if (!is('takes a time that does not exist')) return null;
      const off = (sign === '-' ? -1 : 1) * (Number(offHours) * 60 + Number(offMinutes));
      return Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi) - off, Number(s));
    }
    const date = new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi)));
    const exists = date.getUTCMonth() === Number(mo) - 1 && date.getUTCDate() === Number(d);
    if (!exists && !is('takes a day that does not exist')) return null;
    let read = text;
    if (!zone) read = `${text}Z`;
    else if (is('ignores the offset')) read = text.replace(/[+-]\d\d:\d\d$/, 'Z');
    return moment(read);
  };

  const langOf = (t: Time): string => {
    if (is('speaks English whatever the language')) return 'en';
    if (is('takes the language of the page only')) return pageLang;
    return t.lang ?? placeLang ?? pageLang;
  };

  const known = (zone: string) => {
    try { dates('en', { timeZone: zone }); return true; } catch { return false; }
  };
  /** Year, month and day of a moment in a zone. */
  const dayIn = (at: number, zone: string) => {
    const parts = dates('en-US', { timeZone: zone, year: 'numeric', month: 'numeric', day: 'numeric' })
      .formatToParts(at);
    const of = (type: string) => parts.find((p) => p.type === type)!.value;
    return { year: of('year'), day: `${of('year')}-${of('month')}-${of('day')}` };
  };

  const draw = (t: Time) => {
    const before = t.drawn.words;
    const inside = t.inside ?? '';
    if (!scripted) {
      let words = inside;
      if (is('hides the words inside without script')) words = '';
      if (is('says not known without script')) words = 'not known';
      t.drawn = { words, tip: null, moment: null, zoneSaid: { unknown: false, readers: false } };
      return;
    }
    const lang = langOf(t);
    const given = setting(t, 'datetime') as string | undefined;
    const at = readMoment(given);
    const zoneGiven = setting(t, 'zone') as string | undefined;
    const unknown = zoneGiven !== undefined && !known(zoneGiven);
    let zone = zoneGiven !== undefined && !unknown ? zoneGiven : readerZone;
    if (unknown && is('takes UTC for an unknown zone')) zone = 'UTC';
    const zoneSaid = {
      unknown: unknown && !is('does not say that the zone is unknown'),
      readers: unknown && !is('does not say that the zone of the reader is used'),
    };

    if (at === null) {
      if (given !== undefined && !is('does not tell of a text that is no moment')) tell(t, `datetime ${given}`);
      if (given === undefined && inside === '' && is('tells of a missing datetime with nothing inside')) tell(t, 'missing');
      let words = is('drops the words inside at no moment') ? '' : inside;
      if (is('reads the words inside as markup')) {
        words = withoutMarkup(words);
      }
      if (words === '') {
        words = lang === 'de' && !is('says not known in English only') ? german.notKnown : 'not known';
        if (is('shows a dash for no moment')) words = '—';
      }
      if (given !== undefined && given === 'soon' && is('writes NaN for no date')) words = 'NaN';
      if (given === undefined && t.seenElapsed && is('keeps the old words when datetime is taken away')) words = before;
      let carried: string | null = null;
      if (given !== undefined && is('gives the time element a text that is no moment')) carried = given;
      t.drawn = { words, tip: null, moment: carried, zoneSaid };
      return;
    }
    if (is('tells of every moment')) tell(t, 'moment');

    let from: number | null = null;
    const fromText = setting(t, 'from') as string | undefined;
    if (fromText !== undefined && !is('does not read from')) {
      from = readMoment(fromText);
      if (from === null && !is('does not tell of a wrong from')) tell(t, 'from');
    }
    const badFrom = fromText !== undefined && from === null && is('says not known when from is no moment');
    const reference = from !== null && !is('moves on although from is set') ? from : wall + (from !== null ? from - moment(page.now!) : 0);

    const lengthOn = setting(t, 'length') === true && !is('does not read length');
    const past = setting(t, 'past') === true && !is('does not read past') && !(lengthOn && is('does not read past for a length'));
    let delta = at - reference;
    if (is('changes a second early')) delta -= delta < 0 ? S : -S;
    if (past && delta > 0) {
      if ((delta > M || is('tells of a moment a little ahead')) && !is('does not tell of a moment far ahead')) tell(t, 'past');
      delta = 0;
    }
    if (past && is('shows now for everything under past')) delta = 0;
    let size = Math.abs(delta);
    if (is('never counts less than before') && delta <= 0) {
      t.largest = Math.max(t.largest, size);
      size = t.largest;
    }
    const rounds = is('rounds to the nearest') || (lengthOn && is('rounds a length'))
      ? Math.round : delta > 0 && is('rounds up what is ahead') ? Math.ceil : Math.floor;
    const hourFrom = is('goes to hours after ninety minutes') ? 90 * M : H;
    const dayFrom = is('goes to days after two days') ? 2 * D : D;
    const unit: ['minute' | 'hour' | 'day', number] = size < hourFrom ? ['minute', rounds(size / M)]
      : size < dayFrom ? ['hour', rounds(size / H)] : ['day', rounds(size / D)];
    const sign = delta > 0 && !is('says what is ahead as past') ? 1 : -1;

    const theDay = dayIn(at, zone);
    const nowDay = dayIn(reference, zone);
    const noZone = zoneGiven === undefined;
    let dayLimit = 30 * D;
    if (is('gives the day after a week')) dayLimit = 7 * D;
    if (is('gives the day only after thirty one days')) dayLimit = 31 * D;
    if (is('never gives the day')) dayLimit = Infinity;
    const dateWords = () => {
      let then = theDay.year;
      let current = nowDay.year;
      if (is('judges the year of the day in UTC')) [then, current] = [dayIn(at, 'UTC').year, dayIn(reference, 'UTC').year];
      if (is('judges the year by the clock although from is set')) current = dayIn(wall, zone).year;
      const year = is('always writes the year') || (then !== current && !is('leaves the year out'));
      let dayZone = is('writes the day in the zone of the reader') ? readerZone : zone;
      if (noZone && is('writes the day in UTC without a zone')) dayZone = 'UTC';
      return dates(lang, {
        day: 'numeric', month: 'short', ...(year ? { year: 'numeric' as const } : {}), timeZone: dayZone,
      }).format(at);
    };

    let words: string;
    let asDay = false;
    if (lengthOn && !is('gives a length in the words for ago')) {
      if (size < M) {
        words = lang === 'de' && !is('says under a minute in English only') ? german.underMinute : 'under a minute';
        if (is('says zero minutes under a minute')) words = numbers(lang, { style: 'unit', unit: 'minute', unitDisplay: 'long' }).format(0);
      } else if (size >= dayLimit && is('gives a day for a long length')) words = dateWords();
      else {
        words = numbers(lang, {
          style: 'unit', unit: unit[0], unitDisplay: is('uses short units for a length') ? 'short' : 'long',
        }).format(unit[1]);
      }
    } else if (size < M) {
      words = is('shows seconds under a minute') && size >= S
        ? relatives(lang, { style: 'short', numeric: 'always' }).format(sign * Math.floor(size / S), 'second')
        : relatives(lang, { style: 'short', numeric: 'auto' }).format(0, 'second');
    } else if (size >= dayLimit) {
      words = dateWords();
      asDay = true;
    } else {
      words = relatives(lang, {
        style: is('uses the long words') ? 'long' : 'short', numeric: is('says yesterday') && unit[0] === 'day' ? 'auto' : 'always',
      }).format(sign * unit[1], unit[0]);
      if (lang === 'de' && unit[0] === 'day' && unit[1] === 1 && is('writes a wrong German plural for one day')) {
        words = words.replace(/Tag$/, 'Tage');
      }
    }

    const full = setting(t, 'full') === true && !is('does not read full');
    if (full && lengthOn && !is('does not tell of full with a length')) tell(t, 'full');
    if (full && (!lengthOn || is('adds the full time to a length'))) {
      const todayZone = is('judges today by the zone of the reader') ? readerZone : zone;
      const then = dayIn(at, todayZone);
      const today = dayIn(is('judges today by the clock although from is set') ? wall : reference, todayZone);
      let withDay = then.day !== today.day;
      if (is('always writes the day with the full time')) withDay = true;
      if (is('never writes the day with the full time')) withDay = false;
      let withYear = withDay && then.year !== today.year && !is('leaves the year out of the full time');
      if (!asDay && is('writes the year of the full time only with the day as words')) withYear = false;
      let exact = dates(lang, {
        hour: 'numeric', minute: '2-digit', ...(withDay ? { day: 'numeric' as const, month: 'short' as const } : {}),
        ...(withYear ? { year: 'numeric' as const } : {}),
        timeZone: noZone && is('writes the full time in UTC without a zone') ? 'UTC' : zone,
      }).format(at);
      if (is('keeps the full time it first worked out')) exact = t.full ??= exact;
      words = asDay && !is('writes the day twice') ? exact : `${words}, ${exact}`;
    }
    if (badFrom) words = lang === 'de' ? german.notKnown : 'not known';

    const tipZone = is('gives the tip in the zone of the reader') ? readerZone : zone;
    let tip = is('has no tip') ? null : dates(lang, {
      year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: tipZone,
    }).format(at);
    if (tip !== null && is('keeps the tip it first worked out')) {
      if (t.firstTip?.zone !== tipZone) t.firstTip = { zone: tipZone, tip };
      tip = t.firstTip.tip;
    }
    let carried: string | null = new Date(at).toISOString().replace('.000Z', 'Z');
    if (is('draws no time element')) carried = null;
    t.seenElapsed = true;
    t.drawn = { words, tip, moment: carried, zoneSaid };
  };

  /** A part looks at the time again; what a change of the words does beside them is done here. */
  const look = (t: Time) => {
    const fromText = setting(t, 'from') as string | undefined;
    if (fromText !== undefined && readMoment(fromText) === null && is('stands still at a from that is no moment')) return;
    if (fromText === undefined && t.kept.from !== undefined && is('stands still for good once from was set')) {
      // It draws once more for the setting that was taken away, and never again.
      if (t.kept.stopped === true) return;
      t.kept.stopped = true;
    }
    const before = t.drawn.words;
    draw(t);
    t.due = mono + untilChange(t);
    if (before === t.drawn.words) return;
    if (is('says each change')) said.push(t.drawn.words);
    if (is('takes the focus away at a change') && focused === 'link') focused = null;
    if (is('ends a selection elsewhere') && selected === 'elsewhere') selected = null;
    if (is('ends a selection over the time') && selected === 'time') selected = null;
  };
  /** How long, on the page's own timer, until the words could be other ones; asked by a part that only waits that long. */
  const untilChange = (t: Time) => {
    const at = readMoment(t.attributes.datetime as string | undefined);
    if (at === null) return Infinity;
    const size = Math.abs(at - wall);
    const step = size < H ? M : size < D ? H : D;
    return step - (size % step) + 1;
  };

  const lookAll = () => {
    for (const [i, t] of times.entries()) {
      if (i > 0 && is('moves only the first of many')) break;
      look(t);
    }
  };

  /** The page's timers run for `ms`; the device's clock runs with them. */
  const passes = (ms: number) => {
    let left = ms;
    // Half a second at a time; a long pass in at most 200 steps.
    const stride = Math.max(S / 2, Math.ceil(ms / 200));
    while (left > 0) {
      const tick = Math.min(left, stride);
      left -= tick;
      wall += tick;
      const last = mono;
      mono += tick;
      if (hidden || !scripted || is('never looks again')) continue;
      if (is('looks again once a minute')) {
        if (Math.floor(mono / M) > Math.floor(last / M)) lookAll();
      } else if (is('counts on its own timer only')) {
        for (const t of times) if (mono >= t.due) look(t);
      } else lookAll();
    }
  };

  const observe = (): Record<string, () => unknown> => ({
    seen: () => times.map((t) => t.drawn.words),
    tip: () => times.map((t) => t.drawn.tip),
    moment: () => times.map((t) => t.drawn.moment),
    zoneSaid: () => times.map((t) => ({ ...t.drawn.zoneSaid })),
    warned: () => warnedTimes > 0,
    warnedTimes: () => warnedTimes,
    said: () => [...said],
    focused: () => focused,
    selected: () => selected,
    pressed: () => pressed,
    attributes: () => times.map((t) => Object.fromEntries(['datetime', 'full', 'length', 'past', 'from', 'zone']
      .filter((name) => has(t, name)).map((name) => [name, t.attributes[name]]))),
    properties: () => times.map((t) => (is('has no properties for its attributes') ? {} : Object.fromEntries(
      ([['dateTime', 'datetime'], ['full', 'full'], ['length', 'length'], ['past', 'past'], ['from', 'from'],
        ['zone', 'zone']] as const).filter(([, name]) => has(t, name)).map(([property, name]) => [property, t.attributes[name]]),
    ))),
  });

  const apply = (s: Step) => {
    if (s.do === 'change') {
      const t = times.find((x) => x.id === s.on);
      if (!t) return;
      const set = t.attributes.datetime === undefined || t.attributes.datetime === null;
      for (const [name, value] of Object.entries(s.attributes!)) t.attributes[name] = value;
      if (s.attributes!.datetime !== undefined && s.attributes!.datetime !== null) {
        if (set && is('does not notice a datetime set later')) return;
        if (is('waits for its next look after a new datetime')) return;
        if (t.drawn.moment !== null && readMoment(s.attributes!.datetime as string) === null
          && is('keeps the old moment when the new datetime is none')) return;
      }
      look(t);
    } else if (s.do === 'set') {
      const t = times.find((x) => x.id === s.on);
      if (!t || is('ignores a property that is set')) return;
      const name = s.property === 'dateTime' ? 'datetime' : s.property!;
      const to = s.to === false ? null : s.to!;
      if (is('does not write the attribute at a property set')) t.unwritten[name] = to;
      else if (to === null && is('keeps the attribute at a property set to false')) t.unwritten[name] = null;
      else t.attributes[name] = to;
      look(t);
    } else if (s.do === 'language') {
      const lang = s.to === undefined ? undefined : String(s.to);
      if (s.on === 'place') placeLang = lang; else pageLang = lang!;
      if (!is('does not notice a changed language')) lookAll();
    } else if (s.do === 'pass') passes(s.ms!);
    else if (s.do === 'background' || s.do === 'leave') hidden = true;
    else if (s.do === 'return') {
      hidden = false;
      if (!is('waits for its next look after the background') && !is('never looks again')) lookAll();
    } else if (s.do === 'restore') {
      hidden = false;
      if (!is('waits for its next look after Back') && !is('never looks again')) lookAll();
    } else if (s.do === 'sleep' || s.do === 'setClock') wall += s.ms!;
    else if (s.do === 'focus') {
      const t = times.find((x) => x.id === s.on);
      if (t?.in) focused = t.in;
    } else if (s.do === 'tab') {
      const order = ['before', ...times.flatMap((t) => [...(t.in ? [t.in] : []), ...(is('is a stop for Tab') ? ['time'] : [])]), 'after'];
      focused = order[order.indexOf(focused ?? 'before') + 1] ?? null;
    } else if (s.do === 'press') {
      const t = times.find((x) => x.id === s.on);
      if (t?.in && !is('takes the press for itself') && !(t.in === 'link' && is('takes the press inside a link'))) pressed++;
    } else if (s.do === 'select') selected = s.of as string;
    else if (s.do === 'read') {
      const view = observe();
      readings.push(Object.fromEntries((s.of as string[]).map((k) => [k, view[k]!()])));
    }
  };

  for (const spec of page.times!) {
    const t: Time = {
      ...spec, attributes: { ...spec.attributes }, unwritten: {}, kept: { ...spec.attributes }, told: new Set(), due: 0, largest: 0,
      seenElapsed: false, drawn: { words: '', tip: null, moment: null, zoneSaid: { unknown: false, readers: false } },
    };
    times.push(t);
  }
  for (const t of times) {
    draw(t);
    t.due = untilChange(t);
  }
  for (const s of steps.slice(1)) apply(s);

  return { ...Object.fromEntries(Object.entries(observe()).map(([k, f]) => [k, f()])), readings };
}
