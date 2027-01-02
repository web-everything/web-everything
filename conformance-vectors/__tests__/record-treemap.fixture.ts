/**
 * A logic model of Record Treemap. It draws nothing: it works out, from the inputs and steps of a case, what a right
 * part would let a driver observe, or what a part with one named fault would. Every fault works in every case. It proves
 * no driver.
 */
import type { ConformanceVector } from '../schema.js';
import { asTheContractSays, cellsFollowed, type Runs } from './refused-presses.js';

/** The faulty samples, by the words of their lines in the harness contract. */
export const samples = [
  'shows only what a box has itself', 'gives an open box no box for itself', 'ignores own-label',
  'counts nothing itself as a gap', 'takes a leaf without an amount as zero', 'draws an amount below zero by its size',
  'drops an unreadable amount without a word', 'lists a zero as missing', 'says no sum is partial', 'ignores coverage',
  'says nothing above of what is hidden', 'counts the hidden amount in the sums',
  'shares the level as if the hidden amount counted', 'keeps a hidden number in a tooltip', 'gives every box the same area',
  'keeps the order given', 'draws what is too small on its own', 'ignores max-boxes',
  'takes a max-boxes that cannot be read as one', 'says how many are in other and not how much',
  'sends an event when other is opened', 'does not open other', 'spreads the unassigned over the others',
  'puts the unassigned by its size', 'colours the unassigned like any box', 'drops a box whose parent is not there',
  'draws a circle in the top level', 'lets the second of two equal keys count', 'does not warn the developer',
  'does not open by a press', 'does not open by Enter', 'does not open by a blank', 'does not open from a row',
  'sends the event twice', 'tells the new level as the one left', 'sends the event before it draws', 'sends an event when the page sets the level',
  'ignores a level that the page sets later', 'shows nothing for an unknown level', 'leaves the focus behind after opening',
  'moves the focus out of the rows', 'gives the drawing no name', 'focuses the first box after going back',
  'does not lead back from the trail', 'steps back one level only', 'ignores root-label', 'writes no unit',
  'leaves the note out of the row', 'makes no link in the row', 'gives no way in from a row', 'cuts the name in the row too',
  'lets a long name run out of its box', 'tells boxes apart by colour alone', 'cuts boxes off in a narrow place',
  'keeps boxes side by side in a narrow place', 'cuts large text off', 'starts the trail at the left in a right-to-left page',
  'slides whatever the reader asks', 'shows the whole again after new amounts', 'loses the focus on new amounts',
  'draws after each change', 'shows the whole when the open box is gone', 'ignores the empty text',
  'says nothing when there is no record and no empty text', 'draws boxes for a sum of zero', 'ignores caption-hidden',
  'hides the name from assistive technology too', 'gives the pieces names of its own', 'reads a label as markup', 'reads a text as markup in the drawing',
  'writes the key on the box', 'forgets the level when other is opened', 'lets the keyboard reach only the first row',
  'hides the name from sight unasked',
  'ignores table-hidden',
  'ignores a table-hidden that the page sets later',
  'keeps the table left out once it was',
  'leaves out the words beside the map with the table',
  'keeps a row for what is too small to press',
  'makes no link of a box',
  'gives a linked box to the pointer only',
  'gives a linked box to the keyboard only',
  'gives a linked box no name',
  'does not say where a box leads',
  'gives the followed page a handle',
  'sends the whole address as referrer',
  'asks for an address before it is pressed',
  'links a refused address',
  'follows a refused address by a script', 'follows a refused address on a later press only',
  'sends the press on a link elsewhere', 'stops the press on a link',
  'stops on a box without a link',
  'links a box without a name',
  'makes a box that opens a link instead',
  'leaves out the row link of a box that opens',
  'gives away the link of a hidden record',
  'links an object that lacks what it needs',
  'links an object of an unknown kind or state',
  'leaves out the origin of an address object on the page\'s own site',
  'says nothing of a text that names another address',
  'leaves the amount out though everything fits',
  'leaves the share out before the amount',
  'leaves the name out before the amount',
  'leaves every word out when not all fit',
  'keeps the amount where only the name fits',
  'keeps the amount where the name does not fit',
  'keeps the share where the name does not fit',
  'cuts off the amount that does not fit',
  'ends a name with dots in its box',
  'leaves out of the row what does not fit in the box',
  'takes the edge from a box without words',
  'gives a box only the words it shows as its name',
  'leaves the note out of the name of a box',
  'shows the full text unasked',
  'shows nothing more on hover',
  'shows nothing more on focus',
  'does not open a box without words',
  'takes the link from a box without words',
  'puts the unassigned into other before what is smaller',
  'never puts the unassigned into other',
  'puts other after the unassigned',
  'does not name the unassigned that is in other',
  'names the unassigned in other without its share',
  'names the unassigned beside the map though it has its box',
  'turns to one column already at 480',
  'turns to one column only far below 480',
  'measures the window and not its own room',
  'stays in one column once it was narrow',
  'sends an event when the room changes',
  'makes a box of a column only as wide as its words',
  'puts the boxes of a column smallest first',
  'makes a box of a column as low as its share',
  'gives every box of a column the same height',
  'makes the box for others the lowest of a column',
  'writes the partial count of a hidden amount', 'keeps the partial count of a hidden amount in a tooltip',
  'does not say what the open box lacks', 'opens a box with nothing in it', 'sends an event for a box with nothing in it',
  'makes the way in from a row too small to press', 'draws a box smaller than the room it is given',
  'says nothing of a refused link in the row',
  'does not say where the link of a row leads',
  'says nothing in the row of a text that names another address',
  'drops the link with an amount that is not known',
  'looks only at the first of several entries', 'hides only what is given the reason hidden',
  'announces new amounts',
  'writes numbers in the form of another language',
  'rounds a small amount to zero',
  'shows only the first words of a long name',
  'shows the full text only when something is left out of the box',
  'does not say where a box without words leads',
  'leaves the origin out of the text on hover and focus',
  'leaves the warning out of the text on hover and focus',
  'gives the origin of a linked box only on hover and focus',
  'gives the warning of a linked box only on hover and focus', 'gives a link only the name of its record',
  'gives a link the whole text as its name where not all words fit',
  'gives a link the whole text as its name where only some words fit',
  'gives a hidden amount in the text on hover and focus',
  'gives a hidden amount in the text on hover and focus beside short numbers only',
  'reads the text on hover as markup',
  'reads the text on focus as markup',
  'shows the key in the text on hover and focus',
  'works out the share beside the map with the hidden amount',
  'writes the key into level',
  'keeps all the rows when other is opened',
  'keeps the total of the level when other is opened', 'counts all that is below the open record again in opened other',
  'keeps the sum that it had when only the lists change', 'says only at least where something is hidden too',
  'says no at least in opened other for what the open record itself lacks',
  'does not lead back from other',
  'sends an event on the way back from other',
  // Short numbers.
  'counts the hidden amount in short numbers only',
  'warns again for an unknown number word on redraw',
  'ignores number',
  'writes short numbers unasked',
  'ignores a number that the page sets later',
  'keeps the short form once it was',
  'takes an unknown number word for compact',
  'says nothing of an unknown number word',
  'writes the boxes in full and only the sum short',
  'writes the sum in full and only the boxes short',
  'rounds to two figures',
  'writes the short forms of English on every page',
  'shortens a number that the language writes in full',
  'rounds a number that it writes in full',
  'rounds up beside at least',
  'cuts every short number down',
  'writes the amount of the box for others in full',
  'rounds up in the box for others beside at least',
  'cuts the amount of the box for others down where only another box lacks something',
  'leaves the unit off a short number',
  'shows the short amount however narrow the box is',
  'writes the short form in the name of a box',
  'writes the short form in the text on hover and focus',
  'writes the short form in the rows',
  'writes the short form beside the map',
  'gives assistive technology the short sum',
  'gives assistive technology the short sum beside the full one',
  'puts no full sum in its table',
  'writes the short sum in its table', 'writes a tiny sum in its table as zero', 'puts no sum in its table where it is out of sight',
  // A colour that stays.
  'gives only mixed unnumbered records the first colour',
  'warns again for a bad series entry on redraw', 'warns of one bad series entry only',
  'ignores series',
  'gives what is below a numbered record no number',
  'takes the number of the top record rather than the nearest', 'takes the number above before its own',
  'counts data-series from one',
  'begins data-series again above six', 'leaves the number off beside something unassigned',
  'counts the number of something unassigned from one', 'numbers something unassigned by its place',
  'has no colour above six',
  'takes zero for the first colour',
  'takes a fraction for a number',
  'takes a text for a number',
  'takes a number below zero by its size',
  'says nothing of a series entry that is no number',
  'warns for every record without a number',
  'colours by place though a record has a number',
  'colours the box for others by a number in it',
  'colours the unassigned by its number',
  'keeps a colour with its place when the order changes',
  'leaves data-series off the rows',
  'gives a record without a number the first colour',
  'draws no edge between two boxes of one colour',
  'ignores series that the page sets later',
  'keeps the colours of a series that is gone',
  // The sum.
  'hides a sum with something hidden only on an opened level',
  'writes a hidden amount in the unplaced list',
  'writes no sum above the map',
  'adds up only the boxes that have a place of their own',
  'keeps the sum of the whole on an opened level',
  'ignores sum-hidden',
  'ignores a sum-hidden that the page sets later',
  'keeps the sum out of sight once it was',
  'hides the sum from assistive technology too',
  'hides the sum that lacks something too',
  'keeps the sum in sight only where something is missing',
  'keeps the sum in sight only where something is hidden',
  'keeps the words of an incomplete sum without its number',
  'keeps the number of an incomplete sum without its words',
  'shows the sum again on an opened level',
  'hides an incomplete sum on an opened level',
  'keeps the sum in sight where anything in the tree is missing',
  'hides the trail with the sum',
  // What the reviews found missing.
  'leaves at least off the box for others',
  'says at least on the box for others where only another box lacks something',
  'keeps at least of the level in opened other',
  'hides the sum in opened other where it is out of sight',
  'rounds up in a box that lacks something only below it',
  'leaves the partial count off what an open record has itself',
  'keeps hidden only what was hidden when first drawn',
  'gives away the link of a record hidden in the other way',
  'says nothing hidden to assistive technology beside short numbers',
  'warns once for each value that is no number',
  'begins data-series again above six in the rows only',
  'keeps the link of an amount that is hidden later',
] as const;
export type Sample = (typeof samples)[number];

/** Choices that the rules leave to a part. A right part may take any of them, and passes every case with it. */
export const choices = [
  'puts the full sum in its table only where the sum drawn is short',
  'draws no amount in the box for others',
] as const;
export type Choice = (typeof choices)[number];

type Entry = { reason?: string; hidden?: boolean } | null | undefined;
type Lists = {
  keys?: unknown[]; parents?: unknown[]; labels?: (string | null)[]; values?: unknown[]; notes?: (string | null)[];
  links?: unknown[]; absences?: (Entry | Entry[])[]; coverage?: ({ used: number; of: number; missing: number } | null)[];
  unassigned?: (boolean | null)[]; series?: unknown[];
};
/** An amount that a case expects to be written: the number and its form. */
type Amount = [number, 'full' | 'short' | 'short, cut down'];

/** The texts of an amount that a driver makes with the platform's own number forms. */
export function amountText([n, form]: Amount, lang: string): string {
  // Significant digits leave leading fractional zeroes unbounded, including subnormal values.
  const whole = new Intl.NumberFormat(lang, { maximumSignificantDigits: 21 }).format(n);
  if (form === 'full') return whole;
  const options = (roundingMode: string) => (
    { notation: 'compact', maximumSignificantDigits: 3, roundingMode } as Intl.NumberFormatOptions);
  // Whether the language has a short form for the number at all; cut down, it never moves up into one.
  const has = new Intl.NumberFormat(lang, options('trunc')).formatToParts(n).some((part) => part.type === 'compact');
  if (!has) return whole;
  return new Intl.NumberFormat(lang, options(form === 'short' ? 'halfExpand' : 'trunc')).format(n);
}
const plainBlanks = (text: string) => text.replace(/\s+/g, ' ').trim();
type LinkObject = {
  kind?: string; state?: string; href?: string; origin?: string; standard?: string; id?: string; reason?: string; flag?: string;
};
type Step = {
  do: string; lang?: string; on?: unknown[]; key?: string; width?: number; window?: number; textSize?: number; direction?: string;
  motion?: string; fit?: Record<string, string>; size?: Record<string, [number, number]>;
  attributes?: Record<string, string | null>; properties?: Lists;
};

export function runVector(
  vector: ConformanceVector, fault?: Sample, runs: Runs = asTheContractSays, taken: readonly Choice[] = [],
): Record<string, unknown> {
  const takes = (choice: Choice) => taken.includes(choice);
  const steps = vector.steps as unknown as Step[];
  const first = steps[0] as Step;
  const is = (sample: Sample) => fault === sample;
  const attributes = { ...first.attributes } as Record<string, string>;
  const p: Lists = { ...first.properties };
  let width = first.width ?? 800;
  const windowWidth = first.window ?? width;
  /** How much of the words of a record's box there is room for. */
  const fitOf = (r: number) => first.fit?.[r] ?? 'all';
  /** Whether a box has no room for the name; `nothing` has none for the short form of the amount either. */
  const noName = (r: number) => fitOf(r) === 'none' || fitOf(r) === 'nothing';
  const warnings = new Set<string>();
  let warningEpoch = 0;
  const warn = (what = 'other') => {
    const repeats = (what === 'number' && is('warns again for an unknown number word on redraw'))
      || (what.startsWith('series ') && is('warns again for a bad series entry on redraw'));
    if (!is('does not warn the developer')) warnings.add(repeats ? `${what} redraw ${warningEpoch}` : what);
  };

  const number = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

  /** Everything that follows from the lists. */
  const read = () => {
    const length = Math.max(0, ...[p.keys, p.labels, p.values, p.parents].map((list) => list?.length ?? 0));
    const keys = Array.from({ length }, (_, i) => p.keys?.[i] as string | undefined);
    const indexOf = (key: unknown) => keys.indexOf(key as string);
    const parentOf = (i: number) => (p.parents?.[i] ?? null) as string | null;
    const all = Array.from({ length }, (_, i) => i);
    const twice = (i: number) => keys[i] !== undefined && indexOf(keys[i]) < i && !is('lets the second of two equal keys count');
    const wrong = (i: number) => {
      const seen = new Set<number>();
      let now = i;
      for (;;) {
        if (twice(now)) return true;
        if (seen.has(now)) return !is('draws a circle in the top level');
        seen.add(now);
        const parent = parentOf(now);
        if (parent === null) return false;
        if (indexOf(parent) < 0) return true;
        now = indexOf(parent);
      }
    };
    const placed = all.filter((i) => !wrong(i));
    const unplaced = all.filter((i) => wrong(i));
    if (unplaced.length) warn();
    const circle = (i: number) => is('draws a circle in the top level') && parentOf(i) !== null
      && indexOf(parentOf(i)) >= 0 && placed.includes(i) && (() => {
        const seen = new Set<number>();
        let now = i;
        while (now >= 0 && !seen.has(now)) { seen.add(now); now = parentOf(now) === null ? -1 : indexOf(parentOf(now)); }
        return now >= 0;
      })();
    const childrenOf = (i: number | null) => placed.filter((c) => (i === null
      ? parentOf(c) === null || circle(c) : !circle(c) && parentOf(c) === keys[i]));

    const own = (i: number): { n: number | null; why: string | null } => {
      const raw = (is('keeps hidden only what was hidden when first drawn') ? first.properties?.absences : p.absences)?.[i];
      const entries = (Array.isArray(raw) ? raw : [raw]).slice(0, is('looks only at the first of several entries') ? 1 : undefined);
      const value = p.values?.[i];
      if (entries.some((e) => e?.reason === 'hidden' || (e?.hidden === true && !is('hides only what is given the reason hidden')))) return { n: null, why: 'hidden' };
      if (value === null || value === undefined || value === '') {
        if (entries[0]) return { n: null, why: entries[0].reason === 'unknown' ? 'unknown' : 'none' };
        if (childrenOf(i).length && !is('counts nothing itself as a gap')) return { n: null, why: null };
        return is('takes a leaf without an amount as zero') ? { n: 0, why: null } : { n: null, why: 'none' };
      }
      if (number(value) && value >= 0) return value === 0 && is('lists a zero as missing') ? { n: null, why: 'none' } : { n: value, why: null };
      if (number(value) && is('draws an amount below zero by its size')) return { n: -value, why: null };
      return { n: null, why: 'unreadable' };
    };

    const sum = (i: number, path: number[] = []): { n: number | null; hidden: boolean; partial: boolean; secret: number } => {
      const mine = own(i);
      const secret = mine.why === 'hidden' && number(p.values?.[i]) ? (p.values![i] as number) : 0;
      let n = mine.n;
      let hidden = mine.why === 'hidden';
      let partial = (mine.why !== null && mine.why !== 'hidden') || (!is('ignores coverage') && (p.coverage?.[i]?.missing ?? 0) > 0);
      let secrets = secret;
      if (!path.includes(i) && !is('shows only what a box has itself')) {
        for (const child of childrenOf(i)) {
          const below = sum(child, [...path, i]);
          if (below.n !== null) n = (n ?? 0) + below.n;
          hidden ||= below.hidden;
          partial ||= below.partial;
          secrets += below.secret;
        }
      }
      if (n !== null && is('counts the hidden amount in the sums')) n += secrets;
      return { n, hidden, partial, secret: secrets };
    };

    return { length, keys, indexOf, parentOf, placed, unplaced, childrenOf, own, sum };
  };

  let level: string | null = null;
  let otherOpen = false;
  let focusOn: unknown = 'part';
  const events: [string | null, string | null][] = [];
  let eventsAfterChange = true;

  /** The boxes of the level that is shown. */
  const view = () => {
    const tree = read();
    const open = level === null ? null : tree.indexOf(level);
    type Item = { r: number; n: number | null; why: string | null; itself: boolean; hidden: boolean; partial: boolean; secret: number; opens: boolean; unassigned: boolean };
    const unassigned = (r: number) => p.unassigned?.[r] === true;
    const items: Item[] = tree.childrenOf(open).map((r) => {
      const total = tree.sum(r);
      return {
        r, n: total.n, why: total.n === null ? tree.own(r).why ?? 'none' : null, itself: false, hidden: total.hidden && total.n !== null,
        partial: total.partial && total.n !== null, secret: total.secret, opens: tree.childrenOf(r).length > 0, unassigned: unassigned(r),
      };
    });
    if (open !== null && !is('gives an open box no box for itself')) {
      const mine = tree.own(open);
      if (mine.n !== null || mine.why !== null) {
        items.push({
          r: open, n: mine.n, why: mine.why, itself: true, hidden: false,
          partial: mine.n !== null && !is('ignores coverage') && (p.coverage?.[open]?.missing ?? 0) > 0,
          secret: mine.why === 'hidden' && number(p.values?.[open]) ? (p.values![open] as number) : 0, opens: false, unassigned: false,
        });
      }
    }
    let withArea = items.filter((item) => (item.n ?? 0) > 0);
    if (is('spreads the unassigned over the others')) withArea = withArea.filter((item) => !item.unassigned);
    const total = withArea.reduce((t, item) => t + item.n!, 0);
    const ordered = is('keeps the order given')
      ? [...withArea].sort((a, b) => a.r - b.r)
      : [...withArea].sort((a, b) => (is('puts the unassigned by its size') ? 0 : Number(a.unassigned) - Number(b.unassigned)) || b.n! - a.n!);

    const asked = attributes['max-boxes'];
    const readable = asked !== undefined && /^[1-9]\d*$/.test(asked);
    let max = readable ? Number(asked) : Infinity;
    if (asked !== undefined && !readable && is('takes a max-boxes that cannot be read as one')) max = 1;
    if (is('ignores max-boxes')) max = Infinity;
    // Size alone decides what has a box of its own; the order shown is another matter.
    const bySize = is('puts the unassigned into other before what is smaller') || is('keeps the order given')
      ? [...ordered] : [...ordered].sort((a, b) => b.n! - a.n!);
    let own = bySize.filter((item) => item.n! / total >= 0.001 || is('draws what is too small on its own'));
    if (own.length + (own.length < bySize.length ? 1 : 0) > max) own = own.slice(0, max - 1);
    if (is('never puts the unassigned into other')) own = [...own, ...ordered.filter((item) => item.unassigned && !own.includes(item))];
    let alone = ordered.filter((item) => own.includes(item));
    let rest = ordered.filter((item) => !own.includes(item));
    if (otherOpen) { alone = rest; rest = []; }
    const shown = otherOpen ? alone : ordered;
    return { tree, items, ordered: shown, alone, rest, total: shown.reduce((t, item) => t + item.n!, 0) };
  };

  const levelName = (tree: ReturnType<typeof read>) => (level === null
    ? (is('ignores root-label') ? 'Whole' : attributes['root-label']) : p.labels?.[tree.indexOf(level)] ?? '');

  const trailOf = () => {
    const tree = read();
    const names: (string | null | undefined)[] = [];
    const keys: (string | null)[] = [];
    for (let at = level; at !== null; at = tree.parentOf(tree.indexOf(at))) {
      names.unshift(p.labels?.[tree.indexOf(at)]);
      keys.unshift(at);
    }
    names.unshift(is('ignores root-label') ? 'Whole' : attributes['root-label']);
    keys.unshift(null);
    return { names, keys };
  };

  const setLevel = (asked: string | null | undefined) => {
    level = null;
    if (asked === null || asked === undefined || asked === '') return;
    const tree = read();
    if (tree.placed.includes(tree.indexOf(asked))) level = asked;
    else {
      warn();
      if (is('shows nothing for an unknown level')) level = asked;
    }
  };

  /** The key that the part itself has put into its level attribute. */
  let ownKey: string | null = null;
  const send = (left: string | null) => {
    if (is('writes the key into level')) {
      ownKey = level;
      if (level === null) delete attributes.level;
      else attributes.level = level;
    }
    if (is('sends the event before it draws')) eventsAfterChange = false;
    const told: [string | null, string | null] = is('tells the new level as the one left') ? [level, level] : [left, level];
    events.push(told);
    if (is('sends the event twice')) events.push(told);
  };

  const open = (r: number, from: 'box' | 'rows') => {
    const tree = read();
    if (!tree.childrenOf(r).length && !is('opens a box with nothing in it')) {
      if (is('sends an event for a box with nothing in it')) send(level);
      return;
    }
    const left = level;
    level = tree.keys[r] as string;
    otherOpen = false;
    send(left);
    if (is('leaves the focus behind after opening')) focusOn = 'other';
    else if (from === 'rows' && !is('moves the focus out of the rows')) focusOn = 'rows';
    else {
      const next = view().alone.find((item) => item.opens);
      focusOn = next ? ['box', next.r] : 'drawing';
    }
  };

  const back = (name: unknown) => {
    if (is('does not lead back from the trail')) return;
    const trail = trailOf();
    let at = trail.names.indexOf(name as string);
    if (name === 'All work' && is('ignores root-label')) at = 0;
    if (at < 0) return;
    if (is('steps back one level only')) at = trail.keys.length - 2;
    // The name of the level that holds "other" leads out of it; the level is the same, so nothing is sent.
    if (otherOpen && at === trail.keys.length - 1) {
      if (is('does not lead back from other')) return;
      otherOpen = false;
      if (is('sends an event on the way back from other')) send(level);
      const now = view();
      const opening = now.alone.find((item) => item.opens);
      if (is('focuses the first box after going back')) focusOn = opening ? ['box', opening.r] : 'drawing';
      else focusOn = now.rest.length ? ['box', 'other'] : 'drawing';
      return;
    }
    if (at === trail.keys.length - 1) return; // the level that is shown leads nowhere
    otherOpen = false;
    const came = trail.keys[at + 1] as string;
    const left = level;
    level = trail.keys[at] ?? null;
    send(left);
    const boxes = view().alone;
    const box = is('focuses the first box after going back')
      ? boxes.find((item) => item.opens) : boxes.find((item) => item.r === read().indexOf(came));
    focusOn = box ? ['box', box.r] : 'drawing';
  };

  const act = (on: unknown[], how: string) => {
    if (how === 'press' && on[0] !== 'trail' && is('does not open by a press')) return;
    if (how === 'Enter' && is('does not open by Enter')) return;
    if (how === ' ' && is('does not open by a blank')) return;
    if (on[0] === 'box' && noName(on[1] as number) && is('does not open a box without words')) return;
    if (on[0] === 'box') {
      const now = view();
      const item = now.alone.find((one) => one.r === on[1]);
      if (item && !(item.opens && boxLink(now.tree, item))) open(on[1] as number, 'box');
    }
    else if (on[0] === 'row') {
      if (!is('does not open from a row') && !is('gives no way in from a row')) open(on[1] as number, 'rows');
    } else if (on[0] === 'trail') back(on[1]);
    else if (on[0] === 'other' && is('does not open other')) focusOn = ['box', 'other']; // pressed, so it has the focus
    // Where nothing stands in "other" there is no such box, so a press on it does nothing.
    else if (on[0] === 'other' && view().rest.length) {
      otherOpen = true;
      if (is('sends an event when other is opened')) send(level);
    }
  };

  const hasTableOff = () => attributes['table-hidden'] !== undefined && !is('ignores table-hidden');
  let tableOff = hasTableOff();

  type Address = { href: string; origin: string; refused: boolean; saysOrigin: boolean; otherText: boolean };
  /** The address that a link input leads to, or that it is refused, or null where it is no link. */
  const resolve = (raw: unknown): Address | null => {
    if (raw === null || raw === undefined || raw === '') return null;
    const refused = { href: String(raw), origin: '', refused: true, saysOrigin: false, otherText: false };
    let address: unknown = raw;
    let ofAddress = false;
    let otherText = false;
    if (typeof raw === 'object') {
      const link = raw as LinkObject;
      const loose = is('links an object of an unknown kind or state') && link.href !== undefined;
      if (link.kind !== 'address' && link.kind !== 'record' && !loose) return refused;
      if (link.state === 'absent') return null;
      if (link.state === 'refused') return link.reason ? refused : null;
      if (link.state !== 'resolved' && !loose) return refused;
      const whole = link.kind === 'record' ? link.standard && link.id : link.origin;
      if (!link.href || (!whole && !loose && !is('links an object that lacks what it needs'))) return null;
      address = link.href;
      ofAddress = link.kind === 'address';
      otherText = link.flag === 'text-names-another-address';
    }
    if (typeof address !== 'string') return refused;
    const url = new URL(address, 'https://app.example/list');
    const plain = (url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password;
    const saysOrigin = url.origin !== 'https://app.example'
      || (ofAddress && !is('leaves out the origin of an address object on the page\'s own site'));
    return plain ? { href: url.href, origin: url.origin, refused: false, saysOrigin, otherText } : refused;
  };

  /** The link of a record, where it may be drawn. */
  const linkOf = (tree: ReturnType<typeof read>, r: number) => {
    if (tree.own(r).why === 'unknown' && is('drops the link with an amount that is not known')) return null;
    if (!p.labels?.[r] && !is('links a box without a name')) return null;
    const otherWay = () => [p.absences?.[r]].flat().every((e) => e?.reason !== 'hidden');
    // A part that looks at what is hidden only where it first draws: the link stays on the row of an amount hidden later.
    const heldFromFirst = is('keeps the link of an amount that is hidden later')
      && !/"hidden"/.test(JSON.stringify((first.properties as { absences?: unknown[] } | undefined)?.absences?.[r] ?? null));
    if (tree.own(r).why === 'hidden' && !is('gives away the link of a hidden record') && !heldFromFirst
      && !(is('gives away the link of a record hidden in the other way') && otherWay())) return null;
    const link = resolve(p.links?.[r]);
    return link && (!link.refused || is('links a refused address')) ? link : null;
  };

  /** The link that the box of an item is. */
  const boxLink = (tree: ReturnType<typeof read>, item: { r: number; opens: boolean }) => (
    is('makes no link of a box') || (noName(item.r) && is('takes the link from a box without words'))
    || (item.opens && !is('makes a box that opens a link instead'))
      ? null : linkOf(tree, item.r));

  /** What the level that is shown holds, and which of it has a row in the part's own table. */
  const draw = () => {
    const now = view();
    const { items, ordered, rest } = now;
    const listed = [...ordered, ...items.filter((item) => !ordered.includes(item) && !(item.unassigned && is('spreads the unassigned over the others')))];
    const rows = listed.filter((item) => !(item.why === 'unreadable' && is('drops an unreadable amount without a word')));
    // With "other" open, the rows are those of the boxes that it held.
    const held = otherOpen && !is('keeps all the rows when other is opened') ? rows.filter((item) => ordered.includes(item)) : rows;
    const shown = !tableOff ? held : held.filter((item) => is('keeps a row for what is too small to press') && rest.includes(item));
    return { ...now, rows, shown };
  };
  let rowsBefore: number[] = [];

  /** Whether the boxes stand one below the other. */
  const column = () => {
    if (is('keeps boxes side by side in a narrow place')) return false;
    const room = is('measures the window and not its own room') ? windowWidth : width;
    if (is('turns to one column already at 480')) return room <= 480;
    return room < (is('turns to one column only far below 480') ? 400 : 480);
  };

  /** The words shown in the box of a record, whole. */
  const wordsIn = (r: number) => {
    const room = fitOf(r);
    if (room === 'all') return is('leaves the amount out though everything fits') ? ['name', 'share'] : ['name', 'amount', 'share'];
    if (room === 'nothing' && is('shows the short amount however narrow the box is')) return ['amount'];
    if (room === 'none' || room === 'nothing') {
      if (is('keeps the amount where the name does not fit')) return ['amount'];
      return is('keeps the share where the name does not fit') ? ['share'] : [];
    }
    if (is('leaves every word out when not all fit')) return [];
    if (room === 'name-and-share') {
      if (is('leaves the share out before the amount')) return ['name', 'amount'];
      return is('leaves the name out before the amount') ? ['amount', 'share'] : ['name', 'share'];
    }
    if (is('leaves the name out before the amount')) return ['amount'];
    return is('keeps the amount where only the name fits') ? ['name', 'amount'] : ['name'];
  };
  const wordsNow = () => Object.fromEntries(view().alone.map((item) => [item.r, wordsIn(item.r)]));
  const fullText = (r: number) => ['name', 'amount', 'share', ...(p.notes?.[r] ? ['note'] : [])];

  const lang = first.lang ?? 'en';
  // Numbers, short or full.
  let wasCompact = false;
  const compactNow = () => {
    const word = attributes.number;
    if (word !== undefined && word !== 'compact') {
      if (!is('says nothing of an unknown number word')) warn('number');
      return is('takes an unknown number word for compact');
    }
    if (is('writes short numbers unasked')) return true;
    if (is('ignores number')) return false;
    return word === 'compact' || (wasCompact && is('keeps the short form once it was'));
  };
  /** The text of an amount that is drawn; `partial` where "at least" stands beside it. */
  const drawn = (n: number, partial: boolean, compactOn: boolean): string => {
    if (is('rounds a small amount to zero') && n > 0 && n < 0.001) return '0';
    const own = is('writes numbers in the form of another language') ? 'en' : lang;
    if (!compactOn) return amountText([n, 'full'], own);
    const form = (partial && !is('rounds up beside at least')) || is('cuts every short number down') ? 'short, cut down' : 'short';
    const used = is('writes the short forms of English on every page') ? 'en' : own;
    const text = amountText([n, form], used);
    const isFull = text === amountText([n, 'full'], used);
    if (is('rounds to two figures') && !isFull) {
      return new Intl.NumberFormat(used, { notation: 'compact', maximumSignificantDigits: 2 }).format(n);
    }
    if (is('shortens a number that the language writes in full') && isFull) {
      return new Intl.NumberFormat(used, { notation: 'compact', maximumSignificantDigits: 3 }).format(n);
    }
    if (is('rounds a number that it writes in full') && isFull) {
      return new Intl.NumberFormat(used, { maximumSignificantDigits: 3 }).format(n);
    }
    return text;
  };
  /** The amount where it keeps the full number, under the fault that shortens it there. */
  const kept = (n: number, shortened: Sample) => (is(shortened) && compactNow()
    ? amountText([n, 'short'], lang) : amountText([n, 'full'], lang));

  // Colours.
  const isSeries = (raw: unknown): raw is number => typeof raw === 'number' && Number.isInteger(raw) && raw >= 1;
  /** The number that a record has itself, or null; an entry that is no number is told to the developer. */
  const ownSeries = (series: unknown[] | undefined, r: number): number | null => {
    const raw = series?.[r];
    if (raw === null || raw === undefined) {
      if (is('warns for every record without a number')) warn(`series ${r}`);
      return null;
    }
    if (isSeries(raw)) return raw;
    if (raw === 0 && is('takes zero for the first colour')) return 1;
    if (typeof raw === 'number' && raw > 0 && !Number.isInteger(raw) && is('takes a fraction for a number')) return Math.ceil(raw);
    if (typeof raw === 'string' && is('takes a text for a number') && isSeries(Number(raw))) return Number(raw);
    if (typeof raw === 'number' && raw < 0 && is('takes a number below zero by its size') && isSeries(-raw)) return -raw;
    const about = is('warns once for each value that is no number') ? `value ${String(raw)}` : r;
    if (!is('says nothing of a series entry that is no number')) warn(`series ${is('warns of one bad series entry only') ? 'any' : about}`);
    return null;
  };
  let seriesBefore: unknown[] | undefined;
  /** The number whose colour a record takes: its own, else that of the nearest record above it. */
  const seriesOf = (tree: ReturnType<typeof read>, r: number, series: unknown[] | undefined): number | null => {
    if (is('ignores series')) return null;
    const path = [r];
    for (let at = tree.parentOf(r); at !== null && tree.indexOf(at) >= 0 && !path.includes(tree.indexOf(at)); at = tree.parentOf(tree.indexOf(at))) {
      path.push(tree.indexOf(at));
    }
    const found = path.map((one) => ownSeries(series, one));
    if (is('gives what is below a numbered record no number')) return found[0] ?? null;
    if (is('takes the number above before its own')) return found.slice(1).find((one) => one !== null) ?? found[0] ?? null;
    const numbered = found.filter((one): one is number => one !== null);
    if (is('takes the number of the top record rather than the nearest')) return numbered[numbered.length - 1] ?? null;
    return numbered[0] ?? null;
  };
  type Paint = { colour: number | 'neutral'; series: number | null };
  /** The colour and the `data-series` of each box, by its record or `other`. */
  const paint = (series: unknown[] | undefined): Map<number | string, Paint> => {
    const now = view();
    const painted = new Map<number | string, Paint>();
    now.alone.forEach((item, place) => {
      const own = seriesOf(now.tree, item.r, series);
      if (item.unassigned && !is('colours the unassigned by its number')) {
        // Neutral in colour, and it says its number all the same (RM-12).
        const number = own === null || is('leaves the number off beside something unassigned') ? null
          : is('counts the number of something unassigned from one') ? own
            : is('numbers something unassigned by its place') ? place : own - 1;
        painted.set(item.r, { colour: 'neutral', series: number });
        return;
      }
      const firstColour = (is('gives a record without a number the first colour') && series !== undefined)
        || (is('gives only mixed unnumbered records the first colour') && series?.some(isSeries));
      const byPlace = firstColour && own === null
        ? 1 : (place % 6) + 1;
      const colour = own === null || is('colours by place though a record has a number')
        ? byPlace : own > 6 && is('has no colour above six') ? 'neutral' as const : ((own - 1) % 6) + 1;
      let said = own === null ? place : own - 1;
      if (own !== null && is('counts data-series from one')) said = own;
      if (own !== null && is('begins data-series again above six')) said = (own - 1) % 6;
      const beside = is('leaves the number off beside something unassigned') && now.alone.some((one) => one.unassigned);
      painted.set(item.r, { colour, series: beside ? null : said });
    });
    if (now.rest.length) {
      const inside = now.rest.map((item) => seriesOf(now.tree, item.r, series)).find((one) => one !== null);
      painted.set('other', is('colours the box for others by a number in it') && inside
        ? { colour: ((inside - 1) % 6) + 1, series: inside - 1 } : { colour: 'neutral', series: null });
    }
    return painted;
  };

  type Way = 'hover' | 'focus' | null;
  const tagsIn = (text: unknown) => [...String(text ?? '').matchAll(/<([a-z]+)>/g)].map((found) => found[1]);
  const readAsMarkup = (way: Way) => (way === 'hover' && is('reads the text on hover as markup'))
    || (way === 'focus' && is('reads the text on focus as markup'));

  /** What the text on hover or focus of a record's box holds in full: for a box that leads, also where to. */
  const tipText = (r: number, way: Way) => {
    const now = view();
    const item = now.alone.find((one) => one.r === r);
    const link = item ? boxLink(now.tree, item) : null;
    const origin = link?.saysOrigin && !is('does not say where a box leads')
      && !is('leaves the origin out of the text on hover and focus');
    const warning = link?.otherText && !is('says nothing of a text that names another address')
      && !is('leaves the warning out of the text on hover and focus');
    // A name or note that is read as markup is not seen with its signs, so not in full.
    const lost = (part: string) => (part === 'name' && (readAsMarkup(way) || is('reads a label as markup'))
      && tagsIn(p.labels?.[r]).length > 0) || (part === 'note' && readAsMarkup(way) && tagsIn(p.notes?.[r]).length > 0);
    return [...fullText(r), ...(origin ? ['origin'] : []), ...(warning ? ['warning'] : [])].filter((part) => !lost(part));
  };

  let pointerOn: number | null = null;
  /** The element names that a text shown on hover or focus made from a host text. */
  const madeByTip = () => {
    const focused = Array.isArray(focusOn) && focusOn[0] === 'box' ? focusOn[1] as number : null;
    return ([[pointerOn, 'hover'], [focused, 'focus']] as const).flatMap(([r, way]) => (
      r !== null && readAsMarkup(way) ? [...tagsIn(p.labels?.[r]), ...tagsIn(p.notes?.[r])] : []));
  };
  /** The full text that is shown because the pointer is over a box, or the focus on it. */
  const tipNow = () => {
    const focused = Array.isArray(focusOn) && focusOn[0] === 'box' ? focusOn[1] as number : null;
    if (is('shows the full text unasked')) return Object.fromEntries(view().alone.map((item) => [item.r, tipText(item.r, null)]));
    const tips: Record<number, string[]> = {};
    const shows = (r: number) => !(is('shows the full text only when something is left out of the box') && wordsIn(r).length === 3);
    if (pointerOn !== null && !is('shows nothing more on hover') && shows(pointerOn)) tips[pointerOn] = tipText(pointerOn, 'hover');
    if (focused !== null && !is('shows nothing more on focus') && shows(focused)) tips[focused] = tipText(focused, 'focus');
    return tips;
  };

  /** Of the boxes that were given a size, those under 24 CSS pixels in either direction. */
  const smallNow = () => view().alone.filter((item) => {
    const size = first.size?.[item.r];
    const less = is('draws a box smaller than the room it is given') ? 2 : 0;
    return size !== undefined && (size[0] - less < 24 || size[1] - less < 24);
  }).map((item) => item.r).sort((a, b) => a - b);

  const expected = vector.expect as Record<string, unknown>;
  /** A driver makes the text of the expected amount and compares it with what is written; else it gives what is written. */
  const seenAs = (written: string, wanted: unknown): unknown => (
    Array.isArray(wanted) && plainBlanks(written) === plainBlanks(amountText(wanted as Amount, lang)) ? wanted : written);
  const byExpected = (key: string, written: [number | string, string][]) => {
    const wanted = (expected[key] ?? {}) as Record<string, unknown>;
    return Object.fromEntries(written.map(([r, text]) => [r, seenAs(text, wanted[r])]));
  };

  /** Whether the figure of a box is cut down: where something is missing in it or below it. */
  const cutFor = (item: { r: number; partial: boolean }) => {
    if (!is('rounds up in a box that lacks something only below it')) return item.partial;
    const why = read().own(item.r).why;
    return (why !== null && why !== 'hidden') || (p.coverage?.[item.r]?.missing ?? 0) > 0;
  };

  /** The amounts written in the boxes that show one whole. */
  const boxAmountsNow = (key: string) => {
    const short = compactNow() && !is('writes the boxes in full and only the sum short');
    return byExpected(key, view().alone.filter((item) => item.n !== null && wordsIn(item.r).includes('amount'))
      .map((item) => [item.r, drawn(item.n! + (compactNow() && is('counts the hidden amount in short numbers only')
        ? item.secret : 0), cutFor(item), short)]));
  };

  /** The amount drawn in the box for several records, or null where there is no such box. */
  const otherAmountNow = (): string | null => {
    const { rest, items } = view();
    if (!rest.length) return null;
    const compactOn = compactNow();
    let n = rest.reduce((t, item) => t + item.n!, 0);
    if (compactOn && is('counts the hidden amount in short numbers only')) n += rest.reduce((t, item) => t + item.secret, 0);
    const partial = is('cuts the amount of the box for others down where only another box lacks something')
      ? items.some((item) => item.partial)
      : !is('rounds up in the box for others beside at least') && rest.some(cutFor);
    const short = compactOn && !is('writes the boxes in full and only the sum short')
      && !is('writes the amount of the box for others in full');
    return drawn(n, partial, short);
  };

  const sumOffNow = () => attributes['sum-hidden'] !== undefined && !is('ignores sum-hidden');
  let sumOff = sumOffNow();
  type SumShown = { seen: string | null; told: string | null; inTable: string | null; unit: boolean; seenWords: string[]; toldWords: string[] };
  /** Under the fault that works the sum out only when the level or an attribute changes: the one it had. */
  let sumKept: SumShown | null | undefined;
  /** The sum of the level that is shown, what is seen of it and what assistive technology is told. */
  const sumNow = (): SumShown | null => {
    if (sumKept !== undefined) return sumKept;
    const now = view();
    const tree = now.tree;
    const whole = tree.childrenOf(null);
    // In opened "other" the open record's own amount is one box; all that is below that record isn't added with it.
    const sums = otherOpen && !is('keeps the total of the level when other is opened')
      ? now.alone.map((item) => {
        if (is('counts all that is below the open record again in opened other')) return tree.sum(item.r);
        return item.itself && is('says no at least in opened other for what the open record itself lacks')
          ? { ...item, partial: false } : item;
      })
      : (level === null || is('keeps the sum of the whole on an opened level') ? whole : [tree.indexOf(level)]).map((r) => tree.sum(r));
    let n = sums.reduce((t, one) => t + (one.n ?? 0), 0);
    if (compactNow() && is('counts the hidden amount in short numbers only')) n += sums.reduce((t, one) => t + one.secret, 0);
    if (is('adds up only the boxes that have a place of their own')) n = now.alone.reduce((t, item) => t + (item.n ?? 0), 0);
    if (!(n > 0)) return null;
    const partial = sums.some((one) => one.partial) || (otherOpen && is('keeps at least of the level in opened other')
      && (level === null ? whole : [tree.indexOf(level)]).some((r) => tree.sum(r).partial));
    const hidden = sums.some((one) => one.hidden);
    let keep = partial || hidden;
    if (is('hides the sum that lacks something too')) keep = false;
    if (is('hides the sum in opened other where it is out of sight') && otherOpen) keep = false;
    if (is('keeps the sum in sight only where something is missing')) keep = partial;
    if (is('keeps the sum in sight only where something is hidden')) keep = hidden;
    if (is('hides an incomplete sum on an opened level')) keep = keep && level === null;
    if (is('hides a sum with something hidden only on an opened level') && hidden && level !== null) keep = partial;
    if (is('keeps the sum in sight where anything in the tree is missing')) {
      keep = whole.map((r) => tree.sum(r)).some((one) => one.partial || one.hidden);
    }
    const inSight = !is('writes no sum above the map')
      && (!sumOff || keep || (level !== null && is('shows the sum again on an opened level')));
    const words = [
      ...(partial && !is('says no sum is partial') ? ['at-least'] : []),
      ...(hidden && !is('says nothing above of what is hidden') && !(partial && is('says only at least where something is hidden too'))
        ? ['hidden'] : []),
    ];
    const short = compactNow() && !is('writes the sum in full and only the boxes short');
    const numberSeen = inSight && !(sumOff && is('keeps the words of an incomplete sum without its number'));
    const seen = numberSeen ? drawn(n, partial, short) : null;
    const told = is('writes no sum above the map') || (sumOff && is('hides the sum from assistive technology too')) ? null
      : is('gives assistive technology the short sum beside the full one') && compactNow()
        ? `${drawn(n, partial, true)} ${amountText([n, 'full'], lang)}` : kept(n, 'gives assistive technology the short sum');
    const shortSeen = seen !== null && seen !== amountText([n, 'full'], lang);
    const inTable = compactNow() && !tableOff && !is('puts no full sum in its table')
      && (!takes('puts the full sum in its table only where the sum drawn is short') || shortSeen)
      && !(sumOff && is('puts no sum in its table where it is out of sight'))
      && !is('writes no sum above the map') ? (is('writes a tiny sum in its table as zero') && n < 0.001 ? '0' : kept(n, 'writes the short sum in its table')) : null;
    return {
      seen, told, inTable, unit: seen !== null,
      seenWords: inSight && !(sumOff && is('keeps the number of an incomplete sum without its words')) ? words : [],
      toldWords: told === null ? [] : words.filter((word) => !(word === 'hidden' && compactNow()
        && is('says nothing hidden to assistive technology beside short numbers'))),
    };
  };
  const sumSeenNow = (key: string) => {
    const written = sumNow()?.seen ?? null;
    return written === null ? null : seenAs(written, expected[key]);
  };

  setLevel(attributes.level);
  wasCompact = attributes.number === 'compact';
  const firstPaint = [...paint(p.series).values()];
  /** The paint of the boxes that are shown, as the part draws it after the steps so far. */
  const paintNow = () => {
    const painted = paint(p.series);
    if (is('keeps a colour with its place when the order changes') && steps.some((step) => step.do === 'set')) {
      [...painted.keys()].forEach((key, i) => { if (firstPaint[i]) painted.set(key, firstPaint[i]); });
    }
    return painted;
  };
  const coloursNow = () => Object.fromEntries([...paintNow()].map(([box, one]) => [box, one.colour]));
  let boxAmountsBefore: Record<string, unknown> = {};
  let sumSeenBefore: unknown = null;
  let sumSeenSaysBefore: string[] = [];
  let boxColoursBefore: Record<string, number | 'neutral'> = {};
  let smallBoxesBefore: number[] = [];
  let redraws = 0;
  let wasColumn = column();
  let stackedBefore: boolean | null = null;
  let tipBefore: Record<string, string[]> = {};
  const boxesNow = () => {
    const now = view();
    return [...now.alone.map((item) => item.r as number | string), ...(now.rest.length ? ['other'] : [])];
  };
  let boxesBefore: (number | string)[] = [];
  let boxWordsBefore: Record<string, string[]> = {};
  let linkTargetsBefore: Record<string, string> = {};
  for (const step of steps.slice(1)) {
    const drawnNow = draw();
    linkTargetsBefore = Object.fromEntries(drawnNow.shown.flatMap((item) => {
      const href = linkOf(drawnNow.tree, item.r)?.href;
      return href === undefined || is('makes no link in the row') ? [] : [[item.r, href]];
    }));
    tipBefore = tipNow();
    boxesBefore = boxesNow();
    boxWordsBefore = wordsNow();
    smallBoxesBefore = smallNow();
    boxAmountsBefore = boxAmountsNow('boxAmountsBefore');
    sumSeenBefore = sumSeenNow('sumSeenBefore');
    sumSeenSaysBefore = sumNow()?.seenWords ?? [];
    boxColoursBefore = coloursNow();
    if (step.do === 'hover') pointerOn = step.on![1] as number;
    else if (step.do === 'press') act(step.on!, 'press');
    else if (step.do === 'focus') {
      const now = view();
      const item = now.alone.find((one) => one.r === step.on![1]);
      const link = item && boxLink(now.tree, item);
      const stop = step.on![0] !== 'box' || !link || !is('gives a linked box to the pointer only');
      if (stop) focusOn = step.on![0] === 'row' ? 'rows' : step.on;
    }
    else if (step.do === 'key') {
      const where = (steps[steps.indexOf(step) - 1] as Step).on!;
      act(where, step.key!);
    } else if (step.do === 'set') {
      warningEpoch += 1;
      const path = trailOf().keys;
      stackedBefore = view().alone.length < 2 || wasColumn;
      if (step.width !== undefined) {
        width = step.width;
        wasColumn = column() || (wasColumn && is('stays in one column once it was narrow'));
        if (is('sends an event when the room changes')) send(level);
      }
      rowsBefore = draw().shown.map((item) => item.r);
      const numberBefore = attributes.number;
      sumKept = is('keeps the sum that it had when only the lists change') && step.properties && !step.attributes ? sumNow() : undefined;
      seriesBefore = p.series;
      Object.assign(attributes, step.attributes);
      for (const [name, value] of Object.entries(step.attributes ?? {})) if (value === null) delete attributes[name];
      if (is('ignores a number that the page sets later')) {
        if (numberBefore === undefined) delete attributes.number;
        else attributes.number = numberBefore;
      }
      if (!is('ignores a table-hidden that the page sets later')) {
        tableOff = hasTableOff() || (tableOff && is('keeps the table left out once it was'));
      }
      if (!is('ignores a sum-hidden that the page sets later')) {
        sumOff = sumOffNow() || (sumOff && is('keeps the sum out of sight once it was'));
      }
      Object.assign(p, step.properties);
      if (step.properties?.series !== undefined) {
        const gone = !step.properties.series.some(isSeries);
        if (is('ignores series that the page sets later') || (gone && is('keeps the colours of a series that is gone'))) {
          p.series = seriesBefore;
        }
      }
      redraws = is('draws after each change') ? Object.keys({ ...step.attributes, ...step.properties }).length : 1;
      if (step.attributes?.level !== undefined) {
        if (!is('ignores a level that the page sets later')) {
          setLevel(step.attributes.level);
          if (is('sends an event when the page sets the level')) send(null);
        }
      } else {
        const tree = read();
        const there = path.filter((key) => key === null || tree.placed.includes(tree.indexOf(key)));
        if (level !== null && !there.includes(level)) {
          level = is('shows the whole when the open box is gone') ? null : there[there.length - 1] ?? null;
        }
        if (is('shows the whole again after new amounts')) level = null;
        if (is('loses the focus on new amounts')) focusOn = 'other';
      }
    }
  }

  const { tree, items, alone, rest, total, rows: all, shown } = draw();
  const painted = paintNow();
  // The second build is another page: what it tells the developer isn't counted here.
  const told = [...warnings];
  const without = paint(undefined);
  warnings.clear();
  for (const what of told) warnings.add(what);
  const sum = sumNow();
  const compactOn = compactNow();
  const list = (name: string) => (expected[name] as string[] | undefined) ?? [];
  const markup = is('reads a label as markup');
  const nothing = !tree.length;

  // The unassigned box comes after the box for others.
  const after = is('puts other after the unassigned') || is('puts the unassigned by its size') || is('keeps the order given')
    ? [] : alone.filter((item) => item.unassigned);
  const before = alone.filter((item) => !after.includes(item));
  const inOther = rest.reduce((t, item) => t + item.n!, 0);
  const cell = (item: (typeof items)[number]) => ({ box: item.r as number | string, n: item.n! });
  const cells = [...before.map(cell), ...(rest.length ? [{ box: 'other', n: inOther }] : []), ...after.map(cell)];
  const boxes = cells.map((one) => one.box);
  const sizes = cells.map((one) => one.n);
  const zeroBoxes = is('draws boxes for a sum of zero') && !total ? items.filter((item) => item.n === 0).map((item) => item.r) : [];
  const areas = sizes.map((n) => Math.round((is('gives every box the same area') ? 1 / sizes.length : n / total) * 10));
  const secrets = items.reduce((t, item) => t + item.secret, 0);
  const levelTotal = otherOpen && is('keeps the total of the level when other is opened')
    ? items.reduce((t, item) => t + (item.n ?? 0), 0) : total;
  const shareBase = levelTotal + (is('shares the level as if the hidden amount counted') ? secrets : 0);

  const wordsGone = tableOff && is('leaves out the words beside the map with the table');
  const ownLabel = is('ignores own-label') ? 'itself' : attributes['own-label'] ?? 'itself';
  const name = (item: (typeof items)[number]) => (item.itself ? ownLabel : p.labels?.[item.r] ?? '');
  const byRecord = <T>(pick: (item: (typeof items)[number]) => T | undefined) =>
    Object.fromEntries(shown.flatMap((item) => { const value = pick(item); return value === undefined ? [] : [[item.r, value]]; }));
  const records = (test: (item: (typeof items)[number]) => boolean) => shown.filter(test).map((item) => item.r).sort((a, b) => a - b);

  const noted = (item: (typeof items)[number]) => (is('leaves the note out of the row') ? undefined : p.notes?.[item.r] ?? undefined);
  const linked = (item: (typeof items)[number]) => (is('makes no link in the row')
    || (item.opens && is('leaves out the row link of a box that opens')) ? undefined : linkOf(tree, item.r)?.href);
  const links = alone.flatMap((item) => { const link = boxLink(tree, item); return link ? [{ item, link }] : []; });
  const rowLink = (item: (typeof items)[number]) => (linked(item) === undefined ? null : linkOf(tree, item.r));
  const isRefused = (item: (typeof items)[number]) => Boolean(p.labels?.[item.r])
    && tree.own(item.r).why !== 'hidden' && !rowLink(item) && resolve(p.links?.[item.r])?.refused === true;
  /** What a press on a link opens: its address, or that it is another one or none. */
  const pressed = (href: string) => (is('stops the press on a link') || is('sends the press on a link elsewhere') ? 'not as pressed' : href);
  const byBox = <T>(pick: (one: (typeof links)[number]) => T) => Object.fromEntries(links.map((one) => [one.item.r, pick(one)]));
  const boxLinks = is('gives a linked box to the keyboard only') ? {} : byBox((one) => one.link.href);
  const boxKeyLinks = is('gives a linked box to the pointer only') ? {} : byBox((one) => one.link.href);
  const unit = is('writes no unit') ? '' : attributes.unit ?? '';
  const fitsInRow = (item: (typeof items)[number], part: string) => !is('leaves out of the row what does not fit in the box')
    || wordsIn(item.r).includes(part);
  const stackedNow = boxes.length < 2 || wasColumn;
  const least = Math.min(...sizes);
  const heights = cells.map((one) => {
    if (is('gives every box of a column the same height')) return 44;
    if (is('makes a box of a column as low as its share')) return (200 * one.n) / total;
    if (is('makes the box for others the lowest of a column') && one.box === 'other') return 44;
    return (44 * one.n) / least;
  });
  const beside: Record<number, number | null> = {};
  const besideBase = shareBase + (is('works out the share beside the map with the hidden amount') ? secrets : 0);
  if (!is('does not name the unassigned that is in other')) {
    for (const item of rest.filter((one) => one.unassigned)) {
      beside[item.r] = is('names the unassigned in other without its share') ? null : Math.round((item.n! / besideBase) * 100);
    }
  }
  if (is('names the unassigned beside the map though it has its box')) {
    for (const item of alone.filter((one) => one.unassigned)) beside[item.r] = Math.round((item.n! / besideBase) * 100);
  }
  const perBox = <T>(pick: (item: (typeof items)[number]) => T) => Object.fromEntries(alone.map((item) => [item.r, pick(item)]));

  /** The parts of the full text that the name of a box holds. */
  const boxSays = (item: (typeof items)[number]) => {
    if (is('gives a box only the words it shows as its name')) return wordsIn(item.r);
    if (is('gives a linked box no name') && boxLink(tree, item)) return [];
    const link = boxLink(tree, item);
    if (link && is('gives a link only the name of its record')) return ['name'];
    const origin = link?.saysOrigin && !is('does not say where a box leads')
      && !(noName(item.r) && is('does not say where a box without words leads'))
      && !is('gives the origin of a linked box only on hover and focus');
    const warning = link?.otherText && !is('says nothing of a text that names another address')
      && !is('gives the warning of a linked box only on hover and focus');
    return [
      ...fullText(item.r).filter((part) => !(part === 'note' && is('leaves the note out of the name of a box'))),
      ...(origin ? ['origin'] : []), ...(warning ? ['warning'] : []),
    ];
  };

  const missing = wordsGone ? [] : all.filter((item) => item.why !== null && !(item.itself && is('does not say what the open box lacks')));
  const unplaced = !wordsGone && level === null && !is('drops a box whose parent is not there')
    ? tree.unplaced.map((i) => [i, is('writes a hidden amount in the unplaced list') && tree.own(i).why === 'hidden'
      ? p.values?.[i] : tree.own(i).n]) : [];
  const leftOutWritten: [number, string][] = unplaced.flatMap(([i, value]) => (
    typeof value === 'number' ? [[i as number, kept(value, 'writes the short form beside the map')]] : []));
  const trail = trailOf().names;
  const emptyWords = !nothing ? ''
    : attributes.empty !== undefined && !is('ignores the empty text') ? attributes.empty
      : is('says nothing when there is no record and no empty text') ? '' : 'Nothing to show';
  const zeroWords = !nothing && !total && !is('draws boxes for a sum of zero') ? 'No amount here' : '';
  const hideName = attributes['caption-hidden'] !== undefined && !is('ignores caption-hidden');
  const caption = attributes.label;

  const spelled = (n: number) => (first.lang === undefined ? String(n)
    : n.toLocaleString(is('writes numbers in the form of another language') ? 'en' : first.lang));
  const seen = [
    hideName ? '' : caption, level === null ? '' : trail.join(' '), emptyWords, zeroWords, unit,
    ...shown.flatMap((item) => [name(item), noted(item) ?? '', item.n === null ? item.why : spelled(item.n)]),
    ...missing.flatMap((item) => [name(item), item.why]),
    ...unplaced.map(([, value]) => typeof value === 'number' ? spelled(value) : ''),
    ...leftOutWritten.map(([, text]) => text),
  ].join(' ');
  const extras: string[] = [];
  if (is('keeps a hidden number in a tooltip')) {
    (p.values ?? []).forEach((value, i) => { if (tree.own(i).why === 'hidden') extras.push(String(value)); });
  }
  /** The records whose text on hover or focus is shown and whose sum holds a hidden amount. */
  const givenAway = !is('gives a hidden amount in the text on hover and focus')
    && !(compactNow() && is('gives a hidden amount in the text on hover and focus beside short numbers only')) ? []
    : items.filter((item) => item.secret && item.r in tipNow());
  extras.push(...givenAway.map((item) => String(item.secret)));
  if (is('writes the key on the box')) extras.push(...tree.keys.map(String));
  if (is('shows the key in the text on hover and focus')) extras.push(...Object.keys(tipNow()).map((r) => String(tree.keys[Number(r)])));
  if (ownKey !== null) extras.push(ownKey);
  if (is('counts the hidden amount in the sums')) extras.push(...items.map((item) => String(item.n)));
  const covered = is('ignores coverage') ? {} : byRecord((item) => {
    const c = p.coverage?.[item.r];
    const told = item.why !== 'hidden' || is('writes the partial count of a hidden amount');
    const own = item.itself && is('leaves the partial count off what an open record has itself');
    return c && c.missing > 0 && !own && told ? [c.used, c.of] : undefined;
  });
  extras.push(...Object.values(covered).flat().map(String));
  if (is('keeps the partial count of a hidden amount in a tooltip')) {
    shown.filter((item) => item.why === 'hidden').forEach((item) => {
      const c = p.coverage?.[item.r];
      if (c) extras.push(String(c.used), String(c.of), String(c.missing));
    });
  }
  const addresses = [...shown.map((item) => linked(item) ?? ''), ...Object.values(boxLinks), ...Object.values(boxKeyLinks)];
  const everything = [seen, caption, sum?.seen ?? '', sum?.told ?? '', sum?.inTable ?? '',
    ...Object.values(boxAmountsNow('boxAmounts')).map((amount) => Array.isArray(amount)
      ? amountText(amount as Amount, lang) : String(amount)), otherAmountNow() ?? '', ...addresses, ...extras].join(' ');
  const amountOf = (r: number) => alone.find((item) => item.r === r)?.n;
  /** The amounts in the names of the boxes, and in the texts on hover and focus, that hold one. */
  const amountsIn = (key: string, says: [string, string[]][], shortened: Sample) => byExpected(key, says.flatMap(([r, parts]) => {
    const n = amountOf(Number(r));
    return parts.includes('amount') && typeof n === 'number' ? [[Number(r), kept(n, shortened)] as [number, string]] : [];
  }));
  const saysNow = Object.fromEntries(alone.map((item) => [item.r, boxSays(item)]));
  const rowSeries = Object.fromEntries(shown.flatMap((item) => {
    if (is('leaves data-series off the rows')) return [];
    const own = seriesOf(tree, item.r, p.series);
    if (own === null) return [];
    const said = is('counts data-series from one') ? own : is('begins data-series again above six')
      || is('begins data-series again above six in the rows only') ? (own - 1) % 6 : own - 1;
    return [[item.r, said]];
  }));
  const colours = Object.entries(coloursNow());
  const sameColourTwice = colours.some(([box, colour]) => colour !== 'neutral'
    && colours.some(([other, one]) => other !== box && one === colour));

  const pieces = [
    ...(caption ? ['caption'] : []), ...(boxes.length ? ['mark'] : []), ...(shown.length ? ['row', 'name', 'value'] : []),
    ...(shown.some((item) => item.opens) ? ['action'] : []), ...(shown.some(noted) ? ['note'] : []), ...(shown.some(linked) || links.length ? ['link'] : []), ...(missing.length ? ['absence'] : []),
    ...(unplaced.length ? ['left-out'] : []),
  ];
  const own = is('gives the pieces names of its own');
  const narrow = width <= 320;

  const focusNow = focusOn;
  /** The refused links that a driver sees followed, by their place. */
  const refusedAt = shown.filter((item) => linked(item) === undefined && isRefused(item)).map((item) => item.r);
  const followed = cellsFollowed(refusedAt, runs, (before) => is('follows a refused address by a script')
    || (before > 0 && is('follows a refused address on a later press only')));

  return {
    boxes: [...boxes, ...zeroBoxes],
    boxesBefore,
    areas,
    boxNames: alone.map(name),
    boxWords: perBox((item) => wordsIn(item.r)),
    boxWordsBefore,
    boxPartWords: alone.filter((item) => (noName(item.r) && is('ends a name with dots in its box'))
      || ((fitOf(item.r) === 'name' || fitOf(item.r) === 'name-and-share' || fitOf(item.r) === 'nothing')
        && is('cuts off the amount that does not fit'))
      || (noName(item.r) && name(item).includes(' ') && is('shows only the first words of a long name')))
      .map((item) => item.r),
    boxSays: saysNow,
    boxAmounts: boxAmountsNow('boxAmounts'),
    boxAmountsBefore,
    boxNameAmounts: amountsIn('boxNameAmounts', Object.entries(saysNow), 'writes the short form in the name of a box'),
    tipAmounts: amountsIn('tipAmounts', Object.entries(tipNow()), 'writes the short form in the text on hover and focus'),
    sumSeen: sumSeenNow('sumSeen'),
    sumSeenBefore,
    sumSeenSays: sum?.seenWords ?? [],
    sumSeenSaysBefore,
    sumTold: sum?.told ? seenAs(sum.told, expected.sumTold) : null,
    sumToldSays: sum?.toldWords ?? [],
    sumInTable: sum?.inTable ? seenAs(sum.inTable, expected.sumInTable) : null,
    // Where no sum stands there, a driver returns the expected one (see the contract).
    sumInTableIfAny: sum?.inTable ? seenAs(sum.inTable, expected.sumInTableIfAny) : expected.sumInTableIfAny ?? null,
    leftOutAmounts: byExpected('leftOutAmounts', leftOutWritten),
    sumUnit: unit !== '' && !(compactOn && is('leaves the unit off a short number')),
    boxColours: Object.fromEntries([...painted].map(([box, one]) => [box, one.colour])),
    boxColoursBefore,
    boxSeries: Object.fromEntries([...painted].flatMap(([box, one]) => (box === 'other' || one.series === null
      ? [] : [[box, one.series]]))),
    rowSeries,
    looksAsWithoutSeries: JSON.stringify([...painted]) === JSON.stringify([...without]),
    warnings: warnings.size,
    tip: tipNow(),
    tipBefore,
    opens: alone.filter((item) => item.opens && !boxLink(tree, item)).map((item) => item.r),
    boxStops: [
      ...alone.filter((item) => item.opens || is('stops on a box without a link')
        || (boxLink(tree, item) && !is('gives a linked box to the pointer only'))).map((item) => item.r),
      ...(rest.length ? ['other'] : []),
    ],
    boxLinks,
    boxKeyLinks,
    boxLinkNames: byBox((one) => {
      if (is('gives a linked box no name')) return '';
      // The name and the description together stay the same, so only the name itself tells.
      const room = fitOf(one.item.r);
      const whole = (is('gives a link the whole text as its name where not all words fit') && room !== 'all')
        || (is('gives a link the whole text as its name where only some words fit') && room !== 'all' && !noName(one.item.r));
      return whole ? [name(one.item), ...fullText(one.item.r).slice(1), one.link.origin].join(', ') : name(one.item);
    }),
    boxOrigins: is('does not say where a box leads') ? {} : Object.fromEntries(links
      .filter((one) => one.link.saysOrigin && !(noName(one.item.r) && is('does not say where a box without words leads')))
      .map((one) => [one.item.r, one.link.origin])),
    boxWarnings: is('says nothing of a text that names another address') ? []
      : links.filter((one) => one.link.otherText).map((one) => one.item.r).sort((a, b) => a - b),
    noHandle: !is('gives the followed page a handle'),
    originOnly: !is('sends the whole address as referrer'),
    askedFor: is('asks for an address before it is pressed'),
    rowsBefore,
    rowOrder: shown.map((item) => item.r),
    rowNames: shown.map((item) => {
      if (!fitsInRow(item, 'name')) return '';
      return is('cuts the name in the row too') && name(item).length > 20 ? `${name(item).slice(0, 20)}…` : name(item);
    }),
    amounts: byRecord((item) => (!fitsInRow(item, 'amount') ? undefined
      : item.n !== null && compactOn && is('writes the short form in the rows') ? amountText([item.n, 'short'], lang) : item.n)),
    unitWritten: unit !== '',
    shares: byRecord((item) => (item.n === null || !total || !fitsInRow(item, 'share')
      ? undefined : Math.round((item.n / shareBase) * 100))),
    notes: byRecord(noted),
    linkTargetsBefore,
    linkTargets: byRecord((item) => {
      const href = linked(item);
      if (href !== undefined) return pressed(href);
      return followed.has(item.r) ? 'refused, but followed' : undefined;
    }),
    rowOrigins: is('does not say where the link of a row leads') ? {} : byRecord((item) => {
      const link = rowLink(item);
      return link?.saysOrigin ? link.origin : undefined;
    }),
    rowWarnings: is('says nothing in the row of a text that names another address') ? [] : records((item) => rowLink(item)?.otherText === true),
    rowRefused: is('says nothing of a refused link in the row') ? [] : records(isRefused),
    readsZero: is('rounds a small amount to zero') ? records((item) => item.n !== null && item.n < 0.001) : records((item) => item.n === 0),
    announced: is('announces new amounts') && steps.some((step) => step.do === 'set'),
    rowOpens: is('gives no way in from a row') ? [] : records((item) => item.opens),
    rowsReached: records(() => true).slice(0, is('lets the keyboard reach only the first row') ? 1 : undefined),
    aside: Object.fromEntries(missing.map((item) => [item.r, item.why])),
    asideRecords: missing.map((item) => item.r),
    atLeast: is('says no sum is partial') ? [] : records((item) => item.partial),
    hiddenSaid: is('says nothing above of what is hidden') ? []
      : records((item) => item.hidden && !(item.partial && is('says only at least where something is hidden too'))),
    covered,
    smallBoxes: smallNow(),
    smallBoxesBefore,
    rowControlsTooSmall: is('makes the way in from a row too small to press') && !is('gives no way in from a row')
      ? records((item) => item.opens) : [],
    unplaced,
    otherSays: rest.length ? [rest.length, is('says how many are in other and not how much') ? null : inOther] : null,
    otherSaysAtLeast: !rest.length ? null : !is('says no sum is partial') && !is('leaves at least off the box for others')
      && (is('says at least on the box for others where only another box lacks something') ? items : rest).some((item) => item.partial),
    otherAmountIfAny: !rest.length ? null : takes('draws no amount in the box for others')
      ? expected.otherAmountIfAny ?? null : seenAs(otherAmountNow()!, expected.otherAmountIfAny),
    unassignedBeside: beside,
    neutralApart: !is('colours the unassigned like any box'),
    trail: is('hides the trail with the sum') && sumOff ? [] : trail,
    events,
    eventsAfterChange,
    level: otherOpen && is('forgets the level when other is opened') ? null : attributes.level ?? null,
    focusOn: focusNow,
    focusName: focusNow === 'drawing' && !is('gives the drawing no name') ? levelName(tree) : '',
    warned: warnings.size > 0,
    nowhere: list('nowhere').filter((part) => !everything.includes(part)),
    sameWhateverHidden: !(is('hides only what is given the reason hidden') && (p.absences ?? []).flat().some((e) => e?.hidden === true))
      && !(is('keeps hidden only what was hidden when first drawn') && (p.absences ?? []).some((entry, i) => (
        /"hidden"/.test(JSON.stringify(entry) ?? '') && !/"hidden"/.test(JSON.stringify(first.properties?.absences?.[i]) ?? ''))))
      && !(is('writes a hidden amount in the unplaced list') && tree.unplaced.some((r) => tree.own(r).why === 'hidden'))
      && (!secrets || !(is('keeps a hidden number in a tooltip') || givenAway.length > 0 || is('counts the hidden amount in the sums')
      || (compactOn && is('counts the hidden amount in short numbers only'))
      || is('shares the level as if the hidden amount counted')
      || (is('works out the share beside the map with the hidden amount') && Object.values(beside).some((share) => share !== null)))),
    noElement: list('noElement').filter((tag) => !(markup && tag === 'i') && !madeByTip().includes(tag)
      && !(is('reads a text as markup in the drawing') && tag === 'ellipse')),
    text: list('text').filter((part) => seen.includes(part) && !(markup && part.startsWith('<i>'))),
    saysSomething: emptyWords !== '' || zeroWords !== '',
    spills: is('lets a long name run out of its box') && alone.some((item) => noName(item.r)),
    edgesSeen: !(is('tells boxes apart by colour alone') && boxes.length > 1)
      && !(is('draws no edge between two boxes of one colour') && sameColourTwice)
      && !(is('takes the edge from a box without words') && alone.some((item) => noName(item.r))),
    cutOff: (is('cuts boxes off in a narrow place') && narrow) || (is('cuts large text off') && (first.textSize ?? 100) > 100),
    stacked: stackedNow,
    stackedBefore,
    wholeWidth: stackedNow && !is('makes a box of a column only as wide as its words'),
    topDown: is('puts the boxes of a column smallest first') && stackedNow ? [...boxes].reverse() : boxes,
    lowBoxes: stackedNow ? cells.filter((_, i) => heights[i]! < 44).map((one) => one.box) : [],
    heightsInOrder: !stackedNow || cells.every((a, i) => cells.every((b, j) => !(b.n < a.n && heights[i]! < heights[j]!))),
    higherForMore: !stackedNow || heights[sizes.indexOf(Math.max(...sizes))]! > heights[sizes.indexOf(least)]!,
    trailStart: first.direction === 'rtl' && !is('starts the trail at the left in a right-to-left page') ? 'right' : 'left',
    moves: is('slides whatever the reader asks') && events.length > 0,
    partName: hideName && is('hides the name from assistive technology too') ? '' : caption,
    captionShown: !hideName && !is('hides the name from sight unasked'),
    piecesHeld: list('piecesHeld').filter((piece) => pieces.includes(piece) && !(own && piece !== 'caption')),
    foreignPieces: own ? ['box'] : [],
    redraws,
  };
}
