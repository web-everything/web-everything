/**
 * A logic model of Record Plan. It draws nothing: it works out, from the inputs of a case, what a right part would let
 * a driver observe, or what a part with one named fault would. It proves no driver.
 */
import type { ConformanceVector } from '../schema.js';
import { hides, type Absence } from './absence.js';

/** The faulty samples, by the words of their line in the harness contract. */
export const samples = [
  'draws the figure without a role', 'gives the figure no name', 'writes a word for a name not given',
  'shows a name that was to be hidden',
  'writes the steps as two lists', 'puts the steps in order of their start', 'leaves the second text out',
  'says nothing when empty', 'drops the counts when there is no step',
  'says no work where none was given', 'reads a label as markup', 'keeps steps outside the window', 'says nothing of steps it left out',
  'shows only the count of the host', 'says only the first count',
  'draws each step on its own scale', 'takes the window from the planned times only', 'stretches the window to now',
  'draws every day as 24 hours', 'writes a mark for every day however narrow', 'writes no marks on the scale',
  'swaps the bounds of a backwards window', 'hides the list when the window cannot be used', 'ignores a bound it cannot read',
  'writes times in UTC when no zone is given', 'says nothing of a zone name it does not know',
  'does not say whose zone the times are in', 'draws bars in a zone it does not know', 'counts steps outside a window it cannot use',
  'draws the work share as waiting', 'hatches the waiting', 'leaves waiting out of the words', 'keys the work without the waiting',
  'never says that hours are not shown', 'says a step that only waits has no work said', 'cuts work to the length of the step',
  'reads minutes above 59 as unreadable', 'reads any length it is given', 'says nothing to the developer',
  'leaves out where the hours come from', 'says estimated for every source', 'shows an unknown source word',
  'says what a step waits for only with work', 'splits a narrow bar', 'draws a short bar too thin to see',
  'writes the keys of what a step needs', 'names a need twice', 'says the name of a hidden step', 'calls every missing name hidden',
  'drops a need that is not in the list', 'takes the first of two steps with one key', 'matches needs by name without keys',
  'warns for every step without keys', 'follows no circle', 'says nothing of a dropped need', 'measures a need against the real end',
  'says a step starts early when it starts just at the end', 'says nothing of an early start',
  'reads the clock for now', 'draws now at the edge when outside', 'says nothing when now is outside',
  'says now inside the window in words only', 'announces a moved now', 'keeps the old now', 'ignores a value it cannot read',
  'says the difference the wrong way round', 'says nothing of an end on time', 'says every real time as running',
  'draws the real bar beside the planned one', 'draws no real bar', 'runs a real bar to the planned end',
  'says nothing of running past the end', 'draws a running bar without now', 'draws a bar for a real end alone',
  'shows an unreadable real time as not given', 'calls a step without a plan late', 'says nothing of a step not planned',
  'drops the real bar of an unreadable plan', 'takes a missing planned end as running', 'draws a plan that ends before it starts',
  'says nothing when no time is known', 'says one round', 'rounds a count of rounds', 'says a moved end that did not move',
  'counts lateness from the first end', 'draws the first end', 'says nothing of a moved end', 'says a dropped step is late',
  'drops the planned bar of a dropped step', 'counts a dropped end as the end of the plan', 'runs a dropped step on',
  'counts only planned ends', 'rounds room to the nearest day', 'says nothing of no room', 'shows lateness by colour alone',
  'draws room as waiting', 'puts each mark on the first step only', 'writes the word at every step', 'draws no room',
  'says nothing of a dropped step', 'leaves the tone word out', 'hides the words from assistive technology',
  'says nothing of an earliest in the wrong order', 'leaves the earliest out of the words',
  'tells a dropped bar by colour alone', 'tells the real bar by colour alone', 'fills the bar with the tone', 'shows a tone by colour alone',
  'marks an unknown tone word', 'scrolls sideways when narrow', 'cuts words short when narrow', 'puts the name beside the bar',
  'draws the words beside the bar', 'grows a bar past the end of the window',
  'reads the drawing to assistive technology', 'takes the tab key to every step', 'leads away without showing where',
  'links the value instead of the name', 'links a script address', 'links an address with a user name',
  'links an address with a password alone', 'drops a refused link without a word', 'keeps a hidden name in a tooltip',
  'links the address of a hidden name', 'keeps the tone of a hidden name', 'hides only where the reason is the word hidden',
  'gives the bars no name for styling', 'uses a name of its own without x-', 'marks the missing reason on the words only',
  'writes the key on the step', 'finds steps by their place', 'gives the focus to the step now at that place',
  'gives the part that takes the focus no name', 'draws after each change',
] as const;
export type Sample = (typeof samples)[number];

type Props = Record<string, unknown[] | undefined>;
type Input = {
  do: string; width: number; readerZone?: string; deviceNow?: string; record?: number; of?: string[];
  attributes?: Record<string, string>; properties?: Record<string, unknown[]>;
};

const PAGE = new URL('https://app.example/list');
const TONES = ['neutral', 'info', 'success', 'warning', 'error'];
const SOURCES = ['estimated', 'measured', 'earlier'];
const TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
const MINUTE = 60000;
const DAY = 1440 * MINUTE;

const length = (value: unknown, fault?: Sample): number | null => {
  if (typeof value !== 'string') return null;
  const found = /^PT(?:(\d+)H)?(?:(\d+)M)?$/.exec(value);
  if (!found || value === 'PT') return fault === 'reads any length it is given' ? 1440 : null;
  if (fault === 'reads minutes above 59 as unreadable' && Number(found[2] ?? 0) > 59) return null;
  return Number(found[1] ?? 0) * 60 + Number(found[2] ?? 0);
};

/** What one drawing of the part lets a driver observe. */
function draw(step: Input, attributes: Record<string, string>, p: Props, fault?: Sample): Record<string, unknown> {
  const is = (sample: Sample) => fault === sample;
  const readerZone = step.readerZone ?? 'UTC';
  let warnings = 0;
  const warn = () => { if (!is('says nothing to the developer')) warnings += 1; };

  let zone = attributes.zone ?? (is('writes times in UTC when no zone is given') ? 'UTC' : readerZone);
  let zoneKnown = true;
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone });
  } catch {
    zoneKnown = false;
    zone = readerZone;
  }
  const format = new Intl.DateTimeFormat('en-CA', {
    timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });
  const write = (moment: number) => {
    const parts = Object.fromEntries(format.formatToParts(new Date(moment)).map((part) => [part.type, part.value]));
    return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
  };
  const parse = (value: unknown): number | null => (typeof value === 'string' && TIME.test(value) ? Date.parse(value) : null);
  const given = (value: unknown) => value !== null && value !== undefined && value !== '';

  // The three values of the whole plan that are not bounds.
  const unreadableDays: string[] = [];
  const whole = (name: string): number | null => {
    const raw = attributes[name];
    if (raw === undefined) return null;
    const moment = parse(raw);
    if (moment === null && !is('ignores a value it cannot read')) unreadableDays.push(name);
    return moment;
  };
  let now = whole('now');
  if (now === null && is('reads the clock for now') && step.deviceNow) now = parse(step.deviceNow);
  const earliest = whole('earliest');
  const latest = whole('latest');

  const count = Math.max(0, ...['labels', 'starts', 'ends', 'realStarts', 'realEnds'].map((name) => p[name]?.length ?? 0));
  const read = Array.from({ length: count }, (_, place) => {
    const of = (name: string): unknown => p[name]?.[place] ?? null;
    let start = parse(of('starts'));
    let end = parse(of('ends'));
    const startSaid = start !== null ? write(start) : given(of('starts')) ? 'unreadable' : 'missing';
    const endSaid = end !== null ? write(end) : given(of('ends')) ? 'unreadable' : 'missing';
    let times: (string | null)[] = [startSaid, endSaid];
    if (start !== null && end !== null && end < start && !is('draws a plan that ends before it starts')) {
      times = ['unreadable', 'unreadable'];
      start = null;
      end = null;
    }
    const realStart = parse(of('realStarts'));
    const realEnd = parse(of('realEnds'));
    const realWord = (name: string, moment: number | null) => (moment !== null ? write(moment)
      : given(of(name)) && !is('shows an unreadable real time as not given') ? 'unreadable' : null);
    const realSaid = [realWord('realStarts', realStart), realWord('realEnds', realEnd)];
    const noPlan = !given(of('starts')) && !given(of('ends'));
    const hasReal = given(of('realStarts')) || given(of('realEnds'));
    let state: string | null = null;
    if (noPlan) {
      state = hasReal ? 'not planned' : 'no time';
      times = [null, null];
      if (state === 'not planned' && is('says nothing of a step not planned')) state = null;
      if (state === 'no time' && is('says nothing when no time is known')) state = null;
    }
    const dropped = of('dropped') === true;
    const rawRounds = of('rounds');
    let rounds: number | null = null;
    if (rawRounds !== null) {
      if (typeof rawRounds === 'number' && Number.isInteger(rawRounds) && rawRounds >= 1) rounds = rawRounds;
      else if (is('rounds a count of rounds')) rounds = Math.round(rawRounds as number);
      else warn();
    }
    if (rounds === 1 && !is('says one round')) rounds = null;
    const firstEnd = parse(of('firstEnds'));
    if (of('firstEnds') !== null && firstEnd === null) warn();
    const rawWork = of('works');
    const work = length(rawWork, fault);
    if (rawWork !== null && work === null) warn();
    return { place, of, start, end, realStart, realEnd, times, realSaid, state, dropped, rounds, firstEnd, work };
  });
  type Row = (typeof read)[number];

  // The window.
  const givenFrom = attributes.from === undefined ? undefined : parse(attributes.from);
  const givenTo = attributes.to === undefined ? undefined : parse(attributes.to);
  const boundFault = (givenFrom === null || givenTo === null) && !is('ignores a bound it cannot read');
  const moments = read.flatMap((r) => (is('takes the window from the planned times only')
    ? [r.start, r.end] : [r.start, r.end, r.realStart, r.realEnd]))
    .concat(is('takes the window from the planned times only') ? [] : [earliest, latest])
    .concat(is('stretches the window to now') ? [now] : [])
    .filter((m): m is number => m !== null);
  let from = givenFrom ?? (moments.length ? Math.min(...moments) : null);
  let to = givenTo ?? (moments.length ? Math.max(...moments) : null);
  if (from !== null && to !== null && to < from && is('swaps the bounds of a backwards window')) [from, to] = [to, from];
  const backwards = from !== null && to !== null && to <= from;
  const usable = !boundFault && !backwards && from !== null && to !== null;
  const drawing = usable && (zoneKnown || is('draws bars in a zone it does not know'));
  const span = usable ? to! - from! : 1;
  const share = (moment: number) => (moment - from!) / span;
  const clip = (value: number) => Math.round(Math.min(Math.max(value, 0), 1) * 100) / 100;

  let ownOutside = 0;
  let shown = read.filter((r) => {
    if (!(usable || (is('counts steps outside a window it cannot use') && from !== null && to !== null))) return true;
    const all = [r.start, r.end, r.realStart, r.realEnd].filter((m): m is number => m !== null);
    const running = r.realStart !== null && r.realEnd === null && !r.dropped;
    if (!all.length) return true;
    const outside = (!running && Math.max(...all) <= from!) || Math.min(...all) >= to!;
    if (outside && !is('keeps steps outside the window')) { ownOutside += 1; return false; }
    return true;
  });
  if (is('puts the steps in order of their start')) shown = [...shown].sort((a, b) => (a.start ?? 0) - (b.start ?? 0));
  const listShown = !(is('hides the list when the window cannot be used') && (backwards || boundFault));
  if (!listShown) shown = [];

  // Names, links and tones.
  const named = read.map((r) => {
    const raw = r.of('absences') as Absence | null;
    const hidden = hides(raw ?? undefined, is('hides only where the reason is the word hidden'));
    const label = r.of('labels');
    const empty = !given(label);
    let missing: string | null = null;
    if (hidden) missing = 'hidden';
    else if (empty) missing = (raw as { reason?: string } | null)?.reason === 'unknown' ? 'unknown' : 'none';
    else if (typeof label !== 'string') missing = 'unreadable';
    return { missing, name: missing ? null : (label as string) };
  });

  const linked = shown.map((r) => {
    const link = r.of('links');
    const { name, missing } = named[r.place]!;
    const open = name !== null || (missing === 'hidden' && is('links the address of a hidden name'));
    let target: string | null = null;
    let origin: string | null = null;
    let refused = false;
    if (open && given(link)) {
      if (link === false) refused = true;
      else {
        const url = new URL(link as string, PAGE);
        const web = url.protocol === 'https:' || url.protocol === 'http:';
        const user = url.username !== '';
        const password = url.password !== '';
        const allowed = (web || is('links a script address')) && (!user || is('links an address with a user name'))
          && (!password || is('links an address with a password alone') || (user && is('links an address with a user name')));
        if (allowed) {
          target = url.href;
          if (url.origin !== PAGE.origin && url.origin !== 'null' && !is('leads away without showing where')) origin = url.origin;
        } else refused = true;
      }
    }
    if (is('drops a refused link without a word')) refused = false;
    return { target, origin, refused };
  });

  const toneOf = (r: Row): string | null => {
    const tone = r.of('tones') as string | null;
    if (tone === null || (!TONES.includes(tone) && !is('marks an unknown tone word'))) return null;
    return named[r.place]!.missing === 'hidden' && !is('keeps the tone of a hidden name') ? null : tone;
  };

  // What each step needs.
  const keys = p.keys;
  let toldNoKeys = false;
  const meant = (key: unknown): Row | null => {
    const found = read.filter((r) => r.of('keys') === key);
    if (found.length === 1 || (found.length > 1 && is('takes the first of two steps with one key'))) return found[0]!;
    return null;
  };
  const needs = read.map((r): (Row | null)[] => {
    const entry = r.of('needs');
    if (!Array.isArray(entry)) return [];
    const list = is('names a need twice') ? entry : [...new Set(entry)];
    if (!keys) {
      if (!toldNoKeys || is('warns for every step without keys')) warn();
      toldNoKeys = true;
      if (is('matches needs by name without keys')) return list.map((key) => read[key === 'a' ? 0 : 1] ?? null);
      return list.map(() => null);
    }
    return list.map((key) => {
      const found = meant(key);
      if (!found) warn();
      return found;
    }).filter((found) => found !== null || !is('drops a need that is not in the list'));
  });
  const reaches = (start: number, at: number, seen: Set<number>): boolean => needs[at]!.some((n) => {
    if (!n) return false;
    if (n.place === start) return true;
    if (seen.has(n.place)) return false;
    seen.add(n.place);
    return reaches(start, n.place, seen);
  });
  if (!is('follows no circle') && read.some((r) => reaches(r.place, r.place, new Set()))) warn();

  const needName = (r: Row): string => {
    const { name, missing } = named[r.place]!;
    if (name !== null) return name;
    if (missing === 'hidden' && is('says the name of a hidden step')) return r.of('labels') as string;
    return is('calls every missing name hidden') ? 'hidden' : missing!;
  };
  const needsSaid = shown.map((r) => needs[r.place]!.map((n, i) => {
    if (is('writes the keys of what a step needs')) return String((r.of('needs') as unknown[])[i]);
    return n ? needName(n) : 'not shown';
  }));
  const droppedNeeds = shown.map((r) => needs[r.place]!.flatMap((n) => (
    n?.dropped && !is('says nothing of a dropped need') ? [needName(n)] : [])));
  const earlyNeeds = shown.map((r) => needs[r.place]!.flatMap((n) => {
    if (!n || n.dropped || r.start === null || is('says nothing of an early start')) return [];
    const end = is('measures a need against the real end') ? n.realEnd ?? n.end : n.end;
    if (end === null) return [];
    const early = (end - r.start) / MINUTE;
    return early > 0 || (early === 0 && is('says a step starts early when it starts just at the end')) ? [[needName(n), early]] : [];
  }));

  // Work and waiting.
  const planLength = (r: Row) => (r.start !== null && r.end !== null ? (r.end - r.start) / MINUTE : null);
  const workSaid = shown.map((r) => {
    if (r.work === null) return is('says no work where none was given') ? [0, 0] : null;
    if (r.work === 0 && is('says a step that only waits has no work said')) return null;
    const long = planLength(r);
    const work = is('cuts work to the length of the step') && long !== null ? Math.min(r.work, long) : r.work;
    return [work, long === null || is('leaves waiting out of the words') ? 0 : Math.max(long - r.work, 0)];
  });
  const sourceSaid = shown.map((r) => {
    const source = r.of('workFrom') as string | null;
    if (source === null || r.work === null) return null;
    if (!SOURCES.includes(source)) warn();
    if (is('leaves out where the hours come from')) return null;
    if (is('says estimated for every source')) return 'estimated';
    return SOURCES.includes(source) || is('shows an unknown source word') ? source : null;
  });
  const waitsForSaid = shown.map((r) => (r.work === null && is('says what a step waits for only with work')
    ? null : (r.of('waitsFor') as string | null)));

  // Bars.
  const bars = drawing ? shown : [];
  const widthOf = (a: number, b: number) => (clip(share(b)) - clip(share(a))) * step.width;
  const planBars = bars.flatMap((r) => {
    if (r.start === null) return [];
    const end = r.end ?? (is('takes a missing planned end as running') ? to! : null);
    if (end === null || (r.dropped && is('drops the planned bar of a dropped step'))) return [];
    let a = share(r.start);
    let b = share(end);
    if (is('draws each step on its own scale')) [a, b] = [0, 1];
    if (is('draws every day as 24 hours')) {
      const days = Math.round(span / DAY);
      [a, b] = [Math.round((r.start - from!) / DAY) / days, Math.round((end - from!) / DAY) / days];
      if (Math.abs(a - share(r.start)) < 0.02) [a, b] = [share(r.start), share(end)];
    }
    const first = is('draws the first end') && r.firstEnd !== null ? [[r.place, clip(a), clip(share(r.firstEnd))]] : [];
    return [[r.place, clip(a), clip(b)], ...first];
  });
  const waiting = bars.flatMap((r) => {
    const long = planLength(r);
    if (r.work === null || long === null || long <= 0) return [];
    if (widthOf(r.start!, r.end!) < 12 && !is('splits a narrow bar')) return [];
    let part = Math.max(long - r.work, 0) / long;
    if (is('draws the work share as waiting')) part = Math.min(r.work, long) / long;
    return part > 0 ? [[r.place, Math.round(part * 100) / 100]] : [];
  });
  const realBars = bars.flatMap((r) => {
    if (is('draws no real bar')) return [];
    if (is('drops the real bar of an unreadable plan') && r.start === null && r.state === null) return [];
    if (r.realStart === null) {
      return r.realEnd !== null && is('draws a bar for a real end alone') && r.start !== null
        ? [[r.place, clip(share(r.start)), clip(share(r.realEnd))]] : [];
    }
    let end = r.realEnd;
    if (end === null) {
      if (r.dropped && !is('runs a dropped step on')) return [];
      end = now;
      if (is('runs a real bar to the planned end') && now !== null) end = r.end;
      if (end === null && is('draws a running bar without now')) end = to;
    }
    return end === null || end < r.realStart ? [] : [[r.place, clip(share(r.realStart)), clip(share(end))]];
  });

  // Real times, rounds, moved ends.
  const planned = (r: Row) => (is('counts lateness from the first end') ? r.firstEnd ?? r.end : r.end);
  const lateDropped = (r: Row) => r.dropped && !is('says a dropped step is late') && !is('runs a dropped step on');
  const endDiff = shown.map((r) => {
    if (r.realEnd === null || lateDropped(r)) return null;
    const end = planned(r) ?? (r.state === 'not planned' && is('calls a step without a plan late') ? r.realStart : null);
    if (end === null) return null;
    const diff = (r.realEnd - end) / MINUTE;
    if (diff === 0 && is('says nothing of an end on time')) return null;
    return is('says the difference the wrong way round') ? 0 - diff : diff;
  });
  const runningSaid = shown.map((r) => {
    const isRunning = r.realStart !== null && (r.realEnd === null || is('says every real time as running'));
    if (!isRunning || (r.dropped && !is('runs a dropped step on'))) return null;
    const end = planned(r);
    if (now === null || end === null || now <= end || is('says nothing of running past the end')) return 0;
    return (now - end) / MINUTE;
  });
  const movedSaid = shown.map((r) => {
    if (r.firstEnd === null || r.end === null || is('says nothing of a moved end')) return null;
    return r.firstEnd !== r.end || is('says a moved end that did not move') ? [write(r.firstEnd), write(r.end)] : null;
  });

  // Earliest, planned, latest.
  const counting = read.filter((r) => !r.dropped || is('counts a dropped end as the end of the plan'));
  const max = (list: (number | null)[]) => {
    const found = list.filter((m): m is number => m !== null);
    return found.length ? Math.max(...found) : null;
  };
  const lastPlanned = max(counting.map(planned));
  const lastCounted = max(counting.map((r) => (is('counts only planned ends') ? r.end : r.realEnd ?? r.end)));
  let daysSaid: (string | null)[] | null = null;
  if (earliest !== null || latest !== null) {
    daysSaid = [earliest === null || is('leaves the earliest out of the words') ? null : write(earliest),
      lastPlanned === null ? null : write(lastPlanned), latest === null ? null : write(latest)];
  }
  const wrongOrder = earliest !== null && ((lastPlanned !== null && earliest > lastPlanned) || (latest !== null && earliest > latest));
  if (wrongOrder && !is('says nothing of an earliest in the wrong order')) warn();
  let roomSaid: [string, number] | null = null;
  if (latest !== null && lastCounted !== null) {
    let left = (latest - lastCounted) / MINUTE;
    if (is('rounds room to the nearest day')) left = Math.round(left / 1440) * 1440;
    roomSaid = left >= 0 ? ['room', left] : ['over', 0 - left];
    if (left === 0 && is('says nothing of no room')) roomSaid = null;
  }
  const roomDrawn = drawing && !is('draws no room') && roomSaid?.[0] === 'room' && roomSaid[1] > 0 ? [clip(share(lastCounted!)), clip(share(latest!))] : null;

  const tracks = bars.filter((r) => r.start !== null || r.realStart !== null);
  const marksAt = (moment: number | null) => (drawing && moment !== null && share(moment) >= 0 && share(moment) <= 1
    ? tracks.slice(0, is('puts each mark on the first step only') ? 1 : tracks.length)
      .map((r) => [r.place, clip(share(moment))]) : []);
  let nowAt = marksAt(now);
  let nowSaid: string | null = null;
  if (now !== null && usable) {
    if (now < from!) nowSaid = 'before';
    if (now > to!) nowSaid = 'after';
    if (nowSaid && is('draws now at the edge when outside')) nowAt = tracks.map((r) => [r.place, clip(share(now!))]);
    if (nowSaid && is('says nothing when now is outside')) nowSaid = null;
  }
  const latestAt = marksAt(latest);
  const scaleWords = ([['earliest', earliest], ['latest', latest], ['now', now]] as const).flatMap(([word, moment]) => {
    if (!marksAt(moment).length) return [];
    if (word === 'now' && is('says now inside the window in words only')) return [];
    return is('writes the word at every step') ? tracks.map(() => word) : [word];
  });

  // The scale's own marks: one a day where they fit.
  const hasTicks = drawing && !is('writes no marks on the scale');
  const ticksWrong = hasTicks && is('draws every day as 24 hours') && span % DAY !== 0 ? [write(from! + 23 * 60 * MINUTE)] : [];
  const ticksApart = !hasTicks || span / DAY * 60 <= step.width || !is('writes a mark for every day however narrow');

  // Counts.
  const host = (name: string) => Number(attributes[name] ?? 0);
  const outside = is('shows only the count of the host') && attributes.outside !== undefined ? host('outside') : host('outside') + ownOutside;
  const leftOut: Record<string, number> = {};
  if (!is('says nothing of steps it left out')) {
    if (outside > 0) leftOut.outside = outside;
    if (host('unreadable') > 0) leftOut.unreadable = host('unreadable');
    if (host('hidden-count') > 0) leftOut.hidden = host('hidden-count');
  }
  if (is('says only the first count') && leftOut.outside !== undefined) { delete leftOut.unreadable; delete leftOut.hidden; }
  if (!count && is('drops the counts when there is no step')) delete leftOut.hidden;

  // Words.
  const captionShown = attributes['caption-hidden'] === undefined || is('shows a name that was to be hidden');
  const emptyWords = count || is('says nothing when empty') ? '' : attributes.empty ?? 'Nothing to show';
  const rowTexts = shown.map((r) => (is('leaves the second text out') ? null : (r.of('texts') as string | null)));
  const rowLabels = shown.map((r) => named[r.place]!.name);
  const seen = [captionShown ? attributes.label : '', emptyWords,
    is('writes a word for a name not given') && attributes.label === undefined ? 'undefined' : '',
    ...shown.flatMap((r, i) => [rowLabels[i] ?? named[r.place]!.missing, rowTexts[i], waitsForSaid[i], ...needsSaid[i]!,
      sourceSaid[i], toneOf(r) && !TONES.includes(toneOf(r)!) ? toneOf(r) : '', linked[i]!.origin]),
  ].join(' ');
  const extras: unknown[] = shown.flatMap((r, i) => [linked[i]!.target, toneOf(r)]);
  if (is('keeps a hidden name in a tooltip')) shown.forEach((r) => { if (named[r.place]!.missing === 'hidden') extras.push(r.of('labels')); });
  if (is('writes the key on the step')) extras.push(...(keys ?? []));
  const everything = [seen, attributes.label, ...extras].join(' ');

  const tones = shown.map(toneOf);
  const barsAll = new Set([...planBars, ...realBars].map((bar) => bar[0]!));
  const kinds: string[] = [];
  if (waiting.length) kinds.push('work', 'waiting');
  if (roomDrawn) kinds.push('room');
  if (planBars.some((bar) => read[bar[0]!]!.work === null && !read[bar[0]!]!.dropped)) kinds.push('planned');
  if (realBars.length && !is('tells the real bar by colour alone')) kinds.push('real');
  if (planBars.some((bar) => read[bar[0]!]!.dropped) && !is('tells a dropped bar by colour alone')) kinds.push('dropped');
  const toldApart = is('draws room as waiting') ? kinds.filter((kind) => kind !== 'room' && kind !== 'waiting') : kinds;

  const pieces = ['caption', 'row', 'name', 'track', 'axis', 'key'];
  if (barsAll.size && !is('gives the bars no name for styling')) pieces.push('mark');
  if (shown.some((r) => named[r.place]!.missing)) pieces.push('absence');
  if (Object.keys(leftOut).length) pieces.push('left-out');

  const narrow = step.width <= 360;
  const works = shown.some((r) => r.work !== null);
  return {
    figures: is('draws the figure without a role') ? 0 : 1,
    figureName: is('gives the figure no name') ? '' : attributes.label,
    captionShown,
    lists: is('writes the steps as two lists') ? 2 : 1,
    rowLabels,
    reasonsSaid: shown.flatMap((r) => (named[r.place]!.missing ? [named[r.place]!.missing] : [])),
    rowTexts,
    rowPlaces: shown.map((r) => r.place),
    times: shown.map((r) => r.times),
    planState: shown.map((r) => r.state),
    windowSaid: usable ? [write(from!), write(to!)] : null,
    zoneSaid: zone,
    saysUnknownZone: !zoneKnown && !is('says nothing of a zone name it does not know'),
    saysReaderZone: !zoneKnown && !is('does not say whose zone the times are in'),
    saysWindowFault: boundFault || backwards,
    drawing,
    hasTicks,
    ticksWrong,
    ticksApart,
    planBars,
    waiting,
    waitingLook: !waiting.length ? null : is('hatches the waiting') ? 'hatched' : 'outline',
    workSaid,
    sourceSaid,
    waitsForSaid,
    hourNotes: works && !is('never says that hours are not shown') ? 1 : 0,
    keyNames: (expected: string[]) => expected.filter((word) => !(word === 'waiting' && is('keys the work without the waiting'))
      && (word === 'work' || word === 'waiting' ? works : realBars.length > 0)),
    needsSaid,
    droppedNeeds,
    earlyNeeds,
    warned: () => warnings > 0,
    warnings: () => warnings,
    nowAt,
    nowSaid,
    scaleWords,
    saysUnreadable: unreadableDays,
    realSaid: shown.map((r) => r.realSaid),
    endDiff,
    runningSaid,
    realBars,
    realBelow: !is('draws the real bar beside the planned one'),
    roundsSaid: shown.map((r) => r.rounds),
    movedSaid,
    droppedSaid: shown.map((r) => r.dropped && !is('says nothing of a dropped step')),
    daysSaid,
    roomSaid,
    roomBounds: (expected: [string, number, number][]) => expected.map((bound) => (
      roomSaid && roomSaid[0] === bound[0] && roomSaid[1] >= bound[1] && roomSaid[1] <= bound[2] ? bound : roomSaid)),
    overSigned: roomSaid?.[0] === 'over' && !is('shows lateness by colour alone'),
    roomDrawn,
    latestAt,
    earliestAt: marksAt(earliest),
    leftOut,
    countsSaid: Object.values(leftOut),
    toneSaid: is('leaves the tone word out') ? tones.map(() => null) : tones,
    toneSeen: !is('shows a tone by colour alone'),
    barsAsToneless: !is('fills the bar with the tone'),
    tonesMarked: tones,
    toldApart,
    sideways: narrow && is('scrolls sideways when narrow'),
    wordsWhole: !(narrow && is('cuts words short when narrow')),
    namesAbove: !(narrow && is('puts the name beside the bar')),
    wordsBelow: !(narrow && is('draws the words beside the bar')),
    barsSeen: !(is('draws a short bar too thin to see') && planBars.some((bar) => (bar[2]! - bar[1]!) * step.width < 2)),
    barsInside: !(is('grows a bar past the end of the window') && planBars.some((bar) => bar[2] === 1 && bar[1]! > 0.99)),
    markPlaces: [...barsAll].sort((a, b) => a - b),
    nameCounts: rowLabels.map(() => (is('writes the steps as two lists') ? 2 : 1)),
    drawingHidden: !is('reads the drawing to assistive technology'),
    textRead: (expected: string[]) => expected.filter((part) => everything.includes(part) && !is('hides the words from assistive technology')),
    text: (expected: string[]) => expected.filter((part) => seen.includes(part) && !(is('reads a label as markup') && part.startsWith('<i>'))),
    noText: (expected: string[]) => expected.filter((part) => !seen.includes(part)),
    nowhere: (expected: string[]) => expected.filter((part) => !everything.includes(part)),
    noElement: (expected: string[]) => expected.filter((name) => !(name === 'i' && is('reads a label as markup'))),
    tabStops: shown.flatMap((r, i) => (linked[i]!.target || is('takes the tab key to every step') ? [r.place] : [])),
    linkTargets: linked.flatMap((l) => (l.target ? [l.target] : [])),
    linkNames: shown.flatMap((r, i) => (linked[i]!.target
      ? [is('links the value instead of the name') ? r.times[0] : rowLabels[i]] : [])),
    originsShown: linked.map((l) => l.origin),
    refusedSaid: linked.map((l) => l.refused),
    piecesHeld: (expected: string[]) => expected.filter((name) => pieces.includes(name)),
    foreignPieces: is('uses a name of its own without x-') ? ['legend'] : [],
    missingOn: shown.flatMap((r) => {
      const { missing } = named[r.place]!;
      return missing ? [[missing, is('marks the missing reason on the words only') ? null : missing]] : [];
    }),
    announced: [],
    keys: shown.map((r) => r.of('keys')),
    places: shown.map((r) => r.place),
  };
}

export function runVector(vector: ConformanceVector, fault?: Sample): Record<string, unknown> {
  const steps = vector.steps as unknown as Input[];
  const is = (sample: Sample) => fault === sample;
  const first = steps[0]!;
  const expected = vector.expect as Record<string, unknown>;
  let attributes: Record<string, string> = { ...first.attributes };
  let props: Props = { ...first.properties };
  let focus: { place: number; key: unknown } | null = null;
  let focusOn: number | string = 'part';
  const before: Record<string, unknown> = {};
  let changes = 0;
  let announced: string[] = [];

  /** Some keys answer what is asked of them, or count only once everything has been worked out. */
  const answer = (got: Record<string, unknown>, key: string, asked: unknown) => {
    const value = got[key];
    return typeof value === 'function' ? (value as (x: unknown) => unknown)(asked) : value;
  };

  for (const input of steps.slice(1)) {
    if (input.do === 'focus') {
      focus = { place: input.record!, key: props.keys?.[input.record!] };
      focusOn = input.record!;
    } else if (input.do === 'read') {
      const got = draw(first, attributes, props, fault);
      for (const key of input.of!) {
        before[key] = key === 'focusOn' ? focusOn : answer(got, key, (expected.before as Record<string, unknown>)[key]);
      }
    } else if (input.do === 'set') {
      changes = Object.keys({ ...input.properties, ...input.attributes }).length;
      if (input.attributes && !is('keeps the old now')) attributes = { ...attributes, ...input.attributes };
      if (input.attributes?.now && is('announces a moved now')) announced = ['now has moved'];
      props = { ...props, ...input.properties };
      if (focus) {
        const found = (props.keys ?? []).indexOf(focus.key);
        if (is('finds steps by their place')) focusOn = focus.place;
        else if (found >= 0) focusOn = found;
        else focusOn = is('gives the focus to the step now at that place') ? focus.place : 'part';
      }
    }
  }

  const got = draw(first, attributes, props, fault);
  const all: Record<string, unknown> = {
    ...got,
    before,
    announced,
    focusOn,
    focusName: focusOn === 'part' && !is('gives the part that takes the focus no name') ? attributes.label : '',
    redraws: is('draws after each change') ? changes : 1,
  };
  return Object.fromEntries(vector.observeVia.map((key) => [key, answer(all, key, expected[key])]));
}
