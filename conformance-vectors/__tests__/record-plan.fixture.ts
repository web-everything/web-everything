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
  'counts the labels only', 'leaves the real times out of the number of steps', 'counts only the steps that every list has',
  'counts the longest of all lists',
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
  'links an address with a password alone', 'drops a refused link without a word', 'links a link object whatever its state', 'takes every link object for no link',
  'calls a link object without a link refused', 'keeps a hidden name in a tooltip',
  'links the address of a hidden name', 'keeps the tone of a hidden name', 'hides only where the reason is the word hidden',
  'gives the bars no name for styling', 'uses a name of its own without x-', 'marks the missing reason on the words only',
  'writes the key on the step', 'finds steps by their place', 'gives the focus to the step now at that place',
  'gives the part that takes the focus no name', 'draws after each change',
  'tells no depth of inner steps', 'flattens every step below the first level', 'puts inner steps in the order of the lists',
  'sorts inner steps by their start', 'drops a step whose parent it cannot find', 'takes the first of two parents with one key',
  'drops the steps of a circle of parents', 'says nothing of a parent it cannot use', 'matches parents by name without keys',
  'warns for every parent without keys', 'lets the steps in a dropped step go on', 'calls a need inside a closed step not shown',
  'says nothing of a need of the step it stands in', 'says nothing of a need of its own inner step',
  'opens every step at first', 'opens nothing on a press', 'cannot close a step again', 'ignores what the page sets as opened',
  'sends no event', 'sends an event when the page opens', 'sends each press twice', 'sends the old state with a press',
  'sends an event that stays at the part', 'sends an event for a step without a key', 'changes the list of the page',
  'drops a key that no step has', 'closes every step when lists are set anew', 'keeps a step without a key open by its place',
  'keeps steps open by their place', 'loses the focus when the page closes around it', 'moves the focus into what it opens',
  'announces what it opens', 'says closed of every button', 'gives every button the same name', 'names the button by a hidden name',
  'gives a button to every step', 'gives no button for the texts alone', 'shows the texts while closed',
  'leaves out what done means', 'leaves out the risks', 'reads the two texts as markup',
  'hides the steps of a closed step from sight only', 'counts done steps at every depth', 'counts dropped steps among the inner ones',
  'calls a step done when it has started', 'says how many are done only when open', 'asks for a look at a step that ended late',
  'looks only at the steps directly inside', 'counts a step once for each reason', 'takes a running step as past its end without now',
  'leaves running steps out of the look', 'leaves an end after the outer end out of the look', 'counts only the tone error',
  'counts every tone', 'asks for a look only when open', 'shows the look by colour alone', 'draws inner tracks narrower',
  'draws inner steps on the scale of their outer step', 'takes the window from the seen steps only',
  'leaves out an outer step that has an inner one in the window', 'counts a left out inner step twice',
  'counts left out inner steps only when open', 'takes the last planned end from the top steps only', 'lets the scale scroll away',
  'keeps the scale in sight past the plan', 'covers the focus with the scale', 'says no time is known of a step with an estimate',
  'says no time is known of every inner step without one', 'sets inner steps in without a limit',
  'takes the tab key to links only', 'takes the tab key into closed steps', 'moves the steps above when one opens',
  'says a kind it does not know by its word', 'says nothing of a kind it does not know',
  'takes the second of two entries of one kind', 'says nothing of two entries of one kind',
  'names a kind with no label by its word', 'shows a kind label that was to be hidden',
  'hides a kind only where the reason is the word hidden', 'keeps the sign of a hidden kind', 'reads a kind label as markup',
  'reads the words of an action as markup', 'names every kind of the page in the legend',
  'names only the kinds of the seen steps in the legend', 'closes a step without a key at new actions', 'closes a step without a key at new actions alone',
  'closes a step without a key at new kinds alone',
  'orders the legend as the steps come', 'keeps the legend in one group', 'hatches a waiting kind',
  'fills a waiting kind like work', 'numbers a kind of work before the ninth', 'gives the ninth kind a pattern again',
  'gives every waiting kind the same sign', 'leaves out own signs', 'takes own signs on work only',
  'uses an own sign of any length', 'uses one own sign for two kinds', 'says nothing of actions', 'draws no bar of actions',
  'says an action without a time as zero', 'shows an unreadable action time as not known',
  'says unknown beside the words of the page', 'writes the length beside the words of the page',
  'leaves the words of the page out of actions', 'leaves out where an action time comes from',
  'shows an unknown source of an action', 'draws a piece for no time', 'leaves an action of no time out of the words',
  'reads an action that is not in a list', 'says nothing of actions that are not a list', 'draws one piece per action',
  'says sums in an open step', 'says every action in a closed step', 'sorts the actions of an open step by kind',
  'draws the pieces in the order of the actions', 'measures each bar of actions by its own step',
  'takes the measure from the seen steps only', 'counts left out steps in the measure',
  'draws a piece for every unknown action', 'draws the unknown piece first', 'draws the unknown piece by the measure',
  'gives the unknown piece a pattern', 'never says that the unknown length says nothing',
  'never says that the bar shows how much', 'marks days and now on the bar of actions', 'draws the actions above the times',
  'draws the actions as thick as the times', 'drops the actions when the window cannot be used',
  'draws a small piece too thin to see', 'lets small pieces push past the track', 'reads the bar of actions aloud',
  'gives no sums to an outer step', 'sums only the steps directly inside', 'adds the inner actions to its own',
  'counts dropped steps in the sums', 'leaves at least out', 'says at least of every sum',
  'says the first source for a sum', 'never says that the times are sums', 'calls its own actions sums of inner steps',
  'gives no button for actions', 'gives a button for one action', 'works out the work from the actions',
  'warns when work and actions differ', 'leaves out the actions of a hidden name',
  'trusts a link object with a script address', 'trusts a link object with a user name',
  'trusts a link object with a password alone', 'keeps a piece two pixels wide with no room for it',
  'drops the pieces that find no room', 'lists a step without a key as open by its place',
  'widens the track to give every piece two pixels', 'widens the track and cuts off what leaves the part',
  'takes a key of zero for no key',
] as const;
export type Sample = (typeof samples)[number];

type Props = Record<string, unknown[] | undefined>;
type Input = {
  do: string; width: number; readerZone?: string; deviceNow?: string; record?: number; of?: string[]; to?: string;
  attributes?: Record<string, string>; properties?: Record<string, unknown[]>;
};

/** What the reader and the page have done since the part was built. */
type State = {
  /** The part's `opened`. */
  opened: unknown[];
  /** Steps without a key that are open, by place. */
  keyless: Set<number>;
  /** The place of the step that was pressed last. */
  pressed: number | null;
  /** The list that the page last gave to `opened`, and whether the part's property is that list. */
  pageList: unknown[];
  isPageList: boolean;
  events: [unknown, boolean][];
  scrolled: string | null;
};

/** An entry of `kinds`, and one of an entry of `actions`. */
type Kind = { kind?: unknown; label?: unknown; waiting?: boolean; sign?: unknown; absence?: Absence };
type Action = { kind?: unknown; time?: unknown; from?: string; text?: unknown };
/** An entry of `kinds` that names its kind, and where in the list it stands. */
type Known = { place: number; label: string; waiting: boolean; sign: string | null };
type Item = { kind: Known | null; word: unknown; time: number | 'unknown' | 'unreadable'; source: string | null; words: string | null };
/** What the words say of one action or of one sum: kind, time, "at least", source and the page's words. */
type Said = [string, number | string | null, boolean, string | null, string | null];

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
function draw(step: Input, attributes: Record<string, string>, p: Props, state: State, fault?: Sample) {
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

  const counted = is('counts the labels only') ? ['labels']
    : is('leaves the real times out of the number of steps') ? ['labels', 'starts', 'ends']
      : ['labels', 'starts', 'ends', 'realStarts', 'realEnds', ...(is('counts the longest of all lists') ? ['texts', 'tones', 'works'] : [])];
  const lengths = counted.flatMap((name) => p[name]?.length ?? []);
  const count = !lengths.length ? 0 : is('counts only the steps that every list has') ? Math.min(...lengths) : Math.max(...lengths);
  const keys = p.keys;

  // Which step each step stands in.
  const unusable = () => { if (!is('says nothing of a parent it cannot use')) warn(); };
  const gone = new Set<number>();
  let toldNoParentKeys = false;
  const outer: (number | null)[] = Array.from({ length: count }, (_, place) => {
    const parent = p.parents?.[place];
    if (!given(parent)) return null;
    if (!keys) {
      if (!toldNoParentKeys || is('warns for every parent without keys')) warn();
      toldNoParentKeys = true;
      const named = (p.labels ?? []).indexOf(parent);
      return is('matches parents by name without keys') && named >= 0 ? named : null;
    }
    const found = keys.flatMap((key, i) => (key === parent ? [i] : []));
    if (found.length === 1 || (found.length > 1 && is('takes the first of two parents with one key'))) return found[0]!;
    if (!found.length && is('drops a step whose parent it cannot find')) gone.add(place);
    unusable();
    return null;
  });
  const inCircle = outer.flatMap((_, place) => {
    const seen = new Set<number>();
    for (let at = outer[place] ?? null; at !== null && !seen.has(at); at = outer[at] ?? null) {
      if (at === place) return [place];
      seen.add(at);
    }
    return [];
  });
  for (const place of inCircle) {
    outer[place] = null;
    unusable();
    if (is('drops the steps of a circle of parents')) gone.add(place);
  }
  const above = (place: number): number[] => {
    const found: number[] = [];
    for (let at = outer[place] ?? null; at !== null; at = outer[at] ?? null) found.push(at);
    return found;
  };
  if (is('flattens every step below the first level')) {
    const tops = outer.map((_, place) => above(place).at(-1) ?? null);
    tops.forEach((top, place) => { outer[place] = top; });
  }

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
    const estimated = length(of('works'), fault) !== null;
    const hasReal = given(of('realStarts')) || given(of('realEnds'));
    let state: string | null = null;
    if (noPlan) {
      state = hasReal ? 'not planned' : 'no time';
      if (!hasReal && estimated && !is('says no time is known of a step with an estimate')) state = null;
      if (!hasReal && !estimated && outer[place] !== null && !is('says no time is known of every inner step without one')) state = null;
      times = [null, null];
      if (state === 'not planned' && is('says nothing of a step not planned')) state = null;
      if (state === 'no time' && is('says nothing when no time is known')) state = null;
    }
    const dropped = of('dropped') === true
      || (!is('lets the steps in a dropped step go on') && above(place).some((at) => p.dropped?.[at] === true));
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
    let work = length(rawWork, fault);
    if (rawWork !== null && work === null) warn();
    const actions = p.actions?.[place];
    if (Array.isArray(actions) && work !== null) {
      const acted = (actions as { time?: unknown }[]).reduce((sum, action) => sum + (length(action.time) ?? 0), 0);
      if (is('works out the work from the actions')) work = acted;
      if (acted !== work && is('warns when work and actions differ')) warn();
    }
    return { place, of, start, end, realStart, realEnd, times, realSaid, state, dropped, rounds, firstEnd, work };
  });
  type Row = (typeof read)[number];

  // Kinds of action.
  const kindList = (p.kinds ?? []) as Kind[];
  const known = new Map<unknown, Known>();
  const signsHidden: unknown[] = [];
  const signCounts = new Map<unknown, number>();
  for (const entry of kindList) signCounts.set(entry.sign, (signCounts.get(entry.sign) ?? 0) + 1);
  const seenWords = new Set<unknown>();
  kindList.forEach((entry, place) => {
    const word = entry.kind;
    if (seenWords.has(word)) {
      if (!is('says nothing of two entries of one kind')) warn();
      if (!is('takes the second of two entries of one kind')) return;
    }
    seenWords.add(word);
    const hidden = hides(entry.absence, is('hides a kind only where the reason is the word hidden'));
    let label = typeof entry.label === 'string' && entry.label !== '' && !entry.absence ? entry.label : null;
    if (hidden && is('shows a kind label that was to be hidden')) label = entry.label as string;
    // The faulty part takes `hidden: true` for no reason at all.
    if (is('hides a kind only where the reason is the word hidden') && !hidden
      && (entry.absence as { hidden?: boolean } | undefined)?.hidden) label = entry.label as string;
    if (label === null) {
      warn();
      if (hidden && is('keeps the sign of a hidden kind')) signsHidden.push(entry.sign);
      if (!is('names a kind with no label by its word')) return;
      label = String(word);
    }
    let sign: string | null = null;
    if (typeof entry.sign === 'string') {
      const length = [...entry.sign].length;
      const usable = entry.sign.trim() !== '' && (length <= 2 || is('uses an own sign of any length'));
      const twice = signCounts.get(entry.sign)! > 1;
      if (!usable || twice) warn();
      if (usable && (!twice || is('uses one own sign for two kinds'))) sign = entry.sign;
      if (is('leaves out own signs') || (entry.waiting && is('takes own signs on work only'))) sign = null;
    }
    known.set(word, { place, label, waiting: entry.waiting === true, sign });
  });

  // The actions of each step, as the page gives them.
  const ownItems: Item[][] = Array.from({ length: count }, (_, place) => {
    let raw: unknown = p.actions?.[place] ?? null;
    if (raw === null) return [];
    if (!Array.isArray(raw)) {
      if (!is('says nothing of actions that are not a list')) warn();
      if (!is('reads an action that is not in a list')) return [];
      raw = [raw];
    }
    return (raw as Action[]).map((action): Item => {
      const kind = known.get(action.kind) ?? null;
      if (!kind && !is('says nothing of a kind it does not know')) warn();
      const minutes = length(action.time, fault);
      let time: Item['time'] = 'unknown';
      if (given(action.time)) time = minutes ?? 'unreadable';
      else if (is('says an action without a time as zero')) time = 0;
      if (time === 'unreadable') warn();
      let source = action.from ?? null;
      if (source !== null && !SOURCES.includes(source)) {
        warn();
        if (!is('shows an unknown source of an action')) source = null;
      }
      if (is('leaves out where an action time comes from')) source = null;
      const words = typeof action.text === 'string' && !is('leaves the words of the page out of actions') ? action.text : null;
      return { kind, word: action.kind, time, source, words };
    });
  });

  // The window.
  const givenFrom = attributes.from === undefined ? undefined : parse(attributes.from);
  const givenTo = attributes.to === undefined ? undefined : parse(attributes.to);
  const boundFault = (givenFrom === null || givenTo === null) && !is('ignores a bound it cannot read');
  // Open and closed, and the order of the tree.
  const inner = (place: number) => read.filter((r) => outer[r.place] === place);
  const all = (place: number): Row[] => inner(place).flatMap((r) => [r, ...all(r.place)]);
  const texted = (r: Row) => given(r.of('doneWhen')) || given(r.of('risks'));
  const fromActions = (r: Row) => ownItems[r.place]!.length >= (is('gives a button for one action') ? 1 : 2)
    && !is('gives no button for actions');
  const hasButton = (r: Row) => is('gives a button to every step') || inner(r.place).length > 0 || fromActions(r)
    || (texted(r) && !is('gives no button for the texts alone'));
  const ownKey = (place: number): unknown => {
    const key = keys?.[place];
    if (key === 0 && is('takes a key of zero for no key')) return null;
    return given(key) && keys!.filter((other) => other === key).length === 1 ? key : null;
  };
  const isOpen = (r: Row) => {
    const set = ownKey(r.place) !== null ? state.opened.includes(ownKey(r.place)) : state.keyless.has(r.place);
    return hasButton(r) && set !== is('opens every step at first');
  };
  const inOrder = (rows: Row[]) => (is('sorts inner steps by their start') && rows.some((r) => outer[r.place] !== null)
    ? [...rows].sort((a, b) => (a.start ?? 0) - (b.start ?? 0)) : rows);
  const walk = (rows: Row[]): Row[] => inOrder(rows).flatMap((r) => [r, ...walk(inner(r.place))]);
  let ordered = walk(read.filter((r) => outer[r.place] === null)).filter((r) => !gone.has(r.place));
  if (is('puts inner steps in the order of the lists')) ordered = [...ordered].sort((a, b) => a.place - b.place);
  const openAbove = (r: Row) => above(r.place).every((at) => isOpen(read[at]!));

  const timed = is('takes the window from the seen steps only') ? ordered.filter(openAbove) : read;
  const moments = timed.flatMap((r) => (is('takes the window from the planned times only')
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

  const isOutside = (r: Row) => {
    if (!(usable || (is('counts steps outside a window it cannot use') && from !== null && to !== null))) return false;
    const times = [r.start, r.end, r.realStart, r.realEnd].filter((m): m is number => m !== null);
    const running = r.realStart !== null && r.realEnd === null && !r.dropped;
    if (!times.length) return false;
    return ((!running && Math.max(...times) <= from!) || Math.min(...times) >= to!) && !is('keeps steps outside the window');
  };
  const kept = (r: Row): boolean => !isOutside(r)
    || (!is('leaves out an outer step that has an inner one in the window') && inner(r.place).some(kept));
  const leftRows = ordered.filter((r) => !kept(r)
    && (!is('counts left out inner steps only when open') || openAbove(r)));
  let ownOutside = leftRows.length;
  if (is('counts a left out inner step twice')) ownOutside += leftRows.filter((r) => outer[r.place] !== null).length;
  const everyKept = ordered.filter((r) => kept(r) && above(r.place).every((at) => kept(read[at]!)));
  let shown = everyKept.filter(openAbove);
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
      const object = typeof link === 'object' ? link as Record<string, unknown> : null;
      const resolved = object?.state === 'resolved' && object.kind === 'address' && given(object.href) && given(object.origin);
      // RV-6: a resolved object that lacks what it needs, a refused one without a reason and an absent one give no link.
      const none = object !== null && ['address', 'record'].includes(object.kind as string)
        && (object.state === 'absent' || (object.state === 'resolved' && !resolved) || (object.state === 'refused' && !given(object.reason)));
      const address = object && (resolved || is('links a link object whatever its state')) ? object.href : link;
      if (object && is('takes every link object for no link')) refused = false;
      else if (none && !is('links a link object whatever its state')) refused = is('calls a link object without a link refused');
      else if (typeof address !== 'string') refused = true;
      else {
        const url = new URL(address, PAGE);
        const web = url.protocol === 'https:' || url.protocol === 'http:';
        const user = url.username !== '';
        const password = url.password !== '';
        const trusted = (sample: Sample) => object !== null && is(sample);
        const anyUser = is('links an address with a user name') || trusted('trusts a link object with a user name');
        const allowed = (web || is('links a script address') || trusted('trusts a link object with a script address'))
          && (!user || anyUser)
          && (!password || is('links an address with a password alone') || (user && anyUser)
            || (!user && trusted('trusts a link object with a password alone')));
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
  for (const r of read) {
    for (const n of needs[r.place]!) {
      if (!n) continue;
      if (above(r.place).includes(n.place) && !is('says nothing of a need of the step it stands in')) warn();
      if (above(n.place).includes(r.place) && !is('says nothing of a need of its own inner step')) warn();
    }
  }

  const needName = (r: Row): string => {
    const { name, missing } = named[r.place]!;
    if (name !== null) return name;
    if (missing === 'hidden' && is('says the name of a hidden step')) return r.of('labels') as string;
    return is('calls every missing name hidden') ? 'hidden' : missing!;
  };
  const needsSaid = shown.map((r) => needs[r.place]!.map((n, i) => {
    if (is('writes the keys of what a step needs')) return String((r.of('needs') as unknown[])[i]);
    if (n && !shown.includes(n) && outer[n.place] !== null && is('calls a need inside a closed step not shown')) return 'not shown';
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
    const holder = outer[r.place] === null ? null : read[outer[r.place]!]!;
    if (holder && holder.start !== null && holder.end !== null && is('draws inner steps on the scale of their outer step')) {
      [a, b] = [(r.start - holder.start) / (holder.end - holder.start), (end - holder.start) / (holder.end - holder.start)];
    }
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
  const ending = is('takes the last planned end from the top steps only')
    ? counting.filter((r) => outer[r.place] === null) : counting;
  const lastPlanned = max(ending.map(planned));
  const lastCounted = max(ending.map((r) => (is('counts only planned ends') ? r.end : r.realEnd ?? r.end)));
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

  // Steps inside steps.
  const innerDone = shown.map((r) => {
    const of = (is('counts done steps at every depth') ? all(r.place) : inner(r.place))
      .filter((c) => !c.dropped || is('counts dropped steps among the inner ones'));
    if (!of.length || (!isOpen(r) && is('says how many are done only when open'))) return null;
    const done = of.filter((c) => c.realEnd !== null || (c.realStart !== null && is('calls a step done when it has started')));
    return [done.length, of.length];
  });
  const needLook = shown.map((r) => {
    if (!isOpen(r) && is('asks for a look only when open')) return 0;
    const of = is('looks only at the steps directly inside') ? inner(r.place) : all(r.place);
    return of.reduce((total, c) => {
      if (c.dropped) return total;
      const holder = read[outer[c.place]!]!;
      const running = c.realStart !== null && c.realEnd === null && c.end !== null
        && (now === null ? is('takes a running step as past its end without now') : now > c.end);
      const after = c.realEnd === null && c.end !== null && holder.end !== null && c.end > holder.end;
      const tone = toneOf(c);
      const reasons = [
        running && !is('leaves running steps out of the look'),
        after && !is('leaves an end after the outer end out of the look'),
        tone === 'error' || (tone === 'warning' && !is('counts only the tone error')) || (tone !== null && is('counts every tone')),
        c.realEnd !== null && c.end !== null && c.realEnd > c.end && is('asks for a look at a step that ended late'),
      ].filter(Boolean).length;
      return total + (is('counts a step once for each reason') ? reasons : Math.min(reasons, 1));
    }, 0);
  });
  const textOf = (r: Row, name: string, without: Sample) => ((isOpen(r) || is('shows the texts while closed')) && !is(without)
    && given(r.of(name)) ? (r.of(name) as string) : null);
  const doneSaid = shown.map((r) => textOf(r, 'doneWhen', 'leaves out what done means'));
  const risksSaid = shown.map((r) => textOf(r, 'risks', 'leaves out the risks'));
  const buttonNames = shown.map((r) => {
    if (!hasButton(r)) return null;
    if (is('gives every button the same name')) return 'Details';
    const { name, missing } = named[r.place]!;
    if (missing === 'hidden' && is('names the button by a hidden name')) return r.of('labels') as string;
    return name ?? missing;
  });
  /** The actions that count for a step: its own, else those of the steps inside it, dropped ones left out. */
  const gathered = (r: Row): Item[] => {
    const own = ownItems[r.place]!;
    if (own.length && !is('adds the inner actions to its own')) return own;
    if (is('gives no sums to an outer step')) return own;
    const inside = inner(r.place).filter((c) => !c.dropped || is('counts dropped steps in the sums'));
    return [...own, ...inside.flatMap((c) => (is('sums only the steps directly inside') ? ownItems[c.place]! : gathered(c)))];
  };
  const kindSaid = (item: Item) => item.kind?.label
    ?? (is('says a kind it does not know by its word') ? String(item.word) : 'other');
  const placeOf = (item: Item) => item.kind?.place ?? kindList.length;
  const byKind = (items: Item[]) => [...new Set(items.map(kindSaid))]
    .map((label) => items.filter((item) => kindSaid(item) === label))
    .sort((a, b) => placeOf(a[0]!) - placeOf(b[0]!));
  const numbers = (items: Item[]) => items.flatMap((item) => (typeof item.time === 'number' ? [item.time] : []));
  const total = (items: Item[]) => numbers(items).reduce((a, b) => a + b, 0);
  const sumSaid = (items: Item[]): Said => {
    const timed = items.filter((item) => typeof item.time === 'number');
    const unsure = timed.length > 0 && timed.length < items.length;
    const atLeast = is('says at least of every sum') || (unsure && !is('leaves at least out'));
    const first = timed[0]?.source ?? null;
    const source = timed.every((item) => item.source === first) || is('says the first source for a sum') ? first : null;
    return [kindSaid(items[0]!), timed.length ? total(timed) : 'unknown', atLeast, source, null];
  };
  const oneSaid = (item: Item): Said => {
    let time: number | string | null = item.time;
    if (time === 'unreadable' && is('shows an unreadable action time as not known')) time = 'unknown';
    if (item.words !== null) {
      const length = typeof item.time === 'number' && is('writes the length beside the words of the page');
      const unsaid = item.time === 'unknown' && is('says unknown beside the words of the page');
      time = length || unsaid ? item.time : null;
    }
    return [kindSaid(item), time, false, item.source, item.words];
  };
  const hiddenName = (r: Row) => named[r.place]!.missing === 'hidden' && is('leaves out the actions of a hidden name');
  const spoken = shown.map((r) => {
    const items = gathered(r);
    const quiet = { said: [] as Said[], sums: false };
    if (!items.length || is('says nothing of actions') || hiddenName(r)) return quiet;
    if (!ownItems[r.place]!.length) {
      return { said: byKind(items).map(sumSaid), sums: !is('never says that the times are sums') };
    }
    let single = !hasButton(r) || isOpen(r) || is('says every action in a closed step');
    if (is('says sums in an open step') && hasButton(r)) single = false;
    if (!single) {
      return { said: byKind(items).map(sumSaid), sums: is('calls its own actions sums of inner steps') && inner(r.place).length > 0 };
    }
    const listed = is('sorts the actions of an open step by kind') ? byKind(items).flat() : items;
    const all = listed.filter((item) => !(item.time === 0 && is('leaves an action of no time out of the words')));
    return { said: all.map(oneSaid), sums: false };
  });

  // The bar of actions. It does not depend on the window.
  const noBar = is('draws no bar of actions') || (is('drops the actions when the window cannot be used') && !drawing);
  const ofKinds = (r: Row) => gathered(r).filter((item) => item.kind);
  let measured = everyKept;
  if (is('takes the measure from the seen steps only')) measured = shown;
  if (is('counts left out steps in the measure')) measured = ordered;
  const measure = Math.max(0, ...measured.map((r) => total(ofKinds(r))));
  type Piece = { step: number; kind: Known | null; from: number; to: number | null; full: boolean };
  const piecesOf = (r: Row): Piece[] => {
    if (hiddenName(r)) return [];
    const items = ofKinds(r);
    const own = is('measures each bar of actions by its own step') ? total(items) : measure;
    const share = (minutes: number) => (own ? Math.min(minutes / own, 1) : 0);
    let groups = byKind(items);
    if (is('draws one piece per action')) groups = groups.flatMap((group) => group.map((item) => [item]));
    if (is('draws the pieces in the order of the actions')) {
      groups = [...groups].sort((a, b) => items.indexOf(a[0]!) - items.indexOf(b[0]!));
    }
    let sum = 0;
    const found: Piece[] = [];
    for (const group of groups) {
      const minutes = total(group);
      const none = group.every((item) => item.time === 0);
      if (!minutes && !(none && is('draws a piece for no time'))) continue;
      found.push({ step: r.place, kind: group[0]!.kind, from: share(sum), to: share(sum + minutes), full: total(items) === measure });
      sum += minutes;
    }
    let unknowns = items.filter((item) => typeof item.time !== 'number');
    if (!is('draws a piece for every unknown action')) unknowns = unknowns.slice(0, 1);
    for (const _ of unknowns) {
      const from = is('draws the unknown piece first') ? 0 : share(sum);
      found.push({ step: r.place, kind: null, from, to: null, full: total(items) === measure });
    }
    return found;
  };
  // The model takes the width of the box as that of the track. A step has no room when its pieces cannot all be 2 wide.
  const room = Math.floor(step.width / 2);
  const pieces2: Piece[] = noBar ? [] : shown.flatMap((r) => {
    const found = piecesOf(r);
    return is('drops the pieces that find no room') ? found.slice(0, room) : found;
  });
  const crowded = new Set(pieces2.map((piece) => piece.step)
    .filter((place) => pieces2.filter((piece) => piece.step === place).length > room));
  const wide = (piece: Piece) => piece.to !== null && (piece.to - piece.from) * step.width >= 12;
  const signOf = (kind: Known): string => {
    if (kind.sign !== null) return kind.sign;
    const number = String(kind.place + 1);
    if (kind.waiting) {
      if (is('hatches a waiting kind')) return 'pattern';
      return is('gives every waiting kind the same sign') ? 'none' : number;
    }
    if (is('numbers a kind of work before the ninth')) return number;
    return kind.place < 8 || is('gives the ninth kind a pattern again') ? 'pattern' : number;
  };
  const outline = (kind: Known) => kind.waiting && !is('hatches a waiting kind') && !is('fills a waiting kind like work');
  // The legend names the kinds of closed steps too, so that opening one moves nothing (PL-15).
  const legendFrom = is('names only the kinds of the seen steps in the legend') ? shown : everyKept;
  const drawnKinds = [...new Set((noBar ? [] : legendFrom.flatMap(piecesOf)).flatMap((piece) => (piece.kind ? [piece.kind] : [])))];
  let legend = [...drawnKinds].sort((a, b) => a.place - b.place);
  if (is('names every kind of the page in the legend') && drawnKinds.length) legend = [...known.values()];
  if (is('orders the legend as the steps come')) legend = drawnKinds;
  const looks = legend.map((kind) => {
    const sign = signOf(kind);
    return `${outline(kind) ? 'outline' : 'filled'} ${sign === 'pattern' ? `pattern ${kind.place % 8}` : sign}`;
  });
  const unknownPieces = pieces2.filter((piece) => piece.kind === null);
  const thin = (piece: Piece) => piece.to !== null && (piece.to - piece.from) * step.width < 2;

  const tabOrder = (is('takes the tab key into closed steps') ? everyKept : shown).flatMap((r) => {
    const address = r.of('links');
    const link = shown.includes(r) ? linked[shown.indexOf(r)]!.target : given(address) ? address : null;
    const stops: [number, string][] = [];
    if (link || is('takes the tab key to every step')) stops.push([r.place, 'link']);
    if (hasButton(r) && !is('takes the tab key to links only')) stops.push([r.place, 'button']);
    return stops;
  });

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
  const actionWords = [
    ...spoken.flatMap((entry) => entry.said.flatMap((said) => [said[0], said[4]])),
    ...legend.flatMap((kind) => [kind.label, kind.sign]),
  ];
  const captionShown = attributes['caption-hidden'] === undefined || is('shows a name that was to be hidden');
  const emptyWords = count || is('says nothing when empty') ? '' : attributes.empty ?? 'Nothing to show';
  const rowTexts = shown.map((r) => (is('leaves the second text out') ? null : (r.of('texts') as string | null)));
  const rowLabels = shown.map((r) => named[r.place]!.name);
  const seen = [captionShown ? attributes.label : '', emptyWords,
    is('writes a word for a name not given') && attributes.label === undefined ? 'undefined' : '',
    ...shown.flatMap((r, i) => [rowLabels[i] ?? named[r.place]!.missing, rowTexts[i], waitsForSaid[i], ...needsSaid[i]!,
      doneSaid[i], risksSaid[i],
      sourceSaid[i], toneOf(r) && !TONES.includes(toneOf(r)!) ? toneOf(r) : '', linked[i]!.origin]),
    ...actionWords,
  ].join(' ');
  const extras: unknown[] = shown.flatMap((r, i) => [linked[i]!.target, toneOf(r)]);
  if (is('keeps a hidden name in a tooltip')) shown.forEach((r) => { if (named[r.place]!.missing === 'hidden') extras.push(r.of('labels')); });
  if (is('writes the key on the step')) extras.push(...(keys ?? []));
  extras.push(...buttonNames, ...signsHidden);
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
  /** The host's texts about actions that a faulty part reads as markup. */
  const shownTexts = [...doneSaid, ...risksSaid].filter((text): text is string => typeof text === 'string');
  const asMarkup = [
    ...(is('reads a kind label as markup') ? legend.map((kind) => kind.label) : []),
    ...(is('reads the words of an action as markup') ? spoken.flatMap((entry) => entry.said.map((said) => said[4] ?? '')) : []),
  ];
  const works = shown.some((r) => r.work !== null);
  const got = {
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
    sideways: (narrow && is('scrolls sideways when narrow'))
      || (crowded.size > 0 && is('widens the track to give every piece two pixels')),
    tracksInBox: !(crowded.size > 0 && (is('widens the track to give every piece two pixels')
      || is('widens the track and cuts off what leaves the part'))),
    wordsWhole: !(narrow && is('cuts words short when narrow')),
    namesAbove: !(narrow && is('puts the name beside the bar')),
    wordsBelow: !(narrow && is('draws the words beside the bar')),
    barsSeen: !(is('draws a short bar too thin to see') && planBars.some((bar) => (bar[2]! - bar[1]!) * step.width < 2)),
    barsInside: !(is('grows a bar past the end of the window') && planBars.some((bar) => bar[2] === 1 && bar[1]! > 0.99)),
    markPlaces: [...barsAll].sort((a, b) => a - b),
    nameCounts: rowLabels.map(() => (is('writes the steps as two lists') ? 2 : 1)),
    drawingHidden: !is('reads the drawing to assistive technology'),
    textRead: (expected: string[]) => expected.filter((part) => everything.includes(part) && !is('hides the words from assistive technology')),
    text: (expected: string[]) => expected.filter((part) => seen.includes(part) && !asMarkup.includes(part) && !(is('reads a label as markup') && rowLabels.includes(part) && part.includes('<'))
      && !(is('reads the two texts as markup') && shownTexts.includes(part) && part.includes('<'))),
    noText: (expected: string[]) => expected.filter((part) => !seen.includes(part)),
    nowhere: (expected: string[]) => expected.filter((part) => !everything.includes(part)),
    noElement: (expected: string[]) => expected.filter((name) => !asMarkup.some((host) => host.includes(`<${name}>`)) && !(is('reads a label as markup') && rowLabels.some((label) => label?.includes(`<${name}>`)))
      && !(is('reads the two texts as markup') && shownTexts.some((text) => text.includes(`<${name}>`)))),
    tabStops: tabOrder.map((stop) => stop[0]),
    tabOrder,
    readPlaces: (is('hides the steps of a closed step from sight only') ? everyKept : shown).map((r) => r.place),
    tree: shown.map((r) => {
      if (is('tells no depth of inner steps')) return [0, null];
      const holder = outer[r.place] ?? null;
      return [above(r.place).length, holder === null ? null : shown.findIndex((other) => other.place === holder)];
    }),
    buttonNames,
    buttonStates: shown.map((r) => {
      if (!hasButton(r)) return null;
      return isOpen(r) && !is('says closed of every button') ? 'open' : 'closed';
    }),
    doneSaid,
    risksSaid,
    innerDone,
    needLook,
    lookSigned: needLook.map((found) => (found ? !is('shows the look by colour alone') : null)),
    openedRead: [...state.opened, ...(is('lists a step without a key as open by its place') ? state.keyless : [])]
      .sort(),
    pageList: [...state.pageList],
    openedIsPageList: state.isPageList,
    events: state.events,
    aroundEvents: is('sends an event that stays at the part') ? [] : state.events,
    tracksAlike: !(is('draws inner tracks narrower') && shown.some((r) => outer[r.place] !== null)),
    setInFault: is('sets inner steps in without a limit') ? shown.filter((r) => above(r.place).length > 0).map((r) => r.place) : [],
    scaleInSight: state.scrolled === 'past' ? is('keeps the scale in sight past the plan')
      : !(state.scrolled === 'last' && is('lets the scale scroll away')),
    backStops: [...tabOrder].reverse().map((stop, i) => [stop[0], i > 0 && is('covers the focus with the scale')]),
    beforeStayed: !(is('moves the steps above when one opens') && shown.findIndex((r) => r.place === state.pressed) > 0),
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
    actionsSaid: spoken.map((entry) => entry.said),
    innerSumsSaid: spoken.map((entry) => entry.sums),
    actionPieces: pieces2.map((piece) => [piece.step, piece.kind?.label ?? 'unknown', clip(piece.from),
      piece.to === null ? null : clip(piece.to)]),
    actionsBelow: !is('draws the actions above the times'),
    actionsThinner: !is('draws the actions as thick as the times'),
    piecesSeen: !(is('draws a small piece too thin to see') && pieces2.some((piece) => thin(piece) && !crowded.has(piece.step))),
    piecesInside: !(is('lets small pieces push past the track') && pieces2.some((piece) => piece.full && thin(piece)))
      && !(is('keeps a piece two pixels wide with no room for it') && crowded.size > 0),
    pieceCounts: [...new Set(pieces2.map((piece) => piece.step))].map((place) => [place,
      pieces2.filter((piece) => piece.step === place && (piece.to === null || piece.to > piece.from)).length]),
    actionMarks: is('marks days and now on the bar of actions') && pieces2.length ? nowAt.length + latestAt.length : 0,
    actionBarHidden: !is('reads the bar of actions aloud'),
    unknownAlike: !(is('draws the unknown piece by the measure') && unknownPieces.length > 1),
    unknownLook: !unknownPieces.length ? null : is('gives the unknown piece a pattern') ? 'pattern' : 'not known',
    legendKinds: legend.map((kind) => kind.label),
    legendSigns: legend.map((kind) => [kind.label, signOf(kind)]),
    legendOutlined: legend.filter(outline).map((kind) => kind.label),
    pieceSigns: pieces2.filter(wide).map((piece) => [piece.step, piece.kind!.label, signOf(piece.kind!)]),
    kindsApart: new Set(looks).size === looks.length,
    legendGroups: !pieces2.length || !drawing ? 0 : is('keeps the legend in one group') ? 1 : 2,
    saysHowMuch: pieces2.length > 0 && !is('never says that the bar shows how much'),
    saysUnknownLength: unknownPieces.length > 0 && !is('never says that the unknown length says nothing'),
    keys: shown.map((r) => r.of('keys')),
    places: shown.map((r) => r.place),
  };

  /** What a press or a focus step needs to know of what is drawn. */
  const view = {
    seen: shown.map((r) => r.place),
    hasButton: (place: number) => hasButton(read[place]!),
    isOpen: (place: number) => isOpen(read[place]!),
    ownKey,
    above,
    inner: (place: number) => inner(place).map((r) => r.place),
  };
  return { got: got as Record<string, unknown>, view };
}

export function runVector(vector: ConformanceVector, fault?: Sample): Record<string, unknown> {
  const steps = vector.steps as unknown as Input[];
  const is = (sample: Sample) => fault === sample;
  const first = steps[0]!;
  const expected = vector.expect as Record<string, unknown>;
  let attributes: Record<string, string> = { ...first.attributes };
  let props: Props = { ...first.properties };
  let focus: { place: number; key: unknown; kind: string } | null = null;
  let focusOn: number | string = 'part';
  let focusIs = 'part';
  const before: Record<string, unknown> = {};
  let changes = 0;
  let announced: string[] = [];
  const atFirst = is('ignores what the page sets as opened') ? [] : [...(first.properties?.opened ?? [])];
  const pageList: unknown[] = [...(first.properties?.opened ?? [])];
  const state: State = { opened: atFirst, keyless: new Set(), pressed: null, pageList, isPageList: true, events: [], scrolled: null };

  /** A faulty part that keeps only the keys that some step has. */
  const prune = () => {
    if (is('drops a key that no step has')) state.opened = state.opened.filter((key) => props.keys?.includes(key));
  };
  prune();

  /** Some keys answer what is asked of them, or count only once everything has been worked out. */
  const answer = (got: Record<string, unknown>, key: string, asked: unknown) => {
    const value = got[key];
    return typeof value === 'function' ? (value as (x: unknown) => unknown)(asked) : value;
  };
  const now = () => draw(first, attributes, props, state, fault);
  const whole = (got: Record<string, unknown>): Record<string, unknown> => ({
    ...got,
    before,
    announced,
    focusOn,
    focusIs,
    focusName: focusOn === 'part' && !is('gives the part that takes the focus no name') ? attributes.label : '',
    redraws: is('draws after each change') ? changes : 1,
  });
  const send = (key: unknown, open: boolean) => {
    if (is('sends no event')) return;
    const event: [unknown, boolean] = [key, is('sends the old state with a press') ? !open : open];
    state.events.push(event);
    if (is('sends each press twice')) state.events.push(event);
  };

  for (const input of steps.slice(1)) {
    if (input.do === 'focus') {
      const { view } = now();
      // A faulty part may show fewer steps than the case asks for: then there is nothing to reach.
      const place = view.seen[input.record!];
      if (place === undefined) continue;
      focus = { place, key: props.keys?.[place], kind: 'link' };
      [focusOn, focusIs] = [place, 'link'];
    } else if (input.do === 'read') {
      const all = whole(now().got);
      for (const key of input.of!) {
        before[key] = structuredClone(answer(all, key, (expected.before as Record<string, unknown>)[key]));
      }
    } else if (input.do === 'press') {
      const { view } = now();
      const place = view.seen[input.record!];
      if (place === undefined) continue;
      focus = { place, key: props.keys?.[place], kind: 'button' };
      [focusOn, focusIs] = [place, 'button'];
      if (!view.hasButton(place)) continue;
      state.pressed = place;
      const open = !view.isOpen(place);
      if (is('opens nothing on a press') && open) continue;
      if (is('cannot close a step again') && !open) continue;
      const key = view.ownKey(place);
      // The list that the part holds says which are open; a faulty part may invert what it means.
      const listed = key !== null ? state.opened.includes(key) : state.keyless.has(place);
      if (key === null) {
        if (listed) state.keyless.delete(place);
        else state.keyless.add(place);
        if (is('sends an event for a step without a key')) send(null, open);
      } else {
        state.opened = listed ? state.opened.filter((other) => other !== key) : [...state.opened, key];
        if (is('changes the list of the page')) state.pageList = [...state.opened];
        state.isPageList = is('changes the list of the page');
        send(key, open);
      }
      if (is('announces what it opens') && open) announced = ['opened'];
      if (is('moves the focus into what it opens') && open && view.inner(place).length) {
        [focusOn, focusIs] = [view.inner(place)[0]!, 'other'];
      }
    } else if (input.do === 'scroll') {
      state.scrolled = input.to!;
    } else if (input.do === 'set') {
      const { opened, ...lists } = (input.properties ?? {}) as Props;
      changes = Object.keys({ ...input.properties, ...input.attributes }).length;
      announced = [];
      if (input.attributes && !is('keeps the old now')) attributes = { ...attributes, ...input.attributes };
      if (input.attributes?.now && is('announces a moved now')) announced = ['now has moved'];
      const wasOpen = [...state.opened];
      const oldKeys = props.keys ?? [];
      props = { ...props, ...lists };
      if (Object.keys(lists).length) {
        // New actions or kinds leave the steps as they are (PL-12).
        const steps = Object.keys(lists).some((name) => name !== 'actions' && name !== 'kinds');
        if ((steps && !is('keeps a step without a key open by its place'))
          || is('closes a step without a key at new actions')
          || (is('closes a step without a key at new actions alone') && !('kinds' in lists))
          || (is('closes a step without a key at new kinds alone') && !('actions' in lists))) state.keyless.clear();
        if (is('closes every step when lists are set anew')) state.opened = [];
        if (is('keeps steps open by their place')) {
          state.opened = state.opened.map((key) => (oldKeys.includes(key) ? props.keys?.[oldKeys.indexOf(key)] : key));
        }
      }
      if (opened && !is('ignores what the page sets as opened')) {
        state.opened = [...opened];
        state.pageList = [...opened];
        state.isPageList = true;
        if (is('sends an event when the page opens')) {
          for (const key of opened) if (!wasOpen.includes(key)) send(key, true);
          for (const key of wasOpen) if (!opened.includes(key)) send(key, false);
        }
      }
      prune();
      if (focus) {
        const found = (props.keys ?? []).indexOf(focus.key);
        const { view } = now();
        if (is('finds steps by their place')) [focusOn, focusIs] = [focus.place, focus.kind];
        else if (found >= 0 && view.seen.includes(found)) [focusOn, focusIs] = [found, focus.kind];
        else if (found >= 0) {
          const holder = view.above(found).find((at) => view.seen.includes(at));
          [focusOn, focusIs] = holder === undefined || is('loses the focus when the page closes around it')
            ? ['other', 'other'] : [holder, 'button'];
        } else {
          focusOn = is('gives the focus to the step now at that place') ? focus.place : 'part';
          focusIs = focusOn === 'part' ? 'part' : focus.kind;
        }
      }
    }
  }

  const all = whole(now().got);
  return Object.fromEntries(vector.observeVia.map((key) => [key, answer(all, key, expected[key])]));
}
