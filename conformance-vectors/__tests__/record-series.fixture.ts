/**
 * A logic model of the small form of Record Series. It draws nothing: it works out, from the inputs of a case,
 * what a right part would let a driver observe, or what a part with one named fault would. It proves no driver.
 */
import type { ConformanceVector } from '../schema.js';

/** The faulty samples, by the words of their line in the harness contract. */
export const samples = [
  'draws axis labels', 'adds a table of values', 'takes the focus', 'draws at the height of a full chart',
  'hides the drawing from assistive technology', 'marks no places', 'draws steps that were not asked for',
  'breaks the line although no silence was given', 'names no value', 'names no time', 'names a time without its date',
  'names every value', 'takes the last in the list as the latest', 'joins in list order',
  'gives an older value as the latest', 'leaves out the last value when the newest is missing',
  "writes its own number over the host's wording", 'leaves the limit out of the name', 'never draws the limit',
  'always draws the limit', 'measures three times from the highest value', 'drops a limit without a word',
  'draws the limit like the readings', 'draws nothing when the limit cannot be read',
  'starts the scale at the lowest value unasked', 'ignores from-lowest', 'does not say where a raised scale starts',
  'draws nothing when all values are the same', 'joins across a missing value', 'says nothing of missing readings',
  'gives no reason', 'joins across a long silence', 'does not say that there are times without readings',
  'slopes between steps', 'holds the last value to the end of the period', 'ignores until',
  'draws past the end of the period', 'ends a held value at its own reading before a missing one',
  'holds a value longer than the silence', 'lets until carry a value past the silence',
  'breaks steps although no silence was given', 'leaves readings out without a word',
  'draws readings outside the period', 'draws a line over a period it cannot read',
  'ignores an unreadable silence or until', 'draws an image of nothing', 'says nothing when there is nothing',
  'draws two series as one line', 'takes the last readable reading as the newest', 'names a limit that is not drawn',
  'writes its words over the line', 'hides its words from assistive technology', 'takes a silence of zero as none',
  'names both times without saying that the newest has no value', 'shows a hidden value',
  'takes a hidden value that cannot be read for an unreadable one',
  'makes each reading an image of its own', 'draws ticks without text', 'takes an endless silence as given',
  'takes a number that is not finite as a reading', 'leaves zero out when all readings are below it',
  'pins the limit to the top', 'scales by a hidden value', 'calls every missing reading hidden',
  'draws a reading without a time', 'draws the line under its message', 'never draws again',
  'spaces the readings evenly', 'takes every entry of series for another series',
  'reads an empty limit as zero', 'calls an empty limit unreadable',
  'calls an unreadable newest reading missing', 'names what a hidden reading would show',
  'ignores domain-max', 'draws a value above domain-max outside the drawing', 'says nothing of values above domain-max',
  'draws a limit above domain-max', 'draws nothing when domain-max cannot be read',
  'takes a domain-max it cannot read as zero',
  'uses a domain-max that is not above the start', 'does not warn of a domain-max it cannot use',
  'measures three times also under a domain-max', 'takes in zero above a domain-max below zero',
  'looks only at the first of several entries',
  'does not say that a domain-max below zero leaves zero out', 'draws a limit below the start under a domain-max',
  'names a reading after the period as the latest', 'takes a time without an offset as UTC', 'takes every offset for UTC',
  'carries a value from before the start into the period', 'says nothing unless the page gives the words',
  "writes times in UTC whatever the zone", "writes times in the reader's zone over the zone it is given",
  'writes every time with the clock offset of the start of the period',
  'places readings by the clock of the zone', 'measures the silence by the clock of the zone',
  'reads only a time that ends in Z', 'looks at until only where it draws steps', 'takes a silence below zero as none',
  'reads a limit of blanks as zero', 'calls a limit of blanks unreadable', 'calls a reason it does not know unknown',
  'writes a time as the list writes it when no zone is given', 'looks only at the last of several entries',
  'leaves out a reading at the end of the period', 'places readings by the clock written in their times',
] as const;
export type Sample = (typeof samples)[number];

type Absence = { reason?: string; hidden?: boolean } | null;

/** Right parts that are built another way. They must pass every case too. */
export const rightKinds = ['margins and whole pixels', 'names the lowest and highest value'] as const;
export type RightKind = (typeof rightKinds)[number];

/** A time is a date and time with an offset. */
const offset = /(Z|[+-]\d\d:?\d\d)$/;
const iso = (ms: number) => new Date(ms).toISOString().replace('.000Z', 'Z');
/** What a clock in `zone` shows at the instant `ms`, as if it were UTC: `2026-03-08T03:30`. */
const clock = (ms: number, zone: string) => {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  }).formatToParts(ms);
  const of = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  return `${of('year')}-${of('month')}-${of('day')}T${of('hour')}:${of('minute')}`;
};
/** How far the clock of `zone` is ahead of UTC at that instant, in ms. */
const ahead = (ms: number, zone: string) => Date.parse(`${clock(ms, zone)}Z`) - Math.floor(ms / 60_000) * 60_000;
const within = (read: number, due: number | undefined, by: number) =>
  due !== undefined && Math.abs(read - due) <= by ? due : read;

export function runVector(vector: ConformanceVector, fault?: Sample, kind?: RightKind): Record<string, unknown> {
  const step = vector.steps[0] as unknown as {
    readerZone?: string;
    attributes: Record<string, string>;
    properties: {
      times: string[]; values: unknown[]; texts?: string[]; series?: string[];
      absences?: (Absence | Absence[])[];
    };
  };
  const a = step.attributes;
  const is = (sample: Sample) => fault === sample;
  // A later step may set the lists anew.
  const later = is('never draws again') ? [] : vector.steps.slice(1) as unknown as (typeof step)[];
  const p = later.reduce((now, next) => ({ ...now, ...next.properties }), step.properties);
  const has = (name: string) => a[name] !== undefined;
  const readTime = (text: string | undefined) => {
    if (text === undefined) return NaN;
    if (offset.test(text)) {
      if (is('reads only a time that ends in Z') && !text.endsWith('Z')) return NaN;
      return Date.parse(is('takes every offset for UTC') ? text.replace(offset, 'Z') : text);
    }
    return is('takes a time without an offset as UTC') ? Date.parse(`${text}Z`) : NaN;
  };
  /** The zone in which the times are to be written (RV-12), and the one in which this part writes them. */
  const dueZone = a.zone ?? step.readerZone ?? 'UTC';
  const zone = is('writes times in UTC whatever the zone') ? 'UTC'
    : is("writes times in the reader's zone over the zone it is given") ? step.readerZone ?? dueZone : dueZone;
  const writeTime = (ms: number) => {
    const listed = a.zone === undefined && is('writes a time as the list writes it when no zone is given')
      ? p.times.find((text) => Date.parse(text) === ms) : undefined;
    if (listed !== undefined) return listed.slice(0, 16);
    return is('writes every time with the clock offset of the start of the period')
      ? new Date(ms + ahead(readTime(a.from), zone)).toISOString().slice(0, 16) : clock(ms, zone);
  };
  const stepped = has('stepped');
  const fromLowest = has('from-lowest') && !is('ignores from-lowest');

  const badPeriod = !(readTime(a.from) <= readTime(a.to));
  const endless = Number(a.silence) === Infinity;
  const badSilence = has('silence') && !(Number(a.silence) > 0 && (!endless || is('takes an endless silence as given')));
  const zeroSilence = badSilence && Number(a.silence) === 0;
  const belowZero = badSilence && Number.isFinite(Number(a.silence)) && Number(a.silence) < 0;
  const badUntil = has('until') && !Number.isFinite(readTime(a.until)) &&
    !(!stepped && is('looks at until only where it draws steps'));
  const refused = (badPeriod && !is('draws a line over a period it cannot read')) ||
    (zeroSilence && !is('takes a silence of zero as none')) ||
    (((badSilence && !zeroSilence && !(belowZero && is('takes a silence below zero as none'))) || badUntil) &&
      !is('ignores an unreadable silence or until'));
  const from = badPeriod ? -Infinity : readTime(a.from);
  const to = badPeriod ? readTime(p.times[p.times.length - 1]) : readTime(a.to);

  /** The first entry of a place, and whether any entry there says hidden. */
  const entriesAt = (place: number) => {
    const raw = p.absences?.[place];
    const given = Array.isArray(raw) ? raw : [raw];
    const entries = is('looks only at the first of several entries') ? given.slice(0, 1)
      : is('looks only at the last of several entries') ? given.slice(-1) : given;
    return { absence: entries[0], says: entries.some((one) => one?.hidden === true || one?.reason === 'hidden') };
  };
  const all = p.values.map((given, place) => {
    const { absence, says } = entriesAt(place);
    const hidden = says && !is('shows a hidden value')
      && !(typeof given === 'string' && given !== '' && is('takes a hidden value that cannot be read for an unreadable one'));
    const value = hidden || given === '' ? null : given;
    const readable = typeof value === 'number' &&
      (Number.isFinite(value) || is('takes a number that is not finite as a reading'));
    return {
      place,
      time: readTime(p.times[place]),
      value: readable ? (value as number) : null,
      unreadable: value !== null && !readable,
      reason: hidden || is('calls every missing reading hidden')
        ? 'hidden'
        : absence?.reason === 'unknown' || (absence?.reason && is('calls a reason it does not know unknown'))
          ? 'unknown' : 'none',
      text: p.texts?.[place],
    };
  });
  // A reading with no time it can read has no place, so also such a part cannot draw it.
  const inside = all.filter((r) => (r.time >= from && (is('leaves out a reading at the end of the period') ? r.time < to : r.time <= to))
    || (is('draws readings outside the period') && Number.isFinite(r.time)));
  const leftOut = all.length - inside.length + inside.filter((r) => r.unreadable).length;
  const missing = inside.filter((r) => r.value === null && !r.unreadable);
  const ordered = is('joins in list order') ? inside : [...inside].sort((x, y) => x.time - y.time);
  const kinds = is('takes every entry of series for another series') ? (p.series ?? []).length : new Set(p.series ?? []).size;
  const twoSeries = kinds > 1 && !is('draws two series as one line');
  const drawable = ordered.filter((r) => r.value !== null);
  const values = drawable.map((r) => r.value as number);
  const lowest = values.length ? Math.min(...values) : 0;
  const highest = values.length ? Math.max(...values) : 0;
  const blankLimit = a.limit?.trim() === '';
  const emptyText = a.limit === '';
  /** A blank or empty limit that this part reads as something: as zero, or as one it cannot read. */
  const asZero = blankLimit && is(emptyText ? 'reads an empty limit as zero' : 'reads a limit of blanks as zero');
  const asUnread = blankLimit && is(emptyText ? 'calls an empty limit unreadable' : 'calls a limit of blanks unreadable');
  const noLimit = a.limit === undefined || (blankLimit && !asZero && !asUnread);
  const limit = noLimit ? undefined : asUnread ? NaN : Number(a.limit);
  const badLimit = limit !== undefined && !Number.isFinite(limit);
  const nothing = refused || twoSeries || !drawable.length ||
    (badLimit && is('draws nothing when the limit cannot be read')) ||
    (a['domain-max'] !== undefined && !Number.isFinite(Number(a['domain-max'])) && is('draws nothing when domain-max cannot be read')) ||
    (fromLowest && lowest === highest && is('draws nothing when all values are the same'));
  const image = !nothing || (!twoSeries && !refused && is('draws an image of nothing'));

  const silence = a.silence === undefined || badSilence ? undefined : Number(a.silence) * 1000;
  type Stroke = { places: number[]; start: number; end: number };
  const strokes: Stroke[] = [];
  let stroke: Stroke | null = null;
  let before: number | null = null;
  let quietSeen = false;
  // With steps, the latest time to which the value read at `read` may be held.
  const limitOfHold = (read: number) =>
    silence === undefined || is('holds a value longer than the silence') ? Infinity : read + silence;
  for (const r of nothing ? [] : ordered) {
    if (r.value === null) {
      if (!is('joins across a missing value')) {
        if (stroke && stepped && !is('ends a held value at its own reading before a missing one')) {
          stroke.end = Math.min(r.time, limitOfHold(before as number));
        }
        stroke = null;
        before = null;
      }
      continue;
    }
    const quiet = before === null ? 0 : r.time - before +
      (is('measures the silence by the clock of the zone') ? ahead(r.time, dueZone) - ahead(before, dueZone) : 0);
    const silent =
      (!stepped && silence !== undefined && quiet > silence && !is('joins across a long silence')) ||
      (stepped && before !== null && r.time > limitOfHold(before));
    const breaks = silent ||
      (silence === undefined && quiet > 1_800_000 && is('breaks the line although no silence was given')) ||
      (silence === undefined && stepped && quiet > 3_600_000 && is('breaks steps although no silence was given'));
    if (silent) quietSeen = true;
    if (stroke && breaks && stepped && before !== null) stroke.end = Math.min(r.time, limitOfHold(before));
    if (!stroke || breaks) strokes.push((stroke = { places: [], start: r.time, end: r.time }));
    stroke.places.push(r.place);
    stroke.end = r.time;
    before = r.time;
  }
  if (stepped && stroke) {
    const until = a.until && !badUntil && !is('ignores until') ? readTime(a.until) : undefined;
    if (is('holds the last value to the end of the period')) stroke.end = to;
    else if (until !== undefined && until > stroke.end) {
      const held = is('lets until carry a value past the silence') ? until : Math.min(until, limitOfHold(before as number));
      // The silence ended the line before `until`.
      if (held < Math.min(until, to)) quietSeen = true;
      stroke.end = is('draws past the end of the period') ? held : Math.min(held, to);
    }
  }

  // A value from before the period, held level from its start.
  const first = strokes[0];
  if (first && stepped && is('carries a value from before the start into the period') &&
    all.some((r) => r.time < from && r.value !== null)) first.start = from;

  const raised = fromLowest || is('starts the scale at the lowest value unasked');
  const base = raised ? lowest : Math.min(0, lowest);
  const far = is('measures three times from the highest value')
    ? Math.abs(highest)
    : Math.max(Math.abs(lowest), Math.abs(highest));
  // A top that the page fixes, when it can be read and is above the start of the scale.
  const askedTop = a['domain-max'] === undefined || a['domain-max'].trim() === '' || is('ignores domain-max')
    ? undefined : Number(a['domain-max']);
  const unreadTop = askedTop !== undefined && !Number.isFinite(askedTop);
  const lowTop = askedTop !== undefined && !unreadTop && !(askedTop > base);
  const fixed = unreadTop && is('takes a domain-max it cannot read as zero') ? 0 : unreadTop || (lowTop && !is('uses a domain-max that is not above the start')) ? undefined : askedTop;
  const warned = (unreadTop || lowTop) && !is('does not warn of a domain-max it cannot use')
    && !(lowTop && is('uses a domain-max that is not above the start'));
  const above = fixed === undefined ? 0 : values.filter((value) => value > fixed).length;
  // Under a fixed top a limit cannot press the readings together: between the start and the top it is always drawn, and
  // outside the scale never. The three times rule is for a scale that the part finds itself.
  const near = limit !== undefined && Math.abs(limit) <= far * 3;
  const fits = limit !== undefined && !badLimit && (fixed === undefined
    ? !(raised && limit < base) && near
    : (limit >= base || is('draws a limit below the start under a domain-max'))
      && (limit <= fixed || is('draws a limit above domain-max'))
      && (near || !is('measures three times also under a domain-max')));
  const limitDrawn = !nothing && !is('never draws the limit') && (is('always draws the limit') ? limit !== undefined : fits);

  const upTo = is('names a reading after the period as the latest') ? all.filter((r) => r.time >= from) : inside;
  const candidates = is('takes the last readable reading as the newest') ? upTo.filter((r) => !r.unreadable) : upTo;
  const latest = is('takes the last in the list as the latest')
    ? inside[inside.length - 1]
    : [...candidates].sort((x, y) => x.time - y.time).pop();
  const lastValued = [...drawable].sort((x, y) => x.time - y.time).pop();
  const shown = latest?.value !== null ? latest : lastValued;
  const words = (r: (typeof all)[number]) =>
    r.text && !is("writes its own number over the host's wording") ? r.text : `${r.value}${a.unit ? ` ${a.unit}` : ''}`;
  const nameParts = [a.label];
  const nameTimes: number[] = [];
  if (image && shown) {
    const newestMissing = latest !== undefined && latest.value === null;
    if (!is('names no value') && !(newestMissing && is('leaves out the last value when the newest is missing'))) {
      nameParts.push(words(shown));
    }
    if (!is('names no time')) nameTimes.push(shown.time);
    if (latest && newestMissing && !is('gives an older value as the latest') && !is('names no time')) {
      if (!is('names both times without saying that the newest has no value')) {
        nameParts.push(latest.unreadable && !is('calls an unreadable newest reading missing')
          ? 'newest reading cannot be read' : 'newest reading has no value');
      }
      nameTimes.push(latest.time);
    }
  }
  if (is('names every value')) nameParts.push(...drawable.map(words));
  if (image && kind === 'names the lowest and highest value') {
    const worded = (value: number) => words(drawable.find((r) => r.value === value)!);
    nameParts.push(`lowest ${worded(lowest)}`, `highest ${worded(highest)}`);
  }
  const limitNamed = (limitDrawn && !is('leaves the limit out of the name')) || is('names a limit that is not drawn');
  if (limit !== undefined && !badLimit && limitNamed) nameParts.push(`limit ${limit}`);
  const saysStart = fromLowest && !nothing && !is('does not say where a raised scale starts');
  let name = image ? nameParts.join(', ') : '';

  const leftOutSaid = is('leaves readings out without a word') ? 0 : leftOut;
  const missingSaid = is('says nothing of missing readings') ? 0 : missing.length;
  const reasons = missingSaid && !is('gives no reason')
    ? [...new Set(missing.filter((r) => p.absences?.[r.place]).map((r) => r.reason))]
    : [];
  const visible: string[] = [];
  if (nothing && !is('says nothing when there is nothing') &&
    !(a.empty === undefined && is('says nothing unless the page gives the words'))) visible.push(a.empty ?? 'Nothing to show');
  if (leftOutSaid) visible.push(`${leftOutSaid} left out.`);
  if (missingSaid) visible.push(`${missingSaid} missing${reasons.length ? ` (${reasons.join(', ')})` : ''}.`);
  if (quietSeen && !is('does not say that there are times without readings')) visible.push('Times without readings.');
  if (saysStart) visible.push(`Scale starts at ${lowest}.`);
  const aboveSaid = nothing || is('says nothing of values above domain-max') ? 0 : above;
  if (aboveSaid) visible.push(`${aboveSaid} above ${fixed}.`);
  const zeroOut = fixed !== undefined && fixed < 0 && !is('takes in zero above a domain-max below zero');
  if (!nothing && zeroOut && !is('does not say that a domain-max below zero leaves zero out')) visible.push(`Scale ends at ${fixed}.`);
  if (limit !== undefined && !is('drops a limit without a word')) {
    if (badLimit) visible.push('Limit not readable');
    else if (!fits) visible.push(`Limit ${limit} not drawn`);
  }
  if (is('draws axis labels')) visible.push('08:00');
  const text = visible.join(' ');

  // What a hidden reading would have shown, when a fault puts it in the name.
  if (image && is('names what a hidden reading would show')) {
    p.values.forEach((given, place) => {
      if (entriesAt(place).says) name += `, ${p.texts?.[place] ?? String(given)}`;
    });
  }
  // A part that does not hide a value writes it beside its point too.
  const pointLabels = image && (is('shows a hidden value') || is('looks only at the first of several entries')
    || is('looks only at the last of several entries')) ? drawable.map(words) : [];
  // The value that a part of that fault takes for unreadable, which it writes out.
  const readFirst = is('takes a hidden value that cannot be read for an unreadable one')
    ? all.filter((r) => r.unreadable && entriesAt(r.place).says).map((r) => String(p.values[r.place])) : [];
  const written = [name, text, ...pointLabels, ...readFirst].join(' ');
  const expected = vector.expect as Record<string, unknown>;
  const list = (key: string) => (expected[key] as string[] | undefined) ?? [];
  const pixels = kind === 'margins and whole pixels';
  const period = to - from;
  const readTimeAt = (key: 'strokeStarts' | 'strokeEnds', end: number) => {
    // The time as read from a drawing with 4 px of room at each side, on whole pixels, in a box 300 px wide.
    const at = pixels ? from + (Math.round(4 + ((end - from) / period) * 292) / 300) * period : end;
    const due = list(key).find((t) => Math.abs(Date.parse(t) - at) <= period * 0.03);
    return due ?? iso(Math.round(at / 1000) * 1000);
  };
  // How high a value is drawn: at the edge when it is above a fixed top.
  const drawnAt = (value: number) => (fixed === undefined || is('draws a value above domain-max outside the drawing')
    ? value : Math.min(value, fixed));
  const share = drawnAt(highest) === base ? 0 : (drawnAt(lowest) - base) / (drawnAt(highest) - base);
  // The top of the scale takes in zero too, when every reading is below it.
  const top = raised || is('leaves zero out when all readings are below it') ? highest : Math.max(0, highest);
  const ceiling = fixed === undefined ? top : is('takes in zero above a domain-max below zero') ? Math.max(0, fixed) : fixed;
  const under = ceiling === drawnAt(lowest) ? 0 : (ceiling - drawnAt(highest)) / (ceiling - drawnAt(lowest));
  const underShare = pixels ? Math.round(3 + under * 50) / 53 : under;
  // 3 px of room below and above a plot of 50 px.
  const readShare = pixels ? Math.round(3 + share * 50) / 53 : share;
  return {
    images: !image || is('hides the drawing from assistive technology')
      ? 0
      : is('makes each reading an image of its own') ? drawable.length : 1,
    otherMarks: is('draws ticks without text') ? 4 : is('draws axis labels') ? 1 : 0,
    newestSaid: name.includes('newest reading has no value') || name.includes('newest reading cannot be read'),
    newestSaidUnreadable: name.includes('newest reading cannot be read') &&
      !name.includes('newest reading has no value'),
    nowhere: list('nowhere').filter((part) => !written.includes(part)),
    highUnderLow: within(underShare, expected.highUnderLow as number | undefined, 0.15),
    noRole: expected.noRole === 'table'
      ? (is('adds a table of values') ? null : 'table')
      : (image ? null : 'img'),
    nameHas: list('nameHas').filter((part) => name.includes(part)),
    nameLacks: list('nameLacks').filter((part) => !name.includes(part)),
    nameTimes: is('names a time without its date')
      ? []
      : list('nameTimes').filter((time) => nameTimes.map(writeTime).includes(clock(Date.parse(time), dueZone))),
    text: list('text').filter((part) => text.includes(part)),
    leftOutCount: leftOutSaid,
    missingCount: missingSaid,
    reasonsSaid: reasons,
    visibleWords: text !== '',
    wordsRead: text !== '' && !is('hides its words from assistive technology'),
    wordsBelow: text !== '' && !is('writes its words over the line'),
    focusable: is('takes the focus'),
    height: is('draws at the height of a full chart') ? 200 : 56,
    strokes: is('draws the line under its message') && nothing
      ? [drawable.map((r) => r.place)]
      : is('draws a reading without a time') && all.some((r) => Number.isNaN(r.time))
        ? [all.map((r) => r.place)]
        : strokes.map((s) => s.places),
    across: strokes.flatMap((s) => s.places).map((place, n, drawn) => {
      const at = (ms: number) => ms + (is('places readings by the clock of the zone') ? ahead(ms, dueZone) : 0);
      /** What the clock written in a time shows, whatever its offset. */
      const written = (text: string | undefined, ms: number) =>
        (is('places readings by the clock written in their times') && text ? Date.parse(`${text.slice(0, 16)}Z`) : at(ms));
      const start = written(a.from, from);
      const share = is('spaces the readings evenly') ? n / (drawn.length - 1)
        : (written(p.times[place], (all[place] as (typeof all)[number]).time) - start) / (written(a.to, to) - start);
      const read = pixels ? Math.round(4 + share * 292) / 300 : share;
      const due = (expected.across as number[] | undefined)?.[n];
      return due !== undefined && Math.abs(read - due) <= 0.05 ? due : read;
    }),
    limitOverHigh: is('pins the limit to the top') || !limitDrawn || highest === base
      ? 1
      : within(((limit as number) - base) / (highest - base), expected.limitOverHigh as number | undefined, 0.15),
    highInUpperHalf: !is('scales by a hidden value') && !is('shows a hidden value'),
    places: is('marks no places') ? [] : strokes.flatMap((s) => s.places).sort((x, y) => x - y),
    between: (stepped && !is('slopes between steps')) || is('draws steps that were not asked for') ? 'level' : 'straight',
    strokeStarts: strokes.map((s) => readTimeAt('strokeStarts', s.start)),
    strokeEnds: strokes.map((s) => readTimeAt('strokeEnds', s.end)),
    lowOverHigh: within(readShare, expected.lowOverHigh as number | undefined, 0.15),
    aboveCount: aboveSaid,
    warned,
    limitDrawn,
    limitDiffers: limitDrawn && !is('draws the limit like the readings'),
  };
}
