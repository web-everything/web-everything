/**
 * A logic model of Record Range. It draws nothing: it works out, from the steps of a case, what a right part would let a
 * driver observe, or what a part with one named fault would. It proves no driver.
 */
import type { ConformanceVector } from '../schema.js';

/** The faulty samples, by the words of their lines in the harness contract. */
export const samples = [
  'gives the figure no name', 'makes two figures of one', 'shows a name that was to be hidden',
  'keeps the name from sight always', "calls the values by its own words over the page's", 'leaves the middle out of the text',
  'leaves out the unit', 'writes durations as seconds', 'writes a date in the zone of the reader',
  'writes times in the zone of the reader', 'says nothing of a zone name it does not know',
  'does not say whose zone the times are in', "says the times are the reader's in every zone", 'says no empty text',
  'draws a scale with nothing on it', 'leaves out the notes', 'reads the drawing to assistive technology',
  'hides the rows from assistive technology', 'reads host text as markup', 'takes what it cannot read for zero',
  'calls an unreadable value missing', 'takes a duration below zero', 'rolls a date that does not exist over',
  'begins the scale at zero', 'gives each row a scale of its own', 'writes no ends', 'ignores min', 'ignores max',
  'cannot read now as an end', 'stretches the scale past a given end', 'says nothing of a value outside',
  'draws no sign at the edge', 'leaves out a row with a value outside', 'takes a value at an end for outside',
  'puts a lone point at the start', 'writes both ends of one point', 'leaves middles out of the scale',
  'turns a backwards scale round', 'leaves a backwards scale without a word', 'takes an end it cannot read without a word',
  'draws an unknown scale word as log', 'draws nothing for an unknown kind', 'counts a hidden value in the scale',
  'keeps a hidden value in a tooltip', 'draws a log scale evenly', 'does not say that the scale is not even',
  'says in every row that the scale is not even', 'writes no round values', 'draws zero at the start of a log scale',
  'says nothing of a value it cannot draw', 'takes an end of zero on a log scale', 'draws dates on a log scale',
  'lets a range of one point vanish', 'turns a low above its high round', 'draws the middle in the shape of the band',
  'says nothing of a middle outside', 'moves a middle into its range', 'takes a missing end for zero',
  'draws a missing end to the edge', 'draws no open end', 'draws a middle with neither end', 'drops a row with one end',
  "leaves out the page's words", "says the page's words beside a hidden entry", 'reads only a list of absences',
  'reads only one spelling of hidden', 'says one entry once for each value', 'hides the whole row for one hidden end',
  'drops the partial count', 'writes the count of a hidden row', 'shows a count when nothing is missing',
  'stretches the scale to the mark', 'draws a mark outside at the edge', 'says nothing of a mark outside',
  'takes a mark at an end for outside', 'writes the mark without its name', 'draws the line only through rows with a band',
  'takes today in the zone of the reader', 'drops a mark it cannot read without a word', 'moves the mark with the clock',
  "holds the page's clock still", 'gives a row a tone for the mark', 'shows a tone by colour alone', 'says no tone',
  'keeps an unknown tone word', 'scrolls sideways in a narrow box', 'cuts long words short', 'keeps the words beside the band',
  'links the values too', 'writes no origin', 'follows any address', 'says nothing of a refused link', 'links a hidden name',
  'links a hidden row', 'drops the link of a row with a hidden end', 'finds the focused record by its place',
  'leaves the focus on the page', 'draws once for each list', 'does not draw again', 'draws only after a change',
  'shows a key', 'gives no places', 'names a piece of its own without x-', 'carries no names for styling',
  'leaves the reason off what it draws', 'counts the rows by the shortest list', 'reads a time without an offset',
  'links a row without a name', 'writes the count of a row with a hidden end', 'says nothing of why a name is missing',
  'writes values that differ the same', 'writes finer only what would read the same', 'stops at one step finer',
  'writes equal values finer', 'never says in words that values differ', 'does not compare the two ends',
  'does not compare a value with an end it passes',
  'does not compare a value with the start it passes', 'does not compare a value with the mark',
  'does not compare the mark with an end it passes', 'writes finer for a hidden value', 'rounds numbers to three digits',
  'leaves the offset out', 'writes the offset on every time', 'keeps the tone of a hidden row',
  'keeps the tone of a row with a hidden value',
  'looks only at the ends to drop a tone', 'drops the tone of a row with a missing value',
  'drops the tone of a row with an unreadable value', 'takes only one entry to hide a row',
  'says nothing of a mark with no row to draw', 'drops a mark with no row to draw', 'says of every mark it is not drawn',
  'says a mark is not drawn only with both ends given',
  'draws no point for a range outside the scale',
  'keeps the tone of a row with a hidden name',
  'draws the shape of the tone of a row with a hidden name',
  'keeps the tone of a hidden name in a tooltip',
  'drops the tone of a row with a missing name',
] as const;
export type Sample = (typeof samples)[number];

type Entry = { reason?: string; hidden?: boolean; text?: string } | null | undefined;
type Props = {
  labels?: (string | null)[]; lows?: unknown[]; middles?: unknown[]; highs?: unknown[]; tones?: (string | null)[];
  notes?: (string | null)[]; absences?: (Entry | Entry[])[]; labelAbsences?: Entry[];
  coverage?: ({ used: number; of: number; missing: number } | null)[]; links?: unknown[]; keys?: string[];
};
type Attrs = Record<string, string>;
interface Context { now: string; readerZone: string; width: number }
type Slot = 'low' | 'middle' | 'high';
interface Value { slot: Slot; n: number | null; why: string | null; text: string | null; hidden: boolean }

const slots: Slot[] = ['low', 'middle', 'high'];
const lists: Record<Slot, 'lows' | 'middles' | 'highs'> = { low: 'lows', middle: 'middles', high: 'highs' };
const origin = 'https://app.example';
const toneWords = ['neutral', 'info', 'success', 'warning', 'error'];

const clamp = (share: number) => Math.min(1, Math.max(0, share));
const zoneKnown = (zone: string) => {
  try { new Intl.DateTimeFormat('en', { timeZone: zone }); return true; } catch { return false; }
};
/** A moment in a zone, as `YYYY-MM-DD HH:MM`, or with its seconds. */
const inZone = (ms: number, zone: string, seconds = false) => {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(ms));
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  const minute = `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}`;
  return seconds ? `${minute}:${get('second')}` : minute;
};
/** The offset of a zone from UTC at a moment, as `+HH:MM`. */
const offsetIn = (ms: number, zone: string) => {
  const minutes = Math.round((Date.parse(`${inZone(ms, zone, true).replace(' ', 'T')}Z`) - Math.floor(ms / 1000) * 1000) / 60000);
  const size = Math.abs(minutes);
  return `${minutes < 0 ? '-' : '+'}${String(Math.floor(size / 60)).padStart(2, '0')}:${String(size % 60).padStart(2, '0')}`;
};
/** Whether the clock of the zone shows this time at another moment too. */
const comesTwice = (ms: number, zone: string) => [-60, -30, 30, 60]
  .some((minutes) => inZone(ms + minutes * 60000, zone, true) === inZone(ms, zone, true));
const duration = (seconds: number, form: string) => {
  if (form === 'clock') {
    const whole = Math.floor(seconds);
    const two = (n: number) => String(n).padStart(2, '0');
    return `${Math.floor(whole / 3600)}:${two(Math.floor((whole % 3600) / 60))}:${two(whole % 60)}`;
  }
  const units: [number, string][] = [[86400, 'd'], [3600, 'h'], [60, 'm'], [1, 's']];
  const first = units.findIndex(([size]) => seconds >= size);
  if (first < 0) return '0s';
  const [size, name] = units[first] as [number, string];
  const lead = `${Math.floor(seconds / size)}${name}`;
  const next = units[first + 1];
  return form === 'two' && next ? `${lead} ${Math.floor((seconds % size) / next[0])}${next[1]}` : lead;
};
const hides = (entry: Entry, fault?: Sample) => entry?.reason === 'hidden'
  || (entry?.hidden === true && fault !== 'reads only one spelling of hidden');
/** Plain words for the markup sample: what is left outside the angle brackets. */
const bare = (text: string) => text.split('<').map((piece, i) => (i === 0 ? piece : piece.slice(piece.indexOf('>') + 1))).join('');
const tagsIn = (text: string) => text.split('<').slice(1).map((piece) => piece.split('>')[0]?.split(' ')[0] ?? '')
  .filter((tag) => tag !== '' && !tag.startsWith('/'));

/** Everything a right or faulty part shows for one set of inputs. */
function view(attrs: Attrs, p: Props, ctx: Context, fault: Sample | undefined, expected: Record<string, unknown>) {
  const is = (sample: Sample) => fault === sample;
  const kind = attrs.kind === 'date' || attrs.kind === 'time' ? attrs.kind : 'number';
  const noKind = attrs.kind === 'money' && is('draws nothing for an unknown kind');
  const unknownZone = kind !== 'number' && attrs.zone !== undefined && !zoneKnown(attrs.zone);
  const zone = attrs.zone !== undefined && !unknownZone ? attrs.zone : ctx.readerZone;
  const log = (attrs.scale === 'log' && (kind === 'number' || is('draws dates on a log scale')))
    || (attrs.scale !== undefined && attrs.scale !== 'log' && is('draws an unknown scale word as log'));
  const dayOf = (ms: number, where: string) => Date.parse(`${inZone(ms, where).slice(0, 10)}T00:00:00Z`);
  const present = () => {
    const now = Date.parse(ctx.now);
    if (kind === 'time') return now;
    return dayOf(now, is('takes today in the zone of the reader') ? ctx.readerZone : zone);
  };
  const read = (given: unknown): number | null => {
    if (kind === 'number') {
      if (typeof given !== 'number' || !Number.isFinite(given)) return null;
      return attrs.duration !== undefined && given < 0 && !is('takes a duration below zero') ? null : given;
    }
    if (typeof given !== 'string') return null;
    if (kind === 'date') {
      if (!/^\d{4}-\d\d-\d\d$/.test(given)) return null;
      const ms = Date.parse(`${given}T00:00:00Z`);
      if (Number.isNaN(ms)) return null;
      return new Date(ms).toISOString().startsWith(given) || is('rolls a date that does not exist over') ? ms : null;
    }
    const offset = /T.*(Z|[+-]\d\d:\d\d)$/.test(given) || (is('reads a time without an offset') && given.includes('T'));
    return offset && !Number.isNaN(Date.parse(given)) ? Date.parse(given) : null;
  };
  /** The forms the values may be written in, from the short one to the finest. */
  const ladder = kind === 'time' ? ['minute', 'second']
    : kind === 'number' && attrs.duration === 'largest' ? ['largest', 'two', 'clock']
      : kind === 'number' && attrs.duration === 'two' ? ['two', 'clock'] : [attrs.duration ?? 'number'];
  const writeAt = (n: number, step: number): number | string => {
    const form = ladder[Math.min(step, ladder.length - 1)] as string;
    if (kind === 'date') {
      const shifted = is('writes a date in the zone of the reader');
      return inZone(n, shifted ? ctx.readerZone : 'UTC').slice(0, 10);
    }
    if (kind === 'time') {
      const where = is('writes times in the zone of the reader') ? ctx.readerZone : zone;
      const offset = (comesTwice(n, where) || is('writes the offset on every time')) && !is('leaves the offset out');
      return `${inZone(n, where, form === 'second')}${offset ? ` ${offsetIn(n, where)}` : ''}`;
    }
    if (attrs.duration === undefined) return is('rounds numbers to three digits') ? Math.round(n * 1000) / 1000 : n;
    return is('writes durations as seconds') ? n : duration(n, form);
  };

  const lengths = [p.labels, p.lows, p.middles, p.highs].flatMap((list) => (list ? [list.length] : []));
  const count = lengths.length === 0 ? 0
    : is('counts the rows by the shortest list') ? Math.min(...lengths) : Math.max(...lengths);
  const places = Array.from({ length: count }, (_, i) => i);
  const rows = places.map((i) => {
    const given = p.absences?.[i];
    const whole = !Array.isArray(given) && Boolean(given);
    const passedOver = whole && is('reads only a list of absences');
    const anyHidden = (Array.isArray(given) ? given : [given]).some((entry) => hides(entry, fault));
    let values: Value[] = slots.filter((slot) => slot !== 'middle' || p.middles !== undefined).map((slot) => {
      const entry = Array.isArray(given) ? given[slots.indexOf(slot)] : passedOver ? undefined : given;
      const raw = p[lists[slot]]?.[i];
      const hidden = hides(entry, fault) || (anyHidden && is('hides the whole row for one hidden end'));
      const missing = raw === undefined || raw === null || raw === '';
      let n = hidden || missing ? null : read(raw);
      let why: string | null = hidden ? 'hidden' : n !== null ? null
        : !missing ? 'unreadable' : entry?.reason === 'unknown' ? 'unknown' : 'none';
      if (why === 'unreadable' && is('takes what it cannot read for zero')) { n = 0; why = null; }
      if (why === 'unreadable' && is('calls an unreadable value missing')) why = 'none';
      if (!hidden && missing && slot !== 'middle' && is('takes a missing end for zero')) { n = 0; why = null; }
      const words = n === null && typeof entry?.text === 'string'
        && (!hidden || is("says the page's words beside a hidden entry")) && !is("leaves out the page's words")
        ? entry.text : null;
      return { slot, n, why, text: words, hidden };
    });
    const low = values.find((v) => v.slot === 'low') as Value;
    const high = values.find((v) => v.slot === 'high') as Value;
    if (low.n !== null && high.n !== null && low.n > high.n) {
      if (is('turns a low above its high round')) {
        const kept = low.n; low.n = high.n; high.n = kept;
      } else for (const v of [low, high]) { v.n = null; v.why = 'unreadable'; }
    }
    // One entry for a row with nothing left is said once.
    const once = whole && !passedOver && values.every((v) => v.n === null) && !is('says one entry once for each value');
    const said = once ? [values[0] as Value] : values;
    const nameHidden = hides(p.labelAbsences?.[i], fault);
    const name = nameHidden ? null : p.labels?.[i] ?? null;
    const wholeHidden = whole && hides(given as Entry, fault);
    // Hidden as a whole: by one entry, or value by value.
    const hidden = wholeHidden
      || (values.every((v) => v.hidden) && !is('takes only one entry to hide a row'));
    return { i, values, said, once, anyHidden, wholeHidden, hidden, name, nameHidden };
  });

  const valueOf = (row: (typeof rows)[number], slot: Slot) => row.values.find((v) => v.slot === slot)?.n ?? null;
  /** What a hidden place holds, for the faults that use it all the same. */
  const under = (row: (typeof rows)[number], slot: Slot) => {
    const value = row.values.find((v) => v.slot === slot);
    return value?.hidden ? read(p[lists[slot]]?.[row.i]) : null;
  };
  const can = (n: number | null) => n !== null && (!log || n > 0 || is('draws zero at the start of a log scale'));
  const drawnRows = rows.filter((row) => {
    const ends = [valueOf(row, 'low'), valueOf(row, 'high')].filter(can).length;
    if (is('drops a row with one end')) return ends === 2;
    return ends > 0 || (can(valueOf(row, 'middle')) && is('draws a middle with neither end'));
  });
  const extent: number[] = [];
  for (const row of drawnRows) {
    for (const slot of slots) {
      const n = valueOf(row, slot);
      if (n !== null && can(n) && !(slot === 'middle' && is('leaves middles out of the scale'))) extent.push(n);
    }
  }
  if (is('counts a hidden value in the scale')) {
    for (const row of rows) for (const slot of slots) { const n = under(row, slot); if (n !== null && can(n)) extent.push(n); }
  }

  let endFault = false;
  let markFault = false;
  const bound = (text: string | undefined, forEnd: boolean): number | null => {
    if (text === undefined) return null;
    let n: number | null;
    if (text === 'now' && kind !== 'number') n = forEnd && is('cannot read now as an end') ? null : present();
    else if (kind === 'number') n = text.trim() !== '' && Number.isFinite(Number(text)) ? Number(text) : null;
    else n = read(text);
    if (n !== null && log && n <= 0 && !is('takes an end of zero on a log scale')) n = null;
    return n;
  };
  const unreadEnd = (text: string | undefined) => text !== undefined && bound(text, true) === null;
  endFault = (unreadEnd(attrs.min) || unreadEnd(attrs.max)) && !is('takes an end it cannot read without a word');
  const min = is('ignores min') ? null : bound(attrs.min, true);
  const max = is('ignores max') ? null : bound(attrs.max, true);
  let markValue = bound(attrs.mark, false);
  if (attrs.mark !== undefined && markValue === null) markFault = !is('drops a mark it cannot read without a word');

  if (is('stretches the scale to the mark') && markValue !== null) extent.push(markValue);
  if (is('begins the scale at zero') && kind === 'number' && !log) extent.push(0);
  let start: number | null = min ?? (extent.length ? Math.min(...extent) : null);
  let end: number | null = max ?? (extent.length ? Math.max(...extent) : null);
  if (is('stretches the scale past a given end') && extent.length) {
    if (start !== null) start = Math.min(start, ...extent);
    if (end !== null) end = Math.max(end, ...extent);
  }
  const backwards = (min !== null || max !== null) && start !== null && end !== null && !(end > start);
  if (backwards && is('turns a backwards scale round') && start !== null && end !== null) {
    const kept: number = start; start = Math.min(kept, end); end = Math.max(kept, end);
    if (start === end) end = start + 1;
  }
  const unusable = backwards && !is('turns a backwards scale round');
  const scaleFault = endFault || (unusable && !is('leaves a backwards scale without a word'));

  const even = !log || is('draws a log scale evenly');
  const placeOn = (n: number, from: number, to: number) => {
    if (from === to) return n === from ? (is('puts a lone point at the start') ? 0 : 0.5) : n < from ? -1 : 2;
    if (even) return (n - from) / (to - from);
    if (n <= 0) return 0;
    return (Math.log(n) - Math.log(from)) / (Math.log(to) - Math.log(from));
  };
  const drawing = !unusable && !noKind && start !== null && end !== null && drawnRows.length > 0;
  const outside = (n: number) => start !== null && end !== null && (n < start || n > end
    || (is('takes a value at an end for outside') && start !== end && (n === start || n === end)));
  const due = (key: string, record: number) =>
    (expected[key] as [number, ...number[]][] | undefined)?.find((one) => one[0] === record);
  const near = (got: number, wanted: number | undefined) => (wanted !== undefined && Math.abs(got - wanted) <= 0.01
    ? wanted : Math.round(got * 100) / 100);

  const drawn: [number, number, number][] = [];
  const points: [number, number][] = [];
  const openEnds: [number, string][] = [];
  const cutEnds: [number, string][] = [];
  const middles: [number, number][] = [];
  const markPlaces: number[] = [];
  if (drawing && start !== null && end !== null) {
    for (const row of drawnRows) {
      const values = slots.map((slot) => valueOf(row, slot));
      if (is('leaves out a row with a value outside') && values.some((n) => n !== null && outside(n))) continue;
      markPlaces.push(row.i);
      // A scale of its own: the row's own ends stand at its two edges.
      const own = values.filter(can) as number[];
      const from = is('gives each row a scale of its own') ? Math.min(...own) : start;
      const to = is('gives each row a scale of its own') ? Math.max(...own) : end;
      let low = can(values[0] as number | null) ? values[0] as number : null;
      let high = can(values[2] as number | null) ? values[2] as number : null;
      const middle = can(values[1] as number | null) ? values[1] as number : null;
      const share = (n: number) => clamp(placeOn(n, from, to));
      const open = low === null ? 'low' : high === null ? 'high' : null;
      if (low !== null && high !== null || (is('draws a missing end to the edge') && (low ?? high) !== null)) {
        low ??= from;
        high ??= to;
        const a = share(low);
        const b = share(high);
        if (low === high || a === b) {
          if (!(is('lets a range of one point vanish') && low === high)
            && !(is('draws no point for a range outside the scale') && (high < from || low > to))) {
            points.push([row.i, near(a, due('points', row.i)?.[1])]);
          }
        } else {
          const wanted = due('drawn', row.i);
          drawn.push([row.i, near(a, wanted?.[1]), near(b, wanted?.[2])]);
        }
      } else if ((low ?? high) !== null) {
        const a = share((low ?? high) as number);
        points.push([row.i, near(a, due('points', row.i)?.[1])]);
      }
      if (open && (low ?? high) !== null && !is('draws no open end') && !is('draws a missing end to the edge')) {
        openEnds.push([row.i, open]);
      }
      if (middle !== null) {
        let at = middle;
        if (is('moves a middle into its range')) at = Math.min(high ?? at, Math.max(low ?? at, at));
        const a = share(at);
        middles.push([row.i, near(a, due('middles', row.i)?.[1])]);
      }
      if (!is('draws no sign at the edge')) {
        const own = values.filter((n): n is number => n !== null && can(n) && outside(n));
        if (own.some((n) => n <= from)) cutEnds.push([row.i, 'start']);
        if (own.some((n) => n >= to)) cutEnds.push([row.i, 'end']);
      }
    }
  }
  const shown = drawing && markPlaces.length > 0;

  const uneven = !even && shown;
  const ticks = ((expected.ticksAt as [number, number][] | undefined) ?? []).filter(([value, at]) => {
    const round = attrs.duration !== undefined ? [1, 60, 3600, 86400].includes(value) : Math.log10(value) % 1 === 0;
    return shown && uneven && round && start !== null && end !== null && value >= start && value <= end
      && Math.abs(placeOn(value, start, end) - at) <= 0.01 && !is('writes no round values');
  });

  let markAt: number | null = null;
  let markOutside = false;
  if (markValue !== null && shown && start !== null && end !== null) {
    if (log && markValue <= 0) markFault = true;
    else {
      const out = markValue < start || markValue > end
        || (is('takes a mark at an end for outside') && (markValue === start || markValue === end));
      markOutside = out && !is('says nothing of a mark outside');
      const share = clamp(placeOn(markValue, start, end));
      if (!out || is('draws a mark outside at the edge')) markAt = near(share, expected.markAt as number | undefined);
    }
  }
  // The pairs that stand together and differ: each is set in the finest form that any of them needs.
  const pairs: { where: number | 'ends' | 'mark'; a: number; b: number }[] = [];
  const pair = (where: number | 'ends' | 'mark', a: number, b: number) => {
    if (a !== b || is('writes equal values finer')) pairs.push({ where, a, b });
  };
  const ends = shown && start !== null && end !== null ? { start, end } : null;
  if (ends && !is('does not compare the two ends')) pair('ends', ends.start, ends.end);
  const passed = (where: number | 'mark', n: number) => {
    if (ends && n < ends.start && !is('does not compare a value with the start it passes')) pair(where, n, ends.start);
    if (ends && n > ends.end) pair(where, n, ends.end);
  };
  for (const row of rows) {
    const values = slots.flatMap((slot) => {
      const n = valueOf(row, slot) ?? (is('writes finer for a hidden value') ? under(row, slot) : null);
      return n === null ? [] : [n];
    });
    values.forEach((a, i) => values.slice(i + 1).forEach((b) => pair(row.i, a, b)));
    for (const n of values) {
      if (!is('does not compare a value with an end it passes')) passed(row.i, n);
      if (markValue !== null && !is('does not compare a value with the mark')) pair(row.i, n, markValue);
    }
  }
  if (markValue !== null && !is('does not compare the mark with an end it passes')) passed('mark', markValue);
  const alike = (one: { a: number; b: number }, step: number) => writeAt(one.a, step) === writeAt(one.b, step);
  const finest = is('stops at one step finer') ? Math.min(1, ladder.length - 1) : ladder.length - 1;
  let step = 0;
  while (!is('writes values that differ the same') && step < finest && pairs.some((one) => alike(one, step))) step += 1;
  const differSaid = is('never says in words that values differ') || is('writes values that differ the same') ? []
    : [...new Set(pairs.filter((one) => one.a !== one.b && alike(one, step)).map((one) => one.where))]
      // Rows first, then the mark, then the ends.
      .sort((a, b) => [a, b].map((one): number => (one === 'ends' ? 2 : one === 'mark' ? 1 : 0)).reduce((x, y) => x - y));
  const write = (n: number) => (is('writes finer only what would read the same')
    ? writeAt(n, pairs.some((one) => (one.a === n || one.b === n) && alike(one, 0)) ? step : 0) : writeAt(n, step));
  const noRow = count > 0 && !shown && markValue !== null;
  const markSaid = markValue === null || (noRow && is('drops a mark with no row to draw')) ? null
    : [is('writes the mark without its name') ? null : attrs['mark-label'] ?? null, write(markValue)];

  const speaks = (row: (typeof rows)[number]) => row.said
    .filter((v) => !(v.slot === 'middle' && is('leaves the middle out of the text')));
  const textRows = rows.map((row) => [row.name, ...speaks(row).map((v) => (v.n === null ? null : write(v.n)))]);
  const namedAs = rows.map((row) => (row.once ? [] : speaks(row)
    .map((v) => (is("calls the values by its own words over the page's") ? v.slot : attrs[`${v.slot}-label`] ?? v.slot))));
  const whyNot = rows.flatMap((row) => speaks(row).flatMap((v) => (v.why ? [v.why] : [])));
  const absenceTexts = rows.map((row) => speaks(row).flatMap((v) => (v.text !== null ? [v.text] : [])));
  const tones = rows.map((row) => {
    // A tone can give a hidden value away, so any hidden value takes it.
    const endHidden = row.values.some((v) => v.slot !== 'middle' && v.hidden);
    const keeps = row.hidden ? is('keeps the tone of a hidden row')
      : is('keeps the tone of a row with a hidden value') || (is('looks only at the ends to drop a tone') && !endHidden);
    if ((row.hidden || row.anyHidden) && !keeps) return null;
    // A hidden name takes the tone with it (RV-2); a name missing for another reason leaves it.
    if (row.nameHidden && !is('keeps the tone of a row with a hidden name')) return null;
    if (row.name === null && !row.nameHidden && is('drops the tone of a row with a missing name')) return null;
    if (!row.anyHidden && row.values.some((v) => (v.why === 'none' && is('drops the tone of a row with a missing value'))
      || (v.why === 'unreadable' && is('drops the tone of a row with an unreadable value')))) return null;
    const given = p.tones?.[row.i];
    if (given && (toneWords.includes(given) || is('keeps an unknown tone word'))) return given;
    const inside = markValue !== null && (valueOf(row, 'low') ?? Infinity) <= markValue
      && markValue <= (valueOf(row, 'high') ?? -Infinity);
    return inside && is('gives a row a tone for the mark') ? 'warning' : null;
  });
  const covered = rows.map((row) => {
    const c = p.coverage?.[row.i];
    if (!c || is('drops the partial count')) return null;
    const oneEnd = row.anyHidden && !row.wholeHidden && is('writes the count of a row with a hidden end');
    if (row.anyHidden && !oneEnd && !is('writes the count of a hidden row')) return null;
    return c.missing > 0 || is('shows a count when nothing is missing') ? [c.used, c.of] : null;
  });
  const notes = rows.map((row) => (is('leaves out the notes') ? null : p.notes?.[row.i] ?? null));

  const links = rows.map((row) => {
    const given = p.links?.[row.i];
    const none = { target: null as string | null, refused: false, shownOrigin: null as string | null, address: null as string | null };
    const dropped = is('drops the link of a row with a hidden end') && row.anyHidden && !row.hidden;
    if (row.nameHidden && is('links a hidden name')) return { ...none, target: new URL(String(given), origin).href };
    if (row.hidden && is('links a hidden row') && given) return { ...none, target: new URL(String(given), origin).href };
    const named = row.name !== null || (!row.nameHidden && is('links a row without a name'));
    if (!named || row.hidden || dropped || given === undefined || given === null || given === '') return none;
    const url = typeof given === 'string' ? new URL(given, `${origin}/list`) : null;
    const safe = url && (url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password;
    if (url && (safe || is('follows any address'))) {
      return {
        ...none, target: url.href,
        shownOrigin: url.origin !== origin && !is('writes no origin') ? url.origin : null,
      };
    }
    return { ...none, refused: !is('says nothing of a refused link') };
  });

  const said = [
    attrs.label ?? '', ...textRows.flat(), ...namedAs.flat(), ...absenceTexts.flat(), ...notes, ...covered.flat(),
    ...(markSaid ?? []), ...links.flatMap((l) => [l.target, l.shownOrigin]),
    ...(count === 0 && !is('says no empty text') ? [attrs.empty ?? ''] : []),
    ...tones,
  ].filter((part) => part !== null && part !== undefined).map(String);
  const visible = said.map((text) => (is('reads host text as markup') ? bare(text) : text)).join('\n');
  const hiddenNumbers = rows.flatMap((row) => slots
    .filter((slot) => row.values.some((v) => v.slot === slot && v.hidden))
    .map((slot) => String(p[lists[slot]]?.[row.i] ?? '')));
  const everywhere = [
    visible,
    ...(is('keeps a hidden value in a tooltip') ? hiddenNumbers : []),
    ...(is('keeps a hidden value in a tooltip') ? rows.flatMap((row) => (row.nameHidden ? [String(p.labels?.[row.i])] : [])) : []),
    ...(is('shows a key') ? p.keys ?? [] : []),
    ...(is('keeps the tone of a hidden name in a tooltip') ? rows.flatMap((row) => (row.nameHidden ? [p.tones?.[row.i] ?? ''] : [])) : []),
  ].join('\n');
  const want = (key: string) => (expected[key] as string[] | undefined) ?? [];
  const absent = rows.filter((row) => speaks(row).some((v) => v.why));
  const linked = links.filter((l) => l.target !== null);

  return {
    rows: textRows,
    namedAs,
    unitsSaid: rows.map((row) => speaks(row).map(() => (is('leaves out the unit') ? null : attrs.unit ?? null))),
    rowNotes: notes,
    nameReasons: is('says nothing of why a name is missing') ? []
      : rows.flatMap((row) => (row.name === null ? [row.nameHidden ? 'hidden' : 'none'] : [])),
    figures: is('makes two figures of one') ? 2 : 1,
    figureName: is('gives the figure no name') ? null : attrs.label ?? null,
    captionShown: attrs.label !== undefined && !is('keeps the name from sight always')
      && (attrs['caption-hidden'] === undefined || is('shows a name that was to be hidden')),
    endsSaid: !shown || is('writes no ends') || start === null || end === null ? []
      : start === end && !is('writes both ends of one point') ? [write(start)] : [write(start), write(end)],
    saysUnknownZone: unknownZone && !is('says nothing of a zone name it does not know'),
    saysReaderZone: (unknownZone && !is('does not say whose zone the times are in'))
      || (kind === 'time' && is("says the times are the reader's in every zone")),
    drawing: shown || (count === 0 && is('draws a scale with nothing on it')),
    text: want('text').filter((text) => visible.includes(text)),
    noText: want('noText').filter((text) => !visible.includes(text)),
    nowhere: want('nowhere').filter((text) => !everywhere.includes(text)),
    covered,
    drawingHidden: !is('reads the drawing to assistive technology'),
    textRead: is('hides the rows from assistive technology') ? [] : want('textRead').filter((text) => visible.includes(text)),
    noElement: want('noElement').filter((tag) => !(is('reads host text as markup') && said.flatMap(tagsIn).includes(tag))),
    whyNot,
    points,
    drawn,
    openEnds,
    cutEnds,
    middles,
    outsideSaid: rows.map((row) => speaks(row)
      .filter((v) => v.n !== null && drawing && can(v.n) && outside(v.n) && !is('says nothing of a value outside'))
      .map((v) => v.slot)),
    middleOutsideSaid: rows.map((row) => {
      const middle = valueOf(row, 'middle');
      const low = valueOf(row, 'low');
      const high = valueOf(row, 'high');
      return middle !== null && !is('says nothing of a middle outside')
        && ((low !== null && middle < low) || (high !== null && middle > high));
    }),
    notDrawnSaid: rows.map((row) => speaks(row)
      .filter((v) => log && v.n !== null && v.n <= 0 && !is('says nothing of a value it cannot draw'))
      .map((v) => v.slot)),
    absenceTexts,
    rowPlaces: is('gives no places') ? [] : places,
    markPlaces: is('gives no places') ? [] : markPlaces,
    markSaid,
    markAt,
    markRows: markAt === null ? []
      : is('draws the line only through rows with a band') ? drawn.map((one) => one[0]) : places,
    saysMarkOutside: markOutside,
    saysMarkFault: markFault,
    saysMarkNotDrawn: is('says of every mark it is not drawn') ? markValue !== null
      : noRow && !is('says nothing of a mark with no row to draw') && !is('drops a mark with no row to draw')
        && !(is('says a mark is not drawn only with both ends given') && (min === null || max === null)),
    differSaid,
    saysScaleFault: scaleFault,
    unevenSaid: !uneven || is('does not say that the scale is not even') ? 0
      : is('says in every row that the scale is not even') ? count : 1,
    ticksAt: ticks,
    marksSeen: !is('lets a range of one point vanish') || !rows.some((row) => valueOf(row, 'low') === valueOf(row, 'high')
      && valueOf(row, 'low') !== null),
    middleByShape: !is('draws the middle in the shape of the band'),
    toneSaid: tones.map((tone) => (is('says no tone') ? null : tone)),
    toneSeen: !is('shows a tone by colour alone'),
    looksToned: rows.map((row) => (tones[row.i] ?? null) !== null || (row.nameHidden && Boolean(p.tones?.[row.i])
      && is('draws the shape of the tone of a row with a hidden name'))),
    tonesMarked: rows.map((row) => [markPlaces.includes(row.i) ? tones[row.i] ?? null : null, tones[row.i] ?? null]),
    sideways: ctx.width <= 320 && is('scrolls sideways in a narrow box'),
    wordsWhole: !(ctx.width <= 320 && is('cuts long words short')),
    wordsOver: !(ctx.width <= 320 && is('keeps the words beside the band')),
    linkTargets: linked.map((l) => l.target),
    linkNames: rows.flatMap((row) => (links[row.i]?.target ? [
      is('links the values too') ? [row.name, ...textRows[row.i]?.slice(1) ?? []].join(' ') : row.name,
    ] : [])),
    originsShown: links.map((l) => l.shownOrigin),
    refusedSaid: links.map((l) => l.refused),
    piecesHeld: is('carries no names for styling') ? [] : want('piecesHeld'),
    foreignPieces: is('names a piece of its own without x-') ? ['band'] : [],
    missingOn: absent.map((row) => {
      const why = speaks(row).find((v) => v.why)?.why ?? null;
      return [why, is('leaves the reason off what it draws') ? null : why];
    }),
    // What the scale and the drawing are made of, to set two builds side by side.
    geometry: JSON.stringify([start, end, drawn, points, middles, openEnds]),
  };
}

export function runVector(vector: ConformanceVector, fault?: Sample): Record<string, unknown> {
  const steps = vector.steps as unknown as (Context & { do: string; attributes: Attrs; properties: Props; of?: string[]; record?: number })[];
  const expected = vector.expect as Record<string, unknown>;
  const first = steps[0] as (typeof steps)[number];
  const ctx: Context = { now: first.now, readerZone: first.readerZone, width: first.width };
  const is = (sample: Sample) => fault === sample;
  let props = first.properties;
  let got: Record<string, unknown> = view(first.attributes, props, ctx, fault, expected);
  if (is('draws only after a change') && steps.length === 1) got = view(first.attributes, {}, ctx, fault, expected);
  let before: Record<string, unknown> = {};
  let focused: number | null = null;
  let clock = ctx.now;
  let focusOn: number | string | null = null;
  let redraws = 0;
  for (const step of steps.slice(1)) {
    if (step.do === 'read') {
      // The expected values of a first reading stand under `before`, so the places are rounded against those.
      const wanted = expected.before as Record<string, unknown>;
      const read = view(first.attributes, is('draws only after a change') ? {} : props, ctx, fault, wanted) as Record<string, unknown>;
      before = Object.fromEntries((step.of ?? []).map((key) => [key, read[key]]));
    } else if (step.do === 'focus') {
      focused = step.record ?? null;
    } else if (step.do === 'clock') {
      if (!is("holds the page's clock still")) clock = step.now;
      if (is('moves the mark with the clock')) got = view(first.attributes, props, { ...ctx, now: step.now }, fault, expected);
    } else if (step.do === 'set') {
      const old = props;
      props = { ...props, ...step.properties };
      if (!is('does not draw again')) got = view(first.attributes, props, ctx, fault, expected);
      redraws = is('does not draw again') ? 0 : is('draws once for each list') ? Object.keys(step.properties).length : 1;
      if (focused !== null) {
        const key = old.keys?.[focused];
        const now = (props.keys ?? []).indexOf(key as string);
        focusOn = is('finds the focused record by its place') ? focused : now >= 0 ? now : 'part';
        if (is('leaves the focus on the page')) focusOn = 'other';
      }
    }
  }
  // A second build of the case where each value that an entry hides is null.
  const nulled: Props = structuredClone(props);
  for (const slot of slots) {
    const list = nulled[lists[slot]];
    list?.forEach((_, i) => {
      const given = nulled.absences?.[i];
      const entry = Array.isArray(given) ? given[slots.indexOf(slot)] : given;
      if (hides(entry)) list[i] = null;
    });
  }
  const second = view(first.attributes, nulled, ctx, fault, expected);
  const all: Record<string, unknown> = {
    ...got,
    scaleKept: got.geometry === second.geometry,
    before,
    clock,
    focusOn,
    focusName: focusOn === 'part' ? first.attributes.label ?? null : null,
    redraws,
  };
  return Object.fromEntries(vector.observeVia.map((key) => [key, all[key]]));
}
