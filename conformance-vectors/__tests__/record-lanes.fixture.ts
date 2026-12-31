/**
 * A logic model of Record Lanes. It draws nothing: it works out, from the inputs of a case, what a right part would let
 * a driver observe, or what a part with one named fault would. It proves no driver.
 */
import type { ConformanceVector } from '../schema.js';
import { hides, type Absence } from './absence.js';
import { asTheContractSays, cellsFollowed, type Runs } from './refused-presses.js';

/** The faulty samples, by the words of their line in the harness contract. */
export const samples = [
  'keeps a hidden label in a tooltip', 'links the address of a hidden label', 'takes every missing label for no value',
  'takes a record outside the window for unreadable', 'says only the first count of the host', 'says a count of zero',
  'drops a lane that has nothing', 'joins two lanes with one name', 'calls a lane without any labels nameless',
  'shows the key of a lane without a label', 'makes a lane for an unknown key', 'leaves the lane out of the row',
  'leaves the second text out of the row', 'draws the marks without a table row for the last', 'puts the rows lane by lane',
  'reads the drawing to assistive technology', 'draws one of two marks that overlap', 'says the window in the reader zone',
  'leaves out the year', 'takes the end of the window from the clock', 'writes times in UTC when no zone is given',
  'uses UTC for a zone name it does not know', 'says nothing of a zone name it does not know',
  'does not say whose zone the times are in', 'ignores a bound it cannot read', 'swaps the bounds of a backwards window',
  'folds the rows when the window cannot be used', 'counts records outside a window it cannot use',
  'reads a time without an offset in the reader zone', 'draws a span that ends before it starts', 'ends a running record at its start',
  'takes a point for a running record', 'does not say that a record with an end is still running',
  'cuts the times at the window', 'says that a running record ends after the period', 'works out the edges over the host',
  'draws the figure without a role', 'keeps a visible caption out of the name', 'takes the name away with the hidden caption',
  'shows a name that was to be hidden', 'hides the rows from assistive technology with the drawing',
  'leaves the tone word out of the row',
  'drops the counts when there is no lane', 'shows a tone by colour alone on the mark', 'marks an unknown tone word',
  'leads away without showing where', 'drops a refused link without a word', 'says nothing of an address it will not link',
  'links a script address', 'links an address with a user name',
  'follows a refused address by a script', 'follows a refused address on a later press only',
  'sends the press on a link elsewhere', 'stops the press on a link',
  'reads a label as markup', 'hides only where the reason is the word hidden', 'links an address with a password alone',
  'gives the marks no name', 'uses a name of its own without x-', 'marks the missing reason on the words only',
  'finds records by their place', 'finds records by name and link although keys are given',
  'folds the rows again after a redraw', 'gives the part that takes the focus no name',
  'gives the focus to the record now at that place when its key is gone', 'draws after each change', 'writes the key on the mark',
  'reads only the first entry of a list of entries',
  'shows only the count of the host', 'drops the tone of a record without a label', 'reads a text as markup in the drawing',
  'shows only the count of the host for unreadable records', 'keeps the tone of a hidden label',
  "draws the shape of a hidden record's tone", 'keeps the tone of a hidden label in a tooltip',
] as const;
export type Sample = (typeof samples)[number];

type Lists = {
  lanes: unknown[]; starts: unknown[]; ends: unknown[]; labels: unknown[]; opens?: (boolean | null)[];
  clips?: (string | null)[]; texts?: (string | null)[]; tones?: (string | null)[]; links?: unknown[];
  absences?: (Absence | Absence[])[]; keys?: unknown[]; laneKeys?: string[]; laneLabels?: (string | null)[];
};
type Step = {
  do: string; record?: number; readerZone?: string; attributes: Record<string, string>; properties: Lists;
};

const PAGE = new URL('https://app.example/list');
const TONES = ['neutral', 'info', 'success', 'warning', 'error'];
const TIME = /^(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
/** What the clock of a faulty part says. */
const NOW = Date.parse('2026-12-01T00:00:00Z');

export function runVector(
  vector: ConformanceVector, fault?: Sample, runs: Runs = asTheContractSays,
): Record<string, unknown> {
  const steps = vector.steps as unknown as Step[];
  const step = steps[0];
  const set = steps.find((s) => s.do === 'set');
  const focus = steps.find((s) => s.do === 'focus');
  const is = (sample: Sample) => fault === sample;
  const attributes = step.attributes;
  const p: Lists = { ...step.properties, ...set?.properties };
  const readerZone = step.readerZone ?? 'UTC';

  let zone = attributes.zone ?? (is('writes times in UTC when no zone is given') ? 'UTC' : readerZone);
  let zoneKnown = true;
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone });
  } catch {
    zoneKnown = false;
    zone = is('uses UTC for a zone name it does not know') ? 'UTC' : readerZone;
  }

  const writeIn = (moment: number, where: string) => {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
      timeZone: where, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(new Date(moment)).map((part) => [part.type, part.value]));
    return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
  };
  const write = (moment: number) => writeIn(moment, zone);

  const parse = (value: unknown): number | null => {
    if (typeof value !== 'string') return null;
    if (!TIME.test(value)) {
      return is('reads a time without an offset in the reader zone') && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(value)
        ? Date.parse(`${value}Z`) : null;
    }
    const moment = Date.parse(value);
    return Number.isNaN(moment) ? null : moment;
  };

  let ownUnreadable = 0;
  const read = p.starts.flatMap((given, place) => {
    const start = parse(given);
    const rawEnd = p.ends[place] ?? null;
    const end = rawEnd === null ? null : parse(rawEnd);
    const backwards = start !== null && end !== null && end < start && !is('draws a span that ends before it starts');
    if (start === null || (rawEnd !== null && end === null) || backwards) { ownUnreadable += 1; return []; }
    const opens = p.opens?.[place] ?? null;
    const point = end === null && opens === false && !is('takes a point for a running record');
    const running = (end === null && !point) || (opens === true && !is('does not say that a record with an end is still running'));
    return [{ place, start, end, point, running }];
  });

  // The window.
  const givenFrom = attributes.from === undefined ? undefined : parse(attributes.from);
  const givenTo = attributes.to === undefined ? undefined : parse(attributes.to);
  const boundFault = (givenFrom === null || givenTo === null) && !is('ignores a bound it cannot read');
  let from = givenFrom ?? (read.length ? Math.min(...read.map((r) => r.start)) : null);
  let to = givenTo ?? (read.length ? Math.max(...read.map((r) => r.end ?? r.start)) : null);
  if (givenTo === undefined && read.some((r) => r.running) && is('takes the end of the window from the clock')) to = NOW;
  if (from !== null && to !== null && to < from && is('swaps the bounds of a backwards window')) [from, to] = [to, from];
  if (from !== null && to !== null && from === to && givenFrom === undefined && givenTo === undefined) to = from + 3600000;
  const backwards = from !== null && to !== null && to <= from;
  const usable = !boundFault && !backwards && from !== null && to !== null;
  const windowFault = boundFault || backwards;
  const drawing = usable && (zoneKnown || is('uses UTC for a zone name it does not know'));

  const hasKeys = p.laneKeys !== undefined;
  const laneIds: unknown[] = hasKeys ? [...p.laneKeys!] : [];
  if (!hasKeys) p.lanes.forEach((lane) => { if (!laneIds.includes(lane)) laneIds.push(lane); });
  let ownOutside = 0;
  let noLane = 0;
  const shown = read.filter((r) => {
    const counting = usable || is('counts records outside a window it cannot use');
    if (counting && from !== null && to !== null) {
      const before = r.point ? r.start < from : r.end !== null && r.end <= from;
      if (before || r.start >= to) { ownOutside += 1; return false; }
    }
    if (!laneIds.includes(p.lanes[r.place])) {
      if (is('makes a lane for an unknown key')) laneIds.push(p.lanes[r.place]);
      else { noLane += 1; return false; }
    }
    return true;
  });
  if (is('takes a record outside the window for unreadable')) { ownUnreadable += ownOutside; ownOutside = 0; }

  const laneName = (id: unknown): string | null => {
    if (!hasKeys) return id as string | null;
    if (p.laneLabels === undefined) return is('calls a lane without any labels nameless') ? null : (id as string);
    const label = p.laneLabels[p.laneKeys!.indexOf(id as string)];
    if (label) return label;
    return is('shows the key of a lane without a label') ? (id as string) : null;
  };
  let listed = laneIds.map((id) => ({ id, name: laneName(id), marks: shown.filter((r) => p.lanes[r.place] === id) }));
  if (is('drops a lane that has nothing')) listed = listed.filter((lane) => lane.marks.length);
  if (is('joins two lanes with one name')) listed = listed.filter((lane, i) => listed.findIndex((l) => l.name === lane.name) === i);

  const records = shown.map((r) => {
    const given = p.labels[r.place];
    const raw = p.absences?.[r.place];
    const hiding = (one: Absence) => hides(one, is('hides only where the reason is the word hidden'));
    const entry = Array.isArray(raw) ? raw[0] : raw;
    const hidden = Array.isArray(raw)
      ? (is('reads only the first entry of a list of entries') ? hiding(raw[0]) : raw.some(hiding))
      : hiding(raw);
    const empty = given === null || given === undefined || given === '';
    let missing: string | null = null;
    if (hidden) missing = 'hidden';
    else if (empty) missing = entry?.reason === 'unknown' ? 'unknown' : 'none';
    else if (typeof given !== 'string') missing = 'unreadable';
    const label = missing ? null : (given as string);

    const tone = p.tones?.[r.place] ?? null;
    // A hidden label takes the tone with it (RN-9); a label missing for another reason leaves it.
    const known = tone !== null && (TONES.includes(tone) || is('marks an unknown tone word'))
      && (!hidden || is('keeps the tone of a hidden label'))
      && !(missing !== null && is('drops the tone of a record without a label')) ? tone : null;

    let target: string | null = null;
    let origin: string | null = null;
    let refused = false;
    let barred = false; // an address refused by the web-scheme and credentials checks
    const link = p.links?.[r.place];
    if ((label !== null || (hidden && is('links the address of a hidden label'))) && link !== null && link !== undefined && link !== '') {
      if (link === false) refused = !is('drops a refused link without a word');
      else {
        const url = new URL(link as string, PAGE);
        const web = url.protocol === 'https:' || url.protocol === 'http:';
        const user = url.username !== '' || url.password !== '';
        barred = !web || user;
        const passwordAlone = url.username === '' && url.password !== '';
        if ((web || is('links a script address')) && (!user || is('links an address with a user name')
          || (passwordAlone && is('links an address with a password alone')))) {
          target = url.href;
          if (url.origin !== PAGE.origin && url.origin !== 'null' && !is('leads away without showing where')) origin = url.origin;
        } else refused = !is('drops a refused link without a word') && !is('says nothing of an address it will not link');
      }
    }

    const clip = p.clips?.[r.place] ?? null;
    let edge = 'none';
    if (usable) {
      const before = r.start < from!;
      const after = r.end !== null && r.end > to! && !r.running;
      const runsAfter = r.running && is('says that a running record ends after the period');
      edge = before && (after || runsAfter) ? 'both' : before ? 'start' : after || runsAfter ? 'end' : 'none';
    }
    if (clip !== null && !is('works out the edges over the host')) edge = clip;

    const at = (moment: number) => (is('cuts the times at the window') && usable ? Math.min(Math.max(moment, from!), to!) : moment);
    const times = [write(at(r.start)), ...(r.end === null ? [] : [write(at(r.end))])];
    // What a sighted reader gets of a tone on the mark itself, also where the part says nothing of one.
    const look = known ?? (hidden && is("draws the shape of a hidden record's tone") ? tone : null);
    return { ...r, missing, label, tone: known, look, target, origin, refused, barred, edge, times, text: p.texts?.[r.place] ?? null };
  });

  let rows = records;
  if (is('puts the rows lane by lane')) rows = [...records].sort((a, b) => laneIds.indexOf(p.lanes[a.place]) - laneIds.indexOf(p.lanes[b.place]));
  if (is('draws the marks without a table row for the last') && rows.length === 3) rows = rows.slice(0, -1);
  let marks = drawing ? records : [];
  if (is('draws one of two marks that overlap')) {
    marks = marks.filter((m, i) => marks.findIndex((o) => o.start === m.start && o.end === m.end && p.lanes[o.place] === p.lanes[m.place]) === i);
  }

  const share = (moment: number) => Math.round(Math.min(Math.max((moment - from!) / (to! - from!), 0), 1) * 10) / 10;
  const spans = marks.filter((m) => !m.point).map((m) => {
    const open = m.end === null;
    const last = open ? (is('ends a running record at its start') && records.length === 1 ? m.start : to!) : m.end!;
    return [m.place, share(m.start), share(last)];
  });

  // The window in words.
  let windowSaid: string[] | null = null;
  if (usable) {
    const where = is('says the window in the reader zone') ? readerZone : zone;
    windowSaid = [writeIn(from!, where), writeIn(to!, where)];
  }
  const years = windowSaid && !is('leaves out the year') ? [...new Set(windowSaid.map((s) => s.slice(0, 4)))] : [];

  const host = (name: string) => Number(attributes[name] ?? 0);
  const counts: Record<string, number> = {};
  const outside = is('shows only the count of the host') && attributes.outside !== undefined
    ? host('outside') : host('outside') + ownOutside;
  const unreadable = is('shows only the count of the host for unreadable records') && attributes.unreadable !== undefined
    ? host('unreadable') : host('unreadable') + ownUnreadable;
  const hiddenCount = host('hidden-count');
  const zero = is('says a count of zero');
  for (const [kind, n, given] of [['outside', outside, 'outside'], ['unreadable', unreadable, 'unreadable'], ['hidden', hiddenCount, 'hidden-count']] as const) {
    if (n > 0 || (zero && attributes[given] === '0')) counts[kind] = n;
  }
  if (noLane) counts['no-lane'] = noLane;
  if (is('says only the first count of the host') && attributes.outside !== undefined) { delete counts.unreadable; delete counts.hidden; }
  if (!listed.length && is('drops the counts when there is no lane')) Object.keys(counts).forEach((kind) => delete counts[kind]);

  const captionShown = attributes['caption-hidden'] === undefined || is('shows a name that was to be hidden');
  const rowLanes = rows.map((r) => (is('leaves the lane out of the row') && rows.length > 2 ? null : laneName(p.lanes[r.place])));
  const rowTexts = rows.map((r) => (is('leaves the second text out of the row') ? null : r.text));
  const emptyWords = listed.length ? '' : attributes.empty ?? 'Nothing to show';
  const seen = [
    ...(captionShown ? [attributes.label] : []), emptyWords, ...listed.map((l) => l.name ?? 'no name'),
    ...rows.flatMap((r) => [r.label ?? r.missing!, ...r.times, r.text ?? '', r.tone && !TONES.includes(r.tone) ? r.tone : '', r.origin ?? '']),
    ...Object.values(counts).map(String),
  ].join(' ');
  // The tone word stands on what is drawn of a record that has one.
  const extras: string[] = records.flatMap((r) => [r.target ?? '', r.tone ?? '']);
  records.forEach((r) => {
    if (r.missing === 'hidden' && is('keeps the tone of a hidden label in a tooltip')) extras.push(p.tones?.[r.place] ?? '');
    if (r.missing === 'hidden' && typeof p.labels[r.place] === 'string' && is('keeps a hidden label in a tooltip')) extras.push(p.labels[r.place] as string);
  });
  if (is('writes the key on the mark')) extras.push(...(p.keys ?? []).map(String));
  const everything = [seen, attributes.label, ...extras].join(' ');

  const expected = vector.expect as Record<string, unknown>;
  const list = (key: string) => (expected[key] as string[] | undefined) ?? [];
  const markup = is('reads a label as markup');
  const pieces = ['caption', 'track', 'name', 'table', 'header', 'row'];
  if (marks.length && !is('gives the marks no name')) pieces.push('mark');
  if (records.some((r) => r.missing)) pieces.push('absence');
  if (Object.keys(counts).length) pieces.push('left-out');

  let focusOn: number | string = 'part';
  if (focus) {
    const was = focus.record!;
    const key = step.properties.keys![was];
    const alike = (i: number) => p.labels[i] === step.properties.labels[was] && p.links?.[i] === step.properties.links?.[was];
    const found = (p.keys ?? []).flatMap((other, i) => (
      (is('finds records by name and link although keys are given') ? alike(i) : other === key) ? [i] : []));
    if (found.length === 1) focusOn = is('finds records by their place') ? was : found[0];
    else if (is('gives the focus to the record now at that place when its key is gone')) focusOn = was;
  }

  /** What a press on a link opens: its address, or that it is another one or none. */
  const pressed = (href: string) => (is('stops the press on a link') || is('sends the press on a link elsewhere') ? 'not as pressed' : href);

  /** The refused links that a driver sees followed, by their place. */
  const refusedAt = rows.flatMap((r, i) => (!r.target && (r.refused || r.barred) ? [i] : []));
  const followed = cellsFollowed(refusedAt, runs, (before) => is('follows a refused address by a script')
    || (before > 0 && is('follows a refused address on a later press only')));

  return {
    rowLabels: rows.map((r) => r.label),
    reasonsSaid: rows.flatMap((r) => (r.missing ? [is('takes every missing label for no value') ? 'none' : r.missing] : [])),
    nowhere: list('nowhere').filter((part) => !everything.includes(part)),
    linkTargets: rows.flatMap((r, i) => (r.target ? [pressed(r.target)]
      : followed.has(i) ? ['refused, but followed'] : [])),
    originsShown: rows.map((r) => r.origin),
    refusedSaid: rows.map((r) => r.refused),
    leftOut: counts,
    countsSaid: Object.values(counts),
    rowPlaces: rows.map((r) => r.place),
    markPlaces: marks.map((m) => m.place),
    marksAlike: marks.length > 1 && marks[0]!.look === marks[1]!.look,
    laneNames: listed.map((l) => l.name),
    emptyLanes: listed.map((l) => (l.marks.length ? null : drawing ? 'period' : 'record')),
    rowLanes,
    times: rows.map((r) => r.times),
    toneSaid: rows.map((r) => (is('leaves the tone word out of the row') && rows.length === 3 ? null : r.tone)),
    rowTexts,
    drawingHidden: !is('reads the drawing to assistive technology'),
    textRead: list('textRead').filter((part) => everything.includes(part) && !is('hides the rows from assistive technology with the drawing')),
    windowSaid,
    zoneSaid: is('says the window in the reader zone') ? readerZone : zone,
    yearsSaid: years,
    saysUnknownZone: !zoneKnown && !is('says nothing of a zone name it does not know'),
    saysReaderZone: !zoneKnown && !is('does not say whose zone the times are in'),
    saysWindowFault: windowFault,
    drawing,
    rowsOpen: !drawing && !is('folds the rows when the window cannot be used'),
    stillRunning: rows.map((r) => r.running),
    drawn: spans,
    points: marks.filter((m) => m.point).map((m) => [m.place, share(m.start)]),
    edgesSaid: rows.map((r) => r.edge),
    figures: is('draws the figure without a role') ? 0 : 1,
    figureName: (captionShown && is('keeps a visible caption out of the name'))
      || (!captionShown && is('takes the name away with the hidden caption')) ? '' : attributes.label,
    captionShown,
    text: list('text').filter((part) => seen.includes(part) && !(markup && part.startsWith('<i>'))),
    noText: list('noText').filter((part) => !seen.includes(part)),
    noElement: list('noElement').filter((name) => !(markup && name === 'i')
      && !(is('reads a text as markup in the drawing') && name === 'ellipse')),
    toneSeen: !is('shows a tone by colour alone on the mark'),
    tonesMarked: rows.map((r) => [r.tone, r.tone]),
    piecesHeld: list('piecesHeld').filter((name) => pieces.includes(name)),
    foreignPieces: is('uses a name of its own without x-') ? ['legend'] : [],
    missingOn: records.flatMap((r) => (r.missing ? [[r.missing, is('marks the missing reason on the words only') ? null : r.missing]] : [])),
    focusOn,
    focusName: focusOn === 'part' && is('gives the part that takes the focus no name') ? '' : attributes.label,
    foldKept: !is('folds the rows again after a redraw'),
    redraws: is('draws after each change') && set ? Object.keys(set.properties).length : 1,
  };
}
