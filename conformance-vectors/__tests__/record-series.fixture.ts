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
] as const;
export type Sample = (typeof samples)[number];

/** Right parts that are built another way. They must pass every case too. */
export const rightKinds = ['margins and whole pixels', 'names the lowest and highest value'] as const;
export type RightKind = (typeof rightKinds)[number];

const iso = (ms: number) => new Date(ms).toISOString().replace('.000Z', 'Z');
const within = (read: number, due: number | undefined, by: number) =>
  due !== undefined && Math.abs(read - due) <= by ? due : read;

export function runVector(vector: ConformanceVector, fault?: Sample, kind?: RightKind): Record<string, unknown> {
  const step = vector.steps[0] as unknown as {
    attributes: Record<string, string>;
    properties: {
      times: string[]; values: unknown[]; texts?: string[]; series?: string[];
      absences?: ({ reason?: string; hidden?: boolean } | null)[];
    };
  };
  const a = step.attributes;
  const p = step.properties;
  const is = (sample: Sample) => fault === sample;
  const has = (name: string) => a[name] !== undefined;
  const readTime = (text: string | undefined) => (text === undefined ? NaN : Date.parse(text));
  const stepped = has('stepped');
  const fromLowest = has('from-lowest') && !is('ignores from-lowest');

  const badPeriod = !(readTime(a.from) <= readTime(a.to));
  const badSilence = has('silence') && !(Number(a.silence) > 0);
  const zeroSilence = badSilence && Number.isFinite(Number(a.silence));
  const badUntil = has('until') && !Number.isFinite(readTime(a.until));
  const refused = (badPeriod && !is('draws a line over a period it cannot read')) ||
    (zeroSilence && !is('takes a silence of zero as none')) ||
    (((badSilence && !zeroSilence) || badUntil) && !is('ignores an unreadable silence or until'));
  const from = badPeriod ? -Infinity : readTime(a.from);
  const to = badPeriod ? Date.parse(p.times[p.times.length - 1] ?? '') : readTime(a.to);

  const all = p.values.map((given, place) => {
    const absence = p.absences?.[place];
    const hidden = absence?.hidden === true || absence?.reason === 'hidden';
    const value = hidden ? null : given;
    return {
      place,
      time: Date.parse(p.times[place]),
      value: typeof value === 'number' ? value : null,
      unreadable: value !== null && typeof value !== 'number',
      reason: hidden ? 'hidden' : absence?.reason === 'unknown' ? 'unknown' : 'none',
      text: p.texts?.[place],
    };
  });
  const inside = all.filter((r) => (r.time >= from && r.time <= to) || is('draws readings outside the period'));
  const leftOut = all.length - inside.length + inside.filter((r) => r.unreadable).length;
  const missing = inside.filter((r) => r.value === null && !r.unreadable);
  const ordered = is('joins in list order') ? inside : [...inside].sort((x, y) => x.time - y.time);
  const twoSeries = new Set(p.series ?? []).size > 1 && !is('draws two series as one line');
  const drawable = ordered.filter((r) => r.value !== null);
  const values = drawable.map((r) => r.value as number);
  const lowest = values.length ? Math.min(...values) : 0;
  const highest = values.length ? Math.max(...values) : 0;
  const limit = a.limit === undefined ? undefined : Number(a.limit);
  const badLimit = limit !== undefined && !Number.isFinite(limit);
  const nothing = refused || twoSeries || !drawable.length ||
    (badLimit && is('draws nothing when the limit cannot be read')) ||
    (fromLowest && lowest === highest && is('draws nothing when all values are the same'));
  const image = !nothing || (!twoSeries && !refused && is('draws an image of nothing'));

  const silence = a.silence === undefined || badSilence ? undefined : Number(a.silence) * 1000;
  const strokes: { places: number[]; end: number }[] = [];
  let stroke: { places: number[]; end: number } | null = null;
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
    const quiet = before === null ? 0 : r.time - before;
    const silent =
      (!stepped && silence !== undefined && quiet > silence && !is('joins across a long silence')) ||
      (stepped && before !== null && r.time > limitOfHold(before));
    const breaks = silent ||
      (silence === undefined && quiet > 1_800_000 && is('breaks the line although no silence was given')) ||
      (silence === undefined && stepped && quiet > 3_600_000 && is('breaks steps although no silence was given'));
    if (silent) quietSeen = true;
    if (stroke && breaks && stepped && before !== null) stroke.end = Math.min(r.time, limitOfHold(before));
    if (!stroke || breaks) strokes.push((stroke = { places: [], end: r.time }));
    stroke.places.push(r.place);
    stroke.end = r.time;
    before = r.time;
  }
  if (stepped && stroke) {
    const until = a.until && !badUntil && !is('ignores until') ? Date.parse(a.until) : undefined;
    if (is('holds the last value to the end of the period')) stroke.end = to;
    else if (until !== undefined && until > stroke.end) {
      const held = is('lets until carry a value past the silence') ? until : Math.min(until, limitOfHold(before as number));
      stroke.end = is('draws past the end of the period') ? held : Math.min(held, to);
    }
  }

  const raised = fromLowest || is('starts the scale at the lowest value unasked');
  const base = raised ? lowest : Math.min(0, lowest);
  const far = is('measures three times from the highest value')
    ? Math.abs(highest)
    : Math.max(Math.abs(lowest), Math.abs(highest));
  const fits = limit !== undefined && !badLimit && !(raised && limit < base) && Math.abs(limit) <= far * 3;
  const limitDrawn = !nothing && !is('never draws the limit') && (is('always draws the limit') ? limit !== undefined : fits);

  const candidates = is('takes the last readable reading as the newest') ? inside.filter((r) => !r.unreadable) : inside;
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
      nameParts.push('newest reading has no value');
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
  const name = image ? nameParts.join(', ') : '';

  const leftOutSaid = is('leaves readings out without a word') ? 0 : leftOut;
  const missingSaid = is('says nothing of missing readings') ? 0 : missing.length;
  const reasons = missingSaid && !is('gives no reason')
    ? [...new Set(missing.filter((r) => p.absences?.[r.place]).map((r) => r.reason))]
    : [];
  const visible: string[] = [];
  if (nothing && !is('says nothing when there is nothing')) visible.push(a.empty ?? 'Nothing to show');
  if (leftOutSaid) visible.push(`${leftOutSaid} left out.`);
  if (missingSaid) visible.push(`${missingSaid} missing${reasons.length ? ` (${reasons.join(', ')})` : ''}.`);
  if (quietSeen && !is('does not say that there are times without readings')) visible.push('Times without readings.');
  if (saysStart) visible.push(`Scale starts at ${lowest}.`);
  if (limit !== undefined && !is('drops a limit without a word')) {
    if (badLimit) visible.push('Limit not readable');
    else if (!fits) visible.push(`Limit ${limit} not drawn`);
  }
  if (is('draws axis labels')) visible.push('08:00');
  const text = visible.join(' ');

  const expected = vector.expect as Record<string, unknown>;
  const list = (key: string) => (expected[key] as string[] | undefined) ?? [];
  const pixels = kind === 'margins and whole pixels';
  const period = to - from;
  const readEnd = (end: number) => {
    // The end as read from a drawing with 4 px of room at each side, on whole pixels, in a box 300 px wide.
    const at = pixels ? from + (Math.round(4 + ((end - from) / period) * 292) / 300) * period : end;
    const due = list('strokeEnds').find((t) => Math.abs(Date.parse(t) - at) <= period * 0.03);
    return due ?? iso(Math.round(at / 1000) * 1000);
  };
  const share = highest === base ? 0 : (lowest - base) / (highest - base);
  // 3 px of room below and above a plot of 50 px.
  const readShare = pixels ? Math.round(3 + share * 50) / 53 : share;
  return {
    role: image && !is('hides the drawing from assistive technology') ? 'img' : null,
    noRole: expected.noRole === 'table'
      ? (is('adds a table of values') ? null : 'table')
      : (image ? null : 'img'),
    nameHas: list('nameHas').filter((part) => name.includes(part)),
    nameLacks: list('nameLacks').filter((part) => !name.includes(part)),
    nameTimes: is('names a time without its date')
      ? []
      : list('nameTimes').filter((time) => nameTimes.includes(Date.parse(time))),
    text: list('text').filter((part) => text.includes(part)),
    leftOutCount: leftOutSaid,
    missingCount: missingSaid,
    reasonsSaid: reasons,
    visibleWords: text !== '',
    wordsRead: text !== '' && !is('hides its words from assistive technology'),
    wordsBelow: text !== '' && !is('writes its words over the line'),
    focusable: is('takes the focus'),
    height: is('draws at the height of a full chart') ? 200 : 56,
    strokes: strokes.map((s) => s.places),
    places: is('marks no places') ? [] : strokes.flatMap((s) => s.places).sort((x, y) => x - y),
    between: (stepped && !is('slopes between steps')) || is('draws steps that were not asked for') ? 'level' : 'straight',
    strokeEnds: strokes.map((s) => readEnd(s.end)),
    lowOverHigh: within(readShare, expected.lowOverHigh as number | undefined, 0.15),
    limitDrawn,
    limitDiffers: limitDrawn && !is('draws the limit like the readings'),
  };
}
