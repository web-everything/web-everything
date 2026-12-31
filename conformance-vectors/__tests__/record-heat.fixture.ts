/**
 * A logic model of Record Heat. It draws nothing: it works out, from the inputs of a case, what a right part would let
 * a driver observe, or what a part with one named fault would. It proves no driver.
 */
import type { ConformanceVector } from '../schema.js';

/** The faulty samples, by the words of their line in the harness contract. */
export const samples = [
  'keeps a hidden number in a tooltip', 'shows the wording beside a hidden entry', 'shades the others as if the hidden value counted',
  'calls a hidden value unreadable when what stands there cannot be read', 'reads only the first item of a list of entries',
  'writes a number once when two cells hold it', 'shows a caption that was to be hidden', 'writes the number over the wording of the host',
  'rounds a small number to zero', 'gives zero a fill', 'names the first value as the darkest shade',
  'keeps one text colour on every shade', 'leaves an empty cell blank', 'fills an empty cell as if it held the largest',
  'takes a reason it does not know as not known', 'draws an unreadable value as zero',
  'drops a record with an empty name without a word', 'takes an empty name for a name', 'sums the records of one cell',
  'shows the last record of a cell', 'drops a repeat without a word', 'sorts the headers by name',
  'draws the grid without table roles', 'keeps a visible caption out of the name', 'leaves out what the headers are',
  'takes the name away with the hidden caption', 'hides the unit with the caption', 'lets the page scroll sideways',
  'scrolls a region the keyboard cannot reach', 'says nothing when there is no cell',
  'says only the empty text when records are left out', 'reads a name as markup', 'counts the records from one',
  'gives the count of records left out no name', 'uses a name of its own without x-',
  'marks the missing reason on the words only', 'loses the focus of the region', 'goes back to the start of the scroll',
  'draws after each change', 'writes the key on the cell',
  'squeezes every column into the space however many there are',
  'gives every cell the darkest shade when no value is above zero',
] as const;
export type Sample = (typeof samples)[number];

type Entry = { reason?: string; hidden?: boolean } | null | undefined;
type Lists = {
  rows: unknown[]; columns: unknown[]; values: unknown[]; texts?: (string | null)[];
  absences?: (Entry | Entry[])[]; keys?: unknown[];
};
type Step = { do: string; width?: number; attributes: Record<string, string>; properties: Lists };

/** How a right grid takes a space that is narrower than its text: it scrolls, or it wraps as far as it can first. */
export type Way = 'scrolls' | 'wraps';

export function runVector(vector: ConformanceVector, fault?: Sample, way: Way = 'scrolls'): Record<string, unknown> {
  const steps = vector.steps as unknown as Step[];
  const step = steps[0];
  const set = steps.find((one) => one.do === 'set');
  const is = (sample: Sample) => fault === sample;
  const attributes = step.attributes;
  const p: Lists = { ...step.properties, ...set?.properties };

  const named = (name: unknown): name is string => typeof name === 'string' && (name !== '' || is('takes an empty name for a name'));
  const hiddenEntry = (entry: Entry) => entry?.reason === 'hidden' || entry?.hidden === true;
  const write = (n: number) => n.toLocaleString('en', { maximumFractionDigits: is('rounds a small number to zero') ? 2 : 20 });

  const rowNames: string[] = [];
  const columnNames: string[] = [];
  const shown = new Map<string, number[]>();
  let nameless = 0;
  const length = Math.max(p.rows.length, p.columns.length, p.values.length);
  for (let i = 0; i < length; i += 1) {
    const row = p.rows[i];
    const column = p.columns[i];
    if (!named(row) || !named(column)) { nameless += 1; continue; }
    if (!rowNames.includes(row)) rowNames.push(row);
    if (!columnNames.includes(column)) columnNames.push(column);
    const at = JSON.stringify([row, column]);
    shown.set(at, [...(shown.get(at) ?? []), i]);
  }
  if (is('sorts the headers by name')) { rowNames.sort(); columnNames.sort(); }
  const repeats = [...shown.values()].reduce((sum, records) => sum + records.length - 1, 0);

  const cell = (row: string, column: string) => {
    const records = shown.get(JSON.stringify([row, column])) ?? [];
    const place = records.length ? records[is('shows the last record of a cell') ? records.length - 1 : 0] : null;
    let value = place === null ? null : p.values[place];
    if (records.length > 1 && is('sums the records of one cell')) value = records.reduce((sum, i) => sum + (p.values[i] as number), 0);
    const raw = place === null ? undefined : p.absences?.[place];
    const hidden = Array.isArray(raw)
      ? (is('reads only the first item of a list of entries') ? hiddenEntry(raw[0]) : raw.some(hiddenEntry))
      : hiddenEntry(raw);
    const entry = Array.isArray(raw) ? raw[0] : raw;
    const readable = typeof value === 'number' && Number.isFinite(value) && value >= 0;
    const empty = value === null || value === undefined || value === '';
    let missing: string | null = null;
    let number: number | null = null;
    if (hidden) {
      missing = !empty && !readable && is('calls a hidden value unreadable when what stands there cannot be read') ? 'unreadable' : 'hidden';
    } else if (empty) {
      missing = entry?.reason === 'unknown' ? 'unknown'
        : entry?.reason && is('takes a reason it does not know as not known') ? 'unknown' : 'none';
    } else if (readable) number = value as number;
    else if (is('draws an unreadable value as zero')) number = 0;
    else missing = 'unreadable';
    const wording = place === null ? null : p.texts?.[place] ?? null;
    let words = number === null ? null : wording !== null && !is('writes the number over the wording of the host') ? wording : write(number);
    if (hidden && wording !== null && is('shows the wording beside a hidden entry')) words = wording;
    return { place, value, number, hidden, missing, words };
  };

  const rows = rowNames.map((row) => columnNames.map((column) => cell(row, column)));
  const cells = rows.flat();
  const values = cells.flatMap((c) => (c.number === null ? [] : [c.number]));
  const scale = [...new Set(values.filter((n) => n > 0))].sort((a, b) => a - b);
  const largest = scale.length ? scale[scale.length - 1] : null;
  const rank = (c: (typeof cells)[number]) => {
    if (c.place === null && is('fills an empty cell as if it held the largest')) return scale.length;
    if (c.number === null) return 0;
    if (largest === null && is('gives every cell the darkest shade when no value is above zero')) return 1;
    if (is('gives zero a fill') && values.includes(0)) return c.number === 0 ? 1 : scale.indexOf(c.number) + 2;
    return scale.indexOf(c.number) + 1;
  };
  const darkest = is('names the first value as the darkest shade') ? values[0] ?? null : largest;

  const counts: number[] = [];
  const dropped = is('drops a record with an empty name without a word') ? [...p.rows, ...p.columns].filter((n) => n === '').length : 0;
  if (nameless - dropped > 0) counts.push(nameless - dropped);
  if (repeats && !is('drops a repeat without a word')) counts.push(repeats);
  if (!cells.length && counts.length && is('says only the empty text when records are left out')) counts.length = 0;

  const captionShown = attributes['caption-hidden'] === undefined || is('shows a caption that was to be hidden');
  const unit = attributes.unit && !(is('hides the unit with the caption') && !captionShown) ? attributes.unit : '';
  const labels = is('leaves out what the headers are') ? [] : [attributes['row-label'], attributes['column-label']];
  const emptyWords = cells.length || is('says nothing when there is no cell') ? '' : attributes.empty ?? 'Nothing to show';
  const seen = [
    ...(captionShown ? [attributes.caption] : []), unit, ...labels, ...rowNames, ...columnNames, emptyWords,
    ...cells.map((c) => c.words ?? c.missing),
    darkest === null ? '' : write(darkest), ...counts.map(String),
  ].join(' ');
  const extras: string[] = [];
  cells.forEach((c) => {
    if (c.hidden && typeof c.value === 'number' && is('keeps a hidden number in a tooltip')) extras.push(String(c.value));
  });
  if (is('writes the key on the cell')) extras.push(...(p.keys ?? []).map(String));
  const everything = [seen, attributes.caption, ...extras].join(' ');

  // The layout. A column takes its longest text on one line, or wrapped as far as it goes a few pixels.
  const headings = [rowNames, ...columnNames.map((name, at) => [name, ...rows.map((row) => row[at].words ?? row[at].missing ?? '')])];
  const onOneLine = headings.reduce((sum, texts) => sum + 7 * Math.max(0, ...texts.map((text) => text.length)) + 8, 0);
  const wrapped = 10 * headings.length;
  const room = step.width ?? 800;
  const needed = way === 'wraps' ? wrapped : onOneLine;
  const scrolls = needed > room && !is('lets the page scroll sideways')
    && !is('squeezes every column into the space however many there are');

  const expected = vector.expect as Record<string, unknown>;
  const list = (key: string) => (expected[key] as string[] | undefined) ?? [];
  const markup = is('reads a name as markup');
  const missingCells = cells.filter((c) => c.missing);
  const written = new Set<string>();
  const once = (words: string | null) => {
    if (words === null || !is('writes a number once when two cells hold it')) return words;
    const again = written.has(words);
    written.add(words);
    return again ? '' : words;
  };
  const pieces = ['caption', 'region', 'table', 'header', 'cell'];
  if (cells.some((c) => c.missing)) pieces.push('absence');
  if (counts.length && !is('gives the count of records left out no name')) pieces.push('left-out');

  return {
    cells: rows.map((row) => row.map((c) => (c.missing ? null : once(c.words)))),
    whyNot: missingCells.map((c) => c.missing),
    reasonsSaid: missingCells.filter((c) => !(is('leaves an empty cell blank') && c.place === null)).map((c) => c.missing),
    nowhere: list('nowhere').filter((part) => !everything.includes(part)),
    text: list('text').filter((part) => seen.includes(part) && !(markup && part.startsWith('<b>'))),
    textRead: list('textRead').filter((part) => everything.includes(part)),
    noElement: list('noElement').filter((name) => !(markup && name === 'b')),
    fills: rows.map((row) => row.map(rank)),
    sameFillsWithout: !(is('shades the others as if the hidden value counted') && cells.some((c) => c.hidden && typeof c.value === 'number')),
    darkestSaid: darkest === null ? null : write(darkest),
    readable: !is('keeps one text colour on every shade'),
    zeroRead: cells.flatMap((c) => (c.words === null ? [] : [Number(c.words.replace(/,/g, '')) === 0])),
    countsSaid: counts,
    tables: is('draws the grid without table roles') ? 0 : 1,
    rowHeaders: rowNames,
    columnHeaders: columnNames,
    tableName: (captionShown && is('keeps a visible caption out of the name'))
      || (!captionShown && is('takes the name away with the hidden caption')) ? '' : attributes.caption,
    captionShown,
    scrollsInside: !is('lets the page scroll sideways'),
    regionReached: scrolls ? !is('scrolls a region the keyboard cannot reach') : null,
    regionStop: !is('scrolls a region the keyboard cannot reach'),
    places: cells.flatMap((c) => (c.place === null ? [] : [c.place + (is('counts the records from one') ? 1 : 0)])),
    piecesHeld: list('piecesHeld').filter((name) => pieces.includes(name)),
    foreignPieces: is('uses a name of its own without x-') ? ['legend'] : [],
    missingOn: missingCells.map((c) => [c.missing, is('marks the missing reason on the words only') ? null : c.missing]),
    focusOn: is('loses the focus of the region') ? 'other' : 'region',
    scrollKept: !is('goes back to the start of the scroll'),
    redraws: is('draws after each change') && set ? Object.keys(set.properties).length : 1,
  };
}
