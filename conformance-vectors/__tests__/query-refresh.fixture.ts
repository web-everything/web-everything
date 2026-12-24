/**
 * A small model of the sample page of `query-refresh-harness-contract.md`, on a virtual clock. It is test data for
 * the suite, not an implementation: with no fault it keeps QR-1 to QR-4, and each fault breaks one thing.
 */
import type { ConformanceVector } from '../schema.js';

export type Fault =
  | 'refusal-kept' | 'gone-kept' | 'failure-clears' | 'silent-hides-failure' | 'age-frozen' | 'first-time-kept'
  | 'push-shows-last-change' | 'lost-connection-unnoticed' | 'no-control' | 'no-control-on-push'
  | 'pause-keeps-reading' | 'pause-takes-pushes' | 'no-refresh-while-paused' | 'filter-ends-pause'
  | 'return-ends-pause' | 'paused-block-shows' | 'choice-ignored' | 'background-age-frozen'
  | 'keeps-scroll-offset' | 'focus-lost' | 'rows-closed' | 'fields-reset' | 'refresh-blocks' | 'block-replaces-list'
  | 'every-refresh-said' | 'every-failure-said' | 'every-retry-said' | 'recovery-repeats' | 'hand-result-silent'
  | 'repeat-failure-silent' | 'failure-restores-blocked' | 'refusal-forgotten' | 'gone-forgotten'
  | 'failure-never-said' | 'failure-text-stays' | 'choice-forgotten-on-filter' | 'choice-forgotten-in-background'
  | 'top-pushed-down' | 'redraw-drops-filter';

export interface SampleOptions {
  /** The time the driver declares that its page may take to say a failed read; at most 60. */
  readonly saidWithin?: number;
  /** How long this page goes on retrying a failed read, its own or one by hand, before it says so. */
  readonly retryFor?: number;
  /** Other ways a page may keep the rules. It filters on the server, a moment after the text is put in. */
  readonly serverFilter?: boolean;
  /** It goes on reading while paused and holds back what it gets. */
  readonly readsWhilePaused?: boolean;
  /** It reads at once when it comes back from the background. */
  readonly readsOnReturn?: boolean;
  /** It reads at once when the frequency is chosen. */
  readonly readsOnChoose?: boolean;
}

const PERIOD = 10;
const SLOWEST = 300;
const SIGN_EVERY = 15;
const FRESH_WINDOW = 30;
/** The model's rows are all one height; this many fit on the screen. */
const ROWS_IN_VIEW = 8;

export function runVector(
  vector: ConformanceVector,
  fault?: Fault,
  {
    saidWithin = 60, retryFor = 0,
    serverFilter = false, readsWhilePaused = false, readsOnReturn = false, readsOnChoose = false,
  }: SampleOptions = {},
): Record<string, unknown> {
  let now = 0;
  let handDueAt: number | null = null;
  let retryDueAt: number | null = null;
  let filterDueAt: number | null = null;
  let firstFailedAt: number | null = null;
  let textStuck = false;
  let rowsFilteredBy = '';
  let source = 'timer';
  let staleness = 'silent';
  let period = PERIOD;
  let paused = false;
  let background = false;
  let connected = true;
  let answer = 'ok';
  let waiting = false;
  let removed = false;
  let failing = false;
  let serverAmount = 100;
  let serverRows = Array.from({ length: 40 }, (_, i) => String(i + 1));

  let amount: number | null = 100;
  let rows = serverRows;
  let trueReadAt = 0;
  let saidAt = 0;
  let frozenAge: number | null = null;
  let lastTry = 0;

  let offset = 0;
  let focusOn: string | null = null;
  let openRows: string[] = [];
  let selectedRows: string[] = [];
  let filterText = '';
  let typedText = '';

  let announced = 0;
  let ownReads = 0;
  let earlierReads = 0;
  let listReplaced = false;

  const say = () => { announced += 1; };

  const succeeded = () => {
    const changed = amount !== serverAmount;
    amount = serverAmount;
    const anchor = rows[offset];
    rows = serverRows;
    const stays = fault === 'keeps-scroll-offset' || (fault === 'top-pushed-down' && offset === 0);
    if (!stays) offset = Math.max(0, rows.indexOf(anchor));
    if (changed && fault === 'redraw-drops-filter') rowsFilteredBy = '';
    if (changed && fault === 'focus-lost') focusOn = null;
    if (changed && fault === 'rows-closed') { openRows = []; selectedRows = []; }
    if (changed && fault === 'fields-reset') { filterText = ''; typedText = ''; }
    trueReadAt = now;
    if (fault !== 'first-time-kept') saidAt = now;
    removed = false;
  };

  const attempt = (byHand: boolean, retried = false) => {
    lastTry = now;
    if (!byHand) ownReads += 1;
    if (answer === 'none') { waiting = true; return; }
    // A 403 or 404 is an answer and is taken as it comes; only a failed read is tried again.
    if (answer === 'error' && byHand && !retried && retryFor > 0) { handDueAt = now + retryFor; return; }
    if (answer === 'error' && !byHand && !failing && !removed) {
      firstFailedAt ??= now;
      if (now - firstFailedAt < retryFor) { retryDueAt = firstFailedAt + retryFor; return; }
    }
    const refused = answer === '403' && fault !== 'refusal-kept';
    const gone = answer === '404' && fault !== 'gone-kept';
    if (refused || gone) { amount = null; rows = []; removed = true; return; }
    if (answer === 'ok') {
      const recovered = failing;
      succeeded();
      failing = false;
      firstFailedAt = null;
      if (recovered && fault === 'failure-text-stays') textStuck = true;
      if (byHand) { if (fault !== 'hand-result-silent') say(); return; }
      if (recovered || fault === 'recovery-repeats' || fault === 'every-refresh-said') say();
      return;
    }
    if (removed && (fault === 'refusal-forgotten' || fault === 'gone-forgotten')) {
      removed = false;
      amount = 100;
      rows = serverRows;
    }
    if (fault === 'failure-never-said') return;
    const first = !failing;
    failing = true;
    if (fault === 'failure-clears') amount = null;
    if (byHand) { if (!(fault === 'repeat-failure-silent' && !first)) say(); return; }
    if (first || fault === 'every-failure-said') say();
  };

  const tick = () => {
    now += 1;
    // Reads the reader asked for go on, also while paused.
    if (handDueAt === now) { handDueAt = null; attempt(true, true); }
    if (filterDueAt === now) { filterDueAt = null; if (answer === 'ok') succeeded(); }
    if (readsWhilePaused && paused && source === 'timer' && now % period === 0) ownReads += 1;
    if (background || (paused && fault !== 'pause-keeps-reading' && fault !== 'pause-takes-pushes')) return;
    if (source === 'timer') {
      if (paused && fault === 'pause-takes-pushes') return;
      if (!waiting && (now - lastTry >= period || retryDueAt === now)) attempt(false);
      return;
    }
    if (paused) return;
    if (connected) {
      if (now % SIGN_EVERY === 0) {
        trueReadAt = now;
        if (fault !== 'push-shows-last-change') saidAt = now;
      }
      return;
    }
    if (fault === 'lost-connection-unnoticed') { saidAt = now; return; }
    if (!failing) { failing = true; say(); return; }
    if (fault === 'every-retry-said' && now - lastTry >= PERIOD) { lastTry = now; say(); }
  };

  const hidden = () => {
    if (amount === null) return true;
    if (staleness !== 'block' || now - trueReadAt <= FRESH_WINDOW) return false;
    if (paused && fault === 'paused-block-shows') return false;
    return !(failing && fault === 'failure-restores-blocked');
  };

  for (const step of vector.steps) {
    switch (step.do) {
      case 'open':
        source = step.source as string;
        staleness = (step.staleness as string | undefined) ?? 'silent';
        break;
      case 'wait':
        for (let i = 0; i < (step.seconds as number); i += 1) tick();
        if (staleness === 'block' && hidden() && fault === 'block-replaces-list') listReplaced = true;
        break;
      case 'wait-for-failure':
        for (let i = 0; i < PERIOD + saidWithin; i += 1) tick();
        break;
      case 'change':
        if (step.what === 'amount') serverAmount = 120;
        else {
          const added = step.what === 'rows-above' ? 2 : 30;
          serverRows = [...Array.from({ length: added }, (_, i) => String(41 + i)), ...serverRows];
        }
        if (source === 'push' && connected && (!paused || fault === 'pause-takes-pushes')) succeeded();
        break;
      case 'answer': answer = step.with as string; break;
      case 'lose-connection': connected = false; break;
      case 'mark': earlierReads = ownReads; ownReads = 0; announced = 0; break;
      case 'pause': paused = true; break;
      case 'choose-slowest':
        if (fault !== 'choice-ignored') period = SLOWEST;
        // A read that the choice causes is one the reader asked for, so it is not counted.
        if (readsOnChoose) { const counted = ownReads; attempt(false); ownReads = counted; }
        break;
      case 'refresh': if (!(paused && fault === 'no-refresh-while-paused')) attempt(true); break;
      case 'filter':
        filterText = step.text as string;
        rowsFilteredBy = filterText;
        if (serverFilter) filterDueAt = now + 1;
        if (fault === 'choice-forgotten-on-filter') period = PERIOD;
        if (fault === 'filter-ends-pause') paused = false;
        break;
      case 'type': if (!(waiting && fault === 'refresh-blocks')) typedText = step.text as string; break;
      case 'scroll-to': offset = rows.indexOf(step.row as string); break;
      case 'focus': focusOn = `row:${step.row as string}`; break;
      case 'open-row': openRows = [...openRows, step.row as string]; break;
      case 'select': selectedRows = [...selectedRows, step.row as string]; break;
      case 'background': {
        frozenAge = now - saidAt;
        background = true;
        for (let i = 0; i < (step.seconds as number); i += 1) tick();
        background = false;
        if (fault === 'return-ends-pause') paused = false;
        if (fault === 'choice-forgotten-in-background') period = PERIOD;
        if (readsOnReturn && !paused && source === 'timer') attempt(false);
        break;
      }
      default: throw new Error(`unknown step ${step.do}`);
    }
  }

  const backgroundFrozen = fault === 'background-age-frozen' && frozenAge !== null;
  const saidAge = fault === 'age-frozen' ? 0 : backgroundFrozen ? frozenAge : now - saidAt;
  const shownRows = listReplaced ? [] : rows;
  const silentlyHidden = fault === 'silent-hides-failure' && vector.steps[0].staleness === 'silent';
  const observed: Record<string, unknown> = {
    amount: hidden() ? null : amount,
    oldDataShown: amount !== null || rows.length > 0,
    saysRemoved: removed,
    readTimeTrue: !silentlyHidden && saidAge === now - trueReadAt,
    saysNotRefreshed: !silentlyHidden && (failing || textStuck),
    rowOneInView: shownRows.slice(offset, offset + ROWS_IN_VIEW).includes('1'),
    rowsMatchFilter: rowsFilteredBy === filterText,
    controlInSight: !(fault === 'no-control' || (fault === 'no-control-on-push' && source === 'push')),
    saysPaused: paused,
    ownReads,
    fewerReads: ownReads < earlierReads,
    firstRowInView: shownRows.slice(offset, offset + ROWS_IN_VIEW)[0] ?? null,
    focusOn: listReplaced ? null : focusOn,
    openRows,
    selectedRows,
    filterText,
    typedText,
    announced,
    announcedAtMostOnce: announced <= 1,
  };
  return Object.fromEntries(vector.observeVia.map((key) => [key, observed[key]]));
}

/** The faulty samples of each case, by the id after `query-refresh/`. */
export const faultsFor: Readonly<Record<string, readonly Fault[]>> = {
  'said/refused-answer-removes-the-data': ['refusal-kept'],
  'said/gone-answer-removes-the-data': ['gone-kept'],
  'said/refused-data-stays-away': ['refusal-forgotten'],
  'said/gone-data-stays-away': ['gone-forgotten'],
  'said/failure-keeps-data-and-time': ['failure-clears', 'failure-never-said'],
  'said/failure-keeps-data-and-time-with-silent': ['silent-hides-failure'],
  'said/age-stays-true': ['age-frozen'],
  'said/new-read-new-time': ['first-time-kept'],
  'push/quiet-connection-is-up-to-date': ['push-shows-last-change'],
  'push/lost-connection-is-a-failure': ['lost-connection-unnoticed'],
  'pause/control-on-a-timer-page': ['no-control'],
  'pause/control-on-a-push-page': ['no-control-on-push'],
  'pause/holds-timer-changes': ['pause-keeps-reading'],
  'pause/holds-pushed-changes': ['pause-takes-pushes'],
  'pause/refresh-by-hand': ['no-refresh-while-paused'],
  'pause/holds-through-a-filter': ['filter-ends-pause'],
  'pause/holds-after-the-background': ['return-ends-pause'],
  'pause/block-hides-a-stale-value': ['paused-block-shows'],
  'frequency/choice-changes-the-reading': ['choice-ignored'],
  'frequency/holds-through-a-filter': ['choice-forgotten-on-filter'],
  'frequency/holds-after-the-background': ['choice-forgotten-in-background'],
  'age/true-after-the-background': ['background-age-frozen'],
  'place/rows-added-above': ['keeps-scroll-offset'],
  'place/rows-added-above-the-top': ['top-pushed-down'],
  'place/focus-stays': ['focus-lost'],
  'place/open-and-selected-stay': ['rows-closed'],
  'place/filter-and-typed-text-stay': ['fields-reset', 'redraw-drops-filter'],
  'place/reader-goes-on-during-a-refresh': ['refresh-blocks'],
  'place/block-keeps-the-place': ['block-replaces-list'],
  'quiet/automatic-refresh': ['every-refresh-said'],
  'quiet/failing-said-once': ['every-failure-said'],
  'quiet/lost-connection-said-once': ['every-retry-said'],
  'quiet/recovery-said-at-most-once': ['recovery-repeats', 'failure-text-stays'],
  'quiet/refresh-by-hand-says-its-result': ['hand-result-silent'],
  'quiet/failing-again-by-hand': ['repeat-failure-silent'],
  'quiet/refresh-by-hand-at-a-chosen-frequency': ['hand-result-silent'],
  'quiet/failing-again-by-hand-at-a-chosen-frequency': ['repeat-failure-silent'],
  'block/failure-keeps-the-value-hidden': ['failure-restores-blocked'],
};
