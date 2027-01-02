/**
 * Behavioral conformance vectors for the detail panel (rules DP-1 to DP-12 on the master-detail block page).
 * Steps, keys and the faulty samples: `detail-panel-harness-contract.md`.
 */
import { same, takeOver } from './observed.js';
import type { ConformanceVectorSuite } from './schema.js';

const contract = '@webeverything/detail-panel';
const page = (width: number, more: Record<string, unknown> = {}) => ({ do: 'render', width, ...more });
const choose = (row: string, using = 'click') => ({ do: 'choose', row, with: using });
const follow = { do: 'follow' };
const back = { do: 'back' };
const close = (using = 'Close') => ({ do: 'close', with: using });
const resize = (width: number) => ({ do: 'resize', width });

// DP-7: typed text
const type = (text: string, into: 'note' | 'region' | 'filter' = 'note') => ({ do: 'type', into, text });
const keep = { do: 'decide', with: 'keep' };
const discard = { do: 'decide', with: 'discard' };
const saved = { do: 'call', call: 'saved' };
const reload = { do: 'call', call: 'reload' };
const pageSets = { do: 'page-sets', text: 'from the page' };
// DP-9: reading
const reading = (using: 'normal' | 'held' | 'failing') => ({ do: 'reading', with: using });
/** `which`: only the first or the last asked of the reads of the record that still wait for an answer. */
const answerRead = (row: string, using: 'record' | 'changed' | 'failure' | 'nobody' = 'record', which?: 'first' | 'last') =>
  ({ do: 'answer-read', row, with: using, ...(which ? { which } : {}) });
const retry = { do: 'retry' };
const scrollContent = { do: 'scroll-content' };
// DP-3 to DP-6: address and history
const panelBack = { do: 'panel-back' };
const forward = { do: 'forward' };
const reloadPage = { do: 'reload-page' };
const focus = (to: string) => ({ do: 'focus', to });
const dismiss = (by: 'platform-back' | 'screen-reader') => ({ do: 'dismiss', by });
const filtered = type('ab', 'filter');

/** The two cases that cannot grade a part that reads every record when the page opens. */
const NOT_GRADED_AFTER_EVERY_ROW = ['detail-panel/api/load-lifecycle/abort-back-and-forth',
  'detail-panel/api/load-lifecycle/abort-on-the-row-before'];

/** How far a part may read ahead. The cases move so far that this settles every row they ask about. */
const READ_AHEAD_RULE = 'A part reads ahead at most five rows on each side of the row shown and stops the reads '
  + 'of rows farther away, or it has read all the rows when the list is first drawn, before a row is chosen. '
  + 'While no row is shown, it reads nothing else ahead.';

type Step = { do: string; row?: string; record?: string; firstRows?: number };

/**
 * Whether the reads of a case keep the limit. `reads` is every read as it began, in order: its record, the row shown
 * at that moment or `null`, and whether it was still running when the keys were read. A list without a read of each
 * chosen row is not the list of all reads, and the rows named as shown must come in the order of the case's steps.
 */
function keepsTheLimit(reads: unknown, steps: ReadonlyArray<Step>): boolean {
  type Read = { id: string; shown: string | null; running: boolean };
  // A read counts only for a record that has a row in the list.
  const listed = rowsFrom(1, 24);
  // Each read is taken over once, by its place, into a list of our own: what is checked is what is judged, and no method of
  // the driver's list is asked.
  const all: Read[] = [];
  if (!Array.isArray(reads) || !everyPlace(reads, (read: Partial<Read> | null | undefined) => {
    const [id, shown, running] = [read?.id, read?.shown, read?.running];
    if (typeof id !== 'string' || !listed.includes(id) || !(shown === null || typeof shown === 'string') || typeof running !== 'boolean') return false;
    all.push({ id, shown, running });
    return true;
  }) || all.length === 0) return false;
  /** Every record that a step shows: a chosen row, and the record of the page's address. */
  const chosen = steps.flatMap((step) => (step.do === 'choose' ? [step.row!] : step.do === 'render' && step.record ? [step.record] : []));
  /** The row shown at the end. */
  const last = steps.reduce<string | null>((row, step) => (step.do === 'choose' ? step.row! : step.do === 'close' ? null
    : step.do === 'render' && step.record ? step.record : row), null);
  const near = (id: string, row: string | null) => row !== null && Math.abs(Number(id) - Number(row)) <= 5;
  const render = steps.find((step) => step.do === 'render');
  /** The rows of the first drawing of the list: all of them, but in a list that loads page by page. */
  const firstDrawing = rowsFrom(1, render?.firstRows ?? 24);
  const everyRow = (some: Read[]) => firstDrawing.every((id) => some.some((read) => read.id === id));
  /** The reads from the start for as long as no row is named as shown but `opened`. */
  const before = (opened: string | null) => {
    const end = all.findIndex((read) => read.shown !== null && read.shown !== opened);
    return all.slice(0, end < 0 ? all.length : end);
  };
  // On a page opened on a record's address its row counts as shown from the start, so a reading of all the rows is
  // named with that row.
  const onAddress = before(render?.record ?? null);
  const start = render?.record && everyRow(onAddress) ? onAddress : before(null);
  // The reading of all the rows is over with the read that completes it. What comes after it keeps the limit.
  const missing = new Set(firstDrawing);
  const whole = start.findIndex((read) => missing.delete(read.id) && missing.size === 0);
  const drawn = whole < 0 ? start : start.slice(0, whole + 1);
  // Of the reading of all the rows, only the first read of each row is free. A second one counts as any later read.
  const free = new Set<string>();
  const later = all.filter((read, i) => {
    if (i >= drawn.length || free.has(read.id)) return true;
    free.add(read.id);
    return false;
  });
  /** The row shown after each step that changes it. */
  const states = steps.reduce<Array<string | null>>((list, step) => (step.do === 'choose' ? [...list, step.row!]
    : step.do === 'close' ? [...list, null] : step.do === 'render' && step.record ? [...list, step.record] : list), render?.record ? [] : [null]);
  let at = 0;
  if (!all.every((read) => (at = states.indexOf(read.shown, at)) >= 0)) return false;
  // Before a row is shown: nothing, or all the rows.
  return (drawn.length === 0 || (everyRow(drawn) && drawn.every((read) => firstDrawing.includes(read.id))))
    && chosen.every((id) => all.some((read) => read.id === id))
    && later.every((read) => near(read.id, read.shown) && (!read.running || near(read.id, last)));
}
/** The cases whose wrong keys below are what a part that reads farther ahead gets wrong. */
const READ_AHEAD_CASES = /\/(abort-on-another-row|abort-every-older-read|abort-after-a-row-beside(-upward)?|abort-after-a-sort)$/;

/**
 * The judgement of one case from what a driver observed, or `'not-run'` for a case that has not been run. A case that
 * is not graded has not passed, so the run is not green; a wrong `failed` or other key is reported before that.
 * `unlike` names the keys of such a case that differ from what it expects, for the person who looks.
 * `readEveryRowAtOpen`: the part had read records `1` to `24` before the first row was chosen. `message` names the
 * rule on reading ahead where a wrong key is one that a part reading too far gets wrong.
 */
export function judgeDetailPanel(
  given: ConformanceVectorSuite['vectors'][number],
  observed: Readonly<Record<string, unknown>> | 'not-run',
  seen: { readonly readEveryRowAtOpen: boolean },
) {
  const vector = structuredClone(given); // before anything of the driver's is asked
  const expected = vector.expect as Readonly<Record<string, unknown>>;
  /** Whether `abortedReads` cannot be asked of this part. */
  const unasked = seen.readEveryRowAtOpen && NOT_GRADED_AFTER_EVERY_ROW.includes(vector.id);
  // Each key is read once and copied before the next; all below looks at these.
  const got = observed === 'not-run' ? null : new Map<string, unknown>();
  // `failed` alone is asked again and again: before the first key and after each one. One answer that says so is enough, so
  // it is not missed where a key sets it late, and no key takes it back. It counts also where it is inherited. Only a
  // `failed` that is left out or `false` says that nothing failed; one that cannot be read does not.
  let failed = false;
  if (observed !== 'not-run' && got !== null) {
    const ask = () => {
      const word = takeOver(observed, ['failed'], ['failed']).get('failed');
      if (word !== undefined && word !== false) failed = true;
    };
    ask();
    for (const key of vector.observeVia) {
      if (!got.has(key)) got.set(key, takeOver(observed, [key]).get(key));
      ask();
    }
  }
  // An id that the case does not list is wrong also where nothing can be asked.
  const listedOnly = (list: unknown) => Array.isArray(list) && everyPlace(list, (id) => (expected.abortedReads as unknown[]).includes(id));
  const wrong = got === null ? [] : vector.observeVia.filter((key) => {
    if (key === 'readsBegun') return !keepsTheLimit(got.get(key), vector.steps as Step[]);
    return !(key === 'abortedReads' && unasked ? listedOnly(got.get(key)) : same(got.get(key), expected[key]));
  });
  if (failed) wrong.unshift('failed');
  const notGraded = unasked && wrong.length === 0;
  const unlike = notGraded && got !== null
    ? vector.observeVia.filter((key) => key !== 'readsBegun' && !same(got.get(key), expected[key])) : [];
  const tooFar = wrong.includes('readsBegun') || (wrong.includes('abortedReads') && READ_AHEAD_CASES.test(vector.id));
  return {
    id: vector.id, passed: got !== null && !unasked && wrong.length === 0, wrong, notGraded,
    ...(tooFar ? { message: READ_AHEAD_RULE } : {}), ...(unlike.length ? { unlike } : {}),
  };
}

/**
 * Whether every place of a list passes. Each is read by its number, so an empty one gives `undefined` and the list's own
 * iterator is not asked. The length is read once, and the first that fails ends it.
 */
function everyPlace(list: readonly unknown[], passes: (entry: any) => boolean): boolean {
  const { length } = list;
  for (let i = 0; i < length; i += 1) if (!passes(list[i])) return false;
  return true;
}

/** The ids of the rows from one to the other, in that order. */
function rowsFrom(from: number, to: number): string[] {
  return Array.from({ length: Math.abs(to - from) + 1 }, (_, i) => String(from + (to > from ? i : -i)));
}

const chooseEach = (rows: string[]) => rows.map((row) => choose(row));

/** A case given by its steps and what must be seen; `observeVia` is the keys of `expect`, lists compared as lists. */
function graded(id: string, description: string, steps: Array<Record<string, unknown> & { do: string }>, expect: Record<string, unknown>) {
  const lists = Object.keys(expect).filter((key) => Array.isArray(expect[key]));
  return {
    id: `detail-panel/${id}`, contract, description, steps,
    expect: lists.length ? { ...expect, matchers: Object.fromEntries(lists.map((key) => [key, 'deep-equal'])) } : expect,
    observeVia: Object.keys(expect),
  };
}

/** A sheet or a pane with record 2 open and its note changed. */
const typed = (width: number) => [page(width), choose('2'), type('new words')];
const kept = { asked: 1, asking: false, shown: '2', addressRecord: '2', noteText: 'new words' };
const closed = { asked: 1, asking: false, shown: null, addressRecord: null, onPageBefore: false };
/** A way of closing: keep, discard, and one Back more after the discard. */
const closing = (name: string, using: string, width: number) => [
  graded(`unsaved/navigation-outcomes/${name}-keep`, 'DP-7', [...typed(width), close(using), keep], { ...kept, stepsAdded: 1, entriesAdded: 1 }),
  graded(`unsaved/navigation-outcomes/${name}-discard`, 'DP-7, DP-5', [...typed(width), close(using), discard], closed),
  graded(`unsaved/navigation-outcomes/${name}-discard-leaves-no-step`, 'DP-7, DP-5',
    [...typed(width), close(using), discard, back], { asked: 1, onPageBefore: true }),
];
/** DP-7 after each way of taking the record away. */
const unsaved = [
  ...closing('close', 'Close', 390),
  graded('unsaved/navigation-outcomes/close-keep-adds-no-step', 'DP-7, DP-5',
    [...typed(390), close('Close'), keep, close('Close'), discard, back], { asked: 2, onPageBefore: true }),
  ...closing('escape', 'Escape', 1400),
  ...closing('beside', 'beside', 390),
  graded('unsaved/navigation-outcomes/row-keep', 'DP-7', [...typed(1400), choose('5'), keep],
    { ...kept, currentRow: '2', stepsAdded: 1, entriesAdded: 1 }),
  graded('unsaved/navigation-outcomes/row-discard', 'DP-7, DP-4', [...typed(1400), choose('5'), discard],
    { asked: 1, asking: false, shown: '5', addressRecord: '5', currentRow: '5', noteText: 'old note', stepsAdded: 1 }),
  graded('unsaved/navigation-outcomes/link-keep', 'DP-7, DP-4', [...typed(390), follow, keep],
    { ...kept, stepsAdded: 1, entriesAdded: 1 }),
  ...([['row-keep-then-close', 1400, choose('5')], ['link-keep-then-close', 390, follow]] as const).map(([name, width, leaving]) =>
    graded(`unsaved/navigation-outcomes/${name}`, 'DP-7', [...typed(width), leaving, keep, close('Close')],
      { asked: 2, asking: true, shown: '2', noteText: 'new words' })),
  ...([['escape-keep-then-close', 1400, 'Escape'], ['beside-keep-then-close', 390, 'beside']] as const).map(([name, width, using]) =>
    graded(`unsaved/navigation-outcomes/${name}`, 'DP-7, DP-5', [...typed(width), close(using), keep, close('Close')],
      { asked: 2, asking: true, shown: '2', noteText: 'new words' })),
  graded('unsaved/navigation-outcomes/link-discard', 'DP-7, DP-4', [...typed(390), follow, discard],
    { asked: 1, asking: false, shown: '3', addressRecord: '3', stepsAdded: 2 }),
  graded('unsaved/navigation-outcomes/back-keep', 'DP-7', [...typed(390), back, keep], kept),
  graded('unsaved/navigation-outcomes/back-discard', 'DP-7', [...typed(390), back, discard], closed),
  graded('unsaved/navigation-outcomes/back-keep-adds-no-step', 'DP-7', [...typed(390), back, keep, back, discard, back],
    { asked: 2, onPageBefore: true }),
  graded('unsaved/navigation-outcomes/close-keep-then-discard', 'DP-7, DP-5',
    [...typed(390), close('Close'), keep, close('Close'), discard],
    { asked: 2, shown: null, addressRecord: null, onPageBefore: false }),
  graded('unsaved/navigation-outcomes/back-keep-then-discard', 'DP-7', [...typed(390), back, keep, back, discard],
    { asked: 2, shown: null, addressRecord: null, onPageBefore: false }),
  graded('unsaved/navigation-outcomes/back-after-a-link-discard-adds-no-step', 'DP-7, DP-4',
    [page(390), choose('4'), follow, type('new words'), back, discard, back],
    { asked: 1, shown: null, addressRecord: null, onPageBefore: false }),

  graded('unsaved/change-detection-and-saved/untouched', 'DP-7', [page(390), choose('2'), close('Close')],
    { asked: 0, shown: null }),
  graded('unsaved/change-detection-and-saved/changed-back', 'DP-7', [...typed(390), type('old note'), close('Close')],
    { asked: 0, shown: null }),
  graded('unsaved/change-detection-and-saved/changed-by-the-page', 'DP-7', [page(390), choose('2'), pageSets, close('Close')],
    { asked: 0, shown: null }),
  graded('unsaved/change-detection-and-saved/region', 'DP-7', [page(390), choose('2'), type('new words', 'region'), close('Close')],
    { asked: 1, shown: '2', regionText: 'new words' }),
  graded('unsaved/change-detection-and-saved/region-changed-back', 'DP-7',
    [page(390), choose('2'), type('new words', 'region'), type('old text', 'region'), close('Close')],
    { asked: 0, shown: null }),
  graded('unsaved/change-detection-and-saved/saved', 'DP-7', [...typed(390), saved, close('Close')],
    { asked: 0, shown: null }),
  graded('unsaved/change-detection-and-saved/changed-after-saved', 'DP-7',
    [...typed(390), saved, type('old note'), close('Close')], { asked: 1, shown: '2', noteText: 'old note' }),
  graded('unsaved/change-detection-and-saved/back-to-what-was-saved', 'DP-7',
    [...typed(390), saved, type('more words'), type('new words'), close('Close')], { asked: 0, shown: null }),

  graded('unsaved/reload-preserves-edits/field', 'DP-7', [...typed(390), reload],
    { asked: 0, noteText: 'new words', readsAfterTyping: 0 }),
  graded('unsaved/reload-preserves-edits/region', 'DP-7', [page(390), choose('2'), type('new words', 'region'), reload],
    { asked: 0, regionText: 'new words', readsAfterTyping: 0 }),

  graded('unsaved/restore-before-confirmation/back', 'DP-7', [...typed(390), back],
    { asking: true, shown: '2', addressRecord: '2', noteText: 'new words' }),
  graded('unsaved/restore-before-confirmation/back-after-a-link', 'DP-7, DP-4',
    [page(390), choose('4'), follow, type('new words'), back],
    { asking: true, shown: '5', addressRecord: '5', noteText: 'new words' }),
  graded('unsaved/restore-before-confirmation/discard-goes-back-after-a-link', 'DP-7, DP-4',
    [page(390), choose('4'), follow, type('new words'), back, discard],
    { asked: 1, asking: false, shown: '4', addressRecord: '4' }),
];

const failedThree = [page(1400), reading('failing'), choose('3')];
const twoHeld = [page(1400), reading('held'), choose('1'), choose('2')];
const second = { shown: '2', title: 'Report on job 2', contentOf: '2', addressRecord: '2', stillLoading: false };
/** DP-9: loading, failure and answers out of order; what stays in sight and in what order. */
const loading = [
  graded('loading/failure-and-retry/failed', 'DP-9', failedThree,
    { saysFailed: true, stillLoading: false, retryOffered: true }),
  graded('loading/failure-and-retry/retry-shows-the-record', 'DP-9', [...failedThree, reading('normal'), retry],
    { shown: '3', title: 'Report on job 3', contentOf: '3', saysFailed: false, stillLoading: false }),
  graded('loading/failure-and-retry/retry-fails-again', 'DP-9', [...failedThree, retry],
    { saysFailed: true, stillLoading: false, retryOffered: true }),

  graded('loading/late-answer-cannot-replace-current/record', 'DP-9', [...twoHeld, answerRead('2'), answerRead('1')],
    second),
  graded('loading/late-answer-cannot-replace-current/failure', 'DP-9', [...twoHeld, answerRead('2'), answerRead('1', 'failure')],
    { ...second, saysFailed: false }),
  graded('loading/late-answer-cannot-replace-current/not-there', 'DP-9',
    [...twoHeld, answerRead('2'), answerRead('1', 'nobody')], { ...second, saysNotThere: false }),
  graded('loading/late-answer-cannot-replace-current/older-comes-first', 'DP-9', [...twoHeld, answerRead('1')],
    { title: 'Job 2', contentOf: null, addressRecord: '2', stillLoading: true }),
  // Two reads of one record: the later one is answered first, and then the earlier one fails.
  graded('loading/late-answer-cannot-replace-current/older-failure-of-the-same-record', 'DP-9',
    [page(390), reading('held'), choose('5'), reload, answerRead('5', 'record', 'last'), answerRead('5', 'failure', 'first')],
    { shown: '5', title: 'Report on job 5', contentOf: '5', stillLoading: false, saysFailed: false, readAnew: ['5'] }),
  // Two reads of one record: the later one brings the record as changed since, and then the earlier one brings it as it was.
  graded('loading/late-answer-cannot-replace-current/older-record-of-the-same-record', 'DP-9',
    [page(390), reading('held'), choose('5'), reload, answerRead('5', 'changed', 'last'), answerRead('5', 'record', 'first')],
    { shown: '5', title: 'Report on job 5, changed', contentOf: '5', noteText: 'changed note', stillLoading: false, readAnew: ['5'] }),

  graded('loading/title-and-status/while-loading', 'DP-9', [page(390), reading('held'), choose('5')],
    { title: 'Job 5', stillLoading: true, statusHas: ['loading'] }),
  graded('loading/title-and-status/read', 'DP-9', [page(390), reading('held'), choose('5'), answerRead('5')],
    { title: 'Report on job 5', contentOf: '5', stillLoading: false }),
  graded('loading/title-and-status/failed', 'DP-9', [page(390), reading('failing'), choose('5')],
    { stillLoading: false, statusHas: ['failed'] }),
  graded('loading/title-and-status/not-there', 'DP-9', [page(390, { record: 'nobody' })],
    { statusHas: ['not-there'] }),

  ...([['pane', 1400], ['drawer', 900], ['sheet', 390]] as const).map(([form, width]) =>
    graded(`content/header-and-list-stay-put/${form}`, 'DP-9', [page(width), choose('6'), scrollContent],
      { titleInSight: true, closeInSight: true, listStill: true })),

  graded('content/order-and-missing-values/order', 'DP-9', [page(390, { record: 'full' })],
    { drawnBefore: ['Trail Alpha|Full title', 'Trail Alpha|State Beta', 'Full title|First Gamma', 'State Beta|First Gamma', 'Rest Delta|page-link'] }),
  graded('content/order-and-missing-values/empty-state', 'DP-9, RV-1', [page(390, { record: 'blank' })],
    { saysNoValue: true }),
  graded('content/optional-page-link/given', 'DP-9', [page(390, { record: 'full' })], { pageLink: true }),
  graded('content/optional-page-link/not-given', 'DP-9', [page(390, { record: 'plain' })], { pageLink: false }),
];

const listOnly = { shown: null, addressRecord: null };
/** The list page itself, with no record. */
const toList = { ...listOnly, onPageBefore: false };
const at = (id: string) => ({ shown: id, addressRecord: id });
const keptFilter = { filterInList: 'ab', filterInAddress: 'ab' };
const jobs = { prefix: 'job-' };
/** DP-3 and DP-5: the address of a record, and the rest of the address. */
const addresses = [
  graded('address/default-and-custom-prefix/default', 'DP-3, the prefix attribute', [page(1400), choose('2')],
    { shown: '2', fragment: 'item-2' }),
  graded('address/default-and-custom-prefix/default-shared', 'DP-3, the prefix attribute', [page(390, { record: '7' })],
    { shown: '7' }),
  graded('address/default-and-custom-prefix/custom', 'DP-3', [page(1400, jobs), choose('2')], { shown: '2', fragment: 'job-2' }),
  graded('address/default-and-custom-prefix/custom-shared', 'DP-3', [page(390, { record: '7', ...jobs })], { shown: '7' }),
  graded('address/default-and-custom-prefix/custom-link', 'DP-3, DP-4', [page(390, jobs), choose('2'), follow],
    { shown: '3', fragment: 'job-3' }),
  graded('address/default-and-custom-prefix/custom-close', 'DP-3, DP-5', [page(390, { record: '7', ...jobs }), close('Close')],
    { shown: null, fragment: '' }),

  ...([['pane', 1400], ['sheet', 390]] as const).map(([form, width]) =>
    graded(`address/shared-record-opens/${form}`, 'DP-3', [page(width, { record: '7' })],
      { ...at('7'), contentOf: '7', listDrawn: true })),
  graded('address/shared-record-opens/then-another-row', 'DP-4', [page(1400, { record: '7' }), choose('9'), back],
    { shown: null }),
  graded('address/shared-record-opens/escape-leaves-no-step', 'DP-5',
    [page(390, { record: '7' }), follow, close('Escape'), back], { onPageBefore: true }),
  graded('address/shared-record-opens/beside-leaves-no-step', 'DP-5',
    [page(390, { record: '7' }), follow, close('beside'), back], { onPageBefore: true }),
  ...([['escape', 'Escape'], ['beside', 'beside']] as const).map(([name, using]) =>
    graded(`address/shared-record-opens/${name}-shows-the-list`, 'DP-5', [page(390, { record: '7' }), follow, close(using)], toList)),

  ...([['with-a-key', 'new-tab'], ['with-the-middle-button', 'middle']] as const).map(([name, using]) =>
    graded(`address/new-tab/${name}`, 'DP-3', [page(1400), choose('2', using)],
      { ...listOnly, stepsAdded: 0, newTab: '2', newTabAddress: '2' })),

  graded('address/filter-survives-close-and-back/close', 'DP-5', [page(1400), choose('2'), filtered, close('Close')],
    { ...listOnly, ...keptFilter, restKept: true }),
  graded('address/filter-survives-close-and-back/escape', 'DP-5', [page(1400), choose('2'), filtered, close('Escape')],
    { ...listOnly, ...keptFilter }),
  graded('address/filter-survives-close-and-back/back', 'DP-5', [page(1400), choose('2'), filtered, back],
    { ...listOnly, ...keptFilter, restKept: true }),
  graded('address/filter-survives-close-and-back/close-after-a-link', 'DP-5',
    [page(1400), choose('2'), follow, filtered, close('Close')], { ...listOnly, ...keptFilter, restKept: true }),
  graded('address/filter-survives-close-and-back/back-after-a-link', 'DP-5',
    [page(1400), choose('2'), follow, filtered, back], { ...at('2'), ...keptFilter, restKept: true }),
  graded('address/filter-survives-close-and-back/close-from-a-shared-address', 'DP-5',
    [page(1400, { record: '7' }), filtered, close('Close')], { ...listOnly, ...keptFilter, restKept: true }),
];

/** DP-4, and DP-5 across a reload: what the history holds. Steps are counted by going back. */
const linked = [choose('4'), follow];
const histories = [
  graded('history/reload-retains-ownership/close', 'DP-5', [page(390), choose('2'), reloadPage, close('Close')],
    { ...listOnly, onPageBefore: false }),
  graded('history/reload-retains-ownership/close-leaves-no-step', 'DP-5',
    [page(390), choose('2'), reloadPage, close('Close'), back], { onPageBefore: true }),
  graded('history/reload-retains-ownership/after-a-link', 'DP-5',
    [page(390), choose('2'), follow, reloadPage, close('Close'), back], { onPageBefore: true }),
  graded('history/reload-retains-ownership/after-a-link-shows-the-list', 'DP-5',
    [page(390), choose('2'), follow, reloadPage, close('Close')], { ...listOnly, onPageBefore: false }),
  graded('history/reload-retains-ownership/shared-address', 'DP-5',
    [page(390, { record: '7' }), reloadPage, close('Close')], { ...listOnly, onPageBefore: false }),
  graded('history/reload-retains-ownership/back-control', 'DP-4', [page(390), ...linked, reloadPage],
    { shown: '5', backControl: true }),
  graded('history/reload-retains-ownership/back-control-works', 'DP-4', [page(390), ...linked, reloadPage, panelBack], at('4')),

  graded('history/forward/after-back', 'DP-4', [page(1400), choose('4'), back, forward], { agrees: true }),
  graded('history/forward/after-back-from-a-link', 'DP-4', [page(390), ...linked, back, forward], { agrees: true }),
  graded('history/forward/after-close', 'DP-4, DP-5', [page(390), choose('4'), close('Close'), forward], { agrees: true }),
  graded('history/forward/after-another-row', 'DP-4', [page(1400), ...linked, choose('9'), back, forward],
    { agrees: true }),

  graded('history/in-panel-back/not-from-a-row', 'DP-4', [page(390), choose('4')], { shown: '4', backControl: false }),
  graded('history/in-panel-back/not-after-another-row', 'DP-4', [page(1400), choose('1'), choose('2')],
    { shown: '2', backControl: false, entriesAdded: 1 }),
  graded('history/in-panel-back/not-on-a-shared-address', 'DP-4', [page(390, { record: '7' })],
    { shown: '7', backControl: false }),
  graded('history/in-panel-back/after-a-link', 'DP-4', [page(390), ...linked], { backControl: true, backNamed: true }),
  graded('history/in-panel-back/one-step', 'DP-4', [page(390), ...linked, panelBack],
    { ...at('4'), contentOf: '4', backControl: false }),
  graded('history/in-panel-back/adds-no-step', 'DP-4', [page(390), ...linked, panelBack, back],
    { ...listOnly, onPageBefore: false, entriesAdded: 2 }),
  graded('history/in-panel-back/two-links', 'DP-4', [page(390), ...linked, follow, panelBack],
    { ...at('5'), backControl: true }),
  graded('history/in-panel-back/gone-after-back', 'DP-4', [page(390), ...linked, back], { shown: '4', backControl: false }),
  graded('history/in-panel-back/gone-after-another-row', 'DP-4', [page(1400), ...linked, choose('9')],
    { shown: '9', backControl: false }),
  graded('history/in-panel-back/from-a-shared-address', 'DP-4', [page(390, { record: '7' }), follow, panelBack],
    { ...at('7'), backControl: false, onPageBefore: false }),

  ...([['pane', 1400], ['drawer', 900], ['sheet', 390]] as const).map(([form, width]) =>
    graded(`history/no-stacked-panels/${form}`, 'DP-4', [page(width), ...linked], { shown: '5', panels: 1 })),
  graded('history/no-stacked-panels/two-links', 'DP-4', [page(390), ...linked, follow], { shown: '6', panels: 1 }),
  graded('history/no-stacked-panels/another-row', 'DP-4', [page(1400), choose('1'), choose('2')], { shown: '2', panels: 1 }),
];

/** DP-5 and DP-6: the other ways of closing, and the platform's own. */
const closings = [
  graded('closing/drag/goes-to-the-list', 'DP-5', [page(390), choose('2'), follow, close('drag')], toList),
  graded('closing/drag/leaves-no-step', 'DP-5', [page(390), choose('2'), follow, close('drag'), back], { onPageBefore: true }),

  ...([['list', 'row:5'], ['panel', 'close'], ['nothing', 'nothing']] as const).map(([name, to]) =>
    graded(`closing/escape-focus-states/${name}`, 'DP-5', [page(1400), choose('2'), focus(to), close('Escape')], toList)),
  graded('closing/escape-focus-states/elsewhere', 'DP-5', [page(1400), choose('2'), focus('elsewhere'), close('Escape')], at('2')),

  ...([['in-the-panel', 'tool'], ['in-the-list', 'list-tool']] as const).map(([name, to]) =>
    graded(`closing/consumed-escape/${name}`, 'DP-5', [page(1400), choose('2'), focus(to), close('Escape')], at('2'))),

  ...([['escape-in-a-drawer', 900], ['escape-in-a-sheet', 390]] as const).map(([name, width]) =>
    graded(`closing/platform-back-versus-escape/${name}`, 'DP-6, DP-5', [page(width), ...linked, close('Escape')], toList)),
  ...([['platform-back-versus-escape', 'platform-back'], ['screen-reader-dismissal', 'screen-reader']] as const).flatMap(([name, by]) => [
    graded(`closing/${name}/to-the-record-before`, 'DP-6', [page(390), ...linked, dismiss(by)], at('4')),
    graded(`closing/${name}/to-the-list`, 'DP-6', [page(390), choose('2'), dismiss(by)], toList),
    graded(`closing/${name}/to-the-list-leaves-no-step`, 'DP-6', [page(390), choose('2'), dismiss(by), back],
      { onPageBefore: true }),
    graded(`closing/${name}/to-the-record-before-adds-no-step`, 'DP-6', [page(390), ...linked, dismiss(by), back], toList),
  ]),
  graded('closing/press-beside/after-a-link-shows-the-list', 'DP-5', [page(390), choose('2'), follow, close('beside')], toList),
  graded('closing/press-beside/in-a-drawer-shows-the-list', 'DP-5', [page(900), choose('2'), close('beside')], toList),
  graded('closing/escape-focus-states/leaves-no-step', 'DP-5', [page(1400), choose('2'), close('Escape'), back],
    { onPageBefore: true }),
  graded('closing/close-control/pane-leaves-no-step', 'DP-5', [page(1400), choose('2'), close('Close'), back],
    { onPageBefore: true }),
  graded('closing/escape-focus-states/in-the-container', 'DP-5', [page(1400), choose('2'), focus('between'), close('Escape')], at('2')),
];

const followByKeyboard = { do: 'follow', with: 'Enter' };
const closeByKeyboard = close('Close-by-keyboard');
const readDown = { do: 'read-down' };
const removeRow = (row: string) => ({ do: 'remove-row', row });
const scrollList = { do: 'scroll-list' };
const onRow = (id: string) => ({ shown: null, focusOn: `row:${id}` });
/** DP-2: the place, the typed text and the focus stay through a change of size. */
const sizes = [
  ...([['widen', 390, 1400], ['narrow', 1400, 390]] as const).flatMap(([name, from, to]) => [
    graded(`size/preserves-position-and-focus/${name}-keeps-the-place`, 'DP-2', [page(from), choose('6'), readDown, resize(to)],
      { shown: '6', placeKept: true }),
    graded(`size/preserves-position-and-focus/${name}-keeps-typed-text`, 'DP-2', [page(from), choose('6'), type('new words'), resize(to)],
      { noteText: 'new words', asked: 0 }),
    graded(`size/preserves-position-and-focus/${name}-keeps-the-focus`, 'DP-2', [page(from), choose('6'), focus('note'), resize(to)],
      { focusOn: 'note' }),
  ]),
  graded('size/preserves-position-and-focus/narrow-holds-the-focus-in', 'DP-8', [page(1400), choose('6', 'Enter'), resize(390), { do: 'tab', times: 20 }],
    { focusBehind: false }),
  graded('size/preserves-position-and-focus/narrow-keeps-the-history', 'DP-2', [page(1400), choose('6'), resize(390)],
    { shown: '6', stepsAdded: 1, entriesAdded: 1 }),
];

/** DP-8: where the focus is, at opening, when the record is replaced and after closing. */
const focuses = [
  graded('focus/reselect-open-row/by-click', 'DP-8', [page(1400), choose('2'), choose('2')], { shown: '2', focusOn: 'title' }),
  graded('focus/reselect-open-row/by-keyboard', 'DP-8', [page(1400), choose('2', 'Enter'), choose('2', 'Enter')],
    { shown: '2', focusOn: 'title' }),
  graded('focus/reselect-open-row/adds-no-step', 'DP-4', [page(1400), choose('2'), choose('2'), back], { shown: null, entriesAdded: 1 }),

  ...([['link-in-a-pane', 1400], ['link-in-a-sheet', 390]] as const).map(([name, width]) =>
    graded(`focus/replacement-record/${name}`, 'DP-8', [page(width), choose('4'), followByKeyboard], { shown: '5', focusOn: 'title' })),
  graded('focus/replacement-record/back-to-the-record-before', 'DP-8', [page(1400), choose('4'), followByKeyboard, focus('note'), back],
    { shown: '4', focusOn: 'title' }),
  graded('focus/replacement-record/back-control', 'DP-8', [page(1400), choose('4'), followByKeyboard, { ...panelBack, with: 'Enter' }],
    { shown: '4', focusOn: 'title' }),
  graded('focus/replacement-record/another-row-leaves-the-focus-on-it', 'DP-8', [page(1400), choose('2'), choose('5', 'Enter')],
    { shown: '5', focusOn: 'row:5' }),

  graded('focus/drawer-opening/from-a-row', 'DP-8', [page(900), choose('2')], { shown: '2', focusOn: 'title' }),
  ...([['drawer', 900], ['sheet', 390]] as const).map(([form, width]) =>
    graded(`focus/drawer-opening/${form}-on-a-shared-address`, 'DP-8', [page(width, { record: '7' })], { shown: '7', focusOn: 'title' })),

  graded('focus/shared-address-and-follow/pane-leaves-the-focus', 'DP-8', [page(1400, { record: '7' })],
    { shown: '7', focusOn: 'nothing' }),
  graded('focus/shared-address-and-follow/follow-takes-the-title', 'DP-8', [page(1400, { record: '7' }), followByKeyboard],
    { shown: '8', focusOn: 'title' }),
  graded('focus/shared-address-and-follow/close-after-a-link', 'DP-8', [page(1400, { record: '7' }), followByKeyboard, closeByKeyboard],
    onRow('8')),

  graded('focus/return-fallbacks/row-came-from-in-a-pane', 'DP-8', [page(1400), choose('2'), followByKeyboard, closeByKeyboard], onRow('2')),
  graded('focus/return-fallbacks/after-a-press-beside', 'DP-8', [page(390), choose('6'), close('beside')], onRow('6')),
  graded('focus/return-fallbacks/from-nothing', 'DP-8', [page(1400), choose('2'), focus('nothing'), close('Escape')], onRow('2')),
  graded('focus/return-fallbacks/focus-in-the-list-stays', 'DP-8', [page(1400), choose('2'), focus('row:9'), close('Escape')], onRow('9')),
  graded('focus/return-fallbacks/row-gone', 'DP-8', [page(390), choose('2'), followByKeyboard, removeRow('2'), closeByKeyboard], onRow('3')),
  graded('focus/return-fallbacks/both-rows-gone', 'DP-8', [page(390), choose('2'), removeRow('2'), closeByKeyboard], onRow('1')),
  graded('focus/return-fallbacks/record-without-a-row', 'DP-8', [page(390, { record: 'plain' }), closeByKeyboard], onRow('1')),
  graded('focus/return-fallbacks/list-without-rows', 'DP-8', [page(390), choose('2'), { do: 'remove-rows' }, closeByKeyboard],
    { shown: null, focusOn: 'list' }),

  graded('focus/preserve-and-scroll-only-if-needed/row-in-sight', 'DP-8', [page(390), choose('14'), closeByKeyboard],
    { focusOn: 'row:14', listPlace: 'same' }),
  graded('focus/preserve-and-scroll-only-if-needed/row-out-of-sight', 'DP-8', [page(1400), choose('2'), scrollList, closeByKeyboard],
    { focusOn: 'row:2', rowInSight: true, rowAtEdge: true }),
  graded('focus/preserve-and-scroll-only-if-needed/focus-elsewhere-in-the-list', 'DP-8',
    [page(1400), choose('2'), scrollList, focus('row:24'), close('Escape')], { focusOn: 'row:24', listUnmoved: true }),
  graded('focus/preserve-and-scroll-only-if-needed/list-stays-on-close', 'DP-8',
    [page(1400), choose('3'), { do: 'scroll-list', by: 'a-little' }, closeByKeyboard],
    { shown: null, focusOn: 'row:3', listUnmoved: true }),
  graded('focus/preserve-and-scroll-only-if-needed/list-stays-on-back', 'DP-8',
    [page(1400), choose('3'), { do: 'scroll-list', by: 'a-little' }, back], { shown: null, listUnmoved: true }),
];

const activate = (on: 'trail' | 'page') => ({ do: 'activate', on });
const hover = (on: 'trail' | 'page') => ({ do: 'hover', on });
const refusal = { text: ['Jobs'], saysNotAllowed: 2, unsafeLinks: 0, keepsPageWords: true, opened: false };
const refusedLink = (name: string, record: string, description = 'RV-6, RV-8') =>
  graded(`links/${name}`, description, [page(390, { record }), activate('trail'), activate('page')], refusal);
const followed = { opened: true, openedEveryWay: true, openerAtTarget: false, referrerBeyondOrigin: false };
/** Where the trail entry and the link to the record's page of `allowed` and `allowed-relative` lead. */
const ALLOWED = { trail: 'http://example.invalid/a', page: 'https://example.org/b' };
const RELATIVE = { trail: 'https://sample.example.invalid/other', page: 'https://sample.example.invalid/app/own' };
/** RV-6 to RV-8 on the two places where the panel draws a link: the trail and the record's page. */
const links = [
  refusedLink('other-schemes-and-disguised-spellings/data', 'scheme-data'),
  refusedLink('other-schemes-and-disguised-spellings/vbscript', 'scheme-vbscript'),
  refusedLink('other-schemes-and-disguised-spellings/mail', 'scheme-mail'),
  refusedLink('other-schemes-and-disguised-spellings/mixed-case', 'scheme-mixed'),
  refusedLink('other-schemes-and-disguised-spellings/tab-split', 'scheme-tab'),
  graded('links/other-schemes-and-disguised-spellings/allowed', 'RV-6', [page(390, { record: 'allowed' })],
    { saysNotAllowed: 0, linkAddresses: ['http://example.invalid/a', 'https://example.org/b'] }),
  graded('links/other-schemes-and-disguised-spellings/allowed-relative', 'RV-6', [page(390, { record: 'allowed-relative' })],
    { saysNotAllowed: 0, linkAddresses: ['https://sample.example.invalid/other', 'https://sample.example.invalid/app/own'] }),
  graded('links/other-schemes-and-disguised-spellings/empty-and-absent', 'RV-6, RV-8', [page(390, { record: 'no-address' })],
    { unlinkedWords: ['Jobs', 'Orders'], saysNotAllowed: 0, pageLink: false }),

  refusedLink('address-with-password/password', 'with-password'),
  refusedLink('address-with-password/name-only', 'with-name'),

  ...(['trail', 'page'] as const).map((on) =>
    graded(`links/opening-protected/${on}`, 'RV-6', [page(390, { record: 'allowed' }), activate(on)],
      { ...followed, reached: ALLOWED[on] })),
  graded('links/opening-protected/same-origin', 'RV-6', [page(390, { record: 'allowed-relative' }), activate('trail')],
    { ...followed, reached: RELATIVE.trail }),
  graded('links/opening-protected/same-origin-page', 'RV-6', [page(390, { record: 'allowed-relative' }), activate('page')],
    { ...followed, reached: RELATIVE.page }),
  graded('links/opening-protected/not-fetched', 'RV-6', [page(390, { record: 'allowed' }), hover('trail'), hover('page')],
    { requestsToAddress: 0 }),

  graded('links/foreign-address-shown/trail-and-page', 'RV-7', [page(390, { record: 'allowed' })],
    { originShown: ['http://example.invalid', 'https://example.org'] }),
  graded('links/foreign-address-shown/other-port', 'RV-7', [page(390, { record: 'other-port' })],
    { originShown: ['https://sample.example.invalid:8443'] }),
];

const call = (name: string, more: Record<string, unknown> = {}) => ({ do: 'call', call: name, ...more });
const load = (how: 'at-once' | 'later' | 'throw' | 'reject' | 'none' | 'none-later') => ({ do: 'load', how });
/** At the event that tells that no record is shown, the page goes to another view of its own. */
const goOn = { do: 'go-on-at-close', to: '/app/list?view=week' };
const open = (id: string) => ({ shown: id, openId: id });
const PIECES_OF_A_RECORD = ['detail-panel', 'head', 'title', 'close', 'body', 'trail', 'state', 'page'];
const COLOURS = ['color-text', 'color-muted', 'color-surface', 'color-border', 'color-border-strong', 'color-primary', 'color-focus'];
const api = (name: string, description: string, steps: Parameters<typeof graded>[2], expect: Record<string, unknown>) =>
  graded(`api/${name}`, description, steps, expect);
/** The element as the rule page's list of attributes, calls, event and styling names it. */
const element = [
  api('binding-and-reflected-state/before-a-record', 'the for attribute, data-form, openId', [page(1400)],
    { dataForm: 'closed', openId: null }),
  ...([['pane', 1400], ['drawer', 900], ['sheet', 390]] as const).map(([form, width]) =>
    api(`binding-and-reflected-state/${form}`, 'data-form, openId, form, DP-1', [page(width), choose('2')],
      { dataForm: form, formProperty: form, openId: '2' })),
  api('binding-and-reflected-state/after-a-link', 'openId', [page(390), choose('4'), follow], open('5')),
  api('binding-and-reflected-state/after-a-change-of-size', 'data-form, form, DP-2', [page(1400), choose('2'), resize(390)],
    { dataForm: 'sheet', formProperty: 'sheet' }),
  api('binding-and-reflected-state/after-closing', 'data-form, openId', [page(390), choose('2'), close('Close')],
    { dataForm: 'closed', openId: null }),
  api('binding-and-reflected-state/list-in-the-same-tree', 'the for attribute, DP-10', [page(1400, { inShadow: true }), choose('2')],
    { shown: '2', currentRow: '2' }),

  api('load-lifecycle/no-load-yet', 'load, DP-9', [page(390, { load: 'not-yet' }), choose('2')],
    { stillLoading: true, statusHas: ['loading'] }),
  api('load-lifecycle/load-given-late', 'load', [page(390, { load: 'not-yet' }), choose('2'), { do: 'give-load' }],
    { contentOf: '2', stillLoading: false }),
  api('load-lifecycle/answer-at-once', 'load', [page(390), load('at-once'), choose('2')], { contentOf: '2', stillLoading: false }),
  api('load-lifecycle/answer-later', 'load', [page(390), load('later'), choose('2')],
    { contentOf: '2', stillLoading: false, nodeKept: true }),
  ...(['throw', 'reject'] as const).map((how) =>
    api(`load-lifecycle/a-${how}`, 'load, DP-9', [page(390), load(how), choose('2')], { saysFailed: true, stillLoading: false })),
  ...(['none', 'none-later'] as const).map((how) =>
    api(`load-lifecycle/${how}`, 'load, DP-9', [page(390), load(how), choose('2')], { saysNotThere: true, stillLoading: false })),
  // A part reads ahead at most five rows on each side, so a row farther than that from the row shown has no read left.
  api('load-lifecycle/abort-on-another-row', 'load signal of a read not yet answered',
    [page(1400), reading('held'), choose('1'), choose('24')],
    { abortedReads: ['1'], liveReads: ['24'], readsBegun: 'within-the-limit' }),
  api('load-lifecycle/abort-every-older-read', 'load signal of a read not yet answered',
    [page(1400), reading('held'), choose('1'), choose('24'), choose('1'), choose('24')],
    { readAnew: ['1', '24'], abortedReads: ['1'], liveReads: ['24'], readsBegun: 'within-the-limit' }),
  // One row at a time, down the list and up it: at the end, every row more than five from the row shown has been left.
  api('load-lifecycle/abort-after-a-row-beside', 'load signal of a read not yet answered',
    [page(1400), reading('held'), ...chooseEach(rowsFrom(1, 24))],
    { abortedReads: rowsFrom(1, 18), liveReads: ['24'], readsBegun: 'within-the-limit' }),
  api('load-lifecycle/abort-after-a-row-beside-upward', 'load signal of a read not yet answered',
    [page(1400), reading('held'), ...chooseEach(rowsFrom(24, 1))],
    { abortedReads: rowsFrom(24, 7), liveReads: ['1'], readsBegun: 'within-the-limit' }),
  // What the page is asked to read while the reader goes through the list, down and up.
  api('load-lifecycle/read-ahead-walking-down', 'load: how far a part reads ahead',
    [page(1400), ...chooseEach(rowsFrom(1, 24))], { readsBegun: 'within-the-limit' }),
  api('load-lifecycle/read-ahead-walking-up', 'load: how far a part reads ahead',
    [page(1400), ...chooseEach(rowsFrom(24, 1))], { readsBegun: 'within-the-limit' }),
  // Into the middle of the list, from above and from below.
  api('load-lifecycle/read-ahead-after-a-jump', 'load: how far a part reads ahead',
    [page(1400), ...chooseEach(['1', '13', '24', '12'])], { readsBegun: 'within-the-limit' }),
  // The pointer on a row chooses nothing: before any row is shown, and then just past the limit and far from the row shown.
  api('load-lifecycle/read-ahead-under-the-pointer', 'load: how far a part reads ahead',
    [page(1400), { do: 'hover', row: '13' }, choose('1'), { do: 'hover', row: '7' }, { do: 'hover', row: '24' }], { readsBegun: 'within-the-limit' }),
  // Back and forth between two rows, far from the row first shown, whose record has come.
  api('load-lifecycle/abort-back-and-forth', 'load signal of a read not yet answered',
    [page(1400), choose('9'), reading('held'), choose('5'), choose('6'), choose('5'), choose('6')],
    { abortedReads: ['5'], liveReads: ['6'], readsBegun: 'within-the-limit' }),
  // One step back, from the same start.
  api('load-lifecycle/abort-on-the-row-before', 'load signal of a read not yet answered',
    [page(1400), choose('9'), reading('held'), choose('6'), choose('5')],
    { abortedReads: ['6'], liveReads: ['5'] }),
  api('load-lifecycle/abort-on-close', 'load signal of a read not yet answered',
    // Reads are answered from the closing on, so that a read begun after it is judged by the row shown, not as running.
    [page(390), reading('held'), choose('1'), reading('normal'), close('Close')],
    { abortedReads: ['1'], readsBegun: 'within-the-limit' }),
  // The same record chosen again. The page does not say whether it is then read again, so only the limit is asked.
  api('load-lifecycle/chosen-again-is-read-again', 'load: how far a part reads ahead',
    [page(1400), choose('2'), choose('5'), choose('2')], { readsBegun: 'within-the-limit' }),
  // The focus on a row chooses nothing: as with the pointer.
  api('load-lifecycle/read-ahead-under-the-focus', 'load: how far a part reads ahead',
    [page(1400), focus('row:13'), choose('1'), focus('row:7'), focus('row:24')], { readsBegun: 'within-the-limit' }),
  // The row shown is taken out of the list. Then come two occasions to read ahead: a pointer on a row, and a new read
  // of the record shown.
  api('load-lifecycle/read-ahead-with-the-row-shown-filtered-out', 'load: how far a part reads ahead',
    [page(1400), choose('5'), { do: 'note-reads' }, { do: 'remove-row', row: '5' }, { do: 'hover', row: '12' }, reload],
    { readsSince: ['5'] }),
  // A list that loads page by page: rows 11 to 24 come after its first drawing.
  api('load-lifecycle/read-ahead-in-a-list-loaded-by-pages', 'load: how far a part reads ahead',
    [page(1400, { firstRows: 10 }), { do: 'more-rows' }, choose('8')], { readsBegun: 'within-the-limit' }),
  api('load-lifecycle/read-ahead-with-load-given-late', 'load: how far a part reads ahead',
    [page(1400, { load: 'not-yet' }), choose('8'), { do: 'give-load' }], { readsBegun: 'within-the-limit' }),
  api('load-lifecycle/read-ahead-for-a-record-not-in-the-list', 'open(), load: how far a part reads ahead',
    [page(1400), choose('2'), { do: 'note-reads' }, call('open', { id: 'plain' })], { readsSince: ['plain'] }),
  api('load-lifecycle/read-ahead-on-a-record-address', 'load: how far a part reads ahead',
    [page(1400, { record: '12' })], { readsBegun: 'within-the-limit' }),

  api('methods-and-row-refresh/open', 'open()', [page(1400), call('open', { id: '5' })], open('5')),
  api('methods-and-row-refresh/open-another', 'open()', [page(1400), choose('2'), call('open', { id: '5' })], open('5')),
  api('methods-and-row-refresh/close', 'close(), DP-5', [page(390), choose('2'), call('close')],
    { shown: null, openId: null, addressRecord: null, onPageBefore: false }),
  api('methods-and-row-refresh/close-leaves-no-step', 'close(), DP-5', [page(390), choose('2'), follow, call('close'), back],
    { onPageBefore: true }),
  api('methods-and-row-refresh/close-after-a-link', 'close(), DP-5', [page(390), choose('2'), follow, call('close')],
    { shown: null, openId: null, addressRecord: null, onPageBefore: false }),
  ...([['close-asks-first', 390, call('close')], ['open-asks-first', 1400, call('open', { id: '5' })]] as const).map(
    ([name, width, asks]) => api(`methods-and-row-refresh/${name}`, 'close(), open(), DP-7',
      [...typed(width), asks], { asked: 1, asking: true, shown: '2', noteText: 'new words' })),
  ...([['close-asks-then-keeps', 390, call('close')], ['open-asks-then-keeps', 1400, call('open', { id: '5' })]] as const).map(
    ([name, width, asks]) => api(`methods-and-row-refresh/${name}`, 'close(), open(), DP-7',
      [...typed(width), asks, keep], { ...kept, stepsAdded: 1, entriesAdded: 1 })),
  api('methods-and-row-refresh/mark-row', 'markRow(), DP-10', [page(1400), choose('2'), { do: 'redraw-list' }, call('markRow')],
    { currentRow: '2' }),
  api('methods-and-row-refresh/reload', 'reload()', [page(390), choose('2'), reading('failing'), call('reload')],
    { readAnew: ['2'], saysFailed: true }),

  ...([
    ['another-row', [page(1400), choose('2'), choose('5')], ['2', '5']],
    ['back', [page(390), choose('4'), follow, back], ['4', '5', '4']],
    ['closed', [page(390), choose('2'), close('Close')], ['2', null]],
    ['same-row-again', [page(1400), choose('2'), choose('2')], ['2']],
    ['change-of-size', [page(1400), choose('2'), resize(390)], ['2']],
    ['shared-address', [page(390, { record: '7' })], ['7']],
  ] as const).map(([name, steps, changes]) =>
    api(`change-event/${name}`, 'detail-panel-change', [...steps], { changes: [...changes] })),
  ...([
    ['go-on-after-close', [page(390), choose('2'), goOn, close('Close')]],
    ['go-on-after-close-by-the-page', [page(1400), choose('2'), goOn, call('close')]],
    ['go-on-after-a-link', [page(390), choose('4'), follow, goOn, close('Close')]],
    ['go-on-after-discard', [...typed(390), goOn, close('Close'), { do: 'decide', with: 'discard' }]],
  ] as const).map(([name, steps]) =>
    api(`change-event/${name}`, 'detail-panel-change', [...steps], { wentOnTo: goOn.to })),

  api('styling-contract/pieces-of-a-record', 'the pieces, PP-2', [page(390, { record: 'full' })], { pieces: PIECES_OF_A_RECORD }),
  api('styling-contract/pieces-after-a-link', 'the pieces, PP-2', [page(390), choose('4'), follow], { pieces: ['back'] }),
  api('styling-contract/pieces-while-loading', 'the pieces, PP-2', [page(390), reading('held'), choose('5')],
    { pieces: ['message'] }),
  api('styling-contract/pieces-after-a-failure', 'the pieces, PP-2', [page(390), reading('failing'), choose('5')],
    { pieces: ['message', 'action'] }),
  ...COLOURS.map((property) =>
    api(`styling-contract/${property}`, 'the custom properties, PP-5', [page(390), { do: 'colour', property: `--${property}` }],
      { takesColour: true })),
];

const shared = (name: string, description: string, steps: Parameters<typeof graded>[2], expect: Record<string, unknown>) =>
  graded(`shared/plain-parts-and-record-rules/${name}`, description, steps, expect);
/** PP-3 to PP-5 and RV-11, as far as they can be read on this part. */
const sharedRules = [
  shared('words-heard-refused-link', 'RV-8, DP-9', [page(390, { record: 'bad-link' })], { wordsHeard: true }),
  shared('words-heard-no-value', 'RV-1', [page(390, { record: 'blank' })], { wordsHeard: true }),
  shared('targets-of-a-record', 'PP-4', [page(390, { record: 'full' })], { shown: 'full', smallTargets: 0 }),
  shared('targets-after-a-link', 'PP-4', [page(390), choose('4'), follow], { shown: '5', smallTargets: 0 }),
  shared('targets-after-a-failure', 'PP-4', [page(390), reading('failing'), choose('3')], { saysFailed: true, smallTargets: 0 }),
  shared('targets-of-the-question', 'PP-4, DP-7', [...typed(390), close('Close')], { asking: true, smallTargets: 0 }),
  shared('contrast-of-a-record', 'PP-5', [page(390, { record: 'full' })], { shown: 'full', lowContrast: 0 }),
  shared('contrast-after-a-failure', 'PP-5', [page(390), reading('failing'), choose('3')], { saysFailed: true, lowContrast: 0 }),
  shared('text-written-as-given', 'RV-11', [page(390, { record: 'numbers' })], { text: ['2026', '007'] }),
];

// DP-1 and DP-10 to DP-12: forms, names, small screens, gestures
type Steps = Parameters<typeof graded>[2];
const under = (group: string) => (name: string, description: string, steps: Steps, expect: Record<string, unknown>) =>
  graded(`${group}/${name}`, description, steps, expect);
const boundary = under('forms/container-and-property-boundaries');
const coverage = under('forms/coverage-and-sheet-height');
const names = under('accessibility/roles-names-current-row');
const small = under('small/keyboard-table-and-reduced-motion');
const gesture = under('gestures/control-handle-and-edges');
/** Widths other than the rule page's examples, so that widths written into a part do not pass. */
const OWN_WIDTHS = { '--detail-pane-min': '1100px', '--detail-drawer-min': '800px' };
const open2 = (width: number, more: Record<string, unknown> = {}) => [page(width, more), choose('2')];
const narrow = (more: Record<string, unknown> = {}) => page(320, { textSize: 200, ...more });
const fits = { closeInSight: true, sideScroll: false, cutOff: false };
const swipe = (from: 'left' | 'right' | 'bottom') => ({ do: 'swipe', from });
// DP-10: a record list with one or two panels on it, each with the prefix of its own links.
const marksPage = (panels: string[], list: Array<{ title: string; note?: string; action?: string; own?: boolean }>) => (
  { do: 'render-marks', width: 1400, panels, list });
const opens = (panel: number, id: string) => ({ do: 'call', call: 'open', id, panel });
const closes = (panel: number) => ({ do: 'call', call: 'close', panel });
const ONE = ['item-'];
const TWO = ['item-', 'note-'];
const TWO_KINDS = ['item-1', 'item-2', 'item-3', 'note-1', 'note-2'].map((title) => ({ title }));
/** What a list of `rows` record rows shows when the rows at `at`, counted from zero, are current (RL-17). */
const onTitles = (rows: number, at: number[]) => ({
  currentAt: Array.from({ length: rows }, (_, i) => (at.includes(i) ? ['title'] : [])),
  currentValues: at.map(() => 'true'),
  currentProperty: Array.from({ length: rows }, (_, i) => at.includes(i)),
});

const layout = [
  boundary('narrow-room-in-a-wide-window', 'DP-1', open2(390, { window: 1400 }), { form: 'sheet' }),
  boundary('middle-room-in-a-wide-window', 'DP-1', open2(900, { window: 1400 }), { form: 'drawer' }),
  boundary('the-room-changes-and-the-window-does-not', 'DP-1, DP-2', [...open2(1400), { do: 'room', width: 390 }], { form: 'sheet' }),
  ...([['just-under-the-pane-width', 1099, 'drawer'], ['at-the-pane-width', 1100, 'pane'],
    ['just-under-the-drawer-width', 799, 'sheet'], ['at-the-drawer-width', 800, 'drawer']] as const).map(([name, width, form]) =>
    boundary(name, 'DP-1', open2(width, { sizes: OWN_WIDTHS }), { form })),
  ...([['just-under-the-own-pane-width', 'pane', 1, 'drawer'], ['at-the-own-pane-width', 'pane', 0, 'pane'],
    ['just-under-the-own-drawer-width', 'drawer', 1, 'sheet'], ['at-the-own-drawer-width', 'drawer', 0, 'drawer']] as const)
    .map(([name, own, less, form]) =>
      boundary(`no-width-given-${name}`, 'DP-1', [{ do: 'render', own, less }, choose('2')], { form })),
  // A value that is no length, read where only the part's own default gives the right form.
  ...([['pane-width-that-is-no-length-at-the-own-width', 'pane', 0, '--detail-pane-min', 'pane'],
    ['pane-width-that-is-no-length-under-the-own-width', 'pane', 1, '--detail-pane-min', 'drawer'],
    ['drawer-width-that-is-no-length-at-the-own-width', 'drawer', 0, '--detail-drawer-min', 'drawer'],
    ['drawer-width-that-is-no-length-under-the-own-width', 'drawer', 1, '--detail-drawer-min', 'sheet']] as const)
    .map(([name, own, less, property, form]) =>
      boundary(name, 'DP-1', [{ do: 'render', own, less, sizes: { [property]: 'wide' } }, choose('2')], { form })),
  boundary('pane-takes-the-width-given', 'DP-1', open2(1400, { sizes: { '--detail-width': '520px' } }), { widthAsSet: true }),
  boundary('drawer-takes-the-width-given', 'DP-1', open2(900, { sizes: { '--detail-width': '520px' } }), { widthAsSet: true }),
  ...([['pane-width-that-is-no-length', 390, '--detail-pane-min'], ['drawer-width-that-is-no-length', 390, '--detail-drawer-min'],
    ['width-that-is-no-length', 1400, '--detail-width']] as const).map(([name, width, property]) =>
    boundary(name, 'DP-1', open2(width, { sizes: { [property]: 'wide' } }), { shown: '2', sameAsUnset: true })),
  ...([['pane-width-that-is-no-length-in-a-wide-room', 1400, '--detail-pane-min'],
    ['drawer-width-that-is-no-length-in-a-wide-room', 900, '--detail-drawer-min']] as const).map(([name, width, property]) =>
    boundary(name, 'DP-1', open2(width, { sizes: { [property]: 'wide' } }), { shown: '2', sameAsUnset: true })),

  coverage('pane-covers-nothing', 'DP-1', open2(1400), { shown: '2', listCovered: false, behindDimmed: false }),
  coverage('drawer-over-the-list-from-the-side', 'DP-1', open2(900),
    { listCovered: true, panelOverList: true, behindDimmed: true, atSide: true }),
  coverage('sheet-from-the-bottom', 'DP-1', open2(390), { panelOverList: true, behindDimmed: true, atBottom: true }),
  coverage('short-record', 'DP-1', [page(390, { record: 'plain' })], { shown: 'plain', blankBelow: false, listStripInSight: true }),
  coverage('long-record-in-a-low-window', 'DP-1', open2(390, { height: 320 }), { shown: '2', listStripInSight: true }),

  names('pane', 'DP-10', open2(1400), { panelRole: 'region', modal: false, namedByTitle: true }),
  names('drawer', 'DP-10', open2(900), { panelRole: 'dialog', modal: true, namedByTitle: true }),
  names('sheet', 'DP-10', open2(390), { panelRole: 'dialog', modal: true, namedByTitle: true }),
  names('name-after-a-link', 'DP-10', [page(390), choose('4'), follow], { namedByTitle: true }),
  names('name-while-loading', 'DP-10, DP-9', [page(390), reading('held'), choose('5')], { namedByTitle: true }),
  names('name-after-a-link-in-a-pane', 'DP-10', [page(1400), choose('4'), follow], { namedByTitle: true }),
  names('name-while-loading-in-a-pane', 'DP-10, DP-9', [page(1400), reading('held'), choose('5')], { namedByTitle: true }),
  names('current-row-after-another-row', 'DP-10', [page(1400), choose('2'), choose('5')],
    { currentRow: '5', currentRows: 1, currentValue: 'true' }),
  names('current-row-after-a-link', 'DP-10', [page(390), choose('4'), follow], { currentRow: '5', currentRows: 1 }),
  names('current-row-after-back', 'DP-10', [page(390), choose('4'), follow, back], { currentRow: '4', currentRows: 1 }),
  names('current-row-on-a-shared-address', 'DP-10', [page(1400, { record: '7' })], { currentRow: '7', currentRows: 1 }),
  names('no-current-row-after-closing', 'DP-10', [...open2(390), close('Close')], { currentRows: 0 }),
  names('close-named-in-a-pane', 'DP-10', open2(1400), { closeNamed: true }),
  names('two-panels-mark-their-own', 'DP-10', [marksPage(TWO, TWO_KINDS), opens(1, '2'), opens(2, '1')],
    { markedRowsBefore: ['item-2'], markedRows: ['item-2', 'note-1'], panelShows: ['2', '1'],
      ...onTitles(5, [1, 3]) }),
  names('one-of-two-panels-closes', 'DP-10', [marksPage(TWO, TWO_KINDS), opens(1, '2'), opens(2, '1'), closes(1)],
    { markedRowsBefore: ['item-2', 'note-1'], markedRows: ['note-1'], panelShows: [null, '1'], ...onTitles(5, [3]) }),
  names('one-of-two-panels-moves-on', 'DP-10', [marksPage(TWO, TWO_KINDS), opens(1, '2'), opens(2, '1'), opens(1, '3')],
    { markedRowsBefore: ['item-2', 'note-1'], markedRows: ['item-3', 'note-1'], panelShows: ['3', '1'],
      ...onTitles(5, [2, 3]) }),
  names('two-panels-on-one-record-and-one-closes', 'DP-10',
    [marksPage(['item-', 'item-'], TWO_KINDS), opens(1, '2'), opens(2, '2'), closes(2)],
    { markedRowsBefore: ['item-2'], panelShowsBefore: ['2', '2'], markedRows: ['item-2'], panelShows: ['2', null],
      ...onTitles(5, [1]) }),
  names('two-panels-on-one-record-and-the-first-closes', 'DP-10',
    [marksPage(['item-', 'item-'], TWO_KINDS), opens(1, '2'), opens(2, '2'), closes(1)],
    { markedRowsBefore: ['item-2'], panelShowsBefore: ['2', '2'], markedRows: ['item-2'], panelShows: [null, '2'],
      ...onTitles(5, [1]) }),
  names('two-panels-on-one-record-and-the-first-moves-on', 'DP-10',
    [marksPage(['item-', 'item-'], TWO_KINDS), opens(1, '2'), opens(2, '2'), opens(1, '3')],
    { markedRowsBefore: ['item-2'], panelShowsBefore: ['2', '2'], markedRows: ['item-2', 'item-3'],
      panelShows: ['3', '2'], ...onTitles(5, [1, 2]) }),
  names('a-link-in-a-note-is-not-the-row', 'DP-10',
    [marksPage(ONE, [{ title: 'item-5', note: 'item-3' }, { title: 'item-3' }]), opens(1, '3')],
    { markedRows: ['item-3'], panelShows: ['3'], ...onTitles(2, [1]) }),
  names('a-link-in-an-action-is-not-the-row', 'DP-10',
    [marksPage(ONE, [{ title: 'item-5', action: 'item-3' }, { title: 'item-3' }]), opens(1, '3')],
    { markedRows: ['item-3'], panelShows: ['3'], ...onTitles(2, [1]) }),
  names('a-record-with-no-row-has-no-mark', 'DP-10',
    [marksPage(ONE, [{ title: 'item-5', note: 'item-3', action: 'item-3' }, { title: 'item-7' }]),
      opens(1, '5'), opens(1, '3')],
    { markedRowsBefore: ['item-5'], markedRows: [], panelShows: ['3'], ...onTitles(2, []) }),

  small('narrow-full-record', 'DP-12', [narrow({ record: 'full' })], fits),
  small('narrow-after-a-link', 'DP-12', [narrow(), choose('4'), follow], fits),
  small('narrow-after-a-failure', 'DP-12', [narrow(), reading('failing'), choose('3')], { saysFailed: true, ...fits }),
  small('narrow-question', 'DP-12, DP-7', [narrow(), choose('2'), type('new words'), close('Close')],
    { asking: true, sideScroll: false, cutOff: false }),
  small('wide-table-narrow', 'DP-12', [narrow({ record: 'wide' })], { sideScroll: false, tableReached: true }),
  small('on-screen-keyboard', 'DP-12', [page(390, { record: 'send' }), { do: 'keyboard-up' }],
    { fieldReachable: true, sendReachable: true }),
  ...([['pane', 1400], ['drawer', 900], ['sheet', 390]] as const).map(([form, width]) =>
    small(`less-motion-${form}`, 'DP-12', open2(width, { lessMotion: true }), { shown: '2', animated: false })),
  small('less-motion-closing', 'DP-12', [...open2(390, { lessMotion: true }), close('Close')], { shown: null, animated: false }),

  ...([['pane', 1400], ['drawer', 900], ['sheet', 390]] as const).map(([form, width]) =>
    gesture(`no-handle-that-does-nothing-${form}`, 'DP-11', open2(width), { shown: '2', deadHandle: false })),
  ...(['left', 'right'] as const).map((from) =>
    gesture(`sheet-from-the-${from}-edge`, 'DP-11', [...open2(390), swipe(from)], { shown: '2', movedWithSwipe: false })),
  gesture('drawer-from-the-bottom-edge', 'DP-11', [...open2(900), swipe('bottom')], { shown: '2', movedWithSwipe: false }),
];

// What a reader of a page in use meets
/** An id that an address can only hold encoded: a slash, a space, a letter outside ASCII and a percent sign. */
const ODD = 'a/é %41';
const odd = (width: number, more: Record<string, unknown> = {}) => page(width, { also: ODD, ...more });
const oddShown = { shown: ODD, contentOf: ODD, currentRow: ODD };
const encoding = under('address/ids-that-need-encoding');
const stays = under('unsaved/navigation-outcomes');
const fields = under('unsaved/change-detection-and-saved');
const set = (field: 'box' | 'list' | 'file', to: string) => ({ do: 'set', field, to });
const withFields = (width: number) => [page(width, { fields: true }), choose('2')];
const setSize = (property: string, value: string) => ({ do: 'set-size', property, value });
const keptHere = { asked: 1, asking: false, shown: '2', addressRecord: '2', noteText: 'new words' };
const inUse = [
  encoding('chosen-and-reloaded', 'DP-3', [odd(1400), choose(ODD), reloadPage], oddShown),
  encoding('shared', 'DP-3', [odd(390, { record: ODD })], oddShown),
  encoding('opened-by-the-page', 'DP-3, open()', [odd(1400), call('open', { id: ODD })], oddShown),
  graded('address/fragment-that-names-no-record/without-the-prefix', 'DP-3', [page(1400, { fragment: '7' })],
    { shown: null, currentRows: 0, listDrawn: true }),

  api('load-lifecycle/abort-after-a-sort', 'load signal of a read not yet answered; the order that the list shows',
    [page(1400), reading('held'), choose('1'), choose('3'), { do: 'sort', last: '1' }],
    { abortedReads: ['1'], liveReads: ['3'] }),
  names('a-title-that-is-the-pages-own-link', 'DP-10',
    [marksPage(ONE, [{ title: 'item-5' }, { title: 'item-3', own: true }]), opens(1, '3')],
    { markedRows: ['item-3'], panelShows: ['3'], currentAt: [[], ['row']], currentValues: ['true'],
      currentProperty: [false, true] }),

  stays('escape-in-a-sheet-keep', 'DP-7, DP-5', [...typed(390), close('Escape'), keep], { ...keptHere, focusOn: 'note' }),
  stays('escape-in-a-drawer-keep', 'DP-7, DP-5', [...typed(900), close('Escape'), keep], { ...keptHere, focusOn: 'note' }),
  stays('drawer-close-and-beside-keep', 'DP-7, DP-5', [...typed(900), close('Close'), keep, close('beside'), keep],
    { ...keptHere, asked: 2 }),
  stays('back-control-keep', 'DP-7, DP-4', [page(390), choose('4'), follow, type('new words'), panelBack, keep],
    { asked: 1, asking: false, shown: '5', addressRecord: '5', noteText: 'new words' }),
  stays('back-control-discard', 'DP-7, DP-4', [page(390), choose('4'), follow, type('new words'), panelBack, discard],
    { asked: 1, asking: false, shown: '4', addressRecord: '4', noteText: 'old note' }),
  stays('forward-keeps-the-text', 'DP-7, DP-4',
    [page(390), choose('4'), follow, back, type('new words'), forward, keep],
    { shown: '4', addressRecord: '4', noteText: 'new words' }),

  fields('box', 'DP-7', [...withFields(390), set('box', 'ticked'), close('Close'), keep],
    { asked: 1, shown: '2', boxTicked: true }),
  fields('box-changed-back', 'DP-7',
    [...withFields(1400), set('box', 'ticked'), close('Close'), keep, set('box', 'unticked'), choose('5')],
    { asked: 1, shown: '5' }),
  fields('list', 'DP-7', [...withFields(390), set('list', 'two'), close('Close'), keep],
    { asked: 1, shown: '2', listChoice: 'two' }),
  fields('list-changed-back', 'DP-7',
    [...withFields(1400), set('list', 'two'), close('Close'), keep, set('list', 'one'), choose('5')],
    { asked: 1, shown: '5' }),
  fields('file', 'DP-7', [...withFields(390), set('file', 'made-up.txt'), close('Close'), keep],
    { asked: 1, shown: '2', fileName: 'made-up.txt' }),
  // Keeping must not count as saving: the next close asks again.
  fields('file-close-again', 'DP-7',
    [...withFields(390), set('file', 'made-up.txt'), close('Close'), keep, close('Close'), keep],
    { asked: 2, shown: '2', fileName: 'made-up.txt' }),
  // One field is put back and another stays changed.
  fields('one-field-restored', 'DP-7',
    [...withFields(390), type('new words'), set('box', 'ticked'), set('box', 'unticked'), close('Close'), keep],
    { asked: 1, shown: '2', noteText: 'new words', boxTicked: false }),

  boundary('just-under-a-pane-width-in-inches', 'DP-1', open2(1103, { sizes: { '--detail-pane-min': '11.5in' } }),
    { form: 'drawer' }),
  boundary('at-a-pane-width-in-inches', 'DP-1', open2(1104, { sizes: { '--detail-pane-min': '11.5in' } }), { form: 'pane' }),
  boundary('width-given-in-inches', 'DP-1', open2(1400, { sizes: { '--detail-width': '5.5in' } }), { widthAsSet: true }),
  boundary('pane-width-changed-while-open', 'DP-1, DP-2',
    [...open2(1400), setSize('--detail-pane-min', '1500px'), resize(1399)], { shown: '2', form: 'drawer' }),
  boundary('width-changed-while-open', 'DP-1, DP-2',
    [...open2(1400), setSize('--detail-width', '540px'), resize(1399)], { shown: '2', widthAsSet: true }),
];

export const detailPanelSuite: ConformanceVectorSuite = {
  standard: 'detail-panel',
  contract,
  vectors: [
    {
      id: 'detail-panel/back/sheet-closes-at-the-same-place', contract, description: 'DP-4, DP-8',
      steps: [page(390), choose('14'), back],
      expect: { shown: null, addressRecord: null, listPlace: 'same', focusOn: 'row:14' },
      observeVia: ['shown', 'addressRecord', 'listPlace', 'focusOn'],
    },
    {
      id: 'detail-panel/history/one-back-after-several-rows', contract, description: 'DP-4',
      steps: [page(1400), choose('1'), choose('2'), choose('3'), back],
      expect: { shown: null, currentRow: null, addressRecord: null, onPageBefore: false },
      observeVia: ['shown', 'currentRow', 'addressRecord', 'onPageBefore'],
    },
    {
      id: 'detail-panel/history/back-from-a-link-inside-sheet', contract, description: 'DP-4',
      steps: [page(390), choose('4'), follow, back],
      expect: { shown: '4', addressRecord: '4', form: 'sheet' },
      observeVia: ['shown', 'addressRecord', 'form'],
    },
    {
      id: 'detail-panel/history/back-from-a-link-inside-pane', contract, description: 'DP-4',
      steps: [page(1400), choose('4'), follow, back],
      expect: { shown: '4', addressRecord: '4', form: 'pane' },
      observeVia: ['shown', 'addressRecord', 'form'],
    },
    {
      id: 'detail-panel/history/row-after-a-link-starts-anew', contract, description: 'DP-4',
      steps: [page(1400), choose('4'), follow, choose('9'), back],
      expect: { shown: null, addressRecord: null, onPageBefore: false },
      observeVia: ['shown', 'addressRecord', 'onPageBefore'],
    },
    {
      id: 'detail-panel/opening/sheet-takes-the-focus-to-the-title', contract, description: 'DP-8',
      steps: [page(390), choose('2')],
      expect: { shown: '2', focusOn: 'title' },
      observeVia: ['shown', 'focusOn'],
    },
    {
      id: 'detail-panel/opening/pane-leaves-the-focus-on-the-row', contract, description: 'DP-8',
      steps: [page(1400), choose('2', 'Enter')],
      expect: { shown: '2', focusOn: 'row:2' },
      observeVia: ['shown', 'focusOn'],
    },
    {
      id: 'detail-panel/closing/close-leaves-no-step', contract, description: 'DP-5',
      steps: [page(390), choose('2'), follow, close('Close'), back],
      expect: { onPageBefore: true },
      observeVia: ['onPageBefore'],
    },
    {
      id: 'detail-panel/closing/escape-leaves-no-step', contract, description: 'DP-5',
      steps: [page(390), choose('2'), follow, close('Escape'), back],
      expect: { onPageBefore: true },
      observeVia: ['onPageBefore'],
    },
    {
      id: 'detail-panel/closing/press-beside-leaves-no-step', contract, description: 'DP-5',
      steps: [page(390), choose('2'), follow, close('beside'), back],
      expect: { onPageBefore: true },
      observeVia: ['onPageBefore'],
    },
    {
      id: 'detail-panel/closing/focus-returns-to-the-row-came-from', contract, description: 'DP-8',
      steps: [page(390), choose('2'), follow, close('Close')],
      expect: { shown: null, addressRecord: null, focusOn: 'row:2' },
      observeVia: ['shown', 'addressRecord', 'focusOn'],
    },
    {
      id: 'detail-panel/address/close-from-a-shared-address', contract, description: 'DP-5, DP-8',
      steps: [page(390, { record: '7' }), close('Close')],
      expect: { shown: null, addressRecord: null, onPageBefore: false, stepsAdded: 0, focusOn: 'row:7' },
      observeVia: ['shown', 'addressRecord', 'onPageBefore', 'stepsAdded', 'focusOn'],
    },
    {
      id: 'detail-panel/address/close-after-a-link-shows-the-list', contract, description: 'DP-5',
      steps: [page(390, { record: '7' }), follow, close('Close')],
      expect: { shown: null, addressRecord: null, onPageBefore: false },
      observeVia: ['shown', 'addressRecord', 'onPageBefore'],
    },
    {
      id: 'detail-panel/address/close-after-a-link-from-a-shared-address', contract, description: 'DP-5',
      steps: [page(390, { record: '7' }), follow, close('Close'), back],
      expect: { onPageBefore: true },
      observeVia: ['onPageBefore'],
    },
    {
      id: 'detail-panel/size/widen-keeps-the-record', contract, description: 'DP-2',
      steps: [page(390), choose('6'), resize(1400)],
      expect: { shown: '6', form: 'pane', stepsAdded: 1, entriesAdded: 1 },
      observeVia: ['shown', 'form', 'stepsAdded', 'entriesAdded'],
    },
    {
      id: 'detail-panel/size/widen-and-narrow-keeps-the-record', contract, description: 'DP-2',
      steps: [page(390), choose('6'), resize(1400), resize(390)],
      expect: { shown: '6', form: 'sheet', stepsAdded: 1, entriesAdded: 1 },
      observeVia: ['shown', 'form', 'stepsAdded', 'entriesAdded'],
    },
    {
      id: 'detail-panel/small/large-text-on-a-narrow-screen', contract, description: 'DP-12',
      steps: [page(320, { textSize: 200 }), choose('1')],
      expect: { closeInSight: true, sideScroll: false, cutOff: false },
      observeVia: ['closeInSight', 'sideScroll', 'cutOff'],
    },
    {
      id: 'detail-panel/text/written-as-text', contract, description: 'DP-9, RV-10',
      steps: [page(390, { record: 'markup' })],
      expect: { text: ['<b>Title</b>', '<s>Trail</s>', '<u>State</u>', '<img src=x>'], noElementFromText: ['b', 's', 'u', 'img'], matchers: { text: 'deep-equal', noElementFromText: 'deep-equal' } },
      observeVia: ['text', 'noElementFromText'],
    },
    {
      id: 'detail-panel/links/refused-scheme', contract, description: 'DP-9, RV-6, RV-8',
      steps: [page(390, { record: 'bad-link' })],
      expect: { text: ['Jobs'], unsafeLinks: 0, saysNotAllowed: 2, matchers: { text: 'deep-equal' } },
      observeVia: ['text', 'unsafeLinks', 'saysNotAllowed'],
    },
    {
      id: 'detail-panel/words/reader-message-shown-as-text', contract, description: 'DP-9, RV-10',
      steps: [page(390, { record: 'refused' })],
      expect: { text: ['<em>Sign in</em> first.'], noElementFromText: ['em'], matchers: { text: 'deep-equal', noElementFromText: 'deep-equal' } },
      observeVia: ['text', 'noElementFromText'],
    },
    {
      id: 'detail-panel/words/other-error-message-not-shown', contract, description: 'DP-9',
      steps: [page(390, { record: 'broken' })],
      expect: { noText: ['secret at line 3'], stillLoading: false, matchers: { noText: 'deep-equal' } },
      observeVia: ['noText', 'stillLoading'],
    },
    {
      id: 'detail-panel/words/no-such-record', contract, description: 'DP-9',
      steps: [page(390, { record: 'nobody' })],
      expect: { saysNotThere: true, stillLoading: false },
      observeVia: ['saysNotThere', 'stillLoading'],
    },
    {
      id: 'detail-panel/words/list-usable-after-no-such-record', contract, description: 'DP-9',
      steps: [page(390, { record: 'nobody' }), close('Close'), choose('1')],
      expect: { shown: '1', addressRecord: '1' },
      observeVia: ['shown', 'addressRecord'],
    },
    {
      id: 'detail-panel/keyboard/pane', contract, description: 'DP-5, DP-8',
      steps: [page(1400), choose('2', 'Enter'), close('Escape')],
      expect: { shown: null, focusOn: 'row:2' },
      observeVia: ['shown', 'focusOn'],
    },
    {
      id: 'detail-panel/keyboard/drawer', contract, description: 'DP-8',
      steps: [page(900), choose('2', 'Enter'), { do: 'tab', times: 20 }, close('Close-by-keyboard')],
      expect: { focusBehind: false, shown: null, focusOn: 'row:2' },
      observeVia: ['focusBehind', 'shown', 'focusOn'],
    },
    {
      id: 'detail-panel/keyboard/sheet', contract, description: 'DP-8',
      steps: [page(390), choose('2', 'Enter'), { do: 'tab', times: 20 }, close('Close-by-keyboard')],
      expect: { focusBehind: false, shown: null, focusOn: 'row:2' },
      observeVia: ['focusBehind', 'shown', 'focusOn'],
    },
    ...unsaved,
    ...loading,
    ...addresses,
    ...histories,
    ...closings,
    ...sizes,
    ...focuses,
    ...links,
    ...element,
    ...sharedRules,
    ...layout,
    ...inUse,
  ],
};
