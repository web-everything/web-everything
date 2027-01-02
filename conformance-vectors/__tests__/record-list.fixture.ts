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
  'does not look again into an element that was changed', 'takes null for a refused link',
  'keeps an element without a link out where the link is refused', 'does not take false for a refused link beside an element',
  'hides a title only where the reason is the word hidden',
  'hides the value of a tile only where the reason is the word hidden',
  'does not take a refused link object beside an element', 'takes one mark of decoration for the whole place',
  'calls an image with an empty alt missing',
  'keeps the keyboard off a field', 'loses the focus when the row draws again',
  'drops the word of an address it will not link', 'links an address with a user name',
  'links an address with a password alone',
  'keeps a refused address in a tooltip', 'keeps the user name or password of a refused address in a tooltip',
  'keeps a group heading hidden once it was', 'shows a group heading that is hidden from the start',
  'leaves a group without a name', 'draws and tells the records last first',
  'shows no origin for an address object on the same site',
  // A tile that opens, and the page's element in its note (RL-15, RL-16).
  'makes no link in a tile', 'names the link of a tile by its value alone', 'names the link of a tile by its label alone',
  'takes the partial count and the note into the name of the link', 'leaves the tone word out of the name of the link',
  'puts the tone word before the label', 'leaves a missing label out of the name of the link',
  'links a missing value', 'links a hidden value', 'takes a zero for a missing value', 'does not say that a tile lacks something',
  'takes href over link in a tile', 'takes link-refused over link in a tile', 'takes an absent link for href',
  'follows the link of a tile from a script', 'follows another tile from a press on a tile',
  'does not follow a press on the value', 'makes a small link in a tile', 'marks a tile that opens by colour alone',
  'marks every tile alike, or none of them', 'marks every tile once one of the set opens',
  "lays the tile's link over a button that draws no box of its own", 'opens the tile from a press on a button of the page',
  "moves the focus into the note when the tile's link goes", 'loses the focus on a redraw inside a shadow root of the page',
  "removes an element that the page takes out of the note's place", 'keeps the note text away once the element has left',
  "keeps showing an element that the page took out of the note's place", 'puts the link around the whole tile',
  "covers the page's link with the tile's link", "reaches the note's controls before the value's link",
  'hides the note element with a hidden value', 'keeps a link in the note out where the value is refused',
  'warns about a link in the note where the value is refused', 'moves the focus to another link when the link goes',
  'loses the focus to the top of the page when the link goes', 'loses the focus when a tile draws again',
  'moves the focus to the first link when a tile draws again', 'does not warn that a tile link names another address',
  'says where a tile leads to the eye only', 'shows the partial count after the note',
  'says a link is refused where it is not', 'takes the value away where a tile does not open', 'shows a hidden value',
  'leaves the place of a hidden value blank', 'links a zero that has no address', 'leaves out the element in the note',
  'warns about an element beside a hidden value', 'keeps a link in the note out where the value has no link',
  'puts a link around the tile to where its note leads',
  'trusts the address of a resolved link object', 'gives the partial count of a hidden figure',
  'draws no partial count on a tile',
  'copies a link or a button of the note into its place',
  'builds the links and buttons of the note anew when a tile draws again',
  // The row that is open (RL-17).
  'does not read current', 'does not follow a current that comes later', 'keeps the mark when current is taken away',
  'marks every row as current', 'marks only the first of two current rows', "marks the row instead of the title's link",
  "marks the row beside the title's link", "marks the action's link too",
  'marks the action where the title has no link', 'marks nothing where the title has no link',
  "puts the mark on the page's title element", 'decides where the mark goes by the address it was given',
  'leaves the mark where it first stood', 'keeps the row marked beside a link that comes later',
  'calls the current row the current page', 'calls the current row selected',
  'marks the current row by colour alone', 'gives the current row no sign that is seen',
  'does not tell of two current rows', 'tells of every current row', 'tells of two rows while the current one moves',
  'does not see a second current row that comes later', 'moves the focus to the current row',
  'scrolls to the current row', 'says that a row is current', 'sends an event when current changes',
  'draws a row anew when current changes', 'draws the title link of a changed row anew where it has not the focus',
  'marks the first row while none is current',
  "takes the page's title element out of the current row",
  'takes a current of false for current', 'takes only an empty current for current',
  'takes only an empty current or true for current', 'counts a current of false among the current rows',
  'has no current property', 'does not write over a current of false when the property is set to true',
  'marks from the property and writes no attribute', 'keeps the mark when the property is set to false',
  'leaves a current of false when the property is set to false',
  'reads the current property as true wherever the attribute is there',
  'reads the current property only from what a script set',
  // RL-13: where `end` stands
  'puts the end under the note on a narrow screen', 'puts the end under the note at every width',
  'puts the end under the note where the page reads from right to left',
  'keeps the end beside the title and cuts it where it does not fit',
  'keeps the end beside the title and lets the row scroll sideways where it does not fit',
  'keeps the note on one line to keep the end in its place', 'reads the end before the note',
  // RL-13: the state word on the title's line
  'puts the end under the note whenever there is a state',
  'draws the state word under the title instead of on its line',
  "measures the title's line without the state",
  "measures the title's line without the page's state element",
  'cuts the state word to keep the end beside the title',
  'cuts the end short wherever there is a state', 'cuts the state word short wherever there is an end',
  'lets the row scroll sideways wherever there is a state',
  'leaves out the state to keep the end beside the title',
  // RL-17: no word moves
  "moves the open row's words to make room for the edge", 'moves the words of every row once one is open',
  'lets a cutting list cut off part of the edge', 'draws the edge beside a row although it has padding',
  'makes words give way wherever a row has no padding', 'makes words give way wherever the list cuts off',
  'tells of words that give way each time another row is opened', 'moves the words of the open row and tells nobody',
  'leaves the words moved once the row is no longer open',
  // RL-17: the open row is not lifted
  'lifts the open row above what the page lays over it',
  "lets the open row's press area reach over what the page lays over it",
  "draws the open row's edge over what the page lays over it",
  'keeps the tone of a row with a hidden title',
  'says the tone of a hidden title to assistive technology',
  'draws the shape of the tone of a row with a hidden title',
  'keeps the tone of a hidden title in a tooltip',
  'drops the tone of a row with a missing title',
  'drops the tone of state words beside a hidden title',
  "drops the tone beside the page's state element where the title is hidden",
  'takes a silent state element for state words', 'says no tone beside a silent state element',
  'does not take the name of a state element for state words',
  "keeps a hidden title's tone beside any words of the page",
  // Every record, a group with records, a list of texts, the control for more (RL-1, RL-3, RL-6 to RL-9).
  'sorts the records it is given', 'shows two records that are alike once', 'leaves out a record that has a tone',
  'leaves out a record that lacks a value or a name', 'draws the records in another order than it tells them',
  'tells the records in another order than it draws them', 'names each item of a list',
  'leaves a list with records without its name', 'calls a list or tile set with records a group',
  'calls a set of tiles with records a group', 'says the words for nothing beside records',
  'has words of its own for nothing in a record list only',
  'does not say how many texts are not listed', 'says how many are not listed only beside a listed text',
  'calls a list of texts empty although some are not listed', 'says how many are not listed although all are',
  'drops a text it cannot show', 'writes a text it cannot show as it comes', 'says after the others that it cannot show a text',
  'takes a number not listed that it cannot read for none', 'writes a number not listed that it cannot read as a number',
  'writes how many are not listed as one more listed text',
  'writes no heading for a group with records', 'takes the count into the heading',
  'writes every group heading at level three', 'writes a heading at level two where no level is given',
  'holds the rows of a group in no list', 'writes the count alone when a limit cut the group',
  'writes shown of count although nothing was cut',
  'draws no button when a limit cut records', 'draws a link in place of the button', 'names the button without the number',
  'names the button without the list', 'names a list that was not given', 'offers the button when nothing was cut',
  'drops the button when the count cannot be read', 'takes a count it cannot read for none',
  'writes a count it cannot read as a number', 'puts the button into the list it belongs to',
  'takes the button away once it is pressed', 'moves the button into the list once it is pressed',
  'sends an event that stays inside its shadow root', 'sends a detail with the event', 'sends the event twice for one press',
  'sends an event of another name',
  // The tone beside a state element, and the action of a row without a title (RL-14, RL-11).
  'marks the tone beside a state element by colour alone', 'draws no tone beside a state element',
  'names the action of a row without a title after nothing',
  // What a figure stands on (RL-18).
  'takes no bound', 'says at least for at most', 'says the bound after the number', 'says the bound to the eye only',
  'leaves the bound out of the name of the link', 'takes no basis', 'says every kind of figure is estimated',
  'puts the basis before the number', 'says the basis to the eye only', 'leaves the basis out of the name of the link',
  'puts the tone word before the basis', 'takes the span into the name of the link',
  'takes the age into the name of the link', 'takes all that it adds into the name of the link',
  'takes no span', 'writes one of a unit as many', 'says a span of hours as days', 'says a span as a time ahead',
  'leaves out the last day of a span', 'reads a mixed span by its first part', 'takes a span of nothing',
  'turns the two days of a span round', 'drops a span it cannot read', 'drops a word it cannot read',
  'drops the number beside a word it cannot read', 'takes no moment of the count',
  'says the age of the group in every tile', 'keeps the age it first said', 'counts an old age in days for ever',
  'says nothing of a moment that tells nothing', 'says a moment ahead as an age to come',
  'reads a moment without a zone', 'takes no full', 'leaves the day out of the exact time',
  'takes the clock for a moment that is not given', 'takes no forecast', 'says today and tomorrow',
  'writes a near moment as its day', 'writes a later moment to the hour', 'cuts the hour instead of rounding it',
  'writes a near moment to the hour beside a wide range', "writes days and hours in UTC", 'moves a day by the zone',
  'drops the range', 'leaves out a range with one end', 'turns a range round',
  'leaves out a range that does not hold the likely day', 'leaves out the day a forecast was made',
  'lets a forecast count over the value', 'does not tell of a value beside a forecast',
  'says nothing of a forecast without a likely day',
  'says nothing of a forecast without the day it was made', 'says the settings of a hidden value',
  'keeps the settings of a hidden value in a tip', 'says the bound of a missing value',
  'says the basis of a missing value', 'drops the span and the age with a missing value',
  'adds its words beside a text at the end', "adds its words beside the page's element at the end",
  'adds its words in a story', 'takes no settings on a row', 'calls a figure estimated where nothing is given',
  'keeps a setting that is taken away', 'keeps its English words on every page',
  'writes days and ages in English on every page', 'cuts the words that do not fit',
  'scrolls sideways where the words do not fit', 'writes the number smaller than the words',
  'puts the words in the other order from right to left', 'says the span before the partial count',
  'says the age before the span', 'puts the note before what it adds',
  'adds its words to a row without an end', 'tells of every forecast', 'gives a forecast no link',
  // Rows in two lists and in groups (RL-17).
  'counts the current rows of the whole page', 'keeps one current row on a page',
  'takes current from the rows of other lists when it is given', 'reads no current on a row in a group',
  'counts no current row that is in a group',
  // Something set on a group later (RV-16).
  'loses the focus when a group draws again', 'gives the focus to the group when it draws again',
  'draws the rows of a group anew', 'announces that a group was drawn again',
  // A field of the page over a redraw (RL-14, RV-18).
  "builds the page's field anew over a redraw", 'empties a field of the page at a redraw',
  'loses the focus of a field when the row draws again', 'empties a field that is given again for its place',
  'empties a field that moves to another place', 'loses the focus of a field that moves',
  'leaves a moved element where it was', 'lets nothing be typed in a field of the page',
  'lets no field of the page keep the focus', 'lets no row of a group keep the focus',
  // A hidden heading or value that stays somewhere (RV-1, RV-16).
  'keeps the old heading of a hidden group as its name',
  'keeps the old heading of a hidden group in a tooltip until the redraw',
  'takes the added words of a hidden value away only with the redraw',
  'says a warning beside a partial count', 'says the tone word twice beside the value',
  'writes a new heading into a hidden group', 'drops a heading set while the group is hidden',
  'writes a heading set while hidden until the redraw',
  'writes a hidden group heading at level two', 'leaves out the last row of a group where nothing was cut',
  // A forecast, an age, and a row's settings (RL-18).
  'calls an unreadable likely day missing', 'calls a likely day that is not given unreadable',
  'leaves the year out of an old day of another year', 'takes a forecast on a row only beside an end',
  'lets a forecast stand in place of a text at the end', 'reads the settings of a row only when it connects',
  'rounds an age to the nearest unit', 'takes a moment only for the likely day',
  'takes the days of a range and of the making as they are in UTC',
  'does nothing on a press when the count cannot be read',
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
  /** The elements that the page has put a link into after the row was drawn. */
  const addedLinks = new Set<string>();
  /** What the reader typed in each field of the page, and the element that has the keyboard focus. */
  const typed = new Map(first.elements.filter((one) => one.kind === 'field').map((one) => [one.id, '']));
  let inFocus: string | null = null;
  /** The fields that a faulty part has built anew. */
  const rebuilt = new Set<string>();
  for (const step of later) {
    if (step.do === 'type') {
      if (!is('lets nothing be typed in a field of the page')) typed.set(step.element!, step.words!);
      if (!is('lets no field of the page keep the focus')) inFocus = step.element!;
    }
    if (step.do === 'set' && !is('keeps its first drawing when something is set later')) {
      for (const { element, slot } of (step as { give?: { element: string; slot: Element['slot'] }[] }).give ?? []) {
        const moves = given.some((one) => one.id === element && one.slot !== slot);
        if (moves && is('leaves a moved element where it was')) continue;
        given = given.map((one) => (one.id === element ? { ...one, slot } : one));
        if (typed.has(element) && is(moves ? 'empties a field that moves to another place' : 'empties a field that is given again for its place')) {
          typed.set(element, '');
        }
        if (moves && inFocus === element && is('loses the focus of a field that moves')) inFocus = null;
      }
      for (const id of typed.keys()) {
        if (is("builds the page's field anew over a redraw")) rebuilt.add(id);
        if (is('empties a field of the page at a redraw') || rebuilt.has(id)) typed.set(id, '');
        if (inFocus === id && (rebuilt.has(id) || is('loses the focus of a field when the row draws again'))) inFocus = null;
      }
    }
    if (step.do === 'reword') given = given.map((one) => (one.id === step.element ? { ...one, words: step.words } : one));
    if (step.do === 'unmark' && !is('keeps quiet when the mark of decoration goes')) {
      given = given.map((one) => (one.id === step.element ? { ...one, decoration: false } : one));
    }
    if (step.do === 'add-link') {
      const { href } = step as { href?: string };
      given = given.map((one) => (one.id === step.element ? { ...one, kind: 'holder', href } : one));
      addedLinks.add(step.element!);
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
    || (one.kind === 'closed' && !is('shows a closed element where the link is refused'))
    || is('keeps an element without a link out where the link is refused'))
    && !is('shows an element with a link where the link is refused')
    && !(addedLinks.has(one.id) && is('does not look again into an element that was changed'));
  const beside = is('shows an element beside a hidden entry');
  const shown = placed.filter((one) => !keptOut(one) && !(hidden && one.slot === 'title' && !beside)
    && !(one.kind === 'closed' && is('takes out an element it cannot read'))
    && !(marked(one) && is('takes out a decoration')));
  /** The order in which the row is seen and told. */
  const reading = is('places the elements as the page added them') ? [...order].reverse()
    : is('reads the end before the note') ? (['title', 'end', 'note', 'state'] as const) : order;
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

  const endWords = given.filter((one) => one.slot === 'end').map((one) => one.words ?? '').join(' ') || a.end;
  const stateElements = given.filter((one) => one.slot === 'state');
  const stateText = stateElements.length ? stateElements.map((one) => one.words ?? '').join(' ') : a.state ?? '';
  const { scrolls, ...endStands } = endFacts(
    drawn as unknown as { width: number; direction?: string }, attributes.title ?? '', endWords, a.note ?? '', fault,
    stateText, stateElements.length > 0,
  );

  return {
    ...plain.observed,
    ...endStands,
    sideScroll: plain.observed.sideScroll === true || scrolls,
    elementsShown: shown.map((one) => one.id),
    elementsKept: shown.filter((one) => !(is('copies a badge into its place') && one.kind === 'badge') && !rebuilt.has(one.id))
      .map((one) => one.id),
    typed: [...typed.values()],
    elementFocused: inFocus,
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
    saysHidden: hidden && !is('shows a hidden title') && place('title', false).some(Boolean),
    focusKept: !is('loses the focus when the row draws again'),
  };
}

/** A right part that is built another way. It must pass every case too. */
export const rightKinds = [
  'a rounded action under a stretched title link', 'a compact row that ends in its action',
  'a tile whose name sets the tone word off by a blank alone', 'a tile that says a missing label in other words in the name',
  'a driver that reads a followed address in full',
  'a part that tells the developer twice of a value beside a forecast',
  'a tile that shows its tone as a word beside the value', 'a part that names its pieces by ids of its own',
  'a group that draws the link of a row without the focus anew',
] as const;
export type RightKind = (typeof rightKinds)[number];

/** A record of a list, as the part draws and tells it. */
interface Entry { name: string | null; tone?: string; lacks: boolean; unreadable: boolean; given: string }

/**
 * What a right list, tile set, group or list of texts, or one with a named fault, shows and tells (RL-1, RL-3, RL-5 to
 * RL-7).
 */
function runList(vector: ConformanceVector, fault?: Sample, kind?: RightKind): Record<string, unknown> {
  const is = (sample: Sample) => fault === sample;
  const steps = vector.steps as unknown as Array<{
    do: string; list?: string; attributes?: Record<string, string>; records: number; entries?: unknown[];
  }>;
  const { attributes: givenAttributes = {}, list, entries: listed } = steps[0]!;
  // What the page sets on a group after it is drawn, and where it had put the focus (RV-16).
  const later = (is('keeps its first drawing when something is set later') ? [] : steps.filter((one) => one.do === 'set-list'));
  let hiddenThen = hides((steps[0] as { properties?: { absence?: Absence } }).properties?.absence);
  let headingSetWhileHidden: string | undefined;
  /** Each of them: a driver reads after every one, before the part has drawn again. */
  const headingsSetWhileHidden: string[] = [];
  let attributes: Record<string, string> = givenAttributes;
  for (const one of later) {
    const { properties = {} } = one as { properties?: { absence?: Absence } };
    if ('absence' in properties) hiddenThen = hides(properties.absence);
    const next: Record<string, string> = { ...one.attributes };
    if (hiddenThen && next.heading !== undefined) {
      headingSetWhileHidden = next.heading;
      headingsSetWhileHidden.push(next.heading);
      if (is('drops a heading set while the group is hidden')) delete next.heading;
    }
    attributes = { ...attributes, ...next };
  }
  // The last one that was set counts, also when it is set back to nothing.
  const absence = [steps[0]!, ...later].map((one) => (one as { properties?: { absence?: Absence } }).properties ?? {})
    .filter((one) => 'absence' in one).at(-1)?.absence;
  const hidden = (is('keeps a group heading hidden once it was') && later.some((one) => hides((one as { properties?: { absence?: Absence } }).properties?.absence)))
    || (!(is('shows a group heading that is hidden from the start') && !later.length) && hides(absence, is('hides a title only where the reason is the word hidden')));
  const focused = (steps.find((one) => one.do === 'focus-row') as { row?: number } | undefined)?.row;
  const more = attributes.more;
  const notListed = Number(more ?? 0);
  const unknownMore = !Number.isFinite(notListed);
  let role = 'group';
  let words = 0; // how often the words for nothing stand in the list
  /** The steps that say how many records there are. */
  const held = steps.filter((one) => one.records !== undefined);
  held.forEach(({ records }, i) => {
    const before = i > 0 ? held[i - 1]!.records : null;
    if (records > 0) {
      if (!is('keeps the words for nothing beside a record')) words = 0;
      if (is('says the words for nothing beside records')) words = 1;
      if (before !== 0 || !is('is no list again once a record comes')) role = 'list';
      if (is('calls a list or tile set with records a group')
        || (list === 'tiles' && is('calls a set of tiles with records a group'))) role = 'group';
      return;
    }
    const emptied = before !== null && before > 0;
    const timesEmpty = held.slice(0, i + 1).filter((one) => one.records === 0).length;
    words = is('says nothing of a list with no record') || (emptied && is('says nothing once the last record goes')) ? 0
      : is('says the words for nothing once more each time') ? timesEmpty : 1;
    // Texts that are not listed are something.
    if (more !== undefined && !is('calls a list of texts empty although some are not listed')) words = 0;
    if (attributes.empty === undefined && list !== 'list' && is('has words of its own for nothing in a record list only')) words = 0;
    role = is('calls a list with no record a list') || (emptied && is('stays a list once the last record goes')) ? 'list' : 'group';
  });
  const { records } = held[held.length - 1]!;

  const read = (one: unknown, i: number): Entry => {
    const given = JSON.stringify(one);
    if (list === 'items') {
      const text = typeof one === 'string' ? one : is('writes a text it cannot show as it comes') ? String(one) : null;
      return { name: text, lacks: text === null, unreadable: text === null, given };
    }
    const a = (one ?? { [list === 'tiles' ? 'label' : 'title']: `Record ${i + 1}` }) as Record<string, string>;
    const name = (list === 'tiles' ? a.label : a.title) ?? null;
    return { name, tone: a.tone, lacks: name === null || (list === 'tiles' && !a.value), unreadable: false, given };
  };
  let drawn = (listed ?? Array.from({ length: records }, () => null)).map(read);
  if (is('drops a text it cannot show')) drawn = drawn.filter((one) => !one.unreadable);
  if (is('says after the others that it cannot show a text')) {
    drawn = [...drawn.filter((one) => !one.unreadable), ...drawn.filter((one) => one.unreadable)];
  }
  if (is('sorts the records it is given')) drawn = [...drawn].sort((a, b) => (a.name ?? '~').localeCompare(b.name ?? '~'));
  if (is('shows two records that are alike once')) {
    drawn = drawn.filter((one, i) => drawn.findIndex((other) => other.given === one.given) === i);
  }
  if (is('leaves out a record that has a tone')) drawn = drawn.filter((one) => !one.tone);
  if (is('leaves out a record that lacks a value or a name')) drawn = drawn.filter((one) => !one.lacks);
  if (is('draws and tells the records last first')) drawn = [...drawn].reverse();
  if (is('leaves out the last row of a group where nothing was cut') && list === 'group'
    && attributes.shown === attributes.count) drawn = drawn.slice(0, -1);
  const names = drawn.map((one) => one.name);
  const shownNames = is('draws the records in another order than it tells them') ? [...names].reverse() : names;
  const toldNames = is('tells the records in another order than it draws them') ? [...names].reverse() : names;

  // What a list of texts says after them, of those that are not listed (RL-7).
  let after = notListed > 0 ? (drawn.length ? `and ${more} more` : `${more} not shown`) : '';
  if (unknownMore) {
    after = is('takes a number not listed that it cannot read for none') ? ''
      : is('writes a number not listed that it cannot read as a number') ? 'and NaN more' : 'and an unknown number more';
  }
  if (is('does not say how many texts are not listed')) after = '';
  if (!drawn.length && is('says how many are not listed only beside a listed text')) after = '';
  if (list === 'items' && more === undefined && is('says how many are not listed although all are')) after = 'and 0 more';

  // The heading of a group and the count beside it (RL-3).
  const { count, shown } = attributes;
  const cut = shown !== undefined && Number(shown) < Number(count);
  const countShown = count === undefined ? ''
    : (cut && !is('writes the count alone when a limit cut the group'))
      || (!cut && shown !== undefined && is('writes shown of count although nothing was cut')) ? `${shown} of ${count}` : count;
  const headless = records > 0 && is('writes no heading for a group with records');
  // A hidden heading is said to be hidden in its place (RL-4).
  const headingWords = !hidden || is('shows a hidden title') ? attributes.heading ?? ''
    : is('leaves the place of a hidden title blank') ? '' : 'Hidden';
  const heading = headless ? '' : [headingWords, is('takes the count into the heading') ? countShown : '']
    .filter(Boolean).join(' ');
  const level = attributes['heading-level'];
  const headingLevel = headless ? null : hidden && is('writes a hidden group heading at level two') ? 2
    : is('writes every group heading at level three') ? 3
    : level === undefined ? (is('writes a heading at level two where no level is given') ? 2 : 3) : Number(level);

  const written = !hidden ? ''
    : is('writes a new heading into a hidden group') ? headingSetWhileHidden ?? ''
      : is('writes a heading set while hidden until the redraw') ? headingsSetWhileHidden.join(' ') : '';
  const seen = [heading, written, countShown, ...shownNames.map((name) => name ?? 'Not readable'), after].join(' ');
  /** The old heading, where a faulty part leaves it as the name of the hidden group. */
  const oldName = hidden && is('keeps the old heading of a hidden group as its name') ? givenAttributes.heading ?? '' : '';
  const told = [seen, oldName].join(' ');
  const expected = vector.expect as Record<string, unknown>;
  const wanted = (key: string) => (expected[key] as string[] | undefined) ?? [];
  return {
    emptyTimes: attributes.empty === undefined || is('says words of its own although the page gives some') ? 0 : words,
    saysNothingThere: words > 0,
    toldAs: role,
    toldName: (records === 0 && is('leaves a list with no record without its name'))
      || (records > 0 && is('leaves a list with records without its name')) ? '' : attributes.label ?? '',
    recordsShown: after && is('writes how many are not listed as one more listed text') ? [...shownNames, after] : shownNames,
    recordsTold: toldNames,
    itemNames: drawn.map((one) => (is('names each item of a list') ? one.name ?? 'item' : null)),
    unreadableItems: drawn.filter((one) => one.unreadable).length,
    wordsAfter: after !== '',
    saidAfter: wanted('saidAfter').filter((part) => after.includes(part)),
    noText: wanted('noText').filter((part) => !seen.includes(part)),
    headingName: heading,
    groupName: is('leaves a group without a name') ? null : oldName || heading || null,
    groupNamedAsHeading: heading !== '' && oldName === '' && !is('leaves a group without a name'),
    nowhere: wanted('nowhere').filter((part) => !told.includes(part)),
    headingLevel,
    rowsToldAs: records > 0 && !is('holds the rows of a group in no list') ? 'list' : null,
    countShown,
    ...setLaterFacts(),
  };

  /** Where the focus stood and stands, whether the rows are the same ones, and what was said (RV-16). */
  function setLaterFacts() {
    const redrawn = later.length > 0;
    const anew = redrawn && is('draws the rows of a group anew');
    const toGroup = redrawn && is('gives the focus to the group when it draws again');
    const lost = anew || (redrawn && is('loses the focus when a group draws again'));
    const stood = focused === undefined || is('lets no row of a group keep the focus') ? 'page' : ['link', focused];
    const beforeTheLast = () => runList({
      ...vector, expect: {}, steps: vector.steps.slice(0, vector.steps.findLastIndex((one) => (one as { do: string }).do === 'set-list')),
    } as ConformanceVector, fault, kind);
    /** As the contract has a driver read it after a `set-list`: the rows, which are the page's, and not their links. */
    const driverNodesKept = (found: { rows: boolean; links: boolean }) => found.rows;
    const linkAnew = redrawn && kind === 'a group that draws the link of a row without the focus anew';
    return {
      // Only where a case asks for it: reading it draws the group once more.
      ...('headingNameBefore' in expected ? { headingNameBefore: beforeTheLast().headingName } : {}),
      focusBefore: stood,
      focusOn: stood === 'page' ? 'page' : toGroup ? 'part' : lost ? 'page' : stood,
      nodesKept: driverNodesKept({ rows: !anew, links: !anew && !linkAnew }),
      said: redrawn && is('announces that a group was drawn again') ? [headingWords] : [],
      notTold: wanted('notTold').filter((part) => !told.includes(part)),
      saysHidden: hidden && headingWords === 'Hidden',
    };
  }
}

/** What a right control for the records a limit cut, or one with a named fault, shows and sends (RL-8, RL-9). */
function runMore(vector: ConformanceVector, fault?: Sample): Record<string, unknown> {
  const is = (sample: Sample) => fault === sample;
  const [first, ...later] = vector.steps as unknown as [{ do: string; attributes: Record<string, string> }, ...{ do: string }[]];
  const { count, of } = first.attributes;
  const number = Number(count);
  const unknown = !Number.isFinite(number);
  const offered = unknown ? !is('drops the button when the count cannot be read')
    : number > 0 ? !is('draws no button when a limit cut records') : is('offers the button when nothing was cut');
  const said = !unknown ? count : is('takes a count it cannot read for none') ? '0'
    : is('writes a count it cannot read as a number') ? 'NaN' : 'an unknown number of';
  const where = of === undefined ? (is('names a list that was not given') ? 'in undefined' : '')
    : is('names the button without the list') ? '' : `in ${of}`;
  const full = ['Show', is('names the button without the number') ? '' : said, 'more', where].filter(Boolean).join(' ');
  const button = offered && !is('draws a link in place of the button');
  const name = button ? full : '';
  const pressed = button && later.some((step) => step.do === 'press')
    && !(unknown && is('does nothing on a press when the count cannot be read'));
  const sent = is('sends an event of another name') ? 'show-more' : 'record-more';
  const events = !pressed || is('sends an event that stays inside its shadow root') ? []
    : is('sends the event twice for one press') ? [sent, sent] : [sent];
  const expected = vector.expect as Record<string, unknown>;
  const wanted = (key: string) => (expected[key] as string[] | undefined) ?? [];
  return {
    // Read before the press and after it: two readings that differ give null.
    buttonCount: pressed && is('takes the button away once it is pressed') ? null : button ? 1 : 0,
    nameHolds: wanted('nameHolds').filter((part) => name.includes(part)),
    nameLacks: wanted('nameLacks').filter((part) => !name.includes(part)),
    buttonOutsideList: !button || (pressed && (is('takes the button away once it is pressed') || is('moves the button into the list once it is pressed'))) ? null
      : !is('puts the button into the list it belongs to'),
    events,
    eventDetails: events.map(() => (is('sends a detail with the event') ? { of } : null)),
  };
}

/** Inert witness inputs for the scheme fault, rather than an incomplete URL validator. */
const SCHEME_FAULT_ADDRESSES = new Set([
  'mailto:review@example.invalid', 'data:text/plain,review',
]);

/** What an address, read against the page, lets a part do with it (RV-6, RV-7). */
function addressFacts(address: string, asObject: boolean, fault?: Sample) {
  const is = (sample: Sample) => fault === sample;
  const page = new URL('https://app.example/list');
  const resolved = new URL(address, page);
  const web = resolved.protocol === 'http:' || resolved.protocol === 'https:';
  // An address object says where it leads, also on the page's own site (RV-7).
  const away = web && (resolved.origin !== page.origin
    || (asObject && !is('shows no origin for an address object on the same site')));
  const user = web && (resolved.username !== '' || resolved.password !== '');
  const linkable = (web || is('links a script address')
    || (is('blocks script addresses only') && SCHEME_FAULT_ADDRESSES.has(address)))
    && (!user || is('links an address with a user name')
      || (resolved.username === '' && is('links an address with a password alone'))) && !(away && is('refuses another site'));
  return { web, user, away, linkable, origin: web ? resolved.origin : '' };
}

type TileLink = false | null | string | { kind?: string; state: string; href?: string; flag?: string };
interface TileStep {
  do: string;
  attributes: Record<string, string | null>;
  properties: { link?: TileLink; absence?: Absence; coverage?: { used: number; of: number; missing: number } };
  elements: Element[];
  ahead: Record<string, string>[];
  behind: Record<string, string>[];
}

/** One tile as a right part, or a part with one named fault, draws it. */
function drawTile(
  attributes: Record<string, string>, properties: TileStep['properties'], elements: Element[], fault?: Sample,
  kind?: RightKind,
) {
  const is = (sample: Sample) => fault === sample;
  const a = attributes;
  const markup = (text: string) => (is('reads a text of the page as markup') ? withoutTags(text) : text);

  let given = properties.link ?? undefined;
  if (is('takes href over link in a tile') && a.href !== undefined) given = undefined;
  if (is('takes link-refused over link in a tile') && 'link-refused' in a) given = false;
  if (given === false && is('takes false for no link given')) given = undefined;

  let refused = false;
  let address: string | undefined;
  let object = false;
  let flag = false;
  if (given === false) refused = true;
  else if (given === undefined) {
    if ('link-refused' in a && !is('does not know the attribute that refuses')
      && !(is('shows no refusal where there is no address') && a.href === undefined)) refused = true;
    else address = a.href;
  } else if (typeof given === 'string') address = given;
  else if (given.state === 'refused') refused = true;
  else if (given.state === 'absent') address = is('takes an absent link for href') ? a.href : undefined;
  else {
    address = given.href;
    object = given.kind === 'address';
    flag = given.flag === 'text-names-another-address';
  }
  const noteLink = elements.find((one) => one.kind === 'link');
  const fromNote = is('puts a link around the tile to where its note leads') && address === undefined && !refused && noteLink;
  if (fromNote) address = noteLink.href;
  if (is('links a zero that has no address') && a.value === '0' && address === undefined) address = '/tasks/open';
  // A refused link comes without its address; the stand-in is what a part that links it anyway would use.
  const fallsBack = refused && is('falls back to the other address when one is refused') && a.href !== undefined;
  if (refused && (is('links a refused address') || fallsBack || is('leaves a refused address clickable'))) {
    address = a.href ?? '/tasks/open';
  }

  const hidden = hides(properties.absence, is('hides the value of a tile only where the reason is the word hidden'));
  const zeroLost = is('takes a zero for a missing value') && a.value === '0';
  const missing = !hidden && (a.value === undefined || a.value === '' || zeroLost);
  const hasValue = !hidden && !missing;
  const missingWords = is('does not say that a tile lacks something') ? '' : 'No value';
  const hiddenWords = is('leaves the place of a hidden value blank') ? '' : 'Hidden';
  let value = hidden ? (is('shows a hidden value') ? a.value ?? '' : hiddenWords) : missing ? missingWords : markup(a.value ?? '');
  const label = a.label === undefined ? missingWords : markup(a.label);

  const facts = address === undefined ? undefined : addressFacts(address, object, fault);
  const barred = refused && !is('links a refused address') && !fallsBack;
  const valueAllows = hasValue || (hidden && is('links a hidden value')) || (missing && !zeroLost && is('links a missing value'));
  const trusted = typeof given === 'object' && given.state === 'resolved' && is('trusts the address of a resolved link object');
  const linked = (Boolean(facts?.linkable) || trusted) && !barred && valueAllows;
  // A text address that may not be linked is a refused one (RV-8).
  const unfit = !refused && !trusted && facts !== undefined && !facts.linkable;
  const refusedSaid = hasValue && ((barred && !is('drops a refused action without a word')) || unfit);
  if (!linked && is('takes the value away where a tile does not open')) value = '';
  const origin = linked && facts!.away && !is('leads away without showing where') ? facts!.origin : '';
  const warning = linked && flag && !is('does not warn that a tile link names another address');

  const tone = ['neutral', 'info', 'success', 'warning', 'error'].includes(a.tone ?? '') ? a.tone ?? '' : '';
  const count = properties.coverage;
  const partial = count && count.missing > 0 && !is('draws no partial count on a tile')
    && (!hidden || is('gives the partial count of a hidden figure'))
    ? `${count.used} of ${count.of}` : '';

  const keptOut = (one: Element) => refused && one.kind === 'link' && is('keeps a link in the note out where the value is refused');
  let shown = elements.filter((one) => !keptOut(one) && !(hidden && is('hides the note element with a hidden value'))
    && !is('leaves out the element in the note')
    && !(one.kind === 'link' && !linked && is('keeps a link in the note out where the value has no link')));
  if (is('shows only the first element of a place')) shown = shown.slice(0, 1);
  const elementWords = shown.map((one) => one.words ?? one.name ?? '');
  const note = elements.length && !is('leaves out the element in the note')
    ? [...(is('shows the text beside the element') && a.note ? [a.note] : []), ...elementWords]
    : [a.note ?? ''];
  const silent = elements.length > 0 && elements.every((one) => !one.words && !one.name)
    && !is('leaves an element with nothing to say as it is') && !is('says only of a title that it is missing');

  const otherWords = a.label === undefined && label !== '' && kind === 'a tile that says a missing label in other words in the name';
  const whole = `${otherWords ? 'Missing label' : label}: ${value}`;
  const before = kind === 'a tile whose name sets the tone word off by a blank alone' ? ' ' : ', ';
  let name = tone && !is('leaves the tone word out of the name of the link') ? `${whole}${before}${tone}` : whole;
  if (tone && is('puts the tone word before the label')) name = `${tone} ${whole}`;
  if (is('names the link of a tile by its value alone')) name = value;
  if (is('names the link of a tile by its label alone')) name = label;
  if (a.label === undefined && is('leaves a missing label out of the name of the link')) name = value;
  if (is('takes the partial count and the note into the name of the link') || is('puts the link around the whole tile')) {
    name = [name, partial, ...note].filter(Boolean).join(' ');
  }

  const saidRefused = refusedSaid || (is('says a link is refused where it is not') && !refused && !unfit && hasValue);
  const beside = [origin, warning ? 'names another address' : '', saidRefused ? 'link not allowed' : ''];
  const after = is('shows the partial count after the note') ? [...note, partial] : [partial, ...note];
  const seen = [label, value, ...beside, ...after].filter(Boolean).join(' ');
  const told = [label, value, ...beside.filter((one) => !(one === origin && is('says where a tile leads to the eye only'))), ...after]
    .filter(Boolean).join(' ');

  const stop = linked && !is('makes no link in a tile') ? [name] : [];
  const controls = shown.filter((one) => ['link', 'button', 'boxless'].includes(one.kind)).map((one) => one.words as string);
  return {
    linked: stop.length > 0, stop, controls, address, barred, unfit, hidden, missing, name, label, value, seen, told,
    refusedSaid: saidRefused, warning, shown, silent, around: Boolean(fromNote) && linked,
    missingSaid: missingWords !== '' && (missing || a.label === undefined), partial,
  };
}

/** What a right tile, or one with a named fault, lets a driver observe (RL-15, RL-16). */
function runTile(vector: ConformanceVector, fault?: Sample, kind?: RightKind): Record<string, unknown> {
  const is = (sample: Sample) => fault === sample;
  const [first, ...later] = vector.steps as unknown as [TileStep, ...TileStep[]];
  const sets = later.filter((one) => one.do === 'set');
  const merged = (changes: TileStep[]) => changes.reduce((all: TileStep, one: TileStep): TileStep => {
    const attributes: Record<string, string | null> = { ...all.attributes, ...one.attributes };
    for (const [key, value] of Object.entries(one.attributes)) if (value === null) delete attributes[key];
    return { ...all, attributes, properties: { ...all.properties, ...one.properties } };
  }, first);
  const state = merged(is('keeps its first drawing when something is set later') ? [] : sets);
  const unslotted = later.flatMap((one) => (one.do === 'unslot' ? [(one as { element?: string }).element] : []));
  const elements = first.elements;
  const draw = (step: TileStep, inNote = elements) => {
    const drawn = drawTile(step.attributes as Record<string, string>, step.properties, inNote, fault, kind);
    // A part that draws a button wherever it draws no link.
    return is('draws a button that leads nowhere') && !drawn.linked ? { ...drawn, stop: [drawn.name] } : drawn;
  };
  const before = draw(first);
  const left = draw(state, elements.filter((one) => !unslotted.includes(one.id)));
  // A part that does not notice that the element has left keeps the note text away.
  const tile = unslotted.length && is('keeps the note text away once the element has left')
    ? { ...left, seen: left.seen.replace('Note text', '') }
    : unslotted.length && is("keeps showing an element that the page took out of the note's place")
      ? { ...left, shown: before.shown } : left;
  const others = (list: Record<string, string>[]) => list.map((one) => drawTile(one, {}, [], fault));
  const ahead = others(first.ahead);
  const behind = others(first.behind);

  const own = (one: typeof tile) => (is("reaches the note's controls before the value's link")
    ? [...one.controls, ...one.stop] : [...one.stop, ...one.controls]);
  const stops = (one: typeof tile) => [...ahead.flatMap((o) => o.stop), ...own(one), ...behind.flatMap((o) => o.stop)];
  const tabStops = stops(tile);

  const around = tile.around || (is('puts the link around the whole tile') && tile.linked && tile.controls.length > 0);
  const covered = is("covers the page's link with the tile's link") && tile.linked;
  const overButton = is("lays the tile's link over a button that draws no box of its own") && tile.linked
    && tile.shown.some((one) => one.kind === 'boxless');
  const pageLink = tile.shown.find((one) => one.kind === 'link');
  const followed = covered ? tile.address : pageLink?.href ?? null;
  const heard = tile.linked && !is('does not follow a press on the value') ? tile.address
    : is('leaves a refused address clickable') && (tile.barred || tile.unfit) && tile.address !== undefined
      ? tile.address : null;
  // An address is compared by where it leads from the page, not by how it is written.
  const full = (address: string) => new URL(address, 'https://app.example/').href;
  const followedValue = heard && kind === 'a driver that reads a followed address in full' ? full(heard) : heard;
  const wanted = (vector.expect as { pressValue?: string | null }).pressValue;
  const pressValue = followedValue && wanted && full(followedValue) === full(wanted) ? wanted : followedValue;

  const place = ahead.length;
  const inNoteControl = tile.controls.length > 0;
  const focusOn = !tile.linked
    ? is("moves the focus into the note when the tile's link goes") && inNoteControl ? 'note'
    : is('moves the focus to another link when the link goes') ? ['link', 0]
      : is('loses the focus to the top of the page when the link goes') ? 'page' : 'part'
    : sets.length && (is('loses the focus when a tile draws again')
      || ((first as { shadow?: boolean }).shadow && is('loses the focus on a redraw inside a shadow root of the page'))) ? 'page'
      : sets.length && is('moves the focus to the first link when a tile draws again') ? ['link', 0] : ['link', place];

  const lead = tile.name.includes(': ') ? tile.name.slice(0, tile.name.indexOf(': ')) : tile.name;
  const nameLead = !tile.name.includes(': ') ? 'other'
    : state.attributes.label === undefined && (lead === tile.label || lead === 'Missing label') ? (lead ? 'none' : 'other')
      : lead === state.attributes.label ? 'label' : 'other';
  /** A name cut in two at its last word: what stands before, without the marks that set the word off, and the word. */
  const cutAtLastWord = (one: string) => {
    const marks = /[\s,;:.()\u2013\u2014-]+$/u;
    const trimmed = one.replace(marks, '');
    const word = /[\p{L}\p{N}]+$/u.exec(trimmed)?.[0] ?? '';
    return [trimmed.slice(0, trimmed.length - word.length).replace(marks, ''), word];
  };
  const interactive = (one: Element) => ['link', 'button', 'boxless'].includes(one.kind);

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
  // Each tile of the set beside the very same tile with no link: whether an underline, a mark or a shape differs.
  const looks = (subject: typeof tile) => {
    const set = [...ahead, subject, ...behind].map((one) => one.linked);
    if (is('marks every tile alike, or none of them')) return set.map(() => false);
    if (is('marks every tile once one of the set opens')) return set.map(() => set.some(Boolean));
    return set;
  };

  return {
    tabStops,
    nameWithTone: tabStops.map(cutAtLastWord),
    textBefore: list('textBefore').filter((part) => before.seen.includes(part)),
    tabStopsBefore: stops(before),
    pressValue,
    linkBigEnough: limits.pressAreaBigEnough(24, is('makes a small link in a tile') ? 16 : 24),
    tilePressIsLink: !is('follows the link of a tile from a script'),
    pressTileSafe: !(is('follows another tile from a press on a tile') && tile.linked),
    saysRefused: tile.refusedSaid,
    saysWarning: tile.warning,
    saysMissing: tile.missingSaid || tile.silent,
    saysHidden: tile.hidden && tile.value === 'Hidden',
    warned: tile.silent || (is('warns about an element beside a hidden value') && tile.hidden && elements.length > 0)
      || (is('warns about a link in the note where the value is refused') && tile.barred && elements.length > 0),
    text: list('text').filter((part) => tile.seen.includes(part)),
    textInOrder: inOrder(tile.seen, 'textInOrder'),
    toldInOrder: inOrder(tile.told, 'toldInOrder'),
    noText: list('noText').filter((part) => !tile.seen.includes(part)),
    notTold: list('notTold').filter((part) => ![tile.told, ...tabStops].some((one) => String(one).includes(part))),
    noElement: list('noElement').filter(() => !is('reads a text of the page as markup')),
    nameLead,
    nameTail: tile.name.includes(': ') ? tile.name.slice(lead.length) : '',
    nested: around,
    followed,
    elementsClear: !covered && !overButton,
    buttonPressed: !overButton,
    pressButtonFollows: overButton || (is('opens the tile from a press on a button of the page') && tile.linked)
      ? true : false,
    elementsShownBefore: before.shown.map((one) => one.id),
    elementsStay: elements.filter((one) => !(unslotted.includes(one.id)
      && is("removes an element that the page takes out of the note's place"))).map((one) => one.id),
    elementsShown: tile.shown.map((one) => one.id),
    elementsKept: tile.shown.filter((one) => !(is('copies a badge into its place') && one.kind === 'badge')
      && !(interactive(one) && (is('copies a link or a button of the note into its place')
        || (sets.length > 0 && is('builds the links and buttons of the note anew when a tile draws again')))))
      .map((one) => one.id),
    looksOpen: looks(tile),
    looksOpenBefore: looks(before),
    looksOpenUncoloured: is('marks a tile that opens by colour alone') ? looks(tile).map(() => false) : looks(tile),
    focusBefore: before.linked ? ['link', place] : 'page',
    focusOn,
  };
}

/** What the contract has a driver read in the turn of a refusal or a hidden entry, without waiting. */
const AT_ONCE = ['noText', 'notTold', 'nowhere', 'sameAsWithout', 'pressTitle', 'pressAction', 'pressValue', 'followed'];

/** Whether a step refuses a link or hides an entry; with `hiddenOnly`, whether a `set-rows` hides one. */
function takesAway(step: unknown, hiddenOnly = false): boolean {
  const { do: what, attributes = {}, properties = {}, changes = [] } = step as {
    do: string; attributes?: Record<string, string>; changes?: object[];
    properties?: { actionLink?: false | { state?: string }; link?: false | { state?: string }; absence?: Absence };
  };
  if (what === 'set-rows') return changes.some((change) => takesAway({ ...change, do: 'set' }, hiddenOnly));
  const refused = (link?: false | { state?: string } | null) => link === false || link?.state === 'refused';
  if (what !== 'set' && what !== 'set-list') return false;
  if (hiddenOnly) return hides(properties.absence);
  return 'action-refused' in attributes || 'link-refused' in attributes
    || refused(properties.actionLink) || refused(properties.link) || hides(properties.absence);
}

export function runVector(vector: ConformanceVector, fault?: Sample, kind?: RightKind): Record<string, unknown> {
  const observed = runSteps(vector, fault, kind);
  const figure = (vector.steps[0] as { do: string }).do === 'render-figure';
  const late = fault === 'takes away what is refused or hidden only with the redraw' ? AT_ONCE
    : fault === 'keeps the link of a hidden title until the redraw' ? ['pressTitle']
      : fault === 'keeps the old heading of a hidden group in a tooltip until the redraw' ? ['nowhere']
        : fault === 'takes the added words of a hidden value away only with the redraw' && figure ? ['sameAsWithout'] : [];
  // The part that is late for a hidden title alone is not late for a row's refused link.
  const taken = (step: unknown) => takesAway(step, fault === 'keeps the link of a hidden title until the redraw'
    && (step as { do: string }).do === 'set-rows')
    && (fault !== 'keeps the old heading of a hidden group in a tooltip until the redraw'
      || (step as { do: string }).do === 'set-list');
  if (!late.length || !vector.steps.some(taken)) return observed;
  // At once such a part still has what it drew before.
  const before = runSteps({ ...vector, steps: vector.steps.filter((step) => !taken(step)) }, fault, kind);
  const stale = late.filter((key) => JSON.stringify(before[key]) !== JSON.stringify(observed[key]));
  return { ...observed, ...Object.fromEntries(stale.map((key) => [key, before[key]])) };
}

type RowGiven = {
  attributes: Record<string, string>;
  properties?: { absence?: Absence; actionLink?: unknown };
  elements?: Element[];
};
type RowChange = { row: number; attributes: Record<string, string | null>; properties: { absence?: Absence } };
type RowStep = {
  do: string; room?: string; padding?: 'some' | 'none'; cuts?: boolean; rows?: RowGiven[]; row?: number;
  /** In place of `rows`: the rows of two record lists, or of groups. */
  lists?: RowGiven[][]; groups?: { rows: RowGiven[] }[];
  changes?: RowChange[];
};

/** One row as it now stands, with the faults of a single row: what it draws of its title, its action and its elements. */
function rowFacts(vector: ConformanceVector, row: RowGiven, fault?: Sample, kind?: RightKind) {
  const is = (sample: Sample) => fault === sample;
  const alone = {
    ...vector,
    steps: [{
      do: 'render', width: 800, attributes: row.attributes, properties: row.properties ?? {},
      ...(row.elements ? { elements: row.elements } : {}),
    }],
  } as unknown as ConformanceVector;
  const elements = row.elements ? runElements(alone, fault, kind) : null;
  const titles = (row.elements ?? []).filter((one) => one.slot === 'title');
  const { title: _, href, ...rest } = row.attributes;
  const plain = runRow({
    ...alone,
    steps: [{
      do: 'render', width: 800, properties: row.properties ?? {},
      attributes: titles.length ? { ...rest, title: titles[0]?.words ?? '' } : row.attributes,
    }],
  } as unknown as ConformanceVector, fault, kind);
  const refused = 'link-refused' in row.attributes && !is('does not know the attribute that refuses');
  const linked = titles.length
    ? is('puts its link around the element') && href !== undefined
    : plain.titleStop.length > 0 && !refused && href !== undefined && addressFacts(href, false, fault).linkable;
  const shown = (elements?.elementsShown ?? []) as string[];
  return {
    linked,
    action: plain.actionStop.length > 0,
    titleElement: titles.find((one) => shown.includes(one.id))?.id,
    shown,
    kept: (elements?.elementsKept ?? []) as string[],
    hidden: elements ? elements.saysHidden === true : plain.observed.saysHidden === true,
    warned: elements?.warned === true,
  };
}

/** What one row shows and tells of the tone that it was given (RV-2, RL-4). */
function rowTone(row: RowGiven, fault?: Sample) {
  const is = (sample: Sample) => fault === sample;
  const a = row.attributes;
  const given = ['neutral', 'info', 'success', 'warning', 'error'].includes(a.tone ?? '') ? a.tone ?? null : null;
  const hidden = hides(row.properties?.absence, is('hides a title only where the reason is the word hidden'));
  // Only an element that says something gives state words; into a closed one nobody can look, so there its name counts.
  const speaks = (one: Element) => (Boolean(one.name) && !is('does not take the name of a state element for state words'))
    || (Boolean(one.words) && one.kind !== 'closed');
  const inState = (row.elements ?? []).filter((one) => one.slot === 'state');
  const element = inState.some((one) => speaks(one) || is('takes a silent state element for state words'));
  const unsaid = inState.length > 0 && is('says no tone beside a silent state element');
  const stateShown = (Boolean(a.state) && !is('drops the tone of state words beside a hidden title'))
    || (element && !is("drops the tone beside the page's state element where the title is hidden"))
    || (Boolean(a.note || a.end) && is("keeps a hidden title's tone beside any words of the page"));
  let tone = hidden && !stateShown && !is('keeps the tone of a row with a hidden title') ? null : given;
  if (!hidden && !a.title && is('drops the tone of a row with a missing title')) tone = null;
  const under = hidden && tone === null ? given : null;
  return {
    marked: tone,
    // Where a state word stands beside the title, the tone needs no words of its own (RV-5).
    said: a.state || element || unsaid ? null : tone ?? (is('says the tone of a hidden title to assistive technology') ? under : null),
    looks: (tone !== null && !(element && is('draws no tone beside a state element')))
      || (under !== null && is('draws the shape of the tone of a row with a hidden title')),
    byColourAlone: element && is('marks the tone beside a state element by colour alone'),
    tooltip: is('keeps the tone of a hidden title in a tooltip') ? under : null,
  };
}

/** A record list with the row that is open, as a right part or a part with one named fault has it. */
function runCurrent(vector: ConformanceVector, fault?: Sample, kind?: RightKind): Record<string, unknown> {
  const is = (sample: Sample) => fault === sample;
  const [first, ...later] = vector.steps as unknown as [RowStep, ...RowStep[]];
  const held = first.lists ?? first.groups?.map((group) => group.rows) ?? [first.rows ?? []];
  const rows: RowGiven[] = held.flat().map((one) => ({ ...one, attributes: { ...one.attributes } }));
  /** For each row, the place of the list or group that holds it. */
  const holder = held.flatMap((some, n) => some.map(() => n));
  const inGroups = first.groups !== undefined;
  const short = first.room === 'short';
  /** Whether the part reads a row's `current`, by its text, as current: `false` is the one text that does not. */
  const reads = (one: RowGiven): boolean => {
    const text = one.attributes.current;
    if (text === undefined) return false;
    if (is('takes a current of false for current')) return true;
    if (is('takes only an empty current for current')) return text === '';
    if (is('takes only an empty current or true for current')) return text === '' || text === 'true';
    return text !== 'false';
  };
  /** What a script set on the property of each row, and the rows that a property alone marks. */
  const scripted: (boolean | undefined)[] = [];
  const marksByProperty: (boolean | undefined)[] = [];
  const had = rows.map(reads);
  const ever = [...had];
  /** Whether the part takes the row for the current one. */
  const isCurrent = (n: number): boolean => {
    const has = marksByProperty[n] === true || reads(rows[n] as RowGiven);
    if (is('does not read current') || (inGroups && is('reads no current on a row in a group'))) return false;
    if (is('does not follow a current that comes later')) return has && had[n] === true;
    if (is('keeps the mark when current is taken away')) return ever[n] === true;
    /** The rows of the same list or group. */
    const beside = rows.filter((_, m) => holder[m] === holder[n]);
    if (is('marks every row as current')) return beside.some(reads);
    if (is('marks the first row while none is current') && n === 0) return has || !beside.some(reads);
    if (is('marks only the first of two current rows')) {
      return has && !rows.slice(0, n).some((one, m) => holder[m] === holder[n] && reads(one));
    }
    if (is('keeps one current row on a page')) return has && !rows.slice(0, n).some(reads);
    return has;
  };
  const facts = () => rows.map((one) => rowFacts(vector, one, fault, kind));
  /** Whether a row drew a link on its title when it was first marked. */
  const stood: (boolean | undefined)[] = [];
  const placesOf = (all: ReturnType<typeof facts>) => all.map((one, n): string[] => {
    if (!isCurrent(n)) return [];
    stood[n] ??= one.linked;
    if (is('leaves the mark where it first stood')) return stood[n] ? (one.linked ? ['title'] : []) : ['row'];
    if (is('decides where the mark goes by the address it was given')) {
      return 'href' in (rows[n] as RowGiven).attributes ? (one.linked ? ['title'] : []) : ['row'];
    }
    let places = one.linked ? ['title'] : ['row'];
    if (is("marks the row instead of the title's link")) places = ['row'];
    if (one.linked && is("marks the row beside the title's link")) places = ['row', 'title'];
    if (one.linked && !stood[n] && is('keeps the row marked beside a link that comes later')) places = ['row', 'title'];
    if (!one.linked && is('marks nothing where the title has no link')) places = [];
    if (!one.linked && one.action && is('marks the action where the title has no link')) places = ['action'];
    if (one.action && is("marks the action's link too")) places = [...places, 'action'];
    if (one.titleElement && !one.linked && is("puts the mark on the page's title element")) places = ['element'];
    return places;
  });

  let warned = false;
  let scrolled = false;
  let focus: unknown = 'page';
  const said: string[] = [];
  const events: string[] = [];
  let nodesKept = true;
  let before: string[][] = [];
  /** The most rows that any one list or group counts as current. */
  const count = () => {
    const marked = rows.map((one, n) => marksByProperty[n] === true || reads(one)
      || (is('counts a current of false among the current rows') && one.attributes.current !== undefined));
    if (inGroups && is('counts no current row that is in a group')) return 0;
    if (is('counts the current rows of the whole page')) return marked.filter(Boolean).length;
    return Math.max(0, ...held.map((_, list) => marked.filter((one, n) => one && holder[n] === list).length));
  };
  /** The property is set: a right row writes or takes away the attribute, so that the two never differ. */
  const setProperty = (n: number, to: boolean, attributes: Record<string, string | null>) => {
    scripted[n] = to;
    if (is('has no current property')) return;
    if (to) {
      if (is('marks from the property and writes no attribute')) marksByProperty[n] = true;
      else if (!(attributes.current === 'false' && is('does not write over a current of false when the property is set to true'))) {
        attributes.current = '';
      }
      return;
    }
    marksByProperty[n] = false;
    if (is('keeps the mark when the property is set to false')) return;
    if (is('leaves a current of false when the property is set to false')) attributes.current = 'false';
    else delete attributes.current;
  };
  /** What a turn leaves behind: a warning, and what a faulty part does with the rows whose mark changed. */
  const turn = (was: boolean[], started: boolean) => {
    const now = rows.map((_, n) => isCurrent(n));
    const changed = now.flatMap((is_, n) => (is_ !== was[n] ? [n] : []));
    const two = count() > 1;
    if (two && !is('does not tell of two current rows')
      && !(started && is('does not see a second current row that comes later'))) warned = true;
    if (now.some(Boolean) && is('tells of every current row')) warned = true;
    for (const n of changed) {
      if (now[n] && is('says that a row is current')) said.push(`${(rows[n] as RowGiven).attributes.title}, current`);
      if (is('sends an event when current changes')) events.push('record-current');
      if (now[n] && short && n >= 2 && is('scrolls to the current row')) scrolled = true;
      if (now[n] && started && is('moves the focus to the current row')) focus = ['link', n];
      if (started && is('draws a row anew when current changes')) {
        nodesKept = false;
        if (JSON.stringify(focus) === JSON.stringify(['link', n])) focus = 'page';
      }
      if (started && is('draws the title link of a changed row anew where it has not the focus')
        && JSON.stringify(focus) !== JSON.stringify(['link', n])) nodesKept = false;
    }
  };

  /* Whose words stand elsewhere than in a row that is not open: the open row's, where nothing else holds the edge. */
  const padded = first.padding !== 'none';
  const cutting = first.cuts === true || short;
  const stuck: boolean[] = [];
  const shifted = (): boolean[] => {
    const open = rows.map((_, n) => isCurrent(n));
    return open.map((here, n) => {
      if (is("moves the open row's words to make room for the edge")) return here;
      if (is('moves the words of every row once one is open')) return open.some(Boolean);
      if (is('makes words give way wherever a row has no padding')) return here && !padded;
      if (is('makes words give way wherever the list cuts off')) return here && cutting;
      if (is('lets a cutting list cut off part of the edge')) return false;
      if (is('draws the edge beside a row although it has padding')) return false;
      const gives = here && !padded && cutting;
      if (gives) stuck[n] = true;
      return is('leaves the words moved once the row is no longer open') ? stuck[n] === true : gives;
    });
  };
  const quietShift = is("moves the open row's words to make room for the edge")
    || is('moves the words of every row once one is open') || is('moves the words of the open row and tells nobody');
  let givenWay = 0; // how often the developer is told that words give way
  let moved = rows.map(() => false);
  const tellOfShift = () => {
    const now = shifted();
    const newly = now.filter((one, n) => one && !moved[n]).length;
    moved = now;
    if (quietShift || !newly) return;
    if (is('tells of words that give way each time another row is opened')) givenWay += newly;
    else givenWay = 1;
  };
  let over: number | null = null;

  turn(rows.map(() => false), false);
  placesOf(facts());
  tellOfShift();
  /** The words as they stood before the first `set-rows`; a case is measured against them. */
  const start = shifted();
  const movedNow = () => shifted().map((one, n) => one !== start[n]);
  let movedBefore = movedNow();
  for (const step of later) {
    if (step.do === 'focus-row') {
      focus = ['link', step.row];
      continue;
    }
    if (step.do === 'lay-over') {
      over = step.row ?? null;
      continue;
    }
    before = placesOf(facts());
    movedBefore = movedNow();
    if (is('keeps its first drawing when something is set later')) continue;
    const was = rows.map((_, n) => isCurrent(n));
    for (const change of step.changes ?? []) {
      const old = rows[change.row] as RowGiven;
      const attributes: Record<string, string | null> = { ...old.attributes, ...change.attributes };
      for (const [name, value] of Object.entries(change.attributes)) if (value === null) delete attributes[name];
      const { current } = change.properties as { current?: boolean };
      if (current !== undefined) setProperty(change.row, current, attributes);
      rows[change.row] = {
        ...old, attributes: attributes as Record<string, string>, properties: { ...old.properties, ...change.properties },
      };
      if (reads(rows[change.row] as RowGiven)) ever[change.row] = true;
      // A part that holds one current row for the whole page takes it from the rows of every other list.
      if (reads(rows[change.row] as RowGiven) && is('takes current from the rows of other lists when it is given')) {
        rows.forEach((one, n) => { if (holder[n] !== holder[change.row]) delete one.attributes.current; });
      }
      if (count() > 1 && is('tells of two rows while the current one moves')) warned = true;
      if (JSON.stringify(focus) === JSON.stringify(['link', change.row])
        && is('loses the focus when the row draws again')) focus = 'page';
    }
    turn(was, true);
    tellOfShift();
  }

  const all = facts().map((one, n) => (
    is("takes the page's title element out of the current row") && isCurrent(n)
      ? { ...one, shown: one.shown.filter((id) => id !== one.titleElement), kept: one.kept.filter((id) => id !== one.titleElement) }
      : one));
  const places = placesOf(all);
  const looks = rows.map((_, n) => isCurrent(n) && !is('gives the current row no sign that is seen'));
  /** What each row's property reads: the answer a driver gets, to be set beside the mark that is drawn. */
  const property = rows.map((one, n) => {
    if (is('has no current property')) return scripted[n] ?? null;
    if (is('reads the current property only from what a script set')) return scripted[n] ?? false;
    if (is('reads the current property as true wherever the attribute is there')) return one.attributes.current !== undefined;
    return marksByProperty[n] === true || reads(one);
  });
  const cutPart = cutting && ((is('lets a cutting list cut off part of the edge') && !padded)
    || is('draws the edge beside a row although it has padding'));
  const onTop = over !== null && isCurrent(over);
  const lifted = onTop && is('lifts the open row above what the page lays over it');
  const otherWarnings = warned || all.some((one) => one.warned);
  const tones = rows.map((one) => rowTone(one, fault));
  const addressesGiven = JSON.stringify(rows.map((one) => [one.attributes['action-href'], one.properties?.actionLink]));
  // A hidden title is written nowhere, also where a part leaves its place blank.
  const titleWritten = (one: RowGiven) => !hides(one.properties?.absence, is('hides a title only where the reason is the word hidden'))
    || is('shows a hidden title');
  const toneWritten = JSON.stringify([tones, rows.map((one) => (titleWritten(one) ? one.attributes.title ?? '' : ''))]);
  const takenRow = later.flatMap((step) => step.changes ?? [])
    .find((change) => takesAway({ ...change, do: 'set' }))?.row ?? 0;
  const withheld = (key: string) => (((vector.expect as Record<string, unknown>)[key] as string[] | undefined) ?? [])
    .filter((text) => !(titleWritten(rows[takenRow] as RowGiven) && (rows[takenRow] as RowGiven).attributes.title === text));
  return {
    tonesMarked: tones.map((one) => one.marked),
    toneSaid: tones.map((one) => one.said),
    looksToned: tones.map((one) => one.looks),
    looksTonedUncoloured: tones.map((one) => one.looks && !one.byColourAlone),
    nowhere: (((vector.expect as Record<string, unknown>).nowhere as string[] | undefined) ?? [])
      .filter((text) => !toneWritten.includes(text))
      .filter((text) => !(is('keeps a refused address in a tooltip') && addressesGiven.includes(text))),
    // Of the row that a `set-rows` refuses or hides.
    noText: withheld('noText'),
    notTold: withheld('notTold'),
    pressTitle: all[takenRow]?.linked ? (rows[takenRow] as RowGiven).attributes.href ?? null : null,
    wordsMoved: movedNow(),
    wordsMovedBefore: movedBefore,
    signWhole: looks.map((one, n) => (isCurrent(n) ? one && !cutPart : null)),
    warnedTimes: (otherWarnings ? 1 : 0) + givenWay,
    overSeenWhole: !(lifted || (onTop && is("draws the open row's edge over what the page lays over it"))),
    overTakesPress: !(lifted || (onTop && is("lets the open row's press area reach over what the page lays over it"))),
    currentProperty: property,
    currentAttribute: rows.map((one) => one.attributes.current !== undefined),
    currentAt: places,
    currentAtBefore: before,
    currentValues: places.flat().map(() => (is('calls the current row the current page') ? 'page' : 'true')),
    looksCurrent: looks,
    looksCurrentUncoloured: looks.map((one) => one && !is('marks the current row by colour alone')),
    saysSelected: is('calls the current row selected') && places.some((one) => one.length > 0),
    said,
    events,
    focusOn: focus,
    scrolled,
    nodesKept,
    warned: otherWarnings || givenWay > 0,
    saysHidden: all.some((one) => one.hidden),
    elementsShown: all.flatMap((one) => one.shown),
    elementsKept: all.flatMap((one, n) => one.kept.filter((id) => !(places[n]?.includes('element') && id === one.titleElement))),
  };
}

/**
 * A case that says what the title's line has room for gets a width of that many characters: all of title, state and
 * `end`, or title and `end` alone. Every fault then meets it as it meets any other width.
 */
function widened(vector: ConformanceVector, fault?: Sample): ConformanceVector {
  const [first, ...later] = vector.steps as unknown as Array<{
    line?: 'title-state-end' | 'title-end'; attributes?: Record<string, string>; elements?: Element[];
  }>;
  if (!first?.line) return vector;
  const a = first.attributes ?? {};
  const state = first.elements?.find((one) => one.slot === 'state')?.words ?? a.state ?? '';
  const characters = (a.title ?? '').length + (a.end ?? '').length + (first.line === 'title-end' ? 0 : state.length);
  const width = characters * 8 + 8;
  /** A part that makes room for `end` by leaving the state out, where the line holds no room for all three. */
  const drops = fault === 'leaves out the state to keep the end beside the title'
    && ((a.title ?? '').length + (a.end ?? '').length + state.length) * 8 > width;
  const { state: _, ...without } = a;
  const drawn = drops
    ? { ...first, width, attributes: without, ...(first.elements
      ? { elements: first.elements.filter((one) => one.slot !== 'state') } : {}) }
    : { ...first, width };
  return { ...vector, steps: [drawn, ...later] } as unknown as ConformanceVector;
}

function runSteps(given: ConformanceVector, fault?: Sample, kind?: RightKind): Record<string, unknown> {
  const vector = widened(given, fault);
  if (vector.steps[0]?.do === 'render-figure') return runFigure(vector, fault, kind);
  if (vector.steps[0]?.do === 'render-rows') return runCurrent(vector, fault, kind);
  if (vector.steps[0]?.do === 'render-list') return runList(vector, fault, kind);
  if (vector.steps[0]?.do === 'render-more') return runMore(vector, fault);
  if (vector.steps[0]?.do === 'render-tile') return runTile(vector, fault, kind);
  if (!('elements' in vector.steps[0])) return runRow(vector, fault, kind).observed;
  const drawnNow = runElements(vector, fault, kind);
  // What a case reads as it stood before the last `set`.
  const untilSet = { ...vector, steps: vector.steps.slice(0, -1) } as ConformanceVector;
  const asItStood = ['typed', 'elementFocused', 'tabStops'].filter((key) => `${key}Before` in (vector.expect as object));
  const stood = asItStood.length ? runElements(untilSet, fault, kind) : {};
  const observed = { ...drawnNow, ...Object.fromEntries(asItStood.map((key) => [`${key}Before`, stood[key]])) };
  // A `read` step notes what stands there before anything is changed.
  const reads = (vector.steps as unknown as { do: string; of?: string[] }[]).filter((one) => one.do === 'read');
  if (!reads.length) return observed;
  const before = runElements({ ...vector, steps: [vector.steps[0]!] } as ConformanceVector, fault, kind);
  return { ...observed, readings: reads.map((one) => Object.fromEntries((one.of ?? []).map((key) => [key, before[key]]))) };
}

/** Where `end` stands (RL-13). A character is taken to be 8 pixels wide; a driver measures. */
function endFacts(
  step: { width: number; direction?: string }, title: string, end: string | undefined, note: string, fault?: Sample,
  state = '', stateIsElement = false,
) {
  const is = (sample: Sample) => fault === sample;
  const has = end !== undefined && end !== '';
  const whole = !has || (title.length + state.length + end.length) * 8 <= step.width;
  const uncounted = is("measures the title's line without the state")
    || (stateIsElement && is("measures the title's line without the page's state element"));
  /** What the part takes to fit; a part that leaves the state out of its measure can be wrong about it. */
  const fits = !has || (title.length + (uncounted ? 0 : state.length) + end.length) * 8 <= step.width;
  const cut = !fits && is('keeps the end beside the title and cuts it where it does not fit');
  const cutState = !fits && state !== '' && is('cuts the state word to keep the end beside the title');
  const scrolls = (fits && !whole)
    || (state !== '' && is('lets the row scroll sideways wherever there is a state'))
    ||(!fits && is('keeps the end beside the title and lets the row scroll sideways where it does not fit'));
  const under = is('puts the end under the note at every width')
    || (state !== '' && is('puts the end under the note whenever there is a state'))
    || (step.width <= 390 && is('puts the end under the note on a narrow screen'))
    || (step.direction === 'rtl' && is('puts the end under the note where the page reads from right to left'));
  return {
    endOnTitleLine: has ? (fits && !under) || cut || cutState
      || (!fits && is('keeps the end beside the title and lets the row scroll sideways where it does not fit')) : null,
    endShownWhole: has ? !cut && !(state !== '' && is('cuts the end short wherever there is a state')) : null,
    stateBetween: state === '' ? null : !is('draws the state word under the title instead of on its line'),
    titleStateShownWhole: !cutState && !(has && state !== '' && is('cuts the state word short wherever there is an end')),
    noteWraps: note.length * 8 > step.width && !is('keeps the note on one line to keep the end in its place'),
    scrolls,
  };
}

/** A row without elements of the page: what a driver would observe, and the parts that it is made of. */
function runRow(vector: ConformanceVector, fault?: Sample, kind?: RightKind) {
  interface Step {
    width: number;
    direction?: string;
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
  // A title that is not there is said to be missing (RL-4).
  const titleShown = titleHidden && !is('shows a hidden title') ? hiddenWord : a.title || 'No value';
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
  // A refused link comes without its address; the stand-in is what a part that links it anyway would use.
  const fromObject = p.actionLink?.state === 'absent' ? undefined
    : p.actionLink?.href ?? (p.actionLink?.state === 'refused' ? '/reviews/7'
      : is('uses action-href when a link object gives no address') ? a['action-href'] : undefined);
  const fallsBack = refused && is('falls back to the other address when one is refused');
  let address = p.actionLink && !fallsBack ? fromObject : a['action-href'];
  if (p.actionLink && is('takes action-href over actionLink')) address = a['action-href'] ?? address;
  const facts = address === undefined ? undefined
    : addressFacts(address, (p.actionLink as { kind?: string } | undefined)?.kind === 'address', fault);
  const { web = false, user = false, away = false } = facts ?? {};
  const linked = word !== '' && address !== undefined && (!refused || fallsBack) && facts!.linkable
    && !(p.actionLink?.state === 'resolved' && is('makes no link from a link object'));
  const dead = !linked && ((is('draws a button that leads nowhere') && (word !== '' || address !== undefined))
    || (refused && is('draws a button for a refused action')));
  const hidden = narrow && is('hides the action on a narrow screen');
  // The name is made from the title as it is shown, so a hidden one is not in it.
  const named = is('names the action after a title that is hidden') ? a.title : titleShown;
  const untitled = !a.title && !titleHidden && is('names the action of a row without a title after nothing');
  const stop = is('names the action by its word alone') ? word : `${word}: ${a['action-of'] ?? (untitled ? '' : named)}`;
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
  if (is('reads the end before the note')) parts.splice(1, 0, ...parts.splice(parts.length - 2, 1));
  if (is('puts the action before the title')) parts.unshift(parts.pop() as string);
  if (is('puts the action before the state word')) parts.splice(1, 0, parts.pop() as string);
  const refusedNote = (refused && !fallsBack && !droppedRefusal) || barredSaid ? 'link not allowed' : '';
  const origin = away && linked && !is('leads away without showing where') ? facts!.origin : '';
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
  const { scrolls, ...endStands } = endFacts(step, titleShown ?? '', a.end, a.note ?? '', fault, a.state ?? '');
  const observed: Record<string, unknown> = {
    ...endStands,
    lines,
    lineCount: lines.filter(Boolean).length,
    unreadableLines: lines.filter((line) => line === 'Not readable').length,
    text: list('text').filter((part) => text.includes(part)),
    textInOrder,
    noText: list('noText').filter((part) => !text.includes(part)),
    notTold: list('notTold').filter((part) => ![text, ...tabStops].some((one) => one.includes(part))),
    noElement: list('noElement').filter(() => !is('reads a note line as markup')),
    // Besides the words and names, a part could keep the address it was given in a tooltip.
    nowhere: list('nowhere').filter((part) => ![text, ...tabStops].some((one) => one.includes(part))
      && !(is('keeps a refused address in a tooltip') && JSON.stringify([a['action-href'], given]).includes(part))
      && !(is('keeps the user name or password of a refused address in a tooltip') && [...JSON.stringify([a['action-href'], given])
        .matchAll(/\/\/([^:@/]*):?([^@/]*)@/g)].some(([, user, password]) => user === part || password === part))),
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
    // The title itself, shown, is not words that say it is hidden.
    saysHidden: hiddenWord !== '' && titleShown === hiddenWord,
    actionShown: wordShown && !hidden,
    actionNamedAsShown: actionStop[0] === `${word}: ${titleShown}`,
    sideScroll: (narrow && is('keeps one line on a narrow screen')) || scrolls,
  };
  return {
    observed, lines, parts, hiddenWord, titleStop, actionStop, refusedNote, origin,
    actionWord: wordShown && !hidden ? shown : '',
  };
}

// ---- What a figure stands on (RL-18). ----

/** The clock of every case with a figure. */
const CLOCK = Date.parse('2027-01-01T12:00:00Z');
const DAY = 86_400_000;

type Piece = Record<string, unknown>;
type Forecast = { likely?: string; from?: string; to?: string; made?: string };
type Coverage = { used: number; of: number; missing: number };
type FigureProperties = { forecast?: Forecast | null; absence?: Absence; coverage?: Coverage };
type Given = {
  tile?: Record<string, string>; row?: Record<string, string>; story?: boolean; properties?: FigureProperties;
  elements?: Element[]; group?: Record<string, string>; lang?: string; zone?: string; width: number; direction?: string;
};
type Later = {
  do: string; attributes?: Record<string, string | null>; properties?: FigureProperties; of?: string[]; ms?: number;
};

/** The day that a moment falls on in a zone, as `2027-01-15`. */
const dayIn = (time: number, zone: string) => new Intl.DateTimeFormat('en-CA', {
  timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
}).format(new Date(time));
/** A day that there is, written as `2027-01-15`. */
const isDay = (text: string) => /^\d{4}-\d\d-\d\d$/.test(text)
  && !Number.isNaN(Date.parse(text)) && new Date(Date.parse(text)).toISOString().startsWith(text);
/** A moment with its zone (RE-1), or `null`. */
function momentOf(text: string, zoneless = false): number | null {
  const found = /^(\d{4}-\d\d-\d\d)[T ](\d\d:\d\d(?::\d\d)?)(Z|[+-]\d\d:?\d\d)?$/.exec(text);
  if (!found || !isDay(found[1]!) || (!found[3] && !zoneless)) return null;
  const time = Date.parse(`${found[1]}T${found[2]}${found[3] ?? 'Z'}`);
  return Number.isNaN(time) ? null : time;
}
/** The day before or after a day. */
const nextDay = (day: string, by: number) => new Date(Date.parse(day) + by * DAY).toISOString().slice(0, 10);

/** What one figure shows and tells: its pieces, the name of its link and what stands behind it. */
function drawFigure(
  given: Given, attributes: Record<string, string>, properties: FigureProperties, passed: number,
  first: Record<string, string>, fault?: Sample, kind?: RightKind,
) {
  const is = (sample: Sample) => fault === sample;
  const a = attributes;
  const zone = given.zone ?? 'UTC';
  const now = CLOCK + passed;
  const own = (words: string, more: Record<string, unknown> = {}): Piece => ({ own: words, ...more });
  const page = (words: string): Piece => ({ page: words });
  const cannot = (of: string): Piece[] => (is('drops a word it cannot read') && (of === 'bound' || of === 'basis')
    ? [] : [own('unreadable', { of })]);
  const zoneOfWriting = is('writes days and hours in UTC') ? 'UTC' : zone;
  /** A day as given stays that day in every zone (RV-11). */
  const givenDay = (day: string) => (is('moves a day by the zone') && zone !== 'UTC'
    ? nextDay(day, zone.startsWith('America/') ? -1 : 1) : day);
  const named = (day: string): Piece | null => {
    const today = dayIn(now, zoneOfWriting);
    if (!is('says today and tomorrow')) return null;
    return day === today ? page('today') : day === nextDay(today, 1) ? page('tomorrow') : null;
  };

  const isTile = given.tile !== undefined;
  // A likely day that can be read is the tile's value, also for its link.
  const stands = properties.forecast?.likely !== undefined && a.value === undefined
    && (isDay(properties.forecast.likely) || momentOf(properties.forecast.likely) !== null)
    && !is('takes no forecast') && !is('gives a forecast no link');
  const base = isTile
    ? drawTile(stands ? { ...a, value: '1' } : a, { absence: properties.absence, coverage: properties.coverage }, [], fault, kind)
    : null;
  const end = a.end;
  const numberAtEnd = end !== undefined && /^-?\d+(\.\d+)?$/.test(end);
  const textAtEnd = end !== undefined && !numberAtEnd;
  const elementAtEnd = (given.elements ?? []).some((one) => one.slot === 'end');
  /** A forecast stands in the place of `end` where no `end` is given. */
  const forecastAlone = end === undefined && (properties.forecast ?? undefined) !== undefined
    && !is('takes a forecast on a row only beside an end');
  const overText = textAtEnd && (properties.forecast ?? undefined) !== undefined
    && is('lets a forecast stand in place of a text at the end');
  const rowTakes = !is('takes no settings on a row') && (elementAtEnd
    ? is("adds its words beside the page's element at the end")
    : textAtEnd ? is('adds its words beside a text at the end') || overText
      : numberAtEnd || forecastAlone || (end === undefined && is('adds its words to a row without an end')))
    && (!given.story || is('adds its words in a story'));
  const takes = isTile || rowTakes;
  const hidden = base?.hidden ?? false;

  // The forecast, and whose number counts.
  const entry = is('takes no forecast') ? undefined : properties.forecast ?? undefined;
  const value = isTile ? a.value : end;
  const beside = entry !== undefined && value !== undefined;
  const fromForecast = takes && entry !== undefined && (value === undefined || is('lets a forecast count over the value') || overText);
  const likelyDay = entry?.likely !== undefined && isDay(entry.likely) ? entry.likely : null;
  const likelyTime = entry?.likely !== undefined ? momentOf(entry.likely) : null;
  const noFigure = fromForecast && likelyDay === null && likelyTime === null;
  const missing = fromForecast ? noFigure : base?.missing ?? false;

  const settings = ['bound', 'basis', 'over', 'as-of', 'full'];
  const none = settings.every((name) => a[name] === undefined) && entry === undefined;
  const speak = takes && (!hidden || is('says the settings of a hidden value'));
  const number = !missing;

  // Bound and basis.
  let bound: Piece[] = [];
  if (speak && a.bound !== undefined && !is('takes no bound') && (number || is('says the bound of a missing value'))) {
    bound = a.bound === 'at-least' ? [own('at-least')]
      : a.bound === 'at-most' ? [own(is('says at least for at most') ? 'at-least' : 'at-most')] : cannot('bound');
  }
  let basis: Piece[] = [];
  if (speak && a.basis !== undefined && !is('takes no basis') && (number || is('says the basis of a missing value'))) {
    basis = ['estimated', 'assumed', 'median', 'mean'].includes(a.basis)
      ? [own(is('says every kind of figure is estimated') ? 'estimated' : a.basis)] : cannot('basis');
  }
  if (none && speak && is('calls a figure estimated where nothing is given')) basis = [own('estimated')];
  const dropNumber = is('drops the number beside a word it cannot read')
    && [...bound, ...basis].some((one) => one.own === 'unreadable');

  // The span.
  const lost = missing && is('drops the span and the age with a missing value');
  let span: Piece[] = [];
  if (speak && !lost && a.over !== undefined && !is('takes no span')) {
    const text = a.over;
    const length = /^(?:PT(\d+)H|P(\d+)([DWMY]))$/.exec(text);
    const two = /^([\d-]{10})\/([\d-]{10})$/.exec(text);
    const mixed = /^P(\d+)([DWMY])(?:\d|T)/.exec(text);
    const units: Record<string, string> = { D: 'day', W: 'week', M: 'month', Y: 'year' };
    const said = (n: number, unit: string): Piece[] => {
      if (is('says a span as a time ahead')) return [page(`in ${n} ${unit}s`)];
      if (n === 1 && is('writes one of a unit as many')) return [page(`over 1 ${unit}s`)];
      return [own('over', { n, unit: unit === 'hour' && is('says a span of hours as days') ? 'day' : unit })];
    };
    let read: Piece[] | null = null;
    if (length) {
      const n = Number(length[1] ?? length[2]);
      if (n > 0 || is('takes a span of nothing')) read = said(n, length[1] ? 'hour' : units[length[3]!]!);
    } else if (two && isDay(two[1]!) && isDay(two[2]!)) {
      let [from, to] = [two[1]!, two[2]!];
      if (is('turns the two days of a span round')) [from, to] = from > to ? [to, from] : [to, from];
      if (is('leaves out the last day of a span') && to > from) to = nextDay(to, -1);
      if (from <= to || is('turns the two days of a span round')) read = [own('days', { from, to })];
    } else if (mixed && is('reads a mixed span by its first part')) {
      read = said(Number(mixed[1]), units[mixed[2]!]!);
    }
    span = read ?? (is('drops a span it cannot read') ? [] : [own('unreadable', { of: 'over' })]);
  }

  // The moment of the count.
  let age: Piece[] = [];
  const group = is('says the age of the group in every tile') ? given.group?.['as-of'] : undefined;
  let asOf = group ?? a['as-of'];
  if (asOf === undefined && a.full !== undefined && is('takes the clock for a moment that is not given')) {
    asOf = new Date(now).toISOString().replace('.000', '');
  }
  if (speak && !lost && asOf !== undefined && !is('takes no moment of the count')) {
    const time = momentOf(asOf, is('reads a moment without a zone'));
    const at = is('keeps the age it first said') && first['as-of'] === a['as-of'] ? CLOCK : now;
    const seconds = time === null ? 0 : (at - time) / 1000;
    if (time === null || seconds < -60) {
      if (time !== null && is('says a moment ahead as an age to come')) age = [page('as of in 1 min.')];
      else if (!is('says nothing of a moment that tells nothing')) age = [own('unreadable', { of: 'as-of' })];
    } else {
      const ago = (n: number, unit: string) => [own('as-of', { ago: { n, unit } })];
      const cut = (n: number) => (is('rounds an age to the nearest unit') ? Math.round(n) : Math.floor(n));
      if (seconds < 60) age = [own('as-of', { ago: 'now' })];
      else if (seconds < 3600) age = ago(cut(seconds / 60), 'minute');
      else if (seconds < 86_400) age = ago(cut(seconds / 3600), 'hour');
      else if (seconds < 30 * 86_400 || is('counts an old age in days for ever')) age = ago(cut(seconds / 86_400), 'day');
      else {
        const day = dayIn(time, zoneOfWriting);
        const year = day.slice(0, 4) !== dayIn(at, zoneOfWriting).slice(0, 4);
        age = [own('as-of', { day, year: year && !is('leaves the year out of an old day of another year') })];
      }
      if (a.full !== undefined && !is('takes no full')) {
        const day = dayIn(time, zoneOfWriting);
        const today = dayIn(at, zoneOfWriting);
        const shown = day === today || is('leaves the day out of the exact time') ? 'time'
          : day.slice(0, 4) === today.slice(0, 4) ? 'day' : 'year';
        age = [...age, own('exact', { at: asOf, shown })];
      }
    }
  }

  // The forecast.
  let likely: Piece[] = [];
  let range: Piece[] = [];
  let made: Piece[] = [];
  const fullRange = entry?.from !== undefined && entry.to !== undefined;
  const wide = fullRange && Date.parse(entry!.to!) - Date.parse(entry!.from!) >= DAY;
  if (fromForecast && (!hidden || is('says the settings of a hidden value'))) {
    const given = entry!.likely !== undefined;
    const calledMissing = given ? is('calls an unreadable likely day missing')
      : !is('calls a likely day that is not given unreadable');
    if (noFigure) {
      likely = is('says nothing of a forecast without a likely day') ? []
        : [calledMissing ? own('missing') : own('unreadable', { of: 'likely' })];
    }
    else {
      if (likelyDay !== null) {
        const day = givenDay(likelyDay);
        likely = [named(day) ?? { day }];
      } else {
        const near = Math.abs(likelyTime! - now) < 2 * DAY;
        const asHour = near
          ? !is('writes a near moment as its day') && (!wide || is('writes a near moment to the hour beside a wide range'))
          : is('writes a later moment to the hour');
        const hour = 3_600_000;
        const rounded = (is('cuts the hour instead of rounding it') ? Math.floor(likelyTime! / hour)
          : Math.round(likelyTime! / hour)) * hour;
        const shift = is('writes days and hours in UTC') && zone !== 'UTC';
        const day = dayIn(likelyTime!, zoneOfWriting);
        likely = asHour
          ? [named(day) ?? (shift ? page('the hour in UTC') : { hour: new Date(rounded).toISOString().replace('.000', '') })]
          : [named(day) ?? { day }];
      }
      const holds = !fullRange || (entry!.from! <= (likelyDay ?? entry!.likely!).slice(0, 10)
        && entry!.to! >= (likelyDay ?? entry!.likely!).slice(0, 10));
      /** A day stays that day; a moment is written as its day for the reader. */
      const asDay = (text: string) => {
        const moment = momentOf(text);
        if (moment === null) return text;
        return is('takes the days of a range and of the making as they are in UTC') ? text.slice(0, 10)
          : dayIn(moment, zoneOfWriting);
      };
      const daysAlone = is('takes a moment only for the likely day');
      const momentGiven = [entry!.from, entry!.to].some((text) => text !== undefined && momentOf(text) !== null);
      if (!is('drops the range') && !(daysAlone && momentGiven) && !(is('leaves out a range that does not hold the likely day') && !holds)) {
        if (fullRange) {
          let [from, to] = [entry!.from!, entry!.to!];
          if (is('turns a range round') && from > to) [from, to] = [to, from];
          range = [own('range', { from: givenDay(asDay(from)), to: givenDay(asDay(to)) })];
        } else if (!is('leaves out a range with one end')) {
          if (entry!.from !== undefined) range = [own('range-from', { from: givenDay(asDay(entry!.from)) })];
          if (entry!.to !== undefined) range = [own('range-to', { to: givenDay(asDay(entry!.to)) })];
        }
      }
      if (entry!.made === undefined) {
        if (!is('says nothing of a forecast without the day it was made')) made = [own('unreadable', { of: 'made' })];
      } else if (daysAlone && momentOf(entry!.made) !== null) {
        made = [own('unreadable', { of: 'made' })];
      } else if (!is('leaves out the day a forecast was made')) {
        const on = givenDay(asDay(entry!.made));
        made = [named(on) ?? own('made', { on })];
      }
    }
  }

  // The number itself.
  let figureValue: Piece[];
  if (fromForecast && !hidden) figureValue = likely;
  else if (!isTile) figureValue = end === undefined ? [] : [page(end)];
  else if (hidden) figureValue = base!.value === 'Hidden' ? [own('hidden')] : base!.value ? [page(base!.value)] : [];
  else if (base!.missing || a.value === undefined) figureValue = base!.value ? [own('missing')] : [];
  else figureValue = [page(a.value!)];
  if (isTile && stands && !fromForecast) figureValue = [];
  if (dropNumber) figureValue = [];

  const head = is('says the bound after the number') ? [...figureValue, ...bound] : [...bound, ...figureValue];
  const figureWords = is('puts the basis before the number') ? [...basis, ...head] : [...head, ...basis];

  const label = isTile ? [page(base!.label)] : [];
  const partial: Piece[] = base?.partial ? [own('count', { used: properties.coverage!.used, of: properties.coverage!.of })] : [];
  const note: Piece[] = isTile && a.note !== undefined ? [page(a.note)] : [];
  let added = [...partial, ...span, ...age, ...range, ...made];
  if (is('says the span before the partial count')) added = [...span, ...partial, ...age, ...range, ...made];
  if (is('says the age before the span')) added = [...partial, ...age, ...span, ...range, ...made];
  let after = is('puts the note before what it adds') ? [...note, ...added] : [...added, ...note];
  if (is('shows the partial count after the note')) after = [...span, ...age, ...range, ...made, ...note, ...partial];

  let reads = [...label, ...figureWords, ...after];
  if (!isTile) {
    const plain = runRow({
      steps: [{ do: 'render', width: given.width, attributes: a, properties: {} }], expect: {},
    } as unknown as ConformanceVector, fault, kind);
    reads = plain.parts.filter(Boolean).flatMap((words) => (words === end
      ? [...figureWords, ...added] : [page(words)]));
    // Without `end`, what stands in its place comes before the action, which is the last of the row's parts.
    if (end === undefined) {
      const action = plain.parts[plain.parts.length - 1] ? 1 : 0;
      reads = [...reads.slice(0, reads.length - action), ...figureWords, ...added, ...reads.slice(reads.length - action)];
    }
  }
  if (isTile && a.tone !== undefined && kind === 'a tile that shows its tone as a word beside the value') {
    const after_ = reads.indexOf(figureWords[figureWords.length - 1]!) + 1;
    reads = [...reads.slice(0, after_), own('tone', { tone: a.tone }), ...reads.slice(after_)];
  }
  if (partial.length && a.tone === undefined && is('says a warning beside a partial count')) reads = [...reads, own('tone', { tone: 'warning' })];
  if (isTile && a.tone !== undefined && is('says the tone word twice beside the value')) {
    reads = [...reads, own('tone', { tone: a.tone }), own('tone', { tone: a.tone })];
  }
  const without = (pieces: Piece[], words: Piece[]) => pieces.filter((one) => !words.includes(one));
  let tells = reads;
  if (is('says the bound to the eye only')) tells = without(tells, bound);
  if (is('says the basis to the eye only')) tells = without(tells, basis);

  // Foreign pages.
  const english = (pieces: Piece[]) => pieces.map((one) => {
    if (given.lang === undefined) return one;
    if (is('keeps its English words on every page') && one.own !== undefined) return page(`English ${String(one.own)}`);
    if (is('writes days and ages in English on every page') && ['as-of', 'days', 'made'].includes(String(one.own))) {
      return page('an English date');
    }
    return one;
  });

  // The name of the value's link, and what is read after it.
  const linked = isTile && base!.linked;
  let nameParts: Piece[] | null = null;
  let afterLink: Piece[] | null = null;
  if (linked) {
    const tone: Piece[] = base!.name.includes('warning') && a.tone !== undefined ? [own('tone', { tone: a.tone })] : [];
    const inName = [
      ...(is('leaves the bound out of the name of the link') ? [] : bound), ...figureValue,
    ];
    const saidBasis = is('leaves the basis out of the name of the link') ? [] : basis;
    let parts = [...label, ...inName, ...(is('puts the tone word before the basis')
      ? [...tone, ...saidBasis] : [...saidBasis, ...tone])];
    if (is('puts the tone word before the label')) parts = [...tone, ...label, ...inName, ...saidBasis];
    if (is('names the link of a tile by its value alone')) parts = figureValue;
    if (is('names the link of a tile by its label alone')) parts = label;
    const taken: Piece[] = [
      ...(is('takes the span into the name of the link') ? span : []),
      ...(is('takes the age into the name of the link') ? age : []),
      ...(is('takes all that it adds into the name of the link') ? after : []),
      ...(is('takes the partial count and the note into the name of the link') || is('puts the link around the whole tile')
        ? [...partial, ...note] : []),
    ];
    nameParts = [...parts, ...taken];
    afterLink = without(after, taken);
  }

  // What the part keeps beside what it draws.
  const tip = hidden && is('keeps the settings of a hidden value in a tip') ? `${value ?? ''} ${a.over ?? ''}` : '';
  return {
    reads: english(given.direction === 'rtl' && is('puts the words in the other order from right to left')
      ? [...reads].reverse() : reads),
    tells: english(tells), nameParts, afterLink, tip, valueHidden: hidden,
    // A forecast beside a text as `end` is told of too: `end` counts.
    warnedTimes: beside && (takes || (textAtEnd && !given.story && !is('takes no settings on a row')))
      ? (is('does not tell of a value beside a forecast') ? 0
        : kind === 'a part that tells the developer twice of a value beside a forecast' ? 2 : 1)
      : entry !== undefined && is('tells of every forecast') ? 1 : 0,
  };
}

/** One figure as a right part, or a part with one named fault, has it after all the steps of a case. */
function runFigure(vector: ConformanceVector, fault?: Sample, kind?: RightKind): Record<string, unknown> {
  const is = (sample: Sample) => fault === sample;
  const [given, ...later] = vector.steps as unknown as [Given, ...Later[]];
  const first = given.tile ?? given.row!;
  let attributes: Record<string, string> = { ...first };
  let properties: FigureProperties = { ...given.properties };
  let passed = 0;
  /** As the contract has a driver read it: one word that says the tone given, and nothing else, is left out. */
  const untoned = (pieces: Piece[], hidden: boolean) => {
    const at = hidden || attributes.tone === undefined ? -1
      : pieces.findIndex((one) => one.own === 'tone' && one.tone === attributes.tone);
    return pieces.filter((_, i) => i !== at);
  };
  const whole = () => drawFigure(given, attributes, properties, passed, first, fault, kind);
  const draw = () => {
    const drawn = whole();
    return { ...drawn, reads: untoned(drawn.reads, drawn.valueHidden), tells: untoned(drawn.tells, drawn.valueHidden) };
  };
  const readings: Record<string, unknown>[] = [];
  for (const step of later) {
    if (step.do === 'pass') passed += step.ms!;
    if (step.do === 'read') {
      const seen = draw() as Record<string, unknown>;
      readings.push(Object.fromEntries(step.of!.map((key) => [key, seen[key]])));
    }
    if (step.do === 'set' && !is('keeps its first drawing when something is set later')
      && !(given.row && is('reads the settings of a row only when it connects'))) {
      const next: Record<string, string> = { ...attributes };
      for (const [name, value] of Object.entries(step.attributes ?? {})) {
        if (value !== null) next[name] = value;
        else if (!is('keeps a setting that is taken away')) delete next[name];
      }
      attributes = next;
      const kept = is('keeps a setting that is taken away') && step.properties?.forecast === null;
      properties = { ...properties, ...step.properties, ...(kept ? { forecast: properties.forecast } : {}) };
    }
  }
  const drawn = draw();
  const plainAttributes = Object.fromEntries(Object.entries(attributes)
    .filter(([name]) => !['bound', 'basis', 'over', 'as-of', 'full'].includes(name)));
  const { forecast: _, ...plainProperties } = properties;
  const plain = drawFigure(given, plainAttributes, plainProperties, passed, first, fault, kind);
  let serial = 0;
  const written = (one: typeof drawn) => {
    const ids = kind === 'a part that names its pieces by ids of its own' ? [`id-${serial++}`, `id-${serial++}`] : [];
    const text = JSON.stringify([one.reads, one.tells, one.nameParts, one.tip, ids]);
    // As the contract has a driver compare: a generated id by the order in which it first stands.
    const found = [...new Set(text.match(/id-\d+/g) ?? [])];
    return text.replace(/id-\d+/g, (id) => `generated-${found.indexOf(id)}`);
  };
  const expected = vector.expect as Record<string, unknown>;
  const list = (key: string) => (expected[key] as string[] | undefined) ?? [];
  const narrow = given.width <= 320;
  return {
    reads: drawn.reads,
    tells: drawn.tells,
    nameParts: drawn.nameParts,
    afterLink: drawn.afterLink,
    readings,
    warnedTimes: drawn.warnedTimes,
    warned: drawn.warnedTimes > 0,
    sameAsWithout: written(whole()) === written(plain),
    noText: list('noText').filter((part) => !JSON.stringify(drawn.reads).includes(part)),
    nowhere: list('nowhere').filter((part) => !written(drawn).includes(part)),
    sideScroll: narrow && (is('scrolls sideways where the words do not fit') || is('keeps one line on a narrow screen')),
    figureShownWhole: !(narrow && is('cuts the words that do not fit')),
    numberNotSmaller: !is('writes the number smaller than the words'),
  };
}
