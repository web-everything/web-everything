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
  'takes an unreadable value as zero', 'measures the line from the left in a right-to-left page',
  'draws the bar left to right under a line placed from the right',
] as const;
/** The faulty samples for the filled part of a bar (PG-7). Every fault works in every case, those of the limit too. */
export const fillSamples = [
  'draws a small share to scale', 'gives a small share one pixel', 'draws an almost full bar to scale',
  'leaves one pixel at an almost full bar', 'rounds the fill to whole pixels', 'widens a value of 0',
  'leaves a gap at max', 'keeps both ends when the bar is too narrow for both',
  'draws nothing on a bar too narrow for both', 'starts the fill at the left in a right-to-left page',
  'starts the fill at the right in a left-to-right page', 'reports the widened value',
  'writes the widened value in the words', 'keeps the rule for the meter alone', 'keeps the rule for progress alone',
  'fills the whole bar at a small value or 0', 'draws no fill at all',
  'fills the whole bar at 0 on a dark page', 'leaves the track in the colour of the fill on a dark page',
  'draws the track of a dark page almost as light as the fill',
] as const;
export type Sample = (typeof samples)[number] | (typeof fillSamples)[number];

/** Two right parts that are drawn differently: `shift` is the rounding of the line's place, in CSS pixels. */
export interface Drawing {
  /** The least that this part fills or leaves empty, in CSS pixels, at a share that is not 0 or the whole. */
  readonly least: number;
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
    least: 2, shift: 0, past: 4, fill: '#8e949b', track: '#eef0f2', page: '#ffffff', line: '#15181c', edge: null,
  },
  'a light line with a dark edge, rounded to whole pixels': {
    least: 3, shift: 0.5, past: 2, fill: '#1b6e3c', track: '#e2e5ea', page: '#ffffff', line: '#ffffff', edge: '#000000',
  },
};

const luminance = (hex: string) => {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [low = 0, high = 0] = [luminance(a), luminance(b)].sort((x, y) => x - y);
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

/** A piece of the text of the page's element, in an element of its own. */
export interface Run { text: string; attributes?: Record<string, string> }

/** The element of the page that `said-beside` names, when it is there, with the state of what is around it. */
export interface PageElement {
  id: string;
  runs: Run[];
  attributes: Record<string, string>;
  within: Record<string, string>;
  around: boolean;
  inside: boolean;
  /** Whether the element stands in the same dialog as the part. */
  inDialog: boolean;
  fold?: boolean;
  tabs?: boolean;
  checkbox?: boolean;
  checked: boolean;
  tab: number;
  styled: boolean;
  /** How see-through a transition left it, and the transition that runs. */
  opacity?: number;
  fading?: { to: number; left: number };
}

export interface PageStep {
  do: string; id?: string; text?: string; runs?: Run[]; attributes?: Record<string, string>;
  within?: Record<string, string>; around?: boolean; inside?: boolean; remove?: boolean;
  box?: { kind?: string; open?: boolean; checked?: boolean }; dialog?: boolean | string; as?: string;
  number?: number; to?: string; seconds?: number;
}

/**
 * The page as one reader of it keeps it, step by step. With no fault it is the page as it is. With a fault it is what
 * that part has seen of the page, and what it takes to be lost.
 */
export function pageView(is: (sample: string) => boolean) {
  let words: PageElement | undefined;
  let dialog = 'none';
  let built = false;
  const onlyElement = () => is('watches only the element for changes');

  const apply = (s: PageStep) => {
    if (s.do === 'render') {
      built = true;
      dialog = typeof s.dialog === 'string' ? s.dialog : 'none';
      return;
    }
    if (built && is('does not look again')) return;
    if (s.do === 'page') {
      words = {
        id: s.id ?? '', runs: s.runs ?? [{ text: s.text ?? '' }], attributes: s.attributes ?? {}, within: s.within ?? {},
        around: Boolean(s.around), inside: Boolean(s.inside), inDialog: s.dialog === true,
        fold: s.box?.kind === 'fold' ? Boolean(s.box.open) : undefined, tabs: s.box?.kind === 'tabs',
        checkbox: s.box?.kind === 'checkbox', checked: Boolean(s.box?.checked), tab: 1, styled: false,
      };
    } else if (s.do === 'dialog') {
      if (!onlyElement() && !is('does not look again when a dialog changes')) dialog = s.as ?? 'none';
    } else if (s.do === 'wait') {
      if (words?.fading) {
        words.fading.left -= s.seconds ?? 0;
        if (words.fading.left <= 0) words = { ...words, opacity: words.fading.to, fading: undefined };
      }
    } else if (!words) return;
    else if (s.do === 'change' && s.remove) words = undefined;
    else if (s.do === 'change') {
      if (s.box) {
        if (!onlyElement()) words = { ...words, fold: Boolean(s.box.open) };
        return;
      }
      const within = onlyElement() ? words.within : { ...words.within, ...s.within };
      words = {
        ...words, within, attributes: { ...words.attributes, ...s.attributes },
        runs: s.text === undefined ? words.runs : [{ text: s.text }],
      };
    } else if (s.do === 'tab') {
      if (!onlyElement() && !is('misses another tab in a shadow root')) words = { ...words, tab: s.number ?? 1 };
    } else if (s.do === 'press') {
      if (!onlyElement() && !is('misses a box that is checked')) words = { ...words, checked: !words.checked };
    } else if (s.do === 'style') {
      if (!onlyElement() && !is('misses a style sheet added later')) words = { ...words, styled: true };
    } else if (s.do === 'fade') {
      const to = s.to === 'out' ? 0 : 1;
      if (is('takes a fading element as gone at once')) words = { ...words, opacity: to };
      // A part that looks when the change is made sees the start of the fade, and nothing of its end.
      else if (!is('does not look at the end of a transition')) {
        words = { ...words, opacity: 0.5, fading: { to, left: s.seconds ?? 0 } };
      }
    }
  };

  /** Whether a node of the page is lost to sight, and to assistive technology. */
  const node = (attributes: Record<string, string>) => {
    const style = (attributes.style ?? '').replace(/\s/g, '');
    const has = (name: string) => style.split(';').includes(name);
    const atHidden = attributes['aria-hidden'] === 'true' && !is('does not look whether the words are hidden from assistive technology');
    const off = (('hidden' in attributes && attributes.hidden !== 'until-found') || has('display:none'))
      && !is('does not look whether the words are displayed');
    const found = attributes.hidden === 'until-found' && !is('takes words that are hidden until found');
    const content = (has('content-visibility:hidden') && !is('does not look at content-visibility'))
      || (has('content-visibility:auto') && is('takes content-visibility auto as hidden'));
    const invisible = has('visibility:hidden') && !is('does not look whether a piece is visible');
    const clipped = style.includes('clip-path') && !is('does not look whether the words are seen');
    const faded = has('opacity:0') && !is('does not look whether the words are seen') && !is('does not look whether the words are faded out');
    const all = off || found || content || invisible;
    return { sight: all || clipped || faded, at: all || atHidden };
  };

  /** What takes the whole element, whatever its text. */
  const around = (of: PageElement) => {
    const own = { ...of.attributes };
    // A transition says how see-through the element is now, over what its style said.
    if (of.opacity !== undefined) own.style = (own.style ?? '').replace('opacity:0', '');
    const element = node(own);
    const wrapper = is('looks at the element and not around it') ? { sight: false, at: false } : node(of.within);
    const closed = of.fold === false && !is('does not look into a closed fold') && !is('looks at the element and not around it');
    const offScreen = of.tab !== 1 || ((of.checked || of.styled) && !is('does not look whether the words are displayed'));
    const faded = of.opacity === 0 && !is('does not look whether the words are seen') && !is('does not look whether the words are faded out');
    const modal = (dialog === 'modal' || (dialog === 'open' && is('takes any open dialog as modal')))
      && (!of.inDialog || is('takes the words in its own dialog as behind it')) && !is('does not look behind a modal dialog');
    const all = element.sight && element.at;
    return {
      sight: element.sight || wrapper.sight || closed || offScreen || faded || all,
      at: element.at || wrapper.at || closed || offScreen || modal,
    };
  };

  /** Each run that counts, with whom it is lost to. */
  const losses = (of: PageElement) => {
    const whole = of.runs.map((run) => run.text).join('');
    const counted = of.runs.filter((run) => {
      if (is('needs the signs too')) return run.text.trim() !== '';
      if (is('takes only what has a letter as words')) return /\p{L}/u.test(run.text);
      if (is('takes only what has a digit as words')) return /\p{N}/u.test(run.text);
      return /[\p{L}\p{N}]/u.test(run.text);
    });
    const outer = around(of);
    const inner = counted.map((run) => {
      const own = is('looks at the words as a whole and not at what is in them') ? { sight: false, at: false } : node(run.attributes ?? {});
      return { sight: outer.sight || own.sight, at: outer.at || own.at };
    });
    return { whole, inner: inner.length ? inner : [outer] };
  };

  return {
    apply,
    get words() { return words; },
    /** Whether the words are there for every reader. */
    there(asked: string): boolean {
      if (is('hides the bar without looking') || is('hides the picture without looking')) return true;
      if (is('forces the words it was pointed at to be shown')) return words !== undefined && words.id === asked;
      if (!words) return false;
      const { whole, inner } = losses(words);
      return (words.id === asked || is('takes an element with another id'))
        && (whole.trim() !== '' || is('does not look whether the words are empty'))
        && (!words.around || is('takes an element that holds the part'))
        && (!words.inside || is('takes an element inside the part'))
        && inner.every((one) => (is('takes either reader for both') ? !(one.sight && one.at) : !one.sight && !one.at));
    },
    /** Whom all of the words reach. */
    reach(): 'both' | 'seen' | 'heard' | 'neither' {
      if (!words) return 'neither';
      const { inner } = losses(words);
      const seen = inner.every((one) => !one.sight);
      const heard = inner.every((one) => !one.at);
      return seen && heard ? 'both' : seen ? 'seen' : heard ? 'heard' : 'neither';
    },
  };
}

function build(
  attributes: Record<string, string>, forced: boolean, drawing: Drawing, found: boolean, rtl: boolean, fault?: Sample,
): Built {
  const is = (sample: Sample) => fault === sample;
  const a = attributes;
  const readMax = a.max === undefined ? (is('takes a max of 100 when none is given') ? 100 : 1) : Number(a.max);
  const badMax = !(Number.isFinite(readMax) && readMax > 0);
  const max = badMax ? 1 : readMax;
  const missingValue = a.value === undefined || a.value === '';
  const badValue = !missingValue && !Number.isFinite(Number(a.value));
  const asZero = badValue && is('takes an unreadable value as zero');
  /** A value that cannot be read, or a max: there is no bar, and it goes before a missing value. */
  const unreadable = (badValue && !asZero) || badMax;
  const given = asZero ? 0 : (missingValue || badValue ? null : Number(a.value));
  const limitGiven = a.limit !== undefined && (a.limit.trim() !== '' || is('reads an empty limit as zero'));
  const limit = !limitGiven ? null
    : (is('reads a number from the start of the text') ? parseFloat(a.limit ?? '') : Number(a.limit));
  const unreadableLimit = limit !== null && !Number.isFinite(limit);
  const sentence = is('writes no sentence') ? '' : (a['limit-text'] ?? '').trim();
  const markup = is('writes the sentence as markup') && sentence.startsWith('<');
  const written = markup ? '' : sentence;
  const hasBar = (given !== null || (missingValue && is('draws an empty bar with the line when there is no value')))
    && !(badValue && !asZero)
    && (!badMax || is('draws a bar when max cannot be read'));
  const saidBeside = a['said-beside'] !== undefined;
  const there = saidBeside && found;
  const hidden = there && hasBar && !is('ignores said-beside');

  const words: string[] = [];
  const pieces: Built['pieces'] = {};
  const piece = (name: string, text: string, isHidden = false) => {
    const given = is('gives the pieces other names') && name.startsWith('limit') ? `x-${name}` : name;
    pieces[given] = { words: text, hidden: isHidden || is('hides the whole part') };
  };
  const nameHidden = a['label-hidden'] !== undefined;
  const label = a.label ?? '';
  if (!nameHidden) words.push(label);
  piece('name', label, nameHidden && (hidden || (saidBeside && is('hides the name where there is no bar'))));

  let missing: string | null = null;
  const sentenceFirst = written && is('puts the sentence before the words about the value');
  if (sentenceFirst) piece('limit-text', written);
  const outside = given !== null && (given > max || given < 0) ? `${given} of ${max}` : '';
  const valueWords = unreadable ? 'value cannot be read' : (given === null ? 'no value' : outside);
  if (valueWords) {
    words.push(valueWords);
    piece('value', valueWords, saidBeside && is('hides its words about the value under said-beside'));
    if (unreadable) missing = 'unreadable';
    else if (given === null && !is('draws an empty bar with the line when there is no value')) missing = 'none';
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
      place: (rtl && (is('measures the line from the left in a right-to-left page')
        || is('draws the bar left to right under a line placed from the right')) ? 1 - at : at) * 300 + drawing.shift + (is('draws the line 2 pixels off, outwards at 0 and at max') ? outwards : 0),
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

  // A name has no blank at its ends, so where there is no sentence it is the label alone.
  let name = is('puts the sentence in the name') ? `${label} ${sentence}`.trim() : label;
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

/**
 * The filled part of the bar (PG-7): its length, the side where it starts, and what is said of the value. Lengths are
 * CSS pixels of a bar `width` wide.
 */
function fill(
  attributes: Record<string, string>, width: number, rtl: boolean, part: string, drawing: Drawing, dark: boolean, fault?: Sample,
) {
  const is = (sample: Sample) => fault === sample;
  const max = attributes.max === undefined ? 1 : Number(attributes.max);
  const given = Number(attributes.value);
  const value = Math.min(Math.max(given, 0), max);
  const raw = (value / max) * width;
  const ruled = !(is('keeps the rule for the meter alone') && part !== 'meter')
    && !(is('keeps the rule for progress alone') && part !== 'progress');
  /** The length that the part fills of a bar `width` wide at `value`. */
  const lengthOf = (value: number, width: number) => {
    const raw = (value / max) * width;
    const narrow = width < 2 * drawing.least;
    let length = raw;
    if (ruled) {
      const room = is('leaves one pixel at an almost full bar') ? 1 : drawing.least;
      const least = is('gives a small share one pixel') ? 1 : drawing.least;
      const upper = () => {
        if (value < max && !is('draws an almost full bar to scale')) length = Math.min(length, width - room);
      };
      const lower = () => {
        if (value > 0 && !is('draws a small share to scale')) length = Math.max(length, least);
      };
      // The lower end goes last, so that it wins where the bar is too narrow for both.
      upper();
      lower();
      if (narrow && is('keeps both ends when the bar is too narrow for both')) upper();
    }
    if (is('rounds the fill to whole pixels')) length = Math.round(raw);
    if (value === 0 && is('widens a value of 0')) length = drawing.least;
    if (value === max && is('leaves a gap at max')) length = width - drawing.least;
    if (narrow && is('draws nothing on a bar too narrow for both')) length = 0;
    if (raw < drawing.least && is('fills the whole bar at a small value or 0')) length = width;
    if (is('draws no fill at all')) length = 0;
    length = Math.min(Math.max(length, 0), width);
    if (dark && value === 0 && is('fills the whole bar at 0 on a dark page')) length = width;
    return length;
  };
  const length = lengthOf(value, width);

  // The colours along the middle of a bar with no colours of the page: what is filled, and what is empty.
  const onFill = dark ? '#e2e5ea' : drawing.fill;
  let onTrack = dark ? '#2b2f36' : drawing.track;
  if (dark && is('leaves the track in the colour of the fill on a dark page')) onTrack = onFill;
  if (dark && is('draws the track of a dark page almost as light as the fill')) onTrack = '#b9bcc2';
  const alike = onTrack === onFill;
  /** A quarter pixel is the room for a measurement, as for `limitPast`. */
  const size = (pixels: number) => (pixels <= 0.25 ? 'none' : pixels >= 1.75 ? 'seen' : 'thin');
  // A driver takes both colours from the bar at half of max. Where that shows one colour, it has no colour for the
  // filled part, whether the part draws no fill or draws it in the colour of the empty part.
  const half = lengthOf(max / 2, 300);
  const oneColour = alike || size(half) === 'none' || size(300 - half) === 'none';
  const filled = oneColour ? null : size(length);
  const unfilled = size(oneColour ? width : width - length);
  const widened = Math.abs(length - raw) > 0.01 ? (length / width) * max : given;
  let side = rtl ? 'right' : 'left';
  if (rtl && is('starts the fill at the left in a right-to-left page')) side = 'left';
  if (!rtl && is('starts the fill at the right in a left-to-right page')) side = 'right';
  return {
    oneColour,
    filled,
    unfilled,
    // A side is read from the edge between the two colours; with no edge there is none.
    fillSide: filled === null || filled === 'none' || unfilled === 'none' ? null : side,
    widened: is('reports the widened value') ? widened : null,
    words: is('writes the widened value in the words') && widened !== given ? `${widened}% used` : null,
    colourAtMiddle: length >= width / 2 ? onFill : onTrack,
  };
}

/** The expected entries that stand in this order, up to the first that does not. */
const inOrder = (wanted: string[], there: string[]) => {
  const stop = wanted.findIndex((name, i) => !there.includes(name) || (i > 0 && there.indexOf(name) < there.indexOf(wanted[i - 1] ?? '')));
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
  const is = (sample: string) => fault === sample;
  const truth = pageView(() => false);
  const view = pageView(is);
  const renders: { s: { attributes: Record<string, string>; forcedColors?: boolean; barWidth?: number; direction?: string; scheme?: string } }[] = [];
  const reads: Record<string, unknown>[] = [];
  let spoke = false;
  const last_ = () => renders[renders.length - 1]!.s;
  const reach = () => (is('hides the words it was pointed at') ? (truth.reach() === 'both' || truth.reach() === 'seen' ? 'seen' : 'neither')
    : is('forces the words it was pointed at to be shown') && truth.words ? 'both' : truth.reach());
  /** Whether the part takes the words to be there, as it stands now. */
  const found = () => view.there(last_().attributes['said-beside'] ?? '') && !(spoke && is('never goes silent again'));
  const make = (s: (typeof renders)[number]['s'], there: boolean) =>
    build(s.attributes, Boolean(s.forcedColors), drawing, there, s.direction === 'rtl', fault);
  for (const step of vector.steps) {
    const s = step as unknown as PageStep & (typeof renders)[number]['s'] & { of?: string[] };
    truth.apply(s);
    view.apply(s);
    if (step.do === 'render') renders.push({ s });
    if (!renders.length) continue;
    if (step.do === 'read') {
      const { metersHeard, name } = make(last_(), found());
      const now: Record<string, unknown> = { metersHeard, name, reach: reach() };
      reads.push(Object.fromEntries(s.of!.map((key) => [key, now[key]])));
    }
    if (!found()) spoke = true;
  }
  const there = found();
  const parts = renders.map(({ s }) => make(s, there));
  const part = parts[parts.length - 1]!;
  const expected = vector.expect as Record<string, unknown>;
  const list = (key: string) => (expected[key] as string[] | undefined) ?? [];
  const { line } = part;
  const d = part.drawing;
  const last = renders[renders.length - 1]!.s;
  const kind = vector.contract.endsWith('/progress') ? 'progress' : 'meter';
  const dark = last.scheme === 'dark';
  const draw = (attributes: Record<string, string>) =>
    fill(attributes, last.barWidth ?? 300, last.direction === 'rtl', kind, drawing, dark, fault);
  const bar = draw(last.attributes);
  const emptyColour = draw({ ...last.attributes, value: '0' }).colourAtMiddle;
  const fullColour = draw({ ...last.attributes, value: last.attributes.max ?? '1' }).colourAtMiddle;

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
    valueNow: bar.widened ?? part.valueNow,
    valueText: bar.words ?? part.valueText,
    filled: bar.filled,
    unfilled: bar.unfilled,
    fillSide: line && bar.fillSide && is('draws the bar left to right under a line placed from the right') ? 'left' : bar.fillSide,
    limitAt: place(),
    limitPast: Boolean(line && limits.lineReaches(Math.min(line.above, line.below))),
    limitPastSides: (['above', 'below'] as const).filter((side) => Boolean(line && limits.lineReaches(line[side]))),
    descriptionLacks: list('descriptionLacks').filter((t) => !part.description.includes(t)),
    limitLines: part.lines,
    name: part.name,
    wordsHeard: truth.words !== undefined && truth.words.attributes['aria-hidden'] !== 'true' && fault !== 'hides the words it was pointed at',
    reach: reach(),
    readings: reads,
    emptyUnlikeFull: limits.contrastEnough(contrast(emptyColour, fullColour)),
    limitContrast: seen(),
    limitSilent: Boolean(line && !line.named),
    sameFill: bar.oneColour ? null : part.fillColour === parts[0]!.fillColour,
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
    exposedToAt: list('exposedToAt').filter((p) => p in part.pieces && !part.pieces[p]?.hidden),
    noElement: list('noElement').filter((e) => !part.elements.includes(e)),
    missing: part.missing,
    noRole: part.meters ? null : 'meter',
  };
}
