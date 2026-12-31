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
  'looks only at the first of several entries',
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
  'reads the text on hover as markup',
  'reads the text on focus as markup',
  'shows the key in the text on hover and focus',
  'works out the share beside the map with the hidden amount',
  'writes the key into level',
  'keeps all the rows when other is opened',
  'keeps the total of the level when other is opened',
  'does not lead back from other',
  'sends an event on the way back from other',
] as const;
export type Sample = (typeof samples)[number];

type Entry = { reason?: string; hidden?: boolean } | null | undefined;
type Lists = {
  keys?: unknown[]; parents?: unknown[]; labels?: (string | null)[]; values?: unknown[]; notes?: (string | null)[];
  links?: unknown[]; absences?: (Entry | Entry[])[]; coverage?: ({ used: number; of: number; missing: number } | null)[];
  unassigned?: (boolean | null)[];
};
type LinkObject = {
  kind?: string; state?: string; href?: string; origin?: string; standard?: string; id?: string; reason?: string; flag?: string;
};
type Step = {
  do: string; lang?: string; on?: unknown[]; key?: string; width?: number; window?: number; textSize?: number; direction?: string;
  motion?: string; fit?: Record<string, string>; size?: Record<string, [number, number]>;
  attributes?: Record<string, string | null>; properties?: Lists;
};

export function runVector(
  vector: ConformanceVector, fault?: Sample, runs: Runs = asTheContractSays,
): Record<string, unknown> {
  const steps = vector.steps as unknown as Step[];
  const first = steps[0];
  const is = (sample: Sample) => fault === sample;
  const attributes = { ...first.attributes } as Record<string, string>;
  const p: Lists = { ...first.properties };
  let width = first.width ?? 800;
  const windowWidth = first.window ?? width;
  /** How much of the words of a record's box there is room for. */
  const fitOf = (r: number) => first.fit?.[r] ?? 'all';
  let warned = false;
  const warn = () => { if (!is('does not warn the developer')) warned = true; };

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
      const raw = p.absences?.[i];
      const entries = (Array.isArray(raw) ? raw : [raw]).slice(0, is('looks only at the first of several entries') ? 1 : undefined);
      const value = p.values?.[i];
      if (entries.some((e) => e?.reason === 'hidden' || e?.hidden === true)) return { n: null, why: 'hidden' };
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
          r: open, n: mine.n, why: mine.why, itself: true, hidden: false, partial: false,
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
    level = trail.keys[at];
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
    if (on[0] === 'box' && fitOf(on[1] as number) === 'none' && is('does not open a box without words')) return;
    if (on[0] === 'box') {
      const now = view();
      const item = now.alone.find((one) => one.r === on[1]);
      if (item && !(item.opens && boxLink(now.tree, item))) open(on[1] as number, 'box');
    }
    else if (on[0] === 'row') {
      if (!is('does not open from a row') && !is('gives no way in from a row')) open(on[1] as number, 'rows');
    } else if (on[0] === 'trail') back(on[1]);
    else if (on[0] === 'other' && is('does not open other')) focusOn = ['box', 'other']; // pressed, so it has the focus
    else if (on[0] === 'other') {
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
    if (tree.own(r).why === 'hidden' && !is('gives away the link of a hidden record')) return null;
    const link = resolve(p.links?.[r]);
    return link && (!link.refused || is('links a refused address')) ? link : null;
  };

  /** The link that the box of an item is. */
  const boxLink = (tree: ReturnType<typeof read>, item: { r: number; opens: boolean }) => (
    is('makes no link of a box') || (fitOf(item.r) === 'none' && is('takes the link from a box without words'))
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
    if (room === 'none') {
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

  setLevel(attributes.level);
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
  for (const step of steps.slice(1)) {
    tipBefore = tipNow();
    boxesBefore = boxesNow();
    boxWordsBefore = wordsNow();
    smallBoxesBefore = smallNow();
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
      const where = steps[steps.indexOf(step) - 1].on!;
      act(where, step.key!);
    } else if (step.do === 'set') {
      const path = trailOf().keys;
      stackedBefore = view().alone.length < 2 || wasColumn;
      if (step.width !== undefined) {
        width = step.width;
        wasColumn = column() || (wasColumn && is('stays in one column once it was narrow'));
        if (is('sends an event when the room changes')) send(level);
      }
      rowsBefore = draw().shown.map((item) => item.r);
      Object.assign(attributes, step.attributes);
      for (const [name, value] of Object.entries(step.attributes ?? {})) if (value === null) delete attributes[name];
      if (!is('ignores a table-hidden that the page sets later')) {
        tableOff = hasTableOff() || (tableOff && is('keeps the table left out once it was'));
      }
      Object.assign(p, step.properties);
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
          level = is('shows the whole when the open box is gone') ? null : there[there.length - 1];
        }
        if (is('shows the whole again after new amounts')) level = null;
        if (is('loses the focus on new amounts')) focusOn = 'other';
      }
    }
  }

  const { tree, items, alone, rest, total, rows: all, shown } = draw();
  const expected = vector.expect as Record<string, unknown>;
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

  const missing = wordsGone ? [] : all.filter((item) => item.why !== null && !(item.itself && is('does not say what the open box lacks')));
  const unplaced = !wordsGone && level === null && !is('drops a box whose parent is not there')
    ? tree.unplaced.map((i) => [i, p.values?.[i]]) : [];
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
  ].join(' ');
  const extras: string[] = [];
  if (is('keeps a hidden number in a tooltip')) {
    (p.values ?? []).forEach((value, i) => { if (tree.own(i).why === 'hidden') extras.push(String(value)); });
  }
  /** The records whose text on hover or focus is shown and whose sum holds a hidden amount. */
  const givenAway = !is('gives a hidden amount in the text on hover and focus') ? []
    : items.filter((item) => item.secret && item.r in tipNow());
  extras.push(...givenAway.map((item) => String(item.secret)));
  if (is('writes the key on the box')) extras.push(...tree.keys.map(String));
  if (is('shows the key in the text on hover and focus')) extras.push(...Object.keys(tipNow()).map((r) => String(tree.keys[Number(r)])));
  if (ownKey !== null) extras.push(ownKey);
  if (is('counts the hidden amount in the sums')) extras.push(...items.map((item) => String(item.n)));
  const covered = is('ignores coverage') ? {} : byRecord((item) => {
    const c = p.coverage?.[item.r];
    const told = item.why !== 'hidden' || is('writes the partial count of a hidden amount');
    return c && c.missing > 0 && !item.itself && told ? [c.used, c.of] : undefined;
  });
  extras.push(...Object.values(covered).flat().map(String));
  if (is('keeps the partial count of a hidden amount in a tooltip')) {
    shown.filter((item) => item.why === 'hidden').forEach((item) => {
      const c = p.coverage?.[item.r];
      if (c) extras.push(String(c.used), String(c.of), String(c.missing));
    });
  }
  const addresses = [...shown.map((item) => linked(item) ?? ''), ...Object.values(boxLinks), ...Object.values(boxKeyLinks)];
  const everything = [seen, caption, ...addresses, ...extras].join(' ');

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
    boxPartWords: alone.filter((item) => (fitOf(item.r) === 'none' && is('ends a name with dots in its box'))
      || ((fitOf(item.r) === 'name' || fitOf(item.r) === 'name-and-share') && is('cuts off the amount that does not fit'))
      || (fitOf(item.r) === 'none' &&name(item).includes(' ') && is('shows only the first words of a long name')))
      .map((item) => item.r),
    boxSays: perBox((item) => {
      if (is('gives a box only the words it shows as its name')) return wordsIn(item.r);
      if (is('gives a linked box no name') && boxLink(tree, item)) return [];
      const link = boxLink(tree, item);
      if (link && is('gives a link only the name of its record')) return ['name'];
      const origin = link?.saysOrigin && !is('does not say where a box leads')
        && !(fitOf(item.r) === 'none' && is('does not say where a box without words leads'))
        && !is('gives the origin of a linked box only on hover and focus');
      const warning = link?.otherText && !is('says nothing of a text that names another address')
        && !is('gives the warning of a linked box only on hover and focus');
      return [
        ...fullText(item.r).filter((part) => !(part === 'note' && is('leaves the note out of the name of a box'))),
        ...(origin ? ['origin'] : []), ...(warning ? ['warning'] : []),
      ];
    }),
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
        || (is('gives a link the whole text as its name where only some words fit') && room !== 'all' && room !== 'none');
      return whole ? [name(one.item), ...fullText(one.item.r).slice(1), one.link.origin].join(', ') : name(one.item);
    }),
    boxOrigins: is('does not say where a box leads') ? {} : Object.fromEntries(links
      .filter((one) => one.link.saysOrigin && !(fitOf(one.item.r) === 'none' && is('does not say where a box without words leads')))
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
    amounts: byRecord((item) => (fitsInRow(item, 'amount') ? item.n : undefined)),
    unitWritten: unit !== '',
    shares: byRecord((item) => (item.n === null || !total || !fitsInRow(item, 'share')
      ? undefined : Math.round((item.n / shareBase) * 100))),
    notes: byRecord(noted),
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
    hiddenSaid: is('says nothing above of what is hidden') ? [] : records((item) => item.hidden),
    covered,
    smallBoxes: smallNow(),
    smallBoxesBefore,
    rowControlsTooSmall: is('makes the way in from a row too small to press') && !is('gives no way in from a row')
      ? records((item) => item.opens) : [],
    unplaced,
    otherSays: rest.length ? [rest.length, is('says how many are in other and not how much') ? null : inOther] : null,
    unassignedBeside: beside,
    neutralApart: !is('colours the unassigned like any box'),
    trail,
    events,
    eventsAfterChange,
    level: otherOpen && is('forgets the level when other is opened') ? null : attributes.level ?? null,
    focusOn: focusNow,
    focusName: focusNow === 'drawing' && !is('gives the drawing no name') ? levelName(tree) : '',
    warned,
    nowhere: list('nowhere').filter((part) => !everything.includes(part)),
    sameWhateverHidden: !secrets || !(is('keeps a hidden number in a tooltip') || givenAway.length > 0 || is('counts the hidden amount in the sums')
      || is('shares the level as if the hidden amount counted')
      || (is('works out the share beside the map with the hidden amount') && Object.values(beside).some((share) => share !== null))),
    noElement: list('noElement').filter((tag) => !(markup && tag === 'i') && !madeByTip().includes(tag)
      && !(is('reads a text as markup in the drawing') && tag === 'ellipse')),
    text: list('text').filter((part) => seen.includes(part) && !(markup && part.startsWith('<i>'))),
    saysSomething: emptyWords !== '' || zeroWords !== '',
    spills: is('lets a long name run out of its box') && alone.some((item) => fitOf(item.r) === 'none'),
    edgesSeen: !(is('tells boxes apart by colour alone') && boxes.length > 1)
      && !(is('takes the edge from a box without words') && alone.some((item) => fitOf(item.r) === 'none')),
    cutOff: (is('cuts boxes off in a narrow place') && narrow) || (is('cuts large text off') && (first.textSize ?? 100) > 100),
    stacked: stackedNow,
    stackedBefore,
    wholeWidth: stackedNow && !is('makes a box of a column only as wide as its words'),
    topDown: is('puts the boxes of a column smallest first') && stackedNow ? [...boxes].reverse() : boxes,
    lowBoxes: stackedNow ? cells.filter((_, i) => heights[i] < 44).map((one) => one.box) : [],
    heightsInOrder: !stackedNow || cells.every((a, i) => cells.every((b, j) => !(b.n < a.n && heights[i] < heights[j]))),
    higherForMore: !stackedNow || heights[sizes.indexOf(Math.max(...sizes))] > heights[sizes.indexOf(least)],
    trailStart: first.direction === 'rtl' && !is('starts the trail at the left in a right-to-left page') ? 'right' : 'left',
    moves: is('slides whatever the reader asks') && events.length > 0,
    partName: hideName && is('hides the name from assistive technology too') ? '' : caption,
    captionShown: !hideName && !is('hides the name from sight unasked'),
    piecesHeld: list('piecesHeld').filter((piece) => pieces.includes(piece) && !(own && piece !== 'caption')),
    foreignPieces: own ? ['box'] : [],
    redraws,
  };
}
