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
  | 'top-pushed-down' | 'redraw-drops-filter' | 'removal-late' | 'failed-read-takes-the-time' | 'new-data-not-drawn'
  | 'failure-said-after-success' | 'quiet-connection-said-failed' | 'lost-noticed-late' | 'says-paused-unpaused'
  | 'pause-not-said' | 'refresh-ends-pause' | 'choice-stops-reading' | 'selection-dropped' | 'typed-reset'
  | 'filter-field-reset' | 'block-never-hides' | 'failure-said-as-success' | 'failure-not-announced'
  | 'recovery-said-as-failure' | 'hand-said-wrong-kind' | 'failure-drops-other-rows' | 'hand-reads-nothing'
  | 'control-gone-while-paused' | 'hand-starts-late' | 'hand-ends-late' | 'removed-flashes-back'
  | 'failure-entry-restores-blocked' | 'failure-flashes-blocked' | 'first-failed-read-takes-the-time'
  | 'draws-once-after-filter' | 'new-data-said' | 'choice-forgotten-while-data-held';

export interface SampleOptions {
  /** The time the driver declares that its page may take to say a failed read; at most 60. */
  readonly saidWithin?: number;
  /** How long this page goes on retrying a failed read, its own or one by hand, before it says so. */
  readonly retryFor?: number;
  /** Other ways a page may keep the rules. It filters on the server, a moment after the text is put in. */
  readonly serverFilter?: boolean;
  /** Seconds that moment is, a debounce for one; at most `filterWithin`. */
  readonly filterAfter?: number;
  /** The time the driver declares for the filter to settle; at most 5. */
  readonly filterWithin?: number;
  /** It shows the time of the last read as an age in whole minutes. */
  readonly showsMinutes?: boolean;
  /** It shows that time as a clock time to the minute; the seconds past a minute when the page was opened. */
  readonly clockStartsAt?: number;
  /** It goes on reading while paused and holds back what it gets. */
  readonly readsWhilePaused?: boolean;
  /** It reads at once when it comes back from the background. */
  readonly readsOnReturn?: boolean;
  /** It reads at once when the frequency is chosen. */
  readonly readsOnChoose?: boolean;
  /** Seconds between reads at the slowest frequency, as the driver declares it; 120 or more. */
  readonly slowestEvery?: number;
  /** Seconds this page takes to notice a lost connection; at most 30. */
  readonly lostNoticedAfter?: number;
  /** The time the driver declares for a good refresh by hand; at most 5. */
  readonly handWithin?: number;
  /** Seconds a good refresh by hand takes on this page; at most `handWithin`. */
  readonly answersAfter?: number;
  /** Seconds between words being written and their announcement; 0 or 1. */
  readonly announceDelay?: number;
  /** It holds back what its own reads and the server's changes bring while the filter is in use. */
  readonly holdsWhileFiltering?: boolean;
}

const PERIOD = 10;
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
    slowestEvery = 300, lostNoticedAfter = 1,
    filterAfter = 1, filterWithin = 5, showsMinutes = false, clockStartsAt,
    handWithin = 5, answersAfter = 0, announceDelay = 0, holdsWhileFiltering = false,
  }: SampleOptions = {},
): Record<string, unknown> {
  const holds = holdsWhileFiltering || fault === 'choice-forgotten-while-data-held';
  let now = 0;
  let handDueAt: number | null = null;
  let retryDueAt: number | null = null;
  let filterDueAt: number | null = null;
  let filteredAt = 0;
  let drawsOnceAt: number | null = null;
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
  let announcedResult: 'success' | 'failure' | null = null;
  let announcedFailure = false;
  let answeredAt: number | null = null;
  let answerSetAt = 0;
  let refreshedAt: number | null = null;
  let failedAt: number | null = null;
  let lostAt = 0;
  let chosenAt = 0;
  let removeAt: number | null = null;
  let dueWords: { at: number; kind: 'success' | 'failure' }[] = [];
  let ownReads = 0;
  let earlierReads = 0;
  let listReplaced = false;
  let watching = false;
  let goneAtMark = false;
  let shownAgain = false;
  let restoredHidden = false;
  /** What a refresh by hand that draws late got when it was sent. */
  let heldData: { amount: number; rows: string[] } | null = null;

  const heard = (kind: 'success' | 'failure') => {
    announced += 1;
    announcedResult = kind;
    if (kind === 'failure') announcedFailure = true;
  };
  const say = (kind: 'success' | 'failure') => {
    if (announceDelay > 0) dueWords.push({ at: now + announceDelay, kind });
    else heard(kind);
  };
  const sayHand = (kind: 'success' | 'failure') => {
    const other = kind === 'success' ? 'failure' : 'success';
    say(fault === 'hand-said-wrong-kind' ? other : kind);
  };
  const remove = () => { amount = null; rows = []; removed = true; };

  const succeeded = () => {
    const got = heldData ?? { amount: serverAmount, rows: serverRows };
    heldData = null;
    const changed = amount !== got.amount;
    if (fault !== 'new-data-not-drawn') amount = got.amount;
    if (fault === 'failure-said-after-success') textStuck = true;
    const anchor = rows[offset];
    rows = got.rows;
    const stays = fault === 'keeps-scroll-offset' || (fault === 'top-pushed-down' && offset === 0);
    if (!stays) offset = Math.max(0, rows.indexOf(anchor));
    if (changed && fault === 'redraw-drops-filter') rowsFilteredBy = '';
    if (changed && fault === 'focus-lost') focusOn = null;
    if (changed && fault === 'rows-closed') openRows = [];
    if (changed && (fault === 'rows-closed' || fault === 'selection-dropped')) selectedRows = [];
    if (changed && fault === 'typed-reset') typedText = '';
    if (changed && fault === 'filter-field-reset') filterText = '';
    if (changed && fault === 'fields-reset') { filterText = ''; typedText = ''; }
    trueReadAt = now;
    if (fault !== 'first-time-kept') saidAt = now;
    removed = false;
  };

  /** Data that was off the page at the last mark, seen on it since. */
  const look = () => {
    if (watching && (!hidden() || (goneAtMark && rows.length > 0))) shownAgain = true;
  };

  const attempt = (byHand: boolean, retried = false) => {
    lastTry = now;
    if (!byHand) ownReads += 1;
    // How late a faulty refresh by hand is: just past the time each answer is allowed.
    const late = answer === 'ok' ? handWithin + 2 : answer === 'error' ? saidWithin + 2 : 2;
    if (byHand && !retried && fault === 'hand-starts-late') { handDueAt = now + late; return; }
    if (answer === 'none') { waiting = true; return; }
    answeredAt ??= now;
    if (answer === 'error') failedAt ??= now;
    if (byHand && !retried && fault === 'hand-ends-late') {
      if (answer === 'ok') heldData = { amount: serverAmount, rows: serverRows };
      handDueAt = now + late;
      return;
    }
    if (answer === 'ok' && byHand && !retried && answersAfter > 0) { handDueAt = now + answersAfter; return; }
    // A 403 or 404 is an answer and is taken as it comes; only a failed read is tried again.
    if (answer === 'error' && byHand && !retried && retryFor > 0) { handDueAt = now + retryFor; return; }
    if (answer === 'error' && !byHand && !failing && !removed) {
      firstFailedAt ??= now;
      if (now - firstFailedAt < retryFor) { retryDueAt = firstFailedAt + retryFor; return; }
    }
    const refused = answer === '403' && fault !== 'refusal-kept';
    const gone = answer === '404' && fault !== 'gone-kept';
    if (refused || gone) {
      if (fault === 'removal-late') removeAt ??= now + 5; else remove();
      return;
    }
    if (answer === 'ok') {
      const recovered = failing;
      const news = amount !== serverAmount || rows !== serverRows;
      if (byHand || !(holds && filterText !== '')) succeeded();
      failing = false;
      firstFailedAt = null;
      if (recovered && fault === 'failure-text-stays') textStuck = true;
      if (byHand) { if (fault !== 'hand-result-silent') sayHand('success'); return; }
      if (recovered || fault === 'recovery-repeats' || fault === 'every-refresh-said'
        || (news && fault === 'new-data-said')) {
        say(fault === 'recovery-said-as-failure' ? 'failure' : 'success');
      }
      return;
    }
    if (removed && (fault === 'refusal-forgotten' || fault === 'gone-forgotten')) {
      removed = false;
      amount = 100;
      rows = serverRows;
      look();
    }
    if (removed && fault === 'removed-flashes-back') {
      amount = 100;
      rows = serverRows;
      look();
      remove();
    }
    if (fault === 'failure-never-said') return;
    const first = !failing;
    // Only a value that is already hidden when the failure is first taken in can come back this way.
    if (first && staleness === 'block' && hidden()) {
      if (fault === 'failure-entry-restores-blocked') restoredHidden = true;
      // Shown and hidden again; only the watch on the page can tell.
      if (fault === 'failure-flashes-blocked') { restoredHidden = true; look(); restoredHidden = false; }
    }
    failing = true;
    if (fault === 'failure-clears') amount = null;
    if (fault === 'failed-read-takes-the-time') saidAt = now;
    if (first && fault === 'first-failed-read-takes-the-time') saidAt = now;
    if (fault === 'failure-drops-other-rows') rows = rows.slice(0, 1);
    if (byHand) { if (!(fault === 'repeat-failure-silent' && !first)) sayHand('failure'); return; }
    if ((first && fault !== 'failure-not-announced') || fault === 'every-failure-said') {
      say(fault === 'failure-said-as-success' ? 'success' : 'failure');
    }
  };

  const tick = () => {
    now += 1;
    look();
    if (removeAt === now) remove();
    for (const due of dueWords) if (due.at === now) heard(due.kind);
    dueWords = dueWords.filter((due) => due.at > now);
    // Reads the reader asked for go on, also while paused.
    if (handDueAt === now) { handDueAt = null; attempt(true, true); }
    if (filterDueAt === now) { filterDueAt = null; if (answer === 'ok') succeeded(); }
    if (drawsOnceAt === now) succeeded();
    if (readsWhilePaused && paused && source === 'timer' && now % period === 0) ownReads += 1;
    if (background || (paused && fault !== 'pause-keeps-reading' && fault !== 'pause-takes-pushes')) return;
    if (source === 'timer') {
      if (paused && fault === 'pause-takes-pushes') return;
      if (!waiting && (now - lastTry >= period || retryDueAt === now)) attempt(false);
      return;
    }
    if (paused) return;
    if (connected) {
      if (fault === 'quiet-connection-said-failed' && now === FRESH_WINDOW) failing = true;
      if (now % SIGN_EVERY === 0) {
        trueReadAt = now;
        if (fault !== 'push-shows-last-change') saidAt = now;
      }
      return;
    }
    if (fault === 'lost-connection-unnoticed') { saidAt = now; return; }
    if (now - lostAt < (fault === 'lost-noticed-late' ? 40 : lostNoticedAfter)) return;
    if (!failing) {
      failing = true;
      if (fault === 'failure-clears') amount = null;
      say(fault === 'failure-said-as-success' ? 'success' : 'failure');
      return;
    }
    if (fault === 'every-retry-said' && now - lastTry >= PERIOD) { lastTry = now; say('failure'); }
  };

  const hidden = () => {
    if (amount === null) return true;
    if (restoredHidden) return false;
    if (staleness !== 'block' || now - trueReadAt <= FRESH_WINDOW || fault === 'block-never-hides') return false;
    if (paused && fault === 'paused-block-shows') return false;
    return !(failing && fault === 'failure-restores-blocked');
  };

  const tickUntil = (done: () => boolean, atMost: number) => {
    for (let i = 0; i < atMost && !done(); i += 1) tick();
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
      // Both count from what the driver did, so a slow page cannot move the start.
      case 'wait-for-failure':
        tickUntil(
          () => now > (refreshedAt ?? Math.min(failedAt ?? Infinity, answerSetAt + PERIOD)) + saidWithin,
          PERIOD + saidWithin + 2,
        );
        break;
      case 'wait-for-answer':
        tickUntil(() => now > (refreshedAt ?? Math.min(answeredAt ?? Infinity, answerSetAt + PERIOD)), PERIOD + 2);
        break;
      case 'wait-before-slowest': tickUntil(() => now >= chosenAt + slowestEvery - 2, slowestEvery); break;
      case 'wait-past-slowest': for (let i = 0; i <= slowestEvery; i += 1) tick(); break;
      case 'wait-for-filter':
        tickUntil(() => now > filteredAt && filterDueAt === null, filterWithin + 1);
        break;
      case 'wait-for-refresh': for (let i = 0; i <= handWithin; i += 1) tick(); break;
      case 'change':
        if (step.what === 'amount') serverAmount = 120;
        else {
          const added = step.what === 'rows-above' ? 2 : 30;
          serverRows = [...Array.from({ length: added }, (_, i) => String(41 + i)), ...serverRows];
        }
        if (source === 'push' && connected && (!paused || fault === 'pause-takes-pushes')
          && !(holds && filterText !== '')) succeeded();
        break;
      case 'answer':
        answer = step.with as string;
        answeredAt = null;
        failedAt = null;
        answerSetAt = now;
        refreshedAt = null;
        // A push server says at once, on the connection, that access ended or the list is gone.
        if (source === 'push' && (answer === '403' || answer === '404')) attempt(false);
        // A read left without an answer gets the new one at once; it was counted when it was sent.
        if (waiting && answer !== 'none') {
          waiting = false;
          const counted = ownReads;
          attempt(false);
          ownReads = counted;
          look();
        }
        break;
      case 'lose-connection': connected = false; lostAt = now; break;
      case 'mark':
        earlierReads = ownReads; ownReads = 0; announced = 0; announcedResult = null; announcedFailure = false;
        watching = true; goneAtMark = removed; shownAgain = false; look();
        break;
      case 'pause': paused = true; break;
      case 'choose-slowest':
        chosenAt = now;
        if (fault !== 'choice-ignored') period = fault === 'choice-stops-reading' ? Infinity : slowestEvery;
        // A read that the choice causes is one the reader asked for, so it is not counted.
        if (readsOnChoose) { const counted = ownReads; attempt(false); ownReads = counted; }
        break;
      case 'refresh':
        refreshedAt = now;
        if (fault === 'hand-reads-nothing') sayHand('success');
        else if (!(paused && fault === 'no-refresh-while-paused')) attempt(true);
        if (fault === 'refresh-ends-pause') paused = false;
        break;
      case 'filter':
        filterText = step.text as string;
        rowsFilteredBy = filterText;
        if (serverFilter) filterDueAt = now + filterAfter;
        filteredAt = now;
        // Once, on its own, 2 s after the filter's result is drawn.
        if (fault === 'draws-once-after-filter') drawsOnceAt = now + (serverFilter ? filterAfter : 0) + 2;
        if (fault === 'choice-forgotten-on-filter' || fault === 'choice-forgotten-while-data-held') period = PERIOD;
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
  const matching = (all: readonly string[], text: string) => all.filter((id) => id.includes(text)).join();
  const silentlyHidden = fault === 'silent-hides-failure' && vector.steps[0].staleness === 'silent';
  const shownAs = (age: number) => (showsMinutes ? Math.floor(age / 60) : age);
  const minuteOfClock = (at: number) => Math.floor(((clockStartsAt ?? 0) + at) / 60);
  const timeAgrees = saidAge !== null && (clockStartsAt === undefined
    ? shownAs(saidAge) === shownAs(now - trueReadAt)
    : minuteOfClock(now - saidAge) === minuteOfClock(trueReadAt));
  look();
  const observed: Record<string, unknown> = {
    amount: hidden() ? null : amount,
    oldDataShown: amount !== null || rows.length > 0,
    saysRemoved: removed,
    readTimeTrue: !silentlyHidden && timeAgrees,
    goneDataShownAgain: shownAgain,
    saysNotRefreshed: fault !== 'failure-never-said' && !silentlyHidden && (failing || textStuck),
    rowOneInView: shownRows.slice(offset, offset + ROWS_IN_VIEW).includes('1'),
    // The rows on the page against the server's records that match.
    rowsMatchFilter: matching(rows, rowsFilteredBy) === matching(serverRows, filterText),
    controlInSight: !(fault === 'no-control' || (fault === 'no-control-on-push' && source === 'push')
      || (fault === 'control-gone-while-paused' && paused)),
    saysPaused: fault === 'says-paused-unpaused' || (paused && fault !== 'pause-not-said'),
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
    announcedResult,
    announcedFailure,
  };
  return Object.fromEntries(vector.observeVia.map((key) => [key, observed[key]]));
}

/** The faulty samples of each case, by the id after `query-refresh/`, each with the keys it must break. */
export const faultsFor: Readonly<Record<string, Partial<Record<Fault, readonly string[]>>>> = {
  'said/refused-answer-removes-the-data': {
    'refusal-kept': ['oldDataShown', 'saysRemoved'],
    'removal-late': ['oldDataShown', 'saysRemoved'],
  },
  'said/gone-answer-removes-the-data': {
    'gone-kept': ['oldDataShown', 'saysRemoved'],
    'removal-late': ['oldDataShown', 'saysRemoved'],
  },
  'said/refused-data-stays-away': {
    'refusal-forgotten': ['oldDataShown', 'goneDataShownAgain'],
    'removed-flashes-back': ['goneDataShownAgain'],
  },
  'said/gone-data-stays-away': {
    'gone-forgotten': ['oldDataShown', 'goneDataShownAgain'],
    'removed-flashes-back': ['goneDataShownAgain'],
  },
  'said/failure-keeps-data-and-time': {
    'failure-clears': ['amount'],
    'failure-drops-other-rows': ['rowsMatchFilter'],
    'failed-read-takes-the-time': ['readTimeTrue'],
    'failure-never-said': ['saysNotRefreshed'],
  },
  'said/failure-keeps-the-time': {
    'failed-read-takes-the-time': ['readTimeTrue'],
    'first-failed-read-takes-the-time': ['readTimeTrue'],
  },
  'said/failure-keeps-data-and-time-with-silent': {
    'failure-clears': ['amount'],
    'silent-hides-failure': ['readTimeTrue', 'saysNotRefreshed'],
  },
  'said/age-stays-true': {
    'age-frozen': ['readTimeTrue'],
  },
  'said/new-read-new-time': {
    'new-data-not-drawn': ['amount'],
    'first-time-kept': ['readTimeTrue'],
    'failure-said-after-success': ['saysNotRefreshed'],
  },
  'push/quiet-connection-is-up-to-date': {
    'push-shows-last-change': ['readTimeTrue'],
    'quiet-connection-said-failed': ['saysNotRefreshed'],
  },
  'push/lost-connection-is-a-failure': {
    'failure-clears': ['amount'],
    'lost-connection-unnoticed': ['readTimeTrue', 'saysNotRefreshed'],
    'lost-noticed-late': ['saysNotRefreshed'],
  },
  'push/lost-connection-keeps-the-time': {
    'lost-connection-unnoticed': ['readTimeTrue', 'saysNotRefreshed'],
  },
  'pause/control-on-a-timer-page': {
    'no-control': ['controlInSight'],
    'says-paused-unpaused': ['saysPaused'],
  },
  'pause/control-on-a-push-page': {
    'no-control-on-push': ['controlInSight'],
  },
  'pause/holds-timer-changes': {
    'pause-keeps-reading': ['amount'],
    'pause-not-said': ['saysPaused'],
  },
  'pause/holds-pushed-changes': {
    'pause-takes-pushes': ['amount'],
    'pause-not-said': ['saysPaused'],
  },
  'pause/refresh-by-hand': {
    'hand-starts-late': ['amount'],
    'hand-ends-late': ['amount'],
    'no-refresh-while-paused': ['amount'],
    'first-time-kept': ['readTimeTrue'],
    'refresh-ends-pause': ['saysPaused'],
  },
  'pause/stays-paused-after-a-refresh-by-hand': {
    'hand-starts-late': ['amount'],
    'refresh-ends-pause': ['amount', 'saysPaused'],
  },
  'pause/holds-through-a-filter': {
    'filter-ends-pause': ['amount', 'saysPaused'],
    'draws-once-after-filter': ['amount'],
  },
  'pause/holds-after-the-background': {
    'return-ends-pause': ['amount', 'saysPaused'],
    'background-age-frozen': ['readTimeTrue'],
  },
  'pause/block-hides-a-stale-value': {
    'paused-block-shows': ['amount'],
    'age-frozen': ['readTimeTrue'],
    'pause-not-said': ['saysPaused'],
  },
  'pause/block-can-be-refreshed-by-hand': {
    'hand-starts-late': ['amount'],
    'hand-ends-late': ['amount'],
    'no-refresh-while-paused': ['amount'],
  },
  'frequency/choice-changes-the-reading': {
    'choice-ignored': ['fewerReads'],
  },
  'frequency/holds-through-a-filter': {
    'choice-forgotten-on-filter': ['amount'],
    'draws-once-after-filter': ['amount'],
  },
  'frequency/reads-less-after-a-filter': {
    'choice-forgotten-while-data-held': ['fewerReads'],
  },
  'frequency/holds-after-the-background': {
    'choice-forgotten-in-background': ['amount'],
  },
  'frequency/goes-on-reading-at-the-choice': {
    'choice-stops-reading': ['amount'],
  },
  'age/true-after-the-background': {
    'background-age-frozen': ['readTimeTrue'],
  },
  'place/rows-added-above': {
    'keeps-scroll-offset': ['firstRowInView'],
  },
  'place/rows-added-above-the-top': {
    'top-pushed-down': ['rowOneInView'],
  },
  'place/focus-stays': {
    'focus-lost': ['focusOn'],
  },
  'place/open-and-selected-stay': {
    'rows-closed': ['openRows', 'selectedRows'],
    'selection-dropped': ['selectedRows'],
  },
  'place/filter-and-typed-text-stay': {
    'filter-field-reset': ['filterText', 'rowsMatchFilter'],
    'typed-reset': ['typedText'],
    'redraw-drops-filter': ['rowsMatchFilter'],
  },
  'place/reader-goes-on-during-a-refresh': {
    'refresh-blocks': ['typedText'],
  },
  'place/block-keeps-the-place': {
    'block-never-hides': ['amount'],
    'block-replaces-list': ['firstRowInView', 'focusOn'],
  },
  'quiet/automatic-refresh': {
    'every-refresh-said': ['announcedAtMostOnce'],
  },
  'quiet/automatic-refreshes-with-two-changes': {
    'new-data-said': ['announcedAtMostOnce'],
  },
  'quiet/failing-said-once': {
    'every-failure-said': ['announced'],
    'failure-said-as-success': ['announcedResult'],
  },
  'quiet/failing-said-in-time': {
    'failure-not-announced': ['announced', 'announcedResult'],
    'failure-said-as-success': ['announcedResult'],
  },
  'quiet/lost-connection-said-once': {
    'every-retry-said': ['announced'],
    'failure-said-as-success': ['announcedResult'],
  },
  'quiet/lost-connection-said-in-time': {
    'lost-noticed-late': ['announced', 'announcedResult'],
    'failure-said-as-success': ['announcedResult'],
  },
  'quiet/recovery-said-at-most-once': {
    'recovery-repeats': ['announcedAtMostOnce'],
    'recovery-said-as-failure': ['announcedFailure'],
    'failure-text-stays': ['saysNotRefreshed'],
  },
  'quiet/refresh-by-hand-says-its-result': {
    'hand-starts-late': ['announced', 'announcedResult'],
    'hand-ends-late': ['announced', 'announcedResult'],
    'hand-result-silent': ['announced', 'announcedResult'],
    'hand-said-wrong-kind': ['announcedResult'],
  },
  'quiet/failing-again-by-hand': {
    'hand-starts-late': ['announced', 'announcedResult'],
    'hand-ends-late': ['announced', 'announcedResult'],
    'repeat-failure-silent': ['announced', 'announcedResult'],
    'hand-said-wrong-kind': ['announcedResult'],
  },
  'frequency/refresh-by-hand-reads-at-the-choice': {
    'hand-starts-late': ['amount'],
    'hand-ends-late': ['amount'],
    'hand-reads-nothing': ['amount'],
  },
  'push/pushed-change-is-drawn': {
    'new-data-not-drawn': ['amount'],
    'push-shows-last-change': ['readTimeTrue'],
    'failure-said-after-success': ['saysNotRefreshed'],
  },
  'push/refused-answer-removes-the-data': {
    'refusal-kept': ['oldDataShown', 'saysRemoved'],
    'removal-late': ['oldDataShown', 'saysRemoved'],
  },
  'push/gone-answer-removes-the-data': {
    'gone-kept': ['oldDataShown', 'saysRemoved'],
    'removal-late': ['oldDataShown', 'saysRemoved'],
  },
  'push/refresh-by-hand': {
    'hand-starts-late': ['amount'],
    'hand-ends-late': ['amount'],
    'no-refresh-while-paused': ['amount'],
    'first-time-kept': ['readTimeTrue'],
    'refresh-ends-pause': ['saysPaused'],
  },
  'push/rows-added-above': {
    'keeps-scroll-offset': ['firstRowInView'],
  },
  'push/rows-added-above-the-top': {
    'top-pushed-down': ['rowOneInView'],
  },
  'push/focus-stays': {
    'focus-lost': ['focusOn'],
  },
  'push/open-and-selected-stay': {
    'rows-closed': ['openRows', 'selectedRows'],
    'selection-dropped': ['selectedRows'],
  },
  'push/filter-and-typed-text-stay': {
    'filter-field-reset': ['filterText', 'rowsMatchFilter'],
    'typed-reset': ['typedText'],
    'redraw-drops-filter': ['rowsMatchFilter'],
  },
  'pause/refused-refresh-by-hand-removes-the-data': {
    'hand-starts-late': ['oldDataShown', 'saysRemoved'],
    'hand-ends-late': ['oldDataShown', 'saysRemoved'],
    'refusal-kept': ['oldDataShown', 'saysRemoved'],
  },
  'pause/gone-refresh-by-hand-removes-the-data': {
    'hand-starts-late': ['oldDataShown', 'saysRemoved'],
    'hand-ends-late': ['oldDataShown', 'saysRemoved'],
    'gone-kept': ['oldDataShown', 'saysRemoved'],
  },
  'pause/failed-refresh-by-hand-keeps-the-data': {
    'hand-starts-late': ['saysNotRefreshed'],
    'hand-ends-late': ['saysNotRefreshed'],
    'failure-clears': ['amount'],
    'failure-drops-other-rows': ['rowsMatchFilter'],
    'failed-read-takes-the-time': ['readTimeTrue'],
    'failure-never-said': ['saysNotRefreshed'],
    'refresh-ends-pause': ['saysPaused'],
  },
  'pause/control-stays-in-sight': {
    'control-gone-while-paused': ['controlInSight'],
    'pause-not-said': ['saysPaused'],
  },
  'quiet/refresh-by-hand-at-a-chosen-frequency': {
    'hand-starts-late': ['announced', 'announcedResult'],
    'hand-ends-late': ['announced', 'announcedResult'],
    'hand-result-silent': ['announced', 'announcedResult'],
    'hand-said-wrong-kind': ['announcedResult'],
  },
  'quiet/failing-again-by-hand-at-a-chosen-frequency': {
    'hand-starts-late': ['announced', 'announcedResult'],
    'hand-ends-late': ['announced', 'announcedResult'],
    'repeat-failure-silent': ['announced', 'announcedResult'],
    'hand-said-wrong-kind': ['announcedResult'],
  },
  'push/pushed-change-moves-the-time': {
    'push-shows-last-change': ['readTimeTrue'],
  },
  'block/failure-keeps-the-value-hidden': {
    'failure-restores-blocked': ['amount'],
    'failure-never-said': ['saysNotRefreshed'],
  },
  'block/failure-does-not-bring-the-value-back': {
    'failure-restores-blocked': ['amount', 'goneDataShownAgain'],
    'failure-entry-restores-blocked': ['amount', 'goneDataShownAgain'],
    'failure-flashes-blocked': ['goneDataShownAgain'],
    'failure-never-said': ['saysNotRefreshed'],
  },
};
