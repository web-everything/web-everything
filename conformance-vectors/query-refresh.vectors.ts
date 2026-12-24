/**
 * Behavioral conformance vectors for a page that refreshes by itself (rules QR-1 to QR-4 of the query intent).
 * Sample page, steps, keys and the faulty samples of each case: `query-refresh-harness-contract.md`.
 */
import type { ConformanceStep, ConformanceVector, ConformanceVectorSuite } from './schema.js';

const contract = '@webeverything/query-refresh';
const open = (source: 'timer' | 'push', staleness?: 'silent' | 'block'): ConformanceStep =>
  staleness ? { do: 'open', source, staleness } : { do: 'open', source };
const wait = (seconds: number) => ({ do: 'wait', seconds });
const change = (what: 'amount' | 'rows-above' | 'many-rows-above') => ({ do: 'change', what });
/** One period, then the time the driver declares that its page may take to say a failed read. */
const waitForFailure = { do: 'wait-for-failure' };
const answer = (using: 'ok' | 'error' | '403' | '404' | 'none') => ({ do: 'answer', with: using });
const lose = { do: 'lose-connection' };
const mark = { do: 'mark' };
const pause = { do: 'pause' };
const slowest = { do: 'choose-slowest' };
const refresh = { do: 'refresh' };
const filter = (text: string) => ({ do: 'filter', text });
const type = (text: string) => ({ do: 'type', text });
const scrollTo = (row: string) => ({ do: 'scroll-to', row });
const focus = (row: string) => ({ do: 'focus', row });
const openRow = (row: string) => ({ do: 'open-row', row });
const select = (row: string) => ({ do: 'select', row });
const away = (seconds: number) => ({ do: 'background', seconds });

/** `observeVia` is the keys of `expect`, in order; lists are compared as structures. */
function vector(
  id: string,
  description: string,
  steps: ConformanceStep[],
  expect: Record<string, unknown>,
): ConformanceVector {
  const lists = Object.keys(expect).filter((key) => Array.isArray(expect[key]));
  return {
    id: `query-refresh/${id}`,
    contract,
    description,
    steps,
    expect: lists.length ? { ...expect, matchers: Object.fromEntries(lists.map((key) => [key, 'deep-equal'])) } : expect,
    observeVia: Object.keys(expect),
  };
}

export const queryRefreshSuite: ConformanceVectorSuite = {
  standard: 'query-refresh',
  contract,
  vectors: [
    // QR-1
    vector('said/refused-answer-removes-the-data', 'QR-1', [open('timer'), answer('403'), wait(15)],
      { oldDataShown: false, saysRemoved: true }),
    vector('said/gone-answer-removes-the-data', 'QR-1', [open('timer'), answer('404'), wait(15)],
      { oldDataShown: false, saysRemoved: true }),
    vector('said/refused-data-stays-away', 'QR-1',
      [open('timer'), answer('403'), wait(15), answer('error'), waitForFailure],
      { oldDataShown: false }),
    vector('said/gone-data-stays-away', 'QR-1',
      [open('timer'), answer('404'), wait(15), answer('error'), waitForFailure],
      { oldDataShown: false }),
    vector('said/failure-keeps-data-and-time', 'QR-1', [open('timer'), answer('error'), waitForFailure],
      { amount: 100, readTimeTrue: true, saysNotRefreshed: true }),
    vector('said/failure-keeps-data-and-time-with-silent', 'QR-1',
      [open('timer', 'silent'), answer('error'), waitForFailure],
      { amount: 100, readTimeTrue: true, saysNotRefreshed: true }),
    vector('said/age-stays-true', 'QR-1', [open('timer'), answer('error'), wait(600)],
      { readTimeTrue: true }),
    vector('said/new-read-new-time', 'QR-1', [open('timer'), wait(300), change('amount'), wait(15)],
      { amount: 120, readTimeTrue: true, saysNotRefreshed: false }),
    vector('push/quiet-connection-is-up-to-date', 'QR-1', [open('push'), wait(300)],
      { readTimeTrue: true, saysNotRefreshed: false }),
    vector('push/lost-connection-is-a-failure', 'QR-1', [open('push'), wait(30), lose, wait(120)],
      { amount: 100, readTimeTrue: true, saysNotRefreshed: true }),

    // QR-2
    vector('pause/control-on-a-timer-page', 'QR-2', [open('timer')],
      { controlInSight: true, saysPaused: false }),
    vector('pause/control-on-a-push-page', 'QR-2', [open('push')],
      { controlInSight: true }),
    vector('pause/holds-timer-changes', 'QR-2', [open('timer'), pause, change('amount'), wait(120)],
      { amount: 100, saysPaused: true }),
    vector('pause/holds-pushed-changes', 'QR-2', [open('push'), pause, change('amount'), wait(60)],
      { amount: 100, saysPaused: true }),
    vector('pause/refresh-by-hand', 'QR-2', [open('timer'), pause, wait(60), change('amount'), refresh, wait(5)],
      { amount: 120, readTimeTrue: true, saysPaused: true }),
    vector('pause/holds-through-a-filter', 'QR-2', [open('timer'), pause, filter('1'), wait(1), change('amount'), wait(60)],
      { amount: 100, saysPaused: true }),
    vector('pause/holds-after-the-background', 'QR-2', [open('timer'), pause, change('amount'), away(600), wait(60)],
      { amount: 100, readTimeTrue: true, saysPaused: true }),
    vector('pause/block-hides-a-stale-value', 'QR-2', [open('timer', 'block'), pause, wait(60)],
      { amount: null, readTimeTrue: true, saysPaused: true }),
    vector('frequency/choice-changes-the-reading', 'QR-2', [open('timer'), mark, wait(120), slowest, mark, wait(120)],
      { fewerReads: true }),
    vector('frequency/holds-through-a-filter', 'QR-2',
      [open('timer'), slowest, filter('1'), wait(1), change('amount'), wait(60)],
      { amount: 100 }),
    vector('frequency/holds-after-the-background', 'QR-2',
      [open('timer'), slowest, away(30), wait(1), change('amount'), wait(60)],
      { amount: 100 }),
    vector('age/true-after-the-background', 'QR-1, QR-2', [open('timer'), away(600)],
      { readTimeTrue: true }),

    // QR-3
    vector('place/rows-added-above', 'QR-3', [open('timer'), scrollTo('10'), change('rows-above'), wait(15)],
      { firstRowInView: '10' }),
    vector('place/rows-added-above-the-top', 'QR-3', [open('timer'), change('many-rows-above'), wait(15)],
      { rowOneInView: true }),
    vector('place/focus-stays', 'QR-3', [open('timer'), focus('3'), change('amount'), wait(15)],
      { focusOn: 'row:3' }),
    vector('place/open-and-selected-stay', 'QR-3', [open('timer'), openRow('2'), select('4'), change('amount'), wait(15)],
      { openRows: ['2'], selectedRows: ['4'] }),
    vector('place/filter-and-typed-text-stay', 'QR-3', [open('timer'), filter('1'), type('hello'), change('amount'), wait(15)],
      { filterText: '1', typedText: 'hello', rowsMatchFilter: true }),
    vector('place/reader-goes-on-during-a-refresh', 'QR-3', [open('timer'), answer('none'), wait(15), type('hello')],
      { typedText: 'hello' }),
    vector('place/block-keeps-the-place', 'QR-3', [open('timer', 'block'), scrollTo('10'), focus('12'), answer('none'), wait(60)],
      { amount: null, firstRowInView: '10', focusOn: 'row:12' }),

    // QR-4
    vector('quiet/automatic-refresh', 'QR-4', [open('timer'), mark, change('amount'), wait(60)],
      { announcedAtMostOnce: true }),
    vector('quiet/failing-said-once', 'QR-4', [open('timer'), mark, answer('error'), waitForFailure, wait(60)],
      { announced: 1 }),
    vector('quiet/lost-connection-said-once', 'QR-4', [open('push'), mark, lose, wait(120)],
      { announced: 1 }),
    vector('quiet/recovery-said-at-most-once', 'QR-1, QR-4',
      [open('timer'), answer('error'), waitForFailure, answer('ok'), mark, wait(60)],
      { announcedAtMostOnce: true, saysNotRefreshed: false }),
    vector('quiet/refresh-by-hand-says-its-result', 'QR-4', [open('timer'), pause, wait(1), mark, refresh, wait(5)],
      { announced: 1 }),
    vector('quiet/failing-again-by-hand', 'QR-4',
      [open('timer'), answer('error'), waitForFailure, pause, wait(1), mark, refresh, waitForFailure],
      { announced: 1 }),
    vector('quiet/refresh-by-hand-at-a-chosen-frequency', 'QR-4',
      [open('timer'), slowest, wait(1), mark, refresh, wait(5)],
      { announced: 1 }),
    vector('quiet/failing-again-by-hand-at-a-chosen-frequency', 'QR-4',
      [open('timer'), answer('error'), waitForFailure, slowest, wait(1), mark, refresh, waitForFailure],
      { announced: 1 }),
    vector('block/failure-keeps-the-value-hidden', 'QR-1, QR-4',
      [open('timer', 'block'), answer('error'), waitForFailure, wait(60)],
      { amount: null, saysNotRefreshed: true }),
  ],
};
