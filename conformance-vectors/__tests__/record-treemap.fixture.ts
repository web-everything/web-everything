/**
 * A logic model of Record Treemap. It draws nothing: it works out, from the inputs and steps of a case, what a right
 * part would let a driver observe, or what a part with one named fault would. Every fault works in every case. It proves
 * no driver.
 */
import type { ConformanceVector } from '../schema.js';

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
  'hides the name from assistive technology too', 'gives the pieces names of its own', 'reads a label as markup',
  'writes the key on the box', 'forgets the level when other is opened', 'lets the keyboard reach only the first row',
  'hides the name from sight unasked',
] as const;
export type Sample = (typeof samples)[number];

type Entry = { reason?: string; hidden?: boolean } | null | undefined;
type Lists = {
  keys?: unknown[]; parents?: unknown[]; labels?: (string | null)[]; values?: unknown[]; notes?: (string | null)[];
  links?: unknown[]; absences?: (Entry | Entry[])[]; coverage?: ({ used: number; of: number; missing: number } | null)[];
  unassigned?: (boolean | null)[];
};
type Step = {
  do: string; on?: unknown[]; key?: string; width?: number; textSize?: number; direction?: string; motion?: string;
  attributes?: Record<string, string>; properties?: Lists;
};

export function runVector(vector: ConformanceVector, fault?: Sample): Record<string, unknown> {
  const steps = vector.steps as unknown as Step[];
  const first = steps[0];
  const is = (sample: Sample) => fault === sample;
  const attributes: Record<string, string> = { ...first.attributes };
  const p: Lists = { ...first.properties };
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
      const entries = Array.isArray(raw) ? raw : [raw];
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
    let alone = ordered.filter((item) => item.n! / total >= 0.001 || is('draws what is too small on its own'));
    let rest = ordered.filter((item) => !alone.includes(item));
    if (alone.length + (rest.length ? 1 : 0) > max) {
      rest = [...alone.slice(max - 1), ...rest];
      alone = alone.slice(0, max - 1);
    }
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

  const send = (left: string | null) => {
    if (is('sends the event before it draws')) eventsAfterChange = false;
    const told: [string | null, string | null] = is('tells the new level as the one left') ? [level, level] : [left, level];
    events.push(told);
    if (is('sends the event twice')) events.push(told);
  };

  const open = (r: number, from: 'box' | 'rows') => {
    const tree = read();
    if (!tree.childrenOf(r).length) return;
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
    if (on[0] === 'box') open(on[1] as number, 'box');
    else if (on[0] === 'row') {
      if (!is('does not open from a row') && !is('gives no way in from a row')) open(on[1] as number, 'rows');
    } else if (on[0] === 'trail') back(on[1]);
    else if (on[0] === 'other' && !is('does not open other')) {
      otherOpen = true;
      if (is('sends an event when other is opened')) send(level);
    }
  };

  setLevel(attributes.level);
  let redraws = 0;
  for (const step of steps.slice(1)) {
    if (step.do === 'press') act(step.on!, 'press');
    else if (step.do === 'focus') focusOn = step.on![0] === 'row' ? 'rows' : step.on;
    else if (step.do === 'key') {
      const where = steps[steps.indexOf(step) - 1].on!;
      act(where, step.key!);
    } else if (step.do === 'set') {
      const path = trailOf().keys;
      Object.assign(attributes, step.attributes);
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

  const { tree, items, ordered, alone, rest, total } = view();
  const width = first.width ?? 800;
  const expected = vector.expect as Record<string, unknown>;
  const list = (name: string) => (expected[name] as string[] | undefined) ?? [];
  const markup = is('reads a label as markup');
  const nothing = !tree.length;

  const boxes: (number | string)[] = [...alone.map((item) => item.r), ...(rest.length ? ['other'] : [])];
  const sizes = [...alone.map((item) => item.n!), ...(rest.length ? [rest.reduce((t, item) => t + item.n!, 0)] : [])];
  const zeroBoxes = is('draws boxes for a sum of zero') && !total ? items.filter((item) => item.n === 0).map((item) => item.r) : [];
  const areas = sizes.map((n) => Math.round((is('gives every box the same area') ? 1 / sizes.length : n / total) * 10));
  const secrets = items.reduce((t, item) => t + item.secret, 0);
  const shareBase = total + (is('shares the level as if the hidden amount counted') ? secrets : 0);

  const listed = [...ordered, ...items.filter((item) => !ordered.includes(item) && !(item.unassigned && is('spreads the unassigned over the others')))];
  const rows = listed.filter((item) => !(item.why === 'unreadable' && is('drops an unreadable amount without a word')));
  const ownLabel = is('ignores own-label') ? 'itself' : attributes['own-label'] ?? 'itself';
  const name = (item: (typeof items)[number]) => (item.itself ? ownLabel : p.labels?.[item.r] ?? '');
  const byRecord = <T>(pick: (item: (typeof items)[number]) => T | undefined) =>
    Object.fromEntries(rows.flatMap((item) => { const value = pick(item); return value === undefined ? [] : [[item.r, value]]; }));
  const records = (test: (item: (typeof items)[number]) => boolean) => rows.filter(test).map((item) => item.r).sort((a, b) => a - b);

  const noted = (item: (typeof items)[number]) => (is('leaves the note out of the row') ? undefined : p.notes?.[item.r] ?? undefined);
  const linked = (item: (typeof items)[number]) => (is('makes no link in the row') ? undefined : (p.links?.[item.r] as string | null | undefined) ?? undefined);
  const unit = is('writes no unit') ? '' : attributes.unit ?? '';

  const missing = rows.filter((item) => item.why !== null);
  const unplaced = level === null && !is('drops a box whose parent is not there')
    ? tree.unplaced.map((i) => [i, p.values?.[i]]) : [];
  const trail = trailOf().names;
  const emptyWords = !nothing ? ''
    : attributes.empty !== undefined && !is('ignores the empty text') ? attributes.empty
      : is('says nothing when there is no record and no empty text') ? '' : 'Nothing to show';
  const zeroWords = !nothing && !total && !is('draws boxes for a sum of zero') ? 'No amount here' : '';
  const hideName = attributes['caption-hidden'] !== undefined && !is('ignores caption-hidden');
  const caption = attributes.label;

  const seen = [
    hideName ? '' : caption, level === null ? '' : trail.join(' '), emptyWords, zeroWords, unit,
    ...rows.flatMap((item) => [name(item), noted(item) ?? '', item.n === null ? item.why : String(item.n)]),
  ].join(' ');
  const extras: string[] = [];
  if (is('keeps a hidden number in a tooltip')) {
    (p.values ?? []).forEach((value, i) => { if (tree.own(i).why === 'hidden') extras.push(String(value)); });
  }
  if (is('writes the key on the box')) extras.push(...tree.keys.map(String));
  if (is('counts the hidden amount in the sums')) extras.push(...items.map((item) => String(item.n)));
  const everything = [seen, caption, ...extras].join(' ');

  const pieces = [
    ...(caption ? ['caption'] : []), ...(boxes.length ? ['mark'] : []), ...(rows.length ? ['row', 'name', 'value'] : []),
    ...(rows.some((item) => item.opens) ? ['action'] : []), ...(rows.some(noted) ? ['note'] : []), ...(rows.some(linked) ? ['link'] : []), ...(missing.length ? ['absence'] : []),
    ...(unplaced.length ? ['left-out'] : []),
  ];
  const own = is('gives the pieces names of its own');
  const narrow = width <= 320;

  const focusNow = focusOn;
  return {
    boxes: [...boxes, ...zeroBoxes],
    areas,
    boxNames: alone.map(name),
    opens: alone.filter((item) => item.opens).map((item) => item.r),
    rowOrder: rows.map((item) => item.r),
    rowNames: rows.map((item) => (is('cuts the name in the row too') && name(item).length > 20 ? `${name(item).slice(0, 20)}…` : name(item))),
    amounts: byRecord((item) => item.n),
    unitWritten: unit !== '',
    shares: byRecord((item) => (item.n === null || !total ? undefined : Math.round((item.n / shareBase) * 100))),
    notes: byRecord(noted),
    linkTargets: byRecord(linked),
    rowOpens: is('gives no way in from a row') ? [] : records((item) => item.opens),
    rowsReached: records(() => true).slice(0, is('lets the keyboard reach only the first row') ? 1 : undefined),
    aside: Object.fromEntries(missing.map((item) => [item.r, item.why])),
    asideRecords: missing.map((item) => item.r),
    atLeast: is('says no sum is partial') ? [] : records((item) => item.partial),
    hiddenSaid: is('says nothing above of what is hidden') ? [] : records((item) => item.hidden),
    covered: is('ignores coverage') ? {} : byRecord((item) => {
      const c = p.coverage?.[item.r];
      return c && c.missing > 0 && !item.itself && item.why !== 'hidden' ? [c.used, c.of] : undefined;
    }),
    unplaced,
    otherSays: rest.length ? [rest.length, is('says how many are in other and not how much') ? null : sizes[sizes.length - 1]] : null,
    neutralApart: !is('colours the unassigned like any box'),
    trail,
    events,
    eventsAfterChange,
    level: otherOpen && is('forgets the level when other is opened') ? null : attributes.level ?? null,
    focusOn: focusNow,
    focusName: focusNow === 'drawing' && !is('gives the drawing no name') ? levelName(tree) : '',
    warned,
    nowhere: list('nowhere').filter((part) => !everything.includes(part)),
    sameWhateverHidden: !secrets || !(is('keeps a hidden number in a tooltip') || is('counts the hidden amount in the sums')
      || is('shares the level as if the hidden amount counted')),
    noElement: list('noElement').filter((tag) => !(markup && tag === 'i')),
    text: list('text').filter((part) => seen.includes(part) && !(markup && part.startsWith('<i>'))),
    saysSomething: emptyWords !== '' || zeroWords !== '',
    spills: is('lets a long name run out of its box') && alone.some((item) => name(item).length * 8 > (width * item.n!) / total),
    edgesSeen: !(is('tells boxes apart by colour alone') && boxes.length > 1),
    cutOff: (is('cuts boxes off in a narrow place') && narrow) || (is('cuts large text off') && (first.textSize ?? 100) > 100),
    stacked: !(is('keeps boxes side by side in a narrow place') && narrow && boxes.length > 1),
    trailStart: first.direction === 'rtl' && !is('starts the trail at the left in a right-to-left page') ? 'right' : 'left',
    moves: is('slides whatever the reader asks') && events.length > 0,
    partName: hideName && is('hides the name from assistive technology too') ? '' : caption,
    captionShown: !hideName && !is('hides the name from sight unasked'),
    piecesHeld: list('piecesHeld').filter((piece) => pieces.includes(piece) && !(own && piece !== 'caption')),
    foreignPieces: own ? ['box'] : [],
    redraws,
  };
}
