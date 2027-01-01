/**
 * A logic model of Record Table. It draws nothing: it works out, from the inputs of a case, what a right part would let
 * a driver observe, or what a part with one named fault would. It proves no driver.
 */
import type { ConformanceVector } from '../schema.js';
import { asTheContractSays, cellsFollowed, type Runs } from './refused-presses.js';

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
  'takes false for no link given', 'drops a refused link without a word', 'says nothing of an address it will not link', 'follows a link object that has no kind',
  'leads away without showing where', 'leaves out the origin of an address object on its own site', 'refuses another site',
  'says nothing of text that names another address', 'calls an absent link not allowed', 'links a value with no text',
  'drops the note of a value with no text', 'shows an origin where there is no link', 'gives the followed page a handle',
  'sends the whole address as referrer', 'fetches the address before a press', 'reads a value as markup',
  'writes a boolean in a text column as it comes', 'draws the table without table roles', 'heads each row by its second cell',
  'names no more than two column headers', 'stops the keyboard on every cell', 'keeps a visible caption out of the name',
  'takes the name away with the hidden caption', 'shows a caption that was to be hidden',
  'drops the headers when there is no record', 'says its own words over the empty text of the host', 'keeps an empty row as a record',
  'draws nothing when there is no column', 'lets the page scroll sideways', 'scrolls a region the keyboard cannot reach',
  'squeezes every column into the space however many there are',
  'shows a tone by colour alone', 'gives a tone to the eye only', 'puts the shape of a tone before the state word',
  'gives the state word no name', 'names the first state word only', 'draws only in the next frame', 'draws a change only in the next frame', 'passes an unknown tone word on',
  'puts a tone on a missing value', 'rounds a duration up', 'leaves out the zero part of a duration', 'moves a date alone into the zone west of Greenwich',
  'writes times in the reader zone although a zone is named', 'uses UTC for a zone name it does not know',
  'says nothing of a zone name it does not know', 'does not say whose zone the times are in', 'draws a missing reading as zero', 'draws across a gap and names the right readings',
  'marks the last reading it can draw', 'gives the newest reading no mark',
  'marks an older reading where the newest cannot be read', 'writes no address on a link and follows it by a script',
  'follows a refused address by a script', 'follows a refused address on a later press only',
  'sends the press on a link elsewhere', 'stops the press on a link',
  'opens another address after the right one', 'opens a link to another site as it draws and stops its press',
  'trusts the address of a link object', 'looks at the user name and not at the password',
  'says nothing of a reading it cannot draw', 'offers the trend line as an image', 'takes the hidden trend text from everybody',
  'shows trend text that was to be hidden', 'hides the words of a missing value with the trend text',
  'draws a trend line for a missing value', 'drops a column that is for wide screens', 'does not say where the values are',
  'counts the records from one', 'puts a heading row among the records', 'gives the partial count no name',
  'uses a name of its own without x-', 'marks the columns on their headers only', 'marks the missing reason on the words only',
  'finds records by name and link although keys are given', 'goes back to the start of the scroll', 'lets the record with the focus move away',
  'gives the focus to the record now at that place when its key is gone', 'gives the part that takes the focus no name',
  'finds a record by its name alone', 'asks for the same name beside an address that is the only one',
  'takes a record by an address that two had before', 'takes the first record that has the address now',
  'takes the first of two records that are alike', 'takes the first record that has the key','loses the focus whenever there are no keys',
  'draws after each change', 'writes the key on the row',
  // The page's own elements (RV-18, RT-11).
  'takes an element without visible words for no value', 'drops the note beside an element',
  'puts a copy of a button into the cell', 'keeps a button out of the keyboard order',
  'builds an element from an object that describes one', 'puts an element into a column of any format',
  'shows an element beside a hidden entry', 'says nothing to the developer about a hidden element',
  'leaves a row headed by an element without a name', 'uses the link given for an element',
  'does not warn about a link given for an element', 'takes an element out of its place in a redraw',
  'builds a given element anew in a redraw', 'leaves the elements at their old places',
  'loses the focus of an element that moves', 'clears what was typed when an element moves',
  'moves one element to the second cell that was given it',
  'leaves the other cells as they were while the elements keep their places',
  'shows an element with a link where the link is refused', 'leaves an element with nothing to say as it is',
  'calls a decoration missing', 'takes the element that names a row for decoration', 'drops a given reason beside a decoration',
  'looks for a link only at the element itself', 'shows a closed element where the link is refused',
  'does not see a link that is refused later', 'draws no row for a record that comes later',
  'keeps the row of a record that has gone', 'does not look again into an element that was changed',
  'keeps an element without a link out where the link is refused', 'leaves the focus nowhere when the element that had it goes',
  'calls an image with an empty alt missing',
  'keeps the place only when records come', 'takes the record at the old place when records go',
  'pads the cells inside a page element like its own', 'fills the values inside a page element like its own',
  'lets an element through where the address is refused',
  'hides the words of a reason beside a decoration',
  'keeps an element with a link out although its link is not refused', 'says nothing for an element that it keeps out',
  'leaves the focus on the part whenever a record goes', 'keeps the place of the row by its distance from the end',
  'tells nothing of an element beside a trend line',
  'hides a picture of the page and says its name as text',
  'hides a picture of the page and offers the trend line in its place',
  'keeps the tone of a hidden value',
  'draws the shape of the tone of a hidden value',
  'keeps the tone of a hidden value in a tooltip',
  'takes the tone from every cell of a row with a hidden name',
] as const;
export type Sample = (typeof samples)[number];

type PageElement = {
  id: string; kind: string; words?: string; name?: string; href?: string; decoration?: boolean; places: { column: string; record: number }[];
  inside?: { piece: string }[];
};

/** What the part can read of an element: its words, else its name. Into a closed one it cannot look. */
const readable = (one: PageElement) => (one.kind === 'closed' ? '' : one.words) || one.name || '';

/** What a right table, or one with a named fault, shows of the page's own elements. */
function runElements(vector: ConformanceVector, fault: Sample | undefined, runs: Runs): Record<string, unknown> {
  const steps = vector.steps as unknown as Array<{
    do: string; record?: number; column?: string; element?: string; text?: string; elements?: PageElement[];
    columns: unknown; properties: { keys?: unknown[] };
  }>;
  const is = (sample: Sample) => fault === sample;
  const first = steps[0];
  const set = steps.find((one) => one.do === 'set');
  const focus = steps.find((one) => one.do === 'focus');
  const typing = steps.find((one) => one.do === 'type');
  const given = first.elements!;
  const samePlaces = set !== undefined && JSON.stringify(set.elements!.map((one) => one.places)) === JSON.stringify(given.map((one) => one.places));
  // The rest is the ordinary table: it gets the words of an element as the value of its cell, so that every rule for a
  // value, what stands beside it and its link holds there too, and every fault shows there.
  const stale = samePlaces && is('leaves the other cells as they were while the elements keep their places');
  const changes = (stale ? {} : set?.columns ?? {}) as Record<string, Partial<ColumnInput['properties']>>;
  const columns = (first.columns as ColumnInput[]).map((c) => ({
    attributes: c.attributes,
    properties: {
      ...c.properties, ...changes[c.attributes.key],
      ...(is('does not see a link that is refused later') ? { links: c.properties.links } : {}),
    },
  }));
  // A link that the page puts into its element after the element is drawn.
  const addedLinks = new Map((steps as unknown as { do: string; element?: string; href?: string }[])
    .filter((one) => one.do === 'add-link').map((one) => [one.element!, one.href!]));
  const after = (set && !is('leaves the elements at their old places') ? set.elements! : given)
    .map((one) => (addedLinks.has(one.id) ? { ...one, kind: 'holder', href: addedLinks.get(one.id) } : one));
  const plainOf = (list: ColumnInput[]) => runPlain({
    ...vector,
    steps: [{ ...first, columns: list }, ...(set ? [{ ...set, columns: {} }] : [])],
  } as unknown as ConformanceVector, fault, runs);

  type Place = { element: PageElement; key: string; record: number; stands: boolean; nothing: boolean; marked: boolean; reasonGiven: boolean; link: unknown; refused: boolean };
  const places: Place[] = after.flatMap((element) => element.places.map((at, i) => {
    const column = columns.find((c) => c.attributes.key === at.column)!;
    const inText = (column.attributes.format ?? 'text') === 'text' || is('puts an element into a column of any format');
    const only = (i > 0) === (element.places.length > 1 && is('moves one element to the second cell that was given it'));
    // The first column names the record, so what stands there is never decoration.
    const marked = element.decoration === true || (element.kind === 'image' && !is('calls an image with an empty alt missing'));
    const decorates = marked && !is('calls a decoration missing')
      && (at.column !== columns[0].attributes.key || is('takes the element that names a row for decoration'));
    return {
      element, key: at.column, record: at.record, stands: inText && only, nothing: !readable(element) && !decorates, marked,
      reasonGiven: Boolean(column.properties.absences?.[at.record]) && !is('drops a given reason beside a decoration'),
      link: column.properties.links?.[at.record], refused: false,
    };
  }));
  const saysOf = ({ element: one, nothing, reasonGiven }: Place) => {
    if (!one.words && is('takes an element without visible words for no value')) return '';
    // A blank is a value that shows nothing; an empty text is a missing one.
    const blank = (!nothing && !reasonGiven) || is('leaves an element with nothing to say as it is');
    return readable(one) || (blank ? ' ' : '');
  };
  /** The columns with what each element says as the value; an element that cannot stand there is an unreadable value. */
  const filled = (says: (place: Place) => unknown, links: (place: Place) => unknown) => columns.map((c) => {
    const here = places.filter((one) => one.key === c.attributes.key);
    if (!here.length) return c;
    const properties = { ...c.properties, values: [...c.properties.values], links: [...(c.properties.links ?? [])], notes: [...(c.properties.notes ?? [])] };
    for (const one of here) {
      properties.values[one.record] = one.stands ? says(one) : {};
      properties.links[one.record] = links(one);
      if (is('drops the note beside an element')) properties.notes[one.record] = null;
    }
    return { ...c, properties };
  });
  const cellOf = (table: ReturnType<typeof runPlain>, one: Place) => table.records.find((r) => r.place === one.record)
    ?.cells.find((c) => c.key === one.key);

  // Where the host refused the link, an element that holds one, or that cannot be looked into, does not stand there.
  // The link is judged as beside a text, whatever the element says.
  const asGiven = plainOf(filled(() => 'a text', (one) => one.link));
  for (const one of places) one.refused = cellOf(asGiven, one)?.refused ?? false;
  const keptOut = (one: Place) => (one.refused || is('keeps an element with a link out although its link is not refused')) && (one.element.kind === 'link'
    || (one.element.kind === 'holder' && !is('looks for a link only at the element itself'))
    || (one.element.kind === 'closed' && !is('shows a closed element where the link is refused'))
    || is('keeps an element without a link out where the link is refused'))
    && !is('shows an element with a link where the link is refused')
    && !(addedLinks.has(one.element.id) && is('does not look again into an element that was changed'));
  // A link that is given for an element is not used; a refusal is still said.
  const table = plainOf(filled(
    (one) => (keptOut(one) && is('says nothing for an element that it keeps out') ? ' '
      : keptOut(one) && !readable(one.element) ? {} : saysOf(one)), (one) => (one.refused ? one.link : undefined),
  ));
  const hiddenAt = (one: Place) => cellOf(table, one)?.hidden ?? false;

  const built = columns.flatMap((c) => c.properties.values.flatMap((value, record) => (
    value !== null && typeof value === 'object' && is('builds an element from an object that describes one')
      ? [{ element: { id: 'built', kind: (value as { element: string }).element, words: (value as { words: string }).words, places: [] } as PageElement, key: c.attributes.key, record }]
      : [])));
  const order = (one: { key: string; record: number }) => one.record * columns.length + columns.findIndex((c) => c.attributes.key === one.key);
  const stands = [
    ...places.filter((one) => cellOf(table, one) && (hiddenAt(one) ? is('shows an element beside a hidden entry') : one.stands && !keptOut(one))),
    ...built,
  ].sort((a, b) => order(a) - order(b));

  // Where each element stood before the last lists, and where it stands now.
  const placeOf = (list: PageElement[], id: string) => JSON.stringify(list.find((one) => one.id === id)?.places);
  let focusOn: unknown = null;
  let typed = typing?.text ?? '';
  const rebuilt: string[] = [];
  if (focus) {
    const held = given.find((one) => one.places.some((p) => p.column === focus.column && p.record === focus.record))!;
    const now = after.find((one) => one.id === held.id)?.places[0];
    if (now) focusOn = [now.record, now.column];
    else focusOn = is('leaves the focus nowhere when the element that had it goes') ? 'other' : 'part';
    const moved = now !== undefined && placeOf(given, held.id) !== placeOf(after, held.id);
    if (set && now && !moved && is('takes an element out of its place in a redraw')) focusOn = 'part';
    if (set && !moved && is('builds a given element anew in a redraw')) {
      typed = '';
      rebuilt.push(...after.map((one) => one.id));
    }
    if (moved && is('loses the focus of an element that moves')) focusOn = 'part';
    if (moved && is('clears what was typed when an element moves')) typed = '';
  }

  const warned = places.some((one) => {
    if (hiddenAt(one)) return !is('says nothing to the developer about a hidden element');
    const absent = (one.link as LinkObject | null | undefined)?.state === 'absent';
    if (one.link && !absent && !one.refused && !is('does not warn about a link given for an element')) return true;
    return keptOut(one) || (one.stands && one.nothing && !is('leaves an element with nothing to say as it is'));
  });

  const { observed } = table;
  const expected = vector.expect as Record<string, unknown>;
  const list = (key: string) => (expected[key] as string[] | undefined) ?? [];
  // Whatever an element shows, is called or leads to is in the page.
  const fromElements = stands.flatMap(({ element: one }) => [one.words, one.name, one.href]).filter(Boolean).join(' ');
  const controls = stands.map((one) => one.element).filter((one) => ['button', 'link', 'holder', 'field'].includes(one.kind)
    && !(one.id === 'b' && is('keeps a button out of the keyboard order')));
  // A press on a link in an element is a press on a link: the same faults show there.
  const targets = stands.flatMap((one) => {
    const link = is('uses the link given for an element') ? (one as Place).link as string : one.element.href;
    return link ? [pressed(new URL(link, PAGE).href, fault)] : [];
  });

  // The model draws nothing, so it has the table's own style rules as a list: the piece each one is for, what it sets,
  // and whether it also reaches that piece inside an element of the page.
  const rules = [
    { piece: 'cell', sets: ['size', 'padding', 'border'], inside: is('pads the cells inside a page element like its own') },
    { piece: 'value', sets: ['background'], inside: is('fills the values inside a page element like its own') },
  ];
  const besideTrend = (key: string) => columns.some((c) => c.attributes.key === key && c.properties.trends);
  const insideLooks = stands.flatMap(({ element: one }) => (one.inside ?? []).map(({ piece }) => [one.id, piece,
    ['size', 'padding', 'border', 'background'].filter((property) => !rules.some((rule) => rule.piece === piece
      && rule.inside && rule.sets.includes(property)))]));

  return {
    ...observed,
    insideLooks,
    elementsIn: stands.map((one) => [one.record, one.key, one.element.id]),
    // The page's own pictures keep their place among the images; the table's line has no name of its own.
    imageNames: [
      ...stands.filter(({ element: one, ...at }) => one.kind === 'drawing' && !one.decoration
        && !is('hides a picture of the page and says its name as text')
        && !(is('hides a picture of the page and offers the trend line in its place') && besideTrend(at.key))
        && !(is('tells nothing of an element beside a trend line') && besideTrend(at.key))).map(({ element: one }) => one.name ?? ''),
      ...(is('hides a picture of the page and offers the trend line in its place')
        && columns.some((c) => c.properties.trends) ? [''] : []),
      ...Array.from({ length: observed.images as number }, () => ''),
    ],
    elementsKept: stands.map((one) => one.element.id).filter((id) => !rebuilt.includes(id)),
    textRead: list('textRead').filter((part) => `${table.read} ${fromElements}`.includes(part)
      && !(is('tells nothing of an element beside a trend line') && stands.some((one) => readable(one.element) === part
        && besideTrend(one.key)))),
    nowhere: list('nowhere').filter((part) => !`${table.everything} ${fromElements}`.includes(part)),
    whyNot: table.records.flatMap((r) => r.cells.flatMap((c) => (
      c.missing && !built.some((one) => one.key === c.key && one.record === r.place) ? [c.missing] : []))),
    reasonsSaid: table.records.flatMap((r) => r.cells.flatMap((c) => (
      c.missing && !(is('hides the words of a reason beside a decoration')
        && places.some((one) => one.key === c.key && one.record === r.place && one.marked && one.reasonGiven))
        ? [c.missing] : []))),
    tabStops: [...observed.tabStops as unknown[], ...controls.map((one) => one.words || one.name)],
    pressed: steps.filter((one) => one.do === 'press').map((one) => one.element!)
      .filter(() => !is('puts a copy of a button into the cell')),
    rowHeaders: (observed.rowHeaders as string[]).map((name, i) => (
      is('leaves a row headed by an element without a name') && stands.some((one) => one.record === i && one.key === columns[0].attributes.key) ? '' : name)),
    linkTargets: [...observed.linkTargets as string[], ...targets],
    warned,
    focusOn,
    typed,
  };
}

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

/** What the driver gives for a press on a link: the address, or that a press opened none, another one, or one too early. */
function pressed(href: string, fault: Sample | undefined): string {
  const elsewhere = 'https://elsewhere.example/';
  const early = fault === 'opens a link to another site as it draws and stops its press' && new URL(href).origin !== PAGE.origin;
  const before = early ? [href] : [];
  const after = early || fault === 'stops the press on a link' ? []
    : fault === 'sends the press on a link elsewhere' ? [elsewhere]
      : fault === 'opens another address after the right one' ? [href, elsewhere] : [href];
  return !before.length && after.length === 1 && after[0] === href ? href : 'not as pressed';
}

/** How a right table takes a space that is narrower than its text: it scrolls, wraps as far as it can first, or opens rows. */
export type Way = 'scrolls' | 'wraps' | 'opens';

export function runVector(
  vector: ConformanceVector, fault?: Sample, runs: Runs = asTheContractSays, way: Way = 'scrolls',
): Record<string, unknown> {
  const draw = 'elements' in (vector.steps[0] ?? {})
    ? (one: ConformanceVector) => runElements(one, fault, runs)
    : (one: ConformanceVector) => runPlain(one, fault, runs, way).observed;
  const observed = draw(vector);
  // A `read` step notes what stands there before the lists are set anew.
  const reads = (vector.steps as unknown as { do: string; of?: string[] }[]).filter((one) => one.do === 'read');
  if (!reads.length) return observed;
  const before = draw({ ...vector, steps: [vector.steps[0]!] } as ConformanceVector);
  return { ...observed, readings: reads.map((one) => Object.fromEntries((one.of ?? []).map((key) => [key, before[key]]))) };
}

/** A table without elements of the page: its records, cell by cell, and what a driver would observe. */
function runPlain(vector: ConformanceVector, fault: Sample | undefined, runs: Runs, way: Way = 'scrolls') {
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
  // Faults in the rows that come and go: a record is told by the text of its first column.
  const firstColumns = steps[0]!.columns as ColumnInput[];
  const firstNames = firstColumns[0]?.properties.values ?? [];
  const nextNames = columns[0]?.properties.values ?? [];
  const gone = firstNames.flatMap((value, i) => (nextNames.includes(value) ? [] : [i]));
  if (is('draws no row for a record that comes later')) {
    for (const column of columns) column.properties.values = column.properties.values.slice(0, firstNames.length);
  }
  if (is('keeps the row of a record that has gone')) {
    columns.forEach((column, at) => {
      const before = firstColumns[at]!.properties.values;
      column.properties.values = [...column.properties.values, ...gone.map((i) => before[i])];
    });
  }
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
      return `${Math.floor(rest / 3600)}:${two(Math.floor(rest / 60) % 60)}:${two(rest % 60)}`;
    }
    const units = [['d', 86400], ['h', 3600], ['m', 60], ['s', 1]] as const;
    const first = units.findIndex(([, size]) => rest >= size);
    const written: string[] = [];
    for (const [unit, size] of units.slice(first < 0 ? 3 : first).slice(0, form === 'two' ? 2 : 1)) {
      const many = Math.floor(rest / size);
      rest %= size;
      if (many || !written.length || !is('leaves out the zero part of a duration')) written.push(`${many}${unit}`);
    }
    return written.join(' ');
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
    /** What was given for a hidden cell: only a faulty part makes anything of it. */
    const under = hidden ? tone : null;
    if (words === null && !is('puts a tone on a missing value') && !(hidden && is('keeps the tone of a hidden value'))) tone = null;

    let target: string | null = null;
    let refusedNote = false;
    let refused = false;
    let origin: string | null = null;
    let warns = false;
    /** Set once an address was there to be judged. */
    let judged = false;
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
      refused = refusedLink;
      refusedNote = refusedLink && !is('drops a refused link without a word');
      if (address !== undefined) {
        judged = true;
        const url = new URL(address, PAGE);
        const scheme = is('compares the scheme letter for letter') && address !== 'javascript:void(0)' && /script:/i.test(address);
        const web = url.protocol === 'http:' || url.protocol === 'https:' || scheme
          || (is('blocks script addresses only') && url.protocol === 'mailto:');
        const user = url.username !== '' || (url.password !== '' && !is('looks at the user name and not at the password'));
        const away = url.origin !== PAGE.origin;
        const trusted = object !== undefined && is('trusts the address of a link object');
        if (trusted || (web && (!user || is('looks at the scheme and not at the user name')) && !(away && !user && is('refuses another site') && !object))) {
          target = url.href;
          const sameSiteObject = object?.kind === 'address' && !away;
          if ((away || object?.kind === 'address') && !(away && !object && is('leads away without showing where'))
            && !(sameSiteObject && is('leaves out the origin of an address object on its own site'))) origin = url.origin;
          warns = object?.flag === 'text-names-another-address' && !is('says nothing of text that names another address');
        } else {
          refused = !is('lets an element through where the address is refused');
          refusedNote = !is('drops a refused link without a word') && !is('says nothing of an address it will not link');
        }
      }
    }
    if (value === null && link && is('shows an origin where there is no link')) origin = PAGE.origin;
    let note = p.notes?.[i] ?? null;
    if (value === null && is('drops the note of a value with no text')) note = null;
    if (words !== null && target === null && (judged && (refused || typeof link === 'string'))
      && is('drops the text with the address it will not link')) words = '';
    const unreadableShown = hidden && !empty && read(value, column.attributes) === null && is('shows what it cannot read beside a hidden entry')
      ? (typeof value === 'object' ? JSON.stringify(value) : String(value ?? '')) : '';
    return { key: column.attributes.key, refused, words, missing, hidden, coverage, tone, under, target, refusedNote, origin, warns, note, value, unreadableShown, link };
  };

  let records = Array.from({ length: count }, (_, i) => ({ place: i, cells: shownColumns.map((c) => cell(c, i)) }));
  const firstWords = (r: (typeof records)[number]) => r.cells[0]?.words ?? '';
  if (is('sorts the records by name') && columns[0]?.attributes.key === 'name') records = [...records].sort((a, b) => firstWords(a).localeCompare(firstWords(b)));
  if (is('merges two records that read alike') && columns[0]?.attributes.key === 'name') {
    records = records.filter((r, i) => r.cells.length !== 1 || r.cells[0].link !== undefined || firstWords(r) === ''
      || records.findIndex((other) => firstWords(other) === firstWords(r)) === i);
  }

  if (is('takes the tone from every cell of a row with a hidden name')) {
    records = records.map((r) => (r.cells[0]?.hidden ? { ...r, cells: r.cells.map((c) => ({ ...c, tone: null })) } : r));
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
  attributes.push(...cells.map((c) => c.target ?? ''), ...cells.map((c) => c.tone ?? ''));
  if (is('keeps the tone of a hidden value in a tooltip')) attributes.push(...cells.map((c) => c.under ?? ''));
  const everything = [seenText, ...onlyRead, ...attributes].join(' ');

  const trendAt = Math.max(shownColumns.findIndex((c) => c.properties.trends), 0);
  const trend = shownColumns[trendAt]?.properties.trends?.[0] ?? undefined;
  const firstMissing = records[0]?.cells[trendAt]?.missing;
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
  /** What the driver gives for a link: its `href`, or that the press went nowhere or to another address. */
  const linkTarget = (href: string) => (is('writes no address on a link and follows it by a script') ? '' : pressed(href, fault));
  // The mark of the last reading is for the newest reading of the line only.
  const marks = (readings: unknown[] | undefined) => {
    if (!readings || is('gives the newest reading no mark')) return [];
    const drawn = (i: number) => (typeof readings[i] === 'number' && Number.isFinite(readings[i]))
      || (readings[i] === null && is('draws a missing reading as zero'));
    let at = readings.length - 1;
    while (is('marks the last reading it can draw') && at > 0 && !drawn(at)) at -= 1;
    if (is('marks an older reading where the newest cannot be read') && readings[at] !== null) while (at > 0 && !drawn(at)) at -= 1;
    return at >= 0 && drawn(at) ? [at] : [];
  };
  const trendBefore = (step.columns as ColumnInput[])[trendAt]?.properties.trends?.[0] ?? undefined;
  const gapGiven = Boolean(trend?.some((reading) => reading !== null && !Number.isFinite(reading)));

  const pieces = ['caption', 'table', 'header', 'records', 'row', 'cell'];
  if (cells.some((c) => c.missing)) pieces.push('absence');
  const stated = columns.some((c) => c.attributes.format === 'status') && cells.some((c) => c.words !== null)
    && !is('gives the state word no name');
  if (stated) pieces.push('state');
  if (cells.some((c) => c.coverage) && !is('gives the partial count no name')) pieces.push('coverage');
  if (cells.some((c) => c.refusedNote || c.origin)) pieces.push('link-note');

  // Where the focus is after the new lists, by the key, or without one by link address and record name, or by an address that is the only one.
  let focusOn: unknown = null;
  let belowMoved = false;
  if (focus) {
    const before = (step.columns as ColumnInput[])[0].properties;
    const after = columns[0].properties;
    const was = focus.record!;
    const identity = (p: ColumnInput['properties'], i: number) => `${String(p.links?.[i])} ${String(p.values[i])}`;
    let found: number[] = [];
    if (keys && !is('finds records by name and link although keys are given')) {
      const key = step.properties.keys![was];
      found = keys.flatMap((other, i) => (other === key ? [i] : []));
      if (is('takes the first record that has the key')) found = found.slice(0, 1);
      if (!found.length && is('gives the focus to the record now at that place when its key is gone')) found = [was];
    } else if (!is('loses the focus whenever there are no keys') || keys) {
      found = after.values.flatMap((_, i) => (identity(after, i) === identity(before, was) ? [i] : []));
      // The address alone, when one record had it and one has it now.
      const address = before.links?.[was];
      const withIt = (p: ColumnInput['properties']) => (p.links ?? []).flatMap((other, i) => (address && other === address ? [i] : []));
      if (!found.length && withIt(after).length === 1 && !is('asks for the same name beside an address that is the only one')
        && (withIt(before).length === 1 || is('takes a record by an address that two had before'))) found = withIt(after);
      if (!found.length && address && is('takes the first record that has the address now')) found = withIt(after).slice(0, 1);
      if (!found.length && is('finds a record by its name alone')) {
        found = after.values.flatMap((other, i) => (other === before.values[was] ? [i] : []));
      }
      if (found.length > 1 && is('takes the first of two records that are alike')) found = [found[0]];
    }
    if (after.values.length < before.values.length && is('takes the record at the old place when records go')) found = [was];
    const gone = before.values.some((_, i) => !(keys
      ? keys.includes(step.properties.keys?.[i])
      : after.values.some((__, j) => identity(after, j) === identity(before, i))));
    if (gone && is('leaves the focus on the part whenever a record goes')) found = [];
    focusOn = found.length === 1 ? [found[0], 'name'] : 'part';
    // How many records stand below the one with the focus, before and after.
    if (found.length === 1) belowMoved = after.values.length - 1 - found[0]! !== before.values.length - 1 - was;
  }

  const fewer = changes.name?.values !== undefined
    && changes.name.values.length < (step.columns as ColumnInput[])[0].properties.values.length;
  const expected = vector.expect as Record<string, unknown>;
  const list = (key: string) => (expected[key] as string[] | undefined) ?? [];
  const markup = is('reads a value as markup');
  const rowHeaderAt = is('heads each row by its second cell') ? 1 : 0;
  const origins = records.map((r) => r.cells.find((c) => c.origin)?.origin ?? null);
  const dates = records.flatMap((r) => r.cells.flatMap((c, at) => (shownColumns[at].attributes.format === 'date-time' && c.words ? [c.words] : [])));

  /** The refused links that a driver sees followed, by their place. */
  const refusedAt = cells.flatMap((c, i) => (!c.target && c.refusedNote ? [i] : []));
  const followed = cellsFollowed(refusedAt, runs, (before) => is('follows a refused address by a script')
    || (before > 0 && is('follows a refused address on a later press only')));

  // The layout. A column takes its longest text on one line, or wrapped as far as it goes a few pixels.
  const onOneLine = shownColumns.reduce((sum, c, at) => sum + 16
    + 7 * Math.max(c.attributes.label.length, ...records.map((r) => r.cells[at].words?.length ?? 0)), 0);
  const wrapped = 10 * shownColumns.length;
  const needed = way === 'wraps' ? wrapped : onOneLine;
  const tooNarrow = needed > (step.width ?? 800);
  let layout: 'scrolled' | 'opened' | 'fitted' = 'fitted';
  if (tooNarrow && !is('lets the page scroll sideways') && !is('squeezes every column into the space however many there are')) {
    layout = way === 'opens' ? 'opened' : 'scrolled';
  }
  const regionReached = layout === 'scrolled' ? !is('scrolls a region the keyboard cannot reach') : null;

  const observed: Record<string, unknown> = {
    rows: records.map((r) => r.cells.map((c) => (c.missing ? null : c.words))),
    whyNot: cells.flatMap((c) => (c.missing ? [c.missing] : [])),
    reasonsSaid: cells.flatMap((c, i) => (c.missing && !(trendHidden(shownColumns[i % shownColumns.length]) && is('hides the words of a missing value with the trend text')) ? [c.missing] : [])),
    nowhere: list('nowhere').filter((part) => !everything.includes(part)),
    text: list('text').filter((part) => seenText.includes(part) && !(markup && part.startsWith('<img'))),
    noText: list('noText').filter((part) => !seenText.includes(part)),
    textRead: list('textRead').filter((part) => [seenText, ...onlyRead].join(' ').includes(part)),
    noElement: list('noElement').filter((name) => !(markup && name === 'img')),
    covered: records.map((r) => r.cells.find((c) => c.coverage)?.coverage ?? null),
    linkTargets: cells.flatMap((c, i) => (c.target ? [linkTarget(c.target)]
      : followed.has(i) ? ['refused, but followed'] : [])),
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
    madeRoom: layout !== 'fitted',
    regionReachedIfScrolled: regionReached !== false,
    cellTones: records.map((r) => r.cells.map((c) => c.tone)),
    toneSaid: records.map((r) => (is('gives a tone to the eye only') ? null : r.cells[0]?.tone ?? null)),
    stateWords: records.map((_, at) => (stated && !(at > 0 && is('names the first state word only')) ? 1 : 0)),
    markersOutside: stated && is('puts the shape of a tone before the state word') ? cells.filter((c) => c.tone).length : 0,
    drawnInTurn: !is('draws only in the next frame') && !(steps.at(-1)!.do === 'set' && is('draws a change only in the next frame')),
    toneSeen: !is('shows a tone by colour alone'),
    cellLooksToned: records.map((r) => r.cells.map((c) => c.tone !== null
      || (c.under !== null && is('draws the shape of the tone of a hidden value')))),
    times: dates,
    saysUnknownZone: !zoneKnown && !is('says nothing of a zone name it does not know'),
    saysReaderZone: !zoneKnown && !is('does not say whose zone the times are in'),
    // The driver finds something drawn between two strokes, whatever their numbers say.
    strokes: is('draws across a gap and names the right readings')
      ? strokes.map((stroke, i) => (i < strokes.length - 1 ? 'not as drawn' : stroke)) : strokes,
    marked: marks(trend),
    markedBefore: marks(trendBefore),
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
    rowStays: !is('lets the record with the focus move away') && !(fewer && is('keeps the place only when records come'))
      && !(belowMoved && is('keeps the place of the row by its distance from the end')),
    scrollKept: !is('goes back to the start of the scroll'),
    redraws: is('draws after each change') ? Object.keys(changes).length : 1,
  };
  return { records, observed, everything, read: [seenText, ...onlyRead].join(' ') };
}
