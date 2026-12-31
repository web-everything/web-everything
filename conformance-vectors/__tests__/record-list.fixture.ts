/**
 * A logic model of the note lines and the action of a Record List row. It draws nothing: it works out, from the inputs
 * of a case, what a right part would let a driver observe, or what a part with one named fault would. It proves no
 * driver.
 */
import type { ConformanceVector } from '../schema.js';
import { hides, type Absence } from './absence.js';

/** A browser's measures are not exact, so a length is rounded before it meets a limit. */
const toHundredth = (pixels: number) => Math.round(pixels * 100) / 100;

/** Every limit that the contract sets on a measure of a row, as the model grades it. */
export const limits = {
  /** `actionBigEnough`: the press area is at least 24 by 24 CSS pixels. */
  pressAreaBigEnough: (width: number, height: number) => toHundredth(width) >= 24 && toHundredth(height) >= 24,
};

/** The faulty samples, by the words of their line in the harness contract. */
export const samples = [
  'says nothing of a list with no record',
  'says nothing once the last record goes',
  'keeps the words for nothing beside a record',
  'says the words for nothing once more each time',
  'says words of its own although the page gives some',
  'calls a list with no record a list',
  'stays a list once the last record goes',
  'is no list again once a record comes',
  'leaves a list with no record without its name',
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
  'leaves the place of a hidden title blank', 'keeps the link of a hidden title',
  'shows a hidden title',
  'names the action after a title that is hidden',
  'drops the action with a hidden title', 'takes away what is refused or hidden only with the redraw',
  'keeps the link of a hidden title until the redraw', 'shows the title without its link',
  // The page's own elements (RL-14, RV-18).
  'copies a badge into its place', 'shows the text beside the element', 'places the elements as the page added them',
  'shows only the first element of a place', 'reads a text of the page as markup', 'puts its link around the element',
  'drops the link beside an element without a warning', 'reaches the elements after the action',
  "lets the row's press area cover an element", 'says the words and the name of an element',
  'leaves an element with nothing to say as it is', 'calls an element without visible words missing',
  'calls an element it cannot read missing', 'shows an element beside a hidden entry',
  'hides such an element from sight only', 'does not warn about an element beside a hidden entry',
  'keeps the words it first read', 'leaves the place empty when the element is taken out',
  "names the action without an element's name for assistive technology", 'takes out an element it cannot read',
  'says nothing at the place of a hidden element', 'does not see that an element was taken out',
  'shows an element with a link where the link is refused', 'says nothing of a nameless element it cannot read',
  'warns about an element it cannot read although it has a name', 'drops the words of an element whose link is refused',
  'does not say that the link beside an element is refused', 'does not warn about an element whose link is refused',
  'calls a decoration missing', 'takes out a decoration', 'takes a title for decoration',
  'keeps quiet when the mark of decoration goes', 'says only of a title that it is missing',
  'looks for a link only at the element itself', 'shows a closed element where the link is refused',
  'takes null for a refused link', 'does not take false for a refused link beside an element',
  'hides a title only where the reason is the word hidden',
  'does not take a refused link object beside an element', 'takes one mark of decoration for the whole place',
  'calls an image with an empty alt missing',
  'keeps the keyboard off a field', 'loses the focus when the row draws again',
  'drops the word of an address it will not link', 'links an address with a user name',
  'links an address with a password alone',
  'shows no origin for an address object on the same site',
] as const;
export type Sample = (typeof samples)[number];

type Element = {
  id: string; slot: 'title' | 'note' | 'state' | 'end'; kind: string; words?: string; name?: string; href?: string;
  /** Marked by the page as decoration. */
  decoration?: boolean;
};

/** The text with everything that looks like a tag left out, as a part that reads it as markup would show it. */
const withoutTags = (text: string) => text.split('<')
  .map((part, i) => (i === 0 ? part : part.slice(part.indexOf('>') + 1))).join('');

/** What a right row, or one with a named fault, shows of the page's own elements. */
function runElements(vector: ConformanceVector, fault?: Sample, kind?: RightKind): Record<string, unknown> {
  /** The page marks an element as decoration, or gives an image with an empty text alternative. */
  const marked = (one: Element) => one.decoration === true || (one.kind === 'image' && fault !== 'calls an image with an empty alt missing');
  const [drawn, ...later] = vector.steps as unknown as Array<{
    do: string; element?: string; words?: string; attributes: Record<string, string>;
    properties: { absence?: Absence; link?: false | null | { state?: string } }; elements: Element[];
  }>;
  const is = (sample: Sample) => fault === sample;
  // What is set later is added to what was given first, as in the ordinary row.
  const first = later.filter((one) => one.do === 'set' && !is('keeps its first drawing when something is set later')).reduce((all, one) => ({
    ...all,
    attributes: { ...all.attributes, ...one.attributes },
    properties: { ...all.properties, ...one.properties },
  }), drawn);
  const a = first.attributes;
  let given = first.elements.map((one) => ({ ...one }));
  const firstRead = Object.fromEntries(first.elements.map((one) => [one.id, one.words]));
  let takenOut = false;
  for (const step of later) {
    if (step.do === 'reword') given = given.map((one) => (one.id === step.element ? { ...one, words: step.words } : one));
    if (step.do === 'unmark' && !is('keeps quiet when the mark of decoration goes')) {
      given = given.map((one) => (one.id === step.element ? { ...one, decoration: false } : one));
    }
    if (step.do === 'take-out' && !is('does not see that an element was taken out')) {
      given = given.filter((one) => one.id !== step.element);
      takenOut = true;
    }
  }
  const hidden = hides(first.properties.absence, is('hides a title only where the reason is the word hidden'));
  const order = ['title', 'note', 'state', 'end'] as const;
  let placed = is('places the elements as the page added them')
    ? given : order.flatMap((slot) => given.filter((one) => one.slot === slot));
  if (is('shows only the first element of a place')) {
    placed = placed.filter((one, i) => placed.findIndex((other) => other.slot === one.slot) === i);
  }
  // Where the host refused the title's link, an element that holds one, or that cannot be looked into, is not shown.
  const titleLink = first.properties.link;
  const refused = titleLink === undefined ? 'link-refused' in a
    : titleLink === null ? is('takes null for a refused link')
      : titleLink === false ? !is('does not take false for a refused link beside an element')
        : titleLink.state === 'refused' && !is('does not take a refused link object beside an element');
  const keptOut = (one: Element) => refused && one.slot === 'title' && (one.kind === 'link'
    || (one.kind === 'holder' && !is('looks for a link only at the element itself'))
    || (one.kind === 'closed' && !is('shows a closed element where the link is refused')))
    && !is('shows an element with a link where the link is refused');
  const beside = is('shows an element beside a hidden entry');
  const shown = placed.filter((one) => !keptOut(one) && !(hidden && one.slot === 'title' && !beside)
    && !(one.kind === 'closed' && is('takes out an element it cannot read'))
    && !(marked(one) && is('takes out a decoration')));
  /** The order in which the row is seen and told. */
  const reading = is('places the elements as the page added them') ? [...order].reverse() : order;
  const visible = (one: Element) => (is('keeps the words it first read') ? firstRead[one.id] : one.words) ?? '';

  const titles = given.filter((one) => one.slot === 'title');
  const says = (one: Element) => {
    const words = is('keeps the words it first read') ? firstRead[one.id] : one.words;
    if (one.kind === 'closed') return one.name;
    if (is('says the words and the name of an element') && words && one.name) return `${words} ${one.name}`;
    return words || one.name;
  };
  /** Whether the part finds neither words nor a name; into a closed element it cannot look. */
  const silent = (one: Element) => !one.name && (one.kind === 'closed'
    ? !is('says nothing of a nameless element it cannot read') : !one.words);
  /** Whether the elements of a place say nothing, and the page did not mark them as decoration. The title is never that. */
  const saysNothing = (slot: (typeof order)[number]) => {
    const here = given.filter((one) => one.slot === slot);
    const decoration = (slot !== 'title' || is('takes a title for decoration')) && !is('calls a decoration missing')
      && (is('takes one mark of decoration for the whole place') ? here.some(marked) : here.every(marked));
    return here.length > 0 && !(slot === 'title' && hidden) && !decoration
      && !(slot !== 'title' && is('says only of a title that it is missing'))
      && here.every((one) => silent(one) && !keptOut(one));
  };
  const unseen = titles.length > 0 && titles.every((one) => !one.words);
  const unread = titles.some((one) => one.kind === 'closed');
  const missingAt = (slot: (typeof order)[number]) => (saysNothing(slot) && !is('leaves an element with nothing to say as it is'))
    || (slot === 'title' && unseen && is('calls an element without visible words missing'))
    || (slot === 'title' && unread && !titles.some(keptOut) && is('calls an element it cannot read missing'));
  const missing = order.some(missingAt);

  // All the rest is the ordinary row, with every one of its faults: it gets what the title elements say as its title,
  // and neither the title's link nor the note, both of which the elements stand for.
  const named = is("names the action without an element's name for assistive technology") ? (one: Element) => one.words : says;
  const { elements: _, ...alone } = first;
  const attributes = { ...a };
  if (titles.length) {
    attributes.title = titles.map(named).filter(Boolean).join(' ');
    delete attributes.href;
  }
  if (given.some((one) => one.slot === 'note') && !is('shows the text beside the element')) delete attributes.note;
  const plain = runRow({ ...vector, steps: [{ ...alone, attributes }], expect: {} } as unknown as ConformanceVector, fault, kind);

  const markup = is('reads a text of the page as markup');
  const asRead = (text: string) => (markup ? withoutTags(text) : text);
  const textAt = (slot: (typeof order)[number]) => asRead(a[slot] ?? '');
  const place = (slot: (typeof order)[number], told: boolean) => {
    if (slot === 'title' && hidden) {
      const left = shown.filter((one) => one.slot === slot).map(says);
      // An element that is only hidden from sight is still told.
      const still = told && is('hides such an element from sight only') ? titles.map(says) : [];
      const word = titles.length && is('says nothing at the place of a hidden element') ? []
        : [is('shows a hidden title') ? attributes.title : plain.hiddenWord];
      return [...word, ...left, ...still];
    }
    const elements = shown.filter((one) => one.slot === slot);
    // The note lines are texts of the row, also after a note element.
    if (slot === 'note') return [...elements.map((one) => (told ? says(one) : visible(one))), ...plain.lines.map(asRead)];
    // Of an element that is kept out, what it says stands there as a text.
    const kept = given.filter((one) => one.slot === slot && keptOut(one)).map((one) => says(one) || 'Not readable');
    if (kept.length && is('drops the words of an element whose link is refused')) return [];
    if (kept.length) return [...elements.map(says), ...kept];
    if (!elements.length) return takenOut && slot === 'title' && is('leaves the place empty when the element is taken out') ? [] : [textAt(slot)];
    const words = elements.map((one) => (told ? says(one) : visible(one)));
    return is('shows the text beside the element') ? [textAt(slot), ...words] : words;
  };
  const saysLinkRefused = refused && !(titles.length && is('does not say that the link beside an element is refused'));
  const inRow = (told: boolean) => {
    const parts = reading.map((slot) => [...place(slot, told), ...(missingAt(slot) ? ['No value'] : [])]);
    if (is('puts the action before the title')) parts.unshift([plain.actionWord]);
    else if (is('puts the action before the state word')) parts.splice(1, 0, [plain.actionWord]);
    else parts.push([plain.actionWord]);
    return [...parts.flat(), saysLinkRefused ? 'link not allowed' : '', plain.refusedNote, plain.origin].filter(Boolean).join(' ');
  };
  const seen = inRow(false);
  const told = inRow(true);

  const around = is('puts its link around the element') && a.href !== undefined && titles.length > 0;
  const controls = shown.filter((one) => ['link', 'holder', 'button', 'field'].includes(one.kind)
    && !(one.kind === 'field' && is('keeps the keyboard off a field'))).map((one) => says(one) as string);
  const [ownLink, actionStop] = [plain.titleStop, plain.actionStop];
  let tabStops = [...ownLink, ...controls, ...actionStop];
  if (is('reaches the elements after the action')) tabStops = [...ownLink, ...actionStop, ...controls];
  if (is("reaches the action before the title's link")) tabStops = [...actionStop, ...ownLink, ...controls];

  const linkBeside = a.href !== undefined && titles.length > 0;
  const warned = (linkBeside && !is('drops the link beside an element without a warning'))
    || (hidden && titles.length > 0 && !is('does not warn about an element beside a hidden entry'))
    || missing || (titles.some(keptOut) && !is('does not warn about an element whose link is refused'))
    || (unread && is('warns about an element it cannot read although it has a name'));

  const expected = vector.expect as Record<string, unknown>;
  const list = (key: string) => (expected[key] as string[] | undefined) ?? [];
  const inOrder = (text: string, key: string) => {
    let from = 0;
    const found: string[] = [];
    for (const part of list(key)) {
      const at = text.indexOf(part, from);
      if (at < 0) break;
      found.push(part);
      from = at + part.length;
    }
    return found;
  };
  const link = shown.find((one) => one.kind === 'link' || one.kind === 'holder');

  return {
    ...plain.observed,
    elementsShown: shown.map((one) => one.id),
    elementsKept: shown.filter((one) => !(is('copies a badge into its place') && one.kind === 'badge')).map((one) => one.id),
    text: list('text').filter((part) => seen.includes(part)),
    textInOrder: inOrder(seen, 'textInOrder'),
    toldInOrder: inOrder(told, 'toldInOrder'),
    noText: list('noText').filter((part) => !seen.includes(part)),
    notTold: list('notTold').filter((part) => !told.includes(part) && !tabStops.some((name) => String(name).includes(part))),
    noElement: list('noElement').filter(() => !markup),
    tabStops,
    saysRefused: saysLinkRefused || plain.observed.saysRefused,
    followed: around ? a.href : link?.href ?? null,
    nested: around || plain.observed.nested,
    elementsClear: !is("lets the row's press area cover an element"),
    warned,
    saysMissing: missing,
    saysHidden: hidden && place('title', false).some(Boolean),
    focusKept: !is('loses the focus when the row draws again'),
  };
}

/** A right part that is built another way. It must pass every case too. */
export const rightKinds = ['a rounded action under a stretched title link', 'a compact row that ends in its action'] as const;
export type RightKind = (typeof rightKinds)[number];

/** What a right list, or one with a named fault, says when it holds no record (RL-5). */
function runList(vector: ConformanceVector, fault?: Sample): Record<string, unknown> {
  const is = (sample: Sample) => fault === sample;
  const steps = vector.steps as unknown as Array<{ do: string; list?: string; attributes?: Record<string, string>; records: number }>;
  const { attributes = {} } = steps[0];
  let role = 'group';
  let words = 0; // how often the words for nothing stand in the list
  steps.forEach(({ records }, i) => {
    const before = i > 0 ? steps[i - 1].records : null;
    if (records > 0) {
      if (!is('keeps the words for nothing beside a record')) words = 0;
      if (before !== 0 || !is('is no list again once a record comes')) role = 'list';
      return;
    }
    const emptied = before !== null && before > 0;
    const timesEmpty = steps.slice(0, i + 1).filter((one) => one.records === 0).length;
    words = is('says nothing of a list with no record') || (emptied && is('says nothing once the last record goes')) ? 0
      : is('says the words for nothing once more each time') ? timesEmpty : 1;
    role = is('calls a list with no record a list') || (emptied && is('stays a list once the last record goes')) ? 'list' : 'group';
  });
  const { records } = steps[steps.length - 1];
  return {
    emptyTimes: attributes.empty === undefined || is('says words of its own although the page gives some') ? 0 : words,
    saysNothingThere: words > 0,
    toldAs: role,
    toldName: records === 0 && is('leaves a list with no record without its name') ? '' : attributes.label ?? '',
  };
}

/** Inert witness inputs for the scheme fault, rather than an incomplete URL validator. */
const SCHEME_FAULT_ADDRESSES = new Set([
  'mailto:review@example.invalid', 'data:text/plain,review',
]);

/** What the contract has a driver read in the turn of a refusal or a hidden entry, without waiting. */
const AT_ONCE = ['noText', 'notTold', 'pressTitle', 'pressAction', 'followed'];

/** Whether a step refuses a link or hides an entry. */
function takesAway(step: unknown) {
  const { do: what, attributes = {}, properties = {} } = step as {
    do: string; attributes?: Record<string, string>;
    properties?: { actionLink?: false | { state?: string }; link?: false | { state?: string }; absence?: Absence };
  };
  const refused = (link?: false | { state?: string } | null) => link === false || link?.state === 'refused';
  return what === 'set' && ('action-refused' in attributes || 'link-refused' in attributes
    || refused(properties.actionLink) || refused(properties.link) || hides(properties.absence));
}

export function runVector(vector: ConformanceVector, fault?: Sample, kind?: RightKind): Record<string, unknown> {
  const observed = runSteps(vector, fault, kind);
  const late = fault === 'takes away what is refused or hidden only with the redraw' ? AT_ONCE
    : fault === 'keeps the link of a hidden title until the redraw' ? ['pressTitle'] : [];
  if (!late.length || !vector.steps.some(takesAway)) return observed;
  // At once such a part still has what it drew before.
  const before = runSteps({ ...vector, steps: vector.steps.filter((step) => !takesAway(step)) }, fault, kind);
  const stale = late.filter((key) => JSON.stringify(before[key]) !== JSON.stringify(observed[key]));
  return { ...observed, ...Object.fromEntries(stale.map((key) => [key, before[key]])) };
}

function runSteps(vector: ConformanceVector, fault?: Sample, kind?: RightKind): Record<string, unknown> {
  if (vector.steps[0].do === 'render-list') return runList(vector, fault);
  return 'elements' in vector.steps[0] ? runElements(vector, fault, kind) : runRow(vector, fault, kind).observed;
}

/** A row without elements of the page: what a driver would observe, and the parts that it is made of. */
function runRow(vector: ConformanceVector, fault?: Sample, kind?: RightKind) {
  interface Step {
    width: number;
    attributes: Record<string, string>;
    properties: { notes?: unknown[]; actionLink?: false | { state: string; href?: string }; absence?: Absence };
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
  const titleHidden = hides(step.properties.absence, is('hides a title only where the reason is the word hidden'));
  const hiddenWord = titleHidden && !is('leaves the place of a hidden title blank') ? 'Hidden' : '';
  const titleShown = titleHidden && !is('shows a hidden title') ? hiddenWord : a.title;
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

  const word = titleHidden && is('drops the action with a hidden title') ? '' : a.action ?? '';
  const refused = p.actionLink?.state === 'refused' && !is('links a refused address');
  const page = new URL('https://app.example/list');
  // A refused link comes without its address; the stand-in is what a part that links it anyway would use.
  const fromObject = p.actionLink?.state === 'absent' ? undefined
    : p.actionLink?.href ?? (p.actionLink?.state === 'refused' ? '/reviews/7'
      : is('uses action-href when a link object gives no address') ? a['action-href'] : undefined);
  const fallsBack = refused && is('falls back to the other address when one is refused');
  let address = p.actionLink && !fallsBack ? fromObject : a['action-href'];
  if (p.actionLink && is('takes action-href over actionLink')) address = a['action-href'] ?? address;
  const resolved = address === undefined ? undefined : new URL(address, page);
  const web = resolved !== undefined && (resolved.protocol === 'http:' || resolved.protocol === 'https:');
  // An address object says where it leads, also on the page's own site (RV-7).
  const object = (p.actionLink as { kind?: string } | undefined)?.kind === 'address'
    && !is('shows no origin for an address object on the same site');
  const away = web && (resolved.origin !== page.origin || object);
  const user = web && (resolved.username !== '' || resolved.password !== '');
  const linked = word !== '' && address !== undefined && (!refused || fallsBack)
    && (!user || is('links an address with a user name')
      || (resolved!.username === '' && is('links an address with a password alone')))
    && (web || is('links a script address')
      || (is('blocks script addresses only') && SCHEME_FAULT_ADDRESSES.has(address)))
    && !(p.actionLink?.state === 'resolved' && is('makes no link from a link object'))
    && !(away && is('refuses another site'));
  const dead = !linked && ((is('draws a button that leads nowhere') && (word !== '' || address !== undefined))
    || (refused && is('draws a button for a refused action')));
  const hidden = narrow && is('hides the action on a narrow screen');
  // The name is made from the title as it is shown, so a hidden one is not in it.
  const named = is('names the action after a title that is hidden') ? a.title : titleShown;
  const stop = is('names the action by its word alone') ? word : `${word}: ${a['action-of'] ?? named}`;
  const shown = is('shows the long name instead of the word') ? stop : word;
  const droppedRefusal = refused && is('drops a refused action without a word');
  // A text address that may not be linked is a refused one (RV-8).
  const barred = !p.actionLink && word !== '' && address !== undefined && !linked && (!web || user);
  const barredSaid = barred && !is('drops the word of an address it will not link');
  const wordShown = linked || barredSaid || (refused && !droppedRefusal) || (word !== '' && is('shows the word without an address'));

  const titleStop = a.href && !is('shows the title without its link') && (!titleHidden || is('keeps the link of a hidden title')) ? [titleShown] : [];
  const actionStop = (linked && !hidden) || dead ? [stop] : [];
  let tabStops = [...titleStop, ...actionStop];
  if (is("reaches the action before the title's link")) tabStops = [...tabStops].reverse();

  const parts = [titleShown, ...lines, a.state ?? '', a.end ?? '', wordShown && !hidden ? shown : ''];
  if (is('puts the action before the title')) parts.unshift(parts.pop() as string);
  if (is('puts the action before the state word')) parts.splice(1, 0, parts.pop() as string);
  const refusedNote = (refused && !fallsBack && !droppedRefusal) || barredSaid ? 'link not allowed' : '';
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
  const observed: Record<string, unknown> = {
    lines,
    lineCount: lines.filter(Boolean).length,
    unreadableLines: lines.filter((line) => line === 'Not readable').length,
    text: list('text').filter((part) => text.includes(part)),
    textInOrder,
    noText: list('noText').filter((part) => !text.includes(part)),
    notTold: list('notTold').filter((part) => ![text, ...tabStops].some((one) => one.includes(part))),
    noElement: list('noElement').filter(() => !is('reads a note line as markup')),
    tabStops,
    actionWords: wordShown ? shown : '',
    actionPieces: is('names the action piece as a link too') ? ['action', 'link'] : ['action'],
    rowPressIsLink: !is('follows the title from a script on the row'),
    // Without a link a press follows nothing.
    pressTitle: titleStop.length ? a.href : null,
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
  return { observed, lines, hiddenWord, titleStop, actionStop, refusedNote, origin, actionWord: wordShown && !hidden ? shown : '' };
}
