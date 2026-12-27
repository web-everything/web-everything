/**
 * A logic model of the note lines and the action of a Record List row. It draws nothing: it works out, from the inputs
 * of a case, what a right part would let a driver observe, or what a part with one named fault would. It proves no
 * driver.
 */
import type { ConformanceVector } from '../schema.js';

/** A browser's measures are not exact, so a length is rounded before it meets a limit. */
const toHundredth = (pixels: number) => Math.round(pixels * 100) / 100;

/** Every limit that the contract sets on a measure of a row, as the model grades it. */
export const limits = {
  /** `actionBigEnough`: the press area is at least 24 by 24 CSS pixels. */
  pressAreaBigEnough: (width: number, height: number) => toHundredth(width) >= 24 && toHundredth(height) >= 24,
};

/** The faulty samples, by the words of their line in the harness contract. */
export const samples = [
  'joins the note lines into one', 'draws the note lines last first', 'draws a line for an empty entry',
  'drops the line it cannot read', 'writes an object as it comes', 'reads a note line as markup',
  'names the action by its word alone', 'shows the long name instead of the word', 'puts the action before the title',
  "reaches the action before the title's link", "puts the action inside the title's link",
  'makes the whole row press the action', "lets the row's press area cover the action", 'sends the action to the record',
  'makes a small press area', 'draws a button that leads nowhere', 'shows the word without an address',
  'links a refused address', 'drops a refused action without a word', 'keeps one line on a narrow screen',
  'hides the action on a narrow screen', 'calls a yes or no unreadable', 'names the action piece as a link too',
  'hears the press on the action in a script on the row', 'follows the title from a script on the row',
  'writes a number that is not finite as it comes', 'drops a zero or a no', 'puts the action before the state word',
  'falls back to the other address when one is refused', 'takes action-href over actionLink',
  'makes no link from a link object', 'links a script address', 'leads away without showing where',
  'refuses another site', 'takes false for no link given', 'uses action-href when a link object gives no address',
  'leaves a refused address clickable', 'blocks script addresses only',
  'does not know the attribute that refuses', 'shows no refusal where there is no address',
  'draws a button for a refused action', 'keeps its first drawing when something is set later',
  'leaves the place of a hidden title blank',
] as const;
export type Sample = (typeof samples)[number];

/** A right part that is built another way. It must pass every case too. */
export const rightKinds = ['a rounded action under a stretched title link', 'a compact row that ends in its action'] as const;
export type RightKind = (typeof rightKinds)[number];

/** Inert witness inputs for the scheme fault, rather than an incomplete URL validator. */
const SCHEME_FAULT_ADDRESSES = new Set([
  'mailto:review@example.invalid', 'data:text/plain,review',
]);

export function runVector(vector: ConformanceVector, fault?: Sample, kind?: RightKind): Record<string, unknown> {
  interface Step {
    width: number;
    attributes: Record<string, string>;
    properties: { notes?: unknown[]; actionLink?: false | { state: string; href?: string }; absence?: { reason?: string } };
  }
  const is = (sample: Sample) => fault === sample;
  const [first, ...later] = vector.steps as unknown as Step[];
  // What is set later is added to what was given first.
  const step = (is('keeps its first drawing when something is set later') ? [] : later).reduce((all, one) => ({
    ...all,
    attributes: { ...all.attributes, ...one.attributes },
    properties: { ...all.properties, ...one.properties },
  }), first);
  const a = step.attributes;
  // `false` is the short form of a refused link.
  const given = step.properties.actionLink;
  const refusedBy = given === undefined && 'action-refused' in a && !is('does not know the attribute that refuses')
    && !(is('shows no refusal where there is no address') && a['action-href'] === undefined);
  const actionLink = given === false || refusedBy
    ? (given === false && is('takes false for no link given') ? undefined : { state: 'refused', href: undefined })
    : given;
  const titleHidden = step.properties.absence?.reason === 'hidden';
  const hiddenWord = titleHidden && !is('leaves the place of a hidden title blank') ? 'Hidden' : '';
  const titleShown = titleHidden ? hiddenWord : a.title;
  const p = { notes: step.properties.notes, actionLink };
  const narrow = step.width <= 320;

  let notes: unknown[] = [...(a.note ? [a.note] : []), ...(p.notes ?? [])];
  if (!is('draws a line for an empty entry')) notes = notes.filter((n) => n !== null && n !== '');
  if (is('drops a zero or a no')) notes = notes.filter((n) => n !== 0 && n !== false);
  if (is('drops the line it cannot read')) notes = notes.filter((n) => (typeof n !== 'object' || n === null) && !(typeof n === 'number' && !Number.isFinite(n)));
  let lines = notes.map((n) => {
    if (n === null) return '';
    if (typeof n === 'boolean') {
      if (is('calls a yes or no unreadable')) return 'Not readable';
      return n ? 'Yes' : 'No';
    }
    if (typeof n === 'number' && !Number.isFinite(n) && !is('writes a number that is not finite as it comes')) {
      return 'Not readable';
    }
    if (typeof n === 'object') return is('writes an object as it comes') ? String(n) : 'Not readable';
    return is('reads a note line as markup') && String(n).startsWith('<') ? '' : String(n);
  });
  if (is('draws the note lines last first')) lines = [...lines].reverse();
  if (is('joins the note lines into one')) lines = [lines.join(' ')];

  const word = a.action ?? '';
  const refused = p.actionLink?.state === 'refused' && !is('links a refused address');
  // A refused link comes without its address; the stand-in is what a part that links it anyway would use.
  const fromObject = p.actionLink?.state === 'absent' ? undefined
    : p.actionLink?.href ?? (p.actionLink?.state === 'refused' ? '/reviews/7'
      : is('uses action-href when a link object gives no address') ? a['action-href'] : undefined);
  const fallsBack = refused && is('falls back to the other address when one is refused');
  let address = p.actionLink && !fallsBack ? fromObject : a['action-href'];
  if (p.actionLink && is('takes action-href over actionLink')) address = a['action-href'] ?? address;
  const page = new URL('https://app.example/list');
  const resolved = address === undefined ? undefined : new URL(address, page);
  const web = resolved !== undefined && (resolved.protocol === 'http:' || resolved.protocol === 'https:');
  const away = web && resolved.origin !== page.origin;
  const linked = word !== '' && address !== undefined && (!refused || fallsBack)
    && (web || is('links a script address')
      || (is('blocks script addresses only') && SCHEME_FAULT_ADDRESSES.has(address)))
    && !(p.actionLink?.state === 'resolved' && is('makes no link from a link object'))
    && !(away && is('refuses another site'));
  const dead = !linked && ((is('draws a button that leads nowhere') && (word !== '' || address !== undefined))
    || (refused && is('draws a button for a refused action')));
  const hidden = narrow && is('hides the action on a narrow screen');
  const stop = is('names the action by its word alone') ? word : `${word}: ${a['action-of'] ?? a.title}`;
  const shown = is('shows the long name instead of the word') ? stop : word;
  const droppedRefusal = refused && is('drops a refused action without a word');
  const wordShown = linked || (refused && !droppedRefusal) || (word !== '' && is('shows the word without an address'));

  let tabStops = [...(a.href ? [a.title] : []), ...((linked && !hidden) || dead ? [stop] : [])];
  if (is("reaches the action before the title's link")) tabStops = [...tabStops].reverse();

  const parts = [titleShown, ...lines, a.state ?? '', a.end ?? '', wordShown && !hidden ? shown : ''];
  if (is('puts the action before the title')) parts.unshift(parts.pop() as string);
  if (is('puts the action before the state word')) parts.splice(1, 0, parts.pop() as string);
  const refusedNote = refused && !fallsBack && !droppedRefusal ? 'link not allowed' : '';
  const origin = away && linked && !is('leads away without showing where') ? resolved!.origin : '';
  const text = [...parts, refusedNote, origin].filter(Boolean).join(' ');

  const expected = vector.expect as Record<string, unknown>;
  const list = (key: string) => (expected[key] as string[] | undefined) ?? [];
  let from = 0;
  const textInOrder: string[] = [];
  for (const part of list('textInOrder')) {
    const found = text.indexOf(part, from);
    if (found < 0) break;
    textInOrder.push(part);
    from = found + part.length;
  }
  const inside = is("puts the action inside the title's link") && Boolean(a.href);
  const covered = is("lets the row's press area cover the action") && Boolean(a.href);
  // Points of the action's box: whether each is inside its visible shape, and whether it leads to the action.
  const points = [
    { inShape: true, toAction: !covered },
    // Under a rounded shape the box has corners that lie outside it and lead to the title.
    ...(kind === 'a rounded action under a stretched title link' ? [{ inShape: false, toAction: false }] : []),
  ];
  const heard = is('hears the press on the action in a script on the row') && Boolean(a.href);
  // The presses on the row: whether each lies in the action's own box, and whether it follows the action.
  const presses = [
    { inActionBox: false, followsAction: is('makes the whole row press the action') },
    // With no room around the row, its corners at the end lie on the action.
    ...(kind === 'a compact row that ends in its action' ? [{ inActionBox: true, followsAction: true }] : []),
  ];
  return {
    lines,
    lineCount: lines.filter(Boolean).length,
    unreadableLines: lines.filter((line) => line === 'Not readable').length,
    text: list('text').filter((part) => text.includes(part)),
    textInOrder,
    noText: list('noText').filter((part) => !text.includes(part)),
    noElement: list('noElement').filter(() => !is('reads a note line as markup')),
    tabStops,
    actionWords: wordShown ? shown : '',
    actionPieces: is('names the action piece as a link too') ? ['action', 'link'] : ['action'],
    rowPressIsLink: !is('follows the title from a script on the row'),
    // Without a link a press follows nothing.
    pressAction: covered || inside || heard ? a.href : is('sends the action to the record') ? (a.href ?? null)
      : linked || is('leaves a refused address clickable') || (refused && is('draws a button for a refused action')) ? address ?? null : null,
    pressRowSafe: presses.filter((press) => !press.inActionBox).every((press) => !press.followsAction),
    nested: inside,
    actionClear: points.filter((point) => point.inShape).every((point) => point.toAction),
    // A right part's press area is the least one; the faulty one's is as tall as its line of text.
    actionBigEnough: limits.pressAreaBigEnough(24, is('makes a small press area') ? 16 : 24),
    saysRefused: refusedNote !== '',
    saysHidden: hiddenWord !== '',
    actionShown: wordShown && !hidden,
    sideScroll: narrow && is('keeps one line on a narrow screen'),
  };
}
