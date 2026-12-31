/**
 * A logic model of Record Trend. It draws nothing: it works out, from the inputs and steps of a case, what a right part
 * would let a driver observe, or what a part with one named fault would. Every fault works in every case. It proves no
 * driver.
 */
import type { ConformanceVector } from '../schema.js';

/** The faulty samples, by the words of their lines in the harness contract. */
export const samples = [
  'draws the line without one image', 'lets the keyboard stop on the line', 'says the range before the last reading',
  'leaves the label out of the name', 'leaves the unit out of the name', 'leaves the range out of the name',
  'says its own words beside a summary', 'ignores the summary', 'drops the label beside a summary',
  'says nothing of its own beside a summary', 'leaves the counts out of the name', 'leaves the unit off the text',
  'says the text twice', 'draws no text beside the line', 'gives the last reading no mark', 'ignores text-hidden',
  'hides the text from assistive technology too', 'takes the line away with the text',
  'hides a missing last reading with the text', 'hides a hidden last reading with the text',
  'hides an unreadable last reading with the text',
  'shows an earlier reading as the last one', 'marks an earlier reading as the last one', 'says unreadable is missing',
  'draws a missing reading as zero', 'joins the neighbours of a gap',
  'draws across a gap and names the right readings', 'draws an unreadable reading as zero',
  'numbers the readings of a stroke by what is drawn', 'keeps a hidden number in a tooltip',
  'widens the range by a hidden reading', 'counts a hidden reading into the lowest and highest',
  'does not say that a reading is hidden', 'starts the range at the lowest reading', 'ends the range at zero',
  'drops the sign of a reading', 'ignores min and max', 'does not say where the line begins',
  'draws a reading beyond an end outside the drawing', 'says nothing of a reading beyond an end',
  'uses a min that is not below max', 'drops only the min of a bad pair', 'does not warn the developer',
  'spaces readings by their values', 'keeps the first readings', 'says nothing of what the limit of readings left out',
  'draws one reading as a line across', 'draws no mark for one reading', 'draws all equal readings at different heights',
  'draws nothing when all are zero', 'starts at the left in a right-to-left page', 'keeps the line below 24 pixels',
  'drops the line at 24 pixels', 'takes the line away below 24 pixels although the text is hidden', 'cuts the text off',
  'shows the hidden text when the place is narrow', 'ignores the empty text', 'says nothing when there is nothing',
  'says empty although a reading is hidden or unreadable',
  'says nothing of the last reading when there is no line', 'writes seconds as plain numbers',
  'writes every duration with two units', 'draws a reading below zero in a duration form', 'draws a line with no reading',
  'keeps the old line after the readings are gone', 'announces new readings', 'moves whatever the reader asks',
  'keeps the old line after new readings', 'reads a host text as markup', 'reads a text as markup in the drawing', 'gives the pieces names of its own',
  'looks only at the first of several entries', 'calls a reading that is not known no value',
  'writes numbers in the form of another language', 'rounds a small reading to zero',
  'does not say where a range below zero ends', 'lets a summary swallow the last reading',
  'says the last reading before the summary', 'reads only the reason of an entry',
] as const;
export type Sample = (typeof samples)[number];

type Entry = { reason?: string; hidden?: boolean } | null | undefined;
type Lists = { values?: unknown[]; absences?: (Entry | Entry[])[] };
type Step = {
  do: string; lang?: string; lineRoom?: number; direction?: string; motion?: string; attributes?: Record<string, string>;
  properties?: Lists;
};

/** Whole seconds in one of the three forms of RV-9. */
const written = (value: number, form: string) => {
  const whole = Math.floor(value);
  const two = (n: number) => String(n).padStart(2, '0');
  if (form === 'clock') return `${Math.floor(whole / 3600)}:${two(Math.floor(whole / 60) % 60)}:${two(whole % 60)}`;
  const units = [['d', 86400], ['h', 3600], ['m', 60], ['s', 1]] as const;
  const at = units.findIndex(([, size]) => whole >= size);
  const [unit, size] = units[at < 0 ? 3 : at];
  const largest = `${Math.floor(whole / size)}${unit}`;
  if (form === 'largest' || size === 1) return largest;
  const [next, small] = units[at + 1];
  return `${largest} ${Math.floor((whole % size) / small)}${next}`;
};

export function runVector(vector: ConformanceVector, fault?: Sample): Record<string, unknown> {
  const steps = vector.steps as unknown as Step[];
  const first = steps[0];
  const is = (sample: Sample) => fault === sample;
  const expected = vector.expect as Record<string, unknown>;
  const list = (name: string) => (expected[name] as string[] | undefined) ?? [];

  /** Everything that follows from one set of attributes, lists and room. */
  const look = (attributes: Record<string, string>, p: Lists, room: number) => {
    let warned = false;
    const warn = () => { if (!is('does not warn the developer')) warned = true; };
    const number = (name: string) => {
      const text = attributes[name];
      return text !== undefined && text.trim() !== '' && Number.isFinite(Number(text)) ? Number(text) : null;
    };

    const form = !is('writes seconds as plain numbers') && ['largest', 'two', 'clock'].includes(attributes.format)
      ? (is('writes every duration with two units') ? 'two' : attributes.format) : null;
    const show = (value: number) => (form ? written(value, form) : value);
    const readable = (value: unknown) => typeof value === 'number' && Number.isFinite(value)
      && (!form || value >= 0 || is('draws a reading below zero in a duration form'));
    const all = (p.values ?? []).map((value, i) => {
      const given = p.absences?.[i];
      const entries = (Array.isArray(given) ? given : [given]).slice(0, is('looks only at the first of several entries') ? 1 : undefined);
      const [entry] = entries;
      const notKnown = entry?.reason === 'unknown' && !is('calls a reading that is not known no value');
      const why = entries.some((one) => one?.reason === 'hidden'
        || (one?.hidden === true && !is('reads only the reason of an entry'))) ? 'hidden'
        : value === null || value === undefined || value === '' ? (notKnown ? 'unknown' : 'none')
          : readable(value) ? null : 'unreadable';
      return { i, raw: value, why, value: why === null ? (value as number) : null };
    });

    // Which readings are kept.
    const maxText = attributes['max-readings'];
    const max = maxText !== undefined && /^[1-9]\d*$/.test(maxText) ? Number(maxText) : Infinity;
    let kept = all;
    if (all.length > max) kept = is('keeps the first readings') ? all.slice(0, max) : all.slice(-max);
    const cut = all.length - kept.length;

    const last: (typeof all)[number] | undefined = kept[kept.length - 1];
    const earlier = [...kept].reverse().find((r) => r.why === null);
    const said = last === undefined ? null : last.why === null ? show(last.value!)
      : is('says unreadable is missing') && last.why === 'unreadable' ? 'none' : last.why;
    const shownAsLast = is('shows an earlier reading as the last one') && last && last.why !== null && earlier
      ? show(earlier.value!) : said;

    const drawn = (r: (typeof all)[number]) => r.why === null
      || (r.why === 'none' && is('draws a missing reading as zero'))
      || (r.why === 'unreadable' && is('draws an unreadable reading as zero'));
    const plot = kept.filter(drawn);
    const height = (r: (typeof all)[number]) => r.value ?? 0;
    const secrets = all.filter((r) => r.why === 'hidden' && typeof r.raw === 'number').map((r) => r.raw as number);
    const readings = plot.map(height);

    // The range.
    let min = is('ignores min and max') ? null : number('min');
    let top = is('ignores min and max') ? null : number('max');
    if (min !== null && top !== null && !(min < top)) {
      warn();
      if (!is('uses a min that is not below max')) {
        min = null;
        if (!is('drops only the min of a bad pair')) top = null;
      }
    }
    const inRange = [...readings, ...(is('widens the range by a hidden reading') ? secrets : [])];
    const zero = is('starts the range at the lowest reading') && inRange.length ? [] : [0];
    const low = min ?? Math.min(...zero, ...inRange);
    const high = top ?? (is('ends the range at zero') ? Math.max(...inRange) : Math.max(...zero, ...inRange));
    const up = (value: number) => {
      if (high === low) return is('uses a min that is not below max') ? value : 0;
      const place = ((value - low) / (high - low)) * 10;
      return Math.round(is('draws a reading beyond an end outside the drawing') ? place : Math.min(10, Math.max(0, place)));
    };

    // Across, from where reading starts.
    const across = (r: (typeof all)[number]) => {
      let x: number;
      if (is('spaces readings by their values')) x = (height(r) - low) / (high - low || 1);
      else x = kept.length < 2 ? 0 : kept.indexOf(r) / (kept.length - 1);
      if (first.direction === 'rtl' && is('starts at the left in a right-to-left page')) x = 1 - x;
      return Math.round(x * 10);
    };

    // Strokes.
    const strokes: number[][] = [];
    let stroke: number[] = [];
    for (const r of kept) {
      if (drawn(r)) stroke.push(is('numbers the readings of a stroke by what is drawn') ? plot.indexOf(r) : r.i);
      else if (stroke.length && !is('joins the neighbours of a gap')) { strokes.push(stroke); stroke = []; }
    }
    if (stroke.length) strokes.push(stroke);

    // What is said and shown.
    const byPlace = <T>(pick: (r: (typeof all)[number]) => T) => Object.fromEntries(plot.map((r) => [r.i, pick(r)]));
    const hidesText = attributes['text-hidden'] !== undefined && !is('ignores text-hidden');
    const textShown = !hidesText
      || (last?.why === 'none' || last?.why === 'unknown' ? !is('hides a missing last reading with the text') : false)
      || (last?.why === 'unreadable' && !is('hides an unreadable last reading with the text'))
      || (last?.why === 'hidden' && !is('hides a hidden last reading with the text'))
      || (is('shows the hidden text when the place is narrow') && room < 24);
    const hasLine = plot.length > 0;
    const floor = is('drops the line at 24 pixels') ? 25 : 24;
    const narrow = room < floor && !is('keeps the line below 24 pixels')
      && (!hidesText || is('takes the line away below 24 pixels although the text is hidden'));
    const lineDrawn = (hasLine && !narrow) || (!hasLine && is('draws a line with no reading'));
    const visible = lineDrawn && hasLine ? plot : [];
    const strokesSeen = visible.length ? strokes : [];
    const onSeen = <T>(pick: (r: (typeof all)[number]) => T) => (visible.length ? byPlace(pick) : {});

    const summary = is('ignores the summary') ? undefined : attributes.summary;
    const counted = is('leaves the counts out of the name')
      || (is('says nothing of its own beside a summary') && attributes.summary !== undefined);
    const beyond = (test: (v: number) => boolean) => (is('says nothing of a reading beyond an end') ? 0
      : kept.filter((r) => r.why === null && test(r.value!)).length);
    const counts = Object.fromEntries(Object.entries({
      missing: kept.filter((r) => r.why === 'none' || r.why === 'unknown').length,
      unreadable: kept.filter((r) => r.why === 'unreadable').length,
      hidden: is('does not say that a reading is hidden') ? 0 : kept.filter((r) => r.why === 'hidden').length,
      'left-out': is('says nothing of what the limit of readings left out') ? 0 : cut,
      below: min === null ? 0 : beyond((v) => v < min!),
      above: top === null ? 0 : beyond((v) => v > top!),
    }).filter(([, n]) => n > 0 && !counted));

    const own = summary === undefined || is('says its own words beside a summary');
    const rangeOf = [...kept.filter((r) => r.why === null).map((r) => r.value!),
      ...(is('counts a hidden reading into the lowest and highest') ? secrets : [])];
    const range = own && rangeOf.length && !is('leaves the range out of the name')
      ? [show(Math.min(...rangeOf)), show(Math.max(...rangeOf))] : null;
    const nameLast = summary !== undefined && is('lets a summary swallow the last reading') ? null : shownAsLast;
    const label = is('leaves the label out of the name') || (is('drops the label beside a summary') && summary !== undefined)
      ? '' : attributes.label ?? '';
    const unit = attributes.unit ?? '';

    let order = [label && 'label', summary !== undefined && 'summary', nameLast !== null && 'last', range && 'range']
      .filter(Boolean) as string[];
    if (is('says the range before the last reading') && range) order = ['label', 'range', 'last'];
    if (is('says the last reading before the summary') && summary !== undefined && nameLast !== null) {
      order = order.filter((part) => part !== 'last');
      order.splice(order.indexOf('summary'), 0, 'last');
    }

    const flagged = kept.some((r) => r.why === 'hidden' || r.why === 'unknown' || r.why === 'unreadable')
      && !is('says empty although a reading is hidden or unreadable');
    const emptyWords = hasLine || flagged || (is('keeps the old line after the readings are gone') && kept.length === 0) ? ''
      : attributes.empty !== undefined && !is('ignores the empty text') ? attributes.empty
        : is('says nothing when there is nothing') ? '' : 'Nothing to show';

    // With no line and nothing but missing readings, the empty words stand in place of the last reading.
    const textWords = !textShown || shownAsLast === null || is('draws no text beside the line')
      || (!hasLine && !flagged) || (!hasLine && is('says nothing of the last reading when there is no line'))
      ? null : shownAsLast;
    const lang = first.lang ?? null;
    const spelled = (said: typeof textWords) => (typeof said !== 'number' || lang === null ? said
      : said.toLocaleString(is('writes numbers in the form of another language') ? 'en' : lang));
    const words = [
      textWords === null ? '' : `${spelled(textWords)}${is('leaves the unit off the text') ? '' : ` ${unit}`}`, emptyWords,
    ].join(' ');
    const name = [label, summary ?? '', spelled(nameLast), ...(range ?? []).map(spelled),
      nameLast !== null && !is('leaves the unit out of the name') ? unit : ''].join(' ');
    const tooltip = is('keeps a hidden number in a tooltip') ? secrets.join(' ') : '';
    const everything = [words, name, tooltip,
      is('counts a hidden reading into the lowest and highest') ? secrets.join(' ') : ''].join(' ');

    const lastMarked = is('marks an earlier reading as the last one') ? earlier : last;
    const marked = visible.length && lastMarked && drawn(lastMarked) && !is('gives the last reading no mark')
      && !(plot.length === 1 && is('draws no mark for one reading')) ? [lastMarked.i] : [];
    const flatFault = is('draws all equal readings at different heights') && new Set(readings).size === 1;
    const heights = onSeen((r) => up(is('drops the sign of a reading') ? Math.abs(height(r)) : height(r))
      + (flatFault ? kept.indexOf(r) : 0));
    const zeroFault = is('draws nothing when all are zero') && readings.every((v) => v === 0);
    const markup = is('reads a host text as markup');
    const stylable = is('gives the pieces names of its own') ? [] : [
      ...(strokesSeen.length ? ['trend'] : []), ...(marked.length ? ['mark'] : []), ...(textWords === null ? [] : ['value']),
    ];

    return {
      images: is('draws the line without one image') ? 0 : 1,
      stops: is('lets the keyboard stop on the line') ? 1 : 0,
      nameOrder: order,
      nameLast,
      lastUnit: nameLast !== null && unit !== '' && !is('leaves the unit out of the name'),
      nameRange: range,
      nameEnds: top !== null && top < 0 && !is('does not say where a range below zero ends') ? top : null,
      nameBegins: min !== null && min > 0 && !is('does not say where the line begins') ? min : null,
      nameCounts: counts,
      nameHas: list('nameHas').filter((part) => name.includes(part) && !(markup && part.startsWith('<u>'))),
      textSaid: textWords,
      textUnit: textWords !== null && unit !== '' && !is('leaves the unit off the text'),
      readsZero: textWords === 0 || (is('rounds a small reading to zero') && typeof textWords === 'number' && Math.abs(textWords) < 0.001),
      saidTimes: is('says the text twice') && textWords !== null ? 2
        : is('hides the text from assistive technology too') && hidesText ? 0 : 1,
      marked,
      // The driver finds something drawn between two strokes, whatever their numbers say.
      strokes: zeroFault ? [] : is('draws across a gap and names the right readings')
        ? strokesSeen.map((one, i) => (i < strokesSeen.length - 1 ? 'not as drawn' : one)) : strokesSeen,
      heights,
      across: onSeen(across),
      level: new Set(Object.values(heights)).size <= 1,
      onlyMark: plot.length === 1 && marked.length === 1 && !is('draws one reading as a line across'),
      nowhere: list('nowhere').filter((part) => !everything.includes(part)),
      sameWhateverHidden: !secrets.length || !(is('keeps a hidden number in a tooltip')
        || is('widens the range by a hidden reading') || is('counts a hidden reading into the lowest and highest')),
      warned,
      lineDrawn: lineDrawn && !(hidesText && is('takes the line away with the text')),
      cutOff: is('cuts the text off') && room < 24,
      moves: false,
      text: list('text').filter((part) => words.includes(part) && !(markup && part.startsWith('<s>'))),
      saysSomething: emptyWords !== '',
      emptySaid: attributes.empty !== undefined && words.includes(attributes.empty),
      noElement: list('noElement').filter((tag) => !(markup && (tag === 'u' || tag === 's'))
        && !(is('reads a text as markup in the drawing') && tag === 'ellipse')),
      piecesHeld: list('piecesHeld').filter((piece) => stylable.includes(piece)),
      foreignPieces: is('gives the pieces names of its own') ? ['line'] : [],
    };
  };

  let attributes: Record<string, string> = { ...first.attributes };
  let lists: Lists = { ...first.properties };
  let room = first.lineRoom ?? 200;
  let previous = look(attributes, lists, room);
  let now = previous;
  let changed = false;
  for (const step of steps.slice(1)) {
    previous = now;
    attributes = { ...attributes, ...step.attributes };
    let next = { ...lists, ...step.properties };
    if (step.properties && is('keeps the old line after new readings')) next = lists;
    lists = next;
    if (step.lineRoom !== undefined) room = step.lineRoom;
    changed ||= step.do === 'set';
    now = look(attributes, lists, room);
  }
  return {
    ...now,
    textBefore: previous.textSaid,
    lineDrawnBefore: previous.lineDrawn,
    announced: changed && is('announces new readings'),
    moves: changed && first.motion === 'reduce' && is('moves whatever the reader asks'),
  };
}
