/**
 * Behavioral conformance vectors for the announcer of Live Region Status: moves and commits that wait.
 * Steps and keys: `live-region-status-harness-contract.md`.
 */
import type { ConformanceVectorSuite } from './schema.js';

const contract = '@webeverything/live-region-status';

type Send = {
  do: 'send'; atMs: number; kind: string; message: string; tag?: string; lang?: string; cancelable?: false;
  from?: string;
};

const send = (atMs: number, kind: string, message: string, tag?: string): Send =>
  ({ do: 'send', atMs, kind, message, ...(tag ? { tag } : {}) });

const inLanguage = (lang: string, one: Send): Send => ({ ...one, lang });
const count = (atMs: number, message = '3 results') => send(atMs, 'count', message);
const notCancelable = (one: Send): Send => ({ ...one, cancelable: false });
const fromSource = (from: string, one: Send): Send => ({ ...one, from });
const move = (atMs: number, message: string) => send(atMs, 'move', message, 'grab');
const commit = (atMs: number, message: string, tag: string) => send(atMs, 'commit', message, tag);

/**
 * One case. `notAfter` and `notBefore` give, for a message, the latest and earliest time it may be written.
 * The clock runs to `untilMs`, well past the last send, and the region may be written once for each send.
 */
const spoken = (
  id: string,
  sends: Send[],
  said: string[] | undefined,
  { notAfter, notBefore, pauseMs = 1000, lostAfter, commitsSaid, saidIn, cancelled, pageRegion, region }: {
    /** The page has an empty region of its own, which it names to the announcer. */
    pageRegion?: true;
    /** What is read of the regions, besides what is written. */
    region?: {
      regions?: number; intoPageRegion?: boolean; toldAs?: string[]; focusMoved?: boolean; madeElements?: string[];
    };
    /** For each send, whether its event is cancelled. */
    cancelled?: boolean[];
    notAfter?: Record<string, number>; notBefore?: Record<string, number>; pauseMs?: number; lostAfter?: number;
    /** The commits as they are written, among whatever else is written. */
    commitsSaid?: string[];
    /** The language of each text written; `null`: none. */
    saidIn?: (string | null)[];
  } = {},
) => {
  const expect = {
    ...(said ? { said } : {}), ...(notAfter ? { late: [] } : {}), ...(notBefore ? { early: [] } : {}),
    ...(commitsSaid ? { commitsSaid } : {}), ...(saidIn ? { saidIn } : {}), ...(cancelled ? { cancelled } : {}),
    ...region,
  };
  return {
    id: `live-region-status/${id}`,
    contract,
    steps: [{
      do: 'mount', pauseMs, ...(lostAfter ? { lostAfter } : {}), ...(pageRegion ? { pageRegion } : {}),
      untilMs: Math.max(...sends.map((one) => one.atMs)) + 20000, maxWrites: sends.length,
      ...(notAfter ? { notAfter } : {}), ...(notBefore ? { notBefore } : {}),
    }, ...sends],
    expect: { ...expect, matchers: Object.fromEntries(Object.keys(expect).map((key) => [key, 'deep-equal' as const])) },
    observeVia: Object.keys(expect),
  };
};

export const liveRegionStatusSuite: ConformanceVectorSuite = {
  standard: 'live-region-status',
  contract,
  vectors: [
    spoken('move/kept-after-a-count', [move(0, 'Milk at 2'), count(0)], ['3 results', 'Milk at 2'],
      { notBefore: { 'Milk at 2': 1150 } }),
    spoken('move/passed-by-a-count-once', [move(0, 'Milk at 2'), count(0), count(500, '5 results')],
      ['3 results', 'Milk at 2', '5 results'], { notAfter: { 'Milk at 2': 1150 } }),
    spoken('move/behind-a-commit',
      [count(0), move(0, 'Milk at 2'), commit(0, 'B dropped', 'b'), count(500, '5 results')],
      ['3 results', 'B dropped', 'Milk at 2', '5 results'], { lostAfter: 3, notAfter: { 'B dropped': 1150, 'Milk at 2': 2150 } }),
    spoken('move/latest-position', [move(0, 'Milk at 2'), count(0), move(500, 'Milk at 3')], ['3 results', 'Milk at 3']),
    spoken('move/later-position-keeps-the-pause', [count(0), move(0, 'Milk at 2'), move(1100, 'Milk at 3')],
      ['3 results', 'Milk at 3'], { notAfter: { 'Milk at 3': 1150 } }),
    spoken('move/replaced-by-its-commit',
      [move(0, 'Milk at 2'), count(0), send(500, 'move', '', 'grab'), commit(500, 'Milk dropped at 2', 'drop')],
      ['3 results', 'Milk dropped at 2']),
    spoken('move/replaced-by-its-cancel',
      [move(0, 'Milk at 2'), count(0), send(500, 'move', '', 'grab'), count(500, '5 results'), commit(500, 'Move cancelled, Milk at 1', 'drop')],
      ['3 results', 'Move cancelled, Milk at 1', '5 results']),
    spoken('move/with-no-tag',
      [count(0), send(0, 'move', 'Milk at 2'), send(500, 'move', 'Milk at 3')], ['3 results', 'Milk at 3']),
    spoken('move/older-first',
      [count(0), send(0, 'move', 'Milk at 2', 'one'), send(0, 'move', 'Eggs at 4', 'two')], ['3 results', 'Milk at 2', 'Eggs at 4']),
    spoken('move/before-another-kind', [move(0, 'Milk at 2'), count(0), send(500, 'hint', 'Press space to drop')],
      undefined, { notAfter: { 'Milk at 2': 1150 } }),
    spoken('commit/next-after-one-written', [commit(0, 'A dropped', 'a'), commit(0, 'B dropped', 'b'), count(1100, '5 results')],
      ['A dropped', '5 results', 'B dropped'], { notAfter: { 'B dropped': 2150 } }),
    spoken('commit/result-not-lost',
      [send(0, 'loading', 'Loading', 'search'), commit(0, 'A dropped', 'a'), send(500, 'count', '5 results', 'search')],
      ['Loading', 'A dropped', '5 results']),
    spoken('commit/taken-back', [count(0), commit(0, 'A dropped', 'a'), commit(500, '', 'a')], ['3 results']),
    spoken('commit/take-back-clears-the-mark',
      [count(0), commit(0, 'A dropped', 'a'), commit(500, '', 'a'), count(600, '5 results'), commit(700, 'B dropped', 'b')],
      ['3 results', '5 results', 'B dropped']),
    spoken('commit/take-back-keeps-the-pause',
      [count(0), commit(0, 'A dropped', 'a'), commit(500, '', 'a'), count(600, '5 results')],
      ['3 results', '5 results'], { notBefore: { '5 results': 1150 } }),
    spoken('commit/ends-a-move-in-its-own-turn', [
      count(0), move(0, 'Eggs at 2'), commit(200, 'Move undone, Milk is back at 2', 'undo'),
      send(500, 'move', '', 'grab'), commit(500, 'Eggs dropped at 1', 'drop'),
    ], ['3 results', 'Move undone, Milk is back at 2', 'Eggs dropped at 1']),
    spoken('text/longest-waiting-first', [
      send(0, 'count', '5 results', 'files'), send(0, 'count', '9 items', 'cart'),
      send(400, 'count', '6 results', 'files'), send(500, 'count', '10 items', 'cart'),
    ], ['9 items', '6 results', '10 items']),
    spoken('error/each-tag-is-said', [
      send(0, 'error', 'Not saved', 'save'), send(0, 'error', 'Offline', 'net'), send(0, 'error', 'Still not saved', 'save'),
    ], ['Offline', 'Still not saved']),
    spoken('commit/passed-by-a-count-once', [count(0), commit(0, 'A dropped', 'a'), count(500, '5 results')],
      ['3 results', 'A dropped', '5 results'], { notBefore: { 'A dropped': 1150 } }),
    spoken('commit/passed-by-a-loading-once',
      [send(0, 'loading', 'Loading'), commit(0, 'A dropped', 'a'), send(500, 'loading', 'Searching')],
      ['Loading', 'A dropped', 'Searching']),
    spoken('commit/each-oldest-first',
      [count(0), commit(0, 'A dropped', 'a'), commit(0, 'B dropped', 'b'), count(500, '5 results'), count(1500, '7 results')],
      ['3 results', 'A dropped', 'B dropped', '7 results'], { lostAfter: 3, notAfter: { 'A dropped': 1150, 'B dropped': 2150 } }),
    spoken('commit/error-starts-the-pause-again', [count(0), commit(0, 'A dropped', 'a'), send(600, 'error', 'Not saved')],
      ['3 results', 'Not saved', 'A dropped'], { notAfter: { 'A dropped': 1750 }, notBefore: { 'A dropped': 1750 } }),
    spoken('commit/error-goes-first-when-due', [count(0), commit(0, 'A dropped', 'a'), send(1100, 'error', 'Not saved')],
      ['3 results', 'Not saved', 'A dropped'], { notAfter: { 'A dropped': 2150 }, notBefore: { 'A dropped': 2150 } }),
    spoken('commit/second-error-leaves-the-pause',
      [count(0), commit(0, 'A dropped', 'a'), send(600, 'error', 'Not saved', 'save'), send(1700, 'error', 'Offline', 'net')],
      ['3 results', 'Not saved', 'Offline', 'A dropped'], { notAfter: { 'A dropped': 2000 }, notBefore: { 'A dropped': 1850 } }),
    spoken('commit/error-that-begins-a-pause-is-not-counted',
      [send(0, 'error', 'Not saved', 'save'), commit(0, 'A dropped', 'a'), send(850, 'error', 'Offline', 'net')],
      ['Not saved', 'Offline', 'A dropped'], { notAfter: { 'A dropped': 2000 }, notBefore: { 'A dropped': 2000 } }),
    spoken('text/window-from-the-last-message', [count(0), count(100, '5 results')],
      ['5 results'], { notBefore: { '5 results': 250 } }),
    spoken('commit/first-one-moves-the-window', [count(0), commit(100, 'A dropped', 'a')],
      undefined, { notBefore: { '3 results': 250 } }),
    spoken('commit/window-held', [commit(0, 'A dropped', 'a'), count(100), commit(100, 'B dropped', 'b')],
      undefined, { notAfter: { '3 results': 150, 'A dropped': 1150 } }),
    spoken('move/window-held', [move(0, 'Milk at 2'), count(100), move(100, 'Milk at 3')],
      undefined, { notAfter: { '3 results': 150, 'Milk at 3': 1150 } }),
    spoken('error/window-held',
      [send(0, 'error', 'Not saved', 'save'), count(100), send(100, 'error', 'Offline', 'net')],
      ['Not saved', 'Offline', '3 results'], { notAfter: { 'Not saved': 150, '3 results': 1300 } }),
    // A name that somebody typed is said as it stands; it never becomes an element.
    spoken('text/markup-is-said-as-words', [
      count(0, '3 results for <b>milk</b> &amp; <i>'), commit(0, '<img src="x"> dropped', 'a'), send(1500, 'error', '<p>Not saved'),
    ], ['3 results for <b>milk</b> &amp; <i>', '<img src="x"> dropped', '<p>Not saved'], { region: { madeElements: [] } }),
    spoken('text/empty-with-no-tag-does-nothing',
      [count(0), send(0, 'move', 'Milk at 2'), count(500, '5 results'), send(700, 'move', ''), send(700, 'count', '')],
      ['3 results', 'Milk at 2', '5 results']),
    spoken('commit/later-messages-leave-the-pause', [count(0), commit(0, 'A dropped', 'a'), count(1100, '5 results')],
      ['3 results', 'A dropped', '5 results'], { notAfter: { 'A dropped': 1150 } }),
    spoken('commit/replaced-goes-behind',
      [count(0), commit(0, 'A at 2', 'a'), commit(0, 'B dropped', 'b'), commit(500, 'A at 4', 'a')],
      ['3 results', 'B dropped', 'A at 4']),
    spoken('error/with-no-tag-each-is-said', [send(0, 'error', 'Not saved'), send(0, 'error', 'Offline')],
      ['Not saved', 'Offline']),
    spoken('error/waiting-errors-a-window-apart',
      [send(0, 'error', 'Not saved', 'save'), send(0, 'error', 'Offline', 'net')],
      ['Not saved', 'Offline'], { notAfter: { 'Not saved': 150, Offline: 300 }, notBefore: { Offline: 300 } }),
    spoken('error/taken-back', [count(0), send(0, 'error', 'Not saved', 'save'), send(100, 'error', '', 'save')],
      ['3 results']),
    spoken('move/older-keeps-its-place', [
      count(0), send(0, 'move', 'Milk at 2', 'one'), send(0, 'move', 'Eggs at 4', 'two'),
      send(500, 'move', 'Milk at 3', 'one'),
    ], ['3 results', 'Milk at 3', 'Eggs at 4']),
    spoken('commit/written-is-not-taken-back', [commit(0, 'A dropped', 'a'), commit(500, '', 'a')], ['A dropped']),
    spoken('text/taken-back',
      [send(0, 'count', '5 results', 'files'), send(0, 'count', '9 items', 'cart'), send(400, 'count', '', 'files')],
      ['9 items']),
    spoken('commit/shorter-pause', [count(0), commit(0, 'A dropped', 'a')],
      undefined, { pauseMs: 400, notAfter: { 'A dropped': 550 } }),
    spoken('commit/longer-pause', [count(0), commit(0, 'A dropped', 'a')],
      undefined, { pauseMs: 3000, notBefore: { 'A dropped': 3150 } }),
    spoken('text/result-replaces-a-waiting-loading', [
      send(0, 'loading', 'Loading', 'search'), send(0, 'error', 'Not saved', 'save'), send(500, 'count', '5 results', 'search'),
    ], ['Not saved', '5 results']),
    spoken('commit/goes-before-a-lost-text', [
      send(0, 'error', 'Not saved', 'save'), send(0, 'count', '9 items', 'cart'), commit(0, 'A dropped', 'a'),
      send(500, 'count', '5 results', 'files'),
    ], ['Not saved', 'A dropped', '9 items', '5 results']),
    spoken('move/goes-before-a-lost-text', [
      send(0, 'error', 'Not saved', 'save'), send(0, 'count', '9 items', 'cart'), move(0, 'Milk at 2'),
      send(500, 'count', '5 results', 'files'),
    ], ['Not saved', 'Milk at 2', '9 items', '5 results']),
    spoken('commit/lost-text-has-its-turn', [
      send(0, 'loading', 'Loading', 'search'), send(0, 'count', '9 items', 'cart'), send(0, 'count', '2 files', 'files'),
      ...['A', 'B', 'C', 'D', 'E', 'F', 'G'].map((name) => commit(0, `${name} dropped`, name.toLowerCase())),
    ], ['Loading', 'A dropped', 'B dropped', 'C dropped', '9 items', 'D dropped', 'E dropped', 'F dropped', '2 files', 'G dropped'], { lostAfter: 3 }),
    spoken('move/counts-toward-the-turn-of-a-lost-text', [
      send(0, 'loading', 'Loading', 'search'), send(0, 'count', '9 items', 'cart'), commit(0, 'A dropped', 'a'),
      send(0, 'move', 'Milk at 2', 'one'), send(0, 'move', 'Eggs at 4', 'two'), send(0, 'move', 'Tea at 1', 'three'),
    ], ['Loading', 'A dropped', 'Milk at 2', 'Eggs at 4', '9 items', 'Tea at 1'], { lostAfter: 3 }),
    spoken('commit/lost-text-turn-as-set', [
      send(0, 'loading', 'Loading', 'search'), send(0, 'count', '9 items', 'cart'),
      commit(0, 'A dropped', 'a'), commit(0, 'B dropped', 'b'),
    ], ['Loading', 'A dropped', '9 items', 'B dropped'], { lostAfter: 1 }),
    // Ten commits, a pause apart, may go ahead of the lost text.
    spoken('commit/lost-text-has-its-turn-with-nothing-set', [
      send(0, 'loading', 'Loading', 'search'), send(0, 'count', '9 items', 'cart'),
      ...Array.from({ length: 15 }, (_, i) => commit(0, `Row ${i + 1} dropped`, `row-${i + 1}`)),
    ], undefined, {
      notAfter: { '9 items': 11150 }, commitsSaid: Array.from({ length: 15 }, (_, i) => `Row ${i + 1} dropped`),
    }),
    // Moves count toward the turn too, also where nothing is set.
    spoken('move/lost-text-has-its-turn-with-nothing-set', [
      send(0, 'loading', 'Loading', 'search'), send(0, 'count', '9 items', 'cart'),
      ...Array.from({ length: 15 }, (_, i) => send(0, 'move', `Row ${i + 1} at 2`, `row-${i + 1}`)),
    ], undefined, { notAfter: { '9 items': 11150 } }),
    spoken('language/marked-and-not-left-on-the-next',
      [inLanguage('de', count(0, 'Gespeichert')), count(1500, 'Saved')], ['Gespeichert', 'Saved'], { saidIn: ['de', null] }),
    spoken('language/a-waiting-message-keeps-its-own', [
      inLanguage('de', commit(0, 'Abgelegt', 'a')), count(0), inLanguage('fr', count(500, '5 résultats')),
    ], ['3 results', 'Abgelegt', '5 résultats'], { saidIn: [null, 'de', 'fr'] }),
    // In order: a text, one that replaces it while it waits, another, and its take-back.
    spoken('take/each-event-is-cancelled', [
      send(0, 'count', '3 results', 'files'), send(50, 'count', '5 results', 'files'), send(60, 'count', '9 items', 'cart'),
      send(70, 'count', '', 'cart'),
    ], ['5 results'], { cancelled: [true, true, true, true] }),
    spoken('take/an-event-that-cannot-be-cancelled',
      [notCancelable(count(0)), count(1500, '5 results')], ['3 results', '5 results'], { cancelled: [false, true] }),
    // A newer text of a tag has its own language, or none; not that of the text it replaces.
    spoken('language/a-newer-text-keeps-its-own-mark', [
      inLanguage('de', send(0, 'count', '3 Treffer', 'files')), send(50, 'count', '4 results', 'files'),
      send(60, 'count', '9 items', 'cart'), inLanguage('fr', send(70, 'count', '9 articles', 'cart')),
    ], ['9 articles', '4 results'], { saidIn: ['fr', null] }),
    spoken('take/an-event-of-each-kind-is-cancelled', [
      send(0, 'error', 'Not saved', 'save'), send(0, 'loading', 'Loading', 'search'), send(0, 'count', '9 items', 'cart'),
      commit(0, 'A dropped', 'a'), move(0, 'B at 2'),
    ], undefined, { cancelled: [true, true, true, true, true] }),
    // Errors take their place by precedence, not by interrupting; the region never takes the focus.
    spoken('region/errors-stay-polite-and-focus-stays', [send(0, 'error', 'Not saved', 'save'), count(0)],
      undefined, { region: { toldAs: ['polite', 'polite'], focusMoved: false } }),
    spoken('region/two-sources-share-one', [
      fromSource('first', send(0, 'count', '3 results', 'files')), fromSource('second', send(1500, 'count', '9 items', 'cart')),
    ], ['3 results', '9 items'], { region: { regions: 1 } }),
    spoken('region/the-page-gives-the-region', [count(0)], ['3 results'],
      { pageRegion: true, region: { regions: 1, intoPageRegion: true } }),
    spoken('commit/errors-do-not-count-toward-a-lost-text', [
      send(0, 'error', 'Not saved', 'save'), send(0, 'count', '9 items', 'cart'),
      commit(0, 'A dropped', 'a'), commit(0, 'B dropped', 'b'), commit(0, 'C dropped', 'c'),
    ], ['Not saved', 'A dropped', 'B dropped', '9 items', 'C dropped'], { lostAfter: 2 }),
    spoken('text/loading-goes-before-a-count-sent-first',
      [send(0, 'count', '9 items', 'cart'), send(0, 'loading', 'Loading', 'search')], ['Loading', '9 items']),
  ],
};
