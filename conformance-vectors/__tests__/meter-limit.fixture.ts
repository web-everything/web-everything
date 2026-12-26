/**
 * A model of the meter with a limit. It draws nothing. `build` works out, from the attributes of a step, the places
 * and colours that a right part, or a part with one named fault, would have. `observe` reads them as a driver would,
 * with the rounding rules of the harness contract. It proves no driver.
 */
import type { ConformanceVector } from '../schema.js';

/** A browser's measures are not exact, so a length is rounded before it meets a limit. */
const toHundredth = (pixels: number) => Math.round(pixels * 100) / 100;

/** The faulty samples, by the words of their line in the harness contract. */
export const samples = [
  'draws a second meter for the limit', 'reports the limit as the value', 'writes the sentence over the value text',
  'puts the sentence in the name', 'says the sentence twice', 'says another thing before the sentence',
  'gives the line a name of its own',
  'gives the pieces other names', 'writes no sentence', 'draws the line 2 pixels off, outwards at 0 and at max',
  'draws the line 1.5 pixels past the bar', 'draws the line past the top of the bar only', 'draws a pale line with no edge',
  'draws the line with a background that forced colours remove', 'colours the bar below the limit',
  'colours the bar above the limit', 'passes the limit to the native bar as low',
  'draws a limit outside the range at the nearest end', 'draws an unreadable limit at zero',
  'says nothing about an unreadable limit', 'reads an empty limit as zero', 'draws a line at zero with no limit',
  'says unreadable where there is no limit', 'draws a line without words', 'makes up words for the limit',
  'draws an empty bar with the line when there is no value', 'writes the sentence as markup', 'ignores said-beside',
  'hides the whole part', 'hides the bar piece and keeps the meter around it',
  'keeps the reading in words hidden from sight', 'hides its words about the value under said-beside',
  'hides the name where there is no bar', 'writes the note in place of the sentence',
  'puts the sentence before the words about the value', 'keeps a second copy of the reading in hidden words',
  'draws a second line', 'leaves the note empty', 'reads a number from the start of the text',
  'draws an infinite limit at the end of the bar', 'draws a bar when max cannot be read',
  'takes a max of 100 when none is given', 'hides the words it was pointed at', 'hides the bar without looking',
  'does not look again', 'does not look whether the words are empty',
  'does not look whether the words are hidden from assistive technology', 'looks at the element and not around it',
  'does not look whether the words are seen', 'keeps the bar but drops its name',
  'does not look whether the words are displayed', 'takes an element that holds the part',
  'watches only the element for changes', 'keeps the line after the words are gone',
  'hides the note under said-beside', 'says nothing about an unreadable limit where there is no bar',
  'drops the line although the sentence is there', 'calls a limit below 0 unreadable',
  'takes an element with another id',
  'names a group around the meter with the sentence',
] as const;
export type Sample = (typeof samples)[number];

/** Two right parts that are drawn differently: `shift` is the rounding of the line's place, in CSS pixels. */
export interface Drawing {
  readonly shift: number;
  readonly past: number;
  readonly fill: string;
  readonly track: string;
  readonly page: string;
  readonly line: string;
  readonly edge: string | null;
}
export const drawings: Record<string, Drawing> = {
  'a two pixel line in the text colour': {
    shift: 0, past: 4, fill: '#8e949b', track: '#eef0f2', page: '#ffffff', line: '#15181c', edge: null,
  },
  'a light line with a dark edge, rounded to whole pixels': {
    shift: 0.5, past: 2, fill: '#1b6e3c', track: '#e2e5ea', page: '#ffffff', line: '#ffffff', edge: '#000000',
  },
};

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
};

interface Built {
  words: string;
  name: string;
  description: string;
  /** What stands after the meter in reading order. */
  after: string[];
  valueText: string | null;
  valueNow: number | null;
  meters: number;
  metersHeard: number;
  /** Everything that assistive technology gets from the part: text, names, value text and description. */
  heard: string[];
  pieces: Record<string, { words: string; hidden: boolean }>;
  elements: string[];
  missing: string | null;
  zones: boolean;
  fillColour: string;
  line: null | { place: number; above: number; below: number; colour: string | null; edge: string | null; named: boolean };
  lines: number;
  drawing: Drawing;
}

/** An element of the page: the one that `said-beside` names, when it is there. */
interface PageElement {
  id: string;
  text: string;
  attributes: Record<string, string>;
  within: Record<string, string>;
  around: boolean;
}

function build(
  attributes: Record<string, string>, forced: boolean, drawing: Drawing, named: PageElement | undefined, fault?: Sample,
): Built {
  const is = (sample: Sample) => fault === sample;
  const a = attributes;
  const readMax = a.max === undefined ? (is('takes a max of 100 when none is given') ? 100 : 1) : Number(a.max);
  const badMax = !(Number.isFinite(readMax) && readMax > 0);
  const max = badMax ? 1 : readMax;
  const given = a.value === undefined || a.value === '' ? null : Number(a.value);
  const limitGiven = a.limit !== undefined && (a.limit.trim() !== '' || is('reads an empty limit as zero'));
  const limit = !limitGiven ? null
    : (is('reads a number from the start of the text') ? parseFloat(a.limit) : Number(a.limit));
  const unreadableLimit = limit !== null && !Number.isFinite(limit);
  const sentence = is('writes no sentence') ? '' : (a['limit-text'] ?? '').trim();
  const markup = is('writes the sentence as markup') && sentence.startsWith('<');
  const written = markup ? '' : sentence;
  const hasBar = (given !== null || is('draws an empty bar with the line when there is no value'))
    && (!badMax || is('draws a bar when max cannot be read'));
  const saidBeside = a['said-beside'] !== undefined;
  // Whether the words that `said-beside` points at are there for every reader.
  const atHidden = (of: Record<string, string> = {}) => of['aria-hidden'] === 'true';
  const off = (of: Record<string, string> = {}) => 'hidden' in of || /display:none/.test(of.style ?? '');
  const anyShown = is('does not look whether the words are displayed');
  const anyHeard = is('does not look whether the words are hidden from assistive technology');
  const onlyItself = is('looks at the element and not around it');
  const there = is('hides the bar without looking') ? saidBeside : saidBeside && named !== undefined
    && (named.id === a['said-beside'] || is('takes an element with another id'))
    &&(named.text.trim() !== '' || is('does not look whether the words are empty'))
    && (!named.around || is('takes an element that holds the part'))
    && (!atHidden(named.attributes) || anyHeard)
    && (!atHidden(named.within) || onlyItself || anyHeard)
    && (!off(named.attributes) || anyShown)
    && (!off(named.within) || onlyItself || anyShown)
    && (!/clip-path/.test(named.attributes.style ?? '') || is('does not look whether the words are seen'));
  const hidden = there && hasBar && !is('ignores said-beside');

  const words: string[] = [];
  const pieces: Built['pieces'] = {};
  const piece = (name: string, text: string, isHidden = false) => {
    const given = is('gives the pieces other names') && name.startsWith('limit') ? `x-${name}` : name;
    pieces[given] = { words: text, hidden: isHidden || is('hides the whole part') };
  };
  const nameHidden = a['label-hidden'] !== undefined;
  if (!nameHidden) words.push(a.label);
  piece('name', a.label, nameHidden && (hidden || (saidBeside && is('hides the name where there is no bar'))));

  let missing: string | null = null;
  const sentenceFirst = written && is('puts the sentence before the words about the value');
  if (sentenceFirst) piece('limit-text', written);
  const valueWords = given === null ? 'no value' : (given > max || given < 0 ? `${given} of ${max}` : '');
  if (valueWords) {
    words.push(valueWords);
    piece('value', valueWords, saidBeside && is('hides its words about the value under said-beside'));
    if (given === null && !is('draws an empty bar with the line when there is no value')) missing = 'none';
  }
  if (hasBar) piece('bar', '', hidden);
  const replaced = unreadableLimit && is('writes the note in place of the sentence');
  if (written && !replaced) {
    words.push(written);
    if (!sentenceFirst) piece('limit-text', written);
  }
  if (unreadableLimit && !is('says nothing about an unreadable limit')
    && !(!hasBar && is('says nothing about an unreadable limit where there is no bar'))) {
    words.push('limit cannot be read');
    piece('limit-note', is('leaves the note empty') ? '' : 'limit cannot be read',
      saidBeside && is('hides the note under said-beside'));
    missing = 'unreadable';
  }
  if (limit !== null && limit < 0 && is('calls a limit below 0 unreadable')) missing = 'unreadable';
  if (is('says unreadable where there is no limit')&& (limit === null || !a['limit-text'])) missing = 'unreadable';

  let at: number | null = null;
  const worded = Boolean(sentence) || there || is('writes no sentence')
    || (saidBeside && is('keeps the line after the words are gone'));
  const dropped = saidBeside && !there && Boolean(sentence) && is('drops the line although the sentence is there');
  if (hasBar && limit !== null && !unreadableLimit && !dropped && (worded || is('draws a line without words'))) {
    if (limit >= 0 && limit <= max) at = limit / max;
    else if (is('draws a limit outside the range at the nearest end')) at = limit < 0 ? 0 : 1;
  }
  if (hasBar && unreadableLimit && is('draws an unreadable limit at zero')) at = 0;
  if (hasBar && limit === Infinity && is('draws an infinite limit at the end of the bar')) {
    at = 1;
    missing = null;
  }
  if (hasBar && limit === null && is('draws a line at zero with no limit')) at = 0;
  if (hasBar && badMax && is('draws a bar when max cannot be read')) at = 0;
  if (at !== null) piece('limit', '');
  if (is('makes up words for the limit') && limit !== null && !a['limit-text']) words.push(`Limit ${limit}`);

  let line: Built['line'] = null;
  if (at !== null) {
    let colour: string | null = drawing.line;
    let edge = drawing.edge;
    if (is('draws a pale line with no edge')) [colour, edge] = ['#c8ccd2', null];
    // In forced colours a right line takes the system's text colour, with an edge in the page colour: the fill may be
    // the text colour too.
    if (forced) [colour, edge] = is('draws the line with a background that forced colours remove') ? [null, null] : ['#000000', '#ffffff'];
    const past = is('draws the line 1.5 pixels past the bar') ? 1.5 : drawing.past;
    // Outwards at the ends: a line there may stand inwards by half its width.
    const outwards = at === 0 ? -2 : (at === 1 ? 2 : (at > 0.5 ? -2 : 2));
    line = {
      // `place` is in CSS pixels on the bar, whose width the step names.
      place: at * 300 + drawing.shift + (is('draws the line 2 pixels off, outwards at 0 and at max') ? outwards : 0),
      above: past,
      below: is('draws the line past the top of the bar only') ? 0 : past,
      colour,
      edge,
      named: is('gives the line a name of its own'),
    };
  }

  const below = given !== null && limit !== null && given < limit;
  const coloured = (is('colours the bar below the limit') && below) || (is('colours the bar above the limit') && limit !== null && !below);
  let valueText: string | null = a.valuetext ?? null;
  if (is('writes the sentence over the value text') && sentence) valueText = sentence;

  let name = is('puts the sentence in the name') ? `${a.label} ${sentence}` : a.label;
  if (saidBeside && !there && is('keeps the bar but drops its name')) name = '';
  // A part that ties the sentence to the meter as its description has it heard a second time.
  const description = hasBar && is('says the sentence twice') ? written : '';
  const roleHidden = (hidden && !is('hides the bar piece and keeps the meter around it')) || is('hides the whole part');
  const meterHeard = hasBar && !roleHidden;
  const heard = [
    ...Object.entries(pieces).filter(([, p]) => !p.hidden).map(([, p]) => p.words),
    ...(meterHeard ? [name, valueText ?? ''] : []),
    description,
    ...(hidden && is('keeps the reading in words hidden from sight') ? [a.valuetext ?? String(given)] : []),
    ...(hasBar && is('keeps a second copy of the reading in hidden words') ? [a.valuetext ?? String(given)] : []),
    // The model has no groups: it only adds the words once more. That a group's name is read shows in a browser.
    ...(hasBar && is('names a group around the meter with the sentence') ? [written] : []),
  ];

  return {
    words: words.join(' '),
    name,
    description,
    heard,
    metersHeard: (meterHeard ? 1 : 0) + (is('draws a second meter for the limit') ? 1 : 0),
    after: [...(is('says another thing before the sentence') ? ['Policy'] : []), ...(written ? [written] : [])],
    valueText,
    valueNow: given === null ? null : (is('reports the limit as the value') && limit !== null ? limit : given),
    meters: (hasBar ? 1 : 0) + (is('draws a second meter for the limit') ? 1 : 0),
    pieces,
    elements: markup ? ['img'] : [],
    missing,
    zones: is('passes the limit to the native bar as low') && limit !== null,
    fillColour: coloured ? '#b42318' : drawing.fill,
    line,
    lines: (line ? 1 : 0) + (line && is('draws a second line') ? 1 : 0),
    drawing: forced ? { ...drawing, fill: '#000000', track: '#ffffff', page: '#ffffff' } : drawing,
  };
}

/** The expected entries that stand in this order, up to the first that does not. */
const inOrder = (wanted: string[], there: string[]) => {
  const stop = wanted.findIndex((name, i) => !there.includes(name) || (i > 0 && there.indexOf(name) < there.indexOf(wanted[i - 1])));
  return stop < 0 ? wanted : wanted.slice(0, stop);
};

/** Every limit that the contract sets on a measure of the line, as the model grades it. */
export const limits = {
  /** `limitAt`: a place is returned as the expected one within 1 CSS pixel of it, on the drawn bar. */
  lineAsDue: (place: number, due: number) => toHundredth(Math.abs(place - due)) <= 1,
  /** `limitPast`: its quarter pixel under 2 is already the room for the measurement, so nothing is rounded. */
  lineReaches: (past: number) => past >= 1.75,
  /** `limitContrast`: a ratio of 3 to 1 or more. It is worked out from colours, not measured, so it is not rounded. */
  contrastEnough: (ratio: number) => ratio >= 3,
};

/** What a driver returns for each key of the case, read on the last part built. */
export function observe(vector: ConformanceVector, drawing: Drawing, fault?: Sample): Record<string, unknown> {
  // The page's element as the steps leave it, and as it was when each part was built.
  let named: PageElement | undefined;
  const renders: { s: { attributes: Record<string, string>; forcedColors?: boolean }; then?: PageElement }[] = [];
  for (const step of vector.steps) {
    const s = step as unknown as {
      attributes: Record<string, string>; forcedColors?: boolean;
      id?: string; text?: string; within?: Record<string, string>; around?: boolean; remove?: boolean;
    };
    if (step.do === 'render') renders.push({ s, then: named });
    else if (step.do === 'page') {
      named = { id: s.id ?? '', text: s.text ?? '',attributes: s.attributes ?? {}, within: s.within ?? {}, around: Boolean(s.around) };
    } else if (s.remove) named = undefined;
    else if (named) {
      const within = fault === 'watches only the element for changes' ? named.within : { ...named.within, ...s.within };
      named = { ...named, within, text: s.text ?? named.text, attributes: { ...named.attributes, ...s.attributes } };
    }
  }
  const parts = renders.map(({ s, then }) =>
    build(s.attributes, Boolean(s.forcedColors), drawing, fault === 'does not look again' ? then : named, fault));
  const part = parts[parts.length - 1];
  const expected = vector.expect as Record<string, unknown>;
  const list = (key: string) => (expected[key] as string[] | undefined) ?? [];
  const { line } = part;
  const d = part.drawing;

  const place = () => {
    if (!line || line.colour === null) return null;
    const want = expected.limitAt as number | null;
    const near = want !== null && limits.lineAsDue(line.place, want * 300);
    return near ? want : Math.round((line.place / 300) * 1000) / 1000;
  };
  // The line or its edge must stand out against each colour that it can be next to.
  const seen = () => Boolean(line && line.colour !== null) && [d.fill, d.track, d.page]
    .every((next) => [line!.colour, line!.edge].some((c) => c !== null && limits.contrastEnough(contrast(c, next))));

  return {
    meters: part.meters,
    valueNow: part.valueNow,
    valueText: part.valueText,
    limitAt: place(),
    limitPast: Boolean(line && limits.lineReaches(Math.min(line.above, line.below))),
    limitLines: part.lines,
    name: part.name,
    wordsHeard: named !== undefined && named.attributes['aria-hidden'] !== 'true' && fault !== 'hides the words it was pointed at',
    limitContrast: seen(),
    limitSilent: Boolean(line && !line.named),
    sameFill: part.fillColour === parts[0].fillColour,
    noNativeZones: !part.zones,
    text: list('text').filter((t) => part.words.includes(t)),
    noText: list('noText').filter((t) => !part.words.includes(t)),
    nameLacks: list('nameLacks').filter((t) => !part.name.includes(t)),
    valueTextLacks: list('valueTextLacks').filter((t) => !(part.valueText ?? '').includes(t)),
    saidOnce: list('saidOnce').filter((t) => part.heard.join(' | ').split(t).length === 2),
    notSaid: list('notSaid').filter((t) => !part.heard.join(' | ').includes(t)),
    metersHeard: part.metersHeard,
    piecesInOrder: inOrder(list('piecesInOrder'), Object.keys(part.pieces)),
    nextAfterMeter: list('nextAfterMeter').filter((t) => (part.after[0] ?? '').includes(t)),
    pieces: list('pieces').filter((p) => p in part.pieces),
    pieceWords: list('pieceWords').filter((p) => Boolean(part.pieces[p]?.words)),
    hiddenFromAt: list('hiddenFromAt').filter((p) => part.pieces[p]?.hidden),
    exposedToAt: list('exposedToAt').filter((p) => p in part.pieces && !part.pieces[p].hidden),
    noElement: list('noElement').filter((e) => !part.elements.includes(e)),
    missing: part.missing,
    noRole: part.meters ? null : 'meter',
  };
}
