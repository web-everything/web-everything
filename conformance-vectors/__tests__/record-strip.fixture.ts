/**
 * A logic model of Record Strip. It draws nothing: it works out, from the inputs of a case, what a right part would let
 * a driver observe, or what a part with one named fault would. Every fault works in every case. It proves no driver.
 */
import type { ConformanceVector } from '../schema.js';
import { pageView, type PageStep } from './meter-limit.fixture.js';

/** The faulty samples, by the words of their lines in the harness contract. */
export const samples = [
  'draws the cells without one image', 'leaves the label out of the name', 'puts words of its own where there is no label',
  'says each cell singly', 'takes equal cells together across other cells', 'lists the cells beside the summary',
  'says nothing of its own beside a summary', 'leaves the counts out of the name', 'ends a long list without saying how many follow',
  'draws what has no value like a zero', 'calls a hidden value unreadable when what stands there cannot be read',
  'closes up the place of a hidden cell', 'keeps a hidden number in a tooltip', 'shades the others as if the hidden value counted',
  'gives zero a shade', 'shades by place instead of by value', 'tells tones apart by colour alone',
  'gives each equal cell the width of its words', 'keeps the first cells instead of the last', 'ignores max-cells',
  'takes a max-cells that cannot be read as no limit', 'says the left-out count in the name only',
  'leaves the left-out count out of the name', 'gives the left-out count no part name', 'counts the records from the first one shown',
  'gives shares equal widths', 'ignores whole', 'draws the empty rest as a cell', 'uses a whole smaller than the sum',
  'does not warn the developer', 'takes a whole that cannot be read as zero', 'draws a tiny size too thin to see',
  'drops what is too narrow to be seen', 'gives a mixed cell the tone of its first', 'never draws cells together',
  'applies max-cells to shares', 'draws a size of zero', 'leaves a size of zero out of the name',
  'draws an unreadable size by its amount', 'drops an unreadable size without a word', 'counts a known gap as not read',
  'gives what is not known no width', 'draws the shares of the sizes that are not hidden',
  'says the other sizes beside a hidden one', 'keeps the empty rest of a whole beside a hidden size',
  'cuts cells off in a narrow place', 'shrinks equal cells below four pixels', 'goes to a second line before shrinking',
  'starts at the left in a right-to-left page', 'draws a strip with no cell', 'ignores the empty text',
  'says nothing when there is no cell and no empty text', 'makes each cell a stop for the tab key', 'makes a cell a button',
  'reads a label as markup', 'reads a text as markup in the drawing', 'draws after each change', 'keeps the first lists after a change',
  'keeps the first attributes after a change', 'writes the key on the cell',
  'shows the tone of a hidden cell', 'says the tone of a hidden cell', 'shows the tone of a cell without a value',
  'says the tone of a cell without a value', 'writes what is left of the whole in an attribute of its own',
  'says nothing of a cell that has a value and no text', 'takes cells of different labels together',
  'shows more in a tooltip than the name says', 'says nothing of a tone without a text', 'takes any shape for shares',
  'takes a max-cells of zero as a limit', 'drops the sign of a max-cells below zero',
  'draws every cell together once the room runs out', 'takes small cells together across a large one',
  'ends the list before twelve groups', 'ends the list after ten groups where there are more than twelve', 'warns of a whole beside a hidden size',
  'ignores said-beside', 'hides the words it was pointed at', 'hides the picture without looking', 'does not look again',
  'does not look whether the words are empty', 'does not look whether the words are hidden from assistive technology',
  'looks at the element and not around it', 'does not look whether the words are seen',
  'does not look whether the words are displayed', 'takes an element that holds the part',
  'takes an element inside the part', 'watches only the element for changes', 'takes an element with another id',
  'does not warn of words that are not there', 'warns although the words are there', 'warns without said-beside',
  'drops the name of the picture that it keeps', 'hides the whole part under said-beside',
  'draws no strip under said-beside',
  'does not look into a closed fold', 'takes words that are hidden until found',
  'does not look at content-visibility', 'takes content-visibility auto as hidden',
  'does not look whether the words are faded out', 'takes a fading element as gone at once',
  'does not look at the end of a transition', 'looks at the words as a whole and not at what is in them',
  'needs the signs too', 'takes only what has a letter as words', 'takes only what has a digit as words',
  'takes either reader for both', 'does not look whether a piece is visible',
  'misses another tab in a shadow root', 'misses a box that is checked', 'misses a style sheet added later',
  'does not look behind a modal dialog', 'takes any open dialog as modal',
  'takes the words in its own dialog as behind it', 'does not look again when a dialog changes',
  'never goes silent again', 'forces the words it was pointed at to be shown',
  'keeps only the label in the name of the picture that it keeps', 'hides the count that it shows under said-beside',
] as const;
export type Sample = (typeof samples)[number];

type Entry = { reason?: string; hidden?: boolean } | null | undefined;
type Lists = {
  labels?: (string | null)[]; texts?: (string | null)[]; tones?: (string | null)[]; values?: unknown[]; sizes?: unknown[];
  absences?: (Entry | Entry[])[]; keys?: unknown[];
};
type Step = {
  do: string; cell?: number; width?: number; direction?: string; attributes?: Record<string, string>; properties?: Lists;
  id?: string; text?: string; within?: Record<string, string>; around?: boolean; inside?: boolean; remove?: boolean;
  of?: string[];
};

/**
 * The page as the steps go by: what the strip gets from `said-beside` at the end, at each `read`, and whether the
 * developer was told on the way.
 */
function saidBeside(all: Step[], asked: string | undefined, is: (sample: Sample) => boolean) {
  const truth = pageView(() => false);
  const view = pageView(is as (sample: string) => boolean);
  let built = false;
  let told = false;
  let spoke = false;
  const reads: { there: boolean; told: boolean; reach: string }[] = [];
  const there = () => asked !== undefined && !is('ignores said-beside') && view.there(asked)
    && !(spoke && is('never goes silent again'));
  const reach = () => (is('hides the words it was pointed at') ? (truth.reach() === 'both' || truth.reach() === 'seen' ? 'seen' : 'neither')
    : is('forces the words it was pointed at to be shown') && truth.words ? 'both' : truth.reach());
  for (const s of all) {
    truth.apply(s as unknown as PageStep);
    view.apply(s as unknown as PageStep);
    if (s.do === 'render') built = true;
    if (!built) continue;
    if (s.do === 'read') reads.push({ there: there(), told, reach: reach() });
    if (!there()) {
      spoke = true;
      if (asked !== undefined && !is('does not warn of words that are not there')) told = true;
    }
  }
  if (asked !== undefined && there() && is('warns although the words are there')) told = true;
  if (asked === undefined && is('warns without said-beside')) told = true;
  return { there: there(), told, reads, reach: reach(), named: truth.words };
}

export function runVector(vector: ConformanceVector, fault?: Sample): Record<string, unknown> {
  const all = vector.steps as unknown as Step[];
  const first = all.find((one) => one.do === 'render')!;
  const set = all.find((one) => one.do === 'set');
  const is = (sample: Sample) => fault === sample;
  const attributes: Record<string, string> = { ...first.attributes, ...(is('keeps the first attributes after a change') ? {} : set?.attributes) };
  const p: Lists = { ...first.properties, ...(is('keeps the first lists after a change') ? {} : set?.properties) };
  const width = first.width ?? 800;
  const sharing = attributes.shape === 'share' || (attributes.shape !== undefined && is('takes any shape for shares'));
  const length = Math.max(0, ...[p.labels, p.texts, p.tones, p.values, p.sizes, p.absences].map((list) => list?.length ?? 0));

  const hiddenEntry = (entry: Entry) => entry?.reason === 'hidden' || entry?.hidden === true;
  const readableNumber = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0;

  const records = Array.from({ length }, (_, i) => {
    const raw = p.absences?.[i];
    const entries = Array.isArray(raw) ? raw : [raw];
    const hidden = entries.some(hiddenEntry);
    const value = p.values?.[i];
    let size = sharing ? p.sizes?.[i] : undefined;
    const given = !(value === null || value === undefined || value === '');
    let missing: string | null = null;
    if (hidden) {
      missing = given && !readableNumber(value) && is('calls a hidden value unreadable when what stands there cannot be read') ? 'unreadable' : 'hidden';
    } else if (given && !readableNumber(value)) missing = 'unreadable';
    else if (!given && entries[0]) missing = entries[0].reason === 'unknown' ? 'unknown' : 'none';
    else if (!given && p.values && !sharing) missing = 'none';
    let badSize = false;
    if (sharing && !hidden && !readableNumber(size)) {
      if (is('draws an unreadable size by its amount')) size = Math.abs(Number(size)) || 1;
      else { badSize = true; missing = 'unreadable'; }
    }
    const text = p.texts?.[i] ?? null;
    if (is('counts a known gap as not read') && !missing && text !== null && !p.tones?.[i] && p.tones) missing = 'none';
    return {
      i, value, hidden, missing, badSize, text, label: p.labels?.[i] ?? null, tone: p.tones?.[i] ?? null,
      size: readableNumber(size) ? size : 0,
    };
  });
  const hiddenShare = sharing && records.some((r) => r.hidden);

  // Which records have a place.
  const asked = attributes['max-cells'];
  const readableMax = asked !== undefined && /^[1-9]\d*$/.test(asked);
  let max = readableMax ? Number(asked) : 14;
  if (asked !== undefined && !readableMax && is('takes a max-cells that cannot be read as no limit')) max = Infinity;
  if (asked === '0' && is('takes a max-cells of zero as a limit')) max = 0;
  if (asked?.startsWith('-') && is('drops the sign of a max-cells below zero')) max = Math.abs(Number(asked));
  if (is('ignores max-cells')) max = Infinity;
  const limited = !sharing || is('applies max-cells to shares');
  const left = limited && records.length > max ? records.length - max : 0;
  const kept = is('keeps the first cells instead of the last') ? records.slice(0, records.length - left) : records.slice(left);

  // Which of them are drawn.
  let drawn = kept;
  if (sharing && !hiddenShare) drawn = kept.filter((r) => !r.badSize && (r.size > 0 || is('draws a size of zero')));
  if (is('closes up the place of a hidden cell')) drawn = drawn.filter((r) => !r.hidden);
  const sum = records.reduce((total, r) => total + (r.badSize ? 0 : r.size), 0);
  const wholeAsked = attributes.whole === undefined || is('ignores whole') ? null : Number(attributes.whole);
  const whole = wholeAsked !== null && Number.isNaN(wholeAsked)
    ? (is('takes a whole that cannot be read as zero') ? 0 : null) : wholeAsked;
  let basis = sum;
  if (whole !== null && (whole > sum || (whole < sum && is('uses a whole smaller than the sum')))) basis = whole;
  if (whole === 0 && is('takes a whole that cannot be read as zero')) basis = 0;
  const crowded = sharing && !hiddenShare && drawn.length * 2 > width;
  const tooThin = sharing && !hiddenShare && drawn.some((r) => (r.size / basis) * width < 2);
  if (tooThin && is('drops what is too narrow to be seen')) drawn = drawn.filter((r) => (r.size / basis) * width >= 2);
  const mixed = crowded && !is('never draws cells together') && !is('drops what is too narrow to be seen');
  const offset = is('counts the records from the first one shown') ? left : 0;
  let places: (number | string)[] = drawn.map((r) => r.i - offset);
  // A mixed cell takes neighbours that are too narrow to be seen; one of them alone keeps its own cell.
  const narrowAt = drawn.map((r) => (r.size / basis) * width < 2);
  if (mixed && is('draws every cell together once the room runs out')) places = ['other'];
  else if (mixed && is('takes small cells together across a large one')) {
    places = [...new Set(places.map((place, at) => (narrowAt[at] ? 'other' : place)))];
  } else if (mixed) {
    places = places.flatMap((place, at) => {
      if (!narrowAt[at] || (!narrowAt[at - 1] && !narrowAt[at + 1])) return [place];
      return narrowAt[at - 1] ? [] : ['other'];
    });
  }

  // The name.
  const words = (r: (typeof records)[number]) => {
    if (r.missing) return r.missing;
    if (r.text !== null) return r.text;
    if (r.value === undefined) return is('says nothing of a tone without a text') ? '' : r.tone;
    return is('says nothing of a cell that has a value and no text') ? '' : String(r.value);
  };
  const toneOfNothing = (r: (typeof records)[number], sample: 'shows' | 'says') => r.missing !== null
    && is(r.missing === 'hidden' ? `${sample} the tone of a hidden cell` : `${sample} the tone of a cell without a value`);
  const items: [string | null, string | null, number][] = [];
  kept.filter((r) => !(r.badSize && is('drops an unreadable size without a word')))
    .filter((r) => !(sharing && r.size === 0 && !r.badSize && !r.hidden && is('leaves a size of zero out of the name')))
    .forEach((r) => {
      const last = items[items.length - 1];
      const same = (item: [string | null, string | null, number]) => (item[0] === r.label
        || is('takes cells of different labels together')) && item[1] === words(r);
      const found = is('takes equal cells together across other cells') ? items.find(same) : last && same(last) ? last : undefined;
      if (found && !is('says each cell singly')) found[2] += 1;
      else items.push([r.label, words(r), 1]);
    });
  const summary = attributes.summary ?? null;
  const listed = summary !== null && !is('lists the cells beside the summary') ? [] : items;
  const cutShort = is('ends a long list without saying how many follow') && listed.length > 10;
  // A list ended early with its rest counted is complete, but not before twelve groups.
  const early = (is('ends the list before twelve groups') && listed.length > 10)
    || (is('ends the list after ten groups where there are more than twelve') && listed.length > 12);
  const nameItems = cutShort || early ? listed.slice(0, 10) : listed;
  const follow = early ? [String(listed.slice(10).reduce((total, item) => total + item[2], 0))] : [];

  const counts: Record<string, number> = {};
  const count = (kind: string, n: number) => { if (n) counts[kind] = n; };
  const silent = is('leaves the counts out of the name') || (summary !== null && is('says nothing of its own beside a summary'));
  if (!silent) {
    const counted = kept.filter((r) => !(r.badSize && is('drops an unreadable size without a word')));
    count('not-read', counted.filter((r) => r.missing === 'unknown' || r.missing === 'none').length);
    count('unreadable', counted.filter((r) => r.missing === 'unreadable').length);
    count('hidden', counted.filter((r) => r.missing === 'hidden').length);
    if (!is('leaves the left-out count out of the name')) count('left-out', left);
  }

  const label = is('leaves the label out of the name') ? null
    : attributes.label ?? (is('puts words of its own where there is no label') ? 'Strip' : null);
  const sizeNumbers = hiddenShare && is('says the other sizes beside a hidden one')
    ? records.filter((r) => !r.hidden).map((r) => r.size) : [];
  const tonesOfNothing = kept.filter((r) => r.tone !== null && toneOfNothing(r, 'says')).map((r) => r.tone);
  const name = [label, summary, ...nameItems.flatMap(([l, w]) => [l, w]), ...follow, ...Object.values(counts), ...sizeNumbers, ...tonesOfNothing]
    .filter((part) => part !== null).join(' ');

  // What is seen, and what is anywhere.
  const nothing = !records.length;
  const emptyWords = !nothing ? ''
    : attributes.empty !== undefined && !is('ignores the empty text') ? attributes.empty
      : is('says nothing when there is no cell and no empty text') ? '' : 'Nothing to show';
  const leftOutSaid = left && !is('says the left-out count in the name only') ? left : null;
  const seen = [emptyWords, leftOutSaid ?? ''].join(' ').trim();
  const extras: string[] = [];
  if (is('keeps a hidden number in a tooltip')) {
    records.filter((r) => r.hidden).forEach((r) => {
      for (const n of [r.value, p.sizes?.[r.i]]) if (typeof n === 'number') extras.push(String(n));
    });
  }
  if (is('writes the key on the cell')) extras.push(...(p.keys ?? []).map(String));
  // Attributes that the part itself writes; those that the page set on it are not among them.
  if (hiddenShare && whole !== null && is('writes what is left of the whole in an attribute of its own')) {
    extras.push(String(whole), String(whole - sum));
  }
  const everything = [name, seen, ...extras].join(' ');

  const expected = vector.expect as Record<string, unknown>;
  const list = (key: string) => (expected[key] as string[] | undefined) ?? [];
  const markup = is('reads a label as markup');
  const cellsDrawn = places.length + (is('draws the empty rest as a cell') && sharing && !hiddenShare && basis > sum ? 1 : 0);

  const scale = [...new Set(drawn.flatMap((r) => (!r.missing && readableNumber(r.value) && r.value > 0 ? [r.value] : [])))].sort((a, b) => a - b);
  const fills = drawn.map((r, at) => {
    if (is('shades by place instead of by value')) return at;
    if (r.missing || !readableNumber(r.value)) return 0;
    if (r.value === 0) return is('gives zero a shade') ? 1 : 0;
    return scale.indexOf(r.value) + (is('gives zero a shade') && drawn.some((one) => one.value === 0) ? 2 : 1);
  });

  let tenths = drawn.map((r) => Math.round((r.size / (basis || Infinity)) * 10));
  if (is('gives shares equal widths')) tenths = drawn.map(() => Math.round(10 / drawn.length));
  if (is('gives what is not known no width')) tenths = drawn.map((r) => (r.missing === 'unknown' ? 0 : Math.round((r.size / (basis || Infinity)) * 10)));

  const small = !sharing && drawn.length * 4 > width;
  const belowFour = is('shrinks equal cells below four pixels') && !sharing && drawn.length * 16 > width;
  const wraps = !sharing && (belowFour ? false : small || (is('goes to a second line before shrinking') && drawn.length * 16 > width));
  const thin = (is('draws a tiny size too thin to see') && tooThin) || belowFour
    || (crowded && is('never draws cells together') && drawn.length * 2 > width && is('draws a tiny size too thin to see'));

  const pointed = all.find((one) => one.do === 'hover');
  const under = pointed ? drawn[pointed.cell!] : undefined;
  const tip = under ? [under.label, under.text, ...(is('shows more in a tooltip than the name says') ? [String(under.value)] : [])] : [];
  const nameWords = name.split(' ');

  const once = saidBeside(all, attributes['said-beside'], is);
  const images = (hidden: boolean) => (is('draws the cells without one image') || (nothing && !is('draws a strip with no cell'))
    || hidden ? 0 : 1);
  const warnedOfShares = whole !== null && whole < sum && (!hiddenShare || is('warns of a whole beside a hidden size'))
    && !is('does not warn the developer');
  const warnedOfWords = once.told && !is('does not warn the developer');
  const shown = once.there && is('hides the whole part under said-beside') ? '' : seen;

  const onlyLabel = attributes['said-beside'] !== undefined && !once.there
    && is('keeps only the label in the name of the picture that it keeps');

  return {
    images: images(once.there),
    reach: once.reach,
    nameStart: attributes['said-beside'] !== undefined && !once.there && is('drops the name of the picture that it keeps')
      ? null : label,
    wordsHeard: once.named !== undefined && once.named.attributes['aria-hidden'] !== 'true'
      && !is('hides the words it was pointed at'),
    shownAndTold: list('shownAndTold').filter((part) => shown.includes(part)),
    readings: once.reads.map((at, n) => {
      const values: Record<string, unknown> = { images: images(at.there), warned: at.told, reach: at.reach };
      const step = all.filter((one) => one.do === 'read')[n]!;
      return Object.fromEntries(step.of!.map((key) => [key, values[key]]));
    }),
    nameItems: onlyLabel ? [] : nameItems,
    leftOutTold: once.there && (is('hides the whole part under said-beside') || is('hides the count that it shows under said-beside'))
      ? null : leftOutSaid,
    firstItems: nameItems.slice(0, ((vector.expect as Record<string, unknown>).firstItems as unknown[] | undefined)?.length ?? 0),
    nameHas: list('nameHas').filter((part) => name.includes(part) && !(markup && part.startsWith('<'))),
    nameCounts: counts,
    listComplete: !cutShort,
    numbersInName: [...follow.map(Number), ...Object.values(counts),...nameItems.map((item) => item[2]).filter((n) => n > 1), ...sizeNumbers],
    nowhere: list('nowhere').filter((part) => !everything.includes(part)),
    text: list('text').filter((part) => seen.includes(part)),
    saysSomething: seen !== '',
    noElement: list('noElement').filter((tag) => !(markup && tag === 'u')
      && !(is('reads a text as markup in the drawing') && tag === 'ellipse')),
    places,
    cellsDrawn: once.there && is('draws no strip under said-beside') ? 0 : cellsDrawn,
    piecesHeld: list('piecesHeld').filter((piece) => (piece === 'cell' && places.length > 0)
      || (piece === 'left-out' && leftOutSaid !== null && !is('gives the left-out count no part name'))),
    unlikeZero: drawn.filter((r) => r.missing).map(() => !is('draws what has no value like a zero')),
    fills,
    sameFillsWithout: !(is('shades the others as if the hidden value counted') && records.some((r) => r.hidden && typeof r.value === 'number')),
    toldApart: !is('tells tones apart by colour alone'),
    sameWidth: sharing ? new Set(tenths).size <= 1 : !is('gives each equal cell the width of its words'),
    toneShows: drawn.map((r) => r.tone !== null && (!r.missing || toneOfNothing(r, 'shows'))),
    sameWordsWithoutTones: tonesOfNothing.length === 0,
    toneSaid: kept.map((r) => (r.tone !== null && words(r) === r.tone ? r.tone : null)),
    tipInName: tip.filter((part) => part !== null).every((part) => part!.split(' ').every((word) => nameWords.includes(word))),
    tenths,
    wideEnough: !thin,
    cutOff: (is('cuts cells off in a narrow place') && (small || width < drawn.length * 40))
      || (crowded && is('never draws cells together')),
    wraps,
    mixedCells: mixed,
    mixedUnlikeTones: !(mixed && is('gives a mixed cell the tone of its first')),
    sameDrawingWhenSizesChange: hiddenShare && !is('draws the shares of the sizes that are not hidden')
      && !(whole !== null && is('keeps the empty rest of a whole beside a hidden size')),
    leftOutSaid,
    warned: warnedOfShares || warnedOfWords,
    startSide: first.direction === 'rtl' && !is('starts at the left in a right-to-left page') ? 'right' : 'left',
    stops: is('makes each cell a stop for the tab key') ? places.length : 0,
    pressable: is('makes a cell a button') && places.length ? 1 : 0,
    redraws: is('draws after each change') && set ? Object.keys({ ...set.attributes, ...set.properties }).length : 1,
  };
}
