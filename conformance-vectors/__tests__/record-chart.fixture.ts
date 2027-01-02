/**
 * A logic model of the split bars and columns of Record Chart. It draws nothing: it works out, from the inputs of a
 * case, what a right part would let a driver observe, or what a part with one named fault would. It proves no driver.
 */
import type { ConformanceVector } from '../schema.js';

/** A browser's measures and the arithmetic on them are not exact, so they are rounded before they meet a limit. */
const toHundredth = (pixels: number) => Math.round(pixels * 100) / 100;
const toMillionth = (share: number) => Math.round(share * 1e6) / 1e6;

/** The faulty samples, by the words of their line in the harness contract. */
export const samples = [
  'draws a key for each record', 'lists the parts in another order', 'heads the text in another order',
  'drops a part that is zero everywhere from the key', 'draws a mark for a part of zero', 'numbers the marks by what is drawn',
  'tells the parts apart by colour alone', 'swaps two colours in the key', 'gives two parts of one tone the same sign',
  'repeats a sign after the sixth part', 'groups the parts after the sixth', 'merges two parts of one name',
  'scales each record to the full length', 'gives no total', "writes its own total over the host's",
  'shows the values table without a control', 'lets a very small part vanish', 'adds length for the smallest mark',
  'does not say that a record is drawn longer', 'does not name a part too small for its sign',
  'names narrow marks instead of using a pattern', 'takes a missing part for zero', 'draws a mark for a missing part',
  'takes a missing record for zeros', 'draws a mark for a missing record', 'says what is missing only behind the control',
  'calls a zero part missing beside the drawing', 'counts a hidden value in the sum',
  'drops the number of a value below zero', 'takes a value below zero from the total', 'says no sentence',
  'gives a partial sum as if complete', 'says values are missing when none is',
  'gives a sum of zero for a part with nothing to add', 'drops a value past the last part without a word',
  'reads a single number as the first part', 'drops the partial count of the host', 'gives the partial count of a hidden value',
  'writes the count of a hidden figure in short', 'gives the partial count of a hidden value where a number is given',
  'gives the partial count of a hidden value in a line and parts', 'drops the partial count beside every missing value',
  'hides the count only where the last part is hidden',
  'says of a hidden value that a part of it is missing', 'writes the count of a hidden figure as a share',
  'writes the count of a hidden figure with two decimals', 'draws a hidden number',
  'reads a list of absences for the value and not for its partial count',
  'hides the count only where the first or the last part is hidden', 'keeps the count of a figure that is hidden later',
  'leaves the stack of a part that is hidden later', 'joins a line across a hidden value',
  'draws a length of as many pixels as the hidden partial count', 'puts the hidden partial count into an identifier of its own',
  'puts a hidden name into an identifier of its own', 'joins the hidden partial count to an end that changes',
  'gives a place only where a tone is given',
  'does not hear of a caption-hidden set later without a value',
  'keeps back every partial count beside a hidden value', 'reads only the last entry of a list of absences for hidden',
  'writes the count of a hidden figure as a share with three decimals',
  "writes its own number over the host's wording", 'takes the tone of the record',
  'names every small mark of many records', 'does not say where the small marks are read',
  'draws patterns that differ only in the width of stripes', 'keeps the old key when the marks change to patterns',
  'shows a hidden value in a label', 'takes a number that is not finite as a value', 'makes each mark an image',
  'takes the longest record from the raw lists', 'calls every missing part no value', 'calls a missing part unreadable',
  'draws marks to scale however small', 'names a part once already at three records',
  "drops the host's count where there is no total", "shows the host's count when nothing is missing",
  "gives the host's count as the count of parts",'writes two bare counts', "names no record for the host's count",
  'reads only a list of absences', 'keeps the wide drawing after a resize',
  'lets a sum with a partial record look whole', 'says it once for each part', 'counts a partial record that adds nothing',
  'says a record is partial when none is', 'gives a tone by colour alone', 'writes an unknown tone word',
  'reads only the first item of a list of absences for hidden', 'keeps the link of a record whose value is hidden later',
  'keeps its sentence until the values are set again', 'keeps the text of a part that is hidden later',
  'writes the count of a hidden figure as a decimal fraction',
  'reads an entry for the whole record only when it says hidden',
  'writes the host total beside a hidden part', 'writes the host total where there is no total',
  'counts a wholly hidden record in the sums and scale', 'draws the parts of a record all the same length',
  'gives a seventh part a colour of its own', 'reads an empty list of part names as split',
  'splits a line or parts by the part names', 'falls back to the tone of the record',
  'reads a part name as markup', 'reads a host wording as markup', 'reads a text as markup in the drawing',
  'writes the count of a hidden figure', 'hides the count only when the whole record is hidden',
  'counts a withheld record as partial', 'hides the count of any absent figure',
  'names a record twice for its two counts', 'writes the count of a hidden figure on columns only',
  'names a record again for a withheld count', 'reads only one spelling of hidden for the count',
  'counts the values left out of a hidden record', 'says an entry of a hidden record is unreadable',
  'shows what was given beside a hidden entry', 'reads a wording that is not a list on a split chart',
  'reads a list of wordings where the chart is not split', 'names a mark that is not there',
  'says a hidden part is unreadable', 'shows a number beside a hidden item',
  'takes any list in absences as hidden', 'hides the count only where a hidden number is given',
  'takes a reason from a list on a chart that is not split', 'keeps room on the scale for a hidden number',
  'draws no stack beside a hidden record',
  // A chart that is not split.
  'starts the scale at the lowest value', 'takes a missing value for zero when it looks for the lowest',
  'gives a part a sign only where a tone is given', 'takes caption-hidden only where it has no value',
  'draws a value below zero like one above it',
  'does not say which records are not drawn', 'names no record whose value is missing',
  'joins a line across a gap', 'does not mark a value alone between two gaps', 'writes no latest value',
  'takes the last record for the latest', 'leaves the name off the latest value', 'gives the chart no name',
  'gives no reason for a missing name', 'drops a record without a name', 'draws no target',
  'does not write the target', 'writes the target without its name', 'draws a target it cannot use',
  'drops a target it cannot use without a word', 'takes a toned record into the rest',
  'groups the rest after the third record', 'names the rest without its number',
  'gives the rest no partial count', 'tells the tone of a record by colour alone',
  'says nothing when there is no record',
  // A record that opens (RC-20).
  'makes no link on a record', 'puts the link on the value of a record', 'takes the value into the name of a link',
  'says the value away from its link', 'gives each record the address of the next', 'repeats the last address for the records past the list',
  'writes the addresses past the records into the chart', 'drops the link of a refused address without a word',
  'links a refused address', 'links a script address', 'links an address with a user name',
  'takes an absent link for a refused one', 'leaves out where the link of a record leads', "writes this page's origin as well beside a link to another site",
  'does not warn that the link of a record names another address', 'drops the link of a missing value',
  'drops the link of an unreadable value', 'keeps the link of a hidden value', 'writes the address of a record with no link into the chart',
  'keeps the link of a hidden name', 'keeps the link of a record with no name',
  'puts the link in the list only', 'puts the link in the table only', 'links the part drawn as the rest',
  'drops the link of a record drawn in the rest', 'gives each part of a split record a link of its own',
  'drops the link of a split record with a missing part',
  'drops the link of a split record with one hidden part', 'keeps the link of a split record whose parts are all hidden', 'says nothing of opening, whatever words it adds for records with links',
  'says that records open at every control once one chart of the page has links', 'says that records open where no link is drawn',
  'keeps the words at the control once the links go', 'keeps its first links when something is set later',
  'sends a press on a mark to the next record', 'follows a refused address from a mark',
  'draws no mark for a record with a link', 'stops the keyboard on a mark', 'tells the marks to assistive technology',
  'keeps the keyboard off the links of the table', 'finds the record by its place', 'loses the focus when the chart draws again',  'loses the focus to the top of the page when a link goes', 'moves the focus to another link when a link goes',
  'leaves the focused link out of sight when records come in above it',
  'reads a record name as markup', 'makes a link where no address is given',
  'keeps the tone of a record with a hidden name',
  'says the tone of a hidden name to assistive technology',
  'draws the shape of the tone of a record with a hidden name',
  'keeps the tone of a hidden name in a tooltip',
  'drops the tone of a record with a missing name',
  'keeps the tone of a hidden name on the table row',
  'writes a hidden name into an attribute', 'writes the address of a record with a hidden name into an attribute',
  'finds a record without a key by its place', 'finds a record without a key by its name alone',
  'finds a record without a key by its address alone', 'gives no table for a partial count',
  'loses a renamed record', 'takes the first of two alike records', 'counts alike records only as they are now',
  'takes an address that two records had', 'takes an address that two records have now',
  'takes the first record of a key that occurs twice',
  'trusts the address of a link object', 'gives the opened page a handle on this one',
  'sends the whole address of this page along', 'opens a press on a mark with nothing held back',
  'asks for a linked address before any press', 'writes the key of a record into an attribute',
  'keeps the old address of a link that stays', 'knows a hidden name by its reason alone',
  'names a record with a hidden name among those not drawn', 'names a record with a hidden name beside its latest value',
  'names a record with a hidden name among those with a missing value',
  // The caption, the parts, the control of a line and the scale.
  'shows the name of a chart whose caption is hidden', 'takes the name from assistive technology with the caption',
  'reads the caption setting only at the first drawing', 'never shows the caption',
  'names only the first record whose value is missing', 'leaves a record of the rest that has no value unsaid',
  'counts no toned part in the place of a part', 'starts the places again after the sixth part',
  'gives the list items another place than their parts', 'puts the sign on the part and not on its list item',
  'cannot close the values table again', 'keeps its first drawing when a value is set later',
] as const;
export type Sample = (typeof samples)[number];

/** A right part that is built another way. It must pass every case too. */
export const rightKinds = [
  'marks on whole pixels', 'compact patterns', 'a taller plot', 'a plot of another height after a change',
  'a plot of another height with margins that stay', 'a plot of another height with room below alone', 'number signs on a low plot', 'a gap between marks',
  'the origin beside every link', 'every record as a part of its own',
  'an identifier drawn at random that holds a count by chance in one build',
  'a coordinate that holds a hidden number by chance', 'notices in another order than the records',
] as const;
export type RightKind = (typeof rightKinds)[number];

type Absence = { reason?: string; hidden?: boolean } | null;

interface Inputs {
  labels: string[];
  partLabels?: string[];
  values: unknown[];
  texts?: (string[] | null)[];
  absences?: (Absence[] | Absence)[];
  coverage?: ({ used: number; of: number; missing: number } | null)[];
  partTones?: string[];
  tones?: string[];
  labelAbsences?: Absence[];
}

/** The smallest mark, in CSS pixels. */
const smallest = 2;
/** The names of the elements that a text would make if it were read as markup. */
const tagsIn = (text: string) => [...text.matchAll(/<([a-z]+)/g)].map((m) => m[1]);
/** Plain words for the faulty markup samples; discard even unmatched tag delimiters. */
const bare = (text: string) => {
  let words = '';
  let inTag = false;
  for (const character of text) {
    if (character === '<') inTag = true;
    else if (character === '>') inTag = false;
    else if (!inTag) words += character;
  }
  return words;
};

/**
 * Another drawing of the same part, in CSS pixels: the plot's height, a hole before each later mark, and how much shorter
 * the longest stack of the case as built comes out than that of the second build (below zero: longer); on a plot of another
 * height after a change, how many times as high it is then.
 */
export interface Drawing { plot?: number; hole?: number; shorter?: number; grown?: number }

/** Every limit that the contract sets on a measure of the split chart, as the model grades it. */
export const limits = {
  /** `scaleKept`: two stacks are as long when they differ by one CSS pixel or less. */
  asLong: (one: number, other: number) => toHundredth(Math.abs(one - other)) <= 1,
  /** `lengths`: a share of the longest stack is returned as the expected one. */
  lengthAsDue: (share: number, due: number, plot: number) => toMillionth(Math.abs(share - due)) <= 0.015
    || toHundredth(Math.abs(share - due) * plot) < 1,
  /** `partLengths`: the same, for the share of one mark. */
  partAsDue: (share: number, due: number, plot: number) => toHundredth((Math.abs(share - due) - 0.005) * plot) <= 1,
  /** `partLengths`: what each of two marks gets of the gap between them. */
  halfGap: (between: number) => Math.min(between, 2) / 2,
  /**
   * `heightsBefore`: how far zero was below the highest point before a change, in CSS pixels; `null` where nobody can say.
   * `area` is the height that the part has for its points, in each of the two drawings.
   */
  zeroBelow: (highestAfter: number, zeroAfter: number, area: number, areaAfter: number) => (
    zeroAfter <= highestAfter ? null : (zeroAfter - highestAfter) * (area / areaAfter)),
  /** `marksSeen`: a mark is at least 2 CSS pixels long. */
  markSeen: (length: number) => toHundredth(length) >= smallest,
  /** `longerSaid`: whether saying, or not saying, that a record is drawn longer is right. */
  longerRight: (stack: number, due: number, said: boolean) => {
    const over = toHundredth(stack - due);
    return said ? over > 0 : over <= 1;
  },
};

type Link = false | null | string | { kind?: string; state: string; href?: string; flag?: string };
type LinkInputs = Omit<Inputs, 'labels'> & {
  labels: (string | null)[]; links?: Link[]; labelAbsences?: Absence[]; keys?: string[]; notes?: (string | null)[];
};
const saysHiddenHere = (entry: Absence | undefined) => entry?.hidden === true || entry?.reason === 'hidden';
/** Whether the part takes the name of a record for hidden (RV-1: either spelling). */
const nameIsHidden = (entry: Absence | undefined, fault?: Sample) =>
  (fault === 'knows a hidden name by its reason alone' ? entry?.reason === 'hidden' : saysHiddenHere(entry));

/** Whether these words hold a text of `nowhere`: a share or a fraction only where it isn't the end of a longer number. */
export const holds = (words: string, text: string) => {
  if (!/(?:%|percent)$|^0\./.test(text)) return words.includes(text);
  for (let at = words.indexOf(text); at >= 0; at = words.indexOf(text, at + 1)) if (!/\d[.,\u066B]?$/.test(words.slice(0, at))) return true;
  return false;
};

/** A partial count as a tooltip may give it, in thousands. */
const short = (one?: { used: number; of: number } | null) => one && [one.used, one.of].map((n) => `${Math.round(n / 1000)}K`);

const twoDecimals = (one?: { used: number; of: number } | null) => one && [one.used, one.of].map((n) => `${(n / 1000).toFixed(2)}K`);

/** The same as a share of the whole. */
const asShare = (one?: { used: number; of: number } | null, digits = 0) => one && `${((one.used / one.of) * 100).toFixed(digits)}%`;

/** What the drawing itself holds of a hidden partial count as a length. */
const inDrawing = (one: { used: number; of: number } | null | undefined, fault?: Sample) =>
  one && (fault === 'draws a length of as many pixels as the hidden partial count' ? `width="${one.used}"` : null);

/**
 * An identifier that the part makes up for what it draws of a hidden record, in the first and in the second build of
 * the chart with the same input, each on a page of its own.
 */
export const identifiers = (
  one: { used: number; of: number } | null | undefined, fault?: Sample, kind?: RightKind,
): [string, string] | null => {
  if (!one) return null;
  if (fault === 'puts the hidden partial count into an identifier of its own') return [`id="of-${one.of}"`, `id="of-${one.of}"`];
  if (fault === 'joins the hidden partial count to an end that changes') return [`id="of-${one.of}-k3f9"`, `id="of-${one.of}-m8q2"`];
  if (kind === 'an identifier drawn at random that holds a count by chance in one build') return [`id="of-${one.used}-${one.of}"`, 'id="of-q7m2"'];
  return null;
};

/**
 * The places of the drawing that hold no word, as a driver reads them in the chart and in the clean build of it, which
 * is given `null` for every hidden number. A right part may hold any number there by chance: it does so in both.
 */
const drawingPlaces = (drawn: (string | null | undefined)[], kind?: RightKind) => {
  const chance = kind === 'a coordinate that holds a hidden number by chance' ? 'x="207" y="40095" width="0.572"' : null;
  return { here: [...drawn, chance], clean: [...drawn.map(() => null), chance] };
};
/** A number that stands at a place of the clean build too does not count; any other text counts wherever it is. */
const standsInDrawing = ({ here, clean }: ReturnType<typeof drawingPlaces>, text: string) =>
  here.some((one, i) => typeof one === 'string' && holds(one, text) && !(onlyNumber(text) && holds(clean[i] ?? '', text)));

/** The pairs of the notices in the order of the records, keeping among those of one record the order of the words. */
const inRecordOrder = (named: (string | number | null)[][], labels: (string | null)[]) => {
  const at = (one: (string | number | null)[]) => {
    const found = labels.indexOf(one[0] as string);
    return found < 0 ? labels.length : found;
  };
  return named.some((one) => one[0] === null) ? named : [...named].sort((a, b) => at(a) - at(b));
};

/** An identifier that differs between two builds holds a text of `nowhere` only where it holds it in both. */
const standsInBoth = (made: ([string, string] | null)[], text: string) =>
  made.some((one) => one !== null && holds(one[0], text) && holds(one[1], text));

/** The same of a hidden name: a text that is no number counts there too. */
const nameInDrawing = (p: { labels: (string | null)[]; labelAbsences?: Absence[] }, fault?: Sample) =>
  (fault === 'puts a hidden name into an identifier of its own'
    ? p.labels.map((name, i) => (nameIsHidden(p.labelAbsences?.[i]) ? `id="row-${name}"` : null)) : []);

/** Whether a text of `nowhere` is only a number, as a right chart may hold one by chance in a coordinate or a length. */
export const onlyNumber = (text: string) => /^[-+−]?\d[\d.,'  ٫٬]*%?$/.test(text);

/** Whether a chart that is not split draws a mark for this value: from zero up, and nothing where there is none. */
function markOf(value: unknown, fault?: Sample): boolean {
  if (value === null || value === undefined) return fault === 'draws a mark for a missing record';
  if (typeof value !== 'number' || !Number.isFinite(value)) return false;
  return value > 0 || (value < 0 && fault === 'draws a value below zero like one above it');
}

/** Where each record's link stands in a right chart, or one with a named fault, and what a press or the keys find. */
function drawLinks(p: LinkInputs, form: string, fault?: Sample, kind?: RightKind) {
  const is = (sample: Sample) => fault === sample;
  const page = new URL('https://app.example/list');
  const split = (form === 'bars' || form === 'columns') && (p.partLabels?.length ?? 0) > 0;
  const given = p.links ?? [];
  const records = p.labels.map((label, i) => {
    let at = i;
    if (is('gives each record the address of the next')) at = (i + 1) % p.labels.length;
    if (is('repeats the last address for the records past the list')) at = Math.min(i, given.length - 1);
    const entry = p.absences?.[i];
    const value = p.values[i];
    const parts = split && Array.isArray(value) ? value as unknown[] : undefined;
    const hiddenParts = split
      ? p.partLabels!.filter((_, part) => saysHiddenHere((Array.isArray(entry) ? entry[part] : entry) as Absence)).length
      : 0;
    // A split record is hidden as a whole by one entry, or when every part is hidden.
    const allHidden = hiddenParts === p.partLabels?.length
      && !(Array.isArray(entry) && is('keeps the link of a split record whose parts are all hidden'));
    const valueHidden = split
      ? allHidden || (!Array.isArray(entry) && saysHiddenHere(entry as Absence))
      : (Array.isArray(entry) ? entry : [entry]).some((one) => saysHiddenHere(one as Absence));
    const missingPart = Boolean(parts?.some((one) => typeof one !== 'number'));
    const missing = !split && (value === null || value === undefined);
    const unreadable = !split && !missing && typeof value !== 'number';
    const nameHidden = nameIsHidden(p.labelAbsences?.[i], fault);
    const nameMissing = !nameHidden && (label === null || label === undefined);

    const link = given[at] as Link | undefined;
    let refused = link === false;
    let address: string | undefined;
    let object = false;
    let flag = false;
    if (typeof link === 'string') address = link || undefined;
    else if (link && typeof link === 'object') {
      if (link.state === 'refused') refused = true;
      else if (link.state === 'absent') refused = is('takes an absent link for a refused one');
      else {
        address = link.href;
        object = link.kind === 'address';
        flag = link.flag === 'text-names-another-address';
      }
    }
    if (refused && is('links a refused address')) address = '/days/mon';
    if ((link === undefined || link === null) && is('makes a link where no address is given')) address = '/days/mon';
    let facts: { origin: string; away: boolean; linkable: boolean } | undefined;
    if (address !== undefined) {
      const url = new URL(address, page);
      const web = url.protocol === 'http:' || url.protocol === 'https:';
      const user = web && (url.username !== '' || url.password !== '');
      facts = {
        origin: web ? url.origin : '',
        away: web && (url.origin !== page.origin || object),
        linkable: ((web || is('links a script address')) && (!user || is('links an address with a user name')))
          // A resolved object is no promise that its address may be linked (RV-6).
          || (typeof link === 'object' && is('trusts the address of a link object')),
      };
    }
    const allowed = !(nameHidden && !is('keeps the link of a hidden name'))
      && !(valueHidden && !is('keeps the link of a hidden value'))
      && !(missing && is('drops the link of a missing value'))
      && !(unreadable && is('drops the link of an unreadable value'))
      && !(nameMissing && !is('keeps the link of a record with no name'))
      && !(missingPart && is('drops the link of a split record with a missing part'))
      && !(hiddenParts > 0 && !allHidden && is('drops the link of a split record with one hidden part'));
    const barred = refused && !is('links a refused address');
    const unfit = !refused && facts !== undefined && !facts.linkable;
    const linked = facts?.linkable === true && !barred && allowed && !is('makes no link on a record');
    const shownValue = valueHidden ? '' : parts ? '' : String(value);
    let name: string | null = label ?? null;
    if (is('reads a record name as markup') && name !== null) name = bare(name);
    if (is('takes the value into the name of a link')) name = `${name} ${shownValue}`;
    if (is('puts the link on the value of a record')) name = shownValue;
    const marks = valueHidden || nameHidden ? 0 : parts
      ? parts.filter((one, part) => typeof one === 'number' && one > 0
        && !saysHiddenHere((Array.isArray(entry) ? entry[part] : entry) as Absence)).length
      : markOf(value, fault) ? 1 : 0;
    return {
      i, address, facts, linked, name, label, marks, parts, flag, object,
      refusedSaid: allowed && (barred || unfit) && !is('drops the link of a refused address without a word'),
      barred: barred || unfit,
    };
  });

  const linked = records.filter((r) => r.linked);
  const hasList = form === 'bars' || form === 'parts';
  const tooLong = form === 'parts' && records.length > 6;
  const partly = Boolean(p.coverage?.some((one) => (one?.missing ?? 0) > 0)) && !is('gives no table for a partial count');
  const hasTable = form === 'columns' || form === 'line' || tooLong
    || (form === 'parts' && (Boolean(p.notes?.some(Boolean)) || partly));
  const listed = hasList ? records.filter((r) => !(tooLong && r.i >= 6)) : [];
  const tabled = hasTable ? records : [];
  const both = hasList && hasTable;
  const listLinks = listed.filter((r) => r.linked && !(both && is('puts the link in the table only'))).map((r) => r.i);
  const tableLinks = tabled.filter((r) => r.linked && !(both && is('puts the link in the list only'))
    && !(tooLong && r.i >= 6 && is('drops the link of a record drawn in the rest'))).map((r) => r.i);
  const reached = [...new Set([...listLinks, ...(is('keeps the keyboard off the links of the table') ? [] : tableLinks)])];
  const inText = [...new Set([...listLinks, ...tableLinks])].sort((a, b) => a - b);
  const byRecord = <T>(list: typeof records, value: (r: (typeof records)[number]) => T) =>
    Object.fromEntries(list.map((r) => [r.i, value(r)]));
  const openable = linked.filter((r) => inText.includes(r.i));

  const written = records.flatMap((r, i) => {
    const link = given[i];
    const address = typeof link === 'string' ? link : link && typeof link === 'object' ? link.href : undefined;
    const nameHidden = nameIsHidden(p.labelAbsences?.[i], fault);
    // A link holds its record's name. A right part has none where the name is hidden.
    const name = nameHidden && (r.linked || is('writes a hidden name into an attribute')) ? [r.label ?? ''] : [];
    const kept = r.linked || is('writes the address of a record with no link into the chart')
      || (nameHidden && is('writes the address of a record with a hidden name into an attribute'));
    return [...name, ...(kept ? [address ?? ''] : [])];
  });
  if (is('writes the addresses past the records into the chart')
    || is('writes the address of a record with no link into the chart')) {
    written.push(...given.slice(records.length).filter((one): one is string => typeof one === 'string'));
  }

  written.push(...nameInDrawing(p, fault).flatMap((one) => one ?? []));
  if (is('writes the key of a record into an attribute')) {
    written.push(...(p.keys ?? []));
  }

  const hasControl = hasTable;
  // Only words that say that records can be opened count; other words that come with the links, a count say, do not.
  const saysOpens = is('says nothing of opening, whatever words it adds for records with links') ? false
    : is('says that records open where no link is drawn') ? hasControl && given.length > 0
      : hasControl && tableLinks.length > 0;
  const anyMark = records.reduce((sum, r) => sum + (r.linked && is('draws no mark for a record with a link') ? 0 : r.marks), 0);
  return {
    records,
    hasControl,
    saysOpens,
    wrote: JSON.stringify(written),
    keys: {
      linkNames: byRecord(openable, (r) => r.name),
      linkTargets: byRecord(openable, (r) => new URL(r.address as string, page).href),
      linksReached: reached.sort((a, b) => a - b),
      valueRead: is('says the value away from its link') ? [] : inText,
      listLinks,
      tableLinks,
      unlinked: [...new Set([
        ...listed.filter((r) => !listLinks.includes(r.i)), ...tabled.filter((r) => !tableLinks.includes(r.i)),
      ].map((r) => r.i))],
      otherLinked: tooLong && is('links the part drawn as the rest'),
      rowRefused: records.filter((r) => r.refusedSaid).map((r) => r.i),
      // A driver leaves out the page's own origin beside a link to this very origin that is no address object: RV-7 permits it there.
      rowOrigins: byRecord(openable
        .filter((r) => (r.facts?.away || kind === 'the origin beside every link')
          && !is('leaves out where the link of a record leads'))
        .filter((r) => r.object || r.facts!.origin !== page.origin),
        (r) => (is("writes this page's origin as well beside a link to another site") && r.facts!.origin !== page.origin ? `${page.origin} ` : '') + r.facts!.origin),
      rowWarnings: openable.filter((r) => r.flag && !is('does not warn that the link of a record names another address'))
        .map((r) => r.i),
      marksDrawn: anyMark,
      markPressSafe: !((is('sends a press on a mark to the next record') && linked.length > 0)
        || (is('follows a refused address from a mark') && records.some((r) => r.barred))),
      drawingStops: is('stops the keyboard on a mark') ? anyMark : 0,
      drawingTold: is('tells the marks to assistive technology'),
      // What following a link, from the text or from a mark, gives away (RV-6).
      noHandle: !((is('gives the opened page a handle on this one') && linked.length > 0)
        || (is('opens a press on a mark with nothing held back') && anyMark > 0)),
      originOnly: !((is('sends the whole address of this page along') && linked.length > 0)
        || (is('opens a press on a mark with nothing held back') && anyMark > 0)),
      askedFor: is('asks for a linked address before any press') && linked.length > 0,
      linksInItem: byRecord(openable, (r) => (is('gives each part of a split record a link of its own') && r.parts ? r.marks : 1)),
    },
  };
}

/** The keys of a case on records that open. */
function runLinks(
  vector: ConformanceVector, base: Record<string, unknown>, fault?: Sample, kind?: RightKind,
): Record<string, unknown> {
  const is = (sample: Sample) => fault === sample;
  type LinkStep = {
    do: string; record?: number; attributes?: { form: string }; properties: LinkInputs; beside?: Partial<LinkInputs>;
  };
  const [first, ...later] = vector.steps as unknown as [LinkStep, ...LinkStep[]];
  const { form } = first.attributes!;
  const before = drawLinks(first.properties, form, fault, kind);
  const p = is('keeps its first links when something is set later') ? first.properties : later
    .filter((one) => one.do === 'set').reduce((all, one) => ({ ...all, ...one.properties }), first.properties);
  // A part that builds its links again only when the links change: the reasons it knows are the first ones.
  const linksFrom = is('keeps the link of a record whose value is hidden later') && first.properties.links === p.links
    ? { ...p, absences: first.properties.absences } as LinkInputs : p;
  const now = drawLinks(linksFrom, form, fault, kind);
  const expected = vector.expect as Record<string, unknown>;
  const list = (key: string) => (expected[key] as string[] | undefined) ?? [];

  // The second chart of the page, where the case has one.
  const beside = first.beside ? drawLinks({ ...first.properties, ...first.beside }, form, fault) : undefined;
  const everywhere = is('says that records open at every control once one chart of the page has links')
    && Boolean(before.saysOpens || now.saysOpens || beside?.saysOpens);
  const opens = (chart: typeof now) => (everywhere ? chart.hasControl : chart.saysOpens);

  const focused = later.find((one) => one.do === 'focus')?.record ?? 0;
  const key = first.properties.keys?.[focused];
  const was = before.records[focused];
  type Drawn = (typeof now.records)[number];
  // With a key, the one record with that key (RV-16).
  const byKey = () => {
    const places = (keys: string[]) => keys.flatMap((one, at) => (one === key ? [at] : []));
    const hits = places(p.keys ?? []);
    if (is('takes the first record of a key that occurs twice')) return hits[0] ?? -1;
    return hits.length === 1 && places(first.properties.keys ?? []).length === 1 ? (hits[0] ?? -1) : -1;
  };
  // Without one, the record with the same address and name, else the address alone when only one record had it
  // before and only one has it now. Never the record at its place.
  const byFacts = () => {
    if (is('finds a record without a key by its place')) return focused;
    if (is('finds a record without a key by its name alone')) return now.records.findIndex((r) => r.label === was?.label);
    if (is('finds a record without a key by its address alone')) {
      return now.records.findIndex((r) => r.address === was?.address);
    }
    const address = (r: Drawn) => r.address === was?.address;
    const both = (r: Drawn) => address(r) && r.label === was?.label;
    const alike = now.records.filter(both);
    if (alike.length) {
      const sure = alike.length === 1
        && (before.records.filter(both).length === 1 || is('counts alike records only as they are now'));
      return sure || is('takes the first of two alike records') ? (alike[0]?.i ?? -1) : -1;
    }
    if (is('loses a renamed record')) return -1;
    const there = now.records.filter(address);
    const had = before.records.filter(address).length === 1 || is('takes an address that two records had');
    const has = there.length === 1 || is('takes an address that two records have now');
    return had && has ? (there[0]?.i ?? -1) : -1;
  };
  const found = is('finds the record by its place') ? focused
    : key !== undefined && key !== '' && p.keys ? byKey() : byFacts();
  const stays = now.records[found]?.linked === true;
  const other = now.records.find((r) => r.linked)?.i ?? 0;
  const set = later.some((one) => one.do === 'set');
  const focusOn = stays ? (set && is('loses the focus when the chart draws again') ? 'page' : ['link', found])
    : is('loses the focus to the top of the page when a link goes') ? 'page'
      : is('moves the focus to another link when a link goes') ? ['link', other] : 'part';

  return {
    ...base,
    ...now.keys,
    // A part that draws again keeps each anchor and its old address, and writes the new name into it.
    linkTargets: is('keeps the old address of a link that stays')
      ? Object.fromEntries(Object.entries(now.keys.linkTargets)
        .map(([at, href]) => [at, (before.keys.linkTargets as Record<string, string>)[at] ?? href]))
      : now.keys.linkTargets,
    saysOpens: is('keeps the words at the control once the links go') ? before.saysOpens || now.saysOpens : opens(now),
    saysOpensBefore: opens(before),
    saysOpensBeside: beside ? opens(beside) : false,
    linkNamesBefore: before.keys.linkNames,
    focusBefore: before.records[focused]?.linked ? ['link', focused] : 'page',
    focusOn,
    focusInSight: Array.isArray(focusOn)
      && !(found > focused && is('leaves the focused link out of sight when records come in above it')),
    nowhere: ((base.nowhere as string[] | undefined) ?? list('nowhere')).filter((text) => !holds(now.wrote, text)),
    noElement: ((base.noElement as string[] | undefined) ?? list('noElement'))
      .filter((tag) => !(is('reads a record name as markup') && p.labels.some((one) => tagsIn(one ?? '').includes(tag)))),
  };
}

/**
 * What each record shows and tells of the tone that the host gave it (RV-2, RC-7), and what is written of it, to search
 * for what must be nowhere.
 */
function recordTones(p: LinkInputs, form: string, fault?: Sample) {
  const is = (sample: Sample) => fault === sample;
  const words = ['neutral', 'info', 'success', 'warning', 'error'];
  const records = p.labels.map((label, i) => {
    const hidden = nameIsHidden(p.labelAbsences?.[i], fault);
    const given = p.tones?.[i];
    const known = given !== undefined && words.includes(given) ? given : null;
    let tone = hidden && !is('keeps the tone of a record with a hidden name') ? null : known;
    if (!hidden && (label === null || label === undefined) && is('drops the tone of a record with a missing name')) tone = null;
    const under = hidden ? known : null;
    const tabled = form === 'columns' || form === 'line';
    return {
      marked: tone,
      row: tone ?? (tabled && is('keeps the tone of a hidden name on the table row') ? under : null),
      said: tone ?? (is('says the tone of a hidden name to assistive technology') ? under : null),
      plain: is('tells the tone of a record by colour alone') ? null : tone,
      looks: tone !== null || (under !== null && is('draws the shape of the tone of a record with a hidden name')),
      tooltip: is('keeps the tone of a hidden name in a tooltip') ? under : null,
    };
  });
  return {
    wrote: JSON.stringify(records),
    keys: {
      recordTonesMarked: records.map((r) => [r.marked, r.row]),
      recordToneSaid: records.map((r) => r.said),
      recordLooksToned: records.map((r) => r.looks),
      toneWithoutColour: records.map((r) => r.plain),
    },
  };
}

export function runVector(
  vector: ConformanceVector, fault?: Sample, kind?: RightKind, drawing: Drawing = {},
): Record<string, unknown> {
  // What is drawn is that of the lists and attributes as they stand after the last step.
  type AnyStep = { do: string; attributes?: Record<string, string | null>; properties?: object };
  const [first, ...later] = vector.steps as unknown as [AnyStep, ...AnyStep[]];
  const sets = later.filter((one) => one.do === 'set');
  const properties = sets.reduce((all, one) => ({ ...all, ...one.properties }), first.properties as object);
  const atFirst = first.attributes as Record<string, string>;
  // An attribute that a `set` gives as null is taken away.
  const attributes = Object.fromEntries(Object.entries(sets.reduce(
    (all, one) => ({ ...all, ...one.attributes }), atFirst as Record<string, string | null>,
  )).filter(([, value]) => value !== null)) as Record<string, string>;
  const base = runDrawing(
    { ...vector, steps: [{ ...first, attributes, properties }, ...later] } as ConformanceVector, fault, kind, drawing,
  );
  const toned = recordTones(properties as LinkInputs, attributes.form!, fault);
  const observed = runLinks(vector, base, fault, kind);
  // A text is nowhere only when neither the drawing, the links nor what is written of the tones holds it.
  // A tooltip that is written when the counts change, and not when only the reasons do.
  const left = fault === 'keeps the count of a figure that is hidden later' && sets.some((one) => one.properties && 'absences' in one.properties)
    ? JSON.stringify((first.properties as Inputs).coverage ?? null) : '';
  const nowhere = (observed.nowhere as string[]).filter((text) => !holds(toned.wrote, text) && !holds(left, text));
  // A drawing that follows the values and not the reasons.
  const stale = fault === 'leaves the stack of a part that is hidden later' && (first.properties as Inputs).partLabels?.length
    && sets.some((one) => one.properties && 'absences' in one.properties)
    ? runDrawing({ ...vector, steps: [first] } as unknown as ConformanceVector, undefined, kind, drawing) : undefined;
  const due = (vector.expect as { heightsBefore?: (number | null)[] }).heightsBefore;
  const plot = drawing.plot ?? (kind === 'a taller plot' ? 2000 : kind === 'number signs on a low plot' ? 40 : 100);
  // A part that draws the marks again after a later reason, and leaves a sentence or the cells as they were.
  const kept = (fault === 'keeps its sentence until the values are set again' || fault === 'keeps the text of a part that is hidden later')
    && (first.properties as Inputs).partLabels?.length && sets.some((one) => one.properties && 'absences' in one.properties)
    ? runDrawing({ ...vector, steps: [first] } as unknown as ConformanceVector, undefined, kind, drawing) : undefined;
  return {
    ...observed,
    ...(kept && fault === 'keeps its sentence until the values are set again'
      ? { summarySums: kept.summarySums, summaryPartial: kept.summaryPartial } : {}),
    ...(kept && fault === 'keeps the text of a part that is hidden later' ? { rows: kept.rows, whyNot: kept.whyNot } : {}),
    ...(stale ? { marks: stale.marks, lengths: stale.lengths } : {}),
    ...toned.keys,
    ...caption(atFirst, attributes, fault),
    ...fold(attributes.form!, fault),
    heightsBefore: heightsBefore(first.properties as Inputs, properties as Inputs, fault, due, plot,
      kind?.startsWith('a plot of another height') ? plot * (drawing.grown ?? 1.5) : plot, kind),
    nowhere,
  };
}

/** The name of the chart and whether its caption is in sight (RC-1), before the last `set` and after it. */
function caption(atFirst: Record<string, string>, now: Record<string, string>, fault?: Sample) {
  const is = (sample: Sample) => fault === sample;
  const seen = (attributes: Record<string, string>) => !is('never shows the caption')
    && (attributes['caption-hidden'] === undefined
      || (attributes['caption-hidden'] !== '' && is('takes caption-hidden only where it has no value')) || is('shows the name of a chart whose caption is hidden'));
  const unheard = is('does not hear of a caption-hidden set later without a value') && atFirst['caption-hidden'] === undefined && now['caption-hidden'] === '';
  const read = is('reads the caption setting only at the first drawing') || unheard ? atFirst : now;
  const lost = is('gives the chart no name')
    || (read['caption-hidden'] !== undefined && is('takes the name from assistive technology with the caption'));
  return { captionSeen: seen(read), captionSeenBefore: seen(atFirst), chartName: lost ? null : now.label ?? null };
}

/** The control that keeps the table of columns and of a line (RC-2). */
function fold(form: string, fault?: Sample) {
  const opens = (form === 'columns' || form === 'line') && fault !== 'shows the values table without a control';
  return { foldKeyboard: opens, foldCloses: opens && fault !== 'cannot close the values table again' };
}

/**
 * How high each point of a line stood before the last `set`, measured against the point of the record that the `set`
 * gives the value zero (RC-3). Both are taken below the highest point, which the `set` leaves the highest. A plot may have
 * another height after the `set`: what lies around the points then grows with it, or it stays as it was.
 */
function heightsBefore(
  before: Inputs, after: Inputs, fault: Sample | undefined, due: (number | null)[] | undefined, plot: number,
  plotAfter: number, kind?: RightKind,
): (number | null)[] | null {
  // A page that gives no layout has no heights to tell of.
  if (!plot) return null;
  const is = (sample: Sample) => fault === sample;
  const zero = after.values.findIndex((value, i) => value === 0 && before.values[i] !== 0);
  if (zero < 0) return [];
  /** The height of each point as a share of the plot, or null where there is none. */
  const drawn = (values: unknown[]) => {
    const points = values.map((value) => {
      if (value === null) return is('takes a missing record for zeros') || is('draws a mark for a missing record') ? 0 : null;
      if (typeof value !== 'number' || !Number.isFinite(value)) return null;
      return value >= 0 || is('draws a value below zero like one above it') ? Math.abs(value) : null;
    });
    const there = points.filter((one): one is number => one !== null);
    const top = Math.max(0, ...there);
    const low = is('starts the scale at the lowest value')
      || (is('takes a missing value for zero when it looks for the lowest') && !values.includes(null)) ? Math.min(...there) : 0;
    return points.map((one) => (one === null ? null
      : is('scales each record to the full length') || top === low ? 1 : (one - low) / (top - low)));
  };
  /** The room above and below the points, and the height between, in a plot of this height. */
  const area = (height: number) => {
    const grows = 0.15 * (kind === 'a plot of another height with margins that stay' ? plot : height);
    const [above, below] = !kind?.startsWith('a plot of another height') ? [0, 0]
      : kind === 'a plot of another height with room below alone' ? [0, 0.4 * height] : [grows, grows];
    return { above, height: height - above - below };
  };
  /** How far below the plot's upper edge each point is, in pixels, as a driver reads it. */
  const onPlot = (heights: (number | null)[], height: number) => heights.map((one) => (
    one === null ? null : area(height).above + (1 - one) * area(height).height));
  const first = onPlot(drawn(before.values), plot);
  const second = onPlot(drawn(is('keeps its first drawing when a value is set later') ? before.values : after.values), plotAfter);
  const highest = (places: (number | null)[]) => Math.min(...places.filter((one): one is number => one !== null));
  const zeroAfter = second[zero];
  const toZero = typeof zeroAfter === 'number' ? limits.zeroBelow(highest(second), zeroAfter, area(plot).height, area(plotAfter).height) : null;
  return first.map((one, i) => {
    if (one === null || toZero === null || toZero <= 0) return null;
    const share = 1 - (one - highest(first)) / toZero;
    const expected = due?.[i];
    return typeof expected === 'number' && limits.lengthAsDue(share, expected, toZero) ? expected : Math.round(share * 100) / 100;
  });
}

function runDrawing(
  vector: ConformanceVector, fault?: Sample, kind?: RightKind, drawing: Drawing = {},
): Record<string, unknown> {
  const step = vector.steps[0] as unknown as { attributes: Record<string, string>; properties: Inputs };
  const p = step.properties;
  const form = step.attributes.form;
  // With no list of part names there is nothing to split.
  const unsplit = p.partLabels === undefined
    || ((form === 'line' || form === 'parts') ? !(fault === 'splits a line or parts by the part names')
      : p.partLabels.length === 0 && !(fault === 'reads an empty list of part names as split'));
  // A chart that is not split: one value per record, and no part name anywhere.
  if (unsplit) return runUnsplit(vector, fault, kind, drawing);
  return runSplit(vector, fault, kind, drawing);
}

function runUnsplit(
  vector: ConformanceVector, fault?: Sample, kind?: RightKind, drawing: Drawing = {},
): Record<string, unknown> {
  const step = vector.steps[0] as unknown as { attributes: Record<string, string>; properties: Inputs };
  const p = step.properties;
  const a = step.attributes;
  const form = a.form;
  const is = (sample: Sample) => fault === sample;
  const expected = vector.expect as Record<string, unknown>;
  const plot = drawing.plot ?? (kind === 'a taller plot' ? 2000 : kind === 'number signs on a low plot' ? 40 : 100);
  // A hidden name is written nowhere: not in the list or table, and in no sentence beside the drawing.
  const names = p.labels.map((given, i) => (nameIsHidden(p.labelAbsences?.[i], fault) ? null : given ?? null));
  const nameIn = (i: number, leak: Sample) => (is(leak) ? p.labels[i] : names[i]) ?? null;
  const allRows = p.labels.map((_, i) => {
    const label = names[i]!;
    const value = p.values[i] === null && is('takes a missing record for zeros') ? 0 : p.values[i];
    const said = p.absences?.[i];
    const items = Array.isArray(said) ? said : [said];
    const hidden = (is('reads only the first item of a list of absences for hidden') ? items.filter(Boolean).slice(0, 1) : items)
      .some((e) => e?.hidden === true || e?.reason === 'hidden');
    // A list is not a value here. What was given may be shown, never where an entry says hidden.
    if (Array.isArray(value)) return [label, hidden && fault === 'shows what was given beside a hidden entry' ? String(value) : null];
    // An item that says hidden hides the whole value, also one that could be read.
    if (hidden && fault !== 'shows a number beside a hidden item') return [label, null];
    if (Array.isArray(said) && fault === 'takes any list in absences as hidden') return [label, null];
    // A text is no number here: the part says that it cannot read it (RV-3).
    if (typeof value === 'string') return [label, null];
    const own = p.texts?.[i] as unknown;
    const read = !is("writes its own number over the host's wording") && (typeof own === 'string'
      || (own !== undefined && own !== null && fault === 'reads a list of wordings where the chart is not split'));
    if (typeof value === 'number' && value < 0 && is('drops the number of a value below zero')) return [label, null];
    return [label, read ? String(own) : value];
  });
  const rows = is('drops a record without a name') ? allRows.filter(([label]) => label !== null) : allRows;
  // The reason of a value that is not given: a list says only hidden.
  const why = (i: number) => {
    const said = p.absences?.[i];
    const items = !Array.isArray(said) ? [said] : is('reads only the last entry of a list of absences for hidden') ? said.slice(-1)
      : is('reads only the first item of a list of absences for hidden') ? said.filter(Boolean).slice(0, 1) : said;
    if (items.some((e) => e?.hidden === true || e?.reason === 'hidden')) return 'hidden';
    if (typeof p.values[i] === 'string') return 'unreadable';
    const own = Array.isArray(said) && fault !== 'takes a reason from a list on a chart that is not split' ? [] : items;
    return own.some((e) => e?.reason === 'unknown') ? 'unknown' : 'none';
  };
  const count = p.labels.length;
  // What is drawn: one mark for a number above zero, and a line also has a point on zero.
  const value = (i: number) => (p.values[i] === null && is('takes a missing record for zeros') ? 0 : p.values[i]);
  const hiddenAt = (i: number) => why(i) === 'hidden';
  const drawn = p.labels.map((_, i) => (!hiddenAt(i) || (typeof p.values[i] === 'number' && is('draws a hidden number')))
    && (markOf(value(i), fault) || (form === 'line' && value(i) === 0)));
  const height = p.labels.map((_, i) => (drawn[i] ? Math.abs(typeof value(i) === 'number' ? (value(i) as number) : 0) : 0));
  const top = Math.max(0, ...height);
  const hiddenNumbers = p.labels.flatMap((_, i) => hiddenAt(i) && typeof value(i) === 'number'
    && Number.isFinite(value(i)) && (value(i) as number) > 0 ? [value(i) as number] : []);
  const reserves = is('keeps room on the scale for a hidden number') && hiddenNumbers.length > 0;
  // Measure actual pixels before normalizing to the longest visible mark. A reserved scale still has the right ratios.
  const scaleTop = reserves ? Math.max(top * 1.25, ...hiddenNumbers) : top;
  const pixels = (share: number) => {
    const length = share > 0 ? Math.max(smallest, share * plot) : 0;
    return kind === 'marks on whole pixels' ? Math.round(length) : length;
  };
  // A line has no length from zero in sight: its highest and its lowest point tell the scale. One that differs in
  // neither build tells nothing, and is not taken for kept.
  const between = (heights: number[], scale: number) => {
    const far = heights.length ? ((Math.max(...heights) - Math.min(...heights)) / scale) * plot : 0;
    return kind === 'marks on whole pixels' ? Math.round(far) : far;
  };
  const seen = height.filter((_, i) => drawn[i]);
  const seenWithout = height.filter((_, i) => drawn[i] && !hiddenAt(i));
  const longestDrawn = top <= 0 ? 0 : form === 'line' ? between(seen, scaleTop) : pixels(top / scaleTop);
  const longestWithout = top <= 0 ? 0 : form === 'line' ? between(seenWithout, Math.max(...seenWithout)) : pixels(1);
  const scaleKept = !plot ? null : top > 0 && (!longestDrawn || !longestWithout) ? false
    : limits.asLong(longestDrawn - (drawing.shorter ?? 0), longestWithout);
  const low = is('starts the scale at the lowest value') ? Math.min(...height.filter((_, i) => drawn[i])) : 0;
  const lengths = height.map((one, i) => {
    if (!drawn[i]) return 0;
    const exact = is('scales each record to the full length') || top === low ? 1 : (one - low) / (top - low);
    const share = kind === 'marks on whole pixels' ? Math.round(exact * 113) / 113 : exact;
    const due = (expected.lengths as number[] | undefined)?.[i];
    return due !== undefined && limits.lengthAsDue(share, due, plot) ? due : Math.round(share * 100) / 100;
  });

  // The host's partial count of a record, when it is shown.
  const covered = p.labels.map((_, i) => {
    const c = p.coverage?.[i];
    if (!c || is('drops the partial count of the host')
      || (is('keeps back every partial count beside a hidden value') && p.labels.some((_one, n) => hiddenAt(n)))
      || (value(i) === null && !hiddenAt(i) && is('drops the partial count beside every missing value'))
      || (hiddenAt(i) && !is('gives the partial count of a hidden value')
        && !(Array.isArray(p.absences?.[i]) && is('reads a list of absences for the value and not for its partial count'))
        && !(typeof p.values[i] === 'number' && is('gives the partial count of a hidden value where a number is given'))
        && !((form === 'line' || form === 'parts') && is('gives the partial count of a hidden value in a line and parts')))) return null;
    return c.missing > 0 || is("shows the host's count when nothing is missing") ? [c.used, c.of] : null;
  });
  // A line and columns keep their values behind a control: the records with a missing value are named beside it.
  const behind = (form === 'columns' || form === 'line') && !is('says what is missing only behind the control');
  const namedBeside = p.labels.flatMap((_, i) => {
    if (!behind) return [];
    const missing = allRows[i]?.[1] === null && !is('names no record whose value is missing');
    const partial = (p.coverage?.[i]?.missing ?? 0) > 0 && !is("names no record for the host's count");
    return missing || partial ? [[nameIn(i, 'names a record with a hidden name among those with a missing value')]] : [];
  });
  const saidNotDrawn = is('does not say which records are not drawn') ? [] : p.labels.flatMap((_, i) => {
    const one = value(i);
    return typeof one === 'number' && one < 0 && !drawn[i]
      ? [nameIn(i, 'names a record with a hidden name among those not drawn')] : [];
  });

  // A line: its strokes, and the latest value that it writes outside the table.
  const strokes: number[][] = [];
  let open = false;
  drawn.forEach((one, i) => {
    if (!one) {
      if (!is('joins a line across a gap') && !(hiddenAt(i) && is('joins a line across a hidden value'))) open = false;
      return;
    }
    if (!open) strokes.push([]);
    strokes[strokes.length - 1]!.push(i);
    open = true;
  });
  const valued = p.labels.flatMap((_, i) => (drawn[i] && !hiddenAt(i) ? [i] : []));
  const latest: number | undefined = is('takes the last record for the latest') ? count - 1 : valued[valued.length - 1];
  const written = latest === undefined || is('writes no latest value') ? undefined : latest;

  const latestName = written === undefined || written === count - 1 || is('leaves the name off the latest value')
    ? null : nameIn(written, 'names a record with a hidden name beside its latest value');
  // Everything this part writes with a record's name, to search for what must be nowhere.
  const inShort = is('writes the count of a hidden figure in short') ? p.labels.map((_, i) => (hiddenAt(i) ? short(p.coverage?.[i]) : null)) : [];
  const shareDigits = is('writes the count of a hidden figure as a share with three decimals') ? 3 : 0;
  const inShares = is('writes the count of a hidden figure as a share') || shareDigits ? p.labels.map((_, i) => (hiddenAt(i) ? asShare(p.coverage?.[i], shareDigits) : null)) : [];
  const inDecimals = is('writes the count of a hidden figure with two decimals') ? p.labels.map((_, i) => (hiddenAt(i) ? twoDecimals(p.coverage?.[i]) : null)) : [];
  const inFraction = p.labels.map((_, i) => {
    const count = p.coverage?.[i];
    return is('writes the count of a hidden figure as a decimal fraction') && hiddenAt(i) && count ? (count.used / count.of).toFixed(3) : null;
  });
  const drawnOf = drawingPlaces(p.labels.map((_, i) => (hiddenAt(i) ? inDrawing(p.coverage?.[i], fault) : null)), kind);
  const madeUp = p.labels.map((_, i) => (hiddenAt(i) ? identifiers(p.coverage?.[i], fault, kind) : null));
  const wrote = JSON.stringify([rows, namedBeside, saidNotDrawn, latestName, covered, inShort, inShares, inDecimals, inFraction,
    nameInDrawing(p, fault)]);

  // A target.
  const mark = a.mark;
  const takesTarget = mark !== undefined && (form === 'columns' || form === 'line');
  const usable = takesTarget && mark.trim() !== '' && Number.isFinite(Number(mark));
  const targetDrawn = (usable && !is('draws no target')) || (takesTarget && !usable && is('draws a target it cannot use'));
  const targetWritten = usable && !is('does not write the target')
    ? [is('writes the target without its name') ? null : a['mark-label'] ?? null, Number(mark)] : null;

  // The rest: records without a tone after the sixth one without a tone.
  let untoned = 0;
  const keeps = is('groups the rest after the third record') ? 3 : 6;
  const grouped: number[] = [];
  const firstSix: number[] = [];
  p.labels.forEach((_, i) => {
    const toned = Boolean(p.tones?.[i]);
    if (!toned) {
      untoned += 1;
      if (untoned <= 6) firstSix.push(i);
    }
    if (kind === 'every record as a part of its own' || form !== 'parts') return;
    if (toned ? is('takes a toned record into the rest') && i >= 6 : untoned > keeps) grouped.push(i);
  });

  const empty = count === 0 && !is('says nothing when there is no record') ? a.empty : undefined;

  // The records that words in sight say have no value, or a partial count (RC-6). A list item that says so counts.
  const onlyBehind = is('says what is missing only behind the control') && form !== 'bars';
  let saidMissing = onlyBehind ? [] : p.labels.flatMap((_, i) => {
    const missing = allRows[i]?.[1] === null && !hiddenAt(i) && !is('names no record whose value is missing');
    const partial = (p.coverage?.[i]?.missing ?? 0) > 0
      && (!hiddenAt(i) || is('says of a hidden value that a part of it is missing'))
      && !is("names no record for the host's count");
    if (!missing && !partial) return [];
    if (grouped.includes(i) && is('leaves a record of the rest that has no value unsaid')) return [];
    return [nameIn(i, 'names a record with a hidden name among those with a missing value')];
  });
  if (is('names only the first record whose value is missing')) saidMissing = saidMissing.slice(0, 1);

  // In parts each record that has a part and an item of its own has a place, toned parts counted (RC-9).
  const inParts = form === 'parts';
  const untonedBefore = (i: number) => p.labels.slice(0, i).filter((_, n) => !p.tones?.[n]).length;
  const place = (i: number) => (is('counts no toned part in the place of a part') ? untonedBefore(i)
    : is('starts the places again after the sixth part') ? i % 6 : i);
  const noPlaces = !(p.tones ?? []).some(Boolean) && is('gives a place only where a tone is given');
  const marks = p.labels.map((_, i) => {
    if (!inParts || noPlaces || !drawn[i] || grouped.includes(i)) return [];
    return [is('numbers the marks by what is drawn') ? drawn.slice(0, i).filter(Boolean).length : place(i)];
  });
  const itemSeries = p.labels.map((_, i) => {
    if (!inParts || noPlaces || grouped.includes(i)) return null;
    return is('gives the list items another place than their parts') ? untonedBefore(i) : place(i);
  });
  const tones = (p.tones ?? []).filter(Boolean);
  const partSigns = inParts && !(is('tells the parts apart by colour alone')
    || (!tones.length && is('gives a part a sign only where a tone is given'))
    || is('puts the sign on the part and not on its list item')
    || (new Set(tones).size < tones.length && is('gives two parts of one tone the same sign'))
    || (count > 6 && is('repeats a sign after the sixth part')));

  // The share of the whole that each part takes: its length among the lengths of all parts (RC-3).
  const taken = height.map((one, i) => (!drawn[i] ? 0 : is('scales each record to the full length') ? 1 : one - low));
  const whole = taken.reduce((sum, one) => sum + one, 0);
  // The whole's available length includes any reserved empty sector. The comparison build has null at hidden places.
  const reservedWhole = whole + (reserves ? hiddenNumbers.reduce((sum, one) => sum + one, 0) : 0);
  const extent = (total: number) => taken.reduce((sum, one) => sum + (total > 0 ? pixels(one / total) : 0), 0);
  const occupied = extent(reservedWhole);
  const occupiedWithout = extent(whole);
  const wholeKept = !plot ? null : whole > 0 && (!occupied || !occupiedWithout) ? false
    : limits.asLong(occupied - (drawing.shorter ?? 0), occupiedWithout);
  // A page that gives no layout has no lengths to tell of.
  const shares = !plot ? null : taken.map((one, i) => {
    const exact = whole ? one / whole : 0;
    const share = kind === 'marks on whole pixels' ? Math.round(exact * 113) / 113 : exact;
    const due = (expected.shares as number[] | undefined)?.[i];
    return due !== undefined && limits.lengthAsDue(share, due, plot) ? due : Math.round(share * 100) / 100;
  });
  return {
    saidMissing,
    marks,
    itemSeries,
    partSigns,
    shares,
    scaleKept,
    wholeKept,
    keys: 0,
    rows,
    whyNot: allRows.flatMap(([, one], i) => {
      if (one !== null) return [];
      return [is('calls every missing part no value') ? 'none' : is('calls a missing part unreadable') ? 'unreadable' : why(i)];
    }),
    nowhere: ((expected.nowhere as string[] | undefined) ?? []).filter((text) => !holds(wrote, text) && !standsInDrawing(drawnOf, text)
      && !standsInBoth(madeUp, text)),
    recordMarks: drawn.map((one) => (one ? 1 : 0)),
    lengths,
    covered,
    namedBeside: inRecordOrder(kind === 'notices in another order than the records' ? [...namedBeside].reverse() : namedBeside, p.labels),
    saidNotDrawn,
    strokes: is('does not mark a value alone between two gaps') ? strokes.filter((one) => one.length > 1) : strokes,
    latestValue: written === undefined ? null : (value(written) ?? null),
    latestName,
    nameWhy: is('drops a record without a name') ? [] : p.labels.flatMap((label, i) => {
      const entry = p.labelAbsences?.[i];
      const hidden = nameIsHidden(entry, fault);
      if (!hidden && label !== null && label !== undefined) return [];
      if (is('gives no reason for a missing name')) return ['none'];
      return [hidden ? 'hidden' : entry?.reason === 'unknown' ? 'unknown' : 'none'];
    }),
    targetDrawn,
    targetWritten,
    targetRefused: takesTarget && !usable && !is('drops a target it cannot use without a word'),
    restTakesNoToned: !grouped.some((i) => Boolean(p.tones?.[i])),
    restAfterSix: !grouped.some((i) => firstSix.includes(i)),
    restNamed: grouped.length === 0 || !is('names the rest without its number'),
    restCounted: !grouped.some((i) => p.values[i] === null) || !is('gives the rest no partial count'),
    text: ((expected.text as string[] | undefined) ?? []).filter((one) => one === empty),
  };
}

function runSplit(
  vector: ConformanceVector, fault?: Sample, kind?: RightKind, drawing: Drawing = {},
): Record<string, unknown> {
  const step = vector.steps[0] as unknown as {
    attributes: Record<string, string>; properties: Inputs & { partLabels: string[] };
  };
  const p = step.properties;
  const form = step.attributes.form;
  const columns = form === 'columns';
  // The model's plot in CSS pixels.
  const plot = drawing.plot ?? (kind === 'a taller plot' ? 2000 : kind === 'number signs on a low plot' ? 40 : 100);
  const expected = vector.expect as Record<string, unknown>;
  const is = (sample: Sample) => fault === sample;
  // A sign needs a column about this wide. The box is 300 px unless a step says otherwise.
  const widths = vector.steps.map((s) => (s as unknown as { width?: number }).width);
  const narrowAt = (width = 300) => columns && width / p.labels.length < 24;
  const narrow = narrowAt(widths[widths.length - 1]);
  const signsChange = narrowAt(widths[0]) !== narrow;
  // The mark length below which its sign does not fit: a number of 14 px, or else a pattern. Narrow columns use patterns.
  const signRoom = kind === 'compact patterns' ? 0 : kind === 'number signs on a low plot' && !narrow ? 14 : 2;
  const places = p.partLabels.map((_, part) => part);
  const asWritten = (own: string) => (/^\d+$/.test(own) ? Number(own) : own);
  let past = 0;

  const records = p.labels.map((host, i) => {
    // A hidden name is written nowhere.
    const label = nameIsHidden(p.labelAbsences?.[i], fault) ? null as unknown as string : host;
    let entry = p.values[i] as unknown[] | null | undefined;
    if (typeof p.values[i] === 'number') entry = is('reads a single number as the first part') ? [p.values[i]] : [];
    const all = p.absences?.[i];
    // A record hidden as a whole tells nothing of its list.
    const sealed = !Array.isArray(all) && (all?.hidden === true || all?.reason === 'hidden');
    if (entry && !(sealed && !is('counts the values left out of a hidden record'))) {
      past += Math.max(0, entry.length - places.length);
    }
    const cells = places.map((part) => {
      const given = entry ? entry[part] : undefined;
      const said = p.absences?.[i];
      const passedOver = is('reads only a list of absences')
        || (is('reads an entry for the whole record only when it says hidden')
          && !Array.isArray(said) && said?.hidden !== true && said?.reason !== 'hidden');
      const absence = Array.isArray(said) ? said[part] : passedOver ? undefined : said;
      const saysHidden = absence?.reason === 'hidden' || absence?.hidden === true;
      const hidden = saysHidden && !is('counts a hidden value in the sum');
      const readable = typeof given === 'number' &&
        (Number.isFinite(given) || is('takes a number that is not finite as a value'));
      let value = readable && !hidden ? (given as number) : null;
      if (value === null && ((entry && is('takes a missing part for zero')) || (!entry && is('takes a missing record for zeros')))) value = 0;
      // Why there is no number, or null when there is one.
      const spoken = sealed && given !== undefined && !readable && is('says an entry of a hidden record is unreadable');
      const misread = saysHidden && !sealed && given !== undefined && !readable && is('says a hidden part is unreadable');
      const truly = spoken || misread ? 'unreadable' : saysHidden ? 'hidden'
        : typeof p.values[i] === 'number' || (given !== undefined && given !== null && given !== '' && !readable) ? 'unreadable'
          : readable ? null : absence?.reason === 'unknown' ? 'unknown' : 'none';
      const why = value !== null || truly === null ? null
        : is('calls every missing part no value') ? 'none'
          : is('calls a missing part unreadable') ? 'unreadable' : truly;
      const counts = value !== null && (value >= 0 || is('takes a value below zero from the total'));
      return { part, value, why, counts, hidden: saysHidden };
    });
    const counted = cells.filter((c) => c.counts);
    const total = counted.length ? counted.reduce((sum, c) => sum + (c.value as number), 0) : null;
    const own = p.texts?.[i] as unknown;
    const text = Array.isArray(own) || is('reads a wording that is not a list on a split chart')
      ? own as string[] | string | null | undefined : undefined;
    // A text that is read where a list is due stands as the wording of each part and of the total.
    const read = typeof text === 'string' ? Array<string>(places.length + 1).fill(text) : text;
    return { label, entry, cells, total, used: counted.length, text: read };
  });

  const rawSum = (entry: unknown) => (Array.isArray(entry)
    ? entry.reduce((sum: number, n) => sum + (typeof n === 'number' && n > 0 ? n : 0), 0)
    : 0);
  // The records that one entry hides as a whole.
  const wholeHidden = records.map((_, i) => {
    const said = p.absences?.[i];
    return Boolean(said && !Array.isArray(said) && (said.hidden === true || said.reason === 'hidden'));
  });
  const leaksWhole = (i: number) => wholeHidden[i] && is('counts a wholly hidden record in the sums and scale');
  // A part that leaves the plot empty as soon as one record is hidden as a whole.
  const blank = is('draws no stack beside a hidden record') && wholeHidden.some(Boolean);
  const longest = Math.max(...records.map((r, i) => (is('takes the longest record from the raw lists') || leaksWhole(i)
    ? rawSum(r.entry) : r.total ?? 0)));
  const isTiny = (value: number | null) => value !== null && value > 0 && (value / longest) * plot < signRoom;
  // The marks of one record as long as they are drawn in `room` pixels, for `partLengths` and `marksSeen`. A right part
  // draws none shorter than the least one, and the longer marks give up that room, so the stack stays as long as its
  // total where it has room for them all. The faulty one draws each to scale. A hole comes out of a later mark.
  const markLengths = (values: number[], total: number, room: number) => {
    const raised = new Set<number>();
    let lengths = values.map((value) => (value / total) * room);
    while (!is('draws marks to scale however small') && lengths.some((length, n) => length < smallest && !raised.has(n))) {
      lengths.forEach((length, n) => { if (length < smallest) raised.add(n); });
      const rest = values.reduce((sum, value, n) => (raised.has(n) ? sum : sum + value), 0);
      lengths = values.map((value, n) => (raised.has(n) ? smallest : (value / rest) * (room - raised.size * smallest)));
    }
    return lengths.map((length, n) => length - (n > 0 ? drawing.hole ?? 0 : 0));
  };
  const tooShort = records.filter((r) => r.total !== null
    && (r.total / longest) * plot < r.cells.filter((c) => c.value !== null && c.value > 0).length * smallest);
  const marks = records.map((r) => {
    if (blank) return [];
    let drawn = r.cells
      .filter((c) => (c.value !== null && c.value > 0)
        || (c.value === 0 && is('draws a mark for a part of zero'))
        || (c.value === null && r.entry !== null && is('draws a mark for a missing part'))
        || (r.entry === null && is('draws a mark for a missing record'))
        || (c.value !== null && c.value < 0 && is('draws a mark for a missing part'))
        || (c.value !== null && c.value < 0 && is('draws a value below zero like one above it')))
      .filter((c) => !(is('lets a very small part vanish') && c.value !== null && c.value / longest < 0.005))
      .map((c) => c.part);
    if (is('groups the parts after the sixth')) drawn = drawn.filter((part) => part < 6);
    if (is('merges two parts of one name')) {
      drawn = drawn.filter((part) => p.partLabels.indexOf(p.partLabels[part]) === part);
    }
    if (is('lists the parts in another order')) drawn = [...drawn].reverse();
    return is('numbers the marks by what is drawn') ? drawn.map((_, n) => n) : drawn;
  });
  const stacks = records.map((r) => (r.total ?? 0)
    + (is('adds length for the smallest mark') ? r.cells.filter((c) => isTiny(c.value)).length * longest * 0.02 : 0));
  /** A share of the longest stack as a driver returns it, against the expected one. */
  const measured = (share: number, due: number | undefined) => {
    // On a plot of 113 px a mark ends on a whole pixel.
    const drawn = kind === 'marks on whole pixels' ? Math.round(share * 113) / 113 : share;
    const near = due !== undefined && limits.lengthAsDue(drawn, due, plot);
    return near ? due : Math.round(drawn * 100) / 100;
  };
  // As a driver measures it, against the longest drawn stack: a scale that is wrong for all stacks alike does not show.
  const scale = Math.max(...stacks);
  // Each record with every hidden number taken out, and the scale of a second build of the case with null there.
  const shown = records.map((r) => r.cells.filter((c) => !c.hidden && c.value !== null && c.value > 0)
    .map((c) => c.value as number));
  const totalsWithout = shown.map((values) => values.reduce((sum, value) => sum + value, 0));
  const scaleWithout = Math.max(...totalsWithout);
  /** A stack as it is drawn, in pixels: no mark shorter than the least one. A page with no layout measures nothing. */
  const drawnStack = (share: number, marksInIt: number) => {
    if (!plot || !share) return 0;
    const length = Math.max(share * plot, marksInIt * smallest);
    return kind === 'marks on whole pixels' ? Math.round(length) : length;
  };
  const lengths = records.map((r, i) => {
    if (r.total === null || blank) return 0;
    if (is('scales each record to the full length')) return 1;
    const low = is('starts the scale at the lowest value')
      ? Math.min(...records.flatMap((one, n) => (one.total === null ? [] : [stacks[n]]))) : 0;
    const share = scale === low ? 1 : (stacks[i] - low) / (scale - low);
    return measured(share, (expected.lengths as number[] | undefined)?.[i]);
  });
  const partLengths = records.map((r, i) => {
    const drawn = blank ? [] : r.cells.filter((c) => c.value !== null && c.value > 0);
    // As a flex box does it: the gaps come off the stack first, and the marks share the room that is left.
    const gap = kind === 'a gap between marks' ? 2 : 0;
    const stack = ((r.total ?? 0) / longest) * plot;
    const room = stack - gap * Math.max(0, drawn.length - 1);
    const values = drawn.map((c) => (is('draws the parts of a record all the same length')
      ? (r.total as number) / drawn.length : c.value as number));
    return markLengths(values, r.total as number, room).map((mark, n) => {
      // The driver counts a gap of up to 2 px half with the mark on each side of it, and no more of a wider one.
      const before = n > 0 ? limits.halfGap(gap + (drawing.hole ?? 0)) : 0;
      const after = n < drawn.length - 1 ? limits.halfGap(gap + (drawing.hole ?? 0)) : 0;
      const share = (mark + before + after) / plot;
      const due = (expected.partLengths as number[][] | undefined)?.[i]?.[n];
      return due !== undefined && limits.partAsDue(share, due, plot) ? due : Math.round(share * 100) / 100;
    });
  });

  const reversed = is('lists the parts in another order');
  const zeroEverywhere = (part: number) => records.every((r) => !r.cells[part].value);
  const partName = (part: number) => (is('reads a part name as markup') ? bare(p.partLabels[part]) : p.partLabels[part]);
  let key = places.filter((part) => !(is('drops a part that is zero everywhere from the key') && zeroEverywhere(part)))
    .map(partName);
  if (is('groups the parts after the sixth') && key.length > 6) key = [...key.slice(0, 6), 'Other'];
  if (is('merges two parts of one name')) key = [...new Set(key)];
  const textOrder = is('heads the text in another order') ? [...places].reverse() : places;
  const written = (r: (typeof records)[number], part: number) => {
    const value = r.cells[part].value;
    if (value === null || (value < 0 && is('drops the number of a value below zero'))) return null;
    const own = r.text?.[part];
    if (!Number.isFinite(value)) return String(value);
    if (own === undefined || is("writes its own number over the host's wording")) return value;
    return asWritten(is('reads a host wording as markup') ? bare(own) : own);
  };

  const tinyIn = places.map((part) => records.filter((r) => isTiny(r.cells[part].value)).length);
  const once = (part: number) => tinyIn[part] > (is('names a part once already at three records') ? 2 : 3)
    && !is('names every small mark of many records');
  const namedOnce = places
    .filter((part) => once(part) && !is('does not name a part too small for its sign'))
    .map((part) => [tinyIn[part], p.partLabels[part]]);
  // A record that is hidden, as a whole or in a part, has no count of the host.
  const hides = (entry: Absence | undefined) => entry?.hidden === true || entry?.reason === 'hidden';
  const hidden = p.labels.map((_, i) => {
    const entry = p.absences?.[i];
    return Array.isArray(entry) ? entry.some(hides) : hides(entry);
  });
  // A part that reads only `hidden: true` for a whole record and `reason: 'hidden'` for a part.
  const oneSpelling = p.labels.map((_, i) => {
    const entry = p.absences?.[i];
    return Array.isArray(entry) ? entry.some((one) => one?.reason === 'hidden') : entry?.hidden === true;
  });
  // Whether the host gave a number at a place that is hidden.
  const numberGiven = p.labels.map((_, i) => {
    const entry = p.absences?.[i];
    const value = p.values[i] as unknown[] | null | undefined;
    if (!Array.isArray(value)) return false;
    return value.some((one, part) => typeof one === 'number' && hides(Array.isArray(entry) ? entry[part] : entry));
  });
  const withheld = hidden.map((one, i) => one
    && !(is('hides the count only where a hidden number is given') && !numberGiven[i])
    &&!(is('hides the count only when the whole record is hidden') && Array.isArray(p.absences?.[i]))
    && !(is('hides the count only where the last part is hidden') && Array.isArray(p.absences?.[i])
      && !hides((p.absences[i] as Absence[]).at(-1)))
    && !(is('hides the count only where the first or the last part is hidden') && Array.isArray(p.absences?.[i])
      && ![0, -1].some((part) => hides((p.absences![i] as Absence[]).at(part))))
    && !(is('reads only one spelling of hidden for the count') && !oneSpelling[i]));
  const absent = (i: number) => records[i].cells.some((c) => c.why);
  // The longest stack of the case as built, and of the second build.
  const room = is('keeps room on the scale for a hidden number') && numberGiven.some(Boolean) ? 0.8 : 1;
  const longestDrawn = blank ? 0 : Math.max(0, ...records.map((r) => room * drawnStack(
    (r.total ?? 0) / longest, r.cells.filter((c) => c.value !== null && c.value > 0).length,
  )));
  // The second build has the same entries, so a part that leaves the plot empty does so there too.
  const longestWithout = blank ? 0 : Math.max(0, ...shown.map((values, i) => drawnStack(
    totalsWithout[i] / scaleWithout, values.length,
  )));
  // A plot with no size tells nothing. In one with a size, no stack where a number is to be drawn is a wrong answer.
  const scaleKept = () => {
    if (!plot) return null;
    if (scaleWithout > 0 && (longestDrawn === 0 || longestWithout === 0)) return false;
    return limits.asLong(longestDrawn - (drawing.shorter ?? 0), longestWithout);
  };
  // The host's own partial count of a record, when it is shown.
  const hostCounts = records.map((r, i) => {
    const c = p.coverage?.[i];
    if (!c || is('drops the partial count of the host')) return null;
    if (withheld[i] && !is('writes the count of a hidden figure')
      && !(columns && is('writes the count of a hidden figure on columns only'))) return null;
    if (absent(i) && is('hides the count of any absent figure')) return null;
    if (r.total === null && is("drops the host's count where there is no total")) return null;
    return c.missing > 0 || is("shows the host's count when nothing is missing") ? [c.used, c.of] : null;
  });
  const named: (string | number)[][] = records.flatMap((r, i) => {
    const tiny = r.cells
      .filter((c) => (isTiny(c.value) && !once(c.part) && !is('does not name a part too small for its sign'))
        || (narrow && c.value !== null && c.value > 0 && is('names narrow marks instead of using a pattern')))
      .map((c) => [r.label, p.partLabels[c.part]]);
    const out = columns && !is('says what is missing only behind the control')
      ? r.cells.filter((c) => c.value === null || c.value < 0
        || (c.value === 0 && is('calls a zero part missing beside the drawing')))
      : [];
    const hostOnly = columns && !out.length && (p.coverage?.[i]?.missing ?? 0) > 0
      && !is("names no record for the host's count") && !is('says what is missing only behind the control');
    if (out.length === places.length || hostOnly) return [...tiny, [r.label]];
    const again = (hostCounts[i] && is('names a record twice for its two counts'))
      || (hidden[i] && (p.coverage?.[i]?.missing ?? 0) > 0 && is('names a record again for a withheld count'));
    const twice = columns && out.length && again ? [[r.label]] : [];
    return [...tiny, ...out.map((c) => [r.label, p.partLabels[c.part]]), ...twice];
  });

  const sums = places.map((part) => {
    const counted = records.filter((r) => r.cells[part].counts);
    const leaked = records.flatMap((r, i) => (leaksWhole(i) && Array.isArray(r.entry) ? [r.entry[part] as number] : []));
    return {
      sum: counted.reduce((total, r) => total + (r.cells[part].value as number), 0) + leaked.reduce((a, b) => a + b, 0),
      used: counted.length + leaked.length,
    };
  });
  const said = !is('says no sentence');
  // What the sentence says of records that are partial themselves: `[partial, counted]`, once, or nothing.
  const adding = records.flatMap((r, i) => {
    const counted = is('counts a partial record that adds nothing') || r.cells.some((c) => c.counts)
      || (withheld[i] && is('counts a withheld record as partial'));
    const unsaid = withheld[i] && !is('counts a withheld record as partial');
    return counted ? [unsaid ? 0 : p.coverage?.[i]?.missing ?? 0] : [];
  });
  const itself = adding.filter((missing) => missing > 0).length;
  const statements = said && !is('lets a sum with a partial record look whole')
    && (itself > 0 || (is('says a record is partial when none is') && Boolean(p.coverage)))
    ? (is('says it once for each part') ? places : [0]).map(() => [itself, adding.length])
    : [];
  // A part's tone when it is one of the tone words. An unknown word adds nothing.
  const toneWords = ['neutral', 'info', 'success', 'warning', 'error'];
  const toneOf = (part: number) => {
    const tone = is('takes the tone of the record') ? p.tones?.[0]
      : p.partTones?.[part] ?? (is('falls back to the tone of the record') ? p.tones?.[part] : undefined);
    return tone !== undefined && (toneWords.includes(tone) || is('writes an unknown tone word')) ? tone : null;
  };
  const twoOfOneTone =new Set(p.partTones ?? []).size < (p.partTones?.length ?? 0);
  const totals = records.map((r) => {
    if (is('gives no total')) return null;
    const own = r.text?.[places.length];
    // The host's wording is not used beside a hidden part, nor where there is no total.
    const barred = r.total === null ? !is('writes the host total where there is no total')
      : r.cells.some((c) => c.hidden) && !is('writes the host total beside a hidden part');
    return own !== undefined && !barred && !is("writes its own total over the host's") ? asWritten(own) : r.total;
  });
  const rows = records.map((r) => [r.label, ...textOrder.map((part) => written(r, part))]);
  const toneSaid = places.map((part) => (is('gives a tone by colour alone') ? null : toneOf(part)));
  const markTones = places.map(toneOf);
  // The signs that do not fit: what RC-16 asks the words to name, and what this part does name.
  const smallEach = records.flatMap((r) => r.cells
    .filter((c) => isTiny(c.value) && !once(c.part) && !is('does not name a part too small for its sign'))
    .map((c) => [r.label, p.partLabels[c.part]]));
  if (is('names a mark that is not there')) {
    smallEach.push(...records.flatMap((r) => r.cells.filter((c) => !c.value).map((c) => [r.label, p.partLabels[c.part]])));
  }
  const dueEach = records.flatMap((r) => r.cells
    .filter((c) => isTiny(c.value) && tinyIn[c.part] <= 3).map((c) => [r.label, p.partLabels[c.part]]));
  const dueOnce = places.filter((part) => tinyIn[part] > 3).map((part) => [tinyIn[part], p.partLabels[part]]);
  const saysWhere = namedOnce.length > 0 && !is('does not say where the small marks are read');
  const sentence = said
    ? sums.map((s) => (s.used || is('gives a sum of zero for a part with nothing to add') ? s.sum : null))
    : [];
  const partOrder = textOrder.map(partName);
  // Everything this part writes, to search for what must be nowhere.
  const hiddenInALabel = is('shows a hidden value in a label')
    ? records.filter((r) => r.cells.some((c) => c.hidden)).map((r) => r.entry) : [];
  const wrote = JSON.stringify([key, partOrder, rows, totals, sentence, named, toneSaid, markTones, hostCounts, hiddenInALabel,
    hiddenInALabel.length ? records.map((r) => r.text) : [],
    is('writes the count of a hidden figure in short') ? records.map((_, i) => (withheld[i] ? short(p.coverage?.[i]) : null)) : [],
    is('writes the count of a hidden figure as a share') ? records.map((_, i) => (withheld[i] ? asShare(p.coverage?.[i]) : null)) : [],
    is('writes the count of a hidden figure as a share with three decimals')
      ? records.map((_, i) => (withheld[i] ? asShare(p.coverage?.[i], 3) : null)) : [],
    nameInDrawing(p, fault),
    is('writes the count of a hidden figure as a decimal fraction') ? records.map((_, i) => {
      const count = p.coverage?.[i];
      return withheld[i] && count ? (count.used / count.of).toFixed(3) : null;
    }) : [],
    is('writes the count of a hidden figure with two decimals') ? records.map((_, i) => (withheld[i] ? twoDecimals(p.coverage?.[i]) : null)) : []]);
  const drawnOf = drawingPlaces(records.map((_, i) => (withheld[i] ? inDrawing(p.coverage?.[i], fault) : null)), kind);
  const madeUp = records.map((_, i) => (withheld[i] ? identifiers(p.coverage?.[i], fault, kind) : null));
  const made = [
    ...(is('reads a part name as markup') ? p.partLabels.flatMap(tagsIn) : []),
    ...(is('reads a host wording as markup') ? records.flatMap((r) => (r.text ?? []).flatMap(tagsIn)) : []),
  ];
  return {
    keys: is('draws a key for each record') ? records.length : 1,
    key: reversed ? [...key].reverse() : key,
    partOrder,
    marks,
    lengths,
    // Drawn lengths are compared, not totals.
    scaleKept: scaleKept(),
    partLengths,
    noElement: ((expected.noElement as string[] | undefined) ?? []).filter((tag) => !made.includes(tag)
      && !(is('reads a text as markup in the drawing') && tag === 'ellipse')),
    firstColourAgain: !is('gives a seventh part a colour of its own'),
    signOrName: JSON.stringify([smallEach, namedOnce]) === JSON.stringify([dueEach, dueOnce])
      && (!dueOnce.length || saysWhere),
    // A driver measures each stack. One longer than its total by more than a pixel must be said, one that is not longer
    // must not be, and in between either is right.
    longerSaid: records.every((r) => {
      if (r.total === null) return true;
      const due = (r.total / longest) * plot;
      const stack = tooShort.includes(r) ? r.cells.filter((c) => c.value !== null && c.value > 0).length * smallest
        : kind === 'marks on whole pixels' ? Math.round(due) : due;
      const said = !is('does not say that a record is drawn longer') && tooShort.includes(r);
      return limits.longerRight(stack, due, said);
    }),
    patternsClear: !is('draws patterns that differ only in the width of stripes'),
    signsMatch: !(is('tells the parts apart by colour alone')
      || (signsChange && (is('keeps the old key when the marks change to patterns')
        || is('keeps the wide drawing after a resize')))
      || (twoOfOneTone && is('gives two parts of one tone the same sign'))
      || (places.length > 6 && is('repeats a sign after the sixth part'))),
    coloursMatch: !is('swaps two colours in the key'),
    images: is('makes each mark an image') ? marks.flat().length : 0,
    whyNot: records.flatMap((r) => r.cells.flatMap((c) => (c.why ? [c.why] : []))),
    marksSeen: records.every((r) => markLengths(
      r.cells.filter((c) => c.value !== null && c.value > 0).map((c) => c.value as number),
      r.total as number, ((r.total ?? 0) / longest) * plot,
    ).every((length) => limits.markSeen(length))),
    summaryOwnPartial: statements,
    toneSaid,
    nowhere: ((expected.nowhere as string[] | undefined) ?? []).filter((text) => !holds(wrote, text) && !standsInDrawing(drawnOf, text)
      && !standsInBoth(madeUp, text)),
    markTones,
    rows,
    totals,
    partial: records.map((r, i) => {
      if (hostCounts[i] && is("gives the host's count as the count of parts")) return hostCounts[i];
      return r.used > 0 && r.used < places.length ? [r.used, places.length] : null;
    }),
    covered: hostCounts,
    countsToldApart: !is('writes two bare counts'),
    // Words that only name a mark shorter than its sign are not counted here; `signOrName` grades them.
    namedBeside: inRecordOrder((kind === 'notices in another order than the records' ? [...named].reverse() : named)
      .filter(([label, part]) => !records.some((r) => r.label === label
        && r.cells.some((c) => p.partLabels[c.part] === part && isTiny(c.value)))), p.labels),
    drawnLonger: is('does not say that a record is drawn longer') ? [] : tooShort.map((r) => r.label),
    leftOutCount: is('drops a value past the last part without a word') ? 0 : past,
    summaryNames: said ? p.partLabels : [],
    summarySums: sentence,
    summaryPartial: sums.map((s) => {
      if (is('says values are missing when none is')) return [s.used, records.length];
      return s.used < records.length && !is('gives a partial sum as if complete') ? [s.used, records.length] : null;
    }),
  };
}
