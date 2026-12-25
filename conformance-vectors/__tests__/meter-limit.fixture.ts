/**
 * A model of the meter with a limit. It draws nothing. `build` works out, from the attributes of a step, the places
 * and colours that a right part, or a part with one named fault, would have. `observe` reads them as a driver would,
 * with the rounding rules of the harness contract. It proves no driver.
 */
import type { ConformanceVector } from '../schema.js';

/** The faulty samples, by the words of their line in the harness contract. */
export const samples = [
  'draws a second meter for the limit', 'reports the limit as the value', 'writes the sentence over the value text',
  'puts the sentence in the name', 'says the sentence twice', 'says another thing before the sentence',
  'gives the line a name of its own',
  'gives the pieces other names', 'writes no sentence', 'draws the line a tenth of the bar away',
  'draws the line as high as the bar', 'draws a pale line with no edge',
  'draws the line with a background that forced colours remove', 'colours the bar below the limit',
  'colours the bar above the limit', 'passes the limit to the native bar as low',
  'draws a limit outside the range at the nearest end', 'draws an unreadable limit at zero',
  'says nothing about an unreadable limit', 'reads an empty limit as zero', 'draws a line at zero with no limit',
  'says unreadable where there is no limit', 'draws a line without words', 'makes up words for the limit',
  'draws an empty bar with the line when there is no value', 'writes the sentence as markup', 'ignores said-beside',
  'hides the whole part', 'hides the bar piece and keeps the meter around it',
  'keeps the reading in words hidden from sight', 'hides its words about the value under said-beside',
  'hides the name where there is no bar', 'writes the note in place of the sentence',
  'puts the sentence before the words about the value',
] as const;
export type Sample = (typeof samples)[number];

/** Two right parts that are drawn differently: `shift` is the rounding of the line's place, in CSS pixels. */
export interface Drawing {
  readonly width: number;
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
    width: 300, shift: 0, past: 4, fill: '#8e949b', track: '#eef0f2', page: '#ffffff', line: '#15181c', edge: null,
  },
  'a light line with a dark edge, rounded to whole pixels': {
    width: 297.5, shift: 0.9, past: 1.6, fill: '#1b6e3c', track: '#e2e5ea', page: '#ffffff', line: '#ffffff', edge: '#000000',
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
  line: null | { place: number; past: number; colour: string | null; edge: string | null; named: boolean };
  drawing: Drawing;
}

function build(attributes: Record<string, string>, forced: boolean, drawing: Drawing, fault?: Sample): Built {
  const is = (sample: Sample) => fault === sample;
  const a = attributes;
  const max = a.max === undefined ? 1 : Number(a.max);
  const given = a.value === undefined || a.value === '' ? null : Number(a.value);
  const limitGiven = a.limit !== undefined && (a.limit !== '' || is('reads an empty limit as zero'));
  const limit = limitGiven ? Number(a.limit) : null;
  const unreadableLimit = limit !== null && !Number.isFinite(limit);
  const sentence = is('writes no sentence') ? '' : (a['limit-text'] ?? '');
  const markup = is('writes the sentence as markup') && sentence.startsWith('<');
  const written = markup ? '' : sentence;
  const hasBar = given !== null || is('draws an empty bar with the line when there is no value');
  const saidBeside = a['said-beside'] !== undefined;
  const hidden = saidBeside && hasBar && !is('ignores said-beside');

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
  if (unreadableLimit && !is('says nothing about an unreadable limit')) {
    words.push('limit cannot be read');
    piece('limit-note', 'limit cannot be read');
    missing = 'unreadable';
  }
  if (is('says unreadable where there is no limit') && (limit === null || !a['limit-text'])) missing = 'unreadable';

  let at: number | null = null;
  const worded = Boolean(sentence) || saidBeside || is('writes no sentence');
  if (hasBar && limit !== null && !unreadableLimit && (worded || is('draws a line without words'))) {
    if (limit >= 0 && limit <= max) at = limit / max;
    else if (is('draws a limit outside the range at the nearest end')) at = limit < 0 ? 0 : 1;
  }
  if (hasBar && unreadableLimit && is('draws an unreadable limit at zero')) at = 0;
  if (hasBar && limit === null && is('draws a line at zero with no limit')) at = 0;
  if (at !== null && is('draws the line a tenth of the bar away')) at += at > 0.5 ? -0.1 : 0.1;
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
    line = {
      place: at * drawing.width + drawing.shift,
      past: is('draws the line as high as the bar') ? 0 : drawing.past,
      colour,
      edge,
      named: is('gives the line a name of its own'),
    };
  }

  const below = given !== null && limit !== null && given < limit;
  const coloured = (is('colours the bar below the limit') && below) || (is('colours the bar above the limit') && limit !== null && !below);
  let valueText: string | null = a.valuetext ?? null;
  if (is('writes the sentence over the value text') && sentence) valueText = sentence;

  const name = is('puts the sentence in the name') ? `${a.label} ${sentence}` : a.label;
  // A part that ties the sentence to the meter as its description has it heard a second time.
  const description = hasBar && is('says the sentence twice') ? written : '';
  const roleHidden = (hidden && !is('hides the bar piece and keeps the meter around it')) || is('hides the whole part');
  const meterHeard = hasBar && !roleHidden;
  const heard = [
    ...Object.entries(pieces).filter(([, p]) => !p.hidden).map(([, p]) => p.words),
    ...(meterHeard ? [name, valueText ?? ''] : []),
    description,
    ...(hidden && is('keeps the reading in words hidden from sight') ? [a.valuetext ?? String(given)] : []),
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
    drawing: forced ? { ...drawing, fill: '#000000', track: '#ffffff', page: '#ffffff' } : drawing,
  };
}

/** The expected entries that stand in this order, up to the first that does not. */
const inOrder = (wanted: string[], there: string[]) => {
  const stop = wanted.findIndex((name, i) => !there.includes(name) || (i > 0 && there.indexOf(name) < there.indexOf(wanted[i - 1])));
  return stop < 0 ? wanted : wanted.slice(0, stop);
};

/** What a driver returns for each key of the case, read on the last part built. */
export function observe(vector: ConformanceVector, drawing: Drawing, fault?: Sample): Record<string, unknown> {
  const parts = vector.steps.map((step) => {
    const s = step as unknown as { attributes: Record<string, string>; forcedColors?: boolean };
    return build(s.attributes, Boolean(s.forcedColors), drawing, fault);
  });
  const part = parts[parts.length - 1];
  const expected = vector.expect as Record<string, unknown>;
  const list = (key: string) => (expected[key] as string[] | undefined) ?? [];
  const { line } = part;
  const d = part.drawing;

  const place = () => {
    if (!line || line.colour === null) return null;
    const want = expected.limitAt as number | null;
    const at = line.place / d.width;
    const near = want !== null && Math.abs(at - want) <= Math.max(1 / d.width, 0.01);
    return near ? want : Math.round(at * 1000) / 1000;
  };
  // The line or its edge must stand out against each colour that it can be next to.
  const seen = () => Boolean(line && line.colour !== null) && [d.fill, d.track, d.page]
    .every((next) => [line!.colour, line!.edge].some((c) => c !== null && contrast(c, next) >= 3));

  return {
    meters: part.meters,
    valueNow: part.valueNow,
    valueText: part.valueText,
    limitAt: place(),
    limitPast: Boolean(line && line.past >= 1.5),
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
