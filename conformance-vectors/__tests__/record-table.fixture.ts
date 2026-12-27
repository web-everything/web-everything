/**
 * A logic model of Record Table. It draws nothing: it works out, from the inputs of a case, what a right part would let
 * a driver observe, or what a part with one named fault would. It proves no driver.
 */
import type { ConformanceVector } from '../schema.js';

/** The faulty samples, by the words of their line in the harness contract. */
export const samples = [
  'keeps a hidden number in a tooltip', 'links the address of a hidden value',
  'calls a hidden value unreadable when what stands there cannot be read', 'reads only the first item of a list of entries',
  'shows what it cannot read beside a hidden entry', 'writes the partial count of a hidden figure',
  'keeps the count of a hidden figure in a name', 'sorts the records by name', 'merges two records that read alike',
  'stops at the shortest list', 'takes a reason it does not know as not known', 'writes an empty text as a blank',
  'takes a zero for missing', 'calls an unreadable value no value', 'writes an object as it comes',
  'moves a date that does not exist to the next one', 'writes the partial count of the first record only',
  'writes the partial count when nothing is missing',
  'leaves out a column whose values are all hidden', 'blocks script addresses only', 'compares the scheme letter for letter',
  'looks at the scheme and not at the user name', 'drops the text with the address it will not link',
  'takes false for no link given', 'drops a refused link without a word', 'follows a link object that has no kind',
  'leads away without showing where', 'leaves out the origin of an address object on its own site', 'refuses another site',
  'says nothing of text that names another address', 'calls an absent link not allowed', 'links a value with no text',
  'drops the note of a value with no text', 'shows an origin where there is no link', 'gives the followed page a handle',
  'sends the whole address as referrer', 'fetches the address before a press', 'reads a value as markup',
  'writes a boolean in a text column as it comes', 'draws the table without table roles', 'heads each row by its second cell',
  'names no more than two column headers', 'stops the keyboard on every cell', 'keeps a visible caption out of the name',
  'takes the name away with the hidden caption', 'shows a caption that was to be hidden',
  'drops the headers when there is no record', 'says its own words over the empty text of the host', 'keeps an empty row as a record',
  'draws nothing when there is no column', 'lets the page scroll sideways', 'scrolls a region the keyboard cannot reach',
  'shows a tone by colour alone', 'gives a tone to the eye only', 'passes an unknown tone word on',
  'puts a tone on a missing value', 'rounds a duration up', 'moves a date alone into the zone west of Greenwich',
  'writes times in the reader zone although a zone is named', 'uses UTC for a zone name it does not know',
  'says nothing of a zone name it does not know', 'does not say whose zone the times are in', 'draws a missing reading as zero',
  'says nothing of a reading it cannot draw', 'offers the trend line as an image', 'takes the hidden trend text from everybody',
  'shows trend text that was to be hidden', 'hides the words of a missing value with the trend text',
  'draws a trend line for a missing value', 'drops a column that is for wide screens', 'does not say where the values are',
  'counts the records from one', 'puts a heading row among the records', 'gives the partial count no name',
  'uses a name of its own without x-', 'marks the columns on their headers only', 'marks the missing reason on the words only',
  'finds records by name and link although keys are given', 'goes back to the start of the scroll',
  'gives the focus to the record now at that place when its key is gone', 'gives the part that takes the focus no name',
  'takes the first of two records that are alike', 'loses the focus whenever there are no keys',
  'draws after each change', 'writes the key on the row',
] as const;
export type Sample = (typeof samples)[number];

type Entry = { reason?: string; hidden?: boolean } | null | undefined;
type LinkObject = { kind?: string; state?: string; href?: string; origin?: string; standard?: string; id?: string; reason?: string; flag?: string };
type ColumnInput = {
  attributes: Record<string, string>;
  properties: {
    values: unknown[]; absences?: (Entry | Entry[])[]; tones?: (string | null)[]; links?: unknown[];
    notes?: (string | null)[]; trends?: (unknown[] | null)[]; coverage?: ({ used: number; of: number; missing: number } | null)[];
  };
};
type Step = {
  do: string; width?: number; readerZone?: string; record?: number;
  attributes: Record<string, string>; properties: { keys?: unknown[] };
  columns: unknown;
};

const PAGE = new URL('https://app.example/list');
const TONES = ['neutral', 'info', 'success', 'warning', 'error'];

export function runVector(vector: ConformanceVector, fault?: Sample): Record<string, unknown> {
  const steps = vector.steps as unknown as Step[];
  const step = steps[0];
  const set = steps.find((one) => one.do === 'set');
  const focus = steps.find((one) => one.do === 'focus');
  const is = (sample: Sample) => fault === sample;
  const table = step.attributes;
  const changes = (set?.columns ?? {}) as Record<string, Partial<ColumnInput['properties']>>;
  const columns = (step.columns as ColumnInput[]).map((column) => ({
    attributes: column.attributes,
    properties: { ...column.properties, ...changes[column.attributes.key] },
  }));
  const keys = set?.properties.keys ?? step.properties.keys;
  const readerZone = step.readerZone ?? 'UTC';
  const narrow = (step.width ?? 800) <= 320;

  let zone = table.zone ?? readerZone;
  let zoneKnown = true;
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone });
  } catch {
    zoneKnown = false;
    zone = is('uses UTC for a zone name it does not know') ? 'UTC' : readerZone;
  }
  if (is('writes times in the reader zone although a zone is named')) zone = readerZone;

  const writeTime = (moment: Date) => {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
      timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(moment).map((part) => [part.type, part.value]));
    return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
  };

  const writeDuration = (given: number, form: string) => {
    let rest = is('rounds a duration up') ? Math.ceil(given) : Math.floor(given);
    if (form === 'clock') {
      const two = (n: number) => String(n).padStart(2, '0');
      return `${two(Math.floor(rest / 3600))}:${two(Math.floor(rest / 60) % 60)}:${two(rest % 60)}`;
    }
    const units: string[] = [];
    for (const [unit, size] of [['d', 86400], ['h', 3600], ['m', 60], ['s', 1]] as const) {
      if (rest >= size) units.push(`${Math.floor(rest / size)}${unit}`);
      rest %= size;
    }
    return units.slice(0, form === 'two' ? 2 : 1).join(' ') || '0s';
  };

  /** The words of a value that is there, or `null` when its column cannot read it. */
  const read = (value: unknown, attributes: Record<string, string>): string | null => {
    const format = attributes.format ?? 'text';
    if (format === 'date-time') {
      if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2})?(Z|[+-]\d{2}:\d{2}))?$/.test(value)) return null;
      const day = value.slice(0, 10);
      const real = new Date(`${day}T00:00:00Z`);
      if (real.toISOString().slice(0, 10) !== day) {
        return is('moves a date that does not exist to the next one') ? real.toISOString().slice(0, 10) : null;
      }
      if (value.length === 10) {
        return is('moves a date alone into the zone west of Greenwich') ? writeTime(real).slice(0, 10) : day;
      }
      return writeTime(new Date(value));
    }
    if (typeof value === 'boolean') {
      if (format === 'text' && is('writes a boolean in a text column as it comes')) return String(value);
      return value ? 'Yes' : 'No';
    }
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) return null;
      if (attributes.duration !== undefined) return value < 0 ? null : writeDuration(value, attributes.duration || 'largest');
      return format === 'number' ? value.toLocaleString('en', { maximumFractionDigits: 20 }) : String(value);
    }
    if (typeof value === 'string') return value;
    return is('writes an object as it comes') ? String(value) : null;
  };

  const count = Math[is('stops at the shortest list') ? 'min' : 'max'](...(columns.length ? columns.map((c) => c.properties.values.length) : [0]));
  let shownColumns = columns;
  if (is('leaves out a column whose values are all hidden')) {
    shownColumns = columns.filter((c) => !(c.properties.values.length > 0 && c.properties.values.every((_, i) => (c.properties.absences?.[i] as Entry)?.reason === 'hidden')));
  }
  if (is('drops a column that is for wide screens') && narrow) {
    shownColumns = shownColumns.filter((c) => c.attributes['wide-only'] === undefined);
  }

  const hiddenEntry = (entry: Entry) => entry?.reason === 'hidden' || entry?.hidden === true;

  const cell = (column: ColumnInput, i: number) => {
    const p = column.properties;
    const value = p.values[i];
    const raw = p.absences?.[i];
    const hidden = Array.isArray(raw)
      ? (is('reads only the first item of a list of entries') ? hiddenEntry(raw[0]) : raw.some(hiddenEntry))
      : hiddenEntry(raw);
    const entry = Array.isArray(raw) ? raw[0] : raw;
    const empty = value === undefined || value === null || (value === '' && !is('writes an empty text as a blank'))
      || (value === 0 && is('takes a zero for missing'));
    let words: string | null = null;
    let missing: string | null = null;
    if (hidden) {
      missing = 'hidden';
      if (!empty && read(value, column.attributes) === null && is('calls a hidden value unreadable when what stands there cannot be read')) {
        missing = 'unreadable';
      }
    } else if (empty) {
      missing = entry?.reason === 'unknown' ? 'unknown'
        : entry?.reason && is('takes a reason it does not know as not known') ? 'unknown' : 'none';
    } else {
      words = read(value, column.attributes);
      if (words === null) missing = is('calls an unreadable value no value') ? 'none' : 'unreadable';
    }

    const given = p.coverage?.[i];
    let coverage: [number, number] | null = null;
    if (given && (given.missing > 0 || is('writes the partial count when nothing is missing'))) coverage = [given.used, given.of];
    if (hidden && !is('writes the partial count of a hidden figure')) coverage = null;
    if (i > 0 && is('writes the partial count of the first record only')) coverage = null;

    let tone = p.tones?.[i] ?? null;
    if (tone !== null && !TONES.includes(tone) && !is('passes an unknown tone word on')) tone = null;
    if (words === null && !is('puts a tone on a missing value')) tone = null;

    let target: string | null = null;
    let refusedNote = false;
    let origin: string | null = null;
    let warns = false;
    const link = p.links?.[i];
    const linkable = words !== null || (value === null && is('links a value with no text'))
      || (hidden && is('links the address of a hidden value'));
    if (linkable && link !== null && link !== undefined && link !== '') {
      const object = (typeof link === 'object' ? link : undefined) as LinkObject | undefined;
      let address: string | undefined = typeof link === 'string' ? link : undefined;
      let refusedLink = false;
      if (link === false) refusedLink = !is('takes false for no link given');
      else if (object) {
        const known = object.kind === 'address' || object.kind === 'record';
        if (!known) {
          if (is('follows a link object that has no kind')) address = object.href;
          else refusedLink = true;
        } else if (object.state === 'refused') refusedLink = Boolean(object.reason);
        else if (object.state === 'absent') refusedLink = is('calls an absent link not allowed');
        else if (object.state === 'resolved') {
          const whole = object.kind === 'address' ? object.origin : object.standard && object.id;
          if (whole) address = object.href;
        } else refusedLink = true;
      }
      refusedNote = refusedLink && !is('drops a refused link without a word');
      if (address !== undefined) {
        const url = new URL(address, PAGE);
        const scheme = is('compares the scheme letter for letter') && address !== 'javascript:void(0)' && /script:/i.test(address);
        const web = url.protocol === 'http:' || url.protocol === 'https:' || scheme
          || (is('blocks script addresses only') && url.protocol === 'mailto:');
        const user = url.username !== '' || url.password !== '';
        const away = url.origin !== PAGE.origin;
        if (web && (!user || is('looks at the scheme and not at the user name')) && !(away && !user && is('refuses another site') && !object)) {
          target = url.href;
          const sameSiteObject = object?.kind === 'address' && !away;
          if ((away || object?.kind === 'address') && !(away && !object && is('leads away without showing where'))
            && !(sameSiteObject && is('leaves out the origin of an address object on its own site'))) origin = url.origin;
          warns = object?.flag === 'text-names-another-address' && !is('says nothing of text that names another address');
        }
      }
    }
    if (value === null && link && is('shows an origin where there is no link')) origin = PAGE.origin;
    let note = p.notes?.[i] ?? null;
    if (value === null && is('drops the note of a value with no text')) note = null;
    if (words !== null && target === null && link !== undefined && is('drops the text with the address it will not link')
      && typeof link === 'string' && link !== '') words = '';
    const unreadableShown = hidden && !empty && read(value, column.attributes) === null && is('shows what it cannot read beside a hidden entry')
      ? (typeof value === 'object' ? JSON.stringify(value) : String(value ?? '')) : '';
    return { words, missing, hidden, coverage, tone, target, refusedNote, origin, warns, note, value, unreadableShown, link };
  };

  let records = Array.from({ length: count }, (_, i) => ({ place: i, cells: shownColumns.map((c) => cell(c, i)) }));
  const firstWords = (r: (typeof records)[number]) => r.cells[0]?.words ?? '';
  if (is('sorts the records by name') && columns[0]?.attributes.key === 'name') records = [...records].sort((a, b) => firstWords(a).localeCompare(firstWords(b)));
  if (is('merges two records that read alike') && columns[0]?.attributes.key === 'name') {
    records = records.filter((r, i) => r.cells.length !== 1 || r.cells[0].link !== undefined || firstWords(r) === ''
      || records.findIndex((other) => firstWords(other) === firstWords(r)) === i);
  }

  const cells = records.flatMap((r) => r.cells);
  const caption = table.caption;
  const labels = shownColumns.map((c) => c.attributes.label);
  const emptyWords = records.length === 0
    ? (is('says its own words over the empty text of the host') && shownColumns.length ? 'Nothing to show' : table.empty ?? 'Nothing to show')
    : '';
  const trendHidden = (c: ColumnInput) => c.attributes['trend-text-hidden'] !== undefined;

  /** What is seen, and what assistive technology gets and the eye does not. */
  const seen: string[] = [];
  const onlyRead: string[] = [];
  const captionShown = table['caption-hidden'] === undefined
    ? true : is('shows a caption that was to be hidden');
  if (!(is('draws nothing when there is no column') && !shownColumns.length)) {
    (captionShown ? seen : onlyRead).push(caption);
    seen.push(...labels, emptyWords);
  }
  for (const r of records) {
    r.cells.forEach((c, at) => {
      const column = shownColumns[at];
      if (c.words !== null) {
        if (trendHidden(column) && !is('shows trend text that was to be hidden')) {
          if (!is('takes the hidden trend text from everybody')) onlyRead.push(c.words);
        } else seen.push(c.words);
      }
      if (c.missing && !(trendHidden(column) && is('hides the words of a missing value with the trend text'))) seen.push(c.missing);
      if (c.coverage) seen.push(`${c.coverage[0]} of ${c.coverage[1]}`);
      seen.push(c.note ?? '', c.origin ?? '', c.unreadableShown, c.refusedNote ? 'link not allowed' : '');
      if (c.tone && !TONES.includes(c.tone)) seen.push(c.tone);
    });
  }
  const seenText = seen.join(' ');
  const attributes: string[] = [];
  for (const [at, column] of columns.entries()) {
    column.properties.values.forEach((value, i) => {
      const c = records[i]?.cells[at];
      if (!c?.hidden) return;
      if (typeof value === 'number' && is('keeps a hidden number in a tooltip')) attributes.push(String(value));
      const g = column.properties.coverage?.[i];
      if (g && is('keeps the count of a hidden figure in a name')) attributes.push(`${g.used} of ${g.of}`);
    });
  }
  if (is('writes the key on the row')) attributes.push(...(keys ?? []).map(String));
  attributes.push(...cells.map((c) => c.target ?? ''));
  const everything = [seenText, ...onlyRead, ...attributes].join(' ');

  const trend = shownColumns[0]?.properties.trends?.[0] ?? undefined;
  const firstMissing = records[0]?.cells[0]?.missing;
  const strokes: number[][] = [];
  if (trend && (!firstMissing || is('draws a trend line for a missing value'))) {
    let stroke: number[] = [];
    trend.forEach((reading, i) => {
      const drawn = (typeof reading === 'number' && Number.isFinite(reading))
        || (reading === null && is('draws a missing reading as zero'));
      if (drawn) stroke.push(i);
      else if (stroke.length) { strokes.push(stroke); stroke = []; }
    });
    if (stroke.length) strokes.push(stroke);
  }
  const gapGiven = Boolean(trend?.some((reading) => reading !== null && !Number.isFinite(reading)));

  const pieces = ['caption', 'table', 'header', 'records', 'row', 'cell'];
  if (cells.some((c) => c.missing)) pieces.push('absence');
  if (cells.some((c) => c.coverage) && !is('gives the partial count no name')) pieces.push('coverage');
  if (cells.some((c) => c.refusedNote || c.origin)) pieces.push('link-note');

  // Where the focus is after the new lists, by the key, or without one by link address and record name.
  let focusOn: unknown = null;
  if (focus) {
    const before = (step.columns as ColumnInput[])[0].properties;
    const after = columns[0].properties;
    const was = focus.record!;
    const identity = (p: ColumnInput['properties'], i: number) => `${String(p.links?.[i])} ${String(p.values[i])}`;
    let found: number[] = [];
    if (keys && !is('finds records by name and link although keys are given')) {
      const key = step.properties.keys![was];
      found = keys.flatMap((other, i) => (other === key ? [i] : []));
      if (!found.length && is('gives the focus to the record now at that place when its key is gone')) found = [was];
    } else if (!is('loses the focus whenever there are no keys') || keys) {
      found = after.values.flatMap((_, i) => (identity(after, i) === identity(before, was) ? [i] : []));
      if (found.length > 1 && is('takes the first of two records that are alike')) found = [found[0]];
    }
    focusOn = found.length === 1 ? [found[0], 'name'] : 'part';
  }

  const expected = vector.expect as Record<string, unknown>;
  const list = (key: string) => (expected[key] as string[] | undefined) ?? [];
  const markup = is('reads a value as markup');
  const rowHeaderAt = is('heads each row by its second cell') ? 1 : 0;
  const origins = records.map((r) => r.cells.find((c) => c.origin)?.origin ?? null);
  const dates = records.flatMap((r) => r.cells.flatMap((c, at) => (shownColumns[at].attributes.format === 'date-time' && c.words ? [c.words] : [])));

  return {
    rows: records.map((r) => r.cells.map((c) => (c.missing ? null : c.words))),
    whyNot: cells.flatMap((c) => (c.missing ? [c.missing] : [])),
    reasonsSaid: cells.flatMap((c, i) => (c.missing && !(trendHidden(shownColumns[i % shownColumns.length]) && is('hides the words of a missing value with the trend text')) ? [c.missing] : [])),
    nowhere: list('nowhere').filter((part) => !everything.includes(part)),
    text: list('text').filter((part) => seenText.includes(part) && !(markup && part.startsWith('<img'))),
    noText: list('noText').filter((part) => !seenText.includes(part)),
    textRead: list('textRead').filter((part) => [seenText, ...onlyRead].join(' ').includes(part)),
    noElement: list('noElement').filter((name) => !(markup && name === 'img')),
    covered: records.map((r) => r.cells.find((c) => c.coverage)?.coverage ?? null),
    linkTargets: cells.flatMap((c) => (c.target ? [c.target] : [])),
    refusedSaid: records.map((r) => r.cells.some((c) => c.refusedNote)),
    originsShown: origins,
    warnsAddress: cells.some((c) => c.warns),
    noHandle: !is('gives the followed page a handle'),
    originOnly: !is('sends the whole address as referrer'),
    askedFor: is('fetches the address before a press'),
    tables: is('draws the table without table roles') ? 0 : 1,
    columnHeaders: records.length === 0 && is('drops the headers when there is no record') ? []
      : is('names no more than two column headers') ? labels.slice(0, 2) : labels,
    rowHeaders: records.map((r) => r.cells[rowHeaderAt]?.words ?? ''),
    tabStops: is('stops the keyboard on every cell') ? cells.map((c) => c.words) : [],
    tableName: (captionShown && is('keeps a visible caption out of the name'))
      || (table['caption-hidden'] !== undefined && is('takes the name away with the hidden caption')) ? '' : caption,
    captionShown,
    emptyAcross: emptyWords || null,
    scrollsInside: !is('lets the page scroll sideways'),
    regionReached: !is('scrolls a region the keyboard cannot reach'),
    cellTones: records.map((r) => r.cells.map((c) => c.tone)),
    toneSaid: records.map((r) => (is('gives a tone to the eye only') ? null : r.cells[0]?.tone ?? null)),
    toneSeen: !is('shows a tone by colour alone'),
    times: dates,
    saysUnknownZone: !zoneKnown && !is('says nothing of a zone name it does not know'),
    saysReaderZone: !zoneKnown && !is('does not say whose zone the times are in'),
    strokes,
    gapSaid: gapGiven && !is('says nothing of a reading it cannot draw'),
    images: trend && is('offers the trend line as an image') ? 1 : 0,
    reached: list('reached').filter((part) => cells.some((c) => c.words === part)),
    whereSaid: !is('does not say where the values are'),
    places: [
      ...records.map((r) => r.place + (is('counts the records from one') ? 1 : 0)),
      ...(records.length === 0 && is('keeps an empty row as a record') ? [0] : []),
    ],
    recordsHold: !is('puts a heading row among the records'),
    piecesHeld: list('piecesHeld').filter((name) => pieces.includes(name)),
    foreignPieces: is('uses a name of its own without x-') ? ['summary'] : [],
    columnsMarked: [
      shownColumns.map((c) => c.attributes.key),
      ...records.map(() => (is('marks the columns on their headers only') ? [] : shownColumns.map((c) => c.attributes.key))),
    ],
    missingOn: cells.flatMap((c) => (c.missing ? [[c.missing, is('marks the missing reason on the words only') ? null : c.missing]] : [])),
    focusOn,
    focusName: focusOn === 'part' && is('gives the part that takes the focus no name') ? '' : caption,
    scrollKept: !is('goes back to the start of the scroll'),
    redraws: is('draws after each change') ? Object.keys(changes).length : 1,
  };
}
