/**
 * A logic model of the press area. It draws nothing: it lays out the things of a case as rectangles, works out the
 * areas, and reads what a driver would read from a part that keeps the rules, or from one with a single fault. Every
 * case takes the one path below, and every fault is at work in every case.
 */
import type { ConformanceVector } from '../schema.js';

export const samples = [
  // PA-1: the page's own link
  'passes presses on by a script', 'clicks the link a second time', 'follows with a script on every press',
  'puts a button of its own round the link', 'adds a stop of its own to the Tab order', 'draws the focus mark round the area',
  'gives a button no larger area', 'keeps a disabled button pressable',
  // PA-2: size
  'makes the area 24 by default', 'takes no size from the page', 'takes a size that is no number as nothing',
  'does not warn about a size that is no number', 'keeps the size it first had', 'makes room with space round the words',
  'makes the area no higher than the words', 'makes the area a square of the longer side',
  'lays one box round all the lines of a broken link', 'gives no area back to a link that is on one line again',
  // PA-3: neighbours
  'lets a later area lie over an earlier one', 'halves between the middles of the words', 'gives way to a neighbour altogether',
  'cuts both sides for a diagonal neighbour', 'always cuts across for a diagonal neighbour',
  'lies over ordinary links', 'lies over fields and labels', 'ends halfway beside anything else',
  'counts what is disabled as a neighbour', 'counts what is hidden as a neighbour', 'counts what is inert as a neighbour',
  'does not see into a part with a tree of its own', 'counts every part with a tree of its own',
  'does not count a part with a tree of its own that only takes the focus',
  'ends halfway beside a broken link',
  // PA-4: too close
  'tells nothing when too little is left', 'tells at every change', 'names only the one that is too small',
  'always warns, also in a line of text', 'calls every link a note', 'calls a button in a line a note',
  'tells at exactly 24', 'moves things apart when they are too close', 'names the neighbour that comes after',
  // PA-5: edges
  'lets an edge cut the area', 'lets the area give something to scroll', 'moves the words away from an edge',
  'reaches out of a box that cuts off', 'keeps its full size where there is no room',
  // PA-6: the whole row
  'covers no row where the words are on two lines',
  'covers no row for words on two lines where the pointer is a mouse', 'covers the row with a mouse too', 'never covers the row', 'covers no table row', 'covers no marked row',
  'takes the outermost row', 'lays the row over what else can be pressed', 'lays the row over another press area',
  'gives each of two rows the whole row', 'says nothing of a second row', 'says nothing when there is no row',
  'takes an unknown value of row as always', 'does not warn about an unknown value of row',
  'follows the link when text is dragged over', 'keeps the text from being selected', 'lifts the row over what stays in place',
  'keeps the row when row is taken off', 'follows the row by a script',
  // PA-7: it follows
  'is right only a frame later', 'does not follow new words', 'does not follow the size of the window',
  'does not follow the typeface', 'does not follow a neighbour that is added', 'does not follow a neighbour that is taken away',
  'does not follow a neighbour that is disabled', 'does not follow a neighbour that is shown',
  'does not follow a box that is scrolled', 'does not follow after a movement', 'follows only the first 100 areas',
  // PA-8: without script, and what is not one link
  'draws the area only with a script and the link with it', 'widens what has no link', 'widens the first of two links',
  'says nothing of a wrong number of links', 'does not notice a link that comes later',
  'does not notice a second link that comes',
  // PA-3: what holds the link, and what can be dragged
  'takes a label round the link for no neighbour', 'takes a summary round the link for no neighbour',
  'takes what can be dragged for no neighbour', 'takes a card that holds the link for a neighbour',
  // PA-9: at the press
  'does not look at the press', 'looks only for buttons and links at the press', 'lets its area beat what is laid over it',
  'does not look at a press on a row area', 'passes a press on by a script where it gives way',
  'stays without its area after it gave way', 'gives way at a press on the words too',
  'opens the link from a button that is turned off', 'holds back a press where something hidden or inert stands',
  'counts a badge in the row as laid over', 'misses what lies over the words inside the row',
  'counts only what covers the words as laid over', 'counts a panel in the row as laid over wherever it stands', 'lets a badge that covers no words through at a small link too',
  // one case for each branch of a rule, and for each property
  'counts only the links inside', 'passes a button press on by a script', 'takes no size that a script sets',
  'takes no row that a script sets', 'takes an empty row that a script sets for no row',
  'does not see an ordinary neighbour before the link', 'does not follow a neighbour that is enabled',
  'tells only when the page is built', 'takes always for the mouse only', 'lays the row over buttons and fields',
  'gives only one row of the page its area', 'holds back a row press where something hidden or inert stands',
  'takes a laid-over box that holds the link for one laid over it', 'takes an unknown row value as no row',
  // PA-9: how a thing was brought over a row
  'counts from outside the row only what is taken out of the flow',
  'does not see what a grid puts in the same place', 'does not see what is moved from its own place',
  'does not see what a transform brought there', 'counts what a grid puts over it inside the row too',
  'counts what is moved from its place inside the row too', 'counts what a transform moved inside the row too',
  // PA-6: a device with a mouse and a touch screen
  'follows the pointer in use', 'grows as soon as any touch pointer is there',
  'gives no larger area for an empty row where a mouse is the main one of two pointers',
] as const;

export type Sample = (typeof samples)[number];

type Rect = { left: number; top: number; right: number; bottom: number };
type Thing = {
  name: string; kind: string; words: string; part?: boolean; size?: string; row?: string | null; in?: string; edge?: string;
  after?: string; under?: string; diagonal?: string; across?: number; down?: number; gap?: number; apart?: number;
  typeface?: string; line?: boolean; disabled?: boolean; hidden?: boolean; inert?: boolean; inside?: string; takesFocus?: boolean;
  holdsButton?: boolean; bare?: boolean; broken?: boolean; when?: 'hover' | 'focus'; holder?: 'label' | 'summary' | 'card' | 'panel';
  position?: 'relative' | 'corner' | 'absolute'; covers?: string; over?: 'row end';
  /** How a thing comes to be drawn over a point other than by being taken out of the flow. */
  by?: 'grid' | 'relative' | 'transform';
};
type Page = {
  things: Thing[]; box: { kind: string; high?: number; wide?: number } | null; rows: string; pointer: string;
  /** The second pointing device of a device that has two. */
  otherPointer?: string;
  script: boolean; large: boolean; scrolledHead: boolean; scale: number; pointerIn: boolean; focusIn: boolean;
};
/** `lines` are the boxes of words that are broken over two lines; `rect` is then the box round both. */
type Placed = Thing & { rect: Rect; lines?: Rect[] };
type Report = { as: 'warning' | 'note'; names: string[] };

const middle = (r: Rect) => ({ x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 });
const width = (r: Rect) => r.right - r.left;
const height = (r: Rect) => r.bottom - r.top;
const holds = (r: Rect, x: number, y: number) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
const overlaps = (a: Rect, b: Rect) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
const at = (cx: number, cy: number, w: number, h: number): Rect => (
  { left: cx - w / 2, top: cy - h / 2, right: cx + w / 2, bottom: cy + h / 2 });

const isPart = (t: Thing) => t.part !== false && (t.kind === 'link' || t.kind === 'button');
const validSize = (t: Thing) => t.size === undefined || Number.isFinite(Number(t.size));

function measureWords(t: Thing, large: boolean) {
  if (t.typeface === 'small') return { w: t.words.length * 6, h: 14 };
  const factor = t.typeface === 'huge' ? 3 : large ? 2 : 1;
  if (t.kind === 'field' || t.kind === 'label') return { w: 100, h: 24 };
  if (t.kind === 'own-tree' || t.kind === 'draggable') return { w: 60, h: 30 };
  if (t.kind === 'layer') return { w: 100, h: 40 };
  const chars = t.words.length * 8 * factor;
  if (t.kind === 'button' && !t.bare) return { w: chars + 16, h: 24 };
  return { w: chars, h: 20 * factor };
}

const PAGE: Rect = { left: 0, top: 0, right: 1000, bottom: 800 };
const ROW: Rect = { left: 100, top: 370, right: 900, bottom: 430 };
const OUTER_ROW: Rect = { left: 40, top: 360, right: 960, bottom: 440 };
const HEAD: Rect = { left: 0, top: 0, right: 1000, bottom: 390 };
const NEXT_ROW: Rect = { left: 100, top: 430, right: 900, bottom: 490 };

function boxRect(page: Page): Rect {
  return at(500, 400, page.box?.wide ?? 400, page.box?.high ?? 400);
}

/** The page: the window, or longer where the things go on below it. */
function pageRect(things: Placed[]): Rect {
  const lowest = things.reduce((low, t) => Math.max(low, t.rect.bottom), 0);
  return lowest > PAGE.bottom ? { ...PAGE, bottom: lowest + 100 } : PAGE;
}

/** Where every thing stands. */
function layout(page: Page): Placed[] {
  const placed: Placed[] = [];
  for (const given of page.things) {
    const there = given.when === 'hover' ? page.pointerIn : page.focusIn;
    const t = given.when ? { ...given, hidden: !there } : given;
    const size = measureWords(t, page.large);
    const w = size.w * page.scale;
    const h = size.h * page.scale;
    const gap = (t.gap ?? 0) * page.scale;
    const to = (name: string | undefined) => placed.find((p) => p.name === name);
    const bounds = t.in === 'box' ? boxRect(page) : PAGE;
    let cx = 500;
    let cy = t.in === 'next row' ? 460 : 400;
    const after = to(t.after);
    const below = to(t.under);
    const across = to(t.diagonal);
    if (after) {
      const end = after.lines?.[1] ?? after.rect;
      cy = middle(end).y;
      cx = t.apart !== undefined ? middle(end).x + t.apart : end.right + gap + w / 2;
    } else if (below) {
      const end = below.lines?.[1] ?? below.rect;
      cx = middle(end).x;
      cy = t.apart !== undefined ? middle(end).y + t.apart : end.bottom + gap + h / 2;
    } else if (across) {
      cx = across.rect.right + (t.across ?? 0) + w / 2;
      cy = across.rect.bottom + (t.down ?? 0) + h / 2;
    }
    if (t.edge === 'left') cx = bounds.left + w / 2;
    if (t.edge === 'right') cx = bounds.right - w / 2;
    if (t.edge === 'top') cy = bounds.top + h / 2;
    if (t.edge === 'bottom') cy = bounds.bottom - h / 2;
    const covered = to(t.covers);
    if (covered) {
      // From where the covered words start to well past them.
      const left = covered.rect.left;
      placed.push({ ...t, rect: { left, right: left + 100, top: middle(covered.rect).y - 20, bottom: middle(covered.rect).y + 20 } });
    } else if (t.over) {
      placed.push({ ...t, rect: at(898, 400, 100, 40) });
    } else if (t.position === 'corner') {
      placed.push({ ...t, rect: { left: ROW.right - 4 - w, right: ROW.right - 4, top: ROW.top + 4, bottom: ROW.top + 4 + h } });
    } else if (t.broken) {
      // It begins in the middle of one line and ends in the middle of the next.
      const first = { left: cx, right: cx + w / 2, top: cy - h, bottom: cy };
      const second = { left: cx - w / 2, right: cx, top: cy, bottom: cy + h };
      placed.push({ ...t, rect: { left: second.left, right: first.right, top: first.top, bottom: second.bottom }, lines: [first, second] });
    } else placed.push({ ...t, rect: at(cx, cy, w, h) });
  }
  return placed;
}

function manyPage(count: number, apart: number): Thing[] {
  return Array.from({ length: count }, (_, i): Thing => (
    { name: `m${i}`, kind: 'link', words: '7', ...(i ? { under: `m${i - 1}`, apart } : {}) }));
}

type Area = { owner: string; rect: Rect; row: boolean };

/** The second way of being right: a press that gives way does nothing, where the model else gives it to the thing. */
export type Right = { givesWay?: 'nothing' };

export function runVector(vector: ConformanceVector, sample?: Sample, right: Right = {}): Record<string, unknown> {
  const is = (s: Sample) => sample === s;
  let page: Page = { things: [], box: null, rows: 'list item', pointer: 'mouse', script: true, large: false, scrolledHead: false, scale: 1, pointerIn: false, focusIn: false };
  /** The page as the areas were last worked out from: the same as the page, unless the part did not follow. */
  let seen: Page = page;

  const out: Record<string, unknown> = {};
  const followed: string[] = [];
  const clicks: string[] = [];
  const opened: string[] = [];
  const readings: Record<string, unknown>[] = [];
  const reports: Report[] = [];
  const reported = new Set<string>();
  let warned = false;
  let tabOrder: string[] = [];
  let focusMark = 'none';
  let selected = '';
  /** The pointer of the last press that named one. */
  let inUse: string | undefined;
  const passedOn: string[] = [];
  const gone = new Set<string>();
  let changes = 0;
  let probed: string[] = [];
  let measured: string[] = [];
  let firstSizes = new Map<string, string | undefined>();
  const firstBroken = new Set<string>();
  const firstInside = new Map<string, string | undefined>();

  const copy = (p: Page): Page => ({ ...p, things: p.things.map((t) => ({ ...t })) });
  const update = (missed: boolean) => { changes += 1; if (!missed && !is('is right only a frame later')) seen = copy(page); };

  const linksIn = (t: Thing) => (t.inside === 'none' ? 0 : t.inside === 'two' || t.inside === 'link and button' ? 2 : 1);
  /** The number of links that the part believes it has inside. */
  const believed = (t: Thing) => {
    const first = firstInside.get(t.name);
    if (is('does not notice a link that comes later') && first === 'none') return 0;
    if (is('does not notice a second link that comes') && first === undefined) return 1;
    if (is('counts only the links inside') && t.inside === 'link and button') return 1;
    return linksIn(t);
  };

  function sizeOf(t: Thing) {
    const given = is('keeps the size it first had') ? firstSizes.get(t.name) : t.size;
    const fallback = is('makes the area 24 by default') ? 24 : 44;
    if (given === undefined || is('takes no size from the page')) return fallback;
    if (!Number.isFinite(Number(given))) return is('takes a size that is no number as nothing') ? 0 : fallback;
    return Number(given);
  }

  function rowKind(t: Thing): 'none' | 'touch' | 'always' {
    if (t.row === undefined) return 'none';
    if (t.row === null) return is('keeps the row when row is taken off') ? 'touch' : 'none';
    if (t.row === 'always') return 'always';
    if (t.row !== '' && is('takes an unknown value of row as always')) return 'always';
    if (t.row !== '' && is('takes an unknown row value as no row')) return 'none';
    return 'touch';
  }

  /** The areas, from the page as the part last saw it. Fills `tooSmall` with what has to be told. */
  function areas(tooSmall: Report[] = []): Area[] {
    const things = layout(seen);
    const result: Area[] = [];
    const rowTaken = new Set<string>();
    let index = 0;
    for (const t of things) {
      if (!isPart(t) || t.hidden || t.inert) continue;
      if (t.disabled && !is('keeps a disabled button pressable')) continue;
      index += 1;
      if (gone.has(t.name)) continue;
      // What holds the link and takes presses of its own leaves the link its words.
      if (t.holder === 'label' && !is('takes a label round the link for no neighbour')) continue;
      if (t.holder === 'summary' && !is('takes a summary round the link for no neighbour')) continue;
      if (t.holder === 'card' && is('takes a card that holds the link for a neighbour')) continue;
      // Words on two lines get no larger area of their own (PA-2), but the row is covered (PA-6).
      const rowAlone = t.broken === true && !is('lays one box round all the lines of a broken link');
      if (rowAlone && (t.row === undefined || is('covers no row where the words are on two lines'))) continue;
      if (rowAlone && seen.pointer === 'mouse' && is('covers no row for words on two lines where the pointer is a mouse')) continue;
      if (firstBroken.has(t.name) && !t.broken && is('gives no area back to a link that is on one line again')) continue;
      const words = t.rect;
      const links = believed(t);
      const widenNone = links === 0 && is('widens what has no link');
      const widenFirst = links === 2 && is('widens the first of two links');
      const widened = seen.script && (links === 1 || widenNone || widenFirst)
        && !(t.kind === 'button' && is('gives a button no larger area'))
        && !(t.row === '' && seen.pointer === 'mouse' && seen.otherPointer !== undefined
          && is('gives no larger area for an empty row where a mouse is the main one of two pointers'));
      if (!widened) continue;

      let size = sizeOf(t);
      let w = Math.max(size, width(words));
      let h = Math.max(size, height(words));
      if (is('makes the area no higher than the words')) h = height(words);
      if (is('makes the area a square of the longer side')) { w = Math.max(w, h); h = w; }
      const c = middle(words);
      let area = at(c.x, c.y, w, h);

      const bounds = t.in === 'box' ? boxRect(seen) : pageRect(things);
      const over = area.left < bounds.left || area.right > bounds.right || area.top < bounds.top || area.bottom > bounds.bottom;
      if (over && !is('lets the area give something to scroll') && !(t.in === 'box' && is('reaches out of a box that cuts off'))) {
        const dx = Math.max(0, bounds.left - area.left) - Math.max(0, area.right - bounds.right);
        const dy = Math.max(0, bounds.top - area.top) - Math.max(0, area.bottom - bounds.bottom);
        if (!is('lets an edge cut the area')) {
          area = { left: area.left + dx, right: area.right + dx, top: area.top + dy, bottom: area.bottom + dy };
        }
        if (!is('keeps its full size where there is no room')) {
          area = {
            left: Math.max(area.left, bounds.left), top: Math.max(area.top, bounds.top),
            right: Math.min(area.right, bounds.right), bottom: Math.min(area.bottom, bounds.bottom),
          };
        }
      }

      const cutBy: string[] = [];
      const untouched = index > 100 && changes > 0 && is('follows only the first 100 areas');
      for (const n of untouched ? [] : things) {
        if (n.name === t.name || n.kind === 'text' || n.kind === 'layer' || n.kind === 'badge') continue;
        if (!isPart(n) && things.indexOf(n) < things.indexOf(t) && is('does not see an ordinary neighbour before the link')) continue;
        if (n.kind === 'draggable' && is('takes what can be dragged for no neighbour')) continue;
        if (n.disabled && !is('counts what is disabled as a neighbour')) continue;
        if (n.hidden && !is('counts what is hidden as a neighbour')) continue;
        if (n.inert && !is('counts what is inert as a neighbour')) continue;
        if (n.kind === 'own-tree') {
          const pressable = (n.takesFocus && !is('does not count a part with a tree of its own that only takes the focus')) || (n.holdsButton && !is('does not see into a part with a tree of its own'));
          if (!pressable && !is('counts every part with a tree of its own')) continue;
        }
        const part = isPart(n) && !n.hidden && !(n.broken && !is('ends halfway beside a broken link'));
        if (!part && (n.kind === 'field' || n.kind === 'label') && is('lies over fields and labels')) continue;
        if (!part && n.kind === 'link' && is('lies over ordinary links')) continue;
        if (part && is('lets a later area lie over an earlier one')) continue;
        // Words broken over two lines are two ordinary boxes; a press area counts as one.
        for (const box of part ? [n.rect] : n.lines ?? [n.rect]) {
        const nm = middle(box);
        const theirs = part ? at(nm.x, nm.y, Math.max(sizeOf(n), width(box)), Math.max(sizeOf(n), height(box))) : box;
        if (!overlaps(area, theirs)) continue;
        const half = part || is('ends halfway beside anything else');
        const edge = (mine: number, other: number, myMiddle: number, otherMiddle: number) => {
          if (part && is('halves between the middles of the words')) return (myMiddle + otherMiddle) / 2;
          if (part && is('gives way to a neighbour altogether')) return mine;
          return half ? (mine + other) / 2 : other;
        };
        const sides: { across: boolean; rect: Rect }[] = [];
        if (box.left >= words.right) sides.push({ across: true, rect: { ...area, right: Math.min(area.right, edge(words.right, box.left, c.x, nm.x)) } });
        if (box.right <= words.left) sides.push({ across: true, rect: { ...area, left: Math.max(area.left, edge(words.left, box.right, c.x, nm.x)) } });
        if (box.top >= words.bottom) sides.push({ across: false, rect: { ...area, bottom: Math.min(area.bottom, edge(words.bottom, box.top, c.y, nm.y)) } });
        if (box.bottom <= words.top) sides.push({ across: false, rect: { ...area, top: Math.max(area.top, edge(words.top, box.bottom, c.y, nm.y)) } });
        if (!sides.length) continue;
        cutBy.push(n.name);
        const spread = (r: Rect) => width(r) * height(r);
        if (sides.length > 1 && is('cuts both sides for a diagonal neighbour')) {
          for (const side of sides) {
            area = {
              left: Math.max(area.left, side.rect.left), top: Math.max(area.top, side.rect.top),
              right: Math.min(area.right, side.rect.right), bottom: Math.min(area.bottom, side.rect.bottom),
            };
          }
        } else if (sides.length > 1 && is('always cuts across for a diagonal neighbour')) {
          area = sides.find((s) => s.across)!.rect;
        } else {
          area = sides.reduce((best, s) => (spread(s.rect) > spread(best.rect) ? s : best)).rect;
        }
        }
      }

      // A part that measures on the screen and lays out inside a scaled box reaches too far: allowed, since PA-9 holds.
      if (seen.scale !== 1) {
        area = {
          left: words.left - (words.left - area.left) * seen.scale, right: words.right + (area.right - words.right) * seen.scale,
          top: words.top - (words.top - area.top) * seen.scale, bottom: words.bottom + (area.bottom - words.bottom) * seen.scale,
        };
      }

      const least = is('tells at exactly 24') ? 24.5 : 24;
      const narrow = width(area) < least || height(area) < least;
      const other = is('names the neighbour that comes after') ? cutBy[cutBy.length - 1] : cutBy[0];
      if (!rowAlone && narrow && other !== undefined && width(words) < Math.max(size, 24)) {
        const inLine = t.line === true && (t.kind === 'link' || is('calls a button in a line a note'));
        const note = (inLine && !is('always warns, also in a line of text')) || (t.kind === 'link' && is('calls every link a note'));
        const names = is('names only the one that is too small') ? [t.name] : [t.name, other].sort();
        tooSmall.push({ as: note ? 'note' : 'warning', names });
      }

      const kind = rowKind(t);
      // PA-6: the device's main pointer counts, not the one in use and not any other that is there.
      let pointer = seen.pointer;
      if (is('follows the pointer in use')) pointer = inUse ?? pointer;
      if (is('grows as soon as any touch pointer is there') && seen.otherPointer === 'touch') pointer = 'touch';
      const covers = (kind === 'always' && !(pointer === 'touch' && is('takes always for the mouse only')))
        || (kind === 'touch' && (pointer === 'touch' || is('covers the row with a mouse too')));
      const found = seen.rows !== 'none'
        && !(seen.rows === 'table row' && is('covers no table row'))
        && !(seen.rows === 'marked' && is('covers no marked row'));
      let row = false;
      if (covers && found && !is('never covers the row')) {
        const which = is('gives only one row of the page its area') ? 'row' : t.in ?? 'row';
        if (!rowTaken.has(which) || is('gives each of two rows the whole row')) {
          row = true;
          rowTaken.add(which);
        }
      }
      if (row) {
        const whole = seen.rows === 'marked inside a list item' && is('takes the outermost row') ? OUTER_ROW
          : t.in === 'next row' ? NEXT_ROW : ROW;
        result.push({ owner: t.name, rect: whole, row: true });
      }
      if (!rowAlone) result.push({ owner: t.name, rect: area, row: false });
    }
    return result;
  }

  let built = false;
  /** What has to be told now: too little room, and what is wrong in the page's own words. */
  function tell() {
    const tooSmall: Report[] = [];
    if (!(built && is('tells only when the page is built'))) areas(tooSmall);
    built = true;
    for (const report of tooSmall) {
      const key = report.names.join(' ');
      if (is('tells nothing when too little is left')) break;
      if (reported.has(key) && !is('tells at every change')) continue;
      reported.add(key);
      reports.push(report);
      if (report.as === 'warning') warned = true;
    }
    const counted = new Map<string, number>();
    for (const t of page.things.filter(isPart)) {
      if (!validSize(t) && !is('does not warn about a size that is no number')) warned = true;
      if (believed(t) !== 1 && !is('says nothing of a wrong number of links')) warned = true;
      if (typeof t.row === 'string' && t.row !== '' && t.row !== 'always' && !is('does not warn about an unknown value of row')) warned = true;
      if (typeof t.row === 'string') {
        const rows = (counted.get(t.in ?? 'row') ?? 0) + 1;
        counted.set(t.in ?? 'row', rows);
        if (rows === 2 && !is('says nothing of a second row')) warned = true;
        if (page.rows === 'none' && !is('says nothing when there is no row')) warned = true;
      }
    }
  }

  /** The thing that a press at a point goes to, and whether it goes there as to the thing itself. */
  function hit(x: number, y: number): { thing: Placed | null; own: boolean; row?: boolean } {
    const things = layout(page);
    const find = (name: string) => things.find((t) => t.name === name) ?? null;
    const none = { thing: null, own: false };
    if (page.scrolledHead && holds(HEAD, x, y) && !is('lifts the row over what stays in place')) return none;
    const all = areas();
    const words = things.find((t) => !t.hidden && !t.inert && t.kind !== 'text' && (t.lines ?? [t.rect]).some((r) => holds(r, x, y))
      && !(isPart(t) && believed(t) === 0));
    const ordinary = all.filter((a) => !a.row && holds(a.rect, x, y) && find(a.owner) !== null);
    const rows = all.filter((a) => a.row && holds(a.rect, x, y));
    const answer = (t: Placed | null, own: boolean) => (
      t && (t.disabled && !(t.kind === 'button' && is('keeps a disabled button pressable'))) ? none : { thing: t, own });
    const byArea = (name: string, inWords: boolean) => answer(find(name), inWords || !(is('passes presses on by a script')
      || (find(name)?.kind === 'button' && is('passes a button press on by a script'))));
    const rowFirst = rows[0];
    if (rowFirst) {
      if (is('lays the row over buttons and fields') && words && !isPart(words) && (words.kind === 'button' || words.kind === 'field')) {
        return byArea(rowFirst.owner, false);
      }
      if (is('lays the row over what else can be pressed') && words && !isPart(words)) return byArea(rowFirst.owner, false);
      if (is('lays the row over another press area') && (words ? isPart(words) && words.name !== rowFirst.owner : ordinary.some((a) => a.owner !== rowFirst.owner))) {
        return byArea(rowFirst.owner, false);
      }
    }
    const last = ordinary[ordinary.length - 1];
    if (last) return byArea(last.owner, words?.name === last.owner);
    const row = rows[rows.length - 1];
    // A row area leaves free what the part saw at its last look, where it saw it.
    const known = words && layout(seen).some((t) => t.name === words.name && !t.hidden && holds(t.rect, x, y));
    // A turned-off control is no neighbour, and a badge or a layer takes no press: the row area lies over them too.
    if (words && (!row || (known && !words.disabled && words.kind !== 'badge' && words.kind !== 'layer') || isPart(words))) return answer(words, true);
    if (row) {
      return { ...answer(find(row.owner), !is('passes presses on by a script') && !is('follows the row by a script')), row: true };
    }
    return none;
  }

  /** The point that a name of a point stands for. */
  function point(name: string): [number, number] {
    const things = layout(page);
    const get = (n: string | undefined) => things.find((t) => t.name === n)!;
    const rowPoints: Record<string, [number, number]> = {
      'row end': [898, 400], 'row corner': [102, 372], 'row top': [898, 375], 'row text': [200, 400],
      'row text start': [150, 400], 'row text end': [260, 400],
      'next row': [898, 460], 'outer row end': [950, 400],
    };
    const fixed = rowPoints[name];
    if (fixed) return fixed;
    const w = name.split(' ');
    const onLine = /^words (\S+), line ([12])$/.exec(name);
    if (onLine) {
      const t = get(onLine[1]);
      const r = t.lines?.[Number(onLine[2]) - 1] ?? t.rect;
      return [middle(r).x, middle(r).y];
    }
    const last = get(w[w.length - 1]);
    if (name.startsWith('plain ')) {
      const [first, second] = last.lines ?? [last.rect, last.rect];
      return w[1] === 'before' ? [first!.left - 5, middle(first!).y] : [second!.right + 5, middle(second!).y];
    }
    if (name.startsWith('over ')) {
      const first = last.lines?.[0] ?? last.rect;
      return [middle(first).x, first.top - 1];
    }
    if (name.startsWith('words ')) return [middle(last.rect).x, middle(last.rect).y];
    if (name.startsWith('past the box ')) {
      const box = boxRect(page);
      return [middle(last.rect).x, w[3] === 'above' ? box.top - 1 : box.bottom + 1];
    }
    if (w[0] === 'between') {
      const x = get(w[1]);
      const y = get((w[2] ?? '').replace(',', ''));
      const share = w[4] === x.name ? 0.25 : 0.75;
      if (y.rect.left >= x.rect.right) return [x.rect.right + (y.rect.left - x.rect.right) * share, middle(x.rect).y];
      return [middle(x.rect).x, x.rect.bottom + (y.rect.top - x.rect.bottom) * share];
    }
    if (w[0] === 'before' || w[0] === 'inside') {
      const whole = get(w[1]);
      // Of broken words, the line that faces the other thing.
      const to = { rect: (whole.lines && (middle(last.rect).y > middle(whole.rect).y ? whole.lines[1] : whole.lines[0])) || whole.rect };
      const step = w[0] === 'before' ? -1 : 1;
      if (to.rect.left >= last.rect.right) return [to.rect.left + step, middle(last.rect).y];
      if (to.rect.right <= last.rect.left) return [to.rect.right - step, middle(last.rect).y];
      if (to.rect.top >= last.rect.bottom) return [middle(last.rect).x, to.rect.top + step];
      return [middle(last.rect).x, to.rect.bottom - step];
    }
    const past = w[0] === 'past';
    const side = past ? w[1] : w[0];
    const size = validSize(last) && last.size !== undefined ? Number(last.size) : 44;
    const reach = size / 2 + (past ? 1 : -1);
    const c = middle(last.rect);
    if (side === 'above') return [c.x, c.y - reach];
    if (side === 'below') return [c.x, c.y + reach];
    if (side === 'left') return [c.x - reach, c.y];
    return [c.x + reach, c.y];
  }

  /** PA-9: what else lies at the point at this moment and can be pressed, or is laid over the area. */
  function under(link: Placed, x: number, y: number, row: boolean): Thing | null {
    const onlyTwo = is('looks only for buttons and links at the press');
    const found = layout(page).find((t) => {
      if (t.name === link.name || t.kind === 'text') return false;
      if ((t.hidden || t.inert) && !is('holds back a press where something hidden or inert stands')
        && !(row && is('holds back a row press where something hidden or inert stands'))) return false;
      if (t.disabled && is('opens the link from a button that is turned off')) return false;
      // Laid over: drawn above. For a row area: everything from outside the row, however it came there; of what stands
      // in the row, only what is out of the flow and covers the link's words.
      const inside = t.in === 'row';
      if (t.by && !inside && (is('counts from outside the row only what is taken out of the flow')
        || (t.by === 'grid' && is('does not see what a grid puts in the same place'))
        || (t.by === 'relative' && is('does not see what is moved from its own place'))
        || (t.by === 'transform' && is('does not see what a transform brought there')))) return false;
      const countedInside = (t.by === 'grid' && is('counts what a grid puts over it inside the row too'))
        || (t.by === 'relative' && is('counts what is moved from its place inside the row too'))
        || (t.by === 'transform' && is('counts what a transform moved inside the row too'));
      if (t.kind === 'layer' || t.kind === 'badge') {
        if (t.position === 'relative') return row && is('counts a badge in the row as laid over') && holds(t.rect, x, y);
        if (t.covers && is('misses what lies over the words inside the row')) return false;
        if (!t.covers && is('counts only what covers the words as laid over')) return false;
        if (row && inside && !t.covers && !countedInside && !is('counts a badge in the row as laid over')
          && !(t.kind === 'layer' && is('counts a panel in the row as laid over wherever it stands'))) return false;
        if (!row && t.kind === 'badge' && is('lets a badge that covers no words through at a small link too')) return false;
      }
      if (onlyTwo && t.kind !== 'link' && t.kind !== 'button') return false;
      if (t.kind === 'layer' && is('lets its area beat what is laid over it')) return false;
      if (t.kind === 'draggable' && is('takes what can be dragged for no neighbour')) return false;
      return holds(t.rect, x, y);
    });
    if (found) return found;
    if (link.holder === 'panel' && is('takes a laid-over box that holds the link for one laid over it')) {
      return { name: 'holder', kind: 'text', words: '' };
    }
    const holder = link.holder === 'label' && !is('takes a label round the link for no neighbour')
      || link.holder === 'summary' && !is('takes a summary round the link for no neighbour');
    return holder && !onlyTwo ? { name: 'holder', kind: 'text', words: '' } : null;
  }

  function doPress(name: string, using?: string, by?: string) {
    if (!page.script && is('draws the area only with a script and the link with it')) return;
    inUse = by ?? inUse;
    const [x, y] = point(name);
    if (holds(ROW, x, y)) page.pointerIn = true;
    let { thing, own, row } = hit(x, y);
    if (thing && isPart(thing) && (!holds(thing.rect, x, y) || is('gives way at a press on the words too'))
      && !is('does not look at the press') && !(row && is('does not look at a press on a row area'))) {
      const other = under(thing, x, y, row === true);
      if (other) {
        if (is('stays without its area after it gave way')) gone.add(thing.name);
        const takes = right.givesWay !== 'nothing' && !other.disabled && (other.kind === 'link' || other.kind === 'button');
        if (is('passes a press on by a script where it gives way') && other.name !== 'holder' && !other.disabled) passedOn.push(other.name);
        if (takes) clicks.push(other.name);
        return;
      }
    }
    if (!thing) return;
    if (!own && using === undefined) passedOn.push(thing.name);
    const middlePress = using === 'middle';
    if (!middlePress) {
      clicks.push(thing.name);
      if (is('clicks the link a second time') && !own) clicks.push(thing.name);
      if (is('clicks the link a second time') && isPart(thing) && name.startsWith('row')) clicks.push(thing.name);
    }
    if (thing.kind !== 'link' || (isPart(thing) && linksIn(thing) === 0)) return;
    const newTab = using !== undefined;
    const script = is('follows with a script on every press') || !own;
    if (script) opened.push(thing.name);
    followed.push(newTab && own && !is('follows with a script on every press') ? `${thing.name} in a new tab` : thing.name);
    if (is('clicks the link a second time') && !own) followed.push(thing.name);
  }

  const sizeOfArea = (name: string) => {
    const t = layout(page).find((p) => p.name === name)!;
    const area = areas().filter((a) => a.owner === name && !a.row)[0]?.rect ?? t.rect;
    const side = (of: number, words: number) => (Math.round(of) <= Math.round(words) ? 'words' : Math.round(of));
    // What a press reaches: from each edge inwards until the thing itself answers, since another area may lie over it.
    const c = middle(t.rect);
    const reach = (dx: number, dy: number, far: number) => {
      let d = far;
      while (d > 0 && hit(c.x + dx * d, c.y + dy * d).thing?.name !== name) d -= 0.25;
      return Math.max(d, 0);
    };
    const wide = reach(-1, 0, c.x - area.left) + reach(1, 0, area.right - c.x);
    const high = reach(0, -1, c.y - area.top) + reach(0, 1, area.bottom - c.y);
    return { wide: side(wide, width(t.rect)), high: side(high, height(t.rect)) };
  };

  const placedNow = () => {
    const things = layout(page);
    const first = things[0]!;
    return Object.fromEntries(things.map((t) => {
      let where = 'in the middle';
      if (t.edge) where = `at the ${t.edge} edge`;
      if (t !== first) {
        const dx = Math.max(0, t.rect.left - first.rect.right, first.rect.left - t.rect.right) / page.scale;
        const dy = Math.max(0, t.rect.top - first.rect.bottom, first.rect.top - t.rect.bottom);
        if (dx >= 44 || dy >= 44) where = 'far';
        else where = dy === 0 ? `beside ${first.name}` : `below ${first.name}`;
      }
      const state = t.disabled ? ', off' : t.inert ? ', inert' : '';
      const large = `${page.large ? ', large' : ''}${t.broken ? ', on two lines' : ''}${
        t.holder ? `, in a ${t.holder}` : ''}${t.position === 'corner' ? ', in a corner' : t.position ? `, ${t.position}` : ''}${
        t.covers ? `, over ${t.covers}` : ''}${t.over ? `, over the ${t.over}` : ''}${
        t.by ? `, ${{ grid: 'by the grid', relative: 'moved from its place', transform: 'moved by a transform' }[t.by]}` : ''}${page.scale !== 1 && t !== first ? ', scaled' : ''}`;
      if (t !== first && reported.size > 0 && is('moves things apart when they are too close')) where = 'far';
      return [t.name, t.hidden ? `${t.words}, hidden` : `${t.words}, ${where}${state}${large}`];
    }));
  };

  /** Every key, read at the end of a case or at a `read`. */
  const observe = (key: string): unknown => {
    const things = layout(page);
    if (key === 'opens' || key === 'offers') {
      return Object.fromEntries(probed.map((name) => {
        // A probe presses nothing: what lies on top there.
        const { thing, own } = hit(...point(name));
        if (key === 'opens') return [name, thing && thing.kind !== 'layer' ? thing.name : null];
        return [name, thing && own && thing.kind === 'link' ? thing.name : null];
      }));
    }
    if (key === 'followed') return [...followed];
    if (key === 'clicks') return [...clicks];
    if (key === 'linkClicks') return clicks.filter((name) => page.things.some((t) => t.name === name && t.kind === 'link'));
    if (key === 'passedOn') return [...passedOn];
    if (key === 'openedByScript') return [...opened];
    if (key === 'told') {
      return things.filter((t) => !t.hidden && (t.kind === 'link' || t.kind === 'button')).flatMap((t) => [
        ...(is('puts a button of its own round the link') ? [`button ${t.words}`] : []), `${t.kind} ${t.words}`,
      ]);
    }
    if (key === 'tabOrder') return tabOrder;
    if (key === 'focusMark') return focusMark;
    if (key === 'area') return Object.fromEntries(measured.map((name) => [name, sizeOfArea(name)]));
    if (key === 'sizes') {
      const all = areas().filter((a) => !a.row);
      const count = new Map<string, { wide: number; high: number; count: number }>();
      for (const t of things.filter(isPart)) {
        const rect = all.find((a) => a.owner === t.name)?.rect ?? t.rect;
        const wide = Math.round(width(rect));
        const high = Math.round(height(rect));
        const entry = count.get(`${wide} ${high}`) ?? { wide, high, count: 0 };
        entry.count += 1;
        count.set(`${wide} ${high}`, entry);
      }
      return [...count.values()].sort((a, b) => b.count - a.count);
    }
    if (key === 'free') {
      return things.filter((t) => !isPart(t) && t.kind !== 'text' && t.kind !== 'layer' && t.kind !== 'badge' && !t.disabled && !t.hidden && !t.inert).filter((t) => {
        const r = t.rect;
        const c = middle(r);
        const points: [number, number][] = [
          [c.x, c.y], [r.left + 1, c.y], [r.right - 1, c.y], [c.x, r.top + 1], [c.x, r.bottom - 1],
          [r.left + 1, r.top + 1], [r.right - 1, r.bottom - 1], [r.right - 1, r.top + 1], [r.left + 1, r.bottom - 1],
        ];
        return points.every(([x, y]) => hit(x, y).thing?.name === t.name);
      }).map((t) => t.name);
    }
    if (key === 'moved') {
      const sizeChanges = is('makes room with space round the words');
      const apart = is('moves things apart when they are too close') && reported.size > 0;
      const atEdge = is('moves the words away from an edge') && things.some((t) => t.edge);
      return [
        ...(sizeChanges ? ['line height', 'column width', 'text beside'] : []),
        ...(apart ? ['things apart'] : []),
        ...(atEdge ? ['words'] : []),
      ];
    }
    if (key === 'newScroll') {
      if (!is('lets the area give something to scroll')) return [];
      const list = things.filter(isPart).flatMap((t) => {
        const area = areas().find((a) => a.owner === t.name)!.rect;
        const bounds = t.in === 'box' ? boxRect(page) : PAGE;
        const past = area.left < bounds.left || area.right > bounds.right || area.top < bounds.top || area.bottom > bounds.bottom;
        return past ? [t.in === 'box' ? 'box' : 'page'] : [];
      });
      return [...new Set(list)];
    }
    if (key === 'reports') return reports.map((r) => ({ ...r }));
    if (key === 'warned') return warned;
    if (key === 'selected') return selected;
    if (key === 'placed') return placedNow();
    return undefined;
  };

  const find = (name: unknown) => page.things.find((t) => t.name === name)!;

  for (const step of vector.steps) {
    switch (step.do) {
      case 'render': {
        const many = step.many as { count: number; apart: number } | undefined;
        const things = many ? manyPage(many.count, many.apart) : (step.things as Thing[]).map((t) => ({ ...t }));
        page = {
          things, box: (step.box as Page['box']) ?? null, rows: (step.rows as string) ?? 'list item',
          pointer: (step.pointer as string) ?? 'mouse', otherPointer: step.otherPointer as string | undefined, script: step.script !== 'not run', large: false, scrolledHead: false,
          scale: (step.scale as number) ?? 1, pointerIn: false, focusIn: false,
        };
        firstSizes = new Map(things.map((t) => [t.name, t.size]));
        for (const t of things) firstInside.set(t.name, t.inside);
        for (const t of things) if (t.broken) firstBroken.add(t.name);
        seen = copy(page);
        tell();
        break;
      }
      case 'probe': probed = step.at as string[]; break;
      case 'press': doPress(step.at as string, step.with as string | undefined, step.by as string | undefined); break;
      case 'measure': measured = step.of as string[]; break;
      case 'measureAll': break;
      case 'read': readings.push(Object.fromEntries((step.of as string[]).map((key) => [key, observe(key)]))); break;
      case 'change': {
        Object.assign(find(step.name), step.attributes as Record<string, unknown>);
        update(false);
        tell();
        break;
      }
      case 'tabThrough': {
        tabOrder = page.things.filter((t) => !t.hidden && !t.disabled && (t.kind === 'link' || t.kind === 'button'))
          .flatMap((t) => (is('adds a stop of its own to the Tab order') && isPart(t) ? [`round ${t.name}`, t.name] : [t.name]));
        break;
      }
      case 'tabTo': page.focusIn = true; focusMark = is('draws the focus mark round the area') ? 'area' : 'words'; break;
      case 'pointTo': if (holds(ROW, ...point(step.at as string))) page.pointerIn = true; break;
      case 'holdMove': {
        // The movement has not ended, so no look at the page has seen where the thing now stands.
        for (const [name, to] of Object.entries(step.moved as Record<string, Partial<Thing>>)) Object.assign(find(name), to);
        break;
      }
      case 'run': {
        page.script = true;
        update(false);
        tell();
        break;
      }
      case 'disable': find(step.name).disabled = true; update(is('does not follow a neighbour that is disabled')); tell(); break;
      case 'enable': find(step.name).disabled = false; update(is('does not follow a neighbour that is enabled')); tell(); break;
      case 'set': {
        const property = step.property as 'size' | 'row';
        const to = step.to as string | number | null;
        const ignored = is(`takes no ${property} that a script sets` as Sample)
          || (property === 'row' && to === '' && is('takes an empty row that a script sets for no row'));
        if (!ignored) (find(step.name) as Record<string, unknown>)[property] = to;
        update(false);
        tell();
        break;
      }
      case 'hide': find(step.name).hidden = true; update(false); tell(); break;
      case 'show': find(step.name).hidden = false; update(is('does not follow a neighbour that is shown')); tell(); break;
      case 'makeInert': find(step.name).inert = true; update(false); tell(); break;
      case 'add': page.things.push({ ...(step.thing as Thing) }); update(is('does not follow a neighbour that is added')); tell(); break;
      case 'takeAway': {
        page.things = page.things.filter((t) => t.name !== step.name);
        update(is('does not follow a neighbour that is taken away'));
        tell();
        break;
      }
      case 'reword': find(step.name).words = step.words as string; update(is('does not follow new words')); tell(); break;
      case 'resizeWindow':
      case 'changeTypeface':
      case 'scrollBox':
      case 'move': {
        for (const [name, to] of Object.entries(step.moved as Record<string, Partial<Thing>>)) {
          const thing = find(name);
          delete thing.after;
          delete thing.apart;
          if (step.do !== 'changeTypeface') delete thing.under;
          Object.assign(thing, to);
        }
        if (step.do === 'changeTypeface') page.large = true;
        update(
          (step.do === 'resizeWindow' && is('does not follow the size of the window'))
          || (step.do === 'changeTypeface' && is('does not follow the typeface'))
          || (step.do === 'scrollBox' && is('does not follow a box that is scrolled'))
          || (step.do === 'move' && is('does not follow after a movement')),
        );
        tell();
        break;
      }
      case 'spaceLines': {
        for (const thing of page.things) if (thing.under) thing.apart = step.apart as number;
        update(false);
        tell();
        break;
      }
      case 'scrollUnderHead': page.scrolledHead = true; break;
      case 'giveLink': find(step.name).inside = undefined; update(false); tell(); break;
      case 'addSecondLink': find(step.name).inside = 'two'; update(false); tell(); break;
      case 'drag': {
        const from = hit(...point(step.from as string)).thing;
        selected = from || is('keeps the text from being selected') ? '' : 'Sold in May';
        if (from && is('follows the link when text is dragged over')) { followed.push(from.name); clicks.push(from.name); }
        if (!from && is('follows the link when text is dragged over')) {
          const owner = page.things.find(isPart);
          if (owner) followed.push(owner.name);
        }
        break;
      }
      default: throw new Error(`unknown step ${step.do}`);
    }
  }

  for (const key of vector.observeVia) out[key] = key === 'readings' ? readings : observe(key);
  return out;
}
