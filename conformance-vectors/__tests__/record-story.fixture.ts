/**
 * A logic model of Record Story. It draws nothing: it works out, from the inputs of a case, what a right part would let
 * a driver observe, or what a part with one named fault would. It proves no driver.
 */
import type { ConformanceVector } from '../schema.js';

/** The faulty samples, by the words of their lines in the harness contract. */
export const samples = [
  // Frame and row.
  'gives the list no name', 'draws no list', 'draws a list that is not ordered', 'does not warn without a label', 'warns about every part',
  'drops the note', 'drops the extra note lines', 'leaves out the state word', 'drops the link of the title',
  'drops the action', 'links a refused link', 'drops the words of a refused link', 'drops a refused link without a word', 'leaves a hidden title blank',
  'shows a hidden title', "takes the title's reason for the time", 'puts the time after the title',
  // Time.
  "writes the time in the reader's zone", 'writes the time as it was given', 'does not say that the zone is unknown',
  'uses UTC for an unknown zone', 'reads a time without an offset as UTC', 'reads a date that does not exist as the next one',
  'moves a date alone into the zone', 'writes midnight after a date alone', 'gives machines no time',
  'gives machines the words that are seen', 'says no length', 'takes the clock times for the length',
  'takes an early end as it is', 'drops an unreadable end without a word', 'does not say that it goes on',
  'counts an ongoing entry along', 'lets ongoing win over an end', 'says that an ended entry goes on',
  'gives a length up to an end it cannot read', 'writes the time of a hidden end',
  // A time that is not there.
  'leaves the place of a missing time blank', 'drops an entry without a time', 'moves an entry without a time to the end',
  'calls an unknown time no value', 'calls an unreadable time missing', 'shows a hidden time', 'keeps a hidden time for machines',
  'keeps a hidden time in an attribute', 'says the length beside a hidden time', 'keeps the day of a hidden time',
  'measures a gap from a hidden time', 'hides a time only at the next redraw', 'shows a hidden end',
  'drops a hidden end without a word', 'reads only the reason of an entry',
  // Order.
  'sorts the entries oldest first', 'turns the entries round for newest first', 'takes newest first when no order is given',
  'moves an entry against the order to its time', 'does not warn about an entry against the order',
  'says a gap beside an entry against the order', 'warns about two entries at one time', 'merges two entries at one time',
  // Days.
  'draws no day headings', 'draws a heading for one day', 'does not know days off', 'draws one list under the headings',
  'gives the group of lists no name', 'names each day list by the label', 'uses heading level 2 by default',
  'ignores the heading level', "takes the day in the reader's zone", 'repeats the date under a heading',
  'puts an entry without a time under the next day', 'writes no date without a heading',
  // Gaps.
  'says a stretch of exactly gap-over', 'wants a stretch a minute longer than gap-over', 'says gaps without gap-over',
  'keeps the gap-over that it first read', 'takes an unreadable gap-over for none at all',
  'does not warn about an unreadable gap-over', 'says the gap as an entry of its own', 'says the gap after the entry',
  'draws the gap below the time of its entry', 'measures from the start of the earlier',
  'measures from the end of the entry just before', 'says no gap over a change of day',
  'puts the gap before the newer entry', 'says no gap newest first', 'measures across an entry without a time',
  'takes a date alone for its midnight', 'says gaps after an ongoing entry',
  // Cut.
  'says nothing of entries left out', 'swaps the two ends', 'puts the older end above when newest comes first',
  'says none for a count it cannot read', 'counts the words about a cut as an entry', 'says a stretch where entries are left out',
  // Who.
  'leaves out who', 'says who after the title', 'shows a hidden name', 'drops a hidden who without a word',
  'says a name once for entries after each other',
  // Empty and changes.
  'says nothing when there is no entry', 'ignores the words for empty', 'says empty beside entries',
  'keeps an empty list when there is no entry', 'does not draw entries added later', 'draws anew and loses the focus',
  'lets the page move under the reader', 'announces new entries',
  // Shared.
  'keeps the time beside the line on a narrow window', 'needs sideways scrolling', 'cuts off a long word',
  'names nothing day', 'names nothing gap', 'names nothing time', 'says the state by colour alone',
  // Cases of one kind each.
  'keeps the link of a hidden title', 'keeps a hidden title in an attribute', "says a hidden title in the action's name",
  'puts a first entry without a time under the last day', 'says a gap after an end that it cannot read',
  'measures from the start of an entry whose end is a date alone', 'forgets an end that is a date alone after the next entry',
  'says no gap any more after an end that is a date alone', 'forgets the end of an entry without a start',
  'reads the label as markup', "reads a row's name as markup", 'reads a title as markup',
  'reads the words for empty as markup',
  // More entries at the older end.
  'draws entries added later after those shown', 'turns the entries added at once round',
  'keeps the count of a cut that the page has changed', 'warns about entries added later',
  'keeps the tone of an entry with a hidden title',
  'says the tone of a hidden title to assistive technology',
  'draws the shape of the tone of an entry with a hidden title',
  'keeps the tone of a hidden title in a tooltip',
  'drops the tone of an entry with a missing title',
  'drops the tone of a state word beside a hidden title',
] as const;
export type Sample = (typeof samples)[number];

type Absent = { reason?: string; hidden?: boolean };
interface Row {
  id: string;
  attributes: Record<string, string>;
  properties: {
    notes?: string[];
    link?: false;
    absence?: Absent & { at?: Absent; until?: Absent; who?: Absent };
  };
}
interface Step {
  do: string; width?: number; readerZone?: string; rows?: Row[]; of?: string[]; row?: string; at?: string; seconds?: number;
  attributes?: Record<string, string | null>;
  /** On `add`: the row that the page then moves the focus to, the entry itself. */
  focus?: string;
}
interface State {
  attributes: Record<string, string>;
  rows: Row[];
  first: Record<string, string>;
  width: number;
  readerZone: string;
  waited: number;
  focused: string | null;
  entryFocused: string | null;
  added: boolean;
  placeKept: boolean;
  announced: string[];
}

type Time =
  | { kind: 'none' | 'hidden' | 'unknown' | 'unreadable' }
  | { kind: 'date'; day: string }
  | { kind: 'moment'; ms: number; clock: number };

const MOMENT = /^(\d{4}-\d\d-\d\d)T(\d\d:\d\d(?::\d\d(?:\.\d+)?)?)(Z|[+-]\d\d:\d\d)?$/;
const DATE = /^\d{4}-\d\d-\d\d$/;
const realDate = (day: string) => {
  const ms = Date.parse(`${day}T00:00:00Z`);
  return !Number.isNaN(ms) && new Date(ms).toISOString().slice(0, 10) === day;
};

const knownZone = (zone: string) => {
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
};

/** The date and the time of day of a moment in a zone. */
const inZone = (ms: number, zone: string) => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en', {
    timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(ms)).map((part) => [part.type, part.value]));
  return { day: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
};

/** Whether an entry hides its value. It says so in either of two ways. */
const hides = (entry: Absent | undefined, fault?: Sample) => entry?.reason === 'hidden'
  || (entry?.hidden === true && fault !== 'reads only the reason of an entry');

function timeOf(row: Row, name: 'at' | 'until', fault?: Sample): Time {
  const is = (sample: Sample) => fault === sample;
  const given = row.attributes[name];
  const own = row.properties.absence?.[name];
  // The entry without a name is the title's.
  const entry = own ?? (name === 'at' && is("takes the title's reason for the time") ? row.properties.absence : undefined);
  const shows = name === 'at' ? is('shows a hidden time') : is('shows a hidden end');
  if (hides(entry, fault) && !shows) return { kind: 'hidden' };
  if (given === undefined || given === '') return { kind: entry?.reason === 'unknown' ? 'unknown' : 'none' };
  if (DATE.test(given)) {
    if (realDate(given)) return { kind: 'date', day: given };
    return is('reads a date that does not exist as the next one')
      ? { kind: 'date', day: new Date(Date.parse(`${given}T00:00:00Z`)).toISOString().slice(0, 10) } : { kind: 'unreadable' };
  }
  const found = MOMENT.exec(given);
  if (!found) return { kind: 'unreadable' };
  const [, day, time, offset] = found;
  if (!offset && !is('reads a time without an offset as UTC')) return { kind: 'unreadable' };
  if (!realDate(day) && !is('reads a date that does not exist as the next one')) return { kind: 'unreadable' };
  const ms = Date.parse(`${day}T${time}${offset ?? 'Z'}`);
  if (Number.isNaN(ms)) return { kind: 'unreadable' };
  return { kind: 'moment', ms, clock: Date.parse(`${day}T${time}Z`) };
}

/** Everything a driver could read from the part as it stands. `expected` only says which texts a case asks about. */
function draw(state: State, expected: Record<string, unknown>, fault?: Sample): Record<string, unknown> {
  const is = (sample: Sample) => fault === sample;
  const a = state.attributes;
  const newest = a.order === 'newest-first' || (a.order === undefined && is('takes newest first when no order is given'));
  const known = a.zone !== undefined && knownZone(a.zone);
  const zone = is("writes the time in the reader's zone") ? state.readerZone
    : known ? a.zone : a.zone !== undefined && is('uses UTC for an unknown zone') ? 'UTC' : state.readerZone;
  const dayZone = is("takes the day in the reader's zone") ? state.readerZone : zone;

  let entries = state.rows.map((row) => {
    let start = timeOf(row, 'at', fault);
    if (start.kind === 'date' && is('moves a date alone into the zone')) {
      start = { kind: 'date', day: inZone(Date.parse(`${start.day}T00:00:00Z`), zone).day };
    }
    let end = timeOf(row, 'until', fault);
    const early = start.kind === 'moment' && end.kind === 'moment' && end.ms < start.ms && !is('takes an early end as it is');
    if (early) end = { kind: 'unreadable' };
    const marked = 'goes-on' in row.attributes;
    const ongoing = marked && (end.kind === 'none' || is('lets ongoing win over an end'));
    if (ongoing) end = { kind: 'none' };
    return { row, start, end, ongoing, against: false };
  });

  const dayOf = (time: Time) => (time.kind === 'date' ? time.day : time.kind === 'moment' ? inZone(time.ms, dayZone).day : undefined);
  const moment = (time: Time) => (time.kind === 'moment' ? time.ms
    : time.kind === 'date' && is('takes a date alone for its midnight') ? Date.parse(`${time.day}T00:00:00Z`) : undefined);

  if (is('drops an entry without a time')) entries = entries.filter((e) => e.start.kind !== 'none');
  if (is('moves an entry without a time to the end')) {
    entries = [...entries.filter((e) => e.start.kind !== 'none'), ...entries.filter((e) => e.start.kind === 'none')];
  }
  if (is('sorts the entries oldest first')) entries = [...entries].sort((x, y) => (moment(x.start) ?? 0) - (moment(y.start) ?? 0));
  if (is('turns the entries round for newest first') && newest) entries = [...entries].reverse();
  if (is('merges two entries at one time')) {
    entries = entries.filter((e, i) => i === 0 || moment(e.start) === undefined || moment(e.start) !== moment(entries[i - 1].start));
  }

  // An entry is against the order when its time goes back behind one that stands before it.
  let reached: number | undefined;
  for (const entry of entries) {
    const ms = moment(entry.start);
    if (ms === undefined) continue;
    entry.against = reached !== undefined && (newest ? ms > reached : ms < reached);
    if (!entry.against) reached = ms;
  }
  const anyAgainst = entries.some((e) => e.against);
  if (is('moves an entry against the order to its time') && anyAgainst) {
    entries = [...entries].sort((x, y) => (newest ? -1 : 1) * ((moment(x.start) ?? 0) - (moment(y.start) ?? 0)));
  }
  const sameTime = entries.some((e, i) => i > 0 && moment(e.start) !== undefined && moment(e.start) === moment(entries[i - 1].start));

  // Days. An entry without a readable time stays under the day before it.
  const own = entries.map((e) => (e.start.kind === 'hidden' && is('keeps the day of a hidden time')
    ? e.row.attributes.at?.slice(0, 10) : dayOf(e.start)));
  const days: (string | undefined)[] = [];
  own.forEach((day, i) => {
    const next = own.slice(i + 1).find((d) => d !== undefined);
    const before = days[i - 1];
    const last = i === 0 && is('puts a first entry without a time under the last day')
      ? [...own].reverse().find((d) => d !== undefined) : undefined;
    days.push(day ?? last ?? (is('puts an entry without a time under the next day') ? next ?? before : before ?? next));
  });
  const distinct = [...new Set(days.filter((d) => d !== undefined))];
  const off = a.days === 'off' && !is('does not know days off');
  const headed = !off && !is('draws no day headings') && distinct.length > (is('draws a heading for one day') ? 0 : 1);
  const groups: { day?: string; ids: string[] }[] = [];
  entries.forEach((e, i) => {
    const last = groups[groups.length - 1];
    if (last && (!headed || last.day === days[i])) last.ids.push(e.row.id);
    else groups.push({ day: headed ? days[i] : undefined, ids: [e.row.id] });
  });
  const level = is('ignores the heading level') ? 3
    : a['heading-level'] === undefined ? (is('uses heading level 2 by default') ? 2 : 3) : Number(a['heading-level']);
  const headings = headed ? groups.map((g) => ({ day: g.day, level })) : [];

  // Gaps.
  const givenOver = is('keeps the gap-over that it first read') ? state.first['gap-over'] : a['gap-over'];
  const number = givenOver === undefined || givenOver.trim() === '' ? undefined : Number(givenOver);
  const unreadableOver = number !== undefined && !(Number.isFinite(number) && number >= 0);
  const over = unreadableOver ? (is('takes an unreadable gap-over for none at all') ? 0 : undefined)
    : number ?? (is('says gaps without gap-over') ? 3600 : undefined);
  const gaps: { before: string; seconds: number | string }[] = [];
  const inTime = newest ? [...entries].reverse() : entries;
  if (over !== undefined && !(newest && is('says no gap newest first'))) {
    for (let i = 1; i < inTime.length; i += 1) {
      const later = inTime[i];
      let j = i - 1;
      if (is('measures across an entry without a time')) while (j > 0 && moment(inTime[j].start) === undefined) j -= 1;
      const earlier = inTime[j];
      const hiddenAt = (e: (typeof entries)[number]) => (e.start.kind === 'hidden' && is('measures a gap from a hidden time')
        ? Date.parse(e.row.attributes.at) : undefined);
      const to = moment(later.start) ?? hiddenAt(later);
      const from = moment(earlier.start) ?? hiddenAt(earlier);
      if (to === undefined || from === undefined) continue;
      if ((later.against || earlier.against) && !is('says a gap beside an entry against the order')) continue;
      const noEnd = earlier.end.kind === 'hidden'
        || (earlier.end.kind === 'unreadable' && !is('says a gap after an end that it cannot read'));
      if (noEnd && !is('measures from the start of the earlier')) continue;
      const before = inTime.slice(0, i);
      const mayStillLast = (e: (typeof entries)[number]) => e.end.kind === 'date' && (e === earlier
        || is('says no gap any more after an end that is a date alone')
        || (dayOf(earlier.start)! <= e.end.day && !is('forgets an end that is a date alone after the next entry')));
      if (before.some(mayStillLast) && !is('measures from the start of an entry whose end is a date alone')
        && !is('measures from the start of the earlier')) continue;
      if (before.some((e) => e.ongoing) && !is('says gaps after an ongoing entry')) continue;
      const endOf = (e: (typeof entries)[number]) => (moment(e.start) === undefined && is('forgets the end of an entry without a start')
        ? undefined : moment(e.end) ?? moment(e.start));
      let end = Math.max(...before.map(endOf).filter((ms): ms is number => ms !== undefined), from);
      if (is('measures from the end of the entry just before')) end = endOf(earlier) ?? from;
      if (is('measures from the start of the earlier')) end = from;
      const seconds = Math.floor((to - end) / 1000);
      const said = is('says a stretch of exactly gap-over') ? seconds >= over
        : is('wants a stretch a minute longer than gap-over') ? seconds > over + 60 : seconds > over;
      if (!said || seconds <= 0) continue;
      const next = newest && !is('puts the gap before the newer entry') ? earlier : later;
      if (is('says no gap over a change of day') && dayOf(later.start) !== dayOf(earlier.start)) continue;
      gaps.push({ before: next.row.id, seconds });
    }
  }
  const position = entries.map((e) => e.row.id);
  gaps.sort((x, y) => position.indexOf(x.before) - position.indexOf(y.before));

  // Cut.
  const cut = (name: 'before' | 'after') => {
    const given = is('keeps the count of a cut that the page has changed') ? state.first[name] : a[name];
    if (given === undefined || is('says nothing of entries left out')) return undefined;
    const count = /^\d+$/.test(given) ? Number(given) : is('says none for a count it cannot read') ? 0 : 'unknown';
    const end = (name === 'before') !== is('swaps the two ends') ? 'older' : 'newer';
    const top = newest && !is('puts the older end above when newest comes first') ? name === 'after' : name === 'before';
    return { place: top ? 'above' : 'below', end, count };
  };
  const cuts = [cut('before'), cut('after')].filter((c) => c !== undefined)
    .sort((x, y) => (x.place === y.place ? 0 : x.place === 'above' ? -1 : 1));
  if (is('says a stretch where entries are left out') && cut('before') && over !== undefined && entries.length) {
    gaps.push({ before: entries[0].row.id, seconds: 'unknown' });
  }

  // A text of the page that a faulty part reads as markup loses its signs and becomes elements.
  const made: string[] = [];
  const drawnText = (text: string, sample: Sample) => {
    if (!is(sample) || !text.includes('<')) return text;
    made.push(text);
    return text.split('<').map((part, i) => (i ? part.slice(part.indexOf('>') + 1) : part)).join('');
  };

  // What each entry says.
  const narrow = state.width <= 320;
  const warnsOrder = anyAgainst && !is('does not warn about an entry against the order');
  const warned = is('warns about every part')
    || (state.added && is('warns about entries added later'))
    || (!a.label && !is('does not warn without a label'))
    || warnsOrder
    || (unreadableOver && !is('does not warn about an unreadable gap-over'))
    || (sameTime && is('warns about two entries at one time'));

  const when: Record<string, string> = {};
  const machine: Record<string, string> = {};
  const took: Record<string, number> = {};
  const ends: Record<string, string> = {};
  const who: Record<string, string> = {};
  const states: Record<string, string> = {};
  const tonesMarked: Record<string, string> = {};
  const toneSaid: Record<string, string> = {};
  const looksToned: string[] = [];
  const goesOn: string[] = [];
  const timeFirst: string[] = [];
  const whoBeforeTitle: string[] = [];
  const saysRefused: string[] = [];
  const hiddenTitles: string[] = [];
  const tabStops: string[] = [];
  const attributesWritten: string[] = [];
  const lines: string[] = [];
  let previousName: string | undefined;

  for (const entry of entries) {
    const { row, start, end } = entry;
    const at = row.attributes;
    const id = row.id;

    let words: string;
    if (start.kind === 'moment') {
      const local = inZone(start.ms, zone);
      const shown = is('writes the time as it was given')
        ? { day: at.at.slice(0, 10), time: at.at.slice(11, 16) } : local;
      words = headed
        ? (is('repeats the date under a heading') ? `${shown.day} ${shown.time}` : shown.time)
        : (is('writes no date without a heading') ? shown.time : `${shown.day} ${shown.time}`);
      if (!is('gives machines no time')) {
        machine[id] = is('gives machines the words that are seen')
          ? `${local.day}T${local.time}` : `${new Date(start.ms).toISOString().slice(0, 16)}Z`;
      }
    } else if (start.kind === 'date') {
      words = headed && !is('repeats the date under a heading') ? '' : start.day;
      if (is('writes midnight after a date alone')) words = `${words} 00:00`.trim();
      if (!is('gives machines no time')) machine[id] = start.day;
    } else {
      words = start.kind;
      if (start.kind === 'none' && is('leaves the place of a missing time blank')) words = '';
      if (start.kind === 'unknown' && is('calls an unknown time no value')) words = 'none';
      if (start.kind === 'unreadable' && is('calls an unreadable time missing')) words = 'none';
      if (start.kind === 'hidden' && is('keeps a hidden time for machines')) {
        machine[id] = `${new Date(Date.parse(at.at)).toISOString().slice(0, 16)}Z`;
      }
      if (start.kind === 'hidden' && is('keeps a hidden time in an attribute')) attributesWritten.push(at.at);
    }
    when[id] = words;

    const startMs = start.kind === 'moment' ? start.ms
      : start.kind === 'hidden' && is('says the length beside a hidden time') ? Date.parse(at.at) : undefined;
    if (startMs !== undefined && end.kind === 'moment' && !is('says no length')) {
      const clock = is('takes the clock times for the length') && start.kind === 'moment';
      took[id] = Math.floor((clock ? end.clock - start.clock : end.ms - startMs) / 1000);
    }
    if (entry.ongoing && is('counts an ongoing entry along') && startMs !== undefined && state.waited > 0) took[id] = state.waited;
    if (end.kind === 'hidden' && !is('drops a hidden end without a word')) ends[id] = 'hidden';
    if (end.kind === 'unreadable' && !is('drops an unreadable end without a word')) ends[id] = 'unreadable';
    if ((entry.ongoing && !is('does not say that it goes on'))
      || (end.kind === 'moment' && is('says that an ended entry goes on'))) goesOn.push(id);
    if (end.kind === 'unreadable' && is('gives a length up to an end it cannot read')) took[id] = 0;
    if (hides(row.properties.absence?.until, fault) && is('writes the time of a hidden end')) {
      attributesWritten.push(at.until.slice(11, 16));
    }

    let name: string | undefined = at.who;
    if (name !== undefined && is('leaves out who')) name = undefined;
    if (name !== undefined && hides(row.properties.absence?.who, fault) && !is('shows a hidden name')) {
      name = is('drops a hidden who without a word') ? undefined : 'hidden';
    }
    if (name !== undefined && is('says a name once for entries after each other') && name === previousName) name = undefined;
    previousName = at.who;
    if (name !== undefined) {
      name = drawnText(name, "reads a row's name as markup");
      who[id] = name;
      if (!is('says who after the title')) whoBeforeTitle.push(id);
    }

    const hiddenTitle = hides(row.properties.absence, fault) && !is('shows a hidden title');
    if (hiddenTitle && !is('leaves a hidden title blank')) hiddenTitles.push(id);
    const refused = row.properties.link === false && !is('links a refused link');
    const title = hiddenTitle || (refused && is('drops the words of a refused link')) ? ''
      : drawnText(at.title, 'reads a title as markup');
    if (hiddenTitle && is('keeps a hidden title in an attribute')) attributesWritten.push(at.title);
    const note = is('drops the note') ? '' : at.note ?? '';
    const notes = is('drops the extra note lines') ? [] : row.properties.notes ?? [];
    // A hidden title takes the tone with it (RV-2), unless a state word of the page says the state (RL-4).
    const given = ['neutral', 'info', 'success', 'warning', 'error'].includes(at.tone ?? '') ? at.tone : undefined;
    const titleHidden = hides(row.properties.absence, fault);
    const stateGiven = Boolean(at.state) && !is('drops the tone of a state word beside a hidden title');
    let tone = titleHidden && !stateGiven && !is('keeps the tone of an entry with a hidden title') ? undefined : given;
    if (!titleHidden && !at.title && is('drops the tone of an entry with a missing title')) tone = undefined;
    const under = titleHidden && tone === undefined ? given : undefined;
    const said = at.state ? undefined : tone ?? (is('says the tone of a hidden title to assistive technology') ? under : undefined);
    if (tone !== undefined) tonesMarked[id] = tone;
    if (said !== undefined) toneSaid[id] = said;
    if (tone !== undefined || (under !== undefined && is('draws the shape of the tone of an entry with a hidden title'))) {
      looksToned.push(id);
    }
    attributesWritten.push(...[tone, said, is('keeps the tone of a hidden title in a tooltip') ? under : undefined]
      .filter((one): one is string => one !== undefined));

    let stateWord = is('leaves out the state word') ? '' : at.state ?? '';
    if (stateWord && at.tone && is('says the state by colour alone')) stateWord = '';
    if (stateWord) states[id] = stateWord;
    if (refused && !is('drops a refused link without a word')) saysRefused.push(id);
    const linkedTitle = at.href !== undefined && !refused && !is('drops the link of the title')
      && (!hiddenTitle || is('keeps the link of a hidden title'));
    if (linkedTitle) {
      tabStops.push(hiddenTitle ? 'hidden' : title);
      attributesWritten.push(at.href!);
    }
    const action = is('drops the action') ? '' : at.action ?? '';
    // The action is named after what the row says as its title: for a hidden one, that it is hidden.
    const actedOn = hiddenTitle && !is("says a hidden title in the action's name") ? 'hidden' : at.title;
    if (action) tabStops.push(`${action}: ${actedOn}`);

    const after = is('puts the time after the title');
    if (!after) timeFirst.push(id);
    const gapWords = gaps.some((g) => g.before === id) ? 'gap' : '';
    lines.push([
      gapWords, after ? '' : words, is('says who after the title') ? '' : name ?? '', title, after ? words : '',
      is('says who after the title') ? name ?? '' : '', note, ...notes, stateWord, action,
    ].filter(Boolean).join(' '));
  }

  // The words that are seen, the names and the attributes that the part wrote.
  const headingWords = headings.map((h) => `${h.day}`);
  const everything = [...lines, ...headingWords, ...attributesWritten, ...Object.values(machine), ...tabStops].join(' ');
  const seen = lines.join(' ');
  const list = (key: string) => (expected[key] as string[] | undefined) ?? [];
  const found: string[] = [];
  let from = 0;
  for (const part of list('textInOrder')) {
    const index = seen.indexOf(part, from);
    if (index < 0) break;
    found.push(part);
    from = index + part.length;
  }

  const ids = groups.map((g) => [...g.ids]);
  if (is('says the gap as an entry of its own')) {
    for (const gap of gaps) {
      const group = ids.find((one) => one.includes(gap.before));
      group?.splice(group.indexOf(gap.before), 0, 'other');
    }
  }
  if (is('counts the words about a cut as an entry')) {
    for (const c of cuts) {
      if (!ids.length) continue;
      if (c.place === 'above') ids[0].unshift('other');
      else ids[ids.length - 1].push('other');
    }
  }
  const oneList = is('draws one list under the headings') && headed;
  const drawn = !entries.length ? (is('keeps an empty list when there is no entry') ? [[]] : []) : oneList ? [ids.flat()] : ids;
  const lists = is('draws no list') ? [] : drawn;
  const label = is('gives the list no name') ? '' : drawnText(a.label ?? '', 'reads the label as markup');
  const listNames = lists.map((_, i) => (headed && !is('names each day list by the label') && !oneList ? groups[i].day : label));

  let emptySaid: string | null = null;
  if ((!entries.length && !is('says nothing when there is no entry')) || (entries.length && is('says empty beside entries'))) {
    emptySaid = a.empty !== undefined && !is('ignores the words for empty')
      ? drawnText(a.empty, 'reads the words for empty as markup') : 'own';
  }

  const unknownZone = a.zone !== undefined && !known && !is('does not say that the zone is unknown');
  const gapIds = gaps.map((g) => g.before);
  return {
    lists,
    listNames,
    ordered: !is('draws a list that is not ordered'),
    groupName: headed && !is('gives the group of lists no name') ? label : null,
    headings,
    when,
    machine,
    took,
    ends,
    goesOn,
    timeFirst,
    zoneSaid: { unknown: unknownZone, readers: unknownZone && zone === state.readerZone },
    nowhere: list('nowhere').filter((part) => !everything.includes(part)),
    gaps,
    gapsToldFirst: is('says the gap after the entry') ? [] : gapIds,
    gapsBetween: is('draws the gap below the time of its entry') || is('says the gap after the entry') ? [] : gapIds,
    cuts,
    who,
    whoBeforeTitle,
    states,
    tonesMarked,
    toneSaid,
    looksToned,
    textInOrder: found,
    text: list('text').filter((part) => seen.includes(part)),
    noText: list('noText').filter((part) => !seen.includes(part)),
    tabStops,
    saysRefused,
    hiddenTitles,
    warned,
    emptySaid,
    noElement: list('noElement').filter((tag) => !made.some((text) => text.includes(`<${tag}>`))),
    focused: state.focused,
    entryFocused: state.entryFocused,
    placeKept: state.placeKept,
    announced: state.announced,
    pieces: {
      day: is('names nothing day') ? 0 : headings.length,
      gap: is('names nothing gap') ? 0 : gaps.length,
      time: is('names nothing time') ? 0 : entries.length,
    },
    timeAbove: narrow && !is('keeps the time beside the line on a narrow window') ? entries.map((e) => e.row.id) : [],
    sideScroll: narrow && is('needs sideways scrolling'),
    cutOff: narrow && is('cuts off a long word'),
  };
}

export function runVector(vector: ConformanceVector, fault?: Sample): Record<string, unknown> {
  const is = (sample: Sample) => fault === sample;
  const [first, ...later] = structuredClone(vector.steps) as unknown as Step[];
  const expected = vector.expect as Record<string, unknown>;
  const attributes = first.attributes as Record<string, string>;
  const state: State = {
    attributes: { ...attributes }, rows: first.rows ?? [], first: { ...attributes }, width: first.width ?? 800,
    readerZone: first.readerZone ?? 'UTC', waited: 0, focused: null, entryFocused: null, added: false, placeKept: true, announced: [],
  };
  const readings: Record<string, unknown>[] = [];
  let changed = false;

  for (const step of later) {
    if (step.do === 'read') {
      const now = draw(state, expected, fault);
      readings.push(Object.fromEntries((step.of ?? []).map((key) => [key, now[key]])));
    }
    if (step.do === 'set') {
      for (const [name, value] of Object.entries(step.attributes ?? {})) {
        if (value === null) delete state.attributes[name];
        else state.attributes[name] = value;
      }
      for (const one of step.rows ?? []) {
        const row = state.rows.find((r) => r.id === one.id);
        const hidden = hides((one.properties as Row['properties']).absence?.at, fault);
        if (row && !(hidden && is('hides a time only at the next redraw'))) Object.assign(row.properties, one.properties);
      }
    }
    if (step.do === 'wait') {
      const before = draw(state, expected, fault);
      state.waited += step.seconds ?? 0;
      const after = draw(state, expected, fault);
      changed = changed || JSON.stringify(before) !== JSON.stringify(after);
    }
    if (step.do === 'focus') { state.focused = step.row ?? null; state.entryFocused = null; }
    if (step.do === 'add' && !is('does not draw entries added later')) {
      const rows = step.rows ?? [];
      const given = is('turns the entries added at once round') ? [...rows].reverse() : rows;
      state.rows = step.at === 'start' && !is('draws entries added later after those shown')
        ? [...given, ...state.rows] : [...state.rows, ...given];
      state.added = true;
      // What the page sets on the story, and where it moves the focus, in the same turn.
      for (const [name, value] of Object.entries(step.attributes ?? {})) {
        if (value === null) delete state.attributes[name];
        else state.attributes[name] = value;
      }
      if (step.focus) { state.entryFocused = step.focus; state.focused = null; }
      if (is('draws anew and loses the focus')) { state.focused = null; state.entryFocused = null; }
      // Entries added above the one that is read move it; a part that jumps to what is new moves it from either end.
      if (is('lets the page move under the reader')) state.placeKept = false;
      if (is('announces new entries')) state.announced = rows.map((r) => r.id);
    }
  }
  return { ...draw(state, expected, fault), readings, changed: changed || (is('counts an ongoing entry along') && state.waited > 0) };
}
