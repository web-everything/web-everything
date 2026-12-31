/**
 * Behavioral conformance vectors for a colour key by itself (CK-1 to CK-11).
 * Steps and keys: `color-key-harness-contract.md`.
 */
import type { ConformanceStep, ConformanceVectorSuite } from './schema.js';

const contract = '@webeverything/color-key';

type Lists = Record<string, unknown>;

const name = 'What the colours mean';
/** The part as it is built: its lists, its name, and the room it stands in. */
const render = (properties: Lists, more: Lists = {}): ConformanceStep => (
  { do: 'render', part: 'color-key', attributes: { label: name }, properties, ...more });
const note = (...keys: string[]): ConformanceStep => ({ do: 'note', keys });
const set = (property: string, to: unknown): ConformanceStep => ({ do: 'set', property, to });
const together = (...steps: ConformanceStep[]): ConformanceStep => ({ do: 'together', steps });
const focus = (entry: number): ConformanceStep => ({ do: 'focus', entry });
const forced: ConformanceStep = { do: 'colours', to: 'forced' };
const forcedDark: ConformanceStep = { do: 'colours', to: 'forced', scheme: 'dark' };
const room = (to: 'all' | 2 | 1 | 'word'): ConformanceStep => ({ do: 'room', to });
const change = (attributes: Record<string, string | null>): ConformanceStep => ({ do: 'change', attributes });

/** An element of the page outside the part. `in: 'document'`: outside the tree in which the part stands. */
type Other = { id: string; words: string; in?: 'document' };
const put = (other: Other): ConformanceStep => ({ do: 'put', other });
/** A key of three entries whose name is left to these attributes, beside these elements of the page. */
const referred = (attributes: Record<string, string>, others: Other[], more: Lists = {}) => (
  render({ labels: three }, { attributes, others, ...more }));
const heading: Other = { id: 'stock', words: 'Stock' };

/* The names that an entry carries, as a right part writes them. */
const n = (mark: string, more: Record<string, number | string> = {}) => ({
  'data-mark': mark,
  ...Object.fromEntries(Object.entries(more).map(([k, v]) => [`data-${k}`, String(v)])),
});
/** A fill or band at `place` with no series and no tone given: a pattern, and from the ninth entry a number. */
const plain = (place: number, shape = 'fill') => n(shape, place < 8 ? { series: place, pattern: place }
  : { series: place, sign: place + 1 });
/** A line or point at `place` that shows its number, with no series and no tone given. */
const numbered = (place: number, shape: string) => n(shape, { series: place, sign: place + 1 });
const gap = (reason: string) => n('gap', { missing: reason });
const glyph = (tone: string) => n('glyph', { tone });
const none = {};

const one = (id: string, steps: ConformanceStep[], expect: Record<string, unknown>) => {
  const deep = Object.keys(expect).filter((k) => typeof expect[k] === 'object' && expect[k] !== null);
  return {
    id: `color-key/key/${id}`,
    contract,
    steps,
    expect: { ...expect, matchers: Object.fromEntries(deep.map((k) => [k, 'deep-equal' as const])) },
    observeVia: Object.keys(expect),
  };
};

const three = ['Open', 'Done', 'Late'];
const nine = ['Ash', 'Bay', 'Elm', 'Fig', 'Fir', 'Gum', 'Ivy', 'Oak', 'Yew'];
const series9 = ['series-1', 'series-2', 'series-3', 'series-4', 'series-5', 'series-6', 'series-1', 'series-2', 'series-3'];
const places = (count: number) => Array.from({ length: count }, (_, i) => i);
const nulls = (count: number) => Array.from({ length: count }, () => null);
const all = <T>(count: number, value: T) => Array.from({ length: count }, () => value);
const longWord = 'Pneumonoultramicroscopicsilicovolcanoconiosisandthensomemorelettersthatneverbreakanywhere';

/** An entry that was given something it cannot draw: its words alone, and one warning. */
const wordsAlone = (id: string, properties: Lists) => one(id, [render({ labels: ['Open', 'Done'], ...properties })], {
  words: ['Open', 'Done'],
  shapes: ['fill', null],
  colour: ['series-1', null],
  names: [plain(0), none],
  together: [true, null],
  warnings: 1,
});

/** One entry with a series that is a whole number from 1. */
const counted = (id: string, series: number[], colour: string[], dataSeries: number[]) => one(
  id,
  [render({ labels: series.map((s) => `Run ${s}`), series })],
  {
    colour,
    names: dataSeries.map((s, place) => n('fill', { series: s, pattern: place })),
    warnings: 0,
  },
);

const links = {
  good: '/orders/open',
  refused: 'javascript:alert(1)',
};
const record = { kind: 'record', state: 'resolved', standard: 'orders', id: '7', href: '/orders/7' };
const linked = (more: Lists = {}) => render({ labels: ['Open', 'Done'], links: ['/open', '/done'], ...more });

/** A fill or band with a sign of the page's own: neither a pattern nor a number. */
const own = (place: number, sign: string, shape = 'fill') => n(shape, { series: place, 'own-sign': sign });
const ten = [...nine, 'Elder'];
/** A sign that cannot be used: the entry beside a good one keeps its pattern. */
const unused = (id: string, sign: string) => one(id, [render({ labels: ['Open', 'Done'], signs: ['✓', sign] })], {
  own: ['✓', null],
  numbers: [null, null],
  names: [own(0, '✓'), plain(1)],
  warnings: 1,
});
const signed = (signs: unknown[] = ['✓', '✗', '!']) => render({ labels: three, signs });

export const colorKeySuite: ConformanceVectorSuite = {
  standard: 'color-key',
  contract,
  vectors: [
    one('a-list-with-its-name', [render({ labels: three })], {
      list: true,
      name,
      nameSeen: true,
      items: 3,
      words: three,
      shapes: ['fill', 'fill', 'fill'],
      together: [true, true, true],
      records: [0, 1, 2],
      stops: [],
      warnings: 0,
    }),
    one('without-a-label', [render({ labels: three }, { attributes: {} })], {
      list: true,
      name: null,
      nameSeen: false,
      items: 3,
      words: three,
      warnings: 1,
    }),
    one('no-entry', [render({ labels: [] })], {
      list: true,
      name,
      items: 0,
      words: [],
      shapes: [],
      warnings: 0,
    }),

    one('each-shape', [render({
      labels: ['Area', 'Trend', 'Plan', 'Guess', 'Range', 'Seen', 'State'],
      marks: ['fill', 'line', 'dashed', 'dotted', 'band', 'point', 'glyph'],
      tones: [null, null, null, null, null, null, 'warning'],
    })], {
      shapes: ['fill', 'line', 'dashed', 'dotted', 'band', 'point', 'glyph'],
      flat: [null, true, true, true, null, null, null],
      colour: ['series-1', 'series-2', 'series-3', 'series-4', 'series-5', 'series-6', 'warning'],
      names: [plain(0), n('line', { series: 1 }), n('dashed', { series: 2 }), n('dotted', { series: 3 }),
        plain(4, 'band'), n('point', { series: 5 }), glyph('warning')],
      numbers: nulls(7),
      alike: places(7),
      warnings: 0,
    }),
    wordsAlone('an-unknown-shape', { marks: ['fill', 'square'] }),
    wordsAlone('an-unknown-tone', { tones: [null, 'purple'] }),
    wordsAlone('series-zero', { series: [1, 0] }),
    wordsAlone('series-one-and-a-half', { series: [1, 1.5] }),
    wordsAlone('series-as-a-text', { series: [1, '2'] }),
    wordsAlone('a-glyph-without-a-tone', { marks: ['fill', 'glyph'] }),
    counted('series-counts-from-one', [1, 6], ['series-1', 'series-6'], [0, 5]),
    counted('series-above-six-starts-again', [1, 7], ['series-1', 'series-1'], [0, 6]),

    one('two-fills-with-two-colours', [render({ labels: ['Open', 'Done'], tones: ['success', 'error'] })], {
      colour: ['success', 'error'],
      alike: [0, 1],
      numbers: [null, null],
      names: [n('fill', { tone: 'success', pattern: 0 }), n('fill', { tone: 'error', pattern: 1 })],
    }),
    one('two-bands-with-two-colours', [render({ labels: ['Low', 'High'], marks: ['band', 'band'] })], {
      shapes: ['band', 'band'],
      alike: [0, 1],
      numbers: [null, null],
      names: [plain(0, 'band'), plain(1, 'band')],
    }),
    one('eight-fills-show-no-number', [render({ labels: nine.slice(0, 8) })], {
      alike: places(8),
      numbers: nulls(8),
      colour: series9.slice(0, 8),
    }),
    one('nine-fills-the-ninth-shows-a-number', [render({ labels: nine })], {
      alike: places(9),
      numbers: [...nulls(8), 9],
      colour: series9,
      names: places(9).map((place) => plain(place)),
      signsTold: 0,
      wordsTold: all(9, true),
      items: 9,
    }),
    one('one-line-shows-no-number', [render({ labels: ['Sold', 'Plan'], marks: ['line', 'fill'] })], {
      shapes: ['line', 'fill'],
      numbers: [null, null],
      names: [n('line', { series: 0 }), plain(1)],
    }),
    one('two-lines-show-numbers', [render({ labels: three, marks: ['line', 'fill', 'line'] })], {
      shapes: ['line', 'fill', 'line'],
      numbers: [1, null, 3],
      alike: [0, 1, 2],
      names: [numbered(0, 'line'), plain(1), numbered(2, 'line')],
    }),
    one('dashed-dotted-and-points-twice', [render({
      labels: ['A plan', 'A cap', 'A floor', 'A goal', 'A peak', 'A dip'],
      marks: ['dashed', 'dashed', 'dotted', 'dotted', 'point', 'point'],
    })], {
      numbers: [1, 2, 3, 4, 5, 6],
      alike: places(6),
      names: [numbered(0, 'dashed'), numbered(1, 'dashed'), numbered(2, 'dotted'), numbered(3, 'dotted'),
        numbered(4, 'point'), numbered(5, 'point')],
    }),
    one('one-tone-and-one-shape-twice', [render({
      labels: ['Sent', 'Paid', 'Old', 'New'],
      marks: ['fill', 'fill', 'line', 'line'],
      tones: ['info', 'info', 'info', 'info'],
    })], {
      colour: all(4, 'info'),
      alike: [0, 1, 2, 3],
      numbers: [null, null, 3, 4],
      names: [n('fill', { tone: 'info', pattern: 0 }), n('fill', { tone: 'info', pattern: 1 }),
        n('line', { tone: 'info', sign: 3 }), n('line', { tone: 'info', sign: 4 })],
    }),
    one('glyphs-of-two-tones', [render({
      labels: ['Good', 'Bad', 'Fine'],
      marks: ['glyph', 'glyph', 'glyph'],
      tones: ['success', 'error', 'success'],
    })], {
      shapes: ['glyph', 'glyph', 'glyph'],
      alike: [0, 1, 0],
      numbers: nulls(3),
      colour: ['success', 'error', 'success'],
      names: [glyph('success'), glyph('error'), glyph('success')],
    }),
    one('a-tone-gives-the-colour-before-a-series', [render({
      labels: ['Open', 'Done'], tones: ['error', null], series: [3, 4],
    })], {
      colour: ['error', 'series-4'],
      names: [n('fill', { tone: 'error', series: 2, pattern: 0 }), n('fill', { series: 3, pattern: 1 })],
      warnings: 0,
    }),
    one('the-same-with-colours-taken-away', [
      render({
        labels: ['Open', 'Done', 'Sold', 'Plan', 'Good', 'Hidden'],
        marks: ['fill', 'fill', 'line', 'line', 'glyph', 'gap'],
        tones: [null, null, null, null, 'success', null],
        absences: [null, null, null, null, null, { reason: 'hidden' }],
      }),
      note('colour', 'alike'),
      forced,
    ], {
      noted: {
        colour: ['series-1', 'series-2', 'series-3', 'series-4', 'success', null],
        alike: places(6),
      },
      colour: nulls(6),
      shapes: ['fill', 'fill', 'line', 'line', 'glyph', 'gap'],
      alike: places(6),
      numbers: [null, null, 3, 4, null, null],
      together: all(6, true),
    }),

    one('five-gaps-have-five-signs', [render({
      labels: ['Hidden', 'Not known', 'No value', 'Unreadable', 'Not read'],
      marks: all(5, 'gap'),
      absences: [{ reason: 'hidden' }, { reason: 'unknown' }, { reason: 'none' }, { reason: 'unreadable' },
        { reason: 'unread' }],
    })], {
      shapes: all(5, 'gap'),
      alike: places(5),
      numbers: nulls(5),
      colour: nulls(5),
      names: [gap('hidden'), gap('unknown'), gap('none'), gap('unreadable'), gap('unread')],
      warnings: 0,
    }),
    one('a-gap-reads-the-reason-as-a-value-does', [render({
      labels: ['One', 'Two'],
      marks: ['gap', 'gap'],
      absences: [{ hidden: true, reason: 'unread' }, { reason: 'late' }],
    })], {
      alike: [0, 1],
      names: [gap('hidden'), gap('none')],
      warnings: 0,
    }),
    one('one-reason-has-one-sign-wherever-it-stands', [render({
      labels: [...nine, 'Elder'],
      marks: ['fill', 'gap', 'fill', 'fill', 'fill', 'fill', 'fill', 'fill', 'fill', 'gap'],
      absences: [null, { reason: 'unknown' }, null, null, null, null, null, null, null, { reason: 'unknown' }],
    })], {
      alike: [0, 1, 2, 3, 4, 5, 6, 7, 8, 1],
      numbers: [...nulls(8), 9, null],
      names: [plain(0), gap('unknown'), ...[2, 3, 4, 5, 6, 7, 8].map((place) => plain(place)), gap('unknown')],
    }),
    one('a-gap-with-no-reason', [render({ labels: ['Open', 'Done'], marks: ['fill', 'gap'] })], {
      words: ['Open', 'Done'],
      shapes: ['fill', null],
      names: [plain(0), none],
      warnings: 1,
    }),
    one('a-gap-whose-reason-cannot-be-read', [render({
      labels: ['Open', 'Done'], marks: ['fill', 'gap'], absences: [null, 'hidden'],
    })], {
      shapes: ['fill', null],
      names: [plain(0), none],
      warnings: 1,
    }),

    one('figures-after-the-words', [render({ labels: three, values: [12, 0] })], {
      words: three,
      figures: [12, 0, null],
      why: [null, null, 'none'],
      partial: nulls(3),
      shapes: ['fill', 'fill', 'fill'],
      items: 3,
    }),
    one('a-hidden-figure', [render({
      labels: ['Open', 'Done'],
      values: [4321, 7],
      absences: [{ reason: 'hidden' }, null],
      coverage: [{ used: 9173, of: 9999, missing: 826 }, null],
    })], {
      figures: [null, 7],
      why: ['hidden', null],
      partial: [null, null],
      nowhere: ['4321', '9173', '9999'],
    }),
    one('unknown-and-unreadable-figures', [render({
      labels: three,
      values: [{ amount: 4 }, null, [4]],
      absences: [null, { reason: 'unknown' }, { hidden: true }],
    })], {
      figures: nulls(3),
      why: ['unreadable', 'unknown', 'hidden'],
    }),
    one('a-partial-figure', [render({
      labels: three,
      values: [9, null, 4],
      coverage: [{ used: 9, of: 12, missing: 3 }, { used: 2, of: 3, missing: 1 }, { used: 4, of: 4, missing: 0 }],
    })], {
      figures: [9, null, 4],
      why: [null, 'none', null],
      partial: [[9, 12], [2, 3], null],
    }),
    one('the-hosts-wording', [render({
      labels: ['Open', 'Done'],
      values: [180, 99],
      texts: ['3m', '2m'],
      absences: [null, { reason: 'hidden' }],
    })], {
      figures: ['3m', null],
      why: [null, 'hidden'],
      nowhere: ['180', '99', '2m'],
    }),
    one('no-values-no-figures', [render({ labels: ['Open', 'Done'], absences: [{ reason: 'unknown' }, null] })], {
      figures: [null, null],
      why: [null, null],
      partial: [null, null],
    }),
    one('a-gap-figure-not-read', [render({
      labels: ['Not read', 'Also not read'],
      marks: ['gap', 'gap'],
      values: [null, 3],
      absences: [{ reason: 'unread' }, { reason: 'unread' }],
    })], {
      figures: [null, 3],
      why: ['unread', null],
    }),
    one('a-gap-figure-unreadable', [render({
      labels: ['Unreadable', 'Hidden', 'Not known', 'No value'],
      marks: all(4, 'gap'),
      values: nulls(4),
      absences: [{ reason: 'unreadable' }, { reason: 'hidden' }, { reason: 'unknown' }, { reason: 'none' }],
    })], {
      figures: nulls(4),
      why: ['unreadable', 'hidden', 'unknown', 'none'],
    }),
    one('a-figure-of-no-gap-keeps-the-usual-reasons', [render({
      labels: ['Open', 'Done'],
      values: [null, null],
      absences: [{ reason: 'unread' }, { reason: 'unreadable' }],
    })], {
      figures: [null, null],
      why: ['none', 'none'],
    }),
    one('a-missing-label', [render({
      labels: [null, '', 'Late'],
      labelAbsences: [{ reason: 'hidden' }, null, null],
    })], {
      words: [null, null, 'Late'],
      labelWhy: ['hidden', 'none', null],
      shapes: ['fill', 'fill', 'fill'],
      items: 3,
    }),

    one('a-good-link', [render({ labels: three, values: [1, 2, 3], links: [links.good, null, record] })], {
      links: ['https://page.example/orders/open', null, 'https://page.example/orders/7'],
      origins: nulls(3),
      notAllowed: [false, false, false],
      stops: [0, 2],
      bigEnough: [true, true],
      beyondWords: 0,
      noHandle: [true, true],
      words: three,
      figures: [1, 2, 3],
    }),
    one('where-a-link-leads', [render({
      labels: three,
      links: [
        'https://other.example/a',
        { kind: 'address', state: 'resolved', origin: 'https://page.example', href: 'https://page.example/b' },
        { ...record, flag: 'text-names-another-address' },
      ],
    })], {
      links: ['https://other.example/a', 'https://page.example/b', 'https://page.example/orders/7'],
      origins: ['https://other.example', 'https://page.example', null],
      misnamed: [false, false, true],
      stops: [0, 1, 2],
    }),
    one('a-refused-link', [render({
      labels: ['Open', 'Done', 'Late', 'Old'],
      links: [false, links.refused, { kind: 'address', state: 'refused', reason: 'policy' }, { kind: 'address', state: 'absent' }],
    })], {
      links: nulls(4),
      notAllowed: [true, true, true, false],
      words: ['Open', 'Done', 'Late', 'Old'],
      stops: [],
    }),
    one('no-link-on-a-hidden-label', [render({
      labels: [null, null],
      labelAbsences: [{ reason: 'hidden' }, { reason: 'hidden' }],
      links: ['https://other.example/secret', false],
    })], {
      words: [null, null],
      links: [null, null],
      origins: [null, null],
      notAllowed: [false, false],
      stops: [],
      nowhere: ['https://other.example'],
    }),
    one('a-hidden-label-that-was-given', [render({
      labels: ['Night orders', 'Held orders'],
      labelAbsences: [{ reason: 'hidden' }, { hidden: true }],
      links: ['https://other.example/secret', '/held'],
    })], {
      words: [null, null],
      labelWhy: ['hidden', 'hidden'],
      links: [null, null],
      origins: [null, null],
      notAllowed: [false, false],
      stops: [],
      nowhere: ['Night orders', 'Held orders', 'https://other.example', 'https://page.example/held', '/held'],
    }),

    one('room-for-all', [render({ labels: three }, { room: 'all' })], {
      lines: [[0, 1, 2]],
      together: [true, true, true],
      seen: true,
      sideways: false,
    }),
    one('entries-wrap', [render({ labels: three }, { room: 'all' }), note('lines'), room(2)], {
      noted: { lines: [[0, 1, 2]] },
      lines: [[0, 1], [2]],
      together: [true, true, true],
      seen: true,
      sideways: false,
    }),
    one('one-entry-a-line', [render({ labels: three, values: [1, 2, 3] }, { room: 1 })], {
      lines: [[0], [1], [2]],
      together: [true, true, true],
      sideways: false,
    }),
    one('a-very-long-word', [render({ labels: [`${longWord} rows`, 'Done'] }, { room: 'word' })], {
      lines: [[0], [1]],
      together: [true, true],
      seen: true,
      sideways: false,
    }),
    one('forced-colours-in-the-dark', [
      render({ labels: ['Sold', 'Plan', 'Peak', 'Dip'], marks: ['line', 'line', 'point', 'point'] }),
      note('surface', 'colour', 'numbers', 'readable'),
      forcedDark,
    ], {
      noted: {
        surface: 'light',
        colour: ['series-1', 'series-2', 'series-3', 'series-4'],
        numbers: [1, 2, 3, 4],
        readable: all(4, true),
      },
      surface: 'dark',
      colour: nulls(4),
      shapes: ['line', 'line', 'point', 'point'],
      numbers: [1, 2, 3, 4],
      readable: all(4, true),
      alike: places(4),
    }),

    one('a-list-set-anew', [render({ labels: three }), note('words', 'items'), set('labels', ['New', 'Sent'])], {
      noted: { words: three, items: 3 },
      words: ['New', 'Sent'],
      items: 2,
      inPlace: true,
      redraws: 1,
    }),
    one('a-shape-set-anew', [
      render({ labels: ['Sold', 'Plan'], marks: ['line', 'fill'] }), note('shapes', 'numbers'),
      set('marks', ['line', 'line']),
    ], {
      noted: { shapes: ['line', 'fill'], numbers: [null, null] },
      shapes: ['line', 'line'],
      numbers: [1, 2],
      names: [numbered(0, 'line'), numbered(1, 'line')],
    }),
    one('several-changes-in-one-turn', [
      render({ labels: three }), note('words'),
      together(set('labels', ['New', 'Sent']), set('values', [1, 2])),
    ], {
      noted: { words: three },
      words: ['New', 'Sent'],
      figures: [1, 2],
      redraws: 1,
    }),
    one('two-changes-in-two-turns', [
      render({ labels: three }), note('words'), set('labels', ['New', 'Sent']), set('values', [1, 2]),
    ], {
      noted: { words: three },
      words: ['New', 'Sent'],
      figures: [1, 2],
      redraws: 2,
    }),
    one('the-focus-stays-with-its-key', [
      linked({ keys: ['kq-17', 'kq-18'] }), focus(1), note('focus'),
      together(set('labels', ['Shut', 'Open']), set('links', ['/shut', '/open']), set('keys', ['kq-18', 'kq-17'])),
    ], {
      noted: { focus: 1 },
      focus: 0,
      words: ['Shut', 'Open'],
      nowhere: ['kq-17', 'kq-18'],
    }),
    one('without-keys-the-same-link-and-name', [
      linked(), focus(1), note('focus'),
      together(set('labels', ['Done', 'Open']), set('links', ['/done', '/open'])),
    ], {
      noted: { focus: 1 },
      focus: 0,
      words: ['Done', 'Open'],
    }),
    one('a-gone-record-leaves-the-focus-on-the-part', [
      linked(), focus(1), note('focus'),
      together(set('labels', ['Done', 'Open']), set('links', ['/other', '/open'])),
    ], {
      noted: { focus: 1 },
      focus: 'part',
      words: ['Done', 'Open'],
    }),
    one('the-same-link-alone-when-one-entry-has-it', [
      linked(), focus(1), note('focus'), set('labels', ['Open', 'Closed']),
    ], {
      noted: { focus: 1 },
      focus: 1,
      words: ['Open', 'Closed'],
    }),
    one('a-link-refused-anew', [linked(), focus(0), note('links', 'focus', 'stops'), set('links', [false, '/done'])], {
      noted: { links: ['https://page.example/open', 'https://page.example/done'], focus: 0, stops: [0, 1] },
      links: [null, 'https://page.example/done'],
      notAllowed: [true, false],
      stops: [1],
      focus: 'part',
    }),
    one('markup-is-text', [render({
      labels: ['<b>Open</b>', '<img src=x>'],
      values: ['<i>4</i>', 5],
    }, { attributes: { label: '<u>Key</u>' } })], {
      name: '<u>Key</u>',
      words: ['<b>Open</b>', '<img src=x>'],
      figures: ['<i>4</i>', 5],
      noElement: ['b', 'i', 'img', 'u'],
    }),

    // A hidden label takes the tone with it (RV-2): the entry shows the sign of an entry without a tone.
    one('a-hidden-label-takes-the-tone-of-a-fill', [render({
      labels: [null, 'Zed clinic', 'Late', 'Yew ward'],
      labelAbsences: [{ reason: 'unknown' }, { reason: 'hidden' }, null, { reason: 'hidden' }],
      tones: ['warning', 'error', null, 'success'],
      series: [null, null, null, 5],
    })], {
      words: [null, null, 'Late', null],
      labelWhy: ['unknown', 'hidden', null, 'hidden'],
      shapes: ['fill', 'fill', 'fill', 'fill'],
      colour: ['warning', 'series-2', 'series-3', 'series-5'],
      names: [n('fill', { tone: 'warning', pattern: 0 }), plain(1), plain(2), n('fill', { series: 4, pattern: 3 })],
      nowhere: ['error', 'success', 'Zed clinic', 'Yew ward'],
    }),
    one('a-hidden-label-takes-the-tone-of-a-glyph', [render({
      labels: ['Zed clinic', null, 'Late'],
      labelAbsences: [{ reason: 'hidden' }, { reason: 'unknown' }, null],
      marks: ['glyph', 'glyph', 'glyph'],
      tones: ['error', 'warning', 'success'],
    })], {
      words: [null, null, 'Late'],
      shapes: [null, 'glyph', 'glyph'],
      colour: [null, 'warning', 'success'],
      names: [none, glyph('warning'), glyph('success')],
      nowhere: ['error'],
    }),

    // A sign of the page's own on a fill or band (CK-3, CK-5, CK-10).
    one('own-signs-stand-for-the-patterns', [
      render({ labels: three, marks: ['fill', 'band', 'fill'], signs: ['✓', '✗', '!'] }),
    ], {
      own: ['✓', '✗', '!'],
      ground: [0, 1, 0],
      numbers: nulls(3),
      alike: places(3),
      names: [own(0, '✓'), own(1, '✗', 'band'), own(2, '!')],
      signsTold: 0,
      wordsTold: all(3, true),
      together: all(3, true),
      warned: false,
    }),
    one('no-own-sign-is-no-fault', [render({ labels: nine.slice(0, 4), signs: [null, '✓'] })], {
      own: [null, '✓', null, null],
      alike: places(4),
      numbers: nulls(4),
      names: [plain(0), own(1, '✓'), plain(2), plain(3)],
      warned: false,
    }),
    one('the-other-entries-keep-their-place', [render({
      labels: ten, signs: [null, '✓', null, null, null, null, null, null, '✗', null],
    })], {
      own: [null, '✓', ...nulls(6), '✗', null],
      numbers: [...nulls(9), 10],
      alike: places(10),
      names: [plain(0), own(1, '✓'), plain(2), plain(3), plain(4), plain(5), plain(6), plain(7), own(8, '✗'), plain(9)],
      warned: false,
    }),
    one('two-entries-with-one-own-sign', [
      render({ labels: three, marks: ['fill', 'band', 'fill'], signs: ['✓', '✓', '✗'] }),
    ], {
      own: [null, null, '✗'],
      numbers: nulls(3),
      alike: places(3),
      names: [plain(0), plain(1, 'band'), own(2, '✗')],
      warned: true,
    }),
    one('two-entries-with-one-own-sign-keep-their-numbers', [render({
      labels: ten, signs: [...nulls(8), '✓', '✓'],
    })], {
      own: nulls(10),
      numbers: [...nulls(8), 9, 10],
      names: places(10).map((place) => plain(place)),
      warned: true,
    }),
    unused('an-empty-own-sign', ''),
    unused('an-own-sign-of-blanks', '  '),
    unused('an-own-sign-of-three-characters', 'abc'),
    one('one-or-two-characters-as-a-reader-sees-them', [
      render({ labels: three, signs: ['e\u0301a\u0301', '\u2714\uFE0F\u2714\uFE0F', '\u{1F44D}\u{1F44D}'] }),
    ], {
      own: ['e\u0301a\u0301', '\u2714\uFE0F\u2714\uFE0F', '\u{1F44D}\u{1F44D}'],
      numbers: nulls(3),
      warnings: 0,
    }),
    one('an-own-sign-on-another-shape-is-ignored', [render({
      labels: ['Trend', 'Plan', 'Guess', 'Seen', 'State', 'Lost'],
      marks: ['line', 'dashed', 'dotted', 'point', 'glyph', 'gap'],
      tones: [null, null, null, null, 'success', null],
      absences: [null, null, null, null, null, { reason: 'hidden' }],
      signs: ['a', 'b', 'c', 'd', 'e', 'f'],
    })], {
      own: nulls(6),
      shapes: ['line', 'dashed', 'dotted', 'point', 'glyph', 'gap'],
      numbers: nulls(6),
      names: [n('line', { series: 0 }), n('dashed', { series: 1 }), n('dotted', { series: 2 }), n('point', { series: 3 }),
        glyph('success'), gap('hidden')],
      warnings: 6,
    }),
    one('an-ignored-sign-is-no-second-sign', [
      render({ labels: ['Sold', 'Plan'], marks: ['fill', 'line'], signs: ['✓', '✓'] }),
    ], {
      own: ['✓', null],
      names: [own(0, '✓'), n('line', { series: 1 })],
      warnings: 1,
    }),
    one('own-signs-can-be-read', [render({
      labels: [...ten, 'Fern'],
      tones: ['neutral', 'info', 'success', 'warning', 'error'],
      series: [...nulls(5), 1, 2, 3, 4, 5, 6],
      signs: [...'ABCDEFGHIJK'],
    })], {
      own: [...'ABCDEFGHIJK'],
      numbers: nulls(11),
      readable: all(11, true),
    }),
    one('own-signs-in-forced-colours', [signed(), note('own', 'colour'), forced], {
      noted: { own: ['✓', '✗', '!'], colour: ['series-1', 'series-2', 'series-3'] },
      colour: nulls(3),
      own: ['✓', '✗', '!'],
      readable: all(3, true),
      alike: places(3),
      surface: 'light',
    }),
    one('own-signs-in-forced-colours-in-the-dark', [signed(), note('own', 'surface'), forcedDark], {
      noted: { own: ['✓', '✗', '!'], surface: 'light' },
      surface: 'dark',
      own: ['✓', '✗', '!'],
      readable: all(3, true),
      alike: places(3),
    }),
    one('own-signs-that-come', [
      render({ labels: ['Open', 'Done'] }), note('own', 'names'), set('signs', ['✓', '✗']),
    ], {
      noted: { own: [null, null], names: [plain(0), plain(1)] },
      own: ['✓', '✗'],
      names: [own(0, '✓'), own(1, '✗')],
      inPlace: true,
      redraws: 1,
    }),
    one('own-signs-taken-away', [signed(), note('own'), set('signs', [])], {
      noted: { own: ['✓', '✗', '!'] },
      own: nulls(3),
      names: [plain(0), plain(1), plain(2)],
      redraws: 1,
    }),

    // A hidden label takes the own sign with it (CK-2, RV-2).
    one('a-hidden-label-has-no-own-sign', [render({
      labels: ['Zed clinic', 'Yew ward', null, 'Open'],
      labelAbsences: [{ reason: 'hidden' }, { hidden: true }, { reason: 'unknown' }, null],
      signs: ['✓', '✗', '!', '✓'],
    })], {
      own: [null, null, '!', '✓'],
      numbers: nulls(4),
      names: [plain(0), plain(1), own(2, '!'), own(3, '✓')],
      warned: false,
      warnings: 0,
      nowhere: ['✗', 'Zed clinic', 'Yew ward'],
    }),
    one('a-hidden-ninth-entry-keeps-its-number', [render({
      labels: ten,
      labelAbsences: [...nulls(8), { reason: 'hidden' }, null],
      signs: [...nulls(8), '✓'],
    })], {
      own: nulls(10),
      numbers: [...nulls(8), 9, 10],
      names: places(10).map((place) => plain(place)),
      warned: false,
      nowhere: ['✓'],
    }),
    one('a-label-hidden-later-takes-the-own-sign', [
      render({ labels: ['Open', 'Done'], signs: ['✓', '✗'] }), note('own', 'names'),
      set('labelAbsences', [{ reason: 'hidden' }, null]),
    ], {
      noted: { own: ['✓', '✗'], names: [own(0, '✓'), own(1, '✗')] },
      own: [null, '✗'],
      names: [plain(0), own(1, '✗')],
      nowhere: ['✓', 'Open'],
      redraws: 1,
    }),

    // An own sign that another entry shows as its number is the same sign (CK-3).
    one('an-own-sign-that-a-fill-shows-as-its-number', [
      render({ labels: nine, marks: ['fill', 'band'], signs: ['✓', '9'] }),
    ], {
      own: ['✓', ...nulls(8)],
      numbers: [...nulls(8), 9],
      names: [own(0, '✓'), plain(1, 'band'), ...[2, 3, 4, 5, 6, 7, 8].map((place) => plain(place))],
      warned: true,
    }),
    one('an-own-sign-that-a-line-or-point-shows-as-its-number', [render({
      labels: ['A plan', 'A cap', 'Open', 'Done', 'A peak', 'A dip'],
      marks: ['line', 'line', 'fill', 'band', 'point', 'point'],
      signs: [null, null, '2', '6'],
    })], {
      own: nulls(6),
      numbers: [1, 2, null, null, 5, 6],
      names: [numbered(0, 'line'), numbered(1, 'line'), plain(2), plain(3, 'band'), numbered(4, 'point'),
        numbered(5, 'point')],
      warned: true,
    }),
    one('a-number-that-no-entry-shows-is-an-own-sign', [
      render({ labels: ['Open', 'Plan'], marks: ['fill', 'line'], signs: ['2'] }),
    ], {
      own: ['2', null],
      names: [own(0, '2'), n('line', { series: 1 })],
      warned: false,
    }),
    one('an-entry-may-give-its-own-number-as-its-sign', [
      render({ labels: nine, signs: [...nulls(8), '9'] }),
    ], {
      own: [...nulls(8), '9'],
      names: [...places(8).map((place) => plain(place)), own(8, '9')],
      warned: false,
    }),
    one('a-number-that-comes-with-a-sign-not-used-counts', [
      render({ labels: ten, signs: ['9', ...nulls(7), '10'] }),
    ], {
      own: nulls(10),
      numbers: [...nulls(8), 9, 10],
      names: places(10).map((place) => plain(place)),
      warned: true,
    }),

    // A name by reference (CK-1).
    one('a-name-by-reference', [referred({ 'aria-labelledby': 'stock' }, [heading])], {
      list: true,
      name: 'Stock',
      nameSeen: true,
      items: 3,
      warnings: 0,
    }),
    one('the-label-wins-over-a-reference', [referred({ label: name, 'aria-labelledby': 'stock' }, [heading])], {
      name,
      nameSeen: true,
      warnings: 0,
    }),
    one('a-reference-to-no-element', [referred({ 'aria-labelledby': 'gone' }, [heading])], {
      name: null,
      nameSeen: false,
      warnings: 1,
    }),
    one('a-reference-to-an-element-without-words', [
      referred({ 'aria-labelledby': 'stock' }, [{ id: 'stock', words: '   ' }]),
    ], {
      name: null,
      warnings: 1,
    }),
    one('a-reference-to-several-elements', [
      referred({ 'aria-labelledby': 'by gone blank stock' }, [heading, { id: 'by', words: 'by site' },
        { id: 'blank', words: ' ' }]),
    ], {
      name: 'by site Stock',
      warnings: 0,
    }),
    one('a-reference-in-the-parts-own-tree', [
      referred({ 'aria-labelledby': 'stock' }, [{ id: 'stock', words: 'Elsewhere', in: 'document' }, heading],
        { tree: 'shadow' }),
    ], {
      name: 'Stock',
      warnings: 0,
    }),
    one('a-reference-in-a-shadow-tree-alone', [
      referred({ 'aria-labelledby': 'stock' }, [heading], { tree: 'shadow' }),
    ], {
      name: 'Stock',
      warnings: 0,
    }),
    one('a-reference-into-another-tree', [
      referred({ 'aria-labelledby': 'stock' }, [{ ...heading, in: 'document' }], { tree: 'shadow' }),
    ], {
      name: null,
      warnings: 1,
    }),
    one('a-heading-that-comes-in-the-same-turn', [
      together(referred({ 'aria-labelledby': 'stock' }, []), put(heading)),
    ], {
      name: 'Stock',
      warnings: 0,
    }),
    one('a-reference-that-changes', [
      referred({ 'aria-labelledby': 'stock' }, [heading, { id: 'sales', words: 'Sales' }]), note('name'),
      change({ 'aria-labelledby': 'sales' }),
    ], {
      noted: { name: 'Stock' },
      name: 'Sales',
    }),
    one('a-reference-that-comes-later', [
      referred({}, [heading]), note('name'), change({ 'aria-labelledby': 'stock' }),
    ], {
      noted: { name: null },
      name: 'Stock',
    }),
    one('a-reference-taken-away', [
      referred({ 'aria-labelledby': 'stock' }, [heading]), note('name'), change({ 'aria-labelledby': null }),
    ], {
      noted: { name: 'Stock' },
      name: null,
    }),
    one('a-reference-that-comes-to-lead-nowhere', [
      referred({ 'aria-labelledby': 'stock' }, [heading]), note('name'), change({ 'aria-labelledby': 'gone' }),
    ], {
      noted: { name: 'Stock' },
      name: null,
    }),
    one('a-label-taken-away-leaves-the-reference', [
      referred({ label: name, 'aria-labelledby': 'stock' }, [heading]), note('name'), change({ label: null }),
    ], {
      noted: { name },
      name: 'Stock',
    }),
    one('a-label-that-comes-later-wins', [
      referred({ 'aria-labelledby': 'stock' }, [heading]), note('name'), change({ label: name }),
    ], {
      noted: { name: 'Stock' },
      name,
      nameSeen: true,
    }),
  ],
};
