/**
 * A logic model of the layout roles. It draws nothing: it works out, from the steps of a case, what a driver would read
 * from an implementation that keeps the rules, or from one with a single fault. Every case takes the one path below,
 * and every fault is at work in every case.
 */
import type { ConformanceVector } from '../schema.js';

const settingsNamed = [
  'gap', 'justify', 'align', 'min-cell', 'equal-height', 'threshold', 'limit', 'side', 'side-width',
] as const;
type Setting = (typeof settingsNamed)[number];

/** What a faulty sample takes in place of the default, where a setting is missing or has an unknown word. */
const wrong: Record<Setting, string> = {
  gap: 'none', justify: 'end', align: 'start', 'min-cell': 'xl', 'equal-height': 'false', threshold: 'xl', limit: '5',
  side: 'end', 'side-width': 'xl',
};
const roleNames = ['stack', 'cluster', 'grid', 'switcher', 'sidebar'] as const;

export const samples = [
  // LA-1 and LA-3
  'arranges an unknown role as a stack', 'arranges by the settings without a role', 'arranges what is inside a child',
  'ignores a role on an element inside',
  ...settingsNamed.map((name) => `takes another step where ${name} is missing`),
  ...settingsNamed.map((name) => `takes another step where ${name} is not known`),
  // LA-2 and LA-4
  'ignores the gap', 'draws none as a small gap', 'makes one step of the gap smaller than the one before',
  'gives the same gap another size in a stack', 'lays the gap between lines only', 'keeps a gap at none',
  'leaves a hole for a hidden child', 'keeps the place of a removed child', 'shows a hidden child',
  'keeps the margins that the browser gives', 'drops the margins of the page', 'spreads the children over a higher room',
  // LA-5
  'reads the children out backwards', 'loses the list', 'loses the marks of the list', 'tells every child as a group', 'takes the names of the children',
  'shows a closed dialog or popover with a role', 'puts an open dialog or popover in the flow of the page',
  'shows a closed dialog among the children', 'leaves a hole for a closed dialog or popover',
  ...roleNames.flatMap((role) => [
    `shows a hidden host with ${role}`, `shows a closed dialog with ${role}`, `shows a closed popover with ${role}`,
  ]),
  // LA-6 and LA-8
  'takes the window for the room', 'cuts off a child that is too wide', 'lets the widest child widen the others', 'stops narrowing at 400 pixels',
  'keeps a cell wider than the room', 'arranges only with a script', 'arranges only a cluster without a script',
  // LA-7
  'keeps its own value over the page', 'drops all its values where the page sets one', 'ignores the width of a child',
  'yields only to a page rule with more weight',
  // LA-9: stack and cluster
  'does not widen the children of a stack', 'widens a picture in a stack', 'widens the children of a cluster',
  'does not go on to the next line', 'ignores justify', 'ignores align', 'aligns every line to the start',
  // grid
  'ignores min-cell', 'fits one cell fewer than fit', 'fits one cell more than fit', 'widens the cells of the last row',
  'leaves room beside a few cells', 'ignores equal-height', 'leaves the cells at their own height', 'takes a larger min-cell for a smaller one',
  // switcher
  'puts some of the children below near the threshold', 'makes the widths of a switcher their own', 'ignores threshold', 'ignores the limit',
  'lets one child more than the limit stand beside', 'counts hidden children', 'counts a hidden child that is not the last', 'counts a child that was taken away', 'takes a larger threshold for a smaller one',
  // sidebar
  'ignores the side', 'ignores side-width', 'gives the fixed part a share of the room', 'takes a larger side width for a smaller one',
  'lets the other part shrink below half', 'stacks before the other part is at half', 'leaves the rest of the room empty',
  'keeps a lone child at the width of the side', 'stacks the two at their own widths',
  'ignores the direction',
  // Added later
  'takes the first and the last child in the page for the two of a sidebar',
  'gives every step of the gap the size of md in a grid', 'gives every step of the gap the size of md in a switcher',
  'gives every step of the gap the size of md in a sidebar',
  'leaves a gap above where a closed dialog or popover comes first',
  'shows a closed dialog or popover among the children of a grid', 'loses the marks of a list in a grid',
  'switches only above the threshold', 'keeps the limit only with a script', 'keeps a limit of three without a script',
  'reads a limit by the number it starts with',
] as const;
/**
 * A wrong part for one test, without a line of its own: where sizes are fixed, its results are those of a part that
 * switches only above the threshold.
 */
export const tooEarly = 'stands beside one pixel before the threshold';
export type Sample = (typeof samples)[number] | typeof tooEarly;

type Settings = Record<string, string | null>;
type Kind = 'box' | 'paragraph' | 'button' | 'picture' | 'item' | 'dialog' | 'popover';
type Child = {
  id: string; kind: Kind; width: number; height: number; hidden?: boolean; gone?: boolean;
  holds?: { settings: Settings; children: Child[] };
};
type Room = {
  name: string; width: number; height?: number; hidden?: boolean; element?: 'list' | 'dialog' | 'popover'; settings: Settings;
  children: Child[];
};
type PageStyle = { value: string; of?: string; child?: string; amount: number };
type State = {
  window: number; rtl: boolean; script: boolean; rooms: Room[]; page: PageStyle[]; opened: boolean;
  kept: { of: string; value: number | number[] } | null; swept: { from: number; to: number } | null;
};
type Step = {
  do: string; window?: number; direction?: string; script?: string; rooms?: Room[]; room?: string; width?: number;
  settings?: Settings; child?: string; value?: string; of?: string | string[]; amount?: number; from?: number; to?: number;
};
/** `x` is the distance from the left of the element, as drawn. */
type Box = { id: string; kind: Kind; x: number; y: number; w: number; h: number; given: Child; cut?: boolean };
type Drawn = { width: number; height: number; boxes: Box[]; inside: Box[]; flow: boolean; hidden?: boolean };

/** The sizes of a theme's steps. Each may be a number or depend on the width of the room (LA-2). */
type Size = number | ((roomWidth: number) => number);
type Theme = Record<'gaps' | 'thresholds' | 'sides' | 'cells', Record<string, Size>>;
const usual: Theme = {
  gaps: { none: 0, xs: 4, sm: 8, md: 16, lg: 24, xl: 32 },
  cells: { xs: 100, sm: 160, md: 220, lg: 300, xl: 380 },
  thresholds: { xs: 200, sm: 320, md: 480, lg: 640, xl: 900 },
  sides: { xs: 80, sm: 140, md: 220, lg: 300, xl: 420 },
};
/** Themes that the contract allows too: every case passes with them as well. */
export const otherThemes: Record<string, Theme> = {
  'steps that grow by 1 px': {
    gaps: { none: 0, xs: 4, sm: 8, md: 16, lg: 24, xl: 25 }, cells: { xs: 220, sm: 221, md: 222, lg: 223, xl: 224 },
    thresholds: { xs: 480, sm: 481, md: 482, lg: 483, xl: 484 }, sides: { xs: 220, sm: 221, md: 222, lg: 223, xl: 224 },
  },
  'minimum cells that grow with the room up to a limit': {
    ...usual,
    cells: Object.fromEntries(['xs', 'sm', 'md', 'lg', 'xl'].map((step, i) => [
      step, (width: number) => Math.min(140 + i * 40, 70 + i * 8 + width / 5),
    ])),
  },
  'sides that are a share of the room with an upper limit': {
    ...usual,
    sides: {
      xs: (width) => Math.min(100, 60 + width * 0.02), sm: (width) => Math.min(160, 60 + width * 0.05),
      md: (width) => Math.min(240, 60 + width * 0.1), lg: (width) => Math.min(320, 60 + width * 0.15),
      xl: (width) => Math.min(420, 60 + width * 0.2),
    },
  },
  'gaps that grow by 1 px from 1 px': { ...usual, gaps: { none: 0, xs: 1, sm: 2, md: 3, lg: 4, xl: 5 } },
  'a large sm gap': { ...usual, gaps: { none: 0, xs: 4, sm: 33, md: 34, lg: 36, xl: 38 } },
  // A size may depend on the room (LA-2): the switcher then stands beside, below and beside again as the room grows.
  'thresholds that are higher in a wider room': {
    ...usual, thresholds: Object.fromEntries(['xs', 'sm', 'md', 'lg', 'xl'].map((step, i) => [
      step, (width: number) => (width < 400 ? 300 : 500) + i * 20,
    ])),
  },
  'an md gap that is smaller in a wider room': {
    ...usual, gaps: { none: 0, xs: 4, sm: 8, md: (width) => (width < 490 ? 32 : 16), lg: 36, xl: 38 },
  },
  'minimum cells that are larger in a narrow room': {
    ...usual, cells: Object.fromEntries(['xs', 'sm', 'md', 'lg', 'xl'].map((step, i) => [
      step, (width: number) => (width < 350 ? 200 : 140) + i * 2,
    ])),
  },
  // The xs step fits at 300 px and at no width again before 500 px.
  'thresholds that jump one pixel above a width where they fit': {
    ...usual, thresholds: Object.fromEntries(['xs', 'sm', 'md', 'lg', 'xl'].map((step, i) => [
      step, (width: number) => (width < 301 ? 300 : 500) + i * 20,
    ])),
  },
};
let theme = usual;
const sizeOf = (list: keyof Theme, step: string, width: number) => {
  const size = theme[list][step]!;
  return typeof size === 'function' ? size(width) : size;
};
const allowed: Record<Setting, string[]> = {
  gap: Object.keys(usual.gaps), justify: ['start', 'center', 'end', 'space-between'], align: ['start', 'center', 'end', 'baseline'],
  'min-cell': Object.keys(usual.cells), 'equal-height': ['true', 'false'], threshold: Object.keys(usual.thresholds),
  limit: ['2', '3', '4', '5'], side: ['start', 'end'], 'side-width': Object.keys(usual.sides),
};
const fallback: Record<Setting, string> = {
  gap: 'md', justify: 'start', align: 'center', 'min-cell': 'md', 'equal-height': 'true', threshold: 'md', limit: '3',
  side: 'start', 'side-width': 'md',
};
const known: readonly string[] = roleNames;

const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
const near = (a: number, b: number) => Math.abs(a - b) <= 1;
const baseline = (box: Box) => (box.kind === 'button' ? box.h / 2 + 5 : box.kind === 'box' || box.kind === 'picture' ? box.h : 15);

function settingOf(settings: Settings, name: Setting, sample?: Sample): string {
  const raw = settings[name];
  if (raw === undefined || raw === null) return sample === `takes another step where ${name} is missing` ? wrong[name] : fallback[name];
  if (name === 'limit' && sample === 'reads a limit by the number it starts with') {
    const number = String(Number.parseInt(raw, 10));
    if (allowed[name].includes(number)) return number;
  }
  if (!allowed[name].includes(raw)) return sample === `takes another step where ${name} is not known` ? wrong[name] : fallback[name];
  return raw;
}

/** The element as the browser draws it without any of the attributes: blocks below each other. */
function plain(children: Child[], width: number): Box[] {
  let y = 0;
  return children.filter((c) => !c.gone && !c.hidden && c.kind !== 'dialog' && c.kind !== 'popover').map((c) => {
    const margin = c.kind === 'paragraph' ? 16 : 0;
    const w = c.kind === 'box' || c.kind === 'paragraph' ? width : c.width;
    const box = { id: c.id, kind: c.kind, x: 0, y: y + margin, w, h: c.height, given: c };
    y += margin + c.height + margin;
    return box;
  });
}

const counts = (c: Child, sample?: Sample, grid = false) => {
  if (c.gone) return sample === 'keeps the place of a removed child';
  if (c.hidden) return sample === 'leaves a hole for a hidden child' || sample === 'shows a hidden child';
  if (c.kind === 'dialog' || c.kind === 'popover') {
    return sample === 'shows a closed dialog among the children' || sample === 'leaves a hole for a closed dialog or popover'
      || (grid && sample === 'shows a closed dialog or popover among the children of a grid');
  }
  return true;
};

function draw(state: State, room: Room, roomWidth: number, sample?: Sample, children = room.children, settings = room.settings): Drawn {
  const closed = (room.element === 'dialog' || room.element === 'popover') && !state.opened;
  const showsClosed = sample === 'shows a closed dialog or popover with a role'
    || sample === `shows a closed ${room.element} with ${settings.arrange}`;
  const showsHidden = sample === `shows a hidden host with ${settings.arrange}`;
  if ((closed && !showsClosed) || (room.hidden && !showsHidden)) {
    return { width: roomWidth, height: 0, boxes: [], inside: [], flow: false, hidden: true };
  }
  let name = settings.arrange ?? null;
  if (name === null && sample === 'arranges by the settings without a role' && Object.keys(settings).length) name = 'cluster';
  if (name !== null && !known.includes(name) && sample === 'arranges an unknown role as a stack') name = 'stack';
  const off = !state.script
    && (sample === 'arranges only with a script' || (sample === 'arranges only a cluster without a script' && name !== 'cluster'));
  const flow = state.opened && sample === 'puts an open dialog or popover in the flow of the page';
  const height = room.height;
  if (name === null || !known.includes(name) || off) {
    const boxes = plain(children, roomWidth);
    return { width: roomWidth, height: height ?? Math.max(0, ...boxes.map((b) => b.y + b.h)), boxes, inside: [], flow };
  }

  const pageDistance = state.page.filter((p) => p.value === 'distance').at(-1);
  const pageChildren = state.page.filter((p) => p.value !== 'distance');
  const ignored = (p: PageStyle) => sample === 'keeps its own value over the page'
    || (sample === 'yields only to a page rule with more weight' && p.of === 'every element');
  const dropped = sample === 'drops all its values where the page sets one' && state.page.length > 0;
  const setting = (key: Setting) => (dropped ? fallback[key] : settingOf(settings, key, sample));

  let step = dropped ? 'md' : settingOf(settings, 'gap', sample);
  if (sample === 'ignores the gap') step = 'md';
  const ofMd = step !== 'none' && (sample === `gives every step of the gap the size of md in a ${name}`);
  if (ofMd) step = 'md';
  let width = sample === 'takes the window for the room' ? state.window : roomWidth;
  if (sample === 'stops narrowing at 400 pixels') width = Math.max(width, 400);
  let gap = sizeOf('gaps', step, width);
  if (sample === 'draws none as a small gap' && step === 'none') gap = 4;
  if (sample === 'keeps a gap at none' && step === 'none') gap = 16;
  if (sample === 'makes one step of the gap smaller than the one before' && step === 'lg') gap = 12;
  if (sample === 'gives the same gap another size in a stack' && name === 'stack' && step !== 'none') gap += 6;
  if (pageDistance && !ignored(pageDistance)) gap = pageDistance.amount;
  const along = sample === 'lays the gap between lines only' && gap ? 0 : gap;

  const list = children.filter((c) => counts(c, sample, name === 'grid'));
  const seenCount = list.length;
  const pageOf = (c: Child, value: string) => pageChildren.filter((p) => p.child === c.id && p.value === value).at(-1);
  const pageWidth = (c: Child) => {
    const p = pageOf(c, 'child-width');
    return p && !ignored(p) && sample !== 'ignores the width of a child' ? p.amount : null;
  };
  const margin = (c: Child) => {
    const p = pageOf(c, 'child-margin');
    let m = p && !ignored(p) && sample !== 'drops the margins of the page' ? p.amount : 0;
    if (c.kind === 'paragraph' && sample === 'keeps the margins that the browser gives') m += 16;
    return m;
  };
  const edge = (c: Child) => (c.kind === 'paragraph' && sample === 'keeps the margins that the browser gives' ? 16 : 0);
  const make = (c: Child, x: number, y: number, w: number, h = c.height): Box => ({ id: c.id, kind: c.kind, x, y, w: pageWidth(c) ?? w, h, given: c });
  const need = (c: Child) => c.width;
  const widest = Math.max(0, ...list.map(need));
  const boxes: Box[] = [];
  let bottom = 0;

  const column = (widthOf: (c: Child) => number) => {
    let y = 0;
    list.forEach((c, i) => {
      y += margin(c) + (i ? gap : 0);
      boxes.push(make(c, 0, y, widthOf(c)));
      y += c.height + edge(c);
    });
    bottom = y;
  };
  const filled = (c: Child) => {
    if (sample === 'lets the widest child widen the others') return Math.max(width, widest);
    return Math.max(width, need(c));
  };

  if (name === 'stack') {
    column((c) => {
      if (c.kind === 'picture') return sample === 'widens a picture in a stack' ? width : c.width;
      return sample === 'does not widen the children of a stack' ? c.width : filled(c);
    });
    if (sample === 'spreads the children over a higher room' && height !== undefined && list.length > 1) {
      boxes.forEach((b, i) => { b.y += (i * (height - bottom)) / (boxes.length - 1); });
      bottom = height;
    }
  } else if (name === 'cluster') {
    const justify = sample === 'ignores justify' ? 'start' : setting('justify');
    let align = sample === 'ignores align' ? 'center' : setting('align');
    if (sample === 'aligns every line to the start') align = 'start';
    const lines: Child[][] = [];
    let used = 0;
    list.forEach((c) => {
      const w = need(c) + margin(c);
      if (!lines.length || (used + gap + w > width && sample !== 'does not go on to the next line')) {
        lines.push([c]);
        used = w;
      } else {
        lines.at(-1)!.push(c);
        used += gap + w;
      }
    });
    let y = 0;
    lines.forEach((one, at) => {
      if (at) y += gap;
      const h = Math.max(...one.map((c) => c.height));
      const taken = sum(one.map((c) => need(c) + margin(c))) + along * (one.length - 1);
      const free = sample === 'widens the children of a cluster' ? 0 : Math.max(0, width - taken);
      const between = justify === 'space-between' && one.length > 1;
      let x = justify === 'center' ? free / 2 : justify === 'end' ? free : 0;
      if (sample === 'widens the children of a cluster') x = 0;
      const base = Math.max(...one.map((c) => baseline(make(c, 0, 0, 0))));
      one.forEach((c, i) => {
        const w = sample === 'widens the children of a cluster' ? (width - along * (one.length - 1)) / one.length : need(c);
        const probe = make(c, 0, 0, w);
        const dy = align === 'start' ? 0 : align === 'end' ? h - c.height : align === 'center' ? (h - c.height) / 2 : base - baseline(probe);
        x += margin(c) + (i ? along + (between ? free / (one.length - 1) : 0) : 0);
        boxes.push(make(c, x, y + dy, w));
        x += w;
      });
      y += h;
    });
    bottom = Math.max(0, ...boxes.map((b) => b.y + b.h));
    if (sample === 'spreads the children over a higher room' && height !== undefined) {
      boxes.forEach((b) => { b.y += (height - bottom) / 2; });
    }
  } else if (name === 'grid') {
    let cellStep = sample === 'ignores min-cell' ? 'md' : setting('min-cell');
    if (sample === 'takes a larger min-cell for a smaller one') cellStep = ({ md: 'lg', lg: 'md' } as Record<string, string>)[cellStep] ?? cellStep;
    const least = sizeOf('cells', cellStep, width);
    let n = Math.max(1, Math.floor((width + gap) / (least + gap)));
    if (sample === 'fits one cell fewer than fit') n = Math.max(1, n - 1);
    if (sample === 'fits one cell more than fit' && width >= least) n += 1;
    if (seenCount < n && sample !== 'leaves room beside a few cells') n = Math.max(1, seenCount);
    let cell = (width - along * (n - 1)) / n;
    if (sample === 'keeps a cell wider than the room') cell = Math.max(cell, least);
    const equal = sample !== 'leaves the cells at their own height' && (sample === 'ignores equal-height' || setting('equal-height') === 'true');
    let y = 0;
    for (let from = 0; from < seenCount; from += n) {
      const row = list.slice(from, from + n);
      if (from) y += gap;
      const h = Math.max(...row.map((c) => c.height));
      const stretched = sample === 'widens the cells of the last row' && row.length < n;
      const w = stretched ? (width - along * (row.length - 1)) / row.length : cell;
      let x = 0;
      row.forEach((c, i) => {
        x += margin(c) + (i ? along : 0);
        const wide = sample === 'lets the widest child widen the others' ? Math.max(w, widest) : Math.max(w, Math.min(need(c), width));
        boxes.push(make(c, x, y + edge(c), c.width > width ? need(c) : wide, equal ? h : c.height));
        // Overflow belongs to the child; it does not move the following grid track.
        x += w;
      });
      y += h + Math.max(0, ...row.map(edge)) * 2;
    }
    bottom = y;
    if (sample === 'spreads the children over a higher room' && height !== undefined) {
      boxes.forEach((b) => { b.y += (height - bottom) / 2; });
    }
  } else if (name === 'switcher') {
    let at = sample === 'ignores threshold' ? 'md' : setting('threshold');
    if (sample === 'takes a larger threshold for a smaller one') at = ({ md: 'lg', lg: 'md' } as Record<string, string>)[at] ?? at;
    let limit = sample === 'ignores the limit' ? 99 : Number(setting('limit'));
    if (sample === 'lets one child more than the limit stand beside') limit += 1;
    const stillCounted = (c: Child, i: number) => (c.gone ? sample === 'counts a child that was taken away'
      : !!c.hidden && (sample === 'counts hidden children' || (sample === 'counts a hidden child that is not the last' && i < children.length - 1)));
    const hiddenToo = children.filter(stillCounted).length;
    if (!state.script && sample === 'keeps the limit only with a script') limit = 99;
    if (!state.script && sample === 'keeps a limit of three without a script') limit = 3;
    const from = sizeOf('thresholds', at, width);
    const least = sample === tooEarly ? from - 1 : from;
    const beside = (sample === 'switches only above the threshold' ? width > from : width >= least) && seenCount + hiddenToo <= limit;
    const some = sample === 'puts some of the children below near the threshold' && width >= from - 20
      && width < from && seenCount <= limit && seenCount > 1;
    if (beside) {
      const h = Math.max(0, ...list.map((c) => c.height));
      const equal = (width - along * (seenCount - 1)) / seenCount;
      let x = 0;
      list.forEach((c, i) => {
        const w = sample === 'makes the widths of a switcher their own' ? c.width : equal;
        x += margin(c) + (i ? along : 0);
        boxes.push(make(c, x, edge(c), w, h));
        x += w;
      });
      bottom = h + Math.max(0, ...list.map(edge)) * 2;
    } else if (some) {
      const first = list.slice(0, -1);
      const w = (width - along * (first.length - 1)) / first.length;
      first.forEach((c, i) => boxes.push(make(c, i * (w + along), 0, w)));
      const last = list.at(-1)!;
      const y = Math.max(...first.map((c) => c.height)) + gap;
      boxes.push(make(last, 0, y, width));
      bottom = y + last.height;
    } else column(filled);
  } else {
    let side = sample === 'ignores the side' ? 'start' : setting('side');
    let sideStep = sample === 'ignores side-width' ? 'md' : setting('side-width');
    if (sample === 'takes a larger side width for a smaller one') sideStep = ({ md: 'lg', lg: 'md' } as Record<string, string>)[sideStep] ?? sideStep;
    let fixed = sizeOf('sides', sideStep, width);
    if (sample === 'gives the fixed part a share of the room') fixed = Math.min(fixed, width * 0.1 + fixed * 0.5);
    const share = sample === 'lets the other part shrink below half' ? 0.4 : sample === 'stacks before the other part is at half' ? 0.6 : 0.5;
    if (seenCount === 1) {
      column((c) => (sample === 'keeps a lone child at the width of the side' ? fixed : filled(c)));
    } else if (seenCount === 2 && width - fixed - gap >= width * share) {
      const h = Math.max(...list.map((c) => c.height));
      let x = 0;
      const inPage = children.filter((c) => !c.gone);
      const marked = side === 'start' ? inPage[0] : inPage.at(-1);
      const byPlace = sample === 'takes the first and the last child in the page for the two of a sidebar';
      list.forEach((c, i) => {
        let isFixed = (side === 'start') === (i === 0);
        if (byPlace) isFixed = c === marked;
        let w = isFixed ? fixed : width - fixed - along;
        if (byPlace && !list.includes(marked!)) w = (width - along) / 2;
        if (!isFixed && sample === 'leaves the rest of the room empty') w = width / 2;
        x += margin(c) + (i ? along : 0);
        boxes.push(make(c, x, edge(c), w, h));
        x += w;
      });
      bottom = h + Math.max(...list.map(edge)) * 2;
    } else column((c) => (sample === 'stacks the two at their own widths' ? c.width : filled(c)));
  }

  const closedFirst = children[0]?.kind === 'dialog' || children[0]?.kind === 'popover';
  if (closedFirst && sample === 'leaves a gap above where a closed dialog or popover comes first') {
    boxes.forEach((b) => { b.y += gap; });
    bottom += gap;
  }

  // A hidden, closed or removed child that only holds its place is not seen.
  const closedOne = (b: Box) => (b.kind === 'dialog' || b.kind === 'popover') && sample === 'leaves a hole for a closed dialog or popover';
  let seen = boxes.filter((b) => !b.given.gone && !closedOne(b) && (!b.given.hidden || sample === 'shows a hidden child'));
  if (sample === 'cuts off a child that is too wide') seen = seen.map((b) => (b.given.width > roomWidth ? { ...b, cut: true } : b));
  if (state.rtl && sample !== 'ignores the direction') seen = seen.map((b) => ({ ...b, x: roomWidth - b.x - b.w }));

  const inside: Box[] = [];
  for (const box of seen) {
    const holds = box.given.holds;
    if (!holds) continue;
    let inner = holds.settings;
    if (!inner.arrange && sample === 'arranges what is inside a child') inner = settings;
    if (inner.arrange && sample === 'ignores a role on an element inside') inner = {};
    inside.push(...draw(state, { ...room, element: undefined, height: undefined }, box.w, sample, holds.children, inner).boxes);
  }
  return { width: roomWidth, height: height ?? bottom, boxes: seen, inside, flow };
}

/** Boxes with `x` from the start edge, whatever the direction. */
const fromStart = (state: State, drawn: Drawn, boxes = drawn.boxes) => (state.rtl
  ? boxes.map((b) => ({ ...b, x: drawn.width - b.x - b.w }))
  : boxes);

function linesOf(boxes: Box[]): Box[][] {
  const lines: Box[][] = [];
  for (const box of [...boxes].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const line = lines.find((one) => one.some((other) => box.y < other.y + other.h - 1 && other.y < box.y + box.h - 1));
    if (line) line.push(box);
    else lines.push([box]);
  }
  return lines.map((line) => line.sort((a, b) => a.x - b.x));
}

function distances(boxes: Box[]): number[] {
  const lines = linesOf(boxes);
  const within = lines.flatMap((line) => line.slice(1).map((box, i) => box.x - (line[i]!.x + line[i]!.w)));
  const between = lines.slice(1).map((line, i) => Math.min(...line.map((b) => b.y)) - Math.max(...lines[i]!.map((b) => b.y + b.h)));
  return [...within, ...between];
}

const idLines = (boxes: Box[]) => linesOf(boxes).map((line) => line.map((b) => b.id));
const evenness = (list: number[]) => {
  if (!list.length) return null;
  // No distance is less than half a pixel: a theme's smallest step may be 1 px.
  if (list.every((d) => Math.abs(d) < 0.5)) return 'none';
  return Math.max(...list) - Math.min(...list) <= 1 ? 'even' : 'uneven';
};
const form = (boxes: Box[]) => {
  const lines = linesOf(boxes);
  if (boxes.length > 1 && lines.length === 1) return 'beside';
  return lines.length === boxes.length ? 'below' : 'mixed';
};

function swept(state: State, room: Room, sample?: Sample) {
  const { from, to } = state.swept!;
  return Array.from({ length: to - from + 1 }, (_, i) => {
    const drawn = draw(state, room, from + i, sample);
    return { width: from + i, boxes: fromStart(state, drawn) };
  });
}

const fixedId = (state: State) => {
  const room = state.rooms[0]!;
  const list = room.children.filter((c) => !c.gone && !c.hidden);
  return list[settingOf(room.settings, 'side') === 'start' ? 0 : 1]?.id;
};

function sameShape(a: Box[], b: Box[]) {
  return a.length === b.length && a.every((one, i) => {
    const other = b[i]!;
    return near(one.x, other.x) && near(one.y, other.y) && near(one.w, other.w) && near(one.h, other.h);
  });
}

/**
 * The swept widths in the order in which `forms` reads them. A switcher's widths under the theme's
 * threshold for that width come first, then the others; where that size is the same at every width, this is the order
 * of the widths. Any other role: narrow to wide.
 */
function byThreshold(state: State, room: Room, sample?: Sample) {
  const all = swept(state, room, sample);
  if (room.settings.arrange !== 'switcher') return all;
  const under = (width: number) => width < sizeOf('thresholds', settingOf(room.settings, 'threshold'), width);
  return [...all.filter((at) => under(at.width)), ...all.filter((at) => !under(at.width))];
}

/** What is read in one room. */
function observeRoom(state: State, room: Room, key: string, sample?: Sample): unknown {
  // The theme's sizes for this room, by the settings as a right implementation reads them.
  const sideAt = (width: number) => sizeOf('sides', settingOf(room.settings, 'side-width'), width);
  const gapAt = (width: number) => sizeOf('gaps', settingOf(room.settings, 'gap'), width);
  const drawn = draw(state, room, room.width, sample);
  const boxes = fromStart(state, drawn);
  const lines = linesOf(boxes);
  const named = room.children.filter((c) => !c.gone);
  const ordered = named.filter((c) => boxes.some((b) => b.id === c.id));
  const where = (test: (b: Box) => boolean) => named.map((c) => boxes.find((b) => b.id === c.id)).filter((b): b is Box => !!b && test(b)).map((b) => b.id);
  switch (key) {
    case 'lines': return idLines(boxes);
    case 'linesInside': return idLines(fromStart(state, { ...drawn, width: drawn.boxes[0]?.w ?? 0 }, drawn.inside));
    case 'oneWidth': return boxes.every((b) => near(b.w, boxes[0]!.w));
    case 'fill': return where((b) => near(b.w, room.width));
    case 'ownWidth': return where((b) => near(b.w, b.given.width));
    case 'ownHeight': return where((b) => near(b.h, b.given.height));
    case 'sideAsStep': return where((b) => near(b.w, sideAt(room.width)));
    case 'besideFromThreshold': return swept(state, room, sample).every((at) => (form(at.boxes) === 'beside')
      === (at.width >= sizeOf('thresholds', settingOf(room.settings, 'threshold'), at.width)));
    case 'narrowest': return [...boxes].sort((a, b) => a.w - b.w)[0]?.id ?? null;
    case 'sameHeight': return lines.every((line) => line.every((b) => near(b.h, line[0]!.h)));
    case 'aligned': return lines.filter((line) => line.length > 1).map((line) => {
      const same = (of: (b: Box) => number) => line.every((b) => near(of(b), of(line[0]!)));
      return [
        ...(same((b) => b.y) ? ['tops'] : []), ...(same((b) => b.y + b.h / 2) ? ['middles'] : []),
        ...(same((b) => b.y + b.h) ? ['bottoms'] : []),
        ...(line.every((b) => b.kind !== 'box' && b.kind !== 'picture') && same((b) => b.y + baseline(b)) ? ['words'] : []),
      ];
    });
    case 'where': return lines.map((line) => {
      const before = line[0]!.x;
      const after = drawn.width - (line.at(-1)!.x + line.at(-1)!.w);
      if (near(before, 0) && near(after, 0)) return 'whole';
      if (near(before, 0)) return 'start';
      if (near(after, 0)) return 'end';
      return near(before, after) ? 'center' : 'elsewhere';
    });
    case 'gaps': return evenness(distances(boxes));
    case 'outer': {
      if (!boxes.length) return null;
      const top = Math.min(...boxes.map((b) => b.y));
      const below = drawn.height - Math.max(...boxes.map((b) => b.y + b.h));
      return { top: near(top, 0) ? 'none' : 'some', bottom: near(below, 0) ? 'none' : 'some' };
    }
    case 'extraBefore': {
      const ds = ordered.slice(1).map((c, i) => {
        const a = boxes.find((b) => b.id === ordered[i]!.id)!;
        const b = boxes.find((one) => one.id === c.id)!;
        return { id: c.id, d: b.y >= a.y + a.h - 1 ? b.y - (a.y + a.h) : b.x - (a.x + a.w) };
      });
      const least = Math.min(...ds.map((one) => one.d));
      return Object.fromEntries(ds.filter((one) => !near(one.d, least)).map((one) => [one.id, Math.round(one.d - least)]));
    }
    case 'pageDistance': {
      const page = state.page.filter((p) => p.value === 'distance').at(-1);
      const ds = distances(boxes);
      return page ? ds.length > 0 && ds.every((d) => near(d, page.amount)) : null;
    }
    case 'pageWidths': return where((b) => state.page.some((p) => p.value === 'child-width' && p.child === b.id && near(b.w, p.amount)));
    case 'notSeen': return named.filter((c) => !boxes.some((b) => b.id === c.id)).map((c) => c.id);
    case 'hostHidden': return drawn.hidden === true;
    case 'outside': return where((b) => b.given.width <= room.width && (b.x < -1 || b.x + b.w > room.width + 1));
    case 'cutOff': return where((b) => !!b.cut);
    case 'sideways': return drawn.boxes.some((b) => b.x < -1 || b.x + b.w > state.window + 1);
    case 'untouched': return sameShape(drawn.boxes, plain(room.children, room.width));
    case 'placedByBrowser': return !drawn.flow;
    case 'readOut': {
      const read = ordered.map((c) => c.id);
      return sample === 'reads the children out backwards' ? read.reverse() : read;
    }
    case 'toldAs': {
      const roleOf: Record<Kind, string> = { box: 'group', paragraph: 'paragraph', button: 'button', picture: 'image', item: 'listitem', dialog: 'dialog', popover: 'group' };
      return Object.fromEntries(ordered.map((c) => {
        const as = sample === 'tells every child as a group' ? 'group' : roleOf[c.kind];
        return [c.id, sample === 'takes the names of the children' ? as : `${as} ${c.id}`];
      }));
    }
    case 'list': return room.element === 'list' && sample !== 'loses the list';
    case 'marks': return sample === 'loses the marks of the list'
      || (sample === 'loses the marks of a list in a grid' && room.settings.arrange === 'grid') ? [] : ordered.filter((c) => c.kind === 'item').map((c) => c.id);
    case 'forms': return byThreshold(state, room, sample).map((at) => form(at.boxes)).filter((one, i, all) => one !== all[i - 1]);
    case 'atTheEdge': {
      const all = swept(state, room, sample);
      const at = all.findIndex((one) => form(one.boxes) === 'beside');
      if (at < 0) return null;
      let above: (typeof all)[number] | undefined = all[at + 1];
      if (room.settings.arrange === 'switcher') {
        const fits = (width: number) => width >= sizeOf('thresholds', settingOf(room.settings, 'threshold'), width);
        // A theme's size may grow past the room one pixel on: it then stacks there by right (LA-2).
        if (above && fits(all[at]!.width) && !fits(above.width)) above = all.slice(at + 1).find((one) => fits(one.width));
      }
      return [all[at - 1], all[at], above].map((one) => (one ? form(one.boxes) : null));
    }
    case 'oneWidthAlways': return swept(state, room, sample)
      .every((at) => form(at.boxes) === 'below' || at.boxes.every((b) => near(b.w, at.boxes[0]!.w)));
    case 'fitsAsMany':
    case 'neverNarrower': {
      const all = swept(state, room, sample);
      // The grading theme supplies the minimum for this room, independently of the grid's column count.
      // A minimum measured at the first two-column transition need not hold at any other width (LA-2).
      const leastAt = (width: number) => sizeOf('cells', settingOf(room.settings, 'min-cell'), width);
      if (key === 'neverNarrower') {
        return all.every((at) => at.boxes.every((b) => (at.width >= leastAt(at.width)
          ? b.w >= leastAt(at.width) - 1 : near(b.w, at.width))));
      }
      return all.every((at) => {
        const n = linesOf(at.boxes)[0]?.length ?? 0;
        const gap = Math.max(0, distances(at.boxes)[0] ?? 0);
        return n > 0 && (n >= at.boxes.length || at.width < (n + 1) * leastAt(at.width) + n * gap + 2);
      });
    }
    case 'halfAlways':
    case 'halfAtEdge': {
      const all = swept(state, room, sample).filter((at) => form(at.boxes) === 'beside');
      const other = (at: (typeof all)[number]) => at.boxes.find((b) => b.id !== fixedId(state))!.w;
      if (key === 'halfAlways') return all.every((at) => other(at) >= at.width / 2 - 1);
      const first = all[0];
      if (!first) return null;
      const left = (width: number) => width - sideAt(width) - gapAt(width);
      if (other(first) < first.width / 2 - 1) return 'less';
      // Too late where, 2 px narrower, the theme's sizes would still have left the other part half.
      const late = left(first.width - 2) >= (first.width - 2) / 2;
      return !late && Math.abs(other(first) - left(first.width)) <= 2 ? 'half' : 'more';
    }
    default: return undefined;
  }
}

/** The amount that `keep` notes, and that `larger` and `sameAsKept` compare with. */
function amount(state: State, of: string, sample?: Sample): number | number[] | null {
  const room = state.rooms[0]!;
  // How many children stand in the first line at each swept width: a larger step never has more (LA-2).
  if (of === 'first-lines') return swept(state, room, sample).map((one) => linesOf(one.boxes)[0]?.length ?? 0);
  const boxes = draw(state, room, room.width, sample).boxes;
  if (of === 'side-width') return boxes.find((b) => b.id === fixedId(state))?.w ?? null;
  const list = distances(boxes);
  return list.length ? list[0]! : null;
}

function observe(state: State, key: string, sample?: Sample): unknown {
  const [first, second] = state.rooms as [Room, Room | undefined];
  if (key === 'alike') {
    const widths = state.swept
      ? Array.from({ length: state.swept.to - state.swept.from + 1 }, (_, i) => state.swept!.from + i)
      : [first.width];
    return widths.every((w) => sameShape(draw(state, first, w, sample).boxes, draw(state, second!, state.swept ? w : second!.width, sample).boxes));
  }
  if (key === 'distancesAgree') {
    const each = [first, second!].map((room) => distances(draw(state, room, room.width, sample).boxes));
    return each.every((one) => one.length > 0) && evenness(each.flat()) !== 'uneven';
  }
  if (key === 'larger' || key === 'sameAsKept') {
    const now = state.kept ? amount(state, state.kept.of, sample) : null;
    if (now === null) return null;
    const before = state.kept!.value;
    if (Array.isArray(now) || Array.isArray(before)) {
      if (key !== 'larger' || !Array.isArray(now) || !Array.isArray(before)) return undefined;
      return now.every((n, i) => n <= before[i]!) && now.some((n, i) => n < before[i]!);
    }
    return key === 'larger' ? now >= before + 0.5 : near(now, before);
  }
  return second
    ? Object.fromEntries(state.rooms.map((room) => [room.name, observeRoom(state, room, key, sample)]))
    : observeRoom(state, first, key, sample);
}

export function runVector(vector: ConformanceVector, sample?: Sample, sizes: Theme = usual): Record<string, unknown> {
  theme = sizes;
  const state: State = { window: 0, rtl: false, script: true, rooms: [], page: [], opened: false, kept: null, swept: null };
  const readings: Record<string, unknown>[] = [];
  for (const step of vector.steps as ReadonlyArray<Step>) {
    const at = () => state.rooms.find((room) => room.name === (step.room ?? 'first'))!;
    if (step.do === 'render') {
      state.window = step.window!;
      state.rtl = step.direction === 'rtl';
      state.script = step.script !== 'off';
      state.rooms = structuredClone(step.rooms!);
    } else if (step.do === 'resize-room') at().width = step.width!;
    else if (step.do === 'change') at().settings = { ...at().settings, ...step.settings };
    else if (step.do === 'hide' || step.do === 'remove') {
      for (const room of state.rooms) {
        const child = room.children.find((c) => c.id === step.child);
        if (child) child[step.do === 'hide' ? 'hidden' : 'gone'] = true;
      }
    } else if (step.do === 'add') {
      for (const room of state.rooms) room.children.push(structuredClone(step.child as unknown as Child));
    } else if (step.do === 'open') state.opened = true;
    else if (step.do === 'page-style') state.page.push({ value: step.value!, of: step.of as string, child: step.child, amount: step.amount! });
    else if (step.do === 'sweep') state.swept = { from: step.from!, to: step.to! };
    else if (step.do === 'keep') {
      const value = amount(state, step.of as string, sample);
      state.kept = value === null ? null : { of: step.of as string, value };
    } else if (step.do === 'read') {
      readings.push(Object.fromEntries((step.of as string[]).map((key) => [key, observe(state, key, sample)])));
    } else throw new Error(`arrange model: a step it does not know: ${step.do}`);
  }
  return Object.fromEntries(vector.observeVia.map((key) => [key, key === 'readings' ? readings : observe(state, key, sample)]));
}

const isTwoRooms = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null
  && Object.keys(value).sort().join() === 'first,second';
/** Whether a room that the expected value has is not there in what was read. */
const lacksARoom = (got: unknown, expected: unknown) => isTwoRooms(expected)
  && (typeof got !== 'object' || got === null || !('first' in got) || !('second' in got));
/**
 * A key that comes out as nothing at all could not be read, also in one of the `readings` or in one of two rooms: the
 * case is incomplete, never passed.
 */
export const unread = (got: Record<string, unknown>, expected: Record<string, unknown> = {}): string[] => [
  ...Object.keys(got).filter((key) => got[key] === undefined || (isTwoRooms(got[key]) && Object.values(got[key]).includes(undefined))
    || (got[key] !== null && lacksARoom(got[key], expected[key]))),
  ...(Array.isArray(got['readings']) ? (got['readings'] as Record<string, unknown>[])
    .flatMap((one, i) => unread(one, (expected['readings'] as Record<string, unknown>[] | undefined)?.[i])) : []),
];
