/**
 * Behavioral conformance vectors for the press area (PA-1 to PA-9). Steps, points and keys:
 * `press-area-harness-contract.md`.
 */
import type { ConformanceStep, ConformanceVectorSuite } from './schema.js';

const contract = '@webeverything/press-area';

type Thing = Record<string, unknown> & { name: string };

/** A link in a press area, with those words. */
const link = (name: string, words: string, more: Record<string, unknown> = {}): Thing => ({ name, kind: 'link', words, ...more });
/** A button in a press area. */
const button = (name: string, words: string, more: Record<string, unknown> = {}): Thing => ({ name, kind: 'button', words, ...more });
/** A link of the page with no press area. */
const plain = (name: string, words: string, more: Record<string, unknown> = {}): Thing => link(name, words, { part: false, ...more });

const a = link('a', '14');
const b = link('b', '7');
const c = link('c', '3');
/** `a` with one digit, so that less than 24 is left beside `b` in every typeface. */
const slim = link('a', '1');

const render = (things: Thing[], page: Record<string, unknown> = {}): ConformanceStep => ({
  do: 'render', part: 'press-area', things, ...page,
});
const probe = (...at: string[]): ConformanceStep => ({ do: 'probe', at });
const press = (at: string, using?: 'control' | 'middle'): ConformanceStep => ({ do: 'press', at, ...(using ? { with: using } : {}) });
/** A press with one of the two pointing devices of a device that has a mouse and a touch screen. */
const pressBy = (by: 'mouse' | 'touch', at: string): ConformanceStep => ({ do: 'press', at, by });
const measure = (...of: string[]): ConformanceStep => ({ do: 'measure', of });
const measureAll: ConformanceStep = { do: 'measureAll' };
const read = (...of: string[]): ConformanceStep => ({ do: 'read', of });
const change = (name: string, attributes: Record<string, unknown>): ConformanceStep => ({ do: 'change', name, attributes });
const setProperty = (name: string, property: 'size' | 'row', to: string | number | null): ConformanceStep => (
  { do: 'set', name, property, to });
const enable = (name: string): ConformanceStep => ({ do: 'enable', name });
const tabThrough: ConformanceStep = { do: 'tabThrough' };
const tabTo = (name: string): ConformanceStep => ({ do: 'tabTo', name });
const run: ConformanceStep = { do: 'run' };
const disable = (name: string): ConformanceStep => ({ do: 'disable', name });
const hide = (name: string): ConformanceStep => ({ do: 'hide', name });
const show = (name: string): ConformanceStep => ({ do: 'show', name });
const makeInert = (name: string): ConformanceStep => ({ do: 'makeInert', name });
const add = (thing: Thing): ConformanceStep => ({ do: 'add', thing });
const takeAway = (name: string): ConformanceStep => ({ do: 'takeAway', name });
const reword = (name: string, words: string): ConformanceStep => ({ do: 'reword', name, words });
const resizeWindow = (moved: Record<string, unknown>): ConformanceStep => ({ do: 'resizeWindow', moved });
const changeTypeface = (moved: Record<string, unknown>): ConformanceStep => ({ do: 'changeTypeface', typeface: 'large', moved });
const scrollBox = (moved: Record<string, unknown>): ConformanceStep => ({ do: 'scrollBox', moved });
const move = (moved: Record<string, unknown>): ConformanceStep => ({ do: 'move', moved });
const spaceLines = (apart: number): ConformanceStep => ({ do: 'spaceLines', apart });
const scrollUnderHead: ConformanceStep = { do: 'scrollUnderHead' };
const giveLink = (name: string): ConformanceStep => ({ do: 'giveLink', name });
const addSecondLink = (name: string): ConformanceStep => ({ do: 'addSecondLink', name });
const drag = (from: string, to: string): ConformanceStep => ({ do: 'drag', from, to });

const part = (id: string, steps: ConformanceStep[], expect: Record<string, unknown>) => {
  const deep = Object.keys(expect).filter((k) => typeof expect[k] === 'object' && expect[k] !== null);
  return {
    id: `press-area/part/${id}`,
    contract,
    steps,
    expect: { ...expect, matchers: Object.fromEntries(deep.map((k) => [k, 'deep-equal' as const])) },
    observeVia: Object.keys(expect),
  };
};

const full = { wide: 44, high: 44 };
const sized = (side: number) => ({ wide: side, high: side });
const bare = { wide: 'words', high: 'words' };
const around = ['above a', 'below a', 'left of a', 'right of a'];
const pastAround = ['past above a', 'past below a', 'past left of a', 'past right of a'];
const all = (at: string[], name: string | null) => Object.fromEntries(at.map((p) => [p, name]));
const between = ['between a b, by a', 'between a b, by b'];
const split = { 'between a b, by a': 'a', 'between a b, by b': 'b' };
const noted = (as: 'warning' | 'note', ...names: string[]) => ({ as, names });

/** `b` after `a` on one line, `gap` between their words. */
const beside = (gap: number, thing: Thing = b): Thing => ({ ...thing, after: 'a', gap });
const under = (gap: number, thing: Thing = b): Thing => ({ ...thing, under: 'a', gap });
const ordinary = beside(10, plain('n', 'Open'));
const atN = ['before n from a', 'words n'];
const toN = { 'before n from a': 'a', 'words n': 'n' };
const overN = ['inside n from a'];

const sentence = { line: true };
/** `a` against the start edge of a box that cuts off, `b` close after it on the same line. */
const squeezed = (first: Thing, second: Thing): ConformanceStep => render(
  [{ ...first, edge: 'left', in: 'box' }, { ...second, after: first.name, gap: 6, in: 'box' }], { box: { kind: 'cut' } },
);
const atEdge = (edge: 'left' | 'right' | 'top' | 'bottom', box?: 'scroll' | 'cut', page: Record<string, unknown> = {}) => render(
  [{ ...a, edge, ...(box ? { in: 'box' } : {}) }], { ...(box ? { box: { kind: box } } : {}), ...page },
);
const inRow = (row: string, more: Thing[] = [], page: Record<string, unknown> = {}, first: Thing = a): ConformanceStep => render(
  [{ ...first, row, in: 'row' }, ...more], { rows: 'list item', pointer: 'touch', ...page },
);
const ends = ['row end', 'row corner', 'next row'];
const covered = { 'row end': 'a', 'row corner': 'a', 'next row': null };
const notCovered = { 'row end': null, 'row corner': null, 'next row': null };
const other: Thing = plain('n', 'Open', { in: 'row', after: 'a', gap: 120 });
const second = (more: Record<string, unknown> = {}): Thing => link('b', '7', { in: 'row', after: 'a', gap: 120, ...more });
const far = { ...b, after: 'a', gap: 200 };

/** A long link in a line of text whose words are broken over two lines. */
const broken = link('a', 'Sold this week', { line: true, broken: true });
const lineOne = 'words a, line 1';
const lineTwo = 'words a, line 2';

/** Many links in press areas, one under the other, the middles of their words `apart`. */
const many = (count: number, apart: number): ConformanceStep => ({ do: 'render', part: 'press-area', many: { count, apart } });

const pointTo = (at: string): ConformanceStep => ({ do: 'pointTo', at });
const holdMove = (moved: Record<string, unknown>): ConformanceStep => ({ do: 'holdMove', moved });

/** `a` in a list item, with no press area for the whole of it. */
const inItem: Thing = { ...a, in: 'row' };
/** `n` close after `a` in the same list item, there only while `when` holds. */
const late = (kind: string, words: string, when: 'hover' | 'focus'): Thing => (
  { name: 'n', kind, words, part: false, after: 'a', gap: 4, in: 'row', when });
const onN = 'inside n from a';
const shownState = (n: string) => ({ placed: { a: '14, in the middle', n } });
/** A press that gives way opens nothing and clicks no link; the next one, on the free part, follows once. */
const gaveWay = { followed: ['a'], linkClicks: ['a'], passedOn: [] };

const nothing = { followed: [], linkClicks: [] };

export const pressAreaSuite: ConformanceVectorSuite = {
  standard: 'press-area',
  contract,
  vectors: [
    // PA-1: the page's own link or button
    part('press-outside-the-words-follows-once', [render([a]), press('above a')], {
      followed: ['a'], clicks: ['a'], openedByScript: [],
    }),
    part('every-side-is-the-link-itself', [render([a]), probe(...around)], {
      opens: all(around, 'a'), offers: all(around, 'a'),
    }),
    part('control-press-is-a-new-tab', [render([a]), press('right of a', 'control')], {
      followed: ['a in a new tab'], clicks: ['a'], openedByScript: [],
    }),
    part('middle-press-is-a-new-tab', [render([a]), press('left of a', 'middle')], {
      followed: ['a in a new tab'], clicks: [], openedByScript: [],
    }),
    part('two-presses-are-two', [render([a]), press('above a'), press('below a')], {
      followed: ['a', 'a'], clicks: ['a', 'a'],
    }),
    part('name-and-tab-order-stay', [render([a, far]), tabThrough], { told: ['link 14', 'link 7'], tabOrder: ['a', 'b'] }),
    part('focus-mark-round-the-words', [render([a]), tabTo('a')], { focusMark: 'words' }),
    part('button-pressed-once', [render([button('a', 'Add')]), press('above a')], {
      clicks: ['a'], followed: [], told: ['button Add'],
    }),
    part('disabled-button', [render([button('a', 'Add')]), press('above a'), read('clicks'), disable('a'), press('above a')], {
      readings: [{ clicks: ['a'] }], clicks: ['a'], placed: { a: 'Add, in the middle, off' },
    }),

    part('a-button-press-is-not-passed-on', [render([button('a', 'Add')]), press('above a')], {
      clicks: ['a'], passedOn: [],
    }),

    // PA-2: size
    part('size-set-by-script', [render([a]), measure('a'), read('area'), setProperty('a', 'size', 60), measure('a')], {
      readings: [{ area: { a: full } }], area: { a: sized(60) },
    }),
    part('forty-four-by-default', [render([a]), probe(...around, ...pastAround), measure('a')], {
      area: { a: full }, opens: { ...all(around, 'a'), ...all(pastAround, null) },
    }),
    part('another-size', [render([{ ...a, size: '60' }]), measure('a')], { area: { a: sized(60) }, warned: false }),
    part('a-smaller-size', [render([{ ...a, size: '30' }]), measure('a')], { area: { a: sized(30) }, warned: false }),
    part('a-size-that-is-no-number', [render([{ ...a, size: 'large' }]), measure('a')], {
      area: { a: full }, warned: true,
    }),
    part('size-changed', [render([a]), measure('a'), read('area'), change('a', { size: '60' }), measure('a')], {
      readings: [{ area: { a: full } }], area: { a: sized(60) },
    }),
    part('nothing-moves-in-a-sentence', [render([{ ...a, ...sentence }]), measure('a')], { area: { a: full }, moved: [] }),
    part('nothing-moves-in-a-table-cell', [render([{ ...a, in: 'cell' }]), measure('a')], { area: { a: full }, moved: [] }),
    part('words-wider-than-the-size', [render([link('a', 'Everything sold this week')]), measure('a')], {
      area: { a: { wide: 'words', high: 44 } }, moved: [],
    }),
    part('words-higher-than-the-size', [render([link('a', '14', { typeface: 'huge' })]), measure('a')], {
      area: { a: bare },
    }),

    part('broken-over-two-lines', [render([broken]), probe(
      lineOne, lineTwo, 'plain before a', 'plain after a', 'over a',
    )], {
      opens: { [lineOne]: 'a', [lineTwo]: 'a', 'plain before a': null, 'plain after a': null, 'over a': null },
    }),

    // PA-3: neighbours
    part('a-broken-link-is-an-ordinary-neighbour', [
      render([broken, under(4, { ...b, ...sentence })]), probe('before a from b', 'inside a from b'),
    ], { opens: { 'before a from b': 'b', 'inside a from b': 'a' } }),
    part('two-side-by-side', [render([a, beside(10)]), probe(...between, 'words a', 'words b')], {
      opens: { ...split, 'words a': 'a', 'words b': 'b' },
    }),
    part('long-words-beside-short-ones', [render([link('a', 'Sold this week'), beside(6)]), probe('inside a from b', 'between a b, by b', 'words a')], {
      opens: { 'inside a from b': 'a', 'between a b, by b': 'b', 'words a': 'a' },
    }),
    part('two-lines-of-text', [render([{ ...a, ...sentence }, under(4, { ...b, ...sentence })]), probe(...between)], {
      opens: split,
    }),
    part('three-close-together', [render([a, beside(10), { ...c, after: 'b', gap: 10 }]), probe(
      ...between, 'between b c, by b', 'between b c, by c',
    )], { opens: { ...split, 'between b c, by b': 'b', 'between b c, by c': 'c' } }),
    part('other-sides-are-kept', [render([a, beside(10)]), probe('above a', 'below a', 'left of a', 'above b', 'right of b')], {
      opens: { 'above a': 'a', 'below a': 'a', 'left of a': 'a', 'above b': 'b', 'right of b': 'b' },
    }),
    part('diagonal-neighbour-off-to-the-side', [
      render([a, { ...b, diagonal: 'a', across: 16, down: 4 }]), probe('right of a', 'below a'),
    ], { opens: { 'right of a': null, 'below a': 'a' } }),
    part('diagonal-neighbour-mostly-below', [
      render([a, { ...b, diagonal: 'a', across: 4, down: 16 }]), probe('right of a', 'below a'),
    ], { opens: { 'right of a': 'a', 'below a': 'b' } }),
    part('beside-an-ordinary-link', [render([a, ordinary]), probe(...atN)], { opens: toN, free: ['n'] }),
    part('beside-a-field', [render([a, beside(10, { name: 'n', kind: 'field', words: 'Amount' })]), probe(...atN)], {
      opens: toN, free: ['n'],
    }),
    part('beside-the-label-of-a-field', [
      render([a, beside(10, { name: 'n', kind: 'label', words: 'Amount' })]), probe(...atN),
    ], { opens: toN, free: ['n'] }),
    part('under-an-ordinary-link', [
      render([a, under(4, plain('n', 'Open'))]), probe('before n from a', 'words n'),
    ], { opens: toN, free: ['n'] }),
    part('ordinary-link-that-touches-the-words', [
      render([a, beside(0, plain('n', 'Open'))]), probe('inside a from n', 'inside n from a'),
    ], { opens: { 'inside a from n': 'a', 'inside n from a': 'n' }, free: ['n'] }),
    part('neighbour-disabled', [
      render([a, beside(10, button('n', 'Add', { part: false }))]), probe(...overN), read('opens'), disable('n'),
      probe(...overN),
    ], {
      readings: [{ opens: { 'inside n from a': 'n' } }], opens: { 'inside n from a': 'a' },
      placed: { a: '14, in the middle', n: 'Add, beside a, off' },
    }),
    part('neighbour-disabled-from-the-start', [
      render([a, beside(10, button('n', 'Add', { part: false, disabled: true }))]), probe(...overN),
    ], { opens: { 'inside n from a': 'a' } }),
    part('neighbour-hidden', [render([a, ordinary]), probe(...overN), read('opens'), hide('n'), probe(...overN)], {
      readings: [{ opens: { 'inside n from a': 'n' } }], opens: { 'inside n from a': 'a' },
      placed: { a: '14, in the middle', n: 'Open, hidden' },
    }),
    part('neighbour-inert', [render([a, ordinary]), probe(...overN), read('opens'), makeInert('n'), probe(...overN)], {
      readings: [{ opens: { 'inside n from a': 'n' } }], opens: { 'inside n from a': 'a' },
      placed: { a: '14, in the middle', n: 'Open, beside a, inert' },
    }),
    part('own-tree-that-takes-the-focus', [
      render([a, beside(10, { name: 'n', kind: 'own-tree', words: 'Chart', takesFocus: true })]), probe('inside n from a'),
    ], { opens: { 'inside n from a': 'n' } }),
    part('own-tree-that-holds-a-button', [
      render([a, beside(10, { name: 'n', kind: 'own-tree', words: 'Chart', holdsButton: true })]),
      probe('before n from a', 'inside n from a'),
    ], { opens: { 'before n from a': 'a', 'inside n from a': 'n' } }),
    part('own-tree-with-neither', [
      render([a, beside(10, { name: 'n', kind: 'own-tree', words: 'Chart' })]), probe('inside n from a'),
    ], { opens: { 'inside n from a': 'a' } }),

    part('a-label-round-the-link', [
      render([{ ...a, holder: 'label' }]), read('placed'), probe(...around), measure('a'), press('left of a'),
      read('followed', 'linkClicks'), press('words a'),
    ], {
      readings: [{ placed: { a: '14, in the middle, in a label' } }, { followed: [], linkClicks: [] }],
      opens: all(around, null), area: { a: bare }, followed: ['a'], linkClicks: ['a'],
    }),
    part('a-summary-round-the-link', [
      render([{ ...a, holder: 'summary' }]), read('placed'), probe(...around), measure('a'), press('right of a'),
      read('followed', 'linkClicks'), press('words a'),
    ], {
      readings: [{ placed: { a: '14, in the middle, in a summary' } }, { followed: [], linkClicks: [] }],
      opens: all(around, null), area: { a: bare }, followed: ['a'], linkClicks: ['a'],
    }),
    part('something-draggable-beside', [
      render([a, beside(10, { name: 'n', kind: 'draggable', words: 'Card' })]), probe(...atN, onN),
    ], { opens: { ...toN, [onN]: 'n' }, free: ['n'] }),
    part('a-draggable-card-holds-the-link', [
      render([{ ...a, holder: 'card' }]), read('placed'), probe(...around), measure('a'), press('left of a'),
    ], {
      readings: [{ placed: { a: '14, in the middle, in a card' } }], opens: all(around, 'a'), area: { a: full },
      followed: ['a'], linkClicks: ['a'],
    }),

    part('after-an-ordinary-link', [
      render([plain('n', 'Open'), { ...a, after: 'n', gap: 10 }]), probe(...atN, onN),
    ], { opens: { ...toN, [onN]: 'n' }, free: ['n'] }),
    part('below-an-ordinary-link', [
      render([plain('n', 'Open'), { ...a, under: 'n', gap: 4 }]), probe(...atN, onN),
    ], { opens: { ...toN, [onN]: 'n' }, free: ['n'] }),
    part('neighbour-enabled', [
      render([a, beside(10, button('n', 'Add', { part: false, disabled: true }))]), probe(...overN), read('opens'),
      enable('n'), probe(...overN),
    ], {
      readings: [{ opens: { 'inside n from a': 'a' } }], opens: { 'inside n from a': 'n' },
      placed: { a: '14, in the middle', n: 'Add, beside a' },
    }),

    // PA-4: too close
    part('told-when-a-neighbour-comes', [
      render([{ ...slim, edge: 'left', in: 'box' }], { box: { kind: 'cut' } }), read('reports'),
      add({ ...b, after: 'a', gap: 6, in: 'box' }),
    ], { readings: [{ reports: [] }], reports: [noted('warning', 'a', 'b')] }),
    part('less-than-twenty-four-wide', [squeezed(slim, b)], { reports: [noted('warning', 'a', 'b')] }),
    part('less-than-twenty-four-high', [
      render([{ ...slim, typeface: 'small', edge: 'top', in: 'box' }, under(2, { ...b, in: 'box' })], { box: { kind: 'cut' } }),
    ], { reports: [noted('warning', 'a', 'b')] }),
    part('numbers-in-a-line-are-a-note', [squeezed({ ...slim, ...sentence }, { ...b, ...sentence })], {
      reports: [noted('note', 'a', 'b')], moved: [],
    }),
    part('the-middle-of-three-numbers-is-a-note', [render([
      link('a', '3', sentence), link('b', '4', { ...sentence, after: 'a', gap: 8 }),
      link('c', '5', { ...sentence, after: 'b', gap: 8 }),
    ])], { reports: [noted('note', 'a', 'b')], moved: [] }),
    part('a-button-in-a-line-is-a-warning', [squeezed(button('a', '1', { ...sentence, bare: true }), { ...b, ...sentence })], {
      reports: [noted('warning', 'a', 'b')],
    }),
    part('told-once-after-changes', [squeezed(slim, b), read('reports'), reword('b', '8'), reword('b', '9')], {
      readings: [{ reports: [noted('warning', 'a', 'b')] }], reports: [noted('warning', 'a', 'b')],
      placed: { a: '1, at the left edge', b: '9, beside a' },
    }),
    part('exactly-twenty-four-is-enough', [
      render([link('b', '1'), link('m', '1', { after: 'b', apart: 24 }), link('c', '1', { after: 'm', apart: 24 })]), measure('m'),
    ], { area: { m: { wide: 24, high: 44 } }, reports: [] }),

    // PA-5: edges
    part('left-edge-of-the-window', [atEdge('left'), measure('a'), probe('past right of a')], {
      area: { a: full }, opens: { 'past right of a': 'a' }, newScroll: [], moved: [],
    }),
    part('right-edge-of-the-window', [atEdge('right'), measure('a'), probe('past left of a')], {
      area: { a: full }, opens: { 'past left of a': 'a' }, newScroll: [], moved: [],
    }),
    part('top-edge-of-the-window', [atEdge('top'), measure('a'), probe('past below a')], {
      area: { a: full }, opens: { 'past below a': 'a' }, newScroll: [],
    }),
    part('bottom-edge-of-the-window', [atEdge('bottom'), measure('a'), probe('past above a')], {
      area: { a: full }, opens: { 'past above a': 'a' }, newScroll: [],
    }),
    part('left-edge-of-a-box-that-scrolls', [atEdge('left', 'scroll'), measure('a'), probe('past right of a')], {
      area: { a: full }, opens: { 'past right of a': 'a' }, newScroll: [],
    }),
    part('right-edge-of-a-box-that-scrolls', [atEdge('right', 'scroll'), measure('a'), probe('past left of a')], {
      area: { a: full }, opens: { 'past left of a': 'a' }, newScroll: [],
    }),
    part('top-edge-of-a-box-that-scrolls', [atEdge('top', 'scroll'), measure('a'), probe('past below a')], {
      area: { a: full }, opens: { 'past below a': 'a' }, newScroll: [],
    }),
    part('bottom-edge-of-a-box-that-scrolls', [atEdge('bottom', 'scroll'), measure('a'), probe('past above a')], {
      area: { a: full }, opens: { 'past above a': 'a' }, newScroll: [],
    }),
    part('left-edge-of-a-box-that-cuts-off', [atEdge('left', 'cut'), measure('a'), probe('past right of a')], {
      area: { a: full }, opens: { 'past right of a': 'a' }, newScroll: [],
    }),
    part('right-edge-of-a-box-that-cuts-off', [atEdge('right', 'cut'), measure('a'), probe('past left of a')], {
      area: { a: full }, opens: { 'past left of a': 'a' }, newScroll: [],
    }),
    part('top-edge-of-a-box-that-cuts-off', [atEdge('top', 'cut'), measure('a'), probe('past below a')], {
      area: { a: full }, opens: { 'past below a': 'a' }, newScroll: [],
    }),
    part('bottom-edge-of-a-box-that-cuts-off', [atEdge('bottom', 'cut'), measure('a'), probe('past above a')], {
      area: { a: full }, opens: { 'past above a': 'a' }, newScroll: [],
    }),
    part('start-edge-from-right-to-left', [atEdge('right', 'scroll', { direction: 'rtl' }), measure('a')], {
      area: { a: full }, newScroll: [],
    }),
    part('end-edge-from-right-to-left', [atEdge('left', 'scroll', { direction: 'rtl' }), measure('a')], {
      area: { a: full }, newScroll: [],
    }),
    part('box-lower-than-the-size', [render([{ ...a, in: 'box' }], { box: { kind: 'cut', high: 30 } }), measure('a'), probe(
      'past the box above a', 'past the box below a',
    )], {
      area: { a: { wide: 44, high: 30 } }, opens: { 'past the box above a': null, 'past the box below a': null }, newScroll: [],
    }),
    part('box-narrower-than-the-size', [render([{ ...a, in: 'box' }], { box: { kind: 'scroll', wide: 30 } }), measure('a')], {
      area: { a: { wide: 30, high: 44 } }, newScroll: [],
    }),

    // PA-6: the whole row
    part('touch-covers-a-list-item', [inRow(''), probe(...ends)], { opens: covered, warned: false }),
    part('touch-covers-a-table-row', [inRow('', [], { rows: 'table row' }), probe(...ends)], { opens: covered }),
    part('touch-covers-a-marked-row', [inRow('', [], { rows: 'marked' }), probe(...ends)], { opens: covered }),
    part('the-closest-row', [inRow('', [], { rows: 'marked inside a list item' }), probe('row end', 'outer row end')], {
      opens: { 'row end': 'a', 'outer row end': null },
    }),
    part('words-on-two-lines-cover-the-row', [inRow('', [], { rows: 'table row' }, broken), probe(...ends, lineOne, lineTwo)], {
      opens: { ...covered, [lineOne]: 'a', [lineTwo]: 'a' }, warned: false,
    }),
    part('words-on-two-lines-with-a-mouse', [inRow('', [], { pointer: 'mouse' }, broken), probe(...ends, lineOne)], {
      opens: { ...notCovered, [lineOne]: 'a' },
    }),
    part('words-on-two-lines-with-a-mouse-and-always', [
      inRow('always', [], { pointer: 'mouse' }, broken), probe(...ends, lineOne, lineTwo),
    ], { opens: { ...covered, [lineOne]: 'a', [lineTwo]: 'a' }, warned: false }),
    part('press-in-the-row-follows-once', [inRow(''), press('row end')], { followed: ['a'], clicks: ['a'], openedByScript: [] }),
    part('the-row-is-the-link-itself', [
      inRow('always', [], { pointer: 'mouse' }), probe('row end'), press('row end', 'middle'),
    ], {
      offers: { 'row end': 'a' }, followed: ['a in a new tab'], openedByScript: [],
    }),
    part('mouse-keeps-the-ordinary-area', [inRow('', [], { pointer: 'mouse' }), probe(...ends), measure('a')], {
      opens: notCovered, area: { a: full }, warned: false,
    }),
    part('mouse-selects-the-text-of-the-row', [
      inRow('', [], { pointer: 'mouse' }), drag('row text start', 'row text end'),
    ], { selected: 'Sold in May', followed: [] }),
    part('always-covers-with-a-mouse', [inRow('always', [], { pointer: 'mouse' }), probe(...ends)], {
      opens: covered, warned: false,
    }),
    part('dragging-with-always-follows-nothing', [
      inRow('always', [], { pointer: 'mouse' }), drag('row text', 'row end'),
    ], { followed: [], clicks: [] }),
    part('another-link-in-the-row-stays-free', [inRow('', [other]), probe('words n', 'row end')], {
      opens: { 'words n': 'n', 'row end': 'a' }, free: ['n'],
    }),
    part('another-link-stays-free-with-always', [inRow('always', [other], { pointer: 'mouse' }), probe('words n', 'row end')], {
      opens: { 'words n': 'n', 'row end': 'a' }, free: ['n'],
    }),
    part('another-press-area-in-the-row-stays-free', [inRow('', [second()]), probe('words b', 'above b', 'row end')], {
      opens: { 'words b': 'b', 'above b': 'b', 'row end': 'a' }, warned: false,
    }),
    part('two-rows-in-one-row', [inRow('', [second({ row: '' })]), probe('row end', 'above b'), measure('b')], {
      opens: { 'row end': 'a', 'above b': 'b' }, area: { b: full }, warned: true,
    }),
    part('no-row-to-cover', [inRow('', [], { rows: 'none' }), probe(...ends), measure('a')], {
      opens: notCovered, area: { a: full }, warned: true,
    }),
    part('a-value-of-row-that-is-not-known', [inRow('yes', [], { pointer: 'mouse' }), probe(...ends), measure('a')], {
      opens: notCovered, area: { a: full }, warned: true,
    }),
    part('an-unknown-value-of-row-on-touch', [inRow('yes'), probe(...ends)], { opens: covered, warned: true }),
    part('under-a-head-that-stays', [inRow(''), probe('row top', 'row end'), read('opens'), scrollUnderHead, probe(
      'row top', 'row end',
    )], {
      readings: [{ opens: { 'row top': 'a', 'row end': 'a' } }], opens: { 'row top': null, 'row end': 'a' },
    }),
    part('row-taken-off', [inRow(''), probe('row end'), read('opens'), change('a', { row: null }), probe('row end')], {
      readings: [{ opens: { 'row end': 'a' } }], opens: { 'row end': null },
    }),

    part('always-covers-with-touch', [inRow('always'), probe(...ends)], { opens: covered }),
    part('a-button-and-a-field-in-the-row-stay-free', [
      inRow('', [
        { name: 'n', kind: 'button', words: 'Go', part: false, in: 'row', after: 'a', gap: 120 },
        { name: 'm', kind: 'field', words: 'Amount', in: 'row', after: 'n', gap: 60 },
      ]), probe('words n', 'words m', 'row end'),
    ], { opens: { 'words n': 'n', 'words m': 'm', 'row end': 'a' }, free: ['n', 'm'] }),
    part('each-row-has-its-area', [
      inRow('', [link('b', '7', { in: 'next row', row: '' })]), probe('row end', 'next row'),
    ], { opens: { 'row end': 'a', 'next row': 'b' }, warned: false }),
    part('row-set-by-script', [
      render([inItem], { rows: 'list item', pointer: 'touch' }), probe(...ends), read('opens'),
      setProperty('a', 'row', ''), probe(...ends),
    ], { readings: [{ opens: notCovered }], opens: covered }),
    part('row-always-set-by-script', [
      render([inItem], { rows: 'list item', pointer: 'mouse' }), probe(...ends), read('opens'),
      setProperty('a', 'row', 'always'), probe(...ends),
    ], { readings: [{ opens: notCovered }], opens: covered }),
    part('row-taken-off-by-script', [
      inRow(''), probe(...ends), read('opens'), setProperty('a', 'row', null), probe(...ends),
    ], { readings: [{ opens: covered }], opens: notCovered }),

    // PA-6, again: a device with both. The main pointer is used first, then the other one.
    part('a-mouse-device-with-touch-keeps-the-mouse-area', [
      inRow('', [], { pointer: 'mouse', otherPointer: 'touch' }), probe(...ends), read('opens'), measure('a'),
      pressBy('mouse', 'above a'), pressBy('touch', 'above a'),
      pressBy('mouse', 'words a'), pressBy('mouse', 'row end'), pressBy('touch', 'words a'), pressBy('touch', 'row end'),
      probe(...ends),
    ], {
      readings: [{ opens: notCovered }], opens: notCovered, area: { a: full }, followed: ['a', 'a', 'a', 'a'],
      clicks: ['a', 'a', 'a', 'a'],
    }),
    part('a-touch-device-with-a-mouse-keeps-the-row', [
      inRow('', [], { pointer: 'touch', otherPointer: 'mouse' }), probe(...ends), read('opens'),
      pressBy('touch', 'words a'), pressBy('touch', 'row end'), pressBy('mouse', 'words a'), pressBy('mouse', 'row end'),
      probe(...ends),
    ], { readings: [{ opens: covered }], opens: covered, followed: ['a', 'a', 'a', 'a'], clicks: ['a', 'a', 'a', 'a'] }),

    // PA-7: it follows
    part('words-change', [
      render([link('b', '1 240 000')]), probe('past right of b'), read('opens', 'placed'), reword('b', '7'),
      probe('past right of b', 'right of b'),
    ], {
      readings: [{ opens: { 'past right of b': 'b' }, placed: { b: '1 240 000, in the middle' } }],
      opens: { 'past right of b': null, 'right of b': 'b' }, placed: { b: '7, in the middle' },
    }),
    part('window-made-narrower', [
      render([a, far]), probe('below a'), read('opens', 'placed'), resizeWindow({ b: { under: 'a', gap: 4 } }),
      probe('below a', 'words b'),
    ], {
      readings: [{ opens: { 'below a': 'a' }, placed: { a: '14, in the middle', b: '7, far' } }],
      opens: { 'below a': 'b', 'words b': 'b' }, placed: { a: '14, in the middle', b: '7, below a' },
    }),
    part('typeface-made-larger', [
      render([{ name: 'h', kind: 'text', words: 'May' }, { ...a, under: 'h', gap: 60 }]),
      probe('below a'), read('opens', 'placed'), changeTypeface({ a: { under: 'h', gap: 90 } }), probe('below a'),
    ], {
      readings: [{ opens: { 'below a': 'a' }, placed: { h: 'May, in the middle', a: '14, far' } }],
      opens: { 'below a': 'a' }, placed: { h: 'May, in the middle, large', a: '14, far, large' },
    }),
    part('broken-then-on-one-line', [
      render([broken]), probe('over a'), read('opens', 'placed'), resizeWindow({ a: { broken: false } }),
      probe('above a'), measure('a'),
    ], {
      readings: [{ opens: { 'over a': null }, placed: { a: 'Sold this week, in the middle, on two lines' } }],
      opens: { 'above a': 'a' }, area: { a: { wide: 'words', high: 44 } }, placed: { a: 'Sold this week, in the middle' },
    }),
    part('neighbour-added', [render([a]), probe('right of a'), read('opens'), add(beside(4)), probe('right of a')], {
      readings: [{ opens: { 'right of a': 'a' } }], opens: { 'right of a': 'b' }, placed: { a: '14, in the middle', b: '7, beside a' },
    }),
    part('neighbour-taken-away', [render([a, beside(4)]), probe('right of a'), read('opens'), takeAway('b'), probe('right of a')], {
      readings: [{ opens: { 'right of a': 'b' } }], opens: { 'right of a': 'a' }, placed: { a: '14, in the middle' },
    }),
    part('neighbour-disabled-and-followed', [
      render([a, beside(4, button('b', '+'))]), probe('between a b, by b'), read('opens'), disable('b'),
      probe('between a b, by b'),
    ], {
      readings: [{ opens: { 'between a b, by b': 'b' } }], opens: { 'between a b, by b': 'a' },
      placed: { a: '14, in the middle', b: '+, beside a, off' },
    }),
    part('neighbour-shown', [
      render([a, beside(4, { ...b, hidden: true })]), probe('right of a'), read('opens'), show('b'), probe('right of a'),
    ], {
      readings: [{ opens: { 'right of a': 'a' } }], opens: { 'right of a': 'b' }, placed: { a: '14, in the middle', b: '7, beside a' },
    }),
    part('box-scrolled', [
      render([{ ...a, in: 'box' }], { box: { kind: 'scroll' } }), probe('past below a'), read('opens', 'placed'),
      scrollBox({ a: { edge: 'top' } }), probe('past below a'), measure('a'),
    ], {
      readings: [{ opens: { 'past below a': null }, placed: { a: '14, in the middle' } }],
      opens: { 'past below a': 'a' }, area: { a: full }, placed: { a: '14, at the top edge' },
    }),
    part('after-a-movement', [
      render([a, far]), probe('right of a'), read('opens', 'placed'), move({ b: { after: 'a', gap: 4 } }), probe('right of a'),
    ], {
      readings: [{ opens: { 'right of a': 'a' }, placed: { a: '14, in the middle', b: '7, far' } }],
      opens: { 'right of a': 'b' }, placed: { a: '14, in the middle', b: '7, beside a' },
    }),
    part('many-after-one-change', [many(500, 60), measureAll, read('sizes'), spaceLines(30), measureAll], {
      readings: [{ sizes: [{ ...full, count: 500 }] }],
      sizes: [{ wide: 44, high: 30, count: 498 }, { wide: 44, high: 37, count: 2 }],
    }),

    // PA-9: at the press
    part('shown-on-hover-takes-the-press', [
      render([inItem, late('button', '+', 'hover')]), read('placed'), pointTo('words a'), read('placed'), press(onN),
      read('followed', 'linkClicks'), press('left of a'),
    ], { readings: [shownState('+, hidden'), shownState('+, beside a'), nothing], ...gaveWay }),
    part('shown-on-focus-takes-the-press', [
      render([inItem, late('button', '+', 'focus')]), read('placed'), tabTo('a'), read('placed'), press(onN),
      read('followed', 'linkClicks'), press('left of a'),
    ], { readings: [shownState('+, hidden'), shownState('+, beside a'), nothing], ...gaveWay }),
    part('still-moving-under-the-finger', [
      render([a, beside(200, { name: 'n', kind: 'field', words: 'Amount' })]), read('placed'),
      holdMove({ n: { after: 'a', gap: 4 } }), read('placed'), press(onN), read('followed', 'linkClicks'), press('left of a'),
    ], { readings: [shownState('Amount, far'), shownState('Amount, beside a'), nothing], ...gaveWay }),
    part('something-laid-over-the-area', [
      render([inItem, late('layer', 'Note', 'hover')]), read('placed'), pointTo('words a'), read('placed'), press(onN),
      read('followed', 'linkClicks'), press('left of a'),
    ], { readings: [shownState('Note, hidden'), shownState('Note, beside a'), nothing], ...gaveWay }),
    part('under-a-scaled-box', [
      render([a, beside(8, button('n', '+', { part: false }))], { scale: 1.5 }), read('placed'), press(onN),
      read('followed', 'linkClicks'), press('left of a'),
    ], { readings: [shownState('+, beside a, scaled'), nothing], ...gaveWay }),
    part('row-with-a-thing-shown-on-hover', [
      inRow('always', [{ name: 'n', kind: 'button', words: '+', part: false, in: 'row', after: 'a', gap: 120, when: 'hover' }],
        { pointer: 'mouse' }),
      read('placed'), pointTo('words a'), read('placed'), press(onN), read('followed', 'linkClicks'), press('row corner'),
    ], { readings: [shownState('+, hidden'), shownState('+, far'), nothing], ...gaveWay }),
    part('row-with-a-thing-still-moving', [
      inRow('', [{ name: 'n', kind: 'field', words: 'Amount', in: 'row', after: 'a', gap: 200 }]), read('placed'),
      holdMove({ n: { after: 'a', gap: 20 } }), read('placed'), press(onN), read('followed', 'linkClicks'),
      press('row corner'),
    ], { readings: [shownState('Amount, far'), shownState('Amount, beside a'), nothing], ...gaveWay }),

    part('a-turned-off-button-in-the-row', [
      inRow('', [{ name: 'n', kind: 'button', words: 'Delete', part: false, disabled: true, in: 'row', after: 'a', gap: 120 }]),
      read('placed'), press('words n'), read('followed', 'linkClicks'), press('before n from a'),
    ], { readings: [shownState('Delete, far, off'), nothing], ...gaveWay }),
    part('a-turned-off-button-within-a-small-area', [
      render([a, beside(4, button('n', '+', { part: false, disabled: true }))]), read('placed'), measure('a'), press(onN),
      read('followed', 'linkClicks'), press('left of a'),
    ], { readings: [shownState('+, beside a, off'), nothing], area: { a: full }, ...gaveWay }),
    part('where-a-hidden-button-would-stand', [
      render([a, beside(4, button('n', '+', { part: false, hidden: true }))]), read('placed'), press(onN),
    ], { readings: [shownState('+, hidden')], ...gaveWay }),
    part('on-an-inert-button', [
      render([a, beside(4, button('n', '+', { part: false, inert: true }))]), read('placed'), press(onN),
    ], { readings: [shownState('+, beside a, inert')], ...gaveWay }),
    part('a-badge-that-only-stands-in-the-row', [
      inRow('', [{ name: 'n', kind: 'badge', words: 'New', position: 'relative', in: 'row', after: 'a', gap: 120 }]),
      read('placed'), press('words n'),
    ], { readings: [shownState('New, far, relative')], ...gaveWay }),
    part('a-badge-in-a-corner-of-the-row', [
      inRow('', [{ name: 'n', kind: 'badge', words: 'New', position: 'corner', in: 'row' }]), read('placed'), press('words n'),
    ], { readings: [shownState('New, far, in a corner')], ...gaveWay }),
    part('a-badge-out-of-the-flow-beside-a-small-link', [
      render([inItem, { name: 'n', kind: 'badge', words: 'New', position: 'absolute', after: 'a', gap: 4, in: 'row' }]),
      read('placed'), press(onN), read('followed', 'linkClicks'), press('left of a'),
    ], { readings: [shownState('New, beside a, absolute'), nothing], ...gaveWay }),
    part('a-panel-in-the-row-beside-the-words', [
      inRow('', [{ name: 'n', kind: 'layer', words: 'Note', in: 'row', after: 'a', gap: 120 }]), read('placed'), press('words n'),
    ], { readings: [shownState('Note, far')], ...gaveWay }),
    part('something-in-the-row-over-the-words', [
      inRow('', [{ name: 'n', kind: 'layer', words: 'Note', covers: 'a', in: 'row' }]), read('placed'), press('right of a'),
      read('followed', 'linkClicks'), press('row end'),
    ], { readings: [shownState('Note, beside a, over a'), nothing], ...gaveWay }),
    part('something-from-outside-over-the-row', [
      inRow('', [{ name: 'n', kind: 'layer', words: 'Menu', over: 'row end' }]), read('placed'), press('row end'),
      read('followed', 'linkClicks'), press('row corner'),
    ], { readings: [shownState('Menu, far, over the row end'), nothing], ...gaveWay }),
    // The same place, reached in other ways: from outside the row it keeps the press, from inside the row it does not.
    ...([['in-the-same-grid-place', 'grid', 'by the grid'], ['moved-from-its-place', 'relative', 'moved from its place'],
      ['moved-by-a-transform', 'transform', 'moved by a transform']] as const).flatMap(([name, by, placed]) => [
      part(`something-from-outside-${name}`, [
        inRow('', [{ name: 'n', kind: 'layer', words: 'Menu', over: 'row end', by }]), read('placed'), press('row end'),
        read('followed', 'linkClicks'), press('row corner'),
      ], { readings: [shownState(`Menu, far, over the row end, ${placed}`), nothing], ...gaveWay }),
      part(`something-in-the-row-${name}`, [
        inRow('', [{ name: 'n', kind: 'layer', words: 'Menu', over: 'row end', in: 'row', by }]), read('placed'),
        press('row end'),
      ], { readings: [shownState(`Menu, far, over the row end, ${placed}`)], ...gaveWay }),
    ]),
    part('something-in-the-row-out-of-the-flow-at-the-row-end', [
      inRow('', [{ name: 'n', kind: 'layer', words: 'Menu', over: 'row end', in: 'row' }]), read('placed'), press('row end'),
    ], { readings: [shownState('Menu, far, over the row end')], ...gaveWay }),

    part('a-hidden-button-in-the-row', [
      inRow('', [{ name: 'n', kind: 'button', words: '+', part: false, hidden: true, in: 'row', after: 'a', gap: 120 }]),
      read('placed'), press(onN),
    ], { readings: [shownState('+, hidden')], ...gaveWay }),
    part('an-inert-button-in-the-row', [
      inRow('', [{ name: 'n', kind: 'button', words: '+', part: false, inert: true, in: 'row', after: 'a', gap: 120 }]),
      read('placed'), press(onN),
    ], { readings: [shownState('+, far, inert')], ...gaveWay }),
    part('a-link-in-a-laid-over-box', [
      render([{ ...a, holder: 'panel' }]), read('placed'), probe(...around), press('left of a'),
    ], {
      readings: [{ placed: { a: '14, in the middle, in a panel' } }], opens: all(around, 'a'), followed: ['a'],
      linkClicks: ['a'],
    }),

    // PA-8: without script, and what is not one link
    part('a-link-and-a-button-inside', [render([{ ...a, inside: 'link and button' }]), probe('above a', 'words a'), measure('a')], {
      opens: { 'above a': null, 'words a': 'a' }, area: { a: bare }, warned: true,
    }),
    part('works-without-script', [
      render([a], { script: 'not run' }), press('words a'), probe('above a'), read('opens'), run, probe('above a'),
    ], { readings: [{ opens: { 'above a': null } }], opens: { 'above a': 'a' }, followed: ['a'] }),
    part('no-link-inside', [render([{ ...a, inside: 'none' }]), probe('above a', 'words a')], {
      opens: { 'above a': null, 'words a': null }, warned: true,
    }),
    part('two-links-inside', [render([{ ...a, inside: 'two' }]), probe('above a', 'words a'), measure('a')], {
      opens: { 'above a': null, 'words a': 'a' }, area: { a: bare }, warned: true,
    }),
    part('a-second-link-comes', [render([a]), measure('a'), read('area', 'warned'), addSecondLink('a'), measure('a')], {
      readings: [{ area: { a: full }, warned: false }], area: { a: bare }, warned: true,
    }),
    part('link-given-later', [
      render([{ ...a, inside: 'none' }]), probe('above a'), read('opens'), giveLink('a'), probe('above a'), measure('a'),
    ], { readings: [{ opens: { 'above a': null } }], opens: { 'above a': 'a' }, area: { a: full } }),
  ],
};
